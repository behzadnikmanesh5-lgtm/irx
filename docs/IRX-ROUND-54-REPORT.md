# IRX — ROUND 54: CI OF ROUND 53 FIXED, AND THE ERROR REFERENCE WIRED INTO THE REMAINING PAGES — REPORT

Branch: `stage-b/verify`. Code and tests: commit `cb678a0`; documentation
commit under this file. Nothing merged to `main`; no Deploy, Preview publish,
real migration, Secret change, cost, real message or payment; Acquisition
stayed paused; the two untracked files stay untracked.

## 1. CI of round 53 — job `155993298687` (run `50555310458`) was RED

Two real causes, both found from the job log and fixed in `cb678a0`:

1. `tools/http-test.js` `traceableErrorTest`: `a 429 answer carries its
   request id...` got **no 429**. The loop sent `{email, password}` so the
   login went to the account branch (`accountSignin`, ten wrong passwords lock
   an account) instead of the owner-password branch whose five-per-address
   window answers 429. Fixed: the loop sends `{password: "wrong-owner-"+i}`
   (no e-mail), so the sixth answer is 429 with header/body id and its line.
2. `tools/browser-test.js` `portalListingsScenario` (phone and desktop): `the
   refused listing shows its request id as a reference` and `the reference
   copies...` failed — `irx-portal.html` printed `S.lstErr` as text, so
   `#myLstErr` had no `button[data-irxref]`. Fixed: the portal keeps
   `S.lstErrBody` (the last listing error's answer), clears it on success,
   cancel and edit, and calls `IRX_ERROR.show(node("myLstErr"), ...)` after
   each render, so the message is a text node and the reference is a copyable
   button.

Other suites in that run passed: `selftest` 965, `store-test`, `stage-a-gap`
15, `outbox` 15, `stage-b-pg` 153, `backup-pg` 15, `stage-b-pg-flow` 69.

## 2. What changed in round 54 (`cb678a0`; **Code**)

`irx-error.js` is loaded by `irx-command.html`, `irx-accounts.html`,
`irx-supplier.html`, `irx-company.html`, `irx-cost.html`, `irx-reps.html`,
`irx-invite.html` and `irx-db.html` (one helper, loaded once per page, no
second definition). Their error paths pass the server's answer through
`IRX_ERROR.text`/`show` with the page's own localized fallback kept when
there is no `requestId` (for example the 429/400 line in accounts, the whole
`replace_all` patterns of entities/parties/invoices/payouts in the command
center, the company, sign-in and cost lines). A successful answer is not
touched; no stack, SQL, token, connection string or record is drawn.

## 3. Tests (written; result of job `155999332911` on `cb678a0` was still
running when this report was written — not claimed as passed)

- `http-test`: the 429 check now uses the owner password window (above).
- `browser-test`: portal listing 400 shows the reference and copies the id;
  an answer with **no** `requestId` shows only its message; a **refused copy**
  (`writeText` rejects and `execCommand` returns false) puts the button back
  to the id with `data-copied="0"` and no second error; a successful answer
  shows no error and no reference. Run at phone 430×932 and desktop 1280×800.
- Pages without `irx-error.js` (the generated catalogue and product pages,
  `irx.html`) keep their own behaviour; the existing browser and site tests
  are the regression.

## 4. The 321-item table

No row status changed: **206 / 99 / 13 / 3** (sum 321).

## 5. What remains

- The 99 partial and 13 not-done items; owner keys `OWNER_MFA_SECRET`,
  `DATABASE_URL_DEV` + signing key, Preview publish / Merge; Safari and real
  iOS/Android devices; Acquisition paused.
