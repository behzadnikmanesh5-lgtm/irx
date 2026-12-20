# IRX — ROUND 55: ROUND 53 CI CONFIRMED GREEN AND IRX_ERROR CLOSED; MEETING ROOM WITH TEN PARTICIPANTS ADDED TO THE POSTGRESQL-RESTART AND CHROME TESTS — REPORT

Branch: `stage-b/verify`. Code and tests: commit `7ca3463`; documentation
commit under this file.

## 1. CI — job `155999332911` on `cb678a0` (round 54): **GREEN**

Run `50557243459`, job `155999332911` — **success**:
`offline-test` 14, `stage-b-pg` **153**, `backup-pg` **15**,
`stage-b-pg-flow` **69**, `browser-test` **303** (was 291; the six new
IRX_ERROR checks times two viewports — the refused listing's reference, the
copy of the id, an answer with no `requestId` showing its message alone, a
refused copy turning the button back to the id with no second error, and a
successful answer with no error or reference; Chrome/159.0.8154.58, phone
430×932 and desktop 1280×800), `firefox-test` **90**, `outbox-test` **15**,
artifact `browser-shots` 20 files, 2,548,508 bytes, ID `17337343445`,
SHA256 `8d125b3bcb5ef8482411d85773f1e0533cf222729f21741e40f7aa65c649394b`.
The Stage A suites step (selftest, store-test, http-test, stage-a-gap) passed
in the same job (its counts are above the log tail).

The two failures of round 53 (job `155993298687`, run `50555310458`) were
fixed in `cb678a0` and are not repeated here (the 429 owner-password window
and the portal listing's copy button on `#myLstErr`).

**IRX_ERROR is closed:** its implementation, its pages and its tests are
green; no test or defect remains for it.

## 2. Row 174 — meeting room with at least ten participants

Feature already existed (server/meetings.js supports 10..50, UI form and room,
HTTP test with 11 participants in round 46). The missing evidence was the real
PostgreSQL restart and the real browser:

- `tools/stage-b-pg-test.js`: a second meeting is created with ten invited
  participants beside the organizer (eleven rows, counts total 11), read from
  the list and, after the restart on the same disposable PostgreSQL, read back
  with its eleven people (ten attendees and "PG Guest 10").
- `tools/browser-test.js`: a new `meetingsScenario` at phone 430×932 and
  desktop 1280×800 signs in as the owner, creates "Browser ten-person room"
  through the page's own form with ten participant lines, reads the card with
  `✓ 1 / ✗ 0 / 11`, opens the room to eleven rows including "Browser Guest
  10", checks layout, control names and target sizes, the Persian RTL switch
  without overflow, saves a screenshot and checks a clean console.

Result of CI on `7ca3463`: not yet reported when this file was written; row
174 is moved to complete only with that result in the next report.

## 3. The 321-item table

Unchanged in this report: **206 / 99 / 13 / 3** (sum 321). Row 174 is
candidate to move to complete once job on `7ca3463` is green.

## 4. What remains

- The 99 partial and 13 not-done items; owner keys `OWNER_MFA_SECRET`,
  `DATABASE_URL_DEV` + signing key, Preview publish / Merge; Safari/WebKit
  and real iOS/Android devices; Acquisition stays paused.
