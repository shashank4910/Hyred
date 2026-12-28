import assert from 'node:assert/strict';

export async function smoke(origin) {
  const resume_text = 'Alex Example\nalex@example.invalid\nSkills\nPython, SQL\nExperience\nSoftware Engineer at Example 2021 - 2025\nBuilt an API that cut latency by 40%.';
  const json = data => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const check = async (path,status,init) => {
    const res = await fetch(new URL(path,origin),{...init,redirect:'manual',signal:AbortSignal.timeout(30000)});
    assert.equal(res.status,status,path+' returned '+res.status);
    console.log(status,path);
    return res;
  };
  assert.match(await (await check('/',200)).text(), /free-tools\/ats-score-checker/);
  assert.match(await (await check('/resume-job-description-match',200)).text(), /Match your resume to a job description/i);
  await check('/api/applications',401);
  await check('/api/applications',401,json({action:'save'}));
  await check('/free-tools/ats-score-checker',200);
  await check('/login',200);
  for (const path of ['/cover-letter','/ats-checker/fix','/onboarding']) {
    const res = await check(path,307);
    assert.equal(new URL(res.headers.get('location'),origin).pathname,'/login');
  }
  for (const path of ['/api/profile','/api/ats-fix','/api/coverletter']) await check(path,401,json({}));
  await check('/api/profile/resume/original',401);
  const activity = async () => {
    const res = await check('/api/ats-checker/activity',200);
    assert.match(res.headers.get('cache-control'), /no-store/);
    return res.json();
  };
  const before = await activity();
  await check('/api/ats-checker',400,json({resume_text:'short'}));
  await check('/api/ats-checker',401,json({resume_text,engine:'hybrid'}));
  const form = new FormData();
  form.set('resume',new Blob([resume_text],{type:'text/plain'}),'example.txt');
  await check('/api/ats-checker?purpose=import',200,{method:'POST',body:form});
  assert.deepEqual(await activity(), before);
  for (const init of [json({resume_text}),{method:'POST',body:form}]) {
    const res = await check('/api/ats-checker',200,init);
    const body = await res.json();
    assert.equal(body.report?.overallScore, body.overallScore);
    assert.ok(body.report?.categories.some(c=>c.checks.some(x=>x.id==='fact-parse' && x.label==='Text extraction')));
    assert.ok(!('parseRatePercent' in body.report));
    assert.ok(body.report && body.resume_text.includes('Alex Example'));
  }
  assert.deepEqual(await activity(), {active:0, today:before.today + 2});
}
if (process.argv[2]) await smoke(process.argv[2]);
