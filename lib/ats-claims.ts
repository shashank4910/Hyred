// Keep quantified achievements traceable to one source bullet, including wrapped PDF text.
const bullet = /^\s*[-*•●▪]\s+/;
const header = /^[A-Z][A-Z &/]{2,}:?$/;
const summary = /^(?:(?:professional|career|executive|personal)\s+)?(?:summary|profile|highlights|overview):?$/i;
const figures = (s: string): string[] => s.match(/\b\d+(?:[.,]\d+)*%?/g) ?? [];
const normalize = (s: string) => s.replace(bullet, '').trim().replace(/\s+/g, ' ');

function sourceClaims(source: string) {
  const lines = source.split(/\r?\n/);
  const claims: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!bullet.test(lines[i])) continue;
    let line = normalize(lines[i]);
    while (i + 1 < lines.length && !/[.!?]$/.test(line)) {
      const next = lines[i + 1].trim();
      if (!next || bullet.test(next) || header.test(next) ||
          /^(?:education|skills|experience|projects|certifications|languages)\b/i.test(next) ||
          /\b(?:19|20)\d{2}\b/.test(next) || /^[A-Z].+\s+at\s+/.test(next)) break;
      line += ' ' + next;
      i++;
    }
    if (figures(line).length) claims.push(line);
  }
  return [...new Set(claims)];
}

export function preserveMeasuredClaims(source: string, draft: string) {
  const claims = sourceClaims(source);
  const sourceLines = [...claims, ...source.split(/\r?\n/).map(normalize)];
  const out: string[] = [];
  let inSummary = false;
  let heading = '';
  for (const raw of draft.split(/\r?\n/)) {
    const line = raw.trim();
    if (summary.test(line)) {
      inSummary = true;
      heading = line;
      continue;
    }
    if (header.test(line) || /^(?:professional experience|work experience|experience|education|skills|projects):?$/i.test(line)) {
      inSummary = false;
      heading = '';
    }
    const numbers = figures(line);
    if (inSummary) {
      if (!line || (numbers.length && !sourceLines.includes(normalize(line)))) continue;
      if (heading) out.push(heading);
      heading = '';
    }
    if (!inSummary && numbers.length && bullet.test(line)) {
      const matching = claims.filter(c => figures(c).join('|') === numbers.join('|'));
      if (matching.length === 1) {
        out.push('- ' + matching[0]);
        continue;
      }
      if (!sourceLines.some(s => numbers.every(n => figures(s).includes(n)))) {
        throw new Error('A draft combined or added figures that could not be verified. Please retry. No credit was used.');
      }
    }
    out.push(raw);
  }
  const result = out.join('\n').trim();
  if (result.length < 80) throw new Error('Too little verified text remained. No credit was used.');
  return result;
}
