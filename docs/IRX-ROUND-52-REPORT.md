# IRX — ROUND 52: TRACEABLE ERRORS WITHOUT EXPOSING INFORMATION — REQUEST ID ON EVERY ANSWER, A STRUCTURED FAILURE LINE WITH THAT ID, AND A DEPENDENCY BLOCK ON THE HEALTH LINE WITH 503 FOR A MISSING REQUIRED DATABASE — REPORT

Branch: `stage-b/verify`. Code and tests: commit `0da5bbb`; the documentation
commit is the one under this file. Nothing was merged to `main`; no Deploy, no
Preview publish, no real migration, no Secret change, no cost, no real message or
payment; Acquisition stayed paused. The round-51 auction–buyer link was not changed
(no new defect found with evidence).

Every claim below carries its evidence level: **Run** (an executed CI job, with its
number), **Postgres** (executed against the disposable PostgreSQL 16.16 in CI),
**Restart** (the same PostgreSQL flow test kills and restarts the server on the
same database), **Code** (read in the tree, not executed), or **Owner** (needs the
owner's key or decision).

---

## 1. CI Run and Job — all suites

**Run `50552421903`, job `155984281646` — success, 1m 47s, Node v22.24.0** on
commit `0da5bbb` (run
https://github.com/behzadnikmanesh5-lgtm/irx/actions/runs/50552421903).
The first push was green; no failed run stood in between.

| Step / suite | Result | Evidence |
|---|---|---|
| `pages`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check` | passed | Run |
| `selftest` | passed, exit 0 (965 checks in round 51; not changed in this round) | Run |
| `store-test` | passed, exit 0 | Run |
| `http-test` (the new traceable-error scenario, the production health 503 and request id, the preview dependency block) | passed, exit 0 (the step's count is above the log tail this tool shows) | Run |
| `stage-a-gap-test` (**15**), `outbox-test` (**15**) | passed | Run |
| `offline-test` (preview, database cut: health 200, dependency block says not required and not there) | **14 checks passed** (was 13) | Run |
| `stage-b-pg-test` (disposable PostgreSQL 16.16, migrations 001–005) | **153 checks passed** | Postgres |
| `backup-pg-test` (two disposable databases beside the test one) | **15 checks passed** | Postgres |
| `stage-b-pg-flow-test` (the chain, a real restart, isolation; the health dependency is ok after the restart on PostgreSQL) | **69 checks passed** | Postgres + Restart |
| `browser-test` (Chrome/159.0.8154.58, phone 430×932 and desktop 1280×800) | **291 checks passed** | Browser/Chrome |
| `firefox-test` (Firefox 162.0 headless, desktop measured 1280×714 and phone measured 500×846) | **90 checks passed** | Browser/Firefox |
| Artifact `browser-shots` | 20 files, 2,547,484 bytes, artifact ID `17336226221`, SHA256 `52a12116a74cccdd32afa8fdf5c9bde79dadf45d763348e11a54aae0fdf8baee` | Run |

No new dependency, no DDL, no new environment variable, no new permission name.

---

## 2. The change (`server/index.js`; **Code**, **Run**)

### 2a. Request id on every answer, and one structured line for every failed API answer

- **Every response** (page, JSON or file) carries `x-irx-request-id`: `RQ-` + the
  time in base 36 + 3 random bytes in hex. The id names this request and nothing
  else — no account, no address, no record, no header, no body.
- **Every failed JSON answer** (status ≥ 400) names the same id in its body as
  `requestId`, taken from its own header; a successful body is left exactly as the
  route wrote it. No stack, no SQL, no connection string is added.
- **Every failed `/api/` answer** writes one line to the server log when it finishes:
  `[irx] request id=<id> method=<GET|POST|…> path=<path> status=<n> ms=<n>`.
  The path is cut at `?`, so a search word, an e-mail or a token sent in a query
  string never reaches the log line.
- **An uncaught request failure** logs `[irx] request id=<id> failed: <message>`
  (message cut at 200 characters) and answers 500 through `sendJSON`, so it also
  gains the id in its header and body.
- The busy answer (503 past the in-flight ceiling) and every refusal answered by
  `sendJSON` (401, 403, 404, 405, 409, 429, 500, 503) gain the same header and
  `requestId` without a change to each route.

### 2b. Dependency block on `/api/health`, 503 when a required dependency is not ok

`/api/health` now carries:

```
"dependencies": { "database": { "required": <bool>, "ok": <bool>,
  "storage": "postgres"|"memory"|…, "reason": "<short snapshot reason or \"\">" } }
```

- `ok` is true only when the records are really in PostgreSQL
  (`snap.storage === "postgres"`).
- `required` is true only for a live process (`env.production`): a live process
  never keeps its records in memory, so a missing or broken database is a required
  dependency that is not ok and the health line answers **503** (`ok:false`); a
  preview process documents its memory fallback and still answers **200**.
  A blocked environment (invalid or missing `IRX_ENV`) is not production, so it
  still answers 200 and says in the block that the database is not there and not
  required.
- `reason` is the snapshot's own short reason (for a memory fallback); no
  connection string, host or password.
- The existing fields (`storage`, `version`, `auth`, `env`, `started`,
  `sandboxed`, `blocked`, `dev`, `writes`, `saves`, `pool`, `trade`, `road`,
  `cost`, `owner`, `ownerIndexes`, `outbox`) are unchanged.

---

## 3. The checks added and updated

### 3a. `tools/http-test.js` (**Run**, memory-mode servers)

- New `traceableErrorTest` (preview, password set, port 8116):
  - `/api/health` answers 200, `ok:true`, `dependencies.database.required:false`,
    `ok:false`, `storage:"memory"`, no `postgresql://`; the request id is in the
    header and **not** in the successful body.
  - A refused read `/api/state?secret=marker-value-1&token=abc` answers 401 with
    `x-irx-request-id` matching `^RQ-`, the same `requestId` in the body, and no
    marker, connection string, `"stack"` or `" at "` in the answer.
  - Two requests carry two different ids.
  - An unknown endpoint answers 404 with its request id in the header and body.
  - The server log contains `[irx] request id=<id> method=GET path=/api/state
    status=401 ms=` for the failed read, and contains neither `marker-value-1`,
    `token=abc`, `postgresql://` nor a stack frame (` at Object.`).
  - A refused sign-in answers 401 with its id in header and body and no password;
    the log holds its own `[irx] request id=<id> method=POST
    path=/api/auth/login status=401 ms=` line.
- `productionOpenTest`: a live process with no identity and no database — the
  startup now accepts 503 as "up", and the health is expected to be **503**,
  `ok:false`, `dependencies.database.required:true`, `ok:false`,
  `storage:"memory"`, the id in header and body, and no connection string.
- `productionNoDbTest`: a live process with no database — the startup accepts
  503, and the health says 503 with `required:true`, `ok:false`,
  `storage:"memory"`, `requestId` equal to the header.

### 3b. `tools/offline-test.js` (13 → 14 checks; **Run**)

- Preview with the database cut: the health still answers 200 and its dependency
  block says `"dependencies":{"database":{"required":false,"ok":false`,
  the header carries the request id, and no `postgresql://` is in it.

### 3c. `tools/stage-b-pg-flow-test.js` (69 checks, unchanged count; **Postgres + Restart**)

- After the real restart on the disposable PostgreSQL, the health dependency block
  reads `database.ok:true`, `storage:"postgres"`, `required:false` (preview).

---

## 4. The 321-item table of record

One row changed status in this round: **258** (errors traceable without exposing
information) moved from **partial to complete** — structured line with a request id
(the header, the body field and the log line proved in `traceableErrorTest`), and
the dependency block in `/api/health` with 503 for a missing required database
(proved in production with no database and on PostgreSQL after a restart).

New count: **206 complete (64.2 %), 99 partial (30.8 %), 13 not done (4.0 %),
3 owner (0.9 %)** — sum 321; the exact percentages sum 100.0, the one-decimal
rounded ones sum 99.9. No other row changed status; no closed item was reopened
and the round-44–51 rows are untouched.

## 5. What remains (the reason)

- The 99 partial items of the 321 table, each with its note (for example 20, 30,
  46, 83, 141, 142, 144, 145, 166, 168, 174, 175, 176, 177, 183, 191, 201, 202,
  203, 204, 209, 211, 214, 215, 218, 219, 225, 226, 229, 230, 233, 234, 235,
  241, 242, 243, 248, 254, 261, 263, 264) and the 13 not-done items with their
  reasons.
- **Tests not run / owner:** the owner's own second factor needs
  `OWNER_MFA_SECRET` (**Owner**); Safari/WebKit desktop and a real iOS or Android
  device are not in this CI (**Owner/environment**); Backup/Restore against the
  owner's real Dev branch (`DATABASE_URL_DEV` and the signing key); Preview publish
  and Merge to `main` (the owner's permission); Acquisition stays paused
  (OD-16/OD-19).
- **UI for the request id:** the id is on the header and in the error body of every
  failed answer; the pages do not display it beside their error text yet (a page
  change, next step).

## 6. Decisions, keys and permissions needed from the owner (exactly)

1. **Owner keys:** `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH`, `OWNER_MFA_SECRET`
   (advisory `secondFactor`), `DATABASE_URL_DEV` (advisory `restoreSeparate` and the
   real backup/restore), `BACKUP_SIGNING_KEY` (advisory `backupSigning`),
   `TELEGRAM_BOT_TOKEN`, `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`,
   `INSTAGRAM_TOKEN`, `SMTP_URL`, `AI_API_KEY`, `TRIPO_API_KEY`/`MESHY_API_KEY`.
2. **Publishing:** permission to publish the Preview and to Merge to `main`.
3. **Business/legal (unchanged):** 25 % vs 30 % reward cap (OD-02), official
   sanctions source (M-66, 1.14), the contract's final legal text (2.12), the
   live market data source and licence (M-70/M-71), the representative
   agreement and payment policy (OD-14/OD-15), the minimum margin, the
   one-or-two-interfaces decision (M-87), the anonymous negotiation room
   (M-55, M-78).
4. **Acquisition** stays paused until the owner restarts it.

## 7. Constraints kept in this round

- Commit and Push only to `stage-b/verify` (commit `0da5bbb` and the documentation
  commit; the untracked blueprint PDF and `stage-a-package/` stay untracked).
- No Merge to `main`, no Deploy, no Preview publish, no real migration/DDL, no
  Secret change, no cost, no real message, trade contact or payment.
- No accepted round reopened; no unrun test claimed as passed; every number above
  is from the job log named here.
- No new dependency, no DDL, no new environment variable, no new permission name.
