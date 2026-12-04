# Phase 0 — what is here, what is missing

Inspected the project before touching it. Written from the files as they are.

## What this project is

One server app, built from the `Dockerfile` (Node 22, no framework): it serves the
public site and the command center from one origin, plus a small JSON API.
Postgres is optional (`DATABASE_URL`); without it the server keeps state in memory.

| Part | File | State |
|---|---|---|
| Public site (catalogue, RFQ form) | `index.html`, `styles.css`, `app.js`, `content.js` | Working, not to be rebuilt |
| Approved dashboard sheet | `irx-board.html` (one file) | Working; the visual reference |
| Phase 1 app (new) | `irx-command.html` (one file) | Built in this phase |
| Old dashboard, dormant | `irx.css`, `irx.js`, `irx-app.js`, `irx-shell.js`, `irx-labels.js`, `irx-data.js` | Not linked; `irx-data.js` is reused as the record source |
| API | `server/index.js`, `store.js`, `db.js`, `actions.js`, `risk.js`, `telegram.js`, `translate.js`, `assistant.js` | Working; no auth yet |
| Seed records | `irx-data.js` (shared with the server) | 9 buyers, 12 suppliers, 15 products, 7 RFQs, 7 deals, 5 carriers, 9 alerts, 5 tasks |
| Publish | `netlify.toml`, `.github/workflows/pages.yml` | Static site ready; Pages unavailable on the account |

## What is missing

- Sign-in, users, roles, permissions, audit log with an actor.
- A database schema for the full specification (companies, quotations, freight
  quotes, documents, contracts, inspections, shipments, approvals, workflows).
- Every external connector (Telegram, email, AI provider) is unconfigured; the
  server reports them as not configured, never as connected.
- No automated tests, no migrations, no staging environment yet.
- The old dashboard is dormant and must not be treated as the product.

## Decisions taken for the build

- The approved sheet stays the visual reference; the Phase 1 app is a new,
  independent page and the site is not modified.
- One file (`irx-command.html`) holds the app so there is no build step and no
  path that can break: an interface dictionary, a router, the views, the forms,
  the assistant and the globe.
- Records live in the browser (`localStorage`) until Phase 2 writes them to
  Postgres, so the app works without a server and shows nothing fake.
- A module that is not built says which phase brings it, instead of a dead button.

## Risks noted

- The app must be checked in a real browser; a syntax error there would show a
  blank page. The server build does not compile its JavaScript.
- The globe needs WebGL and `images/earth-map.jpg`; without either, the
  photograph already in place stays.
- The seed records are sample records and are labelled as sample everywhere.
