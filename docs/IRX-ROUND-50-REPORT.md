# IRX — ROUND 50: THE TRADE DESK ON THE SECOND-FACTOR LIST, THE AWARDED REVERSE AUCTION AND ITS BID VERSIONS ACROSS A POSTGRESQL RESTART, AND A FOREIGN-KEY DEFECT OF THE AUCTION FOUND AND FIXED — REPORT

Branch: `stage-b/verify`. Code and tests: commits `da16696`, `32230c0` and
`ff28ed1`; the documentation commit is the one under this file. Nothing was
merged to `main`; no Deploy, no Preview publish, no real migration, no Secret
change, no cost, no real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with its
number), **Postgres** (executed against the disposable PostgreSQL 16.16 in CI),
**Browser/Chrome** or **Browser/Firefox** (executed in the real engine in CI, with the
measured viewport), **Code** (read in the tree, not executed), or **Owner** (needs
the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50533998239`, job `155926651485` — success, Node v22.24.0** on commit
`ff28ed1` (run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50533998239).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (with the trade second-factor checks) | **954 checks passed**, exit 0 | Run (job `155925443719` at `32230c0`; passed again in job `155926651485`) |
| `store-test` (role change to a low-risk role, role changed elsewhere, expiry, outage) | passed, exit 0 | Run (job `155925443719`) |
| `http-test` (trade and sales accounts, the accounts page) | passed, exit 0 | Run (job `155926651485`) |
| `stage-a-gap-test` (**15**), `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, isolation; the auction, the sign-in window and the authenticator step proven across the restart) | **59 checks passed** (was 57) | Postgres |
| `browser-test` (Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800) | **291 checks passed** | Browser/Chrome |
| `firefox-test` (Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846) | **90 checks passed** | Browser/Firefox |
| Artifact `browser-shots` | 20 files, 2,552,308 bytes, artifact ID `17328012403`, SHA256 `f81fa5ed8615beb6bec27d6aee271106647d83f67fb2ac6cd65b68320b1e11d9` | Run |

Two failed runs stood between the first push and the green one:

- Run `50532887302` / job `155923190031` (on `da16696`): `store-test`
  (`a role change succeeds for a low-risk role` — the test moved an account to
  `trade`, which now needs an authenticator), `http-test` (`a trade account signs
  in with its password alone` — the role-based test expected one factor) and
  `stage-b-pg-flow-test` (the new auction checks: `auction-create` answered 503).
  The server log showed the real cause: `insert or update on table "auctions"
  violates foreign key constraint "auctions_buyer_id_fkey"` — `Key (buyer_id) =
  (owner) is not present in table "buyers"` (§3). `selftest` (954),
  `stage-b-pg` (153), `backup-pg` (15), `browser-test` (291) and `firefox-test`
  (90) had passed in that run.
- Run `50533617630` / job `155925443719` (on `32230c0`): only `http-test`, one
  check: the cost test read `trade.accepted === 428`, but the helper records the
  status of its last accept call (200 after the code), so the authenticator it
  returned is the sign of the role; fixed in `ff28ed1`. `selftest` (954),
  `store-test` (`exit 0`), `stage-b-pg` (153), `backup-pg` (15),
  `stage-b-pg-flow` (59), `browser-test` (291) and `firefox-test` (90) passed in
  that run.

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. MFA coverage — the trade desk joins the second-factor list (rows 80 and 253)

`server/rbac.js`: `SECOND_FACTOR` is now `["owner", "manager", "finance",
"compliance", "trade"]`. The comment states the test the list was always for: a
role that may hand out an account, **replace records**, read or move money or
sign off compliance. The trade desk holds `records:all` and `records:write` —
every row of the company and the right to replace it — so it is on the list with
the manager, the finance and the compliance roles (the roadmap's A14; **Code**).

- `tools/selftest.js` (4 new checks, **Run** 954): the trade role needs a second
  factor and the sales, supplier and auditor roles do not; a trade invitation
  answers 428 with a secret; the account is active only once a code from that
  secret arrives; the trade account signs in with its password and its own code.
- `tools/http-test.js`: in the owner-lists scenario a trade account is invited
  through HTTP, answers 428 with its secret, activates with the code and signs in
  with its own code (the response names the role `trade` and `mfa:true`); in the
  cost scenario a trade account proves its authenticator and a sales account
  still signs in with its password alone and gets no secret (**Run**).
- `irx-accounts.html`: the sentence on the accounts page no longer says “Seven
  roles sign in with one factor” as a fixed word — it names the roles the server
  lists as needing an authenticator and counts the others from the same list
  (`ALL_ROLES.length − secondFactor.length`; **Code**).
- `store-test`: the role-change check that asks for “a low-risk role” moves the
  account to `supplier` instead of `trade`, and the fabricated session for the
  expiry check carries that role (**Run**).

What remains for the row: the owner's own second factor is not switched on
because `OWNER_MFA_SECRET` is not set (the owner's key; row 80 stays partial).

---

## 3. PostgreSQL — the awarded reverse auction across a restart, and a foreign-key defect found and fixed

### 3a. The defect: `auction-create` wrote the word “owner” into `buyer_id`

`auction-create` in `server/actions.js` took `cleanText(action.buyerId, 80) ||
"owner"` for the auction's buyer. In memory that was harmless. On PostgreSQL
`auctions.buyer_id` is a key into `buyers` (migration 002:
`buyer_id text references buyers (id) on delete set null`), and the seed book has
no buyer whose id is `owner`: the insert failed the foreign key, the whole change
rolled back and the route answered 503 (the server log of job `155923190031`
names the constraint; **Postgres**, **Code**).

`32230c0`: the auction now takes the buyer of its case — the buyer of the RFQ the
case was opened for — and only if the case has none, the first buyer row the
book holds, so the row always points at a real buyer (`server/actions.js`).

### 3b. The new checks (`tools/stage-b-pg-flow-test.js`, 57 → 59 checks; **Postgres**)

- **Before the restart**: a public RFQ is taken; the owner creates the reverse
  auction on it as a draft; invites the supplier `SUP-000002`, records its
  acceptance of the rules and opens the round (`running`); the supplier places a
  sealed bid (version 1, 1150 USD) and a second price (version 2, 1130 USD); the
  owner awards the first bid with a reason.
- **After a real restart** (the process killed and started again on the same
  database): the auction reads back `awarded` with the chosen bid and the
  owner's reason; both bid versions read back with their prices (1150 and 1130)
  and the same supplier; the supplier's participation reads back `accepted` — all
  from the trade tables of migration 002 (`auctions`, `auction_participants`,
  `auction_bids`), not from the process.

---

## 4. The 321-item table of record

No row changed status in this round: **205 complete (63.9 %), 100 partial
(31.2 %), 13 not done (4.0 %), 3 owner (0.9 %)** — sum 321, the percentages sum
100.0. The notes of rows **80, 253 and 254** were strengthened: the trade desk
now needs a second factor (the remaining reason for rows 80 and 253 is the
owner's key), and the durable sign-in window and authenticator step of round 49
stay recorded. No closed item was reopened; the round-44–49 rows are untouched.

## 5. What remains (the reason)

- The 100 partial items of the 321 table, each with its note (for example 20, 30,
  46, 141, 142, 144, 145, 177, 214, 215, 240, 242, 243) and the 13 not-done items
  with their reasons.
- **Tests not run / owner:** the owner's own second factor needs
  `OWNER_MFA_SECRET` (**Owner**); Safari/WebKit desktop, a real iOS or Android
  device, Firefox on a real device; Backup/Restore against the owner's real Dev
  branch (`DATABASE_URL_DEV` and the signing key); Preview publish and Merge to
  `main` (the owner's permission); Acquisition stays paused (OD-16/OD-19).

## 6. Decisions, keys and permissions needed from the owner (exactly)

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

## 7. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret
  change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is
  from the job logs named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
