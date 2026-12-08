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
const STEPS = ["received", "buyer_check", "validated", "sourcing", "supplier_check",
  "quotes", "offer_prepared", "negotiating", "agreed", "risk_documents", "contract",
  "inspection", "logistics", "delivery", "result", "commission", "closed"];

/* The side states a case can wait in, and each one needs its reason. */
const SIDES = ["on_hold", "cancelled", "lost", "disputed"];

const REQUIRED = ["buyerId", "product", "qty", "unit", "currency"];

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
  const n = num(seq) || 0;
  if (n <= 0) return "";
  return "IRX-REQ-" + String(n).padStart(6, "0");
}

function create(input, seq, now) {
  const body = input && typeof input === "object" ? input : {};
  const missing = REQUIRED.filter(function (field) {
    if (field === "qty") return !(num(body.qty) > 0);
    return !clean(body[field]);
  });
  if (missing.length) return { ok: false, error: "missing: " + missing.join(", ") };

  const number = code(seq);
  if (!number) return { ok: false, error: "a case needs its number from the sequence" };

  const at = num(now) || Date.now();
  return {
    ok: true,
    record: {
      id: clean(body.id, 80) || number,
      code: number,
      buyerId: clean(body.buyerId, 80),
      product: clean(body.product, 120),
      qty: num(body.qty),
      unit: clean(body.unit, 20),
      quality: clean(body.quality, 120),
      packing: clean(body.packing, 120),
      currency: clean(body.currency, 8).toUpperCase(),
      origin: clean(body.origin, 80),
      destination: clean(body.destination, 80),
      incoterm: clean(body.incoterm, 20).toUpperCase(),
      deliveryPlace: clean(body.deliveryPlace, 80),
      dueDate: clean(body.dueDate, 40),
      paymentTerms: clean(body.paymentTerms, 120),
      documents: (Array.isArray(body.documents) ? body.documents : [])
        .map(function (one) { return clean(one, 60); }).filter(Boolean),
      source: clean(body.source, 40) || "website",
      status: "received",
      step: 0,
      owner: clean(body.owner, 80) || "owner",
      suppliers: [],
      offers: [],
      tasks: [],
      events: [],
      history: [{ at: at, from: "", to: "received", by: clean(body.owner, 80) || "owner",
        note: "the case was opened" }],
      createdAt: at
    }
  };
}

/* The same request twice is one case: the same buyer, product and quantity
   inside a week is the case already here, not a second one. */
function duplicate(list, input, now) {
  const body = input && typeof input === "object" ? input : {};
  const at = num(now) || 0;
  const buyerId = clean(body.buyerId, 80);
  const product = clean(body.product, 120).toLowerCase();
  const qty = num(body.qty);
  if (!buyerId || !product || !qty) return null;
  return (Array.isArray(list) ? list : []).filter(function (one) {
    if (!one || one.status === "cancelled") return false;
    if (clean(one.buyerId, 80) !== buyerId) return false;
    if (clean(one.product, 120).toLowerCase() !== product) return false;
    if (num(one.qty) !== qty) return false;
    if (!at) return true;
    return at - num(one.createdAt) < 7 * 24 * 3600 * 1000;
  })[0] || null;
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
    note: clean(body.note, 300)
  };
  record.offers.push(made);
  found.offers += 1;
  record.history.unshift({ at: at, from: record.status, to: record.status,
    by: "supplier " + supplierId, note: "offer v" + version + ": " + made.price + " " + made.currency });
  return { ok: true, offer: made };
}

/* What one role may see: the buyer sees the case and its own visible offers,
   with the supplier named only as a letter; the owner sees everything. */
function view(record, role) {
  if (!record) return { ok: false, why: "no case" };
  const who = clean(role, 20) || "buyer";
  if (who === "manager" || who === "owner") {
    return { ok: true, full: true, record: record };
  }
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
      destination: record.destination,
      incoterm: record.incoterm,
      status: record.status,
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
  STEPS: STEPS, SIDES: SIDES, REQUIRED: REQUIRED,
  code: code, create: create, duplicate: duplicate, advance: advance,
  addSupplier: addSupplier, removeSupplier: removeSupplier, addOffer: addOffer,
  view: view, close: close
};
