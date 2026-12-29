import { NextRequest, NextResponse } from 'next/server';
import { authDb, createPasswordUser, createSession, findAuthUserByEmail, setSessionCookie } from '@/lib/cloudflare-auth';
import { d1Profile } from '@/lib/d1-resumes';
import { countReport } from '@/lib/report-usage';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; password?: string; full_name?: string; fromReport?:boolean };
    const email = body.email?.trim().toLowerCase() ?? '';
    const password = body.password ?? '';
    if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    if (password.length < 8) return NextResponse.json({ error: 'Password must be at least 8 characters.' }, { status: 400 });
    const db = authDb();
    if (await findAuthUserByEmail(db, email)) return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    const user = await createPasswordUser(db, email, password, body.full_name?.trim() || null);
    await d1Profile(db, user.id, user.email);
    const response = NextResponse.json({ ok: true, user: { id: user.id, email: user.email } });
    setSessionCookie(response, await createSession(db, user.id));
    if(body.fromReport===true)await countReport('signup');
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not create account.' }, { status: 500 });
  }
}
