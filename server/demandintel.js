/* IRX — global demand intelligence: public purchasing demand and market
   requirements found in a named source, ranked for the owner's desk and joined
   to the internal supply registry.

   What is kept apart, on purpose:
   - these records come from public sources; they are not a private IRX customer
     inquiry. The private cases (`doc.requests`) are read by server/demand.js,
     never by this file, so an owner can copy this ranking without leaking a
     customer's identity, contact or case number;
   - a record carries the source, its day, its evidence and the source quality
     the owner recorded. Nothing is fetched here: no model, no network, no clock
     of its own beyond the time the caller passes;
   - every point of the rank carries a written reason: source quality, freshness,
     product relevance and market suitability. A closed market of the owner is
     not called suitable;
   - the join to the internal supply base is read-only and names canonical
     product ids and supplier ids for the desk. It never discloses a company's
     contact, and the public projection is a separate anonymous list. */

const crypto = require("crypto");
const db = require("./db.js");
const matching = require("./matching.js");
const products = require("./products.js");

const PREFIX = "irx:demandintel:";
const KEEP = 300;
const STATES = ["open", "closed"];
const DAY = 24 * 3600 * 1000;
const WRITERS = ["owner", "manager", "trade"];

let pool = null;
const records = new Map();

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
  return "DMD-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function dayOf(value) {
  const raw = text(value, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const at = new Date(raw + "T00:00:00Z");
  if (isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== raw) return "";
  return raw;
}

function dayMs(value) {
  const day = dayOf(value);
  return day ? new Date(day + "T00:00:00Z").getTime() : 0;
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
    console.error("[irx] the demand intelligence could not be read:", err.message);
    if (strict) throw err;
    return Array.from(records.values());
  }
}

async function save(record, audit) {
  records.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "demand_intelligence",
    recordId: record.id, source: "demand-intel" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return {
    id: record.id,
    title: record.title,
    product: record.product,
    category: record.category || "",
    country: record.country,
    qty: record.qty || "",
    unit: record.unit || "",
    path: record.path || "",
    deadline: record.deadline || "",
    requirements: record.requirements || "",
    buyerLabel: record.buyerLabel || "",
    source: record.source,
    sourceUrl: record.sourceUrl || "",
    sourceQuality: Number(record.sourceQuality) || 0,
    evidence: record.evidence || "",
    publishedAt: record.publishedAt || "",
    discoveredAt: Number(record.discoveredAt) || 0,
    status: record.status || "open",
    closedReason: record.closedReason || "",
    by: record.by || "",
    created: Number(record.created) || 0,
    updated: Number(record.updated) || 0,
    history: (record.history || []).slice(0, 30)
  };
}

function sourceKeyOf(record) {
  return crypto.createHash("sha256").update([
    String(record.source || "").trim().toLowerCase(),
    String(record.sourceUrl || "").trim().toLowerCase(),
    String(record.title || "").trim().toLowerCase(),
    String(record.product || "").trim().toLowerCase(),
    String(record.country || "").toUpperCase(),
    String(record.publishedAt || "")
  ].join("|")).digest("hex").slice(0, 24);
}

function candidateSupply(record, context) {
  const productsIn = Array.isArray(context && context.products) ? context.products : [];
  const partiesIn = Array.isArray(context && context.parties) ? context.parties : [];
  const wanted = { name: record.product, category: record.category || "" };
  const productRows = [];
  productsIn.forEach(function (one) {
    if (!one) return;
    const got = products.compare(wanted, one);
    if (got.score >= products.PROBABLE_MATCH) {
      productRows.push({ productId: one.id, name: one.name, score: got.score,
        basis: got.basis, origin: one.origin && one.origin.kind ? one.origin.kind : "" });
    }
  });
  productRows.sort(function (left, right) { return right.score - left.score; });
  const supplierRows = [];
  partiesIn.forEach(function (party) {
    if (!party || !["supplier", "forwarder", "provider"].includes(String(party.kind || ""))) return;
    if (["rejected", "suspended"].indexOf(String(party.status || "")) !== -1) return;
    const list = Array.isArray(party.products) ? party.products : [];
    let best = 0;
    list.forEach(function (one) {
      const score = matching.productMatch(record.product, text(one && one.name, 160));
      if (score > best) best = score;
    });
    if (best >= 0.5) {
      supplierRows.push({ partyId: party.id, company: party.company, kind: party.kind,
        country: party.country, status: party.status, score: best });
    }
  });
  supplierRows.sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    return String(left.company).localeCompare(String(right.company));
  });
  const matchedIds = productRows.map(function (one) { return one.productId; });
  const productNameById = {};
  productsIn.forEach(function (one) {
    if (one && one.id) productNameById[one.id] = one.name || "";
  });
  const offeringRows = (Array.isArray(context && context.offerings) ? context.offerings : [])
    .filter(function (one) {
      return one && matchedIds.indexOf(one.productId) !== -1;
    }).slice(0, 25).map(function (one) {
      return { offeringId: one.id, productId: one.productId,
        productName: text(productNameById[one.productId] || "", 160),
        partyId: one.partyId || "", supplierName: one.supplierName || "",
        state: one.state || "registered", confirmed: one.confirmed === true,
        confirmedAt: Number(one.confirmedAt) || 0, moq: one.moq || "",
        unit: one.unit || "", levels: (one.levels || []).slice(),
        certificates: (one.certificates || []).slice() };
    });
  return {
    products: productRows.slice(0, 10),
    suppliers: supplierRows.slice(0, 25),
    offerings: offeringRows,
    note: "internal candidates only: no contact is included and nothing is introduced by this reading"
  };
}

function rankRow(record, input, context, at) {
  const body = input && typeof input === "object" ? input : {};
  const queryProduct = text(body.product, 120);
  const queryCountry = text(body.country, 2).toUpperCase();
  const queryPath = text(body.path, 20).toLowerCase();
  const markets = Array.isArray(context && context.markets) ? context.markets : [];
  if (queryCountry && String(record.country || "").toUpperCase() !== queryCountry) return null;
  if (queryPath) {
    const rowPath = text(record.path, 20).toLowerCase();
    if (rowPath && rowPath !== queryPath) return null;
  }
  let relevance = 0;
  const reasons = [];
  if (queryProduct) {
    const similarity = matching.productMatch(queryProduct, record.product);
    if (similarity < 0.45) return null;
    relevance = similarity >= 1 ? 30 : 15;
    reasons.push(similarity >= 1 ? "the product matches the query exactly"
      : "the product is relevant to the query (" + Math.round(similarity * 100) + "% of the words)");
  }
  const quality = Math.min(Math.max(Number(record.sourceQuality) || 0, 0), 5);
  const qualityPoints = quality * 10;
  if (qualityPoints) reasons.push("source quality " + quality + " of 5");
  const when = dayMs(record.publishedAt) || Number(record.discoveredAt) || 0;
  const ageDays = when ? Math.max(0, Math.floor((at - when) / DAY)) : 9999;
  let fresh = 0;
  if (ageDays <= 7) { fresh = 20; reasons.push("published within the last 7 days"); }
  else if (ageDays <= 30) { fresh = 10; reasons.push("published within the last 30 days"); }
  else if (ageDays <= 90) { fresh = 5; reasons.push("published within the last 90 days"); }
  let market = 0;
  const where = String(record.country || "").toUpperCase();
  if (queryCountry && where === queryCountry) {
    market += 20;
    reasons.push("the demand is in the country asked for (" + queryCountry + ")");
  }
  const marketplace = markets.filter(function (one) {
    return one && String(one.country || "").toUpperCase() === where &&
      (!one.path || !text(record.path, 20) || String(one.path).toLowerCase() === text(record.path, 20).toLowerCase());
  })[0] || null;
  if (marketplace && marketplace.active === false) {
    reasons.push("the owner's market registry marks this market inactive");
    if (!body.includeClosedMarkets) return null;
  } else if (marketplace) {
    market += 10;
    reasons.push("the owner's market registry has this market open");
  }
  const score = Math.min(qualityPoints + fresh + relevance + market, 100);
  return {
    id: record.id, title: record.title, product: record.product, category: record.category || "",
    country: record.country, qty: record.qty || "", unit: record.unit || "",
    deadline: record.deadline || "", requirements: record.requirements || "",
    source: record.source, sourceUrl: record.sourceUrl || "", sourceQuality: quality,
    publishedAt: record.publishedAt || "", discoveredAt: Number(record.discoveredAt) || 0,
    status: record.status || "open", score: score,
    components: { sourceQuality: qualityPoints, freshness: fresh, productRelevance: relevance,
      marketSuitability: market, ageDays: ageDays },
    reasons: reasons,
    supply: candidateSupply(record, context)
  };
}

function read(recordsIn, input, context) {
  const body = input && typeof input === "object" ? input : {};
  const at = Number(body.now) || nowMs();
  const status = text(body.status, 20).toLowerCase() || "open";
  if (status && STATES.indexOf(status) === -1) {
    return { ok: false, status: 400, error: "the status is one of: " + STATES.join(", ") };
  }
  const path = text(body.path, 20).toLowerCase();
  if (path && ["domestic", "export", "import", "service"].indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: domestic, export, import, service" };
  }
  const rows = (Array.isArray(recordsIn) ? recordsIn : []).filter(function (one) {
    if (!one) return false;
    if (status && one.status !== status) return false;
    if (path && text(one.path, 20).toLowerCase() && text(one.path, 20).toLowerCase() !== path) return false;
    return true;
  }).map(function (one) {
    return rankRow(one, body, context, at);
  }).filter(Boolean).sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    return String(left.id).localeCompare(String(right.id));
  });
  return {
    ok: true, anonymous: false, internal: true, count: rows.length,
    filters: { country: text(body.country, 2).toUpperCase(),
      product: text(body.product, 120), path: path, status: status },
    rows: rows.slice(0, Number(body.limit) > 0 ? Math.min(Number(body.limit), KEEP) : KEEP),
    note: "ranked public demand only; private IRX customer inquiries are counted apart in /api/demand " +
      "and no buyer, contact or private case id is included"
  };
}

async function add(input, who) {
  const actor = who || {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "only the owner, the manager or trade operations records public demand" };
  }
  const body = input && typeof input === "object" ? input : {};
  const title = text(body.title, 180);
  if (title.length < 3) return { ok: false, status: 400, error: "a demand record needs its title" };
  const product = text(body.product, 140);
  if (product.length < 2) return { ok: false, status: 400, error: "a demand record names its product" };
  const country = text(body.country, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) {
    return { ok: false, status: 400, error: "a demand country is two letters: DE, AE, IR…" };
  }
  const source = text(body.source, 160);
  if (source.length < 2) return { ok: false, status: 400, error: "a demand record names its source" };
  const sourceUrl = text(body.sourceUrl || body.url, 300);
  if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) {
    return { ok: false, status: 400, error: "the source page is an https address" };
  }
  const evidence = text(body.evidence, 400);
  if (evidence.length < 2) return { ok: false, status: 400, error: "a demand record records its evidence" };
  const quality = Number(body.sourceQuality !== undefined ? body.sourceQuality : body.quality);
  if (!Number.isInteger(quality) || quality < 1 || quality > 5) {
    return { ok: false, status: 400, error: "the source quality is an integer from 1 to 5" };
  }
  const publishedAt = body.publishedAt ? dayOf(body.publishedAt) : "";
  if (!publishedAt) {
    return { ok: false, status: 400,
      error: "a demand record names the day it was published: YYYY-MM-DD" };
  }
  const deadline = body.deadline ? dayOf(body.deadline) : "";
  if (body.deadline && !deadline) {
    return { ok: false, status: 400, error: "the deadline is a real day: YYYY-MM-DD" };
  }
  const path = text(body.path, 20).toLowerCase();
  if (path && ["domestic", "export", "import", "service"].indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: domestic, export, import, service" };
  }
  await load(true);
  const key = sourceKeyOf({ source: source, sourceUrl: sourceUrl, title: title,
    product: product, country: country, publishedAt: publishedAt });
  const twin = Array.from(records.values()).filter(function (one) {
    return one && one.sourceKey === key;
  })[0] || null;
  if (twin) {
    return { ok: false, duplicate: true, status: 409, existingId: twin.id,
      error: "this public demand is already recorded (" + twin.id + ")" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = {
    id: idOf(), title: title, product: product,
    category: text(body.category, 80), country: country,
    qty: text(body.qty, 40), unit: text(body.unit, 30),
    path: path, deadline: deadline,
    requirements: text(body.requirements, 1200),
    buyerLabel: text(body.buyerLabel || body.buyer, 140),
    source: source, sourceUrl: sourceUrl, sourceQuality: quality,
    evidence: evidence, publishedAt: publishedAt, sourceKey: key,
    discoveredAt: at, status: "open", closedReason: "",
    by: by, created: at, updated: at,
    history: [{ at: at, by: by, action: "demand.add", note: title }]
  };
  const audit = [entry("demand.add", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { title: title, product: product, country: country, source: source,
      sourceQuality: quality, publishedAt: publishedAt }, note: title
  })];
  await save(record, audit);
  return { ok: true, demand: view(record), storage: mode(), audit: audit };
}

async function close(input, who) {
  const actor = who || {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "only the owner, the manager or trade operations closes a demand record" };
  }
  const body = input && typeof input === "object" ? input : {};
  const id = text(body.id, 80);
  const reason = text(body.reason, 300);
  if (!id) return { ok: false, status: 400, error: "name the demand record: id" };
  if (reason.length < 2) return { ok: false, status: 400, error: "closing a demand record needs its reason" };
  await load(true);
  const record = records.get(id) || null;
  if (!record) return { ok: false, status: 404, error: "unknown demand record: " + id };
  if (record.status === "closed") {
    return { ok: false, status: 409, duplicate: true, error: "this demand record is already closed" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.status = "closed";
  record.closedReason = reason;
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "demand.close", note: reason });
  const audit = [entry("demand.close", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    before: { status: "open" }, after: { status: "closed", reason: reason }, note: reason
  })];
  await save(record, audit);
  return { ok: true, demand: view(record), storage: mode(), audit: audit };
}

async function readAll(input, context) {
  await load();
  const out = read(Array.from(records.values()), input, context);
  if (!out.ok) return out;
  return Object.assign({ storage: mode() }, out);
}

async function list() {
  await load();
  return { ok: true, storage: mode(),
    records: Array.from(records.values()).sort(function (left, right) {
      return Number(right.discoveredAt || 0) - Number(left.discoveredAt || 0);
    }).slice(0, KEEP).map(view) };
}

function forget() {
  records.clear();
}

module.exports = {
  PREFIX: PREFIX, STATES: STATES, WRITERS: WRITERS, mode: mode, attach: attach,
  load: load, view: view, read: read, rankRow: rankRow, candidateSupply: candidateSupply,
  add: add, close: close, readAll: readAll, list: list, forget: forget
};
