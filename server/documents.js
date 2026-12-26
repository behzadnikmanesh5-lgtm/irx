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
const bypass = require("./bypass.js");

const PREFIX = "irx:doc:";
const KINDS = ["contract", "invoice", "certificate", "receipt", "other"];
const STATUSES = ["pending", "verified", "rejected", "superseded"];
const MIME = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif",
  "text/plain"];
/* The image types this file reads and keeps without their metadata. Any other
   image type — TIFF, HEIC, HEIF — is named as not accepted, never half-kept. */
const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const NOT_ACCEPTED = ["image/tiff", "image/heic", "image/heif"];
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
    /* The bypass scan of the file: whether it is held for review, the signs
       that were found and the parts that carried them. */
    held: Boolean(record.held), flags: record.flags || null,
    sources: record.sources || null,
    review: record.review && typeof record.review === "object"
      ? Object.assign({}, record.review) : null,
    by: record.by, at: record.at, updated: record.updated, verifiedBy: record.verifiedBy || "",
    verifiedAt: record.verifiedAt || 0,
    history: (record.history || []).slice(0, 20) };
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

/* The file types this API accepts, as one answer a page can show instead of a
   list written twice: the whole allow-list, the image types among it, the types
   whose metadata is taken off before the file is kept, and the image types that
   are named as not accepted yet (TIFF, HEIC, HEIF). */
function types() {
  return { mime: MIME.slice(),
    images: MIME.filter(function (one) { return one.indexOf("image/") === 0; }),
    documents: MIME.filter(function (one) { return one.indexOf("image/") !== 0; }),
    stripped: IMAGES.slice(), notAccepted: NOT_ACCEPTED.slice(),
    maxBytes: MAX_BYTES };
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
  return { ok: true, storage: mode(), supported: types(),
    documents: rows.slice(0, KEEP).map(view) };
}

/* The metadata an image carries is taken off before it is kept: a JPEG loses its
   APP1 segment (EXIF, XMP), a PNG loses its tEXt, iTXt, zTXt and eXIf chunks, a
   WebP loses its EXIF and XMP RIFF chunks, and a GIF loses its comment blocks,
   so the camera, the place, the time and the author do not travel with the file
   to a page or a download. The pixels are untouched; anything this file cannot
   read with confidence is left exactly as it arrived. */
function stripJpeg(buffer, sink) {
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
    else if (sink) sink.push(buffer.slice(at, end));
    at = end;
  }
  if (at < buffer.length) parts.push(buffer.slice(at));
  return Buffer.concat(parts);
}

const PNG_METADATA = ["tEXt", "iTXt", "zTXt", "eXIf"];

function stripPng(buffer, sink) {
  if (buffer.length < 8 || buffer.readUInt32BE(0) !== 0x89504e47) return buffer;
  const parts = [buffer.slice(0, 8)];
  let at = 8;
  while (at + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > buffer.length) return buffer;
    const type = buffer.toString("ascii", at + 4, at + 8);
    if (PNG_METADATA.indexOf(type) === -1) parts.push(buffer.slice(at, end));
    else if (sink) sink.push(buffer.slice(at, end));
    at = end;
    if (type === "IEND") break;
  }
  if (at < buffer.length && parts[parts.length - 1].toString("ascii", 4, 8) !== "IEND") {
    parts.push(buffer.slice(at));
  }
  return Buffer.concat(parts);
}

/* A WebP is a RIFF container: its metadata sits in the `EXIF` and `XMP ` chunks,
   and the `VP8X` chunk says in its flags that they are there. Both chunks are
   taken out, the two flags are cleared and the RIFF size is corrected; every
   other chunk (the image itself, its alpha, its colour profile) stays byte for
   byte. A container whose size does not match its bytes, or a chunk that runs
   past the end, is left exactly as it arrived. */
function stripWebp(buffer, sink) {
  if (buffer.length < 12 || buffer.toString("ascii", 0, 4) !== "RIFF" ||
      buffer.toString("ascii", 8, 12) !== "WEBP") return buffer;
  const end = buffer.readUInt32LE(4) + 8;
  if (end < 12 || end > buffer.length) return buffer;
  const parts = [buffer.slice(0, 12)];
  let at = 12;
  let changed = false;
  while (at + 8 <= end) {
    const name = buffer.toString("ascii", at, at + 4);
    const length = buffer.readUInt32LE(at + 4);
    const next = at + 8 + length + (length % 2);
    if (next > end) return buffer;
    if (name === "EXIF" || name === "XMP ") {
      if (sink) sink.push(buffer.slice(at, next));
      changed = true;
      at = next;
      continue;
    }
    if (name === "VP8X" && length >= 1) {
      const copy = Buffer.from(buffer.slice(at, next));
      /* The flags byte is the first byte of the chunk's payload: bit 3 is the
         EXIF metadata and bit 2 the XMP metadata. */
      if ((copy[8] & 0x0c) !== 0) { copy[8] = copy[8] & 0xf3; changed = true; }
      parts.push(copy);
    } else {
      parts.push(buffer.slice(at, next));
    }
    at = next;
  }
  if (at !== end) return buffer;
  if (!changed) return buffer;
  const body = Buffer.concat(parts);
  body.writeUInt32LE(body.length - 8, 4);
  return body;
}

/* The GIF blocks that follow an extension or an image descriptor are
   sub-blocks: a length byte, that many bytes, until a zero length. The offset
   after the whole sequence is returned, or -1 when it runs past the buffer. */
function gifBlocksEnd(buffer, at) {
  let pos = at;
  while (pos < buffer.length) {
    const size = buffer[pos];
    pos += 1;
    if (size === 0) return pos;
    pos += size;
    if (pos > buffer.length) return -1;
  }
  return -1;
}

/* A GIF carries its comment in a `0x21 0xFE` extension block, which changes no
   pixel and no other block's offset: the whole block is taken out and every
   other byte stays as it arrived. An XMP application extension is not laid out
   as sub-blocks, so a file that has one is copied whole from there; a block
   this file cannot read with confidence leaves the file as it arrived. */
function stripGif(buffer, sink) {
  if (buffer.length < 13) return buffer;
  const head = buffer.toString("ascii", 0, 6);
  if (head !== "GIF87a" && head !== "GIF89a") return buffer;
  const packed = buffer[10];
  let screen = 13;
  if (packed & 0x80) screen += 3 * (1 << ((packed & 0x07) + 1));
  if (screen > buffer.length) return buffer;
  const parts = [buffer.slice(0, screen)];
  let at = screen;
  let changed = false;
  while (at < buffer.length) {
    const kind = buffer[at];
    if (kind === 0x3b) { parts.push(buffer.slice(at)); at = buffer.length; break; }
    if (kind === 0x21) {
      if (at + 2 > buffer.length) return buffer;
      const label = buffer[at + 1];
      if (label === 0xff) {
        const size = at + 3 <= buffer.length ? buffer[at + 2] : 0;
        const identifier = buffer.toString("latin1", at + 3,
          Math.min(at + 3 + size, buffer.length));
        if (identifier === "XMP DataXMP") {
          parts.push(buffer.slice(at));
          at = buffer.length;
          break;
        }
      }
      const end = gifBlocksEnd(buffer, at + 2);
      if (end === -1) return buffer;
      if (label === 0xfe) {
        if (sink) sink.push(buffer.slice(at, end));
        changed = true;
        at = end;
        continue;
      }
      parts.push(buffer.slice(at, end));
      at = end;
      continue;
    }
    if (kind === 0x2c) {
      if (at + 10 > buffer.length) return buffer;
      const local = buffer[at + 9];
      let pos = at + 10;
      if (local & 0x80) pos += 3 * (1 << ((local & 0x07) + 1));
      pos += 1;
      if (pos > buffer.length) return buffer;
      const end = gifBlocksEnd(buffer, pos);
      if (end === -1) return buffer;
      parts.push(buffer.slice(at, end));
      at = end;
      continue;
    }
    return buffer;
  }
  if (at !== buffer.length) return buffer;
  if (!changed) return buffer;
  return Buffer.concat(parts);
}

function stripMetadata(buffer, mime, sink) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) return buffer;
  try {
    const out = mime === "image/jpeg" ? stripJpeg(buffer, sink)
      : (mime === "image/png" ? stripPng(buffer, sink)
        : (mime === "image/webp" ? stripWebp(buffer, sink)
          : (mime === "image/gif" ? stripGif(buffer, sink) : buffer)));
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
     bytes and the checksum are those of the file without it. The removed
     segments are kept for this one scan and are never stored. */
  const original = Buffer.from(String(body.data), "base64");
  const removed = [];
  const stripped = stripMetadata(original, mime, removed);
  const bytes = stripped.length;
  const sha256 = crypto.createHash("sha256").update(stripped).digest("hex");
  const dataBase64 = stripped.toString("base64");
  const withoutMetadata = !stripped.equals(original);
  /* The file is read for a way to reach someone round IRX before it is kept:
     its title and its file name, the text its metadata carried and the words
     of its body — a text file's words, or an image's words including any
     hidden or appended ones. One scan: server/bypass.js. A file with a sign
     is held for review (owner, manager or compliance) and the sign, the part
     that carried it and the held state are written with the record. */
  const metaWords = bypass.strings(removed.length ? Buffer.concat(removed) : Buffer.alloc(0));
  const metaSeen = {};
  metaWords.forEach(function (one) { metaSeen[one] = true; });
  const bodyWords = bypass.strings(original).filter(function (one) {
    return metaSeen[one] !== true;
  });
  const scan = bypass.scan({
    text: [title],
    fileName: [name],
    metadata: metaWords,
    body: bodyWords
  });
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
  /* The uploader's stable account id, kept beside the name so another rule (the
     cost line's separation of duties) compares the account and not the display
     name: two accounts may carry the same name. */
  const byId = text(body.byId, 80) || text(who.id, 80);
  const record = { id: idOf(), title: title, kind: kind, dealId: dealId, partyId: partyId,
    status: "pending", validUntil: validUntil, version: version, replaces: replaces,
    file: { name: name, mime: mime, bytes: bytes, sha256: sha256,
      withoutMetadata: withoutMetadata, data: dataBase64 },
    held: scan.held, flags: scan.held ? scan.flags : null,
    sources: scan.held ? scan.sources : null, review: null,
    by: by, byId: byId, at: at, updated: at,
    history: [{ at: at, by: by, what: "uploaded", reason: name + " (" + bytes + " bytes)" }] };
  const audit = [entry("document.create", record, { after: { title: title, kind: kind,
    dealId: dealId, partyId: partyId, version: version, bytes: bytes, sha256: sha256,
    held: scan.held, flags: scan.held ? scan.flags : null }, note: name })];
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
  record.verifiedById = text(body.byId, 80) || text(who.id, 80);
  record.verifiedAt = at;
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: status, reason: reason });
  const audit = [entry("document." + status, record, { before: { status: before },
    after: { status: status }, note: reason })];
  await save(record, audit);
  return { ok: true, document: view(record), storage: mode(), audit: audit };
}

/* A document held by the bypass scan is released or rejected by the owner, the
   manager or compliance (`held:read`), once, with its reason when rejected;
   the file, its checksum and its version stay as they are, and the decision is
   written in the audit trail. A document that is not held takes no review. */
async function review(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who && who.role, "held:read")) {
    return { ok: false, status: 403, permission: "held:read",
      error: "only the owner, the manager or compliance reviews a held document" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown document" };
  if (!record.held) {
    return { ok: false, conflict: true, error: "this document is not held for review" };
  }
  const decision = text(body.decision || body.act, 20).toLowerCase() || "release";
  if (["release", "reject"].indexOf(decision) === -1) {
    return { ok: false, status: 400, error: "the decision is release or reject" };
  }
  const reason = text(body.reason || body.why, 300);
  if (decision === "reject" && !reason) {
    return { ok: false, status: 400, error: "rejecting a held document needs its reason" };
  }
  const at = nowMs();
  const by = text(who.id, 80) || "owner";
  record.held = false;
  record.review = { decision: decision, by: by, role: text(who.role, 40), at: at, reason: reason };
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: decision === "reject" ? "rejected" : "released",
    reason: reason || ("a held document was " + decision + "d for disclosure") });
  const audit = [entry(decision === "reject" ? "document.reject" : "document.release", record, {
    after: { decision: decision, reason: reason },
    note: reason || "a held document was released" })];
  await save(record, audit);
  return { ok: true, document: view(record), decision: decision, storage: mode(), audit: audit };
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
  IMAGES: IMAGES,
  NOT_ACCEPTED: NOT_ACCEPTED,
  MAX_BYTES: MAX_BYTES,
  VERIFIERS: VERIFIERS,
  mode: mode,
  attach: attach,
  load: load,
  every: every,
  view: view,
  list: list,
  types: types,
  create: create,
  verify: verify,
  review: review,
  file: file,
  stripMetadata: stripMetadata,
  forget: forget
};
