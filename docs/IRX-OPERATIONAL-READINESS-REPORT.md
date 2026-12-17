# IRX — OPERATIONAL READINESS REPORT

Companion to `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the authority). Rows referenced as
`D1-01`, `D3-17` and so on are that register's rows.

**Verdict: NOT READY.** IRX cannot safely carry one real international transaction today. It has a
strong commercial arithmetic core and a real security foundation; it has no buyer, no supplier account,
no document capability, no money-received model, and no compensation engine. The distance is measurable
and is set out below.

Nothing in this report was observed at runtime. Every verdict is a code reading of the current working
tree. The word **VERIFIED** is used nowhere in this file.

---

## 1. The operational acceptance standard

A workflow is **OPERATIONAL** only when all six hold:

1. A real person in the intended role can complete it without an engineer.
2. Every step is server-enforced, not page-enforced.
3. Its records survive a restart.
4. A second account in the wrong role is refused, and that refusal was observed.
5. Its numbers are auditable from a record, not recomputed from today's inputs.
6. It was exercised end to end at least once and the result was written down.

Against that standard, the twenty-four required workflows:

| # | Workflow | Verdict | The exact missing steps and the evidence needed |
|---|---|---|---|
| 1 | Register and authenticate a buyer | **NOT READY** | There is no buyer entity. A buyer has no account, no profile and no session. Only the public RFQ form exists (`server/actions.js:947-977`). Needed: buyer account type, buyer profile record, buyer-scoped case read. Evidence: a buyer signs in and reads only its own cases; a second buyer is refused. Rows D1-02, D4-01. |
| 2 | Register and authenticate a supplier | **NOT READY** | A supplier can post an intake file (`server/showcase.js:64-91`) but cannot have an account, cannot see its own status, and cannot answer "needs more information". Needed: supplier account linked to the intake id, own status page. Evidence: a supplier signs in and reads its own file only. Rows D4-02, D2-06. |
| 3 | Register a service provider | **NOT READY** | No provider entity exists at all; `services.js` is a request pipeline that names providers as free text (`server/services.js:212-213`, `providers` is a string array). Needed: provider record with country, capability, licence, validity, and a link from an awarded request. Row D4-05. |
| 4 | Register an independent representative | **PARTIAL — the only workflow near ready** | A representative record can be created, walked `registered → under_review → approved → active`, suspended with a reason, and given a customer (`server/reps.js:149-293`). Missing: an agreement and its acceptance, identity verification evidence, a country activation gate, an authority level, and a representative-facing self-registration with e-mail verification. Needed evidence: a representative account created end to end and refused the network when suspended. Rows D1-07, D1-04, D6-04. |
| 5 | Submit and validate a trade request | **PARTIAL** | A public request is accepted, screened for dangerous goods, de-duplicated and turned into a 17-step case (`server/actions.js:947-1000`, `server/request.js:46-105`). Missing: a `path` (domestic / export / import / service), structured specification fields, and a buyer's own view of the case. Needed evidence: one real request from the public form to `validated`, seen by the buyer. Rows D1-03, D4-01. |
| 6 | Submit and validate a product | **PARTIAL** | An intake record takes product, country, category and description with an allow-list projection (`server/showcase.js`). Missing: grade, standard, packing, MOQ, certificates, availability, and a product identity separate from the supplier. Rows D4-03, D4-04. |
| 7 | Verify a supplier and each product separately | **NOT READY** | One status covers both. A supplier cannot be qualified once with five products; five products cannot be verified individually. Row D4-03. |
| 8 | Match buyer requirements with qualified supply | **NOT READY** | No matching engine; `matching` is a stage label (`server/actions.js:63`). Row D4-06. |
| 9 | Protect confidential identities | **PARTIAL** | Strong where surfaces exist: an allow-list public projection (`showcase.js:22`), redaction of contact routes (`showcase.js:35-43`), service outreach composed without buyer, cost or margin (`services.js:233-254`), quote comparison failing closed to a scoped role (`index.js:1013-1018`). Missing: a per-deal alias, a disclosure record, and any protection for documents (none exist). Rows D7-06, D2-07. |
| 10 | Manage controlled disclosure | **NOT READY** | No disclosure ladder, no staged reveal, no approval of a reveal, no log of what was shown to whom. Row D1-01, D7-06. |
| 11 | Coordinate communication through IRX | **PARTIAL** | One inbox, one outbox with retry and dead-letter, idempotent by key (`server/outbox.js:60-148`). Missing: e-mail (mandatory), threads, attachments, and any delivery that has actually happened. Rows D10-01, D10-02, D10-03. |
| 12 | Create and manage a trade deal | **PARTIAL** | A 20-stage deal road with `advance`/`hold`/`lose`/`reopen`/`seal` and a sealed history exists (`shared/p1.js`), and `deal-create`/`deal-advance`/`deal-lost` are scoped actions (`scope.js:64-66`). Missing: a deal linked to a case through a verifiable buyer, and persistence of the road beyond the read window. Rows D3-02, D4-11. |
| 13 | Manage quotations and costs | **READY IN CODE, UNPROVEN** | The strongest area. Three price states, integer minor units, rate expiry, incoterm-covered costs, duplicate-line fingerprinting, two-person verification, versioned final offers, margin from the saved snapshot (`server/costing.js`, `server/costs.js`). Missing evidence: one real cost file with a real document per line, and the five missing assertions (D8-02, D13-05). |
| 14 | Calculate IRX commissions correctly | **PARTIAL** | A commission line exists, is owner-only, is versioned, and is added once in the final offer (`costing.js:539-562`). **Not correct yet:** two commission models coexist (`deals.commission` and the cost line, D3-06), the line is self-verified (D8-04), and the once-only arithmetic has no assertion (D8-02). |
| 15 | Calculate representative rewards correctly | **NOT READY** | **No reward engine exists.** None of the ten approved commercial rules has an implementation (reconciliation §1.1). Rows D6-01…D6-09. |
| 16 | Record actual financial collection | **NOT READY** | There is no payment, receipt, outstanding balance, refund or chargeback anywhere. No amount has ever been "collected" in the system, so nothing can be gated on collection. Row D8-01. |
| 17 | Require appropriate Owner approvals | **PARTIAL** | Real approvals exist with a second factor: final offer, commission, service approval, award, restore, seed reset, account change, migration. Missing: any approval of a *payment* or a *reward* (nothing to approve), and no central approval register (D8-01, D6-07). |
| 18 | Manage contracts and private documents | **NOT READY** | No upload, no storage, no access control, no versions, no acceptance, no contract room. Two unused tables in a held migration. Rows D7-01…D7-05. |
| 19 | Maintain complete audit history | **PARTIAL** | Every document and meta write is audited in the same transaction (`server/db.js:1287-1307`), with actor, role, action, before/after and a hashed address. Missing: denial auditing (D2-11), export auditing (D3-12), AI decisions (D5-02), and rows pruned by the read window (D3-02). |
| 20 | Provide working role-specific dashboards | **NOT READY** | Six owner pages and one command center. No buyer, supplier, representative, provider, operations, finance or compliance view. Rows D9-01, D9-02. |
| 21 | Work properly on mobile | **NOT READY** | Not measured for this tree. One served page (`irx-board.html`) is a fixed 1400 px canvas with no reducing breakpoint, so it scrolls horizontally — the forbidden behaviour. Row D9-03, D9-04, D9-08. |
| 22 | Operate without unauthorized cross-account access | **PARTIAL** | The three-layer guard is real and the scope is fail-closed (security audit §3–§4). Never tested with a second account, and seven lists cannot be scoped at all. Rows D2-05, D2-06, D2-08. |
| 23 | Recover from expected application errors | **PARTIAL** | A failed write is refused, a conflict is a 409 with a re-read message, a storage failure is a 503, and the outbox retries with a dead-letter (`server/index.js:1920-1943`, `outbox.js:131-148`). **But** a database outage silently falls back to memory in production and accepts writes that vanish (D3-17, P0), and no backup can be taken yet (D3-15). |
| 24 | Preserve data integrity across the complete workflow | **NOT READY** | The full-document rewrite with a truncated read window (D3-02), three process-local caches (D3-03), the `ownerId` column not guaranteed (D2-05), and no recoverable backup (D3-15, D3-16) together mean a long chain of records cannot be depended on. |

### 1.1 Tally

| Verdict | Count |
|---|---|
| OPERATIONAL | **0** |
| Ready in code, unproven | **1** (#13) |
| PARTIAL | **11** (#4, 5, 6, 9, 11, 12, 14, 17, 19, 22, 23) |
| NOT READY | **12** (#1, 2, 3, 7, 8, 10, 15, 16, 18, 20, 21, 24) |
| **Total** | **24** |

The one workflow closest to acceptance is **quotations and costs** — it needs evidence, not code.

---

## 2. Where the platform actually stands, in business terms

### 2.1 What works today, honestly

An owner, signed in on a phone or a desk, can:

- read a management report counted from real records;
- take a public request, open a case, and walk it through seventeen steps;
- record supplier offers, compare them on twelve dimensions, and run a reverse auction;
- open a deal cost file, add lines in eight arithmetic bases and 78 currencies, convert with
  recorded rates, and refuse a total that has an unknown part;
- verify a line against a document reference, set a commission, produce a versioned final offer, and
  read the margin;
- keep representatives, assign them customers, and set their contractual term;
- ask service providers for a quote and approve the send;
- read an audit trail of everything above.

That is a **credible internal costing and case system for one operator**. It is not a brokerage.

### 2.2 What is missing for the business to exist

Five capabilities, in the order the business needs them:

1. **A party on the other side.** No buyer account, no supplier account. Without them IRX cannot be
   introduced to anyone: every record is entered by the owner on their behalf.
2. **A way to prove what was said.** No documents. IRX cannot hold an invoice, a certificate, a bill
   of lading or a signed contract — the artefacts that make a trade real and settle a dispute.
3. **Money in.** No collection model. Commission cannot be *collected*, only *estimated*, so the
   approved rule "reward after collection" can never fire.
4. **The compensation network.** No reward engine. The representative network exists as a registry,
   not as an incentive system.
5. **Protected disclosure.** No alias, no disclosure log, no staged reveal. IRX's core commercial
   asset — knowing both sides and being trusted with that knowledge — has no mechanism behind it.

### 2.3 The five things that could hurt tomorrow

| Risk | Row | Consequence |
|---|---|---|
| The whole working tree is uncommitted | D13-01 (P0) | One device failure or one `git checkout .` erases the security, pricing and representative layers. |
| A database outage accepts writes that vanish | D3-17 (P0) | A broker keys a real offer into a page that reports success. It is gone on restart. |
| Read-window pruning deletes rows | D3-02 | The 81st message, the 501st contact, the 501st request is silently dropped on the next write. |
| No recoverable backup exists | D3-15, D3-16 | There is no copy to go back to. |
| Server start changes the schema | D3-01 | A boot on an unexpected database mutates it, contrary to the stated policy. |

Every one of those five is fixable without an owner decision except the backup key.

---

## 3. Test and evidence status of the current tree

| Suite | Lines | What it covers | Can run without side effects? | Run in this round? |
|---|---|---|---|---|
| `tools/selftest.js` | 3 106 | Pure rules: P1 shared, case, quote, auction, market, showcase, costing, costs, reps, services, opsreport, permission table, code-shape checks | **Yes** — no server, no database | No |
| `tools/store-test.js` | 277 | Store write rules in memory: a refused change leaves no trace, a repeat writes nothing | **Yes** | No |
| `tools/outbox-test.js` | 144 | Outbox delivery with a stand-in channel; restart keeps the row | **Yes** — no network | No |
| `tools/migration-check.js` | 165 | Planned tables/columns vs code expectations; additive-only | **Yes** — text only | No |
| `tools/env-check.js` | 121 | Every `process.env.X` in `server/` inventoried; no value in a file | **Yes** | No |
| `tools/publish-site.js --check` | 93 | The publish allowlist contains no doc, tool or server file | **Yes** — builds and removes `_site` | No |
| `tools/site-test.js` | 143 | Generated pages, sitemap, robots, no price on a product page | **Yes** | No |
| `tools/matrix-count.js` | 126 | Matrix rows vs review corrections and totals | **Yes** | No |
| `tools/secret-scan.js` | 88 | No key pattern in a tracked file | **Yes** | No |
| `tools/pages.js` | 208 | Generates the static pages (a build step, not a test) | Writes into the repo | No |
| `tools/http-test.js` | 3 178 | Starts a real server on 8099 **and 8100**, in memory mode, with `IRX_ENV=production` and no database | **Starts a process.** Safe with no `DATABASE_URL` — it must not be run while a database string is in the environment | No |
| `tools/offline-test.js` | 167 | Starts a server against an unreachable database and asserts the fallback | **Starts a process.** It exercises D3-17's code path | No |

**Conclusion: ten of the twelve are safe to run under the current restrictions, and none was run.**
The two that start a process (`http-test`, `offline-test`) are safe only if `DATABASE_URL` and
`DATABASE_URL_DEV` are unset in the environment they inherit — `http-test.js:39-41,259-263` explicitly
blanks them, but `Object.assign({}, process.env, …)` means the child inherits anything not blanked.
That is a real caveat: **run them with an empty environment, not merely a blanked one.**

### 3.1 Coverage against the register's own claims

| Behaviour | Assertion exists? |
|---|---|
| Case engine, 17 steps, side states | Yes (`selftest`) |
| Quote readiness, 12 dimensions, no automatic choice | Yes |
| Auction: invitation, acceptance, sealed bid, human award | Yes |
| Costing: bases, conversion, expiry, covered costs, unknown ≠ zero, allocation, scenario | Yes |
| Cost file: order of acts, two-person verification, commission owner-only, versioned offers, margin right | Yes |
| Margin from snapshot, legacy offer unknown | **No** — D8-06 is correct in code, unasserted |
| Commission added once in the final offer | **No** — D8-02 |
| Commission history retained after replacement | **No** — D13-05 |
| Query-order result mapping (`readResultSets`) | **No** — D13-05 |
| `/api/quote-compare` refuses a scoped role | **No** — D13-05 |
| Representative status road, one customer, own-record-only | Yes |
| Service request road, opener ≠ approver, award needs a reason | Yes |
| Permission table = route gates | Yes, with two routes outside the table (reconciliation C-40) |
| Owner id written only where the column exists | Yes, as a **code-shape** check, not a database test |
| Outbox: one row per message, restart keeps it, relay hands over once | Yes, with a stand-in channel |

**Five behaviours that the last round built have no assertion.** They are the five most likely to have
a mistake in them, because they were the last thing changed.

---

## 4. Environment and infrastructure readiness

| Item | State | Blocks operation? |
|---|---|---|
| Preview database, fingerprint `8f145d2f58` | Confirmed by the owner; read-only verification done: `env=preview`, `sandboxed=true`, `blocked=false`, Postgres active, exact match | No |
| Production database | Not configured on this tree | Yes, for go-live |
| Separate development database | Not configured ⇒ `backup.separate()` refuses a restore | Yes, for recovery proof |
| `BACKUP_SIGNING_KEY` | Not set ⇒ **no backup can be produced** | Yes |
| `OWNER_PASSWORD` / `OWNER_PASSWORD_HASH` | Required for any real use; unset ⇒ open app | Yes |
| `OWNER_MFA_SECRET` | Recommended; the runbook exists (`docs/OWNER-MFA-RUNBOOK.md`) | No, but should be on |
| `TELEGRAM_BOT_TOKEN` | Not set ⇒ no message has ever been delivered | Yes, for communication |
| SMTP | No sender module exists | Yes, for e-mail |
| AI key | Not set; provider adapters never called | No for launch; yes for AI claims |
| CI on push | Absent; tests run only inside a Docker build | Yes, as a quality control |
| Monitoring / alerting | Absent | Yes, for a live service |
| Second real account | Does not exist | Yes, for the isolation proof |
| Canonical publish surface | Three exist (server, Netlify, Pages) | No, but should be one |

---

## 5. What "ready for a controlled pilot" would require

Not a feature list — a gate. All of it, or the pilot is not safe:

1. The tree committed (D13-01).
2. Production refuses to boot into memory (D3-17).
3. One signed backup exists and was restored into a separate database (D3-15, D3-08).
4. `reads()` fails closed; a blocked environment serves no records (D2-01, D2-02).
5. A second real account exists and the isolation refusals were observed (D2-08).
6. The ten safe suites run green and the output is kept (D13-02).
7. `ownerId` persists across a restart (D2-05) — by migration or by payload.
8. A buyer and a supplier each hold an account and each reads only its own record (D1-02, D4-02).
9. One document can be uploaded, scoped and downloaded by the right account only (D7-01, D7-02).
10. One commission can be recorded as *collected*, and one reward computed from it, capped and
    approved (D8-01, D6-01).

Items 1–7 are engineering work plus two decisions (the DDL and the backup key). Items 8–10 are the
first real product work. Nothing after item 10 is required to start a pilot.

---

## 6. Explicitly not claimed

- No workflow was executed. The verdicts above are readings of code paths.
- No page was measured on a phone for this tree.
- No database was read or written in this round.
- The earlier read-only preview check is reused only where it is named, and it proves configuration,
  not behaviour.
- Legal and compliance readiness is **not assessed as compliant** anywhere. Domain 12 of the register
  lists requirements that need a qualified review; software cannot discharge them.
