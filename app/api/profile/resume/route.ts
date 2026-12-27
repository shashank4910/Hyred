import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/current-user';
import { cloudStorage } from '@/lib/cloudflare';
import { updateD1Profile } from '@/lib/d1-resumes';
import { getPremiumAccess } from '@/lib/premium';
import { extractResumeInsights } from '@/lib/gemini';
import { preferencesFromResumeInsights, stripSearchProfile } from '@/lib/profile-insights';
import type { Preferences } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/profile/resume
 * Premium-only: replace profiles.resume_text from Fix Studio (in-session → saved).
 * Body: { resume_text: string }
 */
export async function POST(req: NextRequest) {
  const profile = await getCurrentProfile();
  if (!profile) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const access = await getPremiumAccess(profile.id);
  if (access.plan === 'free') {
    return NextResponse.json(
      {
        error: 'premium_upgrade_required',
        message: 'Saving a fixed resume to your Hyred profile is a Premium feature.',
      },
      { status: 402 },
    );
  }

  let body: { resume_text?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const resumeText = (body.resume_text ?? '').trim();
  if (resumeText.length < 50) {
    return NextResponse.json({ error: 'Resume text too short.' }, { status: 400 });
  }

  if (profile.resume_text === resumeText) {
    return NextResponse.json({ ok: true, unchanged: true });
  }

  const cloud = cloudStorage();
  if (!cloud) return NextResponse.json({ error: 'Cloudflare D1 is required.' }, { status: 503 });
  let insights = profile.insights ?? null;
  let preferences: Preferences = (profile.preferences as Preferences) ?? {};

  try {
    const [, ins] = await Promise.all([
      null,
      extractResumeInsights(resumeText, profile.id).catch(() => null),
    ]);
    if (ins) insights = ins;
  } catch (e) {
    return NextResponse.json(
      { error: `Embed failed: ${(e as Error).message}` },
      { status: 500 },
    );
  }

  insights = stripSearchProfile(insights);
  preferences = preferencesFromResumeInsights(preferences, insights);

  await updateD1Profile(cloud.DB, profile, {resume_text: resumeText, insights, preferences});
  return NextResponse.json({ok: true, message: 'Resume saved to your Hyred profile.'});
}
