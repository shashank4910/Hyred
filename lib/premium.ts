import { isAdminEmail } from '@/lib/current-user';
import { cloudStorage } from './cloudflare';
import { d1Usage } from './d1-resumes';

export type PremiumFeatureKey = 'interview_prep' | 'match_intelligence' | 'resume_studio';
export type PremiumPlan = 'free' | 'premium_monthly' | 'premium_sprint';
export type QuotaWindowKind = 'lifetime' | 'billing_cycle';

export function quotaLimitForPlan(plan: PremiumPlan, feature: PremiumFeatureKey): number {
  const freeLimits: Record<PremiumFeatureKey, number> = {
    interview_prep: 1,
    match_intelligence: 0,
    resume_studio: 3,
  };
  const premiumLimits: Record<PremiumFeatureKey, number> = {
    interview_prep: 8,
    match_intelligence: 9999,
    resume_studio: 40,
  };
  return plan === 'free' ? freeLimits[feature] : premiumLimits[feature];
}

/** Owner/admin testing: no credit cap (Resume Studio, Fix Studio, etc.). */
async function isUnlimitedPremiumTester(profileId: string): Promise<boolean> {
  const cloud = cloudStorage();
  if (!cloud) return false;
  const row = await cloud.DB.prepare('SELECT is_admin,email FROM profiles WHERE id=?')
    .bind(profileId).first<{is_admin:number; email:string}>();
  return row?.is_admin === 1 || isAdminEmail(row?.email);
}

export function quotaWindowKind(plan: PremiumPlan, feature: PremiumFeatureKey): QuotaWindowKind {
  // Free Resume Studio / Fix Studio: 3 lifetime credits until Stripe billing
  // cycles exist. Paid plans use the subscription cycle window.
  if (plan === 'free' && feature === 'resume_studio') return 'lifetime';
  if (plan === 'free' && feature === 'interview_prep') return 'lifetime';
  if (plan === 'free' && feature === 'match_intelligence') return 'lifetime';
  return 'billing_cycle';
}

export function summarizeUsage(args: { used: number; limit: number | null }) {
  return {
    used: args.used,
    limit: args.limit,
    remaining: args.limit == null ? null : Math.max(args.limit - args.used, 0),
  };
}

export async function getPremiumAccess(profileId: string): Promise<{
  plan: PremiumPlan;
  cycleStart: string | null;
  cycleEnd: string | null;
}> {
  if (await isUnlimitedPremiumTester(profileId)) {
    const now = new Date();
    const end = new Date(now);
    end.setFullYear(end.getFullYear() + 10);
    return {
      plan: 'premium_monthly',
      cycleStart: now.toISOString(),
      cycleEnd: end.toISOString(),
    };
  }

  const cloud = cloudStorage();
  if (!cloud) return { plan: 'free', cycleStart: null, cycleEnd: null };
  const now = new Date().toISOString();
  const row = await cloud.DB.prepare(
    "SELECT plan,cycle_start,cycle_end FROM premium_subscriptions WHERE profile_id=? AND status='active' AND (cycle_start IS NULL OR cycle_start<=?) AND (cycle_end IS NULL OR cycle_end>?)"
  ).bind(profileId,now,now).first<{plan:PremiumPlan; cycle_start:string|null; cycle_end:string|null}>();
  return { plan: row?.plan ?? 'free', cycleStart: row?.cycle_start ?? null, cycleEnd: row?.cycle_end ?? null };
}

export async function getFeatureUsage(
  profileId: string,
  feature: PremiumFeatureKey,
): Promise<{ used: number; limit: number | null; remaining: number | null }> {
  if (await isUnlimitedPremiumTester(profileId)) {
    return summarizeUsage({ used: 0, limit: null });
  }

  const access = await getPremiumAccess(profileId);
  const limit = quotaLimitForPlan(access.plan, feature);
  const windowKind = quotaWindowKind(access.plan, feature);
  const cloud = cloudStorage();
  if (!cloud) return summarizeUsage({ used: 0, limit });
  const cycle = windowKind === 'billing_cycle';
  const used = await d1Usage(cloud.DB, profileId, feature,
    cycle ? access.cycleStart : null, cycle ? access.cycleEnd : null);
  return summarizeUsage({ used, limit });
}

export async function requireFeatureAccess(args: {
  profileId: string;
  feature: PremiumFeatureKey;
  consumeOnSuccess?: boolean;
}): Promise<
  | { ok: true; usage: { used: number; limit: number | null; remaining: number | null } }
  | { ok: false; status: 402; error: string; usage: { used: number; limit: number | null; remaining: number | null } }
> {
  const usage = await getFeatureUsage(args.profileId, args.feature);
  if (usage.limit !== null && usage.used >= usage.limit) {
    return {
      ok: false as const,
      status: 402 as const,
      error: 'premium_upgrade_required',
      usage,
    };
  }
  return { ok: true as const, usage };
}

export async function recordFeatureUsage(args: {
  profileId: string;
  feature: PremiumFeatureKey;
  eventKey: string;
}): Promise<void> {
  const cloud = cloudStorage();
  if (!cloud) return;
  await cloud.DB.prepare('INSERT INTO premium_usage_events(id,profile_id,feature_key,event_key,created_at) VALUES(?,?,?,?,?) ON CONFLICT(profile_id,feature_key,event_key) DO NOTHING')
    .bind(crypto.randomUUID(),args.profileId,args.feature,args.eventKey,new Date().toISOString()).run();
}
