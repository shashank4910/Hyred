import { NextRequest, NextResponse } from 'next/server';
import { authDb, clearSessionCookie, SESSION_COOKIE } from '@/lib/cloudflare-auth';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (token) {
      const db = authDb();
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
      const bytes = new Uint8Array(digest);
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      const hash = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
      await db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(hash).run();
    }
  } catch {
    // Clearing the browser cookie is still useful if the session row is gone.
  }
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  return response;
}
