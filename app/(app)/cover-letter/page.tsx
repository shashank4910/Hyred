'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '../_components/PageHeader';

export default function CoverLetterPage() {
  const [letter, setLetter] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = 'mt-2 block w-full rounded-xl border border-outline-variant bg-white p-3 font-normal';

  return <div className="mx-auto max-w-3xl">
    <PageHeader title="Cover letter" description="Use your saved resume and a job description to draft a letter you can edit." />
    <form className="space-y-5 rounded-3xl bg-surface-card p-6 font-semibold shadow-card" onSubmit={async event => {
      event.preventDefault();
      if (busy) return;
      const values = Object.fromEntries(new FormData(event.currentTarget));
      setBusy(true);
      setError('');
      try {
        const response = await fetch('/api/coverletter', {
          method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(values),
        });
        const result = await response.json();
        if (!response.ok) {
          setError(response.status === 400 ? result.error : 'Could not generate a letter. Please try again.');
          return;
        }
        setLetter(result.cover_letter);
      } catch {
        setError('Could not generate a letter. Please try again.');
      } finally { setBusy(false); }
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>Job title<input className={input} name="title" required maxLength={160} /></label>
        <label>Company (optional)<input className={input} name="company" maxLength={160} /></label>
      </div>
      <label className="block">Job description<textarea className={input} rows={8} required name="job_description" minLength={50} maxLength={30000} /></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-5">
        <button className="rounded-full bg-primary px-5 py-3 text-on-primary disabled:opacity-50" disabled={busy}>
          {busy ? 'Writing…' : 'Draft cover letter'}
        </button>
        <Link className="underline" href="/onboarding">Review my resume</Link>
      </div>
    </form>
    {letter && <label className="mt-6 block font-semibold">Your draft
      <textarea className={input} rows={15} value={letter} onChange={e => setLetter(e.target.value)} />
    </label>}
    {letter && <div className="mt-4 flex gap-3">{(['pdf','docx'] as const).map(format=>
      <button key={format} className="btn" onClick={async()=>{
        try { await (await import('@/lib/application-export')).downloadDocument(letter,'Cover letter',format); }
        catch { setError('Could not export this letter. Please retry.'); }
      }}>Download {format.toUpperCase()}</button>)}</div>}
  </div>;
}
