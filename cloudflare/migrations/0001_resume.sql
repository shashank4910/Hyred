CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY NOT NULL, user_id TEXT UNIQUE, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT, resume_text TEXT, resume_original_path TEXT, resume_original_filename TEXT,
  resume_original_mime TEXT, preferences TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(preferences)),
  insights TEXT CHECK(insights IS NULL OR json_valid(insights)),
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK(is_admin IN (0,1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS resume_versions (
  id TEXT PRIMARY KEY NOT NULL, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  match_id TEXT, job_description TEXT, label TEXT, resume_text TEXT NOT NULL, ats_match_score INTEGER,
  selected_keywords TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(selected_keywords)), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_by_profile ON resume_versions(profile_id,created_at DESC);
CREATE TABLE IF NOT EXISTS premium_subscriptions (
  id TEXT PRIMARY KEY NOT NULL, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  plan TEXT NOT NULL CHECK(plan IN ('free','premium_monthly','premium_sprint')),
  status TEXT NOT NULL CHECK(status IN ('active','cancelled','expired')),
  cycle_start TEXT, cycle_end TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_plan ON premium_subscriptions(profile_id) WHERE status='active';
CREATE TABLE IF NOT EXISTS premium_usage_events (
  id TEXT PRIMARY KEY NOT NULL, profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL, event_key TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(profile_id,feature_key,event_key)
);
CREATE INDEX IF NOT EXISTS usage_by_cycle ON premium_usage_events(profile_id,feature_key,created_at);
