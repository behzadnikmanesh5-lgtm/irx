# IRX Market Intelligence — Implementation Roadmap (Phase 0 → 5)

Order follows risk and dependency: rules and checks first, then storage (approval), then the
public surface. A phase is not "done" because code exists; it is done when its acceptance
test passes with evidence.

## Phase 0 — Architecture and gap analysis (this phase)

| Work | Status |
|---|---|
| Inspect repository, matrix, existing modules | DONE |
| Price record model, five classes, source registry, verdicts | DONE (`server/market.js`) |
| Public projection with no supplier field | DONE (tested) |
| Idempotent ingestion by record key | DONE (tested) |
| Comparability across classes and units | DONE (tested) |
| Analysis requires citations | DONE (tested) |
| Landed cost: unknown never zero, no double count, air divisor | DONE (tested) |
| Five Phase 0 documents | DONE |
| Matrix rows MI-01..MI-15 | DONE |

**Acceptance:** the build runs 32 market tests and publishes. **Evidence:** `tools/selftest.js`.

## Phase 1 — Core market data foundation (needs migration 003)

Tables: `market_sources`, `market_prices`, `market_price_versions`, `market_alerts`,
`market_ingest_log`. Read-only market APIs. An adapter for one free, legally usable source.
Freshness job. **Blocked by:** migration approval + a chosen source + (if paid) manager
approval. **Acceptance:** one real reading stored, re-fetched idempotently, shown with source
and date; a second fetch changes nothing.

## Phase 2 — Market interface (needs Phase 1 + a publishing decision)

Price board, search, history, charts, source and verification labels, bilingual responsive
pages. **Blocked by:** Phase 1 and an approved public-page design (the approved visual
identity is kept). **Acceptance:** a public page shows only the public class, with its source
and time, and an honest empty state for a product with no record.

## Phase 3 — Iran export pricing (coordinate with the delivered Verified Quote work)

Supplier quotes as records of the `VERIFIED_SUPPLIER_QUOTE` class, matched on product, grade,
quantity, packing, incoterm and destination — reusing `server/quote.js`, **not duplicating
it**. **Acceptance:** a supplier's quote is private, compared only on the same basis, and
never shown as a market price.

## Phase 4 — AI, alerts and landed cost

Summaries with citations through `server/ai.js`; alert rules evaluated on stored records;
landed cost fed by real freight quotes. **Blocked by:** a model key and Phase 1 storage.
**Acceptance:** an alert fires once per crossing; a summary names its records; a landed total
with an unknown line has no number.

## Phase 5 — Trade and growth integration

RFQ conversion from market pages, watchlists, supplier matching, auction link, SEO pages with
real history only, analytics tied to the existing funnel. **Blocked by:** RBAC and Phase 2.

## Blockers and the exact decision needed

| # | Blocker | Exact decision |
|---|---|---|
| 1 | Migration 003 (market tables) | owner approves the additive migration |
| 2 | A price source | owner names a source and its licence (paid = approval) |
| 3 | Public market pages | owner approves publishing market pages |
| 4 | Model key | `ANTHROPIC_API_KEY` or `AI_API_KEY` in the key card |
| 5 | Accounts for watchlists | RBAC (migration 001) |
| 6 | Search Console data | owner access to Google |

## Not claimed

No source is connected, no price is recorded or shown, no page is published, no alert is sent,
and no migration is run. The only proven part is the rule set, and it says so by test.
