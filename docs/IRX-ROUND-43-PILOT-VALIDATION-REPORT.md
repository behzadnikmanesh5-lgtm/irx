# IRX — ROUND 43: REMAINING GAPS & OPERATIONAL PILOT VALIDATION — FINAL REPORT

Branch: `stage-b/verify`. Code commit: `aa479cb` (the views, the round-43 flow test, the
store and browser checks, the backup and restore suite on a disposable PostgreSQL and its
CI step; the earlier commits of this round are `ceae14d`, `6a82b0d` and `b416306`), and the
documentation commit under this file. Nothing was merged to `main`, no Deploy, no Preview
publish, no real migration, no Secret change, no cost, no real message or payment, and
Acquisition stayed paused.

Every statement below is one of: **Run** (an executed CI job with its number), **Browser**
(executed in real Chrome in CI), **Postgres** (executed against the disposable PostgreSQL
16.16 in CI), **Code** (read in the tree, not executed), or **Owner** (needs the owner's
decision or permission).

---

## 1. What round 43 changed (in the order the directive asked)

### 1.1 Security, data ownership, permissions and database stability

| # | Change | File | Evidence |
|---|---|---|---|
| 43.1 | **The real backup and restore on a disposable PostgreSQL**: two databases of this run's own (`irx_bk_live` and `irx_bk_dev`) beside the test database, dropped with the job; a signed dump and its validation; the six-part selftest (environments apart, database identity, dev backup, test row, restore, damaged file refused, live untouched); a row added without a new signature refused; a row added and re-checksummed with the old signature refused; a changed checksum field refused naming the checksum; a file signed with another key refused; without the signing key no dump is made; a restore removes an extra row and puts back the deleted row and the meta JSON; a **new connection** reads the restored row and the meta JSON and no extra row; the live database is counted before and after and keeps its sentinel row. | `tools/backup-pg-test.js` (new), `.github/workflows/ci.yml` (new step) | Run: `backup-pg` suite (see §2) |
| 43.2 | **Every connection of the backup test has an `error` listener, and the databases are dropped with `WITH (FORCE)`**: an idle pooled client closed by the server is an event, not an uncaught exception; the step fails with a concise line naming the refused check, never a dump of the socket. (The first run of the suite crashed on an uncaught pool-client error after the last check; the cause was found in the job log and closed this way.) | `tools/backup-pg-test.js` | Run: `backup-pg` suite (the crash was in job `155619088740`; the passing run is in §2) |
| 43.3 | **Account isolation and role permissions over HTTP in the pilot flow**: a supplier account is refused `/api/accounts`, the collection ledger, opening a case, `/api/services` and `/api/pilot-readiness` (403 each); a sales account is refused `/api/accounts` and reads `/api/services`; the manager account is invited with an authenticator, proves it, signs in with its code, and **another person** approves its service request (its own approval of its own request is refused 400); the awarded request is read by the owner and the manager and by no other account. | `tools/http-test.js` (`round43Test`) | Run: `http-test` (round 43 flow) |
| 43.4 | **The roster and the service road in memory**: an invited account is accepted, the roster names it with its role and active state and carries no salt, hash or TOTP secret; a role outside the table is refused; the service request walks draft → pending approval (the opener's own approval refused) → approved by another person → queued → sent → answered → compared (one answer, no choice made) → award without a reason refused → awarded; another representative reads none of it. | `tools/store-test.js` | Run: `store-test` exit 0 |
| 43.5 | **The service request's comparison and award are shown, not decided, in the page**: the compare answer lists rank, answer id, compared total and the reason; the page prints that the comparison chooses nobody and the award is the owner's. | `irx-command.html` (`VIEWS.services`) | Browser: the services view renders in both viewports |

No new permission name was added; `server/rbac.js` is unchanged, so the permission-to-route
test (`selftest`) still holds. No DDL, no new environment variable, no new dependency.

### 1.2 Workflows and half-finished modules (API → DB → UI)

| # | Change | File | Evidence |
|---|---|---|---|
| 43.6 | **Accounts view `users`** (was a phase-2 placeholder with roles that did not exist in the table): read `/api/accounts` (accounts, roles, second-factor list), invite an account (name, email, role from the server's role list), change a role, suspend or activate, remove, read the open sessions, end one session and end every session of an account — each write reloads its list; the server decides every rule. | `irx-command.html` | Browser: `roomsScenario` loads the roster from the server and shows the seeded owner account with no error; HTTP: `round43Test` |
| 43.7 | **Service requests view `services`** (the `freight` placeholder): load the requests, open one (kind from the server's list, title, case, origin, destination, quantity, unit, delivery term, deadline, currency, channel, providers), walk a step with its answer fields (provider, price, currency, unit, days, note), compare, approve and award with its reason; requests, answers and the award are shown; Persian and English labels. | `irx-command.html` | Browser: the view renders with no overflow in both viewports; API covered by `round43Test` and `store-test` |
| 43.8 | **Security view `security`** (was a phase-7 placeholder): loads `/api/pilot-readiness` and shows the security and recovery checks (`signIn`, `secondFactor`, `backupSigning`, `auditTrail`, `outboxDurable`, `restoreSeparate`) with their level and answer, the environment and storage, and the way to the accounts and the audit trail; no secret, no host, no record. | `irx-command.html` | Browser: the page reads the security checks from the server (`signIn`, `secondFactor` shown) with no error |
| 43.9 | **Navigation**: `services` sits under Logistics, `users` under Regional Representatives and `security` under Settings, each at phase 0; the `freight` and `shipments` placeholders are replaced by `services` and the existing `logistics` view (`shipments` is the logistics register). | `irx-command.html` | Browser: all twelve room views render |

Placeholders still identified as owner/phase-dependent (not hidden): `emailMgmt` (P5),
`opportunities`, `globalResearch`/`competitors`/`priceIntel`/`tradeData` (P4), `aiResearch`
and `aiAutomation` (P6), `aiSettings` (P6), `database` (P2), plus the anonymous negotiation
room (M-55, owner decision).

### 1.3 UI / mobile / desktop

| # | Change | File | Evidence |
|---|---|---|---|
| 43.10 | The three new views (`users`, `services`, `security`) are measured in real Chrome at the phone (430×932) and desktop (1280×800) sizes: forms present (users, services), the load buttons present, no horizontal overflow; the accounts, services and security pages load their server answer with no error row; the Persian switch is RTL with no overflow on the rooms page. | `tools/browser-test.js` (`roomsScenario`) | Browser: `browser-test` (see §2) |

### 1.4 Integrated tests and pilot preparation

| # | Change | File | Evidence |
|---|---|---|---|
| 43.11 | **One whole pilot trade over HTTP, end to end** (`round43Test`, memory server, port 8144): the supplier's public file → the owner's queue names it → the owner asks for more information and invites the supplier account linked to the file (with its supplier id) → the supplier answers and the file goes to review → the owner approves it → accounts are refused what is not theirs → the case is opened with its destination, delivery place and a structured cheque payment → the supplier is added and its offer is recorded with a letter of credit → the deal is made on the case and the chosen offer → the manager account (authenticator proved) opens a service request, the owner approves, queues, sends, two answers are recorded, the answers are compared on the request's basis and the award carries its reason → the negotiation opens and an email message is held until the owner releases it once → the contract is frozen with its digest, accepted by the buyer (owner) and by the supplier's own account, agreed and archived → the document of the deal is kept, read raw, verified and listed → the shipment is booked simulated, moves booked → in transit → customs → delivered (three recorded events) → the commission due is a term and the collection is recorded → the invoice is drafted, issued and paid from the event, and the commission truth reads the deal → the periodic finance summary reads received 30000, tax 3000, pass-through 1000, net 26000, outstanding 30000, invoiced 10000 for the day → the ticket is opened, answered and closed → the audit trail holds `deal.create` for the deal → the pilot readiness reading is not ready in memory, with the sign-in gate passed and the second-factor and backup-key checks open. | `tools/http-test.js` (`round43Test`, called after `round42Test`) | Run: `http-test` |
| 43.12 | **The same road in memory** (accounts roster, service request steps and comparison, award with and without its reason, scoped list) and the **backup and restore suite** as a real PostgreSQL test with its own CI step, as in 43.1. | `tools/store-test.js`, `tools/backup-pg-test.js`, `.github/workflows/ci.yml` | Run: `store-test`, `backup-pg` |
| 43.13 | **The pilot readiness reading, re-read**: in memory `ready:false` with the memory storage required check failing; on PostgreSQL with migrations 001–005 `ready:true` with the six required checks passed (asserted in the Stage B PG suite before and after the Restart, unchanged in this round); the advisory checks are what the key cards decide, and the real readiness blockers are named in §4. | `server/readiness.js` (unchanged), `server/index.js` | Run: `round43Test`, `stage-b-pg` (7c and after the Restart) |
| 43.14 | **All 321 items of the approved master document reconciled again**: one status per item, counted from the table itself (denominator 321, method and percentages in the file). | `docs/IRX-ROUND-43-RECONCILIATION-321.md` (new) | Code: the table and the five changed rows with their evidence |

### 1.5 The 321-item reconciliation in one line

Method: every one of the 321 items has exactly one status (complete, partial, not done, owner
decision); the count is taken from the 321-row table itself, not from an earlier summary;
percentage = rows ÷ 321, one decimal. Round 43 result: **190 complete (59.2%), 106 partial
(33.0%), 22 not done (6.9%), 3 owner decisions (0.9%)** — sum 321 and 100.0%. Five items
changed against the round-40 recount: 34 and 256 (not done → complete), 129 and 184 (partial
→ complete), 130 (not done → partial: the cheque is recorded on the case and the offer, not
in the finance ledger). The full table with the evidence of every row is in
`docs/IRX-ROUND-43-RECONCILIATION-321.md`.

---

## 2. Evidence actually run (CI)

- **Run** `50437086024`, job `155624207804`, commit `aa479cb` — **success**, 1m 19s, Node v22.24.0.
  - `selftest` **952** checks passed (exit 0)
  - `store-test` exit 0 (refusal, acceptance, repeat, counters, isolation, session rehydration, revocation, role change, expiry, outage, and the round-43 additions: the roster with no salt/hash/secret, a role outside the table refused, the service request road with the opener's own approval refused, the comparison with no choice, the award with its reason, and another representative reading none of it)
  - `http-test` **799** checks passed (exit 0) — 778 before this round, +21 for the round-43 chain (`round43Test`)
  - `stage-a-gap` **15**; `outbox` **15**; `offline` **13**
  - `stage-b-pg` **153** checks passed on PostgreSQL 16.16 (disposable; migrations 001–005 applied: 30 tables from 001 to 003, the columns of 004/005, 46 tables in the schema; real process restart, rollback, ownership, permissions, error paths)
  - `backup-pg` **15** checks passed on the disposable PostgreSQL (the two databases `irx_bk_live` and `irx_bk_dev` are made beside it and dropped in the job): the signed dump and its validation, the signature and checksum refusals, the restore with the meta JSON, the read on a new connection, and the live database counted before and after
  - `browser-test` **181** checks passed with `Chrome/159.0.8154.58`, phone 430×932 and desktop 1280×800 (169 before this round, +12 for the three views); artifact `browser-shots`: 14 files, 2,085,220 bytes, artifact ID `17287883521`, SHA256 `707a39043adf0cdf0567dba9355bf49bdc6e2a610f61cef98dcbe22f2f750938`
  - `migration-check` 20; `matrix-count` 110 rows (23 with a named test); `env-check` 32 names / 23 read; `pages`, `secret-scan`, `site-test`, `publish-site --check` all passed in the same job.
- **Failed runs of this round, kept for the record**: job `155616727557` (run `50434800853`), job `155619088740` (run `50435524531`) and job `155623309479` (run `50436812448`). What they found: the offer of the case must be the trade-core offer on the seeded supplier (`SUP-000002`, not `SUP-1`) for `deal-create` to find it; the ledger totals are read under `ledger.totals`; the deal stage comes back under `answer`; the two answers of a service request make `responses.length` 1 then 2; and the backup suite crashed after its last check on an uncaught error of a pool client whose connection was closed during cleanup — closed by an `error` listener on every connection, `DROP DATABASE … WITH (FORCE)`, and a concise line for any uncaught error or rejection.
- No new dependency; no DDL; no new environment variable; no new permission.

---

## 3. What remains, and which tests were not run

### 3.1 Feasible technical work not done in this round

- **The whole chain on one PostgreSQL run** is still pieces: the Stage B PG suite proves the
  records, the restart, rollback, ownership, permissions and the readiness reading on
  PostgreSQL, and the backup/restore suite proves dump/restore on its own disposable
  databases, but no single test walks the whole round-43 chain on PostgreSQL (item 271 stays
  partial).
- **Safari desktop, Firefox and Android** are not available in this CI (Chrome only); WebKit
  desktop and the Persian WebKit run are not in this round either.
- **Command page placeholders** that stay owner/phase-dependent: `emailMgmt`,
  `opportunities`, `globalResearch`, `competitors`, `priceIntel`, `tradeData`, `aiResearch`,
  `aiAutomation`, `aiSettings`, `database` (P2), and the anonymous negotiation room.
- **Item 130**: the cheque and its due date live on the case and the offer; the finance
  ledger and the invoice do not record a cheque yet.
- **Image body scan for QR/logo** (item 44/45) and the other image formats (TIFF/HEIC).
- **Owner's own device check** (1.16) on the phone.

### 3.2 Which tests were not run

- Safari desktop, Firefox, Android: not available in this environment; no claim is made.
- The backup and restore against the owner's **real Dev branch**: not run — the suite ran on
  two disposable databases beside the test one. That real run needs `DATABASE_URL_DEV` and
  the signing key (Owner, M-07).
- The real Preview publish / 404 check stays unrun: publishing needs the owner's permission.
- Acquisition real collection stays paused (OD-16/OD-19).

### 3.3 Owner decisions and permissions (exactly what is blocked)

1. **Dev connection string (`DATABASE_URL_DEV`) and the backup signing key
   (`BACKUP_SIGNING_KEY`)** — the real backup/restore against Dev, the six-part selftest on
   the real branch and `restoreSeparate` in the readiness reading stay owner-gated (M-07).
2. **Preview publish / real Deployment** — the old preview link answered 404; publishing
   needs the owner's permission. No Merge to `main`, no Deploy, no real migration, no Secret
   change, no new cost were done.
3. **Owner keys**: `OWNER_PASSWORD` / `OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`,
   `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`,
   `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY` (M-41…M-44, 2.3, 2.4, 3.6).
4. **Business/legal decisions (unchanged)**: the 25 % vs 30 % reward-cap conflict (OD-02),
   the official sanctions source and its legal confirmation (M-66, 1.14), the final legal
   text of the contract (2.12), the live market data source and licence (M-70/M-71), the
   representative agreement and payment policy details (OD-14/OD-15), the minimum margin,
   the one-or-two-interfaces decision (M-87), and the anonymous negotiation room with
   authority levels (M-55, M-78).
5. **Acquisition** stays paused until the owner restarts it.

---

## 4. Constraints kept in this round

- Commit and Push were made only to `stage-b/verify` (permission already given in round 41).
- No Merge to `main`, Deploy, Preview publish, real migration/DDL, Secret change, cost,
  external message, or real payment.
- No existing accepted round was reopened; no unrun test is claimed as passed; every number
  in §2 is from the job log of the run named there.
- No new dependency, no DDL, no new environment variable, no new permission name.
