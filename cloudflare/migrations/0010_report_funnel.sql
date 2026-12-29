-- Daily aggregate counters. No profile, file or resume text is stored.
CREATE TABLE IF NOT EXISTS report_events (
  day TEXT NOT NULL, event TEXT NOT NULL, total INTEGER NOT NULL,
  PRIMARY KEY(day,event)
);
-- A salted digest authorizes a single rewrite of a specific scanned sentence.
CREATE TABLE IF NOT EXISTS report_preview (
  digest TEXT PRIMARY KEY NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS preview_expiry ON report_preview(expires);
