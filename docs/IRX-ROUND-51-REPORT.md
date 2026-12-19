# IRX — ROUND 51: THE REVERSE AUCTION'S BUYER READ FROM THE REQUEST'S CASE AND RFQ (NOT THE FIRST BUYER ROW OF THE BOOK), WITH THE REFUSALS, ROLLBACK AND RESTART PROOFS — REPORT

Branch: `stage-b/verify`. Code and tests: commits `19f8dd6` and `2ab0e66`; the
documentation commit is the one under this file. Nothing was merged to `main`;
no Deploy, no Preview publish, no real migration, no Secret change, no cost, no
real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with
its number), **Postgres** (executed against the disposable PostgreSQL 16.16 in
CI), **Restart** (the same PostgreSQL flow test kills and restarts the server
on the same database), **Code** (read in the tree, not executed), or **Owner**
(needs the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50540258843`, job `155946248069` — success, 2m 12s, Node v22.24.0** on
commit `2ab0e66` (run
https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50540258843).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (the trade buyer link and the new round-51 rules) | **965 checks passed** (was 954), exit 0 | Run (965 read in job `155944283210` at `19f8dd6`; the step passed again in job `155946248069`) |
| `store-test` | passed, exit 0 | Run (job `155946248069`) |
| `http-test` (the trade-core buyer link, the wrong-name refusal and the seed request) | passed, exit 0 | Run (job `155946248069`; the step's count is above the log tail this tool shows) |
| `stage-a-gap-test` (**15**), `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, isolation; the auction's buyer link before and after the restart, the wrong-name refusal, the seed request with no buyer, the sales account refused) | **69 checks passed** (was 59) | Postgres + Restart |
| `browser-test` (Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800) | **291 checks passed** | Browser/Chrome |
| `firefox-test` (Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846) | **90 checks passed** | Browser/Firefox |
| Artifact `browser-shots` | 20 files, 2,552,603 bytes, artifact ID `17330568025`, SHA256 `25bb9fe7fdb75f6e0ea76e39eae361244ecf80ab586692b7abccf561596c2da3` | Run |

One failed run stood between the first push and the green one:

- Run `50539631425` / job `155944283210` (on `19f8dd6`): `http-test` failed one
  new check (`an auction naming a buyer that is not the buyer of its request is
  refused and opens no case or auction ([200,400,"the buyer named is not the
  buyer of this request",0,1])`) and `stage-b-pg-flow-test` failed two new
  checks (`the request's case carries its own buyer and the first buyer row of
  the book is not that buyer ([200,200,"BUY-000011","BUY-000012","BUY-000012",
  "BUY-000011"])` and `an auction naming a buyer that is not the buyer of its
  request is refused and leaves no case or auction row ([200,400,"the buyer
  named is not the buyer of this request",0,1,1])`). The cause was the tests'
  own reading, not the fix: a public request opens its case when it is taken
  (so the refused round leaves that one case, not none), and in the running
  process the second public request's buyer is pushed in front of the book
  (the change is kept in the copy it was made on). `2ab0e66` asserts the case
  as the one the request opened, its buyer and its `received` status, and the
  request and auction counts before and after the refusal, and expects the
  second request's buyer as the book's first row in that process. `selftest`
  (965), `store-test`, `stage-b-pg` (153), `backup-pg` (15), `browser-test`
  (291) and `firefox-test` (90) had passed in that run.

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. The fix: the auction's buyer is the buyer of its own deal, through the chain

### 2a. What was removed

Round 50 (`32230c0`) wrote the auction's buyer as
`cleanText(action.buyerId) || request.buyerId || rfq.buyerId ||` **the first
buyer row the book held** `|| "owner"`. Two things were wrong with it
(**Code**):

- when the chain named no buyer, the round was handed to whichever company sat
  first in `doc.buyers` — a buyer the deal never named, and in memory the last
  buyer row added, not the request's;
- when the book was empty, the id `owner` was written into
  `auctions.buyer_id`, which is a key into `buyers` (migration 002), so the
  insert failed the foreign key on PostgreSQL (the round-50 defect).

### 2b. What stands now (`server/actions.js`, `auction-create`; **Code**)

Before any row is written — before `ensureCase` is called and before the
engine's record is taken — the action reads the buyer from the chain:

1. **The case, then the RFQ.** `const dealCase = findById(doc.requests,
   "REQ-" + rfq.id)` is the case the request opened (`ensureCase` in the same
   file, `server/request.js`). The buyer id is
   `(dealCase && dealCase.buyerId) || rfq.buyerId`. The case is read first
   because on PostgreSQL `rfqs` keeps no `buyer_id` column: once the row is
   reloaded or the process restarts, only `requests.buyer_id` still says who
   the buyer is.
2. **No buyer in the chain** → `fail("this request has no buyer: an auction
   needs the buyer of its case")`. A seed RFQ (no buyer, no case) is refused
   with a validation error instead of being given someone else's buyer.
3. **A name that is not the chain's buyer** → `fail("the buyer named is not
   the buyer of this request")`; a name equal to the chain's buyer is taken.
4. **A buyer id that is not a buyer row** → `fail("the buyer of this request
   is not a buyer row: " + chainId)`.
5. **Ownership** — `scope.buyerLink(action && action.person, buyer)` (the same
   rule `request-create` already uses): the owner and the roles that read every
   row pass; a scoped account passes only on the buyer its own account made
   (`ownerId`), and a sample buyer with no owner or another account's buyer is
   refused with the scope's own message.
6. Only then `ensureCase(doc, rfq)` and `auctionEngine.create({ rfqId, buyerId:
   buyer.id, … })`. The audit line's `after` and the answer now name the buyer
   (`after.buyer`, `buyerId`).

The change is made on the staged copy in `server/store.js` (`changeWith`), so
a refusal leaves no case row and no auction row behind — proved on both
scopes below.

The route `/api/action` keeps its role gate before `store.act`: a scoped
account (for example `sales`) that calls `auction-create` is refused 403 "a
role without records:all may not make this change yet: auction-create" before
anything is written, so a scoped account cannot open a round on another
account's request and buyer at all (**Code**, **Postgres**).

---

## 3. The checks added

### 3a. `tools/selftest.js` (954 → 965 checks; **Run**)

- The trade document now holds **two buyers**: `BUY-FIRST` (another company)
  sits in front of `BUY-AUCTION`, which is the buyer of `RFQ-000001`; the
  auction is created by the owner person and must take `BUY-AUCTION`, not the
  first row.
- A new rules block (10 checks, no database, no restart claimed): the auction
  takes the case's buyer and the case it opened carries the same buyer; the
  audit line and the answer name it; a name that is not the chain's buyer is
  refused with nothing written; a request with no buyer in its chain is refused
  and leaves no case, auction or log line; a buyer id that is not a buyer row
  is refused; an open case names the buyer ahead of the RFQ row; a sales
  account opens the round on the buyer its own account made; another account's
  buyer and a sample buyer with no owner are refused to a sales account with
  nothing written.

### 3b. `tools/http-test.js` (`tradeCoreTest`; **Run**, memory-mode server)

- The public request's case names the buyer made with it.
- A **second public request** pushes its own buyer row in front of the book
  (it is the first row); the auction made on the first request is linked to
  the first request's buyer (`testBuyer`), not that newer row and not `owner`.
- A **third public request**: an `auction-create` naming the first buyer is
  refused 400 "the buyer named is not the buyer of this request"; no auction
  is written, the one case the request opened stays as it was (`received`,
  its own buyer) and the request count is unchanged; the same request without
  a name succeeds and the auction takes its own buyer.
- A **seed request with no buyer** (`RFQ-000001`) is refused 400 "this request
  has no buyer…" and writes no auction.
- The final state read finds the awarded auction by its id, and confirms both
  auctions carry the buyer of their own request and no made-up id.

### 3c. `tools/stage-b-pg-flow-test.js` (59 → 69 checks; **Postgres**, **Restart**)

- A **second public request** is taken on PostgreSQL: its buyer is the first
  buyer row of the book in the running process and is not the first request's
  buyer; the first request's case row (`REQ-<rfq id>`) carries its own buyer.
- The **auction** created on the first request is linked to that request's
  buyer (`auctionMadeRow.buyerId === auctionBuyer.id`, not the newer buyer row
  and not `owner`), in `/api/state` and in the `auctions` table itself
  (`select buyer_id from auctions where id = $1`).
- A **third public request**: an `auction-create` naming the first buyer is
  refused 400; no auction is written (`auctions` count unchanged), the case
  the request opened stays the only case for it with its own buyer and
  `received` status in `/api/state` and in the `requests` table, and the
  request count is unchanged.
- A **seed request with no buyer** (`RFQ-000001`) is refused 400 "no buyer…"
  and leaves no `auctions` row and no `REQ-RFQ-000001` row in the tables.
- **Across the real restart** (process killed, started again on the same
  database): the awarded auction reads back with `buyerId === auctionBuyer.id`
  and the `auctions` table still holds that link; then a **fourth public
  request** is taken before the restart and left with no auction — after the
  restart its RFQ row comes back from `rfqs` with **no** `buyerId` (that table
  keeps no buyer column) while its case carries the buyer, and a round made on
  it after the restart resolves `laterBuyer` from the case
  (`requests.buyer_id`), stores it in `auctions.buyer_id`, and the answer
  names it.
- After the **sales account** signs in: `POST /api/action` with
  `type: "auction-create"` on the first request is refused 403 ("a role
  without records:all may not make this change yet: auction-create") and the
  one auction row of that request is untouched.

The sign-in, second-factor and listing checks of rounds 49–50 in the same
file still pass (69 checks in total).

---

## 4. The 321-item table of record

No row changed status in this round: **205 complete (63.9 %), 100 partial
(31.2 %), 13 not done (4.0 %), 3 owner (0.9 %)** — sum 321, the percentages
sum 100.0. This round is a defect-and-rule fix on the reverse auction's buyer
link (the chain RFQ → case → buyer, the first-buyer fallback and the word
`owner` removed, the refusals before any write; the proofs above), not a new
item; no closed item was reopened and the round-44–50 rows are untouched.

## 5. What remains (the reason)

- The 100 partial items of the 321 table, each with its note (for example 20,
  30, 46, 141, 142, 144, 145, 177, 214, 215, 240, 242, 243) and the 13
  not-done items with their reasons.
- **The trade page (`irx-trade.html`)**: a seed RFQ (no buyer in its chain)
  now answers the validation error from `auction-create` and the page shows
  the server's word; a request taken from the public form (its case and buyer)
  creates the round normally (**Code**). If the owner wants the seed RFQs
  themselves to carry a buyer link, that is a data/owner decision, not a
  fallback in the action.
- **Tests not run / owner:** the owner's own second factor needs
  `OWNER_MFA_SECRET` (**Owner**); Safari/WebKit desktop, a real iOS or Android
  device, Firefox on a real device; Backup/Restore against the owner's real Dev
  branch (`DATABASE_URL_DEV` and the signing key); Preview publish and Merge
  to `main` (the owner's permission); Acquisition stays paused (OD-16/OD-19).

## 6. Decisions, keys and permissions needed from the owner (exactly)

1. **Owner keys:** `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`
   (advisory `secondFactor`), `DATABASE_URL_DEV` (advisory `restoreSeparate` and
   the real backup/restore), `BACKUP_SIGNING_KEY` (advisory `backupSigning`),
   `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`,
   `INSTAGRAM_TOKEN`, `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY`.
2. **Publishing:** permission to publish the Preview and to Merge to `main`.
3. **Business/legal (unchanged):** 25 % vs 30 % reward cap (OD-02), official
   sanctions source (M-66, 1.14), the contract's final legal text (2.12), the
   live market data source and licence (M-70/M-71), the representative
   agreement and payment policy (OD-14/OD-15), the minimum margin, the
   one-or-two-interfaces decision (M-87), the anonymous negotiation room
   (M-55, M-78).
4. **Acquisition** stays paused until the owner restarts it.

## 7. Constraints kept in this round

- Commit and Push only to `stage-b/verify` (commits `19f8dd6`, `2ab0e66` and
  the documentation commit; the untracked blueprint PDF and `stage-a-package/`
  stay untracked).
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no
  Secret change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number
  above is from the job logs named here.
- No new dependency, no DDL, no new environment variable, no new permission
  name.
