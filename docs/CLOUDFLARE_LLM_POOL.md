# Cloudflare AI key routing

Hyred rotates enabled free-tier chat keys and keeps OpenAI as the paid last resort. The Cloudflare
path stores managed keys encrypted with AES-GCM in D1. Set the Worker secret
`HYRED_LLM_KEY_SECRET` to a unique random value of at least 32 characters
before adding keys. Keep a secure backup of this value. Changing it without
re-encrypting stored keys makes those keys unreadable.

Apply D1 migration 0003 before deploying. The admin API keys panel accepts
OpenRouter and OpenAI keys. New keys are disabled. Enabling a key sends a small
synthetic generation request to verify visible output. This may use provider
credit. Keys are never returned by the API. Configure `ADMIN_EMAIL` with the
owner's email if no owner profile has the admin flag.

The router reserves eligible keys in D1, rotates by last use, respects daily
token budgets, and backs off on rate limits and authentication failures.
Retries are bounded by a request deadline. Embeddings use the same pool and
the 1536-dimensional text-embedding-3-small model. Existing Worker environment
keys are used for a provider only when it has no managed keys. Disabling all
managed keys therefore disables that provider's environment fallback too.

The admin page imports FreeLLMAPI JSON exports. Each distinct platform/key pair
is encrypted. Supported routes are tested with a synthetic prompt before they
are enabled. Unsupported entries remain encrypted for review. The export has no
base URLs. Routes use the fixed allowlist in `lib/llm-provider-registry.ts` and
never automatically use custom endpoints. Free tiers and billing settings can
change. Imported OpenRouter free chat keys are excluded from paid embeddings.

## Acceptance and evidence

- An enabled key receives real requests and usage appears in the admin activity
  panel without exposing its value.
- Multiple keys rotate, disabled or exhausted keys are skipped, and a failed
  primary can fall back to the configured OpenAI key within the deadline.
- An authenticated ATS scan renders its evidence-based report and a real
  resume edit produces a readable result. Check the text against the input.
- A public structural scan remains available without an AI key.
- SQLite tests exercise selection and budget rules locally. They cannot prove
  provider credentials, output quality, or production delivery.

## Published competitor allowances

Observed December 2026. Limits can change and may depend on the product.

- [Jobscan](https://www.jobscan.co/video-jobscan-premium) publishes five resume
  scans per month for free accounts.
- [Teal](https://help.tealhq.com/en/articles/9530153-teal-vs-teal) gives basic
  resume analysis and the top five job-description keywords. Its comparison
  page does not state a monthly scan count.
- [Rezi](https://www.rezi.ai/tools/resume-checker) describes up to 23 checks
  in the free score. These are checks in one score, not 23 scans.
- [Enhancv](https://enhancv.com/resources/resume-checker/) advertises 27 checks.
  The public checker page does not publish a scan count.

Hyred's public structural checker has no explicit scan quota in its route.
Resume Studio edits have three lifetime free credits for normal free accounts.
Authenticated semantic scans use AI and are subject to request limits. These
are separate from edit credits. No allowance was changed by this review.
