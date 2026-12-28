import { NextRequest, NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { changePoolKey, removePoolKey, testPoolKey } from '@/lib/cloudflare-llm';

export const runtime = 'nodejs';
type Context = { params: Promise<{id:string}> };
export async function PATCH(req: NextRequest, {params}: Context) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  const {id} = await params;
  const body = await req.json().catch(() => null);
  if (typeof body?.is_active !== 'boolean') return NextResponse.json({error:'Invalid update'}, {status:400});
  try {
    // Enabling a key first verifies that it can generate visible output.
    const ok = body.is_active ? await testPoolKey(id) : await changePoolKey(id, false);
    return NextResponse.json({ok}, {status:ok ? 200 : 400});
  } catch { return NextResponse.json({error:'Key update failed'}, {status:500}); }
}
export async function DELETE(_req: NextRequest, {params}: Context) {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({error:'unauthorized'}, {status:401});
  try {
    const ok = await removePoolKey((await params).id);
    return NextResponse.json({ok}, {status:ok ? 200 : 404});
  } catch { return NextResponse.json({error:'Key deletion failed'}, {status:500}); }
}
