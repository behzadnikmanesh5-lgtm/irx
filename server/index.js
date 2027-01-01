/* IRX — HTTP server: the JSON API for the command center, the public RFQ
   intake for the website, and the static site itself. */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const store = require("./store.js");
const telegram = require("./telegram.js");
const translate = require("./translate.js");
const assistant = require("./assistant.js");
const risk = require("./risk.js");
const auth = require("./auth.js");
const accounts = require("./accounts.js");
const mfa = require("./mfa.js");
const scope = require("./scope.js");
const rbac = require("./rbac.js");
const requestEngine = require("./request.js");
const broker = require("./broker.js");
const taxonomy = require("./taxonomy.js");

const PORT = Number(process.env.PORT || 8080);
const STARTED_AT = new Date().toISOString();
const ROOT = path.resolve(__dirname, "..");
const WRITE_KEY = process.env.IRX_API_KEY || "";
/* A second key, for someone who may read and not write: an auditor, a partner, a
   lawyer who is sent the numbers. It is never accepted where a change is made. */
const READ_KEY = process.env.IRX_READ_KEY || "";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json"
};

/* The reports, the tools and the project's own notes stay off the public site:
   the site needs `content.js` and the pages, not its plans and secrets. */
const HIDDEN = ["/server/", "/package.json", "/package-lock.json", "/Dockerfile", "/.git/",
  "/.github/", "/docs/", "/tools/", "/REPORT.md", "/README.md", "/CREDITS.md", "/netlify.toml"];

/* The owner's own screens. They are refused to a visitor without the session,
   served by the server and not only by the page's own script: hiding a link is
   not access control. The sign-in page below stays open, or nobody could sign in. */
const OWNER_PAGES = ["/irx.html", "/irx-board.html", "/irx-command.html", "/irx-trade.html", "/irx-db.html",
  "/irx-accounts.html", "/irx-cost.html", "/irx-reps.html", "/irx-members.html", "/irx-odr.html"];

/* A policy written for what these pages really use: their own files, their own
   inline scripts and styles, their own images. Nothing is loaded from another
   host, so nothing from another host is allowed. It is sent in report-only mode
   for now, so a rule that is too tight cannot break a page while it is checked. */
const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "img-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "font-src 'self' data:",
  "form-action 'self'",
  /* The owner may paste an optional form embed (content.js SITE.form.embed):
     frames are allowed over https only, while the app itself loads no script
     or style from another host. */
  "frame-src 'self' https:",
  "frame-ancestors 'self'"
].join("; ");

/* Enforced headers. The CSP is sent enforced and beside it a report-only copy
   of the same policy, so a browser console still reports a rule that fires.
   X-Frame-Options is the second lock against framing beside frame-ancestors.
   Strict-Transport-Security is sent only on an https request (a forwarded
   proto of https), because a browser ignores it over plain http. */
function securityHeaders(req, res) {
  if (res.headersSent) return;
  try {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    res.setHeader("permissions-policy", "geolocation=(), microphone=(), camera=()");
    res.setHeader("content-security-policy", CSP);
    res.setHeader("content-security-policy-report-only", CSP);
    res.setHeader("x-frame-options", "SAMEORIGIN");
    if (String((req && req.headers && req.headers["x-forwarded-proto"]) || "")
      .toLowerCase().indexOf("https") === 0) {
      res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
    }
  } catch (err) {}
}

/* The one page a visitor without the session gets for the owner's screens: it
   signs in against the same route the app uses and reloads. It carries no
   record, no figure and no name. */
function signInPage() {
  return "<!DOCTYPE html><html lang=\"fa\" dir=\"rtl\"><head><meta charset=\"utf-8\" />" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />" +
    "<title>IRX — sign in</title><style>" +
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
    "background:#070f1e;color:#e9eff8;font-family:-apple-system,Helvetica,Arial,sans-serif}" +
    "main{width:min(92vw,340px);padding:26px;border:1px solid rgba(240,207,133,.28);" +
    "border-radius:14px;background:rgba(255,255,255,.03)}" +
    "h1{margin:0 0 4px;font-size:19px;color:#f0cf85}" +
    "p{margin:0 0 16px;font-size:13px;line-height:1.6;color:#9fb0c9}" +
    "input{width:100%;box-sizing:border-box;padding:12px;border-radius:9px;margin-bottom:10px;" +
    "border:1px solid rgba(255,255,255,.18);background:#0b1628;color:#e9eff8;font-size:16px}" +
    "button{width:100%;padding:12px;border:0;border-radius:9px;background:#f0cf85;color:#0b1628;" +
    "font-size:15px;font-weight:700;cursor:pointer}" +
    "#note{margin-top:12px;font-size:12px;color:#f0a0a0;min-height:16px}" +
    "</style></head><body><main><h1>IRX</h1>" +
    "<p>ورود مدیر / Owner sign-in</p>" +
    "<form id=\"f\"><input id=\"p\" type=\"password\" autocomplete=\"current-password\" " +
    "placeholder=\"رمز مدیر / password\" />" +
    /* The second factor is asked for only when the owner has turned it on, so the
       page never offers a field the server would ignore. */
    (auth.mfa() ? "<input id=\"c\" inputmode=\"numeric\" autocomplete=\"one-time-code\" " +
      "placeholder=\"کد ۶ رقمی / 6-digit code\" />" : "") +
    "<button type=\"submit\">ورود / Sign in</button></form>" +
    "<div id=\"note\"></div></main><script>" +
    "document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();" +
    "var n=document.getElementById('note');n.textContent='…';" +
    "fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({password:document.getElementById('p').value,code:(document.getElementById('c')||{value:''}).value})})" +
    ".then(function(r){return r.json().then(function(d){return{ok:r.ok,d:d};});})" +
    ".then(function(x){if(x.ok){location.reload();}else{n.textContent=(x.d&&x.d.error)||'sign-in failed';}})" +
    ".catch(function(){n.textContent='not reachable';});});" +
    "</script></body></html>";
}

/* Every question a guard asks is answered by table rules; two of them are written
   here because they speak HTTP and not a record: the owner's own cookie, and the one
   a page link carries. */

/* The one answer for "is this caller signed in": the session signature and, when the
   cookie points at a session record, that the record is still open. A lost phone is
   ended from /api/accounts/revoke, and the very next request is refused — a session
   list nobody enforces is a note, not a control. */
function signedIn(req) {
  return !auth.enabled() || Boolean(auth.session(req));
}

/* An account's session carries its own password and its own code; the cookie is the
   same signed shape as the owner's, with the session record inside it. */
function accountCookie(req, checked) {
  return auth.cookieHeader(req, { role: checked.role, mfa: checked.mfa,
    sid: checked.session, user: checked.account.name });
}

/* A read: the owner's session, the read key, or the open server as it was. A page
   request carries the cookie and no change header, which is why a read is not the
   test a write is. A live process with no identity at all is closed to reads of
   records too, as it is closed to writes: the one rule, not two. */
function reads(req) {
  if (auth.readKey(req, READ_KEY)) return true;
  if (auth.session(req)) return true;
  const env = store.environment();
  /* A process that has any identity is closed to a caller it cannot name: a write
     key alone is not an open server for reading, a blocked environment hands out
     no record, and a live process serves its records to its own session only. */
  if (env.blocked || env.production) return false;
  if (auth.enabled() || WRITE_KEY || READ_KEY) return false;
  return true;
}

/* The role the request acts with: the session's own, `auditor` for the read key,
   `service` for the write key, and `owner` for the legacy open install. server/rbac.js
   answers what that role may do. */
function roleOf(req) {
  const env = store.environment();
  /* A blocked or live environment with nothing configured has no identity to act
     with: it is not an open owner's server, so it answers no role and nothing is
     allowed. A signed-in account keeps its own role. */
  if ((env.blocked || env.production) && !auth.enabled() && !WRITE_KEY && !READ_KEY) return "";
  return auth.roleOf(req, WRITE_KEY, READ_KEY);
}

/* The primary owner's session: active USR-OWNER only. Account management, backup,
   restore, reset and database setup ask this, never the write key, the read key,
   the open install or a secondary owner-role account. */
function primaryOwner(req) {
  return auth.primaryOwner(req);
}

/* One gate, named by the right it needs. A refusal is 403 and names the permission,
   so a page can say which right is missing instead of "forbidden". */
function refuses(req, res, permission) {
  if (rbac.allows(roleOf(req), permission)) return false;
  /* A refusal is written down: the role, the right and the path (never a query
     string, a body or a record) go into the same trail as the changes, so an
     attempt to read another party's row is visible instead of silent. */
  try {
    const role = roleOf(req) || "";
    const cut = String(req && req.url || "").split("?")[0].slice(0, 120);
    const who = auth.session(req);
    const noted = store.recordEvent({ action: "access.denied", actor: (who && (who.accountId || who.user)) || role || "anonymous",
      role: role || "none", result: "refused", recordTable: "api", source: "http",
      note: permission + " " + cut });
    if (noted && typeof noted.catch === "function") noted.catch(function () {});
  } catch (err) { /* the trail never blocks the refusal itself */ }
  sendJSON(res, 403, { ok: false, permission: permission,
    error: "this role may not " + permission });
  return true;
}

/* The acts that cannot be undone ask for the second factor when one is set: a
   backup handed out whole, a restore, the database string, the seed reset. */
function needsCode(req, res) {
  if (auth.strong(req)) return false;
  sendJSON(res, 403, { ok: false, mfa: true,
    error: "this act needs your authenticator code: sign in again with it" });
  return true;
}

/* The relay: the rows that are due are tried on the channel their own row names,
   one at a time, and each answer is written down in its own transaction. A channel
   that is not configured is not an attempt: the row keeps its place and its count,
   and the reason is said instead of a delivery that never happened. */
let relayBusy = false;

async function relayOutbox(limit) {
  /* One relay at a time in this process: the timer and a tap on "try now" must not
     both pick the same row before the first has written its answer, which would hand
     one message to the channel twice. */
  if (relayBusy) return { ok: true, busy: true, due: 0, sent: 0, failed: 0, waiting: 0, results: [] };
  relayBusy = true;
  try {
    return await relayRows(limit);
  } finally {
    relayBusy = false;
  }
}

async function relayRows(limit) {
  const rows = store.outboxDueAt(Date.now(), limit);
  const out = { ok: true, due: rows.length, sent: 0, failed: 0, waiting: 0, results: [] };
  for (const row of rows) {
    if (row.channel === "telegram" && telegram.configured() && row.to) {
      try {
        await telegram.send(row.to, row.body);
        const marked = await store.outboxMarked(row.id, { ok: true });
        out.sent += 1;
        out.results.push({ id: row.id, status: marked.status || "sent" });
      } catch (err) {
        const marked = await store.outboxMarked(row.id, { ok: false,
          error: String((err && err.message) || "telegram refused it").slice(0, 200) });
        out.failed += 1;
        out.results.push({ id: row.id, status: marked.status || "failed" });
      }
      continue;
    }
    out.waiting += 1;
    out.results.push({ id: row.id, status: row.status,
      waiting: row.channel === "telegram"
        ? "TELEGRAM_BOT_TOKEN is not set: the message waits for a channel"
        : "no sender is configured for " + row.channel });
  }
  return out;
}

/* One small limiter for the public form: 10 accepted requests per address per
   hour. A request refused for what it says — no address, or a weapon — is not
   counted: it did not use up the allowance of a real buyer. */
const hits = new Map();
const HOUR = 60 * 60 * 1000;

function recentHits(address) {
  const now = Date.now();
  const list = (hits.get(address) || []).filter(function (at) {
    return now - at < HOUR;
  });
  hits.set(address, list);
  return list;
}

/* Is the allowance of this address used up? Nothing is counted here. */
function overLimit(address) {
  return recentHits(address).length >= 10;
}

/* One accepted request, counted. */
function countHit(address) {
  const list = recentHits(address);
  list.push(Date.now());
  hits.set(address, list);
  if (hits.size > 2000) hits.clear();
}

function limited(address) {
  const list = recentHits(address);
  list.push(Date.now());
  hits.set(address, list);
  if (hits.size > 2000) hits.clear();
  return list.length > 10;
}

/* A change is a write, and a session left open on a shared phone is not a
   licence to rewrite the records in a loop: the owner's own screens send a
   handful when a page loads, so the ceiling is high, but it is a ceiling. */
const writes = new Map();
const MINUTE = 60 * 1000;

function tooManyWrites(address) {
  const now = Date.now();
  const list = (writes.get(address) || []).filter(function (at) {
    return now - at < MINUTE;
  });
  list.push(now);
  writes.set(address, list);
  if (writes.size > 2000) writes.clear();
  return list.length > 120;
}

/* The room routes of a role account: a session left open is not a licence to
   write in a loop either. The four rooms and disclosure share one allowance
   of their own, kept apart from the owner's /api/action allowance, so one
   account cannot spend the other's. A higher ceiling than /api/action because
   a negotiation is a conversation. */
const roomWrites = new Map();

function tooManyRoomWrites(address) {
  const now = Date.now();
  const list = (roomWrites.get(address) || []).filter(function (at) {
    return now - at < MINUTE;
  });
  list.push(now);
  roomWrites.set(address, list);
  if (roomWrites.size > 2000) roomWrites.clear();
  return list.length > 240;
}

/* ---- the request id and the structured failure line ----
   Every answer carries an id in `x-irx-request-id`, and a failed JSON answer
   names the same id in its body (`requestId`): the id is random and ordered by
   time only, so it names this request and nothing else — no account, no address,
   no record, no header and no body. A page can show the id beside the error and
   the owner finds the one line in the server log with the same id; the line has
   the method, the path without its query string (a search or a token in a query
   never reaches the log), the status and the time. A successful answer keeps
   its body as the route wrote it; a failed one only gains that one field. ---- */
function nextRequestId() {
  return "RQ-" + Date.now().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(3).toString("hex").toUpperCase();
}

function logPath(url) {
  const cut = String(url || "").split("?")[0].split("#")[0];
  /* A path segment that is an e-mail, or a long opaque id (a token, a hash, an
     account key pasted into the path), is masked before it reaches the log:
     what a segment is stays, the route is still found by its own name, and no
     address, token or account id is written down. A short record id (REQ-…,
     AUC-…) stays, so the line still names the record the answer was about. */
  const masked = cut.split("/").map(function (part) {
    if (!part) return part;
    if (part.indexOf("@") !== -1) return "[email]";
    if (/^[A-Za-z0-9_-]{24,}$/.test(part)) return "[id]";
    return part;
  }).join("/");
  return masked.slice(0, 120);
}

function sendJSON(res, status, body) {
  let out = body;
  if (status >= 400 && body && typeof body === "object" && !Array.isArray(body) &&
      !body.requestId) {
    let rid = "";
    try { rid = String(res.getHeader("x-irx-request-id") || ""); } catch (err) {}
    if (rid) out = Object.assign({}, body, { requestId: rid });
  }
  const text = JSON.stringify(out);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(text)
  });
  res.end(text);
}

function readBody(req, max) {
  const limit = Number(max) || 20000;
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", function (err) {
      reject(err);
    });
  });
}

/* Who may change a record: the owner's session (signed in with the password on
   the server), or the write key; with neither set the server stays open, as it
   was, so nothing that works today stops working. A change made with a session
   must come from this page's own fetch, never from another site. */
function authorized(req) {
  if (!auth.canEdit(req, WRITE_KEY)) return false;
  if (!auth.sameOrigin(req)) return false;
  /* A live process with no identity set is closed for writing: with neither the
     owner's password nor a write key, anyone who can reach the page could
     otherwise rewrite every record. A preview, a blocked process, and a process
     with a password or a key are unchanged; reading is not touched here. */
  const env = store.environment();
  if (env.production && !auth.enabled() && !WRITE_KEY) return false;
  return true;
}

/* The client's address: the last hop of the forwarded chain is the one our own
   proxy wrote; anything before it can be typed by the client, so a prefix is
   never trusted — otherwise a wrong password could be retried without end. */
function clientAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "");
  const parts = forwarded.split(",").map(function (part) {
    return part.trim();
  }).filter(Boolean);
  if (parts.length) return parts[parts.length - 1];
  return String(req.socket.remoteAddress || "unknown");
}

/* What to do about a failed connection, in one short line, so a reason code
   becomes an action: the string is copied again, its password reset, or the
   project woken. */
function fixHint(reason, en) {
  const lines = {
    credentials: [
      "رشته پذیرفته نشد: در نیون → Connect رشته را با دکمهٔ Copy دوباره بگیر، یا رمز نقش neondb_owner را بازنشانی کن.",
      "The string was refused: in Neon → Connect copy it again with the Copy button, or reset the neondb_owner role's password."
    ],
    dns: [
      "میزبان پیدا نشد: رشته را کامل و بدون دست‌کاری دوباره بردار.",
      "The host was not found: copy the whole string again, unedited."
    ],
    tls: [
      "گواهی امن پذیرفته نشد: رشته را همراه sslmode=require بردار.",
      "The secure connection was refused: copy the string with sslmode=require."
    ],
    timeout: [
      "سرور پاسخ نداد: پروژهٔ رایگان می‌خوابد؛ چند ثانیه بعد دوباره Run بزن.",
      "The server did not answer: a free project sleeps; tap Run again in a few seconds."
    ],
    refused: [
      "اتصال رد شد: در کنسول نیون پروژه را بیدار کن و دوباره Run بزن.",
      "The connection was refused: wake the project in the Neon console, then Run again."
    ]
  };
  const pair = lines[reason];
  return pair ? (en ? pair[1] : pair[0]) : "";
}

function integrations(snap) {
  const has = function (name) {
    return Boolean(process.env[name]);
  };
  const stored = snap && snap.storage === "postgres";
  const reason = (snap && snap.reason) || "";

  return [
    {
      key: "owner",
      name: "Owner sign-in",
      status: auth.enabled() || Boolean(WRITE_KEY),
      vars: ["OWNER_PASSWORD", "OWNER_PASSWORD_HASH"],
      needsFa: "رمز Bootstrap/بازیابی مالک را در OWNER_PASSWORD بگذار، یا هش آن را در OWNER_PASSWORD_HASH، تا حساب USR-OWNER ساخته و ورود حساب‌محور فعال شود.",
      needsEn: "Put the owner Bootstrap/recovery password in OWNER_PASSWORD, or its hash in OWNER_PASSWORD_HASH, so USR-OWNER is seeded and account sign-in is on.",
      link: "https://github.com/behzadnikmanesh5-lgtm/irx#configuration"
    },
    {
      key: "database",
      name: "Central database",
      status: stored,
      configured: has("DATABASE_URL"),
      reason: reason,
      vars: ["DATABASE_URL"],
      needsFa: stored
        ? "متصل است و رکوردها در Postgres نوشته می‌شوند."
        : (has("DATABASE_URL")
          ? "DATABASE_URL تنظیم شده ولی اتصال برقرار نشد" + (reason ? " (" + reason + ")" : "") +
            "؛ رکوردها فقط در حافظه‌اند و با ری‌استارت پاک می‌شوند. " + fixHint(reason)
          : "یک دیتابیس رایگان Postgres در neon.tech بساز و رشته اتصال را در DATABASE_URL بگذار."),
      needsEn: stored
        ? "Connected; records are written to Postgres."
        : (has("DATABASE_URL")
          ? "DATABASE_URL is set but the connection failed" + (reason ? " (" + reason + ")" : "") +
            "; records stay in memory and are lost on restart. " + fixHint(reason, true)
          : "Create a free Postgres database at neon.tech and put its connection string in DATABASE_URL."),
      link: "https://neon.tech"
    },
    {
      key: "telegram",
      name: "Telegram",
      status: has("TELEGRAM_BOT_TOKEN"),
      vars: ["TELEGRAM_BOT_TOKEN"],
      needsFa: "توکن ربات از BotFather و ادمین بودن ربات در کانال عمومی و کانال خصوصی.",
      needsEn: "A bot token from BotFather and the bot as admin in the public and private channels.",
      link: "https://t.me/BotFather"
    },
    {
      key: "whatsapp",
      name: "WhatsApp Business",
      status: has("WHATSAPP_TOKEN") && has("WHATSAPP_PHONE_ID"),
      vars: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID"],
      needsFa: "حساب WhatsApp Business، شماره تأییدشده و توکن دائمی Meta.",
      needsEn: "A WhatsApp Business account, a verified number and a permanent Meta token.",
      link: "https://developers.facebook.com/docs/whatsapp"
    },
    {
      key: "model3d",
      name: "3D design",
      status: has("TRIPO_API_KEY") || has("MESHY_API_KEY"),
      vars: ["TRIPO_API_KEY", "MESHY_API_KEY"],
      needsFa: "یک کلید از سرویس طراحی و ساخت سه‌بعدی (Tripo یا Meshy) تا محصول، کره و صحنهٔ داشبورد سه‌بعدی ساخته شود.",
      needsEn: "A key from a 3D design and generation service (Tripo or Meshy), so a product, a globe or a dashboard scene can be made in three dimensions.",
      link: "https://platform.tripo3d.ai"
    },
    {
      key: "database_dev",
      name: "Development database (restore only)",
      status: Boolean(String(process.env.DATABASE_URL_DEV || "").trim()),
      configured: Boolean(process.env.DATABASE_URL_DEV),
      vars: ["DATABASE_URL_DEV"],
      needsFa: "یک شاخهٔ جدا در نیون و رشتهٔ آن در DATABASE_URL_DEV؛ تا نباشد هیچ بازیابی اجرا نمی‌شود و دیتابیس اصلی فقط خوانده می‌شود.",
      needsEn: "A separate Neon branch and its string in DATABASE_URL_DEV; without it no restore runs and the live database is only read.",
      link: "https://console.neon.tech"
    },
    {
      key: "instagram",
      name: "Instagram",
      status: has("INSTAGRAM_TOKEN"),
      vars: ["INSTAGRAM_TOKEN"],
      needsFa: "صفحه تجاری، اتصال به Meta App و توکن دسترسی پیام دایرکت.",
      needsEn: "A business account, a Meta app with messaging access and its access token.",
      link: "https://developers.facebook.com/docs/instagram-api"
    },
    {
      key: "divar",
      name: "Divar",
      status: has("DIVAR_TOKEN"),
      vars: ["DIVAR_TOKEN"],
      needsFa: "دیوار API عمومی ندارد؛ باید مجوز رسمی بگیری یا منابع مجاز را دستی بررسی کنیم.",
      needsEn: "Divar has no public API; official permission is needed, or the allowed sources are read manually.",
      link: "https://divar.ir"
    },
    {
      key: "email",
      name: "Email (SMTP)",
      status: has("SMTP_URL"),
      vars: ["SMTP_URL"],
      needsFa: "یک سرویس ارسال ایمیل و دامنه رسمی IRX.",
      needsEn: "An email sending service and the official IRX domain.",
      link: "https://resend.com"
    },
    {
      key: "ai",
      name: "AI provider",
      status: has("AI_API_KEY"),
      vars: ["AI_API_KEY"],
      needsFa: "کلید یک سرویس مدل زبانی برای تحلیل، ترجمه و خلاصه‌سازی.",
      needsEn: "A language-model API key for analysis, translation and summaries.",
      link: "https://platform.openai.com/api-keys"
    }
  ];
}

async function serveStatic(req, res, pathname) {
  let clean;
  try {
    clean = decodeURIComponent(pathname);
  } catch (err) {
    res.writeHead(400);
    res.end("Bad request");
    return;
  }

  if (clean === "/" || clean === "") clean = "/index.html";
  /* A folder asks for its own index: /products/ is /products/index.html. */
  if (clean.slice(-1) === "/") clean += "index.html";
  else if (clean.indexOf(".") === -1) clean += "/index.html";
  if (clean.indexOf("..") !== -1) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  for (let i = 0; i < HIDDEN.length; i += 1) {
    if (clean.indexOf(HIDDEN[i]) === 0) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
  }

  /* The owner's screens show business records, so the server refuses them
     without the session; the public site, the product pages and the sign-in
     page stay open. Refusing here, not only in the page's own script, is what
     makes it access control rather than a hidden link. */
  if (auth.enabled() && !auth.session(req) && OWNER_PAGES.indexOf(clean) !== -1) {
    res.writeHead(401, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(signInPage());
    return;
  }

  /* The owner's screens are not only the owner's: the right table says which role
     may open them, so a seller without `page:owner` is refused the page itself and
     not only its link. The command center is also the page of the held evidence
     queue: compliance, which holds `held:read`, opens it and reads that queue. */
  const pageRight = rbac.allows(roleOf(req), "page:owner") ||
    (clean === "/irx-command.html" && rbac.allows(roleOf(req), "held:read"));
  if (OWNER_PAGES.indexOf(clean) !== -1 && !pageRight) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("Forbidden: this role may not open this page");
    return;
  }

  const file = path.join(ROOT, clean);
  if (path.relative(ROOT, file).startsWith("..")) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const type = TYPES[path.extname(file).toLowerCase()];
  if (!type) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  fs.readFile(file, function (err, buffer) {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-cache",
      "content-length": buffer.length
    });
    res.end(buffer);
  });
}

/* The fingerprint of the development database the owner approved before a
   migration: a short hash of its host and its database, so the health page can
   show which database it is without a host, a user or a password. */
function devFingerprint() {
  const raw = String(process.env.DATABASE_URL_DEV || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname || "";
    const database = (parsed.pathname || "").replace(/^\//, "");
    if (!host || !database) return "";
    return require("crypto").createHash("sha256")
      .update(host + "/" + database).digest("hex").slice(0, 10);
  } catch (err) {
    return "";
  }
}

async function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = url.pathname;
  securityHeaders(req, res);
  /* A signed cookie whose session this process has not loaded yet (a restart, a
     second instance) is looked up once, so the owner is not signed out by a Run. */
  const cookieSid = auth.sidOf(req);
  if (cookieSid) await accounts.refresh(cookieSid);

  /* ---- a read-only diagnosis of the network: does this container resolve
     names at all, and does the database's host resolve? No secret is shown:
     the host is shortened, and only an error code comes back. It is the owner's
     own diagnostic, because the masked host is still a map of the install. ---- */
  if (pathname === "/api/net") {
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "system:read")) return;
    const dns = require("dns").promises;
    /* The diagnosis reads the connection this process would really use, which is
       the same choice the store makes: the development one in a preview, the live
       one in production, and nothing in a blocked environment. A preview never
       shows the live host. */
    const environment = store.environment();
    const raw = environment.blocked ? ""
      : String((environment.sandboxed ? process.env.DATABASE_URL_DEV : process.env.DATABASE_URL) || "").trim();
    /* Quotes, a stray space or the variable's own name in front are taken off
       first, since that is the common paste mistake, and the shape is then
       judged on what is left. */
    const value = raw
      .replace(/^["'`\u2018\u2019\u201c\u201d]+|["'`\u2018\u2019\u201c\u201d]+$/g, "")
      .replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, "")
      .trim();
    /* A string copied from a guide still holds USER, PASSWORD, HOST or DBNAME:
       that is reported as one flag, and no part of the value is shown. */
    const placeholder = /USER|PASSWORD|DBNAME|HOST|xxxx/i.test(value);
    let shape = "absent";
    let host = "";
    if (raw) {
      if (!value) shape = "empty";
      else if (!/^postgres(ql)?:\/\//i.test(value)) shape = "no-scheme";
      else {
        try {
          host = new URL(value).hostname || "";
          shape = host ? "ok" : "no-host";
        } catch (err) {
          shape = "invalid";
        }
      }
    }
    const masked = host
      ? (host.length > 14 ? host.slice(0, 6) + "…" + host.slice(-6) : host)
      : "";
    const probes = ["example.com", "api.telegram.org", "neon.tech"];
    const outbound = await Promise.all(probes.map(async function (name) {
      try {
        await dns.lookup(name);
        return { host: name, ok: true };
      } catch (err) {
        return { host: name, ok: false, code: err.code || "error" };
      }
    }));
    let database = { shape: shape, resolves: null, code: "", placeholder: placeholder };
    if (host) {
      database.host = masked;
      try {
        await dns.lookup(host);
        database.resolves = true;
      } catch (err) {
        database.resolves = false;
        database.code = err.code || "error";
      }
    }
    sendJSON(res, 200, { ok: true, outbound: outbound, database: database });
    return;
  }

  /* ---- the dependency block of the health line: what this process needs to
     keep the company's records and whether it has it. No host, no user and no
     string: one word for the storage and booleans. A live process needs its
     database — it never keeps its records in memory — so a missing or broken
     database makes the health line 503; a preview process documents its memory
     fallback and still answers 200. A dependency that is not required still
     says whether it is there. Nothing else is a dependency today. ---- */
  function dependencies(snap, env) {
    const stored = Boolean(snap) && snap.storage === "postgres";
    return {
      database: {
        required: Boolean(env && env.production),
        ok: stored,
        storage: (snap && snap.storage) || "memory",
        reason: stored ? "" : String((snap && snap.reason) || "").slice(0, 160)
      }
    };
  }
  function dependenciesReady(deps) {
    return Object.keys(deps).every(function (name) {
      const one = deps[name] || {};
      return one.ok === true || one.required !== true;
    });
  }

  if (pathname === "/api/health") {
    const snap = store.snapshot();
    const env = store.environment();
    const deps = dependencies(snap, env);
    const ready = dependenciesReady(deps);
    sendJSON(res, ready ? 200 : 503, {
      ok: ready,
      dependencies: deps,
      storage: snap.storage,
      version: snap.version,
      auth: auth.enabled(),
      /* Which environment this process says it is, and whether it is blocked or a
         sandbox. A word and two booleans: no host, no database, no string. */
      env: env.mode,
      /* When this process started: a restart test reads it before and after a
         redeploy, and a changed value is the proof that the process was replaced. */
      started: STARTED_AT,
      sandboxed: env.sandboxed,
      blocked: env.blocked,
      /* Which development database this process would migrate: a short
         fingerprint of it, for the owner to check and approve once. */
      dev: devFingerprint(),
      /* How many changes were kept, how many really reached the database, and
         whether a connection exists: three numbers, no host and no record. */
      writes: snap.writes,
      saves: snap.saves,
      pool: snap.pool,
      /* Whether the trade core's own tables are there: a database without the
         migration keeps the case, the offers and the bids in this process only,
         and the page must be able to say so. */
      trade: Boolean(snap.trade),
      /* The same for the deal's road and an offer's cost lines: without the
         proposed 004 the stage is still kept, and the rest of the road is in
         this process only. */
      road: Boolean(snap.road),
      cost: Boolean(snap.cost),
      /* Whether the person a row belongs to has its own column (the proposed 005),
         and how many of the five indexes that file creates are there. */
      owner: Boolean(snap.owner),
      ownerIndexes: { present: Number(snap.indexes || 0), expected: 5 },
      /* The outbox in one line: whether its rows reach a table, and what is waiting
         in it. Numbers and a flag, no message and no recipient. */
      outbox: { durable: Boolean(snap.outbox && snap.outbox.durable),
        queued: (snap.outbox && snap.outbox.queued) || 0,
        sent: (snap.outbox && snap.outbox.sent) || 0,
        dead: (snap.outbox && snap.outbox.dead) || 0 }
    });
    return;
  }

  /* Which services the server can see is the owner's own picture of the install:
     a visitor does not need it, and an anonymous caller reading it is a map of
     the stack. The dashboard asks for it with the owner's session. */
  if (pathname === "/api/system") {
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "system:read")) return;
    const snap = store.snapshot();
    sendJSON(res, 200, {
      ok: true,
      storage: snap.storage,
      version: snap.version,
      writeKey: Boolean(WRITE_KEY),
      integrations: integrations(snap)
    });
    return;
  }

  /* ---- the pilot readiness reading: one answer about this process and its
     database from the facts the server already holds. No secret, no host and
     no record is in it; a role that reads reports reads it. The path is kept
     apart from /api/readiness, which serves docs/READINESS-REPORT.md. ---- */
  if (pathname === "/api/pilot-readiness") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "report:read")) return;
    try {
      sendJSON(res, 200, await store.readinessRead({ who: personOf(req) }));
    } catch (err) {
      console.error("[irx] the readiness reading could not be taken:", err.message);
      sendJSON(res, 500, { ok: false, error: "the readiness reading could not be taken" });
    }
    return;
  }

  /* ---- the data-bank status: aggregate counts, sample vs unflagged, coverage
     and last update. No name, contact, message body or secret is in it. ---- */
  if (pathname === "/api/data-status") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "report:read")) return;
    try {
      const status = await store.dataStatus({ who: personOf(req) });
      sendJSON(res, status.ok ? 200 : (status.status || 403), status);
    } catch (err) {
      console.error("[irx] the data-bank status could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the data-bank status could not be read" });
    }
    return;
  }

  /* ---- the owner's sign-in: the password is checked here, the cookie is
     signed, and every attempt is written down. ---- */
  if (pathname === "/api/auth/me") {
    /* A read, and only a read: the record is handed out, never changed, so a
       method that is not GET is refused with the one it may use. This is the one
       route a visitor may call, because it is where a page learns whether it is
       signed in at all; it carries no record for a caller the server cannot name. */
    if (req.method !== "GET") {
      res.setHeader("allow", "GET");
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const who = auth.session(req);
    /* The last sign-in attempts are the owner's own record: each one carries the
       address it came from, so a caller who is not signed in is told only how many
       there are, never who signed in from where. A session cookie is a pointer to a
       session record, so what it carries is read from the record and never from the
       cookie itself: ending a session in server/accounts.js ends it at once. */
    const opened = who && store.sessionLive(who.sid);
    const role = opened ? opened.role : "";
    sendJSON(res, 200, {
      ok: true,
      configured: auth.enabled(),
      signedIn: Boolean(who && opened),
      open: !auth.enabled() && !WRITE_KEY,
      user: who ? who.user : "",
      /* What the session acts with, and what the server asks of it: the role, the
         second factor, and how long a session lasts. A page that shows the sign-out
         beside the role reads all three from here rather than guessing. */
      role: role,
      rights: opened ? rbac.rights(role) : [],
      partyId: who ? String(who.partyId || "") : "",
      /* The supplier file this session is linked to and answers: read from the
         session record, so a page never carries it in the cookie. */
      intakeId: who ? String(who.intakeId || "") : "",
      /* The representative this session belongs to: read from the session
         record, so the page names the repId its account was invited for. */
      repId: who ? String(who.repId || "") : "",
      mfa: who ? Boolean(who.mfa) : auth.mfa(),
      csrf: who && who.sid ? auth.csrfToken(who.sid) : "",
      sessionHours: auth.hours(),
      storage: store.mode(),
      readKey: Boolean(READ_KEY),
      recent: who ? auth.audit() : [],
      recentCount: auth.audit().length
    });
    return;
  }

  if (pathname === "/api/auth/login") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const address = clientAddress(req);
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }

    /* An account's own sign-in, when the caller names one. It is the same gate as
       the owner's: the password, then the account's own code when it has one, and
       the session carries the role of that account and not the owner's. */
    if (body && body.email) {
      const checked = await store.accountSignin({ email: body.email,
        password: body.password, code: body.code, address: address });
      if (!checked.ok) {
        auth.note("account sign-in refused", address);
        sendJSON(res, checked.status || 401, { ok: false, mfa: Boolean(checked.mfa),
          code: checked.code || undefined, error: checked.error });
        return;
      }
      res.setHeader("set-cookie", [accountCookie(req, checked),
        auth.csrfHeader(req, checked.session || "")]);
      auth.note("account signed in", address);
      sendJSON(res, 200, { ok: true, account: checked.account, user: checked.account.name,
        role: checked.role, mfa: checked.mfa, hours: checked.hours, storage: checked.storage,
        csrf: auth.csrfToken(checked.session || "") });
      return;
    }

    const result = await auth.login(body && body.password, address, body && body.code);
    if (!result.ok) {
      sendJSON(res, result.status || 401, { ok: false, mfa: Boolean(result.mfa),
        code: result.code || undefined, error: result.error });
      return;
    }
    let opened = null;
    try {
      opened = await store.sessionStart({ uid: "USR-OWNER", address: address });
    } catch (err) {
      console.error("[irx] the owner session could not be opened:", (err && err.message) || err);
    }
    if (!opened) {
      sendJSON(res, 403, { ok: false, code: "owner_inactive",
        error: "the owner account is not active" });
      return;
    }
    res.setHeader("set-cookie", [auth.cookieHeader(req, { role: opened.role,
      mfa: result.mfa, sid: opened.id, user: result.user }), auth.csrfHeader(req, opened.id)]);
    sendJSON(res, 200, { ok: true, user: result.user, role: opened.role, mfa: result.mfa,
      hours: auth.hours(), session: opened.id, csrf: auth.csrfToken(opened.id) });
    return;
  }

  /* ---- the accounts: who they are, which role, and what they may do ---- */

  if (pathname === "/api/accounts") {
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "account:read")) return;
    try {
      if (req.method === "GET") {
        sendJSON(res, 200, { ok: true, storage: store.mode(), roles: rbac.NAMES,
          secondFactor: rbac.SECOND_FACTOR, accounts: await store.accountList() });
        return;
      }
      /* A change to an account is the primary owner's own act: no other role or
         secondary owner may give itself a role, and the second factor is asked for
         where the account has one. */
      if (!authorized(req) || !primaryOwner(req)) {
        sendJSON(res, 403, { ok: false, permission: "account:write",
          error: "only the primary owner manages accounts" });
        return;
      }
      if (needsCode(req, res)) return;
      let body = null;
      try {
        const raw = await readBody(req);
        body = raw ? JSON.parse(raw) : null;
      } catch (err) {
        sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
        return;
      }
      const action = String((body && body.action) || "");
      let made = null;
      if (action === "invite") made = await store.accountInvite(body);
      else if (action === "role") made = await store.accountRole(body);
      else if (action === "active") made = await store.accountActive(body);
      else if (action === "remove") made = await store.accountRemove(body.id);
      else if (action === "password") made = await store.accountPassword(body);
      else if (action === "mfa-start") made = await store.accountMfaStart(body.id);
      else if (action === "mfa-confirm") made = await store.accountMfaConfirm(body);
      else {
        sendJSON(res, 400, { ok: false,
          error: "action must be invite, role, active, remove, password, mfa-start or mfa-confirm" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] account change failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the account could not be changed" });
    }
    return;
  }

  if (pathname === "/api/accounts/accept") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* An invitation is a token in a link, not a session: this is the one account
       route that is open, and the token is what proves the right to use it. */
    if (limited(String(clientAddress(req)))) {
      sendJSON(res, 429, { ok: false, error: "too many attempts, try again in an hour" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.accountAccept(body);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] invitation failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the invitation could not be accepted" });
    }
    return;
  }

  if (pathname === "/api/accounts/sessions") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "account:read")) return;
    const role = roleOf(req);
    const asked = String(url.searchParams.get("account") || "").trim();
    if (asked.length > 80) {
      sendJSON(res, 400, { ok: false, error: "the account id is at most 80 characters" });
      return;
    }
    /* A person reads their own sessions; only the owner and a manager read
       everyone's, because "who is signed in where" is a map of the company. The
       account is named by its stable id (uid), never by a display name: two
       accounts may carry the same name, and the session record is kept by uid. */
    const mine = auth.session(req);
    const myUid = String((mine && mine.accountId) || "");
    const seesAll = role === "owner" || role === "manager";
    if (!seesAll && asked && asked !== myUid) {
      sendJSON(res, 403, { ok: false, permission: "account:read",
        error: "another person's sessions are not yours to read" });
      return;
    }
    const listUid = asked || (seesAll ? "" : myUid);
    sendJSON(res, 200, { ok: true, storage: store.mode(),
      sessions: store.sessionList(listUid) });
    return;
  }

  if (pathname === "/api/accounts/revoke") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!primaryOwner(req)) {
      sendJSON(res, 403, { ok: false, permission: "account:write",
        error: "only the primary owner ends sessions" });
      return;
    }
    if (refuses(req, res, "account:write")) return;
    if (needsCode(req, res)) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    /* Ending one session or every session of one account is how a lost phone stops
       being a key. It takes effect in this process at once. */
    if (body && body.id && !body.uid) {
      sendJSON(res, 200, Object.assign({ ok: true }, await store.sessionEnd(body.id)));
      return;
    }
    if (body && body.uid) {
      const made = await store.sessionRevokeAll(String(body.uid));
      auth.note("session ended by the owner", clientAddress(req));
      sendJSON(res, 200, Object.assign({ ok: true, storage: store.mode() }, made));
      return;
    }
    sendJSON(res, 400, { ok: false, error: "name a session (id) or an account (uid)" });
    return;
  }

  if (pathname === "/api/auth/logout") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* Signing out ends the session record as well as clearing the cookie: a list of
       open sessions that still shows the ones that signed out is not a record of who
       is signed in. */
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "same-origin request required" });
      return;
    }
    const who = auth.session(req);
    if (who && who.sid) await store.sessionEnd(who.sid);
    auth.note("signed out", clientAddress(req));
    res.setHeader("set-cookie", [auth.clearHeader(req), "irx_csrf=; Path=/; SameSite=Lax; Max-Age=0"]);
    sendJSON(res, 200, { ok: true });
    return;
  }

  /* The owner types the connection string once in the app's own screen; it is
     tried at once, and only a working one is kept. It never appears in a reply,
     a log or a file. */
  if (pathname === "/api/setup/database") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!auth.enabled() || !auth.session(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "same-origin request required" });
      return;
    }
    if (!primaryOwner(req)) {
      sendJSON(res, 403, { ok: false, permission: "account:write",
        error: "only the primary owner changes the database connection" });
      return;
    }
    if (refuses(req, res, "account:write")) return;
    if (needsCode(req, res)) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      /* The dev branch's string is typed on the same screen and kept for this
         process only; it is tried before it is kept. */
      if (body && body.dev) {
        const devResult = await require("./backup.js").setDev(body.url);
        if (!devResult.ok) {
          sendJSON(res, 400, { ok: false, error: devResult.error });
          return;
        }
        auth.note("development database connected", clientAddress(req));
        sendJSON(res, 200, Object.assign({ ok: true, dev: true }, devResult));
        return;
      }
      const result = await store.connectWith(body && body.url);
      if (!result.ok) {
        sendJSON(res, 400, { ok: false, error: result.error });
        return;
      }
      auth.note("database connected", clientAddress(req));
      sendJSON(res, 200, result);
    } catch (err) {
      console.error("[irx] database connect failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the connection failed" });
    }
    return;
  }

  /* ---- comparing the offers on one case: the rule is server/quote.js's, and this
     route only hands it the case and the offers that hang on it. It reads, it
     needs the owner's session, and it chooses nobody: `choice` stays empty,
     because the decision is the owner's. A price in another currency, an offer
     whose date has passed or a quantity smaller than the case's is named as the
     reason it is out, never quietly dropped. ---- */
  if (pathname === "/api/quote-compare") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "quote:read")) return;
    const quoteActor = personOf(req);
    if (!scope.canCompareQuotes(quoteActor)) {
      sendJSON(res, 403, { ok: false, permission: "records:all",
        error: "quote comparison needs a verified buyer-to-case scope; this account is not linked to one" });
      return;
    }
    const askedFor = String(url.searchParams.get("request") || "").trim();
    if (!askedFor) {
      sendJSON(res, 400, { ok: false, error: "name the case: ?request=REQ-…" });
      return;
    }
    const quote = require("./quote.js");
    const snap = store.snapshot();
    const data = (snap && snap.data) || {};
    const id = askedFor.indexOf("REQ-") === 0 ? askedFor : "REQ-" + askedFor;
    const found = (data.requests || []).filter(function (one) { return one.id === id; })[0];
    if (!found) {
      sendJSON(res, 404, { ok: false, error: "unknown case" });
      return;
    }
    const offers = (data.offers || []).filter(function (one) {
      return one.requestId === id && one.status !== "withdrawn";
    });
    /* The basis the buyer compares on is the case's own terms. The currency is
       the one the owner names, or the single currency every offer is quoted in:
       two currencies and no recorded rate is not a basis guessed here. */
    const currencies = [];
    offers.forEach(function (one) {
      const code = String(one.currency || "").trim().toUpperCase();
      if (code && currencies.indexOf(code) === -1) currencies.push(code);
    });
    const named = String(url.searchParams.get("currency") || "").trim().toUpperCase();
    const currency = named || (currencies.length === 1 ? currencies[0] : "");
    /* The quantity the case means: "500 kg" is five hundred, and a quantity with
       no number in it stays text and is named missing by the readiness rule. */
    const amount = Number(String(found.qty || "").replace(/[^0-9.\-]/g, ""));
    const basis = { currency: currency, unit: found.unit || "",
      incoterm: found.incoterm || "", destCountry: found.destCountry || "",
      qty: isFinite(amount) && amount > 0 ? amount : found.qty || "",
      product: found.product || "" };
    if (!currency) {
      sendJSON(res, 200, { ok: true, case: found.id, code: found.code || found.id,
        compared: false, currencies: currencies, basis: basis, offers: [], missing: ["currency"],
        error: "the currency to compare in is not set: " +
          (currencies.length ? "the offers are in " + currencies.join(", ")
            : "no offer carries a currency") + "; name it with ?currency=" });
      return;
    }
    /* A case that does not yet say its own terms is not a basis: the readiness
       rule names every part it is missing, so the owner reads what to fill in
       instead of a comparison of two prices on two different bases. */
    const ready = quote.readiness(Object.assign({}, found, {
      currency: currency, qty: basis.qty }));
    if (!ready.ok) {
      sendJSON(res, 200, { ok: true, case: found.id, code: found.code || found.id,
        compared: false, currencies: currencies, basis: basis, offers: [],
        missing: ready.missing,
        error: "the case does not say: " + ready.missing.join(", ") +
          "; no two offers can be compared until it does" });
      return;
    }
    const quotes = offers.map(function (one) {
      const cost = one.cost && typeof one.cost === "object" ? one.cost : {};
      const until = one.validUntil ? Date.parse(one.validUntil) : 0;
      return { id: one.id, supplierId: one.supplierId || "", price: one.price,
        currency: one.currency, unit: one.unit, qty: one.qty, incoterm: one.incoterm,
        /* The packing description and the list of documents are compared as
           what they are; their cost is the separate line the engine adds. */
        packing: one.packing, quality: one.quality, paymentTerms: one.paymentTerms,
        destCountry: basis.destCountry, validUntil: isFinite(until) ? until : 0,
        freight: cost.freight, insurance: cost.insurance,
        packingCost: cost.packingCost, handling: cost.handling,
        documentsCost: cost.documentsCost,
        documents: String(one.documents || "").split(",").map(function (line) {
          return line.trim();
        }).filter(Boolean) };
    });
    /* No exchange rate is recorded for these currencies, so a conversion is
       refused by the engine and named as a missing price: nothing is converted
       at a rate nobody wrote down. */
    const compared = quote.compare(quotes, basis, [], Date.now());
    sendJSON(res, 200, { ok: true, case: found.id, code: found.code || found.id,
      compared: true, basis: compared.basis, cheapest: compared.cheapest,
      offers: compared.offers, choice: null,
      stored: { cost: Boolean(snap && snap.cost) } });
    return;
  }

  /* ---- the money of one deal, and the rates it is converted with ---- */

  /* The role the caller acts with, and whether it may see the margin: the cost
     file answers what that role may read, and the margin is dropped here rather
     than in a page. */
  function viewerOf(request) {
    const role = roleOf(request);
    return { role: role, margin: rbac.allows(role, "margin:read") };
  }

  function actorName(request) {
    const who = auth.session(request);
    if (who && who.user) return who.user;
    const role = roleOf(request);
    if (role === "service") return "service";
    if (role === "owner" && !auth.enabled()) return "open";
    return role;
  }

  /* The stable identity behind a request. A session gives its account id; a write
     key is the explicit service identity, never the owner account; the legacy open
     install is its own explicit identity. A display name is never used as an id. */
  function actorIdOf(request) {
    const who = auth.session(request);
    const id = who && who.accountId ? String(who.accountId) : "";
    if (id) return id;
    const role = roleOf(request);
    if (role === "service") return "SERVICE-API-KEY";
    if (role === "owner" && !auth.enabled()) return "OPEN-SERVER";
    return "";
  }

  if (pathname === "/api/cost") {
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "cost:read")) return;
      const dealId = String(url.searchParams.get("deal") || "").trim();
      if (!dealId) {
        sendJSON(res, 400, { ok: false, error: "name the deal: ?deal=DEAL-…" });
        return;
      }
      try {
        const out = await store.costRead({ dealId: dealId, viewer: viewerOf(req),
          at: Number(url.searchParams.get("at")) || Date.now() });
        sendJSON(res, out.ok ? 200 : (out.status || 400), out);
      } catch (err) {
        console.error("[irx] the cost file could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the cost file could not be read",
          why: String((err && err.message) || "").slice(0, 160) });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "cost:write")) return;
    if (needsCode(req, res)) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "");
    const shared = Object.assign({}, body, { viewer: viewerOf(req),
      by: actorName(req), byId: actorIdOf(req), person: personOf(req),
      dealId: String((body && body.dealId) || "") });
    try {
      let made = null;
      if (action === "open") made = await store.costOpen(shared);
      else if (action === "line-add") made = await store.costLine(shared);
      else if (action === "line-verify") {
        if (refuses(req, res, "cost:verify")) return;
        made = await store.costVerify(shared);
      } else if (action === "line-reject" || action === "line-remove") {
        made = await store.costMove(Object.assign({}, shared, {
          status: action === "line-reject" ? "rejected" : "removed" }));
      } else if (action === "commission") made = await store.costCommission(shared);
      else if (action === "final") {
        if (refuses(req, res, "cost:final")) return;
        made = await store.costFinal(shared);
      } else if (action === "scenario") made = await store.costScenario(shared);
      else if (action === "service-line") {
        /* The award of a service request is one estimated line of the deal's cost
           file: the answer is not a verified cost, and the line names the request. */
        made = await store.costFromService(Object.assign({}, shared, {
          serviceId: String((body && body.serviceId) || "") }));
      } else {
        sendJSON(res, 400, { ok: false, error: "action must be open, line-add, " +
          "line-verify, line-reject, line-remove, commission, final or scenario" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the cost file could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the cost file could not be changed",
        why: String((err && err.message) || "").slice(0, 160) });
    }
    return;
  }

  /* ---- the collection ledger: the money IRX keeps for a deal. The ledger is
     server/collections.js and the reward is server/rewards.js (the owner's
     policy). A contract (`due`) is a term and never money; only a collection
     event is money received. Nothing is paid here.

     The ledger is the company's money and not a seller's own book: only a role
     that reads every row (`records:all`) reaches it, so a scoped account cannot
     read another's ledger by naming its deal id, and cannot change the deal id
     to reach a case it may not see. Every change is the owner's session with the
     change header, the right `cost:write`, and the second factor where the role
     needs one; only the owner approves a payable reward. ---- */
  if (pathname === "/api/collections") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    /* A role that may not read every row is refused the ledger whole: a scoped
       account naming another deal would otherwise read the money of a case that
       is not its own. */
    if (!rbac.allows(roleOf(req), "records:all")) {
      sendJSON(res, 403, { ok: false, permission: "records:all",
        error: "the collection ledger is the company's money: this role may not read it" });
      return;
    }
    if (req.method === "GET") {
      if (refuses(req, res, "cost:read")) return;
      const dealId = String(url.searchParams.get("deal") || "").trim();
      if (!dealId) {
        sendJSON(res, 400, { ok: false, error: "name the deal: ?deal=DEAL-…" });
        return;
      }
      try {
        sendJSON(res, 200, await store.collectionRead({ dealId: dealId }));
      } catch (err) {
        console.error("[irx] the collection ledger could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the collection ledger could not be read" });
      }
      return;
    }
    /* A change is the owner's session with the change header (CSRF), the right
       and the second factor where the role needs one. */
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "cost:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "");
    if (["due", "collect", "refund", "chargeback", "reward", "reward-approve"]
      .indexOf(action) === -1) {
      sendJSON(res, 400, { ok: false,
        error: "action must be due, collect, refund, chargeback, reward or reward-approve" });
      return;
    }
    /* Every money action asks for the authenticator code where the role needs
       one; computing the reward asks for no change and is not one of them. */
    if (action !== "reward" && needsCode(req, res)) return;
    /* The owner's approval is the owner's: finance may record the money and
       may not approve the reward it makes payable. */
    if (action === "reward" && body && body.ownerApproved === true &&
        roleOf(req) !== "owner") {
      sendJSON(res, 403, { ok: false, permission: "cost:final",
        error: "a payable reward is approved by the owner, not by this role" });
      return;
    }
    if (action === "reward-approve" && roleOf(req) !== "owner") {
      sendJSON(res, 403, { ok: false, permission: "cost:final",
        error: "a payable reward is approved by the owner, not by this role" });
      return;
    }
    const shared = Object.assign({}, body, { who: { id: actorIdOf(req),
      role: roleOf(req) }, by: actorName(req) });
    try {
      let made = null;
      if (action === "due") made = await store.collectionDue(shared);
      else if (action === "collect") made = await store.collectionEvent(
        Object.assign({}, shared, { kind: "collection" }));
      else if (action === "refund") made = await store.collectionEvent(
        Object.assign({}, shared, { kind: "refund" }));
      else if (action === "chargeback") made = await store.collectionEvent(
        Object.assign({}, shared, { kind: "chargeback" }));
      else if (action === "reward-approve") made = await store.collectionApprove(shared);
      else made = await store.collectionReward(shared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the collection ledger could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the collection ledger could not be changed" });
    }
    return;
  }

  /* ---- the meeting room: a meeting of a case or a deal, its schedule in each
     participant's own time zone, the invitations and their answers, the minutes and
     the free phrase glossary as the translation substitute (server/meetings.js).
     The module decides who reads or changes a meeting: the company roles that read
     every row read and manage every meeting; any other account only a meeting its
     own account id is a participant of. ---- */
  if (pathname === "/api/meetings") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const meetWho = personOf(req);
    if (req.method === "GET") {
      try {
        const asked = String(url.searchParams.get("id") || "").trim();
        const listed = await store.meetingList({ id: asked, who: meetWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the meetings could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the meetings could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    let meetBody = null;
    try {
      const rawMeet = await readBody(req);
      meetBody = rawMeet ? JSON.parse(rawMeet) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const meetAction = String((meetBody && meetBody.action) || "");
    const meetShared = Object.assign({}, meetBody, { who: meetWho, by: actorName(req) });
    try {
      let made = null;
      if (meetAction === "create") made = await store.meetingCreate(meetShared);
      else if (meetAction === "propose") made = await store.meetingPropose(meetShared);
      else if (meetAction === "translate") made = await store.meetingTranslate(meetShared);
      else made = await store.meetingAct(meetShared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the meeting could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the meeting could not be changed" });
    }
    return;
  }

  /* ---- the negotiation room: one thread per case and per supplier; the owner
     runs both sides, every message names the channel account it was written from,
     one requestId is one event and a closed thread takes no message. ---- */
  if (pathname === "/api/negotiations") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const negWho = personOf(req);
    if (req.method === "POST") {
      /* The session cookie is not a licence for another site, and a loop of
         changes is capped: the change is accepted only from this page. */
      if (!auth.sameOrigin(req)) {
        sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
        return;
      }
      if (tooManyRoomWrites(clientAddress(req))) {
        sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
        return;
      }
    }
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        const listed = await store.negotiationRead({ id: url.searchParams.get("id") || "",
          who: negWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the negotiations could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the negotiations could not be read" });
      }
      return;
    }
    if (refuses(req, res, "message:write")) return;
    let negBody = null;
    try {
      const rawNeg = await readBody(req);
      negBody = rawNeg ? JSON.parse(rawNeg) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const negAction = String((negBody && negBody.action) || "");
    if (["open", "post", "close", "review"].indexOf(negAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be open, post, close or review" });
      return;
    }
    const negShared = Object.assign({}, negBody, { who: negWho });
    try {
      let made = null;
      if (negAction === "open") made = await store.negotiationOpen(negShared);
      else if (negAction === "post") made = await store.negotiationPost(negShared);
      else if (negAction === "review") made = await store.negotiationReview(negShared);
      else made = await store.negotiationClose(negShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the negotiation could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the negotiation could not be changed" });
    }
    return;
  }

  /* ---- the sanctions register: the owner's own list of a named public source,
     and the reading of a party or a person against it. Only the owner adds or
     takes off an entry; only the owner, the manager and compliance screen a
     name; every screening is written once with its list size and is never shown
     as a legal clearance. ---- */
  if (pathname === "/api/sanctions") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const sanWho = personOf(req);
    if (req.method === "POST") {
      if (!auth.sameOrigin(req)) {
        sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
        return;
      }
      if (tooManyRoomWrites(clientAddress(req))) {
        sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
        return;
      }
    }
    if (req.method === "GET") {
      try {
        const listed = await store.sanctionList({ who: sanWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the sanctions register could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the sanctions register could not be read" });
      }
      return;
    }
    let sanBody = null;
    try {
      const rawSan = await readBody(req);
      sanBody = rawSan ? JSON.parse(rawSan) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const sanAction = String((sanBody && sanBody.action) || "");
    if (["add", "remove", "screen", "clear", "flags"].indexOf(sanAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be add, remove, screen, clear or flags" });
      return;
    }
    const sanShared = Object.assign({}, sanBody, { who: sanWho });
    try {
      let made = null;
      if (sanAction === "add") made = await store.sanctionAdd(sanShared);
      else if (sanAction === "remove") made = await store.sanctionRemove(sanShared);
      else if (sanAction === "screen") made = await store.sanctionScreen(sanShared);
      else if (sanAction === "clear") made = await store.sanctionClear(sanShared);
      else made = await store.sanctionFlags(sanShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the sanctions register could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the sanctions register could not be changed" });
    }
    return;
  }

  /* ---- the contract room: one contract, proforma, invoice or certificate of
     one case, made from the case and versioned. A draft is edited and then
     finalised into a frozen snapshot with its own sha256; the buyer side (the
     case's own account) and the supplier side (that supplier's account) each
     accept a final version once with a signature record of the signer and the
     digest signed, and both sides make it agreed; on an agreed version each
     side settles its own obligation (done with its note) and the owner or the
     manager waives one with its reason; an agreed version is archived by the
     owner or the manager with its reason. A new version replaces the old one
     and the old is marked superseded. The module decides every role,
     including the supplier account that accepts its own side without
     doc:write. ---- */
  if (pathname === "/api/contracts") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const ctrWho = personOf(req);
    if (req.method === "POST") {
      if (!auth.sameOrigin(req)) {
        sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
        return;
      }
      if (tooManyRoomWrites(clientAddress(req))) {
        sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
        return;
      }
    }
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        const listed = await store.contractList({
          id: String(url.searchParams.get("id") || "").trim(),
          requestId: String(url.searchParams.get("case") || "").trim(),
          kind: String(url.searchParams.get("kind") || "").trim(), who: ctrWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the contracts could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the contracts could not be read" });
      }
      return;
    }
    let ctrBody = null;
    try {
      const rawCtr = await readBody(req);
      ctrBody = rawCtr ? JSON.parse(rawCtr) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const ctrAction = String((ctrBody && ctrBody.action) || "");
    if (["create", "edit", "finalize", "revise", "accept", "obligation", "archive", "review"]
        .indexOf(ctrAction) === -1) {
      sendJSON(res, 400, { ok: false,
        error: "action must be create, edit, finalize, revise, accept, obligation, archive or review" });
      return;
    }
    const ctrShared = Object.assign({}, ctrBody, { who: ctrWho });
    try {
      let made = null;
      if (ctrAction === "create") made = await store.contractCreate(ctrShared);
      else if (ctrAction === "edit") made = await store.contractEdit(ctrShared);
      else if (ctrAction === "finalize") made = await store.contractFinalize(ctrShared);
      else if (ctrAction === "revise") made = await store.contractRevise(ctrShared);
      else if (ctrAction === "accept") made = await store.contractAccept(ctrShared);
      else if (ctrAction === "obligation") made = await store.contractObligation(ctrShared);
      else if (ctrAction === "review") made = await store.contractReview(ctrShared);
      else made = await store.contractArchive(ctrShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the contract could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the contract could not be changed" });
    }
    return;
  }

  /* ---- the one disclosure ladder, as the written policy every module and page
     reads (server/reveal.js): the four levels and what each allows, the steps of
     a case and the rung each proves, every kind of subject with the fields it
     adds at each rung, and the coverage of the bypass scan and its one queue.
     Nothing is written here; a signed-in account with `state:read` reads it. ---- */
  if (pathname === "/api/disclosure-policy") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    try {
      const written = await store.disclosurePolicyRead({ who: personOf(req) });
      sendJSON(res, written.ok ? 200 : (written.status || 403), written);
    } catch (err) {
      console.error("[irx] the disclosure policy could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the disclosure policy could not be read" });
    }
    return;
  }

  /* ---- disclosure control: a few allow-listed fields of a case or a company
     released to one named recipient. The words of the released fields are read
     by the one bypass filter: a text that carries a way to reach someone round
     IRX is held until the owner, the manager or compliance releases it, and
     nothing leaves while it is held. The module decides every role; the page
     only offers what the answer allows. ---- */
  if (pathname === "/api/disclosure") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const dscWho = personOf(req);
    if (req.method === "GET") {
      try {
        if (url.searchParams.get("contact") === "1" || url.searchParams.get("contactId")) {
          const readContact = await store.contactReleaseRead({
            contactId: String(url.searchParams.get("contactId") ||
              url.searchParams.get("id") || "").trim(),
            subjectId: String(url.searchParams.get("subjectId") || "").trim(),
            recipientId: String(url.searchParams.get("recipientId") || "").trim(),
            who: dscWho
          });
          sendJSON(res, readContact.ok ? 200 : (readContact.status || 403), readContact);
          return;
        }
        const listed = await store.disclosureRead({
          id: String(url.searchParams.get("id") || "").trim(),
          subjectKind: String(url.searchParams.get("subjectKind") ||
            url.searchParams.get("kind") || "").trim(),
          subjectId: String(url.searchParams.get("subjectId") ||
            url.searchParams.get("subject") || "").trim(),
          who: dscWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the disclosures could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the disclosures could not be read" });
      }
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let dscBody = null;
    try {
      const rawDsc = await readBody(req);
      dscBody = rawDsc ? JSON.parse(rawDsc) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const dscAction = String((dscBody && dscBody.action) || "");
    if (["mark", "release", "contact-release", "contact-mark", "contact"]
      .indexOf(dscAction) === -1) {
      sendJSON(res, 400, { ok: false,
        error: "action must be mark, release, contact-release or contact-mark" });
      return;
    }
    const dscShared = Object.assign({}, dscBody, { who: dscWho });
    try {
      let made = null;
      if (dscAction === "mark") made = await store.disclosureMark(dscShared);
      else if (dscAction === "release") made = await store.disclosureRelease(dscShared);
      else made = await store.contactReleaseMark(dscShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the disclosure could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the disclosure could not be changed" });
    }
    return;
  }

  /* ---- the periodic finance summary: a reading of the ledgers, the invoices
     and the commission payments for one period, by currency. Nothing is paid
     and no record is changed. ---- */
  if (pathname === "/api/finance-summary") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "cost:read")) return;
    try {
      const summed = await store.financeSummary({
        from: String(url.searchParams.get("from") || "").trim(),
        to: String(url.searchParams.get("to") || "").trim(),
        who: personOf(req) });
      sendJSON(res, summed.ok ? 200 : (summed.status || 403), summed);
    } catch (err) {
      console.error("[irx] the finance summary could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the finance summary could not be read" });
    }
    return;
  }

  /* ---- the country restrictions (server/restrictions.js): one record per
     country the owner restricted, with its reason and optional trade paths.
     Any signed-in account reads the list; only the owner adds or takes one off;
     a restricted country is refused in a case, an offer and a company with 403
     and rule country-restricted, in the Audit trail. ---- */
  if (pathname === "/api/restrictions") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const rstWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.restrictionList({
          country: String(url.searchParams.get("country") || "").trim(),
          path: String(url.searchParams.get("path") || "").trim(),
          who: rstWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the country restrictions could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the country restrictions could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let rstBody = null;
    try {
      const rawRst = await readBody(req);
      rstBody = rawRst ? JSON.parse(rawRst) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const rstAction = String((rstBody && rstBody.action) || "add").trim().toLowerCase();
    if (["add", "remove"].indexOf(rstAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be add or remove" });
      return;
    }
    const rstShared = Object.assign({}, rstBody, { who: rstWho });
    try {
      const made = rstAction === "remove" ? await store.restrictionRemove(rstShared)
        : await store.restrictionAdd(rstShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the country restriction could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the country restriction could not be changed" });
    }
    return;
  }

  /* ---- the market registry (server/markets.js): one record per country and
     trade path, the settings each market reads in and the owner's open/closed
     switch. Any signed-in account reads the list with its filters; only the
     owner adds, edits, toggles or removes a market. A case for a market the
     owner turned off is refused in /api/requests with rule market-inactive. ---- */
  if (pathname === "/api/markets") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const marketWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.marketsList({
          country: String(url.searchParams.get("country") || "").trim(),
          path: String(url.searchParams.get("path") || "").trim(),
          active: String(url.searchParams.get("active") || "").trim(),
          who: marketWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the markets could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the markets could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let marketBody = null;
    try {
      const rawMarket = await readBody(req);
      marketBody = rawMarket ? JSON.parse(rawMarket) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const marketAction = String((marketBody && marketBody.action) || "add")
      .trim().toLowerCase();
    if (["add", "edit", "toggle", "remove"].indexOf(marketAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be add, edit, toggle or remove" });
      return;
    }
    if (marketAction === "edit" && !(marketBody && marketBody.id)) {
      sendJSON(res, 400, { ok: false, error: "an edit names the market: id" });
      return;
    }
    const marketShared = Object.assign({}, marketBody,
      { action: marketAction, who: marketWho });
    try {
      const made = marketAction === "remove" ? await store.marketsRemove(marketShared)
        : await store.marketsSave(marketShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the market could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the market could not be changed" });
    }
    return;
  }

  /* ---- the banners of the site (server/banners.js): a banner at its placement
     — the home page, the freight transport services or the air services — with
     the day it starts, the day it ends and the owner who recorded it. Every
     signed-in account reads the list; only the owner records a banner or takes
     one off. The public read is a separate route without a session and shows
     only the public words of a banner on the days its own window includes. ---- */
  if (pathname === "/api/banners") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const bannerWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.bannerList({
          placement: String(url.searchParams.get("placement") || "").trim(),
          who: bannerWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the banners could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the banners could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let bannerBody = null;
    try {
      const rawBanner = await readBody(req);
      bannerBody = rawBanner ? JSON.parse(rawBanner) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const bannerAction = String((bannerBody && bannerBody.action) || "create")
      .trim().toLowerCase();
    if (bannerAction !== "create" && bannerAction !== "remove") {
      sendJSON(res, 400, { ok: false, error: "action must be create or remove" });
      return;
    }
    if (bannerAction === "remove" && !(bannerBody && bannerBody.id)) {
      sendJSON(res, 400, { ok: false, error: "a removal names the banner: id" });
      return;
    }
    const bannerShared = Object.assign({}, bannerBody,
      { action: bannerAction, who: bannerWho });
    try {
      const made = bannerAction === "remove" ? await store.bannerRemove(bannerShared)
        : await store.bannerCreate(bannerShared);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the banner could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the banner could not be changed" });
    }
    return;
  }

  /* ---- the brokerage boundary (server/broker.js): the platform's position, the
     data contract of the fields it never carries, and the one check a write goes
     through. GET reads the declaration; POST answers a payload with the rule it
     breaks and changes nothing, so it is read with `state:read` like the policy.
     The same rule refuses a write in the case, listing, company, service and
     record routes below, with its rule name and a 400. ---- */
  if (pathname === "/api/broker") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const brokerWho = personOf(req);
    if (req.method === "GET") {
      try {
        const declared = await store.brokerView({ who: brokerWho });
        sendJSON(res, declared.ok ? 200 : (declared.status || 403), declared);
      } catch (err) {
        console.error("[irx] the brokerage boundary could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the brokerage boundary could not be read" });
      }
      return;
    }
    let brokerBody = null;
    try {
      const rawBroker = await readBody(req);
      brokerBody = rawBroker ? JSON.parse(rawBroker) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const checked = await store.brokerCheck(Object.assign({}, brokerBody,
        { who: brokerWho }));
      sendJSON(res, checked.ok ? 200 : (checked.status || 400), checked);
    } catch (err) {
      console.error("[irx] the brokerage boundary could not be asked:", err.message);
      sendJSON(res, 500, { ok: false, error: "the brokerage boundary could not be asked" });
    }
    return;
  }

  /* ---- the company's own operating costs (server/expenses.js): one register
     apart from the cost file of a deal, with the approval that is not the act of
     the one who recorded the entry. A role without `cost:read` reads none of it;
     recording is `cost:write`, approving or refusing is `cost:verify`. ---- */
  if (pathname === "/api/expenses") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const expWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "cost:read")) return;
      try {
        const listed = await store.expenseList({
          category: String(url.searchParams.get("category") || "").trim(),
          status: String(url.searchParams.get("status") || "").trim(),
          currency: String(url.searchParams.get("currency") || "").trim(),
          from: String(url.searchParams.get("from") || "").trim(),
          to: String(url.searchParams.get("to") || "").trim(),
          who: expWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the operating costs could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the operating costs could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "cost:write")) return;
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let expBody = null;
    try {
      const rawExp = await readBody(req);
      expBody = rawExp ? JSON.parse(rawExp) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const expAction = String((expBody && expBody.action) || "");
    if (["record", "approve", "reject"].indexOf(expAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be record, approve or reject" });
      return;
    }
    if (needsCode(req, res)) return;
    const expShared = Object.assign({}, expBody, { who: expWho,
      /* The recording and approving person is the account, never the display
         name: two accounts may carry the same name, and the approval of a cost
         is a different person from the one who wrote it. */
      by: String((expWho && expWho.id) || "") || actorName(req) });
    try {
      let madeExp = null;
      if (expAction === "record") madeExp = await store.expenseRecord(expShared);
      else if (expAction === "approve") madeExp = await store.expenseApprove(expShared);
      else madeExp = await store.expenseReject(expShared);
      sendJSON(res, madeExp.ok ? 200 : (madeExp.duplicate ? 409 : (madeExp.status || 400)),
        madeExp);
    } catch (err) {
      console.error("[irx] the operating cost could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the operating cost could not be changed" });
    }
    return;
  }

  /* ---- the profit and loss statement and the liabilities beside it
     (server/pnl.js): one reading of the collection ledgers, the commission
     invoices, the representative payments, the owner's reward approvals and the
     operating costs, by currency. Nothing is paid and no record is changed. ---- */
  if (pathname === "/api/pnl" || pathname === "/api/liabilities") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "cost:read")) return;
    try {
      const readPnl = pathname === "/api/pnl"
        ? await store.pnlRead({
          from: String(url.searchParams.get("from") || "").trim(),
          to: String(url.searchParams.get("to") || "").trim(),
          who: personOf(req) })
        : await store.liabilitiesRead({ who: personOf(req) });
      sendJSON(res, readPnl.ok ? 200 : (readPnl.status || 403), readPnl);
    } catch (err) {
      console.error("[irx] the profit statement could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the profit statement could not be read" });
    }
    return;
  }

  /* ---- the market data store: price records and the review of a CSV import.
     The owner, the manager or trade hands in a CSV; every line is read into a
     price record or named as failed or skipped, and nothing is recorded until
     the owner approves the review. The public projection is server/market.js's
     own and never shows a supplier. ---- */
  if (pathname === "/api/market") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const mktWho = personOf(req);
    if (req.method === "POST") {
      if (!auth.sameOrigin(req)) {
        sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
        return;
      }
      if (tooManyRoomWrites(clientAddress(req))) {
        sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
        return;
      }
    }
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        const listed = await store.marketList({
          id: String(url.searchParams.get("id") || "").trim(),
          reviews: url.searchParams.get("reviews") === "1",
          public: url.searchParams.get("public") === "1", who: mktWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the market data could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the market data could not be read" });
      }
      return;
    }
    let mktBody = null;
    try {
      const rawMkt = await readBody(req);
      mktBody = rawMkt ? JSON.parse(rawMkt) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const mktAction = String((mktBody && mktBody.action) || "");
    if (["import", "approve", "reject"].indexOf(mktAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be import, approve or reject" });
      return;
    }
    const mktShared = Object.assign({}, mktBody, { who: mktWho });
    try {
      let made = null;
      if (mktAction === "import") made = await store.marketImport(mktShared);
      else if (mktAction === "approve") made = await store.marketApprove(mktShared);
      else made = await store.marketReject(mktShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the market data could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the market data could not be changed" });
    }
    return;
  }

  /* ---- product listings and My Lists: a supplier's listing with its trade
     path, its stats and its display rank, the searchable catalogue, and a
     customer's own saved lists. Every rule — the draft → published → archived
     flow, who may change a listing, the public allow-list, one view per account
     per day, the rank, whose saved list it is — is in server/listings.js and
     never in a page. A supplier account (records:own) and the company roles
     (records:write / records:all) reach the route; the answer names the right
     that is missing. ---- */
  if (pathname === "/api/listings") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const lstWho = personOf(req);
    const lstRole = roleOf(req);
    if (req.method === "GET") {
      if (!rbac.allows(lstRole, "records:own") && !rbac.allows(lstRole, "records:all")) {
        if (refuses(req, res, "records:own")) return;
      }
      try {
        const kind = String(url.searchParams.get("kind") || "").trim().toLowerCase();
        const filters = {
          id: String(url.searchParams.get("id") || "").trim(),
          q: String(url.searchParams.get("q") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          category: String(url.searchParams.get("category") || "").trim(),
          product: String(url.searchParams.get("product") || "").trim(),
          activity: String(url.searchParams.get("activity") || "").trim(),
          path: String(url.searchParams.get("path") || "").trim(),
          status: String(url.searchParams.get("status") || "").trim(),
          mine: url.searchParams.get("mine") === "1",
          deleted: url.searchParams.get("deleted") === "1",
          who: lstWho
        };
        const listed = kind === "mylists" ? await store.myListRead(filters)
          : await store.listingRead(filters);
        sendJSON(res, listed.ok ? 200 : (listed.permission ? 403 : (listed.status || 400)), listed);
      } catch (err) {
        console.error("[irx] the listings could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the listings could not be read" });
      }
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    if (!rbac.allows(lstRole, "records:write") && !rbac.allows(lstRole, "records:own")) {
      if (refuses(req, res, "records:write")) return;
    }
    let lstBody = null;
    try {
      const rawLst = await readBody(req);
      lstBody = rawLst ? JSON.parse(rawLst) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const lstShared = Object.assign({}, lstBody, { who: lstWho });
    /* A listing offers a supplier's goods: IRX is not their owner and keeps no
       stock of them. */
    const lstBoundary = broker.refuse(lstBody);
    if (lstBoundary) {
      sendJSON(res, lstBoundary.status, lstBoundary);
      return;
    }
    try {
      const made = await store.listingAct(lstShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 :
        (made.permission ? 403 : (made.status || 400))), made);
    } catch (err) {
      console.error("[irx] the listing could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the listing could not be changed" });
    }
    return;
  }

  /* ---- the representative's commission payment: what a representative is owed
     and the real deposit that settles it (server/payments.js). A representative
     reads its own rows and its own receipt; the company roles that read money
     read everybody's; only the owner or a finance role records a deposit, and
     only after it happened. Nothing here pays or transfers money. ---- */
  if (pathname === "/api/rep-payments") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const payWho = personOf(req);
    if (req.method === "GET") {
      const rawReceipt = String(url.searchParams.get("receipt") || "").trim();
      if (rawReceipt) {
        try {
          const got = await store.repPaymentReceipt({ id: rawReceipt, who: payWho });
          if (!got.ok) {
            sendJSON(res, got.status || 404, { ok: false, error: got.error });
            return;
          }
          const buffer = Buffer.from(String(got.data || ""), "base64");
          res.writeHead(200, {
            "content-type": got.mime,
            "content-length": buffer.length,
            "content-disposition": "attachment; filename=\"" +
              String(got.name || "receipt").replace(/["\\\r\n]/g, "_") + "\"",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff"
          });
          res.end(buffer);
          return;
        } catch (err) {
          console.error("[irx] the payment receipt could not be read:", err.message);
          sendJSON(res, 500, { ok: false, error: "the payment receipt could not be read" });
          return;
        }
      }
      try {
        /* A refused read answers with its own status, as the meeting room and
           the shipment register do: a 200 with `ok:false` hides the refusal. */
        const listed = await store.repPaymentsList({ who: payWho,
          repId: String(url.searchParams.get("rep") || "").trim(),
          dealId: String(url.searchParams.get("deal") || "").trim() });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the commission payments could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the commission payments could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "cost:write")) return;
    if (needsCode(req, res)) return;
    let payBody = null;
    try {
      const rawPay = await readBody(req, 500000);
      payBody = rawPay ? JSON.parse(rawPay) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    if (String((payBody && payBody.action) || "") !== "pay") {
      sendJSON(res, 400, { ok: false, error: "action must be pay" });
      return;
    }
    const payShared = Object.assign({}, payBody, { who: personOf(req),
      by: actorName(req) });
    try {
      const made = await store.repPaymentRecord(payShared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the payment could not be recorded:", err.message);
      sendJSON(res, 500, { ok: false, error: "the payment could not be recorded" });
    }
    return;
  }

  /* ---- international member profiles and the management directory. The
     directory reads the existing accounts and company registry through their
     own views; private contact details stay withheld from roles that may not
     see them. A member reads and completes only their own profile. ---- */
  if (pathname === "/api/members") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "party:read")) return;
    try {
      const listed = await store.memberDirectory({
        who: personOf(req),
        filters: {
          q: String(url.searchParams.get("q") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          city: String(url.searchParams.get("city") || "").trim(),
          role: String(url.searchParams.get("role") || "").trim(),
          language: String(url.searchParams.get("language") || "").trim(),
          status: String(url.searchParams.get("status") || "").trim(),
          kind: String(url.searchParams.get("kind") || "").trim()
        }
      });
      sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
    } catch (err) {
      console.error("[irx] the member directory could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the member directory could not be read" });
    }
    return;
  }

  if (pathname === "/api/profile") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const profileWho = personOf(req);
    if (req.method === "GET") {
      try {
        const own = await store.memberProfileRead({ who: profileWho });
        sendJSON(res, own.ok ? 200 : (own.status || 401), own);
      } catch (err) {
        console.error("[irx] the member profile could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the member profile could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the member first" });
      return;
    }
    let profileBody = null;
    try {
      const rawProfileBody = await readBody(req);
      profileBody = rawProfileBody ? JSON.parse(rawProfileBody) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const updated = await store.memberProfileUpdate(Object.assign({}, profileBody || {},
        { who: profileWho }));
      sendJSON(res, updated.ok ? 200 : (updated.status || 400), updated);
    } catch (err) {
      console.error("[irx] the member profile could not be updated:", err.message);
      sendJSON(res, 500, { ok: false, error: "the member profile could not be updated" });
    }
    return;
  }

  /* ---- the buyers and the suppliers: one company each. The private contact
     details reach only the owner, the manager and compliance; every other role is
     told they are withheld, and any account without records:all reads only the
     companies it acts for and the cases and deals it owns. A company's
     verification and each of its products are verified separately. ---- */
  if (pathname === "/api/parties") {
    /* The account's stable id and the company it acts for come from the session
       record, never from the display name: two accounts with one name are two
       people, and a role without records:all reads its own companies only. */
    const who = personOf(req);
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "party:read")) return;
      try {
        /* The kind and the four taxonomy keys (country, category, product,
           activity) narrow the list inside the registry, after the scope. */
        const partyFilters = {
          who: who,
          kind: String(url.searchParams.get("kind") || "").trim().toLowerCase(),
          country: String(url.searchParams.get("country") || "").trim(),
          category: String(url.searchParams.get("category") || "").trim(),
          product: String(url.searchParams.get("product") || "").trim(),
          activity: String(url.searchParams.get("activity") || "").trim()
        };
        const partyRead = await store.partyList(partyFilters);
        sendJSON(res, partyRead.ok ? 200 : (partyRead.status || 400), partyRead);
      } catch (err) {
        console.error("[irx] the parties could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the parties could not be read" });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "party:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "");
    const shared = Object.assign({}, body, { who: who });
    /* A company is the buyer or the supplier of the trade, never IRX's own
       stock and never a title IRX holds. */
    const partyBoundary = broker.refuse(body);
    if (partyBoundary) {
      sendJSON(res, partyBoundary.status, partyBoundary);
      return;
    }
    /* A company of a restricted country is refused with 403, the rule and an
       Audit line before anything is stored. */
    if (action === "create" && String((body && body.country) || "").trim()) {
      const partyRestriction = await store.restrictionScreen({
        country: String(body.country || "").trim().toUpperCase(), path: "",
        actor: who.id, role: who.role, table: "parties" });
      if (partyRestriction.blocked) {
        sendJSON(res, partyRestriction.status, partyRestriction);
        return;
      }
    }
    try {
      let made = null;
      if (action === "create") made = await store.partyCreate(shared);
      else if (action === "profile") made = await store.partyProfile(shared);
      else if (action === "status") made = await store.partyMove(shared);
      else if (action === "product") made = await store.partyProduct(shared);
      else if (action === "link") made = await store.partyLink(shared);
      else if (action === "check") made = await store.partyCheck(shared);
      else {
        sendJSON(res, 400, { ok: false, error: "action must be create, profile, status, product, link or check" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the party could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the party could not be changed" });
    }
    return;
  }

  /* ---- company 360: one company's cases, deals, contacts and messages read
     together by its id. Only a role that may read a company reaches it, and a
     scoped account reads only the rows that are its own. Read only. ---- */
  if (pathname === "/api/company") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "party:read")) return;
    try {
      const view = await store.companyView({
        id: String(url.searchParams.get("id") || "").trim(), who: personOf(req) });
      sendJSON(res, view.ok ? 200 : (view.status || 400), view);
    } catch (err) {
      console.error("[irx] the company could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the company could not be read" });
    }
    return;
  }

  /* ---- the duplicate check across the entities: the central registry and the
     buyer, supplier and contact lists read together, and the records that say
     one company reported with their ids. Nothing is merged. ---- */
  if (pathname === "/api/dedupe") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "party:read")) return;
    try {
      const found = await store.dedupeList({ who: personOf(req) });
      sendJSON(res, found.ok ? 200 : (found.status || 403), found);
    } catch (err) {
      console.error("[irx] the duplicate check could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the duplicate check could not be read" });
    }
    return;
  }

  /* ---- a buyer's own request: opened by the signed-in account, stamped with that
     account's id (so server/scope.js shows it to nobody else), linked to the party
     it was opened for when one is named. GET answers the rows this person may read
     only — a role without records:all is refused rather than shown the book. ---- */
  if (pathname === "/api/requests") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (req.method === "GET") {
      if (refuses(req, res, "records:own")) return;
      try {
        const snap = store.snapshot();
        const rows = snap && snap.data && Array.isArray(snap.data.requests)
          ? snap.data.requests : [];
        const mine = scope.visible(personOf(req), "requests", rows);
        if (!mine.ok) {
          sendJSON(res, 403, mine);
          return;
        }
        /* The same four taxonomy keys as the parties and the listings narrow
           the cases this person may already read, and `path` names one of the
           four trade paths: its own section reads its own cases only, and a
           word outside the four is refused rather than ignored. */
        const requestPath = String(url.searchParams.get("path") || "").trim().toLowerCase();
        if (requestPath && requestEngine.PATHS.indexOf(requestPath) === -1) {
          sendJSON(res, 400, { ok: false,
            error: "the trade path is one of: " + requestEngine.PATHS.join(", ") });
          return;
        }
        const requestFilters = {
          country: String(url.searchParams.get("country") || "").trim(),
          category: String(url.searchParams.get("category") || "").trim(),
          product: String(url.searchParams.get("product") || "").trim(),
          activity: String(url.searchParams.get("activity") || "").trim()
        };
        const picked = taxonomy.pick(mine.rows, requestFilters).filter(function (one) {
          return !requestPath || String(one.path || "") === requestPath;
        });
        const requestRows = picked.map(function (one) {
          return Object.assign({}, one, { taxonomy: taxonomy.of(one) });
        });
        sendJSON(res, 200, { ok: true, storage: snap.storage,
          paths: requestEngine.PATHS.slice(),
          filters: Object.assign(taxonomy.filter(requestFilters), { path: requestPath }),
          count: requestRows.length,
          requests: requestRows });
      } catch (err) {
        console.error("[irx] the requests could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the requests could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "records:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "create");
    const CASE_ACTIONS = ["create", "edit", "supplier-add", "supplier-remove",
      "offer-add", "supplier-note"];
    if (CASE_ACTIONS.indexOf(action) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be create, edit, supplier-add, " +
        "supplier-remove, offer-add or supplier-note" });
      return;
    }
    /* The brokerage boundary: a case is an introduction, not a purchase by IRX. */
    const caseBoundary = broker.refuse(body);
    if (caseBoundary) {
      sendJSON(res, caseBoundary.status, caseBoundary);
      return;
    }
    const person = personOf(req);
    const shared = Object.assign({}, body, {
      who: { id: person.id, role: person.role, supplierId: person.supplierId,
        intakeId: person.intakeId, repId: person.repId },
      by: actorName(req)
    });
    try {
      if (action === "edit") {
        const changed = await store.requestEdit(shared);
        sendJSON(res, changed.ok ? 200 : (changed.permission ? 403 : (changed.status || 400)),
          changed);
        return;
      }
      if (action !== "create") {
        const changed = await store.act(Object.assign({}, body,
          { type: "request-" + action, person: person }));
        if (!changed.ok) {
          const status = changed.permission ? 403 :
            (changed.conflict ? 409 : (changed.storage ? 503 : 400));
          sendJSON(res, status, changed);
          return;
        }
        sendJSON(res, 200, { ok: true, id: changed.id, version: changed.version,
          answer: changed.answer || null,
          storage: (store.snapshot() || {}).storage || "memory" });
        return;
      }
      const made = await store.requestOpen(shared);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the request could not be opened:", err.message);
      sendJSON(res, 500, { ok: false, error: "the request could not be opened" });
    }
    return;
  }

  /* ---- the internal discovery engine: which company of the registry fits a
     need (a kind of party, a country, a market and a product), or which open case
     and published listing one company could serve, and the markets where demand
     has no verified supply (server/discovery.js). It reads the records already
     here: no network, no model and no paid service. Only a role that reads every
     row reaches it — the internal decision logic is not a buyer's or a supplier's
     to call — and it ranks with a reason for every point and chooses nobody. ---- */
  if (pathname === "/api/discovery") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    try {
      const found = await store.discoveryRead({
        kind: String(url.searchParams.get("kind") || "").trim(),
        country: String(url.searchParams.get("country") || "").trim(),
        category: String(url.searchParams.get("category") || "").trim(),
        product: String(url.searchParams.get("product") || "").trim(),
        activity: String(url.searchParams.get("activity") || "").trim(),
        path: String(url.searchParams.get("path") || "").trim(),
        qty: String(url.searchParams.get("qty") || "").trim(),
        currency: String(url.searchParams.get("currency") || "").trim(),
        caseId: String(url.searchParams.get("case") || "").trim(),
        partyId: String(url.searchParams.get("party") || "").trim(),
        who: personOf(req)
      });
      sendJSON(res, found.ok ? 200 : (found.status || 400), found);
    } catch (err) {
      console.error("[irx] the discovery engine could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the discovery engine could not be read" });
    }
    return;
  }

  /* ---- the saved discovery follow-ups (server/discoverysaves.js): a suggestion
     of the discovery engine — a company, an open case or a published listing —
     the owner or a manager saves with a note and a day, so it stays on the
     command page. Every role that reads every row reads the list; only the
     owner or a manager saves one or takes one off, and the module keeps that
     check itself. The list carries no contact of any company. ---- */
  if (pathname === "/api/discovery-saves") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    const saveWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.discoverySaveList({ who: saveWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the saved discovery suggestions could not be read:", err.message);
        sendJSON(res, 500,
          { ok: false, error: "the saved discovery suggestions could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let saveBody = null;
    try {
      const rawSave = await readBody(req);
      saveBody = rawSave ? JSON.parse(rawSave) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const saveAction = String((saveBody && saveBody.action) || "save").trim().toLowerCase();
    if (saveAction !== "save" && saveAction !== "remove") {
      sendJSON(res, 400, { ok: false, error: "action must be save or remove" });
      return;
    }
    if (saveAction === "remove" && !(saveBody && saveBody.id)) {
      sendJSON(res, 400, { ok: false, error: "a removal names the saved suggestion: id" });
      return;
    }
    const saveShared = Object.assign({}, saveBody, { action: saveAction, who: saveWho });
    try {
      const made = saveAction === "remove" ? await store.discoverySaveRemove(saveShared)
        : await store.discoverySaveCreate(saveShared);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the saved discovery suggestion could not be changed:", err.message);
      sendJSON(res, 500,
        { ok: false, error: "the saved discovery suggestion could not be changed" });
    }
    return;
  }

  /* ---- the periodic discovery report (server/discoveryreport.js): a reading
     of the internal discovery engine for a range of days — the needs, the
     candidates and the gaps of the range, counted by country, product and
     trade path with no identity in the answer, as the numbers and as a CSV
     file. A range that is not two real days, or whose end is before its
     start, is 400; nothing is counted except from the engine's own reading,
     and the report writes nothing. ---- */
  if (pathname === "/api/discovery-report") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    const drFormat = url.searchParams.get("format") || "json";
    if (drFormat !== "json" && drFormat !== "csv") {
      sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
      return;
    }
    try {
      const drRead = await store.discoveryReportRead({
        from: String(url.searchParams.get("from") || "").trim(),
        to: String(url.searchParams.get("to") || "").trim(),
        who: personOf(req)
      });
      if (drFormat === "json" || !drRead.ok) {
        sendJSON(res, drRead.ok ? 200 : (drRead.status || 400), drRead);
        return;
      }
      const drRules = require("./discoveryreport.js");
      const drText = drRules.csv(drRead);
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": "attachment; filename=irx-discovery-report-" +
          drRead.from + "-" + drRead.to + ".csv",
        "x-irx-rows": String(drRead.rows.length),
        "content-length": Buffer.byteLength(drText)
      });
      res.end(drText);
    } catch (err) {
      console.error("[irx] the discovery report could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the discovery report could not be read" });
    }
    return;
  }

  /* ---- the market gap alert for the local representative
     (server/repgapalerts.js): when the internal discovery engine finds a gap
     in the country of an active representative, an internal notification and
     an outbox row are queued for the account that representative holds — on
     the allowed internal channel, once for each gap on each day, with no
     contact in the words, and only from the engine's gap reading. GET reads
     what the day would queue and what is already queued; POST queues the new
     ones; only a role that reads every row reaches it, and nothing is sent:
     the row waits in the outbox for the relay. ---- */
  if (pathname === "/api/rep-gap-alerts") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    const gapWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.repGapAlertsRead({
          day: String(url.searchParams.get("day") || "").trim(),
          who: gapWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the market gap alerts could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the market gap alerts could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let gapBody = null;
    try {
      const rawGap = await readBody(req);
      gapBody = rawGap ? JSON.parse(rawGap) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.repGapAlertsRun({
        day: String((gapBody && gapBody.day) || "").trim(),
        who: gapWho });
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the market gap alerts could not be queued:", err.message);
      sendJSON(res, 500, { ok: false, error: "the market gap alerts could not be queued" });
    }
    return;
  }

  /* ---- the local market watch list (server/watchlist.js): a country and a
     trade path the owner puts on the watch list, and, for each market, the
     discovery engine's gap and the demand that is new since the previous
     reading — with counts and written reasons and no identity. Any signed-in
     account reads the list; only the owner adds a market, takes a new reading
     or takes a market off with its reason, replaces one market with a fresh
     one (action `replace`), or takes every market of one account at once
     (action `clear`), and the module keeps that check
     itself. The list carries no buyer, no company and no case id. The gaps
     view of the list (`?gaps=new`) keeps only the markets whose gap is new
     or whose missing side changed, and the country view (`?country=DE`)
     keeps only the markets of that two-letter country; the two filters
     work together — filtered in the server, never in a page, and still
     with no identity. The order is the server's too (`?sort=country`,
     `path`, `new` or `old`; by the country and the trade path when it is
     left out, any other value 400 naming the four), applied after the
     filters; the search (`?q=`, at most sixty characters, another length
     400) keeps the markets whose note, country or trade path contains the
     text without case and works with the filters and the CSV of the view;
     the account filter (`?account=`, trimmed to eighty characters) keeps
     only the markets whose `by` is that account, an account with no market
     being an empty list, and works with them all; the trade path filter
     (`?path=`, one of the four paths, any other value 400 naming them) keeps
     only the markets of that path and works with them all and the CSV.
     The owner also writes one short note on a watched
     market (action `note`, at most 300 characters, no email and no case id
     in it); the note stays in the same record and comes beside the market
     in the list row and the CSV. ---- */
  if (pathname === "/api/watchlist") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const wlWho = personOf(req);
    if (req.method === "GET") {
      const wlFormat = url.searchParams.get("format") || "json";
      if (wlFormat !== "json" && wlFormat !== "csv") {
        sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
        return;
      }
      try {
        const listed = await store.watchList({
          who: wlWho,
          gaps: String(url.searchParams.get("gaps") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          path: String(url.searchParams.get("path") || "").trim(),
          q: String(url.searchParams.get("q") || "").trim(),
          account: String(url.searchParams.get("account") || "").trim(),
          sort: String(url.searchParams.get("sort") || "").trim() });
        if (wlFormat === "json" || !listed.ok) {
          sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
          return;
        }
        const wlRules = require("./watchlist.js");
        const wlText = wlRules.csv(listed.watches);
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "cache-control": "no-store",
          "content-disposition": "attachment; filename=irx-watch-list.csv",
          "x-irx-rows": String(Array.isArray(listed.watches) ? listed.watches.length : 0),
          "content-length": Buffer.byteLength(wlText)
        });
        res.end(wlText);
      } catch (err) {
        console.error("[irx] the market watch list could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the market watch list could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let wlBody = null;
    try {
      const rawWl = await readBody(req);
      wlBody = rawWl ? JSON.parse(rawWl) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const wlAction = String((wlBody && wlBody.action) || "").trim().toLowerCase();
    if (wlAction !== "add" && wlAction !== "remove" && wlAction !== "replace" &&
      wlAction !== "clear" && wlAction !== "read" && wlAction !== "import" &&
      wlAction !== "note") {
      sendJSON(res, 400, { ok: false, error: "action must be add, remove, replace, clear, read, import or note" });
      return;
    }
    if (wlAction === "remove" && !(wlBody && wlBody.id)) {
      sendJSON(res, 400, { ok: false, error: "a removal names the market on the watch list: id" });
      return;
    }
    if (wlAction === "replace" && !(wlBody && wlBody.id)) {
      sendJSON(res, 400, { ok: false, error: "a replacement names the market on the watch list: id" });
      return;
    }
    if (wlAction === "clear" && !(wlBody && wlBody.accountId)) {
      sendJSON(res, 400, { ok: false, error: "a clear names the account: accountId" });
      return;
    }
    if (wlAction === "note" && !(wlBody && wlBody.id)) {
      sendJSON(res, 400, { ok: false, error: "a note names the market on the watch list: id" });
      return;
    }
    if (wlAction === "import" && !(wlBody && wlBody.text)) {
      sendJSON(res, 400, { ok: false, error: "an import carries its lines of markets: text" });
      return;
    }
    const wlShared = Object.assign({}, wlBody, { action: wlAction, who: wlWho });
    try {
      let made = null;
      if (wlAction === "add") made = await store.watchAdd(wlShared);
      else if (wlAction === "remove") made = await store.watchRemove(wlShared);
      else if (wlAction === "replace") made = await store.watchReplace(wlShared);
      else if (wlAction === "clear") made = await store.watchClear(wlShared);
      else if (wlAction === "import") made = await store.watchImport(wlShared);
      else if (wlAction === "note") made = await store.watchNote(wlShared);
      else made = await store.watchReading(wlShared);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the market watch list could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the market watch list could not be changed" });
    }
    return;
  }

  /* ---- the archive of removed watched markets (server/watchlist.js): every
     market taken off the watch list — by remove, clear or replace — is a
     snapshot kept in meta with its country, path, note, account, removal
     time and reason; the newest two hundred are kept and read back after a
     restart. Only the owner reads the archive; `account` narrows to one
     account, `country` to one country of two letters, `path` to one trade
     path, `q` to a search text of at most sixty characters matched without
     case in the note, country and path, and `from`/`to` to a range of real
     days (an invalid value or range is 400, a scoped account 403), as JSON or
     a CSV with the header
     country,path,note,removedAt,reason,account. The owner also restores one
     archived row with POST action restore, named by its removedAt, country
     and path, every row of one account with POST action restore-account, or
     every row that matches the archive filters — account, country, path and
     from/to — with POST action restore-filter; each restored market writes
     watch.restore. ---- */
  if (pathname === "/api/watch-archive") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    if (req.method === "POST") {
      if (!authorized(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
        return;
      }
      if (!auth.sameOrigin(req)) {
        sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
        return;
      }
      if (tooManyRoomWrites(clientAddress(req))) {
        sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
        return;
      }
      let waBody = null;
      try {
        const rawWa = await readBody(req);
        waBody = rawWa ? JSON.parse(rawWa) : null;
      } catch (err) {
        sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
        return;
      }
      const waAction = String((waBody && waBody.action) || "").trim().toLowerCase();
      if (waAction !== "restore" && waAction !== "restore-account" &&
        waAction !== "restore-filter") {
        sendJSON(res, 400, { ok: false,
          error: "action must be restore, restore-account or restore-filter" });
        return;
      }
      try {
        const waInput = Object.assign({}, waBody, {
          action: waAction, who: personOf(req) });
        const made = waAction === "restore-filter"
          ? await store.watchArchiveRestoreFilter(waInput)
          : (waAction === "restore-account"
            ? await store.watchArchiveRestoreAccount(waInput)
            : await store.watchArchiveRestore(waInput));
        sendJSON(res, made.ok ? 200 : (made.status || 400), made);
      } catch (err) {
        console.error("[irx] the watch archive could not be restored:", err.message);
        sendJSON(res, 500, { ok: false, error: "the watch archive could not be restored" });
      }
      return;
    }
    const waFormat = url.searchParams.get("format") || "json";
    if (waFormat !== "json" && waFormat !== "csv") {
      sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
      return;
    }
    try {
      const waRead = await store.watchArchiveRead({
        account: String(url.searchParams.get("account") || "").trim(),
        country: String(url.searchParams.get("country") || "").trim(),
        path: String(url.searchParams.get("path") || "").trim(),
        q: String(url.searchParams.get("q") || "").trim(),
        from: String(url.searchParams.get("from") || "").trim(),
        to: String(url.searchParams.get("to") || "").trim(),
        who: personOf(req)
      });
      if (waFormat === "json" || !waRead.ok) {
        sendJSON(res, waRead.ok ? 200 : (waRead.status || 400), waRead);
        return;
      }
      const waRules = require("./watchlist.js");
      const waText = waRules.archiveCsv(waRead);
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": "attachment; filename=irx-watch-archive.csv",
        "x-irx-rows": String(Array.isArray(waRead.rows) ? waRead.rows.length : 0),
        "content-length": Buffer.byteLength(waText)
      });
      res.end(waText);
    } catch (err) {
      console.error("[irx] the watch archive could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the watch archive could not be read" });
    }
    return;
  }

  /* ---- the periodic watch summary (server/watchsummary.js): a reading of
     every market on the local market watch list for a range of days — the
     cases of the range that ask there, the quantity they ask for, the
     discovery engine's gap now and its written reasons — with totals, as
     the numbers and as a CSV file, narrowed by `country` and `path` when
     they are named. A range that is not two real days, or whose end is
     before its start, is 400; an invalid country or path is 400 too; any
     signed-in account with `state:read` reads it, and nothing is written or
     sent. An optional second range (compareFrom and compareTo, each a real
     day and the end not before the start, otherwise 400) adds the compare
     block with each market's two ranges, their differences, the totals of
     both and the difference, and the new and reduced marks; the CSV is then
     the comparison table named irx-watch-summary-compare-<from>-<to>.csv. ---- */
  if (pathname === "/api/watch-summary") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const wsFormat = url.searchParams.get("format") || "json";
    if (wsFormat !== "json" && wsFormat !== "csv") {
      sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
      return;
    }
    try {
      const wsRead = await store.watchSummaryRead({
        from: String(url.searchParams.get("from") || "").trim(),
        to: String(url.searchParams.get("to") || "").trim(),
        country: String(url.searchParams.get("country") || "").trim(),
        path: String(url.searchParams.get("path") || "").trim(),
        compareFrom: String(url.searchParams.get("compareFrom") || "").trim(),
        compareTo: String(url.searchParams.get("compareTo") || "").trim(),
        who: personOf(req)
      });
      if (wsFormat === "json" || !wsRead.ok) {
        sendJSON(res, wsRead.ok ? 200 : (wsRead.status || 400), wsRead);
        return;
      }
      const wsRules = require("./watchsummary.js");
      const wsCompare = Boolean(wsRead.compare);
      const wsText = wsCompare ? wsRules.compareCsv(wsRead) : wsRules.csv(wsRead);
      const wsRows = wsCompare && wsRead.compare && Array.isArray(wsRead.compare.rows)
        ? wsRead.compare.rows.length : wsRead.rows.length;
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": "attachment; filename=" + (wsCompare
          ? "irx-watch-summary-compare-" : "irx-watch-summary-") +
          wsRead.from + "-" + wsRead.to + ".csv",
        "x-irx-rows": String(wsRows),
        "content-length": Buffer.byteLength(wsText)
      });
      res.end(wsText);
    } catch (err) {
      console.error("[irx] the watch summary could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the watch summary could not be read" });
    }
    return;
  }

  /* ---- the weekly watch digest (server/watchdigest.js): for each account
     with a watched market that has a new gap or new demand since its previous
     reading, one outbox row on the internal channel for that account, once in
     each ISO week, with the list of that week's markets and the reason of
     each and no contact or case id in the words. GET reads what the week
     would queue and what is already queued — narrowed by `account` when one
     is named — or, with format=csv, the queued WATCHWEEK rows as a CSV file
     with the header week,account,country,path,reasons,queuedAt; POST queues
     the new rows; only a role that reads every row reaches it, and nothing
     is sent: the row waits in the outbox for the relay. ---- */
  if (pathname === "/api/watch-digest") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    const wdWho = personOf(req);
    if (req.method === "GET") {
      const wdFormat = url.searchParams.get("format") || "json";
      if (wdFormat !== "json" && wdFormat !== "csv") {
        sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
        return;
      }
      try {
        const listed = await store.watchDigestRead({
          day: String(url.searchParams.get("day") || "").trim(),
          account: String(url.searchParams.get("account") || "").trim(),
          who: wdWho });
        if (wdFormat === "json" || !listed.ok) {
          sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
          return;
        }
        const wdRules = require("./watchdigest.js");
        const wdLines = wdRules.rows(listed);
        const wdText = wdRules.csv(listed);
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "cache-control": "no-store",
          "content-disposition": "attachment; filename=irx-watch-digest.csv",
          "x-irx-rows": String(Math.max(0, wdLines.length - 1)),
          "content-length": Buffer.byteLength(wdText)
        });
        res.end(wdText);
      } catch (err) {
        console.error("[irx] the weekly watch digest could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the weekly watch digest could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let wdBody = null;
    try {
      const rawWd = await readBody(req);
      wdBody = rawWd ? JSON.parse(rawWd) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.watchDigestRun({
        day: String((wdBody && wdBody.day) || "").trim(),
        who: wdWho });
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the weekly watch digest could not be queued:", err.message);
      sendJSON(res, 500, { ok: false, error: "the weekly watch digest could not be queued" });
    }
    return;
  }

  /* ---- the daily watch digest (server/watchdaily.js): for each account with
     a watched market that has a new gap or new demand since its previous
     reading, one outbox row on the internal channel for that account, once in
     each day, with the list of that day's markets and the reason of each and
     no contact or case id in the words. GET reads what the day would queue
     and what is already queued — narrowed by `account` when one is named and
     by `from`/`to` when a range of real days is asked on the queued digests —
     or, with format=csv, the queued WATCHDAY rows as a CSV file; POST queues
     the new rows — for one account when `account` names it, and nothing for
     an account with no row of the day; only a role that reads every row
     reaches it, and nothing is sent: the row waits in the outbox for the
     relay. ---- */
  if (pathname === "/api/watch-daily") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    const wnWho = personOf(req);
    if (req.method === "GET") {
      const wnFormat = url.searchParams.get("format") || "json";
      if (wnFormat !== "json" && wnFormat !== "csv") {
        sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
        return;
      }
      try {
        const listed = await store.watchDailyRead({
          day: String(url.searchParams.get("day") || "").trim(),
          account: String(url.searchParams.get("account") || "").trim(),
          from: String(url.searchParams.get("from") || "").trim(),
          to: String(url.searchParams.get("to") || "").trim(),
          who: wnWho });
        if (wnFormat === "json" || !listed.ok) {
          sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
          return;
        }
        const wnRules = require("./watchdaily.js");
        const wnLines = wnRules.rows(listed);
        const wnText = wnRules.csv(listed);
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "cache-control": "no-store",
          "content-disposition": "attachment; filename=irx-watch-daily.csv",
          "x-irx-rows": String(Math.max(0, wnLines.length - 1)),
          "content-length": Buffer.byteLength(wnText)
        });
        res.end(wnText);
      } catch (err) {
        console.error("[irx] the daily watch digest could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the daily watch digest could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let wnBody = null;
    try {
      const rawWn = await readBody(req);
      wnBody = rawWn ? JSON.parse(rawWn) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.watchDailyRun({
        day: String((wnBody && wnBody.day) || "").trim(),
        account: String((wnBody && wnBody.account) || "").trim(),
        who: wnWho });
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the daily watch digest could not be queued:", err.message);
      sendJSON(res, 500, { ok: false, error: "the daily watch digest could not be queued" });
    }
    return;
  }

  /* ---- the matching engine: which verified suppliers could serve one request,
     with the reasons. Only a role that reads every row reaches it (the internal
     decision logic is not a buyer's or a supplier's to call); it returns a ranking
     and never chooses a supplier. ---- */
  if (pathname === "/api/matching") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    try {
      sendJSON(res, 200, await store.matchRequest({
        requestId: String(url.searchParams.get("request") || "").trim(),
        who: { id: actorIdOf(req), role: roleOf(req) }
      }));
    } catch (err) {
      console.error("[irx] the matching could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the matching could not be read" });
    }
    return;
  }

  /* ---- the tools of one case: search, match, translate and contract, in one
     place and bound to its caseId (server/casetools.js). GET opens the case and
     lists the tools; POST runs one tool and writes the trail. The server decides
     the Scope (the case's own account, or a role that reads every row) and the
     module keeps the same rules; a contract is the contract room's own draft. ---- */
  if (pathname === "/api/tools") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        const openedTools = await store.caseToolOpen({
          caseId: String(url.searchParams.get("case") || "").trim(),
          who: personOf(req) });
        sendJSON(res, openedTools.ok ? 200 : (openedTools.status || 400), openedTools);
      } catch (err) {
        console.error("[irx] the case tools could not be opened:", err.message);
        sendJSON(res, 500, { ok: false, error: "the case tools could not be opened" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:write")) return;
    let toolBody = null;
    try {
      const raw = await readBody(req);
      toolBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const ranTool = await store.caseToolRun(Object.assign({}, toolBody,
        { who: personOf(req) }));
      sendJSON(res, ranTool.ok ? 200 : (ranTool.permission ? 403 : (ranTool.status || 400)),
        ranTool);
    } catch (err) {
      console.error("[irx] the case tool could not be run:", err.message);
      sendJSON(res, 500, { ok: false, error: "the case tool could not be run" });
    }
    return;
  }

  /* ---- the canonical product registry (server/products.js): one product per
     canonical identity, one offering per supplier and product, and the owner or
     manager review of a probable match. The public view is an allow-list without
     a company name or contact. ---- */
  if (pathname === "/api/public/products") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    try {
      const listed = await store.productPublic({
        id: String(url.searchParams.get("id") || "").trim(),
        q: String(url.searchParams.get("q") || url.searchParams.get("product") || "").trim(),
        category: String(url.searchParams.get("category") || "").trim()
      });
      sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
    } catch (err) {
      console.error("[irx] the public product registry could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the public product registry could not be read" });
    }
    return;
  }

  if (pathname === "/api/products") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const prodWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        const listed = await store.productList({
          who: prodWho,
          q: String(url.searchParams.get("q") || url.searchParams.get("product") || "").trim(),
          category: String(url.searchParams.get("category") || "").trim(),
          state: String(url.searchParams.get("state") || url.searchParams.get("status") || "").trim()
        });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the product registry could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the product registry could not be read" });
      }
      return;
    }
    if (!rbac.allows(roleOf(req), "records:write") &&
        !rbac.allows(roleOf(req), "records:own")) {
      sendJSON(res, 403, { ok: false, permission: "records:own",
        error: "this role may not register a product offering" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let prodBody = null;
    try {
      const rawProd = await readBody(req);
      prodBody = rawProd ? JSON.parse(rawProd) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.productAct(Object.assign({}, prodBody || {}, { who: prodWho }));
      const status = made.ok ? 200 : (made.probable || made.status === 202 ? 202
        : (made.duplicate ? 409 : (made.permission ? 403 : (made.status || 400))));
      sendJSON(res, status, made);
    } catch (err) {
      console.error("[irx] the product registry could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the product registry could not be changed" });
    }
    return;
  }

  /* ---- global demand intelligence (server/demandintel.js): public purchasing
     demand recorded with source, day and quality, ranked for the internal desk
     and joined read-only to the supply registry. Private customer inquiries are
     never read here. ---- */
  if (pathname === "/api/demand-intel") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const dmdWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "records:all")) return;
      try {
        const read = await store.demandIntelRead({
          who: dmdWho,
          status: String(url.searchParams.get("status") || "").trim(),
          product: String(url.searchParams.get("product") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          path: String(url.searchParams.get("path") || "").trim(),
          limit: String(url.searchParams.get("limit") || "").trim(),
          now: String(url.searchParams.get("now") || "").trim(),
          includeClosedMarkets: url.searchParams.get("includeClosedMarkets") === "1",
          raw: url.searchParams.get("raw") === "1"
        });
        sendJSON(res, read.ok ? 200 : (read.status || 403), read);
      } catch (err) {
        console.error("[irx] the demand intelligence could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the demand intelligence could not be read" });
      }
      return;
    }
    if (refuses(req, res, "records:write")) return;
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let dmdBody = null;
    try {
      const rawDmd = await readBody(req);
      dmdBody = rawDmd ? JSON.parse(rawDmd) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.demandIntelAct(Object.assign({}, dmdBody || {}, { who: dmdWho }));
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.permission ? 403 : (made.status || 400))), made);
    } catch (err) {
      console.error("[irx] the demand intelligence could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the demand intelligence could not be changed" });
    }
    return;
  }

  /* ---- partner acquisition and communication (server/outreach.js): one thread
     per partner and purpose across channels, a bilingual prepared message, the
     configured channel check, response classification, approved FAQ answers,
     follow-ups, registration and confirmation. Nothing is sent outside unless a
     channel is configured; the channel itself is the outbox's own relay. ---- */
  if (pathname === "/api/outreach") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const outWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "message:read")) return;
      try {
        if (url.searchParams.get("faqs") === "1") {
          sendJSON(res, 200, await store.outreachFaqList({ who: outWho }));
          return;
        }
        const listed = await store.outreachList({
          who: outWho,
          id: String(url.searchParams.get("id") || "").trim(),
          state: String(url.searchParams.get("state") || "").trim()
        });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the partner outreach could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the partner outreach could not be read" });
      }
      return;
    }
    if (refuses(req, res, "message:write")) return;
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let outBody = null;
    try {
      const rawOut = await readBody(req);
      outBody = rawOut ? JSON.parse(rawOut) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const outAction = String((outBody && outBody.action) || "prepare").trim().toLowerCase();
    const outShared = Object.assign({}, outBody || {}, { who: outWho });
    try {
      let made = null;
      if (outAction === "prepare") made = await store.outreachPrepare(outShared);
      else if (outAction === "send") made = await store.outreachSend(outShared);
      else if (outAction === "respond") made = await store.outreachRespond(outShared);
      else if (outAction === "follow-up" || outAction === "followup") made = await store.outreachFollowUp(outShared);
      else if (outAction === "escalate") made = await store.outreachEscalate(outShared);
      else if (outAction === "registration") made = await store.outreachRegistration(outShared);
      else if (outAction === "confirm") made = await store.outreachConfirm(outShared);
      else if (outAction === "close") made = await store.outreachClose(outShared);
      else if (outAction === "faq" || outAction === "faq-add") made = await store.outreachFaqAdd(outShared);
      else if (outAction === "faq-list") made = await store.outreachFaqList(outShared);
      else {
        sendJSON(res, 400, { ok: false, error: "action must be prepare, send, respond, " +
          "follow-up, escalate, registration, confirm, close, faq, faq-add or faq-list" });
        return;
      }
      const status = made.ok ? 200 : (made.duplicate || made.code === "channel_unavailable" ? 409
        : (made.permission ? 403 : (made.status || 400)));
      sendJSON(res, status, made);
    } catch (err) {
      console.error("[irx] the partner outreach could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the partner outreach could not be changed" });
    }
    return;
  }

  /* ---- logistics referral records (server/referrals.js): IRX introduces a
     provider to a customer, the provider alone contracts and performs, and the
     agreed commission, eligibility and actual receipts stay on this record. ---- */
  if (pathname === "/api/referrals") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const refWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "cost:read")) return;
      try {
        const listed = await store.referralList({
          who: refWho,
          id: String(url.searchParams.get("id") || "").trim()
        });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the referrals could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the referrals could not be read" });
      }
      return;
    }
    if (refuses(req, res, "records:write")) return;
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let refBody = null;
    try {
      const rawRef = await readBody(req);
      refBody = rawRef ? JSON.parse(rawRef) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const refAction = String((refBody && refBody.action) || "create").trim().toLowerCase();
    const refShared = Object.assign({}, refBody || {}, { who: refWho });
    try {
      let made = null;
      if (refAction === "create") made = await store.referralCreate(refShared);
      else if (refAction === "eligible") made = await store.referralEligible(refShared);
      else if (refAction === "receive") made = await store.referralReceive(refShared);
      else if (refAction === "cancel") made = await store.referralCancel(refShared);
      else if (refAction === "list") made = await store.referralList(refShared);
      else {
        sendJSON(res, 400, { ok: false, error: "action must be create, eligible, receive, cancel or list" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.permission ? 403 : (made.status || 400))), made);
    } catch (err) {
      console.error("[irx] the referral could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the referral could not be changed" });
    }
    return;
  }

  /* ---- the central opportunity view (server/opportunity.js): one case joined
     read-only with its offers, negotiations, disclosures, services, referrals,
     deals and ledgers. Every supplier and provider stays apart; a match or an
     introduction is never counted as a completed transaction or a receipt. ---- */
  if (pathname === "/api/opportunity") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:all")) return;
    try {
      const viewed = await store.opportunityRead({
        caseId: String(url.searchParams.get("caseId") || url.searchParams.get("id") || "").trim(),
        who: personOf(req)
      });
      sendJSON(res, viewed.ok ? 200 : (viewed.status || 403), viewed);
    } catch (err) {
      console.error("[irx] the opportunity view could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the opportunity view could not be read" });
    }
    return;
  }

  /* ---- the acquisition register: a buyer, a supplier or an opportunity found in
     a permitted public source, with its evidence, and a person's review. A lead is
     discovered, reviewed, promoted (into a party record, its own verification still
     ahead) or rejected with a reason; nothing discovered is ever called verified. ---- */
  if (pathname === "/api/acquisition") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const acqWho = { id: actorIdOf(req), role: roleOf(req),
      repId: String((auth.session(req) || {}).repId || "") };
    if (req.method === "GET") {
      if (refuses(req, res, "party:read")) return;
      try {
        /* The register of the discovery sources alone, when asked for it:
           every proposed source, its access and whether it needs the owner's
           approval; a role that may not read it is refused by the module. */
        if (url.searchParams.get("sources")) {
          const sourceRows = await store.acqSourcesList({ who: acqWho });
          sendJSON(res, sourceRows.ok ? 200 : (sourceRows.status || 403), sourceRows);
          return;
        }
        /* The module decides: a role that may not read the register is refused
           with its own status, as every other read is. */
        const listed = await store.acqList({ who: acqWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the leads could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the leads could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    let acqBody = null;
    try {
      const raw = await readBody(req);
      acqBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const acqAction = String((acqBody && acqBody.action) || "");
    if (acqAction === "promote" ||
        ["validate", "decide", "category", "scope", "activity-review",
         "source", "source-state", "source-approve", "source-report",
         "recheck", "probe"].indexOf(acqAction) !== -1) {
      if (refuses(req, res, "party:write")) return;
    } else if (["discover", "review", "reject", "activity"]
        .indexOf(acqAction) !== -1) {
      if (refuses(req, res, "records:write")) return;
    } else if (acqAction === "check" || acqAction === "stale") {
      if (refuses(req, res, "party:read")) return;
    } else {
      sendJSON(res, 400, { ok: false, error: "action must be discover, review, reject, promote, " +
        "check, validate, decide, category, scope, activity, activity-review, source, " +
        "source-state, source-approve, source-report, recheck, probe or stale" });
      return;
    }
    const acqShared = Object.assign({}, acqBody, { who: acqWho, by: actorName(req) });
    try {
      let made = null;
      if (acqAction === "discover") made = await store.acqDiscover(acqShared);
      else if (acqAction === "promote") made = await store.acqPromote(acqShared);
      else if (acqAction === "check") made = await store.acqCheck(acqShared);
      else if (acqAction === "validate") made = await store.acqValidate(acqShared);
      else if (acqAction === "decide") made = await store.acqReviewDecide(acqShared);
      else if (acqAction === "category") made = await store.acqCategory(acqShared);
      else if (acqAction === "scope") made = await store.acqScope(acqShared);
      else if (acqAction === "activity") made = await store.acqActivity(acqShared);
      else if (acqAction === "activity-review") made = await store.acqActivityReview(acqShared);
      else if (acqAction === "source") made = await store.acqSourceSave(acqShared);
      else if (acqAction === "source-state") made = await store.acqSourceState(acqShared);
      else if (acqAction === "source-approve") made = await store.acqSourceApprove(acqShared);
      else if (acqAction === "source-report") made = await store.acqSourceReport(acqShared);
      else if (acqAction === "recheck") made = await store.acqRecheck(acqShared);
      else if (acqAction === "probe") made = await store.acqProbe(acqShared);
      else if (acqAction === "stale") made = await store.acqStale(acqShared);
      else made = await store.acqMove(Object.assign({}, acqShared,
        { status: acqAction === "review" ? "reviewed" : "rejected" }));
      /* A probable duplicate (202) waits for the manager's review; a refused
         duplicate (409) makes no record. */
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the lead could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the lead could not be changed" });
    }
    return;
  }

  /* ---- the logistics register and cargo beacon: one shipment of one deal, its
     events, and on every event whether it is simulated or recorded (an event with
     no such label is refused). The forward chain is booked → in_transit → customs
     → delivered; delayed and cancelled need their reason, and delivered or
     cancelled is final. ---- */
  if (pathname === "/api/logistics") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const shipActor = personOf(req);
    /* The account's own id, role and supplier link, read from the session record:
       a scoped account reads and records the shipments of its own deals only. */
    const shipWho = shipActor;
    if (req.method === "GET") {
      /* The module decides who reads the register: a role that reads every row
         reads it whole; a supplier account reads the shipments of its own deals
         and any other scoped account those of the deals it owns, and no other. */
      try {
        const listed = await store.logisticList({
          dealId: String(url.searchParams.get("deal") || "").trim(),
          mode: String(url.searchParams.get("mode") || "").trim(), who: shipWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the shipments could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the shipments could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    /* The module decides: the company's role writes through service:write, and a
       supplier account records an event of its own shipment only. */
    let shipBody = null;
    try {
      const raw = await readBody(req);
      shipBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const shipAction = String((shipBody && shipBody.action) || "");
    if (["create", "event"].indexOf(shipAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be create or event" });
      return;
    }
    const shipShared = Object.assign({}, shipBody, { who: shipWho, by: actorName(req),
      deals: (((store.snapshot() || {}).data) || {}).deals || [] });
    try {
      const made = shipAction === "create"
        ? await store.logisticCreate(shipShared)
        : await store.logisticEvent(shipShared);
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the shipment could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the shipment could not be changed" });
    }
    return;
  }

  /* ---- the one commission truth of a deal: the verified commission line of the
     cost file is the source when the file exists; otherwise the deal record's own
     commission is named as the fallback, never mixed silently. ---- */
  if (pathname === "/api/commission") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "cost:read")) return;
    const deal = String(url.searchParams.get("deal") || "").trim();
    if (!deal) {
      sendJSON(res, 400, { ok: false, error: "name the deal: ?deal=DEAL-…" });
      return;
    }
    try {
      sendJSON(res, 200, await store.commissionTruth({ dealId: deal,
        viewer: viewerOf(req) }));
    } catch (err) {
      console.error("[irx] the commission truth could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the commission truth could not be read" });
    }
    return;
  }

  /* ---- the invoice register: the commission IRX invoices for a deal, its payments
     (each naming the collection-ledger event it came from) and its void. A payment
     id twice is refused, payments never exceed the invoice, a paid invoice is not
     voided, and voiding is the owner's act with its reason. ---- */
  if (pathname === "/api/invoices") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const invWho = { id: actorIdOf(req), role: roleOf(req) };
    if (req.method === "GET") {
      if (refuses(req, res, "cost:read")) return;
      try {
        sendJSON(res, 200, await store.invoiceList({
          dealId: String(url.searchParams.get("deal") || "").trim(), who: invWho }));
      } catch (err) {
        console.error("[irx] the invoices could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the invoices could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "cost:write")) return;
    let invBody = null;
    try {
      const raw = await readBody(req);
      invBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const invAction = String((invBody && invBody.action) || "");
    if (["create", "issue", "pay", "void", "cheque-add", "cheque-clear", "cheque-bounce"]
        .indexOf(invAction) === -1) {
      sendJSON(res, 400, { ok: false,
        error: "action must be create, issue, pay, void, cheque-add, cheque-clear or cheque-bounce" });
      return;
    }
    const invShared = Object.assign({}, invBody, { who: invWho, by: actorName(req) });
    try {
      let made = null;
      if (invAction === "create") made = await store.invoiceCreate(invShared);
      else if (invAction === "issue") made = await store.invoiceIssue(invShared);
      else if (invAction === "pay") made = await store.invoicePay(invShared);
      else if (invAction === "cheque-add") made = await store.invoiceChequeAdd(invShared);
      else if (invAction === "cheque-clear") made = await store.invoiceChequeClear(invShared);
      else if (invAction === "cheque-bounce") made = await store.invoiceChequeBounce(invShared);
      else made = await store.invoiceVoid(invShared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the invoice could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the invoice could not be changed" });
    }
    return;
  }

  /* ---- the support centre: one ticket of one person, its thread, and its
     closing with a reason. A role without `records:all` reads and answers only
     its own tickets. ---- */
  if (pathname === "/api/tickets") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    /* The ticket belongs to the account id, never the display name: two accounts
       with the same name are still two people. A request with no session keeps its
       explicit service/open identity from personOf. */
    const ticketActor = personOf(req);
    const ticketWho = { id: ticketActor.id, role: ticketActor.role };
    if (req.method === "GET") {
      if (refuses(req, res, "message:read")) return;
      try {
        sendJSON(res, 200, await store.ticketList({ who: ticketWho }));
      } catch (err) {
        console.error("[irx] the tickets could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the tickets could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "message:write")) return;
    let ticketBody = null;
    try {
      const raw = await readBody(req);
      ticketBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const ticketAction = String((ticketBody && ticketBody.action) || "");
    if (["create", "reply", "close"].indexOf(ticketAction) === -1) {
      sendJSON(res, 400, { ok: false, error: "action must be create, reply or close" });
      return;
    }
    const ticketShared = Object.assign({}, ticketBody, { who: ticketWho,
      by: actorName(req) });
    try {
      const made = ticketAction === "create" ? await store.ticketCreate(ticketShared)
        : ticketAction === "reply" ? await store.ticketReply(ticketShared)
          : await store.ticketClose(ticketShared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the ticket could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the ticket could not be changed" });
    }
    return;
  }

  /* ---- the Document Center: a private file attached to a deal or a company. The
     bytes are kept with the record in the meta table (no external storage), under
     an allow-listed type and a hard size cap. The raw file is handed out only to a
     role that may read documents, as an attachment with no-store, never as a field
     of a list. A document is verified by the owner, the manager or compliance. ---- */
  if (pathname === "/api/documents") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const docWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "doc:read")) return;
      const raw = String(url.searchParams.get("raw") || "").trim();
      try {
        if (raw) {
          const got = await store.documentFile({ id: raw, who: docWho });
          if (!got.ok) {
            sendJSON(res, got.status || 404, { ok: false, error: got.error });
            return;
          }
          const buffer = Buffer.from(String(got.data || ""), "base64");
          res.writeHead(200, {
            "content-type": got.mime,
            "content-length": buffer.length,
            "content-disposition": "attachment; filename=\"" +
              String(got.name || "document").replace(/["\\\r\n]/g, "_") + "\"",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff"
          });
          res.end(buffer);
          return;
        }
        const dealId = String(url.searchParams.get("deal") || "").trim();
        const partyId = String(url.searchParams.get("party") || "").trim();
        sendJSON(res, 200, await store.documentList({ dealId: dealId, partyId: partyId,
          who: docWho }));
      } catch (err) {
        console.error("[irx] the documents could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the documents could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    let body = null;
    try {
      const rawBody = await readBody(req, 500000);
      body = rawBody ? JSON.parse(rawBody) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const docAction = String((body && body.action) || "");
    if (docAction === "create") {
      if (refuses(req, res, "doc:write")) return;
    } else if (docAction === "verify") {
      if (refuses(req, res, "doc:verify")) return;
    } else {
      sendJSON(res, 400, { ok: false, error: "action must be create or verify" });
      return;
    }
    if (needsCode(req, res)) return;
    const docShared = Object.assign({}, body, { who: docWho, by: actorName(req),
      byId: actorIdOf(req) });
    try {
      const made = docAction === "create"
        ? await store.documentCreate(docShared)
        : await store.documentVerify(docShared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the document could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the document could not be changed" });
    }
    return;
  }

  /* ---- the held evidence of the bypass scan: one queue over the messages,
     the negotiation messages, the contract versions, the documents (and their
     images) and the disclosures the scan held for review, with its filter by
     kind and by sign. Only the owner, the manager and compliance read it
     (`held:read`); the same three release or reject one held record, with its
     reason when rejected, and the decision is written in the Audit trail. ---- */
  if (pathname === "/api/held") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "held:read")) return;
    const heldWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.heldList({
          kind: String(url.searchParams.get("kind") || "").trim(),
          flag: String(url.searchParams.get("flag") || "").trim(),
          who: heldWho });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the held evidence could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the held evidence could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (tooManyRoomWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }
    let heldBody = null;
    try {
      const rawHeld = await readBody(req);
      heldBody = rawHeld ? JSON.parse(rawHeld) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    if (String((heldBody && heldBody.action) || "") !== "review") {
      sendJSON(res, 400, { ok: false, error: "action must be review" });
      return;
    }
    const heldShared = Object.assign({}, heldBody, { who: heldWho });
    try {
      const made = await store.heldReview(heldShared);
      sendJSON(res, made.ok ? 200 : (made.conflict ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the held evidence could not be reviewed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the held evidence could not be reviewed" });
    }
    return;
  }

  /* The rates: a record per rate, with its source, its kind, the moment it was
     taken and the moment it stops being a price. */
  if (pathname === "/api/rates") {
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "rate:read")) return;
      try {
        sendJSON(res, 200, await store.rateList());
      } catch (err) {
        sendJSON(res, 500, { ok: false, error: "the rates could not be read" });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "rate:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "add");
    const shared = Object.assign({}, body, { viewer: viewerOf(req), by: actorName(req) });
    try {
      const made = action === "expire"
        ? await store.rateExpire(shared)
        : await store.rateAdd(shared);
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the rate could not be written:", err.message);
      sendJSON(res, 500, { ok: false, error: "the rate could not be written" });
    }
    return;
  }

  /* ---- the rows of one person: server/scope.js decides which records a caller may
     read and which record a change may touch. A seller reads the book it was given,
     a supplier only its own offers; the lists that do not carry their person yet are
     withheld with the reason, and a role without `records:all` is refused rather
     than shown every row or an empty company. ---- */
  function personOf(request) {
    const who = auth.session(request);
    const role = roleOf(request);
    let id = who ? String(who.accountId || "") : "";
    if (!id && role === "service") id = "SERVICE-API-KEY";
    if (!id && role === "owner" && !auth.enabled()) id = "OPEN-SERVER";
    return scope.person({ id: id, role: role,
      supplierId: who ? who.supplierId : "", intakeId: who ? who.intakeId : "",
      repId: who ? who.repId : "", partyId: who ? who.partyId : "" });
  }

  /* ---- the independent representatives: the owner manages the network, and a
     representative reads its own record, its customers and its missions only. A repId
     in the body never widens a representative's own read: the session's own repId is
     the one the registry compares with. ---- */
  if (pathname === "/api/reps") {
    const actor = personOf(req);
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "rep:read")) return;
      /* The filters of the list (country, region, status and the search words)
         narrow only what this caller may already read; a filter never widens a
         representative's own record to another one. One page of the network
         comes back with its total, its page and its page count. */
      const listed = Object.assign({}, actor, {
        country: String(url.searchParams.get("country") || "").trim(),
        region: String(url.searchParams.get("region") || "").trim(),
        status: String(url.searchParams.get("status") || "").trim(),
        q: String(url.searchParams.get("q") || "").trim(),
        page: String(url.searchParams.get("page") || "").trim(),
        limit: String(url.searchParams.get("limit") || "").trim()
      });
      try {
        const page = await store.repList(listed);
        sendJSON(res, page.ok ? 200 : (page.status || 400), page);
      } catch (err) {
        console.error("[irx] the representatives could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the representatives could not be read" });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "create");
    /* A representative reads its own performance; every change to the network is the
       owner's or the manager's, and the second factor is asked of it. */
    if (action === "performance") {
      if (refuses(req, res, "rep:read")) return;
    } else {
      if (refuses(req, res, "rep:write")) return;
      if (needsCode(req, res)) return;
    }
    const shared = Object.assign({}, body, { role: actor.role, repId: actor.repId,
      by: actorName(req) });
    try {
      let made = null;
      if (action === "create") made = await store.repCreate(shared);
      else if (action === "status") made = await store.repMove(shared);
      else if (action === "assign") made = await store.repAssign(shared);
      else if (action === "unassign") made = await store.repUnassign(shared);
      else if (action === "commission") made = await store.repCommission(shared);
      else if (action === "performance") made = await store.repPerformance(shared);
      else {
        sendJSON(res, 400, { ok: false,
          error: "action must be create, status, assign, unassign, commission or performance" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the representative could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the representative could not be changed" });
    }
    return;
  }

  /* ---- the dashboard of one representative: its own record, its customers
     and missions, the cases of its own customers and the introductions
     approved for it. A representative reads its own only: another repId it
     names is refused with 403, and an account not linked to a representative
     has no dashboard. Nothing is changed here; every rule of the Scope and the
     ownership is server/reps.js. ---- */
  if (pathname === "/api/rep-dashboard") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "rep:read")) return;
    try {
      const dash = await store.repDashboardRead({ who: personOf(req),
        repId: String(url.searchParams.get("repId") || "").trim() });
      sendJSON(res, dash.ok ? 200 : (dash.status || 400), dash);
    } catch (err) {
      console.error("[irx] the representative dashboard could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the representative dashboard could not be read" });
    }
    return;
  }

  /* ---- the marketing of a representative: its campaigns at its own cost, the
     costs of a campaign, and the local market invitations under an alias only
     (server/repmarketing.js). A representative records its own only; the owner
     names the representative it records for; the public reads the invitations
     under the alias alone, with no direct contact. Nothing is paid here. ---- */
  if (pathname === "/api/rep-marketing") {
    const actor = personOf(req);
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "rep:read")) return;
      try {
        const listed = { who: actor,
          repId: String(url.searchParams.get("repId") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          channel: String(url.searchParams.get("channel") || "").trim() };
        const listedOut = await store.repMarketingList(listed);
        sendJSON(res, listedOut.ok ? 200 : (listedOut.status || 400), listedOut);
      } catch (err) {
        console.error("[irx] the representative marketing could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the representative marketing could not be read" });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "");
    const shared = Object.assign({}, body, { who: actor });
    try {
      let made = null;
      if (action === "create") {
        if (refuses(req, res, "records:write")) return;
        made = await store.repMarketingCreate(shared);
      } else if (action === "cost") {
        if (refuses(req, res, "records:write")) return;
        made = await store.repMarketingCost(shared);
      } else if (action === "invite") {
        if (refuses(req, res, "records:write")) return;
        made = await store.repMarketingInvite(shared);
      } else {
        sendJSON(res, 400, { ok: false, error: "action must be create, cost or invite" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the representative marketing could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the representative marketing could not be changed" });
    }
    return;
  }

  /* ---- the service requests: a quote asked of a provider, approved by a person
     before anything is sent, and queued through the one outbox. A representative
     reads its own requests; the owner reads them all and approves them. ---- */
  if (pathname === "/api/services") {
    const actor = personOf(req);
    const withName = Object.assign({}, actor,
      { accountName: actorName(req) });
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in first" });
        return;
      }
      if (refuses(req, res, "service:read")) return;
      try {
        sendJSON(res, 200, await store.serviceList(withName));
      } catch (err) {
        console.error("[irx] the service requests could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the service requests could not be read" });
      }
      return;
    }
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const action = String((body && body.action) || "");
    const shared = Object.assign({}, body, { person: withName });
    /* A service request asks a provider for a quote: IRX buys nothing and stores
       nothing on the way. */
    const svcBoundary = broker.refuse(body);
    if (svcBoundary) {
      sendJSON(res, svcBoundary.status, svcBoundary);
      return;
    }
    /* Reading a comparison and opening a request are the trade desk's; approving and
       awarding are the owner's or the manager's, with the second factor. */
    try {
      let made = null;
      if (action === "create") {
        if (refuses(req, res, "service:write")) return;
        made = await store.serviceCreate(shared);
      } else if (action === "compare") {
        if (refuses(req, res, "service:read")) return;
        made = await store.serviceCompare(shared);
      } else if (action === "approve" || action === "award") {
        if (refuses(req, res, action === "approve" ? "service:approve" : "service:award")) return;
        if (needsCode(req, res)) return;
        made = await store.serviceStep(Object.assign({}, shared,
          { status: action === "approve" ? "approved" : "awarded" }));
      } else if (action === "step") {
        if (refuses(req, res, "service:write")) return;
        made = await store.serviceStep(shared);
      } else {
        sendJSON(res, 400, { ok: false,
          error: "action must be create, step, compare, approve or award" });
        return;
      }
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the service request could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the service request could not be changed" });
    }
    return;
  }

  /* The service-provider registry: a forwarder, a broker or an inspector is
     qualified once and named by its id on a service request. The contact
     details reach only the owner, the manager and compliance; the licence
     expiry is computed by the registry. */
  if (pathname === "/api/providers") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (req.method === "GET") {
      if (refuses(req, res, "service:read")) return;
      try {
        /* The category, the country and the transport mode narrow the
           registry: a filter never widens what the role may read. */
        const listed = await store.providerList({
          who: personOf(req),
          kind: String(url.searchParams.get("kind") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          mode: String(url.searchParams.get("mode") || "").trim()
        });
        sendJSON(res, listed.ok ? 200 : (listed.status || 403), listed);
      } catch (err) {
        console.error("[irx] the service providers could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the service providers could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "service:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    if (String((body && body.action) || "create") !== "create") {
      sendJSON(res, 400, { ok: false, error: "action must be create" });
      return;
    }
    try {
      const made = await store.providerCreate(Object.assign({}, body,
        { who: personOf(req), by: actorName(req) }));
      sendJSON(res, made.ok ? 200 : (made.duplicate ? 409 : (made.status || 400)), made);
    } catch (err) {
      console.error("[irx] the service provider could not be added:", err.message);
      sendJSON(res, 500, { ok: false, error: "the service provider could not be added" });
    }
    return;
  }

  /* The management report of the network and the service requests: every number is a
     count of the records this caller may read, and a record that cannot be placed is
     named in `gaps` rather than counted as something it is not. */
  if (pathname === "/api/reps-summary") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "rep:read")) return;
    try {
      const actor = personOf(req);
      const network = await store.repAll(actor);
      const requests = await store.serviceList(actor);
      const out = require("./opsreport.js").summary({
        representatives: network.representatives || [],
        services: requests.requests || []
      }, Date.now());
      sendJSON(res, 200, Object.assign({ storage: network.storage || requests.storage || "" },
        out));
    } catch (err) {
      console.error("[irx] the management report could not be counted:", err.message);
      sendJSON(res, 500, { ok: false, error: "the report could not be counted" });
    }
    return;
  }

  /* ---- the status view of the representatives and the introductions: the
     network is read by server/reps.js and the introductions are the rewards the
     owner approved in the collection ledgers; a representative reads its own
     record and its own introductions only (server/repstatus.js). ---- */
  if (pathname === "/api/rep-status") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "rep:read")) return;
    try {
      const statusView = await store.repStatusRead({ who: personOf(req) });
      sendJSON(res, statusView.ok ? 200 : (statusView.status || 400), statusView);
    } catch (err) {
      console.error("[irx] the representative status could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the representative status could not be read" });
    }
    return;
  }

  if (pathname === "/api/state") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    const snap = store.snapshot();
    const who = personOf(req);
    const scoped = scope.document(who, (snap && snap.data) || {});
    if (!scoped.ok) {
      sendJSON(res, 403, { ok: false, permission: scoped.permission,
        error: scoped.error });
      return;
    }
    /* A case is read with where it stands: the step of the seventeen, the step
       after it and its open follow-ups, worked out once here from the record
       itself. The owner's desk reads the whole case and a scoped account reads
       its own the way a buyer does (no supplier, no account behind a line). Both
       are copies, so a read never changes the state it read. */
    if (Array.isArray(scoped.data && scoped.data.requests)) {
      const full = scope.everything(who);
      scoped.data.requests = scoped.data.requests.map(function (row) {
        if (!row || typeof row !== "object") return row;
        if (full) return Object.assign({}, row, { progress: requestEngine.progress(row) });
        const shown = requestEngine.view(row, "buyer");
        return shown.ok ? shown.record : null;
      }).filter(Boolean);
    }
    sendJSON(res, 200, Object.assign({}, snap, { data: scoped.data,
      withheld: scoped.withheld }));
    return;
  }

  if (pathname === "/api/public/rfq") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }

    const address = clientAddress(req);
    if (overLimit(String(address))) {
      sendJSON(res, 429, { ok: false, error: "too many requests, try again later" });
      return;
    }

    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }

    try {
      if (risk.isRisky([body && body.product, body && body.message, body && body.name, body && body.company])) {
        sendJSON(res, 422, {
          ok: false,
          error: "suspicious request: weapons or other dangerous goods are never accepted in wartime"
        });
        return;
      }
      const result = await store.intake(body);
      if (!result.ok) {
        sendJSON(res, result.storage ? 503 : 400, result);
        return;
      }
      countHit(String(address));
      sendJSON(res, 200, Object.assign({ ok: true, id: result.id },
        result.caseId ? { caseId: result.caseId } : {},
        result.repeated ? { repeated: true,
          duplicateReason: result.duplicateReason || "" } : {}));
    } catch (err) {
      console.error("[irx] intake failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "request could not be saved" });
    }
    return;
  }

  if (pathname === "/api/assistant") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* The assistant answers with the owner's model key and reads the owner's
       records, so it needs the session as well as the rate limit. */
    if (!signedIn(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "assistant:use")) return;
    const address = clientAddress(req);
    if (limited(String(address))) {
      sendJSON(res, 429, { ok: false, error: "too many requests, try again later" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    const policyCheck = await store.aiPolicyCheck({ stage: (body && body.stage) || "admin" });
    if (!policyCheck || policyCheck.ok !== true || policyCheck.allowed !== true) {
      sendJSON(res, 403, { ok: false, policy: policyCheck,
        error: String((policyCheck && policyCheck.note) ||
          "the owner's AI policy does not allow the assistant at this stage") });
      return;
    }
    try {
      /* A model key that is set is governed by the owner's daily ceiling
         (`IRX_AI_BUDGET_USD`) and every successful call is written to the usage
         ledger; with no key set nothing is called and the prepared answer stands. */
      const modelKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY);
      const answer = await assistant.chat(body && body.text, body && body.history, {
        allowed: function () {
          return modelKey ? store.aiBudget({ estimateMicros: 6000 })
            : Promise.resolve({ ok: true, why: "no model key is set: no model is called" });
        },
        record: function (result) {
          return store.aiRecord({ result: result, actor: actorName(req), task: "assistant" });
        }
      });
      sendJSON(res, 200, { ok: true, en: answer.en, fa: answer.fa,
        model: answer.model || "", usd: answer.usd || 0 });
    } catch (err) {
      console.error("[irx] assistant failed:", err.message);
      sendJSON(res, 502, { ok: false, error: String((err && err.message) || "the assistant could not answer").slice(0, 200) });
    }
    return;
  }

  /* ---- the owner's AI policy: allowed, limited (to named stages) or prohibited.
     Only the owner sets it; any signed-in account reads it. ---- */
  if (pathname === "/api/policy") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const polWho = personOf(req);
    if (req.method === "GET") {
      if (refuses(req, res, "state:read")) return;
      try {
        sendJSON(res, 200, await store.aiPolicyRead({ who: polWho }));
      } catch (err) {
        console.error("[irx] the AI policy could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the AI policy could not be read" });
      }
      return;
    }
    if (!signedIn(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (!auth.sameOrigin(req)) {
      sendJSON(res, 403, { ok: false, error: "the change is not from this page" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    let polBody = null;
    try {
      const raw = await readBody(req);
      polBody = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.aiPolicySet(Object.assign({}, polBody, { who: polWho }));
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the AI policy could not be set:", err.message);
      sendJSON(res, 500, { ok: false, error: "the AI policy could not be set" });
    }
    return;
  }

  /* ---- the Owner understanding pass: a provider-independent, local analysis
     of a message/proposal/contract into a Persian management summary and one
     of three risk categories. No model, key, network or external message is
     used; the owner remains the only decision maker. ---- */
  if (pathname === "/api/assistant/analyze") {
    if (req.method !== "POST") { sendJSON(res, 405, { ok: false, error: "method not allowed" }); return; }
    if (!reads(req)) { sendJSON(res, 401, { ok: false, error: "sign in first" }); return; }
    if (refuses(req, res, "records:all")) return;
    let aBody = null;
    try { const rawA = await readBody(req, 500000); aBody = rawA ? JSON.parse(rawA) : null; }
    catch (err) { sendJSON(res, 400, { ok: false, error: "invalid JSON body" }); return; }
    const analyzed = store.assistantAnalyze(aBody || {});
    sendJSON(res, analyzed.ok ? 200 : (analyzed.status || 400), analyzed);
    return;
  }

  /* ---- the lightweight Barter & Trade Exchange request board (OD-29-04):
     signed-in discovery and expressions of interest; management review and
     follow-up case reference. Contact/confidential fields stay private; no
     settlement, valuation or multilateral offset is calculated here. ---- */
  if (pathname === "/api/barter") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) { sendJSON(res, 401, { ok: false, error: "sign in first" }); return; }
    if (refuses(req, res, "state:read")) return;
    const bWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.barterList({ who: bWho,
          q: String(url.searchParams.get("q") || "").trim(),
          country: String(url.searchParams.get("country") || "").trim(),
          kind: String(url.searchParams.get("kind") || "").trim(),
          status: String(url.searchParams.get("status") || "").trim() });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the barter board could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the barter board could not be read" });
      }
      return;
    }
    if (!authorized(req)) { sendJSON(res, 401, { ok: false, error: "sign in as a member first" }); return; }
    let bBody = null;
    try { const rawB = await readBody(req, 500000); bBody = rawB ? JSON.parse(rawB) : null; }
    catch (err) { sendJSON(res, 400, { ok: false, error: "invalid JSON body" }); return; }
    try {
      const whoB = Object.assign({}, bWho, { name: (auth.session(req) || {}).user || "" });
      const made = String((bBody && bBody.action) || "create").toLowerCase() === "create"
        ? await store.barterCreate(Object.assign({}, bBody || {}, { who: whoB }))
        : await store.barterAction(Object.assign({}, bBody || {}, { who: whoB }));
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the barter board could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the barter board could not be changed" });
    }
    return;
  }

  /* ---- the Owner Decision Register: the current approved policies with their
     version history and account grants. The owner reads the full register and
     is the only role that changes a decision or a grant; another account reads
     only the active policy portions of the topics the owner granted it. Every
     access and change is written in the audit trail. No external service is
     called and no decision is made here. ---- */
  if (pathname === "/api/odr") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const odrWho = personOf(req);
    if (req.method === "GET") {
      try {
        const listed = await store.odrRead({ who: odrWho,
          topic: String(url.searchParams.get("topic") || "").trim(),
          grants: url.searchParams.get("grants") === "1" });
        sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
      } catch (err) {
        console.error("[irx] the Owner Decision Register could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the Owner Decision Register could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    let odrBody = null;
    try {
      const rawOdr = await readBody(req);
      odrBody = rawOdr ? JSON.parse(rawOdr) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.odrAct(Object.assign({}, odrBody || {}, { who: odrWho }));
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the Owner Decision Register could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the Owner Decision Register could not be changed" });
    }
    return;
  }

  /* ---- the AI usage ledger: what the model calls of the day cost and what is
     left of the owner's ceiling. Nothing here calls a model. ---- */
  if (pathname === "/api/ai-usage") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "cost:read")) return;
    try {
      sendJSON(res, 200, await store.aiUsage());
    } catch (err) {
      console.error("[irx] the AI usage could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the AI usage could not be read" });
    }
    return;
  }

  if (pathname === "/api/translate") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* The English is written by the owner's own model key, so this is the
       owner's route: an anonymous caller could spend that key. */
    if (!signedIn(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "assistant:use")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const en = await translate.toEnglish(body && body.text);
      sendJSON(res, 200, { ok: true, en: en });
    } catch (err) {
      console.error("[irx] translation failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "translation failed" });
    }
    return;
  }

  if (pathname === "/api/messages") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* The inbox is correspondence with buyers and suppliers: it opens for the
       owner's session, never for an anonymous visitor. */
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "message:read")) return;
    const snap = store.snapshot();
    /* The inbox is correspondence: a seller reads the messages it sent or received,
       a supplier its own, and only a role that reads every row reads everybody's. */
    const inbox = scope.visible(personOf(req), "messages",
      (snap.data && snap.data.messages) || []);
    if (!inbox.ok) {
      sendJSON(res, 403, { ok: false, permission: inbox.permission,
        error: inbox.error });
      return;
    }
    sendJSON(res, 200, {
      ok: true,
      storage: snap.storage,
      telegram: telegram.configured(),
      messages: inbox.rows
    });
    return;
  }

  /* ---- the one inbox: the account's tickets, messages and negotiation threads
     plus the management conversation records, filtered by channel, status,
     member, company, assignee, follow-up and search words. Each family is read
     with its own rule and its own Scope in server/store.js; a channel or a
     status outside the allowed lists is refused with 400. POST records one
     conversation action (create, update, message, note, translate, followup,
     assign or link); no external channel is called. ---- */
  if (pathname === "/api/inbox") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (req.method === "POST") {
      if (!authorized(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
        return;
      }
      if (refuses(req, res, "message:write")) return;
      let convBody = null;
      try {
        const rawConv = await readBody(req, 500000);
        convBody = rawConv ? JSON.parse(rawConv) : null;
      } catch (err) {
        sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
        return;
      }
      try {
        const convWho = personOf(req);
        const action = String((convBody && convBody.action) || "update").toLowerCase();
        const made = action === "create"
          ? await store.conversationCreate(Object.assign({}, convBody || {},
            { who: Object.assign({}, convWho, { name: (auth.session(req) || {}).user || "" }) }))
          : await store.conversationAction(Object.assign({}, convBody || {},
            { who: Object.assign({}, convWho, { name: (auth.session(req) || {}).user || "" }) }));
        sendJSON(res, made.ok ? 200 : (made.status || 400), made);
      } catch (err) {
        console.error("[irx] the conversation could not be changed:", err.message);
        sendJSON(res, 500, { ok: false, error: "the conversation could not be changed" });
      }
      return;
    }
    if (refuses(req, res, "message:read")) return;
    try {
      const listed = await store.inboxRead({ who: personOf(req),
        channel: String(url.searchParams.get("channel") || "").trim(),
        status: String(url.searchParams.get("status") || "").trim(),
        q: String(url.searchParams.get("q") || "").trim(),
        memberId: String(url.searchParams.get("memberId") || "").trim(),
        partyId: String(url.searchParams.get("partyId") || "").trim(),
        assignee: String(url.searchParams.get("assignee") || "").trim(),
        followUp: String(url.searchParams.get("followUp") || "").trim() });
      sendJSON(res, listed.ok ? 200 : (listed.status || 400), listed);
    } catch (err) {
      console.error("[irx] the inbox could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the inbox could not be read" });
    }
    return;
  }

  /* ---- reusable multilingual message templates: the seven prepared kinds and
     any custom template, with controlled placeholders. Editing stores the
     template in the existing meta store; rendering is local and no translation
     provider is called. ---- */
  if (pathname === "/api/templates") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (req.method === "GET") {
      if (refuses(req, res, "message:read")) return;
      try {
        sendJSON(res, 200, await store.templateList());
      } catch (err) {
        console.error("[irx] the templates could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the templates could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "message:write")) return;
    let tplBody = null;
    try {
      const rawTpl = await readBody(req);
      tplBody = rawTpl ? JSON.parse(rawTpl) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      if (String((tplBody && tplBody.action) || "") === "render") {
        const rendered = store.templateRender(tplBody || {});
        sendJSON(res, rendered.ok ? 200 : (rendered.status || 400), rendered);
        return;
      }
      const saved = await store.templateSave(Object.assign({}, tplBody || {}, {
        who: Object.assign({}, personOf(req), { name: (auth.session(req) || {}).user || "" }) }));
      sendJSON(res, saved.ok ? 200 : (saved.status || 400), saved);
    } catch (err) {
      console.error("[irx] the template could not be changed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the template could not be changed" });
    }
    return;
  }

  if (pathname === "/api/message") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "missing or wrong x-irx-key" });
      return;
    }
    if (refuses(req, res, "message:write")) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      if (risk.isRisky([body && body.fa, body && body.en, body && body.buyer])) {
        sendJSON(res, 422, {
          ok: false,
          error: "suspicious request: weapons or other dangerous goods are never sent in wartime; the file waits for the manager"
        });
        return;
      }
      const result = await store.send(Object.assign({}, body,
        { person: personOf(req) }));
      if (!result.ok) {
        sendJSON(res, result.storage ? 503 : 400, result);
        return;
      }
      /* A message with a recipient is delivered through its outbox row, never beside
         it: the relay tries it now when a channel is configured, and writes down
         what became of it. Without a channel nothing is attempted. */
      if (result.queued && telegram.configured()) {
        relayOutbox(20).catch(function (err) {
          console.error("[irx] outbox relay failed:", err.message);
        });
      }
      sendJSON(res, 200, result);
    } catch (err) {
      console.error("[irx] message failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "message failed" });
    }
    return;
  }

  /* ---- the aggregate demand: the cases counted by country, product and trade
     path, with no buyer, no owner and no case id. It only reads, it needs a
     session, and it carries no name, no contact and no case number: a copy of
     it leaks no person. ---- */
  if (pathname === "/api/demand") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    try {
      const asked = await store.demandRead({
        country: String(url.searchParams.get("country") || "").trim(),
        product: String(url.searchParams.get("product") || "").trim(),
        path: String(url.searchParams.get("path") || "").trim()
      });
      sendJSON(res, asked.ok ? 200 : (asked.status || 400), asked);
    } catch (err) {
      console.error("[irx] the aggregate demand could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the aggregate demand could not be read" });
    }
    return;
  }

  /* ---- the anonymous analytics: the published listings' views and inquiries,
     the cases and the markets they fall in, grouped by country, product and
     trade path with no identity in the answer (server/analytics.js). Every
     number is added from the records; a path outside the four is refused. ---- */
  if (pathname === "/api/analytics") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "state:read")) return;
    try {
      const readAnalytics = await store.analyticsRead({
        country: String(url.searchParams.get("country") || "").trim(),
        product: String(url.searchParams.get("product") || "").trim(),
        path: String(url.searchParams.get("path") || "").trim() });
      sendJSON(res, readAnalytics.ok ? 200 : (readAnalytics.status || 400), readAnalytics);
    } catch (err) {
      console.error("[irx] the analytics could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the analytics could not be read" });
    }
    return;
  }

  /* ---- the owner's own report: numbers counted from the records, and the same
     numbers as a CSV. It only reads, it needs the session, and it carries no
     name, no contact and no message: a copy of it leaks nothing. ---- */
  if (pathname === "/api/report") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "report:read")) return;
    /* One switch only: anything else is refused rather than silently ignored,
       so a typo never returns a file that is not what was asked for. */
    const format = url.searchParams.get("format") || "json";
    if (format !== "json" && format !== "csv") {
      sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
      return;
    }
    const report = require("./report.js");
    const snap = store.snapshot();
    /* A report counts the rows the caller may read, not the company's: it is built
       from the scoped document, so a seller's numbers are its own book. */
    const scoped = scope.document(personOf(req), (snap && snap.data) || {});
    if (!scoped.ok) {
      sendJSON(res, 403, { ok: false, permission: scoped.permission,
        error: scoped.error });
      return;
    }
    /* The commission truth of every deal in the report: the cost file's verified
       commission is the source; the deal record's own number is shown beside it,
       and a difference is named — never silently replaced. A role without
       `cost:read` is given no truth row (the call is refused and skipped). */
    const truths = [];
    const truthRows = scoped.data && Array.isArray(scoped.data.deals) ? scoped.data.deals : [];
    for (const one of truthRows.slice(0, 200)) {
      if (!one || !one.id) continue;
      const truth = await store.commissionTruth({ dealId: one.id,
        viewer: viewerOf(req) });
      if (!truth || truth.ok !== true) continue;
      const differs = Boolean(truth.commission && truth.dealCommission !== null &&
        String(truth.commission.value) !== String(truth.dealCommission));
      truths.push({ dealId: one.id, source: truth.source,
        commission: truth.commission, dealCommission: truth.dealCommission,
        differs: differs, degraded: Boolean(truth.degraded),
        costReadError: truth.costReadError || "",
        confidence: truth.confidence || "" });
    }
    /* The held evidence of the bypass scan belongs to the three roles that
       hold it (`held:read`): the report then names the counts by kind and by
       sign and lists the held records, narrowed by the kind and the sign the
       caller names. Any other role's report says the block is withheld. */
    let held = null;
    if (rbac.allows(roleOf(req), "held:read")) {
      try {
        const listed = await store.heldList({
          kind: String(url.searchParams.get("kind") || "").trim(),
          flag: String(url.searchParams.get("flag") || "").trim(),
          who: personOf(req) });
        if (listed && listed.ok) held = listed;
      } catch (err) {
        held = null;
      }
    }
    const out = report.summary(scoped.data, snap, truths, held);
    out.withheld = scoped.withheld;
    if (format === "json") {
      out.commissionTruthRows = truths;
      sendJSON(res, 200, Object.assign({ ok: true }, out));
      return;
    }
    const text = report.csv(out);
    try {
      const exporter = auth.session(req);
      await store.recordEvent({ action: "report.export", actor: (exporter && (exporter.accountId || exporter.user)) || actorIdOf(req) || "anonymous",
        role: roleOf(req) || "none", result: "ok", recordTable: "report", source: "api",
        note: "csv export of " + String(report.rows(out).length) + " rows" });
    } catch (err) { /* the export returns its file even if the note fails */ }
    res.writeHead(200, {
      "content-type": "text/csv; charset=utf-8",
      "cache-control": "no-store",
      "content-disposition": "attachment; filename=irx-report-" + out.at.slice(0, 10) + ".csv",
      "x-irx-rows": String(report.rows(out).length),
      "content-length": Buffer.byteLength(text)
    });
    res.end(text);
    return;
  }

  /* ---- the audit trail: who changed what, newest first. It only reads, it
     needs the session, and it is never written by a route - the server writes it
     inside the same transaction as the change it records. ---- */
  if (pathname === "/api/audit") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "audit:read")) return;
    try {
      const limit = Number(url.searchParams.get("limit")) || 50;
      const out = await store.auditTrail(limit);
      sendJSON(res, 200, out);
    } catch (err) {
      console.error("[irx] audit read failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the audit trail could not be read" });
    }
    return;
  }

  /* ---- the outbox: what the server has said and what became of it. The read is
     the owner's; the relay tries only what is due, and writes down what each channel
     answered. Nothing that a channel never received is marked sent. ---- */
  if (pathname === "/api/outbox") {
    if (req.method === "GET") {
      if (!reads(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
        return;
      }
      if (refuses(req, res, "outbox:read")) return;
      sendJSON(res, 200, store.outboxState(Number(url.searchParams.get("limit")) || 50));
      return;
    }
    /* An owner-only test row. It is one message that stays inside IRX — the
       `internal` channel is never handed to anyone — so the queue can be proved to
       survive a restart without sending anything to a person. Nothing else may be
       queued here: the action is named, and the words say it is a test. */
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "outbox:relay")) return;
    if (needsCode(req, res)) return;
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    if (String((body && body.action) || "") !== "test") {
      sendJSON(res, 400, { ok: false, error: "action must be test" });
      return;
    }
    try {
      const made = await store.send({
        fa: "آزمون صف داخلی — هیچ‌کس این پیام را نمی‌گیرد",
        en: "internal queue test — never delivered",
        channel: "internal",
        to: "internal-test",
        requestId: "outbox-test-" + Date.now(),
        person: personOf(req)
      });
      sendJSON(res, made.ok ? 200 : 400, made);
    } catch (err) {
      console.error("[irx] the test row could not be queued:", err.message);
      sendJSON(res, 500, { ok: false, error: "the test row could not be queued" });
    }
    return;
  }

  if (pathname === "/api/outbox/relay") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "missing or wrong x-irx-key" });
      return;
    }
    if (refuses(req, res, "outbox:relay")) return;
    try {
      sendJSON(res, 200, await relayOutbox(Number(url.searchParams.get("limit")) || 20));
    } catch (err) {
      console.error("[irx] outbox relay failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the relay could not run" });
    }
    return;
  }

  /* ---- the public profile of the service providers: an allow-list read
     without a session — the name, the country, the categories, the licence
     validity, the rating and the category fields, and never a contact, an
     e-mail or a phone. ---- */
  if (pathname === "/api/public/provider") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    try {
      const found = await store.providerPublic({
        id: String(url.searchParams.get("id") || "").trim(),
        kind: String(url.searchParams.get("kind") || "").trim(),
        country: String(url.searchParams.get("country") || "").trim(),
        mode: String(url.searchParams.get("mode") || "").trim()
      });
      sendJSON(res, found.ok ? 200 : (found.status || 400), found);
    } catch (err) {
      console.error("[irx] the provider profile could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the provider profile could not be read" });
    }
    return;
  }

  /* ---- the public list of the representatives' local market invitations: an
     allow-list read without a session — the alias, the country, the region, the
     product, the status and the day of each, and never the company, its
     contact, an e-mail, a phone, the representative or the campaign title. ---- */
  if (pathname === "/api/public/rep-invites") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    try {
      const found = await store.repMarketingPublic({
        country: String(url.searchParams.get("country") || "").trim(),
        product: String(url.searchParams.get("product") || "").trim()
      });
      sendJSON(res, found.ok ? 200 : (found.status || 400), found);
    } catch (err) {
      console.error("[irx] the local market invitations could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the local market invitations could not be read" });
    }
    return;
  }

  /* ---- the public banners: a read without a session, by the placement the
     visitor stands on (the home page, the freight transport services or the
     air services), on the day asked (today, by default). Only the banners
     whose own days include that day are answered, and only their allow-list
     words — the id, the title, the placement, the start and the end day. ---- */
  if (pathname === "/api/public/banners") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    try {
      const shown = await store.bannerPublicRead({
        placement: String(url.searchParams.get("placement") || "").trim(),
        day: String(url.searchParams.get("day") || "").trim()
      });
      sendJSON(res, shown.ok ? 200 : (shown.status || 400), shown);
    } catch (err) {
      console.error("[irx] the public banners could not be read:", err.message);
      sendJSON(res, 500, { ok: false, error: "the public banners could not be read" });
    }
    return;
  }

  /* ---- the public showcase: only a product the owner approved, and only its
     public words. A supplier's own file - company, contact, email, phone - is
     never part of this answer, however the page is asked. ---- */
  if (pathname === "/api/public/showcase") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const snap = store.snapshot();
    const showcaseLib = require("./showcase.js");
    const cards = showcaseLib.project((snap.data && snap.data.intake) || []);
    /* The visitor's own filter: the same four keys of server/taxonomy.js the
       parties and the cases carry, over the public words only. */
    const showcaseFilters = {
      country: String(url.searchParams.get("country") || "").trim(),
      category: String(url.searchParams.get("category") || "").trim(),
      product: String(url.searchParams.get("product") || "").trim(),
      activity: String(url.searchParams.get("activity") || "").trim()
    };
    const shown = taxonomy.pick(cards, showcaseFilters);
    sendJSON(res, 200, {
      ok: true,
      count: shown.length,
      filters: taxonomy.filter(showcaseFilters),
      items: shown
    });
    return;
  }

  /* A supplier registers a product: two answers open a file, and nothing is
     public until the owner approves it in the queue. */
  if (pathname === "/api/public/supplier") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (limited(String(clientAddress(req)))) {
      sendJSON(res, 429, { ok: false, error: "too many requests, try again later" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      if (risk.isRisky([body && body.product, body && body.description,
        body && body.company, body && body.category])) {
        sendJSON(res, 422, {
          ok: false,
          error: "suspicious request: weapons or other dangerous goods are never accepted in wartime"
        });
        return;
      }
      const result = await store.registerSupplier(body);
      if (!result.ok) {
        sendJSON(res, result.duplicate ? 409 : 400, result);
        return;
      }
      sendJSON(res, 200, result);
    } catch (err) {
      console.error("[irx] supplier registration failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "the registration could not be saved" });
    }
    return;
  }

  /* The owner's queue of supplier files: the private fields are here, with the
     status of each, because this is the screen that decides what is published. */
  if (pathname === "/api/intake") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "intake:read")) return;
    const showcase = require("./showcase.js");
    const snap = store.snapshot();
    const items = ((snap.data && snap.data.intake) || []).map(function (item) {
      return {
        id: item.id,
        code: item.code,
        product: item.product,
        country: item.country,
        category: item.category || "",
        moq: item.moq || "",
        description: item.description || "",
        status: item.status,
        statusFa: showcase.label(item.status, true),
        statusEn: showcase.label(item.status, false),
        at: item.at || 0,
        /* What the supplier tried to put in the public text, so the owner sees
           a file that goes round IRX before approving it. */
        flags: item.flags || showcase.signs([item.description, item.category, item.product].join(" ")),
        history: item.history || [],
        private: item.private || {},
        answers: item.answers || []
      };
    });
    sendJSON(res, 200, { ok: true, statuses: showcase.STATUSES, items: items });
    return;
  }

  /* ---- a supplier's own file: the account an invitation linked to one intake
     id reads that file and its status, and answers the owner's request for
     information while the file is `needs_info`. The link is the session record's
     own `intakeId`, never the body's, and another file's id is refused. ---- */
  if (pathname === "/api/supplier-file") {
    if (req.method !== "GET" && req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    if (refuses(req, res, "records:own")) return;
    const who = personOf(req);
    if (req.method === "GET") {
      try {
        const got = await store.supplierFile({
          id: String(url.searchParams.get("id") || "").trim(), who: who });
        sendJSON(res, got.ok ? 200 : (got.status || 403), got);
      } catch (err) {
        console.error("[irx] the supplier file could not be read:", err.message);
        sendJSON(res, 500, { ok: false, error: "the supplier file could not be read" });
      }
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the account first" });
      return;
    }
    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }
    try {
      const made = await store.supplierFileAnswer(Object.assign({}, body || {},
        { who: who, by: actorName(req) }));
      sendJSON(res, made.ok ? 200 : (made.status || 400), made);
    } catch (err) {
      console.error("[irx] the supplier file could not be answered:", err.message);
      sendJSON(res, 500, { ok: false, error: "the supplier file could not be answered" });
    }
    return;
  }

  if (pathname === "/api/action") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "missing or wrong x-irx-key" });
      return;
    }
    if (refuses(req, res, "action:write")) return;
    /* Counted after the session is proven, so an anonymous caller still gets
       the plain refusal and cannot use up the owner's allowance. */
    if (tooManyWrites(clientAddress(req))) {
      sendJSON(res, 429, { ok: false, error: "too many changes; wait a minute" });
      return;
    }

    let body = null;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : null;
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "invalid JSON body" });
      return;
    }

    if (!body || typeof body.type !== "string") {
      sendJSON(res, 400, { ok: false, error: "missing action type" });
      return;
    }

    /* The brokerage boundary, before anything is written: a record may not make
       IRX the owner of the goods, give it an inventory or a warehouse, or ask for
       a resale. The refusal names the rule and the field. */
    const actBoundary = broker.refuse(body);
    if (actBoundary) {
      sendJSON(res, actBoundary.status, actBoundary);
      return;
    }

    /* A restricted country: a case whose destination or origin names it, and an
       offer on a case of that country, are refused with 403 and the rule before
       anything is written; the refusal is written in the Audit trail. */
    const rstActor = personOf(req);
    const rstSnap = store.snapshot();
    const rstData = (rstSnap && rstSnap.data) || {};
    let rstCountry = "";
    let rstPath = "";
    if (body.type === "request-create") {
      rstCountry = String(body.destCountry || body.country || "").trim().toUpperCase();
      rstPath = String(body.path || "").trim().toLowerCase();
    } else if (body.type === "offer-create") {
      const caseKey = String(body.caseId || body.requestId || "").trim();
      const rfqKey = String(body.rfqId || caseKey.replace(/^REQ-/, "")).trim();
      const foundCase = (rstData.requests || []).filter(function (one) {
        return one && one.id === caseKey;
      })[0] || null;
      const foundRfq = (rstData.rfqs || []).filter(function (one) {
        return one && one.id === rfqKey;
      })[0] || null;
      rstCountry = String((foundCase && (foundCase.destCountry || foundCase.country)) ||
        (foundRfq && ((foundRfq.dest && (foundRfq.dest.en || foundRfq.dest.fa)) ||
          foundRfq.destCountry || foundRfq.country)) || "").trim().toUpperCase();
      rstPath = String((foundCase && foundCase.path) || (foundRfq && foundRfq.path) ||
        body.path || "").trim().toLowerCase();
    }
    if (rstCountry) {
      const rstHit = await store.restrictionScreen({ country: rstCountry, path: rstPath,
        actor: rstActor.id, role: rstActor.role, table: "requests" });
      if (rstHit.blocked) {
        sendJSON(res, rstHit.status, rstHit);
        return;
      }
    }

    /* A role without `records:all` may change only a record it owns, and only an
       action the scope table knows: a change to a list whose rows carry no owner is
       refused, not applied to somebody else's record. The person is passed with the
       change, so the row it makes is stamped with them in one place; the
       representative registry says whether this account is a representative. */
    const actor = await store.repAware(personOf(req));
    const snap = store.snapshot();
    const allowed = scope.checkChange(actor, body, (snap && snap.data) || {});
    if (!allowed.ok) {
      sendJSON(res, 403, { ok: false, permission: allowed.permission,
        error: allowed.error });
      return;
    }
    try {
      const result = await store.act(Object.assign({}, body, { person: actor }));
      if (!result.ok) {
        /* A conflict is a retry on fresh data (409); a rule that names the
           record it could not find is 404 and one that names a permission is
           403; a storage failure is the server's (503); anything else is the
           client's own mistake (400). */
        const status = result.permission ? 403 :
          (result.conflict ? 409 : (result.status || (result.storage ? 503 : 400)));
        sendJSON(res, status, result);
        return;
      }
      /* The answer says where the change really went, so the page can tell a
         database write from a copy kept in this process. `answer` is what the
         rule itself said, kept whole. */
      const visible = scope.document(actor, result.data || {});
      sendJSON(res, 200, { ok: true, id: result.id || null, version: result.version,
        answer: result.answer || null,
        data: visible.ok ? visible.data : undefined,
        withheld: visible.ok ? visible.withheld : [], repeated: Boolean(result.repeated),
        productRegistry: result.productRegistry || null,
        storage: (store.snapshot() || {}).storage || "memory" });
    } catch (err) {
      console.error("[irx] action failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "action failed" });
    }
    return;
  }

  if (pathname === "/api/reset") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "missing or wrong x-irx-key" });
      return;
    }
    if (!primaryOwner(req)) {
      sendJSON(res, 403, { ok: false, permission: "reset:write",
        error: "only the primary owner resets the records" });
      return;
    }
    if (refuses(req, res, "reset:write")) return;
    if (needsCode(req, res)) return;
    try {
      const snap = await store.reset();
      if (!snap.ok) {
        /* A reset closed on the live process is a refusal (403), a version
           conflict is a retry (409), and a storage failure is the server's
           (503); nothing else is a 500. */
        sendJSON(res, snap.closed ? 403 : (snap.conflict ? 409 : (snap.storage ? 503 : 500)), snap);
        return;
      }
      sendJSON(res, 200, { ok: true, version: snap.version, data: snap.data, storage: snap.storage });
    } catch (err) {
      console.error("[irx] reset failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "reset failed" });
    }
    return;
  }

  /* ---- the real backup: the live database is only read here; a restore runs
     only on the separate development connection, and never when the two point at
     the same host. Both routes need the owner's session; the file is sent with
     no caching and never written into the project's own pages. ---- */
  /* The record of the last migration run, for the owner: the status of each of
     the three files, the fingerprint of the database and the time, and no host, no
     user, no string and no record. It reads only. */
  if (pathname === "/api/migration-status") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* A read, and only a read: the owner's session is enough, the way
       `/api/state` is read, because the answer carries no host, no user, no
       string and no record. */
    if (!reads(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "migration:read")) return;
    try {
      sendJSON(res, 200, Object.assign({ ok: true },
        await require("../tools/migrate.js").status()));
    } catch (err) {
      sendJSON(res, 503, { ok: false,
        error: String((err && err.message) || "the status could not be read").slice(0, 200) });
    }
    return;
  }

  if (pathname === "/api/backup" || pathname === "/api/backup/status") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const owner = reads(req);
    const backup = require("./backup.js");
    /* The status carries no record and no connection string: without the owner
       it says only whether the two connections are separate, never a host. */
    if (pathname === "/api/backup/status") {
      try {
        /* A visitor's answer is built from configuration alone: which strings are
           set, whether they are apart, and whether a backup can be signed. It opens
           no connection, looks up no host and pings nothing, so an anonymous
           request cannot make the server reach the database. */
        if (!owner) {
          const quick = require("./backup.js").quick();
          sendJSON(res, 200, Object.assign({ ok: true, limited: true }, quick));
          return;
        }
        /* The full status names the masked hosts, the database shape and counts,
           and it looks a host up and pings a database. The right is asked first, so
           a role without `backup:read` is refused before any lookup runs. */
        if (refuses(req, res, "backup:read")) return;
        const out = await backup.status();
        sendJSON(res, 200, Object.assign({ ok: true }, out));
      } catch (err) {
        sendJSON(res, 500, { ok: false, error: "status failed" });
      }
      return;
    }
    if (!auth.enabled()) {
      sendJSON(res, 403, { ok: false, code: "backup_owner_only",
        error: "the backup is downloaded only by a signed-in owner account; owner sign-in is not configured" });
      return;
    }
    /* The full backup is the primary owner's alone. A read key, a write key, an
       open server, a secondary owner and every other role are refused; the session
       must point at the active USR-OWNER account. */
    const who = auth.session(req);
    if (!who) {
      sendJSON(res, 401, { ok: false, code: "backup_login_required",
        error: "sign in as the owner first" });
      return;
    }
    if (who.role !== "owner" || who.accountId !== "USR-OWNER") {
      sendJSON(res, 403, { ok: false, code: "backup_owner_only",
        error: "the backup is downloaded only by the primary owner account" });
      return;
    }
    const actor = await accounts.backupOwner(who.accountId);
    if (!actor.ok) {
      sendJSON(res, actor.status || 403, { ok: false, code: actor.code, error: actor.error });
      return;
    }
    if (!accounts.backupMfaConfigured(actor.record)) {
      sendJSON(res, 403, { ok: false, code: "backup_mfa_setup",
        error: "owner two-step sign-in must be set up before a backup can be downloaded" });
      return;
    }
    /* Fresh re-entry for every download: a 30-day session alone is not enough.
       The password and the 6-digit code travel in headers, never in the URL. */
    const reauthPass = String(req.headers["x-irx-reauth-password"] || "");
    const reauthCode = String(req.headers["x-irx-reauth-code"] || "").trim();
    if (!reauthPass || !reauthCode) {
      sendJSON(res, 401, { ok: false, code: "backup_reauth_required",
        error: "enter the owner password and a fresh 6-digit code to download the backup" });
      return;
    }
    let verified = { ok: false };
    try {
      verified = await accounts.backupReauthAccount(actor.record, reauthPass, reauthCode);
    } catch (err) {
      console.error("[irx] backup re-verification failed:", (err && err.message) || err);
      sendJSON(res, 503, { ok: false, code: "mfa_key_unavailable",
        error: "the MFA vault key is missing or invalid" });
      return;
    }
    if (!verified.ok && verified.status === 503) {
      sendJSON(res, 503, { ok: false, code: verified.code || "mfa_key_unavailable",
        error: verified.error });
      return;
    }
    if (!verified.ok) {
      auth.note("backup re-verification refused", clientAddress(req));
      sendJSON(res, 401, { ok: false, code: "backup_reauth_failed",
        error: "the owner password or the 6-digit code was wrong" });
      return;
    }
    /* Closed by default: a backup is signed with a key that lives in the key
       cards and not in the file, and without that key no file is handed out,
       because a file nobody can prove is a file nobody should restore. */
    if (!backup.signing()) {
      sendJSON(res, 409, {
        ok: false,
        code: "backup_signing_key",
        error: "BACKUP_SIGNING_KEY is not set (or is shorter than " + backup.MIN_KEY +
          " characters): a backup without a signature cannot be proven, so none is made"
      });
      return;
    }
    try {
      const doc = await backup.dump(backup.live());
      const text = JSON.stringify(doc);
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "content-disposition": "attachment; filename=irx-backup-" + doc.at.slice(0, 10) + ".json",
        "x-irx-checksum": doc.checksum,
        "x-irx-signed": "hmac-sha256",
        "content-length": Buffer.byteLength(text)
      });
      res.end(text);
    } catch (err) {
      if (err && err.code === "backup_plaintext") {
        sendJSON(res, 409, { ok: false, code: "backup_plaintext", error: err.message });
        return;
      }
      if (err && (err.vault || err.code === "mfa_key_unavailable")) {
        sendJSON(res, 503, { ok: false, code: "mfa_key_unavailable",
          error: String((err && err.message) || "the MFA vault key is missing or invalid") });
        return;
      }
      console.error("[irx] backup failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "backup failed" });
    }
    return;
  }

  /* Stage one's own test, run on the development connection only, and only by
     the owner: it proves the two environments differ, backs the development one
     up, writes a test row into it, puts the backup back, refuses a damaged file,
     and counts the live database before and after. */
  /* The result of the last stage-one test, readable without a session: it holds
     no key, no connection string and no record — only counters, two short
     fingerprints and the reason a test refused. */
  if (pathname === "/api/backup/selftest/last") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    sendJSON(res, 200, require("./backup.js").last());
    return;
  }

  if (pathname === "/api/backup/selftest") {
    if (req.method !== "POST" && req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    const who = auth.session(req);
    if (!who) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (refuses(req, res, "backup:write")) return;
    if (needsCode(req, res)) return;
    const backup = require("./backup.js");
    try {
      sendJSON(res, 200, await backup.selftest(who.accountId || who.role));
    } catch (err) {
      console.error("[irx] backup selftest failed:", err.message);
      sendJSON(res, 500, { ok: false, error: String((err && err.message) || "selftest failed").slice(0, 200) });
    }
    return;
  }

  if (pathname === "/api/restore") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* Who may restore is decided before any connection is made: a caller
       without the owner's right must not make the server open a database. The
       configuration check comes first, since it opens nothing and says which
       setting is missing. */
    const configured = require("./backup.js").separate();
    if (!configured.ok) {
      sendJSON(res, 501, { ok: false, error: configured.why });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    if (!primaryOwner(req)) {
      sendJSON(res, 403, { ok: false, permission: "restore:write",
        error: "only the primary owner restores the database" });
      return;
    }
    if (refuses(req, res, "restore:write")) return;
    if (needsCode(req, res)) return;
    const backup = require("./backup.js");
    /* Apart is proven by asking each connection which database it is, not by
       comparing the two strings; a restore that reached the live database
       would replace its records, so this is refused before anything is read. */
    const pair = await backup.apart();
    if (!pair.ok) {
      sendJSON(res, 501, { ok: false, error: pair.why });
      return;
    }
    let body = null;
    try {
      body = JSON.parse(await readBody(req, 40 * 1024 * 1024));
    } catch (err) {
      sendJSON(res, 400, { ok: false, error: "the file could not be read (or it is over 40 MB)" });
      return;
    }
    try {
      const restoreWho = auth.session(req);
      const result = await backup.restore(backup.dev(), body && body.backup,
        (restoreWho && restoreWho.accountId) || "USR-OWNER");
      if (!result.ok) {
        sendJSON(res, 400, result);
        return;
      }
      sendJSON(res, 200, result);
    } catch (err) {
      console.error("[irx] restore failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "restore failed and was rolled back" });
    }
    return;
  }

  /* The project's own documents, as the files they are: docs/ is kept off the
     public site, so the owner reads them here, with a session, instead of a
     second copy of the text living inside the page. */
  const DOCS = {
    "/api/plan": "PLAN-V2.md",
    "/api/audit": "AUDIT-V3.md",
    "/api/security": "AUDIT-SECURITY.md",
    "/api/cyber": "AUDIT-CYBER.md",
    "/api/gap": "MASTER-GAP.md",
    "/api/migration": "MIGRATION-REVIEW.md",
    "/api/readiness": "READINESS-REPORT.md",
    /* The guard of `/api/auth/me`, the sample label and the image attribute:
       each one with the test that would prove it, and whether that test has
       run. A report that says NOT VERIFIED is worth more than a claim. */
    "/api/p1c": "P1C-REPORT.md",
    /* The preview's own incident and the five access checks on the reports: the
       owner reads what failed and what was proven, without a second copy of the
       text living inside the page. */
    "/api/incident": "PREVIEW-INCIDENT-REPORT.md",
    /* Which surface serves what: the site, the static host, the repository, the
       proxies, the server and the owner's own routes, in one table. */
    "/api/surfaces": "PUBLISH-SURFACES-AND-REPO-PRIVACY.md",
    /* The final report of the allowlist stage: what was built, what was proved
       and what is still blocked, in one place. */
    "/api/allowlist": "FINAL-ALLOWLIST-AUDIT.md",
    /* The design of the two repositories: the boundary, the build, the secrets
       and the move, with the way back for each step. */
    "/api/two-repo": "TWO-REPO-ARCHITECTURE.md",
    /* The one controlled run: what was built, what was observed on the preview
       and what is still unverified. */
    "/api/validation": "VALIDATION-RUN-REPORT.md",
    /* Which environment is which, and the report of the run after it. */
    "/api/environment": "ENVIRONMENT-SEPARATION.md",
    "/api/audit-run": "POST-VALIDATION-AUDIT.md",
    /* The isolation review before the release gate: the diff, the connection
       and write paths, and the scenarios that will be run. */
    "/api/env-review": "ENV-ISOLATION-REVIEW.md",
    /* The representative network: the audit, the data model and the phases,
       before any table or route for it is made. */
    "/api/network": "REPRESENTATIVE-NETWORK-ARCHITECTURE.md",
    /* The service catalog, the recommendation engine and the pricing workflow:
       the unified architecture and the gaps, before any table or route is made. */
    "/api/service-intel": "SERVICE-INTELLIGENCE-UNIFIED-ARCHITECTURE.md",
    /* Traffic, capacity and the self-protecting platform: what exists, what is
       missing, and what must stay closed until capacity is proven. */
    "/api/traffic": "TRAFFIC-INTELLIGENCE-ARCHITECTURE.md",
    /* The whole project in one report: what is ready, what is only code, what is
       missing, and the five blockers. */
    "/api/status-audit": "PROJECT-STATUS-AUDIT.md",
    /* The operational round: what the database proved, the document write that is
       refused, the mobile measurement and what waits for the owner. */
    "/api/operational-round": "OPERATIONAL-VERIFICATION-ROUND.md",
    /* The one register of every development that was mandated: one status and one
       piece of evidence per row, and what each one still needs. */
    "/api/master-register": "IRX-MASTER-DEVELOPMENT-REGISTER.md",
    /* The round after the fixes: the write that was proved with its record ids, the
       defect that blocked it, and what still waits for the owner. */
    "/api/post-fix": "POST-FIX-OPERATIONAL-VERIFICATION.md",
    /* The three launch deliverables: one id per capability, the evidence beside it,
       and the order the remaining work is done in. */
    "/api/features": "IRX-MASTER-FEATURE-REGISTRY.md",
    "/api/evidence": "IRX-EVIDENCE-MATRIX.md",
    "/api/launch-roadmap": "IRX-PUBLIC-LAUNCH-ROADMAP.md",
    /* The recovery stage: Git and the 47 files, the environment and write
       paths, and what stays blocked until a controlled build. */
    "/api/recovery": "CONTROLLED-RECOVERY-AUDIT.md",
    /* The engineering ownership report: what was found, what was fixed, and what
       still waits for an approval. */
    "/api/ownership": "ENGINEERING-OWNERSHIP-REPORT.md",
    /* The validation that really ran: the three tests, the build's exit code,
       and what was verified apart from what is still blocked. */
    "/api/run-result": "VALIDATION-EXECUTION-REPORT.md",
    /* The current revision in one report: what is code-verified, what is
       implemented but unreachable, what is blocked, and why no test of this
       tree has been run, so the owner reads the gap instead of a claim. */
    "/api/tech-status": "IRX-FINAL-TECHNICAL-STATUS-REPORT.md",
    /* The representatives' network and the service requests: what is built, what is
       proved in the build, what waits for a database and a channel, and what the
       owner must approve. */
    "/api/reps-report": "REPS-AND-SERVICES-OPERATIONS-REPORT.md",
    /* The round just finished: the second factor, the permission table and the
       delivery queue, each with the test that ran and the gap that remains. */
    "/api/security-delivery": "SECURITY-AND-DELIVERY-REPORT.md",
    /* P1 closed: durable ownership and the second account's isolation on the real
       preview database — what was proven, the three defects found and fixed, and
       what P2 started. The owner reads the report itself, not a copy in a page. */
    "/api/p1-final": "P1-FINAL-REPORT.md"
  };
  if (Object.prototype.hasOwnProperty.call(DOCS, pathname)) {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    /* Closed, and the reason is named. A request without a session is refused
       as a stranger; a signed-in one without this page's own header is refused
       as a request that did not come from the dashboard. They are two different
       problems, so they are two different answers: the owner who opened the
       address by hand is told what is missing, instead of being told to sign in
       again when he is already signed in. */
    if (!authorized(req) && !auth.readKey(req, READ_KEY)) {
      if (!auth.session(req)) {
        sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
        return;
      }
      sendJSON(res, 403, {
        ok: false,
        error: "x-irx-csrf is missing: read this report from the dashboard, not from the address bar"
      });
      return;
    }
    if (refuses(req, res, "docs:read")) return;
    fs.readFile(path.join(ROOT, "docs", DOCS[pathname]), "utf8", function (err, text) {
      if (err) {
        sendJSON(res, 404, { ok: false, error: "the file is not here" });
        return;
      }
      sendJSON(res, 200, { ok: true, text: text });
    });
    return;
  }

  if (pathname.indexOf("/api/") === 0) {
    sendJSON(res, 404, { ok: false, error: "unknown endpoint" });
    return;
  }

  await serveStatic(req, res, pathname);
}

async function main() {
  const info = await store.init();
  console.log("[irx] store ready: " + info.mode + " version " + info.version);

  /* The owner's own account record is seeded once, from the key cards and never from
     a file: USR-OWNER is the one identity authority for the owner, with a role, a
     session and an audit line. The env owner credentials are Bootstrap/recovery
     only; daily sign-in uses the account's own password and MFA. */
  try {
    const seeded = await store.seedOwner();
    if (seeded.created) {
      console.log("[irx] the owner's account record was made (role owner)");
    } else if (!seeded.ok) {
      console.log("[irx] the owner's account was not seeded: " + seeded.error);
    }
  } catch (err) {
    console.error("[irx] owner account seed failed:", err.message);
  }

  /* Versioned migrations are an explicit maintenance command, not startup or
     restart work. Existing approval flags do not authorize an automatic run. */

  /* A request that never finishes must not hold a connection open for ever, and a
     burst of slow requests must not take the memory the whole site needs. The
     limits are per request and per process, and nothing is written by them. */
  let inFlight = 0;
  const MAX_IN_FLIGHT = 64;

  const server = http
    .createServer(function (req, res) {
      /* Every answer carries the id of this request, and every failed API answer
         writes one structured line with that same id: the owner can quote the id,
         the line names the method, the path without its query, the status and
         the time, and never a record, a header, a body or a stack. Nothing the
         caller sent is written into the line, so no search and no address in a
         query reaches the log. */
      const rid = nextRequestId();
      const began = Date.now();
      try {
        req.irxId = rid;
        res.setHeader("x-irx-request-id", rid);
      } catch (err) {}
      res.on("finish", function () {
        const cut = logPath(req.url);
        const status = Number(res.statusCode) || 0;
        if (cut.indexOf("/api/") !== 0 || status < 400) return;
        console.error("[irx] request id=" + rid + " method=" + String(req.method || "GET") +
          " path=" + cut + " status=" + status + " ms=" + (Date.now() - began));
      });
      /* Past the ceiling an API request is told to try again, while a page is
         still served: a slow model or a slow upload does not make the public
         site go dark. */
      if (inFlight >= MAX_IN_FLIGHT && String(req.url || "").indexOf("/api/") === 0) {
        sendJSON(res, 503, { ok: false,
          error: "busy: too many requests at once, try again shortly" });
        return;
      }
      inFlight += 1;
      res.on("close", function () { inFlight -= 1; });
      handler(req, res).catch(function (err) {
        console.error("[irx] request id=" + rid + " failed: " +
          String((err && err.message) || err).slice(0, 200));
        if (!res.headersSent) {
          sendJSON(res, 500, { ok: false, error: "server error" });
        }
      });
    });
  server.requestTimeout = 30000;
  server.headersTimeout = 20000;
  server.keepAliveTimeout = 5000;
  server.listen(PORT, "0.0.0.0", function () {
    console.log("[irx] listening on 0.0.0.0:" + PORT);
  });

  /* The outbox works by itself, so a message queued while a channel was down is
     delivered when it comes back without the owner tapping anything. A channel that
     is not configured is left alone: an attempt that cannot succeed is not made, and
     the row keeps its place and its count until a channel exists. */
  let relaying = false;
  setInterval(function () {
    if (relaying) return;
    relaying = true;
    relayOutbox(20).then(function (out) {
      if (out.sent || out.failed) {
        console.log("[irx] outbox: " + out.sent + " sent, " + out.failed + " failed, " +
          out.waiting + " waiting");
      }
    }).catch(function (err) {
      console.error("[irx] outbox relay failed:", err.message);
    }).then(function () {
      relaying = false;
    });
  }, 60 * 1000);

  if (telegram.configured()) {
    console.log("[irx] telegram bot connected: reading messages every 20 s");
    setInterval(function () {
      telegram.poll(function (message) {
        store.incoming(message).then(function (result) {
          console.log("[irx] message in from " + message.name + ": " + result.id);
        }).catch(function (err) {
          console.error("[irx] incoming failed:", err.message);
        });
      }).catch(function (err) {
        console.error("[irx] telegram poll failed:", err.message);
      });
    }, 20000);
  } else {
    console.log("[irx] telegram is not configured: the inbox keeps prepared messages only");
  }
}

main().catch(function (err) {
  console.error("[irx] startup failed:", err.message);
  process.exit(1);
});

/* One failed promise or one thrown error outside a request must not take the
   whole server down: it is logged, and the next request is answered as before —
   otherwise a slow model or a missed call shows the owner a 502 page. */
process.on("unhandledRejection", function (err) {
  console.error("[irx] unhandled rejection:", (err && err.message) || err);
});
process.on("uncaughtException", function (err) {
  console.error("[irx] uncaught error:", (err && err.message) || err);
});
