/* IRX — the cost file of one deal: its lines, its documents, its commission, its
   three price states and its final offer versions. Every rule of arithmetic is
   server/costing.js; this file is the record and the order of acts.

   Where a file lives: one JSON record per deal in the `meta` table, under
   `irx:cost:<dealId>`, written whole with its audit line in one transaction.
   Why not a table of rows: a deal's costs are one file that is read and priced
   together, the table it would need is a migration that has not been approved, and
   a row-by-row table without that migration is a migration in the dark. The `meta`
   table is the one every database has, so a cost file survives a restart today;
   when the owner approves a table for cost lines, this file is the one place that
   moves.

   What is enforced here, not in a page:
   - a line is refused when its arithmetic is not one of the bases, when its
     currency is unknown, or when the same line is already in the file;
   - only a line the owner can point at a document becomes verified, and the
     person who wrote a line is not the person who verifies it;
   - a cost that the delivery term in the price already covers is kept as
     included, with the line that covers it, and never added twice;
   - the final offer is made only from verified lines, with its own version,
     currency, delivery term, validity and a price at or above the cost;
   - the commission is a line of its own, never part of a provider's cost;
   - margin is computed here and handed only to a role that may see it;
   - every act is written to the audit trail with the file. */

const crypto = require("crypto");
const costing = require("./costing.js");
const rbac = require("./rbac.js");
const db = require("./db.js");
const documents = require("./documents.js");

const PREFIX = "irx:cost:";
const KEEP = 400;

let pool = null;
const files = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

/* The stable account id of the person behind a cost act, when the route sent one.
   The display name stays beside it for people to read; the separation-of-duties
   rules compare this id, never the name. */
function actorIdOf(body) {
  const one = body && typeof body === "object" ? body : {};
  const person = one.person && typeof one.person === "object" ? one.person : null;
  const who = one.who && typeof one.who === "object" ? one.who : null;
  return text(one.byId || (person && person.id) || (who && who.id), 80);
}

/* Are the writer of a record and the person now acting the same person? By the
   stable account id when both sides carry one: two accounts with the same display
   name are still two people, and one account's name can differ between two ways of
   signing in. A legacy record written before ids were kept has no id, and keeps the
   old rule of comparing the display name, so an old line or document is judged the
   way it always was. */
function sameActor(recordId, recordName, actorId, actorName, namesNeeded) {
  const left = text(recordId, 80);
  const right = text(actorId, 80);
  if (left && right) return left === right;
  const one = text(recordName, 80);
  const two = text(actorName, 80);
  if (namesNeeded && (!one || !two)) return false;
  return one === two;
}

function idOf(prefix) {
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  files.clear();
  rates = null;
}

/* ---- the rates: one record per rate, and the list a conversion reads ---- */

let rates = null;

const RATE = "irx:rate:";

async function ratesFor(body) {
  if (Array.isArray(body && body.rates)) return body.rates;
  return rateList();
}

/* The list is read from the database on every call, not kept as a copy in this
   process: a rate written by another process — a second instance, or the one a
   restart left — was invisible to a copy read once at start-up, and a page kept
   answering `unknown rate` for a document that was in the table. Without a
   database the list lives here, which is all memory mode has. */
async function rateList() {
  if (!pool) return rates || (rates = []);
  try {
    const rows = await db.readMeta(pool, RATE);
    return rows.map(function (row) {
      try { return JSON.parse(row.value); } catch (err) { return null; }
    }).filter(Boolean).sort(function (left, right) {
      /* Newest first: the conversion takes the first usable rate, so the latest
         rate that was in force is the one used. */
      return Number(right.at) - Number(left.at);
    });
  } catch (err) {
    console.error("[irx] rates could not be read:", err.message);
    return [];
  }
}

/* A rate record is the owner's or finance's: a pair of currencies, a number, where
   it came from, which kind it is, when it was taken and when it stops being a
   price. The same pair from the same source at the same moment is one record. */
async function rateAdd(input, viewer) {
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(viewer && viewer.role, "rate:write")) {
    return { ok: false, status: 403, permission: "rate:write",
      error: "this role may not write a rate" };
  }
  const from = text(body.from, 3).toUpperCase();
  const to = text(body.to, 3).toUpperCase();
  const source = costing.currency(from);
  const target = costing.currency(to);
  if (!source || !target) return { ok: false, error: "two known currencies are needed" };
  if (from === to) return { ok: false, error: "a rate is between two different currencies" };
  const kind = text(body.kind, 20) || "manual";
  if (costing.RATE_KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "the kind is one of: " + costing.RATE_KINDS.join(", ") };
  }
  const value = costing.rateValue(body.rate);
  if (!value.ok) return { ok: false, error: value.error };
  const at = Number(body.at) || nowMs();
  const expires = Number(body.expires) || 0;
  if (expires && expires < at) return { ok: false, error: "a rate cannot expire before it is taken" };
  const record = {
    id: idOf("RATE"), from: from, to: to, rate: text(body.rate, 30), kind: kind,
    source: text(body.source, 120), by: text(body.by, 80) || "owner",
    at: at, expires: expires, created: nowMs()
  };
  const list = await rateList();
  const twin = list.filter(function (one) {
    return one.from === from && one.to === to && one.source === record.source &&
      one.kind === kind && Number(one.at) === at;
  })[0];
  if (twin) return { ok: false, duplicate: true, error: "this rate is already recorded (" + twin.id + ")" };
  /* The copy in this process is the list only when there is no database; with one,
     the next read takes the row from the table, not from a copy left here. */
  if (!pool) rates = list.concat([record]);
  const audit = [{ action: "rate.add", recordTable: "rates", recordId: record.id,
    after: { from: from, to: to, rate: record.rate, kind: kind }, note: record.source }];
  if (pool) await db.writeMetaAudited(pool, RATE + record.id, JSON.stringify(record), audit);
  return { ok: true, rate: record, storage: mode(), audit: audit };
}

/* An expired rate is a fact, not a deletion: it is marked with the moment it stops
   being used, and the record of what it was stays. */
async function rateExpire(id, viewer) {
  if (!rbac.allows(viewer && viewer.role, "rate:write")) {
    return { ok: false, status: 403, permission: "rate:write",
      error: "this role may not change a rate" };
  }
  const list = await rateList();
  const record = list.filter(function (one) { return one.id === text(id, 60); })[0];
  if (!record) return { ok: false, status: 404, error: "unknown rate" };
  if (record.expires && Number(record.expires) <= nowMs()) {
    return { ok: false, duplicate: true, error: "this rate has already expired" };
  }
  record.expires = nowMs();
  const audit = [{ action: "rate.expire", recordTable: "rates", recordId: record.id,
    after: { expires: record.expires }, note: "the rate was ended" }];
  if (pool) await db.writeMetaAudited(pool, RATE + record.id, JSON.stringify(record), audit);
  return { ok: true, rate: record, storage: mode(), audit: audit };
}

async function load(dealId) {
  const key = String(dealId || "");
  /* With a database the file is read on every call, not kept as the one copy in
     this process: a cost line written by a second instance, or by the process
     before it restarted, was invisible to a copy read once, and a save from that
     copy could overwrite it. Without a database this process is the only copy. */
  if (!pool) return files.has(key) ? (files.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) { files.set(key, null); return null; }
    const file = JSON.parse(found.value);
    files.set(key, file);
    return file;
  } catch (err) {
    console.error("[irx] cost file could not be read:", err.message);
    return null;
  }
}

/* The record and the line that says who changed it are kept together where there is
   a database: a cost file without its audit line is a number nobody can explain. */
async function save(file, audit) {
  files.set(file.dealId, file);
  if (pool) await db.writeMetaAudited(pool, PREFIX + file.dealId, JSON.stringify(file), audit);
  return audit;
}

function entry(action, file, extra) {
  return Object.assign({ action: action, recordTable: "cost_files",
    recordId: file.id, requestId: file.dealId, source: "cost" }, extra || {});
}

/* A line's fingerprint: the same cost written twice is one cost, and a second row
   for the same service is refused rather than added to the total. */
function fingerprint(line) {
  return crypto.createHash("sha256").update([
    text(line.category, 40).toLowerCase(), text(line.provider, 120).toLowerCase(),
    text(line.description, 160).toLowerCase(), text(line.basis, 20),
    text(line.amount, 30), text(line.currency, 3).toUpperCase(),
    text(line.quantity, 30), text(line.serviceId, 80)
  ].join("|")).digest("hex").slice(0, 24);
}

/* The file of one deal, opened once: it carries the deal's own identity so a cost
   can never be attached to a deal nobody can find. */
function blank(deal, baseCurrency, by) {
  const at = nowMs();
  const goods = (deal && deal.goods) || {};
  return {
    id: idOf("CF"),
    dealId: String(deal.id || ""),
    product: text(deal.product, 120),
    buyerCompany: text(deal.buyerCompany, 120),
    supplierName: text(deal.supplierName, 120),
    baseCurrency: text(baseCurrency, 3).toUpperCase() || "USD",
    goods: {
      qty: text(goods.qty || deal.qty, 30),
      unit: text(goods.unit || deal.unit, 20),
      price: text(goods.price || deal.value, 30),
      currency: text(goods.currency || deal.currency, 3).toUpperCase() ||
        text(baseCurrency, 3).toUpperCase() || "USD"
    },
    offer: { currency: "", incoterm: "", validUntil: "", price: "", version: 0 },
    lines: [],
    versions: [],
    version: 1,
    created: at,
    createdBy: text(by, 80) || "owner",
    updated: at
  };
}

async function read(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = body.deal;
  const viewer = body.viewer || {};
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the cost of a deal" };
  }
  let file = await load(deal.id);
  const storage = mode();
  if (!file) {
    return { ok: true, file: null, storage: storage, deal: { id: deal.id,
      product: deal.product, value: deal.value }, totals: null };
  }
  const rates = await ratesFor(body);
  const at = Number(body.at) || nowMs();
  const totals = costing.totals(file, { rates: rates, at: at });
  return withMargin({ ok: true, file: file, storage: storage, totals: totals,
    warnings: costing.rateWarnings(rates, at) }, viewer, totals, file, rates, at);
}

/* Margin and the offered price are the one thing a role without `margin:read` never
   receives: the numbers are dropped here, so a page cannot show what it was not
   given. */
function withMargin(answer, viewer, totals, file, rates, at) {
  if (!totals || !totals.ok) return answer;
  if (!rbac.allows(viewer.role, "margin:read")) {
    answer.margin = null;
    return answer;
  }
  const offer = (file && file.offer) || {};
  if (!offer.price || !offer.currency) {
    answer.margin = { known: false, why: "no price is set on the deal yet" };
    return answer;
  }
  const snapshot = (Array.isArray(file.versions) ? file.versions : []).filter(function (one) {
    return Number(one && one.version) === Number(offer.version);
  })[0];
  if (!snapshot || Number(snapshot.calculationVersion) !== 2) {
    answer.margin = { known: false,
      why: "this final offer predates an auditable pricing snapshot; make a new final offer" };
    return answer;
  }
  const money = costing.currency(snapshot.currency);
  if (!money) {
    answer.margin = { known: false, why: "the saved offer has an unknown currency" };
    return answer;
  }
  const cost = costing.parse(snapshot.cost, money.exponent);
  const commission = costing.parse(snapshot.commission, money.exponent);
  if (!cost.ok || !commission.ok) {
    answer.margin = { known: false, why: "the saved offer totals could not be read" };
    return answer;
  }
  const built = costing.marginOf({ currency: snapshot.currency, price: snapshot.price },
    cost.minor, commission.minor);
  if (!built.ok || snapshot.build !== costing.show(built.build, money.exponent) ||
      snapshot.margin !== built.value) {
    answer.margin = { known: false, why: "the saved offer snapshot does not balance",
      below: Boolean(built.below) };
    return answer;
  }
  answer.margin = { known: true, currency: snapshot.currency,
    price: { value: costing.show(built.price, money.exponent) },
    build: { value: costing.show(built.build, money.exponent) },
    margin: { value: built.value }, at: Number(snapshot.at) || 0,
    conversion: snapshot.conversion || { cost: [], commission: [] } };
  return answer;
}

async function open(input) {
  const body = input && typeof input === "object" ? input : {};
  const deal = body.deal;
  const viewer = body.viewer || {};
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:write")) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not open a cost file" };
  }
  const found = await load(deal.id);
  if (found) return { ok: true, file: found, storage: mode(), existed: true };
  const file = blank(deal, body.baseCurrency, body.by);
  const base = costing.currency(file.baseCurrency);
  if (!base) return { ok: false, error: "unknown base currency: " + text(body.baseCurrency, 3) };
  if (!costing.currency(file.goods.currency)) {
    return { ok: false, error: "unknown currency of the goods: " + file.goods.currency };
  }
  const audit = [entry("cost.open", file, { after: { base: file.baseCurrency,
    goods: file.goods.price + " " + file.goods.currency } })];
  await save(file, audit);
  return { ok: true, file: file, storage: mode(), existed: false, audit: audit };
}

/* A line is asked for, not trusted: the arithmetic is computed before it is kept,
   a line already in the file is refused, and a category the delivery term already
   covers is kept as included with the line that covers it. */
async function addLine(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:write")) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not add a cost line" };
  }
  const opened = await open({ deal: deal, viewer: viewer, baseCurrency: body.baseCurrency,
    by: body.by });
  if (!opened.ok && !opened.file) return opened;
  const file = opened.file;
  const line = body.line && typeof body.line === "object" ? body.line : {};
  const category = text(line.category, 40).toLowerCase() || "other";
  if (category === "commission") {
    return { ok: false, error: "the commission is its own act, not a cost line" };
  }
  const record = {
    id: idOf("CL"),
    category: category,
    description: text(line.description, 160),
    provider: text(line.provider, 120),
    country: text(line.country, 60),
    basis: text(line.basis, 20) || "fixed",
    quantity: text(line.quantity, 30),
    unit: text(line.unit, 20),
    amount: text(line.amount, 30),
    currency: text(line.currency, 3).toUpperCase(),
    percentOf: text(line.percentOf, 40),
    includes: (Array.isArray(line.includes) ? line.includes : []).slice(0, 8)
      .map(function (one) { return text(one, 40).toLowerCase(); }).filter(Boolean),
    status: "estimated",
    source: text(line.source, 160),
    documentId: text(line.documentId, 80),
    validUntil: text(line.validUntil, 10),
    note: text(line.note, 200),
    /* The service request this line came from, when it came from one: the award of
       a service request and the cost of the deal are one fact, not two. */
    serviceId: text(line.serviceId, 80),
    by: text(body.by, 80) || "owner",
    byId: actorIdOf(body),
    at: nowMs(),
    history: []
  };
  const rates = await ratesFor(body);
  const at = Number(body.at) || nowMs();
  const cost = costing.lineCost(record, { file: file, rates: rates, at: at });
  if (!cost.ok) return { ok: false, error: cost.why };
  const print = fingerprint(record);
  const twin = file.lines.filter(function (one) {
    return one.fingerprint === print && one.status !== "removed";
  })[0];
  if (twin) {
    return { ok: false, duplicate: true,
      error: "this line is already in the file (" + twin.id + ")" };
  }
  record.fingerprint = print;
  record.cost = { value: cost.value === undefined ? costing.show(cost.minor, cost.exponent)
    : cost.value, currency: cost.currency };
  /* A content of the price is not a second cost: it is kept, marked, and the total
     leaves it out with the line that covers it. */
  const coveredBy = costing.covered(file)[category];
  if (coveredBy) {
    record.included = true;
    record.includedBy = coveredBy.by;
  }
  file.lines.unshift(record);
  file.lines = file.lines.slice(0, KEEP);
  file.version += 1;
  file.updated = nowMs();
  const audit = [entry("cost.line", file, {
    after: { line: record.id, category: category, amount: record.amount + " " + record.currency,
      basis: record.basis, included: Boolean(record.included) },
    note: record.description
  })];
  await save(file, audit);
  const totals = costing.totals(file, { rates: rates, at: at });
  return withMargin({ ok: true, line: record, totals: totals, storage: mode(),
    audit: audit }, viewer, totals, file, rates, at);
}

/* Verification needs a document and the person who wrote the line is not the person
   who verifies it: a cost confirmed by the one who entered it is not a control. */
async function verifyLine(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:verify")) {
    return { ok: false, status: 403, permission: "cost:verify",
      error: "this role may not verify a cost" };
  }
  const file = await load(deal.id);
  if (!file) return { ok: false, status: 404, error: "this deal has no cost file yet" };
  const line = file.lines.filter(function (one) { return one.id === text(body.lineId, 60); })[0];
  if (!line) return { ok: false, status: 404, error: "unknown cost line" };
  if (line.status === "verified") return { ok: false, duplicate: true, error: "this line is already verified" };
  if (["removed", "rejected"].indexOf(line.status) !== -1) {
    return { ok: false, error: "a " + line.status + " line is not verified" };
  }
  const document = text(body.documentId || line.documentId, 80);
  const source = text(body.source || line.source, 160);
  const actorId = actorIdOf(body);
  if (!document && !source) {
    return { ok: false, error: "a verified cost needs its document or its source" };
  }
  /* A document named on a verified line is a real document of this deal in the
     Document Center, not an id typed into the form: a fabricated reference is
     refused, a rejected or superseded one is refused, and the person who uploaded
     the document does not verify the line against it. */
  if (document) {
    const held = await documents.load(document);
    if (!held) {
      return { ok: false, error: "the document " + document +
        " is not a document of the Document Center" };
    }
    if (held.dealId && held.dealId !== String(deal.id)) {
      return { ok: false, error: "the document belongs to another deal" };
    }
    if (["rejected", "superseded"].indexOf(held.status) !== -1) {
      return { ok: false, error: "a " + held.status + " document does not verify a cost" };
    }
    if (sameActor(held.byId, held.by, actorId, body.by, true)) {
      return { ok: false,
        error: "the document is the verifier's own upload: another person verifies it" };
    }
  }
  if (sameActor(line.byId, line.by, actorId, body.by, false)) {
    return { ok: false, error: "the line is verified by someone else than the one who wrote it" };
  }
  const before = { status: line.status };
  line.status = "verified";
  line.documentId = document;
  line.source = source;
  line.verifiedBy = text(body.by, 80) || "owner";
  line.verifiedById = actorId;
  line.verifiedAt = nowMs();
  line.history.unshift({ at: nowMs(), by: line.verifiedBy, what: "verified",
    document: document, source: source });
  file.version += 1;
  file.updated = nowMs();
  const audit = [entry("cost.verify", file, { recordTable: "cost_lines",
    before: before, after: { status: "verified", document: document, source: source },
    note: line.id })];
  await save(file, audit);
  const rates = await ratesFor(body);
  const at = Number(body.at) || nowMs();
  const totals = costing.totals(file, { rates: rates, at: at });
  return withMargin({ ok: true, line: line, totals: totals, storage: mode(), audit: audit },
    viewer, totals, file, rates, at);
}

/* A line is rejected or taken out with its reason, and it stays in the file: an old
   cost is not deleted, so a total can always be rebuilt as it was. */
async function moveLine(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  const wanted = text(body.status, 20);
  if (["rejected", "removed"].indexOf(wanted) === -1) {
    return { ok: false, error: "a line is rejected or removed, not " + wanted };
  }
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, wanted === "removed" ? "cost:write" : "cost:verify")) {
    return { ok: false, status: 403,
      permission: wanted === "removed" ? "cost:write" : "cost:verify",
      error: "this role may not " + wanted + " a cost line" };
  }
  const file = await load(deal.id);
  if (!file) return { ok: false, status: 404, error: "this deal has no cost file yet" };
  const line = file.lines.filter(function (one) { return one.id === text(body.lineId, 60); })[0];
  if (!line) return { ok: false, status: 404, error: "unknown cost line" };
  if (line.status === wanted) return { ok: false, duplicate: true, error: "this line is already " + wanted };
  const reason = text(body.reason, 200);
  if (!reason) return { ok: false, error: "a " + wanted + " line needs its reason" };
  const before = { status: line.status };
  line.status = wanted;
  line.history.unshift({ at: nowMs(), by: text(body.by, 80) || "owner",
    what: wanted, reason: reason });
  file.version += 1;
  file.updated = nowMs();
  const audit = [entry(wanted === "rejected" ? "cost.reject" : "cost.remove", file, {
    recordTable: "cost_lines", recordId: line.id, before: before,
    after: { status: wanted }, note: reason })];
  await save(file, audit);
  return { ok: true, line: line, storage: mode(), audit: audit };
}

/* The commission is IRX's own line, entered by the owner, separate from every
   provider's cost: a percentage of the goods, a fixed amount, or an agreed sum. */
async function commission(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:write")) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not set the commission" };
  }
  if (viewer.role !== "owner" && viewer.role !== "manager") {
    return { ok: false, status: 403, permission: "cost:write",
      error: "the commission is the owner's own act" };
  }
  const opened = await open({ deal: deal, viewer: viewer, baseCurrency: body.baseCurrency,
    by: body.by });
  if (!opened.file) return { ok: false, error: opened.error || "the cost file could not be opened" };
  const file = opened.file;
  const mode_ = text(body.mode, 20) || "percent";
  if (["percent", "fixed", "agreed"].indexOf(mode_) === -1) {
    return { ok: false, error: "the commission is percent, fixed or agreed" };
  }
  const base = costing.currency(file.baseCurrency);
  const record = {
    id: idOf("CL"),
    category: "commission",
    description: text(body.note, 160) || "IRX commission",
    provider: "IRX",
    country: "",
    basis: mode_ === "percent" ? "percent" : "fixed",
    quantity: "1",
    unit: mode_,
    amount: text(body.value, 30),
    currency: text(body.currency, 3).toUpperCase() || base.code,
    percentOf: mode_ === "percent" ? "goods" : "",
    includes: [],
    status: "verified",
    source: "the owner's own decision",
    documentId: "",
    validUntil: "",
    note: text(body.note, 200),
    by: text(body.by, 80) || "owner",
    byId: actorIdOf(body),
    verifiedBy: text(body.by, 80) || "owner",
    verifiedById: actorIdOf(body),
    verifiedAt: nowMs(),
    at: nowMs(),
    history: [{ at: nowMs(), by: text(body.by, 80) || "owner", what: "commission",
      reason: mode_ + " " + text(body.value, 30) }]
  };
  const cost = costing.lineCost(record, { file: file,
    rates: Array.isArray(body.rates) ? body.rates : [], at: nowMs() });
  if (!cost.ok) return { ok: false, error: cost.why };
  const replaced = [];
  const changedAt = nowMs();
  file.lines.forEach(function (one) {
    if (one.category !== "commission" ||
        ["verified", "estimated"].indexOf(one.status || "estimated") === -1) return;
    one.status = "removed";
    one.history = Array.isArray(one.history) ? one.history : [];
    one.history.unshift({ at: changedAt, by: text(body.by, 80) || "owner",
      what: "removed", reason: "superseded by commission line " + record.id });
    replaced.push(one.id);
  });
  file.lines.unshift(record);
  file.version += 1;
  file.updated = changedAt;
  const audit = [entry("cost.commission", file, { recordTable: "cost_lines",
    recordId: record.id, before: { superseded: replaced },
    after: { mode: mode_, value: record.amount + " " + record.currency },
    note: "the owner's new commission; earlier terms remain in history" })];
  await save(file, audit);
  return { ok: true, line: record, storage: mode(), audit: audit };
}

/* The final commercial offer: only verified lines, its own currency, delivery term
   and validity, and one more version every time — an earlier price is never
   replaced by a later one. */
async function finalPrice(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:final")) {
    return { ok: false, status: 403, permission: "cost:final",
      error: "this role may not make the final offer" };
  }
  const file = await load(deal.id);
  if (!file) return { ok: false, status: 404, error: "this deal has no cost file yet" };
  const rates = await ratesFor(body);
  const at = Number(body.at) || nowMs();
  const made = costing.finalOffer(file, { currency: body.currency, incoterm: body.incoterm,
    validUntil: body.validUntil, price: body.price }, { rates: rates, at: at });
  if (!made.ok) return { ok: false, error: made.why, unknown: made.unknown,
    estimated: made.estimated, below: Boolean(made.below) };
  const offer = made.offer;
  file.versions.unshift(offer);
  file.versions = file.versions.slice(0, 101);
  file.offer = { currency: offer.currency, incoterm: offer.incoterm,
    validUntil: offer.validUntil, price: offer.price, version: offer.version };
  file.version += 1;
  file.updated = nowMs();
  const audit = [entry("cost.final", file, { after: { version: offer.version,
    currency: offer.currency, price: offer.price, validUntil: offer.validUntil },
    note: "the final offer, version " + offer.version })];
  await save(file, audit);
  /* The price and the margin are separated: a role that may make the offer but not
     see the margin receives the offer without it. */
  const answer = Object.assign({}, offer);
  if (!rbac.allows(viewer.role, "margin:read")) delete answer.margin;
  return { ok: true, offer: answer, storage: mode(), audit: audit };
}

/* A scenario is a question, not a change: it is computed beside the official
   numbers, it writes nothing and it is not on the audit trail. */
async function scenario(input) {
  const body = input && typeof input === "object" ? input : {};
  const viewer = body.viewer || {};
  const deal = body.deal;
  if (!deal || !deal.id) return { ok: false, error: "unknown deal" };
  if (!rbac.allows(viewer.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the cost of a deal" };
  }
  const file = await load(deal.id);
  if (!file) return { ok: false, status: 404, error: "this deal has no cost file yet" };
  const rates = await ratesFor(body);
  const at = Number(body.at) || nowMs();
  const out = costing.scenario(file, body.changes, { rates: rates, at: at });
  return Object.assign({ storage: mode() }, out);
}

function forget() {
  files.clear();
}

module.exports = {
  mode: mode,
  attach: attach,
  read: read,
  open: open,
  addLine: addLine,
  verifyLine: verifyLine,
  moveLine: moveLine,
  commission: commission,
  finalPrice: finalPrice,
  scenario: scenario,
  rateList: rateList,
  rateAdd: rateAdd,
  rateExpire: rateExpire,
  forget: forget,
  PREFIX: PREFIX,
  RATE: RATE
};
