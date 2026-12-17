# IRX — FINAL PUBLIC LAUNCH ROADMAP

Ordered by dependency and commercial importance. Nothing here was built in this round; no migration,
deploy, commit, push, restore, secret or message was touched.

## Tier 1 — mandatory before the public launch

A stranger must be able to ask for a price, a supplier must be able to answer, and the owner must be able to
prove what happened. All of these are PASS today or need only a fix that does not change the schema.

| Order | Feature | Why it must be before launch | Proved when |
|---|---|---|---|
| 1 | PLT-03, PLT-01, PLT-02, PLT-07 | one data source, fail-closed settings, CSRF and the owner's report are the floor under everything | build green and `/api/health` shows `postgres` with `ownerIndexes 5/5` |
| 2 | ACC-01, ACC-02, ACC-03, ACC-04, ACC-05 | a real sign-in, revocable sessions, MFA scopes, roles and row ownership | account, sessions and roles read from Postgres after a restart |
| 3 | TRD-01, TRD-03, TRD-06, TRD-07 | a public RFQ becomes a case; an offer is compared; a duplicate is one record; a write is atomic | RFQ → offer → compare on the preview, and the row survives a restart |
| 4 | CST-01, CST-02, CST-03, CST-04, LOG-01 | a price that can be audited, in any currency, with the owner's commission | rate created, recovered after restart, then expired; cost line verified by a second person |
| 5 | TRD-04, TRD-05 | the road and the auction are the trade the buyer came for | a deal advanced through the road; an auction awarded with its reason |
| 6 | NET-01, NET-02 | a representative can bring a real opportunity and be paid for it | a representative recorded, a customer assigned, a commission set by the owner |
| 7 | COM-02, INT-01, INT-02 | no message lost, every change witnessed, numbers the owner can trust | outbox rows read back after a restart; audit line for each change |
| 8 | EXH-01, EXH-03 | the public exhibition is what a buyer sees first | an approved product visible without an account, with its real fields |
| 9 | EXH-06, PLT-06, PLT-05 | a member manages its own offer; the site reads in Persian and English, RTL and LTR; the dashboard fits a phone | a member edits its listing; both directions verified; dashboard in two screens |
| 10 | TRD-02 | one case engine, not two (today `request.js` and `ensureCase` duplicate it) | the actions route uses `request.js`; the build asserts one engine |

**Mandatory fixes inside Tier 1:** the duplicate case engine (TRD-02) and the bilingual words on the four
inner pages (PLT-06). Neither needs a migration.

## Tier 2 — essential for the IRX mission, after launch

| Order | Feature | Why it can wait | Depends on |
|---|---|---|---|
| 11 | MCH-01 matching engine | it creates the opportunity; the manual path works before it | EXH-03, LOG-02 |
| 12 | CRM-01 and CRM-02 | a person can be talked to before a 360 view exists | ACC-05 |
| 13 | LOG-02 and NET-04 | a supplier can already quote; its declared range can follow | LOG-01 |
| 14 | PAY-01 | the parties already agree their terms in the offer | TRD-03 |
| 15 | OPS-01 and INT-03 | approvals exist; a single register can consolidate them | ACC-04, INT-01 |
| 16 | SEC-01 | dangerous goods are refused; broader abuse detection can follow | INT-01 |
| 17 | EXH-02, EXH-04, EXH-05 | a catalogue exists; place, offers and ranking refine it | EXH-01, EXH-06 |

## Tier 3 — after the launch, without harm to the mission

| Order | Feature | Reason it waits |
|---|---|---|
| 18 | BAR-01 barter | needs matching and costing to value both sides |
| 19 | COM-04, MTG-01, MTG-02, MTG-03 | each needs a paid outside service (mail, a room, speech translation) |
| 20 | FIN-01, FIN-02, FIN-03 | subscription and payment are switched off by decision, and need a provider, a country and legal review |
| 21 | CRT-01, LEG-01 | the terms and the contract room need a lawyer's review before anything is published |
| 22 | NET-03 academy, MED-01 media library, MKT-01 advertising | value once there are members, products and traffic to serve |

## What needs the owner's authorization (and nothing else does)

| Item | What the owner must give | Then this is proved |
|---|---|---|
| ACC-06 row isolation | one real second account | one seller reads only its own company, refused for the other's row, both in the audit trail |
| PLT-04 restore | a live connection kept apart from the development one | a restore on the development database with a snapshot taken first |
| COM-03 real delivery | a Telegram bot token (or another channel) | one message handed over once, its row `sent`, no duplicate on retry |
| ANO-01 anonymous path | nothing: the preview gate is the platform's, and the app's own refusal is already proven in the build | a browser without the gate, which the preview cannot give |
| Tier 2 field work | one column migration (market scope, capability levels, product standards, plans) | the matching engine and the ranking read real records |
| LEG-01 | legal review of the terms text | the text published on the public site and accepted at sign-up |

## Launch gate

The public launch can be declared only when: Tier 1 is closed with evidence, ACC-06 is proved with a second
account, PLT-04 is either proved or explicitly accepted as not ready, and PLT-06 reads both languages and both
directions on every owner page. Nothing in Tier 2 or 3 blocks the launch.

**Counts:** 61 capabilities · 26 complete with evidence · 13 partial · 18 not implemented · 2 not verified ·
2 blocked · 5 duplicate groups merged. Mandatory before launch: 28 (Tier 1) plus 4 owner decisions.
