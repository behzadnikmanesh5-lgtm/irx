/* IRX — the collection ledger: the one record of money IRX keeps for a deal.

   Where it lives: one JSON record per deal in the `meta` table under
   `irx:collect:<dealId>`, written whole with its audit line in one transaction,
   the same shape the cost file and the representative registry use. It is the one
   ledger and no second total lives beside it.

   What is enforced here, not in a page:
   - a contract is not money: the commission IRX is owed (`due`) is recorded as a
     term, and it never counts as collected. Only a collection event is money
     received;
   - a collection event names its own id, its date, its receipt reference, the
     contract version and the account that recorded it. The same id twice is
     refused — a repeated event is one record, never two;
   - a refund or a chargeback is its own event, never a negative collection, and
     it can never take away more than what was collected and kept;
   - tax and an amount that only passed through to a third party are kept apart
     from the net income, so the net is what IRX keeps and not the invoice;
   - the settle state is computed from the events: uncollected, partial, settled;
   - a reward is computed only from the net income actually collected, through
     server/rewards.js — the owner's policy, not a second copy of it. */

const crypto = require("crypto");
const db = require("./db.js");
const rewards = require("./rewards.js");

const PREFIX = "irx:collect:";
/* The owner's approval of one collected income's reward, kept apart from the
   ledger and from the reward computation: one record per income, written by the
   owner and by nobody else, never overwritten. */
const APPROVAL = "irx:reward-ok:";
/* One claim on one approval and on one introduction while it is written, in
   the same `meta` table: two approvals arriving at the same moment cannot both
   take the same introduction. The claim is released when the record is written,
   and the approval itself is then the one record. */
const HOLD = "irx:rewardhold:";
const KINDS = ["collection", "refund", "chargeback"];
const STATUSES = ["uncollected", "partial", "settled"];
const KEEP = 400;

let pool = null;
const ledgers = new Map();
const approvals = new Map();
/* The claims of this process when there is no database (the database's own
   `meta` table holds them when there is one). */
const holds = new Set();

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

function idOf() {
  return "COL-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  ledgers.clear();
  approvals.clear();
  holds.clear();
}

/* With a database the ledger is read on every call, not kept as the one copy in
   this process: a collection written by a second instance was invisible to a copy
   read once. Without a database this process is the only copy there is. */
async function load(dealId) {
  const key = text(dealId, 80);
  if (!key) return null;
  if (!pool) return ledgers.has(key) ? (ledgers.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.dealId) ledgers.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the collection ledger could not be read:", err.message);
    return null;
  }
}

/* Every ledger, for the periodic finance summary and for nothing that writes:
   the summary is a reading of the records, and a ledger read once is the same
   record the page reads. */
async function every() {
  if (!pool) return Array.from(ledgers.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.dealId) { ledgers.set(record.dealId, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the collection ledgers could not be read:", err.message);
    return Array.from(ledgers.values());
  }
}

async function save(record, audit) {
  ledgers.set(record.dealId, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.dealId, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "collections",
    recordId: record.dealId, source: "collection" }, extra || {});
}

function blank(dealId, currency) {
  const at = nowMs();
  return { dealId: dealId, currency: currency, due: 0, dueBy: "", dueAt: 0,
    offerVersion: "", events: [], created: at, updated: at, history: [] };
}

/* The numbers of one deal's ledger, from the events themselves and from nothing
   else: what was collected, what came back, what was taken out, and what IRX
   keeps. `due` is the term; `collected` is the money. */
function totals(record) {
  const list = Array.isArray(record && record.events) ? record.events : [];
  let collected = 0;
  let refunds = 0;
  let chargebacks = 0;
  let tax = 0;
  let passThrough = 0;
  list.forEach(function (one) {
    if (one.kind === "collection") {
      collected += Number(one.amount) || 0;
      tax += Number(one.tax) || 0;
      passThrough += Number(one.passThrough) || 0;
    } else if (one.kind === "refund") {
      refunds += Number(one.amount) || 0;
    } else if (one.kind === "chargeback") {
      chargebacks += Number(one.amount) || 0;
    }
  });
  const net = collected - tax - refunds - chargebacks - passThrough;
  const paid = collected - refunds - chargebacks;
  const due = Number(record && record.due) || 0;
  const outstanding = Math.max(due - paid, 0);
  const status = paid <= 0 ? "uncollected" : (outstanding > 0 ? "partial" : "settled");
  return { currency: text(record && record.currency, 3), due: due, collected: collected,
    refunds: refunds, chargebacks: chargebacks, tax: tax, passThrough: passThrough,
    net: net, paid: paid, outstanding: outstanding, status: status };
}

function view(record) {
  if (!record) return null;
  const sum = totals(record);
  return { dealId: record.dealId, currency: record.currency, offerVersion: record.offerVersion,
    due: record.due, dueBy: record.dueBy, dueAt: record.dueAt,
    totals: sum, events: record.events.slice(0, KEEP).map(function (one) {
      return Object.assign({}, one);
    }), updated: record.updated };
}

/* The commission contractually due: the owner's or finance's term. It is a term
   and not money: `collected` stays zero until a collection is recorded. */
async function due(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (["owner", "finance", "manager"].indexOf(String(who.role || "")) === -1) {
    return { ok: false, status: 403, permission: "cost:final",
      error: "the commission due is the owner's or finance's term" };
  }
  const dealId = text(body.dealId, 80);
  if (!dealId) return { ok: false, error: "name the deal: dealId" };
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "the ledger needs its currency" };
  const amount = whole(body.due);
  if (amount === null) return { ok: false, error: "the commission due is an integer, 0 or more" };
  const record = (await load(dealId)) || blank(dealId, currency);
  if (record.currency !== currency) {
    return { ok: false, error: "this ledger is kept in " + record.currency };
  }
  const before = record.due;
  record.due = amount;
  record.dueBy = text(body.by, 80) || text(who.id, 80) || "owner";
  record.dueAt = nowMs();
  record.offerVersion = text(body.offerVersion, 60) || record.offerVersion;
  record.updated = nowMs();
  record.history.unshift({ at: record.updated, by: record.dueBy,
    note: "the commission due is " + amount + " " + currency });
  record.history = record.history.slice(0, KEEP);
  const audit = [entry("collection.due", record, { before: { due: before },
    after: { due: amount }, note: record.dueBy })];
  await save(record, audit);
  return { ok: true, ledger: view(record), storage: mode(), audit: audit };
}

/* One event of money: a collection, a refund or a chargeback. The id is the
   event's own and the same id twice is refused — a retried call never counts the
   money twice. */
async function event(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (["owner", "finance", "manager", "trade"].indexOf(String(who.role || "")) === -1) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not record a collection" };
  }
  const dealId = text(body.dealId, 80);
  if (!dealId) return { ok: false, error: "name the deal: dealId" };
  const kind = text(body.kind, 20) || "collection";
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "an event is a collection, a refund or a chargeback" };
  }
  const id = text(body.id, 80);
  if (!id) return { ok: false, error: "a money event names its own id" };
  const amount = whole(body.amount);
  if (amount === null || amount <= 0) {
    return { ok: false, error: "the amount is an integer above zero in the minor unit" };
  }
  const ref = text(body.ref, 120);
  if (!ref) return { ok: false, error: "a money event names its receipt reference" };
  const record = (await load(dealId)) || blank(dealId, text(body.currency, 3).toUpperCase());
  if (!/^[A-Z]{3}$/.test(record.currency || "")) {
    return { ok: false, error: "the ledger needs its currency" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (currency && currency !== record.currency) {
    return { ok: false, error: "this ledger is kept in " + record.currency + ", not " + currency };
  }
  if (record.events.some(function (one) { return one.id === id; })) {
    return { ok: false, duplicate: true,
      error: "this money event is already recorded (" + id + ")" };
  }
  /* A deduction that the caller did not state is zero; a deduction stated as
     something other than a whole number is refused. */
  const taxIn = body.tax === undefined || body.tax === null ? 0 : whole(body.tax);
  const passIn = body.passThrough === undefined || body.passThrough === null ? 0
    : whole(body.passThrough);
  const tax = kind === "collection" ? taxIn : 0;
  const passThrough = kind === "collection" ? passIn : 0;
  if ((kind === "collection" && tax === null) || (kind === "collection" && passThrough === null)) {
    return { ok: false, error: "the tax and the pass-through are integers, 0 or more" };
  }
  const at = Number(body.at) || nowMs();
  const row = { id: id, kind: kind, at: at, amount: amount, ref: ref,
    tax: kind === "collection" ? tax : 0,
    passThrough: kind === "collection" ? passThrough : 0,
    offerVersion: text(body.offerVersion, 60) || record.offerVersion,
    note: text(body.note, 200), by: text(body.by, 80) || text(who.id, 80) || "finance" };
  record.events.unshift(row);
  record.events = record.events.slice(0, KEEP);
  const sum = totals(record);
  if (sum.net < 0) {
    record.events.shift();
    return { ok: false,
      error: "a refund or a chargeback cannot take away more than what was collected and kept" };
  }
  record.updated = at;
  record.history.unshift({ at: at, by: row.by,
    note: kind + " " + amount + " " + record.currency + " (" + ref + ")" });
  record.history = record.history.slice(0, KEEP);
  const audit = [entry("collection." + kind, record, { recordId: dealId,
    requestId: text(body.requestId, 80), after: { id: id, amount: amount, ref: ref,
      currency: record.currency }, note: row.note })];
  await save(record, audit);
  return { ok: true, event: row, ledger: view(record), storage: mode(), audit: audit };
}

/* The income this ledger may hand to the reward engine: the money actually
   collected and the deductions, for one collection event — never the contract
   term and never the whole invoice. No database is touched here. */
function incomeOf(record, eventId) {
  const sum = totals(record);
  const wanted = text(eventId, 80);
  const pick = (record.events || []).filter(function (one) {
    return one.kind === "collection" && (!wanted || one.id === wanted);
  })[0];
  if (!pick) return { ok: false, why: "there is no collected money in this ledger yet" };
  return { ok: true, income: { id: pick.id, kind: "commission", currency: record.currency,
    collected: pick.amount, tax: pick.tax || 0, passThrough: pick.passThrough || 0,
    refunds: sum.refunds, chargebacks: sum.chargebacks, actual: true, at: pick.at } };
}

/* ---- the owner's approval of a reward ----
   The reward engine says what a collected income would pay; this record says the
   owner approved that payment, for one income, once. Nothing here pays anything. */

function approvalId(dealId, eventId) {
  return text(dealId, 80) + ":" + text(eventId, 80);
}

/* The key of one introduction: a company on one side belongs to the one
   representative that introduced it, and an introduction that names no company
   is one representative's introduction on one deal and one side. */
function introKey(dealId, one) {
  const side = text(one && one.side, 20);
  const partyId = text(one && one.partyId, 80);
  if (partyId) return "party:" + side + ":" + partyId;
  return "deal:" + text(dealId, 80) + ":" + side + ":" + text(one && one.repId, 80);
}

/* One claim on one key while the approval is written: a row of the `meta`
   table when there is a database (the primary key is the lock two processes
   share), and this process's own set otherwise. */
async function takeHold(key) {
  const name = HOLD + key;
  if (pool) {
    try {
      return await db.claimMeta(pool, name, mode());
    } catch (err) {
      console.error("[irx] the reward hold could not be taken:", err.message);
      return false;
    }
  }
  if (holds.has(name)) return false;
  holds.add(name);
  return true;
}

async function dropHold(key) {
  const name = HOLD + key;
  if (pool) {
    try { await db.deleteMeta(pool, name); } catch (err) {
      console.error("[irx] the reward hold could not be released:", err.message);
    }
    return;
  }
  holds.delete(name);
}

async function loadApproval(dealId, eventId) {
  const key = approvalId(dealId, eventId);
  if (!pool) return approvals.get(key) || null;
  try {
    const rows = await db.readMeta(pool, APPROVAL + key);
    const found = rows.filter(function (row) { return row.key === APPROVAL + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.dealId) approvals.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the reward approval could not be read:", err.message);
    return null;
  }
}

async function approvalsOf(dealId) {
  const key = text(dealId, 80);
  if (!key) return [];
  if (!pool) {
    return Array.from(approvals.values()).filter(function (one) {
      return one.dealId === key;
    });
  }
  try {
    const rows = await db.readMeta(pool, APPROVAL + key + ":");
    return rows.map(function (row) {
      try { return JSON.parse(row.value); } catch (err) { return null; }
    }).filter(function (one) { return one && one.dealId === key; });
  } catch (err) {
    console.error("[irx] the reward approvals could not be read:", err.message);
    return [];
  }
}

/* Every reward the owner approved, in every deal: what the payment register
   reads to know each representative's share and whether the owner approved it.
   It reads only, and it reads the record the approval wrote. */
async function allApprovals() {
  if (!pool) return Array.from(approvals.values());
  try {
    const rows = await db.readMeta(pool, APPROVAL);
    return rows.map(function (row) {
      try { return JSON.parse(row.value); } catch (err) { return null; }
    }).filter(function (one) { return one && one.dealId; });
  } catch (err) {
    console.error("[irx] the reward approvals could not be read:", err.message);
    return Array.from(approvals.values());
  }
}

/* The owner approves the reward of one collected income. A contract with no
   collection has no income to approve; a non-owner role is refused; the same
   income is approved once; the computed shares are written into the record, so
   the approval names the exact numbers the owner approved. */
async function approveReward(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (String(who.role || "") !== "owner") {
    return { ok: false, status: 403, permission: "cost:final",
      error: "a payable reward is approved by the owner, not by this role" };
  }
  const dealId = text(body.dealId, 80);
  if (!dealId) return { ok: false, error: "name the deal: dealId" };
  const record = await load(dealId);
  if (!record) return { ok: false, status: 404, error: "this deal has no collection ledger yet" };
  const income = incomeOf(record, body.eventId);
  if (!income.ok) return { ok: false, error: income.why };
  const existing = await loadApproval(dealId, income.income.id);
  if (existing) {
    return { ok: false, duplicate: true, status: 409,
      error: "this collected income already has the owner's approval (" + income.income.id + ")" };
  }
  const list = Array.isArray(body.attributions) ? body.attributions : [];
  if (!list.length) return { ok: false, error: "a reward needs the introduction it is for" };
  /* The company each attribution names is read from the central registry
     (server/parties.js): rewards.reward refuses a commission for a company AI
     or the manager registered (OD-18), and a company id that is not in the
     registry fails closed rather than skipping the check. */
  const named = [];
  list.forEach(function (one) {
    const id = text(one && one.partyId, 80);
    if (id && named.indexOf(id) === -1) named.push(id);
  });
  let registryList = null;
  if (named.length) {
    const parties = require("./parties.js");
    registryList = [];
    for (const id of named) {
      const found = await parties.find(id);
      if (!found) {
        return { ok: false, status: 404,
          error: "the attribution names a company not in the registry: " + id };
      }
      registryList.push({ id: found.id, registeredBy: found.registeredBy || "" });
    }
  }
  const computed = rewards.reward({ income: income.income, attributions: list,
    serviceRateBp: body.serviceRateBp, agreedMinor: body.agreedMinor,
    agreedBp: body.agreedBp,
    ownerApproved: true, seen: [], registry: registryList });
  if (!computed.ok) return { ok: false, error: computed.why || "the reward could not be computed" };

  /* The introduction is one, and it belongs to one representative:
     - the same representative's introduction on one deal and one side is
       approved once (a second approval on the same deal is a duplicate, 409);
     - a company on one side is introduced by one representative, and another
       representative claiming it is an ownership conflict (409); the same
       representative claiming it again is a duplicate (409), whatever deal it
       names.
     A refused introduction writes nothing; the refusal names the introduction. */
  const prior = await allApprovals();
  const seenParty = {};
  for (const one of list) {
    const repId = text(one && one.repId, 80);
    const partyId = text(one && one.partyId, 80);
    const side = text(one && one.side, 20);
    const key = introKey(dealId, one);
    if (partyId) {
      const inList = side + "|" + partyId;
      if (seenParty[inList] && seenParty[inList] !== repId) {
        return { ok: false, duplicate: true, ownership: true, status: 409,
          introduction: key,
          error: "this company (" + partyId + ") cannot be introduced on the " + side +
            " side by two representatives" };
      }
      seenParty[inList] = repId;
    }
    for (const old of prior) {
      const atts = Array.isArray(old && old.attributions) ? old.attributions : [];
      for (const att of atts) {
        if (!att || typeof att !== "object") continue;
        const oldRep = text(att.repId, 80);
        const oldSide = text(att.side, 20);
        const oldParty = text(att.partyId, 80);
        if (partyId && oldParty === partyId && oldSide === side) {
          if (oldRep !== repId) {
            return { ok: false, duplicate: true, ownership: true, status: 409,
              introduction: key,
              error: "this company (" + partyId + ") was already introduced by another " +
                "representative (" + oldRep + ")" };
          }
          return { ok: false, duplicate: true, status: 409, introduction: key,
            error: "this company (" + partyId + ") is already introduced by this " +
              "representative (" + text(old.dealId, 80) + " " +
              text(old.eventId, 80) + ")" };
        }
        if (text(old.dealId, 80) === dealId && oldRep === repId && oldSide === side) {
          return { ok: false, duplicate: true, status: 409, introduction: key,
            error: "this introduction is already approved (" + text(old.dealId, 80) + " " +
              text(old.eventId, 80) + ")" };
        }
      }
    }
  }

  /* One claim on the approval and on each introduction while it is written:
     two approvals arriving at the same moment cannot both pass the checks
     above. A claim that is already taken is a conflict (409), and the claims
     this call took are released when the record is written or refused. */
  const holdKeys = ["approval:" + approvalId(dealId, income.income.id)]
    .concat(list.map(function (one) { return "intro:" + introKey(dealId, one); }));
  const held = [];
  for (const key of holdKeys) {
    if (held.indexOf(key) !== -1) continue;
    const got = await takeHold(key);
    if (!got) {
      for (const done of held) await dropHold(done);
      return { ok: false, duplicate: true, busy: true, status: 409,
        error: "this income or its introduction is being approved at the same moment; read again" };
    }
    held.push(key);
  }
  try {
    const at = nowMs();
    const approval = { dealId: dealId, eventId: income.income.id, currency: record.currency,
      state: "payable", net: computed.net, total: computed.total,
      capped: Boolean(computed.capped),
      rewards: computed.rewards.map(function (one) {
        return { repId: one.repId, side: one.side, bp: one.bp, minor: one.minor,
          capped: Boolean(one.capped), agreed: Boolean(one.agreed),
          agreedMinor: one.agreedMinor === undefined ? null : one.agreedMinor,
          agreedBp: one.agreedBp === undefined ? null : one.agreedBp,
          partyId: one.partyId || "" };
      }),
      attributions: list.map(function (one) {
        /* Who registered the record: kept with the approval so the refusal of a
           commission for an AI or manager record stays with the record itself. */
        return { repId: text(one && one.repId, 80), side: text(one && one.side, 20),
          approvedAt: Number(one && one.approvedAt) || 0,
          evidenced: Boolean(one && one.evidenced === true),
          registeredBy: text(one && one.registeredBy, 40),
          partyId: text(one && one.partyId, 80) };
      }),
      serviceRateBp: Number(body.serviceRateBp) || 0,
      approvedBy: text(who.id, 80) || "owner", approvedAt: at,
      note: text(body.note, 200) };
    const audit = [{ action: "reward.approved", recordTable: "rewards", recordId: dealId,
      source: "collection", after: { eventId: approval.eventId, total: approval.total,
        currency: approval.currency, rewards: approval.rewards }, note: approval.note }];
    approvals.set(approvalId(dealId, income.income.id), approval);
    if (pool) {
      await db.writeMetaAudited(pool, APPROVAL + approvalId(dealId, income.income.id),
        JSON.stringify(approval), audit);
    }
    return { ok: true, approval: approval, storage: mode(), audit: audit };
  } finally {
    for (const key of held) await dropHold(key);
  }
}

function forget() {
  ledgers.clear();
  approvals.clear();
  holds.clear();
}

module.exports = {
  PREFIX: PREFIX,
  APPROVAL: APPROVAL,
  HOLD: HOLD,
  KINDS: KINDS,
  STATUSES: STATUSES,
  mode: mode,
  attach: attach,
  load: load,
  every: every,
  view: view,
  totals: totals,
  due: due,
  event: event,
  incomeOf: incomeOf,
  introKey: introKey,
  approveReward: approveReward,
  loadApproval: loadApproval,
  approvalsOf: approvalsOf,
  allApprovals: allApprovals,
  forget: forget
};
