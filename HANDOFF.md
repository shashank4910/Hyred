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
* PR #389 merged. GitHub Actions built and packaged the Worker with OpenNext 1.21.2 and Wrangler 4.177.0. D1 migrated locally and all 13 HTTP checks passed under workerd. The local SQLite tests and the same checks against Next also passed. Live checks are separate.
* Keep Supabase Auth and the service role for existing AI key management, admin and extension functionality. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY at build and runtime, plus SUPABASE_SERVICE_ROLE_KEY, OPENROUTER_API_KEY and OPENAI_API_KEY as runtime secrets. Allow the Worker auth callback in Supabase. Do not publish environment files.
* .github/workflows/cloudflare-release.yml handles the first copy and readback, deployment and live smoke tests. Set CLOUDFLARE_API_TOKEN in repository secrets. The importer supports both pre-0028 matches and inline descriptions. It stops on conflicting IDs or bytes and does not delete data. It copies profile originals and the four D1 tables, excluding job caches and embeddings. Keep the original deployment available. Pause writes and reconcile changes since the copy before switching DNS.
* After verification run npm run cf:deploy and node tests/cloudflare/smoke.mjs https://<worker-host>. Exercise signed-in upload/download, ATS fixes, usage, and cover letters before switching DNS. Do not apply 0029 while legacy routes still depend on job data.

---

## 4. Operational Rules for the Next Agent
* **TypeScript Integrity**: Always run `npm run typecheck` before finishing.
* **Keep Handlers Pure**: Do not reintroduce any job scraper or multi-source job fetcher.
* **Update This File**: If you complete a step or change direction, edit `HANDOFF.md` before ending your turn.

## 5. Latest Continuation Checkpoint (December 27, 2026)

* `npm run typecheck` passed.
* `node tests/cloudflare/d1-resumes.mjs` passed: the D1 schema replays cleanly, profile rows are user-isolated, JSON fields round-trip, quota windows work, and duplicate/orphan rows are rejected.
* `npm run cf:build` passed with OpenNext `1.21.2` and produced `.open-next/worker.js`.
* `npx wrangler deploy --dry-run` passed and confirmed bindings for D1 `hyred-resume`, R2 `hyred-resumes`, and Workers Assets. OpenNext emitted only duplicate-case bundling warnings.
* Cloudflare OAuth is authenticated for account `cc44de269b4c7292c4918a6bca434a81`, but Worker `hyred-resume` does not exist yet. A deployment was started and stopped before completion because the local ignored environment did not contain the AI provider secrets.
* Release blocker: the local environment and GitHub repository secrets contain `OPENAI_API_KEY`, but no `OPENROUTER_API_KEY`. The deployment must be run with the intended runtime secrets (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`, and `OPENAI_API_KEY`) before live smoke tests can be meaningful.
* Environment limitation: this workspace exposes `.git` read-only, so a continuation branch could not be created and no commit or push was made in this session. The migration files remain in the owner’s existing working tree.

## 6. Latest Continuation Checkpoint (December 27, 2026 — Cloudflare auth cutover)

* The paused Supabase project `jobradar` could not be resumed on the Free plan because its database was 2.0 GB. The owner chose the existing second Free project `tutor` and confirmed that old users do not need to be migrated.
* `tutor` was resumed successfully. Its project URL is `https://dpmlsbpfgiobxlicdfdg.supabase.co`.
* The Cloudflare Worker `hyred-resume` was deployed successfully at `https://hyred-resume.seedhibaat.workers.dev` (version `736a6493-b823-4b89-9340-7f2aa22f6e62`). D1 `0001_resume.sql` was applied remotely.
* Worker secrets `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` now point to `tutor`. Do not print or commit secret values.
* Live browser verification on the Worker showed the rendered email sign-in form, sign-up form with legal consent, and the expected `Invalid login credentials` response from the new Supabase project. A real successful account creation was not performed because no test email was authorized.
* The new Supabase project has Google OAuth disabled. `LoginForm.tsx` now gates the Google button behind `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED`; the Cloudflare build sets it to false so users are not sent to a broken provider. Re-enable only after configuring Google OAuth in `tutor`.
* `www.hyred.in` still resolves to Vercel DNS (`ns1.vercel-dns.com` / `ns2.vercel-dns.com`). The Worker is live on its `workers.dev` URL; moving the branded domain requires a separate DNS/nameserver change.

## 7. Cloudflare-only auth and branded-domain checkpoint (December 27, 2026)

* Supabase is no longer used by the new login path. D1 migration `0002_auth.sql` adds `auth_users`, `auth_sessions`, and `auth_oauth_states`; the Worker owns password login, sessions, and Google OAuth callbacks.
* Worker version `6e008624-72df-4fed-ba91-a0dd66d7fbd3` is live at `https://hyred-resume.seedhibaat.workers.dev`. The Cloudflare production build and typecheck passed.
* The `hyred.in` zone was added to Cloudflare account `cc44de269b4c7292c4918a6bca434a81`, and both `hyred.in` and `www.hyred.in` are attached to Worker `hyred-resume`.
* Cloudflare assigned nameservers `cosmin.ns.cloudflare.com` and `tori.ns.cloudflare.com`. The domain still publicly reports Vercel nameservers, so the branded URL is not live until the registrar nameservers are changed.
* Old Supabase runtime secrets `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` were deleted from the Worker. Google OAuth secrets still need to be created and stored after the branded callback URL is active.
