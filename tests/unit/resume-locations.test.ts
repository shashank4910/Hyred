import { test } from 'node:test';
import assert from 'node:assert/strict';
import { locate, dateFocus } from '../../lib/resume-locations';

test('use role context to mark only dates, even across runs and dash variants',()=>{
  const quote='Acme | 2022 - 2025';
  const runs=['Education | 2022 – 2025','Acme',' | 20','22 – 2025'];
  const result=locate(runs,{label:'Dates',quote,focus:dateFocus(quote)});
  assert.deepEqual(result,[[{run:2,start:3,end:5},{run:3,start:0,end:9}]]);
});
test('match wrapped lines, ligatures, bullet glyphs and repeated whole words',()=>{
  const runs=['Built a ﬁnance report', 'for 20 teams.','Rebuilt reports. Built systems.'];
  assert.equal(locate(runs,{label:'Results',quote:'• Built a finance report for 20 teams.'})[0].length,2);
  assert.deepEqual(locate(runs,{label:'Repetition',quote:'built'}),[[{run:0,start:0,end:5}],[{run:2,start:17,end:22}]]);
  assert.deepEqual(locate(runs,{label:'Results',quote:'Built systems for 80 teams.'}),[]);
});
