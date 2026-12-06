# IRX — status of every module

Status words: **Operational** (works, checked by hand on the records),
**In Development**, **Pending Integration** (built, waits for an account or a key),
**Planned** (page exists, module not built), **Blocked** (and why).

Nothing here is called Operational because a page exists: a page is a page.

| Module | Where | Status |
|---|---|---|
| Nine-section sidebar, submenus, collapse, phone drawer | `irx-command.html` | Operational |
| Breadcrumb and page paths | every page | Operational |
| Persian / English switch, full RTL | every page | Operational |
| Global search over buyers, suppliers, carriers, products, RFQs, deals, tasks | header | Operational |
| Matched words marked in the search list, with the full count and "View all results" | header | Operational |
| Per-module search box (buyers, suppliers, products, RFQs, deals, carriers, tasks, notifications, knowledge), its own query | each list page | Operational |
| Sort of each list, kept apart page by page | each list page | Operational |
| Long lists shown 25 at a time, "View all" to show the rest | each list page | Operational |
| Command Center figures, computed from records | Command Center | Operational |
| 3D globe, ports and routes | Command Center, Global Trade Map | Operational |
| Buyers: list, filter, detail, add | Business Network | Operational |
| Suppliers: list, filter, detail, add | Business Network | Operational |
| Products: list, group filter, add | Business Network | Operational |
| Basic buyer–supplier matching with reasons and a score | Business Network | In Development |
| Export opportunity ranking from records | AI Intelligence | In Development |
| Export cost calculator, Incoterms note | Commercial Operations | In Development |
| RFQs: list, filter, add | Commercial Operations | Operational |
| Deals: list, totals, add | Commercial Operations | Operational |
| A deal's twenty-stage road, its history, next stage, mark as lost | Commercial Operations | In Development |
| CSV export of records, backup download, health check, print (buttons wired) | Management & Reports, System Administration | Operational |
| Logistics providers (read-only list) | Logistics & Control | Operational |
| Risk checks from records (verified, claimed, unknown) | Logistics & Control | In Development |
| Follow-up list: overdue, no quote, stale contact | Communication Center | In Development |
| Finance: expected and realized commission | Management & Reports | Operational |
| Executive report, CSV export of records | Management & Reports | In Development |
| Activity and audit log | Management & Reports | Operational |
| Tasks: list, overdue, done, add | Management & Reports | Operational |
| Notifications: read state, unread badge | Management & Reports | Operational |
| Assistant answering from records | AI Intelligence | Operational |
| Knowledge base notes | AI Intelligence | In Development |
| Roles list | System Administration | Planned (sign-in is Phase 2) |
| AI Growth Engine: page gaps, English drafts, request groups, next actions | AI Intelligence | In Development (needs the owner's approval for anything published) |
| Backup: download and restore from the file | System Administration | In Development (restore not yet tested) |
| Social Intelligence: Instagram and other channels | Communication Center, AI Intelligence | Planned — `docs/SOCIAL.md` |
| Owner sign-in: scrypt hash, signed cookie, 5 tries per 10 min, CSRF header | `server/auth.js` + the gate | In Development (needs `OWNER_PASSWORD`) |
| Sign-out, and the sign-in state on the settings page | the app | In Development |
| MFA | — | Planned |
| Language, storage, integrations status, sample reset | System Administration | Operational |
| Server health check | System Administration, Logs | Pending Integration |
| Database records and backup download | System Administration | Operational (Neon connected: `/api/system` says `storage: postgres`, no reason) |
| Communication hub: Telegram, WhatsApp, Instagram, Email and the model, each with its status on the dashboard and in Settings | Communication Center | Pending Integration (built; each channel switches on with its key card, nothing else) |
| Trash: every deleted record and message kept whole in a basket; put it back, or delete it for good | Settings & Security | In Development (built; restore, purge and empty; kept in the database, 60 at most) |
| The Command Center's own lists kept in Postgres: read from `/api/state`, each change sent to `/api/action` as `"records"` | System Administration | Operational (checked in the preview: `storage: postgres`, and the version went 1 → 2 with the first save) |
| Error log of the browser | System Administration | Operational |
| Market research, competitors, prices, trade data | Market Intelligence | Planned |
| Quotations, documents, contracts | Commercial Operations | Planned |
| Freight RFQ, inspections | Logistics & Control | Planned |
| Email, negotiation drafts | Communication Center | Planned |
| Messages (inbox): received and sent from the server, Persian text with the English written by `/api/translate`, send through `/api/message` | Communication Center | Pending Integration (needs `TELEGRAM_BOT_TOKEN` and a database for anything to arrive) |
| Research agent, automation | AI Intelligence | Planned |
| Security, MFA, AI settings | System Administration | Planned |

## What needs an outside account or a key

| Module | Needs | Where it comes from |
|---|---|---|
| Postgres, server-side records | `DATABASE_URL` | neon.tech |
| Server health and system status | the app's Run (the server itself) | this app |
| External AI answers | `AI_API_KEY` | platform.openai.com/api-keys |
| Email sending and reading | `SMTP_URL` and a domain | resend.com |
| Telegram messages | `TELEGRAM_BOT_TOKEN` | @BotFather |
| WhatsApp business | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | developers.facebook.com/docs/whatsapp |
| Web and places search | a search API key | Google Cloud |
| Trade data | a lawful data subscription | a trade data provider |

## What was already here, and was not touched

- `index.html`, `styles.css`, `app.js`, `content.js` — the public site.
- `irx-board.html` — the approved dashboard sheet.
- `server/` — the API, the tables, the RFQ intake, the risk rule.
- `irx-data.js` — the sample records, shared by the app and the server.
- The old dashboard files (`irx.css`, `irx.js`, `irx-app.js`, `irx-shell.js`,
  `irx-labels.js`) — dormant, left in place.

## Next phase

Sign-in, roles and Postgres behind the same pages, then RFQ, quotations and
the calculator saved to the database.
