# RepairDesk

Multi-tenant SaaS for phone repair shops. Phases 1-3 (API) and the first part of the web app are implemented.

## Run
```
npm install
npm run db:up        # Postgres 17 + Redis (Docker)
cp .env.example apps/api/.env   # then set JWT_ACCESS_SECRET
npm run build:shared
npm run db:migrate
npm run dev:api      # http://localhost:3001/api/v1/health
cp apps/web/.env.example apps/web/.env.local
npm run dev -w @repairdesk/web   # http://localhost:3000 (fr / ar / en)
npm test             # integration tests (uses the repairdesk_test database)
```

## Run everything in Docker (production-like)
```
cp .env.docker.example .env      # fill in the secrets (see comments inside)
docker compose up -d --build     # Caddy -> web -> api -> Postgres; migrations run automatically
```
Only Caddy publishes ports (80/443). Set `SITE_ADDRESS=your.domain` for automatic HTTPS. Postgres, the API and the web
app stay on a private network; from the internet only the web app and the signed photo URLs (`/api/v1/storage/*`) are reachable.
Containers run as non-root with a read-only filesystem, dropped capabilities and health checks. Data lives in the named volumes
`pgdata` (database) and `storage` (photos): back both up. `npm run docker:up | docker:down | docker:logs`.

Local development keeps using the host: `npm run db:up` starts only Postgres (published on :5432 via `docker-compose.dev.yml`).

### Deploying to a server
Step-by-step guide (French): [docs/deploiement-azure.md](docs/deploiement-azure.md), written for a small Azure VM and reusable for any
Ubuntu 24.04 server. In short: the `Images` workflow publishes `ghcr.io/<owner>/repairdesk-{api,web,backup}` after CI passes on `main`;
on the server, `infra/deploy/server-setup.sh` (Docker, swap, firewall, automatic security updates) runs once, `infra/deploy/new-env.sh`
writes `.env` with fresh secrets and the image names (`API_IMAGE`, `WEB_IMAGE`, `BACKUP_IMAGE`), and `infra/deploy/update.sh` pulls and
restarts. `docker-compose.small.yml` caps Postgres and Node memory for 1-2 GB machines (the whole stack measured ~300 MB).
`infra/deploy/pull-backups.sh` copies the encrypted backups to your own computer (off-site copy).

## Continuous integration (GitHub Actions)
`.github/workflows/ci.yml` runs on every push to `main` and every pull request:

1. **test** (~5 min): types for shared/API/web, the API integration tests against a real Postgres (tenant isolation, auth, roles, tickets, photos, notifications, staff), the production web build, and `npm audit` of production dependencies (fails on HIGH/CRITICAL).
2. **docker-e2e** (~12 min): builds both images, starts the full stack behind Caddy exactly like production, and drives it with a real browser (4 suites in `e2e/tests`: register/board/forms, repair detail + photos + PDFs + tracking page + customers, settings, team). Screenshots are kept as a build artifact. Any browser console error fails the run.

`.github/dependabot.yml` opens weekly dependency/base-image/action update PRs, each validated by the same pipeline.

Run the same checks locally: `npm run ci` (types, API tests, web build) and `npm run e2e` (needs the app running; set `E2E_BASE_URL`, e.g. `http://localhost:8080` for the Docker stack, and `npm ci --prefix e2e && npx --prefix e2e playwright install chromium` once).
Set `AUTH_RATE_LIMIT_PER_MIN` and `API_RATE_LIMIT_PER_MIN` high (CI uses 10000 and 100000) so the browser tests, which all come from one address, are not throttled; production keeps the defaults (10 and 120 per minute per visitor).

## Operations runbook

### Backups (nightly, encrypted, restore-tested)
The `backup` container writes one encrypted archive per night (02:30 Tunis time; one more right after start-up) to the `backups` volume:
`repairdesk-YYYYMMDDTHHMMSSZ.tar.age` = database dump + all photos + a manifest of what must come back. Kept: the newest 14, plus one per week
(8 weeks) and one per month (6 months). Backups are **never stored unencrypted** (they hold customers' personal data): the job refuses to run without a key.

**One-time setup (do this on your own computer, not on the server):**
```
age-keygen -o backup-key.txt     # or: docker run --rm --entrypoint age-keygen repairdesk-backup:local
```
Put ONLY the public key (`age1...`) in `.env` as `BACKUP_AGE_RECIPIENT`. Keep `backup-key.txt` OFF the server, in at least two places
(password manager + offline USB). **If you lose it, no backup can ever be decrypted, by anyone.** If the server is stolen, the thieves
get only encrypted files.

**Off-site copy (strongly recommended):** a backup on the same server dies with the server. Set `BACKUP_RCLONE_REMOTE` and the `RCLONE_CONFIG_OFFSITE_*`
variables (SFTP or S3-compatible, see `.env.docker.example`) to copy every backup to ANOTHER provider in ANOTHER city. Optional `BACKUP_HEARTBEAT_URL`
(e.g. healthchecks.io) pings after each good backup and alerts you when the pings stop. The container shows `unhealthy` if the last good backup is older than 36 h.

**Restore drill (do it monthly, and after any change to the setup)** - proves the newest backup restores, without touching production:
```
docker compose --profile tools run --rm --no-deps -v /secure/backup-key.txt:/keys/identity.txt:ro \
  --entrypoint restore-test.sh restore /backups/repairdesk-XXXX.tar.age /keys/identity.txt
```
It uses the `restore` tooling service (root with normal capabilities) so it can read your private key even when that file is, correctly, readable only by you (mode 600); the always-on `backup` service has all capabilities dropped and could not. It restores into a temporary database and checks shops/customers/tickets/photos/migrations against the manifest and that row-level security survived.

**Disaster recovery** (server lost, data corrupted): provision the stack, then
```
docker compose up -d postgres
docker compose --profile tools run --rm -v /secure/backup-key.txt:/keys/identity.txt:ro restore \
  /backups/repairdesk-XXXX.tar.age /keys/identity.txt --i-understand-this-replaces-all-data
docker compose up -d
```
(If the `backups` volume is gone too, copy the archive back from the off-site location into it first.) CI runs a real backup + restore drill on every change.

### Who can register (pilot)
`REGISTRATION_MODE=invite` (the production default) means only holders of a single-use code can create a shop. Create, list and revoke codes:
```
docker compose run --rm migrate node dist/cli/invites.js create --note "Atelier Sami" --days 14
docker compose run --rm migrate node dist/cli/invites.js list
docker compose run --rm migrate node dist/cli/invites.js revoke <id>
```
Send the shop the printed link (`https://your-site/fr/register?invite=CODE`); the code is pre-filled. Codes are shown once and stored only as a hash.
Set `REGISTRATION_MODE=open` to let anyone register.

### Emails (verification code, forgotten password)
A new shop owner gives a phone number (shown in the operator console with a WhatsApp button) and must type a 6-digit
code sent to their email before the app opens. "Forgot password?" on the login page sends a code to choose a new
password (all devices are then signed out). Codes: valid 15 minutes, 5 wrong tries, a new one at most every 60 s and
6 per hour; only a keyed hash is stored. Staff accounts created by the owner need no verification.

- **Production**: set in `.env`, then `bash update.sh` (or `docker compose up -d`):
  ```
  MAIL_DRIVER=smtp
  SMTP_HOST=smtp-relay.brevo.com
  SMTP_PORT=587
  SMTP_USER=<the SMTP login shown in Brevo > SMTP & API>
  SMTP_PASS=<an SMTP key created there>
  MAIL_FROM=RepairDesk <no-reply@yourdomain.tn>
  ```
  Brevo is a suggestion (free tier for low volumes, EU-based); any SMTP provider works. Add and verify your domain in the
  provider (SPF and DKIM DNS records), or the emails go to spam. The connection must be encrypted (STARTTLS on 587, or
  `SMTP_SECURE=true` on 465).
- **Not configured yet** (`MAIL_DRIVER=console`, the default): nothing is sent and new owners stay on the code screen.
  Read their code in the logs and give it to them: `docker compose logs api | grep "kind=verify_email"`.
- **Locally**: `docker compose -f docker-compose.yml -f docker-compose.mailpit.yml up -d` catches every email in a fake
  mailbox at http://localhost:8025 (the browser tests read the codes there).

### Subscriptions, invoices and the operator console
Every new shop starts a free trial (`BILLING_TRIAL_DAYS`, default 30). When a paid period ends the shop keeps FULL access for `BILLING_GRACE_DAYS` (default 14) with a banner,
then becomes **read-only**: it can still view, print and download, the public tracking page keeps working, customer messages pause, and the owner can always open the
Subscription page. Nothing is ever deleted; recording a payment restores everything instantly. A shop cannot change its own subscription (database permissions).

**Trial and read-only terms per shop.** The two defaults above can be overridden for each shop by the operator:
- on the invitation (console form, or `invites.js create --trial-days 10 --grace-days 0`): trial length and delay before read-only, applied when the shop registers with that invitation (invitation mode);
- afterwards, on the shop's card in the console ("Essai et lecture seule"): the end of the trial ("in N days from today", only while the shop is on its trial) and the delay before read-only.
  Delay `0` = read-only the moment the period ends; empty = the server default. Every change is written to the operator audit log.

Payments are recorded by hand for now (cash, transfer, wallet): the operator console creates the invoice (PDF, numbered `RD-YYYY-NNNNNN`) and moves the period end.
Prices live in the `plans` table (PLACEHOLDERS: 49 TND/month, 490 TND/year; change with `UPDATE plans SET price_millimes = ...`). Amounts are stored in millimes.
Invoice header (legal name, address, tax id: ask your accountant) comes from `BILLING_ISSUER_NAME` / `BILLING_ISSUER_LINES`; `BILLING_CONTACT` is shown to shops as "how to pay".

**Operator accounts** (separate from shop accounts; password + authenticator-app code, session 30 min, every action audited):
```
docker compose run --rm migrate node dist/cli/admins.js create --email you@yourdomain.tn --name "Your Name"   # prints password + 2FA secret ONCE
docker compose run --rm migrate node dist/cli/admins.js reset|disable --email you@yourdomain.tn
```
Sign in at `https://your-site/admin`. The console shows shop-level data only (name, owner contact, plan, dates, counts): never customers, repairs, devices or messages, and it cannot sign in as a shop.
Consider also restricting `/admin` by IP in Caddy.

### Price approval (quote changes)
When the price changes (e.g. 70 -> 100 TND) staff open the repair, enter the new price and a reason, and the customer gets a message with their tracking link. On that page they see the old and new price and the reason, type the **last 4 digits of the phone number the shop has on file** (so a forwarded link alone cannot accept), and accept or decline.
Accepting sets the new price and puts the repair back in progress; declining leaves it waiting (the board shows "Devis refusé") so the shop can call, propose another price or cancel.
5 wrong code attempts lock the link; the shop then records the customer's answer by phone ("Il a accepté / refusé", with a note). Proposals are valid 7 days. Every proposal and answer is kept (who, when, how) in the repair history and the audit log.
The price on the repair only changes when the customer (or staff on their behalf) accepts. Automatic reminders for unanswered proposals are not built yet.

### Monitoring
Point an external uptime monitor (UptimeRobot, Better Stack, ...) at `https://your-site/api/health`: 200 only if the web app, the API and the database all answer, 503 otherwise.
Together with the backup heartbeat that covers "is it up" and "are backups still arriving". Docker logs are capped (10 MB x 5 per container) so they cannot fill the disk.

### Receipts and labels
Printed in the SHOP's language (fr / ar / en) with an embedded Arabic + Latin font (Tajawal, SIL OFL) and proper right-to-left layout, including Arabic names inside French text. Dates use the shop's time zone.

## What exists
- `packages/shared`: roles/permissions, ticket state machine, zod schemas (shared with the future web app)
- `apps/api`: NestJS 11 modular monolith: auth (argon2id, JWT + rotating refresh tokens with reuse detection),
  RBAC guards, users, customers (cursor pagination), audit log, rate limiting, helmet, CORS allowlist
- **Tenant isolation is enforced by Postgres Row Level Security**, not just by app code. The API connects as a
  non-owner role; each request runs in a transaction with `app.shop_id` set. Missing context returns zero rows.

- Tickets: per-shop gapless numbering, status state machine with append-only history, kanban board endpoint,
  AES-256-GCM encrypted device passcodes (assignee/manager only, audited, wiped on close), public status page by token

- Photos: signed single-use upload URLs, server-side re-encode (strips EXIF/GPS, caps size), signed view URLs
- 80 mm receipt PDF and 50x30 mm label PDF with a QR code to the public status page

- Notifications: transactional outbox in Postgres (written in the same transaction as the ticket change), worker with
  SKIP LOCKED leases, channel fallback (WhatsApp then SMS), exponential backoff, per-shop templates (fr/ar/en), opt-out, daily cap

- Web app (Next.js 16, Tailwind 4): French/Arabic(RTL)/English, mobile-first. Login/register, board (phone: stage chips,
  desktop: columns, one-tap next step), 2-minute new-repair form. Tokens live only in httpOnly cookies; expired sessions refresh
  silently in the proxy. Design tokens and rules follow the ui-ux-pro-max skill (installed in .claude/skills).

- Repair detail page: history with who did what, any legal status change, photos (resized in the browser, uploaded straight to signed URLs), receipt/label PDFs,
  audited passcode reveal, price editing, customer message log, and the tracking link. Public tracking page `/t/<token>` (no personal data) opened by the receipt QR code.
  Customers screen: search, detail with repair history, opt-out toggle, "new repair for this customer".

- Settings screen: message settings (on/off, WhatsApp/SMS order, daily cap), per-event wording editor with live preview, team members (owner only). Managers can edit messages; technicians/cashiers see neither.

- Staff management: owner adds members, changes roles, disables/restores access, sets a new password. Everyone can change their own password (other devices are signed out). The owner account cannot be modified by anyone.

- Notify on WhatsApp (from the shop's own number): each repair page has a "Notify on WhatsApp" card with the four messages
  (received, quote to approve, waiting for a part, ready). Each button is a plain `wa.me` link that opens WhatsApp with the
  text already written (customer name, tracking link, proposed price); the shop only presses Send. We send nothing ourselves,
  so there is nothing to connect and no risk for the shop's number. Opening a message is recorded in the repair history and
  audit log (we cannot know whether Send was pressed). `NOTIFY_DEFAULT_AUTOMATIC` (default `false` in docker-compose) decides
  whether new shops start with automatic messages on; keep it `false` until a real SMS/WhatsApp provider is connected, so
  nothing shows "sent" when it was not. Planned next: official per-shop WhatsApp Cloud API (each shop with its own credentials).

- Board: cards can be dragged to another column (desktop; only moves the workflow allows are accepted) or moved with the card button (phones).
  The search box filters the cards, accents ignored.
- History (`/history`): every repair, finished and cancelled ones included, in a scrolling list that loads more as you scroll. Search by number (`#12` or `12`),
  brand, model, IMEI, customer name or phone; filter by in progress / finished, and by drop-off date (shop time zone). Filters live in the URL.
- Team performance (`/performance`, owner and manager only, `reports:read`): per person, repairs finished, diagnoses, average time from drop-off to "Ready" and value
  (final price, else the quote). A repair is credited to whoever moved it to "Ready" (the last time, if it came back to the bench), so no extra data entry is needed.
  Periods: 7/30/90 days or custom dates. Work is credited to the repair's assigned technician; with nobody assigned, to whoever moved it to "Ready".
- Assigned technician (automatic): a technician is assigned to every repair they register or work on (an unassigned repair is taken by the first technician who moves it).
  Technicians may register new customers (`customers:create`) since they often take the orders; they cannot edit or delete customers. The owner can turn on
  "also assign to the owner and managers" (Settings > Repair assignment) for shops where the owner repairs too. Anyone who can write repairs can reassign by hand
  (repair page, or the "Technician" choice on the new-repair form). Every assignment is in the repair history.
- Repair timeline (repair page, "History"): total time in the shop (or total time once closed), a bar and list of the time spent in each stage, "after 2 h" between
  stages, and every event (creation, status changes, assignments, messages) with who and when.

## Known limitations
- Settings: shop name/country/currency are read-only. A disabled member or a changed role takes full effect within the access-token lifetime (15 min), because tokens are stateless.
- WhatsApp free-text only works inside the 24h window; production needs Meta-approved template messages. Live Twilio/WhatsApp
  adapters are unit-tested against a mocked fetch only, never against the real services. `NOTIFY_DRIVER=console` (default) never sends.
- Photos live on a local volume (fine for ONE server, covered by the nightly backup). For several servers, implement the 4 `StorageService` methods for S3/R2.
- Rate limiter is in-memory (per instance): fine for one server, needs a shared store for several.
- The SMS/WhatsApp providers are foreign services (phone numbers and message text leave the country); a local SMS gateway adapter is not built yet.

## Next
S3/R2 storage driver, WhatsApp template approval, a view of failed messages, editable shop details, deploy workflow (push images to a registry).
