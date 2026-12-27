/* IRX — one account per person: who they are, which role they hold, a password that
   is only ever stored as a scrypt hash, an optional second factor of their own, an
   invitation that is single-use, and sessions that can be ended one at a time or all
   at once.

   Where an account lives: the `meta` table, one JSON value per record under
   `irx:account:<id>`, and one per session under `irx:session:<id>`. Why not the
   `users` and `sessions` tables that migration 001 defines: neither has a column for
   a salt, a password hash or a TOTP secret, and adding those columns is a migration
   that must not run before the owner approves it. Rather than half-use a table — the
   name here, the secret there — the whole record has one home. When that migration is
   approved this file is the one place that moves, and nothing outside it changes.

   Without a database the same records live in this process, `mode()` says so, and a
   restart ends every session and forgets every account: that is said on the health
   line and on the accounts page rather than discovered later.

   What is enforced here, not in a page:
   - one account per address, an address is unique in lower case;
   - a role that is one of the eight the permission table knows;
   - a password of twelve characters or more that is not the address and not one of
     the handful everybody tries first, hashed with a random salt per account;
   - an invitation that is a single-use token, hashed at rest and good for 72 hours;
   - an account whose role needs a second factor cannot be activated without one, and
     the person has to prove the authenticator works before it does;
   - ten wrong passwords lock the account for fifteen minutes, whatever address they
     come from;
   - a suspended account cannot sign in, and ending its sessions takes effect in this
     process at once. */

const crypto = require("crypto");
const rbac = require("./rbac.js");
const mfa = require("./mfa.js");
const vault = require("./mfaVault.js");
const db = require("./db.js");

const ACCOUNT = "irx:account:";
const SESSION = "irx:session:";
const INVITE_HOURS = 72;
const MIN_PASSWORD = 12;
const LOCK_TRIES = 10;
const LOCK_MINUTES = 15;
const SESSION_CAP = 500;
/* Everybody tries these first; a list of five is not a password policy, and this file
   does not pretend it is one. It stops the worst, and the length rule does the rest. */
const COMMON = ["password", "password1", "123456789012", "qwertyuiop12", "letmein12345",
  "adminadmin12", "irxirxirx123"];

let pool = null;
const accounts = new Map();
const sessions = new Map();
let loaded = { accounts: false, sessions: false };

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function hash(text, salt) {
  return crypto.scryptSync(String(text || ""), String(salt || ""), 64).toString("hex");
}

function same(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sha(text) {
  return crypto.createHash("sha256").update(String(text || "")).digest("hex");
}

function normalEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function cleanText(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max);
}

function idOf(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* The password rule, in one place so the page, the route and the test agree: what is
   wrong with this password, or "" when nothing is. */
function passwordProblem(password, email) {
  const value = String(password || "");
  if (value.length < MIN_PASSWORD) {
    return "the password must be at least " + MIN_PASSWORD + " characters";
  }
  if (COMMON.indexOf(value.toLowerCase()) !== -1) {
    return "that password is one of the first anybody tries; choose another";
  }
  const local = normalEmail(email).split("@")[0];
  if (local && local.length >= 3 && value.toLowerCase().indexOf(local) !== -1) {
    return "the password must not contain the address it signs in with";
  }
  if (/^(.)\1+$/.test(value)) return "the password must not be one character repeated";
  return "";
}

/* ---- the two stores: this process, or the meta table ---- */

async function load(skip) {
  if (!pool) return;
  if (skip !== "accounts" && !loaded.accounts) {
    const rows = await db.readMeta(pool, ACCOUNT);
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) accounts.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    loaded.accounts = true;
  }
  if (skip !== "sessions" && !loaded.sessions) {
    const rows = await db.readMeta(pool, SESSION);
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id && !record.ended) sessions.set(record.id, record);
      } catch (err) { /* the same */ }
    });
    pruneSessions();
    loaded.sessions = true;
  }
}

async function save(record) {
  accounts.set(record.id, record);
  if (pool) await db.writeMeta(pool, ACCOUNT + record.id, JSON.stringify(record));
}

async function saveSession(record) {
  sessions.set(record.id, record);
  if (pool) await db.writeMeta(pool, SESSION + record.id, JSON.stringify(record));
}

function pruneSessions() {
  const list = Array.from(sessions.values()).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  list.slice(SESSION_CAP).forEach(function (record) {
    sessions.delete(record.id);
  });
}

async function attach(connection) {
  pool = connection || null;
  loaded = { accounts: false, sessions: false };
  if (pool) {
    try {
      await load();
    } catch (err) {
      console.error("[irx] accounts could not be loaded:", err.message);
    }
  }
  /* The MFA vault is attached to the same connection and the legacy secrets are
     migrated before any account is served: the marker is written only after
     every record is encrypted and verified. A failure leaves the vault closed
     (503 for the acts that need a secret), never a silent plaintext fallback. */
  try {
    await vault.attach(pool);
  } catch (err) {
    console.error("[irx] the MFA vault could not be attached:", (err && err.message) || err);
  }
  try {
    await vault.migrateRecords(Array.from(accounts.values()), save);
  } catch (err) {
    console.error("[irx] MFA secret migration failed:", (err && err.message) || err);
    vault.fail(err);
  }
}

function vaultFailure(err) {
  const reason = err && err.reason ? String(err.reason) : "unavailable";
  console.error("[irx] MFA vault refused an operation: " + reason);
  return { ok: false, status: 503, code: "mfa_key_unavailable",
    error: "the MFA secret could not be stored securely: the vault key is missing or invalid" };
}

/* The public face of a record: everything a page may see, and never the salt, the
   hash, the invitation hash or the TOTP secret. */
function view(record) {
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
    supplierId: record.supplierId || "",
    partyId: record.partyId || "",
    intakeId: record.intakeId || "",
    repId: record.repId || "",
    active: Boolean(record.active),
    pending: Boolean(record.invite),
    mfa: Boolean(record.mfaSecret),
    mfaRequired: rbac.needsSecondFactor(record.role),
    created: Number(record.created || 0),
    invited: Number((record.invite && record.invite.at) || 0),
    lastAt: Number(record.lastAt || 0),
    lockedUntil: Number(record.lockedUntil || 0)
  };
}

async function list() {
  await load("sessions");
  return Array.from(accounts.values())
    .sort(function (left, right) { return String(left.name).localeCompare(String(right.name)); })
    .map(view);
}

async function find(id) {
  await load("sessions");
  return accounts.get(String(id || "")) || null;
}

async function byEmail(email) {
  await load("sessions");
  const wanted = normalEmail(email);
  if (!wanted) return null;
  const all = Array.from(accounts.values());
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].email === wanted) return all[i];
  }
  return null;
}

/* An invitation, not a password: the owner never chooses another person's password,
   so nobody can sign in as them and nobody knows their secret. The token is handed
   back once, and only its hash is kept. */
async function create(input, by) {
  const body = input && typeof input === "object" ? input : {};
  const name = cleanText(body.name, 80);
  const email = normalEmail(body.email);
  const role = cleanText(body.role, 20);
  if (name.length < 2) return { ok: false, error: "a name is required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "a valid email is required" };
  if (rbac.NAMES.indexOf(role) === -1) {
    return { ok: false, error: "the role must be one of: " + rbac.NAMES.join(", ") };
  }
  if (await byEmail(email)) {
    return { ok: false, duplicate: true, error: "an account with this address already exists" };
  }
  const token = crypto.randomBytes(24).toString("hex");
  const at = nowMs();
  const record = {
    id: idOf("USR"),
    name: name,
    email: email,
    role: role,
    active: false,
    created: at,
    createdBy: cleanText(by, 80) || "owner",
    /* Which supplier (or customer) this account acts for: the one key every scoped
       read and change is compared with in server/scope.js. */
    supplierId: cleanText(body.supplierId, 80),
    /* The buyer or supplier company this account acts for: the party record's own
       id, linked by server/parties.js. The supplier id above stays the key the
       document rows use for a supplier's own offers. */
    partyId: cleanText(body.partyId, 80),
    /* Which supplier file this account reads and answers: the intake id of
       server/showcase.js. server/store.js proves the file exists before it is
       linked, so an account never points at a file nobody made. */
    intakeId: cleanText(body.intakeId, 80),
    /* Which representative this account is: the one key a representative reads its
       own customers, missions and record with. */
    repId: cleanText(body.repId, 80),
    salt: "",
    hash: "",
    mfaSecret: "",
    invite: { hash: sha(token), at: at, expires: at + INVITE_HOURS * 3600 * 1000 },
    mustChange: false,
    lastAt: 0,
    tries: 0,
    lockedUntil: 0
  };
  await save(record);
  return { ok: true, account: view(record), token: token,
    expires: record.invite.expires,
    audit: [{ action: "account.invite", recordTable: "accounts", recordId: record.id,
      after: { email: email, role: role }, note: "invited by " + (cleanText(by, 80) || "owner") }] };
}

async function byToken(token) {
  await load("sessions");
  const wanted = sha(cleanText(token, 200));
  const all = Array.from(accounts.values());
  for (let i = 0; i < all.length; i += 1) {
    if (all[i].invite && same(all[i].invite.hash, wanted)) return all[i];
  }
  return null;
}

/* The invited person chooses the password and proves the authenticator when their
   role needs one. Two steps, because the secret has to exist before it can be proved:
   the first call answers with a secret and a URI, the second one activates the
   account only when the code from that secret arrives with it. */
async function accept(input) {
  const body = input && typeof input === "object" ? input : {};
  const record = await byToken(body.token);
  if (!record) return { ok: false, status: 404, error: "this invitation is not known, or has been used" };
  if (Number(record.invite.expires || 0) < nowMs()) {
    return { ok: false, status: 410, error: "this invitation has expired; ask for a new one" };
  }
  const problem = passwordProblem(body.password, record.email);
  if (problem) return { ok: false, status: 400, error: problem };

  let secret = cleanText(body.mfaSecret, 80).toUpperCase();
  let sealedSecret = "";
  if (rbac.needsSecondFactor(record.role)) {
    if (!secret) {
      const made = mfa.enrol(record.email);
      return { ok: false, status: 428, step: "mfa", secret: made.secret, uri: made.uri,
        error: "this role needs a second factor before the account can be used: add the " +
          "secret to an authenticator and send a code from it" };
    }
    const checked = mfa.verify(secret, body.code, nowMs(), "enrol:" + record.id);
    if (!checked.ok) {
      return { ok: false, status: 401, step: "mfa", secret: secret,
        error: "the code did not match that secret: check the phone's clock and try again" };
    }
    sealedSecret = secret;
  } else if (secret) {
    const checked = mfa.verify(secret, body.code, nowMs(), "enrol:" + record.id);
    if (!checked.ok) {
      return { ok: false, status: 401, step: "mfa", secret: secret,
        error: "the code did not match that secret: check the phone's clock and try again" };
    }
    sealedSecret = secret;
  }
  if (sealedSecret) {
    try {
      sealedSecret = await vault.seal(record.id, sealedSecret);
    } catch (err) {
      return vaultFailure(err);
    }
  }
  record.mfaSecret = sealedSecret;

  record.salt = crypto.randomBytes(16).toString("hex");
  record.hash = hash(body.password, record.salt);
  record.active = true;
  record.invite = null;
  record.tries = 0;
  record.lockedUntil = 0;
  await save(record);
  return { ok: true, account: view(record),
    audit: [{ action: "account.activate", recordTable: "accounts", recordId: record.id,
      after: { role: record.role, mfa: Boolean(record.mfaSecret) },
      note: "the invitation was accepted and a password was set" }] };
}

/* A sign-in with an address: the password, then the account's own code when it has
   one. Ten wrong passwords lock the account for fifteen minutes whatever address they
   come from, so a botnet gains nothing by changing address. */
async function signin(input) {
  const body = input && typeof input === "object" ? input : {};
  const record = await byEmail(body.email);
  if (!record) return { ok: false, status: 401, error: "wrong address or password" };
  if (!record.active) {
    return { ok: false, status: 403,
      error: record.invite ? "this invitation has not been accepted yet" : "this account is suspended" };
  }
  if (Number(record.lockedUntil || 0) > nowMs()) {
    return { ok: false, status: 429, error: "this account is locked for a few minutes after too many attempts" };
  }
  if (!record.hash || !same(hash(body.password, record.salt), record.hash)) {
    record.tries = Number(record.tries || 0) + 1;
    if (record.tries >= LOCK_TRIES) {
      record.lockedUntil = nowMs() + LOCK_MINUTES * 60 * 1000;
      record.tries = 0;
    }
    await save(record);
    return { ok: false, status: 401, error: "wrong address or password" };
  }
  if (record.mfaSecret) {
    let plainSecret = "";
    try {
      plainSecret = await vault.open(record.id, record.mfaSecret);
    } catch (err) {
      const reason = err && err.reason ? String(err.reason) : "unavailable";
      console.error("[irx] MFA secret could not be opened for sign-in: " + reason);
      return { ok: false, status: 503, mfa: true, code: "mfa_key_unavailable",
        error: "the MFA secret cannot be read: the vault key is missing or invalid" };
    }
    const checked = await mfa.verifyStored(plainSecret, body.code, nowMs(), "acc:" + record.id);
    if (!checked.ok) {
      return { ok: false, status: 401, mfa: true, error: checked.error };
    }
  } else if (rbac.needsSecondFactor(record.role) && mfa.configured()) {
    /* Only reachable for an account made before the rule, or one whose secret was
       removed by hand: it is not allowed to sign in without its second factor.
       On an install with no second factor set at all (OWNER_MFA_SECRET unset) the
       owner's own sign-in already takes one password, and the owner's account
       seeded from the key cards was made without a secret: requiring one here
       would lock the owner out of every account-based page. */
    return { ok: false, status: 403, mfa: true,
      error: "this role needs a second factor and the account has none: ask the owner to re-enrol it" };
  }
  record.tries = 0;
  record.lockedUntil = 0;
  record.lastAt = nowMs();
  await save(record);
  return { ok: true, account: record };
}

/* The last owner cannot be removed and the seeded owner is not invited twice: seeding
   reads the owner's two secrets from the key cards, hashes the password, and writes one
   account record. It runs at start-up, writes only the one record, and changes nothing
   else; a database and an install that already has the owner keeps its own. */
async function seedOwner() {
  if (String(process.env.OWNER_PASSWORD || "").length === 0 &&
      String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") < 1) {
    return { ok: false, created: false, error: "no owner password is set" };
  }
  const email = normalEmail(process.env.OWNER_EMAIL || "owner@irx.trade");
  const found = await byEmail(email);
  if (found) return { ok: true, created: false, account: view(found) };
  const saltText = String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0
    ? String(process.env.OWNER_PASSWORD_HASH).split(":")[0]
    : crypto.randomBytes(16).toString("hex");
  const digest = String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0
    ? String(process.env.OWNER_PASSWORD_HASH).split(":")[1]
    : hash(process.env.OWNER_PASSWORD, saltText);
  const at = nowMs();
  const envSecret = cleanText(process.env.OWNER_MFA_SECRET, 80).toUpperCase();
  let sealedSecret = "";
  if (envSecret) {
    try {
      sealedSecret = await vault.seal("USR-OWNER", envSecret);
    } catch (err) {
      return { ok: false, created: false, status: 503, code: "mfa_key_unavailable",
        error: "the owner's MFA secret could not be encrypted: the vault key is missing or invalid" };
    }
  }
  const record = {
    id: "USR-OWNER",
    name: cleanText(process.env.OWNER_NAME || "Behzad Nikmanesh", 80),
    email: email,
    role: "owner",
    active: true,
    created: at,
    createdBy: "install",
    salt: saltText,
    hash: digest,
    mfaSecret: sealedSecret,
    supplierId: "SUP-ALL",
    invite: null,
    mustChange: false,
    lastAt: 0,
    tries: 0,
    lockedUntil: 0
  };
  await save(record);
  return { ok: true, created: true, account: view(record) };
}

async function setRole(id, role, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (rbac.NAMES.indexOf(String(role || "")) === -1) {
    return { ok: false, error: "the role must be one of: " + rbac.NAMES.join(", ") };
  }
  if (record.role === role) return { ok: true, account: view(record) };
  if (rbac.needsSecondFactor(role) && !record.mfaSecret) {
    return { ok: false, error: "that role needs a second factor: enrol one before giving it" };
  }
  const before = record.role;
  record.role = role;
  await save(record);
  await revokeAll(record.id);
  return { ok: true, account: view(record),
    audit: [{ action: "account.role", recordTable: "accounts", recordId: record.id,
      before: { role: before }, after: { role: role }, note: "by " + (cleanText(by, 80) || "owner") }] };
}

async function setActive(id, active, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (!record.invite && record.role === "owner" && !active) {
    /* The last owner cannot be switched off: an install with no owner can only be
       reopened by changing a key card, which is not something a page should cause. */
    const owners = Array.from(accounts.values()).filter(function (one) {
      return one.role === "owner" && one.active && one.id !== record.id;
    });
    if (!owners.length) return { ok: false, error: "the last active owner cannot be suspended" };
  }
  record.active = Boolean(active);
  await save(record);
  if (!record.active) await revokeAll(record.id);
  return { ok: true, account: view(record),
    audit: [{ action: active ? "account.activate" : "account.suspend",
      recordTable: "accounts", recordId: record.id, after: { active: Boolean(active) },
      note: "by " + (cleanText(by, 80) || "owner") }] };
}

async function remove(id, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (record.role === "owner") {
    const owners = Array.from(accounts.values()).filter(function (one) {
      return one.role === "owner" && one.active && one.id !== record.id;
    });
    if (!owners.length) return { ok: false, error: "the last owner cannot be removed" };
  }
  await revokeAll(record.id);
  accounts.delete(record.id);
  if (pool) await db.deleteMeta(pool, ACCOUNT + record.id);
  return { ok: true, id: record.id,
    audit: [{ action: "account.remove", recordTable: "accounts", recordId: record.id,
      before: { email: record.email, role: record.role },
      note: "by " + (cleanText(by, 80) || "owner") }] };
}

async function changePassword(id, current, next) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (record.hash && !same(hash(current, record.salt), record.hash)) {
    return { ok: false, status: 401, error: "the current password is wrong" };
  }
  const problem = passwordProblem(next, record.email);
  if (problem) return { ok: false, status: 400, error: problem };
  record.salt = crypto.randomBytes(16).toString("hex");
  record.hash = hash(next, record.salt);
  record.mustChange = false;
  await save(record);
  /* A stolen session outlives a password change unless it is ended with it: every
     open session of this account is ended here, as a role change or a suspension
     already does, and the person signs in again with the new password. */
  const ended = await revokeAll(record.id);
  return { ok: true, sessionsEnded: (ended && ended.ended ? ended.ended.length : 0),
    audit: [{ action: "account.password", recordTable: "accounts", recordId: record.id,
      note: "the password was changed and its sessions were ended" }] };
}

/* A new secret for an account that already exists: the owner issues one, the person
   proves it with a code, and the old one stops working. */
async function enrol(id) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  const made = mfa.enrol(record.email);
  return { ok: true, secret: made.secret, uri: made.uri, id: record.id };
}

async function confirmEnrol(id, secret, code) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  const checked = mfa.verify(secret, code, nowMs(), "enrol:" + record.id);
  if (!checked.ok) return { ok: false, status: 401, step: "mfa", secret: secret, error: checked.error };
  let sealed = "";
  try {
    sealed = await vault.seal(record.id, cleanText(secret, 80).toUpperCase());
  } catch (err) {
    return vaultFailure(err);
  }
  record.mfaSecret = sealed;
  await save(record);
  return { ok: true, account: view(record),
    audit: [{ action: "account.mfa", recordTable: "accounts", recordId: record.id,
      after: { mfa: true }, note: "a second factor was proved and set" }] };
}

/* ---- sessions ---- */

function sessionHours() {
  const wanted = Number(process.env.SESSION_HOURS);
  if (!isFinite(wanted) || wanted <= 0) return 720;
  return Math.min(Math.max(Math.round(wanted), 1), 720);
}

async function sessionStart(input) {
  const body = input && typeof input === "object" ? input : {};
  const at = nowMs();
  const record = {
    id: "SES-" + crypto.randomBytes(9).toString("hex"),
    uid: cleanText(body.uid, 60) || "USR-OWNER",
    role: cleanText(body.role, 20) || "owner",
    /* The supplier (or customer) the session acts for: a scoped read compares every
       row with it in server/scope.js, and the cookie never carries it. */
    supplierId: cleanText(body.supplierId, 80),
    /* The buyer or supplier company this account acts for; the session keeps it so
       a page can say which company is signed in without carrying the id in a cookie. */
    partyId: cleanText(body.partyId, 80),
    /* The supplier file the session reads and answers; the cookie never carries
       it, and the session record is the one source of it. */
    intakeId: cleanText(body.intakeId, 80),
    repId: cleanText(body.repId, 80),
    at: at,
    last: at,
    ended: false,
    address: sha(cleanText(body.address, 120)).slice(0, 16)
  };
  await saveSession(record);
  pruneSessions();
  return record;
}

/* The one question a signed cookie asks before it is believed: is this session still
   open? An ended session, one older than the session limit, and one this process has
   never heard of are all "no". */
function live(id) {
  const record = sessions.get(String(id || ""));
  if (!record || record.ended) return null;
  if (Number(record.at || 0) + sessionHours() * 3600 * 1000 < nowMs()) return null;
  return record;
}

/* A session this process has not seen yet may still be open: it was started before a
   restart, or by another instance of the same preview. Before a cookie is judged, its
   one record is read from the database, so a Run or a second instance does not sign
   the owner out. An ended or unknown record stays "no". */
async function refresh(id) {
  const key = String(id || "");
  if (!pool || !key) return;
  try {
    const rows = await db.readMeta(pool, SESSION + key);
    const row = rows.filter(function (one) { return one.key === SESSION + key; })[0];
    if (!row) {
      sessions.delete(key);
      return;
    }
    const record = JSON.parse(row.value);
    if (!record || record.id !== key || record.ended) {
      sessions.delete(key);
      return;
    }
    const accountRows = await db.readMeta(pool, ACCOUNT + String(record.uid || ""));
    const accountRow = accountRows.filter(function (one) {
      return one.key === ACCOUNT + String(record.uid || "");
    })[0];
    if (!accountRow) {
      sessions.delete(key);
      return;
    }
    const account = JSON.parse(accountRow.value);
    if (!account || !account.active || account.role !== record.role) {
      sessions.delete(key);
      return;
    }
    sessions.set(key, record);
    if (!live(key)) sessions.delete(key);
  } catch (err) {
    /* A cached session is not authority when its durable record cannot be checked. */
    sessions.delete(key);
  }
}

function touch(id) {
  const record = sessions.get(String(id || ""));
  if (record) record.last = nowMs();
}

async function sessionEnd(id) {
  const key = String(id || "");
  if (pool && key && !sessions.has(key)) await refresh(key);
  const record = sessions.get(key);
  if (!record) return { ok: false, error: "unknown session" };
  record.ended = true;
  await saveSession(record);
  return { ok: true };
}

async function revokeAll(uid) {
  if (pool) {
    const rows = await db.readMeta(pool, SESSION);
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id && record.uid === uid && !record.ended) {
          sessions.set(record.id, record);
        }
      } catch (err) { /* a malformed row is not a session to revoke */ }
    });
  }
  const ended = [];
  for (const record of sessions.values()) {
    if (record.uid !== uid || record.ended) continue;
    record.ended = true;
    ended.push(record.id);
    if (pool) await db.writeMeta(pool, SESSION + record.id, JSON.stringify(record));
  }
  return { ok: true, ended: ended };
}

function sessionsOf(uid) {
  return Array.from(sessions.values())
    .filter(function (record) { return record.uid === uid && !record.ended; })
    .sort(function (left, right) { return Number(right.last) - Number(left.last); })
    .map(function (record) {
      return { id: record.id, uid: record.uid, role: record.role, at: record.at, last: record.last,
        supplierId: record.supplierId, address: record.address };
    });
}

function allSessions() {
  return Array.from(sessions.values())
    .filter(function (record) { return !record.ended; })
    .sort(function (left, right) { return Number(right.last) - Number(left.last); })
    .map(function (record) {
      return { id: record.id, uid: record.uid, role: record.role, at: record.at,
        last: record.last, address: record.address };
    });
}

/* For the test and for a fresh database: this process forgets every record. It writes
   nothing anywhere. */
function forget() {
  accounts.clear();
  sessions.clear();
  loaded = { accounts: false, sessions: false };
  vault.forget();
}

/* ---- the owner-only backup guard ----
   The backup route asks these before a file is read: the session's account is
   present, active and an owner; the account has a second factor (its own secret
   or the owner key-card secret); and the password and a fresh code are checked
   for this one download. Nothing here returns a secret value. */
async function backupOwner(id) {
  const record = await find(id);
  if (!record) {
    return { ok: false, status: 403, code: "backup_owner_inactive",
      error: "the owner account is not present on this server" };
  }
  if (!record.active) {
    return { ok: false, status: 403, code: "backup_owner_inactive",
      error: "the owner account is not active" };
  }
  if (record.role !== "owner") {
    return { ok: false, status: 403, code: "backup_owner_only",
      error: "the backup is downloaded only by the owner account" };
  }
  return { ok: true, record: record };
}

function backupMfaConfigured(record) {
  if (!record) return false;
  if (record.mfaSecret) return true;
  return record.id === "USR-OWNER" && mfa.configured();
}

async function backupReauthAccount(record, password, code) {
  if (!record || !record.hash || !record.salt ||
      !same(hash(password, record.salt), record.hash)) {
    return { ok: false, matched: false };
  }
  let plain = undefined;
  if (record.mfaSecret) {
    try {
      plain = await vault.open(record.id, record.mfaSecret);
    } catch (err) {
      const reason = err && err.reason ? String(err.reason) : "unavailable";
      console.error("[irx] MFA secret could not be opened for the backup check: " + reason);
      return { ok: false, matched: true, status: 503, code: "mfa_key_unavailable",
        error: "the MFA secret cannot be read: the vault key is missing or invalid" };
    }
  } else if (!(record.id === "USR-OWNER" && mfa.configured())) {
    return { ok: false, matched: true, status: 403, code: "backup_mfa_setup",
      error: "the owner account has no second factor set" };
  }
  const checked = await mfa.verifyStored(plain, code, nowMs(), "backup:" + record.id);
  if (!checked.ok) {
    return { ok: false, matched: true, status: 401, code: "backup_reauth_failed",
      error: "the owner password or the 6-digit code was wrong" };
  }
  return { ok: true, matched: true };
}

async function recoverMfa() {
  return vault.recoverMemory(Array.from(accounts.values()), save);
}

module.exports = {
  mode: mode,
  attach: attach,
  list: list,
  view: view,
  find: find,
  byEmail: byEmail,
  create: create,
  seedOwner: seedOwner,
  accept: accept,
  signin: signin,
  setRole: setRole,
  setActive: setActive,
  remove: remove,
  changePassword: changePassword,
  passwordProblem: passwordProblem,
  enrol: enrol,
  confirmEnrol: confirmEnrol,
  sessionStart: sessionStart,
  sessionHours: sessionHours,
  sessionEnd: sessionEnd,
  revokeAll: revokeAll,
  sessionsOf: sessionsOf,
  allSessions: allSessions,
  live: live,
  refresh: refresh,
  touch: touch,
  backupOwner: backupOwner,
  backupMfaConfigured: backupMfaConfigured,
  backupReauthAccount: backupReauthAccount,
  recoverMfa: recoverMfa,
  forget: forget,
  MIN_PASSWORD: MIN_PASSWORD,
  INVITE_HOURS: INVITE_HOURS
};
