import { getCurrentProfile } from '@/lib/current-user';
import { OnboardingForm } from './OnboardingForm';
import { PageHeader } from '../_components/PageHeader';
import type { ResumeInsights } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Profile' };

export default async function OnboardingPage() {
  const profile = await getCurrentProfile();

  let hasOriginalResume = false;
  let originalFilename: string | null = null;
  if (profile) {
    hasOriginalResume = !!profile.resume_original_path;
    originalFilename = profile.resume_original_filename ?? null;
  }

  return (
    <div>
      <PageHeader
        title="Your profile"
        description="Upload or update the resume you want to check, improve and use for cover letters."
      />
      <OnboardingForm
        initial={{
          email: profile?.email ?? '',
          fullName: profile?.full_name ?? '',
          resumeText: profile?.resume_text ?? '',
          preferences: profile?.preferences ?? {},
          insights: (profile?.insights as ResumeInsights | null) ?? null,
          resumeChars: (profile?.resume_text ?? '').length,
          hasOriginalResume,
          originalFilename,
        }}
      />
    </div>
  );
}
