import { LoginForm } from './LoginForm';
import { ToastCleanupOnLogin } from './ToastCleanupOnLogin';
import { LegalFooterLinks } from '@/app/_components/LegalFooterLinks';
import Link from 'next/link';
import { ArrowLeft, FileText, ListChecks, PencilLine } from 'lucide-react';

export const metadata = { title: 'Sign in' };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const returningToScan = sp.next?.startsWith('/ats-checker?scan=') ?? false;
  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-2">
      <ToastCleanupOnLogin />
      <aside className="hidden flex-col justify-between bg-primary p-12 text-white lg:flex xl:p-16">
        <Link href="/" className="inline-flex w-fit items-center gap-2 text-2xl font-semibold tracking-tight">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#D9E69B] text-primary">H</span>Hyred
        </Link>
        <div className="max-w-lg">
          <h2 className="text-5xl font-medium leading-tight tracking-[-0.05em] xl:text-6xl">
            {returningToScan ? 'Pick up where your scan left off' : 'Your resume workspace'}
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-[#d4e1d9]">
            {returningToScan
              ? 'Your scan will reopen after you create an account or sign in. Then you can keep reviewing your resume and compare it with a job.'
              : 'Keep your resume, job matches and application drafts in one place.'}
          </p>
          <div className="mt-10 divide-y divide-white/20 border-y border-white/20">
            {[
              { icon: FileText, text: 'Save your original resume' },
              { icon: ListChecks, text: 'Review ATS findings' },
              { icon: PencilLine, text: 'Edit application drafts' },
            ].map(({ icon: Icon, text }) => <div key={text} className="flex items-center gap-3 py-4 text-sm">
              <Icon size={18} aria-hidden />{text}
            </div>)}
          </div>
        </div>
        <Link href="/" className="inline-flex w-fit items-center gap-2 text-sm text-[#d4e1d9]"><ArrowLeft size={16} /> Back to home</Link>
      </aside>
      <main className="flex items-center justify-center px-5 py-12 sm:px-10">
      <div className="w-full max-w-sm space-y-6">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-primary lg:hidden"><ArrowLeft size={16} /> Hyred</Link>
        <div>
          <h1 className="text-3xl font-medium tracking-tight text-primary">
            {returningToScan ? 'Continue with your resume' : 'Sign in to Hyred'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-on-surface-variant">
            {returningToScan
              ? 'Create a free account or sign in to return to your scan. Your resume text and report will come with you.'
              : 'Access your resume workspace or create an account.'}
          </p>
        </div>
        {sp.error?.startsWith('google_') && (
          <p role="alert" className="text-sm text-error">
            {sp.error === 'google_state_expired'
              ? 'Your Google sign-in expired or could not be verified. Please try again in this browser.'
              : 'Google sign-in could not finish. Please try again or use email sign-in.'}
          </p>
        )}
        <LoginForm next={sp.next} startWithSignUp={returningToScan} />
        <div className="text-center">
          <LegalFooterLinks />
        </div>
      </div>
      </main>
    </div>
  );
}
