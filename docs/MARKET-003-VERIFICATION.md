# Migration 003 — Verification Report (no execution)

**Recommendation: ready to request manager approval for a Dev execution**, with two approvals
and one accepted policy. It is **not** executed, nothing is connected, `main` is `e57fe8a`.
Every claim below is either a static review of files or a build test; no database test, no live
source and no restore has run.

## 1. SQL review findings (`docs/migrations/003-market.sql`)

| Finding | Detail | Verdict |
|---|---|---|
| Dependency | 003 needs `requests` and `users` (both created in 001) and `suppliers` (existing). It needs nothing from 002. | order 001 → 002 → 003 is correct |
| Additive only | every statement is `create table/index if not exists`; no drop, delete, truncate, no `alter` of an existing row | PASS (checker) |
| Transaction | one `begin … commit` per file | PASS (checker) |
| Primary keys | `market_sources`, `market_prices`, `market_price_versions`, `market_analysis`, `market_alerts` = text pk; `market_ingest_log` = bigserial | PASS |
| Foreign keys | prices → sources(RESTRICT), suppliers(SET NULL), requests(SET NULL); versions → prices; alerts → users | PASS (checker) |
| Idempotency | `market_prices.record_key` unique; `market_price_versions (price_id, version)` unique | PASS |
| Alert duplicates | **gap found**: no unique rule per user/product/condition → a second identical rule would notify twice. Fixed with `market_alerts_once` unique index. | PASS after fix |
| Source deletion | `ON DELETE RESTRICT`: a source with prices cannot be deleted. Documented, not a defect. | accepted |
| Supplier deletion | `SET NULL` on a price: the number stays, the link to the supplier goes. Documented. | accepted |
| Public exposure | no `SELECT *` view is created; the projection is in `server/market.js` (`project`), so a public response cannot carry `supplier_id` | PASS (22 tests) |
| Sensitive columns | `supplier_id`, `request_id`, `source_ref` are columns a public query must never select — documented in the API contracts | documented |

**Exact diff:** 003 adds six tables and no change to any existing table (unlike 001, which adds
three columns to seventeen tables). It is therefore the safest of the three to review: nothing
existing is altered.

## 2. Isolated Dev test plan (BLOCKED — needs the Dev string)

| Step | Exact command | Expected |
|---|---|---|
| 0 | `GET /api/backup/status` on Dev | `separate:true`, `dev.ping:true`, `signing.ok:true` |
| 1 | run 001 on Dev | 17 tables get three columns; `schema_version = 2` |
| 2 | run 002 | 7 auction tables exist |
| 3 | run 003 | 6 market tables exist |
| 4 | run 003 again | no error, no change (idempotent) |
| 5 | count rows before/after | identical; nothing rewritten |
| 6 | `select count(*) from market_prices` | 0, and an insert with a duplicate `record_key` fails |

**Status: BLOCKED.** `DATABASE_URL_DEV` holds a value that is not a connection string
(`looks:"not-a-string"`, `dev.ping:false`), so step 0 cannot pass yet. This is the only reason
the Dev sequence has not run, and it is not reported as passing.

## 3. Signed backup and signature (BLOCKED — needs the key)

`BACKUP_SIGNING_KEY` is **not entered**. The signing rules are proven in the build (16 tests:
a signed file accepted, a hand-edited file with a fresh checksum refused by signature, another
key refused, no signature refused as read-only, no key closed). A **real** signed backup of the
live database has not been made, because without the key the route answers `409` by design.
**Status: BLOCKED** (needs the key in the key card, never in the chat).

## 4. Isolated restore (BLOCKED — needs the Dev string + the key)

The older-backup policy is documented and its rule is reviewed: `restore` writes only the
tables the database has, so a file from before 003 leaves the six market tables **empty** (their
rows are not deleted, but nothing is restored into them) — no price is invented to fill them.

**Defect found and fixed by static review:** `restore()` cleared and wrote each table in one
loop, in insert order, so it would clear a parent before its child and stop on its own foreign
key. It now clears in **reverse** order and writes in **forward** order
(`backup.orderForRestore`, 3 tests). This affects every restore, not only 003 — a real bug
that would have blocked the first Dev restore.

**Status: BLOCKED.** No restore has run; it is not claimed as passing.

## 5. Migration checker (`tools/migration-check.js`)

| Check | Result |
|---|---|
| Reads 001, 002, 003 | PASS (build) |
| Every existing table gets the three columns | PASS |
| Every created table has a primary key | PASS |
| Every foreign key points at a real table | PASS |
| No drop / delete / truncate | PASS |
| One transaction per file | PASS |
| Backup list = migration list (optional tables) | PASS |
| Fails closed on a schema/backup mismatch | PASS (build fails the publish) |
| Signs / un signed backup handling | proven in `backup.validate` tests (16) |

## 6. Reconciliation with MI-16..MI-26

| Row | Before | Now |
|---|---|---|
| MI-16..MI-19 (visibility, supplier identity, staleness) | TESTED | unchanged, still TESTED (22 + 2 tests) |
| MI-20 (003 proposal) | TESTED (text) | TESTED (text) + alert-unique fix |
| MI-21 (backup list) | TESTED (text) | TESTED (text) + restore-order fix |
| MI-22 (older backup) | PARTIAL | PARTIAL + documented policy |
| MI-23 (isolated restore) | BLOCKED | BLOCKED (Dev string) |
| MI-24..MI-26 | NOT IMPLEMENTED / BLOCKED | unchanged |

No completed work was duplicated: the 56 market tests and the quote/auction/backup tests from
earlier commits were not rewritten.

## 7. Remaining risks

1. `restore` order was wrong for every table pair with a foreign key — fixed, but **not yet
   exercised against a real database**.
2. `market_prices` can hold a price whose supplier link is gone (`SET NULL`) — a number with no
   supplier; the UI must show it as "source unknown", not as an anonymous supplier.
3. A source cannot be deleted while a price points at it (`RESTRICT`) — a cleanup needs a
   documented order (prices first, or `deleted_at`).
4. No alert worker exists; the unique rule prevents duplicate *rules*, not duplicate *sends*.
5. No live source, so every product's reference price is `unavailable`.

## 8. Required approvals and dependencies

| # | Needed | For |
|---|---|---|
| 1 | a real `DATABASE_URL_DEV` (key card) | steps 0–6 of the Dev sequence |
| 2 | `BACKUP_SIGNING_KEY` (32+ chars, key card) | a signed backup before the Dev run |
| 3 | explicit approval of 001 + 002 + 003 | the Dev run itself |
| 4 | accepted policy: an older backup leaves the market tables empty | restore expectations |

## 9. Recommendation

**Migration 003 is ready for a Dev execution once items 1–3 above are given.** It is additive,
touches no existing table, is checked against the code and the backup list in the build, and its
two static defects (alert uniqueness, restore order) are fixed. It is **not** ready for
production: that needs the Dev run, a real signed backup, and a restore evidence with counts —
none of which has happened, and none of which is claimed.
