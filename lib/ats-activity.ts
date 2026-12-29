import type { BatchDatabase, ResumeDatabase } from './cloudflare';

export type ScanActivity = { active: number; today: number };

// Use the same India calendar day on every Worker, including at rollover.
const today = "date('now', '+5 hours', '+30 minutes')";

export function readScanActivity(db: ResumeDatabase) {
  return db.prepare(`
    SELECT (SELECT COUNT(*) FROM ats_in_progress WHERE expires_at > unixepoch()) AS active,
           COALESCE((SELECT completed FROM ats_daily WHERE day = ${today}), 0) AS today
  `).first<ScanActivity>();
}

// One lease per request, so concurrent Workers see the same in-flight count.
// Leases outlive the route's 60s budget in case the Worker is interrupted.
export async function trackScan<T extends Response>(db: BatchDatabase | undefined, scan: () => Promise<T>) {
  if (!db) return scan();
  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('DELETE FROM ats_in_progress WHERE expires_at <= unixepoch()'),
      db.prepare('INSERT INTO ats_in_progress(id, expires_at) VALUES (?, unixepoch() + 120)').bind(id),
    ]);
  } catch {
    console.warn('ATS activity start unavailable');
  }

  let completed = false;
  try {
    const response = await scan();
    completed = response.ok;
    return response;
  } finally {
    // Remove the lease and count the result atomically. Metrics must never block a report.
    try {
      const end = db.prepare('DELETE FROM ats_in_progress WHERE id = ?').bind(id);
      if (completed) {
        await db.batch([end, db.prepare(`
          INSERT INTO ats_daily(day, completed) VALUES (${today}, 1)
          ON CONFLICT(day) DO UPDATE SET completed = completed + 1
        `)]);
      } else {
        await end.run();
      }
    } catch {
      console.warn('ATS activity finish unavailable');
    }
  }
}
