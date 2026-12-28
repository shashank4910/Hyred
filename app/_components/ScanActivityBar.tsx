'use client';

import { useEffect, useState } from 'react';
import type { ScanActivity } from '@/lib/ats-activity';
import styles from '../home.module.css';

const number = new Intl.NumberFormat('en-IN');

export function ScanActivityBar() {
  const [counts, setCounts] = useState<ScanActivity | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;

    async function refresh() {
      clearTimeout(timer);
      controller?.abort();
      if (document.hidden) {
        controller = undefined;
        return;
      }
      controller = new AbortController();
      const { signal } = controller;
      try {
        const response = await fetch('/api/ats-checker/activity', {
          cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
        });
        const data = response.ok ? await response.json() : null;
        if (!signal.aborted) setCounts(data);
      } catch {
        if (!signal.aborted) setCounts(null);
      } finally {
        if (!signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }

    void refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearTimeout(timer);
      controller?.abort();
    };
  }, []);

  return (
    <dl className={styles.activity} aria-label="Resume scan activity">
      <div>
        <dt>Scans today (IST)</dt>
        <dd>{counts ? number.format(counts.today) : '—'}</dd>
      </div>
      <div>
        <dt>Active scans</dt>
        <dd>
          {counts && <span className={styles.liveDot} aria-hidden="true" />}
          {counts ? number.format(counts.active) : '—'}
        </dd>
      </div>
    </dl>
  );
}
