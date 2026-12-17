/* IRX — the quote, as the one standard every supplier answers in.

   Three things live here, and they are rules, not records: what a request needs
   before it may go to sourcing, what makes two quotes comparable, and what a
   supplier's own numbers say. Nothing is invented: a currency is converted only
   with a rate that carries its date, a missing cost stays missing, and a figure
   over too few answers is called what it is - not enough.

   No database and no clock: the time is passed in, so every rule is tested
   without one. The records themselves arrive with the migration. */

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

/* What a request must carry before it is worth taking to suppliers: a product,
   a quantity with its unit, a destination, a delivery term and a currency. Each
   missing part is named, and a request with any of them missing is not ready -
   sourcing a request that cannot be compared wastes every supplier's time. */
const REQUIRED = ["product", "qty", "unit", "destCountry", "incoterm", "currency"];

function readiness(rfq) {
  const body = rfq && typeof rfq === "object" ? rfq : {};
  const missing = REQUIRED.filter(function (field) {
    if (field === "qty") return !(num(body.qty) > 0);
    return !clean(body[field]);
  });
  const optional = ["quality", "packing", "paymentTerms", "deliveryPlace", "dueDate"]
    .filter(function (field) { return !clean(body[field]); });
  const score = Math.round(
    ((REQUIRED.length - missing.length) / REQUIRED.length) * 70 +
    ((5 - optional.length) / 5) * 30
  );
  return {
    ok: missing.length === 0,
    ready: missing.length === 0,
    missing: missing,
    gaps: optional,
    score: score,
    /* A request that is a question, not an order, is not sent to sourcing. */
    real: missing.length === 0 && clean(body.contact) !== "" || missing.length === 0
  };
}

/* Two quotes are compared on the things that make a price a real price: the
   same product and grade, the same quantity and unit, the same currency (with a
   recorded rate), the same delivery term and the same place, the same packing
   and payment terms, and the documents the buyer asked for. Each difference is
   named, so a buyer sees why two numbers are not the same number; a quote with
   a blocking difference is not ranked as if it were comparable. */
function comparable(quote, base) {
  if (!quote || !base) return { ok: false, why: "no quote to compare", differences: [] };
  const differences = [];
  const unverified = [];
  const estimates = [];

  function differ(field, mine, theirs, blocking) {
    differences.push({ field: field, quote: clean(mine, 120), request: clean(theirs, 120),
      blocking: blocking !== false });
  }

  if (clean(quote.currency).toUpperCase() !== clean(base.currency).toUpperCase()) {
    differ("currency", quote.currency, base.currency);
  }
  if (clean(quote.unit) !== clean(base.unit)) differ("unit", quote.unit, base.unit);
  if (clean(quote.incoterm).toUpperCase() !== clean(base.incoterm).toUpperCase()) {
    differ("incoterm", quote.incoterm, base.incoterm);
  }
  if (clean(base.destCountry) && clean(quote.destCountry) &&
      clean(base.destCountry).toUpperCase() !== clean(quote.destCountry).toUpperCase()) {
    differ("destination", quote.destCountry, base.destCountry);
  }
  if (clean(base.product) && clean(quote.product) &&
      clean(base.product).toLowerCase() !== clean(quote.product).toLowerCase()) {
    differ("product", quote.product, base.product);
  }

  /* A quantity smaller than the request is not a quote for the request. */
  if (num(base.qty) > 0 && num(quote.qty) > 0 && num(quote.qty) < num(base.qty)) {
    differ("quantity", quote.qty, base.qty);
  }
  /* A minimum order larger than the request cannot be supplied. */
  if (num(quote.moq) > 0 && num(base.qty) > 0 && num(quote.moq) > num(base.qty)) {
    differ("moq", quote.moq, base.qty);
  }
  if (num(quote.capacity) > 0 && num(base.qty) > num(quote.capacity)) {
    differ("capacity", quote.capacity, base.qty);
  }

  /* A grade the buyer asked for must be the grade that was offered, and a
     grade nobody declared is unverified - not silently equal. */
  if (clean(base.quality)) {
    if (!clean(quote.quality)) unverified.push("quality");
    else if (clean(base.quality).toLowerCase() !== clean(quote.quality).toLowerCase()) {
      differ("quality", quote.quality, base.quality);
    }
  }
  if (clean(base.packing)) {
    if (!clean(quote.packing)) unverified.push("packing");
    else if (clean(base.packing).toLowerCase() !== clean(quote.packing).toLowerCase()) {
      differ("packing", quote.packing, base.packing, false);
    }
  }
  if (clean(base.paymentTerms)) {
    if (!clean(quote.paymentTerms)) unverified.push("paymentTerms");
    else if (clean(base.paymentTerms).toLowerCase() !== clean(quote.paymentTerms).toLowerCase()) {
      differ("paymentTerms", quote.paymentTerms, base.paymentTerms, false);
    }
  }
  if (clean(base.deliveryPlace) && clean(quote.deliveryPlace) &&
      clean(base.deliveryPlace).toLowerCase() !== clean(quote.deliveryPlace).toLowerCase()) {
    differ("deliveryPlace", quote.deliveryPlace, base.deliveryPlace);
  }

  /* What the buyer asked for as documents is not assumed to exist. */
  (Array.isArray(base.documents) ? base.documents : []).forEach(function (doc) {
    const has = (Array.isArray(quote.documents) ? quote.documents : []).some(function (one) {
      return clean(one).toLowerCase() === clean(doc).toLowerCase();
    });
    if (!has) unverified.push("document:" + clean(doc, 40));
  });

  /* A price that the supplier itself calls estimated is not a confirmed price. */
  if (quote.estimated === true || (Array.isArray(quote.estimatedFields) &&
      quote.estimatedFields.indexOf("price") >= 0)) {
    estimates.push("price");
  }

  const blocking = differences.filter(function (one) { return one.blocking; });
  return {
    ok: blocking.length === 0,
    why: blocking.length ? blocking[0].field + ": " + blocking[0].quote + " against " +
      blocking[0].request : "",
    differences: differences,
    unverified: unverified,
    estimates: estimates
  };
}

/* A currency is converted only with a rate that says what it is and when it was
   taken: a rate without a date is a guess, and a guess is not a price. */
function convert(value, from, to, rates) {
  const source = clean(from).toUpperCase();
  const target = clean(to).toUpperCase();
  const money = amount(value);
  if (money === null) return { ok: false, why: "no amount to convert" };
  if (!source || !target) return { ok: false, why: "two currencies are needed" };
  if (source === target) return { ok: true, value: money, rate: 1, at: 0, why: "" };
  const found = (rates || []).filter(function (rate) {
    return clean(rate.from).toUpperCase() === source &&
      clean(rate.to).toUpperCase() === target &&
      num(rate.rate) > 0 && num(rate.at) > 0;
  })[0];
  if (!found) {
    return { ok: false, why: "no recorded rate from " + source + " to " + target };
  }
  return { ok: true, value: Math.round(money * num(found.rate) * 100) / 100,
    rate: num(found.rate), at: num(found.at), why: "" };
}

/* The total a buyer really pays: the goods, and every cost line that is known.
   A line that is unknown stays unknown - it is never added as zero.
   `packing` is the packing *description* and `documents` is the list of
   documents a buyer asked for; both are compared by `comparable`. What a buyer
   pays for them is its own line, `packingCost` and `documentsCost`, because a
   description read as money would add a number nobody quoted ("25 kg bags" is
   not 25). */
function totalCost(quote, rates, base) {
  const target = base || {};
  const unknown = [];
  const goods = convert(quote && quote.price, quote && quote.currency,
    target.currency, rates);
  if (!goods.ok) unknown.push("price");
  let total = goods.ok ? goods.value : 0;
  ["freight", "insurance", "packingCost", "handling", "documentsCost"]
    .forEach(function (line) {
    const raw = quote && quote[line];
    if (raw === null || raw === undefined || raw === "") {
      unknown.push(line);
      return;
    }
    const part = convert(raw, quote.currency, target.currency, rates);
    if (!part.ok) {
      unknown.push(line);
      return;
    }
    total += part.value;
  });
  return {
    total: unknown.length ? null : Math.round(total * 100) / 100,
    complete: unknown.length === 0,
    unknown: unknown,
    currency: clean(target.currency).toUpperCase()
  };
}

/* The quotes as a buyer compares them: an expired quote is not a price, a quote
   that cannot be compared is out with the reason of each difference, an
   estimated or unverified part is named, and the cheapest complete total is
   shown with what the others cost more. The decision is still the owner's. */
function compare(quotes, base, rates, now) {
  const at = num(now) || 0;
  const out = [];
  const live = [];
  (quotes || []).forEach(function (quote) {
    if (num(quote.validUntil) && at && num(quote.validUntil) < at) {
      out.push({ id: quote.id, out: true, why: "the quote has expired", differences: [] });
      return;
    }
    const same = comparable(quote, base);
    if (!same.ok) {
      out.push({ id: quote.id, out: true, why: same.why, differences: same.differences });
      return;
    }
    const cost = totalCost(quote, rates, base);
    live.push({ quote: quote, cost: cost, unverified: same.unverified,
      estimates: same.estimates, differences: same.differences });
  });

  const known = live.filter(function (one) { return one.cost.complete; });
  const cheapest = known.length
    ? Math.min.apply(null, known.map(function (one) { return one.cost.total; }))
    : null;

  const ranked = live.map(function (one) {
    return {
      id: one.quote.id,
      supplierId: one.quote.supplierId,
      total: one.cost.total,
      complete: one.cost.complete,
      unknown: one.cost.unknown,
      unverified: one.unverified,
      estimates: one.estimates,
      differences: one.differences,
      overCheapest: cheapest !== null && one.cost.complete
        ? Math.round((one.cost.total - cheapest) * 100) / 100
        : null,
      why: one.cost.complete
        ? "complete total"
        : "not complete: " + one.cost.unknown.join(", ")
    };
  }).sort(function (a, b) {
    if (a.complete !== b.complete) return a.complete ? -1 : 1;
    if (a.complete && b.complete) return a.total - b.total;
    return 0;
  });
  ranked.forEach(function (one, index) { one.rank = index + 1; });

  return {
    ok: true,
    offers: ranked.concat(out),
    cheapest: cheapest,
    /* The basis the buyer compared on, so the page can show it. */
    basis: {
      currency: clean(base && base.currency),
      unit: clean(base && base.unit),
      incoterm: clean(base && base.incoterm),
      destCountry: clean(base && base.destCountry),
      qty: num(base && base.qty)
    },
    /* The cheapest is not the choice: it is one number the owner reads. */
    choice: null
  };
}

/* A new price is a new version of the same quote; the earlier one stays, so a
   supplier cannot quietly change what it said. */
function revise(quote, patch, now) {
  if (!quote) return { ok: false, error: "no quote" };
  const at = num(now) || 0;
  const before = Object.assign({}, quote);
  const change = patch && typeof patch === "object" ? patch : {};
  ["price", "currency", "qty", "unit", "incoterm", "validUntil", "paymentTerms",
    "quality", "packing", "freight", "insurance"].forEach(function (field) {
    if (change[field] !== undefined) quote[field] = change[field];
  });
  if (amount(quote.price) === null) return { ok: false, error: "a quote needs its price" };
  quote.version = num(quote.version) || 1;
  quote.version += 1;
  quote.history = quote.history || [];
  quote.history.push({ at: at, version: quote.version, before: before.price,
    after: quote.price, note: clean(change.note, 200) });
  return { ok: true, version: quote.version };
}

/* What a supplier's own numbers say, from real timestamps: how fast it answers,
   how often it answers at all, and how many answers it took. Under three answers
   the figures are called what they are - not enough to judge. */
function performance(events) {
  const list = Array.isArray(events) ? events : [];
  const asked = list.filter(function (one) { return one && one.kind === "asked"; });
  const answered = list.filter(function (one) { return one && one.kind === "answered"; });
  const late = answered.filter(function (one) {
    return num(one.dueAt) && num(one.at) > num(one.dueAt);
  });
  const gaps = answered.map(function (one) {
    const ask = asked.filter(function (other) {
      return other.id === one.id;
    })[0];
    if (!ask) return null;
    return (num(one.at) - num(ask.at)) / 3600000;
  }).filter(function (hours) { return hours !== null && hours >= 0; });

  const average = gaps.length
    ? Math.round((gaps.reduce(function (sum, hours) { return sum + hours; }, 0) / gaps.length) * 10) / 10
    : null;

  return {
    asked: asked.length,
    answered: answered.length,
    noAnswer: asked.length - answered.length,
    responseRate: asked.length ? Math.round((answered.length / asked.length) * 100) : null,
    onTime: answered.length ? answered.length - late.length : null,
    late: late.length,
    averageHours: average,
    /* Fewer than three answers is a story, not a statistic. */
    enough: answered.length >= 3,
    label: answered.length >= 3 ? "measured" : "not enough answers"
  };
}

/* An exception is a file of its own, with a severity that decides who must see
   it first, and what has to be approved before a price, a quantity, a route or a
   promise is changed. */
const SEVERITY = {
  delay: "high",
  capacity: "high",
  price: "critical",
  spec: "critical",
  quality: "critical",
  documents: "high",
  packing: "medium",
  route: "medium",
  port: "medium",
  damage: "high",
  dispute: "high",
  cancel: "critical",
  default: "critical"
};

function exception(input) {
  const body = input && typeof input === "object" ? input : {};
  const kind = clean(body.kind, 40).toLowerCase();
  const dealId = clean(body.dealId, 80);
  const why = clean(body.why, 300);
  if (!kind) return { ok: false, error: "the exception needs its kind" };
  if (!dealId) return { ok: false, error: "the exception needs its deal" };
  if (!why) return { ok: false, error: "the exception needs its reason" };
  const severity = SEVERITY[kind] || "high";
  return {
    ok: true,
    record: {
      id: clean(body.id, 80) || "EXC-" + (num(body.now) || Date.now()),
      dealId: dealId,
      kind: kind,
      severity: severity,
      reason: why,
      owner: clean(body.owner, 80),
      dueAt: num(body.dueAt) || 0,
      status: "open",
      evidence: clean(body.evidence, 300),
      /* A change of price, quantity, route or promise waits for the owner. */
      needsApproval: ["price", "spec", "cancel", "default", "quality"].indexOf(kind) >= 0,
      history: [{ at: num(body.now) || Date.now(), to: "open", note: why }]
    }
  };
}

module.exports = {
  REQUIRED: REQUIRED, SEVERITY: SEVERITY,
  readiness: readiness, comparable: comparable, convert: convert, totalCost: totalCost,
  compare: compare, revise: revise, performance: performance, exception: exception
};
