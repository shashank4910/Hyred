-- Preserve existing version rows. A snapshot includes the source and approved edits.
ALTER TABLE resume_versions ADD COLUMN source_text TEXT;
ALTER TABLE resume_versions ADD COLUMN cover_letter TEXT;
