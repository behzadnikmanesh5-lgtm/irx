# IRX — ROUND 49: THE PUBLIC CATALOGUE'S FILTER DRIVEN IN A REAL FIREFOX, THE SIGN-IN WINDOW AND THE AUTHENTICATOR STEP PROVEN ACROSS A POSTGRESQL RESTART, AND A MISSING REQUIRE FOUND AND FIXED — REPORT

Branch: `stage-b/verify`. Code and tests: commits `17d0dc9` and `bbde51b`; the
documentation commit is the one under this file. Nothing was merged to `main`;
no Deploy, no Preview publish, no real migration, no Secret change, no cost, no
real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with its
number), **Postgres** (executed against the disposable PostgreSQL 16.16 in CI),
**Browser/Chrome** or **Browser/Firefox** (executed in the real engine in CI, with the
measured viewport), **Code** (read in the tree, not executed), or **Owner** (needs
the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50528231065`, job `155908607871` — success, 1m 44s, Node v22.24.0** on commit
`bbde51b` (run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50528231065).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (with the stored-step check of the second factor) | passed, exit 0 | Run |
| `store-test`, `http-test`, `stage-a-gap-test` | passed, exit 0 | Run |
| `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, isolation; the sign-in window and the authenticator step proven across the restart) | **57 checks passed** (was 54) | Postgres |
| `browser-test` (Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800) | **291 checks passed** | Browser/Chrome |
| `firefox-test` (Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846) | **90 checks passed** (was 76) — the public catalogue's filter now driven at both sizes | Browser/Firefox |
| Artifact `browser-shots` | 20 files, 2,555,195 bytes, artifact ID `17325353695`, SHA256 `884af6831150245e219db1355b736edb2bd4b4099e162a7278e92486ac4dc85d` | Run |

One failed run stood between the first push and the green one — run `50525838922` /
job `155901170172`, only `stage-b-pg-flow-test`: the sign-in window of one address
was closed before the restart and read back open after it
(`[401,"this code was already used; wait for the next one",200,null,200]`; the
authenticator step itself was refused correctly). The cause was a real defect in
`server/auth.js` (§3). In that run `selftest`, `store-test`, `http-test`,
`stage-a-gap-test`, `outbox-test`, `offline-test`, `stage-b-pg` (153),
`backup-pg` (15), `browser-test` (291) and `firefox-test` (90) had passed.

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. The public catalogue's filter in a real Firefox

`tools/firefox-test.js`: new `catalogueSuite` after each `portalSuite` (desktop and
phone), 7 checks per label (**Browser/Firefox**, 90 checks, +14):

- the catalogue loads with its filter and every card; the count line names the
  number of cards (at least three);
- the search "saffron" leaves only the two matching cards;
- a search with no match hides every card and shows the no-match text;
- the market "rugs" leaves only that market's two cards;
- the origin "IR" keeps every card;
- the Persian catalogue filters in RTL with its own word ("زعفران", two cards) and
  has no horizontal overflow.

The page is static and needs no account; the window is the one `pageSuite` set for
that label, so the same checks run at the desktop and the phone size. The filter is
the page's own inline script: no request is made for any of these checks.

---

## 3. PostgreSQL — the sign-in window and the authenticator step across a restart, and the defect found

### 3a. The defect: the sign-in gate never loaded the database module

The round-41 work added the durable sign-in window (`irx:rate:login:<address>`) and
the durable authenticator step (`irx:totp:<scope>`) to `meta`, and `server/mfa.js`
loaded `./db.js` for its own. `server/auth.js` called `db.readMeta`, `db.writeMeta`
and `db.deleteMeta` **without requiring `./db.js`**: every call threw a
`ReferenceError` that the surrounding `try/catch` swallowed into a `console.error`
line, so on PostgreSQL the window was only ever in the process memory. The
in-memory suites could not see it (no database: the window is memory-only by
design) and the PostgreSQL suites never tried a wrong password. A scan of the 24
modules that call `db.*` against the 23 that require `./db.js` named the one file
(`server/auth.js`; **Code**).

Fixed in `bbde51b` with one line — `const db = require("./db.js");` in
`server/auth.js` — and proved by the new PostgreSQL checks below (**Postgres**).

### 3b. The new checks (`tools/stage-b-pg-flow-test.js`, 54 → 57 checks)

- **Before the restart**: five wrong owner passwords from one address
  (`x-forwarded-for: 203.0.113.77`) are each refused 401, the sixth attempt from
  that address is refused 429 even with the right password; the window is written
  to `meta` as it closes (**Postgres**).
- **Before the restart**: a `finance` account is invited, accepts the invitation
  with its own authenticator secret and a code, signs in once with that code, and
  the same code a second time is refused (`401`, `mfa:true`, “this code was already
  used; wait for the next one”); the accepted step is the row `irx:totp:acc:<id>`
  (**Postgres**).
- **After a real restart** (the process killed and started again on the same
  database): the same code is still refused, the next step's code signs in the
  account, and the same address is still closed (429) — the window and the step
  are read from the database, not from the process (**Postgres**).

`server/mfa.js`'s header comment now states this exactly: without a database the
step lives in the process only; with a database attached the sign-in uses
`verifyStored` and `meta` makes it survive a restart or a second instance; and the
PostgreSQL suite is where that is proved (**Code**).

---

## 4. The stored step in the pure-rule suite

`tools/selftest.js`: one new check of the rule `verifyStored` relies on: a code
whose step the database already holds is refused (as after a restart), and with no
stored step the same code is accepted (**Run**, `selftest`).

---

## 5. The 321-item table of record — the corrected split

No row changed status in this round. Counting the table itself row by row
(**Code**, read from `docs/IRX-ROUND-43-RECONCILIATION-321.md`) gives **205 complete
(63.9 %), 100 partial (31.2 %), 13 not done (4.0 %), 3 owner (0.9 %)** — sum 321,
the percentages sum 100.0. The headline carried since round 46 had one row in the
wrong column: row 130 moved from «نیست» to «جزئی» in round 41, and the headline had
kept it in «نیست» (partial 103 + 1 = 104, not done 14 − 1 = 13; after round 48's
four rows, 100 partial and 13 not done). The correction is recorded in §2 of that
document; no closed item was reopened.

Evidence notes strengthened in this round: row **254** (the sign-in window and the
authenticator step are read from `meta` after a restart — the 57 PostgreSQL
checks; the remaining reason to keep it partial is named: `trade` has no second
factor and the owner's own second factor is not switched on — row 80), row **80**
(the durable step proven on PostgreSQL), and row **224** (the catalogue's filter
now also runs in Firefox 162.0 at both sizes, 90 checks).

## 6. What remains (the reason)

- The 100 partial items of the 321 table, each with its note (for example 20, 30,
  46, 141, 142, 144, 145, 177, 214, 215, 240, 242, 243) and the 13 not-done items
  with their reasons.
- **Tests not run:** Safari/WebKit desktop, a real iOS or Android device, Firefox
  on a real device; the public catalogue's filter in Chrome and Firefox is now
  run, but not in Safari; the owner's own second factor needs
  `OWNER_MFA_SECRET` (**Owner**); Backup/Restore against the owner's real Dev
  branch (`DATABASE_URL_DEV` and the signing key); Preview publish and Merge to
  `main` (the owner's permission); Acquisition stays paused (OD-16/OD-19).

## 7. Decisions, keys and permissions needed from the owner (exactly)

1. **Owner keys:** `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`
   (advisory `secondFactor`), `DATABASE_URL_DEV` (advisory `restoreSeparate` and the
   real backup/restore), `BACKUP_SIGNING_KEY` (advisory `backupSigning`),
   `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`,
   `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY`.
2. **Publishing:** permission to publish the Preview and to Merge to `main`.
3. **Business/legal (unchanged):** 25 % vs 30 % reward cap (OD-02), official sanctions
   source (M-66, 1.14), the contract's final legal text (2.12), the live market data
   source and licence (M-70/M-71), the representative agreement and payment policy
   (OD-14/OD-15), the minimum margin, the one-or-two-interfaces decision (M-87), the
   anonymous negotiation room (M-55, M-78).
4. **Acquisition** stays paused until the owner restarts it.

## 8. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret
  change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is
  from the job logs named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
