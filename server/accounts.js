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
const localdemo = require("./localdemo.js");
const members = require("./members.js");

const ACCOUNT = "irx:account:";
const SESSION = "irx:session:";
const OWNER_ID = "USR-OWNER";
const META_OWNER_INIT = "irx:owner:initialized";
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
let ownerInitMemory = false;

function mode() {
  return pool ? "postgres" : "memory";
}

function ownerRecordSync() {
  return accounts.get(OWNER_ID) || null;
}

function ownerPresentSync() {
  return Boolean(ownerRecordSync());
}

function ownerMfaConfiguredSync() {
  const record = ownerRecordSync();
  return Boolean(record && record.mfaSecret);
}

function accountSync(id) {
  return accounts.get(String(id || "")) || null;
}

function anyAccountSync() {
  return accounts.size > 0;
}

async function ownerInitialized() {
  if (!pool) return ownerInitMemory;
  try {
    const rows = await db.readMeta(pool, META_OWNER_INIT);
    const found = rows.filter(function (row) { return row.key === META_OWNER_INIT; })[0];
    return Boolean(found && String(found.value) === "1");
  } catch (err) {
    return false;
  }
}

async function markOwnerInitialized() {
  ownerInitMemory = true;
  if (!pool) return;
  try { await db.writeMeta(pool, META_OWNER_INIT, "1"); }
  catch (err) { console.error("[irx] owner bootstrap marker was not saved:", err.message); }
}

function bumpCredential(record) {
  record.credVersion = Number(record.credVersion || 0) + 1;
}

/* The one answer about the primary owner account, read from the record itself. */
function ownerAuthoritySync() {
  const record = ownerRecordSync();
  if (!record) {
    return { ok: false, code: "owner_missing",
      error: "the owner account is not present on this server" };
  }
  if (record.invite) {
    return { ok: false, code: "owner_pending", error: "the owner account is not active yet" };
  }
  if (!record.active) {
    return { ok: false, code: "owner_inactive", error: "the owner account is suspended" };
  }
  if (record.role !== "owner") {
    return { ok: false, code: "owner_role_changed",
      error: "the owner account no longer holds the owner role" };
  }
  if (!record.salt || !record.hash) {
    return { ok: false, code: "owner_no_password",
      error: "the owner account has no password; run the controlled recovery command" };
  }
  return { ok: true, record: record };
}

function nowMs() {
  return Date.now();
}

function hash(text, salt) {
  return crypto.scryptSync(String(text || ""), String(salt || ""), 64).toString("hex");
}

/* The local demo's owner password is public; production must never accept it,
   whether it arrives as OWNER_PASSWORD or as a hash of the same value. */
function usesDemoOwnerPassword() {
  if (localdemo.isDemoSecret(process.env.OWNER_PASSWORD)) return true;
  const rawHash = String(process.env.OWNER_PASSWORD_HASH || "");
  if (rawHash.indexOf(":") > 0) {
    const bits = rawHash.split(":");
    if (localdemo.DEMO_SECRETS.some(function (secret) {
      return hash(secret, bits[0]) === bits[1];
    })) return true;
  }
  return false;
}

function productionDemoOwnerRefusal() {
  if (process.env.IRX_ENV !== "production") return null;
  if (!usesDemoOwnerPassword()) return null;
  return { ok: false, created: false, code: "owner_demo_credential",
    error: "the synthetic local-demo owner password cannot be used in production" };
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

async function attach(connection, options) {
  const opts = options && typeof options === "object" ? options : {};
  pool = connection || null;
  loaded = { accounts: false, sessions: false };
  if (pool) {
    try {
      await load();
    } catch (err) {
      console.error("[irx] accounts could not be loaded:", err.message);
    }
  }
  if (opts.vault === false) return;
  /* The MFA vault is attached to the same connection and the legacy secrets are
     migrated before any account is served: the marker is written only after
     every record is encrypted and verified. A failure leaves the vault closed
     (503 for the acts that need a secret), never a silent plaintext fallback.
     A maintenance command that must not rewrite account records can skip the
     migration with `{ migrateVault: false }`; it still gets the vault attached
     so sealing and opening stay the same rules. */
  try {
    await vault.attach(pool);
  } catch (err) {
    console.error("[irx] the MFA vault could not be attached:", (err && err.message) || err);
  }
  if (opts.migrateVault === false) return;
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
    profile: Object.assign({}, record.profile || {}),
    language: (record.profile && record.profile.language) || "",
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
  const cleanedProfile = members.cleanIndividualProfile(input, { fullName: name });
  if (!cleanedProfile.ok) return { ok: false, status: 400, error: cleanedProfile.error };
  if (!cleanedProfile.profile.fullName) cleanedProfile.profile.fullName = name;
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
    /* The international individual profile: generic country/address/phone/language
       fields, never an Iran-only form; kept on the account record itself. */
    profile: cleanedProfile.profile,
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
    lockedUntil: 0,
    credVersion: 0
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
  /* The invited member may complete the profile while activating the account;
     the existing profile (if the invite carried one) is merged, never replaced. */
  const completedProfile = members.cleanIndividualProfile(body, record.profile || {});
  if (!completedProfile.ok) {
    return { ok: false, status: 400, error: completedProfile.error };
  }
  if (!completedProfile.profile.fullName) completedProfile.profile.fullName = record.name;
  record.profile = completedProfile.profile;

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

/* The password, then the account's own code when it has one. Ten wrong passwords
   lock the account for fifteen minutes whatever address they come from. The env
   OWNER_MFA_SECRET is not consulted here; the record's own secret is the factor. */
async function verifyOrRefuse(record, body, wrongMessage) {
  if (Number(record.lockedUntil || 0) > nowMs()) {
    return { ok: false, status: 429,
      error: "this account is locked for a few minutes after too many attempts" };
  }
  if (!record.hash || !record.salt || !same(hash(body.password, record.salt), record.hash)) {
    record.tries = Number(record.tries || 0) + 1;
    if (record.tries >= LOCK_TRIES) {
      record.lockedUntil = nowMs() + LOCK_MINUTES * 60 * 1000;
      record.tries = 0;
    }
    await save(record);
    return { ok: false, status: 401, error: wrongMessage || "wrong address or password" };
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
    const scope = record.id === OWNER_ID ? "owner" : "acc:" + record.id;
    const checked = await mfa.verifyStored(plainSecret, body.code, nowMs(), scope);
    if (!checked.ok) {
      return { ok: false, status: 401, mfa: true, error: checked.error };
    }
  }
  record.tries = 0;
  record.lockedUntil = 0;
  record.lastAt = nowMs();
  await save(record);
  return { ok: true, account: record, mfa: Boolean(record.mfaSecret) };
}

async function signin(input) {
  const body = input && typeof input === "object" ? input : {};
  const record = await byEmail(body.email);
  if (!record) return { ok: false, status: 401, error: "wrong address or password" };
  if (!record.active) {
    return { ok: false, status: 403,
      error: record.invite ? "this invitation has not been accepted yet" : "this account is suspended" };
  }
  return verifyOrRefuse(record, body, "wrong address or password");
}

/* The owner's own sign-in, always against the active USR-OWNER account. */
async function signinOwner(input) {
  const body = input && typeof input === "object" ? input : {};
  const record = await find(OWNER_ID);
  if (!record) {
    return { ok: false, status: 403, code: "owner_missing",
      error: "the owner account is not present; run the controlled recovery command" };
  }
  if (record.invite) {
    return { ok: false, status: 403, code: "owner_pending",
      error: "the owner account is not active yet; run the controlled recovery command" };
  }
  if (!record.active) {
    return { ok: false, status: 403, code: "owner_inactive",
      error: "the owner account is suspended" };
  }
  if (record.role !== "owner") {
    return { ok: false, status: 403, code: "owner_role_changed",
      error: "the owner account no longer holds the owner role" };
  }
  return verifyOrRefuse(record, body, "wrong password");
}

/* Once, at first start-up: reads the key-card owner credentials, hashes the
   password and writes the one USR-OWNER record. It never overwrites a record that
   exists and never re-creates one after the install has been initialised; that
   second case is the controlled recovery command's job. The env MFA secret is
   used at most at this first creation; moving it into an existing account later is
   the explicit one-time transfer command. */
async function seedOwner() {
  await load("sessions");
  const existing = accounts.get(OWNER_ID) || null;
  if (existing) {
    await markOwnerInitialized();
    return { ok: true, created: false, account: view(existing) };
  }
  if (await ownerInitialized()) {
    return { ok: false, created: false,
      error: "the owner account is missing; run the controlled recovery command" };
  }
  if (String(process.env.OWNER_PASSWORD || "").length === 0 &&
      String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") < 1) {
    return { ok: false, created: false, error: "no owner password is set" };
  }
  const demoRefusal = productionDemoOwnerRefusal();
  if (demoRefusal) return demoRefusal;
  const email = normalEmail(process.env.OWNER_EMAIL || "owner@irx.trade");
  const duplicate = await byEmail(email);
  if (duplicate && duplicate.id !== OWNER_ID) {
    return { ok: false, created: false,
      error: "the owner email belongs to another account: " + duplicate.id };
  }
  const envSecret = envMfaSecret();
  if (!envSecret && ownerMfaRequired()) {
    return { ok: false, created: false, code: "owner_mfa_required",
      error: "OWNER_MFA_SECRET is required to create the owner account unless " +
        "OWNER_ALLOW_NO_MFA=1 is explicitly set (owner MFA is optional under OD-29-05)" };
  }
  if (envSecret && !validMfaSecret(envSecret)) {
    return { ok: false, created: false, code: "owner_mfa_invalid",
      error: "OWNER_MFA_SECRET is not a valid base32 secret (at least ten bytes)" };
  }
  /* Every validation above runs before the vault is written, and the account and
     the initialized marker are saved only after the secret is sealed: a missing
     key, an invalid secret or a seal failure leaves no partial owner and no marker. */
  let sealedSecret = "";
  if (envSecret) {
    try {
      sealedSecret = await vault.seal(OWNER_ID, envSecret);
    } catch (err) {
      return { ok: false, created: false, status: 503, code: "mfa_key_unavailable",
        error: "the owner MFA secret could not be encrypted: the vault key is missing or invalid" };
    }
  }
  const saltText = String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0
    ? String(process.env.OWNER_PASSWORD_HASH).split(":")[0]
    : crypto.randomBytes(16).toString("hex");
  const digest = String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0
    ? String(process.env.OWNER_PASSWORD_HASH).split(":")[1]
    : hash(process.env.OWNER_PASSWORD, saltText);
  const at = nowMs();
  const record = {
    id: OWNER_ID,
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
    lockedUntil: 0,
    credVersion: 0
  };
  await save(record);
  await markOwnerInitialized();
  return { ok: true, created: true, account: view(record) };
}

async function setRole(id, role, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (rbac.NAMES.indexOf(String(role || "")) === -1) {
    return { ok: false, error: "the role must be one of: " + rbac.NAMES.join(", ") };
  }
  if (record.id === OWNER_ID && String(role) !== "owner") {
    return { ok: false, error: "the primary owner account keeps the owner role" };
  }
  if (record.role === role) return { ok: true, account: view(record) };
  if (record.role === "owner" && role !== "owner") {
    const owners = Array.from(accounts.values()).filter(function (one) {
      return one.role === "owner" && one.active && one.id !== record.id;
    });
    if (!owners.length) return { ok: false, error: "the last active owner cannot lose the owner role" };
  }
  if (rbac.needsSecondFactor(role) && !record.mfaSecret) {
    return { ok: false, error: "that role needs a second factor: enrol one before giving it" };
  }
  const before = record.role;
  record.role = role;
  bumpCredential(record);
  await save(record);
  const ended = await revokeAll(record.id);
  return { ok: true, account: view(record), sessionsEnded: (ended && ended.ended ? ended.ended.length : 0),
    audit: [{ action: "account.role", recordTable: "accounts", recordId: record.id,
      before: { role: before }, after: { role: role }, note: "by " + (cleanText(by, 80) || "owner") }] };
}

async function setActive(id, active, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (!record.invite && record.role === "owner" && !active) {
    /* The last owner cannot be switched off: an install with no owner can only be
       reopened by its recovery command, which is not something a page should cause. */
    const owners = Array.from(accounts.values()).filter(function (one) {
      return one.role === "owner" && one.active && one.id !== record.id;
    });
    if (!owners.length) return { ok: false, error: "the last active owner cannot be suspended" };
  }
  const changed = Boolean(record.active) !== Boolean(active);
  record.active = Boolean(active);
  if (changed) bumpCredential(record);
  await save(record);
  if (changed) await revokeAll(record.id);
  return { ok: true, account: view(record),
    audit: [{ action: active ? "account.activate" : "account.suspend",
      recordTable: "accounts", recordId: record.id, after: { active: Boolean(active) },
      note: "by " + (cleanText(by, 80) || "owner") }] };
}

async function remove(id, by) {
  const record = await find(id);
  if (!record) return { ok: false, error: "unknown account" };
  if (record.id === OWNER_ID) {
    return { ok: false, error: "the primary owner account cannot be removed; suspend it or use the recovery command" };
  }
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
  bumpCredential(record);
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
  bumpCredential(record);
  await save(record);
  const ended = await revokeAll(record.id);
  return { ok: true, account: view(record), sessionsEnded: (ended && ended.ended ? ended.ended.length : 0),
    audit: [{ action: "account.mfa", recordTable: "accounts", recordId: record.id,
      after: { mfa: true }, note: "a second factor was proved and set; its sessions were ended" }] };
}

/* A member completes or updates their own international profile after sign-in,
   or an authorized manager updates it through the account route. The account's
   authentication, role and company links are unchanged: this writes only the
   profile fields and the display name. */
async function updateProfile(id, input, actor) {
  const record = await find(id);
  if (!record) return { ok: false, status: 404, error: "unknown account" };
  const body = input && typeof input === "object" ? input : {};
  const nested = body.profile && typeof body.profile === "object" ? body.profile : {};
  const wantedName = cleanText(hasOwn(body, "name") ? body.name
    : (hasOwn(nested, "fullName") ? nested.fullName : record.name), 80);
  if (wantedName.length < 2) return { ok: false, status: 400, error: "a name is required" };
  const cleaned = members.cleanIndividualProfile(body, record.profile || {});
  if (!cleaned.ok) return { ok: false, status: 400, error: cleaned.error };
  cleaned.profile.fullName = wantedName;
  record.name = wantedName;
  record.profile = cleaned.profile;
  await save(record);
  const by = cleanText(actor && actor.id, 80) || "owner";
  return { ok: true, account: view(record),
    audit: [{ action: "account.profile", recordTable: "accounts", recordId: record.id,
      after: { country: record.profile.country || "", language: record.profile.language || "",
        fullName: record.name }, note: "profile updated by " + by }] };
}

function hasOwn(object, key) {
  return Boolean(object && Object.prototype.hasOwnProperty.call(object, key));
}

/* ---- sessions ---- */

function sessionHours() {
  const wanted = Number(process.env.SESSION_HOURS);
  if (!isFinite(wanted) || wanted <= 0) return 720;
  return Math.min(Math.max(Math.round(wanted), 1), 720);
}

async function sessionStart(input) {
  const body = input && typeof input === "object" ? input : {};
  const uid = cleanText(body.uid, 60) || OWNER_ID;
  const account = await find(uid);
  if (!account || !account.active || account.invite) return null;
  if (uid === OWNER_ID && account.role !== "owner") return null;
  const at = nowMs();
  const record = {
    id: "SES-" + crypto.randomBytes(9).toString("hex"),
    uid: account.id,
    role: account.role,
    credVersion: Number(account.credVersion || 0),
    /* The supplier (or customer) the session acts for: a scoped read compares every
       row with it in server/scope.js, and the cookie never carries it. */
    supplierId: cleanText(account.supplierId, 80),
    /* The buyer or supplier company this account acts for; the session keeps it so
       a page can say which company is signed in without carrying the id in a cookie. */
    partyId: cleanText(account.partyId, 80),
    /* The supplier file the session reads and answers; the cookie never carries
       it, and the session record is the one source of it. */
    intakeId: cleanText(account.intakeId, 80),
    repId: cleanText(account.repId, 80),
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
   open, and is the account behind it still active with the same role and credential
   version? A suspension, role change, password change or MFA change raises the
   account's version and ends its sessions; either way the old cookie is refused. */
function sessionAccountValid(record) {
  const account = accounts.get(String(record.uid || ""));
  if (!account || !account.active || account.invite) return false;
  if (String(account.role || "") !== String(record.role || "")) return false;
  if (record.uid === OWNER_ID && account.role !== "owner") return false;
  if (Number(record.credVersion || 0) !== Number(account.credVersion || 0)) return false;
  return true;
}

function live(id) {
  const record = sessions.get(String(id || ""));
  if (!record || record.ended) return null;
  if (Number(record.at || 0) + sessionHours() * 3600 * 1000 < nowMs()) return null;
  if (!sessionAccountValid(record)) return null;
  return record;
}

/* A session this process has not seen yet may still be open: it was started before a
   restart, or by another instance of the same preview. Before a cookie is judged, its
   one record is read from the database, so a Run or a second instance does not sign
   the account out. The account row is read with it: active, same role, same
   credential version and for USR-OWNER the owner role. */
async function refresh(id) {
  const key = String(id || "");
  if (!key) return;
  if (!pool) {
    if (sessions.has(key) && !live(key)) sessions.delete(key);
    return;
  }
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
    if (!account || !account.active || account.invite || account.role !== record.role ||
        (record.uid === OWNER_ID && account.role !== "owner") ||
        Number(record.credVersion || 0) !== Number(account.credVersion || 0)) {
      sessions.delete(key);
      return;
    }
    accounts.set(account.id, account);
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
  ownerInitMemory = false;
  vault.forget();
}

/* Every open session of every account is ended and written back as ended. This is
   the durable one-time cutover revocation: even the previous release of the code,
   which knows nothing of credential versions, reads these rows as closed. */
async function revokeAllSessions() {
  if (pool) {
    const rows = await db.readMeta(pool, SESSION);
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id && !record.ended) sessions.set(record.id, record);
      } catch (err) { /* a malformed row is not a session to revoke */ }
    });
  }
  const ended = [];
  for (const record of sessions.values()) {
    if (record.ended) continue;
    record.ended = true;
    ended.push(record.id);
    if (pool) await db.writeMeta(pool, SESSION + record.id, JSON.stringify(record));
  }
  return { ok: true, ended: ended };
}

/* ---- the primary-owner backup guard ----
   The backup route asks these before a file is read: the session's account is the
   active USR-OWNER primary owner; the account has its own second factor; and the
   password and a fresh code are checked for this one download. The env owner
   credentials are not a fallback here. Nothing returns a secret value. */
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
  if (record.id !== OWNER_ID || record.role !== "owner") {
    return { ok: false, status: 403, code: "backup_owner_only",
      error: "the backup is downloaded only by the primary owner account" };
  }
  return { ok: true, record: record };
}

function backupMfaConfigured(record) {
  return Boolean(record && record.mfaSecret);
}

async function backupReauthAccount(record, password, code) {
  if (!record || !record.hash || !record.salt ||
      !same(hash(password, record.salt), record.hash)) {
    return { ok: false, matched: false };
  }
  if (!record.mfaSecret) {
    return { ok: false, matched: true, status: 403, code: "backup_mfa_setup",
      error: "the owner account has no second factor set" };
  }
  let plain = "";
  try {
    plain = await vault.open(record.id, record.mfaSecret);
  } catch (err) {
    const reason = err && err.reason ? String(err.reason) : "unavailable";
    console.error("[irx] MFA secret could not be opened for the backup check: " + reason);
    return { ok: false, matched: true, status: 503, code: "mfa_key_unavailable",
      error: "the MFA secret cannot be read: the vault key is missing or invalid" };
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

/* ---- controlled owner recovery and one-time env-MFA transfer ---- */

function envPasswordParts() {
  if (productionDemoOwnerRefusal()) return null;
  const rawHash = String(process.env.OWNER_PASSWORD_HASH || "");
  if (rawHash.indexOf(":") > 0) {
    const bits = rawHash.split(":");
    return { salt: bits[0], hash: bits[1] };
  }
  const raw = String(process.env.OWNER_PASSWORD || "");
  if (!raw) return null;
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt: salt, hash: hash(raw, salt) };
}

function envPasswordConfigured() {
  return Boolean(String(process.env.OWNER_PASSWORD || "").length ||
    String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0);
}

function envMfaSecret() {
  return cleanText(process.env.OWNER_MFA_SECRET, 80).toUpperCase();
}

/* The Owner rejected owner MFA as current policy (OD-29-05). Production keeps
   the second factor required by default for safety, and an explicit
   OWNER_ALLOW_NO_MFA=1 allows the owner to create/recover without it. An
   existing enrolled secret is still verified on sign-in. */
function ownerMfaPolicy() {
  const production = process.env.IRX_ENV === "production";
  const allowNoMfa = process.env.OWNER_ALLOW_NO_MFA === "1";
  return { production: production, allowNoMfa: allowNoMfa, required: !allowNoMfa };
}

function ownerMfaRequired() {
  return ownerMfaPolicy().required;
}

function validMfaSecret(secret) {
  const value = cleanText(secret, 80).toUpperCase();
  return Boolean(value && mfa.code(value, 0));
}

async function sealOwnerMfa(secret) {
  const value = cleanText(secret, 80).toUpperCase();
  if (!value) {
    return { ok: false, code: "owner_mfa_required",
      error: "OWNER_MFA_SECRET is not set for the owner second factor" };
  }
  if (!validMfaSecret(value)) {
    return { ok: false, code: "owner_mfa_invalid",
      error: "OWNER_MFA_SECRET is not a valid base32 secret (at least ten bytes)" };
  }
  try {
    return { ok: true, sealed: await vault.seal(OWNER_ID, value) };
  } catch (err) {
    return { ok: false, status: 503, code: "mfa_key_unavailable",
      error: "the owner MFA secret could not be encrypted: the vault key is missing or invalid" };
  }
}

async function storedOwnerMfaProblem(record) {
  const stored = String((record && record.mfaSecret) || "");
  if (!stored) {
    return { ok: false, missing: true, code: "owner_mfa_required",
      error: "OWNER_MFA_SECRET is required to recover the owner account unless " +
        "OWNER_ALLOW_NO_MFA=1 is explicitly set (owner MFA is optional under OD-29-05)" };
  }
  let plain = stored;
  if (stored.indexOf("enc:") === 0) {
    try {
      plain = await vault.open(OWNER_ID, stored);
    } catch (err) {
      return { ok: false, status: 503, code: "mfa_key_unavailable",
        error: "the existing owner MFA secret cannot be read: the vault key is missing or invalid" };
    }
  }
  if (!validMfaSecret(plain)) {
    return { ok: false, code: "owner_mfa_invalid",
      error: "the existing owner MFA secret is not a valid base32 secret" };
  }
  return { ok: true };
}

async function ownerAudit(action, note) {
  const line = { actor: "operator", role: "system", action: action, source: "recovery",
    result: "ok", recordTable: "accounts", recordId: OWNER_ID, note: note };
  if (!pool) return { ok: true, recorded: false, line: line };
  try {
    const written = await db.writeAudit(pool, [line]);
    if (!written) {
      console.error("[irx] owner recovery audit line was not written");
      return { ok: false, recorded: false, line: line,
        error: "the audit line could not be written" };
    }
    return { ok: true, recorded: true, line: line };
  } catch (err) {
    console.error("[irx] owner recovery audit line was not written:", err.message);
    return { ok: false, recorded: false, line: line,
      error: "the audit line could not be written to the database" };
  }
}

/* Read-only status for preflight: no password, no hash and no secret is returned. */
async function ownerStatus() {
  await load("sessions");
  const record = accounts.get(OWNER_ID) || null;
  let mfaReadable = null;
  let mfaReason = "";
  if (record && record.mfaSecret) {
    try {
      await vault.open(record.id, record.mfaSecret);
      mfaReadable = true;
    } catch (err) {
      mfaReadable = false;
      mfaReason = String((err && (err.reason || err.code || err.message)) || "unavailable");
    }
  }
  return {
    ok: Boolean(record),
    storage: mode(),
    initialized: await ownerInitialized(),
    owner: record ? {
      id: record.id,
      name: record.name || "",
      email: record.email || "",
      role: record.role || "",
      active: Boolean(record.active),
      pending: Boolean(record.invite),
      hasPassword: Boolean(record.salt && record.hash),
      hasMfa: Boolean(record.mfaSecret),
      mfaReadable: mfaReadable,
      mfaReason: mfaReason,
      credentialVersion: Number(record.credVersion || 0)
    } : null,
    env: {
      passwordConfigured: envPasswordConfigured(),
      mfaConfigured: Boolean(envMfaSecret())
    }
  };
}

/* The controlled server-side recovery: restores USR-OWNER as the active primary
   owner, optionally resets its password and/or MFA from the env key-card values,
   ends every session of the owner and writes an audit line. It creates no session,
   returns no token and is never reachable through HTTP. Production never creates
   or recovers the owner without a valid, sealed second factor; every check and the
   seal run before any record, marker or session is changed. */
async function recoverOwner(input) {
  const opts = input && typeof input === "object" ? input : {};
  if (!opts.confirm) return { ok: false, error: "confirmation is required" };
  const demoRefusal = productionDemoOwnerRefusal();
  if (demoRefusal) return demoRefusal;
  await load("sessions");
  const existing = accounts.get(OWNER_ID) || null;
  let record = null;
  let created = false;
  const parts = envPasswordParts();
  const envSecret = envMfaSecret();
  if (!existing) {
    if (!parts) return { ok: false, error: "no owner password is set for recovery" };
    const duplicate = await byEmail(normalEmail(process.env.OWNER_EMAIL || "owner@irx.trade"));
    if (duplicate && duplicate.id !== OWNER_ID) {
      return { ok: false, error: "the owner email belongs to another account: " + duplicate.id };
    }
    let sealed = "";
    let mfaMode = "none";
    if (opts.clearMfa) mfaMode = "clear";
    else if (opts.resetMfa || opts.seedMfa || envSecret) mfaMode = "set";
    else if (ownerMfaRequired()) mfaMode = "set";
    if (mfaMode === "set") {
      const sealedMfa = await sealOwnerMfa(envSecret);
      if (!sealedMfa.ok) return sealedMfa;
      sealed = sealedMfa.sealed;
    } else if (mfaMode === "clear" || mfaMode === "none") {
      if (ownerMfaRequired()) {
        return { ok: false, code: "owner_mfa_required",
          error: "OWNER_MFA_SECRET is required to create the owner account unless " +
            "OWNER_ALLOW_NO_MFA=1 is explicitly set (owner MFA is optional under OD-29-05)" };
      }
    }
    const at = nowMs();
    const staged = {
      id: OWNER_ID,
      name: cleanText(process.env.OWNER_NAME || "Behzad Nikmanesh", 80),
      email: normalEmail(process.env.OWNER_EMAIL || "owner@irx.trade"),
      role: "owner",
      active: true,
      created: at,
      createdBy: "recovery",
      salt: parts.salt,
      hash: parts.hash,
      mfaSecret: sealed,
      supplierId: "SUP-ALL",
      partyId: "",
      intakeId: "",
      repId: "",
      invite: null,
      mustChange: false,
      lastAt: 0,
      tries: 0,
      lockedUntil: 0,
      credVersion: 0
    };
    await save(staged);
    record = staged;
    created = true;
  } else {
    const staged = Object.assign({}, existing);
    if (opts.resetPassword) {
      if (!parts) return { ok: false, error: "no owner password is set for the password reset" };
      staged.salt = parts.salt;
      staged.hash = parts.hash;
      staged.mustChange = false;
    }
    if (!staged.salt || !staged.hash) {
      if (!parts) {
        return { ok: false, error: "the owner account has no password and no env password is set" };
      }
      staged.salt = parts.salt;
      staged.hash = parts.hash;
    }
    const hasExistingMfa = Boolean(existing.mfaSecret);
    let mfaMode = "";
    if (opts.clearMfa) mfaMode = "clear";
    else if (opts.resetMfa) mfaMode = "set";
    else if (!hasExistingMfa && envSecret) mfaMode = "set";
    else if (hasExistingMfa) mfaMode = "keep";
    else mfaMode = ownerMfaRequired() ? "set" : "none";
    if (mfaMode === "set") {
      const sealedMfa = await sealOwnerMfa(envSecret);
      if (!sealedMfa.ok) return sealedMfa;
      staged.mfaSecret = sealedMfa.sealed;
    } else if (mfaMode === "clear") {
      if (ownerMfaRequired()) {
        return { ok: false, code: "owner_mfa_required",
          error: "production recovery cannot clear the owner second factor" };
      }
      staged.mfaSecret = "";
    } else if (mfaMode === "keep") {
      const mfaProblem = await storedOwnerMfaProblem(existing);
      if (!mfaProblem.ok) return mfaProblem;
    } else {
      if (ownerMfaRequired()) {
        return { ok: false, code: "owner_mfa_required",
          error: "OWNER_MFA_SECRET is required to recover the owner account in production" };
      }
      staged.mfaSecret = "";
    }
    if (staged.invite) staged.invite = null;
    staged.role = "owner";
    staged.active = true;
    staged.tries = 0;
    staged.lockedUntil = 0;
    bumpCredential(staged);
    await save(staged);
    record = staged;
  }
  await markOwnerInitialized();
  const ended = await revokeAll(OWNER_ID);
  const audit = await ownerAudit("owner.recover",
    "the primary owner account was restored by the controlled recovery command" +
    (created ? " (created)" : ""));
  const result = { ok: audit.ok, created: created, account: view(record),
    auditRecorded: audit.recorded,
    sessionsEnded: (ended && ended.ended ? ended.ended.length : 0),
    audit: [audit.line] };
  if (!audit.ok) {
    result.code = "audit_not_recorded";
    result.error = "the owner account was restored but the audit line was not recorded: " +
      (audit.error || "the audit table could not be written");
  }
  return result;
}

/* Move the env owner MFA secret into the existing owner account once. It refuses
   to overwrite an account that already has a second factor, writes a sealed value
   only, ends the owner's sessions and records the event. No startup path calls it. */
async function transferOwnerMfa(input) {
  const opts = input && typeof input === "object" ? input : {};
  if (!opts.confirm) return { ok: false, error: "confirmation is required" };
  await load("sessions");
  const record = accounts.get(OWNER_ID) || null;
  if (!record) {
    return { ok: false, status: 404, code: "owner_missing",
      error: "the owner account is not present on this server" };
  }
  if (record.mfaSecret) {
    return { ok: true, transferred: false, already: true, account: view(record) };
  }
  const secret = envMfaSecret();
  const sealedMfa = await sealOwnerMfa(secret);
  if (!sealedMfa.ok) return sealedMfa;
  const staged = Object.assign({}, record);
  staged.mfaSecret = sealedMfa.sealed;
  bumpCredential(staged);
  await save(staged);
  const ended = await revokeAll(OWNER_ID);
  const audit = await ownerAudit("owner.mfa.transfer",
    "the env owner MFA secret was sealed into the owner account once");
  const result = { ok: audit.ok, transferred: true, account: view(staged),
    auditRecorded: audit.recorded,
    sessionsEnded: (ended && ended.ended ? ended.ended.length : 0),
    audit: [audit.line] };
  if (!audit.ok) {
    result.code = "audit_not_recorded";
    result.error = "the MFA secret was transferred but the audit line was not recorded: " +
      (audit.error || "the audit table could not be written");
  }
  return result;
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
  signinOwner: signinOwner,
  ownerPresentSync: ownerPresentSync,
  ownerMfaConfiguredSync: ownerMfaConfiguredSync,
  ownerRecordSync: ownerRecordSync,
  accountSync: accountSync,
  anyAccountSync: anyAccountSync,
  ownerAuthoritySync: ownerAuthoritySync,
  ownerMfaPolicy: ownerMfaPolicy,
  ownerStatus: ownerStatus,
  recoverOwner: recoverOwner,
  transferOwnerMfa: transferOwnerMfa,
  revokeAllSessions: revokeAllSessions,
  setRole: setRole,
  setActive: setActive,
  remove: remove,
  changePassword: changePassword,
  updateProfile: updateProfile,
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
  OWNER_ID: OWNER_ID,
  MIN_PASSWORD: MIN_PASSWORD,
  INVITE_HOURS: INVITE_HOURS
};
