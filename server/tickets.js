/* IRX — the support centre: one ticket of one person, its thread, and its
   closing. One record per ticket in the `meta` table under `irx:ticket:<id>`.

   What is enforced here, not in a page:
   - a ticket names its subject and its body, and its kind is support, complaint
     or dispute; a complaint or a dispute is the same record, kept with the deal
     it is about when one is named;
   - any role that may write a message opens a ticket and answers on it; closing
     is a role that may write records, with its reason written down;
   - a role without `records:all` reads, answers and closes only the tickets it
     opened; a ticket of another person is not listed, not answered and not closed;
   - a closed ticket takes no reply and is not closed twice; every change is
     written to the audit trail with the record. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:ticket:";
const KINDS = ["support", "complaint", "dispute"];
const PRIORITIES = ["low", "normal", "high", "urgent"];
const STATUSES = ["open", "answered", "closed"];
const KEEP = 200;

let pool = null;
const tickets = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 400);
}

function idOf() {
  return "TCK-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  tickets.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return tickets.has(key) ? (tickets.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) tickets.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the ticket could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(tickets.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { tickets.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the tickets could not be read:", err.message);
    return Array.from(tickets.values());
  }
}

async function save(record, audit) {
  tickets.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "tickets",
    recordId: record.id, source: "support" }, extra || {});
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

function view(record) {
  if (!record) return null;
  return { id: record.id, subject: record.subject, kind: record.kind,
    priority: record.priority, dealId: record.dealId, status: record.status,
    byId: record.byId, by: record.by, opened: record.opened, updated: record.updated,
    closedBy: record.closedBy || "", closedAt: record.closedAt || 0,
    closeReason: record.closeReason || "",
    messages: (record.messages || []).slice(0, KEEP).map(function (one) {
      return Object.assign({}, one);
    }) };
}

function owns(record, who) {
  if (rbac.allows(who && who.role, "records:all")) return true;
  return Boolean(who && who.id && record && record.byId === who.id);
}

async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "message:write")) return denied("message:write");
  if (!actor.id) return { ok: false, status: 403, permission: "message:write",
    error: "a ticket is opened by a signed-in person" };
  const subject = text(body.subject, 160);
  const message = text(body.message, 2000);
  if (subject.length < 3) return { ok: false, error: "a ticket needs its subject" };
  if (message.length < 3) return { ok: false, error: "a ticket needs what it is about" };
  const kind = text(body.kind, 20) || "support";
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "a ticket is " + KINDS.join(", ") };
  }
  const priority = text(body.priority, 20) || "normal";
  if (PRIORITIES.indexOf(priority) === -1) {
    return { ok: false, error: "the priority is " + PRIORITIES.join(", ") };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "account";
  const record = { id: idOf(), subject: subject, kind: kind, priority: priority,
    dealId: text(body.dealId, 80), status: "open", byId: text(actor.id, 80), by: by,
    opened: at, updated: at,
    messages: [{ at: at, by: by, role: text(actor.role, 20), text: message }] };
  const audit = [entry("ticket.create", record, { after: { kind: kind,
    priority: priority, subject: subject }, note: record.dealId })];
  await save(record, audit);
  return { ok: true, ticket: view(record), storage: mode(), audit: audit };
}

async function reply(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "message:write")) return denied("message:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown ticket" };
  if (!owns(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this ticket is not this account's" };
  }
  if (record.status === "closed") {
    return { ok: false, error: "the ticket is closed: it takes no reply" };
  }
  const message = text(body.message, 2000);
  if (message.length < 2) return { ok: false, error: "a reply says something" };
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "account";
  record.messages.unshift({ at: at, by: by, role: text(actor.role, 20), text: message });
  record.messages = record.messages.slice(0, KEEP);
  record.status = "answered";
  record.updated = at;
  const audit = [entry("ticket.reply", record, { note: by })];
  await save(record, audit);
  return { ok: true, ticket: view(record), storage: mode(), audit: audit };
}

async function close(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "records:write")) return denied("records:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown ticket" };
  if (!owns(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this ticket is not this account's" };
  }
  if (record.status === "closed") {
    return { ok: false, duplicate: true, error: "this ticket is already closed" };
  }
  const reason = text(body.reason, 300);
  if (!reason) return { ok: false, error: "closing a ticket needs its reason" };
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  record.status = "closed";
  record.closedBy = by;
  record.closedAt = at;
  record.closeReason = reason;
  record.updated = at;
  record.messages.unshift({ at: at, by: by, role: text(actor.role, 20),
    text: "closed: " + reason, system: true });
  const audit = [entry("ticket.close", record, { after: { status: "closed" },
    note: reason })];
  await save(record, audit);
  return { ok: true, ticket: view(record), storage: mode(), audit: audit };
}

async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  if (!rbac.allows(who && who.role, "message:read")) return denied("message:read");
  const rows = (await every()).filter(function (one) {
    return owns(one, who);
  }).sort(function (left, right) {
    return Number(right.updated || 0) - Number(left.updated || 0);
  });
  return { ok: true, storage: mode(), tickets: rows.slice(0, 300).map(view) };
}

function forget() {
  tickets.clear();
}

module.exports = { PREFIX: PREFIX, KINDS: KINDS, PRIORITIES: PRIORITIES,
  STATUSES: STATUSES, mode: mode, attach: attach, load: load, view: view,
  create: create, reply: reply, close: close, list: list, forget: forget };
