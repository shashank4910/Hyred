/**
 * Layer A — deterministic ATS fact checks from structured parse.
 * No spelling / skill / vague-language dictionaries.
 */

import type { AtsCheckResult, FileHints } from './ats-checker';
import type { AtsReportCheck, AtsReportFoundItem } from './ats-report';
import type { ParsedResume } from './ats-resume-parse';

function statusSummary(status: AtsReportCheck['status'], issueCount = 0): string {
  if (status === 'locked') return 'Locked';
  if (status === 'info') return 'Not assessed';
  if (status === 'pass') return 'No issues';
  if (issueCount <= 0) return status === 'warn' ? '1 issue' : 'Needs work';
  return `${issueCount} issue${issueCount === 1 ? '' : 's'}`;
}

function contactItems(parsed: ParsedResume): AtsReportFoundItem[] {
  const c = parsed.contact;
  const items: AtsReportFoundItem[] = [
    { label: 'Email address', value: c.email, ok: Boolean(c.email) },
    { label: 'Phone number', value: c.phone, ok: Boolean(c.phone) },
    { label: 'LinkedIn profile', value: c.linkedin, ok: Boolean(c.linkedin) },
  ];
  if (c.location) items.push({ label: 'Location', value: c.location, ok: true });
  if (c.github) items.push({ label: 'GitHub profile', value: c.github, ok: true });
  return items;
}

function sectionItems(parsed: ParsedResume): AtsReportFoundItem[] {
  return parsed.sections
    .filter((s) => s.required || s.found)
    .map((s) => ({ label: s.label, ok: s.found }));
}

/**
 * Build Layer A checks from parse + legacy AtsCheckResult (for parseQuality / fileHints / length).
 */
export function buildFactChecks(parsed: ParsedResume, result: AtsCheckResult): AtsReportCheck[] {
  const checks: AtsReportCheck[] = [];
  const parseStatus: AtsReportCheck['status'] =
    result.parseQuality === 'good' ? 'pass' : result.parseQuality === 'degraded' ? 'warn' : 'fail';

  checks.push({
    id: 'fact-parse',
    criterionKey: 'parse',
    label: 'Text extraction',
    status: parseStatus,
    summary: statusSummary(parseStatus),
    detail:
      result.parseWarning ??
      `Extracted ${parsed.wordCount} words. Compare reading order with the original, especially across columns.`,
    emptyHint: null,
  });

  // Contact — status driven by missing required fields (email + phone), LinkedIn warn
  const contactFound = contactItems(parsed);
  const missingRequired = contactFound.filter(
    (i) => (i.label === 'Email address' || i.label === 'Phone number') && !i.ok,
  );
  const missingLinkedIn = contactFound.some((i) => i.label === 'LinkedIn profile' && !i.ok);
  let contactStatus: AtsReportCheck['status'] = 'pass';
  let contactScore = 100;
  if (missingRequired.length > 0) {
    contactStatus = 'fail';
    contactScore = Math.max(20, 100 - missingRequired.length * 40);
  } else if (missingLinkedIn) {
    contactStatus = 'warn';
    contactScore = 70;
  }
  const contactIssueCount =
    missingRequired.length + (missingLinkedIn && contactStatus !== 'pass' ? 1 : 0);

  checks.push({
    id: 'fact-contact',
    weaknessId: 'contactInfo',
    criterionKey: 'contactInfo',
    label: 'Contact Information',
    score: contactScore,
    status: contactStatus,
    summary: statusSummary(contactStatus, contactIssueCount),
    education: 'Keep your email and phone together near your name. A LinkedIn profile is optional.',
    detail: missingRequired.length
      ? `We couldn’t read your ${missingRequired.map((m) => m.label.toLowerCase()).join(' or ')}. Check the original file and its reading order.`
      : missingLinkedIn
        ? 'Email and phone found. We couldn’t identify a LinkedIn profile URL.'
        : 'Email, phone and LinkedIn profile found.',
    passText: 'Email and phone found. Check that both are current.',
    foundItems: contactFound,
  });

  // Essential sections
  const secs = sectionItems(parsed);
  const missingRequiredSecs = secs.filter((s) => !s.ok);
  const secStatus = missingRequiredSecs.length ? 'warn' : 'pass';
  const secScore = Math.max(0, 100 - Math.round((missingRequiredSecs.length * 100) / 3));
  const recognized = secs
    .filter((s) => s.ok)
    .map((s) => s.label)
    .join(', ');

  checks.push({
    id: 'fact-sections',
    weaknessId: 'sectionStructure',
    criterionKey: 'sectionStructure',
    label: 'Essential Sections',
    score: secScore,
    status: secStatus,
    summary: statusSummary(secStatus, missingRequiredSecs.length),
    education: 'Separate headings help readers find your roles, skills and education.',
    detail: missingRequiredSecs.length
      ? `We couldn’t identify ${missingRequiredSecs.map((s) => s.label).join(' or ')}. Check the heading and reading order before adding content.`
      : `Found ${recognized}.`,
    passText: `Found ${recognized}.`,
    foundItems: secs,
  });

  // Bullets vs prose
  const bulletStatus: AtsReportCheck['status'] =
    parsed.bulletCount >= 4 ? 'pass' : parsed.proseDutyLines.length ? 'warn' : 'info';
  const proseQuotes = parsed.proseDutyLines.slice(0, 3).map((t) => ({ text: t }));

  checks.push({
    id: 'fact-bullets',
    weaknessId: 'bulletQuality',
    criterionKey: 'bulletQuality',
    label: 'Bullet structure',
    status: bulletStatus,
    summary: statusSummary(bulletStatus, bulletStatus === 'pass' ? 0 : Math.max(1, proseQuotes.length)),
    education:
      'Short, separate contributions are easier to scan. Some PDF list markers are drawings and may disappear during text extraction.',
    detail:
      bulletStatus === 'pass'
        ? `Found ${parsed.bulletCount} list items.`
        : bulletStatus === 'warn'
          ? 'Check the examples below. If several contributions run together, give each its own line.'
          : 'We couldn’t confirm the list structure. Compare the extracted text with the original file.',
    passText: `Found ${parsed.bulletCount} bullet lines.`,
    quotes: bulletStatus === 'pass' ? [] : proseQuotes,
  });

  // Report only employment dates. Education and project dates do not establish job tenure.
  let dateStatus: AtsReportCheck['status'] = 'info';
  let dateDetail =
    'We couldn’t verify employment dates. If you list jobs, check that each date range appears next to its role.';
  const dateQuotes: Array<{ text: string }> = [];
  if (parsed.yearOnlyDateLines.length) {
    dateStatus = 'warn';
    dateDetail =
      'These ranges show years only. For job dates, add the months if known so the duration is clear.';
    dateQuotes.push(...parsed.yearOnlyDateLines.map((text) => ({ text })));
  } else if (parsed.hasMonthInDates) {
    dateStatus = 'pass';
    dateDetail = 'Found month and year dates for work. Check the start and end of each role.';
  }

  checks.push({
    id: 'fact-dates',
    weaknessId: 'dateConsistency',
    criterionKey: 'dateConsistency',
    label: 'Date format',
    status: dateStatus,
    summary: statusSummary(dateStatus, dateQuotes.length),
    education: 'Use a month and year for each job date, such as Nov 2022 or 11/2022.',
    detail: dateDetail,
    passText: dateDetail,
    quotes: dateQuotes,
  });

  // Length
  const wc = parsed.wordCount;
  const length = result.breakdown.lengthReadability;
  const needsLengthReview = wc > 1400 || length.score < 80;
  checks.push({
    id: 'fact-length',
    weaknessId: 'lengthReadability',
    criterionKey: 'lengthReadability',
    label: 'Length and focus',
    status: needsLengthReview ? 'warn' : 'pass',
    summary: wc + ' words',
    emptyHint: null,
    detail: wc + ' words. ' + length.feedback,
  });

  // File format
  const hints: FileHints | undefined = result.fileHints;
  if (hints) {
    const fq = hints.formatQuality;
    const fileStatus: AtsReportCheck['status'] =
      fq === 'best' || fq === 'good' ? 'pass' : fq === 'poor' ? 'fail' : 'warn';
    checks.push({
      id: 'fact-file',
      criterionKey: 'formatCleanliness',
      label: 'File type',
      status: fileStatus,
      summary: statusSummary(fileStatus),
      education:
        'PDF and DOCX parse best. Exotic formats or scanned images often reach the ATS as empty files.',
      detail: hints.formatAdvice ?? `Detected .${hints.extension || 'unknown'} upload.`,
      passText: `You uploaded a .${hints.extension || 'pdf'} file — a format major ATS systems read reliably.`,
    });
  }

  // Format cleanliness from legacy score (columns / fancy chars) — keep as soft fact
  const fmtScore = result.breakdown.formatCleanliness.score;
  const fmtStatus: AtsReportCheck['status'] = fmtScore >= 75 ? 'pass' : fmtScore >= 50 ? 'warn' : 'fail';
  checks.push({
    id: 'fact-format',
    weaknessId: 'formatCleanliness',
    criterionKey: 'formatCleanliness',
    label: 'Resume layout',
    score: fmtScore,
    status: fmtStatus,
    summary: statusSummary(fmtStatus, fmtStatus === 'pass' ? 0 : 1),
    education:
      'Fancy characters, tables and text boxes confuse ATS parsers. Clean, simple formatting keeps every line readable.',
    detail: result.breakdown.formatCleanliness.feedback,
    passText: 'No major formatting traps detected from the extracted text.',
  });

  return checks;
}
