# IRX Market Intelligence — Phase 1 Readiness (after `70ff38e`)

**Recommendation: Migration 003 is safe to submit for manager approval, with three
conditions** (one Dev run in order 001 → 002 → 003; a signed backup before it; the
accepted policy that an older backup leaves the market tables empty). It is **not** executed,
nothing is connected, and **Main is `e57fe8a`** (unchanged).

## 1. Phase 0 verification findings

| Checked | Result |
|---|---|
| Five Phase 0 documents vs `server/market.js` | consistent, except one gap (below) |
| Source registry: paid / no-licence / no-adapter inactive with the reason | PASS (tested) |
| Record validation: product, positive value, currency, unit, source, dates | PASS |
| Five classes distinct, never mixed | PASS |
| Public/private visibility | PASS (now a table, 22 tests) |
| Supplier identity protection | PASS (projection returns "Supplier A") |
| Expiry and unavailable behaviour | PASS |
| Idempotent ingestion | PASS |
| Comparability (class, currency, unit, grade) | PASS |
| Analysis with citations only | PASS |
| Landed cost: unknown, double count, air divisor | PASS |
| Quote/Auction boundaries | preserved; no market module touches them |

**Real gap found and fixed:** the architecture and roadmap said "a reference older than a day
is stale", but the code only used `validUntil`, so a two-day-old reference was still
"current". `MAX_AGE` now enforces it per class (reference 1 day, indication 7 days, estimate
30 days, quote by its own validity, transaction never) — 2 new tests.

**Contradiction reported, not changed:** `USE.SUPPLIER_INDICATIVE_PRICE.comparable = false`,
while `quote.compare` ranks quotes. They are different objects (a market indication is not a
quote); the boundary is documented in the integration map. No code change.

## 2. Visibility matrix (implemented, not just written)

`market.allowed(class, role)` and `market.project(record, role, {sameRequest})`:

| Class | Public | Registered buyer | Manager | Operations |
|---|---|---|---|---|
| `GLOBAL_REFERENCE_PRICE` | value, unit, source, dates | same | same | same |
| `SUPPLIER_INDICATIVE_PRICE` | **nothing** | **nothing** | value + supplier | value + supplier |
| `VERIFIED_SUPPLIER_QUOTE` | **nothing** | **own request only**, supplier = "Supplier A" | everything | everything |
| `CONFIRMED_TRANSACTION_PRICE` | **nothing** | **nothing** | everything | everything |
| `IRX_ESTIMATED_PRICE` | **nothing** | own request only, labelled estimated | everything | value, no supplier |

Never exposed to any role but the owner/ops: `supplierRef`, contact, private quote terms.
Aggregation is allowed only for counts (a number of records), never for a price that would
re-identify one supplier. Publication of a class requires its verification: a global reference
needs an active source; a quote needs its validity.

## 3. Migration 003 — proposed, NOT EXECUTED

`docs/migrations/003-market.sql`: six tables (`market_sources`, `market_prices`,
`market_price_versions`, `market_analysis`, `market_alerts`, `market_ingest_log`), additive,
one transaction, every statement `if not exists`, no drop/delete/truncate.

- Unique index on `record_key` = one reading once.
- `market_prices` points at `suppliers`, `requests`, `market_sources` by real keys; no copy of a
  product, quote, RFQ or deal.
- `market_alerts.user_id` → `users` (001), so a watchlist needs an account (RBAC).
- `market_analysis.cited` is jsonb of record ids — an analysis without them is refused by rule.
- `tools/migration-check.js` now checks all three files: primary key, foreign keys, no
  destructive statement, one transaction each, and the backup list is the same set.

## 4. Backup and restore compatibility

| Check | Result |
|---|---|
| Order and dependency | 003 depends on 001 (`suppliers`, `requests`, `users`) and on nothing in 002 |
| Backup inventory | `OPTIONAL` now carries the six market tables → `tablesFor` reads them only when they exist |
| Backup of a database without 003 | unchanged; the six tables are skipped, not read as empty |
| Validation | a file with a market table is checked row by row; a file without it is still valid |
| Restore into a database with 003 but a file from before it | the six tables keep their rows (nothing is deleted), **no market price is restored** — documented policy |
| Restore and audit | `audit_event` is never rewritten by a restore (still true) |
| Unsafe full-table rollback | not reintroduced; `IRX_DB_READONLY=1` remains the safe stop |
| Signed files | a backup without a key or with a bad signature is refused (Fail-Closed) |
| **Real isolated restore** | **still NOT TESTED** — needs the Dev string; this is the remaining blocker |

## 5. API contracts (Phase 1)

Detailed in `docs/IRX-MARKET-API-CONTRACTS.md`; all routes read `market.js` rules and the
existing session/CSRF. Phase 1 adds: `GET /api/market/sources` (owner), `POST
/api/market/sources` (owner + CSRF), `GET /api/market/prices` (owner, filters, paging 50),
`POST /api/market/prices` (owner + CSRF, idempotent on `record_key`), `GET
/api/market/history`, `GET /api/market/public?product=` (public, global class only),
`POST /api/market/landed-cost`, `POST /api/market/analysis` (citations required).
Rate limits: public 60/min per address, owner writes 120/min (existing ceiling).

## 6. Data source and adapter readiness register

| Candidate | Type | Products | Licence / cost | Status |
|---|---|---|---|---|
| Exchange or government publication (to be named by the owner) | exchange/government | metals, energy, agri | redistribution depends on the source | **no adapter**, inactive |
| An association's published index | association | agri, fertilizers | usually free to read, not to republish | **no adapter**, inactive |
| Supplier's own quote (from IRX suppliers) | supplier | all | IRX's own data | active by rule, private class |
| IRX estimate from recorded quotes | irx | all | IRX's own working figure | active by rule, labelled |
| A paid market data provider | marketplace | all | paid, monthly | **inactive**, needs approval + cost |

No source is connected; every product's live reference is `unavailable` until an adapter for a
permitted source exists.

## 7. Phase 1 plan (after approval)

1. Run 001 → 002 → 003 on Dev, in one transaction each; verify with the checker and a count.
2. Write one adapter (a free, legally usable source) with a fetch log and idempotent ingest.
3. Read-only market APIs + the public page for the global class only.
4. History and charts from stored records, with gaps shown as gaps.
5. Alerts (needs an account) and the analysis route (needs a model key).

## 8. Blockers that need the manager

| # | Blocker | Exact decision |
|---|---|---|
| 1 | Migration 003 | approve the file (after a Dev run of 001 → 002 → 003) |
| 2 | Dev connection string | set `DATABASE_URL_DEV` for the isolated run |
| 3 | Backup signing key | set `BACKUP_SIGNING_KEY` (32+ chars) |
| 4 | A data source and its licence | name the source; approve paid if any |
| 5 | Public market pages | approve publishing the public class |
| 6 | Model key | `ANTHROPIC_API_KEY` or `AI_API_KEY` |

## 9. Test classification (honest)

Build/unit: 56 market-related tests (32 Phase 0 + 22 visibility + 2 staleness). Migration
validation: `tools/migration-check.js` (three files, static text). **No** database integration
test, **no** live-source test, **no** isolated restore test has run — all three remain BLOCKED,
and none is claimed as passed.
