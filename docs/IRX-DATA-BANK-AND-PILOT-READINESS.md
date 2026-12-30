# IRX — FINAL COMPLETION & COMMERCIAL READINESS REPORT

Date: 2026-12-30
Branch: `stage-b/verify`
Verified baseline: `c001001` (code, CI job `162918522162`, passed) and `c007e90` (documentation, CI job `162921867893`, passed 4m32s — confirmed from its existing run, not rerun).
Final code commit in this phase: `1d40032` — “Add bounded real-source fixture ingestion suite”.
Final documentation commit: this report and the OD-28 ledger row.
Scope: authorized final technical completion only. No merge, deployment, production migration, production ingestion/seeding, paid service, secret creation, real channel activation, real message, payment or owner policy change was performed.

## 1. Final repository and commit state

- Repository `behzadnikmanesh5-lgtm/irx`, branch `stage-b/verify`, pushed to `origin`.
- `c001001`: `GET /api/data-status` (permission `report:read`) and limited read-only live public-source probe (`tools/public-source-probe.js`, CI step). CI job `162918522162` passed.
- `c007e90`: documentation of data-bank status, public-source probe and pilot blockers. CI job `162921867893` passed; confirmed from the existing run.
- `1d40032`: bounded real-source fixture ingestion suite (`tools/real-data-ingest-test.js`), two captured public API fixtures with provenance (`tools/fixtures/`), and its disposable-PostgreSQL CI step (`.github/workflows/ci.yml`, no network). CI job `163023895868` passed in 4m34s (new suite: 34 checks; existing Stage A/B, architecture, PostgreSQL, browser Chrome 763 checks and Firefox 92 checks all green in the same run).
- Reconciliation since `c007e90`: no code change existed other than this phase's suite and fixtures; no parallel report was created; no completed audit/test was repeated. `../irx` (other project, on `main`) untouched; owner-owned untracked files preserved (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf`, `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md`, `stage-a-package/`).

## 2. Global market-data capability — sources and bounded real-data demonstration

### 2.1 Source registry classification (Code Inspected; verified by the new suite)

`server/registry.js` holds **31** built-in sources, asserted exactly as **4 `free_open` / 2 `free_key` / 23 `terms_review` / 2 `paid`**:

- **Free/open, no key (4):** GLEIF LEI records (CC0), Wikidata (CC0), OpenStreetMap Overpass API (ODbL, fair use), OpenStreetMap Nominatim (ODbL, one request/second, no bulk). Documented in `docs/IRX-DISCOVERY-SOURCES.md`.
- **Free with API key/account (2, reviewed separately, not activated):** UN Comtrade (trade statistics; free subscription key and the owner's account), UK Companies House (GB company register; free API key and the owner's account). Both remain `proposed`.
- **Terms/permission review required (23, not activated):** trade portals and directories, shipping-line/public-schedule sites, IATA/FIATA, OpenSanctions (CC BY-NC, key), LinkedIn (terms forbid automated collection), etc. Each stays `proposed`.
- **Paid (2, not activated, no budget committed):** Google Search, Bing Search.
- No source requiring unresolved permission, a credential, payment or production owner approval was activated. The only approvals made are in the isolated disposable test database (GLEIF, Wikidata) as test setup; production source approval remains the owner's decision.

### 2.2 Bounded, reproducible real-data ingestion demonstration (Test Verified; Persistence Verified on disposable PostgreSQL)

`tools/real-data-ingest-test.js` replays two unmodified public API responses captured 2026-12-30 (`tools/fixtures/README.md` records URLs, licences and date) through the project's real controlled fetch, extractor, discovery register, validation, duplicate-review, recheck and audit paths on a fresh disposable PostgreSQL schema, with no network access and no production access:

| Stage / metric | Exact count | Notes |
|---|---:|---|
| Real public-source responses captured and parsed | 2 | GLEIF LEI query `MAERSK A/S`; Wikidata entity search `Maersk` |
| Real candidates extracted | 4 | GLEIF 2 legal entities; Wikidata 2 entity-search results |
| Real candidates accepted for persistence | 2 | GLEIF: Maersk A/S (DK, LEI `254900BLYIXBFFRLUJ90`, ACTIVE/ISSUED); Mærsk-Andersen A/S (DK, LEI `549300EBMSWIOPLMY811`, registration LAPSED) |
| Real candidates rejected at normalization | 2 | Wikidata results have no country in the search response; one is flagged `possible_non_company` (family name) and one is an organisation hint; discovery correctly refuses a missing two-letter country |
| Real leads persisted in the tested environment (disposable PostgreSQL) | 2 | Read back after forget + reconnect; direct SQL `meta` count = 2; both `origin: source`, `sourceId: gleif`, status `discovered`, `partyId` empty |
| Real records validated (manager decision on source/quality, not company verification) | 2 | 1 `confirmed` (confidence 100), 1 `flagged` (confidence 60, registration not ISSUED) |
| Direct duplicate re-discovery refused | 2 | Both re-discoveries return `definite` duplicate |
| Ambiguous-review path | 1 opened, 1 rejected | Labelled synthetic probe (same real company name in a test country) → probable match → manager review opened → rejected with recorded reason; second decision refused |
| Update/recheck cycle | 4 checks | `fetched` (matched), `changed` (hash differs, first source kept), failed fetch HTTP 503 (last real check unchanged, error recorded on record and source, source stays approved), recovery `same` (hash matches stored) |
| Error/fail-closed cases handled | 6 | malformed JSON answer; unapproved source refused (403); off-domain page refused; one-letter country refused; real Wikidata candidate with no country refused; failed recheck recorded |
| Real records persisted in production | 0 | Production not accessed or deployed; not claimed |
| Synthetic/demo seed rows in this test database | 0 | Fresh schema; no demo seed imported |
| Synthetic/test candidates evaluated | 4 | 1 review probe (1 review record, 0 leads) + 3 validation-error probes (0 records persisted) |
| Sources tested in this replay | 2 | `gleif`, `wikidata` — fixture replay; separate live read-only probe remains `tools/public-source-probe.js` |
| Countries represented in the test database | 1 | `DK` only (from the two GLEIF legal entities) |
| Categories represented | 0 | No category was assigned; GLEIF does not establish a trade role and none was invented |

Provenance and restrictions preserved in every record/path: source id and name, source page URL on the approved source domain, fixture capture date and SHA-256 prefix in evidence, licence (CC0), source review flags (`trade_role_not_established`, `registration_not_issued`, `type_unverified`, `possible_non_company`), confidence from the extractor's name-match score, and audit lines in `audit_event` (`lead.source.approved`, `lead.source.probe`, `lead.source.fetch.reserve`, `lead.source.fetch`, `lead.discover`, `lead.validate`, `lead.review.open`, `lead.review.rejected`, `lead.recheck`). Records are **discovered leads** (`status: discovered`, `partyId: ""`, validation is the manager's source check) — not verified companies, not suppliers, not active commercial offers. The pipeline's fail-closed gates (approved source required, on-domain https page, evidence required, duplicate check, manager-only validation/review) are exercised.

### 2.3 What is real, sample, test and production

- **Production database:** not deployed or seeded in this phase; real market records currently **0**. Must be read through `/api/data-status` after owner-approved deployment/import.
- **Committed demo seed (`irx-data.js`, `sample:true`):** 9 buyers, 12 suppliers, 5 carriers, 15 products, 7 RFQs, 7 deals, 9 alerts, 5 tasks, 6 channels, 5 regions, 30 units, 7 logs — UI/pilot sample data, not market data.
- **Test-created records:** transient, in-memory/disposable PostgreSQL only; not production rows.
- **Live read-only probe (previous phase, CI `162918522162`):** GLEIF and Wikidata reachable and parsed; proves reachability/parsing only, not a populated market database.
- **Fixture replay (this phase, disposable PostgreSQL):** 2 real legal-entity leads derived from captured public responses, persisted and read back in the disposable test database only; not a production market database.

## 3. Commercial architecture reconciliation (preserved, no duplicate module)

Existing verified implementation preserved across Global Market Discovery, Company & Product Intelligence, Global Demand Intelligence, Verification & Consent, Partner Acquisition and Communication, Confidential Trade Matching, Logistics Intelligence, Trade Opportunity Management, and Deduplication and Entity Resolution. They remain one system with shared entity/registry identities, role permissions and audit history (`server/products.js`, `server/demandintel.js`, `server/outreach.js`, `server/referrals.js`, `server/opportunity.js`, `server/disclosure.js`, `server/acquisition.js`, `server/parties.js`, `server/index.js`). Canonical product, company and supplier-offering identities stay separate; a supplier registration links to an existing canonical product with its own offering; multiple suppliers may offer one product; similar names alone do not merge different products, and ambiguous matches go to manager review. Demand confidentiality/traceability, outreach invitation/follow-up/FAQ/escalation/duplicate-contact/opt-out, logistics intermediary boundaries, independent commission accounting, opportunity traceability and the rule that a match/introduction is not a completed transaction are preserved. Evidence: existing `tools/architecture-test.js` (including data-status), `tools/architecture-pg-test.js`, `tools/stage-b-pg-flow-test.js`, `tools/selftest.js`, `tools/http-test.js`, `tools/store-test.js` in the same CI workflow.

## 4. Zero-Exposure and security

`NO OWNER APPROVAL = NO DISCLOSURE = NO DIRECT CONTACT` remains enforced in backend/data access, not only UI: scoped contact release by recipient and fields, role-specific views, redacted registry-check answers for unauthorized roles, public showcase counts without seller/contact leaks, sales/supplier scoping, audit trail on disclosure and review. No control was weakened and no resolved finding reopened without new evidence. This phase added no production surface, endpoint, credential or outbound call; the new suite runs on the disposable database and fixture transport only. Existing security and leak suites remain green in the same CI workflow (`architecture-test.js`, Stage A/B suites, Chrome/Firefox browser suites).

## 5. Brand, business model and UI

Preserved unchanged: “GLOBAL B2B TRADE NETWORK”, “International Trade & Business Facilitation”, “Connecting Businesses. Facilitating Global Trade.”; four paths (Domestic Trade; Export Trade; Import & Sourcing; Global Services); IRX as intermediary/facilitator (not inventory owner/reseller); Zero-Exposure by default; no public numeric prices (Price on Request); mandatory email registration; optional messaging channels; clear responsibility boundaries; independent representative structure without sub-representatives; existing commission policies. No UI module was added; no genuine new usability blocker was identified in this phase, and existing mobile/desktop browser evidence remains the reference.

## 6. Operational and recovery readiness (prepared, not executed)

- **Configuration:** variable names and creation locations documented in `docs/ENV-INVENTORY.md` (no values in Git): Node 22, `npm ci` with `package-lock.json`, `DATABASE_URL`, `DATABASE_URL_DEV`, owner bootstrap credential, `SESSION_SECRET` (32+), `IRX_MFA_KEY`, `BACKUP_SIGNING_KEY` (32+), optional channel/AI keys. Production fails closed without a valid database.
- **Deployment checklist (owner-gated):** approve merge to `main`; create Render/Neon (or always-on owner-machine PostgreSQL) instance; set environment variables through the key card; run migrations 001–005 once on the new database; sign in as owner with MFA; verify `/api/health` (`storage: postgres`), `/api/migration-status`, `/api/pilot-readiness`; take the first signed backup; run one real restore drill into a separate dev database and record RTO/RPO; read `/api/data-status` to confirm zero sample/market rows before any real import.
- **Recovery:** `docs/DISASTER-RECOVERY-RUNBOOK.md` (bootstrap, backup, restore into a separate database, restart/health checks, monitoring, free-tier limits). Existing evidence: `tools/backup-pg-test.js` (signed dump, tamper/unsigned/wrong-key refusal, restore removes extra row, restores `meta` JSON, preserves audit, disjoint live/dev), `tools/architecture-pg-test.js`, `tools/local-test.js` restart paths, all on **disposable PostgreSQL**. Disposable restore is **not** production restore evidence.
- **Logging/monitoring:** request ids on `/api/*`, structured error logs without query/body/PII, `/api/health`, `/api/pilot-readiness`, `/api/backup/selftest/last`, `/api/audit`, `/api/data-status`, outbox dead count. No paid monitoring active.
- **Free-tier notes (evaluated, no purchase):** Render Free 750 instance-hours/month and sleep after ~15 min idle; Neon Free 100 CU-hours/month, ~1 GB storage, ~5 GB egress, scale-to-zero ~5 min, one manual snapshot, no scheduled backups; limits can change. Zero-cost alternative: always-on owner machine with local PostgreSQL.

## 7. Conservative cleanup and intentionally preserved items

No cleanup deletion or rewrite was performed: no redundant code/file/module was proven safe to remove with rollback value, and the mandate says preserve when uncertain. Intentionally preserved: all existing modules, migrations and historical evidence; `../irx` (`main`, untouched); the mother PDF `IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf`; `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md`; `stage-a-package/`; all prior reports; rarely-used test tools (`standin-pg.js`, `stage-a-*`, browser/firefox suites, etc.); the two pre-existing untracked fixtures directory files are now tracked with provenance while owner untracked files were left untouched.

## 8. Remaining technical limitations (not defects hidden; production not verified)

- No known failing test in the verified baseline or in this phase; no open technical defect found that is authorized to fix now.
- GLEIF/Wikidata are read-only metadata sources: no trade role, no private contact, no commercial offer; leads require human validation and company verification before use. GLEIF coverage is limited to entities with an LEI; Wikidata coverage is uneven and search results often lack country.
- No scheduled/bulk harvest is active; no production source is approved; the market database in production is still empty (0 real rows).
- No live communication channel enabled; no real message sent; no payment/financial operation.
- Production restore drill and real migration are pending owner deployment.
- CI green is test/build/persistence evidence on disposable resources, not production readiness.

## 9. Completion classification

- **Technically complete and Test Verified (repo/CI):** source registry classification, controlled fetch security, extractor, discovery register, validation, dedupe, review, recheck, error/recovery, audit, data-status, and the bounded real-data pipeline demonstration; all existing Stage A/B, architecture, security, PostgreSQL and browser suites remain in the same workflow.
- **Tested non-production / Persistence Verified (disposable PostgreSQL):** the two real-source leads (DK), review, rechecks, source approvals and audit rows in the new suite; existing architecture/backup/restart/trade-flow proofs; Chrome/Firefox browser checks.
- **Ready for owner approval:** production deployment and migration, production source approval and first real import, one communication channel, backup/restore production drill, legal/retention/commission confirmations.
- **Production Verified:** not claimed — production was not accessed, deployed, migrated or seeded.
- **Not yet possible without owner authorization:** production deployment/merge, production DB migration/import/seeding, activating free_key/terms_review/paid sources, creating/using real secrets/credentials, real channel activation and messages, payments/financial operations, commission/legal/privacy/retention/liability policy changes, and changes to unresolved access thresholds/role permissions.

## 10. Prioritized owner decisions (short list)

1. **Deploy and migrate (P1):** approve merge of `stage-b/verify` to `main`, create production PostgreSQL (Neon Free or owner machine) + Render Free/always-on, run migrations 001–005, set owner/MFA/session/backup keys, and confirm `/api/health` + `/api/pilot-readiness`.
2. **Approve production market-data import (P1):** approve GLEIF and Wikidata as the first production `free_open` sources and authorize an initial bounded import (with human validation of every lead and no presentation as verified suppliers); decide later whether to obtain keys for UN Comtrade and Companies House and whether to review the 23 `terms_review` sources or buy the 2 `paid` API options.
3. **Backup/recovery drill (P2):** approve one signed backup and one restore test into a separate dev database on the real host and record RTO/RPO.
4. **One real communication channel (P2):** choose email (free API/SMTP/local) or Telegram/WhatsApp/Instagram, authorize credentials and permit sending real invitations/messages under the approved templates and opt-out rules. Nothing is sent until then.
5. **Policy confirmations (P2):** confirm commission policies, legal/privacy/contact-release policy, retention/erasure periods and the technical defaults (product match confidence thresholds, no public numeric prices, internal outreach register); Decision 02 development remains stopped and unchanged.

## 11. Evidence labels

- **Code Inspected:** `server/registry.js` (31 sources, 4/2/23/2), `server/sourcefetch.js`, `server/acquisition.js`, `server/index.js` (`/api/data-status`), `docs/IRX-DISCOVERY-SOURCES.md`, runbook and env inventory.
- **Test Verified:** baseline CI `162918522162` and `162921867893`; this phase's `tools/real-data-ingest-test.js` in CI job `163023895868`; existing Stage A/B, architecture, leak, browser suites in the same workflow.
- **Persistence Verified (disposable PostgreSQL only):** new real-source fixture suite (2 leads, 1 review, 2 source states, audit actions, read-back after reconnect); existing architecture-pg, backup-pg, stage-b-pg, stage-b-pg-flow, local-test and mfa-vault tests. Not production.
- **Runtime/Browser Verified:** existing Chrome/Firefox phone and desktop suites on the preserved pages; no new UI was added.
- **Production Verified:** not claimed — no deployment, production database access, production migration, import or real message.
- **Owner Required:** all items in §10.
