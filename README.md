# IRX — Iran Sourcing & Trade

One server app: the public catalogue, the command dashboard and the JSON API.

## Run

Tap **Run**. The server builds from the `Dockerfile` and serves:

| Path | What it is |
|---|---|
| `/` | Public catalogue and the RFQ form |
| `/irx.html` | The command dashboard |
| `/api/health` | Liveness and storage mode |
| `/api/state` | The whole IRX document |
| `/api/system` | Service status and what each service needs |
| `/api/action` | One command-center action |
| `/api/reset` | Restore the seed data |
| `/api/public/rfq` | Public RFQ form intake (rate limited) |

## Configuration

Set these in the app's API keys, never in a file:

- `DATABASE_URL` — Postgres connection string. Without it the API keeps
  everything in memory and loses it on restart; the dashboard shows
  `Storage: memory`.
- `IRX_API_KEY` — optional. When set, `/api/action` and `/api/reset` need the
  header `x-irx-key`, which the dashboard does not send, so set it only once a
  sign-in exists.

The dashboard shows which of these the server can actually see, under
**Integrations & status**: `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`,
`WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID`, `INSTAGRAM_TOKEN`, `DIVAR_TOKEN`,
`SMTP_URL`, `AI_API_KEY`.

## Where to change things

- **The site's own content: `content.js`** — brand line, contact details
  (email, Gmail, Telegram, WhatsApp, phone) and every product with its photo,
  specs, price and MOQ. An empty field is hidden, so a channel or a photo that
  is not ready yet never shows up empty on the site.
- Colours and type: `:root` in `irx.css` (dashboard) and `styles.css` (site).
- Seed data for the dashboard and the API: `irx-data.js`, read by both.
- Action rules: `server/actions.js` — one branch per action.
- Tables: `server/db.js` (`SCHEMA`), written inside one transaction per change.

See `REPORT.md` for what is built, what remains and what needs access.

## Publish on GitHub Pages

If the app's own publishing keeps failing, the static site goes live from GitHub
instead: `.github/workflows/pages.yml` publishes the public catalogue and the
dashboard on every push to `main`.

1. Sign in to GitHub in the app's settings.
2. Ask for the repository to be created and pushed.
3. The workflow runs, and the site is at
   `https://<account>.github.io/<repository>/` with the dashboard at
   `.../irx.html`.

What Pages can and cannot do: it serves files only, so the API, the central
database and the RFQ intake are not there. The dashboard then runs on its local
copy (it says `No server · local copy` above the page) and the RFQ form falls
back to the visitor's email app. The server, the database and the intake live on
Cloud Run through the `Dockerfile`.

