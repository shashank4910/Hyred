import { extractKeywords } from './ats-checker';

export type Requirement = {
  priority: 'required' | 'preferred';
  text: string;
  status: 'matched' | 'partial' | 'missing';
  evidence: string[];
  gaps: string[];
};

const preferred = /\b(?:preferred|preferably|nice[ -]to[ -]haves?|good[ -]to[ -]haves?|desirable|desired|bonus|optional|a plus|advantageous|ideally)\b/i;
const required = /\b(?:required|requirements?|must(?:[ -]haves?)?|minimum|essential|mandatory|qualifications?|what (?:we(?:'re| are) looking for|you(?:'ll| will) need)|you (?:need|should)|skills needed)\b/i;
const unrelated = /^(?:about (?:us|the company)|who we are|benefits|perks|what we offer|compensation|salary|how to apply|equal opportunity|why join us|our (?:company|mission|values))\b/i;
const duties = /^(?:key |your |job |core )?(?:responsibilities|duties|role overview|what you(?:'ll| will) do|about the role)\b/i;
const negation = /\b(?:no|never|without|lack(?:s|ing)?|not(?! only)|haven't|don't|didn't|unfamiliar with)\b/i;
const years = /\b(\d+(?:\.\d+)?)\s*(?:\+|[-–]\s*\d+)?\s*(?:years?|yrs?)\b/i;

function lines(input: string) {
  return input.split(/(?:[\r\n•▪●;]+|(?<=[.!?])\s+)/)
    .map(s => s.replace(/^(?:\s*(?:[-*–—#]+|\d+[.)])\s+)?\s*/, '').trim()).filter(Boolean);
}

// Keep the quoted slices intact. Only the search keys are normalized.
function requirements(job: string) {
  const rows: Pick<Requirement, 'priority' | 'text'>[] = [];
  let section: Requirement['priority'] | 'skip' | 'duties' | undefined;
  const skills = new Set(extractKeywords(job.toLowerCase()).flatMap(tokens));
  for (const line of lines(job)) {
    for (let text of line.split(/\s+(?=(?:preferred|nice to have|bonus|required|must have)\s*:)/i)) {
      if (unrelated.test(text)) { section = 'skip'; continue; }
      if (duties.test(text)) { section = 'duties'; continue; }
      const heading = text.split(/\s*[:–—]\s*|\s+-\s+/, 1)[0];
      if (/^(?:(?:our|your|the|technical|key|core|minimum|basic|required|preferred|additional|desired|essential|mandatory|professional)\s+)*(?:skills?|qualifications?|experience|requirements?|competencies|must[ -]haves?|nice[ -]to[ -]haves?|good[ -]to[ -]haves?|preferred|optional|bonus(?: points)?|required|essential|desirable|what we(?:'re| are) looking for|what you(?:'ll| will) need|what you bring)$/i.test(heading)) {
        section = preferred.test(heading) ? 'preferred' : 'required';
        text = text.slice(heading.length).replace(/^\s*[:–—-]\s*/, '');
      }
      if (!text || /\b(?:not required|no .{0,45}required|not necessary)\b/i.test(text)) continue;
      const explicit = preferred.test(text) ? 'preferred' : required.test(text) ? 'required' : undefined;
      if (!explicit && section === 'skip') continue;
      if (!explicit && (!section || section === 'duties') &&
          !years.test(text) && !/\b(?:experience|proficiency|knowledge|familiarity|expertise|skilled|proficient|ability to|hands-on)\b/i.test(text) &&
          !tokens(text).some(word => skills.has(word))) continue;

      const priority = explicit ?? (section === 'preferred' ? 'preferred' : 'required');
      // Keep alternatives together, including Oxford-comma lists.
      const parts = /\bor\b/i.test(text) || years.test(text) ? [text] : text.split(/,(?![^()]*\))\s*(?:and\s+)?/i);
      for (const part of parts) {
        if (part.trim()) rows.push({ priority, text: part.trim() });
      }
    }
  }
  return rows;
}

const aliases = new Map(Object.entries({
  'react.js': 'react', reactjs: 'react', nodejs: 'node.js', nextjs: 'next.js',
  'vue.js': 'vue', vuejs: 'vue', postgres: 'postgresql', k8s: 'kubernetes',
  golang: 'go', js: 'javascript', ts: 'typescript', 'csharp': 'c#',
  'apis': 'api', 'pipelines': 'pipeline', 'systems': 'system', 'skills': 'skill',
}));

function tokens(text: string) {
  const words = text.toLowerCase().replace(/\bamazon web services\b/g, 'aws')
    .replace(/\bgoogle cloud(?: platform)?\b/g, 'gcp')
    .replace(/\bci\s*[/–-]\s*cd\b/g, 'cicd')
    .replace(/\b([a-z]+)['’]s\b/g, '$1')
    .match(/\.net\b|[\p{L}\p{N}]+(?:\.[\p{L}\p{N}]+)*(?:\+\+|#)?/gu) ?? [];
  return words.map(w => aliases.get(w) ?? w);
}

const filler = new Set(('a an and the for on of to in with using working work have has you your we are be is as at least minimum ' +
  'required requirement requirements must should need needs preferred preferably nice good bonus optional plus desirable desired mandatory ' +
  'experience experienced knowledge understanding familiarity familiar expertise proficiency proficient skilled skill ability strong excellent ' +
  'demonstrated proven practical solid hands professional years year yrs yr more than ideally essential background').split(' '));

function concepts(text: string) {
  return tokens(text.replace(years, '')).filter(t => !filler.has(t));
}

function contains(words: string[], phrase: string[]) {
  return phrase.length > 0 && words.some((_, i) => phrase.every((word, j) => words[i + j] === word));
}

function evaluate(text: string, snippets: { quote: string; words: string[] }[]) {
  const minimum = Number(text.match(years)?.[1] ?? 0);
  const evidence = new Set<string>();
  const gaps: string[] = [];
  const clauses = text.split(/\s+(?:and|&)\s+|[()]|,\s*(?!or\b)(?=[^()]*\))/i).filter(s => s.trim());
  for (const clause of clauses) {
    const options = clause.replace(/\bci\s*\/\s*cd\b/gi, 'CI-CD')
      .split(/,\s*(?:or\s+)?|\s+or\s+|\//i).map(concepts).filter(o => o.length);
    if (!options.length && !minimum) continue;
    let best = 0;
    let quote = '';
    for (const snippet of snippets) {
      const duration = Number(snippet.quote.match(years)?.[1] ?? 0);
      const exact = options.some(option => contains(snippet.words, option));
      const overlap = options.some(option => option.some(w => snippet.words.includes(w)));
      if (options.length ? !overlap : !duration) continue;
      const score = (exact || !options.length) && duration >= minimum ? 3 : exact ? 2 : 1;
      if (score > best) { best = score; quote = snippet.quote; }
      if (best === 3) break;
    }
    if (quote) evidence.add(quote);
    if (best < 3) gaps.push(best === 2 ? `${minimum}+ years with ${clause.replace(years, '').trim().replace(/^(?:of )?(?:experience )?(?:in|with) /i, '')}` : clause.trim());
  }
  return { evidence: [...evidence], gaps };
}

export function compareJob(resume: string, job: string): Requirement[] {
  if (!resume.trim() || !job.trim()) return [];
  const snippets = lines(resume).filter(quote => !negation.test(quote))
    .map(quote => ({ quote, words: tokens(quote) }));
  const results = new Map<string, Requirement>();
  for (const row of requirements(job)) {
    const key = tokens(row.text).filter(w => w === 'and' || !filler.has(w)).join(' ');
    if (!key || results.get(key)?.priority === 'required') continue;
    const { evidence, gaps } = evaluate(row.text, snippets);
    results.set(key, { ...row, evidence, gaps,
      status: !evidence.length ? 'missing' : gaps.length ? 'partial' : 'matched' });
  }
  return [...results.values()];
}
