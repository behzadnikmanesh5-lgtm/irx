/* IRX — the logistics register and the cargo beacon: one shipment of one deal,
   its own record with the events on the way. One record per shipment in the
   `meta` table under `irx:ship:<id>`, written whole with its audit line.

   The line this file keeps: a simulated event is never shown as a recorded one.
   Every event states whether it is simulated or recorded, the answer counts the
   two apart, and a shipment with only simulated events says so on its own view.
   The forward chain is booked → in_transit → customs → delivered; a delayed or
   cancelled shipment is a side state with its reason, and delivered or cancelled
   is final (nothing moves after it). No tracker is called here: a recorded event
   is entered by a person, a simulated one is labelled. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:ship:";
const MODES = ["sea", "air", "road", "rail"];
const CHAIN = ["booked", "in_transit", "customs", "delivered"];
const SIDES = ["delayed", "cancelled"];
const KEEP = 200;

let pool = null;
const ships = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf() {
  return "SHP-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  ships.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return ships.has(key) ? (ships.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) ships.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the shipment could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(ships.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { ships.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the shipments could not be read:", err.message);
    return Array.from(ships.values());
  }
}

async function save(record, audit) {
  ships.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "shipments",
    recordId: record.id, source: "logistics" }, extra || {});
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

function deniedOwn(why) {
  return { ok: false, status: 403, permission: "records:own", error: why };
}

function everything(actor) {
  return rbac.allows(actor && actor.role, "records:all");
}

/* The deals this account owns, from the document rows the route hands in: a
   supplier account by its supplier id (records:own) and any other scoped
   account by the stable account id in `ownerId`. A deal with neither link is
   the owner's own and is not read or changed by a scoped account. */
function ownDeals(actor, rows) {
  const out = {};
  const supplier = actor && actor.role === "supplier";
  const supplierId = String((actor && actor.supplierId) || "");
  const id = String((actor && actor.id) || "");
  (Array.isArray(rows) ? rows : []).forEach(function (one) {
    if (!one || !one.id) return;
    if (supplier) {
      if (supplierId && String(one.supplierId || "") === supplierId) out[String(one.id)] = true;
      return;
    }
    if (id && String(one.ownerId || "") === id) out[String(one.id)] = true;
  });
  return out;
}

function view(record) {
  if (!record) return null;
  const list = Array.isArray(record.events) ? record.events : [];
  const simulated = list.filter(function (one) { return one.simulated === true; }).length;
  return { id: record.id, dealId: record.dealId, mode: record.mode,
    origin: record.origin, destination: record.destination,
    carrier: record.carrier, trackingRef: record.trackingRef,
    status: record.status, statusReason: record.statusReason || "",
    events: list.slice(0, KEEP).map(function (one) { return Object.assign({}, one); }),
    simulatedEvents: simulated, recordedEvents: list.length - simulated,
    onlySimulated: list.length > 0 && simulated === list.length,
    created: record.created, updated: record.updated };
}

async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "service:write")) return denied("service:write");
  const dealId = text(body.dealId, 80);
  if (!dealId) return { ok: false, error: "a shipment belongs to a deal: dealId" };
  /* A role without records:all books a shipment of its own deal only: the deal
     of another account is refused before anything is written. */
  if (!everything(actor)) {
    const mine = ownDeals(actor, body.deals);
    if (!mine[dealId]) return deniedOwn("this deal belongs to another account");
  }
  const transit = text(body.mode, 20).toLowerCase() || "sea";
  if (MODES.indexOf(transit) === -1) {
    return { ok: false, error: "a shipment travels by " + MODES.join(", ") };
  }
  const origin = text(body.origin, 120);
  const destination = text(body.destination, 120);
  if (!origin || !destination) {
    return { ok: false, error: "a shipment names its origin and its destination" };
  }
  if (typeof body.simulated !== "boolean") {
    return { ok: false, error: "say whether the event is simulated (true) or recorded (false)" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const record = { id: idOf(), dealId: dealId, mode: transit, origin: origin,
    destination: destination, carrier: text(body.carrier, 120),
    trackingRef: text(body.trackingRef, 120), status: "booked", statusReason: "",
    by: by, created: at, updated: at,
    events: [{ at: at, code: "booked", place: origin, note: "",
      simulated: body.simulated, by: by }] };
  const audit = [entry("shipment.create", record, { after: { dealId: dealId,
    mode: transit, origin: origin, destination: destination,
    simulated: body.simulated }, note: dealId })];
  await save(record, audit);
  return { ok: true, shipment: view(record), storage: mode(), audit: audit };
}

async function event(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  /* The company's role writes through service:write. A supplier account records
     an event of its own shipment only: the shipment's deal must carry its own
     supplier id (records:own), and every other role or deal is refused. A scoped
     account with service:write (the sales desk) records an event of the shipment
     of a deal it owns and no other. It writes an event and nothing else —
     creating a shipment, changing its fields or touching another account's
     shipment stays the company's or the deal's own account. */
  if (!rbac.allows(actor.role, "service:write")) {
    if (!(rbac.allows(actor.role, "records:own") && actor.supplierId)) {
      return denied("service:write");
    }
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown shipment" };
  if (!everything(actor)) {
    const mine = ownDeals(actor, body.deals);
    if (!mine[String(record.dealId || "")]) {
      return deniedOwn("this shipment belongs to another account");
    }
  }
  if (record.status === "delivered" || record.status === "cancelled") {
    return { ok: false, error: "the shipment is " + record.status + ": nothing moves after it" };
  }
  const code = text(body.code, 20).toLowerCase();
  const next = CHAIN.indexOf(record.status) + 1;
  const sideways = SIDES.indexOf(code) !== -1;
  if (!sideways) {
    if (CHAIN.indexOf(code) === -1) {
      return { ok: false, error: "an event is " + CHAIN.slice(1).join(", ") + ", delayed or cancelled" };
    }
    if (CHAIN.indexOf(code) !== next) {
      return { ok: false, error: "the next step is " + CHAIN[next] };
    }
  }
  if (typeof body.simulated !== "boolean") {
    return { ok: false, error: "say whether the event is simulated (true) or recorded (false)" };
  }
  const reason = text(body.reason, 200);
  if (sideways && !reason) return { ok: false, error: "a " + code + " shipment needs its reason" };
  const at = Number(body.at) || nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const place = text(body.place, 120) || (code === "delivered" ? record.destination : "");
  record.events.unshift({ at: at, code: code, place: place, note: text(body.note, 200),
    reason: reason, simulated: body.simulated, by: by });
  record.events = record.events.slice(0, KEEP);
  record.status = code;
  if (sideways) record.statusReason = reason;
  record.updated = at;
  const audit = [entry("shipment." + code, record, { before: { status: code === "cancelled" ? record.status : "" },
    after: { status: code, place: place, simulated: body.simulated }, note: reason })];
  await save(record, audit);
  return { ok: true, shipment: view(record), storage: mode(), audit: audit };
}

async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  const dealId = text(body.dealId, 80);
  /* The way the shipment travels narrows the register: one of the four, and a
     word outside the four is refused, never ignored. */
  const travel = text(body.mode, 20).toLowerCase();
  if (travel && MODES.indexOf(travel) === -1) {
    return { ok: false, status: 400, error: "a shipment travels by " + MODES.join(", ") };
  }
  /* A role that reads every row reads the whole register. A supplier account
     reads the shipments of the deals whose supplier is its own supplier id
     (records:own), and any other scoped account the shipments of the deals it
     owns by `ownerId`: a shipment has no supplier or owner field of its own, so
     it is placed by its deal. Any other role is refused. */
  let scoped = false;
  if (!everything(who)) {
    if (!rbac.allows(who.role, "records:own")) return denied("service:read");
    if (who.role === "supplier") {
      if (!who.supplierId) return denied("service:read");
    } else if (!who.id) {
      return denied("service:read");
    }
    scoped = true;
  }
  const mineDeals = scoped ? ownDeals(who, body.deals) : {};
  const rows = (await every()).filter(function (one) {
    if (dealId && one.dealId !== dealId) return false;
    if (travel && one.mode !== travel) return false;
    if (scoped && !mineDeals[one.dealId]) return false;
    return true;
  }).sort(function (left, right) { return Number(right.updated || 0) - Number(left.updated || 0); });
  return { ok: true, storage: mode(), scoped: scoped,
    filters: { dealId: dealId, mode: travel },
    shipments: rows.slice(0, 200).map(view) };
}

function forget() {
  ships.clear();
}

module.exports = { PREFIX: PREFIX, MODES: MODES, CHAIN: CHAIN, SIDES: SIDES,
  mode: mode, attach: attach, load: load, view: view, create: create, event: event,
  list: list, forget: forget };
