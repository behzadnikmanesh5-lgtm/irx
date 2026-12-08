# IRX — Final Readiness & Migration Safety Assessment (main = 0a3846b)

Assessment only. **No migration was run, no database was touched, no external service was
enabled, no message was sent and no cost was created.** Nothing in this file has been applied
to `main`; every changing action waits for the owner.

## 1. The three migrations, technically

### 001 — row storage, business core, audit and outbox (`docs/migrations/001-row-storage.sql`)
- Adds `rev`/`updated_ms`/`deleted_at` to the 17 tables the code has today (constant defaults,
  PG 11+: metadata only, no table rewrite).
- Creates: `requests`, `request_suppliers`, `offers`, `negotiations`, `negotiation_events`,
  `documents`, `document_versions`, `contracts`, `inspections`, `shipments`,
  `commission_agreements`, `commission_payments`, `audit_event`, `outbox`, `roles`, `users`,
  `sessions`.
- Unique index `contacts_email_once`; sets `meta.schema_version = 2`.
- Re-run safe (every statement `if not exists` / `on conflict do nothing`), one transaction.

### 002 — auction (`002-auction.sql`)
- 7 tables (`auctions`, `auction_participants`, `auction_rounds`, `auction_bids`,
  `auction_bid_versions`, `auction_events`, `auction_evaluations`) and 3 `alter` columns on
  `negotiations`/`auctions`.
- Unique `(auction_id, supplier_id, version)` and `(auction_id, request_key)`.

### 003 — market (`003-market.sql`)
- 6 tables (`market_sources`, `market_prices`, `market_price_versions`, `market_analysis`,
  `market_alerts`, `market_ingest_log`); unique `record_key`; unique alert rule per
  user/product/condition; 3 `alter` columns on `negotiations`/`auctions`.

### Order, dependencies, risks
| Item | Finding |
|---|---|
| Order | 001 → 002 → 003. 002/003 need `requests`/`users` (001) and `suppliers` (today's schema). |
| Failure behaviour | each file is one `begin … commit`: a failure leaves nothing half-added |
| Re-run | safe: every statement is `if not exists` / `on conflict do nothing` |
| Detection of a previous run | `meta.schema_version` (2 after 001) and `information_schema` |
| Data loss risk | none from the DDL (additive, defaults); the risk is the **code change that follows** |
| Rollback (no drop) | columns inert; new tables unused; code rollback = `IRX_DB_READONLY=1`; data rollback = signed backup restore on Dev |
| Compatibility with main code | main's `server/db.js` writes **whole tables** and knows only today's 17: the migration alone releases nothing — the row-storage code change is part of the same step (`MIGRATION-PACKAGE.md` step 3) |
| Backup compatibility | `OPTIONAL` list already carries all new tables; restore writes only tables that exist; older backups leave the new tables empty (documented policy) |

### What each migration releases (when run with its code)
| Migration | Releases (today BLOCKED) |
|---|---|
| 001 | persistent Request/Deal/Document/Commission, `audit_event`, `outbox`, `users`/`sessions` (RBAC), row storage with `rev`/409 |
| 002 | auction persistence and its real API |
| 003 | market prices/history/alerts and the public market pages |

## 2. Backup and restore

| Requirement | Status now |
|---|---|
| `DATABASE_URL_DEV` | **not a connection string** (`looks:"not-a-string"`, `dev.ping:false`) |
| `BACKUP_SIGNING_KEY` | **not entered** — without it `/api/backup` answers `409` (Fail-Closed) |
| Signed backup | path ready (`/api/backup`, HMAC over the checksum), no real backup taken |
| Signature check before restore | implemented and tested (`validate` first) |
| Restore only on Dev | implemented: `apart()` asks each database which it is; refused otherwise |

### Real restore test on Dev (ready, not run)
1. `GET /api/backup/status` → `separate:true`, `dev.ping:true`, `signing.ok:true`.
2. Count the live database (buyers, suppliers, RFQ, deals, tasks, messages).
3. `GET /api/backup` → a signed file; keep it.
4. `POST /api/backup/selftest` → six results.
5. Write one marked test row into Dev; restore the file; the row is gone and counts are back.
6. Present a damaged file → refused, nothing written.
7. `POST /api/restore` with an older file (before 001/002/003) → accepted, market/auction
   tables stay empty, nothing is deleted.
8. Count the live database again → identical to step 2.

**Success evidence:** six `true` in `/api/backup/selftest/last`, live counts identical,
damaged file refused, older file restore without deleting the new tables.

## 3. Operational readiness (honest)

| Item | Status | Real blocker |
|---|---|---|
| Persistent Request/Deal/Document/Commission | **BLOCKED** | migration 001 + row-storage code |
| RBAC and eight roles | **BLOCKED** | `users`/`sessions` (001) + the role policy decision |
| Audit event and the record of what happened | **BLOCKED** | `audit_event` (001) + writing it in the change path |
| Outbox and deferred work | **BLOCKED** | `outbox` (001) + a worker |
| Seven real provider tests | **BLOCKED** | a model key + cost approval |
| Official sanctions source | **NEEDS DECISION** | owner names the source and its licence |
| CSP policy | **NEEDS DECISION** | report-only today; enforce can break a page |
| Telegram connect and send | **BLOCKED** | `TELEGRAM_BOT_TOKEN` + the owner's approval to send |

## 4. CI on future merges

PR #1 had no GitHub check: the repository's only workflow is `pages.yml` (Pages on a push to
`main`). The six tests ran in the **Docker build** (Run/publish), not on GitHub.

**Proposal (not created, one file, no duplicate tests):** `.github/workflows/ci.yml` that runs
**the same six scripts** on a pull request and on a push to `main`:
`node tools/pages.js` → `selftest` → `secret-scan` → `site-test` → `migration-check` →
`http-test` → `offline-test` (Node 22, `npm install`, no Docker, no key, no database). It adds
the PR check GitHub lacked and reuses the tests that already exist — a second suite is not created.

## 5. What only the owner can give

1. **`DATABASE_URL_DEV`** (a real string) — the only way to run 001→002→003 and the restore test.
2. **`BACKUP_SIGNING_KEY`** (32+ characters) — without it no backup and no restore.
3. **Approval to run 001→002→003 on Dev**, with the row-storage code in the same step.
4. **Decision** on the sanctions source, on CSP enforcement, and on the Telegram token + first send.
5. **A model key and a monthly cap** — for the seven provider tests.

## 6. Order of steps to operation

1. Owner enters `BACKUP_SIGNING_KEY` → a signed backup of the live database is taken and read back.
2. Owner enters a correct `DATABASE_URL_DEV` → `/api/backup/status` shows `separate:true` and `dev.ping:true`.
3. Owner approves the Dev run of 001→002→003 → the schema sequence, re-run and counts are tested.
4. Row-storage code on Dev, with `rev`/409, then the restore test (six results, live counts).
5. Only then: RBAC, `audit_event` writing, outbox worker, provider tests, sanctions source, CSP.

Until steps 1–4 are done, the platform stays **NOT READY** for commercial operation, with the
rules and the tests proven and the persistent data layer blocked.
