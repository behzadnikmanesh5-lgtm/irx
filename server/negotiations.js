/* IRX — the negotiation room: one thread per case and per supplier, never mixed.
   The owner runs both sides of the panel; every message names the channel
   account it was written from, is recorded once (the same requestId twice is the
   one event) and is never sent twice. A closed thread takes no message.

   Where it lives: one JSON record per thread in the `meta` table under
   `irx:neg:<id>`, written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a thread names an existing case and a supplier on that case, and the same
     case and supplier are one thread, not two;
   - a message is from the buyer side or the supplier side, from a channel
     account of that side (`account` and `channel` are named), and its text is
     kept; a supplier of another thread, a buyer of another case and any account
     not on the thread are refused it;
   - the owner and the manager read every thread; a supplier account reads its
     own supplier's threads; the account that opened the case reads its own;
     any other account is refused;
   - closing needs its reason, is the owner's or the manager's, is done once,
     and a closed thread takes no message and no second close. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const bypass = require("./bypass.js");
const sanctions = require("./sanctions.js");
/* The one allowed list of channels is the outbox's own: a negotiation message
   names one of the five, and no second list is kept beside it. */
const outbox = require("./outbox.js");

const PREFIX = "irx:neg:";
const SIDES = ["buyer", "supplier"];
const CHANNELS = outbox.CHANNELS;
const CLOSERS = ["owner", "manager"];
const KEEP = 300;
const MAX_EVENTS = 500;

let pool = null;
const threads = new Map();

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
  return "NEG-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function eventId() {
  return "NE-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  threads.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return threads.has(key) ? (threads.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) threads.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the negotiation could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(threads.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { threads.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the negotiations could not be read:", err.message);
    return Array.from(threads.values());
  }
}

async function save(record, audit) {
  threads.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "negotiations",
    recordId: record.id, source: "negotiation" }, extra || {});
}

function denied(why) {
  return { ok: false, status: 403, permission: "negotiation:read", error: why };
}

function view(record) {
  if (!record) return null;
  return Object.assign({}, record, {
    events: (record.events || []).slice(0, KEEP).map(function (one) {
      return Object.assign({}, one);
    })
  });
}

function sees(record, who) {
  if (rbac.allows(who && who.role, "records:all")) return true;
  if (who && who.role === "supplier") {
    return Boolean(who.supplierId) &&
      String(record.supplierId || "") === String(who.supplierId);
  }
  return Boolean(who && who.id) &&
    String(record.ownerId || "") === String(who.id);
}

/* A thread names a case that exists and a supplier on that case; the same case
   and supplier are one thread, not two, and the answer says which it was. */
async function open(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const requestId = text(body.requestId || body.caseId, 80);
  if (!requestId) return { ok: false, status: 400, error: "a negotiation needs its case" };
  const cases = Array.isArray(body.cases) ? body.cases : null;
  const foundCase = cases ? cases.filter(function (one) {
    return one && one.id === requestId;
  })[0] : null;
  if (cases && !foundCase) {
    return { ok: false, status: 404, error: "unknown case: " + requestId };
  }
  if (!rbac.allows(actor.role, "records:all") && foundCase &&
      String(foundCase.ownerId || "") !== String(actor.id || "")) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this case belongs to another account" };
  }
  const supplierId = text(body.supplierId, 80);
  if (!supplierId) return { ok: false, status: 400, error: "a negotiation names its supplier" };
  const supplier = foundCase ? (foundCase.suppliers || []).filter(function (one) {
    return one && one.id === supplierId && one.status !== "removed";
  })[0] : null;
  if (foundCase && !supplier) {
    return { ok: false, status: 404, error: "this supplier is not on the case" };
  }
  const all = await every();
  const twin = all.filter(function (one) {
    return one.requestId === requestId && one.supplierId === supplierId;
  })[0];
  if (twin) return { ok: true, negotiation: view(twin), repeated: true, storage: mode() };
  const at = nowMs();
  /* A supplier held by a sanction flag is carried on the new thread: nothing is
     blocked automatically, and the owner or compliance clears the flag by name. */
  const flagged = supplierId ? await sanctions.flagOf("supplier", supplierId) : null;
  const supplierHeld = Boolean(flagged && flagged.held);
  const record = { id: idOf(), requestId: requestId, supplierId: supplierId,
    ownerId: text(actor.id, 80), status: "open", createdBy: text(actor.id, 80) || "owner",
    created: at, updated: at, closedBy: "", closedAt: 0, closedReason: "", events: [],
    sanctionHold: supplierHeld, sanctionFlag: supplierHeld ? flagged.id : "" };
  const audit = [entry("negotiation.open", record, { note: "case " + requestId })];
  await save(record, audit);
  return { ok: true, negotiation: view(record), repeated: false, storage: mode(),
    sanctionHold: supplierHeld, audit: audit };
}

/* One message in the thread: from the buyer side or the supplier side, from a
   channel account of that side, recorded once for one requestId. */
async function post(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown negotiation" };
  if (!sees(record, actor)) {
    return denied("this negotiation belongs to another account");
  }
  const side = text(body.side, 20).toLowerCase();
  if (SIDES.indexOf(side) === -1) {
    return { ok: false, status: 400, error: "the side is buyer or supplier" };
  }
  if (!rbac.allows(actor.role, "records:all")) {
    if (side === "supplier" &&
        (!actor.supplierId || String(actor.supplierId) !== record.supplierId)) {
      return denied("a supplier writes only the supplier side of its own thread");
    }
    if (side === "buyer" && (!actor.id || String(actor.id) !== String(record.ownerId))) {
      return denied("a buyer writes only the buyer side of its own case");
    }
  }
  if (record.status === "closed") {
    return { ok: false, status: 400, error: "this negotiation is closed" };
  }
  const account = text(body.account, 120);
  if (!account) {
    return { ok: false, status: 400, error: "a message names the channel account it is written from" };
  }
  const channel = text(body.channel, 20).toLowerCase() || "internal";
  if (CHANNELS.indexOf(channel) === -1) {
    return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const message = text(body.text !== undefined ? body.text : body.message, 4000);
  if (!message) return { ok: false, status: 400, error: "a negotiation message needs its text" };
  const requestId = text(body.requestId, 120);
  if (requestId) {
    const earlier = (record.events || []).filter(function (one) {
      return one.requestId === requestId;
    })[0];
    if (earlier) {
      return { ok: true, negotiation: view(record), event: Object.assign({}, earlier),
        repeated: true, storage: mode() };
    }
  }
  const at = nowMs();
  /* A message that carries a way to reach someone round IRX - an e-mail, a
     phone number, a link, a messenger handle, a QR code or a logo - is held
     for review before the other side reads it. The words are kept as written;
     the hold, the signs found, the part that carried them and the decision
     live beside it. One scan: server/bypass.js. */
  const scan = bypass.scan({ text: [message] });
  const flags = scan.flags;
  const held = scan.held;
  const made = { id: eventId(), at: at, side: side, by: text(actor.id, 80),
    role: text(actor.role, 40), account: account, channel: channel, text: message,
    requestId: requestId, held: held, flags: held ? flags : null,
    sources: held ? scan.sources : null,
    decision: "", reviewedBy: "", reviewedAt: 0, reviewReason: "" };
  record.events = Array.isArray(record.events) ? record.events : [];
  record.events.unshift(made);
  record.events = record.events.slice(0, MAX_EVENTS);
  record.updated = at;
  const audit = [entry("negotiation.post", record, { note: side + " message: " + message.slice(0, 60) })];
  await save(record, audit);
  return { ok: true, negotiation: view(record), event: Object.assign({}, made),
    repeated: false, held: held, flags: held ? flags : null, storage: mode(), audit: audit };
}

/* A thread is closed with its reason, by the owner or the manager, once; a closed
   thread takes no message. */
async function close(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (CLOSERS.indexOf(String(actor.role || "")) === -1 &&
      !rbac.allows(actor.role, "records:all")) {
    return denied("only the owner or the manager closes a negotiation");
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown negotiation" };
  if (record.status === "closed") {
    return { ok: false, conflict: true, error: "this negotiation is already closed" };
  }
  const reason = text(body.reason || body.why, 300);
  if (!reason) return { ok: false, status: 400, error: "closing needs its reason" };
  const at = nowMs();
  record.status = "closed";
  record.closedBy = text(actor.id, 80) || "owner";
  record.closedAt = at;
  record.closedReason = reason;
  record.updated = at;
  const audit = [entry("negotiation.close", record, { note: reason })];
  await save(record, audit);
  return { ok: true, negotiation: view(record), storage: mode(), audit: audit };
}

/* A message held for the owner is released or rejected by the owner or the
   manager (or a role that reads every row), once: the message stays in the
   thread with its words, and the decision, who made it and why are kept beside
   it. A message that is not held takes no review, and a rejection needs its
   reason. */
async function review(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "held:read")) {
    return { ok: false, status: 403, permission: "held:read",
      error: "only the owner, the manager or compliance reviews a held negotiation message" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown negotiation" };
  if (!sees(record, actor)) return denied("this negotiation belongs to another account");
  const eventId = text(body.eventId || body.messageId, 80);
  if (!eventId) return { ok: false, status: 400, error: "a review names the message: eventId" };
  const event = (record.events || []).filter(function (one) {
    return one && one.id === eventId;
  })[0];
  if (!event) return { ok: false, status: 404, error: "unknown negotiation message" };
  if (!event.held) {
    return { ok: false, conflict: true, error: "this message is not held for review" };
  }
  const decision = text(body.decision || body.act, 20).toLowerCase() || "release";
  if (["release", "reject"].indexOf(decision) === -1) {
    return { ok: false, status: 400, error: "the decision is release or reject" };
  }
  const reason = text(body.reason || body.why, 300);
  if (decision === "reject" && !reason) {
    return { ok: false, status: 400, error: "rejecting a held message needs its reason" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  event.held = false;
  event.decision = decision;
  event.reviewedBy = by;
  event.reviewedAt = at;
  event.reviewReason = reason;
  record.updated = at;
  const audit = [entry(decision === "reject" ? "negotiation.reject" : "negotiation.release",
    record, { note: eventId + (reason ? ": " + reason : "") })];
  await save(record, audit);
  return { ok: true, negotiation: view(record), event: Object.assign({}, event),
    decision: decision, storage: mode(), audit: audit };
}

/* One thread is read by id by an account that sees it; the list is the threads
   the account sees and no others. */
async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return denied("a negotiation is read by a signed-in account");
  if (body.id) {
    const record = await load(body.id);
    if (!record) return { ok: false, status: 404, error: "unknown negotiation" };
    if (!sees(record, actor)) return denied("this negotiation belongs to another account");
    return { ok: true, negotiation: view(record), storage: mode() };
  }
  const all = await every();
  const rows = all.filter(function (one) { return sees(one, actor); })
    .sort(function (left, right) { return Number(right.updated || 0) - Number(left.updated || 0); });
  return { ok: true, storage: mode(),
    negotiations: rows.slice(0, KEEP).map(function (one) { return view(one); }) };
}

function forget() {
  threads.clear();
}

module.exports = {
  PREFIX: PREFIX, SIDES: SIDES, CHANNELS: CHANNELS, CLOSERS: CLOSERS,
  mode: mode, attach: attach, load: load, every: every, view: view, sees: sees,
  open: open, post: post, close: close, review: review, read: read, forget: forget
};
