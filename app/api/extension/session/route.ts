/**
 * GET /api/extension/session
 *
 * Reads the Supabase Auth session cookie (sent automatically because the
 * extension popup is on the same browser) and exchanges it for a 90-day
 * extension JWT scoped to the authenticated user.
 *
 * This is the PRIMARY auth flow for the extension — no shared APP_PASSWORD
 * needed. The user just needs to be logged into hyred.in.
 *
 * If the user is not logged in, returns 401 and the extension falls back
 * to the APP_PASSWORD flow (/api/extension/auth).
 */
import { getCurrentProfile, getCurrentUser } from '@/lib/current-user';
import { signExtensionToken } from '@/lib/extension/auth';
import { corsPreflight, corsResponse } from '@/lib/extension/cors';
import { buildAutofillProfile } from '@/lib/extension/profile';
import type { ResumeInsights } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 10;

export async function OPTIONS() {
  return corsPreflight();
}

export async function GET() {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return corsResponse(
        { ok: false, error: 'not_authenticated' },
        { status: 401 },
      );
    }

    // Get the user's profile
    const profile = await getCurrentProfile();

    if (!profile) {
      return corsResponse(
        { ok: false, error: 'no_profile_found' },
        { status: 404 },
      );
    }

    // Issue a user-specific JWT
    const token = await signExtensionToken(profile.id);

    // Build the autofill-shaped profile for the popup
    const autofillProfile = buildAutofillProfile(
      {
        email: profile.email,
        full_name: profile.full_name,
        resume_text: profile.resume_text,
        insights: (profile.insights as ResumeInsights | null) ?? null,
      },
      null,
    );

    return corsResponse({
      ok: true,
      token,
      profile: autofillProfile,
    });
  } catch (e) {
    return corsResponse(
      { ok: false, error: (e as Error).message },
      { status: 500 },
    );
  }
}
