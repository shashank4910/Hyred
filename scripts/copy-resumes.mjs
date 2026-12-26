// Node 22+. Import into the dedicated D1 database before routing any users to it.
// No source writes, no raw records or keys in logs, and no replacement of differing rows.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

const write = process.argv.includes('--apply');
const copyFiles = process.argv.includes('--r2');
const env = process.env;
const account = 'cc44de269b4c7292c4918a6bca434a81';
const db = readFileSync('wrangler.toml','utf8').match(/^database_id = "([a-f0-9-]+)"/m)?.[1];
if (!db || !env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.CLOUDFLARE_API_TOKEN)
  throw new Error('Missing source settings or Cloudflare API token');
const source = createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
  auth:{autoRefreshToken:false,persistSession:false},
});
const base = 'https://api.cloudflare.com/client/v4/accounts/' + account;
const auth = {Authorization:'Bearer ' + env.CLOUDFLARE_API_TOKEN};

async function query(sql,params=[]) {
  const response = await fetch(base+'/d1/database/'+db+'/query',{
    method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({sql,params}),
  });
  if (!response.ok) throw new Error('D1 request failed: '+response.status);
  const body = await response.json();
  if (!body.success || !body.result?.[0]?.success) throw new Error('D1 query failed');
  return body.result[0].results;
}

async function original(row) {
  const path = row.resume_original_path;
  if (!path || !copyFiles) return;
  if (!path.startsWith(row.id+'/original/') || path.split('/').some(p=>!p || p==='.' || p==='..'))
    throw new Error('Unrecognized original resume path');
  const {data,error} = await source.storage.from('resumes').download(path);
  if (error || !data) throw new Error('Source file unavailable');
  const bytes = Buffer.from(await data.arrayBuffer());
  const url = base+'/r2/buckets/hyred-resumes/objects/'+path.split('/').map(encodeURIComponent).join('/');
  let result = await fetch(url,{headers:auth});
  if (result.status===404 && write) {
    const put = await fetch(url,{method:'PUT',body:bytes,headers:{...auth,
      'Content-Type':'application/octet-stream','If-None-Match':'*'}});
    if (!put.ok) throw new Error('R2 copy failed: '+put.status);
    result = await fetch(url,{headers:auth});
  }
  if (!result.ok || !bytes.equals(Buffer.from(await result.arrayBuffer())))
    throw new Error('R2 original missing or differs');
}

const fields = {
  profiles:'id,user_id,email,full_name,resume_text,resume_original_path,resume_original_filename,resume_original_mime,preferences,insights,is_admin,created_at,updated_at',
  resume_versions:'id,profile_id,match_id,job_description,label,resume_text,ats_match_score,selected_keywords,created_at',
  premium_subscriptions:'id,profile_id,plan,status,cycle_start,cycle_end,created_at,updated_at',
  premium_usage_events:'id,profile_id,feature_key,event_key,created_at',
};
const json = new Set(['insights','preferences','selected_keywords']);
function normalize(key,value) {
  if (key==='is_admin') return value ? 1 : 0;
  if (key==='preferences' && value==null) return '{}';
  if (value==null) return null;
  if (json.has(key)) return JSON.stringify(value);
  if (key.endsWith('_at') || key.startsWith('cycle_')) return new Date(value).toISOString();
  return value;
}

async function copyTable(table,columns) {
  const keys=columns.split(',');
  let cursor, verified=0, missing=0;
  for (;;) {
    let request=source.from(table).select(columns).order('id').limit(50);
    if (cursor) request=request.gt('id',cursor);
    const {data,error}=await request;
    if (error) throw new Error(table+' source read failed ('+error.code+'). Check migrations including 0028.');
    if (!data.length) break;
    for (const row of data) {
      cursor=row.id;
      const values=keys.map(k=>normalize(k,row[k]));
      if (write) {
        await query('INSERT INTO '+table+' ('+columns+') VALUES ('+keys.map(()=>'?').join(',')+') ON CONFLICT(id) DO NOTHING',values);
      }
      const [stored]=await query('SELECT '+columns+' FROM '+table+' WHERE id=?',[row.id]);
      if (!stored && !write) {missing++;continue;}
      if (!stored || keys.some((k,i)=>stored[k]!==values[i])) throw new Error(table+' verification failed at row '+(verified+1));
      if (table==='profiles') await original(row);
      verified++;
    }
  }
  const [total]=await query('SELECT COUNT(*) AS n FROM '+table);
  console.log(table,{verified,missing,destination:total.n});
  if (missing || total.n!==verified) process.exitCode=1;
}
for (const [name,columns] of Object.entries(fields)) await copyTable(name,columns);
if ((await query('PRAGMA foreign_key_check')).length) throw new Error('Orphan records found');
console.log(copyFiles?'Original files checked':'R2 originals excluded. Use --r2 to include them.');
