import type { AtsReport, AtsReportCheck as Check } from './ats-report';
import { checkAtsCompatibility, type AtsCheckResult } from './ats-checker';
import { buildFactChecks } from './ats-fact-checks';
import { finishReview } from './ats-review';
import { impactPrompt, needsReview } from './ats-review';
import { parseResumeStructure, resumeContainsEvidence } from './ats-resume-parse';

type Key = keyof AtsCheckResult['breakdown'];
const number =
  /\b\d[\d,.]*\s*(?:%|×|x\b|ms\b|seconds?\b|hours?\b|days?\b|users?\b|calls?\b|requests?\b|clients?\b|teams?\b|accounts?\b|transactions?\b|projects?\b)|[$€£₹]\s*\d/i;
const change =
  /\b(?:reduc\w+|improv\w+|increas\w+|decreas\w+|cut|sav\w+|grew|boost\w+|lower\w+|rais\w+|generat\w+|from .* to)\b/i;
const bullet = /^(?:[-•▪◦*●→▸►‣]|\d+[.)])\s*/;
const heading =
  /^(?:[\w &/]{0,38}\b(?:experience|employment|work history|projects?|education|skills|technologies|qualifications|certifications?|summary|awards|interests))\s*:?$/i;

function passages(text: string) {
  const work: string[] = [],
    other: string[] = [],
    skills: string[] = [];
  let section = '',
    current: string[] | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      current = undefined;
      continue;
    }
    if (heading.test(line) && !bullet.test(line)) {
      section = /experience|employment|work history|project/i.test(line)
        ? 'work'
        : /skills|technologies/i.test(line)
          ? 'skills'
          : 'other';
      current = undefined;
    } else if (section === 'skills') {
      skills.push(line.replace(bullet, ''));
    } else if (bullet.test(line)) {
      current = section === 'work' ? work : other;
      current.push(line.replace(bullet, ''));
    } else if (current && !/[.!?]$/.test(current.at(-1)!) && !/\b(?:19|20)\d\d\b|^[A-Z &]{4,}$/.test(line)) {
      current[current.length - 1] += ' ' + line;
    } else current = undefined;
  }
  const lines = (work.length ? work : other).filter(
    (l) => l.length >= 24 && l.length <= 450 && resumeContainsEvidence(text, l),
  );
  return { lines, skills };
}

export function points(result: AtsCheckResult) {
  const rows = Object.entries(result.breakdown).map(([name, criterion]) => {
    const key = name as Key;
    const weight =
      criterion.weight *
      (result.parseQuality === 'degraded' &&
      ['sectionStructure', 'bulletQuality', 'formatCleanliness'].includes(key)
        ? 0.5
        : 1);
    return { key, weight, score: criterion.score, feedback: criterion.feedback };
  });
  const sum = rows.reduce((n, r) => n + r.weight, 0);
  return rows.map((r) => ({ ...r, earned: (r.weight * r.score) / sum, available: (r.weight * 100) / sum }));
}

// Apply the same evidence to the displayed checks, weighted points and action list.
// Missing pages retain the incomplete report and must never generate content advice.
export function alignReview(report: AtsReport, result: AtsCheckResult, text: string, now = new Date()) {
  if (report.pageWords?.includes(0) || result.parseQuality === 'unreadable') return report;
  const parsed = parseResumeStructure(text);
  const checks = report.categories.filter((c) => !c.locked).flatMap((c) => c.checks);
  const content = report.categories.find((c) => c.id === 'content');
  if (!content) return report;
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
  const sections = get('semantic-sections') ?? get('fact-sections');
  const missing =
    sections?.foundItems?.filter((f) => !f.ok && ['Experience', 'Education', 'Skills'].includes(f.label)) ??
    [];
  if (sections)
    set('sectionStructure', sections, 100 - Math.round((missing.length * 100) / 3), sections.detail);
  const contact = get('fact-contact');
  const absent = [!parsed.contact.email ? 'email' : '', !parsed.contact.phone ? 'phone' : ''].filter(Boolean);
  set(
    'contactInfo',
    contact,
    100 - absent.length * 50,
    absent.length
      ? 'Check your ' + absent.join(' and ') + '. We couldn’t read it.'
      : 'Email and phone found. Check that both are current.',
  );
  const dates = get('fact-dates');
  if (dates)
    set(
      'dateConsistency',
      dates,
      dates.status === 'pass' ? 100 : dates.status === 'warn' ? 50 : 0,
      dates.detail,
    );
  const count = (result.stats.bulletCount = parsed.bulletCount);
  const bullets = get('fact-bullets') ?? add('fact-bullets', 'Bullet structure', '');
  set(
    'bulletQuality',
    bullets,
    Math.min(100, count * 25),
    count +
      ' bullet lines detected. ' +
      (count >= 4
        ? 'Four or more lines meet this check.'
        : 'Use separate bullets for at least four distinct contributions.'),
  );
  const length = get('fact-length');
  if (length) {
    const score = result.breakdown.lengthReadability.score;
    set(
      'lengthReadability',
      length,
      length.status === 'pass' ? 100 : Math.min(score, 95),
      length.status === 'pass'
        ? parsed.wordCount + ' words. The length is within the range for this check.'
        : length.detail,
    );
  }
  // Only flag observable extraction defects. Wide spacing or a dash cannot prove a column error.
  const broken = text.split('\n').filter((l) => /\uFFFD/.test(l));
  const format = get('fact-format');
  if (format) {
    format.label = 'Text readability';
    format.quotes = broken.slice(0, 2).map((text) => ({ text }));
    set(
      'formatCleanliness',
      format,
      broken.length ? 50 : 100,
      broken.length
        ? 'Some characters could not be read. Try exporting a searchable PDF.'
        : 'No unreadable replacement characters found. Layout compatibility depends on the employer’s software.',
    );
  }
  const { lines, skills } = passages(text);
  const measured = lines.filter((l) => number.test(l) && change.test(l));
  const scope = lines.filter((l) => number.test(l) && !change.test(l));
  const examples = lines.filter((l) => !number.test(l) && !/@|\d{7,}|\b\d+\s*years?\b/i.test(l));
  const selected = [
    examples[0],
    examples.find((l) => /optim|analyz|automat/i.test(l) && l !== examples[0] && l.length > 75),
    [...examples].reverse().find((l) => l.length > 65),
  ];
  const impact = add('proof-impact', 'Measurable results', '', [
    ...new Set(selected.filter((x): x is string => !!x)),
  ]);
  impact.quotes?.forEach((q) => {
    q.tip = impactPrompt(q.text);
  });
  const goal = Math.min(3, Math.max(1, lines.length));
  const score = Math.min(
    100,
    Math.round((100 * Math.min(goal, measured.length)) / goal) +
      (measured.length < goal && scope.length ? 10 : 0),
  );
  set(
    'quantifiableAchievements',
    impact,
    score,
    lines.length
      ? 'We found measurable changes in ' +
          measured.length +
          ' of ' +
          lines.length +
          ' work or project bullets. ' +
          (score < 100
            ? 'This check looks for ' +
              goal +
              ' verified ' +
              (goal === 1 ? 'result. ' : 'results. ') +
              (scope.length
                ? 'The volume figure below shows the scale of the project.'
                : 'Use a number only if you can verify it.')
            : 'These examples connect actions to results.')
      : 'No work bullets could be assessed. Describe a task and the result you can verify.',
  );
  if (scope.length) report.highlights = [...new Set([...(report.highlights ?? []), scope[0]])].slice(0, 3);

  // Compare list items with the candidate’s own examples, without assuming a target job.
  const terms = [
    ...new Set(
      skills
        .flatMap((l) => l.replace(/^.*?:/, '').split(/[,;|]/))
        .map((l) => l.trim().replace(/[.]$/, ''))
        .filter((l) => l.length >= 2 && l.length < 40 && l.split(/\s+/).length <= 4),
    ),
  ].slice(0, 60);
  const fold = (s: string) =>
    s
      .toLowerCase()
      .replace(/[-‐]/g, '')
      .replace(/[^\p{L}\d+#]+/gu, ' ')
      .trim();
  const body = ' ' + fold(lines.join(' ')) + ' ';
  const shown = terms.filter((t) => body.includes(' ' + fold(t) + ' '));
  const unused = terms.filter((t) => !shown.includes(t));
  const skillsCheck = add('proof-skills', 'Skills in context', '', unused.slice(0, 2));
  const target = Math.min(terms.length, 3);
  set(
    'skillsOptimization',
    skillsCheck,
    target ? Math.round((100 * Math.min(target, shown.length)) / target) : 0,
    target
      ? shown.length +
          ' listed skills appear in your examples' +
          (shown.length ? ' including ' + shown.slice(0, 3).join(', ') : '') +
          '. ' +
          (shown.length >= target
            ? 'This meets the target of ' + target + '.'
            : 'Show how you used ' +
              (target - shown.length) +
              ' more listed skills in your work, if relevant.')
      : 'We couldn’t connect a readable skills list to work examples. List your tools together and show where you used them.',
  );
  if (skillsCheck.status === 'pass') skillsCheck.quotes = [];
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
  const seen = new Map<string, string>();
  for (const line of lines) {
    const phrase = fold(line).split(' ').slice(0, 4).join(' ');
    const first = seen.get(phrase);
    if (first && phrase.length >= 12) {
      bullets.label = 'Repeated wording';
      bullets.quotes = [{ text: first }, { text: line }];
      set(
        'bulletQuality',
        bullets,
        Math.min(75, result.breakdown.bulletQuality.score),
        count + ' bullet lines detected. Two start the same way. Lead each with the distinct work you did.',
      );
      break;
    }
    seen.set(phrase, line);
  }
  const claim = text.slice(0, 700).match(/\b(\d{1,2})\s+years?\s+(?:of\s+)?(?:[\w-]+\s+){0,3}experience\b/i);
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
    [{ id: 'content', label: 'Content', tier: 'free', locked: false, score: null, issueCount: 0, checks }],
    result,
    parsed.text,
  );
  alignReview(report, result, parsed.text);
  return result;
}
