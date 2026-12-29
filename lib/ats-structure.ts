/** Shared boundaries for section evidence, job dates and scoring passages. */
export type ResumeSection = 'work' | 'projects' | 'education' | 'skills' | 'other';

// Word's Symbol and Wingdings glyphs often survive PDF extraction as private-use characters.
const marker =
  /^(?:[•●∙·▪▫◦○◆◇■□►▸▹‣→⁃➢➤❖✓✔☑\uf0b7\uf0a7\uf0d8\uf076\uf0fc]\ufe0f?|\d{1,2}[.)](?=\s|$)|\(\d{1,2}\)(?=\s|$)|[-–—*](?=\s|[\p{L}]|$))\s*/u;

/** A marker alone becomes empty. Never strip the leading number in a date or a metric. */
export function stripBullet(line: string): string {
  return line.trim().replace(marker, '');
}

const sectionByLabel = {
  Experience: 'work',
  Education: 'education',
  Skills: 'skills',
  Projects: 'projects',
  Summary: 'other',
  Certifications: 'other',
  Other: 'other',
} as const;
type Label = keyof typeof sectionByLabel;

// Require a heading-shaped phrase ending in a section token. A role like
// "Senior Project Engineer" or an employer like "Example Technologies" is not a boundary.
function headingLabel(raw: string): Label | undefined {
  if (raw.length > 120) return;
  const heading = raw
    .trim()
    .replace(/[\s:：|–—-]+$/, '')
    .replace(/\s+/g, ' ');
  // A duration can be part of a heading ("Experience - 3.5 years"), but
  // "3 years of experience" in a summary must not open a work section.
  if (
    /^(?:(?:professional|work|total) )?experiences?\s*[-–—]\s*\d{1,2}(?:\.\d+)?\s*\+?\s*(?:years?|yrs?)$/i.test(
      heading,
    )
  )
    return 'Experience';
  if (heading.length < 3 || heading.length > 72 || !/^[\p{L}][\p{L} &/()-]*$/u.test(heading)) return;
  const title = heading.replace(/\s*\(?continued\)?$/i, '').trim();
  // Some PDFs insert spaces inside capitals. Match the entire compact label,
  // without rewriting the underlying text or joining body words.
  if (title === title.toUpperCase() && title.includes(' ')) {
    const compact = title.replace(/ /g, '');
    if (/^(?:PROFESSIONAL|WORK|RELEVANT)?EXPERIENCE$/.test(compact)) return 'Experience';
    if (/^(?:EDUCATION|ACADEMICS)$/.test(compact)) return 'Education';
    if (/^(?:(?:TECHNICAL|KEY)?SKILLS|AREAS?OFEXPERTISE)$/.test(compact)) return 'Skills';
    if (/^(?:SUMMARY|OBJECTIVE|PROFILE)$/.test(compact)) return 'Summary';
    if (/^PROJECTS?$/.test(compact)) return 'Projects';
  }
  // Reject sentence fragments. Participles can also be conventional heading
  // modifiers ("Selected projects", "Programming skills").
  if (/^(?:the|a|an|i|with|over|good|strong|demonstrated|extensive|hands[- ]on)\b/i.test(title)) return;
  if (
    /^\w+(?:ed|ing)\b/i.test(title) &&
    !/^(?:selected|related|training|programming|working|engineering)\b/i.test(title)
  )
    return;
  if (/\b(?:years?|in|using|for|to|at|as|on|with)\b/i.test(title)) return;
  if (/\bof\b/i.test(title) && !/\b(?:of expertise|of qualifications|of skills)\b/i.test(title)) return;
  if (/^(?:user|customer|client|employee|digital|product|learning) experience$/i.test(title)) return;
  if (title.split(' ').length > 7 && title !== title.toUpperCase()) return;

  // Keep compound headings in their primary section, e.g. Academic Projects.
  if (/\bprojects?(?: (?:experience|details|overview|handled|work))?$/i.test(title)) return 'Projects';
  if (
    /\b(?:skills?(?: sets?)?|expertise|competenc(?:y|ies)|proficiencies|strengths?)(?: (?:&|and|\/) (?:technologies|tools|abilities))?$/i.test(
      title,
    ) ||
    /^(?:technologies|technical proficiency|tools (?:&|and|\/) technolog(?:y|ies))$/i.test(title)
  )
    return 'Skills';
  if (
    /^(?:educations?|educational|academics?)(?: (?:background|qualifications?|history|details|credentials|records?|profile))?(?: (?:&|and|\/) (?:certifications?|training))?$/i.test(
      title,
    )
  )
    return 'Education';
  if (
    /\b(?:experiences?|employment|internships?)(?: (?:summary|details|history))?$/i.test(title) ||
    /^(?:(?:professional|relevant) )?(?:work|career|professional) (?:history|background|synopsis)$/i.test(
      title,
    )
  )
    return 'Experience';
  if (/\b(?:summary|profile|objectives?|overview)(?: of qualifications)?$/i.test(title))
    return 'Summary';
  if (
    /^(?:(?:professional|technical|training|courses|awards) (?:and |& )?)?(?:certifications?|certificates?|licenses?)$/i.test(
      title,
    )
  )
    return 'Certifications';
  if (
    /\b(?:trainings?|awards?|achievements?|publications?|languages?|interests?|hobbies|activities|references|declaration|contact|personal details|personal information)$/i.test(
      title,
    )
  )
    return 'Other';
}

/** Word sometimes puts a heading, a tab and the first list item on one line. */
function inlineHeading(line: string) {
  const m = /^(.{2,72}?)([:：]-?|\s+[-–—])\s*(\S.*)$/.exec(line.trim());
  if (!m || /^[-–—]+$/.test(m[3])) return;
  const label = headingLabel(m[1]);
  if (!label) return;
  if ((label === 'Other' || label === 'Certifications') && stripBullet(m[3]) === m[3]) return;
  if (label === 'Projects' && /^project$/i.test(m[1].trim())) return;
  // "Experience: 5 years" and project metadata are not new employment sections.
  if (
    label === 'Experience' &&
    /^(?:\d+(?:\.\d+)?\s*\+?\s*(?:years?|yrs?)\b|(?:19|20)\d{2}\s*[-–—])/i.test(m[3])
  )
    return;
  return { label, header: m[1] + m[2], body: m[3] };
}

export function separateHeading(line: string): string {
  const inline = inlineHeading(line);
  return inline ? inline.header + '\n' + inline.body : line;
}

export function labelForLine(line: string): Label | undefined {
  return inlineHeading(line)?.label ?? headingLabel(line);
}

export function sectionForLine(line: string): ResumeSection | undefined {
  const label = labelForLine(line);
  return label && sectionByLabel[label];
}
