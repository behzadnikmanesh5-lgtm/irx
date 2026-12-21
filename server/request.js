/* IRX — the case: one buyer request, its own number, its own suppliers, its own
   offers and its own history. This is the rules of the case, in one place.

   The case is not the RFQ record and not the deal: it is the file that holds
   them together. A number is unique (`IRX-REQ-000125`), a step only moves
   forward and a side state needs its reason, several suppliers sit on one case
   without touching each other, and the buyer sees the case without a supplier's
   identity.

   No database and no clock: the time is passed in. The records arrive with the
   migration; the rules are proven here without one. */

/* The seventeen steps of the cycle the owner works through. A case moves
   forward, one step at a time; it never jumps over a step. */
const paymentterms = require("./paymentterms.js");
const taxonomy = require("./taxonomy.js");

const STEPS = ["received", "buyer_check", "validated", "sourcing", "supplier_check",
  "quotes", "offer_prepared", "negotiating", "agreed", "risk_documents", "contract",
  "inspection", "logistics", "delivery", "result", "commission", "closed"];

/* The side states a case can wait in, and each one needs its reason. */
const SIDES = ["on_hold", "cancelled", "lost", "disputed"];

/* The four trade paths the platform serves. A request states which one it is, or
   states none; a word that is not one of the four is refused, never stored. */
const PATHS = ["domestic", "export", "import", "service"];

/* A case opens with what the request really has: its product and its quantity, as a
   number or as the words a buyer writes instead ("to be confirmed"). The buyer of a
   website request is recorded after its own record is made, and the currency and unit
   are needed by an offer, not by the case: none of them is a reason to refuse a
   valid request. */
const REQUIRED = ["product", "qty"];

/* The fields a buyer may correct before the case is validated: the same terms
   the case opened with. A field the caller does not send is left exactly as it
   is; a required field sent empty or an unknown trade path is refused, and no
   field is changed when one of them is refused. */
const EDITABLE = {
  product: { field: "product", max: 120, required: true },
  /* The case's own category and activity: the same two keys the party, the
     listing and the offer carry (server/taxonomy.js). */
  category: { field: "category", max: 60 },
  activity: { field: "activity", max: 80 },
  qty: { field: "qty", max: 40, required: true },
  unit: { field: "unit", max: 20 },
  quality: { field: "quality", max: 120 },
  packing: { field: "packing", max: 120 },
  specs: { field: "specs", max: 300 },
  currency: { field: "currency", max: 8, upper: true },
  originCountry: { fields: ["originCountry", "origin"], max: 80 },
  destCountry: { fields: ["destCountry", "destination"], max: 80 },
  port: { field: "port", max: 80 },
  incoterm: { field: "incoterm", max: 20, upper: true },
  deliveryPlace: { field: "deliveryPlace", max: 80 },
  deliveryWindow: { field: "deliveryWindow", max: 120 },
  dueDate: { field: "dueDate", max: 40 },
  readyDays: { field: "readyDays", max: 40 },
  transitDays: { field: "transitDays", max: 40 },
  targetPrice: { field: "targetPrice", max: 80 },
  budget: { field: "budget", max: 80 },
  paymentTerms: { field: "paymentTerms", max: 120 },
  /* The structured payment terms and the cheque: method, due date, cheque
     number and bank, with the same rule an offer uses. */
  payment: { field: "payment", structured: true },
  path: { field: "path", max: 20, lower: true },
  buyerMessage: { field: "buyerMessage", max: 1200 },
  documents: { field: "documents", list: true }
};

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : null;
}

/* The case number is the one the owner quotes: a prefix and six digits, and
   the number is taken from the sequence, never invented by a page. */
function code(seq) {
  const n = Number(seq);
  if (!Number.isSafeInteger(n) || n <= 0) return "";
  return "IRX-REQ-" + String(n).padStart(6, "0");
}

function create(input, seq, now) {
  const body = input && typeof input === "object" ? input : {};
  const missing = REQUIRED.filter(function (field) {
    if (field === "qty") return !clean(body.qty);
    return !clean(body[field]);
  });
  if (missing.length) return { ok: false, error: "missing: " + missing.join(", ") };

  const number = code(seq);
  if (!number) return { ok: false, error: "a case needs its number from the sequence" };

  const path = clean(body.path, 20).toLowerCase();
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, error: "the trade path is one of: " + PATHS.join(", ") };
  }
  /* A structured payment term (method, due date, cheque number, bank) is kept
     beside the free text: an invalid one refuses the case, and a case that sent
     only the structured terms gets their one short line as its text. */
  const paid = paymentterms.parse(body.payment);
  if (!paid.ok) return { ok: false, error: paid.error };

  const at = num(now) || Date.now();
  return {
    ok: true,
    record: {
      id: clean(body.id, 80) || number,
      code: number,
      buyerId: clean(body.buyerId, 80),
      buyer: clean(body.buyer, 120),
      product: clean(body.product, 120),
      category: clean(body.category, 60),
      activity: clean(body.activity !== undefined ? body.activity : body.sector, 80),
      /* A number is kept as a number and the words a buyer wrote are kept as they
         were written: a quantity nobody has fixed yet is not a zero. */
      qty: num(body.qty) === null ? clean(body.qty, 40) : num(body.qty),
      unit: clean(body.unit, 20),
      quality: clean(body.quality, 120),
      packing: clean(body.packing, 120),
      currency: clean(body.currency, 8).toUpperCase(),
      originCountry: clean(body.originCountry !== undefined ? body.originCountry : body.origin, 80),
      origin: clean(body.originCountry !== undefined ? body.originCountry : body.origin, 80),
      destCountry: clean(body.destCountry !== undefined ? body.destCountry : body.destination, 80),
      destination: clean(body.destCountry !== undefined ? body.destCountry : body.destination, 80),
      port: clean(body.port, 80),
      incoterm: clean(body.incoterm, 20).toUpperCase(),
      deliveryPlace: clean(body.deliveryPlace, 80),
      dueDate: clean(body.dueDate, 40),
      deliveryWindow: clean(body.deliveryWindow, 120),
      readyDays: clean(body.readyDays, 40),
      transitDays: clean(body.transitDays, 40),
      buyerMessage: clean(body.buyerMessage, 1200),
      specs: clean(body.specs, 300),
      targetPrice: clean(body.targetPrice, 80),
      budget: clean(body.budget, 80),
      paymentTerms: clean(body.paymentTerms, 120) ||
        (paid.payment ? paymentterms.line(paid.payment) : ""),
      payment: paid.payment ? paymentterms.view(paid.payment) : null,
      documents: (Array.isArray(body.documents) ? body.documents : [])
        .map(function (one) { return clean(one, 60); }).filter(Boolean),
      source: clean(body.source, 40) || "website",
      path: path,
      status: STEPS[0],
      step: 0,
      owner: clean(body.owner, 80) || "owner",
      ownerRole: clean(body.ownerRole, 40) || "owner",
      suppliers: [],
      offers: [],
      tasks: [],
      events: [],
      history: [{ at: at, from: "", to: STEPS[0], by: clean(body.owner, 80) || "owner",
        note: "the case was opened" }],
      createdAt: at
    }
  };
}

/* Allocate one case number for every creation path. Old rows are considered as well
   as the saved sequence so a missing/stale counter cannot mint a duplicate code. */
function nextSequence(doc) {
  const source = doc && typeof doc === "object" ? doc : {};
  const rows = Array.isArray(source.requests) ? source.requests : [];
  let highest = rows.length;
  const saved = Number(source.seq && source.seq.req);
  if (Number.isSafeInteger(saved) && saved > highest) highest = saved;
  rows.forEach(function (row) {
    const codeMatch = String((row && row.code) || "").match(/^IRX-REQ-(\d+)$/);
    const idMatch = String((row && row.id) || "").match(/^REQ-(?:ACCT-)?(\d+)$/);
    const codeNumber = codeMatch ? Number(codeMatch[1]) : 0;
    const idNumber = idMatch ? Number(idMatch[1]) : 0;
    if (Number.isSafeInteger(codeNumber) && codeNumber > highest) highest = codeNumber;
    if (Number.isSafeInteger(idNumber) && idNumber > highest) highest = idNumber;
  });
  return highest < Number.MAX_SAFE_INTEGER ? highest + 1 : 0;
}

/* Create and append a case on a staged document. Callers may choose a deterministic
   internal id for a case attached to an RFQ, but the sequence and visible code always
   come from this function. A failed validation leaves both the list and sequence alone. */
function open(doc, input, options) {
  const target = doc && typeof doc === "object" ? doc : null;
  if (!target) return { ok: false, error: "no state" };
  const opts = options && typeof options === "object" ? options : {};
  const seq = nextSequence(target);
  if (!seq) return { ok: false, error: "the request sequence is exhausted" };
  const body = Object.assign({}, input && typeof input === "object" ? input : {}, { id: "" });
  const made = create(body, seq, opts.now);
  if (!made.ok) return made;

  const id = opts.id ? clean(opts.id, 80) : opts.idPrefix
    ? clean(opts.idPrefix, 40) + seq : "REQ-" + String(seq).padStart(6, "0");
  const rows = Array.isArray(target.requests) ? target.requests : [];
  if (rows.some(function (row) { return row && (row.id === id || row.code === made.record.code); })) {
    return { ok: false, error: "a case with this id or number already exists" };
  }

  made.record.id = id;
  if (!target.seq || typeof target.seq !== "object") target.seq = {};
  target.seq.req = seq;
  rows.unshift(made.record);
  target.requests = rows.slice(0, 500);
  return { ok: true, record: made.record, sequence: seq };
}

/* Whether two quantities are the same request. A number is compared as a number, and
   the words a buyer wrote are compared as words: "to be confirmed" twice is the same
   request, and it is never equal to any number. */
function sameQty(left, right) {
  const a = num(left);
  const b = num(right);
  if (a !== null || b !== null) return a !== null && b !== null && a === b;
  const one = clean(left, 40).toLowerCase().replace(/\s+/g, " ");
  const two = clean(right, 40).toLowerCase().replace(/\s+/g, " ");
  return Boolean(one) && one === two;
}

/* Normalize fields used to decide whether an incoming public request is a retry.
   Matching the company, product and quantity alone can merge two real opportunities:
   the destination, timing, and commercial terms are part of the request too. */
function normalText(value, max) {
  let text = clean(value, max || 1200);
  if (typeof text.normalize === "function") text = text.normalize("NFKC");
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function field(body, names) {
  for (let i = 0; i < names.length; i += 1) {
    const value = body[names[i]];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return "";
}

function destination(body) {
  let value = field(body, ["destCountry", "destination", "country"]);
  if (!value && body.dest && typeof body.dest === "object") {
    value = body.dest.en || body.dest.fa || "";
  }
  if (value && typeof value === "object") return value.en || value.fa || "";
  return value;
}

function normalDays(value) {
  const text = normalText(value, 40);
  if (!text) return "";
  const number = num(text);
  return number === null ? text : String(number);
}

function normalDocuments(value) {
  const rows = Array.isArray(value) ? value : (value ? String(value).split(/[,;]/) : []);
  return rows.map(function (one) { return normalText(one, 60); })
    .filter(Boolean).sort().join("|");
}

function requestTerms(input) {
  const body = input && typeof input === "object" ? input : {};
  return {
    product: normalText(field(body, ["product"]), 120),
    qty: normalText(field(body, ["qty", "quantity"]), 40),
    unit: normalText(field(body, ["unit"]), 20),
    quality: normalText(field(body, ["quality"]), 120),
    packing: normalText(field(body, ["packing"]), 120),
    specs: normalText(field(body, ["specs", "specifications"]), 300),
    currency: normalText(field(body, ["currency"]), 8),
    origin: normalText(field(body, ["originCountry", "origin"]), 80),
    destination: normalText(destination(body), 80),
    port: normalText(field(body, ["port"]), 80),
    incoterm: normalText(field(body, ["incoterm"]), 20),
    deliveryPlace: normalText(field(body, ["deliveryPlace"]), 80),
    deliveryWindow: normalText(field(body, ["deliveryWindow"]), 120),
    dueDate: normalText(field(body, ["dueDate", "deliveryDate"]), 40),
    readyDays: normalDays(field(body, ["readyDays"])),
    transitDays: normalDays(field(body, ["transitDays"])),
    paymentTerms: normalText(field(body, ["paymentTerms"]), 120),
    targetPrice: normalText(field(body, ["targetPrice"]), 80),
    budget: normalText(field(body, ["budget"]), 80),
    documents: normalDocuments(field(body, ["documents"])),
    message: normalText(field(body, ["message", "buyerMessage"]), 1200),
    email: normalText(field(body, ["email", "buyerEmail"]), 160)
  };
}

/* A buyer is named in one of two ways, and both count: an account of this install
   carries `buyerId`, while a buyer from the website has only the company name. A
   request with no buyer is never a duplicate of anything. Exact normalized terms
   are required, and the seven-day window only suppresses recent retries. */
function findDuplicate(list, input, now) {
  const body = input && typeof input === "object" ? input : {};
  const at = num(now) || 0;
  const buyerId = clean(body.buyerId, 80);
  const buyer = normalText(field(body, ["buyer", "company", "name"]), 120);
  const terms = requestTerms(body);
  if ((!buyerId && !buyer) || !terms.product || !terms.qty) return null;
  const comparedFields = ["buyer", "product", "qty", "unit", "quality", "packing",
    "specs", "currency", "origin", "destination", "port", "incoterm", "deliveryPlace",
    "deliveryWindow", "dueDate", "readyDays", "transitDays", "paymentTerms",
    "targetPrice", "budget", "documents", "message", "email"];
  const rows = Array.isArray(list) ? list : [];
  for (let i = 0; i < rows.length; i += 1) {
    const one = rows[i];
    if (!one) continue;
    const status = clean(one.status || one.stage, 40).toLowerCase();
    if (["closed", "cancelled", "canceled", "lost", "complete", "completed",
      "archived", "inactive"].indexOf(status) !== -1) continue;
    const oneId = clean(one.buyerId, 80);
    const oneName = normalText(field(one, ["buyer", "company"]), 120);
    const sameBuyer = buyerId && oneId ? buyerId === oneId : Boolean(buyer && oneName && buyer === oneName);
    if (!sameBuyer) continue;
    const existing = requestTerms(one);
    /* Every term the new request states must be the same term on the case; a
       term the request does not state cannot differ from it, so it is not a
       reason to call two requests different. Product and quantity are always
       stated (they are required above), so two different goods never match. */
    const given = Object.keys(terms).filter(function (key) {
      return terms[key] !== "";
    });
    const sameTerms = given.every(function (key) {
      if (key === "qty") return sameQty(field(one, ["qty", "quantity"]), field(body, ["qty", "quantity"]));
      return terms[key] === existing[key];
    });
    if (!sameTerms) continue;
    if (at) {
      /* A website request keeps its own `at`; older undated rows are never matched. */
      const when = num(one.createdAt) || num(one.at);
      if (!when) continue;
      const age = at - when;
      if (age < 0 || age >= 7 * 24 * 3600 * 1000) continue;
    }
    return { record: one, reason: "normalized_same_buyer_and_request_terms_within_7_days",
      fields: comparedFields };
  }
  return null;
}

/* Kept as a record-returning wrapper for existing callers. */
function duplicate(list, input, now) {
  const found = findDuplicate(list, input, now);
  return found ? found.record : null;
}

/* A step moves forward only: a step already passed is refused, a step that is
   not the next one is refused, and a side state needs its reason. */
function advance(record, step, by, note, now) {
  if (!record) return { ok: false, error: "no case" };
  const at = num(now) || Date.now();
  const wanted = clean(step, 40);
  const who = clean(by, 80) || "owner";
  const why = clean(note, 300);

  if (SIDES.indexOf(wanted) !== -1) {
    if (!why) return { ok: false, error: "a side state needs its reason" };
    const before = record.status;
    record.status = wanted;
    record.sideReason = why;
    record.history.unshift({ at: at, from: before, to: wanted, by: who, note: why });
    return { ok: true, status: wanted };
  }

  if (STEPS.indexOf(wanted) === -1) return { ok: false, error: "unknown step" };
  if (record.status === "closed") return { ok: false, error: "the case is closed" };
  const target = STEPS.indexOf(wanted);
  if (target <= record.step) {
    return { ok: false, error: "the case does not go back: " + record.status + " is passed" };
  }
  if (target !== record.step + 1) {
    return { ok: false, error: "the next step is " + STEPS[record.step + 1] };
  }
  /* An offer cannot be made before there is a quote to make it from. */
  if (wanted === "offer_prepared" && record.offers.length === 0) {
    return { ok: false, error: "no offer can be prepared before a quote is on the case" };
  }
  const before = record.status;
  record.step = target;
  record.status = wanted;
  record.sideReason = "";
  record.history.unshift({ at: at, from: before, to: wanted, by: who, note: why });
  return { ok: true, status: wanted };
}

/* Several suppliers sit on one case, each with its own thread: the same
   supplier twice is refused, and a case that is closed takes no new one. */
function addSupplier(record, supplierId, now) {
  if (!record) return { ok: false, error: "no case" };
  if (record.status === "closed" || record.status === "cancelled") {
    return { ok: false, error: "this case takes no supplier in " + record.status };
  }
  const id = clean(supplierId, 80);
  if (!id) return { ok: false, error: "a supplier is needed" };
  if (record.suppliers.some(function (one) { return one.id === id; })) {
    return { ok: false, error: "this supplier is already on the case" };
  }
  const at = num(now) || Date.now();
  record.suppliers.push({ id: id, at: at, status: "invited", offers: 0 });
  record.history.unshift({ at: at, from: record.status, to: record.status,
    by: "owner", note: "supplier " + id + " invited" });
  return { ok: true, count: record.suppliers.length };
}

/* An offer belongs to one supplier on this case: it is kept apart, and on the
   case of another supplier it is never mixed. */
function addOffer(record, offer, now) {
  if (!record) return { ok: false, error: "no case" };
  const body = offer && typeof offer === "object" ? offer : {};
  const supplierId = clean(body.supplierId, 80);
  const found = record.suppliers.filter(function (one) { return one.id === supplierId; })[0];
  if (!found) return { ok: false, error: "this supplier is not on the case" };
  if (record.status === "closed" || record.status === "cancelled") {
    return { ok: false, error: "this case takes no offer in " + record.status };
  }
  const price = num(String(body.price).replace(/[^0-9.\-]/g, ""));
  if (price === null || price <= 0) return { ok: false, error: "an offer needs its price" };
  if (!clean(body.currency, 8)) return { ok: false, error: "an offer needs its currency" };
  /* The structured payment term and the cheque of an offer: the same rule a
     case uses; an invalid one refuses the offer. */
  const paid = paymentterms.parse(body.payment);
  if (!paid.ok) return { ok: false, error: paid.error };

  const at = num(now) || Date.now();
  const version = record.offers.filter(function (one) {
    return one.supplierId === supplierId;
  }).length + 1;
  const made = {
    id: clean(body.id, 80) || "OFF-" + at + "-" + version,
    supplierId: supplierId,
    version: version,
    at: at,
    price: price,
    currency: clean(body.currency, 8).toUpperCase(),
    qty: num(body.qty),
    unit: clean(body.unit, 20),
    incoterm: clean(body.incoterm, 20).toUpperCase(),
    validUntil: num(body.validUntil),
    paymentTerms: clean(body.paymentTerms, 120) ||
      (paid.payment ? paymentterms.line(paid.payment) : ""),
    payment: paid.payment ? paymentterms.view(paid.payment) : null,
    note: clean(body.note, 300)
  };
  record.offers.push(made);
  found.offers += 1;
  record.history.unshift({ at: at, from: record.status, to: record.status,
    by: "supplier " + supplierId, note: "offer v" + version + ": " + made.price + " " + made.currency });
  return { ok: true, offer: made };
}

/* The buyer corrects a term of its own case while the case is before
   `validated`. Every accepted edit appends one history line that keeps both the
   value before and the value after, so the case never loses what was asked
   first. A case that is validated or later is refused, and a refusal leaves
   the record exactly as it was. */
function edit(record, patch, who, now) {
  if (!record) return { ok: false, error: "no case" };
  const body = patch && typeof patch === "object" ? patch : {};
  const at = num(now) || Date.now();
  const actor = clean(who && (who.id || who.name), 80) || "buyer";
  const role = clean(who && who.role, 40) || "";
  const where = STEPS.indexOf(record.status);
  if (where === -1) {
    return { ok: false, error: "a case that is " + record.status + " is not edited" };
  }
  if (where >= STEPS.indexOf("validated")) {
    return { ok: false, error: "the case is " + record.status +
      ": a specification is not changed after it is validated" };
  }
  const updates = [];
  Object.keys(EDITABLE).forEach(function (key) {
    let value = body[key];
    if (value === undefined && key === "buyerMessage" && body.message !== undefined) value = body.message;
    if (value === undefined && key === "qty" && body.quantity !== undefined) value = body.quantity;
    if (value === undefined) return;
    const spec = EDITABLE[key];
    let cleaned = "";
    if (spec.structured) {
      const made = paymentterms.parse(value);
      if (!made.ok) {
        updates.push({ key: key, error: made.error });
        return;
      }
      cleaned = made.payment ? paymentterms.view(made.payment) : null;
    } else if (spec.list) {
      const rows = Array.isArray(value) ? value : String(value || "").split(/[,;]/);
      cleaned = rows.map(function (one) { return clean(one, 60); })
        .filter(Boolean).slice(0, 40);
    } else if (spec.lower) {
      cleaned = clean(value, spec.max).toLowerCase();
    } else if (spec.upper) {
      cleaned = clean(value, spec.max).toUpperCase();
    } else {
      cleaned = clean(value, spec.max);
    }
    if (spec.required && !clean(cleaned)) {
      updates.push({ key: key, error: "a request needs its " + key });
      return;
    }
    if (key === "path" && cleaned && PATHS.indexOf(cleaned) === -1) {
      updates.push({ key: key, error: "the trade path is one of: " + PATHS.join(", ") });
      return;
    }
    const fields = spec.fields || [spec.field];
    const beforeValue = record[fields[0]];
    if (spec.structured) {
      if (JSON.stringify(beforeValue || null) === JSON.stringify(cleaned || null)) return;
    } else if (spec.list) {
      if (JSON.stringify(beforeValue || []) === JSON.stringify(cleaned)) return;
    } else if (String(beforeValue === null || beforeValue === undefined ? "" : beforeValue) ===
        String(cleaned)) {
      return;
    }
    updates.push({ key: key, fields: fields, value: cleaned, before: beforeValue });
  });
  const bad = updates.filter(function (one) { return one.error; })[0];
  if (bad) return { ok: false, error: bad.error };
  if (!updates.length) return { ok: false, error: "nothing to change on this case" };

  const before = {};
  const after = {};
  const changedMap = {};
  updates.forEach(function (one) {
    before[one.key] = one.before;
    after[one.key] = one.value;
    changedMap[one.key] = { before: one.before, after: one.value };
    one.fields.forEach(function (field) { record[field] = one.value; });
  });
  const note = "changed: " + updates.map(function (one) {
    if (one.key === "payment") {
      return "payment " + (one.before ? paymentterms.line(one.before) : "none") + " → " +
        (one.value ? paymentterms.line(one.value) : "none");
    }
    return one.key + " " + String(one.before === undefined ? "" : one.before) + " → " +
      String(one.value);
  }).join(", ");
  record.history = Array.isArray(record.history) ? record.history : [];
  const line = { at: at, from: record.status, to: record.status, by: actor,
    changed: changedMap, note: note.slice(0, 1000) };
  record.history.unshift(line);
  record.history = record.history.slice(0, 500);
  record.updatedAt = at;
  return { ok: true, id: record.id, changed: updates.map(function (one) { return one.key; }),
    before: before, after: after, history: line, audit: [{
      action: "request.edit", recordTable: "requests", recordId: record.id,
      requestId: record.id, actor: actor, role: role, before: before, after: after,
      note: note.slice(0, 300)
    }] };
}

/* ---- the follow-ups of one case ----
   A case is worked in steps, and what is left to do on it is a follow-up: a short
   line, the day it is due, and who put it there. It is closed with a result, and a
   follow-up that was dropped says why. The rules here are the case's own, so the
   action that adds one and the page that shows it cannot disagree. */

const TASK_STATUS = ["open", "done", "cancelled"];
const MAX_FOLLOWUPS = 100;
const MAX_OPEN_FOLLOWUPS = 40;
const TASK_DONE_STATES = ["closed", "cancelled", "lost"];

/* The follow-ups a case carries, read only: a read of the state never writes a
   list into a record it was handed. The change itself makes the list below. */
function tasksOf(record) {
  return record && Array.isArray(record.tasks) ? record.tasks : [];
}

/* Where the case stands: its step of the seventeen, how far that is in percent,
   the step after it, and what is still open on it. Everything is read from the
   record: no page and no caller adds a step of its own. A case saved before the
   step was kept is counted from its status, and a status that is not a step (a
   side state) keeps the step it was saved with. */
function progress(record) {
  if (!record) return { step: 0, total: STEPS.length, percent: 0, current: "", next: "",
    side: "", tasks: { open: 0, done: 0, cancelled: 0 }, lastAt: 0 };
  const at = STEPS.indexOf(record.status);
  const saved = Number(record.step);
  const step = Number.isSafeInteger(saved) && saved >= 0 ? saved : (at >= 0 ? at : 0);
  const side = SIDES.indexOf(record.status) !== -1 ? record.status : "";
  const current = at >= 0 ? record.status : (side || STEPS[step] || "");
  const closed = record.status === "closed";
  const percent = closed ? 100 : Math.min(99, Math.round(((step + 1) / STEPS.length) * 100));
  const tasks = tasksOf(record);
  const history = Array.isArray(record.history) ? record.history : [];
  return {
    step: step,
    total: STEPS.length,
    current: current,
    next: closed ? "" : (STEPS[step + 1] || ""),
    side: side,
    percent: percent,
    tasks: {
      open: tasks.filter(function (one) { return one && one.status === "open"; }).length,
      done: tasks.filter(function (one) { return one && one.status === "done"; }).length,
      cancelled: tasks.filter(function (one) { return one && one.status === "cancelled"; }).length
    },
    lastAt: Number((history[0] || {}).at || record.updatedAt || record.createdAt || 0)
  };
}

/* A follow-up is added to a case that is still being worked: a closed, cancelled
   or lost case takes none. The same open line twice on one case is refused, so a
   double click does not put two identical jobs in front of the desk. */
function taskAdd(record, input, who, now) {
  if (!record) return { ok: false, error: "no case" };
  if (TASK_DONE_STATES.indexOf(record.status) !== -1) {
    return { ok: false, error: "a case that is " + record.status + " takes no new follow-up" };
  }
  const body = input && typeof input === "object" ? input : {};
  const title = clean(body.title || body.text, 160);
  if (!title) return { ok: false, error: "a follow-up needs its line" };
  const dueDate = clean(body.dueDate || body.due, 40);
  if (!Array.isArray(record.tasks)) record.tasks = [];
  const tasks = record.tasks;
  if (tasks.length >= MAX_FOLLOWUPS) {
    return { ok: false, error: "a case keeps at most " + MAX_FOLLOWUPS + " follow-ups" };
  }
  const open = tasks.filter(function (one) { return one && one.status === "open"; });
  if (open.length >= MAX_OPEN_FOLLOWUPS) {
    return { ok: false, error: "a case keeps at most " + MAX_OPEN_FOLLOWUPS + " open follow-ups" };
  }
  if (open.some(function (one) { return String(one.title || "").toLowerCase() === title.toLowerCase(); })) {
    return { ok: false, error: "this follow-up is already open on the case" };
  }
  const at = num(now) || Date.now();
  const actor = clean(who && (who.id || who.name), 80) || "owner";
  const made = {
    id: "CT-" + String(at) + "-" + String(tasks.length + 1),
    title: title,
    dueDate: dueDate,
    status: "open",
    at: at,
    by: actor
  };
  tasks.unshift(made);
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, from: record.status, to: record.status, by: actor,
    note: "follow-up added: " + title + (dueDate ? " (due " + dueDate + ")" : "") });
  record.history = record.history.slice(0, 500);
  record.updatedAt = at;
  return { ok: true, task: made, progress: progress(record) };
}

/* A follow-up is closed once: `done` for what was done, `cancelled` for what was
   dropped, and a cancelled one says why. A follow-up that is not open is refused
   rather than closed a second time, so its first result stays the record. */
function taskClose(record, id, status, why, who, now) {
  if (!record) return { ok: false, error: "no case" };
  const wanted = clean(status, 20).toLowerCase();
  if (wanted !== "done" && wanted !== "cancelled") {
    return { ok: false, error: "a follow-up closes as done or cancelled" };
  }
  const key = clean(id, 80);
  if (!key) return { ok: false, error: "a follow-up is named by its id" };
  if (!Array.isArray(record.tasks)) record.tasks = [];
  const tasks = record.tasks;
  const found = tasks.filter(function (one) { return one && one.id === key; })[0];
  if (!found) return { ok: false, error: "unknown follow-up: " + key };
  if (found.status !== "open") {
    return { ok: false, error: "this follow-up is already " + found.status };
  }
  const reason = clean(why, 300);
  if (wanted === "cancelled" && !reason) {
    return { ok: false, error: "dropping a follow-up needs its reason" };
  }
  const at = num(now) || Date.now();
  const actor = clean(who && (who.id || who.name), 80) || "owner";
  found.status = wanted;
  found.closedAt = at;
  found.closedBy = actor;
  if (reason) found.why = reason;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, from: record.status, to: record.status, by: actor,
    note: "follow-up " + wanted + ": " + found.title + (reason ? " — " + reason : "") });
  record.history = record.history.slice(0, 500);
  record.updatedAt = at;
  return { ok: true, task: found, progress: progress(record) };
}

/* What one role may see: the buyer sees the case and its own visible offers,
   with the supplier named only as a letter; the owner sees everything. The
   buyer's copy carries where the case stands and what is being followed up on
   it, and never the account or the supplier behind a line. */
function view(record, role) {
  if (!record) return { ok: false, why: "no case" };
  const who = clean(role, 20) || "buyer";
  if (who === "manager" || who === "owner") {
    return { ok: true, full: true, record: record };
  }
  const road = progress(record);
  return {
    ok: true,
    full: false,
    record: {
      id: record.id,
      code: record.code,
      product: record.product,
      qty: record.qty,
      unit: record.unit,
      currency: record.currency,
      path: record.path,
      destination: record.destination,
      dueDate: record.dueDate,
      createdAt: record.createdAt,
      status: record.status,
      /* The archive flag is the account's own: it archived its case and reads it
         back from its own list. The person behind the row is not part of the copy. */
      archived: Boolean(record.archived),
      archivedAt: Number(record.archivedAt || 0),
      /* Where the case stands, from the record itself: the step, its number in
         the seventeen, the step after it, and the open follow-ups. */
      progress: road,
      nextStep: road.next,
      tasks: (Array.isArray(record.tasks) ? record.tasks : []).slice(0, 20).map(function (one) {
        return { id: one.id, title: one.title, dueDate: one.dueDate, status: one.status,
          at: one.at, closedAt: Number(one.closedAt || 0), why: one.why || "" };
      }),
      /* The history the buyer reads names no supplier: a supplier is "a
         supplier" there, because a history line is not a place to leak one. */
      history: (record.history || []).map(function (one) {
        return {
          at: one.at,
          to: one.to,
          by: /^supplier/i.test(String(one.by || "")) ? "a supplier" : "IRX",
          note: String(one.note || "").replace(/supplier\s+\S+/gi, "a supplier")
        };
      }),
      suppliers: (record.suppliers || []).map(function (one, index) {
        return "Supplier " + String.fromCharCode(65 + (index % 26));
      }),
      offers: (record.offers || []).map(function (one) {
        return { price: one.price, currency: one.currency, qty: one.qty,
          incoterm: one.incoterm, version: one.version };
      })
    }
  };
}

/* The case closes with its result and its reason: a case that is not delivered
   cannot be closed as delivered, and a closed case is not closed twice. */
function close(record, result, note, now) {
  if (!record) return { ok: false, error: "no case" };
  if (record.status === "closed") return { ok: false, error: "the case is already closed" };
  const outcome = clean(result, 40);
  if (["completed", "lost", "cancelled"].indexOf(outcome) === -1) {
    return { ok: false, error: "the result is one of completed, lost, cancelled" };
  }
  const why = clean(note, 300);
  if (!why) return { ok: false, error: "a closed case needs its reason" };
  if (outcome === "completed" && STEPS.indexOf(record.status) < STEPS.indexOf("delivery")) {
    return { ok: false, error: "a case is not completed before it is delivered" };
  }
  const at = num(now) || Date.now();
  record.result = { at: at, outcome: outcome, note: why };
  record.status = "closed";
  record.step = STEPS.length - 1;
  record.history.unshift({ at: at, from: record.result ? record.result.outcome : "open",
    to: "closed", by: "owner", note: why });
  return { ok: true, outcome: outcome };
}

/* A supplier is taken off a case, not out of the book and not out of its own
   history: the link is marked removed with its reason, its offers stay on the
   case as what it offered, and the case keeps the fact. Taking off a supplier
   that is not on the case is refused. */
function removeSupplier(record, supplierId, why, now) {
  if (!record) return { ok: false, error: "no case" };
  const id = clean(supplierId, 80);
  const reason = clean(why, 300);
  if (!id) return { ok: false, error: "a supplier is needed" };
  if (!reason) return { ok: false, error: "taking a supplier off the case needs its reason" };
  const found = (record.suppliers || []).filter(function (one) { return one.id === id; })[0];
  if (!found) return { ok: false, error: "this supplier is not on the case" };
  if (found.status === "removed") return { ok: false, error: "this supplier is already off the case" };
  const at = num(now) || Date.now();
  found.status = "removed";
  found.removedAt = at;
  found.removedReason = reason;
  record.history.unshift({ at: at, from: record.status, to: record.status,
    by: "owner", note: "supplier " + id + " taken off: " + reason });
  return { ok: true, offers: record.offers.filter(function (one) {
    return one.supplierId === id;
  }).length };
}

module.exports = {
  STEPS: STEPS, SIDES: SIDES, PATHS: PATHS, REQUIRED: REQUIRED,
  TASK_STATUS: TASK_STATUS,
  code: code, create: create, open: open, nextSequence: nextSequence,
  duplicate: duplicate, findDuplicate: findDuplicate, sameQty: sameQty,
  advance: advance, edit: edit,
  addSupplier: addSupplier, removeSupplier: removeSupplier, addOffer: addOffer,
  view: view, close: close,
  progress: progress, taskAdd: taskAdd, taskClose: taskClose
};
