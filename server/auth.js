/* IRX — the owner's sign-in: one password, kept as a scrypt hash; a signed
   session in an HttpOnly cookie; an attempt limit per address; and a short
   record of every attempt. No dependency, no paid service.

   Set it in the app's keys, never here:
   - OWNER_PASSWORD       the password itself (hashed once at start-up), or
   - OWNER_PASSWORD_HASH  "salt:hash" from `node server/auth.js hash <password>`
   - OWNER_NAME           the name the session carries (default Behzad Nikmanesh)
   - SESSION_SECRET       optional extra secret for the cookie's signature

   Without either password variable the server runs open, as it did before, so
   nothing that works today stops working. */

const crypto = require("crypto");

const PASSWORD = process.env.OWNER_PASSWORD || "";
const HASH = process.env.OWNER_PASSWORD_HASH || "";
const USER = process.env.OWNER_NAME || "Behzad Nikmanesh";
const EXTRA = process.env.SESSION_SECRET || "";
const COOKIE = "irx_session";
const DAYS = 30;
const WINDOW = 10 * 60 * 1000;
const MAX_TRIES = 5;

let salt = "";
let digest = "";

function prepare() {
  if (HASH && HASH.indexOf(":") > 0) {
    const parts = HASH.split(":");
    salt = parts[0];
    digest = parts[1];
    return;
  }
  if (!PASSWORD) return;
  /* The salt is fixed, not random: a session signed before a restart must stay
     valid after it, or every publish would sign the owner out. */
  salt = "irx-owner-sign-in";
  digest = hashOf(PASSWORD, salt);
}

function hashOf(password, saltText) {
  return crypto.scryptSync(String(password || ""), String(saltText), 64).toString("hex");
}

function enabled() {
  return Boolean(digest);
}

function secret() {
  return crypto.createHash("sha256")
    .update("irx-session:" + salt + ":" + digest + ":" + EXTRA)
    .digest();
}

function sign(text) {
  return crypto.createHmac("sha256", secret()).update(text).digest("hex");
}

function same(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sessionValue() {
  const expires = Date.now() + DAYS * 24 * 3600 * 1000;
  const payload = String(expires) + ":" + USER;
  return Buffer.from(payload).toString("base64url") + "." + sign(payload);
}

function cookieOf(req) {
  const raw = req.headers.cookie || "";
  const bits = raw.split(";");
  for (let i = 0; i < bits.length; i += 1) {
    const bit = bits[i].trim();
    if (bit.indexOf(COOKIE + "=") === 0) {
      try {
        return decodeURIComponent(bit.slice(COOKIE.length + 1));
      } catch (err) {
        return "";
      }
    }
  }
  return "";
}

function session(req) {
  if (!enabled()) return null;
  const value = cookieOf(req);
  const cut = value.lastIndexOf(".");
  if (cut < 1) return null;
  let payload = "";
  try {
    payload = Buffer.from(value.slice(0, cut), "base64url").toString("utf8");
  } catch (err) {
    return null;
  }
  if (!same(value.slice(cut + 1), sign(payload))) return null;
  const split = payload.indexOf(":");
  const expires = Number(payload.slice(0, split));
  if (!expires || expires < Date.now()) return null;
  return { user: payload.slice(split + 1) };
}

/* Five attempts per address per ten minutes, and the sixth waits. */
const tries = new Map();

function allowed(address) {
  const now = Date.now();
  const list = (tries.get(address) || []).filter(function (at) {
    return now - at < WINDOW;
  });
  tries.set(address, list);
  if (tries.size > 2000) tries.clear();
  return list.length < MAX_TRIES;
}

function failed(address) {
  const list = tries.get(address) || [];
  list.push(Date.now());
  tries.set(address, list);
}

/* The last sign-in attempts, for the audit page. */
const audit = [];

function note(kind, address) {
  audit.unshift({ at: new Date().toISOString(), kind: kind, address: String(address || "") });
  if (audit.length > 30) audit.length = 30;
  console.log("[irx] sign-in " + kind + " from " + address);
}

function recent() {
  return audit;
}

function login(password, address) {
  if (!enabled()) {
    return { ok: false, status: 400, error: "sign-in is not configured" };
  }
  if (!allowed(address)) {
    note("blocked", address);
    return { ok: false, status: 429, error: "too many attempts; wait ten minutes" };
  }
  if (!same(hashOf(password, salt), digest)) {
    failed(address);
    note("wrong password", address);
    return { ok: false, status: 401, error: "wrong password" };
  }
  tries.delete(address);
  note("signed in", address);
  return { ok: true, user: USER };
}

function secure(req) {
  return String(req.headers["x-forwarded-proto"] || "").indexOf("https") === 0;
}

function cookieHeader(req) {
  const bits = [
    COOKIE + "=" + encodeURIComponent(sessionValue()),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + DAYS * 24 * 3600
  ];
  if (secure(req)) bits.push("Secure");
  return bits.join("; ");
}

function clearHeader(req) {
  const bits = [COOKIE + "=", "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure(req)) bits.push("Secure");
  return bits.join("; ");
}

/* Who may change a record: the write key, or the owner's session. Open mode
   (no password and no key) stays as it is today. */
function canEdit(req, writeKey) {
  if (writeKey && same(req.headers["x-irx-key"] || "", writeKey)) return true;
  if (!enabled()) return !writeKey;
  return Boolean(session(req));
}

/* A session cookie comes from a browser, so a change made with it needs the
   header the page's own fetch sets; another site cannot set it. */
function sameOrigin(req) {
  if (!session(req)) return true;
  return req.headers["x-irx-csrf"] === "1";
}

prepare();

module.exports = {
  enabled: enabled,
  session: session,
  login: login,
  audit: recent,
  note: note,
  cookieHeader: cookieHeader,
  clearHeader: clearHeader,
  canEdit: canEdit,
  sameOrigin: sameOrigin,
  hashOf: hashOf,
  USER: USER
};

/* `node server/auth.js hash <password>` prints OWNER_PASSWORD_HASH's value. */
if (require.main === module) {
  const command = process.argv[2];
  const value = process.argv[3];
  if (command === "hash" && value) {
    const valueSalt = crypto.randomBytes(16).toString("hex");
    console.log(valueSalt + ":" + hashOf(value, valueSalt));
  } else {
    console.log("usage: node server/auth.js hash <password>");
  }
}
