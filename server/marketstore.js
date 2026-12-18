/* IRX — the market data store: the price records and the review of a CSV
   import of them. The rules of a price record are server/market.js; this file
   keeps them in the `meta` table and holds an import for the owner's review
   before anything is recorded.

   Where it lives: one JSON record per price under `irx:price:<id>`, one per
   import review under `irx:marketreview:<id>`, each written whole with its
   audit line in one transaction.

   What is enforced here, not in a page:
   - an import is a CSV text the owner, the manager or trade hands in; the
     header names the columns of a price record and every row is read as the
     file says it — nothing is filled in to make a row pass;
   - every line is counted: a line that fails the rules is named with its line
     number and the reason, a line already in the file is a duplicate skipped,
     a line already recorded is named with the record it is, and only the rest
     are candidates;
   - nothing is recorded before the owner approves: the review is pending with
     its candidates, and only the owner approves it or rejects it with its
     reason; approving twice or rejecting a decided import is a conflict;
   - approving records each candidate once: a price recorded meanwhile (or in
     an earlier import) is skipped and named, never overwritten, and the
     reading keeps its key so the same price twice is one record;
   - the public view is the one projection of server/market.js: a price that
     is not public says so and never shows its number or its supplier;
   - a live source is never called here: what is in the file is what is kept,
     and a source that is not named in the file fails its line. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const market = require("./market.js");

const PREFIX = "irx:price:";
const REVIEW_PREFIX = "irx:marketreview:";
const IMPORTERS = ["owner", "manager", "trade"];
const APPROVERS = ["owner"];
const MAX_ROWS = 500;
const MAX_CSV = 512 * 1024;
const KEEP = 500;
const KEEP_REVIEWS = 100;

let pool = null;
const prices = new Map();
const reviews = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf(prefix) {
  return prefix + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function priceIdOf(key) {
  return "PRC-" + crypto.createHash("sha256").update(String(key)).digest("hex")
    .slice(0, 12).toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  prices.clear();
  reviews.clear();
}

async function load(map, prefix, id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return map.has(key) ? (map.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, prefix + key);
    const found = rows.filter(function (row) { return row.key === prefix + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) map.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the market record could not be read:", err.message);
    return null;
  }
}

async function every(map, prefix) {
  if (!pool) return Array.from(map.values());
  try {
    const rows = await db.readMeta(pool, prefix);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { map.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the market records could not be read:", err.message);
    return Array.from(map.values());
  }
}

async function save(map, prefix, record, audit) {
  map.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, prefix + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, table, record, actor, extra) {
  return Object.assign({ action: action, recordTable: table, recordId: record.id,
    source: "market", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

function denied(why, permission) {
  return { ok: false, status: 403, permission: permission || "records:write", error: why };
}

function viewReview(record) {
  if (!record) return null;
  return { id: record.id, by: record.by, role: record.role, at: record.at,
    file: { name: record.file.name, bytes: record.file.bytes },
    sourceName: record.sourceName || "", sourceUrl: record.sourceUrl || "",
    counts: Object.assign({}, record.counts),
    good: (record.good || []).slice(0, MAX_ROWS).map(function (one) {
      return Object.assign({ line: one.line }, one.record);
    }),
    bad: (record.bad || []).slice(0, MAX_ROWS).map(function (one) { return Object.assign({}, one); }),
    skipped: (record.skipped || []).slice(0, MAX_ROWS).map(function (one) {
      return Object.assign({}, one);
    }),
    status: record.status,
    approvedBy: record.approvedBy || "", approvedAt: record.approvedAt || 0,
    rejectedBy: record.rejectedBy || "", rejectedAt: record.rejectedAt || 0,
    rejectReason: record.rejectReason || "",
    imported: (record.imported || []).slice(0, MAX_ROWS),
    importSkipped: (record.importSkipped || []).slice(0, MAX_ROWS).map(function (one) {
      return Object.assign({}, one);
    }),
    importedAt: record.importedAt || 0, note: record.note };
}

/* An import is proposed from the CSV text as the file says it: every line is
   read into a price record, a line that fails is named, a duplicate is
   skipped, and nothing is recorded before the owner approves. */
async function propose(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (IMPORTERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner, the manager or trade imports market data");
  }
  const csvText = body.csv === null || body.csv === undefined ? "" : String(body.csv);
  if (!csvText.trim()) return { ok: false, status: 400, error: "an import needs its CSV text" };
  if (csvText.length > MAX_CSV) {
    return { ok: false, status: 400, error: "the CSV is larger than 512 KB" };
  }
  const parsed = market.csv(csvText);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  if (parsed.rows.length > MAX_ROWS) {
    return { ok: false, status: 400, error: "an import is at most " + MAX_ROWS + " lines" };
  }
  const sourceName = text(body.sourceName, 120);
  const sourceUrl = text(body.sourceUrl, 200);
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
    return { ok: false, status: 400, error: "the source page is an https address" };
  }
  const fileName = text(body.fileName, 120) || "import.csv";
  const at = nowMs();
  const existing = await every(prices, PREFIX);
  const known = {};
  existing.forEach(function (one) { if (one && one.key) known[one.key] = one.id; });
  const seen = {};
  const good = [];
  const bad = [];
  const skipped = [];
  parsed.rows.forEach(function (row) {
    const fields = row.fields;
    const made = market.record({
      product: fields.product, kindClass: fields.kindClass, value: fields.value,
      currency: fields.currency, unit: fields.unit, sourceId: fields.sourceId,
      publishedAt: market.moment(fields.publishedAt),
      fetchedAt: market.moment(fields.fetchedAt),
      grade: fields.grade, market: fields.market, geography: fields.geography,
      incoterm: fields.incoterm, deliveryPlace: fields.deliveryPlace,
      qtyRange: fields.qtyRange, packing: fields.packing,
      supplierRef: fields.supplierRef, sourceRef: fields.sourceRef,
      validUntil: fields.validUntil ? market.moment(fields.validUntil) : 0,
      confidence: fields.confidence
    }, at);
    if (!made.ok) {
      bad.push({ line: row.line, why: made.error, product: fields.product || "" });
      return;
    }
    const record = made.record;
    if (seen[record.key]) {
      skipped.push({ line: row.line, key: record.key, why: "duplicate in this file" });
      return;
    }
    seen[record.key] = true;
    if (known[record.key]) {
      skipped.push({ line: row.line, key: record.key,
        why: "already recorded (" + known[record.key] + ")" });
      return;
    }
    record.id = priceIdOf(record.key);
    good.push({ line: row.line, key: record.key, record: record });
  });
  const review = { id: idOf("MKR-"), by: text(actor.id, 80) || "owner",
    role: text(actor.role, 40) || "owner", at: at,
    file: { name: fileName, bytes: Buffer.byteLength(csvText) },
    sourceName: sourceName, sourceUrl: sourceUrl,
    counts: { lines: parsed.rows.length, good: good.length, bad: bad.length,
      skipped: skipped.length },
    good: good, bad: bad, skipped: skipped, status: "pending",
    approvedBy: "", approvedAt: 0, rejectedBy: "", rejectedAt: 0, rejectReason: "",
    imported: [], importSkipped: [], importedAt: 0,
    note: "the lines are what the file says; nothing is recorded before the owner approves" };
  const audit = [entry("market.import", "market_imports", review, actor, {
    after: { lines: parsed.rows.length, good: good.length, bad: bad.length,
      skipped: skipped.length }, note: fileName })];
  await save(reviews, REVIEW_PREFIX, review, audit);
  return { ok: true, review: viewReview(review), storage: mode(), audit: audit };
}

/* The owner approves an import: each candidate is recorded once, a price that
   is already recorded is skipped and named, and the review is decided once. */
async function approve(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (APPROVERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner approves a market data import");
  }
  const review = await load(reviews, REVIEW_PREFIX, body.id);
  if (!review) return { ok: false, status: 404, error: "unknown market import" };
  if (review.status === "approved") {
    return { ok: false, conflict: true, error: "this import is already approved" };
  }
  if (review.status === "rejected") {
    return { ok: false, conflict: true, error: "this import was rejected" };
  }
  const at = nowMs();
  const existing = await every(prices, PREFIX);
  const known = {};
  existing.forEach(function (one) { if (one && one.key) known[one.key] = one.id; });
  const imported = [];
  const skippedNow = [];
  const audits = [];
  for (const one of (review.good || [])) {
    if (known[one.key]) {
      skippedNow.push({ line: one.line, key: one.key,
        why: "already recorded (" + known[one.key] + ")" });
      continue;
    }
    const record = Object.assign({}, one.record);
    const audit = [entry("market.price", "prices", record, actor, {
      requestId: review.id, note: record.sourceId + " " + record.product })];
    await save(prices, PREFIX, record, audit);
    known[one.key] = record.id;
    imported.push(record.id);
    audits.push(audit[0]);
  }
  review.status = "approved";
  review.approvedBy = text(actor.id, 80) || "owner";
  review.approvedAt = at;
  review.imported = imported;
  review.importSkipped = skippedNow;
  review.importedAt = at;
  const audit = [entry("market.import.approve", "market_imports", review, actor, {
    after: { imported: imported.length, skipped: skippedNow.length },
    note: imported.length + " of " + review.counts.good + " candidates recorded" })];
  await save(reviews, REVIEW_PREFIX, review, audit);
  return { ok: true, review: viewReview(review), imported: imported.length,
    skipped: skippedNow.length, storage: mode(), audit: audit };
}

/* Rejecting is the owner's, needs its reason, and decides a pending import
   once: a rejected import records nothing. */
async function reject(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (APPROVERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner rejects a market data import");
  }
  const review = await load(reviews, REVIEW_PREFIX, body.id);
  if (!review) return { ok: false, status: 404, error: "unknown market import" };
  if (review.status === "approved") {
    return { ok: false, conflict: true, error: "this import is already approved" };
  }
  if (review.status === "rejected") {
    return { ok: false, conflict: true, error: "this import is already rejected" };
  }
  const reason = text(body.reason || body.why, 300);
  if (!reason) return { ok: false, status: 400, error: "rejecting an import needs its reason" };
  const at = nowMs();
  review.status = "rejected";
  review.rejectedBy = text(actor.id, 80) || "owner";
  review.rejectedAt = at;
  review.rejectReason = reason;
  const audit = [entry("market.import.reject", "market_imports", review, actor, {
    note: reason })];
  await save(reviews, REVIEW_PREFIX, review, audit);
  return { ok: true, review: viewReview(review), storage: mode(), audit: audit };
}

/* The market data is read by the roles that read every row; a price's public
   projection is the one in server/market.js and never shows its supplier. */
async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return denied("the market data is read by a signed-in account");
  const at = nowMs();
  if (body.id) {
    const review = await load(reviews, REVIEW_PREFIX, body.id);
    if (!review) return { ok: false, status: 404, error: "unknown market import" };
    if (!rbac.allows(actor.role, "records:all")) {
      return denied("this role may not read the market imports", "records:all");
    }
    return { ok: true, review: viewReview(review), storage: mode() };
  }
  const all = await every(prices, PREFIX);
  const rows = all.slice().sort(function (left, right) {
    return Number(right.publishedAt || 0) - Number(left.publishedAt || 0);
  });
  if (body.public) {
    return { ok: true, storage: mode(), at: at,
      prices: rows.slice(0, KEEP).map(function (one) { return market.publicView(one, at); }) };
  }
  if (!rbac.allows(actor.role, "records:all")) {
    return denied("this role may not read the market data", "records:all");
  }
  if (body.reviews) {
    const allReviews = await every(reviews, REVIEW_PREFIX);
    const listed = allReviews.slice().sort(function (left, right) {
      return Number(right.at || 0) - Number(left.at || 0);
    });
    return { ok: true, storage: mode(), at: at,
      reviews: listed.slice(0, KEEP_REVIEWS).map(viewReview) };
  }
  return { ok: true, storage: mode(), at: at, count: rows.length,
    prices: rows.slice(0, KEEP).map(function (one) { return Object.assign({}, one); }) };
}

function forget() {
  prices.clear();
  reviews.clear();
}

module.exports = {
  PREFIX: PREFIX, REVIEW_PREFIX: REVIEW_PREFIX, IMPORTERS: IMPORTERS,
  APPROVERS: APPROVERS, MAX_ROWS: MAX_ROWS,
  mode: mode, attach: attach, viewReview: viewReview,
  propose: propose, approve: approve, reject: reject, list: list, forget: forget
};
