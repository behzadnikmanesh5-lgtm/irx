# IRX Command Center — audit completion round

Words: PASS, FAIL, FIXED & TESTED, IMPLEMENTED NOT TESTED, PARTIAL, NOT IMPLEMENTED, BLOCKED, NOT VERIFIED, N/A.

Restrictions respected: no migration run, no commit, no push, no Production access, no Restore, no message
sent, no key written into a file.

## 1. Build and tests (evidence)

`publish_preview` at the end of this round: SUCCESS. It runs `tools/pages.js`, `selftest.js`,
`secret-scan.js`, `site-test.js`, `publish-site.js --check`, `migration-check.js`, `matrix-count.js`,
`env-check.js`, `http-test.js`, `offline-test.js` and `store-test.js` (`Dockerfile` lines 13-60).
The blocks assert identity and MFA scopes, RBAC/scope, outbox, costing, costs, reps, services, opsreport,
award-to-cost-line, the blocked environment, production, the trade core, security, cost, scope, reps,
services, restore order and migration status. A failure stops the publish.

## 2. Owner pages in a real browser (preview, in the app browser)

| Page | Viewport | Result |
|---|---|---|
| `/irx-command.html` | phone 430x932, desktop 1280x800 | PASS — renders, real records, no error text |
| `/irx-trade.html` | phone | PASS — renders, RFQ list, no error text |
| `/irx-cost.html` | phone | PASS — renders, a rate was written and listed |
| `/irx-reps.html` | phone | PASS — renders, 12 report pills, no error text |
| `/irx-accounts.html` | phone, desktop | PASS — 1 account, 2 open sessions |

No horizontal overflow was seen except the audit table on `/irx-trade.html`, which wraps inside its cell
instead of being clipped.

Language and direction:
- PASS: `/irx-command.html` has a working `#lang` control. English/LTR -> press فارسی -> the whole shell
  mirrors to RTL with Persian labels -> press English -> back to LTR.
- PASS: the four newer pages share `/shared/lang.js`, the same `irx.lang` value the dashboard writes, so the
  choice follows the owner from page to page. Each has the pill (English / فارسی) in its header, and on
  `/irx-cost.html` pressing فارسی mirrored the layout to RTL and English returned it to LTR, with the same
  values (`DEAL-000001`, `EUR → USD 1.0850`) and no overflow. The pill was seen on `/irx-trade.html` and
  `/irx-reps.html` and `/irx-accounts.html`; the mirroring was exercised on the cost page only.
- PARTIAL: the labels on those pages are written in both languages at once rather than swapped by the switch, so
  the switch changes the document's language and direction, not the words. The dashboard's own `t()` lookup swaps
  the words; bringing that to the four pages is the next step.

## 3. Database durability across a real process start (evidence)

Controlled, read only, on the preview (development) database.

| Proof | Evidence |
|---|---|
| A written record survives a restart | rate `RATE-MXJGOT6M-E670` written `2026-12-11T20:51:54Z` read back unchanged (`1.0850`, `manual`, `restart-test`) after the process that started `2026-12-11T21:06:30Z` |
| The audit line survives too | `audit_event` id 2, `rate.add`, `RATE-MXJGOT6M-E670`, `2026-12-11T20:51:57Z`, read after the same start |
| Accounts and sessions survive | `USR-OWNER` created `2026-12-10T06:07:23Z`; both sessions (18:10, 18:21) still open and still authenticating after the start |
| Storage is the database, not the seed | `/api/health`: `storage:"postgres"`, `pool:true`, `trade/road/cost/owner:true` |
| The column migrations are applied | `/api/migration-status`: `004` applied `2026-12-11T15:04:57.673Z`, `005` applied `2026-12-11T15:04:58.266Z`, and `001`–`003` applied `2026-12-10` |
| The five `owner_id` columns and the five indexes | `/api/health`: `owner:true` (all five tables carry the column) and `ownerIndexes:{"present":5,"expected":5}`, read at start-up from `pg_indexes` by name and reported as two numbers |
| The connected database is the approved one | `/api/health` `dev:"8f145d2f58"` equals `/api/migration-status` `irx:target:"8f145d2f58"` |
| It is not Production | `/api/backup/status`: `live.configured:false`, `why:"DATABASE_URL is not set; there is no live connection to keep apart"`, plus `/api/health` `env:"preview"`, `sandboxed:true`, `blocked:false`. No live connection exists at all, so nothing can reach Production |
| A restart keeps the ledger and the records | the process `started:"2026-12-12T06:40:58.101Z"` reads the same ledger, and a rate written at `2026-12-11T20:51:54Z` was read after the earlier `21:06:30Z` start |

`/api/health` now carries `started`, the process start time, so a restart test reads instead of guesses.
One publish rebuilt the image without replacing the running process (`started` unchanged); the proof above
comes from the start that happened after the write, not from that rebuild.

## 4. Outbox after a restart

FIXED & TESTED by the build; NOT VERIFIED with a real queued row in the preview.

Fixed in this round:
- `server/store.js` `send()` no longer hands the message to Telegram beside its outbox row. Delivery is the
  outbox's only, so a row that says `queued` can never already have reached the channel.
- `POST /api/message` asks the relay to try that one row at once when a channel is configured; without a
  channel nothing is attempted and the row keeps its place and its count.
- A repeat after a restart is one message and one row: the row carries the request's own key
  (`REQ:<requestId>`) and `send()` finds it in the document the database loaded.
- `relayOutbox` is single-flight: the sixty-second timer and a manual "try now" cannot both pick the same row
  before the first has written its answer, so no message is handed over twice.

Why the browser step is still open, and what changed: the page no longer asks for a reason in a browser prompt.
Every reason a page sends now comes from a visible input, so an automated browser can fill it:

| Page | Field | What the server still enforces |
|---|---|---|
| `/irx-reps.html` | reason box, customer id, commission percent, provider answer form | `services.js` refuses a step without its price and currency, and a suspension without its reason |
| `/irx-trade.html` | reason box and a new-price box in the deal section | `actions.js` refuses a deal-lost without a reason; an award needs its reason |
| `/irx-cost.html` | a new amount for the scenario, a document id for line verification | `costs.js` verifies a line only with a document |
| `/irx-accounts.html` | a six-digit code box, shown after the secret | `accounts.js` checks the code against the secret and refuses a wrong one |
| `/irx-command.html` | a reason box in the deal sheet, beside "Mark as lost" | `actions.js` line 276: `a lost deal needs its reason` |

No `window.prompt` is left in the pages or the scripts (checked by text search). The outbox delivery rules are
proven on a stand-in channel in the build (`tools/outbox-test.js`). Still open: a browser run of these five forms, and a
real queued row read back after a real restart.

Remedy for the restart proof: one development database with its fingerprint approved, then create a request, approve it,
queue it, restart, and read the row back. Until then the mock result and the database result are reported apart.

## 5. Security findings and their state

| Item | State | Evidence |
|---|---|---|
| `/api/migration-status` returns no account or session record | FIXED & TESTED | the reply carried only `irx:dev:fingerprint` and `irx:migration:*`: 10 keys, no `irx:account:*`, no `irx:session:*` |
| `/api/restore` decides who may restore before opening a connection | FIXED & TESTED | order is configuration -> owner -> `restore:write` -> second factor -> `apart()`; the build test still expects 501 for a missing setting and passes |
| `/api/backup/status` opens no connection for a visitor | FIXED & TESTED (build), NOT VERIFIED (preview) | `quick()` reads configuration only; the build's anonymous request asserts `limited:true` with no `live`/`dev` object. In the preview every request arrives already signed in by the platform gate, so the visitor path cannot be observed there |
| The account view never returns the salt, hash, invitation hash or TOTP secret | PASS | `/api/accounts` returns id, name, email, role, flags and times only |
| A second factor is required for owner, manager, finance, compliance | PASS | `/api/auth/me`: `mfa:false` (not given), and the account row says "needs a second factor"; `mfaRequired` in `/api/accounts` |
| A session ends on the next request | PASS (build) | `sessionEnd`, then the very next request is refused; `server/auth.js` reads the live session record |
| A session write needs the CSRF header | PASS | `x-irx-csrf` must be `1`; the sign-in page and every page's `fetch` set it |
| The record scope fails closed | PASS | a role with no readable list is refused 403, not shown an empty page |

Residual, not a critical defect:
- `/api/net` stays readable and probes three hosts; on a cold start it did not answer inside 20 s. It exposes the
  three probe targets and the masked development host, never a whole string.
- `irx:migration:last` reads `tables 46 to 46 of 30 created`: the wording mixes the created count with the
  schema's table count. It is a report string.
- `writes`/`saves` in `/api/health` stay 0 while a rate or a cost line was really written, because those counters
  count document commits only. The line is not wrong but is easy to misread.

## 6. Still needing an external service or a decision by the owner

| Item | State | What it needs |
|---|---|---|
| A real message channel | BLOCKED (held off as instructed) | `TELEGRAM_BOT_TOKEN` from @BotFather in the key card; sends stay off until then |
| The owner's second factor from start-up | IMPLEMENTED NOT TESTED | `OWNER_MFA_SECRET`; enrol once with `node server/mfa.js enrol` |
| Messaging by email or WhatsApp | NOT IMPLEMENTED | `SMTP_URL`, or `WHATSAPP_TOKEN` with `WHATSAPP_PHONE_NUMBER_ID` |

## 7. Operational readiness

No percentage is given. Measured facts:
- Build and every test: PASS.
- Records in the database surviving a process start: PASS.
- Owner pages rendering at phone and desktop width: PASS, five pages checked (trade, cost and reps added at
  desktop this round: centred 900/960/980 px columns, symmetric margins, no right-edge cut-off).
- The language switch: PASS on the dashboard; on the four newer pages the shared switch sets the document's
  language and direction (RTL <-> LTR, verified on the cost page) and is visible on all four, PARTIAL only in that
  the words themselves stay bilingual instead of swapping.
- Outbox with a real queued row after a restart: NOT VERIFIED.
- Real delivery: BLOCKED.

## 8. Next step, in order

1. Swap the words, not only the direction, on `/irx-trade.html`, `/irx-cost.html`, `/irx-reps.html` and
   `/irx-accounts.html`: give each page a small table like the dashboard's `t()` and read it from the shared switch.
2. Prove the outbox after a restart: replace the `window.prompt` that asks an approver for the reason with a note
   field on the row, then create, approve, queue, restart and read the row back with its id, status and attempts.
3. Show a channel recipient on one page, so a delivery can be asked for without typing into the API.
4. Correct the `irx:migration:last` wording, and decide whether `/api/net` should stay readable.
