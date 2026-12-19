# IRX — ROUND 42: OPERATIONAL HARDENING & PILOT READINESS — FINAL REPORT

Branch: `stage-b/verify`. Commits of this round: `9bf7c05` (code, views, tests) and the
documentation commit under this file. Nothing was merged to `main`, no Deploy, no Preview
publish, no real migration, no Secret change, no cost, no real message or payment, and
Acquisition stayed paused. Every statement below is one of: **Run** (an executed CI job with
its number), **Browser** (executed in real Chrome in CI), **Postgres** (executed against the
disposable PostgreSQL 16.16 in CI), **Code** (read in the tree, not executed), or
**Owner** (needs the owner's decision or permission).

---

## 1. What round 42 changed

### 1.1 Security and access control

| # | Change | File | Evidence |
|---|---|---|---|
| 42.1 | **The room routes check same-origin on every POST**: `/api/negotiations`, `/api/sanctions`, `/api/contracts`, `/api/market` now refuse a session-cookie write that carries cross-site evidence (`sec-fetch-site: cross-site` or a foreign `Origin`) with 403, using the same `auth.sameOrigin` the owner routes already had. `/api/disclosure` already had it from round 41. A same-origin write still reaches the route. | `server/index.js` | Run: `round42Test` (cross-site 403 on the four rooms and disclosure; same-origin reaches 400/200) |
| 42.2 | **The room writes of one address are capped**: the four rooms and disclosure share one allowance of 240 writes per minute per address, kept apart from the owner's `/api/action` allowance (120/min); the 241st write answers 429. | `server/index.js` | Run: `round42Test` (240 allowed, 241st 429 on a separate forwarded address) |
| 42.3 | All other write routes already pass `authorized(req)`, which enforces the session-bound CSRF token (or the constant header only without cross-site evidence) — verified by reading each route's guard in `server/index.js`. | `server/index.js` | Code + existing `securityTest`/`http-test` checks |

No new permission name was introduced; `server/rbac.js` is unchanged, so the permission-to-route
test (`selftest`) still holds.

### 1.2 Pilot readiness reading (API + UI)

| # | Change | File | Evidence |
|---|---|---|---|
| 42.4 | **`GET /api/pilot-readiness`**: one reading of this process and its database from the facts the server already holds. Role `report:read` (owner, manager, trade, sales, compliance, finance, auditor); a supplier account and a visitor are refused; non-GET is 405. | `server/readiness.js` (new), `server/store.js`, `server/index.js` | Run: `round42Test` (401/403/405/200), `stage-b-pg` 7c + after restart, `store-test` (memory) |
| 42.5 | The reading names **6 required checks** (storage in PostgreSQL; trade tables; owner column; 5 of 5 owner indexes; owner sign-in configured; audit trail in the database) and **4 advisory checks** (second factor; durable outbox; `BACKUP_SIGNING_KEY`; separate development database), with `ready` true only when every required check passes, per-level counts, record counts and a note. **No secret, no host, no connection string and no record is in the answer** (asserted in HTTP and PG). | `server/readiness.js` | Run: `round42Test` (`ready:false` in memory; no `postgresql://`), `stage-b-pg` (`ready:true` with the 001–005 schema, twice across the Restart), `store-test` |
| 42.6 | The path `/api/readiness` still serves `docs/READINESS-REPORT.md` (the historical document); the new JSON route is `/api/pilot-readiness`, so no existing document route changed. | `server/index.js` | Code + existing `http-test` checks ("Final Readiness") still pass |
| 42.7 | **Command page view `readiness`** under Settings: load button, per-check table (level, ok, note), required/advisory counts, record counts; Persian and English labels. | `irx-command.html` | Browser: `roomsScenario` loads the check table in both viewports; Persian RTL check |

### 1.3 Workflows and half-finished modules brought to API + UI + tests

| # | Change | File | Evidence |
|---|---|---|---|
| 42.8 | **Documents view** in the command page: load the Document Center list, upload a file (PDF/PNG/JPEG/WebP/GIF/text, read as base64 by the browser), verify or reject with a reason, open the raw file through the session, show version, bytes, metadata-removed flag and status. After each write the list is reloaded. | `irx-command.html` | Browser: view renders with its form, no overflow, both viewports; API covered by `round40Test`/`stage-b-pg` |
| 42.9 | **Support tickets view**: load, open a ticket (kind/priority/deal/message), reply, close with a reason; the thread is shown in the row. | `irx-command.html` | Browser: view renders with its form, no overflow |
| 42.10 | **Shipments view**: load the logistics register, create a shipment (deal, mode, origin, destination, carrier, tracking, simulated or recorded), record a forward event or a side state with a reason; the simulated count is shown apart from the recorded count. | `irx-command.html` | Browser: view renders with its form, no overflow |
| 42.11 | Navigation: `tickets` is added to Communications, `readiness` to Settings; `documents` and `logistics` are no longer phase placeholders. | `irx-command.html` | Browser: all nine room views render |
| 42.12 | **Backup coverage reviewed for every meta-keyed module**: `server/backup.js` `TABLES` includes the `meta` table, read and written whole by `dump`/`restore`; therefore accounts, sessions, TOTP step, sign-in window, negotiations, contracts, documents, support tickets, shipments, collection ledgers, invoices, disclosure, sanctions, market and rewards are all inside a backup and a restore, together with the trade tables when the migration has added them. Restore validates the signature and checksum, copies the target state into `backups`, and runs in one transaction. | `server/backup.js` | Code. A real dump/restore against Dev needs `DATABASE_URL_DEV` and the signing key (Owner, 0.1) |

### 1.4 Tests added in round 42

| Suite | Added check | Evidence |
|---|---|---|
| `tools/store-test.js` | The readiness reading in memory: `ready:false`, storage check required and failing, counts are numbers, required total ≥ 5, no connection string in the answer. | Run: exit 0 |
| `tools/http-test.js` (`round42Test`) | Cross-site POST refused 403 on the four rooms and disclosure, same-origin still reaches them; readiness 401/403/405/200 in memory and not ready; the 241st room write from one address is 429. | Run: 778 checks passed |
| `tools/stage-b-pg-test.js` (7c and after the Restart) | Readiness is `ready:true` on PostgreSQL with required checks passed, 5/5 owner indexes and the audit trail in the database; a supplier account is 403; the same after the Restart; no connection string in the answer. | Postgres: 153 checks passed (`ready:true`) |
| `tools/browser-test.js` (`roomsScenario`) | The four new views render with no horizontal overflow in phone (430x932) and desktop (1280x800); the readiness load shows the check table with no error; the Persian RTL check. | Browser: 169 checks passed |

---

## 2. Evidence actually run (CI)

- **Run** `50430995620`, job `155604152252`, commit `9bf7c05` — **success**, 1m 16s, Node v22.24.0.
  - `selftest` **952** checks passed (exit 0)
  - `store-test` exit 0 (refusal, acceptance, repeat, counters, isolation, session rehydration, revocation, role change, expiry, outage, round 41 and round 42 assertions)
  - `http-test` **778** checks passed (exit 0)
  - `stage-a-gap` **15**; `outbox` **15**; `offline` **13**
  - `stage-b-pg` **153** checks passed on PostgreSQL 16.16 (disposable; migrations 001–005 applied; 30 tables from 001–003, the columns of 004/005, 46 tables in the schema; real process restart, rollback, ownership, permissions, error paths)
  - `browser-test` **169** checks passed with `Chrome/159.0.8154.58`, phone 430x932 and desktop 1280x800; artifact `browser-shots`: 14 files, 2,085,017 bytes, artifact ID `17286416070`, SHA256 `6cb72e4d4824bc77bcf0bea6ed482242ab115b4f65ec3e81b0b4b3ef37120a00`
  - `migration-check` 20; `matrix-count` 110 rows (23 with a named test); `env-check` 32 names / 23 read; `publish-site --check`, `secret-scan`, `site-test`, `pages` all passed in the same job.
- No new dependency; no DDL; no new environment variable (the env inventory is unchanged); no new permission.

## 3. What remains (and who it needs)

### 3.1 Feasible technical work not done in this round

- **Safari desktop, Firefox and Android** browser runs are not available in this CI (Chrome only).
- The command page still shows phase placeholders for `freight`, `shipments`, `emailMgmt`, `opportunities`, `users`, `security`, `aiSettings`, `aiResearch`, `aiAutomation`, the market-research pages and the anonymous negotiation room (owner decision) — none of these has a working API behind it that the page is not already showing elsewhere (`irx-meetings.html`, `irx-reps.html`, `irx-portal.html`, `irx-supplier.html` are separate pages with their own tests).
- A real backup/restore self-test against Dev and the `meta`-keyed records is prepared but not run (needs the owner's Dev connection string and signing key).
- Owner's own device check (1.16) on the phone.

### 3.2 Owner decisions and permissions (exactly what is blocked)

1. **Dev connection string (`DATABASE_URL_DEV`)** — the six-part recovery self-test and the backup signing key (`BACKUP_SIGNING_KEY`) remain blocked without it (M-07).
2. **Preview publish / real Deployment** — publishing the preview (old preview link returned 404) needs the owner's permission; no Merge to `main`, no Deploy, no real migration, no Secret change, no new cost were done.
3. **Owner keys**: `OWNER_PASSWORD` / `OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`, `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`, `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY` (M-41…M-44, 2.3, 2.4, 3.6).
4. **Business/legal decisions (unchanged)**: the 25 % vs 30 % reward-cap conflict (OD-02), the official sanctions source and its legal confirmation (M-66, 1.14), the final legal text of the contract (2.12), the live market data source and licence (M-70/M-71), the representative agreement and payment policy details (OD-14/OD-15), the minimum margin, the one-or-two-interfaces decision (M-87), and the anonymous negotiation room with authority levels (M-55, M-78).
5. **Acquisition** stays paused until the owner restarts it.

## 4. Constraints kept in this round

- Commit and Push were made only to `stage-b/verify` (permission already given).
- No Merge to `main`, Deploy, Preview publish, real migration/DDL, Secret change, cost, external message, or real payment.
- No existing accepted round was reopened; no unrun test is claimed as passed; every number above is from the job log.
  