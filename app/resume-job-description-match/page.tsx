import { getCurrentProfile, isCurrentUserAdmin } from '@/lib/current-user';
import { AppShell } from '@/app/(app)/_components/AppShell';
import { ApplicationStudio } from './ApplicationStudio';
export const dynamic='force-dynamic';
export const metadata={
  title:'Match Your Resume to a Job Description',
  description:'Compare your resume with a job posting. Find supported requirements, review suggested edits and prepare a tailored application.',
  alternates:{canonical:'https://www.hyred.in/resume-job-description-match'},
};

export default async function JobMatchPage() {
  const profile=await getCurrentProfile();
  const studio = <ApplicationStudio signedIn={!!profile} initial={profile?.resume_text || ''} />;
  if (!profile) return studio;
  return <AppShell profile={{ email: profile.email, full_name: profile.full_name }}
    isAdmin={await isCurrentUserAdmin()}>{studio}</AppShell>;
}
