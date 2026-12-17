# IRX — post-fix operational verification

Browser runtime check of the report button, run after the fixes below.

| Item | Result | Evidence |
|---|---|---|
| The button on a phone | PASS | `[data-postfix]` «گزارش تأیید پس از اصلاح», 114 × 44 pt, inside the «نقشهٔ اجرایی» grid; clicked on a 430×932 viewport |
| The report in the panel | PASS | `#planText` filled with **4,820 characters, 74 lines**, first line `# IRX — post-fix operational verification`; `direction:ltr`, `text-align:left` in the Persian page; `scrollWidth 390 = clientWidth 390` (no clipping); document `430 = 430` (no horizontal overflow); `body` direction `rtl` |
| The route with the owner session and CSRF | PASS | `GET /api/post-fix` with `x-irx-csrf: 1` → **HTTP 200**, `ok:true`, 4,820 characters — the same text shown in the panel |
| The route without the header | PASS (refused) | same URL without the header → **HTTP 403**, `{"ok":false,"error":"x-irx-csrf is missing: read this report from the dashboard, not from the address bar"}`; without a session the code path answers 401, asserted in `http-test` |
| Desktop width | NOT VERIFIED | the browser kept the phone viewport (`430×932`, `data-device="mobile"`) on the attempt; the button is the same 44 pt `btn mini` and the grid wraps, but it was not seen at 1280 |

One report for this round. No migration, deploy, push, secret or environment change was made, and no
message left IRX.

## 1. Database write verification — PASS (with evidence)

A real record was written through the app's own route, read back from Postgres, read again after the
process was replaced, and then ended in a controlled way.

| Step | Evidence |
|---|---|
| Create through the normal path | `POST /api/rates` → HTTP **200**, `{"ok":true,"storage":"postgres","rate":{"id":"RATE-MXLWNP7I-12DA","from":"EUR","to":"AED","rate":"4.8125","kind":"manual","source":"post-fix-verify","expires":0}}`, plus an audit line in the same answer |
| Read from the database | `/api/rates` listed the row; `audit_event` id **3**, `rate.add`, `recordId:"RATE-MXLWNP7I-12DA"`, note `post-fix-verify` |
| Recover after the process was replaced | `/api/health` `started:"2026-12-13T14:00:21.974Z"` (the create was at `13:54:30`), and the row was read back with the same id and value: `{"id":"RATE-MXLWNP7I-12DA","rate":"4.8125","expires":0}` |
| Controlled removal | `POST /api/rates {action:"expire"}` → HTTP **200**; the row keeps its id and gains `expires:1797170472518`; `audit_event` id **4**, `rate.expire` |

**Defect found and fixed on the way (real, and it blocked the proof):** the first attempt was written
(HTTP 200, audit row) but `/api/rates` never listed it, and `expire` answered `404 unknown rate`. The
cause: `rateList()` returned a copy read once at start-up and never re-read it, so a row written by
another process — the one a restart left, or a second instance — stayed invisible. `server/costs.js` now
reads the list from the database on each call, and keeps the in-process copy only when there is no
database. After that change the same loop passed as above. The browser also shows both rates now:
`EUR → AED 4.8125 manual post-fix-verify` and `EUR → USD 1.0850 manual restart-test`.

## 2. Two-account isolation — NOT VERIFIED (no account created)

- No second account and no invitation were created; that needs the owner's explicit permission.
- The rules are proven in the build: `scope.js` gives a seller only its own rows, refuses a list whose
  person is unreadable, and `http-test` refuses an unknown caller and a wrong read key.
- What is needed: one owner-approved test account, then the same record read by both accounts, a refusal for
  the other's row, and both in the audit trail.

## 3. Anonymous access — NOT VERIFIED in the preview, with the exact reason

- The preview gate answers an unauthenticated request with **HTTP 403** and "This preview is private. Only
  the person who published it can see it." So the app never sees an anonymous request there, and the
  app's own guard cannot be observed in the preview without bypassing that gate — which was not done.
- The app's own rule is proven in the build: `/api/state`, `/api/outbox`, `/api/audit` and
  `POST /api/outbox` answer **401** without a session, and a report read from the address bar answers
  **403** "x-irx-csrf is missing".

## 4. Browser forms — PARTIAL

| Page | Field tested | Result |
|---|---|---|
| Cost | rate pair, number, kind, source | PASS — written, listed, ended (above) |
| Representatives | reason box, provider answer form, customer id, commission | NOT VERIFIED — not exercised in the browser |
| Trade | reason box, new price, deal lost | NOT VERIFIED |
| Accounts | six-digit code box, invitation | NOT VERIFIED |
| Command | deal sheet reason box, report buttons | PARTIAL — the register button was clicked on a phone and rendered 10,396 characters; the lost-deal reason box was not exercised |

- The report panel on a phone was clipped before this round (27 buttons in one 1,640 pt row inside a
  390 pt panel); they wrap now, 44 pt tall, and the register button is reachable after one screen.

## 5. Restore — BLOCKED

`/api/backup/status` reports `live.configured:false` and `separate:false` with
`why:"DATABASE_URL is not set; there is no live connection to keep apart"`. There is no live database to
keep apart from the development one, so no restore was attempted or claimed. This needs the owner's decision
and a separate live connection.

## 6. Real communication channel — BLOCKED

No channel token is configured (`/api/health` outbox shows only `internal` test rows; Telegram is not
configured). The relay says "waiting" and claims nothing, and no external message was sent.

## What remains, in order

1. One owner-approved test account, for the two-account isolation proof.
2. The reason boxes on representatives, trade, accounts and the command deal sheet exercised in a browser.
3. A live connection if a restore is to be proven; until then it stays BLOCKED.
4. A channel token if a real delivery is to be proven; nothing is sent before that.
