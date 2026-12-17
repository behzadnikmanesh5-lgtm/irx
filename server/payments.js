/* IRX — the representative's commission payment: what a representative is owed and
   the real deposit that settles it.

   Where it lives: one JSON record per payment in the `meta` table under
   `irx:pay:<id>`, written whole with its audit line in one transaction; the
   receipt image of the real deposit is kept inside that record as base64 under the
   same 256 KB cap the Document Center uses (`server/documents.js`). Nothing is
   stored on disk and no payment is changed or deleted: a wrong entry is a
   correction of a new record for another approved share, never a rewrite.

   The owner's policy, enforced here and not in a page:
   - a share is paid only after the deal is fully settled with IRX and the money is
     collected: the collection ledger (`server/collections.js`) is the one record
     of that, and its `due` term never counts as money;
   - the share is the one the owner approved (`approveReward`), computed by the
     reward engine (`server/rewards.js`) from the approved percentages — nothing
     here recomputes a rate and nothing here invents a share;
   - the company pays through an exchange, a remittance, a bank account or another
     permitted method it names, and only the owner or a finance role records the
     actual deposit — after it happened — with its amount, currency, date, method
     and transaction reference;
   - the receipt image of that deposit is uploaded into the representative's own
     account and linked to the representative, the deal and the payment;
   - a payment is written once, is never changed or deleted, the same share twice
     is refused and the same receipt twice is refused;
   - "paid" is never shown before the real deposit is recorded, and no accounting
     entry for a payment exists anywhere before it;
   - a representative reads only its own rows and receipts; another representative
     reads none; only the company roles that read money (`cost:read` and
     `records:all`) read everybody's.

   The four states of a share:
   - waiting_settlement  the deal is not fully settled with IRX, the money is not
     collected in full;
   - eligible            the deal is settled and the share is computed by the
     approved rules; the owner's approval of the reward is not recorded yet;
   - awaiting_deposit    the share is approved (payable) and the company has not
     recorded its deposit yet;
   - paid                the real deposit is recorded, with its receipt. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const collections = require("./collections.js");
const reps = require("./reps.js");

const PREFIX = "irx:pay:";
const METHODS = ["exchange", "remittance", "bank", "other"];
const MIME = ["image/png", "image/jpeg", "application/pdf"];
const MAX_BYTES = 256 * 1024;
const STATUSES = ["waiting_settlement", "eligible", "awaiting_deposit", "paid"];
const PAYERS = ["owner", "finance"];
const KEEP = 200;

let pool = null;
const payments = new Map();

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
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function today() {
  return new Date(nowMs()).toISOString().slice(0, 10);
}

function bareName(value) {
  return text(value, 200).replace(/[\u0000-\u001f]/g, "").split(/[\\/]/).pop().slice(0, 120);
}

function idOf() {
  return "PAY-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  payments.clear();
}

/* With a database the payment is read on every call, never kept as the one copy
   in this process; without a database this process is the only copy there is. */
async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return payments.has(key) ? (payments.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) payments.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the payment could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(payments.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { payments.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the payments could not be read:", err.message);
    return Array.from(payments.values());
  }
}

async function save(record, audit) {
  payments.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "representative_payments",
    recordId: record.id, source: "payment" }, extra || {});
}

/* The face of a payment: never the bytes of its receipt (they leave only through
   `receipt()`), so no list carries an image by accident. */
function view(record) {
  if (!record) return null;
  return { id: record.id, repId: record.repId, dealId: record.dealId,
    eventId: record.eventId, currency: record.currency, amount: record.amount,
    paidAt: record.paidAt, method: record.method, methodNote: record.methodNote || "",
    ref: record.ref,
    receipt: { fileName: record.receipt.fileName, mime: record.receipt.mime,
      bytes: record.receipt.bytes, sha256: record.receipt.sha256 },
    approval: Object.assign({}, record.approval), by: record.by, at: record.at,
    history: (record.history || []).slice(0, 20) };
}

function denied(permission, error) {
  return { ok: false, status: 403, permission: permission || "cost:read",
    error: error || "this role may not read a representative's payment" };
}

/* The company roles that read money: the same pair of rights the other money
   records ask (a role without `records:all` is not one of the company's). */
function companyReader(who) {
  return rbac.allows(who && who.role, "cost:read") &&
    rbac.allows(who && who.role, "records:all");
}

function decode(value) {
  const raw = String(value || "");
  if (!raw) return { ok: false, error: "the receipt image is needed" };
  if (raw.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) {
    return { ok: false, error: "the receipt is larger than " + (MAX_BYTES / 1024) + " KB" };
  }
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    return { ok: false, error: "the receipt content is not base64" };
  }
  const buffer = Buffer.from(raw, "base64");
  if (!buffer.length) return { ok: false, error: "the receipt file is empty" };
  if (buffer.length > MAX_BYTES) {
    return { ok: false, error: "the receipt is larger than the " + (MAX_BYTES / 1024) + " KB limit" };
  }
  return { ok: true, bytes: buffer.length,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex") };
}

/* The state of one share. A payment is always "paid" (it exists only after the
   real deposit); a deal not settled is "waiting_settlement"; a share the owner
   has not approved yet is "eligible"; and an approved share with no deposit yet
   is "awaiting_deposit". Nothing here can say "paid" without the record. */
function statusOf(settled, approved, paid) {
  if (paid) return "paid";
  if (!settled) return "waiting_settlement";
  if (!approved) return "eligible";
  return "awaiting_deposit";
}

/* The day the ledger became settled: the date of the event where the payments
   received first reached what IRX was owed. It is read from the events and is
   never a date the page sends. */
function settledAt(record) {
  const list = (record && Array.isArray(record.events) ? record.events : [])
    .slice().sort(function (left, right) { return Number(left.at || 0) - Number(right.at || 0); });
  const due = Number(record && record.due) || 0;
  let paid = 0;
  let last = 0;
  let done = false;
  for (const one of list) {
    if (one.kind === "collection") paid += Number(one.amount) || 0;
    else if (one.kind === "refund" || one.kind === "chargeback") paid -= Number(one.amount) || 0;
    last = Number(one.at || 0) || last;
    if (paid > 0 && paid >= due) { last = Number(one.at || 0) || last; done = true; break; }
  }
  return done && last ? new Date(last).toISOString().slice(0, 10) : "";
}

function findPayment(list, dealId, eventId, repId) {
  return list.filter(function (one) {
    return one.dealId === dealId && one.eventId === eventId && one.repId === repId;
  })[0] || null;
}

/* What each representative is owed and what has been paid: one row per share the
   owner approved, with the ledger's settlement, the day it became settled and
   the recorded deposit (if any). A representative sees its own rows only; the
   company roles that read money see all, or one representative and one deal. */
async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const mine = !companyReader(who);
  if (mine && !(who.id && who.repId && rbac.allows(who.role, "rep:read"))) {
    return denied(mine ? "records:own" : "cost:read",
      "this account reads no representative's payment: only the representative itself " +
        "and the company roles that read money");
  }
  const wantedRep = mine ? String(who.repId || "") : text(body.repId, 80);
  const wantedDeal = text(body.dealId, 80);
  await reps.load();
  const approvals = await collections.allApprovals();
  const paidRows = await every();
  const ledgers = {};
  const rows = [];
  for (const approval of approvals) {
    if (!approval || !approval.dealId) continue;
    if (wantedDeal && approval.dealId !== wantedDeal) continue;
    let ledger = ledgers[approval.dealId];
    if (ledger === undefined) {
      const record = await collections.load(approval.dealId);
      ledger = record ? { totals: collections.totals(record), settled: settledAt(record),
        found: record } : null;
      ledgers[approval.dealId] = ledger;
    }
    const settled = Boolean(ledger && ledger.totals && ledger.totals.status === "settled");
    for (const one of approval.rewards || []) {
      if (!one || !one.repId) continue;
      if (wantedRep && one.repId !== wantedRep) continue;
      const pay = findPayment(paidRows, approval.dealId, approval.eventId, one.repId);
      rows.push({ repId: one.repId, repName: (reps.find(one.repId) || {}).name || "",
        dealId: approval.dealId, eventId: approval.eventId,
        currency: approval.currency, share: { minor: one.minor, bp: one.bp, side: one.side,
          capped: Boolean(one.capped) },
        ledgerStatus: ledger && ledger.totals ? ledger.totals.status : "none",
        settledAt: settled ? (ledger.settled || "") : "",
        approvedBy: approval.approvedBy || "", approvedAt: Number(approval.approvedAt || 0),
        status: statusOf(settled, true, Boolean(pay)),
        payment: pay ? view(pay) : null });
    }
  }
  rows.sort(function (left, right) {
    return Number(right.approvedAt || 0) - Number(left.approvedAt || 0);
  });
  return { ok: true, storage: mode(), mine: mine,
    statuses: STATUSES.slice(), methods: METHODS.slice(),
    shares: rows.slice(0, KEEP) };
}

/* The real deposit, recorded by the owner or a finance role after it happened:
   the amount, currency, date, method, transaction reference and the receipt
   image of the deposit. Nothing here pays, transfers or posts an entry; nothing
   is "paid" before this record exists, and the record is written once. */
async function record(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (PAYERS.indexOf(String(who.role || "")) === -1) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "only the owner or a finance role records a representative's payment" };
  }
  const repId = text(body.repId, 80);
  const dealId = text(body.dealId, 80);
  const eventId = text(body.eventId, 80);
  if (!repId) return { ok: false, error: "name the representative: repId" };
  if (!dealId) return { ok: false, error: "name the deal: dealId" };
  if (!eventId) return { ok: false, error: "name the collected income: eventId" };
  await reps.load();
  const rep = reps.find(repId);
  if (!rep) return { ok: false, status: 404, error: "unknown representative: " + repId };
  if (["suspended", "inactive"].indexOf(rep.status) !== -1) {
    return { ok: false, error: "a representative that is " + rep.status + " is paid nothing" };
  }
  const ledger = await collections.load(dealId);
  if (!ledger) {
    return { ok: false, status: 409,
      error: "the deal has no collection ledger yet: it is not settled with IRX" };
  }
  const sum = collections.totals(ledger);
  if (sum.status !== "settled") {
    return { ok: false, status: 409,
      error: "the deal is not fully settled with IRX (" + sum.status +
        "): a share is paid only after settlement and collection" };
  }
  const got = collections.incomeOf(ledger, eventId);
  if (!got.ok) return { ok: false, status: 400, error: got.why };
  const approval = await collections.loadApproval(dealId, eventId);
  if (!approval) {
    return { ok: false, status: 409,
      error: "the owner has not approved the reward of this collected income yet" };
  }
  const share = (approval.rewards || []).filter(function (one) {
    return one && one.repId === repId;
  })[0];
  if (!share) {
    return { ok: false, status: 400,
      error: "the owner's approval names no share for " + repId + " on this income" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (currency !== String(approval.currency || "").toUpperCase()) {
    return { ok: false, error: "the share is in " + approval.currency + ", not " + (currency || "nothing") };
  }
  const amount = whole(body.amount);
  if (amount === null || amount <= 0) {
    return { ok: false, error: "the paid amount is an integer above zero in the minor unit" };
  }
  if (amount !== Number(share.minor)) {
    return { ok: false, error: "the paid amount is the approved share: " + share.minor +
      " " + approval.currency };
  }
  const paidAt = text(body.paidAt, 10) || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) {
    return { ok: false, error: "the deposit date is YYYY-MM-DD" };
  }
  const method = text(body.method, 20);
  if (METHODS.indexOf(method) === -1) {
    return { ok: false, error: "the method is one of: " + METHODS.join(", ") };
  }
  const methodNote = text(body.methodNote, 120);
  if (method === "other" && !methodNote) {
    return { ok: false, error: "another method needs its name" };
  }
  const ref = text(body.ref, 120);
  if (!ref) return { ok: false, error: "a payment names its transaction reference" };
  const receiptIn = body.receipt && typeof body.receipt === "object" ? body.receipt : body;
  const fileName = bareName(receiptIn.fileName || body.receiptName);
  if (!fileName) return { ok: false, error: "the receipt image needs its file name" };
  const mime = text(receiptIn.mime || body.receiptMime, 80).toLowerCase();
  if (MIME.indexOf(mime) === -1) {
    return { ok: false, error: "the receipt is one of: " + MIME.join(", ") };
  }
  const content = decode(receiptIn.data || body.receiptData);
  if (!content.ok) return { ok: false, error: content.error };

  const existing = await every();
  const twin = findPayment(existing, dealId, eventId, repId);
  if (twin) {
    return { ok: false, duplicate: true,
      error: "this share is already recorded as paid (" + twin.id + ")" };
  }
  const sameReceipt = existing.filter(function (one) {
    return one.receipt && one.receipt.sha256 === content.sha256;
  })[0];
  if (sameReceipt) {
    return { ok: false, duplicate: true,
      error: "this receipt is already attached to another payment (" + sameReceipt.id + ")" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(who.id, 80) || "finance";
  const recordRow = { id: idOf(), repId: repId, dealId: dealId, eventId: eventId,
    currency: String(approval.currency || "").toUpperCase(), amount: amount,
    paidAt: paidAt, method: method, methodNote: methodNote, ref: ref,
    receipt: { fileName: fileName, mime: mime, bytes: content.bytes,
      sha256: content.sha256, data: String(receiptIn.data || body.receiptData) },
    settlement: { status: sum.status, settledAt: settledAt(ledger),
      collected: sum.collected, due: sum.due },
    approval: { approvedBy: approval.approvedBy || "", approvedAt: Number(approval.approvedAt || 0),
      minor: Number(share.minor), currency: approval.currency },
    by: by, at: at,
    history: [{ at: at, by: by, what: "deposited",
      note: method + (methodNote ? " (" + methodNote + ")" : "") + " " + ref +
        ", " + amount + " " + String(approval.currency || "") + " on " + paidAt }] };
  const audit = [entry("rep.payment", recordRow, {
    recordTable: "representative_payments", recordId: recordRow.id,
    requestId: text(body.requestId, 80),
    after: { repId: repId, dealId: dealId, eventId: eventId, amount: amount,
      currency: recordRow.currency, method: method, ref: ref, paidAt: paidAt,
      receipt: content.sha256 }, note: "deposit recorded by " + by })];
  await save(recordRow, audit);
  return { ok: true, payment: view(recordRow), storage: mode(), audit: audit };
}

/* The receipt image of one payment: the representative it belongs to and the
   company roles that read money, and nobody else. It is read by the id of the
   payment and never by a path the caller sends. */
async function receipt(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const mine = !companyReader(who);
  const found = await load(body.id || body.payment);
  if (!found) {
    return { ok: false, status: mine && !who.repId ? 403 : 404,
      error: "unknown payment" };
  }
  if (mine && String(who.repId || "") !== String(found.repId || "")) {
    return denied("records:own", "another representative's receipt is not yours to read");
  }
  return { ok: true, id: found.id, repId: found.repId, dealId: found.dealId,
    name: found.receipt.fileName, mime: found.receipt.mime,
    bytes: found.receipt.bytes, sha256: found.receipt.sha256, data: found.receipt.data,
    payment: view(found) };
}

function forget() {
  payments.clear();
}

module.exports = {
  PREFIX: PREFIX,
  METHODS: METHODS,
  MIME: MIME,
  MAX_BYTES: MAX_BYTES,
  STATUSES: STATUSES,
  PAYERS: PAYERS,
  mode: mode,
  attach: attach,
  load: load,
  every: every,
  view: view,
  statusOf: statusOf,
  settledAt: settledAt,
  list: list,
  record: record,
  receipt: receipt,
  forget: forget
};
