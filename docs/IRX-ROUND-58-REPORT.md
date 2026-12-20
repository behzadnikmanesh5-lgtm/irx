# IRX — ROUND 58: ROUND 57 DOCS CLOSED; BUYER DEAL OWNERSHIP AND DELIVERY COMMITMENT DELIVERED (ROW 154 COMPLETE) — REPORT

Branch: `stage-b/verify`. Code and tests: commits `0d9d736`, `2379174`;
documentation commit under this file.

## 1. Result of job `156178691477` on documentation commit `2e66b20` (round 57)

Run `50614685075`, job `156178691477` — **success**:
`offline-test` 14, `stage-b-pg` **157**, `backup-pg` **15**,
`stage-b-pg-flow` **69**, `browser-test` **327**, `firefox-test` **92**,
`outbox-test` **15**; artifact `browser-shots` 22 files, 2,727,916 bytes, ID
`17361124335`, SHA256
`9be69f3ca7dce7cdb3c95cae34a5d386fa33f7c6887fb4802a1a03fe3e64c4ff`. The
Stage A suites passed in the same job (counts above the log tail). Round 57
documentation is closed; the 321 table was unchanged 207/98/13/3 at that point.

## 2. Row 154 — delivery commitment shown to the buyer when the offer is accepted

### 2.1 The real gap found

A deal made by the owner on a buyer account's case took `ownerId` from the
caller (the owner) instead of the case's owning account; the buyer therefore
could not read its own deal in the scoped `/api/state`. The chosen offer's
delivery terms and its case's delivery place, port and destination were not
carried onto the deal, persisted in PostgreSQL or shown in the buyer portal.

### 2.2 Implementation (`0d9d736`)

- `server/actions.js`: in `deal-create`, the deal owner comes from
  `request.ownerId` (then the buyer row's `ownerId`), never from the caller
  when the case has an account behind it; a case without one is still stamped
  by `scope.stampChange`. A new `dealDelivery` builds the delivery commitment
  from the chosen offer (incoterm, ready days, transit days), the case
  (delivery place, port, destination, incoterm) and its RFQ; if none carry a
  value the commitment is `null`, not an invented one. `record.delivery` is
  sealed with the deal and the audit line names the owner, incoterm and
  delivery place.
- `server/db.js`: the delivery commitment is stored inside the existing `road`
  JSON column of `deals` (no DDL) and read back in the deal mapping; the
  owner id is already persisted by the owner index and the `owner_id` column.
- `irx-portal.html`: a bilingual "Deals / معاملات" panel on the buyer portal
  shows each deal's delivery commitment ("Incoterm", "Delivery place", "Port",
  "Destination", "Ready in (days)", "Transit (days)") with its own language
  labels; only recorded values are shown; a deal with none says "No delivery
  commitment recorded." The table sits in a horizontal scroll wrapper and adds
  no desktop-only layout.
- No new dependency, no DDL, no new environment variable, no new permission.

### 2.3 Evidence (Code / CI / PostgreSQL / Restart / Browser kept apart)

- **Code / module rules** (`tools/selftest.js`, **968 checks**, up 3): a deal of
  a buyer's case carries the buyer's id and the delivery commitment of the
  chosen offer and its case; a deal with no delivery term has `delivery: null`.
- **HTTP and roles** (`tools/http-test.js`, `ownerListsTest`, +2 checks):
  account A creates its own case, buyer-side offer and deal: the deal carries
  A's id and the delivery commitment (CIF, Bandar Abbas warehouse, Bandar
  Abbas, DE, 5 and 12 days); account B reads none of it. The owner then makes
  a supplier offer and the deal on a second case of account A: the deal belongs
  to A, carries FOB/Tehran warehouse/Bandar Abbas/IR/4/8 days, and B still
  reads none of it. The existing supplier-only test still sees only its own
  offer (`SUP-000001`).
- **PostgreSQL and real Restart** (`tools/stage-b-pg-test.js`, **160 checks**,
  up 3): the owner makes the offer (CIF, 9 and 17 days) and the deal on
  account B's case; B's scoped state reads the deal with owner B and the full
  delivery commitment, C reads none while active, the `deals.road` row in
  PostgreSQL carries it, and after the real restart B's state still reads it
  while C's revoked session is 401 and reads no row. The seed-sample check now
  accepts a non-sample deal beside the sample seed deals (as it already did for
  buyers, products and tasks).
- **PostgreSQL flow across Restart** (`tools/stage-b-pg-flow-test.js`, **70
  checks**, up 1): the request is opened with CIF, port Hamburg and delivery
  place Hamburg warehouse; the offer names CIF, ready 10 and transit 18; after
  the restart the owner's state reads the deal's delivery commitment back from
  the road JSON.
- **Real Browser** (`tools/browser-test.js`, **330 checks**, up 3, Chrome
  159.0.8154.58, phone 430×932 and desktop 1280×800): the setup creates the
  buyer's case with CIF/Hamburg warehouse/Hamburg and the chosen offer with 6
  and 14 days; the buyer signs in on `/irx-portal.html` and the deal row shows
  the commitment values; layout, named controls and 24 px targets, Persian RTL
  switch, screenshots and clean console are checked on the panel.

### 2.4 First run and correction (`2379174`)

Job `156196993253` (run `50620553713`) on `0d9d736` failed only in test
fixtures: the new owner-made offer used supplier `SUP-000001`, so the supplier
account in `scopeTest` saw two offers instead of one (changed to `SUP-000003`);
and in the PostgreSQL test account C is deliberately revoked before the restart,
so its post-restart state is 401 rather than 200 (the expectation is 401; C's
isolation is checked while active before the restart).

### 2.5 CI on `2379174` — job `156199624271`: **GREEN**

Run `50621389466`, job `156199624271` — **success**: `offline-test` 14,
`stage-b-pg` **160** (was 157), `backup-pg` **15**, `stage-b-pg-flow` **70**
(was 69), `browser-test` **330** (was 327), `firefox-test` **92**,
`outbox-test` **15**; artifact `browser-shots` 22 files, 2,805,390 bytes, ID
`17363877105`, SHA256
`a967d94243047c91be318082bdcdbd89efe0542c257aa55c3ca7cacea9154429`. The
Stage A suites passed in the same job (`selftest` 968, `store-test`,
`http-test`, `stage-a-gap` 15).

## 2b. Rows 166 and 248 — multi-owner and manager access review

The round-57 tests were kept: a second owner account with its own authenticator
and account id (not `USR-OWNER`), same-name accounts, a manager with
`records:all` who is not the owner, the 403 refusals and the PostgreSQL restart
checks. The code review of `personOf`, the `USR-OWNER` fallback and ticket
ownership found no new executable defect in multi-owner or manager access; no
duplicate tests were added. Both rows remain partial for the other scoped
lists.

## 3. The 321-item table

| Status | Count | Share of 321 |
|---|---|---|
| complete | 208 | 64.8 % |
| partial | 97 | 30.2 % |
| not done | 13 | 4.0 % |
| owner | 3 | 0.9 % |
| **sum** | **321** | **99.9 % rounded (100.0 % exact)** |

One row changed in this round: **154** (partial → complete). Rows 80, 253 and
254 remain partial only for `OWNER_MFA_SECRET`; rows 166, 196 and 248 stay
partial. No closed row was reopened.

## 4. What remains

- **97 partial and 13 not-done items** in
  `docs/IRX-ROUND-43-RECONCILIATION-321.md`; the next technical work stays
  on ownership separation in the remaining scoped lists, complete trade and
  service flows, module integration, PostgreSQL persistence, mobile-first UI
  gaps, and real Backup/Restore on Dev when the owner provides the keys.
- **Owner-blocked:** rows 80/253/254 need `OWNER_MFA_SECRET`; real
  Backup/Restore on Dev needs `DATABASE_URL_DEV` and `BACKUP_SIGNING_KEY`;
  Preview publish, Merge, Deploy, real migration and Secret changes remain the
  owner's decision.
- Acquisition stays paused; no real message or payment was sent; the two
  untracked files and the `../irx` repository were left untouched.

## 5. What was and was not checked

Every code and test check ran in GitHub Actions CI on the pushed commits (no
shell on this device): the job results and counts are from the job logs; the
exact counts of the Stage A suites in the green jobs were above the tail of
the log and are recorded only as passed with the job's success (the failed job
log did show `selftest` 968 passed). Safari/WebKit and real phone/desktop
devices were not run; no real migration, live backup, restore, merge, deploy
or publishing was done.
