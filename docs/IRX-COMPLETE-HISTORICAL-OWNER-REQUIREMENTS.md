# IRX — COMPLETE HISTORICAL OWNER REQUIREMENTS (recovered inventory)

Single archive of every owner requirement recoverable in this session, with a unique id, its source,
its real state in the code, its evidence and what remains. Nothing is deleted: superseded or
conflicting items are kept and labelled. This file is the historical companion of
`docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md` (the current execution master) and
`docs/IRX-HANDOVER.md`.

## 0. Source access limitation (stated, not guessed)

**The chat's "Load older messages" is a screen control of the app, not a tool this session has.**
There is no tool here that reads or scrolls the conversation's older messages, so the owner's
earlier messages could not be re-read verbatim beyond what the conversation summary and the
project documents preserve. Recovery therefore rests on the project's own records of those
messages:

- `docs/IRX-50-ITEM-RECONCILIATION.md` — the owner's 50-section directive (items 1–44 with
  2.1/2.2), one row per item with the state at that time;
- `docs/IRX-MASTER-REQUIREMENTS-RECONCILIATION.md` — how the 61 rows + 10 rules = 71 were derived,
  and the 40 contradictions found across the older reports;
- `docs/IRX-MASTER-FEATURE-REGISTRY.md` (81 rows), `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md`,
  `docs/IRX-OWNER-ACTION-REGISTER.md` (OA-1…OA-14), `docs/IRX-AUTONOMOUS-WORK-LOG.md` (rounds 1–19),
  `docs/IRX-HANDOVER.md`, and the later owner directives recorded in
  `docs/IRX-MASTER-REQUIREMENTS-AND-EXECUTION.md`.

Any owner requirement that never reached one of these files is **not** in this list; it must be
named by the owner to be added. No item was invented and no item was dropped.

## 1. Totals (computed from the enumeration below, not preset)

**86 historical requirement lines**: H-01…H-54 (the 50-section directive) + H-R01…H-R10 (the ten
approved commercial rules) + H-D01…H-D22 (later owner directives).

| State (exactly one per line) | Count |
|---|---|
| Complete in code with test evidence (Build + Test Verified; **Runtime not verified**) | **24** |
| Implemented, untested | **1** |
| Implemented incomplete | **42** |
| Documented / claimed only | **0** |
| Not started | **14** |
| Blocked on a real dependency | **4** |
| Superseded by an explicit owner decision | **0** (older dashboards noted where relevant) |
| Needs an explicit owner decision / permission | **1** |
| **Total** | **86** |

Runtime Verified: **0 of 86**. Browser Verified: **0 of 86**. Every "complete" below means
"implementation + integration + tests that ran inside the Docker build"; none is a runtime claim.

## 2. H-01 … H-54 — the 50-section owner directive (from IRX-50-ITEM-RECONCILIATION)

Statuses updated to the code of this session where a module was built since that reconciliation.

| ID | Requirement (faithful) | State | Code / evidence | Remaining + acceptance |
|---|---|---|---|---|
| H-01 | Exhibition of products and offers | Incomplete | `showcase.js`, `/api/public/showcase` | country→city→category index; standards; special-offer entity |
| H-02 | Domestic and international market | Incomplete | request `path` (BUY-01) | path on supplier side; filter everywhere |
| H-03 | Smart supply–demand engine | **Complete** | `matching.js`, `/api/matching` (selftest+http) | link into offer flow; runtime |
| H-04 | Global AI marketing network | Not started | — | campaigns, targets, conversion |
| H-05 | Independent representatives | Incomplete | `reps.js`, reward engine | academy; deal-level reward record on registry |
| H-06 | Barter market | Not started | — | valuation, cash difference, multi-party |
| H-07 | Legal position and business model (terms) | Blocked | — | OA-11 legal text |
| H-08 | Delivery capability to destination (EXW→DDP) | Incomplete | `costing.INCLUDED_BY`; matching reads incoterms | supplier declaration at registration |
| H-09 | Full IRX commission | **Complete** | truth + ledger + invoices (tests) | runtime |
| H-10 | Customer trade tools | Incomplete | RFQ, compare, cost, assistant | contract draft, logistics, risk view |
| H-11 | Four trade paths (2.1) | **Complete** | `request.path`, `ensureCase`, public form (tests) | runtime |
| H-12 | Two-way exhibition (country-first, product-first) | Incomplete | `showcase.js` cards | index by country/city/category; product ids |
| H-13 | Special offers and featured places | Not started | — | start/end, capacity, approval, labelled paid place |
| H-14 | Ranking and display governance | Not started | — | review score, verification count, objection |
| H-15 | My listings and customer analytics | Incomplete | statuses; owner pages | draft→publish→archive; view/click/RFQ stats |
| H-16 | AI acquisition engine (discovered/reviewed/verified) | Incomplete | `acquisition.js`, `/api/acquisition` (lead lifecycle; source required) | automated discovery from permitted public sources; UI |
| H-17 | Missing product request (public RFQ) | **Complete** | `submitRFQ`, spec fields (tests) | runtime |
| H-18 | Supply and demand intelligence board | Incomplete | `market.js` price records | aggregate demand by country/month, confidence |
| H-19 | Central intelligence and governance (issue register) | Not started | — | issue register with evidence/severity/owner |
| H-20 | Global AI marketing network | Not started | — | (same as H-04, kept as listed) |
| H-21 | Advertising revenue centre | Not started | — | place, tariff, approval, invoice, stats |
| H-22 | Media and creative management | Incomplete | `documents.js` slice | library, quarantine, preview, access control UI |
| H-23 | SEO and search growth | Incomplete | sitemap, robots, product pages | hreflang, structured data, Search Console (owner) |
| H-24 | Global independent representative network | Incomplete | `reps.js` + reward engine + approval record | attribution record (D3), disputes |
| H-25 | Representative academy | Not started | — | course, exam, progress |
| H-26 | Role-based member dashboards | Incomplete | `irx-portal.html` (buyer/supplier), owner pages | supplier page; rep/service dashboards |
| H-27 | Subscription architecture (stays OFF) | Needs owner decision | no plans by absence | owner decides when to enable; OA |
| H-28 | Executive virtual meeting room (≥10) | Not started | — | free-substitute design + module |
| H-29 | AI meeting scheduler | Not started | — | depends on H-28 |
| H-30 | Live multilingual meeting translation | Not started | `translate.js` text only | free text path exists; live speech needs service (owner) |
| H-31 | Central communication and response governance | Incomplete | `/api/message`, outbox, scope | threads, attachments, deadlines, reply from any screen |
| H-32 | Global communication channels | Incomplete | `telegram.js` module | email/WhatsApp; per-platform permissions |
| H-33 | Customer support centre | **Complete** | `tickets.js`, `/api/tickets`, portal UI (tests) | staff reply UI; runtime |
| H-34 | Smart trade workspace | Incomplete | RFQ, offers, cost, deal | customer workspace by role |
| H-35 | Finance and accounting office | Incomplete | ledger, invoices, truth, report | double-entry, trial balance, reconciliation |
| H-36 | Owner financial visibility in a deal | Incomplete | truth block, invoice register | paid/outstanding panel per deal |
| H-37 | Flexible payment terms | Incomplete | `paymentTerms` text | structured cash/LC/instalment records |
| H-38 | Contract and document governance | Incomplete | DOC-01 versions/verify | contract lifecycle, both-party acceptance |
| H-39 | Commission governance | **Complete** | ledger + truth + approval + invoice (tests) | runtime |
| H-40 | Global service provider network | Incomplete | `services.js` | provider profiles with licences/coverage |
| H-41 | Logistics RFQ and pricing engine | Incomplete | `services.js` + costs | real send needs channel (owner) |
| H-42 | Supplier full delivery capability | Incomplete | incoterm on offers | capability declaration at registration |
| H-43 | Barter and commodity exchange | Not started | — | (same as H-06, kept as listed) |
| H-44 | Zero exposure and controlled disclosure | Incomplete | `scope.js`, show-case redaction, parties contact redaction | per-deal alias, disclosure record |
| H-45 | Duplicate record and data quality centre | Incomplete | showcase duplicate; request duplicate | cross-entity dedupe (name/email/phone/tax id) |
| H-46 | Security and abuse governance | Incomplete | `risk.js`, lockout, session revoke | suspicion records, protective limits |
| H-47 | Third-party platform compliance | Not started | — | permission record per platform |
| H-48 | Legal centre and business model | Blocked | — | OA-11 legal review |
| H-49 | Personalisation and configuration centre | Incomplete | language/theme/device switches | country/market/currency/timezone on account |
| H-50 | CRM and customer database | Incomplete | buyers/contacts/suppliers, parties | company 360 view |
| H-51 | Customer support and contact | **Complete** | tickets + public RFQ creates task/alert (tests) | runtime |
| H-52 | Mobile-first experience | Incomplete | mobile CSS in Command Center + portal | **no browser measurement**; ≤2 screens unmet |
| H-53 | Smart command centre | Incomplete | KPIs, pipeline, finance truth panel, collections/parties pages | meetings/comms/support/security/intelligence panels |
| H-54 | Central task and approval governance | Incomplete | approvals in audit, MFA | central task register with owner/deadline |

## 3. H-R01 … H-R10 — the ten approved commercial rules

All ten are now implemented in `server/rewards.js` + `server/collections.js`, with owner approval
persisted (`collections.approveReward`) and consume-by-receipt invoices (`server/invoices.js`).
Evidence: selftest + http-test inside the build. Runtime not verified.

| ID | Rule | State | Remaining |
|---|---|---|---|
| H-R01 | Buyer introduction 15 % of net IRX commission actually collected | **Complete** | runtime |
| H-R02 | Supplier introduction 15 % | **Complete** | runtime |
| H-R03 | One representative for both sides: cap 25 % | **Complete** | runtime |
| H-R04 | Two representatives: combined cap 25 % | **Complete** | runtime |
| H-R05 | Service-provider introduction 10–15 % of divisible net service income | Incomplete | engine band exists; service income is not linked to a collection record |
| H-R06 | Payable only after collection of qualifying income | **Complete** | runtime |
| H-R07 | Owner final approval; finance reviews | **Complete** | runtime |
| H-R08 | No automatic split; allocation approved and recorded | Incomplete | allocation record object; the approval record stores shares but no separate allocation step |
| H-R09 | 180-day attribution from IRX approval; expiry erases nothing | **Complete** | runtime |
| H-R10 | No retroactive rate change; estimated ≠ confirmed ≠ payable | Incomplete | three states done; commission terms still lack effective dating |

## 4. H-D01 … H-D22 — later owner directives (recorded in the master and work log)

| ID | Requirement | State | Code / evidence | Remaining |
|---|---|---|---|---|
| H-D01 | Buyer & supplier sign-in and own portals | Incomplete | `irx-portal.html` (invite/sign-in/requests/offers/tickets) | supplier page beyond the portal |
| H-D02 | Four trade paths integrated | **Complete** | `request.js` path, actions, store (tests) | runtime |
| H-D03 | Stepwise controlled disclosure, zero-exposure default | Incomplete | scope + private contact redaction | disclosure record per deal |
| H-D04 | Anti-circumvention: no default direct contact; reps never paid by parties | Incomplete | reward path only from ledger; no party payment path exists | enforcement/proof on the deal flow |
| H-D05 | Invoice/obligation chain tied to ledger and truth | **Complete** | `invoices.js`, `/api/invoices` (tests) | UI panel; prefill from truth |
| H-D06 | One commission source for report, CSV, Finance, rewards | **Complete** | FIN-04, report totals/CSV, Finance panel (tests) | invoice/reward pages reading the truth |
| H-D07 | Meetings ≥10 + scheduler + live translator (free substitute) | Not started | — | module + free-substitute architecture |
| H-D08 | Cargo Beacon and shipment events, simulated vs recorded apart | **Complete** | `logistics.js`, `/api/logistics` (tests) | UI; real tracker (future) |
| H-D09 | Support centre / complaint handling | **Complete** | `tickets.js` + portal UI (tests) | staff UI |
| H-D10 | Marketing, SEO, country/product pages, special offers | Incomplete | `tools/pages.js`, `content.js` | country pages, offers section, structured data |
| H-D11 | Mobile: no horizontal scroll, ≤2 panels per row | Incomplete | mobile CSS written | **browser measurement** |
| H-D12 | Bilingual fa/en, RTL/LTR everywhere | Incomplete | portal + command center covered | older pages partial |
| H-D13 | AI governance: ledger, ceiling, no third-party access | **Complete** | `aiusage.js`, governed `assistant.chat`, `/api/ai-usage` (tests) | real call needs OA-14 |
| H-D14 | Acquisition → request → matching → deal integrated | **Complete** | `acqPromote` links party to request; matching reads parties (tests) | offer flow link |
| H-D15 | Ownership isolation for tasks, messages, contacts, deals | Incomplete | scope rules + request payload | payload/migration for the four lists (OA-4) |
| H-D16 | Backup/restore proven on a dev database | Blocked | — | OA-2, OA-3 |
| H-D17 | CI on push/PR | Implemented, untested | `.github/workflows/ci.yml` | runs on first push (OA-1) |
| H-D18 | Zero-cost policy (no paid service/model/call) | **Complete** | fail-closed budget; no key set | keep |
| H-D19 | Live handover for session continuity | **Complete** | `IRX-HANDOVER.md` | keep updated |
| H-D20 | Error handling, logging, recovery, rate limits | Incomplete | guards + rate limits exist | structured logging / error channel |
| H-D21 | Legal, sanctions, retention, KYC | Blocked | — | OA-11, OA-12 |
| H-D22 | Audit of every sensitive act | **Complete** | audit lines on new modules; selftest asserts join | runtime |

## 5. What was not in the 81-row registry or the 91-line list

From the 50-section directive alone, the following had **no registry row**: H-01 exhibition index
sub-features, H-02 market scope, H-04/H-20 AI marketing network, H-06/H-43 barter, H-07 legal
position, H-10 customer trade tools, H-12 two-way exhibition, H-13 special offers, H-14 ranking,
H-15 my listings analytics, H-16 acquisition discovery, H-18 intelligence board, H-19 issue
register, H-21 advertising revenue, H-25 academy, H-26 role dashboards, H-28 meeting room, H-29
scheduler, H-30 live translation, H-31/H-32 communication governance, H-34 workspace, H-35 finance
office, H-36 owner financial visibility, H-37 payment terms, H-38 contract room, H-40–H-42 service
network/delivery capability, H-44 zero exposure alias record, H-45 dedupe centre, H-46 abuse
governance, H-47 platform compliance, H-49 personalisation, H-50 CRM 360, H-52 mobile, H-53 command
centre, H-54 task register. Many are also represented in the 61 registry rows under another id
(EXH-*, CRM-*, MTG-*, FIN-*, MKT-*, MED-*, etc.); the mapping is by capability, not by name.

## 6. Claims made earlier without sufficient evidence (from the reconciliation, kept visible)

26 PASS claimed → 19 after removing seven assertions written but not run (ACC-02, ACC-05, ACC-06,
TRD-07, CST-02, COM-02, INT-01); "row isolation proven" → NOT VERIFIED (one account); "outbox
durability across a restart proven" → unverified; "two case engines" still two; three dashboards
still served; "AI implemented" → gateway only; "`reads()` refuses a stranger" was false without a
password (fixed in rounds 1–2); "database outage falls back safely" was unsafe in production
(fixed); "Document Center exists in migration 001" → tables only (now a meta slice, DOC-01);
"mobile 2.3 screens measured" stale (not measured for this tree).

## 7. In code but not yet connected to the main flow

Invoice register (no UI panel), acquisition leads (no screen), logistics (no panel), reward
approval (not shown on Finance), invoice prefill from commission truth, supplier page beyond the
portal, meeting/translation stubs (none yet), service-income path to the reward engine.

## 8. Owner dependencies and permissions (exact)

OA-1 commit · OA-2 dev database · OA-3 `BACKUP_SIGNING_KEY` · OA-4 migration 005 or payload column ·
OA-5 second real account · OA-6 `OWNER_MFA_SECRET` · OA-7 minimum margin · OA-8 channel · OA-9
document storage · OA-11/OA-12 legal & sanctions · OA-13 confirm the ten rules · OA-14 model key +
`IRX_AI_BUDGET_USD`.

## 9. Unified execution plan to close the remaining lines

1. **Ownership (H-D15)**: additive migration file prepared (not run; OA-4) + payload round-trip in
   `db.js`; negative isolation tests.
2. **Finance UI (H-36, H-35)**: invoice panel + prefill from truth + approval shown; payments list.
3. **Supplier page (H-D01, H-26)**: own company, offers, shipments, invoices.
4. **Communication (H-31, H-32)**: threads and attachments; channel honesty.
5. **Meetings & translation (H-28…H-30, H-D07)**: free text-transcript room + translate path; paid
   speech only by owner later.
6. **Exhibition / SEO / marketing (H-01, H-12…H-15, H-23, H-D10)**: country & product indexes,
   special offers, structured data, country pages from `content.js`.
7. **Mobile & browser (H-52, H-D11)**: measure at 430×932 and 1280; fix overflow; record table.
8. **Runtime & multi-account proof (H-D16, H-D17)**: after the owner gates.
9. **Services/barter/academy/legal**: remain on the list with their named blockers; none deleted.



## 10. Recovered from the chat scratchpad handovers (added — total now 98 lines)

Two earlier handovers written from the owner's conversations were still on this chat's scratchpad
and had not been reconciled here: `/scratchpad/IRX-ACQUISITION-HANDOVER.md` (the representatives and
trade-acquisition directive) and `/scratchpad/handover-notes.md`. Their requirements not yet listed:

| ID | Requirement (faithful to the handover) | State | Code / evidence | Remaining + acceptance |
|---|---|---|---|---|
| H-55 | Representative status vocabulary: New, Under Review, Approved, Active, Suspended, Rejected, Inactive, Terminated | Incomplete | `reps.js` has registered/under_review/approved/active/suspended/inactive | rejected and terminated states; mapping |
| H-56 | Representative registration: email verification, countries/domains, identity/business details, documents, versioned agreement acceptance, authorised approval | Not started | invitation by owner exists | free self-registration + email verification needs a channel (OA-8) |
| H-57 | Separate referral forms for buyer, supplier and service provider | Incomplete | reward engine accepts side buyer/supplier/service | forms and attribution records |
| H-58 | Public listings never reveal supplier identity; company and product verification separate | **Complete** | `showcase.js` redaction; `parties.js` company/product apart (tests) | runtime |
| H-59 | Referral attribution record and dispute flow | Not started | — | attribution object + dispute state with reason |
| H-60 | Public representative registration and email-verification flow | Not started | — | depends on channel (OA-8) |
| H-61 | Representative portal and owner console for referrals and rewards | Incomplete | `/api/reps`, owner pages; approval record | rep portal; rewards list UI |
| H-62 | Retention and privacy projection for representatives | Incomplete | contact redaction by role | retention schedule (OA-11 legal) |
| H-63 | Versioned rates/contracts preserved; duplicate awards prevented; owner final approval; no payment execution | **Complete** | commission history kept; reward `seen`; `approveReward` once; no payout path (tests) | runtime |
| H-64 | Universal Document Center: shared engine, private upload/download, malware scanner, dashboard, owner document controls | Incomplete | `documents.js` slice, `/api/documents`, verify | scanner (paid or none), dashboard UI, owner controls UI |
| H-65 | Synthetic tests for acquisition/reps: dedupe, disputes, status governance, scope, expiry, verification separation, masking, collected-only base, caps, service rules, idempotent awards, owner approval, no payment | Incomplete | tests exist for caps, expiry, idempotence, scope, verification, masking, approval | dispute, dedupe and status-governance tests owed |
| H-66 | Owner console for the representative network (introductions, rewards, approvals) | Incomplete | reps pages + approval API | one console panel listing approvals and rewards |

Updated totals across **98** historical lines: complete 26 · implemented untested 1 · incomplete 49 ·
documented only 0 · not started 17 · blocked 4 · superseded 0 · needs owner decision 1 = **98**.
Runtime Verified 0 of 98; Browser Verified 0 of 98.

## 11. Reconciliation table: 81 registry rows · 91 execution lines · 86 → 98 historical lines

| View | Formula | Total |
|---|---|---|
| Capability registry | 61 audited rows + 20 new rows | 81 |
| Execution master | 61 audited + 10 rules + 20 new | 91 |
| Historical (previous) | 54 (50-section directive) + 10 rules + 22 later directives | 86 |
| Historical (now) | 86 + 12 recovered from the two scratchpad handovers | **98** |

How the three views relate (nothing vanishes):

- The **61 audited rows** and the **54 H rows** are two views of the owner's 50-section directive at
  different granularity: one H line can cover several registry rows (H-01 covers EXH-01/EXH-03/
  EXH-06; H-33 covers SUP-01; H-09 covers CST-03/CST-04) and a registry row can serve several H
  lines. No registry row is dropped; the audit's 19/19/20/2/1 split over the 61 rows is preserved.
- The **10 rules** are in the execution master and the historical doc (H-R01…H-R10) and are not
  registry rows; they are implemented in `rewards.js`/`collections.js` (7 tested complete, 3
  partial, see §3).
- The **20 new rows** correspond partly to later directives (H-D05→INV-01, H-D08→LOG-03,
  H-D09→SUP-01, H-D13→AI-02/AI-03, H-D06→FIN-04, H-D14→ACQ-01/ACQ-02/MCH-01) and partly to the
  scratchpad rows (H-58→PRT-01/DOC-01, H-63→RWD-02).
- The **12 scratchpad rows** are the only lines that were outside all three earlier views; they are
  added here and none of the earlier 86 was removed or merged away.
- The 17-line gap between 81 and 98 is exactly the 10 rules plus 12 directive rows minus the 5
  overlaps stated above (10 + 12 − 5 = 17). Every line keeps its own id and status.

## 12. Why the chat history itself could not be loaded, and the real technical routes

What blocks it (precise): this session's tools are file read/write, project file listing, git and
GitHub, a web browser for **web pages** (`browse`/`inspect_website`, which needs an https address
and a DOM), and the preview build. The conversation UI — including its **"Load older messages"**
control — is native app UI that is neither a file in the project nor a web page, and the app
exposes no tool, export endpoint or URL that returns the chat transcript to the agent. The agent
therefore receives only the context window (summary + visible turns); nothing in the tool list can
scroll or page the chat. No attempt was made to work around this by guessing.

Real routes to the complete history (each keeps the archive authoritative):

1. **Owner export/paste (immediate, free):** the owner scrolls "Load older messages" in the app and
   pastes or shares the older owner messages (or a text export if the app offers one) into the chat
   or drops them into `/scratchpad/`; the archive is then extended row by row with a faithful
   summary each.
2. **Running decision log (structural fix):** every owner message that issues or changes a
   requirement is appended by the agent to `docs/IRX-OWNER-DECISIONS.md` (new file, one line per
   decision with date and id) in the same turn it is received, so the next session never depends on
   the chat window being scrollable.
3. **Scratchpad handovers as sources (already used above):** each handover written from a session
   that saw the messages is reconciled into §10 whenever it is found.

Until route 1 is used, this document is named an **accessible-source recovery (98 lines)**, not a
complete chat-history recovery; the remaining unknown is exactly the older messages never written
into any file.
