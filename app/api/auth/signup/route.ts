import { NextRequest, NextResponse } from 'next/server';
import { authDb, findAuthUserByEmail } from '@/lib/cloudflare-auth';
import { beginEmailVerification, emailConfigured } from '@/lib/email-verification';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    if (!emailConfigured()) return NextResponse.json({ error: 'Email verification is temporarily unavailable. Please try again later.' }, { status: 503 });
    const body = (await req.json()) as { email?: string; password?: string; full_name?: string; acceptedLegal?: boolean };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    if (password.length < 8 || password.length > 128) return NextResponse.json({ error: 'Password must be 8 to 128 characters.' }, { status: 400 });
    if (body.acceptedLegal !== true) return NextResponse.json({ error: 'Please accept the Terms and Privacy Policy and confirm you are 18+.' }, { status: 400 });
    const db = authDb();
    if (await findAuthUserByEmail(db, email)) return NextResponse.json({ error: 'An account with this email already exists. Please sign in.' }, { status: 409 });
    const profile = await db.prepare('SELECT user_id FROM profiles WHERE email=? COLLATE NOCASE').bind(email).first<{ user_id: string | null }>();
    if (profile?.user_id) return NextResponse.json({ error: 'A linked profile already exists for this email. Please contact support for account recovery.' }, { status: 409 });
    const name = typeof body.full_name === 'string' ? body.full_name.trim().slice(0, 100) || null : null;
    const id = await beginEmailVerification(db, email, password, name, req.headers.get('cf-connecting-ip') ?? 'unknown');
    if (!id) return NextResponse.json({ error: 'Too many code requests. Please wait before trying again.' }, { status: 429 });
    return NextResponse.json({ ok: true, challengeId: id });
  } catch {
    return NextResponse.json({ error: 'Could not send the verification code. Please try again later.' }, { status: 503 });
  }
}
