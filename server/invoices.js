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

/* The invoice register also carries its cheques: a pending cheque holds the
   unpaid balance, clearing it names the collection-ledger event it came from
   and becomes a payment, and bouncing it names its reason. */
const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const collections = require("./collections.js");

const PREFIX = "irx:invoice:";
const STATUSES = ["draft", "issued", "partially_paid", "paid", "void"];
const CHEQUE_STATUSES = ["pending", "cleared", "bounced"];
const MAX_CHEQUES = 50;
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

/* A due date is a real calendar day written YYYY-MM-DD. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return null;
  return day;
}

function chequeIdOf() {
  return "CHQ-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function pendingChequesOf(record) {
  return (record.cheques || []).filter(function (one) {
    return one && one.status === "pending";
  }).reduce(function (sum, one) { return sum + (Number(one.amount) || 0); }, 0);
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

/* The deal rows the store hands in: the store always supplies them, and then an
   invoice opens only for a deal that exists. A direct caller of this module that
   passes no rows is left to the rule it always had, so the module's own unit
   checks still run without a document. */
function dealKnown(body, dealId) {
  if (!body || !Array.isArray(body.deals)) return { ok: true, checked: false };
  const found = body.deals.some(function (one) { return one && one.id === dealId; });
  if (!found) return { ok: false, checked: true, error: "unknown deal: " + dealId };
  return { ok: true, checked: true };
}

/* The collection-ledger event a payment (or a cleared cheque) names must exist in
   the ledger of the same deal, be money collected (not a refund or a chargeback),
   keep the currency of the invoice, and still cover the amount: what is written
   against one event across every invoice of the deal never exceeds what that
   event collected. A record whose event is unknown or on another deal is refused
   rather than kept as an orphan. */
async function eventCovered(dealId, eventId, currency, amount) {
  const ledger = await collections.load(dealId);
  if (!ledger) {
    return { ok: false, error: "this deal has no collection ledger: " + eventId +
      " is not a collection of it" };
  }
  const event = (ledger.events || []).filter(function (one) {
    return one && String(one.id) === String(eventId);
  })[0];
  if (!event) {
    return { ok: false, error: "the collection event " + eventId + " is not in the ledger of this deal" };
  }
  if (String(event.kind || "") !== "collection") {
    return { ok: false, error: "the event " + eventId + " is a " + String(event.kind || "unknown") +
      ", not a collection" };
  }
  const ledgerCurrency = String(ledger.currency || "").toUpperCase();
  if (ledgerCurrency !== String(currency || "").toUpperCase()) {
    return { ok: false, error: "this invoice is in " + currency + " and the ledger is kept in " +
      (ledgerCurrency || "no currency") };
  }
  let used = 0;
  (await every()).forEach(function (one) {
    if (!one || String(one.dealId || "") !== String(dealId)) return;
    (one.payments || []).forEach(function (pay) {
      if (pay && String(pay.eventId || "") === String(eventId)) used += Number(pay.amount) || 0;
    });
  });
  const covered = Number(event.amount) || 0;
  if (used + Number(amount) > covered) {
    return { ok: false, error: "the collection event " + eventId + " supports " + covered +
      " and " + (used + Number(amount)) + " is being written against it" };
  }
  return { ok: true };
}

/* A payment id is the company's, not one invoice's: the same id on two invoices
   would count one receipt twice in the register. */
async function paymentIdUsed(paymentId, exceptInvoiceId) {
  const rows = await every();
  return rows.some(function (one) {
    if (!one || String(one.id || "") === String(exceptInvoiceId || "")) return false;
    return (one.payments || []).some(function (pay) {
      return pay && String(pay.id || "") === String(paymentId);
    });
  });
}

function view(record) {
  if (!record) return null;
  const paid = paidOf(record);
  return { id: record.id, dealId: record.dealId, currency: record.currency,
    amount: Number(record.amount || 0), dueDate: record.dueDate || "",
    status: statusOf(record), paid: paid,
    balance: Math.max(Number(record.amount || 0) - paid, 0),
    payments: (record.payments || []).map(function (one) { return Object.assign({}, one); }),
    cheques: (record.cheques || []).map(function (one) { return Object.assign({}, one); }),
    pendingCheques: pendingChequesOf(record),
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
  const dealCheck = dealKnown(body, dealId);
  if (!dealCheck.ok) return { ok: false, status: 404, error: dealCheck.error };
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
    dueDate: dueDate, status: "draft", payments: [], cheques: [], voidReason: "",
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
  if (await paymentIdUsed(paymentId, record.id)) {
    return { ok: false, duplicate: true,
      error: "this payment id is already recorded on another invoice (" + paymentId + ")" };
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
  const covered = await eventCovered(record.dealId, eventId, record.currency, amount);
  if (!covered.ok) return { ok: false, status: 400, error: covered.error };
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

/* A cheque on an issued invoice: its number, bank, due date and amount, holding
   the unpaid balance until it is settled. Recording it is the finance writer's
   act (cost:write); clearing or bouncing it is a confirmation (cost:verify), so
   the hand that records is not the one that confirms. */
async function chequeAdd(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:write")) return denied("cost:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  const state = statusOf(record);
  if (state === "draft" || state === "void") {
    return { ok: false, status: 400, error: "a " + state + " invoice takes no cheque" };
  }
  const chequeNo = text(body.chequeNo, 40);
  if (!chequeNo) return { ok: false, status: 400, error: "a cheque names its number" };
  const bank = text(body.bank, 120);
  if (!bank) return { ok: false, status: 400, error: "a cheque names its bank" };
  const dueDate = dayOf(body.dueDate);
  if (!dueDate) return { ok: false, status: 400,
    error: "a cheque names its due date (YYYY-MM-DD)" };
  const amount = whole(body.amount);
  if (amount === null) return { ok: false, status: 400,
    error: "the cheque amount is an integer above zero, in the minor unit" };
  const cheques = Array.isArray(record.cheques) ? record.cheques : [];
  if (cheques.length >= MAX_CHEQUES) {
    return { ok: false, status: 400,
      error: "an invoice keeps at most " + MAX_CHEQUES + " cheques" };
  }
  const twin = cheques.filter(function (one) {
    return one && String(one.chequeNo || "").toLowerCase() === chequeNo.toLowerCase() &&
      String(one.bank || "").toLowerCase() === bank.toLowerCase();
  })[0];
  if (twin) {
    return { ok: false, duplicate: true, status: 409,
      error: "this cheque number and bank is already recorded (" + twin.id + ")" };
  }
  const reserved = paidOf(record) + pendingChequesOf(record);
  if (reserved + amount > Number(record.amount || 0)) {
    return { ok: false, status: 400,
      error: "the cheque would carry the invoice past its amount" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "finance";
  const cheque = { id: chequeIdOf(), chequeNo: chequeNo, bank: bank, dueDate: dueDate,
    amount: amount, status: "pending", by: by, at: at, clearedAt: 0, clearedBy: "",
    paymentId: "", eventId: "", bouncedAt: 0, bouncedBy: "", reason: "" };
  record.cheques = cheques.concat([cheque]);
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "cheque", note: cheque.id + " " +
    chequeNo + " " + bank + " " + dueDate + " " + amount });
  const audit = [entry("invoice.chequeAdd", record, {
    after: { chequeId: cheque.id, chequeNo: chequeNo, bank: bank, dueDate: dueDate,
      amount: amount }, note: chequeNo })];
  await save(record, audit);
  return { ok: true, invoice: view(record), cheque: Object.assign({}, cheque),
    storage: mode(), audit: audit };
}

function chequeOf(record, body) {
  const chequeId = text(body.chequeId, 80);
  return (record.cheques || []).filter(function (one) {
    return one && (String(one.id) === chequeId ||
      (!chequeId && String(one.chequeNo) === text(body.chequeNo, 40)));
  })[0] || null;
}

async function chequeClear(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:verify")) return denied("cost:verify");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  const cheque = chequeOf(record, body);
  if (!cheque) return { ok: false, status: 404, error: "unknown cheque" };
  if (cheque.status !== "pending") {
    return { ok: false, duplicate: true, status: 409,
      error: "this cheque is already " + cheque.status };
  }
  const state = statusOf(record);
  if (state === "draft" || state === "void") {
    return { ok: false, status: 400,
      error: "a " + state + " invoice takes no cleared cheque" };
  }
  const eventId = text(body.eventId, 80);
  if (!eventId) {
    return { ok: false, status: 400,
      error: "a cleared cheque names the collection-ledger event it came from" };
  }
  const ref = text(body.ref, 120) || cheque.chequeNo;
  if (paidOf(record) + Number(cheque.amount || 0) > Number(record.amount || 0)) {
    return { ok: false, status: 400,
      error: "the cleared cheque would exceed the invoice amount" };
  }
  const covered = await eventCovered(record.dealId, eventId, record.currency, Number(cheque.amount || 0));
  if (!covered.ok) return { ok: false, status: 400, error: covered.error };
  const at = Number(body.at) || nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "finance";
  const paymentId = "PAY-" + cheque.id;
  cheque.status = "cleared";
  cheque.clearedAt = at;
  cheque.clearedBy = by;
  cheque.paymentId = paymentId;
  cheque.eventId = eventId;
  record.payments = record.payments || [];
  record.payments.unshift({ id: paymentId, at: at, amount: Number(cheque.amount || 0),
    ref: ref, eventId: eventId, by: by, chequeId: cheque.id, method: "cheque" });
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "cheque cleared", note: cheque.id +
    " " + cheque.chequeNo + " event " + eventId });
  const audit = [entry("invoice.chequeClear", record, {
    after: { chequeId: cheque.id, paymentId: paymentId, amount: cheque.amount,
      eventId: eventId }, note: ref })];
  await save(record, audit);
  return { ok: true, invoice: view(record), cheque: Object.assign({}, cheque),
    paymentId: paymentId, storage: mode(), audit: audit };
}

async function chequeBounce(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "cost:verify")) return denied("cost:verify");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown invoice" };
  const cheque = chequeOf(record, body);
  if (!cheque) return { ok: false, status: 404, error: "unknown cheque" };
  if (cheque.status !== "pending") {
    return { ok: false, duplicate: true, status: 409,
      error: "this cheque is already " + cheque.status };
  }
  const reason = text(body.reason || body.why, 300);
  if (!reason) return { ok: false, status: 400, error: "bouncing a cheque needs its reason" };
  const at = Number(body.at) || nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "finance";
  cheque.status = "bounced";
  cheque.bouncedAt = at;
  cheque.bouncedBy = by;
  cheque.reason = reason;
  record.updated = at;
  record.history.unshift({ at: at, by: by, what: "cheque bounced", note: cheque.id +
    " " + cheque.chequeNo + ": " + reason });
  const audit = [entry("invoice.chequeBounce", record, {
    after: { chequeId: cheque.id, status: "bounced" }, note: reason })];
  await save(record, audit);
  return { ok: true, invoice: view(record), cheque: Object.assign({}, cheque),
    storage: mode(), audit: audit };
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
    return { ok: false, duplicate: true, status: 409, error: "this invoice is already void" };
  }
  if (paidOf(record) > 0) {
    return { ok: false, status: 400, error: "an invoice that took a payment is not voided" };
  }
  if (pendingChequesOf(record) > 0) {
    return { ok: false, status: 400, error: "an invoice with a pending cheque is not voided" };
  }
  const reason = text(body.reason, 300);
  if (!reason) return { ok: false, status: 400, error: "voiding an invoice needs its reason" };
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

module.exports = { PREFIX: PREFIX, STATUSES: STATUSES, CHEQUE_STATUSES: CHEQUE_STATUSES,
  MAX_CHEQUES: MAX_CHEQUES, mode: mode, attach: attach,
  load: load, every: every, view: view, create: create, issue: issue, pay: pay,
  chequeAdd: chequeAdd, chequeClear: chequeClear, chequeBounce: chequeBounce,
  voidInvoice: voidInvoice, list: list, statusOf: statusOf, forget: forget };
