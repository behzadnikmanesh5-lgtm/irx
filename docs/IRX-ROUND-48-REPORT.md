# IRX — ROUND 48: THE PUBLIC CATALOGUE'S OWN FILTER (SEARCH, MARKET, ORIGIN), THE STRUCTURED MOQ IN THE PUBLIC SUPPLIER INTAKE, AND THE PORTAL DRIVEN IN A REAL FIREFOX — REPORT

Branch: `stage-b/verify`. Code and tests: commits `d4d96b3`, `f87ce81` and
`861facf`; the documentation commit is the one under this file. Nothing was merged
to `main`; no Deploy, no Preview publish, no real migration, no Secret change, no
cost, no real message or payment; Acquisition stayed paused.

Every claim below carries its evidence level: **Run** (an executed CI job, with its
number), **Postgres** (executed against the disposable PostgreSQL 16.16 in CI),
**Browser/Chrome** or **Browser/Firefox** (executed in the real engine in CI, with
the measured viewport), **Code** (read in the tree, not executed), or **Owner**
(needs the owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50520877622`, job `155885727484` — success, 1m 50s, Node v22.24.0** on commit
`861facf` (run https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50520877622).

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` (with the MOQ check of the supplier file and its public card) | passed, exit 0 | Run |
| `store-test` | passed, exit 0 | Run |
| `http-test` (round-46 suite extended with the MOQ step 8c) | passed, exit 0 | Run |
| `stage-a-gap-test`, `outbox-test` (**15**), `offline-test` (**13**) | passed | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, isolation) | **54 checks passed** | Postgres |
| `browser-test` | **291 checks passed** (was 269), Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800 — the public catalogue's filter driven in both viewports | Browser/Chrome |
| `firefox-test` | **76 checks passed** (was 51), Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846 — the portal's listings and My Lists driven end to end in Firefox | Browser/Firefox |
| Artifact `browser-shots` | 20 files, 2,555,247 bytes, artifact ID `17322916850`, SHA256 `d2ce08a003f50b8f921f75b47672a4a190217f2bdbb61b21b140710b9efe75b7` | Run |

Two failed runs stood between the first push and the green one:

- Run `50518310200` / job `155877727225`, only `http-test`: `round 46: the public
  supplier file keeps the MOQ it declared and the approved showcase card carries it
  ([200,null,200,"MOQ 2 kg"])`. The file kept its MOQ and the public card showed
  it, but the owner's intake queue (`/api/intake` items) did not return the field
  (`null`); fixed in `f87ce81` with one line (`moq: item.moq || ""`). In that run
  `selftest`, `stage-b-pg` (153), `backup-pg` (15), `stage-b-pg-flow` (54),
  `firefox-test` (76, the new portal suite included) had already passed.
- Run `50519422514` / job `155881203063` (on `f87ce81`), only `browser-test`:
  `portal-listings/phone: the trade path filter hides the listing when the path does
  not match`. A race in the test's own order (§5), not a fault of the page: fixed
  in `861facf`. In that run `http-test`, `selftest`, `stage-b-pg` (153),
  `backup-pg` (15), `stage-b-pg-flow` (54) and `firefox-test` (76) had passed.

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. The public supplier intake — the structured MOQ (rows 15 and 136)

`server/showcase.js`:

- `PUBLIC_FIELDS` now carries `moq` beside code, product, country, category and
  description — the supplier's own figure, shown so a buyer can judge the lot
  without asking; it is not a price.
- `registration()` reads `moq` from the public form (`clean(body.moq, 80)`) and
  keeps it in the file; `viewFile()` returns it in the supplier's own file.
- The public card is still an allow-list: no company, no contact, no e-mail and no
  file name in it (**Code**; **Run**).

`server/index.js`: `/api/intake` items now return `moq` beside product, country,
category and description (the owner's queue reads what the supplier declared).

Tests:

- `selftest`: a supplier file keeps the MOQ it declared, the approved public card
  carries it, `viewFile` returns it, and `PUBLIC_FIELDS` contains `moq` (**Run**).
- `http-test` (`round46Test`, step 8c): `POST /api/public/supplier` with
  `moq:"MOQ 2 kg"` → the owner's `/api/intake` row has `moq:"MOQ 2 kg"` → the
  intake move to approved → `GET /api/public/showcase` card has `moq:"MOQ 2 kg"`,
  and the public text carries neither the supplier's e-mail nor its company (**Run**).

---

## 3. The static catalogue's own filter — search, market and origin (rows 131 and 132)

`tools/pages.js` (`cataloguePage`, `catalogueCards`, `CATALOGUE_FILTER`) — the
generated `/products/` and `/fa/products/` pages:

- A `role="search"` form above the grid: the search box (`data-cat-search`), the
  market select (`data-cat-market`, one option per market of the catalogue), the
  origin select (`data-cat-country`, one option per country that has a product),
  and the count line (`data-cat-count`, `aria-live="polite"`); the no-match text
  (`data-cat-empty`) stays hidden until the count is zero.
- Every card carries the words a visitor may search it by (`data-words`: name,
  market, MOQ, specifications), its market key (`data-cat`) and its origin
  (`data-origin`); nothing private is in them (**Code**).
- `CATALOGUE_FILTER` is one inline script in the page: it makes no request and
  loads nothing from another host, hides a card that does not match, updates the
  count and shows the no-match text; every card is on the page from the first
  load, so a visitor without scripts still reads the whole catalogue. Persian and
  English labels (`catalogueSearch`, `catalogueMarket`, `catalogueCountry`,
  `catalogueNoMatch` and the product one/many words) were added to `T`.

Tests:

- `tools/site-test.js`, three new checks in both languages: the filter elements
  and the script are in the page; every card carries its market, its origin and
  its words; the selects list every market and every origin and the no-match text
  is there (**Run**).
- `tools/browser-test.js`, new `catalogueScenario` at the phone (430×932) and the
  desktop (1280×800) size — 11 checks per viewport (**Browser/Chrome**): the
  catalogue loads with its filter and every card; the count line names the
  number of cards; the search "saffron" leaves only the two matching cards; a
  search with no match hides every card and shows the no-match text; the market
  "rugs" leaves only that market's two cards; the origin "IR" keeps every card;
  the filtered page has no horizontal overflow and declares its language,
  direction and viewport; the Persian page filters in RTL with its own word
  ("زعفران", two cards); the Persian page declares `lang=fa`, `dir=rtl`, its
  viewport and title with no horizontal overflow.

---

## 4. The portal driven as a real user in Firefox

`tools/firefox-test.js` — the owner invites two role accounts by the server's own
route (`POST /api/accounts` invite, then each accepts its token with a password;
`firefox.supplier@example.com` as supplier and `firefox.buyer@example.com` as
sales) and the browser signs in through the portal's own form. New `portalSuite`
after each `pageSuite` (desktop, phone), 12 checks per label (**Browser/Firefox**,
76 checks, +25):

- the portal loads and the supplier signs in; its listing form is shown;
- an empty listing is refused by the server and the form shows its error;
- the supplier registers a listing and it shows as a draft; its id is read from
  the row's own `small` element;
- the publish button puts the listing in the catalogue; the portal with a listing
  has no horizontal overflow (a screenshot is kept per label);
- the buyer signs in and the catalogue and My Lists are shown; the search finds
  the published listing with its Export label;
- the buyer creates a list, adds the listing (shown with its product), deletes the
  list (it moves to the deleted lists with its restore button) and restores it
  with its item.

Every click is a page button and every submit its own form; the server decides
every rule (an empty listing is refused and its message is shown in the form).

---

## 5. The race found in the Chrome portal scenario, and its fix

The Chrome `portalListingsScenario` sends three searches as the buyer — export
found it, domestic hid it, export found it again — and the first version sent
the export search first. On the phone viewport (the first of the two) the
sign-in's own read already puts the just-published listing on the page and it is
the only published listing, so the "found" wait was satisfied by the sign-in's
render before the export search's answer arrived. The test then filled the form
and submitted the domestic filter while the export search was still in flight;
the portal renders its answer from its own state and rebuilds its form on every
answer, so the late export answer rebuilt the form, lost the filled values, and
the page's own text kept the listing up to the timeout (the desktop viewport
passed because its first render holds two listings, so the wait had to wait for
the search's answer). **Run** (`50519422514`).

Fixed in `861facf` in the test's order only, not its assertions (`tools/browser-test.js`):
the filter goes first and the search second, one request in flight at a time —
the filter hides a row that was there (only the filter's own answer can hide it),
the search then brings it back with its path label (only the search's own answer
can show it), then the filter hides it again and clearing the filter (`path=""`)
finds it again. All three checks keep their names and now wait for the row to
change. **Browser/Chrome** (291 checks in run `50520877622`).

---

## 6. The 321-item table of record

Four rows to complete in this round: **15, 131, 132, 136** — counts read from
`docs/IRX-ROUND-43-RECONCILIATION-321.md`: **205 complete (63.9 %), 99 partial
(30.8 %), 14 not done (4.4 %), 3 owner (0.9 %)** — sum 321, the percentages
sum 100.0. No closed item was reopened; the round-44–47 rows are untouched.
Corrected in round 49 by counting the rows themselves: 100 partial and 13 not
done — row 130 moved from not done to partial in round 41 and the headline had
kept it in not done (`docs/IRX-ROUND-49-REPORT.md` §5).

## 7. What remains (the reason)

- The 99 partial items of the 321 table, each with its note in the table (for
  example rows 20, 30/215 with the owner-approved country visual identity, 46,
  141, 142, 144, 145, 177, 214, 240, 242, 243) and the 14 not-done items, each
  with its reason.
- **Tests not run:** Safari/WebKit desktop, a real iOS or Android device, Firefox
  on a real device; the public catalogue's filter in Firefox (only its markup is
  checked by `site-test`); Backup/Restore against the owner's real Dev branch
  (`DATABASE_URL_DEV` and the signing key); Preview publish and Merge to `main`
  (the owner's permission); Acquisition stays paused (OD-16/OD-19).

## 8. Decisions, keys and permissions needed from the owner (exactly)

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

## 9. Constraints kept in this round

- Commit and Push only to `stage-b/verify`.
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no Secret
  change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above is
  from the job logs named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
