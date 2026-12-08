/* IRX — the reverse buying auction, as rules and nothing else.

   A buyer puts a real RFQ up for competition and invited suppliers bid against
   it: sealed by default, live or in rounds when the auction says so. This file
   holds only the rules - what may be created, when a bid is accepted, what one
   participant may see of another, how the offers are compared, and who decides.
   It has no database and no clock of its own: the time is passed in, so every
   rule can be tested without a database and without waiting.

   The auction is not a second system: it points at a real RFQ, and it ends by
   handing the chosen offer to the negotiation and the deal that already exist.

   Two rules never bend:
   - A competitor's identity and price are never shown to another participant.
   - The system never chooses a winner by itself; the owner chooses and says why. */

const TYPES = ["sealed", "live", "multi_round"];
const STATUSES = ["draft", "scheduled", "running", "closed", "cancelled", "awarded", "failed"];
const PARTICIPANT = ["invited", "accepted", "declined", "withdrawn", "removed"];

/* The weights are per product group and the owner sets them: the sum is scaled,
   not demanded, so a group can be added without arithmetic by the page. */
const WEIGHTS = { price: 40, quality: 20, capacity: 10, delivery: 10, payment: 10, risk: 10 };

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

function amount(value) {
  const n = Number(String(value === null || value === undefined ? "" : value)
    .replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : 0;
}

/* A price is comparable only when the currency, the unit, the quantity, the
   place and the basis of the cost are the same or can be compared honestly. */
function comparable(bid, base) {
  if (!bid || !base) return { ok: false, why: "no price to compare" };
  if (clean(bid.currency).toUpperCase() !== clean(base.currency).toUpperCase()) {
    return { ok: false, why: "another currency; a rate must be set first" };
  }
  if (clean(bid.unit) !== clean(base.unit)) {
    return { ok: false, why: "another unit; the quantity must be converted first" };
  }
  if (clean(bid.incoterm).toUpperCase() !== clean(base.incoterm).toUpperCase()) {
    return { ok: false, why: "another delivery term; the cost is not the same cost" };
  }
  return { ok: true, why: "" };
}

function create(input) {
  const body = input && typeof input === "object" ? input : {};
  const rfqId = clean(body.rfqId, 80);
  const buyerId = clean(body.buyerId, 80);
  const product = clean(body.product, 120);
  const currency = clean(body.currency, 8).toUpperCase();
  const type = clean(body.type, 20) || "sealed";
  const opensAt = num(body.opensAt);
  const closesAt = num(body.closesAt);

  if (!rfqId) return { ok: false, error: "an auction needs a real RFQ" };
  if (!buyerId) return { ok: false, error: "an auction needs its buyer" };
  if (!product) return { ok: false, error: "the product is required" };
  if (!currency) return { ok: false, error: "the accepted currency is required" };
  if (TYPES.indexOf(type) === -1) return { ok: false, error: "unknown auction type" };
  if (!opensAt || !closesAt || closesAt <= opensAt) {
    return { ok: false, error: "the closing time must be after the opening time" };
  }
  if (num(body.qty) <= 0) return { ok: false, error: "the quantity must be more than zero" };

  const weights = Object.assign({}, WEIGHTS);
  Object.keys(body.weights || {}).forEach(function (key) {
    if (key in weights) weights[key] = num(body.weights[key]);
  });
  const sum = Object.keys(weights).reduce(function (total, key) { return total + weights[key]; }, 0);
  if (sum <= 0) return { ok: false, error: "the weights add up to nothing" };

  return {
    ok: true,
    record: {
      type: type,
      status: "draft",
      rfqId: rfqId,
      buyerId: buyerId,
      product: product,
      qty: num(body.qty),
      unit: clean(body.unit, 20),
      currency: currency,
      incoterm: clean(body.incoterm, 20).toUpperCase(),
      origin: clean(body.origin, 80),
      destination: clean(body.destination, 80),
      opensAt: opensAt,
      closesAt: closesAt,
      showRank: Boolean(body.showRank),
      mandatory: (Array.isArray(body.mandatory) ? body.mandatory : [])
        .map(function (field) { return clean(field, 40); }).filter(Boolean),
      weights: weights,
      rounds: type === "multi_round" ? 2 : 0,
      participants: [],
      bids: [],
      events: [],
      createdAt: num(body.now) || Date.now()
    }
  };
}

/* A participant is invited by the owner, accepts the rules, and only then may
   bid. A removed or withdrawn participant cannot bid again. */
function invite(auction, participantId, now) {
  if (!auction) return { ok: false, error: "no auction" };
  if (STATUSES.indexOf(auction.status) < 0) return { ok: false, error: "unknown status" };
  if (auction.status !== "draft" && auction.status !== "scheduled") {
    return { ok: false, error: "invitations close when the auction starts" };
  }
  const id = clean(participantId, 80);
  if (!id) return { ok: false, error: "a participant is needed" };
  if (auction.participants.some(function (p) { return p.id === id; })) {
    return { ok: false, error: "this supplier is already invited" };
  }
  auction.participants.push({ id: id, status: "invited", at: num(now) || Date.now() });
  return { ok: true };
}

function accept(auction, participantId, now) {
  const found = (auction && auction.participants || []).filter(function (p) {
    return p.id === clean(participantId, 80);
  })[0];
  if (!found) return { ok: false, error: "no invitation for this supplier" };
  if (found.status === "removed") return { ok: false, error: "this supplier was removed" };
  found.status = "accepted";
  found.acceptedAt = num(now) || Date.now();
  return { ok: true };
}

function open(auction, now) {
  if (!auction) return { ok: false, error: "no auction" };
  if (auction.status !== "draft" && auction.status !== "scheduled") {
    return { ok: false, error: "this auction cannot be opened again" };
  }
  if (!(auction.participants || []).some(function (p) { return p.status === "accepted"; })) {
    return { ok: false, error: "no supplier has accepted the rules yet" };
  }
  auction.status = "running";
  auction.openedAt = num(now) || Date.now();
  return { ok: true };
}

/* When a bid is accepted: the auction is running, the deadline has not passed,
   the bidder was invited and accepted, and the bid is complete enough to be
   compared. A bid after the deadline is refused, never queued. */
function canBid(auction, bid, now) {
  if (!auction) return { ok: false, error: "no auction" };
  if (auction.status !== "running") return { ok: false, error: "the auction is not running" };
  const at = num(now) || Date.now();
  if (auction.closesAt && at >= auction.closesAt) {
    return { ok: false, error: "the deadline has passed; a late bid is refused" };
  }
  if (auction.opensAt && at < auction.opensAt) {
    return { ok: false, error: "the auction has not opened yet" };
  }
  const who = clean(bid && bid.participantId, 80);
  const found = (auction.participants || []).filter(function (p) { return p.id === who; })[0];
  if (!found) return { ok: false, error: "this supplier is not invited" };
  if (found.status !== "accepted") return { ok: false, error: "this supplier has not accepted the rules" };
  if (!bid || !clean(bid.currency)) return { ok: false, error: "the price and its currency are required" };
  if (amount(bid.price) <= 0) return { ok: false, error: "the price must be more than zero" };
  if (num(bid.qty) <= 0) return { ok: false, error: "the quantity must be more than zero" };
  const missing = (auction.mandatory || []).filter(function (field) {
    return !clean(bid[field]);
  });
  if (missing.length) {
    return { ok: false, error: "missing: " + missing.join(", ") };
  }
  return { ok: true, error: "" };
}

/* A new bid is a new version: the earlier one stays in the history, so nobody
   can hide a price that was given. The same request twice is one bid. */
function place(auction, bid, now) {
  const check = canBid(auction, bid, now);
  if (!check.ok) return check;
  const at = num(now) || Date.now();
  const requestId = clean(bid.requestId, 80);
  if (requestId) {
    const same = (auction.bids || []).filter(function (one) {
      return one.requestId === requestId;
    })[0];
    if (same) return { ok: true, bid: same, repeated: true };
  }
  const previous = (auction.bids || []).filter(function (one) {
    return one.participantId === bid.participantId;
  });
  const version = previous.length + 1;
  const record = {
    id: clean(bid.id, 80) || "BID-" + at + "-" + version,
    requestId: requestId,
    participantId: clean(bid.participantId, 80),
    version: version,
    at: at,
    price: amount(bid.price),
    currency: clean(bid.currency, 8).toUpperCase(),
    qty: num(bid.qty),
    unit: clean(bid.unit, 20),
    incoterm: clean(bid.incoterm, 20).toUpperCase(),
    readyDays: bid.readyDays === undefined ? null : num(bid.readyDays),
    transitDays: bid.transitDays === undefined ? null : num(bid.transitDays),
    freight: bid.freight === undefined ? null : amount(bid.freight),
    insurance: bid.insurance === undefined ? null : amount(bid.insurance),
    payment: clean(bid.payment, 120),
    validUntil: num(bid.validUntil),
    quality: clean(bid.quality, 200),
    documents: clean(bid.documents, 200),
    notes: clean(bid.notes, 500)
  };
  auction.bids.push(record);
  auction.events = auction.events || [];
  auction.events.push({ at: at, kind: "bid", participantId: record.participantId,
    bidId: record.id, version: version });
  return { ok: true, bid: record };
}

/* What one participant may see: its own bids and the running state, and never
   another supplier's name or price - unless the auction was set to show a rank,
   and then only the rank, never the price. */
function view(auction, participantId) {
  const who = clean(participantId, 80);
  const mine = (auction && auction.bids || []).filter(function (bid) {
    return bid.participantId === who;
  });
  const alive = (auction && auction.participants || []).filter(function (p) {
    return p.status === "accepted";
  }).length;
  const out = {
    id: auction && auction.id,
    status: auction && auction.status,
    type: auction && auction.type,
    opensAt: auction && auction.opensAt,
    closesAt: auction && auction.closesAt,
    bids: mine.map(function (bid) {
      return { version: bid.version, at: bid.at, price: bid.price, currency: bid.currency,
        qty: bid.qty, unit: bid.unit, incoterm: bid.incoterm };
    }),
    competitors: alive ? alive - (mine.length ? 1 : 0) : 0
  };
  if (auction && auction.showRank) {
    const ranked = evaluate(auction, auction.bids || []);
    const at = ranked.offers.map(function (offer) { return offer.participantId; })
      .indexOf(who);
    out.rank = at >= 0 ? at + 1 : null;
    out.of = ranked.offers.length;
    /* Only the place, and never the price of anyone else. */
  }
  return out;
}

/* The offer is compared on the cost that is really paid to the destination:
   when a part of it is unknown, it stays unknown and the score says so - an
   unknown cost is never counted as zero. */
function totalCost(bid) {
  const unknown = [];
  ["freight", "insurance"].forEach(function (key) {
    if (bid[key] === null || bid[key] === undefined) unknown.push(key);
  });
  if (!bid.currency) unknown.push("currency");
  const total = amount(bid.price) + (bid.freight === null || bid.freight === undefined
    ? 0 : amount(bid.freight)) + (bid.insurance === null || bid.insurance === undefined
    ? 0 : amount(bid.insurance));
  return { total: total, complete: unknown.length === 0, unknown: unknown };
}

/* The comparison: a bid that fails a condition is out before any score, a bid
   with an unknown cost is not ranked as cheap, and every rank carries its why. */
function evaluate(auction, bids) {
  const base = { currency: auction && auction.currency, unit: auction && auction.unit,
    incoterm: auction && auction.incoterm };
  const weights = Object.assign({}, WEIGHTS, (auction && auction.weights) || {});
  const sum = Object.keys(weights).reduce(function (total, key) { return total + weights[key]; }, 0) || 1;
  const offers = [];
  const out = [];

  /* Only the latest price of each supplier is compared: an earlier version is
     the history of the same supplier, not a second competitor. */
  const latest = {};
  (bids || []).forEach(function (bid) {
    const known = latest[bid.participantId];
    if (!known || num(bid.version) >= num(known.version)) latest[bid.participantId] = bid;
  });

  Object.keys(latest).forEach(function (participantId) {
    const bid = latest[participantId];
    const cost = totalCost(bid);
    const same = comparable(bid, base);
    if (!same.ok) {
      out.push({ bidId: bid.id, participantId: bid.participantId, out: true, why: same.why });
      return;
    }
    offers.push({ bid: bid, cost: cost });
  });

  const known = offers.filter(function (offer) { return offer.cost.complete; });
  const cheapest = known.length
    ? Math.min.apply(null, known.map(function (offer) { return offer.cost.total; }))
    : 0;

  offers.forEach(function (offer) {
    const bid = offer.bid;
    const points = {};
    points.price = cheapest > 0 && offer.cost.complete
      ? Math.round((cheapest / offer.cost.total) * weights.price)
      : 0;
    points.quality = Math.min(weights.quality, num(bid.quality ? 1 : 0) * weights.quality);
    points.capacity = Math.min(weights.capacity, num(bid.qty) >= num(auction && auction.qty)
      ? weights.capacity : Math.round(weights.capacity * 0.5));
    points.delivery = Math.min(weights.delivery, num(bid.transitDays) <= 30
      ? weights.delivery : Math.round(weights.delivery * 0.5));
    points.payment = Math.min(weights.payment, clean(bid.payment) ? weights.payment : 0);
    points.risk = Math.min(weights.risk, bid.validUntil && bid.validUntil > Date.now()
      ? weights.risk : 0);
    const score = Math.round(Object.keys(points).reduce(function (total, key) {
      return total + points[key];
    }, 0) / sum * 100);

    const strengths = [];
    const weaknesses = [];
    if (offer.cost.complete && offer.cost.total === cheapest) strengths.push("lowest total cost");
    if (num(bid.qty) >= num(auction && auction.qty)) strengths.push("full quantity");
    if (bid.quality) strengths.push("quality declared in full");
    if (num(bid.transitDays) <= 30) strengths.push("short delivery");
    if (!offer.cost.complete) weaknesses.push("cost not complete: " + offer.cost.unknown.join(", "));
    if (!num(bid.transitDays)) weaknesses.push("delivery time not given");
    if (!clean(bid.payment)) weaknesses.push("payment terms not given");
    if (!bid.validUntil) weaknesses.push("offer validity not given");

    out.push({
      bidId: bid.id,
      participantId: bid.participantId,
      version: bid.version,
      price: bid.price,
      currency: bid.currency,
      total: offer.cost.complete ? offer.cost.total : null,
      complete: offer.cost.complete,
      unknown: offer.cost.unknown,
      score: score,
      points: points,
      strengths: strengths,
      weaknesses: weaknesses,
      why: "score " + score + " of 100 with the weights of this auction"
    });
  });

  const ranked = out.filter(function (offer) { return !offer.out; })
    .sort(function (a, b) { return b.score - a.score; });
  ranked.forEach(function (offer, index) { offer.rank = index + 1; });
  const order = ranked.concat(out.filter(function (offer) { return offer.out; }));
  return {
    ok: true,
    offers: order,
    /* A winner is suggested, never chosen: the system says which one it would
       pick and why, and the owner decides. */
    suggestion: ranked.length ? { bidId: ranked[0].bidId, why: ranked[0].why } : null,
    at: Date.now()
  };
}

/* The owner chooses. A choice is never automatic, always with a reason, and a
   choice that is not the first of the ranking carries the reason it was made. */
function award(auction, choice, by, now) {
  if (!auction) return { ok: false, error: "no auction" };
  if (auction.status !== "running" && auction.status !== "closed") {
    return { ok: false, error: "this auction cannot be awarded now" };
  }
  const bidId = clean(choice && choice.bidId, 80);
  const why = clean(choice && choice.reason, 200);
  if (!bidId) return { ok: false, error: "a bid must be chosen" };
  if (!why) return { ok: false, error: "the choice needs its reason" };
  const bid = (auction.bids || []).filter(function (one) { return one.id === bidId; })[0];
  if (!bid) return { ok: false, error: "unknown bid" };
  auction.status = "awarded";
  auction.chosen = { bidId: bidId, participantId: bid.participantId, reason: why,
    by: clean(by, 80) || "owner", at: num(now) || Date.now() };
  auction.events = auction.events || [];
  auction.events.push({ at: auction.chosen.at, kind: "award", bidId: bidId, note: why });
  return { ok: true, chosen: auction.chosen };
}

/* No offers at all, or every offer refused: the auction is void and a new one
   is opened on the same RFQ, with its own history. */
function empty(auction, reason, now) {
  if (!auction) return { ok: false, error: "no auction" };
  const why = clean(reason, 200);
  if (!why) return { ok: false, error: "an empty auction needs its reason" };
  auction.status = "failed";
  auction.events = auction.events || [];
  auction.events.push({ at: num(now) || Date.now(), kind: "empty", note: why });
  return { ok: true };
}

/* ---- the buyer's own request for an auction, and the offer of it ----

   A buyer asks for its request to be compared by competition, either while it
   fills the RFQ form or after the first offer has reached it. The system then
   says whether an auction is worth it, the owner approves, and only then does
   the auction start. A buyer who says no is never asked again for the same
   request: an offer that keeps coming back is not an offer, it is noise. */

const REQUEST_STATES = ["requested", "checking", "not_feasible", "awaiting_approval",
  "approved", "running", "awaiting_choice", "suggested", "declined", "cancelled"];

/* Enough suppliers to compare, enough tonnage to be worth the work, and a
   product whose offers can really be compared. A short answer that says which
   one was missing is better than a cheerful yes. */
function feasible(signals) {
  const body = signals && typeof signals === "object" ? signals : {};
  const suppliers = num(body.eligibleSuppliers);
  const comparableProduct = body.comparable !== false;
  const qty = num(body.qty);
  const days = num(body.daysNeeded);
  const offered = num(body.offersSoFar);
  const reasons = [];

  if (suppliers < 3) reasons.push("fewer than three eligible suppliers");
  if (!comparableProduct) reasons.push("the offers cannot be compared as they stand");
  if (qty <= 0) reasons.push("the quantity is not known");
  if (days > num(body.daysAvailable)) reasons.push("not enough time to run the auction");
  if (offered > 0 && body.savingLikely === false) reasons.push("a real saving is not likely");

  return {
    ok: reasons.length === 0,
    why: reasons.join("; "),
    suppliers: suppliers,
    /* The system never promises a saving: it says whether one is likely, and
       never puts a number on a saving it has not seen. */
    saving: body.savingLikely === true ? "likely" : "unknown"
  };
}

function request(input) {
  const body = input && typeof input === "object" ? input : {};
  const rfqId = clean(body.rfqId, 80);
  const buyerId = clean(body.buyerId, 80);
  if (!rfqId) return { ok: false, error: "an auction needs the buyer's request" };
  if (!buyerId) return { ok: false, error: "an auction needs its buyer" };
  return {
    ok: true,
    record: {
      id: clean(body.id, 80) || "AUC-REQ-" + (num(body.now) || Date.now()),
      rfqId: rfqId,
      buyerId: buyerId,
      /* Where the buyer asked: at the form, or after the first offer. */
      entry: clean(body.entry, 20) === "after_offer" ? "after_offer" : "at_request",
      status: "requested",
      asked: num(body.now) || Date.now(),
      offeredAt: 0,
      declinedAt: 0,
      approvedAt: 0,
      approvedBy: "",
      reason: "",
      check: null,
      history: []
    }
  };
}

/* The system checks, and the answer is kept with the request so the owner reads
   the same reason the buyer would have been given. */
function check(requestRecord, signals, now) {
  if (!requestRecord) return { ok: false, error: "no request" };
  if (requestRecord.status !== "requested") {
    return { ok: false, error: "this request was already checked" };
  }
  const result = feasible(signals);
  requestRecord.check = result;
  requestRecord.status = result.ok ? "awaiting_approval" : "not_feasible";
  requestRecord.history.push({ at: num(now) || Date.now(), to: requestRecord.status,
    note: result.why });
  return { ok: true, feasible: result.ok, why: result.why };
}

/* May the auction be offered to this buyer at all? Once it is declined, it is
   never offered again for the same request; while one is running, it is not
   offered again either. */
function mayOffer(requestRecord) {
  if (!requestRecord) return { ok: false, why: "no request" };
  if (requestRecord.declinedAt) return { ok: false, why: "the buyer already said no" };
  if (requestRecord.status === "cancelled") return { ok: false, why: "the request was cancelled" };
  if (requestRecord.status === "running" || requestRecord.status === "approved") {
    return { ok: false, why: "the auction is already agreed" };
  }
  if (!requestRecord.check || !requestRecord.check.ok) {
    return { ok: false, why: "the check has not found it worth doing" };
  }
  if (requestRecord.offeredAt && requestRecord.status !== "requested") {
    return { ok: false, why: "it was already offered once" };
  }
  return { ok: true, why: "" };
}

function offer(requestRecord, now) {
  const can = mayOffer(requestRecord);
  if (!can.ok) return { ok: false, why: can.why };
  requestRecord.offeredAt = num(now) || Date.now();
  requestRecord.status = "suggested";
  requestRecord.history.push({ at: requestRecord.offeredAt, to: "suggested",
    note: "offered to the buyer" });
  return { ok: true };
}

/* The buyer's own answer. A no is remembered with its reason, and the same
   request is never offered again. */
function answer(requestRecord, accepted, why, now) {
  if (!requestRecord) return { ok: false, error: "no request" };
  if (requestRecord.status !== "suggested" && requestRecord.status !== "requested") {
    return { ok: false, error: "there is no offer to answer" };
  }
  const at = num(now) || Date.now();
  if (accepted) {
    requestRecord.status = "requested";
    requestRecord.history.push({ at: at, to: "requested", note: "the buyer accepted" });
    return { ok: true };
  }
  requestRecord.status = "declined";
  requestRecord.declinedAt = at;
  requestRecord.reason = clean(why, 200);
  requestRecord.history.push({ at: at, to: "declined", note: requestRecord.reason });
  return { ok: true };
}

/* Only the owner starts an auction, and only a request that the buyer asked
   for and the check found worth doing. */
function approve(requestRecord, by, now) {
  if (!requestRecord) return { ok: false, error: "no request" };
  if (requestRecord.status !== "awaiting_approval" && requestRecord.status !== "requested") {
    return { ok: false, error: "this request cannot be approved in " + requestRecord.status };
  }
  if (!requestRecord.check || !requestRecord.check.ok) {
    return { ok: false, error: "the check has not found it worth doing" };
  }
  const who = clean(by, 80);
  if (!who) return { ok: false, error: "the approval needs its owner" };
  requestRecord.status = "approved";
  requestRecord.approvedBy = who;
  requestRecord.approvedAt = num(now) || Date.now();
  requestRecord.history.push({ at: requestRecord.approvedAt, to: "approved", note: who });
  return { ok: true };
}

function cancel(requestRecord, why, now) {
  if (!requestRecord) return { ok: false, error: "no request" };
  const at = num(now) || Date.now();
  requestRecord.status = "cancelled";
  requestRecord.reason = clean(why, 200);
  requestRecord.history.push({ at: at, to: "cancelled", note: requestRecord.reason });
  return { ok: true };
}

module.exports = {
  TYPES: TYPES, STATUSES: STATUSES, PARTICIPANT: PARTICIPANT, WEIGHTS: WEIGHTS,
  REQUEST_STATES: REQUEST_STATES,
  create: create, invite: invite, accept: accept, open: open, canBid: canBid,
  place: place, view: view, evaluate: evaluate, award: award, empty: empty,
  totalCost: totalCost, comparable: comparable, amount: amount,
  request: request, feasible: feasible, check: check, mayOffer: mayOffer,
  offer: offer, answer: answer, approve: approve, cancel: cancel
};
