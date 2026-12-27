export type LetterSource = {
  resume: string;
  candidateName: string | null;
  jobTitle: string;
  jobCompany: string | null;
  jobDescription: string | null;
};

export function evidenceLines(resume: string) {
  return resume.split(/\r?\n/).map(line => line.trim().replace(/^(?:[-*–—]\s+|[•●▪◦‣]\s*)/, ''))
    .filter(line => line.length >= 18 && line.length <= 420 && !/@|https?:|www\.|\[.*\]/i.test(line)).slice(0, 100);
}

function containsTerm(source: string, term: string) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\p{L}\\d+#])' + escaped + '(?=$|[^\\p{L}\\d+#])', 'iu').test(source);
}

// AI ranks the evidence. No model-generated claims or identities reach the letter.
export function composeLetter(input: LetterSource, selection: {lines?: unknown; skills?: unknown; name?: unknown}) {
  const lines = evidenceLines(input.resume);
  const chosen = Array.isArray(selection.lines) ? selection.lines : [];
  const facts = [...new Set(chosen.filter(n => Number.isInteger(n) && n >= 1 && n <= lines.length)
    .map(n => lines[n - 1]))].slice(0, 3);
  if (!facts.length) throw new Error('No relevant resume evidence found. Add a detailed experience bullet.');
  const terms = Array.isArray(selection.skills) ? selection.skills : [];
  const skills = [...new Set(terms.filter((term): term is string => typeof term === 'string' &&
    /^[\p{L}\d][\p{L}\d .+#/-]{0,32}$/u.test(term) && term === term.trim() &&
    containsTerm(input.jobDescription || '', term) && containsTerm(facts.join('\n'), term)))].slice(0,3);
  const focus = new Intl.ListFormat('en', {type:'conjunction'}).format(skills);
  const role = [input.jobTitle.trim(), input.jobCompany?.trim()].filter(Boolean).join(' at ')
    .replace(/\s+at\s+/i, ' role at ');
  const position = / role at /i.test(role) ? role : role + ' role';
  const first = input.resume.trim().split(/\r?\n/)[0].trim();
  const name = input.candidateName?.trim() || (selection.name === first &&
    /^[\p{L}.'’-]+(?: [\p{L}.'’-]+){1,4}$/u.test(first) &&
    !/\b(resume|curriculum|vitae|candidate|summary|profile|your name|cover letter)\b/i.test(first) ? first : '');
  const opener = focus
    ? 'I’m applying for the ' + position + '. Your focus on ' + focus + ' matches my experience.'
    : 'I’m applying for the ' + position + ' and would like to share how my experience relates to the role.';
  return [
    'Dear Hiring Team,', opener,
    (facts.length === 1 ? 'One example from my work stands out.' : 'In my previous work, I’ve handled similar responsibilities.') + '\n' +
      facts.map(line => '- ' + line).join('\n'),
    'I would be glad to discuss how I approached this work and how I could contribute to your team. Thank you for considering my application.',
    name ? 'Best regards,\n' + name : '',
  ].filter(Boolean).join('\n\n');
}
