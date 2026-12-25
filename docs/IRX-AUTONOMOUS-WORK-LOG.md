# IRX — AUTONOMOUS WORK LOG

Owner directive: secure revenue-ready pilot, autonomous execution. This file records what
was changed in this round, with the evidence level of each item. It does not replace
`docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the audit of record); it logs the
work done since that audit.

**None of the changes below was executed.** No server was started, no test was run, no build
was performed, no migration or database was touched, nothing was committed, pushed or
deployed. Every item is **Code Inspected**: it was written by reading the code and the tests
that guard it. A build and one run of the ten suites are still owed before any of it is called
verified.

**Correction of the previous entry's count.** The previous answer said "6 files changed". The
real list of the previous round is **seven code/test files** — four tracked and modified
(`server/index.js`, `server/store.js`, `tools/selftest.js`, `tools/http-test.js`) and three
untracked and modified (`server/costs.js`, `server/reps.js`, `server/services.js`) — plus two
documents (`docs/IRX-AUTONOMOUS-WORK-LOG.md` new, `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md`
annotated). `git diff` shows only the tracked four; the other three do not appear in a diff
because they are untracked.

## 0. Round 2 — the live process with no database, closed for every change

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 8 | D3-17 (P0) | A live process (`IRX_ENV=production`) with no database accepts **no change**: every mutating entry point of the store returns `{ ok:false, status:503, storage:true, error:"IRX_ENV is production and there is no database: no change is accepted…" }` and leaves the document as it was. One wrapper, `guarded()`, is applied at the module's own export table, so no route can forget it. | `server/store.js` (`storageRefusal()`, `guarded()`, `module.exports`) | Code inspected; guard: `productionNoDbTest()` |
| 9 | D3-17 (P0) | A live process with no database still **reads** the sample records (the owner signs in and the page says `storage: memory`, `pool: false`), so the state is visible and visibly not durable. Sessions may still be opened in this process; no business record is written. | `server/store.js` (same guard; `sessionStart`, `accountSignin` and the reads are not wrapped) | Code inspected; guards: `productionNoDbTest()` |
| 10 | D3-17 (P0, test) | New HTTP guard, `productionNoDbTest()`: a production process with no `DATABASE_URL`. Asserts the health answer says memory and no pool; the owner reads the sample state; eight writes (`/api/action` twice, `/api/message`, `/api/rates`, `/api/cost`, `/api/reps`, `/api/services`, `/api/public/rfq`) each answer **503**, `ok:false`, `storage:true` and name "no database"; the seed reset answers **403 closed**; and no refused change moved the document version. | `tools/http-test.js` (new function; called after `productionCutTest()`) | Test written, **not run** |
| 11 | D3-17 (P0) | Two routes that mapped every refusal to 400 now answer **503** when the refusal is a storage refusal: `/api/public/rfq` and `/api/message`. | `server/index.js` (the two `sendJSON` refusal lines) | Code inspected |
| 12 | — (test) | The HTTP suite's main run is now a **preview** with no database of its own: memory is written only in a non-production process. The live-process rule ("the seed reset is refused with 403 and closed") moved out of `main()` into `productionNoDbTest()`. | `tools/http-test.js` (`main()` `IRX_ENV`; the removed live-reset block) | Code inspected; **not run** |

What the second guard proves, and what it does not: it proves the refusals at the HTTP edge for
the writes that exist. It does not prove database durability — no database is opened by any of
these tests, and that stays blocked on the owner (OA-2, OA-3).

## 0.1 Revenue core, first slice — the reward engine as rules

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 13 | D6-01, D6-02, D6-06 (new) | The reward engine, as pure rules: 15% buyer and 15% supplier of the net collected commission; the combined cap of 25% on the total, whether one representative introduced both sides or two introduced one each; the service band 10–15% of the divisible net service income at the rate IRX recorded; the basis net of tax, refunds, chargebacks and pass-through; three separate states (estimated, confirmed, payable) with `payable` only when collected and owner-approved; 180-day attribution protection from the approval date; the same collected income rewarded once. Integer minor units, basis points, rounding down once, remainder given out one minor unit at a time. | `server/rewards.js` (new) | Code inspected; 15 assertions in `tools/selftest.js`, **not run** |
| 14 | D6-01 (new, test) | The assertions: 15% each side; cap 25% for two and for one; net of deductions; deduction above collection refused; estimated vs confirmed vs payable; day 180 inside and day 181 outside; a repeated income id is not rewarded twice; a service rate inside and outside the band; an introduction without evidence refused; an odd capped total adds up to the cent. | `tools/selftest.js` (end of file, before the failure summary) | Written, **not run** |

Not yet connected: the engine is not wired to a stored collection record, because no collection
ledger exists (step B) and no payment has ever been received. **No money, no payment, no
payout.** The engine computes what IRX would pay from a collection the owner records.

## 0.2 Revenue core, second slice — the collection ledger and its reward

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 15 | D8-01 (new) | The collection ledger: one record per deal in `meta` (`irx:collect:<dealId>`), the same shape as the cost file. The commission due is a **term** (owner/finance/manager) and never money: `collected` stays zero until a collection event is recorded. A collection event names its own id, date, receipt reference, contract version and the account that recorded it; tax and pass-through are kept apart from the net; a refund or a chargeback is its own event and can never take away more than was collected and kept; the settle state is computed (uncollected, partial, settled). The same event id twice is refused (duplicate), never counted twice. | `server/collections.js` (new) | Code inspected; 13 assertions in `tools/selftest.js`, **not run** |
| 16 | D6-01, D8-01 | The reward engine is joined to the ledger: `collections.incomeOf` hands the reward only the money actually collected (with refunds and chargebacks), and `store.collectionReward` checks every attribution against the representative registry (unknown, suspended or inactive is refused) before `rewards.reward`. | `server/store.js` (`collectionRead`, `collectionDue`, `collectionEvent`, `collectionReward`) | Code inspected; assertions in `tools/selftest.js` |
| 17 | D8-01 | The route `/api/collections`: `GET ?deal=` (cost:read) and `POST` with `action` due / collect / refund / chargeback / reward (cost:write, owner session + second factor when set). A duplicate event is 409; nothing is paid. | `server/index.js`, `server/rbac.js` (`ROUTES` two rows) | Code inspected; **no HTTP guard written yet** |

Not yet done: **buyer and supplier accounts**, the **Document Center**, the owner dashboard
panel for the ledger, and the synthetic end-to-end trade. The ledger has no UI and no HTTP
assertion yet; it is a module, a route and pure assertions.

## 0.3 BUILD VERIFIED — the Docker build ran and passed

`publish_preview` built the `Dockerfile` and every `RUN` step passed:
`tools/pages.js`, `tools/selftest.js`, `tools/secret-scan.js`, `tools/site-test.js`,
`tools/publish-site.js --check`, `tools/migration-check.js`, `tools/matrix-count.js`,
`tools/env-check.js`, `tools/http-test.js`, `tools/offline-test.js`,
`tools/store-test.js`, `tools/outbox-test.js`. The preview link answered
`https://bazaar-export-8a2u--preview.freemilk.app`. **Build Verified**; still **not**
Runtime Verified (no page was opened and no database was touched by this round).

Defects the build found and that were fixed (each is a real run, not an inspection):

| # | Defect found by the build | Fix | File |
|---|---|---|---|
| 18 | `selftest`: "the same request twice is the case already here" failed — the duplicate check required all 22 terms to match, while the new request stated only three | Compare only the terms the new request actually states; product and qty are always stated | `server/request.js` (`findDuplicate`) |
| 19 | `http-test`: in a live process with no database the public form took a request (200); now refused 503 | `productionOpenTest` updated to the closed rule | `tools/http-test.js` |
| 20 | `http-test`: a collection without tax/pass-through was refused ("integers, 0 or more") | A deduction not stated is zero | `server/collections.js` (`event`) |
| 21 | `http-test`: concurrent public submissions hit 429 because refused malformed requests used up the allowance | Limit counts only accepted requests (`overLimit` / `countHit`) | `server/index.js` |
| 22 | `http-test`: `sellerInvite` was not defined in `scopeTest`, so four scope assertions failed 401 | The owner's invitation of the seller was added (email `sina@example.com`, role `sales`) | `tools/http-test.js` |

## 1. Code changes, round 1

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 1 | D3-17 (P0) | A live process no longer falls back to memory when the database it was given cannot be reached: `store.init()` now throws in `IRX_ENV=production` with the reason, ends the pool, and serves or writes nothing afterwards. A preview keeps its documented fallback and never touches the live database. | `server/store.js` (`init()`, catch block) | Code inspected. Guard: `tools/http-test.js` `productionCutTest()` |
| 2 | D3-17 (P0) | A live process with no `DATABASE_URL` at all now logs plainly that what it keeps lives in this process only and is lost on restart (no longer silent). | `server/store.js` (`init()`) | Code inspected |
| 3 | D2-01 (P1) | `reads()` is closed to a caller the server cannot name: a write key alone no longer opens the records for reading, a blocked environment hands out no record, and a live process serves its records to its own session or the read key only. The open default now needs no environment word, no password and no key at all. | `server/index.js` (`reads()`) | Code inspected |
| 4 | D2-02 (P1) | `roleOf()` answers no role in a blocked **or live** environment when nothing is configured (no password, no keys), so the owner pages and every record route are refused instead of being handed to an anonymous caller as `owner`. A signed-in account keeps its own role — the blocked-environment owner session asserted by `blockedResetTest` still works. | `server/index.js` (`roleOf()`) | Code inspected |
| 5 | D3-03 (P1) | The process-local copies of cost files, representatives and service requests are no longer read once and kept for ever: with a database each is read through on every call (the reading `rateList()` already did). Without a database the process map remains the only copy, as before. | `server/costs.js` (`load(dealId)`), `server/reps.js` (`load()`), `server/services.js` (`load()`) | Code inspected |
| 6 | D8-02 (P2, TESTGAP) | A named assertion for the commission-once arithmetic of the final offer: cost 97 850.00, commission 1 920.00, build 99 770.00, price 100 000.00, margin 230.00 — the commission is separated from the verified costs and added exactly once. | `tools/selftest.js` (`costs` block, after "the final offer is made with its version…") | Assertion written, **not run** |
| 7 | D3-17 (P0, test) | A new HTTP guard, `productionCutTest()`: starts one process as `IRX_ENV=production` against a closed port on `127.0.0.1` (no outside host), and asserts it never answers `/api/health`, stops, exits non-zero, names the database in the reason, and never prints "falling back to memory". | `tools/http-test.js` (new function; called from `main()` after `productionOpenTest()`) | Test written, **not run** |

Nothing was removed, rewritten wholesale or simplified. No existing assertion was changed to
make a change pass: the one behaviour that could conflict with existing assertions
(`reads()` / `roleOf()` in production and blocked environments) was checked against
`productionOpenTest` and `blockedResetTest`, which use a password or no identity and keep
answering as they did.

## 2. Confirmed correct by reading — no change needed

| Behaviour | Where | Reading |
|---|---|---|
| Whole-document read maps query results in query order | `server/db.js` `readResultSets()`: `rfqs` is result 3, `messages` result 4, matching the order of the 15 queries in `read()` | Correct. The guard for it is still missing (see §3). |
| Commission is added once in the final offer | `server/costing.js` `finalOffer()`: `costsMinor = verified − commission`, both converted separately, then `marginOf(price, costs, commission)` | Correct; now asserted (row 6 above) |
| Margin is read from the saved final-offer snapshot, never recomputed at today's rates | `server/costs.js` `withMargin()`: reads `file.versions` by version, requires `calculationVersion === 2`, re-balances cost + commission against the snapshot's price, reports *unknown* for a legacy offer | Correct |
| Replacing the commission keeps earlier terms as removed history | `server/costs.js` `commission()`: earlier commission lines become `removed` with their reason, never deleted | Correct; but the term has no effective date (D6-08, still open) |
| Associated row scope on every record read that exists | `server/scope.js` + `server/index.js`: `/api/state`, `/api/report`, `/api/messages`, `/api/reps`, `/api/services`, `/api/quote-compare` | Correct and fail-closed; the five missing assertions are still owed |

## 3. What was not done, and why

| Item | Reason | Owner action |
|---|---|---|
| Commit of the tree (D13-01, P0) | Committing is the owner's act and is not done autonomously | OA-1 |
| Migration 005 / any DDL, schema change, reset, restore | Needs the owner's separate explicit approval; none was requested or run | OA-4, OA-2 |
| Second real account, isolation proof | Needs an invitation and an account the owner controls | OA-5 |
| Run of the build or of the ten suites | No shell is available in this session; nothing was executed | Build on the owner's side |
| Production without `DATABASE_URL` refusing writes | The build's own HTTP suite runs a live process with no database and asserts writes into memory (`"storage":"memory"`, live reset refused 403). Flipping that would break the build's test and cannot be verified from here | Owner decision: supply `DATABASE_URL` in production, or approve rewriting that suite |
| Document Center (upload, storage) | Needs a storage destination and an owner decision; nothing external was configured | OA-9 |
| Collection record / reward engine (15/15/25) | Needs the owner's confirmed commercial rules and a payment model; a blank model would be money without a basis | OA-13 |
| `/api/backup` and restore proof | `BACKUP_SIGNING_KEY` and a separate dev database are not set; no backup can be produced or restored | OA-3, OA-2 |
| Mobile layout of the owner pages | Needs measurement on a real phone viewport; not measurable from here | Build/browser check |
| Five missing assertions of the last round (result mapping, quote denial, margin snapshot, retained commission history, commission once) | One of the five is now written (commission once). The other four need careful reading of the assertions around them in the 3 100-line suite before adding | Engineering, next round |

## 4. Next actions, in order

1. Run the ten build suites (`selftest`, `store-test`, `outbox-test`, `migration-check`,
   `env-check`, `publish-site --check`, `site-test`, `secret-scan`, `matrix-count`, and
   `http-test` with a clean environment). This round's changes are unverified until then.
2. If green, commit the tree on a branch (owner).
3. Write the remaining four assertions of the last round.
4. Set `BACKUP_SIGNING_KEY` and a separate development database; prove one signed backup
   and one restore into the separate database (owner + engineering).
5. Open the buyer account and the supplier account (the first real product work).
6. Then the collection record and the reward engine.

## 5. Round 4 — the revenue core joined, the Document Center, and the build run again

Every item below is **Build Verified**: `publish_preview` built the `Dockerfile` after these
changes and every `RUN` step passed — `pages.js`, `selftest.js`, `secret-scan.js`, `site-test.js`,
`publish-site.js --check`, `migration-check.js`, `matrix-count.js`, `env-check.js`, `http-test.js`,
`offline-test.js`, `store-test.js`, `outbox-test.js`. No page was opened and no database was
touched, so **Runtime Verified** is still owed; migrations 001–005 were not run.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 23 | ACC-01, B1/B2 (partial) | An invitation may name the party it acts for (`partyId`), the account view carries it, and the session record keeps it. `parties.link` attaches an account, a request and a deal to a party, refusing a duplicate. Route `/api/parties` gains `action:"link"`. A supplier party account invited with role `supplier`, `supplierId` = the party's id and `partyId` = the party's id is scoped by `server/scope.js`; a buyer party account invited with role `sales` and `partyId` sees only rows stamped with its own account id. | `server/accounts.js`, `server/parties.js`, `server/store.js`, `server/index.js`, `server/index.js` session | Build Verified (selftest + http-test) |
| 24 | E1–E5 (partial) | **Document Center, first slice**: `server/documents.js` — a private file attached to a deal or a party, MIME allow-list (PDF, PNG, JPEG, text), 256 KB hard cap, the caller's name reduced to a bare name, sha256 + byte count, version chain (`replaces`; the old version is kept marked `superseded`), `verify`/`reject` by owner, manager or compliance with the reason, `validUntil` expiry computed, bytes kept with the record in the `meta` table as base64 (no external service). Route `/api/documents`: GET list metadata or `?raw=<id>` as an attachment with `no-store`; POST `create` (`doc:write`) or `verify` (`doc:verify`), the owner's session, CSRF header and the second factor where set. New permissions `doc:read`, `doc:write`, `doc:verify` in `server/rbac.js`; `supplier` role rights unchanged (still 4). | `server/documents.js` (new), `server/rbac.js`, `server/store.js`, `server/index.js` | Build Verified (selftest + http-test) |
| 25 | F1, F3, PLT-05 | **Command Center**: two server-backed pages with their own dictionary words in English and Persian — *Collection Ledger* (under Finance) and *Buyer & Supplier Accounts* (under Buyer): load, record, and verify through the server; KPIs in a two-column phone grid, forms in `.calcgrid`, every table inside `.scroll`, so no horizontal scrolling is asked of the page. The ledger page computes nothing itself and holds the server's answer, not a copy. | `irx-command.html` | Build Verified (page checks); browser/mobile measurement still owed |
| 26 | A10 | The four assertions still missing after the last round are written, each named: `readResultSets` maps `rfqs` at index 3 and `messages` at index 4; `scope.canCompareQuotes` is true only with `records:all`; the margin stays the saved offer's snapshot (230.00) after the commission is replaced (2% → 5%, 4800.00) while the earlier line stays `removed`; the raw document only from `file()`, a superseded version not re-verified, a role without `doc:write` refused; a party link and its duplicate; and the **synthetic trade chain** (buyer company, supplier company, verified product, representative approved and active, commission term, a 2500 collection, 15% = 375 confirmed until the owner approves, then payable, and never rewarded twice). | `tools/selftest.js` | Build Verified (ran in the build) |
| 27 | B1/B2, E2–E3 (HTTP) | The HTTP guard grows: a supplier party registered, a link, a document uploaded with its bytes absent from the JSON, the list, the raw attachment with `no-store`, a role without `doc:read` refused 403, the owner verifying. | `tools/http-test.js` | Build Verified (ran in the build) |

What was **not** done, and why: no migration or DDL was run (not approved); nothing was committed,
pushed, deployed or published to production; production was not touched; no secret was changed;
no message or payment was made. The Document Center holds small papers in the database, not a
scan library, and there is no antivirus scan; the owner's storage decision (OA-9) is still open.
The buyer's own sign-in page, the request engine's path field and the supplier's own dashboard
are not built yet. The backups and the restore proof remain blocked on OA-2 and OA-3.

## 6. Round 5 — the buyer's own request, the four trade paths, and the owner's reward approval

All **Build Verified** by `publish_preview` (the Docker build; `selftest` and `http-test` ran and
passed inside it). No page opened, no database touched, no migration run, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 28 | TRD-02, B4 | **The four trade paths**: `request.create` takes `path` and refuses any word that is not `domestic`, `export`, `import` or `service`; a request with none stays none. `ensureCase` carries the path from the RFQ, the public form refuses an unknown path, and the request's stored JSON payload keeps it through the database mapping (the note payload is the whole record). | `server/request.js`, `server/actions.js` | Build Verified |
| 29 | B1, B10 | **The buyer's own request**: `store.requestOpen` opens a case through the one case engine for the signed-in account (needs `records:write` and an account id), stamps `ownerId` with that account id so `server/scope.js` shows it to nobody else, accepts the deal's terms (product, qty, unit, quality, packing, specs, currency, origin/destination, incoterm, delivery window, due date, ready/transit days, target price, budget, payment terms, documents, message), and links the named party to the request through `parties.link` (a party that does not exist is refused before the case is opened). Route `/api/requests`: GET is `scope.visible` over `requests` for the caller (`records:own`), POST is `records:write` + the owner's session. `parties.find` added. | `server/store.js`, `server/index.js`, `server/rbac.js`, `server/parties.js` | Build Verified |
| 30 | D7 | **The owner's reward approval is now a record**: `collections.approveReward` writes one record per collected income (`irx:reward-ok:<deal>:<event>`), role `owner` only, refuses a second approval of the same income, refuses a contract with no collected money, computes through `server/rewards.js` (the one engine) and writes the exact shares into the record. `store.collectionApprove` checks every attribution against the representative registry first. Route `/api/collections` gains `action:"reward-approve"` (cost:write, owner only, the second factor where set); `collectionRead` returns the deal's approvals. Nothing is paid. | `server/collections.js`, `server/store.js`, `server/index.js` | Build Verified |
| 31 | A10, tests | Assertions: a trade path is one of the four and a bad word is refused; `parties.find` by id and unknown null; the approval by a non-owner refused, the owner's approval one record with total 375 and its share, a duplicate refused, a contract with no collection refused, `approvalsOf` reads it back; over HTTP a buyer account opens its own request with `path:"export"`, a bad path is 400, the account reads exactly its own row, the owner reads it, and a session is required; a reward approval without attributions is 400 and a sales account gets 403. | `tools/selftest.js`, `tools/http-test.js` | Build Verified (ran in the build) |

Still not done: no runtime verification against the preview database; no second real account; no
backup key or development database; the buyer/supplier sign-in pages, the supplier's own dashboard,
document-to-cost verification linkage and the AI/acquisition/search work remain. The registry now
holds 68 capabilities (66 + the buyer request and the reward approval).

## 7. Round 6 — ownership in the payload, real documents behind verified costs, and CI

All **Build Verified** by `publish_preview` (the Docker build; `selftest` and `http-test` ran and
passed inside it). No page opened, no database touched, no migration run, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 32 | ACC-05, ACC-06, A5 | **Ownership survives without migration 005 for requests**: `requestNote` no longer strips `ownerId` from the JSON payload, and `requestFromRow` reads `source.owner_id \|\| payload.ownerId \|\| ""`. A database without the `owner_id` column now keeps the owner of a request in the note payload, so a scoped account still reads its own case after a restart; where the column exists it stays authoritative. The same payload route for tasks, messages, contacts and deals needs a stored payload column, which is the open OA-4 question. | `server/db.js` | Build Verified (new assertion: the owner survives in the payload when the column is absent) |
| 33 | DOC-01, E5 | **A verified cost resolves a real document**: `costs.verifyLine` now loads the named `documentId` from the Document Center and refuses it when it is not a document, when it belongs to another deal, when it is `rejected` or `superseded`, and when the verifier is the one who uploaded it. A fabricated id (`DOC-NOT-REAL`) verifies nothing. `costs.js` requires `documents.js`; no cycle. | `server/costs.js` | Build Verified (selftest and http-test create real documents for the deal, then verify against them; the fabricated id is asserted refused) |
| 34 | A11 | **CI workflow**: `.github/workflows/ci.yml` runs on push to `main` and on pull requests — pages build, selftest, secret scan, site test, publish allowlist, migration check, matrix count, environment inventory, store rules, outbox rules, the HTTP suite in a preview process with no database, and the offline scenario. It becomes active on the first push (OA-1). | `.github/workflows/ci.yml` (new) | Written; not run (needs a push) |

Still not done: no runtime verification against the preview database; no second real account; no
backup key or development database; ownership payload only for requests (not yet tasks, messages,
contacts, deals); buyer/supplier sign-in pages, supplier dashboard, AI/acquisition, matching,
meetings, translation, logistics, support, marketing and browser-measured mobile layout remain.
Registry now holds **71 capabilities** (68 + ownership payload, document-verified cost, CI).

## 8. Round 7 — the buyer/supplier portal and the party on the session

**Build Verified** by `publish_preview` after one real failure the build found and that was fixed
(see row 38). No page opened in a browser, no database touched, no migration, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 35 | PRT-03 (new) | **Buyer & Supplier Portal page**: sign-in with address, password and (when set) the authenticator code through `/api/auth/login`, sign-out, a two-language (English / فارسی, LTR / RTL) mobile-first page that reads only the server's scoped answers — `/api/auth/me`, `/api/requests` (the account's own rows), `/api/state` (the scoped document: a supplier sees its own offers), and opens a request through `/api/requests` when the role carries `records:write`. KPIs in a two-column grid, every table in a `.scroll` wrap, no horizontal page scroll. Served at `/irx-portal.html` to a visitor without the owner's session; every record behind it is gated by the server, not the page. | `irx-portal.html` (new) | Build Verified (selftest page check, http-test page served) |
| 36 | ACC-01, PRT-02 | **The session carries the party**: `accounts.sessionStart` keeps `partyId`, `auth.session` returns it from the session record (never from the cookie), and `/api/auth/me` tells the signed-in account the party it acts for. | `server/accounts.js`, `server/auth.js`, `server/index.js` | Build Verified (selftest, http-test) |
| 37 | tests | Assertions: a session keeps the party the account acts for; the portal page links the sign-in, the requests, the state and the me routes; over HTTP the portal page answers 200 to a visitor, and the signed-in account's `/api/auth/me` carries `partyId`. | `tools/selftest.js`, `tools/http-test.js` | Build Verified |
| 38 | defect found by the build | The first build failed at `selftest`: `Cannot use 'in' operator to search for 'salt' in null` at line 2304. Cause: the new portal test called `accounts.forget()` inside an async block, while an earlier async block (the accounts tests) was awaiting and then read the records the call had cleared — the suite's async blocks interleave. Fix: the portal test no longer clears the accounts map; it starts one session and reads it. The build then passed. | `tools/selftest.js` | Build Verified after fix |

Still not done: no runtime verification against the preview database; no second real account; no
backup key or development database; ownership payload for requests only; AI/acquisition, matching,
meetings, live translation, logistics beacon, support centre, marketing/SEO, supplier self-service
pages beyond the portal, and browser-measured mobile layout remain. Registry now holds
**72 capabilities** (71 + the portal page).

## 9. Round 8 — the matching engine and the acquisition register

**Build Verified** by `publish_preview` (Docker build; `selftest` and `http-test` ran and passed
inside it). No page opened, no database touched, no migration, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 39 | MCH-01 | **The matching engine**: `server/matching.js` — rules only. A supplier is a candidate when its product matches the request (word overlap, one name containing the other, or at least half the smaller word set); a non-matching product, a rejected or suspended company and a non-supplier are never candidates. Score out of 100 with written reasons: product 50, verified product 15, verified company 15, destination country 10, a second matching product 5, a recorded capacity 5. It returns a ranking and never chooses a supplier. `store.matchRequest` gathers the candidates from the party registry without private contact details; route `GET /api/matching?request=` is `records:all` only (the internal reading is not a buyer's or supplier's to call). | `server/matching.js` (new), `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest ranking/reasons/no-choice; http-test ranks the verified supplier for the buyer's request and refuses a scoped account) |
| 40 | ACQ-01 | **The acquisition register**: `server/acquisition.js` — one lead per record in `meta` (`irx:acq:<id>`) with kind (buyer/supplier), company, country, product, **source (required)**, source URL, evidence, note. Statuses `discovered → reviewed → promoted / rejected`; a rejected lead needs its reason; a discovery is never called verified. `store.acqPromote` turns a reviewed lead into a party record through `server/parties.js` (starts `registered`, no verification, products ahead of it) and the lead keeps its history and the new party's id. Routes `GET/POST /api/acquisition`: list `party:read`, discover/review/reject `records:write`, promote `party:write`. | `server/acquisition.js` (new), `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest lifecycle; http-test discover → review → promote creates a `SUP-` party and the lead reads back `promoted` with the party id) |

How they help trade acquisition and revenue: a lead carries its source and evidence, a person
reviews it, and only then does a company exist as a party; the matching engine reads verified
supplier products against a buyer's request and names its reasons, leaving the choice on the
quote comparison — no public data or model output is ever presented as a verified supplier.

Still not done: AI model calls and their usage ledger, the supplier/buyer sign-in pages beyond the
portal, meetings, live translation, logistics beacon, support centre, marketing/SEO, ownership
payload for four lists, browser-measured mobile layout, runtime verification. Registry now holds
**74 capabilities** (72 + matching engine + acquisition register).

## 10. Round 9 — the matching engine reads more of the deal, and the AI usage ledger

**Build Verified** by `publish_preview` (Docker build; `selftest` and `http-test` ran and passed
inside it). No page opened, no database touched, no migration, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 41 | MCH-01 | **The matching engine reads the whole offer, not only the product name**: the score out of 100 now counts product 40, verified product 10, verified company 10, destination country 10, a capacity that covers the requested quantity 10 (a capacity recorded without covering it 5), a requested incoterm the supplier offers 5, a requested payment term the supplier accepts 5, every document the request names held by the supplier 5, an offered price within the request's target 5, a second matching product 5. Quantities and capacities are read by their number ("20 tons" is 20); currencies must agree before a price is compared; every point carries its own written reason. Still a ranking, never a choice. | `server/matching.js` | Build Verified (selftest: scores 90 / 75 / 50 for the three candidates and each reason; http-test unchanged and passing) |
| 42 | AI-02 (new) | **The AI usage ledger and its ceiling, as rules**: `server/aiusage.js` — cost in micro-USD (tokens × price per thousand × 1000, integer), one row per call with model, task, actor, tokens and cost (a row without model or cost is refused), the rows of a period, the period's total, and `allowed()` which **fails closed**: with no budget set no call is allowed; a call that would pass the period ceiling is refused with what is spent and what is left. Nothing calls a model here; the gateway (`server/ai.js`) is the one to write into it. | `server/aiusage.js` (new) | Build Verified (8 selftest assertions); wiring to the gateway call is still owed |

How they help: the matching engine now separates two verified suppliers by the terms a deal really
turns on (quantity covered, delivery and payment terms, documents, price against target), which is
what a buyer's comparison needs; the AI ledger gives the owner the ceiling that keeps a model key
from spending without limit before any model is ever switched on.

Still not done: the AI gateway does not yet write the ledger (pending the assistant route), no
model call, the supplier page beyond the portal, meetings, live translation, logistics, support
centre, marketing/SEO, ownership payload for four lists, browser-measured mobile layout, runtime
verification. Registry now holds **75 capabilities** (74 + the AI usage ledger).

## 11. Round 10 — the AI ledger joins the real gateway, with a ceiling that fails closed

**Build Verified** by `publish_preview` (Docker build; `selftest` and `http-test` ran and passed
inside it). No page opened, no database touched, no migration, no model call (no key is set, so
nothing was sent anywhere), nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 43 | AI-02, AI-03 (new) | **The gateway is governed**: `assistant.chat(text, history, hooks)` asks `allowed` before the model is called — when it says no, no call is made and the reason is thrown — and gives a successful answer to `record` so its cost is written down. `/api/assistant` builds both hooks from the store: with a model key set, `store.aiBudget` (the ledger rows against `IRX_AI_BUDGET_USD` for the day, 6000 micros estimated per call) decides; with no key set nothing is called and the prepared answer stands. `store.aiRecord` writes one row per call (model, task, actor, tokens in+out, cost in micro-USD) into `meta` under `irx:aiuse:<id>` with an audit line in the same write; `store.aiUsage` returns today's total, the ceiling and whether a call is allowed. `GET /api/ai-usage` (`cost:read`). Unset or zero `IRX_AI_BUDGET_USD` refuses every call (fail-closed). | `server/assistant.js`, `server/store.js`, `server/index.js`, `server/rbac.js`, `docs/ENV-INVENTORY.md` | Build Verified (selftest: refused call throws naming the budget and the ceiling, no call counted; allowed call with no key returns the prepared answer and records nothing; http-test: `/api/ai-usage` 401 without a session, owner reads `budgetMicros:0`, `allowed:false`, and `/api/assistant` still answers 200 with the prepared templates) |

How it helps the business and the risk: a model key can no longer be spent without the owner's
daily ceiling, every paid answer leaves a cost row and an audit line, and with no key or no budget
the assistant falls back to its prepared answer instead of calling anything.

Still not done: no model call was made (OA-14 key); acquisition-to-request linkage one click deep;
supplier page beyond the portal; meetings, live translation, logistics, support centre,
marketing/SEO; ownership payload for four lists; browser-measured mobile layout; runtime
verification. Registry now holds **76 capabilities** (75 + AI-03).

## 12. Round 11 — ZERO-COST: acquisition lead promoted straight into its request

Policy in force: **zero cost** — no paid service, key, credit or model call; nothing was bought,
configured or spent. `publish_preview` builds the free preview only. No commit, no migration, no
database.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 44 | ACQ-01, ACQ-02 (new) | **A promoted lead links to the request it was discovered for**: `store.acqPromote` accepts `requestId`; the request is checked in the case list **before** the party is created (an unknown id answers 404 and makes no party), the party is made through `server/parties.js` as before, and the new party is linked to the case through `parties.link` — so a discovered buyer becomes a registered company attached to its request, with its own verification still ahead and no verified label carried. | `server/store.js` | Build Verified (http-test: an unknown request leaves no party — 404; a promoted buyer lead answers 200 with the case id and `kind:"buyer"` on the returned party) |

How it helps: the chain *discovery → human review → party record → request* now closes in one act,
which is the first real integration of the acquisition register into the trade flow.

Still not done (zero-cost or owner-gated): supplier page beyond the portal, meetings and live
translation (free substitutes to design), logistics/Cargo Beacon, support centre, marketing/SEO,
ownership payload for four lists, single commission source, browser-measured layout, runtime
verification, real model call (OA-14, and a budget in `IRX_AI_BUDGET_USD`). Registry now holds
**77 capabilities** (76 + ACQ-02).

## 13. Round 12 — the logistics register and the cargo beacon, with simulated kept apart

Zero-cost continues: nothing bought, no key, no model call, no database, no commit. **Build Verified**
by `publish_preview` (Docker build; `selftest` and `http-test` ran and passed inside it).

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 45 | LOG-03 (new) | **Shipment record and cargo beacon**: `server/logistics.js` — one record per shipment of a deal in `meta` (`irx:ship:<id>`): mode (sea/air/road/rail), origin, destination, carrier, tracking reference, status, events. The chain is `booked → in_transit → customs → delivered` and moves one step at a time; `delayed` and `cancelled` are side states that need their reason; delivered or cancelled is final. **Every event must state `simulated: true/false`** — an event with no label is refused — and the view counts simulated and recorded events apart with `onlySimulated` when every event is simulated. Routes `GET/POST /api/logistics` (`service:read` / `service:write`, owner session for a change). `logisticList`, `logisticCreate` (guarded), `logisticEvent` (guarded) in the store. | `server/logistics.js` (new), `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest: deal required, label required, no step jump, supplier refused, recorded counted apart, delayed needs reason, delivered final; http-test: booking labelled simulated, unlabelled event 400, recorded in_transit counted apart, list by deal, 401 without session) |

How it helps: a shipment is attached to its deal and every event is either a labelled simulation or
a recorded fact — never the two shown as one — which is the honesty the pilot needs before any real
tracker is connected.

Still not done (all zero-cost-compatible): supplier page beyond the portal, ownership payload for
tasks/messages/contacts/deals, single commission source, meetings with a free substitute, live
translation, support centre, marketing/SEO, browser-measured mobile layout, runtime verification.
Registry now holds **78 capabilities** (77 + LOG-03).

## 14. Round 13 — the support centre, scoped to its owner

Zero-cost continues; **Build Verified** by `publish_preview` (Docker build; `selftest` and
`http-test` passed inside it). No page opened, no database, no migration, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 46 | SUP-01 (new) | **Support tickets**: `server/tickets.js` — one record per ticket in `meta` (`irx:ticket:<id>`): subject, kind (support/complaint/dispute), priority, optional deal, status `open → answered → closed`, the thread of messages and the closing reason. Any role that may write a message opens a ticket and answers; closing is a role that may write records, with its reason written down; a closed ticket takes no reply and is not closed twice. **A role without `records:all` reads and answers only the tickets it opened** (another account's ticket is not listed and a reply to it is 403). Routes `GET/POST /api/tickets`; store wrappers `ticketList`, `ticketCreate`/`ticketReply`/`ticketClose` (guarded). | `server/tickets.js` (new), `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest: subject and body needed, supplier opens, owner answers, own-only list, another account refused 403, close needs reason, closed takes no reply; http-test: a signed-in account opens its ticket, reads it, close without reason 400, 401 without session) |

Still not done: supplier page beyond the portal, ownership payload for tasks/messages/contacts/deals,
single commission source, meetings with a free substitute, live translation, marketing/SEO,
browser-measured mobile layout, runtime verification. Registry now holds **79 capabilities**. Zero-cost
policy in force.

## 15. Round 14 — the portal carries the support tickets (supplier use)

**Build Verified** by `publish_preview`. Zero-cost; no page opened, no database, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 47 | PRT-03, SUP-01 | The portal (`irx-portal.html`) now reads `/api/tickets` for the signed-in account and shows its own tickets with their thread; a role that may write a message opens a ticket and replies through the same page, and a closed ticket offers no reply button. Both languages (en/fa) carry the new words; the ticket reply button and forms are inside the existing mobile-first layout. A supplier account (message:read/write) can therefore use the portal for its tickets, and the server scopes the list to its own rows. | `irx-portal.html`, `tools/selftest.js` (page check now includes `/api/tickets`) | Build Verified |

## 16. Round 15 — one commission truth of a deal

Zero-cost; **Build Verified** by `publish_preview` (Docker build; `selftest` and `http-test` passed).
No page opened, no database, no migration, nothing committed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 48 | FIN-04 (new) | **One commission truth**: `store.commissionTruth` reads the deal's cost file through the one cost reader; when the file has a verified commission line, that is the source (`"source":"cost-file"`, its value and currency); otherwise the deal record's own commission is returned and **named as the fallback** (`"source":"deal-record"` or `"none"`), with both values present so a reader can see whether they agree. Route `GET /api/commission?deal=` is `cost:read` only. Nothing is computed or written by it. | `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (http-test: a deal id is required (400), the truth names its source and the deal, a sales account is refused 403) |
| 49 | FIN-04 | **`/api/report` now reads the commission truth**: every deal in the report carries its truth row — `source`, the cost-file commission, the deal record's own number and `differs` when the two exist and disagree; a role without `cost:read` receives no truth row (the call is refused and skipped, not leaked). Nothing is replaced silently. | `server/index.js` | Build Verified (http-test: the report answers 200 with `commissionTruth` and `differs`) |

## 17. Round 23 — P1 closed: the second account on the real database

Zero-cost; **Build Verified** by `publish_preview` (Docker build, `selftest` and `http-test` passed)
and **Runtime + Database Verified** on the preview build against `DATABASE_URL_DEV`
(`8f145d2f58`). No migration, no DDL, no commit, no paid call. The owner allowed the test
account's sign-in in the chat browser (OD-13); the account signed out and the browser holds no
session.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 50 | BUY-01, D2-08 | **The buyer of a case an account opens is its name, not its account id**: `requests.buyer_id` points at `buyers(id)`, so writing the account id there made Postgres refuse every case an account opened ("a link to a record that is not there", 23503) while the memory copy kept it. `requestOpen` now writes `buyerId` only for a real `buyers` row (an unknown id is 404), keeps the account in `ownerId`, and takes the buyer name from the buyer row or the session (`by`). | `server/store.js`, `tools/http-test.js` (two assertions), `tools/selftest.js` (unchanged) | Runtime Verified on Postgres: `REQ-ACCT-1` (owner) and `REQ-ACCT-2/3/4` (test account) persisted with `buyerId:""` |
| 51 | P1 durable ownership | **A buyer-side offer's owner is kept in the payload**: `offers` has no `owner_id` column, so after a restart the account saw none of its own offers. `writeOwner(client, "offers", offer)` writes `irx:own:offers:<id>` in the same transaction, the offer mapper reads `owners["offers:<id>"]`, and `writeOwner` touches the column only on the five tables that have it (asking an offer for `owner_id` would stop the whole write). | `server/db.js`, `server/scope.js`, `tools/selftest.js` (static assertions) | Runtime Verified: `OFF-000005` read back with its owner after a restart; `http-test` D2-18 flow passes |
| 52 | P1 delete/restore | **The basket is scoped to the person of the trashed copy**: `scope.mine` reads `row.record.ownerId` for `trash` (`OWNER.trash = "ownerId"`), so a scoped account reads the basket for what it deleted and restores only that; another account's item and a legacy item with no owner are refused. | `server/scope.js`, `tools/selftest.js`, `tools/http-test.js` | Build Verified (selftest: own basket one row, legacy not read; http-test: A restores its own contact, B cannot restore A's message, a legacy item is refused); Runtime Verified on Postgres: `TR-1797378370250` / `TR-1797378387430` restored by the test account, a repeated restore 403 |
| 53 | P1 isolation | **Isolation with an independent account on Postgres**: the test account `USR-MXPBEGMT-38F2` (`p1.test@irx.trade`, `sales`, no second factor) read only its own rows from `/api/state`, `/api/messages`, `/api/requests`, `/api/report`; 22 changes on the owner's and legacy rows were 403; its own creates carried its account id; D2-18 (case → buyer-side offer → deal) advanced and lost; after four restarts every row read back with its owner. | `server/scope.js`, `server/accounts.js` (no change) | Runtime + Database Verified (§1 of `docs/IRX-HANDOVER.md`) |

## 18. Round 24 — the representative's commission payment (OD-14) and P2

Zero-cost; **Build Verified** by `publish_preview` (`selftest` and `http-test` passed). No
migration, no DDL, no commit, no paid call. Extra development stopped; the policy is matched
to the finance module that already exists and P2 is continued inside its real scope.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 54 | PAY-01 (new) | **The representative's commission payment**: `payments.list` reads the owner's approved shares (`collections.allApprovals`) with the ledger's settlement, the day it became settled (from the ledger events) and the recorded deposit; `payments.record` writes one immutable payment in `meta` (`irx:pay:<id>`) with the receipt image inside the record, linked to rep, deal and the collected income, with its audit line `rep.payment`; `payments.receipt` hands the bytes to its own representative and the company roles that read money. Only the owner or a finance role records; refused before full settlement, without the owner's approval, for any amount but the approved share, without a real receipt, on the same share twice or the same receipt twice. No change, delete or automatic payment path exists. | `server/payments.js`, `server/collections.js` (`allApprovals`), `server/store.js`, `server/index.js` (`/api/rep-payments`) | Build Verified (selftest: four states, settlement day, the gate's text, no change/delete export; http-test: waiting_settlement → refused early 409 → awaiting_deposit → wrong amount 400 → owner records with receipt 200 → paid, receipt attachment for the rep only, 403 for another rep and a trade account, 409 twice, 401 without session) |
| 55 | PAY-01 | **The two pages**: the Finance view lists the shares with the four simple states and records the real deposit (amount, currency, date, method, transaction reference, receipt file read by `FileReader`); the representative's own page (`irx-reps.html`) shows its share, state, the day the conditions were met, the paid amount/date/method and the receipt image link. The server decides every state; the page shows nothing as paid before the record exists. | `irx-command.html`, `irx-reps.html` | Build Verified (selftest text assertions); browser measurement owed (the owner signs in again) |


## 19. Rounds 25–28 — P2 completed (OD-15), P3, P4, P5, P6 and P7's runtime check

Zero-cost; **Build Verified** by `publish_preview` on each round (`selftest`, `http-test`,
`site-test` and the other suites of the Docker build ran and passed). No migration, no DDL,
no commit, no paid call. Browser and multi-user checks of the owner screens stay in the
deferred list; they are not claimed.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 56 | OD-15 | **The service reward path**: `rewards.reward` for a service income no longer computes a share from `serviceRateBp`; the 10–15 % is returned as `suggested` (`minBp` 1000, `maxBp` 1500) and shown only; the agreed amount (`agreedMinor` on the record or the body) is required, else `{ok:false, negotiable:true}`, and the owner's approval hands it to `approveReward`; the real payment follows OD-14. | `server/rewards.js`, `server/collections.js`, `tools/selftest.js`, `tools/http-test.js` | Build Verified (`selftest`, `http-test`) |
| 57 | R-01, PRT-01, PRT-02, PRT-03 | **P3 — supplier page**: `irx-supplier.html` (sign-in, own offers from the scoped `/api/state` with specs/quality/packing/incoterm/validity, its own shipments, documents only where `doc:read` exists — a supplier has none, so withheld; sign out). `server/logistics.js` scopes shipments for a supplier account by its `supplierId` through the deal's supplier (an unlinked account is refused), reads all for `service:read`, and lets a supplier record an event of its own shipment only; `create` stays `service:write`. Supplier role keeps its 4 rights. | `server/logistics.js`, `server/index.js`, `server/store.js`, `irx-supplier.html`, `tools/selftest.js`, `tools/http-test.js` | Build Verified (`selftest`, `http-test`: own offer only, `scoped:true` shipments, unlinked 403, create 403, unknown event 404); browser and real-database restart checks deferred |
| 58 | R-07, MTG-01..03 | **P4 — meetings**: `server/meetings.js` (`meta` `irx:meet:<id>`): up to 50 participants (10 supported), read by the company roles with `records:all`/`records:write` and by another account only where a participant row names it and links to the case; invitations and answers, joining and leaving, reminders, agenda and minutes, cancellation with its reason, proposed UTC slots where each zone's local hour is 08:00–18:59, and the free fa↔en glossary translation (`method:"glossary"`, not a full automatic translation). Route `/api/meetings`, page `irx-meetings.html`. | `server/meetings.js`, `server/store.js`, `server/index.js`, `irx-meetings.html`, `tools/selftest.js`, `tools/http-test.js` | Build Verified (`selftest`, `http-test`: 11 participants, remind 10, other account 403/empty, no `@example.com`, propose, translate, cancel needs reason, second cancel 409); browser, multi-user and restart checks deferred |
| 59 | R-10, R-12 | **P5 — market, country and product pages in both languages**: `content.js` carries the Persian of every product and the services, the four trade paths and the countries; `tools/pages.js` writes a page for every market (a catalogue category) and every country (Iran, the origin market — every product with `origin:"IR"`), the catalogues, the markets and countries indexes, the sitemap and robots, in English (LTR) and Persian (RTL, under `fa/`): unique title and description, self canonical, three hreflang links and switch link, `og:locale` and alternate, one `h1`, JSON-LD; robots bars the portal, the meeting room and the supplier page; no price, no supplier or buyer record on any page. `tools/site-test.js` checks them all (links, metadata, sitemap, robots, languages, duplicates, prices); `tools/site-files.js` names the new built folders. | `tools/pages.js`, `content.js`, `tools/site-test.js`, `tools/site-files.js`, `Dockerfile` | Build Verified; `site-test` ran in the build against the written pages (42 pages in two languages, 43 urls in the sitemap) |
| 60 | R-11 | **P6 — mobile measurement of the public pages, in a real browser at phone width** (preview build): home, `/products/`, `/markets/`, `/countries/`, `/products/saffron-negin-grade-1.html`, `/markets/saffron.html`, `/countries/iran.html`, `/fa/products/`, `/fa/markets/saffron.html`, `/fa/countries/iran.html`: `scrollWidth = innerWidth`, the product-card grid is one column (≤ 2), no console error, a card opens its product page, the language switch round-trips, Persian pages `lang="fa" dir="rtl"`. Two defects found and one fixed: the generated pages' menu did not wrap (six links off the right edge, 128 px at 394 px) — a wrapping flex menu in the pages' CSS, verified at 430 px (nav 20–387 inside the screen); the home menu's "Contact us" pill was dark on dark (`#12181f` on `#081729`) — `styles.css` names `.masthead-nav .masthead-cta`, verified `#f6f3ec` on `#081729` (≈ 16.3:1). Owner screens not measured (owner's sign-in). | `tools/pages.js`, `styles.css`, `docs/IRX-HANDOVER.md` | Browser measurement on the preview: generated pages pass; home menu pill fixed and re-measured |
| 61 | P7 runtime | **Runtime, read-only, on the preview build**: `/api/health` answers the running server — `storage:"postgres"`, `version:27`, `dev:"8f145d2f58"`, `trade/road/cost/owner:true`, `ownerIndexes 5/5`, `outbox.durable:true`; `/api/state`, `/api/system` and `/api/meetings` without a session answer 401 with their errors; `/markets/saffron.html` is served 200 with its title. The two-account proof is the round-23 record (row 53). | `docs/IRX-HANDOVER.md` | Runtime read on the preview; the two-account proof of the newer modules and the owner screens not claimed |

What these rounds did not claim: the browser measurement and runtime proof of the owner
screens (they need the owner's sign-in), the two-account runtime proof of the newer modules
(payments, supplier page, meetings), and the home page's language link, `dir` attribute and
footer wording (the owner's content decision).


## 20. Round 29 — the home page fixed, P6 measured, P7 run with the test account

Zero-cost; **Build Verified** by `publish_preview` (Docker build: `pages.js`, `selftest`,
`site-test`, `http-test` and the other suites ran and passed). No migration, no DDL, no
commit, no paid call, no owner password. The test account `USR-MXPBEGMT-38F2`
(`p1.test@irx.trade`, `sales`) was signed in on the preview for the P7 test and signed out;
the browser holds no session.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 62 | R-10, R-12 | **Home page fixed**: `<html lang="en" dir="ltr">`, `og:locale` en_US; the catalogue paragraph and the footer say "Price on request" (no "indicative", no numeric price); the footer carries the visible link `فارسی — کاتالوگ` → `/fa/products/` with `lang="fa" hreflang="fa"`. `site-test` checks the home page's direction, the Persian link, the wording and that no product price is on it. | `index.html`, `tools/site-test.js` | Build Verified (`site-test`); **Browser Verified**: 430 px and 1280 px, `scrollWidth = innerWidth`, link opens `/fa/products/` (`lang="fa" dir="rtl"`, title `کاتالوگ — IRX`), no console error |
| 63 | OD-16 (new) | **AI Discovery directive recorded, not started**: global identification of buyers, producers, suppliers and all transport services (air, sea, rail, logistics, specialised trade services); no AI capability complete without implementation and a real test; zero-cost holds. Real state: **not started** — no data source, no key, no call. | `docs/IRX-OWNER-DECISIONS.md`, `docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md` (R-23), handover | Recorded only; nothing claimed |
| 64 | OD-17 (new), R-24 | **No duplicate registration; no representative commission for a record registered by AI or the manager**: `parties.create` and `acquisition.discover` refuse a repeat of the same kind and name (409 `duplicate:true`); `rewards.reward` refuses `registeredBy: "ai"` or `"manager"` and an attribution repeated for the same representative and side; `collections.approveReward` keeps `registeredBy` in the approval record (meta, one transaction). | `server/rewards.js`, `server/collections.js`, `server/acquisition.js`, `server/parties.js`, `tools/selftest.js` (7 assertions), `tools/http-test.js` (2 assertions) | Build Verified; Runtime (test account, real DB): party repeat 409, lead repeat 409; module refusals proved in `selftest` |
| 65 | P4, P3 | **Meetings page fixed and `[hidden]` buttons hidden**: `irx-meetings.html` had one parenthesis too many at the card's return (`: ""));`), so its script died at parse time and a signed-out visitor saw a blank page with "Sign out"; fixed to `: "");`. `.btn` (`display:inline-flex`) overrode `[hidden]` on the meetings, supplier and portal pages: `.btn[hidden] { display:none; }` added. `selftest` now compiles every inline script of every `irx*.html` and checks the three pages name the rule. | `irx-meetings.html`, `irx-supplier.html`, `irx-portal.html`, `tools/selftest.js` | Build Verified (`selftest`); **Browser Verified**: the meetings page renders its sign-in form, Sign out 0×0, 430 = 430, 1280 = 1280, no console error; portal Sign out 0×0; the supplier page's rule is asserted in the build and a re-measure after the fix is owed |
| 66 | R-11, P6 | **Owner pages measured at the sign-in gate** (430 px and 1280 px, no session): `/irx-command.html` (401 owner sign-in page, `lang="fa" dir="rtl"`, password only), `/irx-supplier.html` (own sign-in form, email+password+code), `/irx-meetings.html` (own sign-in form), `/irx-portal.html` (own sign-in form), `/irx.html` (401 owner sign-in page): no horizontal scroll, no business record shown, no console error. | `docs/IRX-HANDOVER.md` §3 item 9, §6 | Browser measurement on the preview; the panels behind the sign-in are not measured (need the owner's sign-in) |
| 67 | P7 | **Runtime test with the test account and Persistence after Restart**: sign-in `sales` `USR-MXPBEGMT-38F2` (real DB `postgres`); `/api/state` scoped (requests 3, offers 1, deals 2 — "Gulf Foods" absent, contacts 1, tasks 1), `/api/system` and `/api/audit` 403; meeting `MTG-MXQ6ND27-7DA5` created (it is a participant), party `BUY-MXQ6NE4U-6A4E` created (repeat 409), lead `LEAD-MXQ6NF4O-E4F2` discovered and reviewed (repeat 409), contact `C-000004` created and trashed (`TR-1797428734560`); `deal-advance` on `DEAL-000009` 403 (`records:own`); after a `publish_preview` restart the same rows were read back and `contact-back` with the basket id restored the contact (contacts 2, trash 0). `/api/rep-payments` GET answered 200 with a refusal in the body — fixed to send the module's status; re-measured 403 (`records:own`). Sign out 200. The owner side of the two-account proof is prepared in handover §6 and not run; round 23 stays history (row 53). | `server/index.js`, `docs/IRX-HANDOVER.md` §3 item 10, §6 | Runtime + Database on the preview (test account side); Persistence after Restart Verified |

Not claimed: every panel behind the owner's sign-in (P6/P2/P3/P4), the owner side of the
two-account P7 proof, any AI Discovery work (OD-16, not started), and the home page's
unidentified "Script error." console line seen in one desktop run.


## 21. Round 30 — OD-18: the intelligent global discovery engine and the central registry

Zero-cost; **Build Verified** by `publish_preview` (`selftest` and `http-test` ran and
passed; the Docker build's other suites too). No migration, no DDL, no commit, no paid call,
no external fetch. The test account `USR-MXPBEGMT-38F2` (`sales`) was signed in on the
preview for the runtime test and signed out afterwards.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 68 | OD-18 (new), R-25..R-29 | **Directive recorded, real state named**: one central intelligent discovery engine (global; every country), open taxonomy (trade actors, transport and logistics, specialised trade services), the three duplicate states (definite refused, probable → manager review, new unverified), representative activity (never an attribution), validation and confidence, source and discovery time, manager panel, access and audit; the real collection from public sources is **not started** (no data source, no key, zero-cost, OD-16). | `docs/IRX-OWNER-DECISIONS.md`, `docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md`, `docs/IRX-HANDOVER.md` | Recorded only; nothing beyond the engine is claimed |
| 69 | R-25, R-26, R-28 | **The central registry check and the discovery register**: new `server/registry.js` (normalised name, aliases, domain, registry ids, public email/phone, country/area, products/services, known relationships; classify definite/probable/new; mayAttribute). `acquisition.js`: record fields (category, group, aliases, website, registryIds, contactPublic, routes, countriesCovered, capacity, channels, registeredBy, validation, sourceHistory, lastCheckedAt), `check`, `validate`, `categoriesMerged`/`category`, `scopeList`/`scope`, `activity`/`activityReview`, `submitReview` (one pending review per company), `reviewDecide`, claims; own prefixes (`irx:leadreview:`, `irx:leadcat:`, `irx:leadscope:`, `irx:leadact:`, `irx:leadclaim:`). `db.claimMeta` (`insert ... on conflict do nothing`). `parties.js`: fields, duplicate classification (refused 409 / review 202 / approved `reviewId` / `fromLead`), `check`, `every`. `rewards.js`: attribution `partyId` checked against the registry (`registeredBy` ai/manager refused). `collections.approveReward` reads the company from `parties.find` and hands the registry. `store.js`, `server/index.js` routes (check, validate, decide, category, scope, activity, activity-review; 202 for a probable duplicate; list answers its own status; `contactPublic` for owner/manager only). | `server/registry.js`, `server/acquisition.js`, `server/parties.js`, `server/rewards.js`, `server/collections.js`, `server/db.js`, `server/store.js`, `server/index.js` | Build Verified (selftest 20 assertions, http-test 15 assertions) |
| 70 | R-27 | **Manager panel**: `irx-command.html` `VIEWS.discovery` (group gAI): the discovery register, the probable duplicates (manager review), the activities, the categories and the scopes of `/api/acquisition`; forms for validate (confirmed, flagged, suspected_duplicate, rejected, confidence, note), decide (approved/rejected with reason), activity-review, category (key, group, en, fa) and scope (name, countries, categories). | `irx-command.html` | Build Verified (`selftest` compiles the inline script and reads the view); browser behind the owner's sign-in not opened |
| 71 | R-26, R-28 | **Tests**: selftest (name key, legal form, Arabic/Persian letters, "undefined" is no name, word order, domain, definite/probable/new, relationships, mayAttribute, check, probable 202 + no party, review decide + approve registers once, unverified discovery with category/source/confidence, validation and flag note, second source in history, category refused to a rep and added by the manager (built-in not rewritten), scope and unknown category, activity never an attribution and reviewed once, no activity without a rep, two simultaneous `parties.create` → one record, two simultaneous `discover` → one lead, the panel text). http-test (party duplicate 409, lead duplicate 409, AI-registered company refused a commission 400, company not in the registry 404, check probable, probable 202, used review 404, category/scope/activity/validate over HTTP). | `tools/selftest.js`, `tools/http-test.js` | Build Verified |
| 72 | R-26, R-28 | **Runtime + Database (test account, preview, `postgres`)**: discover `LEAD-MXQD1NAY-BE7F` (AE, `forwarder`/transport, confidence 70, `registeredBy` "representative", `unverified`, sourceHistory 1, `contactPublic` null); same domain another name → **409** "the same website domain"; same name another country (DE) → **202** `REVIEW-MXQD9NIF-91A1`, repeat → **202** the same review (one pending review); check → probable; `parties.create` "P7 Runtime Buyer Co" DE → **202** `REVIEW-MXQD9P8L-B95A`; decide, category, scope, validate, activity-review and activity by `sales` → **403**; the list carried no `REVIEW-` id inside `leads` — **a prefix bug found at runtime**: `irx:acq:%` read the reviews and categories as leads (the other records now have their own prefixes; an old row is never read as a lead); `LEAD-MXQD1NAY-BE7F` and the earlier P7 rows read back after a restart (**Persistence after Restart**). | `server/acquisition.js`, `server/db.js` | Runtime + Database on the preview; the owner-triggered manager actions (decide, category, scope, validate, activity-review, record an activity) and the real collection from public sources (OD-16) not run |

Not claimed: the real collection from public sources (no source, no key, zero-cost; owner's
approved source needed), the owner-triggered manager actions, the manager panel behind the
owner's sign-in (not opened in a browser), and the two pending test reviews made before the
prefix fix (they stay orphaned rows in the dev database; test records only).

## 22. Round 31 — OD-19: the register of discovery sources

Zero-cost; **Build Verified** by `publish_preview` (`selftest` and `http-test` ran and
passed in the Docker build). No migration, no DDL, no commit, no paid call, no network
fetch, no collection from any source. The test account `USR-MXPBEGMT-38F2` (`sales`) was
signed in on the preview for the runtime test and signed out afterwards; the browser
holds no session. The accepted round-30 registry, engine, tests, runtime and restart
evidence is kept and not redone.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 73 | OD-19 (new), R-30 | **Directive recorded and the source register built**: `registry.SOURCES` (30 built-ins: `free_open` 3, `free_key` 2, `terms_review` 23, `paid` 2; trade 22, transport 11, service 3; 27 need the owner's approval, each with its domain, countries, licence and `why`); `acquisition.js` keeps the register under `irx:leadsource:`: `sourcesList`, `sourceSave` (owner/manager; built-in never rewritten; not open data → `why`), `sourceApprove` (owner only; duplicate 409), `sourceState` (paused/resumed; resumes to its prior state), `sourceReport` (day, code, error; status unchanged), `recheck` (last check; page in `sourceHistory`), `stale` (old leads and fetched sources; nothing changed). | `server/registry.js`, `server/acquisition.js`, `server/store.js`, `server/index.js` | Build Verified (selftest: 28 new assertions; http-test: 13 new assertions) |
| 74 | R-31, R-26 | **Controlled discovery path**: `discover` with a `sourceId` needs an approved source (404 unknown; 403 `source:approved` for proposed/rejected/paused), the page URL on the source's domain or a subdomain (400), and the evidence; the record keeps `sourceId` and its page in `sourceHistory`. `GET /api/acquisition?sources=1`; POST `source`, `source-state`, `source-approve`, `source-report`, `recheck`, `stale` with their gates. | `server/acquisition.js`, `server/index.js`, `server/store.js` | Build Verified; runtime (test account side) row 77 |
| 75 | R-30, R-27 | **Discovery panel**: `irx-command.html` `VIEWS.discovery` shows the sources table (access, countries, groups, status, `owner` mark, last fetch, error) and the forms `discSource`, `discSourceState`, `discSourceApprove`, `discSourceReport`, `discRecheck`; en/fa keys added. | `irx-command.html` | Build Verified (`selftest` compiles the inline script and reads the panel); browser behind the owner's sign-in not opened |
| 76 | R-30, R-31 | **Tests**: selftest (sources integrity, three groups, `*` and ISO2 countries, `free_open` no approval / others `why`, read and save rights, built-in not rewritten, save rules, approval by owner only and once, rejection reason, discover refused before approval / unknown source / wrong domain / missing page / missing evidence, subdomain, record carries `sourceId` and page, pause blocks collection and resumes to approved, fetch report and error, stale list, recheck and its rules, supplier refused); http-test (owner reads sources, scoped read-only, save/approve/pause/report/recheck/stale/list over HTTP, domain refusal 400, approved-source discovery 200). | `tools/selftest.js`, `tools/http-test.js` | Build Verified |
| 77 | R-30, R-31 | **Runtime + Database (test account, preview, `postgres`)**: `?sources=1` 200 (30 sources: proposed 30, openData 3, needsOwnerApproval 27; gleif/wikidata/overpass open, google/bing paid); list 30 sources; `source`, `source-approve`, `source-state`, `source-report` by `sales` → **403**; `discover` with proposed `wikidata` → **403** `source:approved`; `discover` with a free-text source → `LEAD-MXQF0JY3-3CA0` (OM, unverified, confidence 60, `sourceId:""`), repeat → **409**; `recheck` → 200 (`lastCheckedAt` 1797442769351, page in `sourceHistory`, history "rechecked"); `recheck` with unapproved source → 403; `stale` (future now) → 4 leads incl. the new one, no fetched source; `stale` now → 0; after a `publish_preview` restart the lead and the 30 proposed sources read back (**Persistence after Restart**); signed out 200. | `server/index.js`, `server/acquisition.js` | Runtime + Database on the preview; Persistence after Restart Verified |

Not claimed: the owner-session acts (approving or rejecting a source, adding a source,
reporting a fetch, the approved-source discovery in the browser, the panel at 430 / 1280),
the real collection from the public sources (R-29, not started, zero-cost), and the
owner-side items already left in handover §6.

## 23. Round 32 — OD-20: origin separation, the real recheck and the prepared free sources

Zero-cost; **Build Verified** by `publish_preview` (`selftest` and `http-test` ran and
passed in the Docker build). No migration, no DDL, no commit, no paid call, no mass
collection, no bounding-box sweep, no collection from any source. The test account
`USR-MXPBEGMT-38F2` (`sales`) was signed in on the preview for the runtime test and
signed out afterwards; the browser holds no session. The accepted source register, the
central registry, P5 and the earlier decisions are kept.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 78 | OD-20 (new), R-32 | **Manual entry against source discovery**: `registry.REGISTERED_BY` gains `manual`, `ORIGINS` is `source, manual`, and `mayAttribute` refuses a manual record; `rewards.reward` refuses a manual record or company (no representative commission). `acquisition.discover`: the origin is the server's answer — `source` needs a registered approved source, a https page on its domain, the evidence and the source's own name (another name is refused); `manual` needs its origin, its evidence and its registrant, is registered by `manual` whatever the body claims, and a body claiming the other origin is refused. `statsOf`/`statistics` (and `stats` in the list and `?sources=1`): `automatic` counts only records whose origin is `source` and whose source is approved now; manual and not-approved records are counted apart. | `server/registry.js`, `server/rewards.js`, `server/acquisition.js`, `server/store.js`, `server/index.js` | Build Verified (selftest, http-test); runtime row 82 |
| 79 | R-33 | **Real recheck**: `server/sourcefetch.js` (new) — controlled fetch (https, the source's domain or a subdomain, standard port, no sign-in in the URL, timeout 8 s, 200 KB cap read in chunks, at most 3 redirects each re-checked and refused off the domain, an allow-list of content types, 2 s minimum interval per source kept in `lastAutomaticAt`), page inspection (folded words, `matched`, `matchedBy`, sha256 `hash`) and the three fixed query templates (`probeUrl`). `acquisition.recheck` is now a real fetch for the owner or the manager only and an approved `free_open` source: `lastCheck`/`checks`, results `fetched`/`same`/`changed`/`not_found`/`invalid`/`gone`/`blocked`/`timeout`/`unavailable`, the fetch reported on the source, `lastCheckedAt` and `sourceHash` moved only when content was really fetched and inspected, `validation` and `status` never changed, the first source/page/evidence kept (`sourceHistoryPush`). | `server/sourcefetch.js`, `server/acquisition.js` | Build Verified (selftest with a stand-in transport and a test clock: every result and every refusal; http-test: the refusal and the real network failure path) |
| 80 | R-34 | **Prepared free sources**: `docs/IRX-DISCOVERY-SOURCES.md` (new) — GLEIF, Wikidata and Overpass examined for use, limits, licence, quality, categories, countries, extractable fields and limitations; the limited controlled test (`probe`: owner or manager, approved `free_open` source, fixed template with the cleaned name, five candidates at most, nothing written, audited `lead.source.probe`). | `docs/IRX-DISCOVERY-SOURCES.md`, `server/sourcefetch.js`, `server/acquisition.js`, `server/store.js`, `server/index.js` | Build Verified (selftest with a stand-in transport) |
| 81 | R-27, R-32 | **Discovery panel**: `irx-command.html` shows the origin and the last content check of a record and the discovery statistics line; en/fa keys added. | `irx-command.html` | Build Verified (`selftest` compiles the inline script and reads the view); browser behind the owner's sign-in not opened |
| 82 | R-32, R-33 | **Runtime + Database (test account, preview, `postgres`)**: the list 5 leads all `origin: manual` (4 older, no `sourceId`), `stats`: total 5, automatic 0, manual 5, byOrigin manual 5 / source 0; `?sources=1` 30 proposed (openData 3, needsOwnerApproval 27) with the same stats; manual discover without evidence → **400**; manual discover claiming `origin: "source"` → **400**; `discover` with the proposed `wikidata` → **403** `source:approved`; manual discover with `registeredBy: "ai"` forged → **200** `LEAD-MXQGHMFZ-57A6` (OM, `origin: "manual"`, `registeredBy: "manual"`, `registrant: "P1 Test Account"`, `sourceId: ""`, `unverified` 55, `sourceHistory` 1); `recheck` and `probe` by `sales` → **403** `party:write`; after a `publish_preview` restart the lead (origin, source, evidence, validation), the stats 5 manual and the 30 proposed sources read back (**Persistence after Restart**); signed out 200. | `server/acquisition.js`, `server/index.js` | Runtime + Database on the preview; Persistence after Restart Verified |
| 83 | P7, R-11 | **Two-account run of the newer modules (test account side) and the page measurements re-measured**: `/api/state` scoped (requests 3, offers 1, deals 2, contacts 2, tasks 1; 10 lists withheld); owner's `DEAL-000009`/`TASK-000007` → **403** `records:own`; `/api/audit`, `/api/system`, `/api/collections`, `/api/invoices`, `/api/rep-payments` and every round-32 act → 403 with its permission; `/api/acquisition`, `?sources=1`, `/api/parties`, `/api/tickets`, `/api/logistics` (`scoped:false`), `/api/meetings` 200; meeting `MTG-MXQKWFH6-AAF5` created and another id 404; party `SUP-MXQKWG66-B812` created, repeat 409; manual lead read back after a restart. Pages: `/irx-supplier.html` (sign-in card, Sign out 0×0, 430 = 430 and 1280 = 1280, fa RTL and en LTR correct, the `.btn[hidden]` fix re-measured), `/irx-meetings.html` and `/irx-portal.html` (own sign-in form after the script runs, no overflow), `/irx-command.html` and `/irx.html` (401 owner sign-in, fa/RTL, one password field). | `docs/IRX-HANDOVER.md` §3 items 9 and 15 | Runtime + Database + Browser measurement; the panels behind a sign-in and the owner side of the two-account pair stay owed |

| 84 | R-32, R-26 | **The promotion of a lead is checked**: `parties.create` with `fromLead` — the lead must exist (404), name the same company (400), not be promoted already, and its own `registeredBy` is kept (a body cannot give a manual or AI record a representative's origin); the promotion holds its own claim (`irx:leadpromote:<lead>`, `PROMOTE_PREFIX`), so one lead becomes one party record when two promotions arrive together and the company's name claim is not taken. Runtime: a promotion of another company → 400, an unknown lead → 404, a manual lead with `registeredBy: "ai"` → 200 `SUP-MXQLITEK-2F56` with `registeredBy: "manual"`, a repeat → 409, a second manual lead → `SUP-MXQLPRU6-AA90`; read back after a restart. | `server/parties.js`, `server/store.js`, `tools/selftest.js` | Build Verified (selftest: promotion of another company, unknown lead, the lead's own origin, two simultaneous promotions → one record); Runtime + Database on the preview |

Not claimed: the real `recheck` fetch and `probe` against a live source (no source is
approved by the owner on the preview; the fetch paths are covered in the build with a
stand-in transport and a test clock, and the HTTP failure path in http-test), approving
or rejecting a source, adding, pausing or resuming one and the Discovery panel at
430 / 1280 in the browser, the owner side of P6/P7, the finance and reward paths end to
end with the owner's session, and the real collection from the public sources (R-29, not
started, zero-cost).

## 24. Round 33 — OD-21: the guard of the fetch, the alternative source and the prepared first test

Zero-cost; **Build Verified** by `publish_preview` (`selftest` and `http-test` ran and
passed in the Docker build; a deliberate failing check was used once to prove the build
runs `tools/selftest.js`, then taken out). No migration, no DDL, no commit, no paid call,
no mass collection, no query repeated against Overpass. The test account
`USR-MXPBEGMT-38F2` (`sales`) was signed in on the preview for the runtime reads and
refusals and signed out afterwards (the register's `started` value stayed the process of
round 32 — the runtime reads of round 33 wrote nothing, so no restart proof was needed
for them). P5, the central registry and the accepted OD-19/OD-20 parts are kept.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 85 | R-35 | **Security of the source fetch**: `isPrivateAddress` / `hostAllowed` (IPv4 and IPv6 private, loopback, link-local, metadata and reserved ranges; `localhost`, `metadata.*`, `*.internal`, `*.local`, single-label hosts; an IP literal checked), `guardHost` (every DNS answer checked; a mixed answer refused whole; `dns_failed`), `pinnedTransport` (an https request whose `lookup` returns the checked address only — SNI and certificate verification stay for the host name; `redirect: "manual"`), every redirect target checked in full (scheme, port, sign-in, domain, host, address; `redirect_off_domain`, `bad_url`, `insecure`, `private_address` before the second request), the day's ceiling (`LIMITS.maxPerDay` 12; `daily_cap`; `fetchDay`/`fetchCount` in the source state), `safeError` (only a fixed code and sentence; no message, token or path). | `server/sourcefetch.js`, `server/acquisition.js` | Build Verified (`selftest`: 18 addresses and 10 hosts, guarded DNS, mixed answer, private and mixed answers refused before any request, four redirect targets, a redirect to a private name, a followed redirect, the leaking error, the day's ceiling, `pinnedTransport` refused, the register's `dailyCap`/`dailyLeft`) |
| 86 | R-36 | **Source health and the free alternative**: `nominatim` added to `registry.SOURCES` (31 built-ins; `free_open`; ODbL; trade, transport, service; note the alternative when Overpass is at capacity); `probeUrl("nominatim", …)` and `extractNominatim` (category:type, city, country, website, the OSM element page); `viewSource` carries `fetchCount`, `fetchDay`, `dailyCap`, `dailyLeft`; the Discovery panel's sources table shows today's count. `docs/IRX-DISCOVERY-SOURCES.md` §4.1, §12 (health table: access, rate, recent errors; GLEIF 13 LEI records read by hand; Wikidata two items; Overpass 502 at capacity twice; Nominatim two industrial landuse areas, not companies). | `server/registry.js`, `server/sourcefetch.js`, `server/acquisition.js`, `irx-command.html`, `docs/IRX-DISCOVERY-SOURCES.md` | Build Verified (`selftest`: the Nominatim query, its probe and its candidates, the second probe 429, the register view); Runtime (31 sources, nominatim view: `free_open`, three groups, ODbL, `dailyCap` 12, `dailyLeft` 12, `fetchCount` 0, `proposed`) |
| 87 | R-37 | **The prepared first real discovery test**: GLEIF's prepared query reads the public LEI record (`lei-records?filter[entity.legalName]`; country, city, legal form, registeredAs, status); `confidenceOf` (a hint, 0–100); `probe` shows each candidate with country, category or kind, page, source, confidence and the central registry's duplicate check (`definite`/`probable`/`new`) before anything is written; the Discovery panel has "Prepared test of a free source" (candidates table) and "Record a lead from an approved source" (discover). Selftest: the rehearsal `probe` → `discover` → duplicate → AI-registered company refused → statistics; candidate fields and duplicate check; the register view. | `server/sourcefetch.js`, `server/acquisition.js`, `irx-command.html`, `docs/IRX-DISCOVERY-SOURCES.md` §10–§11 | Build Verified (`selftest`: `first-discovery-rehearsal`, `candidate-fields`, the panel's actions `probe` and `discover`); the real test on the preview is prepared for the owner (handover §6 item 7, rows 3–4) |
| 88 | R-38 | **The owner's actions list**: handover §6 item 7 — eight actions, each with its page, path, prerequisite and expected result. | `docs/IRX-HANDOVER.md` §6 | Documentation; the actions themselves were not run (owner session) |
| 89 | R-35, R-36 | **Runtime reads (test account, preview, `postgres`)**: `GET /api/acquisition?sources=1` 200 with 31 sources; nominatim (`free_open`, groups trade/transport/service, ODbL, `dailyCap` 12, `dailyLeft` 12, `fetchCount` 0, `proposed`); overpass `proposed`, `errorCount` 0; gleif `proposed`, `okCount` 0, `fetchCount` 0; stats total 6, manual 6, automatic 0 (unchanged after the two POSTs — a refused request writes nothing); `probe` by `sales` → **403** `party:write`; `recheck` by `sales` → **403** `party:write`; signed out 200. | `server/sourcefetch.js`, `server/registry.js`, `server/acquisition.js` | Runtime + Database on the preview (reads and refusals only; no write, so no new restart proof) |

Not claimed (Deferred, needs the owner's session — handover §6 item 7): approving or
rejecting a source, adding one (if needed), running the prepared test and the first real
`discover` against a live source, deciding a real candidate, the browser measurement of
the Discovery panel at 430 / 1280, the two-account owner side (Finance, Supplier,
Meetings, Portal, Command Center), the finance and reward paths with the owner's session,
and the real collection from the public sources (R-29, not started, zero-cost).

## 25. Round 34 — resume: review, synthetic tests, atomic reservation and evidence

Zero-cost; **Build Verified** by `publish_preview` (the Dockerfile RUN checks completed,
including `tools/selftest.js`, `tools/http-test.js`, site test, allowlist, migration
check, matrix count, environment inventory, offline scenario, store and outbox rules).
No migration, DDL, commit, push, merge, deployment, secret change, paid call, external
communication, source activation, real fetch or company registration. P5 stays closed;
OD-18 through OD-21 accepted decisions were not rewritten. The test account was not
signed in in this round; no owner session was available.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 90 | R-35, R-36, R-37, R-38 | **Review fixes**: the source page URL is checked as written before sanitization (sign-in is refused, not cleaned); `pinnedTransport` no longer buffers past the 200 KB cap and returns the stream for bounded `readBody`; DNS resolution and body timeout return `timeout`; IPv4-translated IPv6 forms are checked; `safeUrl` only shows http/https; `activity` stores a sanitized `sourceUrl` (undefined `sourcePage` fixed); the Discovery form carries `dcReview`/approved-review id and a probable duplicate `202` refreshes the panel; Overpass places without an office/shop/company tag are `place_only`. | `server/sourcefetch.js`, `server/acquisition.js`, `irx-command.html` | Code Inspected; Build Verified (`selftest`, `http-test`) |
| 91 | R-35, R-36 | **Atomic per-source fetch reservation with no migration**: a hold in `meta` (`db.claimMeta` with an expiry), strict source state read after the hold, day count and `lastAutomaticAt` written before the request, exact-value conditional release in `finally`; `dailyReserved` skips the second cap check; `429 daily_cap` makes no request and no error; `429 in_flight` stops a second request/instance. A crash before fetch loses one day slot conservatively, never over quota. | `server/acquisition.js`, `server/sourcefetch.js` | Build Verified (`selftest` synthetic `meta` pool: 12 allowed, 13th cap, restart persistence, interval persistence, second-instance `in_flight`, no lost count) |
| 92 | R-35, R-37 | **Synthetic coverage**: public/private IPv6 translated forms, URL sanitization, DNS timeout, streamed body cap/destroy, body timeout, malformed answer, GLEIF/Wikidata/Overpass/Nominatim identity and duplicate flags, incomplete status, sign-in source URL over HTTP, and the `activity` path over HTTP. | `tools/selftest.js`, `tools/http-test.js` | Build Verified (Docker RUN `node tools/selftest.js` and `node tools/http-test.js` completed) |
| 93 | R-33, R-35, R-36, R-37 | **Runtime + Browser (safe checks only)**: preview `/api/health` 200 (`storage:"postgres"`, `version:31`, `owner:true`, `pool:true`); signed-out `/api/acquisition?sources=1` 401 `sign in first`; `/irx-command.html` at 430×932 loaded the owner sign-in gate (`IRX — sign in`). No source approval, no real fetch, no write. The Discovery panel remains behind the owner session. | preview `https://bazaar-export-8a2u--preview.freemilk.app` | Runtime Verified (safe reads); Browser Verified (sign-in gate only); Persistence after Restart **not run on real Postgres** (synthetic `meta` pool only) |

**Still open and not claimed in round 34:** owner approval of exactly one free source
(recommended first trial: GLEIF), one bounded probe (at most five candidates), manager
candidate/incomplete/ambiguous review and decision, the approved-review registration path
in the owner session, the Discovery panel at 430/1280 px in the browser, two-account
isolation and ID-access checks, finance/reward test-data paths, real Postgres restart
persistence, DNS-rebinding resistance in the actual production runtime, end-to-end
fail-closed proof on real database read failures, and any real source collection or
company registration. The next owner action is unchanged: sign in, approve one free
source, and run one prepared probe. That does not authorize mass or continuous
collection.



## 26. Round 34 continuation — review fixes, synthetic tests and build evidence

Zero-cost; **Build Verified** by `publish_preview` (the Dockerfile RUN checks
completed, including `tools/selftest.js`, `tools/http-test.js`, site test,
allowlist, migration check, matrix count, environment inventory, offline
scenario, store rules and outbox rules). No source activation, GLEIF trial, real
fetch, company registration, external communication, paid call, migration, DDL,
deployment, secret change, deletion, commit, push or merge. P5 stays closed;
OD-18 through OD-21 kept. Earlier Round 34 runtime/browser evidence remains
historical and is not claimed for this continuation.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 94 | R-30, R-31, R-35, R-37 | **Review fixes**: changing an approved custom source's `domain` or `access` returns it to `proposed` and clears its approval while keeping the day count/interval; one approved manager review is claimed once (`irx:leadreviewuse:<id>`) for a lead or a party so two concurrent requests with different countries cannot both register; failed writes release claims; `mediaType` is bounded ASCII; `body`/`status` getters are guarded; `pinnedTransport` accepts an injected request for the synthetic pin proof; synthetic tests use the test resolver instead of real DNS. | `server/acquisition.js`, `server/parties.js`, `server/sourcefetch.js`, `tools/selftest.js` | Code Inspected; Build Verified (`publish_preview` Dockerfile RUN steps) |
| 95 | R-35, R-37 | **New synthetic coverage**: source-edit approval loss, concurrent recheck `in_flight` with one request/count, one approved review in a two-request race for lead and party, pinned lookup returns the checked address with the original TLS host name, fail-closed transport/DNS/timeout/body/status/content-type errors without internal text, and scoped-account `probe` refusal. | `tools/selftest.js`, `tools/http-test.js` | Test Verified (the Docker build's `node tools/selftest.js` and `node tools/http-test.js` completed) |
| 96 | R-33, R-37, R-38 | **Status of this continuation**: no runtime or browser check was run; no real Postgres restart was run; the owner-session Discovery panel at 430/1280 px, two-account/ID-access checks, finance/reward paths and a bounded real GLEIF trial remain open. | `docs/IRX-DISCOVERY-SOURCES.md`, `docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md`, `docs/IRX-HANDOVER.md`, `docs/IRX-AUTONOMOUS-WORK-LOG.md` | Documentation only; owner action unchanged |



## 27. Round 34 continuation 2 — lifecycle locks and safe runtime reads

Zero-cost; **Build Verified** by `publish_preview` (the Dockerfile RUN checks
completed, including `node tools/selftest.js` and `node tools/http-test.js`).
No source activation, real fetch, company registration, external contact, paid
call, migration, secret change, deployment, deletion or Git operation. Previous
Round 34 runtime/browser claims remain historical and are not extended here.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 97 | R-26, R-27, R-35, R-37 | **Review lifecycle locks**: timed `irx:leadreviewopen:<hash>` and `irx:leadreviewlock:<id>` locks serialize opening, deciding and marking a review; `reviewDecide` reloads under the lock; `markReviewUsed` refuses a rejected/used review; callers handle in-flight/storage responses; `ipv6Blocked` fails closed on malformed input; pinned transport timeout covers the response body. | `server/acquisition.js`, `server/sourcefetch.js`, `server/parties.js`, `tools/selftest.js` | Code Inspected; Build Verified (`publish_preview` Dockerfile RUN steps) |
| 98 | R-35, R-37 | **Synthetic coverage added**: simultaneous probable discoveries open one pending review; simultaneous decisions decide once; a rejected review stays rejected; database read failures stop discovery, registration, probe and source-list reads with no memory answer. | `tools/selftest.js` | Test Verified (Docker build `node tools/selftest.js` completed) |
| 99 | R-33, R-35, R-37 | **Safe runtime reads on preview**: `/api/health` 200 (`storage:"postgres"`, `version:31`, `auth:true`, `pool:true`, `owner:true`, `ownerIndexes 5/5`); signed-out `GET /api/acquisition?sources=1` 401; signed-out POST acquisition/parties/reset 401 with no write. **Browser**: `/irx-command.html` 430/1280 only sign-in gate, `scrollWidth` equals viewport, no horizontal overflow; Discovery panel not opened. **Persistence**: real Postgres restart not run (no owner/test session). | preview `https://bazaar-export-8a2u--preview.freemilk.app` | Runtime Verified (safe reads); Browser Verified (sign-in gate only); Persistence Not Verified; Security runtime proofs Not Verified |

**Still open / Owner Required:** owner session for the Discovery panel at 430 and
1280 px; owner approval of one free source (first trial: GLEIF); one bounded
probe returning at most five candidates; manager review and decision; two-account
and ID-access checks; finance/reward test-data paths; real Postgres restart
persistence; real production DNS-rebinding, network-timeout and DB-disruption
proofs; and any real source collection or registration. P5 remains closed.



## 28. Round 35 — Discovery panel workflow and GLEIF readiness

Zero-cost; no source activation, real fetch, real company registration, paid
call, external message, migration, secret change, deployment or Git operation.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 100 | R-27, R-30, R-36, R-37 | **Discovery panel UX**: summary chips (sources/approved/pending reviews), quota left, candidate "Use" prefill of the lead form, quick Review "Decide", Lead "Check" and Source "Use" buttons, and a posting lock that disables forms during a request to stop duplicate taps. | `irx-command.html` | Code Inspected; Build Verified (`publish_preview` Dockerfile RUN steps); Browser panel behind owner session Not Verified |
| 101 | R-34, R-36 | **GLEIF shape readiness**: `extractGleif` reads array-shaped `relationships["lei-records"].data` as well as the object shape and keeps the five-candidate limit; synthetic test added. | `server/sourcefetch.js`, `tools/selftest.js` | Code Inspected; Build Verified; Test Verified (synthetic) |



## 29. Round 36 — Stage B: the core trade workflows (Phase B of the roadmap)

Zero-cost; **Build Verified** by CI on the isolated branch `stage-b/verify`
(commit `c6ef69e`, run 50190220397, job 154785340856, Node v22.23.5): every
step exited 0. No migration, no DDL, no real database, no secret change, no
preview publish, no deploy, no merge and no push to `main`. The scope and the
acceptance criteria were recovered from `docs/IRX-FINAL-IMPLEMENTATION-ROADMAP.md`
§ Phase B (B1–B10).

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 102 | B1, B10, TRD-02 | **The buyer's edit of its own case**: `request.edit` corrects a term while the case is before `validated` (refused after it), keeps both values in one history line (`changed` and `note`), refuses an empty required field and an unknown trade path, and carries its audit line. `store.requestEdit` checks the owner of the row (another account 403), route `POST /api/requests {action:"edit"}`. `request-create` now carries `incoterm`, so the matching engine reads the term the case names. | `server/request.js`, `server/store.js`, `server/index.js`, `server/actions.js` | Build Verified (selftest 903, store-test exit 0, http-test 729: buyer corrects 20→25 tons and the history shows both, other account 403, supplier 403, refused edit changes nothing) |
| 103 | B2 | **The supplier's own file and its answer**: an account is linked to one intake id (`intakeId` on the account, session record and `/api/auth/me`; the store refuses an unknown file before an account is made). Route `/api/supplier-file` reads that file and answers the owner's request for information while the file is `needs_info`; the file leaves `needs_info` to `under_review`, answer and history kept; another file's id and an unlinked account are refused 403. `irx-supplier.html` shows the file and the answer form. | `server/accounts.js`, `server/auth.js`, `server/scope.js`, `server/showcase.js`, `server/store.js`, `server/index.js`, `server/rbac.js`, `irx-supplier.html` | Build Verified (store-test, http-test: invite with unknown file 404, own file 200, needs_info answer 200, second answer 400, cross-file 403; selftest file rule) |
| 104 | B4, LOG-02 | **Trade path and delivery capability**: `costing.deliveryLevels` accepts only EXW…DDP (one list); `showcase.delivery` validates levels and certificates; `supplier-create`, `parties.create` and `parties.product` carry the trade path (the four of `request.PATHS`) and the levels; `matching.score` finds a supplier by its declared levels at company or product level; the buyer's portal labels the path and filters by the four paths. | `server/costing.js`, `server/showcase.js`, `server/actions.js`, `server/parties.js`, `server/matching.js`, `irx-portal.html` | Build Verified (selftest, http-test: CIF supplier found with the delivery reason; bad level/path 400; portal pathPick) |
| 105 | B6, LOG-01 | **The service-provider registry**: `server/providers.js` (one record per provider in `meta`: name, country, kinds of `services.KINDS`, licence number and validity, contact private to owner/manager/compliance, rating; duplicate refused; expiry computed). `services.create` accepts a provider id (`PRV-…`) that must exist and keeps it on the request; route `/api/providers`. | `server/providers.js`, `server/services.js`, `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest, store-test, http-test: duplicate 409, bad kind 400, expired true, two requests name the id, unknown id 404, contact withheld from sales) |
| 106 | B8 | **The duplicate check across the entities**: `server/dedupe.js` (one check over the normalised name, domain, e-mail, phone, registry/trade and tax id; groups with ids and reasons; no merge, no private value). Route `GET /api/dedupe`. | `server/dedupe.js`, `server/store.js`, `server/index.js`, `server/rbac.js` | Build Verified (selftest, store-test, http-test: a company and its buyer row reported as one group with both ids; 401/403) |
| 107 | B9 | **The company 360 view**: `store.companyView` joins a company's cases, deals, contacts and messages by its id, scoped to the caller (a scoped account reads only its own rows; contact private), route `GET /api/company`, page `irx-company.html`. | `server/store.js`, `server/index.js`, `server/rbac.js`, `irx-company.html` | Build Verified (store-test, http-test: owner sees both cases, scoped account only its own, supplier 403, unknown 404, page served) |
| 108 | B1, B3, B5 | **The three already in the tree stand on the Stage B run**: the buyer account and its scoped case read (`BUY-01`, `scope.buyerLink`), the supplier/product verification split (`PRT-01`), and the one case engine (`ensureCase` calls `requestEngine.open`). | `server/request.js`, `server/actions.js`, `server/scope.js`, `server/parties.js` | Build Verified by the same CI (Stage A suites: stage-a-gap 15, http-test Stage A part; store-test) |

Test output of job 154785340856 (Node v22.23.5, memory mode, no database):
`pages.js` 42 pages / 43 urls; `secret-scan.js` 247 files, no key; `site-test.js`
69; `publish-site.js --check` 75 files; `migration-check.js` 20; `matrix-count.js`
110 rows; `env-check.js` 30 names; `selftest.js` 903 checks passed, exit 0;
`store-test.js` exit 0 (KNOWN GAP line); `http-test.js` 729 checks passed,
exit 0; `stage-a-gap-test.js` 15 checks passed, exit 0; `outbox-test.js` 15;
`offline-test.js` 13.

Not claimed: real PostgreSQL persistence or transactions for the new modules
(no database is opened in CI); browser/phone measurement of `irx-company.html`
and the changed portal/supplier pages; a new static-site page (the three pages
are served by the server like the portal and supplier pages and are not in
`tools/site-files.js`); any merge, deploy, preview publish or migration.


## 30. Round 37 — Stage B: آزمون یکپارچگی PostgreSQL و آزمون مرورگر واقعی در CI

صفر هزینه؛ **Test Verified** روی شاخهٔ `stage-b/verify`، commit `c9da5e1`
(run `50199435122`، job `154816737304`، **success**، 55s، Node `v22.24.0`).
هیچ migration روی دیتابیس واقعی، هیچ secret، هیچ preview publish، هیچ
deploy، هیچ merge و هیچ push به `main` انجام نشد. گزارش کامل:
`docs/STAGE-B-INTEGRATION-REPORT.md`.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 109 | Stage B acceptance (گام ۱) | **آزمون یکپارچگی PostgreSQL**: `tools/stage-b-pg-test.js` — فقط با `IRX_PG_TEST_URL`، پایگاه موقت `irx_test` در container `postgres:16-alpine` همان job، `drop schema public cascade/create`، اعمال واقعی migrationهای ۰۰۱ تا ۰۰۵ با `tools/migrate.js`، سپس سرور واقعی روی همان پایگاه: پروندهٔ تأمین‌کننده و پاسخش، ویرایش خریدار و `owner_id`/payload، جداسازی حساب‌ها، مجوزها (۴۰۳/۴۰۴/۴۰۰)، دفتر ارائه‌دهندگان و `providerIds`، نمای ۳۶۰ و dedupe، ردیف‌های audit، Restart واقعی، Rollback واقعی با trigger خطا، و جدول‌های ناموجود (`a missing table`). | `tools/stage-b-pg-test.js` (new)، `.github/workflows/ci.yml` (سرویس postgres و سه step) | Test Verified (CI: migrations 001–005 applied، ۴۶ جدول؛ `stage-b-pg: 60 checks passed on PostgreSQL (restart, rollback, ownership, permissions, error paths)`؛ log موتور: `ERROR: stage b rollback test` و `ERROR: relation "audit_event" does not exist`) |
| 110 | Stage B acceptance (گام ۲) | **آزمون مرورگر واقعی**: `tools/browser-test.js` — Chrome واقعی روی runner از طریق DevTools Protocol و WebSocket داخلی Node، بدون هیچ بستهٔ npm تازه؛ دو اندازهٔ ۴۳۰×۹۳۲ و ۱۲۸۰×۸۰۰؛ صفحه‌های `irx-company.html`، `irx-supplier.html` و `irx-portal.html`؛ ورود واقعی، دیدن داده، پاسخ پرونده، فیلتر مسیر، ثبت درخواست، سوئیچ فارسی/RTL، سرریز افقی، نام و اندازهٔ ≥۲۴px، خطای کنسول صفر و زمان بار < ۸s؛ تصاویر در Artifact `browser-shots`. | `tools/browser-test.js` (new)، `.gitignore` (`browser-shots/`)، `.github/workflows/ci.yml` | Test Verified (CI: `Chrome/159.0.8154.58`، `101 checks passed, phone 430x932 and desktop 1280x800`؛ Artifact `browser-shots`، ۶ فایل، 673484 بایت، ID 17183274683) |
| 111 | B6, B2, B9, B10 | **نقص واقعی ۱**: `providers` در `store.init` به pool وصل نمی‌شد؛ دفتر ارائه‌دهندگان روی PostgreSQL پس از Restart از دست می‌رفت. **نقص واقعی ۲**: حساب مدیر با یک رمز روی نصبی که `OWNER_MFA_SECRET` ندارد ۴۰۳ می‌گرفت («این نقش احرازگر می‌خواهد و حساب ندارد»)، پس صفحه‌های Stage B «Wrong address or password» نشان می‌دادند. **نقص واقعی ۳**: ستون `suppliers_intake.body` از نوع `jsonb` است و `db.read` آن را با `JSON.parse` می‌خواند، پس از Restart سطوح، پاسخ‌ها و history پرونده از دست می‌رفت. **نقص واقعی ۴**: شناسهٔ پاسخ خدمت فقط میلی‌ثانیه بود (`ANS-…`) و دو پاسخ هم‌میلی‌ثانیه هم‌شناسه می‌شدند؛ انتخاب پاسخ اول می‌توانست پاسخ دوم را پیدا کند. | `server/store.js`، `server/accounts.js`، `server/db.js`، `server/services.js` | Test Verified (commit `268d982`، `7b065ff`، `c9da5e1`؛ هر چهار مورد با اجرای واقعی CI پیدا و رفع شدند؛ http-test 729 و هر دو مجموعهٔ Stage B پس از رفع سبز) |
| 112 | B1, B2, B9, B10 (نمایش/دسترس‌پذیری) | **اصلاح صفحه‌ها**: نبود پنل تودرتو در `irx-company.html`؛ `role=alert` و `role=status`؛ `scope=col` روی سرستون‌ها؛ `aria-pressed` روی دکمه‌های زبان؛ `<link rel="icon" href="data:," />` در هر سه صفحه (خطای ۴۰۴ کنسول)؛ برچسب‌های فارسی مسیر تجارت در `irx-portal.html`؛ صفحهٔ تأمین‌کننده برای حساب بدون `supplierId` دیگر `/api/state` و `/api/logistics` (۴۰۳) را صدا نمی‌زند. | `irx-company.html`، `irx-supplier.html`، `irx-portal.html` | Test Verified (آزمون مرورگر: سرریز، نام/اندازهٔ کنترل‌ها، زبان/RTL، خطای کنسول صفر، در هر دو اندازه) |

خروجی واقعی job 154816737304 (Node `v22.24.0`): `selftest.js` 903 (exit 0)؛
`store-test.js` exit 0؛ `http-test.js` 729 (exit 0)؛ `stage-a-gap-test.js`
15 (exit 0)؛ `outbox-test.js` 15؛ `offline-test.js` 13؛
`stage-b-pg-test.js` 60 بررسی روی PostgreSQL (exit 0)؛ `browser-test.js`
101 بررسی (exit 0)؛ Artifact `browser-shots` بارگذاری شد.

ادعا نمی‌شود: اجرای migration روی دیتابیس واقعی (live)، آزمون Safari/iOS/
Firefox، بازبینی چشمی تصاویر Artifact، بار همزمان/کارایی روی PostgreSQL
واقعی، Merge/Deploy/Publish. این‌ها تصمیم مالک یا دور بعد است.


## 31. Round 38 — تثبیت Stage B، تطبیق P1→P2، داشبورد موبایل و آمادگی انتشار

صفر هزینه؛ **Test Verified** روی `stage-b/verify`، commit `9c35728`
(run `50204786930`، job `154834493687`، **success**، 1m5s، Node `v22.24.0`).
هیچ Merge، Push به `main`، Deploy، Preview publish، Secret change یا
Migration روی دیتابیس واقعی انجام نشد. Stage B بازگشایی نشد.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 113 | P1 1.3، P1 1.10 | **`contact-channel` در `scope.CHANGES`**: حساب محدود می‌تواند کانال مخاطب خودش را بردارد (پیش‌تر ۴۰۳ «این نقش هنوز اجازهٔ این تغییر را ندارد»). | `server/scope.js` | Test Verified (CI-PG: برداشتن کانال، حذف و بازیابی مخاطب با حساب B؛ ۴۰۳ حساب C) |
| 114 | D9-04، PLT-05، R-11 | **داشبورد تلفن در دو پنل و یک صفحه**: نوار Pipeline، ردیف نقشه/دستیار، ردیف نمودارها و پل ارتباطات در ≤۷۶۰px پنهان شد؛ سه پنل به دو پنل و ارتفاع ۹۳۲px (۱ صفحه) رسید؛ سوییچ دستگاه `min-height:24px` (۲۳px بود)؛ `aria-label` روی جستجو؛ favicon `data:,`؛ آزمون WebGL پیش از ساخت renderer (خطای کنسول در دستگاه بدون WebGL)؛ اصلاح آکولاد `@media (max-width:760px)` تا قواعد ریل/سوییچ در دسکتاپ هم اعمال شود (دکمهٔ منو پنهان، سوییچ با استایل). | `irx-command.html` | Test Verified (CI-Chrome: تلفن `screens=1, height=932, panels=2, kpiCols=2`؛ فارسی تلفن `screens=1, panels=2`؛ دسکتاپ `screens=1.66, height=1331, panels=9, kpiCols=5`؛ فارسی دسکتاپ `1.97/9`؛ 121 بررسی؛ Artifact `browser-shots` ۱۰ فایل، ID `17185674624`) + **iOS-WebKit**: تلفن ۴۳۰×۹۳۲ `screens=1, panels=2, kpiCols=2, small=[]`؛ فارسی RTL `dir=rtl, panels=2`؛ دسکتاپ `burger=none, devHeight=25, rail=236, kpiCols=5`؛ سه صفحهٔ Stage B ۴۳۰ بدون سرریز و RTL سالم |
| 115 | P1 1.4، 1.3، 1.17، 1.18؛ P1 1.10 | **آزمون PostgreSQL واقعی برای CRUD/آرشیو/حذف/بازیابی/وضعیت/مجوزها/داده قدیمی**: ۲۴ بررسی تازه (مجموع ۸۴) — `request-archive`/`unarchive`؛ `request-delete`/`back`؛ `contact-create`/`contact-channel`/`contact-delete`/`contact-back`؛ `buyer-advance` و `task-create`/`task-done`؛ ماتریس ۱۵ مسیر برای بی‌نشست/فروش/تأمین‌کننده/مالک؛ `/api/migration-status` (مالک ۲۰۰ با پنج `applied@`، فروش ۴۰۳)؛ ماندگاری همه پس از Restart؛ ردیف قدیمی `requests` با `note` ساده و `owner_id NULL` (درج مستقیم) — خواندن مالک، پنهان از حساب محدود، ۴۰۳ ویرایش/آرشیو، حفظ یادداشت پس از بازنویسی. | `tools/stage-b-pg-test.js` | Test Verified (CI: `stage-b-pg: 84 checks passed on PostgreSQL (restart, rollback, ownership, permissions, error paths)`؛ log موتور: `ERROR: stage b rollback test`، `ERROR: relation "audit_event" does not exist`) |
| 116 | PLT-05 | **آزمون Chrome برای داشبورد**: `commandScenario` — ورود مالک از دروازهٔ سرور (`#f`)، اندازه‌گیری پنل/کارت/سرریز/نام و اندازهٔ کنترل‌ها/RTL فارسی، اسکرین‌شات `command-*.png`. | `tools/browser-test.js` | Test Verified (CI: 121 بررسی، exit 0) |
| 117 | R-35، R-11، P1 1.16 | **شواهد iOS/WebKit و Preview**: صفحه‌های فعلی از `raw.githack` روی commit `9c35728` در WebKit همین iPhone (تلفن و دسکتاپ، RTL) رندر و اندازه‌گیری شدند؛ Preview منتشرشده قدیمی است (`irx-company.html` ۴۰۴) و `/api/health` آن `storage:postgres, version:31, dev:8f145d2f58, owner/ownerIndexes 5/5, trade/road/cost true` را می‌دهد؛ `/api/migration-status` بدون نشست ۴۰۱. | `irx-command.html`، اسناد | iOS-WebKit Verified (بدون سرور)؛ Preview Runtime Verified (خواندن) |
| 118 | P1/P2 acceptance | **تطبیق کامل P1→P2 و آمادگی انتشار**: سند تطبیق ۱۹ معیار P1 و ۱۴ معیار P2 با سطح شاهد (CI-PG/CI-HTTP/CI-CHROME/iOS-WebKit/کد/شکاف/BLOCKED)؛ سند آمادگی انتشار (وابستگی‌ها، محیط، امنیت، migration و برگشت، اقدام‌های مالک). | `docs/P1-P2-ACCEPTANCE-VERIFICATION.md`، `docs/RELEASE-READINESS-STAGE-B.md`، `docs/ROUND-38-P1-P2-MOBILE-READINESS.md` | سند؛ شواهدش همان CI و iOS-WebKit بالا |

خروجی واقعی job 154834493687: `selftest` 903؛ `store-test` exit 0؛
`http-test` 729؛ `stage-a-gap` 15؛ `outbox` 15؛ `offline` 13؛
`stage-b-pg` 84؛ `browser-test` 121؛ Artifact `browser-shots` ۱۰ فایل،
1,479,045 بایت.

ادعا نمی‌شود: اجرای migration روی دیتابیس واقعی (live)؛ Publish/Deploy/
Merge؛ آزمون Safari دسکتاپ، Firefox و Android؛ بازبینی چشمی نهایی توسط
مالک؛ فراخوانی واقعی مدل/کانال (هزینه/کلید)؛ آزمون مالی/لجستیک روی
PostgreSQL فعلی؛ پیاده‌سازی شکاف‌های feature-ای P1/P2 فهرست‌شده (فیلدهای
کامل مخاطب، تحریم، اتاق مذاکره، اتاق قرارداد، چند حساب کانال، CSV بازار،
برچسب کامل نمونه).


## 32. Round 39 — کارت کامل مخاطب، ویرایش و یکتایی، تعارض دو سرور روی Postgres، پیام و قانون پیام اول

صفر هزینه؛ **Test Verified** روی `stage-b/verify`، commit کد `60920f1`
(run `50274644782`، job `155065361977`، **success**، 1m10s، Node `v22.24.0`).
هیچ Merge، Push به `main`، Deploy، Preview publish، Secret change یا
Migration روی دیتابیس واقعی انجام نشد. Stage B بازگشایی نشد؛ همهٔ B1–B10 و
شواهد دور ۳۸ حفظ شد.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 119 | P1 1.1 | **کارت کامل مخاطب و ویرایش**: `contact-create`/`contact-edit` با ۱۳ فیلد (نام، عنوان، کانال، شرکت، کشور، شهر، ایمیل، تلفن، نقش، زبان، برچسب‌ها، وضعیت، یادداشت)؛ ایمیل نرمال و اعتبارسنجی‌شده (بد ۴۰۰)، تلفن ≥۷ رقم، برچسب یکتا؛ ویرایش فقط فیلدهای داده‌شده را عوض می‌کند؛ ذخیره در Postgres با ستون `contacts.email` (001) و ردیف `meta` با کلید `irx:contactcard:<id>` در همان تراکنش؛ خواندن ادغام؛ `scope.CHANGES` نوع `contact-edit`؛ صفحهٔ `VIEWS.contacts` با فرم کامل و شیت جزئیات (`openDetail`/`saveDetail`، ۱۳ فیلد). | `server/actions.js`، `server/db.js`، `server/scope.js`، `irx-command.html` | Test Verified (CI-PG: ۸ بررسی تازه — کارت/ستون/meta/ویرایش/۴۰۳ حساب C/۴۰۰ مالک/ماندگاری؛ CI-HTTP: ۴ بررسی؛ CI-Chrome: ۱۳ فیلد در شیت، ویرایش و بازخوانی در ۴۳۰ و ۱۲۸۰؛ `selftest`: ۸ بررسی) |
| 120 | P1 1.2 | **یکتایی ایمیل و تلفن**: ایمیل در ستون `contacts.email` نوشته می‌شود و ایندکس `contacts_email_once` واقعاً اعمال می‌شود؛ ثبت دوم/ویرایش تکراری ۴۰۹ و بدون نوشتن؛ تلفن در هر دفترچهٔ حساب جدا (دو حساب یک شماره را می‌توانند)؛ فهرست `records` با ایمیل/تلفن تکراری ۴۰۹؛ `23505` در `store.commit` به ۴۰۹ نه ۵۰۳. | `server/actions.js`، `server/db.js`، `server/store.js` | Test Verified (CI-PG: ایندکس 001، ۴۰۹ ساخت و ویرایش، ۴۰۹ پس از Restart؛ CI-HTTP: ۴۰۹ حافظه و بلوک جداسازی؛ `selftest`: ۶ بررسی) |
| 121 | P1 1.18 | **حذف/بازیابی پیام روی Postgres**: ساخت، حذف به سطل (`kind:"message"`)، ۴۰۳ حساب C برای `message-back`، بازگردانی حساب B با همان شناسه/متن/مالک، خواندن پس از Restart. | `tools/stage-b-pg-test.js` | Test Verified (CI-PG: ۳ بررسی + بررسی Restart) |
| 122 | P1 1.15 | **تعارض واقعی دو سرور روی یک پایگاه**: دو سرور جدا (`8135`/`8139`) روی یک Postgres، نسخهٔ یکسان، دو `records` هم‌زمان با یک `at` → یکی ۲۰۰ و دیگری ۴۰۹، ردیف برنده در پایگاه و بازنده نه، نسخه `+1` (قفل ردیف `meta`). | `tools/stage-b-pg-test.js` | Test Verified (CI-PG: ۳ بررسی) |
| 123 | P1 1.19 | **آزمون نام‌دار قانون پیام اول**: `SYSTEM` از `server/assistant.js` صادر شد و `selftest` سه بخش قانون را روی همان متن می‌سنجد؛ رفتار مدل آزموده نشده (کلید/هزینه). | `server/assistant.js`، `tools/selftest.js` | Test Verified (CI-SELFTEST: ۱ بررسی) |
| 124 | Stage A/B fixes | **رفع‌های پیدا شده در CI**: `23505`→۴۰۹؛ شکل SQL پاک‌سازی کارت‌ها برای پایگاه بدل Stage A (`stage-a-gap` شکست و با `select`+`delete` شناخته‌شده سبز شد)؛ ۴۰۳ scope برای مخاطب ناموجود با حساب محدود (آزمون با مالک برای ۴۰۰)؛ خواندن شیت پس از ذخیره در آزمون Chrome (به‌جای `state` داخل IIFE). | `server/db.js`، `server/store.js`، `tools/stage-b-pg-test.js`، `tools/http-test.js`، `tools/browser-test.js` | Test Verified (CI: run `50272507633` شکست و پس از رفع، run `50274644782` سبز) |
| 125 | P1/P2 acceptance | **به‌روزرسانی سند تطبیق و آمادگی انتشار**: ردیف‌های 1.1، 1.2، 1.15، 1.18، 1.19 و بخش‌های ۳/۴/۵ با شواهد واقعی این دور؛ سند آمادگی انتشار روی commit و شماره‌های CI تازه؛ بررسی فقط‌خواندنی Preview: لینک قدیمی `bazaar-export-8a2u--preview.freemilk.app` برای `/api/health` و `/api/migration-status` ۴۰۴ («There's no site here» — چیزی منتشر نیست). | `docs/P1-P2-ACCEPTANCE-VERIFICATION.md`، `docs/RELEASE-READINESS-STAGE-B.md` | سند؛ شواهدش همان CI بالا + ۲ درخواست خواندن به Preview |

خروجی واقعی job 155065361977: `selftest` 913؛ `store-test` exit 0؛
`http-test` 736؛ `stage-a-gap` 15؛ `outbox` 15؛ `offline` 13؛
`stage-b-pg` 98؛ `browser-test` 128؛ Artifact `browser-shots` ۱۲ فایل،
1,812,938 بایت، ID `17215564778`. اعداد داشبورد: تلفن `screens=1, height=932,
panels=2, kpiCols=2`؛ فارسی تلفن `screens=1, panels=2`؛ دسکتاپ `screens=1.66,
height=1331, panels=9, kpiCols=5`؛ فارسی دسکتاپ `screens=1.97, panels=9`.

ادعا نمی‌شود: اجرای migration روی دیتابیس واقعی (live)؛ Publish/Deploy/Merge؛
آزمون Safari دسکتاپ، Firefox و Android؛ اجرای واقعی مدل با قانون پیام اول؛
شکاف‌های باقی‌ماندهٔ P1/P2 (1.3 پیوند تأمین‌کننده از HTTP، 1.5، 1.12/1.13،
1.14، 2.5/2.6، 2.9، 2.12، 2.13، 2.14)؛ آزمون مالی/لجستیک/جلسه/تیکت/نشست
روی PostgreSQL فعلی؛ Preview قدیمی.



## 33. Round 40 — تکمیل شکاف‌های واقعی IRX: تحریم، اتاق مذاکره و قرارداد، CSV بازار، چند حساب کانال، برچسب نمونه و آزمون PG مالی/لجستیک/جلسه/تیکت/نشست

صفر هزینه؛ **Test Verified** روی `stage-b/verify`، commit کد `cbd7007`
(run `50352841752`، job `155334350287`، **success**، 57s، Node `v22.24.0`).
هیچ Merge، Push به `main`، Deploy، Preview publish (یا `publish_preview`)،
Secret change یا Migration روی دیتابیس واقعی انجام نشد. Acquisition paused
است. همهٔ B1–B10 و شواهد دور ۳۸ و ۳۹ حفظ شد.

| # | Register row | Change | File | Evidence |
|---|---|---|---|---|
| 126 | P1 1.3 | **برداشتن پیوند تأمین‌کننده از پرونده از مسیر HTTP**: `supplier-remove` بدون دلیل ۴۰۰ و با دلیل ۲۰۰؛ تأمین‌کننده `removed` می‌شود، پیشنهادش روی پرونده می‌ماند و مکاتبهٔ همان تأمین‌کننده می‌ایستد (`supplier-note` بعدی ۴۰۰). روی HTTP، قواعد و PostgreSQL آزموده شد. | `server/request.js`، `server/actions.js`، `server/index.js` | Test Verified (CI-HTTP: ۴۰۹/۲۰۰/۴۰۰؛ CI-PG بخش ۵؛ CI-SELFTEST) |
| 127 | P1 1.5 | **چند تأمین‌کننده روی یک پرونده با مکاتبهٔ جدا**: `supplier-add` دوم ۴۰۹، پیشنهاد هر تأمین‌کننده جدا، یادداشت هر کدام فقط در رشتهٔ خودش، تأمین‌کنندهٔ ناموجود ۴۰۴/۴۰۰؛ در HTTP و PG با دو تأمین‌کننده و دو پیشنهاد و دو رشته آزموده شد. | `server/request.js`، `server/actions.js` | Test Verified (CI-HTTP؛ CI-PG؛ CI-SELFTEST) |
| 128 | P1 1.12 | **فیلتر ضد دورزدن روی متن پیام**: `showcase.signs` تاریخ ISO را تلفن نمی‌شمارد (`deadline: "2026-03-01"` دیگر-held نمی‌شود) و تلفن حداقل ۷ رقم می‌خواهد؛ پیام با ایمیل/تلفن/لینک/آیدی/QR/قیمت `held:true` با پرچم‌ها و صندوق خروجی تا آزادسازی مالک نوشته نمی‌شود. | `server/showcase.js`، `server/actions.js`، `server/db.js` | Test Verified (CI-SELFTEST؛ CI-HTTP: پیام held، صف خالی، release/reject؛ CI-PG: held/review + Restart) |
| 129 | P1 1.13 | **پاک‌سازی متادیتای تصویر پیش از نگهداری**: `documents.stripMetadata` قطعهٔ APP1 (EXIF) را از JPEG و `tEXt/iTXt/zTXt/eXIf` را از PNG برمی‌دارد؛ بایت‌ها، `sha256`، `withoutMetadata` و پاسخ raw همان فایل پاک‌شده‌اند و پیکسل‌ها دست‌نخورده؛ فایل غیرتصویری همان‌گونه می‌ماند. | `server/documents.js`، `tools/selftest.js` | Test Verified (CI-SELFTEST؛ CI-HTTP: JPEG EXIF؛ CI-PG: JPEG بدون EXIF در meta و پس از Restart) |
| 130 | P1 1.14 | **دفتر تحریم با فهرست خود مالک و غربالگری**: `server/sanctions.js` — دفتر مالک از منبع رسمیِ نام‌برده‌شده (`irx:sanction:<id>`، `irx:sanctionscreen:<id>`)؛ فقط مالک می‌افزاید/برمی‌دارد (نام تکراری روی همان فهرست ۴۰۹)، فقط مالک/مدیر/compliance غربال می‌کند (فروش ۴۰۳)، نام یا alias در یک شکل نرمال (حروف عربی/فارسی یکسان) مقایسه می‌شود، هر غربالگری با `listSize`، `matches`، `sameCountry` و یادداشت «not a legal clearance» یک بار نوشته می‌شود و پس از برداشتن ردیف، سابقهٔ غربالگری می‌ماند. هیچ فهرست زنده‌ای fetch نمی‌شود؛ منبع/متن حقوقی تصمیم مالک است. | `server/sanctions.js`، `server/store.js`، `server/index.js` | Test Verified (CI-SELFTEST: نرمال‌سازی/alias؛ CI-HTTP: add/۴۰۹/۴۰۳/غربال/remove؛ CI-PG: ردیف meta، غربال hit/miss، Restart) |
| 131 | P1 2.5, 2.6 | **چند حساب کانال برای یک مخاطب و آیکون/باز کردن همان مکالمه**: `contact-account-add`/`contact-account-remove` (کانال از شش‌گانه، هندل بدون `@` مقایسه نرمال، تکراری ۴۰۹، بد ۴۰۰، حداکثر ۱۰، برداشتن یکی بقیه را نگه می‌دارد)؛ حساب‌ها در کارت `irx:contactcard:<id>` می‌مانند؛ `VIEWS.contacts` برای هر حساب دکمهٔ `data-openchat` با آیکون کانال و نام دسترس‌پذیر و اندازهٔ ≥۲۴px می‌سازد و کلیک آن صفحهٔ پیام‌ها را فیلترشده به همان حساب باز می‌کند. | `server/actions.js`، `server/db.js`، `irx-command.html` | Test Verified (CI-HTTP: add/دوباره ۴۰۹/کانال بد ۴۰۰/remove؛ CI-PG: حساب‌ها در کارت و Restart؛ CI-CHROME: دو دکمه، نام و اندازه، کلیک → `#/messaging` با `browser_buyer`) |
| 132 | P2 2.9 | **اتاق مذاکرهٔ مدیرمحور**: `server/negotiations.js` — یک رشته به ازای هر پرونده و تأمین‌کننده (`irx:neg:<id>`، تکرار `open` همان رشته)، ارسال دو طرف فقط با حساب کانال همان طرف (`account` و `channel`)، یک `requestId` یک رویداد، بستن فقط مالک/مدیر با دلیل و یک بار، بسته پیام نمی‌گیرد، خواندن محدود (مالک/مدیر همه؛ تأمین‌کننده رشتهٔ خودش؛ صاحب پرونده رشتهٔ خودش؛ بقیه ۴۰۳). | `server/negotiations.js`، `server/store.js`، `server/index.js` | Test Verified (CI-SELFTEST؛ CI-HTTP؛ CI-PG: دو طرف، ۴۰۳، ۴۰۹ بستن دوم، ۴۰۰ پس از بستن، Restart) |
| 133 | P2 2.12 | **اتاق قرارداد (قرارداد/پیش‌فاکتور/فاکتور/گواهی)**: `server/contracts.js` — سند از پرونده و تأمین‌کنندهٔ هنوز روی پرونده (`irx:contract:<id>`)؛ پیش‌نویس ویرایش می‌شود، نهایی‌شدن snapshot و `sha256` را قفل می‌کند، ویرایش پس از نهایی ۴۰۰ و نهایی دوم ۴۰۹؛ پذیرش خریدار (صاحب پرونده) و تأمین‌کننده (حساب همان تأمین‌کننده) هر کدام یک بار، هر دو → `agreed`؛ بایگانی با دلیل توسط مالک/مدیر یک بار؛ نسخهٔ جدید نسخهٔ قدیم را `superseded` می‌کند و digest و پذیرش‌هایش می‌مانند. متن حقوقی هنوز تصمیم مالک است. | `server/contracts.js`، `server/store.js`، `server/index.js` | Test Verified (CI-SELFTEST؛ CI-HTTP: ساخت/ویرایش/قفل/۴۰۹/پذیرش دو طرف/بایگانی/نسخه؛ CI-PG: همان + ردیف meta + Restart) |
| 134 | P2 2.13 | **ورود CSV بازار با بازبینی و تأیید مالک**: `server/marketstore.js` + `market.csv`/`market.moment` — CSV با هدر ستون‌های قیمت خوانده می‌شود (`shared/p1.js` `rows`)، هر سطر با `market.record` سنجیده می‌شود؛ بازبینی (`irx:marketreview:<id>`) هر سطر را می‌شمارد (معتبر/بد با شماره خط و دلیل/تکراری در فایل یا قبلاً ثبت‌شده)، هیچ چیزی پیش از تأیید مالک ثبت نمی‌شود؛ تأیید هر کاندید را یک بار می‌نویسد (`irx:price:<id>`) و ثبت‌شده‌ها را رد می‌کند؛ رد با دلیل و یک بار؛ نمای عمومی فقط `GLOBAL_REFERENCE_PRICE` و بدون نام تأمین‌کننده. هیچ منبع زنده‌ای وصل نشد؛ منبع بازار تصمیم مالک است. | `server/marketstore.js`، `server/market.js`، `server/store.js`، `server/index.js` | Test Verified (CI-SELFTEST؛ CI-HTTP: بازبینی/۴۰۳/۴۰۹/۴۰۰/public؛ CI-PG: ردیف‌های meta، ویرایش دوم، رد، Restart) |
| 135 | P2 2.14 | **برچسب نمونه روی همهٔ ردیف‌های نمونه**: `irxSeedState()` همهٔ ردیف‌های seed را `sample:true` می‌کند؛ `db.read` در PostgreSQL ردیف‌های seed را با شناسهٔ seed همان‌گونه علامت می‌زند (ردیف افزوده‌شده بدون علامت)؛ صفحهٔ فرمان با `sampleMark(row)` کنار نام هر ردیف نمونه «Sample/نمونه» نشان می‌دهد (خریداران، تأمین‌کنندگان، محصولات، RFQها، معاملات، لجستیک، وظایف، اعلان‌ها، نقشه) و ردیف افزوده‌شده بی‌نشان است. | `irx-data.js`، `server/db.js`، `irx-command.html` | Test Verified (CI-SELFTEST: هر ۱۲ فهرست seed و متن صفحه؛ CI-PG: ۹ خریدار نمونه + خریدار افزوده بی‌نشان، ۱۵ محصول نمونه + محصول race بی‌نشان؛ CI-CHROME: هر ۹ ردیف `Sample`/`نمونه` و RTL بدون سرریز) |
| 136 | P2 2.10, 2.11 | **آزمون PostgreSQL برای مالی، لجستیک، جلسه، تیکت و نشست**: بخش ۶g در `tools/stage-b-pg-test.js` — فاکتور (ساخت/صدور/پرداخت/پرداخت دوباره ۴۰۹/بیش از مبلغ ۴۰۰/void بدون دلیل ۴۰۰/با دلیل ۲۰۰/دوباره ۴۰۹)، دفتر دریافت (due/collect/refund، رویداد تکراری ۴۰۹، فروش ۴۰۳)، نرخ (add/تکراری ۴۰۹/expire/دوباره ۴۰۹)، محموله (رویداد بدون برچسب simulated ۴۰۰، پرش از گام ۴۰۰، simulated/recorded جدا)، جلسه (ساخت/دعوت/پیشنهاد ساعت کاری/glossary/خواندن محدود)، تیکت (ساخت/پاسخ/بستن بدون دلیل ۴۰۰/پاسخ بسته ۴۰۰/بستن دوم ۴۰۹/حساب دیگر نمی‌بیند)، نشست (فهرست مالک، لغو نشست‌های یک حساب → ۴۰۱ فوری)؛ همه پس از Restart واقعی خوانده شدند. | `tools/stage-b-pg-test.js` | Test Verified (CI-PG: ۱۳۶ بررسی، `stage-b-pg: 136 checks passed on PostgreSQL`) |
| 137 | Stage B checks | **رفع‌های پیدا شده در CI این دور (همه با اجرای واقعی CI)**: `signs` تاریخ ISO را تلفن می‌شمرد → صف پیام خالی می‌ماند؛ طول APP1 در fixture باید `0x12` باشد؛ `docs.file`/`docs.create` ناهمگام بودند و در selftest همگام صدا زده می‌شدند؛ `request-supplier-note` در `row.history` خط بی‌`changed` می‌گذاشت؛ پروندهٔ HTTP مذاکره تأمین‌کننده نداشت (۴۰۴)؛ آزمون Restart خط ویرایش را `history[0]` فرض می‌کرد؛ نویسندهٔ قرارداد `doc:write` می‌خواست که حساب فروش ندارد (حساب فروش با `records:own`+`records:write` و محدود به پروندهٔ خودش)؛ `accepted.supplier` بولی است و حساب پذیرنده در `accepts.supplier.by` است؛ CSV نمونه «almonds» هم معتبر است (۳ کاندید نه ۲) و رشتهٔ `"imported":["…` نباید با `]` بسته شود؛ آزمون race یک محصول غیرنمونه اضافه می‌کند؛ `showcase.signs` تلفن ۷ رقمی. | `server/showcase.js`، `server/documents.js`، `server/actions.js`، `server/contracts.js`، `tools/selftest.js`، `tools/http-test.js`، `tools/stage-b-pg-test.js`، `tools/browser-test.js` | Test Verified (CI: runهای `50341868224`/`50344330863`/`50346156598`/`50349992946` شکست‌های واقعی را نشان دادند و run `50352055311`/`50352841752` سبز شدند) |
| 138 | P1/P2 acceptance | **به‌روزرسانی سند تطبیق و آمادگی انتشار**: جدول‌های P1/P2 برای 1.3، 1.5، 1.12، 1.13، 1.14، 2.5، 2.6، 2.9، 2.10، 2.11، 2.12، 2.13، 2.14 با شاهد این دور؛ بخش شکاف‌های باقی‌مانده کوتاه شد؛ سند آمادگی انتشار روی commit و شماره‌های CI تازه؛ وضعیت امروز گام‌ها در `MASTER-REMAINING-WORK.md`. | `docs/P1-P2-ACCEPTANCE-VERIFICATION.md`، `docs/RELEASE-READINESS-STAGE-B.md`، `docs/MASTER-REMAINING-WORK.md` | سند؛ شواهدش همان CI بالا |

خروجی واقعی job 155334350287 (Node `v22.24.0`): `pages.js` ۴۲ صفحه/۴۳ نشانی؛
`secret-scan.js` بدون کلید؛ `site-test.js` سبز؛ `publish-site.js --check`
سبز؛ `migration-check.js` ۲۰ بررسی؛ `matrix-count.js` ۱۱۰ ردیف؛ `env-check.js`
۳۰ نام؛ `selftest` **۹۴۱**؛ `store-test` exit 0 (خط KNOWN GAP)؛ `http-test`
**۷۵۷**؛ `stage-a-gap` ۱۵؛ `outbox` ۱۵؛ `offline` ۱۳؛ `stage-b-pg` **۱۳۶**
روی PostgreSQL واقعی؛ `browser-test` **۱۳۷**؛ Artifact `browser-shots` ۱۲ فایل،
1,799,624 بایت، ID `17249899935`، SHA256
`de5e46ff2a08cb038881aeb68efaae48c856413cf58e89dc85efad27b0e51859`.
PostgreSQL 16.16، migrationهای ۰۰۱ تا ۰۰۵ اعمال‌شده، ۴۶ جدول در schema.
اعداد داشبورد: تلفن `screens=1, height=932, panels=2, kpiCols=2`؛ فارسی تلفن
`screens=1, panels=2`؛ دسکتاپ `screens=1.66, height=1327, panels=9, kpiCols=5`؛
فارسی دسکتاپ `screens=1.97, height=1579, panels=9`. log موتور:
`ERROR: stage b rollback test` و `ERROR: relation "audit_event" does not exist`.

ادعا نمی‌شود: اجرای migration روی دیتابیس واقعی (live)؛ Merge/Push به `main`/
Deploy/Publish/Preview publish؛ تغییر Secret؛ آزمون Safari دسکتاپ، Firefox و
Android؛ اجرای واقعی مدل با قانون پیام اول؛ پرداخت واقعی یا پیام بیرونی واقعی؛
فهرست تحریم زنده یا تأیید حقوقی (منبع و متن حقوقی تصمیم مالک)؛ منبع زندهٔ
دادهٔ بازار (CVS فقط فایل مالک)؛ متن حقوقی قرارداد؛ Preview قدیمی
`bazaar-export-8a2u--preview.freemilk.app` همچنان ۴۰۴ (تا انتشار مجاز بعدی).


**نتیجهٔ نهایی CI دور ۴۰ (بازخوانی مستقیم status و log):** `dee0ee0` — [run 50354130926 / job 155338840219](https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50354130926/job/155338840219)، success، 1m03s، Node v22.24.0؛ selftest 941، HTTP 757، store exit 0 (KNOWN GAP)، Stage A gap 15، outbox 15 (mock)، offline 13، PostgreSQL 136 (16.16، irx_test، 001–005، 46 جدول)، Chrome 137؛ Artifact [17251757744](https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50354130926/artifacts/17251757744)، 12 فایل، 1,802,405 بایت، SHA256 `ca711677cf50b8df2e729f06f53e2065f52d88a44dea233d36e852f2f05ea521`. دو commit `83be1bb` و `dee0ee0` فقط مستندات را عوض کرده‌اند. تطبیق نهایی با PDF مصوب ۳۲۱ بندی: `docs/IRX-ROUND-40-FINAL-RECONCILIATION.md`؛ هیچ اجرای مجدد CI، commit، push یا انتشار در مرحلهٔ تطبیق انجام نشد.



## 34. Round 41 — security hardening in the working tree (not yet built or run)

All changes below are in the working tree, **uncommitted and not run** (no shell, no CI push: commit/push needs the owner's explicit permission). They are Code Inspected only.

| # | Register row | Change | File |
|---|---|---|---|
| 139 | G47 (S256), 256 | **CSP enforced**: `content-security-policy` now carries the same policy as the report-only copy (which stays for console reports); `frame-src 'self' https:` added for the optional form embed; `x-frame-options: SAMEORIGIN`; `strict-transport-security` sent only when `x-forwarded-proto` is https. | `server/index.js` |
| 140 | G32 (D2-17) | **Session-bound CSRF token**: `auth.csrfToken(sid)` = HMAC(install secret, `csrf:<sid>`) 32 hex; issued as the non-HttpOnly `irx_csrf` cookie at owner and account sign-in, returned as `csrf` in the login body and `/api/auth/me`. `sameOrigin` accepts the matching token, or the constant `1` only when no cross-site evidence is present (`sec-fetch-site` must be `same-origin`/`none` and `Origin`, when sent, must equal Host). Sign-out clears the cookie. | `server/auth.js`, `server/index.js` |
| 141 | G35 (D2-11, H9) | **Denial and export audit**: `store.recordEvent` writes one trail line through `db.appendAudit` (or the memory trail); `refuses()` writes `access.denied` with role and path (no query, no body, no record); `GET /api/report?format=csv` writes `report.export` with the row count. | `server/store.js`, `server/index.js` |
| 142 | TLS (D2 store) | **Database TLS verified**: remote hosts use `rejectUnauthorized: true`; a self-signed local proxy needs `IRX_DB_TLS_INSECURE=1` explicitly. Local test hosts stay without TLS. | `server/store.js`, `server/backup.js` |
| 143 | G37 (D3-01) | **No startup DDL by default**: `db.ensure` reads `information_schema.tables` first; a database with no tables gets the base schema once; a database with tables performs no DDL and fails closed naming any missing expected table (`err.missing`), which `store.init` rethrows even in preview. `IRX_SCHEMA_INIT=1` keeps the old create-if-missing path. New names documented. | `server/db.js`, `server/store.js`, `docs/ENV-INVENTORY.md` |
| 144 | tests (unrun) | `http-test`: CSP enforced + `frame-ancestors`, XFO SAMEORIGIN, HSTS only on https; session CSRF token issued at sign-in; cross-site write refused; `access.denied` line in the trail after a 403; sanction-hit flag raised, cleared once with reason (403/400/200/409). `standin-pg.js` answers the table-list query. | `tools/http-test.js`, `tools/standin-pg.js` |

Not done in this round (recorded so they stay visible): persistent TOTP step and persistent rate-limit windows; negotiation/contract text bypass filter and sanction-hit gateway; disclosure record; structured payment terms and period finance summary; command-center views for negotiations/contracts/sanctions/market; role pages; Safari desktop/Firefox/Android tests; Preview 404 (awaiting publish permission). CI has not run for any of #139–#144.



## 35. Round 41 continued — durable sign-in window and TOTP step, sanction-hit flag, D3-02 (working tree, unrun)

All Code Inspected only; the CI run for this change is recorded below once green.

| # | Register row | Change | File |
|---|---|---|---|
| 145 | G33 (D2-09) | **TOTP step kept in the database**: `mfa.verifyStored` reads `irx:totp:<scope>` from `meta` before verifying and writes the accepted step after; the in-memory `verify` remains the fallback. Wired in `store.init` (`mfa.attach`) and used by owner and account sign-in. | `server/mfa.js`, `server/store.js`, `server/auth.js`, `server/accounts.js`, `server/index.js` |
| 146 | G34 (D2-10, D2-14) | **Sign-in window kept in the database**: `auth` loads and writes `irx:rate:login:<address>` from `meta` (read on every check and merged with the process memory), cleared on success; `login` is now awaited. | `server/auth.js`, `server/store.js`, `server/index.js` |
| 147 | G29 — sanction-hit flag | A hit on a named subject raises a flag under `irx:sanctionflag:<kind>:<id>`, held until the owner or compliance clears it with a reason (once); `POST /api/sanctions` gains `clear` and `flags`; a new party that matches a held flag carries `sanctionHold:true` (nothing blocked automatically). | `server/sanctions.js`, `server/store.js`, `server/index.js` |
| 148 | G21 — image metadata (open) | **Still JPEG/PNG only**: the MIME allow-list is PDF, PNG, JPEG and text, so WebP and GIF cannot be uploaded and are not claimed stripped; the image-facing view (held until the owner looks) is not built. | `server/documents.js` |
| 149 | D3-02 — no window prune, truncated flag | **A row outside the read window is kept**: `dropMissing` deletes only a row the document no longer holds (no `order by … limit` prune); a capped list is read one row past its cap and the page is told with `truncated:[list]` when the window cut it. | `server/db.js`, `tools/store-test.js`, `tools/selftest.js` |
| 150 | G23 — CSRF cross-site refusal | **A cross-site write with a session cookie is refused over HTTP** (`sec-fetch-site: cross-site` + foreign Origin with the constant header answers 403); the session-bound token still works. | `server/auth.js`, `tools/http-test.js` |


### نتیجهٔ CI این گام (commit `7286fbd`)

run `50417299928`، job `155558485265` — **success** (1m2s)، Node `v22.24.0`. خروجی واقعی job:
`selftest` **941**؛ `store-test` exit 0 (با خط KNOWN GAP)؛ `http-test` **766**؛ `stage-a-gap` **15**؛
`outbox` **15**؛ `offline` **13**؛ `stage-b-pg` **136** روی PostgreSQL 16.16 یک‌بارمصرف (001–005، ۴۶ جدول)؛
`browser-test` **137** با `Chrome/159.0.8154.58`؛ Artifact `browser-shots`: ۱۲ فایل (1,803,281 بایت، ID `17279813585`، SHA256 `b0aa628aa3dd0e897008d07e75abebd5e3ade892fff45b4cc00378238fa0f091`). `migration-check` 20؛ `matrix-count` 110 ردیف؛ `env-check` 32 نام / 23 خوانده‌شده.

یک نقص در همین گام پیدا و رفع شد: `readResultSets` هر فهرست را به شیء نتیجهٔ پرس‌وجو (`{rows, rowCount}`) نگاشت می‌کند، و سقف `capAt` به‌جای `result.rows` روی خود شیء اعمال شده بود (`rows.slice is not a function`) و پایگاه‌داده به حافظه برمی‌گشت؛ اکنون روی `result.rows` اعمال می‌شود.

باقی‌ماندهٔ دور ۴۱ که در این گام انجام نشد (بدون ادعا): فیلتر متن اتاق مذاکره و قرارداد (G28)، رکورد افشا (G22)، شرایط پرداخت ساخت‌یافته/چک و خلاصهٔ مالی دوره‌ای (G27/G31)، نماهای UI در `irx-command.html` (G19/G23/G24)، نگه‌داشت `sanctionHold` روی `requestOpen`، تصاویر WebP/GIF (خارج از MIME list)، Safari دسکتاپ/Firefox/Android و ۴۰۴ بودن Preview.

## 36. Round 41 completion — payment terms, disclosure, room filters, WebP/GIF, summary and views (working tree, unrun)

All below are in the working tree, **not yet committed or run** until the CI record is written under this section. Code Inspected only until then.

| # | Register row | Change | File |
|---|---|---|---|
| 151 | G31/G27 — structured payment terms and cheque | New pure rule: method `cash|cheque|lc|instalment`, due date `YYYY-MM-DD`, cheque number, bank, instalment count 1–120; a cheque needs date, number and bank, a letter of credit its bank, an instalment its first date; one short line composed for the free text. Kept on a case (`create`/`edit`, `requestOpen`, `request-create`), on an offer (`offer-create`/`offer-revise`, `request-offer-add`) and persisted on PostgreSQL in the offer's existing `payment_terms` column under the marker `IRX_PAY_V1:` (no DDL; a plain text row reads as before). | `server/paymentterms.js` (new), `server/request.js`, `server/actions.js`, `server/store.js`, `server/db.js` |
| 152 | G28 — negotiation room text filter and review | `post` reads the message with `showcase.signs`; an email, phone, link, handle or QR code holds the event (`held`, `flags`); new `review` (owner/manager or `records:all`, once, release or reject, reject needs its reason) clears the hold and writes `negotiation.release`/`negotiation.reject`; a supplier held by a sanction flag carries `sanctionHold` on a new thread. | `server/negotiations.js`, `server/store.js`, `server/index.js` |
| 153 | G28 — contract room text filter and review | `create`/`edit`/`revise` read title, terms and text with `showcase.signs` (`held`, `flags`); the hold is kept out of `contentOf`, so the frozen snapshot, the digest and the acceptances never move; new `review` (owner/manager/compliance, once, reject needs its reason) writes `contract.release`/`contract.reject`; a supplier held by a sanction flag carries `sanctionHold`. | `server/contracts.js`, `server/store.js`, `server/index.js` |
| 154 | G22 — disclosure control | New module: allow-listed fields per subject (case `requests`, company `parties`), a field outside the list or not carried by the subject is refused; recipient and purpose required; the released words are read by `showcase.signs` and hold the disclosure until the owner/manager/compliance releases it; a read returns only the named fields and nothing while held (and nothing after a rejection); records in `meta` under `irx:disclose:<id>`; owner/manager/compliance or the subject's own account marks one; scoped list/read. | `server/disclosure.js` (new), `server/store.js`, `server/index.js` (`/api/disclosure`) |
| 155 | 1.14 hold paths | A case opened for a company held by a sanction flag carries `sanctionHold`/`sanctionFlag` on itself (`requestOpen`, kept after a restart); `partyLink` names the hold on the linked company and a held case; `acqPromote` names the hold on the promoted company. Never blocked automatically. | `server/store.js` |
| 156 | G31 — periodic finance summary | New module: period of two real days, first not after the last, one year at most; `cost:read` required; reads the collection ledgers, the invoice register and the commission payments and totals per currency: received, refunds, chargebacks, tax, pass-through, net, the outstanding still owed by the ledgers active in the period, invoiced (non-void) and paid out. A reading only: nothing is paid or changed. | `server/finance.js` (new), `server/collections.js` (`every`), `server/invoices.js` (`every`), `server/store.js`, `server/index.js` (`/api/finance-summary`) |
| 157 | G21 — WebP and GIF metadata | `image/webp` and `image/gif` added to the allow-list; a WebP loses its `EXIF` and `XMP ` RIFF chunks, its `VP8X` flags are cleared and the RIFF size is corrected; a GIF loses its `0x21 0xFE` comment blocks and keeps every other byte; a container this file cannot read is returned exactly as it arrived; `withoutMetadata` compares the kept bytes with the original bytes. | `server/documents.js` |
| 158 | G19/G23/G24 — command page views | New views and nav entries: negotiation room (open/post/close/review), contract room (create/action/review), sanctions register (entries/add/remove/screen/flags/clear), market data store (CSV import/review/approve/reject/public view), disclosure control (mark/list/release/read) and the periodic finance summary form on the finance page; labels in Persian and English; every rule stays on the server. | `irx-command.html` |
| 159 | tests | `selftest`: payment terms, WebP/GIF stripping, disclosure allow-list and filter, review flows, supplier hold, summary period rules. `store-test` (memory): payment terms on the case and the offer, sanction hold on `requestOpen`/`partyLink`, negotiation and contract review, disclosure mark/read/release, exact summary totals. `http-test` (`round41Test`): payment terms, hold, reviews, disclosure, summary, WebP/GIF over a real server. `stage-b-pg-test` (7b + restart): payment term and hold in `requests.note`, reviews and holds in `meta`, disclosure, summary from the real ledger/invoice rows, WebP/GIF before and after the restart. `browser-test` (`roomsScenario`): the five rooms and the summary form in the real browser in both viewports and both languages. | `tools/selftest.js`, `tools/store-test.js`, `tools/http-test.js`, `tools/stage-b-pg-test.js`, `tools/browser-test.js` |

### نتیجهٔ CI این گام (commit `ecbe8a7`)

run `50427273426`، job `155591820830` — **success** (52s)، Node `v22.24.0`. خروجی واقعی job:
`selftest` **951**؛ `store-test` exit 0 (با خط KNOWN GAP)؛ `http-test` **775**؛ `stage-a-gap` **15**؛
`outbox` **15**؛ `offline` **13**؛ `stage-b-pg` **151** روی PostgreSQL 16.16 یک‌بارمصرف (001–005، ۳۰ جدول ۰۰۱–۰۰۳، ستون‌های ۰۰۴/۰۰۵، ۴۶ جدول در schema)؛
`browser-test` **159** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛ Artifact `browser-shots`: ۱۴ فایل (2,086,150 بایت، ID `17283613707`، SHA256 `3f2a11d11a0603512a5a5698cc23920fec7195f023dd6f9e10253bca532e9df9`).
`migration-check` 20؛ `matrix-count` ۱۱۰ ردیف (۲۳ آزمون نام‌برده)؛ `env-check` ۳۲ نام / ۲۳ خوانده‌شده.

نقص‌های پیدا و رفع‌شده در همین گام (چرخهٔ اول و دوم CI):
- `server/negotiations.js`/`contracts.js` درست بود؛ در آزمون‌ها، `answer.offer` باید از پاسخ `store.act` / `/api/requests` خوانده می‌شد، نه `offer` در ریشه (commit `4383559`).
- فیکسچر GIF آزمون یک بایت اضافه پس از زیربلوک و یک صفر میان LZW و داده داشت؛ اکنون `0x2c + 9 + [2] + sub-blocks` است (commit `4383559`).
- `partyLink` با همان `requestId` که `requestOpen` خودش پیوند داده بود ۴۰۹ می‌شد؛ آزمون‌ها اکنون یک حساب کانال پیوند می‌کنند (commit `4383559`).
- در آزمون PG، `versionBefore` پیش از نوشتن‌های ۴۱ خوانده می‌شد و مقایسهٔ Restart می‌شکست؛ اکنون `versionAtRestart` درست پیش از Restart خوانده می‌شود، و حساب `c` که نشستش در آزمون‌های پیشین لغو شده بود برای ۴۰۳ افشا با حساب تأمین‌کننده `a` عوض شد (commit `ecbe8a7`).
- یک بار `browser-test` در شروع Chrome با خطای dbus نتوانست پورت را در ۲۵ ثانیه باز کند و در اجرای بعدی سبز شد؛ علت در کد صفحه دیده نشد.

## 37. Round 42 — operational hardening and pilot readiness

All changes below are committed on `stage-b/verify` (code commit `9bf7c05` and the
documentation commit for this section) and run in CI; the real run numbers are in the
green-run record beneath the table. No Merge, Deploy, Preview publish, real migration,
Secret change, cost or real message/payment; Acquisition stayed paused.

| # | Area | Change | File |
|---|---|---|---|
| 160 | Security — same-origin on the rooms | `auth.sameOrigin` now guards POST on `/api/negotiations`, `/api/sanctions`, `/api/contracts` and `/api/market` (disclosure already had it from round 41): a session-cookie write with `sec-fetch-site: cross-site` or a foreign `Origin` answers 403; a same-origin write still reaches the route. | `server/index.js` |
| 161 | Security — room write cap | The four rooms and disclosure share one allowance of 240 writes per minute per address (kept apart from the owner's `/api/action` allowance of 120); the 241st answers 429. | `server/index.js` |
| 162 | Pilot readiness reading | New `server/readiness.js` and `GET /api/pilot-readiness` (role `report:read`; 405 on non-GET; 401 without a session): 6 required checks (PostgreSQL storage, trade tables, owner column, 5/5 owner indexes, owner sign-in configured, audit trail in the database) and 4 advisory checks (second factor, durable outbox, `BACKUP_SIGNING_KEY`, separate development database), `ready` true only when all required pass, per-level counts, record counts, no secret/host/connection string/record. `/api/readiness` still serves the historical `docs/READINESS-REPORT.md`. | `server/readiness.js` (new), `server/store.js`, `server/index.js` |
| 163 | Command page views | New views and nav entries: `documents` (load, upload a file through the browser as base64, verify/reject with a reason, raw file link, metadata-removed flag), `tickets` (load, open, reply, close with reason), `logistics` (load, create shipment, record an event, simulated count apart from recorded), `readiness` (load the checks table); each write reloads its list; Persian and English labels. `tickets` moved to Communications, `readiness` to Settings; `documents` and `logistics` are no longer phase placeholders. | `irx-command.html` |
| 164 | Data stability review | `server/backup.js` covers the `meta` table whole, so every meta-keyed module (accounts, sessions, TOTP step, sign-in window, negotiations, contracts, documents, tickets, shipments, collections, invoices, disclosure, sanctions, market, rewards) is inside a backup and a restore beside the trade tables; restore validates signature and checksum in one transaction. Code-inspected; a real dump/restore against Dev still needs `DATABASE_URL_DEV` and the signing key (owner). | `server/backup.js` (read) |
| 165 | Tests | `store-test`: readiness in memory (not ready, storage check required and failing, no connection string). `http-test` `round42Test`: cross-site 403 on the four rooms and disclosure, same-origin reaches them; readiness 401/403/405/200 in memory; the 241st room write from one address is 429. `stage-b-pg-test` 7c + after Restart: `ready:true` on PostgreSQL with the required checks passed and the audit trail in the database, supplier 403. `browser-test` `roomsScenario`: the four new views render with no overflow in both viewports; the readiness load shows the check table with no error; Persian RTL. | `tools/store-test.js`, `tools/http-test.js`, `tools/stage-b-pg-test.js`, `tools/browser-test.js` |
| 166 | Report | The single comprehensive report of this round: what is complete and tested, what remains, which tests were not run, and exactly which owner decisions and permissions are needed. | `docs/IRX-ROUND-42-PILOT-READINESS-REPORT.md` (new), `docs/MASTER-REMAINING-WORK.md` |

### نتیجهٔ CI این گام (commit `9bf7c05`)

run `50430995620`، job `155604152252` — **success** (1m16s)، Node `v22.24.0`. خروجی واقعی job:
`selftest` **952**؛ `store-test` exit 0؛ `http-test` **778**؛ `stage-a-gap` **15**؛
`outbox` **15**؛ `offline` **13**؛ `stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف (001–005، ۳۰ جدول ۰۰۱–۰۰۳، ستون‌های ۰۰۴/۰۰۵، ۴۶ جدول در schema؛ `ready:true` پیش و پس از Restart)؛
`browser-test` **169** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛ Artifact `browser-shots`: ۱۴ فایل (2,085,017 بایت، ID `17286416070`، SHA256 `6cb72e4d4824bc77bcf0bea6ed482242ab115b4f65ec3e81b0b4b3ef37120a00`).
`migration-check` 20؛ `matrix-count` ۱۱۰ ردیف (۲۳ آزمون نام‌برده)؛ `env-check` ۳۲ نام / ۲۳ خوانده‌شده.

نکتهٔ فنی این گام: `server/readiness.js` پیوند `store`/`auth`/`backup` را در زمان خواندن می‌گیرد نه در زمان بارگذاری، چون خود `store.js` این فایل را بارگذاری می‌کند و پیوند چرخه‌ای در سطح ماژول به هر دو نیمه‌ساخته می‌داد.



## 38. Round 43 — remaining gaps and operational pilot validation

All changes below are committed on `stage-b/verify` (code commits `ceae14d`, `6a82b0d`,
`b416306` and `aa479cb`; the documentation commit is the one under this section) and run
in CI; the real run numbers are in the green-run record beneath the table. No Merge,
Deploy, Preview publish, real migration, Secret change, cost or real message/payment;
Acquisition stayed paused. The 321-item reconciliation is in
`docs/IRX-ROUND-43-RECONCILIATION-321.md`; the single report of this round is
`docs/IRX-ROUND-43-PILOT-VALIDATION-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 167 | Database stability — the real backup and restore on a disposable PostgreSQL | New suite: two databases of its own (`irx_bk_live`, `irx_bk_dev`) beside the test database, dropped with the job; a signed dump and validate; a row added without a new signature, a row added and re-checksummed with the old signature, a changed checksum field and a file signed with another key each refused with the reason that names them; without the key no dump; a restore removes an extra row and puts back the deleted row and the meta JSON; a new connection reads the restored row and the meta JSON and no extra row; the live database counted before and after and its sentinel row the same. Every connection gets an `error` listener, the databases drop `WITH (FORCE)`, and any uncaught error or rejection is one concise line (the uncaught pool-client crash of job `155619088740` is closed this way). | `tools/backup-pg-test.js` (new), `.github/workflows/ci.yml` (new step) |
| 168 | Workflows — accounts, services and security views | `users`: read `/api/accounts` (accounts, roles), invite, change role, suspend/activate, remove, read `/api/accounts/sessions`, end one session and end every session of an account; `services`: read `/api/services`, open a request, step it with its answer fields, compare (rank, total, reason shown; no choice made), approve, award with its reason; `security`: read `/api/pilot-readiness` and show the security/recovery checks plus the way to `#/users` and `#/audit`; `freight` and `shipments` placeholders replaced by `services` and the existing `logistics` view; Persian and English labels; each write reloads its list. | `irx-command.html` |
| 169 | UI — browser checks of the new views | `roomsScenario` adds `users`, `services`, `security` to the rooms loop (both viewports, no overflow), loads the accounts roster from the server (the seeded owner account shown, no error), loads the service request list and the security checks from the server (no error). | `tools/browser-test.js` |
| 170 | Tests — the whole pilot trade over HTTP | New `round43Test` (memory server, port 8144): public supplier file → owner's queue names it → owner asks for more information → supplier account invited for the file (with its supplier id) and signs in → supplier answers → owner approves → supplier/sales 403 checks → case with destination, delivery place and a structured cheque payment → supplier and a trade-core offer with a letter of credit → deal on case and offer → manager account with an authenticator opens a service request, owner approves, queues, sends, two answers, compare, award with its reason → negotiation with an email message held and released once → contract frozen, accepted by the owner (buyer) and the supplier's own account, agreed and archived → document kept, read raw, verified and listed → shipment booked simulated and delivered through the chain (three recorded events) → commission due and a collection with its receipt → invoice drafted, issued and paid from the event, commission truth read → periodic finance summary (received 30000, tax 3000, pass-through 1000, net 26000, outstanding 30000, invoiced 10000) → ticket opened, answered and closed → audit trail holds `deal.create` for the deal → readiness not ready in memory with the sign-in gate passed. 21 checks. | `tools/http-test.js` |
| 171 | Tests — the same road in memory | `store-test`: the invited account accepted, the roster names it with its role and active state and no salt/hash/TOTP secret, a role outside the table refused; the service request opened by a representative, the opener's own approval refused, another person's approval taken, queued, sent, answered, compared with one answer and no choice, an award without a reason refused and with its reason recorded; another representative reads none of it. | `tools/store-test.js` |
| 172 | Reconciliation of the 321 items | One status per item (complete, partial, not done, owner decision), counted from the 321-row table itself: **190 complete (59.2%), 106 partial (33.0%), 22 not done (6.9%), 3 owner (0.9%)**, sum 321. Five items changed against the round-40 recount: 34 and 256 (not done → complete), 129 and 184 (partial → complete), 130 (not done → partial). Evidence of every row is in the file. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` (new) |
| 173 | Report and status | The single comprehensive report of this round (what is complete and tested, what remains, which tests were not run, which owner decisions and permissions are needed) and the status rows. | `docs/IRX-ROUND-43-PILOT-VALIDATION-REPORT.md` (new), `docs/MASTER-REMAINING-WORK.md` |

### نتیجهٔ CI این گام (commit `aa479cb`)

run `50437086024`، job `155624207804` — **success** (1m19s)، Node `v22.24.0`. خروجی واقعی job:
`selftest` **952**؛ `store-test` exit 0؛ `http-test` **799**؛ `stage-a-gap` **15**؛
`outbox` **15**؛ `offline` **13**؛ `stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف (001–005، ۳۰ جدول ۰۰۱–۰۰۳، ستون‌های ۰۰۴/۰۰۵، ۴۶ جدول در schema)؛
`backup-pg` **15** روی PostgreSQL یک‌بارمصرف (`irx_bk_live` و `irx_bk_dev` ساخته و در همان job پاک شدند؛ dump امضاشده، ردّ امضا/checksum/کلید، restore با meta JSON، اتصال تازه، live دست‌نخورده)؛
`browser-test` **181** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛ Artifact `browser-shots`: ۱۴ فایل (2,085,220 بایت، ID `17287883521`، SHA256 `707a39043adf0cdf0567dba9355bf49bdc6e2a610f61cef98dcbe22f2f750938`).
`migration-check` 20؛ `matrix-count` ۱۱۰ ردیف (۲۳ آزمون نام‌برده)؛ `env-check` ۳۲ نام / ۲۳ خوانده‌شده.

نقص‌های پیدا و رفع‌شده در همین گام (چرخه‌های اول تا سوم CI):
- `offer-create` روی پرونده به supplier واقعی نیاز دارد؛ `SUP-1` در seed نیست (`SUP-000002` است) و `request-offer-add` پیشنهاد را در `doc.offers` نمی‌گذارد؛ آزمون اکنون با `SUP-000002` و `offer-create` معامله را می‌سازد (commit `b416306`).
- `deal-create` مرحله را زیر `answer.stage` برمی‌گرداند و `collections` جمع‌ها را زیر `ledger.totals`؛ آزمون از همان مسیر می‌خواند (commit `b416306` و `aa479cb`).
- پاسخ دوم سرویس `responses.length` را ۲ می‌کند، نه ۱؛ ادعای آزمون اصلاح شد (commit `b416306`).
- اجرای `backup-pg` در یک بار پس از آخرین بررسی با خطای مدیریت‌نشدهٔ یک pool client (بسته‌شدن اتصال در پاک‌سازی) سقوط کرد؛ اکنون هر اتصال شنوندهٔ `error` دارد، دیتابیس‌ها با `WITH (FORCE)` پاک می‌شوند و هر خطای مدیریت‌نشده یک خط کوتاه است (commit `b416306`).



## 39. Rounds 44–45 — the whole chain on PostgreSQL, the Firefox suite, and the relations after a restart

All changes below are committed on `stage-b/verify` (code commits `bf1a1fe`, `6b400fb`,
`a7bca15`, `6e33612`, `7553e5b`, `caeea15`, `93777d4` and `7c6a2d8`; the documentation
commit is the one under this section) and run in CI; the real run numbers are in the green-run
record beneath the table. No Merge, Deploy, Preview publish, real migration, Secret change,
cost or real message/payment; Acquisition stayed paused. The 321-item table of record is
`docs/IRX-ROUND-43-RECONCILIATION-321.md`, updated in round 45 (row 271: partial →
complete; counts 191/105/22/3); the single report of rounds 44–45 is
`docs/IRX-ROUND-45-FINAL-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 174 | Database stability — the whole pilot chain on a real PostgreSQL | New `stage-b-pg-flow-test.js` (port 8145/8146, disposable database, CI step): one chain from the public supplier file to the readiness reading — public file → owner's question (needs_info) → supplier account invited for its file (SUP-000002) and signed in → supplier answers, owner approves → case with destination "DE", delivery place "Hamburg warehouse" and a structured cheque (CH-PGF-1) → supplier added → trade-core offer with a letter of credit → deal made on the chosen offer → negotiation opened, plain message not held, e-mail message held then released → contract frozen with digest, accepted by buyer and by the supplier's own account, agreed, archived with reason → document kept, read raw, verified → shipment booked simulated, event without its flag refused, in_transit → customs → delivered (three recorded, one simulated) → commission due, one money event (same id twice 409), invoice drafted/issued/paid from the event, commission truth → daily summary (received 30000, tax 3000, pass-through 1000, net 26000, outstanding 30000, invoiced 10000) → ticket opened, answered, closed with reason → audit holds one line for every step (the offer by `offer.create`) → **a real process restart** on the same database, then every record read again (case/cheque/suppliers/offer/deal offerId+supplierId, file status approved and its one answer, negotiation events, contract digest/acceptances/archive, document and raw bytes, shipment delivered with events, ledger totals, paid invoice, closed ticket with its three messages, summary totals, the whole audit trail with every step still in it) → readiness `ready:true` on PostgreSQL with the six required checks passed, no connection string/host/password in the answer → the supplier refused the owner's roster, the collection ledger, the readiness, the document list and opening a case (403 each), and refused `/api/intake` but reads its own answer on its own file; a sales account refused the roster and reads its own services and report; another account cannot archive a contract that is not its own; anonymous refused records and readiness (401); the case, offer, deal and audit line found as rows of the tables themselves and the negotiation, contract, document and ticket found as meta rows. 45 checks. | `tools/stage-b-pg-flow-test.js` (new), `.github/workflows/ci.yml` (new step) |
| 175 | Relations of a deal after a restart | The offer and the supplier a deal was made on are kept in the deal's `road` JSON payload beside its state (`offerId`, `supplierId`) — no new column, no DDL — and read back (`server/db.js` `writeDeal` / `read`); an older row without them reads as "" (nothing guessed). So a deal read after a restart is still the deal of its offer and of its supplier, and the supplier's own account still reads only the shipments of its own deal. | `server/db.js` |
| 176 | The supplier file's answers in the owner's queue | `/api/intake` now returns `answers` of each file beside its private fields (behind `intake:read`, so the supplier role — no `intake:read` — is refused 403 and reads its own answer only on `/api/supplier-file`). | `server/index.js` |
| 177 | Browser — the command page in a real Firefox | New `firefox-test.js` and CI step: Firefox 162.0 headless driven over the W3C WebDriver protocol with the fetch Node already has (no npm package); the engine version is read from the W3C session capabilities (with the user agent as the second way to ask), never guessed; the gate's RTL, language, direction and overflow are checked; the layout is chosen by the **measured** viewport against the page's 760 px breakpoint, not by the requested size — desktop request 1280×800 measured inner 1280×714 (desktop layout), phone request 430×932 measured inner 500×846 (mobile layout; the headless runner keeps a minimum window width, printed and not hidden); English is asked for on purpose at the start of each suite (the page remembers the language left by the suite before) and the Persian RTL check follows on the same window; all twelve rooms render with their forms and no overflow (button-only pages exempted from a form count); the email page loads the inbox and the outbox state from the server; the opportunities page ranks a real case; signing out is the button on the settings view, ending the session and bringing the server's gate back; 49 checks. | `tools/firefox-test.js` (new), `.github/workflows/ci.yml` (new step) |
| 178 | Workflows — email management and opportunity discovery views | `emailMgmt` (was a phase-5 placeholder): load the inbox (`/api/messages`) and the outbox queue (`/api/outbox`, with its counts: queued, sent, dead, durable, channels), queue one internal test row (never handed to a person), no channel touched; `opportunities` (was a phase-4 placeholder): load the matching engine's reading of one case (`/api/matching`), the ranking with company, country, score and its reasons, and that nobody is chosen; Persian and English labels; `emailMgmt` under Communications at phase 0, `opportunities` under Product at phase 0. | `irx-command.html` |
| 179 | Tests — fixes found by CI in these rounds | The audit name of the case's offer is `offer.create` (it is made by `offer-create`); the seeded supplier id is `SUP-000002`; the ledger totals are read under `ledger.totals` and the deal's stage under `answer.stage`; the second answer of a service request makes `responses.length` 2; the backup suite gives every connection an `error` listener and drops its databases `WITH (FORCE)`. | `tools/stage-b-pg-flow-test.js`, `tools/http-test.js`, `tools/backup-pg-test.js`, `tools/firefox-test.js`, `tools/browser-test.js` |

### نتیجهٔ CI این گام (commit `7c6a2d8`)

run `50480149623`، job `155760239571` — **success** (1m23s)، Node `v22.24.0`. خروجی واقعی job:
`selftest` **952** و `store-test` exit 0 و `http-test` **799** (همان درخت، از دور ۴۳ تغییری نکرده‌اند و در همین job سبز شدند)؛ `stage-a-gap` **15**؛
`outbox` **15**؛ `offline` **13**؛ `stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف (001–005، ۳۰ جدول ۰۰۱–۰۰۳، ستون‌های ۰۰۴/۰۰۵، ۴۶ جدول در schema)؛
`backup-pg` **15**؛ `stage-b-pg-flow` **45** روی PostgreSQL یک‌بارمصرف (زنجیرهٔ کامل، Restart واقعی، جداسازی، مجوزها)؛
`browser-test` **195** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛
`firefox-test` **49** با `Firefox 162.0` (desktop درخواست 1280×800، اندازهٔ واقعی 1280×714؛ phone درخواست 430×932، اندازهٔ واقعی 500×846، چیدمان موبایل)؛ Artifact `browser-shots`: ۱۸ فایل (2,483,042 بایت، ID `17306397295`، SHA256 `0b1dd9e55691c5ec7664de37beddbf8b67ee750c39e3dcbcebb1e6a13d27be81`).
`migration-check` 20؛ `matrix-count` ۱۱۰ ردیف (۲۳ آزمون نام‌برده)؛ `env-check` ۳۲ نام / ۲۳ خوانده‌شده.

نقص‌های پیدا و رفع‌شده در این گام:
- بند ۲۷۱ (ارزیابی در `tools/firefox-test.js`): رده‌بندی روی ارتفاع درخواستی (`height <= 1000`) انجام می‌شد و پروفایل تلفن ۴۳۰×۹۳۲ را دسکتاپ می‌دید؛ حالا رده‌بندی با عرض واقعی اندازه‌گیری‌شده و نقطهٔ شکست ۷۶۰px خود صفحه است و اندازهٔ واقعی چاپ می‌شود (commit `93777d4`).
- آی‌دی‌های `#out`/`#p` گیت در صفحهٔ فرمان وجود ندارند (دکمهٔ خروج `data-signout` روی صفحهٔ تنظیمات است و گیت سرور `#p`/`#f`)؛ آزمون Firefox اکنون از مسیر واقعی خارج می‌شود و زبان انگلیسی را برای هر suite می‌خواهد (commit `7c6a2d8` و `93777d4`).
- در یک اجرا، فروشگاه‌ها با نام `SUP-1` (که در seed نیست) و پاسخ پاسخ‌ها زیر `answers` خوانده نمی‌شد؛ اصلاح شد (commit `b416306`، `aa479cb`).
- پنل‌های `dealAfter.offerId` و `dealAfter.supplierId` پس از Restart از بین می‌رفتند چون ستون نداشتند؛ در `road` نگه داشته شدند (commit `93777d4`).



## 40. Round 46 — product listings, My Lists, the homepage model section, and the outbox proved across a restart

All changes below are committed on `stage-b/verify` (code and tests in `f992c4f`, the
portal table marker and its browser check in `13370e8`; the documentation commit is the one
under this section) and run in CI. No Merge, Deploy, Preview publish, real migration,
Secret change, cost or real message/payment; Acquisition stayed paused. The 321-item table
of record is `docs/IRX-ROUND-43-RECONCILIATION-321.md`, updated in round 46 (ten rows
to complete: 12, 13, 133, 137, 138, 139, 140, 190, 227, 228; counts 201/103/14/3); the
single report of this round is `docs/IRX-ROUND-46-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 180 | Listings API — a supplier's product list | New `server/listings.js`: one JSON record per listing in the `meta` table (`irx:listing:<id>`), written whole with its audit line in one transaction (no new column, no DDL). Fields: product, country, category, trade path (`domestic`/`export`/`import`/`service` — the four keys of `content.js`), description, MOQ, unit, specifications, conditions and the delivery levels of `costing.deliveryLevels` (refused outside the Incoterms list). The flow `draft → published → archived` (and back to draft): `publish`, `archive`, `draft`; an archived listing takes no update (409) until it is back in draft; a move to the status it already has is a conflict (409). The account that made a listing (or a company role with `records:all`) changes, publishes and archives it; any other account is refused the draft and the move (403). The public view is an allow-list: no `ownerId`, no `supplierId`; the description is shown with the e-mail, phone, link, handle and QR ways of reaching the supplier taken out (`showcase.redact`), and the flags are kept for the owner. | `server/listings.js` (new) |
| 181 | Listings — stats, rank and search | One view is counted when an account other than the listing's own reads a published listing, once per account per day (`seen` map, bounded), and the listing's own reads add none; an inquiry is the customer's message kept on the listing with its time and words (`inquiriesLog`), counted, the same `requestId` twice is one inquiry, and the listing's own account does not inquire on it. `rankOf` is computed on every read from the real signals — how fresh the publish is, how complete the fields are, the views and the inquiries — and the catalogue is ordered by it; `rankNote` says there is no paid place. `GET /api/listings` searches (`q` over the redacted words), filters by country, category, trade path and status, and scopes rows: a role without `records:all` reads its own rows in any status and every published listing; another account's draft is not in the catalogue. | `server/listings.js` |
| 182 | My Lists — a customer's saved lists | One JSON record per list in `meta` under `irx:mylist:<id>`: create (one name per account), rename, add a published listing (the same listing twice is one item; up to 100 items), remove an item, delete (row removed and its audit line appended). Only the account that made a list reads or changes it (`mayReadList`/`ownsList`); a company role reads all; an item whose listing left the catalogue is shown `available:false`, not silently dropped. | `server/listings.js` |
| 183 | Routes, permissions and store wiring | `GET/POST /api/listings` in `server/index.js` (sign-in, same-origin, the room write limiter, `records:own` for the supplier account and `records:write`/`records:all` for the company roles, the module deciding each act); `GET /api/listings?kind=mylists` for the saved lists. `server/rbac.js` lists the route (no new permission name, no change to any role's rights). `server/store.js` attaches the module to the pool or to memory on start-up and hands it the caller; in the process-only copy the module's audit lines go onto the same trail the owner's audit page reads (`remember_audit`), and on PostgreSQL they are written in the same transaction as the record (no double line). | `server/index.js`, `server/rbac.js`, `server/store.js` |
| 184 | Command Center — the listings room | New `listings` view in the Product group (`NAV`, `VIEWS.listings`, `lstPathName`, Persian and English labels): search by words and trade path, the listings table (product, country/category, path, MOQ/unit, status, rank, views / inquiries), the create form (product, country, category, path, MOQ, unit, description, specifications `label: value` lines, delivery levels), the move form (publish / archive / draft with a reason), the inquiry form, and My Lists (load, create, add, remove, delete) — every rule decided by the server. Wired in `roomClick`, `wireRooms` and the render dispatch. | `irx-command.html` |
| 185 | Buyer & Supplier Portal — listings and My Lists | `irx-portal.html`: a listings panel (search words and trade path, the published listings with path label, MOQ, rank, views / inquiries, an inquiry form per listing) and a “My Lists” panel (create, add a published listing, remove an item, delete the list, unavailable items marked) over `/api/listings`; both loaded with the portal's other reads. The buyer's case table carries `data-reqtable` so the existing path-filter check reads the case rows, not the listings tables beside them. | `irx-portal.html`, `tools/browser-test.js` |
| 186 | Public site — the model and its limits of responsibility | `index.html`: a new `#model` section (“How IRX works — the model, the rules, and what we do not promise”): what IRX is and is not (not the owner or the seller of the goods; no warehouse of its own), who is responsible (the supplier delivers; IRX introduces, inspects and follows), what IRX does not promise (no guarantee of a third party's performance; a quote valid for its stated period; the final terms are the contract its parties sign), the rules of a case (the four trade paths, privacy until introduction, every step recorded) and how IRX is paid (service and commission, no hidden margin). Linked from the header and footer navigation. | `index.html`, `tools/site-test.js` |
| 187 | PostgreSQL — the outbox proved across a restart | `stage-b-pg-flow-test.js` (45 → 51 checks): before the restart the owner queues an internal outbox test row (`POST /api/outbox` `action:"test"`, channel `internal` — never handed to a person) and reads it back from `/api/outbox` (`durable:true`, `storage:"postgres"`, status `queued`); after a real restart the row reads back from `/api/outbox` from the database, a relay with no channel configured reports `waiting>=1, sent:0` and makes no attempt (attempts still 0, the row still queued), and the `outboxDurable` advisory check of the readiness reading is `ok:true`. The readiness note now names `DATABASE_URL` (with the trade tables of the migrations) as what makes the outbox durable, and the PostgreSQL suites as where a queued row is read back after a real restart. The listings and My Lists are written before the restart and read back after it: the listing published, the saved list with its one item resolved, `meta` rows counted in the database (2), and the listing's and the list's audit lines still in the trail. | `tools/stage-b-pg-flow-test.js`, `server/readiness.js` |
| 188 | Tests — HTTP, self-test, real browsers | `tools/http-test.js`: new `round46Test` (memory server, port 8150, two supplier accounts and two customer accounts): a supplier registers its listing as a draft (bad path 400), another supplier is refused the draft and the publish (403) while the owner reads it whole, publishing is once (409 on the second), two customers add two views once each while the owner's reads add none, the public view hides the account and the e-mail, the inquiry is one per `requestId` and counted, the listing's own account is refused an inquiry on it (400), the catalogue searches and filters by trade path and ranks the complete listing above the bare one (note: no paid place), an archived listing takes no edit (409) and leaves the catalogue until back in draft, another supplier's draft stays out and the owner reads it, a saved list is created per account with one name, the same listing twice is one item, a missing listing is refused (404), another customer is refused the list (403) and sees none, the list is renamed / an item removed / deleted and a deleted list is not read (404), and the audit trail holds `listing.create`, `listing.publish`, `listing.inquire`, `mylist.create`, `mylist.add`, `mylist.delete`. `tools/selftest.js`: 8 new checks of the same rules in memory and the page checks (the room and the portal panels, the route in the permission table). `tools/site-test.js`: two checks of the model section (the words read with one spacing). `tools/browser-test.js` and `tools/firefox-test.js`: the listings room added to the rooms loop of both real engines. | `tools/http-test.js`, `tools/selftest.js`, `tools/site-test.js`, `tools/browser-test.js`, `tools/firefox-test.js` |
| 189 | The 321-item table of record | Ten rows to complete with the code and tests named above: 12, 13, 227, 228 (homepage model and responsibility), 133 (trade path on the listing), 137 (supplier listings), 138 and 190 (My Lists), 139 (view and inquiry stats), 140 (display rank); rows 131, 132, 136 kept partial with stronger evidence (the static catalogue still has no search or category filter; the public intake still has no structured MOQ). Counts read from the table: **201 complete (62.6%), 103 partial (32.1%), 14 not done (4.4%), 3 owner (0.9%)**, sum 321. No closed item reopened; the round-44–45 rows (271, 224, 279, 272) untouched. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

### نتیجهٔ CI این گام (commit `13370e8`)

run `50502931292`، job `155830059427` — **success** (1m19s)، Node `v22.24.0` (run اول
`50502449214` / job `155828568860` فقط در `browser-test` افتاد: `portal/*: the path filter
keeps the export/domestic case only` چون جدول‌های تازهٔ فهرست‌ها در `#app` هم `tbody tr`
داشتند؛ با نشان `data-reqtable` روی جدول پرونده‌های خریدار و خواندن آزمون از همان جدول،
در commit `13370e8` سبز شد). خروجی واقعی job اخیر:
`selftest` و `store-test` و `http-test` (با `round46Test`) و `stage-a-gap` در همان job
سبز (exit 0)؛ `outbox-test` **15**؛ `offline-test` **13**؛
`stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف؛ `backup-pg` **15**؛
`stage-b-pg-flow` **51** روی PostgreSQL یک‌بارمصرف (زنجیرهٔ کامل + Restart + جداسازی +
اثبات داوم Outbox و ماندگاری فهرست/فهرست‌های من)؛
`browser-test` **197** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛
`firefox-test` **51** با `Firefox 162.0` (desktop 1280×714 measured، phone 500×846 measured)؛
Artifact `browser-shots`: ۱۸ فایل (2,488,052 بایت، ID `17315856902`، SHA256 `1cfd08ae4b0c48599c953c1eafebebec8633d9e48ccc7504574ca7f3491133f1`).
`migration-check` و `matrix-count` و `env-check` گام‌های پیشین همان job سبز (exit 0).

نقص‌های پیدا و رفع‌شده در این گام:
- در run اول، افزودن جدول‌های فهرست‌ها و «فهرست‌های من» به `#app` درگاه، شمارش
  `#app table tbody tr` آزمون مسیرِ خریدار را به‌هم زد (فیلتر مسیر ۲ ردیف می‌دید)؛ جدول
  پرونده‌ها با `data-reqtable` نشان‌دار شد و آزمون همان جدول را می‌شمارد (`13370e8`). اصل
  آزمون عوض نشد: همان فیلتر مسیر و همان ردیف‌های پرونده.
- در `server/store.js` مسیر listing در حالت بدون پایگاه‌داده خط Audit را روی همان trail
  حافظه می‌گذارد (`remember_audit`)، وگرنه `/api/audit` در حافظه خط فهرست را نمی‌دید؛ در
  PostgreSQL خط در همان تراکنش رکورد نوشته می‌شود و تکرار نمی‌شود.



## 41. Round 47 — the CRUD of listings and My Lists completed (delete and restore), the portal's own panels, and the portal driven as a real user in Chrome

All changes below are committed on `stage-b/verify` (code and tests in `3b2f518`; the
two browser-test corrections in `973d023` and `0d401b7`; the documentation commit is the
one under this section) and run in CI. No Merge, Deploy, Preview publish, real migration,
Secret change, cost or real message/payment; Acquisition stayed paused. The 321-item table
of record is `docs/IRX-ROUND-43-RECONCILIATION-321.md`; no status changed in this round
(counts 201/103/14/3) and the evidence notes of rows 137, 138, 190 were strengthened;
the single report of this round is `docs/IRX-ROUND-47-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 190 | Listings — delete and restore | `delete` action: a listing is kept and marked `deleted` (`deletedAt`, history, audit `listing.delete`); it leaves the catalogue and every other account's view (a direct read by another account is refused 403, its owner and the company roles read it with `status:"deleted"`), `update` and `publish` on it are conflicts (409, “restore it to draft first”). `restore` action: brings it back in draft (`listing.restore`), the same status a draft has; publishing again puts it back in the catalogue with a fresh rank. | `server/listings.js` |
| 191 | My Lists — soft delete and restore | `list-delete` no longer removes the row: the record is kept with `deleted:true`, a direct read answers 404, the active list is gone and its name is free for a new list; `list-restore` brings it back with its items as they were (`mylist.restore`); `GET /api/listings?kind=mylists&deleted=1` lists the deleted lists of the account (another account sees none). Rename/add/remove on a deleted list are 404. | `server/listings.js`, `server/index.js` |
| 192 | Command Center — the move form and the deleted lists | The move form offers `delete` and `restore` beside publish/archive/draft; a “Deleted lists” panel with its own load button and a restore button for each deleted list (`data-room-act='ml-restore|<id>'`); Persian and English labels. | `irx-command.html` |
| 193 | Portal — My listings and My Lists, real operations | A “My listings” panel for the account that may write: the create/edit form (product, country, category, path, MOQ, unit, description, specifications), the edit button (form filled from the listing), publish / archive / back to draft / delete / restore buttons per row, and the server's error shown in the form. My Lists: rename (form per list), delete and restore, deleted lists shown separately with their restore button, the add form lists only published listings, the server's duplicate-name error shown. `textarea` joined the portal's field style. | `irx-portal.html` |
| 194 | PostgreSQL — the deleted rows across a restart | `stage-b-pg-flow-test.js` (51 → 54 checks): a listing and a saved list (with one item) are deleted before the real restart; after it the deleted listing reads back `status:"deleted"`, the deleted saved list reads under `deleted=1` (`deleted:true`, one item) and a direct read is 404, then both are restored (listing to draft, list with its item) and the restored list reads back by id. | `tools/stage-b-pg-flow-test.js` |
| 195 | Tests — HTTP and self-test | `round46Test` extended: a deleted listing hidden from the catalogue and from another account (403), its owner reads it, update and publish conflict (409), another supplier's restore is 403, restore puts it back in draft and a second restore is a conflict; the deleted saved list read under `deleted=1`, gone from the active lists, another customer's restore is 403, restore brings it back and a second restore is a conflict; the audit trail holds `listing.delete`, `listing.restore`, `mylist.restore`. `selftest` extended with the same rules in memory; the page checks name the new portal buttons and forms and the room's delete/restore options. | `tools/http-test.js`, `tools/selftest.js` |
| 196 | Chrome — the portal's listings and My Lists driven as a person | New `portalListingsScenario` in `tools/browser-test.js` (phone 430×932 and desktop 1280×800): the supplier's empty listing is refused by the server and the form shows the error; registers a listing; the edit button fills the form and the new MOQ saves; publish, archive, back to draft, publish again through the row's buttons; the buyer signs in, searches with the search form and filters by the trade path (a non-matching path hides the listing, the matching one finds it), opens the inquiry form and sends it, creates a list, adds the published listing, renames the list, removes the item, gets the server's duplicate-name error, deletes the list and restores it; the supplier deletes and restores its listing and publishes it again; another supplier sees none of the first supplier's own listings and none of the buyer's lists. Every click is the page's button and every submit its form; the two expected 4xx answers are cleared from the browser's resource log as the command gate's 401 is, and the page's own errors are checked at the end. | `tools/browser-test.js` |
| 197 | Two corrections found by CI | In the portal's add form the new list is chosen by its name from the select's options (the list id is not known to the test); the listing id is read from the row's own `small` element (the joined cell text runs into the next cell, so a pattern over it took the country with the id). | `tools/browser-test.js` |


### نتیجهٔ CI این گام (commit `0d401b7`)

run `50513450808`، job `155862623086` — **success** (2m3s)، Node `v22.24.0`.
خروجی واقعی job: `selftest` و `store-test` و `http-test` (با بررسی‌های تازهٔ حذف/بازیابی) و
`stage-a-gap` در همان job سبز (exit 0)؛ `outbox-test` **15**؛ `offline-test` **13**؛
`stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف؛ `backup-pg` **15**؛
`stage-b-pg-flow` **54** روی PostgreSQL یک‌بارمصرف (زنجیرهٔ کامل + Restart + جداسازی +
حذف و بازیابی فهرست و فهرست‌های من پس از Restart)؛
`browser-test` **269** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800 —
دو سناریوی تازهٔ `portalListingsScenario` در هر دو viewport اجرا شد)؛
`firefox-test` **51** با `Firefox 162.0` (desktop واقعی 1280×714، phone واقعی 500×846)؛
Artifact `browser-shots`: ۱۸ فایل (2,489,191 بایت، ID `17320350824`،
SHA256 `a31dbeed1799aca9b8740f73bc88df5398412231e77042aff4dccadd32012acf`).
`migration-check` و `matrix-count` و `env-check` گام‌های پیشین همان job سبز (exit 0).

نقص‌های پیدا و رفع‌شده در این گام (چرخه‌های CI):
- run `50513039505` / job `155861356692`: فقط در `browser-test` افتاد —
  `portal-listings/*: the published listing is added to the list and shown with its product`.
  علت: شناسهٔ فهرست کالا با الگو روی متن ردیف خوانده می‌شد و چون متن خانه‌های جدول بدون
  فاصله به هم می‌چسبد، کد کشور هم به شناسه افزوده می‌شد (`LST-…IR`) و `list-add` با
  `listingId` نادرست ۴۰۰ می‌گرفت. اکنون شناسه از عنصر `small` خود ردیف خوانده می‌شود
  (`0d401b7`).
- در همان آزمون، انتخاب فهرست تازه در فرم افزودن با شناسهٔ کالا انجام می‌شد؛ اکنون گزینهٔ
  فهرست با نام آن از میان گزینه‌های `#mlPick` انتخاب می‌شود (`973d023`).



## 42. Round 48 — the public catalogue's own filter (search, market, origin), the structured MOQ in the public supplier intake, and the portal driven in a real Firefox

All changes below are committed on `stage-b/verify` (code and tests in `d4d96b3`,
`f87ce81` and `861facf`; the documentation commit is the one under this section)
and run in CI. No Merge, Deploy, Preview publish, real migration, Secret change,
cost or real message/payment; Acquisition stayed paused. The 321-item table of
record is `docs/IRX-ROUND-43-RECONCILIATION-321.md`, updated in round 48 (four
rows to complete: 15, 131, 132, 136; counts 205/99/14/3); the single report of
this round is `docs/IRX-ROUND-48-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 198 | Public supplier intake — the structured MOQ | `PUBLIC_FIELDS` now carries `moq` (the supplier's own figure, shown so a buyer can judge the lot without asking; it is not a price); `registration()` reads `moq` (`clean(body.moq, 80)`) into the record; `viewFile()` returns it. `/api/intake` items return `moq` (the owner's queue reads what the supplier declared). Nothing private joins the public card: no company, contact, e-mail or file name. | `server/showcase.js`, `server/index.js` |
| 199 | Static catalogue — its own filter in the page | `cataloguePage`, `catalogueCards` and `CATALOGUE_FILTER`: the generated `/products/` and `/fa/products/` pages carry a `role="search"` form — the search box (`data-cat-search`), the market select (`data-cat-market`, every market of the catalogue), the origin select (`data-cat-country`, every country that has a product) — the count line (`data-cat-count`, `aria-live`), the no-match text (`data-cat-empty`) and one inline script that hides a card that does not match, updates the count and shows the no-match text: no request and nothing loaded from another host, every card on the page from the first load. Each card carries its words (`data-words`: name, market, MOQ, specifications), its market key (`data-cat`) and its origin (`data-origin`). New Persian and English labels in `T`; `.filters` CSS; `.card[hidden]{display:none}`. | `tools/pages.js` |
| 200 | Firefox — the portal driven end to end | The owner invites two role accounts by the server's own route (`POST /api/accounts` invite, then each accepts its token with a password: `firefox.supplier@example.com` as supplier, `firefox.buyer@example.com` as sales); new `portalSuite` after each `pageSuite` (desktop and phone, 12 checks per label): the portal loads; the supplier signs in and the form shows; an empty listing is refused by the server and the form shows its error; a listing registers as a draft; the publish button puts it in the catalogue (the id read from the row's own `small`); no horizontal overflow with a listing (a screenshot per label); the buyer signs in and the catalogue and My Lists show; the search finds the listing with its Export label; a list is created; the listing is added and shown with its product; the list is deleted and moves to the deleted lists with its restore button; it is restored with its item. | `tools/firefox-test.js` |
| 201 | Chrome — the public catalogue's filter driven as a person | New `catalogueScenario` in each viewport (phone 430×932 and desktop 1280×800, 11 checks per viewport): the catalogue loads with its filter and every card; the count line names the number of cards; the search "saffron" leaves only the two matching cards; a search with no match hides every card and shows the no-match text; the market "rugs" leaves only that market's two cards; the origin "IR" keeps every card; the filtered page has no overflow and declares its language, direction and viewport; the Persian page filters in RTL with its own word ("زعفران"); the Persian page declares `lang=fa`, `dir=rtl`, its viewport and title with no overflow (a direct shape check, since `layout()` asserts English LTR). | `tools/browser-test.js` |
| 202 | Tests — self-test, HTTP and site | `selftest`: a supplier file keeps the MOQ it declared, the approved public card carries it, `viewFile` returns it and `PUBLIC_FIELDS` contains `moq`. `http-test` (`round46Test`, step 8c): `POST /api/public/supplier` with `moq:"MOQ 2 kg"` → the owner's `/api/intake` row has it → the intake move to approved → `GET /api/public/showcase` card has it and the public text carries neither the e-mail nor the company. `site-test`: three checks per language — the filter elements and the script are in the page; every card carries its market, origin and words; the selects list every market and every origin and the no-match text is there. | `tools/selftest.js`, `tools/http-test.js`, `tools/site-test.js` |
| 203 | Chrome — the race in the portal scenario's buyer steps | The first version sent the export search first; in the phone viewport the sign-in's own read already puts the just-published listing on the page and it is the only published listing, so the "found" wait was satisfied by the sign-in's render before the search's answer arrived; the test then filled the form and submitted the domestic filter while the export search was still in flight — the portal renders from its state and rebuilds its form on every answer, so the late answer rebuilt the form and lost the filled values. The filter now goes first (a row that was there, hidden only by the filter's own answer), then the search (only its own answer shows the row again), then the filter hides it again and clearing the filter (`path=""`) finds it again. The three checks keep their names; nothing is weakened. | `tools/browser-test.js` |
| 204 | The 321-item table of record | Four rows to complete with the code and tests named above: 15 and 136 (the structured MOQ in the public supplier intake, the card and the owner's queue), 131 and 132 (the static catalogue's own search and its market and origin filters in both languages, driven in Chrome). Counts read from the table: **205 complete (63.9%), 99 partial (30.8%), 14 not done (4.4%), 3 owner (0.9%)**, sum 321, the percentages sum 100.0. No closed item reopened; the round-44–47 rows untouched. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

### نتیجهٔ CI این گام (commit `861facf`)

run `50520877622`، job `155885727484` — **success** (1m50s)، Node `v22.24.0`.
خروجی واقعی job: `selftest` و `store-test` و `http-test` (با گام ۸c برای MOQ) و
`stage-a-gap` در همان job سبز (exit 0)؛ `outbox-test` **15**؛ `offline-test` **13**؛
`stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف؛ `backup-pg` **15**؛
`stage-b-pg-flow` **54** روی PostgreSQL یک‌بارمصرف؛
`browser-test` **291** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800 —
`catalogueScenario` در هر دو viewport و ترتیب تازهٔ خریدار)؛
`firefox-test` **76** با `Firefox 162.0` (desktop واقعی 1280×714، phone واقعی 500×846 —
`portalSuite` در هر دو برچسب)؛ Artifact `browser-shots`: ۲۰ فایل (2,555,247 بایت،
ID `17322916850`، SHA256 `d2ce08a003f50b8f921f75b47672a4a190217f2bdbb61b21b140710b9efe75b7`).
`migration-check` و `matrix-count` و `env-check` گام‌های پیشین همان job سبز (exit 0).

نقص‌های پیدا و رفع‌شده در این گام (چرخه‌های CI):
- run `50518310200` / job `155877727225`: فقط در `http-test` افتاد —
  `round 46: the public supplier file keeps the MOQ it declared and the approved showcase card carries it ([200,null,200,"MOQ 2 kg"])`.
  فایل MOQ خود را نگه می‌داشت و کارت عمومی نشان می‌داد، ولی صف `/api/intake` فیلد را
  برنمی‌گرداند؛ با یک خط (`moq: item.moq || ""`) رفع شد (`f87ce81`). در همان run
  `firefox-test` با `portalSuite` تازه (۷۶) سبز بود.
- run `50519422514` / job `155881203063` (روی `f87ce81`): فقط در `browser-test` افتاد —
  `portal-listings/phone: the trade path filter hides the listing when the path does not match`.
  علت: رقابت در ترتیب خود آزمون بود، نه ایراد صفحه — در viewport تلفن، خواندنِ خودِ ورود
  فهرست تازه‌منتشرشده را روی صفحه می‌گذارد و همان تنها فهرست منتشرشده است، پس `found`
  به‌جای پاسخ جست‌وجو با همان رندر ورود برآورده می‌شد؛ آزمون فرم را پر می‌کرد و فیلتر
  `domestic` را می‌فرستاد در حالی که جست‌وجوی `export` هنوز در راه بود؛ درگاه پاسخ را از
  state خودش می‌سازد و فرم را از نو می‌سازد، پس پاسخ دیررس مقادیر پر‌شده را از دست
  می‌داد. اکنون فیلتر اول و جست‌وجو دوم است، یک درخواست در هر زمان (`861facf`).
- در همان run `50519422514` بقیهٔ گام‌ها (`http-test`، `selftest`، `stage-b-pg` ۱۵۳،
  `backup-pg` ۱۵، `stage-b-pg-flow` ۵۴، `firefox-test` ۷۶) سبز بودند.



## 43. Round 49 — the public catalogue's filter in a real Firefox, the sign-in window and the authenticator step proven across a PostgreSQL restart, and a missing require found and fixed

All changes below are committed on `stage-b/verify` (code and tests in `17d0dc9`
and `bbde51b`; the documentation commit is the one under this section) and run in
CI. No Merge, Deploy, Preview publish, real migration, Secret change, cost or real
message/payment; Acquisition stayed paused. The 321-item table of record is
`docs/IRX-ROUND-43-RECONCILIATION-321.md`: no row changed status, and its headline
was made to agree with the rows (205/100/13/3 — row 130 had left «نیست» in round 41
and was still counted there); the single report of this round is
`docs/IRX-ROUND-49-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 205 | Firefox — the public catalogue's filter at both sizes | New `catalogueSuite` after each `portalSuite` (desktop and phone, 7 checks per label): the catalogue loads with its filter and every card; the count line; the search "saffron" (two cards); a search with no match (every card hidden, the no-match text shown); the market "rugs"; the origin "IR"; the Persian catalogue filters in RTL with "زعفران" and has no horizontal overflow. The page is static and needs no account; the filter is the page's own inline script, no request. | `tools/firefox-test.js` |
| 206 | PostgreSQL — the sign-in window and the authenticator step across a real restart | `stage-b-pg-flow-test.js` (54 → 57 checks): five wrong owner passwords from one address (last hop of `x-forwarded-for`) are refused 401 and the sixth is 429 even with the right password; a `finance` account proves its authenticator, signs in once with a code and the same code is refused again; after a real restart the same code is still refused, the next step's code signs in, and the same address is still closed — the window (`irx:rate:login:<address>`) and the step (`irx:totp:acc:<id>`) read from `meta`. | `tools/stage-b-pg-flow-test.js` |
| 207 | Defect found on PostgreSQL — the sign-in gate never loaded the database module | `server/auth.js` called `db.readMeta` / `db.writeMeta` / `db.deleteMeta` without `require("./db.js")`; each call threw a `ReferenceError` swallowed by its `try/catch`, so the sign-in window was only ever in the process memory on PostgreSQL. One line adds the require; the new PostgreSQL checks prove it. A scan of the 24 modules that call `db.*` against the 23 that required `./db.js` named the one file. | `server/auth.js` |
| 208 | Self-test — a stored step refuses its own code | `mfa.verify(secret, code, at, scope, storedLast)` refuses the code of a step the database already holds (as after a restart) and accepts it with no stored step. `server/mfa.js`'s header now states the durable step exactly (`verifyStored`, `meta`, the PostgreSQL suite). | `tools/selftest.js`, `server/mfa.js` |
| 209 | The 321-item table of record — the corrected split | Counted row by row from the table: **205 complete (63.9%), 100 partial (31.2%), 13 not done (4.0%), 3 owner (0.9%)**, sum 321, the percentages sum 100.0. Row 130 moved نیست → جزئی in round 41 and the headline had kept it in نیست (partial 103 + 1, not done 14 − 1; after round 48's four rows 100 and 13). Notes of 80, 224 and 254 strengthened; no closed item reopened. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

### نتیجهٔ CI این گام (commit `bbde51b`)

run `50528231065`، job `155908607871` — **success** (1m44s)، Node `v22.24.0`.
خروجی واقعی job: `selftest` و `store-test` و `http-test` و `stage-a-gap` در همان job
سبز (exit 0)؛ `outbox-test` **15**؛ `offline-test` **13**؛
`stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف؛ `backup-pg` **15**؛
`stage-b-pg-flow` **57** روی PostgreSQL یک‌بارمصرف (زنجیره + Restart + پنجرهٔ ورود و
step کد TOTP پس از Restart)؛ `browser-test` **291** با `Chrome/159.0.8154.58`
(phone 430x932, desktop 1280x800)؛ `firefox-test` **90** با `Firefox 162.0`
(desktop واقعی 1280×714، phone واقعی 500×846 — `catalogueSuite` در هر دو برچسب)؛
Artifact `browser-shots`: ۲۰ فایل (2,555,195 بایت، ID `17325353695`، SHA256
`884af6831150245e219db1355b736edb2bd4b4099e162a7278e92486ac4dc85d`).
`migration-check` و `matrix-count` و `env-check` گام‌های پیشین همان job سبز (exit 0).

نقص‌های پیدا و رفع‌شده در این گام (چرخه‌های CI):
- run `50525838922` / job `155901170172`: فقط در `stage-b-pg-flow` افتاد —
  `pg-flow: the code used before the restart is refused after it, the next code signs in,
  and the closed sign-in window is still closed ([401,"this code was already used; wait for
  the next one",200,null,200])`. کد TOTP درست رد شد، ولی پنجرهٔ ورود پس از Restart باز
  بود. علت یک نقص واقعی بود: `server/auth.js` ماژول `./db.js` را بار نمی‌کرد و هر سه
  فراخوانی `db.readMeta`/`db.writeMeta`/`db.deleteMeta` با `ReferenceError` در
  `try/catch` گم می‌شد؛ پس پنجره روی PostgreSQL فقط در حافظهٔ پروسه بود (آزمون‌های
  حافظه‌ای آن را نمی‌دیدند و آزمون PG هرگز رمز نادرست نداده بود). با یک خط
  (`const db = require("./db.js")`) رفع شد (`bbde51b`) و با سه بررسی تازهٔ PG ثابت شد.
  در همان run بقیهٔ گام‌ها از جمله `browser-test` (۲۹۱) و `firefox-test` (۹۰) سبز بودند.



## 44. Round 50 — the trade desk on the second-factor list, the awarded reverse auction and its bid versions across a PostgreSQL restart, and a foreign-key defect of the auction found and fixed

All changes below are committed on `stage-b/verify` (code and tests in `da16696`,
`32230c0` and `ff28ed1`; the documentation commit is the one under this section)
and run in CI. No Merge, Deploy, Preview publish, real migration, Secret change,
cost or real message/payment; Acquisition stayed paused. The 321-item table of
record is `docs/IRX-ROUND-43-RECONCILIATION-321.md`: no row changed status
(counts 205/100/13/3), and the notes of rows 80, 253 and 254 were strengthened;
the single report of this round is `docs/IRX-ROUND-50-REPORT.md`.

| # | Area | Change | File |
|---|---|---|---|
| 210 | MFA — the trade desk joins the second-factor list | `SECOND_FACTOR` is `["owner", "manager", "finance", "compliance", "trade"]`: by the list's own test the trade desk holds `records:all` and `records:write` (every row of the company and the right to replace it), the roadmap's A14. `selftest`: the trade role needs a second factor and the sales, supplier and auditor roles do not; a trade invitation answers 428 with a secret; activation and sign-in take the code. `http-test`: a trade account is invited, answers 428, activates and signs in with its own code (the owner-lists scenario), and in the cost scenario a trade account proves its authenticator while a sales account still signs in with its password alone and gets no secret. `irx-accounts.html`: the sentence names the roles the server lists and counts the others from the same list instead of a fixed “Seven roles”. `store-test`: the low-risk role change moves the account to `supplier` (the fabricated expiry session carries that role). | `server/rbac.js`, `irx-accounts.html`, `tools/selftest.js`, `tools/http-test.js`, `tools/store-test.js` |
| 211 | PostgreSQL — the awarded reverse auction across a real restart | `stage-b-pg-flow-test.js` (57 → 59 checks): a public RFQ is taken, the reverse auction created on it as a draft, the supplier `SUP-000002` invited, its acceptance recorded and the round opened; a sealed bid is taken in two versions (1150 then 1130 USD) and the owner awards the first with a reason. After a real restart the auction reads back `awarded` with its chosen bid and reason, both bid versions with their prices, and the supplier's participation `accepted` — from the trade tables of migration 002 (`auctions`, `auction_participants`, `auction_bids`). | `tools/stage-b-pg-flow-test.js` |
| 212 | Defect found on PostgreSQL — `auction-create` wrote the word “owner” into `buyer_id` | `auctions.buyer_id` is a key into `buyers` (migration 002) and the seed book has no buyer with the id `owner`; the insert failed the foreign key, the change rolled back and the route answered 503 (the server log of job `155923190031` names `auctions_buyer_id_fkey`). The auction now takes the buyer of its case (through its RFQ), or the first buyer row the book holds when the case has none — a real buyer row, never a made-up id. | `server/actions.js` |
| 213 | The 321-item table of record | No status changed: **205 complete (63.9%), 100 partial (31.2%), 13 not done (4.0%), 3 owner (0.9%)**, sum 321, the percentages sum 100.0. Notes of rows 80 and 253: the trade desk now needs a second factor; the remaining reason is the owner's key (`OWNER_MFA_SECRET`). Note of row 254: the trade desk joined the second-factor list. No closed item reopened. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

### نتیجهٔ CI این گام (commit `ff28ed1`)

run `50533998239`، job `155926651485` — **success**، Node `v22.24.0`.
خروجی واقعی job: `selftest` **954** (در job `155925443719` روی `32230c0` خوانده و در
همین job هم سبز)؛ `store-test` و `http-test` و `stage-a-gap` در همان job سبز
(exit 0)؛ `outbox-test` **15**؛ `offline-test` **13**؛
`stage-b-pg` **153** روی PostgreSQL 16.16 یک‌بارمصرف؛ `backup-pg` **15**؛
`stage-b-pg-flow` **59** روی PostgreSQL یک‌بارمصرف (زنجیره + Restart + حراج معکوس
اعطاشده و نسخه‌های پیشنهاد پس از Restart)؛ `browser-test` **291** با
`Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛ `firefox-test` **90** با
`Firefox 162.0` (desktop واقعی 1280×714، phone واقعی 500×846)؛
Artifact `browser-shots`: ۲۰ فایل (2,552,308 بایت، ID `17328012403`، SHA256
`f81fa5ed8615beb6bec27d6aee271106647d83f67fb2ac6cd65b68320b1e11d9`).
`migration-check` و `matrix-count` و `env-check` گام‌های پیشین همان job سبز (exit 0).

نقص‌های پیدا و رفع‌شده در این گام (چرخه‌های CI):
- run `50532887302` / job `155923190031` (روی `da16696`): سه جا افتاد —
  `store-test` (`a role change succeeds for a low-risk role`: حساب به `trade` می‌رفت
  که اکنون عامل دوم می‌خواهد)، `http-test` (`a trade account signs in with its
  password alone`: آزمون نقش‌محور تک‌عاملی می‌خواست) و `stage-b-pg-flow` (بررسی تازهٔ
  حراج: `auction-create` پاسخ ۵۰۳ داد). لاگ سرور علت واقعی را گفت:
  `insert or update on table "auctions" violates foreign key constraint
  "auctions_buyer_id_fkey"` — `Key (buyer_id)=(owner) is not present in table
  "buyers"`. در همان run `selftest` (۹۵۴)، `stage-b-pg` (۱۵۳)، `backup-pg` (۱۵)،
  `browser-test` (۲۹۱) و `firefox-test` (۹۰) سبز بودند.
- run `50533617630` / job `155925443719` (روی `32230c0`): فقط `http-test`، یک بررسی:
  آزمون هزینه `trade.accepted === 428` را می‌خواند، ولی یاری‌گر وضعیت آخرین
  accept را برمی‌گرداند (۲۰۰ پس از کد) و نشانهٔ نقش همان authenticator است؛ در
  `ff28ed1` اصلاح شد. در همان run `selftest` (۹۵۴)، `store-test` (exit 0)،
  `stage-b-pg` (۱۵۳)، `backup-pg` (۱۵)، `stage-b-pg-flow` (۵۹)، `browser-test`
  (۲۹۱) و `firefox-test` (۹۰) سبز بودند.

---

## ۴۵. دور ۵۱ — خریدار حراج معکوس از زنجیرهٔ واقعی RFQ → پرونده → خریدار (حذف انتخاب «اولین خریدار دفتر» و واژهٔ «owner»)، با آزمون چند خریدار، جداسازی مالکیت، دسترسی متقاطع، rollback و ماندگاری پس از Restart

commit کد و آزمون: `19f8dd6` و `2ab0e66` (فقط روی `stage-b/verify`). commit مستندات همین پرونده است.

| # | بند/موضوع | چه شد | کجا |
|---|---|---|---|
| 214 | اصلاح `auction-create` — خریدار از زنجیرهٔ واقعی | منطق دور ۵۰ که «اولین ردیف خریدار دفتر» را برمی‌داشت و اگر دفتر خالی بود واژهٔ «owner» را می‌نوشت حذف شد. اکنون خریدار از زنجیرهٔ خود معامله خوانده می‌شود: پرونده‌ای که RFQ باز کرده (`REQ-<rfq id>`) و سپس خود RFQ (`(dealCase && dealCase.buyerId) \|\| rfq.buyerId`)؛ روی PostgreSQL ستون `buyer_id` در جدول `rfqs` نیست، پس پس از reload یا Restart تنها `requests.buyer_id` خریدار را نگه می‌دارد. همهٔ بررسی‌ها پیش از هر نوشتن انجام می‌شود: نبود خریدار در زنجیره («this request has no buyer: an auction needs the buyer of its case»)، نامی که خریدار زنجیره نیست («the buyer named is not the buyer of this request»)، شناسه‌ای که ردیف خریدار نیست («the buyer of this request is not a buyer row»)، و مالکیتی که `scope.buyerLink` رد می‌کند؛ آن‌گاه `ensureCase` و `auctionEngine.create`. تغییر روی نسخهٔ staging (`changeWith`) انجام می‌شود، پس رد شدن، نه پرونده و نه حراج باقی می‌گذارد. خط ممیزی و پاسخ، خریدار را نام می‌برند (`after.buyer`، `buyerId`). نقش‌های محدود (`sales`) پیش از نوشتن با ۴۰۳ («a role without records:all may not make this change yet: auction-create») رد می‌شوند. | `server/actions.js` |
| 215 | آزمون‌ها | `tools/selftest.js` ۹۵۴ → ۹۶۵: سند تجاری دو خریدار دارد (`BUY-FIRST` جلوتر از `BUY-AUCTION`) و حراج باید خریدار پروندهٔ خود را بگیرد؛ یک بلوک قواعد تازه (۱۰ بررسی: زنجیره، نام نادرست، نبود خریدار، شناسهٔ ناموجود، اولویت پرونده بر RFQ، خریدار حساب خودی، خریدار حساب دیگر، خریدار نمونهٔ بی‌مالک). `tools/http-test.js` (`tradeCoreTest`): درخواست دوم خریدار خود را جلوی دفتر می‌گذارد و حراج درخواست اول خریدار خودش را می‌گیرد؛ درخواست سوم با نام خریدار نادرست ۴۰۰ و بدون حراج تازه، پروندهٔ خود درخواست دست‌نخورده (`received`) و شمارش‌ها بی‌تغییر؛ درخواست seed بی‌خریدار ۴۰۰ و بدون حراج. `tools/stage-b-pg-flow-test.js` ۵۹ → ۶۹: همان زنجیره روی PostgreSQL — لینک در `/api/state` و در جدول `auctions`، رد شدن نام نادرست با پروندهٔ `received` در جدول `requests`، seed بی‌خریدار بدون ردیف، لینک پس از Restart واقعی، و حراج ساخته‌شده پس از Restart روی درخواستی که `rfqs` دیگر `buyerId` ندارد و خریدارش تنها از `requests.buyer_id` می‌آید؛ حساب `sales` با ۴۰۳ رد و یک ردیف حراج دست‌نخورده. | `tools/selftest.js`، `tools/http-test.js`، `tools/stage-b-pg-flow-test.js` |
| 216 | جدول ۳۲۱ | هیچ ردیفی وضعیت خود را عوض نکرد (**۲۰۵ کامل / ۱۰۰ جزئی / ۱۳ نیست / ۳ مالک**، جمع ۳۲۱). این دور اصلاح نقص و قاعدهٔ پیوند خریدار حراج است، نه بند تازه؛ بند بسته‌شده‌ای باز نشد و ردیف‌های دور ۴۴–۵۰ دست‌نخورده‌اند. | `docs/IRX-ROUND-51-REPORT.md`، `docs/IRX-ROUND-43-RECONCILIATION-321.md` |
| 217 | نخستین اجرای CI و دو اصلاح آزمون | run `50539631425` / job `155944283210` (روی `19f8dd6`): `http-test` یک بررسی تازه و `stage-b-pg-flow` دو بررسی تازه افتادند — آزمون‌ها فرض کرده بودند رد شدن حراج پرونده‌ای نمی‌گذارد، در حالی که پرونده را خود درخواست عمومی باز کرده (پس همان یک پرونده با خریدار خود و وضعیت `received` می‌ماند)، و در فرایند در حال اجرا خریدار درخواست دوم جلوی دفتر است. در `2ab0e66` آزمون‌ها پروندهٔ درخواست را با خریدار و وضعیتش و شمارش درخواست/حراج پیش و پس از رد شدن می‌سنجند و خریدار درخواست دوم را ردیف اول دفتر در همان فرایند می‌دانند. در همان run `selftest` (۹۶۵)، `store-test`، `stage-b-pg` (۱۵۳)، `backup-pg` (۱۵)، `browser-test` (۲۹۱) و `firefox-test` (۹۰) سبز بودند. | `tools/http-test.js`، `tools/stage-b-pg-flow-test.js` |

### نتیجهٔ CI این گام (commit `2ab0e66`)

run `50540258843`، job `155946248069` — **success**، ۲m 12s، Node `v22.24.0`.
خروجی واقعی job: `stage-b-pg-flow` **69** روی PostgreSQL 16.16 یک‌بارمصرف (زنجیره + Restart
واقعی + حراج: پیوند خریدار، رد نام نادرست، seed بی‌خریدار، حراج پس از Restart از
`requests.buyer_id`، حساب `sales` با ۴۰۳)؛ `stage-b-pg` **153**؛ `backup-pg` **15**؛
`browser-test` **291** با `Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛
`firefox-test` **90** با `Firefox 162.0` (desktop واقعی 1280×714، phone واقعی 500×846)؛
`outbox-test` **15**؛ `offline-test` **13**؛ Artifact `browser-shots`: ۲۰ فایل
(2,552,603 بایت، ID `17330568025`، SHA256
`25bb9fe7fdb75f6e0ea76e39eae361244ecf80ab586692b7abccf561596c2da3`).
`selftest` **965** در job `155944283210` روی `19f8dd6` خوانده شد و در job
`155946248069` هم سبز بود؛ `store-test` و `http-test` و `stage-a-gap-test` (۱۵) در
همان job سبز (exit 0)؛ `migration-check`، `matrix-count`، `env-check`، `secret-scan`،
`site-test`، `publish-site --check` و `pages` گام‌های پیشین همان job سبز (exit 0).
`https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50540258843`.

---

## ۴۶. دور ۵۲ — خطاهای قابل ردیابی بدون افشای اطلاعات (G36، بند ۲۵۸): شناسهٔ درخواست روی هر پاسخ، خط ساخت‌یافته در لاگ برای هر پاسخ ناموفق `/api/`، و بلوک وابستگی در `/api/health` با ۵۰۳

commit کد و آزمون: `0da5bbb` (فقط روی `stage-b/verify`؛ commit مستندات همین پرونده است). پیوند خریدار حراج دور ۵۱ دست‌نخورده ماند.

| # | بند/موضوع | چه شد | کجا |
|---|---|---|---|
| 218 | بند ۲۵۸ (G36) — خطاهای قابل ردیابی بدون افشا | هر پاسخ سرور سرآیند `x-irx-request-id` دارد (`RQ-` + زمان base36 + ۳ بایت تصادفی hex؛ بی‌حساب، بی‌نشانی، بی‌رکورد، بی‌هدر و بی‌بدن). هر پاسخ خطای JSON (status ≥ 400) همان شناسه را در بدن به‌نام `requestId` می‌آورد؛ پاسخ موفق بدن خود را دست‌نخورده نگه می‌دارد. هر پاسخ ناموفق `/api/` هنگام تمام‌شدن یک خط ساخت‌یافته در لاگ سرور می‌نویسد: `[irx] request id=… method=… path=… status=… ms=…`؛ مسیر پیش از `?` بریده می‌شود (پس جست‌وجو/ایمیل/توکن در query هرگز به لاگ نمی‌رسد). خطای کنترل‌نشدهٔ درخواست هم با همان شناسه در لاگ و پاسخ ۵۰۰ از `sendJSON` (پس با شناسه در سرآیند و بدن) ثبت می‌شود. پاسخ ۵۰۳ «busy» و همهٔ ردهای `sendJSON` (401/403/404/405/409/429/500/503) بدون تغییر در هر مسیر همان شناسه را می‌گیرند. هیچ stack، SQL یا رشتهٔ اتصال به پاسخ افزوده نمی‌شود. | `server/index.js` (`nextRequestId`، `logPath`، `sendJSON`، سرور `createServer`) |
| 219 | بند ۲۵۸ — بلوک وابستگی `/api/health` و ۵۰۳ | `/api/health` اکنون `dependencies.database` دارد: `required` فقط در فرایند زنده (`env.production`) درست است؛ `ok` فقط وقتی رکوردها واقعاً در PostgreSQL‌اند (`snap.storage === "postgres"`)؛ `storage` و `reason` (جملهٔ کوتاه خود snapshot؛ بی‌میزبان/رمز/رشته). وابستگی الزامی که ok نیست پاسخ را **۵۰۳** می‌کند (`ok:false`)؛ پیش‌نمایش روی حافظه (یا محیط blocked) همچنان **۲۰۰** می‌دهد و در بلوک می‌گوید پایگاه داده نیست و الزامی نیست. فیلدهای پیشین (`storage`، `version`، `auth`، `env`، `started`، `sandboxed`، `blocked`، `dev`، `writes`، `saves`، `pool`، `trade`، `road`، `cost`، `owner`، `ownerIndexes`، `outbox`) بی‌تغییرند. | `server/index.js` (`dependencies`، `dependenciesReady`، مسیر `/api/health`) |
| 220 | آزمون‌ها | `tools/http-test.js`: سناریوی تازهٔ `traceableErrorTest` (پیش‌نمایش روی حافظه، رمز تنظیم‌شده، پورت 8116) — ۱۰ بررسی: سلامت ۲۰۰ با بلوک وابستگی غیرالزامی و بی‌رشتهٔ اتصال؛ شناسه در سرآیند و نه در بدن موفق؛ خواندن ردشده `/api/state?secret=marker-value-1&token=abc` ۴۰۱ با شناسه در سرآیند و بدن، بی‌stack/رشتهٔ اتصال/نشانگر؛ دو شناسهٔ متفاوت برای دو درخواست؛ ۴۰۴ نقطهٔ ناشناخته با شناسه؛ وجود خط `[irx] request id=<id> method=GET path=/api/state status=401 ms=` در لاگ و نبودن `marker-value-1`/`token=abc`/`postgresql://`/` at Object.` در لاگ؛ ورود نادرست ۴۰۱ با شناسه و خط ساخت‌یافتهٔ خود (`method=POST path=/api/auth/login status=401`). `productionOpenTest`: حلقهٔ شروع ۵۰۳ را هم «بالا» می‌شمارد و سلامت **۵۰۳** با `required:true`، `ok:false`، `storage:"memory"`، `requestId` برابر سرآیند و بی‌رشتهٔ اتصال را می‌سنجد. `productionNoDbTest`: همان ۵۰۳ و بلوک وابستگی و شناسه. `tools/offline-test.js` (۱۳ → ۱۴): پیش‌نمایش با پایگاه دادهٔ بریده سلامت ۲۰۰ با `"dependencies":{"database":{"required":false,"ok":false`، سرآیند شناسه و بی‌رشتهٔ اتصال. `tools/stage-b-pg-flow-test.js` (۶۹، پس از Restart واقعی روی PostgreSQL): `dependencies.database.ok:true`، `storage:"postgres"`، `required:false`. | `tools/http-test.js`، `tools/offline-test.js`، `tools/stage-b-pg-flow-test.js` |
| 221 | جدول ۳۲۱ | یک بند تغییر کرد: **۲۵۸** از «جزئی» به «کامل» (**۲۰۶ کامل ۶۴٫۲٪، ۹۹ جزئی ۳۰٫۸٪، ۱۳ نیست ۴٫۰٪، ۳ مالک ۰٫۹٪**؛ جمع ۳۲۱، جمع دقیق درصدها ۱۰۰٫۰، جمع یک‌رقمی ۹۹٫۹). هیچ بند بسته‌شده‌ای باز نشد؛ ردیف‌های دور ۴۴–۵۱ (جز ۲۵۸) دست‌نخورده‌اند. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` §۲، ردیف ۲۵۸، §۵؛ `docs/IRX-ROUND-52-REPORT.md` |

### نتیجهٔ CI این گام (commit `0da5bbb`)

run `50552421903`، job `155984281646` — **success**، ۱m 47s، Node `v22.24.0` (اولین push سبز بود).
خروجی واقعی job: `offline-test` **14** (۱۴ بررسی، سرور با پایگاه دادهٔ بریده زنده ماند)؛
`stage-b-pg` **153**؛ `backup-pg` **15**؛ `stage-b-pg-flow` **69** روی PostgreSQL 16.16
یک‌بارمصرف (زنجیره + Restart واقعی + جداسازی + مجوزها)؛ `browser-test` **291** با
`Chrome/159.0.8154.58` (phone 430x932, desktop 1280x800)؛ `firefox-test` **90** با
`Firefox 162.0` (desktop واقعی 1280×714، phone واقعی 500×846)؛ `outbox-test` **15**؛
Artifact `browser-shots`: ۲۰ فایل (2,547,484 بایت، ID `17336226221`، SHA256
`52a12116a74cccdd32afa8fdf5c9bde79dadf45d763348e11a54aae0fdf8baee`).
گام Stage A (selftest، store-test، http-test، stage-a-gap) و گام‌های
`pages`، `secret-scan`، `site-test`، `publish-site --check`، `migration-check`،
`matrix-count`، `env-check` در همان job سبز (exit 0)؛ شمارش‌های داخل گام Stage A بالای
بُریدگی لاگ این ابزار است (در job پیشین `selftest` ۹۶۵ خوانده شد و در این دور کد
`selftest` تغییری نداشت).
`https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50552421903`.

### نتیجهٔ job مستندات دور ۵۲

commit `c0dfebf`، job `155986762072` — **success**، ۱m 52s (کد و آزمون‌ها روی `0da5bbb` سبز بودند).

---

## ۴۷. دور ۵۳ — نمایش و کپی شناسهٔ خطا در رابط کاربری (فقط خطاها) و ماسک ایمیل/توکن در لاگ

commit کد و آزمون: `1dd911c` (فقط روی `stage-b/verify`؛ commit مستندات همین پرونده است). بند ۲۵۸ دست‌نخورده و کامل ماند.

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 222 | `irx-error.js` (جدید) | `IRX_ERROR.text/show` پیام کوتاه سرور و فقط وقتی `requestId` با الگوی `^RQ-[A-Z0-9-]{4,40}$` هست، دکمهٔ `button[data-irxref]` می‌سازد؛ متن با `createTextNode` (بی‌markup)، دکمه فقط خود شناسه را کپی می‌کند (`navigator.clipboard.writeText` یا textarea پنهان + `execCommand("copy")`) و ۱٫۵ ثانیه «copied» با `data-copied="1"` نشان می‌دهد؛ پاسخ بدون شناسه فقط پیام (یا خط خود صفحه) را دارد؛ پاسخ موفق چیزی نمی‌گیرد؛ بی‌stack/SQL/رشتهٔ اتصال/رکورد. در `tools/site-files.js` `FILES` آمد. در `index.html`/`app.js` (فرم عمومی)، `irx-trade.html` (`#note` در act و quote-compare)، `irx-meetings.html` (`#errLine`)، `irx-portal.html` (خطای ورود با دکمهٔ کپی، خطای فهرست/فهرست‌ها/استعلام با مرجع) بارگذاری/استفاده شد. | `irx-error.js`، `app.js`، `index.html`، `irx-trade.html`، `irx-meetings.html`، `irx-portal.html`، `tools/site-files.js` |
| 223 | ماسک مسیر لاگ | `logPath` هر قطعهٔ مسیر که ایمیل (`@`) دارد را `[email]` و هر شناسهٔ بلند (۲۴+ نویسه از `A-Za-z0-9_-`، مثل توکن/هش/کلید حساب) را `[id]` می‌کند؛ نام مسیر و شناسه‌های کوتاه (`REQ-…`، `AUC-…`) می‌مانند؛ query string از پیش حذف بود. | `server/index.js` |
| 224 | آزمون‌ها | `tools/http-test.js` `traceableErrorTest`: ۴۰۰ واقعی (اکشن خالی مالک)، ۴۰۳ واقعی (حساب `auditor` دعوت/پذیرش/ورود و رد تغییر با `permission:"records:write"`)، ۴۲۹ واقعی (ورودهای نادرست تا بسته‌شدن پنجره)، هر کدام با شناسه در سرآیند و بدن و خط ساخت‌یافتهٔ خود در لاگ؛ و ۴۰۴ با ایمیل و توکن ۲۴نویسه‌ای در مسیر که خط لاگ `/api/not-a-route/[email]/[id]` است و ایمیل/توکن در آن نیست. `tools/browser-test.js` `portalListingsScenario`: ورود نادرست (۴۰۱) مرجع را در `#inErr` نشان می‌دهد، فهرست خالی (۴۰۰) مرجع را در `#myLstErr` نشان می‌دهد، دکمهٔ کپی فقط شناسه را در کلیپ‌بورد (شبیه‌سازی‌شده) می‌گذارد و `data-copied="1"` می‌شود، و پاسخ موفق خطا/مرجع ندارد. ۵۰۰ از راه `sendJSON` (دور ۵۲) و شکل پاسخ آن پوشش دارد؛ مسیری در سرور سالم preview خطای ۵۰۰ نمی‌دهد و صادقانه همین گفته می‌شود. | `tools/http-test.js`، `tools/browser-test.js` |
| 225 | جدول ۳۲۱ | بی‌تغییر در وضعیت (**۲۰۶/۹۹/۱۳/۳**، جمع ۳۲۱). نمایش شناسه در نیمهٔ UI بند ۲۵۸ انجام شد؛ دیدگاه‌های اتاق فرمان، حساب‌ها، تأمین‌کننده، شرکت، هزینه، نمایندگان و دعوت هنوز `IRX_ERROR` را بار نکرده‌اند (گام بعدی). | `docs/IRX-ROUND-53-REPORT.md` |

---

## ۴۸. دور ۵۵ — تأیید سبز شدن دور ۵۴ (job `155999332911`)، بستن IRX_ERROR، و اتاق جلسهٔ ده‌نفره روی PostgreSQL و Chrome

### نتیجهٔ CI دور ۵۴ (commit `cb678a0`)

run `50557243459`، job `155999332911` — **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۳**،
`backup-pg` **۱۵**، `stage-b-pg-flow` **۶۹**، `browser-test` **۳۰۳** (از ۲۹۱؛ شش بررسی تازهٔ
IRX_ERROR در دو اندازه: مرجع فهرست ردشده، کپی شناسه، پیام تنها بدون `requestId`، شکست کپی با
بازگشت دکمه به شناسه و بی‌خطای دوم، و پاسخ موفق بی‌خطا/مرجع؛ Chrome/159.0.8154.58، تلفن
۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰)، `firefox-test` **۹۰**، `outbox-test` **۱۵**؛ Artifact
`browser-shots`: ۲۰ فایل، 2,548,508 بایت، ID `17337343445`، SHA256
`8d125b3bcb5ef8482411d85773f1e0533cf222729f21741e40f7aa65c649394b`.
گام Stage A (selftest، store-test، http-test، stage-a-gap) در همان job سبز بود.
**قابلیت IRX_ERROR بسته شد** (پیاده‌سازی، صفحات و آزمون‌ها سبز؛ نقص یا آزمون باقی‌مانده ندارد).

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 226 | بند ۱۷۴ — اتاق جلسه با حداقل ۱۰ شرکت‌کننده (G55) | ویژگی از پیش بود (API/PG/HTTP با ۱۱ نفر، دور ۴۶)؛ شاهد گمشده Restart واقعی روی PostgreSQL و مرورگر واقعی بود. اکنون در `stage-b-pg-test.js` جلسهٔ دوم با ۱۰ مدعو beside سازمان‌دهنده (۱۱ ردیف، counts.total=11) ساخته و پس از Restart با ۱۱ نفر (۱۰ attendee و «PG Guest 10») خوانده می‌شود؛ در `browser-test.js` سناریوی `meetingsScenario` در تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰ با حساب مالک از فرم خود صفحه «Browser ten-person room» با ۱۰ خط شرکت‌کننده می‌سازد، کارت را با `✓ 1 / ✗ 0 / 11` می‌بیند، اتاق را با ۱۱ ردیف و «Browser Guest 10» باز می‌کند، layout/accessibility/سوییچ فارسی RTL بدون سرریز/اسکرین‌شات/کنسول پاک را می‌سنجد. | `tools/stage-b-pg-test.js`، `tools/browser-test.js` |
| 227 | CI روی `7ca3463` (این دور) | در لحظهٔ نوشتن این گزارش هنوز هیچ نتیجه‌ای گزارش نشده بود؛ ردیف ۱۷۴ فقط با نتیجهٔ سبز همان job به «کامل» می‌رود. جدول ۳۲۱ در این گزارش: **۲۰۶/۹۹/۱۳/۳**. | `docs/IRX-ROUND-55-REPORT.md` |


---

## ۴۹. دور ۵۶ — بستن بند ۱۷۴ (اتاق جلسهٔ ۱۰نفره) و رفع نقص مالکیت تیکت پشتیبانی

### نتیجهٔ CI دور ۵۵ (commit `7ca3463`)

run `50558112534`، job `156002110535` — **failure** در گام `Stage B browser suite (real Chrome, phone and desktop)`: `meetings/phone|desktop: a meeting room is created with ten participants (eleven people in the room)`. گام PostgreSQL همان job سبز بود: `stage-b-pg` ۱۵۵ بررسی (شامل ساخت «PG ten-person room» با ۱۰ مدعو، `counts.total=11` و خواندن ۱۱ نفر پس از Restart)، `backup-pg` ۱۵، `stage-b-pg-flow` ۶۹، `firefox-test` ۹۰، `outbox-test` ۱۵، `offline-test` ۱۴.

### نقص‌های واقعی صفحهٔ `irx-meetings.html` و رفع آن‌ها

- `loadAll()` پیش از `render()` تابع `wireForms()` را صدا می‌زد و `render()` با جای‌گزینی `#app.innerHTML` فرم‌های تازه می‌ساخت؛ شنونده‌های submit روی گره‌های قدیمی می‌ماندند و ارسال `#mk` یک GET مرورگر می‌شد. اکنون `wireForms()` در پایان `render()` و پس از markup تازه صدا زده می‌شود (**`d153dfd`**). جزئیات خطای اتاق در آزمون مرورگر هم چاپ می‌شود (خط `#errLine` و `location.search`).
- job `156005574700` (run `50559184692`) روی `d153dfd` در `checkLanguageToggle` سرخ شد (`pressed:null`): دکمه‌های زبان صفحه `aria-pressed` نداشتند و صفحه favicon داده نداشت. هر دو رفع شد (**`2aef8d4`**): `aria-pressed="true|false"` مانند صفحه‌های شرکت/تأمین‌کننده/درگاه/فرمان و `<link rel="icon" href="data:," />`.

### CI سبز روی `2aef8d4` (job `156007627515`)

run `50559834898`، job `156007627515` — **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۵**، `backup-pg` **۱۵**، `stage-b-pg-flow` **۶۹**، `browser-test` **۳۲۷** (Chrome/159.0.8154.58، تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰)، `firefox-test` **۹۰**، `outbox-test` **۱۵**؛ Artifact `browser-shots`: ۲۲ فایل، 2,724,427 بایت، ID `17338477137`، SHA256 `67409ff0c2a32a114422646078225f11d70295f68b95e3a48fbb27bdc77c34e1`. گام Stage A در همان job سبز بود.

### نقص مالکیت تیکت پشتیبانی

در بازبینی جداسازی دادهٔ حساب‌ها، مسیر `/api/tickets` شناسهٔ مالک را از `actorName(req)` (نام نمایشی) می‌ساخت و `server/tickets.js` مالکیت را با `record.byId === who.id` می‌سنجد؛ دو حساب هم‌نام می‌توانستند تیکت یکدیگر را بخوانند. بستن (`close`) هم مالکیت را نمی‌سنجید و نقش `sales` می‌توانست تیکت دیگری را ببندد و در پاسخ بخواند. رفع در **`8b9233c`**: `/api/tickets` از `personOf(req)` استفاده می‌کند و شناسهٔ پایدار حساب (با fallback `USR-OWNER` وقتی نشستی پشت سر مدیر نیست، مثل write key یا سرور باز) کلید مالکیت است؛ `tickets.close` برای نقش بدون `records:all` فقط تیکت خودش را می‌پذیرد (۴۰۳ `records:own`).

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 228 | بند ۱۷۴ — اتاق جلسه با حداقل ۱۰ شرکت‌کننده (G55) | **جزئی ← کامل**. شاهد PostgreSQL/Restart: `stage-b-pg-test.js` (`pgMeetTen` با ۱۰ مدعو، ۱۱ نفر، ۱۰ attendee؛ `pgMeetTenStill` پس از Restart با ۱۱ نفر و «PG Guest 10»)؛ شاهد مرورگر: `browser-test.js` `meetingsScenario` در Chrome تلفن و دسکتاپ («Browser ten-person room»، کارت `✓ 1 / ✗ 0 / 11`، اتاق ۱۱ ردیفه با «Browser Guest 10»، layout/accessibility/RTL/کنسول پاک)؛ نقص واقعی صفحه هم در همین اجرا رفع شد. | `tools/stage-b-pg-test.js`، `tools/browser-test.js`، `irx-meetings.html` |
| 229 | رفع نقص‌های `irx-meetings.html` | `wireForms()` به پایان `render()` منتقل شد (پیش‌تر روی گره‌های جای‌گزین‌شده بسته می‌شد و فرم ارسال نمی‌شد)؛ `aria-pressed` روی دکمه‌های زبان؛ favicon داده. | `irx-meetings.html` |
| 230 | مالکیت تیکت پشتیبانی | `/api/tickets` مالک را از شناسهٔ پایدار حساب (`personOf`) می‌گیرد نه نام نمایشی؛ `tickets.close` مالکیت را می‌سنجد (۴۰۳ برای نقش بدون `records:all`). آزمون‌ها: `selftest` (+۱)، `http-test` `collectionLedgerTest` (+۵: `byId` حسابی، دو حساب هم‌نام «Sara Sales»، خواندن/پاسخ/بستن جدا، بستن تیکت خود با دلیل)، `stage-b-pg-test` (+۲: ساخت و جداسازی هم‌نام‌ها روی PostgreSQL و خواندن پس از Restart). | `server/index.js`، `server/tickets.js`، `tools/selftest.js`، `tools/http-test.js`، `tools/stage-b-pg-test.js` |
| 231 | CI روی `8b9233c` (job `156009363506`) | run `50560383485` — **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۷** (از ۱۵۵؛ دو بررسی تازهٔ هم‌نام‌ها)، `backup-pg` ۱۵، `stage-b-pg-flow` ۶۹، `browser-test` ۳۲۷، `firefox-test` ۹۰، `outbox-test` ۱۵؛ Artifact ۲۲ فایل، 2,731,304 بایت، ID `17339141074`، SHA256 `1213f7fa93eef7297ed0a76bb21dd7215e29e1c65bbac97ffe10a02998dc507b`. Stage A در همان job سبز بود. | `docs/IRX-ROUND-56-REPORT.md` |
| 232 | جدول ۳۲۱ | یک ردیف تغییر کرد: **۱۷۴** (جزئی ← کامل) → **۲۰۷/۹۸/۱۳/۳** (جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰، جمع یک‌رقمی ۹۹٫۹). ردیف‌های **۱۶۶** و **۲۴۸** جزئی ماندند و شاهدشان (رفع مالکیت تیکت) تقویت شد. هیچ بند بسته‌شده‌ای باز نشد؛ Acquisition متوقف؛ فایل‌های untracked دست‌نخورده. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |
| 233 | پوشش عامل دوم برای همهٔ نقش‌های تأییدشده | فهرست `SECOND_FACTOR` پنج نقش `owner`، `manager`، `finance`، `compliance`، `trade` است و `sales/supplier/auditor` بی‌عامل دوم‌اند؛ `selftest` این فهرست را تأیید می‌کند. در `http-test` `identityTest` دو نقش باقی‌ماندهٔ `finance` و `compliance` روی مسیرهای واقعی آزموده شدند: دعوت ۲۰۰، پذیرش بی‌کد ۴۲۸ با `step:"mfa"` و `secret`، فعال‌سازی با کد (`active`/`mfa`/`mfaRequired`)، ورود با رمز تنها ۴۰۱ با `mfa:true`، ورود با رمز و کد ۲۰۰ با `role` و `mfa:true`، و `/api/auth/me` با حقوق نقش (`finance`: `cost:verify` بی‌`account:write`؛ `compliance`: `doc:verify` بی‌`records:write`). مسیر کد نادرست روی دعوت مدیر در همان آزمون می‌ماند. | `server/rbac.js`، `tools/selftest.js`، `tools/http-test.js` |
| 234 | اجرای اول و اصلاح آزمون پوشش MFA | job `156011908008` (run `50561189168`) روی `0a54be8` **failure** در `http-test`: دو نقش تازه ۶ فراخوانی `/api/accounts/accept` به آزمونی افزودند که از پیش ۶ داشت و سقف مسیر ۱۰ درخواست پذیرش در ساعت برای هر نشانی است؛ `4c8a82f` آزمون را به دو فراخوانی برای هر نقش رساند (جمع دقیقاً ۱۰). job `156013112838` (run `50561568300`) روی `4c8a82f` **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۷**، `backup-pg` ۱۵، `stage-b-pg-flow` ۶۹، `browser-test` ۳۲۷، `firefox-test` ۹۰، `outbox-test` ۱۵؛ Artifact ۲۲ فایل، 2,731,265 بایت، ID `17339004172`، SHA256 `9bcbddc84efb406ab367c6af48173a44042b9898844c9eb2c0e70493f83d1030`. ردیف‌های **۸۰، ۲۵۳، ۲۵۴** جزئی ماندند (فقط کلید `OWNER_MFA_SECRET` باقی) و شاهدشان تقویت شد؛ جدول ۳۲۱ بی‌تغییر **۲۰۷/۹۸/۱۳/۳**. | `docs/IRX-ROUND-56-REPORT.md` |

---

## ۵۰. دور ۵۷ — رفع خطای job مستندات (رقابت آزمون Firefox) و بررسی و پوشش مالکیت تیکت برای چندمالک و مدیر

### نتیجهٔ job `156014389081` روی commit مستندات `2560e77`

run `50561976705`، job `156014389081` — **failure** در گام `Stage B cross-engine browser suite (real Firefox, phone and desktop)`: `portal-firefox/desktop: the buyer creates a list in the portal in Firefox`، `phone: the owner gate is served, RTL and fits the window` و `firefox test completes (webdriver: javascript error … p is null)`. گام‌های مستندات خطا نداشتند؛ علت واقعی، رقابت در آزمون Firefox بود: آزمون پیش از پاسخ جست‌وجو، ردیفی را که خواندنِ ورودِ خریدار از پیش روی صفحه گذاشته بود می‌گرفت و بعد `#mlName` را پر و ارسال می‌کرد؛ پاسخ دیرِ جست‌وجو فرم را از state بازمی‌ساخت و نام فهرست را پاک می‌کرد. آزمون Chrome از پیش با صافی مسیر اشتباه (پنهان‌کردن ردیف) و سپس جست‌وجوی مسیر صادراتی از این مشکل جلوگیری می‌کرد. `tools/firefox-test.js` اکنون همان کار را می‌کند و بررسی صافی را هم دارد (**`98addc3`**). خطاهای gate تلفن و WebDriver پیامد بازگشت زودهنگام و باقی‌ماندن نشست خریدار بودند.

job `156140103386` (run `50602399234`) روی `98addc3` **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۷**، `backup-pg` **۱۵**، `stage-b-pg-flow` **۶۹**، `browser-test` **۳۲۷**، `firefox-test` **۹۲** (از ۹۰؛ بررسی صافی در دو اندازه)، `outbox-test` **۱۵**؛ Artifact ۲۲ فایل، 2,727,778 بایت، ID `17356133874`، SHA256 `af6cabe70e658f4cf23b350c2cefeb39202431c6c0020b94002f5492c4bfe713`. Stage A در همان job سبز بود.

### بررسی منطق مالکیت تیکت (`personOf` و fallback `USR-OWNER`)

- `personOf(req)` از `auth.session(req)` شناسهٔ `accountId` نشست را می‌گیرد؛ `auth.session` مقدار `uid` را از رکورد نشست می‌خواند، پس هر حساب شناسهٔ `USR-…` خودش را دارد و هیچ حساب مدیر یا نقشی هویت مشترک نمی‌گیرد.
- در `/api/tickets`، `USR-OWNER` فقط وقتی به کار می‌رود که `ticketActor.id` خالی و نقش `owner` باشد (سرور باز یا write key، که کلید خود مالک است)؛ نقش‌های دیگر با شناسهٔ خالی، `""` می‌گیرند نه شناسهٔ مالک.
- `tickets.close` و `tickets.reply` هر دو `owns` را می‌سنجند؛ نقش‌های دارای `records:all` (owner، manager، trade، finance) همه را می‌خوانند/پاسخ می‌دهند/می‌بندند و نقش‌های بدون آن فقط تیکت خودشان را.

### آزمون‌های تازه (`3d12ff2` و اصلاح `92a0ebf`)

- `tools/http-test.js` `identityTest`: مدیر (Sara، نقش `manager` و نه owner) تیکت حساب فروش (Reza) را می‌خواند، پاسخ می‌دهد و می‌بندد؛ `byId` تیکت شناسهٔ حساب Reza است و `USR-OWNER` نیست؛ Reza آن را بسته می‌خواند. هیچ حساب یا دعوت تازه‌ای ساخته نمی‌شود.
- `tools/http-test.js` `collectionLedgerTest`: حساب مالک دوم (`owner.two@example.com` با عامل دوم خودش و شناسهٔ متفاوت از `USR-OWNER`) دعوت ۴۲۸ با `secret`، فعال‌سازی، ورود، ساخت تیکت با `byId` خودش (که حساب فروش آن را نمی‌بیند)، خواندن و پاسخ به تیکت حساب فروش، و بستن تیکت مالک دوم توسط مالک اول با `records:all`؛ تعداد درخواست‌های پذیرش زیر سقف ۱۰ در ساعت مسیر است.
- اجرای اول این آزمون‌ها (`3d12ff2`، job `156142448989`، run `50603158434`) فقط به‌دلیل کمکیِ آزمون (`askC` بدنهٔ JSON را برنمی‌گرداند) سرخ شد و در `92a0ebf` با `JSON.parse(out.text)` رفع شد.

job `156175410378` (run `50613638913`) روی `92a0ebf` **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۷**، `backup-pg` **۱۵**، `stage-b-pg-flow` **۶۹**، `browser-test` **۳۲۷**، `firefox-test` **۹۲**، `outbox-test` ۱۵؛ Artifact ۲۲ فایل، 2,726,459 بایت، ID `17360584282`، SHA256 `c024dfa0cf442ec155936098da07ecb3e5e753ac1fd5c9f46e5c26338f7e2f19`. Stage A در همان job سبز بود.

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 235 | job مستندات `156014389081` | **سرخ در Firefox**: رقابت آزمون پورتال؛ `tools/firefox-test.js` صافی مسیر اشتباه را پیش از جست‌وجوی صادراتی اضافه کرد (**`98addc3`**). job `156140103386` (run `50602399234`) سبز: `firefox-test` **۹۲**، `browser-test` ۳۲۷، `stage-b-pg` ۱۵۷؛ Artifact ۲۲ فایل، 2,727,778 بایت، ID `17356133874`. | `tools/firefox-test.js`، `docs/IRX-ROUND-57-REPORT.md` |
| 236 | بازبینی مالکیت تیکت | `personOf` شناسهٔ پایدار حساب را می‌دهد؛ fallback `USR-OWNER` فقط برای نقش owner بدون نشست (سرور باز/write key) است و هیچ نقش دیگری هویت مشترک نمی‌گیرد؛ `owns` در خواندن/پاسخ/بستن یکسان است. | `server/index.js`، `server/tickets.js`، `server/accounts.js`، `server/auth.js` |
| 237 | آزمون چندمالک و مدیر روی HTTP | `identityTest`: مدیر (`records:all` غیرمالک) تیکت حساب فروش را می‌خواند/پاسخ می‌دهد/می‌بندد (+۱). `collectionLedgerTest`: مالک دوم با شناسه و عامل دوم خودش، ساخت تیکت با `byId` خود، جدایی از حساب فروش، خواندن/پاسخ تیکت دیگران، بستن تیکت مالک دوم توسط مالک اول (+۴). اجرای اول به‌دلیل بدنه‌نداشتن `askC` سرخ شد و `92a0ebf` اصلاح کرد؛ job `156175410378` (run `50613638913`) سبز: `stage-b-pg` ۱۵۷، `browser-test` ۳۲۷، `firefox-test` ۹۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۶۹، `outbox-test` ۱۵، `offline-test` ۱۴؛ Artifact ۲۲ فایل، 2,726,459 بایت، ID `17360584282`، SHA256 `c024dfa0cf442ec155936098da07ecb3e5e753ac1fd5c9f46e5c26338f7e2f19`. | `tools/http-test.js`، `docs/IRX-ROUND-57-REPORT.md` |
| 238 | جدول ۳۲۱ | بی‌تغییر **۲۰۷/۹۸/۱۳/۳** (جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰، جمع یک‌رقمی ۹۹٫۹). ردیف ۱۷۴ کامل ماند؛ رفع مالکیت تیکت، پوشش MFA و صفحهٔ جلسات بسته ماندند؛ ردیف‌های ۸۰/۲۵۳/۲۵۴ (فقط کلید `OWNER_MFA_SECRET`) و ۱۶۶/۲۴۸ جزئی ماندند و شاهدشان (چندمالک/مدیر) تقویت شد. هیچ بند بسته‌شده‌ای باز نشد؛ Acquisition متوقف؛ فایل‌های untracked و `../irx` دست‌نخورده. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

---

## ۵۱. دور ۵۸ — تعهد تحویل خریدار و مالکیت معاملهٔ پروندهٔ خریدار (کامل‌شدن ردیف ۱۵۴)

### نتیجهٔ job `156178691477` روی commit مستندات `2e66b20` (دور ۵۷)

run `50614685075`، job `156178691477` — **success**: `offline-test` ۱۴، `stage-b-pg` **۱۵۷**، `backup-pg` **۱۵**، `stage-b-pg-flow` **۶۹**، `browser-test` **۳۲۷**، `firefox-test` **۹۲**، `outbox-test` ۱۵؛ Artifact ۲۲ فایل، 2,727,916 بایت، ID `17361124335`، SHA256 `9be69f3ca7dce7cdb3c95cae34a5d386fa33f7c6887fb4802a1a03fe3e64c4ff`. Stage A در همان job سبز بود. **مستندات دور ۵۷ بسته شد**؛ جدول ۳۲۱ در آن زمان بی‌تغییر **۲۰۷/۹۸/۱۳/۳**.

### نقص واقعی و پیاده‌سازی دور ۵۸

معامله‌ای که مالک روی پروندهٔ یک حساب خریدار می‌ساخت، `ownerId` را از سازنده (مالک) می‌گرفت، پس حساب خریدار معاملهٔ خودش را در `/api/state` و پورتال نمی‌دید؛ تعهد تحویلِ پیشنهاد انتخاب‌شده و پرونده (اینکوترم، محل تحویل، بندر، کشور مقصد، روز آماده‌سازی و حمل) هم روی معامله نگه داشته و به خریدار نمایش داده نمی‌شد (ردیف ۱۵۴).

- `server/actions.js`: در `deal-create` مالک معامله از `request.ownerId` یا `buyer.ownerId` خوانده می‌شود (نه سازنده)؛ تابع `dealDelivery` تعهد تحویل را از پیشنهاد انتخاب‌شده، پرونده و RFQ می‌سازد و اگر هیچ‌کدام مقداری ندارند `null` می‌ماند (هیچ مقدار ساخته نمی‌شود)؛ `record.ownerId` و `record.delivery` پیش از seal نوشته می‌شوند و خلاصهٔ `incoterm`/`deliveryPlace` در audit می‌آید.
- `server/db.js`: `delivery` در JSON ستون `road` جدول `deals` نوشته و هنگام خواندن بازسازی می‌شود (بدون DDL)؛ `ownerId` از `owner_id`/ایندکس `irx:own:deals:<id>` خوانده می‌شود.
- `irx-portal.html`: پنل «معاملات / Deals» برای حساب خریدار با ستون «تعهد تحویل / Delivery commitment» و برچسب‌های دوزبانه؛ فقط مقدارهای واقعی نمایش داده می‌شود و معاملهٔ بدون تعهد «تعهد تحویلی ثبت نشده» را نشان می‌دهد؛ جدول در `.scroll` و کنترل‌های بدون تغییر.
- آزمون‌ها: `tools/selftest.js` ۹۶۸ بررسی (+۳: مالکیت خریدار و تعهد تحویل، نبود تعهد ساختگی)؛ `tools/http-test.js` `ownerListsTest` (+۲: معاملهٔ حساب A با تعهد تحویل، معاملهٔ مالک روی پروندهٔ A با `ownerId` حساب A و تعهد تحویل، جدایی حساب B)؛ `tools/stage-b-pg-test.js` ۱۵۷ → ۱۶۰ (+۳: معاملهٔ پروندهٔ B با `ownerId` B و تعهد تحویل و جدایی C، ردیف `road` در PostgreSQL، خواندن پس از Restart و ۴۰۱ برای نشست لغوشدهٔ C)؛ `tools/stage-b-pg-flow-test.js` ۶۹ → ۷۰ (+۱: خواندن تعهد تحویل معامله پس از Restart)؛ `tools/browser-test.js` ۳۲۷ → ۳۳۰ (+۳: ساخت معاملهٔ خریدار و خواندن ردیف تعهد تحویل در پورتال در دو اندازه).

### اجرای اول و اصلاح آزمون (`0d9d736`، `2379174`)

job `156196993253` (run `50620553713`) روی `0d9d736` **failure**: `http-test` `scopeTest` انتظار داشت تأمین‌کنندهٔ `SUP-000001` فقط یک پیشنهاد ببیند، ولی پیشنهاد تازهٔ آزمون چندمعامله‌ای همان `SUP-000001` را به کار برده بود (دو پیشنهاد) → به `SUP-000003` تغییر کرد؛ در `stage-b-pg-test` نشست حساب C پیش از Restart عمداً لغو شده است پس `/api/state` آن ۴۰۱ می‌دهد نه ۲۰۰ → انتظار به ۴۰۱ اصلاح شد (جدایی C پیش از لغو، ۲۰۰ و بی‌معامله، آزموده می‌شود). این‌ها برخورد در خود آزمون بودند، نه نقص کاربرد؛ `2379174` اصلاح کرد.

### CI سبز روی `2379174` (job `156199624271`)

run `50621389466`، job `156199624271` — **success**: `offline-test` ۱۴، `stage-b-pg` **۱۶۰** (از ۱۵۷)، `backup-pg` **۱۵**، `stage-b-pg-flow` **۷۰** (از ۶۹)، `browser-test` **۳۳۰** (از ۳۲۷)، `firefox-test` **۹۲**، `outbox-test` ۱۵؛ Artifact ۲۲ فایل، 2,805,390 بایت، ID `17363877105`، SHA256 `a967d94243047c91be318082bdcdbd89efe0542c257aa55c3ca7cacea9154429`. Stage A در همان job سبز بود (`selftest` ۹۶۸، `store-test`، `http-test`، `stage-a-gap` ۱۵).

### بازبینی ردیف‌های ۱۶۶ و ۲۴۸ (چندمالک و مدیر)

آزمون‌های دور ۵۷ (مالک دوم با شناسه و عامل دوم خودش، خواندن/پاسخ/بستن تیکت‌ها، مدیر `records:all` غیرمالک) حفظ شدند و بازبینی کد/آزمون‌ها نقص اجرایی تازه‌ای در چندمالک یا دسترسی مدیر نشان نداد؛ آزمون تکراری ساخته نشد. این دو ردیف برای دیگر فهرست‌ها جزئی می‌مانند.

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 239 | job مستندات `156178691477` (دور ۵۷) | **سبز**: run `50614685075`؛ `stage-b-pg` ۱۵۷، `browser-test` ۳۲۷، `firefox-test` ۹۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۶۹، `outbox-test` ۱۵، `offline-test` ۱۴؛ Artifact ۲۲ فایل، 2,727,916 بایت، ID `17361124335`، SHA256 `9be69f3ca7dce7cdb3c95cae34a5d386fa33f7c6887fb4802a1a03fe3e64c4ff`. مستندات دور ۵۷ بسته شد. | `docs/IRX-ROUND-58-REPORT.md` |
| 240 | ردیف ۱۵۴ — تعهد تحویل خریدار | **جزئی ← کامل**: مالکیت معامله از پروندهٔ خریدار، `deal.delivery` از پیشنهاد انتخاب‌شده/پرونده/RFQ (بدون مقدار ساختگی)، ذخیره در JSON ستون `road`، نمایش در پورتال خریدار؛ `0d9d736`. آزمون‌ها: `selftest` ۹۶۸؛ `http-test` `ownerListsTest` (+۲)؛ `stage-b-pg` ۱۵۷→۱۶۰؛ `stage-b-pg-flow` ۶۹→۷۰؛ `browser-test` ۳۲۷→۳۳۰. | `server/actions.js`، `server/db.js`، `irx-portal.html`، `tools/selftest.js`، `tools/http-test.js`، `tools/stage-b-pg-test.js`، `tools/stage-b-pg-flow-test.js`، `tools/browser-test.js` |
| 241 | اجرای اول و اصلاح آزمون (`156196993253` → `2379174`) | run `50620553713` روی `0d9d736` **failure** در `http-test` `scopeTest` (پیشنهاد تازه `SUP-000001` را به‌کار برد و تأمین‌کننده دو پیشنهاد دید → `SUP-000003`) و `stage-b-pg-test` (نشست C پیش از Restart لغوشده است → انتظار ۴۰۱ به‌جای ۲۰۰). `2379174` اصلاح کرد؛ job `156199624271` (run `50621389466`) **success**: `stage-b-pg` ۱۶۰، `stage-b-pg-flow` ۷۰، `browser-test` ۳۳۰، `firefox-test` ۹۲، `backup-pg` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴؛ Artifact ۲۲ فایل، 2,805,390 بایت، ID `17363877105`، SHA256 `a967d94243047c91be318082bdcdbd89efe0542c257aa55c3ca7cacea9154429`. | `tools/http-test.js`، `tools/stage-b-pg-test.js` |
| 242 | جدول ۳۲۱ | یک ردیف تغییر کرد: **۱۵۴** (جزئی ← کامل) → **۲۰۸/۹۷/۱۳/۳** (جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰، جمع یک‌رقمی ۹۹٫۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با کلید `OWNER_MFA_SECRET` جزئی؛ ۱۶۶/۲۴۸ در بازبینی چندمالک/مدیر نقص تازه‌ای نداشتند؛ هیچ بند بسته‌شده‌ای باز نشد؛ Acquisition متوقف؛ فایل‌های untracked و `../irx` دست‌نخورده. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |

---

## ۵۲. دور ۵۹ — پیگیری پرونده در دفتر تجارت و درگاه، و نمای خریدار بی‌شناسهٔ تأمین‌کننده (ردیف‌های ۱۶۳ و ۱۹۱)

### نتیجهٔ job مستندات دور ۵۸

job `156201660177` روی commit `9034f4d` — **success** (`test`, 1m 47s). مستندات دور ۵۸ بسته شد.

### انتخاب مجموعه و دلیل آن

از ۹۷ بند جزئی و ۱۳ بند انجام‌نشده، مجموعهٔ «پروندهٔ مشتری» انتخاب شد: **۱۶۳** (ثبت وظایف و پیگیری پیشرفت پرونده‌ها) و **۱۹۱** (وضعیت درخواست‌ها/بازدیدها/پیگیری‌ها در حساب مشتری). پرونده قلب گردش کار است، هر دو سمت یک رکورد را می‌بینند، و پذیرش آن با API، نقش‌ها، PostgreSQL/Restart و مرورگر واقعی اثبات‌شدنی است.

نقص واقعیِ پیداشده در همین بازبینی: آرایهٔ `tasks` در رکورد پرونده وجود داشت ولی هیچ کدی آن را نمی‌نوشت و هیچ صفحه‌ای نشانش نمی‌داد (ردیف ۱۶۳)، و `/api/state` برای نقش بدون `records:all` ردیف خام پرونده را می‌داد — یعنی شناسهٔ تأمین‌کننده و پیشنهادها هم در کپی خریدار بود، در تناقض با قاعدهٔ «تأمین‌کننده فقط با حرف» (`server/request.js` `view` که هیچ‌جا صدا زده نمی‌شد).

### پیاده‌سازی

- `server/request.js`: `progress(record)` (گام از ۱۷، درصد، گام بعد، حالت کنار، شمار پیگیری باز/انجام‌شده/کنارگذاشته، آخرین رویداد)؛ `taskAdd` (خط + سررسید، رد پروندهٔ بسته/لغو/ازدست‌رفته، رد خط باز تکراری، سقف‌ها)؛ `taskClose` (یک‌بار؛ `cancelled` با دلیل)؛ `view(record, "buyer")` با `progress`/`tasks`/`path`/`archived` و بی‌`ownerId`/`buyerId`/`supplierId`. توابع خواندن هیچ فیلدی به رکورد اضافه نمی‌کنند (نقص نسخهٔ اول: `tasksOf` روی خواندن، `record.tasks = []` می‌نوشت؛ اصلاح شد).
- `server/actions.js`: `case-task-add`/`case-task-done`/`case-task-cancel` (با `caseId`، پاسخ `task` + `progress`، Audit هم‌تراکنش)؛ `const caseId` در ابتدای `applyAction` تا صفحه‌ها بتوانند پرونده را نام ببرند.
- `server/scope.js`: سه کنش در `CHANGES` روی `requests` و بررسی مالکیت با `caseId` پیش از هر نوشتن.
- `server/index.js`: `/api/state` پرونده‌ها را کپی می‌کند — نمای خریدار برای نقش بدون `records:all`، و همان رکورد + `progress` برای بقیه؛ state خوانده‌شده تغییر نمی‌کند.
- `irx-portal.html`: ستون «پیشرفت» (گام/۱۷، نوار از عدد سرور، گام بعد، برچسب دوزبانهٔ ۱۷ گام و ۴ حالت)، پنل «جای پرونده در مسیر» با پیگیری‌ها، CSS نوار/فهرست، موبایل‌اول.
- `irx-trade.html`: کادر پروندهٔ درخواست باز (گام، نوار، گام بعد، شمار پیگیری باز، جدول پیگیری‌ها)، فرم ثبت خط تازه، دکمه‌های «انجام شد»/«کنار گذاشتن» با دلیل.

### آزمون‌ها

- `tools/selftest.js`: قواعد پیگیری/پیشرفت، نمای خریدار و مالک، و مالکیت پرونده در `scope.checkChange`.
- `tools/http-test.js` `ownerListsTest`: مالک خط می‌گذارد؛ حساب A آن را با `progress` می‌خواند؛ کپی A بی‌شناسهٔ تأمین‌کننده/حساب است؛ مالک همان پرونده را کامل می‌خواند؛ B در هر سه کنش ۴۰۳؛ A خط خودش را می‌افزاید و می‌بندد؛ کنارگذاشتن بی‌دلیل ۴۰۰ و با دلیل ۲۰۰.
- `tools/stage-b-pg-test.js`: افزودن/بستن/کنارگذاشتن پیش از Restart، ۴۰۳ حساب دیگر، و پس از Restart واقعی روی PostgreSQL خواندن پیگیری‌ها با نتیجه/دلیل و `progress`، و وجود خط در payload ردیف `requests`.
- `tools/browser-test.js` `portalScenario`: گام و نوار هر پرونده، دیده‌شدن خط مالک در کپی خریدار، پنل بی‌تودرتو، نام فارسی گام با نوار هم‌عرض — Chrome تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰.

| # | مورد | چه شد | کجا |
|---|---|---|---|
| 243 | job مستندات `156201660177` (دور ۵۸) | **سبز** (`test`, 1m 47s) روی `9034f4d`؛ مستندات دور ۵۸ بسته شد. | `docs/IRX-ROUND-59-REPORT.md` |
| 244 | ردیف ۱۶۳ — ثبت وظایف و پیگیری پیشرفت پرونده‌ها | **جزئی ← کامل**: پیگیری روی خود پرونده (`taskAdd`/`taskClose`/`progress`)، سه کنش با مالکیت پرونده و Audit، کادر پرونده در دفتر تجارت با ثبت/بستن/کنارگذاشتن، و ماندگاری پس از Restart واقعی روی PostgreSQL. | `server/request.js`، `server/actions.js`، `server/scope.js`، `irx-trade.html`، `tools/*` |
| 245 | ردیف ۱۹۱ — وضعیت درخواست‌ها/پیگیری‌ها در حساب مشتری | **جزئی ← کامل**: `/api/state` نمای خریدار پرونده (گام، درصد، گام بعد، پیگیری‌ها) و بی‌شناسهٔ تأمین‌کننده/حساب؛ ستون «پیشرفت» و پنل «جای پرونده در مسیر» در درگاه؛ آزمون HTTP/PG/Browser. | `server/request.js`، `server/index.js`، `irx-portal.html`، `tools/*` |
| 246 | نقص خواندن که می‌نوشت | `tasksOf(record)` در نسخهٔ اول روی خواندن `record.tasks = []` می‌گذاشت؛ چون `progress`/`view` روی رکورد state صدا زده می‌شوند، یک خواندن state را تغییر می‌داد. اکنون خواندن‌ها هیچ فیلدی اضافه نمی‌کنند و فقط کنش‌ها آرایه را می‌سازند. | `server/request.js` |
| 247 | جدول ۳۲۱ | دو ردیف تغییر کرد: **۱۶۳** و **۱۹۱** (جزئی ← کامل) → **۲۱۰/۹۵/۱۳/۳** (جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰، جمع یک‌رقمی ۹۹٫۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با کلید `OWNER_MFA_SECRET`؛ ۱۶۶/۲۴۸ جزئی و بی‌آزمون تکراری؛ هیچ بند بسته‌شده‌ای باز نشد؛ Acquisition متوقف؛ فایل‌های untracked و `../irx` دست‌نخورده. | `docs/IRX-ROUND-43-RECONCILIATION-321.md` |
| 248 | ردیف ۱۷۵ — جلسهٔ حساس با تأیید مالک | **جزئی ← کامل**: `sensitive: true` جلسه را در `awaiting_owner` می‌سازد؛ تا تأیید مالک دعوت/یادآوری/پاسخ/صورت‌جلسه ۴۰۹ می‌گیرد؛ تأیید فقط نقش `owner` (۴۰۳ برای بقیه)، یک‌بار (۴۰۹ بار دوم) با `approval` (نام، زمان، یادداشت)؛ صفحه پرچم، کارت انتظار و دکمهٔ بازکردن مخصوص مالک را دارد؛ آزمون `selftest` ۹۸۳، `http-test` (+۹)، `stage-b-pg` ۱۶۷ (Restart واقعی)، `browser-test` ۳۵۱. | `server/meetings.js`، `irx-meetings.html`، `tools/*` |
| 249 | نقص‌های رابط در جلسهٔ حساس | کادر انتخاب ۱۳ پیکسل بود (زیر هدف لمسی ۲۴ پیکسل) → `#mSensitive{width:24px;height:24px}`؛ دکمهٔ بازکردن داخل بلوک بازشده بود (مالک باید کارت را باز می‌کرد تا دکمه را ببیند) → به کنار دکمهٔ بازکردن کارت منتقل شد؛ نام تأییدکننده در رکورد نام نشست است و بررسی با شناسه می‌سنجید → از `/api/auth/me` خوانده می‌شود. | `irx-meetings.html`، `tools/http-test.js`، `tools/browser-test.js` |
| 250 | CI این مجموعه | اجراهای `156251308155`، `156252997327`، `156254079891` و `156255488321` سرخ (هر بار دلیل واقعی بالا و یکی دو اصلاح در خود آزمون: خواندن `S` از دامنهٔ بسته و انتظار متن شکننده)؛ job `156256553775` (run `50639596659`) روی `06087af` **success**: `stage-b-pg` ۱۶۷، `browser-test` ۳۵۱، `firefox-test` ۹۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۷۰، `selftest` ۹۸۳؛ artifact ۲۶ فایل 3,263,604 بایت، ID `17371990766`، SHA256 `f125c674aaf7b1c69a34eb31cff3943c11328b13673882c5173bef59874dd402`. جدول ۳۲۱: **۲۱۱/۹۴/۱۳/۳**. | `docs/IRX-ROUND-59-REPORT.md` |

### اجراهای سرخ و اصلاح‌ها

- `9c42c93` (job `156244930428`) **failure** در `http-test`، `stage-b-pg` و `browser-test`: پاسخ `/api/action` در کلید `answer` می‌آید و آزمون‌های تازه `body.task` می‌خواندند (taskId خالی و ۴۰۰ «a follow-up is named by its id»)؛ و یک بررسی قدیمی `suppliers`/`offers`/`threads` پرونده را از state حساب محدود می‌خواند که این دور به نمای خریدار محدود شده است. `b95bdeb` اولی را به `body.answer` برد و دومی را به state مالک منتقل کرد و برای حساب، نمای خریدار را آزمود.
- `b95bdeb` (job `156246119726`) **failure** در دو بررسی: مالکیت «offers» درون پرونده (که `offer-create` پر نمی‌کند؛ `request-offer-add` می‌کند) و نبود `why` در کپی پیگیری خریدار. `9f5d052` هر دو را اصلاح کرد: بررسی به فهرست `offers` دستگاه و پرونده تفکیک شد و نمای خریدار `why`/`closedAt` را هم می‌دهد (دلیل کنارگذاشتن، بی‌نام‌بردن کسی).
- `9f5d052` (job `156247126496`، run `50636595278`) **success**: `selftest` **۹۸۲**، `store-test`، `http-test`، `stage-a-gap` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴، `stage-b-pg` **۱۶۵** (از ۱۶۰)، `backup-pg` ۱۵، `stage-b-pg-flow` ۷۰، `browser-test` **۳۳۹** (از ۳۳۰)، `firefox-test` ۹۲؛ artifact `browser-shots` ۲۴ فایل، 3,082,854 بایت، ID `17369739348`، SHA256 `ac7caae570263d063aee67d3be65ec59055a32fffd779d7d73fd5414cf7cc3b1`. Stage A و Stage B (PostgreSQL) در همان job سبز بودند.

## ۵۳. دور ۶۰ — تعهدهای قرارداد و رکورد امضای امضاکننده (ردیف‌های ۱۸۵ و ۱۸۶)

### نتیجهٔ job مستندات دور ۵۹

- **CI:** job `156257883106` روی commit مستندات `4452e61` **سبز** شد. مستندات دور ۵۹ بسته شد.

### انتخاب مجموعه و دلیل آن

از ۹۴ بند جزئی و ۱۳ بند انجام‌نشده، مجموعهٔ «تعهدها و امضای قرارداد» انتخاب شد: بند **۱۸۵** (ثبت توافق‌ها و تعهدات طرفین) و بند **۱۸۶** (امضا/تأیید/وضعیت حقوقی هم‌راستا با قواعد). دلیل: اتاق قرارداد پیش از این فقط متن، نسخهٔ منجمد و پذیرش دو طرف را داشت؛ نه تعهدهای دو طرف ثبت می‌شد و نه کنار پذیرش رکورد امضایی از امضاکننده و digest امضاشده می‌ماند. متن حقوقی و داوری حقوقی آن همچنان تصمیم مالک است (بند ۱۸۷) و کد هیچ متنی نمی‌نویسد.

### پیاده‌سازی

- `server/contracts.js`: `parseObligations` و `obligationsOf` — هر تعهد یک خط `طرف | عنوان | سررسید | یادداشت` یا شیء با همان فیلدهاست؛ طرف `buyer` یا `supplier`، عنوان دست‌کم ۲ نویسه، سررسید اختیاری و اگر باشد تاریخ واقعی `YYYY-MM-DD`، بی‌تکراری بودن طرف+عنوان، سقف ۵۰، شناسهٔ `OBL-1…`، حالت `pending`. تعریف تعهدها در `contentOf` و در `sha256` نسخهٔ منجمد وارد می‌شود، ولی حالت متغیر (`pending/done/waived`) بیرون از digest است. `obligation` فقط روی قرارداد `agreed` کار می‌کند: طرف همان تعهد (حساب پرونده برای خریدار، حساب همان تأمین‌کننده برای تأمین‌کننده، یا نقش با `records:all`) آن را با یادداشت `done` می‌کند؛ `waived` فقط `owner` یا `manager` است و دلیل می‌خواهد؛ تعهد یک‌بار بسته می‌شود (بار دوم ۴۰۹)، حساب دیگر ۴۰۳، قرارداد ناتوافق یا بایگانی‌شده ۴۰۰؛ تاریخ رکورد و Audit هم‌تراکنش (`contract.obligation.done`/`.waived`). `accept` کنار پذیرش هر طرف رکورد `signature` می‌سازد (طرف، امضاکننده، حساب، نقش، زمان، `sha256` نسخهٔ منجمد، روش `authenticated acceptance` و جملهٔ ثبتی) و `view` کنار `obligations` آن را `signatures` می‌دهد؛ `revise` تعهدها را با حالت `pending` به نسخهٔ تازه می‌برد و نسخهٔ سوپرشده حالت و امضای خود را نگه می‌دارد. `scanOf` عنوان و یادداشت تعهدها را هم برای راه دورزدن IRX می‌خواند، ولی نگه‌داشته بیرون از snapshot است.
- `server/store.js`: `contractObligation` و صادرات `guarded`.
- `server/index.js`: کنش `obligation` در فهرست مجاز `/api/contracts` و فراخوانی `store.contractObligation`.
- `irx-command.html`: در فرم ساخت قرارداد، `#ctrObligations`؛ در فرم کنش `#ctrObligId`، `#ctrObligAct` (`done`/`waived`) و `#ctrObligNote` با گزینهٔ `obligation`؛ نمایش فهرست تعهدها با برچسب دوزبانهٔ حالت و خط امضاها در کارت هر قرارداد.

### آزمون‌ها

- **Run (selftest):** ۶ بررسی تازه — تعریف تعهد در digest و بی‌اثر بودن حالت، اعتبارسنجی خط/طرف/تاریخ/تکراری، ساخت و ویرایش پیش‌نویس و رد اقدام پیش از توافق، رکورد امضا با signer/role/sha256/method، جداسازی طرف‌ها و نقش‌ها و یک‌بار بودن و بی‌حرکتی digest، کپی `pending` در نسخهٔ تازه و حفظ حالت/امضای نسخهٔ سوپرشده، و رد اقدام روی قرارداد بایگانی‌شده. CI: `selftest` **۹۸۴**.
- **Run (http-test):** `round43Test` تعهدها را در ساخت قرارداد می‌آورد؛ ۴۰۰ برای `done` بی‌یادداشت، ۴۰۳ برای طرف نادرست، ۲۰۰ برای `done` خریدار و تأمین‌کننده، ۴۰۹ بار دوم، ۲۰۰ برای `waived` مالک، و در خواندن پایانی `signatures` هر دو طرف برابر digest و تعهدهای `done`/`done`/`waived`.
- **Postgres/Restart (`stage-b-pg-test`):** **۱۶۸** بررسی (+۱ و گسترش بررسی‌های موجود) — تعهدها در ساخت و ویرایش، امضاها کنار پذیرش، `done` خریدار و تأمین‌کننده (۴۰۳ حساب دیگر، ۴۰۰ بی‌یادداشت)، خواندن از ردیف `meta` (حالت `done` و `signer` حساب)، کپی `pending` در نسخهٔ دوم، `done` روی نسخهٔ دوم، و پس از Restart واقعی خواندن تعهد `done`/`pending` و `signatures` هر دو نسخه از PostgreSQL؛ Audit شامل `contract.obligation.done`.
- **Postgres/Restart (`stage-b-pg-flow-test`):** **۷۰** بررسی — زنجیرهٔ کامل با تعهدها و امضاها، `contract.obligation.done` و `contract.obligation.waived` در `CHAIN_ACTIONS`، و خواندن پس از Restart؛ اسناد رسمی قبلی حفظ شد.
- **Browser (`browser-test`):** **۳۵۳** بررسی (+۲) — در Chrome/159 تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰ فرم‌های تعهدها (`#ctrObligations`، `#ctrObligId`، `#ctrObligAct`، `#ctrObligNote`) در فرم‌های اتاق قرارداد رندر می‌شوند.
- **CI:** job `156274938184` (run `50645461804`) روی `90dfe69` **سبز**: `selftest` ۹۸۴، `stage-b-pg` **۱۶۸**، `stage-b-pg-flow` ۷۰، `browser-test` **۳۵۳**، `firefox-test` ۹۲، `backup-pg` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,268,461 بایت، ID `17374266206`، SHA256 `40a6d1410f0a492888ad1a906e338edb0e8ba60777970849059d5d3fe51015a4`.

### اجرای سرخ و اصلاح

- `2bc60b1` (job `156273855088`) **failure** در `http-test`: بررسی نادرستی طرف برای تعهد `OBL-1` پس از آن اجرا می‌شد که مالک همان تعهد را `done` کرده بود، پس ۴۰۹ («همین تعهد بسته شده») می‌گرفت که پاسخ درست است؛ `90dfe69` آن بررسی را پیش از انجام تعهد گذاشت و ۴۰۳ گرفت. `selftest` و `store-test` و `stage-a-gap` در همان اجرا سبز بودند.

### جدول ۳۲۱

**۲۱۳ کامل (۶۶٫۴٪)، ۹۲ جزئی (۲۸٫۷٪)، ۱۳ نیست (۴٫۰٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع درصدها ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۸۵** و **۱۸۶**. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET` باز می‌شوند؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد.


## ۵۴. دور ۶۱ — زمان‌بندی تقویم‌محور جلسه و مستندات مجاز جلسه (ردیف‌های ۱۷۶ و ۱۷۸)

### نتیجهٔ job مستندات دور ۶۰

- **CI:** job `156277233593` روی commit مستندات `6a76c68` **سبز** شد. مستندات دور ۶۰ بسته شد.

### انتخاب مجموعه و دلیل آن

از ۹۲ بند جزئی و ۱۳ بند انجام‌نشده، مجموعهٔ «جلسه» انتخاب شد: بند **۱۷۶** (زمان‌بندی هوشمند جلسات) و بند **۱۷۸** (سوابق/مستندات مجاز جلسات). اتاق جلسه از دور ۵۶ تا ۵۹ ده‌نفره، حساس با تأیید مالک و با پیشنهاد ساعت و واژه‌نامه بود، ولی پیشنهاد ساعت تقویم‌محور نبود (جلسه‌های دیگر همان افراد را نمی‌دید و جابه‌جایی جلسه نبود) و جلسه سند مجاز نگه نمی‌داشت.

### پیاده‌سازی

- `server/meetings.js`:
  - `spanOf`/`peopleKeys`/`sharedPeople`/`overlaps`/`calendarBusy` — دو جلسه وقتی تداخل دارند که بازهٔ زمانی‌شان هم‌پوشانی داشته باشد و دست‌کم یک نفر مشترک (حساب با `accountId` یا نام یکسان بدون حساب) داشته باشند؛ جلسه‌های لغوشده در تقویم مشغول نیستند.
  - `propose` بازه‌های مشغول را می‌گیرد و ساعتی را پیشنهاد می‌دهد که برای همهٔ منطقه‌های زمانی در ۰۸:۰۰–۱۹:۰۰ محلی و از تمام بازهٔ جلسه خالی باشد؛ `durationMin` و `busy` را در پاسخ می‌دهد.
  - `suggest` (پشت کنش `propose` در `/api/meetings`): با شناسهٔ جلسه، افراد و منطقه‌های همان جلسه و جلسه‌های فعال دیگرشان را می‌خواند و زمان‌های آزاد را پیشنهاد می‌دهد (جلسهٔ ناموجود ۴۰۴، حساب نامرتبط ۴۰۳)؛ یا با فهرست افراد و منطقه‌ها همان کار را می‌کند.
  - `create` هیچ‌گاه به‌خاطر تداخل رد نمی‌شود: فهرست `conflicts` و سه زمان جایگزین `alternatives` را کنار جلسهٔ تازه برمی‌گرداند.
  - `reschedule`: فقط شرکت؛ به زمان هم‌پوشان با همان افراد با ۴۰۹، `conflict:true`، فهرست تداخل و زمان‌های جایگزین رد می‌شود و در زمان آزاد `startsAt`/`durationMin` را جابه‌جا و Audit `meeting.reschedule` ثبت می‌کند.
  - `doc-add`/`doc-remove`: سند متنی جلسه (`minutes`/`agenda`/`decision`/`attachment`، عنوان ≥۲، متن غیرخالی ≤۴۰۰۰، سقف ۲۰، شناسهٔ `MDOC-n`)؛ فقط نقش‌های نویسندهٔ شرکت (`records:write`) می‌افزایند یا برمی‌دارند؛ `view` سندها را برمی‌گرداند و چون فقط از راه `read`/`list` (که `maySee` را می‌سنجند) دیده می‌شود، شرکت‌کنندهٔ همان حساب و خوانندهٔ شرکت می‌بینند و حساب دیگر ۴۰۳ می‌گیرد؛ جلسهٔ حساس در `awaiting_owner` و جلسهٔ لغوشده سند نمی‌پذیرند؛ Audit `meeting.docAdd`/`meeting.docRemove`.
- `server/store.js`: `meetingPropose` اکنون `meetings.suggest` را صدا می‌زند.
- `irx-meetings.html`: فرم `#mDocForm` (شناسهٔ جلسه، عنوان، نوع، متن)، نمایش جدول سندها و دکمهٔ حذف در کارت باز، ورودی زمان تازهٔ UTC و دکمهٔ جابه‌جایی در کارت باز، و فیلد شناسهٔ جلسه در فرم پیشنهاد زمان؛ برچسب‌های دوزبانه و RTL/LTR.

### آزمون‌ها

- **Run (selftest):** ۳ بررسی همگام تازه — حذف بازهٔ مشغول از پیشنهاد، تداخل/افراد مشترک/انواع سند، و حضور فرم سند/جابه‌جایی/شناسهٔ جلسه در صفحه — به‌همراه بلوک async قواعد تقویم و سند (ساخت با تداخل و جایگزین، پیشنهاد تقویم‌محور و ۴۰۳/۴۰۴، جابه‌جایی با ۴۰۹ و جایگزین، افزودن/حذف سند و ۴۰۳/۴۰۰/۴۰۴، انتظار مالک). Stage A suites در CI سبز (exit 0).
- **Run (http-test):** `ownerListsTest` — ساخت جلسهٔ هم‌پوشان با `conflicts`/`alternatives`، `propose` با شناسهٔ جلسه و `busy >= 1` و زمان‌های خالی از بازهٔ مشغول، `reschedule` هم‌پوشان ۴۰۹ و آزاد ۲۰۰، سند ۲۰۰/۴۰۰/۴۰۳، خواندن سند در جلسه، حذف یک‌بار و ۴۰۴ بار دوم، و سند در جلسهٔ حساس پیش/پس از تأیید مالک.
- **Postgres/Restart (`stage-b-pg-test`):** **۱۷۰** بررسی (+۲) — سند و جابه‌جایی جلسه پیش از Restart، خواندن سند (`MDOC-1`، عنوان، نوع، متن) و `startsAt` تازه پس از Restart واقعی از PostgreSQL، و Audit شامل `meeting.docAdd`/`meeting.reschedule`.
- **Browser (`browser-test`):** **۳۶۱** بررسی — در Chrome/159.0.8154.58 تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰: افزودن سند از فرم خود صفحه و دیدن متن آن در کارت باز، سپس جابه‌جایی جلسه با زمان UTC تازه و دیدن زمان تازه روی کارت؛ layout و دسترسی‌پذیری هم روی جلسهٔ جابه‌جاشده اجرا شد.
- **CI:** job `156284518127` (run `50648523239`) روی `f9637fb` **سبز**: `stage-b-pg` **۱۷۰**، `stage-b-pg-flow` ۷۰، `browser-test` **۳۶۱**، `firefox-test` ۹۲، `backup-pg` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,258,965 بایت، ID `17375107435`، SHA256 `e527586f64028dac9aa842761270548596e94646d28183b23beda702e3283370`.

### اجرای سرخ و اصلاح

- `57fe204` (job `156282861578`) **failure** فقط در `browser-test` دسکتاپ: دو اندازهٔ مرورگر یک سرور حافظه را همراه داشتند، عنوان ثابت «Browser ten-person room» و زمان جابه‌جایی ثابت با دادهٔ اجرای تلفن برخورد می‌کرد و کارت باز شده کارت جلسهٔ تلفن بود. `f9637fb` برای هر اندازه عنوان جلسه، عنوان/متن سند و زمان جابه‌جایی جدا ساخت. `stage-b-pg` (۱۷۰)، `backup-pg`، `stage-b-pg-flow` و Stage A در همان اجرا سبز بودند.

### جدول ۳۲۱

**۲۱۵ کامل (۶۷٫۰٪)، ۹۰ جزئی (۲۸٫۰٪)، ۱۳ نیست (۴٫۰٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی ۹۹٫۹. ردیف‌های تغییرکرده: **۱۷۶** و **۱۷۸**. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET` باز می‌شوند؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد.


## ۵۵. دور ۶۲ — چک‌های صورتحساب (ردیف ۱۳۰)، تطبیق ردیف ۲۰، و دو بررسی دور ۶۱

### نتیجهٔ job مستندات دور ۶۱

- **CI:** job `156286275763` روی commit مستندات `89f24c0` **سبز** شد. مستندات دور ۶۱ بسته شد.

### تطبیق و انتخاب

- تطبیق ۳۲۱ با کد و آزمون‌ها: ردیف **۲۰** (تفکیک نمایش کالای داخلی/صادراتی) از «نیست» به «کامل» رفت — مسیر تجارت در `server/listings.js` (`PATHS`/`path` و صافی `?path=`) و در `irx-portal.html` (`pathPicker`، `lstPath`، برچسب‌های دوزبانه) پیاده است و `http-test` (`round46Test`) و `browser-test` (`portalScenario`) آن را می‌سنجند؛ شاهد ر۴۰ کهنه بود.
- مجموعهٔ تازه: **چک‌های صورتحساب** (ردیف **۱۳۰** — ثبت چک و سررسید در جریان مالی).
- دو بررسی دور ۶۱: هویت افراد در تقویم جلسه اصلاح شد (`samePerson`/`sharedPeople` با `accountId`؛ دو حساب هم‌نام دو شخص‌اند و نام به حساب وصل نمی‌شود)؛ محدودیت سند متنی جلسه بازبینی شد و صریح ثبت است (سند متنی، بدون فایل باینری یا ضبط صوتی/تصویری).

### پیاده‌سازی

- `server/invoices.js`: `CHEQUE_STATUSES`/`MAX_CHEQUES`/`dayOf`/`chequeIdOf`/`pendingChequesOf`؛ `chequeAdd` (فقط `cost:write`؛ فاکتور `draft`/`void` نمی‌پذیرد؛ شماره، بانک، سررسید واقعی، مبلغ؛ بی‌تکراری شماره+بانک؛ رزرو ماندهٔ پرداخت‌نشده؛ سقف ۵۰)، `chequeClear` (فقط `cost:verify`؛ رویداد دفتر وصول لازم؛ یک‌بار؛ پرداخت `method:"cheque"` با `chequeId`؛ Audit)، `chequeBounce` (فقط `cost:verify`؛ دلیل لازم؛ یک‌بار؛ بدون پرداخت)، ابطال با چک معلق ۴۰۰؛ `view` چک‌ها و `pendingCheques` را می‌دهد.
- `server/store.js`: `invoiceChequeAdd`/`invoiceChequeClear`/`invoiceChequeBounce` (guarded).
- `server/index.js`: کنش‌های `cheque-add`/`cheque-clear`/`cheque-bounce` در `/api/invoices`.
- `irx-command.html`: فرم `#chequeForm` (صورتحساب، اقدام add/clear/bounce، شناسهٔ چک، شماره، بانک، سررسید، مبلغ، رویداد وصول، مرجع/دلیل) و نمایش چک‌های هر صورتحساب در جدول، با برچسب دوزبانه.
- `server/meetings.js`: `samePerson`/`sharedPeople`/`calendarBusy` بر پایهٔ `accountId`؛ نام فقط وقتی شناسه است که هیچ‌کدام حساب نداشته باشند.

### آزمون‌ها

- **Run (selftest):** ۹۸۷ بررسی؛ بلوک تازهٔ چک (پیش‌نویس ۴۰۰، تاریخ نامعتبر ۴۰۰، رزرو ۴۰۰۰۰، تکراری ۴۰۹، اضافه بر مانده ۴۰۰، وصول با نقش trade ۴۰۳، برگشت بی‌دلیل ۴۰۰، برگشت با دلیل، وصول با رویداد و پرداخت `method:"cheque"`، وصول دوباره ۴۰۹، ابطال با چک معلق ۴۰۰) و بررسی‌های همگام هویت تقویم.
- **Run (http-test):** ۸۸۱ بررسی؛ در `collectionLedgerTest` چک invalid/200/409/400/403، وصول بی‌رویداد ۴۰۰، وصول ۲۰۰ با `paid` و `partially_paid` و چک `cleared`، وصول دوباره ۴۰۹، برگشت بی‌دلیل ۴۰۰ و با دلیل ۲۰۰.
- **Postgres/Restart (`stage-b-pg-test`):** **۱۷۲** (+۲) — صورتحساب EUR (`DEAL-000007`) با دو چک: ثبت، تکراری ۴۰۹، برگشت بی‌دلیل ۴۰۰ و با دلیل ۲۰۰، وصول ۲۰۰ با پرداخت `method:"cheque"` و `eventId`، وصول دوباره ۴۰۹، ردیف `meta` شامل `chequeNo`/`status:"cleared"`/`reason`، خواندن پس از Restart واقعی روی PostgreSQL و Audit `invoice.chequeAdd`/`invoice.chequeClear`/`invoice.chequeBounce`.
- **Browser (`browser-test`):** ۳۶۱ بررسی — صفحهٔ مالی فرم‌های چک (`#chequeForm`، `#chqInv`، `#chqAct`) را در Chrome تلفن و دسکتاپ نشان می‌دهد. افزودن/وصول چک از دکمهٔ صفحه در مرورگر آزموده نشد؛ جریان از HTTP و PostgreSQL آزموده شد.
- **CI:** job `156307558237` (run `50655871401`) روی `29834d8` **سبز**: `stage-b-pg` **۱۷۲**، `stage-b-pg-flow` ۷۰، `browser-test` ۳۶۱، `firefox-test` ۹۲، `backup-pg` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,261,457 بایت، ID `17378520168`، SHA256 `65984436b2914cbfe89c549eb95ec2215e39324f46fb09597a9c0190ec81f639`. Stage A در job `156295458362` روی همان کد: `selftest` ۹۸۷، `http-test` ۸۸۱، `store-test` و `stage-a-gap` ۱۵ سبز.

### اجرای سرخ و اصلاح

- `41b331a` (job `156295458362`) **failure** فقط در `stage-b-pg-test`: صورتحساب آزمایشی چک به USD خلاصهٔ مالی دوره را عوض می‌کرد (invoiced/outstanding/invoices)؛ `29834d8` آن را به EUR برد تا ردیف USD دست‌نخورده بماند؛ job `156307558237` سبز.

### جدول ۳۲۱

**۲۱۷ کامل (۶۷٫۶٪)، ۸۹ جزئی (۲۷٫۷٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی ۹۹٫۹. ردیف‌های تغییرکرده: **۲۰** (نیست ← کامل، تطبیق) و **۱۳۰** (جزئی ← کامل). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET` باز می‌شوند؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد.


## ۵۶. دور ۶۳ — اتصال قرارداد به معاملهٔ پرونده و حسابداری آن (ردیف ۱۸۸) و نقشهٔ جامع بسته‌شدن

### نتیجهٔ job مستندات دور ۶۲

- **CI:** job `156314453996` روی commit مستندات `793cd91` **سبز** شد. مستندات دور ۶۲ بسته شد.

### نقشهٔ جامع ۱۰۱ ردیف

- `docs/IRX-REMAINING-CLOSURE-MAP.md` ساخته شد: ماتریس ۱۰۱ ردیف باقی‌مانده در چهار دسته (۶۸ مستقل، ۱۶ وابسته، ۶ دسترسی/فنی، ۹ مالک) و شش دستهٔ اجرایی S1–S6 با شکاف، اقدام، معیار پذیرش/آزمون و اولویت؛ پس از تکمیل ردیف ۱۸۸ اکنون ۶۸ مستقل و ۱۶ وابسته باقی است.

### پیاده‌سازی (ردیف ۱۸۸)

- `server/contracts.js`: `dealId` در ساخت و ویرایش؛ فقط معاملهٔ همان پرونده (ناموجود ۴۰۴، پروندهٔ دیگر ۴۰۰)؛ `dealId` در `contentOf`/digest و انتقال در `revise`.
- `server/store.js`: `contractAccounting` (وصول دفتر، شمار فاکتور، صورتحساب‌شده و پرداخت‌شده) فقط برای نقش دارای `cost:read`؛ `withContractAccounting` خلاصه را در `result.contract.accounting` می‌گذارد؛ دادن `doc.deals` به `contractCreate`/`contractEdit`.
- `irx-command.html`: فیلد معامله در ساخت/ویرایش و نمایش معامله و خلاصهٔ حسابداری در کارت، برچسب دوزبانه.

### آزمون‌ها و CI

- **Run (selftest):** ۹۸۷ بررسی — قواعد پیوند معامله (ناموجود ۴۰۴، پروندهٔ دیگر ۴۰۰، `dealId` و منجمدشدن آن، تداخل با ویرایش نهایی ۴۰۰).
- **Run (http-test):** ۸۸۱ بررسی — در `round43Test` معاملهٔ ناموجود ۴۰۴، `dealId` و خلاصهٔ حسابداری کنار قرارداد.
- **Postgres/Restart (`stage-b-pg-flow-test`):** ۷۰ بررسی — خواندن `dealId` و حسابداری معامله پس از Restart واقعی روی PostgreSQL.
- **CI:** job `156369847515` (run `50675768293`) روی `f366fd2` **سبز**: `stage-b-pg` ۱۷۲، `stage-b-pg-flow` ۷۰، `browser-test` ۳۶۱، `firefox-test` ۹۲، `backup-pg` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل، 3,260,301 بایت، ID `17386102832`، SHA256 `7ec294d6aecefb28e6822bfcf6df9a88931a2b0352c026df55bbc30d087cd9a1`.

### اجرای سرخ و اصلاح

- `9636a39` (job `156330191689`) **failure** در `http-test` و `stage-b-pg-flow-test`: خلاصهٔ حسابداری روی خود پاسخ نوشته می‌شد نه کنار قرارداد (`result.accounting` به‌جای `result.contract.accounting`)؛ `f366fd2` آن را اصلاح کرد؛ job `156369847515` سبز. Stage A در همان اجرا (`selftest` ۹۸۷، `store-test`، `stage-a-gap` ۱۵) سبز بود؛ `stage-b-pg` ۱۷۲ و `backup-pg` ۱۵ نیز سبز بودند.

### جدول ۳۲۱

**۲۱۸ کامل (۶۷٫۹٪)، ۸۸ جزئی (۲۷٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی ۹۹٫۹. ردیف‌های تغییرکرده: **۱۸۸**. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۵۷. دور ۶۴ — تطبیق نقشه با جدول ۳۲۱، اصلاح گیت مرورگر و ردیف ۱۸۸، و شروع S1 (سیاست هوش مصنوعی مالک)

### تطبیق نقشه (Code)

- `docs/IRX-REMAINING-CLOSURE-MAP.md`: خطای محاسبهٔ نقشه اصلاح شد — پس از کامل‌شدن ردیف ۱۸۸ در دور ۶۳، **۱۰۰ ردیف باقی‌مانده** = ۶۹ مستقل (S1–S6) + ۱۶ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته (پیش‌تر ۶۸ نوشته شده بود). اختلاف ۱۰۳ ردیف غیرکامل جدول با ۱۰۰ ردیف نقشه دقیقاً **۳ ردیف «مالک»** جدول است: ۱ (نام/جایگاه تجاری اصلی)، ۹ (فعلاً نیاز به ثبت شرکت جدید نیست) و ۱۰۸ (مجموع پاداش ۳۰٪، PDF §۲۳) که در بخش ۵٫۱ نقشه ثبت شدند؛ نه «دو ردیف». پوشش ۳۲۱ = ۲۱۸ کامل + ۱۰۰ باقی‌مانده + ۳ مالک. با کامل‌شدن ۷۰/۷۱/۲۳۳ در همین دور، نقشه به **۹۷ ردیف باقی‌مانده** (۶۶+۱۶+۶+۹) و **۲۲۱ کامل** به‌روز شد.

### ردیف ۱۸۸ — سناریوی مرورگر تأمین‌کننده (Code/Browser)

- `tools/browser-test.js`: `page.goto` پس از `Page.navigate` فقط `readyState` را می‌خواند و روی `about:blank` پیش از بارگذاری سند تازه برمی‌گشت؛ اکنون منتظر `Page.loadEventFired` همان ناوبری و برابری `location.href` با نشانی خواسته‌شده می‌ماند (commit `af78631`).
- پس از آن معلوم شد گیت سرور (`server/index.js`، `page:owner`) صفحهٔ فرمان را به نقش `supplier` با **۴۰۳** متن می‌بندد (`docs/IRX-SECURITY-OWNERSHIP-AUDIT.md`). `irx-supplier.html` (commit `a88b6c8`) بخش «قراردادهای من» را از `/api/contracts` می‌خواند: سرور ردیف‌های همان تأمین‌کننده را می‌دهد (`contracts.js` `sees()`) و خلاصهٔ حسابداری را فقط برای `cost:read` می‌فرستد؛ صفحه خلاصه را فقط وقتی پاسخ داده باشد نشان می‌دهد.
- `tools/browser-test.js` (commit `c04a36e`): سناریوی `contract-deal` تأمین‌کننده را در صفحهٔ `irx-supplier.html` با فرم ورود واقعی همان صفحه وارد می‌کند، کارت قرارداد با `dealId` را می‌بیند و نبود خلاصهٔ حسابداری را می‌سنجد؛ `page.fillAndSubmit` فرم‌های قرارداد را در یک ارزیابی پر و ثبت می‌کند و جزئیات خطا `[finalized, revised, status]` و نشانی خطاهای کنسول را نشان می‌دهد.

### تکمیل S1 — سیاست هوش مصنوعی مالک (ردیف‌های ۷۰/۷۱/۲۳۳) (Code/Run/CI/Postgres/Restart/Browser)

- `server/policy.js` (جدید): رکورد `irx:policy:ai` در `meta`، حالت‌های `allowed`/`limited`/`prohibited`، مرحله‌های `case`، `offer`، `deal`، `contract`، `invoice`، `meeting`، `discovery`، `support`، `admin`؛ خواندن با `state:read`، نوشتن فقط `owner` (۴۰۳ با `permission: "policy:owner"`)، `limited` بدون مرحله ۴۰۰، Audit `policy.ai.set`، پیش‌فرض مجاز.
- `server/store.js`: `policy.attach`، `aiPolicyRead`، `aiPolicySet` (`guarded`)، `aiPolicyCheck`. `server/index.js`: `/api/policy` GET/POST و گیت سیاست در `/api/assistant` (۴۰۳ با `policy`). `server/rbac.js`: دو مسیر `/api/policy` با `state:read`.
- `irx-command.html` (`4de60c6`): پنل «سیاست هوش مصنوعی» در اتاق امنیت — خواندن از `/api/policy`، نمایش سیاست کنونی، فرم مالک (حالت، مرحله‌ها، یادداشت) و پیام فقط‌مالک برای نقش‌های دیگر؛ برچسب‌های فارسی/انگلیسی.
- آزمون‌ها (`99c4aa4`، `faf9ef5`، `ee8e7cf`): `http-test` (نوشتن غیرمالک و بی‌نشست ۴۰۳/۴۰۱، خواندن حساب فروش ۲۰۰، ۴۰۰ حالت/مرحله، ۴۰۳/۲۰۰ دستیار)؛ `stage-b-pg-flow-test` **۷۳** بررسی (نوشتن سیاست در `meta` پیش از Restart، خواندن پس از Restart واقعی و ۴۰۳ ماندن دستیار، خط Audit `policy.ai.set`)؛ `browser-test` **۳۸۷** بررسی (ذخیرهٔ سیاست از فرم صفحه، نمایش از سرور، ۴۰۳ دستیار بیرون از مرحله، بازگرداندن به مجاز، پنل فارسی بدون سرریز).
- **وضعیت ردیف‌ها:** ۷۰، ۷۱ و ۲۳۳ **کامل** شدند.

### آزمون‌ها و CI

- **Browser:** `browser-test` **۳۸۷** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)؛ سناریوی `contract-deal` با صفحهٔ `irx-supplier.html` سبز شد و ردیف ۱۸۸ کامل ماند؛ پنل سیاست در `rooms` تلفن/دسکتاپ و فارسی سبز شد.
- **CI نهایی:** job `156413447371` (run `50689571502`) روی `ee8e7cf` **سبز** (1m 58s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۷۳، `browser-test` ۳۸۷، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل، 3,460,571 بایت، ID `17391826770`، SHA256 `9c2c1c1779428752b4dac7b64f0154c469235da6d6fe80b770357dc34302dbc1`. Stage A در همین job سبز شد (شمارش‌های selftest/http-test در برش لاگ دیده نشد؛ selftest بدون تغییر ۹۸۷، http-test پیش از افزودن بررسی‌های سیاست ۸۸۱ بود).
- **اجراهای سرخ:** `af78631` (job `156399453253`) در `browser-test` سرخ شد (۴۰۳ گیت `page:owner` برای تأمین‌کننده و یک بررسی نهایی‌سازی/خطای کنسول در دسکتاپ)؛ `99c4aa4` (job `156410852138`) در `browser-test` سرخ شد (لاگ ۴۰۳ دستیار در `cleanErrors` و پر شدن سهمیهٔ ۱۰تایی نشانی با دو فراخوانی دستیار در هر اندازه و ۴۲۹ در پذیرش تأمین‌کنندهٔ دسکتاپ)؛ `faf9ef5` (job `156412485197`) سبز شد (`browser-test` ۳۸۵)؛ `ee8e7cf` (job `156413447371`) سبز نهایی شد (`browser-test` ۳۸۷).

### جدول ۳۲۱

**۲۲۱ کامل (۶۸٫۸٪)، ۸۵ جزئی (۲۶٫۵٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱. ردیف‌های تغییرکرده در این دور: **۷۰، ۷۱، ۲۳۳** (جزئی ← کامل)؛ ردیف ۱۸۸ در دور ۶۳ کامل شد و باز نشد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`.



## ۵۸. دور ۶۵ — کنترل دسترسی نقش و مرحله (ردیف ۱۸۳)

### انتخاب مجموعه و دلیل آن

ردیف **۱۸۳** (کنترل دسترسی نقش و مرحله، شکاف: «نقش‌محور هست؛ مرحله‌محور نیست») نخستین ردیف S1 در نقشهٔ باقی‌مانده‌ها پس از دور ۶۴ است. نیمهٔ اول (نقش ← مسیر) در `server/rbac.js` بود؛ نیمهٔ دوم (مرحلهٔ رکورد ← کنش ← نقش) جایی نبود: پرداخت فاکتور پیش‌نویس، ابطال فاکتور پرداخت‌شده، پذیرش قرارداد پیش‌نویس یا بایگانی قرارداد ناتوافق همه به ماژول می‌رسیدند و تنها آنجا رد می‌شدند، و هیچ ردی از رد در Audit با نام مرحله نبود.

### پیاده‌سازی (Code)

- `server/stage.js` (جدید): یک جدول از پنج خانواده و کنش‌ها به مرحله‌ها و نقش‌های مجاز — `invoice` (issue: `draft` با `cost:write`؛ pay/cheque-add: `issued`/`partially_paid` با `cost:write`؛ cheque-clear/cheque-bounce با `cost:verify`؛ void: `draft`/`issued`/`partially_paid` فقط `owner` با `cost:final` و واگذاری `void` به ماژول)، `contract` (edit/finalize: `draft` با نویسنده؛ accept: `final` با طرف همان پرونده یا `records:all`؛ obligation: `agreed`؛ archive: `agreed` با `owner`/`manager`/`records:all` و `contract:archive`؛ review: `held` با `owner`/`manager`/`compliance`)، `document` (verify: `pending`/`verified`/`rejected` با `doc:verify`)، `ticket` (reply/close با تیکت‌بازکن/بستن‌کننده و `closed` واگذار به ماژول)، `shipment` (event تا پیش از `delivered`/`cancelled`).
- `stage.check(family, action, input)`: رکورد را با `who` می‌خواند (رکورد ناموجود → رها به ماژول ۴۰۴)؛ مرحلهٔ نامناسب → **۴۰۰** با `stage`، `stageRefused:true` و نام مرحله‌های مجاز؛ نقش بی‌مجوز در آن مرحله → **۴۰۳** با `permission`، `stage` و متن «at stage … this role may not …»؛ مرحله‌ای که ماژول خودش تداخل را می‌داند (پذیرش/بایگانی/بستن/ابطال دوم) → رها به ماژول (۴۰۹).
- `server/store.js`: `const stage = require("./stage.js")`؛ `stageGate(family, action, fn)` پس از `stage.check` رد را در Audit با `access.denied`، `source:"stage"`، `recordTable`، `recordId` و یادداشت `کنش خانواده در مرحلهٔ …: خطا` می‌نویسد؛ پوشش‌ها: `contractEdit/Finalize/Revise/Accept/Obligation/Archive/Review`، `documentVerify`، `logisticEvent`، `ticketReply/ticketClose`، `invoiceIssue/invoicePay/invoiceChequeAdd/invoiceChequeClear/invoiceChequeBounce/invoiceVoid`.

### آزمون‌ها (Test)

- `tools/store-test.js` (بلوک دور ۶۵): `stageFinance` (نقش `finance`) و `stageComp` (نقش `compliance`)؛ پرداخت فاکتور پیش‌نویس → ۴۰۰ با `stage:"draft"` و `stageRefused:true`؛ صدور ۲۰۰؛ ابطال توسط `finance` → ۴۰۳ با `permission:"cost:final"`؛ پرداخت ۲۰۰؛ سابقهٔ Audit با `action:"access.denied"`، `source:"stage"`، جدول `invoice` و یادداشت `pay invoice in stage draft`؛ پذیرش قرارداد پیش‌نویس ۴۰۰ با `stage:"draft"`؛ ویرایش `compliance` ۴۰۳ با `doc:write`؛ تیکت: پاسخ پس از بستن ۴۰۰ با `stage:"closed"`؛ بستن دوباره تداخل خود ماژول (۴۰۹).
- `tools/http-test.js`: حساب `trade` (نقش `trade`، عامل دوم؛ ورود با نشانی `203.0.113.61` تا سهمیهٔ ۱۰تایی مشترک پذیرش/دستیار را نبرد)؛ پرداخت پیش‌نویس ۴۰۰ با `stage:"draft"`؛ ابطال توسط `trade` ۴۰۳ با `permission:"cost:final"`؛ خواندن Audit با `source:"stage"` و `pay invoice in stage draft`.
- `tools/stage-b-pg-flow-test.js`: `ctrStageRefused` — ویرایش قرارداد بایگانی‌شده ۴۰۰ با `stage:"archived"` پیش از Restart؛ `stageTrailAfter` — خط Audit `revise contract in stage archived` با `source:"stage"` پس از Restart واقعی روی PostgreSQL؛ **۷۵** بررسی (از ۷۳).

### اجرای سرخ و اصلاح (Build/CI)

- `35d5d85` (job `156429130110`) **failure** در Stage A: `store-test` — صورتحساب مرحله‌ای ۹۰۰ دلاری همان روز در خلاصهٔ USD شمرده می‌شد (`۷۹۰۰ !== ۷۰۰۰`)؛ `http-test` — حساب `trade` دو فراخوانی پذیرش به سهمیهٔ ۱۰تایی مشترک `/api/accounts/accept` و `/api/assistant` افزود و پذیرش پنجم ۴۲۹ شد، پس حساب فعال نشد و ورود ۴۰۳ و ابطال ۴۰۱ گرفت. در همان اجرا `selftest` ۹۸۹، `stage-a-gap` ۱۵ و `outbox-test` ۱۵ گذشتند و تنها گام Stage A شکست‌خورده اعلام شد (شمارش `stage-b-pg`/`stage-b-pg-flow` در برش لاگ دیده نشد).
- `27f4248` — `store-test`: صورتحساب مرحله‌ای به یورو رفت (خلاصهٔ USD همان ۷۰۰۰ ماند)؛ `http-test`: ورود حساب `trade` از نشانی `203.0.113.61` انجام شد (سهمیهٔ نشانی پیشین دست‌نخورده). Stage A در همین اجرا سبز شد.

### CI نهایی

job `156432298987` (run `50695526504`) روی `27f4248` **success** (1m 51s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۷۵** (از ۷۳)، `browser-test` ۳۸۷، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴، artifact ۲۶ فایل، 3,453,799 بایت، ID `17394685160`، SHA256 `4383228455e26eb9dc28914934c43519a8e6e1d847a42bb906ec1f0054b259cc`. Stage A هر چهار مجموعه با exit code ۰ گذشت.

### جدول ۳۲۱

**۲۲۲ کامل (۶۹٫۲٪)، ۸۴ جزئی (۲۶٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی ۱۰۰٫۰. ردیف تغییرکرده: **۱۸۳** (جزئی ← کامل). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد. نقشهٔ باقی‌مانده‌ها: **۹۶ ردیف** (۶۵+۱۶+۶+۹).



## ۵۹. دور ۶۶ — جداسازی دادهٔ حساب‌ها در همهٔ فهرست‌ها (ردیف‌های ۱۶۶ و ۲۴۸)

### انتخاب مجموعه و دلیل آن

ردیف‌های **۱۶۶** (جداسازی دادهٔ حساب‌ها در همهٔ فهرست‌ها) و **۲۴۸** (دسترسی دادهٔ حساب‌ها در همهٔ فهرست‌ها جدا) دومین مجموعهٔ S1 پس از دور ۶۵ هستند. بازبینی همهٔ خواندن‌ها و نوشتن‌های scoped (مخاطبین، نمایندگان، خدمات، طرفین، لجستیک، فهرست‌ها، جلسات، قراردادها، فاکتورها) این شکاف‌های واقعی را یافت:
- `/api/parties` هویت را از نام نمایشی می‌ساخت (`actorName`) نه شناسهٔ پایدار حساب، و `parties.list` هیچ محدوده‌ای نداشت: هر حساب `sales` همهٔ شرکت‌ها را با `accounts` (شناسهٔ حساب‌های دیگر)، `requests`، `deals` و `history` می‌خواند؛ `move`/`product`/`link` هم بدون مالکیت هر شرکتی را تغییر می‌داد (حساب دیگر می‌توانست شرکت را به معاملهٔ خود وصل کند).
- `/api/logistics` نقش `sales` (دارای `service:write` و `records:own`) همهٔ محموله‌ها را می‌خواند و روی هر محموله‌ای رویداد می‌نوشت و برای هر معامله‌ای محموله می‌ساخت.
- `meetings.act` هر نقش دارای `records:write` (از جمله `sales`) را روی همهٔ جلسه‌ها — حتی جلسه‌ای که عضو آن نبود — مجاز می‌دانست؛ `meetings.create` هم پرونده/معاملهٔ هر حساب دیگری را می‌پذیرفت.
- `dedupeList` شرکت‌ها و همهٔ خریداران/تأمین‌کنندگان/مخاطبین سند را بی‌فیلتر به هر نقش دارای `party:read` (از جمله `sales`) می‌داد.
- `/api/logistics` و `/api/rep-payments` نیز هویت را از نام نمایشی می‌گرفتند.

### پیاده‌سازی (Code)

- `server/parties.js`: `everything` (با خوانندهٔ `system` موتور تطبیق)، `deniedOwn`، `ownedIds`/`ownLinked`/`ownRequestsFor`، `sees(record, who, doc)`؛ `view(record, who, doc)` برای حساب بدون `records:all` فقط حساب خودش، پرونده‌ها و معامله‌های خودش و تاریخ خودش را می‌دهد (`contact` همچنان `null`)؛ `list(who, doc)` فقط شرکت‌های خودش؛ `create` حساب سازنده را به `accounts` می‌افزاید؛ `move`/`product`/`link` مالکیت را می‌سنجند و در `link` فقط حساب/پرونده/معاملهٔ خود را می‌پذیرند (۴۰۳ برای دیگری).
- `server/store.js`: `partyList`/`partyMove`/`partyProduct`/`partyLink` ردیف‌های سند (`requests`/`deals`) را می‌دهند؛ `requestOpen` و `partyPromote` (پیوند پرونده) هم ردیف‌های سند را می‌دهند؛ `logisticCreate`/`logisticEvent` `deals` را می‌دهند؛ `meetingCreate` `cases`/`deals` را می‌دهد؛ `dedupeList` برای نقش بدون `records:all` فقط از شرکت‌های خود و `scope.visible` سه فهرست خریدار/تأمین‌کننده/مخاطب گروه می‌سازد.
- `server/logistics.js`: `ownDeals` و `everything`؛ `list` نقش `sales` را با `ownerId` معامله محدود می‌کند (تأمین‌کننده همان `supplierId`)؛ `create` فقط معاملهٔ خود؛ `event` فقط محمولهٔ معاملهٔ خود.
- `server/meetings.js`: `create` برای نقش بدون `records:all` پرونده/معاملهٔ نام‌برده را با `ownerId` می‌سنجد؛ `act` با `company`/`staff`/`own` فقط جلسه‌ای را می‌پذیرد که حسابش در `participants` آن است (لغو/دعوت/یادآوری/جابه‌جایی/صورت‌جلسه/سند) و عضو غیرشرکت همان پاسخ/ورود/خروج را نگه می‌دارد.
- `server/index.js`: `personOf` `partyId` نشست را می‌دهد؛ `/api/parties`، `/api/logistics` و `/api/rep-payments` هویت پایدار نشست را می‌گیرند. `server/scope.js`: `partyId` به `person` افزوده شد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۹۸۹: پیوند حساب به شرکت پیش از خواندن نمای بی‌تماس (طبق قاعدهٔ تازه).
- `tools/http-test.js` (بلوک دور ۶۶ در `ownerListsTest`): دو حساب هم‌نام (`Same Name Sales`) با شناسهٔ جدا؛ هر حساب فقط شرکت خود را در `/api/parties` می‌خواند و حساب دیگر هیچ؛ تغییر وضعیت/محصول/پیوند توسط حساب دیگر ۴۰۳؛ پیوند به معامله یا حساب دیگری ۴۰۳؛ نما فقط پرونده/معامله/حساب خودش را دارد؛ `dedupe` حساب بی‌ردیف گروهی ندارد؛ محموله/رویداد فقط برای معاملهٔ خود (۴۰۳ برای دیگری)؛ جلسه فقط برای عضو خود (ساخت با معاملهٔ دیگری ۴۰۳، خواندن/لغو توسط حساب دیگر ۴۰۳، لغو توسط خودش ۲۰۰)؛ سرویس فقط برای حساب دارای `repId` خود (دیگری ۴۰۳، فهرست دیگری خالی)؛ `/api/invoices` برای حساب scoped ۴۰۳ `cost:read`.
- `tools/stage-b-pg-flow-test.js` **۸۸** بررسی (از ۷۵، ۱۳ بررسی تازه): قرارداد برای تأمین‌کننده‌اش ۲۰۰ و برای حساب دیگر ۴۰۳ و بیرون از فهرستش؛ دو حساب هم‌نام روی PostgreSQL؛ شرکت/پرونده/معامله/محموله/جلسه ثبت و رد حساب دیگر بر آن‌ها ۴۰۳؛ سپس **Restart واقعی دوم** (`stopServer(server2)` و `startServer(port2, URL_)`): ورود دوبارهٔ هر سه حساب، خواندن شرکت با پیوندها و بی‌تماس برای حساب خودش و صفر برای حساب دیگر، ۴۰۳ برای تغییر حساب دیگر و ۲۰۰ برای خودش، محموله ۱/۰ و رویداد خود/۴۰۳ دیگری، جلسه خواندنی/تغییری فقط برای حساب خودش، `dedupe` حساب بی‌ردیف خالی، و سه ردیف `meta` (`irx:party:`، `irx:meet:`، `irx:ship:`).

### CI

- `40c36ed` (job `156446415715`) **failure** در Stage A: `http-test` — موتور تطبیق شرکت‌ها را با `parties.list({ role: "system" })` می‌خواند و فیلتر مالکیت تازه آن را تهی می‌کرد (`the matching engine ranks the verified supplier…` و `…finds the party by the delivery capability…`). `selftest` ۹۸۹، `store-test`، `stage-a-gap` ۱۵ و `outbox-test` ۱۵ در همان اجرا گذشتند.
- `239936a`: `everything` نقش `system` را خوانندهٔ همهٔ شرکت‌ها (بی‌تماس) دانست.
- job `156448043100` (run `50700514307`) روی `239936a` **success** (1m 56s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۸۸**، `browser-test` ۳۸۷، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل، 3,461,324 بایت، ID `17395893122`، SHA256 `996391c52e85ba7235b3a7bef9f7e72a65c675a82c236b59aaeb5a236a9d2fc6`. Stage A هر چهار مجموعه با exit code ۰ گذشت.

### جدول ۳۲۱

**۲۲۴ کامل (۶۹٫۸٪)، ۸۳ جزئی (۲۵٫۹٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۶۶ و ۲۴۸** (جزئی ← کامل). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد. نقشهٔ باقی‌مانده‌ها: **۹۴ ردیف** (۶۳+۱۶+۶+۹).


## ۶۰. دور ۶۷ — اسکن واحد دورزدن و صف شواهد نگه‌داشته (ردیف‌های ۴۰، ۴۱، ۴۴ و ۴۵)

### انتخاب مجموعه و دلیل آن

ردیف‌های **۴۰** (شناسایی تلاش دورزدن در معماری امنیت)، **۴۱** (شواهد دورزدن ثبت و قابل بررسی)، **۴۴** (فیلترها در پیام‌ها و فایل‌ها) و **۴۵** (بررسی اطلاعات پنهان تصویر/فراداده) چهار ردیف پایانی S1 پس از دور ۶۶ هستند. تا این دور، هر ماژول نشان‌های خودش را جداگانه می‌دید (`showcase.signs` در پیام، مذاکره، قرارداد و افشا؛ سند هیچ اسکنی نداشت)، فهرست شواهد نگه‌داشته و صافی و گزارش آن نبود، نوع‌های تصویر پذیرفته‌شده در API اعلام نمی‌شد و بدنهٔ فایل/تصویر و نام فایل اسکن نمی‌شدند.

### پیاده‌سازی (Code)

- `server/bypass.js` (جدید): یک اسکن — `SIGNS` (`email`، `phone`، `link`، `handle`، `qr`، `logo`، `price`)، `HOLD` (شش نشان اول؛ `price` فقط ثبت می‌شود)، `SOURCES` (`text`، `fileName`، `metadata`، `body`)؛ `signs(value)`، `strings(buffer)` (رشته‌های قابل‌چاپ چهار حرفی یا بیشتر) و `scan(parts)` با پاسخ `{held, flags, sources}`.
- `server/showcase.js`: `signs(text)` همان `bypass.signs` را برمی‌گرداند (جدول نشان‌ها یکی شد).
- `server/evidence.js` (جدید): `KINDS` پنج خانواده، `FLAGS`، `KEEP`؛ `item`، `collect(parts)` (فقط رکوردهای `held:true`)، `filter(items, {kind, flag})` و `summary(items)` (شمارش بر اساس نوع و نشان).
- `server/actions.js`: `message-create` با اسکن واحد و ثبت `sources` در رکورد پیام؛ `message-review` با `held:read`، رد نیازمند دلیل، ثبت `reviewReason` و خط Audit `message.release`/`message.reject`.
- `server/negotiations.js`: `post` با `bypass.scan` و ثبت `sources`؛ `review` با `held:read` (پیام و خط Audit `negotiation.release`/`negotiation.reject`).
- `server/contracts.js`: `scanOf` با `bypass.scan`؛ `create`/`edit`/`revise` با `sources`؛ `review` با `held:read`.
- `server/documents.js`: `IMAGES` و `NOT_ACCEPTED` (`image/tiff`، `image/heic`، `image/heif`)؛ `types()` در `documents.list` زیر `supported`؛ `stripMetadata(buffer, mime, sink)` که بخش‌های برداشته‌شده را برای اسکن می‌دهد (و ذخیره نمی‌شود)؛ `create` با اسکن عنوان، نام فایل، فراداده و بدنه (کلمات بدنه پس از حذف کلمات فراداده) و ثبت `held`/`flags`/`sources`؛ `review` با `held:read` و خط Audit `document.release`/`document.reject`؛ `every` صادر شد.
- `server/disclosure.js`: `scanOf` با `bypass.scan` و ثبت `sources`.
- `server/rbac.js`: حق `held:read` برای مالک، مدیر و انطباق (نه فروش، بازرگانی، مالی، بازرس یا تأمین‌کننده) و مسیرهای `GET`/`POST /api/held`.
- `server/store.js`: `heldList` (صف، صافی و شمارش) و `heldReview` (بازبینی از ماژول صاحب رکورد؛ پیام از `message-review`)؛ هر دو با `held:read`؛ رد نیازمند دلیل.
- `server/index.js`: مسیر `/api/held` (۴۰۱ بی‌نشست، ۴۰۳ بی‌حق، `action: "review"`)؛ بلوک `held` در `/api/report` (برای `held:read` با صافی `kind`/`flag`؛ برای دیگر نقش‌ها `withheld` با حق `held:read`)؛ بازشدن صفحهٔ فرمان برای انطباق دارای `held:read`.
- `server/report.js`: `heldBlock` (نوع، شناسه، نشان‌ها، منبع‌ها و زمان — بی‌متن نگه‌داشته) و ردیف‌های `.count` برای آرایه‌ها در CSV.
- `irx-command.html`: پنل «شواهد نگه‌داشته» در اتاق امنیت با بارگذاری `held-load`، صافی `heldKind`/`heldFlag` روی سرور، `heldReason`، دکمه‌های `held-review|…|release|reject`؛ نوار نوع‌های پذیرفته‌شده (`supported.notAccepted`) و `accept` فرم بارگذاری سند؛ نشان نگه‌داشته در ردیف سند؛ کلیدهای دوزبانه.

### آزمون‌ها (Test)

- `tools/store-test.js` (بلوک دور ۶۷): `heldList` ۴۰۳ فروش/بازرگانی و ۲۰۰ مالک/مدیر/انطباق؛ `documentList.supported` و رد `image/tiff`؛ اسکن بدنه (تلفن)، نام فایل (ایمیل) و فرادادهٔ PNG (ایمیل) با `sources`؛ صافی نوع/نشان؛ رد بی‌دلیل ۴۰۰، ۴۰۳ فروش، `document.reject`/`document.release`، بازبینی دوم رد؛ مذاکره، قرارداد و پیام از همان صف با Audit؛ `heldReview` ۴۰۳ و ۴۰۰.
- `tools/http-test.js` (بلوک دور ۶۷ در `round40Test`، ۲۰ بررسی تازه): `/api/held` ۴۰۱/۴۰۳/۲۰۰، نشان و منبع، صافی `kind`/`flag`، ۴۰۳ فروش، ۴۰۰ رد بی‌دلیل و نوع/کنش ناشناخته، ۴۰۹ بازبینی دوم، پیام/مذاکره/قرارداد/سند از صف، `supported` و ۴۰۰ فایل ناشناخته، اسکن نام فایل/فراداده/بدنه، گزارش JSON و CSV با بلوک `held` و `withheld` فروش و صافی گزارش؛ رد پیام بی‌دلیل ۴۰۰.
- `tools/browser-test.js` **۳۹۵** (۸ بررسی تازه در دو اندازه): پیام با لوگو و تلفن نگه داشته می‌شود؛ صف از دکمهٔ `held-load` خوانده می‌شود؛ صافی نوع/نشان روی سرور؛ آزادسازی از دکمه با دلیل؛ خروج از صف و یک ردیف صندوق خروجی؛ بی‌خطای کنسول.
- `tools/selftest.js`: بلوک همگام دور ۶۷ (اسکن نشان‌ها، بخش‌ها، `strings`، صف/صافی/شمارش، `types()`، `held:read`، بلوک گزارش/CSV و متن صفحه) و اصلاح بررسی رد پیام (نیاز به دلیل).

### اجراهای سرخ و اصلاح (CI)

- `9a0b1d5` (job `156479107357`) **failure**: `selftest` (بررسی رد پیام دو حالت ناسازگار را هم‌زمان می‌سنجید)؛ `store-test` (نام‌های تکراری `heldCase`/`msgRow`)؛ `http-test` و `browser-test` (`documents.every` صادر نشده بود و `/api/held` ۵۰۰ می‌داد).
- `c537939`: `every` در `documents.js` صادر شد؛ نام‌های آزمون یکتا شد؛ بررسی رد پیام با snapshot پیش از رد اصلاح شد.
- job `156483849543` (run `50711834620`) روی `c537939` **success** (1m 50s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۸۸، `browser-test` **۳۹۵**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,461,401 بایت، ID `17400208813`، SHA256 `1497027e98139ec2ccb287e8bbd71ea7751694abaedb0e8996f2005ae156f2d9`. Stage A هر چهار مجموعه با exit code ۰ گذشت.

### جدول ۳۲۱

**۲۲۸ کامل (۷۱٫۰٪)، ۷۸ جزئی (۲۴٫۳٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی ۹۹٫۹. ردیف‌های تغییرکرده: **۴۰، ۴۱، ۴۴ و ۴۵** (جزئی ← کامل). شمارش «جزئی» دور ۶۶ یک ردیف بیش‌آمده بود (۲۲۴+۸۳+۱۲+۳=۳۲۲؛ درست ۸۲ بود) و این‌جا اصلاح شد. نقشهٔ باقی‌مانده‌ها: **۹۰ ردیف** (۵۹+۱۶+۶+۹) و S1 کامل شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶۱. دور ۶۸ — دفتر هزینهٔ عملیاتی و سود خالص (ردیف‌های ۱۱، ۱۱۵، ۱۲۰، ۱۲۱، ۱۲۲، ۱۲۴، ۲۰۲ و ۲۰۳)

### انتخاب مجموعه و دلیل آن

پس از تکمیل S1 (امنیت/مالکیت) در دور ۶۷، ترتیب اجرای نقشه S4 را اولویت بعدی می‌داند: دفتر هزینه، سود خالص، سهم مالک، بدهی‌ها و نمای یکپارچهٔ مالی. پیش از این دور، خلاصهٔ دوره‌ای (`server/finance.js`) وصول، صورتحساب و پرداخت نمایندگان را می‌خواند، اما هزینهٔ ادارهٔ خود شرکت هیچ ثبتی نداشت، سود خالص و سهم مالک محاسبه نمی‌شد، بدهی‌ها/درآمدنی‌ها یک نما نداشتند و مالک نمی‌توانست درآمد/هزینه/کمیسیون/پاداش/سود را یک‌جا ببیند.

### پیاده‌سازی (Code)

- `server/expenses.js` (جدید): دفتر هزینهٔ عملیاتی شرکت، جدا از فایل هزینهٔ معامله (`server/costs.js`) و دفتر وصول — `CATEGORIES` (`rent`، `salary`، `software`، `travel`، `marketing`، `bank`، `legal`، `office`، `utilities`، `tax`، `other`)، `STATUSES` (`recorded`، `approved`، `rejected`)؛ `record` (دسته، مبلغ صحیح > ۰، ارز، روز واقعی، یادداشت الزامی، اثر انگشت محتوا برای رد تکراری)، `decide` (تأیید/رد با `cost:verify` و «شخص تأییدکننده ≠ ثبت‌کننده»؛ رد نیازمند دلیل؛ `approvedBy`/`approvedAt`/`rejectReason` و تاریخ در رکورد)، `totals(list, period)` (تأییدشده در جمع، در انتظار جدا، ردشده در هیچ جمعی، دو ارز جدا)، `list` (صافی دسته/وضعیت/ارز/دوره و شمارش)؛ `meta` زیر `irx:expense:<id>` با `db.writeMetaAudited` و خط Audit `expense.record`/`expense.approve`/`expense.reject` با `actor` و `role`.
- `server/pnl.js` (جدید): `statement` — صورت سود و زیان دوره از پنج ثبت (دفتر وصول، صورتحساب کمیسیون، پرداخت نمایندگان، تأیید پاداش مالک، هزینهٔ عملیاتی) به تفکیک ارز: `collected`، `deductions`، `netIncome`، `rewardsApproved`، `rewardsPaid`، `operating` (و `operatingPending`)، `netProfit` = درآمد خالص − پاداش تأییدشده − هزینهٔ تأییدشده، و `ownerShare` = همان باقی‌مانده بدون اعمال درصد؛ `formula` و `counts`؛ دوره از `finance.summary` گرفته می‌شود (یک قاعده برای دوره، نه دو)؛ `liabilitiesOf(bills, approvals, paidRows)` — چک معلق، ماندهٔ صورتحساب پرداخت‌نشده و پاداش تأییدشدهٔ واریزنشده به‌صورت کلی امروز، با `incoming`/`outgoing`/`net` به تفکیک ارز؛ `liabilities()` برای خواندن مستقل.
- `server/rbac.js`: مسیرهای `GET`/`POST /api/expenses`، `GET /api/pnl`، `GET /api/liabilities` (حق جدیدی اضافه نشد: `cost:read`/`cost:write`/`cost:verify` موجود).
- `server/store.js`: `expenseList`، `expenseRecord`/`expenseApprove`/`expenseReject` (پشت `guarded`)، `pnlRead`، `liabilitiesRead`؛ `expenses.attach(pool)` در دو مسیر اتصال.
- `server/index.js`: سه مسیر با `refuses` حق، `sameOrigin`، سقف نوشتن و عامل دوم؛ شخص ثبت/تأیید از `personOf(req).id` (شناسهٔ حساب، نه نام نمایشی).
- `irx-command.html`: پنل «دفتر هزینهٔ عملیاتی» (بارگذاری `exp-load`، صافی `expCategoryFilter`/`expStatusFilter`/`expCurrencyFilter`/دوره، فرم ثبت `expForm`، دکمه‌های `exp-approve|`/`exp-reject|` با `expReason`) و پنل «سود و زیان» (`pnlForm`، جدول درآمد/کسر/خالص/هزینه/پاداش/سود/سهم مالک، جدول بدهی‌ها) در اتاق مالی، دوزبانه؛ `expUrl`/`pnlUrl` و بستن فرم‌ها در `wireFinance`.

### آزمون‌ها (Test)

- `tools/store-test.js` (بلوک دور ۶۸): ۴۰۳ فروش برای ثبت و خواندن، دسته/مبلغ/یادداشت نامعتبر، ثبت مالک، رکورد تکراری، رد تأیید توسط ثبت‌کننده، تأیید مالی، تأیید دوم ۴۰۹، رد بی‌دلیل ۴۰۰ و با دلیل، تأیید رکورد ردشده ۴۰۹، ۴۰۴ ناشناخته، صافی دسته/وضعیت/دوره و روز نامعتبر، جمع‌های تأییدشده/در انتظار، صورت سود (کسر ۶۰۰۰، درآمد خالص ۲۴۰۰۰، هزینهٔ ۱۲۰۰۰۰، سود خالص ‎−۹۶۰۰۰، سهم مالک = سود خالص)، بدهی‌ها (درآمدنی = چک + مانده، خالص = درآمدنی − بدهی، بی‌درآمد در ردیف بدهی)، ۴۰۳ بدهی‌ها برای فروش، و خط Audit هر عمل.
- `tools/http-test.js` (بلوک دور ۶۸ در `collectionLedgerTest`، هفت بررسی): `/api/expenses` ۴۰۱/۴۰۳، ثبت ۲۰۰، تکراری ۴۰۹، تأیید ثبت‌کننده ۴۰۰، تأیید `trade` ۴۰۳ با حق `cost:verify`، تأیید دومین حساب ۲۰۰، رد بی‌دلیل ۴۰۰ و با دلیل ۲۰۰ و ۴۰۹ دوباره، صافی و جمع، روز نامعتبر ۴۰۰، `/api/pnl` ۴۰۱/۴۰۳/۴۰۰/۲۰۰ با فرمول و حساب سود، `/api/liabilities` با چک/درآمدنی/بدهی و ۴۰۳ فروش، و خط Audit پاسخ‌ها با نام عامل.
- `tools/stage-b-pg-flow-test.js` (شش بررسی تازه): حساب `finance` با گام اصیل‌ساز، ثبت هزینه در PostgreSQL، ۴۰۳ فروش، تأیید توسط دیگری (و ۴۰۰ برای ثبت‌کننده)، جمع ثبت، صورت سود روی همین پایگاه، بدهی‌ها، ردیف `meta` و ردیف `audit_event`، و خواندن هزینهٔ تأییدشده و صورت سود پس از Restart واقعی دوم.
- `tools/browser-test.js` (چهار بررسی تازه در دو اندازه): فرم و پنل‌ها، ثبت از فرم و ردیف ثبت، رد شدن تأیید ثبت‌کننده با پیام سرور روی صفحه، صافی دسته و صورت سود با «سود خالص» و «سهم مالک» بی‌سرریز.
- `tools/selftest.js`: بلوک همگام دور ۶۸ (جمع دفتر و جدایی ارز/در انتظار، روز واقعی، فرمول صورت سود، مسیرها و حقوق، حضور در store/index و متن صفحه).

### اجراهای سرخ و اصلاح (CI)

- `6c6daa5` (job `156498492809`) **failure**: `selftest` (`readText` در دامنهٔ بلوک موجود نبود)؛ `store-test` و `http-test` (در حالت حافظه، خطوط Audit رکوردهای `meta` در سابقهٔ سند نوشته نمی‌شوند و بررسی سابقه شکست)؛ `stage-b-pg-flow-test` (حساب `finance` نیازمند گام Factor دوم است و بدون آن ۴۲۸/۴۰۳ شد و کل زنجیرهٔ تأیید ۴۰۱ ماند)؛ `browser-test` (خطای کنسول خودِ ۴۰۰ رد تأیید ثبت‌کننده، پیش‌بینی‌نشده بود).
- `c96215b`: خواندن فایل‌ها در دامنهٔ همان بلوک؛ بررسی Audit از خط برگشتی هر عمل (و ردیف واقعی `audit_event` در آزمون PostgreSQL)؛ ثبت/تأیید `finance` با اصیل‌ساز؛ پذیرش و پاک‌کردن همان یک ۴۰۰ موردانتظار در مرورگر.
- `dfe85eb`: ورود حساب `finance` با کد گام بعدی (حسابی که اصیل‌سازش را ثابت کرده با رمز تنها وارد نمی‌شود) و بردن همان نشست به تأیید هزینه.
- job `156503026471` (run `50717851115`) روی `dfe85eb` **success** (1m 59s): Stage A هر چهار مجموعه با exit code ۰، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۹۶**، `browser-test` **۴۰۷**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,461,510 بایت، ID `17403201953`، SHA256 `fb692017cc7a68731e8ff8a3ee83081e204e54b44fcfd3679fc7fe3cfb9d426f`.

### جدول ۳۲۱

**۲۳۶ کامل (۷۳٫۵٪)، ۷۰ جزئی (۲۱٫۸٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۱، ۱۱۵، ۱۲۰، ۱۲۱، ۱۲۲، ۱۲۴، ۲۰۲ و ۲۰۳** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۸۲ ردیف** (۵۷+۱۰+۶+۹) و S4 کامل شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶۲. دور ۶۹ — تثبیت مدل واسطهٔ بدون مالکیت کالا (ردیف‌های ۲، ۳ و ۴)

### انتخاب مجموعه و دلیل آن

پس از S1 و S4، نقشه S2 را اولویت بعدی می‌داند و سه ردیف نخست آن، مرز کسب‌وکار را می‌بندند: ردیف ۲ (IRX مرکز هوشمند و واسطهٔ معرفی)، ردیف ۳ (مالک کالا و فروشندهٔ مجدد نیست) و ردیف ۴ (انبار و موجودی ندارد). پیش از این دور، این مرز فقط در متن صفحهٔ اصلی و در سیاست مالک آمده بود؛ در داده و API هیچ اعلام، قرارداد داده یا رد صریحی نداشت: یک payload می‌توانست `goodsOwnership` یا `inventory` را بفرستد و کسی آن را نمی‌دید.

### پیاده‌سازی (Code)

- `server/broker.js` (جدید): `MODEL` (`role:"introducer"`، `ownsGoods:false`، `resellsGoods:false`، `holdsInventory:false`، `runsWarehouse:false`)؛ `RULES` سه منع با نام قاعده و فهرست فیلدها؛ `FIELDS` قرارداد داده (`goodsOwnership`، `ownsGoods`، `inventory`، `stock`، `warehouse`، `resale`، `resalePrice` با «چه می‌پذیرد» و «چه رد می‌کند»)؛ `NESTED` (`goods`، `data`، `record`) برای کاوش یک‌سطحی؛ `statement()`، `contract()`، `view()`، `check(payload)`، `refuse(payload)`؛ مقادیر «هیچ» (`null`، `""`، `false`، `"none"`) و در فیلد مالکیت طرف مقابل (`counterparty`، `supplier`، `buyer`، `provider`، `third-party` — بی`seller`/`platform` که می‌تواند IRX را نام ببرد).
- `server/index.js`: مسیر `/api/broker` (GET اعلام مدل و قرارداد، POST پاسخ یک payload با قاعده؛ هر دو با `state:read` چون چیزی نمی‌نویسند) و پنج دروازهٔ `broker.refuse` پیش از نوشتن در `/api/action`، `/api/requests`، `/api/listings`، `/api/parties` و `/api/services` — پاسخ ۴۰۰ با `rule` و `field` و بدون ساختن رکورد.
- `server/rbac.js`: `GET`/`POST /api/broker` با `state:read` (حق جدیدی ساخته نشد).
- `server/store.js`: `brokerView` و `brokerCheck`.

### آزمون‌ها (Test)

- `tools/selftest.js` (چهار بررسی): مدل و سه منع؛ قرارداد داده و پیوند هر فیلد به قاعده‌اش؛ رد/پذیرش مقادیر (`goodsOwnership:"IRX"` رد، `"supplier"` پذیرفته، `ownsGoods:true` رد، `stock:0` رد، `warehouse` رد، `goods:{inventory:10}` رد، `resalePrice` رد، واژه‌های آزاد در مقدار پذیرفته) و مسیر/دروازه‌ها (پنج فراخوان `broker.refuse` در پنج مسیر و صادرشدن دو تابع store).
- `tools/http-test.js` (سه بررسی در `ownerListsTest`): ۴۰۱ بی‌نشست و اعلام مدل/قرارداد برای مالک؛ پاسخ payload با قاعده؛ رد پنج مسیر با قاعده و بی‌ساختن رکورد، و نگه‌داشتن یک رکورد معرفی سالم.

### اجراهای CI

- `42fb14b` (job `156693820827`، run `50777086449`) **success** (1m 51s): Stage A هر چهار مجموعه با exit code ۰، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۹۶، `browser-test` ۴۰۷، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل 3,458,643 بایت (ID `17427431946`، SHA256 `f36cbe1ecdc0e746740db7722a164ea87f6134baf7e1c8424a84cea3c9de8aa5`).

### جدول ۳۲۱

**۲۳۹ کامل (۷۴٫۵٪)، ۶۷ جزئی (۲۰٫۹٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۲، ۳ و ۴** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۷۹ ردیف** (۵۴+۱۰+۶+۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.


## ۶۱. دور ۷۰ — کاوش بازگشتی مرز واسطه‌بودن (تقویت ردیف‌های ۲، ۳ و ۴)

### پیاده‌سازی (Code)

- `server/broker.js`: `check(payload)` کل payload را بازگشتی می‌کاود — اشیاء، آرایه‌ها و آرایهٔ ریشه در هر عمق؛ هر کلید با `normalizeKey` (بی‌توجه به بزرگی/کوچکی حروف، فاصله، `_`/`-`/`.`؛ حروف و ارقام فارسی هم) با نام‌های جایگزین هر سه قاعده سنجیده می‌شود (از جمله `goods_ownership`، `Inventory_Qty`، `warehouse_id`، `resale_price`، `for_resale`، نام‌های فارسی)؛ پاسخ رد `rule`/`field` (نام واقعی کلید)/`path` (مثل `order.lines[1].lots[0].Inventory_Qty`) دارد؛ مقدارها هرگز عوض نمی‌شوند و متن آزاد در مقدارها و مقدارهای مجاز می‌گذرد؛ سقف `MAX_DEPTH = 8` (۴۰۰ `payload-too-deep`) و `MAX_NODES = 12000` (۴۱۳ `payload-too-large`)؛ `contract()` نسخهٔ ۲ با `walk` و `limits`؛ `NESTED` برداشته شد.
- `server/index.js` بی‌تغییر: پنج دروازهٔ پیش از نوشتن همان کاوش کامل را به کار می‌برد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۰۱۷: کاوش عمیق، آرایه، آرایهٔ ریشه، نام‌های جایگزین، نام‌های فارسی، مقدار مجاز و متن آزاد، بی‌تغییر ماندن payload، لبهٔ عمق ۸/۹ و اندازهٔ ۱۲۰۰۱ مقدار.
- `tools/http-test.js` ۹۴۲: نردبان عمیق، نام جایگزین، آرایه، فراتر از عمق، payload تمیز تودرتو، و رد نوشتن تودرتو در `/api/action` و `/api/requests` بی‌ساختن رکورد.

### CI

- `f151c81` (job `156713303891`) **failure**: یک بررسی متن `selftest` (`indexOf > 0` به‌جای `>= 0`). `ba61236` اصلاح کرد؛ job `156716268191` **success** (2m 33s).

## ۶۲. دور ۷۱ — رجیستری کشور و بازار و تنظیمات هر بازار (ردیف‌های ۷، ۱۰، ۲۹ و ۲۱۱)

### انتخاب مجموعه و دلیل آن

ردیف‌های **۷**، **۱۰**، **۲۹** و **۲۱۱**: فهرست کشورها ثابت بود، بازار بدون کد اضافه نمی‌شد و هر بازار ارز/زبان/ظاهر خود را نداشت.

### پیاده‌سازی (Code)

- `server/markets.js` (جدید): رجیستری کشور و مسیر تجاری در `meta` زیر `irx:market:<COUNTRY>-<path>` — کشور دو حرفی، مسیر از `domestic`/`export`/`import`/`service`، `active`، ارز سه حرفی، زبان `fa`/`en`، ظاهر `light`/`dark`/`auto`، نام و یادداشت؛ `list` با صافی `country`/`path`/`active` (مقدار دیگر ۴۰۰)؛ `save`/`remove` فقط مالک: افزودن، ویرایش، `toggle` و برداشتن؛ تکراری ۴۰۹؛ کشور/ارز/مسیر/زبان/ظاهر نامعتبر ۴۰۰ (کد کامل پیش از بریدن)؛ رکورد ناموجود ۴۰۴؛ تغییر کشور/مسیر ۴۰۰؛ Audit `market.create`/`market.edit`/`market.remove`؛ `closed(country, path)` برای دروازهٔ پرونده.
- `server/rbac.js`: `GET/POST /api/markets` با `state:read`.
- `server/store.js`: `marketsList`/`marketsSave`/`marketsRemove` (پشت `guarded`)، `markets.attach(pool)`، و در `requestOpen` رد پرونده برای بازار بسته با ۴۰۰ و قاعدهٔ `market-inactive` (نبودِ رکورد برای جفت، بازار را باز می‌گذارد).
- `server/index.js`: مسیر `/api/markets` (GET صافی‌دار و POST با `add`/`edit`/`toggle`/`remove`، `sameOrigin` و سقف نوشتن).
- `irx-command.html`: پنل «بازارها و تنظیمات آن‌ها» در اتاق امنیت با بارگذاری، جدول، فرم افزودن/ویرایش، دکمه‌های باز/بستن، ویرایش و برداشتن؛ کلیدهای دوزبانه.

### آزمون‌ها (Test)

- `tools/http-test.js` (شش بررسی تازه در `ownerListsTest`).
- `tools/stage-b-pg-flow-test.js` **۹۸** (دو بررسی تازه: نوشتن در `meta` و Audit `audit_event` و رد پروندهٔ بازار بسته، و بازخوانی پس از **Restart واقعی**).
- `tools/browser-test.js` **۴۱۵** (چهار بررسی در هر اندازه: افزودن، بستن و رد پرونده، باز کردن، ویرایش، برداشتن، بی‌سرریز).

### CI

- `4ce4f02` (job `156728188247`) **failure**: دو بررسی `http-test` — بریدن کشور/ارز به دو/سه حرف پیش از اعتبارسنجی؛ `f747e31` کد کامل را خواند.
- job `156733536282` (run `50788810649`) روی `f747e31` **success** (1m 59s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۹۸**، `browser-test` **۴۱۵**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل، 3,456,585 بایت، ID `17433120302`، SHA256 `79766b7aebebc228d1776b76ff5358ecb90aec4d57ec24704b6f6b9555ff06f5`.

### جدول ۳۲۱

**۲۴۳ کامل (۷۵٫۷٪)، ۶۳ جزئی (۱۹٫۶٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۷، ۱۰، ۲۹ و ۲۱۱** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۷۵ ردیف** (۵۱+۹+۶+۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶۳. دور ۷۲ — محدودیت کشورها (ردیف ۲۳۴)

### انتخاب مجموعه و دلیل آن

ردیف **۲۳۴** (رعایت محدودیت‌های کشورها) از S2: پیش از این دور هیچ جایگاه سروری برای کشور محدودشده نبود؛ پرونده، پیشنهاد یا شرکت یک کشور تحریمی را نمی‌شناخت و فهرست کشورهای ممنوع با دلیل و مسیر تجاری نداشت.

### پیاده‌سازی (Code)

- `server/restrictions.js` (جدید): رکورد هر کشور در `meta` زیر `irx:restriction:RST-<CC>` — کشور (کد دو حرفی کامل)، دلیل الزامی، مسیرهای اختیاری از همان چهار مسیر تجاری؛ افزودن/برداشتن فقط مالک با شناسهٔ پایدار حساب؛ تکراری ۴۰۹؛ فهرست با صافی `country`/`path` برای هر حساب واردشده؛ `screen({country, path})` با رد ۴۰۳ و قاعدهٔ `country-restricted` (رکورد بی‌مسیر همه را می‌بندد و رکورد بامسیر فقط همان مسیر را؛ نبودِ رکورد، کشور را باز می‌گذارد)؛ خط‌های Audit `restriction.add`/`restriction.remove`.
- `server/rbac.js`: `GET/POST /api/restrictions` با `state:read`.
- `server/store.js`: `restrictionList`/`restrictionAdd`/`restrictionRemove` (پشت `guarded`)، `restrictions.attach(pool)` در init و reset، `restrictionScreen` که رد را در Audit با `restriction.block` و `source:"restriction"` ثبت می‌کند، و رد پرونده برای کشور مقصد یا مبدأ در `requestOpen` با ۴۰۳.
- `server/index.js`: مسیر `/api/restrictions` (GET/POST با `sameOrigin` و سقف نوشتن)، و دروازهٔ کشور در `/api/parties` (ساخت شرکت) و `/api/action` (ساخت پرونده و پیشنهاد) با ۴۰۳.

### آزمون‌ها (Test)

- `tools/http-test.js` (سه بررسی تازه در `ownerListsTest`): فهرست با حساب واردشده، بی‌نشست ۴۰۱، نوشتن فروش ۴۰۳، دلیل/کشور/مسیر نامعتبر ۴۰۰، افزودن `ZY/export` با شناسهٔ `RST-ZY` و Audit `restriction.add`، تکراری ۴۰۹؛ رد پرونده، شرکت و هر دو کنش `/api/action` با ۴۰۳ و قاعدهٔ `country-restricted` و چهار خط `restriction.block` در `/api/audit`؛ برداشتن، پذیرش دوباره و ۴۰۴ دوباره.
- `tools/stage-b-pg-flow-test.js` **۱۰۰** (دو بررسی تازه: نوشتن در `meta` زیر `irx:restriction:RST-ZY`، رد پرونده ۴۰۳ و Audit `audit_event`، سپس **Restart واقعی** و بازخوانی رکورد، ادامهٔ رد، برداشتن و Audit `restriction.remove`).
- `tools/browser-test.js` ۴۱۵ (بی‌تغییر؛ این ردیف پنل رابط ندارد).

### CI

- `ae26bd4` (job `156739899871`، run `50790692688`) **failure** در Stage A (`http-test`) و pg-flow: کشور محدود ۴۰۳ می‌داد ولی خط Audit `restriction.block` نوشته نمی‌شد، چون `restrictionScreen` در `server/store.js` تابع `cleanText` را صدا می‌زد که در آن پرونده تعریف نشده بود و `ReferenceError` را `catch` خالی می‌بلعید؛ `71c533d` بریدن متن را مستقیم در همان پرونده انجام داد؛ job `156744357458` (run `50792023594`) روی `71c533d` **success** (2m 9s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۰، `browser-test` ۴۱۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل 3,457,322 بایت (ID `17433448060`، SHA256 `1f0e6972c956902b85cdb4724782f037b3dd9e02536081f96a7abc3e2ccfba10`).

### جدول ۳۲۱

**۲۴۴ کامل (۷۶٫۰٪)، ۶۲ جزئی (۱۹٫۳٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۲۳۴** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۷۴ ردیف** (۵۰+۹+۶+۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۴. دور ۷۳ — رجیستری یکپارچهٔ طرفین و تاکسونومی (ردیف‌های ۲۱، ۲۲، ۲۷، ۲۸، ۳۲ و ۴۹)

### انتخاب مجموعه و دلیل آن

شش ردیف **۲۱**، **۲۲**، **۲۷**، **۲۸**، **۳۲** و **۴۹**: رجیستری طرف فقط `buyer`/`supplier` داشت و ارائه‌دهنده/فورواردر نوع جدا و بی‌ارتباط با آن بود؛ کشور، دسته، محصول و فعالیت در هر خانواده (طرفین، درخواست‌ها، فهرست‌ها، پیشنهادها) با نوشتار و نام دیگری سنجیده می‌شد و صافی کشور/فعالیت/محصول در فهرست‌ها نبود؛ نام مستعار عمومی (`publicAlias`) هم در طرف و ویترین نبود.

### پیاده‌سازی (Code)

- `server/taxonomy.js` (جدید): چهار کلید `KEYS = ["country","category","product","activity"]`؛ `country` (بزرگ، ۶۰)، `word` (کوچک با فاصله‌های جمع‌شده)، `product` (۱۲۰)، `key(name, value)`؛ `products(list)` (نام محصول‌ها/شیءها، بی‌تکرار، ۶۰)؛ `of(record)` که چهار کلید هر خانواده را از فیلدهای خودش (یا `taxonomy` ذخیره‌شدهٔ پیشنهاد) می‌سازد؛ `filter(input)` (با `sector` به‌جای `activity`)؛ `named`/`matches`/`pick`. هیچ رکوردی را عوض نمی‌کند و روی فیلد غایب نمی‌شکند.
- `server/parties.js`: `KINDS = ["buyer","supplier","provider","forwarder"]` و `KIND_PREFIX` (`BUY`/`SUP`/`PRV`/`FWD`)؛ خطای نوع: «a party is a buyer, a supplier, a provider or a forwarder»؛ `publicAlias` و `activity` در ساخت و رکورد؛ `view` با `publicAlias`، `activity` و `taxonomy`؛ `list(who, doc, filters)` با صافی `kind` (نوع ناشناخته ۴۰۰) و چهار کلید پس از Scope (`sees`/`everything` دست‌نخورده) و پاسخ با `kinds` و `filters`.
- `server/request.js`: `category` و `activity` در ساخت و `EDITABLE`؛ پرونده در `taxonomy.of` هر چهار کلید را دارد.
- `server/listings.js`: `publicAlias` در `normalise`/`publicView`/`adminView`؛ `taxonomy` در `publicView`؛ صافی فهرست با `taxonomy.filter`/`matches` (جای مقایسهٔ خام کشور/دسته) و پاسخ با `filters`.
- `server/actions.js`: پیشنهاد در ساخت `taxonomy: taxonomy.of(پرونده)` را با خود دارد؛ `request-create` هم `category`/`activity` را می‌پذیرد.
- `server/showcase.js`: `publicAlias` در `PUBLIC_FIELDS`، `registration` و `viewFile` — کارت عمومی نام مستعار را نشان می‌دهد و نام شرکت/تماس/ایمیل همچنان بیرون است.
- `server/store.js`: `partyList` صافی‌ها را به `parties.list` می‌دهد؛ `requestOpen` `category`/`activity` را به موتور پرونده می‌رساند.
- `server/index.js`: `/api/parties` GET با `kind`/`country`/`category`/`product`/`activity` و پاسخ ۴۰۰ نوع نامعتبر؛ `/api/requests` GET با همان چهار کلید روی ردیف‌های `scope.visible` و افزودن `taxonomy` و `count`/`filters`؛ `/api/listings` GET با `product`/`activity`؛ `/api/public/showcase` با `country`/`category`/`product`/`activity` و پاسخ `count`/`filters`/`items`.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۰۲۶** (هشت بررسی تازه): یک نوشتار چهار کلید، چهار کلید در طرف/پرونده/فهرست/پیشنهاد، صافی و بی‌تغییر ماندن رکورد، رجیستری با چهار نوع و `publicAlias` و نوع نامعتبر، صافی طرف پس از Scope (حساب فروش پیش از پیوند هیچ و پس از پیوند فقط شرکت خودش، `contact: null`)، `category`/`activity` پرونده، `publicAlias` و `taxonomy` فهرست و صافی آن، چهار کلید پیشنهاد از پرونده‌اش.
- `tools/http-test.js` (شش بررسی تازه): در `ownerListsTest` — ثبت خریدار/ارائه‌دهنده/فورواردر با شناسهٔ `BUY`/`PRV`/`FWD` و `publicAlias` و نوع نامعتبر ۴۰۰؛ صافی `/api/parties` با kind/کشور/محصول/فعالیت و Scope حساب فروش؛ پرونده با `category`/`activity` و صافی `/api/requests`؛ فهرست با `publicAlias` و `taxonomy` و صافی `/api/listings`؛ پیشنهاد با چهار کلید پرونده در `/api/state`؛ و در `round46Test` — صافی ویترین عمومی با کشور/دسته/محصول و نمایش `publicAlias` بی‌نام شرکت.
- `tools/stage-b-pg-flow-test.js` **۱۰۲** (دو بررسی تازه): ثبت ارائه‌دهنده در `meta` زیر `irx:party:<id>` با `publicAlias` و صافی طرف و فهرست پیش از Restart؛ بازخوانی همان ردیف، نام مستعار و کلیدها و صافی‌ها پس از **Restart واقعی**.
- `tools/browser-test.js` ۴۱۵ (بی‌تغییر؛ این ردیف پنل رابط تازه ندارد).

### CI

- job `156766488952` (run `50798551953`) روی `f843639` **success** (1m 58s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۲، `browser-test` ۴۱۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,457,800 بایت (ID `17436077799`، SHA256 `ed9ec5a5bbe4753e0307ed954f32c2f6465e9f8a353824cd2116f58a072d95f6`).

### جدول ۳۲۱

**۲۵۰ کامل (۷۷٫۹٪)، ۵۶ جزئی (۱۷٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی گردشده ۹۹٫۹). ردیف‌های تغییرکرده: **۲۱، ۲۲، ۲۷، ۲۸، ۳۲ و ۴۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۶۸ ردیف** (۴۴+۹+۶+۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۵. دور ۷۴ — آمار تجمعی تقاضا و پروجکشن عمومی بی‌برند (ردیف‌های ۳۹ و ۱۴۳)

### انتخاب مجموعه و دلیل آن

دو ردیف **۳۹** (آمار/جزئیات تقاضا بدون لو دادن هویت) و **۱۴۳** (بازاریابی کالا بدون افشای برند): گزارشی وجود نداشت که تقاضا را بر پایهٔ کشور، محصول و مسیر و بی‌هیچ هویتی از اشخاص بشمارد؛ کارت عمومی ویترین راه تماس را برمی‌داشت ولی نام شرکت/برند نوشته‌شده در توضیح می‌ماند و نام مستعار عمومی (`publicAlias`) در فهرست عمومی درگاه نمایش داده نمی‌شد.

### پیاده‌سازی (Code)

- `server/demand.js` (جدید): `report(doc, input)` — پرونده‌ها (`doc.requests`) را با چهار کلید `server/taxonomy.js` در گروه‌های `(country, product, path)` می‌شمارد؛ هر ردیف `{country, product, path, requests, qty, numeric, text, units}` و `total`؛ `anonymous: true` و `groupBy: ["country","product","path"]`؛ هیچ خریدار، مالک، شناسهٔ پرونده یا کد پرونده در پاسخ نیست؛ `qty` فقط مقدار عددی را جمع می‌کند و متن در `text` شمرده می‌شود؛ صافی کشور/محصول و مسیر از میان چهار مسیر (مسیر ناشناخته ۴۰۰)؛ مرتب‌سازی بر پایهٔ شمار پرونده‌ها، سپس مقدار، سپس کلیدها (حداکثر ۲۰۰ ردیف).
- `server/store.js`: `demandRead` گزارش را روی کل سند (بی‌Scope) می‌خواند و `storage` را می‌دهد؛ صادر شد.
- `server/rbac.js`: مسیر `GET /api/demand` با `state:read`.
- `server/index.js`: مسیر `/api/demand` (فقط GET، نشست لازم، `refuses(req, res, "state:read")`، صافی `country`/`product`/`path` از query و پاسخ ۴۰۰ مسیر نامعتبر).
- `server/showcase.js`: `brandOf` (نام شرکت از `company` یا `private.company`) و `stripBrand` (برداشتن نام کامل شرکت و همان نام بی‌پسوند حقوقی مانند Co/Ltd/GmbH، بی‌توجه به بزرگی/کوچکی حروف، با جمع‌کردن فاصله‌ها)؛ `project` برای `description` نخست `stripBrand` و سپس `redact` را می‌زند؛ `brandOf`/`stripBrand` صادر شدند.
- `irx-portal.html`: نام عمومی (`lstAlias` دوزبانه: «نام عمومی»/«Public name») در ردیف فهرست عمومی کنار محصول نمایش داده می‌شود وقتی `publicAlias` دارد.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۰۳۰** (چهار بررسی تازه): شمارش گروه‌ها/جمع/مرتب‌سازی و نبود نام خریدار و شناسهٔ پرونده/مالک/حساب در متن گزارش؛ صافی کشور/محصول/مسیر و مسیر نامعتبر ۴۰۰؛ `project` کارت عمومی بی‌نام برند و بی‌ایمیل/تلفن با `publicAlias` و بی‌`private`/`company`؛ مسیر `/api/demand` با `state:read` و نمایش `lstAlias` در هر دو زبان درگاه.
- `tools/http-test.js` (دو بررسی تازه): در `ownerListsTest` — `/api/demand` بی‌نشست ۴۰۱، با حساب ۲۰۰ و `anonymous` و ردیف‌های بی‌`id`/`buyer`/`ownerId`/`code`، متن بی‌نام حساب و بی‌`REQ-`/`USR-`/`ownerId`/`buyerId`، صافی کشور/محصول/مسیر با یک پرونده و مقدار ۲، مسیر نامعتبر ۴۰۰؛ در `round46Test` — توضیح کارت عمومی نام برند و ایمیل/تماس را ندارد و `publicAlias` را نشان می‌دهد.
- `tools/stage-b-pg-flow-test.js` **۱۰۳** (یک بررسی تازه): پس از **Restart واقعی** گزارش تقاضا از پایگاه داده خوانده می‌شود (`storage:"postgres"`)، پروندهٔ مقصد ZY را در مسیر export می‌شمارد و هیچ شناسهٔ پرونده یا خریدار در متن آن نیست.
- `tools/browser-test.js` ۴۱۵ (بی‌تغییر).

### CI

- job `156780059852` (run `50802542999`) روی `01a7b38` **success** (1m 51s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۳، `browser-test` ۴۱۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,455,376 بایت (ID `17437188734`، SHA256 `48b3f19710d465ae3508ec6492bc6e61fec4c27762bb7007bd3788e87cdbf230`).

### جدول ۳۲۱

**۲۵۲ کامل (۷۸٫۵٪)، ۵۴ جزئی (۱۶٫۸٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی گردشده ۹۹٫۹). ردیف‌های تغییرکرده: **۳۹ و ۱۴۳** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۶۶ ردیف** (۴۲+۹+۶+۹)؛ S2 کامل شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۶. دور ۷۵ — بخش‌های مستقل مسیرهای تجاری (ردیف‌های ۱۶، ۱۷، ۱۸ و ۱۹)

### انتخاب مجموعه و دلیل آن

چهار ردیف **۱۶** (بخش تجارت داخلی مستقل)، **۱۷** (بخش صادرات مستقل)، **۱۸** (بخش واردات/تأمین مستقل) و **۱۹** (بخش خدمات جهانی کنار کالا): پرتال و صفحهٔ فرمان فقط یک جدول درخواست با صافی مسیر داشتند؛ برای هر مسیر تجاری بخش و نمای مستقل با صافی و برچسب دوزبانه نبود و صافی مسیر در سرور روی `/api/requests` وجود نداشت.

### پیاده‌سازی (Code)

- `server/index.js`: `GET /api/requests` صافی `path` گرفت — یکی از چهار مسیر `server/request.js` (`domestic`/`export`/`import`/`service`)؛ مسیر نامعتبر ۴۰۰ با نام چهار مسیر؛ صافی پس از Scope اعمال می‌شود و پاسخ `paths` و `filters.path` را هم دارد.
- `irx-portal.html`: `S.pathKeys`/`S.pathRows`/`S.pathQ`؛ `loadAll` برای هر مسیر `/api/requests?path=<key>` را می‌خواند؛ `pathSectionsBlock` چهار بخش مستقل `domestic`/`export`/`import`/`service` می‌سازد — هر کدام با عنوان دوزبانه (`pathSecTitle` + `pathLabel`)، شمار `data-path-count`، فرم صافی خودش (`#pathForm-<key>`/`#pathQ-<key>`) و جدول خودش (`data-path-table`)؛ صافی واژه‌ای فقط ردیف‌های همان بخش را می‌بُرد و پیام بی‌نتیجهٔ خودش را دارد (`pathSecEmpty`/`pathSecNoMatch`)؛ برچسب‌های تازه در هر دو زبان.
- `irx-command.html`: نمای `paths` در ناوبری (`gProduct`) و `#/paths`؛ `PATHS`/`PATHQ`/`PATH_KEYS` و `loadPaths` (چهار خواندن `/api/requests?path=<key>`)؛ `VIEWS.paths` چهار بخش مستقل با `data-path-sec`، عنوان دوزبانه (`pathSecOf` + `lstPathName`)، شمار `data-path-count`، فرم و ورودی صافی (`#pathForm-<key>`/`#pathQ-<key>` با `data-path-q`) و جدول هر بخش؛ `wirePaths` فرم‌ها، دکمهٔ خواندن دوباره و خواندن نخست؛ برچسب‌های تازه در هر دو زبان.

### آزمون‌ها (Test)

- `tools/http-test.js` (دو بررسی تازه): ساخت پروندهٔ `import` و `service` با حساب فروش؛ `GET /api/requests?path=domestic` یک ردیف (Dates) و `filters.path`؛ `path=export` ردیف‌های export تنها و پروندهٔ export در آن؛ `path=import` و `path=service` هر کدام همان یک پرونده؛ `paths` چهار مسیر؛ مسیر نامعتبر `space` ۴۰۰؛ بی‌نشست ۴۰۱؛ مالک با `path=service` همان پرونده را می‌بیند.
- `tools/browser-test.js` **۴۳۵** (ده بررسی تازه در هر اندازه — تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800): در `portalScenario` — چهار بخش مستقل با عنوان، صافی، شمار و جدول؛ بخش export فقط پروندهٔ Saffron و بخش domestic فقط Dates؛ صافی یک بخش فقط همان بخش را می‌بُرد و پیام بی‌نتیجه را نشان می‌دهد؛ صافی با واژه پرونده را برمی‌گرداند؛ پروندهٔ تازهٔ import فقط در بخش import با شمار خودش دیده می‌شود؛ صفحهٔ فارسی عنوان بخش و صافی را فارسی نشان می‌دهد. در `roomsScenario` (صفحهٔ فرمان) — نمای `paths` با چهار بخش، عنوان، صافی و پیوند ناوبری بدون سرریز؛ بخش export فقط ردیف‌های export را از صافی سرور می‌خواند؛ صافی بی‌نتیجه و صافی Saffron؛ پاک‌کردن صافی ردیف‌ها را برمی‌گرداند.
- `tools/selftest.js` ۱۰۳۰ (بی‌تغییر؛ تحلیل هر دو صفحه همچنان سبز).

### CI

- `8624f95` (job `157204136693`) **failure** در مرورگر: ورودی صافی نمای مسیرها در صفحهٔ فرمان صفت `data-path-q` نداشت، پس شمارش چهار صافی در بررسی سه شد؛ `8e3d6e6` صفت را افزود.
- job `157211871981` (run `50927697208`) روی `8e3d6e6` **success** (1m 50s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۳، `browser-test` ۴۳۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact ۲۶ فایل 3,458,628 بایت (ID `17493115422`، SHA256 `52efc92509c3b92589102ba5662b8da36cca12e76e7194e7adbc0a39f8bfabc1`).

### جدول ۳۲۱

**۲۵۶ کامل (۷۹٫۸٪)، ۵۰ جزئی (۱۵٫۶٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۶، ۱۷، ۱۸ و ۱۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۶۲ ردیف** (۳۸+۹+۶+۹). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۷. دور ۷۶ — حمل، دسته‌های ارائه‌دهنده و پروفایل عمومی (ردیف‌های ۵۳–۶۴، ۱۴۸ و ۱۵۰)

### انتخاب مجموعه و دلیل آن

چهارده ردیف **۵۳–۶۴، ۱۴۸ و ۱۵۰**: حالت‌های حمل درخواست خدمت (`mode`) و صافی حالت در ثبت محموله‌ها نبود؛ رجیستری ارائه‌دهنده فقط نوع‌های خدمت را داشت و دسته‌های خطوط، فورواردر، انبار، بندر، خدمات تخصصی و فیلدهای اختصاصی هر دسته را نمی‌شناخت؛ پروفایل عمومی ارائه‌دهنده‌ای با allow-list و بی‌تماس وجود نداشت.

### پیاده‌سازی (Code)

- `server/providers.js`: `MODES = ["road","sea","rail","air"]`؛ `CATEGORY_FIELDS` برای هشت دسته (`shipping_line` با `vessels`/`routes`/`ports`/`imo`؛ `forwarder` با `modes`/`routes`/`network`؛ `warehouse` با `city`/`capacity`/`palletCapacity`/`cold`/`hazmat`؛ `port` با `portCode`/`terminal`/`berths`/`storageArea`؛ `customs` با `offices`/`brokerageZones`؛ `inspection` با `standards`/`laboratories`/`scope`؛ `insurance` با `coverages`/`maxCover`/`currency`؛ `specialized` با `scope`/`equipment`) و `detailsOf` — فیلد هر دسته فقط از نوع‌های خود ارائه‌دهنده، مقدار زیر قاعده (حالت از چهار، کد UN/LOCODE، عدد مثبت، بولین، ارز سه‌حرفی، فهرست/متن)؛ فیلد یا مقدار نامعتبر ۴۰۰ پیش از ساخت رکورد؛ `view` با `details`؛ `publicView`/`publicRead` (allow-list: `id`, `name`, `country`, `kinds`, `rating`, `licence{validUntil,expired}`, `details`؛ بی `contact`، ایمیل، تلفن، شمارهٔ مجوز، `createdBy` و `history`)؛ `listProviders(who, input, allowed)` با صافی `kind`/`country`/`mode` (نوع یا حالت ناشناخته ۴۰۰).
- `server/services.js`: `MODES = providers.MODES`؛ نوع‌های `shipping_line`/`forwarder`/`warehouse`/`port`/`specialized` در `KINDS` (و نگاشت `CATEGORY` برای هزینهٔ تأییدشده)؛ `mode` روی درخواست خدمت — از نوع بار (`freight_sea` → `sea`) یا خواستهٔ صریح، نامعتبر ۴۰۰؛ `view` و متن پیام با `mode`.
- `server/logistics.js`: صافی `mode` در `list` (یکی از چهار، ناشناخته ۴۰۰) و پاسخ با `filters`.
- `server/store.js`: `providerList` با صافی و `services.KINDS`، و `providerPublic` (بی‌نشست).
- `server/index.js`: `GET /api/providers` با صافی `kind`/`country`/`mode`؛ `GET /api/public/provider` (فقط GET، بدون نشست، پاسخ ۴۰۰/۴۰۴ در جای خود).

### آزمون‌ها (Test)

- `tools/selftest.js` (شش بررسی تازه): حالت‌های چهارگانهٔ درخواست خدمت و رد حالت نامعتبر، حالت‌های چهارگانهٔ محموله و صافی ثبت، پذیرش هشت دسته با فیلدهای خود، رد فیلد/مقدار بیرون قاعده بی‌ساخت رکورد، صافی رجیستری با kind/کشور/حالت و رد نامعتبر، پروفایل عمومی allow-list و صافی آن.
- `tools/http-test.js` (پنج بررسی تازه): در Stage B — فیلدها و رد نامعتبر دسته‌ها، صافی رجیستری با kind/کشور/حالت، پروفایل عمومی بی‌تماس، حالت درخواست خدمت؛ در فهرست‌ها (`ownerListsTest`) — صافی `?mode=` در ثبت محموله‌ها و رد حالت نامعتبر.
- `tools/stage-b-pg-flow-test.js` **۱۰۵** (دو بررسی تازه): ثبت دستهٔ `forwarder` با فیلدهایش در `meta` زیر `irx:provider:<id>` و صافی `kind`/`country`/`mode` پیش از Restart؛ بازخوانی دسته و پروفایل عمومی بی‌تماس پس از **Restart واقعی**.
- `tools/browser-test.js` ۴۳۵ (بی‌تغییر).

### CI

- `d5601b5` (job `157558258249`) **failure**: متغیر محلی `mode` در `services.create` تابع `mode()` همان پرونده را سایه انداخته بود و هر ساخت درخواست خدمت «mode is not a function» می‌داد (`store-test`، `http-test`، `stage-b-pg`).
- `ac8ae69`: آن را `travel` نامید؛ job `157563038417` (run `51033429885`) **success** (1m 59s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۵، `browser-test` ۴۳۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,457,858 بایت (ID `17536995473`، SHA256 `c4237c143fce5964162b997750d533c2df57d2989d388fdc5489ccc5e682440b`).

### جدول ۳۲۱

**۲۷۰ کامل (۸۴٫۱٪)، ۳۶ جزئی (۱۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی گردشده ۹۹٫۹). ردیف‌های تغییرکرده: **۵۳–۶۴، ۱۴۸ و ۱۵۰** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۴۸ ردیف** (۲۴+۹+۶+۹)؛ S3 دو ردیف (۶۷ و ۱۵۲) ماند. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۸. دور ۷۷ — درخواست خارج کاتالوگ و ارجاع خدمت از معامله/پرونده (ردیف‌های ۶۷ و ۱۵۲)

### انتخاب مجموعه و دلیل آن

دو ردیف **۶۷ و ۱۵۲**: درخواست خارج از کاتالوگ به فرصت یا طرف وصل نمی‌شد و اعلان/سابقه/Audit نداشت؛ درخواست خدمت نیز از پرونده یا معامله ارجاع داده نمی‌شد و مالک پرونده/معامله آن را در Scope نمی‌خواند.

### پیاده‌سازی (Code)

- `server/catalogue.js` (جدید): فهرست محصولات کاتالوگ عمومی از `content.js` (انگلیسی و فارسی) یک‌بار خوانده می‌شود؛ `normal` (NFKC، حروف کوچک، فاصله‌های جمع‌شده)، `has(product)` (نام کوتاه‌تر از سه حرف بیرون، نام برابر یا دربرگیرنده در هر دو زبان)، `list` و `forget`.
- `server/actions.js`: `rfq-create` روی درخواست `catalogRef`/`catalogType` خالی و `catalogStatus` (`listed` در کاتالوگ، `outside` بیرون) می‌گذارد و در Audit `rfq.create` می‌آورد؛ `linkRfqCatalog` (صادرشده): پیوند به فرصت/طرف روی خود درخواست (`catalogRef`، `catalogType`، `catalogStatus: "linked"`، `catalogLinkedAt`، `catalogLinkedBy`)، تاریخ `history`، اعلان `normal` با `catalogRef`، `logBoth` و Audit `rfq.catalogLink` با `before`/`after`؛ درون‌کاتالوگ ۴۰۰، تکراری ۴۰۹، نوع بیرون `opportunity`/`party` ۴۰۰، پیوند تازه جای پیوند پیشین را می‌گیرد.
- `server/store.js`: `act` برای `rfq-catalog-link` مرجع را پیش از تغییر بررسی می‌کند — `catalogRef` خالی یا نوع نامعتبر ۴۰۰، فرصت با `acquisition.load` (نبود ۴۰۴)، طرف با `parties.find` (نبود ۴۰۴) — و نوع/مرجع حل‌شده را به نسخهٔ همگام کنش می‌دهد؛ `serviceCreate` بافت `{requests, deals}` را به `services.create` می‌رساند، `serviceList` سند را به `services.list`، `costFromService` سند را به `services.mine`.
- `server/db.js`: پیوند کاتالوگ هر RFQ در `meta` زیر `irx:rfqcatalog:<id>` در همان تراکنش ردیف نوشته می‌شود (شامل `catalogRef`/`catalogType`/`catalogStatus`/`catalogLinkedAt`/`catalogLinkedBy`/`history`)، با پاک‌شدن کلید کهنه و بازخوانی در `read`.
- `server/scope.js`: `rfq-catalog-link` برای حساب بدون `records:all` مجاز است اگر درخواست `ownerId` نداشته باشد (فرم عمومی) وگرنه فقط مالک همان ردیف.
- `server/services.js`: `dealId` روی درخواست (۴۰۴ ناموجود، ۴۰۳ معاملهٔ حساب دیگر، ۴۰۰ پروندهٔ دیگر)، پر شدن `requestId` از `deal.requestId`، `view.dealId`، Audit با `dealId`/`requestId` و یادداشت `history`؛ `mine(who, record, doc)` خواندن مالک پرونده/معامله را از روی `ownerId` دو فهرست می‌دهد و `list(who, doc)` آن را به کار می‌برد؛ حساب بدون نماینده می‌تواند از پرونده یا معاملهٔ خودش ارجاع دهد.
- `server/index.js`: پاسخ `/api/action` کد وضعیت `result.status` را نگه می‌دارد (۴۰۴ برای مرجع ناموجود، در کنار ۴۰۳/۴۰۹/۵۰۳/۴۰۰).

### آزمون‌ها (Test)

- `tools/selftest.js` (شانزده بررسی تازه): کاتالوگ و نرمال‌سازی؛ `listed`/`outside`؛ رد پیوند درون‌کاتالوگ، مرجع خالی، درخواست ناشناس و نوع نادرست؛ پیوند به طرف با اعلان/تاریخ/Audit؛ تکراری ۴۰۹؛ پیوند به فرصت و جانشینی؛ ارجاع خدمت از معامله (۴۰۴/۴۰۳/۴۰۰، پر شدن `requestId`، Audit) و از پرونده؛ حساب بدون نماینده؛ خواندن مالک پرونده/معامله و رد حساب دیگر.
- `tools/http-test.js` (دوازده بررسی تازه در `stageBTest`): درخواست خارج کاتالوگ و درون‌کاتالوگ، رد پیوندها (۴۰۰/۴۰۴/۴۰۹)، پیوند به طرف با اعلان و Audit، بازخوانی در `/api/state` و `/api/audit`، پیوند به فرصت؛ ارجاع خدمت از معامله با ۴۰۴/۴۰۳/۴۰۰ و خواندن مالک/رد حساب دیگر.
- `tools/stage-b-pg-flow-test.js` **۱۰۹** (چهار بررسی تازه): پیوند RFQ در `meta` زیر `irx:rfqcatalog:<id>` و خط Audit `rfq.catalogLink` پیش از Restart؛ ارجاع خدمت از معامله با `irx:svc:<id>` و Audit `service.create`؛ بازخوانی پیوند/اعلان و ارجاع خدمت پس از **Restart واقعی** و خواندن حساب مالک معامله.
- `tools/browser-test.js` ۴۳۵ (بی‌تغییر) و `tools/firefox-test.js` ۹۲ (بی‌تغییر).

### CI

- `dfc77ae` (job `157593905409`) **failure**: فقط در pg-flow سه بررسی سرخ شد — بررسی پیوند `catalogStatus` را از پاسخ می‌خواند و پاسخ `status: "linked"` دارد؛ و پذیرش دعوت حساب از نشانی‌ای که سهمیهٔ ۱۰تایی فرم عمومی/دستیار را پر کرده بود ۴۲۹ گرفت.
- `fc6fd68`: بررسی را روی `status` گذاشت و دعوت/پذیرش/ورود حساب را از نشانی خودش (`198.51.100.77`) فرستاد؛ job `157602984097` (run `51045167081`) **success** (1m 48s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۰۹، `browser-test` ۴۳۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,458,610 بایت (ID `17540962093`، SHA256 `3295d462e30da84286160d2d3d5a0d89cac139158eba37c894e4491f5a2ec79a`).

### جدول ۳۲۱

**۲۷۲ کامل (۸۴٫۷٪)، ۳۴ جزئی (۱۰٫۶٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۶۷ و ۱۵۲** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۴۶ ردیف** (۲۲+۹+۶+۹)؛ S3 کامل شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۶۹. دور ۷۸ — صندوق ورودی واحد و کانال‌های مجاز (ردیف‌های ۱۶۸ و ۱۶۹)

### انتخاب مجموعه و دلیل آن

دو ردیف **۱۶۸ و ۱۶۹**: تیکت‌ها، پیام‌ها و مذاکره‌ها در سه صفحه جدا بودند و صندوق واحد حسابی نبود؛ و ارسال پیام و اعلان هر کانالی را می‌پذیرفت و کانال‌های مجاز را بررسی نمی‌کرد.

### پیاده‌سازی (Code)

- `server/inbox.js` (جدید، ۱۴۷ سطر): `CHANNELS = outbox.CHANNELS`؛ `STATUSES = ["open", "answered", "closed", "unread", "read", "held"]`؛ `read(input)` کانال و وضعیت را می‌سنجد (بیرون فهرست ۴۰۰ با نام فهرست‌ها)؛ ردیف تیکت (`kind: "ticket"`، کانال از رکورد و بی‌کانال `internal`، وضعیت `open/answered/closed`)، ردیف پیام (`kind: "message"`، کانال از پیام ← ردیف صندوق خروجی همان `messageId` ← `internal`، وضعیت `held` وقتی `held` است وگرنه `read`/`unread`)، ردیف مذاکره (`kind: "negotiation"`، کانال از آخرین رویداد و بی‌آن `internal`، وضعیت `open/closed`)؛ فیلتر کانال/وضعیت و هر دو با هم؛ مرتب‌سازی `at` نزولی؛ شمارش `{total, tickets, messages, negotiations}`؛ پاسخ `{ok:true, storage, channels, statuses, filters, counts, items}`.
- `server/outbox.js`: فهرست مجاز `CHANNELS = ["email", "telegram", "instagram", "whatsapp", "internal"]`؛ `server/negotiations.js` و `server/inbox.js` همان را از `outbox.CHANNELS` می‌خوانند.
- `server/store.js`: `inboxRead({who, channel, status})` — `tickets.list({who})`، `scope.visible(who, "messages", doc.messages)`، `negotiations.read({who})`، سپس `inbox.read` با `outbox`، فیلترها و `storage: mode`؛ صادر شد (`inboxRead`).
- `server/actions.js`: `alert-create` کانال را پیش از نوشتن می‌سنجد (`fail("the channel is one of: ...")`)، روی رکورد می‌نویسد و `{ok:true, id, channel}` برمی‌گرداند؛ `message-create` همان سنجش را دارد، کانال را روی پیام می‌نویسد و `after.channel` را در Audit می‌آورد؛ اعلان‌های RFQ و پیوند کاتالوگ `channel:"internal"` گرفتند.
- `server/db.js`: `ALERT_META_PREFIX = "irx:alertmeta:"`؛ نوشتن `{channel}` هر اعلان زیر `irx:alertmeta:<id>` در همان تراکنش با پاک‌شدن کلید کهنه؛ `readAlertMeta` و بازخوانی کانال در `read`.
- `server/store.js`: `incoming()` پیام تلگرام را با `channel:"telegram"` می‌سازد؛ `send` بی‌کانال همان `telegram` را نگه می‌دارد تا رفتار پیشین `outbox.queue` دست‌نخورده بماند.
- `server/rbac.js`: `["GET", "/api/inbox", "message:read"]`.
- `server/index.js`: مسیر `GET /api/inbox` — ۴۰۵، ۴۰۱، `refuses(req, res, "message:read")`، `store.inboxRead({who: personOf(req), channel, status})`، پاسخ `listed.ok ? 200 : (listed.status || 400)`، ۵۰۰ «the inbox could not be read».
- `irx-command.html`: برچسب‌های `inbox`/`inboxLoad` و `ICON.inbox`؛ `VIEWS.inbox` (فرم صافی با `#inboxChannelIn`/`#inboxStatusIn`، دکمهٔ `data-room-act="inbox-load"`، شمارش، جدول، متن‌های خالی دوزبانه)؛ `#msgChannel` در فرم ارسال پیام و کانال در بدن درخواست (پیش‌فرض telegram)؛ ترتیب کانال‌های مذاکره؛ `wireRooms` نمای `inbox` و هندلر `inboxFilterForm`.

### آزمون‌ها (Test)

- `tools/selftest.js` (۱۰ بررسی تازه): یک‌سانی فهرست کانال‌ها در صندوق خروجی، مذاکره و صندوق ورودی؛ رد پیام با کانال «fax» بی‌نوشتن؛ پیام «Email» با کانال روی پیام و ردیف صندوق خروجی و Audit؛ پیام بی‌کانال `internal`؛ رد اعلان «pigeon»؛ اعلان «Instagram» با کانال؛ اعلان بی‌کانال `internal`؛ پیوستن ۷ ردیف با ترتیب تازه‌ترین‌اول و کانال/وضعیت درست؛ صافی‌ها (telegram ۲، email ۱، internal ۳، open `TCK-1,NEG-1`، closed `TCK-2,NEG-2`، held `MSG-3`، unread `MSG-1`، whatsapp+open `NEG-1`) و رد ۴۰۰ کانال/وضعیت بیرون فهرست.
- `tools/http-test.js` (۸ بررسی تازه در `stageBTest`): نیاز به نشست (۴۰۱)؛ رد ۴۰۰ پیام/کنش/اعلان با کانال بیرون فهرست؛ ساخت پیام whatsapp، اعلان instagram، تیکت، درخواست تأمین‌کننده و مذاکره با پیام ایمیل؛ کانال در `/api/state` و ردیف صندوق خروجی؛ پیوستن تیکت/پیام/مذاکره در صندوق B با کانال و وضعیت؛ خالی‌بودن صندوق C و خواندن مالک؛ صافی‌ها و رد ۴۰۰؛ بسته‌شدن تیکت و رفتن آن از صافی open به closed با کانال `internal`.
- `tools/stage-b-pg-flow-test.js` **۱۱۳** (۴ بررسی تازه): رد ۴۰۰ کانال بیرون فهرست پیش از Restart؛ نوشتن تیکت، پیام ایمیل و اعلان اینستاگرام با `meta` (`irx:ticket:<id>`، `irx:alertmeta:<id>` شامل «instagram»، `irx:msgreview:<id>` شامل «email») و پیوستن صندوق پیش از Restart؛ و پس از **Restart واقعی** روی PostgreSQL: پیوستن همان تیکت/پیام/مذاکره با کانال/وضعیت، صافی email، رد ۴۰۰ `fax` و کانال اعلان `instagram` از `/api/state`.
- `tools/browser-test.js` **۴۴۵** (۱۰ بررسی تازه در دو اندازه — ۲ ردیف نمای `inbox` + ۴ بررسی در هر اندازه): ردیف `inbox` در فهرست نماها؛ `inboxPick` مقدارهای `#inboxChannelIn` و `#inboxStatusIn`؛ خواندن صندوق از سرور با ردیف تیکت، بی‌خطا و بی‌سرریز؛ فیلتر telegram که پیام را نگه می‌دارد و email که می‌اندازد (متن «No line matches the filter.»/«هیچ ردیفی»)؛ برگشت صافی به خالی؛ برگشت به فارسی و دیده‌شدن «صندوق ورودی»؛ برگشت به انگلیسی.
- `tools/firefox-test.js` ۹۲ (بی‌تغییر).

### CI

- `58538d1` (job `157688678929`، run `51070242832`) **success** (1m 57s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۱۳، `browser-test` ۴۴۵، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,460,014 بایت (ID `17551639679`، SHA256 `fd201d1cbfcaa55457212c616b0809ba6321e3ad30dd28c135d446a3c1b19db3`).
- `f36b877` (job `157697293359`، run `51072752049`) **failure** فقط در گام «Stage B browser suite»: «Chrome did not open its debugging port … Failed to connect to the bus: Could not parse server address» — اشکال راه‌اندازی Chrome در runner؛ همهٔ گام‌های پیشین (Stage A، outbox، offline، pg، backup، pg-flow **۱۱۳**) و Firefox **۹۲** سبز بودند.
- `fcca8e6` (job `157699071944`، run `51073272718`) **success** (2m 04s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۱۳، `browser-test` **۴۴۵**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,460,667 بایت (ID `17552659108`، SHA256 `dcc6ae04b1730d816bea5abbee54203af7e654046719e4a6829a0ba309608a8c`).

### جدول ۳۲۱

**۲۷۴ کامل (۸۵٫۴٪)، ۳۲ جزئی (۱۰٫۰٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۶۸ و ۱۶۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۴۴ ردیف** (۲۰+۹+۶+۹)؛ S5 از ۱۱ به ۹ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۰. دور ۷۹ — ابزارهای پرونده، تحلیل بازار و وضعیت معرفی (ردیف‌های ۱۹۵، ۱۹۶، ۲۰۱ و ۲۰۴)

### انتخاب مجموعه و دلیل آن

چهار ردیف: ابزارهای یک پرونده (جست‌وجو، تطبیق، ترجمه و قرارداد) در صفحه‌های پراکنده بودند و به `caseId` و Scope و Audit وصل نبودند؛ تحلیل تجمعی بازدید/استعلام/درخواست/بازار بدون هویت نبود؛ و نمای وضعیت نمایندگان و معرفی‌های تأییدشده نبود.

### پیاده‌سازی (Code)

- `server/casetools.js` (جدید، ۳۱۷ سطر): `TOOLS = search, match, translate, contract`، `LANG = fa, en`، `KEEP = 20`؛ `open(input, who)` پرونده را با `caseId` می‌یابد (`scope.mine` برای مالکیت، ۴۰۰ بی‌`caseId`، ۴۰۴ ناشناس، ۴۰۳ حساب دیگر با `records:own`)، ابزارها و `scope: all/own` و `may.contract` را می‌دهد؛ `run` ابزار بیرون چهار را ۴۰۰ می‌کند؛ `search` واژه‌ها را در رجیستری شرکت‌ها و کاتالوگ با `overlap` (واژهٔ چهارحرفی پیشوندی، آستانهٔ ۰٫۵، `KEEP` ۲۰، بی‌واژه ۴۰۰) می‌خواند و انتخاب نمی‌کند؛ `match` همان `matching.rank` را با دلایل می‌دهد؛ `translate` واژه‌نامهٔ آزاد `meetings.translate` را (fa/en، بی‌زبان ۴۰۰)؛ `contract` با `writer` (`doc:write` یا `records:write`+`records:own`)، `supplierId` نام‌برده یا تنها تأمین‌کنندهٔ فعال پرونده (بی‌تأمین‌کننده ۴۰۰، چندتأمین‌کننده ۴۰۰ با نام‌بردن `supplierId`)، و مبلغ/ارز پیش‌فرض آخرین پیشنهاد همان تأمین‌کننده از فهرست پیشنهادهای سند (`body.offers` با صافی `requestId`/`supplierId`، یا `record.offers` قدیمی)؛ عنوان پیش‌فرض «Contract — code product»؛ هر اجرا خط Audit `case.tool` با `recordTable:"requests"`، `recordId` پرونده، `requestId`، `source:"tools"`، `after.tool` و `note` می‌سازد؛ `summary` فقط خلاصهٔ پرونده را می‌دهد.
- `server/analytics.js` (جدید، ۱۳۹ سطر): `GROUP = country, product, path`، `KEEP = 200`؛ `report(input)` فقط فهرست‌های `published` با بازدید/استعلام خودشان و همهٔ درخواست‌ها را با `taxonomy.of/matches/filter` گروه می‌کند؛ صافی کشور/کالا/مسیر و مسیر بیرون چهار ۴۰۰ «the trade path is one of: …»؛ بازارهای رجیستری مالک (`markets.every()`) با صافی کشور/مسیر، حالت باز/بسته و جمع هر گروه؛ پاسخ `{ok:true, anonymous:true, groupBy, rows, total, markets, filters, note}` بی‌شناسهٔ خریدار، تأمین‌کننده، مالک، حساب یا فهرست.
- `server/repstatus.js` (جدید، ۱۲۶ سطر): `STATUSES = registered, under_review, approved, active, suspended, inactive`، `SIDES = buyer, supplier, service`، `KEEP = 100`؛ `report(input)` شبکه را با `network.by`/`active`/`suspended`، معرفی‌های تأییدشدهٔ مالک (`introductions` با repId/side/dealId/minor/currency/state/approvedAt، `introductionsBy {total,payable,buyer,supplier,service,minor}`) و `gaps` می‌دهد؛ نماینده فقط ردیف و معرفی‌های خود را می‌بیند (`full:false`، `repId`) و نماینده‌ای که در شبکهٔ خواننده نیست در `gaps` نام‌برده می‌شود، نه شمرده؛ هیچ پرداختی انجام یا وعده داده نمی‌شود.
- `server/rbac.js`: مسیرهای `["GET", "/api/tools", "state:read"]`، `["POST", "/api/tools", "records:write"]`، `["GET", "/api/analytics", "state:read"]` و `["GET", "/api/rep-status", "rep:read"]`.
- `server/store.js`: `caseToolOpen`/`caseToolRun` — `caseToolRun` پرونده‌ها، پیشنهادها (`shared.offers`) و معامله‌ها را از `snapshot()` می‌دهد، برای جست‌وجو و تطبیق `parties.list({role:"system"})` (خوانندهٔ داخلی بی‌تماس) و `catalogue.list()`، برای قرارداد `contracts.create` را با `cases`/`deals` صدا می‌زند و خط `contract.create` در پایگاه داده یک‌بار (در تراکنش خود اتاق قرارداد) و در حافظه نیز در ردّ این فرایند نوشته می‌شود؛ خط‌های `case.tool` با `recordEvent`؛ `analyticsRead` فهرست‌های منتشرشده (`listings.everyListing()`) و درخواست‌ها و بازارها (`markets.every()`) را به `analytics.report` می‌دهد؛ `repStatusRead` با `reps.list(who)` و `collections.allApprovals()` (بی‌`withheld` مهر) `repstatus.report` را با `full` و `repId` صدا می‌زند؛ هر سه با `guarded` در جایی که می‌نویسند.
- `server/index.js`: مسیرهای `/api/tools` (۴۰۵/۴۰۱/۴۰۳/۴۰۰/۴۰۴/۵۰۰ «the case tool could not be run»)، `/api/rep-status` (۴۰۵/۴۰۱/۴۰۳/۵۰۰) و `/api/analytics` (۴۰۵/۴۰۱/۴۰۳/۴۰۰/۵۰۰) با `reads`/`authorized`/`refuses`.
- `irx-command.html`: برچسب‌های دوزبانه در `MORE.en`/`MORE.fa`؛ `ICON.tools`/`ICON.analytics`/`ICON.repStatus`؛ `tools` در `gRfq` و `analytics`/`repStatus` در `gReports`؛ `VIEWS.tools` (فرم‌های `toolsOpenForm`/`toolsRunForm`، `#toolsCaseIn`/`#toolsToolIn`/`#toolsQueryIn`/`#toolsTextIn`/`#toolsSupplierIn`، جدول‌های نتیجه)، `VIEWS.analytics` (`anaFilterForm`، `#anaCountryIn`/`#anaProductIn`/`#anaPathIn`، بردهای شمارش، جدول‌های بازار و گروه)، `VIEWS.repStatus` (`repStatusForm`، بردهای شبکه/معرفی‌ها)؛ `analyticsUrl()` و هندلرهای فرم‌ها در `wireRooms`؛ CSS `.field select { width:100%; min-width:0; max-width:100%; }` و `.calcgrid .field { min-width:0; }`.
- `irx-portal.html`: برچسب‌های دوزبانه؛ چهار دکمهٔ ابزار روی کارت پروندهٔ پیگیری در `followupsBlock` (`data-case-tool`، `data-tool-out`)؛ `wireCaseTools()` که `/api/tools` را با `caseId` و ابزار می‌خواند و پاسخ سرور را کنار کارت می‌نویسد.
- `irx-reps.html`: بخش «وضعیت نمایندگان و معرفی‌ها» (`#statusBox`، `#statusLoad`)، `renderStatus()`، `state.status`، `ask("/api/rep-status")` در `load()`.

### آزمون‌ها (Test)

- `tools/selftest.js` (۲۷ بررسی تازه): `open` (بی‌`caseId` ۴۰۰، ناشناس ۴۰۴، حساب دیگر ۴۰۳، صاحب پرونده `scope:"own"` و `may.contract`، مالک `scope:"all"`)؛ جست‌وجو (بی‌واژه ۴۰۰، امتیاز ۱ و ۰٫۵ با خط Audit `case.tool`)، ابزار بیرون چهار ۴۰۰؛ تطبیق با دلایل؛ ترجمه (زبان بیرون ۴۰۰، واژه‌نامه با شمار واژه‌ها)؛ قرارداد (نقش بی‌سند ۴۰۳، پروندهٔ بی‌تأمین‌کننده ۴۰۰، پیش‌نویس با تنها تأمین‌کننده و آخرین پیشنهاد، خواندن پیشنهادها از فهرست سند با صافی `requestId`/`supplierId`، چندتأمین‌کننده ۴۰۰)؛ تحلیل (مسیر بیرون چهار ۴۰۰، شمارش فقط فهرست‌های منتشرشده، بردهای بازار با حالت باز/بسته، بی‌شناسه‌بودن پاسخ، صافی کشور/کالا/مسیر)؛ وضعیت نمایندگان (شبکه بر پایهٔ وضعیت، معرفی‌ها و سهم تأییدشده و `gaps`، خواندن نماینده فقط از ردیف و معرفی‌های خودش)؛ بررسی ایستا (مسیرها و حق‌ها در `rbac`، مسیرهای `index`، صادرات `store`، رشته‌های صفحه‌های فرمان/درگاه/نمایندگان).
- `tools/http-test.js` (۹ بررسی تازه در `stageBTest`): نیاز به نشست (۴۰۱)؛ بازکردن ابزار روی پروندهٔ حساب خود و رد پروندهٔ بی‌نام/ناشناس/حساب دیگر (۴۰۰/۴۰۴/۴۰۳)؛ ابزار بیرون چهار ۴۰۰ و دیگری ۴۰۳؛ جست‌وجو و تطبیق و ترجمه با دلایل و واژه‌نامه؛ پیش‌نویس قرارداد و رد پروندهٔ بی‌تأمین‌کننده و تأمین‌کنندهٔ بیرون پرونده؛ خط‌های `case.tool` و `contract.create` در Audit و بی‌خط‌بودن اجرای ردشدهٔ حساب دیگر؛ تحلیل با شمارش فهرست منتشرشده و استعلام و بازار و بی‌شناسه‌بودن؛ وضعیت مالک؛ وضعیت نماینده (فقط خود)؛ وضعیت نمایندهٔ تعلیق‌شده با `withheld`.
- `tools/stage-b-pg-flow-test.js` **۱۱۷** (۴ بررسی تازه): ابزارها روی پرونده در پایگاه داده (جست‌وجو/تطبیق/ترجمه/قرارداد پیش‌نویس با `meta` زیر `irx:contract:<id>` و خط `case.tool` در `audit_event` و `contract.create`)؛ وضعیت نمایندگان و معرفی تأییدشده و تحلیل فهرست/بازدید/پرونده پیش از Restart؛ و پس از **Restart واقعی** روی PostgreSQL: ابزارها و قرارداد پیش‌نویس و وضعیت نمایندهٔ خود و خط‌های Audit، و تحلیل با شمارش فهرست منتشرشده و بازدید و پروندهٔ خریدار بی‌هویت.
- `tools/browser-test.js` **۴۶۳** (۱۸ بررسی تازه): سه ردیف نمای تازه (`tools`، `analytics`، `repStatus`) در فهرست اتاق‌ها؛ بررسی‌های اختصاصی در تلفن و دسکتاپ (بازکردن ابزار روی پرونده و اجرای جست‌وجو و خط Audit؛ خواندن تحلیل؛ خواندن وضعیت شبکه/معرفی‌ها؛ بی‌خطا و بی‌سرریز)؛ و دکمهٔ ابزار روی کارت پروندهٔ خریدار در درگاه با پاسخ سرور.
- `tools/firefox-test.js` ۹۲ (بی‌تغییر).

### CI

- اجرای اول `cad778e` (job `157800720310`، run `51102393867`) **failure** (2m 01s): در `stage-b-pg-flow-test` چهار بررسی و در `browser-test` یک بررسی سرخ شد — پذیرش دو حساب تازه در pg-flow به سقف ۱۰ درخواست یک نشانی در ساعت رسیده بود (`x-forwarded-for` جدا برای هر حساب)، مبلغ پیش‌فرض قرارداد از فهرست واقعی پیشنهادهای سند خوانده نمی‌شد (`shared.offers` با صافی `requestId`/`supplierId` و آزمون تازه در `selftest`)، و در مرورگر سرریز افقی نمای ابزارها در تلفن (`bodyW` ۴۵۴ در برابر ۴۳۰؛ بستن پهنای `select` به خانهٔ خود).
- `0cd32a4` (job `157819975923`، run `51107861362`) **success** (1m 43s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۱۷، `browser-test` ۴۶۳، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,459,329 بایت (ID `17567647324`، SHA256 `e60a5a339c8fa2e8d79465655d8f8cae2a0e997cc9626e5d6e520f7eb4457f9f`).

### جدول ۳۲۱

**۲۷۸ کامل (۸۶٫۶٪)، ۲۸ جزئی (۸٫۷٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۱۹۵، ۱۹۶، ۲۰۱ و ۲۰۴** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۴۰ ردیف** (۱۶+۹+۶+۹)؛ S5 از ۹ به ۶ ردیف و S6 از ۱۱ به ۱۰ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۱. دور ۸۰ — رابط موبایل‌اول، ناوبری یکپارچه و یک داشبورد (ردیف‌های ۲۰۹، ۲۱۸، ۲۱۹، ۲۲۵ و ۲۲۶)

### انتخاب مجموعه و دلیل آن

پنج ردیف: سه داشبورد هم‌زمان سرو می‌شد (`irx.js`، `irx-board.html` و `irx-command.html`) و `irx-board.html` صفحه‌ای ثابت و بی‌پاسخ بود؛ ناوبری در تلفن همهٔ بخش‌ها را باز داشت؛ صفحه‌های مهم مالک سرریز افقی‌شان در تلفن آزموده نشده بود؛ و تغییر زبان/ظاهر بر فرم‌ها و جریان‌های مهم آزمودگی بصری نداشت.

### پیاده‌سازی (Code)

- `irx-board.html`: صفحهٔ «تغییر مسیر» به `irx-command.html` (همانند `irx.html`؛ `meta refresh` و پیوند) و هیچ پیوندی به دو داشبورد بازنشسته در صفحه‌های ریشه نیست.
- `irx-command.html`: گروه `gManagement` با نمای `mngTools` در آغاز `NAV`؛ `ICON.mngTools`؛ برچسب‌های دوزبانه در `MORE.en`/`MORE.fa` (`mngTools`، `mngToolsHint`، `mngScreens`، `mngTrade`، `mngCost`، `mngReps`، `mngAccounts`، `mngPortal`، `readiness`، `lstPathAll`، `ctrAccept`)؛ `VIEWS.mngTools` که همهٔ بخش‌ها را از همان `NAV` می‌خواند (`NAV.filter`، بی‌تکرار) و پنج میز مالک را در یک پنل می‌آورد؛ `VIEWS.dashboard` دو پنل اصلی را با کلاس `dash-main` نشان می‌کند؛ CSS `html[data-device="mobile"] .dash-wide/.dash-charts/.dash-comm/.dash-strip { display:none; }`؛ `.head { flex-wrap:wrap; }`؛ `groupOf`/`isPhoneLayout`/`closedGroup` در `renderNav` با `aria-expanded` روی دکمهٔ هر بخش، آغاز بستهٔ بخش‌ها در تلفن جز بخش صفحهٔ کنونی، و بسته‌شدن کشو با `hashchange`؛ جا‌به‌جایی `applyDevice()` پیش از `renderNav()` در `render()`.
- `irx-trade.html`، `irx-cost.html`، `irx-reps.html`: `.scroll { overflow-x:auto; }` و پیچیدن جدول‌ها در آن؛ `html,body{overflow-x:hidden;max-width:100%}` و `overflow-wrap:anywhere` روی خانه‌های جدول. `irx-accounts.html` و `irx-db.html`: `html, body { overflow-x:hidden; max-width:100%; }` و `overflow-wrap:anywhere`.

### آزمون‌ها (Test)

- `tools/selftest.js` (نوزده بررسی تازه): تغییر مسیر دو داشبورد و بی‌پیوندی به آن‌ها در همهٔ صفحه‌های ریشه؛ هستی داشبورد و مرکز ابزارها؛ دو پنل اصلی `dash-main`؛ پنهان‌شدن نمای گسترده در `data-device="mobile"`؛ `closedGroup`/`isPhoneLayout`/`aria-expanded` و بسته‌شدن کشو با `hashchange`؛ گروه `gManagement`؛ خواندن فرهنگ هر دو زبان از صفحه و آزمون هر واژهٔ `t("…")` و هر صفحه/گروه `NAV` در هر دو فرهنگ و برابری دو واژه‌نامه؛ `.scroll` و `overflow-x:hidden` در پنج صفحهٔ مالک.
- `tools/browser-test.js` **۵۱۰** (۴۷ بررسی تازه در `layoutScenario`، دو اندازه): ورود و یک داشبورد با دو پنل اصلی؛ نمای تلفن تنها دو پنل و نمای میز گسترده؛ بخش‌های بازشوی ناوبری با `aria-expanded` (آغاز بسته در تلفن، باز در میز)؛ کلید ظاهر خودکار/تلفن/لپ‌تاپ در هر دو اندازه و بازگشت خودکار؛ مرکز ابزارها پیش و پس از تغییر زبان؛ پیمایش هر ۶۱ نمای فرمان در هر دو زبان و هر دو اندازه (بی‌سرریز و با عنوان خود نه کلید خام)؛ دفترچهٔ افزودن خریدار در انگلیسی و فارسی با نام و میدان‌های نام‌دار؛ پنج صفحهٔ مهم مالک (`/irx-trade.html`، `/irx-cost.html`، `/irx-reps.html`، `/irx-accounts.html`، `/irx-db.html`) بی‌سرریز و با محتوا؛ و بی‌خطایی کنسول جز پاسخ ۵۰۳ مهاجرت در صفحهٔ پایگاه داده.
- `tools/http-test.js` ۹۹۵ (بی‌تغییر)، `tools/firefox-test.js` ۹۲ (بی‌تغییر)، `tools/stage-b-pg-flow-test.js` ۱۱۷ (بی‌تغییر).

### CI

- اجرای اول `04f7f6b` (job `157898159055`، run `51130063122`) **failure** (2m 48s): `selftest` دو واژهٔ کم‌شده (`lstPathAll`، `ctrAccept`)؛ `browser-test`: سرریز نمای «پیام‌ها» در تلفن (`bodyW` ۴۳۷ در برابر ۴۳۰)، عنوان خام `readiness`، نبود `<main>` در `/irx-db.html` و پاسخ ۵۰۳ `migration-status`؛ `388b091` (`.head` با `flex-wrap:wrap`، `readiness`، سنجش `main,.card`، فیلتر خطای ۵۰۳، نام‌بردن واژه‌های کم‌شده) و `342a86e` (`lstPathAll`، `ctrAccept`) اصلاح کردند.
- `342a86e` (job `157911470635`، run `51133879836`) **success** (2m 33s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۱۷، `browser-test` ۵۱۰، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۸ فایل 4,052,249 بایت (ID `17579550969`، SHA256 `b0521b9b2d95d6fefab2d832209a81deb577575e9072eb25c513031c4a595f7a`).

### جدول ۳۲۱

**۲۸۲ کامل (۸۷٫۹٪)، ۲۴ جزئی (۷٫۵٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۱۰۰٫۰. ردیف‌های تغییرکرده: **۲۰۹، ۲۱۸، ۲۱۹، ۲۲۵ و ۲۲۶** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۳۵ ردیف** (۱۲+۸+۶+۹)؛ S5 از ۶ به ۲ ردیف و دستهٔ ۲ از ۹ به ۸ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۲. دور ۸۱ — رجیستری و داشبورد نمایندگان، مرز معامله و کنترل معرفی (ردیف‌های ۸۳، ۹۱، ۹۵، ۹۶، ۹۷، ۱۱۰ و ۱۱۱)

### انتخاب مجموعه و دلیل آن

هفت ردیف: داشبورد نماینده (۸۳) و پیگیری فرصت‌ها/معرفی‌ها (۹۷) وجود نداشت و فهرست نمایندگان بی‌صافی و بی‌صفحه همهٔ شبکه را به هر حساب می‌داد؛ مرز «نماینده معامله را تغییر نمی‌دهد» (۹۵) در `scope.checkChange` نبود؛ کشور/حوزه به‌صورت دسته و صافی (۹۶، ۹۱) و کشور پیش از بریدن به دو حرف اعتبارسنجی نمی‌شد؛ کنترل معرفی تکراری/مالکیت و هم‌زمانی (۱۱۰) و ظرفیت تعداد زیاد نماینده (۱۱۱) آزموده نشده بود.

### پیاده‌سازی (Code)

- `server/reps.js`: `PAGE_SIZE = 20`، `PAGE_MAX = 100`، `DASH_KEEP = 50`؛ `visible`/`all`/`list` (صافی کشور دو حرفی وگرنه ۴۰۰ «the country is two letters: AE, TR…»، حوزه، وضعیت بیرون جاده ۴۰۰، جست‌وجو در نام/ایمیل/کشور/حوزه/محصولات، صفحه/سقف و پاسخ با `total`/`page`/`pages`/`limit`/`filters`/`withheld`)؛ کشور در `create` پیش از بریدن اعتبارسنجی می‌شود؛ `dashboard` (فقط `repId` خود نماینده؛ بی‌`repId` ۴۰۳ `records:own`، `repId` دیگر ۴۰۳، نقش `records:all` نام `repId` می‌خواهد ۴۰۰، ناشناس ۴۰۴، تعلیق/پایان `withheld`) با مشتریان (شرکت/مرحله/تأیید/ارزش)، مأموریت‌ها، فرصت‌ها از پرونده‌های مشتریان همان نماینده، معرفی‌های تأییدشده با سهم/سمت/طرف/تاریخ و `counts`.
- `server/index.js`: `GET /api/reps` با صافی/صفحه/سقف و ۲۰۰/۴۰۰؛ `/api/reps-summary` با `store.repAll`؛ مسیر تازهٔ `GET /api/rep-dashboard`؛ `/api/auth/me` اکنون `repId` نشست را برمی‌گرداند.
- `server/rbac.js`: `GET /api/rep-dashboard` با `rep:read`.
- `server/store.js`: `repAll`، `repDashboardRead`، `repStatusRead` با `reps.all`، `repAware` (فقط حسابی که `repId` او رکورد ثبت‌شدهٔ نماینده است نماینده است) و خط Audit `reward.conflict` در `collectionApprove`.
- `server/scope.js`: مرز معامله — `who.rep === true` برای `deal-create`/`deal-advance`/`deal-lost`/`deal-delete`/`deal-back` با ۴۰۳ `records:own` رد می‌شود: «a representative introduces and follows up; it does not change the deal»؛ مالک/مدیر/فروش شرکت بی‌نماینده دست‌نخورده.
- `server/collections.js`: `HOLD = "irx:rewardhold:"` و مجموعهٔ حافظه؛ `introKey` (شرکت در یک سمت یا معامله+سمت+نماینده)؛ `takeHold`/`dropHold` (`db.claimMeta`/`deleteMeta` روی PostgreSQL)؛ در `approveReward` کنترل تأییدهای پیشین (`allApprovals`): تکرار همان معامله+سمت+نماینده ۴۰۹ «already approved»، همان نماینده برای یک شرکت ۴۰۹ «already introduced by this representative»، نمایندهٔ دیگر ۴۰۹ مالکیت «already introduced by another representative»، دو نماینده در یک فهرست ۴۰۹؛ هم‌زمانی با گرفتن `approval:` و هر `intro:` تا یکی ۲۰۰ و دیگری ۴۰۹ `busy` و رهاسازی در `finally`.
- `irx-reps.html`: جعبهٔ صافی/جست‌وجو و صفحه (`repFilterCountry`/`repFilterRegion`/`repFilterStatus`/`repFilterQ`/`repFilterGo`/`repPagePrev`/`repPageNext`/`repPageInfo`)؛ `repsUrl`/`takeRepsPage`/`loadReps`؛ بخش «داشبورد من» (`#myDash`، `renderDash`)؛ `load()` داشبورد را فقط برای حساب دارای `repId` می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js`: بلوک تازهٔ قواعد نمایندگان و مرز معامله (صافی‌ها و ۴۰۰ کشور سه‌حرفی و وضعیت `sleeping`؛ صفحه/سقف و صافی نماینده که رکوردش را به دیگری باز نمی‌کند؛ داشبورد خود/دیگر/ناشناس/تعلیق؛ پنج کنش معامله برای نمایندهٔ رجیستری‌دار و بی‌نماینده؛ یکتایی/مالکیت معرفی و هم‌زمانی).
- `tools/http-test.js` **۱۰۱۷** (۲۲ بررسی تازه): صافی و ۴۰۰؛ داشبورد نمایندهٔ `dashRep` با مشتری `BUY-000002` (`quoted`، تأییدشده)، مأموریت، پرونده در فرصت‌ها، معرفی `DEAL-REP-DASH` با ۳۷۵ دلار و شمارش‌ها؛ نبودِ نمایندهٔ دیگر؛ ۴۰۳ دیگری و ۲۰۰/۴۰۰/۴۰۴ مالک؛ ۴۰۳ `deal-create`/`deal-advance`؛ ۴۰۹ تکرار و مالکیت؛ Audit `reward.conflict`؛ هم‌زمانی یکی ۲۰۰ یکی ۴۰۹؛ ده نمایندهٔ `HTTP Bulk` و صفحه‌های ۵/۵/۴، جست‌وجو، سقف ۱۰۰ و صفحهٔ پس از پایان؛ کشور `in` + حوزه `punjab` + وضعیت `registered`.
- `tools/stage-b-pg-flow-test.js` **۱۲۳** (۶ بررسی تازه در بلوک ۱۲e با Restart واقعی): رکورد/صافی/صفحه، داشبورد خود و ۴۰۳ دیگری، ۴۰۳ تغییر معامله با ردیف‌های `deals` دست‌نخورده، هم‌زمانی با یک ردیف `meta` و بی‌بگیر، ۴۰۹ تکرار، ۴۰۹ مالکیت و ردیف `reward.conflict` در `audit_event`.
- `tools/browser-test.js` **۵۸۴** (۷۴ بررسی تازه در `repsScenario`، تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800): ساخت دو نماینده از فرم صفحه، پیمودن مسیر تا `active`، واگذاری خریدار، صافی کشور/حوزه/وضعیت/جست‌وجو، ۴۰۰ `UAE` و بازگشت، ۲۴ نماینده و صفحه‌بندی ۲۰/۴ با `Prev`/`Next` بی‌سرریز، دعوت حساب نماینده برای `repId`، ورود در مرورگر و داشبورد خود، نبودِ دیگری، `GET /api/rep-dashboard` خود ۲۰۰ و دیگری ۴۰۳ و جست‌وجوی نام دیگری ۰، بی‌خطایی کنسول جز ۴۰۰ و ۴۰۳ عمدی.
- `tools/firefox-test.js` ۹۲ (بی‌تغییر)، `tools/outbox-test.js` ۱۵ و `tools/offline-test.js` ۱۴.

### CI

- اجرای اول `b6d5bad` (job `158007289892`، run `51161387389`) **failure** (2m 30s): `http-test` نام تکراری `stolen`؛ `stage-b-pg-flow` دو بررسی (اسکن تعارض معرفی از `collections.every()` دفترهای وصول می‌خواند نه تأییدها، و `text(country, 2)` کشور را پیش از اعتبارسنجی می‌بُرید)؛ `browser-test` (پاسخ ۴۰۰ `/api/rep-dashboard` برای مالک خطای کنسول بود، `UAE` هرگز ۴۰۰ نمی‌داد و نمایندهٔ تازه در صفحهٔ دوم فهرست بزرگ دیده نمی‌شد).
- `cb58ef9` (job `158018691300`، run `51164671332`) **failure** (2m 37s): `http-test` حساب شرکت آزمون دور ۶۶ با `repId` معامله را ۴۰۳ می‌گرفت و خریدار `BUY-000001` تکراری بود؛ `browser-test` دسکتاپ `accept` حساب نماینده به سقف ساعتی مشترک فرم‌های عمومی رسید (۴۲۹).
- `d29a18c` (job `158027601745`، run `51167239009`) **failure** (2m 11s): `http-test` حساب همان آزمون برای درخواست خدمت به `repId` نیاز دارد؛ مرز معامله به رجیستری گره خورد: تنها حسابی که `repId` او رکورد نماینده است نماینده است (`store.repAware`).
- `e4cb34b` (job `158031572559`، run `51168383250`) **success** (2m 30s): `selftest` ۱۰۹۶، `store-test` سبز، `http-test` ۱۰۱۷، `stage-a-gap` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۲۳، `browser-test` ۵۸۴، `firefox-test` ۹۲؛ artifact `browser-shots` ۳۲ فایل 4,972,313 بایت (ID `17594715400`، SHA256 `96a11ef0d8c9935d4860f133a1ddb56fd180ebcab77ddb8b970ad9d1efb9a373`).

### جدول ۳۲۱

**۲۸۹ کامل (۹۰٫۰٪)، ۱۷ جزئی (۵٫۳٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۸۳، ۹۱، ۹۵، ۹۶، ۹۷، ۱۱۰ و ۱۱۱** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۲۸ ردیف** (۵+۸+۶+۹)؛ S5 از ۲ به ۱ ردیف و S6 از ۱۰ به ۴ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۳. دور ۸۲ — کمپین و هزینهٔ بازاریابی نماینده، دعوت بازار محلی و نمایش عمومی فقط با نام مستعار (ردیف‌های ۱۴۴، ۲۴۲ و ۲۴۳)

### انتخاب مجموعه و دلیل آن

سه ردیف: ردیف ۱۴۴ (بازاریابی نماینده با هزینهٔ خود) — کمپین بازاریابی هر نماینده، هزینهٔ آن به‌عنوان هزینهٔ خود نماینده (نه هزینهٔ IRX)، جمع هر ارز به‌تنهایی و Audit وجود نداشت؛ ردیف ۲۴۲ (کمپین بازاریابی نماینده با نام مستعار) — معرفی و دعوت بازار محلی که نماینده فقط برای کشور خود می‌فرستد وجود نداشت؛ ردیف ۲۴۳ (بازاریابی نماینده با حفظ هویت) — نمایش عمومی دعوت باید فقط نام مستعار، کشور، حوزه، کالا، وضعیت و روز را نشان دهد و نام شرکت/تماس/ایمیل/تلفن/نماینده/عنوان کمپین را افشا نکند.

### پیاده‌سازی (Code)

- `server/repmarketing.js` (جدید، ۶۲۳ سطر): `PREFIX = "irx:repcampaign:"`، `INVITE_PREFIX = "irx:repinvite:"`، `KEEP_COSTS = 100`، `KEEP = 200`، `CHANNELS = event, referral, print, social, other`؛ `create` (عنوان ≥۳ حرف، کانال از پنج، کشور دو حرفی پیش از بریدن، `repId` از Scope، `status:"active"`، `borneBy:"representative"`، `costs:[]`؛ Audit `marketing.create` با `recordTable:"rep_campaigns"` و `source:"marketing"`)؛ `cost` (مبلغ صحیح مثبت در کمینهٔ یکا، ارز سه حرفی، روز واقعی `YYYY-MM-DD`، مرجع/یادداشت، تکراری ۴۰۹ `duplicate`، کمپین نمایندهٔ دیگر ۴۰۳ `records:own`، `totals` هر ارز جدا و دو ارز هرگز جمع نمی‌شوند، هیچ پرداخت/انتقالی انجام نمی‌شود؛ Audit `marketing.cost`)؛ `invite` (فقط کشور خود نماینده — بازاری دیگر ۴۰۳، مالک ۴۰۰؛ کمپین اختیاری همان نماینده ۴۰۳/۴۰۰ و موجود ۴۰۴؛ نام شرکت الزامی ≥۲؛ ایمیل معتبر؛ نام مستعار فقط نام کامل شرکت را برمی‌دارد، تماس مستقیم را با `showcase.redact` پاک می‌کند و بی‌محتوا به «Local company (<CC>)» می‌رسد؛ `status:"invited"`؛ `messageFor` متن دعوت بی‌تماس؛ Audit `marketing.invite` با `recordTable:"rep_invites"`)؛ `publicView` allow-list دقیقاً `{id, alias, country, region, product, status, at}` (بی company/contact/email/phone/repId/عنوان کمپین/یادداشت)؛ `publicRead` بی‌نشست با صافی کشور (دو حرفی وگرنه ۴۰۰) و کالا و فقط `invited`؛ `list` با Scope (`rep:read`؛ حساب نماینده فقط خودش، `repId` دیگری ۴۰۳ `records:own`، بی‌`repId` ۴۰۳؛ `records:all` نام `repId` می‌خواهد ۴۰۰ و ناشناس ۴۰۴؛ تعلیق/پایان `withheld` و فهرست خالی) و صافی کشور/کانال؛ رکورد و خط Audit در یک تراکنش (`db.writeMetaAudited`) و `load()` هر دو پیشوند را روی PostgreSQL از `meta` می‌خواند (`attach(pool)`/`forget()`).
- `server/store.js`: `repmarketing.attach(pool)` در `init` و `attach(null)` در حالت بی‌پایگاه داده؛ `repMarketingList`/`repMarketingCreate`/`repMarketingCost`/`repMarketingInvite` (با `guarded`) و `repMarketingPublic`؛ `marketingDone` خط Audit را در حالت حافظه در صف Audit همین فرایند می‌نویسد.
- `server/index.js`: مسیر `GET/POST /api/rep-marketing` — GET با `reads` و `rep:read`، POST با `records:write` برای `create`/`cost`/`invite` (کنش دیگر ۴۰۰، تکراری ۴۰۹، خطای ۵۰۰)؛ مسیر عمومی `GET /api/public/rep-invites` بی‌نشست (۴۰۵/۴۰۰/۵۰۰).
- `server/rbac.js`: `["GET", "/api/rep-marketing", "rep:read"]` و `["POST", "/api/rep-marketing", "records:write"]` (هیچ حق تازه‌ای به جدول نیامد).
- `irx-reps.html`: بخش «بازاریابی نماینده» (`#marketingBox`، `#myMarketing`) با سه فرم (`#createCampaign`، `#addCost`، `#createInvite`، `#mkRepId` برای مالک)؛ `renderMarketing()` (کمپین‌ها با هزینه‌ها، جمع هر ارز و «paid by the representative»، دعوت‌ها با نام مستعار/شرکت/تماس/کمپین و پیوند `/api/public/rep-invites`، حالت‌های خالی و withheld و خطا)؛ `load()` فهرست بازاریابی را فقط برای حساب دارای `repId` یا `records:all` می‌خواند؛ `renderDash` کشور دعوت را از کشور نماینده پیش‌پر می‌کند؛ برچسب‌ها دوزبانه.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۰۱** (چهار بررسی همگام: کانال‌ها، allow-list `publicView`، متن `messageFor`، مسیرها و رشته‌های ایستا؛ و بلوک ناهمگام قواعد: Scope، هزینهٔ تکراری و جمع ارزها، دعوت بازار محلی و نام مستعار، فهرست خود/دیگر/تعلیق، فهرست عمومی و صافی‌ها).
- `tools/http-test.js` **۱۰۲۵** (۸ بررسی تازه): کمپین مالک برای نمایندهٔ فعال و نماینده برای خود؛ حساب بی‌پیوند ۴۰۳ «not linked»؛ هزینه‌ها (اعشار/ارز/روز ۴۰۰، ارز خارجی ۴۰۳، تکرار ۴۰۹ `duplicate`، جمع‌های EUR ۳۰۰۰ و USD ۱۲۵۰۰ جدا)؛ دعوت‌ها (بی‌شرکت/ایمیل بد/کشور `UAE`/کشور دیگر ۴۰۳/مالک با کشور دیگر ۴۰۰/کمپین دیگر ۴۰۳/ناشناس ۴۰۴؛ دعوت معتبر ۲۰۰ با نام مستعار «HTTP Local Partner»؛ نام مستعار با تماس مستقیم → «Local company (AE)»)؛ فهرست‌ها (نماینده ۲/۲، دیگری ۴۰۳، غیرفعال خالی با `withheld`، مالک ۳ با صافی‌ها، عمومی بی‌نشست با allow-list)؛ Audit `marketing.create`/`marketing.cost`/`marketing.invite` در `/api/audit`.
- `tools/stage-b-pg-flow-test.js` **۱۲۷** (۲ بررسی پیش از Restart و ۲ بررسی در بلوک ۱۲f پس از Restart واقعی): خواندن همان کمپین/هزینه/دعوت از `meta`، کمپین و هزینهٔ ۱۲۰۰ یورو و دعوت «PG Gulf Local Partner» برای نمایندهٔ TR، Scope هر کدام (۴۰۳ دیگری، `all` مالک با `repId`)، فهرست عمومی هر دو کشور فقط با نام مستعار و allow-list، ردیف‌های `irx:repcampaign:%`/`irx:repinvite:%` در `meta` و ردیف‌های `marketing.create`/`marketing.cost`/`marketing.invite` در `audit_event`.
- `tools/browser-test.js` **۵۹۶** (۶ بررسی تازه در هر اندازه — `repsScenario` تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800): بخش بازاریابی باز با «no campaign yet»؛ ساخت کمپین از فرم؛ ثبت هزینه و نمایش «12500 USD» و مرجع؛ ثبت دعوت و نمایش نام مستعار و شرکت؛ فهرست عمومی `?country=<CC>` فقط نام مستعار و بی‌شرکت/ایمیل/تلفن/repId/عنوان؛ `GET /api/rep-marketing?repId=<دیگری>` ۴۰۳ `records:own`؛ بی‌خطایی کنسول جز ۴۰۰ و ۴۰۳ عمدی.
- `tools/firefox-test.js` ۹۲ (بی‌تغییر)، `tools/outbox-test.js` ۱۵ و `tools/offline-test.js` ۱۴.

### CI

- اجرای اول `bbcd321` (job `158096785593`، run `51187222340`) **failure** (2m 38s): `http-test` — نام مستعار «HTTP Local Partner» با برداشتن نام بی‌پسوند شرکت («HTTP Local») به «Partner» کوتاه می‌شد و «PG Local Partner»/«PG Gulf Local Partner» نیز؛ `stage-b-pg-flow` سه بررسی همان کوتاه‌شدن نام مستعار؛ `browser-test` سبز.
- `26f7813` (job `158100725927`، run `51188367978`) **failure** (2m 28s): نام مستعار فقط با نام کامل شرکت بریده می‌شود و `http-test` و مرورگر سبز شدند؛ `stage-b-pg-flow` یک بررسی: هزینهٔ ۱۲۰۰ یورویی مالک روی کمپین نماینده بی‌نام‌بردن `repId` ۴۰۰ گرفت و جمع یورو خالی ماند.
- `83b2f06` (job `158104831321`، run `51189564395`) **success** (2m 31s): Stage A — `selftest` ۱۱۰۱، `store-test` سبز، `http-test` ۱۰۲۵، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۲۷؛ `browser-test` ۵۹۶ (Chrome 159)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۴ فایل 5,435,698 بایت (ID `17603272424`، SHA256 `50d58f9e1821d09f8be9f877a982f844eb719eae02e772edb4c3a2c8e670633e`).

### جدول ۳۲۱

**۲۹۲ کامل (۹۱٫۰٪)، ۱۴ جزئی (۴٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۱۰۰٫۰. ردیف‌های تغییرکرده: **۱۴۴، ۲۴۲ و ۲۴۳** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۲۵ ردیف** (۵+۵+۶+۹)؛ دستهٔ ۲ از ۸ به ۵ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۴. دور ۸۳ — بنر صفحهٔ اصلی و دسته‌های خدمات حمل و هوا (ردیف‌های ۱۴۱، ۱۴۲ و ۲۴۰)

### انتخاب مجموعه و دلیل آن

سه ردیف: ردیف ۱۴۱ (تبلیغات و بنرهای صفحهٔ اصلی برای کالاها و خدمات) — رکورد بنر با جایگاه، روز شروع و پایان و مالک وجود نداشت؛ ردیف ۱۴۲ (تبلیغات خدمات حمل‌ونقل، هوایی و سایر خدمات مرتبط) — جایگاه‌های خدماتی و نمایش بنر در دسته‌های حمل و هوا نبود؛ ردیف ۲۴۰ (تبلیغات صفحهٔ اصلی برای معرفی کالاها و خدمات) — نمایش عمومی بنر در صفحهٔ اصلی با افشای محدود (بی‌مالک و بی‌یادداشت) و آزمون افشا وجود نداشت.

### پیاده‌سازی (Code)

- `server/banners.js` (جدید، ۳۰۸ سطر): `PREFIX = "irx:banner:"`، `KEEP = 200`، `PLACEMENTS = home, freight, air`؛ رکورد بنر با `id` (`BNR-`)، `title`، `placement`، `starts`، `ends`، `owner` (حساب مالک ثبت‌کننده)، `ownerRole`، `status` و `note` (خصوصی)؛ `create` فقط با مالک (نقش `owner`، وگرنه ۴۰۳ `state:read`)، عنوان ≥۳ حرف، جایگاه از سه، روز شروع و پایان واقعی `YYYY-MM-DD` و پایان نه پیش از شروع؛ `remove` فقط با مالک (ناشناس ۴۰۴ و بار دوم ۴۰۴) که رکورد و خط Audit را در یک تراکنش برمی‌دارد؛ `list` برای هر حساب واردشده با `state:read` و صافی جایگاه (بیرون سه ۴۰۰)؛ `publicRead` بی‌نشست با جایگاه الزامی و روز صریح یا امروز (UTC) — فقط بنرهای `active` همان جایگاه که `starts ≤ day ≤ ends`؛ `publicView` allow-list دقیقاً `{id, title, placement, starts, ends}` (بی `owner`، `status`، `note`)؛ Audit `banner.create`/`banner.remove` با `recordTable:"banners"` و `source:"banner"`؛ رکورد و خط Audit در `db.writeMetaAudited` و خواندن هر دو از `meta` روی PostgreSQL.
- `server/store.js`: `banners.attach(pool)` در `init` و `attach(null)` در حالت بی‌پایگاه داده؛ `bannerList`، `bannerCreate`/`bannerRemove` (با `guarded`)، `bannerPublicRead`، `bannerDone` برای صف Audit در حالت حافظه.
- `server/index.js`: مسیر `GET/POST /api/banners` (GET با `reads` و `state:read`؛ POST با `authorized`/`sameOrigin`/سقف نوشتن و کنش‌های `create`/`remove`، کنش دیگر ۴۰۰، حذف بی‌`id` ۴۰۰) و مسیر عمومی `GET /api/public/banners` بی‌نشست.
- `server/rbac.js`: `["GET", "/api/banners", "state:read"]` و `["POST", "/api/banners", "state:read"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: گروه تازهٔ `gMarketing` در `NAV` با نمای `banners`؛ `ICON.banners`؛ واژه‌های دوزبانه در هر دو فرهنگ؛ `VIEWS.banners` (جدول بنرها با جایگاه/روزها/وضعیت/مالک و دکمهٔ `bn-remove|`، فرم `#bannerForm` با `#bnTitle`/`#bnPlacement`/`#bnStarts`/`#bnEnds`/`#bnNote`)؛ `bn-load` و `bn-remove|` در `roomClick`؛ wire فرم در `wireRooms` برای نمای `banners`.
- `index.html` و `app.js` و `styles.css`: بخش «Advertisements» در صفحهٔ اصلی (`#adverts` با `data-banner-placement="home"`) و دو دستهٔ خدماتی `data-banner-cat="freight"`/`"air"` در نوار خدمات با جایگاه هر کدام؛ `loadBanners()` هر جایگاه را از `/api/public/banners?placement=…` می‌خواند و فقط واژه‌های عمومی را با برچسب «Advertisement» نشان می‌دهد؛ دسته یا بخشی که بنری ندارد پنهان می‌ماند؛ خطای شبکه صفحه را نمی‌شکند.

### آزمون‌ها (Test)

- `tools/selftest.js` (بلوک تازهٔ سه بررسی همگام: جایگاه‌ها، allow-list `publicView`، مسیرها و رشته‌های ایستای صفحه/برنامه؛ و بلوک ناهمگام قواعد: ثبت فقط با مالک، ۴۰۰ جایگاه/عنوان/روز/ترتیب، نمایش عمومی با پنجرهٔ روز و جایگاه، افشا، فهرست، برداشتن و ۴۰۴؛ خروجی چاپ‌شده ۱۱۰۴).
- `tools/http-test.js` **۱۰۲۹** (۴ بررسی تازه در `ownerListsTest`: ثبت مالک/۴۰۰/۴۰۳، نمایش عمومی با پنجرهٔ روز و allow-list و بی‌یادداشت/بی‌مالک، فهرست و Audit `banner.create`، برداشتن با ۴۰۳/۴۰۴ و Audit `banner.remove`).
- `tools/stage-b-pg-flow-test.js` **۱۳۰** (۳ بررسی تازه: ثبت بنر صفحهٔ اصلی و هوایی پیش از Restart، بازخوانی از `meta` و نمایش عمومی پس از Restart، برداشتن و ردیف‌های `audit_event`).
- `tools/browser-test.js` **۶۱۶** (۱۰ بررسی تازه در هر اندازه — `bannersScenario` تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800: ساخت بنر از فرم صفحهٔ فرمان، نمایش بنر صفحهٔ اصلی در بخش خودش و بنرهای حمل و هوا در دسته‌های خودشان، نبودِ بنر تاریخ‌گذشته و بنر آینده و یادداشت خصوصی، بی‌سرریز و بی‌خطای کنسول).
- `tools/firefox-test.js` ۹۲ (بی‌تغییر)، `tools/outbox-test.js` ۱۵ و `tools/offline-test.js` ۱۴.

### CI

- اجرای اول `0ccab4e` (job `158172647901`، run `51209600871`) **failure** (4m 56s): فرم بنر در نمای فرمان سیم‌کشی نشده بود (`wireRooms` نمای `banners` را صدا نمی‌زد) و مرورگر ۲۰ بررسی بنر را نیاورد؛ Stage A، PostgreSQL و pg-flow سبز بودند.
- `426ea4a` (job `158183611359`، run `51212866332`) **success** (2m 26s): `selftest` ۱۱۰۴، `store-test` سبز، `http-test` ۱۰۲۹، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۳۰؛ `browser-test` ۶۱۶ (Chrome 159)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۶ فایل 8,499,051 بایت (ID `17611579035`، SHA256 `bb5ad7de614f63b2a5938f2bb638412ac3f8a32380acd57aa1b60812a7b9baa1`).

### جدول ۳۲۱

**۲۹۵ کامل (۹۱٫۹٪)، ۱۱ جزئی (۳٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۱۴۱، ۱۴۲ و ۲۴۰** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۲۲ ردیف** (۵+۲+۶+۹)؛ دستهٔ ۲ از ۵ به ۲ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.



## ۷۵. دور ۸۴ — نردبان یکسان افشای مرحله‌ای و پوشش ضد دورزدن (ردیف‌های ۲۲۹ و ۲۳۰)

### انتخاب مجموعه و دلیل آن

دو ردیف وابستهٔ باقی‌ماندهٔ نقشه: ردیف ۲۲۹ (قواعد محرمانگی و افشای مرحله‌ای یکسان در همهٔ ماژول‌ها) — رکورد افشا و فیلترها بودند، ولی «چه چیزی در کدام مرحله آزاد می‌شود» یک جدول مکتوب و یکسان نبود و هر ماژول فهرست خودش را داشت؛ ردیف ۲۳۰ (سیاست ضد دورزدن در پیام/قرارداد/سند/تصویر با صف شواهد واحد) — اسکن و صف از دور ۶۷ بودند، ولی سیاست پوشش خود را اعلام نمی‌کرد و آزمونی نمی‌سنجید که پوشش با صف یکی است.

### پیاده‌سازی (Code)

- `server/reveal.js` (جدید، ۳۹۵ سطر): `VERSION = 1`؛ `LEVELS = public, alias, identity, contact`؛ `LEVEL_TEXT` دوزبانه (نام و جملهٔ «چه آزاد می‌کند»)؛ `STAGE_LEVEL` نگاشت هفده گام `request.STEPS`؛ `LADDERS` شش نوع (پرونده ۲۱ فیلد، شرکت ۱۵، فهرست کالا ۱۹، دعوت ۷، بنر ۵، ارائه‌دهنده ۷) با `noteFa`/`noteEn`؛ `fields` (تجمعی)، `adds`، `needed`، `higher`، `levelIndex`، `stepOf`، `caseLevel`، `levelOf`، `check`، `refused`، `project`، `stages`، `coverage`، `policy`، `RULES` (هشت قاعده)، `LIMITS` (محدودیت صریح پیکسل‌های تصویر).
- `server/disclosure.js`: `KIND_FIELDS` از `reveal.fields(kind, "contact")`؛ بررسی مرحله در `mark` پس از allow-list و وجود فیلد: ۴۰۰ با `level`/`stage`/`outside` و پیام «at the <level> level a <kind> releases: …; <field> is released only at the <level> level»؛ `level`/`stage` روی رکورد، در `view` و در پاسخ.
- `server/banners.js` و `server/repmarketing.js`: `publicView` از `reveal.project("banner"|"invite", "public", record)` و پاک‌سازی نام مستعار/حوزه/کالا پس از پروجکشن.
- `server/store.js`: `disclosurePolicyRead` (با `state:read`، `reveal.policy()` + `storage`).
- `server/index.js`: `GET /api/disclosure-policy` (۴۰۵، ۴۰۱، `refuses(req, res, "state:read")`، ۵۰۰).
- `server/rbac.js`: `["GET", "/api/disclosure-policy", "state:read"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: پنل «نردبان یکسان افشا» در نمای `disclosure` (`rev-load` → `/api/disclosure-policy`؛ جدول مرحله‌ها، هفده گام با مرحله، شش نوع با «افزودهٔ این مرحله» و «آزاد در این مرحله»، قاعده‌ها، پوشش اسکن، محدودیت‌ها)، نمایش `level`/`stage` در ردیف هر افشا، و واژه‌های دوزبانه در هر دو فرهنگ.

### آزمون‌ها (Test)

- `tools/selftest.js` (۱۱۰۴ → **۱۱۱۶**؛ ۱۲ بررسی تازه، همه همگام): مرحله‌ها و رشد نردبان؛ نگاشت هر هفده گام؛ برابری نردبان با allow-list ماژول افشا (۲۱ و ۱۵ فیلد)؛ مرحلهٔ پرونده از گام و از واقعیت‌ها؛ ۴۰۰ فیلد مرحلهٔ بعدی و ۲۰۰ همان فیلد در مرحلهٔ خودش؛ پروجکشن `invite`؛ زیرمجموعه‌بودن پنج ماژول در جدول؛ رشته‌های ایستا؛ سیاست مکتوب؛ پوشش = صف شواهد؛ مسیر/استور/صفحه.
- `tools/http-test.js` **۱۰۳۶** (۷ بررسی تازه): `round41Test` — سیاست بی‌نشست ۴۰۱ و با مالک ۲۰۰ (۴/۱۷/۶)؛ پروندهٔ تازه `budget` ۴۰۰ با `public`-`contact` و `paymentTerms` ۴۰۰ با `public`-`identity`؛ `product,qty` ۲۰۰؛ همان `paymentTerms` روی پروندهٔ دارای پیشنهاد ۲۰۰ با `level:"identity"`. `leakTest` (تازه، سرور مستقل ۸۱۵۱) — شرکت با تماس خصوصی، نمایندهٔ فعال با کمپین/دعوت/بنر، حساب فروش ساده؛ پنج بررسی: پاسخ بنر (۵ کلید، بی‌واژهٔ خصوصی)، پاسخ دعوت (۷ کلید، بی‌شرکت/تماس/ایمیل/تلفن/کمپین/نماینده)، ویترین (مرحلهٔ عمومی فهرست)، حساب فروش بی‌شرکت دیگری و بی‌تماس، و سیاست به‌عنوان جدول مرجع.
- `tools/stage-b-pg-flow-test.js` **۱۳۰** (بی‌تغییر؛ مسیر تازه‌ای روی PostgreSQL نبود و افشای دور ۴۱ با `level`/`stage` در `meta` سبز است).
- `tools/browser-test.js` **۶۱۸** (۱ بررسی تازه در هر اندازه: `rev-load` و جدول نردبان در تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800 بی‌خطا و بی‌سرریز).
- `tools/firefox-test.js` ۹۲ (بی‌تغییر)، `tools/outbox-test.js` ۱۵ و `tools/offline-test.js` ۱۴.

### CI

- اجرای اول `60ed097` (job `158218209555`، run `51223248233`) **failure** (2m 15s) در گام Stage A، فقط در `selftest`: جهت شمول نردبان وارونه نوشته شده بود (هر فیلد مرحلهٔ بالاتر در مرحلهٔ پایین جست‌وجو می‌شد و `party` با مرحلهٔ `public` تهی، نخستین شکست را می‌داد). `http-test` همان اجرا **۱۰۳۶** سبز بود.
- `7827b37` (job `158220694017`، run `51224007674`) **success** (2m 32s): Stage A — `selftest` **۱۱۱۶**، `store-test` سبز، `http-test` **۱۰۳۶**، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۳۰؛ `browser-test` ۶۱۸ (Chrome 159)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۶ فایل 8,497,928 بایت (ID `17617650987`، SHA256 `c01001b93ec6fa27969e88c42f85b4728b2e109a5cef564d4f1de022a6c75654`).

### جدول ۳۲۱

**۲۹۷ کامل (۹۲٫۵٪)، ۹ جزئی (۲٫۸٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۲۲۹ و ۲۳۰** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۲۰ ردیف** (۵+۰+۶+۹)؛ دستهٔ ۲ (وابسته) بسته شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. پیکسل‌های تصویر کدگشایی نمی‌شوند (QR/لوگوی کشیده‌شده) و این محدودیت در سیاست مکتوب و در پاسخ API صریح است؛ سیاست محرمانگی حقوقی (ردیف ۴۶) همچنان تصمیم مالک است.



## ۷۶. دور ۸۵ — موتور جذب داخلی و انواع طرف (ردیف‌های ۴۸، ۴۹، ۵۰، ۵۱، ۵۲ و ۲۴۱)

### انتخاب مجموعه و دلیل آن

آخرین دستهٔ مستقل نقشه (پنج ردیف: ۴۸، ۵۰، ۵۱، ۵۲ و ۲۴۱؛ ردیف ۴۹ از دور ۷۳ کامل بود): موتور کشف داخلی که از دادهٔ موجود یک نیاز را با نوع طرف (خریدار، تأمین‌کننده، ارائه‌دهنده، فورواردر)، کشور، بازار و کالا می‌سنجد، کاندیداها را با امتیاز و دلیل می‌دهد، برای یک شرکت پرونده‌ها و فهرست‌های منتشرشدهٔ قابل خدمت را نشان می‌دهد و شکاف‌های بازار (تقاضا بی‌تأمین تأییدشده) را برای جذب بی‌تبلیغات می‌یابد.

### پیاده‌سازی (Code)

- `server/discovery.js` (جدید، ۵۵۰ سطر): `KINDS = buyer, supplier, provider, forwarder`؛ `SIDE_OF` هر مسیر؛ `KEEP = 30`، `OPENS = 3`، `GAPS = 5`، `HALF = 0.5`، `FRESH = 30 days`؛ `needOf`، `marketOf`، `scoreParty` (۰–۱۰۰ با دلیل نوشته برای هر نکته؛ کالا با همان قاعدهٔ شباهت تطبیق و کالای دیگر کاندیدا نمی‌شود؛ تأمین‌کنندهٔ ردشده/معلق و بازار بسته هیچ‌گاه)، `candidates`، `opportunitiesFor`، `gapsOf`، `read`، `NOTE` (بی مدل، بی شبکه و بی سرویس پولی؛ بی‌تماس).
- `server/store.js`: `discoveryRead` (رجیستری با خوانندهٔ داخلی `role:"system"`، پرونده‌ها، فهرست‌های منتشرشده، بازارهای مالک).
- `server/index.js`: مسیر `GET /api/discovery` با `records:all`؛ `server/rbac.js`: همان حق (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: پنل «موتور جذب داخلی» در نمای `opportunities`.

### آزمون‌ها (Test)

- `tools/selftest.js` (۱۱۰۴ → **۱۱۲۷**؛ ۱۱ بررسی تازه در بلوک موتور کشف).
- `tools/http-test.js` **۱۰۳۸** (۲ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۳۱** (۱ بررسی تازه پس از Restart واقعی).
- `tools/browser-test.js` **۶۲۰** (۱ بررسی تازه در هر اندازه).

### CI

- اجرای سرخ `174caf4` (job `158248604699`، run `51232360887`): `selftest` سه بررسی (کلید کالا با حرف بزرگ، شرکت بازار بسته، پروندهٔ دارای شرکت)، `stage-b-pg-flow-test` (`pgR80Party` تکراری)، `browser-test` (شرکت دوم با کشور و حوزهٔ مشترک «تکراری احتمالی»).
- `a6a9ee6` و `f5986cf`: اصلاح آزمون‌ها؛ تنها یک بررسی `selftest` مانده بود (شرکت کالای دیگر کاندیدا می‌شد) که در `9e061b2` رفع شد.
- **`9e061b2` (job `158258482857`، run `51235355771`) success (2m 7s):** `selftest` ۱۱۲۷، `store-test` سبز، `http-test` ۱۰۳۸، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۳۱؛ `browser-test` ۶۲۰ (Chrome 159)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۶ فایل 8,498,070 بایت (ID `17622750745`، SHA256 `2e2514eab2e02f35e943e5394e5274618a0cb52bc4dfb386246736c3a7b375f5`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده: **۴۸، ۵۰، ۵۱، ۵۲ و ۲۴۱** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها: **۱۵ ردیف** (۰+۰+۶+۹)؛ دستهٔ مستقل و وابسته بسته شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. موتور کشف وزن یادگرفته‌شده یا تماس بیرونی ندارد و هیچ چیزی نمی‌نویسد؛ پیکسل‌های تصویر کدگشایی نمی‌شوند.



## ۷۷. دور ۸۶ — ذخیرهٔ پیشنهاد کشف برای پیگیری (ویژگی تازهٔ فرارودی جدول ۳۲۱)

### انتخاب مجموعه و دلیل آن

موتور کشف داخلی (دور ۸۵) هر پیشنهاد شرکت و رکورد باز را در همان پاسخ نشان می‌داد و هیچ‌جا نمی‌ماند: مالک نمی‌توانست یک شرکت یا پروندهٔ باز یا فهرست منتشرشده را با یادداشت و روزِ پیگیری نگه دارد. بند نقشهٔ کار «ذخیرهٔ پیشنهاد کشف برای پیگیری»: هر پیشنهاد ذخیره‌شده یکی است، پس از Restart خوانده می‌شود، فقط مالک یا مدیر ذخیره و برمی‌دارد، و هیچ تماسی در فهرست نیست.

### پیاده‌سازی (Code)

- `server/discoverysaves.js` (جدید، ۳۲۷ سطر): `PREFIX = "irx:dsv:"`، `KINDS = party, case, listing`، `KEEPERS = owner, manager`، `KEEP = 200`، `NOTE_MAX = 300`؛ `every`/`load`/`persist` روی `meta` (`db.readMeta`/`db.writeMetaAudited`)؛ `suggestion` (شرکت رجیستری بی‌رد/معلق، پروندهٔ باز، فهرست منتشرشده؛ کالا و کشور از `taxonomy`)؛ `view` allow-list دقیق ۱۳ کلید بی‌تماس؛ `create` (فقط مالک یا مدیر، دیگر ۴۰۳؛ نوع/شناسه/یادداشت/روز بد ۴۰۰؛ پیشنهاد ناموجود ۴۰۴؛ یکتایی ۴۰۹ `duplicate` با `saved` و `claims` هم‌زمانی)؛ `remove` (فقط مالک یا مدیر؛ ناشناس/بار دوم ۴۰۴؛ `db.deleteMeta` + `db.appendAudit`)؛ `list` با `records:all`؛ Audit `discovery.save`/`discovery.unsave` با `recordTable:"discovery_saves"` و `source:"discovery"`.
- `server/store.js`: `discoverysaves.attach(pool)`/`attach(null)`؛ `discoverySaveList`، `discoverySaveCreate` (با `guarded`؛ `parties.list({ role: "system" })`، پرونده‌ها و `listings.everyListing()`) و `discoverySaveRemove` (با `guarded`)؛ `discoverySaveDone` برای صف Audit در حالت حافظه؛ صادرات.
- `server/index.js`: مسیر `GET/POST /api/discovery-saves` پیش از `/api/matching` (۴۰۵، ۴۰۱، `refuses(req, res, "records:all")`، کنش `save`/`remove`، دیگر ۴۰۰).
- `server/rbac.js`: `["GET", "/api/discovery-saves", "records:all"]` و `["POST", "/api/discovery-saves", "records:all"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: پنل «پیگیری‌های ذخیره‌شدهٔ کشف» در نمای `opportunities` (`#dsvForm`، `#dsvOut`، `dsv-load`، `dsv-remove|<id>`، واژه‌های دوزبانه در هر دو فرهنگ)؛ و `render()` در `gate()` پس از پاسخ `/api/auth/me`.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۳۲** (۸ بررسی تازه در بلوک دور ۸۶).
- `tools/http-test.js` **۱۰۴۴** (۶ بررسی تازه در `collectionLedgerTest`؛ مدیر واقعی با احرازگرش از نشانی جدا).
- `tools/stage-b-pg-flow-test.js` **۱۳۴** (۳ بررسی تازه پس از Restart واقعی: خواندن از `meta`، یکتایی، برداشتن و Audit).
- `tools/browser-test.js` **۶۲۴** (۲ بررسی تازه در هر اندازه).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `b4ba023` (job `158508642647`، run `51310654254`): `http-test` — دو پذیرش تازهٔ مدیر سهمیهٔ ده‌تایی مسیر پذیرش (شریک با دستیار) را از 127.0.0.1 پر کرد و پذیرش مالک دوم ۴۲۹ شد؛ `browser-test` — «بنرها/تلفن» فرم `#bannerForm` را نداشت چون `state.server` پس از کشیدن نمای هش می‌رسید.
- **`b7382e7` (job `158532360435`، run `51317613905`) success (2m 44s):** Stage A: `selftest` ۱۱۳۲، `store-test` سبز، `http-test` ۱۰۴۴، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۳۴؛ `browser-test` ۶۲۴ (Chrome 159، تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۶ فایل 8,501,782 بایت (ID `17655987493`، SHA256 `ec4272bd002833f427d72c330b80b6ea653feeebcd6bbac4bd9d48ebfdbb08d9`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. فهرست ذخیره‌ها هیچ تماسی ندارد و رجیستری با خوانندهٔ داخلی خوانده می‌شود.


## ۷۸. دور ۸۷ — گزارش دوره‌ای کشف و شکاف بازار (ویژگی تازهٔ فرارودی جدول ۳۲۱)

### انتخاب مجموعه و دلیل آن

موتور کشف داخلی (دور ۸۵) و فهرست ذخیرهٔ آن (دور ۸۶) هر دو خوانش لحظه‌ای می‌دهند: برای یک بازهٔ روز هیچ گزارشی نبود که شمار نیازها، کاندیداها و شکاف‌ها را به تفکیک کشور، کالا و مسیر تجاری بدهد و با فایل CSV همراه باشد. بند نقشهٔ کار: خوانشی دوره‌ای از موتور کشف برای یک بازهٔ روز، بی‌هویت هیچ کس، در صفحهٔ فرمان و CSV؛ بازهٔ نامعتبر ۴۰۰ و داده‌ای جز از خوانش موتور نمی‌آید.

### پیاده‌سازی (Code)

- `server/discoveryreport.js` (جدید، ۱۸۸ سطر): `REPORT = "discovery-period"`، `GROUP = country, product, path`، `KEEP = 200`؛ `dayOf` روز واقعی `YYYY-MM-DD` و `whenOf` (`updatedAt || createdAt || at`)؛ `read` فقط با `records:all` (دیگر ۴۰۳)؛ بازهٔ دو روز واقعی با پایان نه پیش از آغاز (وگرنه ۴۰۰) با `days` و `range`؛ نیازها = پرونده‌های بازه که خود موتور با `discovery.read({caseId, now})` می‌خواند و کاندیداها را می‌دهد؛ شکاف‌ها = `discovery.gapsOf` روی پرونده‌های بازه با کالای خالی؛ ردیف فقط `{country, product, path, needs, candidates, gaps}` بی‌هویت و بی‌شناسه؛ `totals`؛ `csv` با سرستون `country,product,path,needs,candidates,gaps`، BOM و دفاع فرمول/کاما.
- `server/store.js`: `discoveryReportRead` — `parties.list({ role: "system" })`، `snapshot().data.requests`، `listings.everyListing()` و `markets.every()`.
- `server/index.js`: مسیر `GET /api/discovery-report` پیش از `/api/matching` با `format=json|csv`؛ در CSV: `text/csv; charset=utf-8`، `attachment`، `x-irx-rows` و `content-length`.
- `server/rbac.js`: `["GET", "/api/discovery-report", "records:all"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: پنل «گزارش دوره‌ای کشف و شکاف بازار» در نمای `opportunities` (`#drForm`، `#drOut`، `dr-load`، `data-drcsv`، واژه‌های دوزبانه در هر دو فرهنگ).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۴۱** (۸ بررسی تازه در بلوک دور ۸۷).
- `tools/http-test.js` **۱۰۴۷** (۳ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۳۵** (۱ بررسی تازه پس از Restart واقعی).
- `tools/browser-test.js` **۶۲۸** (۲ بررسی تازه در هر اندازه).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `16b3c7b` (job `158560187208`، run `51325788326`): فقط `http-test` — بررسی CSV نشانهٔ BOM را در متن `fetch().text()` می‌خواست، ولی خواندن UTF-8 آن را برمی‌دارد؛ بقیهٔ گام‌ها (از جمله `stage-b-pg-flow` و هر دو مرورگر) سبز بودند.
- **`4b5ad6c` (job `158563599745`، run `51326781880`) success (2m 46s):** Stage A: `selftest` ۱۱۴۱، `store-test` سبز، `http-test` ۱۰۴۷، `stage-a-gap` ۱۵؛ `outbox-test` ۱۵؛ `offline-test` ۱۴؛ `stage-b-pg` ۱۷۲؛ `backup-pg` ۱۵؛ `stage-b-pg-flow` ۱۳۵؛ `browser-test` ۶۲۸ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)؛ `firefox-test` ۹۲؛ artifact `browser-shots` ۳۶ فایل 8,500,257 بایت (ID `17658359389`، SHA256 `1a3a41371e6935a63991b30d02f353e3cdcf446806e143a0b4fff7e6fe698658`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. گزارش هیچ چیزی نمی‌نویسد و هیچ تماسی ندارد؛ همهٔ شمارها از خوانش موتور کشف می‌آید.


## ۷۹. دور ۸۸ — اعلان شکاف بازار برای نمایندهٔ محلی (ویژگی تازهٔ فرارودی جدول ۳۲۱)

### انتخاب مجموعه و دلیل آن

رجیستری نمایندگان (دور ۸۱) کشور و حساب هر نماینده را می‌شناسد و موتور کشف داخلی (دور ۸۵) شکاف‌های بازار را می‌خواند، ولی این دو به هم وصل نبودند: شکافی که در کشور یک نمایندهٔ فعال پیدا می‌شد به خود او خبر داده نمی‌شد. بند نقشهٔ کار: اگر شکاف تازه‌ای در کشور خود نماینده پیدا شود، یک اعلان داخلی و ردیف صندوق خروجی روی کانال مجاز همان حساب نماینده در صف می‌نشیند؛ هر شکاف در هر روز یک‌بار، بی‌تماس و تنها از خوانش شکاف موتور کشف.

### پیاده‌سازی (Code)

- `server/repgapalerts.js` (جدید، ۱۹۰ سطر): `CHANNEL = "internal"` (از `outbox.CHANNELS`)، `LEVEL = "info"`، `KEY_PREFIX = "GAP:"`، `KEEP = 200`، `PATH_FA`؛ `dayOf`/`today` و `keyOf(day, accountId, country, path)`؛ `read` (فقط `records:all`، دیگر ۴۰۳؛ روز نامعتبر ۴۰۰؛ شکاف‌ها تنها از `discovery.gapsOf` موتور؛ فقط نمایندهٔ فعال کشور شکاف با حساب فعال دارای `repId`؛ یک‌بار برای هر حساب در هر روز با کلید `idempotencyKey` صندوق خروجی؛ `counts`); `wordsFor` دوزبانهٔ بی‌تماس؛ `alertOf` (اعلان داخلی، `ref:"gap:<country>:<path>:<day>"`، `ownerId` حساب)؛ `outboxOf` (کانال داخلی، `to` شناسهٔ حساب، متن بی‌تماس).
- `server/store.js`: `repGapSources` (`parties.list({ role: "system" })`، `snapshot().data.requests`، `listings.everyListing()`، `markets.every()`، `reps.all({ role: "owner" })`، `accounts.list()`)، `repGapAlertsRead`، `repGapAlertsRun` (یک `changeWith`: `alert-create` + `outbox.queue` + Audit `gap.alert`؛ اجرای دوم همان روز بی‌نوشتن).
- `server/index.js`: مسیر `GET/POST /api/rep-gap-alerts` پیش از `/api/matching`.
- `server/rbac.js`: `["GET", "/api/rep-gap-alerts", "records:all"]` و `["POST", "/api/rep-gap-alerts", "records:all"]` (هیچ حق تازه‌ای نیامد).
- صفحهٔ فرمان تغییر نکرد: اعلان در فهرست اعلان‌های حساب و ردیف در صف صندوق خروجی دیده می‌شود.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۵۱** (۱۰ بررسی تازه در بلوک دور ۸۸).
- `tools/http-test.js` **۱۰۵۵** (۸ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۳۶** (۱ بررسی تازه پس از Restart واقعی).
- `tools/browser-test.js` **۶۲۸** (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- **`2221a52` (job `158597640854`، run `51336794582`) success (2m 23s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۳۶، `browser-test` ۶۲۸، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,499,075 بایت (ID `17665000482`، SHA256 `a02c2a486590942f0c426c75a10d5ed390b60810ef04b00463ca30fc6b3fba3e`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. اعلان هیچ تماسی ندارد و ردیف در صندوق خروجی برای Relay می‌ماند؛ صفحهٔ فرمان تغییری نخواست.


## ۸۰. دور ۸۹ — فهرست دیده‌بان بازار محلی (آخرین ویژگی تازهٔ فرارودی جدول ۳۲۱)

### انتخاب مجموعه و دلیل آن

موتور کشف داخلی (دور ۸۵) شکاف بازار را می‌خواند و تقاضا را از پرونده‌ها می‌شمارد، ولی مالک نمی‌توانست یک کشور و یک مسیر تجاری را روی فهرستی بگذارد تا هر بار فقط خوانش تازهٔ همان بازار را ببیند. بند نقشهٔ کار: مالک یک کشور و مسیر تجاری را در فهرست دیده‌بان می‌گذارد و صفحهٔ فرمان شکاف‌ها و تقاضای تازهٔ آن بازار را از زمان خوانش پیشین نشان می‌دهد، با شمار و دلیل و بی‌هویت؛ برداشتن با دلیل ثبت می‌شود و هر کشور و مسیر در فهرست یکی است. این آخرین بند از ۲۴ بند نقشهٔ کار بود و نقشه اکنون کامل است.

### پیاده‌سازی (Code)

- `server/watchlist.js` (جدید، ۴۴۶ سطر): `PREFIX = "irx:watch:"`، `PATHS` از `server/request.js`، `COUNTRIES = /^[A-Z]{2}$/`، `KEEP = 200`، `REASON_MIN = 2`؛ رکورد `{id: "WCH-…", country, path, by, created, updated, status: "watching", reading: {at, cases, qty, gap}}`؛ `demandOf` (پرونده‌های همان کشور و مسیر، شمار و مقدار)؛ `gapAt` (تنها ردیف `discovery.gapsOf` موتور برای همان بازار؛ هیچ شکافی این‌جا محاسبه نمی‌شود)؛ `add` (فقط مالک؛ کشور دو حرفی وگرنه ۴۰۰؛ مسیر از چهار وگرنه ۴۰۰؛ یکتایی ۴۰۹ `duplicate` با `watch`؛ خوانش پیشین؛ Audit `watch.add`)؛ `list` (هر حساب واردشده؛ هر ردیف `{id, country, path, by, created, updated, at, demand, new, gap, gapNew, reasons, previous}`؛ `new = max(0, now − previous)`؛ دلیل‌های نوشته «N پروندهٔ تازه…»، «مقدار تازه…»، «شکاف باز است و پیش‌تر نبود» یا «سمت کمبود عوض شد» و دلیل‌های موتور؛ بی‌هویت)؛ `remove` (فقط مالک؛ دلیل ≥۲ حرف وگرنه ۴۰۰؛ ناموجود/بار دوم ۴۰۴؛ Audit `watch.remove` با `reason` در `audit` و در `note` هم)؛ `reading` (فقط مالک؛ شناسهٔ اختیاری؛ ناموجود ۴۰۴؛ خوانش تازه جای خوانش پیشین و Audit `watch.reading`).
- `server/discovery.js`: `gapsOf(context, wanted)` — آرگومان اختیاری کشور و مسیر؛ بازار نام‌برده ردیف خودش را از همان خوانش موتور می‌خواند حتی بیرون از پنج شکافِ خوانش کل؛ بدون آن رفتار پیشین بی‌تغییر است.
- `server/store.js`: `watchSources` (`parties.list({ role: "system" })`، `snapshot().data.requests`، `listings.everyListing()`، `markets.every()`)، `watchDone`، `watchList`، `watchAdd`/`watchRemove`/`watchReading` (با `guarded`) و `watchlist.attach(pool)`/`attach(null)`.
- `server/index.js`: مسیر `GET/POST /api/watchlist` پیش از `/api/matching` (۴۰۵/۴۰۱/۴۰۳ `state:read`/۴۰۰/۴۰۴/۴۰۹/۵۰۰؛ کنش‌های `add`/`remove`/`read`؛ برداشتن بی `id` ۴۰۰).
- `server/rbac.js`: `["GET", "/api/watchlist", "state:read"]` و `["POST", "/api/watchlist", "state:read"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: ۱۶ واژهٔ دوزبانه در هر دو فرهنگ (`wlTitle` … `wlNone`)؛ `wlDay`/`wlOut()`؛ پنل «فهرست دیده‌بان بازار محلی» در نمای `opportunities` پس از پنل گزارش دوره‌ای (`#wlForm` با `#wlCountryIn`/`#wlPathIn`، `#wlReasonIn`، `#wlOut`، `wl-load`، `wl-read|`، `wl-remove|`، wire در `wireRooms`).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۵** (۱۱۵۱ + ۱۴ بررسی تازه در بلوک دور ۸۹: پیشوند/مسیرها/مرز؛ فقط مالک ۴۰۳ و کشور/مسیر ۴۰۰؛ یکتایی ۴۰۹؛ همان کشور روی مسیر دیگر؛ خوانش هر حساب واردشده؛ شکاف موتور و تقاضا و `new: 0` و بی‌هویت؛ پروندهٔ تازه با دلیل؛ خوانش تازه ۴۰۴/۴۰۳/`updated 1`؛ شکاف نو با برداشتن فهرست و `gapNew`؛ بازار نام‌برده بیرون از پنج شکاف؛ برداشتن بی‌دلیل ۴۰۰ و Audit با `reason`؛ بار دوم ۴۰۴؛ بررسی‌های ایستا).
- `tools/http-test.js` **۱۰۶۳** (۱۰۵۵ + ۸ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۴۰** (۱۳۶ + ۴ بررسی تازه پس از Restart واقعی).
- `tools/browser-test.js` **۶۳۲** (۶۲۸ + ۲ بررسی تازه در هر اندازه)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `f1a9633` (job `158634607825`، run `51347604822`): فقط `stage-b-pg-flow` — در آن پایگاه داده DE/export رتبهٔ ششم شکاف‌ها بود و پنجرهٔ پنج‌تایی `gapsOf` آن را نمی‌داد؛ بقیهٔ گام‌ها سبز بودند.
- اصلاح `d819c8a`: `gapsOf(context, wanted)`.
- **`d819c8a` (job `158643318636`، run `51350114878`) success (2m 35s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۰، `browser-test` ۶۳۲ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,502,223 بایت (ID `17669704242`، SHA256 `42a1684564e4377f9d44cfaed93332083dcd181762c6bbe9444dd614dbd6f274`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور آخرین ویژگی فرارودی جدول ۳۲۱ را بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. فهرست دیده‌بان فقط با قواعد می‌خواند و چیزی ارسال نمی‌کند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۸۱. دور ۹۰ — اعلان دیده‌بان در صندوق خروجی (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان بازار محلی (دور ۸۹) شکاف موتور و تقاضای تازه را در خوانش نشان می‌داد، ولی خوانش تازه چیزی را به مالک خبر نمی‌کرد: اگر تقاضای تازه‌ای یا شکاف تازه‌ای در بازار زیر نظر پیدا می‌شد، نه اعلانی در حساب مالک می‌نشست و نه ردیفی در صندوق خروجی. بند نقشهٔ کار: با هر خوانش تازهٔ فهرست دیده‌بان، اگر تقاضای تازه یا شکاف تازه‌ای در یک بازار زیر نظر پیدا شود، یک اعلان داخلی و یک ردیف صندوق خروجی روی کانال internal برای حساب مالک در صف می‌نشیند؛ هر بازار در هر روز یک‌بار با کلید یکتاسازی، بی‌تماس و بی‌ارسال.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۴۴۶ → ۵۳۹ سطر): `CHANNEL = "internal"` (از `outbox.CHANNELS`)، `LEVEL = "info"`، `KEY_PREFIX = "WATCH:"`، `PATH_FA`؛ `dayOf(at)` روز UTC و `keyOf(day, country, path)` = `WATCH:<day>:<CC>:<path>`؛ `refOf` (`watch:<CC>:<path>:<day>`)؛ `wordsFor` دوزبانهٔ بی‌تماس (اسکن `bypass` بی‌نشان)؛ `alertOf` (اعلان داخلی، `ownerId` حساب مالک)؛ `outboxOf` (کانال داخلی، `to` شناسهٔ حساب مالک، متن بی‌تماس، همان کلید روز)؛ `reading`: اگر `new.cases > 0` یا `new.qty > 0` یا `gapNew` باشد و کلید روز در صندوق خروجی نباشد (ردیف `failed`/`dead` کنار گذاشته)، یک طرح اعلان در `alerts` برمی‌گردد — هر بازار در هر روز یک‌بار.
- `server/store.js`: `watchReading` در `serializeWrite` — `source.outbox = outboxRows()`؛ و در یک `changeWith` برای هر طرح `alert-create`، نشاندن `ownerId`، `outbox.queue` با کلید روز و Audit `watch.alert` با `recordTable: "alerts"` و `source: "watchlist"`؛ پاسخ `read` شامل `alerts` ساخته‌شده و `audit` خوانش و اعلان.
- مسیر `/api/watchlist`، `server/rbac.js` و صفحهٔ فرمان تغییری نخواستند (اعلان در فهرست اعلان‌های حساب و ردیف در صف صندوق خروجی).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۴** (۱۱۶۵ + ۹ بررسی تازه در بلوک دور ۹۰: کانال/کلید/روز، متن دوزبانهٔ بی‌نشان، اعلان داخلی روی حساب مالک با `ref`، ردیف صندوق خروجی با کلید روز، تقاضای تازه → یک طرح، همان کلید در صف → اعلان دوم نبود و ردیف `failed` مانع نبود، خوانش بی‌تازگی → هیچ، شکاف تازه → اعلان، بررسی‌های ایستای استور و مسیر).
- `tools/http-test.js` **۱۰۶۶** (۱۰۵۵ + ۸ + ۳ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۴۲** (۱۴۰ + ۲ بررسی تازه پس از Restart واقعی).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۳۲ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `ec6db93` (job `158675525186`، run `51359440243`): فقط `selftest` با خطای نگارشی نام تکراری `wlRead`؛ باقی گام‌ها سبز بودند.
- اصلاح `558ff76` (job `158679953833`، run `51360712677`) success (2m 38s).
- **`8b1270f` (job `158682560877`، run `51361463226`) success (2m 22s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۲، `browser-test` ۶۳۲ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,504,913 بایت (ID `17673733698`، SHA256 `678b8b712601427f84e5ed0ac95475efebfa24d996eb8cd95277fd4382864d82`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر؛ نقشهٔ کار ۲۵ از ۲۹ (چهار بند بعدی باز).

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. اعلان و ردیف صندوق خروجی چیزی ارسال نمی‌کنند و ردیف برای Relay می‌ماند؛ صفحهٔ فرمان تغییری نخواست؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۸۲. دور ۹۱ — خلاصهٔ دوره‌ای دیده‌بان با CSV (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان بازار محلی (دور ۸۹) خوانش کنونی هر بازار را نشان می‌دهد، ولی مالک نمی‌توانست برای یک بازهٔ روز خلاصه‌ای از همهٔ بازارهای زیر نظر بگیرد: شمار پرونده‌های تازهٔ بازه، مقدار تازه، شکاف کنونی، دلیل‌های نوشته، جمع‌ها و یک فایل CSV. بند نقشهٔ کار: خوانشی دوره‌ای از همهٔ بازارهای زیر نظر برای یک بازهٔ روز، برای هر بازار شمار پرونده‌های تازه، مقدار تازه، شکاف کنونی و دلیل‌های نوشته، با جمع‌ها و یک خروجی CSV با سرستون کشور، مسیر، پروندهٔ تازه، مقدار تازه، شکاف و کمبود؛ بازهٔ نامعتبر ۴۰۰، فقط با حق state:read و بی‌هیچ شناسه‌ای از خریدار یا پرونده.

### پیاده‌سازی (Code)

- `server/watchsummary.js` (جدید، ۱۹۵ سطر): `REPORT = "watch-period"`، `GROUP = country, path`، `CSV_HEAD = country,path,newCases,newQty,gap,missing`، `KEEP = 200`؛ `dayOf` روز واقعی `YYYY-MM-DD` و `whenOf`؛ `demandOf` (همان کلید تقاضای فهرست دیده‌بان و فقط پرونده‌های بازه، شمار و مقدار با `watchlist.quantity`)؛ `read` (فقط `state:read`، دیگر ۴۰۳؛ بازهٔ دو روز واقعی با پایان نه پیش از آغاز، وگرنه ۴۰۰؛ برای هر بازار روی فهرست یک ردیف `{country, path, newCases, newQty, gap, reasons}` با شکاف کنونی از `watchlist.gapAt` و دلیل‌های نوشته؛ `totals: {newCases, newQty, gaps, rows}`؛ بی‌هیچ شناسه‌ای از خریدار، شرکت، حساب یا پرونده)؛ `rows`/`csv` (سرستون و یک سطر برای هر بازار، `gap` سمت شکاف و `missing` سمت‌های کمبود، BOM و دفاع فرمول/کاما).
- `server/watchlist.js`: صادرات `quantity`.
- `server/store.js`: `watchSummaryRead` — حق `state:read`، `watchSources()` و `watches: await watchlist.every()`؛ صادرات.
- `server/index.js`: مسیر `GET /api/watch-summary` پس از `/api/watchlist` با `format=json|csv` (JSON یا `text/csv` با `attachment` و `x-irx-rows`).
- `server/rbac.js`: `["GET", "/api/watch-summary", "state:read"]` (هیچ حق تازه‌ای نیامد). صفحهٔ فرمان تغییری نخواست.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۹** (۱۱۷۴ + ۵ بررسی تازه در بلوک دور ۹۱: نام گزارش/کلیدها/سرستون/مرز؛ بازهٔ نامعتبر ۴۰۰ و نقش بی‌`state:read` ۴۰۳؛ ردیف هر بازار با شمار و مقدار پرونده‌های تازهٔ بازه و شکاف کنونی و دلیل‌ها و جمع‌ها و بی‌هویت؛ CSV با BOM و سرستون و دو سطر؛ بررسی‌های ایستای مسیر/استور/ربک).
- `tools/http-test.js` **۱۰۶۹** (۱۰۶۶ + ۳ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۴۳** (۱۴۲ + ۱ بررسی تازه پس از Restart واقعی).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۳۲ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- **`1ca4bcf` (job `158706686125`، run `51368440112`) success (2m 39s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۳، `browser-test` ۶۳۲ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,499,249 بایت (ID `17677861362`، SHA256 `c90f54f0e59ef824163a592840d64c04dc8e14828449982cc59404843351cd2d`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر؛ نقشهٔ کار ۲۶ از ۲۹ (سه بند بعدی باز).

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. خلاصه فقط می‌خواند و چیزی نمی‌نویسد یا نمی‌فرستد؛ صفحهٔ فرمان تغییری نخواست؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۸۳. دور ۹۲ — برون‌بری و درون‌بری فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان بازار محلی (دور ۸۹) و خلاصهٔ دوره‌ای آن (دور ۹۱) خواندنی بودند، ولی مالک نمی‌توانست فهرست بازارهای زیر نظر را به فایل CSV ببرد یا فهرستی از بازارها را سطر به سطر درون‌بری کند. بند نقشهٔ کار: برون‌بری فهرست به CSV و درون‌بری متن سطر به سطر (کشور، مسیر) با همان قواعد کشور دو حرفی و چهار مسیر؛ سطر بد ۴۰۰ با شمارهٔ سطر؛ بازار موجود دوباره نمی‌نشیند و شمرده می‌شود؛ بازار تازه با خوانش پیشین ذخیره می‌شود.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۵۳۹ → ۶۸۳ سطر): `csv(watches)` (سرستون `country,path` و یک سطر برای هر بازار، مرتب بر کشور و مسیر، BOM و دفاع فرمول/کاما)؛ `linesOf(text)` (BOM برداشته، سطر خالی و سرستون `country,path` در سطر نخست رد، هر سطر دقیقاً دو ستون با کشور دو حرفی و چهار مسیر، سطر بد ۴۰۰ با شمارهٔ سطر در `line` و در متن خطا؛ همهٔ سطرها پیش از هر نوشتنی بررسی می‌شوند)؛ `importText(input, who, sources)` (فقط مالک؛ متن خالی ۴۰۰؛ بازار موجود در `existing` شمرده می‌شود و دوباره نمی‌نشیند؛ بازار تازه با خوانش پیشین `baseline` ذخیره و در `added`/`ids`/`markets` و Audit `watch.import`).
- `server/store.js`: `watchImport` در `serializeWrite` با `watchSources()`؛ صادرات `watchImport: guarded(watchImport)`.
- `server/index.js`: مسیر `/api/watchlist` — GET با `format=json|csv` (CSV: `text/csv`، `attachment` با نام `irx-watch-list.csv`، `x-irx-rows`، `no-store`؛ format ناشناس ۴۰۰) و POST کنش تازهٔ `import` با `text` (بی‌متن ۴۰۰) کنار `add`/`remove`/`read`.
- `server/rbac.js` و صفحهٔ فرمان تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۶** (چاپی در لاگ اجرا؛ ۴ بررسی تازه در بلوک دور ۹۲: CSV برون‌بری با BOM/سرستون/ترتیب؛ خواندن سطرها با شمارهٔ سطر و سطر بد کشوری/مسیری/ستونی؛ درون‌بری با ۴۰۳ غیرمالک، ۴۰۰ متن خالی و سطر بد بی‌افزودن، `added: 2`/`existing: 2`، خوانش پیشین بازار تازه و Audit `watch.import`؛ بررسی‌های ایستای مسیر/استور).
- `tools/http-test.js` **۱۰۷۳** (۱۰۶۹ + ۴ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۴۴** (۱۴۳ + ۱ بررسی تازه پس از Restart واقعی).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۳۲ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `443f51a` (job `158728161817`، run `51374613147`): فقط `http-test` با خطای نگارشی نام تکراری `wlImport`؛ باقی گام‌ها سبز بودند (`stage-b-pg-flow` ۱۴۴، `browser-test` ۶۳۲، `firefox-test` ۹۲).
- **`4ba9371` (job `158732938804`، run `51375976713`) success (2m 53s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۴، `browser-test` ۶۳۲ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,496,714 بایت (ID `17680433276`، SHA256 `4461b0babf1931d7d0193de3040fd041f7c58d10028e42846258e58ff45014cd`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر؛ نقشهٔ کار ۲۷ از ۲۹ (دو بند بعدی باز).

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. برون‌بری و درون‌بری چیزی نمی‌فرستند و صفحهٔ فرمان تغییری نخواست؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۸۴. دور ۹۳ — تاریخچهٔ خوانش‌های هر دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان (دور ۸۹) فقط خوانش پیشین هر بازار را نگه می‌داشت و روند تقاضا دیده نمی‌شد. بند نقشهٔ کار: هر خوانش تازهٔ یک بازار زیر نظر در تاریخچهٔ همان بازار (تا ده خوانش پیشین) نگه داشته شود و ردیف فهرست کنار خوانش پیشین، شمار پرونده و مقدار و روز هر خوانش پیشین را بدهد؛ برداشتن بازار تاریخچهٔ آن را هم ببرد، تاریخچه هیچ هویتی ندارد و پس از Restart از همان رکورد خوانده می‌شود.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۶۸۳ → ۷۲۲ سطر): `HISTORY = 10`؛ `historyOf(record)` (تا ده خوانش پیشین، جدیدترین اول، هر کدام `{at, day, cases, qty}` و بی‌هیچ هویتی)؛ `pushHistory(record, reading)` (خوانش پیشینِ جای‌گزین‌شده به ابتدای تاریخچه، سقف ده)؛ `reading` پیش از نشاندن خوانش تازه `record.history = pushHistory(record, before)` — تاریخچه در همان رکورد `meta` می‌ماند و پس از Restart از همان رکورد خوانده می‌شود؛ `rowOf` کنار `previous` حالا `history: historyOf(record)` را هم دارد؛ `remove` رکورد و تاریخچه را با هم می‌برد؛ صادرات `HISTORY`/`historyOf`/`pushHistory`.
- `irx-command.html`: `wlTrend(one)` روند تقاضا را در ستون خوانش پیشین جدول دیده‌بان نشان می‌دهد (بی‌واژهٔ تازه).
- `server/store.js`، `server/index.js` و `server/rbac.js` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۷** (مشتق: ۱۱۶۶ + ۱ همگام؛ ۴ بررسی تازه در بلوک دور ۹۳: نرمال‌سازی تاریخچه تا ده با روز/شمار/مقدار و بی‌هویت و بررسی‌های ایستا؛ افزودن با تاریخچهٔ خالی و خوانش تازه با یک خوانش پیشین؛ یازده خوانش دیگر و سقف ده؛ برداشتن بازار با تاریخچه و بازار دوباره با تاریخچهٔ خالی).
- `tools/http-test.js` **۱۰۷۶** (۱۰۷۳ + ۳ بررسی تازه در `collectionLedgerTest`).
- `tools/stage-b-pg-flow-test.js` **۱۴۵** (۱۴۴ + ۱ بررسی تازه پس از Restart واقعی: سه خوانش پیشین در همان رکورد `meta` و در ردیف فهرست).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۳۲ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- **`2275cf1` (job `158759177660`، run `51383515169`) success (2m 48s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۵، `browser-test` ۶۳۲ (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۳۶ فایل 8,505,103 بایت (ID `17682924692`، SHA256 `95ad4f6f2b7f706e3604e34c75b1475fa229afd45cb6b31f9fb6b8a9c90a7fd1`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر؛ نقشهٔ کار ۲۸ از ۲۹ (یک بند بعدی باز).

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. تاریخچه چیزی نمی‌فرستد و هیچ هویتی ندارد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۸۵. دور ۹۴ — نمای شکاف‌های تازهٔ دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان (دور ۸۹) و تاریخچهٔ خوانش‌ها (دور ۹۳) برای هر بازار `gapNew`، سمت کمبود کنونی، تقاضای تازه، خوانش پیشین و روند را می‌گفتند، ولی مالک نمی‌توانست فقط بازارهایی را ببیند که شکاف تازه دارند یا سمت کمبودشان عوض شده؛ باید همهٔ ردیف‌ها را می‌خواند و خودش جدا می‌کرد. آخرین بند باز نقشهٔ کار: صافی `?gaps=new` در سرور روی فهرست دیده‌بان که فقط بازارهای دارای شکاف تازه یا سمت کمبودِ عوض‌شده را با دلیل نوشته، شمار تقاضای تازه و سمت کمبود کنونی نشان دهد؛ بازار بی‌شکاف تازه در نما نیاید، صافی در سرور باشد نه در صفحه، و پاسخ بی‌هویت بماند.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۷۲۲ → ۷۳۸ سطر): `list` صافی `gaps = lower(body.gaps, 20)` را می‌خواند؛ هر مقدار جز `new` (و خالی) ۴۰۰ «the gaps filter is gaps=new»؛ پس از `rows.slice(0, KEEP).map(rowOf)` اگر `gaps === "new"` فقط ردیف‌های `gapNew === true` می‌مانند و `count = kept.length`؛ پاسخ `{ok, storage, count, gaps, watches, note}` با میدان تازهٔ `gaps`؛ توضیح بالای `list` گسترش یافت.
- `server/index.js`: مسیر `GET /api/watchlist` صافی `String(url.searchParams.get("gaps") || "").trim()` را به `store.watchList({ who: wlWho, gaps })` می‌دهد؛ مسیر CSV هم از همان `listed.watches` فیلترشده سطر می‌سازد؛ شرح مسیر گسترش یافت.
- `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html`: دکمهٔ `data-room-act='wl-gaps'` در پنل دیده‌بان، `wl-gaps` در `roomClick` → `roomLoad("watchlist", "/api/watchlist?gaps=new")`، واژه‌های دوزبانهٔ `wlGaps` («New gaps only» / «فقط شکاف‌های تازه») و `wlGapsNone` («No market has a new gap or a changed missing side right now.» / «هیچ بازاری اکنون شکاف تازه یا سمت کمبودِ عوض‌شده ندارد.») در هر دو فرهنگ، و `wlOut()` متن خالی را از `d.gaps === "new"` می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۷** (چاپی بی‌تغییر؛ ۶ بررسی تازه در بلوک دور ۹۴، همه پس از نخستین `await`: ۴۰۰ برای صافی دیگر، نمای خالی بی‌شکاف تازه، تقاضای تازهٔ تنها بدون شکاف تازه، شکافِ تغییرکردهٔ DE/export با سمت `buyer` و `new.cases: 1` و `new.qty: 5`، بازار FR/import با سمت `supplier` و `missing: ["supplier"]`، بی‌هویت و بی `REQ-G1`، و بررسی ایستای مسیر و صفحه).
- `tools/http-test.js` **۱۰۸۰** (۱۰۷۶ + ۴ بررسی تازه در `collectionLedgerTest`: ۴۰۰ برای `?gaps=old`، نمای خالی پیش از تقاضا، شکاف تازهٔ DE/import با سمت `supplier` و `new.cases: 1` و `new.qty: 2` و بی‌هویت، شکاف تغییرکرده با `missing` شامل `listing` و بی `supplier`، و بیرون‌ماندن DE/export با `gapNew: false` پس از افزودن دیده‌بان).
- `tools/browser-test.js` **۶۳۶** (۶۳۲ + ۲ بررسی تازه در هر اندازه در `roomsScenario`: تلفن FR و دسکتاپ IT؛ نمای خالی با متن خالی خودش، سپس ردیف تنها با سمت کمبود `supplier` و تقاضای تازهٔ «1 · 1» و دلیل نوشته و پاسخ سرور هم‌خوان، سپس برداشتن با دلیل و فهرست خالی).
- `tools/stage-b-pg-flow-test.js` ۱۴۵ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- **`140b061` (job `158822125791`، run `51401611301`) success (2m 49s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۵، `browser-test` ۶۳۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A: `http-test` ۱۰۸۰ (مشتق: ۱۰۷۶ + ۴)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` ۱۱۶۷ (چاپی بی‌تغییر؛ ۶ بررسی تازه پس از نخستین `await`)؛ artifact `browser-shots` ۳۶ فایل 8,501,788 بایت (ID `17691274995`، SHA256 `0cfb829339e1ed751b6abafdec2b06970e38f41ab655468f2360c800a51bb1dd`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۲۹ از ۲۹ بند پیشین انجام شد** و چهار بند تازهٔ بعدی افزوده شد: صافی کشور روی فهرست دیده‌بان، یادداشت مالک بر هر بازار زیر نظر، خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و سقف بازارهای زیر نظر برای هر حساب.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی شکاف‌های تازه تنها روی فهرست (JSON و CSV) است و خلاصهٔ دوره‌ای و درون‌بری از آن پیروی نمی‌کنند؛ آزمون PG تازه‌ای افزوده نشد (۱۴۵ بی‌تغییر)؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۸۶. دور ۹۵ — صافی کشور روی فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان با صافی شکاف‌های تازه (دور ۹۴) فقط بازارهای دارای شکاف تازه را نشان می‌داد، ولی راهی نبود که مالک بازارهای یک کشور مشخص را از فهرست ببیند. بند نقشهٔ کار: صافی کشور در سرور روی فهرست دیده‌بان (`?country=DE` کنار `?gaps=new`) — فقط بازارهای همان کشور دو حرفی برگردند، کشور بد ۴۰۰ بگیرد، هر دو صافی با هم کار کنند، پاسخ بی‌هویت بماند و صفحه همان پاسخ سرور را با متن خالی خودش نشان دهد.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۷۳۸ → ۷۴۹ سطر): `list` صافی `country = upper(body.country, 60)` را می‌خواند؛ کشور داده‌شدهٔ دو حرفی نباشد (`COUNTRIES.test(country)`) ۴۰۰ «the country filter is two letters: IR, DE…»؛ پس از صافی `gaps` اگر `country` باشد فقط ردیف‌های `one.country === country` می‌مانند و `count = kept.length`؛ پاسخ `{ok, storage, count, gaps, country, watches, note}` با میدان تازهٔ `country`؛ دو صافی با هم در سرور کار می‌کنند و پاسخ بی‌هویت است.
- `server/index.js`: مسیر `GET /api/watchlist` صافی `String(url.searchParams.get("country") || "").trim()` را کنار `gaps` به `store.watchList` می‌دهد و CSV از همان ردیف‌های فیلترشده سطر می‌سازد؛ شرح مسیر گسترش یافت.
- `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html`: فرم `#wlFilterForm` با `#wlFilterCountryIn` و دکمهٔ «نمایش این کشور»، شنوندهٔ submit در `wireRooms` → `roomLoad("watchlist", "/api/watchlist?country=…")` (و با ورودی خالی فهرست کامل)، واژه‌های دوزبانهٔ `wlCountryShow` («Show this country» / «نمایش این کشور») و `wlCountryNone` («No market of this country is on the watch list.» / «هیچ بازاری از این کشور در فهرست دیده‌بان نیست.») در هر دو فرهنگ، و `wlOut()` متن خالی را از `d.country` می‌خواند (سپس `gaps === "new"` و سپس متن پایه).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۷** (چاپی بی‌تغییر؛ ۵ بررسی تازه در بلوک دور ۹۵، همه پس از نخستین `await`: ۴۰۰ برای کشور «Germany» و «D» با بررسی ایستای قاعده؛ تنها بازارهای همان کشور با `country` در پاسخ و بی‌هویت؛ هر دو صافی با هم روی DE/export و FR/import با سمت درست و بی `REQ-C1`/`REQ-C2`؛ رد هم‌زمان صافی بد جفت‌شده؛ بررسی ایستای مسیر و صفحه).
- `tools/http-test.js` **۱۰۸۵** (۱۰۸۰ + ۵ بررسی تازه در `collectionLedgerTest`: ۴۰۰ برای `?country=Germany` و `?country=D`، `?country=de` و `?country=FR` و `?country=OM` با پاسخ هم‌خوان و بی‌هویت، `?gaps=new&country=DE/FR/OM` و `?gaps=old&country=DE` ۴۰۰، CSV `?format=csv&country=FR` با تنها سطر `FR,import`، و برداشتن بازار FR با دلیل).
- `tools/browser-test.js` **۶۴۰** (۶۳۶ + ۲ بررسی تازه در هر اندازه در `roomsScenario`: تلفن DE/TR/OM و دسکتاپ AE/OM/TR؛ فرم صافی تنها بازار همان کشور را نشان می‌دهد و پاسخ سرور هم‌خوان است، صافی ترکیبی `?gaps=new&country=` هر دو را اعمال می‌کند، کشور بی‌بازار متن خالی خودش را نشان می‌دهد، پاک‌کردن صافی هر دو بازار را برمی‌گرداند و برداشتن هر دو فهرست را خالی می‌کند).
- `tools/stage-b-pg-flow-test.js` ۱۴۵ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- **`c2c4479` (job `158869458623`، run `51415234052`) success (2m 28s) در اجرای نخست:** `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۵، `browser-test` ۶۴۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A: `http-test` ۱۰۸۵ (مشتق: ۱۰۸۰ + ۵)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` ۱۱۶۷ (چاپی بی‌تغییر؛ ۵ بررسی تازه پس از نخستین `await`)؛ artifact `browser-shots` ۳۶ فایل 8,500,240 بایت (ID `17698545229`، SHA256 `0d20d6ea06718bf771c5ffba89f827e47f14815f8398daf79994fe8486cf9115`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۰ از ۳۳**؛ سه بند بعدی باز است: یادداشت مالک بر هر بازار زیر نظر، خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و سقف بازارهای زیر نظر برای هر حساب.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحه صافی کشور و صافی شکاف‌های تازه را در یک درخواست ترکیب نمی‌کند (هر کدام جدا از پاسخ سرور؛ ترکیب در HTTP و قواعد آزموده شده)؛ آزمون PG تازه‌ای افزوده نشد (۱۴۵ بی‌تغییر)؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۸۷. دور ۹۶ — یادداشت مالک بر هر بازار زیر نظر (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان (دور ۸۹) هر بازار زیر نظر را با شکاف، تقاضا، دلیل‌ها، خوانش پیشین و تاریخچه می‌دید، ولی مالک جایی نداشت که یادداشت کوتاه خودش را بر همان بازار بنویسد و کنار همان بازار ببیند. بند نقشهٔ کار: یادداشت مالک بر هر بازار زیر نظر (حداکثر ۳۰۰ نویسه) در همان رکورد ذخیره شود، پس از Restart خوانده شود، در ردیف فهرست و CSV کنار همان بازار بیاید، هیچ نام یا ایمیل یا شناسهٔ پرونده‌ای در آن نباشد و برداشتن بازار یادداشت را هم ببرد.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۷۴۹ → ۸۰۴ سطر): `NOTE_MAX = 300`؛ `note(input, who)`: فقط مالک (۴۰۳)، شناسهٔ بازار الزامی (۴۰۰) و ناموجود ۴۰۴، یادداشت trim و حداکثر ۳۰۰ نویسه (وگرنه ۴۰۰ «a note is at most 300 characters»)، بی‌ایمیل (هر `@` ۴۰۰) و بی‌شناسهٔ پرونده (`REQ-…` ۴۰۰)، یادداشت خالی پاک‌کننده؛ یادداشت روی همان رکورد (`current.note = raw`) با `persist` و Audit `watch.note` (`recordTable: "watches"`, `source: "watchlist"`, `before`/`after`)؛ پاسخ `{ok, id, note, watch, storage, audit}`؛ `view` و `rowOf` میدان `note` را کنار کشور و مسیر دارند؛ `csv` سرستون `country,path,note` و سطر هر بازار با یادداشتش؛ `reading` همان رکورد را به‌روز می‌کند پس یادداشت می‌ماند و `remove` رکورد را با یادداشتش می‌برد؛ صادرات `NOTE_MAX`/`note`.
- `server/store.js`: `watchNote(input)` و صادرات `watchNote: guarded(watchNote)`.
- `server/index.js`: کنش تازهٔ `note` در مسیر `POST /api/watchlist` با بررسی حضور `id` و `store.watchNote(wlShared)`؛ شرح مسیر گسترش یافت.
- `server/rbac.js` و `irx-command.html` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۶۷** (چاپی بی‌تغییر؛ ۵ بررسی تازه در بلوک دور ۹۶، همه پس از نخستین `await`: سقف ۳۰۰ و رد ایمیل و شناسهٔ پرونده و ۴۰۳/۴۰۴/۴۰۰ با بررسی ایستای قاعده؛ ذخیره در همان رکورد و ردیف فهرست و CSV کنار بازار با Audit و بی‌هویت؛ ویرایش در جا و نقل‌قول کاما در CSV؛ ماندن با خوانش تازه، پاک‌شدن با یادداشت خالی، رفتن با برداشتن بازار و بازار تازهٔ بی‌یادداشت؛ بررسی ایستای مسیر و store). انتظار CSV بلوک دور ۹۲ هم به سرستون تازه به‌روز شد.
- `tools/http-test.js` **۱۰۹۰** (۱۰۸۵ + ۵ بررسی تازه در `collectionLedgerTest`: اعتبارسنجی ۴۰۰/۴۰۴/۴۰۳، ذخیره و ردیف فهرست و Audit `watch.note` و بی‌هویت، CSV با یادداشت و نقل‌قول کاما، ماندن با خوانش و پاک‌شدن با یادداشت خالی، رفتن با برداشتن بازار و بازار تازهٔ بی‌یادداشت).
- `tools/stage-b-pg-flow-test.js` **۱۴۶** (۱۴۵ + ۱ بررسی تازه در 12k6 پس از Restart واقعی: یادداشت در رکورد `meta` و ردیف فهرست و CSV کنار همان بازار، Audit `watch.note` در `audit_event` و بی‌هویتی پاسخ).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۴۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `9ba6454` (job `158889094046`، run `51420947368`) فقط در `selftest` با خطای نگارشی نام تکراری `wlRead` بود؛ دیگر سوئیت‌ها سبز بودند (از جمله `http-test` ۱۰۹۰ و `stage-b-pg-flow` ۱۴۶). `41a5ffa` اصلاح و CI job `158892406473` (run `51421911748`) **success** (2m 49s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۶، `browser-test` ۶۴۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A: `http-test` ۱۰۹۰ (۱۰۸۵ + ۵)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` ۱۱۶۷ (چاپی بی‌تغییر؛ ۵ بررسی تازه پس از نخستین `await`)؛ artifact `browser-shots` ۳۶ فایل 8,500,544 بایت (ID `17700012268`، SHA256 `18dce6024c4dd8f7963dc9afb939c0b57fa4e3917371222124695c2976f26ed6`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۱ از ۳۳**؛ دو بند بعدی باز است: خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و سقف بازارهای زیر نظر برای هر حساب.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحهٔ فرمان کنش نوشتن یادداشت یا ستون نمایش آن را ندارد (بند فقط قواعد، HTTP و PG خواسته و یادداشت در ردیف فهرست و CSV سرور است)؛ CSV خلاصهٔ دوره‌ای یادداشت را ندارد؛ درون‌بری CSV سرستون سه‌ستونی را همچنان دو ستونی می‌خواند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۸۸. دور ۹۷ — خلاصهٔ هفتگی دیده‌بان در صندوق خروجی (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

اعلان روزانهٔ دیده‌بان (دور ۹۰) هر بازار تازه را جداگانه در صندوق خروجی می‌گذاشت، ولی مالک جمع‌بندی هفتگی نداشت که بازارهای تازه‌ی همان هفته و دلیل هر کدام را یک‌جا نشان دهد. بند نقشهٔ کار: برای هر حساب دارای بازار زیر نظر که در هفته شکاف تازه یا تقاضای تازه داشته، یک ردیف صندوق خروجی روی کانال internal با کلید هفتگی ساخته شود — فهرست بازارهای همان هفته و دلیل هر کدام، بی‌تماس و بی‌شناسهٔ پرونده، یک‌بار در هر هفته برای هر حساب و اجرای دوم همان هفته چیزی نمی‌افزاید.

### پیاده‌سازی (Code)

- `server/watchdigest.js` (جدید، ۲۰۹ سطر): `CHANNEL = "internal"`، `KEY_PREFIX = "WATCHWEEK:"`، `KEEP = 200`، `PATH_FA`؛ `dayOf`/`today`؛ `weekOf` هفتهٔ ISO 8601 روی UTC (`YYYY-Www`)؛ `keyOf(week, accountId)` = `WATCHWEEK:<YYYY-Www>:<account>`؛ `reasonOf(plan)` دلیل هر بازار از `watchlist.rowOf` با همان واژه‌ها (پروندهٔ تازه، مقدار بیشتر، شکاف بازشده یا سمت کمبودِ عوض‌شده)؛ `wordsFor` دوزبانه با هفته و هر بازار و دلیلش، بی‌تماس و بی‌شناسهٔ پرونده؛ `outboxOf` ردیف کانال internal با گیرندهٔ شناسهٔ حساب و کلید هفتگی؛ `read` فقط با `records:all`، روز بد ۴۰۰، گروه بازارهای تازه بر حساب `by`، برای هر حساب یک ردیف با `queued` از صندوق خروجی، بی‌نوشتن.
- `server/store.js`: `watchDigestSources`، `watchDigestRead`، `watchDigestRun` در `serializeWrite`/`changeWith` با `outbox.queue` و Audit `watch.digest` (`recordTable: "outbox"`, `source: "watchlist"`).
- `server/index.js`: مسیر `GET/POST /api/watch-digest`؛ `server/rbac.js`: همان مسیر با `records:all`.
- `server/watchlist.js` و `irx-command.html` تغییری نخواستند (چیزی ارسال نمی‌شود؛ ردیف برای رله در صندوق خروجی می‌ماند).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۵** (۱۱۶۷ + ۸ بررسی همگام تازه: هفتهٔ ISO و کلید هفتگی/حسابی با مرزهای سال؛ ۴۰۳ حساب فروش و ۴۰۰ روز بد؛ یک ردیف برای هر حساب دارای بازار تازه با بازارها و دلیل‌ها و بی‌شناسهٔ پرونده؛ شکاف با سمت کمبودِ عوض‌شده و بیرون‌ماندن بازار بی‌تازه؛ واژه‌های دوزبانه با اسکن `bypass` بی‌نشان؛ ردیف صندوق خروجی روی کانال internal با کلید هفتگی؛ اجرای دوم همان هفته، حساب دیگر و هفتهٔ بعد؛ بررسی ایستای مسیر و store).
- `tools/http-test.js` **۱۰۹۶** (۱۰۹۰ + ۶ بررسی تازه در `collectionLedgerTest`: ۴۰۱/۴۰۳/۴۰۰، برنامهٔ GET با بازار DE/import تازه و کلید هفتگی، اجرای POST و `outboxId`، ردیف `/api/outbox` با متن بازارها و دلیل‌ها و بی‌تماس، اجرای دوم همان روز بی‌افزودن، هفتهٔ بعد ردیف تازه).
- `tools/stage-b-pg-flow-test.js` **۱۴۷** (۱۴۶ + ۱ بررسی تازه در 12k7 پس از Restart واقعی: پروندهٔ تازه بازار را تازه می‌کند، POST ردیف صندوق خروجی در جدول `outbox` با `to_ref` حساب و کلید هفتگی می‌سازد، اجرای دوم چیزی نمی‌افزاید و `audit_event` یک ردیف `watch.digest` دارد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۴۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `397db34` (job `159326145557`، run `51552022804`) فقط در `selftest` با دو بررسی بود: واژهٔ مفرد دلیل تقاضای تازه در ماژول «ask» به‌جای «asks» بود؛ دیگر سوئیت‌ها سبز بودند (از جمله `http-test` ۱۰۹۶ و `stage-b-pg-flow` ۱۴۷). `52afbcd` اصلاح و CI job `159330254112` (run `51553275903`) **success** (2m 51s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۷، `browser-test` ۶۴۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A: `http-test` ۱۰۹۶ (۱۰۹۰ + ۶)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` ۱۱۷۵ (۱۱۶۷ + ۸ بررسی همگام)؛ artifact `browser-shots` ۳۶ فایل 8,500,179 بایت (ID `17754738114`، SHA256 `1e8c079e68917ab8b24774c756343ecd638c62d08f1f9c7c56486ad457dfbc09`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۲ از ۳۳**؛ یک بند بعدی باز است: سقف بازارهای زیر نظر برای هر حساب.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحهٔ فرمان کنش یا نمایشی برای خلاصهٔ هفتگی ندارد؛ چیزی ارسال نمی‌شود و ردیف برای رله در صندوق خروجی می‌ماند؛ هفته روی UTC و ISO 8601 است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۸۹. دور ۹۸ — سقف بازارهای زیر نظر برای هر حساب (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان (دور ۸۹) تا این دور بی‌سقف بود و یک حساب می‌توانست هر شمار بازار را روی آن بگذارد. آخرین بند باز نقشهٔ کار: شمردن بازارهای هر حساب روی فهرست دیده‌بان سقف داشته باشد (۵۰ بازار)؛ افزودن بیش از سقف در سرور با ۴۰۹ و خطای نوشته رد شود، درون‌بری متن هم از همین سقف پیروی کند و برداشتن بازار جای تازه باز کند. آزمون قواعد، HTTP و PG.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۸۰۴ → ۸۳۶ سطر): `ACCOUNT_CAP = 50` و صادرات آن؛ `countOf(all, accountId)` شمار رکوردهایی که `by` آن‌ها همان حساب است (`text(accountId, 80) || "owner"`)؛ `capError(how)` پاسخ `{ok: false, cap: true, status: 409}` با متن «this account keeps at most 50 watched markets: …» («take one off to add another» برای افزودن و «take one off or import fewer» برای درون‌بری)؛ `add` پس از بررسی تکراری‌بودن با `countOf(all, actor.id) >= ACCOUNT_CAP` خطای سقف می‌دهد (قفل ادعا در `finally` آزاد می‌شود و چیزی نوشته نمی‌شود)؛ `importText` پس از نگاشت بازارهای موجود کلیدهای تازهٔ یکتا را در `pending` می‌شمارد و اگر `countOf(all, actor.id) + Object.keys(pending).length > ACCOUNT_CAP` باشد ۴۰۹ با بی‌درون‌بری می‌دهد؛ سطر موجود فقط `existing` را می‌افزاید و جای تازه نمی‌گیرد؛ `remove` بی‌تغییر جای تازه باز می‌کند.
- `server/store.js`، `server/index.js`، `server/rbac.js` و `irx-command.html` تغییری نخواستند (مسیر پاسخ ماژول را با `made.status || 400` می‌فرستد و `cap: true` می‌ماند).

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۶** چاپی (۱۱۷۵ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۷۹): بررسی ایستای ماژول؛ پنجاه‌تای افزودن و پنجاه‌ویکمی ۴۰۹ با `cap: true` و متن خطا و حساب دیگر با شمار خودش؛ برداشتن جای تازه باز می‌کند؛ درون‌بری دو سطر تازه روی ۴۹ بازار ۴۰۹ و بی‌افزودن، یک تازه و یک موجود `added: 1` و `existing: 1`، سطر تازه روی ۵۰ باز ۴۰۹.
- `tools/http-test.js` **۱۱۰۰** (۱۰۹۶ + ۴ بررسی تازه در `collectionLedgerTest`: افزودن ۴۹ روی بازار موجود به ۵۰، پنجاه‌ویکمی ۴۰۹ و CSV همان ۵۰، درون‌بری دو سطر تازه ۴۰۹ و درون‌بری موجود تنها `existing`، برداشتن یکی و درون‌بری موفق و سپس ۴۰۹، پاک‌سازی و بازگشت فهرست به همان یک بازار).
- `tools/stage-b-pg-flow-test.js` **۱۴۸** (۱۴۷ + ۱ بررسی تازه در 12k8 پس از Restart واقعی: ۴۹ افزودن، ۴۰۹ پنجاه‌ویکمی، ۴۰۹ درون‌بری دو سطر تازه، آزادشدن جا با برداشتن، ۴۰۹ افزودن بعدی، شمار کلیدهای `irx:watch:%` در `meta` برابر ۵۰ و CSV `x-irx-rows: "50"`، پاک‌سازی و ماندن یک بازار پیشین).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۴۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159343540692` (run `51557292549`) روی `7c84ed8` **success** (2m 31s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۸، `browser-test` ۶۴۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۷۶ چاپی، `http-test` ۱۱۰۰، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,494,159 بایت (ID `17756705800`، SHA256 `4f683634f0adc7408c772c0688f575d14f97bd8509d623be18accbbc63100e10`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۳ از ۳۳ بند پیشین انجام شد** و پنج بند تازهٔ بعدی افزوده شد: مرتب‌سازی فهرست دیده‌بان، شمار سقف در پاسخ فهرست، جست‌وجوی متن در فهرست، برداشتن گروهی بازارهای یک حساب، و جایگزینی یک بازار زیر نظر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحهٔ فرمان نمایشی برای سقف یا شمار بازارهای حساب ندارد؛ سقف بر حسابِ گذاشته‌شده (`by`) است و فهرست همچنان یکتایی کشور و مسیر را در کل حساب‌ها دارد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۰. دور ۹۹ — مرتب‌سازی فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان ردیف‌ها را همیشه با تازه‌ترین خوانش اول برمی‌گرداند و مالک راهی نداشت ترتیب دیگری بخواهد. بند نقشهٔ کار: فهرست دیده‌بان ترتیب سروری بپذیرد: `?sort=` با مقدارهای `country`، `path`، `new` و `old` (پیش‌فرض همان ترتیب کشور و مسیر)؛ مقدار ناشناخته ۴۰۰ با نام مقدارهای مجاز بدهد؛ ترتیب پس از صافی‌های `gaps` و `country` روی ردیف‌های برگشتی اعمال شود؛ پاسخ همچنان بی‌هویت بماند؛ در پنل دیده‌بان صفحهٔ فرمان گزینهٔ انتخاب ترتیب کنار صافی‌ها باشد و فهرست را با همان صافی‌ها و ترتیب از سرور بخواند. آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۸۳۶ → ۸۸۳ سطر): `SORTS = ["country", "path", "new", "old"]` و صادرات آن؛ `orderOf(sort)` چهار ترتیب (کشور و مسیر پیش‌فرض، مسیر و کشور، تازه‌ترین اول، قدیمی‌ترین اول)؛ در `list` مقدار `sort` با `lower` خوانده می‌شود و مقدار ناشناخته ۴۰۰ «the sort of the watch list is one of: country, path, new, old» است؛ ردیف‌ها پیش از برش `KEEP` و پس از صافی‌های `gaps` و `country` مرتب می‌شوند؛ پاسخ میدان `sort` (تهی برای پیش‌فرض) را دارد و بی‌هویت است.
- `server/index.js` (۵۵۱۵ → ۵۵۱۹ سطر): مسیر `GET /api/watchlist` صافی `sort` را به `store.watchList` می‌دهد؛ `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html`: پنج واژهٔ دوزبانهٔ تازه در هر دو فرهنگ (`wlSort`، `wlSortCountry`، `wlSortPath`، `wlSortNew`، `wlSortOld`)؛ گزینهٔ `#wlSortIn` در `#wlFilterForm` با چهار مقدار و پیش‌فرض `country`؛ ساخت نشانی `/api/watchlist` با `country` و `sort` و خواندن از سرور.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۷** چاپی (۱۱۷۶ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۰): بررسی ایستای ماژول و مسیر و صفحه؛ ۴۰۰ با نام چهار مقدار و خواندن بی‌توجه به بزرگی حروف؛ چهار بازار و ترتیب پیش‌فرض و `country`، `path`، `new`، `old`؛ ترتیب پس از صافی `gaps=new` و صافی کشور و ۴۰۰ جفت بد و بی‌هویتی.
- `tools/http-test.js` **۱۱۰۴** (۱۱۰۰ + ۴ بررسی تازه در `collectionLedgerTest`: ۴۰۰ برای `?sort=cheap` و جفت کشور و ترتیب بد، ترتیب پیش‌فرض و `sort=country`، `sort=path` و `new` و `old` بی‌هویت، ترتیب پس از صافی کشور و `gaps=new`، پاک‌سازی و بازگشت به یک بازار).
- `tools/browser-test.js` **۶۴۶** (۶۴۰ + ۳ بررسی تازه در هر اندازه: گزینهٔ `#wlSortIn` با چهار مقدار و پیش‌فرض `country`، ارسال `sort=path` و ردیف‌های مرتب و API همان ترتیب و بی‌هویت، `sort=new` و کشور با `sort=new` و `sort=old` و API `country=…&sort=old`، پاک‌سازی و خالی‌شدن فهرست و بی‌سرریز).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۴۸ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای سرخ `ddd5743` (job `159391203029`، run `51571537600`) فقط در `browser-test` بود: بررسی policy خطای ثبت‌شدهٔ مرورگر برای `/api/watchlist?sort=cheap` را هم دید؛ Stage A و دیگر سوئیت‌ها سبز بودند. `3c69291` اصلاح (درخواست ترتیب بد از صفحهٔ مرورگر برداشته شد و ۴۰۰ در آزمون HTTP ماند) و CI job `159393639345` (run `51572284931`) **success** (2m 32s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۸، `browser-test` ۶۴۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۷۷ چاپی، `http-test` ۱۱۰۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,497,060 بایت (ID `17761692921`، SHA256 `32766dc1e9e7fed141d1459c92fcb5f45b1dd3f5f4fade5859fadea9d5e52aa4`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۴ از ۳۸**؛ چهار بند بعدی باز است: شمار سقف در پاسخ فهرست، جست‌وجوی متن در فهرست، برداشتن گروهی بازارهای یک حساب، و جایگزینی یک بازار زیر نظر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. ترتیب پیش‌فرض از «تازه‌ترین اول» به «کشور و مسیر» شد و `sort=new` ترتیب پیشین را می‌دهد؛ صفحه گزینهٔ ترتیب را پس از هر خواندن نگه نمی‌دارد و به پیش‌فرض `country` برمی‌گردد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۱. دور ۱۰۰ — شمار سقف بازارهای دیده‌بان در پاسخ فهرست (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان هر حساب را از سقف پنجاه بازار با ۴۰۹ آگاه می‌کرد، ولی پاسخ خواندن فهرست نمی‌گفت آن حساب اکنون چند بازار دارد و چند جای خالی مانده. بند نقشهٔ کار: پاسخ GET فهرست دیده‌بان برای حساب واردشده میدان `cap` را داشته باشد: سقف ۵۰، شمار بازارهای همان حساب روی فهرست (`used`) و جای باقی‌مانده (`left = سقف منهای used`، کم نشده از صفر)؛ این شمار از همان قاعدهٔ `by` و ثابت `ACCOUNT_CAP` بیاید تا با رد ۴۰۹ افزودن یکی باشد؛ در پنل دیده‌بان صفحهٔ فرمان کنار عنوان، استفاده از سقف به صورت «used از ۵۰» نشان داده شود و پس از افزودن، برداشتن یا درون‌بری به‌روز شود. آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۸۸۳ → ۹۰۰ سطر): `capOf(all, accountId)` با همان `countOf` و ثابت `ACCOUNT_CAP` پاسخ `{ limit: 50, used, left: Math.max(0, ACCOUNT_CAP - used) }`؛ `list` میدان `cap: capOf(all, actor.id)` را در پاسخ می‌گذارد (سه عدد، بی‌هویت)؛ صادرات `capOf`؛ بند تازه در سرصفحه و توضیح `list`.
- `server/index.js`، `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html` (۱۰۲۴۱ → ۱۰۲۵۲ سطر): `wlCap()` کنار عنوان پنل (`<h2>` و سپس `span#wlCap`) متن «Watch cap: used of 50» / «سقف دیده‌بان: used از ۵۰» را از `d.cap` سرور نشان می‌دهد؛ دو واژهٔ دوزبانهٔ تازه `wlCap` و `wlCapOf` در هر دو فرهنگ؛ شمار پس از افزودن و برداشتن از خواندن دوبارهٔ فهرست از سرور و پس از درون‌بری با خواندن دوباره به‌روز می‌شود.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۸** چاپی (۱۱۷۷ + ۱ بررسی همگام تازه؛ ۴ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۲): بررسی ایستای ماژول و صفحه؛ پاسخ حساب بی‌بازار ۵۰/۰/۵۰؛ دو بازار مالک و یکی حساب دیگر و حساب فروش با شمار خودشان و سه کلید؛ شمار صافی‌شده و کشور بی‌بازار و `capOf` با ۵۲ بازار و `left: 0`؛ برداشتن و درون‌بری تازه و درون‌بری موجود؛ ۵۰ بازار با `used: 50` و `left: 0` و پنجاه‌ویکمی ۴۰۹.
- `tools/http-test.js` **۱۱۰۷** (۱۱۰۴ + ۳ بررسی تازه در `collectionLedgerTest`: پاسخ مالک ۵۰/۱/۴۹ و حساب فروش ۵۰/۰/۵۰ با سه کلید؛ افزودن و درون‌بری و فهرست صافی‌شده؛ برداشتن و بازگشت به بازار نخست).
- `tools/browser-test.js` **۶۵۲** (۶۴۶ + ۳ بررسی تازه در هر اندازه: `#wlCap` کنار `h2` با «0 of 50» و پاسخ سرور؛ افزودن از فرم و «1 of 50» و «2 of 50»؛ برداشتن و درون‌بری و خواندن دوباره و بازگشت به «0 of 50»؛ بی‌خطا و بی‌سرریز).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۴۸ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159403426262` (run `51575215900`) روی `592028b` **success** (2m 40s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۸، `browser-test` ۶۵۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۷۸ چاپی، `http-test` ۱۱۰۷، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,504,585 بایت (ID `17763109883`، SHA256 `0fbfc0ac9a3209a175bb9d3dcf6dcba16748c05eaa13a1052b7da5ddbe39b091`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۵ از ۳۸**؛ سه بند بعدی باز است: جست‌وجوی متن در فهرست، برداشتن گروهی بازارهای یک حساب، و جایگزینی یک بازار زیر نظر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. شمار سقف فقط پس از خواندن فهرست از سرور دیده می‌شود؛ صفحه فرم درون‌بری ندارد و به‌روزشدن شمار پس از درون‌بری با خواندن دوبارهٔ فهرست است؛ CSV همچنان بی‌میدان `cap` است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۲. دور ۱۰۱ — جست‌وجوی متن در فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان صافی‌های شکاف، کشور و ترتیب داشت ولی راهی نبود بازار را با واژه‌ای در یادداشت یا کشور و مسیرش پیدا کرد. بند نقشهٔ کار: صافی `?q=` در سرور، متن trim‌شده تا ۶۰ نویسه که در یادداشت بازار و کشور و مسیر آن بی‌توجه به بزرگی و کوچکی حروف جست‌وجو می‌کند؛ متن بلندتر ۴۰۰؛ کار با gaps و country و sort؛ پاسخ بی‌هویت؛ CSV از همان ردیف‌های صافی‌شده؛ در پنل دیده‌بان ورودی جست‌وجو کنار صافی کشور و خواندن فهرست با q و صافی‌های کنونی. آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۹۰۰ → ۹۲۲ سطر): در `list` مقدار `q` با `lower(body.q, 61)` خوانده می‌شود و متن بیش از ۶۰ نویسه ۴۰۰ «the search of the watch list is at most 60 characters» است؛ فیلتر `q` پس از gaps و country و پیش از ترتیب نهایی ردیف را نگه می‌دارد اگر یادداشت یا کشور یا مسیر آن بی‌توجه به بزرگی حروف شامل q باشد؛ پاسخ میدان `q` را دارد و بی‌هویت است؛ بند تازه در سرصفحه و توضیح `list`.
- `server/index.js` (۵۵۱۹ → ۵۵۲۳ سطر): مسیر `GET /api/watchlist` صافی `q` را به `store.watchList` می‌دهد و CSV از همان `listed.watches` ساخته می‌شود؛ `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html` (۱۰۲۵۲ → ۱۰۲۶۰ سطر): واژهٔ دوزبانهٔ تازه `wlSearch` در هر دو فرهنگ؛ `roomField("wlSearchIn", "wlSearch", …)` در `#wlFilterForm` کنار صافی کشور؛ شنوندهٔ submit همان q و کشور و ترتیب را در نشانی `/api/watchlist` می‌گذارد و از سرور می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۷۹** چاپی (۱۱۷۸ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۲): بررسی ایستای ماژول و مسیر و صفحه؛ ۶۱ نویسه ۴۰۰ و ۶۰ نویسه پذیرفته و جست‌وجوی خالی؛ جست‌وجو در یادداشت و کشور و مسیر با trim و بی‌توجه به بزرگی حروف و بی‌هویتی؛ همنشینی با gaps و country و sort و CSV فقط ردیف‌های منطبق.
- `tools/http-test.js` **۱۱۱۱** (۱۱۰۷ + ۴ بررسی تازه در `collectionLedgerTest`: ۶۱ نویسه ۴۰۰ و ۶۰ نویسه ۲۰۰ و جست‌وجوی خالی؛ یادداشت/کشور/مسیر با q در پاسخ و بی‌هویت؛ همنشینی با کشور و sort و CSV با `x-irx-rows: "1"`؛ پاک‌سازی و بازگشت فهرست به یک بازار).
- `tools/browser-test.js` **۶۵۸** (۶۵۲ + ۳ بررسی تازه در هر اندازه: `#wlSearchIn` کنار صافی کشور و جست‌وجوی «DATES» از فرم و API؛ جست‌وجوی کشور و مسیر «export»؛ همنشینی کشور و q و sort و CSV و پاک‌سازی و بازگشت به فهرست خالی و بی‌سرریز).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۴۸ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159426470947` (run `51582111367`) روی `b4a0fb2` **success** (3m 22s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۸، `browser-test` ۶۵۸ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۷۹ چاپی، `http-test` ۱۱۱۱، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,499,232 بایت (ID `17766957571`، SHA256 `e9fc6ef528fcbfae0e29dc4ad3b52bfb357d0dc8fb75df3a5160e595709e5bbf`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۶ از ۳۸**؛ دو بند بعدی باز است: برداشتن گروهی بازارهای یک حساب، و جایگزینی یک بازار زیر نظر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. جست‌وجو فقط در یادداشت و کشور و مسیر است و در دلیل‌ها یا شمارها نیست؛ صفحه پس از خواندن دوباره ورودی جست‌وجو را نگه نمی‌دارد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۳. دور ۱۰۲ — برداشتن گروهی بازارهای یک حساب (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان برداشتن یک بازار با دلیل و سقف پنجاه بازار برای هر حساب و شمار سقف را داشت، ولی مالک برای خالی‌کردن سهم یک حساب باید بازارها را یکی‌یکی برمی‌داشت. بند نقشهٔ کار: کنش `clear` در `POST /api/watchlist` با شناسهٔ حساب (`accountId`) و دلیل (حداقل دو نویسه)؛ فقط بازارهایی برداشته شوند که `by` آن‌ها همان حساب است؛ پاسخ شمار برداشته‌شده‌ها را بدهد؛ برای هر بازار Audit `watch.remove` با همان دلیل نوشته شود؛ جای سقف همان حساب آزاد شود؛ حساب بی‌بازار یا ناموجود ۴۰۴ و دلیل کوتاه ۴۰۰؛ در پنل دیده‌بان دکمهٔ «برداشتن بازارهای این حساب» با دلیل باشد. آزمون قواعد، HTTP/PG و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۹۲۲ → ۹۸۴ سطر): `clear(input, who)` — فقط مالک (۴۰۳ غیرمالک)، دلیل با حداقل `REASON_MIN` وگرنه ۴۰۰، `accountId` الزامی وگرنه ۴۰۰، بازارهای همان حساب با قاعدهٔ `by` و ۴۰۴ اگر هیچ بازاری نباشد؛ برای هر بازار حذف رکورد از حافظه و روی PostgreSQL از `meta` با `db.deleteMeta`، ساخت Audit `watch.remove` با `recordTable: "watches"`، `source: "watchlist"`، `before` و همان `reason` و `note` و نوشتن همه با `db.appendAudit`؛ پاسخ `{ok: true, accountId, removed, ids, reason, storage, audit}`؛ صادرات `clear`.
- `server/store.js` (۳۹۳۴ → ۳۹۴۳ سطر): `watchClear(input)` و `watchClear: guarded(watchClear)`.
- `server/index.js` (۵۵۲۳ → ۵۵۲۹ سطر): کنش `clear` در فهرست کنش‌های مجاز، بررسی `accountId` با ۴۰۰ و فراخوانی `store.watchClear(wlShared)`.
- `irx-command.html` (۱۰۲۶۰ → ۱۰۲۷۴ سطر): دو واژهٔ دوزبانهٔ تازه `wlAccount` و `wlClear` («برداشتن بازارهای این حساب»)؛ فرم `#wlClearForm` با `roomField("wlAccountIn", "wlAccount", …)` و دکمهٔ `data-room-act='wl-clear'` کنار فیلد دلیل؛ شاخهٔ `wl-clear` در `roomClick` با `accountId` و `wlReasonIn` و خواندن دوبارهٔ فهرست از سرور.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۰** چاپی (۱۱۷۹ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۳): بررسی ایستای ماژول و store و مسیر و صفحه؛ ۴۰۳ و ۴۰۰ و ۴۰۰ و ۴۰۴؛ برداشتن دو بازار یک حساب با دو Audit هم‌دلیل و ماندن بازار حساب دیگر و آزادشدن سقف؛ برداشتن حساب دیگر و درون‌بری دو بازار و برداشتن آن‌ها و ۴۰۴ پایانی.
- `tools/http-test.js` **۱۱۱۴** (۱۱۱۱ + ۳ بررسی تازه در `collectionLedgerTest`: ۴۰۰ دلیل کوتاه و بی‌`accountId` و ۴۰۴ حساب بی‌بازار و ۴۰۳ حساب scoped؛ برداشتن یک بازار با Audit و خالی‌شدن فهرست و سقف و ۴۰۴ بار دوم؛ درون‌بری دو بازار و برداشتن هر دو با Audit و CSV خالی).
- `tools/stage-b-pg-flow-test.js` **۱۵۰** (۱۴۸ + ۲ بررسی تازه در 12k9 پس از Restart واقعی: ۴۰۰ و ۴۰۴؛ افزودن دو بازار و برداشتن حساب با `removed: 2` و دو Audit هم‌دلیل، خالی‌شدن `meta`، دو ردیف `watch.remove` در `audit_event`، سقف ۰ از ۵۰ و ۴۰۴ بار دوم).
- `tools/browser-test.js` **۶۶۲** (۶۵۸ + ۲ بررسی تازه در هر اندازه: وجود `wlAccountIn` و `wlReasonIn` و دکمهٔ `wl-clear` و دو بازار و «2 of 50»؛ پرکردن شناسه و دلیل و زدن دکمه و خالی‌شدن پنل و «0 of 50» و پاسخ سرور و بی‌خطایی و بی‌سرریزی).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159455802446` (run `51590923161`) روی `172289d` **success** (2m 41s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۵۰، `browser-test` ۶۶۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۰ چاپی، `http-test` ۱۱۱۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,502,823 بایت (ID `17768599716`، SHA256 `399154c5f8eb9abac63dcaf94263f5d7c01a5b6bee14bc6b85a3e947ca66c618`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۷ از ۳۸**؛ یک بند بعدی باز است: جایگزینی یک بازار زیر نظر.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحه فهرست حساب‌ها را برای انتخاب نشان نمی‌دهد و شناسهٔ حساب دستی وارد می‌شود؛ حذف رکوردها و نوشتن Audit روی PostgreSQL دو گام جداست نه یک تراکنش واحد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۴. دور ۱۰۳ — جایگزینی یک بازار زیر نظر (آخرین بند نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان برداشتن یک بازار، برداشتن گروهی یک حساب و افزودن بازار تازه را داشت، ولی عوض‌کردن یک بازار با بازاری تازه دو کنش جدا می‌خواست و اگر بازار تازه نامعتبر یا تکراری بود جای بازار کنونی خالی می‌ماند. آخرین بند نقشهٔ کار: کنش `replace` در `POST /api/watchlist` با شناسهٔ بازار کنونی، کشور و مسیر تازه و دلیل برداشتن؛ بازار تازه نخست با همهٔ قواعد `add` بررسی شود (کشور دو حرفی، مسیر مجاز، تکراری نبودن با ۴۰۹) و اگر معتبر بود بازار کنونی با Audit `watch.remove` و دلیل برداشته و بازار تازه با خوانش پیشین و Audit `watch.add` در همان زنجیره نشانده شود؛ اگر نامعتبر یا تکراری باشد هیچ چیز عوض نشود؛ جای سقف همان حساب آزاد بماند و برداشتن و افزودن با هم یک پاسخ ok بدهند؛ در پنل دیده‌بان دکمهٔ «جایگزینی» کنار هر ردیف باشد. آزمون قواعد، HTTP/PG و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۹۸۴ → ۱۰۷۷ سطر): `replace(input, who, sources)` — فقط مالک (۴۰۳ غیرمالک)، دلیل با حداقل `REASON_MIN` وگرنه ۴۰۰، شناسهٔ بازار کنونی الزامی وگرنه ۴۰۰ و ناموجود ۴۰۴، سپس قواعد `add` (کشور دو حرفی، مسیر از چهار مسیر، تکراری ۴۰۹ با همان ردیف)؛ سقف روی فهرست بدون بازار کنونی سنجیده می‌شود؛ رکورد تازه با `baseline` و `by` کنشگر ساخته می‌شود؛ دو خط Audit `watch.remove` (با دلیل) و `watch.add` در یک زنجیره؛ روی PostgreSQL با `db.swapMetaAudited` هر دو تغییر و هر دو Audit در یک تراکنش؛ پاسخ `{ok: true, removed, watch, reason, storage, audit}`؛ صادرات `replace`.
- `server/db.js` (۱۹۰۶ → ۱۹۳۱ سطر): `swapMetaAudited(pool, oldKey, key, value, entries)` و صادرات آن.
- `server/store.js` (۳۹۴۳ → ۳۹۵۴ سطر): `watchReplace(input)` با `watchSources()` و صادرات `watchReplace: guarded(watchReplace)`.
- `server/index.js` (۵۵۲۹ → ۵۵۳۶ سطر): کنش `replace` در فهرست کنش‌های مجاز، بررسی `id` با ۴۰۰ و فراخوانی `store.watchReplace(wlShared)`.
- `irx-command.html` (۱۰۲۷۴ → ۱۰۲۸۴ سطر): واژهٔ دوزبانهٔ تازه `wlReplace` («Replace» / «جایگزینی»)، دکمهٔ `data-room-act='wl-replace|<id>'` کنار هر ردیف و شاخهٔ `wl-replace` در `roomClick` با کشور و مسیر فرم افزودن و فیلد دلیل و خواندن دوبارهٔ فهرست.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۱** چاپی (۱۱۸۰ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۴): بررسی ایستای ماژول و store و db و مسیر و صفحه؛ ۴۰۳ و ۴۰۰ها و ۴۰۴ و ۴۰۹ تکراری با بی‌تغییری؛ جایگزینی موفق با دو Audit و `previous`؛ جایگزینی در سقف ۵۰ با ماندن شمار روی ۵۰ و ۴۰۹ بعدی.
- `tools/http-test.js` **۱۱۱۷** (۱۱۱۴ + ۳ بررسی تازه در `collectionLedgerTest`: امتناع‌ها و ۴۰۹ تکراری؛ جایگزینی موفق با `removed` و `watch` و دو Audit و سقف ۲ از ۵۰؛ پاک‌سازی و فهرست خالی).
- `tools/stage-b-pg-flow-test.js` **۱۵۳** (۱۵۰ + ۳ بررسی تازه در 12k10 پس از Restart واقعی: ۴۰۰/۴۰۴/۴۰۰/۴۰۹ و بی‌تغییری؛ جایگزینی موفق با ردیف قدیمی رفته از `meta`، رکورد تازه با خوانش، و دو ردیف Audit؛ جایگزینی در سقف ۵۰ با ۴۸ بازار و پاک‌سازی).
- `tools/browser-test.js` **۶۶۶** (۶۶۲ + ۲ بررسی تازه در هر اندازه: دکمهٔ «Replace» کنار هر ردیف و فرم؛ جایگزینی ردیف با بازار تازه و ماندن سقف «2 of 50» و پاک‌سازی و فهرست خالی).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159469930999` (run `51595155888`) روی `1319e75` **success** (3m 27s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۵۳، `browser-test` ۶۶۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۱ چاپی، `http-test` ۱۱۱۷، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,503,747 بایت (ID `17772571675`، SHA256 `76f2b97373af85c9ce782cbadf1d6c88cb6a1ca25cbf070ba64628d0c463c6d1`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۸ از ۳۸ بند پیشین انجام شد** و پنج بند تازهٔ بعدی افزوده شد: صافی حساب روی فهرست دیده‌بان، اعلان نزدیک‌شدن به سقف دیده‌بان، بایگانی بازارهای برداشته‌شده، درون‌بری فهرست دیده‌بان با ستون یادداشت، و نمایش خلاصه‌های هفتگی دیده‌بان در پنل.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. دکمهٔ جایگزینی صفحه کشور و مسیر را از فرم افزودن و دلیل را از فیلد دلیل می‌خواند و رکورد تازه به حساب کنشگر (مالک) نوشته می‌شود؛ اگر بازار کنونی از حساب دیگری باشد جای سقف آن حساب آزاد و سقف کنشگر پر می‌شود؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۵. دور ۱۰۴ — صافی حساب روی فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

هر بازار دیده‌بان حسابِ گذاشته‌شده (`by`) را دارد و سقف و شمار سقف و برداشتن گروهی و جایگزینی بر همان حساب کار می‌کنند، ولی فهرست راهی نداشت فقط بازارهای یک حساب را نشان دهد. نخستین بند تازهٔ نقشهٔ کار: صافی `?account=` با شناسهٔ حساب (trim‌شده تا ۸۰ نویسه) که فقط بازارهای همان حساب را برمی‌گرداند (همان قاعدهٔ سقف)؛ با gaps و country و q و sort کار می‌کند، حساب ناشناس فهرست خالی ۲۰۰ می‌دهد، پاسخ میدان `account` دارد و CSV از همان ردیف‌ها ساخته می‌شود؛ در پنل دیده‌بان ورودی شناسهٔ حساب کنار جست‌وجو و خواندن فهرست با همان حساب و صافی‌های کنونی از سرور. آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۰۷۷ → ۱۰۹۷ سطر): در `list` مقدار `account` با `text(body.account, 80)` خوانده می‌شود و پس از صافی‌های gaps و country و q و پیش از ترتیب نهایی ردیف را نگه می‌دارد اگر `(text(one.by, 80) || "owner") === account` باشد (همان قاعدهٔ سقف)؛ پاسخ میدان `account` را دارد و CSV از همان ردیف‌های صافی‌شده ساخته می‌شود؛ بند تازه در سرصفحه و توضیح.
- `server/index.js` (۵۵۳۶ → ۵۵۴۰ سطر): مسیر `GET /api/watchlist` صافی `account` را به `store.watchList` می‌دهد؛ `server/store.js` و `server/rbac.js` تغییری نخواستند.
- `irx-command.html` (۱۰۲۸۴ → ۱۰۲۹۲ سطر): واژهٔ دوزبانهٔ تازه `wlAccountFilter` («Account filter (whose markets)» / «صافی حساب (بازارهای همین حساب)»)؛ `roomField("wlAccountFilterIn", "wlAccountFilter", …)` کنار جست‌وجو در `#wlFilterForm`؛ شنوندهٔ submit همان حساب را کنار `country` و `q` و `sort` در نشانی `/api/watchlist` می‌گذارد.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۲** چاپی (۱۱۸۱ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۸۵): بررسی ایستای ماژول و مسیر و صفحه؛ صافی حساب تنها با دو حساب و حساب ناشناس و trim و برش ۸۰ نویسه و حساب خالی؛ همنشینی با gaps و country و q و بیرون‌ماندن بازار حساب دیگر؛ ترتیب `sort=path` و CSV فقط ردیف‌های حساب و بی‌هویتی.
- `tools/http-test.js` **۱۱۲۰** (۱۱۱۷ + ۳ بررسی تازه در `collectionLedgerTest`: حساب مالک و ناشناس و بلند و خالی؛ همنشینی با کشور و q و sort و CSV؛ پاک‌سازی و فهرست خالی).
- `tools/browser-test.js` **۶۷۰** (۶۶۶ + ۲ بررسی تازه در هر اندازه: ورودی `#wlAccountFilterIn` و دو ردیف و حساب ناشناس با متن خالی و خالی‌کردن حساب؛ همنشینی با q و sort و CSV با `x-irx-rows: "1"` و پاک‌سازی و بی‌سرریز).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۵۳ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159485884083` (run `51599914083`) روی `b14298b` **success** (2m 31s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۵۳، `browser-test` ۶۷۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۲ چاپی، `http-test` ۱۱۲۰، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,498,718 بایت (ID `17774118272`، SHA256 `674edd5b757c9dd4fa4be606f016bb8185dabda0fbb84520bd15c52091500c9e`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۳۹ از ۴۳**؛ چهار بند بعدی باز است: اعلان نزدیک‌شدن به سقف دیده‌بان، بایگانی بازارهای برداشته‌شده، درون‌بری فهرست دیده‌بان با ستون یادداشت، و نمایش خلاصه‌های هفتگی دیده‌بان در پنل.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی حساب بر `by` ذخیره‌شده است و رکورد بی`by` حساب «owner» شمرده می‌شود؛ صفحه فهرست حساب‌ها را برای انتخاب نشان نمی‌دهد و ورودی جست‌وجو و حساب را پس از خواندن دوباره نگه نمی‌دارد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۹۶. دور ۱۰۵ — اعلان نزدیک‌شدن به سقف دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

سقف پنجاه بازار برای هر حساب روی فهرست دیده‌بان کار می‌کرد و پاسخ فهرست شمار `cap` را می‌داد، ولی مالک تا رسیدن به ۵۰ بازار و رد ۴۰۹ هیچ هشداری نداشت. بند بعدی نقشهٔ کار: هرگاه افزودن یا درون‌بری یا جایگزینی یک بازار، حساب را به ۴۰ بازار یا بیشتر (۸۰ درصد سقف ۵۰) برساند، یک اعلان داخلی و یک ردیف صندوق خروجی روی `internal` برای همان حساب با شمار `used` و `left` ساخته شود؛ هر حساب در هر روز یک‌بار با کلید `WATCHCAP:<day>:<account>`، متن بی‌تماس و بی‌شناسهٔ پرونده و چیزی ارسال نمی‌شود؛ اگر شمار همان روز دوباره بالا رفت ردیف تازه نیاید و زیر ۴۰ هیچ اعلانی نباشد. آزمون قواعد، HTTP و PG.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۰۹۷ → ۱۲۰۰ سطر): ثابت‌های `CAP_NEAR = 40` و `CAP_KEY_PREFIX = "WATCHCAP:"`؛ `capKeyOf` کلید روز و حساب را تا ۶۴ نویسه و `capRefOf` شناسهٔ `watchcap:<day>:<account>` را تا ۸۰ نویسه می‌سازد؛ `capWordsFor` متن انگلیسی و فارسی با شمار `used` و `left` و بی‌تماس و بی‌شناسه و بی‌پیوند؛ `capAlertOf` اعلان داخلی با `ownerId` همان حساب و `capOutboxOf` ردیف صندوق خروجی روی `internal` به همان حساب؛ `capPlanFor(all, accountId, at, queuedRows)` با همان قاعدهٔ `capOf` اگر `used >= 40` و ردیفی با همان کلید و وضعیت نه `failed`/`dead` در صندوق نباشد برنامهٔ `{key, day, accountId, used, left, alert, outbox}` می‌دهد؛ `add` و `importText` (تنها با `added > 0`) و `replace` برنامه را روی فهرست پس از کنش با `sources.outbox` در پاسخ زیر `capPlan` می‌گذارند؛ صادرات تازه و بند سرصفحه.
- `server/store.js` (۳۹۵۴ → ۴۰۲۰ سطر): `watchCapQueue` برنامه را در یک `changeWith` به اعلان (`alert-create` و `ownerId` حساب) و `outbox.queue` و Audit `watch.cap` با `after` روز و کلید و حساب و `used` و `left` تبدیل می‌کند، پاسخ را با `capAlert: {key, day, accountId, used, left, alertId, outboxId}` و Audit ترکیبی برمی‌گرداند؛ `watchAdd` و `watchImport` و `watchReplace` در `serializeWrite` با `source.outbox = outboxRows()` اجرا و از `watchCapQueue` می‌گذرند؛ توضیح بخش به‌روز شد.
- `server/index.js` و `server/rbac.js` و `irx-command.html` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۳** چاپی (۱۱۸۲ + ۱ بررسی همگام تازه؛ ۱۱ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۱۹۷): ثابت‌ها و معرفی‌ها و پیوند صندوق؛ زیر ۴۰ بی‌برنامه؛ بازار چهلم با `used: 40` و `left: 10` و کلید و اعلان و ردیف صندوق و متن بی‌تماس؛ صف‌شدن و تکرار ردیف؛ بازار ۴۱ام همان روز بی‌برنامه؛ ردیف `failed` کلید روز را نگه نمی‌دارد؛ روز بعد کلید تازه؛ درون‌بری ۳۸ به ۴۰ برنامه می‌دهد و درون‌بری بی‌بازار تازه نه؛ حساب دیگر کلید و شمار خودش را دارد؛ جایگزینی در ۴۰ برنامه می‌دهد و شمار ۴۰ می‌ماند؛ جایگزینی در ۳۹ بی‌برنامه.
- `tools/http-test.js` **۱۱۲۴** (۱۱۲۰ + ۴ بررسی تازه در `collectionLedgerTest` پیش از آزمون سقف: ۳۸ افزودن تا ۳۹ بازار بی‌اعلان؛ درون‌بری تا ۴۰ اعلان و ردیف صندوق داخلی با شمار و کلید روز؛ افزودن و جایگزینی همان روز بی‌ردیف دوم؛ پاک‌سازی و ماندن بازار نخست).
- `tools/stage-b-pg-flow-test.js` **۱۵۷** (۱۵۳ + ۴ بررسی تازه روی PostgreSQL: حساب مالک تازه با ثبت عامل دوم؛ ۳۹ افزودن بی‌ردیف و `meta` ۳۹؛ بازار چهلم ردیف جدول‌های `outbox` و `alerts` و `meta` کانال و مالک و Audit `watch.cap` و اعلان حالت؛ بازار ۴۱ام بی‌ردیف دوم و یکی‌ماندن کلید حساب پیشین؛ پاک‌سازی و `meta` صفر).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۷۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای نخست روی `0935e77` (job `159526857197`، run `51612163878`) در گام `stage-b-pg-flow` شکست خورد چون حساب مالک تازه برای پذیرش دعوت به عامل دوم نیاز داشت؛ در `a395344` ثبت عامل دوم با `server/mfa.js` به آزمون افزوده شد.
- CI job `159530310110` (run `51613191974`) روی `a395344` **success** (2m 30s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۵۷، `browser-test` ۶۷۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۳ چاپی، `http-test` ۱۱۲۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,503,169 بایت (ID `17778627827`، SHA256 `73d33f270b03d16666bdffb179c07d2fd2fe883f9ede2da946baf65224b9c8b4`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۰ از ۴۳**؛ سه بند بعدی باز است: بایگانی بازارهای برداشته‌شده، درون‌بری فهرست دیده‌بان با ستون یادداشت، و نمایش خلاصه‌های هفتگی دیده‌بان در پنل.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. اعلان نزدیک‌به‌سقف تنها در صف صندوق خروجی می‌نشیند و چیزی ارسال نمی‌شود؛ متن اعلان کشور و مسیر بازار را نام نمی‌برد و تنها شمار `used` و `left` را می‌دهد؛ صفحهٔ فرمان تغییری نخواست؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۹۷. دور ۱۰۶ — بایگانی بازارهای برداشته‌شده (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

هر بازار دیده‌بان با `remove`، `clear` یا `replace` از فهرست می‌رفت و تنها خط Audit با دلیلش می‌ماند؛ خود بازار با کشور و مسیر و یادداشت و حساب و زمان برداشتن جایی برای خواندن نداشت. بند بعدی نقشهٔ کار: هر بازار برداشته‌شده به صورت عکس فوری در بایگانی بماند — کشور، مسیر، یادداشت، `by`، زمان برداشتن و دلیل؛ بایگانی تا ۲۰۰ ردیف تازه‌ترین نگه داشته شود و پس از Restart از همان `meta` خوانده شود؛ مسیر `GET /api/watch-archive` فقط برای مالک با صافی‌های `account` و `from` و `to` و `format=json|csv` باشد، ردیف‌ها کشور و مسیر و یادداشت و زمان برداشتن و دلیل و حساب را بدهند و CSV سرستون `country,path,note,removedAt,reason,account` داشته باشد؛ بازهٔ نامعتبر ۴۰۰ و حساب scoped ۴۰۳ بگیرد. آزمون قواعد، HTTP و PG.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۲۰۰ → ۱۳۷۲ سطر): `ARCHIVE_KEY = "irx:watcharchive"`، `ARCHIVE_KEEP = 200` و `ARCHIVE_CSV_HEAD`؛ `archiveSnap` عکس فوری با کشور و مسیر و یادداشت و `by` و زمان و دلیل؛ `archiveRowOf` و `archiveView` با میدان `account`؛ `archiveLoad`/`archivePush` خواندن و نوشتن همان کلید در `meta` روی PostgreSQL (و کش فرایند در حالت حافظه) و نگه‌داشتن ۲۰۰ ردیف تازه‌ترین؛ `remove`، `clear` و `replace` پس از کنش موفق عکس فوری را می‌افزایند؛ `realDay` و `archiveRead` (فقط مالک، `account` تا ۸۰ نویسه، `from`/`to` اختیاری روز واقعی و `from <= to` وگرنه ۴۰۰) و `archiveCsv`؛ صادرات تازه و بند سرصفحه.
- `server/store.js` (۴۰۲۰ → ۴۰۳۸ سطر): `watchRemove` و `watchClear` در `serializeWrite`؛ `watchArchiveRead` و صادرات آن؛ توضیح بخش به‌روز شد.
- `server/index.js` (۵۵۴۰ → ۵۵۹۱ سطر): مسیر `GET /api/watch-archive` با ۴۰۵ متد دیگر، ۴۰۱ بی‌نشانی، ۴۰۳ نقش دیگر، ۴۰۴/۴۰۰ بازه و format و پاسخ CSV با `x-irx-rows`؛ `server/rbac.js` و `irx-command.html` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۴** چاپی (۱۱۸۳ + ۱ بررسی همگام تازه؛ ۵ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۲۰۳): بررسی ایستای کلید و سقف و سرستون و مسیر؛ `remove` عکس فوری با یادداشت و `by` و زمان و دلیل و CSV با یادداشت گیومه‌شده؛ `clear` عکس فوری برای هر بازار؛ `replace` عکس فوری بازار برداشته‌شده و نبودن بازار تازه؛ صافی حساب و بازه، بازهٔ نامعتبر ۴۰۰، فقط مالک و ۴۰۳ نقش دیگر؛ سقف ۲۰۰ ردیف تازه‌ترین.
- `tools/http-test.js` **۱۱۲۷** (۱۱۲۴ + ۳ بررسی تازه در `collectionLedgerTest`: پنج عکس فوری از remove و clear و replace و فهرست خالی؛ صافی حساب و بازه و خطاهای ۴۰۰/۴۰۱/۴۰۳/۴۰۵؛ CSV با سرستون و `x-irx-rows` و یادداشت دارای ویرگول در گیومه).
- `tools/stage-b-pg-flow-test.js` **۱۶۰** (۱۵۷ + ۳ بررسی تازه روی PostgreSQL: عکس فوری پیش از Restart در `meta` و خواندن آن پس از Restart واقعی؛ عکس فوری‌های clear و replace پس از Restart در `meta` و پاسخ مالک، تازه‌ترین اول و ≤ ۲۰۰ و بی‌تماس؛ صافی‌ها و CSV و ۴۰۰/۴۰۱/۴۰۳/۴۰۵).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۷۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159557131003` (run `51621181777`) روی `d22e4d2` **success** (2m 47s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` ۶۷۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۴ چاپی، `http-test` ۱۱۲۷، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,499,889 بایت (ID `17782267376`، SHA256 `73d4f5c41caf8ad72c4acd8697c602f79c2a5122992c38b13bb5d806e7639afa`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۱ از ۴۳**؛ دو بند بعدی باز است: درون‌بری فهرست دیده‌بان با ستون یادداشت، و نمایش خلاصه‌های هفتگی دیده‌بان در پنل.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بایگانی صفحهٔ فرمان ندارد و تنها از مسیر HTTP خوانده می‌شود؛ متن دلیل را مالک می‌نویسد و اسکن تماس روی آن انجام نمی‌شود؛ نوشتن بایگانی روی PostgreSQL در تراکنش جدا از حذف بازار است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۹۸. دور ۱۰۷ — درون‌بری فهرست دیده‌بان با ستون یادداشت (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

درون‌بری فهرست دیده‌بان تنها دو ستون `country,path` را می‌پذیرفت و یادداشت مالک از راه درون‌بری روی بازار تازه نمی‌آمد؛ CSV برون‌بری‌شده هم سرستون `country,path,note` داشت و با یادداشت‌های دارای ویرگول دوباره درون‌بری‌پذیر نبود. بند بعدی نقشهٔ کار: درون‌بری ستون سوم اختیاری یادداشت را هم بپذیرد — هر سطر `country,path` یا `country,path,note`؛ یادداشت با همان قواعد یادداشت مالک سنجیده شود (trim تا ۳۰۰ نویسه، بی `@`، بی `REQ-`، وگرنه ۴۰۰ با شمارهٔ سطر) و سطر دو ستونی بی‌یادداشت بماند؛ بازار موجود دوباره نشانده نشود و یادداشتش عوض نشود و در `existing` شمرده شود؛ بازار تازه با یادداشت و خوانش پیشین ذخیره شود؛ CSV برون‌بری‌شده با سرستون `country,path,note` دوباره درون‌بری‌پذیر باشد. آزمون قواعد و HTTP.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۳۷۲ → ۱۴۸۰ سطر): `noteProblem` قاعدهٔ یادداشت واحد برای `note()` و درون‌بری؛ `recordsOf` خوانندهٔ رکوردهای CSV با فیلد گیومه‌دار و ویرگول و گیومهٔ دوتایی و خط تازه و شمارهٔ سطر فیزیکی و ۴۰۰ برای گیومهٔ بسته‌نشده؛ `linesOf` ۲ یا ۳ ستون، رد سرستون `country,path` یا `country,path,note`، بررسی کشور و مسیر و یادداشت با ۴۰۰ دارای میدان `line` و پیام شماره‌دار و بررسی همهٔ سطرها پیش از نوشتن؛ `importText` ذخیرهٔ یادداشت بازار تازه با خوانش پیشین، بی‌تغییری یادداشت بازار موجود و شمردن آن در `existing` و یادداشت خالی سطر دو ستونی؛ صادرات `recordsOf`/`noteProblem` و توضیح `csv`/`linesOf`/`importText` و بند سرصفحه.
- `server/index.js` و `server/store.js` و `server/rbac.js` و `irx-command.html` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۵** چاپی (۱۱۸۴ + ۱ بررسی همگام تازه؛ ۳ بررسی تازهٔ دیگر پس از نخستین `await` — شمارشی ۱۲۰۷): ستون سوم اختیاری و ویرگول و گیومه و خط تازهٔ درون گیومه و هر دو سرستون و خالی‌بودن یادداشت سطر دو ستونی؛ قواعد یادداشت و خطای ۴۰۰ دارای شمارهٔ سطر بی‌درون‌بری جزئی؛ ذخیرهٔ یادداشت بازار تازه با خوانش پیشین و بی‌تغییری یادداشت موجود و شمردن در `existing`؛ برون‌بری CSV و درون‌بری دوباره با بازگشت همهٔ یادداشت‌ها.
- `tools/http-test.js` **۱۱۳۰** (۱۱۲۷ + ۳ بررسی تازه در `collectionLedgerTest`: درون‌بری سه‌ستونی ۴ تازه و ۲ موجود با یادداشت trim‌شده و گیومه‌دار و سطر دو ستونی بی‌یادداشت؛ یادداشت بلند/`@`/`REQ-` ۴۰۰ با شمارهٔ سطر و بی‌افزودن بازار؛ CSV برون‌بری‌شده پس از `clear` دوباره درون‌بری شد و همهٔ یادداشت‌ها و ۵ بازار بازگشت و پاک‌سازی شد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/browser-test.js` ۶۷۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159572691239` (run `51625821957`) روی `09216b2` **success** (2m 43s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` ۶۷۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۵ چاپی، `http-test` ۱۱۳۰، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,497,991 بایت (ID `17784252893`، SHA256 `86bb5bdc8c172538194ea1af29de1b2dac3caa7322178d9028343e9b3fa1a21a`).

### جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۲ از ۴۳**؛ یک بند بعدی باز است: نمایش خلاصه‌های هفتگی دیده‌بان در پنل.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. یادداشت بازار موجود در درون‌بری عمداً عوض نمی‌شود؛ خانه‌ای که با `=`, `+` یا `-` آغاز شود در CSV با یک `'` دفاعی می‌آید و درون‌بری همان `'` را نگه می‌دارد؛ درون‌بری همچنان فقط برای مالک است و صفحه‌ای نخواسته شد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۹۹. دور ۱۰۸ — نمایش خلاصه‌های هفتگی دیده‌بان در پنل (آخرین بند نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصهٔ هفتگی دیده‌بان با کلید `WATCHWEEK:` در صندوق خروجی صف می‌شد، ولی `GET /api/watch-digest` ردیف‌های صف‌شده را با بازارها و دلیل‌ها و زمان صف‌شدن برنمی‌گرداند و پنل دیده‌بان هم نمایشی برای آن‌ها نداشت. آخرین بند نقشهٔ کار: خوانش `GET /api/watch-digest` ردیف‌های صف‌شدهٔ خلاصهٔ هفتگی در صندوق خروجی با کلید `WATCHWEEK:` را هم برگرداند — هفته، حساب، بازارهای همان هفته با دلیل هر کدام و زمان صف‌شدن، بی‌تماس و بی‌شناسهٔ پرونده؛ در پنل دیده‌بان صفحهٔ فرمان فهرست خلاصه‌های هفتگی هر حساب با دکمهٔ خواندن نشان داده شود و پس از زدن دکمه از سرور خوانده شود؛ دسترسی همچنان `records:all` بماند، POST همان رفتار را داشته باشد و چیزی ارسال نشود. آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdigest.js` (۲۰۹ → ۲۹۲ سطر): `weekOfKey` هفته را از کلید `WATCHWEEK:` می‌خواند؛ `marketsFromBody` بازارها و دلیل‌ها را از واژه‌های خود ردیف برمی‌گرداند؛ `queuedDigestOf` و `queuedDigestsOf` ردیف‌های صف‌شده را به `{key, week, accountId, count, markets, queuedAt, at}` تازه‌ترین‌اول و حداکثر ۲۰۰ تبدیل می‌کنند؛ `read()` میدان `queuedDigests` را کنار پاسخ پیشین برمی‌گرداند؛ دسترسی `records:all` و POST بی‌تغییر است و چیزی ارسال نمی‌شود؛ صادرات تازه.
- `irx-command.html` (۱۰۲۹۲ → ۱۰۳۴۵ سطر): واژه‌های دوزبانهٔ خلاصه‌های هفتگی، `wlQueuedAt`، `wlDigestOut()` با جدول هفته و حساب و بازارها و دلیل هر کدام و زمان صف‌شدن، و در پنل دیده‌بان دکمهٔ `wd-load` و `div#wlDigestOut` و شاخهٔ `roomClick` که `/api/watch-digest` را از سرور می‌خواند.
- `server/index.js` و `server/store.js` و `server/rbac.js` تغییری نخواستند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۷** چاپی (۱۱۸۵ + ۲ بررسی همگام تازه — شمارشی ۱۲۰۹): خوانش ردیف‌های `WATCHWEEK:` صندوق خروجی با هفته و حساب و بازارها و دلیل‌ها و زمان صف‌شدن، تازه‌ترین‌اول، بیرون‌ماندن کلید دیگر، بی‌تغییری `rows`/`queued`، بی `@`/`REQ-`/شناسهٔ پرونده/ایمیل/تلفن؛ بررسی ایستای ماژول و مسیر و store و دکمه و جدول و هر دو فرهنگ.
- `tools/http-test.js` **۱۱۳۱** (۱۱۳۰ + ۱ بررسی تازه: `GET /api/watch-digest` دو هفتهٔ صف‌شده را با کلید و هفته و حساب و زمان و بازار DE/import و دلیل gap changed و بی‌تماس و بی‌شناسهٔ پرونده برمی‌گرداند و POST همان رفتار را دارد).
- `tools/browser-test.js` **۶۷۲** (۶۷۰ + ۱ بررسی تازه در هر اندازه: هر اندازه بازار و هفتهٔ خود؛ افزودن بازار و پرونده و POST خلاصه، پاسخ GET با `queuedDigests` و بی‌تماس و بی‌شناسهٔ پرونده؛ دکمهٔ خواندن پنل جدول هفته و حساب و بازار و دلیل و زمان صف‌شدن را از سرور می‌خواند با بی‌خطایی و بی‌سرریزی؛ برداشتن بازار).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- CI job `159590353442` (run `51631109297`) روی `ad2a9ed` **success** (2m 47s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` ۶۷۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۷ چاپی، `http-test` ۱۱۳۱، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` ۳۶ فایل 8,498,939 بایت (ID `17787465446`، SHA256 `9fb847b85d1f0dcd5cc2030e25838fb4ae4815ae11b22b84dad3c86d883c3181`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. همهٔ ۴۳ بند پیشین نقشهٔ کار انجام شد و چهار بند تازهٔ بعدی افزوده شد (۴۳ از ۴۷): نمایش بایگانی بازارهای برداشته‌شده در پنل دیده‌بان، برون‌بری CSV خلاصه‌های هفتگی دیده‌بان، خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی، و بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ هیچ‌کدام صفحهٔ تازه‌ای نمی‌خواهد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بازارها و دلیل‌های ردیف‌های صف‌شده از واژه‌های همان ردیف صندوق خروجی خوانده می‌شوند و اگر متن یک ردیف به سقف ۴۰۰۰ نویسه بُرش خورده باشد بازارهای پایانی کامل نمی‌آیند؛ فهرست ۲۰۰ تازه‌ترین را نشان می‌دهد؛ چیزی ارسال نمی‌شود و ردیف‌ها برای رله در صندوق خروجی می‌مانند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۱۰۰. دور ۱۰۹ — نمایش بایگانی بازارهای برداشته‌شده در پنل دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بایگانی بازارهای برداشته‌شده در دور ۱۰۶ روی `server/watchlist.js` و مسیر `GET /api/watch-archive` ساخته شد، ولی پنل دیده‌بان صفحهٔ فرمان نمایشی برای آن نداشت. بند تازهٔ نقشهٔ کار: در پنل دیده‌بان صفحهٔ فرمان بخش بایگانی اضافه شود: دکمهٔ خواندن، `GET /api/watch-archive` را با صافی‌های `account` و `from` و `to` از سرور می‌خواند و ردیف‌های کشور، مسیر، یادداشت، زمان برداشتن، دلیل و حساب را نشان می‌دهد؛ دکمهٔ دریافت CSV همان صافی‌ها را با `format=csv` می‌خواند؛ خطای سرور و حالت خالی و بی‌سرریزی در تلفن و دسکتاپ؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `irx-command.html` (۱۰۳۴۵ → ۱۰۴۳۹ سطر): واژه‌های دوزبانهٔ `wlArchiveTitle` و `wlArchiveHint` و `wlArchiveAccount` و `wlArchiveFrom` و `wlArchiveTo` و `wlArchiveLoad` و `wlArchiveCsv` و `wlArchiveCountry` و `wlArchivePath` و `wlArchiveNote` و `wlArchiveRemoved` و `wlArchiveReason` و `wlArchiveAccountCol` و `wlArchiveNone`؛ `wlArchiveUrl(format)` نشانی `/api/watch-archive` را از مقدار تایپ‌شدهٔ `wlArchiveAccountIn` و `wlArchiveFromIn` و `wlArchiveToIn` با `account` و `from` و `to` و برای CSV با `format=csv` می‌سازد؛ `wlArchiveOut()` جدول کشور و مسیر و یادداشت و زمان برداشتن (`wlQueuedAt`) و دلیل و حساب را از `ROOM.data.watchArchive.rows` می‌سازد و حالت خالی `wlArchiveNone` دارد؛ بخش بایگانی در پنل دیده‌بان کنار `#wlDigestOut` با `roomNote("watchArchive")` و فرم `#wlArchiveForm` و سه ورودی `roomField` و دکمهٔ خواندن و دکمهٔ `data-wacsv='1'` و `div#wlArchiveOut` آمد؛ شنوندهٔ submit فرم `roomLoad("watchArchive", wlArchiveUrl("json"))` را می‌خواند؛ `[data-wacsv]` در `onClick` همان صافی را با `format=csv` می‌خواند و فایل `irx-watch-archive.csv` را با `download` و پیام `saved` می‌دهد و خطای سرور را با `IRX_ERROR.text` نشان می‌دهد.
- `server/index.js` و `server/watchlist.js` و `server/store.js` و `server/rbac.js` تغییری نخواستند: مسیر `GET /api/watch-archive` و صافی‌ها و CSV و ۴۰۱/۴۰۳/۴۰۴/۴۰۵/۴۰۰ از دور ۱۰۶ آماده است.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۸۸** چاپی (۱۱۸۷ + ۱ بررسی همگام تازه — شمارشی ۱۲۱۰): بررسی ایستای مسیر و `store.watchArchiveRead(` و `archiveRead`/`archiveCsv` و فرم و سه ورودی از راه `roomField` و `div#wlArchiveOut` و دکمهٔ `data-wacsv='1'` و خواندن JSON و CSV و نام فایل و هر ۱۴ واژه در هر دو فرهنگ.
- `tools/http-test.js` **۱۱۳۳** (۱ بررسی تازه: صافی هم‌زمان `account` و بازهٔ امروز `from`/`to` همان شمار و ردیف‌های همان حساب را می‌دهد و CSV با همان صافی‌ها سرستون `country,path,note,removedAt,reason,account` و `x-irx-rows` برابر و فقط ردیف‌های همان حساب را دارد).
- `tools/browser-test.js` **۶۷۴** (۶۷۲ + ۱ بررسی تازه در هر اندازه: هر اندازه کشور خود؛ افزودن بازار با مسیر service و یادداشت و برداشتن با دلیل؛ فرم بایگانی پنل جدول کشور و مسیر و یادداشت و زمان برداشتن و دلیل و حساب را بی‌خطا و بی‌سرریز نشان می‌دهد؛ حساب `USR-NOBODY` حالت خالی را می‌دهد؛ دکمهٔ CSV نشانی `/api/watch-archive` با `account` و `from` و `to` و `format=csv` و دریافت `irx-watch-archive.csv` را می‌دهد؛ روز نامعتبر خطای سرور را بی‌سرریز نشان می‌دهد، خطای مرورگرِ همان درخواست پاک می‌شود و با یک خواندن معتبر خطای پنل هم پاک می‌شود).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- اجرای نخست `a0181c6` (job `159604723298`، run `51635402217`) **failed** (2m 45s): `http-test` **۱۱۳۳** سبز، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `firefox-test` ۹۲؛ دو شکست آزمونی: در `selftest` سه شناسهٔ ورودی با `id='…'` جست‌جو می‌شدند در حالی که `roomField` می‌سازدشان، و در `browser-test` خطای بایگانی در `ROOM.error` می‌ماند و بررسی بعدی فرصت‌ها آن را می‌دید؛ هر دو در `3b7880f` رفع شدند.
- `3b7880f` (job `159607207475`، run `51636145569`) **success** (2m 56s) در اجرای نخست پس از رفع: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` ۶۷۴ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۸۸ چاپی، `http-test` ۱۱۳۳، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` 8,496,295 بایت (ID `17789230843`، SHA256 `f0e9816c5f924ae7a94664d4bad71b37b663ca9f555541c489ab90c6be5aabcf`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۴ از ۴۷**؛ سه بند بعدی باز: برون‌بری CSV خلاصه‌های هفتگی دیده‌بان، خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی، و بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ هیچ‌کدام صفحهٔ تازه‌ای نمی‌خواهد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. پنل بایگانی فقط‌خواندنی است و همان ۲۰۰ ردیف تازه‌ترین بایگانی را با صافی‌های حساب و روزهای واقعی نشان می‌دهد؛ حذف ردیف بایگانی و بازگردانی بازار بندهای بعدی نقشهٔ کارند؛ CSV همان صافی فرم را می‌خواند و چیزی را تغییر نمی‌دهد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۱۰۱. دور ۱۱۰ — برون‌بری CSV خلاصه‌های هفتگی دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصه‌های هفتگی صف‌شدهٔ دیده‌بان در پنل دیده‌بان صفحهٔ فرمان دیده می‌شدند، ولی راهی برای گرفتن همان ردیف‌ها به صورت فایل CSV نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-digest` با `format=csv` ردیف‌های صف‌شدهٔ `WATCHWEEK` را با سرستون `week,account,country,path,reasons,queuedAt` بدهد، بی‌تماس و بی‌شناسهٔ پرونده، و `format` ناشناخته ۴۰۰ بگیرد؛ در پنل دیده‌بان کنار فهرست خلاصه‌های هفتگی دکمهٔ دریافت CSV باشد که همان فایل را از سرور بگیرد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdigest.js` (۲۹۲ → ۳۵۲ سطر): `CSV_HEAD = ["week", "account", "country", "path", "reasons", "queuedAt"]`؛ `defuse` و `cell`؛ `rows(report)` سرستون و یک ردیف برای هر بازار هر خلاصهٔ صف‌شده از `queuedDigests` می‌سازد (هفته، حساب، کشور، مسیر، دلیل‌ها پیوسته با `; ` و زمان صف‌شدن) و برای خلاصهٔ بی‌بازار یک ردیف با سلول‌های خالی بازار می‌گذارد؛ `csv(report)` خروجی را با BOM و سرستون و ردیف‌ها می‌دهد؛ صادرات `CSV_HEAD`/`rows`/`csv` و به‌روزرسانی بند سرصفحه.
- `server/index.js` (۵۵۹۱ → ۵۶۱۲ سطر): در مسیر `GET /api/watch-digest` مقدار `format` خوانده می‌شود (`json` یا `csv`، وگرنه ۴۰۰ `format must be json or csv`)؛ برای `csv` پس از `store.watchDigestRead` فایل با `content-type: text/csv; charset=utf-8`، `content-disposition: attachment; filename=irx-watch-digest.csv`، `x-irx-rows` برابر شمار ردیف‌ها و `content-length` فرستاده می‌شود؛ خطای روز همچنان JSON با وضعیت خودش است و POST بی‌تغییر؛ `server/store.js` و `server/rbac.js` بی‌تغییر.
- `irx-command.html` (۱۰۴۳۹ → ۱۰۴۶۰ سطر): واژهٔ دوزبانهٔ `wlDigestCsv` («Download the digest CSV» / «دریافت CSV خلاصه‌ها») در هر دو فرهنگ؛ دکمهٔ `data-wdcsv='1'` در سرصفحهٔ بخش خلاصه‌های هفتگی کنار دکمهٔ خواندن؛ `[data-wdcsv]` در `onClick` و شاخهٔ تازه که `fetch("/api/watch-digest?format=csv")` را می‌خواند، فایل `irx-watch-digest.csv` را با `download` و پیام `saved` می‌دهد و خطای سرور را با `IRX_ERROR.text` نشان می‌دهد. صفحهٔ تازه‌ای ساخته نشد.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۹۰** چاپی (۱۱۸۸ + ۲ بررسی همگام تازه — شمارشی ۱۲۱۲): `CSV_HEAD` و `rows`/`csv` روی سه خلاصهٔ نمونه (یکی با یک بازار، یکی با دو بازار و دلیل دارای ویرگول که گیومه می‌خورد، یکی بی‌بازار): سرستون، یک ردیف برای هر بازار، BOM، نقل‌قول و بی‌اثر‌سازی فرمول، بی `@`/`REQ-`/ایمیل/تلفن؛ و بررسی ایستای مسیر `wdFormat`، `wdRules.csv(listed)`، نام فایل، `store.watchDigestRead(`، دکمهٔ `data-wdcsv='1'`، `fetch("/api/watch-digest?format=csv")`، `download("irx-watch-digest.csv")` و هر دو فرهنگ.
- `tools/http-test.js` **۱۱۳۴** (۱۱۳۳ + ۱: `format=xml` ۴۰۰؛ فایل CSV با `text/csv` و `attachment` و `x-irx-rows` برابر شمار ردیف‌ها و سرستون و ردیف‌های دو هفتهٔ صف‌شده با `DE,import` و دلیل gap changed و بی `@`/`REQ-`/شناسهٔ پرونده؛ روز نامعتبر با CSV ۴۰۰).
- `tools/browser-test.js` **۶۷۶** (۶۷۴ + ۱ بررسی تازه در هر اندازه: زدن دکمهٔ دریافت CSV، نشانی `/api/watch-digest?format=csv` با وضعیت ۲۰۰ و دریافت `irx-watch-digest.csv`؛ خواندن همان فایل از سرور `text/csv` و `attachment` و `x-irx-rows` دست‌کم ۱ و سرستون و هفته و حساب و کشور/import و دلیل `new case` و بی `@`/`REQ-`/شناسهٔ پرونده).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `078e232` (job `159618589253`، run `51639556816`) **success** (3m 0s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` ۶۷۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۹۰ چاپی، `http-test` ۱۱۳۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` 8,502,268 بایت (ID `17790361327`، SHA256 `bde6cd9945d8dd64b81be97f70f7ad2b1f6c4829a457620e14f580607b4c3122`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۵ از ۴۷**؛ دو بند بعدی باز: خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی، و بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ هیچ‌کدام صفحهٔ تازه‌ای نمی‌خواهد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. CSV همان ۲۰۰ ردیف تازه‌ترین خلاصه‌های صف‌شده را یک ردیف برای هر بازار می‌دهد (دلیل‌ها با `; `)، خلاصهٔ بی‌بازار ردیفی با سلول‌های خالی بازار دارد و چیزی نمی‌نویسد یا نمی‌فرستد؛ دسترسی همچنان owner/records:all است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۱۰۲. دور ۱۱۱ — خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و پنل دیده‌بان آماده بود، ولی خلاصهٔ روزانهٔ همان بازارها ساخته نمی‌شد. بند تازهٔ نقشهٔ کار: برای هر حساب دارای بازار زیر نظر که در یک روز شکاف تازه یا تقاضای تازه دارد، یک ردیف صندوق خروجی روی کانال internal با کلید `WATCHDAY:<day>:<account>` و فهرست بازارهای همان روز با دلیل هر کدام ساخته شود؛ `POST /api/watch-daily` صف کند و `GET` آن ردیف‌ها و برنامهٔ روز را فقط با حق `records:all` و بی‌تماس و بی‌شناسهٔ پرونده برگرداند؛ هر حساب در هر روز یک‌بار و اجرای دوم چیزی نمی‌افزاید و چیزی ارسال نمی‌شود؛ در پنل دیده‌بان دکمه‌های خواندن و صف‌کردن خلاصهٔ روزانه باشد؛ آزمون قواعد، HTTP/PG و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdaily.js` (جدید، ۲۷۶ سطر): `CHANNEL = "internal"`، `KEY_PREFIX = "WATCHDAY:"`، `KEEP = 200` و `NOTE`؛ `dayOf`/`today` روز واقعی UTC؛ `keyOf(day, accountId)` کلید `WATCHDAY:<day>:<account>`؛ `reasonOf`/`lineOf`/`wordsFor`/`outboxOf`؛ `dayOfKey`/`marketsFromBody`؛ `queuedDigestOf`/`queuedDigestsOf` فقط ردیف‌های `WATCHDAY:` تازه‌ترین‌اول حداکثر ۲۰۰؛ `read(input, sources, who)` با `records:all` (۴۰۳)، روز نامعتبر ۴۰۰، گروه‌بندی بازارهای دارای شکاف/تقاضای تازه از `watchlist.rowOf` بر حساب و کلید روز و `queued`/`outboxId` از ردیف هم‌کلید و پاسخ `{ok, engine, channel, day, accounts, markets, rows, queuedDigests, counts, note}`؛ صادرات تازه.
- `server/store.js` (۴۰۳۸ → ۴۱۲۷ سطر): `const watchdaily = require("./watchdaily.js")`؛ `watchDailyRead` با منابع `watchDigestSources` و `outboxRows()` و `storage`؛ `watchDailyRun` در `serializeWrite` با `preview` و اجرای دوم بدون ردیف تازه `queued: 0`/`repeated`، و در `changeWith` صف با `outbox.queue(draft, watchdaily.outboxOf(row, at))` و Audit `watch.daily` با `recordTable: "outbox"`، `source: "watchlist"` و `after` روز/حساب/شمار بازارها/کلید؛ صادرات `watchDailyRead` و `watchDailyRun: guarded(watchDailyRun)`.
- `server/index.js` (۵۶۱۲ → ۵۶۷۵ سطر): مسیر `GET/POST /api/watch-daily` با ۴۰۵ متد دیگر، ۴۰۱ بی‌نشانی، ۴۰۳ `refuses(req, res, "records:all")`، `GET` با `store.watchDailyRead`، `POST` با `authorized`/`sameOrigin`/سقف نوشتن/JSON معتبر/`store.watchDailyRun` و خطای ۵۰۰؛ چیزی ارسال نمی‌شود.
- `server/rbac.js` (۳۶۹ → ۳۷۵ سطر): `GET /api/watch-daily` و `POST /api/watch-daily` با `records:all`.
- `irx-command.html` (۱۰۴۶۰ → ۱۰۵۱۴ سطر): ۹ واژهٔ دوزبانهٔ `wlDailyTitle`/`Hint`/`Load`/`Queue`/`Day`/`Account`/`Markets`/`Queued`/`None`؛ `wlDailyOut()` جدول روز/حساب/بازارها و دلیل‌ها/زمان صف‌شدن از `ROOM.data.watchDaily.queuedDigests` با حالت خالی؛ بخش خلاصهٔ روزانه در پنل دیده‌بان با `roomLoadButton("wn-load", "wlDailyLoad")` و دکمهٔ `data-room-act='wn-queue'` و `roomNote("watchDaily")` و `div#wlDailyOut`؛ `wn-load` در `roomClick` مسیر `/api/watch-daily` را می‌خواند و `wn-queue` با `roomSend("watchDaily", "/api/watch-daily", {}, "/api/watch-daily")` صف و سپس می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js` **۱۱۹۸** چاپی (۱۱۹۰ + ۸ بررسی همگام تازه — شمارشی ۱۲۲۰): روز/کلید/`dayOfKey`/رد `WATCHWEEK`؛ ۴۰۳ حساب scoped و ۴۰۰ روز بد؛ برنامهٔ دو حساب با بازارها و دلیل‌ها و بی‌تماس/بی‌شناسه؛ تغییر سمت شکاف و بیرون‌ماندن بازار بی‌تازه؛ واژه‌های دوزبانه و اسکن bypass؛ ردیف outbox و کانال internal و یک‌ردیفی و خوانش بازارها از واژه‌ها؛ خوانش دوباره با `queued`/`queuedDigests` فقط `WATCHDAY:` و ردیف حساب دیگر و روز بعد؛ بررسی ایستای مسیر/store/rbac/دکمه‌های `wn-load`/`wn-queue`/`#wlDailyOut` و هر ۹ واژه در هر دو فرهنگ.
- `tools/http-test.js` **۱۱۴۰** (۱۱۳۴ + ۶: ۴۰۱/۴۰۳/۴۰۰ دسترسی و روز بد، برنامهٔ روز، صف و ردیف outbox با کلید `WATCHDAY:` و متن بی‌تماس/بی‌شناسه، اجرای دوم `queued: 0`، روز بعد کلید تازه، GET ردیف‌های هر دو روز و `queued: true` در برنامه).
- `tools/browser-test.js` **۶۷۸** (۶۷۶ + ۱ بررسی تازه در هر اندازه: هر دو اندازه با یک روز و حساب؛ افزودن بازار PT/import و پروندهٔ تازه؛ دکمهٔ خواندن جدول را از سرور می‌آورد، دکمهٔ صف‌کردن POST می‌کند و جدول روز/حساب/بازار/دلیل/زمان را بی‌خطا و بی‌سرریز نشان می‌دهد؛ GET برنامه و یک ردیف `WATCHDAY:` با `queued: true` و بی‌تماس/بی‌شناسه؛ اجرای دوم `queued: 0`؛ برداشتن بازار).
- `tools/stage-b-pg-flow-test.js` **۱۶۱** (۱۶۰ + ۱ پس از Restart واقعی روی PostgreSQL: GET برنامهٔ روز، POST ردیف `WATCHDAY:` در جدول outbox با `to_ref` حساب و متن بی‌تماس/بی‌شناسه، Audit `watch.daily`، اجرای دوم بی‌افزایش و GET ردیف صف‌شده و برنامهٔ `queued: true`).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `cc8a21f` (job `159635205900`، run `51644561504`) **success** (2m 51s) در اجرای نخست: `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۱، `browser-test` ۶۷۸ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۹۸ چاپی، `http-test` ۱۱۴۰، `stage-a-gap` ۱۵، `store-test` سبز)؛ artifact `browser-shots` 8,505,418 بایت (ID `17792202894`، SHA256 `40b643a41a417a77c93059bd47f89cca790f21ac8b1f9591819c97a953dd2c91`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۶ از ۴۷**؛ یک بند بعدی باز: بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ صفحهٔ تازه‌ای نمی‌خواهد.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. خلاصهٔ روزانه فقط یک ردیف برای هر حساب در هر روز UTC می‌سازد و همان ۲۰۰ ردیف تازه‌ترین `WATCHDAY:` را برمی‌گرداند؛ خروجی CSV روزانه در این بند نخواسته شده و ساخته نشد؛ چیزی ارسال نمی‌شود و ردیف برای رله در صندوق خروجی می‌ماند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).



## ۱۰۳. دور ۱۱۲ — بازگردانی بازار از بایگانی به فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بایگانی بازارهای برداشته‌شده و نمایش آن در پنل آماده بود، ولی ردیف بایگانی راهی برای برگشتن به فهرست دیده‌بان نداشت. بند تازهٔ نقشهٔ کار: کنش `restore` در `POST /api/watch-archive` ردیفی از بایگانی را با زمان برداشتن و کشور و مسیرش برگرداند؛ اگر همان بازار روی فهرست نباشد و سقف حساب جا داشته باشد، بازار با یادداشت و حساب همان ردیف و خوانش پیشین تازه به فهرست برگردد و Audit `watch.restore` بنویسد؛ ردیف ناشناس ۴۰۴، بازار موجود ۴۰۹ و سقف پر ۴۰۹ با پیام نوشته؛ فقط مالک؛ در پنل بایگانی کنار هر ردیف دکمهٔ بازگردانی باشد؛ آزمون قواعد، HTTP و PG. آخرین بند باز نقشهٔ کار بود و با آن نقشه ۴۷ از ۴۷ بسته شد؛ چهار بند تازه برای ادامه افزوده شد بی‌آنکه پیاده شود.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۴۸۰ → ۱۵۵۴ سطر): سرصفحهٔ بایگانی کنش `restore` را توضیح می‌دهد؛ `capError(how)` برای `restore` پیام «take one off to restore another» و برای `add` و `import` پیام‌های پیشین؛ `restore(input, who, sources)` با نقش owner و حق `state:read` (۴۰۳ با پیام فقط مالک)، نام‌گذاری ردیف با `removedAt` مثبت و کشور دو حرفی و مسیر مجاز (۴۰۰)، یافتن ردیف بایگانی با هر سه (نبود ۴۰۴)، بازار موجود ۴۰۹ با `duplicate: true` و `watch`، سقف پر ۴۰۹ با `cap: true` روی حسابِ `by` ردیف بایگانی، رکورد تازهٔ `WCH-…` با همان یادداشت و `by` و `status: "watching"` و خوانش پیشین تازه (`baseline` با منابع کنونی) و Audit `watch.restore` با `recordTable: "watches"` و `source: "watchlist"` و `actor` درخواست‌کننده و `after` شامل کشور/مسیر/زمان خوانش/شمار پرونده/مقدار/سمت شکاف/`fromRemovedAt`/`account` و یادداشت بازگردانی، ذخیره با `persist` و ردیف بایگانی دست‌نخورده؛ صادرات `restore: restore`.
- `server/store.js` (۴۱۲۷ → ۴۱۴۱ سطر): `watchArchiveRestore(input)` با `who = body.who || body` در `serializeWrite` منابع `watchSources` را می‌خواند و `watchlist.restore(body, who, source)` را از `watchDone` می‌گذراند؛ صادرات `watchArchiveRestore: guarded(watchArchiveRestore)`.
- `server/index.js` (۵۶۷۵ → ۵۷۱۳ سطر): مسیر `GET/POST /api/watch-archive` با ۴۰۵ متد دیگر، ۴۰۱ بی‌نشانی، ۴۰۳ `refuses(req, res, "state:read")`؛ شاخهٔ `POST` با `authorized` (۴۰۱)، `sameOrigin` (۴۰۳)، `tooManyRoomWrites` (۴۲۹)، JSON نامعتبر ۴۰۰، کنش ناگزیر `restore` (وگرنه ۴۰۰ «action must be restore»)، `store.watchArchiveRestore` با `who: personOf(req)` و پاسخ با وضعیت خودش و خطای ۵۰۰؛ `GET` و CSV بی‌تغییر.
- `irx-command.html` (۱۰۵۱۴ → ۱۰۵۴۳ سطر): واژهٔ دوزبانهٔ `wlArchiveRestore` («Restore» / «بازگردانی») و متن `wlArchiveHint` هر دو فرهنگ؛ `wlArchiveOut()` ستون هفتم دکمهٔ `data-room-act='wl-restore|<removedAt>|<country>|<path>'` را کنار هر ردیف می‌سازد و سرستون و `colspan` حالت خالی هفت‌ستونی شد؛ شاخهٔ `wl-restore` در `roomClick` با `fetch("/api/watch-archive", { method: "POST", ... })` و سرصفحهٔ CSRF کنش `restore` را می‌فرستد، خطا را در `ROOM.error.watchArchive` با `IRX_ERROR.text` می‌گذارد و در موفقیت فهرست دیده‌بان و بایگانی را دوباره می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۱۹۸ چاپی (شمارشی ۱۲۲۳؛ ۳ بررسی ناهمگام تازه): بررسی ایستای مسیر و store و صفحه و هر دو فرهنگ؛ افزودن و یادداشت و برداشتن با حساب دیگر، ۴۰۳ مدیر و فروش و بی‌نشانی، ۴۰۴ ردیف ناشناس و کشور دیگر، ۴۰۰ زمان صفر، بازگردانی مالک با یادداشت و حساب ردیف و خوانش پیشین تازه و شناسهٔ تازه و Audit `watch.restore` و ماندن بایگانی و ۴۰۹ تکرار؛ سقف: ۵۰ بازار یک حساب، ۴۰۹ با پیام نوشته و بی‌افزایش، برداشتن یکی و بازگردانی موفق با `by` همان حساب و Audit با actor مالک و `after.account` حساب ردیف.
- `tools/http-test.js` **۱۱۴۲** (۱۱۴۰ + ۲): ۴۰۱ بی‌نشانی، ۴۰۳ حساب scoped، ۴۰۰ کنش ناشناخته، ۴۰۴ ردیف ناشناس و ۴۰۰ زمان صفر؛ بازگردانی موفق با یادداشت و حساب ردیف و `by` و خوانش پیشین تازه و Audit `watch.restore` با `recordTable`/`recordId`/`source`/`role`/`after.fromRemovedAt`/`account` و ردیف در فهرست؛ ۴۰۹ تکرار با `duplicate: true` و پیام «already on the watch list»؛ ماندن ردیف بایگانی؛ برداشتن دوبارهٔ بازار بازگشته برای پاک‌کردن حال آزمون؛ متد دیگر با `PUT` ۴۰۵.
- `tools/stage-b-pg-flow-test.js` **۱۶۲** (۱۶۱ + ۱ روی PostgreSQL و Restart): بازگردانی ردیف `YA/domestic` با یادداشت و حساب ردیف و خوانش پیشین تازه و شناسهٔ `WCH-…`؛ ردیف meta `irx:watch:<id>` با یادداشت و خط Audit `watch.restore` در `audit_event` با `record_table`/`source`/`role`؛ تکرار ۴۰۹ با `duplicate: true`، ردیف ناشناس ۴۰۴ و حضور در GET فهرست؛ متد دیگر ۴۰۵ با `PUT`.
- `tools/browser-test.js` ۶۷۸ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `f23b077` (job `159659534860`، run `51651842263`) **success** (3m 24s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۹۸ چاپی، `http-test` ۱۱۴۲، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۲، `browser-test` ۶۷۸ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,501,607 بایت (ID `17795081974`، SHA256 `6dd5f5a412879ed34ddc620496a8e6e82a6381ad5529040bc70f49028a53a39d`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۷ از ۴۷** بسته شد؛ چهار بند تازهٔ پیاده‌نشده افزوده شد: بازگردانی گروهی بازارهای بایگانی یک حساب، برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان، صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان؛ صفحهٔ تازه‌ای نمی‌خواهند.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بازگردانی فقط یک ردیف را برمی‌گرداند و ردیف بایگانی را حذف نمی‌کند (عکس فوری برداشتن می‌ماند)، فقط مالک می‌تواند و سقف حسابِ ردیف بایگانی را می‌سنجد؛ دکمهٔ بازگردانی با بررسی ایستای صفحه پوشیده شد و آزمون مرورگر تازه‌ای برای آن خواسته نشده بود؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۴. دور ۱۱۳ — بازگردانی گروهی بازارهای بایگانی یک حساب (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بازگردانی یک ردیف از بایگانی آماده بود، ولی برگرداندن همهٔ بازارهای یک حساب یکی‌یکی بود. بند تازهٔ نقشهٔ کار: در `POST /api/watch-archive` کنش `restore-account` با شناسهٔ حساب (`account`) اضافه شود؛ ردیف‌های بایگانی همان حساب از تازه‌ترین به قدیم‌ترین برگردانده شوند تا وقتی که بازار روی فهرست نیست و سقف آن حساب جا دارد؛ بازار موجود با دلیل `existing` و بازارهای پس از پر شدن سقف با دلیل `cap` در `skipped` بیایند؛ هر بازار برگشته مثل `restore` تک بازار با یادداشت و حساب همان ردیف، خوانش پیشین تازه و Audit `watch.restore` بنشیند؛ پاسخ `restored` و `skipped` و `ids` و `audit` را بدهد؛ فقط مالک؛ در پنل بایگانی کنار صافی حساب دکمهٔ «بازگردانی همهٔ همین حساب» باشد؛ آزمون قواعد، HTTP/PG و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۵۵۴ → ۱۶۲۹ سطر): سرصفحهٔ بایگانی کنش `restore-account` را توضیح می‌دهد؛ `restoredOf(row, account, sources, actor)` ساخت رکورد تازهٔ `WCH-…` با یادداشت و حساب همان ردیف و خوانش پیشین تازه (`baseline`) و Audit `watch.restore` با `after.fromRemovedAt`/`account` را یک‌جا می‌کند و `restore` تک‌ردیفی هم از آن استفاده می‌کند؛ `restoreAccount(input, who, sources)` فقط با نقش owner و حق `state:read` (۴۰۳)، حساب trim‌شده تا ۸۰ نویسه (نبودن ۴۰۰ «a restore-account names the account to restore»)، خواندن بایگانی و صافی ردیف‌های همان حساب و مرتب‌سازی نزولی با `removedAt`، سپس برای هر ردیف تازه‌ترین‌اول: بازار موجود (شامل برگشته‌های همان کنش) در `skipped` با دلیل `existing`، سقف پر (`countOf` همان حساب) در `skipped` با دلیل `cap`، وگرنه ساخت و `persist` و افزودن شناسه به `ids` و Audit به `audit`؛ ردیف‌های بایگانی دست‌نخورده؛ پاسخ `{ok, account, restored: ids.length, skipped, ids, storage, audit}`؛ صادرات `restoreAccount`.
- `server/store.js` (۴۱۴۱ → ۴۱۵۵ سطر): `watchArchiveRestoreAccount(input)` با `who = body.who || body` در `serializeWrite` منابع `watchSources` را می‌خواند و `watchlist.restoreAccount(body, who, source)` را از `watchDone` می‌گذراند؛ صادرات `watchArchiveRestoreAccount: guarded(watchArchiveRestoreAccount)`؛ توضیح سرصفحه به هر دو کنش اشاره دارد.
- `server/index.js` (۵۷۱۳ → ۵۷۱۸ سطر): در `POST /api/watch-archive` کنش‌های `restore` و `restore-account` پذیرفته می‌شوند و کنش دیگر ۴۰۰ «action must be restore or restore-account» می‌گیرد؛ برای `restore-account` تابع `store.watchArchiveRestoreAccount` با `action` و `who: personOf(req)` صدا زده می‌شود؛ `GET` و CSV بی‌تغییر.
- `irx-command.html` (۱۰۵۴۳ → ۱۰۵۷۲ سطر): واژهٔ دوزبانهٔ `wlArchiveRestoreAccount` («Restore all for this account» / «بازگردانی همهٔ همین حساب») در هر دو فرهنگ؛ در فرم `#wlArchiveForm` بلافاصله پس از ورودی صافی حساب دکمهٔ `data-room-act='wl-restore-account'` آمد؛ شاخهٔ `wl-restore-account` در `roomClick` حساب را از `wlArchiveAccountIn` می‌خواند و با POST و سرصفحهٔ CSRF کنش `restore-account` را می‌فرستد، خطا را در `ROOM.error.watchArchive` با `IRX_ERROR.text` می‌گذارد و در موفقیت فهرست و بایگانی را دوباره می‌خواند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۱۹۸ چاپی (شمارشی ۱۲۲۶؛ ۳ بررسی ناهمگام تازه): بررسی ایستای ماژول/store/مسیر/دکمه/هر دو فرهنگ؛ ۴۰۳ مدیر و فروش و بی‌نشانی و ۴۰۰ نبود حساب؛ مرتب‌سازی تازه‌ترین‌اول و برگشت دو بازار از پنج ردیف همان حساب با یادداشت و حساب هر ردیف و خوانش پیشین تازه و `skipped` با دلیل `existing` و ماندن بایگانی و Audit و اجرای دوم `restored: 0` و حساب بی‌ردیف؛ سقف ۴۹+یک با برگشت فقط تازه‌ترین و دو `skipped` با دلیل `cap` و Audit.
- `tools/http-test.js` **۱۱۴۴** (۱۱۴۲ + ۲): ۴۰۱ بی‌نشانی، ۴۰۳ حساب scoped و ۴۰۰ نبود حساب؛ بازگردانی گروهی روی حساب آزمون با محاسبهٔ همان الگو از ردیف‌های بایگانی پیش از کنش: ترتیب، `restored`/`ids`/`audit` به تعداد برگشته‌ها، Audit با `recordId`/`after.account`/`after.fromRemovedAt`، `skipped` با دلیل‌های درست، حضور بازارها در فهرست با یادداشت/حساب/خوانش تازه، ماندن شمار بایگانی، اجرای دوم `restored: 0` و پاک‌کردن حساب.
- `tools/stage-b-pg-flow-test.js` **۱۶۳** (۱۶۲ + ۱ روی PostgreSQL و Restart): سه ردیف آزمایشی `USR-PGBULK` در meta `irx:watcharchive` (یکی موجود `YA/domestic` و دو تازه)؛ بازگردانی گروهی با دو `ids` و دو Audit و یک `skipped` با دلیل `existing`؛ ردیف‌های meta `irx:watch:<id>` با یادداشت و `by` و خوانش تازه، دو خط Audit `watch.restore` با `actor: USR-OWNER` در `audit_event`، ماندن ردیف‌های بایگانی، اجرای دوم `restored: 0` با سه `existing`، ۴۰۰ نبود حساب، حضور در GET فهرست و پاک‌کردن حساب.
- `tools/browser-test.js` **۶۸۰** (۶۷۸ + ۱ در هر اندازه: دکمه در فرم بایگانی و پس از ورودی حساب؛ افزودن/یادداشت/برداشتن بازار هر اندازه؛ پر کردن حساب و روزها و زدن دکمه؛ برگشت بازار با یادداشت و حساب در GET فهرست و جدول پنل، ماندن در بایگانی و خواندن دوبارهٔ پنل بی‌خطا و بی‌سرریز؛ پاک‌کردن حساب).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `0559988` (job `159686520080`، run `51659969710`) **success** (2m 55s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۱۹۸ چاپی، `http-test` ۱۱۴۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,499,570 بایت (ID `17798097289`، SHA256 `a6f66829849affaf6c2e68fb3f448c8bd25a284616b27494d11457c8f483aeb2`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۸ از ۵۱** و سه بند تازهٔ پیاده‌نشده باز است: برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان، صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بازگردانی گروهی فقط ردیف‌های یک حساب را در همان درخواست برمی‌گرداند، ردیف‌های بایگانی را حذف نمی‌کند، بازار موجود را پیش از سقف با دلیل `existing` می‌گذارد و فقط مالک می‌تواند؛ چیزی ارسال نمی‌شود؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۵. دور ۱۱۴ — برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصه‌های روزانهٔ دیده‌بان در صندوق خروجی و نمایششان در پنل آماده بود، ولی خروجی CSV همان صف ساخته نشده بود. بند تازهٔ نقشهٔ کار: `GET /api/watch-daily` با `format=csv` ردیف‌های صف‌شدهٔ `WATCHDAY` را با سرستون `day,account,country,path,reasons,queuedAt` و یک ردیف برای هر بازار هر خلاصه بدهد، بی‌تماس و بی‌شناسهٔ پرونده، و `format` ناشناخته ۴۰۰ بگیرد؛ در بخش خلاصهٔ روزانهٔ پنل دیده‌بان دکمهٔ دریافت CSV باشد که همان فایل را با نام `irx-watch-daily.csv` از سرور بگیرد و خطا را نشان دهد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdaily.js` (۲۷۶ → ۳۳۶ سطر): سرصفحهٔ ماژول CSV را توضیح می‌دهد؛ `CSV_HEAD = ["day", "account", "country", "path", "reasons", "queuedAt"]`؛ `defuse` و `cell`؛ `rows(report)` سرستون و برای هر ردیف `queuedDigests` یک خط برای هر بازار با روز و حساب و کشور و مسیر و دلیل‌ها پیوسته با `; ` و زمان صف‌شدن می‌سازد و خلاصهٔ بی‌بازار را با سلول‌های خالی بازار نگه می‌دارد؛ `csv(report)` با BOM و سرستون و ردیف‌ها؛ صادرات `CSV_HEAD`/`rows`/`csv`.
- `server/index.js` (۵۷۱۸ → ۵۷۳۸ سطر): در `GET /api/watch-daily` مقدار `format` (`json` یا `csv`، وگرنه ۴۰۰ «format must be json or csv»)؛ برای CSV فایل با `content-type: text/csv; charset=utf-8`، `cache-control: no-store`، `content-disposition: attachment; filename=irx-watch-daily.csv`، `x-irx-rows` و `content-length`؛ خطای روز JSON با وضعیت خودش؛ `POST` و دسترسی `records:all` بی‌تغییر.
- `irx-command.html` (۱۰۵۷۲ → ۱۰۵۹۴ سطر): واژهٔ دوزبانهٔ `wlDailyCsv` («Download the daily CSV» / «دریافت CSV روزانه»)؛ دکمهٔ `data-wndcsv='1'` کنار دکمه‌های خواندن و صف‌کردن خلاصه‌های روزانه و افزودن `[data-wndcsv]` به شنوندهٔ کلیک؛ شاخهٔ `onClick` که `/api/watch-daily?format=csv` را با سرصفحهٔ CSRF می‌خواند و `irx-watch-daily.csv` را با `download` و پیام `saved` می‌دهد و خطا را با `IRX_ERROR.text` نشان می‌دهد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۲۸؛ ۲ بررسی همگام تازه): `rows`/`csv` روی سه ردیف نمونه با نقل‌قول ویرگول و ردیف بی‌بازار و سرستون و BOM و بی‌تماس/بی‌شناسه؛ بررسی ایستای مسیر و دکمه و هر دو فرهنگ.
- `tools/http-test.js` **۱۱۴۵** (۱۱۴۴ + ۱): `format=xml` ۴۰۰ و روز نامعتبر با CSV ۴۰۰؛ فایل با `text/csv` و `attachment` و نام `irx-watch-daily.csv` و `x-irx-rows` و سرستون `day,account,country,path,reasons,queuedAt` و ردیف‌های روز و روز بعد با حساب و `DE,import` و دلیل و بی `@`/`REQ-`/شناسهٔ پرونده.
- `tools/browser-test.js` **۶۸۲** (۶۸۰ + ۱ در هر اندازه: دکمهٔ `data-wndcsv` با برچسب «Download the daily CSV»؛ زدن دکمه `/api/watch-daily?format=csv` را با ۲۰۰ می‌خواند و دانلود `irx-watch-daily.csv` را می‌دهد؛ خواندن همان فایل از سرور با سرستون و ردیف‌های روز و حساب و کشور و دلیل `new case` و بی `@`/`REQ-`/شناسهٔ پرونده؛ بی‌خطا و بی‌سرریز).
- `tools/stage-b-pg-flow-test.js` ۱۶۳ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `f945493` (job `159693606896`، run `51662106459`) **success** (2m 28s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۴۵، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,502,751 بایت (ID `17798728174`، SHA256 `d15ee751dcc9453687d8d4e415f1b1fb2337271695835f267d110a7f54ed48c0`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۴۹ از ۵۱** و دو بند تازهٔ پیاده‌نشده باز است: صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. CSV همان ۲۰۰ ردیف تازه‌ترین خلاصه‌های روزانهٔ صف‌شده را یک ردیف برای هر بازار می‌دهد و چیزی نمی‌نویسد یا نمی‌فرستد؛ صافی روز روی CSV جداگانه خواسته نشده بود و فایل همهٔ ردیف‌های `WATCHDAY` صف‌شده را می‌دهد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۶. دور ۱۱۵ — صافی کشور و مسیر روی بایگانی دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بایگانی بازارهای برداشته‌شده با صافی حساب و بازهٔ روزها و خروجی CSV آماده بود، ولی صافی کشور و مسیر تجاری نداشت. بند تازهٔ نقشهٔ کار: `GET /api/watch-archive` صافی‌های `country` (دو حرف) و `path` (یکی از چهار مسیر تجاری) را در کنار `account` و `from` و `to` بپذیرد و در خروجی CSV هم همان صافی‌ها اعمال شوند و مقدار نامعتبر با ۴۰۰ رد شود؛ در بخش بایگانی پنل دیده‌بان دو ورودی کشور و مسیر کنار ورودی‌های حساب و روزها باشد و نشانی خواندن و CSV را با آن‌ها بسازد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۶۲۹ → ۱۶۴۲ سطر): سرصفحهٔ بایگانی و توضیح `archiveRead` صافی‌های تازه را توضیح می‌دهند؛ `archiveRead(input, who)` پس از حساب، `country = upper(body.country, 60)` را با `COUNTRIES` (دو حرف؛ وگرنه ۴۰۰ «the country filter is two letters: IR, DE…») و `path = lower(body.path, 20)` را با `PATHS` (یکی از چهار مسیر؛ وگرنه ۴۰۰ «the path filter is one of: …») می‌سنجد، در حلقه ردیف‌های بایگانی `one.country !== country` و `one.path !== path` را می‌اندازد و در پاسخ `country` و `path` را کنار `account` و `from` و `to` می‌دهد؛ چون CSV از همان پاسخ ساخته می‌شود همان صافی‌ها روی فایل هم اعمال می‌شوند.
- `server/index.js` (۵۷۳۸ → ۵۷۴۱ سطر): در `GET /api/watch-archive` دو پارامتر `country` و `path` (trim‌شده) به `store.watchArchiveRead` داده می‌شوند و توضیح سرصفحه صافی‌های تازه را نام می‌برد؛ خطای ۴۰۰ از خود ماژول با وضعیت خودش برمی‌گردد و `format` و CSV بی‌تغییرند.
- `irx-command.html` (۱۰۵۹۴ → ۱۰۶۰۵ سطر): واژه‌های دوزبانهٔ `wlArchiveCountryFilter` («Country filter (DE)» / «صافی کشور (DE)») و `wlArchivePathFilter` («Trade path filter» / «صافی مسیر تجاری») و به‌روزرسانی `wlArchiveHint`؛ دو ورودی `wlArchiveCountryIn` و `wlArchivePathIn` در فرم `#wlArchiveForm` کنار ورودی‌های حساب و روزها؛ `wlArchiveUrl(format)` هر دو مقدار تایپ‌شده را با `country=` و `path=` به نشانی `/api/watch-archive` و همان CSV اضافه می‌کند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۳۰؛ ۲ بررسی ناهمگام تازه): بررسی ایستای ماژول/مسیر/ورودی‌ها/`wlArchiveUrl`/هر دو فرهنگ؛ پنج ردیف نمونه: صافی کشور با حروف کوچک و فاصله سه ردیف DE، صافی مسیر `IMPORT` سه ردیف import، صافی هم‌زمان حساب و کشور و مسیر و امروز یک ردیف، حساب دیگر یک ردیف، مقدارهای بد `DEU`/`D`/`air` ۴۰۰، و CSV همان صافی فقط یک خط داده با سرستون و BOM و بی‌ردیف‌های بیرون صافی.
- `tools/http-test.js` **۱۱۴۶** (۱۱۴۵ + ۱): صافی کشور `fr` و بازهٔ امروز، صافی مسیر `SERVICE` و بازهٔ امروز، صافی هم‌زمان حساب و کشور و مسیر و بازه، و CSV با همان صافی‌ها: تعداد و ردیف‌ها با محاسبه از بایگانی برابر، پاسخ `country`/`path` نرمال‌شده، CSV سرستون و `x-irx-rows` و فقط خطوط `DE,import` و بی‌یادداشت بیرون صافی؛ کشور `DEU` و مسیر `air` ۴۰۰ با پیام صافی.
- `tools/browser-test.js` **۶۸۴** (۶۸۲ + ۱ در هر اندازه: دو ورودی کشور و مسیر در فرم بایگانی بی‌خطا و بی‌سرریز؛ خواندن با کشور و مسیر `service` ردیف همان کشور/مسیر و نشانی دارای هر دو صافی و حساب و روزها؛ مسیر `domestic` حالت خالی؛ دکمهٔ CSV با همان صافی‌ها و فایل `irx-watch-archive.csv` دارای سرستون و ردیف همان کشور/مسیر و یادداشت و دلیل؛ پاک‌کردن دو ورودی).
- `tools/stage-b-pg-flow-test.js` ۱۶۳ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `f15adb5` (job `159705533117`، run `51665707015`) **success** (2m 43s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۴۶، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۴ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,500,795 بایت (ID `17800319947`، SHA256 `6440c40adcabd3f682f34d642399775c43b70d779166d14e9a1c2fdcdb6fcadd`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۵۰ از ۵۱** و یک بند تازهٔ پیاده‌نشده باز است: دکمهٔ دریافت CSV فهرست دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی‌های کشور و مسیر فقط روی خواندن بایگانی و CSV آن اعمال می‌شوند (کنش‌های بازگردانی بی‌تغییر)، مقدار خالی صافی به معنای بی‌صافی است و کشور و مسیر پیش از مقایسه نرمال می‌شوند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۷. دور ۱۱۶ — دکمهٔ دریافت CSV فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

مسیر `GET /api/watchlist?format=csv` از پیش CSV ردیف‌های صافی‌شدهٔ فهرست دیده‌بان را با سرستون `country,path,note` و نام `irx-watch-list.csv` می‌داد، ولی در پنل دیده‌بان دکمه‌ای برای گرفتن همان فایل با صافی‌های کنونی فرم نبود. بند تازهٔ نقشهٔ کار: در بخش فهرست دیده‌بان پنل دیده‌بان دکمه‌ای باشد که `/api/watchlist?format=csv` را با همان صافی‌های کشور و جست‌وجو و حساب و ترتیب کنونی از سرور بخواند و فایل `irx-watch-list.csv` را دانلود کند و خطای سرور را با پیام نشان دهد؛ آزمون قواعد، HTTP و مرورگر. آخرین بند باز نقشهٔ کار بود و با آن نقشه ۵۱ از ۵۱ بسته شد و چهار بند تازه برای ادامه افزوده شد بی‌آنکه پیاده شود.

### پیاده‌سازی (Code)

- `irx-command.html` (۱۰۶۰۵ → ۱۰۶۳۷ سطر): واژهٔ دوزبانهٔ `wlListCsv` («Download the watch list CSV» / «دریافت CSV فهرست دیده‌بان»)؛ `wlFilterUrl(format)` نشانی `/api/watchlist` را از مقدار تایپ‌شدهٔ `wlFilterCountryIn`، `wlSearchIn`، `wlAccountFilterIn` و `wlSortIn` با `country=` و `q=` و `account=` و `sort=` می‌سازد و برای `format === "csv"` مقدار `format=csv` را می‌افزاید؛ submit فرم `#wlFilterForm` هم از `wlFilterUrl("json")` استفاده می‌کند؛ دکمهٔ `data-wlcsv='1'` در انتهای همان فرم کنار دکمهٔ نمایش و `[data-wlcsv]` در فهرست شنوندهٔ کلیک؛ شاخهٔ `data-wlcsv` در `onClick` نشانی `wlFilterUrl("csv")` را با سرصفحهٔ CSRF می‌خواند، فایل را با نام `irx-watch-list.csv` برابر `download` می‌دهد و پیام `saved` را نشان می‌دهد و خطای سرور را با `IRX_ERROR.text` در پیام خطا می‌گذارد.
- `server/index.js` و `server/watchlist.js` و `server/store.js` بی‌تغییر: مسیر `GET /api/watchlist` از پیش `format=json|csv` را می‌پذیرد، صافی‌های `gaps` و `country` و `q` و `account` و `sort` را در سرور اعمال می‌کند، فایل CSV را با سرستون `country,path,note` و `content-disposition: attachment; filename=irx-watch-list.csv` و `x-irx-rows` می‌دهد و خطای صافی بد را با وضعیت خودش برمی‌گرداند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۳۲؛ ۲ بررسی ناهمگام تازه): بررسی ایستای `wlFilterUrl` و چهار صافی و `format=csv` و دکمه و شاخهٔ کلیک و `irx-watch-list.csv` و هر دو فرهنگ؛ افزودن سه بازار با یادداشت برای دو حساب، صافی هم‌زمان کشور و جست‌وجو و حساب و ترتیب با `wl.list`، و CSV همان صافی با سرستون و BOM و تنها ردیف همان بازار با یادداشت؛ صافی حساب دیگر با ترتیب `path`.
- `tools/http-test.js` **۱۱۴۷** (۱۱۴۶ + ۱): CSV با هر چهار صافی `country` و `q` و `account` و `sort`: فایل با `text/csv` و `attachment` و نام `irx-watch-list.csv` و `x-irx-rows` برابر ۱ و سرستون `country,path,note` و فقط ردیف `FR,import,distributor in Paris` و بی‌ردیف‌های بیرون صافی؛ CSV با `sort=old` دو ردیف import با ترتیب قدیمی‌ترین‌اول و بی `@`/`REQ-`.
- `tools/browser-test.js` **۶۸۶** (۶۸۴ + ۱ در هر اندازه: دو بازار با یادداشت برای هر اندازه؛ دکمهٔ `data-wlcsv` در فرم صافی با برچسب «Download the watch list CSV»؛ پر کردن کشور و جست‌وجو و حساب و ترتیب `path` و زدن دکمه: درخواست `format=csv` با هر چهار صافی و وضعیت ۲۰۰ و دانلود `irx-watch-list.csv`؛ خواندن همان فایل با سرستون و یک ردیف بازار واردشده با یادداشت و بی‌ردیف دیگر؛ کشور نامعتبر `ZZZ` پاسخ ۴۰۰ و پیام «two letters» در toast و بی‌دانلود؛ پاک‌کردن بازارها و ورودی‌ها).
- `tools/stage-b-pg-flow-test.js` ۱۶۳ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `d5aaadd` (job `159714383741`، run `51668387888`) **success** (2m 47s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۴۷، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,501,962 بایت (ID `17802655180`، SHA256 `d22a7379ec9b2dac21764d8d46405d226a2d46d379e562be306f6270bb45571a`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۵۱ از ۵۱** بسته شد و چهار بند تازهٔ پیاده‌نشده افزوده شد: صافی مسیر تجاری روی فهرست دیده‌بان، جست‌وجوی متن در بایگانی دیده‌بان، بازگردانی بایگانی با صافی‌های کنونی، صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان؛ صفحهٔ تازه‌ای نمی‌خواهند.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. دکمه فقط فایل CSV همان صافی‌های فرم را با مسیر از پیش موجود می‌خواند و خودش صافی تازه‌ای به سرور اضافه نکرد؛ خطای سرور در toast با متن `IRX_ERROR.text` نشان داده می‌شود و چیزی نمی‌نویسد یا نمی‌فرستد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۸. دور ۱۱۷ — صافی مسیر تجاری روی فهرست دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

فهرست دیده‌بان صافی‌های کشور، جست‌وجو، حساب و ترتیب و CSV داشت، ولی صافی مسیر تجاری نداشت. بند تازهٔ نقشهٔ کار: فهرست دیده‌بان صافی مسیر تجاری را در سرور بپذیرد: `?path=` با یکی از چهار مسیر `domestic`/`export`/`import`/`service` فقط بازارهای همان مسیر را برگرداند، مقدار ناشناخته ۴۰۰ با نام چهار مسیر بدهد و این صافی با `gaps` و `country` و `q` و `account` و `sort` و CSV فهرست با هم کار کند؛ در پنل دیده‌بان کنار صافی کشور یک گزینهٔ انتخاب مسیر باشد و خواندن فهرست و CSV همان مسیر را بفرستد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۶۴۲ → ۱۶۶۰ سطر): سرصفحهٔ فهرست و توضیح `list` صافی مسیر تجاری را توضیح می‌دهند؛ `list(input, who, sources)` پس از کشور، `path = lower(body.path, 20)` را با `PATHS` می‌سنجد و مقدار ناشناخته را با ۴۰۰ و پیام «the path filter is one of: domestic, export, import, service» رد می‌کند؛ در صافی ردیف‌ها `one.path === path` را نگه می‌دارد، `path` را در پاسخ کنار `country` و `account` و `q` و `sort` می‌دهد و چون CSV از همان `watches` ساخته می‌شود همان صافی را دارد؛ ترتیب پس از همهٔ صافی‌ها اعمال می‌شود و پاسخ همچنان بی‌هویت است.
- `server/index.js` (۵۷۴۱ → ۵۷۴۴ سطر): در `GET /api/watchlist` پارامتر `path` (trim‌شده) به `store.watchList` داده می‌شود و توضیح سرصفحه صافی تازه را نام می‌برد.
- `irx-command.html` (۱۰۶۳۷ → ۱۰۶۵۳ سطر): واژه‌های دوزبانهٔ `wlPathFilter` («Trade path filter» / «صافی مسیر تجاری») و `wlPathAll` («All trade paths» / «همهٔ مسیرها»)؛ در فرم `#wlFilterForm` کنار ورودی کشور گزینهٔ انتخاب `wlFilterPathIn` با «همهٔ مسیرها» و چهار مسیر؛ `wlFilterUrl(format)` مقدار آن را با `path=` به نشانی خواندن و CSV اضافه می‌کند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۳۴؛ ۲ بررسی ناهمگام تازه): بررسی ایستای ماژول/مسیر/ورودی `wlFilterPathIn`/`wlFilterUrl`/هر دو فرهنگ؛ دو بازار با درخواست و فهرست منتشرشده (شکاف تازه) و یک بازار حساب دیگر: `gaps=new` هر دو، `gaps=new&path=IMPORT` فقط import با `gapNew`، `gaps=new&path=export&country=DE` فقط export؛ صافی هم‌زمان مسیر و کشور و جست‌وجو و حساب و ترتیب یک ردیف با یادداشت و CSV همان ردیف با سرستون و BOM و بی‌ردیف‌های دیگر؛ `path=domestic` خالی و `path=air` ۴۰۰ با نام چهار مسیر.
- `tools/http-test.js` **۱۱۴۸** (۱۱۴۷ + ۱): `GET /api/watchlist?path=IMPORT&sort=path` فقط بازارهای import را با `path: "import"` و بی‌هویت می‌دهد و شمارش با فهرست همان لحظه برابر است؛ `format=csv&path=export&country=AE&q=export&account=…&sort=path` فایل `irx-watch-list.csv` با `x-irx-rows` برابر ۱ و فقط ردیف `AE,export,pistachio buyer`؛ `path=air` ۴۰۰ با نام چهار مسیر.
- `tools/browser-test.js` **۶۸۸** (۶۸۶ + ۱ در هر اندازه: دو بازار import و export با یادداشت؛ گزینهٔ انتخاب `wlFilterPathIn` کنار کشور با پنج گزینه و برچسب و بی‌خطا و بی‌سرریز؛ خواندن با import فقط ردیف import و با export فقط ردیف export؛ دکمهٔ CSV با `path=export` و کشور و `format=csv` و فایل فقط ردیف export؛ پاک‌کردن بازارها و ورودی‌ها).
- `tools/stage-b-pg-flow-test.js` ۱۶۳ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `388ca94` (job `159727316986`، run `51672274793`) **success** (2m 46s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۴۸، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۸ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,500,675 بایت (ID `17803501219`، SHA256 `51ff5ebbf4da63bba5ffe2ab0d4f57d749bb3567eb4f738a6e7da6e483521aab`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۵۲ از ۵۵** و سه بند تازهٔ پیاده‌نشده باز است: جست‌وجوی متن در بایگانی دیده‌بان، بازگردانی بایگانی با صافی‌های کنونی، صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی مسیر فقط روی خواندن فهرست و CSV آن اعمال می‌شود و کنش‌های افزودن و برداشتن و بایگانی بی‌تغییرند؛ مقدار خالی گزینه یعنی همهٔ مسیرها؛ پاسخ همچنان بی‌تماس و بی‌شناسه است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۰۹. دور ۱۱۸ — جست‌وجوی متن در بایگانی دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بایگانی بازارهای برداشته‌شده صافی‌های حساب و کشور و مسیر و بازهٔ روزها و CSV داشت، ولی راهی برای جست‌وجوی متن در یادداشت و کشور و مسیر ردیف‌های بایگانی نداشت. بند تازهٔ نقشهٔ کار: `GET /api/watch-archive` صافی `?q=` را بپذیرد: متن trim‌شده تا شصت نویسه (بلندتر ۴۰۰) که در یادداشت، کشور و مسیر ردیف‌های بایگانی بی‌توجه به بزرگی و کوچکی حروف جست‌وجو کند و با `account` و `country` و `path` و `from`/`to` و CSV بایگانی با هم کار کند؛ در فرم بایگانی پنل دیده‌بان یک ورودی جست‌وجو کنار بقیهٔ ورودی‌ها باشد و نشانی خواندن و CSV را با `q` بسازد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۶۶۰ → ۱۶۷۰ سطر): سرصفحهٔ فهرست و توضیح `archiveRead` جست‌وجوی متن را توضیح می‌دهند؛ `archiveRead` پس از صافی مسیر، `q = lower(body.q, 61)` را می‌خواند و متن بلندتر از ۶۰ نویسه را با ۴۰۰ و پیام «the search of the watch archive is at most 60 characters» رد می‌کند؛ در `all.forEach` پس از بررسی روز، ردیفی را که در `(text(one.note, NOTE_MAX) + " " + one.country + " " + one.path).toLowerCase()` شامل `q` نیست می‌اندازد؛ پاسخ میدان `q` را کنار `account` و `country` و `path` و `from` و `to` دارد و چون `archiveCsv` از همان `report.rows` ساخته می‌شود CSV همان صافی را دارد؛ `q` خالی یعنی بی‌صافی.
- `server/index.js` (۵۷۴۴ → ۵۷۴۸ سطر): در `GET /api/watch-archive` پارامتر `q` (trim‌شده) به `store.watchArchiveRead` داده می‌شود و توضیح سرصفحه صافی تازه را نام می‌برد.
- `irx-command.html` (۱۰۶۵۳ → ۱۰۶۵۹ سطر): دو واژهٔ دوزبانهٔ `wlArchiveSearch` («Search note, country or path» / «جست‌وجوی در یادداشت، کشور یا مسیر») و به‌روزرسانی `wlArchiveHint` در هر دو فرهنگ؛ در فرم `#wlArchiveForm` ورودی `wlArchiveSearchIn` با جای‌نگهدار `note, DE, import` پس از کشور و پیش از روزها؛ `wlArchiveUrl(format)` مقدار آن را با `q=` پس از `path=` و پیش از `from=` به نشانی خواندن و CSV اضافه می‌کند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۳۶؛ ۲ بررسی ناهمگام تازه): بررسی ایستای ماژول/مسیر/ورودی `wlArchiveSearchIn`/`q=`/هر دو فرهنگ؛ سه ردیف بایگانی (`DE/import` «Searchable Note One» از حساب مالک، `FR/export` «another record» از حساب مالک، `AE/service` «searchable note two» از حساب دیگر): `searchable note` دو ردیف، `IMPORT` یک ردیف `DE/import`، ` AE ` با `q` برابر `ae` یک ردیف `AE`، `  NOTE  ` با `q` برابر `note` دو ردیف؛ ترکیب `searchable` با حساب دوم و کشور `AE` و مسیر `service` و امروز یک ردیف با یادداشت «searchable note two» و CSV همان ترکیب با BOM و سرستون و یک سطر `AE,service,searchable note two,` و بی‌ردیف‌های دیگر؛ متن ۶۱ نویسه‌ای ۴۰۰ با پیام دارای «60» و متن ۶۰ نویسه‌ای ۲۰۰ با `q` به طول ۶۰ و شمار صفر.
- `tools/http-test.js` **۱۱۴۹** (۱۱۴۸ + ۱): `GET /api/watch-archive?q=%20NOTE%20&from=waToday&to=waToday` پاسخ ۲۰۰ با `q` برابر `note` و شمار برابر محاسبهٔ همان لحظه از ردیف‌های امروز که در یادداشت یا کشور یا مسیرشان (کوچک‌شده) `note` هست، و همهٔ ردیف‌ها با همان قاعده جورند؛ ترکیب `q=archive&account=…&country=DE&path=import&from=…&to=…` شمار برابر محاسبه و همهٔ ردیف‌ها `DE/import` و جور؛ CSV همان ترکیب با `format=csv` فایل `text/csv`، `x-irx-rows` برابر شمار، سرستون `country,path,note,removedAt,reason,account` و همهٔ سطرها با `DE,import,` و دارای یادداشت؛ `q` با ۶۱ ایکس ۴۰۰ با پیام دارای «60».
- `tools/browser-test.js` **۶۹۰** (۶۸۸ + ۱ در هر اندازه: ورودی `wlArchiveSearchIn` در `#wlArchiveForm` پس از ورودی حساب با برچسب «Search note, country or path»، بی‌خطا و بی‌سرریز؛ خواندن با حساب و کشور و مسیر `service` و جست‌وجوی `archive panel` و ردیف‌ها با کشور و یادداشت و دلیل و نشانی `/api/watch-archive?` با `account=` و `country=` و `path=service` و `q=archive%20panel`؛ جست‌وجوی `zzz-no-match` و حالت خالی بی‌خطا؛ دکمهٔ CSV با همان صافی‌ها و درخواست دارای `format=csv` و `q=archive%20panel` و `country=` و `path=service` و دانلود `irx-watch-archive.csv`؛ خواندن همان نشانی از سرور ۲۰۰ و `text/csv` با سرستون و `x-irx-rows` دست‌کم ۱ و ردیفی دارای `<country>,service,` و یادداشت و دلیل؛ پاک‌کردن ورودی‌ها).
- `tools/stage-b-pg-flow-test.js` ۱۶۳ (بی‌تغییر)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `ecb4c9d` (job `159734454218`، run `51674425542`) **success** (2m 30s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۴۹، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۹۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,503,687 بایت (ID `17803453294`، SHA256 `4c70e29a0ace290bc4429eebed9c7d7b80871478be4c1fd046b71ff1c696eea8`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۵۳ از ۵۵** و دو بند تازهٔ پیاده‌نشده باز است: بازگردانی بایگانی با صافی‌های کنونی، صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. جست‌وجو فقط روی خواندن بایگانی و CSV آن اعمال می‌شود و کنش‌های بازگردانی و برداشتن و افزودن بی‌تغییرند؛ `q` خالی یعنی بی‌صافی؛ پاسخ همچنان بی‌تماس و بی‌شناسه است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۰. دور ۱۱۹ — بازگردانی بایگانی دیده‌بان با صافی‌های کنونی (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

بایگانی بازارهای برداشته‌شده صافی‌های حساب و کشور و مسیر و روزها و جست‌وجو و CSV داشت و کنش `restore-account` همهٔ ردیف‌های یک حساب را برمی‌گرداند، ولی راهی برای بازگردانی همهٔ ردیف‌هایی که با صافی‌های کنونی بایگانی جورند نبود. بند تازهٔ نقشهٔ کار: در `POST /api/watch-archive` کنش `restore-filter` با صافی‌های `account` و `country` و `path` و `from`/`to` اضافه شود: ردیف‌های بایگانی که با همان صافی‌ها جورند از تازه‌ترین به قدیم‌ترین برگردند تا وقتی بازار روی فهرست نیست و سقف حسابش جا دارد؛ بازار موجود و ردیف‌های پس از پر شدن سقف در `skipped` با دلیل `existing` و `cap` بیایند؛ هر بازار برگشته مثل `restore` با یادداشت و حساب ردیف و خوانش پیشین تازه و Audit `watch.restore` ذخیره شود؛ پاسخ `restored` و `skipped` و `ids` و `audit` را بدهد؛ فقط مالک؛ در فرم بایگانی دکمهٔ «بازگردانی همین صافی‌ها» باشد؛ آزمون قواعد، HTTP/PG و مرورگر.

### پیاده‌سازی (Code)

- `server/watchlist.js` (۱۶۷۰ → ۱۷۷۰ سطر): سرصفحهٔ فهرست بند `restore-filter` را دارد؛ `restoreFilter(input, who, sources)` فقط مالک را می‌پذیرد (دیگر نقش‌ها ۴۰۳)؛ `account` را تا ۸۰ نویسه trim می‌کند (اختیاری)، `country` را دو حرفی پیش از سنجش می‌گیرد (وگرنه ۴۰۰ «the country filter is two letters: IR, DE…»)، `path` را از چهار مسیر تجاری می‌سنجد (وگرنه ۴۰۰ «the path filter is one of: …») و `from`/`to` را روز واقعی و با آغاز نه پس از پایان (وگرنه ۴۰۰)؛ ردیف‌های بایگانی جور با صافی‌ها (حساب `by`، کشور، مسیر و روز UTC زمان برداشتن) از تازه‌ترین به قدیم‌ترین با `removedAt` مرتب می‌شوند؛ برای هر ردیف، بازار موجود روی فهرست با دلیل `existing` و ردیفی که حساب خودش سقف ۵۰ را پر کرده با دلیل `cap` در `skipped` می‌آید و بقیه با `restoredOf` مثل `restore` با یادداشت و حساب همان ردیف، خوانش پیشین تازه و خط Audit `watch.restore` ذخیره می‌شوند؛ ردیف‌های بایگانی دست‌نخورده می‌مانند؛ پاسخ `{ok, account, country, path, from, to, restored, skipped, ids, storage, audit}` است و `restoreFilter` صادر می‌شود.
- `server/store.js` (۴۱۵۶ → ۴۱۷۱ سطر): `watchArchiveRestoreFilter(input)` در یک `serializeWrite` با `watchSources()` و `watchDone(await watchlist.restoreFilter(body, who, source))` و صادرات `guarded`؛ توضیح سرصفحهٔ بایگانی کنش تازه را نام می‌برد.
- `server/index.js` (۵۷۴۸ → ۵۷۵۳ سطر): `POST /api/watch-archive` کنش `restore-filter` را در کنار `restore` و `restore-account` می‌پذیرد، کنش دیگر ۴۰۰ «action must be restore, restore-account or restore-filter» می‌گیرد و درخواست به `store.watchArchiveRestoreFilter` می‌رود؛ توضیح سرصفحه به‌روز است.
- `irx-command.html` (۱۰۶۵۹ → ۱۰۶۹۱ سطر): واژهٔ دوزبانهٔ `wlArchiveRestoreFilter` («Restore these filters» / «بازگردانی همین صافی‌ها») در هر دو فرهنگ؛ دکمهٔ `data-room-act='wl-restore-filter'` در فرم `#wlArchiveForm` کنار دکمه‌های خواندن و CSV؛ شاخهٔ `wl-restore-filter` در `roomClick` که با POST و CSRF صافی‌های فرم (`account`، `country`، `path`، `from`، `to`) را می‌فرستد، در موفقیت فهرست دیده‌بان و بایگانی را با همان صافی‌ها دوباره از سرور می‌خواند و خطای سرور را با `IRX_ERROR.text` در `ROOM.error.watchArchive` می‌گذارد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۳۹؛ ۳ بررسی ناهمگام تازه): بررسی ایستای ماژول و مسیر و ذخیره و صفحه و دکمه و هر دو فرهنگ؛ پنج ردیف بایگانی از دو حساب با یک بازار موجود بر فهرست: ۴۰۳ برای نقش دیگر و بی‌نشانی، ۴۰۰ برای کشور `DEU` و مسیر `air` و روز `2026-02-30` و بازهٔ وارونه؛ ترکیب حساب و کشور `de` و مسیر `IMPORT` و امروز یک ردیف تازه‌ترین را با یادداشت و حساب و خوانش پیشین تازه و Audit `watch.restore` برمی‌گرداند و ردیف قدیمی‌تر همان بازار را `existing` می‌شمرد؛ صافی حساب تنها ردیف `FR/export` و `DE/import` را `existing` و `ES/domestic` را برمی‌گرداند؛ حساب دیگر ردیف خودش را با Audit و حساب خودش برمی‌گرداند؛ اجرای دوم ۰ برگردانده و ۴ ردیف `existing` دارد؛ روز دیگر و حساب ناشناس ۰/۰؛ پنج ردیف بایگانی باقی می‌مانند؛ سقف: با ۴۹ بازار و سه ردیف بایگانی یک بازار برگشت، دو ردیف `cap` و ۵۰ بازار روی فهرست.
- `tools/http-test.js` **۱۱۵۱** (۱۱۴۹ + ۲): یک بررسی برای ۴۰۱ بی‌نشانی و ۴۰۳ فروش و ۴۰۰ کشور و مسیر و روز بد؛ یک بررسی برای سه بازار بایگانی‌شده (بازار موجود `PT/export`، ردیف `UY/import` و ردیف `PY/service`): صافی موجود `existing` با ۰ برگشت؛ صافی `UY/import` با حساب و روز یک بازار با یادداشت و حساب و خوانش پیشین تازه و Audit `watch.restore` برمی‌گرداند و شمار بایگانی بی‌تغییر است؛ اجرای دوم ۰ و یک `existing`؛ روز قدیم و حساب ناشناس ۰/۰؛ صافی `PY/service` یک بازار برمی‌گرداند؛ پاک‌سازی حساب سه بازار را برمی‌دارد.
- `tools/browser-test.js` **۶۹۲** (۶۹۰ + ۱ در هر اندازه: در هر اندازه با کشور و مسیر خودش (`AD/export` در تلفن و `LI/import` در دسکتاپ) یک بازار با یادداشت برداشته و بایگانی می‌شود؛ دکمهٔ `wl-restore-filter` در فرم بایگانی پس از ورودی جست‌وجو با برچسب «Restore these filters» دیده می‌شود و بی‌خطا و بی‌سرریز است؛ زدن دکمه POST به `/api/watch-archive` با `action: restore-filter` و حساب و کشور و مسیر و روزها می‌فرستد؛ فهرست و بایگانی دوباره خوانده می‌شوند و ردیف کشور روی فهرست و یادداشت و دلیل روی بایگانی دیده می‌شود؛ خواندن سرور یادداشت و حساب و خوانش پیشین تازه را روی بازار و ماندن ردیف بایگانی را تأیید می‌کند؛ سپس حساب پاک می‌شود).
- `tools/stage-b-pg-flow-test.js` **۱۶۴** (۱۶۳ + ۱ روی PostgreSQL و Restart: چهار ردیف بایگانی در `meta` (سه ردیف حساب و یک ردیف حساب دیگر) و یک بازار موجود روی فهرست: `restore-filter` دو بازار را از تازه‌ترین به قدیم‌ترین با یادداشت و حساب و خوانش پیشین تازه در ردیف‌های `meta` می‌نشاند و دو ردیف Audit `watch.restore` در `audit_event` می‌نویسد؛ ردیف موجود `existing` و ردیف حساب دیگر بیرون می‌ماند؛ ردیف‌های بایگانی می‌مانند؛ اجرای دوم ۰ و سه `existing`؛ کشور بد ۴۰۰؛ فهرست دو بازار برگشته را دارد و ردیف حساب دیگر را نه؛ پاک‌سازی دو بازار حساب و بازار موجود را برمی‌دارد)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `a3a03bf` (job `159747785473`، run `51678466156`) **success** (2m 52s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۵۱، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۴، `browser-test` ۶۹۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,498,249 بایت (ID `17806370721`، SHA256 `e04b3a65d25cc1cec1e8c5166f07d1256af5231f6b7f275ae0e931b7b6b2b706`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار **۵۴ از ۵۵** و یک بند تازهٔ پیاده‌نشده باز است: صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. `restore-filter` فقط روی صافی‌های `account` و `country` و `path` و `from`/`to` کار می‌کند و جست‌وجوی `q` صافی این کنش نیست؛ ردیف‌های بایگانی با بازگردانی پاک نمی‌شوند؛ کنش‌های `restore` و `restore-account` و برداشتن و افزودن بی‌تغییرند؛ پاسخ همچنان بی‌تماس و بی‌شناسه است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۱. دور ۱۲۰ — صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان (آخرین بند نقشهٔ کار پیشین)

### انتخاب مجموعه و دلیل آن

خوانش خلاصه‌های روزانهٔ دیده‌بان ردیف‌های برنامه و خلاصه‌های صف‌شدهٔ همهٔ حساب‌ها را یک‌جا می‌داد و راهی برای دیدن و گرفتن CSV فقط یک حساب نداشت. بند تازهٔ نقشهٔ کار: خواندن `GET /api/watch-daily` حساب را هم صافی کند: `?account=` شناسهٔ حساب (trim‌شده تا ۸۰ نویسه) فقط ردیف‌های برنامه و خلاصه‌های صف‌شدهٔ همان حساب را با `format=json` یا `csv` برگرداند و با `day` و دکمه‌های خواندن و صف‌کردن و CSV روزانه کار کند؛ حساب بی‌ردیف پاسخ خالی ۲۰۰ بدهد و پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده باشد؛ در بخش خلاصهٔ روزانهٔ پنل یک ورودی حساب کنار دکمه‌ها باشد و خواندن و CSV آن را بفرستد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdaily.js` (۳۳۶ → ۳۴۸ سطر): سرصفحهٔ فایل بند صافی حساب را دارد؛ در `read(input, sources, who)` مقدار `account = text(body.account, 80)` خوانده می‌شود، ردیف‌های برنامهٔ همان حساب (`one.accountId === account`) نگه داشته می‌شوند و پاسخ میدان `account` را کنار `day` و `rows` و `queuedDigests` و شمارش‌ها دارد؛ `queuedDigestsOf(outboxRows, account)` پیش از برش `KEEP` فقط خلاصه‌های صف‌شدهٔ همان حساب را می‌دهد؛ حساب بی‌ردیف یا ناشناس ردیف و خلاصهٔ صف‌شده ندارد و شمارش‌ها صفر و پاسخ ۲۰۰ است؛ `queuedDigestsOf` بدون حساب همان رفتار پیشین را دارد.
- `server/store.js` (۴۱۷۱ → ۴۱۷۲ سطر): `watchDailyRead` روز و صافی حساب را به `watchdaily.read({ day: body.day, account: body.account }, …)` می‌دهد و توضیح سرصفحه به‌روز است؛ `watchDailyRun` (صف‌کردن) بی‌تغییر می‌ماند.
- `server/index.js` (۵۷۵۳ → ۵۷۵۴ سطر): در `GET /api/watch-daily` پارامتر `account` (trim‌شده) به `store.watchDailyRead` داده می‌شود و توضیح سرصفحه صافی تازه را نام می‌برد؛ خروجی JSON و CSV و خطاهای روز و format بی‌تغییر در مسیر است.
- `irx-command.html` (۱۰۶۹۱ → ۱۰۷۰۹ سطر): واژهٔ دوزبانهٔ `wlDailyAccountFilter` («Account filter (USR-…)» / «صافی حساب (USR-…)») در هر دو فرهنگ؛ `wnAccountQuery(first)` و `wnDailyUrl()` نشانی `/api/watch-daily` را با `account=` می‌سازند؛ در بخش خلاصهٔ روزانهٔ پنل فرم `#wnFilterForm` با ورودی `wnAccountIn` کنار دکمه‌های خواندن و صف‌کردن و CSV آمد؛ دکمهٔ خواندن `wnDailyUrl()` را می‌خواند، پس از صف‌کردن همان صافی دوباره خوانده می‌شود و دکمهٔ CSV نشانی `format=csv` را با `account=` می‌گیرد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۴۱؛ ۲ بررسی ناهمگام تازه): بررسی ایستای ماژول و مسیر و ذخیره و صفحه و ورودی و هر دو فرهنگ؛ دو حساب با بازارهای دارای شکاف/تقاضای تازه و دو خلاصهٔ صف‌شده: خواندن بی‌صافی هر دو را می‌دهد؛ `account` با فاصله‌های اضافه trim و پاسخ فقط ردیف و خلاصهٔ همان حساب با شمارش‌های همان حساب؛ حساب دوم ردیف خودش؛ حساب ناشناس ۲۰۰ با ردیف و خلاصه و شمارش خالی؛ حساب ۹۰ نویسه‌ای تا ۸۰ نویسه بریده می‌شود؛ CSV صافی‌شده سرستون و فقط ردیف همان حساب و بی‌تماس و بی‌شناسهٔ پرونده است.
- `tools/http-test.js` **۱۱۵۲** (۱۱۵۱ + ۱): `GET /api/watch-daily?day=…&account=%20…%20` حساب فاصله‌دار را trim می‌کند و فقط ردیف‌های برنامه و خلاصه‌های صف‌شدهٔ همان حساب را با `account` در پاسخ و بی‌تماس و بی‌شناسهٔ پرونده می‌دهد؛ حساب ناشناس ۲۰۰ با `rows` و `queuedDigests` خالی و شمارش‌های صفر؛ `format=csv` با همان صافی فایل `irx-watch-daily.csv` با سرستون و فقط سطرهای همان حساب و `x-irx-rows` برابر و CSV حساب ناشناس فقط سرستون و `x-irx-rows` صفر.
- `tools/browser-test.js` **۶۹۴** (۶۹۲ + ۱ در هر اندازه: ورودی `wnAccountIn` در فرم خلاصهٔ روزانه و کنار دکمه‌های خواندن و صف‌کردن و CSV با برچسب «Account filter» و بی‌خطا و بی‌سرریز؛ خواندن با حساب، درخواست `/api/watch-daily?account=…` می‌فرستد و ردیف همان حساب و روز دیده می‌شود؛ حساب `USR-NOBODY` حالت خالی و بی‌خطا می‌دهد؛ دکمهٔ CSV با همان حساب درخواست `format=csv&account=…` می‌کند، فایل `irx-watch-daily.csv` را می‌دهد و خواندن فایل از سرور سرستون و `x-irx-rows` برابر و فقط سطرهای همان حساب و بی‌تماس و بی‌شناسه را نشان می‌دهد؛ خواندن JSON سرور حساب و روز و خلاصهٔ همان حساب و پاسخ خالی حساب ناشناس را تأیید می‌کند).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۴ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `eccadff` (job `159758014816`، run `51681567878`) **success** (3m 14s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۵۲، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۴، `browser-test` ۶۹۴ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 8,499,600 بایت (ID `17805764499`، SHA256 `df5c5ea1b8acb0402282925e3d9f71f7ae2b90f7c9340ea4b9a32efc62bcb71f`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. همهٔ ۵۵ بند پیشین نقشهٔ کار انجام شد و چهار بند تازه افزوده شد (نقشهٔ کار ۵۵ از ۵۹): صافی بازهٔ روز روی خلاصه‌های صف‌شدهٔ دیده‌بان، صف‌کردن خلاصهٔ روزانه فقط برای یک حساب، صافی حساب روی خلاصه‌های هفتگی دیده‌بان، نمایش خلاصهٔ دوره‌ای دیده‌بان در پنل با CSV.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی حساب فقط روی خواندن `GET /api/watch-daily` و CSV آن است و کنش صف‌کردن (POST) بی‌تغییر می‌ماند؛ حساب ناشناس پاسخ خالی ۲۰۰ می‌گیرد و خطای ۴۰۰ ندارد؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۲. دور ۱۲۱ — صافی بازهٔ روز روی خلاصه‌های صف‌شدهٔ دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خوانش خلاصه‌های روزانهٔ دیده‌بان خلاصه‌های صف‌شدهٔ همهٔ روزها را یک‌جا می‌داد و راهی برای دیدن و گرفتن CSV فقط روزهای یک بازه نبود. بند تازهٔ نقشهٔ کار: خواندن `GET /api/watch-daily` پارامترهای اختیاری `from` و `to` (هر کدام روز واقعی YYYY-MM-DD و پایان نه پیش از آغاز، وگرنه ۴۰۰) را بپذیرد و `queuedDigests` را به روزهای درون آن بازه محدود کند؛ با `day` و `account` و `format=json|csv` کار کند و CSV همان ردیف‌های صافی‌شده را با سرستون خود بدهد؛ در بخش خلاصهٔ روزانهٔ پنل دو ورودی از و تا کنار ورودی حساب باشند و دکمه‌های خواندن و CSV آن‌ها را بفرستند؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdaily.js` (۳۴۸ → ۳۷۵ سطر): سرصفحهٔ فایل بند بازهٔ روز را دارد؛ `queuedDigestsOf(outboxRows, account, from, to)` با `since = dayOf(from)` و `until = dayOf(to)` پیش از مرتب‌سازی و برش `KEEP` فقط ردیف‌های حساب خواسته‌شده و روزهای درون بازه را نگه می‌دارد؛ در `read(input, sources, who)` پس از صافی حساب، `fromRaw = text(body.from, 10)` و `from = fromRaw ? dayOf(fromRaw) : ""` خوانده می‌شود (روز نامعتبر ۴۰۰ «from is a real day, YYYY-MM-DD») و همان برای `to` («to is a real day, YYYY-MM-DD») و `from > to` ۴۰۰ «the period starts before it ends: from is after to»؛ `from` و `to` در پاسخ کنار `account` و `day` برمی‌گردند و ردیف‌های برنامه (`rows`) بی‌تأثیر از بازه‌اند؛ `rows` و `csv` بی‌تغییر از `queuedDigests` صافی‌شده می‌خوانند.
- `server/store.js` (۴۱۷۱ → ۴۱۷۳ سطر): `watchDailyRead` روز و حساب و بازه را به `watchdaily.read({ day: body.day, account: body.account, from: body.from, to: body.to }, …)` می‌دهد؛ `watchDailyRun` بی‌تغییر می‌ماند.
- `server/index.js` (۵۷۵۳ → ۵۷۵۶ سطر): در `GET /api/watch-daily` دو پارامتر `from` و `to` (trim‌شده) به `store.watchDailyRead` داده می‌شوند و توضیح سرصفحه بازه را نام می‌برد؛ خروجی JSON و CSV و خطای ۴۰۰ بازه بی‌تغییر در مسیر است.
- `irx-command.html` (۱۰۷۰۸ → ۱۰۷۲۰ سطر): واژه‌های دوزبانهٔ `wlDailyFrom` («From day (YYYY-MM-DD)» / «از روز (YYYY-MM-DD)») و `wlDailyTo` («To day (YYYY-MM-DD)» / «تا روز (YYYY-MM-DD)») در هر دو فرهنگ؛ `wnAccountQuery(first)` نشانی را از `wnAccountIn` و `wnFromIn` و `wnToIn` به همان ترتیب با `account=` و `from=` و `to=` می‌سازد (هر کدام که تایپ شده باشد)؛ فرم `#wnFilterForm` دو ورودی `wnFromIn` و `wnToIn` را با جای‌نگهدار `2026-01-01` و `2026-01-31` پس از ورودی حساب و پیش از دکمه‌ها دارد؛ خواندن `wnDailyUrl()` و دکمهٔ CSV نشانی `format=csv` را با همان بازه و صافی حساب می‌خوانند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۰۰ چاپی (شمارشی ۱۲۴۳؛ ۲ بررسی ناهمگام تازه): بررسی ایستای ماژول و ذخیره و مسیر و صفحه و هر دو فرهنگ؛ پنج خلاصهٔ صف‌شده روی روزهای ۲۰۲۶-۰۴-۰۸ تا ۱۱ برای `USR-A` و یکی ۲۰۲۶-۰۴-۱۰ برای `USR-B`: خواندن بی‌صافی ۵؛ بازهٔ ۰۹..۱۰ سه؛ حساب `USR-A` با همان بازه دو ردیف به ترتیب ۱۰ سپس ۰۹؛ تنها `from` دو؛ تنها `to` دو؛ بازهٔ خالی صفر با ماندن ردیف برنامه؛ خواندن فقط `day` یک؛ `from`/`to` نامعتبر و بازهٔ وارونه ۴۰۰؛ CSV سرستون و فقط دو سطر ۱۰/۰۹ حساب `USR-A` و بی `USR-B`/۱۱/`@`/`REQ-`.
- `tools/http-test.js` **۱۱۵۴** (۱۱۵۲ + ۲): `from=2026-02-30` و `to=2026-13-01` و بازهٔ وارونه هر سه ۴۰۰ JSON با پیام درست؛ `GET` با حساب و بازهٔ دو روزه هر دو روز و ردیف‌های برنامهٔ همان حساب را می‌دهد؛ فقط روز بعد و فقط امروز هر کدام تنها خلاصه‌های همان روز را؛ بازهٔ ۲۰۲۰ خالی با ماندن ردیف‌های برنامه؛ پاسخ بی‌تماس و بی‌شناسهٔ پرونده؛ `format=csv` با بازهٔ یک‌روزه سرستون و `x-irx-rows` برابر و فقط سطرهای همان روز و حساب و بی `@`/`REQ-`/شناسهٔ پرونده، و بازهٔ وارونه با `format=csv` پاسخ ۴۰۰ JSON.
- `tools/browser-test.js` **۶۹۶** (۶۹۴ + ۱ بررسی تازه در هر اندازه: ورودی‌های `wnFromIn` و `wnToIn` در فرم `#wnFilterForm` و کنار دکمه‌ها و پس از ورودی حساب با برچسب‌های From day و To day و بی‌خطا و بی‌سرریز؛ خواندن با حساب و بازهٔ یک‌روزه درخواست `/api/watch-daily?account=…&from=…&to=…` می‌فرستد و ردیف همان روز را نشان می‌دهد؛ روز بعد با همان حساب حالت خالی می‌دهد؛ دکمهٔ CSV با همان بازه درخواست `format=csv` می‌کند، فایل `irx-watch-daily.csv` را می‌دهد و خواندن فایل از سرور سرستون و `x-irx-rows` برابر و فقط سطرهای همان روز و حساب و بی‌تماس و بی‌شناسه را نشان می‌دهد؛ خواندن JSON سرور بازه و حساب و روز و خلاصه‌های همان روز را تأیید و ۴۰۰ روز بد و بازهٔ وارونه را بررسی می‌کند؛ بازهٔ وارونه در پنل خطای «before it ends» را بی‌سرریز نشان می‌دهد و سپس با پاک‌کردن ورودی‌ها خواندن موفق پنل را بی‌خطا می‌گذارد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۴ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `89a19c8` (job `159774227589`، run `51686484012`) **success** (3m 3s) در اجرای نخست پس از رفع آزمون: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۰۰ چاپی، `http-test` ۱۱۵۴، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۴، `browser-test` ۶۹۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,501,338 بایت (ID `17809278166`، SHA256 `68d382d30c4a2d236bc43e4b9e99a79563bac59d797ca944d8be72d1b12e7acf`). اجرای نخست این دور (`ced9ece`، job `159767163564`) در خود آزمون مرورگر خطای نگارشی داشت و در `5874290` رفع شد؛ آن اجرا نیز به‌دلیل لاگ ۴۰۰ و خطای باقی‌ماندهٔ بازهٔ وارونه پیش از آزمون‌های بایگانی و سیاست سرخ شد و با پاک‌کردن خطا و لاگ‌ها و خواندن دوبارهٔ موفق در `89a19c8` سبز شد.

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. بند «صافی بازهٔ روز روی خلاصه‌های صف‌شدهٔ دیده‌بان» بسته شد (نقشهٔ کار ۵۶ از ۵۹)؛ سه بند تازهٔ پیاده‌نشده: صف‌کردن خلاصهٔ روزانه فقط برای یک حساب، صافی حساب روی خلاصه‌های هفتگی دیده‌بان، نمایش خلاصهٔ دوره‌ای دیده‌بان در پنل با CSV.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی بازه فقط روی `queuedDigests` و CSV آن است و ردیف‌های برنامه (`rows`) و کنش صف‌کردن (POST) را تغییر نمی‌دهد؛ نبودن `from` یا `to` یعنی بی‌صافی؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۳. دور ۱۲۲ — صف‌کردن خلاصهٔ روزانه فقط برای یک حساب (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خوانش خلاصه‌های روزانهٔ دیده‌بان با صافی حساب کار می‌کرد، اما کنش صف‌کردن (POST) ردیف WATCHDAY همهٔ حساب‌ها را می‌ساخت. بند تازهٔ نقشهٔ کار: `POST /api/watch-daily` صافی `account` (trim‌شده تا ۸۰ نویسه) را بپذیرد و فقط برای همان حساب ردیف WATCHDAY صف کند و پاسخ `accounts` و `markets` و `notifications` را به همان حساب محدود کند؛ حساب ناشناس با `queued: 0` پاسخ ۲۰۰ بدهد و حساب دیگر صف نشود؛ کلید روز و Audit `watch.daily` و بی‌تماسی و بی‌شناسه‌بودن پاسخ بماند؛ دکمهٔ صف‌کردن بخش خلاصهٔ روزانهٔ پنل حساب تایپ‌شده را با POST بفرستد و سپس همان صافی را از سرور بخواند؛ آزمون قواعد، HTTP و PG.

### پیاده‌سازی (Code)

- `server/watchdaily.js` (۳۷۵ → ۳۸۱ سطر): توضیح سرصفحه بند صف‌کردن با همان صافی `account` را دارد؛ `read` با صافی حساب از پیش ردیف‌های برنامه و شمارش‌ها را به همان حساب محدود می‌کرد، پس کنش صف‌کردن با همان برنامه فقط ردیف همان حساب را با کلید `WATCHDAY:<day>:<account>` می‌سازد و پاسخ `accounts` و `markets` و `notifications` و `counts` همان حساب را دارد؛ کلید روز و `outboxOf` و واژه‌ها بی‌تغییرند.
- `server/store.js` (۴۱۷۳ → ۴۱۷۴ سطر): `watchDailyRun` در هر دو فراخوانی `watchdaily.read({ day: body.day, account: body.account }, …)` (پیش‌نمایش و درون `changeWith`) صافی حساب را می‌دهد؛ Audit `watch.daily` فقط برای ردیف‌های همان حساب نوشته می‌شود؛ حساب ناشناس برنامهٔ خالی دارد و پاسخ ۲۰۰ با `queued: 0` و `repeated: 0` و `notifications: []` می‌دهد؛ `watchDailyRead` بی‌تغییر است.
- `server/index.js` (۵۷۵۶ → ۵۷۵۹ سطر): در شاخهٔ `POST /api/watch-daily` مقدار `account: String((wnBody && wnBody.account) || "").trim()` به `store.watchDailyRun` داده می‌شود و توضیح سرصفحه صف‌کردن برای یک حساب را نام می‌برد.
- `irx-command.html` (۱۰۷۲۰ → ۱۰۷۲۲ سطر): شاخهٔ `wn-queue` حساب تایپ‌شده (`ledgerValue("wnAccountIn")`) را در بدن POST می‌فرستد و سپس با `wnDailyUrl()` همان صافی حساب و از/تا را از سرور می‌خواند؛ توضیح بالای `wnAccountQuery` این رفتار را نام می‌برد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۱۵ چاپی (۲ بررسی ناهمگام تازه): بررسی ایستای دو فراخوانی `watchdaily.read` با حساب در `watchDailyRun`، مسیر POST با `account` trim‌شده، و دکمهٔ صف‌کردن پنل با حساب و خواندن دوباره؛ رفتار با دو حساب و دو بازار: خواندن با `account` فاصله‌دار trim می‌شود و فقط ردیف و شمارش همان حساب را می‌دهد، صف‌کردن فقط یک ردیف با کلید روز می‌سازد، حساب دوم صف نمی‌شود، حساب ناشناس ۲۰۰ خالی می‌گیرد، حساب ۹۰ نویسه‌ای تا ۸۰ نویسه بریده می‌شود و پاسخ بی‌تماس و بی‌شناسهٔ پرونده است.
- `tools/http-test.js` **۱۱۵۶** (۱۱۵۴ + ۲): بازار یک حساب دوم و بازار مالک اول با پروندهٔ تازه در روزی تازه؛ `POST` با حساب فاصله‌دار فقط ردیف همان حساب را با کلید روز صف می‌کند و پاسخ `accounts`/`markets`/`notifications`/`counts` را به آن محدود می‌کند، ردیف صندوق و Audit `watch.daily` را می‌نویسد و حساب دیگر صف نمی‌شود؛ `POST` حساب ناشناس ۲۰۰ با `queued: 0` و بی‌ردیف است؛ سپس `POST` حساب دیگر فقط ردیف خودش را صف می‌کند و دو ردیف روز در صندوق می‌مانند.
- `tools/stage-b-pg-flow-test.js` **۱۶۶** (۱۶۴ + ۲ روی PostgreSQL): دو بازار دو حساب با `restore-account` از بایگانی روی PostgreSQL و پروندهٔ تازه؛ `POST` با حساب اول فقط یک ردیف صندوق با کلید روز و یک ردیف `audit_event` با کنش `watch.daily` در پایگاه داده می‌سازد و حساب دوم صف نمی‌شود؛ `POST` حساب ناشناس ۲۰۰ با `queued: 0` است؛ `POST` حساب دوم ردیف دوم را می‌سازد و دو ردیف صندوق و دو ردیف Audit در پایگاه داده دیده می‌شوند؛ سپس بازارها پاک می‌شوند.
- `tools/browser-test.js` **۶۹۸** (۶۹۶ + ۱ بررسی تازه در هر اندازه: دکمهٔ صف‌کردن با حساب تایپ‌شده `POST /api/watch-daily` را با `account` در بدن می‌فرستد و `GET` بعدی `/api/watch-daily?account=…` است؛ ردیف همان حساب بی‌خطا و بی‌سرریز نشان داده می‌شود).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

### CI

- `dbe3900` (job `159790903546`، run `51691540901`) **success** (2m 58s): Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۱۵ چاپی، `http-test` ۱۱۵۶، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۶، `browser-test` ۶۹۸ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,499,280 بایت (ID `17811346751`، SHA256 `4a84f90a5e044ef88b314c339d31f4e4bec53be9704b2a56a481124396f745cb`). کد و آزمون‌ها در `23b2c13` آمدند و سه اصلاح آزمون در `bc217fd`، `8bd1a66` و `dbe3900` انجام شد: رشتهٔ ایستای دکمهٔ صف‌کردن در بررسی دور ۱۲۰، فیلتر ردیف‌های صندوق با واژه‌های روز (فهرست صندوق کلید یکتاسازی را نمی‌دهد)، و بررسی نبود خلاصهٔ صف‌شدهٔ حساب دیگر در همان روز.

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. بند «صف‌کردن خلاصهٔ روزانه فقط برای یک حساب» بسته شد (نقشهٔ کار ۵۷ از ۵۹)؛ دو بند تازهٔ پیاده‌نشده: صافی حساب روی خلاصه‌های هفتگی دیده‌بان، نمایش خلاصهٔ دوره‌ای دیده‌بان در پنل با CSV.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی حساب فقط روی `POST /api/watch-daily` (صف‌کردن) است و خواندن GET و CSV آن بی‌تغییر مانده‌اند؛ حساب ناشناس پاسخ ۲۰۰ با `queued: 0` می‌گیرد و خطای ۴۰۰ ندارد؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۴. دور ۱۲۳ — صافی حساب روی خلاصه‌های هفتگی دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خوانش خلاصه‌های هفتگی دیده‌بان ردیف‌های برنامه و خلاصه‌های صف‌شدهٔ `WATCHWEEK` همهٔ حساب‌ها را یک‌جا می‌داد و راهی برای دیدن و گرفتن CSV فقط یک حساب نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-digest` صافی `account` (trim‌شده تا ۸۰ نویسه) را بپذیرد: فقط ردیف‌های برنامه و خلاصه‌های صف‌شدهٔ `WATCHWEEK` همان حساب را با `format=json` یا `csv` برگرداند و با `day` کار کند؛ حساب بی‌ردیف پاسخ خالی ۲۰۰ بدهد و پاسخ بی‌تماس و بی‌شناسهٔ پرونده بماند؛ در بخش خلاصه‌های هفتگی پنل یک ورودی حساب کنار دکمه‌ها باشد و دکمه‌های خواندن و CSV آن را بفرستند؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchdigest.js` (۳۵۲ → ۳۶۵ سطر): سرصفحهٔ فایل بند صافی حساب را دارد؛ `queuedDigestsOf(outboxRows, account)` با `wanted = text(account, 80)` پیش از مرتب‌سازی و برش `KEEP` فقط ردیف‌های همان حساب را می‌دهد؛ در `read(input, sources, who)` پس از روز و هفته `account = text(body.account, 80)` خوانده می‌شود، `matched` ردیف‌های برنامه را به همان حساب محدود می‌کند، `kept` و شمارش‌ها و `queuedDigests` همان حساب را دارند و پاسخ میدان `account` را کنار `day` و `week` می‌دهد؛ حساب بی‌ردیف پاسخ خالی ۲۰۰ دارد؛ `rows`/`csv` بی‌تغییر از همان `queuedDigests` صافی‌شده ساخته می‌شوند.
- `server/store.js` (۴۱۷۴ → ۴۱۷۴ سطر): `watchDigestRead` روز و حساب را به `watchdigest.read({ day: body.day, account: body.account }, …)` می‌دهد و توضیح سرصفحه به‌روز است؛ `watchDigestRun` بی‌تغییر می‌ماند.
- `server/index.js` (۵۷۵۹ → ۵۷۶۰ سطر): در `GET /api/watch-digest` پارامتر `account` (trim‌شده) به `store.watchDigestRead` داده می‌شود و توضیح سرصفحه صافی تازه را نام می‌برد؛ خروجی JSON و CSV و خطای روز و format بی‌تغییر در مسیر است.
- `irx-command.html` (۱۰۷۲۲ → ۱۰۷۴۰ سطر): واژهٔ دوزبانهٔ `wlDigestAccountFilter` («Account filter (USR-…)» / «صافی حساب (USR-…)») در هر دو فرهنگ؛ `wdAccountQuery(first)` و `wdDigestUrl()` نشانی `/api/watch-digest` را با `account=` می‌سازند؛ در بخش خلاصه‌های هفتگی پنل فرم `#wdFilterForm` با ورودی `wdAccountIn` کنار دکمه‌های خواندن و CSV آمد؛ دکمهٔ خواندن `wdDigestUrl()` را می‌خواند و دکمهٔ CSV نشانی `format=csv` را با `account=` می‌گیرد.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۱۷ چاپی (۲ بررسی ناهمگام تازه): بررسی ایستای ماژول و ذخیره و مسیر و صفحه و هر دو فرهنگ؛ دو حساب با بازارهای دارای شکاف/تقاضای تازه و دو خلاصهٔ صف‌شده برای `USR-A` و `USR-B`: خواندن بی‌صافی هر دو را می‌دهد؛ `account` با فاصله‌های اضافه trim و پاسخ فقط ردیف‌ها و خلاصه‌های صف‌شدهٔ همان حساب با شمارش‌های همان حساب؛ حساب ناشناس ۲۰۰ خالی؛ حساب ۹۰ نویسه‌ای تا ۸۰ نویسه بریده می‌شود؛ CSV صافی‌شده سرستون و فقط ردیف‌های همان حساب و بی‌تماس و بی‌شناسهٔ پرونده است.
- `tools/http-test.js` **۱۱۵۸** (۱۱۵۶ + ۲): دو حساب با بازار تازه در هفته‌ای تازه؛ `POST /api/watch-digest` هر دو ردیف را صف می‌کند؛ `GET /api/watch-digest?day=…&account=%20…%20` حساب را trim می‌کند و فقط ردیف برنامه و خلاصه‌های صف‌شدهٔ همان حساب را با `account` و شمارش‌های همان حساب و بی‌تماس و بی‌شناسهٔ پرونده می‌دهد؛ حساب دیگر در صافی خودش ردیف خودش را دارد؛ حساب `USR-NOBODY` ۲۰۰ با `rows` و `queuedDigests` خالی و شمارش‌های صفر؛ `format=csv` با همان صافی فایل `irx-watch-digest.csv` با سرستون و فقط سطرهای همان حساب و `x-irx-rows` برابر و CSV حساب ناشناس فقط سرستون و `x-irx-rows` صفر.
- `tools/browser-test.js` **۷۰۰** (۶۹۸ + ۱ بررسی تازه در هر اندازه: ورودی `wdAccountIn` در فرم `#wdFilterForm` کنار دکمه‌های خواندن و CSV با برچسب «Account filter» و بی‌خطا و بی‌سرریز؛ خواندن با حساب، درخواست `/api/watch-digest?account=…` می‌فرستد و ردیف همان حساب و هفته دیده می‌شود؛ `USR-NOBODY` حالت خالی می‌دهد؛ دکمهٔ CSV با همان حساب درخواست `format=csv&account=…` می‌کند، فایل `irx-watch-digest.csv` را می‌دهد و خواندن فایل از سرور سرستون و `x-irx-rows` برابر و فقط سطرهای همان حساب و بی‌تماس و بی‌شناسه را نشان می‌دهد؛ سپس ورودی پاک و پنل دوباره بی‌خطا خوانده می‌شود).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۶ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `cb836e7` (job `159797657973`، run `51693571542`) **success** (2m 32s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۱۷ چاپی، `http-test` ۱۱۵۸، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۶، `browser-test` ۷۰۰ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,496,546 بایت (ID `17811153752`، SHA256 `944ba42cedfa872043ef1240ae72d7e4403d30d832ec577ad45fe42939610125`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. بند «صافی حساب روی خلاصه‌های هفتگی دیده‌بان» بسته شد (نقشهٔ کار ۵۸ از ۵۹)؛ یک بند تازهٔ پیاده‌نشده مانده: نمایش خلاصهٔ دوره‌ای دیده‌بان در پنل با CSV.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی حساب فقط روی خواندن `GET /api/watch-digest` و CSV آن است و کنش صف‌کردن (POST) بی‌تغییر می‌ماند؛ حساب ناشناس پاسخ خالی ۲۰۰ می‌گیرد و خطای ۴۰۰ ندارد؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۵. دور ۱۲۴ — نمایش خلاصهٔ دوره‌ای دیده‌بان در پنل با CSV (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خوانش خلاصهٔ دوره‌ای دیده‌بان (`GET /api/watch-summary`) در سرور آماده بود، اما در پنل دیده‌بان صفحهٔ فرمان بخشی برای آن نبود تا مالک ردیف‌های کشور، مسیر، پروندهٔ تازه، مقدار تازه، شکاف کنونی و دلیل‌های نوشته و جمع‌ها را ببیند و CSV بگیرد. بند تازهٔ نقشهٔ کار: در پنل دیده‌بان صفحهٔ فرمان بخش «خلاصهٔ دوره‌ای» با دو ورودی از روز و تا روز و دکمه‌های خواندن و دریافت CSV اضافه شود: خواندن `GET /api/watch-summary` را با `from` و `to` از سرور می‌خواند و ردیف‌ها و جمع‌ها را نشان می‌دهد؛ دکمهٔ CSV همان بازه را با `format=csv` می‌خواند و فایل `irx-watch-summary-<from>-<to>.csv` را دانلود می‌کند؛ بازهٔ نامعتبر ۴۰۰ با پیام سرور، حالت خالی و بی‌سرریزی در تلفن و دسکتاپ؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `irx-command.html` (۱۰۷۴۰ → ۱۰۸۴۰ سطر): واژه‌های دوزبانهٔ `wlSummaryTitle` و `wlSummaryHint` و `wlSummaryFrom` و `wlSummaryTo` و `wlSummaryLoad` و `wlSummaryCsv` و `wlSummaryCountry` و `wlSummaryPath` و `wlSummaryNewCases` و `wlSummaryNewQty` و `wlSummaryGap` و `wlSummaryReasons` و `wlSummaryTotals` و `wlSummaryDays` و `wlSummaryRows` و `wlSummaryGaps` و `wlSummaryNone` در هر دو فرهنگ؛ `wlSummaryUrl(format)` نشانی `/api/watch-summary` را با `from` و `to` از فرم و برای CSV با `format=csv` می‌سازد؛ `wlSummaryGap` شکاف را با سمت و کمبودها می‌نویسد؛ `wlSummaryOut()` جمع‌ها و جدول شش‌ستونی کشور، مسیر، پروندهٔ تازه، مقدار تازه، شکاف کنونی و دلیل‌های نوشته را با حالت خالی می‌سازد؛ بخش «خلاصهٔ دوره‌ای» در پنل دیده‌بان با `roomNote("watchSummary")` و فرم `#wsFilterForm` و ورودی‌های `wsFromIn`/`wsToIn` و دکمه‌های خواندن (`ws-load`) و `data-wscsv='1'` و `div#wlSummaryOut` آمد؛ شاخهٔ `ws-load` در `roomClick` با `roomLoad("watchSummary", wlSummaryUrl("json"))` و شاخهٔ `data-wscsv` در شنوندهٔ کلیک همان بازه را با `format=csv` می‌خواند و فایل `irx-watch-summary-<from>-<to>.csv` را با `download` و پیام `saved` می‌دهد و خطای سرور را با `IRX_ERROR.text` در toast نشان می‌دهد؛ `[data-wscsv]` به فهرست شنوندهٔ کلیک افزوده شد. `server/watchsummary.js` و `server/store.js` و `server/index.js` بی‌تغییر (مسیر و CSV و خطای ۴۰۰ از پیش آماده).

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۱۹ چاپی (۲ بررسی ناهمگام تازه): بررسی ایستای بخش خلاصهٔ دوره‌ای، فرم و ورودی‌ها و دکمه‌ها، نشانی‌ساز و مسیر CSV و نام فایل و هر دو فرهنگ؛ رفتار خوانش خلاصه: ردیف یک بازار با کشور و مسیر و پروندهٔ تازه و مقدار تازه و دلیل نوشته و جمع‌ها، فهرست خالی با جمع‌های صفر، CSV سرستون و ردیف، و خطای ۴۰۰ نوشتهٔ سرور برای بازهٔ وارونه و روزهای ناقص.
- `tools/http-test.js` **۱۱۵۹** (۱۱۵۸ + ۱): CSV خلاصه با `content-disposition` نام `irx-watch-summary-<from>-<to>.csv` را دارد و بازهٔ وارونه ۴۰۰ با پیام «not before its start» و روزهای ناقص ۴۰۰ با پیام «two days» می‌دهد.
- `tools/browser-test.js` **۷۰۲** (۷۰۰ + ۱ بررسی تازه در هر اندازه: بخش خلاصهٔ دوره‌ای با ورودی‌های از/تا و دکمه‌های خواندن و CSV در فرم و برچسب‌های From day/To day و بی‌خطا و بی‌سرریز؛ خواندن با بازهٔ امروز روی فهرست خالی حالت خالی می‌دهد؛ با یک بازار و پروندهٔ تازه ردیف کشور و مسیر و پروندهٔ تازه و مقدار تازه و شکاف کنونی و دلیل‌های نوشته و جمع‌ها دیده می‌شود؛ دکمهٔ CSV همان بازه را با `format=csv` می‌خواند و فایل `irx-watch-summary-<from>-<to>.csv` را می‌دهد و خواندن فایل از سرور سرستون و ردیف را نشان می‌دهد و بی‌تماس و بی‌شناسهٔ پرونده است؛ بازهٔ وارونه خطای «not before its start» را بی‌سرریز نشان می‌دهد و سپس خواندن موفق و برداشتن بازار پنل را بی‌خطا می‌گذارد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۶ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `7ae8368` (job `159805562414`، run `51695959612`) **success** (2m 53s): Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۱۹ چاپی، `http-test` ۱۱۵۹، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۶، `browser-test` ۷۰۲ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,505,443 بایت (ID `17813317507`، SHA256 `0fcabf79813e01a9638102aa1393d39dcfa52c5ce580c1e452eeb989c598a8eb`). اجرای نخست (`48e76a6`، job `159803605425`) در سوئیت مرورگر شکست خورد چون پس از هر `render()` فرم خالی می‌شد و آزمون پیش از خواندن دوم روزها را دوباره نمی‌نوشت (و یک ۴۰۰ در لاگ می‌ماند)؛ در `7ae8368` روزها پیش از هر خواندن دوباره نوشته شدند و سبز شد.

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. آخرین بند باز نقشهٔ کار بسته شد (نقشهٔ کار ۵۹ از ۵۹) و چهار بند تازهٔ پیاده‌نشده افزوده شد (نقشهٔ کار ۵۹ از ۶۳): صافی کشور و مسیر روی خلاصهٔ دوره‌ای دیده‌بان، مقایسهٔ دو بازهٔ خلاصهٔ دوره‌ای، نمایش روند بازارهای زیر نظر در صفحهٔ تازهٔ روند دیده‌بان، ذخیرهٔ عکس فوری خلاصهٔ دوره‌ای.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بخش خلاصهٔ دوره‌ای فقط نمایش و دانلود CSV همان مسیر آمادهٔ سرور است و صافی کشور/مسیر و مقایسهٔ بازه‌ها و ذخیرهٔ عکس فوری در بندهای تازه‌اند و پیاده نشده‌اند؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۶. دور ۱۲۵ — صافی کشور و مسیر روی خلاصهٔ دوره‌ای دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصهٔ دوره‌ای دیده‌بان همهٔ بازارهای زیر نظر را در یک بازهٔ روز می‌داد و راهی برای دیدن و گرفتن CSV فقط بازارهای یک کشور یا یک مسیر تجاری نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-summary` صافی‌های `country` (دو حرف لاتین) و `path` (یکی از چهار مسیر domestic/export/import/service) را در کنار `from` و `to` بپذیرد: فقط ردیف‌های بازارهای همان کشور و مسیر برگردند و جمع‌ها و CSV هم همان صافی را داشته باشند؛ مقدار نامعتبر ۴۰۰ با پیام نوشته بدهد؛ در بخش خلاصهٔ دوره‌ای پنل دیده‌بان یک ورودی کشور و یک گزینهٔ انتخاب مسیر کنار از/تا باشد و دکمه‌های خواندن و CSV آن‌ها را بفرستند؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchsummary.js` (۱۹۵ → ۲۱۴ سطر): سرصفحهٔ فایل بند صافی‌های کشور و مسیر را دارد؛ در `read(input, sources, who)` پس از سنجش بازه، `countryAsked = text(body.country, 60)` و `wantedCountry = countryAsked ? countryAsked.toUpperCase() : ""` خوانده می‌شود (دو حرف لاتین وگرنه ۴۰۰ «the country filter is two letters: IR, DE…») و `pathAsked = text(body.path, 20)` و `wantedPath = pathAsked ? pathAsked.toLowerCase() : ""` (یکی از `watchlist.PATHS` وگرنه ۴۰۰ «the path filter is one of: domestic, export, import, service»)؛ در حلقهٔ بازارها ردیف‌های بیرون صافی پیش از شمارش تقاضا و شکاف و جمع‌ها انداخته می‌شوند، پس ردیف‌ها و جمع‌ها و CSV (که از همان `rows` ساخته می‌شود) همان صافی را دارند؛ پاسخ `country` و `path` را کنار `from` و `to` و `days` می‌دهد.
- `server/store.js` (۴۱۷۴ → ۴۱۷۶ سطر): `watchSummaryRead` کشور و مسیر را به `watchsummary.read({ from: body.from, to: body.to, country: body.country, path: body.path }, …)` می‌دهد و توضیح سرصفحه صافی‌ها را نام می‌برد.
- `server/index.js` (۵۷۶۰ → ۵۷۶۴ سطر): در `GET /api/watch-summary` پارامترهای `country` و `path` (trim‌شده) به `store.watchSummaryRead` داده می‌شوند و توضیح سرصفحه صافی‌ها و ۴۰۰ آن‌ها را نام می‌برد؛ خروجی JSON و CSV و نام فایل `irx-watch-summary-<from>-<to>.csv` بی‌تغییر در مسیر است.
- `irx-command.html` (۱۰۸۴۰ → ۱۰۸۵۷ سطر): واژه‌های دوزبانهٔ `wlSummaryCountryFilter` («Country filter (DE)» / «صافی کشور (DE)») و `wlSummaryPathFilter` («Trade path filter» / «صافی مسیر تجاری») و `wlSummaryPathAll` («All trade paths» / «همهٔ مسیرها») در هر دو فرهنگ؛ در فرم `#wsFilterForm` بخش خلاصهٔ دوره‌ای ورودی `wsCountryIn` و گزینهٔ انتخاب `wsPathIn` با «همهٔ مسیرها» و چهار مسیر پس از ورودی‌های از/تا و پیش از دکمه‌ها آمد؛ `wlSummaryUrl(format)` نشانی را با `country=` و `path=` (هر کدام که پر باشد) و برای CSV با `format=csv` می‌سازد، پس دکمه‌های خواندن و CSV هر دو صافی‌ها را می‌فرستند.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۲۱ چاپی (۲ بررسی ناهمگام تازه): بررسی ایستای ماژول و ذخیره و مسیر و صفحه و هر دو فرهنگ؛ رفتار با دو بازار `DE/export` و `FR/import`: خواندن بی‌صافی هر دو ردیف و جمع‌ها؛ `country` با فاصله‌های اضافه و حروف کوچک trim و بزرگ می‌شود و فقط ردیف و جمع همان کشور را می‌دهد؛ `path` با فاصله و حروف بزرگ فقط ردیف و جمع همان مسیر را؛ ترکیب کشور و مسیر فقط ردیف جور؛ ترکیبی بی‌بازار پاسخ ۲۰۰ با ردیف و جمع صفر؛ CSV صافی‌شده سرستون و فقط ردیف همان کشور؛ کشور نامعتبر و مسیر نامعتبر ۴۰۰ با پیام نوشته.
- `tools/http-test.js` **۱۱۶۱** (۱۱۵۹ + ۲): `path=EXPORT` فقط ردیف `DE/export` و جمع‌هایش را می‌دهد؛ `country=%20de%20` هر دو ردیف `DE` را با `country` در پاسخ؛ ترکیب `country=DE&path=import` فقط ردیف `import` با جمع صفر؛ ترکیب بی‌بازار `FR/export` ردیف و جمع صفر ۲۰۰؛ پاسخ بی‌تماس و بی‌شناسهٔ پرونده؛ CSV با `country=DE&path=export` سرستون و فقط همان ردیف و `x-irx-rows` برابر؛ کشور `DEU` ۴۰۰ «two letters» و مسیر `air` ۴۰۰ «one of: domestic, export, import, service».
- `tools/browser-test.js` **۷۰۴** (۷۰۲ + ۱ بررسی تازه در هر اندازه: ورودی کشور و گزینهٔ انتخاب مسیر با پنج گزینه در فرم و پس از از/تا و کنار دکمه‌ها با برچسب‌های Country filter و Trade path filter و بی‌خطا و بی‌سرریز؛ خواندن با کشور فقط بازار همان کشور را نشان می‌دهد؛ خواندن با مسیر export فقط بازار همان مسیر را؛ ترکیب کشور و مسیر بی‌بازار حالت خالی می‌دهد؛ CSV با کشور و مسیر همان صافی‌ها را می‌فرستد و فایل `irx-watch-summary-<from>-<to>.csv` فقط ردیف همان بازار را دارد؛ کشور `DEU` خطای «two letters» را بی‌سرریز نشان می‌دهد و سپس خواندن بی‌صافی و برداشتن بازارها پنل را بی‌خطا می‌گذارد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۶ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `cdd0540` (job `159812722151`، run `51698120744`) **success** (2m 54s) در اجرای نخست: Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۲۱ چاپی، `http-test` ۱۱۶۱، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۶، `browser-test` ۷۰۴ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,502,014 بایت (ID `17813428540`، SHA256 `ebe13ebe5d531dfa7c6b01c72542a3bc073c1d6ff0895832729be8e0a072321b`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. بند «صافی کشور و مسیر روی خلاصهٔ دوره‌ای دیده‌بان» بسته شد (نقشهٔ کار ۶۰ از ۶۳)؛ سه بند تازهٔ پیاده‌نشده مانده: مقایسهٔ دو بازهٔ خلاصهٔ دوره‌ای، نمایش روند بازارهای زیر نظر در صفحهٔ تازهٔ روند دیده‌بان، ذخیرهٔ عکس فوری خلاصهٔ دوره‌ای.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی‌ها فقط روی خواندن `GET /api/watch-summary` و CSV آن‌اند و نام فایل همچنان از بازه است؛ پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ مقایسهٔ بازه‌ها و صفحهٔ روند و عکس فوری در بندهای تازه‌اند و پیاده نشده‌اند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).


## ۱۱۷. دور ۱۲۶ — مقایسهٔ دو بازهٔ خلاصهٔ دوره‌ای دیده‌بان (ویژگی تازهٔ نقشهٔ کار؛ نه ردیفی از ۳۲۱)

### انتخاب مجموعه و دلیل آن

خلاصهٔ دوره‌ای دیده‌بان هر بازار زیر نظر را برای یک بازهٔ روز می‌داد و صافی کشور و مسیر داشت، ولی راهی برای دیدن تغییر یک بازار میان دو بازه نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-summary` با `compareFrom` و `compareTo` ردیف هر بازار را با اختلاف پروندهٔ تازه و مقدار تازه، شکاف هر دو بازه، جمع‌های هر دو بازه و اختلافشان برگرداند و بازارهای تازه یا کاسته را نشان دهد؛ بازهٔ نامعتبر ۴۰۰ با پیام نوشته بدهد؛ در بخش خلاصهٔ دوره‌ای پنل دیده‌بان بازهٔ دوم از/تا و دکمهٔ CSV مقایسه باشد و CSV مقایسه همان جدول را با نام `irx-watch-summary-compare-<from>-<to>.csv` بدهد؛ آزمون قواعد، HTTP و مرورگر.

### پیاده‌سازی (Code)

- `server/watchsummary.js` (۲۱۴ → ۳۲۱ سطر): سرصفحهٔ فایل بند مقایسه را دارد؛ `CSV_COMPARE_HEAD` با سرستون `country,path,newCases,compareNewCases,caseDiff,newQty,compareNewQty,qtyDiff,gap,compareGap,gapChanged,isNew,isReduced` و `gapKeyOf` برای سنجش تغییر شکاف؛ در `read` پس از سنجش کشور و مسیر، `compareFrom`/`compareTo` با `text(…, 10)` و `dayOf` سنجیده می‌شوند و ناقص یا روز نامعتبر ۴۰۰ «the comparison names its two days: compareFrom and compareTo, each a real date YYYY-MM-DD» و بازهٔ وارونه ۴۰۰ «the end of the comparison is not before its start» می‌دهد؛ چون `compareFrom` یا `compareTo` آمده باشد، پاسخ بلوک `compare` با `from`/`to`/`days`/`rows`/`totals` و `delta` (اختلاف جمع‌های بازهٔ اصلی و بازهٔ مقایسه) را دارد؛ هر ردیف مقایسه `newCases`/`compareNewCases`/`caseDiff`/`newQty`/`compareNewQty`/`qtyDiff`/`gap`/`compareGap`/`gapChanged`/`isNew`/`isReduced` دارد (`gap` و `compareGap` شکاف کنونی موتور است و `gapChanged` همیشه `false`)، صافی کشور و مسیر روی هر دو بازه اعمال می‌شود، ردیف‌ها بر کشور و مسیر مرتب و تا `KEEP` بریده می‌شوند؛ `compareRows(report)` و `compareCsv(report)` جدول مقایسه را با BOM و همان `cell`/`defuse` اسناد می‌سازند (سلول عددی منفی مثل `-2` با نقل‌قول دفاعی `'-2` نوشته می‌شود).
- `server/store.js` (۴۱۷۶ → ۴۱۷۷ سطر): `watchSummaryRead` مقدار `compareFrom: body.compareFrom, compareTo: body.compareTo` را به `watchsummary.read` می‌دهد.
- `server/index.js` (۵۷۶۴ → ۵۷۷۴ سطر): در `GET /api/watch-summary` پارامترهای `compareFrom` و `compareTo` (trim‌شده) به `store.watchSummaryRead` داده می‌شوند؛ توضیح سرصفحه بند مقایسه و ۴۰۰ آن را نام می‌برد؛ در شاخهٔ CSV اگر پاسخ `compare` دارد `compareCsv` نوشته می‌شود و نام فایل `irx-watch-summary-compare-<from>-<to>.csv` و `x-irx-rows` به تعداد ردیف‌های مقایسه است؛ مسیر بی‌مقایسه بی‌تغییر است.
- `irx-command.html` (۱۰۸۵۷ → ۱۰۹۶۸ سطر): سیزده واژهٔ دوزبانهٔ `wlSummaryCompareFrom`، `wlSummaryCompareTo`، `wlSummaryCompareCsv`، `wlSummaryCompareNewCases`، `wlSummaryCaseDiff`، `wlSummaryCompareNewQty`، `wlSummaryQtyDiff`، `wlSummaryCompareGap`، `wlSummaryChange`، `wlSummaryNewMarket`، `wlSummaryReducedMarket`، `wlSummaryCompareTotals` و `wlSummaryDelta` در هر دو فرهنگ؛ `wlSummaryUrl(format, compare)` نشانی `/api/watch-summary` را با از/تا و صافی‌ها و برای CSV با `format=csv` می‌سازد و اگر `compare` خواسته شود و فیلدهای بازهٔ دوم پر باشند `compareFrom=` و `compareTo=` را می‌افزاید؛ `wlSummarySigned` عدد اختلاف را با علامت مثبت می‌نویسد؛ شاخهٔ `ws-load` با `wlSummaryUrl("json", true)` می‌خواند؛ در فرم `#wsFilterForm` ورودی‌های `wsCompareFromIn`/`wsCompareToIn` پس از صافی مسیر و پیش از دکمه‌ها آمد و دکمهٔ `data-wscmpcsv='1'` به دکمه‌ها افزوده شد؛ `[data-wscmpcsv]` به شنوندهٔ کلیک و شاخهٔ `data-wscmpcsv` به همان بازه با `wlSummaryUrl("csv", true)` و دانلود `irx-watch-summary-compare-<from>-<to>.csv` و پیام `saved` می‌خواند؛ `wlSummaryOut()` اگر پاسخ `compare` دارد جمع‌های بازهٔ اصلی، جمع‌های بازهٔ مقایسه، خط اختلاف و جدول یازده‌ستونی (کشور، مسیر، پروندهٔ تازه، پروندهٔ بازهٔ مقایسه، اختلاف پرونده، مقدار تازه، مقدار بازهٔ مقایسه، اختلاف مقدار، شکاف کنونی، شکاف بازهٔ مقایسه، تغییر با نشان «New»/«Reduced» یا «—») را می‌دهد و حالت بی‌مقایسه همان جمع‌ها و جدول شش‌ستونی پیشین است.

### آزمون‌ها (Test)

- `tools/selftest.js` ۱۲۲۳ چاپی (۲ بررسی ناهمگام تازه): بررسی ایستای ماژول و ذخیره و مسیر و صفحه و هر دو فرهنگ؛ رفتار با سه بازار `DE/export`، `FR/import` و `IT/service`: خواندن با بازهٔ اصلی ۲۰۲۶-۰۴-۱۰ و بازهٔ مقایسه ۲۰۲۶-۰۴-۰۹ هر سه ردیف مرتب را می‌دهد؛ `DE` تازه (`isNew`، اختلاف ۲ و ۱۱)، `FR` کاسته (`isReduced`، اختلاف ۲− و ۸−)، `IT` بی‌تغییر؛ جمع‌های هر دو بازه و `delta`؛ `gap` و `compareGap` یکی و `gapChanged` نادرست؛ صافی `country=FR` فقط ردیف و جمع و اختلاف همان کشور را می‌دهد؛ خواندن بی‌بازهٔ دوم بلوک `compare` ندارد؛ CSV مقایسه سرستون و چهار سطر و سلول‌های هر ردیف (با نقل‌قول دفاعی سلول منفی `'-2` و `'-8`) و ستون‌های تغییر `yes`/`no`؛ پاسخ و CSV بی `@` و بی `REQ-`؛ بازهٔ وارونه و ناقص و روز نامعتبر ۴۰۰ با پیام نوشته.
- `tools/http-test.js` **۱۱۶۳** (۱۱۶۱ + ۲): مقایسهٔ امروز با امروز اختلاف صفر و جمع‌های برابر و `delta` صفر و `gapChanged` نادرست؛ مقایسهٔ امروز با روز پیش (بی‌پرونده) بازار `DE/export` را تازه با اختلاف ۳ و ۲۸ و جمع‌های بازهٔ مقایسه صفر و `delta` ۳ و ۲۸ می‌دهد؛ مقایسهٔ روز پیش با امروز همان بازار را کاسته با اختلاف ۳− و ۲۸− و `delta` ۳− و ۲۸−؛ صافی `country=DE&path=export` فقط یک ردیف مقایسه و `delta.rows` صفر؛ CSV مقایسه با نام `irx-watch-summary-compare-<from>-<to>.csv` و سرستون و ردیف‌های `DE/export` (`no,yes,no`) و `DE/import` (`no,no,no`) و `x-irx-rows` برابر و بی‌شناسهٔ پرونده؛ مقایسهٔ وارونه و ناقص و روز نامعتبر ۴۰۰ و خوانندهٔ ناشناس ۴۰۱.
- `tools/browser-test.js` **۷۰۶** (۷۰۴ + ۱ بررسی تازه در هر اندازه: ورودی‌های بازهٔ دوم و دکمهٔ CSV مقایسه در فرم با برچسب‌های Compare from day/Compare to day و متن comparison و بی‌خطا و بی‌سرریز؛ خواندن با بازهٔ اصلی امروز و مقایسهٔ روز پیش بازار تازه را با نشان New و جمع‌های هر دو بازه و خط اختلاف و بی `@`/`REQ-`/شناسهٔ پرونده نشان می‌دهد؛ جابه‌جایی بازه‌ها نشان Reduced و اختلاف ۱− و ۲− می‌دهد؛ دکمهٔ CSV مقایسه نشانی `format=csv&compareFrom=…&compareTo=…` را می‌فرستد و فایل `irx-watch-summary-compare-<from>-<to>.csv` را با سرستون و ردیف `no,yes,no` دانلود می‌کند؛ بازهٔ مقایسهٔ وارونه خطای «not before its start» و «comparison» را بی‌سرریز نشان می‌دهد و سپس خواندن بی‌بازهٔ دوم (بی «Comparison totals») و برداشتن بازار پنل را بی‌خطا می‌گذارد).
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۶ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

### CI

- `30358a9` (job `159825809371`، run `51702123392`) **success** (2m 59s) پس از یک رفع آزمون: اجرای نخست روی `82c3b22` در `selftest` انتظار سلول منفی بی‌نشان (`-2`/`-8`) داشت و چون `defuse` سلول آغازشده با `-` را برای صفحه‌گسترده با نقل‌قول دفاعی می‌نویسد، انتظار آزمون به `'-2` و `'-8` اصلاح شد (`30358a9`): Stage A هر چهار سوئیت با کد خروج ۰ (`selftest` ۱۲۲۳ چاپی، `http-test` ۱۱۶۳، `stage-a-gap` ۱۵، `store-test` سبز)؛ `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۶، `browser-test` ۷۰۶ (Chrome/159.0.8154.58، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` 36 فایل 8,497,827 بایت (ID `17815393980`، SHA256 `0cad05b0892c2a6779fb0ccab92c139be7a047736b38a76ec3831c0dcecec8dd`).

### جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. بند «مقایسهٔ دو بازهٔ خلاصهٔ دوره‌ای» بسته شد (نقشهٔ کار **۶۱ از ۶۳**)؛ دو بند تازهٔ پیاده‌نشده مانده: نمایش روند بازارهای زیر نظر در صفحهٔ تازهٔ روند دیده‌بان، ذخیرهٔ عکس فوری خلاصهٔ دوره‌ای.

### آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. مقایسه فقط روی خواندن `GET /api/watch-summary` و CSV آن است و پاسخ همچنان بی‌تماس و بی‌شناسهٔ پرونده است؛ شکاف هر دو بازه همان شکاف کنونی موتور است، پس `compareGap` با `gap` یکی است و `gapChanged` همیشه نادرست (در CSV `no`) می‌ماند؛ صافی کشور و مسیر بر هر دو بازه یکی است؛ سلول‌های عددی منفی CSV با نقل‌قول دفاعی `'` نوشته می‌شوند؛ صفحهٔ روند و ذخیرهٔ عکس فوری در بندهای تازه‌اند و پیاده نشده‌اند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

### کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
