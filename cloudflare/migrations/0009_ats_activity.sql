-- Anonymous leases only. Never record the resume, IP or profile with a scan.
CREATE TABLE IF NOT EXISTS ats_in_progress (
  id TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ats_expiry ON ats_in_progress(expires_at);

CREATE TABLE IF NOT EXISTS ats_daily (
  day TEXT PRIMARY KEY NOT NULL,
  completed INTEGER NOT NULL
);
