# HANDOFF.md — Hyred Pivot to Resume-First SaaS & Cloudflare Migration

**Target Audience**: Next AI agent taking over this workspace.
**Core Directive**: Read this document first, execute the remaining tasks, and **update this file** at the end of your turn if state changes.

---

## 1. Executive Summary & Context
* **Project**: **Hyred** (formerly JobRadar / hyred.in).
* **Pivot**: Deprecating the job-search engine, automated cron ingest, and match dashboards. Pivoting to a **pure resume-first product** ("fix, don't just score — honest pricing").
* **Target Stack**: Cloudflare (Workers, D1 SQLite/Postgres compatibility, R2 storage, Pages) + GitHub (source control).
* **Non-Negotiables**: Must **keep** Cover Letter Generator, ATS Checker, and ATS Fix Studio.

---

## 2. Completed State (What is Done)
1. **Codebase Cleaned / Archived**:
   - Job ingest pipeline (`lib/ingest.ts`, `lib/sources/*`) moved to `archive/`.
   - Match/job/explore/dream-company API routes deleted or archived.
   - Job UI pages (`app/(app)/jobs`, `dream-alerts`, `top-mnc`) removed/archived.
2. **Core Resume Loop Retained**:
   - Resume upload/parse (`lib/resume-upload.ts`, `app/api/profile/`).
   - ATS checking & evidence engine (`lib/ats-evidence-engine.ts`, `app/api/ats-checker/`).
   - ATS Fix Studio (`app/api/ats-fix/`).
   - Cover letter generation (`app/api/coverletter/`).
   - Quota/pricing infrastructure (`lib/premium.ts` with 3 free builds).
3. **TypeScript Build**:
   - `npm run typecheck` passes cleanly with `tsconfig.json` excluding `archive/`.
4. **Database Migration Prerequisite Created**:
   - `supabase/migrations/0028_resume_no_jobs.sql` created to decouple `resume_versions` from `matches(id)`.

---

## 3. Remaining Roadmap (Ordered Backlog)

### Step 1: Database Migration & Clean-up (Prerequisite)
* `0028_resume_no_jobs.sql` exists locally but has **not** been applied. Apply it to the existing Supabase/PostgreSQL database before removing `matches`.
* `0029_drop_jobs_engine.sql` is drafted locally. It removes the job tables, job-specific dependent caches/ledgers, alerts, and RPC functions in dependency order. This permanently deletes that data and has **not** been applied.
* These SQL files target Supabase/PostgreSQL. They are not Cloudflare D1 migrations; D1 needs a separately designed schema migration.
* 0028 was corrected to copy the description from `jobs.description` via `matches.job_id`. Neither migration has been verified against the live database; check its actual schema and backups before execution.

### Step 2: Stripe Billing Integration
* **File**: `app/api/premium/checkout/route.ts` (create) — handles Stripe session creation.
* **File**: `app/api/stripe/webhook/route.ts` (create) — handles subscription events and writes to `premium_subscriptions`.
* **File**: `lib/premium.ts` — verify billing cycle matching.
* **Config**: Add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` to `.env.example` and wrangler secrets.

### Step 3: Cloudflare Workers, D1 and R2

* Next.js runs with OpenNext on Workers and serves its static assets from the same deployment. Local npm run build and typecheck pass. scripts/build-next.cjs enables threads and serializes the export config only in restricted Windows builds. HYRED_BUILD_THREADS=1 opts in elsewhere.
* Created hyred-resume in D1 and applied cloudflare/migrations/0001_resume.sql via the console. Verified four tables and three named indexes. No production rows have been copied. The schema is replayable so npm run cf:migrate can register it with Wrangler.
* Created the Standard R2 bucket hyred-resumes. Verified in Cloudflare that its public development URL is disabled and no custom domain is assigned. No files transferred yet.
* Run npm ci, npm run cf:install and npm run cf:build in a network-enabled environment. This managed shell is offline and cannot spawn workerd. The local SQLite tests and 13 HTTP checks against Next passed. The Workers build and remote smoke checks are separate.
* Keep Supabase Auth and the service role for existing AI key management, admin and extension functionality. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY at build and runtime, plus SUPABASE_SERVICE_ROLE_KEY, OPENROUTER_API_KEY and OPENAI_API_KEY as runtime secrets. Allow the Worker auth callback in Supabase. Do not publish environment files.
* Before first user sign-in on the Worker, confirm 0028 on the intended Supabase project and pause source writes. Run node --env-file=.env.local scripts/copy-resumes.mjs --apply --r2 with CLOUDFLARE_API_TOKEN in the environment. Repeat without --apply for verification. The script stops on conflicting IDs or bytes and does not delete data. It copies active profile originals and the four D1 tables, excluding job caches and embeddings. Roll back by retaining the original deployment and database. Reconcile later edits before switching back.
* After verification run npm run cf:deploy and node tests/cloudflare/smoke.mjs https://<worker-host>. Exercise signed-in upload/download, ATS fixes, usage, and cover letters before switching DNS. Do not apply 0029 while legacy routes still depend on job data.

---

## 4. Operational Rules for the Next Agent
* **TypeScript Integrity**: Always run `npm run typecheck` before finishing.
* **Keep Handlers Pure**: Do not reintroduce any job scraper or multi-source job fetcher.
* **Update This File**: If you complete a step or change direction, edit `HANDOFF.md` before ending your turn.
