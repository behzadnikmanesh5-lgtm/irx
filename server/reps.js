/* IRX — the independent representatives: one person per country and region, their
   status, the customers and missions the owner gives them, their commission and the
   record of what they did.

   Where a representative lives: one JSON record per representative in the `meta`
   table (`irx:rep:<repId>`), written whole with its audit line in one transaction.
   A representative is not a row of the document: it is a registry of people, and the
   customers and missions it is given are rows of the document that carry its
   `repId`, so server/scope.js is the one that says which of them it reads.

   What is enforced here, not in a page:
   - a status only moves along the one road, and a suspension or an ending needs its
     reason: Registered → Under Review → Approved → Active → Suspended / Inactive;
   - only an approved representative becomes active, and one that is not active is
     given no customer and no mission;
   - a customer belongs to one representative: a second assignment of the same
     customer is refused, and taking one away needs its reason and keeps history;
   - the commission is the owner's own term, fixed or percent, never a rep's;
   - a representative reads its own record and no other, whatever id it sends. */

const crypto = require("crypto");
const rbac = require("./rbac.js");
const db = require("./db.js");

const PREFIX = "irx:rep:";
const STATUSES = ["registered", "under_review", "approved", "active", "suspended", "inactive"];
const MOVES = {
  registered: ["under_review", "inactive"],
  under_review: ["approved", "registered", "inactive"],
  approved: ["active", "inactive"],
  active: ["suspended", "inactive"],
  suspended: ["active", "inactive"],
  inactive: []
};
const COUNTRIES = /^[A-Z]{2}$/;
const KINDS = ["customer", "mission"];

let pool = null;
const reps = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function amount(value) {
  const n = Number(String(value === null || value === undefined ? "" : value)
    .replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : null;
}

function idOf() {
  return "REP-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  reps.clear();
}

async function load() {
  if (!pool) return;
  /* Read on every call, not once per process: a representative written by a
     second instance, or before a restart, was invisible to a copy read once, and a
     save from that copy could overwrite it. */
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    reps.clear();
    next.forEach(function (record, id) { reps.set(id, record); });
  } catch (err) {
    console.error("[irx] representatives could not be read:", err.message);
  }
}

async function save(record, audit) {
  reps.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "representatives",
    recordId: record.id, source: "rep" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    country: record.country,
    region: record.region,
    languages: record.languages,
    status: record.status,
    active: record.status === "active",
    reason: record.reason || "",
    commission: record.commission,
    customers: record.customers.filter(function (one) { return !one.removed; }).length,
    missions: record.missions.filter(function (one) { return !one.removed; }).length,
    created: record.created,
    updated: record.updated,
    history: (record.history || []).slice(0, 20)
  };
}

function find(id) {
  return reps.get(String(id || "")) || null;
}

/* A representative reads its own record and no other: an owner (or a role that
   reads every row) reads all, and a caller who is a representative is given its own
   whatever id it asked for — there is no parameter that widens it. */
async function list(who) {
  await load();
  if (!who || !rbac.allows(who.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not read the representatives" };
  }
  const all = Array.from(reps.values());
  if (rbac.allows(who.role, "records:all")) {
    return { ok: true, storage: mode(), representatives: all.map(view) };
  }
  if (!who.repId) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this account is not linked to a representative, so it has no record here" };
  }
  const own = find(who.repId);
  if (!own) return { ok: true, storage: mode(), representatives: [] };
  /* A representative that is suspended or ended has no access to the network at
     once: its own account reads no record of it, and the owner still reads it. */
  if (["suspended", "inactive"].indexOf(own.status) !== -1) {
    return { ok: true, storage: mode(), representatives: [],
      withheld: [{ why: "this representative is " + own.status +
        ": its access to the network is ended" }] };
  }
  return { ok: true, storage: mode(), representatives: [view(own)] };
}

async function create(input, by) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(body.role, "rep:write")) {
    return { ok: false, status: 403, permission: "rep:write",
      error: "this role may not create a representative" };
  }
  const name = text(body.name, 80);
  const email = text(body.email, 160).toLowerCase();
  const country = text(body.country, 2).toUpperCase();
  const region = text(body.region, 80);
  if (name.length < 2) return { ok: false, error: "a name is required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "a valid email is required" };
  }
  if (!COUNTRIES.test(country)) {
    return { ok: false, error: "a country is two letters: IR, AE, TR…" };
  }
  const twin = Array.from(reps.values()).filter(function (one) {
    return one.email === email;
  })[0];
  if (twin) {
    return { ok: false, duplicate: true,
      error: "this address is already a representative (" + twin.id + ")" };
  }
  const at = nowMs();
  const record = {
    id: idOf(),
    name: name,
    email: email,
    country: country,
    region: region,
    languages: (Array.isArray(body.languages) ? body.languages : []).slice(0, 6)
      .map(function (one) { return text(one, 20).toLowerCase(); }).filter(Boolean),
    products: text(body.products, 200),
    status: "registered",
    reason: "",
    commission: { mode: "percent", value: 0, currency: "USD" },
    customers: [],
    missions: [],
    created: at,
    createdBy: text(by, 80) || "owner",
    updated: at,
    history: [{ at: at, by: text(by, 80) || "owner", to: "registered",
      note: "the representative was registered" }]
  };
  const audit = [entry("rep.create", record, { after: { name: name,
    country: country, region: region }, note: name })];
  await save(record, audit);
  return { ok: true, representative: view(record), storage: mode(), audit: audit };
}


/* The status walks the one road: an unknown step is refused, a step that is not the
   next one is refused, and a suspension or an ending keeps its reason. */
async function move(input, by) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(body.role, "rep:write")) {
    return { ok: false, status: 403, permission: "rep:write",
      error: "this role may not change a representative's status" };
  }
  const record = find(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown representative" };
  const status = text(body.status, 20);
  if (STATUSES.indexOf(status) === -1) {
    return { ok: false, error: "the status is one of: " + STATUSES.join(", ") };
  }
  if ((MOVES[record.status] || []).indexOf(status) === -1) {
    return { ok: false,
      error: "a representative that is " + record.status + " does not become " + status };
  }
  const note = text(body.reason, 200);
  if (["suspended", "inactive"].indexOf(status) !== -1 && !note) {
    return { ok: false, error: "a " + status + " representative needs its reason" };
  }
  const before = record.status;
  record.status = status;
  record.reason = status === "suspended" || status === "inactive" ? note : "";
  record.updated = nowMs();
  record.history.unshift({ at: record.updated, by: text(by, 80) || "owner",
    from: before, to: status, note: note });
  const audit = [entry(status === "suspended" ? "rep.suspend" : "rep.status", record, {
    before: { status: before }, after: { status: status }, note: note })];
  await save(record, audit);
  return { ok: true, representative: view(record), storage: mode(), audit: audit };
}

function assigned(record, kind, recordId) {
  const all = kind === "customer" ? record.customers : record.missions;
  return all.filter(function (one) {
    return one.recordId === recordId && !one.removed;
  })[0] || null;
}

/* The owner gives one customer or one mission to one representative: a
   representative that is not active is given nothing, a customer has one
   representative, and a second assignment of the same record is refused. */
async function assign(input, by) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(body.role, "rep:write")) {
    return { ok: false, status: 403, permission: "rep:write",
      error: "this role may not assign a record to a representative" };
  }
  const record = find(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown representative" };
  if (record.status !== "active") {
    return { ok: false,
      error: "a representative that is " + record.status + " is given nothing until it is active" };
  }
  const kind = text(body.kind, 20);
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "a record is a customer or a mission, not " + kind };
  }
  const recordId = text(body.recordId, 80);
  if (!recordId) return { ok: false, error: "name the record it is given" };
  if (assigned(record, kind, recordId)) {
    return { ok: false, duplicate: true,
      error: "this " + kind + " is already given to this representative" };
  }
  const holder = Array.from(reps.values()).filter(function (one) {
    return one.id !== record.id && assigned(one, kind, recordId);
  })[0];
  if (holder) {
    return { ok: false, duplicate: true,
      error: "this " + kind + " belongs to another representative (" + holder.id +
        "): the owner moves it, a second assignment is not made" };
  }
  const at = nowMs();
  const row = { recordId: recordId, title: text(body.title, 160), at: at,
    by: text(by, 80) || "owner", removed: false };
  if (kind === "customer") record.customers.unshift(row);
  else record.missions.unshift(row);
  record.updated = at;
  record.history.unshift({ at: at, by: row.by, to: record.status,
    note: "assigned the " + kind + " " + recordId });
  const audit = [entry("rep.assign", record, {
    recordTable: kind === "customer" ? "buyers" : "missions",
    recordId: recordId, after: { repId: record.id, kind: kind },
    note: row.title || recordId })];
  await save(record, audit);
  return { ok: true, representative: view(record), assigned: row,
    storage: mode(), audit: audit };
}

/* A record is taken from a representative with its reason and stays in the
   history: a customer that moves is moved by the owner, never quietly by a page. */
async function unassign(input, by) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(body.role, "rep:write")) {
    return { ok: false, status: 403, permission: "rep:write",
      error: "this role may not take a record from a representative" };
  }
  const record = find(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown representative" };
  const reason = text(body.reason, 200);
  if (!reason) return { ok: false, error: "taking a record away needs its reason" };
  const kind = text(body.kind, 20);
  const row = KINDS.indexOf(kind) === -1 ? null
    : assigned(record, kind, text(body.recordId, 80));
  if (!row) {
    return { ok: false, status: 404,
      error: "this " + kind + " is not given to this representative" };
  }
  row.removed = true;
  row.removedReason = reason;
  row.removedAt = nowMs();
  record.updated = row.removedAt;
  record.history.unshift({ at: row.removedAt, by: text(by, 80) || "owner",
    to: record.status,
    note: "took the " + kind + " " + row.recordId + " away: " + reason });
  const audit = [entry("rep.unassign", record, {
    recordTable: kind === "customer" ? "buyers" : "missions",
    recordId: row.recordId, before: { repId: record.id }, after: { repId: "" },
    note: reason })];
  await save(record, audit);
  return { ok: true, representative: view(record), storage: mode(), audit: audit };
}

/* The commission is the owner's own term: a fixed amount or a percentage, in the
   currency the owner names. A representative never sets it. */
async function commission(input, by) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (body.role !== "owner") {
    return { ok: false, status: 403, permission: "rep:write",
      error: "the commission is the owner's own term" };
  }
  const record = find(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown representative" };
  const way = text(body.mode, 20) || "percent";
  if (["percent", "fixed"].indexOf(way) === -1) {
    return { ok: false, error: "the commission is percent or fixed" };
  }
  const value = amount(body.value);
  if (value === null || value < 0) {
    return { ok: false, error: "a commission is a number, 0 or more" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "the commission needs a currency" };
  }
  const before = Object.assign({}, record.commission);
  record.commission = { mode: way, value: value, currency: currency };
  record.updated = nowMs();
  record.history.unshift({ at: record.updated, by: text(by, 80) || "owner",
    to: record.status,
    note: "the commission is " + way + " " + value + " " + currency });
  const audit = [entry("rep.commission", record, { before: before,
    after: record.commission, note: "the owner's own term" })];
  await save(record, audit);
  return { ok: true, representative: view(record), storage: mode(), audit: audit };
}

/* What a representative did: the customers and missions it holds, and what became
   of them. It counts what the document holds and nothing else. */
async function performance(input) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(body.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not read a representative's record" };
  }
  const record = find(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown representative" };
  /* A representative reads its own record only: another id does not widen it. */
  if (!rbac.allows(body.role, "records:all") && body.repId !== record.id) {
    return { ok: false, status: 403, permission: "records:own",
      error: "another representative's record is not yours to read" };
  }
  const live = function (list) {
    return list.filter(function (one) { return !one.removed; });
  };
  return { ok: true, id: record.id, status: record.status,
    customers: live(record.customers).length,
    missions: live(record.missions).length,
    removed: record.customers.length + record.missions.length -
      live(record.customers).length - live(record.missions).length,
    since: record.created, updated: record.updated,
    history: (record.history || []).slice(0, 50) };
}

function forget() {
  reps.clear();
}

module.exports = {
  STATUSES: STATUSES,
  MOVES: MOVES,
  KINDS: KINDS,
  mode: mode,
  attach: attach,
  load: load,
  view: view,
  find: find,
  list: list,
  create: create,
  move: move,
  assign: assign,
  unassign: unassign,
  commission: commission,
  performance: performance,
  forget: forget,
  PREFIX: PREFIX
};
