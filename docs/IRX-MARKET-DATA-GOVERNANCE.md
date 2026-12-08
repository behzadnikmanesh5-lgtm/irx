# IRX Market Data — Governance

Every number on a board is a **record**, not a cell: if the record is not there, the board
says the data is unavailable. No value is invented, interpolated or copied to fill a gap.

## 1. The five price classes (never mixed)

| Class | Means | Public | Comparable | Binding |
|---|---|---|---|---|
| `GLOBAL_REFERENCE_PRICE` | a published market level (exchange, government, association) | yes | no | no |
| `SUPPLIER_INDICATIVE_PRICE` | one supplier's own indication, not an offer | no | no | no |
| `VERIFIED_SUPPLIER_QUOTE` | a real offer with a supplier reference and a validity | no | yes | no |
| `CONFIRMED_TRANSACTION_PRICE` | a price that was actually paid | no | yes | yes |
| `IRX_ESTIMATED_PRICE` | IRX's own working figure, labelled as such | no | no | no |

A screen may show two classes beside each other only with the class named on each number.
A price of one class is never presented as a price of another.

## 2. Required fields (refused when missing)

Product · value (positive) · currency · unit · source · publication date · fetch time.
A verified quote additionally needs a supplier reference and a validity. A record with any of
these missing is refused by `market.record()` and never displayed.

## 3. Freshness

- A record is **expired** when `now > validUntil`; an expired price is labelled expired and
  is never shown as current.
- A record is **stale** when its kind's own rule says so (a reference older than a day, a
  quote after its validity); the label says which.
- A fetch that fails is not a fresh record: the last good record keeps its own date and is
  labelled with it — never re-dated.

## 4. Source registry

Each source: name, type (exchange/government/association/supplier/marketplace/irx), URL,
products, frequency, history-from, adapter, licence, reliability, active.

A source is **inactive** (and never called) when it needs a paid account, when redistribution
is not allowed by its licence, or when no adapter exists. `market.source()` returns the exact
reason. No scraping of restricted sources, no bypassing access controls.

## 5. Duplicates and revisions

`market.ingest()` keys a reading on source + product + grade + class + currency + unit + value
+ publication date. The same reading twice is **one record** (`repeated: true`). A changed
price is a new version; `version` and `history` keep the earlier one.

## 6. Privacy and access

- Public: only `GLOBAL_REFERENCE_PRICE`, with source and dates, never a supplier.
- Private: indicative prices, verified quotes, transaction prices, estimates — under session and
  role.
- A supplier's identity, contact or private quote never appears in a public response, a report,
  a CSV, a log or an error message.
- `market.analysis()` refuses a text that cites no record: a market comment always names the
  records it used and is never binding.

## 7. Audit

Every creation, revision, verification and expiry writes an event with actor, role, time,
record id and result — no secret, no token, no raw IP. Audit lives in `audit_event` once the
migration runs; until then the rules reject an unverifiable record.

## 8. What is refused outright

A price without a source; a price without a date; a negative or zero price; an estimated value
presented as market; an interpolated gap presented as history; a supplier field in a public
response; a "connected" source with no adapter.
