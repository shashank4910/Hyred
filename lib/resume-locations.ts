/** Offsets always refer to original UTF-16 text runs, including after ligature expansion. */
export type Passage = { quote: string; label: string; positive?: boolean; focus?: string };
export type Part = { run: number; start: number; end: number };

function fold(char: string) {
  return char.normalize('NFKC').toLowerCase().replace(/[‐‑‒–—−]/g, '-')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\s\u00ad\u200b]/g, '');
}
const key = (s: string) => Array.from(s, fold).join('');
const word = /[\p{L}\p{N}]/u;

export function locate(runs: string[], passage: Passage): Part[][] {
  const quote = passage.quote.trim().replace(/^…|…$/g, '').replace(/^(?:[-•▪◦●*]\s+|[•▪◦●])/, '');
  const needle = key(quote);
  if (!needle) return [];
  const focus = passage.focus && key(passage.focus);
  const offset = focus ? needle.indexOf(focus) : -1;
  const length = focus && offset >= 0 ? focus.length : needle.length;
  let source = '';
  const map: Part[] = [];
  const boundaries = new Set<number>();
  runs.forEach((text, run) => {
    boundaries.add(source.length);
    let start = 0;
    for (const char of text) {
      const value = fold(char);
      if (/\s/.test(char)) boundaries.add(source.length);
      source += value;
      for (let i = 0; i < value.length; i++) map.push({run, start, end:start + char.length});
      start += char.length;
    }
  });
  const matches: Part[][] = [];
  for (let at = source.indexOf(needle); at !== -1; at = source.indexOf(needle, at + 1)) {
    const after = at + needle.length;
    if (at && !boundaries.has(at) && word.test(source[at-1]) && word.test(needle[0])) continue;
    if (!passage.quote.trim().endsWith('…') && after < source.length && !boundaries.has(after) && word.test(source[after]) && word.test(needle.at(-1)!)) continue;
    const begin = at + Math.max(0, offset);
    const parts: Part[] = [];
    for (const part of map.slice(begin, begin + length)) {
      const last = parts.at(-1);
      if (last?.run === part.run) last.end = part.end;
      else parts.push({...part});
    }
    matches.push(parts);
  }
  return matches;
}

export function dateFocus(quote: string) {
  return quote.match(/\b(?:19|20)\d{2}\s*(?:[-–—]|to)\s*(?:(?:19|20)\d{2}|present|current|now)\b/i)?.[0];
}
