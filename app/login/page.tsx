import { LoginForm } from './LoginForm';
import { ToastCleanupOnLogin } from './ToastCleanupOnLogin';
import { LegalFooterLinks } from '@/app/_components/LegalFooterLinks';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const sp = await searchParams;
  return (
    <div className="relative min-h-screen flex items-center justify-center px-4 bg-background overflow-hidden">
      <div className="bg-motion-grid">
        <div className="mg-glow" />
        <div className="mg-pattern" />
        <div className="mg-pattern-cross" />
      </div>
      <ToastCleanupOnLogin />
      <div className="relative z-10 w-full max-w-sm space-y-6">
        <div className="text-center space-y-3">
          <div className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary">
            <span className="text-xl font-bold">H</span>
          </div>
          <h1 className="text-headline-md font-bold text-on-surface">Hyred</h1>
          <p className="text-body-sm text-on-surface-variant">
            AI Career Engine — match smarter, apply faster.
          </p>
        </div>
        {sp.error?.startsWith('google_') && (
          <p role="alert" className="text-sm text-error">
            {sp.error === 'google_state_expired'
              ? 'Your Google sign-in expired or could not be verified. Please try again in this browser.'
              : 'Google sign-in could not finish. Please try again or use email sign-in.'}
          </p>
        )}
        <LoginForm next={sp.next} />
        <div className="text-center">
          <LegalFooterLinks />
        </div>
      </div>
    </div>
  );
}
