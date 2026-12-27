import 'server-only';
import { hashPassword } from './cloudflare-auth';
import type { ResumeDatabase } from './cloudflare';

const encoder = new TextEncoder();
export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.AUTH_FROM_EMAIL && (process.env.AUTH_CODE_SECRET?.length ?? 0) >= 32);
}

async function digest(value: string) {
  const secret = process.env.AUTH_CODE_SECRET;
  if (!secret || secret.length < 32) throw new Error('Email verification is not configured');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function newCode() {
  const value = new Uint32Array(1);
  // Rejection sampling keeps all six-digit codes equally likely.
  do { crypto.getRandomValues(value); } while (value[0] >= 4294000000);
  return String(value[0] % 1000000).padStart(6, '0');
}

async function rateAllowed(db: ResumeDatabase, key: string, seconds: number, max: number) {
  const now = Math.floor(Date.now() / 1000);
  const end = (Math.floor(now / seconds) + 1) * seconds;
  const bucket = await digest(`rate:${key}:${end}`);
  const row = await db.prepare(`INSERT INTO auth_rate_limits(bucket,count,expires_at) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count`).bind(bucket, end).first<{ count: number }>();
  return !!row && row.count <= max;
}

export async function beginEmailVerification(db: ResumeDatabase, email: string, password: string, name: string | null, ip: string) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  await db.batch([
    db.prepare('DELETE FROM auth_rate_limits WHERE expires_at<=?').bind(nowSeconds),
    db.prepare('DELETE FROM auth_email_challenges WHERE expires_at<=?').bind(new Date().toISOString()),
  ]);
  if (!await rateAllowed(db, `ip:${ip}`, 3600, 30) ||
      !await rateAllowed(db, `email:${email}`, 3600, 5) ||
      !await rateAllowed(db, `cooldown:${email}`, 60, 1)) return null;
  const id = crypto.randomUUID();
  const code = newCode();
  const now = new Date();
  const hash = await digest(`code:${id}:${code}`);
  const passwordHash = await hashPassword(password);
  await db.prepare('INSERT INTO auth_email_challenges(id,email,password_hash,full_name,code_hash,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
    .bind(id, email, passwordHash, name, hash, new Date(now.getTime() + 600000).toISOString(), now.toISOString()).run();
  try {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json', 'Idempotency-Key': `hyred-verify-${id}` },
      body: JSON.stringify({ from: process.env.AUTH_FROM_EMAIL, to: [email], subject: 'Your Hyred verification code',
        text: `Your Hyred verification code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.` }),
    });
    if (!result.ok) throw new Error('Delivery failed');
  } catch {
    await db.prepare('DELETE FROM auth_email_challenges WHERE id=?').bind(id).run();
    throw new Error('Verification email could not be sent');
  }
  return id;
}

export async function finishEmailVerification(db: ResumeDatabase, id: string, code: string) {
  const now = new Date().toISOString();
  const hash = await digest(`code:${id}:${code}`);
  const attempt = await db.prepare(`UPDATE auth_email_challenges SET attempts=attempts+1
    WHERE id=? AND attempts<5 AND expires_at>? RETURNING attempts`).bind(id, now).first<{ attempts: number }>();
  if (!attempt) return null;
  const challenge = await db.prepare(`DELETE FROM auth_email_challenges WHERE id=? AND code_hash=? AND expires_at>?
    RETURNING email,password_hash,full_name`).bind(id, hash, now).first<{ email: string; password_hash: string; full_name: string | null }>();
  if (!challenge) return null;
  const existing = await db.prepare('SELECT id FROM auth_users WHERE email=? COLLATE NOCASE').bind(challenge.email).first<{ id: string }>();
  const profile = await db.prepare('SELECT id,user_id FROM profiles WHERE email=? COLLATE NOCASE').bind(challenge.email).first<{ id: string; user_id: string | null }>();
  if (existing || profile?.user_id) return null;
  const userId = crypto.randomUUID();
  const statements = [db.prepare('INSERT INTO auth_users(id,email,password_hash,full_name,email_verified,created_at,updated_at) VALUES(?,?,?,?,1,?,?)')
    .bind(userId, challenge.email, challenge.password_hash, challenge.full_name, now, now)];
  if (profile) {
    statements.push(db.prepare('UPDATE profiles SET user_id=?,updated_at=? WHERE id=? AND user_id IS NULL').bind(userId, now, profile.id));
  } else {
    statements.push(db.prepare('INSERT INTO profiles(id,user_id,email,full_name,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), userId, challenge.email, challenge.full_name, now, now));
  }
  await db.batch(statements);
  const linked = await db.prepare('SELECT id FROM profiles WHERE user_id=?').bind(userId).first<{ id: string }>();
  if (!linked) throw new Error('Profile could not be linked');
  return { id: userId, email: challenge.email };
}
