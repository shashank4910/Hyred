'use client';

import { useEffect, useRef, useState } from 'react';

type Summary = {platform:string; count:number; archived:number};

export function LlmMasterImport() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [summary, setSummary] = useState<Summary[]>([]);
  async function refresh() {
    const response = await fetch('/api/admin/llm-keys/master', {cache:'no-store'});
    if (response.ok) setSummary((await response.json()).platforms ?? []);
  }
  useEffect(() => { void refresh(); }, []);

  async function importFile() {
    if (!file) return;
    setBusy(true);
    try {
      const data = JSON.parse(await file.text()) as {keys?: Array<{platform:string;key:string}>};
      if (!Array.isArray(data.keys) || !data.keys.length || data.keys.length > 500)
        throw new Error('Choose a FreeLLMAPI JSON export with a keys array.');
      const pending = new Set<string>();
      let archived = 0;
      for (let i = 0; i < data.keys.length; i += 6) {
        setMessage(`Importing ${Math.min(i + 6, data.keys.length)} of ${data.keys.length} entries…`);
        const response = await fetch('/api/admin/llm-keys/master', {
          method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({keys:data.keys.slice(i,i+6)}),
        });
        if (!response.ok) throw new Error('Import stopped. Previously imported entries are retained.');
        const result = await response.json() as {pendingIds:string[]; archived:number};
        result.pendingIds.forEach(id => pending.add(id));
        archived += result.archived;
      }
      let enabled = 0, failed = 0, tested = 0;
      for (const id of pending) {
        setMessage(`Testing supported keys ${++tested} of ${pending.size}…`);
        try {
          const response = await fetch(`/api/admin/llm-keys/${id}`, {
            method:'PATCH', headers:{'content-type':'application/json'}, body:JSON.stringify({is_active:true}),
          });
          if (response.ok) enabled++; else failed++;
        } catch { failed++; }
      }
      setMessage(`Import finished. ${enabled} keys enabled, ${failed} failed testing, ${archived} entries stored for review.`);
      setFile(null);
      if (input.current) input.current.value = '';
    } catch (error) {
      setMessage(error instanceof SyntaxError ? 'The file is not valid JSON.' : (error as Error).message);
    } finally {
      setBusy(false);
      await refresh().catch(() => {});
      window.dispatchEvent(new Event('llm-keys-updated'));
    }
  }
  return <section className="rounded-2xl border border-border-muted bg-surface-card p-5 space-y-3">
    <h2 className="text-lg font-semibold">Import FreeLLMAPI master file</h2>
    <p className="text-sm text-on-surface-variant">Keys are encrypted in Cloudflare. Supported providers are tested and enabled. Other entries are stored for review without routing requests.</p>
    <input ref={input} type="file" accept=".json,application/json" disabled={busy}
      onChange={e => setFile(e.target.files?.[0] ?? null)} aria-label="FreeLLMAPI master JSON file" />
    <button type="button" className="btn" disabled={!file || busy} onClick={importFile}>Import and test keys</button>
    {message && <p role="status" className="text-sm">{message}</p>}
    {summary.length > 0 && <p className="text-sm text-on-surface-variant">{summary.reduce((n,p)=>n+p.count,0)} encrypted entries across {summary.length} platforms. {summary.reduce((n,p)=>n+p.archived,0)} awaiting provider configuration.</p>}
    {summary.some(p => p.archived > 0) && <details className="text-sm">
      <summary>Platforms awaiting configuration</summary>
      <ul>{summary.filter(p=>p.archived>0).map(p=><li key={p.platform}>{p.platform} · {p.archived}</li>)}</ul>
    </details>}
  </section>;
}
