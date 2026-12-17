# IRX — the one plan: status, blockers, order

This file is the single status authority from this round on. `docs/MASTER-IMPLEMENTATION-MATRIX.md` and
`docs/MATRIX-STATUS-REVIEW.md` keep the row-by-row history and are marked as the record behind it.
The 50 sections of the newest directive are matched to this file in `docs/IRX-50-ITEM-RECONCILIATION.md`:
one row per item, one evidence level, and what each one still needs.

Every capability below has **one** level and the evidence for it. Nothing is called PASS from a green build.

Levels: DESIGNED, IMPLEMENTED, TESTED (build/unit), VERIFIED API/BROWSER, VERIFIED DATABASE,
ACTIVE EXTERNAL, PARTIAL, BLOCKED, DECISION NEEDED, NOT IMPLEMENTED.

## 1. Real state of the infrastructure and the 110-item audit

| Area | Level | Evidence |
|---|---|---|
| One site, one data source | VERIFIED DATABASE | `/api/health`: `storage:"postgres"`, `trade/road/cost/owner:true`, `pool:true`; one document, one `meta` record set |
| Environment fail-closed | TESTED | `store-test`: no `IRX_ENV` → blocked, opens nothing; `preview` with only `DATABASE_URL` targets nothing |
| Migrations 001–003 | VERIFIED DATABASE | `/api/migration-status`: `applied 2026-12-10T01:34:38Z` each |
| Migrations 004–005 (columns) | VERIFIED DATABASE | `004 applied 2026-12-11T15:04:57Z`, `005 15:04:58Z`; `/api/health` `road:true cost:true owner:true`. No further run is needed for them |
| Accounts, invitations, password rules, lockout | TESTED | `http-test` identity block; account row + 2 sessions read from Postgres |
| MFA (owner/manager/finance/compliance) | TESTED; owner enrolment DECISION NEEDED | scopes and refusal asserted in build; `OWNER_MFA_SECRET` empty, account reads "needs a second factor" |
| Sessions revocable, survive restart | VERIFIED DATABASE | 2 sessions created 18:10/18:21 still live after the process that started 21:06:30Z; revoke tested in build |
| CSRF on every write | TESTED | `x-irx-csrf` required; every page's `fetch` sets it |
| Record-level scope (row ownership) | TESTED; real-database proof NOT VERIFIED | `scope.js` refuses a role with no readable list; needs a second real account to prove in the database → DECISION NEEDED |
| Audit trail | VERIFIED DATABASE | `audit_event` id 2 `rate.add`, survives restart |
| Outbox rows are rows | VERIFIED DATABASE (table) | `outbox` table written in the same transaction; `/api/health` `outbox.durable:true` |
| Outbox rows across a restart | VERIFIED DATABASE | `/api/health` `outbox{sent:2,queued:0}` after the owner's test rows; the process listed 0 writes since its start-up at `2026-12-13T10:10:29.297Z` (13:10.29Z), so both rows were read back from Postgres, not from memory. Both are `internal` channel test rows: no message left IRX. Delivery, retry and duplicate refusal are proven on the stand-in channel (`tools/outbox-test.js`), not by a real delivery |
| The migration runner at start-up | FIXED & TESTED | `server/index.js` no longer calls `tools/migrate.js`; a Run or a restart runs no migration. A new selftest assertion fails the build if the call returns. `README` and the environment inventory say migration is an explicit command |
| Whole-document write on Postgres | FIXED & TESTED on the database path | two failures in `db.js` made the first full write abort: `dropMissing()` named the document keys `participants`/`bids` instead of the real tables `auction_participants`/`auction_bids` (relation does not exist → the whole transaction rolled back, hence `database write failed` and `writes:0`), and the `auctions` upsert named 25 columns for 26 values. The first is mapped in SQL and asserted in `store-test` (captured statements, no database); the second is repaired. Proven by the outbox rows above |
| Backups | IMPLEMENTED, signing TESTED | `signing.ok:true`, key name and minimum length only; no dump/restore run |
| Restore | BLOCKED | `DATABASE_URL` (live) is not set, so there is nothing to keep apart; `separate:false` states it |
| Anonymous visitor answer | NOT VERIFIED in the preview | the platform gate signs the owner in before the app sees a request; proven only by the build's anonymous test |
| Phone dashboard report buttons | VERIFIED BROWSER, fixed | the 27 buttons of «نقشهٔ اجرایی» were one 1,640 pt row inside a 390 pt panel, 21 of them off-screen and unreachable; they wrap now at 44 pt each. The inspector clicked «دفتر اصلی توسعه» on a phone: 10,396 characters in `#planText`, `dir="ltr"`, no clipping. A narrow phone forces the drawer even when "laptop" was saved earlier |

## 2. Real blockers, with severity

| Blocker | Severity | Why it blocks |
|---|---|---|
| No live `DATABASE_URL` | high for restore, none for the preview | a restore and the "two databases apart" proof cannot run |
| No channel token | high for delivery | nothing can be handed to a channel; the relay says "waiting" and claims nothing |
| Approving a service request needs `window.prompt` | closed | the reason, the provider's answer and the second-factor code are fields on the page now; no `window.prompt` is left in the project (text search) |
| Only one real account | medium | record-level scope cannot be proved against the database, only in the build |
| The phone dashboard clipped its report buttons | fixed, browser-verified | the 27 report buttons sat in one 1,640 pt row inside a 390 pt panel and were clipped: they now wrap, 44 pt tall, and the register button was clicked on a phone after one screen of scrolling. A narrow phone also forces the drawer even if "laptop" was chosen |
| Owner has no second factor | low | the owner's own account reads "needs a second factor" |

## 3. Done and not to be rebuilt

Accounts and invitations, sessions with revocation, password hashing and lockout, MFA scopes and refusals, CSRF,
the eight roles with their rights, `scope.js` row ownership, the audit trail, the 20-stage deal road in `shared/p1.js`,
the 17-step case in `server/request.js`, the reverse auction in `server/auction.js`, the cost file and rates in
`server/cost.js`/`costing.js`, the representative registry and service requests in `reps.js`/`services.js`, the
management report in `opsreport.js`, the outbox engine in `outbox.js`, backup signing, the fail-closed environment,
and the five owner pages with the shared language switch.

## 4. State of each mission

| Mission | Level | Evidence or what is missing |
|---|---|---|
| Showcase and supply network (country → city → category → product → supplier) | PARTIAL | approved products are projected by `showcase.js`; there is no country/city/category index and no supplier capability fields |
| Domestic and international market in one system | NOT IMPLEMENTED | no market field on suppliers or RFQs; the code has no notion of a domestic or cross-border trade |
| Central supply–demand matching engine | NOT IMPLEMENTED | only the stage name `matching`; no scorer, no explanation, no reason per option |
| Global marketing network | NOT IMPLEMENTED | `ai.js` is a model gateway; there is no campaign, target market or content module |
| Independent representatives | IMPLEMENTED & TESTED | `reps.js`, `/irx-reps.html`; single level by design, no downline |
| Barter | NOT IMPLEMENTED | nothing in code |
| IRX CONNECTS / parties transact (legal identity and terms) | PARTIAL | cost lines and commission exist; there is no terms page, no acceptance record and no legal text |
| Delivery capability to destination (EXW → DDP) | PARTIAL | incoterms and which costs are already inside the price exist in `costing.js`; no supplier capability declaration |
| Commission due on the buyer's prepayment | PARTIAL | the commission ledger is in the cost file (owner-only rights); there is no prepayment evidence and no due event |
| Customer tools (RFQ, compare, cost, contract draft, logistics, risk) | PARTIAL | RFQ, compare, cost file and assistant exist; no contract draft, no logistics request, no deal risk analysis |
| Professional subscription and its own ledger | NOT IMPLEMENTED | no plan, no quota, no subscription ledger |
| Payment | NOT IMPLEMENTED | no provider, no receipt, no reconciliation; and it may not start without the owner's decision |

## 5. Dependency of each capability on what exists

- Records, roles, scope and audit come first: every mission below reads and writes through them.
- Supplied capability fields (market, capability levels, certificates) sit on the supplier record and are read by the
  matching engine, the showcase and the cost file.
- The matching engine reads buyers' RFQs, suppliers, reps and service providers. It returns options, never a commitment.
- Marketing reads products, target countries and the matching results; it writes campaigns.
- Barter reads the matching engine and the cost engine for valuation and never double-counts freight, insurance or duties.
- Subscription reads the account and role, and writes its own ledger apart from commission.
- Payment reads the subscription ledger and the commission ledger, and writes to neither.

## 6. Order, and the reason

1. **Close the four proof gaps** (outbox across restart, record scope in the database, the case engine's duplicate,
   the anonymous path). Reason: without them, every later mission rests on claims rather than evidence.
2. **Add the fields the missions share** — market scope (domestic/international), supplier capability levels, product
   standards and certificates, and a plan field. Reason: they are one data change read by four missions. This needs a new
   migration and therefore the owner's decision; nothing is queued.
3. **Matching engine** on those fields, with a reason per option and a clear split between a full match and a partial one.
4. **Showcase index** (country → city → category → product) over the same fields.
5. **Marketing** over the matching results, inside IRX's own pages only.
6. **Barter** over matching and costing.
7. **Subscription ledger**, then payment, last and only with the owner's decision.

## 7. Cost and what needs an outside service

| Item | Cost shape |
|---|---|
| Neon Postgres | free tier today; a paid plan only if the data outgrows it |
| AI provider | `AI_API_KEY`/`ANTHROPIC_API_KEY` are already keyed; usage is paid and is the owner's decision |
| Telegram channel | free; needs a bot token |
| Email or WhatsApp | needs a provider; not implemented |
| Payment gateway | paid, per country, and needs legal review; deferred |
| Marketing spend | none automatically; every paid campaign needs the owner's approval |

## 8. Decisions only the owner can make

1. Prove the outbox across a restart: allow a note field instead of `window.prompt`, or allow one owner-only test action.
2. Invite one real second account (a seller or a supplier) so record scope can be proved in the database.
3. Approve the fields migration for market scope, capability levels, product certificates and plans.
4. Choose whether the owner's own second factor is enrolled now.
5. Choose the channel to prove first (Telegram is implemented; email and WhatsApp are not).
6. Whether a payment provider is taken up at all, and in which country.

## 9. What proves a stage complete

- **Record scope**: two real accounts in the database, one seller reads only its own rows and is refused another's,
  and the refusal is in the audit trail.
- **Outbox**: one row with its id, status, attempts and time, the same after a restart, a retried request that yields
  one row, and a relay that says "waiting" with no channel.
- **Case engine**: one engine only — a case opened from an RFQ, a step that cannot go back, and the case read by a
  buyer without a supplier's name.
- **Deal chain**: an RFQ becomes a case, an offer becomes a deal, the road advances, a cost line is verified by a
  second person, commission is set by the owner, and every step is in the audit trail.
- **Matching engine**: one real RFQ returns at least one option with a score, the reason per option, and the missing
  facts named; every field comes from a record and the page says so.
- **Subscription**: a plan, a period, a ledger entry and an expiry, none of which touches the commission ledger.
- **Any external service**: a real call and its real answer, apart from any simulated one.
