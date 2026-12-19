# IRX — ROUND 45: FINAL INTEGRATION, CROSS-BROWSER VALIDATION & GAP CLOSURE — FINAL REPORT

Branch: `stage-b/verify`. Final code commit: `7c6a2d8` (rounds 44–45: `bf1a1fe`, `6b400fb`,
`a7bca15`, `6e33612`, `7553e5b`, `caeea15`, `93777d4`, `7c6a2d8`), and the documentation
commit under this file. Nothing was merged to `main`; no Deploy, no Preview publish, no real
migration, no Secret change, no cost, no real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with its number),
**Postgres** (executed against the disposable PostgreSQL 16.16 in CI), **Browser/Chrome** or
**Browser/Firefox** (executed in the real engine in CI, with the measured viewport),
**Code** (read in the tree, not executed), or **Owner** (needs the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50480149623`, job `155760239571` — success, 1m 23s, Node v22.24.0** on commit `7c6a2d8`
(run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50480149623).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check` (20), `matrix-count` (110 rows, 23 with a named test), `env-check` (32 names / 23 read) | passed | Run |
| `selftest` | **952 checks passed**, exit 0 | Run (unchanged tree since `aa479cb`; passed in this job) |
| `store-test` | exit 0 | Run |
| `http-test` | **799 checks passed**, exit 0 | Run |
| `stage-a-gap-test` | 15 checks passed | Run |
| `outbox-test` | 15 checks passed | Run |
| `offline-test` | 13 checks passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005, 30 tables from 001–003, the columns of 004/005, 46 tables in the schema) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases `irx_bk_live`/`irx_bk_dev` beside the test one, made and dropped in the job) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (one chain, a real restart, isolation, permissions) | **45 checks passed** | Postgres |
| `browser-test` | **195 checks passed**, Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800 | Browser/Chrome |
| `firefox-test` | **49 checks passed**, Firefox 162.0 headless, desktop and phone | Browser/Firefox |
| Artifact `browser-shots` | 18 files, 2,483,042 bytes, artifact ID `17306397295`, SHA256 `0b1dd9e55691c5ec7664de37beddbf8b67ee750c39e3dcbcebb1e6a13d27be81` | Run |

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. PostgreSQL: one chain, a real restart, and data that stays

**Executed on PostgreSQL 16.16 (`stage-b-pg-flow-test`, job `155760239571`, 45 checks):**
one database, migrations 001–005 run by the real command, then the real server on it.

- **The chain, API → DB → read back:** public supplier file → owner's question (needs_info) →
  supplier account (SUP-000002) invited for its file and signed in → supplier answers, owner
  approves → case with destination "DE", delivery place "Hamburg warehouse" and a structured
  cheque (CH-PGF-1) → supplier added → trade-core offer with a letter of credit → deal made on
  the chosen offer → negotiation opened, plain message not held, an e-mail message held then
  released once → contract frozen with its digest, accepted by the buyer and by the supplier's
  own account, agreed, archived with reason → document kept, read raw, verified → shipment
  booked simulated, an event without its flag refused 400, in_transit → customs → delivered
  (three recorded, one simulated) → commission due, one money event (same id twice 409),
  invoice drafted, issued and paid from the event, commission truth → daily summary (received
  30000, tax 3000, pass-through 1000, net 26000, outstanding 30000, invoiced 10000) →
  ticket opened, answered, closed with reason.
- **A real process restart** on the same database: the old process ends, a second starts on the
  same connection; the owner signs in again; then **every record is read again** — the case with
  its cheque, its supplier and its payment terms, the deal with `offerId`/`supplierId`/stage,
  the supplier file `approved` with its one answer, both negotiation messages and the release,
  the contract archived with its digest and both acceptances, the document and its raw bytes, the
  shipment `delivered` with three recorded and one simulated event, the ledger's due/collected/
  net/outstanding, the paid invoice with one payment, the closed ticket with its three messages,
  the daily summary again, and **the whole audit trail with one line for every step still in it**.
- **The deal's relations survive the restart:** the offer it was made on and its supplier are kept
  in the deal's `road` JSON payload (no new column, no DDL) and read back; an older row without
  them reads as "" (nothing guessed). A supplier's own account therefore still reads only the
  shipments of its own deal (1 of 1).
- **Isolation and permissions on the same data:** supplier refused the owner's roster, the
  collection ledger, the readiness reading, the document list and opening a case (403 each), and
  refused the owner's queue of answers (`/api/intake`) while reading its own answer on its own file
  (200); a sales account refused the roster and reading its own services and report (200); another
  account cannot archive a contract that is not its own; an anonymous caller refused records and
  readiness (401). The case, its offer, its deal and its audit line are rows of the tables
  themselves; the negotiation, contract, document and ticket are `meta` rows of the same database.
- **Readiness after the restart:** `ready:true`, storage `postgres`, six required checks passed.

**Backup and restore on a disposable PostgreSQL (job `155760239571`, 15 checks, `tools/backup-pg-test.js`):**
two databases of its own beside the test database, dropped in the job; a signed dump and its
validation; a row added without a new signature refused, a row added and re-checksummed with the
old signature refused, a changed checksum field refused, a file signed with another key refused;
without the signing key no dump is made; a restore removes an extra row and puts back the deleted
row and the `meta` JSON; a new connection reads the restored row and no JSON loss; the live
database counted before and after and its sentinel row the same. Every connection carries an
`error` listener and the databases drop `WITH (FORCE)`; any uncaught error is one concise line.

---

## 3. Real browsers and measured viewports

| Engine | Requested | Measured real inner viewport | Layout decided by measurement | Checks |
|---|---|---|---|---|
| Chrome 159.0.8154.58 (DevTools protocol) | phone 430×932, desktop 1280×800 | 430×932 and 1280×800 (phone screens=1 panels=2 kpiCols=2; desktop panels=9, kpiCols=5) | phone / desktop as requested | 195 passed |
| Firefox 162.0 headless (W3C WebDriver + geckodriver) | desktop 1280×800 | **1280×714** (desktop layout; panels=9, kpiCols=5, screens=2.21) | desktop, by measured width (> 760 px breakpoint) | 49 passed |
| Firefox 162.0 headless | phone 430×932 | **500×846** — the headless runner keeps a minimum window width; the requested 430 is measured at 500 | **mobile, by measured width** (≤ 760 px): panels=2, kpiCols=2, screens=1 | 49 passed (same run) |

- In Firefox the engine version is read from the W3C session capabilities (the user agent is the
  second way to ask), never guessed; the command page is loaded at the gate's RTL, measured and
  signed in; the twelve rooms render with their forms and no overflow (button-only pages — email,
  security, readiness — are measured by their buttons); the email page loads the inbox and the
  outbox state; the opportunities page ranks a real case; signing out is the button on the settings
  view, which ends the session and brings the server's gate back (reloaded, not a hash move).
- **Not available in this runner and NOT claimed:** Safari desktop (WebKit), a real Android device,
  a real iOS device. WebKit desktop was not run in rounds 44–45.

---

## 4. Mobile, RTL and LTR

- **Mobile-first:** the owner dashboard on the phone shows at most two vertical panels and two KPI
  columns and fits in one screen (measured in Chrome 430×932 and in Firefox at the measured
  500×846, screens=1); every visible control has a name and a target of 24 px or more.
- **English LTR and Persian RTL, separately:** English is asked for on purpose at the start of each
  Firefox suite (the page remembers the language left by the suite before) and its LTR check is then
  made on that window; the Persian switch makes the page RTL and the Persian phone checks follow on
  the same window in both engines.
- **No console error, no horizontal overflow** on the measured pages.

---

## 5. Pilot Readiness (reading of this process and its database)

- **Required — 6 of 6 pass on PostgreSQL (migrations 001–005, after the restart; asserted in
  `stage-b-pg-test` and `stage-b-pg-flow-test`):** `storage` (records in PostgreSQL),
  `tradeTables`, `ownerColumns`, `ownerIndexes` (5 of 5), `signIn` (owner sign-in configured),
  `auditTrail` (in the database). `ready:true`; the answer carries no connection string, host,
  password or record.
- **Advisory — 4, open (owner-gated or dependent on the host's key cards):**
  1. `secondFactor` — needs `OWNER_MFA_SECRET` (owner key). The identity suite exercises a second
     factor with a test secret for a manager account, not the owner's; on the host without the key
     the owner signs in with one password.
  2. `backupSigning` — needs `BACKUP_SIGNING_KEY` (owner key). The suites set it to sign the
     disposable dumps; on the host no backup is made and no restore accepted without it.
  3. `restoreSeparate` — needs `DATABASE_URL_DEV` (owner's dev branch) beside a live string. In a
     preview host the live connection is empty, so `separate()` is false; a restore is refused until
     the owner pastes the dev string.
  4. `outboxDurable` — on the disposable PostgreSQL with 001–005 the outbox rows are in the table
     and the flow test reads them after a restart; in memory they are kept in the process only; on
     the host it depends on `DATABASE_URL`.

---

## 6. The 321-item table of record (final counts)

The table of record is `docs/IRX-ROUND-43-RECONCILIATION-321.md` (all 321 numbered items, one
status each), **updated in round 45**: one row changed — **271** (partial → complete: the whole chain
on a real PostgreSQL, 45 checks, job `155760239571`); three rows keep their status and gain
stronger evidence (224: Firefox 162.0 in both measured sizes; 279: Firefox 162.0 at 1280×714 and
500×846; 272: the chain's persistence across the restart).

Method (unchanged): denominator **321** (the items of the approved master document); every item has
exactly one status; the count is taken from that 321-row table itself; percentage = rows ÷ 321, one
decimal.

| Status | Rows | Share |
|---|---|---|
| Complete | **191** | **59.5 %** |
| Partial | **105** | **32.7 %** |
| Not done | **22** | **6.9 %** |
| Owner decision | **3** | **0.9 %** |
| **Total** | **321** | **100.0 %** |

Changes since the round-40 recount (186/107/25/3): rounds 41–43 (34, 129, 130, 184, 256; 190/106/22/3)
and round 45 (271; 191/105/22/3). No other item changed; no closed item was reopened.

---

## 7. What remains (with the reason)

**Code-inspected only (no executed test for this part):** none claimed complete in rounds 44–45 is
code-only; every item above names its suite.

**Feasible technical work not done:**
- Items 16–22, 27–29 (market/ecosystem sections of the site; product pages exist, the market and
  taxonomy grouping does not), 39–41, 44 (negotiation/contract text filters done; image QR/logo scan
  not), 45 (TIFF/HEIC and body scan), 48–64 (acquisition engine prepared; no live collection),
  91–97, 110–111, 115, 120–122, 124, 133, 136–145, 148, 150, 152, 154, 163, 166, 168–169, 174–176,
  178, 183, 185–186, 188, 190–191, 195–196, 201–204, 208–209, 211, 214–215, 218–219, 224–226,
  229–235, 240–242, 248, 253–254, 258, 261, 263–264 — each needs a product or design decision,
  a key, or work outside this round; their per-row note is in the table of record.
- Item 130: the cheque is recorded on the case and the offer; the finance ledger and invoice do not
  record a cheque yet (owner decision on the finance model).
- One chain on PostgreSQL is now proven (item 271); the earlier HTTP-only memory chain stays.

**Tests not run (environment limits):**
- Safari desktop (WebKit), Firefox on a real device, Android, and WebKit desktop in rounds 44–45.
- Backup and restore against the owner's **real Dev branch**: the suite ran on two disposable
  databases beside the test one. The real run needs `DATABASE_URL_DEV` and the signing key (Owner).
- Preview publish / the 404 check stays unrun (publishing needs the owner's permission).
- Acquisition real collection stayed paused (OD-16/OD-19).

---

## 8. Decisions, keys and permissions needed from the owner (exactly)

1. **Owner keys:** `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET` (advisory
   `secondFactor`), `DATABASE_URL_DEV` (advisory `restoreSeparate` and the real backup/restore),
   `BACKUP_SIGNING_KEY` (advisory `backupSigning`), `TELEGRAM_BOT_TOKEN`,
   `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`, `SMTP_URL`, `AI_API_KEY`,
   `TRIPO_API_KEY`/`MESHY_API_KEY`.
2. **Publishing:** permission to publish the Preview and to Merge to `main`; the old preview link
   answered 404. No Deploy, no real migration, no Secret change were done.
3. **Business/legal (unchanged):** 25 % vs 30 % reward cap (OD-02), official sanctions source
   and its legal confirmation (M-66, 1.14), the contract's final legal text (2.12), the live market
   data source and licence (M-70/M-71), the representative agreement and payment policy
   (OD-14/OD-15), the minimum margin, the one-or-two-interfaces decision (M-87), and the anonymous
   negotiation room with its authority levels (M-55, M-78).
4. **Acquisition** stays paused until the owner restarts it.

---

## 9. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret change, no
  cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is from the job
  log named here.
- No new dependency (Firefox and geckodriver are the runner's own; WebDriver is called with the
  fetch Node already has), no DDL, no new environment variable, no new permission name.
