import type { ResumeDatabase } from './cloudflare';
import type { Profile } from './types';

type Row = Omit<Profile, 'preferences' | 'insights' | 'resume_embedding'> & {
  preferences: string;
  insights: string | null;
};

export async function d1Profile(db: ResumeDatabase, userId: string, email: string): Promise<Profile> {
  const read = () => db.prepare(
    'SELECT id,user_id,email,full_name,resume_text,resume_original_path,resume_original_filename,resume_original_mime,preferences,insights,created_at,updated_at FROM profiles WHERE user_id=?'
  ).bind(userId).first<Row>();
  let row = await read();
  if (!row) {
    const now = new Date().toISOString();
    await db.prepare('INSERT INTO profiles(id,user_id,email,created_at,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO NOTHING')
      .bind(crypto.randomUUID(), userId, email.toLowerCase(), now, now).run();
    row = await read();
  }
  if (!row) throw new Error('Could not load profile');
  return { ...row, resume_embedding: null, preferences: JSON.parse(row.preferences),
    insights: row.insights ? JSON.parse(row.insights) : null };
}

const editable = ['full_name','resume_text','resume_original_path','resume_original_filename',
  'resume_original_mime','preferences','insights'] as const;

export async function updateD1Profile(db: ResumeDatabase, profile: Profile, patch: Record<string, unknown>) {
  const keys = editable.filter(key => Object.hasOwn(patch, key));
  if (!keys.length || !profile.user_id) throw new Error('Invalid profile update');
  const values = keys.map(key => {
    const value = patch[key];
    if (value == null) return null;
    return key === 'insights' || key === 'preferences' ? JSON.stringify(value) : String(value);
  });
  const sql = 'UPDATE profiles SET ' + keys.map(key => key+'=?').join(',') +
    ', updated_at=? WHERE id=? AND user_id=? RETURNING id,email,insights,preferences';
  const row = await db.prepare(sql).bind(...values, new Date().toISOString(), profile.id, profile.user_id)
    .first<Pick<Row, 'id'|'email'|'insights'|'preferences'>>();
  if (!row) throw new Error('Profile update failed');
  return { ...row, preferences: JSON.parse(row.preferences), insights: row.insights ? JSON.parse(row.insights) : null };
}

export async function d1Usage(db: ResumeDatabase, profileId: string, feature: string, start: string|null, end: string|null) {
  const row = await db.prepare('SELECT COUNT(*) AS used FROM premium_usage_events WHERE profile_id=? AND feature_key=? AND (? IS NULL OR created_at>=?) AND (? IS NULL OR created_at<?)')
    .bind(profileId,feature,start,start,end,end).first<{used:number}>();
  if (!row) throw new Error('Could not read usage');
  return row.used;
}
