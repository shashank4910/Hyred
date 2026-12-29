import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOutcome, workEvidence } from '../../lib/ats-work-evidence';
import { scoreDraft, alignReview, scoreGroups } from '../../lib/ats-priorities';
import { buildFactChecks } from '../../lib/ats-fact-checks';
import { checkAtsCompatibility } from '../../lib/ats-checker';
import { parseResumeStructure } from '../../lib/ats-resume-parse';
import { copyReview, finishReview } from '../../lib/ats-review';

const intro = [
  'Sample Candidate',
  'name@example.invalid 9876543210',
  'Summary',
  'Analyst with hands-on reporting experience in a regional customer support team.',
  'Technical skills',
  'Tools: SQL, Python, Excel',
  'Work Experience',
  'Analyst 01/2022 - Present',
];
const lines = [
  'Improved SQL response time by 30%.',
  'Saved 40 hours each quarter through Excel automation.',
  'Reduced Python job latency from 800 ms to 300 ms.',
  'Reviewed customer service logs with analysts and documented recurring access problems.',
];
const make = (mark: string) =>
  [...intro, ...lines.map((l) => mark + l), 'Education', 'BSc Engineering 2018'].join('\n');

test('equivalent list glyphs preserve scoring and prose retains the underlying work', () => {
  const base = scoreDraft(make('- '));
  for (const glyph of ['•', '●', '▪', '– ', '✓ ', '\uf0b7', '1. ', '(1) ', '➤ ']) {
    const r = scoreDraft(make(glyph));
    assert.equal(r.stats.bulletCount, 4, glyph);
    assert.equal(r.overallScore, base.overallScore, glyph);
  }
  for (const key of ['quantifiableAchievements', 'skillsOptimization'] as const) {
    assert.equal(base.breakdown[key].score, 100);
    assert.equal(scoreDraft(make('')).breakdown[key].score, base.breakdown[key].score);
  }
  assert.deepEqual(
    scoreGroups(base).map((g) => g.available),
    [20, 25, 15, 15, 10, 10, 5],
  );
  assert.equal(
    scoreDraft(make('- '), undefined, 'Python Excel test role with unrelated requirements and keywords')
      .overallScore,
    base.overallScore,
  );
});

test('workload, zero, target, hypothetical, and negative outcomes do not earn improvement credit', () => {
  for (const s of [
    'Increased sales by 0%.',
    'Reduced bugs by 0.00 percent.',
    'Did not improve output by 80%.',
    'Generated SQL reports for 120 accounts.',
    'Improved processing for 300 users.',
    'Targeted a reduction of 30%.',
    'Failed to save 32 hours across QA teams.',
    'Migrated 40 scripts in 2 months, reducing license costs.',
    'Cut runtime from 5 to 5 seconds.',
    'Built a dashboard for 120 accounts and increased adoption.',
  ])
    assert.equal(isOutcome(s), false, s);
  for (const s of [...lines.slice(0, 3), 'Cut defects from 17 to 0.', 'Generated $20,000 in sales.'])
    assert.equal(isOutcome(s), true, s);
});

test('a populated project label is not a template and projects can replace employment', () => {
  const raw = make('• ')
    .replace('Work Experience', 'Academic Projects')
    .replace(
      'Analyst 01/2022 - Present',
      'Project Name: Archive\nProject Name: Forecast\nProject Name: Billing',
    );
  const r = scoreDraft(raw);
  assert.equal(workEvidence(raw).templates.length, 0);
  assert.equal(r.breakdown.sectionStructure.score, 100);
  assert.equal(r.parseQuality, 'good');
  assert.equal(scoreDraft(raw + '\nYour Name\nMM YYYY\nProject Name').parseQuality, 'unreadable');
});

test('an unreadable page has a recovery instruction and no score in copied results', () => {
  const raw = make('- '),
    result = checkAtsCompatibility(raw),
    parsed = parseResumeStructure(raw);
  const report = finishReview(
    [
      {
        id: 'content',
        label: 'Content',
        tier: 'free',
        locked: false,
        score: null,
        issueCount: 0,
        checks: buildFactChecks(parsed, result),
      },
    ],
    result,
    parsed.text,
    [100, 0],
  );
  alignReview(report, result, parsed.text);
  assert.equal(report.scoreWithheld, true);
  assert.equal(report.issueCount, 1);
  assert.doesNotMatch(copyReview(report), /\/100|add a skill|add an? bullet/i);
  assert.match(copyReview(report), /page 2/i);
});

test('a genuine change does not require a bullet and a lost heading cannot triple charge', () => {
  const r = scoreDraft(make('').replace('Technical skills\nTools: SQL, Python, Excel', ''));
  assert.equal(r.breakdown.skillsOptimization.weight, 0);
  assert.equal(r.breakdown.quantifiableAchievements.score, 100);
  assert.ok(r.detectedIssues.some((d) => d.includes('Skills')));
});

test('keep demonstrated results and dangling line wraps out of rewrite suggestions',()=>{
  const evidence=workEvidence(['Experience','- Built a converter with 95% accuracy.', 'Automated 14-Step Job Pipeline',
    '- Eliminated manual effort and reduced conversion time from days to hours.',
    '- Built an automated pipeline replacing fourteen steps -',
    '- Reviewed incident reports for the engineering team.'].join('\n'));
  assert.deepEqual(evidence.needsOutcome,['Reviewed incident reports for the engineering team.']);
});
