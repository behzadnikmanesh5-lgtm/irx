# IRX — RELEASE CANDIDATE GAP RECONCILIATION & APPROVED ARCHITECTURE INTEGRATION

Date: 2026-12-28
Branch: `stage-b/verify`
Baseline inspected: `ecaa7bc` (prior completed work remains the fixed baseline)
This phase: the implementation, test and documentation commits following
`ecaa7bc` on the same branch.

Scope and limits: no merge to `main`, no Render/Neon deployment, no production
migration, no secret or credential activation, no real external message, no
payment/subscription/paid AI activation and no publish/deploy was performed.
`../irx`, `IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf`,
`stage-a-package/` and the preserved untracked handover were left untouched.
All new data in tests is synthetic.

Evidence labels used below, and only as named: **Code Inspected**, **Build
Verified**, **Test Verified**, **Runtime Verified**, **Persistence Verified**,
**Browser Verified**. A memory-mode HTTP test is Runtime/Test evidence only; it
is not production evidence. A disposable PostgreSQL run is Persistence
Verified for that run only, and is not a production claim.

## 1. Implemented and verified

- **Global Intelligence as one coordinated capability (mapping, no rebuild).**
  The approved nine specialised capabilities are composed from existing durable
  records and the new lean modules rather than a second registry:
  - Global Market Discovery: existing `server/discovery.js`,
    `server/acquisition.js`, `server/discoveryreport.js` and the source registry;
  - Company & Product Intelligence: existing `server/parties.js`,
    `server/registry.js`, `server/dedupe.js` plus new `server/products.js`;
  - Global Demand Intelligence: existing `server/demand.js` (private aggregate)
    plus new `server/demandintel.js` (public demand desk);
  - Verification & Consent: existing party/product verification,
    `server/disclosure.js` and the new explicit contact-release record;
  - Partner Acquisition and Communication: new `server/outreach.js` over existing
    `server/outbox.js` and `server/telegram.js`;
  - Confidential Trade Matching: existing `server/matching.js`,
    `server/reveal.js`, `server/disclosure.js`, `server/negotiations.js`;
  - Logistics Intelligence: existing `server/providers.js`,
    `server/services.js`, `server/logistics.js` plus new `server/referrals.js`;
  - Trade Opportunity Management: new read-only `server/opportunity.js` over the
    existing durable case, offers, negotiations, disclosures, services, deals and
    collection ledgers;
  - Deduplication and Entity Resolution: existing `server/registry.js`,
    `server/dedupe.js`, party claim keys and new product/offering claim keys and
    review queue in `server/products.js`.
  **Code Inspected, Test Verified** for the new modules and their integration;
  existing modules were not duplicated or rebuilt.
- **Receipt and truth of the prior baseline.** The baseline was inspected at
  `ecaa7bc`: production fail-closed startup, no sample data in production,
  migrations/status route, local launcher and zero-budget launch preparation
  remain intact. No completed feature was removed or rebuilt.
- **Canonical product registry (`server/products.js`, new).** One canonical
  product identity per product; supplier offerings kept separately (specs, MOQ,
  unit, Incoterms, certificates, confirmation flag and date, intake/source);
  aliases/source history preserved; confidence matching with exact/normalised
  name = 1 and token similarity otherwise; category conflict caps match below
  automatic; ambiguous match opens a review (HTTP 202) and creates no duplicate;
  owner/manager approve/reject; primary-key claims (`meta`) prevent two
  simultaneous creations; public projection is an allow-list with no company
  name or contact, and `supplierCountBasis` labels the count. **Code Inspected,
  Test Verified (new architecture suite), Persistence Verified on disposable
  PostgreSQL (CI step `Architecture persistence suite`).**
- **Product workflow integration (`server/store.js`).** Acquisition discovery
  records discovered products with their source (never as confirmed supply);
  lead promotion registers supplier offerings as `registered`; party product
  verification confirms an offering only when verified; public supplier
  registration links to the canonical product and approval (`intake-move`
  approved) confirms the offering. A supplier registering an AI-discovered
  product matches it instead of creating a duplicate. **Code Inspected, Test
  Verified.**
- **Global demand intelligence (`server/demandintel.js`, new).** Public demand
  records require title, product, country, source, evidence, quality 1–5 and a
  real publication date; ranking gives written reasons for quality, freshness,
  product relevance and market suitability; closed owner markets are excluded
  unless requested; internal supply candidates come from the product registry
  and supplier parties; private `doc.requests` are never read. **Code Inspected,
  Test Verified, Persistence Verified (disposable PostgreSQL).**
- **Partner acquisition and communication (`server/outreach.js`, new).**
  Channel list includes email, website form, Telegram, WhatsApp, Instagram and
  other; partner must be an existing company or lead; duplicate communication
  for the same partner/purpose/template is refused across channels; bilingual
  (English/Persian) message preparation; configured-channel requirement before
  send planning; messages are queued through the existing outbox only (no real
  send); response classification; approved FAQ answers or escalation; follow-ups,
  registration links and confirmation dates; scoped read/write and partner
  contact masking for non-privileged sales accounts. **Code Inspected, Test
  Verified, Persistence Verified for the outreach record (disposable
  PostgreSQL).** Built but not activated: external channel credentials remain
  unset and no real message is sent.
- **Logistics referral model (`server/referrals.js`, new).** IRX is introducer
  only; provider is an existing registry record; commission basis is
  `percent_of_service_fee`, `percent_of_commission` or `fixed_fee` in integer
  minor units; eligibility is separate from introduction; receipts cannot
  exceed the agreed amount, duplicates are refused, cancellation with receipts
  is refused; optional disclosure record must exist and not be held/rejected.
  **Code Inspected, Test Verified, Persistence Verified (disposable
  PostgreSQL).**
- **Central trade opportunity view (`server/opportunity.js`, new).** Read-only
  join of a case with buyer, canonical product, suppliers, offers,
  negotiations, disclosures, service requests, logistics providers, referrals,
  deals and collection ledgers; suppliers and providers are kept apart;
  `outcome` becomes `transaction` only when a closed deal or closed case exists;
  actual receipts come only from ledgers/referral receipts and are never taken
  from commission due. No contact, bank or private message body is returned.
  **Code Inspected, Test Verified.**
- **Zero-Exposure fixes (`server/store.js`, `server/acquisition.js`,
  `server/disclosure.js`).** A scoped account can no longer open an unrelated
  company's 360 view by id; `GET /api/acquisition` no longer lists every lead to
  a sales/representative account (own leads only, public contact still hidden);
  contact details leave only through a new explicit, scoped, persistent and
  audited contact release (`contact-release` on `/api/disclosure`), readable
  only by the named recipient (and owner/manager/compliance); the ordinary
  staged ladder still releases no contact; matches, registrations, invitations
  and outreach preparation create no automatic contact release. **Code
  Inspected, Test Verified (memory HTTP suite), Persistence Verified (disposable
  PostgreSQL).**
- **Public supplier counts and labels (`server/showcase.js`,
  `server/reveal.js`).** Public showcase cards carry `supplierCountBasis` and
  the listing allow-list was updated accordingly; counts remain based on actual
  approved supplier files, and the product registry uses its own confirmed
  offering count with its own basis. No company or contact is exposed.
  **Code Inspected, Test Verified, existing leak suite regression.**
- **Consolidated reports/decisions.** This report and OD-24 in
  `docs/IRX-OWNER-DECISIONS.md` record the directive, decisions and remaining
  owner approvals.

## 2. Documented only (no new execution claimed)

- **Global Intelligence as one coordinated capability** is documented as a
  composition of the existing/new modules and their shared registry records; it
  is not a new separate database or a new duplicate module. The existing
  discovery/acquisition/matching/catalogue modules remain the discovery and
  matching engines; this phase adds the product registry, demand desk, outreach,
  referrals and opportunity view where the gap was actual.
- **External channel activation** for email/Telegram/WhatsApp/Instagram/website
  forms is documented as connectable through existing outbox/channel
  configuration. No external message was sent and no paid provider was
  activated.
- **AI/automated workflow boundary:** no external model was called; existing
  assistant/AI policy is unchanged. Discovery product linking runs by rules, not
  by a model call.
- **Production readiness** remains documented from the prior baseline; this
  phase did not perform a production deployment or production migration.

## 3. Missing or defective before this phase, and what was done

- *Defective:* `store.companyView()` returned a company's identity view to any
  `party:read` account by id without checking the caller's relationship.
  **Fixed** with a relationship check (linked account/party or own visible case
  or deal) and a 403 otherwise.
- *Defective:* `acquisition.list()` returned all leads to any `party:read` role
  (including sales/representative accounts), with only public contact hidden.
  **Fixed** to return only leads the account registered/entered; reviews and
  activities scoped likewise; owner/manager retain the whole register.
- *Missing:* explicit, scoped, auditable contact disclosure. The staged ladder
  deliberately excluded party contact fields. **Added** as a separate explicit
  contact-release record with owner/manager authorization, recipient scoping,
  meta persistence and audit line.
- *Missing:* canonical product identity and supplier offering separation; product
  discovery was free text in several places. **Added** product registry and
  wired it into discovery/promotion/supplier registration/party verification/
  supplier-file approval.
- *Missing:* global public demand intelligence separated from private cases.
  **Added** demandintel module and internal endpoint.
- *Missing:* coordinated partner communication with cross-channel duplicate
  prevention and response handling. **Added** outreach module and route.
- *Missing:* logistics referral commission/eligibility/receipt tracking under
  the introducer-only model. **Added** referrals module and route.
- *Missing:* one central opportunity view over durable records. **Added**
  read-only derived view and route.
- *Gap remaining / not claimed as completed:* full multilingual translation
  beyond prepared English/Persian templates; actual delivery on email/Telegram/
  WhatsApp/Instagram requires owner's channel credentials and approval; real
  provider contracts and real receipts require owner action; production
  operational preflight/deployment remains owner-gated. No unapproved company
  identity is exposed, but the existing `acquisition.check` duplicate-check
  response still reports a duplicate match to a caller with `party:read` as part
  of its dedupe function; this is intentionally documented rather than silently
  widening it.

## 4. Implemented this phase (code, module by module)

- `server/products.js` — canonical product, offerings, claims, review,
  confidence matching, public projection, internal supply lookup.
- `server/demandintel.js` — public demand records, ranking, market suitability,
  internal supply candidates.
- `server/outreach.js` — partner identity check, cross-channel duplicate guard,
  bilingual preparation, channel availability, outbox hand-off, response
  classification/FAQ/escalation, follow-ups, registration/confirmation.
- `server/referrals.js` — provider/customer/case validation, commission basis
  arithmetic in minor units, eligibility, receipt caps/duplicates, cancellation.
- `server/opportunity.js` — derived central opportunity view with separated
  supplier/provider financial records and conservative outcome classification.
- `server/store.js` — module context builders, product workflow syncing, new
  store methods, company-view scoping fix, contact-release wrappers, audit
  memory forwarding.
- `server/disclosure.js` — explicit contact-release records, recipient
  visibility, persistence and audit; ordinary staged disclosure unchanged.
- `server/acquisition.js` — scoped lead/review/activity listing for non-
  `records:all` roles.
- `server/index.js` — routes `/api/products`, `/api/public/products`,
  `/api/demand-intel`, `/api/outreach`, `/api/referrals`, `/api/opportunity`,
  plus `contact-release` handling on `/api/disclosure`.
- `server/rbac.js` — route-permission table entries for the new routes.
- `server/reveal.js`, `server/showcase.js` — public supplier count basis label
  in the listing allow-list and showcase projection.
- Tests/CI: `tools/architecture-test.js`, `tools/architecture-pg-test.js` and
  two CI steps in `.github/workflows/ci.yml`.
- Docs: `docs/IRX-OWNER-DECISIONS.md` (OD-24), this report.

## 5. Files and database changes

- No new SQL migration or physical table was introduced. New durable records use
  the existing `meta` key/value table and existing `audit_event` table through
  `db.writeMetaAudited` / `db.readMeta` / `db.claimMeta`, under these prefixes:
  - `irx:product:<id>`
  - `irx:offering:<id>`
  - `irx:productreview:<id>`
  - `irx:productclaim:<hash>`
  - `irx:prodofferhold:<key>` (claim row only; not an active lock on success)
  - `irx:demandintel:<id>`
  - `irx:outreach:<id>`
  - `irx:outreachfaq` (approved FAQ list)
  - `irx:referral:<id>`
  - `irx:contactrelease:<id>`
- Database constraints used: `meta` primary key for product/offer claims; audit
  rows written in the same transaction as each record; no production schema
  change and no production migration executed.
- No existing table columns were changed. No secrets, credentials, `.env`
  values or external service settings were added.

## 6. Tests and results

New tests:

- `tools/architecture-test.js` — module-level and memory HTTP suite:
  - product discovery remains AI-discovered; supplier registration matches one
    canonical product; multiple suppliers/offerings stay separate; scoped
    supplier view hides competitors; public view has counts/basis and no brand
    or contact; probable match opens 202 review; manager reject separates a
    product; category conflict caps confidence; review decision restricted to
    owner/manager; source history preserved.
  - demand records require source/evidence/quality/publication; sales cannot
    write; ranking reasons and scores reflect quality/freshness/relevance/
    market; closed market excluded unless included; supply candidates join
    internal records; no private case ids/contacts in output.
  - outreach prepared bilingual; duplicate across channels refused; unconfigured
    channel stays prepared; configured channel plan; mark queued through
    outbox; no double queue; question classification and escalation; approved
    FAQ answer; registration/confirmation dates; sales contact masking and
    owner-only touch.
  - referrals percentage/fixed commission math; eligibility before receipt;
    receipts cap/duplicate/cancel rules; disclosure requirement and held
    disclosure; owner/manager-only creation.
  - opportunity view separates two suppliers, offers, deals and ledgers;
    match/introduction not transaction; closed-deal transaction; ledger-only
    receipts; no contact/bank/private message detail; referral scope.
  - HTTP server (memory preview): unrelated company 360 is 403; linked company
    view contact withheld; acquisition list scoped; public contact hidden from
    sales; explicit contact release owner-only, recipient-readable, other
    account/subject refused; outreach invitation creates no release; public
    product endpoint matches product and hides company/contact; supplier file
    approval confirms offering and labels showcase count; private RFQ excluded
    from demand desk; referrals/opportunity role boundaries.
- `tools/architecture-pg-test.js` — disposable PostgreSQL suite: writes product
  + offering, demand, outreach, explicit contact release, provider + referral +
  eligibility + receipt, stops and restarts the server on the same database,
  reads every record back through the API, and counts `meta` rows and
  `audit_event` actions in PostgreSQL.
- CI execution: the architecture memory suite reported 54 checks passed, the
  disposable PostgreSQL persistence suite passed, and the existing Stage A /
  Stage B suites ran in the same branch CI. The final CI check for the last
  commit of this phase is the branch check and the final delivery message. One
  prior CI run exposed a pre-existing flaky 2-byte random suffix collision in
  `server/watchlist.js` and `server/expenses.js` (two entries overwrote one
  another in unrelated watch-list/expense tests); both id generators now use a
  3-byte suffix, preserving the id format and removing that flake. This file
  does not claim a passing result before the final CI run reports it.

Regression: existing Stage A suites, Stage B PostgreSQL suites, leak test and
browser suites remain part of the same CI run; any failure found there is
addressed on `stage-b/verify` rather than waived.

## 7. Security and disclosure evidence

- **Direct API / alternate endpoint audit performed by code inspection and
  tests:** `/api/company?id=`, `/api/acquisition` list, `/api/parties` list,
  `/api/disclosure` mark/release/read and contact-release, `/api/public/products`,
  `/api/public/showcase`, `/api/public/provider`, `/api/demand`, `/api/messages`,
  `/api/inbox`, `/api/report` (uses scoped document), `/api/audit`,
  `/api/opportunity`, `/api/referrals`, `/api/outreach`. Existing scoped-document
  behavior remains the baseline.
- **Contact release is explicit and scoped:** only owner/manager creates it;
  named subject party and recipient party must exist; allow-listed fields only
  (`name`, `email`, `phone`, `website`); values are snapshotted; recipient is
  one party (plus optional linked account); read is allowed to that recipient
  and to owner/manager/compliance; another account or the subject gets 403 and
  no field value. Persisted under `irx:contactrelease:` and audited as
  `contact.release`.
- **No automatic authorization:** discovery, product matching/registration,
  lead promotion, outreach preparation/sending, referral creation and supplier
  approval do not create a contact release.
- **Public surfaces:** public product projection includes no supplier/company
  name or contact; public showcase cards keep the existing redaction/brand
  stripping and now label supplier count basis; public provider profile remains
  contact-free; public supplier registration response returns only code/product/
  country/status and non-private registry ids.
- **Scoped company view / acquisition register:** unrelated 360 requests return
  403 with no record; sales sees only own leads and no `contactPublic`; owner/
  manager retain full registry view.
- **Representation and financial separation:** opportunity view returns no
  contact detail; suppliers/providers have separate offers/deals/ledgers; referral
  receipts are separate from deal collection ledgers; open opportunities are not
  reported as completed transactions.
- **Honest gaps:** a database owner/manager/compliance account can read every
  release by design; production operator controls, TLS, secrets and real channel
  delivery are owner/deployment responsibilities, not verified here.

## 8. Deduplication evidence

- Product identity is keyed by canonical normalized name/category and aliases;
  exact normalized match joins with confidence 1; fuzzy match uses token
  Jaccard; category mismatch caps at 0.6 and always goes to review; likely
  probable match returns 202 and stores a review without creating a second
  product; owner/manager reject creates a separate product only on decision;
  approve links the supplier offering to the chosen canonical product.
- Multiple supplier offerings on one product are distinct records keyed by
  product id + supplier key; each keeps its own specs, MOQ, unit, levels,
  certificates, confirmation/date and source. `viewProduct` filters offerings
  for scoped accounts so one supplier does not see another supplier's identity.
- DB-level `meta` primary-key claims (`productclaim` / offering claim rows)
  prevent two simultaneous registrations of one product/supplier offering; the
  existing company registry claims remain the company identity dedupe.
- Source history: supplier registration matching a discovered product preserves
  the original `origin` and appends/saves offering history; product source array
  remains intact.
- Tests cover exact match, probable review, reject-separation, category conflict,
  two suppliers one product, duplicate claim behavior in concurrency-safe code,
  and public counts. The disposable PostgreSQL test verifies the persisted
  product and single confirmed offering after restart.

## 9. Remaining owner decisions

1. **Deployment / publish approval:** whether to merge `stage-b/verify` to
   `main`, deploy to Render/Neon, run production migrations/preflight, or publish
   the preview/live site. None performed here.
2. **External channel activation:** approval and credentials for SMTP email,
   Telegram, WhatsApp, Instagram and any website-form endpoint; approval to send
   real partner messages, plus approved FAQ content and sender identity.
3. **Commercial policies:** approval of any pricing/commission change beyond the
   existing approved rules; whether to activate payments, subscriptions, paid AI
   or paid data services (all remain off).
4. **Provider/partner legal terms:** approval of referral agreement wording,
   commission rates per provider, real provider contracts and any real receipt
   recording.
5. **Data governance:** retention/erasure policy for discovered company records,
   outreach/consent records and contact releases, and whether compliance should
   also be allowed to create (not only read) contact releases.
6. **Dedupe sensitivity tuning:** owner/manager acceptance of the current
   confidence thresholds (auto ≥ 0.9, probable ≥ 0.45, category-conflict cap
   0.6) after reviewing real candidates.

## 10. Readiness statement

**Technical readiness (Code Inspected + Test Verified + Persistence Verified on
disposable PostgreSQL, subject to final CI confirmation):** the requested
approved architecture gaps are implemented as lean modules over the existing
registry/store, without a second truth or a production migration. The memory
HTTP and module suite and the disposable PostgreSQL restart suite are the
execution evidence for this phase. Existing baseline features and CI suites are
preserved and run in the same branch CI.

**Not claimed:** Production Verified, Browser Verified for this phase's new
routes, live external messaging, live payment/subscription, live deployment.
Remaining owner decisions in §9 gate deployment, real channel activation and
commercial commitments.
