# Security Policy & Operations

This document describes the defensive security controls, backup and restore steps, secret rotation
runbook, and optional Cloudflare deployment options for the Parking Management System.

## Built-in Application Controls

- **Authentication & Sessions:** Passwords are hashed with `bcryptjs` (cost 12, with automatic
  upgrade of older hashes on login). Sessions are stored in HMAC-SHA256 signed, `HttpOnly`,
  `SameSite=Lax`, `Secure` (in production) cookies with a 24-hour lifetime and server-side
  `token_version` revocation on logout or account deletion.
- **Authorization & Ownership:** `middleware.js` enforces login and role boundaries on pages and
  APIs, and every API route re-checks the session and role against PostgreSQL (`needUser`,
  `needCustomer`, `needAdmin`). Booking, payment, cancellation, and account deletion routes check
  record ownership.
- **Injection & CSRF Defences:** All SQL queries use parameterised `$1` placeholders. Inputs are
  validated with `zod`. State-changing API routes require `Content-Type: application/json` (max
  20 KB) and same-origin `Origin` / `Sec-Fetch-Site` headers.
- **Rate Limiting & Audit Logging:** Database-backed rate limits protect login, registration,
  booking, payment, cancellation, QR verification, exit codes, and account deletion. Security events
  are recorded in `audit_log`.
- **Self-Service Account Deletion:** Logged-in customers can permanently delete/anonymise their
  account at `/account` (`POST /api/account/delete`). Deletion requires current password
  verification and typing `DELETE`, blocks deletion while a vehicle is actively parked inside a lot,
  cancels upcoming bookings, anonymises personal data while preserving aggregate parking records,
  revokes all active sessions, and records an audit entry.
- **Security Headers:** `next.config.mjs` sets CSP, HSTS, `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, and CORP,
  and disables `X-Powered-By` and production browser source maps.
- **Automated Checks:** GitHub Actions (`.github/workflows/security-checks.yml`) runs gitleaks
  secret scanning, `npm audit --omit=dev --audit-level=high`, production build verification, PR
  dependency review, and CodeQL static analysis. Dependabot (`.github/dependabot.yml`) monitors
  npm and GitHub Actions updates weekly/monthly.

---

## Backup & Restore Procedure

1. **Neon Point-in-Time Restore (PITR):**
   - Check the active Neon plan's history retention window in the Neon Console (Project → Settings →
     Storage / History retention) and record it in your private operations notes.
2. **Scheduled Logical Backups (`pg_dump`):**
   - Run a periodic `pg_dump` from a trusted machine and store the encrypted archive privately
     (never inside this git repository; `*.dump`, `*.sql.gz`, and `backups/` are gitignored):
     ```bash
     pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges -f "backups/parking-$(date +%Y%m%d).dump"
     ```
3. **Restore Verification (Test Periodically):**
   - Create a temporary Neon branch or local Postgres database and restore the latest dump:
     ```bash
     pg_restore --clean --if-exists --no-owner --no-privileges -d "$TEST_DATABASE_URL" backups/parking-YYYYMMDD.dump
     ```
   - Verify row counts on `users`, `parking_locations`, `slots`, `bookings`, and `audit_log`,
     then delete the temporary test database/branch.

---

## Secret Rotation Runbook

Rotate secrets immediately if exposure is suspected, and periodically as routine hygiene.

### 1. Rotating `SESSION_SECRET`
1. Generate a new value (at least 32 random bytes):
   ```bash
   openssl rand -base64 48
   ```
2. Update `SESSION_SECRET` in Vercel → Project Settings → Environment Variables (Production, and
   Preview if used).
3. Trigger a fresh production deployment so serverless instances pick up the new value.
4. **Expected impact:** All logged-in users are signed out immediately, existing QR passes are
   invalidated, and active bookings receive new exit codes.

### 2. Rotating `DATABASE_URL` (Neon Password / Role)
1. In the Neon Console, rotate the database role password (or create a new least-privilege role
   using `sql/least_privilege_user.sql`).
2. Update `DATABASE_URL` in Vercel → Project Settings → Environment Variables (keep
   `?sslmode=require`).
3. Redeploy and verify `/api/me` and login work normally.
4. Revoke or remove the old credential once the new deployment is serving traffic.

### 3. Rotating Turnstile Keys (if enabled)
1. Rotate the secret key in the Cloudflare Turnstile dashboard.
2. Update `TURNSTILE_SECRET_KEY` (and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` if the widget was
   recreated) in Vercel Environment Variables and redeploy.

---

## Optional: Cloudflare Turnstile (Works on `vercel.app`)

Turnstile bot protection is built into `/login` and `/register` and is **disabled by default**
until configured:

1. Create a Turnstile widget in the Cloudflare dashboard and add your deployment hostname (for
   example `smart-parking-system-black.vercel.app` or your custom domain).
2. Add both environment variables in Vercel → Project Settings → Environment Variables:
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
   - `TURNSTILE_SECRET_KEY`
3. Redeploy. The build automatically permits `https://challenges.cloudflare.com` in the CSP only
   when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, and `/api/login` + `/api/register` verify tokens
   server-side against Cloudflare's `siteverify` endpoint.

---

## Optional: Cloudflare Proxy, WAF, DDoS & Bot Fight Mode (Requires a Custom Domain)

Cloudflare's network proxy (WAF, DDoS protection, rate-limiting rules, Bot Fight Mode) **cannot**
be placed in front of a `*.vercel.app` subdomain because that domain is owned by Vercel. To use
these features while keeping Vercel hosting:

1. Attach a custom domain you control to your Vercel project and manage its DNS on Cloudflare.
2. Set Cloudflare SSL/TLS encryption mode to **Full (strict)** (never *Flexible*, which causes an
   `ERR_TOO_MANY_REDIRECTS` loop with Vercel).
3. Enable the **Proxied (Orange Cloud)** DNS record pointing to Vercel, then configure Cloudflare
   WAF, Bot Fight Mode, and rate-limiting rules in the Cloudflare dashboard.
4. **Vercel caveats to keep in mind:**
   - Vercel does not recommend placing a reverse proxy in front of Vercel deployments because it
     adds latency and reduces traffic visibility for Vercel's own firewall/security controls.
   - A proxied (Orange Cloud) record can block Vercel domain verification or TLS certificate
     renewal. If Vercel cannot issue or renew a certificate, temporarily switch the DNS record to
     **DNS only (Grey Cloud)** until renewal completes, then re-enable proxy.

---

## Reporting a Vulnerability

If you discover a security issue, please report it privately to the repository owner rather than
opening a public issue with exploit details.
