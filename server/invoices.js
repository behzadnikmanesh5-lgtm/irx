/* IRX — the invoice register: the commission IRX invoices for a deal, its payments
   and its void. One record per invoice in `meta` under `irx:invoice:<id>`.

   What is enforced here, not in a page:
   - an invoice belongs to a deal, in one currency, for a whole amount above zero;
   - it is created as a draft, issued once, and paid only while issued;
   - every payment names its own id, its receipt reference and the collection-ledger
     event it came from; the same payment id twice is refused, and payments never
     exceed the invoice;
   - voiding is the owner's act with its reason, and an invoice that took money is
     never voided; nothing is deleted — a void invoice stays in the list;
   - the balance and the status are computed from the payments and from nothing
     else. Nothing here collects or pays money: the collection ledger is the money. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:invoice:";
const STATUSES = ["draft", "issued", "partially_paid", "paid", "void"];
const KEEP = 200;

let pool = null;
const invoices = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function whole(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function idOf() {
  return "INV-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  invoices.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return invoices.has(key) ? (invoices.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) invoices.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the invoice could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(invoices.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { invoices.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the invoices could not be read:", err.message);
    return Array.from(invoices.values());
  }
}

async function save(record, audit) {
  invoices.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "invoices",
    recordId: record.id, source: "invoice" }, extra || {});
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

function paidOf(record) {
  return (record.payments || []).reduce(function (sum, one) {
    return sum + (Number(one.amount) || 0);
  }, 0);
}

function statusOf(record) {
  if (record.status === "draft" || record.status === "void") return record.status;
  const paid = paidOf(record);
  if (paid <= 0) return "issued";
  if (paid >= Number(record.amount || 0)) return "paid";
  return "partially_paid";
}

function view(record) {
  if (!record) return null;
  const paid = paidOf(record);
  return { id: record.id, dealId: record.dealId, currency: record.currency,
    amount: Number(record.amount || 0), dueDate: record.dueDate || "",
    status: statusOf(record), paid: paid,
    balance: Math.max(Number(record.amount || 0) - paid, 0),
    payments: (record.payments || []).map(function (one) { return Object.assign({}, one); }),
    voidReason: record.voidReason || "", by: record.by,
    created: record.created, updated: record.updated,
    history: (record.history || []).slice(0, 20) };
}

async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:write")) return denied("cost:write");
  const dealId = text(body.dealId, 80);
  if (!dealId) return { ok: false, error: "an invoice belongs to a deal: dealId" };
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "an invoice needs its currency" };
  const amount = whole(body.amount);
  if (amount === null) return { ok: false, error: "the invoice amount is an integer above zero, in the minor unit" };
  const dueDate = text(body.dueDate, 10);
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return { ok: false, error: "the due date is YYYY-MM-DD" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const record = { id: idOf(), dealId: dealId, currency: currency, amount: amount,
    dueDate: dueDate, status: "draft", payments: [], voidReason: "",
    by: by, created: at, updated: at,
    history: [{ at: at, by: by, what: "draft", note: amount + " " + currency }] };
  const audit = [entry("invoice.create", record, { after: { dealId: dealId,
    amount: amount, currency: currency }, note: dealId })];
  await save(record, audit);
  return { ok: true, invoice: view(record), storage: mode(), audit: audit };
}

async function issue(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:write")) return denied("cost:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  if (record.status !== "draft") {
    return { ok: false, error: "only a draft invoice is issued (this one is " + statusOf(record) + ")" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  record.status = "issued";
  record.issuedAt = at;
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "issued", note: "" });
  const audit = [entry("invoice.issue", record, { after: { status: "issued" }, note: record.id })];
  await save(record, audit);
  return { ok: true, invoice: view(record), storage: mode(), audit: audit };
}

async function pay(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:write")) return denied("cost:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  const state = statusOf(record);
  if (state === "draft" || state === "void") {
    return { ok: false, error: "a " + state + " invoice takes no payment" };
  }
  const paymentId = text(body.paymentId, 80);
  if (!paymentId) return { ok: false, error: "a payment names its own id" };
  if ((record.payments || []).some(function (one) { return one.id === paymentId; })) {
    return { ok: false, duplicate: true, error: "this payment is already recorded (" + paymentId + ")" };
  }
  const amount = whole(body.amount);
  if (amount === null) return { ok: false, error: "a payment is an integer above zero, in the minor unit" };
  const ref = text(body.ref, 120);
  if (!ref) return { ok: false, error: "a payment names its receipt reference" };
  const eventId = text(body.eventId, 80);
  if (!eventId) {
    return { ok: false, error: "a payment names the collection-ledger event it came from" };
  }
  const paid = paidOf(record);
  if (paid + amount > Number(record.amount || 0)) {
    return { ok: false, error: "the payments would exceed the invoice amount" };
  }
  const at = Number(body.at) || nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "finance";
  record.payments = record.payments || [];
  record.payments.unshift({ id: paymentId, at: at, amount: amount, ref: ref,
    eventId: eventId, by: by });
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "payment",
    note: amount + " " + record.currency + " (" + ref + ") event " + eventId });
  const audit = [entry("invoice.payment", record, { after: { paymentId: paymentId,
    amount: amount, eventId: eventId }, note: ref })];
  await save(record, audit);
  return { ok: true, invoice: view(record), paymentId: paymentId, storage: mode(), audit: audit };
}

async function voidInvoice(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (String(actor.role || "") !== "owner") {
    return { ok: false, status: 403, permission: "cost:final",
      error: "voiding an invoice is the owner's act" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  if (record.status === "void") {
    return { ok: false, duplicate: true, error: "this invoice is already void" };
  }
  if (paidOf(record) > 0) {
    return { ok: false, error: "an invoice that took a payment is not voided" };
  }
  const reason = text(body.reason, 300);
  if (!reason) return { ok: false, error: "voiding an invoice needs its reason" };
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  record.status = "void";
  record.voidReason = reason;
  record.voidedAt = at;
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "void", note: reason });
  const audit = [entry("invoice.void", record, { after: { status: "void" }, note: reason })];
  await save(record, audit);
  return { ok: true, invoice: view(record), storage: mode(), audit: audit };
}

async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || body;
  if (!rbac.allows(who.role, "cost:read")) return denied("cost:read");
  const dealId = text(body.dealId, 80);
  const rows = (await every()).filter(function (one) {
    return !dealId || one.dealId === dealId;
  }).sort(function (left, right) { return Number(right.updated || 0) - Number(left.updated || 0); });
  return { ok: true, storage: mode(), invoices: rows.slice(0, 300).map(view) };
}

function forget() {
  invoices.clear();
}

module.exports = { PREFIX: PREFIX, STATUSES: STATUSES, mode: mode, attach: attach,
  load: load, every: every, view: view, create: create, issue: issue, pay: pay,
  voidInvoice: voidInvoice, list: list, statusOf: statusOf, forget: forget };
