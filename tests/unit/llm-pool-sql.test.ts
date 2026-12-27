import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { poolAcquireStatement } from '../../lib/llm-pool-sql';
import { taskRoutes, paidOpenRouterModel } from '../../lib/llm-task-routing';

test('pool rotates eligible keys and respects cooldown, daily budget and provider', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('cloudflare/migrations/0003_llm_pool.sql', 'utf8'));
  const insert = db.prepare('INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,model,is_active,created_at) VALUES(?,?,?,?,?,?,?)');
  for (const [id, provider, active] of [['a','openrouter',1],['b','openrouter',1],['c','openai',1],['d','openrouter',0]] as const)
    insert.run(id,provider,id,'encrypted','model',active,'2026-01-01');
  const now = Date.parse('2026-12-27T10:00:00Z');
  function take(provider: string, excluded: string[], time: number) {
    const {sql,values} = poolAcquireStatement(provider,excluded,time);
    return db.prepare(sql).get(...values) as {id:string; requests_today:number} | undefined;
  }
  assert.equal(take('openrouter',[],now)?.id,'a');
  assert.equal(take('openrouter',[],now+1)?.id,'b');
  assert.equal(take('openrouter',['a'],now+2)?.id,'b');
  db.prepare('UPDATE llm_pool_keys SET cooldown_until_ms=? WHERE id=?').run(now+60000,'a');
  db.prepare('UPDATE llm_pool_keys SET tokens_today=daily_token_limit WHERE id=?').run('b');
  assert.equal(take('openrouter',[],now+3),undefined);
  assert.equal(take('openai',[],now+4)?.id,'c');
  assert.equal(take('openrouter',[],now+86400000)?.id,'a');
  db.close();
});

test('recent real answers take priority and rotate among healthy keys', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('cloudflare/migrations/0003_llm_pool.sql', 'utf8'));
  const insert = db.prepare('INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,model,is_active,created_at) VALUES(?,?,?,?,?,?,?)');
  for (const id of ['a','b','c']) insert.run(id,'openrouter',id,'cipher','model',1,'today');
  const now = Date.parse('2026-12-27T10:00:00Z');
  const event = db.prepare('INSERT INTO llm_pool_events(id,key_id,provider,operation,status,duration_ms,created_at) VALUES(?,?,?,?,?,?,?)');
  event.run('1','b','openrouter','key-test','success',1,new Date(now).toISOString());
  event.run('2','c','openrouter','chat','success',1,new Date(now).toISOString());
  event.run('3','b','openrouter','chat','success',1,new Date(now).toISOString());
  const take = (excluded: string[], time: number) => {
    const {sql,values} = poolAcquireStatement('openrouter',excluded,time);
    return (db.prepare(sql).get(...values) as {id:string}).id;
  };
  assert.equal(take([],now),'b');
  assert.equal(take([],now+1),'c');
  assert.equal(take(['b','c'],now+2),'a');
  assert.equal(take([],now+86400001),'b');
  db.close();
});

test('task routes keep paid OpenRouter outside free review routes', () => {
  const review = taskRoutes('ats_semantic_review').flat();
  assert.deepEqual(review.slice(0, 4), ['agnes', 'nvidia', 'groq', 'routeway']);
  assert.ok(review.includes('nvidia'));
  assert.ok(review.includes('cloudflare'));
  assert.ok(!review.includes('google') && !review.includes('openrouter'));
  assert.equal(paidOpenRouterModel, 'openai/gpt-4o-mini');
  assert.ok(!taskRoutes('resume_rewrite').flat().includes('openrouter'));
});

test('restore only imported Agnes and NVIDIA keys with updated models', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of ['0003_llm_pool.sql','0004_llm_master_import.sql'])
    db.exec(readFileSync('cloudflare/migrations/' + migration, 'utf8'));
  const insert = db.prepare('INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,label,model,is_active,created_at) VALUES(?,?,?,?,?,?,?,?)');
  insert.run('a','agnes','a','cipher-a','Master import','old',0,'today');
  insert.run('n','nvidia','n','cipher-n','Master import','old',0,'today');
  insert.run('custom','agnes','custom','cipher-custom','Custom','custom-model',0,'today');
  db.exec(readFileSync('cloudflare/migrations/0007_agnes_nvidia_models.sql', 'utf8'));
  const rows = db.prepare('SELECT id,model,is_active,encrypted_key FROM llm_pool_keys ORDER BY id').all();
  assert.deepEqual(rows.map(r => [r.id,r.model,r.is_active,r.encrypted_key]), [
    ['a','agnes-3.0-flash',1,'cipher-a'], ['custom','custom-model',0,'cipher-custom'],
    ['n','thinkingmachines/inkling-2-mini',1,'cipher-n'],
  ]);
  db.close();
});

test('task migration preserves encrypted master keys and disables unreviewed imports', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of ['0003_llm_pool.sql','0004_llm_master_import.sql','0005_llm_health_index.sql'])
    db.exec(readFileSync('cloudflare/migrations/' + migration, 'utf8'));
  const master = db.prepare('INSERT INTO llm_master_keys(fingerprint,platform,encrypted_key,created_at) VALUES(?,?,?,?)');
  master.run('c','cohere','encrypted-c','today');
  master.run('n','nara','encrypted-n','today');
  db.prepare('INSERT INTO llm_pool_keys(id,provider,fingerprint,encrypted_key,label,model,is_active,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('g','google','g','encrypted-g','Master import','old',1,'today');
  db.exec(readFileSync('cloudflare/migrations/0006_task_models.sql','utf8'));
  const rows = db.prepare('SELECT provider,encrypted_key,is_active FROM llm_pool_keys ORDER BY provider').all();
  assert.deepEqual(rows.map(r => [r.provider,r.encrypted_key,r.is_active]), [
    ['cohere','encrypted-c',1], ['google','encrypted-g',0], ['nara','encrypted-n',1],
  ]);
  db.close();
});
