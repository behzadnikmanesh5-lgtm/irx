/* IRX — the internal discovery engine: which company of the registry fits a
   need, and which open case or published listing a company could serve, read
   from the records already here and from nothing outside.

   What it is: rules only. No model, no network, no paid service and no clock of
   its own — the rows arrive from the store (the parties, the cases, the
   published listings and the owner's markets) and the time is passed in, so the
   same records give the same ranking twice. It is the second engine beside the
   quote matching of server/matching.js: that one ranks the suppliers of one
   case, this one looks the other way and over the whole registry — a need of a
   kind, a country, a market and a product, and the companies and open records it
   fits.

   What it never does: choose a company, promise a price, call a company verified,
   write a record or send anything. Every point carries its own written reason, so
   a reader can see why one company stands above another.

   What is enforced here, not in a page:
   - a party is a candidate only for the kind of party asked for (buyer,
     supplier, provider or forwarder); a company that is rejected or suspended is
     never a candidate, and neither is one whose market the owner has closed;
   - a need that names a product does not fit a company of other goods: a
     product of the company must be the same goods by the similarity rule the
     quote matching uses (half or more of the words in common);
   - the keys are the four of server/taxonomy.js — country, category, product and
     activity — so a filter finds the same company, case and listing the other
     lists find, whatever family the word came from;
   - a product matches by the same similarity rule the quote matching uses
     (server/matching.js): an exact key first, then the share of words the two
     names have in common, and half or more is a match;
   - a suggestion carries the company, its kind, its country, its state, its
     score, its reasons and the open records it would serve — and never a
     contact, an e-mail or a phone: the registry is read as the internal reader,
     which is given no private contact at all;
   - a market with demand and no verified company on the side the trade path
     needs is a gap: the engine names the country, the path, the cases that ask,
     the supply it found and the side that is missing, and it ranks the gaps by
     the demand. That is where the owner looks before buying an advertisement;
   - the answer is bounded (thirty candidates, thirty opportunities, five gaps)
     and says so. A caller that names one market — a country and a trade path
     — reads that market's gap of the same reading, even when the registry
     holds more gaps than the five the whole reading names. */

const taxonomy = require("./taxonomy.js");
const matching = require("./matching.js");
const requestRules = require("./request.js");

/* The kinds of party the registry holds (server/parties.js), in the order the
   engine reports them. */
const KINDS = ["buyer", "supplier", "provider", "forwarder"];
/* The side a trade path needs on the other end: an export looks for a buyer
   abroad, an import and a domestic trade for a supplier, a service for a
   provider, and a forwarder for the transport of any of them. */
const SIDE_OF = { export: "buyer", import: "supplier", domestic: "supplier",
  service: "provider" };
const KEEP = 30;
const OPENS = 3;
const GAPS = 5;
const HALF = 0.5;
const DAY = 24 * 3600 * 1000;
const FRESH = 30 * DAY;

const NOTE = "a reading of the records already here — no model, no network and " +
  "no paid service; the score is out of 100 with a written reason for every " +
  "point, and it chooses nobody";

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function upper(value, max) {
  return text(value, max || 20).toUpperCase();
}

function lower(value, max) {
  return text(value, max || 80).toLowerCase();
}

function number(value) {
  const n = Number(value);
  return isFinite(n) ? n : null;
}

/* The number a quantity or a capacity begins with: "20 tons" is 20, "to be
   confirmed" is null — the one reading of server/matching.js. */
function quantity(value) {
  if (typeof value === "number" && isFinite(value)) return value;
  const found = String(value === null || value === undefined ? "" : value)
    .replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!found) return null;
  const n = Number(found[0]);
  return isFinite(n) ? n : null;
}

function day(value) {
  const n = Number(value);
  return isFinite(n) && n > 0 ? n : 0;
}

/* The need the caller names, or the one a case carries. A kind outside the four
   is refused rather than ignored, and a case that is not there is a 404: a need
   that silently names nothing would answer with the whole registry. */
function needOf(input, requests) {
  const body = input && typeof input === "object" ? input : {};
  const keys = taxonomy.filter(body);
  const kind = lower(body.kind, 20);
  if (kind && KINDS.indexOf(kind) === -1) {
    return { ok: false, status: 400, error: "the kind is one of: " + KINDS.join(", ") };
  }
  const path = lower(body.path, 20);
  if (path && requestRules.PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: " + requestRules.PATHS.join(", ") };
  }
  const caseId = text(body.caseId || body.case, 80);
  let held = null;
  if (caseId) {
    const rows = Array.isArray(requests) ? requests : [];
    held = rows.filter(function (one) { return one && one.id === caseId; })[0] || null;
    if (!held) return { ok: false, status: 404, error: "unknown case: " + caseId };
  }
  const fromCase = held ? taxonomy.of(held) : null;
  const need = {
    kind: kind,
    country: keys.country || (fromCase ? fromCase.country : ""),
    category: keys.category || (fromCase ? fromCase.category : ""),
    product: keys.product || (fromCase ? fromCase.product : ""),
    activity: keys.activity || (fromCase ? fromCase.activity : ""),
    path: path || (held ? lower(held.path, 20) : ""),
    qty: held ? held.qty : body.qty,
    currency: held ? upper(held.currency, 8) : upper(body.currency, 8),
    incoterm: held ? upper(held.incoterm, 20) : upper(body.incoterm, 20),
    targetPrice: held ? held.targetPrice : body.targetPrice,
    caseId: caseId
  };
  return { ok: true, need: need, caseRecord: held };
}

/* Is the market of this country and this trade path open? A market with no record
   in the owner's registry is open: the registry only ever closes what the owner
   closed. */
function marketOf(markets, country, path) {
  const rows = Array.isArray(markets) ? markets : [];
  const where = upper(country, 60);
  const way = lower(path, 20);
  const found = rows.filter(function (one) {
    return one && upper(one.country, 60) === where && (!way || lower(one.path, 20) === way);
  })[0] || null;
  if (!found) return { known: false, open: true, id: "" };
  return { known: true, open: found.active !== false, id: text(found.id, 120) };
}

/* The published listings of the registry, by the company they belong to: a
   listing names the account that made it and the supplier it is for, so a
   candidate can carry its own catalogue. */
function listingsBy(listings) {
  const out = {};
  (Array.isArray(listings) ? listings : []).forEach(function (one) {
    if (!one || one.status !== "published") return;
    [text(one.supplierId, 80), text(one.ownerId, 80)].forEach(function (key) {
      if (!key) return;
      if (!out[key]) out[key] = [];
      out[key].push(one);
    });
  });
  return out;
}

/* The cases asking for a product in a country: the demand a suggestion reads. */
function demandOf(requests, country, product) {
  const rows = Array.isArray(requests) ? requests : [];
  const where = upper(country, 60);
  const wanted = lower(product, 120);
  const cases = rows.filter(function (one) {
    if (!one) return false;
    const keys = taxonomy.of(one);
    if (where && keys.country !== where) return false;
    if (wanted && keys.products.indexOf(wanted) === -1) return false;
    return true;
  });
  let qty = 0;
  cases.forEach(function (one) {
    const n = quantity(one.qty);
    if (n !== null) qty += n;
  });
  return { cases: cases.length, qty: qty, rows: cases };
}

/* The open cases a company could serve: the ones asking for one of its products
   in its own country that do not already carry it as a supplier. */
function opensOf(party, requests) {
  const keys = taxonomy.of(party);
  const rows = Array.isArray(requests) ? requests : [];
  return rows.filter(function (one) {
    if (!one || one.status === "closed" || one.status === "cancelled") return false;
    const asked = taxonomy.of(one);
    if (asked.country && keys.country && asked.country !== keys.country) return false;
    if (!keys.products.length) return false;
    const shared = keys.products.some(function (product) {
      return matching.productMatch(product, asked.product) >= HALF;
    });
    if (!shared) return false;
    const invited = (Array.isArray(one.suppliers) ? one.suppliers : []).some(function (supplier) {
      return supplier && String(supplier.id || "") === String(party.id || "");
    });
    return !invited;
  }).slice(0, OPENS).map(function (one) {
    return { kind: "case", id: text(one.id, 80), product: text(one.product, 120),
      country: taxonomy.of(one).country, path: lower(one.path, 20),
      status: text(one.status, 40) };
  });
}

/* Score one company against one need, with the reasons. A company of another
   kind, one that is rejected or suspended, or one whose market the owner closed
   is not a candidate and is not in the answer at all. */
function scoreParty(need, party, context) {
  if (!need || !party || typeof party !== "object") return null;
  const kind = lower(party.kind, 20);
  if (need.kind && kind !== need.kind) return null;
  const state = lower(party.status, 20);
  if (state === "rejected" || state === "suspended") return null;
  const keys = taxonomy.of(party);
  const market = marketOf(context.markets, keys.country, need.path || lower(party.path, 20));
  if (!market.open) return null;
  const company = text(party.company || party.name, 160);
  if (!company) return null;

  let score = 0;
  const reasons = [];
  if (need.country && keys.country === need.country) {
    score += 20;
    reasons.push("the company is in the country asked for (" + keys.country + ")");
  }
  /* The product: the same key first, then the same similarity the quote
     matching uses; half or more of the words in common is a match. */
  const wanted = lower(need.product, 120);
  let exact = false;
  let similar = 0;
  if (wanted) {
    keys.products.forEach(function (one) {
      if (one === wanted) exact = true;
      const share = matching.productMatch(wanted, one);
      if (share > similar) similar = share;
    });
    if (exact) {
      score += 25;
      reasons.push("the company carries the product asked for (" + wanted + ")");
    } else if (similar >= HALF) {
      score += 15;
      reasons.push("a product of the company is the same goods (" +
        Math.round(similar * 100) + "% of the words in common)");
    }
    /* A need that names a product does not fit a company of other goods: the
       same rule the quote matching uses, half or more of the words in common. */
    if (!exact && similar < HALF) return null;
  }
  if (need.category && keys.category && keys.category === need.category) {
    score += 10;
    reasons.push("the category is the one asked for (" + need.category + ")");
  }
  if (need.activity && keys.activity && keys.activity === need.activity) {
    score += 10;
    reasons.push("the activity is the one asked for (" + need.activity + ")");
  }
  if (state === "verified") {
    score += 10;
    reasons.push("the company is verified");
  }
  const products = Array.isArray(party.products) ? party.products : [];
  if (products.some(function (one) { return one && lower(one.status, 20) === "verified"; })) {
    score += 5;
    reasons.push("a product of the company is verified");
  }
  const own = (context.byCompany[text(party.id, 80)] || []).filter(function (one) {
    return !wanted || matching.productMatch(wanted, lower(one.product, 120)) >= HALF;
  });
  if (own.length) {
    score += 10;
    reasons.push("the company has a published listing of this product");
  }
  const asked = quantity(need.qty);
  const holds = quantity(party.capacity !== undefined ? party.capacity : party.capacityQty);
  if (asked !== null && holds !== null && holds >= asked) {
    score += 5;
    reasons.push("the capacity covers the quantity asked for");
  }
  const demand = demandOf(context.requests, keys.country, wanted);
  if (demand.cases) {
    score += 5;
    reasons.push(demand.cases + " open case" + (demand.cases === 1 ? "" : "s") +
      " in that country ask" + (demand.cases === 1 ? "s" : "") + " for it");
  }
  if (!reasons.length) {
    reasons.push("the company is in the registry and no other key matches the need");
  }
  return { score: Math.min(score, 100), reasons: reasons,
    products: keys.products.slice(0, 6), market: market,
    listings: own.slice(0, OPENS).map(function (one) {
      return { id: text(one.id, 80), product: text(one.product, 120),
        country: taxonomy.of(one).country, status: "published" };
    }) };
}

/* The companies that fit one need, ranked: the score first, then a verified
   company, then the name, so the same records give the same order twice. */
function candidates(need, context) {
  const rows = [];
  (Array.isArray(context.parties) ? context.parties : []).forEach(function (party) {
    const scored = scoreParty(need, party, context);
    if (!scored) return;
    const keys = taxonomy.of(party);
    rows.push({ partyId: text(party.id, 80), company: text(party.company || party.name, 160),
      kind: lower(party.kind, 20), country: keys.country, category: keys.category,
      activity: keys.activity, status: lower(party.status, 20),
      verifiedCompany: lower(party.status, 20) === "verified",
      score: scored.score, reasons: scored.reasons, products: scored.products,
      marketOpen: scored.market.open, marketKnown: scored.market.known,
      listings: scored.listings, opens: opensOf(party, context.requests) });
  });
  rows.sort(function (left, right) {
    if (left.score !== right.score) return right.score - left.score;
    if (left.verifiedCompany !== right.verifiedCompany) return left.verifiedCompany ? -1 : 1;
    return left.company.localeCompare(right.company);
  });
  return rows.slice(0, KEEP);
}

/* Score one open case or published listing against one company: what this
   company could serve, and why. A case that already carries the company is not
   an opportunity; a case or listing in a closed market is not one either. */
function scoreOpportunity(party, record, context) {
  const keys = taxonomy.of(party);
  if (!keys.products.length) return null;
  const asked = taxonomy.of(record);
  let score = 0;
  const reasons = [];
  let similar = 0;
  keys.products.forEach(function (one) {
    const share = matching.productMatch(asked.product, one);
    if (share > similar) similar = share;
  });
  if (similar < HALF) return null;
  if (similar >= 0.999) {
    score += 40;
    reasons.push("the goods are the ones this company carries");
  } else {
    score += 25;
    reasons.push("the goods are close to one this company carries (" +
      Math.round(similar * 100) + "% of the words in common)");
  }
  if (keys.country && asked.country && keys.country === asked.country) {
    score += 20;
    reasons.push("the record is in the company's own country (" + keys.country + ")");
  }
  const way = lower(record.path, 20);
  const own = lower(party.path, 20);
  if (way && own && way === own) {
    score += 10;
    reasons.push("the trade path is the company's own (" + way + ")");
  }
  const market = marketOf(context.markets, asked.country, way);
  if (!market.open) return null;
  if (market.open) {
    score += 5;
    reasons.push(market.known ? "the market is open" : "no market record closes it");
  }
  const fresh = day(record.updatedAt || record.at || record.created);
  if (fresh && context.now - fresh <= FRESH) {
    score += 10;
    reasons.push("the record is fresh (within thirty days)");
  }
  const holds = quantity(party.capacity);
  const askedQty = quantity(record.qty || record.moq);
  if (holds !== null && askedQty !== null && holds >= askedQty) {
    score += 10;
    reasons.push("the capacity covers the quantity on the record");
  } else if (holds !== null) {
    score += 5;
    reasons.push("a capacity is recorded");
  }
  return { score: Math.min(score, 100), reasons: reasons };
}

/* The open cases and published listings one company could serve, ranked. */
function opportunitiesFor(party, context) {
  const rows = [];
  const own = text(party.id, 80);
  (Array.isArray(context.requests) ? context.requests : []).forEach(function (record) {
    if (!record || record.status === "closed" || record.status === "cancelled") return;
    const carries = (Array.isArray(record.suppliers) ? record.suppliers : []).some(function (one) {
      return one && String(one.id || "") === own;
    });
    if (carries) return;
    const scored = scoreOpportunity(party, record, context);
    if (!scored) return;
    rows.push({ kind: "case", id: text(record.id, 80), product: text(record.product, 120),
      country: taxonomy.of(record).country, path: lower(record.path, 20),
      status: text(record.status, 40), score: scored.score, reasons: scored.reasons });
  });
  (Array.isArray(context.listings) ? context.listings : []).forEach(function (record) {
    if (!record || record.status !== "published") return;
    const scored = scoreOpportunity(party, record, context);
    if (!scored) return;
    rows.push({ kind: "listing", id: text(record.id, 80), product: text(record.product, 120),
      country: taxonomy.of(record).country, path: lower(record.path, 20),
      status: "published", score: scored.score, reasons: scored.reasons });
  });
  rows.sort(function (left, right) {
    if (left.score !== right.score) return right.score - left.score;
    if (left.kind !== right.kind) return left.kind < right.kind ? -1 : 1;
    return left.id.localeCompare(right.id);
  });
  return rows.slice(0, KEEP);
}

/* The markets where the records show demand and no verified company on the side
   the trade path needs: the gap the acquisition work looks at before anything is
   bought. A country a case asks in with no market record at all is a gap too, and
   the answer says the registry does not know it. A caller that names one market
   (`wanted` — a country and a trade path) reads that market's row of the same
   reading even beyond the five the whole reading names; nothing else is
   computed here. */
function gapsOf(context, wanted) {
  const rows = Array.isArray(context.requests) ? context.requests : [];
  const markets = Array.isArray(context.markets) ? context.markets : [];
  const parties = Array.isArray(context.parties) ? context.parties : [];
  const listings = Array.isArray(context.listings) ? context.listings : [];
  const seen = {};
  const found = [];
  const add = function (country, path, known) {
    if (!country) return;
    const key = country + "\u0001" + path;
    if (seen[key]) return;
    seen[key] = true;
    const demand = demandOf(rows, country, "");
    const ofPath = rows.filter(function (one) {
      return one && taxonomy.of(one).country === country && lower(one.path, 20) === path;
    });
    let qty = 0;
    ofPath.forEach(function (one) {
      const n = quantity(one.qty);
      if (n !== null) qty += n;
    });
    if (!ofPath.length) return;
    const side = SIDE_OF[path] || "supplier";
    const supplied = parties.filter(function (one) {
      if (!one || lower(one.kind, 20) !== side) return false;
      if (lower(one.status, 20) !== "verified") return false;
      if (taxonomy.of(one).country !== country) return false;
      const way = lower(one.path, 20);
      return !way || way === path;
    }).length;
    const shelf = listings.filter(function (one) {
      return one && one.status === "published" && taxonomy.of(one).country === country &&
        lower(one.path, 20) === path;
    }).length;
    if (supplied && shelf) return;
    const reasons = [ofPath.length + " open case" + (ofPath.length === 1 ? "" : "s") +
      " ask in " + country + "/" + path];
    if (!supplied) {
      reasons.push("no verified " + side + " in that country on that path");
    }
    if (!shelf) reasons.push("no published listing in that market");
    if (!known) reasons.push("the registry has no market record for it");
    found.push({ country: country, path: path, known: known, open: true,
      side: side, demand: { cases: ofPath.length, qty: qty, casesInCountry: demand.cases },
      supply: { verified: supplied, listings: shelf },
      missing: [
        supplied ? "" : side,
        shelf ? "" : "listing"
      ].filter(Boolean),
      score: Math.min(100, ofPath.length * 20 + (supplied ? 0 : 30) + (shelf ? 0 : 10)),
      reasons: reasons });
  };
  markets.forEach(function (one) {
    if (!one || one.active === false) return;
    add(upper(one.country, 60), lower(one.path, 20), true);
  });
  rows.forEach(function (one) {
    if (!one) return;
    add(taxonomy.of(one).country, lower(one.path, 20), false);
  });
  found.sort(function (left, right) {
    if (left.score !== right.score) return right.score - left.score;
    if (left.demand.cases !== right.demand.cases) return right.demand.cases - left.demand.cases;
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  });
  const want = wanted && typeof wanted === "object" ? wanted : null;
  const where = want ? upper(want.country, 60) : "";
  const way = want ? lower(want.path, 20) : "";
  const kept = where ? found.filter(function (one) {
    return one.country === where && (!way || one.path === way);
  }) : found;
  return kept.slice(0, GAPS);
}

/* The whole reading: a need (named, or carried by a case) and the companies that
   fit it; or one company and the open records it could serve; and, in both
   readings, the markets where demand has no verified supply. Nothing is written
   and nothing is sent. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const rows = sources && typeof sources === "object" ? sources : {};
  const context = {
    parties: Array.isArray(rows.parties) ? rows.parties : [],
    requests: Array.isArray(rows.requests) ? rows.requests : [],
    listings: Array.isArray(rows.listings) ? rows.listings : [],
    markets: Array.isArray(rows.markets) ? rows.markets : [],
    byCompany: listingsBy(rows.listings),
    now: day(body.now) || Date.now()
  };
  const partyId = text(body.partyId || body.party, 80);
  if (partyId) {
    const party = context.parties.filter(function (one) {
      return one && String(one.id || "") === partyId;
    })[0] || null;
    if (!party) return { ok: false, status: 404, error: "unknown company: " + partyId };
    const state = lower(party.status, 20);
    if (state === "rejected" || state === "suspended") {
      return { ok: false, status: 400,
        error: "this company is " + state + ": it has no open record to serve" };
    }
    const keys = taxonomy.of(party);
    const opened = opportunitiesFor(party, context);
    const spaces = gapsOf(context);
    return { ok: true, engine: "internal-rules", mode: "party",
      party: { partyId: text(party.id, 80), company: text(party.company || party.name, 160),
        kind: lower(party.kind, 20), country: keys.country, status: state,
        products: keys.products.slice(0, 6) },
      need: null, candidates: [],
      opportunities: opened, gaps: spaces,
      counts: { candidates: 0, opportunities: opened.length, gaps: spaces.length },
      filters: { partyId: partyId, kind: lower(party.kind, 20), country: keys.country,
        product: "", path: "" },
      note: NOTE, reader: text(actor.role, 20) };
  }
  const taken = needOf(body, context.requests);
  if (!taken.ok) return taken;
  const need = taken.need;
  const fits = candidates(need, context);
  const gaps = gapsOf(context);
  return { ok: true, engine: "internal-rules", mode: "need", party: null,
    need: { kind: need.kind || "any", country: need.country, category: need.category,
      product: need.product, activity: need.activity, path: need.path,
      qty: need.qty === undefined || need.qty === null ? "" : need.qty,
      currency: need.currency, caseId: need.caseId },
    candidates: fits, opportunities: [], gaps: gaps,
    counts: { candidates: fits.length, opportunities: 0, gaps: gaps.length },
    filters: { kind: need.kind, country: need.country, product: need.product,
      path: need.path, caseId: need.caseId },
    note: NOTE, reader: text(actor.role, 20) };
}

module.exports = { KINDS: KINDS, SIDE_OF: SIDE_OF, KEEP: KEEP, OPENS: OPENS, GAPS: GAPS,
  NOTE: NOTE, needOf: needOf, marketOf: marketOf, demandOf: demandOf, opensOf: opensOf,
  scoreParty: scoreParty, candidates: candidates, scoreOpportunity: scoreOpportunity,
  opportunitiesFor: opportunitiesFor, gapsOf: gapsOf, read: read };
