import { finishReview } from './ats-review';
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
import { parseResumeStructure, resumeContainsEvidence } from './ats-resume-parse';
import { runSemanticReview } from './ats-semantic-review';
import {
  buildAtsReport,
  type AtsReport,
  type AtsReportCategory,
  type AtsReportCheck,
  type AtsReportCategoryId,
  type AtsReportFoundItem,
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

function mentionsInvolved(check: AtsReportCheck): boolean {
  const blob = [
    check.detail,
    ...(check.quotes ?? []).map((q) => q.text),
    ...(check.repetitions ?? []).map((r) => r.word),
  ]
    .join(' ')
    .toLowerCase();
  return /\binvolved\b/.test(blob);
}

function normalizedQuotes(check: AtsReportCheck): string[] {
  return (check.quotes ?? [])
    .map((q) => q.text.toLowerCase().replace(/\s+/g, ' ').trim())
    .filter((t) => t.length >= 12);
}

/** True when two checks cite the same resume lines (duty filler duplicates). */
function quotesOverlap(a: AtsReportCheck, b: AtsReportCheck): boolean {
  const aq = normalizedQuotes(a);
  const bq = normalizedQuotes(b);
  if (aq.length === 0 || bq.length === 0) return false;
  for (const x of aq) {
    for (const y of bq) {
      if (x.includes(y.slice(0, 40)) || y.includes(x.slice(0, 40))) return true;
    }
  }
  return false;
}

/**
 * When several Content cards hammer the same duty lines,
 * keep the strongest angles (repetition + impact) and drop the rest.
 */
export function dedupeContentChecks(checks: AtsReportCheck[]): AtsReportCheck[] {
  const byId = new Map(checks.map((c) => [c.id, c]));
  const repetition = byId.get('semantic-repetition');
  const impact = byId.get('semantic-impact');
  const vague = byId.get('semantic-vague');
  const verbs = byId.get('semantic-verbs');
  const repetitionHits =
    repetition != null &&
    (repetition.status === 'fail' || repetition.status === 'warn') &&
    mentionsInvolved(repetition);
  const impactIssue =
    impact != null && (impact.status === 'fail' || impact.status === 'warn');
  const impactInvolved = impactIssue && mentionsInvolved(impact!);

  if (repetitionHits || impactInvolved) {
    for (const id of ['semantic-vague', 'semantic-verbs'] as const) {
      const c = byId.get(id);
      if (c && (c.status === 'fail' || c.status === 'warn') && mentionsInvolved(c)) {
        byId.delete(id);
      }
    }
  }

  // Drop Vague / Weak verbs when they only re-quote Impact’s same duty lines
  if (impactIssue) {
    for (const c of [vague, verbs]) {
      if (!c || (c.status !== 'fail' && c.status !== 'warn')) continue;
      if (quotesOverlap(impact!, c) || mentionsInvolved(c)) {
        byId.delete(c.id);
      }
    }
  }

  // Prefer semantic-repetition over a thin bullets warn that only echoes “involved”
  if (repetitionHits) {
    const bullets = byId.get('fact-bullets');
    if (
      bullets &&
      (bullets.status === 'fail' || bullets.status === 'warn') &&
      mentionsInvolved(bullets) &&
      (bullets.quotes?.length ?? 0) === 0
    ) {
      byId.delete('fact-bullets');
    }
  }

  return checks.filter((c) => byId.has(c.id));
}

export function mergeSectionChecks(
  fact?: AtsReportCheck,
  semantic?: AtsReportCheck,
): AtsReportCheck | undefined {
  if (!semantic && !fact) return undefined;
  if (!semantic) return fact;
  if (!fact) return semantic;

  const labels = ['Experience', 'Education', 'Skills', 'Summary'] as const;
  const byLabel = new Map<string, AtsReportFoundItem>();

  for (const item of fact.foundItems ?? []) {
    byLabel.set(item.label, { ...item });
  }
  for (const item of semantic.foundItems ?? []) {
    const prev = byLabel.get(item.label);
    if (item.ok) {
      byLabel.set(item.label, {
        label: item.label,
        ok: true,
        value: item.value || prev?.value,
      });
    } else if (!prev) {
      byLabel.set(item.label, { ...item });
    }
    // if LLM says missing but fact says ok — keep fact (already set)
  }

  // Preserve any extra labels from either side
  for (const item of [...(fact.foundItems ?? []), ...(semantic.foundItems ?? [])]) {
    if (!byLabel.has(item.label)) byLabel.set(item.label, { ...item });
  }

  const foundItems = labels
    .map((label) => byLabel.get(label) ?? { label, ok: false })
    .concat(
      [...byLabel.values()].filter(
        (i) => !(labels as readonly string[]).includes(i.label),
      ),
    );

  const missingRequired = foundItems.filter(
    (i) =>
      (i.label === 'Experience' || i.label === 'Education' || i.label === 'Skills') &&
      !i.ok,
  );
  const missingSummary = foundItems.some((i) => i.label === 'Summary' && !i.ok);

  let status: AtsReportCheck['status'] = 'pass';
  let score = 100;
  if (missingRequired.length > 0) {
    status = 'fail';
    score = Math.max(20, 100 - missingRequired.length * 30);
  } else if (missingSummary) {
    status = 'warn';
    score = 70;
  }

  const foundBits = foundItems
    .filter((i) => i.ok)
    .map((i) => (i.value ? `${i.label} (“${i.value}”)` : i.label));

  const detail =
    missingRequired.length > 0
      ? `Missing required sections: ${missingRequired.map((m) => m.label).join(', ')}.${
          foundBits.length ? ` Found: ${foundBits.join(', ')}.` : ''
        }`
      : missingSummary
        ? `Found Experience, Education, and Skills. No Summary / Profile heading — optional but helps ATS.`
        : `We mapped your headings: ${foundBits.join(', ')}.`;

  const quotes = [
    ...(semantic.quotes ?? []),
    ...foundItems.filter((i) => i.ok && i.value).map((i) => ({ text: i.value! })),
  ]
    .filter((q, idx, arr) => arr.findIndex((x) => x.text === q.text) === idx)
    .slice(0, 4);

  return {
    id: 'semantic-sections',
    weaknessId: 'sectionStructure',
    criterionKey: 'sectionStructure',
    label: 'Section mapping',
    status,
    score,
    summary:
      status === 'pass'
        ? 'No issues'
        : `${missingRequired.length || (missingSummary ? 1 : 0)} issue${
            (missingRequired.length || (missingSummary ? 1 : 0)) === 1 ? '' : 's'
          }`,
    detail,
    education:
      semantic.education ||
      fact.education ||
      'ATS systems map your resume into standard sections. Odd headings are fine if we can still recognize them.',
    passText: detail,
    foundItems,
    quotes,
  };
}

/**
 * Assemble gated checks into AtsReport categories.
 */
export function assembleEvidenceReport(
  gated: AtsReportCheck[],
  legacy: AtsCheckResult,
  resumeText: string,
  opts: { isPremium?: boolean; jobDescription?:string; pageWords?:number[]; semantic?:boolean } = {},
): AtsReport {
  const content = dedupeContentChecks(
    pick(gated, [
      'fact-parse',
      'semantic-impact',
      'semantic-repetition',
      'semantic-spelling',
      'semantic-vague',
      'fact-bullets',
      'semantic-skills',
      'semantic-verbs',
      'semantic-template',
      'semantic-truncated',
    ]),
  );
  const contentIds = new Set(content.map((c) => c.id));
  for (const id of ['fact-parse', 'fact-bullets'] as const) {
    if (!contentIds.has(id)) {
      const fallback = gated.find((c) => c.id === id);
      if (fallback && !content.some((c) => c.id === id)) {
        // Only re-add bullets if dedupe did not intentionally drop them
        if (id === 'fact-bullets') {
          const repetition = gated.find((c) => c.id === 'semantic-repetition');
          if (
            repetition &&
            (repetition.status === 'fail' || repetition.status === 'warn') &&
            mentionsInvolved(repetition) &&
            mentionsInvolved(fallback) &&
            (fallback.quotes?.length ?? 0) === 0
          ) {
            continue;
          }
        }
        content.unshift(fallback);
      }
    }
  }

  const sectionsCheck = mergeSectionChecks(
    gated.find((c) => c.id === 'fact-sections'),
    gated.find((c) => c.id === 'semantic-sections'),
  );
  const contactCheck = gated.find((c) => c.id === 'fact-contact');
  const sections = [sectionsCheck, contactCheck].filter(
    (c): c is AtsReportCheck => Boolean(c),
  );
  const ats = pick(gated, ['fact-file', 'fact-format', 'fact-dates', 'fact-length']);

  const structural = buildAtsReport(legacy, resumeText, {
    isPremium: Boolean(opts.isPremium), jobDescription:opts.jobDescription,
  });
  const premium = structural.categories.filter((c) => c.tier === 'premium');
  const skills = gated.find(c=>c.id==='semantic-skills'&&c.status==='pass');
  if (skills && opts.isPremium) {
    const names=(skills.foundItems??[]).filter(f=>f.ok && resumeContainsEvidence(resumeText,f.label)).map(f=>f.label);
    const work=resumeText.split(/\n/).filter(l=>/^\s*[-•*]/.test(l) && l.length>38 && names.some(n=>resumeContainsEvidence(l,n))).slice(0,2);
    if(names.length)premium.find(c=>c.id==='seniority')?.checks.push({
      id:'sen-skill-evidence',label:'Skills in use',status:work.length?'pass':'info',
      summary:work.length?'Examples':'Not assessed', detail:'Tools mentioned: '+names.join(', ')+'. '+(work.length?'Compare these examples with your target role.':'Show where you used a tool in a project.'),
      quotes:work.map(text=>({text}))
    });
  }

  const categories: AtsReportCategory[] = [
    category('content', 'Content', content),
    category('sections', 'Sections', sections),
    category('ats_essentials', 'ATS Essentials', ats),
    ...premium,
  ];

  const report = finishReview(categories,legacy,resumeText,opts.pageWords,opts.semantic);
  return alignReview(report, legacy, resumeText);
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

  const semantic = opts.pageWords?.includes(0) ? [] :
    opts.semanticChecks ??
    (await runSemanticReview(parsed.text, {
      jobDescription: opts.jobDescription,
      profileId: opts.profileId,
      chatFn: opts.chatFn,
    }));

  const gated = gateAtsChecks([...facts, ...semantic], parsed.text);
  const report = assembleEvidenceReport(gated, result, parsed.text, {
    isPremium: true, jobDescription:opts.jobDescription,pageWords:opts.pageWords,semantic:semantic.length>0,
  });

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
