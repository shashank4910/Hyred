import { sectionForLine, stripBullet, separateHeading } from './ats-structure';

const contribution =
  /^(?:i\s+)?(?:[a-z]{3,}(?:ed|ing)|ran|led|built|wrote|drove|grew|cut|made|won|sold|taught|took|oversaw|responsible for|in charge of|supports?|manages?|provides?|develops?|designs?|works?|creates?)\b/i;
const roleDate =
  /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[ .’'\/-]+(?:\d{4}|\d{2})\b|\b(?:19|20)\d{2}\s*(?:-|to)\s*(?:\d|present|current|[a-z]{3,9}\s+\d)|(?:^|\s)(?:0?[1-9]|1[012])\/(?:19|20)\d{2}/i;
const metadata =
  /@|https?:|(?:\d[\s-]?){9,}|\b(?:phone|email|mobile|contact|client|project name|duration|role|employer|company|location|tools|environment|team size)\s*:/i;
const placeholder =
  /\b(?:lorem ipsum|your (?:name|company|role|title)|insert (?:name|company|text)|project name(?=\s*[:\-]?\s*$)|about (?:project|the role|your role)|mm\s+yyyy)\b/i;
const vague =
  /^(?:i\s+)?(?:responsible for|duties included|involved in|worked (?:on|with)|helped (?:with|in)|assisted (?:in|with)|participated in|tasked with|was responsible for)\b/i;
const fold = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[-‐]/g, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
const forbidden =
  /\b(?:not|never|no|unable|failed|without|zero|would|could|may|might|planned?|target(?:ed|ing)?|expected?|aim(?:ed|ing)?|potential|goal|projected|forecast|hope|estimated|intended)\b|n['’]t\b/i;
const delta =
  /\b(?:reduc(?:e[ds]?|ing|tion)|improv(?:e[ds]?|ing|ement)|increas(?:e[ds]?|ing)|decreas(?:e[ds]?|ing)|cut(?:ting)?|sav(?:e[ds]?|ing[s]?)|grew|boost(?:ed|ing)?|lower(?:ed|ing)?|rais(?:e[ds]?|ing)|accelerat(?:ed|ing)|shorten(?:ed|ing)?|eliminat(?:ed|ing)|faster|fewer|less|growth|gain(?:ed|s)?)\b/i;
const volume =
  /\b[1-9]\d*(?:[.,]\d+)*\+?\s*(?:million |thousand |[km] )?(?:users?|requests?|calls?|accounts?|projects?|teams?|transactions?|clients?|customers?|members?|applications?|tests?|servers?|employees?|systems?|people|sites?|records?|stores?|students?|orders?|reports?)\b/i;
const units =
  /(?:[$€£₹]\s*\d[\d,.]*|\b\d[\d,.]*\s*(?:%|×|x\b|percent\b|ms\b|seconds?\b|minutes?\b|hours?\b|days?\b|weeks?\b|points?\b|GB\b|MB\b|USD\b|INR\b))/i;

// Keep a workload, date or numeric target separate from evidence of an achieved change.
export function isOutcome(line: string) {
  return line
    .split(/(?:[;!?]|\.(?=\s)|,\s+(?:and |but )?(?=[A-Za-z]+ed\b)|\s+but\s+)/i)
    .some((clause) => {
      if (forbidden.test(clause)) return false;
      const pair = clause.match(/\bfrom\s*[$€£₹]?(\d[\d,.]*)[\w% ]{0,14}\s+to\s*[$€£₹]?(\d[\d,.]*)/i);
      if (pair && delta.test(clause)) {
        const [from, to] = pair.slice(1).map((v) => Number(v.replace(/,/g, '')));
        return Number.isFinite(from + to) && from !== to && !roleDate.test(clause);
      }
      const metric = clause.match(units);
      if (!metric || !Number(metric[0].match(/[\d,.]+/)?.[0].replace(/,/g, ''))) return false;
      const action = clause.match(delta);
      if (!action) return /\b(?:generated|earned|secured|won)\s+[$€£₹]\s*\d/i.test(clause);
      const a = action.index!,
        m = metric.index!;
      if (Math.abs(a - m) > 85) return false;
      const between = clause.slice(Math.min(a, m), Math.max(a, m));
      if (/\b(?:and|for|with|within|over|across|during|target)\b/i.test(between)) return false;
      if (
        m < a &&
        !/(?:%|×|x\b|percent|savings?|reduction|faster|fewer|less)/i.test(
          clause.slice(m, a + action[0].length),
        )
      )
        return false;
      return true;
    });
}

function termsFromList(lines: string[]) {
  const values = new Map<string, string>();
  for (const line of lines) {
    if (
      (metadata.test(line) && !/^(?:[\w &-]+ )?(?:tools?|environment)\s*:/i.test(line)) ||
      roleDate.test(line) ||
      line.length > 400
    )
      continue;
    // Parenthetical tool families are a list too. Do not emit fragments such as "Analysis)".
    if (
      /(?:ltd|limited|inc|corp|llc|pvt)\b/i.test(line) ||
      (line.split(/\s+/).length > 6 && !/(?:[,|;]|\s{2,})/.test(line))
    )
      continue;
    const body = line.replace(/^[^:]{1,42}:\s*/, '').replace(/[()]/g, ',');
    for (const term of body.split(/[,;|•●]|\s{2,}|\s+\/\s+/)) {
      const display = term.replace(/^[\s:&/–-]+|[\s:.&/–-]+$/g, '');
      const key = fold(display);
      // Ignore headings and joined PDF tags. They cannot substantiate a missing skill.
      if (
        /\b(?:testing types|tools & platforms|methodologies|devices & os|roles & responsibilities)\b/i.test(
          display,
        ) ||
        /[a-z][A-Z][a-z]+[A-Z]/.test(display) ||
        /^(?:[A-Z][\w.+#-]+ ){2,}[A-Z][\w.+#-]+$/.test(display)
      )
        continue;
      if (
        key.length < 2 ||
        key.length > 38 ||
        key.split(' ').length > 4 ||
        !/\p{L}/u.test(key) ||
        /^(?:and|etc|tools|technologies|skills|languages|others|proficient|intermediate|advanced|basic|beginner|expert|frameworks|development|analysis|manager|controller|framework|system|systems|com)$/.test(
          key,
        )
      )
        continue;
      if (!values.has(key)) values.set(key, display);
      if (values.size >= 60) return values;
    }
  }
  return values;
}

export function workEvidence(text: string) {
  const raw = text
    .split('\n')
    .flatMap((l) => separateHeading(l).split('\n'))
    .map((s) => s.trim());
  const skills: string[] = [],
    work: string[] = [],
    fallback: string[] = [],
    templates: string[] = [];
  let area: ReturnType<typeof sectionForLine>, current: string[] | undefined;
  let workMarkers = 0;
  for (const line of raw) {
    if (!line) {
      current = undefined;
      continue;
    }
    const body = stripBullet(line),
      marked = body !== line;
    const inline = body.match(
      /^(?:technical |core |key |professional )?(?:skills|tools|technolog(?:y|ies)|competencies)\s*:\s*(.+)/i,
    );
    const section = marked || inline ? undefined : sectionForLine(line);
    if (placeholder.test(body)) templates.push(body);
    if (
      /^(?:roles? (?:&|and) responsibilities|responsibilities|key contributions|duties)\s*[:–-]*$/i.test(
        body,
      )
    ) {
      area = 'work';
      current = undefined;
      continue;
    }
    if (section) {
      area = section;
      current = undefined;
      continue;
    }
    if (inline) {
      skills.push(inline[1]);
      current = undefined;
      continue;
    }
    if (
      area === 'skills' &&
      (!contribution.test(body) || body.includes(':') || body.split(/\s+/).length < 5)
    ) {
      const last = skills.at(-1);
      if (
        !marked &&
        last &&
        !/[.,;|]$/.test(last) &&
        !body.includes(':') &&
        /\b(?:Enterprise|Data|Microsoft|Amazon|Google|Visual|Power)$/i.test(last)
      )
        skills[skills.length - 1] += ' ' + body;
      else skills.push(body);
      current = undefined;
      continue;
    }
    const inWork = area === 'work' || area === 'projects';
    // Some PDF tools emit sidebar headings first, followed by the body. Strong
    // action openings still carry evidence even when that order is unreliable.
    const action =
      contribution.test(body) &&
      !/^(?:motivated|dedicated|experienced|seeking|skilled|looking|engineering|testing|hard working)\b/i.test(
        body,
      );
    if (inWork && marked) workMarkers++;
    if (
      metadata.test(body) ||
      roleDate.test(body) ||
      placeholder.test(body) ||
      (/^(?:[A-Z &/]{4,}|.{0,40}:|page\s+\d.*)$/i.test(body) &&
        (body.toUpperCase() === body || /:$|^page\s+\d/i.test(body)))
    ) {
      current = undefined;
      continue;
    }
    if (marked || contribution.test(body) || (inWork && body.length > 50 && !current)) {
      current = inWork ? work : fallback;
      if (!inWork && (!action || (!marked && (area === 'education' || area === 'other')))) {
        current = undefined;
        continue;
      }
      current.push(body);
    } else if (
      current &&
      !/[.!?]$/.test(current.at(-1)!) &&
      current.at(-1)!.length + body.length < 480
    ) {
      current[current.length - 1] += ' ' + body;
    } else current = undefined;
  }
  const statements = (lines: string[]) =>
    lines
      .flatMap((l) => l.split(/(?<=[.!?])\s+(?=[A-Z])/))
      .map((s) => s.trim())
      .filter(
        (s) =>
          s.length >= 18 &&
          s.length <= 480 &&
          !metadata.test(s) &&
          (s.split(/\s+/).length >= 4 || isOutcome(s)) &&
          !placeholder.test(s),
      );
  const direct = statements(work);
  const lines = direct.length ? direct : statements(fallback);
  const projectTitles = raw
    .filter(
      (l) =>
        l !== stripBullet(l) &&
        /\b(?:design|app|application|game|website|mockup|webpage|system|project|website|portfolio|dashboard|calculator|e-commerce|to do list)\b/i.test(
          l,
        ),
    )
    .map(stripBullet)
    .filter((l) => l.length >= 8 && l.length < 90 && !metadata.test(l));
  const unique = [...new Set(lines)];
  const measured = unique.filter(isOutcome);
  const scope = unique.filter((l) => !isOutcome(l) && volume.test(l) && !forbidden.test(l));
  // A measured level or qualitative outcome may not prove a numerical change.
  // Don't ask the writer to add a result to an example that already gives one.
  const alreadyExplained = /(?:[1-9]\d*(?:\.\d+)?\s*%\s*(?:accuracy|uptime|availability|coverage|reliability|satisfaction|precision|recall)|\bfrom\s+(?:days|weeks|hours|minutes)\s+to\s+(?:days|hours|minutes|seconds)\b|\beliminated\b.*\b(?:effort|work|errors?|steps?)\b)/i;
  // A short, title-cased project name may start with an action verb.
  // Don't ask the candidate to rewrite the header above their example.
  const heading = (s: string) => {
    const words = s.trim().split(/\s+/);
    return words.length <= 9 && !/[.!?]$/.test(s) &&
      words.every(w => /^(?:[A-Z0-9]|and$|of$|in$|to$|the$|for$|with$|&$|-)/.test(w));
  };
  const needsOutcome = unique.filter(
    (l) => !isOutcome(l) && !forbidden.test(l) && !alreadyExplained.test(l) && !heading(l) &&
      !/[-,:;]$/.test(l) && l.length >= 22 && !/\b\d+\s*years?\b/i.test(l),
  );
  const terms = termsFromList(skills);
  const normalized = unique.map((l) => ' ' + fold(l) + ' ');
  const shown: string[] = [],
    unused: string[] = [];
  for (const [key, term] of terms) {
    if (normalized.some((l) => l.includes(' ' + key + ' '))) shown.push(term);
    else unused.push(term);
  }
  const seen = new Map<string, string>(),
    repeated: string[] = [];
  for (const line of lines) {
    const phrase = fold(line).split(' ').slice(0, 4).join(' ');
    const first = seen.get(phrase);
    if (first && phrase.length >= 12 && repeated.length < 2) repeated.push(first, line);
    seen.set(phrase, line);
  }
  const practical = needsOutcome.filter(
    (l) =>
      contribution.test(l) &&
      !/^(?:our client|the client|description|objective|client|project|team size|overview|technology|environment|engineering|commissioning|testing|reporting|networking|training|technical|hands.on|knowledge|extensive|familiar)\b/i.test(
        l,
      ),
  );
  return {
    lines,
    projectTitles,
    practical,
    measured,
    scope,
    needsOutcome,
    shown,
    unused,
    repeated,
    templates,
    workMarkers,
    wordy: unique.filter((l) => l.split(/\s+/).length > 38),
    vague: unique.filter((l) => vague.test(l) && !isOutcome(l)),
  };
}
