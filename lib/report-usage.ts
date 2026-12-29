import { cloudStorage } from './cloudflare';
import type { BrowserEvent } from './report-events';

export async function countReport(event: BrowserEvent | 'signup' | 'preview' | 'studio_open') {
  try {
    await cloudStorage()
      ?.DB.prepare(
        `INSERT INTO report_events(day,event,total)
      VALUES(date('now','+330 minutes'),?,1) ON CONFLICT(day,event) DO UPDATE SET total=total+1`,
      )
      .bind(event)
      .run();
  } catch {
    console.warn('Report count unavailable');
  }
}

export async function digest(token: string, line: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token + '\n' + line));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
export async function issuePreview(line: string) {
  const db = cloudStorage()?.DB;
  if (!db || line.length < 25 || line.length > 400 || /@|https?:|\d{7,}/i.test(line)) return;
  const token = crypto.randomUUID();
  await db.batch([
    db.prepare('DELETE FROM report_preview WHERE expires<=unixepoch()'),
    db.prepare('INSERT INTO report_preview VALUES(?,unixepoch()+1800)').bind(await digest(token, line)),
  ]);
  return { token, line };
}
