export const GOOGLE_STATE_COOKIE = 'hyred_google_state';

export function safeAuthNext(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') ||
      value.includes('\\') || Array.from(value).some(c => c.charCodeAt(0) < 32)) return '/';
  const parsed = new URL(value, 'https://www.hyred.in');
  return parsed.origin === 'https://www.hyred.in' ? parsed.pathname + parsed.search + parsed.hash : '/';
}

export async function googleStateHash(state: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function matchesGoogleState(state: string | null, cookie: string | undefined): boolean {
  if (!state || !cookie || state.length !== cookie.length || state.length > 200) return false;
  let difference = 0;
  for (let i = 0; i < state.length; i++) difference |= state.charCodeAt(i) ^ cookie.charCodeAt(i);
  return difference === 0;
}
