import type { AtsReportCheck as Check, AtsReportQuote } from './ats-report';
import { labelForLine, stripBullet } from './ats-structure';
import { workEvidence } from './ats-work-evidence';

const headings = ['Experience', 'Education', 'Skills', 'Summary', 'Projects', 'Certifications'];
const questions = new Map([
  ['cost', 'What did this cost before and after the change?'],
  ['time', 'How long did the task take before and after your work?'],
  ['quality', 'What changed in the number or type of errors?'],
  ['decision', 'Who used the work and what decision did it inform?'],
  ['customer', 'What changed for the customer?'],
]);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const statementKey = (s: string) => stripBullet(s.trim()).replace(/\s+/g, ' ').toLowerCase();

// Require whole tokens so Java cannot match JavaScript and C cannot match C++.
function termPattern(s: string) {
  return new RegExp('(?<![\\p{L}\\p{N}_+#])' + escape(s) + '(?![\\p{L}\\p{N}_+#])', 'giu');
}

// Recover source casing and line breaks even if the model flattened a PDF line wrap.
export function sourceQuote(source: string, value: string) {
  const text = value.trim();
  if (!text || text.length > 500) return undefined;
  if (source.includes(text)) return text;
  return source.match(new RegExp(text.split(/\s+/).map(escape).join('\\s+'), 'iu'))?.[0];
}

// Only make reversible wording edits. Never promote "assisted" to "led", drop
// qualifiers, move a number between tasks or supply an outcome on the user's behalf.
function conciseEdit(found: string) {
  const original = found.replace(/\s+/g, ' ');
  const suggestion = original
    .replace(/^I ([a-z]+ed|built|led|wrote|ran|made|cut|drove)\b/i, (_, verb: string) =>
      verb[0].toUpperCase() + verb.slice(1))
    .replace(/^Utili[sz]ed\s+/i, 'Used ')
    .replace(/^(?:Performed|Conducted) (?:the )?testing of /i, 'Tested ')
    .replace(/^Helped with testing of /i, 'Helped test ')
    .replace(/\bby using\b/gi, 'using')
    .replace(/\bin order to\b/gi, 'to')
    .replace(/\bon a (daily|weekly|monthly|yearly) basis\b/gi, '$1');
  return original === suggestion ? [] : [{ found, suggestion }];
}

// Spelling is the only model-authored replacement. Require a single word differing
// by one insertion, deletion, substitution or adjacent transposition.
function nearSpelling(a: string, b: string) {
  if (![a,b].every(w => /^[a-z]{4,35}$/i.test(w)) || /^[A-Z]+$/.test(a) || /^[A-Z]+$/.test(b)) return false;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort((l,r) => r.length - l.length);
  if (x === y || x.length - y.length > 1) return false;
  let i = 0;
  while (x[i] === y[i]) i++;
  if (x.length > y.length) return x.slice(i+1) === y.slice(i);
  return x.slice(i+1) === y.slice(i+1) ||
    (x[i] === y[i+1] && x[i+1] === y[i] && x.slice(i+2) === y.slice(i+2));
}

export function semanticGate(source: string) {
  const work = workEvidence(source);
  const lines = source.split('\n').map(l => l.trim());
  const statements = new Map(work.lines.map(s => [statementKey(s), s]));
  const needs = new Set(work.needsOutcome);
  const scope = new Set(work.scope);

  return (raw: Check): Check | undefined => {
    const id = raw.id;
    const check = (label: string, detail: string, fields: Partial<Check>): Check => ({
      id, label, detail, status: raw.status === 'fail' ? 'fail' : 'warn',
      criterionKey: 'premium', summary: 'Review', ...fields,
    });
    const quotes: AtsReportQuote[] = [];
    const seen = new Set<string>();
    for (const q of raw.quotes ?? []) {
      if (q.text.length > 500) continue;
      const key = statementKey(q.text);
      const line = statements.get(key);
      if (!line || seen.has(key) || (id !== 'semantic-skills' && !needs.has(line))) continue;
      const text = sourceQuote(source, line);
      if (!text) continue;
      seen.add(key);
      if (id === 'semantic-impact') {
        const question = questions.get(q.tip ?? '') ?? 'What changed for the team or customer?';
        const intro = scope.has(line) ? 'Keep the workload figure. ' : '';
        quotes.push({ text, tip: intro + question + ' Use a figure only if you can verify it.' });
      } else {
        quotes.push({ text });
      }
      if (quotes.length === 3) break;
    }

    if (id === 'semantic-sections') {
      const mapped = new Map<string, string>();
      for (const {label, ok, value} of raw.foundItems ?? []) {
        if (!ok || !value || !headings.includes(label) || mapped.has(label)) continue;
        const heading = lines.find(l => l.toLowerCase() === value.trim().toLowerCase());
        if (!heading || heading.length > 72 || heading.split(/\s+/).length > 7 ||
            !/^\p{L}[\p{L} &/():-]+$/u.test(heading)) continue;
        const known = labelForLine(heading);
        if ((!known || known === label) && ![...mapped.values()].includes(heading))
          mapped.set(label, heading);
      }
      if (!mapped.size) return;
      return check('Possible headings', 'Compare these headings with the section names.', {
        status: 'info', summary: 'Possible matches',
        foundItems: [...mapped].map(([label, value]) => ({label, value, ok: true})),
      });
    }

    if (id === 'semantic-skills') {
      const names = new Map<string, string>();
      for (const item of raw.foundItems ?? []) {
        const name = item.label.trim();
        if (!item.ok || name.length < 2 || name.length > 45 || name.split(/\s+/).length > 5 ||
            !/\p{L}/u.test(name) || /[\n@,:;|()<>]/.test(name)) continue;
        const exact = termPattern(name).exec(source)?.[0];
        if (exact) names.set(name.toLowerCase(), exact);
        if (names.size === 16) break;
      }
      if (!names.size) return;
      const terms = [...names.values()];
      const examples = quotes.flatMap(q => {
        if (/\b(?:not|no|never|without|planned|learning|familiar with|intend|seeking)\b|n['’]t\b/i.test(q.text)) return [];
        const used = terms.filter(t => termPattern(t).test(q.text));
        if (!used.length) return [];
        // A list of tools pasted into a work section is still just a list.
        const context = used.reduce((s,t) => s.replace(termPattern(t), ' '), q.text);
        if ((context.match(/\p{L}{2,}/gu)?.length ?? 0) < 2) return [];
        return [{ ...q, tip: 'Keep ' + used.join(', ') + ' next to the task you describe here.' }];
      });
      return check('Skills mentioned', 'These terms appear in the resume.', {
        status: 'pass', summary: 'Mentioned',
        foundItems: terms.map(label => ({ label, ok: true })), quotes: examples,
      });
    }

    if (raw.status !== 'fail' && raw.status !== 'warn') return;
    if (id === 'semantic-spelling') {
      const suggestions = [];
      const words = new Set<string>();
      for (const s of raw.suggestions ?? []) {
        if (!nearSpelling(s.found, s.suggestion) || words.has(s.found.toLowerCase())) continue;
        const found = termPattern(s.found).exec(source)?.[0];
        if (!found || /^[A-Z]+$/.test(found)) continue;
        words.add(found.toLowerCase());
        suggestions.push({found, suggestion: s.suggestion});
      }
      if (suggestions.length) return check('Spelling', 'Check the spelling against the original, especially for names.', { suggestions });
      return;
    }
    if (id === 'semantic-repetition') {
      const repetitions = [];
      const words = new Set<string>();
      for (const r of raw.repetitions ?? []) {
        const key = r.word.toLowerCase().trim();
        if (!/^[\p{L} -]{3,45}$/u.test(key) || words.has(key)) continue;
        const starts = work.lines.filter(l => statementKey(l).startsWith(key + ' '));
        if (starts.length < 2) continue;
        const matches = source.match(termPattern(key));
        if (!matches || matches.length < 2) continue;
        words.add(key);
        repetitions.push({word: matches[0], count: matches.length, suggestions: []});
      }
      if (repetitions.length) return check('Repeated openings', 'Start each example with the distinct action you took.', { repetitions });
      return;
    }
    if (id === 'semantic-template' || id === 'semantic-truncated') {
      const exact = [...new Set((raw.quotes ?? []).map(q => q.text.trim()))]
        .filter(s => s.length >= 4 && s.length <= 150 && lines.includes(s) &&
          !statements.has(statementKey(s)) && !labelForLine(s) && !/[.!?]$/.test(s) &&
          !/^(?:page\s*)?\d+\s*(?:of|\/)\s*\d+$/i.test(s) && !/@|https?:/.test(s))
        .slice(0, 3).map(text => ({text}));
      if (!exact.length) return;
      return id === 'semantic-template'
        ? check('Possible placeholder', 'If this is a template prompt, replace it with your own details or remove it.', { quotes: exact })
        : check('Check this line', 'Compare this line with the original. Restore any words lost during export.', { quotes: exact });
    }
    if (!quotes.length) return;
    const suggestions = quotes.flatMap(q => conciseEdit(q.text));
    if (id === 'semantic-impact') return check('Results and scope',
      'Keep the task and add the outcome you can confirm.', { quotes, suggestions });
    if (id === 'semantic-vague' || id === 'semantic-verbs') return check('Personal contribution',
      'Start with your own action and name what you delivered. Keep shared work credited to the team.',
      { quotes, suggestions });
  };
}
