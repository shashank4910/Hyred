import { getCurrentProfile } from '@/lib/current-user';
import { ApplicationStudio } from './ApplicationStudio';
export const dynamic='force-dynamic';
export const metadata={
  title:'Match Your Resume to a Job Description',
  description:'Compare your resume with a job posting. Find supported requirements, review suggested edits and prepare a tailored application.',
  alternates:{canonical:'https://www.hyred.in/resume-job-description-match'},
};

export default async function JobMatchPage() {
  const profile=await getCurrentProfile();
  return <ApplicationStudio signedIn={!!profile} initial={profile?.resume_text || ''} />;
}
