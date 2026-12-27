# Cloudflare-only authentication setup

Hyred authentication runs on the Cloudflare Worker and D1. There is no external
authentication database in this flow.

## Runtime pieces

- Cloudflare Worker: `hyred-resume`
- D1 database: `hyred-resume`
- R2 bucket: `hyred-resumes`
- Password users: `auth_users` in D1
- Login sessions: `auth_sessions` in D1, stored in the `hyred_session` cookie
- Google login state: `auth_oauth_states` in D1

The D1 migration is `cloudflare/migrations/0002_auth.sql`.

## Gmail login

Create a Google OAuth **Web application** client and register this exact callback
for the live Worker:

`https://www.hyred.in/auth/google/callback`

Until the branded domain's DNS cutover is complete, the temporary callback is:

`https://hyred-resume.seedhibaat.workers.dev/auth/google/callback`

Set these as Cloudflare Worker secrets:

```text
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
```

Then set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` for the Cloudflare build and
deploy again. The callback accepts only a verified Google email, creates or
updates the D1 user and profile, and issues the Cloudflare session cookie.

## Branded domain cutover

Cloudflare has the `hyred.in` zone and both `hyred.in` and `www.hyred.in` are
attached to the `hyred-resume` Worker. At the moment the public nameservers are
still Vercel's:

```text
ns1.vercel-dns.com
ns2.vercel-dns.com
```

Change the nameservers at the domain registrar to the two nameservers shown in
the Cloudflare zone. Public DNS must show those nameservers before the branded
URL can be verified.

## Verification checklist

1. `https://www.hyred.in/login` renders the Hyred login page.
2. `GET /api/auth/signup` and `POST /api/auth/signin` use D1, not an external
   auth provider.
3. The Google button redirects to `accounts.google.com` and returns through the
   Worker callback.
4. A successful Google login lands on `/` or `/onboarding` with a D1 session.
5. Worker runtime secrets contain no old external-auth credentials.
