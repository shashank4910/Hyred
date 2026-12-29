import type { AtsReportCheck as Check, AtsReportCategory, AtsReport } from './ats-report';
import type { AtsCheckResult } from './ats-checker';
import { resumeContainsEvidence } from './ats-resume-parse';

export function needsReview(c: Check) {
  return c.status === 'fail' || c.status === 'warn';
}

function note(
  id: string,
  label: string,
  detail: string,
  status: Check['status'] = 'info',
  lines: string[] = [],
): Check {
  return {
    id,
    label,
    detail,
    status,
    summary: status === 'info' ? 'Not assessed' : status === 'pass' ? 'Checked' : 'Review',
    quotes: lines.map((text) => ({ text })),
    emptyHint: null,
    criterionKey: 'premium',
  };
}

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const marker = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|0?[1-9]|1[0-2])[\s.'’/-]+(?:19|20)\d{2}`;
const range = new RegExp(
  `\\b(${marker})\\s*(?:[-–—]|to|until|till)\\s*(${marker}|present|current|now|date|till date)\\b`,
  'i',
);
function monthIndex(value: string) {
  const y = value.slice(-4);
  if (!/^\d{4}$/.test(y)) return Infinity;
  const m = parseInt(value, 10) || months.indexOf(value.toLowerCase().slice(0, 3)) + 1;
  return Number(y) * 12 + m - 1;
}
function monthLabel(i: number) {
  const m = months[i % 12];
  return m[0].toUpperCase() + m.slice(1) + ' ' + Math.floor(i / 12);
}

export function timeline(text: string) {
  const dates: { start: number; end: number; line: string }[] = [];
  let work = false,
    uncertain = false;
  for (const line of text.split('\n').map((s) => s.trim())) {
    if (
      line.length < 55 &&
      /^(?:(?:professional|relevant|work|career|employment|industry|job)\s+)*(?:experience|employment|work history|employment history|career history|professional background)\s*:?$/i.test(
        line,
      )
    ) {
      work = true;
      continue;
    }
    if (
      /^(education|certifications?|projects?|skills|training|awards?|summary|publications|academic qualifications)\s*:?$/i.test(
        line,
      )
    )
      work = false;
    if (!work || /^[-•*]/.test(line)) continue;
    const match = line.match(range);
    if (!match) {
      if (/\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:\d|present|current)/i.test(line)) uncertain = true;
      continue;
    }
    const start = monthIndex(match[1]),
      end = monthIndex(match[2]);
    if (end < start) uncertain = true;
    else dates.push({ start, end, line: match[0] });
  }
  dates.sort((a, b) => a.start - b.start);
  const id = 'disc-gaps',
    title = 'Employment timeline';
  if (uncertain || dates.length < 2)
    return note(
      id,
      title,
      'Need at least two clear month-to-month job ranges in the experience section. Year-only or reversed ranges cannot establish a gap.',
    );
  const periods: string[] = [],
    lines = new Set<string>();
  let last = dates[0];
  for (const next of dates.slice(1)) {
    const gap = next.start - last.end - 1;
    if (gap >= 6) {
      periods.push(`${monthLabel(last.end + 1)} to ${monthLabel(next.start - 1)} (${gap} months)`);
      lines.add(last.line);
      lines.add(next.line);
    }
    if (next.end > last.end) last = next;
  }
  return periods.length
    ? note(
        id,
        title,
        `Time between listed roles: ${periods.join(', ')}. Check the dates. A break is fine and does not reduce your score.`,
        'warn',
        [...lines],
      )
    : note(
        id,
        title,
        `Compared ${dates.length} dated roles. No interval of six full months or longer between these ranges.`,
        'pass',
        dates.map((d) => d.line),
      );
}

function titleMatch(text: string, job: string) {
  const id = 'tailor-title',
    label = 'Headline match';
  const lines = job
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const explicit = lines.find((l) => /^(?:job title|role|position|title)\s*[:–-]/i.test(l));
  const target = (explicit ?? lines[0] ?? '').replace(
    /^(?:job title|role|position|title)\s*[:–-]\s*/i,
    '',
  );
  const skip = () =>
    note(
      id,
      label,
      'Add a job description with a clear title on its own line to compare your headline.',
    );
  if (
    !target ||
    target.length > 75 ||
    (!explicit &&
      (!/\b(engineer|manager|analyst|designer|developer|specialist|tester|architect|consultant|director|lead|scientist|nurse|accountant|coordinator|associate|officer|writer|administrator|intern)\b/i.test(
        target,
      ) ||
        /[.!?:]|we are|looking for/i.test(target)))
  )
    return skip();
  const heading = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  const stop = heading.findIndex((l) =>
    /^(?:skills|experience|education|summary|professional experience)\b/i.test(l),
  );
  const head = heading.slice(0, stop < 0 ? heading.length : stop);
  const norm = (s: string) =>
    ' ' +
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
      .trim() +
    ' ';
  const hit = head.find((l) => norm(l).includes(norm(target)));
  return hit
    ? note(id, label, `Your introduction contains “${target}”.`, 'pass', [hit])
    : note(
        id,
        label,
        `“${target}” does not appear in the opening lines. If it describes your work, use it in the headline. Keep your actual job titles.`,
        'warn',
      );
}

export function reviewExtras(text: string, result: AtsCheckResult, job = '') {
  const lines = text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const examples = (pattern: RegExp) =>
    lines.filter((l) => l.length > 18 && pattern.test(l)).slice(0, 2);
  const leadership = examples(
    /^(?:[-•*]\s*)?(?:led|managed|mentored|owned|directed|supervised|trained|coached|headed)\b/i,
  );
  const filler = examples(/\b(involved in|helped with|responsible for|participated in|worked on)\b/i);
  const jd = job.trim() ? result.jdMatch : undefined;
  const hard =
    jd && jd.matched.length + jd.missing.length > 0
      ? note(
          'tailor-hard',
          'Job terms',
          `Found ${jd.matched.length} of ${jd.matched.length + jd.missing.length} selected terms. ${jd.missing.length ? 'Check these unmatched terms and add only skills you have used: ' + jd.missing.join(', ') : 'All selected terms appear in the resume.'}`,
          jd.missing.length ? 'warn' : 'pass',
          jd.matched.filter((t) => resumeContainsEvidence(text, t)).slice(0, 5),
        )
      : note(
          'tailor-hard',
          'Job terms',
          'Add a job description with role requirements for a keyword comparison.',
        );
  if (hard.status === 'info') hard.emptyHint = hard.detail;
  return {
    hr: [
      filler.length
        ? note(
            'hr-credibility',
            'Personal contribution',
            'Which part did you own? Start with your specific action and name the deliverable.',
            'warn',
            filler,
          )
        : note(
            'hr-credibility',
            'Personal contribution',
            'No common responsibility-only phrases found. This check cannot verify claims.',
            'pass',
          ),
    ],
    discrimination: [timeline(text)],
    seniority: [
      leadership.length
        ? note(
            'sen-leadership',
            'Leadership examples',
            'These lines describe ownership. For a leadership role, explain the decision you made and who benefited.',
            'pass',
            leadership,
          )
        : note(
            'sen-leadership',
            'Leadership examples',
            'No explicit ownership example detected. Add one only if relevant to the role.',
          ),
    ],
    tailoring: [hard, titleMatch(text, job)],
  };
}

const labels: Record<string, string> = {
  'semantic-spelling': 'Spelling',
  'semantic-skills': 'Skills mentioned',
  'semantic-impact': 'Results and scope',
  'semantic-repetition': 'Repeated wording',
  'semantic-vague': 'Specificity',
  'semantic-verbs': 'Action verbs',
  'semantic-truncated': 'Incomplete entries',
  'semantic-template': 'Placeholder text',
  'semantic-sections': 'Sections',
  'fact-sections': 'Sections',
  'fact-contact': 'Contact details',
  'fact-bullets': 'Bullet structure',
};
const metric = /\b[1-9][\d,.]*\+?\s*(?:scripts?|accounts?|tests?|transactions?|clients?|records?|requests?|users?|teams?|calls?|projects?|applications?|servers?|customers?)\b/i;
const outcome =
  /(?:\d+(?:\.\d+)?\s*(?:%|×|x\b)|(?:from\s+)?\d+[\w ]{0,18}\s+to\s+\d+|(?:saved|reduced by|increased by|cut by|generated)\s*[$£€₹]?\d|[$£€₹]\s*[\d,]+)/i;
export function impactPrompt(line: string) {
  const question = /query|queries|database tuning/i.test(line)
    ? 'How long did the query take before and after tuning?'
    : /report|documentation/i.test(line)
    ? 'Who used this report and what did they decide?'
    : /performance|latency|throughput/i.test(line)
    ? 'What changed in response time, error rate or supported load?'
    : /licen[cs]/i.test(line)
    ? 'How much did licensing costs change?'
    : /splunk|manual/i.test(line)
      ? 'How much manual work or query time did this save?'
      : /regression|testing/i.test(line)
        ? 'Which defect or release risk did the tests uncover?'
      : /release review/i.test(line)
        ? 'What did the review change about the release?'
      : /escalation/i.test(line)
        ? 'How did the number of escalations change?'
        : 'What changed for the team or customer?';
  return (
    (metric.test(line) ? 'The scope is quantified. ' : '') +
    question +
    ' Use a verified figure if available.'
  );
}

export function finishReview(
  categories: AtsReportCategory[],
  result: AtsCheckResult,
  text: string,
  pageWords: number[] = [],
  semantic = false,
): AtsReport {
  const missing = pageWords.flatMap((n, i) => (n ? [] : [i + 1]));
  const strong = text
    .split(/\n(?=\s*[-•*])|\n\n/)
    // Keep wrapped bullets, stopping before the next heading, role or date line.
    .map((block) => block.split('\n').reduce((lines: string[], line, index, all) => {
      if (index === 0 || (lines.length === index && !/[.!?]$/.test(all[index - 1].trim()) &&
          !/^(?:[A-Z][A-Z &/]{3,}|.*\s+at\s+.*|.*\b(?:19|20)\d{2}\b.*)$/.test(line.trim()))) lines.push(line);
      return lines;
    }, []).join('\n'))
    .map((s) => s.trim())
    .filter((s) => /^[-•*]/.test(s) && outcome.test(s) && s.length < 500);
  const seen = new Set<string>();
  for (const cat of categories) {
    cat.score = null;
    if (cat.locked) continue;
    cat.checks = cat.checks.filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      c.label = labels[c.id] ?? c.label;
      delete c.score;
      delete c.education;
      delete c.passText;
      c.quotes = (c.quotes ?? []).filter(
        (q, i, all) =>
          resumeContainsEvidence(text, q.text) && all.findIndex((a) => a.text === q.text) === i,
      );
      if (missing.length && c.id !== 'fact-parse' && c.id !== 'fact-file' &&
          (needsReview(c) || ['fact-length', 'disc-gaps'].includes(c.id))) {
        c.status = 'info';
        c.detail = 'Check again with all pages readable.';
        c.quotes = [];
      }
      if (missing.length && c.id !== 'fact-parse' && c.id !== 'fact-file' && c.status === 'info') {
        c.summary = 'Not assessed';
        return true;
      }
      if (c.id === 'fact-file' && missing.length) {
        c.status = 'info';
        c.summary = 'Not assessed';
        c.detail = 'PDF with incomplete text. Compare each page with the original.';
      }
      if (c.id === 'fact-parse' && missing.length) {
        c.status = 'warn';
        c.detail = `No text extracted on PDF page(s) ${missing.join(', ')}. Check for scans or blank pages. Export a searchable PDF before relying on this score.`;
      }
      if ((c.id === 'semantic-sections' || c.id === 'fact-sections') && c.foundItems?.length) {
        const missingSections = c.foundItems.filter(
          (f) => !f.ok && ['Experience', 'Skills', 'Education'].includes(f.label),
        );
        if (missing.length && missingSections.length) return true;
        c.status = missingSections.length ? 'warn' : 'pass';
        c.detail = missingSections.length
          ? 'Could not identify these section headings — ' +
            missingSections.map((f) => f.label).join(', ') +
            '. Check the heading and reading order before adding content. Recognized: ' + c.foundItems.filter(f=>f.ok).map(f=>f.label).join(', ')
          : 'Found the experience, skills and education sections.';
        c.foundItems = c.foundItems.filter((f) => f.ok || missingSections.includes(f));
        c.quotes = [];
      }
      if (c.id === 'fact-contact' && c.status !== 'info') {
        const absent = c.foundItems?.filter((item) => !item.ok).map((item) => item.label) ?? [];
        if (
          absent.length &&
          !absent.some((label) => ['Phone number', 'Email address'].includes(label))
        ) {
          c.status = 'pass';
          c.foundItems = c.foundItems?.filter((f) => f.ok);
        }
        c.detail =
          needsReview(c) && absent.length
            ? 'Could not identify ' +
              absent.join(', ') +
              '. Check the original before adding anything. LinkedIn and location are optional.'
            : 'Confirm these contact details are current.';
      }
      if (c.id === 'fact-format' && c.status !== 'info') {
        const advice = result.breakdown.formatCleanliness.feedback;
        c.detail = !needsReview(c) ? 'No major reading-order issues detected.' :
          /column|table/i.test(advice)
            ? 'Columns and tables can separate dates from their roles. Keep each job title, employer and date range together in one column.'
            : advice;
      }
      if (c.id === 'fact-dates' && c.status === 'pass')
        c.detail = 'Found month and year dates. Check each role for a start and end month.';
      if (c.id === 'fact-bullets' && c.status === 'pass') {
        const markers = text
          .split('\n')
          .map((l) => l.trim().match(/^([-•▪◦*●])/)?.[1])
          .filter(Boolean);
        const types = [...new Set(markers)];
        c.detail =
          `${result.stats.bulletCount} bullet lines detected.` +
          (types.length ? ' Markers found: ' + types.join(' ') : '');
        if (types.length > 1) {
          c.status = 'warn';
          c.detail += ' Use one style within each list.';
          c.quotes = text.split('\n').map(line=>line.trim())
            .filter(line=>/^[-•▪◦*●]\s+\S/.test(line) && line[0] !== types[0])
            .slice(0, 5).map(text=>({text}));
        }
      }
      if (c.id === 'semantic-impact') {
        if (c.status === 'pass') return false;
        c.quotes = c.quotes
          .filter((q) => !outcome.test(q.text))
          .map((q) => ({ ...q, tip: impactPrompt(q.text) }));
        if (!c.quotes.length) return false;
        c.detail = 'These examples could make the outcome clearer. Keep any existing scope or timing.';
        c.suggestions = [];
      }
      if (c.id === 'semantic-template' && needsReview(c)) {
        c.quotes = c.quotes.filter((q) => !/^(?:page\s*)?\d+\s*(?:of|\/)\s*\d+$/i.test(q.text.trim()));
        if (!c.quotes.length) return false;
      }
      if (c.id === 'semantic-skills') {
        if (needsReview(c)) return false; // Skill gaps require a real job description.
        c.foundItems = c.foundItems?.filter(
          (item) => !item.ok || resumeContainsEvidence(text, item.label),
        );
        if (c.status === 'pass' && !c.foundItems?.length) return false;
        if (c.status === 'pass')
          c.detail =
            'These terms appear in the resume. Check that each important tool also appears in a work example.';
      }
      if (c.id.startsWith('semantic-') && c.status === 'pass' && !c.foundItems?.length) return false;
      if (c.id === 'hr-credibility' && !needsReview(c)) return false;
      if (
        c.id === 'hr-credibility' &&
        cat.id === 'hr' &&
        categories[0].checks.some(
          (x) => needsReview(x) && ['semantic-vague', 'semantic-repetition'].includes(x.id),
        )
      )
        return false;
      if (
        c.id.startsWith('semantic-') &&
        needsReview(c) &&
        !c.quotes.length &&
        !c.suggestions?.length &&
        !c.repetitions?.length &&
        !c.foundItems?.some((f) => !f.ok)
      )
        return false;
      c.summary = c.status === 'info' ? 'Not assessed' : needsReview(c) ? 'Review' : 'Checked';
      return true;
    });
    cat.issueCount = cat.checks.filter(needsReview).length;
  }
  return {
    overallScore: result.overallScore,
    issueCount: categories.reduce((n, c) => n + c.issueCount, 0),
    categories: categories.filter((c) => c.checks.length),
    pageWords,
    semantic,
    highlights: [...new Set(strong)]
      .sort((a, b) => Number(/from .* to /i.test(b)) - Number(/from .* to /i.test(a)))
      .slice(0, 3),
  };
}

export function copyReview(report: AtsReport) {
  return [
    report.scoreWithheld || report.pageWords?.includes(0) ? 'Hyred could not score this document' : 'Hyred resume score ' + report.overallScore + '/100',
    report.issueCount + (report.issueCount === 1 ? ' check to review' : ' checks to review'),
    ...report.categories
      .filter((c) => !c.locked)
      .flatMap((c) => c.checks.flatMap((ch) => [
        ch.label + ' (' + ch.summary + ') ' + ch.detail,
        ...(ch.quotes ?? []).map((q) => '  “' + q.text + '” ' + (q.tip ?? '')),
      ])),
  ].join('\n');
}
