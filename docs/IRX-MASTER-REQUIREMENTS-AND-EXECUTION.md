# IRX — MASTER REQUIREMENTS AND EXECUTION (corrected)

One authoritative list of every requirement the owner has issued, its state in the code, its
evidence and its next action. It merges: `IRX-MASTER-FEATURE-REGISTRY.md` (81 rows),
`IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the 71 audited requirement lines and their split),
`IRX-OWNER-ACTION-REGISTER.md` (OA-1…OA-14), `IRX-AUTONOMOUS-WORK-LOG.md` (rounds 1–19),
`IRX-HANDOVER.md`, and the capabilities that the later owner directives added on top of the registry.

## 0. Source access limitation (stated, not guessed)

The verbatim owner messages from before this context was compacted are not readable in this
session. What is recoverable comes from the files above and the session summaries; anything the
owner said that never reached those files is not here and must be named by the owner to be added.
No requirement has been dropped and none invented.

## 1. Binding owner decisions (framework)

Intermediary/broker (not seller or goods owner) · global market, Iran one of them · four trade
paths (domestic, export, import, global service) · stepwise controlled disclosure, no direct
contact by default · independent representatives, no teams/sub-agents/multi-level · approved rates:
buyer 15 % and supplier 15 % of net IRX commission actually collected, combined cap 25 % for one or
two representatives, service 10–15 % of divisible net service income, 180-day attribution from IRX
approval, payable only after collection and owner approval, no party-to-representative payments, no
retroactive rate change · free base registration, paid subscriptions off · AI/internal logic
restricted to owner roles · a user's dashboard shows only what belongs to that user · owner's
Command Center is the one centre of control · global, simple, fast, bilingual fa/en RTL/LTR,
mobile-first · zero budget · no commit/push/merge/deploy, real DDL/migration, secret change,
reset/restore, real message or real payment without explicit owner permission.

## 2. Exact arithmetic (fixes the earlier contradictions)

- **Registry rows: 81 = 61 audited rows + 20 new rows** (the earlier "19 new" was wrong; the 20th
  is the invoice register INV-01: COL-01, RWD-01, RWD-02, FIN-04, INV-01, PRT-01, PRT-02, PRT-03,
  BUY-01, ACC-07, DOC-01, DOC-02, MCH-01, ACQ-01, ACQ-02, AI-02, AI-03, LOG-03, SUP-01, PLT-08).
- **Audited requirement lines: 71 = 61 registry rows + 10 approved commercial rules.** The audit's
  own split sums to 71: 19 complete + 19 partial + 30 not implemented + 2 blocked + 1 not
  verifiable. (The earlier 68 was the sum of only three of the five buckets; corrected here.)
- **Distinct requirement lines tracked: 91 = 61 audited rows + 10 rules + 20 new.** Totals by
  status across all 91: **A complete in code 38** (19 audited + 19 new) · **B implemented untested
  1** (PLT-08 CI, written) · **C partial 19** · **D documented/not verifiable 1** · **E not started
  30** · **F blocked 2** — sum 38+1+19+1+30+2 = 91.
- Limitation: the audit published its 19/19/30/2/1 split over the 71 lines, not separately per row
  and per rule. The 10 rules are also implemented in code now (`rewards.js`, `collections.js`,
  owner approval), except the owner-configurable minimum margin (OA-7) and the service-provider
  income path; they keep the audit's split until each rule is re-tested row by row.
- **Runtime Verified: 0 of 91. Browser Verified: 0 of 91.**

## 3. Status of all 81 registry rows (one line each — none without a status)

### 3.1 The 20 new rows

| ID | State | Home | EV | Next |
|---|---|---|---|---|
| COL-01 | A | `server/collections.js`, `/api/collections` | BV/TV | runtime |
| RWD-01 | A | `server/rewards.js` | BV/TV | runtime |
| RWD-02 | A | `collections.approveReward`, `/api/collections` | BV/TV | show approval on Finance page |
| FIN-04 | A | `store.commissionTruth`, `/api/commission`, report/CSV/Finance | BV/TV | prefill invoice from truth |
| INV-01 | A | `server/invoices.js`, `/api/invoices` | BV/TV | invoice UI panel |
| PRT-01 | A | `server/parties.js`, `/api/parties` | BV/TV | supplier page |
| PRT-02 | A | `parties.link`, `accounts.partyId`, `/api/auth/me` | BV/TV | — |
| PRT-03 | A | `irx-portal.html` | BV/TV | browser measurement |
| BUY-01 | A | `store.requestOpen`, `/api/requests`, `request.js` path | BV/TV | 2-account isolation test |
| ACC-07 | A | `db.requestNote`/`requestFromRow` | BV/TV | same for four lists (P1) |
| DOC-01 | A | `server/documents.js`, `/api/documents` | BV/TV | UI; OA-9 |
| DOC-02 | A | `costs.verifyLine` | BV/TV | runtime |
| MCH-01 | A | `server/matching.js`, `/api/matching` | BV/TV | link to offer flow |
| ACQ-01 | A | `server/acquisition.js`, `/api/acquisition` | BV/TV | leads UI |
| ACQ-02 | A | `store.acqPromote` | BV/TV | — |
| AI-02 | A | `server/aiusage.js` | BV/TV | — |
| AI-03 | A | `server/assistant.js`, `store.aiBudget/aiRecord/aiUsage`, `/api/ai-usage` | BV/TV | real call needs OA-14 |
| LOG-03 | A | `server/logistics.js`, `/api/logistics` | BV/TV | UI; real tracker later |
| SUP-01 | A | `server/tickets.js`, `/api/tickets`, portal | BV/TV | staff reply UI |
| PLT-08 | B | `.github/workflows/ci.yml` | written | runs on first push (OA-1) |

### 3.2 The 61 audited rows (audited split 19 A / 19 C / 30 E / 2 F / 1 D over the 71 lines)

Code homes: EXH-01/EXH-03/EXH-06 `server/showcase.js`; ACC-01 `accounts.js`; ACC-02 `auth.js`;
ACC-03 `mfa.js`; ACC-04 `rbac.js`; ACC-05 `005-row-owner.sql`; ACC-06 `scope.js`; CRM-01 `contacts`,
`buyers` tables; TRD-01 `submitRFQ`; TRD-02 `request.js`; TRD-03 `quote.js`, `/api/quote-compare`;
TRD-04 `shared/p1.js`; TRD-05 `auction.js`; TRD-06 `store.earlier`; TRD-07 `db.write`, `outbox`
table; CST-01 `costs.js`, `costing.js`; CST-02 `/api/rates`; CST-03 `costs.finalPrice`; CST-04
`costs.commission`; LOG-01 `services.js`; LOG-02 `costing.INCLUDED_BY`; PAY-01 `paymentTerms`;
NET-01 `reps.js`; NET-02 `reps.commission`, `opsreport.js`; NET-04 `services.KINDS`; COM-01
`/api/messages`, `scope.js`; COM-02 `outbox.js`; COM-03 `telegram.js`; INT-01 `audit_event`,
`appendAudit`; INT-02 `report.js`, `opsreport.js`; SEC-01 `risk.js`; OPS-01 `audit_event`,
approvals; PLT-01 `store.environment`, `tools/*`; PLT-02 `auth.sameOrigin`, CSP; PLT-03 `db.ensure`,
`tools/migrate.js`; PLT-04 `backup.js`, `/api/restore` (**F**: OA-2, OA-3); PLT-05
`irx-command.html`; PLT-06 `shared/lang.js`; PLT-07 docs map; ANO-01 `reads()`, `refuses()`.

Not started (**E**, no code home): EXH-02, EXH-04, EXH-05, CRM-02, NET-03, BAR-01, COM-04, MTG-01,
MTG-02, MTG-03, INT-03, FIN-01, FIN-02, FIN-03, LEG-01, MED-01 (partly covered by DOC-01), MKT-01 —
17 rows; the audit's remaining E rows are its other unimplemented lines (the 30 includes the 10
rules' own gaps). Superseded (**G**): older dashboards replaced by `irx-command.html`.
Per-row A/C/E/F/D for the remaining 44 rows is in `IRX-MASTER-FEATURE-REGISTRY.md` (files column);
rows with a file are C until re-tested, rows without are E, PLT-04 is F, and the audit's split is the
only published per-line evidence.

## 4. Requirements recovered from later owner directives (not in the 61 rows)

| ID | Requirement | State | Home / next |
|---|---|---|---|
| R-01 | Buyer & supplier sign-in and own portals | A (portal) / C (supplier page) | `irx-portal.html`; build supplier page |
| R-02 | Four trade paths on every case | A | `request.js` path, actions, store |
| R-03 | Stepwise controlled disclosure, zero-exposure default | C | scope filtering exists; disclosure record not built |
| R-04 | Anti-circumvention: no default direct contact; reps never paid by parties | A (policy in rewards/ledger) | runtime proof |
| R-05 | Invoice/obligation chain tied to ledger and truth | A (INV-01) | UI panel; prefill from truth |
| R-06 | One commission/reward source for report, CSV, Finance | A (FIN-04) | invoices/reward pages next |
| R-07 | Meetings ≥10 participants + scheduler + live translator (free substitute) | E | new module + architecture stub |
| R-08 | Cargo Beacon and shipment events, simulated vs recorded apart | A (LOG-03) | UI; real tracker later |
| R-09 | Support centre / complaint handling | A (SUP-01) | staff UI |
| R-10 | Marketing, SEO, country and product pages, special offers | C | extend `tools/pages.js`, `content.js` |
| R-11 | Mobile rules: no horizontal scroll, ≤2 panels per row, less vertical scroll | C (CSS written) | browser measurement P6 |
| R-12 | Bilingual fa/en, RTL/LTR everywhere | C | command center + portal covered; other pages partial |
| R-13 | AI governance: ledger, ceiling, no third-party access | A (AI-02/03) | real call needs OA-14 |
| R-14 | Acquisition → request → matching → deal integrated | A (lead→request, matching) | offer flow link |
| R-15 | Ownership isolation for tasks, messages, contacts, deals | C (requests only) | P1 payload/migration |
| R-16 | Backup/restore proven on a dev database | F | OA-2, OA-3 |
| R-17 | CI on push/PR | B (PLT-08) | OA-1 |
| R-18 | Zero-cost policy | A (no paid call; fail-closed) | keep |
| R-19 | Live handover for session continuity | A | `IRX-HANDOVER.md` |
| R-20 | Error handling, logging, recovery, rate limits | C | existing guards; structured logging pending |
| R-21 | Legal, sanctions, retention, KYC | E / owner | OA-11, OA-12 |
| R-22 | Audit of every sensitive act | A (audit lines on new modules) | runtime |
| R-23 | AI Discovery: global identification of buyers, producers, suppliers and all transport services (air, sea, rail, logistics, specialised trade services) — OD-16; zero-cost, no paid source without owner approval | E (not started; no data source, no model call) | OA-14 key + budget; a permitted source; `--` until then |
| R-24 | No duplicate registration and no representative commission for a record previously registered by AI or by the manager (OD-17), enforced in the API and kept in the DB records | A (`acquisition.discover`, `parties.create` duplicates 409; `rewards.reward` refuses `registeredBy: ai/manager` and a repeated attribution; `collections.approveReward` keeps `registeredBy` in the record) | runtime proof of the owner side (test account side proved on the preview) |
| R-25 | Open discovery taxonomy: three groups (trade actors, transport and logistics, specialised trade services) and their categories; the manager adds new categories without a redesign (`acquisition.category`, stored in `meta`; built-ins are extended, never overwritten) | A (`server/registry.js` CATEGORIES, `acquisition.categoriesMerged/category`, selftest, http-test) | runtime |
| R-26 | Central registry check for every candidate: definite duplicate refused, probable duplicate to the manager's review (no record, attribution or commission until decided), new and unverified registered; criteria: names and aliases, domain, registry ids, public contact, country and area, products and services, known relationships; a claim of `meta` stops two simultaneous records (OD-18) | A (`registry.classify`, `acquisition.check/submitReview/reviewDecide`, `parties.check/create`, `db.claimMeta`; selftest incl. two simultaneous creates; http-test 202/409) | runtime (test account side on the preview) |
| R-27 | Manager panel and AI control: the discovery register, source and evidence, confirm/reject duplicates and suspicious items, flag incomplete or old information, validation and confidence, categories and search scopes, the representatives' activities; the owner/manager alone decides (OD-18) | A (`acquisition.validate`, `acquisition.activityReview`, `acquisition.category`, `acquisition.scope`; `irx-command.html` `VIEWS.discovery`) | browser (panel behind the owner's sign-in) |
| R-28 | Representative's activity about a company in the registry is recorded and reviewed, never an attribution and never a commission; a company AI or the manager registered earns no representative commission (OD-18) | A (`acquisition.activity`, `rewards.reward` company check via `registry`, `collections.approveReward`); a created company by AI refused a commission over HTTP (400) | runtime (test account side) |
| R-29 | Real collection from public sources for the global discovery engine (every country, buyers, producers, suppliers, transport and specialised services) | E — not started: no data source, no network fetch, no paid API, zero-cost policy; needs the owner's approved source (OD-16) | OA-14 / OD-16 source approval |
| R-30 | Source register of the discovery engine (OD-19): the free and permitted public sources by country and activity group, proposed until the owner approves; no collection, no record and no cost without the owner; each source keeps its access and why, each fetch is reported with its day and error, old records are listed for a new check | A (`registry.SOURCES` 30 built-ins, `acquisition.sourcesList/sourceSave/sourceState/sourceApprove/sourceReport/stale`, `irx-command.html` Discovery panel; selftest, http-test) | runtime (test account side on the preview); real collection from the sources stays E (R-29) |
| R-31 | Controlled discovery path from an approved source to a registered record: owner approval, page URL on the source's domain, evidence recorded, `sourceId` and the page kept in the source history; a representative or the manager cannot approve a source; a representative's recheck adds a page without overwriting the first source; OD-18 rules still hold (duplicate check, no commission for AI/manager records, activity is no attribution) | A (`acquisition.discover` `sourceId`, `sourceApprove`, `sourceState`, `recheck`; selftest, http-test) | browser (source approval and the discovery forms behind the owner's sign-in) |
| R-32 | Origin separation (OD-20): a manual record needs its origin, its evidence and the registrant, is registered by `manual` (no AI discovery, no representative's commission, `registry.mayAttribute` and `rewards.reward` refuse it), and only a record from a source approved now counts as an automatic discovery (`acquisition.statsOf/statistics`, `stats` in the list); no API path turns one origin into the other by removing or forging `sourceId` | A (`registry.ORIGINS`, `acquisition.discover`, `statsOf`, `rewards.js`; selftest, http-test) | runtime (test account side, preview) |
| R-33 | Real recheck (OD-20): `server/sourcefetch.js` controlled fetch (https, source domain or subdomain, timeout 8 s, cap 200 KB, 3 redirects re-checked, content types, 2 s minimum interval per source kept in its state), content inspection (`matched`, `hash`, `changed`), failures recorded (`gone`, `blocked`, `timeout`, `network`, `invalid`), `lastCheckedAt` moved only by a real inspected fetch, validation and status unchanged, first source/page/evidence kept | A (`sourcefetch.js`, `acquisition.recheck`; selftest with a stand-in transport, http-test refusal/network path) | fetch against a live source: needs an owner-approved `free_open` source (owner session) |
| R-34 | Prepared free-source discovery (OD-20): `docs/IRX-DISCOVERY-SOURCES.md` (GLEIF, Wikidata, Overpass: use, limits, licence, quality, categories, countries, fields, limitations); fixed query templates (`sourcefetch.probeUrl`) and the limited `probe` (owner/manager, approved `free_open` source, no write, five candidates at most); keyed, terms and paid sources stay proposed | A (`docs/IRX-DISCOVERY-SOURCES.md`, `sourcefetch.js`, `acquisition.probe`; selftest with a stand-in transport) | owner approval of a source + owner/manager session (prepared in handover §6) |
| R-35 | Security of the source fetch (OD-21, round 33): the address guard (no private/loopback/link-local/metadata address, no internal or bare host name), DNS checked at every hop with a mixed answer refused (no rebinding) and the socket pinned to the checked address (`pinnedTransport`), every redirect target checked in full (scheme, port, sign-in, domain, host, address), size/time/request/day limits (2 s per source, 12 per day per source, `daily_cap`), an allow-list of content types, and errors that repeat no message, token or path (`safeError`) | A (`sourcefetch.js`; selftest: address and host lists, mixed answer, private redirect, redirected-off-domain, port and sign-in redirect, day's ceiling, leaking message, pinned transport) | runtime: the test account's `probe`/`recheck` answer 403 (`party:write`); a live fetch waits for the owner's approved source |
| R-36 | Source health and the free alternative (OD-21): access, rate and recent errors of the sources in the view (`fetchCount`, `dailyCap`, `dailyLeft`, `lastError`, `errorCount`, `lastOkAt`; shown in the Discovery panel); Nominatim added to the register (`free_open`, ODbL, three groups, 1 req/s policy held by our 2 s and 12/day) as the permitted free alternative when Overpass is at capacity; quality assessed against companies (a Nominatim name is a place; `office:*` and `shop:*` are the company kinds) | A (`registry.SOURCES` `nominatim`, `sourcefetch.probeUrl/extractNominatim`, `acquisition.viewSource`; selftest with returned JSON; docs §4.1, §12) | the owner approves `nominatim`; runtime reads 31 sources with `dailyCap` 12 |
| R-37 | Prepared first real discovery test (OD-21): the rehearsal `probe` → candidate fields (name, country, category/kind, page, source, `confidenceOf`, `duplicate`) → manager's `discover` (sourceId, sourceUrl, evidence) → the central registry's duplicate check before anything is written → probable review → manager's decision → lead unverified; no automatic registration; not a permission for bulk or continuous AI | A (`acquisition.probe` fields, `sourcefetch.confidenceOf`, selftest `first-discovery-rehearsal`, `candidate-fields`; docs §10–§11) | the owner's session on the preview: approve a source, run the prepared test, decide a candidate |
| R-38 | Owner actions list (OD-21): the precise short list of the actions that need the owner's sign-in — each with its page, path, prerequisite and expected result — in handover §6 item 7 | A (handover §6) | the owner's own sign-in; none run here |

## 5. Execution plan (order kept)

P1 ownership persistence for tasks/messages/contacts/deals (migration file prepared, not run;
payload round-trip; negative isolation tests). P2 finance completion (invoice UI, prefill from
truth, approval shown, service reward path). P3 supplier page. P4 meetings + free translation path.
P5 marketing/SEO/country pages. P6 browser/mobile measurement. P7 runtime and two-account proof.

## 6. Owner gates (only these stop work)

OA-1 commit · OA-2 dev database · OA-3 `BACKUP_SIGNING_KEY` · OA-4 migration 005 or payload column ·
OA-5 second real account · OA-6 `OWNER_MFA_SECRET` · OA-7 minimum margin · OA-8 channel · OA-9
document storage · OA-11/OA-12 legal & sanctions · OA-13 confirm the ten rules · OA-14 model key +
`IRX_AI_BUDGET_USD`.

## 7. Direct answer

Of the 91 tracked requirement lines: **38 complete in code with Build + Test evidence** (19 audited
+ 19 new), **1 implemented untested** (CI), **19 partial**, **1 documented only**, **30 not
started**, **2 blocked** on owner gates; **0 Runtime Verified, 0 Browser Verified**. The project is
**BUILD VERIFIED — not Pilot Ready, not Commercially Ready**.

## 8. Round 34 evidence (OD-18 through OD-21; historical rows above are not rewritten)

Round 34 resumed from the paused state and did not restart accepted phases or rewrite
OD-18 through OD-21. The earlier rows above keep the status they had; this section is
the later evidence, with separate labels.

- **Code Inspected:** the five round-34 files were read and reviewed:
  `server/sourcefetch.js`, `server/acquisition.js`, `server/parties.js`,
  `irx-command.html`, `tools/selftest.js`. Fixes in the same round:
  `server/sourcefetch.js` now reads a streamed body only up to the cap and destroys
  it, checks `content-length`, bounds DNS resolution, checks IPv4-translated IPv6
  forms and sanitizes only http/https result URLs; `server/acquisition.js` checks a
  source page URL as written before sanitizing it, fixes the undefined
  `sourcePage` in `activity`, and reserves a fetch atomically (a `meta` hold, day
  count and start time written before the request; released in `finally`; no
  migration); `irx-command.html` adds the approved-review id field, sends it to
  `discover`, and refreshes a probable duplicate (`202`); `tools/http-test.js` adds
  the sign-in URL refusal check; `tools/selftest.js` adds the round-34 synthetic
  checks.
- **Build Verified:** `publish_preview` built the Dockerfile and published the
  private preview `https://bazaar-export-8a2u--preview.freemilk.app`; the Dockerfile
  test steps (including `node tools/selftest.js` and `node tools/http-test.js`)
  completed without error.
- **Test Verified:** synthetic selftests and HTTP checks passed in that Docker build:
  mixed public/private DNS and IPv4-in-IPv6 forms, DNS timeout, streamed cap and
  stream destruction, body timeout, malformed answer, candidate identity/duplicate
  flags, source page sign-in refusal, `activity` over HTTP, and the `meta`-backed
  quota/interval hold across simulated restart and a second instance (12 fetches
  allowed, 13th `daily_cap`, no request, no lost count, restart persistence in the
  synthetic store, `in_flight` for the second instance).
- **Runtime Verified:** preview `GET /api/health` returned 200 (`storage:"postgres"`,
  `version:31`, `owner:true`, `pool:true`); signed-out
  `GET /api/acquisition?sources=1` returned 401 `sign in first`. No source was
  approved, no real fetch was made and no record was written.
- **Browser Verified:** `/irx-command.html` at 430×932 loaded the owner sign-in gate
  (`IRX — sign in`); the Discovery panel at 430/1280 px behind the owner session is
  not browser-verified.
- **Persistence Verified:** only the synthetic `meta` pool restart/second-instance
  assertions ran; no real Postgres restart proof was run.

**Still open and not claimed:** owner approval of exactly one free source (recommended
first trial: GLEIF), one bounded probe (at most five candidates), candidate review and
manager decision, the real candidate form in the owner session, owner-session browser
checks at 430/1280 px, two-account isolation and ID-access checks, finance/reward test
paths, real restart persistence, DNS-rebinding resistance in the actual production
runtime, end-to-end fail-closed proof on a real database read failure, and any real
source collection or company registration. No source activation, real fetch, external
communication, migration, deployment, secret change, paid call, commit, push or merge
was made. Zero-cost and P5-closed rules remain.



## 9. Round 34 continuation — review, synthetic tests and build evidence

This continuation resumed from the Round 34 pause point and kept the earlier
rows and sections unchanged. OD-18 through OD-21, P5, the central registry and
the OD-19 source register were preserved. No source activation, GLEIF trial,
real fetch, company registration, external contact, deployment, migration,
secret change, paid call, deletion or Git operation was performed.

- **Code Inspected.** Reviewed the five pause-point files
  (`server/sourcefetch.js`, `server/acquisition.js`, `server/parties.js`,
  `irx-command.html`, `tools/selftest.js`). `irx-command.html` was left
  unchanged. Fixed `server/acquisition.js`: editing an approved custom source's
  domain or access returns it to `proposed` and clears its approval while
  keeping its quota count; one approved review is claimed once
  (`irx:leadreviewuse:<id>`) so concurrent requests with different countries
  cannot register twice; claim-store failures fail closed. Fixed
  `server/parties.js` with the same one-use review claim and release on a
  failed write. Hardened `server/sourcefetch.js`: bounded ASCII media type,
  guarded `body`/`status` getters, and an injectable request for the synthetic
  pinned-transport proof. Fixed the synthetic public resolver in
  `tools/selftest.js` so round-34 checks never fall back to real DNS, and added
  new assertions there and in `tools/http-test.js` (`sales` refused `probe`).
- **Build Verified.** `publish_preview` rebuilt the Dockerfile and published
  the private preview `https://bazaar-export-8a2u--preview.freemilk.app`; all
  Dockerfile RUN check steps completed.
- **Test Verified.** The Docker build's `node tools/selftest.js` and
  `node tools/http-test.js` passed with the new synthetic checks: source-edit
  approval loss, concurrent `in_flight` reservation, one-use approved review
  for lead and party races, pinned-address lookup with the original TLS host
  name, fail-closed errors without internal text, and the HTTP refusal for a
  scoped account.
- **Runtime Verified.** Not run in this continuation. Earlier Round 34 preview
  health/signed-out reads are historical only.
- **Browser Verified.** Not run in this continuation. The Discovery panel behind
  the owner session remains **Browser Not Verified**.
- **Persistence Verified.** Synthetic `meta` pool and in-memory assertions
  passed; real Postgres restart persistence remains **Not Verified**.

**Still open and not claimed:** owner approval of one free source (first trial:
GLEIF), one bounded probe of at most five candidates, manager candidate review
and decision in the owner session, owner-session browser checks at 430/1280 px,
two-account isolation and ID-access checks, finance/reward test-data paths, real
restart persistence, production DNS-rebinding resistance, end-to-end fail-closed
proof on a real database read failure, and any real source collection or company
registration. P5 stays closed; zero-cost policy stays in force.



## 10. Round 34 continuation 2 — lifecycle locks, safe runtime reads and limits

- **Code Inspected:** `server/sourcefetch.js`, `server/acquisition.js`,
  `server/parties.js`, `tools/selftest.js`, `tools/http-test.js` and the
  Discovery panel source in `irx-command.html`. Added timed one-at-a-time review
  locks for opening/deciding/using a review, rejected-review non-resurrection,
  in-flight handling in callers, response-body timeout coverage in the pinned
  transport, fail-closed malformed IPv6 handling, and synthetic tests for those
  paths and database read failures.
- **Build Verified:** `publish_preview` rebuilt the Dockerfile and published the
  private preview `https://bazaar-export-8a2u--preview.freemilk.app`; all Docker
  RUN checks completed.
- **Test Verified:** synthetic `tools/selftest.js` and `tools/http-test.js` checks
  passed in the Docker build, including the new review race and database-failure
  assertions.
- **Runtime Verified (safe reads only):** preview `/api/health` returned 200 with
  `storage:"postgres"`, `version:31`, `auth:true`, `pool:true`, `owner:true`,
  `ownerIndexes 5/5`; signed-out `GET /api/acquisition?sources=1` returned 401;
  signed-out POSTs to acquisition, parties and reset returned 401 with no write.
- **Browser Verified:** only the signed-out owner sign-in gate on
  `/irx-command.html` at 430×932 and 1280×800 (one password field, sign-in
  button, scrollWidth 430/1280, no horizontal overflow). The Discovery panel
  behind the owner session is **Browser Not Verified**.
- **Persistence Verified:** not run on real Postgres; synthetic `meta` checks
  only. Real restart persistence needs an authenticated owner/test session.
- **Security Verified:** limited to Code Inspected and synthetic tests; real
  production DNS-rebinding, database-failure and network-failure runtime proofs
  remain **Not Verified** and a bounded real fetch remains unauthorized.

**Still open / Owner Required:** owner session for the Discovery panel browser
check and real persistence; approval of exactly one free source (recommended
GLEIF); one bounded probe of at most five candidates; manager candidate review
and registration; two-account/ID-access and finance/reward checks. P5 stays
closed; zero-cost policy remains.



## 11. Round 35 — Discovery panel workflow and GLEIF readiness

- **Code Inspected:** `irx-command.html` Discovery panel gained summary chips,
  quota-left display, candidate prefill of the lead form, quick review/lead/source
  form fill and a posting lock preventing duplicate taps; `server/sourcefetch.js`
  reads both object and array GLEIF completion relationships and keeps at most
  five candidates; synthetic selftest added.
- **Build Verified / Test Verified:** `publish_preview` rebuilt the Dockerfile
  and the Dockerfile RUN checks passed (synthetic tests only).
- **Runtime / Browser / Persistence:** no new real fetch, source approval,
  company registration or real Postgres restart. Discovery panel behind the owner
  session is **Browser Not Verified**.
- **Next owner step:** sign in, check the panel at 430/1280, approve one free
  source (recommended GLEIF), then run one bounded probe of at most five
  candidates. P5 stays closed; zero-cost policy remains.
