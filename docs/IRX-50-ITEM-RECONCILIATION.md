# IRX — reconciliation of the 50 sections with what exists

This is the matching report the directive asks for before any change (§45). One row per item, one evidence level,
and what is missing. Nothing was built, migrated, committed, deployed, or sent in this round.

Evidence levels (§49): **1** reported · **2** reviewed in code · **3** build passed · **4** automated test passed ·
**5** real API test · **6** real browser/mobile test · **7** database durability after a restart ·
**8** real external connection · **9** approved operation in the live environment.

## The eight questions, answered

| Question | Answer |
|---|---|
| What already exists | one site and one Postgres source; accounts, invitations, sessions, eight roles, CSRF, MFA scopes, row scope, audit trail, 20-stage deal road, 17-step case, reverse auction, cost file with rates and commission, representatives, service requests, management report, outbox, backup signing, fail-closed environment, five owner pages |
| What was completed | the same list; no item in it was rebuilt this round |
| What is really tested | level 4 for the rules above, level 6 for the five owner pages and the language switch, level 7 for accounts, sessions, rates, audit and the outbox rows |
| What this round changed | two failures in `server/db.js` aborted every whole-document write on Postgres (a SQL name that is not a table, and a column/value count that did not match); both are fixed and the outbox rows are read back from the database. The migration runner no longer runs from server start-up. On a phone, the 27 report buttons were clipped off-screen and now wrap |
| What still needs a migration or the owner's permission | market scope, supplier capability, product standards, plans, payment terms as records, contract room, ranking, media library — one column pass, not queued |
| What needs an external connection | Telegram token, a meeting service, live speech translation, payment gateway, Google Search Console/Analytics, third-party platform permissions |
| What blocks operation | no live `DATABASE_URL` (restore blocked), no channel token (delivery blocked), only one real account (row scope unproven in the database), no meeting service |
| What is not operational | matching engine, barter, subscription and payment, marketing and advertising revenue, media library, meeting room and its scheduler, academy, support tickets, duplicate centre, legal text |
| How much of the commercial path remains | the path request → offer → deal → cost → commission is usable; contract, payment, inspection and logistics evidence are not; the matching and marketing engines that create opportunity do not exist |

## Part 1 — the ten core options

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 1 | Exhibition of products and offers | 3, 4 | `showcase.js` intake with statuses, public projection, duplicate check, contact redaction; `/api/public/showcase` | country → city → category navigation, product standards and certificates, a separate special-offer entity |
| 2 | Domestic and international market | 2 | one data source; currency and incoterm on offers | no market field: a domestic trade and a cross-border one are indistinguishable in the data |
| 3 | Smart supply–demand engine | 2 | the stage name `matching` only | no scorer, no reason per option, no full-versus-partial match |
| 4 | Global marketing network | 2 | `ai.js` is a model gateway | no campaign, target market, content or conversion record |
| 5 | Independent representatives | 3, 4, 6 | `reps.js` (registered → approved → active, commission, performance), `/irx-reps.html` | one level only by design; reward for an introduced deal is not recorded |
| 6 | Barter market | 2 | nothing | valuation, cash difference, multi-party netting |
| 7 | Legal position and business model | 2 | the cost and commission split is separate from the parties' price | no terms page, no acceptance record, no IRX CONNECTS text anywhere |
| 8 | Delivery capability to destination | 3 | `costing.js` `INCLUDED_BY` (which costs are inside a CIF price) | a supplier's declaration of the level it really delivers (EXW → DDP) |
| 9 | Full IRX commission | 3, 4 | commission in the cost file, owner-only, versioned offers | the buyer's prepayment evidence and the event that makes it due |
| 10 | Customer trade tools | 3, 6 | RFQ, offer compare, cost file, assistant, translate | contract draft, logistics request, deal risk view |

## Part 2 — the global market and exhibition

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 2.1 | Four trade paths | 2 | one document | no path field on a request or a supplier |
| 2.2 | Two-way exhibition (country-first, product-first) | 3 | `showcase.js` public cards | no country, city or category index; a product has no unique id of its own |
| 3 | Special offers and featured places | 2 | nothing | start/end, capacity, approval, renew, suspend, labelled paid place |
| 4 | Ranking and display governance | 2 | nothing | review score, independent verification count, objection |
| 5 | My listings and customer analytics | 3 | records carry statuses; owner pages list them | no draft→publish→archive flow for a listing, no view/click/RFQ statistics |

## Part 3 — artificial intelligence and global acquisition

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 6 | AI acquisition engine | 2 | RFQ intake, supplier records, `ai.js` gateway | discovery of a producer or exporter not yet recorded; the three states (discovered, reviewed, verified) |
| 7 | Missing product request | 3, 4, 6 | `/api/public/rfq` takes a request without an account and opens a case | specification, grade, standard, preferred origin, packaging fields |
| 8 | Supply and demand intelligence board | 3 | `market.js` price records, public projection, comparable, analysis, anonymous supplier | aggregate demand by country and month without identity; confidence and verification display |
| 9 | Central intelligence and governance | 3, 4 | `audit_event`, `report.js`, `opsreport.js` | an issue register with evidence, severity, confidence, owner and status |

## Part 4 — marketing, advertising, revenue

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 10 | Global AI marketing network | 2 | nothing | target market analysis, campaign, lead and conversion |
| 11 | Advertising revenue centre | 2 | nothing | place, tariff, request, approval, contract, invoice, statistics |
| 12 | Media and creative management | 2 | a static `images/` folder | upload, library, versions, preview, quarantine, access control |
| 13 | SEO and search growth | 3, 4 | sitemap, robots, canonical and product pages from `content.js`; the published site | hreflang, structured data audit, Search Console and Analytics connections |

## Part 5 — the representative network and dashboards

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 14 | Global independent representative network | 3, 4, 6 | as row 5 | no academy; the commission of a referred deal after the first one |
| 15 | Representative academy | 2 | nothing | course, exam, progress, language-specific content |
| 16 | Role-based member dashboards | 3 | the owner dashboard; eight roles in the server | a dashboard per role for buyer, seller, producer, carrier, insurer, inspector |
| 17 | Subscription architecture | 2 | eight roles and their rights | plans, period, quota, its own ledger. Per §17: stays OFF |

## Part 6 — meetings, communication, support

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 18 | Executive virtual meeting room | 2 | nothing | audio/video on a real service; a free browser-only room for ten people is not available without a server (SFU) or a paid provider |
| 19 | AI meeting scheduler | 2 | nothing | depends on 18 and on a calendar service |
| 20 | Live multilingual meeting translation | 2 | `translate.js` for text | speech recognition and live subtitles; a paid service |
| 21 | Central communication and response governance | 3, 4 | `/api/message`, outbox, audit, per-record scope | reply from any screen, thread history, attachment, deadline, open-question warning |
| 22 | Global communication channels | 3 | `telegram.js` (send only with a token), channel list in the outbox | email and WhatsApp modules; per-platform permission record |
| 23 | Customer support centre | 2 | nothing | ticket, priority, owner, deadline, link to CRM |

## Part 7 — trade, finance, contracts, services

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 24 | Smart trade workspace | 3, 6 | RFQ, offers, compare, cost file, deal, audit for the owner | a customer's own workspace by role |
| 25 | Finance and accounting office | 2 | cost files and commission lines | double-entry ledger, trial balance, treasury, reconciliation |
| 26 | Owner financial visibility in a deal | 2 | the cost file's three price states | who paid, what and when, and what remains |
| 27 | Flexible payment terms | 3 | `paymentTerms` as text on offers and cases | structured cash, cheque, instalment, letter of credit, and their states |
| 28 | Contract and document governance | 2 | `documents` and `document_versions` tables in migration 001; `contracts` table | a document room per deal, drafts, final versions, signature, archive |
| 29 | Commission governance | 3, 4 | commission in the cost file, owner-only, versioned | prepayment evidence and the due event; multi-shipment commission |
| 30 | Global service provider network | 3, 4 | `services.js` request with providers, approve, award; `/irx-reps.html` | a provider profile per country with licences and coverage |
| 31 | Logistics RFQ and pricing engine | 3, 4, 6 | `services.js`, `costs.js`, `costing.js`: currencies, bases, three price states, scenario, rates, warnings | a real send (BLOCKED: no channel) |
| 32 | Supplier full delivery capability | 2 | incoterm on offers | a capability declaration at registration, with certificates |

## Part 8 — barter, confidentiality, security, law

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 33 | Barter and commodity exchange | 2 | nothing | everything |
| 34 | Zero exposure and controlled disclosure | 3, 4 | `scope.js` row ownership; `showcase.js` redaction; `market.js` anonymous supplier | a per-deal alias, file and PDF scanning, and a record of who was shown what |
| 35 | Duplicate record and data quality centre | 3 | `showcase.js` `duplicate`; stable ids | one check across buyers, emails, phones, company names and tax ids |
| 36 | Security and abuse governance | 3, 4 | `risk.js` refuses dangerous goods; sign-in attempts, lockout, suspending a session | suspicion records, evidence retention, temporary protective limits |
| 37 | Third-party platform compliance | 2 | nothing | a permission record per platform, before any automation |
| 38 | Legal centre and business model | 2 | separate cost and commission; the parties' price is theirs | the terms text itself, and legal review (owner) |

## Part 9 — accounts, settings, mobile, CRM

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 39 | Personalisation and configuration centre | 2, 6 | language, theme and device switch on the older dashboard; `irx.lang` shared by the owner pages | country, operating market, currency, unit, time zone kept on the account |
| 40 | CRM and customer database | 3, 4 | `buyers`, `contacts`, `suppliers`, scoped reads | a 360 view per company, and its own permissions per field |
| 41 | Customer support and contact | 2 | the public RFQ form reaches support as a task and an alert | a support or complaint form of its own |
| 42 | Mobile-first experience | 6 | `/irx-command.html` measured at 430×932: 2122 pt tall ≈ 2.3 screens; no horizontal overflow | the directive's "at most two screens" is not met |

## Part 10 — the command centre

| # | Item | Level | What exists | What is missing |
|---|---|---|---|---|
| 43 | Smart command centre | 3, 6 | KPIs, pipeline, four links to the trade core, the network page, the accounts page | meetings, communications, support, security and the intelligence board |
| 44 | Central task and approval governance | 3, 4 | approvals for an offer, a final price, an award, a restore, and MFA; every one in the audit trail | a central task register with owner, deadline and status |

## Same mission, two implementations (duplicates to merge, not to rebuild)

| Duplicate | Where | What to do |
|---|---|---|
| Case engine | `server/request.js` (17 steps) and `ensureCase` in `server/actions.js` | make `actions.js` use `request.js`; one model |
| Old dashboard | `irx.js` and the pages under `/irx-command.html` | the dashboard is the one screen; the old file is not extended |
| Matching | the stage name `matching` and no engine | one engine, inside the existing server, reading the existing records |

## Order, and why

1. **The four proof gaps** (§45 is satisfied by them): outbox row across a restart, row scope with a second real
   account, the single case engine, the anonymous path. Reason: every later mission rests on them.
   - Outbox delivery rules: PROVEN on a stand-in channel (`tools/outbox-test.js`, run in the build): one row per
     message, a restart keeps id, status and key, a relay hands a row over once, a channel with no sender is not
     attempted, a failing channel stops at its limit. No network, no database, no real message.
   - Outbox row in the real database across a real restart: NOT VERIFIED — needs a development database.
   - Row scope with a second real account, the single case engine, the anonymous path: NOT VERIFIED or open (unchanged).
2. **One column pass** for market scope, supplier capability, product standards, contract room and plans. Reason: five
   missions read the same fields. It needs a new migration and the owner's decision; nothing is queued.
3. **Matching engine** on those fields, then the exhibition index. Reason: the exhibition and the marketing both read it.
4. **Communication and support** (reply from any screen, tickets). Reason: they need the message and audit paths that exist.
5. **Marketing, advertising revenue and media**. Reason: they need the exhibition and the matching results.
6. **Barter**. Reason: it reads matching and costing.
7. **Meeting room, live translation and the academy**. Reason: each needs a paid external service, and the meeting room
   needs the SFU before any of the others.
8. **Subscription and payment**, last, off by default. Reason: they need a provider, a country decision and legal review.

## What needs the owner's decision

1. The one column pass in step 2 (migration), and whether to run it on the development database.
2. A second real account to prove row scope in the database.
3. The channel to prove first: Telegram has a module; email and WhatsApp do not.
4. Whether a meeting service is taken up, and its cost (this decides items 18–20).
5. Whether a payment provider is taken up, in which country, with which legal review.
6. The owner's own second factor (`OWNER_MFA_SECRET`).

## What proves completion, per mission

- **Exhibition**: a product found by country → city → category → supplier, with its standards and certificates from records, and a special offer with its start, end and label.
- **Domestic/international**: one request records its path; a domestic quote never passes as an export one.
- **Matching**: one real RFQ returns at least one option with a score, a reason and the missing facts named; no option claims a commitment.
- **Acquisition**: a company is found, recorded, and shown as discovered, reviewed or verified — and discovery is never called approval.
- **Marketing/advertising/media**: a campaign and a paid place, approved, invoiced and counted; a media file quarantined and approved before publication.
- **Barter**: one two-party and one three-party exchange with value, cash difference and costs counted once.
- **Finance**: one period with a trial balance that equals, and subscription income apart from commission income.
- **Commission**: an accepted deal with prepayment evidence, a due commission, and an audit line for each step.
- **Contracts**: a draft, a final version, and the acceptance of both parties recorded, with IRX never signing for them.
- **Meetings**: a real room with two separate devices, and the owner's exit locking it.
- **Support**: a ticket from opening to answer, with a deadline and a record.
- **Any external service**: a real call and a real answer, apart from a simulated one.
