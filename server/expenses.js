/* IRX — the company's operating cost ledger: what running IRX itself costs, in
   one register, apart from the cost file of a deal (server/costs.js) and from the
   money IRX collects for a deal (server/collections.js). A deal's freight is not
   the company's rent, and a register that mixed them would make the profit of the
   company a number nobody could explain.

   Where it lives: one JSON record per entry in the `meta` table under
   `irx:expense:<id>`, written whole with its audit line in one transaction, the
   same shape the cost file, the collection ledger and the representative registry
   use. When the owner approves a table for operating costs, this file is the one
   place that moves.

   What is enforced here, not in a page:
   - an entry names its category from one list, its amount as a whole number in
     the currency's minor unit, its currency, the day it belongs to and what it
     was for; a record without a description is refused, and the same entry twice
     is one entry, never two;
   - the person who records an entry is not the person who approves it: a cost
     approved by the one who entered it is not a control;
   - an approval and a rejection are decisions with a name and a moment; a
     rejection carries its reason, an approved entry is not approved again, and
     a rejected entry is never counted in a total;
   - nothing here pays anything: the register says what the company owes and what
     the owner approved, and no payment, transfer or bank record is written;
   - a role without `cost:read` reads none of it, a role without `cost:write`
     records nothing, and a role without `cost:verify` approves nothing. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:expense:";
const CATEGORIES = ["rent", "salary", "software", "travel", "marketing", "bank",
  "legal", "office", "utilities", "tax", "other"];
const STATUSES = ["recorded", "approved", "rejected"];
const KEEP = 400;

let pool = null;
const rows = new Map();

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

function today() {
  return new Date(nowMs()).toISOString().slice(0, 10);
}

function idOf() {
  return "EXP-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  rows.clear();
}

/* With a database the entry is read on every call, not kept as the one copy in
   this process: an entry written by a second instance was invisible to a copy
   read once. Without a database this process is the only copy there is. */
async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return rows.has(key) ? (rows.get(key) || null) : null;
  try {
    const found = await db.readMeta(pool, PREFIX + key);
    const record = found.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!record) return null;
    const parsed = JSON.parse(record.value);
    if (parsed && parsed.id) rows.set(key, parsed);
    return parsed;
  } catch (err) {
    console.error("[irx] the operating cost could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(rows.values());
  try {
    const found = await db.readMeta(pool, PREFIX);
    const out = [];
    found.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { rows.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the operating costs could not be read:", err.message);
    return Array.from(rows.values());
  }
}

async function save(record, audit) {
  rows.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "operating_expenses",
    recordId: record.id, source: "expense" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return { id: record.id, category: record.category, amount: record.amount,
    currency: record.currency, date: record.date, vendor: record.vendor || "",
    note: record.note, ref: record.ref || "", status: record.status,
    by: record.by, at: record.at,
    approvedBy: record.approvedBy || "", approvedAt: Number(record.approvedAt) || 0,
    rejectReason: record.rejectReason || "",
    history: (record.history || []).slice(0, 20) };
}

/* A fingerprint of the same entry: the same category, amount, currency, day,
   vendor and note is one cost, and a second row for it is refused rather than
   counted twice in a total. */
function fingerprint(record) {
  return crypto.createHash("sha256").update([
    text(record.category, 40).toLowerCase(), String(record.amount),
    text(record.currency, 3).toUpperCase(), text(record.date, 10),
    text(record.vendor, 120).toLowerCase(), text(record.note, 200).toLowerCase()
  ].join("|")).digest("hex").slice(0, 24);
}

/* What a list of entries adds up to, from the entries themselves: an approved
   entry counts, a recorded one is still waiting for its approval and is named
   apart, and a rejected one counts in nothing. `from` and `to` narrow the days
   the total covers; they are days, never a moment. */
function totals(list, period) {
  const from = text(period && period.from, 10);
  const to = text(period && period.to, 10);
  const map = {};
  let approvedCount = 0;
  let recordedCount = 0;
  let rejectedCount = 0;
  (Array.isArray(list) ? list : []).forEach(function (one) {
    if (!one) return;
    if (one.status === "rejected") { rejectedCount += 1; return; }
    const day = text(one.date, 10);
    if (from && day < from) return;
    if (to && day > to) return;
    const key = text(one.currency, 3).toUpperCase() || "???";
    if (!map[key]) map[key] = { currency: key, approved: 0, pending: 0,
      approvedCount: 0, pendingCount: 0, byCategory: {} };
    const row = map[key];
    const amount = Number(one.amount) || 0;
    if (one.status === "approved") {
      row.approved += amount;
      row.approvedCount += 1;
      row.byCategory[one.category] = (row.byCategory[one.category] || 0) + amount;
      approvedCount += 1;
    } else {
      row.pending += amount;
      row.pendingCount += 1;
      recordedCount += 1;
    }
  });
  const currencies = Object.keys(map).sort().map(function (key) { return map[key]; });
  return { currencies: currencies, approved: approvedCount,
    pending: recordedCount, rejected: rejectedCount };
}

/* ---- the acts of the register ---- */

async function record(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "cost:write")) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not record an operating cost" };
  }
  const category = text(body.category, 40).toLowerCase() || "other";
  if (CATEGORIES.indexOf(category) === -1) {
    return { ok: false, error: "the category is one of: " + CATEGORIES.join(", ") };
  }
  const amount = whole(body.amount);
  if (amount === null) {
    return { ok: false, error: "the amount is a whole number above zero in the currency's minor unit" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "the entry needs its currency" };
  const rawDate = text(body.date, 10);
  const date = rawDate ? dayOf(rawDate) : today();
  if (!date) return { ok: false, error: "the day is a real date, YYYY-MM-DD" };
  const note = text(body.note, 200);
  if (!note) return { ok: false, error: "the entry says what it was for: note" };
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const made = { id: idOf(), category: category, amount: amount, currency: currency,
    date: date, vendor: text(body.vendor, 120), note: note, ref: text(body.ref, 80),
    status: "recorded", by: by, at: at, approvedBy: "", approvedAt: 0, rejectReason: "",
    history: [{ at: at, by: by, what: "recorded", note: amount + " " + currency + " · " + note }] };
  const print = fingerprint(made);
  const twin = (await every()).filter(function (one) {
    return one && one.status !== "rejected" && one.fingerprint === print;
  })[0];
  if (twin) {
    return { ok: false, duplicate: true,
      error: "this operating cost is already recorded (" + twin.id + ")" };
  }
  made.fingerprint = print;
  const audit = [entry("expense.record", made, {
    actor: by, role: text(actor.role, 30),
    after: { category: category, amount: amount, currency: currency, date: date },
    note: note })];
  await save(made, audit);
  return { ok: true, expense: view(made), storage: mode(), audit: audit };
}

/* The approval of an entry, and the refusal of one: both are `cost:verify`, and
   neither is the act of the person who recorded it. A rejection carries its
   reason and stays in the register, so the history of a cost is never erased. */
async function decide(input, who, wanted) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const decision = wanted === "approved" ? "approved" : "rejected";
  if (!rbac.allows(actor.role, "cost:verify")) {
    return { ok: false, status: 403, permission: "cost:verify",
      error: decision === "approved"
        ? "this role may not approve an operating cost"
        : "this role may not refuse an operating cost" };
  }
  const record_ = await load(body.id);
  if (!record_) return { ok: false, status: 404, error: "unknown operating cost" };
  if (record_.status === decision) {
    return { ok: false, duplicate: true,
      error: "this cost is already " + decision };
  }
  if (record_.status !== "recorded") {
    return { ok: false, status: 409,
      error: "a " + record_.status + " cost is not decided again" };
  }
  const by = text(body.by, 80) || text(actor.id, 80) || "finance";
  if (by === text(record_.by, 80)) {
    return { ok: false,
      error: "the cost is decided by someone other than the one who recorded it" };
  }
  const reason = text(body.reason, 300);
  if (decision === "rejected" && !reason) {
    return { ok: false, error: "refusing an operating cost needs its reason" };
  }
  const before = { status: record_.status };
  const at = nowMs();
  record_.status = decision;
  record_.approvedBy = by;
  record_.approvedAt = at;
  record_.rejectReason = decision === "rejected" ? reason : "";
  record_.history = Array.isArray(record_.history) ? record_.history : [];
  record_.history.unshift({ at: at, by: by, what: decision,
    note: decision === "rejected" ? reason : "approved" });
  const audit = [entry(decision === "approved" ? "expense.approve" : "expense.reject",
    record_, { actor: by, role: text(actor.role, 30),
      before: before, after: { status: decision, amount: record_.amount,
        currency: record_.currency }, note: decision === "rejected" ? reason : "approved" })];
  await save(record_, audit);
  return { ok: true, expense: view(record_), storage: mode(), audit: audit };
}

async function approve(input, who) {
  return decide(input, who, "approved");
}

async function reject(input, who) {
  return decide(input, who, "rejected");
}

/* The register as a role may read it: every entry, or one category, one status,
   one currency and one span of days. The totals are computed from the entries
   the filter returned, so a page can never show a total the list contradicts. */
async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the operating costs of the company" };
  }
  const category = text(body.category, 40).toLowerCase();
  if (category && CATEGORIES.indexOf(category) === -1) {
    return { ok: false, error: "the category is one of: " + CATEGORIES.join(", ") };
  }
  const status = text(body.status, 20).toLowerCase();
  if (status && STATUSES.indexOf(status) === -1) {
    return { ok: false, error: "the status is one of: " + STATUSES.join(", ") };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (currency && !/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "the currency is three letters" };
  }
  const from = text(body.from, 10) ? dayOf(body.from) : "";
  if (text(body.from, 10) && !from) return { ok: false, error: "from is a real day, YYYY-MM-DD" };
  const to = text(body.to, 10) ? dayOf(body.to) : "";
  if (text(body.to, 10) && !to) return { ok: false, error: "to is a real day, YYYY-MM-DD" };
  if (from && to && from > to) {
    return { ok: false, error: "the period starts after it ends: from is after to" };
  }
  const all = await every();
  const kept = all.filter(function (one) {
    if (!one) return false;
    if (category && one.category !== category) return false;
    if (status && one.status !== status) return false;
    if (currency && text(one.currency, 3).toUpperCase() !== currency) return false;
    if (from && text(one.date, 10) < from) return false;
    if (to && text(one.date, 10) > to) return false;
    return true;
  }).sort(function (left, right) {
    if (left.date !== right.date) return left.date < right.date ? 1 : -1;
    return Number(right.at || 0) - Number(left.at || 0);
  });
  const summed = totals(kept, { from: from, to: to });
  return { ok: true, storage: mode(), categories: CATEGORIES.slice(),
    statuses: STATUSES.slice(),
    filters: { category: category, status: status, currency: currency,
      from: from, to: to },
    items: kept.slice(0, KEEP).map(view),
    count: kept.length,
    totals: summed.currencies,
    counts: { total: all.length, shown: kept.length, approved: summed.approved,
      pending: summed.pending, rejected: summed.rejected },
    note: "the operating costs of the company, apart from the cost file of a deal: " +
      "an approved entry counts in the total, a recorded one waits for its " +
      "approval and is named apart, and a rejected one counts in nothing" };
}

function forget() {
  rows.clear();
}

module.exports = {
  PREFIX: PREFIX,
  CATEGORIES: CATEGORIES,
  STATUSES: STATUSES,
  mode: mode,
  attach: attach,
  load: load,
  every: every,
  view: view,
  totals: totals,
  dayOf: dayOf,
  record: record,
  approve: approve,
  reject: reject,
  list: list,
  forget: forget
};
