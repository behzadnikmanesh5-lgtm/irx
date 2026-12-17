# IRX — FINAL IMPLEMENTATION ROADMAP

Companion to `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the authority). Task ids are new;
each names the register rows it closes.

This roadmap is **dependency-ordered**, not priority-ordered. A task appears where it can actually be
done, not where it would be nice to have. The critical path is in §10.

Legend: **Auto** = can be done without the owner · **Owner** = needs a decision, a secret, a database or
a legal input · **Cx** = L / M / H.

---

## Phase A — Critical security and data integrity

Nothing else starts until A1–A8 are closed. Each one is small, and each one is a precondition for
trusting anything built later.

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **A1** | Commit the working tree on a branch | 70 untracked files hold the security, pricing and representative layers; one device failure erases them | the whole tree | — | `git switch -c audit/2026-12 master`, commit in logical groups (server modules / pages / tools / docs), push | `git status` clean; `origin` has every file; `git log` shows the groups | Owner (commit) no — but confirm the branch name | L |
| **A2** | Production never falls back to memory | A database outage accepts writes that vanish; a broker sees sample data as real | `server/store.js:121-208`, `server/index.js:2279-2280` | A1 | In `environment().production`, a failed pool or an unreachable database **throws** and the process exits with a clear log; a preview may still fall back | A server started with an unreachable `DATABASE_URL` and `IRX_ENV=production` exits non-zero and serves nothing | Auto | S |
| **A3** | `reads()` fails closed | A live process with no password returns true for a stranger; `/api/backup/status` then hands out the full status | `server/index.js:144-150`, `:2004-2030` | A1 | Remove the `return !auth.enabled()` fallback when the environment is not explicitly open; add `refuses(req,res,"backup:read")` before the full status | `http-test`: a stranger gets 401 on every read route **and** `/api/backup/status` returns only the limited shape | Auto | S |
| **A4** | A blocked environment serves no records | `IRX_ENV` unset ⇒ storage blocked but app open as `owner` | `server/store.js:104-112`, `server/auth.js:276-283`, `server/index.js:554` | A3 | At the top of `handler`, if `store.environment().blocked`, allow only `/`, `/api/health` and the static site; refuse every other route with 503 and the reason | A server with `IRX_ENV` unset answers `/api/state` with 503 and `/` with 200 | Auto | S |
| **A5** | Persist `ownerId` without waiting for a migration | Row scoping is lost on restart on any database without the `005` column, so a seller reads nothing | `server/db.js:145-156`, `docs/migrations/005-row-owner.sql` | A1 | Preferred: carry `ownerId` inside the existing JSON payload per row (the `requests.note` pattern) and read it back. Alternative: get approval for `005` and run it | A restart keeps `ownerId` on a request, a deal, a task, a message and a contact; a `sales` account still reads only its own after a restart | Auto (payload) / **Owner** (DDL) | M |
| **A6** | Stop pruning rows out of the read window | The 500th+ request, the 81st message, the 501st contact is deleted on the next write | `server/db.js:255-294,953-971` | A1 | Remove `dropMissing`-by-window; delete only rows explicitly removed, by id, and add `truncated` to every capped read | A write after inserting 600 contacts leaves all 600 in the table; the page says when it shows a window | Auto | M |
| **A7** | One signed backup, restored into a separate database | There is no recoverable copy, and a restore has never run | `server/index.js:2004-2152`, `server/backup.js` | Owner sets the key and the dev string | Owner sets `BACKUP_SIGNING_KEY` and `DATABASE_URL_DEV`; engineering runs backup → tamper test → restore → verify counts | `/api/backup` returns a signed file; a tampered copy is refused; a restore into dev reproduces every count; the live database's counts are unchanged | **Owner** (2 secrets) | M |
| **A8** | Server start performs no DDL | `db.ensure()` creates 17 tables and adds 13 columns on every boot; the code comment claims the opposite | `server/store.js:150`, `server/db.js:7-37,163-212` | A1 | `ensure()` runs only when `IRX_SCHEMA_INIT=1` (an explicit maintenance flag) or creates `meta` alone; a missing expected table fails closed with the exact name | Start a server against a database with no tables and one with an unexpected table: both refuse to boot and name what is missing; no DDL ran | Auto | M |
| **A9** | Second real account, and the isolation refusals observed | No cross-account claim has ever been tested | `server/accounts.js`, `irx-accounts.html` | A5 | Invite a `sales` account bound to one supplier, sign in, record every 200/403 pair | A written matrix of eight route pairs, each with the observed status, in `docs/IRX-SECURITY-OWNERSHIP-AUDIT.md` | **Owner** (invitation) | S |
| **A10** | Five missing assertions | The last-built behaviours are the least covered: result mapping, quote denial, margin snapshot, commission history, commission-once | `tools/selftest.js`, `tools/store-test.js` | A1 | Five named assertions in the pure-rule suites, no server, no database | `node tools/selftest.js` and `node tools/store-test.js` pass and each new assertion is named in `docs/MATRIX-STATUS-REVIEW.md` | Auto | M |
| **A11** | CI on every push | Tests run only inside a Docker build, i.e. only when someone publishes | `.github/workflows/` | A1 | A workflow running `selftest`, `store-test`, `outbox-test`, `migration-check`, `env-check`, `publish-site --check`, `site-test`, `secret-scan`, `matrix-count` on `push` and `pull_request`; `http-test` and `offline-test` with an **empty** environment | A red check on a deliberately broken rule; a green check on the real tree | Auto | M |
| **A12** | Store caches stop going stale | Cost files, representatives and service requests are read once per process and never invalidated | `server/costs.js:158-173`, `server/reps.js:64-82`, `server/services.js:80-93` | A1 | Read through on every access, as `rateList()` already does; keep a per-record version to detect a conflict | Two processes writing the same cost file: the second is refused with a conflict, not a silent overwrite | Auto | M |
| **A13** | Close the two route gaps in the permission table | `/api/reps-summary` and `/api/backup/selftest/last` are outside `rbac.ROUTES` | `server/rbac.js:179-216` | A1 | Add both; extend the selftest that asserts every table row is a gate | The selftest covers every route that returns a record | Auto | S |
| **A14** | `trade` needs a second factor | It holds `records:all` and `records:write` with one password | `server/rbac.js:170-174` | A9 | Add `trade` to `SECOND_FACTOR`; document the enrolment | A `trade` account cannot activate without a proved authenticator | Auto | S |

---

## Phase B — Core trade workflows

The business cannot exist without a party on the other side. Phase B creates the two parties.

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **B1** | Buyer account and buyer-scoped case read | Today every record is typed by the owner on the buyer's behalf; a buyer cannot see its own case | new `server/buyers.js`, `server/scope.js` (`buyers` owner field), `server/index.js` (route), new `irx-buyer.html` | A5, A9 | A buyer record keyed to an account; `scope.OWNER.buyers = "buyerId"` (or `ownerId`); `/api/state` scoped; a buyer page reading only its own cases | A buyer signs in, sees exactly its own cases; a second buyer is refused with a named reason | Auto | H |
| **B2** | Supplier account and own-file status | A supplier cannot see whether its file is under review or needs information | `server/showcase.js`, `server/scope.js`, `server/index.js`, new `irx-supplier.html` | A5, A9 | Link an account to an intake id; a supplier reads its own file and its status; `needs_info` becomes answerable | A supplier signs in, sees its own file and answers a request for information | Auto | M |
| **B3** | Split supplier verification from product verification | One status cannot express "this company is qualified, these three of its five products are verified" | `server/showcase.js`, new product record, migration or payload | B2 | A supplier record (verified, level, expiry) and a product record per item per supplier | A qualified supplier with one verified and one submitted product, both readable | Auto | H |
| **B4** | Trade path on a request and a supplier | Domestic, export, import and global service are indistinguishable in the data | `server/request.js`, `server/db.js`, migration or payload | A5 | `path` enum validated at the edge, carried on the case and shown on every case page | A domestic case and an export case are labelled and filterable | Auto | M |
| **B5** | One case engine | Two engines can mint a case the other does not know | `server/actions.js:824-882`, `server/request.js` | A1 | `actions.ensureCase` delegates to `requestEngine.create`; remove the duplicate | Only one function creates a case; the selftest asserts it | Auto | M |
| **B6** | Service-provider registry | A forwarder, broker, insurer or inspector cannot be qualified once and reused | new `server/providers.js`, `server/services.js` | B2 | Provider record: country, capability kinds, licence, validity, contact, rating; a request names a provider id | A provider exists once, is used on two requests, and its licence expiry is visible | Auto | H |
| **B7** | Delivery-capability declaration | `costing.INCLUDED_BY` knows what a CIF price covers; no supplier says what it can really deliver | `server/showcase.js`, `server/costing.js` | B3 | `levels: ["EXW"…"DDP"]` per supplier and product, with certificates | A supplier declares CIF and the matching engine can find it by capability | Auto | M |
| **B8** | Duplicate detection across entities | One company can exist as a buyer, a supplier and a contact with three identities | `server/showcase.js:95-105`, `server/request.js:107-126`, new `server/dedupe.js` | B1, B2 | One check over name, normalised legal form, e-mail, phone and tax id | Three records of one company are reported as one, with the ids | Auto | M |
| **B9** | Company 360 view | Nobody can see one company's cases, contacts, deals and messages together | new page + `/api/company` | B1, B2, B8 | A read-only join by company id over existing records | One screen shows a company's whole relationship, scoped to the caller | Auto | M |
| **B10** | Request edit and status by the buyer | A buyer cannot correct a specification after submitting | `server/request.js`, `server/index.js` | B1 | Edit allowed while the case is before `validated`; every edit appends history | A buyer corrects a quantity and the case history shows both values | Auto | M |

---

## Phase C — AI and global acquisition

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **C1** | Persist AI usage and enforce a ceiling | Spend is passed in by the caller; no ledger, no cross-restart ceiling | `server/ai.js:69-94,237-247`, new usage record | A1 | One row per call (model, tokens, USD, actor, task); the gateway refuses past the ceiling | Ten calls are counted; the eleventh is refused with "the ceiling is reached" | Auto | M |
| **C2** | A decision record per AI answer | A broker cannot show why it recommended a supplier | `server/assistant.js`, `server/db.js` (`audit_event`) | C1 | One audit row per answer: prompt hash, model, tokens, cost, actor, task | `/api/audit` lists an AI answer with its model and cost | Auto | M |
| **C3** | Discovery-to-intake pipeline | Nothing finds a buyer or a supplier; nothing records discovered / reviewed / verified | new `server/acquisition.js`, intake queue | C1, B3 | A discovered company enters the queue as `discovered`; a person promotes it to `reviewed` or `verified`; discovery is never called verification | A company is discovered, appears in the queue, and is promoted with an audit row naming who promoted it | Auto | H |
| **C4** | Human review queue for model output | "The model drafts, the owner decides" is enforced only by writing nothing | `server/assistant.js`, new queue | C2 | A draft is stored with the question, the answer and the model; the owner accepts or rejects | An answer is stored, then accepted, with both actions audited | Auto | M |
| **C5** | One controlled model call | No adapter has ever been called with a real key | `server/ai.js`, provider adapters | **Owner** sets a key with a low ceiling | One call with a hard budget, recorded end to end | The call is in the usage ledger and the audit trail; the answer is returned | **Owner** (key) | S |
| **C6** | Per-account AI quota | One account can spend the owner's key and block the public form for its address | `server/index.js:223-236,1492-1525` | A1 | Separate counters per account and per route | Two accounts hit their own limits independently | Auto | S |

---

## Phase D — Representatives, commission and financial controls

The ten approved commercial rules live here. **Nothing in this phase exists.**
It also contains the money-received model every later phase depends on.

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **D1** | **Collection record** — money actually received | Every compensation rule is gated on collection, and no collection exists | new `server/payments.js`, record shape, `/api/payments` | A1, A7 | A payment against a deal: amount, currency, method, date, evidence reference, part or full; derived balance; refund and chargeback as their own rows | A deal records a 40% receipt; the balance is computed; a refund reduces it; every row is audited | Auto | H |
| **D2** | Net-collectable commission | "Net" excludes tax, refunds, chargebacks and pass-throughs; none of that is modelled | `server/costs.js`, D1 | D1 | Net = collected − tax − refunds − chargebacks − pass-through, computed and shown with its parts | A commission of 1 000 with a 100 refund yields 900 net, itemised | Auto | M |
| **D3** | Attribution record | Nothing links a representative to a *buyer* or *supplier* introduction | `server/reps.js` | B1, B2 | Introduction record: party type, party id, approver, approval date, evidence | An introduction of a buyer and one of a supplier both exist, each with an approver | Auto | M |
| **D4** | 180-day protection | The approved window does not exist | `server/reps.js` (D3) | D3 | `expiresAt = approvedAt + 180 days`; a derived `protected` flag; expiry cancels the *claim* and erases no record | On day 179 the attribution is protected; on day 181 it is expired and every record is still readable | Auto | S |
| **D5** | Reward engine with the 15 / 15 / 25 caps | No approved commercial rule has an implementation | new `server/rewards.js` | D1, D2, D3 | Buyer 15% and supplier 15% of net collected commission; combined capped at 25% whether one representative or two; the cap applies to the computed total | A 10 000 collected commission with two representatives: 1 500 + 1 500 = 3 000, over the 25% cap, so 2 500 is payable and the calculation shows the arithmetic and the cap | Auto | H |
| **D6** | Reward states | Estimated, confirmed and payable are not distinguished | `server/rewards.js` | D5 | Three states with named transitions; only a confirmed-and-approved reward is payable | An estimated reward cannot be marked paid without collection and approval | Auto | M |
| **D7** | Owner payment approval and settlement | No approval and no settlement record; nothing prevents a direct payment | `server/rewards.js`, `/api/rewards` | D6 | Owner-only approval with the second factor; a settlement record naming method and date; **no** path from a buyer, supplier or provider to a representative | A reward is approved and settled, and the audit names the approver and the evidence | Auto | M |
| **D8** | Effective-dated commission terms | The term is overwritten in place, so a past period cannot be recomputed | `server/reps.js:332-363` | D3 | Terms carry `from` and `to`; a period is computed with the term in force at its time | Two terms exist; a period before the second uses the first | Auto | M |
| **D9** | Service-provider reward band | 10–15% of divisible net service income does not exist | `server/rewards.js`, `server/services.js` | D1, D5 | Divisible net service income per request; a band per provider with the chosen rate recorded | An awarded service request yields a reward inside the band, with the rate recorded | Auto | M |
| **D10** | Allocation between two representatives | No agreed split and no cap arbitration | `server/rewards.js` | D5 | Allocation record: both ids, shares, the owner's approval; the cap applies to the sum | Two representatives on one deal split 25% per an approved allocation | Auto | M |
| **D11** | Attribution dispute | An attribution cannot be contested | `server/reps.js` | D3 | A dispute state with a resolution, a reason and an audit row | A disputed attribution is held, then resolved by the owner with a reason | Auto | M |
| **D12** | Two commission models reconciled | `deals.commission` and the cost line can disagree | `server/report.js`, `server/costs.js` | D2 | The cost file is the record; `report.js` reads it; `deals.commission` becomes derived or is removed | The report's commission equals the cost file's commission for every deal | Auto | M |
| **D13** | Commission line gets its own approval | The one revenue line is written already verified by its author | `server/costs.js:490-538` | A10 | Keep the owner-only privilege; record an explicit approval step, or state the exception in the rule and in the UI | The commission line shows who set it and who approved it | Auto | S |
| **D14** | Owner-configurable minimum margin | Only "below cost" is refused; any margin above zero passes | `server/costing.js:487-500` | A1 | A minimum-margin setting on the install, checked in `marginOf`, recorded in the offer snapshot | An offer below the configured minimum is refused, naming the minimum | **Owner** (value) | S |
| **D15** | Receipts dashboard | No received/outstanding view can exist without D1 | `server/report.js`, page | D1 | Received, outstanding, overdue and refunded, per deal and per period | The owner sees what has been collected and what has not | Auto | M |

---

## Phase E — Document Center and controlled disclosure

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **E1** | Private upload | No document capability exists at all | new `server/documents.js`, storage bucket | A1, **Owner** (storage) | Multipart with a hard size cap, an extension and MIME allow-list, a content sniff, a random stored name, no path from the user, stored outside the repository | A PDF uploads, is stored under a random name, and no URL from the user reaches the filesystem | **Owner** (bucket) | H |
| **E2** | Document access control | Nothing to scope yet | `server/documents.js`, `server/scope.js` | E1 | A document belongs to a case or a deal; a read is allowed only to a caller who may read that case | A seller uploads a document to a case it owns and a second seller cannot open it | Auto | M |
| **E3** | Authorized download | — | `server/index.js` | E2 | A route with a permission, a scope check and `no-store`; no directory listing, no predictable name | A download with the wrong session is 403 and names the permission | Auto | M |
| **E4** | Versions and expiry | A certificate has no validity, so an expired licence looks current | `server/documents.js` | E2 | A version chain, `validUntil`, an expiry warning on the deal and in the report | A document supersedes another; an expired one is flagged | Auto | M |
| **E5** | Verification resolves a document | A cost line is "verified" against an arbitrary string | `server/costs.js:406-452` | E2 | `documentId` must resolve, belong to the same case, and have been uploaded by another account | A fabricated id is refused; a real one is accepted and linked | Auto | M |
| **E6** | Contract room | No contract lifecycle | `server/documents.js`, new records | E4 | Draft → final version → both parties' acceptance → archive; IRX never signs for a party | A contract has two versions and two acceptance records | **Owner** (legal text) | H |
| **E7** | Disclosure record | Nothing says what was revealed to whom | `server/documents.js`, `server/scope.js` | E2 | A disclosure entry per case: what, to whom, when, approved by whom; the alias that stood in before it | A supplier's identity is revealed with a recorded approval, and the earlier alias remains in history | Auto | M |

---

## Phase F — Dashboards, mobile UX and frontend integration

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **F1** | One dashboard, three retired | Three owner dashboards are served; the oldest is a fixed 1400 px canvas that scrolls sideways on a phone | `irx.js`, `irx-board.html`, `irx-command.html`, `server/index.js:49-50` | A1 | Keep `irx-command.html`; redirect the other two; delete nothing from history (git keeps it) | One dashboard URL; `grep` finds no link to the retired two | Auto | M |
| **F2** | Mobile measurement for this tree | The 2.3-screen figure predates the newest UI | the six owner pages | F1 | Measure every owner page at 430×932 and 1280: horizontal overflow, total height, tap-target size | A table of measurements; no horizontal overflow anywhere; ≤ 2 cards per row on a phone | Auto | M |
| **F3** | Phone layout of the command center | ≈2.3 screens against a ≤2 requirement | `irx-command.html` (phone breakpoint) | F2 | Compress the KPI and quick-action blocks on the small breakpoint | Measured ≤ 2 screens at 430×932, re-measured and recorded | Auto | M |
| **F4** | Role-specific views | Six roles have no page | new pages, `server/index.js` | B1, B2 | One page per role reading only its scoped document, with its own navigation | Each role signs in and lands on its own page with no link to another's | Auto | H |
| **F5** | One request helper per page | Each page has its own `ask()` with its own error text and no loading state | all pages | F1 | One shared helper: loading, empty, error and retry states | A failed request shows a retry; a slow one shows a loading state, on every page | Auto | M |
| **F6** | Accessibility pass | No audit of focus order, contrast, labels or keyboard path | all pages | F4 | One pass with fixes: `aria-label` on icon buttons, focus visible, contrast ≥ 4.5:1, keyboard path | A keyboard-only walk through the command center completes a task | Auto | M |
| **F7** | Language completeness | Only part of the words swap; some views mix both languages | `shared/lang.js`, every page | F5 | One dictionary per page; a check that no raw key renders | Every page renders entirely in one language after a switch | Auto | M |

---

## Phase G — Communication, meetings and global services

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **G1** | E-mail through the outbox | E-mail is mandatory and nothing reads `SMTP_URL` | new `server/mail.js`, `server/outbox.js` | **Owner** (SMTP) | One sender registered as an outbox channel, so delivery keeps one-row-per-message, retry and dead-letter | The owner receives a real message, and the row reads `sent` with a reference | **Owner** (service) | M |
| **G2** | Invitations and security notices by mail | An invitation is passed by hand today | `server/accounts.js` | G1 | Invitation, role change and password change each send one message | An invited person receives the link and completes enrolment alone | Auto | M |
| **G3** | Threads and attachments | No thread, no attachment, no reply from a record | `server/index.js` messages routes, `messages` table | E3 | A thread has a case link; an attachment is a document id from E2 | A conversation with an attachment is readable by both permitted parties | Auto | M |
| **G4** | Support centre | No ticket exists | new `server/tickets.js` | G3 | Ticket with priority, owner, deadline, status and escalation; a public complaint form | A request becomes a ticket, is answered, and its deadline is visible | Auto | M |
| **G5** | One real channel delivered | No message has ever been delivered | `server/telegram.js` | **Owner** (token) | Configure the bot; send one internal test message to the owner only | The outbox row reads `sent` and the message arrives | **Owner** (token) | S |
| **G6** | Channel honesty | WhatsApp and Instagram are listed with a status and have no module | `server/index.js:393-438` | — | Implement, or remove from the status panel | No channel is listed as configured unless a module can send on it | Auto | S |
| **G7** | Meeting room, scheduler, live translation | Do not exist | new module | G3, **Owner** (service) | An outside service; a room with an owner lock; live subtitles | Two devices in a room; the owner can close it | **Owner** (service) | H |

---

## Phase H — Infrastructure, reliability and performance

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **H1** | Structured logging and a request id | Failures are `console.error` inside one container | `server/index.js` | A2 | JSON logs carrying a request id through the whole handler; one error channel that reaches the owner | One failed request is traceable end to end by its id | Auto | M |
| **H2** | Health that can fail | `/api/health` reports mode but checks nothing | `server/index.js:632-677` | A2 | A dependency block: database reachable, expected schema present, migrations recorded; 503 when a critical one is down | Stopping the database turns health to 503 | Auto | M |
| **H3** | Scheduled backup to off-site storage | No copy exists off the container | `server/backup.js`, a scheduled job | A7 | A daily signed dump written to storage, with the last success visible on the health page | Three days of dumps exist and the health page names the latest | Auto | M |
| **H4** | Point-in-time recovery | One database is the only truth | provider configuration | A7 | Enable the provider's PITR and record the restore drill | A restore to a chosen minute succeeds in a drill | **Owner** (provider) | M |
| **H5** | Retire the second repository | `../irx` is a divergent copy with no tests | `../irx` | A1 | Archive it, or make it generated from `.` | One repository is the source; the other is read-only or regenerated | **Owner** (decision) | M |
| **H6** | One canonical publish surface | Three surfaces with three protection levels | `netlify.toml`, `.github/workflows/pages.yml`, `tools/publish-site.js` | H5 | One surface serves the app; the others redirect or are removed | One address serves the site; the others are redirects | Auto | M |
| **H7** | Bounded load test | No measurement of where the full-document write breaks | a copy of the database | A6 | A load test against a **copy**: time per write as rows grow; the point of failure recorded | A table of write latency against row count, with the ceiling named | Auto | M |
| **H8** | Row-level writes | The full-document rewrite is the scaling wall | `server/store.js`, `server/db.js` | A6, A12 | Write only the rows a change touched; use the existing `rev` column as the optimistic lock | A change to one row issues one `update`; two writers of different rows both succeed | Auto | H |
| **H9** | Denial and export auditing | A refused read and a CSV export leave no trace | `server/index.js` | A3 | One audit row for a 403 and one for an export, with the actor and the route | A refused read appears in `/api/audit` | Auto | M |

---

## Phase I — Legal, compliance and operational launch preparation

**None of this can be discharged by software.** Every item needs a qualified person, and the software
work that follows is only the recording of their answer.

| Task | Objective | Why | Files | Depends | Req. work | Acceptance | Auto/Owner | Cx |
|---|---|---|---|---|---|---|---|---|
| **I1** | Terms, privacy, data processing | Nobody can be onboarded lawfully | `docs/legal/`, pages | — | Drafted by a lawyer; published; accepted with a version and a timestamp | A user accepts a versioned document and the acceptance is recorded | **Owner** (legal) | M |
| **I2** | Sanctions and restricted-party screening | Only a weapons keyword list exists, and the product says so | new screening integration | I1, **Owner** (source) | A licensed source called before an introduction, with the answer recorded | A company is screened, the result is stored, and a match blocks the introduction | **Owner** (source) | H |
| **I3** | Export-control classification | No dual-use check, no destination control | product record | B3, I2 | A classification per product and a rule per destination | A restricted destination is refused with the reason | **Owner** (legal) | H |
| **I4** | KYC of both parties | A broker of cross-border goods with no identity verification | new records | B1, B2 | Identity evidence per company with a verification state and an expiry | A company is verified with evidence and the state is visible before introduction | **Owner** (legal) | H |
| **I5** | Retention and erasure | No retention schedule, no erasure tooling | `server/` | I1 | A retention table per record type; erasure by record id with an audit row; export on request | Erasing one person's data leaves the audit row and removes the records | Auto | M |
| **I6** | Cross-border money opinion | Iran-origin trade, settlement currency, permitted counterparties — none of it reviewed | — | — | A written legal opinion | The opinion names the permitted structures and the prohibited ones | **Owner** (legal) | H |
| **I7** | Complaint and dispute mechanism | No route and no record | `server/tickets.js` | G4 | A complaint route with an owner, a deadline and an audit trail | A complaint is raised, tracked and closed with a reason | Auto | M |
| **I8** | Incident runbook rehearsed | Runbooks exist but no incident has been rehearsed | `docs/DISASTER-RECOVERY-RUNBOOK.md` | A7 | One tabletop plus one real restore drill, timed and written down | A written drill report with the measured recovery time | Auto | M |

---

## 10. The critical path

The smallest set of unresolved tasks that must be closed before IRX can safely take **one real
transaction**. Nineteen tasks, in this order:

```
A1 commit ─┬─ A2 no memory fallback ─┐
           ├─ A3 reads fail closed ──┤
           ├─ A4 blocked env closed ─┤
           ├─ A5 ownerId persists ───┼─→ A9 second account + observed refusals
           ├─ A6 no window pruning ──┤
           ├─ A8 no startup DDL ─────┘
           └─ A10 five assertions ──→ A11 CI green

A7 backup + restore ─────────────────→ (gate for everything that changes data)

A9 ─→ B1 buyer account ──┐
                          ├─→ B3 supplier/product split ─→ E1 upload ─→ E2 scope ─→ E5 verification
A9 ─→ B2 supplier account ┘

D1 collection record ─→ D2 net commission ─→ D5 reward engine (15/15/25) ─→ D7 owner approval

Critical path length: A1 → A5 → A9 → B1 → D1 → D5 → D7
```

**The single longest chain is: commit → persist ownership → prove isolation → buyer account → collection
record → reward engine → owner approval.** Seven tasks, no shortcuts, and the last three are the ones
the approved commercial model is built on.

### 10.1 Launch blockers, separated from post-launch features

**Launch blockers (19).** A1, A2, A3, A4, A5, A6, A7, A8, A9, A10, A11, B1, B2, B5, D1, D2, D5, D7, E1.

**Required soon after launch, not before (11).** B3, B4, B6, B7, B8, B9, D3, D4, D8, E2, E5.

**Can wait indefinitely (17).** C3, C4, D9, D10, D11, D14, E4, E6, E7, F4, F6, G3, G4, G7, H7, H8, I3.

The point of this split: **IRX can start a controlled pilot without a matching engine, without an
academy, without meetings, without a Document Center beyond one scoped upload, and without the full
reward network.** It cannot start without parties, collection, and a recoverable backup.

### 10.2 Why not "finish everything first"

Because the reward network (Phase D) is worth nothing until money is collected, and money cannot be
collected until there are two parties — and both parties can be onboarded by hand for a pilot. The
honest order is: make it safe, make it recoverable, put a real buyer and a real supplier in front of
it, record one payment, then compute one reward. That is a pilot. Everything else is scale.

---

## 11. Effort, by phase

| Phase | Tasks | L | M | H | Blocks launch |
|---|---|---|---|---|---|
| A Security and data integrity | 14 | 2 | 9 | 0 | Yes (11 of 14) |
| B Core trade workflows | 10 | 0 | 7 | 3 | Yes (B1, B2, B5) |
| C AI and acquisition | 6 | 0 | 5 | 1 | No |
| D Representatives and finance | 15 | 0 | 11 | 4 | Yes (D1, D2, D5, D7) |
| E Documents | 7 | 0 | 5 | 2 | Yes (E1) |
| F Dashboards and mobile | 7 | 0 | 6 | 1 | No |
| G Communication | 7 | 0 | 5 | 2 | No |
| H Infrastructure | 9 | 0 | 8 | 1 | Partly (H1, H2, H3) |
| I Legal and compliance | 8 | 0 | 3 | 5 | Yes, before any real transaction |
| **Total** | **83** | **2** | **59** | **19** | — |

Nineteen high-complexity tasks, none of them in the security phase. That is the shape of the problem:
the platform is safe to *fix*; it is expensive to *complete*.
