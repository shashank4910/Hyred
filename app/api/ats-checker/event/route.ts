import { browserEvents } from '@/lib/report-events';
import { countReport } from '@/lib/report-usage';
import { getCurrentUser } from '@/lib/cloudflare-auth';

export async function POST(req: Request) {
  if (
    req.headers.get('origin') !== new URL(req.url).origin ||
    !req.headers.get('content-type')?.startsWith('application/json')
  )
    return new Response(null, { status: 403 });
  const { event } = (await req.json().catch(() => null)) ?? {};
  if (!browserEvents.includes(event)) return new Response(null, { status: 400 });
  if ((event === 'applied' || event === 'restored') && !(await getCurrentUser()))
    return new Response(null, { status: 401 });
  await countReport(event);
  return new Response(null, { status: 204 });
}
