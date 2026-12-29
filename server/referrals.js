/* IRX — logistics referral records: IRX introduces a logistics or trade service
   provider to a customer; the provider alone contracts, prices and performs the
   service, and IRX records the referral commission the owner agreed, when it
   becomes eligible, and the actual receipts.

   What is enforced here, not in a page:
   - the provider is a real provider of the registry (server/providers.js), and
     the customer or case named is a real record; an introduction never becomes
     a shipment or a completed transaction by being recorded;
   - the commission is one agreed basis: a percentage of the service fee or the
     commission, or a fixed amount, in the currency's minor unit with integer
     arithmetic. The expected amount is computed from the basis and can never be
     silently changed by a receipt;
   - an introduction is not eligible money: eligibility is a separate step after
     the service, and a receipt is recorded only after eligibility, with its own
     id, reference and day. Receipts can never exceed the agreed amount and the
     same receipt id twice is refused;
   - only the owner, the manager or finance records a referral, eligibility or
     receipt; a scoped account reads only a referral of its own company. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const requestRules = require("./request.js");

const PREFIX = "irx:referral:";
const BASES = ["percent_of_service_fee", "percent_of_commission", "fixed_fee"];
const STATUSES = ["introduced", "eligible", "received", "cancelled"];
const CREATE_ROLES = ["owner", "manager"];
const MONEY_ROLES = ["owner", "manager", "finance"];
const KEEP = 300;
const RECEIPTS_KEEP = 500;

let pool = null;
const records = new Map();

function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function whole(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

function dayOf(value) {
  const raw = text(value, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const at = new Date(raw + "T00:00:00Z");
  return !isNaN(at.getTime()) && at.toISOString().slice(0, 10) === raw ? raw : "";
}

function idOf(prefix) {
  return (prefix || "REF") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  records.clear();
}

async function load(strict) {
  if (!pool) return Array.from(records.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    records.clear();
    next.forEach(function (record, id) { records.set(id, record); });
    return Array.from(records.values());
  } catch (err) {
    console.error("[irx] the referrals could not be read:", err.message);
    if (strict) throw err;
    return Array.from(records.values());
  }
}

async function save(record, audit) {
  records.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "referrals",
    recordId: record.id, requestId: record.opportunityId || "", source: "referral" }, extra || {});
}

/* The agreed amount in the currency's minor unit. A percentage is basis points
   (1500 = 15%) of the named base; a fixed fee is the whole amount. */
function commissionFor(basis, baseMinor, rateBp, fixedMinor) {
  const name = text(basis, 40).toLowerCase();
  if (BASES.indexOf(name) === -1) {
    return { ok: false, why: "the basis is one of: " + BASES.join(", ") };
  }
  if (name === "fixed_fee") {
    const fixed = whole(fixedMinor);
    if (fixed === null || fixed <= 0) {
      return { ok: false, why: "a fixed referral fee is an integer above zero" };
    }
    return { ok: true, expectedMinor: fixed, baseMinor: 0, rateBp: 0 };
  }
  const base = whole(baseMinor);
  if (base === null || base <= 0) {
    return { ok: false, why: "the base amount is an integer above zero in the minor unit" };
  }
  const rate = Number(rateBp);
  if (!Number.isInteger(rate) || rate <= 0 || rate > 10000) {
    return { ok: false, why: "the rate is a whole number of basis points from 1 to 10000" };
  }
  return { ok: true, expectedMinor: Number((BigInt(base) * BigInt(rate)) / BigInt(10000)),
    baseMinor: base, rateBp: rate };
}

function receivedOf(record) {
  return (Array.isArray(record.receipts) ? record.receipts : [])
    .reduce(function (sum, one) { return sum + (Number(one.amountMinor) || 0); }, 0);
}

function view(record) {
  if (!record) return null;
  const received = receivedOf(record);
  const expected = Number(record.expectedMinor) || 0;
  return {
    id: record.id,
    providerId: record.providerId, providerName: record.providerName || "",
    providerKinds: (record.providerKinds || []).slice(),
    customerPartyId: record.customerPartyId || "",
    customerName: record.customerName || "",
    opportunityId: record.opportunityId || "",
    serviceId: record.serviceId || "",
    disclosureId: record.disclosureId || "",
    basis: record.basis,
    baseMinor: Number(record.baseMinor) || 0,
    rateBp: Number(record.rateBp) || 0,
    fixedMinor: Number(record.fixedMinor) || 0,
    expectedMinor: expected,
    currency: record.currency,
    status: record.status || "introduced",
    receivedMinor: received,
    outstandingMinor: Math.max(expected - received, 0),
    receipts: (record.receipts || []).slice(0, RECEIPTS_KEEP).map(function (one) { return Object.assign({}, one); }),
    eligibility: record.eligibility ? Object.assign({}, record.eligibility) : null,
    reason: record.reason || "",
    by: record.by || "", created: Number(record.created) || 0,
    updated: Number(record.updated) || 0,
    history: (record.history || []).slice(0, 50)
  };
}

async function create(input, who, context) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (CREATE_ROLES.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager records a referral agreement" };
  }
  const ctx = context && typeof context === "object" ? context : {};
  const providerId = text(body.providerId, 80);
  if (!providerId) return { ok: false, status: 400, error: "a referral names the provider: providerId" };
  const provider = ctx.provider ||
    (Array.isArray(ctx.providers) ? ctx.providers.filter(function (one) {
      return one && one.id === providerId;
    })[0] : null);
  if (!provider) return { ok: false, status: 404, error: "unknown provider: " + providerId };
  if (provider.id !== providerId) return { ok: false, status: 404, error: "unknown provider: " + providerId };
  const basis = text(body.basis, 40).toLowerCase() || "percent_of_service_fee";
  const computed = commissionFor(basis, body.baseMinor, body.rateBp, body.fixedMinor);
  if (!computed.ok) return { ok: false, status: 400, error: computed.why };
  if (!(computed.expectedMinor > 0)) {
    return { ok: false, status: 400,
      error: "the agreed referral amount is above zero in the minor unit" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, status: 400, error: "the currency is three letters" };
  const customerPartyId = text(body.customerPartyId || body.partyId, 80);
  let customerName = text(body.customerName, 160);
  if (customerPartyId) {
    if (Array.isArray(ctx.parties)) {
      const found = ctx.parties.filter(function (one) {
        return one && one.id === customerPartyId;
      })[0] || null;
      if (!found) {
        return { ok: false, status: 404, error: "unknown customer company: " + customerPartyId };
      }
      customerName = text(found.company || found.name, 160) || customerName;
    }
  }
  const opportunityId = text(body.opportunityId || body.caseId, 80);
  if (opportunityId) {
    if (opportunityId.indexOf("REQ-") !== 0) {
      return { ok: false, status: 400, error: "an opportunity is a case id: REQ-…" };
    }
    if (Array.isArray(ctx.requests) && !ctx.requests.some(function (one) {
      return one && one.id === opportunityId;
    })) {
      return { ok: false, status: 404, error: "unknown case: " + opportunityId };
    }
  }
  const path = text(body.path, 20).toLowerCase();
  if (path && requestRules.PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400, error: "the trade path is one of: " + requestRules.PATHS.join(", ") };
  }
  const disclosureId = text(body.disclosureId, 80);
  if (body.disclosureRequired && !disclosureId) {
    return { ok: false, status: 400,
      error: "an introduction that discloses a contact names its disclosure record" };
  }
  if (disclosureId && Array.isArray(ctx.disclosures)) {
    const release = ctx.disclosures.filter(function (one) {
      return one && one.id === disclosureId;
    })[0] || null;
    if (!release) return { ok: false, status: 404, error: "unknown disclosure: " + disclosureId };
    if (release.held || (release.review && release.review.decision === "reject") ||
        release.status === "cancelled" || release.status === "rejected") {
      return { ok: false, status: 409,
        error: "the disclosure is held or rejected, so no introduction is made under it" };
    }
  }
  await load(true);
  const serviceId = text(body.serviceId, 80);
  const twin = Array.from(records.values()).filter(function (one) {
    return one && one.status !== "cancelled" &&
      String(one.providerId || "") === providerId &&
      String(one.customerPartyId || "") === customerPartyId &&
      String(one.opportunityId || "") === opportunityId &&
      String(one.serviceId || "") === serviceId;
  })[0] || null;
  if (twin) {
    return { ok: false, duplicate: true, status: 409, existingId: twin.id,
      error: "this provider is already introduced for that customer and opportunity (" +
        twin.id + ")" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = {
    id: idOf("REF"), providerId: providerId, providerName: text(provider.name, 160),
    providerKinds: (provider.kinds || []).slice(),
    customerPartyId: customerPartyId,
    customerName: customerName,
    opportunityId: opportunityId,
    serviceId: serviceId,
    disclosureId: disclosureId,
    basis: basis, baseMinor: computed.baseMinor, rateBp: computed.rateBp,
    fixedMinor: basis === "fixed_fee" ? computed.expectedMinor : 0,
    expectedMinor: computed.expectedMinor, currency: currency,
    status: "introduced", receipts: [], eligibility: null,
    reason: "", by: by, created: at, updated: at,
    history: [{ at: at, by: by, action: "referral.introduced",
      note: "provider " + text(provider.name, 120) +
        (opportunityId ? " on " + opportunityId : "") }]
  };
  const audit = [entry("referral.create", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { providerId: providerId, customerPartyId: customerPartyId,
      opportunityId: opportunityId, basis: basis, baseMinor: computed.baseMinor,
      rateBp: computed.rateBp, expectedMinor: computed.expectedMinor,
      currency: currency, disclosureId: disclosureId, status: "introduced" },
    note: "IRX introduces; the provider contracts and performs"
  })];
  await save(record, audit);
  return { ok: true, referral: view(record), storage: mode(), audit: audit,
    note: "an introduction is not a completed transaction or a receipt" };
}

async function eligible(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (MONEY_ROLES.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "only the owner, the manager or finance marks a referral eligible" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown referral" };
  if (record.status !== "introduced") {
    return { ok: false, status: 409, duplicate: true,
      error: "this referral is already " + record.status };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const note = text(body.note, 300) || "the service was performed";
  record.status = "eligible";
  record.eligibility = { at: at, by: by, note: note, serviceId: text(body.serviceId, 80) || record.serviceId };
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "referral.eligible", note: note });
  const audit = [entry("referral.eligible", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    before: { status: "introduced" }, after: { status: "eligible", note: note }, note: note
  })];
  await save(record, audit);
  return { ok: true, referral: view(record), storage: mode(), audit: audit };
}

async function receive(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (MONEY_ROLES.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "only the owner, the manager or finance records a referral receipt" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown referral" };
  if (record.status === "cancelled") return { ok: false, status: 409, error: "this referral is cancelled" };
  if (record.status === "introduced") {
    return { ok: false, status: 409, error: "the referral is not eligible for a receipt yet" };
  }
  const amountMinor = whole(body.amountMinor);
  if (amountMinor === null || amountMinor <= 0) {
    return { ok: false, status: 400,
      error: "a receipt amount is an integer above zero in the minor unit" };
  }
  const ref = text(body.ref || body.reference, 120);
  if (!ref) return { ok: false, status: 400, error: "a receipt names its reference" };
  const receiptId = text(body.receiptId || body.id2 || body.receipt, 80) || idOf("RCP");
  if ((record.receipts || []).some(function (one) { return one.id === receiptId; })) {
    return { ok: false, status: 409, duplicate: true,
      error: "this referral receipt is already recorded (" + receiptId + ")" };
  }
  if ((record.receipts || []).length >= RECEIPTS_KEEP) {
    return { ok: false, status: 409,
      error: "this referral already keeps the maximum number of receipts" };
  }
  const received = receivedOf(record);
  if (received + amountMinor > Number(record.expectedMinor || 0)) {
    return { ok: false, status: 400,
      error: "the receipts cannot exceed the agreed referral amount" };
  }
  const day = body.at || body.day ? dayOf(body.at || body.day) : new Date().toISOString().slice(0, 10);
  if (!day) return { ok: false, status: 400, error: "the receipt day is a real day: YYYY-MM-DD" };
  const at = nowMs();
  const by = text(actor.id, 80) || "finance";
  const row = { id: receiptId, at: day, amountMinor: amountMinor, ref: ref,
    note: text(body.note, 200), by: by, recordedAt: at };
  record.receipts = Array.isArray(record.receipts) ? record.receipts : [];
  record.receipts.unshift(row);
  record.receipts = record.receipts.slice(0, RECEIPTS_KEEP);
  record.status = received + amountMinor >= Number(record.expectedMinor || 0)
    ? "received" : "eligible";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "referral.receipt",
    note: amountMinor + " " + record.currency + " (" + ref + ")" });
  const audit = [entry("referral.receipt", record, {
    actor: by, role: text(actor.role, 40) || "finance",
    after: { receiptId: receiptId, amountMinor: amountMinor, ref: ref, day: day,
      receivedMinor: received + amountMinor, status: record.status }, note: ref
  })];
  await save(record, audit);
  return { ok: true, referral: view(record), receipt: row,
    storage: mode(), audit: audit };
}

async function cancel(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (CREATE_ROLES.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager cancels a referral" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown referral" };
  if (record.status === "cancelled") {
    return { ok: false, status: 409, duplicate: true, error: "this referral is already cancelled" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < 2) return { ok: false, status: 400, error: "cancelling a referral needs its reason" };
  if (receivedOf(record) > 0) {
    return { ok: false, status: 409,
      error: "a referral with recorded receipts cannot be cancelled" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.status = "cancelled";
  record.reason = reason;
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "referral.cancel", note: reason });
  const audit = [entry("referral.cancel", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { status: "cancelled", reason: reason }, note: reason
  })];
  await save(record, audit);
  return { ok: true, referral: view(record), storage: mode(), audit: audit };
}

async function list(who, input) {
  await load();
  const actor = who || {};
  if (!rbac.allows(actor.role, "party:read") && !rbac.allows(actor.role, "cost:read")) {
    return { ok: false, status: 403, permission: "party:read",
      error: "this role may not read referrals" };
  }
  const body = input && typeof input === "object" ? input : {};
  const full = rbac.allows(actor.role, "records:all");
  const rows = Array.from(records.values()).filter(function (one) {
    if (full) return true;
    return Boolean(actor.partyId && String(one.customerPartyId || "") === String(actor.partyId));
  }).sort(function (left, right) {
    return Number(right.updated || 0) - Number(left.updated || 0);
  });
  if (text(body.id, 80)) {
    const one = rows.filter(function (row) { return row.id === text(body.id, 80); })[0] || null;
    if (!one) return { ok: false, status: 404, error: "unknown referral: " + text(body.id, 80) };
    return { ok: true, storage: mode(), referral: view(one) };
  }
  return { ok: true, storage: mode(), total: rows.length,
    bases: BASES.slice(), statuses: STATUSES.slice(),
    referrals: rows.slice(0, KEEP).map(view),
    note: "IRX is the introducer only: the provider prices, contracts and performs" };
}

function forget() {
  records.clear();
}

module.exports = {
  PREFIX: PREFIX, BASES: BASES, STATUSES: STATUSES,
  CREATE_ROLES: CREATE_ROLES, MONEY_ROLES: MONEY_ROLES,
  mode: mode, attach: attach, load: load, view: view, commissionFor: commissionFor,
  create: create, eligible: eligible, receive: receive, cancel: cancel,
  list: list, forget: forget
};
