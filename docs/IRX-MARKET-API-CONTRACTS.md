# IRX Market Intelligence — API Contracts (Phase 0)

Nothing here is served yet: these are the contracts the routes will follow the day the price
store exists (migration 003, approval). The rules behind them are already tested
(`server/market.js`, `tools/selftest.js`). Every route is owner-only unless it says
`public`.

## 1. Sources — `GET /api/market/sources`

Owner. Returns the registry: `{ok, sources: [{id, name, type, products, frequency, adapter,
active, inactiveWhy, reliability}]}`. An inactive source is returned with its reason; it is
never called.

`POST /api/market/sources` (owner + CSRF): `{name, type, url, products, frequency,
adapter, paid, redistributable, reliability}` → `200 {ok, record}` or `400 {ok:false,error}`.

## 2. Price records — `GET /api/market/prices?product=&grade=&market=&from=&to=`

Owner. Returns records of every class the role may see. Never a supplier identity.

`POST /api/market/prices` (owner + CSRF): a full record. Validation is exactly
`market.record()`: product, class of five, positive value, currency, unit, source,
publication and fetch time; a verified quote adds `supplierRef` and `validUntil` → `200
{ok, record, repeated}`; a repeat (same key) is `200 {repeated:true}` and writes nothing.

`GET /api/market/public?product=` — **public**. Only `GLOBAL_REFERENCE_PRICE`, with source
id, publication and fetch time, `label` (`current`/`expired`) — or
`{available:false, why}` when there is no record. No supplier field, no quote, no estimate.

## 3. History — `GET /api/market/history?product=&period=day|week|month`

Owner. `{ok, points:[{at, value, currency, unit, class, source, expired}], gaps:[{from,to}]}`.
A period without records is a **gap**, never interpolated. `confidence` and `source` travel
with each point.

## 4. Landed cost — `POST /api/market/landed-cost` (owner + CSRF)

Body: `{price, currency, freight, insurance, inland, handling, customs, port, documents,
included:[], mode, actualWeight, volumeCm3, divisor, ratePerKg}` →
`{ok, total, complete, unknown, currency}`. An unknown line keeps `total: null` with the line
named; an included line is not added twice; air uses the greater of actual and volumetric
weight with the carrier divisor, and without a divisor it stays unknown.

Reuses the same currency rule as `quote.convert` (a rate with its date) — no rate, no number.

## 5. Alerts — `GET/POST /api/market/alerts` (owner + CSRF)

`{product, condition: "above"|"below"|"change"|"volatility", value, period}` → a rule; the
worker evaluates it against stored records only. One notification per rule per crossing
(idempotency key = rule + record id); no duplicate sends; a send happens only through a
connected channel and with the owner's approval.

## 6. Analysis — `POST /api/market/analysis` (owner + CSRF)

Body: `{text, cited:[recordIds], lang: "fa"|"en", commercial: bool}` →
`{ok, text, cited, binding:false, needsApproval}`. An analysis with no cited record is
`400`. The model is asked through `server/ai.js` (route + budget); with no key the answer is
`503 {reason:"no model key"}` and the local rules answer instead.

## 7. Integration contract summary

| Consumer | Reads | Writes | Never |
|---|---|---|---|
| RFQ engine | a public reference for context | its own RFQ | a price record |
| Quote engine | recorded FX rates | its own quotes | a market price |
| Auction | nothing market | its own bids | a market price |
| CRM | a product's public reference | lead source | a price record |
| Growth analytics | visit/RFQ counts | attribution | a market price |
| Public site | public market pages | nothing | any private record |

Every response is JSON, `no-store`, UTF-8; every refusal is `{ok:false, error|why}` with a
sentence an owner can act on, and no key, host or supplier detail in it.
