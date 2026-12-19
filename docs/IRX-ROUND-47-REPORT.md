# IRX — ROUND 47: THE CRUD OF LISTINGS AND MY LISTS COMPLETED (DELETE AND RESTORE), THE PORTAL'S OWN PANELS, AND THE PORTAL DRIVEN AS A REAL USER IN CHROME — REPORT

Branch: `stage-b/verify`. Code and tests: commit `3b2f518`; the two browser-test
corrections: `973d023` and `0d401b7`; the documentation commit is the one under this
file. Nothing was merged to `main`; no Deploy, no Preview publish, no real migration,
no Secret change, no cost, no real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with its
number), **Postgres** (executed against the disposable PostgreSQL 16.16 in CI),
**Browser/Chrome** or **Browser/Firefox** (executed in the real engine in CI, with the
measured viewport), **Code** (read in the tree, not executed), or **Owner** (needs the
owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50513450808`, job `155862623086` — success, 2m 3s, Node v22.24.0** on commit
`0d401b7` (run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50513450808).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (with the delete/restore checks and the new page checks) | passed, exit 0 | Run |
| `store-test` | passed, exit 0 | Run |
| `http-test` (round-46 suite extended with delete/restore) | passed, exit 0 | Run |
| `stage-a-gap-test`, `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, the deleted rows read back and restored) | **54 checks passed** (was 51) | Postgres |
| `browser-test` | **269 checks passed** (was 197), Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800 — the portal's listings and My Lists driven end to end in both viewports | Browser/Chrome |
| `firefox-test` | **51 checks passed**, Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846 | Browser/Firefox |
| Artifact `browser-shots` | 18 files, 2,489,191 bytes, artifact ID `17320350824`, SHA256 `a31dbeed1799aca9b8740f73bc88df5398412231e77042aff4dccadd32012acf` | Run |

One failed run stood between the first push and the green one — run `50513039505` /
job `155861356692`, only `browser-test`: `portal-listings/*: the published listing is
added to the list and shown with its product`. The listing id had been read by a
pattern over the row's text, and the table's cells join without a space, so the country
code came with the id (`LST-…IR`) and `list-add` received the wrong `listingId` (400);
it is now read from the row's own `small` element (`0d401b7`). The list to add to is
chosen by its name from the select's options (`973d023`). In that run `selftest`,
`http-test`, `stage-b-pg` (153), `backup-pg` (15), `stage-b-pg-flow` (54) and
`firefox-test` (51) had already passed.

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. Listings — delete and restore (the CRUD completed)

`server/listings.js` (the `delete` and `restore` actions on `POST /api/listings`):

- **Delete** keeps the record and marks it `deleted` (`deletedAt`, history, audit
  `listing.delete`). The listing leaves the catalogue and every other account's view —
  a direct read by another account is refused 403 — while its own account and the
  company roles read it with `status:"deleted"`. Updating or publishing a deleted
  listing is a conflict (409, “restore it to draft first”). An item of a saved list
  that points at a deleted listing is shown `available:false` (**Run** `selftest`,
  `http-test`; the item rule is **Code**).
- **Restore** puts it back in draft (`listing.restore`); a second restore is a conflict
  (409); publishing it again puts it back in the catalogue with a fresh rank. Another
  supplier cannot restore it (403) (**Run** `selftest`, `http-test`).
- **Across a real restart** (**Postgres** `stage-b-pg-flow-test`, 54 checks): a listing
  deleted before the restart reads back `status:"deleted"` after it and restores to
  draft after it.

## 3. My Lists — soft delete and restore

`irx:mylist:<id>` keeps the record when a list is deleted (`deleted:true`,
`deletedAt`): the list leaves the account's active lists and a direct read answers 404;
its name is free for a new list; `GET /api/listings?kind=mylists&deleted=1` lists the
deleted lists of the account and another account sees none of them. `list-restore`
brings the list back with its items as they were (`mylist.restore`); rename, add and
remove on a deleted list are 404; restore by another account is 403; a second restore
is a conflict (409) (**Run** `selftest`, `http-test`; **Postgres** `stage-b-pg-flow-test`: the
deleted saved list with one item reads back after the restart under `deleted=1`, a
direct read is 404, and the restore brings it back with its item).

## 4. The portal — the supplier's and the customer's own operations

`irx-portal.html`:

- **“My listings”** (for an account that may write): the register/edit form (product,
  country, category, trade path, MOQ, unit, description, specifications), the edit
  button that fills the form from the listing, and the publish / archive / back to
  draft / delete / restore buttons on each row; the server's error is shown in the
  form; an unknown status word is shown as the server sent it.
- **My Lists**: rename (a form per list), delete, and the deleted lists shown
  separately with their restore button; the add form lists only published listings;
  the server's duplicate-name error is shown.
- `textarea` joined the portal's field style.

## 5. The portal driven as a real user in Chrome

New `portalListingsScenario` in `tools/browser-test.js`, run at the phone (430×932)
and the desktop (1280×800) sizes — **Browser/Chrome** (269 checks, +72):

- an empty listing is refused by the server and the form shows its error (**Run**);
- the supplier registers a listing and it shows as a draft; the edit button fills the
  form and the new MOQ saves (the layout of the page with a listing has no horizontal
  overflow);
- publish, archive, back to draft, publish again — each through the row's own button;
- the buyer signs in: the catalogue's search form finds the published listing with its
  path label; a non-matching trade path hides it and the matching path finds it again;
  the inquiry button opens the form and the inquiry is sent (the page says so); the
  buyer creates a list, adds the published listing (shown with its product), renames
  the list, removes the item, gets the server's duplicate-name error, deletes the list
  (it moves to the deleted lists with its restore button) and restores it;
- the supplier deletes and restores its listing and publishes it again;
- another supplier signs in and sees none of the first supplier's own listings and none
  of the buyer's lists.

Every click is the page's own button and every submit its own form; the two expected
4xx answers (an empty listing, a duplicate list name) are cleared from the browser's
resource log as the command gate's 401 is, and the page's own errors are checked at the
end in each part.

## 6. The command room

The `listings` room's move form offers `delete` and `restore` beside publish, archive
and draft; a “Deleted lists” panel loads the deleted lists (`?kind=mylists&deleted=1`)
and restores one from its button; Persian and English labels; the room still renders in
Chrome and Firefox with no horizontal overflow (**Browser/Chrome**, **Browser/Firefox**).

## 7. The 321-item table of record

No status changed in this round: **201 complete (62.6 %), 103 partial (32.1 %), 14 not
done (4.4 %), 3 owner (0.9 %)** — sum 321, counted from
`docs/IRX-ROUND-43-RECONCILIATION-321.md`. The evidence notes of rows 137, 138 and 190
were strengthened with the delete/restore and the portal's end-to-end run. Rows 131,
132 and 136 remain partial (the static catalogue still has no search or category
filter; the public intake still has no structured MOQ field).

## 8. What remains (the reason)

- Static public catalogue search and category filter, and the structured MOQ in the
  public intake (rows 131, 132, 136 — **Code** read of the generated pages).
- The 14 not-done items of the 321 table, each with its reason in the table (20, 30,
  46, 141, 142, 144, 145, 177, 214, 215, 240, 242, 243 and the owner-approved
  country visual identity); the 103 partial items are listed with their notes.
- **Tests not run:** Safari/WebKit desktop, a real iOS or Android device, Firefox on a
  real device; Backup/Restore against the owner's real Dev branch (`DATABASE_URL_DEV`
  and the signing key); Preview publish (the owner's permission); Acquisition stays
  paused (OD-16/OD-19).

## 9. Decisions, keys and permissions needed from the owner (exactly)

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

## 10. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret
  change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is
  from the job log named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
