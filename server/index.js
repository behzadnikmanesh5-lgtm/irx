/* IRX — HTTP server: the JSON API for the command center, the public RFQ
   intake for the website, and the static site itself. */

const http = require("http");
const fs = require("fs");
const path = require("path");
const store = require("./store.js");
const telegram = require("./telegram.js");
const translate = require("./translate.js");
const assistant = require("./assistant.js");
const risk = require("./risk.js");
const auth = require("./auth.js");

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.resolve(__dirname, "..");
const WRITE_KEY = process.env.IRX_API_KEY || "";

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
  "/docs/", "/tools/", "/REPORT.md", "/README.md", "/CREDITS.md", "/netlify.toml"];

/* The owner's own screens. They are refused to a visitor without the session,
   served by the server and not only by the page's own script: hiding a link is
   not access control. The sign-in page below stays open, or nobody could sign in. */
const OWNER_PAGES = ["/irx.html", "/irx-board.html", "/irx-command.html", "/irx-db.html"];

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
  "frame-ancestors 'self'"
].join("; ");

/* The headers that are safe to enforce today. Content-Security-Policy is sent
   report-only beside them; X-Frame-Options is deliberately not sent yet, because
   the preview may show the app inside another page and a refused frame is a
   blank screen. */
function securityHeaders(res) {
  if (res.headersSent) return;
  try {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "strict-origin-when-cross-origin");
    res.setHeader("permissions-policy", "geolocation=(), microphone=(), camera=()");
    res.setHeader("content-security-policy-report-only", CSP);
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
    "placeholder=\"رمز مدیر / password\" /><button type=\"submit\">ورود / Sign in</button></form>" +
    "<div id=\"note\"></div></main><script>" +
    "document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();" +
    "var n=document.getElementById('note');n.textContent='…';" +
    "fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({password:document.getElementById('p').value})})" +
    ".then(function(r){return r.json().then(function(d){return{ok:r.ok,d:d};});})" +
    ".then(function(x){if(x.ok){location.reload();}else{n.textContent=(x.d&&x.d.error)||'sign-in failed';}})" +
    ".catch(function(){n.textContent='not reachable';});});" +
    "</script></body></html>";
}

/* Open mode (no password set) stays as it is, so nothing that works today stops
   working; with a password, a record and a message need the session. */
function signedIn(req) {
  return !auth.enabled() || Boolean(auth.session(req));
}

/* One small limiter for the public form: 10 requests per address per hour. */
const hits = new Map();
const HOUR = 60 * 60 * 1000;

function limited(address) {
  const now = Date.now();
  const list = (hits.get(address) || []).filter(function (at) {
    return now - at < HOUR;
  });
  list.push(now);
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

function sendJSON(res, status, body) {
  const text = JSON.stringify(body);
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
  return auth.sameOrigin(req);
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
      needsFa: "رمز مدیر را در OWNER_PASSWORD بگذار، یا هش آن را در OWNER_PASSWORD_HASH، تا ورود و نشست امن فعال شود.",
      needsEn: "Put the owner password in OWNER_PASSWORD, or its hash in OWNER_PASSWORD_HASH, to switch on the sign-in and the secure session.",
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

async function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const pathname = url.pathname;
  securityHeaders(res);

  /* ---- a read-only diagnosis of the network: does this container resolve
     names at all, and does the database's host resolve? No secret is shown:
     the host is shortened, and only an error code comes back. It is the owner's
     own diagnostic, because the masked host is still a map of the install. ---- */
  if (pathname === "/api/net") {
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    const dns = require("dns").promises;
    const raw = String(process.env.DATABASE_URL || "").trim();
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

  if (pathname === "/api/health") {
    const snap = store.snapshot();
    sendJSON(res, 200, {
      ok: true,
      storage: snap.storage,
      version: snap.version,
      auth: auth.enabled()
    });
    return;
  }

  /* Which services the server can see is the owner's own picture of the install:
     a visitor does not need it, and an anonymous caller reading it is a map of
     the stack. The dashboard asks for it with the owner's session. */
  if (pathname === "/api/system") {
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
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

  /* ---- the owner's sign-in: the password is checked here, the cookie is
     signed, and every attempt is written down. ---- */
  if (pathname === "/api/auth/me") {
    const who = auth.session(req);
    sendJSON(res, 200, {
      ok: true,
      configured: auth.enabled(),
      signedIn: Boolean(who),
      open: !auth.enabled() && !WRITE_KEY,
      user: who ? who.user : "",
      mfa: false,
      recent: auth.audit()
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
    const result = auth.login(body && body.password, address);
    if (!result.ok) {
      sendJSON(res, result.status || 401, { ok: false, error: result.error });
      return;
    }
    res.setHeader("set-cookie", auth.cookieHeader(req));
    sendJSON(res, 200, { ok: true, user: result.user, mfa: false });
    return;
  }

  if (pathname === "/api/auth/logout") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    auth.note("signed out", clientAddress(req));
    res.setHeader("set-cookie", auth.clearHeader(req));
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

  if (pathname === "/api/state") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (auth.enabled() && !auth.session(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    sendJSON(res, 200, store.snapshot());
    return;
  }

  if (pathname === "/api/public/rfq") {
    if (req.method !== "POST") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }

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
        sendJSON(res, 400, result);
        return;
      }
      sendJSON(res, 200, { ok: true, id: result.id });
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
    try {
      const answer = await assistant.chat(body && body.text, body && body.history);
      sendJSON(res, 200, { ok: true, en: answer.en, fa: answer.fa });
    } catch (err) {
      console.error("[irx] assistant failed:", err.message);
      sendJSON(res, 502, { ok: false, error: String((err && err.message) || "the assistant could not answer").slice(0, 200) });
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
    if (!signedIn(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in first" });
      return;
    }
    const snap = store.snapshot();
    sendJSON(res, 200, {
      ok: true,
      storage: snap.storage,
      telegram: telegram.configured(),
      messages: (snap.data && snap.data.messages) || []
    });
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
      const result = await store.send(body);
      if (!result.ok) {
        sendJSON(res, 400, result);
        return;
      }
      sendJSON(res, 200, result);
    } catch (err) {
      console.error("[irx] message failed:", err.message);
      sendJSON(res, 500, { ok: false, error: "message failed" });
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
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    /* One switch only: anything else is refused rather than silently ignored,
       so a typo never returns a file that is not what was asked for. */
    const format = url.searchParams.get("format") || "json";
    if (format !== "json" && format !== "csv") {
      sendJSON(res, 400, { ok: false, error: "format must be json or csv" });
      return;
    }
    const report = require("./report.js");
    const snap = store.snapshot();
    const out = report.summary((snap && snap.data) || {}, snap);
    if (format === "json") {
      sendJSON(res, 200, Object.assign({ ok: true }, out));
      return;
    }
    const text = report.csv(out);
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

  /* ---- the public showcase: only a product the owner approved, and only its
     public words. A supplier's own file - company, contact, email, phone - is
     never part of this answer, however the page is asked. ---- */
  if (pathname === "/api/public/showcase") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const snap = store.snapshot();
    sendJSON(res, 200, {
      ok: true,
      items: require("./showcase.js").project((snap.data && snap.data.intake) || [])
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
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    const showcase = require("./showcase.js");
    const snap = store.snapshot();
    const items = ((snap.data && snap.data.intake) || []).map(function (item) {
      return {
        id: item.id,
        code: item.code,
        product: item.product,
        country: item.country,
        category: item.category || "",
        description: item.description || "",
        status: item.status,
        statusFa: showcase.label(item.status, true),
        statusEn: showcase.label(item.status, false),
        at: item.at || 0,
        /* What the supplier tried to put in the public text, so the owner sees
           a file that goes round IRX before approving it. */
        flags: item.flags || showcase.signs([item.description, item.category, item.product].join(" ")),
        history: item.history || [],
        private: item.private || {}
      };
    });
    sendJSON(res, 200, { ok: true, statuses: showcase.STATUSES, items: items });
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

    try {
      const result = await store.act(body);
      if (!result.ok) {
        sendJSON(res, 400, result);
        return;
      }
      /* The answer says where the change really went, so the page can tell a
         database write from a copy kept in this process. */
      sendJSON(res, 200, { ok: true, id: result.id || null, version: result.version,
        data: result.data, repeated: Boolean(result.repeated),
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
    try {
      const snap = await store.reset();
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
  if (pathname === "/api/backup" || pathname === "/api/backup/status") {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    const owner = authorized(req);
    const backup = require("./backup.js");
    /* The status carries no record and no connection string: without the owner
       it says only whether the two connections are separate, never a host. */
    if (pathname === "/api/backup/status") {
      try {
        const out = await backup.status();
        if (!owner) {
          /* A visitor learns only whether a restore could run, and never which
             host or database is behind it: the names are the owner's map. */
          sendJSON(res, 200, { ok: true, limited: true, separate: out.separate,
            why: out.why, schemaVersion: out.schemaVersion,
            liveConfigured: out.live.configured, devConfigured: out.dev.configured,
            signing: { ok: Boolean(out.signing && out.signing.ok) } });
          return;
        }
        sendJSON(res, 200, Object.assign({ ok: true }, out));
      } catch (err) {
        sendJSON(res, 500, { ok: false, error: "status failed" });
      }
      return;
    }
    if (!owner) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
    /* Closed by default: a backup is signed with a key that lives in the key
       cards and not in the file, and without that key no file is handed out,
       because a file nobody can prove is a file nobody should restore. */
    if (!backup.signing()) {
      sendJSON(res, 409, {
        ok: false,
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
    const backup = require("./backup.js");
    try {
      sendJSON(res, 200, await backup.selftest(auth.session(req) ? "owner" : "key"));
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
    const backup = require("./backup.js");
    /* Apart is proven by asking each connection which database it is, not by
       comparing the two strings; a restore that reached the live database
       would replace its records, so this is refused before anything is read. */
    const pair = await backup.apart();
    if (!pair.ok) {
      sendJSON(res, 501, { ok: false, error: pair.why });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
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
      const result = await backup.restore(backup.dev(), body && body.backup, (body && body.by) || "");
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
    "/api/readiness": "READINESS-REPORT.md"
  };
  if (Object.prototype.hasOwnProperty.call(DOCS, pathname)) {
    if (req.method !== "GET") {
      sendJSON(res, 405, { ok: false, error: "method not allowed" });
      return;
    }
    if (!authorized(req)) {
      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
      return;
    }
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

  http
    .createServer(function (req, res) {
      handler(req, res).catch(function (err) {
        console.error("[irx] request failed:", err.message);
        if (!res.headersSent) {
          res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
          res.end('{"ok":false,"error":"server error"}');
        }
      });
    })
    .listen(PORT, "0.0.0.0", function () {
      console.log("[irx] listening on 0.0.0.0:" + PORT);
    });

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
