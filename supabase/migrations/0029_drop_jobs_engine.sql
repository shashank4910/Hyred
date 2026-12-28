-- 0029: Remove the job-search engine and its job-specific caches.
--
-- Prerequisite: apply 0028_resume_no_jobs.sql first. That migration copies
-- the job description into resume_versions and removes its FK to matches.
--
-- This is a destructive PostgreSQL migration: it permanently deletes job,
-- match, ingest, alert, scoring, and job-analysis data. It is intended for
-- the existing Supabase/Postgres database. Cloudflare D1 needs a separate
-- schema migration and is not compatible with this SQL as written.

-- Remove PostgreSQL functions that query the tables being dropped.
drop function if exists dashboard_status_counts(uuid, integer, timestamptz, text, boolean, text, text);
drop function if exists match_city_labels(uuid, integer, timestamptz, text, boolean, text, text);

-- candidate_jobs depends on the pgvector extension type. Resolve the
-- signature dynamically so this migration also works where 0024 was skipped.
do $$
begin
  if to_regprocedure('candidate_jobs(vector,integer)') is not null then
    execute 'drop function candidate_jobs(vector, integer)';
  end if;
end;
$$;

-- Remove dependent tables before their referenced tables.
drop table if exists dream_company_alerts;
drop table if exists job_scores;
drop table if exists match_verdicts;
drop table if exists interview_prep_packs;
drop table if exists studio_analysis;
drop table if exists jd_requirements;

-- resume_versions is intentionally retained; 0028 removes its FK first.
drop table if exists dream_companies;
drop table if exists matches;
drop table if exists jobs;
drop table if exists ingest_runs;
