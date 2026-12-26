import { getCurrentProfile } from '@/lib/current-user';
import { cloudStorage } from '@/lib/cloudflare';
import { supabaseAdmin } from '@/lib/supabase/server';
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
    const { data } = cloudStorage() ? { data: profile } : await supabaseAdmin()
      .from('profiles')
      .select('resume_original_path, resume_original_filename')
      .eq('id', profile.id)
      .maybeSingle();
    const row = data as {
      resume_original_path?: string | null;
      resume_original_filename?: string | null;
    } | null;
    hasOriginalResume = !!row?.resume_original_path;
    originalFilename = row?.resume_original_filename ?? null;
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
