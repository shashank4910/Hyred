// Compare the text that was scored, independently of the selected export template.
export function compareDraft(original: string, draft: string) {
  const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}+#%]+/gu) ?? [];
  const key = (s: string) => tokens(s).join(' ');
  function difference(a: string[], b: string[]) {
    const counts = new Map<string, number>();
    for (const item of b) counts.set(item, (counts.get(item) ?? 0) + 1);
    return a.filter((item) => {
      const count = counts.get(item) ?? 0;
      if (!count) return true;
      counts.set(item, count - 1);
      return false;
    });
  }
  const before = tokens(original),
    after = tokens(draft);
  const unchanged = original.trim() === draft.trim();
  const layout = key(original) === key(draft);
  const added = difference(after, before),
    removed = difference(before, after);
  const minor = Math.max(added.length, removed.length) <= Math.max(3, before.length * 0.05);
  const label = unchanged
    ? 'No text changes'
    : layout
      ? 'Formatting or punctuation only'
      : minor
        ? 'Small wording or ordering changes'
        : 'Wording changed';
  const lines = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  return {
    label,
    unchanged,
    layout,
    added: added.length,
    removed: removed.length,
    before: difference(lines(original), lines(draft)),
    after: difference(lines(draft), lines(original)),
  };
}
