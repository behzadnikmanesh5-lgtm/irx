/* IRX — the country restrictions the owner keeps: one record per country, with
   an optional list of trade paths and the reason the owner wrote. A restricted
   country is refused when a case is opened, when an offer is recorded and when a
   party is created — 403 with rule `country-restricted` — and the refusal is
   written in the Audit trail. Only the owner adds or takes a restriction off;
   any signed-in account reads the list. Nothing here blocks a record quietly
   or changes one; a country with no record is open as it was. */

const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:restriction:";
const PATHS = ["domestic", "export", "import", "service"];
const KEEP = 400;
const WRITER = "owner";

let pool = null;
const rows = new Map();

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function mode() {
  return pool ? "postgres" : "memory";
}

async function attach(connection) {
  pool = connection || null;
  rows.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return rows.has(key) ? (rows.get(key) || null) : null;
  try {
    const found = (await db.readMeta(pool, PREFIX + key))
      .filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) rows.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the restriction could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(rows.values());
  try {
    const listed = await db.readMeta(pool, PREFIX);
    const out = [];
    listed.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { rows.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the restrictions could not be read:", err.message);
    return Array.from(rows.values());
  }
}

async function persist(record, audit) {
  rows.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "restrictions",
    recordId: record.id, source: "restriction",
    actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return { id: record.id, country: record.country, paths: (record.paths || []).slice(),
    reason: record.reason || "", addedBy: record.addedBy || "",
    addedAt: record.addedAt || 0 };
}

async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the country restrictions" };
  }
  const country = text(body.country, 20).toUpperCase();
  const path = text(body.path, 20).toLowerCase();
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400, error: "the trade path is one of: " + PATHS.join(", ") };
  }
  const all = await every();
  const kept = all.filter(function (one) {
    if (country && one.country !== country) return false;
    if (path && one.paths && one.paths.length && one.paths.indexOf(path) === -1) return false;
    return true;
  }).sort(function (left, right) {
    return left.country < right.country ? -1 : (left.country > right.country ? 1 : 0);
  });
  return { ok: true, storage: mode(), paths: PATHS.slice(), count: kept.length,
    restrictions: kept.slice(0, KEEP).map(view) };
}

async function add(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (String(actor.role || "") !== WRITER) {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner adds a country restriction" };
  }
  const country = text(body.country, 20).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    return { ok: false, status: 400, error: "the country is a two-letter code (e.g. IR)" };
  }
  const reason = text(body.reason, 300);
  if (!reason) return { ok: false, status: 400, error: "a restriction needs its reason" };
  let paths = [];
  if (body.paths !== undefined && body.paths !== null && body.paths !== "") {
    const raw = Array.isArray(body.paths) ? body.paths : String(body.paths).split(",");
    paths = raw.map(function (one) { return text(one, 20).toLowerCase(); }).filter(Boolean);
    const bad = paths.filter(function (one) { return PATHS.indexOf(one) === -1; });
    if (bad.length) return { ok: false, status: 400, error: "the trade path is one of: " + PATHS.join(", ") };
    paths = paths.filter(function (one, index) { return paths.indexOf(one) === index; });
  }
  const id = "RST-" + country;
  if (await load(id)) {
    return { ok: false, conflict: true, status: 409,
      error: "a restriction for " + country + " is already kept (" + id + ")" };
  }
  const at = Date.now();
  const record = { id: id, country: country, paths: paths, reason: reason,
    addedBy: text(actor.id, 80) || "owner", addedAt: at };
  const audit = [entry("restriction.add", record, actor,
    { after: { country: country, paths: paths, reason: reason }, note: reason })];
  await persist(record, audit);
  return { ok: true, restriction: view(record), storage: mode(), audit: audit };
}

async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (String(actor.role || "") !== WRITER) {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner takes a country restriction off" };
  }
  const id = text(body.id || (body.country ? "RST-" + text(body.country, 20).toUpperCase() : ""), 80);
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown restriction: " + id };
  rows.delete(current.id);
  const audit = [entry("restriction.remove", current, actor, {
    before: { country: current.country, paths: current.paths,
      reason: current.reason },
    note: "restriction of " + current.country + " removed" })];
  if (pool) {
    await db.deleteMeta(pool, PREFIX + current.id);
    await db.appendAudit(pool, audit);
  }
  return { ok: true, id: current.id, storage: mode(), audit: audit };
}

/* Is this country restricted for this trade path? A record with no path keeps
   the country restricted on every path; a record with paths is read for the
   path it names. No record for the country leaves it open. */
async function screen(input) {
  const body = input && typeof input === "object" ? input : {};
  const country = text(body.country, 20).toUpperCase();
  const path = text(body.path, 20).toLowerCase();
  if (!country) return { ok: true, blocked: false, country: "", path: path };
  const found = await load("RST-" + country);
  if (!found) return { ok: true, blocked: false, country: country, path: path };
  const ways = Array.isArray(found.paths) ? found.paths : [];
  if (ways.length && path && ways.indexOf(path) === -1) {
    return { ok: true, blocked: false, country: country, path: path };
  }
  return { ok: false, blocked: true, status: 403, rule: "country-restricted",
    country: country, path: path, restricted: view(found),
    error: "country " + country + " is restricted: " + (found.reason || "") +
      " (rule country-restricted)" };
}

function forget() {
  rows.clear();
}

module.exports = { PREFIX: PREFIX, PATHS: PATHS, mode: mode, attach: attach,
  load: load, every: every, view: view, list: list, add: add, remove: remove,
  screen: screen, forget: forget };
