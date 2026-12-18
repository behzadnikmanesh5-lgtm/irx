/* IRX — the money engine: currencies, rates, the cost of a deal, and the three
   price states. Pure rules and nothing else: no database, no clock (the time is
   passed in), no network, so every number can be computed again and checked.

   Two rules never bend:

   - Nothing is computed in floating point. An amount is an integer in the
     currency's own minor unit (cents, fils, rial), a rate is an integer scaled by
     10^10, and every division rounds once, by one rule, at the end.
   - A number that is not known is not zero. An expired rate, an unknown currency
     or a line that cannot be converted leaves the total **without a number** and
     names what is missing; a total is never made up from missing parts.

   The deal's money has three states, and they are separate: what is estimated,
   what is verified against a document, and the final commercial offer that may be
   given to the buyer — the last one only from verified lines, with its own
   version, currency, delivery term and validity. */

/* The ISO currencies this engine knows, with the number of decimals each one is
   written in. Adding a currency is one line here — the list is the durable one,
   and `register` below is for a currency a caller brings. */
const CURRENCIES = {
  USD: 2, EUR: 2, GBP: 2, CHF: 2, CAD: 2, AUD: 2, NZD: 2, SEK: 2, NOK: 2, DKK: 2,
  PLN: 2, CZK: 2, HUF: 2, RON: 2, BGN: 2, ISK: 0, TRY: 2, RUB: 2, GEL: 2, AZN: 2,
  AMD: 2, KZT: 2, UZS: 2, TMT: 2, AED: 2, SAR: 2, QAR: 2, KWD: 3, BHD: 3, OMR: 3,
  JOD: 3, IQD: 3, LYD: 3, TND: 3, IRR: 0, AFN: 2, PKR: 2, INR: 2, BDT: 2, LKR: 2,
  NPR: 2, CNY: 2, JPY: 0, KRW: 0, HKD: 2, SGD: 2, MYR: 2, THB: 2, IDR: 2, VND: 0,
  PHP: 2, TWD: 2, MNT: 2, EGP: 2, ZAR: 2, NGN: 2, KES: 2, ETB: 2, GHS: 2,
  MAD: 2, DZD: 2, XOF: 0, XAF: 0, BRL: 2, MXN: 2, ARS: 2, CLP: 0, COP: 2, PEN: 2,
  UYU: 2, ILS: 2, LBP: 2, SYP: 2, YER: 0
};

/* A rate is written with up to ten decimals; the product of a rate and an amount
   is one division, rounded once. */
const RATE_SCALE = 10000000000n;

/* The kinds of rate, and what each one is: a market screen, a bank's board, an
   agreed rate, a contract's rate, or one the owner typed. */
const RATE_KINDS = ["market", "bank", "agreed", "contract", "manual"];

/* How a line is calculated. A basis outside this list is refused, so a page cannot
   invent a seventh arithmetic. */
const BASES = ["fixed", "per_unit", "per_weight", "per_volume", "per_day",
  "per_hour", "percent", "per_km"];

/* The states of a cost line and of a price. */
const LINE_STATUSES = ["estimated", "verified", "rejected", "expired", "removed"];

/* The categories the owner starts from; a category of its own is allowed, and it is
   then that category's own name. */
const CATEGORIES = ["goods", "packing", "handling", "loading", "freight", "forwarding",
  "insurance", "inspection", "customs", "duty", "tax", "documents", "storage",
  "agent", "mission", "banking", "fx", "commission", "other"];

const INCOTERMS = ["EXW", "FCA", "FAS", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP",
  "DPU", "DDP"];

/* The port costs an incoterm already covers, so a line for one of them beside a
   price on that basis is not added a second time. This is the one place that
   knowledge lives. */
const INCLUDED_BY = {
  EXW: [],
  FCA: ["loading"],
  FAS: ["loading"],
  FOB: ["loading"],
  CFR: ["loading", "freight"],
  CIF: ["loading", "freight", "insurance"],
  CPT: ["loading", "freight"],
  CIP: ["loading", "freight", "insurance"],
  DAP: ["loading", "freight", "insurance"],
  DPU: ["loading", "freight", "insurance"],
  DDP: ["loading", "freight", "insurance", "customs", "duty", "tax"]
};

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function currency(code) {
  const key = clean(code, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(key)) return null;
  if (!Object.prototype.hasOwnProperty.call(CURRENCIES, key)) return null;
  return { code: key, exponent: CURRENCIES[key] };
}

/* A currency a caller brings: three letters and 0 to 4 decimals. It joins the list
   for this process only; the durable list is the table above. */
function register(code, exponent) {
  const key = clean(code, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(key)) return { ok: false, error: "a currency code is three letters" };
  const places = Number(exponent);
  if (!Number.isInteger(places) || places < 0 || places > 4) {
    return { ok: false, error: "the decimals of a currency are 0 to 4" };
  }
  if (Object.prototype.hasOwnProperty.call(CURRENCIES, key)) {
    return { ok: true, added: false, currency: currency(key) };
  }
  CURRENCIES[key] = places;
  return { ok: true, added: true, currency: currency(key) };
}

function codes() {
  return Object.keys(CURRENCIES).sort();
}

function units(exponent) {
  return 10n ** BigInt(exponent);
}

/* An amount as text ("1,234.5", "20") becomes the integer of its minor unit, or the
   reason it cannot: a third decimal on a currency of two is refused, not rounded
   away silently, because the caller wrote a number this currency cannot hold. */
function parse(text, exponent) {
  const value = String(text === null || text === undefined ? "" : text)
    .replace(/[\s,]/g, "").replace(/^\u2212/, "-");
  if (!/^-?\d+(\.\d+)?$/.test(value)) return { ok: false, error: "not an amount: " + clean(text, 40) };
  const negative = value.charAt(0) === "-";
  const body = negative ? value.slice(1) : value;
  const parts = body.split(".");
  const whole = parts[0] || "0";
  const fraction = parts[1] || "";
  if (fraction.length > exponent) {
    return { ok: false,
      error: "this currency has " + exponent + " decimals; " + clean(text, 40) + " has more" };
  }
  const digits = whole + fraction + "0".repeat(exponent - fraction.length);
  const minor = BigInt(digits);
  return { ok: true, minor: negative ? -minor : minor, exponent: exponent };
}

/* A minor-unit integer back to text, with the currency's decimals. */
function show(minor, exponent) {
  const negative = minor < 0n;
  const body = (negative ? -minor : minor).toString().padStart(exponent + 1, "0");
  const whole = body.slice(0, body.length - exponent);
  const fraction = exponent ? "." + body.slice(body.length - exponent) : "";
  return (negative ? "-" : "") + whole + fraction;
}

/* One division, rounded once: half away from zero by default. "floor" and "up" are
   offered for a rule that has to be the cautious one. */
function divRound(numerator, denominator, mode) {
  if (denominator === 0n) return null;
  const negative = (numerator < 0n) !== (denominator < 0n);
  const top = numerator < 0n ? -numerator : numerator;
  const bottom = denominator < 0n ? -denominator : denominator;
  const whole = top / bottom;
  const rest = top % bottom;
  if (rest === 0n) return negative ? -whole : whole;
  let rounded = whole;
  if (mode === "floor") rounded = whole;
  else if (mode === "up") rounded = whole + 1n;
  else if (rest * 2n >= bottom) rounded = whole + 1n;
  return negative ? -rounded : rounded;
}

/* A rate as text becomes an integer scaled by 10^10, or the reason it cannot. */
function rateValue(text) {
  const value = String(text === null || text === undefined ? "" : text)
    .replace(/[\s,]/g, "").replace(/^\u2212/, "-");
  if (!/^\d+(\.\d+)?$/.test(value)) return { ok: false, error: "not a rate: " + clean(text, 30) };
  const parts = value.split(".");
  const fraction = parts[1] || "";
  if (fraction.length > 10) return { ok: false, error: "a rate has at most ten decimals" };
  const scaled = BigInt(parts[0] + fraction + "0".repeat(10 - fraction.length));
  if (scaled <= 0n) return { ok: false, error: "a rate is more than zero" };
  return { ok: true, value: scaled };
}

/* A rate this process may use at this moment: recorded before the moment it is
   used, and not past its own expiry. */
function usable(rate, at) {
  const value = rateValue(rate && rate.rate);
  if (!value.ok) return { ok: false, why: "the rate is not a number" };
  const moment = Number(at) || 0;
  const recorded = Number(rate && rate.at) || 0;
  const expires = Number(rate && rate.expires) || 0;
  if (!recorded || recorded > moment) return { ok: false, why: "the rate was recorded after this moment" };
  if (expires && expires < moment) return { ok: false, why: "the rate has expired", expired: true };
  return { ok: true, scaled: value.value };
}

function findRate(rates, from, to, at) {
  const list = Array.isArray(rates) ? rates : [];
  for (let i = 0; i < list.length; i += 1) {
    const one = list[i] || {};
    if (clean(one.from, 3).toUpperCase() !== from) continue;
    if (clean(one.to, 3).toUpperCase() !== to) continue;
    const check = usable(one, at);
    /* The first usable rate in the list is the one used: the list is kept newest
       first, so the latest rate that was in force at that moment decides, and the
       same list always gives the same answer. */
    if (check.ok) return { ok: true, rate: one, scaled: check.scaled };
  }
  return { ok: false, why: "no usable rate from " + from + " to " + to };
}

/* A conversion: the same currency, a direct rate, or two legs through one pivot.
   The path is part of the answer, so a number can be rebuilt from the record; a
   missing or expired rate is named, never replaced by one. */
function convert(amount, from, to, rates, at, mode) {
  const source = currency(from);
  const target = currency(to);
  if (!source) return { ok: false, why: "unknown currency: " + clean(from, 3) };
  if (!target) return { ok: false, why: "unknown currency: " + clean(to, 3) };
  const parsed = parse(amount, source.exponent);
  if (!parsed.ok) return { ok: false, why: parsed.error };
  return convertMinor(parsed.minor, source, target, rates, at, mode);
}

function convertMinor(minor, source, target, rates, at, mode) {
  if (source.code === target.code) {
    return { ok: true, minor: minor, value: show(minor, target.exponent), path: [],
      rate: "1", exponent: target.exponent };
  }
  const direct = findRate(rates, source.code, target.code, at);
  if (direct.ok) {
    const out = shift(minor, source.exponent, target.exponent, direct.scaled, mode);
    if (out === null) return { ok: false, why: "the conversion overflowed" };
    return { ok: true, minor: out, value: show(out, target.exponent),
      path: [{ from: source.code, to: target.code, rate: clean(direct.rate.rate, 30),
        kind: clean(direct.rate.kind, 20), at: Number(direct.rate.at) || 0,
        expires: Number(direct.rate.expires) || 0, source: clean(direct.rate.source, 120) }],
      rate: clean(direct.rate.rate, 30), exponent: target.exponent };
  }
  /* Two legs: from → pivot → to. The pivot is the first currency in the list that
     has both rates usable at this moment, so the same list always gives the same
     answer and the same path. */
  const found = codes();
  for (let i = 0; i < found.length; i += 1) {
    const pivot = found[i];
    if (pivot === source.code || pivot === target.code) continue;
    const middle = currency(pivot);
    const one = findRate(rates, source.code, pivot, at);
    if (!one.ok) continue;
    const two = findRate(rates, pivot, target.code, at);
    if (!two.ok) continue;
    const step = shift(minor, source.exponent, middle.exponent, one.scaled, mode);
    if (step === null) continue;
    const out = shift(step, middle.exponent, target.exponent, two.scaled, mode);
    if (out === null) continue;
    return { ok: true, minor: out, value: show(out, target.exponent),
      path: [{ from: source.code, to: pivot, rate: clean(one.rate.rate, 30),
        kind: clean(one.rate.kind, 20), at: Number(one.rate.at) || 0,
        expires: Number(one.rate.expires) || 0, source: clean(one.rate.source, 120) },
        { from: pivot, to: target.code, rate: clean(two.rate.rate, 30),
          kind: clean(two.rate.kind, 20), at: Number(two.rate.at) || 0,
          expires: Number(two.rate.expires) || 0, source: clean(two.rate.source, 120) }],
      rate: clean((Number(one.rate.rate) * Number(two.rate.rate)).toFixed(10), 30),
      exponent: target.exponent };
  }
  return { ok: false, why: "no usable rate from " + source.code + " to " + target.code +
    (direct.expired === true ? " (the rate has expired)" : "") };
}

/* An amount of one currency's minor unit into another's: one multiplication, one
   shift for the two decimals' difference, one rounding. */
function shift(minor, exponentFrom, exponentTo, scaledRate, mode) {
  let numerator = minor * scaledRate;
  let denominator = RATE_SCALE;
  if (exponentTo >= exponentFrom) {
    numerator *= units(exponentTo - exponentFrom);
  } else {
    denominator *= units(exponentFrom - exponentTo);
  }
  const out = divRound(numerator, denominator, mode || "half");
  if (out === null) return null;
  /* A number too large for a deal is a mistake in the input, not a price: a hundred
     trillion of any currency is refused rather than shown. */
  if (out > 10n ** 24n || out < -(10n ** 24n)) return null;
  return out;
}

/* The quantity of a line, as a number with up to three decimals, times 1000, so a
   weight of 12.5 t is 12500 and a count of 40 is 40000: an integer, so the line's
   cost is one multiplication and one division. */
function quantity(text) {
  const value = String(text === null || text === undefined ? "" : text)
    .replace(/[\s,]/g, "").replace(/^\u2212/, "-");
  if (!/^\d+(\.\d{1,3})?$/.test(value)) return { ok: false, why: "not a quantity: " + clean(text, 30) };
  const parts = value.split(".");
  const fraction = (parts[1] || "") + "000";
  return { ok: true, scaled: BigInt(parts[0] + fraction.slice(0, 3)) };
}

/* What one line costs in its own currency: the basis decides the arithmetic, and a
   line that cannot be computed says why instead of costing zero. */
function lineCost(line, context) {
  const body = line && typeof line === "object" ? line : {};
  const money = currency(body.currency);
  if (!money) return { ok: false, why: "unknown currency: " + clean(body.currency, 3) };
  const basis = clean(body.basis, 20) || "fixed";
  if (BASES.indexOf(basis) === -1) return { ok: false, why: "unknown basis: " + basis };
  const amount = parse(body.amount, money.exponent);
  if (!amount.ok) return { ok: false, why: amount.error };

  if (basis === "fixed") {
    return { ok: true, minor: amount.minor, currency: money.code, exponent: money.exponent };
  }

  if (basis === "percent") {
    /* A percentage is taken from the goods' own value (or from one named line), and
       that value is converted into this line's currency first: a percentage of a
       number in another currency is a number nobody wrote down. */
    const reference = percentReference(body, context);
    if (!reference.ok) return reference;
    const value = convertMinor(reference.minor, reference.money, money,
      (context && context.rates) || [], (context && context.at) || 0);
    if (!value.ok) return { ok: false, why: value.why };
    const numerator = value.minor * amount.minor;
    const out = divRound(numerator, 100n * units(money.exponent), "half");
    if (out === null) return { ok: false, why: "the percentage overflowed" };
    return { ok: true, minor: out, currency: money.code, exponent: money.exponent,
      from: show(value.minor, money.exponent) };
  }

  const qty = quantity(body.quantity);
  if (!qty.ok) return { ok: false, why: qty.why };
  const product = amount.minor * qty.scaled;
  const out = divRound(product, 1000n, "half");
  if (out === null) return { ok: false, why: "the line overflowed" };
  return { ok: true, minor: out, currency: money.code, exponent: money.exponent,
    quantity: show(qty.scaled, 3) };
}

function percentReference(line, context) {
  const of = clean(line && line.percentOf, 40);
  const file = (context && context.file) || {};
  if (of && of.indexOf("line:") === 0) {
    const id = of.slice(5);
    const found = (file.lines || []).filter(function (one) { return one.id === id; })[0];
    if (!found) return { ok: false, why: "a percentage of a line that is not here: " + id };
    const money = currency(found.currency);
    if (!money) return { ok: false, why: "unknown currency on " + id };
    const cost = lineCost(found, Object.assign({}, context, { file: file }));
    if (!cost.ok) return cost;
    return { ok: true, minor: cost.minor, money: money };
  }
  const goods = file.goods || {};
  const money = currency(goods.currency);
  if (!money) return { ok: false, why: "unknown currency of the goods" };
  const value = parse(goods.price, money.exponent);
  if (!value.ok) return { ok: false, why: value.error };
  return { ok: true, minor: value.minor, money: money };
}

/* What a category is already covered by: the incoterm of the price, and the lines
   that say they include it. A cost that is already inside the price is not added a
   second time — it is shown as included, with the line that covers it. */
function covered(file) {
  const map = {};
  const offer = (file && file.offer) || {};
  const incoterm = clean(offer.incoterm, 12).toUpperCase();
  (INCLUDED_BY[incoterm] || []).forEach(function (category) {
    map[category] = { by: "incoterm " + incoterm };
  });
  (file && file.lines || []).forEach(function (line) {
    (Array.isArray(line.includes) ? line.includes : []).forEach(function (category) {
      const key = clean(category, 40);
      if (!key) return;
      map[key] = { by: "line " + (line.id || "") };
    });
  });
  return map;
}

/* The cost of one deal: each line in the deal's base currency, the categories that
   are already inside the price kept apart, the commission shown on its own, and a
   total only when every part of it is known. */
function totals(file, context) {
  const body = file && typeof file === "object" ? file : {};
  const base = currency(body.baseCurrency);
  if (!base) return { ok: false, why: "unknown base currency: " + clean(body.baseCurrency, 3) };
  const rates = (context && context.rates) || [];
  const at = (context && context.at) || 0;
  const covered_by = covered(body);
  const goods = body.goods && typeof body.goods === "object" ? body.goods : {};
  const goodsMoney = currency(goods.currency);
  const rows = [];
  const unknown = [];
  const excluded = [];

  /* The goods themselves are the first line, so the purchase value is never a
     number outside the table. */
  if (goodsMoney) {
    const value = parse(goods.price, goodsMoney.exponent);
    if (value.ok) {
      const one = wrap("goods", "The goods themselves", value.minor, goodsMoney, rates, at, base);
      if (one.ok) rows.push(one.row); else unknown.push({ id: "goods", why: one.why });
    } else {
      unknown.push({ id: "goods", why: value.error });
    }
  } else if (goods.price !== undefined && clean(goods.price) !== "") {
    unknown.push({ id: "goods", why: "unknown currency of the goods" });
  }

  (body.lines || []).forEach(function (line) {
    const one = line || {};
    const status = clean(one.status, 20) || "estimated";
    if (["rejected", "removed", "expired"].indexOf(status) !== -1) {
      excluded.push({ id: clean(one.id, 60), why: status });
      return;
    }
    const category = clean(one.category, 40) || "other";
    const cost = lineCost(one, Object.assign({}, context, { file: body }));
    if (!cost.ok) {
      unknown.push({ id: clean(one.id, 60) || category, why: cost.why });
      return;
    }
    const money = currency(cost.currency);
    const inBase = convertMinor(cost.minor, money, base, rates, at);
    if (!inBase.ok) {
      unknown.push({ id: clean(one.id, 60) || category, why: inBase.why });
      return;
    }
    const isCovered = covered_by[category];
    rows.push({
      id: clean(one.id, 60), category: category,
      description: clean(one.description, 160), provider: clean(one.provider, 120),
      country: clean(one.country, 60), status: status,
      /* The service request this line came from, when it came from one. */
      serviceId: clean(one.serviceId, 80),
      currency: money.code, value: show(cost.minor, money.exponent),
      baseValue: inBase.value,
      rate: inBase.rate, path: inBase.path,
      included: Boolean(isCovered), includedBy: isCovered ? isCovered.by : "",
      verified: status === "verified"
    });
  });

  /* A total is the sum of what is known, in one integer per line: no floating
     point, and a total of a missing part has no number at all. What a page reads
     is the text of the amount; the integer stays inside this engine, so no BigInt
     reaches a JSON answer. */
  const sums = { estimated: 0n, verified: 0n, commission: 0n };
  rows.forEach(function (row) {
    if (row.included) return;
    const value = parse(row.baseValue, base.exponent);
    if (!value.ok) return;
    if (row.category === "commission") sums.commission += value.minor;
    sums.estimated += value.minor;
    if (row.verified) sums.verified += value.minor;
  });
  const complete = unknown.length === 0 && rows.length > 0;
  const qty = quantity(goods.qty);
  const perUnit = complete && qty.ok && qty.scaled > 0n
    ? divRound(sums.verified * 1000n, qty.scaled, "half") : null;

  return {
    ok: true,
    base: base.code,
    rows: rows,
    unknown: unknown,
    excluded: excluded,
    /* Every line, including the ones already inside the price, so the page shows why
       a category is not in the total. */
    included: rows.filter(function (row) { return row.included; }).map(function (row) {
      return { id: row.id, category: row.category, by: row.includedBy };
    }),
    estimated: { value: show(sums.estimated, base.exponent), complete: complete },
    verified: { value: show(sums.verified, base.exponent), complete: complete },
    commission: { value: show(sums.commission, base.exponent) },
    perUnit: perUnit === null ? null
      : { value: show(perUnit, base.exponent), unit: clean(goods.unit, 20) },
    goods: goodsMoney ? { currency: goodsMoney.code, price: clean(goods.price, 30),
      qty: clean(goods.qty, 30), unit: clean(goods.unit, 20) } : null,
    /* What the buyer may not see is not in this answer: margin comes from
       `marginOf`, and only a caller with that right is given it. */
    at: Number(at) || 0
  };
}

function wrap(id, description, minor, money, rates, at, base) {
  const inBase = convertMinor(minor, money, base, rates, at);
  if (!inBase.ok) return { ok: false, why: inBase.why };
  return { ok: true, row: {
    id: id, category: "goods", description: description, provider: "", country: "",
    status: "verified", currency: money.code, value: show(minor, money.exponent),
    baseValue: inBase.value, rate: inBase.rate, path: inBase.path,
    included: false, includedBy: "", verified: true
  } };
}

/* The margin: what the offer brings above the cost and the commission. It is the one
   number a role without `margin:read` never receives, and it is computed here so a
   page cannot compute its own. */
function marginOf(offer, cost, commission) {
  const money = currency(offer && offer.currency);
  if (!money) return { ok: false, why: "unknown currency of the offer" };
  const price = parse(offer && offer.price, money.exponent);
  if (!price.ok) return { ok: false, why: price.error };
  const build = (cost || 0n) + (commission || 0n);
  if (price.minor < build) {
    return { ok: false, why: "the price is below the verified cost and the commission",
      below: true };
  }
  return { ok: true, price: price.minor, build: build,
    margin: price.minor - build,
    value: show(price.minor - build, money.exponent) };
}

/* The final commercial offer: the last state of the money. Only verified lines may
   enter it, in the currency the buyer is quoted, with its delivery term, its
   validity and its own version — and a price below the verified cost is refused. */
function finalOffer(file, input, context) {
  const body = input && typeof input === "object" ? input : {};
  /* The delivery term of the offer decides what the price already covers, so the
     totals are computed on that term: a freight line inside a CIF price is not
     added a second time beside it. */
  const incoterm = clean(body.incoterm, 12).toUpperCase() ||
    clean(file && file.offer && file.offer.incoterm, 12).toUpperCase();
  if (INCOTERMS.indexOf(incoterm) === -1) {
    return { ok: false, why: "an unknown delivery term: " + clean(body.incoterm, 12) };
  }
  const onTerm = Object.assign({}, file, {
    offer: Object.assign({}, (file && file.offer) || {}, { incoterm: incoterm })
  });
  const sum = totals(onTerm, context);
  if (!sum.ok) return sum;
  if (!sum.rows.length) return { ok: false, why: "a price is made from lines and there are none" };
  if (sum.unknown.length) {
    return { ok: false, why: "these parts are not known: " +
      sum.unknown.map(function (one) { return one.id + " (" + one.why + ")"; }).join(", "),
      unknown: sum.unknown };
  }
  const estimated = sum.rows.filter(function (row) { return !row.verified; });
  if (estimated.length) {
    return { ok: false, why: "a final offer is not made on an estimated line: " +
      estimated.map(function (row) { return row.id; }).join(", "),
      estimated: estimated.map(function (row) { return row.id; }) };
  }
  const target = currency(body.currency || (file && file.baseCurrency));
  if (!target) return { ok: false, why: "unknown currency of the offer: " + clean(body.currency, 3) };
  const base = currency(file && file.baseCurrency);
  /* The cost and the commission are converted into the offer's currency by the
     same rule: the same currency is not converted, and a currency with no usable
     rate is refused rather than copied. The totals are read back as integers, so
     this engine never sends a BigInt to a page. */
  const verifiedMinor = parse(sum.verified.value, base.exponent);
  const commissionMinorInBase = parse(sum.commission.value, base.exponent);
  if (!verifiedMinor.ok || !commissionMinorInBase.ok) {
    return { ok: false, why: "the totals could not be read" };
  }
  /* `verified` deliberately includes commission for the totals page. A final
     offer separates it from operating costs and adds it exactly once. */
  const costsMinorInBase = verifiedMinor.minor - commissionMinorInBase.minor;
  let costsMinor = costsMinorInBase;
  let commissionMinor = commissionMinorInBase.minor;
  let costConversion = { path: [] };
  let commissionConversion = { path: [] };
  if (base.code !== target.code) {
    const one = convertMinor(costsMinorInBase, base, target,
      (context && context.rates) || [], (context && context.at) || 0);
    if (!one.ok) return { ok: false, why: one.why };
    costsMinor = one.minor;
    costConversion = one;
    const two = convertMinor(commissionMinorInBase.minor, base, target,
      (context && context.rates) || [], (context && context.at) || 0);
    if (!two.ok) return { ok: false, why: two.why };
    commissionMinor = two.minor;
    commissionConversion = two;
  }
  const validUntil = clean(body.validUntil, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    return { ok: false, why: "the validity is a date: YYYY-MM-DD" };
  }
  const price = marginOf({ currency: target.code, price: body.price }, costsMinor, commissionMinor);
  if (!price.ok) return price;
  const version = (Array.isArray(file && file.versions) ? file.versions.length : 0) + 1;
  return {
    ok: true,
    offer: {
      version: version,
      currency: target.code,
      incoterm: incoterm,
      validUntil: validUntil,
      cost: show(costsMinor, target.exponent),
      commission: show(commissionMinor, target.exponent),
      build: show(costsMinor + commissionMinor, target.exponent),
      price: show(price.price, target.exponent),
      margin: show(price.margin, target.exponent),
      perUnit: sum.perUnit ? sum.perUnit.value : "",
      base: base.code,
      calculationVersion: 2,
      costBasis: sum.rows.map(function (row) {
        return { id: row.id, category: row.category, currency: row.currency,
          value: row.value, baseValue: row.baseValue, rate: row.rate, path: row.path,
          included: row.included, includedBy: row.includedBy, verified: row.verified };
      }),
      conversion: { cost: costConversion.path, commission: commissionConversion.path },
      at: Number((context && context.at) || 0)
    }
  };
}

/* A scenario: the same file with one line changed, computed beside the official
   one. It returns both totals and the difference, and it writes nothing — the
   official numbers cannot be moved by a question. */
function scenario(file, changes, context) {
  const body = file && typeof file === "object" ? file : {};
  const list = (body.lines || []).map(function (line) { return Object.assign({}, line); });
  const wanted = Array.isArray(changes) ? changes : [];
  if (!wanted.length) return { ok: false, why: "a scenario is a change or two" };
  for (const change of wanted) {
    const id = clean(change && change.lineId, 60);
    const at = list.findIndex(function (one) { return one.id === id; });
    if (at < 0) return { ok: false, why: "unknown line: " + id };
    list[at] = Object.assign({}, list[at], change.patch || {});
  }
  const official = totals(body, context);
  if (!official.ok) return official;
  const changed = totals(Object.assign({}, body, { lines: list }), context);
  if (!changed.ok) return changed;
  if (!official.estimated.complete || !changed.estimated.complete) {
    return { ok: false, why: "a scenario is compared only when both totals are known",
      official: official.estimated, changed: changed.estimated };
  }
  const baseMoney = currency(body.baseCurrency);
  const was = parse(official.verified.value, baseMoney.exponent);
  const now = parse(changed.verified.value, baseMoney.exponent);
  if (!was.ok || !now.ok) return { ok: false, why: "the totals could not be read" };
  const difference = now.minor - was.minor;
  return { ok: true, official: { verified: official.verified, estimated: official.estimated },
    changed: { verified: changed.verified, estimated: changed.estimated },
    difference: show(difference, baseMoney.exponent),
    direction: difference === 0n ? "same" : (difference > 0n ? "more" : "less") };
}

/* A periodic cost, allocated over the deals that caused it: the shares add up to the
   whole amount exactly, and the remainder is given out one minor unit at a time, so
   nothing is lost and nothing is invented. */
function allocate(amount, shares) {
  const money = currency(amount && amount.currency);
  if (!money) return { ok: false, why: "unknown currency: " + clean(amount && amount.currency, 3) };
  const whole = parse(amount && amount.amount, money.exponent);
  if (!whole.ok) return { ok: false, why: whole.error };
  const list = Array.isArray(shares) ? shares : [];
  const weights = list.map(function (one) { return quantity(one && one.weight); });
  if (!weights.length) return { ok: false, why: "a periodic cost is allocated over something" };
  if (weights.some(function (one) { return !one.ok || one.scaled <= 0n; })) {
    return { ok: false, why: "every weight is a number above zero" };
  }
  const total = weights.reduce(function (sum, one) { return sum + one.scaled; }, 0n);
  const parts = weights.map(function (one) {
    return divRound(whole.minor * one.scaled, total, "floor");
  });
  let given = parts.reduce(function (sum, one) { return sum + one; }, 0n);
  let left = whole.minor - given;
  for (let i = 0; left > 0n && i < parts.length; i += 1) {
    parts[i] += 1n;
    left -= 1n;
  }
  return { ok: true, currency: money.code,
    total: show(whole.minor, money.exponent),
    shares: parts.map(function (one, at) {
      return { id: clean(list[at] && list[at].id, 60), value: show(one, money.exponent) };
    }),
    check: parts.reduce(function (sum, one) { return sum + one; }, 0n) === whole.minor };
}

/* A rate that is past its expiry, or one that moved further than a fifth from the
   newest rate before it, is a warning the owner must see. */
function rateWarnings(rates, at) {
  const list = Array.isArray(rates) ? rates : [];
  const moment = Number(at) || 0;
  const out = [];
  list.forEach(function (rate) {
    const expires = Number(rate && rate.expires) || 0;
    if (expires && expires < moment) {
      out.push({ id: clean(rate.id, 60), kind: "expired",
        why: clean(rate.from, 3) + "→" + clean(rate.to, 3) + " expired" });
    }
  });
  list.forEach(function (rate) {
    const before = list.filter(function (other) {
      return other !== rate && clean(other.from, 3) === clean(rate.from, 3) &&
        clean(other.to, 3) === clean(rate.to, 3) &&
        Number(other.at) < Number(rate.at);
    }).sort(function (a, b) { return Number(b.at) - Number(a.at); })[0];
    if (!before) return;
    const one = Number(before.rate);
    const two = Number(rate.rate);
    if (!(one > 0) || !(two > 0)) return;
    const move = Math.abs(two - one) / one;
    if (move > 0.2) {
      out.push({ id: clean(rate.id, 60), kind: "unusual",
        why: clean(rate.from, 3) + "→" + clean(rate.to, 3) + " moved " +
          (move * 100).toFixed(1) + "% in one record" });
    }
  });
  return out;
}

/* The delivery levels a supplier or a product declares: one or more of the
   Incoterms list above, or none. A word outside the list is refused, so a page
   cannot declare a delivery capability the cost engine does not know. */
function deliveryLevels(value) {
  const rows = Array.isArray(value) ? value
    : (value === null || value === undefined || value === "" ? [] : String(value).split(/[,;|]/));
  const levels = [];
  for (let i = 0; i < rows.length; i += 1) {
    const level = clean(rows[i], 12).toUpperCase();
    if (!level) continue;
    if (INCOTERMS.indexOf(level) === -1) {
      return { ok: false, error: "a delivery level is one of: " + INCOTERMS.join(", ") };
    }
    if (levels.indexOf(level) === -1) levels.push(level);
  }
  return { ok: true, levels: levels };
}

module.exports = {
  CURRENCIES: CURRENCIES,
  RATE_KINDS: RATE_KINDS,
  BASES: BASES,
  CATEGORIES: CATEGORIES,
  INCOTERMS: INCOTERMS,
  INCLUDED_BY: INCLUDED_BY,
  LINE_STATUSES: LINE_STATUSES,
  deliveryLevels: deliveryLevels,
  RATE_SCALE: RATE_SCALE,
  currency: currency,
  register: register,
  codes: codes,
  parse: parse,
  show: show,
  rateValue: rateValue,
  usable: usable,
  convert: convert,
  convertMinor: convertMinor,
  quantity: quantity,
  lineCost: lineCost,
  covered: covered,
  totals: totals,
  marginOf: marginOf,
  finalOffer: finalOffer,
  scenario: scenario,
  allocate: allocate,
  rateWarnings: rateWarnings,
  divRound: divRound,
  units: units
};
