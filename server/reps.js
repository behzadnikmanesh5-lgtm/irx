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
/* One page of the network, and the ceiling of what a single page carries: a
   long registry is read page by page and never all at once in one answer. */
const PAGE_SIZE = 20;
const PAGE_MAX = 100;
/* The most rows the dashboard of one representative carries per list. */
const DASH_KEEP = 50;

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

/* The records this caller may read: every one for a role that reads every row,
   and for a representative its own record only — a repId it asks for never
   widens it. A representative whose agreement is suspended or ended reads
   nothing of the network at once: its own account reads no record of it, and
   the owner still reads it. */
async function visible(who) {
  await load();
  if (!who || !rbac.allows(who.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not read the representatives" };
  }
  const all = Array.from(reps.values());
  if (rbac.allows(who.role, "records:all")) return { ok: true, rows: all };
  if (!who.repId) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this account is not linked to a representative, so it has no record here" };
  }
  const own = find(who.repId);
  if (!own) return { ok: true, rows: [] };
  if (["suspended", "inactive"].indexOf(own.status) !== -1) {
    return { ok: true, rows: [],
      withheld: [{ why: "this representative is " + own.status +
        ": its access to the network is ended" }] };
  }
  return { ok: true, rows: [own] };
}

/* Every visible record, with no page cut: the counting views of the network
   use this one, so a page never shrinks a number. */
async function all(who) {
  const seen = await visible(who);
  if (!seen.ok) return seen;
  const out = { ok: true, storage: mode(), representatives: seen.rows.map(view) };
  if (seen.withheld) out.withheld = seen.withheld;
  return out;
}

/* The network by country, region and status, with a search over name, email,
   region and products, and one page of the answer:
   - a country that is not two letters and a status outside the road are
     refused with 400, never ignored;
   - the filters narrow only what the caller may already read (a filter never
     widens a representative's own record to another one);
   - one page carries at most PAGE_MAX rows, and an answer names its total,
     its page and how many pages there are. */
async function list(who) {
  const seen = await visible(who);
  if (!seen.ok) return seen;
  const country = text(who && who.country, 80).toUpperCase();
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400, error: "the country is two letters: AE, TR…" };
  }
  const status = text(who && who.status, 20);
  if (status && STATUSES.indexOf(status) === -1) {
    return { ok: false, status: 400, error: "the status is one of: " + STATUSES.join(", ") };
  }
  const region = text(who && who.region, 80);
  const q = text(who && who.q, 120);
  const wantedRegion = region.toLowerCase();
  const wantedText = q.toLowerCase();
  const rows = seen.rows.filter(function (one) {
    if (country && String(one.country || "").toUpperCase() !== country) return false;
    if (status && one.status !== status) return false;
    if (wantedRegion && String(one.region || "").toLowerCase() !== wantedRegion) return false;
    if (wantedText) {
      const hay = [one.name, one.email, one.country, one.region, one.products || ""]
        .join(" ").toLowerCase();
      if (hay.indexOf(wantedText) === -1) return false;
    }
    return true;
  });
  const askedLimit = Number(who && who.limit);
  const limit = isFinite(askedLimit) && askedLimit >= 1
    ? Math.min(Math.floor(askedLimit), PAGE_MAX) : PAGE_SIZE;
  const askedPage = Number(who && who.page);
  const page = isFinite(askedPage) && askedPage >= 1 ? Math.floor(askedPage) : 1;
  const total = rows.length;
  const pages = total ? Math.ceil(total / limit) : 0;
  const start = (page - 1) * limit;
  const out = { ok: true, storage: mode(), representatives: rows.slice(start, start + limit).map(view),
    total: total, page: page, pages: pages, limit: limit,
    filters: { country: country, region: region, status: status, q: q } };
  if (seen.withheld) out.withheld = seen.withheld;
  return out;
}

/* The dashboard of one representative: its own record, the customers and the
   missions the owner gave it, the opportunities of its customers (the cases
   opened for them) and the introductions approved for it. Everything here is a
   reading of the records handed in: nothing is changed, nothing is estimated.
   - a representative reads its own dashboard only: another repId it names is
     refused with 403, and an account not linked to a representative has none;
   - a role that reads every row names the representative it reads, and a
     missing repId is refused with 400 and an unknown one with 404;
   - a representative whose agreement is suspended or ended reads nothing of
     the network: its dashboard is withheld and every list is empty. */
function dashboard(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not read a representative's dashboard" };
  }
  const broad = rbac.allows(who.role, "records:all");
  const asked = text(body.repId, 80);
  if (!broad) {
    if (!who.repId) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this account is not linked to a representative, so it has no dashboard" };
    }
    if (asked && asked !== String(who.repId)) {
      return { ok: false, status: 403, permission: "records:own",
        error: "another representative's dashboard is not yours to read" };
    }
  } else if (!asked) {
    return { ok: false, status: 400, error: "the dashboard names its representative: repId" };
  }
  const id = broad ? asked : String(who.repId);
  const record = find(id);
  const empty = { repId: id, record: null, customers: [], missions: [],
    opportunities: [], introductions: [],
    counts: { customers: 0, missions: 0, opportunities: 0, introductions: 0 } };
  if (!record) {
    if (!broad) return Object.assign({ ok: true, storage: mode() }, empty);
    return { ok: false, status: 404, error: "unknown representative: " + id };
  }
  if (!broad && ["suspended", "inactive"].indexOf(record.status) !== -1) {
    return Object.assign({ ok: true, storage: mode(), scope: "own" }, empty, {
      withheld: [{ why: "this representative is " + record.status +
        ": its access to the network is ended" }] });
  }
  const buyers = Array.isArray(body.buyers) ? body.buyers : [];
  const requests = Array.isArray(body.requests) ? body.requests : [];
  const approvals = Array.isArray(body.approvals) ? body.approvals : [];
  const live = function (list) {
    return list.filter(function (one) { return one && !one.removed; });
  };
  /* A customer is the buyer record the owner gave this representative: its own
     title and the buyer's follow-up state in the records, read as they are. */
  const customerIds = {};
  const customers = live(record.customers).map(function (one) {
    const recordId = text(one.recordId, 80);
    customerIds[recordId] = true;
    const row = buyers.filter(function (buy) { return buy && buy.id === recordId; })[0] || null;
    return { id: recordId, title: text(one.title, 160), at: Number(one.at) || 0,
      company: row ? text(row.company, 160) : "",
      stage: row ? text(row.stage, 40) : "",
      verified: row ? Boolean(row.verified) : false,
      value: row ? (Number(row.value) || 0) : 0 };
  });
  const missions = live(record.missions).map(function (one) {
    return { id: text(one.recordId, 80), title: text(one.title, 160), at: Number(one.at) || 0 };
  });
  /* The opportunities of the representative: the cases opened for its own
     customers. The fields are the buyer's own reading of the case — never the
     supplier's numbers or another account's names. */
  const opportunities = requests.filter(function (one) {
    return one && customerIds[String(one.buyerId || "")];
  }).map(function (one) {
    return { id: text(one.id, 80), code: text(one.code, 60), product: text(one.product, 160),
      qty: one.qty === undefined ? "" : one.qty, unit: text(one.unit, 20),
      status: text(one.status, 40), path: text(one.path, 20),
      destCountry: text(one.destCountry, 2).toUpperCase() };
  }).slice(0, DASH_KEEP);
  /* The introductions approved for this representative only: one reward of one
     approval, with its side, its share and the day it was approved. */
  const introductions = [];
  approvals.forEach(function (approval) {
    if (!approval || typeof approval !== "object") return;
    const rewards = Array.isArray(approval.rewards) ? approval.rewards : [];
    const named = (Array.isArray(approval.attributions) ? approval.attributions : [])
      .filter(function (one) { return one && text(one.repId, 80) === id; })[0] || null;
    rewards.forEach(function (reward) {
      if (!reward || text(reward.repId, 80) !== id) return;
      introductions.push({ dealId: text(approval.dealId, 80),
        eventId: text(approval.eventId, 80), side: text(reward.side, 20),
        minor: Number(reward.minor) || 0, currency: text(approval.currency, 3).toUpperCase(),
        state: text(approval.state, 20) || "payable",
        approvedAt: named ? Number(named.approvedAt) || 0 : 0,
        partyId: named ? text(named.partyId, 80) : "" });
    });
  });
  introductions.sort(function (left, right) {
    if (right.approvedAt !== left.approvedAt) return right.approvedAt - left.approvedAt;
    if (left.dealId !== right.dealId) return left.dealId < right.dealId ? -1 : 1;
    return left.side < right.side ? -1 : (left.side > right.side ? 1 : 0);
  });
  return { ok: true, storage: mode(), scope: broad ? "all" : "own", repId: id,
    record: view(record), customers: customers, missions: missions,
    opportunities: opportunities, introductions: introductions.slice(0, DASH_KEEP),
    counts: { customers: customers.length, missions: missions.length,
      opportunities: opportunities.length, introductions: introductions.length },
    note: "the dashboard of one representative: its own record, the customers and " +
      "missions the owner gave it, the cases of its own customers and the " +
      "introductions approved for it; nothing is changed here" };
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
  const country = text(body.country, 80).toUpperCase();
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
  let repId = idOf();
  while (reps.has(repId)) repId = idOf();
  const record = {
    id: repId,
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
  PAGE_SIZE: PAGE_SIZE,
  PAGE_MAX: PAGE_MAX,
  DASH_KEEP: DASH_KEEP,
  mode: mode,
  attach: attach,
  load: load,
  view: view,
  find: find,
  all: all,
  list: list,
  dashboard: dashboard,
  create: create,
  move: move,
  assign: assign,
  unassign: unassign,
  commission: commission,
  performance: performance,
  forget: forget,
  PREFIX: PREFIX
};
