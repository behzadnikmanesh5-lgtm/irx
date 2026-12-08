# IRX Market Intelligence — Architecture (Phase 0)

Status: **design + executable rules. No data source is connected, no price is shown and no
migration is run.** Rules that can be tested without a database live in `server/market.js`
and are proven by `tools/selftest.js` in the build.

## 1. What exists today (reused, not rebuilt)

| Component | Where | Status |
|---|---|---|
| Quote comparability (12 dimensions, recorded rates) | `server/quote.js` | TESTED in build |
| Auction rules (sealed/live/multi-round) | `server/auction.js` | TESTED (rules) |
| Model gateway and cost | `server/ai.js` | TESTED (routing) |
| Public site + 11 product pages, sitemap, robots | `tools/site-test.js` | TESTED |
| Public RFQ + supplier intake | `server/index.js` | TESTED |
| Owner report and CSV | `server/report.js` | TESTED |
| Supplier showcase with privacy projection | `server/showcase.js` | TESTED |
| Backup, signed, with the schema followed | `server/backup.js` | TESTED (unit) |

Market Intelligence adds **no second system**: it adds a price record model, a source
registry and four engines that read them.

## 2. Engines and boundaries

```
Global Market Data ──► Price Record Store ──► Price History & Analytics
        ▲                      │                        │
        │                      ▼                        ▼
   Source Registry      Iran Export Price        AI Market Intelligence
                              │                        │
                              ▼                        ▼
                    Freight & Landed Cost ◄──── Market Alerts
                              │
                              ▼
                    Trade Opportunity (RFQ → Offer → Auction → Deal)
```

| Engine | Owns | Reads | Never does |
|---|---|---|---|
| Global Market Data | sources, adapters, raw readings | adapters | publish a price |
| Iran Export Price | supplier quotes as records | quote engine | show a supplier to the public |
| Price History & Analytics | series, deltas, volatility | records | fill a gap with a made-up value |
| AI Market Intelligence | summaries, citations | records + `ai.js` | change a price or a deal |
| Freight & Landed Cost | cost lines | `quote.js` rates, logistics | count a cost twice |
| Market Alerts | rules, deliveries | records | send a message without approval |
| Trade Opportunity | the link to RFQ/auction/deal | all of the above | select a supplier by itself |

**Authoritative owner of each domain:** product identity — RFQ/catalogue; supplier identity —
supplier file (private); price numbers — the price record; commercial terms — the quote;
delivery — shipment. No engine keeps a second copy of another's data.

## 3. Price record (the one model)

Fields (see `server/market.js` → `record`): product, grade, value, currency, unit, market,
geography, sourceId, sourceRef, publishedAt, fetchedAt, validUntil, incoterm,
deliveryPlace, qtyRange, packing, supplierRef (never public), confidence, version,
history, key, stale, status.

**Five classifications, never mixed:** `GLOBAL_REFERENCE_PRICE`,
`SUPPLIER_INDICATIVE_PRICE`, `VERIFIED_SUPPLIER_QUOTE`, `CONFIRMED_TRANSACTION_PRICE`,
`IRX_ESTIMATED_PRICE`. Only the global reference is public; a verified quote requires a
supplier reference and a validity; a confirmed transaction is the only binding kind.

**Missing is missing:** a record without a source, a publication date, a fetch time, a
currency, a unit or a positive value is refused. A product without a record is shown as
`available: false` — never as 0.

## 4. Public surface

Market Overview, Commodity Price Board, Product Search & Watchlist, Price History and
Charts, Iran Export Price Intelligence (aggregated, anonymised), Market News and Events,
AI Market Analysis (with citations), Freight and Landed Cost, Market Alerts, Trade
Opportunities, RFQ entry points — bilingual, RTL/LTR, responsive, with source and update
labels, filters, honest empty states and **no supplier identity anywhere**.

## 5. What is blocked and why

| Item | Blocked by |
|---|---|
| Any live price | a source adapter + a licence (manager) |
| Stored records and history | migration 003 (new tables) — approval |
| Public pages for market data | the same migration + a publishing decision |
| Watchlists and alerts for buyers | accounts (RBAC) — migration |
| Search Console / traffic KPIs | owner access to Google |
| AI summaries with a real model | model key (manager) |

No price is claimed as verified while none is recorded, and no source is called
"connected" while no adapter runs.
