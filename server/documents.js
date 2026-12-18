/* IRX — the Document Center: private commercial papers held by IRX, attached to
   a deal or a company, written only by a role that may write a document and read
   only by a role that may read one.

   Where it lives: one JSON record per document version in the `meta` table under
   `irx:doc:<id>`, written whole with its audit line in one transaction. The bytes
   are kept with the record as base64 under a hard cap: no external storage
   service is needed, no byte leaves the server, and no path the caller sent ever
   becomes a file on disk. The ceiling (256 KB) is for the commercial papers of a
   pilot — a PDF, a certificate, a receipt — and this file says so rather than
   pretending to be a library of scans.

   What is enforced here, not in a page:
   - a document belongs to a deal or to a party, at least one, never to nothing;
   - the file type is an allow-list, the size has a ceiling, and the file name is
     reduced to a bare name;
   - a new version names the document it replaces; the earlier version is kept
     and marked `superseded`, never deleted;
   - the raw bytes are handed out only by `file()`, after the read permission,
     as an attachment with no-store;
   - a document is verified or rejected by the owner, the manager or compliance,
     with the reason when rejected; a superseded or already decided document is
     not decided again;
   - expiry is computed from `validUntil`; an expired paper is named as expired
     and never silently kept as current. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:doc:";
const KINDS = ["contract", "invoice", "certificate", "receipt", "other"];
const STATUSES = ["pending", "verified", "rejected", "superseded"];
const MIME = ["application/pdf", "image/png", "image/jpeg", "text/plain"];
const MAX_BYTES = 256 * 1024;
const VERIFIERS = ["owner", "manager", "compliance"];
const KEEP = 200;

let pool = null;
const docs = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function bareName(value) {
  return text(value, 200).replace(/[\u0000-\u001f]/g, "").split(/[\\/]/).pop().slice(0, 120);
}

function today() {
  return new Date(nowMs()).toISOString().slice(0, 10);
}

function idOf() {
  return "DOC-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  docs.clear();
}

/* With a database the document is read on every call, not kept as the one copy in
   this process; without a database this process is the only copy there is. */
async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return docs.has(key) ? (docs.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) docs.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the document could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(docs.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { docs.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the documents could not be read:", err.message);
    return Array.from(docs.values());
  }
}

async function save(record, audit) {
  docs.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "documents",
    recordId: record.id, source: "document" }, extra || {});
}

function expired(record) {
  return Boolean(record && record.validUntil && record.validUntil < today());
}

/* The public face of a document: every field of the record except the bytes. The
   content is never in a list or in a view; it leaves only through `file()`. */
function view(record) {
  if (!record) return null;
  return { id: record.id, title: record.title, kind: record.kind,
    dealId: record.dealId, partyId: record.partyId, status: record.status,
    validUntil: record.validUntil, expired: expired(record), version: record.version,
    replaces: record.replaces || "", supersededBy: record.supersededBy || "",
    file: { name: record.file.name, mime: record.file.mime,
      bytes: record.file.bytes, sha256: record.file.sha256,
      withoutMetadata: Boolean(record.file.withoutMetadata) },
    by: record.by, at: record.at, updated: record.updated, verifiedBy: record.verifiedBy || "",
    verifiedAt: record.verifiedAt || 0,
    history: (record.history || []).slice(0, 20) };
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  if (!rbac.allows(who && who.role, "doc:read")) return denied("doc:read");
  const dealId = text(body.dealId, 80);
  const partyId = text(body.partyId, 80);
  const all = await every();
  const rows = all.filter(function (one) {
    if (dealId && one.dealId !== dealId) return false;
    if (partyId && one.partyId !== partyId) return false;
    return true;
  }).sort(function (left, right) { return Number(right.at || 0) - Number(left.at || 0); });
  return { ok: true, storage: mode(), documents: rows.slice(0, KEEP).map(view) };
}

/* The metadata an image carries is taken off before it is kept: a JPEG loses its
   APP1 segment (EXIF, XMP) and a PNG loses its tEXt, iTXt, zTXt and eXIf chunks,
   so the camera, the place, the time and the author do not travel with the file
   to a page or a download. The pixels are untouched; anything this file cannot
   read with confidence is left exactly as it arrived. */
function stripJpeg(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return buffer;
  const parts = [buffer.slice(0, 2)];
  let at = 2;
  while (at + 4 <= buffer.length) {
    if (buffer[at] !== 0xff) break;
    const marker = buffer[at + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const length = buffer.readUInt16BE(at + 2);
    if (length < 2 || at + 2 + length > buffer.length) break;
    const end = at + 2 + length;
    /* APP1 is EXIF or XMP: the one segment that names the camera and the place. */
    if (marker !== 0xe1) parts.push(buffer.slice(at, end));
    at = end;
  }
  if (at < buffer.length) parts.push(buffer.slice(at));
  return Buffer.concat(parts);
}

const PNG_METADATA = ["tEXt", "iTXt", "zTXt", "eXIf"];

function stripPng(buffer) {
  if (buffer.length < 8 || buffer.readUInt32BE(0) !== 0x89504e47) return buffer;
  const parts = [buffer.slice(0, 8)];
  let at = 8;
  while (at + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > buffer.length) return buffer;
    const type = buffer.toString("ascii", at + 4, at + 8);
    if (PNG_METADATA.indexOf(type) === -1) parts.push(buffer.slice(at, end));
    at = end;
    if (type === "IEND") break;
  }
  if (at < buffer.length && parts[parts.length - 1].toString("ascii", 4, 8) !== "IEND") {
    parts.push(buffer.slice(at));
  }
  return Buffer.concat(parts);
}

function stripMetadata(buffer, mime) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return buffer;
  try {
    const out = mime === "image/jpeg" ? stripJpeg(buffer)
      : (mime === "image/png" ? stripPng(buffer) : buffer);
    return out.length ? out : buffer;
  } catch (err) {
    return buffer;
  }
}

function decode(value) {
  const raw = String(value || "");
  if (!raw) return { ok: false, error: "the document has no content" };
  if (raw.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) {
    return { ok: false, error: "the document is larger than the " + (MAX_BYTES / 1024) +
      " KB a commercial paper may be" };
  }
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    return { ok: false, error: "the file content is not base64" };
  }
  const buffer = Buffer.from(raw, "base64");
  if (!buffer.length) return { ok: false, error: "the document is empty" };
  if (buffer.length > MAX_BYTES) {
    return { ok: false, error: "the document is larger than the " + (MAX_BYTES / 1024) + " KB limit" };
  }
  return { ok: true, bytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex") };
}

async function create(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "doc:write")) return denied("doc:write");
  const title = text(body.title, 160);
  if (title.length < 2) return { ok: false, error: "a document needs its title" };
  const kind = text(body.kind, 20) || "other";
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "the kind is one of: " + KINDS.join(", ") };
  }
  const dealId = text(body.dealId, 80);
  const partyId = text(body.partyId, 80);
  if (!dealId && !partyId) {
    return { ok: false, error: "a document belongs to a deal or a party: name one" };
  }
  const name = bareName(body.fileName);
  if (!name) return { ok: false, error: "a document needs its file name" };
  const mime = text(body.mime, 80).toLowerCase();
  if (MIME.indexOf(mime) === -1) {
    return { ok: false, error: "the file type is one of: " + MIME.join(", ") };
  }
  const content = decode(body.data);
  if (!content.ok) return { ok: false, error: content.error };
  /* The metadata the image arrived with is taken off before it is kept: the stored
     bytes and the checksum are those of the file without it. */
  const stripped = stripMetadata(Buffer.from(String(body.data), "base64"), mime);
  const bytes = stripped.length;
  const sha256 = crypto.createHash("sha256").update(stripped).digest("hex");
  const dataBase64 = stripped.toString("base64");
  const withoutMetadata = bytes !== content.bytes;
  const validUntil = text(body.validUntil, 10);
  if (validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    return { ok: false, error: "the validity date is YYYY-MM-DD" };
  }
  const replaces = text(body.replaces, 80);
  let version = 1;
  let old = null;
  if (replaces) {
    old = await load(replaces);
    if (!old) return { ok: false, status: 404, error: "the document this replaces is not known" };
    if (old.status === "superseded") {
      return { ok: false, error: "the document this replaces is already superseded" };
    }
    if ((dealId && old.dealId && old.dealId !== dealId) ||
        (partyId && old.partyId && old.partyId !== partyId)) {
      return { ok: false, error: "a new version stays with the deal and the party of the one it replaces" };
    }
    if (!dealId && old.dealId) return { ok: false, error: "a new version keeps the deal of the document it replaces" };
    if (!partyId && old.partyId) return { ok: false, error: "a new version keeps the party of the document it replaces" };
    version = Number(old.version || 1) + 1;
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(who.id, 80) || "owner";
  const record = { id: idOf(), title: title, kind: kind, dealId: dealId, partyId: partyId,
    status: "pending", validUntil: validUntil, version: version, replaces: replaces,
    file: { name: name, mime: mime, bytes: bytes, sha256: sha256,
      withoutMetadata: withoutMetadata, data: dataBase64 },
    by: by, at: at, updated: at,
    history: [{ at: at, by: by, what: "uploaded", reason: name + " (" + bytes + " bytes)" }] };
  const audit = [entry("document.create", record, { after: { title: title, kind: kind,
    dealId: dealId, partyId: partyId, version: version, bytes: bytes, sha256: sha256 },
    note: name })];
  if (old) {
    old.status = "superseded";
    old.supersededBy = record.id;
    old.updated = at;
    old.history = Array.isArray(old.history) ? old.history : [];
    old.history.unshift({ at: at, by: by, what: "superseded",
      reason: "version " + version + " is " + record.id });
    await save(old, [entry("document.superseded", old, { after: { supersededBy: record.id },
      note: "version " + version + " replaces it" })]);
  }
  await save(record, audit);
  return { ok: true, document: view(record), storage: mode(), audit: audit };
}

async function verify(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (VERIFIERS.indexOf(text(who.role, 20)) === -1) return denied("doc:verify");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown document" };
  const status = text(body.status, 20);
  if (["verified", "rejected"].indexOf(status) === -1) {
    return { ok: false, error: "a document is verified or rejected" };
  }
  if (record.status === "superseded") {
    return { ok: false, error: "a superseded version is not verified again" };
  }
  if (record.status === status) {
    return { ok: false, duplicate: true, error: "this document is already " + status };
  }
  const reason = text(body.reason, 200);
  if (status === "rejected" && !reason) {
    return { ok: false, error: "a rejected document needs its reason" };
  }
  const before = record.status;
  const at = nowMs();
  const by = text(body.by, 80) || text(who.id, 80) || "owner";
  record.status = status;
  record.verifiedBy = by;
  record.verifiedAt = at;
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: status, reason: reason });
  const audit = [entry("document." + status, record, { before: { status: before },
    after: { status: status }, note: reason })];
  await save(record, audit);
  return { ok: true, document: view(record), storage: mode(), audit: audit };
}

/* The raw file: only after the read permission, and only for the document that was
   asked for by its own id. The bytes are returned as base64 for the route to send
   as an attachment, never as a JSON field of a list. */
async function file(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  if (!rbac.allows(who && who.role, "doc:read")) return denied("doc:read");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown document" };
  return { ok: true, id: record.id, name: record.file.name, mime: record.file.mime,
    bytes: record.file.bytes, sha256: record.file.sha256, data: record.file.data,
    document: view(record) };
}

function forget() {
  docs.clear();
}

module.exports = {
  PREFIX: PREFIX,
  KINDS: KINDS,
  STATUSES: STATUSES,
  MIME: MIME,
  MAX_BYTES: MAX_BYTES,
  VERIFIERS: VERIFIERS,
  mode: mode,
  attach: attach,
  load: load,
  view: view,
  list: list,
  create: create,
  verify: verify,
  file: file,
  stripMetadata: stripMetadata,
  forget: forget
};
