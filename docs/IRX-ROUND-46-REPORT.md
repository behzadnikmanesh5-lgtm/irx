# IRX — ROUND 46: PRODUCT LISTINGS, MY LISTS, THE HOMEPAGE MODEL SECTION, AND THE OUTBOX PROVED ACROSS A RESTART — REPORT

Branch: `stage-b/verify`. Code and tests: commit `f992c4f`; the portal case-table
marker and its browser check: `13370e8`; the documentation commit is the one under
this file. Nothing was merged to `main`; no Deploy, no Preview publish, no real
migration, no Secret change, no cost, no real message or payment; Acquisition
stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with
its number), **Postgres** (executed against the disposable PostgreSQL 16.16 in
CI), **Browser/Chrome** or **Browser/Firefox** (executed in the real engine in
CI, with the measured viewport), **Code** (read in the tree, not executed), or
**Owner** (needs the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50502931292`, job `155830059427` — success, 1m 19s, Node v22.24.0** on commit
`13370e8` (run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50502931292).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test` (with the two new model-section checks), `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (with the round-46 listing and My Lists checks) | passed, exit 0 | Run |
| `store-test` | passed, exit 0 | Run |
| `http-test` (with the new `round46Test`) | passed, exit 0 | Run |
| `stage-a-gap-test`, `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (one chain, a real restart, isolation, permissions, the outbox row, the listing and the saved list) | **51 checks passed** (was 45) | Postgres |
| `browser-test` | **197 checks passed** (was 195), Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800, the listings room included | Browser/Chrome |
| `firefox-test` | **51 checks passed** (was 49), Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846, the listings room included | Browser/Firefox |
| Artifact `browser-shots` | 18 files, 2,488,052 bytes, artifact ID `17315856902`, SHA256 `1cfd08ae4b0c48599c953c1eafebebec8633d9e48ccc7504574ca7f3491133f1` | Run |

The first run of this round (`50502449214`, job `155828568860`) failed only in the
Chrome suite: `portal/*: the path filter keeps the export case only` and `… domestic
case only` — the new listings tables in the portal's `#app` added rows to
`#app table tbody tr`. The buyer's case table is now marked `data-reqtable` and those
checks read the case rows from it; the check itself is unchanged. The second run was
green (the Run above).

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. Product listings — a supplier's product list, its flow, its stats and its rank

`server/listings.js` (new), `/api/listings` in `server/index.js`, the `listings` room
in `irx-command.html`, the listings panel in `irx-portal.html`. Every record is one
JSON row in the `meta` table (`irx:listing:<id>`), written whole with its audit line
in one transaction — no new column, no DDL (**Postgres** `stage-b-pg-flow-test`);
the process-only copy keeps its audit line on the same trail the owner's audit page
reads (run `http-test` `round46Test`).

- **Fields:** product, country, category, trade path (`domestic`, `export`, `import`,
  `service` — the four keys of `content.js`), description, MOQ, unit, specifications,
  conditions and the delivery levels of `costing.deliveryLevels` (a level outside the
  Incoterms list is refused). A listing without its product, its country or a valid
  trade path is refused 400 (**Run** `round46Test`).
- **Flow:** `draft → published → archived` and back to draft; publishing is the only
  way into the catalogue (sets `publishedAt`), a second publish is a conflict 409, an
  archived listing takes no update (409) until it is back in draft, and an archived
  listing is out of the catalogue until it is published again (all **Run**
  `round46Test`, **Run** `selftest`, **Run** `stage-b-pg-flow-test`).
- **Who may change it:** the account that made the listing, or a company role with
  `records:all`; another supplier account is refused the draft and the publish (403,
  `permission:"records:own"`) and its own draft stays out of the catalogue while the
  owner reads it (**Run** `round46Test`, **Run** `selftest`).
- **The public view is an allow-list:** no `ownerId`, no `supplierId`; the description
  is shown with the e-mail, phone, link, handle and QR ways to reach the supplier
  taken out (`showcase.redact`), and the flags found are kept for the owner (**Run**
  `round46Test`: the e-mail in the description is not in the customer's read and is
  flagged in the owner's; **Run** `selftest`).
- **Stats:** one view is counted when another account reads a published listing, once
  per account per day (a `seen` map bounded to 200 accounts), and the listing's own
  reads add none; an inquiry is the customer's message kept with its time and words,
  counted, the same `requestId` twice is one inquiry, the listing's own account is
  refused an inquiry on it (400). The owner (and the company roles) read the counts
  and the inquiry log (**Run** `round46Test`, **Run** `selftest`).
- **Search, filters and rank:** `GET /api/listings` searches `q` over the redacted
  words and the listing's fields, filters by country, category, trade path and status,
  and orders the catalogue by `rankOf` — computed on every read from the real signals
  (freshness of the publish up to 30 days, completeness of the seven fields × 4, views
  and inquiries) — with `rankNote` saying there is no paid place in the catalogue. The
  complete fresh listing with an inquiry ranks above a bare one (**Run**
  `round46Test`, **Run** `selftest`).
- **Persistence after a restart:** the listing and its saved list read back after a
  real process restart as `published` and resolved in the item; the two rows are rows
  of `meta` in the database and their audit lines are still in the trail (**Postgres**
  `stage-b-pg-flow-test`, 51 checks, job `155830059427`).
- **UI:** the command room `listings` (search, table with status, rank, views /
  inquiries, create form with specifications and levels, publish / archive / draft
  form, inquiry form, My Lists) renders in Chrome (phone and desktop) and Firefox with
  no horizontal overflow (**Browser/Chrome**, **Browser/Firefox**); the portal panel
  shows the published listings with their path label, MOQ, rank and counts, an inquiry
  form, and My Lists (**Run** `http-test`, **Code** page read).

## 3. My Lists — a customer's own saved lists

`irx:mylist:<id>` in `meta`: create (one name per account), rename, add a published
listing (the same listing twice is one item; a missing or unpublished listing is
refused 404; up to 100 items), remove an item (404 when not in the list), delete (the
row is removed and its audit line appended). Only the account that made a list reads
or changes it; another customer is refused it (403) and sees none of its own; a deleted
list is not read (404); an item whose listing left the catalogue is shown
`available:false`, not silently dropped (**Run** `http-test` `round46Test`, **Run**
`selftest`, **Postgres** `stage-b-pg-flow-test`: the saved list and its one item read
back after the restart). The portal's “My Lists” panel and the command room's My Lists
block are the UI (**Browser/Chrome**, **Browser/Firefox** rooms; **Code** portal read).

## 4. The homepage — the model and its limits of responsibility

`index.html` gains a `#model` section (“How IRX works — the model, the rules, and what
we do not promise”), linked from the header and footer navigation:

- what IRX is — and what it is not: an independent sourcing and trade representation
  house; **not the owner or the seller of the goods**; no warehouse of its own;
- who is responsible: the written offer names the supplier, the delivery term and the
  parties; the supplier delivers; IRX introduces, inspects and follows the file;
- what IRX does not promise: **it does not guarantee the performance of a third
  party**; every price is quoted on request and valid for the period the written offer
  names; the final terms of an order are **the contract its parties sign**;
- the rules of a case: the four trade paths, privacy until introduction, every step
  recorded; and how IRX is paid (its service and commission, no hidden margin).

Checked by `site-test` (the words read with their spacing made one, so a line break is
not a different sentence) — **Run**. It is a plain description, not the final legal
text: the legal review and the final wording remain the owner's (G50, row 236).

## 5. Pilot Readiness (reading of this process and its database)

- **Required — 6 of 6 pass on PostgreSQL (migrations 001–005, after the restart;
  asserted in `stage-b-pg-test` and `stage-b-pg-flow-test`):** `storage`,
  `tradeTables`, `ownerColumns`, `ownerIndexes`, `signIn`, `auditTrail`. `ready:true`.
- **Advisory — 4:**
  1. `outboxDurable` — **proved on PostgreSQL**: a queued row written before the
     restart reads back from the database after it (`durable:true`,
     `storage:"postgres"`), a relay with no channel configured reports
     `waiting>=1, sent:0` and makes no attempt (attempts still 0, the row still
     queued), and the readiness check itself is `ok:true` after the restart
     (**Postgres** `stage-b-pg-flow-test`). Its note now names `DATABASE_URL` (with
     the trade tables of the migrations) as what makes the outbox durable — on a host
     without a database it stays false, and that is said plainly.
  2. `secondFactor` — needs `OWNER_MFA_SECRET` (Owner). The identity suites exercise a
     second factor with a test secret for a manager account, not the owner's.
  3. `backupSigning` — needs `BACKUP_SIGNING_KEY` (Owner).
  4. `restoreSeparate` — needs `DATABASE_URL_DEV` (Owner) beside a live string.

## 6. The 321-item table of record (final counts, updated in round 46)

`docs/IRX-ROUND-43-RECONCILIATION-321.md`: ten rows changed — **12, 13, 227, 228**
(homepage model and responsibility), **133** (trade path on every listing),
**137** (supplier listings), **138** and **190** (My Lists), **139** (view and inquiry
stats), **140** (display rank); rows **131, 132, 136** kept partial with stronger
evidence; 311 rows unchanged.

| Status | Rows | Share |
|---|---|---|
| Complete | **201** | **62.6 %** |
| Partial | **103** | **32.1 %** |
| Not done | **14** | **4.4 %** |
| Owner decision | **3** | **0.9 %** |
| **Total** | **321** | **100.0 %** |

Method unchanged: denominator 321; every item one status; the count taken from the
321-row table itself; percentage = rows ÷ 321, one decimal.

## 7. What remains

**Feasible technical work not done:**
- Static public catalogue/search (rows 131, 132, 136): the generated catalogue pages
  still have no text search or category filter, and the supplier intake projection
  still has no structured MOQ field (the listings have them; the static pages do not).
- Market/ecosystem site sections (16–22, 27–29), the items listed in the round-45
  report §7 that still need a product or design decision, a key, or a later round.
- The items of the 321 table that remain not done (14): 20 (domestic/export display
  on the static site), 30 and 215 (country visual identity — owner approval), 46
  (confidentiality policy and contractual protection in documents — legal text),
  141, 142, 240 (homepage and shipping banners), 144, 242, 243 (representative
  marketing), 145 (multilateral clearing), 177 (live translator in meetings), 214
  (country selection driving settings/appearance).

**Tests not run (environment limits):**
- Safari desktop (WebKit) and WebKit desktop; Firefox on a real device; Android; a
  real iOS device.
- Backup and restore against the owner's real Dev branch (needs `DATABASE_URL_DEV`
  and the signing key) — the suite ran on two disposable databases beside the test one.
- Preview publish / the 404 check (needs the owner's permission).
- Acquisition real collection stayed paused (OD-16/OD-19).

**Code-inspected only (no executed test for this part):** the portal panel markup and
wiring (`listingsBlock`, `myListsBlock`, `wireListings`) are checked by string tests
(`selftest`) and by the page loading in the portal browser scenario, not by a browser
click of the listings panel; the listings room is executed in Chrome and Firefox for
rendering (forms, no overflow), its actions are executed over HTTP and PostgreSQL.

## 8. Decisions, keys and permissions needed from the owner (exactly)

1. **Owner keys:** `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`
   (advisory `secondFactor`), `DATABASE_URL_DEV` (advisory `restoreSeparate` and the
   real backup/restore), `BACKUP_SIGNING_KEY` (advisory `backupSigning`),
   `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`,
   `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY`.
2. **Publishing:** permission to publish the Preview and to Merge to `main`. No
   Deploy, no real migration, no Secret change were done.
3. **Business/legal (unchanged):** 25 % vs 30 % reward cap (OD-02), official sanctions
   source and its legal confirmation (M-66, 1.14), the contract's final legal text
   (2.12; the homepage model section is a plain description, not that text), the live
   market data source and licence (M-70/M-71), the representative agreement and
   payment policy (OD-14/OD-15), the minimum margin, the one-or-two-interfaces decision
   (M-87), and the anonymous negotiation room with its authority levels (M-55, M-78).
4. **Acquisition** stays paused until the owner restarts it.

## 9. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret
  change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is
  from the job log named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
