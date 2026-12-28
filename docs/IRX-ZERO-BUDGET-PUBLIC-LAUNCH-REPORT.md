# IRX — Zero-Budget Public Launch & Real Trade Readiness Report

Date: 2026-12-28. Branch `stage-b/verify`; baseline before this work `44b15e5`.
This report covers preparation only. **No public deployment, no real production
database connection, no production secret, no production migration, no real
customer data and no real email/message was created or sent.** Every runtime
check below ran on disposable local PostgreSQL in CI.

## 1. Selected free hosting + PostgreSQL combination

**Render Free web service (Docker) + Neon Free Postgres** — checked against
official documentation on 23 December 2026.

| Item | Verified limit / note (official docs) | IRX compatibility |
|---|---|---|
| Render Free web service | Spins down after 15 min without inbound traffic; about 1 minute cold start; ephemeral filesystem lost on redeploy/restart/spin-down; 750 instance hours/workspace/month; may restart at any time; one instance; custom domains and TLS supported; no persistent disk, no Shell, no one-off jobs, no private-network inbound; outbound SMTP ports 25/465/587 blocked | Runs the existing root `Dockerfile` (Node 22-slim) as one long-lived process on `0.0.0.0:$PORT`; all records live in PostgreSQL, so the ephemeral disk costs no data; single instance matches the in-process write serializer and outbox timer |
| Neon Free Postgres | No card, permanent plan; 100 projects, 10 branches/project; 100 CU-hours/project/month; 1 GB storage/project (20 GB/account); 5 GB public egress/project/month; autoscale up to 2 CU (8 GB); scale-to-zero after 5 min (cannot disable); six-hour instant restore (1 GB history); 1 manual snapshot; no scheduled backups; no SLA; when CU-hours or egress runs out that project's compute suspends until next month; at 1 GB writes block; **no limit deletes data** | Standard PostgreSQL; use the **direct** (not `-pooler`) connection string as `DATABASE_URL` with TLS validation; `pg` Pool max 4; data survives Render restarts and spin-down |

Rejected for a durable real-trade launch at zero cost: Render Free Postgres
(expires after 30 days, no backups), Supabase Free (pauses after a week idle,
no backups/PITR), Fly.io Free (card required for the $5 allowance), Koyeb
(paid plan), Vercel Hobby (serverless, not one long-lived process), static
hosts (catalogue only). Free tiers are not production SLAs; limits and terms
must be confirmed before relying on them.

**Email:** Render Free blocks SMTP ports 25/465/587 and the codebase has no
SMTP sender implemented (`SMTP_URL` is only reported in status). At zero cost,
no confirmation/notification email is sent; an inquiry is stored in PostgreSQL
and visible in the owner dashboard. Free HTTP email APIs exist but activating
one needs a provider account and API key — a separate owner decision, not
switched on here.

## 2. Compatibility and test evidence

| Claim | Evidence label | Where / result |
|---|---|---|
| Production starts on a fresh PostgreSQL database without seeding any sample/demo row | **Test Verified** / **Persistence Verified** (disposable local PostgreSQL, CI) | `tools/local-test.js` `productionFreshDatabaseTest`: direct table counts of units, buyers, suppliers, rfqs, deals, tasks, alerts, messages, products, channels are all 0; owner state has no `sample` row/mark, no seed catalogue, `fixedCost: 0`, empty regions/seq |
| Production migration `001–005` applies to a fresh production database through the explicit tool | **Test Verified** (CI disposable PostgreSQL) | Same test: `IRX_ENV=production`, `DATABASE_URL`, `IRX_MIGRATE=1`, `IRX_MIGRATE_COLUMNS=1`, `BACKUP_SIGNING_KEY`, fingerprint; `/api/health` after restart shows `trade/road/cost/owner: true`, `ownerIndexes.present: 5`; `/api/migration-status` reads `applied@` and the target fingerprint |
| Public inquiry persists to PostgreSQL, creates buyer + RFQ + case + task + alert + `rfq.create` audit row in one transaction | **Test Verified** / **Persistence Verified** (CI) | Same test: `POST /api/public/rfq` returns `{ok, id, caseId}` only; direct SQL counts are 1/1/1/1; buyer email is in the database and absent from the public response/showcase; inquiry + case survive a real process restart |
| Production readiness required checks pass on the fresh migrated database | **Test Verified** (CI) | `/api/pilot-readiness` required passed = total (storage, trade tables, owner column/indexes, sign-in, `SESSION_SECRET`, audit trail) |
| Public visitor cannot read internal/other inquiries or audit/intake | **Test Verified** (CI) | `/api/state`, `/api/audit`, `/api/intake` return 401 without a session in production; public showcase is empty and exposes no inquiry contact |
| Public form rate limiting (10 accepted per address per hour) | **Test Verified** (CI) | Same test accepts 10 and gets 429 on the 11th |
| Existing four trade-path workflows, roles/scope, audit, outbox, restart, backup/restore | **CI Verified** (existing suites, unchanged and re-run) | `selftest`, `store-test`, `http-test`, `stage-a-pg-*`, `local-test`, `stage-b-pg-test`, `backup-pg-test`, `mfa-vault-pg-test`, `stage-b-pg-flow-test`, Chrome/Firefox browser suites on disposable PostgreSQL |
| Public catalogue has no numerical price (price on request) | **Code Inspected** / **CI Verified** (existing build tests) | `tools/pages.js` omits `product.price`; `app.js` shows “Price on request”; `tools/site-test.js` asserts no written page carries a price |
| Render/Neon compatibility with Dockerfile and runtime | **Code Inspected** + official docs (23 Dec 2026) | `Dockerfile` Node 22-slim, `0.0.0.0:$PORT`, `pg` direct TLS connection, no local disk dependency; not deployed or Runtime Verified on Render/Neon |
| Public deployment / real trade operation | **Owner Required** (not claimed) | Nothing deployed; no real database or customer data touched |

## 3. Completed public trade workflows (existing + preserved)

The public site and server preserve the existing identity, design, catalogue and
business model without duplicate modules:

- Public catalogue and discovery: home/catalogue/markets/countries/product pages
  (EN/FA), price on request, public showcase of owner-approved supplier products
  with an allow-list projection (no supplier company/contact/email/phone and no
  price).
- Buyer inquiry: public RFQ form → `POST /api/public/rfq` → validated,
  risk-screened, rate-limited, idempotent duplicate check, persistent buyer +
  RFQ + case (`REQ-RFQ-…`) + task + alert + audit line.
- Supplier path: `POST /api/public/supplier` registers a product; owner reviews
  in `/api/intake` and moves it through the statuses; only `approved` appears in
  `/api/public/showcase`; linked supplier account answers information requests.
- Owner review and controlled follow-up: authenticated owner Command Center and
  trade pages read `/api/state` (scoped by role), open the case/offers/auction,
  record follow-ups; Zero-Exposure contact stays internal; commission/cost/settlement
  records remain the existing modules.
- Four trade paths (domestic, export, import, global service) remain in the
  existing request/commerce model, orders and tests; no parallel module added.

## 4. Security and customer-data protections

- Production fail-closed without a valid `DATABASE_URL`; failed DB never falls
  back to memory in production; every write commits to PostgreSQL.
- Production **no longer auto-seeds** sample records; `db.read` in production
  also omits seed `fixedCost`/`regions`/`seq`/`products` fallbacks and does not
  stamp `sample` on real rows (fixed defect: first real buyer could previously
  be labelled sample).
- Local-demo synthetic password/keys remain refused in production
  (`server/localdemo.js` checks in auth/accounts/vault/backup).
- Session cookies: HttpOnly, SameSite, signed with independent `SESSION_SECRET`
  (≥32 chars); sessions stored in DB; auth/roles/scope/RBAC unchanged; owner MFA
  and vault encryption required/protected as before; audit trail in PostgreSQL.
- Public exposure: `GET /api/state`, `/api/audit`, `/api/intake`, `/api/accounts`
  need a session; public form responses contain only reference/case; showcase
  redacts contact and brand; no numerical prices; no demo records in production.
- Spam/safe submission: 10 accepted requests/address/hour, risk-word screening
  (weapons/dangerous goods), email/product/name/country validation, payload size
  limit (`readBody`), duplicate detection; only necessary contact fields
  (name, optional company, email, country/city, product, quantity, note).
- Rate-limit state is in-process (resets on restart, per Render instance); it is
  a basic abuse guard, not a distributed WAF. Documented limitation.

## 5. Remaining technical limitations

- Email notifications/confirmations are not delivered at zero cost (SMTP ports
  blocked on Render Free; no SMTP sender implemented). Owner must check the
  dashboard. `mailto:` fallback uses the visitor's email app only.
- Render Free cold start (~1 min after 15 min idle) can delay the first
  inquiry; ephemeral disk is fine because all state is in Neon, but any future
  local-file upload will not persist.
- Neon Free: 100 CU-hours and 5 GB egress/month can suspend compute until next
  month (writes fail until wake/reset; data kept); 1 GB storage blocks writes;
  scale-to-zero after 5 min; one manual snapshot; no scheduled backups; no SLA.
  No background job runs while Render is spun down; outbox rows persist and
  wait.
- In-process serialization assumes one instance (matches Render Free).
- Rate limiting is in-memory per process; no persistent/distributed limiter.
- Free-tier terms may change; verify before launch. No paid service (AI,
  Telegram, WhatsApp, payments, email API) activated.

## 6. Remaining legal / owner decisions (not technical, not decided here)

- Terms of service, privacy notice, cookie/consent text, liability wording,
  response-time promise on the public site.
- Commission/fee policy, settlement and payment method, invoice/contract
  templates, refunds/disputes.
- Sanctions/KYC/AML stance and country restrictions, export/import compliance
  wording, data retention and data-subject process.
- Whether to offer email notifications (and which free provider/API key), and
  whether to activate any external channel/paid service.
- Which legal entity/business identity, address, phone, and public contact
  channels appear on the site (current `content.js` has a Gmail contact;
  confirm it is the intended public business contact).
- Whether the public catalogue product descriptions/MOQs are accurate for real
  offers and whether the current product `price` notes stay internal.

## 7. Exact owner actions to publish and start receiving real inquiries

Prepared files: `render.yaml` (Blueprint, no secret values) and README section
“Zero-budget public launch on Render Free + Neon Free”. In order:

1. Create Neon Free project (no card, choose region near Render, e.g. Frankfurt);
   copy the **direct** connection string; optionally create a backup branch.
   Accept Free limits (100 CU-hours, 1 GB, 5 GB egress, scale-to-zero).
2. Generate and store real secrets: `SESSION_SECRET` (≥32 chars),
   `IRX_MFA_KEY` (32 random bytes hex or Base64), `BACKUP_SIGNING_KEY` (≥32
   chars), owner password/hash (`node server/auth.js hash '<pw>'` if using a
   hash), `OWNER_MFA_SECRET` (`node server/mfa.js enrol` or authenticator setup
   key), `OWNER_EMAIL`. None may be a local-demo value.
3. Render dashboard → New → Blueprint → repo `behzadnikmanesh5-lgtm/irx`, branch
   `stage-b/verify` (no merge to `main` needed). Enter the `sync: false` values
   (`DATABASE_URL` = Neon direct string, secrets above). Do not set AI/channel/
   payment keys. Deploy; first start creates base tables and `USR-OWNER`.
4. Apply `docs/migrations/001` through `005` in order to the Neon production
   database — either Neon Console → SQL Editor (paste/run each file, no
   terminal), or on a computer with Node:
   `IRX_ENV=production IRX_MIGRATE=1 IRX_MIGRATE_COLUMNS=1 DATABASE_URL="…"
   BACKUP_SIGNING_KEY="…" IRX_DEV_DB_FINGERPRINT="…" node tools/migrate.js`.
5. Restart/redeploy the Render service once so it sees the trade tables. Verify
   `/api/health`: `storage:"postgres"`, `env:"production"`, `trade/road/cost/
   owner:true`, `ownerIndexes.present:5`, `outbox.durable:true`. Sign in at
   `/irx-command.html` with password + MFA; check Settings → Readiness required
   checks all pass and the state has no sample rows.
6. Submit one synthetic inquiry through the public form, confirm it in the owner
   Command Center, restart the service and confirm it persists. Do not call
   `/api/reset` in production (closed).
7. Confirm legal/owner items (section 6) and public contact details before
   inviting real customers. Activate real customer data collection only after
   these approvals; no email is sent automatically.

## 8. Readiness verdict

**Ready for a controlled commercial pilot after the owner completes section 7
(deploy + migrations + secrets + legal sign-off) — not yet deployed and not yet
receiving real inquiries.** Public deployment and real-data activation remain
Owner Required by the directive. The technical release candidate is complete:
production has no demo/sample data, inquiries persist to PostgreSQL with
audit/outbox/restart protection, public access is limited to public routes, and
all existing CI suites (including fresh production database, production
migration, public inquiry, rate limit and restart persistence) are the evidence.
