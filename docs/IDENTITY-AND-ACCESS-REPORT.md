# IRX — identity, access and the delivery queue: what is built, what is proved

این دور سیستم حساب‌های کاربری را ساخت، روی همان زیرساختی که دور قبل داشت (مجوزها،
عامل دوم، صف ارسال) و بدون هیچ Migration اجراشده. هیچ Commit/Push/انتشار Production نشد.

## A. What was built in this round

| Part | File | What it does |
|---|---|---|
| Accounts (real identities) | `server/accounts.js` (new) | Invitation-only accounts, one per address; a password of twelve characters or more kept only as a scrypt hash with its own random salt; a single-use invitation token hashed at rest and good for 72 h; ten wrong passwords lock the account for fifteen minutes; suspend/remove; the last owner is never suspended or removed; every change writes an `account.*` audit line |
| Second factor per account | `server/accounts.js` + `server/mfa.js` | Two-step enrolment (`428` with a secret and a URI, then a code), and the per-role rule: `owner, manager, finance, compliance` cannot be activated or given that role without a proved authenticator; the code memory is **per scope**, so one account's code is not refused because another one signed in in the same thirty seconds |
| Sessions that can be ended | `server/auth.js` + `server/index.js` | The session cookie now carries the id of a session record; `auth.session()` refuses a cookie whose record was ended, so ending a session ends the access **on the very next request**; `GET /api/accounts/sessions` lists them; `POST /api/accounts/revoke` ends one or all of one account |
| The owner as a record | `server/accounts.js` `seedOwner` | The owner is an account like everyone else (`USR-OWNER`), seeded once at start-up from the key cards (`OWNER_PASSWORD`, `OWNER_MFA_SECRET`, `OWNER_EMAIL`), with one audit line |
| Permission table, enforced | `server/rbac.js` + `server/index.js` | Every route that stands for a right is gated by `refuses()`; the reads that used to need only the write key now also take the read key (`auditor`); an account route is the owner's own act only |
| Pages | `irx-accounts.html` (new), `irx-invite.html` (new), `irx-db.html` | The owner invites, changes a role, enrols or replaces a second factor, suspends, removes, reads and ends sessions; the invited person chooses their own password and proves their authenticator |
| Durable outbox (kept) | `server/outbox.js`, `server/db.js`, `server/store.js` | Unchanged in design this round, plus one proven defect fixed: the sort probe `find()` indexed by `id` only |

## B. What the build proved (this tree, in the Dockerfile)

`selftest.js` (new checks, all executed):
- the password rule: short, common, the address inside, one character repeated — each
  refused; a long one without the address accepted;
- an invitation: one per address, a token of 32+ hex characters that appears **nowhere**
  in the record, the public view carrying no salt/hash/secret/invite, a role outside the
  eight refused, a wrong token `404`, a used invitation `404`;
- a manager's second factor: `428` with a secret and URI, the account **not** active
  after that step, a wrong code `401`, the right code activating it, the activation on
  the audit trail;
- sign-in: wrong password `401`; the right password alone `401, mfa:true` for a manager;
  the right code `ok`; **ten** wrong passwords locking the account;
- a `sales` role activating from the password alone, signing in with one factor, and a
  second-factor role **refused** to an account that has none;
- sessions: opened by a sign-in, ended one by one, and "end all" leaving none live;
- suspension refusing the sign-in, the owner seeded once (and seeding twice writing
  nothing), and the last owner never removed;
- one code used by **two** accounts in the same thirty seconds (per-scope memory).

`http-test.js` (new `identityTest`, a real server, no database):
- owner sign-in with password **and** code → session id; the owner is in the account
  list; a visitor gets `401`;
- the owner invites a manager and gets a single-use token; a short password `400`;
- `428` with the secret, a wrong code `401`, the right code `200` with the account
  active; the invitation is not usable twice (`404`);
- the manager's password alone is `401, mfa:true`; with the code it signs in with the
  manager role; `/api/auth/me` shows the manager's role, `mfa:true`, and the rights of
  the one table (`records:write` in, `account:write` out);
- the manager reads `/api/state` and the account list but is refused a change to the
  owner's account (`403`);
- a `sales` account signs in with one factor and is refused `/api/system` with
  `permission: "system:read"` while its own allowed change (`/api/action`) is not
  refused;
- the owner reads the open sessions; ending every session of the `sales` account makes
  its very next request `signedIn:false` and `/api/state` `401`;
- ten wrong passwords for one account → `429` on the correct password **and** code.

Pipeline: `pages, selftest, secret-scan, site-test, publish-site --check, migration-check,
matrix-count, env-check, http-test, offline-test, store-test` all passed, and the preview
was published from this tree.

## C. What is **not** proved, said plainly

- **No test opened a database.** Accounts and sessions are written to the `meta` table as
  one JSON record per account/session, so they survive a restart **only with a database**;
  no row of that was executed here. Without a database they live in the process and a
  restart ends every session — `/api/health` answers `storage: "memory"` when that is so,
  and the accounts page says so first, before showing anything.
- The **outbox after a restart** is still `BLOCKED`: the write path is the same
  transaction as the message, but a real restart test needs a migrated database.
- A link between **an account and its own rows** (a supplier seeing only its own offers,
  a representative seeing only their customers) is **not built**: the role table says what
  a role may do, not which *rows* are that person's.

## D. Decisions made in this round (technical, within my authority)

1. **No migration 005.** Identity records are whole JSON records, one per account and one
   per session, in `meta` — the table every database already has. A migration would add
   columns (`users.password_hash`, `users.mfa_secret`, `sessions.user_id` with its own
   semantics) — and half a record in a table plus half in JSON is worse than one complete
   record in one place. When first-class tables are wanted (an index on an address,
   thousands of sessions), the proposal is 005 with `users.salt/hash/mfa_secret/locked_until`
   and `sessions.uid/role/ended`, and it moves `server/accounts.js` only — no page, no
   route and no rule changes with it. **004 stays unexecuted and unqueued.**
2. **A password is not a permission to give roles.** Only the owner manages accounts, on
   the server, and the role that needs a second factor cannot be handed to an account that
   has none.
3. **Ending a session must beat a valid cookie.** The cookie is a pointer to a record;
   the record decides. That is a deliberate, visible change: **without a database, a
   restart now signs everyone out**, including the owner, where before a 30-day cookie
   survived a publish. With a database, sessions are loaded at start-up and nothing is
   lost. Correctness over convenience, and the trade is stated.
4. **One rule, not two, for a live process with no identity:** `IRX_ENV=production` with
   no password and no key refuses its own records (`/api/state`, `/api/intake`,
   `/api/report` → `401`). The build test was changed to assert it.

## E. What needs the owner's decision now

1. **Turn on the owner's second factor** if you want it (it is optional until then):
   `node server/mfa.js enrol`, put the secret in `OWNER_MFA_SECRET`, sign in with a code.
   The exact procedure, including recovery when the phone is lost, is in
   `docs/OWNER-MFA-RUNBOOK.md`.
2. **Approve 004** so a deal's road survives a restart (still not run).
3. **The next stage I recommend:** per-record access (a supplier sees its own offers, a
   representative its own customers) and the representative network on this same identity
   infrastructure. It needs a table per link (proposed migration, not run) and the RBAC
   check moved from "may this role" to "may this role on this row".

## F. The price engine and the commercial data

`server/quote.js` and the twenty-stage deal (this round's predecessor) are untouched and
still green in the build: the comparison is read-only, `choice` is always empty, and the
engine names a missing cost line instead of pricing it at zero. Its persistence of the
road and the cost lines is still 004. The price engine therefore prices on numbers the
case holds in the process; none of that travelled to a database in this round.
