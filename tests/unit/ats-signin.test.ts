import {test} from 'node:test';
import assert from 'node:assert/strict';
import {storeScan,takeScan,discardScan} from '../../lib/ats-signin';

function tab(limit=Infinity) {
  const data = new Map<string,string>();
  return {
    setItem(k:string,v:string) { if(v.length>limit) throw new Error('quota'); data.set(k,v); },
    getItem(k:string) { return data.get(k) ?? null; },
    removeItem(k:string) { data.delete(k); },
  } as Storage;
}

const draft={resume:'Alex Example\nAnalyzed transactions for 25 teams.',job:'SQL Analyst',filename:'Alex.pdf',checked:true};
test('a sign-in redirect carries only a random token, scoped to the original tab and used once',()=>{
  const storage=tab();
  const path=storeScan(storage,draft);
  assert.match(path,/^\/ats-checker\?scan=[0-9a-f-]{36}$/);
  const id=path.split('=')[1];
  assert.equal(takeScan(tab(),id),null);
  assert.equal(takeScan(storage,'other'),null);
  assert.deepEqual(takeScan(storage,id),draft);
  assert.equal(takeScan(storage,id),null);
});
test('abandoned, expired or cleared drafts do not restore',()=>{
  const storage=tab();
  const old=storeScan(storage,draft,100).split('=')[1];
  const id=storeScan(storage,draft,101).split('=')[1];
  assert.equal(takeScan(storage,old,102),null);
  assert.equal(takeScan(storage,id,101+30*60*1000),null);
  const reset=storeScan(storage,draft).split('=')[1];
  discardScan(storage);
  assert.equal(takeScan(storage,reset),null);
});
test('keep text and job if the PDF exceeds quota and report storage errors',()=>{
  const storage=tab(500);
  const id=storeScan(storage,{...draft,pdf:'data:application/pdf;base64,'+'A'.repeat(1000)}).split('=')[1];
  assert.deepEqual(takeScan(storage,id),draft);
  assert.throws(()=>storeScan(tab(1),draft),/quota/);
});

test('restore Word preview only with document bytes from the current tab',()=>{
  const storage=tab();
  const word={...draft,filename:'Alex.docx',docx:'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,QUJD'};
  const id=storeScan(storage,word).split('=')[1];
  assert.deepEqual(takeScan(storage,id),word);
  const invalid=storeScan(storage,{...word,docx:'https://example.com/file.docx'}).split('=')[1];
  assert.equal(takeScan(storage,invalid)?.docx,undefined);
});

test('the selected passage and preview stay in this tab across the sign-in round trip',()=>{
  const storage=tab();
  const handoff={...draft,selection:{label:'Evidence',quote:'Analyzed transactions for 25 teams.'},
    comparison:{before:'Analyzed transactions for 25 teams.',after:'Reviewed transactions for 25 teams.'}};
  const path=storeScan(storage,handoff);
  assert.ok(!path.includes('transactions'));
  assert.deepEqual(takeScan(storage,path.split('=')[1]),handoff);
});
