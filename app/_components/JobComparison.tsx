'use client';

import React, { useMemo } from 'react';
import { compareJob } from '../../lib/job-comparison';

const badges = {
  matched: 'bg-lime-200 text-black',
  partial: 'bg-amber-100 text-amber-950',
  missing: 'bg-zinc-100 text-zinc-700',
};

export function JobComparison({ resume, job }: { resume: string; job: string }) {
  const rows = useMemo(() => compareJob(resume, job), [resume, job]);
  if (!rows.length) {
    return (
      <p className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-700">
        {!resume.trim() || !job.trim()
          ? 'Add a résumé and a job description to compare them.'
          : 'No clear requirements found. Include the job’s qualifications or skills list.'}
      </p>
    );
  }

  return (
    <section aria-label="Job comparison" className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-4 text-sm text-zinc-950 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Job comparison</h2>
        <strong className="text-lg">{Math.round(100 * rows.filter(row=>row.status==='matched').length / rows.length)}% fully matched</strong>
        <div className="flex flex-wrap gap-1.5" aria-live="polite">
          {(['matched', 'partial', 'missing'] as const).map(status => (
            <span key={status} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badges[status]}`}>
              {rows.filter(row => row.status === status).length} {status}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs leading-5 text-zinc-600">
        Matches show wording found in your résumé. Unlabeled skills count as required.
        Missing means no supporting text was found.
      </p>
      {(['required', 'preferred'] as const).map(priority => {
        const group = rows.filter(row => row.priority === priority);
        if (!group.length) return null;
        return (
          <div key={priority} className="mt-4">
            <h3 className="rounded-lg bg-zinc-950 px-3 py-2 font-semibold capitalize text-white">
              {priority} <span className="ml-1 text-lime-300">{group.length}</span>
            </h3>
            <ul className="max-h-96 divide-y divide-zinc-200 overflow-y-auto [overflow-wrap:anywhere]">
              {group.map(row => (
                <li key={row.text} className="px-1 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="whitespace-pre-wrap font-medium">{row.text}</span>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold capitalize ${badges[row.status]}`}>
                      {row.status}
                    </span>
                  </div>
                  {row.evidence.map(quote => (
                    <blockquote key={quote} className="mt-1.5 whitespace-pre-wrap border-l-2 border-lime-400 pl-2 text-zinc-600">
                      “{quote}”
                    </blockquote>
                  ))}
                  {row.status === 'partial' && (
                    <p className="mt-1.5 text-xs text-amber-900">Check for evidence of {row.gaps.join(' · ')}</p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
