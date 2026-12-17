# IRX — SECURITY & RECORD-OWNERSHIP AUDIT

Companion to `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the authority). Rows referenced
here as `D2-xx`, `D3-xx`, `D13-xx` are that register's rows.

Evidence: **static inspection of the current working tree only.** No server was started, no request
was sent, no account was created, no attack was attempted. Every claim below is a code reading. Where
the code says a control exists, this document says so; where the control has never been exercised, it
says that too.

---

## 1. Verdict

| Question | Answer |
|---|---|
| Is there real authentication? | **Yes.** scrypt password, signed HttpOnly `SameSite=Lax` cookie, a durable session record that can be ended, TOTP second factor (RFC 6238), per-address attempt limit, per-account lockout, invitations with a hashed single-use token. |
| Is there real authorisation? | **Yes at two levels, with gaps.** Eight roles, a route→permission table enforced by one `refuses()` call per route, and a row-level scope (`server/scope.js`) with a fail-closed refusal for lists it cannot scope. |
| Can one party read another's confidential record? | **No hole found in code for the lists that carry an owner field.** It is **unproven**: no second real account has ever existed, and seven of nineteen lists have no owner field at all (D2-06). |
| Can an unauthenticated caller read records? | **Yes, in two configurations** — no owner password set on a live process (D2-01/D2-02), and `/api/backup/status` outside the RBAC gate (D2-01). Both are configuration-dependent, not reachable on a correctly configured preview. |
| Is the security work safe on disk? | **No.** The whole security layer is untracked (D13-01). |

**Security status: PARTIAL — sound design, unproven, three configuration-dependent exposures.**

---

## 2. Identity and session model, as built

### 2.1 Two identities reach the permission table

1. **The owner** — `OWNER_PASSWORD` or `OWNER_PASSWORD_HASH`, checked with `scryptSync` and
   `timingSafeEqual`. On success a session record is created and its id is signed into the cookie.
2. **The read key** — `IRX_READ_KEY`, header `x-irx-read-key`, mapped to role `auditor`, reads only.

An **account** (a person other than the owner) signs in at the same route by naming an e-mail; the
session then carries that account's own role, `supplierId` and `repId`. `server/auth.js:116-147`
reads all three **from the session record**, never from the cookie body, so a stolen cookie cannot
widen a role.

### 2.2 What the cookie carries and what it cannot be made to carry

`sessionValue()` signs `{exp, user, role, mfa, sid}`. The signature is HMAC-SHA256 over a secret
derived from the salt, the password digest and `SESSION_SECRET`. Consequences:

- A role cannot be edited in the browser — the signature fails.
- A session ended in `server/accounts.js` is refused on the **next request**, because `session()`
  looks the record up and returns null when it is gone (verified in code, `server/index.js:129-131`,
  `server/auth.js:132-142`).
- The owner's own session carries a `sid` too (`server/index.js:780-783`), so it is also revocable.

### 2.3 The defects in this model

| Finding | Detail |
|---|---|
| **D2-04** fixed salt | `salt = "irx-owner-sign-in"` is a constant. The scrypt digest for a given password is identical on every install, so it is pre-computable and cannot be salted per deployment. The stated reason is that sessions must survive a restart. The correct fix is to sign sessions with `SESSION_SECRET` and use `OWNER_PASSWORD_HASH`'s own random salt (already supported by `node server/auth.js hash`). |
| **D2-09** TOTP replay | A used code is refused again only within the process life. Restart → the same 30-second code is accepted. Documented honestly in `server/mfa.js:16-20`. |
| **D2-10** counters | Attempt window, public-form limit and write limit are all in-memory `Map`s. Two instances do not share them; a restart forgets them. Per-account `lockedUntil` **is** durable. |
| **D2-17** CSRF | `x-irx-csrf: 1` plus `SameSite=Lax`. Defeats a cross-site form post; does not defeat a same-site script. Acceptable for a single-origin app, not a token. |

---

## 3. The authorisation stack, three layers

```
layer 1  reads(req) / authorized(req)        "is this caller signed in at all?"
layer 2  refuses(req, res, "<permission>")   "does this ROLE hold this RIGHT?"
layer 3  scope.checkChange(person, action)   "is this ROW this PERSON's?"        (writes)
         scope.visible / scope.document      "which ROWS may this person read?"   (reads)
```

**Layer 2 is enforced for every route that changes or exposes records.** `server/rbac.js:179-216`
names 37 method+path pairs and their permission; `tools/selftest.js:2083-2087` fails the build if any
listed route lacks a literal `refuses(req, res, "<permission>")` call in `server/index.js` or
`server/scope.js`. That is a genuine, mechanical guarantee against a route silently losing its gate.

**Layer 3 is enforced for writes** in two places: `store.act()` calls `scope.checkChange` **before**
the idempotency lookup and **again** against the draft it is about to modify
(`server/store.js:466-504`). The second call is the important one: it means a scoped change is judged
against the record as it currently is, not against a body a caller could craft.

`scope.stampChange` then writes the actor's identity onto the row the change created
(`server/scope.js:184-192`), so no action can mint an unowned row.

---

## 4. Record ownership — what actually protects a row

### 4.1 The rule table

`server/scope.js:26-44` maps each list to the field that names its owner:

| List | Owner field | Scoped role can read? |
|---|---|---|
| `offers`, `bids`, `participants` | `supplierId` | yes |
| `requests`, `deals`, `tasks`, `messages`, `contacts` | `ownerId` | **only if the column exists** (D2-05) |
| `rfqs`, `buyers`, `suppliers`, `alerts`, `intake`, `trash`, `units`, `products`, `channels` | `null` | **never — refuses the whole list** (D2-06) |

### 4.2 Two independent ways scoping silently fails open or closed

**(a) Fail-closed to a refusal — safe but blocking.** `visible()` returns `ok:false` with the list
named when the field is `null`. `document()` then returns `ok:false` entirely if *no* list could be
scoped (`server/scope.js:159-164`). So a supplier account on a database without the `owner_id` column
does not see everything — it sees nothing, and the answer says why. This is the right failure
direction. It also means the scoped-role product does not work until D2-05 is resolved.

**(b) The `owner_id` column is not guaranteed to exist.** `server/db.js:193-202` probes
`information_schema` once at boot and sets `ownerReady`. `writeOwner` returns immediately when the
flag is false. The column is created **only** by `docs/migrations/005-row-owner.sql`, which
`tools/migrate.js:145,182-186` holds unless `IRX_MIGRATE_COLUMNS=1`. Therefore:

- On a database where 005 has not run, every `ownerId` stamp lives in the in-memory document and in
  the `meta` JSON payloads — but **not** in a column — so it is lost on restart.
- After a restart, `requests`/`deals`/`tasks`/`messages`/`contacts` rows carry `ownerId: ""`.
  `mine()` returns false for every row. A `sales` account reads an empty company. **Fail-closed,
  not a leak** — but the "seller sees its own book" requirement is unmet.

No path was found in which a missing column causes a *leak*. That is worth stating plainly because it
is the single most important negative result of this audit.

### 4.3 The lists that cannot be scoped — where the real exposure would be

Seven lists have no owner concept. A role without `records:all` is refused them. But three roles do
hold `records:all`: `owner`, `manager`, `trade`, `compliance`, `finance`, `auditor` — six of the eight.
`records:all` on `trade` and `sales` deserves scrutiny:

- `trade` holds `records:all` **and** `records:write`, and `scope.checkChange` short-circuits to allow
  everything for such a role (`server/scope.js:215`). A trade operator can therefore modify any row of
  any list, including a supplier's offer belonging to a different supplier.
- `sales` holds `records:own` and is refused whole-list replacement (`type:"records"` → 403,
  `server/scope.js:218-220`), which closes the largest write hole.

**This is a deliberate design** (a trade desk works the company's book), not a defect. It is recorded
here so that no reader mistakes `trade` for a scoped role: it is not, and its account must be treated
as a privileged account that needs the second factor. `rbac.SECOND_FACTOR` currently lists
`owner`, `manager`, `finance`, `compliance` — **`trade` is not in it** (see §7).

### 4.4 The cross-account surfaces reviewed and found sound

| Surface | Finding |
|---|---|
| `/api/state` | Scoped through `scope.document`; global config and financial settings are deliberately not copied into a scoped answer (`server/scope.js:134-166`). |
| `/api/report` | Built from the **scoped** document, so a seller's counts are its own (`server/index.js:1656-1667`). |
| `/api/messages` | `scope.visible(person, "messages", ...)`; refuses rather than shows all (`server/index.js:1569-1578`). |
| `/api/reps` | A representative reads its own record and no other **whatever id it sends** — `list()` never reads a query id for a scoped caller (`server/reps.js:129-147`), and `performance()` refuses another id (`server/reps.js:377-380`). |
| `/api/services` | `mine()` — `records:all`, or the caller's own `repId` (`server/services.js:139-144`); enforced on `list`, `step` and `compare`. |
| `/api/cost` | Role-gated (`cost:read`/`cost:write`/…); margin dropped from the answer for a role without `margin:read` (`server/costs.js:253-258`). Cost files are **not** scoped by deal ownership — a `trade` or `finance` account can read the cost file of any deal by id. Consistent with those roles holding `records:all`, but it means a deal id is a capability. |
| `/api/quote-compare` | **Fails closed** for any caller without `records:all` (`server/index.js:1013-1018`). A scoped role is refused before the snapshot is read, so it cannot see another buyer's case, offers or supplier ids. This is the correct temporary posture (D2-07). |
| `/api/action` | Scope checked twice, response scoped (`server/index.js:1908-1938`). |
| `/api/accounts` | Read gated by `account:read`; every change additionally requires `roleOf(req) === "owner"` — so a `manager` holding `account:read` still cannot invite, change a role or remove (D2-03 governs the read side only). |
| `/api/backup`, `/api/restore`, `/api/reset`, `/api/setup/database` | Owner + permission + second factor. Restore additionally refuses before reading when the live and dev databases are not provably apart (`server/index.js:2113-2132`). |
| `/irx-*.html` owner pages | Served only with a session **and** `page:owner` — a supplier account is refused the page itself, not just the link (`server/index.js:488-505`). |
| `/docs/`, `/server/`, `/tools/`, `/.git/`, `/.github/` | 404 by `HIDDEN` prefix; dot-dot, encoding and doubling are refused (`server/index.js:460-519`). |
| `/api/backup/status` for a stranger | Built from configuration only — no connection, no host, no record (`server/index.js:2019-2023`). Good. |

---

## 5. Privilege escalation and separation of duties

### 5.1 Escalation paths reviewed

| Path | Result |
|---|---|
| Give yourself a role | Blocked: `/api/accounts` POST requires `roleOf(req) === "owner"`, and no other route writes a role. |
| Raise a session's role by editing the cookie | Blocked: HMAC signature. |
| Reach an owner page by URL | Blocked: server-side `page:owner` check. |
| Reach a record route with a read key | Read key maps to `auditor`: every write route calls `authorized()` first, which never accepts `x-irx-read-key`. |
| Spend the owner's model key anonymously | Blocked: `/api/assistant` and `/api/translate` require a session and `assistant:use`. |
| Read another representative's registry | Blocked: `list()` and `performance()` ignore a supplied id for a scoped caller. |
| Reassign another representative's customer | Blocked: `assign()` refuses a record already held (`server/reps.js:270-277`). |
| Approve your own service request | Blocked: `step()` refuses when `who.id === record.createdBy` (`server/services.js:288-290`). |
| Verify a cost line you wrote | Blocked: `verifyLine()` refuses when `by === line.by` (`server/costs.js:430-432`). **Except** the commission line, which is written already verified (D8-04). |
| Widen a scoped read by passing an id | Blocked in `reps`, `services`, `scope`; `quote-compare` fails closed. |
| Replace a whole list as a scoped role | Blocked: `type:"records"` → 403 (`server/scope.js:218-220`). |
| Make a scoped change the table does not know | Blocked: `CHANGES[type]` miss → 403 (D2-18 is the *cost* of this rule, not a hole). |

### 5.2 Separation of duties — what is real

- Writer ≠ verifier of a cost line: **real** (`server/costs.js:430-432`).
- Opener ≠ approver of a service request: **real** (`server/services.js:288-290`).
- `trade` may write a cost but not verify it, and never sees the margin: **real** (`rbac.js:86-91`).
- `compliance` reads the trail and the files and changes nothing: **real** (`rbac.js:111-115`).
- `auditor` reads everything and writes nothing, and may not open the owner's pages: **real** (`rbac.js:130-135`), because those pages write on load.

### 5.3 Separation of duties — what is missing

| Gap | Detail |
|---|---|
| **No dual control on money** | The owner sets the commission, makes the final offer, verifies nothing and approves nothing else. There is one human with every financial act. A second human is required for a real brokerage. |
| **No denial audit** (D2-11) | A refused read leaves no row. |
| **`trade` needs no second factor** | `rbac.SECOND_FACTOR` omits `trade`, yet `trade` holds `records:all` and `records:write`. A single stolen password for a trade account reaches every row in the company. |
| **No re-authentication for a sensitive read** | `/api/cost` and `/api/report` need a session, not a code. |
| **No session list enforcement per device** | Sessions can be ended, but there is no per-device naming, no last-seen display to the user, and no "this was not me" flow. |
| **No API key rotation flow** | `IRX_API_KEY` / `IRX_READ_KEY` are static; rotation means redeploy. |

---

## 6. Confidential-identity protection (the core promise)

The requirement is: a buyer never learns the supplier's contact details before IRX discloses them, and
vice versa. What enforces it today:

| Mechanism | Where | Strength |
|---|---|---|
| Public catalogue is an allow-list | `server/showcase.js:22` — `["code","product","country","category","description"]` | **Strong.** A new private field cannot leak by accident because the projection names what goes out, not what stays. |
| Public text is redacted | `showcase.js:35-43` — e-mail, URL, phone, messenger handle stripped | **Good**, but redaction is best-effort; `signs()` flags the attempt for the owner's queue rather than blocking it. |
| Buyer view without supplier id | `server/quote.js` comparison carries `supplierId` only to a caller with `records:all`; the buyer route fails closed | **Strong today** (D2-07) |
| Case history sanitised for the buyer | `server/request.js` (buyer projection), `shared/p1.js` | **Present in code**, unverified |
| Messages carry no supplier contact | `server/services.js:233-254` (`compose`) deliberately omits buyer, goods cost, commission and margin | **Strong** |

What does **not** exist:

- No per-deal **alias** (a supplier appears in a buyer's thread under a stable pseudonym).
- No **disclosure record** — nothing says what was revealed to whom, when, and by whose approval (D7-06).
- No **file inspection** — a supplier can attach nothing today, so this is a future risk, not a present one.
- No **watermarking** of a document handed out.

**Conclusion.** Identity protection is real for the surfaces that exist (public catalogue, service
outreach, quote comparison) and absent for the ones that do not (documents, contracts, meetings).

---

## 7. Full defect and gap list — security only

| ID | Sev | Finding | Owner action? |
|---|---|---|---|
| D2-01 | P1 | `reads()` open when no password is set; `/api/backup/status` outside the RBAC gate | No |
| D2-02 | P1 | `IRX_ENV` unset ⇒ blocked storage but open app | No |
| D2-03 | P2 | `?account=` omitted ⇒ every session to any `account:read` holder | No |
| D2-04 | P2 | Fixed scrypt salt | No |
| D2-05 | P1 | `owner_id` column not guaranteed ⇒ scoping lost after restart | **Yes (DDL)** |
| D2-06 | P1 | Seven lists unscopable ⇒ refused to scoped roles | No |
| D2-07 | P1 | Quote comparison unavailable to buyers (fail-closed stop-gap) | No |
| D2-08 | P1 | Row isolation never tested (one account only) | **Yes (account)** |
| D2-09 | P3 | TOTP replay window after restart | No |
| D2-10 | P3 | Limiter state lost on restart | No |
| D2-11 | P2 | Denials not audited | No |
| D2-12 | P2 | CSP report-only; no `X-Frame-Options` | No |
| D2-13 | P2 | No e-mail ⇒ invitation delivery is manual | **Yes (service)** |
| D2-17 | P3 | CSRF is a custom header, not a token | No |
| D2-18 | P1 | Scoped roles cannot create a contact, buyer or case | No |
| D6-07 | P1 | No owner payment approval or settlement record | No |
| D7-03 | P1 | A cost line is "verified" against a fabricated document id | No |
| D8-04 | P2 | The commission line is written already verified by its author | No |
| D11-01 | P1 | No CI ⇒ an unexercised guard can sit on `main` | No |
| D13-01 | **P0** | The entire security layer is untracked; one lost device erases it | **Yes (commit)** |
| D13-02 | P1 | No test evidence for this tree | No |

Additional security observation not in the register as a separate row: `trade` should be added to
`rbac.SECOND_FACTOR` — recorded inside D2-08's corrective work.

---

## 8. Threat model, short form

| Threat | Present control | Missing control |
|---|---|---|
| Stolen owner password | Attempt limit, lockout, TOTP (if set) | — |
| Stolen `sales` password | Row scope (once D2-05 is fixed) | No second factor, no anomaly detection |
| Stolen `trade` password | Permission gate only | **No second factor despite `records:all`** |
| A supplier reading a competitor's offer | `offers` scoped by `supplierId`; auction bids gated by participant status | Untested with a real account |
| A buyer reading supplier identities | `quote-compare` fails closed; catalogue allow-list | No per-deal alias, no disclosure log |
| Forged Telegram identity | `telegram.js` sends only; no inbound identity trust | No verified identity binding (no token configured) |
| Malicious upload | No upload exists | Whole capability (D7-01) |
| Injected record / stored XSS | Pages build DOM with `textContent` in the newer modules | Older `innerHTML` string concatenation in `irx-command.html` was not audited line by line |
| Secret in the repository | `tools/secret-scan.js` in the build; `.gitignore` covers `.env` and backups | No scan of git history |
| Data loss by deploy | Database is the record | **Memory fallback on a database outage accepts writes that vanish** (D3-17) |
| Loss of the source | — | **Nothing is committed (D13-01)** |

---

## 9. What would make this domain ACCEPTABLE for a pilot

In order, and nothing else:

1. Commit the tree (D13-01). *Everything else is worthless if it can be lost.*
2. Close the memory fallback for production (D3-17).
3. Make `reads()` fail closed, and put `/api/backup/status` behind `refuses` (D2-01).
4. Refuse record routes when `IRX_ENV` is blocked (D2-02).
5. Apply migration 005 **or** carry `ownerId` in the existing JSON payload (D2-05) — then create a
   second real account and record the observed 200/403 pairs (D2-08).
6. Add `trade` to `SECOND_FACTOR`.
7. Take one signed backup with `BACKUP_SIGNING_KEY` and store it off the container (D3-15).
8. Run the ten build scripts and keep the output (D13-02).

Items 1–5, 7 and 8 need no decision from the owner beyond the DDL approval in item 5 and the key in
item 7.
