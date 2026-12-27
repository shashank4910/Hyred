import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * Legacy callback kept for old links. Cloudflare Google OAuth uses
 * /auth/google/callback and creates its D1 session there.
 */
export async function GET(req: NextRequest) {
  const { origin } = new URL(req.url);
  return NextResponse.redirect(`${origin}/login?error=auth_callback_failed`);
}
