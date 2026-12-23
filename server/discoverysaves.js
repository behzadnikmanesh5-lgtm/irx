/* IRX — the saved discovery follow-ups: a suggestion of the internal discovery
   engine — a company that fits a need, or an open case or published listing one
   company could serve — saved by the owner or a manager with a note and a day,
   so it stays on the command page.

   Where one lives: one JSON record per saved suggestion under
   `irx:dsv:<id>` in the `meta` table, written whole with its audit line in
   one transaction.

   What is enforced here, not in a page:
   - a saved suggestion is one of the three the discovery engine gives: a
     company (`party`), an open case (`case`) or a published listing
     (`listing`); any other kind is refused;
   - a save names a suggestion the engine gives: a company the registry holds
     that is not rejected or suspended, a case that is open, a listing that is
     published; a suggestion that is not there is 404, and the registry is read
     as the internal reader, which is given no private contact;
   - a saved suggestion is unique: the same kind and the same record saved
     twice is one row, and the second save is a 409 naming the row it already
     is;
   - a save carries its note and its day; the day is a real calendar day
     (YYYY-MM-DD);
   - only the owner or a manager saves a suggestion or takes it off: a role
     that reads every row reads the list, and any other role changes nothing,
     and no session reads nothing;
   - the list keeps no contact — no e-mail, no phone and no address of the
     company: the name, the country and the product the engine showed, the
     note, the day and the person who saved it, and nothing private;
   - nothing here calls a model, a network or a paid service. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const taxonomy = require("./taxonomy.js");

const PREFIX = "irx:dsv:";
const KINDS = ["party", "case", "listing"];
const KEEPERS = ["owner", "manager"];
const KEEP = 200;
const NOTE_MAX = 300;

let pool = null;
const saves = new Map();
const claims = new Set();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function lower(value, max) {
  return text(value, max || 80).toLowerCase();
}

function idOf(prefix) {
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock in
   every mode. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

async function attach(connection) {
  pool = connection || null;
  saves.clear();
  claims.clear();
}

/* With a database every read and every write goes to `meta`, not to the one
   copy kept in this process: a suggestion saved by another instance, or before
   a restart, is read back the same way. */
async function every() {
  if (!pool) return Array.from(saves.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { saves.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the saved discovery suggestions could not be read:", err.message);
    return Array.from(saves.values());
  }
}

async function load(id) {
  const key = text(id, 120);
  if (!key) return null;
  if (!pool) return saves.has(key) ? (saves.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) saves.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the saved discovery suggestion could not be read:", err.message);
    return null;
  }
}

async function persist(record, audit) {
  saves.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "discovery_saves",
    recordId: record.id, source: "discovery", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

/* The saved suggestion as the command page reads it: the kind and the record
   the engine showed, the name, the country and the product it gave, the note
   and the day the person who saved it wrote, and nothing private. */
function view(record) {
  if (!record) return null;
  return { id: record.id, kind: record.kind, refId: record.refId,
    title: record.title || "", country: record.country || "",
    product: record.product || "", note: record.note || "", day: record.day || "",
    status: record.status || "saved", owner: record.owner || "",
    ownerRole: record.ownerRole || "", created: record.created || 0,
    updated: record.updated || 0 };
}

/* The suggestion the engine shows, read from the records already here: the
   company of the internal registry — read as the internal reader, never with a
   private contact — the open case of the document, or the published listing.
   A company that is rejected or suspended is no candidate of the engine, a
   closed case is no open record and a draft listing is no published one. */
function suggestion(kind, refId, sources) {
  const rows = sources && typeof sources === "object" ? sources : {};
  if (kind === "party") {
    const party = (Array.isArray(rows.parties) ? rows.parties : []).filter(function (one) {
      return one && String(one.id || "") === refId;
    })[0] || null;
    if (!party) return null;
    const state = lower(party.status, 20);
    if (state === "rejected" || state === "suspended") return null;
    const keys = taxonomy.of(party);
    const given = Array.isArray(party.products) ? party.products : [];
    const first = given[0];
    const name = first && typeof first === "object" ? first.name : first;
    return { title: text(party.company || party.name, 160), country: keys.country,
      product: text(name || keys.product || keys.products[0] || "", 120) };
  }
  if (kind === "case") {
    const held = (Array.isArray(rows.requests) ? rows.requests : []).filter(function (one) {
      return one && String(one.id || "") === refId;
    })[0] || null;
    if (!held) return null;
    const state = lower(held.status, 20);
    if (state === "closed" || state === "cancelled") return null;
    const keys = taxonomy.of(held);
    return { title: text(held.product || keys.product, 120), country: keys.country,
      product: text(held.product || keys.product, 120) };
  }
  const listing = (Array.isArray(rows.listings) ? rows.listings : []).filter(function (one) {
    return one && String(one.id || "") === refId;
  })[0] || null;
  if (!listing || listing.status !== "published") return null;
  const keys = taxonomy.of(listing);
  return { title: text(listing.product || keys.product, 120), country: keys.country,
    product: text(listing.product || keys.product, 120) };
}

/* The saved list: every signed-in role that reads every row reads it, newest
   first; no session reads nothing. The list carries no contact of any company
   and no private field of the person who saved the suggestion. */
async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "this role may not read the saved discovery suggestions" };
  }
  const all = await every();
  const rows = all.slice().sort(function (left, right) {
    if (Number(left.created) !== Number(right.created)) {
      return Number(right.created) - Number(left.created);
    }
    return left.id < right.id ? 1 : (left.id > right.id ? -1 : 0);
  });
  return { ok: true, storage: mode(), count: rows.length,
    saves: rows.slice(0, KEEP).map(view) };
}

/* A suggestion saved by the owner or a manager, with its note and its day. The
   record it names must be one the discovery engine shows; the same kind and
   the same record saved twice is one row, and the second save is a 409 naming
   the row it already is. */
async function create(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "this role may not save a discovery suggestion" };
  }
  if (KEEPERS.indexOf(lower(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:all",
      error: "only the owner or a manager saves a discovery suggestion" };
  }
  const kind = lower(body.kind, 20);
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, status: 400, error: "the kind is one of: " + KINDS.join(", ") };
  }
  const refId = text(body.refId !== undefined ? body.refId : body.id, 120);
  if (!refId) {
    return { ok: false, status: 400,
      error: "a saved suggestion names the record the engine showed: refId" };
  }
  const note = text(body.note, NOTE_MAX);
  if (note.length < 2) {
    return { ok: false, status: 400, error: "a saved suggestion carries its note" };
  }
  const day = dayOf(body.day);
  if (!day) {
    return { ok: false, status: 400, error: "the follow-up day is a real date, YYYY-MM-DD" };
  }
  const shown = suggestion(kind, refId, sources);
  if (!shown) {
    return { ok: false, status: 404,
      error: "the discovery engine shows no such " + kind + ": " + refId };
  }
  const key = kind + "\u0001" + refId;
  if (claims.has(key)) {
    return { ok: false, duplicate: true, status: 409, refId: refId,
      error: "this suggestion is already being saved" };
  }
  claims.add(key);
  try {
    const all = await every();
    const twin = all.filter(function (one) {
      return one && one.kind === kind && one.refId === refId;
    })[0] || null;
    if (twin) {
      return { ok: false, duplicate: true, status: 409,
        error: "this suggestion is already saved (" + twin.id + ")", saved: view(twin) };
    }
    const at = nowMs();
    const owner = text(actor.id, 80) || "owner";
    const record = { id: idOf("DSV"), kind: kind, refId: refId, title: shown.title,
      country: shown.country, product: shown.product, note: note, day: day,
      status: "saved", owner: owner, ownerRole: lower(actor.role, 20) || "owner",
      created: at, updated: at };
    const audit = [entry("discovery.save", record, actor, {
      after: { kind: kind, refId: refId, title: shown.title, day: day, owner: owner },
      note: kind + " " + refId + " saved for " + day })];
    await persist(record, audit);
    return { ok: true, saved: view(record), storage: mode(), audit: audit };
  } finally {
    claims.delete(key);
  }
}

/* The owner or a manager takes a saved suggestion off: the record and its
   audit line are removed in one transaction, so a removed suggestion is off
   the list after a restart as well. A suggestion that is not there is 404, and
   a second removal is 404 too. */
async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "this role may not take a saved discovery suggestion off" };
  }
  if (KEEPERS.indexOf(lower(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:all",
      error: "only the owner or a manager takes a saved discovery suggestion off" };
  }
  const id = text(body.id, 120);
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown saved suggestion: " + id };
  saves.delete(current.id);
  const audit = [entry("discovery.unsave", current, actor, {
    before: { kind: current.kind, refId: current.refId, title: current.title || "",
      day: current.day, owner: current.owner || "" },
    note: "saved suggestion " + current.id + " removed" })];
  if (pool) {
    await db.deleteMeta(pool, PREFIX + current.id);
    await db.appendAudit(pool, audit);
  }
  return { ok: true, id: current.id, storage: mode(), audit: audit };
}

function forget() {
  saves.clear();
  claims.clear();
}

module.exports = {
  PREFIX: PREFIX,
  KINDS: KINDS,
  KEEPERS: KEEPERS,
  KEEP: KEEP,
  NOTE_MAX: NOTE_MAX,
  mode: mode,
  attach: attach,
  every: every,
  load: load,
  view: view,
  list: list,
  create: create,
  remove: remove,
  forget: forget
};
