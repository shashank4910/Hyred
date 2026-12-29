import { NextRequest, NextResponse } from 'next/server';
import { authDb, createSession, setSessionCookie, upsertGoogleUser } from '@/lib/cloudflare-auth';
import { d1Profile } from '@/lib/d1-resumes';
import { countReport } from '@/lib/report-usage';
import { GOOGLE_STATE_COOKIE, googleStateHash, matchesGoogleState, safeAuthNext } from '@/lib/google-oauth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const finish = (destination: URL) => {
    const response = NextResponse.redirect(destination);
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set(GOOGLE_STATE_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/auth/google', maxAge: 0 });
    return response;
  };
  const fail = (reason: string) => finish(new URL('/login?error=' + reason, url.origin));
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !matchesGoogleState(state, req.cookies.get(GOOGLE_STATE_COOKIE)?.value)) return fail('google_state_expired');
  let stage = 'state';
  try {
    const db = authDb();
    const stateRow = await db.prepare('DELETE FROM auth_oauth_states WHERE state_hash=? AND expires_at>? RETURNING next_path')
      .bind(await googleStateHash(state!), new Date().toISOString()).first<{ next_path: string }>();
    if (!stateRow) return fail('google_state_expired');
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) return fail('google_not_configured');
    stage = 'token';
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: url.origin + '/auth/google/callback', grant_type: 'authorization_code' }),
    });
    if (!tokenResponse.ok) return fail('google_token_failed');
    const token = await tokenResponse.json() as { access_token?: string };
    if (!token.access_token) return fail('google_token_failed');
    stage = 'userinfo';
    const userResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      redirect: 'error', headers: { authorization: 'Bearer ' + token.access_token },
    });
    if (!userResponse.ok) return fail('google_user_failed');
    const userInfo = await userResponse.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    if (!userInfo.sub || !userInfo.email || userInfo.email_verified !== true) return fail('google_email_unverified');
    stage = 'user';
    const user = await upsertGoogleUser(db, userInfo.sub, userInfo.email, userInfo.name ?? null);
    stage = 'profile';
    await d1Profile(db, user.id, user.email);
    stage = 'session';
    const session = await createSession(db, user.id);
    const response = finish(new URL(safeAuthNext(stateRow.next_path), url.origin));
    setSessionCookie(response, session);
    if ('justCreated' in user && user.justCreated && stateRow.next_path.startsWith('/ats-checker?scan=')) await countReport('signup');
    return response;
  } catch {
    console.error('[google-oauth] callback failed', { stage });
    return fail('google_auth_failed');
  }
}
