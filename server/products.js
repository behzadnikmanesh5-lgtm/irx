/* IRX — the product registry: one canonical record per product, the supplier
   offerings that confirm it, and the review of an ambiguous match.

   Why it exists: the public catalogue, a supplier's registration, a party's
   product list and a discovered lead each carried a product name as free text.
   The same product could therefore become two records, and a discovered product
   could be mistaken for a confirmed supply. This file is the one place that
   decides what one product is.

   What is kept apart, on purpose:
   - a product (one canonical identity: its name, its aliases, its category and
     the original discovery source and history);
   - a company (server/parties.js and the central registry): discovered,
     invited, registered and verified are separate states there, and a product
     record never claims a company is an IRX member;
   - a supplier's offering (one per supplier and product): its own specs, MOQ,
     unit, delivery levels and certificates, and whether the supplier confirmed
     it and on which day. Several suppliers may offer the same product.

   What is enforced here, not in a page:
   - discovery needs its source and evidence; a discovery is not a
     supplier-confirmed offering and the original discovery is never rewritten;
   - matching is by normalised name and aliases with a confidence, not by a
     loose word: an exact identity joins at once, a probable match waits for the
     owner or the manager (202, no duplicate product is made), and an unrelated
     name opens its own product;
   - a genuinely different product is not merged on a shared word alone: a
     different stated category caps the confidence and sends it to review;
   - the database's primary key is the lock on a canonical product key and on
     one offering per product and supplier, so two simultaneous registrations
     cannot make two products;
   - the public projection is an allow-list: canonical product, category,
     discovery origin and the count of confirmed supplier offerings, never a
     supplier's name, contact or private file. A discovery-only product is
     labelled as such and is not called a member's offer. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const matching = require("./matching.js");

const PREFIX = "irx:product:";
const OFFERING_PREFIX = "irx:offering:";
const REVIEW_PREFIX = "irx:productreview:";
const CLAIM_PREFIX = "irx:productclaim:";
const HOLD_PREFIX = "irx:prodofferhold:";
const KEEP = 500;
const REVIEWS_KEEP = 200;
const AUTO_MATCH = 0.9;
const PROBABLE_MATCH = 0.45;
const STATES = ["ai_discovered", "registered", "supplier_confirmed"];
const OFFERING_STATES = ["invited", "registered", "supplier_confirmed"];
const DECIDERS = ["owner", "manager"];
const CONTACT_ROLES = ["owner", "manager", "compliance"];

let pool = null;
const products = new Map();
const offerings = new Map();
const reviews = new Map();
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

function words(value) {
  return text(value, 160).normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").split(" ")
    .filter(function (one) { return one.length >= 2; });
}

function normal(value) {
  return words(value).join(" ");
}

function canSeeContact(who) {
  return CONTACT_ROLES.indexOf(text(who && who.role, 20)) !== -1 ||
    text(who && who.role, 20) === "system";
}

function idOf(prefix) {
  return (prefix || "PRD") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function hashOf(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex").slice(0, 24);
}

function strings(value, max, limit) {
  const rows = Array.isArray(value) ? value
    : (text(value, 400) ? String(value).split(/[,;|]/) : []);
  const out = [];
  rows.forEach(function (one) {
    const item = text(one, max || 120);
    if (item && out.indexOf(item) === -1) out.push(item);
  });
  return out.slice(0, limit || 20);
}

function specsOf(value) {
  const rows = Array.isArray(value) ? value : [];
  const out = [];
  rows.forEach(function (one) {
    let label = "";
    let val = "";
    if (Array.isArray(one)) {
      label = text(one[0], 60);
      val = text(one[1], 120);
    } else if (one && typeof one === "object") {
      label = text(one.label || one.name, 60);
      val = text(one.value || one.text, 120);
    }
    if (label && val) out.push({ label: label, value: val });
  });
  return out.slice(0, 20);
}

function levelsOf(value) {
  const rows = Array.isArray(value) ? value
    : (value ? String(value).split(/[,;|]/) : []);
  const out = [];
  rows.forEach(function (one) {
    const name = text(one, 20).toUpperCase();
    if (name && out.indexOf(name) === -1) out.push(name);
  });
  return out.slice(0, 20);
}

async function attach(connection) {
  pool = connection || null;
  products.clear();
  offerings.clear();
  reviews.clear();
  holds.clear();
}

async function readAll(prefix, map, strict) {
  if (!pool) return Array.from(map.values());
  try {
    const rows = await db.readMeta(pool, prefix);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    map.clear();
    next.forEach(function (record, id) { map.set(id, record); });
    return Array.from(map.values());
  } catch (err) {
    console.error("[irx] the product registry could not be read:", err.message);
    if (strict) throw err;
    return Array.from(map.values());
  }
}

async function load() {
  await readAll(PREFIX, products, true);
  await readAll(OFFERING_PREFIX, offerings, true);
  await readAll(REVIEW_PREFIX, reviews, true);
}

async function saveProduct(record, audit) {
  products.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}

async function saveOffering(record, audit) {
  offerings.set(record.id, record);
  if (pool) {
    await db.writeMetaAudited(pool, OFFERING_PREFIX + record.id, JSON.stringify(record), audit || []);
  }
}

async function saveReview(record, audit) {
  reviews.set(record.id, record);
  if (pool) {
    await db.writeMetaAudited(pool, REVIEW_PREFIX + record.id, JSON.stringify(record), audit || []);
  }
}

async function takeHold(key) {
  if (!key) return { ok: false, error: "the claim has no key" };
  if (!pool) {
    if (holds.has(key)) return { ok: false, duplicate: true, key: key };
    holds.add(key);
    return { ok: true, key: key, store: null };
  }
  const taken = await db.claimMeta(pool, HOLD_PREFIX + key, mode());
  if (!taken) return { ok: false, duplicate: true, key: key };
  return { ok: true, key: key, store: pool };
}

async function dropHold(hold) {
  if (!hold || !hold.ok) return;
  if (!hold.store) { holds.delete(hold.key); return; }
  try { await db.deleteMeta(hold.store, hold.key); } catch (err) {}
}

async function releaseProductClaim(key) {
  holds.delete("product:" + key);
  if (pool) {
    try { await db.deleteMeta(pool, CLAIM_PREFIX + key); } catch (err) {}
  }
}

async function claimProduct(key) {
  if (!pool) {
    if (holds.has("product:" + key)) return false;
    holds.add("product:" + key);
    return true;
  }
  return db.claimMeta(pool, CLAIM_PREFIX + key, mode());
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "products",
    recordId: record.id, source: "product" }, extra || {});
}

function offeredBy(productId) {
  return Array.from(offerings.values()).filter(function (one) {
    return one && one.productId === productId;
  });
}

/* The confidence that two product names are the same identity. Exact normalised
   names and aliases are 1; otherwise the Jaccard share of the words. A stated
   category that differs caps the match below automatic and sends it to review,
   so "Pistachio kernels" in food and a similarly named industrial product are
   not merged on a shared word alone. */
function compare(left, right) {
  const leftNames = [left && left.name].concat((left && left.aliases) || []);
  const rightNames = [right && right.name].concat((right && right.aliases) || []);
  let best = { score: 0, basis: "different names" };
  leftNames.forEach(function (a) {
    const ka = normal(a);
    if (!ka) return;
    rightNames.forEach(function (b) {
      const kb = normal(b);
      if (!kb) return;
      if (ka === kb) {
        best = { score: 1, basis: "the same normalised name" };
        return;
      }
      const ta = words(a);
      const tb = words(b);
      if (!ta.length || !tb.length) return;
      const shared = ta.filter(function (one) { return tb.indexOf(one) !== -1; }).length;
      const union = ta.length + tb.length - shared;
      const score = union ? shared / union : 0;
      if (score > best.score) {
        best = { score: score, basis: Math.round(score * 100) + "% of the words in common" };
      }
    });
  });
  const lc = normal(left && left.category);
  const rc = normal(right && right.category);
  if (lc && rc && lc !== rc && best.score > 0) {
    return { score: Math.min(best.score, 0.6), basis: best.basis + ", but the categories differ",
      conflict: true };
  }
  return best;
}

function classifyMatch(proposed, all) {
  const candidates = (Array.isArray(all) ? all : []).map(function (one) {
    const got = compare(proposed, one);
    return { product: one, score: got.score, basis: got.basis,
      conflict: Boolean(got.conflict) };
  }).filter(function (one) { return one.score >= PROBABLE_MATCH; })
    .sort(function (left, right) {
      if (right.score !== left.score) return right.score - left.score;
      return String(left.product.id).localeCompare(String(right.product.id));
    });
  const top = candidates[0] || null;
  if (!top) return { state: "new", candidates: [] };
  if (top.score >= AUTO_MATCH && !top.conflict) {
    return { state: "definite", product: top.product, score: top.score,
      basis: top.basis, candidates: candidates };
  }
  return { state: "probable", product: top.product, score: top.score,
    basis: top.basis, candidates: candidates };
}

function viewOffering(record, who) {
  if (!record) return null;
  const contact = canSeeContact(who);
  const history = (record.history || []).slice(0, 30).map(function (one) {
    const copy = Object.assign({}, one);
    if (!contact) delete copy.by;
    return copy;
  });
  return {
    id: record.id, productId: record.productId, supplierKey: record.supplierKey,
    partyId: record.partyId || "", supplierName: record.supplierName || "",
    state: record.state, confirmed: record.confirmed === true,
    confirmedAt: Number(record.confirmedAt) || 0,
    specs: (record.specs || []).map(function (one) { return Object.assign({}, one); }),
    moq: record.moq || "", unit: record.unit || "",
    levels: (record.levels || []).slice(), certificates: (record.certificates || []).slice(),
    intakeId: record.intakeId || "",
    source: record.source || "",
    privateContact: contact && record.privateContact ? Object.assign({}, record.privateContact) : null,
    created: Number(record.created) || 0, updated: Number(record.updated) || 0,
    history: history
  };
}

function viewProduct(record, who) {
  if (!record) return null;
  const full = rbac.allows(who && who.role, "records:all");
  const contact = canSeeContact(who);
  const myParty = text(who && who.partyId, 80);
  const list = offeredBy(record.id).filter(function (one) {
    return full || (myParty && String(one.partyId || "") === myParty);
  }).map(function (one) { return viewOffering(one, who); });
  const origin = record.origin ? Object.assign({}, record.origin) : { kind: "supplier_confirmed" };
  if (!contact) delete origin.by;
  const sources = (record.sources || []).slice(0, 30).map(function (one) {
    const copy = Object.assign({}, one);
    if (!contact) delete copy.by;
    return copy;
  });
  const history = (record.history || []).filter(function (one) {
    return full || !one || one.action !== "product.offering";
  }).slice(0, 30).map(function (one) {
    const copy = Object.assign({}, one);
    if (!contact) delete copy.by;
    return copy;
  });
  return {
    id: record.id, name: record.name,
    aliases: (record.aliases || []).slice(),
    category: record.category || "", unit: record.unit || "",
    origin: origin,
    sources: sources,
    history: history,
    status: record.status || "discovered",
    offerings: list,
    confirmedSuppliers: list.filter(function (one) {
      return one.confirmed === true && one.state === "supplier_confirmed";
    }).length,
    created: Number(record.created) || 0, updated: Number(record.updated) || 0
  };
}

function viewReview(record, who) {
  if (!record) return null;
  const offering = record.offering ? Object.assign({}, record.offering) : null;
  if (offering && !canSeeContact(who)) delete offering.privateContact;
  return {
    id: record.id, kind: record.kind || "product",
    proposed: record.proposed ? Object.assign({}, record.proposed) : null,
    offering: offering,
    candidates: (record.candidates || []).map(function (one) {
      return { productId: one.productId, name: one.name, score: one.score, basis: one.basis,
        conflict: Boolean(one.conflict) };
    }),
    status: record.status || "pending",
    decision: record.decision || "", decidedBy: record.decidedBy || "",
    decidedAt: Number(record.decidedAt) || 0, reason: record.reason || "",
    productId: record.productId || "",
    by: record.by || "", at: Number(record.at) || 0,
    history: (record.history || []).slice(0, 20).map(function (one) {
      const copy = Object.assign({}, one);
      if (!canSeeContact(who)) delete copy.by;
      return copy;
    })
  };
}

function publicView(record) {
  const list = offeredBy(record.id);
  const confirmed = list.filter(function (one) {
    return one.confirmed === true && one.state === "supplier_confirmed";
  }).length;
  const invited = list.filter(function (one) { return one.state === "invited"; }).length;
  const registered = list.filter(function (one) { return one.state === "registered"; }).length;
  const rawOrigin = record.origin && record.origin.kind ? record.origin.kind : "supplier_confirmed";
  const origin = rawOrigin === "ai_discovered" ? "ai_discovered"
    : (rawOrigin === "manual" ? "manual" : "registered");
  const status = confirmed ? "supplier_confirmed"
    : (rawOrigin === "ai_discovered" ? "ai_discovered" : "registered");
  return {
    id: record.id, name: record.name,
    aliases: (record.aliases || []).slice(),
    category: record.category || "", unit: record.unit || "",
    origin: origin,
    status: status,
    suppliers: confirmed,
    supplierCountBasis: "confirmed supplier offerings in the IRX product registry",
    invitedSuppliers: invited, registeredSuppliers: registered,
    confirmed: confirmed > 0,
    discoveryOnly: confirmed === 0 && origin === "ai_discovered"
  };
}

function offeringState(input, confirmed) {
  const state = text(input && (input.state || input.offeringState), 30).toLowerCase();
  if (confirmed) return "supplier_confirmed";
  if (state === "invited" || state === "registered") return state;
  return "registered";
}

function offeringFields(body, party, context) {
  const b = body && typeof body === "object" ? body : {};
  const partyRecord = party && typeof party === "object" ? party : null;
  const name = text((partyRecord && partyRecord.company) || b.supplierName ||
    (b.private && b.private.company) || b.company, 160);
  const partyId = text(b.partyId || (partyRecord && partyRecord.id), 80);
  const email = text((b.contact && b.contact.email) || b.email ||
    (partyRecord && partyRecord.contact && partyRecord.contact.email), 160).toLowerCase();
  const supplierKey = partyId || text(b.supplierKey, 120) ||
    ("company:" + normal(name || email || "unknown"));
  return { partyId: partyId, supplierKey: supplierKey, supplierName: name,
    email: email };
}

async function linkOffering(product, body, actor, context, auditOut) {
  const b = body && typeof body === "object" ? body : {};
  const party = context && context.party ? context.party : null;
  const fields = offeringFields(b, party, context);
  if (fields.partyId && !fields.supplierName) {
    fields.supplierName = fields.partyId;
  }
  if (!fields.partyId && !fields.supplierName && !fields.supplierKey) {
    return { ok: false, status: 400,
      error: "a supplier offering names its supplier: partyId, supplierName or supplierKey" };
  }
  const at = nowMs();
  const by = text(actor && actor.id, 80) || "owner";
  const specs = specsOf(b.specs);
  const levels = levelsOf(b.levels !== undefined ? b.levels : b.incoterms);
  const certificates = strings(b.certificates, 80, 20);
  const moq = text(b.moq, 80);
  const unit = text(b.unit, 30);
  const requestedConfirm = b.confirmed === true || b.confirmed === "true";
  const existing = Array.from(offerings.values()).filter(function (one) {
    return one && one.productId === product.id && one.supplierKey === fields.supplierKey;
  })[0] || null;
  let confirmed = requestedConfirm;
  let downgraded = false;
  if (existing && existing.confirmed === true && existing.state === "supplier_confirmed" &&
      !requestedConfirm && b.preserveConfirmation === true) {
    const changed = (specs.length && JSON.stringify(specs) !== JSON.stringify(existing.specs || [])) ||
      Boolean(moq && moq !== (existing.moq || "")) ||
      Boolean(unit && unit !== (existing.unit || "")) ||
      (levels.length && JSON.stringify(levels) !== JSON.stringify(existing.levels || [])) ||
      (certificates.length &&
        JSON.stringify(certificates) !== JSON.stringify(existing.certificates || []));
    if (changed) {
      downgraded = true;
    } else {
      confirmed = true;
    }
  }
  const state = offeringState(b, confirmed);
  let record = existing;
  if (record) {
    record.state = state;
    record.confirmed = confirmed;
    if (confirmed) {
      record.confirmedAt = Number(b.confirmedAt) || record.confirmedAt || at;
    } else {
      record.confirmedAt = 0;
    }
    if (specs.length) record.specs = specs;
    if (moq) record.moq = moq;
    if (unit) record.unit = unit;
    if (levels.length) record.levels = levels;
    if (certificates.length) record.certificates = certificates;
    record.updated = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by,
      action: downgraded ? "offering.changed" : (confirmed ? "supplier.confirmed" : "offering.updated"),
      state: state,
      note: downgraded ? "changed after confirmation: the owner confirms it again"
        : (b.note ? text(b.note, 200) : "offering saved") });
    record.history = record.history.slice(0, 50);
  } else {
    record = {
      id: idOf("OFF"), productId: product.id, supplierKey: fields.supplierKey,
      partyId: fields.partyId, supplierName: fields.supplierName,
      state: state, confirmed: confirmed,
      confirmedAt: confirmed ? (Number(b.confirmedAt) || at) : 0,
      specs: specs, moq: moq, unit: unit, levels: levels, certificates: certificates,
      intakeId: text(b.intakeId, 80), source: text(b.source || (context && context.source), 60),
      privateContact: fields.email ? { email: fields.email } : {},
      created: at, updated: at,
      history: [{ at: at, by: by, action: confirmed ? "supplier.confirmed" : "offering.registered",
        state: state, note: b.note ? text(b.note, 200) : "offering saved" }]
    };
    offerings.set(record.id, record);
  }
  const audit = [{
    action: confirmed ? "product.supplierConfirmed" : "product.offeringSaved",
    recordTable: "products", recordId: product.id, requestId: "",
    actor: by, role: text(actor && actor.role, 40) || "owner", source: "product",
    after: { productId: product.id, offeringId: record.id, supplierKey: record.supplierKey,
      state: state, confirmed: confirmed }, note: record.supplierName
  }];
  await saveOffering(record, audit);
  if (auditOut && Array.isArray(auditOut)) auditOut.push.apply(auditOut, audit);
  return { ok: true, offering: record, repeated: Boolean(existing), audit: audit };
}

async function createProduct(proposed, actor, sourceInfo, status) {
  const at = nowMs();
  const by = text(actor && actor.id, 80) || "owner";
  const canonical = normal(proposed.name);
  const originKind = status || "supplier_confirmed";
  const productStatus = originKind === "ai_discovered" ? "discovered"
    : (originKind === "supplier_confirmed" ? "confirmed" : "registered");
  const record = {
    id: idOf("PRD"), name: text(proposed.name, 140),
    aliases: strings(proposed.aliases, 120, 20),
    category: text(proposed.category, 80), unit: text(proposed.unit, 30),
    origin: {
      kind: originKind,
      source: text(sourceInfo && sourceInfo.source, 160),
      sourceUrl: text(sourceInfo && sourceInfo.sourceUrl, 300),
      evidence: text(sourceInfo && sourceInfo.evidence, 400),
      at: at, by: by,
      discoveredAt: originKind === "ai_discovered" ? at : 0
    },
    status: productStatus,
    sources: sourceInfo ? [{
      kind: originKind,
      source: text(sourceInfo.source, 160), sourceUrl: text(sourceInfo.sourceUrl, 300),
      evidence: text(sourceInfo.evidence, 400), at: at, by: by
    }] : [],
    canonical: canonical,
    created: at, updated: at,
    history: [{ at: at, by: by, action: originKind === "ai_discovered" ? "product.discovered" : "product.created",
      note: text(proposed.name, 140) }]
  };
  await saveProduct(record, [entry(originKind === "ai_discovered" ? "product.discover" : "product.create",
    record, { actor: by, role: text(actor && actor.role, 40) || "owner",
      after: { name: record.name, category: record.category,
        origin: record.origin.kind, source: record.origin.source }, note: record.name })]);
  return record;
}

async function appendSource(record, sourceInfo, actor, kind) {
  const at = nowMs();
  const by = text(actor && actor.id, 80) || "owner";
  record.sources = Array.isArray(record.sources) ? record.sources : [];
  const already = record.sources.some(function (one) {
    return one && one.source === text(sourceInfo.source, 160) &&
      one.sourceUrl === text(sourceInfo.sourceUrl, 300) &&
      one.evidence === text(sourceInfo.evidence, 400);
  });
  if (!already) {
    record.sources.unshift({
      kind: kind || "ai_discovered", source: text(sourceInfo.source, 160),
      sourceUrl: text(sourceInfo.sourceUrl, 300), evidence: text(sourceInfo.evidence, 400),
      at: at, by: by
    });
    record.sources = record.sources.slice(0, 30);
  }
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, action: "product.source", note: text(sourceInfo.source, 160) });
  record.history = record.history.slice(0, 50);
  record.updated = at;
  await saveProduct(record, [entry("product.source", record, {
    actor: by, role: text(actor && actor.role, 40) || "owner",
    after: { source: sourceInfo.source, sourceUrl: sourceInfo.sourceUrl },
    note: text(sourceInfo.source, 160) })]);
  return record;
}

async function discover(input, who, context) {
  await load();
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  const name = text(body.product || body.name, 140);
  if (name.length < 2) return { ok: false, status: 400, error: "a product discovery names the product" };
  const source = text(body.source, 160);
  const sourceUrl = text(body.sourceUrl || body.url, 300);
  const evidence = text(body.evidence, 400);
  if (source.length < 2) return { ok: false, status: 400, error: "a product discovery names its source" };
  if (evidence.length < 2) return { ok: false, status: 400, error: "a product discovery records its evidence" };
  if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) {
    return { ok: false, status: 400, error: "the source page is an https address" };
  }
  const proposed = { name: name, aliases: strings(body.aliases, 120, 20),
    category: text(body.category, 80), unit: text(body.unit, 30) };
  const found = classifyMatch(proposed, await readAll(PREFIX, products));
  if (found.state === "definite") {
    const record = await appendSource(found.product, { source: source, sourceUrl: sourceUrl,
      evidence: evidence }, actor, body.originKind || "ai_discovered");
    return { ok: true, product: viewProduct(record, actor), matched: true,
      confidence: found.score, basis: found.basis, review: null, storage: mode() };
  }
  if (found.state === "probable") {
    const at = nowMs();
    const by = text(body.by, 80) || text(actor.id, 80) || "owner";
    const review = {
      id: idOf("PRV"), kind: "product", proposed: proposed, offering: null,
      candidates: found.candidates.slice(0, 5).map(function (one) {
        return { productId: one.product.id, name: one.product.name,
          score: one.score, basis: one.basis, conflict: one.conflict };
      }),
      status: "pending", decision: "", decidedBy: "", decidedAt: 0, reason: "",
      productId: "", by: by, at: at, updated: at,
      history: [{ at: at, by: by, status: "pending",
        note: "a probable match waits for the owner or the manager" }]
    };
    await saveReview(review, [{ action: "product.reviewOpen", recordTable: "product_reviews",
      recordId: review.id, actor: by, role: text(actor.role, 40) || "owner",
      source: "product", after: { product: name, candidates: review.candidates },
      note: "probable product match" }]);
    return { ok: false, probable: true, status: 202, state: "probable",
      proposed: proposed, candidates: review.candidates, review: viewReview(review, actor),
      storage: mode(),
      error: "this product may already be in the registry: the owner or the manager reviews it" };
  }
  const canonical = normal(name);
  const claimed = await claimProduct(canonical);
  if (!claimed) {
    await load();
    const again = classifyMatch(proposed, await readAll(PREFIX, products));
    if (again.state === "definite") {
      const record = await appendSource(again.product, { source: source, sourceUrl: sourceUrl,
        evidence: evidence }, actor, body.originKind || "ai_discovered");
      return { ok: true, product: viewProduct(record, actor), matched: true,
        confidence: again.score, basis: again.basis, review: null, storage: mode() };
    }
    return { ok: false, duplicate: true, status: 409,
      error: "another discovery of this product is being registered" };
  }
  try {
    const record = await createProduct(proposed, actor, {
      source: source, sourceUrl: sourceUrl, evidence: evidence
    }, body.originKind === "manual" ? "manual" : "ai_discovered");
    return { ok: true, product: viewProduct(record, actor), matched: false,
      review: null, storage: mode() };
  } catch (err) {
    await releaseProductClaim(canonical);
    throw err;
  }
}

async function register(input, who, context) {
  await load();
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  const ctx = context && typeof context === "object" ? context : {};
  let name = text(body.product || body.name, 140);
  const productIdGiven = text(body.productId, 80);
  let party = null;
  const partyId = text(body.partyId, 80);
  if (partyId) {
    if (Array.isArray(ctx.parties)) {
      party = ctx.parties.filter(function (one) { return one && one.id === partyId; })[0] || null;
      if (!party) return { ok: false, status: 404, error: "unknown supplier company: " + partyId };
    } else {
      party = { id: partyId, company: text(body.supplierName, 160) };
    }
  }
  const supplierName = text(body.supplierName || (party && party.company) || body.company, 160);
  if (!productIdGiven && name.length < 2) {
    return { ok: false, status: 400, error: "a supplier offering names the product" };
  }
  if (!partyId && !supplierName && !text(body.supplierKey, 120)) {
    return { ok: false, status: 400,
      error: "a supplier offering names its supplier: partyId or supplierName" };
  }
  const confirmed = body.confirmed === true || body.confirmed === "true";
  const proposed = { name: name, aliases: strings(body.aliases, 120, 20),
    category: text(body.category, 80), unit: text(body.unit, 30) };
  let product = null;
  let review = null;
  let confidence = 1;
  if (productIdGiven) {
    product = products.get(productIdGiven) || null;
    if (!product) return { ok: false, status: 404, error: "unknown product: " + productIdGiven };
    if (name) {
      const claimed = compare({ name: name, aliases: proposed.aliases,
        category: proposed.category }, product);
      if (claimed.conflict || claimed.score < PROBABLE_MATCH) {
        return { ok: false, status: 400,
          error: "the named product does not match that product id: use matching or a review" };
      }
      confidence = claimed.score;
    } else {
      name = product.name;
    }
  } else {
    const found = classifyMatch(proposed, await readAll(PREFIX, products));
    if (found.state === "definite") {
      product = found.product;
      confidence = found.score;
    } else if (found.state === "probable") {
      const approvedId = text(body.reviewId, 80);
      if (approvedId) {
        const approved = reviews.get(approvedId) || null;
        if (!approved || approved.kind !== "product" || approved.status !== "approved" ||
            !approved.productId) {
          return { ok: false, status: 404,
            error: "no approved product review waits for this offering: " + approvedId };
        }
        const approvedProposed = approved.proposed || (approved.offering && {
          name: approved.offering.product, aliases: approved.offering.aliases,
          category: approved.offering.category, unit: approved.offering.unit
        }) || {};
        if (compare(approvedProposed, proposed).score < PROBABLE_MATCH) {
          return { ok: false, status: 400,
            error: "the approved review is for another product: " + approvedId };
        }
        product = products.get(String(approved.productId)) || null;
        if (!product) return { ok: false, status: 404, error: "the approved product is not here" };
        review = approved;
        confidence = Number(approved.candidates && approved.candidates[0] &&
          approved.candidates[0].score) || 1;
      } else {
        const at = nowMs();
        const by = text(body.by, 80) || text(actor.id, 80) || "owner";
        const record = {
          id: idOf("PRV"), kind: "product", proposed: proposed,
          offering: {
            product: name, aliases: proposed.aliases, category: proposed.category,
            unit: proposed.unit, partyId: partyId, supplierName: supplierName,
            supplierKey: text(body.supplierKey, 120) || partyId ||
              ("company:" + normal(supplierName || "unknown")),
            confirmed: confirmed,
            confirmedAt: confirmed ? (Number(body.confirmedAt) || at) : 0,
            specs: specsOf(body.specs), moq: text(body.moq, 80), unit: text(body.unit, 30),
            levels: levelsOf(body.levels !== undefined ? body.levels : body.incoterms),
            certificates: strings(body.certificates, 80, 20),
            intakeId: text(body.intakeId, 80), source: text(body.source, 60),
            privateContact: { email: text(body.email || (body.contact && body.contact.email), 160).toLowerCase() },
            note: text(body.note, 200)
          },
          candidates: found.candidates.slice(0, 5).map(function (one) {
            return { productId: one.product.id, name: one.product.name,
              score: one.score, basis: one.basis, conflict: one.conflict };
          }),
          status: "pending", decision: "", decidedBy: "", decidedAt: 0, reason: "",
          productId: "", by: by, at: at, updated: at,
          history: [{ at: at, by: by, status: "pending",
            note: "a probable product match waits for the owner or the manager" }]
        };
        await saveReview(record, [{ action: "product.reviewOpen",
          recordTable: "product_reviews", recordId: record.id, actor: by,
          role: text(actor.role, 40) || "owner", source: "product",
          after: { product: name, supplierName: supplierName,
            candidates: record.candidates }, note: "probable product match" }]);
        const offered = Object.assign({}, record.offering);
        if (!canSeeContact(actor)) delete offered.privateContact;
        return { ok: false, probable: true, status: 202, state: "probable",
          proposed: proposed, offering: offered, candidates: record.candidates,
          review: viewReview(record, actor), storage: mode(),
          error: "this product may already be in the registry: the owner or the manager reviews it" };
      }
    } else {
      const canonical = normal(name);
      const claimed = await claimProduct(canonical);
      if (!claimed) {
        await load();
        const again = classifyMatch(proposed, await readAll(PREFIX, products));
        if (again.state === "definite") { product = again.product; confidence = again.score; }
        else {
          return { ok: false, duplicate: true, status: 409,
            error: "another registration of this product is being made" };
        }
      } else {
        try {
          product = await createProduct(proposed, actor, {
            source: text(body.source || "supplier registration", 160),
            sourceUrl: text(body.sourceUrl, 300),
            evidence: text(body.evidence || "supplier registration", 400)
          }, "supplier_registered");
        } catch (err) {
          await releaseProductClaim(canonical);
          throw err;
        }
      }
    }
  }
  const audit = [];
  const linked = await linkOffering(product, Object.assign({}, body, { partyId: partyId,
    supplierName: supplierName }), actor, {
      party: party || { id: partyId, company: supplierName },
      parties: ctx.parties, source: text(body.source, 60) || "supplier registration"
    }, audit);
  if (!linked.ok) return linked;
  const confirmedCount = offeredBy(product.id).filter(function (one) {
    return one && one.confirmed === true && one.state === "supplier_confirmed";
  }).length;
  product.status = confirmedCount > 0 ? "confirmed"
    : (product.origin && product.origin.kind === "ai_discovered" ? "discovered" : "registered");
  product.history = Array.isArray(product.history) ? product.history : [];
  product.history.unshift({ at: nowMs(), by: text(actor.id, 80) || "owner",
    action: "product.offering", note: linked.offering.supplierName +
      (linked.offering.confirmed ? " confirmed" : " registered") });
  product.history = product.history.slice(0, 50);
  product.updated = nowMs();
  await saveProduct(product, [entry("product.offering", product, {
    actor: text(actor.id, 80) || "owner", role: text(actor.role, 40) || "owner",
    after: { offeringId: linked.offering.id, supplierKey: linked.offering.supplierKey,
      state: linked.offering.state, confirmed: linked.offering.confirmed },
    note: linked.offering.supplierName })]);
  return { ok: true, product: viewProduct(product, actor),
    offering: viewOffering(linked.offering, actor), repeated: linked.repeated,
    confidence: confidence,
    review: review ? viewReview(review, actor) : null, storage: mode(), audit: audit };
}

async function reviewDecide(input, who) {
  await load();
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (DECIDERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager decides a product match" };
  }
  const id = text(body.id || body.reviewId, 80);
  const record = reviews.get(id) || null;
  if (!record) return { ok: false, status: 404, error: "unknown product review: " + id };
  if (record.status !== "pending") {
    return { ok: false, status: 409, duplicate: true,
      error: "this product review is already " + record.status };
  }
  const decision = text(body.decision || body.act, 20).toLowerCase();
  if (decision !== "approve" && decision !== "reject") {
    return { ok: false, status: 400, error: "the decision is approve or reject" };
  }
  const reason = text(body.reason, 300);
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  let product = null;
  if (decision === "approve") {
    const wanted = text(body.productId, 80) ||
      (record.candidates[0] && record.candidates[0].productId) || "";
    product = products.get(wanted) || null;
    if (!product) return { ok: false, status: 404, error: "unknown candidate product: " + wanted };
  }
  if (decision === "reject") {
    const proposed = record.proposed || (record.offering && {
      name: record.offering.product, aliases: record.offering.aliases,
      category: record.offering.category, unit: record.offering.unit
    }) || {};
    const canonical = normal(proposed.name || "");
    const claimed = await claimProduct(canonical);
    if (!claimed) {
      await load();
      const again = classifyMatch(proposed, await readAll(PREFIX, products));
      if (again.state === "definite") product = again.product;
      else return { ok: false, status: 409, duplicate: true,
        error: "another product with this name was registered while the review waited" };
    } else {
      try {
        product = await createProduct(proposed, actor, {
          source: "manager review of a probable product",
          evidence: reason || "the manager separated this product"
        }, record.offering ? "supplier_registered" : "manual");
      } catch (err) {
        await releaseProductClaim(canonical);
        throw err;
      }
    }
  }
  const audit = [];
  if (record.offering) {
    const linked = await linkOffering(product, record.offering, actor, {
      party: record.offering.partyId ? { id: record.offering.partyId,
        company: record.offering.supplierName } : null,
      source: "product review"
    }, audit);
    if (!linked.ok) return linked;
  }
  const confirmedCount = offeredBy(product.id).filter(function (one) {
    return one && one.confirmed === true && one.state === "supplier_confirmed";
  }).length;
  if (confirmedCount > 0) product.status = "confirmed";
  else if (product.origin && product.origin.kind === "ai_discovered") product.status = "discovered";
  else if (product.status !== "confirmed") product.status = "registered";
  product.updated = at;
  product.history = Array.isArray(product.history) ? product.history : [];
  product.history.unshift({ at: at, by: by, action: "product.review",
    note: "review " + record.id + " " + decision + (reason ? ": " + reason : "") });
  await saveProduct(product, [entry("product.review", product, {
    actor: by, role: text(actor.role, 40) || "owner", after: { reviewId: record.id,
      decision: decision }, note: reason || decision })]);
  record.status = decision === "approve" ? "approved" : "rejected";
  record.decision = decision;
  record.decidedBy = by;
  record.decidedAt = at;
  record.reason = reason;
  record.productId = product.id;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, status: record.status, note: reason || decision });
  await saveReview(record, [{
    action: "product.review" + (decision === "approve" ? "Approve" : "Reject"),
    recordTable: "product_reviews", recordId: record.id, actor: by,
    role: text(actor.role, 40) || "owner", source: "product",
    after: { status: record.status, productId: product.id }, note: reason || decision
  }]);
  return { ok: true, review: viewReview(record, actor), product: viewProduct(product, actor),
    storage: mode(), audit: audit, note: "the review was decided and the supplier was linked to one product" };
}

/* A product of a company that was rejected loses its supplier confirmation: the
   offering stays on the supplier's file as registered, and the public count of
   confirmed suppliers does not keep it. Nothing is deleted. */
async function releaseOffering(input, who) {
  await load();
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  const partyId = text(body.partyId, 80);
  const productName = text(body.product || body.name, 140);
  if (!partyId || productName.length < 2) {
    return { ok: false, status: 400, error: "a rejected product names its company and product" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const note = text(body.note, 200) || "the product of the company was rejected";
  const touched = new Map();
  const matched = [];
  for (const product of Array.from(products.values())) {
    const got = compare({ name: productName }, product);
    if (got.score < PROBABLE_MATCH) continue;
    for (const offering of offeredBy(product.id)) {
      if (String(offering.partyId || "") !== partyId) continue;
      if (offering.confirmed !== true && offering.state !== "supplier_confirmed") continue;
      offering.confirmed = false;
      offering.state = "registered";
      offering.confirmedAt = 0;
      offering.updated = at;
      offering.history = Array.isArray(offering.history) ? offering.history : [];
      offering.history.unshift({ at: at, by: by, action: "offering.rejected",
        state: "registered", note: note });
      offering.history = offering.history.slice(0, 50);
      await saveOffering(offering, [{
        action: "product.offeringRejected", recordTable: "products", recordId: product.id,
        requestId: "", actor: by, role: text(actor.role, 40) || "owner", source: "product",
        after: { productId: product.id, offeringId: offering.id, partyId: partyId,
          state: "registered", confirmed: false }, note: note
      }]);
      touched.set(product.id, product);
      matched.push({ product: product, offering: offering });
    }
  }
  for (const product of Array.from(touched.values())) {
    const confirmedCount = offeredBy(product.id).filter(function (one) {
      return one && one.confirmed === true && one.state === "supplier_confirmed";
    }).length;
    product.status = confirmedCount > 0 ? "confirmed"
      : (product.origin && product.origin.kind === "ai_discovered" ? "discovered" : "registered");
    product.history = Array.isArray(product.history) ? product.history : [];
    product.history.unshift({ at: at, by: by, action: "product.review",
      note: "a supplier offering was rejected: " + note });
    product.history = product.history.slice(0, 50);
    product.updated = at;
    await saveProduct(product, [entry("product.review", product, {
      actor: by, role: text(actor.role, 40) || "owner",
      after: { rejected: true, confirmedSuppliers: confirmedCount }, note: note
    })]);
  }
  if (!matched.length) {
    return { ok: true, released: false, product: null, offering: null, storage: mode() };
  }
  const last = matched[matched.length - 1];
  return { ok: true, released: true, product: viewProduct(last.product, actor),
    offering: viewOffering(last.offering, actor), storage: mode() };
}

async function list(who, input) {
  await load();
  const actor = who || {};
  if (!rbac.allows(actor.role, "party:read") && !rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the product registry" };
  }
  const body = input && typeof input === "object" ? input : {};
  const q = normal(body.q || body.product || "");
  const category = text(body.category, 80).toLowerCase();
  const state = text(body.state || body.status, 30).toLowerCase();
  if (state && STATES.concat(OFFERING_STATES, ["confirmed", "discovered"]).indexOf(state) === -1) {
    return { ok: false, status: 400,
      error: "the state is one of: " + STATES.concat(OFFERING_STATES).join(", ") };
  }
  const full = rbac.allows(actor.role, "records:all");
  const all = Array.from(products.values()).filter(function (one) {
    if (q && normal(one.name).indexOf(q) === -1 &&
        !(one.aliases || []).some(function (alias) { return normal(alias).indexOf(q) !== -1; })) {
      return false;
    }
    if (category && text(one.category, 80).toLowerCase() !== category) return false;
    if (state && state !== "confirmed" && state !== "discovered" && state !== "registered" &&
        one.origin && one.origin.kind !== state && one.status !== state) return false;
    if (state === "confirmed" && one.status !== "confirmed") return false;
    if (state === "discovered" && one.status !== "discovered") return false;
    if (state === "registered" && one.status !== "registered") return false;
    if (full) return true;
    const myParty = text(actor.partyId, 80);
    if (myParty && offeredBy(one.id).some(function (offer) {
      return offer.partyId === myParty;
    })) return true;
    return false;
  }).sort(function (left, right) {
    return String(left.name).localeCompare(String(right.name));
  });
  const reviewRows = full ? Array.from(reviews.values()).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  }).slice(0, REVIEWS_KEEP).map(function (one) { return viewReview(one, actor); }) : [];
  return { ok: true, storage: mode(), total: all.length,
    filters: { q: text(body.q || body.product, 120), category: category, state: state },
    products: all.slice(0, KEEP).map(function (one) { return viewProduct(one, actor); }),
    reviews: reviewRows,
    note: "one canonical product per identity; each supplier offering is kept apart" };
}

async function publicRead(input) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const q = normal(body.q || body.product || "");
  const category = text(body.category, 80).toLowerCase();
  if (text(body.id, 80)) {
    const found = products.get(text(body.id, 80)) || null;
    if (!found) return { ok: false, status: 404, error: "unknown product" };
    return { ok: true, storage: mode(), product: publicView(found) };
  }
  const rows = Array.from(products.values()).filter(function (one) {
    if (category && text(one.category, 80).toLowerCase() !== category) return false;
    if (q && normal(one.name).indexOf(q) === -1 &&
        !(one.aliases || []).some(function (alias) { return normal(alias).indexOf(q) !== -1; })) {
      return false;
    }
    return true;
  }).sort(function (left, right) {
    const lc = offeredBy(left.id).filter(function (x) { return x.confirmed; }).length;
    const rc = offeredBy(right.id).filter(function (x) { return x.confirmed; }).length;
    if (rc !== lc) return rc - lc;
    return String(left.name).localeCompare(String(right.name));
  });
  return {
    ok: true, storage: mode(), count: rows.length,
    basis: "supplier counts are confirmed supplier offerings in the registry; an AI-discovered " +
      "product is not a statement that its company is an IRX member",
    filters: { q: text(body.q || body.product, 120), category: category },
    products: rows.slice(0, 300).map(publicView)
  };
}

/* Candidates in the internal supply base for a product name: canonical products
   from this registry and supplier parties whose product list matches. Rules
   only; the caller decides what may leave the company. */
async function supplyFor(name, parties) {
  await load();
  const wanted = { name: text(name, 140), category: "" };
  const productsOut = [];
  Array.from(products.values()).forEach(function (one) {
    const got = compare(wanted, one);
    if (got.score >= PROBABLE_MATCH) {
      productsOut.push({ id: one.id, name: one.name, score: got.score,
        basis: got.basis, confirmed: offeredBy(one.id).some(function (x) {
          return x.confirmed === true;
        }) });
    }
  });
  productsOut.sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    return String(left.name).localeCompare(String(right.name));
  });
  const suppliers = [];
  (Array.isArray(parties) ? parties : []).forEach(function (party) {
    if (!party || String(party.kind || "") !== "supplier") return;
    const list = Array.isArray(party.products) ? party.products : [];
    let best = 0;
    list.forEach(function (one) {
      const score = matching.productMatch(text(name, 140), text(one && one.name, 140));
      if (score > best) best = score;
    });
    if (best >= PROBABLE_MATCH) {
      suppliers.push({ partyId: party.id, company: party.company,
        country: party.country, status: party.status,
        verifiedProduct: list.some(function (one) {
          return one && matching.productMatch(text(name, 140), text(one.name, 140)) >= PROBABLE_MATCH &&
            one.status === "verified";
        }), score: best });
    }
  });
  suppliers.sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    return String(left.company).localeCompare(String(right.company));
  });
  return { products: productsOut.slice(0, 20), suppliers: suppliers.slice(0, 50) };
}

async function every(strict) {
  await load();
  if (strict && pool) await readAll(PREFIX, products, true);
  return Array.from(products.values());
}

/* A read-only index of supplier offerings for the internal demand desk and the
   opportunity view. No private contact is in it. The caller loads the registry
   first (every()); this function never writes and never calls a network. */
function offeringIndex() {
  return Array.from(offerings.values()).map(function (one) {
    return { id: one.id, productId: one.productId, partyId: one.partyId || "",
      supplierKey: one.supplierKey || "", supplierName: one.supplierName || "",
      state: one.state || "registered", confirmed: one.confirmed === true,
      confirmedAt: Number(one.confirmedAt) || 0, moq: one.moq || "", unit: one.unit || "",
      levels: (one.levels || []).slice(), certificates: (one.certificates || []).slice(),
      source: one.source || "", intakeId: one.intakeId || "",
      created: Number(one.created) || 0, updated: Number(one.updated) || 0 };
  });
}

function forget() {
  products.clear();
  offerings.clear();
  reviews.clear();
  holds.clear();
}

module.exports = {
  PREFIX: PREFIX, OFFERING_PREFIX: OFFERING_PREFIX, REVIEW_PREFIX: REVIEW_PREFIX,
  CLAIM_PREFIX: CLAIM_PREFIX, STATES: STATES, OFFERING_STATES: OFFERING_STATES,
  AUTO_MATCH: AUTO_MATCH, PROBABLE_MATCH: PROBABLE_MATCH,
  DECIDERS: DECIDERS, mode: mode, attach: attach, load: load, every: every,
  view: viewProduct, viewOffering: viewOffering, viewReview: viewReview,
  publicView: publicView, compare: compare, classifyMatch: classifyMatch,
  discover: discover, register: register, reviewDecide: reviewDecide,
  releaseOffering: releaseOffering,
  list: list, publicRead: publicRead, supplyFor: supplyFor,
  offeringIndex: offeringIndex, forget: forget
};
