# IRX — RELEASE CANDIDATE OPERATIONS CLOSURE REPORT

Date: 2026-12-29
Branch: `stage-b/verify`
Baseline of this phase: `b9fb59f`
Implementation commit verified in CI: `1c9e8ed` (with the main changes in `9b78b29`)
CI: job `162794717955` passed in 4m 21s (all CI steps, including Stage A suites,
architecture suite, disposable PostgreSQL persistence and backup/restore suites,
real Chrome and Firefox browser suites).
This report, OD-26 and the updated operations runbook are committed after `1c9e8ed` as
documentation only.

Scope constraints preserved: no merge to `main`, no deployment, no production migration,
no real secret, no production or customer data, no real message on any channel, no
payment/subscription/paid AI, no public publish. `../irx`, the mother PDF,
`stage-a-package/` and the preserved untracked handover were left untouched. All test
data is synthetic.

Evidence labels used strictly: **Code Inspected**, **Test Verified** (module/HTTP suites),
**Persistence Verified** (disposable PostgreSQL in CI only), **Browser Verified** (real
Chrome and Firefox in CI, phone and desktop), **Production Verified** (not claimed), and
**Owner Required** (a decision only the owner can make).

## 1. Completed in this phase and commits

- `9b78b29` — "Close remaining disclosure, confirmation and concurrency gaps":
  - Zero-Exposure and role boundaries:
    - `acquisition.stale` is no longer an alternate path for a scoped sales account to
      list other parties' leads; it requires `records:all`. `sourcesList` statistics are
      computed only over rows the caller may see.
    - `companyView` returns the same 403 for an unknown and an unrelated company to a
      scoped account, so an id cannot be used as an existence oracle.
    - `outreach.list` is limited to internal readers (owner, manager, trade, sales,
      compliance, auditor); a partner/supplier account no longer reads the internal
      register. Scoped sales views mask partner email/phone/website/domain, message
      recipient addresses (`to`) and stored invitation tokens. The partner target
      company can no longer mutate an outreach record merely because its company id is
      the partner. `outreachSend` returns a withheld recipient to roles that may not see
      contact details while still handing the real address to the outbox internally.
    - Offerings and product reviews expose `privateContact` only to owner, manager and
      compliance (same rule as party contacts), and internal `by` account ids are removed
      from scoped product/offering/review history.
    - Demand desk `POST /api/demand-intel {action:"list"}` now enforces `records:all`
      (closing the POST bypass of the GET gate).
    - Public showcase redacts email, phone, link, handle and brand from every public
      field (not only description), including `publicAlias`, product, category and MOQ.
    - A contact release naming one `recipientAccountId` is readable only by that account
      (owner/manager/compliance oversight aside); a company-level release without a named
      account remains readable by accounts linked to that recipient company. Recipient
      views hide other accounts/the author/history.
  - Product registry and business policy:
    - Confirmation is explicit: an offering registered without `confirmed:true` is
      `registered`, not `supplier_confirmed`.
    - Only owner/manager can confirm through `/api/products`; supplier/sales/trade/finance
      registrations are forced to unconfirmed registered offerings (with a preserve flag
      for an unchanged supplier resubmission), while owner/manager confirmation through
      party product verification/review still works.
    - A supplier resubmitting an unchanged confirmed offering keeps confirmation; changed
      specs/MOQ/unit/levels/certificates downgrade it to registered for owner
      re-confirmation. Rejecting a company's product releases its confirmed offering.
    - Registering against an explicit `productId` must match the named product (or the
      id must be used without a conflicting name); category conflicts require matching or
      review instead of bypassing deduplication.
    - Product create/register/review claim handling no longer deletes another concurrent
      request's claim on failure; memory claims are released on failure.
  - Data integrity and dedup:
    - Duplicate public demand from the same source/title/product/country/date is refused
      (409 with existing id) and the path is returned in demand views; suspended/rejected
      suppliers are excluded from demand supply candidates.
    - Referrals: duplicate provider+customer+opportunity+service introduction refused;
      zero-rounded percentage commission refused; customer name derived from the central
      registry party; explicit contact-release id accepted as a disclosure record;
      receipt list cap raised to 500 with refusal instead of silent overwrite.
    - Opportunity outcome: closed deal or closed case with result `completed` is a
      transaction; closed lost/cancelled cases are `lost`, not transaction; held/rejected
      disclosures are not counted as introductions; explicit owner contact releases appear
      as `ownerAuthorizations` (without contact values) and count as an introduction;
      negotiation requires offers/negotiation/deals, not a mere supplier invitation.
  - Concurrency and operational integrity:
    - Store module mutations (products, demand, outreach, referrals) are serialized
      through the existing `serializeWrite` queue; the outbox send path was split into
      `sendNow`/`send` so nested serialization cannot deadlock.
    - Backup/restore proof now includes a sample `irx:product:` meta key across restore.
- `1c9e8ed` — architecture suite variable-name fix after the first CI run (no runtime
  change).

## 2. Tests and results

CI job **`162794717955` passed** on `1c9e8ed` (4m 21s), including:
- Stage A: `tools/selftest.js` (1944 checks), `tools/store-test.js`,
  `tools/http-test.js` (1212 checks), `tools/stage-a-gap-test.js` (15 checks), plus the
  async self-test gate, outbox, offline, local operating path, secret scan, site,
  publish allowlist, migration, matrix and environment inventory checks.
- `tools/architecture-test.js` with the added module/HTTP checks:
  - product confirmation policy, `productId` mismatch refusal, supplier resubmission
    preserving/reconfirming confirmation, offering contact privacy;
  - demand duplicate refusal, path view, suspended supplier exclusion;
  - outreach sales contact masking, supplier read refusal, close/reopen duplicate rule;
  - referral duplicate/zero/contact-release/disclosure rules;
  - opportunity lost/completed outcomes, held disclosure not introduction, owner
    authorization shown/counting as introduction, showcase field redaction;
  - HTTP: unknown vs unrelated company refusal, stale-registry scope refusal, supplier
    self-registration cannot self-confirm, scoped sales outreach contact masking,
    supplier outreach register 403, concurrent cross-channel outreach dedupe, demand POST
    list 403, explicit account-scoped contact release, duplicate flow demand, plus the
    existing nine-step flow and acquisition/party check redaction tests.
- Disposable PostgreSQL suites: `tools/local-test.js`, `tools/stage-b-pg-test.js`,
  `tools/backup-pg-test.js` (including the new product meta key restore check),
  `tools/mfa-vault-pg-test.js`, `tools/stage-b-pg-flow-test.js`,
  `tools/architecture-pg-test.js` (including `ownerAuthorizations` after restart).
- Real browser suites: Chrome (`tools/browser-test.js`, phone 430x932 and desktop
  1280x800, with the new demand POST-list and stale-registry 403 checks) and Firefox
  (`tools/firefox-test.js`).

No test was weakened to make CI pass.

## 3. Capabilities actually usable now

- Product discovery, canonical product/offering separation, exact/fuzzy matching,
  owner/manager review, supplier self-registration linked to its own company, added
  offerings by multiple suppliers, public product list with labelled confirmed-supplier
  counts, rejection release and re-confirmation.
- Global public-demand desk: add with source/evidence/quality/date, duplicate refusal,
  ranking with written reasons, market open/closed handling, supply/offering matching
  against confirmed data, close with reason.
- Partner outreach: prepare bilingual message to a registry company or own lead, channel
  configuration check, queue plan through the existing outbox, response classification,
  approved FAQ answer or escalation, follow-up record, registration link/date,
  product/service confirmation and manual close; duplicate across channels prevented,
  including concurrent requests.
- Logistics referral records: owner/manager creation, percentage/fixed arithmetic in minor
  units, eligibility, actual receipt recording with cap/duplicate guards, cancellation and
  explicit disclosure-id validation; provider remains the party that prices/contracts/
  performs.
- Central opportunity view: one case joined with product, buyer, separated suppliers/offers/
  negotiations/deals/ledgers, logistics services/shipments/referrals, case disclosures and
  explicit owner authorizations; conservative outcome and no contact values.
- Explicit owner/manager contact releases with field/recipient/account scope, persistence,
  audit trail and recipient-only reads; matches, registrations, invitations and product
  confirmation create no automatic release.
- Scoped registry checks: full details only for roles with `records:all`; scoped sales
  receives identical redacted answers for existing/nonexistent companies; acquisition/party
  errors and side responses redacted.
- Existing Stage A/B features, representatives, services, contracts, documents, finance,
  collections, meetings and browser pages remain intact.

## 4. Limitations that remain

- No **Production Verified** claim: no deploy, no production database, no production
  migration, no production backup/restore run and no real channel delivery were executed.
- Email sending is not implemented in-process (and Render Free blocks SMTP ports); external
  channels (Telegram/WhatsApp/Instagram/email) remain activatable, not active. No real
  message was sent.
- No payment, subscription, paid AI or paid data service is active. No public numeric price
  is published.
- No dedicated UI/dashboard was added for the new modules (per the no-duplicate-dashboard
  constraint); they are usable through the JSON APIs and existing pages, with access
  control verified in the browser. A dedicated screen would be a product-scope decision.
- The program is a single long-lived Node process by design (Render Free one instance).
  In-process serialization protects concurrent HTTP writes; PostgreSQL meta claims protect
  the critical product/demand paths. Horizontal multi-instance scaling is not a current
  deployment model and would need a review of module transactions/locks.
- Scoped sales receives intentionally redacted acquisition checks (no existence/match
  signal); `stale` is reserved for roles that read every row. If sales should get scoped
  duplicate feedback, that is a policy decision.
- Contact visibility outside an explicit release follows the accepted narrow rule:
  owner/manager/compliance (with auditor/trade/finance kept out); direct party contact for
  ordinary roles is withheld.
- Legal retention/erasure periods, erasure automation for discovered/outreach/consent/contact
  release records, and whether compliance (not only owner/manager) may create contact
  releases remain owner policy decisions. Technical records are append-only/auditable and
  can be removed only by an explicit future operation.
- Backup/restore runbook is updated and tested on disposable PostgreSQL; a real Neon/Render
  recovery drill is still needed after owner approval.

## 5. Decisions that genuinely require the owner

1. Approval to merge `stage-b/verify` into `main`, deploy the Render service/Neon database,
   run production migrations and publish the public site.
2. Approval and credentials for real external channels (SMTP/email API, Telegram, WhatsApp,
   Instagram, website form) and approval to send real partner messages.
3. Approval of paid services/subscriptions/payment provider/paid AI/data source and any
   future domain or infrastructure upgrade; acceptance of free-tier limits.
4. Approval of commission rates, logistics provider referral terms/contracts, legal and
   privacy texts, retention/erasure periods, and whether compliance may create (not only
   read) contact releases.
5. Acceptance or revision of the implemented technical thresholds and access defaults:
   product auto-match `>= 0.9`, probable review `>= 0.45`, category-conflict cap `0.6`;
   sales redacted registry checks; `stale` and internal outreach register for internal
   roles; contact-bearing roles owner/manager/compliance.
6. Any owner decision on a dedicated visible UI for the new modules (currently API/existing
   pages only).

## 6. Cost and prerequisites for controlled operation

- Mandatory cash cost: **zero**. Prerequisites: Node 22, `npm ci` (lockfile present),
  PostgreSQL (local free or Neon Free), and the secret list in `docs/ENV-INVENTORY.md`:
  `DATABASE_URL`, owner credentials (`OWNER_PASSWORD` or hash + `OWNER_MFA_SECRET`),
  `SESSION_SECRET` (32+ chars), `IRX_MFA_KEY`, `BACKUP_SIGNING_KEY` (32+ chars); optional
  `DATABASE_URL_DEV` for a separate restore target.
- Free-tier limits: Render Free 750 instance-hours/month and spin-down after 15 minutes;
  Neon Free 100 CU-hours/month, 1 GB storage, 5 GB egress/month, scale-to-zero after 5
  minutes, one manual snapshot and six-hour instant restore, no scheduled backups, no SLA.
  Hitting Neon limits suspends compute until next month (data preserved); 1 GB blocks writes.
- Background tasks (outbox relay, optional Telegram poll) run only while the single process
  is awake; durable outbox rows wait in PostgreSQL. For a pilot, recommended zero-cost
  options are an always-on owner machine with local PostgreSQL, or Render Free + Neon Free
  accepting cold starts (optionally an owner-configured free periodic ping to keep warm).
  No paid scheduler, monitoring or email service is enabled.
- Operational guide: `docs/DISASTER-RECOVERY-RUNBOOK.md` (backup, restore, restart, health,
  logs/request ids, free-tier limits, external dependencies, future cost categories).
- Future cost triggers (only after owner approval): exceeding Render/Neon free limits,
  custom domain, paid SMTP/email API, WhatsApp/Instagram API, paid AI/data, payment
  processing fees, object storage for documents.

## 7. Readiness statement

**Ready for owner acceptance and a controlled launch on `stage-b/verify` at `1c9e8ed`:**
Code Inspected, Test Verified across Stage A/B and the architecture suite, Persistence
Verified on disposable PostgreSQL (including restart readback and signed backup/restore),
and Browser Verified in real Chrome and Firefox at phone and desktop sizes. Existing
features were preserved; no architecture rewrite or duplicate module was introduced.

**Not claimed:** Production Verified, real external messages, live payment/subscription,
deployed public site, or completion of owner-only commercial/legal/governance decisions.
No merge, deployment, production migration, real message, secret activation, payment or
public publish was performed in this phase.
