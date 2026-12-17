# IRX — IMPLEMENTATION & EVIDENCE MATRIX

One row per capability of `docs/IRX-MASTER-FEATURE-REGISTRY.md`. Status and evidence only; nothing was
changed in this round.

Evidence keys: **B** automated test in the build · **BR** browser, real preview · **API** real API call ·
**DB** real development database · **C** code only · **—** none.

| ID | Status | Evidence |
|---|---|---|
| EXH-01 | PARTIAL | B `showcase`; C `PUBLIC_FIELDS`, `project`; no country/city index |
| EXH-02 | NOT IMPLEMENTED | — (no index over country, city or category) |
| EXH-03 | PARTIAL | C `PUBLIC_FIELDS` (code, product, country, category, description); no grade, standard, MOQ, packing, certificate |
| EXH-04 | NOT IMPLEMENTED | — |
| EXH-05 | NOT IMPLEMENTED | — |
| EXH-06 | PARTIAL | C `showcase.STATUSES` and `move` (owner only); no listing analytics |
| ACC-01 | PASS | B identity block; DB account `USR-OWNER` + 2 sessions; BR `/irx-accounts.html` |
| ACC-02 | PASS | B revoke and expiry; DB 2 sessions still live after the process start `2026-12-13T14:00:21Z` |
| ACC-03 | PASS | B scopes `SECOND_FACTOR` and refusal; `/api/auth/me` `mfa:false` with the role needing one |
| ACC-04 | PASS | B «every right in the table is the gate of a real route» + `/api/operational-round` 403 without CSRF |
| ACC-05 | PASS | DB `/api/health` `owner:true`, `ownerIndexes:{present:5,expected:5}` |
| ACC-06 | NOT VERIFIED | B `scope.js` rules; needs a second real account |
| CRM-01 | PARTIAL | DB `contacts`, `buyers`; C `scope.stamp`; no 360 |
| CRM-02 | NOT IMPLEMENTED | — |
| TRD-01 | PASS | B `/api/public/rfq` without an account |
| TRD-02 | PARTIAL | B 17 steps; C `request.js` not used by `actions.js` (duplicate engine) |
| TRD-03 | PASS | B `quote`; BR `/irx-trade.html` compare |
| TRD-04 | PASS | B 20 stages; BR road on the deal |
| TRD-05 | PASS | B `auction`; BR reverse-auction card |
| TRD-06 | PASS | B `store-test` repeat; API `repeated:true` |
| TRD-07 | PASS | DB whole-document write proved: `dropMissing` and the `auctions` column count fixed; outbox rows read back after a restart |
| CST-01 | PASS | B `costs`, `costing`; BR cost file |
| CST-02 | PASS | DB `RATE-MXLWNP7I-12DA` created, recovered after restart, then expired (audit 3 and 4) |
| CST-03 | PASS | B final offer refused on an estimated line, accepted on a verified one |
| CST-04 | PASS | B `margin:read` only for the allowed roles |
| LOG-01 | PASS | B `services`; BR `/irx-reps.html` pill counters |
| LOG-02 | PARTIAL | C `costing.INCLUDED_BY`; no supplier declaration |
| PAY-01 | PARTIAL | C `paymentTerms` as text only |
| NET-01 | PASS | B `reps`; BR registry page |
| NET-02 | PASS | B commission owner-only, performance |
| NET-03 | NOT IMPLEMENTED | — |
| NET-04 | PARTIAL | C `services.KINDS`; no per-country profile |
| MCH-01 | NOT IMPLEMENTED | — (only the stage name `matching`) |
| BAR-01 | NOT IMPLEMENTED | — |
| COM-01 | PARTIAL | API `/api/messages`; C `scope`; no thread, reply or ticket |
| COM-02 | PASS | B `outbox-test`; DB `internal` rows survive a restart; relay claims nothing without a channel |
| COM-03 | BLOCKED | C `telegram.js`; no token |
| COM-04 | NOT IMPLEMENTED | — |
| MTG-01 | NOT IMPLEMENTED | — (needs a real time service) |
| MTG-02 | NOT IMPLEMENTED | — |
| MTG-03 | NOT IMPLEMENTED | C `translate` for text only |
| INT-01 | PASS | DB `audit_event` id 4; B same-transaction assertions |
| INT-02 | PASS | BR `/irx-reps.html` 12 counts; B `report` |
| INT-03 | PARTIAL | C `opsreport` gaps; no severity, confidence or owner register |
| SEC-01 | PARTIAL | B `risk.js` refuses dangerous goods; no abuse record |
| OPS-01 | PARTIAL | B approvals for offer, award, final, restore, MFA; no task register |
| FIN-01 | NOT IMPLEMENTED | — (off by decision) |
| FIN-02 | NOT IMPLEMENTED | — |
| FIN-03 | NOT IMPLEMENTED | — |
| CRT-01 | NOT IMPLEMENTED | — (tables only in `001`) |
| LEG-01 | NOT IMPLEMENTED | — (needs legal review) |
| PLT-01 | PASS | B `store-test`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `env-check` |
| PLT-02 | PASS | B CSRF, limiter and headers; API 403 without the header |
| PLT-03 | PASS | DB `001–005 applied`; B `migration-check`; migration no longer runs at start-up |
| PLT-04 | BLOCKED | `/api/backup/status`: `live.configured:false`, `separate:false` |
| PLT-05 | PASS | BR dashboard at 430×932 (1.4 screens) and at 1280; report buttons 44 pt, no clipping |
| PLT-06 | PARTIAL | BR switch on the dashboard and 4 pages; words swapped only on the dashboard |
| PLT-07 | PASS | BR report button on a phone: 4,820 characters, LTR; API 200 with CSRF, 403 without |
| MED-01 | NOT IMPLEMENTED | — |
| MKT-01 | NOT IMPLEMENTED | — |
| ANO-01 | NOT VERIFIED | B 401 without a session; the preview gate answers 403 before the app |

## Totals

| Status | Count |
|---|---|
| PASS | 26 |
| IMPLEMENTED NOT TESTED | 0 |
| PARTIAL | 13 |
| NOT IMPLEMENTED | 18 |
| NOT VERIFIED | 2 |
| BLOCKED | 2 |
| **Total** | **61** |

## Evidence honesty

- 26 PASS come with a named assertion, a browser observation or a database record. None of them is a
  green build alone.
- 2 BLOCKED are blocked by an outside dependency (a channel token; a live database), not by code.
- 2 NOT VERIFIED are blocked by the environment: the preview signs the owner in before the app sees the
  request, and only one real account exists.
- No row is marked PASS from `publish_preview` alone.
