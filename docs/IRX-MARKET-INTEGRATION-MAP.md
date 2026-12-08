# IRX Market Intelligence — Integration Map (Phase 0)

One data owner per domain; every other module reads through that owner and keeps no second
copy. This map is the contract between modules, not a new system.

## 1. Data owners

| Domain | Authoritative owner | Everyone else |
|---|---|---|
| Product identity and specification | RFQ / catalogue (`content.js`, RFQ record) | reads by product key |
| Supplier identity, contact, private quote | supplier file (`showcase.js`, session-only) | never reads the private fields |
| Price number | price record (`server/market.js`) | reads the record, never its own copy |
| FX rate and unit conversion | `server/quote.js` → `convert` (rate + date) | uses it |
| Quote terms and validity | `server/quote.js` | uses it |
| Auction competition | `server/auction.js` | uses it |
| Deal, documents, logistics, commission | migration 001 tables | uses them |
| Model access and cost | `server/ai.js` | uses it |
| Lead source and attribution | CRM (lead record) | reads the source |
| Visits, RFQ counts, funnel | growth analytics (`server/ai.js` → `funnel`) | reads the numbers |

## 2. Integration points (what crosses, in which direction)

| From → To | What crosses | Server-side check |
|---|---|---|
| Market Data → Quote Engine | a public reference price for context (never as a supplier price) | classification is `GLOBAL_REFERENCE_PRICE` |
| Quote Engine → Market Data | a verified quote as a record of its own class | supplier reference + validity present |
| Market Data → AI Gateway | records to summarise, with their ids | `analysis` refuses a text with no citation |
| Market Data → Freight & Landed Cost | cost lines and their currency | unknown stays unknown; no double count |
| Freight & Landed Cost → Quote Engine | the landed total for a buyer's comparison | same base currency, same incoterm |
| Market → RFQ | a product and a market note in the form | the RFQ keeps its own product requirement |
| Market → Auction | a product on a real RFQ before an auction starts | auction needs `rfqId` |
| Market → CRM | a lead created from a market page | source is recorded, else `unattributed` |
| Market → Growth | visits and RFQ counts | no fabricated impressions |
| Market → Public site | only the public class and its labels | `publicView` filter |

## 3. Rules that hold across every point

1. No module writes another module's authoritative field.
2. A price travels with its class, source, currency, unit and dates.
3. A quote is private; a market reference is public; the two are never merged.
4. A missing value crosses as `null` with a reason, never as 0.
5. Every crossing is idempotent on its own key (record key, request key, rule key).
6. Every crossing is auditable once the migration runs (`audit_event`).
7. A crossing that needs a human decision stops and waits — it is not auto-approved.

## 4. What already works together (evidence)

| Pair | Evidence |
|---|---|
| Quote ↔ Auction | both use the same comparability rules and recorded-rate rule (build tests) |
| Quote ↔ AI Gateway | `cost`/`route` tested; a market analysis needs a cited record |
| RFQ ↔ Supplier ↔ Showcase | public intake, queue, approval, public projection (build tests) |
| Report ↔ records | counted from the same document, cross-checked against `/api/state` |
| Backup ↔ schema | `tools/migration-check.js` compares migration files with the backup table list |

## 5. What cannot be joined yet

| Join | Blocked by |
|---|---|
| Market pages on the public site | migration 003 + a publishing decision |
| Watchlists and alerts for buyers | accounts (RBAC) — migration |
| Stored price history | migration 003 |
| Landed cost stored with a deal | migration 001 |
| AI summaries with a real model | model key (manager) |
