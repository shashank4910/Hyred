// One pending scan per tab. The return URL carries only a random lookup token.
const key = 'hyred:pending-ats-scan';
const lifetime = 30 * 60 * 1000;
export interface ScanDraft {
  resume: string;
  job: string;
  filename: string;
  checked: boolean;
  pdf?: string;
}

export function storeScan(storage: Storage, draft: ScanDraft, now = Date.now()) {
  const token = crypto.randomUUID();
  const item = { ...draft, token, expires: now + lifetime };
  try {
    storage.setItem(key, JSON.stringify(item));
  } catch (error) {
    if (!item.pdf) throw error;
    // A large PDF may exceed the browser quota. Keep the full parsed text.
    delete item.pdf;
    storage.setItem(key, JSON.stringify(item));
  }
  return '/ats-checker?scan=' + token;
}

export function takeScan(storage: Storage, token: string, now = Date.now()): ScanDraft | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  let data;
  try { data = JSON.parse(raw); } catch { storage.removeItem(key); return null; }
  if (!data || typeof data.expires !== 'number' || data.expires <= now) {
    storage.removeItem(key);
    return null;
  }
  if (!token || data.token !== token) return null;
  storage.removeItem(key);
  if (typeof data.resume !== 'string' || !data.resume.trim() || typeof data.job !== 'string' ||
      typeof data.filename !== 'string' || typeof data.checked !== 'boolean') return null;
  const {resume, job, filename, checked} = data;
  const pdf = typeof data.pdf === 'string' && /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(data.pdf)
    ? data.pdf : undefined;
  return {resume, job, filename, checked, ...(pdf ? {pdf} : {})};
}

export function discardScan(storage: Storage) {
  storage.removeItem(key);
}
