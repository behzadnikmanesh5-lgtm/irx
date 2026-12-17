# IRX — MASTER BUSINESS & TECHNICAL GAP REGISTER

> **Round after this audit:** seven code and test changes were made; see
> `docs/IRX-AUTONOMOUS-WORK-LOG.md` for the exact files and their evidence level (code
> inspected, not run). The rows below are the audit as it stood before those changes:
> D3-17, D2-01, D2-02 and D3-03 are addressed in code and await a build and a run;
> D8-02 has its assertion written and not yet run. Nothing else in this register moved.

**This file is the one authoritative register.** Every other report in `docs/` is history or evidence
for a row here. Where an older report disagrees with this file, this file wins and the older claim is
named as superseded in `docs/IRX-MASTER-REQUIREMENTS-RECONCILIATION.md`.

- Base: repository `.`, branch `main`, HEAD `5ad591a`, working tree **dirty** (34 modified, 70 untracked).
- Second repository `../irx`: `main`, `e57fe8a`, clean.
- Method: static inspection of every server module, every owner page, every tool, and 101 markdown
  documents. **No server was started, no test was run, no migration was executed, no database was
  read or written, nothing was deployed.** Every row is therefore *code-inspected*; no row in this
  file is *test-verified* or *runtime-verified* for the current tree.

Evidence classes used below:

| Code | Meaning |
|---|---|
| CODE | Read in the current working tree, at the file and line named |
| HIST | Asserted by an older report, not reproduced in this round |
| NONE | No implementation found anywhere in the repository |

Severity: **P0** data loss / total loss of work · **P1** blocks a core business workflow or a stated
control · **P2** important gap, operable with a workaround · **P3** improvement or accepted limit.

Status: **PASS** · **PARTIAL** · **NI** not implemented · **CD** confirmed defect (code contradicts
its own stated rule or the approved rule) · **NV** not verified · **BLOCKED** (needs a key, a
database, an outside service or an owner decision) · **KL** known and documented limit · **TESTGAP**
implemented but a required assertion is missing · **ACCEPTED** deliberate decision · **IMP** improvement.

---

## 1. Totals — exact, counted from the rows below

| Measure | Count |
|---|---|
| Unique findings in this register | **122** |
| P0 | **2** |
| P1 | **49** |
| P2 | **53** |
| P3 | **18** |
| Confirmed defects (CD) | **24** |
| Unverified suspected defects (NV) | **6** |
| Not implemented (NI) | **50** |
| Partially implemented (PARTIAL) | **17** |
| Blocked by a dependency (BLOCKED) | **7** |
| Known, documented limits (KL) | **7** |
| Deliberate, accepted (ACCEPTED) | **2** |
| Improvements (IMP) | **2** |
| Passed on code inspection (PASS) | **5** |
| Missing assertion (TESTGAP) | **2** |

Requirement-level totals (71 capabilities, derivation in the reconciliation document):

| Measure | Count |
|---|---|
| Approved requirements assessed | **71** (61 capability registry rows + 10 owner-approved commercial rules) |
| Historical requirement statements in `MASTER-IMPLEMENTATION-MATRIX.md` | 110 |
| Fully implemented (code complete, build-asserted) | **19** |
| Partially implemented | **19** |
| Not implemented | **27** |
| Blocked by an outside dependency | **5** |
| Not applicable (no path exists to enforce it) | **1** |
| Runtime-verified on the current tree | **0** |
| Implemented but unverified on the current tree | **19** |

---

## 2. DOMAIN 1 — Business model and commercial architecture

| ID | Sev | Status | Finding and impact (B business / S security / T technical) | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D1-01 | P1 | NI | The intermediary positioning is nowhere in the product: no "IRX connects, the parties transact" text, no disclosure ladder on the site or in the app. B3 S1 T0. | NONE. `content.js`, `index.html`, `irx-command.html` carry no such text; registry row `LEG-01` is NOT IMPLEMENTED | Publish a disclosure page and an in-app disclosure ladder (stage 1: no identity, stage 2: masked, stage 3: named after IRX approval) | M | Yes (text) |
| D1-02 | P1 | NI | No buyer entity: a buyer exists only as an RFQ row with a free-text company and e-mail. There is no buyer account, profile, or place a buyer can see its own case. B3 S1 T2. | `server/actions.js:947-977` (`submitRFQ`), `server/db.js:12` (`rfqs` table has no buyer FK), no buyer role in `server/rbac.js` | Add a buyer account type and a buyer-scoped read of its own cases (see D2-07, D4-01) | H | No |
| D1-03 | P1 | NI | Domestic, export, import/sourcing and global-service paths are indistinguishable in the data: no `path`/`market` field on a request, offer or supplier. B3 S0 T2. | `server/request.js:46-105` (case fields), `docs/IRX-50-ITEM-RECONCILIATION.md` row 2 ("no market field") | One additive column pass: `path` on `requests` and `suppliers`; validated enum; shown on every case | M | No |
| D1-04 | P1 | NI | No country activation or market-scope governance: nothing can mark a country prohibited, restricted or open. B3 S2 T2. | NONE. `server/reps.js:35` validates a two-letter country only; no country table, no allow-list | Country register with the nine checks the network architecture lists; default closed | H | Yes (policy) |
| D1-05 | P3 | ACCEPTED | Free registration with subscriptions off is satisfied by absence: there is no plan, quota or paid gate anywhere. Correct today, but nothing prevents a plan being added without the decision. | NONE (`FIN-01` NOT IMPLEMENTED) | Keep a stated invariant in the registry; no code | L | No |
| D1-06 | P2 | NI | No commercial risk/liability boundary is stated to a user: no terms, no limitation of liability, no statement of who contracts with whom. B3 S0 T0. | NONE (see D12-01) | Same deliverable as D12-01 | M | Yes (legal) |
| D1-07 | P2 | PARTIAL | The representative is modelled as one flat level with a free-term commission; the four-level authority ladder (introducer → coordinator → negotiation agent → signing agent) and the default "no signing authority" are not in code. B2 S2 T1. | `server/reps.js:175-199` (one record shape), `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` §8 (design only) | Add an authority level with default 0 and a written mandate record before any level above introducer | M | Yes (mandate text) |

**Domain 1 summary.** The intermediary model is honoured in the arithmetic (commission is separate
from the parties' price) but not in the product surface, and the four trade paths the business needs
do not exist as data.

---

## 3. DOMAIN 2 — Identity, authentication, authorization and security

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D2-01 | P1 | CD | `reads()` returns true for an anonymous caller whenever no owner password is set, even on a live process that has only a write key. Every record route is saved by the second gate (`refuses()` sees role "") — except `/api/backup/status`, which reads `reads(req)` and then returns the full `backup.status()` without calling `refuses`. | `server/index.js:144-150`, `server/index.js:2004-2030` | Make `reads()` fail closed (return false) whenever `auth.enabled()` is false and the environment is not open by explicit flag; give `/api/backup/status` its own `refuses(backup:read)` for the full answer | S | No |
| D2-02 | P1 | CD | With `IRX_ENV` unset (the container default), the environment is *blocked* for storage but the app is *open*: `roleOf()` returns `owner` when no password and no keys are set, so every read and write is allowed. Storage is memory, so the exposure is sample data and a writable in-memory document — but `/irx-command.html` becomes an owner-accessible dashboard with no sign-in. | `server/store.js:92-112`, `server/auth.js:276-283`, `server/index.js:155-157` | Refuse all record routes when `environment().blocked` is true; a blocked process should serve the site and the sign-in page only | S | No |
| D2-03 | P2 | CD | `GET /api/accounts/sessions` returns **every** session of the company to any role holding `account:read` when the `?account=` parameter is omitted — a compliance or auditor account can read every sign-in address. The per-account guard only applies when the parameter is present. | `server/index.js:881-894`, `server/store.js:940-942` | Scope the default: own sessions unless the role is `owner`/`manager`; return 403 otherwise | S | No |
| D2-04 | P2 | CD | The owner password is hashed with a **fixed** salt (`"irx-owner-sign-in"`), so the digest is identical on every install with the same password and is pre-computable. The stated reason is keeping sessions valid across restarts. | `server/auth.js:40-52` | Use a stored random salt (or `OWNER_PASSWORD_HASH`'s own salt) and sign sessions with `SESSION_SECRET`, so changing the salt no longer invalidates sessions | S | No |
| D2-05 | P1 | CD | The `owner_id` columns that row scoping depends on are created only by proposed migration `005`, which is held behind `IRX_MIGRATE_COLUMNS=1`. If the column is absent, `db.writeOwner` writes nothing and every `ownerId` is lost on restart, so a `sales` account reads an empty company. | `docs/migrations/005-row-owner.sql`, `server/db.js:145-156,193-211`, `server/store.js` (`writeOwner` guarded by `ownerReady`) | Either apply 005 with approval, or carry `ownerId` in the existing JSON payload the way `requests.note` already does, so scoping survives without DDL | M | Yes (DDL) |
| D2-06 | P1 | CD | Seventeen lists exist; seven of them (`rfqs`, `buyers`, `suppliers`, `alerts`, `intake`, `products`, `channels`) have no owner field, so `scope.visible` refuses them entirely to a role without `records:all`. A supplier or sales account therefore cannot see the buyer book, the supplier book or the intake queue at all — a refusal, not a filtered view. | `server/scope.js:26-44,113-128` | Give each list a real ownership rule (buyer id, supplier id, or company-level for `products`/`channels`) instead of `null` | M | No |
| D2-07 | P1 | PARTIAL | Quote comparison now fails closed for any caller without `records:all` — correct as a stop-gap, but no trusted buyer-to-case link exists, so the buyer-facing comparison (a core product) is unavailable to every scoped role. | `server/scope.js:93-97`, `server/index.js:1003-1018` | Build the buyer-to-case link (D1-02) and then scope `/api/quote-compare` by it, keeping the fail-closed default | H | No |
| D2-08 | P1 | NV | Row isolation between two real accounts has never been proven against a real database; the only account in the install is the owner. Every "each role sees only its own" claim elsewhere is a code reading. | `docs/IRX-EVIDENCE-MATRIX.md` ACC-06 NOT VERIFIED; no second account exists | Invite a second real account on preview and record the observed 200/403 pairs | S | Yes (account) |
| D2-09 | P3 | KL | A used TOTP code is rejected again only inside the process; a restart forgets the step number, so the replay window is the 30 s validity plus drift. | `server/mfa.js:16-20` | Persist the last accepted step per account | S | No |
| D2-10 | P3 | KL | Sign-in attempts, public-form and write limiters all live in a process-local `Map`; a restart clears them and a second instance has its own. | `server/auth.js:167-184`, `server/index.js:223-253` | Move the two counters to a table when the schema is next opened | M | No |
| D2-11 | P2 | NI | Authorization refusals are not audited. `audit_event` records changes; a 403 from `refuses()` or from `scope.checkChange` leaves no row, so an attempt to read another party's file is invisible. | `server/index.js:161-166,1912-1919`, `server/db.js:1287-1307` | Write a denial row (actor, route, permission, hash of address) before answering 403 | M | No |
| D2-12 | P2 | PARTIAL | CSP is sent report-only and `X-Frame-Options` is deliberately omitted, so the preview can be framed. No `frame-ancestors` enforcement. | `server/index.js:56-81` | Enforce CSP and send `X-Frame-Options: SAMEORIGIN` (or `frame-ancestors 'self'`) in production only | S | No |
| D2-13 | P2 | BLOCKED | Invitations, password resets and lockout notices have no delivery channel: no SMTP sender exists, so the owner must pass an invitation link by hand. | `server/accounts.js:213-256` returns the token; `server/index.js:440-447` lists `SMTP_URL` but no module reads it | Implement one e-mail sender and use it for invitation and security notices | M | Yes (service) |
| D2-14 | P3 | KL | Account lockout (`lockedUntil`) is in the account record and durable, but the per-address window is not (see D2-10). | `server/accounts.js` (`tries`, `lockedUntil`) | Covered by D2-10 | L | No |
| D2-15 | P3 | ACCEPTED | The invitation token is returned in the owner's own API response so the owner can copy the link; it is single-use, 72 h and stored hashed. Acceptable while there is no mailer. | `server/accounts.js:226-255` | Keep; revisit when D2-13 lands | L | No |
| D2-16 | P2 | PARTIAL | `/api/setup/database` lets the owner set the *development* connection string at runtime (owner + second factor). The separation of live and dev is proven by `backup.apart()`, which cannot run because no dev string is configured. | `server/index.js:951-995`, `server/backup.js` (`separate`, `apart`) | Prove `apart()` with a real dev database before any restore is attempted | M | Yes (dev DB) |
| D2-17 | P3 | KL | CSRF protection is a custom header (`x-irx-csrf: 1`) plus `SameSite=Lax`, not a per-session token. Adequate against form posts, not against a same-site script. | `server/auth.js:258-263` | Move to a signed double-submit token when the account work continues | S | No |
| D2-18 | P1 | CD | `scope.CHANGES` lists only change types on existing rows plus four creates that it then refuses outright. Every ordinary create — `contact-create`, `buyer-create`, `rfq-create`, and the message action — is absent, so a `sales` account (records:own) cannot add a contact or create a case at all; the scoped-role surface is effectively read-only apart from offers, bids and message moves. | `server/scope.js:55-73,214-238` | Add the create types with their ownership rule (a created row is stamped with the actor), instead of refusing them | M | No |

**Domain 2 summary.** Authentication is genuinely built: scrypt, signed HttpOnly cookie, a session
record that can be ended, TOTP, eight roles, a route-to-permission table, and per-row scoping with a
fail-closed refusal. It is **not** proven. The three structural weaknesses are (a) an open default
when no password is set, (b) an ownership column that no executed migration creates, and (c) seven
lists that cannot be scoped at all. No cross-account read hole was found in code; none has been
tested.

---

## 4. DOMAIN 3 — Database, storage and data integrity

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D3-01 | P1 | CD | Server start is **not** read-only: `store.init()` calls `db.ensure(pool)`, which executes 17 `create table if not exists`, 13 `alter table ... add column if not exists rev`, and schema probes on every boot. Migration policy says startup never changes schema. | `server/store.js:150`, `server/db.js:7-37,163-212`, `server/index.js:2298-2299` (comment says the opposite) | Move `ensure()` behind an explicit maintenance command (or only create `meta`), and fail closed when the expected schema is absent | M | No |
| D3-02 | P1 | CD | Every change rewrites the whole document in one transaction (all rows upserted, then rows outside the read window pruned). The read window is capped (messages 80, activity 200, contacts 500, intake 500, requests/offers 500, bids 1000), so a busy table silently loses rows that fall outside the window on the next write. | `server/store.js:233-269`, `server/db.js:255-294,953-971` | Per-list row writes with an explicit soft delete; remove the read-window pruning | H | No |
| D3-03 | P1 | CD | `costs.js`, `reps.js` and `services.js` each keep a process-local `Map` loaded once (`if (!pool || reps.size) return;`) and never invalidated. A second instance, or a second Cloud Run revision, sees stale cost files, representatives and service requests, and its writes can overwrite the other's. | `server/costs.js:55-59,158-173`, `server/reps.js:64-82`, `server/services.js:75-93` | Read through on every access (as `rateList()` already does), or add a version check per record | M | No |
| D3-04 | P2 | PARTIAL | Most case fields have no column: currency, specs, target price, documents, buyer message, delivery place, ready/transit days, delivery window, budget, source, step, suppliers, offers, tasks and events exist only inside `requests.note` behind the `IRX_REQUEST_V1:` marker. The database cannot query or constrain them. | `server/db.js:82-136,485-524` | One approved column pass for the case, then drop the JSON park | H | Yes (DDL) |
| D3-05 | P2 | CD | An invalid `dueDate` is written to `due_date` as `NULL` while the JSON payload keeps the original text, so the typed column and the payload disagree for the same record. | `server/db.js:138-143,514` | Refuse an invalid date at the edge instead of nulling it silently | S | No |
| D3-06 | P1 | CD | Two commission representations exist: `deals.commission`/`deals.fee` integers (used by `report.js`) and a `commission` line in the cost file (used by the pricing engine). Nothing reconciles them; the management report can state a commission the cost file contradicts. | `server/db.js:13`, `server/costs.js:492-562`, `server/report.js` (sums `deals.commission`) | One money model: the cost file is the record, and the report reads it | M | No |
| D3-07 | P2 | PARTIAL | Cost files, representatives, service requests, accounts and sessions are JSON blobs in `meta` (`irx:cost:`, `irx:rep:`, `irx:svc:`, `irx:account:`, `irx:session:`). No foreign keys, no per-field index, no constraint. The choice is documented as interim. | `server/db.js:1260-1283`, `server/costs.js:55-59` | Move the three business registries to tables when the column pass is approved | H | Yes (DDL) |
| D3-08 | P1 | BLOCKED | No restore has been executed against this tree, and the restore path cannot run: `backup.separate()` needs `DATABASE_URL_DEV`, which is not configured. Recovery is designed, signed and tested only with a stand-in. | `server/index.js:2104-2152`, `server/backup.js` (`separate`), `docs/IRX-EVIDENCE-MATRIX.md` PLT-04 BLOCKED | Configure a separate dev database, run the signed restore, and keep the transcript | M | Yes (DB) |
| D3-09 | P2 | KL | Conflict control is one document version, not a row revision: two writers of different rows in the same list still collide, and the loser is told to re-read. | `server/store.js:236-269` | Row-level `rev` comparison when D3-02 lands | M | No |
| D3-10 | P2 | KL | Every list is truncated by a hard `limit` in the read query; the page never says that it is looking at a window. | `server/db.js:953-971` | Report `truncated: true` with the window size | L | No |
| D3-11 | P3 | IMP | `readMeta` filters with `key like 'irx:cost:%'`, so every cost read scans `meta`. | `server/db.js:1266-1272` | A prefix index or a table | L | No |
| D3-12 | P2 | PARTIAL | The audit trail covers document and meta writes. Reads, exports (`/api/report?format=csv`), denials and failed restores are not recorded. | `server/db.js:1287-1307`, `server/index.js:1672-1681` | Audit exports and denials (see D2-11) | M | No |
| D3-13 | P2 | NI | No retention or erasure tooling: no way to delete one person's data on request, or to age records out. | NONE | Erasure by record id with an audit row, plus a retention policy | M | Yes (policy) |
| D3-14 | P2 | PARTIAL | Schema drift between `SCHEMA` in code and `docs/migrations/*` is checked only by `tools/migration-check.js` (text comparison); nothing compares the live database to either. | `tools/migration-check.js`, `server/db.js:7-24` | A read-only schema report in `/api/health` (columns expected vs present) | M | No |
| D3-15 | P1 | BLOCKED | No backup can be produced at all until `BACKUP_SIGNING_KEY` (32+ chars) is set — closed by design, but it means the install currently has no recoverable copy. | `server/index.js:2040-2047` | Set the key and take one signed backup, then store it off the container | S | Yes (secret) |
| D3-16 | P1 | NI | No point-in-time recovery, no off-site copy, no scheduled backup. The only copy of the truth is the single database. | NONE | Provider PITR plus a scheduled signed dump to storage | M | Yes (service) |
| D3-17 | P0 | CD | If the database cannot be reached at boot, `init()` falls back to **memory** and the process serves the seed document as if it were real, and accepts writes that are lost on restart. A live broker reading such a page sees sample buyers, sample deals and invented numbers. | `server/store.js:178-196` | In `IRX_ENV=production`, a failed database must stop the process (or serve read-only with a loud banner); never fall back | S | No |

**Domain 3 summary.** The pricing engine's arithmetic is the strongest code in the repository. The
storage layer beneath it is the weakest: a full-document rewrite with a truncated read window, three
process-local caches, a silent memory fallback, and no recoverable backup.

---

## 5. DOMAIN 4 — Buyer, supplier, product and service workflows

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D4-01 | P1 | NI | No buyer self-service: no buyer account, profile, request edit, status view or history. A buyer can only submit the public form and then wait. | NONE (see D1-02) | Buyer account + own-case read + request edit within the 17 steps | H | No |
| D4-02 | P2 | PARTIAL | Supplier registration opens an intake file and the owner moves it through six statuses; there is no supplier account, no supplier-side status view, and no way for the supplier to answer `needs_info`. | `server/showcase.js:8-91`, `server/index.js:1842-1875` | Supplier account linked to the intake record, with its own status page | M | No |
| D4-03 | P1 | NI | Supplier verification and product verification are the same single status on the intake row; an approved supplier and an approved product cannot be distinguished, and a supplier cannot be qualified once with several products. | `server/showcase.js:8,132-139` | Two records: supplier (verified/level/expiry) and product (per item, per supplier) | H | No |
| D4-04 | P2 | PARTIAL | The public catalogue projects approved intake rows, but there is no country→city→category index, no product identity of its own, no MOQ/standard/certificate fields. | `server/showcase.js:22,109-128` | Index + product record (see D4-03) | M | No |
| D4-05 | P1 | NI | No service-provider registry: `services.js` is a request pipeline (draft→awarded). There is no provider entity, licence, coverage, country or rating, so a forwarder cannot be qualified once and reused. | `server/services.js:28-47,158-229` | Provider record with country, capability, licence, validity | H | No |
| D4-06 | P1 | NI | No matching engine: supply and demand are never scored against each other; `matching` exists only as a stage name. | NONE; `server/actions.js:63` (stage label only) | Deterministic scorer over existing records, with the reason and the missing facts named per option | H | No |
| D4-07 | P2 | NI | Duplicate detection is per form (intake, RFQ, case) and entity-blind: the same company can exist as a buyer, a supplier and a contact with three identities. | `server/showcase.js:95-105`, `server/request.js:107-126` | One duplicate check across name, e-mail, phone and tax id | M | No |
| D4-08 | P2 | NV | The request→offer→deal chain exists in the API (`/api/action` types `offer-create`, `deal-create`), but no end-to-end run through the UI has been recorded for this tree. | `server/actions.js` (case and deal actions), `irx-trade.html` | Record one full chain from the public form to a deal, with the ids | M | No |
| D4-09 | P2 | NI | No transaction history per company and no 360 view: contacts, cases, deals and messages of one company cannot be seen together. | NONE | Company view joining the existing records by id | M | No |
| D4-10 | P3 | PASS | The case engine (17 steps, side states with a reason), the offer/quote engine (readiness, 12 comparison dimensions, no automatic choice) and the reverse auction (7 types, sealed bids, human award with a reason) are complete, coherent and assert-covered in `tools/selftest.js`. | `server/request.js:13-20`, `server/quote.js`, `server/auction.js`, `tools/selftest.js` | None; protect it with the missing HTTP tests | L | No |
| D4-11 | P2 | CD | Two case engines coexist: `requestEngine.create` in `server/request.js` and `ensureCase` in `server/actions.js`, both able to mint a case. One file can therefore produce a case the other does not know. | `server/actions.js:824-882`, `server/request.js:46-105` | Keep `request.js` as the only engine; `actions.js` calls it | M | No |
| D4-12 | P2 | NI | A supplier never declares what it really delivers: `costing.INCLUDED_BY` encodes the incoterm logic, but no record says "this supplier can do CIF to Hamburg". | `server/costing.js:61-73` | Capability declaration per supplier and product | M | No |

---

## 6. DOMAIN 5 — Global acquisition and AI intelligence

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D5-01 | P2 | PARTIAL | The AI gateway routes, prefers, tracks provider health and prices a call, but spend is passed in by the caller; there is no persisted budget or usage ledger, so a monthly ceiling cannot be enforced across restarts or instances. | `server/ai.js:69-94,237-247` (`keys`, `spent`, `budget` come from the caller) | Persist usage per day and per account; refuse when the ceiling is reached | M | No |
| D5-02 | P1 | NI | No AI decision record: the prompt, the answer, the model and the cost are not written anywhere. A broker cannot show why it recommended a supplier. | `server/assistant.js:44-81` returns the answer; no audit row; `/api/assistant` in `server/index.js:1492-1525` writes nothing | Write one `ai_call` audit row per answer (hash of prompt, model, tokens, cost, actor) | M | No |
| D5-03 | P1 | NI | No acquisition pipeline: nothing discovers a buyer or a supplier, nothing records "discovered / reviewed / verified", nothing turns a public source into a record. | NONE | Discovery pipeline writing to an intake queue with those three states | H | No |
| D5-04 | P2 | NI | No human review queue for anything a model produced; the rule "the model drafts, the owner decides" is enforced only by the fact that nothing is written. | `server/assistant.js:22` (prompt text) | A draft queue the owner accepts or rejects, with the acceptance recorded | M | No |
| D5-05 | P2 | BLOCKED | The Anthropic and OpenAI adapters exist but have never been called with a real key on this tree; every statement about model behaviour is theoretical. | `server/provider-anthropic.js`, `server/provider-openai.js`, no key configured | One controlled call with a low ceiling, recorded | S | Yes (key) |
| D5-06 | P3 | PARTIAL | The model table and its prices are hardcoded, and `ANTHROPIC_MODEL`/`AI_MODEL` appear in the environment inventory but are not read when the adapter picks a model name. | `server/ai.js:15-20`, `docs/ENV-INVENTORY.md:15,17` | Read the model name from the environment with the table as default | L | No |
| D5-07 | P3 | PASS | AI is genuinely centralised: one gateway, one adapter map, one budget check, one health record, no provider key outside the gateway, and the route is behind `assistant:use`. | `server/ai.js`, `server/assistant.js:65-72`, `server/index.js:1492-1525` | None | L | No |
| D5-08 | P2 | PARTIAL | There is no per-account AI quota: the assistant is limited by the public 10-per-hour-per-address limiter, shared with the RFQ form, so one account can spend the owner's key and block the intake form for its address. | `server/index.js:223-236,1504-1508` | Separate per-account counters, and a different limit for the public form | S | No |

---

## 7. DOMAIN 6 — Representative network and commission architecture

This domain holds the ten owner-approved commercial rules. **None of the ten has an implementation.**
The representative registry that does exist records a *contractual* commission term; it has no
connection to a deal, to a payment, or to money actually collected, so nothing can compute a reward.
The apparent exception — the service-provider band of 10–15% — is also absent: a service request ends
at `awarded` and produces no income record to divide.

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D6-01 | P1 | NI | No referral reward engine: the 15% buyer introduction, 15% supplier introduction and the 25% combined cap are not computed, stored or enforced anywhere. | NONE. Repository-wide search for `reward`/`attribution` finds only lead-source attribution in `server/ai.js:303` | Reward engine over the collected-commission record, with the cap computed, not assumed | H | No |
| D6-02 | P2 | NI | The service-provider introduction reward (10–15% of divisible net service income) does not exist; a service request ends at `awarded`. | `server/services.js:31-47` (terminal state `awarded`) | Divisible net service income record + reward band per provider | H | No |
| D6-03 | P1 | NI | No 180-day attribution protection: an assignment has no start date, no expiry and no protected window. | `server/reps.js:278-293` (assignment row carries `recordId, title, at, by, removed`) | Attribution record with `approvedAt`, `expiresAt = approvedAt + 180 days`, and a derived `protected` flag | M | No |
| D6-04 | P1 | NI | There is no attribution record at all: nothing links a representative to a *buyer* or a *supplier* introduction, only to a record id typed by the owner. The registry cannot tell an introduction from an assignment. | `server/reps.js:237-293` | Introduction record: party type, party id, approver, approval date, evidence | M | No |
| D6-05 | P1 | NI | "Net IRX commission actually collected" cannot be represented: there is no payment-received record, no settlement, no refund or chargeback, no pass-through separation. Rewards therefore cannot be gated on collection. | `server/costs.js` (commission is a cost line, nothing more), `server/db.js:13` (`deals.commission` integer) | Collection record (amount, currency, date, method, evidence) and net computation | H | No |
| D6-06 | P1 | NI | No reward states: estimated, confirmed and payable are not distinguished anywhere in the money code. | NONE | Reward record with those three states and the transition rules | M | No |
| D6-07 | P1 | NI | No owner payment approval and no settlement record for a reward; `reps.commission` sets a term, not a payment. | `server/reps.js:332-363` | Approval step (owner only, second factor) + settlement record, no direct party payment path | M | No |
| D6-08 | P1 | CD | The commission term is overwritten in place: `record.commission = {...}` keeps history as free text but the term itself has no effective date, so a past period recomputed with today's term would silently use the new rate. | `server/reps.js:353-361` | Effective-dated terms; a period is computed with the term in force at the time | M | No |
| D6-09 | P2 | NI | No agreed-allocation record between two representatives on the same introduction, and no cap arbitration. | NONE | Allocation record with both ids, shares and the owner's approval | M | No |
| D6-10 | P2 | NI | No dispute flow: an attribution cannot be contested, held or resolved with a recorded reason. | NONE | Dispute state on the attribution record with a resolution and an audit row | M | No |
| D6-11 | P3 | PASS | The registry itself is coherent: a single status road, a suspension that needs a reason, one customer per representative, a commission only the owner may set, and a representative that reads its own record and no other. | `server/reps.js:26-34,123-147,204-235`, `tools/selftest.js:2763-2900` | None | L | No |
| D6-13 | P2 | NI | No owner-configurable minimum IRX margin: the final offer only refuses a price below cost + commission, so any margin above zero passes. | `server/costing.js:487-500` (`marginOf` refuses only `price < build`) | A minimum-margin setting the offer is checked against, with the value in the audit row | S | Yes (value) |
| D6-14 | P3 | BLOCKED | The rule "no direct party-to-representative payments" is satisfied only because no payment path exists anywhere in the platform; there is nothing to enforce or test. | NONE | Keep the invariant by design; encode it as a test once a payment model exists | L | No |

---

## 8. DOMAIN 7 — Document Center and commercial records

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D7-01 | P1 | NI | There is no document capability: no multipart parsing, no file write, no storage bucket, no size or type validation, no scanning. `documents` and `document_versions` exist only as tables in proposed migration 001 and are read by no code. | Repository search for `multipart`/`createWriteStream` finds only build tooling; `docs/migrations/001-row-storage.sql:174-205` | Private upload with type/size limits, hashed name, storage outside the repository, a scanning hook | H | Yes (storage) |
| D7-02 | P2 | NI | No document access control and no authorized download route: nothing to scope, because nothing exists. | NONE | Per-document permission derived from the case/deal scope | M | No |
| D7-03 | P1 | CD | A cost line becomes **verified** against an arbitrary `documentId` string. There is no document registry to resolve it, so the two-person verification control can be satisfied with a fabricated reference. | `server/costs.js:406-452` (checks only that a string is present) | Verification requires a document id that resolves, belongs to the same case, and was uploaded by another account | M | No |
| D7-04 | P2 | NI | No versions, expiry or revalidation: a certificate has no validity period, so an expired licence looks current. | NONE | Version chain with `validUntil` and an expiry warning | M | No |
| D7-05 | P1 | NI | No contract lifecycle: no draft, no final version, no acceptance record, no archive. | `docs/migrations/001-row-storage.sql:207-220` (table only) | Contract room per deal with versions and both parties' acceptance | H | Yes (legal) |
| D7-06 | P2 | NI | Nothing records what was disclosed to whom: no per-deal alias, no disclosure log. The identity-protection requirement is enforced only by the public projection in `showcase.js`. | `server/showcase.js:22,35-43` (allow-list and redaction only) | Disclosure entry per case (what, to whom, when, approved by whom) | M | No |

**Domain 7 summary.** The Document Center is a design and two unused tables. Any statement that IRX
"manages documents" is unsupported.

---

## 9. DOMAIN 8 — Financial, costing and transaction management

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D8-01 | P1 | NI | No money-received model at all: no payment, no outstanding balance, no refund, no chargeback, no partial settlement. Every downstream compensation, report and reward rule depends on this and cannot be built before it. | NONE (`collected`/`settle` appear only as task settlement in `server/actions.js:262-308`) | Payment record against a deal, with currency, method, evidence and the resulting balance | H | No |
| D8-02 | P2 | TESTGAP | The commission-once arithmetic in `finalOffer` (subtract commission from verified, convert both separately, add once) has **no named assertion**. The existing test uses a file with no commission, so the path is exercised by nothing. | `server/costing.js:539-562`; `tools/selftest.js:2533-2571` uses no commission line | Add assertions: commission present, two currencies, cap cases | M | No |
| D8-03 | P3 | KL | `totals().verified` deliberately includes commission, while the final offer treats it separately. Correct and documented, but a reader of the totals page can mistake commission for a cost. | `server/costing.js:431-443,544-546` | Label the totals row as "verified, including commission" | L | No |
| D8-04 | P2 | CD | The commission line is written already `verified`, with `verifiedBy` equal to the author, so the rule "the writer of a line never verifies it" does not apply to the one line that is IRX's own revenue. | `server/costs.js:490-538` | Keep the owner-only privilege but record a separate approval step, or state the exception in the rule | S | No |
| D8-05 | P3 | CD | A percentage commission converts using only rates supplied in the request body; it does not fall back to the stored rate table the way other paths do, so a commission in a non-base currency fails unexpectedly. | `server/costs.js:539-540` vs `server/costs.js:67-70` | Use the same rate source as every other line | L | No |
| D8-06 | P3 | PASS | Margin is read from the saved final-offer snapshot, re-balanced against the snapshot's own cost, commission and price, and reported as *unknown* for a legacy offer instead of being recomputed at today's rates. This is the correct design and it is implemented. | `server/costs.js:253-297`, `server/costing.js:584-591` | None | L | No |
| D8-07 | P2 | NI | No owner cash view: `/api/report` counts deals and sums `deals.commission`, but there is no received/outstanding view because none can be derived. | `server/report.js:59-80` | Follows D8-01 | M | No |
| D8-08 | P2 | NI | No accounting close and no FX gain/loss: a deal can be quoted in one currency and costed in four, with no period result. | NONE | Follows D8-01 | H | No |
| D8-09 | P3 | PASS | The pricing engine is integer minor units, a rate scaled by 10^10, one rounding at the end, an unknown that is never zero, expiry-aware rates, covered-cost detection by incoterm, exact allocation with a remainder, and scenario computation that writes nothing. | `server/costing.js:22-73,142-155,288-324,370-471,632-659` | None | L | No |

---

## 10. DOMAIN 9 — Dashboards, frontend and mobile

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D9-01 | P1 | NI | Only owner surfaces exist. There is no buyer, supplier, representative, service-provider, operations, finance or compliance dashboard — five owner pages and one command center. | `server/index.js:49-50` (owner pages), no role-based page outside them | One page per role reading only its scoped document | H | No |
| D9-02 | P2 | CD | Three owner dashboards coexist: `irx.js` (2 371 lines), `irx-command.html` (4 700) and `irx-board.html` (761). The older one is still served and still linked. | `server/index.js:49-50`, `irx.js`, `irx-command.html`, `irx-board.html` | One dashboard; withdraw the other two to a single redirect | M | No |
| D9-03 | P1 | CD | `irx-board.html` is drawn on a fixed 1400 × 860 canvas (`irx.css:52-59 .shell{width:1400px}`) with no breakpoint that reduces it, so on a phone the page is wider than the viewport and scrolls horizontally — the exact behaviour the mobile requirement forbids. | `irx.css:52-59,934-936`; `.shell` has no `max-width`/`100%` rule | Rebuild that page on the responsive shell of `irx-command.html`, or retire it (D9-02) | M | No |
| D9-04 | P2 | CD | The command center measured ≈2.3 screens at 430 × 932 in the earlier round; the requirement is at most two, with at most two cards per row. Not met and not remeasured since. | `docs/IRX-50-ITEM-RECONCILIATION.md` row 42 (2 122 pt ≈ 2.3 screens) | Compress the KPI/quick block on the phone breakpoint, then measure again | M | No |
| D9-05 | P2 | NV | No accessibility audit: no evidence of focus order, contrast, `aria-live` on the toast, labels on icon-only buttons, or a keyboard path through the command center. | `irx-command.html` (icon buttons without `aria-label` in places) | One audit pass with fixes | M | No |
| D9-06 | P2 | PARTIAL | Each page has its own `ask()` helper with its own error text; loading states are absent or a bare "…"; a failed fetch is often reported as "the server was not reached". | `irx-accounts.html:117-124`, `irx-cost.html`, `irx-reps.html` | One shared request helper with states, then reuse | M | No |
| D9-07 | P2 | PARTIAL | The language switch exists and is shared, but only part of the words are swapped; the command center starts `lang="en" dir="ltr"` and several pages mix both languages in one view. | `shared/lang.js`, `irx-command.html:2`, `docs/IRX-EVIDENCE-MATRIX.md` PLT-06 PARTIAL | One dictionary per page, then a check that no raw key renders | M | No |
| D9-08 | P1 | NV | No mobile measurement exists for this tree. The 430 × 932 numbers in older reports were taken before the newest UI changes and cannot be reused. | `docs/IRX-50-ITEM-RECONCILIATION.md` row 42 (HIST) | Measure every owner page at 430 × 932 and 1280, record overflow and height | S | No |

---

## 11. DOMAIN 10 — Communication, meetings and support

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D10-01 | P1 | NI | E-mail is absent although it is a mandatory channel in the requirement set: `SMTP_URL` is inventoried and no module reads it, so no message, invitation or notice can leave by e-mail. | `docs/ENV-INVENTORY.md:22`, no SMTP client anywhere in `server/` | One e-mail sender through the outbox, so delivery keeps the same one-row-per-message guarantee | M | Yes (service) |
| D10-02 | P2 | NI | No threads, attachments, reply-from-any-screeen or open-question tracking; the inbox is a flat list of messages with a delete and a restore. | `server/index.js:1557-1634`, `irx-command.html` (messages view) | Thread model on the existing `messages` table with a case link | M | No |
| D10-03 | P2 | BLOCKED | The Telegram path is written and its send is queued through the outbox, but no token is configured, so no message has ever been delivered and the relay reports "waiting". | `server/telegram.js`, `server/index.js:196-221` | Configure the bot and send one internal test message to the owner | S | Yes (token) |
| D10-04 | P2 | NI | No meeting room, no scheduler and no live interpretation; only text translation exists. | NONE (`server/translate.js` is text only) | Requires an outside service; post-launch | H | Yes (service) |
| D10-05 | P2 | NI | No support centre: no ticket, priority, owner, deadline or escalation; the public RFQ form only creates a task and an alert. | NONE | Ticket record over the existing task and audit tables | M | No |
| D10-06 | P3 | NI | WhatsApp and Instagram are shown as integrations with environment variables and have no module behind them; the status panel can therefore show a channel as configured when nothing can send on it. | `server/index.js:393-438` | Implement or remove; do not list a channel that cannot send | M | No |

---

## 12. DOMAIN 11 — Infrastructure, performance and operational reliability

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D11-01 | P1 | NI | No CI on push. The ten test scripts run only inside the Docker build, which runs only when someone publishes; a broken rule can sit on `main` indefinitely. The only GitHub workflow builds the static site. | `Dockerfile:13-66`, `.github/workflows/pages.yml` | A workflow that runs `selftest`, `store-test`, `outbox-test`, `http-test`, `offline-test`, `migration-check`, `env-check` on every push | S | No |
| D11-02 | P2 | NI | No structured logging, no request id, no metrics, no alerting. Failures are `console.error` lines inside one container's log, lost on redeploy. | `server/index.js` (all error paths) | JSON logs with a request id, and an error channel that reaches the owner | M | No |
| D11-03 | P2 | PARTIAL | Preview and production separation is real in code (`IRX_ENV`, blocked/contradicted rules, dev string only in a preview) but the production side has no separate configuration record and no staging process. | `server/store.js:85-152` | Document the three environments and the exact variable set of each | S | Yes (config) |
| D11-05 | P2 | NV | No load or scale evidence: the whole document is rewritten per change and every list is capped, but no measurement shows where it breaks. | `server/store.js:233-269` | A bounded load test against a copy, with the point of failure recorded | M | No |
| D11-06 | P3 | IMP | `/api/health` reports storage mode, counters and schema flags but does not check its dependencies, so a "healthy" process can exist with a dead database. | `server/index.js:632-677` | Add a dependency block (database reachable, migrations recorded) that can be 503 | L | No |
| D11-07 | P1 | CD | The second repository `../irx` is a divergent copy: `server/index.js` 611 lines against 2 385, `irx-command.html` 2 432 against 4 700, its own reduced `docs/`, and **no test tools at all**. Two truths, one of them stale, both published. | `../irx` tree, `git_status ../irx` clean at `e57fe8a` | Decide: archive `../irx`, or make it generated from `.` | M | Yes (decision) |
| D11-08 | P2 | PARTIAL | Three publish surfaces coexist — the server, a Netlify configuration and a GitHub Pages workflow with an allowlist — so the same pages can be reached at three addresses with three different protection levels. | `netlify.toml`, `.github/workflows/pages.yml`, `tools/publish-site.js` | One canonical surface; the others redirect or are removed | M | No |

---

## 13. DOMAIN 12 — Legal, compliance, privacy and international readiness

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D12-01 | P1 | NI | No terms of service, no privacy policy, no data-processing statement and no acceptance record. Nobody can be onboarded lawfully. | NONE | Drafted text (owner/legal) + a versioned acceptance record | M | Yes (legal) |
| D12-02 | P1 | NI | No sanctions or restricted-party screening. Only a keyword screen for weapons and narcotics exists, and the product says so itself ("not a legal screening"). | `server/risk.js:24-36`, `irx-command.html:662` | Licensed screening source on every company before an introduction | H | Yes (source) |
| D12-03 | P1 | NI | No export-control classification, no dual-use check, no destination control. | NONE | Classification field per product plus a rule per destination | H | Yes (legal) |
| D12-04 | P1 | NI | No KYC/AML at all: an introducer/broker of cross-border goods has no identity verification of either party. | NONE | Identity evidence per company with a verification state | H | Yes (legal) |
| D12-05 | P2 | NI | No retention schedule and no deletion or export tooling for a person's data. | NONE | Retention table plus erasure/export routes | M | Yes (policy) |
| D12-06 | P1 | BLOCKED | The cross-border money question (Iran-origin trade, USD/EUR settlement, which counterparties may be served) has had no qualified legal review. Nothing in the code can settle it. | NONE | A written legal opinion before the first real transaction | H | Yes (legal) |
| D12-07 | P2 | NI | No complaint or dispute mechanism for a user, and no record of one. | NONE | A complaint route with an owner, a deadline and an audit trail | M | No |

---

## 14. DOMAIN 13 — Delivery, process and evidence

| ID | Sev | Status | Finding and impact | Evidence | Required correction | Cx | Owner |
|---|---|---|---|---|---|---|---|
| D13-01 | P0 | CD | Core modules exist **only in the working tree**: 70 untracked files include `server/scope.js`, `server/rbac.js`, `server/costing.js`, `server/costs.js`, `server/services.js`, `server/reps.js`, `server/accounts.js`, `server/mfa.js`, `server/outbox.js`, `server/opsreport.js`, four owner pages and eleven tools. `origin/main` does not contain them. One `git checkout .` or one lost device destroys the security, pricing and representative work, and there is no rollback point for anything. | `git_status`: 34 modified, 70 untracked | Commit the tree on a branch before any further change | S | Yes (commit) |
| D13-02 | P1 | NV | No test, build or runtime evidence exists for this tree. The last recorded build predates the newest changes to `scope.js`, `costing.js`, `costs.js`, `index.js`, `db.js`, `store.js` and three test files. | `docs/IRX-FINAL-DELIVERY-ACCEPTANCE-REPORT.md` (states the revision was not tested), no run in this round | One full run of the ten build scripts, with the output kept | S | No |
| D13-04 | P1 | CD | **98 markdown documents before this audit** (`docs/` 85 + `../irx/docs/` 10 + 3 at the root) with contradictory conclusions — migrations "applied" and "not run", preview "verified" and "blocked", the same capability PASS and NOT IMPLEMENTED in different files. No document was authoritative. | `docs/` inventory; 40 contradictions reconciled in `docs/IRX-MASTER-REQUIREMENTS-RECONCILIATION.md` | This register is now the single authority; every older report is history | M | No |
| D13-05 | P1 | TESTGAP | Five behaviours added in the last round have **no assertion**: the query-order mapping in `readResultSets`, the denial of `/api/quote-compare` to a scoped role, the saved margin snapshot validation, the retained commission history after a replacement, and the commission-once arithmetic. | `server/db.js:944-951`, `server/index.js:1014-1018`, `server/costs.js:253-297,542-562`, `server/costing.js:539-562` | Write the five assertions in the pure-rule suites (no server, no database) | M | No |

---

## 15. What this register does not claim

- No row was verified by running anything. Every **PASS** is a code reading; the build assertions
  named for them were written earlier and have not been run against this tree.
- No database was read. Statements about applied migrations, columns and indexes come from the
  earlier read-only check and from the code, and are marked as such where they matter.
- No legal conclusion is drawn. Domain 12 rows are requirements that need a qualified review; the
  existence of a disclaimer in the software is not compliance.
