-- 0028: Decouple resume_versions from matches (prerequisite for dropping jobs/matches in 0029).
-- Other job-specific tables also reference matches; 0029 removes them.
-- job_description is stored inline so tailored resumes remain usable after the job engine is gone.

alter table resume_versions add column if not exists job_description text;

-- Backfill once (matches still exists at this migration point)
update resume_versions rv
set job_description = j.description
from matches m
join jobs j on j.id = m.job_id
where m.id = rv.match_id
  and rv.job_description is null;

-- Relax: match_id becomes optional, FK dropped (rows keep their match_id value for history)
alter table resume_versions
  alter column match_id drop not null,
  drop constraint if exists resume_versions_match_id_fkey;
