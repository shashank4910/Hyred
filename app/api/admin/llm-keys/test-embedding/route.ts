import { NextResponse } from 'next/server';
import { isCurrentUserAdmin } from '@/lib/current-user';
import { cloudflareEmbed } from '@/lib/cloudflare-llm';

export const runtime = 'nodejs';

// Uses a fixed synthetic input so the diagnostic cannot send arbitrary data.
export async function POST() {
  if (!(await isCurrentUserAdmin())) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  try {
    const vector = await cloudflareEmbed('Synthetic Hyred embedding diagnostic for a software engineering job.', 'admin_embedding_test');
    return NextResponse.json({ ok: true, dimensions: vector.length, finite: vector.every(Number.isFinite) });
  } catch {
    return NextResponse.json({ ok: false, error: 'Embedding provider unavailable.' }, { status: 502 });
  }
}
