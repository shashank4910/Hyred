/**
 * Layer A — deterministic ATS fact checks from structured parse.
 * No spelling / skill / vague-language dictionaries.
 */

import type { AtsCheckResult, FileHints } from './ats-checker';
import type { AtsReportCheck, AtsReportFoundItem } from './ats-report';
import type { ParsedResume } from './ats-resume-parse';

function statusSummary(
  status: AtsReportCheck['status'],
  issueCount = 0,
): string {
  if (status === 'locked') return 'Locked';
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
    { label: 'Location', value: c.location, ok: Boolean(c.location) },
  ];
  if (c.github) items.push({ label: 'GitHub profile', value: c.github, ok: true });
  return items;
}

function sectionItems(parsed: ParsedResume): AtsReportFoundItem[] {
  return parsed.sections
    .filter((s) => s.required || s.found || s.label === 'Summary')
    .map((s) => ({ label: s.label, ok: s.found }));
}

/**
 * Build Layer A checks from parse + legacy AtsCheckResult (for parseQuality / fileHints / length).
 */
export function buildFactChecks(
  parsed: ParsedResume,
  result: AtsCheckResult,
): AtsReportCheck[] {
  const checks: AtsReportCheck[] = [];
  const parseStatus: AtsReportCheck['status'] =
    result.parseQuality === 'good'
      ? 'pass'
      : result.parseQuality === 'degraded'
        ? 'warn'
        : 'fail';

  checks.push({
    id: 'fact-parse',
    criterionKey: 'parse',
    label: 'Text extraction',
    status: parseStatus,
    summary: statusSummary(parseStatus),
    detail: result.parseWarning ?? `Extracted ${parsed.wordCount} words. Compare reading order with the original, especially across columns.`,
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
    education: missingRequired.length
      ? 'Recruiters spend seconds looking for a way to reach you. Missing phone or email is the fastest way to lose an interested reader.'
      : missingLinkedIn
        ? 'Phone and email look fine — add LinkedIn so recruiters can verify you quickly.'
        : 'Recruiters spend seconds looking for a way to reach you. Keep phone, email, and LinkedIn easy to find.',
    detail:
      contactStatus === 'pass'
        ? 'Your contact details are complete and easy to find.'
        : missingRequired.length
          ? `Missing: ${missingRequired.map((m) => m.label).join(', ')}.`
          : 'LinkedIn URL missing — add linkedin.com/in/… so recruiters can verify you.',
    passText: 'Your contact details are complete and easy to find.',
    foundItems: contactFound,
  });

  // Essential sections
  const secs = sectionItems(parsed);
  const missingRequiredSecs = secs.filter(
    (s) =>
      !s.ok &&
      parsed.sections.find((p) => p.label === s.label)?.required,
  );
  const missingSummary = secs.some((s) => s.label === 'Summary' && !s.ok);
  let secStatus: AtsReportCheck['status'] = 'pass';
  let secScore = 100;
  if (missingRequiredSecs.length > 0) {
    secStatus = 'fail';
    secScore = Math.max(25, 100 - missingRequiredSecs.length * 30);
  } else if (missingSummary) {
    secStatus = 'warn';
    secScore = 70;
  }

  checks.push({
    id: 'fact-sections',
    weaknessId: 'sectionStructure',
    criterionKey: 'sectionStructure',
    label: 'Essential Sections',
    score: secScore,
    status: secStatus,
    summary: statusSummary(
      secStatus,
      missingRequiredSecs.length + (missingSummary ? 1 : 0),
    ),
    education:
      'ATS systems map your resume into standard sections. Missing or oddly named headings mean whole blocks of your experience get skipped.',
    detail:
      secStatus === 'pass'
        ? `We found the standard sections: ${secs.filter((s) => s.ok).map((s) => s.label).join(', ')}.`
        : missingRequiredSecs.length
          ? `Missing required sections: ${missingRequiredSecs.map((s) => s.label).join(', ')}.`
          : 'No Summary / Profile heading — add a short summary so ATS and recruiters see your pitch first.',
    passText: `We found: ${secs.filter((s) => s.ok).map((s) => s.label).join(', ')}.`,
    foundItems: secs,
  });

  // Bullets vs prose
  const bulletStatus: AtsReportCheck['status'] =
    parsed.bulletCount >= 4 ? 'pass' : parsed.bulletCount >= 1 ? 'warn' : 'fail';
  const proseQuotes = parsed.proseDutyLines.slice(0, 3).map((t) => ({ text: t }));

  checks.push({
    id: 'fact-bullets',
    weaknessId: 'bulletQuality',
    criterionKey: 'bulletQuality',
    label: 'Bullet structure',
    status: bulletStatus,
    summary: statusSummary(
      bulletStatus,
      bulletStatus === 'pass' ? 0 : Math.max(1, proseQuotes.length),
    ),
    education:
      'ATS and recruiters both scan bullets first. Plain paragraphs under Experience often get skipped or mis-parsed.',
    detail:
      bulletStatus === 'pass'
        ? `Found ${parsed.bulletCount} bullet lines — scannable for recruiters and ATS.`
        : parsed.bulletCount === 0
          ? 'No bullet markers found. Rewrite experience as "- " bullets ATS can read.'
          : `Only ${parsed.bulletCount} bullet(s) found — expand experience into clear "- " bullets.`,
    passText: `Found ${parsed.bulletCount} bullet lines.`,
    quotes: bulletStatus === 'pass' ? [] : proseQuotes,
  });

  // Dates — MM/YYYY and Month YYYY both pass; only year-only tenure lines warn
  let dateStatus: AtsReportCheck['status'] = 'pass';
  let dateDetail = 'Your dates include months — ATS can compute experience correctly.';
  const dateQuotes: Array<{ text: string }> = [];

  if (parsed.dateTokens.length === 0) {
    dateStatus = 'warn';
    dateDetail = 'Few or no date tokens found. Add Month/Year (or MM/YYYY) on each role.';
  } else if (parsed.hasMonthInDates) {
    dateStatus = 'pass';
    dateDetail = 'Found month and year dates in the extracted text.';
  } else if (parsed.yearOnlyDateLines.length > 0) {
    dateStatus = 'warn';
    dateDetail =
      'Some tenure lines show years only. Prefer MM/YYYY or Month YYYY so ATS doesn’t under-count experience.';
    dateQuotes.push(...parsed.yearOnlyDateLines.slice(0, 3).map((t) => ({ text: t })));
  }

  checks.push({
    id: 'fact-dates',
    weaknessId: 'dateConsistency',
    criterionKey: 'dateConsistency',
    label: 'Date format',
    status: dateStatus,
    summary: statusSummary(dateStatus, dateQuotes.length),
    education:
      'ATS systems calculate years of experience from dates. Month+year (11/2022 or Nov 2022) is enough — both forms are valid.',
    detail: dateDetail,
    passText: dateDetail,
    quotes: dateQuotes,
  });

  // Length
  const wc = parsed.wordCount;
  const short = wc < 180 && parsed.bulletCount < 4;
  const long = wc > 1400;
  checks.push({
    id: 'fact-length', weaknessId: 'lengthReadability', criterionKey: 'lengthReadability',
    label: 'Length and focus', status: short || long ? 'warn' : 'pass',
    summary: wc + ' words', emptyHint: null,
    detail: wc + ' words. ' + (short ? 'Add the purpose and outcome of a recent project if this is the whole resume.'
      : long ? 'Shorten older roles first. Combine repeated duties and keep distinct outcomes.'
      : 'Keep recent achievements and remove repeated tasks before cutting examples of results.'),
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
      label: 'File Format & Size',
      status: fileStatus,
      summary: statusSummary(fileStatus),
      education:
        'PDF and DOCX parse best. Exotic formats or scanned images often reach the ATS as empty files.',
      detail:
        hints.formatAdvice ??
        `Detected .${hints.extension || 'unknown'} upload.`,
      passText: `You uploaded a .${hints.extension || 'pdf'} file — a format major ATS systems read reliably.`,
    });
  }

  // Format cleanliness from legacy score (columns / fancy chars) — keep as soft fact
  const fmtScore = result.breakdown.formatCleanliness.score;
  const fmtStatus: AtsReportCheck['status'] =
    fmtScore >= 75 ? 'pass' : fmtScore >= 50 ? 'warn' : 'fail';
  checks.push({
    id: 'fact-format',
    weaknessId: 'formatCleanliness',
    criterionKey: 'formatCleanliness',
    label: 'Extracted text layout',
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
