import { NextRequest, NextResponse } from 'next/server';
import { authDb } from '@/lib/cloudflare-auth';
import { googleConfigured, GOOGLE_STATE_COOKIE, safeAuthNext } from '@/lib/auth-navigation';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !googleConfigured()) return NextResponse.redirect(new URL('/login?error=google_not_configured', req.url));
  const url = new URL(req.url);
  const next = safeAuthNext(url.searchParams.get('next'));
  const state = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const stateHash = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const now = new Date();
  const expires = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  await authDb().prepare('INSERT INTO auth_oauth_states(state_hash,next_path,expires_at,created_at,accepted_legal) VALUES(?,?,?,?,?)')
    .bind(stateHash, next, expires, now.toISOString(), url.searchParams.get('legal') === '1' ? 1 : 0).run();
  const redirectUri = `${url.origin}/auth/google/callback`;
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.searchParams.set('client_id', clientId);
  google.searchParams.set('redirect_uri', redirectUri);
  google.searchParams.set('response_type', 'code');
  google.searchParams.set('scope', 'openid email profile');
  google.searchParams.set('access_type', 'online');
  google.searchParams.set('state', state);
  const response = NextResponse.redirect(google);
  response.cookies.set(GOOGLE_STATE_COOKIE, state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/auth/google', maxAge: 600 });
  return response;
}
