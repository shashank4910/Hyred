import { NextRequest, NextResponse } from 'next/server';
import { authDb, createSession, findAuthUserByEmail, setSessionCookie, verifyPassword } from '@/lib/cloudflare-auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const db = authDb();
    const user = await findAuthUserByEmail(db, body.email ?? '');
    if (!user || !(await verifyPassword(body.password ?? '', user.password_hash))) {
      return NextResponse.json({ error: 'Invalid login credentials' }, { status: 401 });
    }
    const response = NextResponse.json({ ok: true, user: { id: user.id, email: user.email } });
    setSessionCookie(response, await createSession(db, user.id));
    return response;
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not sign in.' }, { status: 500 });
  }
}
