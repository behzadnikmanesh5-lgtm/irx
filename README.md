# IRX — Iran Sourcing & Trade

One server app: the public catalogue, the command dashboard and the JSON API.

## Live now (no settings needed)

While the app's own publishing and Pages are unavailable, the site is served
straight from this repository, and a push updates it:

- Site: `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/index.html`
- Dashboard: `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/irx.html`
- Command Center (the app of Phase 1):
  `https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/irx-command.html`

`main` follows the latest commit; put a commit SHA in place of `main` for a
cached copy of one version. This is a free proxy over GitHub files, enough to
show the site and take inquiries by email or Formester; Netlify or a domain of
your own is the permanent address.

## Run

Tap **Run**. The server builds from the `Dockerfile` and serves:

| Path | What it is |
|---|---|
| `/` | Public catalogue and the RFQ form |
| `/irx.html` | The command dashboard |
| `/irx-command.html` | The Command Center app (Phase 1) |
| `/api/health` | Liveness and storage mode |
| `/api/state` | The whole IRX document |
| `/api/system` | Service status and what each service needs |
| `/api/action` | One command-center action |
| `/api/reset` | Restore the seed data |
| `/api/public/rfq` | Public RFQ form intake (rate limited) |
| `/api/public/supplier` | A supplier registers a product (rate limited) |
| `/api/public/showcase` | The approved products, with no supplier in them |
| `/api/intake` | The owner's queue of supplier files (session) |
| `/api/report` | The owner's own numbers, and the same as a CSV (session) |

## Configuration

Set these in the app's API keys, never in a file:

- `DATABASE_URL` — Postgres connection string. Without it the API keeps
  everything in memory and loses it on restart; the dashboard shows
  `Storage: memory`. With it, the tables are made at the first connection and
  the sample records written once, so nothing has to be migrated by hand.
- The Command Center's own records follow the same setting: it reads them from
  `/api/state` at start-up and sends each list it changes back to `/api/action`
  (`type: "records"`), so with `DATABASE_URL` and a signed-in owner its lists
  live in Postgres too; until then it keeps them in the browser and says so
  under Settings, Database & backup.
- `BACKUP_SIGNING_KEY` — 32 characters or more, random, and kept here only. Every
  backup is signed with it (HMAC-SHA256 over the file's checksum), and a restore
  is accepted only from a file whose signature matches. It is never written into a
  file, a reply or a log, and it is never inside the backup: a file that carried
  its own key would prove nothing, because whoever changed the file could sign it
  again. Without it no backup is made and no restore is accepted — closed, by
  design.
- `IRX_API_KEY` — optional. When set, `/api/action` and `/api/reset` need the
  header `x-irx-key`, which the dashboard does not send, so set it only once a
  sign-in exists.
- `OWNER_PASSWORD` — the owner's password for the sign-in. Set it and the server
  keeps a scrypt hash of it, signs a session cookie (HttpOnly, SameSite, Secure
  on https) and refuses a change without that session. Unset, with no
  `IRX_API_KEY` either, the server stays open as it was before.
- `OWNER_PASSWORD_HASH` — instead of the password: `salt:hash`, printed by
  `node server/auth.js hash '<password>'`; the password itself is then nowhere.
- `OWNER_NAME` — the name the session carries (default Behzad Nikmanesh).
- `SESSION_SECRET` — optional extra secret for the cookie's signature; change the
  password to end every session at once.
- `ANTHROPIC_API_KEY` — Claude for the dashboard's assistant; it is asked before
  ChatGPT, so this key alone is enough (console.anthropic.com/settings/keys).
- `TRIPO_API_KEY` (or `MESHY_API_KEY`) — the 3D design app: a key from Tripo
  (platform.tripo3d.ai) or Meshy (meshy.ai), so a product, the globe or a scene
  of the dashboard can be made in three dimensions from text and photos. The
  Communication hub shows whether the server can see it.
- The communication hub's channels, each a key card of its own:
  `TELEGRAM_BOT_TOKEN` (@BotFather, the bot an admin of both channels),
  `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_ID` (a verified WhatsApp Business number),
  `INSTAGRAM_TOKEN` (a business account with messaging access) and `SMTP_URL`
  (an email sending account). The dashboard's **Communication hub** shows which of
  them the server can see, and what each one still needs; a channel switches on
  with its key and nothing else changes.

Sign-in attempts: five per address per ten minutes, then 429; the last 30 are
kept and shown by `/api/auth/me`.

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
- The Command Center app: `irx-command.html` — one file with the interface
  dictionary (`T`, `MORE`), the nine sections and their pages (`NAV`), the views
  (`VIEWS`), the forms, the assistant and the globe. Its records are the sample
  records of `irx-data.js`; with `DATABASE_URL` and a signed-in owner they are
  read from and written to Postgres, and without it they stay in the browser. Which module works and which does not: `docs/STATUS.md`.
- The globe in the dashboard: `images/earth-map.jpg` wraps the sphere and
  `vendor/three.min.js` draws it; the ports and the routes from Bandar Abbas are
  in the script at the foot of `irx-board.html`. Without WebGL, or without that
  map, the photograph `images/earth-globe.jpg` shows in its place.
- Seed data for the dashboard and the API: `irx-data.js`, read by both.
- Action rules: `server/actions.js` — one branch per action.
- Tables: `server/db.js` (`SCHEMA`), written inside one transaction per change.

See `REPORT.md` for what is built, what remains and what needs access.
The proposal of the next steps, with cost, dependencies and a test for each:
`docs/ROADMAP.md`.

## Publish: Netlify (the static site)

`netlify.toml` is ready: publish directory `.`, and `/server/*`, `Dockerfile`
and `package.json` answer 404, so the API code is not part of the public site.

1. https://app.netlify.com/start → **Sign up with GitHub**.
2. **Add new site → Import an existing project → GitHub** →
   `behzadnikmanesh5-lgtm/irx`.
3. Build command: empty. Publish directory: `.`. Branch: `main`.
4. Deploy; the site is at `https://<name>.netlify.app`, the dashboard at
   `.../irx.html`.

Every push to `main` redeploys, so editing `content.js` and pushing is the
whole workflow. Netlify serves files only: the API and the database stay on
Cloud Run through the `Dockerfile`.

## Publish: GitHub Pages (if its settings are available)

Pages serves the same files, from the branch:

1. Open `https://github.com/behzadnikmanesh5-lgtm/irx/settings/pages`.
2. **Build and deployment → Source: Deploy from a branch**, branch `main`,
   folder `/ (root)`, then **Save**.
3. `https://behzadnikmanesh5-lgtm.github.io/irx/`, dashboard `.../irx.html`.

Use one address as the site's own and point your domain there, not both: two
copies of the same pages split search results.

