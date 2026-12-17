# IRX — MASTER FEATURE REGISTRY

One row per capability, one id, one home. Duplicates are merged here and named at the end.
Statuses: PASS · IMPLEMENTED NOT TESTED · PARTIAL · NOT IMPLEMENTED · NOT VERIFIED · BLOCKED ·
SUPERSEDED · N/A. Evidence lives in `docs/IRX-EVIDENCE-MATRIX.md`; the order of remaining work lives in
`docs/IRX-PUBLIC-LAUNCH-ROADMAP.md`.

| ID | Capability | Business purpose | Files / API | Depends on |
|---|---|---|---|---|
| EXH-01 | Public exhibition catalogue | a buyer anywhere sees approved products | `server/showcase.js`, `/api/public/showcase` | ACC-01, PLT-01 |
| EXH-02 | Country → city → category navigation | find supply by place | — | EXH-01 |
| EXH-03 | Product structured specification | judge a lot without asking | `showcase.js` `PUBLIC_FIELDS` | EXH-01 |
| EXH-04 | Special offers with validity | time-limited supply | — | EXH-01, EXH-05 |
| EXH-05 | Ranking and display governance | an honest order, labelled paid places | — | EXH-06 |
| EXH-06 | My listings and their statistics | a member manages its own offer | `showcase.js` `STATUSES`, `move` | ACC-01 |
| ACC-01 | Accounts, invitations, password, lockout | a real person, a real sign-in | `server/accounts.js`, `/api/accounts` | PLT-01 |
| ACC-02 | Sessions: revoke, expire, survive a restart | a lost phone stops working | `server/auth.js`, `/api/accounts/sessions` | ACC-01, PLT-03 |
| ACC-03 | MFA per role | a role that moves money needs a code | `server/mfa.js`, `rbac.SECOND_FACTOR` | ACC-01 |
| ACC-04 | Eight roles and their rights | who may do what, on the server | `server/rbac.js`, `refuses()` | ACC-01 |
| ACC-05 | `owner_id` columns and five indexes | a row belongs to one person | `005-row-owner.sql`, `db.ownerReady` | PLT-03 |
| ACC-06 | Row isolation between two accounts | one seller never reads another | `server/scope.js` | ACC-05 |
| CRM-01 | Contacts and buyer records | the desk knows who it talks to | `contacts`, `buyers` tables | ACC-01 |
| CRM-02 | CRM 360 and activity timeline | one file for one company | — | CRM-01, INT-01 |
| TRD-01 | Public RFQ without an account | a stranger can ask for a price | `submitRFQ`, `/api/public/rfq` | PLT-01 |
| TRD-02 | Case of 17 steps (one engine) | one file holds request, offers, history | `server/request.js` | TRD-01 |
| TRD-03 | Offers and comparison | the buyer chooses from comparable prices | `server/quote.js`, `/api/quote-compare` | TRD-02 |
| TRD-04 | Twenty-stage deal road | every step is named and kept | `shared/p1.js`, `/api/action` | TRD-03 |
| TRD-05 | Reverse auction | suppliers compete, the owner awards | `server/auction.js` | TRD-04 |
| TRD-06 | Duplicate request guard | a double tap is one record | `store.earlier`, `requestId` | PLT-03 |
| TRD-07 | Whole-document write with its outbox row | a record and its message are one commit | `db.write`, `outbox` table | PLT-03 |
| CST-01 | Cost file with estimated, verified and final | a price that can be audited | `server/costs.js`, `costing.js` | TRD-04 |
| CST-02 | Currencies, rates, expiry warnings | one price in one currency | `costing.js`, `/api/rates` | CST-01 |
| CST-03 | Final offer with versions | the buyer reads what was offered when | `costs.finalPrice` | CST-01 |
| CST-04 | Commission, owner only | IRX earns from what it connects | `costs.commission`, `rbac` | CST-01, ACC-04 |
| LOG-01 | Service requests: approve, send, award | a freight or inspection price | `server/services.js`, `/api/services` | NET-01 |
| LOG-02 | Delivery capability EXW → DDP | the supplier declares what it delivers | `costing.INCLUDED_BY` | LOG-01 |
| PAY-01 | Payment terms per offer | cash, cheque, LC, instalment | `paymentTerms` on offers and cases | TRD-03 |
| NET-01 | Independent representatives registry | a person brings trade in a country | `server/reps.js`, `/api/reps` | ACC-04 |
| NET-02 | Representative commission and performance | the reward is recorded, not promised | `reps.commission`, `opsreport.js` | NET-01 |
| NET-03 | Representative academy | training before a mission | — | NET-01 |
| NET-04 | Service provider profile per country | who really moves goods where | `services.KINDS`, providers | LOG-01 |
| MCH-01 | Supply and demand matching engine | the opportunity IRX alone can find | — | EXH-03, LOG-02 |
| BAR-01 | Barter, including multi-party | goods for goods, cash for the difference | — | MCH-01, CST-01 |
| COM-01 | Unified inbox and messages | one place for every conversation | `/api/messages`, `scope.js` | ACC-06 |
| COM-02 | Outbox: one row, retry, dead letter, idempotent | no message lost, no double send | `server/outbox.js`, `/api/outbox` | TRD-07 |
| COM-03 | Real channel delivery | a message actually arrives | `server/telegram.js` | COM-02 |
| COM-04 | Email mandatory, other channels optional | the owner can always be reached | — | COM-03 |
| MTG-01 | Meeting room with an owner lock | the owner runs and closes a room | — | COM-03 |
| MTG-02 | AI meeting scheduler across time zones | a meeting that fits everyone | — | MTG-01 |
| MTG-03 | Live multilingual translation in a meeting | parties understand each other | — | MTG-01 |
| INT-01 | Audit trail, appended, in the same transaction | every change has a witness | `audit_event`, `appendAudit` | PLT-03 |
| INT-02 | Management report from records | numbers the owner can trust | `server/report.js`, `opsreport.js` | INT-01 |
| INT-03 | Central intelligence issue register | a fault with severity and owner | — | INT-02 |
| SEC-01 | Anti-abuse detection and evidence | a suspicious act is seen and kept | `server/risk.js` | INT-01 |
| OPS-01 | Task and approval register | nothing sensitive without a human | `audit_event`, approvals | ACC-04 |
| FIN-01 | Subscription plans and their own ledger | a second income, kept apart | — | ACC-01 |
| FIN-02 | Payment gateway and reconciliation | money actually received | — | FIN-01 |
| FIN-03 | Double-entry accounting office | a balance that equals | CST-04 |
| CRT-01 | Contract library and document room | the parties sign, IRX does not | COM-02 |
| LEG-01 | Legal terms: IRX CONNECTS, THE PARTIES TRANSACT | the model is stated, reviewed | — | OWNER |
| PLT-01 | Fail-closed environment, secret scan, allowlist | a wrong setting opens nothing | `store.environment`, `tools/*` | — |
| PLT-02 | CSRF, rate limiting, security headers | a page cannot be forged | `auth.sameOrigin`, CSP | PLT-01 |
| PLT-03 | Postgres as the one source, versioned migrations | one data source, an ordered schema | `db.ensure`, `tools/migrate.js` | PLT-01 |
| PLT-04 | Restore on the development database only | a recovery that can be tried | `server/backup.js`, `/api/restore` | PLT-03, OWNER |
| PLT-05 | Mobile-first dashboard in two screens | the owner works from a phone | `irx-command.html` | PLT-07 |
| PLT-06 | Bilingual Persian/English with RTL and LTR | every market reads its own way | `shared/lang.js`, `irx.js` | PLT-05 |
| PLT-07 | Reports registry read only by the owner | the truth on one page | `/api/*` docs map | PLT-02 |
| MED-01 | Media and file library | a product picture, quarantined | — | PLT-01 |
| MKT-01 | Advertising revenue and its report | a labelled paid place | — | EXH-05 |
| ANO-01 | Anonymous visitor, refused at the app | a stranger reads nothing | `reads()`, `refuses()` | PLT-02 |

## Merged duplicates (named, not silently dropped)

| Merged into | Duplicates that were one capability |
|---|---|
| TRD-02 | `server/request.js` (17 steps) and `ensureCase` in `server/actions.js` — one case engine must serve both |
| PLT-05 | the old `irx.js` dashboard and the current `irx-command.html` — one owner dashboard |
| PLT-07 | `docs/MASTER-IMPLEMENTATION-MATRIX.md`, `MATRIX-STATUS-REVIEW.md` and `IRX-ONE-PLAN.md` — one registry, this one; the others are its history |
| ACC-01, ACC-02 | the owner's sign-in and an account's sign-in — one path, one session record |
| COM-02 | the direct Telegram send and the outbox row — one delivery path, the outbox |
| CST-04, FIN-01 | commission income and subscription income — two ledgers, never one total |

**Totals: 61 capabilities. 5 merged duplicate groups (12 files → 6 capabilities).**

## Capabilities added since the audit (rounds 2–4)

The original 61 rows stand. These are new capabilities, approved by the owner's commercial model
and the execution directives, each one home, one id:

| ID | Capability | Business purpose | Files / API | Depends on | Evidence |
|---|---|---|---|---|---|
| COL-01 | Collection ledger | the one record of money IRX keeps for a deal: commission due as a term, receipts, refunds, chargebacks, net, settle state | `server/collections.js`, `/api/collections`, `irx-command.html` | TRD-02, ACC-04 | Build Verified (selftest, http-test); no runtime |
| RWD-01 | Representative reward engine | 15% buyer + 15% supplier of net collected commission, 25% cap, service 10–15%, 180-day protection, estimated/confirmed/payable | `server/rewards.js`, `store.collectionReward` | COL-01, NET-01 | Build Verified (selftest); no payout path |
| PRT-01 | Buyer and supplier companies | one company each, company verification apart from each product, private contact only for owner/manager/compliance | `server/parties.js`, `/api/parties`, `irx-command.html` | ACC-01 | Build Verified (selftest, http-test) |
| PRT-02 | Party link | a party linked to the account that acts for it, its requests and its deals; `partyId` on the invitation | `server/parties.js` (`link`), `server/accounts.js` | PRT-01, ACC-01 | Build Verified (selftest, http-test) |
| DOC-01 | Document Center (first slice) | private file attached to a deal or party, allow-list, 256 KB cap, versions kept, verified by owner/manager/compliance, expiry, raw download as attachment with no-store | `server/documents.js`, `/api/documents`, `server/rbac.js` | PRT-01, ACC-04 | Build Verified (selftest, http-test); bytes in `meta`, no external storage |
| BUY-01 | Buyer request (own case) | a signed-in account opens its own request with the four trade paths (domestic, export, import, service), stamped with its account id, linked to its party; the account reads only its own rows | `store.requestOpen`, `/api/requests`, `server/request.js` (`path`), `server/parties.js` (`find`) | ACC-01, PRT-02, TRD-02 | Build Verified (selftest, http-test) |
| RWD-02 | Owner reward approval | one persisted approval record per collected income, owner only, refused twice, naming the exact shares, with no payout path | `collections.approveReward`, `/api/collections` (`reward-approve`), `collections.approvalsOf` | RWD-01, COL-01 | Build Verified (selftest, http-test) |
| ACC-07 | Ownership in the request payload | request `ownerId` travels in the note payload so a scoped account keeps its own case after a restart on a database without migration 005 | `server/db.js` (`requestNote`, `requestFromRow`) | ACC-05 | Build Verified (selftest) |
| DOC-02 | Document-verified cost line | a verified cost resolves its `documentId` in the Document Center: same deal, not rejected or superseded, not the verifier's own upload; a fabricated id verifies nothing | `server/costs.js` (`verifyLine`) | DOC-01, CST-01 | Build Verified (selftest, http-test) |
| PLT-08 | CI workflow | every test tool runs on push to `main` and on pull requests | `.github/workflows/ci.yml` | PLT-01 | Written; runs on the first push |
| PRT-03 | Buyer & supplier portal page | sign-in (address, password, code), own requests and scoped document, open a request, offers, English/Persian RTL/LTR, mobile-first | `irx-portal.html`, session `partyId` in `accounts.js`/`auth.js`/`/api/auth/me` | ACC-01, PRT-02, BUY-01 | Build Verified (selftest, http-test); not browser measured |
| MCH-01 | Matching engine | ranks verified suppliers against a buyer request (product, verified product/company, destination, capacity vs quantity, incoterm, payment term, documents, price vs target) with written reasons; never chooses | `server/matching.js`, `store.matchRequest`, `GET /api/matching` | PRT-01, TRD-02 | Build Verified (selftest, http-test) |
| ACQ-01 | Acquisition register | discovered lead with required source and evidence; reviewed by a person; promoted into a party (no verification carried) or rejected with reason | `server/acquisition.js`, `store.acqPromote`, `/api/acquisition` | PRT-01, ACC-04 | Build Verified (selftest, http-test) |
| AI-02 | AI usage ledger and ceiling | cost in micro-USD, one row per call, period totals, a ceiling that fails closed (no budget, no call) | `server/aiusage.js` | AI-01 | Build Verified (selftest); gateway wiring owed |
| AI-03 | Governed gateway call | the assistant asks the ceiling before the model; a successful answer writes its usage row and audit line; no key, no call, prepared answer stands | `server/assistant.js`, `store.aiBudget`/`aiRecord`/`aiUsage`, `/api/assistant`, `/api/ai-usage`, `IRX_AI_BUDGET_USD` | AI-02 | Build Verified (selftest, http-test) |
| ACQ-02 | Lead promoted into its request | a promoted lead's party is linked to the request it was discovered for; unknown request makes no party | `store.acqPromote`, `parties.link` | ACQ-01, BUY-01 | Build Verified (http-test) |
| LOG-03 | Logistics register & cargo beacon | shipment per deal, forward chain booked→in_transit→customs→delivered, side states with reason, every event labelled simulated or recorded and counted apart | `server/logistics.js`, `/api/logistics` | TRD-04, ACC-04 | Build Verified (selftest, http-test) |
| SUP-01 | Support centre | ticket with kind, priority, deal, thread and closing reason; a role without records:all sees and answers only its own | `server/tickets.js`, `/api/tickets` | ACC-04, COM-01 | Build Verified (selftest, http-test) |
| FIN-04 | One commission truth | the cost file's verified commission is the source when it exists; the deal record's own commission is returned named as the fallback, both values shown | `store.commissionTruth`, `GET /api/commission`, report totals, CSV and Finance panel | CST-04, CST-01 | Build Verified (selftest, http-test) |
| INV-01 | Invoice and obligation register | IRX commission invoice per deal: draft → issued → partially_paid/paid or void; payments name their id, receipt and collection-ledger event; never over the amount, never twice; void is the owner's act with a reason | `server/invoices.js`, `/api/invoices` | FIN-04, COL-01 | Build Verified (selftest, http-test) |

**Totals after rounds 2–19: 81 capabilities.** The 61 original rows keep the status they had in the
audit; the twenty new rows are each Build Verified by the Docker build (selftest and http-test ran
inside it) except the CI workflow, which is written and runs on the first push. None is Runtime
Verified. Zero-cost policy in force from round 11: no paid service, key, credit or model call.
