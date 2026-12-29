/* IRX — the central opportunity view: one case read together with its buyer,
   product, suppliers, logistics providers, introductions, negotiations, deals
   and actual commission receipts.

   Why it is a view and not a second record: the case (`server/request.js`), its
   offers, the negotiation threads, the disclosures, the service requests, the
   logistics referrals, the deals and the collection ledgers are already durable
   records, each with its own owner and audit line. Copying them into another
   record would create two versions of the truth. This file joins them by their
   own ids, and nothing is written here.

   What is enforced, not in a page:
   - every supplier is kept apart: its own offers, negotiation threads, deal and
     collection ledger; two suppliers' money never adds into one total;
   - every logistics provider is kept apart the same way, by the service request
     or referral that names it;
   - a match, an introduction or an eligibility is not a completed transaction:
     `outcome` becomes `transaction` only when a deal on the case is closed, and
     even then the collected money is the ledger's actual collection, not the
     commission due;
   - only a role that reads every row sees the buyer, suppliers and providers;
     every reading carries no contact detail, no bank detail and no private
     message body. */

const registry = require("./registry.js");
const products = require("./products.js");
const requestRules = require("./request.js");

const OUTCOMES = ["open", "matched", "introduced", "negotiated", "transaction", "lost"];

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function nameOf(party) {
  return text(party && (party.company || party.name), 160);
}

function matchProduct(name, category, list) {
  let best = null;
  (Array.isArray(list) ? list : []).forEach(function (one) {
    if (!one) return;
    const got = products.compare({ name: name, category: category || "" }, one);
    if (!best || got.score > best.score) best = { product: one, score: got.score, basis: got.basis };
  });
  return best && best.score >= products.PROBABLE_MATCH ? best : null;
}

function supplierKeyOf(deal) {
  if (!deal) return "";
  return text(deal.supplierId || "", 80) ||
    "name:" + registry.normalName(deal.supplierName || deal.supplier || "");
}

function supplierKeyForParty(party, supplier) {
  const id = text(party && party.id, 80) || text(supplier && supplier.id, 80);
  if (id) return id;
  return "name:" + registry.normalName(nameOf(party) || text(supplier && supplier.name, 160));
}

function dealTotals(ledger) {
  if (!ledger) return null;
  const events = Array.isArray(ledger.events) ? ledger.events : [];
  let collected = 0;
  let refunds = 0;
  let tax = 0;
  let passThrough = 0;
  events.forEach(function (one) {
    if (!one) return;
    if (one.kind === "collection") {
      collected += Number(one.amount) || 0;
      tax += Number(one.tax) || 0;
      passThrough += Number(one.passThrough) || 0;
    } else if (one.kind === "refund") refunds += Number(one.amount) || 0;
    else if (one.kind === "chargeback") refunds += Number(one.amount) || 0;
  });
  const net = collected - tax - refunds - passThrough;
  return {
    currency: text(ledger.currency, 3).toUpperCase(),
    due: Number(ledger.due) || 0,
    collected: collected,
    refunds: refunds,
    tax: tax,
    passThrough: passThrough,
    net: net,
    settled: collected > 0 && net > 0 && Number(ledger.due) > 0 && collected >= Number(ledger.due)
  };
}

function negotiationView(one) {
  return {
    id: text(one && one.id, 80),
    requestId: text(one && one.requestId, 80),
    supplierId: text(one && one.supplierId, 80),
    status: text(one && one.status, 20) || "open",
    events: Array.isArray(one && one.events) ? one.events.length : 0,
    updated: Number(one && one.updated) || 0
  };
}

function view(input, context) {
  const body = input && typeof input === "object" ? input : {};
  const ctx = context && typeof context === "object" ? context : {};
  const caseId = text(body.caseId || body.id, 80);
  if (!caseId) return { ok: false, status: 400, error: "name the opportunity: caseId" };
  if (caseId.indexOf("REQ-") !== 0) {
    return { ok: false, status: 400, error: "an opportunity is a case id: REQ-…" };
  }
  const requests = Array.isArray(ctx.requests) ? ctx.requests : [];
  const request = requests.filter(function (one) { return one && one.id === caseId; })[0] || null;
  if (!request) return { ok: false, status: 404, error: "unknown opportunity: " + caseId };
  const parties = Array.isArray(ctx.parties) ? ctx.parties : [];
  const partyById = {};
  parties.forEach(function (one) { if (one && one.id) partyById[one.id] = one; });
  const buyers = Array.isArray(ctx.buyers) ? ctx.buyers : [];
  const buyerRow = request.buyerId
    ? buyers.filter(function (one) { return one && one.id === request.buyerId; })[0] || null
    : null;
  const buyerParty = request.partyId ? partyById[request.partyId] || null : null;
  const buyer = {
    partyId: request.partyId || (buyerParty && buyerParty.id) || "",
    buyerId: request.buyerId || (buyerRow && buyerRow.id) || "",
    name: text((buyerParty && nameOf(buyerParty)) || (buyerRow && buyerRow.company) ||
      request.buyer, 160),
    country: text((buyerParty && buyerParty.country) ||
      (buyerRow && buyerRow.country && (buyerRow.country.en || buyerRow.country.fa)) ||
      request.destCountry, 80)
  };
  const productMatch = matchProduct(request.product, request.category, ctx.products);
  const offersList = Array.isArray(ctx.offers) ? ctx.offers : [];
  const requestOffers = Array.isArray(request.offers) ? request.offers : [];
  const allOffers = offersList.concat(requestOffers).filter(function (one, index, list) {
    return one && one.id && list.findIndex(function (two) { return two && two.id === one.id; }) === index;
  });
  const deals = Array.isArray(ctx.deals) ? ctx.deals : [];
  const ledgers = Array.isArray(ctx.collections) ? ctx.collections : [];
  const ledgerByDeal = {};
  ledgers.forEach(function (one) { if (one && one.dealId) ledgerByDeal[one.dealId] = one; });
  const requestSuppliers = Array.isArray(request.suppliers) ? request.suppliers : [];
  const supplierRows = [];
  const supplierKeys = {};
  requestSuppliers.forEach(function (one) {
    const party = one && one.id ? partyById[one.id] || null : null;
    const key = supplierKeyForParty(party, one);
    if (!key || supplierKeys[key]) return;
    supplierKeys[key] = true;
    supplierRows.push({ party: party, id: key, row: one || {} });
  });
  allOffers.forEach(function (one) {
    const id = text(one.supplierId, 80);
    if (!id || supplierKeys[id]) return;
    supplierKeys[id] = true;
    supplierRows.push({ party: partyById[id] || null, id: id, row: {} });
  });
  const dealsByKey = {};
  const unassignedDeals = [];
  deals.filter(function (one) { return one && one.requestId === caseId; }).forEach(function (deal) {
    const key = supplierKeyOf(deal);
    if (key && supplierKeys[key]) {
      if (!dealsByKey[key]) dealsByKey[key] = [];
      dealsByKey[key].push(deal);
    } else if (deal.offerId) {
      const offer = allOffers.filter(function (one) { return one && one.id === deal.offerId; })[0];
      const offerKey = offer ? text(offer.supplierId, 80) : "";
      if (offerKey && supplierKeys[offerKey]) {
        if (!dealsByKey[offerKey]) dealsByKey[offerKey] = [];
        dealsByKey[offerKey].push(deal);
      } else unassignedDeals.push(deal);
    } else unassignedDeals.push(deal);
  });
  const negotiations = Array.isArray(ctx.negotiations) ? ctx.negotiations : [];
  const services = Array.isArray(ctx.services) ? ctx.services : [];
  const shipments = Array.isArray(ctx.shipments) ? ctx.shipments : [];
  const providers = Array.isArray(ctx.providers) ? ctx.providers : [];
  const providerById = {};
  providers.forEach(function (one) { if (one && one.id) providerById[one.id] = one; });
  const referrals = Array.isArray(ctx.referrals) ? ctx.referrals : [];
  const disclosures = Array.isArray(ctx.disclosures) ? ctx.disclosures : [];
  const suppliers = supplierRows.map(function (entry) {
    const party = entry.party;
    const id = entry.id;
    const offers = allOffers.filter(function (one) {
      return one && (String(one.supplierId || "") === id ||
        (party && one.supplierName && registry.normalName(one.supplierName) === registry.normalName(nameOf(party))));
    }).map(function (one) {
      return { id: one.id || "", no: one.no || "", price: one.price, currency: one.currency || "",
        qty: one.qty || "", unit: one.unit || "", incoterm: one.incoterm || "",
        status: one.status || "received", version: Number(one.version) || 1 };
    });
    const supplierDeals = (dealsByKey[id] || []).map(function (deal) {
      const ledger = ledgerByDeal[deal.id] || null;
      const totals = dealTotals(ledger);
      return {
        id: deal.id, stage: deal.stage || "", product: deal.product || "",
        value: Number(deal.value) || 0, commission: Number(deal.commission) || 0,
        fee: Number(deal.fee) || 0, status: deal.status || "",
        closed: deal.stage === "closed",
        ledger: totals,
        note: "a deal is not a receipt: collected money comes from the ledger only"
      };
    });
    const supplierNegotiations = negotiations.filter(function (one) {
      return one && one.requestId === caseId && String(one.supplierId || "") === id;
    }).map(negotiationView);
    return {
      supplierId: id, partyId: party ? party.id : id,
      name: text((party && nameOf(party)) || entry.row.name || entry.row.company || id, 160),
      country: text(party && party.country, 80),
      status: text(party && party.status, 20) || text(entry.row.status, 20) || "",
      verified: Boolean(party && party.status === "verified"),
      offers: offers,
      negotiation: supplierNegotiations,
      deals: supplierDeals,
      collectedByCurrency: supplierDeals.reduce(function (out, one) {
        if (!one.ledger) return out;
        const code = one.ledger.currency || "UNKNOWN";
        out[code] = (out[code] || 0) + (Number(one.ledger.collected) || 0);
        return out;
      }, {})
    };
  });
  const dealIds = deals.filter(function (one) {
    return one && one.requestId === caseId;
  }).map(function (one) { return one.id; });
  const logisticsServices = services.filter(function (one) {
    return one && (one.requestId === caseId ||
      (one.dealId && dealIds.indexOf(one.dealId) !== -1));
  }).map(function (one) {
    return {
      id: one.id, kind: one.kind || "", mode: one.mode || "", title: one.title || "",
      status: one.status || "draft", requestId: one.requestId || "", dealId: one.dealId || "",
      providers: (one.providerIds || []).map(function (pid) {
        const provider = providerById[pid] || null;
        return { providerId: pid, name: text(provider && provider.name, 160),
          country: text(provider && provider.country, 80),
          kinds: provider && Array.isArray(provider.kinds) ? provider.kinds.slice() : [] };
      }),
      legacyProviderNames: (one.providers || []).filter(function (name) {
        return typeof name === "string" && !/^PRV-/i.test(name);
      }),
      awarded: one.awarded || null,
      note: "IRX requests and introduces; the provider prices, contracts and performs"
    };
  });
  const logisticsShipments = shipments.filter(function (one) {
    return one && dealIds.indexOf(one.dealId) !== -1;
  }).map(function (one) {
    return { id: one.id, dealId: one.dealId, mode: one.mode, carrier: one.carrier || "",
      origin: one.origin || "", destination: one.destination || "",
      status: one.status, updated: Number(one.updated) || 0,
      simulated: (one.events || []).some(function (event) { return event && event.simulated === true; }) };
  });
  const serviceIds = logisticsServices.map(function (one) { return one.id; });
  const logisticsReferrals = referrals.filter(function (one) {
    if (!one) return false;
    if (one.opportunityId) return one.opportunityId === caseId;
    return Boolean(one.serviceId && serviceIds.indexOf(one.serviceId) !== -1);
  }).map(function (one) {
    return { id: one.id, providerId: one.providerId, providerName: one.providerName || "",
      basis: one.basis, expectedMinor: Number(one.expectedMinor) || 0,
      receivedMinor: Number(one.receivedMinor) || 0, currency: one.currency,
      status: one.status, disclosureId: one.disclosureId || "",
      note: "introduction and referral only; not a shipment or a transaction" };
  });
  const introductions = disclosures.filter(function (one) {
    return one && one.subjectKind === "request" && one.subjectId === caseId;
  }).map(function (one) {
    return { id: one.id, subjectKind: one.subjectKind, subjectId: one.subjectId,
      fields: (one.fields || []).slice(), recipient: one.recipient || "",
      purpose: one.purpose || "", held: Boolean(one.held),
      level: one.level || "", stage: one.stage || "",
      review: one.review ? { decision: one.review.decision, at: one.review.at,
        by: one.review.by } : null, at: Number(one.at) || 0 };
  });
  const partyIds = {};
  if (request.partyId) partyIds[request.partyId] = true;
  supplierRows.forEach(function (one) { if (one && one.id) partyIds[one.id] = true; });
  const ownerAuthorizations = (Array.isArray(ctx.releases) ? ctx.releases : [])
    .filter(function (one) {
      return one && (partyIds[one.subjectId] || partyIds[one.recipientId]);
    }).map(function (one) {
      return { id: one.id, subjectId: one.subjectId || "", subjectCompany: one.subjectCompany || "",
        recipientId: one.recipientId || "", recipientCompany: one.recipientCompany || "",
        fields: (one.fields || []).slice(), purpose: one.purpose || "",
        status: one.status || "released", at: Number(one.at) || 0 };
    });
  const validIntroductions = introductions.filter(function (one) {
    return !one.held && !(one.review && one.review.decision === "reject");
  });
  const activeReferrals = logisticsReferrals.filter(function (one) {
    return one.status !== "cancelled";
  });
  const closedDeal = suppliers.some(function (one) {
    return one.deals.some(function (deal) { return deal.closed; });
  });
  const hasIntroduction = validIntroductions.length > 0 ||
    ownerAuthorizations.length > 0 || activeReferrals.length > 0;
  const hasNegotiation = suppliers.some(function (one) {
    return one.offers.length > 0 || one.negotiation.length > 0 || one.deals.length > 0;
  });
  const caseOutcome = request.result && request.result.outcome
    ? String(request.result.outcome) : "";
  const lostCase = request.status === "lost" || request.status === "cancelled" ||
    (request.status === "closed" && caseOutcome !== "completed");
  const outcome = (closedDeal || (request.status === "closed" && caseOutcome === "completed"))
    ? "transaction" : (lostCase ? "lost" :
      (hasNegotiation ? "negotiated" : (hasIntroduction ? "introduced" :
        (productMatch || suppliers.length ? "matched" : "open"))));
  const anyReceipt = suppliers.some(function (one) {
    return one.deals.some(function (deal) {
      return deal.ledger && Number(deal.ledger.collected) > 0;
    });
  }) || logisticsReferrals.some(function (one) {
    return Number(one.receivedMinor) > 0;
  });
  return {
    ok: true,
    opportunity: {
      id: request.id, code: request.code || request.id,
      product: { name: request.product || "",
        canonicalId: productMatch ? productMatch.product.id : "",
        canonicalName: productMatch ? productMatch.product.name : "",
        confidence: productMatch ? productMatch.score : 0 },
      qty: request.qty === undefined ? "" : request.qty, unit: request.unit || "",
      currency: request.currency || "", path: request.path || "",
      destination: request.destCountry || "", status: request.status || "received",
      step: request.step === undefined ? 0 : request.step,
      progress: requestRules.progress(request),
      buyer: buyer,
      suppliers: suppliers,
      logistics: {
        services: logisticsServices,
        shipments: logisticsShipments,
        referrals: logisticsReferrals
      },
      introductions: introductions,
      ownerAuthorizations: ownerAuthorizations,
      unassignedDeals: unassignedDeals.map(function (one) {
        return { id: one.id, stage: one.stage || "", note: "a deal not linked to a named supplier" };
      }),
      outcome: outcome,
      completedTransaction: outcome === "transaction",
      actualCommissionReceipt: anyReceipt,
      counts: {
        suppliers: suppliers.length,
        offers: suppliers.reduce(function (sum, one) { return sum + one.offers.length; }, 0),
        deals: suppliers.reduce(function (sum, one) { return sum + one.deals.length; }, 0),
        negotiations: suppliers.reduce(function (sum, one) { return sum + one.negotiation.length; }, 0),
        logisticsServices: logisticsServices.length,
        shipments: logisticsShipments.length,
        referrals: logisticsReferrals.length,
        introductions: introductions.length,
        ownerAuthorizations: ownerAuthorizations.length
      }
    },
    outcomes: OUTCOMES.slice(),
    note: "one central opportunity view over the durable case, offers, negotiations, " +
      "disclosures, service requests, referrals, deals and collection ledgers; each " +
      "supplier's and provider's records stay apart, and a match or introduction is " +
      "never counted as a completed transaction or as a receipt"
  };
}

function forget() {
  /* Nothing is kept here: the view reads the records it is handed. */
}

module.exports = { OUTCOMES: OUTCOMES, view: view, dealTotals: dealTotals, forget: forget };
