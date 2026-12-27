# Hyred Cloudflare authentication

The Worker uses D1 for accounts, sessions, OAuth state and email challenges. Apply
`cloudflare/migrations/0003_email_verification.sql` before deploying this version.
Keep the previous Worker version available for rollback.

## Email and password signup

Signup sends a six-digit code through Resend. The code expires after ten minutes,
has five attempts and is stored as a keyed hash. A password is hashed before it
is stored. No session is created until the code is verified. Resends are rate
limited. Existing password accounts can continue to sign in.

Verify the sending domain in Resend and configure these Worker secrets:

```text
RESEND_API_KEY
AUTH_FROM_EMAIL
AUTH_CODE_SECRET
```

Use a sending-only Resend API key, a sender on the verified domain such as
`Hyred <login@auth.hyred.in>`, and a random secret of at least 32 characters for
`AUTH_CODE_SECRET`. Add the DNS records supplied by Resend without replacing
existing mail records. Use `npx wrangler secret put NAME` to enter each value
securely. Do not commit credentials. If delivery is unconfigured, new email
signup returns a temporary-unavailability message.

## Google sign-in

Create a separate Google OAuth Web application client for Hyred. Register
`https://www.hyred.in/auth/google/callback` and
`https://hyred.in/auth/google/callback` as exact redirect URIs. Configure
the Google consent screen for the intended audience and publish it when ready.
Set the Worker secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. The login
page shows the Google button when both are configured. Google verifies the
email, and a browser-bound, single-use state protects the callback. New Google
users must start from Sign up and accept the legal terms. Existing password
accounts are not automatically linked to Google identities.

## Deployment and verification

1. Run `npx wrangler d1 migrations apply DB --remote` and configure secrets.
2. Run `npm run cf:build`, then deploy the Worker with `npx wrangler deploy`.
3. On the live domain, create a new account using a real mailbox you control.
   Check delivery, enter the code, complete onboarding, sign out and sign in.
4. Test an incorrect code, expiration and resend. Check Google consent and
   return to the app with a Google account you control.
5. Verify the resulting profile and resume generation with the real service.

These live checks require configured providers and access to the test mailbox.
Local tests with a simulated mail provider do not establish actual delivery.
