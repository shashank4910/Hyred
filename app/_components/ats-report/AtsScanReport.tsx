'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AtsCheckResult } from '@/lib/ats-checker';
import type { AtsReport, AtsReportCheck } from '@/lib/ats-report';
import { needsReview } from '@/lib/ats-review';
import { AtsScoreRing } from './AtsScoreRing';
import { ResumeSource, type SourceFile } from './ResumeSource';
import motion from './report-motion.module.css';

type ReportStop = { id: string; label: string };

function ReportNavigation({ stops }: { stops: ReportStop[] }) {
  const [active, setActive] = useState(stops[0].id);
  const explicitSelection = useRef(false);
  const stopIds = stops.map((stop) => stop.id).join(',');
  useEffect(() => {
    const ids = stopIds.split(',');
    let frame = 0;
    const update = () => {
      frame = 0;
      if (explicitSelection.current) return;
      // The preview is sticky beside the findings on desktop, so its screen
      // position cannot identify the current section while scrolling.
      const positions = ids.filter((id) => id !== 'resume-evidence-panel' || !window.matchMedia('(min-width: 1024px)').matches)
        .map((id) => ({ id, top: document.getElementById(id)?.getBoundingClientRect().top }));
      const reached = positions.filter((p): p is { id: string; top: number } => p.top !== undefined && p.top <= 100);
      if (!reached.length) return;
      const closest = Math.max(...reached.map((p) => p.top));
      const candidates = reached.filter((p) => Math.abs(p.top - closest) < 4);
      setActive((previous) => candidates.some((p) => p.id === previous) ? previous : candidates[0].id);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    const resumeTracking = () => { explicitSelection.current = false; };
    const onKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) resumeTracking();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('wheel', resumeTracking, { passive: true });
    window.addEventListener('touchstart', resumeTracking, { passive: true });
    window.addEventListener('pointerdown', resumeTracking, { passive: true });
    window.addEventListener('keydown', onKey);
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
      window.removeEventListener('wheel', resumeTracking); window.removeEventListener('touchstart', resumeTracking);
      window.removeEventListener('pointerdown', resumeTracking); window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
    };
  }, [stopIds]);
  return <nav aria-label="Report sections" className={`${motion.navigation} flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white/95 p-1.5 shadow-sm`}>
    {stops.map((stop) => <a key={stop.id} href={`#${stop.id}`} aria-current={active === stop.id ? 'location' : undefined}
      onClick={(event) => {
        const target = document.getElementById(stop.id);
        if (!target) return;
        event.preventDefault();
        explicitSelection.current = true;
        setActive(stop.id);
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }}
      className={`${motion.navLink} shrink-0 rounded-xl px-3 py-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-teal-700 ${active === stop.id ? 'bg-[#102824] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>{stop.label}</a>)}
  </nav>;
}

const criteria = {
  sectionStructure: 'Section structure',
  contactInfo: 'Contact fields',
  bulletQuality: 'Bullet structure',
  quantifiableAchievements: 'Measurable results',
  skillsOptimization: 'Skills coverage',
  lengthReadability: 'Length and readability',
  formatCleanliness: 'Text layout',
  dateConsistency: 'Date format',
};
const button =
  'rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';

function ScoreDetails({ result }: { result: AtsCheckResult }) {
  const rows = Object.entries(result.breakdown).map(([name, c]) => {
    const weight =
      result.parseQuality === 'degraded' &&
      ['sectionStructure', 'bulletQuality', 'formatCleanliness'].includes(name)
        ? c.weight / 2
        : c.weight;
    return { name: criteria[name as keyof typeof criteria], weight, score: c.score };
  });
  const total = rows.reduce((s, r) => s + r.weight, 0);
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer font-semibold text-teal-800">
        How your score is calculated
      </summary>
      <p className="my-3 leading-6">
        Hyred estimates resume structure from the extracted text. Each rating out of 100 is multiplied by
        its weight, then the sum is divided by {total} and rounded. AI suggestions and job comparisons
        are separate. Employers use different screening rules.
      </p>
      <table className="w-full text-left tabular-nums">
        <thead>
          <tr>
            <th>Criterion</th>
            <th>Weight</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-slate-100">
              <td className="py-1">{r.name}</td>
              <td>{r.weight}</td>
              <td>
                {((r.score * r.weight) / total).toFixed(1)} / {+((100 * r.weight) / total).toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Evidence({ check, select }: { check: AtsReportCheck; select: (text: string) => void }) {
  return (
    <div className="mt-2 space-y-2 text-sm leading-6 text-slate-700">
      <p>{check.detail}</p>
      {check.foundItems?.map((f, i) => (
        <p key={i} className={f.ok ? 'text-teal-800' : 'text-amber-900'}>
          {f.ok ? '✓ ' : 'Check '}
          {f.label}
          {f.value ? ' · ' + f.value : ''}
        </p>
      ))}
      {check.repetitions?.map((r) => (
        <div key={r.word}>
          “{r.word}” appears {r.count} times.{' '}
          {r.suggestions.length > 0 && 'Alternatives to consider: ' + r.suggestions.join(', ')}
        </div>
      ))}
      {check.suggestions?.map((s, i) => (
        <p key={i}>
          {s.found} → {s.suggestion}
        </p>
      ))}
      {check.quotes?.map((q, i) => (
        <div key={i}>
          <button
            type="button"
            onClick={() => select(q.text)}
            className="group block w-full rounded-lg border-l-2 border-teal-600 bg-slate-50 p-3 text-left hover:bg-teal-50 focus-visible:outline-teal-700"
          >
            <span className="block text-xs font-bold text-teal-800">Show in ATS text ↗</span>
            {q.text}
          </button>
          {q.tip && <p className="mt-1 font-medium">{q.tip}</p>}
        </div>
      ))}
    </div>
  );
}

export function AtsScanReport({
  originalFile,
  result,
  filename,
  studioResume,
  openingFix,
  copied,
  onUpgrade,
  onCopy,
  onReset,
  report,
  guest = false,
}: {
  originalFile?: SourceFile | null;
  result: AtsCheckResult;
  filename?: string | null;
  studioResume: string;
  openingFix?: boolean;
  copied: boolean;
  onUpgrade?: () => void;
  onCopy: () => void;
  onReset: () => void;
  report?: AtsReport | null;
  guest?: boolean;
}) {
  const [selection, choose] = useState<{ quote: string } | null>(null);
  const [wide, setWide] = useState(false);
  const select = (quote: string) => {
    choose({ quote });
    const panel = document.getElementById('resume-evidence-panel');
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  if (!report)
    return (
      <div role="alert">
        The scan details are unavailable. <button onClick={onReset}>Check another</button>
      </div>
    );
  const pages = report.pageWords ?? [];
  const incomplete = pages.some((n) => !n) || result.parseQuality === 'unreadable';
  const checks = report.categories.filter((c) => !c.locked).flatMap((c) => c.checks);
  const issues = checks
    .filter(needsReview)
    .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail'));
  const passed = checks.filter((c) => c.status === 'pass');
  const skipped = checks.filter((c) => c.status === 'info');
  const stops = [
    { id: 'ats-report-score', label: 'Score' },
    { id: 'ats-report-findings', label: 'Findings' },
    ...(passed.length ? [{ id: 'ats-report-passed', label: 'Passed checks' }] : []),
    { id: 'resume-evidence-panel', label: 'Resume preview' },
  ];
  return (
    <div className="min-w-0 space-y-5 break-words text-slate-900 [overflow-wrap:anywhere]">
      <ReportNavigation stops={stops} />
      <section id="ats-report-score" tabIndex={-1} className={`${card} ${motion.reveal} scroll-mt-24 flex flex-wrap items-start gap-5 focus:outline-none`}>
        <AtsScoreRing score={result.overallScore} size={102} />
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-xs font-semibold uppercase tracking-widest text-teal-800">
            Hyred resume score ·{' '}
            {guest
              ? 'Structure review'
              : report.semantic
                ? 'Structure and AI review'
                : 'Structure review only'}
          </p>
          <h2 className="my-1 text-2xl font-bold">
            {guest
              ? 'Your resume report'
              : incomplete
                ? 'Check the extracted text'
                : issues.length
                  ? issues.length +
                    ' ' +
                    (issues.length === 1 ? 'check needs' : 'checks need') +
                    ' review'
                  : 'No flagged checks'}
          </h2>
          <p className="text-sm text-slate-600">
            {result.stats.wordCount.toLocaleString('en-US')} words
            {pages.length
              ? ' · ' + pages.length + ' PDF ' + (pages.length === 1 ? 'page' : 'pages')
              : ''}{' '}
            · {passed.length} checked without concerns · {report.issueCount} to review · {skipped.length}{' '}
            not assessed
          </p>
          {pages.length > 0 && (
            <p className="mt-1 text-xs text-slate-600">
              {pages.map((n, i) => 'Page ' + (i + 1) + ' · ' + n + ' words').join('  /  ')}
            </p>
          )}
          {incomplete && (
            <p role="alert" className="mt-2 text-sm font-semibold text-amber-900">
              Some content may be missing. The score only covers the text we could read.
            </p>
          )}
          {!guest && !incomplete && !report.semantic && (
            <p className="mt-2 text-sm">AI feedback was unavailable for this scan.</p>
          )}
          <ScoreDetails result={result} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={onCopy}>
            {copied ? 'Copied' : 'Copy results'}
          </button>
          <button type="button" className={button} onClick={onReset}>
            Check another
          </button>
        </div>
      </section>
      <div
        className={
          'grid min-w-0 items-start gap-5 ' + (wide ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')
        }
      >
        <div id="ats-report-findings" tabIndex={-1} className="min-w-0 scroll-mt-24 space-y-4 focus:outline-none">
          <h3 className="text-lg font-bold">Priority findings</h3>
          {issues.length === 0 && (
            <p>
              No issues found in the checks listed below. Compare the extracted text with your original.
            </p>
          )}
          {issues.map((c, i) => (
            <details key={c.id} id={'check-' + c.id} className={`${card} ${motion.reveal}`} style={{ '--reveal-delay': `${Math.min(i, 4) * 55}ms` } as CSSProperties} open={i < 2}>
              <summary className="cursor-pointer font-semibold">
                <span className="text-amber-800">{i + 1}. </span>
                {c.label}
                {!!c.quotes?.length && (
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    {c.quotes.length} {c.quotes.length === 1 ? 'example' : 'examples'}
                  </span>
                )}
              </summary>
              <Evidence check={c} select={select} />
            </details>
          ))}
          {!!report.highlights?.length && (
            <section className="rounded-2xl border border-teal-100 bg-teal-50 p-4">
              <h3 className="font-bold text-teal-950">Results worth keeping</h3>
              <p className="my-2 text-sm">
                Lead with a result that fits the role. Keep the original numbers and explain how you
                measured them.
              </p>
              {report.highlights.map((t) => (
                <button
                  key={t}
                  type="button"
                  className="block w-full border-t border-teal-200 py-2 text-left text-sm leading-6 hover:underline"
                  onClick={() => select(t)}
                >
                  {t} ↗
                </button>
              ))}
            </section>
          )}
          {passed.length > 0 && (
            <section id="ats-report-passed" tabIndex={-1} className={`${card} scroll-mt-24 focus:outline-none`}>
              <h3 className="mb-2 font-bold">Checks without concerns</h3>
              {passed.map((c) => (
                <details key={c.id} className="border-t border-slate-100 py-2 text-sm">
                  <summary className="cursor-pointer font-medium text-teal-800">{c.label}</summary>
                  <Evidence check={c} select={select} />
                </details>
              ))}
            </section>
          )}
          {!!skipped.length && (
            <section className={card}>
              <h3 className="font-bold">Not assessed</h3>
              {pages.includes(0) && <p className="mt-2 text-sm">These checks need readable text on every page.</p>}
              {skipped.map((c) => (
                <p key={c.id} className="mt-2 text-sm leading-6">
                  <strong>{c.label}. </strong>
                  {c.detail !== 'Check again with all pages readable.' && c.detail}
                </p>
              ))}
            </section>
          )}
          {pages.includes(0) ? (
            <section className={card}>
              <h3 className="font-bold">Check the missing pages first</h3>
              <p className="my-2 text-sm">AI review and editing are paused to avoid leaving out experience.
                Export a searchable PDF or remove blank pages, then check again.</p>
              <button type="button" className={button} onClick={onReset}>Choose another file</button>
              {guest && <button type="submit" form="ats-sign-in" className={button}>Sign in to keep reviewing</button>}
            </section>
          ) : guest ? (
            <section className={card}>
              <p className="mb-3 text-sm leading-6">
                Sign in for AI feedback and a job comparison. This draft stays available for 30 minutes.
                AI edits use Resume Studio credits.
              </p>
              <button type="submit" form="ats-sign-in" className="btn-primary">
                Sign in to upgrade
              </button>
            </section>
          ) : (
            onUpgrade && (
              <section className={card}>
                <h3 className="font-bold">Review a revised draft</h3>
                <p className="my-2 text-sm">
                  Fix Studio opens in a new tab. Compare edits before saving.
                </p>
                <button
                  type="button"
                  disabled={openingFix || studioResume.trim().length < 50}
                  onClick={onUpgrade}
                  className="btn-primary"
                >
                  {openingFix
                    ? 'Opening…'
                    : result.overallScore < 80
                      ? 'Upgrade with AI'
                      : 'Polish with AI'}
                </button>
              </section>
            )
          )}
        </div>
        <div
          id="resume-evidence-panel"
          tabIndex={-1}
          className={'min-w-0 scroll-mt-24 space-y-2 focus:outline-none ' + (wide ? 'lg:row-start-1' : 'lg:sticky lg:top-20')}
        >
          <button type="button" className={button + ' hidden lg:block'} onClick={() => setWide(!wide)}>
            {wide ? 'Side by side' : 'Full width preview'}
          </button>
          <ResumeSource
            file={originalFile}
            filename={filename}
            text={studioResume}
            selection={selection}
          />
        </div>
      </div>
    </div>
  );
}
