import { finishReview, needsReview } from './ats-review';
import { alignReview } from './ats-priorities';
/**
 * Evidence-grounded ATS orchestrator.
 * Layer A (facts) + Layer B (semantic LLM) → Layer C (gate) → AtsReport.
 */

import {
  checkAtsCompatibility,
  type AtsCheckResult,
} from './ats-checker';
import { buildFactChecks } from './ats-fact-checks';
import { gateAtsChecks } from './ats-consistency';
import { sourceQuote, statementKey } from './ats-semantic-evidence';
import { parseResumeStructure } from './ats-resume-parse';
import { runSemanticReview } from './ats-semantic-review';
import {
  buildAtsReport,
  type AtsReport,
  type AtsReportCategory,
  type AtsReportCheck,
  type AtsReportCategoryId,
} from './ats-report';
import type { chat } from './gemini';

export type AtsEngineMode = 'structural' | 'hybrid';

export interface EvidenceAtsResult {
  engine: AtsEngineMode;
  /** Legacy score payload (Fix Studio, history, public widget) */
  result: AtsCheckResult;
  /** Gated Enhancv-style report (preferred by AtsScanReport when present) */
  report: AtsReport;
  resumeText: string;
}

export interface RunEvidenceAtsOptions {
  filename?: string;
  pageWords?:number[];
  jobDescription?: string;
  profileId?: string;
  /** structural = zero LLM (public); hybrid = facts + semantic LLM (logged-in) */
  mode?: AtsEngineMode;
  chatFn?: typeof chat;
  /** Inject semantic checks in tests without calling LLM */
  semanticChecks?: AtsReportCheck[];
}

function issueCount(checks: AtsReportCheck[]): number {
  return checks.filter((c) => c.status === 'fail' || c.status === 'warn').length;
}

function pick(
  checks: AtsReportCheck[],
  ids: string[],
): AtsReportCheck[] {
  const set = new Set(ids);
  return checks.filter((c) => set.has(c.id));
}

function category(
  id: AtsReportCategoryId,
  label: string,
  checks: AtsReportCheck[],
  tier: 'free' | 'premium' = 'free',
): AtsReportCategory {
  return {
    id,
    label,
    tier,
    score: null,
    locked: false,
    issueCount: issueCount(checks),
    checks,
  };
}

/** Keep every unique writing example, even when just one line overlaps. */
export function dedupeContentChecks(checks: AtsReportCheck[]): AtsReportCheck[] {
  const seen = new Set<string>();
  const keep = new Map<string, AtsReportCheck>();
  const writing = ['semantic-impact', 'semantic-vague', 'semantic-verbs'];
  for (const id of writing) {
    const check = checks.find(c => c.id === id);
    if (!check) continue;
    const quotes = (check.quotes ?? []).filter(q => {
      const key = statementKey(q.text);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (quotes.length) keep.set(id, {
      ...check, quotes,
      suggestions: check.suggestions?.filter(s => quotes.some(q => q.text === s.found)),
    });
  }
  return checks.flatMap(c => writing.includes(c.id) ? keep.get(c.id) ?? [] : c);
}

/** A possible alternative heading can explain a deduction but cannot remove it. */
export function mergeSectionChecks(fact?: AtsReportCheck, semantic?: AtsReportCheck) {
  if (!fact || !semantic) return fact;
  const foundItems = fact.foundItems?.map(item => {
    const match = semantic.foundItems?.find(f => f.ok && f.label === item.label && f.value);
    if (!match) return item;
    return { ...item, value: item.ok ? match.value : 'Possible heading “' + match.value + '”. Check the wording.' };
  });
  return { ...fact, foundItems };
}

/** Attach advice after scoring. No model check can participate in alignReview. */
function attachSemantic(
  report: AtsReport, result: AtsCheckResult, semantic: AtsReportCheck[],
) {
  if (report.scoreWithheld || !semantic.length) return;
  const content = report.categories.find(c => c.id === 'content');
  if (!content) return;
  const checks = report.categories.filter(c => !c.locked).flatMap(c => c.checks);
  const get = (id: string) => checks.find(c => c.id === id);
  const writing = get('fact-bullets');
  const impact = get('proof-impact');
  const skills = get('proof-skills');
  const sections = get('fact-sections');
  const spelling = get('proof-spelling');
  const added: AtsReportCheck[] = [];
  const issues = checks.filter(needsReview);
  // Process skills last so they cannot be shown as both a concern and a strength.
  const ordered = dedupeContentChecks(semantic).sort((a, b) =>
    Number(a.id === 'semantic-skills') - Number(b.id === 'semantic-skills'));
  for (const c of ordered) {
    if (c.id === 'semantic-sections') {
      const merged = mergeSectionChecks(sections, c);
      if (sections && merged?.foundItems?.some(f => f.value)) {
        sections.foundItems = merged.foundItems;
        report.semantic = true;
      }
      continue;
    }
    if (c.id === 'semantic-skills') {
      // A skills inventory isn't proof of use. Only highlight work statements
      // validated by both the model and the same parser as the points rubric.
      if (!c.quotes?.length || !skills) continue;
      const quotes = c.quotes.filter(q => {
        const flagged = issues.flatMap(i => i.quotes ?? []).find(v => statementKey(v.text) === statementKey(q.text));
        if (!flagged) return true;
        // Keep the skill while improving the result, without opposing green/red highlights.
        flagged.tip = [q.tip, flagged.tip].filter(Boolean).join(' ');
        return false;
      });
      if (skills.status === 'pass') skills.quotes = quotes;
      else if (quotes.length) added.push({ ...c, quotes, label: 'Skills in work examples',
        detail: 'These examples name a tool or skill. Check that the task shows how you used it.',
        foundItems: undefined });
      report.semantic = true;
      continue;
    }
    if (c.id === 'semantic-impact' || c.id === 'semantic-vague' || c.id === 'semantic-verbs') {
      const preferred = c.id === 'semantic-impact' ? impact : writing;
      if (!preferred || !needsReview(preferred)) continue;
      for (const q of c.quotes ?? []) {
        const key = statementKey(q.text);
        const matches = (v: {text: string}) => statementKey(v.text) === key;
        const alternate = preferred === impact ? writing : impact;
        const other = alternate?.quotes?.find(matches);
        let target: AtsReportCheck = preferred;
        // If both checks cite the same sentence, keep one highlight and combine
        // the guidance. Prefer retaining the check with fewer examples.
        if (alternate && needsReview(alternate) && other) {
          if ((preferred.quotes?.length ?? 0) > 1 || !preferred.quotes?.some(matches)) {
            preferred.quotes = preferred.quotes?.filter(v => !matches(v));
            target = alternate;
          } else {
            alternate.quotes = alternate.quotes?.filter(v => !matches(v));
          }
        }
        const existing = target.quotes?.find(matches);
        if (existing) {
          existing.text = q.text;
          if (target !== preferred) existing.tip = [existing.tip, q.tip ?? c.detail].filter(Boolean).join(' ');
          else if (q.tip) existing.tip = q.tip;
        } else {
          if ((target.quotes?.length ?? 0) >= 4) continue;
          (target.quotes ??= []).push({ text: q.text, tip: q.tip ?? c.detail });
        }
        const edit = c.suggestions?.find(s => s.found === q.text);
        if (edit) (target.suggestions ??= []).push(edit);
        report.semantic = true;
      }
      continue;
    }
    if (c.id === 'semantic-repetition') {
      if (writing && needsReview(writing)) {
        writing.repetitions = c.repetitions;
        report.semantic = true;
      }
      continue;
    }
    if (c.id === 'semantic-spelling') {
      const suggestions = c.suggestions?.filter(s =>
        !spelling?.quotes?.some(q => q.text.toLowerCase() === s.found.toLowerCase()));
      if (suggestions?.length) added.push({ ...c, suggestions });
      continue;
    }
    if (c.id === 'semantic-template' || c.id === 'semantic-truncated') {
      const quotes = c.quotes?.filter(q => ![...checks, ...added].some(other =>
        other.quotes?.some(v => statementKey(v.text) === statementKey(q.text))));
      if (quotes?.length) added.push({ ...c, quotes });
    }
  }
  if (!added.length) return;
  report.semantic = true;
  content.checks.push(...added);
  content.issueCount = issueCount(content.checks);
  report.issueCount = report.categories.reduce((sum, cat) => sum + (cat.locked ? 0 : cat.issueCount), 0);
  result.detectedIssues.push(...added.filter(needsReview).map(c => c.detail));
  result.topImprovements = result.detectedIssues.slice(0, 3);
}

export function assembleEvidenceReport(
  gated: AtsReportCheck[],
  legacy: AtsCheckResult,
  resumeText: string,
  opts: { isPremium?: boolean; jobDescription?: string; pageWords?: number[]; semantic?: boolean } = {},
): AtsReport {
  const structural = buildAtsReport(legacy, resumeText, {
    isPremium: Boolean(opts.isPremium), jobDescription: opts.jobDescription,
  });
  const premium = structural.categories.filter(c => c.tier === 'premium');
  // Writing clarity now covers responsibility-only openings using full work statements.
  for (const cat of premium) {
    if (!cat.locked) cat.checks = cat.checks.filter(c => c.id !== 'hr-credibility');
  }
  const categories = [
    category('content', 'Content', pick(gated, ['fact-parse', 'fact-bullets'])),
    category('sections', 'Sections', pick(gated, ['fact-sections', 'fact-contact'])),
    category('ats_essentials', 'ATS Essentials', pick(gated, ['fact-file', 'fact-format', 'fact-dates', 'fact-length'])),
    ...premium,
  ];
  const report = alignReview(finishReview(categories, legacy, resumeText, opts.pageWords), legacy, resumeText);
  if (opts.isPremium && !report.scoreWithheld) {
    // Keep exact original line breaks for highlighting wrapped work examples.
    report.highlights = report.highlights?.map(t => sourceQuote(resumeText, t) ?? t);
    for (const c of report.categories.flatMap(cat => cat.checks)) {
      for (const q of c.quotes ?? []) q.text = sourceQuote(resumeText, q.text) ?? q.text;
    }
    attachSemantic(report, legacy, gated.filter(c => c.id.startsWith('semantic-')));
  }
  return report;
}

/**
 * Sync structural path: existing zero-LLM engine + consistency gate on report checks.
 */
export function runStructuralAts(
  resumeText: string,
  opts: { filename?: string; jobDescription?: string; pageWords?:number[] } = {},
): EvidenceAtsResult {
  const result = checkAtsCompatibility(
    resumeText,
    opts.filename,
    opts.jobDescription,
  );
  const parsed = parseResumeStructure(resumeText);
  const facts = buildFactChecks(parsed, result);
  const gated = gateAtsChecks(facts, parsed.text);
  const report = assembleEvidenceReport(gated, result, parsed.text, { ...opts, isPremium:false });

  return {
    engine: 'structural',
    result: { ...result, overallScore: result.overallScore },
    report,
    resumeText: parsed.text,
  };
}

/**
 * Hybrid path: facts + semantic LLM + gate.
 */
export async function runEvidenceGroundedAts(
  resumeText: string,
  opts: RunEvidenceAtsOptions = {},
): Promise<EvidenceAtsResult> {
  const mode: AtsEngineMode = opts.mode ?? 'hybrid';
  if (mode === 'structural') {
    return runStructuralAts(resumeText, opts);
  }

  const result = checkAtsCompatibility(
    resumeText,
    opts.filename,
    opts.jobDescription,
  );
  const parsed = parseResumeStructure(resumeText);
  const facts = buildFactChecks(parsed, result);

  const report = assembleEvidenceReport(gateAtsChecks(facts, parsed.text), result, parsed.text, {
    isPremium: true, jobDescription: opts.jobDescription, pageWords: opts.pageWords,
  });
  if (!report.scoreWithheld) {
    const semantic = opts.semanticChecks
      ? gateAtsChecks(opts.semanticChecks.filter(c => c.id.startsWith('semantic-')), parsed.text)
      : await runSemanticReview(parsed.text, { profileId: opts.profileId, chatFn: opts.chatFn });
    attachSemantic(report, result, semantic);
  }

  const hybridResult: AtsCheckResult = {
    ...result,
    overallScore: report.overallScore,
  };

  return {
    engine: 'hybrid',
    result: hybridResult,
    report,
    resumeText: parsed.text,
  };
}
