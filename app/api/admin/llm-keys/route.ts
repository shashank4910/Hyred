import { NextRequest, NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { addPoolKey, isPoolProvider, listPoolKeys, poolProviders, poolUsage } from '@/lib/cloudflare-llm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  try {
    const keys = await listPoolKeys();
    const usage = await poolUsage(Number(req.nextUrl.searchParams.get('days')) || 7);
    const providers = Object.fromEntries(Object.entries(poolProviders).map(([name, p]) => [name, {baseUrl:p.url, model:p.model}]));
    const budgets = Object.fromEntries(Object.keys(poolProviders).map(name => [name, {
      mode:'tokens', defaultDailyLimit:1000000, limitLabel:'tokens/day', freeTierNote:'Local safety limit. Provider billing and limits still apply.'
    }]));
    return NextResponse.json({keys, usage, providers, budgets});
  } catch { return NextResponse.json({error:'Cloudflare key storage is unavailable.'}, {status:500}); }
}

export async function POST(req: NextRequest) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  const body = await req.json().catch(() => null);
  if (!body || !isPoolProvider(body.provider) || typeof body.apiKey !== 'string' ||
      body.apiKey.trim().length < 16 || body.apiKey.length > 4096)
    return NextResponse.json({error:'Provide a supported provider and valid key.'}, {status:400});
  const limit = Number(body.dailyTokenLimit ?? 1000000);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000000000)
    return NextResponse.json({error:'Invalid daily token limit.'}, {status:400});
  try {
    const id = await addPoolKey(body.provider, body.apiKey.trim(),
      typeof body.label === 'string' ? body.label.trim().slice(0, 80) : null, limit);
    return NextResponse.json({ok:true, id});
  } catch { return NextResponse.json({error:'Could not save key. Check encryption setup or duplicate keys.'}, {status:400}); }
}
