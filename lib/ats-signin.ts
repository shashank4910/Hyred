// One pending scan per tab. The return URL carries only a random lookup token.
const key = 'hyred:pending-ats-scan';
const lifetime = 30 * 60 * 1000;
export interface ScanDraft {
  resume: string;
  job: string;
  filename: string;
  checked: boolean;
  selection?: {label:string;quote:string;focus?:string};
  comparison?: {before:string;after:string};
  pdf?: string;
  docx?: string;
}

export function storeScan(storage: Storage, draft: ScanDraft, now = Date.now()) {
  const token = crypto.randomUUID();
  const item = { ...draft, token, expires: now + lifetime };
  try {
    storage.setItem(key, JSON.stringify(item));
  } catch (error) {
    if (!item.pdf && !item.docx) throw error;
    // A large attachment may exceed the browser quota. Keep the full parsed text.
    delete item.pdf;
    delete item.docx;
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
  const docx = typeof data.docx === 'string' && /^data:application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document;base64,[A-Za-z0-9+/=]+$/.test(data.docx)
    ? data.docx : undefined;
  const pick=data.selection, compare=data.comparison;
  const valid=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<600;
  const selection=valid(pick?.label)&&valid(pick.quote)
    ? {quote:pick.quote,label:pick.label,...(valid(pick.focus)?{focus:pick.focus}:{})}:undefined;
  const comparison=valid(compare?.before)&&valid(compare.after)
    ? {before:compare.before,after:compare.after}:undefined;
  return {resume, job, filename, checked, ...(pdf ? {pdf} : docx ? {docx} : {}),
    ...(selection?{selection}:{}),...(comparison?{comparison}:{})};
}

export function discardScan(storage: Storage) {
  storage.removeItem(key);
}
