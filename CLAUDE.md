# RepairDesk — notes for Claude Code

Multi-tenant SaaS for phone repair shops (Tunisia first). UI in French, Arabic (RTL) and English. The owner writes in French: answer in French.
Product roadmap: [docs/plan-produit.md](docs/plan-produit.md). Server guide: [docs/deploiement-azure.md](docs/deploiement-azure.md). Feature list and runbook: [README.md](README.md).

## Stack and layout
- `packages/shared`: zod schemas, roles/permissions, ticket state machine, `accessState()` for billing. Build it before API/web typechecks (`npm run build:shared`).
- `apps/api`: NestJS 11 modular monolith (auth, tickets, customers, notifications, reports, billing, admin, storage, audit). Raw SQL with `pg`, no ORM.
  Migrations are numbered files in `apps/api/migrations/` (run automatically in Docker, `npm run db:migrate` locally).
- `apps/web`: Next.js 16 App Router under `app/[locale]`, Tailwind 4, `motion`, `lucide-react`. Server actions in `src/app/actions/` call the API with the session cookies.
- `e2e/`: Playwright scripts (`e2e/tests/*.mjs`, `node run.mjs` runs all), against the Docker stack behind Caddy.
- `infra/`: Caddy, Postgres init, encrypted nightly backup, deploy scripts, Terraform (Azure VM + separate data disk).

## Data model (main tables)
`shops` (settings jsonb, timezone), `users` (role owner|manager|technician|cashier), `customers`, `devices` (brand, model, imei), `tickets` (status, problem,
estimate/final amount in minor units, `promised_at`, `assigned_to`, encrypted passcode, `public_token`), `ticket_events` (append-only history), `ticket_photos`,
`ticket_quotes`, `notifications` (outbox) + `notification_templates`, `audit_log`, `shop_invites`, `plans`, `shop_subscriptions`, `invoices`, operator tables.

## Optional modules (shops.settings.modules, all off by default, owner switches them in Settings)
- `stock`: `apps/api/src/stock` (tables `parts`, `part_moves`, `ticket_parts`, migration 013). Stock only changes through a `part_moves` row in the
  same transaction. A part put on a repair is `used` (taken from stock, cost frozen) or `waiting` (out of stock). Purchase prices and margins are
  hidden from technicians (`stock:manage` / `reports:read`). Web: `/stock`, parts card and margin card on the repair page, margins on `/performance`.
- `timer`: `apps/api/src/tickets/timer.service.ts` (table `ticket_work`, migration 014). One running timer per person; Ready/closed stops timers.
- `publicPage`: `apps/api/src/shop` (shops.slug, settings.profile, `shop_reviews`, migration 015). Public page `/[locale]/s/<slug>`; reviews from
  the tracking page, shown only after the shop approves them. Public SQL functions never return customer data.
  The page (`components/shop-site.tsx`) has 3 styles chosen by the owner (`template`: atelier / lumiere / vitrine), 5 accent colours
  (`lib/site-look.ts`) and 2 image places (`heroImage`, `shopImage`): one of our photos (`public/photos`), none, or ONE uploaded photo per
  place (`PUT/DELETE /shop/images/:slot`, re-encoded to 1600 px JPEG, fixed storage key so a new upload overwrites the old file, migration 018).
  Uploaded photos are relayed to browsers by `/[locale]/s/<slug>/img/<slot>?v=<upload time>` (the API itself is not public).
- `ai`: `apps/api/src/ai` (official `@anthropic-ai/sdk`, model `AI_MODEL` default `claude-opus-5-5`, effort low, server-side refusal fallback).
  Off for everyone without `ANTHROPIC_API_KEY`. Drafts only (staff send), never the customer's name or phone in prompts, every call logged in
  `ai_requests` (migration 016), capped per shop and month (`AI_MONTHLY_LIMIT`).
- `orders` (needs stock + publicPage): `apps/api/src/orders` (tables `orders`, `order_items`, `order_events`, migration 019). Customers order
  parts marked online (`parts.online`, selling price required, one photo per part) from the public page; cash on delivery only, the server
  recomputes every price. Cart in localStorage (`lib/cart.ts`); checkout `/[locale]/s/<slug>/commande` and tracking `/[locale]/o/<token>`
  are drawn inside `ShopFrame` with the shop's template and accent. Status: new → accepted (stock taken, all or nothing, moves `sold`) →
  shipped (carrier + tracking typed by the shop) → delivered; rejected / cancelled / returned (stock put back, moves `unsold`).
  Delivery companies are manual for now (`orders/delivery.ts` holds the interface for future carrier APIs; no carrier API verified).
  Colours (migration 020): a colour is a part of its own (`variant_of`, `variant_label`, `variant_color`, own stock, optional own price
  and photo); the article keeps the shared details and no stock of its own (moves on it are refused), edits to it flow to its colours.
  The buyer must pick a colour; `order_items.variant_label` freezes it. `POST /parts/:id/colors`.
  Max 3 open "new" orders per phone, honeypot field, 5 orders/min per IP. Staff: `/orders` (badge for new orders), Settings → Delivery fees.
- Assisted quote (no module): `GET /tickets/price-hint` = median price/time of the shop's past repairs for the same model and issue.

## Rules that must not break
- **Tenant isolation is Postgres RLS**: every query runs through `db.withTenant(shopId, …)`. Never query tenant tables outside it. Test: `apps/api/test/tenant-isolation.spec.ts`.
- Money is an integer in minor units (millimes for TND). Use `toMinorUnits` / `formatMoney` from `apps/web/src/lib/countries.ts`.
- Every UI text lives in `apps/web/src/lib/i18n.ts` in **en, fr and ar** (the `Dict` type is the English object, so a missing key fails the typecheck). Use logical CSS (`ms-`, `start-`, `rtl:`) so Arabic mirrors.
- Mobile first: touch targets ≥ 44 px (`min-h-11`), nothing overflows at 360 px wide.
- Shop settings live in `shops.settings` jsonb: `notifications`, `assignment`, `repairs` (`warrantyDays`, `reminderDays`, see `repairSettingsSchema`).
  "Ready since" / "handed back at" / reminders sent are derived from `ticket_events` (lateral joins in the ticket SELECT), not stored.
- Dates shown to a shop use the shop's time zone (`me.shop.timezone`). Helpers in `apps/web/src/lib/dates.ts`. A "ready by" promise is a day, stored at 18:00 shop time (`PROMISE_HOUR`).
- Sensitive actions write to `audit_log`; ticket changes also add a `ticket_events` row.

## Commands
- Types: `npm run typecheck` (or `npx tsc --noEmit` inside `apps/web` / `apps/api`). There is **no ESLint config**; tsc is the check.
- API tests: `npm test` (needs local Postgres: `npm run db:up`, database `repairdesk_test`). Without touching the dev stack, use a
  throwaway Postgres like CI: `docker run -d --name rd-test-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=repairdesk_test -p 5433:5432 postgres:17`
  then set `DATABASE_URL=postgres://repairdesk_app_test:app_test_password@localhost:5433/repairdesk_test` and
  `MIGRATION_DATABASE_URL=postgres://postgres:postgres@localhost:5433/repairdesk_test` before `npx jest --runInBand` in `apps/api`.
- Full local stack with a fake mailbox (no real emails): `COMPOSE_FILE="docker-compose.yml;docker-compose.mailpit.yml" REGISTRATION_MODE=open docker compose up -d`.
  `docker compose build` fails locally (bake privileges): build with `docker build -f apps/web/Dockerfile -t repairdesk-web:local .` then `docker compose up -d --force-recreate web`.
- e2e: `cd e2e && E2E_BASE_URL=http://localhost:3000 node run.mjs` (or one file: `node tests/2-detail.mjs`).

## Working agreements with the owner
- Small PRs with tests. Commit, push, open or merge a PR, or deploy **only when asked**. No force-push or history rewrite.
- Present any new SQL migration (schema change) and wait for approval before writing it.
- **PR #13 (monitoring) stays open and unmerged** until the owner says otherwise.
- Never remove 2FA from the operator console.
- Secrets live in `C:\Users\malek\.repairdesk\` on the owner's PC: never print them, never put them in the repo or in chat. The private backup key never goes on the server.
- Production deploy: `ssh … 'cd /opt/repairdesk && SMALL=1 bash update.sh'` (pulls the images published by the `Images` workflow after CI on main).
  Do not run `deploy.sh` from main: it would overwrite the server Caddyfile and lose `/healthz` (from PR #13) used by the watchdog.
- Production: `REGISTRATION_MODE=invite`, default trial 30 days + grace 14 days, then read-only until a payment is recorded.
- Flag anything unverified (prices, legal or tax rules, provider terms).

## Known technical debt
- The board loads 20 cards per column, so "late / due today" counts only cover loaded cards.
- README CI section still says 4 e2e suites (there are 15).
- Product metrics: `admin_usage_metrics()` (migration 012), shown in the operator console "Utilisation" section. Aggregated counts only;
  "active shop" = at least one `ticket_events` row that week. Weeks start Monday in the database time zone (UTC).
- Rate limiter is in memory (one server only). Photos are on a local volume (one server only).
- WhatsApp Cloud API and Twilio adapters are tested against mocks only; production uses free `wa.me` links.
- Access tokens are stateless: a disabled member keeps access up to 15 min.
- Pick-up reminders are manual (WhatsApp link suggested on the repair page, "To remind" on the board). Automatic sending would need
  a cross-shop worker job (SECURITY DEFINER function) and a real WhatsApp provider.
- Migrations 019 (online orders) and 020 (colours) live on the local branch `feat/commandes-livraison` only (tested on local Docker 14/11/2026).
- Migrations 011 (warranty) to 018 (shop page photos): applied and tested on the local Docker stack (14/11/2026), not deployed yet.
  `public_ticket_status` is redefined in 011 and again in 015 (drop + create).
- Under RLS a shop cannot see other shops, so "is this value already taken by another shop?" (e.g. `shops.slug`) must be answered by the
  unique index (catch error 23505), never by a SELECT before the write.
- Inputs that fetch while typing (price hint, parts picker) use small GET route handlers (`/[locale]/new/hint`, `/[locale]/stock/search`)
  with AbortController, not server actions: server actions run one at a time and a pending one delays the form submit and raises
  "An unexpected response was received from the server" when the page changes.
- IMEI scan uses the browser Barcode Detection API (Chrome/Edge on Android); the button is hidden elsewhere.
- Stuck/late counts on the board only cover the 20 cards loaded per column.
