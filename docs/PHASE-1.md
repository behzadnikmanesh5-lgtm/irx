# Phase 1 — the working visual version

Status of the first phase, honestly reported. Definitions: **Implemented** (the
code is in place), **Tested** (a real check was run), **Pending**, **Blocked**.

| Module | Status | Note |
|---|---|---|
| Visual identity (navy, gold, cards, type) | Implemented | From the approved sheet; the wide screen keeps it |
| Shell: sidebar with 8 groups, collapse, drawer on a phone | Implemented | 32 routes, grouped per the specification |
| Language switch Persian / English, full RTL | Implemented | One dictionary, every label, preference kept |
| Global search (buyers, suppliers, products, carriers, RFQs, deals, tasks) | Implemented | Type and record shown, opens the module |
| Command Center | Implemented | Every figure computed from the stored records |
| 3D globe with routes from Bandar Abbas | Implemented | three.js in `vendor/`, texture `images/earth-map.jpg` |
| Buyers CRM (list, filter, detail, add) | Implemented | Records kept in the browser |
| Suppliers CRM (list, filter, detail, add) | Implemented | Declared capacity kept apart from verified |
| Logistics providers | Implemented | Read-only list |
| Products | Implemented | Group filter, related RFQ count |
| RFQs | Implemented | Status filter, deadlines, add |
| Deals | Implemented | Value and commission totals, add |
| Tasks (overdue, mark done, add) | Implemented | Overdue and today highlighted |
| Notifications | Implemented | Read state, unread badge |
| AI assistant | Implemented | Answers only from the stored records |
| Settings (language, storage, integrations, reset) | Implemented | Says nothing is connected |
| Modules of phases 2–6 | Pending | Each says which phase brings it |
| Phone layout | Implemented | Drawer, two numbers per row, stacked panels |

## What was tested

- The app and the server build and publish to the preview (the build succeeded).
- The records were read and the counts checked against the seed by hand.

Not tested yet, and it must be: opening `irx-command.html` in a browser on the
phone and on a laptop — every view, the language switch, RTL, a new record saved
and kept after a reload, the assistant answers, the globe, and the empty states
after restoring the sample data. A JavaScript error would show a blank page and
can only be found there.

## What is not built, and what is blocked

- Sign-in, roles and permissions (Phase 2) — needs the owner's decision on who
  signs in first and with what (email, or a single owner password).
- Postgres schema for the whole specification (Phase 2) — needs `DATABASE_URL`
  from the owner for a real database; without it records stay in the browser.
- Telegram, email, AI provider, business directories (Phase 3+) — each needs an
  account and a key from the owner; none is claimed as connected.
- Nothing is blocked by a missing decision for Phase 1.

## Next phase (2)

Authentication with roles, Postgres tables behind the same views, server-side
records instead of the browser, import and export with duplicate detection,
activity history, and the permission matrix.
