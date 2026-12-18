# Smart Parking System

A web app to find, book and pay for parking slots in Belagavi. Each lot has five floors and separate bike and car bays. Gate entry and exit use a QR pass and a private 6-digit exit code that comes with every booking.
Built with **Next.js 14 (App Router)** and **PostgreSQL**.

## Features
- **Two roles.** Customers find, book and pay for parking. The admin only manages the system (dashboard, locations, slots, scan, reports): admins never see the booking pages, and the booking APIs answer `403` for them.
- **Login required everywhere.** Guests only see the login and register pages, and every API returns `401` without a session. This is enforced in `middleware.js`, with a signed, expiring session cookie and bcrypt passwords.
- **Floors and slot labels.** Every lot has floors **LG, G, F1, F2, F3**. Bays are **B** (bike) or **C** (car), so a slot reads like `F1-C04` or `LG-B02`. Floor, type and number are stored in separate columns, and the label is a generated column.
- **Find parking:** a map of lots, bike and car cards, floor tabs, a per-floor availability table, a visual bay picker, and booking for a time range (double booking is blocked).
- **My bookings:** a live countdown ring, mock payment that unlocks the QR pass, ticket details and history.
- **Admin dashboard:** occupancy by floor, recent bookings and revenue.
- **Admin tools:** scan the QR for entry, scan it again at exit and type the customer's exit code, add, bulk-add, edit or deactivate slots, and add new lots on a map (each new lot gets slots on all five floors automatically).
- **Admin reports:** pick a date range and download a **PDF** or **CSV**. Reports cover the summary, occupancy by floor and type, revenue by location, bookings and users. The PDF is generated server-side with jsPDF and an embedded Noto Sans font, so `₹` renders correctly.
- **Design:** yellow and black, with the Lexend font, a light/dark toggle, no default browser scrollbars (thin themed ones on inner panels), a desktop sidebar beside a full map, and a mobile bottom sheet with a tab bar.

## Deploy on Vercel
1. Import this GitHub repo into Vercel. The framework is detected as Next.js.
2. Connect a Postgres database and make sure `DATABASE_URL` (or `POSTGRES_URL`) is set.
3. Add `SESSION_SECRET` with a long random string (at least 32 characters, e.g. `openssl rand -base64 48`). The app refuses to log anyone in without it. Changing it logs everyone out and makes all QR passes invalid.
4. Deploy.

### Database setup and upgrades (automatic)
On the first request, the app checks `app_meta.schema_version`. If the database isn't at version 2, it does the following in one transaction, holding a Postgres advisory lock so concurrent cold starts can't clash:
1. Creates any missing tables (`sql/schema.sql`).
2. Upgrades an older single-floor database (`sql/migrate_v2_floors.sql`):
   - copies the old `slots` and `bookings` into `slots_v1_backup` and `bookings_v1_backup`;
   - moves the existing slots to floor **G** as B/C bays, keeping every booking;
   - copies the same layout to LG, F1, F2 and F3.
3. Adds the base demo data (`sql/seed.sql`), but only when there are no users yet.
4. Adds the v3 demo customers and bookings once (`sql/seed_demo_v3.sql`).
5. Adds the performance indexes (`sql/perf_indexes.sql`) and the security tables and columns (`sql/security_v1.sql`).

The migration is idempotent and safe to run more than once.

### Manual migration (optional)
If you prefer to migrate by hand before deploying:
```bash
pg_dump "$DATABASE_URL" -t slots -t bookings > backup_before_v2.sql   # backup
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/schema.sql -f sql/migrate_v2_floors.sql -f sql/seed_demo_v3.sql
```
After editing any file in `sql/`, run `node scripts/build-setup-sql.mjs` to regenerate `lib/setup-sql.js`, which embeds the SQL for serverless use.

### Demo data and accounts
A new database gets one admin account (`admin@parking.com`), 15 customer accounts and about 110 bookings: history over the last ~45 days (completed and cancelled), a few active right now with the entry scanned, and paid and unpaid bookings for the next few days, across every lot, floor and B/C type. Existing databases get the same data once (`sql/seed_demo_v3.sql`, guarded by `app_meta.demo_seed_version`), without duplicating or deleting anything. The passwords are not published; they are kept in the project's private notes. To change the demo data, edit and run `node scripts/gen-demo-seed.mjs`, then `node scripts/build-setup-sql.mjs`.

## Run locally
```bash
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/smart_parking
export SESSION_SECRET="$(openssl rand -base64 48)"
npm run dev
```

## Security
- **Logins:** 5 wrong passwords for one email (or 50 from one IP) in 15 minutes returns 429 for a while. The same message and roughly the same response time whether the email exists or not; registering an existing email answers the same as a new one.
- **Passwords:** at least 8 characters with a letter and a number, stored as bcrypt hashes with cost 12. Older, cheaper hashes are upgraded automatically the next time that user logs in.
- **Sessions:** HMAC-signed HttpOnly, SameSite=Lax, Secure cookie, valid 24 hours. Every API re-checks the user in the database, so logout (which bumps `users.token_version`) kills the session everywhere and role changes apply at once.
- **CSRF / CORS:** APIs only accept JSON (`415` otherwise, bodies over 20 KB get `413`), and the middleware blocks write requests whose `Origin` is another site. No CORS headers are sent, so other sites can't read API responses. Unsupported methods get `405`.
- **Admin area:** admin pages and APIs answer `404` to anyone who isn't an admin, exactly like a page that doesn't exist. The admin pages live in their own route group (`app/(admin)`), so the admin menu and page code are never downloaded by customers.
- **Rate limits** (per user, IP or admin, stored in the database): login, register, booking, payment, cancel, QR scan, exit code and admin changes.
- **QR passes** are `SP1.<booking>.<expiry>.<HMAC>`: they can't be guessed, edited or pointed at another booking, and they expire a day after the booking ends. Entry works once.
- **Exit code:** every booking gets a random 6-digit exit code (Node `crypto.randomInt`) when it is created. It is stored encrypted (AES-256-GCM, key derived from `SESSION_SECRET`) in `bookings.exit_code_enc` and is shown only to the customer, on their paid ticket. Admin APIs, the scan page and reports never include it. At exit the admin scans the QR and types the code the customer reads out; it is compared in constant time. 5 wrong codes lock that booking's exit for 15 minutes (scanning the QR again does not reset the count), and every wrong try, lock and exit is in the activity log. Bookings made before this change get a code automatically on the next deploy.
- **Input validation** with zod (names, emails, phone, vehicle numbers, location names and addresses: no HTML). The price is always calculated on the server; bookings are limited to 24 hours and 30 days ahead.
- **Headers:** Content-Security-Policy, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, Cross-Origin-Opener/Resource-Policy (set in `next.config.mjs`). No `X-Powered-By`, no browser source maps.
- **Secrets:** only `DATABASE_URL` and `SESSION_SECRET`, both server-only (see `.env.example`). In production the app fails closed if `SESSION_SECRET` is missing or shorter than 32 characters. The database connection uses TLS with certificate checking.
- **Privacy:** the report preview masks emails and phone numbers; full details are only in the CSV/PDF downloads, which are logged. CSV cells starting with `=`, `+`, `-` or `@` are neutralised (no Excel formula injection).
- **Account deletion** (`/account`, `POST /api/account/delete`): logged-in customers can permanently delete/anonymise their account after confirming their password and typing `DELETE`. Active parked vehicles block deletion; upcoming bookings are cancelled, personal data is removed while aggregate booking records stay intact, all sessions are revoked, and the event is logged.
- **Optional Cloudflare Turnstile:** set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` to enable server-verified bot checks on login and registration (disabled by default when unset).
- **Activity log** (Admin → Activity log, table `audit_log`): logins, failed and blocked logins, account deletions, admin changes, QR scans and report exports.
- **Operations & CI:** backup/restore steps, secret rotation runbook, least-privilege Postgres SQL (`sql/least_privilege_user.sql`), and optional Cloudflare proxy guidance are in `SECURITY.md`. Automated secret scanning, `npm audit`, build checks, and CodeQL run via `.github/workflows/security-checks.yml`.

## Project structure
- `middleware.js`: the login wall for pages and APIs.
- `app/(auth)/`: the login and register pages.
- `app/(app)/`: the customer pages (find parking, my bookings, account).
- `app/(admin)/`: the admin pages (dashboard, locations, slots, scan, reports, activity log).
- `app/api/*`: JSON routes. `app/api/admin/report` serves `?format=json|csv|pdf`.
- `components/`: the app shell, theme toggle, icons, map and booking UI, and the scanner.
- `lib/`: the database pool, auto setup, session, security helpers (`security.js`: rate limits, audit log, input rules, signed QR passes), floor helpers, and report builders (CSV and PDF).
- `sql/`: the schema, the v2 migration, the seed and the reset scripts.
- `public/assets/`: fonts and images.

## Credits and licences
- UI based on the **"Parking App Design UI"** kit by **[@muhamamd](https://www.figma.com/@muhamamd)** on Figma Community, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The design was adapted and modified for this project.
- [Lexend](https://fonts.google.com/specimen/Lexend) and [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) fonts, under the SIL Open Font License 1.1 (see `public/assets/fonts/OFL.txt` and `lib/fonts/OFL-NotoSans.txt`).
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, rendered with [Leaflet](https://leafletjs.com/).
- PDF reports use [jsPDF](https://github.com/parallax/jsPDF) and [jspdf-autotable](https://github.com/simonbengtsson/jsPDF-AutoTable).
