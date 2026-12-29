import type { AtsReport, AtsReportCheck as Check } from './ats-report';
import { checkAtsCompatibility, type AtsCheckResult } from './ats-checker';
import { buildFactChecks } from './ats-fact-checks';
import { finishReview } from './ats-review';
import { impactPrompt, needsReview } from './ats-review';
import { parseResumeStructure, resumeContainsEvidence } from './ats-resume-parse';

type Key = keyof AtsCheckResult['breakdown'];
import { workEvidence } from './ats-work-evidence';

// Contact is one half of readability. Keep the existing field names for saved scans.
const weights: Record<Key, number> = {
  formatCleanliness: 10,
  contactInfo: 10,
  quantifiableAchievements: 25,
  skillsOptimization: 15,
  bulletQuality: 15,
  sectionStructure: 10,
  dateConsistency: 10,
  lengthReadability: 5,
};

export function points(result: AtsCheckResult) {
  const total = Object.values(result.breakdown).reduce((n, row) => n + row.weight, 0) || 100;
  return (Object.keys(result.breakdown) as Key[]).map((key) => {
    const row = result.breakdown[key];
    return {
      key,
      ...row,
      earned: (row.score * row.weight) / total,
      available: (100 * row.weight) / total,
    };
  });
}

export function scoreGroups(result: AtsCheckResult) {
  const rows = points(result);
  const group = (name: string, ...keys: Key[]) => {
    const parts = rows.filter((r) => keys.includes(r.key));
    return {
      name,
      earned: +parts.reduce((n, r) => n + r.earned, 0).toFixed(2),
      available: +parts.reduce((n, r) => n + r.available, 0).toFixed(2),
      feedback: parts.map((r) => r.feedback).join(' '),
    };
  };
  return [
    group('Readability and contact details', 'formatCleanliness', 'contactInfo'),
    group('Experience and results', 'quantifiableAchievements'),
    group('Skills in context', 'skillsOptimization'),
    group('Writing clarity', 'bulletQuality'),
    group('Sections', 'sectionStructure'),
    group('Dates and consistency', 'dateConsistency'),
    group('Length and focus', 'lengthReadability'),
  ];
}

// Incomplete extractions get recovery instructions only. Do not let an old internal
// score, job match or content criticism escape into copy, history or Studio.
function withhold(report: AtsReport, result: AtsCheckResult, reason: string) {
  result.parseQuality = 'unreadable';
  result.parseWarning = reason;
  result.overallScore = report.overallScore = 0;
  delete result.jdMatch;
  result.detectedIssues = [reason];
  result.topImprovements = [reason];
  result.goodPractices = [];
  report.scoreWithheld = true;
  report.highlights = [];
  report.semantic = false;
  report.issueCount = 1;
  report.categories = [
    {
      id: 'content',
      label: 'Reading check',
      tier: 'free',
      locked: false,
      score: null,
      issueCount: 1,
      checks: [
        {
          id: 'fact-parse',
          criterionKey: 'parse',
          label: 'Text extraction',
          summary: 'Review',
          status: 'warn',
          detail: reason,
          quotes: [],
        },
      ],
    },
  ];
  return report;
}

// Apply the same evidence to the displayed checks, weighted points and action list.
// Missing pages retain the incomplete report and must never generate content advice.
export function alignReview(report: AtsReport, result: AtsCheckResult, text: string, now = new Date()) {
  const parsed = parseResumeStructure(text);
  result.stats.wordCount = parsed.wordCount;
  result.stats.bulletCount = parsed.bulletCount;
  result.stats.sectionCount = parsed.sections.filter((s) => s.found).length;
  const missingPages = report.pageWords?.flatMap((n, i) => (n ? [] : [i + 1])) ?? [];
  if (missingPages.length)
    return withhold(
      report,
      result,
      'We couldn’t read PDF page ' +
        missingPages.join(', ') +
        '. Export a searchable PDF or upload the original Word document and scan again.',
    );
  if (result.parseQuality === 'unreadable' || parsed.wordCount < 50)
    return withhold(
      report,
      result,
      'We could read only ' +
        parsed.wordCount +
        ' words. Try selecting text in the file. If you can’t, export a searchable PDF or upload a Word document.',
    );
  const evidence = workEvidence(text);
  const { lines, templates } = evidence;
  const garbled = (text.match(/\uFFFD/g)?.length ?? 0) > Math.max(10, parsed.wordCount / 8);
  if (
    garbled ||
    (!lines.length && (!result.stats.sectionCount || result.parseQuality === 'degraded')) ||
    new Set(parsed.lines.map((l) => l.trim()).filter(Boolean)).size < 4
  )
    return withhold(
      report,
      result,
      'We couldn’t separate your work examples from the rest of the document. Check the reading order or upload a searchable file with separate section headings.',
    );
  if (new Set(templates).size >= 3)
    return withhold(
      report,
      result,
      'Several template prompts appear in this file. Replace the sample text with your own projects, skills and dates, then scan again.',
    );
  result.parseQuality = 'good';
  delete result.parseWarning;
  for (const key of Object.keys(weights) as Key[]) result.breakdown[key].weight = weights[key];
  const checks = report.categories.filter((c) => !c.locked).flatMap((c) => c.checks);
  const content = report.categories.find((c) => c.id === 'content');
  if (!content)
    return withhold(
      report,
      result,
      'We couldn’t assemble the report. Try scanning the original file again.',
    );
  const get = (id: string) => checks.find((c) => c.id === id);
  const set = (key: Key, check: Check | undefined, score: number, detail: string) => {
    const row = result.breakdown[key];
    row.score = score;
    row.feedback = detail;
    if (check) {
      check.criterionKey = key;
      check.detail = detail;
      check.status = score === 100 ? 'pass' : score < 45 ? 'fail' : 'warn';
      check.summary = score === 100 ? 'Checked' : 'Review';
    }
  };
  const add = (id: string, label: string, detail: string, examples: string[] = []) => {
    const c: Check = {
      id,
      label,
      detail,
      status: 'warn',
      summary: 'Review',
      quotes: examples.filter((t) => resumeContainsEvidence(text, t)).map((text) => ({ text })),
    };
    content.checks.push(c);
    return c;
  };
  const found = (label: string) => parsed.sections.some((s) => s.label === label && s.found);
  const projectTrack = !found('Experience') && found('Projects') && found('Education');
  const sections =
    get('fact-sections') ?? get('semantic-sections') ?? add('fact-sections', 'Sections', '');
  const required = [projectTrack ? 'Projects' : 'Experience', 'Education', 'Skills'];
  const missing = required.filter((label) => !found(label));
  sections.foundItems = parsed.sections
    .filter((s) => s.found || required.includes(s.label))
    .map((s) => ({ label: s.label, ok: s.found }));
  set(
    'sectionStructure',
    sections,
    100 - Math.round((missing.length * 100) / 3),
    missing.length
      ? 'We couldn’t identify ' +
          missing.join(' or ') +
          '. Check the heading and reading order first. ' +
          (missing.includes('Experience')
            ? 'If you’re starting out, use a Projects section to describe what you built.'
            : 'Use a separate heading above each section.')
      : 'Identified ' + required.join(', ') + '.',
  );
  const contact = get('fact-contact') ?? add('fact-contact', 'Contact details', '');
  const absent = [!parsed.contact.email ? 'email' : '', !parsed.contact.phone ? 'phone' : ''].filter(
    Boolean,
  );
  set(
    'contactInfo',
    contact,
    100 - absent.length * 50,
    absent.length
      ? 'We couldn’t read your ' +
          absent.join(' or ') +
          '. Check the original and put current contact details in plain text near your name.'
      : 'Email and phone found. Check that both are current.',
  );
  const dates = get('fact-dates') ?? add('fact-dates', 'Dates', 'Check the dates for each role.');
  const projectDates = projectTrack && !found('Experience');
  set(
    'dateConsistency',
    dates,
    projectDates ? 100 : dates.status === 'pass' ? 100 : dates.status === 'fail' ? 25 : 65,
    projectDates ? 'No employment dates required for a project portfolio.' : dates.detail,
  );

  const count = parsed.bulletCount;
  const writing = get('fact-bullets') ?? add('fact-bullets', 'Writing clarity', '');
  writing.label = 'Writing clarity';
  const { repeated, vague, wordy, workMarkers } = evidence;
  const prose = lines.length >= 4 && !workMarkers && !count;
  const writingTips = [
    repeated.length && 'Two examples start the same way. Lead each with the specific action you took.',
    vague.length && 'Replace vague openings with the action you personally took.',
    wordy.length && 'Split the longest example into an action and a short result.',
    prose &&
      'No list markers came through. If your work is in paragraphs, separate distinct contributions for easier reading.',
    templates.length && 'Replace the remaining template text with your own details.',
  ].filter(Boolean);
  const tips = new Map<string, string>();
  const suggest = (line: string | undefined, tip: string) => {
    if (line && !tips.has(line)) tips.set(line, tip);
  };
  suggest(templates[0], 'Replace this sample text with your own information.');
  suggest(repeated[0], 'Give each example a distinct opening.');
  suggest(repeated[1], 'Start with what you did differently here.');
  suggest(vague[0], 'Which specific action did you take? Start with that verb.');
  suggest(wordy[0], 'Keep one main action in this sentence and put the outcome next.');
  if (prose) suggest(lines[0], 'Keep this example separate from the next contribution.');
  writing.quotes = [...tips]
    .filter(([line]) => resumeContainsEvidence(text, line))
    .map(([text, tip]) => ({ text, tip }));
  const writingLoss =
    (repeated.length ? 20 : 0) +
    Math.min(30, vague.length * 10) +
    Math.min(30, wordy.length * 10) +
    (prose ? 10 : 0) +
    (templates.length ? 25 : 0);
  set(
    'bulletQuality',
    writing,
    Math.max(0, 100 - writingLoss),
    count +
      ' bullet lines detected. ' +
      (writingTips.join(' ') || 'No repeated openings, long examples or vague introductions flagged.'),
  );
  const length = get('fact-length') ?? add('fact-length', 'Length and focus', '');
  const wc = parsed.wordCount;
  const short = wc < (projectTrack ? 120 : 180),
    long = wc > 1100;
  set(
    'lengthReadability',
    length,
    short
      ? Math.round((wc / (projectTrack ? 120 : 180)) * 100)
      : long
        ? Math.max(30, 100 - Math.ceil((wc - 1100) / 100) * 10)
        : 100,
    wc +
      ' words. ' +
      (short
        ? 'Check for missing text. If this is complete, describe a project, your contribution and the outcome.'
        : long
          ? 'Review older or repeated details first. Keep recent work that supports the role you want.'
          : 'Within the length range for this check.'),
  );
  if (long && (wordy.length || repeated.length))
    length.quotes = [{ text: wordy[0] ?? repeated[0], tip: 'Consider shortening this example.' }];
  const broken = parsed.lines.filter((l) => l.includes('\uFFFD'));
  const format = get('fact-format') ?? add('fact-format', 'Text readability', '');
  format.label = 'Text readability';
  format.quotes = broken.slice(0, 2).map((text) => ({ text }));
  set(
    'formatCleanliness',
    format,
    broken.length ? 50 : 100,
    broken.length
      ? 'Some characters could not be read. Export a searchable PDF and check these lines.'
      : 'No unreadable replacement characters found.',
  );
  const { measured, scope, shown, unused } = evidence;
  const needsOutcome = [...evidence.practical, ...evidence.needsOutcome];
  const goal = projectTrack ? 2 : 3;
  const examples = [
    ...new Set([
      needsOutcome[0],
      needsOutcome.find(
        (l) => /optim|analyz|automat/i.test(l) && l !== needsOutcome[0] && l.length > 65,
      ),
      ...needsOutcome,
    ]),
  ]
    .filter((s): s is string => !!s)
    .slice(0, 3);
  const impact = add('proof-impact', 'Experience and results', '', examples);
  impact.quotes?.forEach((q) => {
    q.tip = impactPrompt(q.text);
    q.canRewrite = evidence.practical.includes(q.text);
  });
  const outcomeShare = Math.min(1, measured.length / goal);
  const density = measured.length / Math.max(lines.length, 1);
  const impactScore = Math.round(
    30 * Math.min(1, new Set(lines).size / goal) +
      45 * outcomeShare +
      20 * Math.min(1, density * 3) +
      (scope.length || measured.length ? 5 : 0),
  );
  set(
    'quantifiableAchievements',
    impact,
    impactScore,
    lines.length
      ? 'We found measurable changes in ' +
          measured.length +
          ' of ' +
          lines.length +
          ' work or project examples. ' +
          (impactScore === 100
            ? 'The examples connect specific actions to results.'
            : (scope.length ? 'Workload shows scale. ' : '') +
              'Describe what changed for a customer or team. Use a figure only if you can verify it.')
      : projectTrack
        ? 'For each project, describe what you built, the tools you used and how you checked that it worked.'
        : 'We couldn’t separate specific contributions. Check the text under Experience or Projects and describe one action and its result.',
  );
  if (impactScore === 100) impact.quotes = [];
  else if (!lines.length && projectTrack)
    impact.quotes = evidence.projectTitles
      .slice(0, 2)
      .map((text) => ({ text, tip: 'What did you build or improve in this project?' }));
  report.highlights = [...measured, ...scope].slice(0, 3);

  const termCount = shown.length + unused.length;
  const target = Math.min(termCount, projectTrack ? 2 : 3);
  const skillsCheck = add('proof-skills', 'Skills in context', '', unused.slice(0, 3));
  const skillsScore = target && lines.length ? Math.round(100 * Math.min(1, shown.length / target)) : 0;
  if (!lines.length || !target) {
    // A reading gap is already handled by the sections or experience check.
    // Do not infer the absence of skills or take another deduction.
    const detail = !target
      ? 'We couldn’t isolate a skills list.'
      : 'We couldn’t isolate work examples to compare against your list.';
    result.breakdown.skillsOptimization = { weight: 0, score: 0, feedback: detail };
    skillsCheck.status = 'info';
    skillsCheck.summary = 'Not assessed';
    skillsCheck.detail = detail + ' No points deducted for this check.';
    skillsCheck.quotes = [];
  } else {
    set(
      'skillsOptimization',
      skillsCheck,
      skillsScore,
      shown.length +
        ' of ' +
        termCount +
        ' listed skills appear in work examples' +
        (shown.length ? ', including ' + shown.slice(0, 3).join(', ') : '') +
        '. ' +
        (skillsScore === 100
          ? 'The examples show where you used these skills.'
          : 'Choose a relevant skill and name the task you used it for. Leave out skills you haven’t used.'),
    );
    if (skillsScore === 100) skillsCheck.quotes = [];
    else
      skillsCheck.quotes?.forEach(
        (q) => (q.tip = 'Where did you use ' + q.text + '? Name a project or task, if relevant.'),
      );
  }
  const fold = (s: string) => s.toLowerCase().replace(/-/g, '');
  const parse = get('fact-parse');
  if (parse?.status === 'pass') parse.detail = 'Read ' + parsed.wordCount + ' words from the document.';
  const variants = new Map<string, Set<string>>();
  for (const token of text.match(/\b[A-Za-z][A-Za-z-]{3,}\b/g) ?? []) {
    const key = fold(token);
    if (!variants.has(key)) variants.set(key, new Set());
    variants.get(key)!.add(token);
  }
  for (const forms of variants.values()) {
    const a = [...forms].find((s) => s.includes('-')),
      b = [...forms].find((s) => !s.includes('-') && /[a-z][A-Z]|^[A-Z]{2}/.test(s));
    if (a && b) {
      add(
        'proof-spelling',
        'Use one tool name',
        'You use both “' + a + '” and “' + b + '”. Use the official spelling consistently.',
        [a, b],
      );
      break;
    }
  }
  const claim = text
    .slice(0, 700)
    .match(/(?<![\d.])(\d{1,2})\s+years?\s+(?:of\s+)?(?:[\w-]+\s+){0,3}experience\b/i);
  const role = text.match(/\b(0?[1-9]|1[0-2])[\/.\-](20\d\d)\s*-\s*(?:present|current|now)\b/i);
  if (
    role &&
    claim &&
    (now.getUTCFullYear() - Number(role[2])) * 12 + now.getUTCMonth() + 1 - Number(role[1]) >=
      (Number(claim[1]) + 1) * 12
  ) {
    add(
      'proof-tenure',
      'Check your years of experience',
      'Your summary says “' +
        claim[0] +
        '”, but one role runs from ' +
        role[0] +
        '. Confirm whether the summary refers to a specialty or needs updating.',
      [claim[0], role[0]],
    );
  }
  const rows = points(result);
  report.overallScore = result.overallScore = Math.round(rows.reduce((n, r) => n + r.earned, 0));
  const loss = (c: Check) => {
    const r = rows.find((r) => r.key === c.criterionKey);
    return r ? r.available - r.earned : 0;
  };
  const revised = report.categories.filter((c) => !c.locked).flatMap((c) => c.checks);
  for (const cat of report.categories)
    if (!cat.locked) cat.issueCount = cat.checks.filter(needsReview).length;
  const issues = revised.filter(needsReview).sort((a, b) => loss(b) - loss(a));
  report.issueCount = issues.length;
  result.detectedIssues = issues.map((i) => i.detail);
  result.topImprovements = result.detectedIssues.slice(0, 3);
  result.goodPractices = revised.filter((c) => c.status === 'pass').map((c) => c.detail);
  return report;
}

// Studio comparisons must use the same rubric as the guest report.
export function scoreDraft(text: string, filename?: string, job?: string) {
  const result = checkAtsCompatibility(text, filename, job);
  const parsed = parseResumeStructure(text);
  const checks = buildFactChecks(parsed, result);
  const report = finishReview(
    [
      {
        id: 'content',
        label: 'Content',
        tier: 'free',
        locked: false,
        score: null,
        issueCount: 0,
        checks,
      },
    ],
    result,
    parsed.text,
  );
  alignReview(report, result, parsed.text);
  return result;
}
