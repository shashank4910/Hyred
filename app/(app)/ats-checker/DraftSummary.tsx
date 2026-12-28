import { compareDraft } from '@/lib/ats-changes';
import type { AtsCheckResult } from '@/lib/ats-checker';
import { buildFactChecks } from '@/lib/ats-fact-checks';
import { parseResumeStructure } from '@/lib/ats-resume-parse';
import { finishReview, needsReview, timeline } from '@/lib/ats-review';

export function DraftSummary({
  original,
  draft,
  result,
  before,
}: {
  original: string;
  draft: string;
  result: AtsCheckResult;
  before: AtsCheckResult;
}) {
  const edits = compareDraft(original, draft);
  const facts = buildFactChecks(parseResumeStructure(draft), result);
  const report = finishReview([{
    id: 'content', label: 'Structure', tier: 'free', locked: false, issueCount: 0, score: null,
    checks: [...facts, timeline(draft)],
  }], result, draft);
  const checks = report.categories.flatMap((c) => c.checks).filter(needsReview);
  const names = {
    sectionStructure: 'Sections',
    contactInfo: 'Contact',
    bulletQuality: 'Bullets',
    quantifiableAchievements: 'Metrics',
    skillsOptimization: 'Skills',
    lengthReadability: 'Readability',
    formatCleanliness: 'Text layout',
    dateConsistency: 'Dates',
  };
  const scores = (Object.keys(names) as Array<keyof typeof names>).filter(
    (k) => result.breakdown[k].score !== before.breakdown[k].score,
  );
  return (
    <div className="space-y-3 border-b p-5 text-sm leading-6 [overflow-wrap:anywhere]">
      <h3 className="text-base font-bold">{edits.label}</h3>
      <p>
        {edits.unchanged
          ? 'The original text is unchanged.'
          : edits.layout
            ? 'The same words appear in the same order.'
            : edits.added + (edits.added === 1 ? ' word added · ' : ' words added · ') + edits.removed + ' removed, excluding moved words.'}{' '}
        Template styling does not affect the text score.
      </p>
      {scores.length > 0 && (
        <ul>
          {scores.map((k) => (
            <li key={k}>
              {names[k]} rating · {before.breakdown[k].score} → {result.breakdown[k].score}
            </li>
          ))}
        </ul>
      )}
      {!edits.unchanged && (
        <details>
          <summary className="cursor-pointer font-semibold text-teal-800">Compare changed lines</summary>
          <p>
            Line breaks may also cause differences. Check names, dates, numbers and claims before
            exporting.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {(
              [
                ['Original lines', edits.before],
                ['Draft lines', edits.after],
              ] as const
            ).map(([name, lines]) => (
              <div key={name} className="min-w-0 rounded-xl bg-slate-50 p-3">
                <strong>{name}</strong>
                {lines.length ? (
                  lines.map((l, i) => (
                    <p className="border-t py-1" key={i}>
                      {l}
                    </p>
                  ))
                ) : (
                  <p>No unique lines. Check the order in the preview.</p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
      <h4 className="font-bold">Remaining checks</h4>
      {checks.length ? (
        checks.map((c) => (
          <p key={c.id}>
            <strong>{c.label}. </strong>
            {c.detail} {c.quotes?.[0]?.text}
          </p>
        ))
      ) : (
        <p>No further issues in this text check. Verify facts and reading order in the PDF.</p>
      )}
    </div>
  );
}
