export type Application = { source:string; resume:string; job:string; title:string; letter:string };
export type Edit = { original:string; replacement:string; reason:string };
export type Saved = { id:string; label:string; created_at:string };

export function applicationInput(body: Record<string,unknown>): Application | null {
  const {source,resume,job,title,letter} = body;
  if (typeof source !== 'string' || source.trim().length < 50 || source.length > 30000 ||
      typeof resume !== 'string' || resume.trim().length < 50 || resume.length > 30000 ||
      typeof job !== 'string' || job.trim().length < 50 || job.length > 20000 ||
      typeof title !== 'string' || title.length > 160 ||
      typeof letter !== 'string' || letter.length > 10000) return null;
  return {source,resume,job,title:title.trim(),letter};
}

function numbers(line:string) {
  return (line.match(/[$£€₹]?\d+(?:[.,]\d+)*(?:\s?%|[kmb]\b)?/gi) ?? []).sort().join('|');
}

// Keep proposals tied to a single unique source line. Never merge an edit silently.
export function groundedEdits(rows:unknown, resume:string, job:string):Edit[] {
  if (!Array.isArray(rows)) return [];
  const lines=resume.split(/\r?\n/).map(l=>l.trim());
  const tokens=(s:string)=>s.toLowerCase().match(/[\p{L}\d][\p{L}\d+#.-]*/gu)?.map(t=>t.replace(/\.$/,'')) ?? [];
  const known=new Set(tokens(resume));
  const absent=new Set(tokens(job).filter(t=>!known.has(t)));
  const edits:Edit[]=[];
  for (const row of rows) {
    if (!row || typeof row.original!=='string' || typeof row.replacement!=='string' || typeof row.reason!=='string') continue;
    const original=row.original.trim(),replacement=row.replacement.trim();
    if (original.length<12 || replacement.length<10 || original===replacement ||
        lines.filter(l=>l===original).length!==1 || edits.some(e=>e.original===original) ||
        replacement.length>original.length*2+80 || /[\r\n]/.test(replacement) ||
        /@|https?:/i.test(original+replacement) || numbers(original)!==numbers(replacement)) continue;
    if (tokens(replacement).some(t=>absent.has(t) && (t.length>3 || /[+#]|^(sql|aws|c|go|r|ai|ml|bi)$/.test(t)))) continue;
    const sourceWords=new Set(tokens(original).filter(t=>t.length>2));
    if (!tokens(replacement).some(t=>sourceWords.has(t))) continue;
    edits.push({original,replacement,reason:row.reason.slice(0,300)});
    if (edits.length===6) break;
  }
  return edits;
}
