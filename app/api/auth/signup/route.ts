import { NextRequest, NextResponse } from 'next/server';
import { authDb, createPasswordUser, createSession, findAuthUserByEmail, setSessionCookie } from '@/lib/cloudflare-auth';
import { d1Profile } from '@/lib/d1-resumes';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; password?: string; full_name?: string };
    const email = body.email?.trim().toLowerCase() ?? '';
    const password = body.password ?? '';
    if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
    const db = authDb();
    if (await findAuthUserByEmail(db, email)) return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    // Legacy profiles can exist before a Cloudflare auth identity is linked.
    // Never attach their data to a password chosen without email verification.
    const existingProfile = await db.prepare('SELECT id FROM profiles WHERE email=? COLLATE NOCASE')
      .bind(email).first<{ id: string }>();
    if (existingProfile) {
      return NextResponse.json({
        error: 'A profile already exists for this email. Use your existing sign-in method or contact support for account recovery.',
      }, { status: 409 });
    }
    const user = await createPasswordUser(db, email, password, body.full_name?.trim() || null);
    await d1Profile(db, user.id, user.email);
    const response = NextResponse.json({ ok: true, user: { id: user.id, email: user.email } });
    setSessionCookie(response, await createSession(db, user.id));
    return response;
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed: (profiles\.email|auth_users\.email)/i.test(error.message)) {
      return NextResponse.json({ error: 'An account or profile with this email already exists. Please sign in or contact support.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Could not create account. Please try again.' }, { status: 500 });
  }
}
