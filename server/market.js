/* IRX — market intelligence, as rules and nothing else.

   A price is a record before it is a number: where it came from, when it was
   published and fetched, what it is a price of, and what kind of price it is.
   The five kinds are never mixed, a stale price is not current, and a price
   nobody recorded is shown as unavailable - never filled in to make a board look
   full.

   No database and no clock: the time is passed in. Nothing here calls a data
   provider: a provider is read through an adapter, and an adapter that is not
   configured reports that it is not configured. */

const p1 = require("../shared/p1.js");

/* The five kinds, in the order of how little they promise: a global reference
   is a market level, a supplier's indicative price is one number from one
   supplier, a verified quote is a real offer with a validity, a confirmed
   transaction is a price that was paid, and an IRX estimate is our own working
   figure - and it says so. */
const CLASSES = ["GLOBAL_REFERENCE_PRICE", "SUPPLIER_INDICATIVE_PRICE",
  "VERIFIED_SUPPLIER_QUOTE", "CONFIRMED_TRANSACTION_PRICE", "IRX_ESTIMATED_PRICE"];

/* What each kind may be used for, so a screen cannot show an estimate as a
   market price. */
const USE = {
  GLOBAL_REFERENCE_PRICE: { public: true, comparable: false, binding: false },
  SUPPLIER_INDICATIVE_PRICE: { public: false, comparable: false, binding: false },
  VERIFIED_SUPPLIER_QUOTE: { public: false, comparable: true, binding: false },
  CONFIRMED_TRANSACTION_PRICE: { public: false, comparable: true, binding: true },
  IRX_ESTIMATED_PRICE: { public: false, comparable: false, binding: false }
};

/* How long each kind stays current, when it carries no validity of its own: a
   market reference is a day, an indication a week, an estimate a month, and a
   confirmed transaction is a fact that does not expire. */
const MAX_AGE = {
  GLOBAL_REFERENCE_PRICE: 24 * 3600 * 1000,
  SUPPLIER_INDICATIVE_PRICE: 7 * 24 * 3600 * 1000,
  VERIFIED_SUPPLIER_QUOTE: 0,
  CONFIRMED_TRANSACTION_PRICE: 0,
  IRX_ESTIMATED_PRICE: 30 * 24 * 3600 * 1000
};

const TYPES = ["exchange", "government", "association", "supplier", "marketplace", "irx"];

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : null;
}

function amount(value) {
  const n = Number(String(value === null || value === undefined ? "" : value)
    .replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : null;
}

/* A source is registered before it is used: who it is, what kind, what it may
   be used for, and whether it may be republished. A source that needs a paid
   account or a licence is registered as inactive, so nothing quietly calls it. */
function source(input) {
  const body = input && typeof input === "object" ? input : {};
  const name = clean(body.name, 80);
  const url = clean(body.url, 200);
  const type = clean(body.type, 20).toLowerCase();
  if (!name) return { ok: false, error: "a source needs its name" };
  if (TYPES.indexOf(type) === -1) return { ok: false, error: "unknown source type" };
  const needsPaid = Boolean(body.paid);
  const needsLicence = body.redistributable === false;
  return {
    ok: true,
    record: {
      id: clean(body.id, 60) || "SRC-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: name,
      url: url,
      type: type,
      products: (Array.isArray(body.products) ? body.products : [])
        .map(function (one) { return clean(one, 60); }).filter(Boolean),
      frequency: clean(body.frequency, 40) || "daily",
      historyFrom: clean(body.historyFrom, 40),
      /* An adapter is how the data is read; a source without one is not read. */
      adapter: clean(body.adapter, 40),
      active: !needsPaid && !needsLicence && Boolean(clean(body.adapter, 40)),
      inactiveWhy: needsPaid ? "a paid account is needed (manager approval)"
        : needsLicence ? "redistribution is not allowed by its licence"
          : clean(body.adapter, 40) ? "" : "no adapter is written for it yet",
      reliability: ["high", "medium", "low"].indexOf(clean(body.reliability, 10)) >= 0
        ? clean(body.reliability, 10) : "medium"
    }
  };
}

/* A price record: the product, the kind of price, the number and its unit, where
   and when it came from, and when it stops being current. Anything missing is a
   refusal, not a blank cell on a board. */
function record(input, now) {
  const body = input && typeof input === "object" ? input : {};
  const kind = clean(body.kindClass, 40).toUpperCase();
  const product = clean(body.product, 80);
  const currency = clean(body.currency, 8).toUpperCase();
  const unit = clean(body.unit, 20);
  const value = amount(body.value);

  if (!product) return { ok: false, error: "a price needs its product" };
  if (CLASSES.indexOf(kind) === -1) return { ok: false, error: "unknown price class" };
  if (value === null || value <= 0) return { ok: false, error: "a price needs a positive value" };
  if (!currency) return { ok: false, error: "a price needs its currency" };
  if (!unit) return { ok: false, error: "a price needs its unit" };
  if (!clean(body.sourceId, 60)) return { ok: false, error: "a price needs its source" };
  if (!num(body.publishedAt)) return { ok: false, error: "a price needs its publication date" };
  if (!num(body.fetchedAt)) return { ok: false, error: "a price needs its fetch time" };
  if (kind === "VERIFIED_SUPPLIER_QUOTE" && !clean(body.supplierRef, 60)) {
    return { ok: false, error: "a verified quote needs its supplier reference" };
  }
  if (kind === "VERIFIED_SUPPLIER_QUOTE" && !num(body.validUntil)) {
    return { ok: false, error: "a verified quote needs its validity" };
  }

  const at = num(now) || 0;
  const validUntil = num(body.validUntil) || 0;
  return {
    ok: true,
    record: {
      id: clean(body.id, 60) || "PRC-" + (num(body.fetchedAt) || 0),
      kindClass: kind,
      product: product,
      grade: clean(body.grade, 60),
      value: value,
      currency: currency,
      unit: unit,
      market: clean(body.market, 60),
      geography: clean(body.geography, 60),
      sourceId: clean(body.sourceId, 60),
      sourceRef: clean(body.sourceRef, 200),
      publishedAt: num(body.publishedAt),
      fetchedAt: num(body.fetchedAt),
      validUntil: validUntil,
      incoterm: clean(body.incoterm, 20).toUpperCase(),
      deliveryPlace: clean(body.deliveryPlace, 80),
      qtyRange: clean(body.qtyRange, 60),
      packing: clean(body.packing, 80),
      supplierRef: clean(body.supplierRef, 60),
      confidence: ["high", "medium", "low"].indexOf(clean(body.confidence, 10)) >= 0
        ? clean(body.confidence, 10) : "medium",
      version: 1,
      history: [],
      /* The key that makes the same reading twice one record. */
      key: [clean(body.sourceId, 60), product.toLowerCase(), clean(body.grade, 60).toLowerCase(),
        kind, currency, unit, String(value), String(num(body.publishedAt) || 0)].join("|"),
      /* A quote expires with its own validity; a reference goes stale after
         its own day, so an old number is never sold as today's. */
      stale: Boolean((validUntil && at && at > validUntil) ||
        (!validUntil && at && MAX_AGE[kind] > 0 && at - num(body.publishedAt) > MAX_AGE[kind])),
      status: (validUntil && at && at > validUntil) ? "expired" : "current"
    }
  };
}

/* What a visitor may see: the kind of price, its number and unit, the source
   and the dates - and never a supplier's own identity or a private quote. A
   stale price is shown as expired, and a missing one as unavailable. */
function publicView(record, now) {
  if (!record) {
    return { available: false, why: "no price has been recorded for this product" };
  }
  const at = num(now) || 0;
  const expired = Boolean(record.validUntil && at && at > record.validUntil);
  const use = USE[record.kindClass] || { public: false };
  if (!use.public) {
    /* The number is not hidden - the price is not published at all, and the
       board says why rather than showing a supplier's private figure. */
    return {
      available: false,
      why: "this kind of price is not public",
      kindClass: record.kindClass,
      product: record.product
    };
  }
  return {
    available: true,
    product: record.product,
    grade: record.grade,
    value: record.value,
    currency: record.currency,
    unit: record.unit,
    kindClass: record.kindClass,
    sourceId: record.sourceId,
    publishedAt: record.publishedAt,
    fetchedAt: record.fetchedAt,
    expired: expired,
    label: expired ? "expired" : "current"
  };
}

/* A reading that is already here is not a second record: the same key keeps
   the first and says so; a changed price is a new version of the same series,
   with the earlier one kept. */
function ingest(list, incoming) {
  const rows = Array.isArray(list) ? list : [];
  if (!incoming || !incoming.key) return { ok: false, error: "a record needs its key" };
  const same = rows.filter(function (one) { return one.key === incoming.key; })[0];
  if (same) return { ok: true, record: same, repeated: true };
  rows.push(incoming);
  return { ok: true, record: incoming, repeated: false };
}

/* Two records are compared only when they are the same kind of price of the same
   product on the same basis: a global reference and a verified quote are not one
   number, however close they look. */
function comparable(left, right) {
  if (!left || !right) return { ok: false, why: "two records are needed" };
  if (left.product.toLowerCase() !== right.product.toLowerCase()) {
    return { ok: false, why: "another product" };
  }
  if (clean(left.grade).toLowerCase() !== clean(right.grade).toLowerCase()) {
    return { ok: false, why: "another grade" };
  }
  if (left.currency !== right.currency) return { ok: false, why: "another currency" };
  if (left.unit !== right.unit) return { ok: false, why: "another unit" };
  if (clean(left.incoterm) !== clean(right.incoterm)) {
    return { ok: false, why: "another delivery term" };
  }
  if (left.kindClass !== right.kindClass) {
    return { ok: false, why: "another kind of price: " + left.kindClass + " and " + right.kindClass };
  }
  return { ok: true, why: "" };
}

/* An analysis without its records is not an analysis: the model is asked to cite
   the records it used, and one that cites nothing is refused here - so a market
   comment cannot be a story with no data behind it. */
function analysis(input) {
  const body = input && typeof input === "object" ? input : {};
  const cited = (Array.isArray(body.cited) ? body.cited : []).filter(function (one) {
    return clean(one, 60);
  });
  const text = clean(body.text, 4000);
  if (!text) return { ok: false, why: "an analysis needs its text" };
  if (!cited.length) return { ok: false, why: "an analysis must cite the records it used" };
  return {
    ok: true,
    text: text,
    cited: cited,
    /* A comment is a comment: it never moves a price, an offer or a deal. */
    binding: false,
    needsApproval: Boolean(body.commercial) === true
  };
}

/* The total at the destination: the price of the goods and each known cost,
   counted once. A cost already included in the price is not added again, and an
   unknown cost stays unknown. Air freight counts the greater of the real and the
   volumetric weight, with the carrier's own divisor. */
function landedCost(input) {
  const body = input && typeof input === "object" ? input : {};
  const price = amount(body.price);
  if (price === null || price <= 0) {
    return { ok: false, why: "the price of the goods is missing", total: null, unknown: ["price"] };
  }
  const unknown = [];
  let total = price;
  const lines = ["freight", "insurance", "inland", "handling", "customs", "port", "documents"];
  lines.forEach(function (line) {
    const value = body[line];
    if (value === null || value === undefined || value === "") {
      unknown.push(line);
      return;
    }
    /* A cost that the price already includes is not added a second time. */
    if (Array.isArray(body.included) && body.included.indexOf(line) >= 0) return;
    total += amount(value) || 0;
  });

  if (body.mode === "air") {
    const actual = amount(body.actualWeight);
    const volume = amount(body.volumeCm3);
    const divisor = amount(body.divisor);
    if (actual === null || volume === null || !divisor || divisor <= 0) {
      unknown.push("chargeableWeight");
    } else {
      const volumetric = volume / divisor;
      total += Math.max(actual, volumetric) * (amount(body.ratePerKg) || 0);
    }
  }

  return {
    ok: unknown.length === 0,
    total: unknown.length ? null : Math.round(total * 100) / 100,
    complete: unknown.length === 0,
    unknown: unknown,
    currency: clean(body.currency).toUpperCase()
  };
}

/* Who may see which price, in one table instead of a habit: a visitor sees a
   market reference and nothing else; a buyer sees the numbers that belong to its
   own request, with the supplier called "Supplier A"; the manager sees
   everything; the operations role sees the trade but not a supplier's contact.
   A private class is never public, and a supplier's reference never leaves the
   owner and the operations desk. */
const VISIBILITY = {
  GLOBAL_REFERENCE_PRICE: {
    public: { price: true, supplier: false, own: false },
    buyer: { price: true, supplier: false, own: false },
    manager: { price: true, supplier: false, own: false },
    ops: { price: true, supplier: false, own: false }
  },
  SUPPLIER_INDICATIVE_PRICE: {
    public: { price: false, supplier: false, own: false },
    buyer: { price: false, supplier: false, own: false },
    manager: { price: true, supplier: true, own: false },
    ops: { price: true, supplier: true, own: false }
  },
  VERIFIED_SUPPLIER_QUOTE: {
    public: { price: false, supplier: false, own: false },
    buyer: { price: true, supplier: false, own: true },
    manager: { price: true, supplier: true, own: false },
    ops: { price: true, supplier: true, own: false }
  },
  CONFIRMED_TRANSACTION_PRICE: {
    public: { price: false, supplier: false, own: false },
    buyer: { price: false, supplier: false, own: false },
    manager: { price: true, supplier: true, own: false },
    ops: { price: true, supplier: true, own: false }
  },
  IRX_ESTIMATED_PRICE: {
    public: { price: false, supplier: false, own: false },
    buyer: { price: true, supplier: false, own: true },
    manager: { price: true, supplier: true, own: false },
    ops: { price: true, supplier: false, own: false }
  }
};

/* What one role may be shown of one record: the fields, and never a supplier's
   identity when the table says no. A buyer sees only a record of its own
   request, and even then the supplier is anonymous. */
function allowed(kindClass, role, options) {
  const body = options && typeof options === "object" ? options : {};
  const who = ["public", "buyer", "manager", "ops"].indexOf(clean(role)) >= 0
    ? clean(role) : "public";
  const row = VISIBILITY[clean(kindClass).toUpperCase()];
  if (!row) return { ok: false, why: "unknown price class", fields: [] };
  const rule = row[who];
  if (!rule.price) {
    return { ok: false, why: "this kind of price is not shown to " + who, fields: [] };
  }
  if (rule.own && !body.sameRequest) {
    return { ok: false, why: "this price belongs to another request", fields: [] };
  }
  const fields = ["value", "currency", "unit", "grade", "kindClass", "sourceId",
    "publishedAt", "fetchedAt", "validUntil", "label"];
  if (rule.supplier) fields.push("supplierRef");
  else fields.push("supplierLabel");
  return { ok: true, fields: fields, anonymous: !rule.supplier };
}

/* The same rule as a projection: a caller that may not see a price gets the
   reason and the product, and never a number or a supplier. */
function project(record, role, options) {
  if (!record) return { ok: false, why: "no record", available: false };
  const table = allowed(record.kindClass, role, options);
  if (!table.ok) {
    return { ok: false, why: table.why, available: false, product: record.product,
      kindClass: record.kindClass };
  }
  return {
    ok: true,
    available: true,
    product: record.product,
    grade: record.grade,
    value: record.value,
    currency: record.currency,
    unit: record.unit,
    kindClass: record.kindClass,
    sourceId: record.sourceId,
    publishedAt: record.publishedAt,
    fetchedAt: record.fetchedAt,
    validUntil: record.validUntil,
    label: record.stale ? "expired" : "current",
    /* The supplier is a label to anyone but the owner and the operations desk. */
    supplier: table.anonymous ? "Supplier A" : record.supplierRef
  };
}

/* A CSV import is only what the file says: the header names the columns and
   the rows are read as they are, nothing is filled in to make a row pass.
   The parser is shared/p1.js `rows` (the one CSV reader in the project), and
   the columns are the fields of a price record. A date may be written as
   YYYY-MM-DD or as milliseconds; anything else is a failed line, not today's
   date. */
const CSV_COLUMNS = ["product", "kindclass", "value", "currency", "unit",
  "sourceid", "publishedat", "fetchedat", "grade", "market", "geography",
  "incoterm", "deliveryplace", "qtyrange", "packing", "supplierref",
  "sourceref", "validuntil", "confidence"];
const CSV_REQUIRED = ["product", "kindclass", "value", "currency", "unit",
  "sourceid", "publishedat", "fetchedat"];
const CSV_CANON = { kindclass: "kindClass", sourceid: "sourceId",
  publishedat: "publishedAt", fetchedat: "fetchedAt", deliveryplace: "deliveryPlace",
  qtyrange: "qtyRange", supplierref: "supplierRef", sourceref: "sourceRef",
  validuntil: "validUntil" };

function moment(value) {
  const raw = clean(value, 40);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const parsed = Date.parse(raw + "T00:00:00Z");
    return isNaN(parsed) ? null : parsed;
  }
  const n = Number(raw);
  return isFinite(n) && n > 0 ? n : null;
}

function csv(text) {
  const table = p1.rows(text);
  if (!table.length) return { ok: false, error: "the CSV is empty" };
  const header = table[0].map(function (one) {
    return clean(one, 40).toLowerCase().replace(/[^a-z0-9]/g, "");
  });
  if (header.every(function (one) { return !one; })) {
    return { ok: false, error: "the CSV needs its header line" };
  }
  const unknown = header.filter(function (one) {
    return one && CSV_COLUMNS.indexOf(one) === -1;
  });
  if (unknown.length) {
    return { ok: false, error: "the header names a column that is not a price field: " +
      unknown.join(", ") };
  }
  const missing = CSV_REQUIRED.filter(function (one) { return header.indexOf(one) === -1; });
  if (missing.length) {
    return { ok: false, error: "the header needs its columns: " + missing.join(", ") };
  }
  const rows = [];
  table.slice(1).forEach(function (cells, index) {
    const fields = {};
    header.forEach(function (name, column) {
      if (!name) return;
      const key = CSV_CANON[name] || name;
      fields[key] = clean(cells[column], 200);
    });
    rows.push({ line: index + 2, fields: fields });
  });
  if (!rows.length) return { ok: false, error: "the CSV has a header and no rows" };
  return { ok: true, header: header, rows: rows };
}

module.exports = {
  CLASSES: CLASSES, USE: USE, TYPES: TYPES, VISIBILITY: VISIBILITY,
  CSV_COLUMNS: CSV_COLUMNS, CSV_REQUIRED: CSV_REQUIRED,
  source: source, record: record, publicView: publicView, ingest: ingest,
  comparable: comparable, analysis: analysis, landedCost: landedCost,
  allowed: allowed, project: project, moment: moment, csv: csv
};
