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
- **The order form: `content.js` → `SITE.form`.** Paste the embed link from
  Formester (your form → Share/Publish → Embed → the iframe `src`) and the site
  shows that form in place of its own. Or paste Formester's POST endpoint in
  `endpoint`. Both empty: the site uses the IRX request desk.
- Colours and type: `:root` in `irx.css` (dashboard) and `styles.css` (site).
- Seed data for the dashboard and the API: `irx-data.js`, read by both.
- Action rules: `server/actions.js` — one branch per action.
- Tables: `server/db.js` (`SCHEMA`), written inside one transaction per change.

See `REPORT.md` for what is built, what remains and what needs access.

## Publish on GitHub Pages

The site needs no build, and Pages is served either way:

- **Build and deployment → Source: Deploy from a branch** with branch `main`
  and folder `/ (root)`: Pages serves the files as they are, nothing else runs.
- **Source: GitHub Actions**: `.github/workflows/pages.yml` uploads the same
  files on every push to `main` (the deploy step simply has nothing to do when
  a branch is the source, and does not fail the run).

1. Open `https://github.com/behzadnikmanesh5-lgtm/irx/settings/pages`.
2. Pick one of the two sources above, then **Save**.
3. About a minute later the site is at
   `https://behzadnikmanesh5-lgtm.github.io/irx/`, the dashboard at
   `.../irx.html`.

Pages serves files only: the API and the database stay on Cloud Run through the
`Dockerfile`, and on Pages the dashboard runs on its local copy (it says
`No server · local copy`) while the order form uses Formester or the visitor's
email app.

