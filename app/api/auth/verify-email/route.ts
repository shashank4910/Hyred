import { NextRequest, NextResponse } from 'next/server';
import { authDb, createSession, setSessionCookie } from '@/lib/cloudflare-auth';
import { emailConfigured, finishEmailVerification } from '@/lib/email-verification';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    if (!emailConfigured()) return NextResponse.json({ error: 'Email verification is temporarily unavailable.' }, { status: 503 });
    const body = (await req.json()) as { challengeId?: string; code?: string };
    if (typeof body.challengeId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.challengeId) || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
      return NextResponse.json({ error: 'Enter the six-digit verification code.' }, { status: 400 });
    }
    const db = authDb();
    const user = await finishEmailVerification(db, body.challengeId, body.code);
    if (!user) return NextResponse.json({ error: 'Code is invalid or expired. Request a new code.' }, { status: 400 });
    const response = NextResponse.json({ ok: true, user });
    setSessionCookie(response, await createSession(db, user.id));
    return response;
  } catch {
    return NextResponse.json({ error: 'Could not verify this email. Please try again or contact support.' }, { status: 503 });
  }
}
