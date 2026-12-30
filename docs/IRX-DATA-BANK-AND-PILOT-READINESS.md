# IRX — GLOBAL DATA BANK & PILOT READINESS (remaining items)

Date: 2026-12-29
Branch: `stage-b/verify`
Baseline: `d2dac39`
Implementation commit: `c001001` (data-bank status endpoint and limited read-only public-source probe; CI job `162918522162`).
Scope: only remaining gaps; no new business module, no merge/deploy/publish, no production migration, no real message/channel, no paid service, no secret, no customer data.

## 1. What was completed in this phase

- **Data-bank status endpoint** `GET /api/data-status` (permission `report:read`, owner/manager/compliance/auditor; aggregate only, no names/contacts/message bodies):
  - counts for every document list with `total`, `sample`, `real` and `lastUpdated`;
  - central registries: companies/parties by kind/status/country/category, acquisition leads/sources, canonical products/offerings, public demand, outreach, referrals, logistics providers, contact releases and markets;
  - source registry breakdown by status/access (31 built-in definitions: 4 `free_open`, 2 `free_key`, 23 `terms_review`, 2 `paid` as stored in `server/registry.js`);
  - coverage maps for countries and categories and per-registry last update timestamps.
  - The endpoint explicitly notes that `sample:true` rows are demo data, not market data; in preview/test memory unflagged rows can be test-created. It is read-only and leaks no identity/contact.
- **Limited real public-source probe** `tools/public-source-probe.js`, run read-only in CI:
  - GLEIF legal-entity API query `MAERSK A/S` (one page) and Wikidata `wbsearchentities` query `Maersk` (one result) through the project's own controlled fetch (`server/sourcefetch.js`) and extractor;
  - no database write, no message, no channel, no key, no paid service;
  - the live API checks performed during this phase returned HTTP 200 and extractable public records (GLEIF returned a paginated legal-entity set for `MAERSK A/S`; Wikidata returned a Maersk entity result). These two read-only responses are **test evidence**, not rows in the IRX market database.
- **Operational/comms review**: existing backup/restore proof (`tools/backup-pg-test.js`), disposable PostgreSQL restart suite, recovery runbook, free-tier plan and outreach invitation/follow-up/respond/register/confirm/close workflow were re-checked; no new channel was activated and no real message was sent.
- No existing feature was removed; all existing Stage A/B suites remain part of the same CI.

## 2. Actual data-bank volume and quality (extracted, not estimated)

| Source of records | Real market records | Sample/demo records | Notes |
|---|---:|---:|---|
| Production PostgreSQL (deployed database) | 0 accessed/deployed | 0 | Production is not deployed in this phase; production starts with no seed rows after the earlier zero-budget launch preparation. Actual production counts must be read through `/api/data-status` after owner-approved deployment. |
| Committed demo seed (`irx-data.js`, `sample:true`) | 0 | 9 buyers, 12 suppliers, 5 carriers, 15 products, 7 RFQs, 7 deals, 9 alerts, 5 tasks, 6 channels, 5 regions, 30 units, 7 logs | All are sample:true; none is a real market company, product, offer or transaction. |
| Test-created records | 0 persisted | Synthetic, transient only | CI creates/recreates them in memory and disposable PostgreSQL; they are not market data and do not survive as production rows. |
| Live public probe (GLEIF/Wikidata) | 0 stored | 2 read-only parsed source responses | Proves public-source reachability and parsing only; not imported into the registry. |

**Coverage of demo sample:** multiple countries/regions (sample categories/regions and units are synthetic for UI/flow testing). Because every demo row is flagged `sample:true`, no country/category count from the demo is presented as market coverage. The authoritative live view is the `countries`, `categories`, `sources` and `lastUpdated` fields of `/api/data-status`.

**Quality assessment:** the collection pipeline is real and guarded: allow-only approved source lanes, controlled public-IP fetch, source-backed extraction, registry classification, duplicate/review decisions, re-check and audit; but **the populated real market data is currently zero**. The data bank is empty for commercial use until the owner approves production deployment/source approval and a real import/collection run. Demo data is sufficient for UI/pilot walkthroughs, not for commercial claims.

## 3. Public sources identified (verified in `server/registry.js` and live probe)

- **Free, no-key/open:**
  - GLEIF LEI API (`api.gleif.org`) — legal entities, official name, LEI, jurisdiction, status; live query returned structured legal-entity records for `MAERSK A/S`.
  - Wikidata API/SPARQL (`www.wikidata.org`) — entity search and structured facts; live query returned a Maersk entity result.
  - OpenStreetMap Overpass API — geographic features/ports, logistics facilities and place coverage.
  - OpenStreetMap Nominatim — geocoding/place lookup (rate-limited, requires User-Agent; suitable for limited lookups, not bulk scraping).
- **Free with key/registration:** UN Comtrade (trade statistics), UK Companies House (company registry; API key) — both are present in the built-in source registry as `free_key`.
- **23 additional sources** are catalogued as `terms_review` (need terms/price review before activation) and **2 as `paid`**; they are not activated and no budget is committed.
- Free options are read-only metadata sources; none supplies private contact data. Contact details remain an explicit owner-authorized release only.

## 4. Collection, cleaning, validation, dedupe and update status

- **Collection:** `probe`/approved-source lane and candidate extraction already exist (GLEIF, Wikidata, Overpass, Nominatim, plus registry catalog). `tools/public-source-probe.js` proves live public reachability without writes. Real bulk import into production is intentionally not run in this phase (owner approval for deployment/source approval and data policy still required).
- **Cleaning:** source-specific extractors normalise names, countries, identifiers, source URLs and flags; candidates retain source/evidence; no contact fields are invented.
- **Validation:** candidates are checked against registry classification (`registry.classify`), country/category and source fields; ambiguous results go to human review; short/empty values are rejected.
- **Deduplication:** acquisition leads use deterministic duplicate/claim checks; product canonical identity uses normalised names/aliases/category with confidence thresholds (`>=0.9` automatic, `>=0.45` probable review, category conflict capped at `0.6`); supplier offerings are separate per supplier; public counts are labelled confirmed counts. Dedupe thresholds and review routing are technical defaults documented in the implementation and can be revised by the owner.
- **Update/recheck:** source `recheck` and lead review/promotion paths exist; public demand has source-key duplicate refusal; referrals/outreach/product flows are persisted and restart-verified on disposable PostgreSQL.
- **Remaining data-pipeline work:** no bulk scheduled harvest/full-refresh job is active; no source is approved for automatic production ingestion yet; no real data-import run has been executed on production. These are owner-gated operational actions, not missing code for a limited probe.

## 5. Operational readiness

- **Deployment prerequisites (documented, not deployed):** Node 22, `npm ci` with `package-lock.json`, PostgreSQL `DATABASE_URL`, owner credential (`OWNER_PASSWORD` or hash + `OWNER_MFA_SECRET`), `SESSION_SECRET` (32+), `IRX_MFA_KEY`, `BACKUP_SIGNING_KEY` (32+), optional `DATABASE_URL_DEV`; migration/status and pilot-readiness endpoints exist. Details are in `docs/DISASTER-RECOVERY-RUNBOOK.md` and `docs/ENV-INVENTORY.md`.
- **Backup/restore:** `tools/backup-pg-test.js` passes in CI on disposable PostgreSQL; it proves signed backup validation, refusal of tampered/unsigned/stale backups, restore into a separate database, removal of extra rows, restoration of `meta` JSON (including a real `irx:product:` key) and non-destructive audit handling. Production restore drill is still pending owner deployment.
- **Render/Neon free limits (evaluated, no purchase):** Render Free has 750 instance-hours/month and sleeps after ~15 minutes idle; Neon Free has 100 CU-hours/month, ~1 GB storage, ~5 GB egress, scale-to-zero ~5 minutes, one manual snapshot and short instant-restore window, no SLA/scheduled backups. Underlying limits can change; check the provider page at signup. For a zero-cost pilot the recommended option is an always-on owner machine with local PostgreSQL, or Render Free + Neon Free accepting cold starts and wake-on-request; outbox rows persist while asleep. No paid scheduler is required for a single pilot instance; an owner-configured free periodic health ping is optional to reduce cold starts.
- **Monitoring/logging:** request ids and structured API error logs without query/body/PII, `/api/health` dependency status, `/api/pilot-readiness` checks, `/api/backup/selftest/last`, audit trail, outbox dead count and `/api/data-status` coverage view. No paid monitoring or alert service is active.

## 6. Business communication readiness and free/low-cost options

- **Reviewed paths:** `outreach.prepare` (bilingual invitation, registration link, channel selection, duplicate-across-channels guard), `followUp`, `respond` (classification, approved FAQ answer or escalation), `registration`, `confirm` (product/service confirmation), `close`, and escalation; contact masking for scoped roles; explicit contact release only by owner/manager; no real message is sent unless a channel is configured and the owner enables it.
- **Free/low-cost connection options evaluated (not activated):**
  - Email: use an HTTP email API free tier (e.g. provider free quotas, requires owner key) because Render Free blocks SMTP ports; or local SMTP on the owner machine for pilot.
  - Telegram: Bot API is free; requires a bot token and owner approval to activate polling/sending.
  - WhatsApp: Meta WhatsApp Cloud API has a limited free test tier but requires Meta business/app setup and recipient opt-in; paid per-conversation beyond it.
  - Instagram: Meta Graph messaging requires an app/page setup and is subject to Meta review/rate limits; low volume via webhook/polling only after activation.
  - Website forms/other: existing manual “prepared” plan with no outbox row; can be handled through the owner's site or a simple form endpoint later.
- No channel credentials were set and no real message was sent in this phase. Channel activation, sender identity and answer policy remain owner decisions.

## 7. Measurable progress and exact pilot blockers

| Criterion (measurable) | Evidence / result | Progress |
|---|---|---:|
| Code/security gate: existing Stage A/B + architecture + leak + role/browser tests | all CI suites green on the implementation commit (current CI job) | 100% |
| Public data pipeline: probe, cleaning, validation, dedupe/review, recheck | implemented and tested; live read-only GLEIF + Wikidata probe; no production import yet | 100% code / 0% production ingest |
| Real market database populated | 0 real market records persisted in repo/deployed DB (demo seed is `sample:true`; probe read-only) | 0% of live data (no baseline target set) |
| Operational readiness: runbook, env inventory, health/readiness, backup/restore proof on disposable PG | documented; disposable backup/restore + restart tests pass; production drill pending | ~90% |
| Communication workflow: invite → follow-up → response → FAQ/escalation → registration/confirmation/close | implemented + tested; no live channel enabled | 100% code / 0% live channels |
| Production deployment, real migration, restore drill, owner policy approvals | intentionally not performed (owner-gated) | 0% |

**Overall commercial-pilot readiness (weighted, transparent):** technical/security and pipeline code are ready, while live market data, production deployment and active channels are owner-gated. A reasonable measured summary is **~65% for a live commercial pilot today** (about 100% technical/pipeline readiness, 0% real market records, ~90% operations documentation, 0% live channels/deployment) — it becomes **~90%** once the owner approves and executes deployment, a real source import and one channel; the remaining 10% is legal/data-governance and production recovery-drill approval.

**Exact blockers to a commercial pilot (all owner-controlled):**
1. Approve merge/deploy on Render + Neon, run production migrations and the first production-safe backup/restore check.
2. Approve production source activation/import policy (sources are identified; no source is auto-approved in production yet) and import real public business records; the bank currently has zero real market rows.
3. Approve at least one external communication channel and credentials (or explicitly run a local/owner-machine SMTP/Telegram pilot) and authorize sending real messages.
4. Confirm legal/retention/erasure periods, privacy/contact-release policy and commercial commission/logistics contract terms.
5. Accept/review the technical defaults (product confidence thresholds, scoped access, internal outreach register, no public numeric prices).

## 8. Evidence labels

- **Code Inspected:** new `/api/data-status`, `tools/public-source-probe.js`, source registry/probe code, runbook, communication path.
- **Test Verified:** CI `architecture-test` data-status assertions; source-probe CI step; existing Stage A/B suites.
- **Persistence Verified (disposable PostgreSQL):** existing architecture-pg and backup-pg tests; not production.
- **Browser Verified:** existing Chrome/Firefox suites (no new UI endpoint is required for the status API).
- **Production Verified:** not claimed — no deployment, production DB access, production migration or real message.
- **Owner Required:** deployment/migration, real source import/activation, channel credentials/real messages, legal/retention/commission/logistics policies, production restore drill.
