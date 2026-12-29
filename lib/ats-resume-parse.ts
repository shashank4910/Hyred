/**
 * Structured resume parse for evidence-grounded ATS.
 * Deterministic extract only — no meaning / spelling / skill dictionaries.
 */

import {
  labelForLine,
  sectionForLine,
  separateHeading,
  stripBullet,
  type ResumeSection,
} from './ats-structure';
export { sectionForLine, stripBullet } from './ats-structure';

export interface ParsedContact {
  email?: string;
  phone?: string;
  linkedin?: string;
  github?: string;
  location?: string;
}

export interface ParsedSection {
  label: string;
  found: boolean;
  required: boolean;
}

export interface ParsedResume {
  /** Ligature-normalized, CRLF-normalized text */
  text: string;
  lines: string[];
  wordCount: number;
  charCount: number;
  contact: ParsedContact;
  sections: ParsedSection[];
  bulletCount: number;
  /** Experience-like lines that are not proper bullets */
  proseDutyLines: string[];
  /** Date-like tokens found (MM/YYYY, Month YYYY, YYYY–YYYY, etc.) */
  dateTokens: string[];
  /** True when at least one token includes a month (name or MM/) */
  hasMonthInDates: boolean;
  /** Years present without any month nearby on the same line */
  yearOnlyDateLines: string[];
}

export function isLikelySectionHeading(line: string): boolean {
  return sectionForLine(line) !== undefined;
}

/** Normalize PDF ligatures and line endings so substring grounding works. */
export function normalizeResumeText(raw: string): string {
  return (
    raw
      // Word embeds Symbol bullets as U+F0B7 in many otherwise searchable PDFs.
      .replace(/^[ \t]*[\uf0b7●•][ \t]*(?=\S)/gm, '• ')
      .replace(/^[ \t]*[\uf0b7●•][ \t]*$/gm, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      // Common Latin ligatures from PDF extractors
      .replace(/\uFB00/g, 'ff')
      .replace(/\uFB01/g, 'fi')
      .replace(/\uFB02/g, 'fl')
      .replace(/\uFB03/g, 'ffi')
      .replace(/\uFB04/g, 'ffl')
      .replace(/\uFB05/g, 'ft')
      .replace(/\uFB06/g, 'st')
      .replace(/\u2018|\u2019/g, "'")
      .replace(/\u201C|\u201D/g, '"')
      .replace(/\u2013|\u2014/g, '-')
      .replace(/\u00A0/g, ' ')
      .trim()
  );
}

// Restrict phone searches to individual lines. A year range and the next
// line's postal code must never combine into a phone number.
function findPhone(lines: string[]): string | undefined {
  for (const [i, line] of lines.entries()) {
    const labelled = /\b(?:mob(?:ile)?|cell|tel(?:ephone)?|phone|contact|ph)\b/i.test(line);
    for (const m of line.matchAll(/(?:\(\+\d{1,3}\)\s*)?(?:\+|\()?\d(?:[ ().-]*\d){7,}/g)) {
      const value = m[0];
      const digits = value.replace(/\D/g, '');
      if (digits.length > 15 || (digits.length < 10 && !labelled && !value.includes('+'))) continue;
      const before = line.slice(0, m.index);
      const after = line.slice(m.index! + value.length);
      if (
        (!labelled && !value.startsWith('+') && /[\w@/.-]$/.test(before)) ||
        /\b(?:id|roll|zip|pin|passport|dob|birth|registration|account)\s*[:#-]?\s*$/i.test(before) ||
        /^[\w@/%]|^\s*(?:users|requests|customers|records|transactions)\b/i.test(after)
      )
        continue;
      if (/\b(?:19|20)\d\d\s*[-. ]\s*(?:19|20)\d\d\b/.test(value)) continue;
      if (i >= 12 && !labelled && !value.includes('+') && !line.includes('@') && !line.startsWith(value))
        continue;
      // A PDF can emit each digit as a separate text run.
      return /\d \d \d \d/.test(value) ? value.replace(/ /g, '') : value;
    }
  }
}

function extractContact(text: string): ParsedContact {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const phone = findPhone(lines);
  // A PDF may wrap immediately after a domain dot. Only rejoin a short, isolated suffix.
  const joined = text
    .replace(/[ \t]*@[ \t]*/g, '@')
    .replace(/(@[\w.-]+\.)[ \t]*\n[ \t]*([a-z]{2,6})[ \t]*(?=\n|$)/gi, '$1$2');
  const address = /(?<![\w.+-])[\w+-]+(?:\.[\w+-]+)*@(?:[\w-]+\.)+[a-z]{2,}\b/i;
  let email = joined.replace(/^[ \t]*e-?mail[ \t]*[-:][ \t]*/gim, '').match(address)?.[0];
  if (!email) {
    for (const line of lines.filter((l) => l.includes('@'))) {
      // Recover a letter-spaced address only after an unambiguous delimiter.
      const tail = line
        .split(/(?:\d(?:[ -]*\d){9,}\s+|[|:])/)
        .at(-1)!
        .trim();
      const compact = tail.replace(/[ \t]/g, '');
      if (compact.match(address)?.[0] === compact && tail.split(/\s+/).every((w) => w.length <= 5)) {
        email = compact;
        break;
      }
    }
  }
  const linkedin = text.match(/\blinkedin\.com\/(?:in|pub)\/[\w%-]+/i)?.[0];
  const github = text.match(/\bgithub\.com\/[A-Za-z0-9_-]+/i)?.[0];
  const top = lines.slice(0, 12).filter((line) => !/\b(?:19|20)\d{2}\b/.test(line));
  const location = top
    .map(
      (line) =>
        line.match(
          /(?:^|[|•]\s*|Location:\s*)([A-Z][a-z]{2,}(?: [A-Z][a-z]+)?,[ \t]*[A-Z][a-zA-Z]+(?: [A-Z][a-z]+)?)(?=\s*(?:$|[|•]))/,
        )?.[1],
    )
    .find(Boolean);
  return { email, phone, linkedin, github, location };
}

const year = String.raw`(?:19|20)\d{2}`;
const month = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
// The apostrophe disambiguates short years from calendar days ("May 12").
// Include text runs stuck to a preceding word ("EmployerSep 2024").
const namedMonth = new RegExp(
  String.raw`\b${month}\.?\s*(?:'\s*(?:${year}|\d{2})|[ /,-]?\s*${year})\b`,
  'i',
);
// Short years without an apostrophe need range context ("Jun 23 - Jan 24").
const shortRange = new RegExp(
  String.raw`\b${month}\.?[ -]\d{2}\s*(?:-|to)\s*(?:${month}\.?[ -]\d{2}|present|current|now)\b`,
  'i',
);
const numericMonth = /(?<![\d./-])\b(?:0?[1-9]|1[0-2])[/-](?:19|20)\d{2}\b/;
const yearsOnly = /\b(?:19|20)\d{2}\s*(?:-|to)\s*(?:(?:19|20)\d{2}|present|current|now|till date)\b/i;
const educationOrPersonal =
  /\b(?:dob|date of birth|born|graduat(?:ed|ion)|university|college|school|bachelor|master(?:'s| of)|degree|gpa|cgpa)\b/i;

function extractStructure(lines: string[]) {
  const labels = lines.map(labelForLine);
  const combinedEducation = lines.some(
    (l, i) => labels[i] === 'Education' && /\bcertifications?\b/i.test(l),
  );
  const sections = (
    ['Experience', 'Education', 'Skills', 'Summary', 'Projects', 'Certifications'] as const
  ).map((label) => ({
    label,
    required: ['Experience', 'Education', 'Skills'].includes(label),
    found: labels.includes(label) || (label === 'Certifications' && combinedEducation),
  }));
  const dateTokens = new Set<string>();
  const yearOnlyDateLines = new Set<string>();
  const proseDutyLines: string[] = [];
  let hasMonthInDates = false;
  let bulletCount = 0;
  let section: ResumeSection | undefined;
  let sectionStart = 0;

  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (labels[i]) {
      section = sectionForLine(line);
      sectionStart = i + 1;
      continue;
    }
    const body = stripBullet(line);
    const marked = body !== line;
    if (
      marked &&
      /\p{L}/u.test(body) &&
      !/^(?:\S+@\S+|https?:\/\/|linkedin\.com|\+?[\d() -]{9,})/i.test(body)
    )
      bulletCount++;
    if (section && section !== 'work' && section !== 'projects') continue;
    if (/@|https?:\/\/|linkedin\.com/i.test(body)) continue;

    // Preserve original evidence while recognizing a month glued to an employer.
    const candidate = body.replace(/([a-z])([A-Z][a-z]{2,8}\.?\s*['\d])/g, '$1 $2');
    const hasMonth =
      namedMonth.test(candidate) || numericMonth.test(candidate) || shortRange.test(candidate);
    const range = yearsOnly.test(candidate);
    const isInterval = range || /\d\s*(?:-|to)\s*(?:[a-z]|\d)/i.test(candidate);
    if (hasMonth || range) {
      if (section === 'projects' || educationOrPersonal.test(body)) continue;
      // An isolated year range below a degree can follow an out-of-order column header.
      if (
        !hasMonth &&
        /^\d/.test(body) &&
        lines.slice(Math.max(sectionStart, i - 3), i).some((l) => educationOrPersonal.test(l))
      )
        continue;
      if ((!section || marked) && !isInterval) continue;
      if (/\b(?:during|in|for)\s+(?:fy\s*)?(?:19|20)\d\d\b/i.test(candidate)) continue;
      if (!isInterval && /\b(?:in|by|during|on)\s+\S+\s*'?\d+/i.test(candidate)) continue;
      dateTokens.add(line);
      if (hasMonth) hasMonthInDates = true;
      else yearOnlyDateLines.add(line);
    } else if (
      section &&
      !marked &&
      body.length >= 40 &&
      body.split(/\s+/).length >= 7 &&
      !/^[a-z]|^[^:]{1,28}:/.test(body) &&
      proseDutyLines.length < 5
    ) {
      proseDutyLines.push(body.length > 140 ? body.slice(0, 137) + '…' : body);
    }
  }
  return {
    sections,
    bulletCount,
    proseDutyLines,
    hasMonthInDates,
    dateTokens: [...dateTokens].slice(0, 12),
    yearOnlyDateLines: [...yearOnlyDateLines].slice(0, 5),
  };
}

export function parseResumeStructure(raw: string): ParsedResume {
  const text = normalizeResumeText(raw);
  const lines = text.split('\n').flatMap((line) => separateHeading(line).split('\n'));
  return {
    text,
    lines,
    wordCount: text.split(/\s+/).filter(Boolean).length,
    charCount: text.length,
    contact: extractContact(text),
    ...extractStructure(lines),
  };
}

/**
 * Return true if `needle` appears in `haystack` (exact or whitespace-flexible).
 * Used by the consistency gate / semantic grounding.
 */
export function resumeContainsEvidence(haystack: string, needle: string): boolean {
  const h = normalizeResumeText(haystack);
  const n = normalizeResumeText(needle)
    .replace(/^…+|…+$/g, '')
    .trim();
  if (!n || n.length < 3) return false;
  if (h.includes(n)) return true;
  // Collapse whitespace for PDF line-break mismatches
  const hFlat = h.replace(/\s+/g, ' ').toLowerCase();
  const nFlat = n.replace(/\s+/g, ' ').toLowerCase();
  if (hFlat.includes(nFlat)) return true;
  return false;
}
