# IRX — operational verification round

Short report. Code inspected, build/test passed and browser/database verified are kept apart.

## 1. Confirmed by evidence, not re-run

| Item | Evidence |
|---|---|
| Migrations 001–005 applied | `/api/migration-status`: `001`–`003` `applied@f27fd0eff306` on `2026-12-10T01:34:38Z`; `004` on `2026-12-11T15:04:57.673Z`; `005` on `2026-12-11T15:04:58.266Z`. Nothing was run again in this round |
| Fingerprint matches the approved destination | `/api/health` `dev:"8f145d2f58"` equals `/api/migration-status` `irx:target:"8f145d2f58"` |
| The five `owner_id` columns | `/api/health` `owner:true` (checked at start-up on all five lists) |
| The five indexes | `/api/health` `ownerIndexes:{"present":5,"expected":5}` — a counter added this round, read once from `pg_indexes`, reported as two numbers with no index name |
| It is the development database, not production | `/api/backup/status` `live.configured:false`, `why:"DATABASE_URL is not set; there is no live connection to keep apart"`; `/api/health` `env:"preview"`, `sandboxed:true` |
| The page is served from that preview | `/irx-db.html` shows `Migrations 001–005 applied` and the outbox summary `0 waiting … kept in the database` |

## 2. Real defect found this round

**A full document write is refused on Postgres: the page says `database write failed` and no outbox row appears.**

- Evidence: on `/irx-db.html` the new "Queue an internal test row" button answered `database write failed`, and
  `/api/outbox` then read `{"stats":{"rows":0},"rows":[]}` — so nothing was written.
- What that means: every write proven so far was a `meta` record (a rate, an account, a cost file). This is the first
  write of the whole document (a message plus its outbox row) since the migrations, and it is refused.
- Not the cause yet: the server logs the database's own error, and it is not visible from the page. So the SQL reason is
  unknown. **No cause is claimed.**
- What was added to name it: `store.commit` now answers with one word derived from the database's error code (a missing
  column, a missing table, a link to a record that is not there, a value the table refuses, a value of the wrong kind,
  another writer holding the row, the connection, or `code <number>`). The page shows that word after the message. No
  statement, value or record reaches the screen.

## 3. Outbox persistence: blocked by that defect

| Step | State |
|---|---|
| Create a test row without sending anything | Built: `POST /api/outbox` with `{"action":"test"}` queues one message on the `internal` channel, which is never handed to a person; refused without the owner's session and without the CSRF header (asserted in `http-test`) |
| The row reaches the database | FAIL — `database write failed`, no row |
| The row survives a restart | NOT VERIFIED — there is no row to read back |
| No duplicate delivery | Proven on the stand-in channel in `tools/outbox-test.js` (one pass hands it over once; the key is the request, so a repeat after a restart is one row); not proven on the database |

## 4. Mobile

| Check | State |
|---|---|
| Public site at phone width | NOT VERIFIED — not measured in this round |
| Owner dashboard at phone width | Measured earlier: `430×932`, `2122 pt` tall ≈ 2.3 screens, no horizontal overflow |
| The directive's "two screens" target | NOT MET at 2.3 screens |
| Desktop unaffected by the mobile work | PASS — `1280×800`: trade, cost and reps render in centred columns (900/960/980 px) with symmetric margins, no cut-off |

## 5. Independent account isolation: NOT VERIFIED (method ready, nothing created)

- No second account was created and no invitation was sent, as instructed.
- Proven in the build instead: `scope.js` gives a seller only its own rows, refuses a list with no readable person, and
  `http-test` refuses an unknown caller and a wrong read key.
- To prove it on the database, the owner must allow one real test account; then the proof is: two accounts, one seller
  reading only its own rows, a refusal for the other's row, and both in the audit trail.

## 6. Anonymous access: NOT VERIFIED in the preview, with the reason

- The preview gate signs the owner in before the app sees the request, so no anonymous request can be made there. Every
  `api/*` body read this round arrived inside that signed-in session.
- Proven in the build: `http-test` refuses `/api/state`, `/api/outbox`, `/api/audit` and the new `POST /api/outbox` without
  a session (401), and refuses the read key for a write.
- So "anonymous is refused" is PASS in the build and NOT VERIFIED in the preview. The two are reported apart.

## 7. Browser actions of the new fields

| Action | State |
|---|---|
| Rate written from the cost page | PASS earlier (EUR→USD `1.0850`, id `RATE-MXJGOT6M-E670`, plus an audit line) |
| Dashboard language and direction switch | PASS earlier (English/LTR ↔ Persian/RTL and back) |
| Mark a deal as lost with the new reason box | NOT VERIFIED — the automated browser stopped before the steps completed; the box and the server check are in code |
| Service-request approve/cancel/award with the reason box, trade lost/revise/withdraw, cost scenario/verify, accounts MFA code, reps suspend/assign/commission | NOT VERIFIED — not exercised |

## 8. What is needed next, in order

1. Read the one word the page now shows after a second press of "Queue an internal test row". That names the write failure,
   and it is fixed from that word, not by guessing.
2. Prove the outbox row across a real restart once the write succeeds: the row's id, status and attempts before and after.
3. Measure the public site and the four owner pages at `430×932` for overflow and reachable controls, then fix what is
   really broken; the dashboard's 2.3 screens is the first target.
4. Prove row isolation with one owner-approved test account.
