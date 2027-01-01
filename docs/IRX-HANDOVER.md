# IRX — HANDOVER (session state)

Read this first in the next session, then `docs/IRX-OWNER-DECISIONS.md` (ledger of owner decisions,
OD-01…OD-12) and `docs/IRX-COMPLETE-HISTORICAL-OWNER-REQUIREMENTS.md` (98 historical lines, the
historical reference). It records the exact state, the last green build, the
decisions taken, and the next executable step. It is not a status report; the authoritative audit is
`docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` and the capability list is
`docs/IRX-MASTER-FEATURE-REGISTRY.md`.

## 1. Repository state (as left)

- Repository `.`, branch `main`, HEAD `5ad591a`; many modified tracked files, ~110 untracked
  (check `git_status` first). `../irx` clean at `e57fe8a`.
- Nothing committed or pushed. No migration run. No owner password asked for. The test
  account `USR-MXPBEGMT-38F2` was signed in on the preview for the OD-19/OD-20 runtime
  test (rounds 31–32) and signed out again — the browser holds no session. Zero-cost
  policy in force.
- Last green build: `publish_preview` after the round-33 code change
  (`server/sourcefetch.js`: the address guard (private, loopback, link-local and
  metadata addresses, internal names), the DNS check with a mixed answer refused and the
  socket pinned to the checked address (`pinnedTransport`), every redirect target
  checked in full, the day's ceiling (`maxPerDay` 12, `daily_cap`), errors without any
  detail from a lower layer (`safeError`), the Nominatim prepared query (the free
  alternative for Overpass) and the GLEIF LEI records query; `registry.js` `nominatim`
  (31 built-ins); `acquisition.probe` shows each candidate with country, category,
  confidence and the duplicate check before anything is written, and `viewSource` carries
  `fetchCount`, `fetchDay`, `dailyCap`, `dailyLeft`; `irx-command.html` has the
  "Prepared test of a free source" panel and the candidates table; docs updated). The
  OD-18 engine and OD-19/OD-20 stay. The Docker build runs twelve `RUN` steps,
  including `node tools/pages.js`, `node tools/site-test.js`, `node tools/selftest.js` and
  `node tools/http-test.js`; a green publish means those passed.
- **P1 CLOSED (round 23, Runtime + Database Verified on the preview build against the real
  `DATABASE_URL_DEV`, fingerprint `8f145d2f58`):** the report is `docs/P1-FINAL-REPORT.md`,
  read by the owner at `/api/p1-final` (Reports view → "P1 final report").
  - Second real account `USR-MXPBEGMT-38F2` (`p1.test@irx.trade`, role `sales`, no second
    factor), made by the owner's invite + accept. The owner then allowed the account's sign-in
    in the chat browser (OD-13); after the test the account was signed out and the browser
    holds no session — **the owner signs in again**.
  - `/api/health` `storage:"postgres"`, `pool:true`, `trade/road/cost/owner:true`,
    `ownerIndexes 5/5`. The account's `/api/state` and `/api/report` showed only its own rows:
    the owner's contact `C-000002`, request `REQ-ACCT-1`, offer `OFF-000002`, deal
    `DEAL-000009`, task `TASK-000007`, two `MSG-…` and the seven legacy ownerless deals, five
    tasks and seven messages were all absent; `withheld` named 11 lists.
  - 22 POSTs to `/api/action` on the owner's or legacy rows were refused 403 (`records:own`):
    `contact-delete`, `contact-back`, `task-done`, `deal-advance`, `deal-lost`,
    `message-delete`, `message-back`, `offer-revise`, `deal-create`/`offer-create` on the
    owner's case, whole-list `records`, `unit-toggle`, `alert-resolve`, `contact-channel`,
    `auction-create`, `auction-bid`.
  - Allowed on its own rows (200, each stamped `USR-MXPBEGMT-38F2`): `contact-create`
    (`C-000003`), `task-create` (`TASK-000008`), `/api/message`, requests
    `REQ-ACCT-2/3/4` (`buyerId:""`, `buyer:"P1 Test Account"`), buyer-side offers
    `OFF-000003/4/5`, deals `DEAL-000010/11`, `task-done`, `deal-advance` (`offer_submitted`),
    `deal-lost`, `contact-delete` / `message-delete` (basket `TR-…`), `contact-back` and
    `message-back` of its own basket items.
  - **Restart Verified:** after four `publish_preview` restarts (`started` 23:32:29 → 23:52:57
    → 23:56:00 → 00:03:47 → …) the account stayed signed in and read back `REQ-ACCT-2/3/4`,
    `OFF-000005`, `DEAL-000010/11`, `TASK-000008`, `C-000003`, `MSG-1797378076832` with its
    account id.
  - **Three real-database defects found and fixed:** (1) `requestOpen` wrote the account id
    into `requests.buyer_id` (which points at `buyers(id)`), so Postgres refused every case
    an account opened; it now keeps the account in `ownerId` and a buyer row id only when a
    real buyer is named. (2) offers have no `owner_id` column and a buyer-side offer's owner
    was never kept, so after a restart the account saw none of its offers; `writeOwner` now
    keeps it in `irx:own:offers:<id>` and the mapper reads it. (3) the basket was withheld
    from a scoped role; it is now filtered by the `ownerId` of the trashed copy, so an
    account reads and restores only what it deleted.
  - Left as is: `OFF-000003` and `OFF-000004` (made before fix 2) lost their owner on restart
    and are read by `records:all` only (fail-closed); the owner can withdraw them.
- Browser Verified: P1 isolation, delete and restore on the preview (above); P6 mobile
  measurement of the public pages in round 28 (home, catalogue, markets, countries and their
  Persian pages, a product page) — the home's "Contact us" pill fixed. Owner UI flows
  (portal, owner pages) not driven.

## 2. What exists (new modules, all Build + Test Verified in the build)

| Module | Purpose | Route |
|---|---|---|
| `server/collections.js` | collection ledger per deal, `due` term, events, approvals record | `/api/collections` |
| `server/rewards.js` | By Agreement (OD-29-03): owner-agreed amount/rate per collaboration, no fixed 15/25 or 10–15 rates; 180-day protection, collection and owner approval states | via store |
| `server/parties.js` | buyer/supplier companies, product verification apart, link, find | `/api/parties` |
| `server/documents.js` | private document slice in `meta`, allow-list, 256 KB cap, versions, verify | `/api/documents` |
| `server/matching.js` | ranking with reasons (product, verified, country, capacity vs qty, incoterm, payment, docs, price) | `GET /api/matching` |
| `server/acquisition.js` | lead register: discovered → reviewed → promoted/rejected, source required | `/api/acquisition` |
| `server/aiusage.js` | AI usage ledger + fail-closed ceiling | `/api/ai-usage` |
| `server/logistics.js` | shipment register, chain, simulated/recorded labelled | `/api/logistics` |
| `server/tickets.js` | support tickets, own-scoped for non-`records:all` | `/api/tickets` |
| `irx-portal.html` | buyer/supplier portal: sign-in, own requests, open request, offers, tickets | page |
| `tools/pages.js` | product, market and country pages in English and Persian, catalogues, sitemap, robots | `products/`, `markets/`, `countries/`, `fa/` |
| `server/store.js` | `requestOpen`, `commissionTruth`, `acquisition` promote with `requestId`, AI guard/record | — |

`/api/report` attaches `commissionTruth` per deal (`source`: cost-file / deal-record / none, both
values, `differs`). The Finance page reads the truth block; the invoices panel is built (P2,
round 25), and its browser measurement is still owed once the owner signs in again. The
invoice register is `server/invoices.js`, `/api/invoices`.

## 3. Next executable steps (in order, each small enough to read fully first)

1. **DONE (round 17).** Report totals and CSV on Commission Truth: `report.summary(doc, meta, truths)`
   now returns a flat `commissionTruth` block (`deals`, `fromCostFile`, `fromDealRecord`, `none`,
   `conflicts`, `costFileTotal`, `dealRecordTotal`, `source` cost-file/deal-record/none/mixed); the
   JSON route attaches `commissionTruthRows`; the CSV carries the block as rows; the raw
   `deals.commission` sum stays for comparison. Tests: selftest (3 deals, one conflict → source
   `mixed`, totals 60 vs 175, CSV rows) and http-test (report 200 with `commissionTruth`).
2. **DONE (round 18).** The Finance page (`irx-command.html`, `VIEWS.finance`) now carries a
   *Commission truth* panel that reads `/api/report` when signed in and shows the truth block the
   report returns (`deals`, `fromCostFile`, `fromDealRecord`, `none`, `costFileTotal`,
   `dealRecordTotal`, `source`, `conflicts`); a role without the right sees "not available". The
   sample-data table above it is unchanged. Browser measurement of this page is still owed.
3. **DONE (round 19).** Invoice/obligation register: `server/invoices.js` (`meta` `irx:invoice:<id>`; draft → issued → partially_paid/paid, void), routes `GET/POST /api/invoices` (`cost:read` / `cost:write`), store wrappers, selftest and http-test.
4. **DONE (round 20).** Durable ownership for deals, tasks, messages and contacts, **without a
   migration**: `db.writeOwner` upserts the owner into the existing `meta` table (`irx:own:<table>:<id>`
   → `{table, id, ownerId}`) inside the same transaction as the row and deletes the key when a row has
   no owner; `db.readOwnerIndex(pool)` is read once in `read()`; the four mappers use
   `row.owner_id || owners["<list>:" + id] || ""` (the column stays authoritative; a legacy row with
   neither stays unowned). Tests: db round-trip in `selftest` (16 P1 assertions + write/read of the
   index) and `ownerListsTest` in `tools/http-test.js` — two independent `sales` accounts: A creates a
   message/contact/task (scoped creates are stamped with the maker by `scope.stampChange`; a
   `deal-create` needs a readable case), B reads none of A's rows, the owner reads all, and the owner
   makes one deal stamped to A and one unowned (the unowned deal is invisible to A).
   **Closed in round 23:** ownership after a real restart and the second-account isolation
   were proven on the real preview database (§1); P1 is closed.
5. **DONE (P2, round 25).** Finance page: the **invoices panel** (list from `GET /api/invoices`, a draft form
   prefilled from the Commission truth row, issue / void); the owner's **approval shown** beside each share
   (approval date and approver, RWD-02); the **representative commission payout** register per OD-14
   (`server/payments.js`, `/api/rep-payments`, Finance payouts panel, the representative's own view in
   `irx-reps.html`); and the **reward path per OD-15/OD-29-03**: `rewards.reward` no
   longer computes a share from a fixed rate — the Owner-agreed amount (`agreedMinor`)
   or basis-point rate (`agreedBp`) is recorded for each collaboration before work
   begins, and the real payment follows OD-14. Build Verified (`selftest`, `http-test`); browser measurement of the finance
   panel and the representative view is owed once the owner signs in again.
6. **DONE (P3, round 26).** The supplier page (`irx-supplier.html`): sign-in, its own offers from the scoped
   `/api/state` (price, qty, status, specs/quality/packing/incoterm/validity), its own shipments from
   `/api/logistics` (the module scopes a supplier account by its `supplierId` through the deal's supplier;
   an unlinked supplier account is refused), documents only where the role has `doc:read` (a supplier has
   none — withheld), and `logistics.event` lets a supplier record an event of its own shipment only (no
   create, no other supplier's shipment; `service:write` for the company's roles). Supplier role keeps its
   4 rights. Build Verified; the real-database restart check of the supplier rows is in the deferred list
   with the browser checks (owner sign-in).
7. **DONE (P4, round 27).** Meetings: `server/meetings.js` (`meta` `irx:meet:<id>`; up to 50
   participants with 10 supported; read by a company role with `records:all` or `records:write`,
   and by another account only where a participant row names it; invitations and answers,
   joining and leaving, reminders, agenda and minutes, cancellation with its reason, proposed
   slots by each participant's local hour, and the free fa↔en glossary translation
   substitute). Routes `/api/meetings` and the page `irx-meetings.html`. Build Verified
   (`selftest`, `http-test`); browser, multi-user and real-database restart checks are in the
   deferred list below.
8. **DONE (P5, round 28).** Marketing and SEO: `tools/pages.js` writes one page for every
   market (a category of `content.js`) and one for every country the site speaks for, in English
   (left to right) and Persian (right to left, under `fa/`), beside every product page, the two
   catalogues and the two indexes. Each page has its own title and description, a self
   canonical, three hreflang links and a switch link to its other language, Open Graph tags
   with `og:locale`, one `h1` and its JSON-LD; the sitemap lists every page in both languages
   once, with its hreflang pair, and robots excludes the portal, the meeting room and the
   supplier page. `tools/site-test.js` checks every page: title and description unique, the
   language and direction, the canonical and Open Graph tags, the hreflang pair and the switch
   link, the links to every product of a market and of no other, the four trade paths and the
   six services, the country's products and origins, no price and no private record, every
   link and every sitemap URL existing, and the Persian page never the same page as the
   English one. Build Verified and the site tests ran in the build against the written pages.
9. **DONE (P6, round 29) — mobile and desktop measurement; home page fixed.** The home
   page (round 28 defects fixed): `<html lang="en" dir="ltr">`, `og:locale` en_US, the
   catalogue paragraph and the footer now say "Price on request" (no "indicative" anywhere,
   no numeric price, app.js still renders none), and the footer carries the visible link
   `فارسی — کاتالوگ` → `/fa/products/` (opened: `lang="fa" dir="rtl"`, title
   `کاتالوگ — IRX`). Measured at phone 430 px (and 394 px) and desktop 1280 px:
   `scrollWidth = innerWidth`; at 1280 the header fits one row (brand 72–289, nav 597–1208,
   all six links inside; nav internal scroll 610 = 610); one unidentified console line
   "Script error." appeared on the home desktop load in one run (no stack; phone runs of the
   same page were clean; not traced). The generated pages keep their round-28 pass.
   The five owner pages, without a session (phone 430 px and desktop 1280 px, no overflow,
   no business record shown, no console error):
   - `/irx-command.html` (Command Center / Finance view): server sign-in page (401),
     `lang="fa" dir="rtl"`, title `IRX — sign in`, owner password only, card 394×249 centred
     on desktop; the panels are behind the gate.
   - `/irx-supplier.html`: its own sign-in form (email + password + code, account
     sign-in), `lang="en" dir="ltr"` (the فارسی button flips to `fa/rtl`), no links; the
     "Sign out" button was visible while signed out — `.btn` overrode `[hidden]`; fixed
     with `.btn[hidden] { display:none; }` (asserted for this page in `selftest`, the
     same rule; re-measured hidden on the meetings and portal pages, not re-measured
     here after the fix).
   - `/irx-meetings.html`: its script died at parse time (one parenthesis too many at the
     card's return, `: ""));`) and a signed-out visitor saw a blank page with "Sign out";
     fixed (`: "");`) and the page renders its sign-in card; the Sign out button is now
     hidden (0×0); re-measured 430 = 430 and 1280 = 1280, no console error, فارسی RTL
     correct.
   - `/irx-portal.html`: its own sign-in form (email + password + code), Sign out hidden
     (0×0), no links, no record; 430 = 430 and 1280 = 1280; no console error.
   - `/irx.html` (dashboard): server sign-in page (401), `lang="fa" dir="rtl"`, only the
     owner password field and the button; 430 = 430, 1280 = 1280; no console error.
   Still owed (needs the owner's sign-in): every panel behind a sign-in (Finance invoices and
   payouts, Supplier offers/shipments/documents, Meetings list, portal requests/offers/tickets,
   Command Center sections) and their access checks — the exact steps are in §6.
   **Re-measured in round 32:** `/irx-supplier.html` after the `.btn[hidden]` fix (sign-in
   card, Sign out 0×0, 430 = 430 and 1280 = 1280, فارسی RTL and English LTR both correct),
   `/irx-meetings.html` and `/irx-portal.html` (own sign-in form, 1 form + 3 inputs after the
   script runs, 430 = 430 as measured in round 29 again at 1280 = 1280), `/irx-command.html`
   and `/irx.html` (401 owner sign-in page, `lang="fa" dir="rtl"`, 1 password field, no
   record). A first measurement of the meetings and portal pages read 0 forms because the
   script had not run yet in static mode: the pages are fine, the reading was early.
10. **P7 — runtime test of the newer modules with the test account (round 29, real DB
    `postgres`, `dev:"8f145d2f58"`).** Run on the preview as `p1.test@irx.trade` (role
    `sales`, `USR-MXPBEGMT-38F2`, signed out afterwards; no owner password used):
    - Reads: `/api/state` 200 with only its own rows (requests 3, offers 1, deals 2 — its
      own `DEAL-000010/11`, one naming "Nordhandel" in its own row; "Gulf Foods" absent;
      contacts 1, tasks 1); `/api/meetings` 200 (empty before the write);
      `/api/logistics` 200 `scoped:false` shipments 0; `/api/requests` 200 (3);
      `/api/parties` 200; `/api/system` 403 (`system:read`) and `/api/audit` 403
      (`audit:read`).
    - Writes and status changes: meeting `MTG-MXQ6ND27-7DA5` created (title "P7 runtime
      check meeting", `scheduled`, it is a participant); buyer party `BUY-MXQ6NE4U-6A4E`
      created (registered) and a repeat → **409 duplicate**; supplier lead
      `LEAD-MXQ6NF4O-E4F2` discovered, reviewed and a repeat → **409 duplicate**;
      contact `C-000004` created, moved to trash `TR-1797428734560` (its ownerId is the
      account); `contact-back` with the contact id was refused 403 (the basket id is the
      one the route takes — fail-closed, not a defect); `deal-advance` on the owner's
      `DEAL-000009` → 403 (`records:own`: the direct id neither reads nor moves another
      account's row).
    - Restore: after a `publish_preview` restart, the account signed in again and read
      back the same rows — meeting, party, reviewed lead and the trashed contact; then
      `contact-back` with `TR-1797428734560` restored `C-000004` into contacts (2) and
      emptied the trash (0) — **Persistence after Restart Verified** (same
      `DATABASE_URL_DEV`).
    - `/api/rep-payments` GET by this account: the module refused (`records:own`) but the
      route answered HTTP 200 with the refusal in the body — fixed to send the module's
      status; re-measured **403**.
    - The two-account owner side is **not** run: it needs the owner's sign-in (steps in
      §6). The round-23 record stays history (row 53); this is new evidence only for the
      test-account side and the restart.
11. **Named follow-ups (not claimed complete):** all panels behind the owner sign-in (P6, P2,
    P3, P4); the owner side of the two-account P7 proof (Finance, Supplier, Meetings,
    portal, Command Center); a real AI Discovery (OD-16, not started: needs the owner's
    data source and key, zero-cost policy holds); the home page's "Script error." line; the
    supplier page's language default (it starts in English whatever `irx.lang` says);
    special offers beyond the country, market and product pages.
12. **OD-18 — the intelligent global discovery engine and the central registry (round 30).**
    `server/registry.js` (new) is the one duplicate check every entry point asks: the
    normalised name (legal form, case, Arabic/Persian letters), aliases, domain, registry or
    trade ids, public email and phone, country and area, products and services and known
    relationships. State: **definite** (refused 409), **probable** (the manager's review,
    **202**; no record, attribution or commission until the manager decides) or **new**
    (registered `unverified`). `server/acquisition.js` keeps the open taxonomy
    (`server/registry.js` CATEGORIES: 29 built-ins; the manager adds more; no built-in is
    rewritten), the reviews (`irx:leadreview:`), the categories (`irx:leadcat:`), the scopes
    (`irx:leadscope:`), the activities (`irx:leadact:`) and the claims (`irx:leadclaim:`);
    `db.claimMeta` (`insert ... on conflict do nothing` in `meta`; no migration) stops two
    simultaneous registrations of one company. `parties.create` refuses a definite
    duplicate, sends a probable one to the review, registers on an approved `reviewId`, keeps
    `registeredBy` (ai/manager/representative/owner/trade); a promoted lead is excluded from
    its own check (`fromLead`) and keeps the lead's claim. `rewards.reward` refuses an
    attribution whose company (`partyId`, checked against the registry handed by
    `collections.approveReward`) AI or the manager registered; a representative's
    supplementary information is an `activity` (no attribution, no commission) reviewed by the
    manager. `validate` (confirmed, flagged, suspected_duplicate, rejected),
    `activity-review`, `decide`, `category` and `scope` are the owner's or the manager's
    alone. `irx-command.html` has the manager panel `VIEWS.discovery` (reads
    `/api/acquisition`; posts validate, decide, activity-review, category, scope).
    Build Verified (selftest: registry rules, "undefined" name bug fixed, simultaneous
    creates make one record; http-test: check, 202 review, decision, category, scope,
    activity, AI-registered company refused a commission 400, unknown company 404).
    Runtime + Database (test account on the preview): discover `LEAD-MXQD1NAY-BE7F` (AE,
    forwarder, confidence 70, `registeredBy` "representative", `unverified`, sourceHistory
    1); same domain another name → **409**; same name another country → **202**
    `REVIEW-MXQD9NIF-91A1` and its repeat → **202** the same review; check → probable;
    `parties.create` same name another country → **202** `REVIEW-MXQD9P8L-B95A`; decide,
    category, scope, validate, activity-review and record an activity by `sales` → **403**;
    `contactPublic` null for `sales`; the list showed no `REVIEW-` id inside `leads` (the
    prefix bug, found at runtime and fixed); `LEAD-MXQD1NAY-BE7F` read back after a restart
    (**Persistence after Restart**).
    **Not run:** the real collection from public sources (no source, no key, zero-cost; the
    owner's approved source is needed) and the owner-triggered manager actions (decide,
    category, scope, validate, activity-review, record an activity); the manager panel behind
    the owner sign-in was not opened in a browser. Note: two pending test reviews made before
    the prefix fix (`irx:acq:review:REVIEW-MXQD1ZO5-6358`, `…-MXQD2UIQ-CCE6`) stay orphaned
    rows in the dev database (test records only, nothing confidential).
13. **OD-19 — the register of discovery sources (round 31, zero-cost).** `server/registry.js`
    `SOURCES` lists 30 built-in public sources by group (trade 22, transport 11, service 3)
    and access (`free_open` 3: gleif, wikidata, overpass; `free_key` 2; `terms_review` 23;
    `paid` 2: google, bing), each with its domain, countries (`*` or ISO2), licence and why
    the owner's approval is needed (27 of 30; the 3 open ones do not). `server/acquisition.js`
    keeps the register under `irx:leadsource:` (a built-in stores only its state; a source
    the manager adds stores its whole record): `sourcesList`, `sourceSave` (owner/manager;
    a built-in is never rewritten; a source that is not open data names its `why`),
    `sourceApprove` (**owner only**; approved/rejected; a duplicate is 409), `sourceState`
    (paused/resumed by owner or manager; a paused source is not collected from and resumes
    to the state it had before), `sourceReport` (owner/manager; the day, code and error of
    a fetch; the status is not changed there), `recheck` (the last check moves; a new page
    goes to the source history and the first source is never overwritten; a registered
    `sourceId` must be approved and the page on its domain), `stale` (old leads and fetched
    sources within `days`, default 180; nothing is changed). `discover`: a `sourceId` must
    name an approved source (404 unknown; **403** `source:approved` for proposed, rejected
    or paused), its page URL must be on the source's domain or a subdomain (**400**), the
    evidence is required, and the record keeps `sourceId` and the page in `sourceHistory`.
    `store.js`/`server/index.js`: actions `source`, `source-state`, `source-approve`,
    `source-report`, `recheck`, `stale`, and `GET /api/acquisition?sources=1`.
    `irx-command.html`: the sources table (access, countries, groups, status, the `owner`
    mark, last fetch and error) and the forms for a source, pause/resume, owner
    approve/reject, fetch report and recheck. Build Verified (selftest: 28 new assertions;
    http-test: 13 new assertions).
    **Runtime + Database (test account `sales`, preview, `storage:"postgres"`):**
    `/api/acquisition?sources=1` 200 (30 sources: proposed 30, openData 3,
    needsOwnerApproval 27; gleif/wikidata/overpass `free_open` with
    `needsOwnerApproval:false`, google/bing `paid` with `true`); the list carries 30
    sources and the leads; by `sales`: `source`, `source-approve`, `source-state` and
    `source-report` → **403** `party:write`; `discover` with the proposed `wikidata` →
    **403** `source:approved` "not approved by the owner (proposed)"; `discover` with a
    free-text source made `LEAD-MXQF0JY3-3CA0` (OM, 200, `unverified`, confidence 60,
    `sourceId:""`, one `sourceHistory` row with its page), its repeat → **409**;
    `recheck` → 200 (`lastCheckedAt` 1797442769351, the new page
    `https://directory.example/od19/again` at the top of `sourceHistory`, history
    "rechecked"); `recheck` with the unapproved `wikidata` → 403; `stale` (now + 200 days)
    → 4 leads including the new one, no fetched source yet; `stale` now → 0. After a
    `publish_preview` restart the account was still signed in (sessions in the DB) and
    `LEAD-MXQF0JY3-3CA0` read back with `lastCheckedAt` 1797442769351, the page in
    `sourceHistory` and the sources still 30 proposed (**Persistence after Restart**);
    the account signed out (200).
    **Not run (owner session needed):** approving or rejecting a source, adding a source,
    reporting a fetch and the approved-source `discover` path in the browser (only the
    owner approves a source, and the command center needs the owner's sign-in); the
    discovery panel's forms at 430 / 1280 px. The real collection from the sources (R-29)
    stays **not started** — zero-cost, no network fetch.
14. **OD-20 — origin separation, the real recheck and the prepared free sources
    (round 32, zero-cost).** `server/registry.js`: `REGISTERED_BY` gains `manual`,
    `ORIGINS` is `source, manual`, and `mayAttribute` refuses a manual record (no AI
    discovery, no representative's commission); `rewards.reward` refuses a manual
    record or company too. `acquisition.discover`: the origin is the server's answer — a
    record with a registered `sourceId` is a `source` discovery (approved source, https
    page on its domain, evidence, and the source's own name; another name in the body
    is refused), and without one it is a `manual` entry (its origin, its evidence and
    its registrant required; `registeredBy: "manual"` forced whatever the body claims;
    a body claiming the other origin is refused). `acquisition.statsOf`/`statistics`
    (and `stats` in the list and in `?sources=1`): `automatic` counts only records
    whose origin is `source` and whose source is approved **now**; a manual record and a
    record of a paused, rejected or proposed source are counted apart.
    `server/sourcefetch.js` (new): the controlled fetch — https only, the source's
    domain or a subdomain, standard port, no sign-in in the URL, timeout 8 s, response
    cap 200 KB read in chunks, at most 3 redirects each re-checked and refused off the
    domain, an allow-list of content types, and 2 s minimum interval per source kept in
    the source's state (`lastAutomaticAt`); plus the page inspection (folded words,
    `matched`, `matchedBy`, sha256 `hash`) and the three fixed query templates
    (`probeUrl`: GLEIF fuzzy completion, Wikidata `wbsearchentities`, Overpass QL).
    `acquisition.recheck` is now a **real fetch** (owner or manager only, an approved
    `free_open` source, the record's own source and page on its domain): it records
    `lastCheck` and `checks`, results `fetched` / `same` / `changed` / `not_found` /
    `invalid` / `gone` / `blocked` / `timeout` / `unavailable`, reports the fetch on the
    source, moves `lastCheckedAt` and `sourceHash` only when the content was really
    fetched and inspected, never changes `validation` or `status`, and never writes over
    the first source, its page or its evidence (`sourceHistoryPush` keeps the original
    at the end). `acquisition.probe` runs one prepared query of `gleif`, `wikidata` or
    `overpass` (owner or manager; approved `free_open` source; at most 5 candidates;
    nothing written). `server/index.js`: `recheck` and `probe` are gated `party:write`
    (the module allows the owner and the manager only). `irx-command.html`: the lead row
    shows the origin and the last content check; the statistics line is shown; en/fa
    keys added. `docs/IRX-DISCOVERY-SOURCES.md` (new) is the examination of the three
    free sources (use, limits, licence, quality, categories, countries, fields,
    limitations) and the controlled test plan. `server/parties.js`: a promotion
    (`fromLead`) is now checked — the lead must exist (404), name the same company (400)
    and not be promoted already; its `registeredBy` is the lead's own answer, so a body
    cannot give a manual or AI record a representative's origin; and the promotion holds
    its own claim (`irx:leadpromote:<lead>`, `PROMOTE_PREFIX`), so one lead becomes one
    party record even when two promotions arrive together and the company's own name
    claim is not taken. Build Verified (selftest: the round-32 block — the two-source
    duplicate, the alias/domain/id cases, the manual origin and its refusals, the
    promotion checks and two simultaneous promotions, the statistics, every `recheck`
    result with a stand-in transport and a test clock, and the three prepared probes;
    http-test: 11 new assertions).
    **Runtime + Database (test account `sales`, preview, `storage:"postgres"`):**
    the list shows 5 leads, all `origin: "manual"` (4 from rounds 30–31, no `sourceId`),
    `stats`: total 5, automatic 0, manual 5, byOrigin manual 5 / source 0 — a record
    without an approved source counts in no automatic discovery; `?sources=1` shows 30
    proposed sources (openData 3, needsOwnerApproval 27) and the same stats; manual
    discover without evidence → **400** "a manual record records the evidence it rests
    on"; manual discover claiming `origin: "source"` → **400** "a source discovery names
    its registered `sourceId`"; `discover` with the proposed `wikidata` → **403**
    `source:approved` "not approved by the owner (proposed)"; manual discover with
    `registeredBy: "ai"` forged → **200** `LEAD-MXQGHMFZ-57A6`, `origin: "manual"`,
    `registeredBy: "manual"`, `registrant: "P1 Test Account"`, `sourceId: ""`,
    `validation: unverified` confidence 55, `sourceHistory` 1 (the 6th lead of the dev
    database, OM); `recheck` and `probe` by `sales` → **403** `party:write` ("only the
    owner or the manager …"). The promotion path: a promotion naming another company →
    **400** "the lead … names another company (Round32 Manual Check Co)"; an unknown lead
    → **404**; a promotion of the manual lead with `registeredBy: "ai"` forged → **200**
    `SUP-MXQLITEK-2F56` with `registeredBy: "manual"`; promoting that lead again → **409**
    (the company is already in the registry); a second manual lead promoted → `SUP-MXQLPRU6-AA90`
    (`registeredBy: "manual"`), its lead `promoted` with `partyId`, `stats` 6 manual / 0
    automatic in the live database (the rows of the earlier rounds plus the test leads).
    After a `publish_preview` restart the account was still
    signed in and `LEAD-MXQGHMFZ-57A6` read back with its origin, source, evidence and
    validation, the promoted lead with its party, the stats 6 manual and the 30 proposed
    sources (**Persistence after Restart**); signed out 200.
16. **P7 / OD-21 round 33 — reads with the test account, no writes (only refusals).**
    On the preview after the round-33 `publish_preview`, `p1.test@irx.trade` (`sales`):
    `GET /api/acquisition?sources=1` → 200 with **31** sources (nominatim present:
    `free_open`, groups trade/transport/service, ODbL, `dailyCap` 12, `dailyLeft` 12,
    `fetchCount` 0, `status: "proposed"`); overpass `status: "proposed"`, `errorCount` 0
    (no fetch reached it); gleif `status: "proposed"`, `okCount` 0, `fetchCount` 0; stats:
    total 6, manual 6, automatic 0 (unchanged before and after the two POSTs — a refused
    request writes nothing). `POST /api/acquisition {action: "probe", sourceId: "gleif",
    name: "Maersk"}` → **403** `party:write` "only the owner or the manager runs the
    prepared test of a discovery source"; `{action: "recheck", id: "LEAD-MXQF0JY3-3CA0"}`
    → **403** `party:write` "only the owner or the manager checks a source page again";
    signed out 200. The Discovery panel (with the new prepared-test section) is behind
    the owner's sign-in (401), as before; its inline script is parsed by `selftest` (a
    new panel check) — not looked at in the browser.
    **Not run (owner or manager session needed):** the real `recheck` fetch and
    `probe` against a live source (no source is approved by the owner in the preview;
    only the refusals were run there — the fetch paths are covered in the build with a
    stand-in transport and a test clock, and the HTTP fetch failure path in http-test);
    approving or rejecting a source, adding one, pausing or resuming one and the
    Discovery panel at 430 / 1280 px in the browser. R-29 (the real collection) stays
    **not started**; zero-cost, no paid API and no mass collection.
15. **P7 round 32 — the two-account run of the newer modules with the test account
    (real DB `postgres`).** `p1.test@irx.trade` (`sales`, `USR-MXPBEGMT-38F2`, signed out
    afterwards):
    - Data isolation: `/api/state` 200 with only its own rows — requests 3, offers 1,
      deals 2, contacts 2, tasks 1 — and 10 lists withheld (`bids`, `participants`,
      `rfqs`, `buyers`, `suppliers`, `alerts`, `intake`, `units`, `products`,
      `channels`); the owner's `DEAL-000009` and `TASK-000007` are neither read nor
      changed: `deal-advance` and `task-done` on them → **403** `records:own` "this
      record is not available to this account".
    - Permissions: `/api/audit` 403 (`audit:read`), `/api/system` 403 (`system:read`),
      `/api/collections?deal=DEAL-000005` 403 (`records:all`), `/api/invoices` 403
      (`cost:read`), `/api/rep-payments` 403 (`records:own`), and the round-32 acts
      (`recheck`, `probe`, `source`, `source-approve`, `source-state`, `source-report`,
      `validate`, `decide`, `category`, `scope`, `activity-review`) 403 `party:write`.
      Readable: `/api/acquisition` (with `stats`), `?sources=1`, `/api/parties`,
      `/api/tickets`, `/api/logistics` (`scoped:false`), `/api/meetings`.
    - Create and status change: meeting `MTG-MXQKWFH6-AAF5` created (200, it is a
      participant; its list holds its two meetings `MTG-MXQ6ND27-7DA5` and
      `MTG-MXQKWFH6-AAF5`, and another meeting id → **404**); supplier party
      `SUP-MXQKWG66-B812` created (200) and its repeat → **409 duplicate**; manual lead
      `LEAD-MXQGHMFZ-57A6` created with `origin: "manual"` and `registeredBy: "manual"`
      whatever the body claimed (`registeredBy: "ai"`), `registrant` the account.
    - Persistence after restart: after `publish_preview` the account was still signed in
      and read back the meeting, the party, the manual lead (origin, source, evidence,
      validation), the promoted lead with its party (`registeredBy: "manual"`) and the 30
      proposed sources with the statistics (manual only, 0 automatic) —
      **Persistence after Restart Verified**. The test rows stay in the dev database
      (`LEAD-MXQGHMFZ-57A6`, `LEAD-MXQLPQBM-FF96`, `SUP-MXQKWG66-B812`,
      `SUP-MXQLITEK-2F56`, `SUP-MXQLPRU6-AA90`, `MTG-MXQKWFH6-AAF5`); none is deleted.
    - **Not run:** the owner side of the two-account pair (Finance, Supplier, Meetings,
      portal, Command Center behind the owner's sign-in — §6), the finance and reward
      paths with test data end to end (a real payment is refused by policy anyway) and
      the browser measurements of the panels behind a sign-in.

## 4. Decisions and constraints to keep

- Zero budget: no paid API/model/infra; `IRX_AI_BUDGET_USD` unset ⇒ no model call ever.
- **OD-16 (AI Discovery):** global identification of buyers, producers, suppliers and all
  transport services (air, sea, rail, logistics, specialised trade services) is recorded in
  the master plan and here; real state **not started** — no data source, no key, no AI call;
  no AI capability is called complete without implementation and a real test.
- **OD-17 (duplicate and commission):** one company or lead is registered once (duplicate
  409 in `parties.create` and `acquisition.discover`), and an attribution registered by
  `ai` or `manager` earns no representative commission (`rewards.reward` refuses;
  `collections.approveReward` keeps `registeredBy` in the record).
- **OD-18 (global discovery engine):** `server/registry.js` is the one duplicate check
  (definite 409, probable → manager review 202 with no attribution or commission until
  decided, new → `unverified`); the open taxonomy (29 categories in `registry.js` plus the
  manager's); the claims of `meta` stop two simultaneous registrations
  (`db.claimMeta`); a representative's activity is never an attribution; real collection
  from public sources is **not** run (no source, no key, zero-cost). The engine, review,
  categories, scopes, activities, manager panel and tests are built.
- **OD-19 (source register):** `registry.SOURCES` (30 built-ins: 3 `free_open`, 2
  `free_key`, 23 `terms_review`, 2 `paid`; 27 need the owner's approval) and the manager's
  sources under `irx:leadsource:`; every source starts `proposed`, only the owner
  approves or rejects it, owner or manager pauses and resumes it (`paused` is never
  collected from), a fetch report keeps its day and error without changing the status,
  `stale` lists old records without changing one, and `discover` with a `sourceId` needs
  an approved source, a page on its domain and the evidence. No collection runs (R-29
  still not started, zero-cost).
- **OD-20 (origin, real recheck, prepared free sources):** a record's origin is the
  server's answer: `source` (an approved source, its page on its domain, its evidence
  and the source's own name) or `manual` (origin, evidence and registrant required;
  `registeredBy: "manual"`; no AI discovery, no representative's commission —
  `registry.mayAttribute` and `rewards.reward` refuse it); only a record from a source
  approved **now** counts as an automatic discovery (`stats` in the list). `recheck`
  is a real fetch (`server/sourcefetch.js`: https, the source's domain, timeout 8 s,
  cap 200 KB, 3 redirects re-checked, content types, 2 s per source) and an
  inspection of the page (name/alias/id/domain found, sha256 hash, changed); a failure
  is recorded and does not move `lastCheckedAt`; validation and status never change;
  the first source, page and evidence are never written over. `probe` runs one
  prepared GLEIF / Wikidata / Overpass query for an approved `free_open` source (owner
  or manager), returns at most 5 candidates and writes nothing. The three sources are
  examined in `docs/IRX-DISCOVERY-SOURCES.md`. The real fetch was not run against a
  live service (no source approved on the preview; owner session needed).
- **OD-21 (round 33: the guard of the fetch, the alternative source, the prepared first
  test):** `server/sourcefetch.js` refuses a private, loopback, link-local, reserved or
  metadata address and an internal or single-label host before DNS (`private_address`),
  checks every DNS answer (a mixed answer refused whole, no rebinding) and pins the socket
  to the checked address (`pinnedTransport`); every redirect target is checked in full
  (scheme, port, sign-in, domain, host, address) and a redirect to a private name is
  refused before the second request; the day's ceiling is 12 fetches per source
  (`daily_cap`, kept in the source's `fetchDay`/`fetchCount`), and an error repeats no
  message, token or path (`safeError`). `registry.js` gains `nominatim` (31 built-ins;
  ODbL; three groups; 1 req/s policy held by our 2 s and 12/day) as the free alternative
  for Overpass when it answers 502 at capacity. `probe` shows each candidate with name,
  country, category or kind, page, source, `confidenceOf` (a hint) and the central
  registry's duplicate check (`definite`/`probable`/`new`) **before** anything is written;
  `viewSource` carries `fetchCount`, `fetchDay`, `dailyCap`, `dailyLeft`. The Discovery
  panel has the "Prepared test of a free source" section and the candidates table. Details
  and the health table: `docs/IRX-DISCOVERY-SOURCES.md` §4.1, §9–§12.
- No commit/push/merge, no real DDL, no secrets change, no real messages or payments without the owner.
- Ledger is the one money record; a contract (`due`) is a term and never money; reward payable only
  after collection **and** owner approval; a fabricated document id never verifies a cost.
- `supplier` role has exactly 4 rights (selftest asserts it); do not add a right there casually.
- `rbac.ROUTES` permission strings must each appear as `refuses(req, res, "<perm>")` in `index.js`
  (selftest gate check).
- Selftest async IIFEs interleave: never call a module's `forget()` from a late block while an early
  block may still await (this broke one build at round 7).
- After every change run `publish_preview`; a failure's message names the failing tool.

## 5. Owner gates (no independent path around them)

OA-1 commit (P0; starts CI), OA-2 dev database, OA-3 `BACKUP_SIGNING_KEY`, OA-4 migration 005 or
payload column for tasks/messages/contacts/deals, OA-6 MFA secret, OA-9 document storage decision,
OA-11/OA-12 legal & sanctions, OA-13 confirm the ten rules, OA-14 model key + budget (not needed
while zero-cost). OA-5 (second real account) was satisfied in round 23: the test account
`USR-MXPBEGMT-38F2` exists (owner can suspend or remove it).


## 6. Owner-session tests (prepared; only the owner can run the sign-in)

Every step starts on the preview `https://bazaar-export-8a2u--preview.freemilk.app` with the
owner's own sign-in (owner password; the six-digit code only if `OWNER_MFA_SECRET` is set).
The agent never asks for the password. None of these steps was run in round 29: only the
sign-in gates were measured (§3 item 9), and the test-account side of P7 was run (§3 item 10).

`/irx-command.html` — server owner sign-in page (`ورود مدیر / Owner sign-in`), Finance view
and Command Center:
1. Load `/irx-command.html` at 430 px and 1280 px; without the owner's session the server
   answers 401 with the owner sign-in page. Sign in with the owner's password.
2. Finance view: the Commission invoices panel lists `/api/invoices` (`cost:read`), a draft
   prefilled from the Commission truth row (`/api/report`), issue / void; the owner's approval
   is shown beside each share (`approvedBy`, `approvedAt`); the Representative commission
   payouts panel reads `/api/rep-payments` (four states) and records a real deposit (amount,
   currency, date, method, reference, receipt file). Measure 430 / 1280: no horizontal
   scroll, ≤ 2 panels per row, RTL/LTR (English/فارسی switch), no console error.
3. Each Command Center section at 430 and 1280: table widths, `.scroll`, console.
4. Owner acts to try: `/api/accounts` invite (only if a fresh second account is wanted);
   `/api/collections` reward-approve with
   `attributions: [{repId, side, approvedAt, evidenced: true}]` (with `registeredBy: "ai"` it
   must be refused 400); `/api/audit` to read the new lines (`meeting.create`, `rep.payment`,
   `party.create`, `lead.discover`, `lead.review`, `contact.delete`, `contact-back`).
5. Discovery view (`gAI` → Discovery): loads `/api/acquisition` (`?sources=1` gives the
   source register alone) and shows the sources (30 proposed: the 3 free-open ones with
   no owner mark, the 27 others marked `owner`), the leads, the reviews, the categories,
   the scopes and the activities. Owner acts to try: "Save the source" (`source`: key
   `local_chamber`, domain `chamber.example`, group `trade`, access `free_open`) → 200;
   "Approve or reject a source (owner)" (`source-approve` `wikidata`) → 200; pause with a
   reason → 200, then resume → approved; "Report a fetch of a source" with code `403` →
   200; a discovery with `sourceId: "wikidata"`, a page on `wikidata.org` and the evidence
   → 200 `LEAD-…`; "Check a record again" → 200. Measure 430 / 1280: the sources table
   scrolls in `.scroll`, no page overflow, RTL/LTR, no console error.
6. Discovery view, the owner/manager acts of round 32 (only the owner's or the
   manager's session can run them; none was run on the preview — only the refusals by
   the test account were): approve `gleif`, `wikidata`, `overpass`; then
   `POST /api/acquisition {action: "probe", sourceId: "gleif", name: "Maersk"}` →
   candidates (a Wikidata or Overpass probe the same way); a second probe in 2 s → 429.
   A record from an approved `free_open` source (`discover` with `sourceId`, a https
   page on the source's domain and the evidence) → "Check a record again" fetches the
   page: `fetched`, `same`, `changed`, `not_found`, or a failure (`gone`, `blocked`,
   `timeout`, `unavailable`, `invalid`) recorded in `lastCheck`; a failed check leaves
   `lastCheckedAt` and the validation where they were; a page added to the source
   history leaves the first one last. A manual record (no `sourceId`) → a recheck is
   refused 400. The discovery statistics line shows the automatic (approved source)
   count, the manual entries and the records of a source not approved now.
7. **The owner's actions, one by one (OD-21, round 33).** Every action below needs
   the owner's own sign-in; the test account answers **403** to each of them (measured
   in round 33 for `probe` and `recheck`).

   | # | Action | Page / section | Path | Prerequisite | Expected result |
   |---|---|---|---|---|---|
   | 1 | Approve or reject a source | `/irx-command.html` → gAI → Discovery → "Approve or reject a source (owner)" | form `discSourceApprove` (`saId`, `saDecision`, `saReason`) or `POST /api/acquisition {action:"source-approve"}` | owner session; the source in the register (`gleif`, `wikidata`, `overpass`, `nominatim` or a custom one) | 200, `source.status` `approved` or `rejected` (a reason for `rejected`); a repeat → `duplicate`; sales → 403 `party:write` |
   | 2 | Add a new source (only if needed) | Discovery → "Register of discovery sources" | form `discSource` (`srcKey`…`srcWhy`) or `{action:"source"}` | owner or manager; a key `^[a-z][a-z0-9_]{1,39}$`, a domain, a group (trade/transport/service), an access, a `why` unless `free_open` | 200, `builtin:false`, `status:"proposed"`; a built-in key refused; a repeat → 409 |
   | 3 | Run the prepared test (probe) | Discovery → "Prepared test of a free source" | form `discProbe` (`prSource` from the approved open list, `prName`) or `{action:"probe", sourceId, name}` | owner or manager; the source approved and `free_open`; ≥ 2 s since its last fetch; < 12 today | 200 with the candidates (name, country, category, page, source, confidence, duplicate) and nothing written; unapproved → 403 `source:approved`; non-open → 403 `source:access`; < 2 s → 429; 12 today → result `daily_cap`; sales → 403 |
   | 4 | Record a lead from the chosen candidate (discover) | Discovery → "Record a lead from an approved source" | form `discDiscover` (`dcKind`, `dcCompany`, `dcCountry`, `dcSource`, `dcReview`, `dcUrl`, `dcEvidence`, `dcConf`) or `{action:"discover", …}` (include `reviewId` after the manager approves a probable duplicate) | owner or manager; the approved source; a https page on its domain; the evidence; the company name | 200 `LEAD-…` with `origin:"source"`, `sourceId`, `validation: unverified`; a definite duplicate → 409; a probable one → 202 review (`review` → `decide`), and after approval the same form with `dcReview` registers it; a manual record (no `sourceId`) needs origin, evidence, registrant |
   | 5 | Decide a probable review; validate a record | Discovery → "Approve or reject the probable duplicate" and "Validation" | `discDecide` (`ddId`, `ddDecision`, `ddReason`) / `discVal` (`dvId`, `dvStatus`, `dvConf`, `dvNote`) or `{action:"decide"\|"validate"}` | owner or manager | 200; `rejected` needs its reason; one decision per review (a repeat → `duplicate`) |
   | 6 | Check a record again (recheck) | Discovery → "Check a record again" | `discRecheck` (`rcId`, `rcUrl`, `rcNote`) or `{action:"recheck"}` | owner or manager; the record from an approved `free_open` source; the page on the source's domain | 200, `checked:true` with `fetched`/`same`/`changed`/`not_found`, or `checked:false` with a code (`network`, `dns_failed`, `timeout`, `gone`, `blocked`, `private_address`, `invalid`); `lastCheckedAt` moves only with an inspected page; sales → 403; a manual record → 400 |
   | 7 | Report a fetch; pause or resume a source | Discovery → "Report a fetch of a source" / "Pause or resume a source" | `discSourceReport` / `discSourceState` | owner or manager | 200 with the counts; a report does not count toward the day's ceiling |
   | 8 | Measure the Discovery panel in the browser | `/irx-command.html` at 430 and 1280 | owner session; gAI → Discovery | owner session | the sources table (31 rows, today's count), the statistics line, the prepared-test panel and the candidates table; no page overflow; RTL/LTR; no console error |

   No action above is a permission for bulk collection or continuous AI: the day's
   ceiling (12 fetches per source), the 2 s minimum interval, one query per action and
   the manager's decision on each candidate stay.

`/irx-supplier.html` — own sign-in form (account email + password + code):
1. A supplier account (role `supplier`, `supplierId`): own offers from the scoped
   `/api/state`, own shipments from `/api/logistics` (`scoped:true`), documents withheld
   (no `doc:read`), a logistics event on its own shipment only.
2. An unlinked supplier account (`supplierId: ""`) → `/api/logistics` 403.
3. Measure 430 / 1280: the offers table scrolls in `.scroll`, no page overflow, RTL/LTR, no
   console error.

`/irx-meetings.html` — own sign-in form:
1. A participant account: `GET /api/meetings` lists only its meetings; open one
   (participants, accept/decline/join/leave/remind, minutes, cancel with reason, propose
   slots, free glossary translate `method:"glossary"`).
2. Another account's meeting id → 403; a non-participant gets an empty list.
3. Measure 430 / 1280: no horizontal scroll, the participants table scrolls in `.scroll`.

`/irx-portal.html` — buyer/supplier sign-in form:
1. An account linked to a party: own requests, open request, offers, tickets; `/api/state`
   scoped, `/api/tickets` own.
2. Measure 430 / 1280: tables scroll, no overflow, RTL/LTR, no console error.

`/irx.html` — server owner sign-in page (`lang="fa" dir="rtl"`):
1. Sign in as the owner; measure the dashboard sections at 430 and 1280.

Two-account P7 proof (owner side, prepared): the owner signs in in one window and the
independent test account (`p1.test@irx.trade`, `USR-MXPBEGMT-38F2`, `sales`) in a second
private window; both run the round-23 pairs again — the account reads only its own rows from
`/api/state`, `/api/requests`, `/api/meetings`; 403 on the owner's `/api/action` rows; the
owner reads all rows; `/api/rep-payments` and `/api/audit` owner 200 / account 403; after a
`publish_preview` restart the rows and the audit lines are read back. Record the status and
the record id of each pair; nothing is called verified until the pair is observed.

## 7. Round 34 pause point — reviewed state, evidence and next owner step

Round 34 resumed from the paused state, reviewed the five changed files, added synthetic
tests, fixed what the review and build exposed, ran the build checks and recorded the
evidence in the four discovery/requirements/handover/work-log files. The accepted OD-18
through OD-21 decisions, the central registry, the OD-19 source register and closed P5
were not reopened. No source was activated and no real fetch or company registration was
made.

**Changed in round 34 (uncommitted).** `server/sourcefetch.js`,
`server/acquisition.js`, `irx-command.html`, `tools/selftest.js`, `tools/http-test.js`, and
the four documentation files `docs/IRX-DISCOVERY-SOURCES.md`,
`docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md`, `docs/IRX-HANDOVER.md`,
`docs/IRX-AUTONOMOUS-WORK-LOG.md`. `server/parties.js` was reviewed and left as it was.

**Code Inspected.** Fixed: a source page URL is checked as written before sanitization, so
sign-in in the URL is refused; the pinned transport no longer buffers the body past the
200 KB cap and destroys the stream at the cap; DNS resolution and body read timeouts are
recorded as `timeout`; IPv4-translated IPv6 addresses are checked as IPv4; `safeUrl` only
shows http/https and strips sign-in/query/fragment; `activity` now stores a sanitized
`sourceUrl` (the undefined `sourcePage` caused the HTTP 500); the approved review id
(`dcReview`) is on the Discovery form and sent to `discover`, and a probable duplicate
`202` refreshes the panel; Overpass places without an office/shop/company tag are
`place_only`.

**Atomic quota and interval (no migration).** A per-source hold is claimed in the existing
`meta` table through `db.claimMeta`, with an expiry of the maximum fetch window
(timeout × hops + 5 s). The source state is read strictly after the hold, the day's count
and `lastAutomaticAt` are written before the request, and the hold is released in
`finally` only when the exact value is still there. A second request or instance gets
`429 code:"in_flight"`; the 13th fetch in a UTC day gets `429 code:"daily_cap"` with no
request and no error count; a crash before fetching can lose one day slot (conservative,
never over quota). This works across a simulated restart and second instance on the
synthetic `meta` pool. A real Postgres restart proof was **not** run.

**Build Verified.** `publish_preview` built the Dockerfile and published the private
preview `https://bazaar-export-8a2u--preview.freemilk.app`. The Dockerfile RUN checks
completed without error, including `node tools/selftest.js`, `node tools/http-test.js`,
the site test, allowlist check, migration check, matrix count, environment inventory,
offline scenario, store rules and outbox rules.

**Test Verified.** Synthetic tests now cover the private/public IPv6 forms, URL
sanitization, DNS timeout, bounded streamed body and its destruction, body timeout,
malformed transport answer, GLEIF/Wikidata/Overpass/Nominatim candidate identity and
duplicate flags, sign-in URL refusal over HTTP, the `activity` HTTP path, and the
`meta`-backed quota/interval hold: 12 fetches allowed, 13th `daily_cap` before any
request, count/start read back after a simulated restart, interval refusal after restart,
a second instance refused `in_flight`, and no lost count after release.

**Runtime Verified.** `GET /api/health` on the preview returned 200 with
`storage:"postgres"`, `version:31`, `owner:true`, `pool:true`; signed-out
`GET /api/acquisition?sources=1` returned 401 `sign in first`. No source was activated,
no real fetch was made and no record was written.

**Browser Verified.** `/irx-command.html` at 430×932 loaded the owner sign-in gate
(one password field, button `ورود / Sign in`, title `IRX — sign in`). The Discovery
panel at 430/1280 px and the candidate form behind the owner session were not opened.

**Persistence Verified.** Only the synthetic `meta` pool restart/second-instance
assertions ran. A real Postgres restart/persistence proof is still open; the preview
reports `postgres`, but this round wrote no record.

**Still open (no PASS claimed).** Owner approval of exactly one free source (recommended
first trial: GLEIF); one bounded probe returning at most five candidates; manager
candidate/incomplete/ambiguous review; one approved review registration/promotion in the
UI; owner-session browser checks at 430 and 1280 px; two-account isolation and
ID-access checks; finance/reward test-data paths; real restart persistence; DNS-rebinding
resistance in the actual production runtime; complete unusual URL/IP-form coverage
beyond the tested forms; fail-closed proof on a real database read failure; and any real
source collection. The next owner action is still only: sign in, approve one free source
(recommended GLEIF), and run one prepared probe of at most five candidates. That
approval does not authorize mass or continuous collection.

No migration, DDL, deployment, secret change, paid call, external contact, commit, push
or merge was made. P6/P7 owner-session checks, the owner-side two-account pairs, finance
and reward paths, and restart persistence remain deferred until actually run. P5 stays
closed.



## 8. Round 34 continuation — review fixes, synthetic tests and build

Resumed only from the Round 34 pause point. OD-18 through OD-21, the central
registry, the OD-19 source register and closed P5 were preserved. No source was
activated, no GLEIF trial or real fetch was run, no real company was registered,
and no deployment, migration, secret change, paid call, external contact or Git
operation was performed.

**Changed in this continuation (uncommitted).** `server/sourcefetch.js`,
`server/acquisition.js`, `server/parties.js`, `tools/selftest.js`,
`tools/http-test.js`, and the four documentation files
`docs/IRX-DISCOVERY-SOURCES.md`,
`docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md`, `docs/IRX-HANDOVER.md` and
`docs/IRX-AUTONOMOUS-WORK-LOG.md`. `irx-command.html` was reviewed and left
unchanged.

**Code Inspected.** `server/acquisition.js`: an edit of an approved custom
source changing its `domain` or `access` returns it to `proposed`, clears
`approvedBy`/`decidedBy`/`decidedAt`/`resumeStatus` and keeps its day count and
interval; one approved manager review is claimed once in `meta`
(`irx:leadreviewuse:<review id>`) and released only if the write fails.
`server/parties.js`: the same one-use review claim before a party record, with
release of both claims on a failed write. `server/sourcefetch.js`: sanitized and
bounded media type, safe `body`/`status` getter handling, and an injectable
request function for the synthetic pin proof. `tools/selftest.js`: the
synthetic public resolver now also exposes `resolve` so no round-34 test uses
real DNS; new assertions cover the fixes above. `tools/http-test.js`: a scoped
account is refused `probe` over HTTP.

**Build Verified.** `publish_preview` rebuilt the Dockerfile and published the
private preview `https://bazaar-export-8a2u--preview.freemilk.app`; the
Dockerfile RUN steps completed, including `node tools/selftest.js` and
`node tools/http-test.js`.

**Test Verified.** The new synthetic checks passed in the Docker build:
- editing an approved source's domain/access returns it to `proposed` and
  discovery is refused until the owner approves again;
- a concurrent recheck of one source gets `429 in_flight` before any second
  request, while the first finishes with one count;
- one approved review used by two simultaneous requests registers one lead (and
  separately one party), with one duplicate and one record;
- `pinnedTransport`'s lookup returns only the checked address, keeps the host
  name for TLS and does not use a second DNS answer;
- unexpected transport, DNS, timeout, body-getter, status-getter and unusual
  content-type errors fail closed without internal paths, tokens or messages;
- a scoped account gets 403 for the prepared candidate test over HTTP.

**Runtime Verified / Browser Verified / Persistence Verified.** None run in this
continuation. Earlier Round 34 runtime and sign-in-gate evidence is historical
only; the owner-session Discovery panel at 430/1280 px and real Postgres restart
persistence remain unverified.

**Still open and not claimed.** Owner approval of exactly one free source
(recommended first trial: GLEIF), one bounded probe of at most five candidates,
manager candidate/incomplete/ambiguous review, the owner-session Discovery UI at
430/1280 px, two-account isolation and ID-access checks, finance/reward
test-data paths, real restart persistence, production DNS-rebinding resistance,
a real-database fail-closed proof, and any real source collection or company
registration. The next owner action is still: sign in, approve one free source
(recommended GLEIF) and run one prepared probe of at most five candidates. That
approval does not authorize mass or continuous collection. P5 stays closed;
zero-cost policy stays in force.



## 9. Round 34 continuation 2 — review locks, runtime reads and owner-session limit

Resumed only from the continuation report. No source was activated, no real fetch
or GLEIF trial was run, no real company was registered, and no migration,
deployment, secret change, paid call or Git operation was made.

**Changed in this continuation (uncommitted).** `server/sourcefetch.js`,
`server/acquisition.js`, `server/parties.js`, `tools/selftest.js`, and the four
documentation files. `tools/http-test.js` and `irx-command.html` were reviewed
and left as they were in this continuation (the HTTP test from the previous
continuation remains).

**Code Inspected.** Added short timed locks for review lifecycle
(`irx:leadreviewopen:<hash>`, `irx:leadreviewlock:<id>`, 30 s expiry) in
`server/acquisition.js`; `submitReview`/`reviewDecide`/`markReviewUsed` now
serialize and a rejected review cannot be marked approved; callers handle
in-flight/storage responses. `server/sourcefetch.js` fails closed on malformed
IPv6 input and keeps the pin timeout active over the response body. New
synthetic tests cover simultaneous review opening, simultaneous decisions,
rejected-review preservation and database read failure.

**Build Verified.** `publish_preview` rebuilt the Dockerfile and published
`https://bazaar-export-8a2u--preview.freemilk.app`; Dockerfile RUN checks
completed.

**Test Verified.** Synthetic `selftest` and `http-test` assertions passed in the
Docker build. No real source request was made.

**Runtime Verified (safe reads only).** After the rebuild, `/api/health` returned
200 with `storage:"postgres"`, `version:31`, `auth:true`, `pool:true`,
`owner:true`, `trade:true`, `ownerIndexes 5/5`; signed-out
`GET /api/acquisition?sources=1` returned 401 `sign in first`; signed-out POSTs
to `/api/acquisition`, `/api/parties` and `/api/reset` returned 401 and wrote
nothing (`writes:0`).

**Browser Verified (sign-in gate only).** `/irx-command.html` at 430×932 and
1280×800 showed the owner sign-in gate (one password field and sign-in button);
`scrollWidth` was 430 and 1280, so there was no horizontal overflow. The
Discovery panel behind the owner session was not opened and remains **Browser
Not Verified**.

**Persistence Verified.** Not run on real Postgres; synthetic `meta` checks only.
Real persistence needs an authenticated owner/test-account session.

**Still open / Owner Required.** Owner sign-in for the Discovery panel browser
check at 430/1280 px; owner approval of exactly one free source (recommended
GLEIF); one bounded probe of at most five candidates; manager candidate review
and decision; two-account isolation/ID-access checks; finance/reward test-data
paths; real Postgres restart persistence; real production DNS-rebinding and
database-failure proofs; and any real source collection or company registration.
No source activation is authorized by this continuation. P5 stays closed.



## 10. Round 35 — Discovery panel workflow and GLEIF readiness

**Done (uncommitted).** `irx-command.html` Discovery panel: summary chips,
quota left, candidate-to-lead prefill, quick review/lead/source form fill, and a
posting lock disabling Discovery forms while a request is in flight.
`server/sourcefetch.js`: GLEIF completion extraction accepts an array-shaped
`relationships["lei-records"].data` and keeps the five-candidate ceiling.
`tools/selftest.js`: synthetic check added for that shape and five-candidate
limit. Docs updated.

**Build Verified / Test Verified:** `publish_preview` rebuilt the Dockerfile;
Dockerfile RUN checks passed. **Browser Verified:** Discovery panel behind the
owner session remains not verified. **Runtime/Persistence:** no new real fetch,
source approval, company registration or real Postgres restart test was run.
Next: owner signs in, reviews the Discovery panel at 430/1280, approves one free
source (recommended GLEIF) and runs one bounded probe of at most five candidates.
