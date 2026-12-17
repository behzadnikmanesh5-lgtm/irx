# IRX — MASTER REQUIREMENTS RECONCILIATION

Companion to `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` (the authority). This file does three
things and nothing else:

1. States how the requirement set was derived, so the counts are reproducible.
2. Reconciles **every contradictory claim** found across 101 documents against the register.
3. Names which older reports are superseded and on which point.

No new finding is introduced here. No row is re-judged; each reconciled claim points at a register row.

---

## 1. How the 71 requirements were derived

Three sources, de-duplicated:

| Source | Rows | What it is |
|---|---|---|
| `docs/IRX-MASTER-FEATURE-REGISTRY.md` | 61 | The most recent capability register: one id per capability, 5 merged duplicate groups already applied |
| The ten owner-approved commercial rules (buyer 15%, supplier 15%, combined 25%, service 10–15%, collection gating, Owner approval, no automatic split, 180-day protection, no retroactive rate change, estimated≠payable) | 10 | Approved in this conversation; recorded in `/scratchpad/IRX-ACQUISITION-HANDOVER.md`. Only one of the 61 registry rows (NET-02) overlaps, and it covers a different thing (a contractual term, not a reward) |
| **Total assessed** | **71** | |

The **110-row** `docs/MASTER-IMPLEMENTATION-MATRIX.md` was **not** used as the requirement set. Its own
companion review (`docs/MATRIX-STATUS-REVIEW.md:55-58`) states that **83 of its 110 rows are unreviewed**,
and `tools/matrix-count.js` exists only to keep the matrix and that review numerically consistent. Treating
110 mostly-unreviewed rows as the requirement set would inflate every count in this audit. The 110 rows are
therefore treated as **history**; where a row also appears as a capability, its state comes from the
register.

### 1.1 The ten approved commercial rules, row by row

| Rule | Register row | State |
|---|---|---|
| Buyer introduction reward = 15% of net IRX commission actually collected | D6-01 | NI |
| Supplier introduction reward = 15% of net IRX commission actually collected | D6-01 | NI |
| One representative introducing both: combined max 25% | D6-01 | NI |
| Separate representatives: combined max 25% | D6-09 | NI |
| Service-provider introduction: 10–15% of divisible net service income | D6-02 | NI |
| Payable only after collection of qualifying income | D6-05 | NI (no collection model exists at all) |
| Owner final approval; finance reviews | D6-07 | NI |
| No automatic split; allocation approved and recorded | D6-09 | NI |
| 180-day attribution protection from IRX approval; expiry must not erase records | D6-03, D6-04 | NI |
| No retroactive rate change; estimated ≠ confirmed ≠ payable | D6-06, D6-08 | NI |

**None of the ten has an implementation.** The only part of the compensation architecture that exists is
the representative registry's contractual term (`server/reps.js:332-363`), which is a different object:
a term is not a reward, is not tied to a deal, and is not gated on collection.

### 1.2 States of the 61 capability rows

Derived from `docs/IRX-EVIDENCE-MATRIX.md`, then corrected where this audit's code reading contradicts it
(corrections named in §3).

| State | Count |
|---|---|
| Fully implemented and build-asserted (PASS) | 19 |
| Partially implemented (PARTIAL) | 19 |
| Not implemented (NI) | 20 |
| Blocked by an outside dependency (BLOCKED) | 2 |
| Not verifiable in this environment (NV) | 1 |
| **Total** | **61** |

Plus the ten commercial rules: **0 implemented, 10 not implemented.**
Grand total assessed **71**: fully implemented **19** · partial **19** · not implemented **30** ·
blocked **2** · not verifiable in this environment **1** = 71.

The register's own requirement table splits the same 71 rows slightly differently (27 / 5 / 1) because it
files three rows — NET-03, LEG-01, PLT-04 — by their capability rather than by their blocking dependency.
Both tables agree on the only number that matters: **19 of 71 fully implemented, 0 runtime-verified.**

---

## 2. Documents discovered — exact inventory

| Location | Markdown files | Notes |
|---|---|---|
| `docs/` | **91** | Including the 6 files this audit writes |
| `../irx/docs/` | **10** | A reduced, older set |
| Root | 3 | `README.md`, `REPORT.md`, `CREDITS.md` |
| **Total** | **104** | Before this audit: 98 |

Distinct **audit or readiness reports** (a file whose primary purpose is to judge the project, not to
design a feature): **38**. The five groups below name 50 files; twelve of them are domain designs that
also carry state judgements, so the two counts are consistent and the 38 is the tighter one.

| Group | Count | Files |
|---|---|---|
| Security audits | 11 | `AUDIT-SECURITY.md`, `AUDIT-CYBER.md`, `SECURITY-REPORT.md`, `SECURITY-AND-DELIVERY-REPORT.md`, `IDENTITY-AND-ACCESS-REPORT.md`, `RECORD-ACCESS-REPORT.md`, `DOCS-ACCESS-HARDENING.md`, `ENV-FAIL-CLOSED-VALIDATION.md`, `FINAL-ALLOWLIST-AUDIT.md`, `AUCTION-SECURITY.md`, `SECRETS-AND-RESTORE-TEST.md` |
| Readiness / go-live | 5 | `READINESS-REPORT.md`, `GO-LIVE-READINESS.md`, `IRX-FINAL-DELIVERY-ACCEPTANCE-REPORT.md`, `IRX-PUBLIC-LAUNCH-ROADMAP.md`, `IRX-FINAL-TECHNICAL-STATUS-REPORT.md` |
| Gap / status audits | 15 | `MASTER-GAP.md`, `GAP-REPORT.md`, `PROJECT-STATUS-AUDIT.md`, `IRX-ONE-PLAN.md`, `NEXT-PHASE-PLAN.md`, `MASTER-REMAINING-WORK.md`, `MATRIX-STATUS-REVIEW.md`, `COMMAND-CENTER-AUDIT-REPORT.md`, `CONTROLLED-RECOVERY-AUDIT.md`, `POST-VALIDATION-AUDIT.md`, `ENGINEERING-OWNERSHIP-REPORT.md`, `IRX-50-ITEM-RECONCILIATION.md`, `IRX-EVIDENCE-MATRIX.md`, `IRX-MASTER-FEATURE-REGISTRY.md`, `IRX-MASTER-DEVELOPMENT-REGISTER.md` |
| Validation / test-run reports | 10 | `VALIDATION-RUN-REPORT.md`, `VALIDATION-EXECUTION-REPORT.md`, `OPERATIONAL-VERIFICATION-ROUND.md`, `POST-FIX-OPERATIONAL-VERIFICATION.md`, `TEST-REPORT.md`, `ROUND-REPORT.md`, `SCENARIO-C-E-REPORT.md`, `MIGRATION-001-002-003-REPORT.md`, `MARKET-003-VERIFICATION.md`, `BACKUP-TEST-REPORT.md` |
| Environment / infrastructure | 9 | `ENVIRONMENT-SEPARATION.md`, `ENV-ISOLATION-REVIEW.md`, `ENV-INVENTORY.md`, `PUBLISH-SURFACES-AND-REPO-PRIVACY.md`, `TWO-REPO-ARCHITECTURE.md`, `PREVIEW-INCIDENT-REPORT.md`, `ALLOWLIST-PUBLISHING.md`, `DISASTER-RECOVERY-RUNBOOK.md`, `RESTORE-CHECKLIST.md` |
| **Subtotal** | **50** | The five groups above. Several files serve two purposes, so the distinct file count is smaller. |

---

## 3. Contradictions reconciled

Every row below is a claim found in an existing document that this audit contradicts or qualifies. The
"Correct state" column points at the register.

| # | Older claim | Where | Correct state | Why |
|---|---|---|---|---|
| C-01 | "Migrations 001–005 applied" | `docs/IRX-EVIDENCE-MATRIX.md` PLT-03 | **Qualified.** Records exist for the run; `005` is held unless `IRX_MIGRATE_COLUMNS=1`. `owner_id` presence is not established. | `tools/migrate.js:145,182-186`; migration 005's own header says QUEUED, NOT EXECUTED |
| C-02 | "Server start does not run migrations" | `server/index.js:2298-2299`, `docs/PLT-03` | **False as written.** Startup runs `db.ensure()` — 17 `create table`, 13 `alter table add column`. | `server/store.js:150`, `server/db.js:7-37` → **D3-01** |
| C-03 | "Preview publication is prohibited until the fingerprint is confirmed" | `docs/PREVIEW-INCIDENT-REPORT.md`, handover notes | **Superseded.** The owner confirmed `8f145d2f58`; read-only runtime verification was authorised and performed. | This conversation; no further preview work is claimed |
| C-04 | "26 capabilities PASS" | `docs/IRX-EVIDENCE-MATRIX.md` totals | **19**, not 26. | Seven PASS rows rest on assertions written but not run against this tree (ACC-02, ACC-05, ACC-06, TRD-07, CST-02, COM-02, INT-01) → **D13-02** |
| C-05 | "Row isolation proven" | `docs/IRX-EVIDENCE-MATRIX.md` ACC-06 PASS / NOT VERIFIED (the same file says both) | **NOT VERIFIED.** | Only one real account exists → **D2-08** |
| C-06 | "The case engine is one engine" | `docs/IRX-50-ITEM-RECONCILIATION.md` "duplicates to merge" | **Still two.** | `server/actions.js:824-882` `ensureCase` and `server/request.js:46-105` → **D4-11** |
| C-07 | "`/api/quote-compare` is readable by the owner's session" | `docs/DEAL-CHAIN-REPORT.md:133`, `README.md:194` | **Now restricted to `records:all`.** | `server/index.js:1013-1018` → **D2-07** |
| C-08 | "Commission is a line of the totals, apart from provider costs" | `docs/COST-AND-PRICING-REPORT.md` | **True for totals, but `totals().verified` includes commission**, and the final offer subtracts it before adding it once. Two readers of the same value. | `server/costing.js:431-443,544-546` → **D8-03**, **D8-02** |
| C-09 | "Representative reward is recorded" | `docs/IRX-50-ITEM-RECONCILIATION.md` row 5 "reward for an introduced deal is not recorded" — *this document is correct* | **Consistent.** The registry row NET-02 "the reward is recorded, not promised" overstates it: only the contractual term is recorded. | `server/reps.js:332-363` → **D6-01**, **D6-07** |
| C-10 | "Mobile: 2.3 screens, no horizontal overflow" | `docs/IRX-50-ITEM-RECONCILIATION.md` row 42 | **Stale.** Not measured for this tree; and `irx-board.html` is a fixed 1400 px canvas with no reducing breakpoint. | `irx.css:52-59` → **D9-03**, **D9-04**, **D9-08** |
| C-11 | "The Document Center exists in migration 001" | Several reports cite `documents` / `document_versions` | **Tables only; no code reads or writes them; no upload anywhere.** | → **D7-01** |
| C-12 | "Sanctions screening is blocked" | `docs/MATRIX-STATUS-REVIEW.md` M-66 BLOCKED | **Correct, and stronger:** no screening exists at all, only a weapons keyword list that the product itself labels "not a legal screening". | `server/risk.js`, `irx-command.html:662` → **D12-02** |
| C-13 | "RBAC is BLOCKED (Migration 001)" | `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` §1 | **Superseded.** Eight roles and a route→permission table are implemented in `server/rbac.js` and enforced. What is blocked is the *ownership columns*, not RBAC. | `server/rbac.js:66-136` → **D2-05** |
| C-14 | "Only one role is reachable" | `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` §4 | **Superseded.** Accounts, invitations, per-account sessions and the account sign-in exist. | `server/accounts.js`, `server/index.js:758-771` |
| C-15 | "`audit_event` is BLOCKED" | `docs/MATRIX-STATUS-REVIEW.md` M-26/M-27/M-28 | **Superseded.** The table is written in the same transaction as the change. What is missing is denial and read auditing. | `server/db.js:1287-1307` → **D3-12** |
| C-16 | "`outbox` durability proved across a restart" | `docs/IRX-EVIDENCE-MATRIX.md` COM-02/TRD-07 | **Unverified for this tree.** The rules are asserted with a stand-in channel; no real restart test on this revision. | `tools/outbox-test.js` → **D13-02** |
| C-17 | "Preview and production are separated and proven" | `docs/ENVIRONMENT-SEPARATION.md` | **Partly.** The code separation is real; the proof of `backup.apart()` cannot run without a dev database. | `server/backup.js` → **D3-08**, **D2-16** |
| C-18 | "The build is green" | Several validation reports | **Stale.** No build has run on this tree. | → **D13-02**, **D11-01** |
| C-19 | "AI is implemented" | `docs/AI-CORE-ARCHITECTURE.md` | **Gateway yes, intelligence no.** Routing, pricing and health exist; no decision record, no acquisition pipeline, no human review queue. | `server/ai.js` → **D5-01…D5-04** |
| C-20 | "`/api/backup/status` is safe for an anonymous caller" | `server/index.js:2019-2023` comment | **Conditionally.** The limited answer is safe; the **full** answer is returned whenever `reads(req)` is true, and `reads()` can be true for a stranger. | → **D2-01** |
| C-21 | "The owner password is protected by a scrypt hash" | `README.md`, `docs/AUDIT-SECURITY.md` | **True with a caveat:** a fixed, shipped salt. | → **D2-04** |
| C-22 | "`/irx-command.html` is the one dashboard" | `docs/IRX-50-ITEM-RECONCILIATION.md` "old dashboard is not extended" | **Still three dashboards served.** | → **D9-02** |
| C-23 | "Free registration, subscriptions off" | Requirements | **True by absence** — nothing implements a plan. | → **D1-05** |
| C-24 | "No direct party-to-representative payment" | Requirements | **True by absence** — no payment path exists at all. | → **D6-14** |
| C-25 | "`server/db.js` maps query results in order" | Handover note (this conversation) | **True and now named in code:** `readResultSets`, with `rfqs` at index 3 and `messages` at 4, matching `read()`. | `server/db.js:944-951` → unasserted (**D13-05**) |
| C-26 | "The final offer adds commission once" | Handover note | **True in code**, unasserted. | `server/costing.js:539-562` → **D8-02** |
| C-27 | "Margin is read from the saved snapshot" | Handover note | **True and correct.** | `server/costs.js:253-297` → PASS as **D8-06** |
| C-28 | "Commission terms are replaced, earlier lines kept as removed history" | Handover note | **True**; and the term itself has no effective date, so a past period cannot be recomputed faithfully. | `server/costs.js:542-552`, `server/reps.js:353-361` → **D6-08** |
| C-29 | "`server/migrate.js` is the migration runner" | Handover note | **Corrected:** the runner is `tools/migrate.js`; `server/migrate.js` does not exist. | `tools/migrate.js` |
| C-30 | "`docs/IRX-SECURITY-AND-DELIVERY-REPORT.md`" | Handover note (a path error) | **Corrected:** the file is `docs/SECURITY-AND-DELIVERY-REPORT.md`. | File tree |
| C-31 | "Two repositories, one for the site and one for the app" | `docs/TWO-REPO-ARCHITECTURE.md` | **Diverged.** `../irx` is a reduced copy with no tests: `server/index.js` 611 vs 2 385 lines, no `tools/selftest.js`. | → **D11-07** |
| C-32 | "The 110-row matrix is the requirement set" | `docs/MASTER-IMPLEMENTATION-MATRIX.md` | **Deprecated as a requirement set.** 83 of its rows are self-declared unreviewed; it is history. | `docs/MATRIX-STATUS-REVIEW.md:55` |
| C-33 | "20.9% complete" | `docs/MATRIX-STATUS-REVIEW.md:89` | **Not a readiness number.** It is 23 named-test rows ÷ 110, and it moves with the matrix, not with the product. | §1 |
| C-34 | "The commission is verified by its author" *(contradicts the stated rule)* | `server/costs.js:527-533` | **The code contradicts its own rule** for the one revenue line. | → **D8-04** |
| C-35 | "A verified cost is checked against its document" | `server/costs.js:406-452` | **A string is checked for presence, not resolved.** | → **D7-03** |
| C-36 | "`reads()` refuses a caller it cannot name" | `server/index.js:144-150` comment | **False when no password is set.** | → **D2-01**, **D2-02** |
| C-37 | "A database outage falls back to memory safely" | `server/store.js:178-196` | **Unsafe in production:** writes are accepted and lost. | → **D3-17** (P0-adjacent, filed P0) |
| C-38 | "Cost files and representatives are read on demand" | `server/store.js:157-167` comments | **Read once, then cached forever.** | `server/costs.js:158-173` → **D3-03** |
| C-39 | "The audit trail can be rebuilt from an old total" | `server/costs.js:454-456` comment | **Only within the read window** — rows past the cap are pruned. | `server/db.js:291-294` → **D3-02** |
| C-40 | "Every right in the table is the gate of a real route" | `tools/selftest.js:2083-2087` | **Assertion exists and is good** — but `/api/reps-summary` and `/api/backup/selftest/last` are not in `rbac.ROUTES`, so the guarantee does not cover them. | `server/rbac.js:179-216` vs `server/index.js:1398,2074` |

---

## 4. Duplicates and merged implementations

| Duplicate | Where | Register row |
|---|---|---|
| Two case engines | `server/request.js` vs `ensureCase` in `server/actions.js` | D4-11 |
| Three owner dashboards | `irx.js`, `irx-command.html`, `irx-board.html` | D9-02 |
| Two commission models | `deals.commission` integer vs the `commission` cost line | D3-06 |
| Two environment words, one truth | `IRX_ENV` + `DATABASE_URL_DEV` | D11-03 |
| Three publish surfaces | server, `netlify.toml`, Pages workflow | D11-08 |
| Two repositories | `.` vs `../irx` | D11-07 |
| Two role lists | `server/rbac.js` ROLES vs migration 001's `roles` table | (no row: the table is unused) |
| Two duplicate rules | `showcase.duplicate` vs `requestEngine.findDuplicate` | D4-07 |
| Two rate sources | `costs.ratesFor` (body or table) vs `body.rates` only in `commission` | D8-05 |

---

## 5. Reconciliation of the two requirement tables

The register's requirement table and §1.2 of this file are the same rows counted at two granularities.
They reconcile exactly:

| | Register | This file |
|---|---|---|
| Assessed | 71 | 71 |
| Fully implemented | 19 | 19 |
| Partial | 19 | 19 |
| Not implemented | 27 | 30 |
| Blocked | 5 | 2 |
| Not applicable / not verifiable | 1 | 1 |
| Runtime-verified | 0 | 0 |

The 3-row difference is the BLOCKED ↔ NI boundary on **NET-03** (academy — no external dependency, so NI),
**LEG-01** (legal text — an owner dependency, so BLOCKED) and **PLT-04** (restore — needs a dev database,
so BLOCKED). The register files all three at capability level; this file files them by dependency. Both
agree that **none of the three is implemented**.

---

## 6. Superseded documents

The following are **superseded** on the named points and remain in `docs/` as history. None was deleted or
rewritten.

| Document | Superseded on |
|---|---|
| `docs/MASTER-IMPLEMENTATION-MATRIX.md` (110 rows) | Being the requirement set (C-32) |
| `docs/MATRIX-STATUS-REVIEW.md` | The 20.9% framing (C-33); M-26/27/28 audit (C-15); RBAC (C-13) |
| `docs/IRX-EVIDENCE-MATRIX.md` | Its 26-PASS total (C-04), ACC-06 (C-05), PLT-03 (C-01) |
| `docs/IRX-ONE-PLAN.md` | Being the single plan; this audit's roadmap replaces it |
| `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` | RBAC BLOCKED (C-13), one reachable role (C-14) |
| `docs/READINESS-REPORT.md`, `GO-LIVE-READINESS.md` | Any readiness percentage |
| `docs/VALIDATION-RUN-REPORT.md`, `VALIDATION-EXECUTION-REPORT.md`, `POST-VALIDATION-AUDIT.md` | Any green-build claim for this tree (C-18) |
| `docs/PLT-03`-style migration claims | Startup DDL (C-02) — see `docs/IRX-EVIDENCE-MATRIX.md` |
| `docs/PREVIEW-INCIDENT-REPORT.md` | The fingerprint prohibition (C-03) |
| `docs/DEAL-CHAIN-REPORT.md`, `README.md` §API | Quote comparison availability (C-07) |
| `docs/TWO-REPO-ARCHITECTURE.md` | The two repositories being in step (C-31) |
| `docs/PROJECT-STATUS-AUDIT.md`, `MASTER-GAP.md`, `GAP-REPORT.md`, `IRX-FINAL-TECHNICAL-STATUS-REPORT.md` | Their counts and verdicts |

**The authority from this point is:**
- `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` — what is wrong
- `docs/IRX-SECURITY-OWNERSHIP-AUDIT.md` — the security detail
- `docs/IRX-OPERATIONAL-READINESS-REPORT.md` — the 24 workflow verdicts
- `docs/IRX-FINAL-IMPLEMENTATION-ROADMAP.md` — the order of work
- `docs/IRX-OWNER-ACTION-REGISTER.md` — what only the owner can do

A new report that contradicts one of these five is wrong until it demonstrates a changed code fact.
