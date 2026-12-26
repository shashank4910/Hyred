import { redirect } from 'next/navigation';
import { getCurrentProfile } from '@/lib/current-user';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const profile = await getCurrentProfile();
  redirect(profile?.resume_text ? '/ats-checker' : '/onboarding');
}
