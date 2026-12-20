# IRX — ROUND 57: DOCS JOB RESOLVED (FIREFOX PORTAL RACE); TICKET OWNERSHIP REVIEWED AND COVERED FOR MULTI-OWNER AND MANAGER ROLES — REPORT

Branch: `stage-b/verify`. Code and tests: commits `98addc3`, `3d12ff2`,
`92a0ebf`; documentation commit under this file.

## 1. Result of job `156014389081` on documentation commit `2560e77`

The job failed in `Stage B cross-engine browser suite (real Firefox, phone and
desktop)`, not in the documentation steps:

- `portal-firefox/desktop: the buyer creates a list in the portal in Firefox`
- `phone: the owner gate is served, RTL and fits the window`
- `firefox test completes (webdriver: javascript error … p is null)`

Real cause: the Firefox portal test waited for a listing row that the buyer's
sign-in read already put on the page, then filled `#mlName` and submitted it.
The search request sent just before was still running; its answer rebuilt the
portal form from state, clearing the list name, so list creation was refused with
an empty name. The Chrome suite already guarded against this by filtering the
wrong path first (hiding the row) and only then searching for the export path.
`tools/firefox-test.js` now does the same and adds the matching filter check
(`98addc3`). The phone gate and WebDriver failures were cascades from the early
return that left the buyer signed in.

### CI on `98addc3` — job `156140103386`: **GREEN**

Run `50602399234`, job `156140103386` — **success**: `offline-test` 14,
`stage-b-pg` **157**, `backup-pg` **15**, `stage-b-pg-flow` **69**,
`browser-test` **327**, `firefox-test` **92** (was 90; the filter check at both
sizes), `outbox-test` **15**; artifact `browser-shots` 22 files, 2,727,778 bytes,
ID `17356133874`, SHA256
`af6cabe70e658f4cf23b350c2cefeb39202431c6c0020b94002f5492c4bfe713`. The
Stage A suites passed in the same job (their counts are above the log tail).

## 2. Ticket ownership: review and added coverage

### 2.1 Review of `personOf` and the owner fallback

- `server/index.js` `personOf(req)` reads `auth.session(req)` and builds the
  scope person with `id: who ? who.accountId : ""`. `auth.session` reads the
  session record's `uid`, so an account session carries its own `USR-…` id and
  never another account's.
- In `/api/tickets`, `ticketWho.id` is `ticketActor.id`; the value
  `USR-OWNER` is used only when `ticketActor.id` is empty and the role is
  `owner` — the open server or the write key, which are the owner's own key.
  No manager, sales, supplier or other role can receive `USR-OWNER`: a session
  without an account id gets `""` rather than the owner's id.
- `server/tickets.js` `owns` gives `records:all` roles (owner, manager, trade,
  finance) every ticket, and every other role only tickets whose `byId` is its
  own account id; `reply` and `close` both check it. Reading, replying and
  closing were already covered for same-name accounts, sales/supplier without
  `records:all`, owner with `records:all`, and the PostgreSQL restart. Manager
  (a non-owner with `records:all`) and a second owner account had no direct
  ticket test.

### 2.2 Added tests (`3d12ff2`, fixed in `92a0ebf`)

- `tools/http-test.js` `identityTest`: the manager (Sara, role `manager`, not the
  owner) reads, replies to and closes a ticket opened by the sales account
  (Reza); the ticket's `byId` is Reza's account id and not `USR-OWNER`; Reza
  reads it closed. No extra account or invitation is created, so the invitation
  rate limit is unchanged.
- `tools/http-test.js` `collectionLedgerTest`: a second `owner` account
  (owner.two@example.com, its own authenticator, its own account id different
  from `USR-OWNER`) is invited (428 with its own secret), activated, signed in,
  opens a ticket whose `byId` is its own id and which the sales account does not
  see; it reads and answers the sales account's ticket; the first owner closes
  the second owner's ticket by `records:all`. The count of accepted invitations
  stays under the route's 10-per-hour limit.
- The first run of these checks (`3d12ff2`, job `156142448989`, run
  `50603158434`) failed only because this suite's `askC` helper returns no
  parsed `body`; the checks parsed `JSON.parse(text)` instead (`92a0ebf`).

### 2.3 CI on `92a0ebf` — job `156175410378`: **GREEN**

Run `50613638913`, job `156175410378` — **success**: `offline-test` 14,
`stage-b-pg` **157**, `backup-pg` **15**, `stage-b-pg-flow` **69**,
`browser-test` **327**, `firefox-test` **92**, `outbox-test` **15**; artifact
`browser-shots` 22 files, 2,726,459 bytes, ID `17360584282`, SHA256
`c024dfa0cf442ec155936098da07ecb3e5e753ac1fd5c9f46e5c26338f7e2f19`. The
Stage A suites (selftest, store-test, http-test, stage-a-gap) passed in the same
job (their counts are above the log tail).

## 3. The 321-item table

Unchanged in this round: **207 complete (64.5 %), 98 partial (30.5 %),
13 not done (4.0 %), 3 owner (0.9 %)**; sum 321, exact share sum 100.0 %.

- Row **174** stays complete; the meetings page fixes and the ticket ownership
  fix stay closed (no new real defect).
- Rows **80, 253 and 254** stay partial only for `OWNER_MFA_SECRET`; their
  evidence now also names the multi-owner and manager ticket checks.
- Rows **166 and 248** stay partial; their evidence now names the same checks.
- No closed row was reopened.

## 4. What remains

- **98 partial and 13 not-done items** in
  `docs/IRX-ROUND-43-RECONCILIATION-321.md`; next technical work stays on
  ownership separation in the remaining lists, complete trade and service flows,
  PostgreSQL persistence, mobile-first UI gaps, real Backup/Restore on Dev when
  the owner provides the keys.
- **Owner-blocked:** rows 80/253/254 need `OWNER_MFA_SECRET`; real
  Backup/Restore on Dev needs `DATABASE_URL_DEV` and `BACKUP_SIGNING_KEY`;
  Preview publish, Merge, Deploy, real migration and Secret changes remain the
  owner's decision.
- Acquisition stays paused; no real message or payment was sent; the two
  untracked files and the `../irx` repository were left untouched.

## 5. What was and was not checked

Every code and test check ran in GitHub Actions CI on the pushed commits (no
shell on this device): the job results and counts are from the job logs; the
exact counts of the Stage A suites in the green jobs were above the tail of the
log and are recorded only as passed with the job's success. Safari/WebKit and
real phone/desktop devices were not run; no real migration, live backup,
restore, merge, deploy or publishing was done.
