/** Reject unsupported quantities and newly invented tools, rather than filling in a plausible metric. */
export function validateRewrite(source: string, raw: string) {
  const text = raw
    .trim()
    .replace(/^["“]|["”]$/g, '')
    .replace(/^[-•]\s*/, '');
  if (
    text.length < 15 ||
    text.length > Math.min(500, source.length * 2) ||
    /[\n<>{}\[\]@]|https?:/i.test(text)
  )
    return null;
  const figures = (s: string) => (s.match(/[$£€₹]?\d+(?:[.,]\d+)*%?/g) ?? []).sort().join('|');
  if (figures(text) !== figures(source)) return null;
  if (text.toLowerCase() === source.trim().toLowerCase()) return null;
  const words = (s: string) => s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
  const prior = new Set(words(source));
  if (words(text).filter((w) => prior.has(w)).length < 2) return null;
  const novel = text
    .split(/\s+/)
    .slice(1)
    .filter((w) => /^[A-Z].*[A-Z]|^[A-Z][a-z]+[A-Z]/.test(w) && !source.includes(w));
  if (novel.length) return null;
  return text;
}
