/* IRX — the owner's sign-in: one password, kept as a scrypt hash; a second factor
   when the owner turns it on (server/mfa.js); a signed session in an HttpOnly
   cookie that carries the role the session acts with; an attempt limit per
   address; and a short record of every attempt. No dependency, no paid service.

   Set it in the app's keys, never here:
   - OWNER_PASSWORD       the password itself (hashed once at start-up), or
   - OWNER_PASSWORD_HASH  "salt:hash" from `node server/auth.js hash <password>`
   - OWNER_NAME           the name the session carries (default Behzad Nikmanesh)
   - SESSION_SECRET       optional extra secret for the cookie's signature
   - SESSION_HOURS        how long a session lasts (default 720 hours, at most 720)
   - OWNER_MFA_SECRET     the second factor (server/mfa.js); unset = password only

   Without either password variable the server runs open, as it did before, so
   nothing that works today stops working. A session signed before this change has
   no role in it and no second factor, so it is refused and the owner signs in
   again — a shorter wait is worth more than a session the server cannot describe. */

const crypto = require("crypto");
const mfa = require("./mfa.js");
const db = require("./db.js");

const PASSWORD = process.env.OWNER_PASSWORD || "";
const HASH = process.env.OWNER_PASSWORD_HASH || "";
const USER = process.env.OWNER_NAME || "Behzad Nikmanesh";
const EXTRA = process.env.SESSION_SECRET || "";
const COOKIE = "irx_session";
const WINDOW = 10 * 60 * 1000;
const MAX_TRIES = 5;
/* A session is a key to the owner's records: it lasts thirty days at most, and a
   number outside that is read as the default rather than as "for ever". */
const HOURS = (function () {
  const wanted = Number(process.env.SESSION_HOURS);
  if (!isFinite(wanted) || wanted <= 0) return 720;
  return Math.min(Math.max(Math.round(wanted), 1), 720);
})();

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

/* The session carries what the request acts with: who, which role, whether a second
   factor was given, when it ends, and which session record in server/accounts.js it
   points at. It is signed whole, so a role cannot be edited by the browser that
   carries it, and the record is what can be ended at once. */
function sessionValue(claims) {
  const body = {
    exp: Date.now() + HOURS * 3600 * 1000,
    user: String((claims && claims.user) || USER),
    role: (claims && claims.role) || "owner",
    mfa: claims && claims.mfa ? 1 : 0,
    sid: (claims && claims.sid) || ""
  };
  const payload = Buffer.from(JSON.stringify(body)).toString("base64url");
  return payload + "." + sign(payload);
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

/* The one gate past a signed-in owner: the session's signature, and the record the
   cookie points at. A session ended in server/accounts.js is gone at once, even
   though its cookie still verifies — otherwise ending a session would be a note in a
   list and not a way to stop a lost phone. A cookie signed before session records
   existed carries no sid; its signature and the role inside it are then the whole
   story. */
function session(req) {
  if (!enabled()) return null;
  const value = cookieOf(req);
  const cut = value.lastIndexOf(".");
  if (cut < 1) return null;
  const payload = value.slice(0, cut);
  if (!same(value.slice(cut + 1), sign(payload))) return null;
  let body = null;
  try {
    body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch (err) {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  const expires = Number(body.exp);
  if (!expires || expires < Date.now()) return null;
  const sid = String(body.sid || "");
  if (sid) {
    const record = require("./accounts.js").live(sid);
    if (!record) return null;
    return { user: record.uid === "USR-OWNER" ? USER : String(body.user || ""),
      role: record.role, mfa: Boolean(body.mfa), sid: sid,
      /* The account's own id, which does not change when the session does: a row
         stamped with it stays that person's after signing in again. */
      accountId: String(record.uid || ""),
      supplierId: String(record.supplierId || ""),
      partyId: String(record.partyId || ""),
      intakeId: String(record.intakeId || ""),
      repId: String(record.repId || ""), expires: expires };
  }
  return { user: String(body.user || ""), role: String(body.role || "owner"),
    mfa: Boolean(body.mfa), sid: "", accountId: "", supplierId: "",
    partyId: "", intakeId: "", repId: "", expires: expires };
}

/* The session record a correctly signed, unexpired cookie points at, or "". It reads
   no record, so the server can load that record before `session()` judges it. */
function sidOf(req) {
  if (!enabled()) return "";
  const value = cookieOf(req);
  const cut = value.lastIndexOf(".");
  if (cut < 1) return "";
  const payload = value.slice(0, cut);
  if (!same(value.slice(cut + 1), sign(payload))) return "";
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!body || Number(body.exp) < Date.now()) return "";
    return String(body.sid || "");
  } catch (err) {
    return "";
  }
}

/* Five attempts per address per ten minutes, and the sixth waits. The window is
   also kept in the database when there is one: a restart or a second instance
   reads the same failed attempts instead of starting again at zero. */
const tries = new Map();
const RATE_PREFIX = "irx:rate:login:";

function recentTries(address) {
  const now = Date.now();
  return (tries.get(address) || []).filter(function (at) { return now - at < WINDOW; });
}

async function loadTries(address) {
  const local = recentTries(address);
  tries.set(address, local);
  if (!pool) return local;
  try {
    const rows = await db.readMeta(pool, RATE_PREFIX + address);
    const found = rows.filter(function (row) { return row.key === RATE_PREFIX + address; })[0];
    if (!found) return local;
    const stored = JSON.parse(found.value);
    const list = (Array.isArray(stored) ? stored : []).map(Number).filter(function (at) {
      return isFinite(at) && Date.now() - at < WINDOW;
    });
    const merged = Array.from(new Set(local.concat(list))).sort(function (a, b) { return a - b; });
    tries.set(address, merged);
    return merged;
  } catch (err) {
    console.error("[irx] the sign-in window could not be read:", err.message);
    return local;
  }
}

async function allowed(address) {
  const list = await loadTries(address);
  return list.length < MAX_TRIES;
}

async function failed(address) {
  const list = await loadTries(address);
  list.push(Date.now());
  tries.set(address, list);
  if (!pool) return;
  try {
    await db.writeMeta(pool, RATE_PREFIX + address, JSON.stringify(list.slice(-MAX_TRIES)));
  } catch (err) {
    console.error("[irx] the sign-in window could not be saved:", err.message);
  }
}

async function clearTries(address) {
  tries.delete(address);
  if (!pool) return;
  try { await db.deleteMeta(pool, RATE_PREFIX + address); } catch (err) {}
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

/* The password, then the code when a second factor is set. A wrong password and a
   wrong code are both a failed attempt, and a wrong code does not say whether the
   password was right: a caller learns one thing at a time. */
async function login(password, address, code) {
  if (!enabled()) {
    return { ok: false, status: 400, error: "sign-in is not configured" };
  }
  if (!(await allowed(address))) {
    note("blocked", address);
    return { ok: false, status: 429, error: "too many attempts; wait ten minutes" };
  }
  if (!same(hashOf(password, salt), digest)) {
    await failed(address);
    note("wrong password", address);
    return { ok: false, status: 401, error: "wrong password" };
  }
  if (mfa.configured()) {
    const checked = await mfa.verifyStored(undefined, code, Date.now(), "owner");
    if (!checked.ok) {
      await failed(address);
      note("wrong code", address);
      return { ok: false, status: 401, mfa: true, error: checked.error };
    }
  }
  await clearTries(address);
  note("signed in", address);
  return { ok: true, user: USER, role: "owner", mfa: mfa.configured() };
}

function secure(req) {
  return String(req.headers["x-forwarded-proto"] || "").indexOf("https") === 0;
}

function cookieHeader(req, claims) {
  const bits = [
    COOKIE + "=" + encodeURIComponent(sessionValue(claims)),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + HOURS * 3600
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

/* A session-bound CSRF token: an HMAC of the session id with this install's
   secret. A page reads it from the non-HttpOnly `irx_csrf` cookie and sends it
   in `x-irx-csrf`; a same-site script or another tab cannot guess it, and a
   re-login produces a new one because a new session id is opened. */
function csrfToken(sid) {
  return crypto.createHmac("sha256", secret()).update("csrf:" + String(sid || "")).digest("hex").slice(0, 32);
}

function csrfHeader(req, sid) {
  const bits = ["irx_csrf=" + csrfToken(sid), "Path=/", "SameSite=Lax",
    "Max-Age=" + HOURS * 3600];
  if (secure(req)) bits.push("Secure");
  return bits.join("; ");
}

function sameOrigin(req) {
  const who = session(req);
  if (!who) return true;
  const header = String(req.headers["x-irx-csrf"] || "");
  if (who.sid && header && same(header, csrfToken(who.sid))) return true;
  if (header !== "1") return false;
  /* The constant header is accepted only when the browser itself proves the
     request is same-origin: a cross-site form or script sends Sec-Fetch-Site
     other than same-origin (or an Origin from another host), and a same-origin
     page sends none of those on a plain fetch. A request that carries no
     browser evidence of cross-site origin (a script or a test client) keeps
     working, as before. */
  const site = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = String(req.headers["origin"] || "");
  if (origin && origin !== "null") {
    const host = String(req.headers.host || "");
    try {
      if (new URL(origin).host !== host) return false;
    } catch (err) { return false; }
  }
  return true;
}

/* Whether the caller presented the read key: a second key, given to someone who may
   read and not write (an auditor, a partner reading the numbers). It is never
   accepted where a change is made. */
function readKey(req, key) {
  if (!key) return false;
  return same(req.headers["x-irx-read-key"] || "", key);
}

/* The role a request acts with: the one its session carries, `auditor` for the read
   key, `owner` for the write key and in open mode, and nothing at all for a caller
   the server cannot name. An empty role is refused by server/rbac.js. */
function roleOf(req, writeKey, readKeyValue) {
  const who = session(req);
  if (who) return who.role || "owner";
  if (readKey(req, readKeyValue)) return "auditor";
  if (writeKey && same(req.headers["x-irx-key"] || "", writeKey)) return "owner";
  if (!enabled() && !writeKey && !readKeyValue) return "owner";
  return "";
}

/* The owner's key-card password checked on its own, without opening a session:
   the backup route asks for it again before each download. Never returns the
   password or the hash, only whether it matches. */
function ownerPasswordMatches(password) {
  if (!enabled()) return false;
  return same(hashOf(password, salt), digest);
}

/* A second factor is required for the acts that cannot be undone: a full backup,
   a restore, the database string, the seed reset. A session signed in without a
   code — which can only be an older session, since the sign-in refuses without one
   — is told to sign in again rather than silently given the act. */
function strong(req) {
  if (!mfa.configured()) return true;
  const who = session(req);
  return Boolean(who && who.mfa);
}

let pool = null;

async function attach(connection) {
  pool = connection || null;
}

prepare();

module.exports = {
  enabled: enabled,
  attach: attach,
  session: session,
  sidOf: sidOf,
  login: login,
  audit: recent,
  note: note,
  cookieHeader: cookieHeader,
  clearHeader: clearHeader,
  csrfToken: csrfToken,
  csrfHeader: csrfHeader,
  canEdit: canEdit,
  sameOrigin: sameOrigin,
  readKey: readKey,
  roleOf: roleOf,
  strong: strong,
  ownerPasswordMatches: ownerPasswordMatches,
  hashOf: hashOf,
  mfa: function () { return mfa.configured(); },
  hours: function () { return HOURS; },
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
