import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeline, reviewExtras, finishReview } from '../../lib/ats-review';
import { compareDraft } from '../../lib/ats-changes';
import { checkAtsCompatibility } from '../../lib/ats-checker';
import { buildFactChecks } from '../../lib/ats-fact-checks';
import { parseResumeStructure } from '../../lib/ats-resume-parse';

const text =
  'Alex Example\nPerformance Engineer\nEXPERIENCE\nLead\nJan 2023 - Present\n- Migrated 40 scripts in 2 months, reducing license costs.\n- Reduced latency by 35%.\nEDUCATION\n2020';
const result = checkAtsCompatibility(text);
test('separate scope and results, count one check, and preserve source evidence', () => {
  const report = finishReview(
    [
      {
        id: 'content',
        label: 'Writing',
        score: 88,
        locked: false,
        tier: 'free',
        issueCount: 4,
        checks: [
          {
            id: 'semantic-impact',
            label: 'impact',
            status: 'warn',
            score: 58,
            summary: '4 issues',
            detail: 'No numbers',
            quotes: [
              { text: text.split('\n')[5] },
              { text: text.split('\n')[6] },
              { text: 'Never appeared in source' },
            ],
          },
        ],
      },
    ],
    result,
    text,
  );
  const item = report.categories[0].checks[0];
  assert.equal(item.score, undefined);
  assert.equal(item.quotes?.length, 1);
  assert.match(item.quotes![0].tip!, /scope is quantified/);
  assert.equal(report.issueCount, 1);
  assert.equal(report.overallScore, result.overallScore);
  assert.equal(report.highlights?.[0], '- Reduced latency by 35%.');
});
test('unknown, overlapping and disjoint periods', () => {
  assert.equal(timeline(text).status, 'info');
  const prior = 'EXPERIENCE\nJan 2019 - Jun 2021\nJan 2020 - Jul 2020\n';
  assert.equal(timeline(prior + 'Jul 2021 - Present').status, 'pass');
  assert.match(timeline(prior + 'Jan 2023 - Present').detail, /18 months/);
  assert.equal(timeline(prior + '2023 - 2024').status, 'info');
});
test('unavailable and comparable targets', () => {
  assert.ok(reviewExtras(text, result).tailoring.every((c) => c.status === 'info'));
  assert.equal(
    reviewExtras(text, result, 'Job title: Performance Engineer').tailoring[1].status,
    'pass',
  );
  assert.equal(reviewExtras(text, result, 'Job title: Data Analyst').tailoring[1].status, 'warn');
});
test('length has no 1200-word cliff and extraction reports a missing PDF page', () => {
  const scores = [1199, 1200, 1201].map(
    (n) => checkAtsCompatibility('example '.repeat(n)).breakdown.lengthReadability.score,
  );
  assert.equal(new Set(scores).size, 1);
  const checks = buildFactChecks(parseResumeStructure(text), result);
  const report = finishReview(
    [
      {
        id: 'content',
        tier: 'free',
        label: 'Structure',
        score: null,
        issueCount: 0,
        locked: false,
        checks,
      },
    ],
    result,
    text,
    [40, 0],
  );
  assert.match(checks.find((c) => c.id === 'fact-parse')!.detail, /page\(s\) 2/);
  assert.ok(!('parseRatePercent' in report));
});
test('small edits, formatting and unchanged drafts are distinct', () => {
  assert.equal(compareDraft(text, text).unchanged, true);
  assert.equal(compareDraft(text, text.replace('\n', ' ')).layout, true);
  const minor = compareDraft(text, text.replace('Lead', 'Team Lead'));
  assert.match(minor.label, /Small wording/);
  assert.deepEqual(minor.after, ['Team Lead']);
  assert.deepEqual(minor.before, ['Lead']);
});

test('job terms skip ordinary capitalized words and retain the actual tools', () => {
  const match = checkAtsCompatibility('Used JMeter and Splunk', undefined,
    'Required skills: JMeter, Splunk. Strong knowledge of Python.').jdMatch!;
  assert.ok(match.matched.includes('jmeter'));
  assert.ok(match.missing.includes('python'));
  assert.ok(!match.missing.includes('required') && !match.missing.includes('strong'));
});

test('only date ranges are quoted as tenure and partial PDFs do not recommend adding content', () => {
  const raw = 'EXPERIENCE\nExample Co | 2022 - 2025\nEDUCATION\nBachelor of Science, 2021\nCertification, 2024';
  const result = checkAtsCompatibility(raw, 'example.pdf');
  const parsed = parseResumeStructure(raw);
  assert.deepEqual(parsed.yearOnlyDateLines, ['Example Co | 2022 - 2025']);
  const checks = buildFactChecks(parsed, result);
  assert.deepEqual(checks.find(c=>c.id==='fact-dates')?.quotes, [{text:'Example Co | 2022 - 2025'}]);
  const report=finishReview([{id:'content',tier:'free',label:'Content',score:null,issueCount:0,locked:false,checks}],result,raw,[20,0]);
  assert.equal(checks.find(c=>c.id==='fact-file')?.status, 'info');
  assert.equal(checks.find(c=>c.id==='fact-length')?.status, 'info');
  assert.equal(report.issueCount,1);
});

test('a readable document can earn all length points and advice follows the same scale', () => {
  for (const n of [150, 350, 1199, 1201, 1400, 1401, 1720]) {
    const raw = 'example '.repeat(n);
    const result = checkAtsCompatibility(raw);
    const c = result.breakdown.lengthReadability;
    const check = buildFactChecks(parseResumeStructure(raw), result).find(c=>c.id==='fact-length')!;
    assert.equal(check.detail, n+' words. '+c.feedback);
    if (n >= 350 && n <= 1400) assert.equal(c.score, 100);
    assert.equal(check.status, n < 350 || n > 1400 ? 'warn' : 'pass');
  }
});

import { preserveMeasuredClaims } from '../../lib/ats-claims';
test('do not tie script migration to a separate accuracy figure', () => {
  const body = 'PROFESSIONAL EXPERIENCE\n- Migrated 40 scripts to JMeter in two months.\n- Built a workflow with\n95% accuracy.\n- Cut time from 90 minutes to 5 minutes.';
  const draft = 'PROFESSIONAL SUMMARY\n- Migrated 40 scripts at 95% accuracy.\n' + body.replace('Migrated', 'Migrate').replace('with\n95%', 'with 95%');
  assert.equal(preserveMeasuredClaims(body, draft), body.replace('with\n95%', 'with 95%'));
  assert.throws(()=>preserveMeasuredClaims(body,body+'\n- Reduced costs by 80%.'),/No credit/);
  assert.throws(()=>preserveMeasuredClaims(body,body+'\n- Migrated 40 scripts at 95% accuracy.'),/No credit/);
});

import { scoreDraft, points } from '../../lib/ats-priorities';
import { validateRewrite } from '../../lib/preview-rewrite';

test('Word bullets survive, empty markers do not count, and all score deductions have evidence',()=>{
  const resume = [
    'Alex Example','alex@example.invalid 9876543210','Summary','Engineer with 2 years of hands-on experience.',
    'Skills and technologies','\uf0b7 Database: SQL','\uf0b7','Work experience','Analyst 08/2019 - Current',
    '● Reviewed SQL performance with the team.',
    '\uf0b7 Prepared reports for the monthly committee.',
    '\uf0b7 Managed capacity planning with the finance team.',
    'Project','\uf0b7 Supports 1000 calls per iteration.','Education','Degree 2019'
  ].join('\n');
  const r=scoreDraft(resume);
  assert.equal(r.stats.bulletCount,5);
  assert.equal(r.breakdown.skillsOptimization.score,100);
  assert.equal(r.breakdown.sectionStructure.score,100);
  assert.equal(r.breakdown.dateConsistency.score,100);
  assert.equal(r.breakdown.formatCleanliness.score,100);
  assert.match(r.breakdown.quantifiableAchievements.feedback,/0 of 4/);
  assert.ok(r.detectedIssues.some(t=>t.includes('08/2019')));
  assert.equal(r.overallScore,Math.round(points(r).reduce((sum,p)=>sum+p.earned,0)));
  for(const p of points(r))if(p.earned<p.available)assert.ok(r.detectedIssues.includes(p.feedback));
  assert.ok(scoreDraft(resume.replace('Reviewed SQL performance with the team.','Reduced SQL runtime by 30%.')).overallScore>r.overallScore);
});

test('guest rewrite preview requires source grounding and preserves figures',()=>{
  const source='Worked with the data team to prepare daily reports for 12 clients.';
  assert.equal(validateRewrite(source,'Prepared daily reports for 12 clients with the data team.'),'Prepared daily reports for 12 clients with the data team.');
  for(const output of [source,'Prepared daily reports for 120 clients.','Increased sales by 50%.','Prepared daily reports for 12 clients with AWS.','<script>test</script>'])
    assert.equal(validateRewrite(source,output),null);
});
