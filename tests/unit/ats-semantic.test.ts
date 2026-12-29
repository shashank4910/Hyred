import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runEvidenceGroundedAts, runStructuralAts } from '../../lib/ats-evidence-engine';
import { runSemanticReview } from '../../lib/ats-semantic-review';

const scope = 'I generated reports for 120 clients on a daily basis.';
const measured = 'Reduced processing time from 70 minutes to 10 minutes.';
const applied = 'Used SQL to find duplicate invoices for the accounting team.';
const shared = 'Helped with the review of expense claims for the regional offices.';
const text = [
  'Sample Applicant', 'sample@example.invalid', 'Skills', 'SQL, JavaScript, Python, C++',
  'Experience', 'Analyst | Jan 2021 - Present',
  '- ' + scope.replace('120 clients', '120\nclients'),
  '- ' + measured, '- ' + applied, '- ' + shared,
  'Education', 'Bachelor of Science in Computing, 2018.',
].join('\n');
const mock = (...checks: unknown[]) => async () => JSON.stringify({checks});
const concern = (id: string, evidence: string[], extra = {}) =>
  ({ id: 'semantic-' + id, status: 'warn', evidence, ...extra });
const all = (r: Awaited<ReturnType<typeof runEvidenceGroundedAts>>) =>
  r.report.categories.filter(c => !c.locked).flatMap(c => c.checks);

test('one signed-in call, no guest or withheld calls, no scoring input from the model', async () => {
  const source = text.replace('Education', 'ACADEMIK STUDIES');
  const baseline = runStructuralAts(source);
  let calls = 0;
  const chatFn = async (...args: unknown[]) => {
    calls++;
    assert.equal(args[4], 'ats_semantic_review');
    assert.equal(args[5], 'test-profile');
    return mock(
      {id:'fact-contact',status:'fail'},
      concern('sections', [], { sections_mapped: [
        {canonical:'Education',heading:'ACADEMIK STUDIES'},
        {canonical:'Skills',heading:'Experience'},
      ] }),
      concern('impact', [scope]),
    )();
  };
  const opts = {chatFn, profileId:'test-profile'};
  await runEvidenceGroundedAts(source, {...opts, mode:'structural'});
  const incomplete = await runEvidenceGroundedAts(source, {...opts, pageWords:[100,0,50]});
  assert.ok(incomplete.report.scoreWithheld);
  assert.equal(incomplete.report.semantic, false);
  assert.equal(calls, 0);
  const signedIn = await runEvidenceGroundedAts(source, opts);
  assert.equal(calls, 1);
  assert.ok(signedIn.report.semantic);
  const mapped = all(signedIn).find(c => c.id === 'fact-sections')!.foundItems!;
  const education = mapped.find(f => f.label === 'Education')!;
  assert.equal(education.ok, false);
  assert.match(education.value!, /ACADEMIK STUDIES/);
  assert.notEqual(mapped.find(f => f.label === 'Skills')?.value, 'Experience');
  for (const review of [
    signedIn,
    await runEvidenceGroundedAts(source, {semanticChecks:[]}),
    await runEvidenceGroundedAts(source, {chatFn: async () => { throw Error('offline'); }}),
    await runEvidenceGroundedAts(source, {chatFn: async () => '{bad'}),
  ]) {
    assert.deepEqual(review.result.breakdown, baseline.result.breakdown);
    assert.equal(review.report.overallScore, baseline.report.overallScore);
    assert.equal(review.result.overallScore, baseline.result.overallScore);
    assert.equal(review.report.issueCount, all(review).filter(c=>['fail','warn'].includes(c.status)).length);
    if (review !== signedIn) assert.equal(review.report.semantic, false);
  }
});

test('a real quote cannot launder a fabricated achievement, metric, tool or edit', async () => {
  const raw = concern('impact', [measured, scope.toUpperCase(), scope, 'Generated millions'], {
    focus:'decision', detail:'Invented a platform.', label:'Won prizes', education:'Won awards',
    suggestions: [
      {found:scope,suggestion:'Increased revenue for 120 clients.'},
      {found:scope,suggestion:'Led a team to double retention.'},
      {found:scope,suggestion:'Cut wait times by 50% with Excel.'},
    ],
  });
  const out = await runEvidenceGroundedAts(text, {chatFn: mock(
    raw, raw, concern('vague', [scope, shared]), concern('verbs',[shared]),
  )});
  const checks = all(out);
  const impact = checks.find(c => c.id === 'proof-impact')!;
  const before = scope.replace('120 clients', '120\nclients');
  assert.deepEqual(impact.suggestions, [{found:before, suggestion:'Generated reports for 120 clients daily.'}]);
  assert.equal(impact.quotes?.filter(q => q.text === before).length, 1);
  assert.match(impact.quotes!.find(q => q.text === before)!.tip!, /workload.*decision/i);
  assert.ok(!impact.quotes?.some(q => q.text.includes('70 minutes')));
  assert.ok(checks.flatMap(c => c.quotes ?? []).every(q => out.resumeText.includes(q.text)));
  assert.ok(!checks.some(c => ['semantic-vague','semantic-verbs','semantic-impact','hr-credibility'].includes(c.id)));
  assert.doesNotMatch(JSON.stringify(out), /Invented|50% with Excel|Increased revenue|Led a team|Won (prizes|awards)/);
});

test('skill examples require complete work statements and whole terms, with original casing', async () => {
  const [skills] = await runSemanticReview(text, { chatFn:mock(
    concern('skills', [applied,'SQL, JavaScript, Python, C++',scope], {
      skills_found:['Java','sql','SQL','C++','Python','Analysis)','Photoshop'],
    }),
  )});
  assert.deepEqual(skills.foundItems?.map(f => f.label), ['SQL','C++','Python']);
  assert.deepEqual(skills.quotes?.map(q => q.text), [applied]);
  assert.match(skills.quotes![0].tip!, /Keep SQL/);
  const noUse = await runEvidenceGroundedAts(text, {chatFn:mock(
    concern('skills', ['SQL, JavaScript, Python, C++',applied], {skills_found:['Python','Java']}),
  )});
  assert.equal(noUse.report.semantic, false);
  assert.ok(!all(noUse).some(c => c.id === 'semantic-skills' && c.status === 'pass'));
});

test('no fragment of a measured result, unsupported claim or malformed array becomes feedback', async () => {
  const invalid = await runSemanticReview(text, {chatFn:mock(
    concern('impact', [measured, measured.slice(0,24), '120 clients']),
    concern('skills', [], {skills_found:['Java','C#','Invented']}),
    concern('sections', [], {sections_mapped:[{canonical:'Experience',heading:'processing time'}]}),
    concern('spelling', [], {suggestions: [{found:'reports',suggestion:'reports using SQL'}]}),
    concern('repetition', [], {repetitions:[{word:'clients',count:999}]}),
    concern('jd', [scope]), {id:'semantic-impact',status:'warn',evidence:'string'}, null,
  )});
  assert.deepEqual(invalid, []);
});

test('recount repeated openings and accept only anchored typo corrections', async () => {
  const repeated = text + '\nExperience\n- Used SQL for Regresion tests on order history.';
  const checks = await runSemanticReview(repeated, {chatFn:mock(
    {id:'semantic-impact',status:'warn',evidence:[null,123,{}]},
    concern('repetition', [], {repetitions:[{word:'used', count:999, suggestions:['led']}]}),
    concern('spelling', [], {suggestions:[
      {found:'Regresion', suggestion:'Regression'},
      {found:'absent', suggestion:'absents'},
      {found:'SQL', suggestion:'MySQL'},
    ]}),
  )});
  assert.deepEqual(checks.find(c=>c.id==='semantic-repetition')?.repetitions,
    [{word:'Used',count:2,suggestions:[]}]);
  assert.deepEqual(checks.find(c=>c.id==='semantic-spelling')?.suggestions,
    [{found:'Regresion',suggestion:'Regression'}]);
});

test('a shared skill and result quote gets one actionable highlight and preserves responsibility', async () => {
  const task = 'Helped with testing of SQL reports for 12 clients.';
  const body = text.replace(applied, task);
  const check = await runEvidenceGroundedAts(body, {chatFn:mock(
    concern('skills',[task],{skills_found:['SQL']}),
    concern('impact',[task],{focus:'decision'}),
    concern('verbs',[task],{suggestions:[{found:task,suggestion:'Owned testing for 12 clients.'}]}),
  )});
  const checks = all(check);
  const quotes = checks.flatMap(c=>c.quotes ?? []).filter(q=>q.text===task);
  assert.equal(quotes.length,1);
  assert.match(quotes[0].tip!,/Keep SQL.*decision/);
  assert.deepEqual(checks.flatMap(c=>c.suggestions??[]).filter(s=>s.found===task),
    [{found:task,suggestion:'Helped test SQL reports for 12 clients.'}]);
});

test('skill lists in work history and negated tools are not examples of use', async () => {
  const list = 'SQL, JavaScript, Python, C++';
  const negative = 'Did not use SQL to review customer records.';
  const [inventory] = await runSemanticReview(text + '\nExperience\n- ' + list + '\n- ' + negative,
    {chatFn:mock(concern('skills',[negative,list],{skills_found:list.split(', ')}))});
  assert.deepEqual(inventory.quotes, []);
});
