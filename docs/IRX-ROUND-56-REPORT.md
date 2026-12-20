# IRX — ROUND 56: ROW 174 CLOSED AFTER REAL MEETING-ROOM FIXES; SUPPORT TICKET OWNERSHIP KEYED TO THE ACCOUNT ID — REPORT

Branch: `stage-b/verify`. Code and tests: commits `d153dfd`, `2aef8d4`,
`8b9233c`; documentation commit under this file.

## 1. Row 174 — meeting room with at least ten participants: complete

The feature already existed (`server/meetings.js`: `MANDATORY_SUPPORTED = 10`,
`MAX_PARTICIPANTS = 50`, counts and invitations; the HTTP test in round 46
created eleven people). Round 55 added the two missing proofs and left the row
open until CI reported.

### 1.1 Round 55 job `156002110535` on `7ca3463` — failed

Run `50558112534`: the PostgreSQL step passed **155 checks** (including
`PG ten-person room` with ten attendees, `counts.total = 11`, and reading it
back after the real restart with eleven people and "PG Guest 10"), and the
browser step failed only on:

`meetings/phone|desktop: a meeting room is created with ten participants (eleven people in the room)`

Two real defects in `irx-meetings.html` were behind it, both fixed:

1. **`d153dfd` — the page wired its forms before it drew them.** `loadAll()`
   called `wireForms()` and then `render()`, and `render()` replaces `#app` with
   new markup. The submit listeners stayed on the discarded nodes, so submitting
   `#mk` did a native GET navigation instead of posting. `wireForms()` now runs
   at the end of `render()`, after the new forms exist; the early call in
   `loadAll()` is gone. The browser test now prints the error line and the URL
   query if the created room is ever missing.
2. **`d153dfd` / `2aef8d4` — the language switch and the page head.** Job
   `156005574700` on `d153dfd` (run `50559184692`) passed the creation, the
   eleven-row room table, layout and accessibility, then failed in the shared
   `checkLanguageToggle`: `pressed:null` on `[data-lang='fa']`. The meetings
   page toggled a class only; it now writes `aria-pressed="true|false"` on both
   language buttons like the company, supplier, portal and command pages, and
   loads the same `data:,` favicon so the page produces no 404 console error.

### 1.2 Job `156007627515` on `2aef8d4` — **GREEN**

Run `50559834898`, job `156007627515` — **success**:
`offline-test` 14, `stage-b-pg` **155**, `backup-pg` **15**,
`stage-b-pg-flow` **69**, `browser-test` **327** (Chrome/159.0.8154.58,
phone 430×932 and desktop 1280×800, screenshots in `browser-shots/`),
`firefox-test` **90**, `outbox-test` **15**; artifact `browser-shots` 22 files,
2,724,427 bytes, ID `17338477137`, SHA256
`67409ff0c2a32a114422646078225f11d70295f68b95e3a48fbb27bdc77c34e1`. The
Stage A suites (selftest, store-test, http-test, stage-a-gap) passed in the same
job (their counts are above the log tail).

### 1.3 What the two proofs check

- **PostgreSQL and restart** (`tools/stage-b-pg-test.js`): `pgMeetTen` creates
  "PG ten-person room" with ten invited people beside the organizer; the view
  has eleven rows, `counts.total === 11` and ten `attendee`/`invited` rows, and
  the list carries it. `pgMeetTenStill`, on the restarted server against the
  same disposable PostgreSQL, reads it by id: eleven participants, ten
  attendees and "PG Guest 10".
- **Real Chrome** (`tools/browser-test.js`, `meetingsScenario`, phone and
  desktop): the owner signs in on `/irx-meetings.html`, fills the page's own
  form with "Browser ten-person room", UTC, a future date-time, 60 minutes and
  ten `Browser Guest N | time zone` lines; the card reads
  `✓ 1 / ✗ 0 / 11`; opening the room shows eleven rows including
  "Browser Guest 10"; layout, named controls of at least 24 px, the Persian RTL
  switch without overflow, a screenshot and a clean console are checked.

Row **174** is moved from partial to complete; the table of record becomes
**207 complete / 98 partial / 13 not-done / 3 owner** (sum 321).

## 2. Support ticket ownership — real defect found and fixed

While auditing account data separation across routes, `/api/tickets` was found
to pass `{ id: actorName(req), role: roleOf(req) }`. `server/tickets.js`
matches ownership by the stable account id stored in `record.byId`; a display
name is not unique. Two accounts with the same display name could therefore
read each other's tickets, and `close` checked `records:write` without checking
ownership, so a same-name `sales` account could also close another person's
ticket (and read it in the response).

Fixed in `8b9233c`:

- `server/index.js`: `/api/tickets` builds the caller from `personOf(req)` and
  uses the stable account id; when there is no account behind an owner process
  (write key or open server) the fixed owner id `USR-OWNER` is used.
- `server/tickets.js`: `close` now requires `owns(record, actor)`; a role
  without `records:all` closing another account's ticket receives 403
  `records:own` ("this ticket is not this account's"). The header comment says
  so.
- Tests: `tools/selftest.js` adds "another account does not close this ticket";
  `tools/http-test.js` (`collectionLedgerTest`) adds five checks: the ticket's
  `byId` is an account id and not "Sara Sales"; a second account with the same
  display name "Sara Sales" (`sara.twin@example.com`) lists none of the first
  account's ticket; it is refused a reply (403) and a close (403); the account
  that opened the ticket closes it with its reason (200, closed);
  `tools/stage-b-pg-test.js` adds two checks: the same-name pair on PostgreSQL
  (creation with the account id in `byId`, list separation, reply and close
  403) and reading after the real restart (twin A still reads its ticket, twin
  B lists none).

### CI on `8b9233c` — job `156009363506`: **GREEN**

Run `50560383485`, job `156009363506` — **success**:
`offline-test` 14, `stage-b-pg` **157** (was 155; the two new same-name checks),
`backup-pg` **15**, `stage-b-pg-flow` **69**, `browser-test` **327**,
`firefox-test` **90**, `outbox-test` **15**; artifact `browser-shots` 22 files,
2,731,304 bytes, ID `17339141074`, SHA256
`1213f7fa93eef7297ed0a76bb21dd7215e29e1c65bbac97ffe10a02998dc507b`. The
Stage A suites (selftest, store-test, http-test, stage-a-gap) passed in the same
job (their counts are above the log tail).

Rows **166** and **248** remain partial — the audit of the other scoped lists
is not finished — and their evidence note now names this fix. No closed item was
reopened.

## 2b. MFA coverage for every approved role

`server/rbac.js` `SECOND_FACTOR` is owner, manager, finance, compliance and
trade; sales, supplier and auditor need no second factor. The HTTP test already
covered the manager (own authenticator, password alone refused, code accepted),
the trade role had its module test and finance appeared in the PostgreSQL
restart flow; finance and compliance had no HTTP proof. In `0a54be8` and
`4c8a82f`:

- `tools/selftest.js`: an added check asserts owner, finance and compliance are
  on the second-factor list beside the existing trade/sales/supplier/auditor
  check.
- `tools/http-test.js` (`identityTest`): for `finance` (Neda Finance) and
  `compliance` (Kian Compliance): invitation 200, first acceptance without a
  code answers 428 with `step:"mfa"` and a secret, acceptance with the code
  activates the account (`active`, `mfa`, `mfaRequired` true), the right
  password alone is refused 401 with `mfa:true`, password and code sign in with
  the role and `mfa:true`, and `/api/auth/me` carries the role's rights
  (`finance`: `cost:verify` present and `account:write` absent; `compliance`:
  `doc:verify` present and `records:write` absent). The wrong-code path stays
  checked on the manager invitation in the same test; the route's invitation
  limit (10 accepted requests per address per hour) is respected exactly.

The first CI run of this addition (`0a54be8`, job `156011908008`, run
`50561189168`) failed in the HTTP suite because the two roles added six
`/api/accounts/accept` calls to a test that already used six and the route
takes ten per address per hour; the test was corrected (`4c8a82f`) to two calls
per role. CI on `4c8a82f` — job `156013112838`: **GREEN**

Run `50561568300`, job `156013112838` — **success**: `offline-test` 14,
`stage-b-pg` **157**, `backup-pg` **15**, `stage-b-pg-flow` **69**,
`browser-test` **327**, `firefox-test` **90**, `outbox-test` **15**; artifact
`browser-shots` 22 files, 2,731,265 bytes, ID `17339004172`, SHA256
`9bcbddc84efb406ab367c6af48173a44042b9898844c9eb2c0e70493f83d1030`. The
Stage A suites passed in the same job (their counts are above the log tail).

Rows **80**, **253** and **254** remain partial only because the owner's own
second factor (`OWNER_MFA_SECRET`, a key card) is not turned on; their evidence
notes now name the full coverage. No closed item was reopened.

## 3. The 321-item table

| Status | Count | Share of 321 |
|---|---|---|
| complete | 207 | 64.5 % |
| partial | 98 | 30.5 % |
| not done | 13 | 4.0 % |
| owner | 3 | 0.9 % |
| **sum** | **321** | **99.9 % rounded (100.0 % exact)** |

One row changed in this round: **174** (partial → complete). Rows 44–55 except
174 are unchanged.

## 4. What remains

- **98 partial and 13 not-done items** in
  `docs/IRX-ROUND-43-RECONCILIATION-321.md`; the next technical work stays on
  ownership separation in the remaining lists, MFA coverage for every approved
  role on the real routes, complete trade flows and module integration,
  PostgreSQL persistence across restarts, and mobile-first UI gaps.
- **Owner-blocked:** rows 80/253 need `OWNER_MFA_SECRET`; real Backup/Restore
  on Dev needs `DATABASE_URL_DEV` and `BACKUP_SIGNING_KEY`; Preview publish,
  Merge, Deploy, real migration and Secret changes remain the owner's decision.
- Acquisition stays paused; no real message or payment was sent; the two
  untracked files (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf`
  and `stage-a-package/`) were left untouched.

## 5. What was and was not checked

Every check above ran in GitHub Actions CI on the pushed commits (no shell on
this device): the job results and counts are from the job logs; the exact
counts of the Stage A suites in the green jobs of this round were above the
tail of the log and are recorded only as passed with the job's success.
Safari/WebKit and real
phone/desktop devices were not run; no real migration, live backup, restore,
merge, deploy or publishing was done.
