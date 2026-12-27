'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mail, Lock, Loader2 } from 'lucide-react';
import { SignUpLegalConsent } from '@/app/_components/LegalConsentFields';

type Mode = 'signin' | 'signup';

/**
 * When the shared free-tier Supabase Postgres is saturated, auth requests die
 * with raw transport errors ("fetch failed" / gateway timeout / 5xx "Database
 * error querying schema") which look like a bug to users. Map those to one
 * friendly retry-later message; pass everything else (e.g. "Invalid login
 * credentials") through untouched.
 */
function friendlyAuthError(e: unknown): string {
  const msg = (e as Error)?.message ?? String(e);
  const l = msg.toLowerCase();
  const transient =
    l.includes('timeout') ||
    l.includes('timed out') ||
    l.includes('fetch failed') ||
    l.includes('failed to fetch') ||
    l.includes('database error') ||
    l.includes('unexpected_failure') ||
    l.includes('service unavailable') ||
    l.includes('bad gateway') ||
    l.includes('gateway') ||
    /\b(500|502|503|504)\b/.test(msg);
  return transient
    ? 'Hyred is temporarily unavailable — our database is overloaded. Please try again in a few minutes.'
    : msg;
}

export function LoginForm({ next, googleAuthEnabled, authError }: { next?: string; googleAuthEnabled: boolean; authError?: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(authError === 'google_signup_required' ? 'To create an account with Google, select Sign up and accept the terms first.' : authError === 'google_account_conflict' ? 'This email already has an account. Sign in with your existing method or contact support.' : authError ? 'Google sign-in could not be completed. Please try again.' : null);
  const [info, setInfo] = useState<string | null>(null);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const safeNext = next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/';

  function requireLegalConsent(): boolean {
    if (mode === 'signin') return true;
    if (acceptedLegal) return true;
    setError('Please confirm you are 18+ and accept the Terms and Privacy Policy.');
    return false;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === 'signup' && !requireLegalConsent()) {
        setLoading(false);
        return;
      }
      const response = await fetch(`/api/auth/${challengeId ? 'verify-email' : mode}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(challengeId ? { challengeId, code } : { email, password, acceptedLegal }),
      });
      const payload = (await response.json()) as { error?: string; challengeId?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Authentication failed.');
      if (mode === 'signup' && !challengeId && payload.challengeId) {
        setChallengeId(payload.challengeId);
        setInfo('Check your email for the six-digit verification code.');
        return;
      }
      router.push(safeNext);
      router.refresh();
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setLoading(false);
    }
  }

  async function googleSignIn() {
    if (!requireLegalConsent()) return;
    setGoogleLoading(true);
    setError(null);
    window.location.assign(`/auth/google?next=${encodeURIComponent(safeNext)}&legal=${mode === 'signup' && acceptedLegal ? '1' : '0'}`);
  }

  async function resendCode() {
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const response = await fetch('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, acceptedLegal }) });
      const payload = await response.json() as { error?: string; challengeId?: string };
      if (!response.ok || !payload.challengeId) throw new Error(payload.error ?? 'Could not resend code.');
      setChallengeId(payload.challengeId);
      setCode('');
      setInfo('A new code was sent to your email.');
    } catch (e) { setError(friendlyAuthError(e)); }
    finally { setLoading(false); }
  }

  return (
    <div className="card space-y-4">
      {googleAuthEnabled && !challengeId && (
        <>
          <button
            type="button"
            onClick={googleSignIn}
            disabled={googleLoading || loading || (mode === 'signup' && !acceptedLegal)}
            className="btn w-full justify-center gap-2"
          >
            {googleLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <GoogleIcon />
            )}
            Continue with Google
          </button>

          <div className="flex items-center gap-3 text-xs text-on-surface-variant">
            <span className="h-px flex-1 bg-outline-variant" />
            or
            <span className="h-px flex-1 bg-outline-variant" />
          </div>
        </>
      )}

      <form onSubmit={submit} className="space-y-3">
        {challengeId ? (
          <div className="space-y-2">
            <p className="text-sm">Verify {email}</p>
            <input className="input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
              required placeholder="Six-digit code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          </div>
        ) : <>
        <div className="relative">
          <Mail className="absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
          <input
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            className="input pl-9"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="relative">
          <Lock className="absolute left-3 top-2.5 h-4 w-4 text-text-muted" />
          <input
            type="password"
            required
            minLength={mode === 'signup' ? 8 : 1}
            maxLength={128}
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder="Password"
            className="input pl-9"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        </>}
        {error && <p className="text-xs text-error">{error}</p>}
        {info && <p className="text-xs text-emerald-600">{info}</p>}
        {mode === 'signup' && !challengeId && (
          <SignUpLegalConsent checked={acceptedLegal} onChange={setAcceptedLegal} />
        )}
        <button
          type="submit"
          disabled={loading || (mode === 'signup' && !acceptedLegal)}
          className="btn-primary w-full"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : challengeId ? 'Verify email' : mode === 'signin' ? (
            'Sign in'
          ) : (
            'Create account'
          )}
        </button>
      </form>

      {challengeId && <div className="flex justify-between text-xs text-primary">
        <button type="button" disabled={loading} onClick={resendCode}>Resend code</button>
        <button type="button" onClick={() => { setChallengeId(null); setCode(''); setInfo(null); setError(null); }}>Edit email</button>
      </div>}

      <p className="text-center text-xs text-on-surface-variant">
        {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}{' '}
        <button
          type="button"
          onClick={() => {
            setMode(mode === 'signin' ? 'signup' : 'signin');
            setError(null);
            setInfo(null);
            setAcceptedLegal(false);
            setChallengeId(null);
            setCode('');
          }}
          className="text-primary font-medium hover:underline"
        >
          {mode === 'signin' ? 'Sign up' : 'Sign in'}
        </button>
      </p>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.46 14.97.5 12 .5A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 4.75 12 4.75Z"
      />
    </svg>
  );
}
