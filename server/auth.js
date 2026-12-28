/* IRX — the owner's sign-in gate: the active USR-OWNER account is the one
   authority for owner identity; this file keeps the signed HttpOnly cookie, the
   attempt limit per address, the short record of attempts, CSRF and the session
   id. No dependency, no paid service.

   The env owner credentials (OWNER_PASSWORD / OWNER_PASSWORD_HASH /
   OWNER_MFA_SECRET) are read only by Bootstrap and the controlled recovery
   command in server/accounts.js and tools/owner-recover.js. They are not a
   standing login path. The session signing key is independent of the owner's
   password and is never stored in the database. Production and multi-instance
   deployments need a stable, independent SESSION_SECRET of at least 32
   characters; outside production a domain-separated key from the install's
   IRX_MFA_KEY, or a per-process random key, remains the documented preview
   fallback. Changing that key invalidates old cookies once, at cutover. */

const crypto = require("crypto");
const mfa = require("./mfa.js");
const db = require("./db.js");
const localdemo = require("./localdemo.js");

const USER = process.env.OWNER_NAME || "Behzad Nikmanesh";
const COOKIE = "irx_session";
const WINDOW = 10 * 60 * 1000;
const MAX_TRIES = 5;
const SESSION_SECRET_MIN = 32;
/* A session is a key to the owner's records: it lasts thirty days at most, and a
   number outside that is read as the default rather than as "for ever". */
const HOURS = (function () {
  const wanted = Number(process.env.SESSION_HOURS);
  if (!isFinite(wanted) || wanted <= 0) return 720;
  return Math.min(Math.max(Math.round(wanted), 1), 720);
})();

function hashOf(password, saltText) {
  return crypto.scryptSync(String(password || ""), String(saltText), 64).toString("hex");
}

function envOwnerPresent() {
  return Boolean(String(process.env.OWNER_PASSWORD || "").length ||
    String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0);
}

function enabled() {
  try {
    const accounts = require("./accounts.js");
    if (accounts.ownerPresentSync && accounts.ownerPresentSync()) return true;
    if (accounts.anyAccountSync && accounts.anyAccountSync()) return true;
  } catch (err) { /* the owner store is not loaded yet */ }
  return envOwnerPresent();
}

function ownerHasMfa() {
  try {
    const accounts = require("./accounts.js");
    return Boolean(accounts.ownerMfaConfiguredSync && accounts.ownerMfaConfiguredSync());
  } catch (err) { return false; }
}

function mfaConfigured() {
  return ownerHasMfa();
}

function production() {
  return process.env.IRX_ENV === "production";
}

/* The one answer about the signing secret, without its value: whether it is
   configured, long enough, independent of the other install secrets, and which
   source a request would use. A production process never counts the fallback
   sources as a valid signing key. */
function sessionSecretStatus() {
  const raw = String(process.env.SESSION_SECRET || "");
  const value = raw.trim();
  const vaultKey = String(process.env.IRX_MFA_KEY || "").trim();
  const source = value ? "SESSION_SECRET"
    : (production() ? "missing" : (vaultKey ? "IRX_MFA_KEY" : "process-random"));
  const base = { ok: false, configured: Boolean(value), valid: false, independent: true,
    source: source, reason: "", minLength: SESSION_SECRET_MIN,
    required: production() };
  if (!value) {
    base.reason = "missing";
    return base;
  }
  if (value.length < SESSION_SECRET_MIN) {
    base.reason = "too_short";
    return base;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    base.reason = "invalid_characters";
    return base;
  }
  if (production() && localdemo.isDemoSecret(value)) {
    base.reason = "synthetic_demo_value";
    return base;
  }
  const others = [
    vaultKey,
    String(process.env.OWNER_MFA_SECRET || "").trim(),
    String(process.env.OWNER_PASSWORD || ""),
    String(process.env.OWNER_PASSWORD_HASH || "").trim()
  ].filter(function (one) { return Boolean(one); });
  if (others.indexOf(value) !== -1) {
    base.independent = false;
    base.reason = "not_independent";
    return base;
  }
  if (new Set(value).size < 8) {
    base.reason = "too_weak";
    return base;
  }
  return Object.assign(base, { ok: true, valid: true, reason: "" });
}

/* In production sign-in and session checks refuse to fall back to a key derived
   from IRX_MFA_KEY or to a per-process random key: a missing or invalid
   SESSION_SECRET is a closed gate, not a silent replacement. */
function signingReady() {
  if (!production()) return true;
  return sessionSecretStatus().ok;
}

let signKey = null;
let signSig = "";

function secret() {
  const value = String(process.env.SESSION_SECRET || "").trim();
  const vaultKey = String(process.env.IRX_MFA_KEY || "").trim();
  const sig = process.env.IRX_ENV + "\n" + value + "\n" + vaultKey;
  if (signKey && signSig === sig) return signKey;
  if (production()) {
    const status = sessionSecretStatus();
    if (!status.ok) {
      const err = new Error("SESSION_SECRET is required in production: " + status.reason);
      err.code = "session_secret_unavailable";
      throw err;
    }
    signKey = crypto.createHash("sha256").update("irx-session-key-v2|" + value).digest();
  } else if (value) {
    signKey = crypto.createHash("sha256").update("irx-session-key-v2|" + value).digest();
  } else if (vaultKey) {
    signKey = crypto.createHash("sha256").update("irx-session-key-v2|mfa|" + vaultKey).digest();
  } else {
    signKey = crypto.randomBytes(32);
  }
  signSig = sig;
  return signKey;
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

/* The one gate past a signed-in owner: the session's signature, and the live
   session record it points at. A cookie without a session id is not a session:
   the record is what ties it to an active account and what makes revocation,
   suspension, a role change, a password change or an MFA change take effect on
   the very next request. Old cookies signed with the former key are refused. */
function session(req) {
  if (!enabled()) return null;
  if (!signingReady()) return null;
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
  if (!sid) return null;
  const accounts = require("./accounts.js");
  const record = accounts.live(sid);
  if (!record) return null;
  const account = accounts.accountSync ? accounts.accountSync(record.uid) : null;
  return {
    user: account && account.name ? String(account.name) : String(body.user || ""),
    role: record.role,
    mfa: Boolean(body.mfa),
    sid: sid,
    /* The account's own id, which does not change when the session does: a row
       stamped with it stays that person's after signing in again. */
    accountId: String(record.uid || ""),
    supplierId: String(record.supplierId || ""),
    partyId: String(record.partyId || ""),
    intakeId: String(record.intakeId || ""),
    repId: String(record.repId || ""),
    expires: expires
  };
}

/* The session record a correctly signed, unexpired cookie points at, or "". It reads
   no record, so the server can load that record before `session()` judges it. */
function sidOf(req) {
  if (!enabled()) return "";
  if (!signingReady()) return "";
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

/* The owner signs in against the active USR-OWNER account only: its password and,
   when the account has one, its own authenticator code. The address window stays
   here; the account checks (active, role, lockout, hash, MFA) are in
   server/accounts.js. A wrong password and a wrong code are both a failed attempt,
   and a wrong code does not say whether the password was right. */
async function login(password, address, code) {
  if (!enabled()) {
    return { ok: false, status: 400, error: "sign-in is not configured" };
  }
  if (!signingReady()) {
    const status = sessionSecretStatus();
    return { ok: false, status: 503, code: "session_secret_unavailable",
      error: "SESSION_SECRET is required in production and must be an independent secret of " +
        SESSION_SECRET_MIN + " characters or more (" + status.reason + ")" };
  }
  if (!(await allowed(address))) {
    note("blocked", address);
    return { ok: false, status: 429, error: "too many attempts; wait ten minutes" };
  }
  let checked = null;
  try {
    checked = await require("./accounts.js").signinOwner({ password: password,
      code: code, address: address });
  } catch (err) {
    console.error("[irx] owner sign-in failed:", (err && err.message) || err);
    return { ok: false, status: 503, error: "the owner account could not be checked" };
  }
  if (!checked || !checked.ok) {
    const res = checked || { status: 401, error: "wrong password" };
    if (res.status === 401) {
      await failed(address);
      note(res.mfa ? "wrong code" : "wrong password", address);
    } else {
      note("owner sign-in refused", address);
    }
    return { ok: false, status: res.status || 401, mfa: Boolean(res.mfa),
      code: res.code || undefined, error: res.error || "the sign-in was refused" };
  }
  await clearTries(address);
  note("signed in", address);
  return { ok: true, user: checked.account.name, role: checked.account.role,
    mfa: Boolean(checked.mfa), account: checked.account };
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

/* The role a request acts with: the one its live account session carries, `auditor`
   for the read key, `service` for the write key, and `owner` only for the open
   unconfigured install. The write key is never the owner and the open install is
   not an owner account session; primary-owner operations ask primaryOwner(req). */
function roleOf(req, writeKey, readKeyValue) {
  const who = session(req);
  if (who) return who.role || "";
  if (readKey(req, readKeyValue)) return "auditor";
  if (writeKey && same(req.headers["x-irx-key"] || "", writeKey)) return "service";
  if (!enabled() && !writeKey && !readKeyValue) return "owner";
  return "";
}

/* The primary owner's session: the active USR-OWNER account only, never the
   write key, the read key, the open server or a secondary owner-role account. */
function primaryOwner(req) {
  const who = session(req);
  if (!who || who.accountId !== "USR-OWNER" || who.role !== "owner") return null;
  try {
    const authority = require("./accounts.js").ownerAuthoritySync();
    if (!authority.ok) return null;
  } catch (err) { return null; }
  return who;
}

/* The acts that cannot be undone ask for the second factor when the account has
   one: a full backup, a restore, the database string, the seed reset. The env
   OWNER_MFA_SECRET is not consulted here; the account's own secret and the
   session's verified code are the truth. With no second factor on the account the
   old password-only behaviour stands until Decision 03 sets the wider policy. */
function strong(req) {
  if (!enabled()) return true;
  const who = session(req);
  if (!who) return false;
  const account = require("./accounts.js").accountSync(who.accountId);
  if (!account || !account.mfaSecret) return true;
  return Boolean(who.mfa);
}

let pool = null;

async function attach(connection) {
  pool = connection || null;
}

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
  primaryOwner: primaryOwner,
  strong: strong,
  hashOf: hashOf,
  mfa: mfaConfigured,
  sessionSecretStatus: sessionSecretStatus,
  signingReady: signingReady,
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
