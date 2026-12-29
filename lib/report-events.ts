export const browserEvents = ['view', 'focus', 'signup_click', 'restored', 'applied'] as const;
export type BrowserEvent = (typeof browserEvents)[number];
export function trackReport(event: BrowserEvent) {
  void fetch('/api/ats-checker/event', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event }),
    keepalive: true,
  }).catch(() => {});
}
