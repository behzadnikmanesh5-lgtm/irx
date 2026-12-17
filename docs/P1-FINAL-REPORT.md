# IRX — P1 FINAL REPORT: durable ownership and second-account isolation

Closed 2026-12-16 (round 23). **Runtime + Database Verified** on the preview build against
the real `DATABASE_URL_DEV` (fingerprint `8f145d2f58`). No migration, no DDL, no commit, no
push, no paid call. The owner's session records were not ended; the owner allowed the test
account's sign-in in the chat's browser (OD-13), the account signed out at the end, and the
browser now holds no session — the owner signs in again.

## 1. What was proven

- **Build:** `publish_preview` green (Docker; `selftest` and `http-test` passed).
- **Preview health:** `storage:"postgres"`, `pool:true`, `trade/road/cost/owner:true`,
  `ownerIndexes 5/5`; restarts at 23:32:29 → 23:52:57 → 23:56:00 → 00:03:47 → 00:18:54.
- **Second account:** `USR-MXPBEGMT-38F2`, `p1.test@irx.trade`, role `sales`, no second
  factor (made by the owner's invite + accept).

| Check | Result |
|---|---|
| View | `/api/state` gave only `contacts deals log messages offers requests seq tasks trash version`; the owner's rows (`C-000002`, `REQ-ACCT-1`, `OFF-000002`, `DEAL-000009`, `TASK-000007`, two `MSG-…`) and the legacy ownerless rows (7 deals, 5 tasks, 7 messages) were absent; 10 lists withheld. `/api/messages` 0, `/api/requests` 0; `/api/report` counted only its own rows (deals 2, tasks 1, messages 1, contacts 1; buyers/suppliers 0). `/api/accounts` 403 (`account:read`); `/api/audit` 403 (`audit:read`). |
| Direct-id access (403) | 22 POSTs refused: `contact-delete`, `contact-back`, `task-done` (legacy and owner's), `deal-advance` / `deal-lost` (legacy and owner's), `message-delete` (legacy and owner's), `message-back`, `offer-revise` (owner's offer), `deal-create` / `offer-create` on the owner's case, whole-list `records`, `unit-toggle`, `alert-resolve`, `contact-channel`, `auction-create`, `auction-bid` ("no identity for the records it may change"), `deal-create` on an unknown case. |
| Create (200, stamped with its account id) | `C-000003`, `TASK-000008`, `MSG-1797378076832`, requests `REQ-ACCT-2/3/4` (`buyerId:""`, `buyer:"P1 Test Account"`), buyer-side offers `OFF-000003/4/5`, deals `DEAL-000010/11`. |
| Edit / status change (200) | `task-done` (done), `deal-advance` (`offer_submitted`), `deal-lost` (`lost`, reason kept). |
| Delete / restore (200) | `contact-delete` → basket `TR-1797378370250`; `message-delete` → `TR-1797378387430`; the account read only its own two basket rows; `contact-back` and `message-back` restored both (basket 0); a repeated restore 403; an unknown item 403. |
| D2-18 | `REQ-ACCT-2` → buyer-side offer `OFF-000003` → deal `DEAL-000010`; second case `REQ-ACCT-3` → `OFF-000004` → `DEAL-000011`. |
| Restart | After restarts the account stayed signed in (session record in `meta`) and read back `REQ-ACCT-2/3/4`, `OFF-000005`, `DEAL-000010/11`, `TASK-000008`, `C-000003`, `MSG-1797378076832` with its account id. |
| Legacy ownerless rows | Never visible and never changeable to the account; the rows it made carry its account id, not an empty owner. |

## 2. Real-database defects found and fixed

1. `POST /api/requests` wrote the account id into `requests.buyer_id`, which references
   `buyers(id)`: Postgres refused every case an account opened (23503, "a link to a record
   that is not there") while the memory copy kept it. Now `buyerId` is a real `buyers` row id
   or `""` (an unknown id is 404), the account stays in `ownerId`, and the buyer name falls
   back to the session name.
2. Offers have no `owner_id` column and a buyer-side offer's owner was never kept, so after a
   restart the account saw none of its offers. `writeOwner(client, "offers", …)` writes
   `irx:own:offers:<id>` in the same transaction and the offer mapper reads it back;
   `writeOwner` now touches the column only on the five tables that have it.
3. The basket (`trash`) was withheld from a scoped role, so an account could delete its own
   contact or message but could not restore it. `scope.mine` reads `row.record.ownerId` for
   `trash` (`OWNER.trash = "ownerId"`): an account reads and restores only what it deleted;
   a legacy item with no owner stays owner-only.

Left as is: `OFF-000003` and `OFF-000004` (made before fix 2) lost their owner on restart
and are read by `records:all` only (fail-closed); the owner can withdraw them.

## 3. Tests added (Build Verified)

- `tools/selftest.js`: durable ownership static checks (offers' payload, the column guard),
  the basket scope (`trash` own row, legacy not read, restore own / refuse another's), the
  invoices panel text checks.
- `tools/http-test.js`: the account's case keeps the account as owner and no buyer row id
  (`buyerId:""`, `buyer:"Account A"`); an unknown buyer id is 404; the basket of a scoped
  account (own two rows, another account reads none, the owner reads all, restore own 200,
  restore another's or an unowned item 403).

## 4. P2 started (Build Verified; browser measurement owed)

Finance page (`irx-command.html`, `VIEWS.finance`): the **Commission invoices** panel —
- the list from `GET /api/invoices` (amount, paid, balance, status, due date, who made it,
  the void reason, the Commission truth row of its deal and whether it differs);
- a draft form over `POST /api/invoices` prefilled from `/api/report`
  `commissionTruthRows` of the chosen deal (`invTruth` names that source);
- `Issue` offered for a draft when the role has `cost:write`; `Void` only for the owner and
  never after a payment (the server refuses either way).

## 5. Not claimed

- The invoices panel's display was not measured in a browser (no signed-in session at the
  time of writing; the owner signs in again).
- `OFF-000003` and `OFF-000004` are unowned in the index (fail-closed) after the pre-fix
  restart.
