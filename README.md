# IRX — Iran Sourcing & Trade

One server app: the public catalogue, the command dashboard and the JSON API.

## Live now (no settings needed)

While the app's own publishing and Pages are unavailable, the site is served
straight from this repository, and a push updates it:

- Site: `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/index.html`
- Dashboard: `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/irx.html`
- Command Center (the app of Phase 1):
  `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/irx-command.html`

`main` follows the latest commit; put a commit SHA in place of `main` for a
cached copy of one version. This is a free proxy over GitHub files, enough to
show the site and take inquiries by email or Formester; Netlify or a domain of
your own is the permanent address.

## Zero-budget operation (no paid services)

The application can be run and demonstrated with no paid hosting, database or AI
service. The three zero-cost paths, from lightest to closest to production, are:

### 1. Local demo — one command, no database

Requires Node 22 and npm only.

1. Install dependencies once:
   ```
   npm ci
   ```
2. Start the local demo (port 8080 by default; use `-- --port 8081` if 8080 is busy):
   ```
   npm run local
   ```
3. Open `http://localhost:8080/` (public site) and
   `http://localhost:8080/irx-command.html` (Command Center), or the other
   owner screens: `/irx.html`, `/irx-board.html`, `/irx-trade.html`,
   `/irx-db.html`, `/irx-accounts.html`, `/irx-cost.html`, `/irx-reps.html`.
4. Sign in with the local-demo owner account: `owner@local.test` and password
   `local-demo-owner-pass`. MFA is off for this preview-only demo.
5. Stop with `Ctrl+C` in the terminal. Changes are lost and the sample records
   return on the next start.

`npm run local` starts the real server in the preview sandbox (`IRX_ENV=preview`)
with the synthetic sample records in memory. It clears any inherited live
`DATABASE_URL`, external channel and AI keys for that process, sets `IRX_AI_OFF=1`,
and uses clearly synthetic local-demo credentials (`owner@local.test` /
`local-demo-owner-pass`) plus synthetic session, vault and backup keys — never
production secrets — then prints the local address and credentials. Nothing is
sent outside and no paid service is called. Production refuses the local-demo
password and synthetic keys, so they cannot become production credentials by
accident.
The data exists only in that process: restarting loses changes and restores the
sample records. The Command Center labels sample rows `SAMPLE DATA`, and
`/api/health` reports `storage: "memory"`, `env: "preview"`, `sandboxed: true`.
`node tools/local.js --check` validates the launcher without opening a port or a
database (run in CI). Production fail-closed controls are untouched.

### 2. Local demo with persistence — a free local PostgreSQL

1. Install PostgreSQL (free, open source) and start it. Examples:
   - macOS (Homebrew): `brew install postgresql@16 && brew services start postgresql@16`
   - Ubuntu/Debian: `sudo apt-get install postgresql && sudo systemctl start postgresql`
2. Create an empty database for the demo (adjust to your PostgreSQL user):
   ```
   createdb irx_demo
   ```
   or, from `psql`: `CREATE DATABASE irx_demo;`
3. Start IRX against it (adjust user, password, host and port):
   ```
   npm run local -- --db "postgresql://postgres:postgres@127.0.0.1:5432/irx_demo"
   ```
   The launcher checks the database first: if it cannot be reached it stops with
   an error instead of silently falling back to memory. On a fresh empty database
   the base tables and sample rows are created automatically; sign in with the
   same local-demo account. Records now persist across restarts, and the
   local-demo keys are stable so saved vault/backup records keep working. The
   launcher refuses a `--db` that reaches the same host and database as an
   inherited live `DATABASE_URL`, so a demo cannot write into the live database
   by accident. The demo listens on all interfaces like the normal server: use
   it on a trusted network and stop it after the demo.
4. For the trade tables (requests, offers, deals, audit trail, outbox, and the
   owner column/indexes), run the explicit migration once:
   - While the demo runs, read the 10-character `dev` fingerprint from
     `http://localhost:8080/api/health` (or run
     `node -e "console.log(require('./tools/migrate.js').fingerprint('postgresql://…'))"`).
   - Stop the demo with `Ctrl+C`.
   - Run the migration with a 32+ character signing key (generate a local demo
     key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`):
     macOS/Linux:
     ```
     IRX_ENV=preview IRX_MIGRATE=1 \
     DATABASE_URL_DEV="postgresql://postgres:postgres@127.0.0.1:5432/irx_demo" \
     BACKUP_SIGNING_KEY="<your 32+ character key>" \
     IRX_DEV_DB_FINGERPRINT="<fingerprint from /api/health>" \
     IRX_MIGRATE_COLUMNS=1 \
     node tools/migrate.js
     ```
     Windows PowerShell:
     ```
     $env:IRX_ENV="preview"; $env:IRX_MIGRATE="1"
     $env:DATABASE_URL_DEV="postgresql://postgres:postgres@127.0.0.1:5432/irx_demo"
     $env:BACKUP_SIGNING_KEY="<your 32+ character key>"
     $env:IRX_DEV_DB_FINGERPRINT="<fingerprint from /api/health>"
     $env:IRX_MIGRATE_COLUMNS="1"
     node tools/migrate.js
     ```
   - Start the demo again. `/api/health` should now report `storage: "postgres"`,
     `trade: true`, `road: true`, `cost: true`, `owner: true` and
     `ownerIndexes.present: 5`.
5. Backup and restore the local demo database with PostgreSQL's own tools (the
   signed `/api/backup` and `/api/restore` routes belong to production with
   owner MFA and a separate live/dev pair, not to the preview demo):
   ```
   pg_dump --format=custom --file="irx-demo-$(date +%Y%m%d).dump" \
     "postgresql://postgres:postgres@127.0.0.1:5432/irx_demo"
   createdb irx_demo_restore
   pg_restore --no-owner \
     --dbname="postgresql://postgres:postgres@127.0.0.1:5432/irx_demo_restore" \
     "irx-demo-YYYYMMDD.dump"
   ```
6. Shutdown: press `Ctrl+C` in the terminal. PostgreSQL mode keeps the records;
   memory mode loses them.

### 3. Production-grade run on a machine you already own (no hosting fee)

A controlled pilot does not require paid cloud hosting: the same server can run
on a local computer with local PostgreSQL. Production rules stay exact and
fail-closed:

- `IRX_ENV=production` and a valid `DATABASE_URL` (missing or malformed stops the
  process at start-up);
- an independent `SESSION_SECRET` of at least 32 characters (production sign-in
  answers 503 without it);
- real owner credentials (`OWNER_PASSWORD` or `OWNER_PASSWORD_HASH`,
  `OWNER_MFA_SECRET`, `IRX_MFA_KEY`) and `BACKUP_SIGNING_KEY`;
- the synthetic local-demo password, session secret, vault key and backup key are
  refused in production;
- the owner-confirmed target database, migrations 001–005, read-only preflight
  and a signed backup/restore proof before real data.

### 4. Free hosted options and their limits

The following options were free when checked (December 2026); confirm current
terms before relying on any of them and never treat a free tier as a production
SLA:

- **Neon Free Postgres** (no card): 100 CU-hours per project per month and 1 GB
  storage per project, 5 GB egress, compute scales to zero after 5 minutes.
  Hitting a limit suspends compute or blocks writes until the next month (data
  is not deleted). No paid-grade backups/SLA; can serve as `DATABASE_URL` (real)
  or `DATABASE_URL_DEV` (demo).
- **Supabase Free Postgres**: 500 MB database per project, 2 active projects,
  5 GB egress; projects pause after one week of inactivity; no automatic
  backups or point-in-time recovery.
- **Render Free web service**: spins down after 15 minutes without traffic
  (about one minute cold start), ephemeral filesystem, 750 instance-hours per
  month, SMTP ports blocked, may restart at any time; Render Free Postgres
  expires 30 days after creation and has no backups — fine for a demo, not for
  durable real trade data.
- **Fly.io Free plan**: requires a card for the $5 monthly usage allowance
  (without it only a one-time $1 credit expiring in 7 days); the smallest
  always-on Machine plus managed Postgres can cost more than that allowance.
- **Koyeb**: current pricing starts at a paid Pro plan. **Vercel Hobby** is
  serverless rather than one long-lived process; this app relies on one process
  for single-writer serialization and its outbox timers.
- **Static pages** (GitHub Pages, Netlify) remain free for the catalogue only;
  they do not run the API or database.

### 5. Demonstration data vs real trade data

- Local demo/preview data is the synthetic seed: sample rows carry `sample` and
  the Command Center shows `SAMPLE DATA` while storage is memory. Never enter
  real party, contract or payment data into a demo instance. The local-demo
  owner password and keys are published synthetic values for local use only,
  never production secrets; production refuses them as credentials.
- Local PostgreSQL demo backup uses `pg_dump` / `pg_restore` (section 2). The
  signed `/api/backup` and `/api/restore` routes need the production owner
  password + MFA and a separate live/dev pair.
- Preview reads only `DATABASE_URL_DEV` and never the live database; a
  production process requires its own confirmed database and fails closed
  without it. Keep demo/dev and real production on separate databases/branches.
- Free hosting removes the hosting bill, not the production controls: real
  trade still needs the owner's confirmed target, real key-card secrets,
  applied migrations, preflight, backup/restore proof and the legal/compliance
  decisions.

## Run

Tap **Run**. The server builds from the `Dockerfile` and serves:

| Path | What it is |
|---|---|
| `/` | Public catalogue and the RFQ form |
| `/irx.html` | The command dashboard |
| `/irx-command.html` | The Command Center app (Phase 1) |
| `/irx-trade.html` | The trade core: the case, its offers, the reverse auction and the audit trail (owner's session) |
| `/irx-accounts.html` | Accounts: who may sign in, their role, their second factor and their sessions (owner's session) |
| `/irx-cost.html` | The central calculator: a deal's cost lines, its verified and estimated totals, the commission, a scenario and the final offer (owner's session; margin only for a role that may see it) |
| `/irx-invite.html?token=…` | The invited person's page: choose a password, prove an authenticator, activate the account (open: the token is the proof) |
| `/api/health` | Liveness and storage mode |
| `/api/state` | The whole IRX document |
| `/api/system` | Service status and what each service needs |
| `/api/audit` | The audit trail, newest first (owner's session, read only) |
| `/api/outbox` | What the server has said and what became of it (owner's session) |
| `/api/outbox/relay` | Tries the deliveries that are due, and writes down what each channel answered |
| `/api/accounts` | The accounts, and the owner's acts on them: invite, role, suspend, remove, password, second factor |
| `/api/accounts/accept` | An invited person accepts the invitation with its token (open, single-use, 72 h) |
| `/api/accounts/sessions` | Who is signed in where (owner and manager: the company; someone else: their own) |
| `/api/accounts/revoke` | Ends one session, or every session of one account, at once |
| `/api/cost` | One deal's cost file: lines, verification, commission, the final offer and a scenario (GET reads, POST changes) |
| `/api/rates` | The currency rates a conversion reads, with their source, kind, moment and expiry |
| `/api/reps` | The independent representatives: the owner creates one, walks its status, gives it customers and missions and sets its commission; a representative reads its own record only |
| `/api/reps-summary` | The management report: the network and the service requests counted from the records of the caller, and what could not be placed named with its reason |
| `/api/services` | The service requests: opened, sent for approval, approved by another person, queued through the outbox, answered, compared and awarded |
| `/api/reps-report` | The management report as the document itself (owner's session and `x-irx-csrf`) |
| `/api/action` | One command-center action |
| `/api/reset` | Restore the seed data (preview only: closed on a live process, 403) |
| `/api/public/rfq` | Public RFQ form intake (rate limited) |
| `/api/public/supplier` | A supplier registers a product (rate limited) |
| `/api/public/showcase` | The approved products, with no supplier in them |
| `/api/intake` | The owner's queue of supplier files (session) |
| `/api/report` | The owner's own numbers, and the same as a CSV (session) |

## Configuration

Set these in the app's API keys, never in a file:

- `DATABASE_URL` — Postgres connection string for a production process
  (`IRX_ENV=production`). Without a valid `DATABASE_URL` a production process
  fails closed at start-up and serves nothing. A preview without
  `DATABASE_URL_DEV` keeps the sample records in memory and loses changes on
  restart; the dashboard shows `Storage: memory`. With a database, a fresh empty
  database gets the base tables at the first connection and the sample records
  are written once; the trade tables and columns 001–005 still come from the
  migrations below.
- The Command Center's own records follow the same setting: it reads them from
  `/api/state` at start-up and sends each list it changes back to `/api/action`
  (`type: "records"`), so with `DATABASE_URL` and a signed-in owner its lists
  live in Postgres too; until then it keeps them in the browser and says so
  under Settings, Database & backup.
- `BACKUP_SIGNING_KEY` — 32 characters or more, random, and kept here only. Every
  backup is signed with it (HMAC-SHA256 over the file's checksum), and a restore
  is accepted only from a file whose signature matches. It is never written into a
  file, a reply or a log, and it is never inside the backup: a file that carried
  its own key would prove nothing, because whoever changed the file could sign it
  again. Without it no backup is made and no restore is accepted — closed, by
  design.
- `IRX_API_KEY` — optional service credential. When set, `POST /api/action` accepts
  the header `x-irx-key` as the explicit service identity `SERVICE-API-KEY`. It is
  not an owner identity: account management, backup, restore, reset and database
  setup need a live `USR-OWNER` session, and the dashboard does not send the key.
- `OWNER_PASSWORD` / `OWNER_PASSWORD_HASH` — Bootstrap and emergency-recovery
  credentials for the primary owner account `USR-OWNER`. On first start-up (when
  no owner record exists) they seed that account; after that, daily sign-in uses
  the account's own password and MFA. Change the account password through the
  account screen, not by editing this value. Unset, with no `IRX_API_KEY` and no
  owner account, the server stays open as before.
- `OWNER_PASSWORD_HASH` — instead of the password: `salt:hash`, printed by
  `node server/auth.js hash '<password>'`; the password itself is then nowhere.
- `OWNER_NAME` — the name the owner account is seeded with (default Behzad Nikmanesh).
- `SESSION_SECRET` — independent secret of at least 32 characters for the session
  cookie signature; required in production (missing or invalid closes sign-in
  with 503), and independent of the owner password, `IRX_MFA_KEY` and the
  database. Outside production an unset value falls back to a key derived from
  `IRX_MFA_KEY` or a per-process key.
- `SESSION_HOURS` — how long a session lasts: 720 by default (thirty days), and
  never more than that. A session carries the role it acts with and whether a
  second factor was given, and both are inside the signature.
- `OWNER_MFA_SECRET` — the second factor: a base32 secret from an authenticator
  app, or the one `node server/mfa.js enrol` prints. With it, a password alone is
  not a sign-in and the sign-in page asks for the six-digit code; the acts that
  cannot be undone (a full backup, a restore, the database string, the seed
  reset) also need a session that was signed with a code. Unset, nothing changes.
  A code is refused a second time in the same thirty seconds; that memory is in
  the process, so a restart does not remember a used code (the window is the code's
  own lifetime). Lost phone: replace the key and enrol again — which ends every
  session.
- `IRX_READ_KEY` — a second key, sent as `x-irx-read-key`, for someone who may
  read and not write: an auditor, a partner reading the numbers. It is the
  `auditor` role of `server/rbac.js`, which also holds the rights of the eight
  roles. Two of them are reachable today (owner, auditor); the other six wait for
  an account per person.
- `OWNER_EMAIL` — the address of the owner's own account record (default
  `owner@irx.trade`). The owner is an account like everyone else: one record, one
  role, one session, one audit line, seeded once at start-up from the key cards.
- **Accounts** — one per person, made from an invitation (`/irx-accounts.html`): the
  owner never chooses another person's password. A password is at least twelve
  characters and is kept only as a scrypt hash with a salt of its own. The roles that
  may hand out an account, replace records, move money or sign off compliance
  (`owner`, `manager`, `finance`, `compliance`) cannot be used until that person has
  proved an authenticator. Ten wrong passwords lock an account for fifteen minutes
  whatever address they come from. Ending a session (`/api/accounts/revoke`) ends the
  access on that session's very next request, and the session list is written down, so
  a restart with a database keeps everyone signed in and a restart without one ends
  every session — `/api/health` says `storage: memory` when that is the case.
- `ANTHROPIC_API_KEY` — Claude for the dashboard's assistant; it is asked before
  ChatGPT, so this key alone is enough (console.anthropic.com/settings/keys).
- `TRIPO_API_KEY` (or `MESHY_API_KEY`) — the 3D design app: a key from Tripo
  (platform.tripo3d.ai) or Meshy (meshy.ai), so a product, the globe or a scene
  of the dashboard can be made in three dimensions from text and photos. The
  Communication hub shows whether the server can see it.
- The communication hub's channels, each a key card of its own:
  `TELEGRAM_BOT_TOKEN` (@BotFather, the bot an admin of both channels),
  `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID` (a verified WhatsApp Business number),
  `INSTAGRAM_TOKEN` (a business account with messaging access) and `SMTP_URL`
  (an email sending account). The dashboard's **Communication hub** shows which of
  them the server can see, and what each one still needs; a channel switches on
  with its key and nothing else changes.

Sign-in attempts: five per address per ten minutes, then 429; the last 30 are
kept and shown by `/api/auth/me`.

The dashboard shows which of these the server can actually see, under
**Integrations & status**: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`,
`WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`, `DIVAR_TOKEN`,
`SMTP_URL`, `AI_API_KEY`.

## Where to change things

- **The site's own content: `content.js`** — brand line, contact details
  (email, Gmail, Telegram, WhatsApp, phone) and every product with its photo,
  specs, price and MOQ. An empty field is hidden, so a channel or a photo that
  is not ready yet never shows up empty on the site.
- **The order form: `content.js` → `SITE.form`.** Paste the embed link from
  Formester (your form → Share/Publish → Embed → the iframe `src`) and the site
  shows that form in place of its own. Or paste Formester's POST endpoint in
  `endpoint`. Both empty: the site uses the IRX request desk.
- Colours and type: `:root` in `irx.css` (dashboard) and `styles.css` (site).
- The Command Center app: `irx-command.html` — one file with the interface
  dictionary (`T`, `MORE`), the nine sections and their pages (`NAV`), the views
  (`VIEWS`), the forms, the assistant and the globe. Its records are the sample
  records of `irx-data.js`; with `DATABASE_URL` and a signed-in owner they are
  read from and written to Postgres, and without it they stay in the browser. Which module works and which does not: `docs/STATUS.md`.
- The globe in the dashboard: `images/earth-map.jpg` wraps the sphere and
  `vendor/three.min.js` draws it; the ports and the routes from Bandar Abbas are
  in the script at the foot of `irx-board.html`. Without WebGL, or without that
  map, the photograph `images/earth-globe.jpg` shows in its place.
- Seed data for the dashboard and the API: `irx-data.js`, read by both.
- The trade core's tables: `docs/migrations/001-row-storage.sql` (the case, its
  offers, the audit trail, the roles) and `002-auction.sql` (the reverse auction,
  its participants and its bids). They are the only definition of those tables: the
  server creates none of them, and a database without them keeps the trade core in
  memory and says so on `/irx-trade.html`. Running them is a controlled step of
  the owner's, on a dev database only:

  ```
  IRX_ENV=preview  IRX_MIGRATE=1  DATABASE_URL_DEV=…   (in the app's API keys)
  node tools/migrate.js        # explicit maintenance command; only after owner approval
  ```

  `tools/migrate.js` refuses unless the environment is `preview`, the string is
  `DATABASE_URL_DEV`, the database's fingerprint matches
  `IRX_DEV_DB_FINGERPRINT`, and `BACKUP_SIGNING_KEY` is set; it records each
  file's state (`applied`/`failed`/`held`) and never runs one twice.
- The deal's road and an offer's cost lines: `docs/migrations/004-deal-road.sql`
  adds `deals.road` (the side status, the reason a lost deal keeps, and the sealed
  history) and `offers.cost` (freight, insurance, packing, handling and documents
  beside the price). It is **queued, and held**: `tools/migrate.js` knows the
  file, and applies it only with `IRX_MIGRATE_COLUMNS=1` — a second key of the
  owner's, so a run he turned on for the tables never adds a column he did not ask
  for. `005-row-owner.sql` (`owner_id` on messages, contacts, tasks, requests and
  deals) is held by the same key. Until they run the stage is still written, and
  `/api/health` answers `"road":false`, `"cost":false` and `"owner":false` so no
  page claims the rest survives a restart.
- The deal's twenty stages, in one place: `shared/p1.js` (`STAGES`, `onRoad`,
  `advance`, `lose`, `seal`). The server (`server/actions.js`), the command
  center and `/irx-trade.html` use that one list; a record saved under an older
  name (`closed`, `shipping`, `negotiation`, …) opens on the step that name
  means.
- Comparing the offers on a case: `server/quote.js` (`compare`, `totalCost`,
  `comparable`), read by `/api/quote-compare?request=REQ-…` and shown on
  `/irx-trade.html`. It reads only, needs the owner's session, and chooses
  nobody: `choice` is always empty, because the decision is the owner's.
- **The money of a deal: `server/costing.js` and `server/costs.js`.** The engine
  holds the currency table (~75 ISO codes with their decimals), the amounts as
  integers of the currency's minor unit (never a float), the rates with their
  source, kind, moment and expiry, the conversion by a direct rate or through one
  middle currency with the whole path recorded, the line bases (fixed, per unit,
  per weight, per volume, per day, per hour, a percentage of the goods, per km),
  the three price states (estimated, verified, final offer), the allocation of a
  periodic cost whose shares add up to the whole, and the scenario that changes no
  official number. A cost that the delivery term in the price already covers (a
  freight line inside CIF) is shown as included and never added twice, and a line
  that cannot be converted leaves the total **without a number** and names what is
  missing. The deal's file is one record in `meta` (`irx:cost:<dealId>`), written
  with its audit line in one transaction, so it survives a restart today without a
  migration; the rates are `irx:rate:<id>` in the same table. Rights: `cost:read`,
  `cost:write`, `cost:verify`, `cost:final`, `margin:read`, `rate:read`,
  `rate:write` — a seller reads no cost, a trade operator writes a line but
  verifies none and sees no margin, the commission is the owner's own act, and the
  line's author is never its verifier.
- **Record-level access: `server/scope.js`.** A role's right says what it may do in a
  module, not which rows it may see. Two rights decide the rows — `records:all` and
  `records:own` — and one table says, for each list of the document, the field that
  names the person a row belongs to (`offers`, `auction_bids` and
  `auction_participants` carry their `supplierId`; the others carry nobody yet).
  `/api/state` and `/api/report` are built from the scoped document; a list whose
  rows carry no person is **refused** to a role without `records:all`, with the field
  and the reason, rather than shown whole (a leak) or empty (a lie); a role that may
  read no list is refused rather than given an empty company. `/api/action` checks
  `checkChange` before a change: a role without `records:all` may change only a row
  it owns, and only an action the scope table knows. An account has a `supplierId`
  (the one it was invited for), the session carries it, and the cookie never does.
  A supplier reads its own offers and never another supplier's. The owner's screens
  also take `page:owner` from the one table, on the server and not only in a link.
- The person a row belongs to: `docs/migrations/005-row-owner.sql` (proposed, **not
  queued**) adds `owner_id` to `messages`, `contacts`, `tasks`, `requests` and
  `deals`. `server/db.js` writes it only where the column is there, in the same
  transaction as the row, and reads it once at start-up; `/api/health` answers
  `"owner":false` until then, because the stamp is then in the document only and a
  restart loses it — the row is still safe (read by no scoped role), just not
  durable.
- **The representatives' network: `server/reps.js`.** One independent representative
  per person, country and region — no teams, no sub-representatives. A status walks
  one road (`registered → under_review → approved → active`, then `suspended` or
  `inactive` with its reason), and only an active representative is given a customer
  or a mission; a customer belongs to one representative, and taking one away needs
  its reason and keeps the history. The commission is the owner's own term. The record
  is one JSON value in `meta` (`irx:rep:<repId>`), written with its audit line in
  one transaction. Rights: `rep:read` / `rep:write` — the owner and the manager read
  the network, a representative reads its own record only (the session's `repId`, never
  one in the request), and a suspended or ended representative reads nothing of it.
  There is no panel page for it yet.
- Action rules: `server/actions.js` — one branch per action.
- The outbox, and the one rule that makes a restart safe: `server/outbox.js` holds
  the rules (one event one row, a wait that grows, five tries then `dead`, sent
  once) and `server/db.js` writes each row into the `outbox` table **in the same
  transaction as the message it carries**. It is switched on where the migration
  has made the table; `/api/health` answers `outbox.durable:false` where it has
  not, and then the queue is only in the process. `irx-db.html` shows it and has
  a **Try delivery now** button; the server also works it every minute once a
  channel is configured, and it never marks a message sent that no channel
  received.
- Tables: `server/db.js` (`SCHEMA`), one transaction per change: each row is
  written as an upsert on its own id, with a `rev` that moves forward on every
  write, and only the rows the change no longer holds are deleted.

See `REPORT.md` for what is built, what remains and what needs access.
The proposal of the next steps, with cost, dependencies and a test for each:
`docs/ROADMAP.md`.

## Publish: Netlify (the static site)

`netlify.toml` is ready: the site is built into `_site/` from an allowlist
(`node tools/publish-site.js`), so only the site's own files are uploaded. A file
that is not in that list — `docs/`, `tools/`, `server/`, `.github/`, the
Dockerfile — is never in `_site`, whatever its URL would be. The 404 rules in the
file are a second layer, not the first.

1. https://app.netlify.com/start → **Sign up with GitHub**.
2. **Add new site → Import an existing project → GitHub** →
   `behzadnikmanesh5-lgtm/irx`.
3. Build command: `node tools/publish-site.js`. Publish directory: `_site`.
   Branch: `main`.
4. Deploy; the site is at `https://<name>.netlify.app`, the dashboard at
   `.../irx-command.html`.

Every push to `main` redeploys, so editing `content.js` and pushing is the
whole workflow. Netlify serves files only: the API and the database stay on
Cloud Run through the `Dockerfile`.

## Publish: GitHub Pages (if its settings are available)

Pages serves the same allowlist: `.github/workflows/pages.yml` runs
`node tools/publish-site.js` and uploads `_site`, so the product pages, the
sitemap, `robots.txt`, the photos and the 3D library are all published, and no
document is.

1. `https://github.com/behzadnikmanesh5-lgtm/irx/settings/pages`.
2. **Build and deployment → Source: GitHub Actions**, then push to `main` (or run
   the workflow by hand).
3. `https://behzadnikmanesh5-lgtm.github.io/irx/`, dashboard
   `.../irx-command.html`.

Use one address as the site's own and point your domain there, not both: two
copies of the same pages split search results.

