# IRX — status of every module

Status words: **Operational** (works, checked by hand on the records),
**In Development**, **Pending Integration** (built, waits for an account or a key),
**Planned** (page exists, module not built), **Blocked** (and why).

Nothing here is called Operational because a page exists: a page is a page.

| Module | Where | Status |
|---|---|---|
| Nine-section sidebar, submenus, collapse, phone drawer | `irx-command.html` | Operational |
| Breadcrumb and page paths | every page | Operational |
| Persian / English switch, full RTL | every page | Operational |
| Global search over buyers, suppliers, carriers, products, RFQs, deals, tasks | header | Operational |
| Matched words marked in the search list, with the full count and "View all results" | header | Operational |
| Per-module search box (buyers, suppliers, products, RFQs, deals, carriers, tasks, notifications, knowledge), its own query | each list page | Operational |
| Sort of each list, kept apart page by page | each list page | Operational |
| Long lists shown 25 at a time, "View all" to show the rest | each list page | Operational |
| Command Center figures, computed from records | Command Center | Operational |
| 3D globe, ports and routes | Command Center, Global Trade Map | Operational |
| Buyers: list, filter, detail, add | Business Network | Operational |
| Suppliers: list, filter, detail, add | Business Network | Operational |
| Products: list, group filter, add | Business Network | Operational |
| Basic buyer–supplier matching with reasons and a score | Business Network | In Development |
| Export opportunity ranking from records | AI Intelligence | In Development |
| Export cost calculator, Incoterms note | Commercial Operations | In Development |
| RFQs: list, filter, add | Commercial Operations | Operational |
| Deals: list, totals, add | Commercial Operations | Operational |
| A deal's twenty-stage road, its history, next stage, mark as lost | Commercial Operations | In Development |
| CSV export of records, backup download, health check, print (buttons wired) | Management & Reports, System Administration | Operational |
| Logistics providers (read-only list) | Logistics & Control | Operational |
| Risk checks from records (verified, claimed, unknown) | Logistics & Control | In Development |
| Follow-up list: overdue, no quote, stale contact | Communication Center | In Development |
| Finance: expected and realized commission | Management & Reports | Operational |
| Executive report, CSV export of records | Management & Reports | In Development |
| The technical status report, read by a button in the report panel (`/api/tech-status`, owner session and `x-irx-csrf`) | Management & Reports | In Development (wired in `server/index.js` and `irx-command.html`; not run, no build, not published) |
| The technical status document itself, `docs/IRX-FINAL-TECHNICAL-STATUS-REPORT.md` | `docs/`, read only through `/api/tech-status`; `docs/` is never served as files | In Development (the guard is read in the code; the two tests written for it have not run) |
| Activity and audit log | Management & Reports | Operational |
| Tasks: list, overdue, done, add | Management & Reports | Operational |
| Notifications: read state, unread badge | Management & Reports | Operational |
| Assistant answering from records | AI Intelligence | Operational |
| Knowledge base notes | AI Intelligence | In Development |
| Roles list | System Administration | Planned (sign-in is Phase 2) |
| AI Growth Engine: page gaps, English drafts, request groups, next actions | AI Intelligence | In Development (needs the owner's approval for anything published) |
| Backup: download and restore from the file | System Administration | In Development (restore not yet tested) |
| Social Intelligence: Instagram and other channels | Communication Center, AI Intelligence | Planned — `docs/SOCIAL.md` |
| Owner sign-in: scrypt hash, signed cookie, 5 tries per 10 min, CSRF header | `server/auth.js` + the gate | In Development (needs `OWNER_PASSWORD`) |
| Sign-out, and the sign-in state on the settings page | the app | In Development |
| MFA | — | Planned |
| Language, storage, integrations status, sample reset | System Administration | Operational in a preview; on a live process the sample reset is closed (403, tested in the build); the dashboard's reset asks that route instead of writing the lists (not run in a browser) |
| Server health check | System Administration, Logs | Pending Integration |
| Database records and backup download | System Administration | In Development (rows are written one by one with a `rev`; not run against a database since the change) |
| The trade core's tables: the case, its offers, the reverse auction, its participants and its bids, and the audit trail | `server/db.js` writes them; `docs/migrations/001-row-storage.sql` and `002-auction.sql` make them | In Development — the tables are the migration's and the server creates none of them; **not run against a database**, because the migration is the owner's controlled step on the dev branch |
| `/irx-trade.html`: the case with its offers, the reverse auction with its participants and bids, and the audit trail | the trade page (owner session) | In Development — the whole chain runs over HTTP in memory mode in the build; nothing was opened in a browser |
| Offers: one price per supplier per case, a revision keeps the earlier price, a withdrawn offer is not revised; the cost lines beside the price (freight, insurance, packing, handling, documents) | the `offer-*` actions in `server/actions.js` | In Development — the rules are tested in the build; the cost lines have their own column only after the proposed `004-deal-road.sql` runs |
| Reverse auction: invitation, the supplier's acceptance, the round, sealed bids as versions, one award with a reason | `server/auction.js` (the only rule engine) and `server/actions.js` (which writes it down) | In Development — the chain is tested over HTTP in the build; the tables are the migration's and were not run against a database |
| The deal's twenty stages, joined to the case: a deal is made from a case on the offer the owner chose, it carries the case's id, it moves one stage at a time, a side status and a lost deal keep their reason, and its history is sealed | `shared/p1.js` (the only stage list), `server/actions.js` (`deal-create`, `deal-advance`, `deal-lost`), `/irx-trade.html` and the command center | In Development — the rules and the routes are tested in the build; the road's own state has its column only after the proposed `004-deal-road.sql` runs, so until then it is kept in the process (the stage is written either way, and `/api/health` answers `road:false`) |
| Comparing the offers on a case: the case's own basis, a total that is not complete left without a number, the cheapest not chosen, and every difference named | `server/quote.js` (`compare`, `totalCost`, `comparable`), read by `/api/quote-compare` (owner session) and shown on `/irx-trade.html` | In Development — the rules are tested in the build and the route over HTTP in memory mode; not run in a browser, and a case whose own terms are empty is told what it does not say instead of being compared |
| Independent representatives: one per country and region, the status road, customers and missions given by the owner, the commission, and the record | `server/reps.js` (the rules and the record in `meta`), `/api/reps`, `irx-reps.html` | In Development — the rules and the routes are tested in the build and over HTTP in memory mode; the records are durable only with a database |
| The management report of the network and the service requests, counted from the records and naming what could not be placed | `server/opsreport.js`, `/api/reps-summary`, `irx-reps.html` | In Development — counted from the records it is given; no number is invented, and it is tested in the build |
| Service requests: a draft, the message composed, another person's approval, one outbox row, the answers, the comparison and the award | `server/services.js` (rules and the record in `meta`), `/api/services`, `irx-reps.html` | In Development — the whole chain is tested over HTTP in memory mode; the outbox row is written and never claimed as delivered without a channel; not run against a database |
| The award of a service request as one estimated line of the deal's cost, linked to the request | `services.costLine` + `costs.addLine` (`serviceId`), `POST /api/cost` `service-line` | In Development — the rule and the totals are tested in the build and over HTTP; the verified cost is not changed by an award |
| Audit trail, read-only: `/api/audit` (owner session and `x-irx-csrf`) | `audit_event` in the database, or this process's own list when there is none | In Development — written in the same transaction as the change; not run against a database |
| Communication hub: Telegram, WhatsApp, Instagram, Email and the model, each with its status on the dashboard and in Settings | Communication Center | Pending Integration (built; each channel switches on with its key card, nothing else) |
| Trash: every deleted record and message kept whole in a basket; put it back, or delete it for good | Settings & Security | In Development (built; restore, purge and empty; kept in the database, 60 at most) |
| The Command Center's own lists kept in Postgres: read from `/api/state`, each change sent to `/api/action` as `"records"` | System Administration | Operational (checked in the preview: `storage: postgres`, and the version went 1 → 2 with the first save) |
| Error log of the browser | System Administration | Operational |
| Market research, competitors, prices, trade data | Market Intelligence | Planned |
| Quotations, documents, contracts | Commercial Operations | In Development — an offer is recorded on the case, compared by `server/quote.js` and joined to a deal on the twenty-stage road; documents and contracts are still not joined to a page |
| Freight RFQ, inspections | Logistics & Control | Planned |
| Email, negotiation drafts | Communication Center | Planned |
| Messages (inbox): received and sent from the server, Persian text with the English written by `/api/translate`, send through `/api/message` | Communication Center | Pending Integration (needs `TELEGRAM_BOT_TOKEN` and a database for anything to arrive) |
| Research agent, automation | AI Intelligence | Planned |
| Security, MFA, AI settings | System Administration | Planned |

## What needs an outside account or a key

| Module | Needs | Where it comes from |
|---|---|---|
| Postgres, server-side records | `DATABASE_URL` | neon.tech |
| Server health and system status | the app's Run (the server itself) | this app |
| External AI answers | `AI_API_KEY` | platform.openai.com/api-keys |
| Email sending and reading | `SMTP_URL` and a domain | resend.com |
| Telegram messages | `TELEGRAM_BOT_TOKEN` | @BotFather |
| WhatsApp business | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | developers.facebook.com/docs/whatsapp |
| Web and places search | a search API key | Google Cloud |
| Trade data | a lawful data subscription | a trade data provider |

## What was already here, and was not touched

- `index.html`, `styles.css`, `app.js`, `content.js` — the public site.
- `irx-board.html` — the approved dashboard sheet.
- `server/` — the API, the tables, the RFQ intake, the risk rule.
- `irx-data.js` — the sample records, shared by the app and the server.
- The old dashboard files (`irx.css`, `irx.js`, `irx-app.js`, `irx-shell.js`,
  `irx-labels.js`) — dormant, left in place.

## Next phase

The trade core is joined to the pages and to the database's own tables; what is
still missing is a run of the migration on the dev branch and the tests that need
a real database (row storage, two writers, concurrency, 10 000 rows, restore).
The deal's twenty stages are now one list, joined to the case, its offers and a
page; the road's own state and an offer's cost lines wait for the proposed
`004-deal-road.sql`, which is not queued. Then: roles and MFA, the audit and
outbox written by every route, and the representatives' network, whose tables are
a proposal and not a migration.
