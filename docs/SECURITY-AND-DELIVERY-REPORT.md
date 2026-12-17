# IRX — second factor, real roles, and a delivery queue that survives a restart

دور تازه: سه لایه‌ای که «آماده بهره‌برداری» بدون آن‌ها ادعا بود — عامل دوم ورود،
تفکیک واقعی دسترسی، و صف ارسالِ پایدار. هیچ Migrationی اجرا نشد، هیچ دادهٔ واقعی
تغییر نکرد، هیچ Commit/Push/انتشار Production انجام نشد.

## What was decided, and why these three first

The 110-row matrix still has 33 rows with nothing built. Among them, three decide whether
anything else can be operated safely, and none of them needed a migration, an account, or
the owner's data:

1. **A password alone must not be the whole key.** Every sensitive act (a full backup, a
   restore, the database string, the seed reset) hung on one typed password with a 30-day
   cookie.
2. **A permission written in a page is not a permission.** The server had one identity.
   The `roles` table has existed since 001 and nothing read it.
3. **A message that lives only in the process is lost exactly when it matters.** The
   `outbox` table has existed since 001 and nothing wrote to it; `M-46` was `PARTIAL` for
   that reason alone.

The representative network, the accounts behind the six unused roles, and the database
tests (two writers, 10 000 rows, rollback, restore) remain the next stage; they need a
migration and an approval, and I did not fake any of them.

## 1. The second factor — `server/mfa.js`

RFC 6238 TOTP (HMAC-SHA1, six digits, 30 s, one step of drift), base32 secrets, a secret
shorter than ten bytes read as *not configured* rather than as a weak key, and one accepted
code per step so a code seen over a shoulder is not a second sign-in.

| Claim | Evidence (executed in the build) |
|---|---|
| The codes are the standard's own | `selftest`: «makes the code the RFC prints for 59 s» = `287082`, «and for 1111111109 s» = `081804`, «and for 20000000000 s» = `353130` — RFC 6238 appendix B |
| A code is one sign-in | `selftest`: «a code the app shows is accepted» then «the same code is not a second sign-in» |
| A slow clock still signs in | `selftest`: «one step of drift is accepted» |
| A bad secret is refused, not weakened | `selftest`: «a secret shorter than ten bytes is refused rather than used» |
| A password alone is not enough | `http-test`: «a password alone is refused once a second factor is set» (401, `mfa:true`), «a wrong code is refused», «the password with the code signs the owner in» (200) |
| The session says what it carries | `http-test`: «the session says which role it carries and that a code was given»; a visitor gets `role:""`, `rights:[]` |

Set `OWNER_MFA_SECRET` (`node server/mfa.js enrol`) and the sign-in page grows the code
field by itself. Unset, everything works as before. Sessions last `SESSION_HOURS` (default
720, never more).

**Not proved:** the gate that refuses a *sensitive act* to a session signed without a code
(`needsCode`) cannot be reached in a test — a session without a code can only be an old
cookie, and the test cannot sign one. It is code with a named path and no test, and is
reported as such.

## 2. Real roles — `server/rbac.js`

Eight roles, the same eight the migration writes, with a permission per route; `*` is the
owner only; an unknown role, an unknown permission and an empty role all answer no.

Two of the eight are reachable today and both are enforced on the server:

- `owner` — the session, every permission;
- `auditor` — the new read key `IRX_READ_KEY`, sent as `x-irx-read-key`: reads the
  document, the report, the audit trail and the outbox, and is refused every write.

| Claim | Evidence |
|---|---|
| The matrix is coherent | `selftest`: «the owner may do everything the server names», «every right of every role is a permission the server knows», «a right that is not in the table is refused to the owner too» |
| It is not decoration | `selftest`: «every right in the table is the gate of a real route» — each right must appear as the gate of an actual route in `server/index.js` |
| The auditor reads | `http-test`: «the read key reads the document / the report / the audit trail» (200 each) |
| The auditor cannot write | `http-test`: «the read key cannot change a record» (401), «the read key cannot run the relay» (401) |
| No key is no key | `http-test`: «a caller with no session and no key is refused the document», «a wrong read key is not a reader» |

**A behaviour change, on purpose:** a live process (`IRX_ENV=production`) with no password
and no key now refuses its own records (`/api/state`, `/api/intake`, `/api/report` → 401).
Before, writes were closed and reads were open — the records of a process nobody had set up
were readable by anyone who found it. The one rule is now one rule. `http-test` was changed
to assert this instead of the old behaviour; the version check it used moved to
`/api/health`, which carries it.

**Honest limit:** six roles (`manager`, `trade`, `sales`, `supplier`, `compliance`,
`finance`) have their rights written down and **no account behind them**. A matrix without
an account is a plan, not a control; the report says so rather than counting them.

## 3. The outbox — `server/outbox.js`, written into the `outbox` table

A message with a recipient gets a row in the same transaction as the message, so a crash
after the commit loses neither. The row carries an idempotency key (unique in the table),
an attempt count, the last reason, the next try, and the moment it was sent.

| Claim | Evidence |
|---|---|
| One event, one row | `selftest`: «a message is one row, queued», «the same words to the same recipient are the same message, not a second row» |
| Two deliberate messages are two rows | `selftest`: «two messages with their own keys are two rows, even with the same words» — the key is the message, so a repeated text is still delivered |
| Failure is counted, not hidden | `selftest`: «a failed attempt is counted and waits», «the reason it failed is kept word for word», «a failed row is not tried again before its wait is over» |
| It gives up, visibly | `selftest`: «after five attempts the row is dead, and no longer tried» |
| Sent means once | `selftest`: «a delivered message is sent…», «a message is sent once», «a sent message cannot be failed afterwards» |
| The route queues it | `http-test`: «a message with a recipient is accepted and queued», «the same request twice writes nothing and says so», «the two sends left one new message and one outbox row» |
| No delivery is invented | `http-test`: «the relay says it is waiting when no channel is set, and claims nothing» (`sent:0`, `waiting:1`), «the waiting message keeps its place and its count» (`attempts:0`) |
| Only the owner works the queue | `http-test`: «the outbox is not readable without a session» |
| It reaches the table | `selftest`: «the outbox row is written in the same transaction as the change», «the outbox is not pruned by a change», «the outbox table is one the migration must have made», «the database refuses the same message twice by its own key» |

`/api/health` answers `outbox:{durable,queued,sent,dead}`; `durable:false` on a process with
no migrated database, so no page can claim a restart keeps the queue when it does not.
`irx-db.html` shows the queue and has a **Try delivery now** button; the server also works
the queue by itself every minute once a channel is configured.

**Not proved:** a real delivery (no channel key is set here), and the crash between "the
channel accepted it" and "the row says sent" — that window can repeat one message on a
channel without an idempotency key. The file's own header says this.

## 4. What the build proved, in one line

`Dockerfile` → `pages`, `selftest`, `secret-scan`, `site-test`, `publish-site --check`,
`migration-check`, `matrix-count`, `env-check`, `http-test`, `offline-test`, `store-test`
all passed on this tree (the preview published from it). The three test failures found on
the way were real and were fixed: `snapshot()` read `doc.outbox` before `init()`, a live
process with no identity had become readable, and the outbox key was the text instead of
the message (so a second identical message would never have been delivered).

## 5. Red lines kept

- No migration was run; 001–003 stay as they were applied on `dev`, 004 stays **not
  queued**, and `tools/migrate.js` still refuses unless `IRX_MIGRATE=1` + `IRX_ENV=preview`
  + `DATABASE_URL_DEV` + the approved fingerprint + a signing key.
- No Production access, no restore, no real data touched.
- No commit, push, merge or publish of the live site; the preview was published (it is the
  build check).
- No secret written into a file: `OWNER_MFA_SECRET`, `SESSION_HOURS` and `IRX_READ_KEY` are
  in the key cards only, and `docs/ENV-INVENTORY.md` names them without a value.

## 6. What now needs the owner's decision

1. **Turn the second factor on**: run `node server/mfa.js enrol` once, put the secret in
   `OWNER_MFA_SECRET`, scan the URI. Nothing else changes; the sign-in page asks for the
   code from then on.
2. **Approve 004** (`deals.road`, `offers.cost`) and, as a separate act, add it to
   `tools/migrate.js` — then the deal's road survives a restart. I did not add it.
3. **A representative network** is the next product stage and needs migration 005; the
   architecture is in `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` and nothing of it is
   built.
4. **Accounts for the six unused roles** is the stage after that; it is what makes
   `manager`, `trade`, `sales`, `supplier`, `compliance` and `finance` more than a table.
