# IRX — the trade chain: case → offers compared → deal on the twenty stages

Status: **built, and every rule tested in the build.** Nothing was committed,
pushed, merged or published to the live link; Production was not touched; no
migration was executed. The preview was published from these files and its whole
build passed (that build runs the self-test, the HTTP test, the offline test, the
store test, the migration check, the site test, the secret scan, the matrix count
and the environment check).

1. **What this step covered.** The master directive's trade chain: the twenty-stage
   deal, the offer comparison, and the case they hang on — one module for each rule
   instead of the parallel copies that had grown up beside them.

2. **What was wrong before, and is now fixed.** The stage list existed five times
   (`shared/p1.js`, `server/actions.js` `DEAL_FLOW`, the command center's
   `LEGACY_STAGE`, `irx.js` `DEAL_FLOW`, and the offers page's five chips). A lost
   deal was written as `stage: "lost"`, which is not a stage of the road. The
   command center moved a deal in the browser and pushed the whole list of deals at
   the server, so the server's rule never ran. A deal had no link to the case it
   came from. `deal-create` accepted the case in `requestId`, which is also the key
   of a repeat, so a second deal on one case looked like a repeat of the first.
   `server/quote.js` read `quote.packing` and `quote.documents` both as text (the
   packing description, the list of documents) and as money (a cost line), so a
   packing description such as “25 kg bags” would have been added as 25, and no
   total could ever be complete.

3. **One stage list.** `shared/p1.js` now holds the old names too
   (`LEGACY`: `closed` → `completed`, `shipping` → `shipment`, `negotiation` →
   `initial_negotiation`, …) and `onRoad(stage)` gives the step a record stands on,
   or `""` for a name nobody knows — never the first step. The server, the command
   center and the offers page all call it. *PASS, tested in the build:*
   “an older stage name is the road's own step”, “a name the road does not have is
   not guessed”.

4. **The deal is made from the case.** `deal-create` needs the case (`caseId` or
   `id`) and the offer the owner chose; it refuses an unknown case, a case that
   already has a deal, an unknown offer, an offer on another case and a withdrawn
   offer. It writes `requestId` (the case), `offerId`, `supplierId`, the value of
   that offer, stage `offer_evaluation` (the step the case really reached), a first
   history line, and it seals the history. The chosen offer is marked `chosen`; the
   others are untouched. Commission and fee stay 0: nothing here invents a term.
   *PASS, tested in the build (rules) and over HTTP in memory mode:* “a deal is
   made from the case on the offer the owner chose”, “a case has one deal, not two”,
   “a deal is not made without the offer the owner chose”.

5. **Every move is the engine's, and is on the audit trail.**
   `deal-advance` puts an older name on the road, asks `p1.advance` for one step,
   and returns the stage it moved to; a held, lost or completed deal is refused with
   the engine's own sentence. `deal-lost` needs its reason, keeps the stage it was
   on, writes `status: "lost"` and the reason, seals the history, and settles the
   tasks the page names — all of them checked before anything is written. Both
   return an `audit` entry (`deal.advance`, `deal.lost`), written in the same
   transaction as the record. *PASS, tested in the build and over HTTP:*
   “the deal moves one stage forward”, “the move is written to the audit trail with
   both stages”, “the history of the move is sealed and intact”, “a lost deal keeps
   its stage and its reason is in the history”, “a lost deal does not move forward”,
   “a completed deal is not lost afterwards”.

6. **The case carries its request's terms.** A public RFQ now keeps the `unit` and
   the `incoterm` the buyer gave, and the case made from it copies them, so its
   offers are compared on the buyer's basis and not on an empty one.
   *PASS, tested over HTTP:* “the offers are compared on the case's own basis”
   (unit `kg`, incoterm `CIF`).

7. **Comparing the offers is one rule.** `server/quote.js` keeps the money lines
   separate from the text: `packingCost` and `documentsCost` are the cost of packing
   and of the documents, while `packing` and `documents` stay what they are — a
   description and a list. *FIXED & TESTED:* “a packing description is not read as
   money”, “the total is the goods plus every known line”, “a missing cost line is
   not zero”.

8. **The comparison has a route and a screen.** `GET /api/quote-compare?request=REQ-…`
   reads the case and the offers that hang on it, gives the basis to
   `quote.compare`, and answers the ranking, each total, every difference, what is
   unverified, and what is missing. It needs the owner's session, it writes nothing,
   and `choice` is always `null`. When the case does not say its own terms, the
   readiness rule names them (`unit`, `incoterm`, …) instead of comparing two prices
   on two bases; when the offers are in two currencies and no rate is recorded, it
   names the currencies instead of converting at a rate nobody wrote. *PASS over HTTP
   in memory mode:* “the comparison is not readable without the session”, “the
   cheaper offer ranks first and the difference is named”, “the comparison chooses
   nobody”.

9. **Storage: written only where the column is there.** The deal's road
   (`status`, `lostReason`, `qualified`, the sealed `history`) and an offer's cost
   lines have nowhere to live in the tables of 001–003, so they wait for a proposed
   migration rather than a table made by the server. `docs/migrations/004-deal-road.sql`
   adds `deals.road` and `offers.cost` (two `add column if not exists`, nothing
   destructive) and is **not queued**: `tools/migrate.js` still runs 001–003 only,
   so no run applies it. `server/db.js` reads the two columns once at start-up and
   writes them only where they are there; `/api/health` answers `road` and `cost`,
   and the offers page shows which of the two it is. *PARTIAL, as designed:* the
   stage is always written; the rest of the road is kept in the process until 004
   runs. *IMPLEMENTED NOT TESTED against a database* — the build has none.

10. **The pages.** `/irx-trade.html` loads `shared/p1.js`, asks for the comparison
    and shows it (rank, total, the reason an offer is out, what is missing), makes
    the deal on one offer, shows the twenty steps with the one it stands on, moves
    it and can mark it lost; the offer form has the five cost lines and the quality.
    The command center keeps no stage list of its own, filters the deals by the
    twenty steps, sends `deal-advance` / `deal-lost` to the server when the records
    are the server's (and walks the same rule locally when they are not), and links
    the trade page from the deals page and from the case/deal workspace. `irx.js`
    (dormant, not published) no longer keeps a five-stage list either.
    *IMPLEMENTED NOT TESTED in a browser:* no page was opened.

11. **The tests that prove it.** `tools/selftest.js`: the old names on the road, a
    name nobody knows, and the whole deal chain without a database (made once per
    case, one step at a time, a sealed history, an older name on its step, a stage
    that does not exist refused, a lost deal that keeps its reason and does not
    move, a completed deal that is not lost), plus the two quote fixes — 20 checks,
    all passing. `tools/http-test.js`: the lost-deal contract now reads `status`,
    and the whole chain over real routes on a real server in memory mode — the case,
    two offers with their cost lines, the comparison and its basis, the refusal
    without the session, the deal made once, one step forward, lost without a reason
    refused, lost with its reason, the deal kept with its case and its offer, and
    the three deal rows on the audit trail — 15 checks, all passing.
    `tools/migration-check.js` now reads the proposed 004 as well (and still
    executes nothing). The build passed whole; the preview was published from these
    files.

12. **Status, item by item.**

    | Item | Status |
    |---|---|
    | One twenty-stage list, with the older names | PASS |
    | A deal made from a case on the offer the owner chose, once per case | PASS |
    | A deal's moves are the engine's, with a sealed history | PASS |
    | A lost deal keeps its reason, its stage, and settles its tasks | PASS |
    | Every deal move on the audit trail, in the same transaction | PASS |
    | A case carries its request's unit and delivery term | PASS |
    | The quote engine's packing/document clash | FIXED & TESTED |
    | `/api/quote-compare`: the basis, the ranking, the differences, no choice | PASS (memory mode) |
    | The comparison refused on a case that does not say its terms | PASS |
    | `deals.road` and `offers.cost` written only where the column is there | IMPLEMENTED NOT TESTED (needs a database) |
    | The proposed `004-deal-road.sql` | PROPOSED, NOT QUEUED, NOT EXECUTED |
    | The offers page and the command center | IMPLEMENTED NOT TESTED (no browser) |
    | The road's state kept across a restart | BLOCKED on 004 |
    | Roles, MFA, the durable outbox | NOT IMPLEMENTED |
    | The representatives' network | NOT IMPLEMENTED (its tables are a proposal) |
    | Database tests (two writers, two processes, 10 000 rows, rollback, restore) | NOT RUN (no database in the build) |

13. **What is not done, and why.** RBAC and MFA (`roles`, `users`, `sessions` are
    in 001) are not wired to the routes; the durable outbox is a table and not a
    sender; the representatives' network needs tables that are a proposal, not a
    migration, and none was created. The two-writer, two-process, 10 000-row,
    rollback and restore tests cannot run where there is no database, and the build
    has none. No page was opened in a browser, so the screen is not verified.

14. **What the owner may decide next.** (a) Approve `004-deal-road.sql`: add it to
    `tools/migrate.js` `FILES`, take a signed backup, and run it on the **dev**
    branch only — after that the road's state and the cost lines survive a restart,
    and `/api/health` says `road:true`. (b) Open the preview, sign in, and on
    `/irx-trade.html` press *compare* on a request, then *deal* on one offer and
    *next*. (c) Then RBAC and MFA, the outbox's sender, and the representatives'
    network — each on the owner's word.

15. **What was not touched.** No commit, no push, no merge, no pull request, no
    publish to the live link (`slug.freemilk.app`); no Production access; no
    migration executed; no secret read, written or shown; the approved site kept as
    it is, with no redesign, and no second mobile app or backend.
