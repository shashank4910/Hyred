import { NextRequest, NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { importMasterKeys, masterKeySummary } from '@/lib/cloudflare-llm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  try { return NextResponse.json({platforms:await masterKeySummary()}); }
  catch { return NextResponse.json({error:'Master storage unavailable'}, {status:500}); }
}

export async function POST(req: NextRequest) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  if (!req.headers.get('content-type')?.startsWith('application/json') || Number(req.headers.get('content-length') || 0) > 100000)
    return NextResponse.json({error:'Invalid import request'}, {status:400});
  const body = await req.json().catch(() => null);
  const entries = body?.keys;
  if (!Array.isArray(entries) || !entries.length || entries.length > 6 || entries.some((e: unknown) => {
    if (!e || typeof e !== 'object') return true;
    const row = e as {platform?:unknown; key?:unknown};
    return typeof row.platform !== 'string' || !/^[a-z0-9_-]{1,48}$/i.test(row.platform.trim()) ||
      typeof row.key !== 'string' || row.key.trim().length < 16 || row.key.length > 4096;
  })) return NextResponse.json({error:'Invalid key entries'}, {status:400});
  try { return NextResponse.json(await importMasterKeys(entries)); }
  catch { return NextResponse.json({error:'Could not import keys'}, {status:500}); }
}
