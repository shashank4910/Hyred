import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { cloudStorage, type ResumeDatabase } from './cloudflare';

export const SESSION_COOKIE = 'hyred_session';
// Workers Web Crypto limits PBKDF2 to 100,000 iterations.
const PASSWORD_ITERATIONS = 100_000;
const SESSION_DAYS = 30;

export type AuthUser = {
  id: string;
  email: string;
  full_name: string | null;
  email_verified: boolean;
};

type AuthUserRow = {
  id: string;
  email: string;
  full_name: string | null;
  email_verified: number;
};

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a[i] ^ b[i];
  return result === 0;
}

export function authDb(): ResumeDatabase {
  const cloud = cloudStorage();
  if (!cloud) throw new Error('Cloudflare D1 is required for authentication');
  return cloud.DB;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt.buffer as ArrayBuffer, iterations: PASSWORD_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$${PASSWORD_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [algorithm, iterationsRaw, saltRaw, expectedRaw] = stored.split('$');
  if (algorithm !== 'pbkdf2' || !iterationsRaw || !saltRaw || !expectedRaw) return false;
  const iterations = Number(iterationsRaw);
  if (!Number.isInteger(iterations) || iterations < 50_000 || iterations > 500_000) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: base64UrlToBytes(saltRaw).buffer as ArrayBuffer, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return constantTimeEqual(new Uint8Array(bits), base64UrlToBytes(expectedRaw));
}

function toAuthUser(row: AuthUserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    full_name: row.full_name,
    email_verified: row.email_verified === 1,
  };
}

export async function findAuthUserByEmail(db: ResumeDatabase, email: string) {
  return db.prepare(
    'SELECT id,email,password_hash,google_sub,full_name,email_verified FROM auth_users WHERE email=? COLLATE NOCASE',
  ).bind(email.trim().toLowerCase()).first<{
    id: string;
    email: string;
    password_hash: string | null;
    google_sub: string | null;
    full_name: string | null;
    email_verified: number;
  }>();
}

export async function findAuthUserByGoogleSub(db: ResumeDatabase, googleSub: string) {
  return db.prepare(
    'SELECT id,email,password_hash,google_sub,full_name,email_verified FROM auth_users WHERE google_sub=?',
  ).bind(googleSub).first<{
    id: string;
    email: string;
    password_hash: string | null;
    google_sub: string | null;
    full_name: string | null;
    email_verified: number;
  }>();
}

export async function createPasswordUser(db: ResumeDatabase, email: string, password: string, fullName: string | null) {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  await db.prepare(
    'INSERT INTO auth_users(id,email,password_hash,full_name,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
  ).bind(id, email.trim().toLowerCase(), passwordHash, fullName, 1, now, now).run();
  return { id, email: email.trim().toLowerCase(), full_name: fullName, email_verified: true } satisfies AuthUser;
}

export async function upsertGoogleUser(
  db: ResumeDatabase,
  googleSub: string,
  email: string,
  fullName: string | null,
) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await findAuthUserByGoogleSub(db, googleSub);
  const now = new Date().toISOString();
  if (existing) {
    await db.prepare(
      'UPDATE auth_users SET google_sub=?,email=?,full_name=?,email_verified=1,updated_at=? WHERE id=?',
    ).bind(googleSub, normalizedEmail, fullName ?? existing.full_name, now, existing.id).run();
    return { id: existing.id, email: normalizedEmail, full_name: fullName ?? existing.full_name, email_verified: true } satisfies AuthUser;
  }
  // Never silently attach a Google identity to an existing password account.
  if (await findAuthUserByEmail(db, normalizedEmail)) throw new Error('account_exists');
  const profile = await db.prepare('SELECT id FROM profiles WHERE email=? COLLATE NOCASE').bind(normalizedEmail).first<{ id: string }>();
  if (profile) throw new Error('account_exists');
  const id = crypto.randomUUID();
  await db.prepare(
    'INSERT INTO auth_users(id,email,google_sub,full_name,email_verified,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',
  ).bind(id, normalizedEmail, googleSub, fullName, 1, now, now).run();
  return { id, email: normalizedEmail, full_name: fullName, email_verified: true } satisfies AuthUser;
}

export async function createSession(db: ResumeDatabase, userId: string): Promise<string> {
  const raw = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO auth_sessions(token_hash,user_id,expires_at,created_at,last_seen_at) VALUES(?,?,?,?,?)',
  ).bind(await sha256(raw), userId, expires, now.toISOString(), now.toISOString()).run();
  return raw;
}

export async function getAuthUserFromToken(db: ResumeDatabase, token: string | null | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const row = await db.prepare(
    `SELECT u.id,u.email,u.full_name,u.email_verified
     FROM auth_sessions s JOIN auth_users u ON u.id=s.user_id
     WHERE s.token_hash=? AND s.expires_at>?`,
  ).bind(await sha256(token), new Date().toISOString()).first<AuthUserRow>();
  return row ? toAuthUser(row) : null;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  try {
    const db = authDb();
    const cookieStore = await cookies();
    return getAuthUserFromToken(db, cookieStore.get(SESSION_COOKIE)?.value);
  } catch {
    return null;
  }
}

export async function getCurrentUserFromRequest(request: Request): Promise<AuthUser | null> {
  try {
    const db = authDb();
    const cookie = request.headers.get('cookie') ?? '';
    const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
    return getAuthUserFromToken(db, match?.[1]);
  } catch {
    return null;
  }
}

export function setSessionCookie(response: NextResponse, token: string) {
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(response: NextResponse) {
  response.cookies.set(SESSION_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
