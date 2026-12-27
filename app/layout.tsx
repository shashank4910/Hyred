import type { Metadata } from 'next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { AppToaster } from './_components/AppToaster';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.hyred.in'),
  title: { default: 'Hyred', template: '%s · Hyred' },
  description: 'Check your resume, compare it with a job description and tailor your resume and cover letter with Hyred.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="light">
      <body className="min-h-screen bg-background text-on-surface font-sans antialiased">
        {children}
        <AppToaster />
        <SpeedInsights />
      </body>
    </html>
  );
}
