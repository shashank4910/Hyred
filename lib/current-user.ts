import { cloudStorage } from './cloudflare';
import { d1Profile } from './d1-resumes';
import { getCurrentUser as getCloudflareAuthUser, type AuthUser } from './cloudflare-auth';
import type { Profile } from './types';

/** Cloudflare D1 is the source of truth for identity and profile ownership. */
export async function getCurrentUser(): Promise<AuthUser | null> {
  return getCloudflareAuthUser();
}

export async function getCurrentProfile(): Promise<Profile | null> {
  const user = await getCurrentUser();
  const cloud = cloudStorage();
  if (!user || !cloud) return null;
  return d1Profile(cloud.DB, user.id, user.email);
}

export async function requireProfile(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) throw new Error('Not authenticated');
  return profile;
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const admin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return Boolean(admin && email && email.trim().toLowerCase() === admin);
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const user = await getCurrentUser();
  const cloud = cloudStorage();
  if (!user || !cloud) return false;
  if (isAdminEmail(user.email)) return true;
  const row = await cloud.DB.prepare('SELECT is_admin FROM profiles WHERE user_id=?').bind(user.id).first<{ is_admin: number }>();
  return row?.is_admin === 1;
}
