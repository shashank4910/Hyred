import { NextRequest, NextResponse } from 'next/server';
import { authDb } from '@/lib/cloudflare-auth';
import { GOOGLE_STATE_COOKIE, googleStateHash, safeAuthNext } from '@/lib/google-oauth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const fail = (error: string) => NextResponse.redirect(new URL('/login?error=' + error, url.origin));
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return fail('google_not_configured');
  try {
    const state = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
    const now = new Date();
    await authDb().prepare('INSERT INTO auth_oauth_states(state_hash,next_path,expires_at,created_at) VALUES(?,?,?,?)')
      .bind(await googleStateHash(state), safeAuthNext(url.searchParams.get('next')),
        new Date(now.getTime() + 600000).toISOString(), now.toISOString()).run();
    const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    google.searchParams.set('client_id', clientId);
    google.searchParams.set('redirect_uri', url.origin + '/auth/google/callback');
    google.searchParams.set('response_type', 'code');
    google.searchParams.set('scope', 'openid email profile');
    google.searchParams.set('access_type', 'online');
    google.searchParams.set('state', state);
    const response = NextResponse.redirect(google);
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(GOOGLE_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/auth/google', maxAge: 600 });
    return response;
  } catch {
    console.error('[google-oauth] start failed');
    return fail('google_auth_failed');
  }
}
