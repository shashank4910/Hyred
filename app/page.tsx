import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, ArrowUpRight, Check, FileText, Plus, ScanLine } from 'lucide-react';
import { getCurrentProfile } from '@/lib/current-user';
import { LogoMarquee } from './_components/LogoMarquee';
import { ScanActivityBar } from './_components/ScanActivityBar';
import styles from './home.module.css';

export const dynamic = 'force-dynamic';

const checker = '/free-tools/ats-score-checker';
const match = '/resume-job-description-match';
const title = 'ATS Resume Checker & Job Description Match | Hyred';
const description = 'Scan your resume for ATS issues, compare your experience with a job description and create an editable resume and cover letter for each role.';
const url = 'https://www.hyred.in/';

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: url },
  openGraph: { type: 'website', siteName: 'Hyred', title, description, url },
  twitter: { card: 'summary', title, description },
};

function ResumePreview() {
  return (
    <figure className={styles.preview} aria-label="Sample resume analysis for a data analyst">
      <div className={styles.canvas}>
        <figcaption><ScanLine aria-hidden size={16} /> Sample resume report</figcaption>
        <div className={styles.paper}>
          <strong>Mira Shah</strong>
          <p>Data Analyst · Bengaluru</p>
          <h3>Experience</h3>
          <b>Data Analyst</b>
          <p>2023 – Present</p>
          <p>Built <mark>SQL dashboards</mark> to track weekly sales across six regions.</p>
          <p>Automated reports with <mark>Python</mark>.</p>
          <h3>Skills</h3>
          <p>SQL, Python, Tableau, Excel</p>
        </div>
        <div className={styles.score}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="43" />
            <circle cx="50" cy="50" r="43" pathLength="100" strokeDasharray="82 100" />
          </svg>
          <b>82</b>
          <span>ATS score</span>
        </div>
        <div className={styles.note}>
          <Check aria-hidden strokeWidth={3} />
          <div><b>Evidence found</b><p>SQL dashboards · Experience</p></div>
        </div>
      </div>
    </figure>
  );
}

const steps = [
  {
    title: 'Check what the scanner reads',
    text: 'Upload a resume or paste the text. Look for missing sections and formatting issues that could make your experience hard to read.',
    link: checker,
    action: 'Try the ATS checker',
  },
  {
    title: 'Find evidence for the role',
    text: 'Compare a job description with your resume. If the role calls for SQL, a bullet about building SQL dashboards shows where you used it. Review gaps before adding any new claims.',
    link: match,
    action: 'Compare with a job description',
  },
  {
    title: 'Refine your application',
    text: 'Review AI suggestions in Fix Studio. Edit your tailored resume and cover letter, keep versions for different roles and download your work as PDF or DOCX.',
    link: '/login',
    action: 'Sign in to Hyred',
  },
];

export default async function Home() {
  const profile = await getCurrentProfile();
  if (profile) redirect(profile.resume_text ? '/ats-checker' : '/onboarding');

  return (
    <div className={styles.site}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{
        __html: JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'Hyred', url, description }),
      }} />
      <header className={styles.header}>
        <Link href="/" className={styles.brand}><span aria-hidden>H</span>Hyred</Link>
        <nav aria-label="Main">
          <Link href={checker}>ATS checker</Link>
          <Link href={match}>Job match</Link>
          <a href="#how">How it works</a>
        </nav>
        <Link className={styles.signIn} href="/login">Sign in <ArrowUpRight size={17} aria-hidden /></Link>
      </header>
      <main>
        <section className={styles.hero}>
          <div className={styles.intro}>
            <h1>See how your<br />resume <em>matches.</em></h1>
            <p>Check your resume for ATS issues, compare it with a job description and refine your application with evidence from your experience.</p>
            <div className={styles.actions}>
              <Link className={styles.primary} href={checker}>Check my resume <ArrowRight aria-hidden size={20} /></Link>
              <Link className={styles.inline} href={match}>Match a job description <ArrowUpRight aria-hidden size={17} /></Link>
            </div>
            <small><FileText size={16} aria-hidden /> Upload a PDF or Word file, or paste text</small>
            <ScanActivityBar />
          </div>
          <ResumePreview />
        </section>
        <section id="how" className={styles.process}>
          <div>
            <h2>From first scan to final draft.</h2>
            <div>
              {steps.map(({ title, text, link, action }, index) => (
                <details key={title} open={index === 0}>
                  <summary><span>0{index + 1}</span>{title}<Plus aria-hidden /></summary>
                  <p>{text}</p>
                  <Link className={styles.inline} href={link}>{action} <ArrowRight aria-hidden size={16} /></Link>
                </details>
              ))}
            </div>
          </div>
        </section>
        <section className={styles.closing}>
          <h2>What does your resume say?</h2>
          <Link className={styles.primary} href={checker}>Check my resume <ArrowRight aria-hidden size={20} /></Link>
        </section>
        <div className={styles.companies}>
          <LogoMarquee />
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
