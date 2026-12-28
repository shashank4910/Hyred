import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { d1Profile, updateD1Profile, d1Usage } from '../../lib/d1-resumes.ts';
import { readScanActivity, trackScan } from '../../lib/ats-activity.ts';

const sql = new DatabaseSync(':memory:');
const migration = readFileSync('cloudflare/migrations/0001_resume.sql', 'utf8');
sql.exec(migration);
sql.exec(migration);
const db = {
  batch(statements) { return statements.map(statement => statement.run()); },
  prepare(query) {
    const st = sql.prepare(query);
    return {first: () => st.get(), run: () => st.run(), bind(...values) {
      return {first: () => st.get(...values), run: () => ({meta: st.run(...values)})};
    }};
  },
};
const a = await d1Profile(db,'a','a@example.invalid');
const b = await d1Profile(db,'b','b@example.invalid');
await updateD1Profile(db,a,{resume_text:'private',preferences:{roles:['QA']},is_admin:true});
const saved = await d1Profile(db,'a','a@example.invalid');
assert.equal(saved.id,a.id);
assert.equal(saved.resume_text,'private');
assert.deepEqual(saved.preferences,{roles:['QA']});
assert.equal(sql.prepare('select is_admin from profiles where id=?').get(a.id).is_admin,0);
await assert.rejects(updateD1Profile(db,{...a,id:b.id},{resume_text:'wrong user'}));
assert.equal((await d1Profile(db,'b','b@example.invalid')).resume_text,null);
await assert.rejects(d1Profile(db,'c','A@example.invalid'));
const put = sql.prepare('INSERT INTO premium_usage_events VALUES (?,?,?,?,?)');
const dates = ['2026-11-30','2026-12-01','2026-12-31','2027-01-01'];
for (const id of [a.id,b.id]) {
  for (const date of dates) put.run(id+date,id,'resume_studio',date,date);
}
assert.equal(await d1Usage(db,a.id,'resume_studio',null,null),4);
assert.equal(await d1Usage(db,a.id,'resume_studio','2026-12-01','2027-01-01'),2);
assert.throws(()=>put.run('repeat',a.id,'resume_studio',dates[0],dates[0]),/UNIQUE/);
assert.throws(()=>put.run('orphan','absent','resume_studio','new','2026-12-01'),/FOREIGN KEY/);
assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[]);
sql.exec(readFileSync('cloudflare/migrations/0009_ats_activity.sql', 'utf8'));
sql.exec(`
  INSERT INTO ats_in_progress VALUES ('interrupted', unixepoch() - 1);
  INSERT INTO ats_daily VALUES (date('now','+5 hours','+30 minutes','-1 day'), 42);
`);
async function activity(active, today) {
  assert.deepEqual({...await readScanActivity(db)}, {active, today});
}
await activity(0, 0);
await trackScan(db, async () => {
  await activity(1, 0);
  await trackScan(db, async () => {
    await activity(2, 0);
    return new Response();
  });
  await activity(1, 1);
  return new Response();
});
await activity(0, 2);
await trackScan(db, async () => new Response(null, {status: 400}));
await assert.rejects(trackScan(db, async () => { throw new Error('failed'); }), /failed/);
await activity(0, 2);
assert.equal(sql.prepare('SELECT COUNT(*) AS total FROM ats_in_progress').get().total, 0);
console.log('Concurrent scans, expiry, previous-day exclusion and failure cleanup passed');
sql.close();
console.log('D1 schema replay, user isolation, profile round-trip, quota windows, duplicate and orphan rejection passed');
