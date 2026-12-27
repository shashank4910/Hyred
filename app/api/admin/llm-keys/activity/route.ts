import { NextRequest, NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { poolActivity } from '@/lib/cloudflare-llm';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(req: NextRequest) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  try { return NextResponse.json({entries:await poolActivity(Number(req.nextUrl.searchParams.get('limit')) || 50)}); }
  catch { return NextResponse.json({error:'Activity unavailable'}, {status:500}); }
}
