'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowRight, Check, ChevronDown, Copy, Maximize2, Minimize2, ScanLine } from 'lucide-react';
import type { AtsCheckResult } from '@/lib/ats-checker';
import type { AtsReport, AtsReportCheck } from '@/lib/ats-report';
import { ResumeSource, type SourceFile } from '@/app/_components/ats-report/ResumeSource';
import { AtsScoreRing } from '@/app/_components/ats-report/AtsScoreRing';
import { continueMatch } from '@/app/_components/MatchLink';
import { copyReview, needsReview } from '@/lib/ats-review';
import { points, scoreGroups } from '@/lib/ats-priorities';
import { dateFocus, type Passage } from '@/lib/resume-locations';
import { trackReport } from '@/lib/report-events';
import type { ScanDraft } from '@/lib/ats-signin';
import s from './guest.module.css';

const format = (value: number) => Number(value.toFixed(2));

export function AtsPublicReport({
  originalFile,
  filename,
  result,
  resumeText,
  onReset,
  report,
  preview,
  job,
  carry,
}: {
  result: AtsCheckResult;
  originalFile: SourceFile | null;
  filename?: string;
  resumeText: string;
  onReset: () => void;
  report?: AtsReport | null;
  preview?: { token: string; line: string };
  job: string;
  carry: RefObject<Pick<ScanDraft, 'selection' | 'comparison'>>;
}) {
  const checks = report?.categories.filter((c) => !c.locked).flatMap((c) => c.checks) ?? [];
  const rows = points(result);
  const loss = (check: AtsReportCheck) => {
    const r = rows.find((r) => r.key === check.criterionKey);
    return r ? r.available - r.earned : 0;
  };
  const issues = checks.filter(needsReview).sort((a, b) => loss(b) - loss(a));
  const passed = checks.filter((c) => c.status === 'pass');
  const info = checks.filter((c) => c.status === 'info');
  const first = issues[0];
  const incomplete = result.parseQuality === 'unreadable' || report?.pageWords?.includes(0);
  const template = incomplete && result.parseWarning?.includes('template prompts');
  const [open, setOpen] = useState<string | undefined>(first?.id);
  const [selection, setSelection] = useState<Passage | null>(null);
  const [wide, setWide] = useState(false);
  const [copy, setCopy] = useState('Copy report');
  const [busy, setBusy] = useState(false);
  const [rewrite, setRewrite] = useState('');
  const [error, setError] = useState('');
  const pane = useRef<HTMLDivElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    window.scrollTo({ top: 0, behavior: 'instant' });
    trackReport('view');
  }, []);
  function focus(check: AtsReportCheck, quote?: string) {
    setOpen(check.id);
    const value = quote
      ? {
          quote,
          label: check.label,
          focus: check.criterionKey === 'dateConsistency' ? dateFocus(quote) : undefined,
        }
      : undefined;
    carry.current.selection = value;
    setSelection(value ?? null);
    if (!value) return;
    trackReport('focus');
    if (window.matchMedia('(max-width:900px)').matches || wide)
      pane.current?.scrollIntoView({ block: 'start' });
  }
  async function improve() {
    if (!preview || busy || rewrite) return;
    setBusy(true);
    setError('');
    const issue = issues.find((c) => c.id === 'proof-impact');
    if (issue) focus(issue, preview.line);
    try {
      const response = await fetch('/api/ats-checker/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preview),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 410) {
        setError('This preview has expired or was already used. You can still review the findings below.');
        return;
      }
      if (!response.ok) throw new Error();
      const { rewrite: after } = await response.json();
      setRewrite(after);
      carry.current.comparison = { before: preview.line, after };
    } catch {
      setError('We couldn’t produce a reliable rewrite. Your report is still here.');
    } finally {
      setBusy(false);
      document.getElementById('review-summary')?.scrollIntoView({ block: 'start' });
    }
  }
  if (!report)
    return (
      <p role="alert">
        This scan is missing its report. <button onClick={onReset}>Try again</button>
      </p>
    );
  const canRewrite = preview && !rewrite && !incomplete && !error.startsWith('This preview');
  const title = incomplete
    ? template ? 'Finish filling in your template' : 'Check your document before you edit'
    : first?.id === 'proof-impact'
      ? 'Show what changed because of your work'
      : first
        ? first.label
        : 'No issues found in the checks we ran';
  const primary = (
    <button className={s.primary} form="ats-sign-in" type="submit">
      Continue with this resume <ArrowRight size={17} />
    </button>
  );
  const match = (
    <button className={s.link} onClick={() => continueMatch(resumeText, job)}>
      Match to a job <ArrowRight size={15} />
    </button>
  );
  return (
    <div className={s.report}>
      <section id="review-summary" className={s.summary}>
        {!incomplete && <AtsScoreRing score={result.overallScore} size={96} stroke={7} />}
        <div className={s.intro}>
          <div className={s.title}>
            <p>Your resume report</p>
            <h1>{title}</h1>
          </div>
          <p className={s.explanation}>
            {template ? 'Replace the sample entries with your own work before scanning again.' : incomplete ? 'We’ve paused scoring so missing text won’t count against you.' : first?.id === 'proof-impact' && preview
              ? 'Before you apply, add a verified result to your strongest example. Select a finding to see it on the original page.'
              : (first ? (first.quotes?.length ? 'Select an example below to find it in the original document.' : 'Start with the first finding below.') : 'Compare your resume with a job description to see which requirements you cover.')}
          </p>
        </div>
        <div className={s.actions}>
          {incomplete ? (
            <button className={s.primary} onClick={onReset}>
              {template ? 'Upload your completed resume' : 'Upload a searchable file'}
            </button>
          ) : canRewrite ? (
            <button className={s.primary} type="button" disabled={busy} onClick={improve}>
              {busy ? 'Rewriting your bullet…' : error ? 'Retry AI rewrite' : 'Rewrite one bullet with AI'}{' '}
              <ArrowRight size={17} />
            </button>
          ) : (
            primary
          )}
          <small>
            {incomplete
              ? template ? 'No score until the sample text is replaced.' : 'A partial scan can miss important details.'
              : canRewrite
                ? 'Free preview. Only the example for this rewrite goes to the AI provider.'
                : 'Sign in or create an account to keep working on this resume.'}
          </small>
          {canRewrite && (
            <button type="submit" form="ats-sign-in" className={s.account}>
              Create an account or sign in
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </section>
      {!incomplete && <p className={s.explanation}>{result.stats.wordCount} words · {result.stats.bulletCount} list items · {passed.length} checks passed{info.length ? ' · ' + info.length + ' not assessed' : ''}</p>}
      {rewrite && preview && (
        <section className={s.compare} aria-live="polite">
          <div>
            <h2>Original</h2>
            <p>{preview.line}</p>
          </div>
          <div>
            <h2>Suggested rewrite</h2>
            <p>{rewrite}</p>
            <small>Check the wording against your experience. Your PDF is unchanged.</small>
          </div>
        </section>
      )}
      <div className={s.utility}>
        {!incomplete && (
          <details>
            <summary>How your score is calculated</summary>
            <p>
              Hyred adds the points below and rounds once. Checks we can’t assess are excluded. We split their points proportionally across the other checks.
              This score does not predict an employer’s decision.
            </p>
            {scoreGroups(result).map((r) => (
              <div key={r.name} className={s.row}>
                <strong>{r.name}</strong>
                <span>
                  {r.available ? format(r.earned) + ' / ' + format(r.available) : 'Not assessed'}
                </span>
                <p>{r.feedback}</p>
              </div>
            ))}
          </details>
        )}
        <div className={s.links}>
          {!incomplete && match}
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(copyReview(report));
                setCopy('Copied');
              } catch {
                setCopy('Copy unavailable');
              }
            }}
          >
            <Copy size={14} />
            {copy}
          </button>
          <button onClick={onReset}>Check another</button>
        </div>
      </div>
      <div className={s.grid} data-wide={wide}>
        <section className={s.list}>
          <h2>
            {incomplete ? 'Reading check' : issues.length ? 'What to improve' : 'Checks complete'} {issues.length > 0 && <span>{issues.length}</span>}
          </h2>
          {issues.map((c) => {
            const isOpen = open === c.id;
            const quotes = c.quotes ?? [];
            const diff = loss(c);
            return (
              <article key={c.id} className={s.finding} data-open={isOpen}>
                <button
                  className={s.heading}
                  aria-expanded={isOpen}
                  onClick={() => {
                    if (isOpen && selection?.label === c.label) {
                      setOpen(undefined);
                      setSelection(null);
                      carry.current.selection = undefined;
                    } else if (isOpen && !quotes.length) setOpen(undefined);
                    else focus(c, quotes[0]?.text);
                  }}
                >
                  <span>{c.label}</span>
                  {diff > 0 && <small>−{format(diff)} pts</small>}
                  <ChevronDown size={17} />
                </button>
                {isOpen && (
                  <div className={s.evidence}>
                    <p>{c.detail}</p>
                    {quotes.map(({ text, tip }, index) => (
                      <div key={index}>
                        <button
                          aria-pressed={selection?.quote === text}
                          onClick={() => focus(c, text)}
                          className={s.quote}
                        >
                          <span>“{text}”</span>
                          <strong>
                            <ScanLine size={16} />
                            Show on resume
                          </strong>
                        </button>
                        {tip && (
                          <p className={s.tip}>{tip.replace(' Use a verified figure if available.', '')}</p>
                        )}
                      </div>
                    ))}
                    {c.id === 'proof-impact' && report.highlights?.length ? (
                      <p className={s.good}>
                        Keep this evidence of scale or impact
                        <br />“{report.highlights[0]}”
                      </p>
                    ) : null}
                  </div>
                )}
              </article>
            );
          })}
          {!incomplete && (
            <div className={s.invite}>
              <h3>
                {rewrite
                  ? 'Continue with this rewrite'
                  : issues.length
                    ? 'Keep working from this finding'
                    : 'Compare this resume with a job'}
              </h3>
              <p>
                Create a free account or sign in to return to this report and continue with your resume.
              </p>
              <ul className={s.benefits}>
                <li><Check size={16} aria-hidden="true" /> Return to this scan</li>
                <li>
                  <Check size={16} aria-hidden="true" />
                  {rewrite ? 'Continue with this rewrite preview' : 'Review findings on your original document'}
                </li>
                <li><Check size={16} aria-hidden="true" /> Compare your resume with a job description</li>
              </ul>
              {primary}
              <small className={s.costNote}>
                Creating an account is free. Any paid AI edit shows its credit cost before you start.
              </small>
            </div>
          )}
          {result.jdMatch && (
            <details className={s.checks} open>
              <summary>Job keyword match · {result.jdMatch.matchScore}%</summary>
              <p>Found · {result.jdMatch.matched.join(', ') || 'None detected'}</p>
              <p>
                Check these terms against your experience ·{' '}
                {result.jdMatch.missing.join(', ') || 'None missing'}
              </p>
            </details>
          )}
          {[passed, info].map(
            (group, i) =>
              group.length > 0 && (
                <details key={i} className={s.checks}>
                  <summary>
                    {i ? 'Not assessed' : 'Passed checks'} ({group.length})
                  </summary>
                  {group.map((c) => (
                    <div key={c.id}>
                      <h3>
                        {!i && <Check size={16} />}
                        {c.label}
                      </h3>
                      <p>{c.detail}</p>
                    </div>
                  ))}
                </details>
              ),
          )}
        </section>
        <div className={s.pane} ref={pane}>
          <div className={s.bar}>
            <span>
              Original document{' '}
              {report.pageWords?.length
                ? '· ' + report.pageWords.length + (report.pageWords.length === 1 ? ' page' : ' pages')
                : ''}
            </span>
            <button onClick={() => setWide(!wide)}>
              {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              {wide ? 'Side by side' : 'Full width preview'}
            </button>
          </div>
          <ResumeSource
            file={originalFile}
            text={resumeText}
            filename={filename}
            selection={selection}
            clear={() => {
              setSelection(null);
              carry.current.selection = undefined;
            }}
          />
          <button
            className={s.back}
            onClick={() => document.querySelector('[data-open=true]')?.scrollIntoView({ block: 'start' })}
          >
            Back to finding
          </button>
        </div>
      </div>
    </div>
  );
}
