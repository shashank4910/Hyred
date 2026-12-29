import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { AtsCheckerWidget } from './AtsCheckerWidget';
import styles from '../../home.module.css';

const title = 'ATS Resume Score Checker | Hyred';
const description = 'Upload or paste your resume to check its structure and readability. Add a job description to compare keywords and review potential gaps.';
const url = 'https://www.hyred.in/free-tools/ats-score-checker';

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { title, description, url, siteName: 'Hyred', type: 'website' },
  twitter: { card: 'summary', title, description },
  alternates: { canonical: url },
};

export default function AtsScoreCheckerLandingPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Hyred ATS Resume Score Checker',
    url,
    description,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
  };

  return (
    <div className={styles.site}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <header className={styles.header}>
        <Link href="/" className={styles.brand}><span aria-hidden>H</span>Hyred</Link>
        <nav aria-label="Main">
          <Link href="/free-tools/ats-score-checker" aria-current="page">ATS checker</Link>
          <Link href="/resume-job-description-match">Job match</Link>
        </nav>
        <button className={styles.signIn} type="submit" form="ats-sign-in">Sign in <ArrowUpRight size={17} aria-hidden /></button>
      </header>
      <main className="group px-4 pb-16 pt-10 sm:pt-16 has-[[data-report]]:pt-5">
        <div className="mx-auto max-w-4xl group-has-[[data-report]]:max-w-[1240px]">
          <div className="mx-auto mb-8 max-w-2xl text-center group-has-[[data-report]]:hidden">
            <h1 className="text-4xl font-medium tracking-[-0.05em] sm:text-5xl">ATS resume score checker</h1>
            <p className="mt-4 text-base leading-relaxed text-[#485956] sm:text-lg">
              Upload your resume or paste the text to check how an applicant tracking system (ATS)
              might read it. Add a job description to compare keywords.
            </p>
          </div>
          <section id="tool" aria-label="Check your resume">
            <AtsCheckerWidget />
          </section>
          <section className="mx-auto mt-12 max-w-2xl group-has-[[data-report]]:hidden">
            <h2 className="text-2xl font-bold tracking-tight">How to use your score</h2>
            <p className="my-4 leading-relaxed text-[#485956]">
              Hyred’s score is a guide. Each employer may screen applications differently.
              Check whether your sections and skills came through clearly. If a keyword is
              missing, add it only when you can point to work you’ve done.
            </p>
            <Link className={styles.inline} href="/resume-job-description-match">
              Match your resume to a job description <ArrowUpRight aria-hidden size={17} />
            </Link>
          </section>
        </div>
      </main>
      <footer className={styles.footer}>
        <Link href="/" className={styles.brand}><span aria-hidden>H</span>Hyred</Link>
        <nav aria-label="Footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/contact">Contact</Link>
        </nav>
      </footer>
    </div>
  );
}
