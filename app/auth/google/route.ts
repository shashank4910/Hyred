import { NextRequest, NextResponse } from 'next/server';
import { authDb } from '@/lib/cloudflare-auth';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return NextResponse.redirect(new URL('/login?error=google_not_configured', req.url));
  const url = new URL(req.url);
  const next = url.searchParams.get('next')?.startsWith('/') ? url.searchParams.get('next')! : '/';
  const state = crypto.randomUUID() + crypto.randomUUID().replaceAll('-', '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const stateHash = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const now = new Date();
  const expires = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  await authDb().prepare('INSERT INTO auth_oauth_states(state_hash,next_path,expires_at,created_at) VALUES(?,?,?,?)')
    .bind(stateHash, next, expires, now.toISOString()).run();
  const redirectUri = `${url.origin}/auth/google/callback`;
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.searchParams.set('client_id', clientId);
  google.searchParams.set('redirect_uri', redirectUri);
  google.searchParams.set('response_type', 'code');
  google.searchParams.set('scope', 'openid email profile');
  google.searchParams.set('access_type', 'online');
  google.searchParams.set('state', state);
  return NextResponse.redirect(google);
}
