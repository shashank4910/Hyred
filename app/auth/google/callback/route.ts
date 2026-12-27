import { NextRequest, NextResponse } from 'next/server';
import { authDb, createSession, findAuthUserByGoogleSub, setSessionCookie, upsertGoogleUser } from '@/lib/cloudflare-auth';
import { d1Profile } from '@/lib/d1-resumes';
import { GOOGLE_STATE_COOKIE, safeAuthNext } from '@/lib/auth-navigation';

export const runtime = 'nodejs';

function encodeHash(value: string) {
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)).then((digest) => {
    let binary = '';
    for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  });
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const fail = (reason: string) => {
    const response = NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(reason)}`, req.url));
    response.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/auth/google', maxAge: 0, secure: true, httpOnly: true, sameSite: 'lax' });
    return response;
  };
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || req.cookies.get(GOOGLE_STATE_COOKIE)?.value !== state) return fail('google_auth_failed');
  const db = authDb();
  const stateRow = await db.prepare('DELETE FROM auth_oauth_states WHERE state_hash=? AND expires_at>? RETURNING next_path,accepted_legal')
    .bind(await encodeHash(state), new Date().toISOString()).first<{ next_path: string; accepted_legal: number }>();
  if (!stateRow) return fail('google_state_expired');
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return fail('google_not_configured');
  const redirectUri = `${url.origin}/auth/google/callback`;
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  if (!tokenResponse.ok) return fail('google_token_failed');
  const token = (await tokenResponse.json()) as { access_token?: string };
  if (!token.access_token) return fail('google_token_failed');
  const userResponse = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { authorization: `Bearer ${token.access_token}` } });
  if (!userResponse.ok) return fail('google_user_failed');
  const googleUser = (await userResponse.json()) as { sub?: string; email?: string; email_verified?: boolean; name?: string };
  if (!googleUser.sub || !googleUser.email || !googleUser.email_verified) return fail('google_email_unverified');
  if (!await findAuthUserByGoogleSub(db, googleUser.sub) && stateRow.accepted_legal !== 1) return fail('google_signup_required');
  try {
    const user = await upsertGoogleUser(db, googleUser.sub, googleUser.email, googleUser.name ?? null);
    await d1Profile(db, user.id, user.email);
    const response = NextResponse.redirect(new URL(safeAuthNext(stateRow.next_path), req.url));
    setSessionCookie(response, await createSession(db, user.id));
    response.cookies.set(GOOGLE_STATE_COOKIE, '', { path: '/auth/google', maxAge: 0, secure: true, httpOnly: true, sameSite: 'lax' });
    return response;
  } catch {
    return fail('google_account_conflict');
  }
}
