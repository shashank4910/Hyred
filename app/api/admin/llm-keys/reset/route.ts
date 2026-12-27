import { NextRequest, NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { isPoolProvider, resetPoolCounters } from '@/lib/cloudflare-llm';
export const runtime = 'nodejs';
export async function POST(req: NextRequest) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  const body = await req.json().catch(() => null);
  if (!body || (body.provider !== 'all' && !isPoolProvider(body.provider)))
    return NextResponse.json({error:'Invalid provider'}, {status:400});
  try { return NextResponse.json({ok:true, reset:await resetPoolCounters(body.provider)}); }
  catch { return NextResponse.json({error:'Reset failed'}, {status:500}); }
}
