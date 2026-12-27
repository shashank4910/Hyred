import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationInput, groundedEdits } from '../../lib/application';
import { DatabaseSync } from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {composeLetter} from '../../lib/letter-evidence';

test('letter uses selected resume facts, rejects unsupported claims and placeholder names',()=>{
  const input={resume:'Alex Example\n- Built SQL dashboards for 20 teams.',jobTitle:'Analyst at Example',jobCompany:null,jobDescription:'SQL, Tableau',candidateName:null};
  const text=composeLetter(input,{lines:[1,1,2,'scaled globally'],skills:['SQL','Tableau','global expansion'],name:'the candidate'});
  assert.match(text,/Built SQL dashboards for 20 teams/);
  assert.doesNotMatch(text,/Tableau|global|the candidate/i);
  assert.equal(text.split('20 teams').length,2);
  assert.ok(composeLetter(input,{lines:[1],name:'Alex Example'}).endsWith('Alex Example'));
  assert.throws(()=>composeLetter(input,{lines:[0,500]}));
});

const original='- Responsible for building SQL reports for 20 teams.';
const replacement='- Built SQL reports for 20 teams.';
const edit={ original, replacement, reason:'Highlight SQL reporting.' };
const job='Use SQL and Tableau to create weekly reports for Finance.';

test('edits require a unique source and preserve numbers and job gaps',()=>{
  assert.deepEqual(groundedEdits([edit,edit],original,job),[edit]);
  for (const text of ['- Built Tableau reports for 20 teams.', '- Built SQL reports for 20% of teams.', '- Built SQL reports for 200 teams.'])
    assert.deepEqual(groundedEdits([{...edit,replacement:text}],original,job),[]);
  assert.deepEqual(groundedEdits([edit],original+'\n'+original,job),[]);
});
test('validate document bounds and title',()=>{
  const valid={resume:original,source:original,letter:'',title:'Analyst',job};
  assert.deepEqual(applicationInput(valid),valid);
  assert.equal(applicationInput({...valid,resume:5}),null);
  assert.equal(applicationInput({...valid,job:'x'.repeat(20001)}),null);
});
test('migration keeps existing snapshots and preserves original text',()=>{
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync('cloudflare/migrations/0001_resume.sql','utf8'));
  sql.exec("INSERT INTO profiles(id,email,created_at,updated_at) VALUES('owner','tester@example.com','now','now'); INSERT INTO resume_versions(id,profile_id,resume_text,created_at) VALUES('v1','owner','Original','now')");
  sql.exec(readFileSync('cloudflare/migrations/0008_application_versions.sql','utf8'));
  assert.equal(sql.prepare('SELECT coalesce(source_text,resume_text) AS source FROM resume_versions').get()?.source,'Original');
  sql.close();
});
