/* IRX — the vault of the second-factor secrets (owner decision 01).

   Every TOTP secret an account keeps is encrypted before it reaches the database
   or a backup, with AES-256-GCM under a data encryption key (DEK) of its own.
   The DEK is random, one per install, and is itself stored only wrapped with
   AES-256-GCM under the key encryption key (KEK) that lives in the key card,
   outside the database and outside every backup file:

   - IRX_MFA_KEY       the current KEK: 64 hex characters or standard padded
                       Base64 of 32 bytes; anything else is refused;
   - IRX_MFA_KEY_PREV  the previous KEK, set only during a rotation window.

   A secret is stored as `enc:v1:<dekId>:<iv>:<tag>:<ciphertext>` (base64url
   parts), with the account id bound into the authenticated data, so a copy of
   one account's ciphertext cannot be moved to another account. The wrapped DEK
   and the state marker live in the `meta` table (`irx:mfa:dek`, `irx:mfa:state`);
   the marker carries an HMAC-SHA256 made with a key derived by HKDF from the
   KEK, a key different from the one that wraps the DEK.

   Closed by default: a missing or invalid key never falls back to plaintext
   when encrypted data or a marker is present. Legacy plaintext secrets are
   readable without a key only before any vault record exists, and only with a
   warning; new secrets are written only encrypted and need a valid key. The
   migration is idempotent, verifies every record before the marker is written,
   and rewrites no old backup row: a remaining plaintext copy is reported and
   refuses a new backup until it is resolved. */

const crypto = require("crypto");
const db = require("./db.js");
const localdemo = require("./localdemo.js");

const PREFIX = "enc:v1:";
const META_DEK = "irx:mfa:dek";
const META_STATE = "irx:mfa:state";
const ACCOUNT = "irx:account:";
const HKDF_SALT = Buffer.from("irx-mfa-vault-v1", "utf8");
const INFO_WRAP = Buffer.from("dek-wrap", "utf8");
const INFO_MAC = Buffer.from("state-mac", "utf8");
const ENC_RE = /^enc:v1:([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)$/;

function vaultError(reason, message) {
  const err = new Error(message || "the MFA vault key is unavailable");
  err.name = "VaultError";
  err.code = "mfa_key_unavailable";
  err.reason = reason || "unavailable";
  err.status = 503;
  err.vault = true;
  return err;
}

function normalizeError(err) {
  if (err && err.vault) return err;
  return vaultError("unavailable", "the MFA vault could not be read or written");
}

function parseKey(text, label) {
  const value = String(text === undefined || text === null ? "" : text).trim();
  if (!value) return null;
  if (process.env.IRX_ENV === "production" && localdemo.isDemoSecret(value)) {
    throw vaultError("invalid_key", label +
      " is the synthetic local-demo key and cannot be used in production");
  }
  let key = null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    key = Buffer.from(value, "hex");
  } else if (/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    const decoded = Buffer.from(value, "base64");
    if (decoded.length === 32 && decoded.toString("base64") === value) key = decoded;
  }
  if (!key || key.length !== 32) {
    throw vaultError("invalid_key", label +
      " must be 64 hex characters or standard padded Base64 of 32 bytes");
  }
  const keyId = crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
  return {
    raw: key,
    keyId: keyId,
    wrapKey: Buffer.from(crypto.hkdfSync("sha256", key, HKDF_SALT, INFO_WRAP, 32)),
    macKey: Buffer.from(crypto.hkdfSync("sha256", key, HKDF_SALT, INFO_MAC, 32))
  };
}

function envKeys() {
  const out = { current: null, previous: null, error: null };
  const rawCurrent = String(process.env.IRX_MFA_KEY || "").trim();
  const rawPrevious = String(process.env.IRX_MFA_KEY_PREV || "").trim();
  try { out.current = parseKey(rawCurrent, "IRX_MFA_KEY"); }
  catch (err) { out.error = err; }
  try { out.previous = rawPrevious ? parseKey(rawPrevious, "IRX_MFA_KEY_PREV") : null; }
  catch (err) { if (!out.error) out.error = err; }
  return out;
}

function sameText(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length || !a.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function b64url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

function fromB64url(text) {
  return Buffer.from(String(text || ""), "base64url");
}

function sealGcm(key, aad, plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(plaintext, "utf8")), cipher.final()]);
  return { iv: iv, tag: cipher.getAuthTag(), ciphertext: ciphertext };
}

function openGcm(key, aad, iv, tag, ciphertext) {
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch (err) {
    return null;
  }
}

function wrapDek(rawDek, key, dekId) {
  const made = sealGcm(key.wrapKey, "irx:mfa:dek:v1:" + key.keyId, rawDek.toString("hex"));
  return {
    v: 1,
    dekId: dekId,
    keyId: key.keyId,
    iv: b64url(made.iv),
    tag: b64url(made.tag),
    wrapped: b64url(made.ciphertext)
  };
}

function unwrapDek(record, key) {
  if (!record || record.v !== 1 || record.keyId !== key.keyId) return null;
  const iv = fromB64url(record.iv);
  const tag = fromB64url(record.tag);
  const wrapped = fromB64url(record.wrapped);
  if (iv.length !== 12 || tag.length !== 16 || !wrapped.length) return null;
  const hex = openGcm(key.wrapKey, "irx:mfa:dek:v1:" + key.keyId, iv, tag, wrapped);
  if (!hex || !/^[0-9a-f]{64}$/.test(hex)) return null;
  return Buffer.from(hex, "hex");
}

function markerPayload(marker) {
  return JSON.stringify([
    Number(marker.v), String(marker.encryption), String(marker.keyId), String(marker.dekId),
    Number(marker.migratedAt) || 0, Number(marker.plaintextRemaining) || 0,
    Number(marker.oldBackupPlaintext) || 0
  ]);
}

function signMarker(marker, key) {
  return crypto.createHmac("sha256", key.macKey)
    .update("irx-mfa-state-v1|" + markerPayload(marker)).digest("hex");
}

function markerOk(marker, key) {
  if (!marker || marker.keyId !== key.keyId) return false;
  return sameText(marker.mac, signMarker(marker, key));
}

function buildMarker(key, dekId, migratedAt, oldBackupPlaintext) {
  const marker = {
    v: 1,
    encryption: "enc-v1",
    keyId: key.keyId,
    dekId: dekId,
    migratedAt: Number(migratedAt) || Date.now(),
    plaintextRemaining: 0,
    oldBackupPlaintext: Number(oldBackupPlaintext) || 0
  };
  marker.mac = signMarker(marker, key);
  return marker;
}

function validateMarkerShape(marker) {
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) {
    throw vaultError("inconsistent", "the MFA state marker is not a record");
  }
  if (Number(marker.v) !== 1 || marker.encryption !== "enc-v1" ||
      typeof marker.keyId !== "string" || typeof marker.dekId !== "string" ||
      typeof marker.mac !== "string" || !/^[0-9a-f]{64}$/.test(marker.mac)) {
    throw vaultError("inconsistent", "the MFA state marker has an unexpected shape");
  }
  if (!isFinite(Number(marker.migratedAt)) || Number(marker.plaintextRemaining) !== 0 ||
      !isFinite(Number(marker.oldBackupPlaintext)) || Number(marker.oldBackupPlaintext) < 0) {
    throw vaultError("inconsistent", "the MFA state marker says the migration is not complete");
  }
}

function validateDekShape(record) {
  if (!record || typeof record !== "object" || Array.isArray(record) ||
      Number(record.v) !== 1 || typeof record.dekId !== "string" || !record.dekId ||
      typeof record.keyId !== "string" || typeof record.iv !== "string" ||
      typeof record.tag !== "string" || typeof record.wrapped !== "string") {
    throw vaultError("inconsistent", "the MFA vault key record has an unexpected shape");
  }
  const iv = fromB64url(record.iv);
  const tag = fromB64url(record.tag);
  if (iv.length !== 12 || tag.length !== 16) {
    throw vaultError("inconsistent", "the MFA vault key record has an unexpected shape");
  }
}

function parseJsonRecord(text, key) {
  if (!text) return null;
  try {
    const parsed = JSON.parse(String(text));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed;
  } catch (err) {
    throw vaultError("inconsistent", key + " is not a readable record");
  }
}

function sealValue(st, accountId, plaintext) {
  if (!st.dek || !st.dekId) throw vaultError("inconsistent", "no MFA vault key is loaded");
  const aad = "irx:mfa:v1:" + st.dekId + ":" + String(accountId);
  const made = sealGcm(st.dek, aad, String(plaintext));
  return PREFIX + st.dekId + ":" + b64url(made.iv) + ":" + b64url(made.tag) + ":" +
    b64url(made.ciphertext);
}

function openValue(st, accountId, stored) {
  const match = ENC_RE.exec(String(stored || ""));
  if (!match) {
    throw vaultError("tampered", "an encrypted MFA secret has an unrecognised format");
  }
  if (!st.dek || match[1] !== st.dekId) {
    throw vaultError("inconsistent", "an encrypted MFA secret belongs to another vault key");
  }
  const iv = fromB64url(match[2]);
  const tag = fromB64url(match[3]);
  const ciphertext = fromB64url(match[4]);
  if (iv.length !== 12 || tag.length !== 16) {
    throw vaultError("tampered", "an encrypted MFA secret has an unrecognised format");
  }
  const aad = "irx:mfa:v1:" + st.dekId + ":" + String(accountId);
  const plain = openGcm(st.dek, aad, iv, tag, ciphertext);
  if (plain === null) {
    throw vaultError("tampered", "an MFA secret failed its integrity check");
  }
  return plain;
}

/* ---- the one attached state (the server process) and the records it holds ---- */

let attachedPool;
let memoryRecords = { };
let state = null;
const warnedLegacy = { };

function freshState(pool) {
  return {
    pool: pool || null,
    sig: null,
    prepared: false,
    preparing: null,
    ensuringDek: null,
    current: null,
    previous: null,
    cfgError: null,
    error: null,
    mode: "",
    dek: null,
    dekId: "",
    dekRecord: null,
    marker: null,
    markerRecord: null,
    oldBackupPlaintext: 0
  };
}

function resetMemory() {
  memoryRecords = { };
  memoryRecords[META_DEK] = null;
  memoryRecords[META_STATE] = null;
}

function configure(st) {
  const rawCurrent = String(process.env.IRX_MFA_KEY || "").trim();
  const rawPrevious = String(process.env.IRX_MFA_KEY_PREV || "").trim();
  const sig = rawCurrent + "\n" + rawPrevious;
  if (st.sig === sig) return false;
  st.sig = sig;
  st.current = null;
  st.previous = null;
  st.cfgError = null;
  try { st.current = parseKey(rawCurrent, "IRX_MFA_KEY"); }
  catch (err) { st.cfgError = err; }
  try { if (rawPrevious) st.previous = parseKey(rawPrevious, "IRX_MFA_KEY_PREV"); }
  catch (err) { if (!st.cfgError) st.cfgError = err; }
  st.prepared = false;
  st.error = null;
  st.mode = "";
  st.dek = null;
  st.dekId = "";
  st.dekRecord = null;
  st.marker = null;
  st.markerRecord = null;
  return true;
}

async function readStored(st, key) {
  if (st.pool) {
    const rows = await db.readMeta(st.pool, key);
    const found = rows.filter(function (row) { return row.key === key; })[0];
    return found ? String(found.value) : "";
  }
  return memoryRecords[key] ? String(memoryRecords[key]) : "";
}

async function writeStorage(st, changes) {
  const keys = Object.keys(changes || { });
  if (!st.pool) {
    keys.forEach(function (key) { memoryRecords[key] = changes[key]; });
    return;
  }
  if (typeof st.pool.connect !== "function") {
    for (const key of keys) await db.writeMeta(st.pool, key, changes[key]);
    return;
  }
  const client = await st.pool.connect();
  try {
    await client.query("begin");
    for (const key of keys) {
      await client.query(
        "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
        [key, String(changes[key])]
      );
    }
    await client.query("commit");
  } catch (err) {
    try { await client.query("rollback"); } catch (rollbackErr) {}
    throw err;
  } finally {
    client.release();
  }
}

async function auditEvent(st, entry) {
  if (!st.pool) return;
  try {
    await db.appendAudit(st.pool, [Object.assign({
      actor: "install", role: "system", source: "mfaVault", result: "ok",
      recordTable: "meta", recordId: META_STATE
    }, entry)]);
  } catch (err) {
    console.error("[irx] MFA vault audit line was not written: " + err.message);
  }
}

async function rotateToCurrent(st, dekRaw, dekId, oldMarker) {
  const key = st.current;
  const newDek = wrapDek(dekRaw, key, dekId);
  const newMarker = oldMarker
    ? buildMarker(key, dekId, oldMarker.migratedAt, oldMarker.oldBackupPlaintext)
    : null;
  const unwrapped = unwrapDek(newDek, key);
  if (!unwrapped || !unwrapped.equals(dekRaw)) {
    throw vaultError("tampered", "the rewrapped MFA vault key did not verify");
  }
  if (newMarker && !markerOk(newMarker, key)) {
    throw vaultError("tampered", "the rewritten MFA state marker did not verify");
  }
  const changes = { };
  changes[META_DEK] = JSON.stringify(newDek);
  if (newMarker) changes[META_STATE] = JSON.stringify(newMarker);
  await writeStorage(st, changes);
  const readDek = parseJsonRecord(await readStored(st, META_DEK), META_DEK);
  const back = unwrapDek(readDek, key);
  if (!back || !back.equals(dekRaw) || readDek.dekId !== dekId) {
    throw vaultError("unavailable", "the rewrapped MFA vault key did not read back");
  }
  if (oldMarker) {
    const readMarker = parseJsonRecord(await readStored(st, META_STATE), META_STATE);
    if (!readMarker || !markerOk(readMarker, key) || readMarker.dekId !== dekId) {
      throw vaultError("unavailable", "the rewritten MFA state marker did not read back");
    }
  }
  await auditEvent(st, { action: "mfa.kek.rotate",
    note: "the MFA vault DEK was rewrapped under the current key; the previous key is no longer needed" });
  console.log("[irx] MFA vault key rotated: the DEK was rewrapped under the current key");
  return { dekRecord: newDek, markerRecord: newMarker };
}

async function loadAndResolve(st) {
  const dekText = await readStored(st, META_DEK);
  const stateText = await readStored(st, META_STATE);
  const dekRecord = parseJsonRecord(dekText, META_DEK);
  const markerRecord = parseJsonRecord(stateText, META_STATE);
  st.dek = null;
  st.dekId = "";
  st.dekRecord = dekRecord;
  st.marker = markerRecord;
  st.markerRecord = markerRecord;
  if (st.cfgError) throw st.cfgError;
  const hasRecords = Boolean(dekRecord || markerRecord);
  if (!st.current) {
    if (hasRecords) {
      throw vaultError("missing_key",
        "IRX_MFA_KEY is not set while encrypted MFA secrets or vault records exist");
    }
    st.mode = "legacy";
    return;
  }
  if (!hasRecords) {
    st.mode = "ready";
    return;
  }
  if (markerRecord && !dekRecord) {
    throw vaultError("inconsistent", "the MFA state marker exists without the vault key record");
  }
  if (markerRecord) validateMarkerShape(markerRecord);
  if (dekRecord) validateDekShape(dekRecord);

  const candidates = [st.current];
  if (st.previous && st.previous.keyId !== st.current.keyId) candidates.push(st.previous);
  let chosen = null;
  let rawDek = null;
  for (const candidate of candidates) {
    const okMarker = markerRecord ? markerOk(markerRecord, candidate) : true;
    const unwrapped = dekRecord ? unwrapDek(dekRecord, candidate) : null;
    const okDek = dekRecord ? Boolean(unwrapped) : true;
    if (okMarker && okDek) {
      chosen = candidate;
      rawDek = unwrapped;
      break;
    }
  }
  if (!chosen) {
    if (markerRecord && markerRecord.keyId === st.current.keyId &&
        !markerOk(markerRecord, st.current)) {
      throw vaultError("tampered", "the MFA state marker failed its integrity check");
    }
    throw vaultError("wrong_key", "IRX_MFA_KEY does not match the stored MFA vault key");
  }
  if (markerRecord) {
    if (markerRecord.dekId !== dekRecord.dekId) {
      throw vaultError("inconsistent", "the MFA state marker names another vault key");
    }
  }
  if (chosen.keyId !== st.current.keyId) {
    const rotated = await rotateToCurrent(st, rawDek, dekRecord.dekId, markerRecord);
    st.dekRecord = rotated.dekRecord;
    st.markerRecord = rotated.markerRecord;
    st.marker = rotated.markerRecord;
    st.dek = rawDek;
    st.dekId = dekRecord.dekId;
    st.mode = "encrypted";
    return;
  }
  st.dek = rawDek;
  st.dekId = dekRecord ? dekRecord.dekId : "";
  st.mode = markerRecord ? "encrypted" : "partial";
}

async function prepareState(st) {
  configure(st);
  if (st.prepared) return;
  if (st.preparing) {
    await st.preparing;
    return;
  }
  st.preparing = (async function () {
    st.error = null;
    try {
      await loadAndResolve(st);
    } catch (err) {
      st.error = normalizeError(err);
    }
    st.prepared = true;
  })();
  try {
    await st.preparing;
  } finally {
    st.preparing = null;
  }
}

async function ensureGlobal() {
  if (!state) pageAttach(attachedPool === undefined ? null : attachedPool);
  configure(state);
  if (!state.prepared) await prepareState(state);
  return state;
}

function pageAttach(connection) {
  if (connection === undefined) connection = null;
  if (attachedPool !== connection) {
    attachedPool = connection;
    resetMemory();
  }
  state = freshState(connection);
}

async function attach(connection) {
  const pool = connection || null;
  pageAttach(pool);
  await prepareState(state);
  if (state.error) {
    console.error("[irx] MFA vault: " + state.error.message);
  }
  return describe();
}

function forget() {
  if (attachedPool) {
    state = freshState(attachedPool);
  } else {
    attachedPool = undefined;
    resetMemory();
    state = null;
  }
}

function fail(err) {
  if (!state) pageAttach(attachedPool === undefined ? null : attachedPool);
  state.error = normalizeError(err);
  state.prepared = true;
}

async function ensureDek(st) {
  if (st.dek) return;
  if (!st.current) {
    if (st.cfgError) throw st.cfgError;
    throw vaultError("missing_key", "IRX_MFA_KEY is not set: a new MFA secret cannot be stored in plaintext");
  }
  if (st.ensuringDek) {
    await st.ensuringDek;
    if (st.dek) return;
  }
  st.ensuringDek = (async function () {
    const raw = crypto.randomBytes(32);
    const dekId = "DEK-" + crypto.randomBytes(8).toString("hex");
    const record = wrapDek(raw, st.current, dekId);
    const unwrapped = unwrapDek(record, st.current);
    if (!unwrapped || !unwrapped.equals(raw)) {
      throw vaultError("unavailable", "the new MFA vault key did not verify");
    }
    await writeStorage(st, { [META_DEK]: JSON.stringify(record) });
    const read = parseJsonRecord(await readStored(st, META_DEK), META_DEK);
    const check = unwrapDek(read, st.current);
    if (!check || !check.equals(raw) || read.dekId !== dekId) {
      throw vaultError("unavailable", "the new MFA vault key did not read back");
    }
    st.dek = raw;
    st.dekId = dekId;
    st.dekRecord = record;
  })();
  try {
    await st.ensuringDek;
  } finally {
    st.ensuringDek = null;
  }
}

async function ensureMarker(st, oldBackupPlaintext) {
  if (st.marker) return;
  if (!st.current) {
    if (st.cfgError) throw st.cfgError;
    throw vaultError("missing_key", "IRX_MFA_KEY is not set");
  }
  await ensureDek(st);
  const marker = buildMarker(st.current, st.dekId, Date.now(), oldBackupPlaintext);
  if (!markerOk(marker, st.current)) {
    throw vaultError("unavailable", "the MFA state marker did not verify");
  }
  await writeStorage(st, { [META_STATE]: JSON.stringify(marker) });
  const back = parseJsonRecord(await readStored(st, META_STATE), META_STATE);
  if (!back || !markerOk(back, st.current) || back.dekId !== st.dekId) {
    throw vaultError("unavailable", "the MFA state marker did not read back");
  }
  st.marker = back;
  st.markerRecord = back;
}

function warnLegacyOnce(accountId) {
  const key = String(accountId || "account");
  if (warnedLegacy[key]) return;
  warnedLegacy[key] = true;
  console.warn("[irx] a legacy plaintext MFA secret was read because the vault has no key; " +
    "it stays plaintext until a valid IRX_MFA_KEY migrates it");
}

async function seal(accountId, plaintext) {
  const text = plaintext === undefined || plaintext === null ? "" : String(plaintext);
  if (!text) return "";
  if (!accountId) throw vaultError("inconsistent", "an account id is needed to encrypt a secret");
  const st = await ensureGlobal();
  if (st.error) throw st.error;
  if (!st.current) {
    throw vaultError("missing_key",
      "IRX_MFA_KEY is not set: a new MFA secret is stored only encrypted and needs the key");
  }
  await ensureDek(st);
  await ensureMarker(st, st.oldBackupPlaintext || 0);
  return sealValue(st, String(accountId), text);
}

async function open(accountId, stored) {
  if (stored === undefined || stored === null || stored === "") return "";
  if (typeof stored !== "string") {
    throw vaultError("inconsistent", "an MFA secret value is not text");
  }
  const st = await ensureGlobal();
  if (stored.indexOf("enc:") === 0) {
    if (st.error) throw st.error;
    if (!st.dek) {
      if (!st.current) {
        throw vaultError("missing_key", "IRX_MFA_KEY is not set while an encrypted MFA secret is stored");
      }
      throw vaultError("inconsistent", "an encrypted MFA secret exists without the vault key record");
    }
    return openValue(st, String(accountId), stored);
  }
  if (st.error) throw st.error;
  if (st.marker || st.dek || st.current) {
    throw vaultError("inconsistent", "a plaintext MFA secret is present after the migration marker");
  }
  warnLegacyOnce(accountId);
  return stored;
}

/* ---- finding a plaintext secret anywhere: nested objects, arrays and JSON text ---- */

function normalizedField(name) {
  return String(name || "").toLowerCase().replace(/[_\-\s]/g, "");
}

function isSecretField(name) {
  return /^(mfa|totp|otp)(secret|key)$/.test(normalizedField(name));
}

function isEnvelope(value) {
  return typeof value === "string" && value.indexOf(PREFIX) === 0 && ENC_RE.test(value);
}

function scanInto(value, where, out, depth) {
  if (depth > 10) return;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 1 &&
        ((trimmed[0] === "{" && trimmed.endsWith("}")) ||
         (trimmed[0] === "[" && trimmed.endsWith("]")))) {
      try { scanInto(JSON.parse(value), where, out, depth + 1); }
      catch (err) { /* ordinary text that happens to start with a brace */ }
    }
    return;
  }
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach(function (item, index) {
      scanInto(item, where + "[" + index + "]", out, depth + 1);
    });
    return;
  }
  Object.keys(value).forEach(function (key) {
    const child = value[key];
    const here = where ? where + "." + key : key;
    if (isSecretField(key)) {
      if (typeof child === "string") {
        const text = child.trim();
        if (!text) return;
        if (isEnvelope(child)) out.encrypted.push(here);
        else if (text.indexOf("enc:") === 0) out.malformed.push(here);
        else out.plaintext.push(here);
      } else if (child && typeof child === "object") {
        scanInto(child, here, out, depth + 1);
      }
      return;
    }
    scanInto(child, here, out, depth + 1);
  });
}

function scan(value) {
  const out = { plaintext: [], encrypted: [], malformed: [] };
  scanInto(value, "", out, 0);
  return out;
}

function hasPlaintextSecret(value) {
  return scan(value).plaintext.length > 0;
}

function encryptOrVerifyNested(st, node, binding, depth) {
  if (depth > 10 || !node) return 0;
  let changed = 0;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      const item = node[i];
      if (typeof item === "string") {
        const trimmed = item.trim();
        if (trimmed.length > 1 &&
            ((trimmed[0] === "{" && trimmed.endsWith("}")) ||
             (trimmed[0] === "[" && trimmed.endsWith("]")))) {
          try {
            const parsed = JSON.parse(item);
            const inside = encryptOrVerifyNested(st, parsed, binding, depth + 1);
            if (inside > 0) { node[i] = JSON.stringify(parsed); changed += inside; }
          } catch (err) { /* ordinary text */ }
        }
      } else if (item && typeof item === "object") {
        changed += encryptOrVerifyNested(st, item, binding, depth + 1);
      }
    }
    return changed;
  }
  if (typeof node !== "object") return 0;
  Object.keys(node).forEach(function (key) {
    const child = node[key];
    if (isSecretField(key) && typeof child === "string") {
      const text = child.trim();
      if (!text) return;
      if (child.indexOf("enc:v1:") === 0) {
        if (!ENC_RE.test(child)) {
          throw vaultError("tampered", "an encrypted MFA secret has an unrecognised format");
        }
        openValue(st, binding, child);
        return;
      }
      if (text.indexOf("enc:") === 0) {
        throw vaultError("tampered", "an encrypted MFA secret has an unrecognised format");
      }
      if (!st.dek) {
        throw vaultError("inconsistent", "a plaintext MFA secret exists without the vault key record");
      }
      const sealed = sealValue(st, binding, child);
      const back = openValue(st, binding, sealed);
      if (back !== child) {
        throw vaultError("unavailable", "an encrypted MFA secret did not verify");
      }
      node[key] = sealed;
      changed += 1;
      return;
    }
    if (child && typeof child === "object") {
      changed += encryptOrVerifyNested(st, child, binding, depth + 1);
    } else if (typeof child === "string" && !isSecretField(key)) {
      const trimmed = child.trim();
      if (trimmed.length > 1 &&
          ((trimmed[0] === "{" && trimmed.endsWith("}")) ||
           (trimmed[0] === "[" && trimmed.endsWith("]")))) {
        try {
          const parsed = JSON.parse(child);
          const inside = encryptOrVerifyNested(st, parsed, binding, depth + 1);
          if (inside > 0) { node[key] = JSON.stringify(parsed); changed += inside; }
        } catch (err) { /* ordinary text */ }
      }
    }
  });
  return changed;
}

function clearSecretsNested(node, depth) {
  if (depth > 10 || !node) return 0;
  let cleared = 0;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      const item = node[i];
      if (typeof item === "string") {
        const trimmed = item.trim();
        if (trimmed.length > 1 &&
            ((trimmed[0] === "{" && trimmed.endsWith("}")) ||
             (trimmed[0] === "[" && trimmed.endsWith("]")))) {
          try {
            const parsed = JSON.parse(item);
            const inside = clearSecretsNested(parsed, depth + 1);
            if (inside > 0) { node[i] = JSON.stringify(parsed); cleared += inside; }
          } catch (err) { /* ordinary text */ }
        }
      } else if (item && typeof item === "object") {
        cleared += clearSecretsNested(item, depth + 1);
      }
    }
    return cleared;
  }
  if (typeof node !== "object") return 0;
  Object.keys(node).forEach(function (key) {
    const child = node[key];
    if (isSecretField(key) && typeof child === "string") {
      if (child.trim()) { node[key] = ""; cleared += 1; }
      return;
    }
    if (child && typeof child === "object") {
      cleared += clearSecretsNested(child, depth + 1);
    } else if (typeof child === "string" && !isSecretField(key)) {
      const trimmed = child.trim();
      if (trimmed.length > 1 &&
          ((trimmed[0] === "{" && trimmed.endsWith("}")) ||
           (trimmed[0] === "[" && trimmed.endsWith("]")))) {
        try {
          const parsed = JSON.parse(child);
          const inside = clearSecretsNested(parsed, depth + 1);
          if (inside > 0) { node[key] = JSON.stringify(parsed); cleared += inside; }
        } catch (err) { /* ordinary text */ }
      }
    }
  });
  return cleared;
}

/* ---- migration of the stored secrets ---- */

async function persistRecord(st, record, save) {
  if (typeof save === "function") await save(record);
  else if (st.pool) await db.writeMeta(st.pool, ACCOUNT + record.id, JSON.stringify(record));
}

async function verifyPersistedRecord(st, record) {
  if (!st.pool) return;
  const text = await readStored(st, ACCOUNT + record.id);
  if (!text) throw vaultError("unavailable", "an account record did not read back after migration");
  const parsed = parseJsonRecord(text, ACCOUNT + record.id);
  if (!parsed || parsed.id !== record.id) {
    throw vaultError("unavailable", "an account record did not read back after migration");
  }
  const probe = JSON.parse(JSON.stringify(parsed));
  const pending = encryptOrVerifyNested(st, probe, record.id, 0);
  if (pending > 0) {
    throw vaultError("inconsistent", "a plaintext MFA secret was still stored after encryption");
  }
}

async function tableNames(pool) {
  try {
    const result = await pool.query(
      "select table_name from information_schema.tables where table_schema = current_schema()");
    return (result.rows || []).map(function (row) { return String(row.table_name || ""); })
      .filter(Boolean);
  } catch (err) {
    return [];
  }
}

async function scanOtherTables(st) {
  if (!st.pool) return [];
  const names = await tableNames(st.pool);
  const found = [];
  for (const name of names) {
    if (name === "meta" || name === "backups") continue;
    let result = null;
    try {
      result = await st.pool.query("select * from " + name);
    } catch (err) {
      if (err && err.code === "42P01") continue;
      throw vaultError("unavailable", "a table could not be checked for plaintext MFA secrets");
    }
    for (const row of (result.rows || [])) {
      const out = scan(row);
      if (out.plaintext.length || out.malformed.length) {
        found.push(name);
        break;
      }
    }
  }
  return found;
}

async function countPlaintextBackupRows(pool) {
  if (!pool) return 0;
  let result = null;
  try {
    result = await pool.query("select * from backups");
  } catch (err) {
    if (err && (err.code === "42P01" || err.code === "42703")) return 0;
    throw vaultError("unavailable", "the old backup rows could not be checked for plaintext MFA secrets");
  }
  let count = 0;
  for (const row of (result.rows || [])) {
    const out = scan(row);
    if (out.plaintext.length || out.malformed.length) count += 1;
  }
  return count;
}

async function verifyMetaRows(st) {
  if (!st.pool) return;
  const rows = await db.readMeta(st.pool, "");
  for (const row of rows) {
    if (row.key === META_DEK || row.key === META_STATE) continue;
    let parsed = null;
    try { parsed = JSON.parse(String(row.value)); } catch (err) { continue; }
    if (!parsed || typeof parsed !== "object") continue;
    const binding = row.key.indexOf(ACCOUNT) === 0
      ? (parsed.id || row.key.slice(ACCOUNT.length))
      : "meta:" + row.key;
    const probe = JSON.parse(JSON.stringify(parsed));
    const pending = encryptOrVerifyNested(st, probe, binding, 0);
    if (pending > 0) {
      throw vaultError("inconsistent", "a plaintext MFA secret remained in meta after migration");
    }
  }
}

async function migrateState(st, records, save, options) {
  const opts = options || { };
  await prepareState(st);
  if (st.error) throw st.error;
  const list = Array.isArray(records) ? records : [];

  if (st.marker) {
    let migrated = 0;
    for (const record of list) {
      if (!record || !record.id) continue;
      if (!opts.repair && hasPlaintextSecret(record)) {
        throw vaultError("inconsistent", "a plaintext MFA secret is present after the migration marker");
      }
      const changed = encryptOrVerifyNested(st, record, record.id, 0);
      if (changed > 0) {
        if (!st.dek) {
          throw vaultError("inconsistent", "a plaintext MFA secret exists without the vault key record");
        }
        await persistRecord(st, record, save);
        await verifyPersistedRecord(st, record);
        migrated += changed;
      }
    }
    if (st.pool) await verifyMetaRows(st);
    return { ok: true, markerExisted: true, migrated: migrated };
  }

  if (!st.current) {
    const encrypted = list.filter(function (record) {
      return record && typeof record.mfaSecret === "string" &&
        record.mfaSecret.indexOf("enc:") === 0;
    });
    if (encrypted.length) {
      throw vaultError("missing_key", "an encrypted MFA secret exists while IRX_MFA_KEY is not set");
    }
    let plaintext = false;
    for (const record of list) {
      if (record && typeof record.mfaSecret === "string" && record.mfaSecret.trim() &&
          record.mfaSecret.indexOf("enc:") !== 0) plaintext = true;
    }
    if (plaintext) warnLegacyOnce("migration");
    return { ok: true, legacy: true, migrated: 0 };
  }

  let migrated = 0;
  for (const record of list) {
    if (!record || !record.id) continue;
    if (hasPlaintextSecret(record)) await ensureDek(st);
    const changed = encryptOrVerifyNested(st, record, record.id, 0);
    if (changed > 0) {
      await persistRecord(st, record, save);
      await verifyPersistedRecord(st, record);
      migrated += changed;
    }
  }
  if (!st.pool) {
    if (migrated > 0 || st.dek) {
      await ensureDek(st);
      await ensureMarker(st, 0);
      if (migrated > 0) {
        console.log("[irx] MFA vault migration encrypted " + migrated + " legacy secret(s)");
      }
    }
    return { ok: true, migrated: migrated, oldBackupPlaintext: 0 };
  }

  const rows = await db.readMeta(st.pool, "");
  for (const row of rows) {
    if (row.key === META_DEK || row.key === META_STATE) continue;
    let parsed = null;
    try { parsed = JSON.parse(String(row.value)); } catch (err) { continue; }
    if (!parsed || typeof parsed !== "object") continue;
    const isAccount = row.key.indexOf(ACCOUNT) === 0;
    const binding = isAccount ? (parsed.id || row.key.slice(ACCOUNT.length)) : "meta:" + row.key;
    if (hasPlaintextSecret(parsed)) await ensureDek(st);
    const changed = encryptOrVerifyNested(st, parsed, binding, 0);
    if (changed > 0) {
      await db.writeMeta(st.pool, row.key, JSON.stringify(parsed));
      const back = parseJsonRecord(await readStored(st, row.key), row.key);
      const probe = JSON.parse(JSON.stringify(back));
      const pending = encryptOrVerifyNested(st, probe, binding, 0);
      if (pending > 0) {
        throw vaultError("inconsistent", "a plaintext MFA secret was still stored after encryption");
      }
      migrated += changed;
    }
  }
  await verifyMetaRows(st);

  const leftovers = await scanOtherTables(st);
  if (leftovers.length) {
    throw vaultError("inconsistent", "a plaintext MFA secret remains in stored data (" +
      leftovers.slice(0, 5).join(", ") + ")");
  }
  const oldBackupPlaintext = await countPlaintextBackupRows(st.pool);
  st.oldBackupPlaintext = oldBackupPlaintext;
  const provisioned = migrated > 0 || Boolean(st.dek) || oldBackupPlaintext > 0;
  if (!provisioned) {
    return { ok: true, migrated: 0, oldBackupPlaintext: 0 };
  }
  await ensureDek(st);
  await ensureMarker(st, oldBackupPlaintext);
  await auditEvent(st, { action: "mfa.migrate",
    note: "legacy MFA secrets were encrypted (" + migrated + " record(s)); old backup plaintext rows: " +
      oldBackupPlaintext });
  console.log("[irx] MFA vault migration done: " + migrated + " secret(s) encrypted, marker written" +
    (oldBackupPlaintext ? ", " + oldBackupPlaintext + " old backup row(s) still carry plaintext" : ""));
  return { ok: true, migrated: migrated, oldBackupPlaintext: oldBackupPlaintext, marker: true };
}

async function migrateRecords(records, save) {
  const st = await ensureGlobal();
  return migrateState(st, records, save || null, { });
}

async function migratePool(pool, options) {
  if (!pool) throw vaultError("unavailable", "migratePool needs a database connection");
  const st = freshState(pool);
  await prepareState(st);
  if (st.error) throw st.error;
  const rows = await db.readMeta(pool, ACCOUNT);
  const records = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(String(row.value));
      if (parsed && parsed.id) records.push(parsed);
    } catch (err) { /* a malformed row is left to the scan below */ }
  }
  const save = async function (record) {
    await db.writeMeta(pool, ACCOUNT + String(record.id), JSON.stringify(record));
  };
  return migrateState(st, records, save, options || { });
}

/* ---- the key checks used by a backup and by a restore (pure, no write) ---- */

function vaultRecordsFromTables(tables) {
  const out = { dekRecord: null, markerRecord: null };
  const rows = tables && Array.isArray(tables.meta) ? tables.meta : [];
  for (const row of rows) {
    const key = String(row && row.key || "");
    if (key !== META_DEK && key !== META_STATE) continue;
    let parsed = null;
    try {
      parsed = typeof row.value === "string" ? JSON.parse(row.value) : row.value;
    } catch (err) { parsed = null; }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw vaultError("inconsistent", "a vault record inside the backup is not readable");
    }
    if (key === META_DEK) out.dekRecord = parsed;
    else out.markerRecord = parsed;
  }
  return out;
}

function checkVaultRecords(cfg, records) {
  const dek = records.dekRecord;
  const marker = records.markerRecord;
  if (!dek && !marker) return { ok: true };
  if (cfg.error) return { ok: false, error: cfg.error };
  if (!cfg.current) {
    return { ok: false, error: vaultError("missing_key",
      "IRX_MFA_KEY is not set while encrypted MFA secrets or vault records exist") };
  }
  try {
    if (marker && !dek) {
      throw vaultError("inconsistent", "the MFA state marker exists without the vault key record");
    }
    if (marker) validateMarkerShape(marker);
    if (dek) validateDekShape(dek);
  } catch (err) {
    return { ok: false, error: normalizeError(err) };
  }
  if (marker && marker.dekId !== dek.dekId) {
    return { ok: false, error: vaultError("inconsistent", "the MFA state marker names another vault key") };
  }
  const candidates = [cfg.current];
  if (cfg.previous && cfg.previous.keyId !== cfg.current.keyId) candidates.push(cfg.previous);
  for (const candidate of candidates) {
    const okMarker = marker ? markerOk(marker, candidate) : true;
    if (!okMarker) continue;
    if (dek && !unwrapDek(dek, candidate)) continue;
    return { ok: true };
  }
  if (marker && marker.keyId === cfg.current.keyId && !markerOk(marker, cfg.current)) {
    return { ok: false, error: vaultError("tampered", "the MFA state marker failed its integrity check") };
  }
  return { ok: false, error: vaultError("wrong_key",
    "IRX_MFA_KEY does not match the stored MFA vault key") };
}

function assertNoPlaintextInDump(tables) {
  const out = scan(tables);
  if (out.plaintext.length) {
    const err = new Error("a plaintext MFA secret is still stored (" + out.plaintext.length +
      " place(s)); the backup is refused until it is encrypted or resolved");
    err.code = "backup_plaintext";
    err.status = 409;
    err.plaintextCount = out.plaintext.length;
    throw err;
  }
  if (out.malformed.length) {
    const err = new Error("an encrypted MFA secret has an unrecognised format (" +
      out.malformed.length + " place(s)); the backup is refused");
    err.code = "backup_plaintext";
    err.status = 409;
    err.plaintextCount = out.malformed.length;
    throw err;
  }
  const records = vaultRecordsFromTables(tables);
  const cfg = envKeys();
  const check = checkVaultRecords(cfg, records);
  if (!check.ok) throw check.error;
  if (out.encrypted.length && !records.dekRecord) {
    throw vaultError("inconsistent", "encrypted MFA secrets exist without the vault key record");
  }
  return { plaintext: 0, encrypted: out.encrypted.length };
}

function checkRestoreDocument(tables) {
  const out = scan(tables);
  const records = vaultRecordsFromTables(tables);
  const needsKey = out.plaintext.length > 0 || out.encrypted.length > 0 ||
    out.malformed.length > 0 || Boolean(records.dekRecord || records.markerRecord);
  if (!needsKey) return { ok: true, plaintext: 0, encrypted: 0, repair: false };
  if (out.malformed.length) {
    return { ok: false, code: "mfa_key_unavailable",
      error: "the backup holds an unreadable encrypted MFA secret; the restore is refused" };
  }
  const cfg = envKeys();
  if (cfg.error) {
    return { ok: false, code: cfg.error.code, error: cfg.error.message };
  }
  if (!cfg.current) {
    return { ok: false, code: "mfa_key_unavailable",
      error: "this backup holds MFA secrets; restoring it needs a valid IRX_MFA_KEY" };
  }
  if (out.encrypted.length && !records.dekRecord) {
    return { ok: false, code: "mfa_key_unavailable",
      error: "the backup holds encrypted MFA secrets without the vault key record; the restore is refused" };
  }
  const check = checkVaultRecords(cfg, records);
  if (!check.ok) {
    return { ok: false, code: check.error.code, error: check.error.message };
  }
  return { ok: true, plaintext: out.plaintext.length, encrypted: out.encrypted.length,
    repair: out.plaintext.length > 0 };
}

/* ---- the limited owner recovery: lost key means new DEK, every account re-enrols ---- */

async function recoverPool(pool) {
  if (!pool) throw vaultError("unavailable", "recoverPool needs a database connection");
  const cfg = envKeys();
  if (cfg.error) throw cfg.error;
  if (!cfg.current) throw vaultError("missing_key", "IRX_MFA_KEY is required for a recovery");
  const oldBackupPlaintext = await countPlaintextBackupRows(pool);
  const rows = await db.readMeta(pool, ACCOUNT);
  const updated = [];
  const records = [];
  for (const row of rows) {
    let parsed = null;
    try { parsed = JSON.parse(String(row.value)); } catch (err) { parsed = null; }
    if (!parsed || !parsed.id) continue;
    const cleared = clearSecretsNested(parsed, 0);
    records.push(parsed);
    updated.push({ key: row.key, value: JSON.stringify(parsed), cleared: cleared });
  }
  const rawDek = crypto.randomBytes(32);
  const dekId = "DEK-" + crypto.randomBytes(8).toString("hex");
  const dekRecord = wrapDek(rawDek, cfg.current, dekId);
  const marker = buildMarker(cfg.current, dekId, Date.now(), oldBackupPlaintext);
  if (!unwrapDek(dekRecord, cfg.current) || !markerOk(marker, cfg.current)) {
    throw vaultError("unavailable", "the new MFA vault key did not verify");
  }
  if (typeof pool.connect !== "function") {
    throw vaultError("unavailable", "a recovery needs a real database connection");
  }
  const client = await pool.connect();
  try {
    await client.query("begin");
    for (const one of updated) {
      await client.query(
        "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
        [one.key, one.value]
      );
    }
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [META_DEK, JSON.stringify(dekRecord)]
    );
    await client.query(
      "insert into meta (key, value) values ($1,$2) on conflict (key) do update set value = excluded.value",
      [META_STATE, JSON.stringify(marker)]
    );
    await client.query("commit");
  } catch (err) {
    try { await client.query("rollback"); } catch (rollbackErr) {}
    throw err;
  } finally {
    client.release();
  }
  const checkDek = parseJsonRecord(await readStored({ pool: pool }, META_DEK), META_DEK);
  const raw = unwrapDek(checkDek, cfg.current);
  if (!raw || !raw.equals(rawDek)) {
    throw vaultError("unavailable", "the new MFA vault key did not read back");
  }
  const checkMarker = parseJsonRecord(await readStored({ pool: pool }, META_STATE), META_STATE);
  if (!checkMarker || !markerOk(checkMarker, cfg.current) || checkMarker.dekId !== dekId) {
    throw vaultError("unavailable", "the new MFA state marker did not read back");
  }
  const fresh = freshState(pool);
  await prepareState(fresh);
  if (fresh.error) throw fresh.error;
  for (const rec of records) {
    const text = await readStored(fresh, ACCOUNT + rec.id);
    const back = parseJsonRecord(text, ACCOUNT + rec.id);
    const probe = JSON.parse(JSON.stringify(back));
    if (encryptOrVerifyNested(fresh, probe, rec.id, 0) > 0) {
      throw vaultError("inconsistent", "a secret remained in plaintext after recovery");
    }
  }
  await auditEvent(fresh, { action: "mfa.recovery",
    note: "the owner recovered the MFA vault with a new DEK; account secrets were cleared for re-enrolment" });
  console.log("[irx] MFA vault recovery done: " + records.length +
    " account(s) cleared for re-enrolment, " + oldBackupPlaintext +
    " old backup row(s) still carry plaintext");
  return { ok: true, accounts: records.length, oldBackupPlaintext: oldBackupPlaintext };
}

async function recoverMemory(records, save) {
  const cfg = envKeys();
  if (cfg.error) throw cfg.error;
  if (!cfg.current) throw vaultError("missing_key", "IRX_MFA_KEY is required for a recovery");
  const list = Array.isArray(records) ? records : [];
  let cleared = 0;
  for (const record of list) {
    if (!record || !record.id) continue;
    const count = clearSecretsNested(record, 0);
    if (count > 0) {
      if (typeof save === "function") await save(record);
      cleared += count;
    }
  }
  const rawDek = crypto.randomBytes(32);
  const dekId = "DEK-" + crypto.randomBytes(8).toString("hex");
  const dekRecord = wrapDek(rawDek, cfg.current, dekId);
  const marker = buildMarker(cfg.current, dekId, Date.now(), 0);
  memoryRecords = { };
  memoryRecords[META_DEK] = JSON.stringify(dekRecord);
  memoryRecords[META_STATE] = JSON.stringify(marker);
  attachedPool = null;
  state = freshState(null);
  await prepareState(state);
  if (state.error) throw state.error;
  for (const record of list) {
    if (!record || !record.id) continue;
    const full = JSON.parse(JSON.stringify(record));
    if (encryptOrVerifyNested(state, full, record.id, 0) > 0) {
      throw vaultError("inconsistent", "a secret remained in plaintext after recovery");
    }
  }
  return { ok: true, accounts: list.filter(function (r) { return r && r.id; }).length,
    cleared: cleared, oldBackupPlaintext: 0 };
}

function describe() {
  const st = state;
  return {
    prepared: Boolean(st && st.prepared),
    mode: st ? st.mode : "",
    hasKey: Boolean(st && st.current),
    hasPrevious: Boolean(st && st.previous),
    hasDek: Boolean(st && st.dek),
    hasMarker: Boolean(st && st.marker),
    legacy: Boolean(st && st.mode === "legacy"),
    oldBackupPlaintext: st ? Number(st.oldBackupPlaintext || 0) : 0,
    errorReason: st && st.error ? String(st.error.reason || "") : ""
  };
}

function lastError() {
  if (!state || !state.error) return null;
  return { code: state.error.code, reason: state.error.reason, message: state.error.message };
}

module.exports = {
  PREFIX: PREFIX,
  META_DEK: META_DEK,
  META_STATE: META_STATE,
  VaultError: vaultError,
  attach: attach,
  forget: forget,
  fail: fail,
  seal: seal,
  open: open,
  migrateRecords: migrateRecords,
  migrateState: migrateState,
  migratePool: migratePool,
  recoverPool: recoverPool,
  recoverMemory: recoverMemory,
  assertNoPlaintextInDump: assertNoPlaintextInDump,
  checkRestoreDocument: checkRestoreDocument,
  checkVaultRecords: checkVaultRecords,
  envKeys: envKeys,
  scan: scan,
  describe: describe,
  lastError: lastError,
  _parseKey: parseKey,
  _wrapDek: wrapDek,
  _unwrapDek: unwrapDek,
  _sealValue: sealValue,
  _openValue: openValue,
  _signMarker: signMarker,
  _markerOk: markerOk,
  _buildMarker: buildMarker,
  _freshState: freshState
};

/* `node server/mfaVault.js migrate|recover` is the limited owner procedure for a
   database whose key was changed or lost. It writes nothing else, prints no
   secret value, and needs IRX_MFA_KEY (and DATABASE_URL_DEV or DATABASE_URL). */
if (require.main === module) {
  const command = String(process.argv[2] || "");
  const url = String(process.env.DATABASE_URL_DEV || process.env.DATABASE_URL || "").trim();
  if (!url) {
    console.log("usage: node server/mfaVault.js migrate|recover (set DATABASE_URL_DEV or DATABASE_URL)");
    process.exit(1);
  }
  if (command !== "migrate" && command !== "recover") {
    console.log("usage: node server/mfaVault.js migrate|recover");
    process.exit(1);
  }
  const { Pool } = require("pg");
  const pool = new Pool({
    connectionString: url,
    max: 2,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false
      : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
  });
  (async function () {
    try {
      const result = command === "migrate" ? await migratePool(pool) : await recoverPool(pool);
      console.log("[irx] MFA vault " + command + " complete: " + JSON.stringify(result));
    } catch (err) {
      console.error("[irx] MFA vault " + command + " failed: " +
        String((err && err.message) || err).slice(0, 240));
      process.exitCode = 1;
    } finally {
      try { await pool.end(); } catch (err) {}
    }
  })();
}
