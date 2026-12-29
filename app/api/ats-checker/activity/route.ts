import { readScanActivity } from '@/lib/ats-activity';
import { cloudStorage } from '@/lib/cloudflare';

export const dynamic = 'force-dynamic';

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const db = cloudStorage()?.DB;
    const counts = db && await readScanActivity(db);
    if (counts) return Response.json(counts, { headers });
  } catch {
    console.warn('ATS activity read unavailable');
  }
  return Response.json(null, { status: 503, headers });
}
