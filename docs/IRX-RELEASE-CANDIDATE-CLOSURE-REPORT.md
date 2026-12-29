# IRX — RELEASE CANDIDATE CLOSURE REPORT

Date: 2026-12-29
Branch: `stage-b/verify`
Baseline of this follow-up: `d929d09`
Implementation commit verified by CI: `247c790`
CI: job `162633610237` passed in 4m 22s (all CI steps, including Stage A/B,
architecture memory suite, disposable PostgreSQL persistence suite, leak test
and real Chrome browser suite).
This report and OD-25 are committed after `247c790` as documentation only.

Scope constraints preserved: no merge to `main`, no deployment, no production
migration, no real secret, no production or customer data, no real message on
any channel, no payment/subscription/paid AI, no publish/deploy. `../irx`, the
mother PDF, `stage-a-package/` and the preserved untracked handover were left
untouched. All test data is synthetic.

Evidence labels below are used strictly: **Code Inspected**, **Test Verified**
(memory module / HTTP suites), **Persistence Verified** (disposable PostgreSQL
in CI only), **Browser Verified** (real Chrome phone and desktop sizes),
**Owner Required** (a decision only the owner can make). Disposable PostgreSQL
is not a production claim.

## 1. Final commit and CI

- Baseline entering this directive: `d929d09`.
- Implementation and tests: `247c790` — "Redact scoped registry checks and
  complete the product-to-opportunity flow connections".
- CI run for `247c790`: job `162633610237` **passed** in 4m 22s. It ran the
  existing Stage A suites (`selftest`, `store-test`, `http-test`,
  `stage-a-gap-test`), the new `architecture-test`, the off-line/outbox/outage
  suites, zero-budget local path, disposable PostgreSQL Stage B suites,
  `architecture-pg-test`, and the real Chrome `browser-test` at phone 430x932
  and desktop 1280x800.
- Documentation-only follow-up commit contains this report and OD-25; it adds no
  runtime change. The verified code state is `247c790`.

## 2. `acquisition.check` leak fix and proof

**What was wrong (Code Inspected, Test Verified before fix):**
`acquisition.check` called `registry.classify` over every party and lead and
returned `state`, `reasons`, `definite`, `probable` and `matched` (including the
matched record's internal id, company name, kind and registeredBy) to any role
holding `party:read` / `records:write`. A sales account could therefore type a
company name and learn whether it existed and with which internal record it
matched. The same matched details also escaped through `acquisition.discover`
(409/202), `parties.create` (409/202) and `parties.check`.

**What changed:**
- `server/acquisition.js`:
  - Only roles with `records:all` (or internal `system`) receive registry match
    detail. Every other caller receives one fixed redacted answer:
    `{ok:true, storage, detailed:false, redacted:true, note}` — no `state`, no
    `matched`, no `reasons`, no `definite/probable`, no echo of the queried name.
    The existing-vs-new answers are byte-for-byte identical for a scoped caller.
  - Scoped `acquisition.discover` duplicate refusal returns a generic 409
    (`duplicate:true, redacted:true`) with no state/reason/matched id/company.
  - Scoped probable discovery returns only a redacted review reference
    (`id`, `kind`, `status`, `at`, `decidedAt`), no matched company, reasons,
    candidate data or audit payload.
  - Scoped `acquisition.list` maps reviews through the same redacted view.
  - Scoped lead actions (`move`, promotion in store, activity target in store)
    are limited to leads/companies in that account's relationship; an unknown
    or unrelated id returns the same 404 shape.
- `server/parties.js`:
  - `parties.check` returns the fixed redacted check for non-`records:all`
    roles; authorized roles still receive the full `registry.classify` answer.
  - Non-full duplicate/probable `parties.create` responses omit matched ids,
    company names, reasons, candidate data and audit payload; a redacted review
    retains only the reference needed to complete registration.
  - `fromLead` mismatch/promoted errors no longer expose another lead's company
    or party id to a scoped account.
- `server/store.js`:
  - Product-registry ids/review ids returned by acquisition/party product
    syncing are redacted for non-`records:all` accounts; the public supplier
    registration response no longer returns internal product/review ids.
  - Non-full outreach preparation receives only parties visible to the account
    and leads it registered, so an arbitrary id cannot be used to read another
    party's name.
  - Non-full acquisition activity requires the target company to be visible
    through `parties.sees`.
- Logs/errors/side responses (Code Inspected): `refuses` logs only permission
  and path (never body/query values); `sendJSON` adds only a request reference
  on errors; no new log line prints a company name or matched record; new
  redacted error strings contain no internal id or matched company name.
  `acquisition.discover` review ownership now uses the account id rather than a
  display name.

**Proof added (Test Verified, Browser Verified):**
- Memory HTTP (`tools/architecture-test.js`):
  - owner `acquisition.check` existing vs new -> `detailed:true`, `state`
    `definite` / `new`, matched id/company present for owner;
  - scoped sales `acquisition.check` existing vs new -> both HTTP 200, identical
    JSON bodies, `detailed:false`, `redacted:true`, no `state/matched/reasons`,
    no company name, no internal id, no contact email;
  - scoped `parties.check` redacted; owner `parties.check` detailed;
  - scoped `acquisition.discover` duplicate 409 and probable 202 contain no
    matched id/company/reason/state;
  - scoped `parties.create` duplicate 409 and probable 202 contain no matched
    id/company/reason/candidate and the review still carries `id/status`.
- Real Chrome (`tools/browser-test.js`, phone and desktop): a signed-in sales
  account calls `acquisition.check` for an existing company and a nonexistent
  company from the portal page; both 200 and identical redacted bodies, no
  company/contact/id in the answer; owner calls the same route and receives the
  named match.
- Existing Stage A/B suites still pass (CI job above).

## 3. Nine-step coordinated flow — actual status

The flow is executable through real routes; the missing technical connections
were completed only where a step actually needed them (no new module and no
parallel service). Status is **Test Verified** in memory HTTP and **Persistence
Verified** on disposable PostgreSQL where stated.

1. **Product discovery and initial record — CONNECTED.**
   `POST /api/products {action:"discover"}` creates one canonical product with
   source/evidence and `ai_discovered` origin. Acquisition discovery also calls
   `products.discover` for the lead's product fields, preserving the source and
   matching an existing canonical product instead of duplicating it.
   *Evidence:* architecture module + HTTP flow tests; PG product/origin readback.
2. **Related demand and supplier lead discovery — CONNECTED.**
   `POST /api/demand-intel {action:"add"}` records public demand with source,
   evidence, quality and publication day; `POST /api/acquisition
   {action:"discover"}` records the supplier lead and its product match.
   *Evidence:* architecture module + HTTP flow step 1/2 assertions; PG demand
   readback.
3. **Match demand to products and existing offerings — CONNECTED.**
   Demand ranking matches canonical products and now reads a read-only offering
   index (`products.offeringIndex()` added and wired into
   `store.demandIntelRead`); `demandintel.candidateSupply` returns both matched
   products/suppliers and matched offerings (`offeringId`, `productId`,
   `partyId`, `supplierName`, `state`, `confirmed`, MOQ/unit/levels) with no
   contact detail. Before registration it matches the canonical product; after
   registration/confirmation the same route shows the confirmed offering and
   supplier. *Evidence:* architecture module offering-index test, HTTP flow
   steps 3/3b, PG demand ranked readback after restart.
4. **Dedicated invitation for the suitable supplier — CONNECTED.**
   `POST /api/outreach {action:"prepare"}` prepares English/Persian messages for
   an existing company or lead, with product/purpose and an optional
   `registrationLink` now included in both message bodies; duplicate
   partner+purpose+template across channels is refused; unconfigured channel
   stays prepared; no external send. *Evidence:* architecture module and HTTP
   flow step 4.
5. **Supplier registration or claim of the prior record — CONNECTED.**
   A supplier account linked to the promoted supplier company (`partyId` from
   the owner's invitation) can call `POST /api/products {action:"register"}`
   under `records:own`; the route gate now accepts `records:write` or
   `records:own`. The supplier's offering is forced to `registered` /
   `confirmed:false` (it cannot self-confirm), linked to its `partyId`, and the
   owner later confirms it. *Evidence:* HTTP flow steps 5/6; PG party + offering
   link readback.
6. **Link supplier to existing product with an independent offering — CONNECTED.**
   The same call matches the existing canonical product (no second product),
   creates/updates one offering keyed by product + supplier party, keeps its own
   specs/MOQ/unit, and preserves the original discovery/source history. *Evidence:*
   architecture module dedupe tests and HTTP flow product count/offering checks;
   PG single-product offering readback.
7. **Product/offering review and confirmation — CONNECTED.**
   Owner/manager confirms via `POST /api/parties {action:"product",
   status:"verified"}` for the supplier company; the store sync confirms the
   supplier offering (`supplier_confirmed`, confirmation timestamp) and the
   product status becomes confirmed. Supplier and public projections remain
   scoped/allow-listed. *Evidence:* HTTP flow step 7/7b, architecture suite,
   PG confirmed offering after restart.
8. **Trade opportunity formed and shown in the central view — CONNECTED.**
   The owner opens a case, adds the supplier and records its offer through
   existing `/api/requests`; `GET /api/opportunity?caseId=` returns the single
   central view with the canonical product id, separate supplier row/offer,
   outcome `negotiated` and `completedTransaction:false` (not a transaction
   until closed). *Evidence:* HTTP flow step 8; PG opportunity readback after
   restart with supplier/offer and no contact fields.
9. **Introduction only after explicit owner authorization — CONNECTED.**
   Before owner action, supplier and buyer contact-release lists are empty, the
   request has no disclosure, and the supplier cannot read the buyer company
   (403); product match, registration, verification and invitation created none.
   The owner then creates explicit `contact-release` for the named recipient and
   only the named field (`email`), and records a request disclosure
   (`disclosure.mark`, allow-listed `product`/`qty`). Only the named recipient
   reads the released field; the subject and another account receive 403/no
   value; both actions appear on the memory audit trail and persist/audit in
   PostgreSQL for contact release. *Evidence:* HTTP flow step 9 setup/release/
   audit; architecture security tests; PG contact-release readback.
   **Principle evidenced: NO OWNER APPROVAL = NO DISCLOSURE = NO DIRECT CONTACT.**

## 4. Security, browser and persistence results

- **Security / confidentiality (Test Verified, Browser Verified, Code Inspected):**
  - No contact/identity from match or registration alone: product, demand,
    outreach and opportunity outputs contain no contact; contact release lists
    are empty until explicit owner action.
  - No direct-contact authorization from invitation/reply/confirmation:
    outreach response/confirmation and product confirmation create no contact
    release; verified in HTTP flow and module suites.
  - Field/recipient/scope authorization: contact release stores allow-listed
    fields only, returns only named fields (`email` only in flow; phone absent),
    only recipient reads (subject/outsider 403); request disclosure returns only
    named fields and no `buyerMessage`.
  - Id/role/path tampering: unrelated scoped company 360 is 403 with no identity;
    scoped acquisition list shows own leads only; product list hides competitor
    offerings/history for scoped supplier; public product/showcase has no
    company/contact; scoped internal demand/opportunity/referral routes are 403
    for sales; admin/partner visibility follows `records:all`.
  - Auditability: contact release and disclosure mark are on the memory audit
    trail in the flow test; on PostgreSQL the `meta` rows and `audit_event`
    actions are counted after restart (product discovery/confirmation, demand,
    outreach, contact release, referral create/eligibility/receipt).
- **Browser (Browser Verified, real Chrome phone 430x932 and desktop 1280x800):**
  `tools/browser-test.js` now drives signed-in browser sessions against the
  existing company/portal pages and calls the new routes with same-origin fetch:
  scoped sales gets identical redacted `acquisition.check` answers, 403 on
  unrelated company/demand/opportunity/referrals, no other supplier identity in
  `/api/products`, and a public `/api/public/products` answer with no supplier
  name/email; owner gets the named match and 200 from products, demand desk,
  outreach, referrals and opportunity. No unexpected console error; no
  horizontal-overflow/layout regression in existing pages.
- **Persistence (Persistence Verified; disposable PostgreSQL only):**
  `tools/architecture-pg-test.js` runs migrations 001–005 on a fresh disposable
  database, writes product + linked supplier offering + demand + outreach +
  explicit contact release + provider/referral/eligibility/receipt + request/
  supplier/offer through the real API, kills and restarts the server, and reads
  back: product with original AI origin/source and confirmed offering party
  link, ranked demand with persisted confirmed offering, outreach, contact
  release fields, referral expected/received receipt, and central opportunity
  with canonical product/supplier/offer and `outcome:"negotiated"`/
  `completedTransaction:false`; `meta` rows and `audit_event` actions are
  counted in PostgreSQL. No production database was touched.
- **Existing suites preserved:** Stage A (`selftest` 1944 checks, `store-test`,
  `http-test` 1212 checks, `stage-a-gap` 15 checks) and all Stage B PostgreSQL/
  backup/MFA/pilot-flow/browser suites passed in the same CI job. No test was
  weakened to make CI green; one prior flaky 2-byte id collision in unrelated
  watchlist/expense tests was hardened earlier with a 3-byte random suffix.

## 5. Implemented versus documented-only

**Implemented and executable now (Code Inspected + Test Verified; Persistence
Verified where PostgreSQL is noted; Browser Verified for route/access paths):**
- Canonical product registry, supplier offerings, confidence matching/review,
  source history preservation, public allow-list and labelled supplier counts.
- Global demand desk with source/freshness/relevance/market ranking and internal
  supply/offering matching, separate from private customer inquiries.
- Partner communication preparation with bilingual messages, cross-channel
  duplicate prevention, channel configuration check, outbox hand-off plan,
  response classification/FAQ/escalation, follow-up, registration/confirmation
  tracking, scoped visibility and contact masking.
- Logistics referral records with percent/fixed commission arithmetic in minor
  units, eligibility, receipt caps/duplicates, cancellation, disclosure guard.
- Central read-only opportunity view with separated suppliers/providers/finance
  and conservative transaction outcome.
- Explicit scoped contact-release and request disclosure control with audit;
  scoped registry check redaction and related path hardening.
- Read-only offering index wired into demand matching; supplier self-service
  offering registration under its linked party; owner/manager confirmation flow;
  registration link in outreach message.

**Documented only / not activated (no runtime claim):**
- Email, Telegram, WhatsApp, Instagram or website-form external delivery:
  integrations remain activatable; no real message was sent, channel credentials
  are unset in tests.
- Paid AI/data services, payments, subscriptions, real provider contracts,
  production deployment/Render/Neon migration and public publish: untouched,
  owner-gated.
- No new dedicated UI dashboard was added for the new routes (per no duplicate
  dashboards constraint); browser verification exercises the routes from
  existing pages. If owner wants visible pages for these modules, that is a
  separate scope decision.

## 6. Remaining defects and owner-only decisions

**Known limitations / remaining defects (not hidden):**
- `acquisition.check` is intentionally non-informative for scoped sales now;
  a sales account cannot learn whether a company exists before registering. If
  sales must see scoped duplicate feedback, the owner should approve a scoped
  check policy (e.g., only against its own linked records) rather than exposing
  the central registry.
- Non-full sales `acquisition.activity` and lead promotion/review are limited
  to their own leads / visible companies; this is a behavior tightening for
  Zero-Exposure and should be accepted or adjusted by the owner if a broader
  representative workflow is desired.
- Public supplier registration still returns only a redacted product match
  indicator; there is no company/contact exposure, but matching is string/rule
  based, not a guarantee of legal identity.
- External delivery and real registration confirmation onboarding still require
  configured channels and owner operational process.
- No production/browser UI or production migration has been executed.

**Owner Required decisions:**
1. Approval to merge to `main`, deploy to Render/Neon, run production
   migrations/preflight and publish the site.
2. Approval and credentials for real external channels (SMTP, Telegram, WhatsApp,
   Instagram, website forms) and approval to send real partner messages.
3. Approval of any commercial activation: payments, subscriptions, paid AI/data
   services; provider referral rates/agreements and legal wording.
4. Data governance: retention/erasure rules for discovered companies, outreach,
   consent and contact-release records; whether compliance may create (not only
   read) contact releases.
5. Confidence threshold acceptance (auto ≥ 0.9, probable ≥ 0.45, category
   conflict cap 0.6) after reviewing real candidates; and whether the tighter
   scoped sales check/activity behavior above is desired.
6. Any visible UI pages/dashboards for the new modules, if wanted, without
   duplicating existing dashboards.

## 7. Readiness statement

**Ready for owner review of the release candidate on `stage-b/verify` at
`247c790`:** Code Inspected, Test Verified (module + HTTP), Persistence Verified
on a disposable PostgreSQL run (including restart readback), and Browser
Verified in real Chrome at phone and desktop for the main new routes and access
control. Existing Stage A/B tests remain green. The approved nine-step flow is
executable through existing routes and the newly completed narrow connections;
no architecture rewrite or duplicate service was introduced.

**Not claimed:** Production Verified, real channel delivery, live payment/
subscription, deployed public site, or completion of owner-only commercial/
governance decisions. No merge, deployment, production migration, real message,
secret activation, payment or publish was performed in this phase.
