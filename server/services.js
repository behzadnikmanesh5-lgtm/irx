/* IRX — the service request: a quote asked of a service provider (a forwarder, a
   customs broker, an insurer, an inspector, a warehouse, a local representative),
   whose messages are approved by a person before anything is sent.

   Where one lives: one JSON record per request in the `meta` table
   (`irx:svc:<id>`), written whole with its audit line in one transaction. It is
   linked to the case it serves by `requestId` (the `REQ-…` of the trade core) and to
   the representative that asked by `repId`, so the scope guard and this file agree on
   who may read it.

   What is enforced here, not in a page:
   - a request walks one road: draft → pending_approval → approved → queued → sent →
     answered → compared → awarded, and out to cancelled; a step out of turn is refused;
   - nothing is sent without an approval by a person who may give one, and an approval
     belongs to one request: it is not a standing permission;
   - nothing is sent without a channel, and a send is one outbox row: it is never
     claimed as delivered by this file;
   - a response is recorded against the request it answered, and an unverified price
     never becomes a cost of the deal on its own;
   - a representative reads its own requests and no other, whatever id it sends. */

const crypto = require("crypto");
const rbac = require("./rbac.js");
const db = require("./db.js");
const quote = require("./quote.js");
const providers = require("./providers.js");

const PREFIX = "irx:svc:";
/* The trade paths the service kinds cover: the freight kinds are the four
   transport modes, and the category kinds are the providers' capabilities —
   a line, a forwarder, a warehouse, a port, a customs broker, an inspector,
   an insurer and a specialised provider. One list, so the services and the
   provider registry (server/providers.js) cannot disagree. */
const MODES = providers.MODES;
const KINDS = ["freight_sea", "freight_air", "freight_road", "freight_rail", "customs",
  "shipping_line", "forwarder", "warehouse", "port", "specialized",
  "insurance", "inspection", "sampling", "storage", "packing", "documents",
  "local_rep", "banking", "other"];
const STATES = ["draft", "pending_approval", "approved", "queued", "sent", "answered",
  "compared", "awarded", "cancelled"];
/* The one road, and the two ways out: a draft is cancelled, an approved request is
   not sent if the owner changes its mind. */
const MOVES = {
  draft: ["pending_approval", "cancelled"],
  pending_approval: ["approved", "draft", "cancelled"],
  approved: ["queued", "cancelled"],
  queued: ["sent", "cancelled"],
  sent: ["answered", "cancelled"],
  /* A second provider's answer is recorded while the request is answered: the
     answers are compared after they have all arrived, not one at a time. */
  answered: ["answered", "compared", "awarded", "cancelled"],
  compared: ["answered", "awarded", "cancelled"],
  awarded: [],
  cancelled: []
};

let pool = null;
const requests = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 200);
}

function amount(value) {
  const n = Number(String(value === null || value === undefined ? "" : value)
    .replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : null;
}

function idOf() {
  return "SRV-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  requests.clear();
}

async function load() {
  if (!pool) return;
  /* Read on every call, not once per process: a request written by a second
     instance, or before a restart, was invisible to a copy read once, and a save
     from that copy could overwrite it. */
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    requests.clear();
    next.forEach(function (record, id) { requests.set(id, record); });
  } catch (err) {
    console.error("[irx] service requests could not be read:", err.message);
  }
}

async function save(record, audit) {
  requests.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "service_requests",
    recordId: record.id, requestId: record.requestId || "", source: "service" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return {
    id: record.id,
    kind: record.kind,
    /* The way it travels: one of the four for a freight kind, and whatever
       the request named for any other (empty when it names none). */
    mode: record.mode || "",
    title: record.title,
    requestId: record.requestId,
    dealId: record.dealId || "",
    repId: record.repId,
    origin: record.origin,
    destination: record.destination,
    quantity: record.quantity,
    unit: record.unit,
    incoterm: record.incoterm,
    deadline: record.deadline,
    currency: record.currency,
    channel: record.channel,
    status: record.status,
    approvedBy: record.approvedBy || "",
    approvedAt: record.approvedAt || 0,
    sentAt: record.sentAt || 0,
    outboxId: record.outboxId || "",
    message: record.message,
    providers: record.providers,
    providerIds: (record.providerIds || []).slice(),
    responses: record.responses.map(function (one) { return Object.assign({}, one); }),
    awarded: record.awarded,
    history: (record.history || []).slice(0, 30),
    created: record.created,
    updated: record.updated
  };
}

/* Which requests this person may read: every one for a role that reads every row, the
   one it asked for a representative, and the ones of its own case or deal for the
   trade desk. A request that names a case or a deal is read by the account whose
   row that is, from the document rows the store hands in: the case and the deal
   carry the one owner field server/scope.js reads for those two lists. */
function mine(who, record, doc) {
  if (rbac.allows(who && who.role, "records:all")) return true;
  if (!who) return false;
  if (who.repId && record.repId === who.repId) return true;
  if (!who.id) return false;
  const source = doc && typeof doc === "object" ? doc : {};
  const id = String(who.id);
  if (record.requestId && Array.isArray(source.requests) &&
      source.requests.some(function (one) {
        return one && one.id === record.requestId && String(one.ownerId || "") === id;
      })) return true;
  if (record.dealId && Array.isArray(source.deals) &&
      source.deals.some(function (one) {
        return one && one.id === record.dealId && String(one.ownerId || "") === id;
      })) return true;
  return false;
}

async function list(who, doc) {
  await load();
  if (!who || !rbac.allows(who.role, "service:read")) {
    return { ok: false, status: 403, permission: "service:read",
      error: "this role may not read the service requests" };
  }
  const all = Array.from(requests.values()).filter(function (one) {
    return mine(who, one, doc);
  });
  return { ok: true, storage: mode(), requests: all.map(view) };
}

async function create(input, who, context) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  if (!rbac.allows(who && who.role, "service:write")) {
    return { ok: false, status: 403, permission: "service:write",
      error: "this role may not open a service request" };
  }
  const kind = text(body.kind, 40);
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "the service is one of: " + KINDS.join(", ") };
  }
  /* A freight request travels one of the four ways: the kind names it
     (freight_sea → sea) or the request names it, and a way outside the four
     is refused, never stored. Any other kind takes a mode when it names one. */
  const freight = kind.indexOf("freight_") === 0 ? kind.slice("freight_".length) : "";
  const travel = text(body.mode, 20).toLowerCase() || freight;
  if (travel && MODES.indexOf(travel) === -1) {
    return { ok: false, error: "the transport mode is one of: " + MODES.join(", ") };
  }
  const title = text(body.title, 160);
  if (title.length < 3) return { ok: false, error: "a title is required" };
  const origin = text(body.origin, 80);
  const destination = text(body.destination, 80);
  if (!destination) return { ok: false, error: "the destination is required" };
  const quantity = text(body.quantity, 40);
  const unit = text(body.unit, 20);
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "the currency is three letters" };
  /* A request referred from a deal stays on the deal's case and the deal's owner:
     the deal must exist in the document the store hands in, another account's
     deal is refused, and a case named beside it must be the deal's own case. A
     direct call with no document keeps the reference as it was given. */
  const dealId = text(body.dealId || body.deal, 80);
  const known = context && typeof context === "object" ? context : {};
  let requestId = text(body.requestId, 80);
  if (dealId && Array.isArray(known.deals)) {
    const deal = known.deals.filter(function (one) {
      return one && one.id === dealId;
    })[0];
    if (!deal) return { ok: false, status: 404, error: "unknown deal: " + dealId };
    if (!rbac.allows(who && who.role, "records:all") &&
        String(deal.ownerId || "") !== String(who.id || "")) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this deal belongs to another account" };
    }
    const dealCase = text(deal.requestId, 80);
    if (requestId && dealCase && requestId !== dealCase) {
      return { ok: false,
        error: "the deal " + dealId + " belongs to another case (" + dealCase + ")" };
    }
    if (!requestId && dealCase) requestId = dealCase;
  }
  if (requestId && Array.isArray(known.requests)) {
    const caseRow = known.requests.filter(function (one) {
      return one && one.id === requestId;
    })[0];
    if (caseRow && !rbac.allows(who && who.role, "records:all") &&
        caseRow.ownerId && String(caseRow.ownerId) !== String(who.id || "")) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this case belongs to another account" };
    }
  }
  if (requestId && requestId.indexOf("REQ-") !== 0) {
    return { ok: false, error: "a case is named REQ-…: " + requestId };
  }
  /* A representative opens a request for itself; a role that reads every row opens it
     for the case it names, and the representative it is given is the one it asks.
     A scoped account with no representative refers the request from a case or a
     deal it owns: the case and the deal were checked above for another owner. */
  const scoped = !rbac.allows(who.role, "records:all");
  const repId = scoped ? String(who.repId || "") : text(body.repId, 80);
  if (scoped && !repId && !requestId && !dealId) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this account is not linked to a representative, so it asks for nobody" };
  }
  const at = nowMs();
  /* A provider named by its id in the service-provider registry must exist:
     an unknown id is refused before a request is made, and an older free-text
     name stays a name (the registry was added after those records existed). */
  const resolvedProviders = [];
  const providerIds = [];
  const namedProviders = (Array.isArray(body.providers) ? body.providers : []).slice(0, 20)
    .map(function (one) { return text(one, 120); }).filter(Boolean);
  for (const entry of namedProviders) {
    if (/^PRV-/i.test(entry)) {
      const found = (await providers.find(entry)) || (await providers.find(entry.toUpperCase()));
      if (!found) return { ok: false, status: 404, error: "unknown provider: " + entry };
      if (resolvedProviders.indexOf(found.id) === -1) {
        resolvedProviders.push(found.id);
        providerIds.push(found.id);
      }
      continue;
    }
    if (resolvedProviders.indexOf(entry) === -1) resolvedProviders.push(entry);
  }
  const record = {
    id: idOf(),
    kind: kind,
    mode: travel,
    title: title,
    specs: text(body.specs, 1200),
    requestId: requestId,
    dealId: dealId,
    repId: repId,
    origin: origin,
    destination: destination,
    quantity: quantity,
    unit: unit,
    incoterm: text(body.incoterm, 12).toUpperCase(),
    deadline: text(body.deadline, 10),
    currency: currency,
    channel: text(body.channel, 20) || "telegram",
    status: "draft",
    approvedBy: "",
    approvedAt: 0,
    sentAt: 0,
    outboxId: "",
    message: "",
    providers: resolvedProviders,
    providerIds: providerIds,
    responses: [],
    awarded: null,
    created: at,
    /* The account that opened it, by its id: a name can be shared, and the one who
       opened a request is not the one who approves it. */
    createdBy: text(who.id, 80) || "owner",
    createdByName: text(who.accountName || who.id, 80) || "owner",
    updated: at,
    history: [{ at: at, by: text(who.accountName || who.id, 80) || "owner",
      to: "draft", note: dealId ? "the request was opened for the deal " + dealId
        : "the request was opened" }]
  };
  const audit = [entry("service.create", record, {
    requestId: requestId,
    after: { kind: kind, destination: destination, repId: repId,
      requestId: requestId, dealId: dealId },
    note: dealId ? title + " (deal " + dealId + ")" : title })];
  await save(record, audit);
  return { ok: true, request: view(record), storage: mode(), audit: audit };
}

/* The message the provider reads: what the service needs, and nothing of the buyer,
   the cost of the goods, the commission or the margin. */
function compose(record) {
  const lines = [
    "IRX — request for a service quote",
    "",
    "Service: " + record.kind.replace(/_/g, " "),
    record.mode ? "Mode: " + record.mode : "",
    "Subject: " + record.title,
    record.origin ? "From: " + record.origin : "",
    "To: " + record.destination,
    record.quantity ? "Quantity: " + record.quantity + " " + record.unit : "",
    record.incoterm ? "Delivery term: " + record.incoterm : "",
    record.deadline ? "Needed by: " + record.deadline : "",
    "Quote in: " + record.currency,
    "",
    record.specs ? "Requirements:\n" + record.specs : "",
    "",
    "Please answer with the price, the currency, the transit time, the validity of " +
      "your price and the terms of payment.",
    "",
    "IRX — International Trade"
  ].filter(function (one) { return one !== ""; });
  return lines.join("\n");
}

/* A step on the one road. The approval is a person's and belongs to this request; a
   send needs the approval and a channel; a response is recorded against the request. */
async function step(input, who, sender) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = requests.get(text(body.id, 80));
  if (!record) return { ok: false, status: 404, error: "unknown service request" };
  if (!mine(who, record)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "another representative's request is not yours" };
  }
  const to = text(body.status, 30) || "pending_approval";
  if (STATES.indexOf(to) === -1) return { ok: false, error: "unknown status" };
  /* An awarded request keeps its state: a second award reaches the rule that
     says it is already awarded (a duplicate), instead of a step out of turn. */
  if ((MOVES[record.status] || []).indexOf(to) === -1 &&
      !(to === "awarded" && record.status === "awarded")) {
    return { ok: false, error: "a request that is " + record.status + " does not become " + to };
  }
  const note = text(body.note, 300);

  if (to === "pending_approval") {
    if (!rbac.allows(who.role, "service:write")) {
      return { ok: false, status: 403, permission: "service:write",
        error: "this role may not send a request for approval" };
    }
    record.message = compose(record);
  }

  if (to === "approved") {
    /* Only the owner's or the manager's approval, and never the one who opened it. */
    if (!rbac.allows(who.role, "service:approve")) {
      return { ok: false, status: 403, permission: "service:approve",
        error: "this role may not approve a request" };
    }
    if (who.id && who.id === record.createdBy) {
      return { ok: false, error: "the request is approved by someone else than the one who opened it" };
    }
    record.approvedBy = text(who.accountName || who.id, 80) || who.role;
    record.approvedAt = nowMs();
    if (!record.message) record.message = compose(record);
  }

  if (to === "queued") {
    if (!record.approvedAt) {
      return { ok: false, error: "a request that is not approved is not queued" };
    }
    if (typeof sender !== "function") {
      return { ok: false, error: "this process cannot queue a message" };
    }
    const queued = await sender(record);
    if (!queued || !queued.ok) {
      return { ok: false, error: (queued && queued.error) || "the message was not queued" };
    }
    record.outboxId = queued.id || "";
  }

  if (to === "sent") {
    /* A send is written by the outbox, not by this file: a request is marked sent only
       when the outbox reports it, and never by a page asking for it. */
    if (record.status !== "queued") {
      return { ok: false, error: "a request that is not queued is not sent" };
    }
    if (!record.outboxId) return { ok: false, error: "there is no queued message for this request" };
    record.sentAt = nowMs();
  }

  if (to === "answered") {
    const price = amount(body.price);
    const currency = text(body.currency, 3).toUpperCase();
    if (price === null || price <= 0) return { ok: false, error: "an answer needs its price" };
    if (!/^[A-Z]{3}$/.test(currency)) return { ok: false, error: "the answer needs its currency" };
    record.responses.unshift({
      /* A second answer in the same millisecond is a second answer, not the
         first one again: the id carries its own random part, so an award that
         names the first answer never finds the second one beside it. */
      id: "ANS-" + nowMs().toString(36).toUpperCase() + "-" +
        crypto.randomBytes(2).toString("hex").toUpperCase(),
      provider: text(body.provider, 120),
      price: price,
      currency: currency,
      unit: text(body.unit, 20),
      days: amount(body.days) || 0,
      validUntil: text(body.validUntil, 10),
      payment: text(body.payment, 120),
      note: note,
      at: nowMs(),
      /* A price that arrived in a message is not a verified cost of the deal: it is a
         response, and the cost file decides when it becomes one. */
      verified: false
    });
  }

  if (to === "awarded") {
    if (!rbac.allows(who.role, "service:award")) {
      return { ok: false, status: 403, permission: "service:award",
        error: "this role may not award a service request" };
    }
    const chosen = text(body.responseId, 80);
    const found = record.responses.filter(function (one) { return one.id === chosen; })[0];
    if (!found) return { ok: false, error: "name the answer that was chosen" };
    if (!note) return { ok: false, error: "an award needs its reason" };
    if (record.awarded) return { ok: false, duplicate: true, error: "this request is already awarded" };
    record.awarded = { responseId: chosen, provider: found.provider, price: found.price,
      currency: found.currency, reason: note, by: text(who.accountName || who.id, 80) || who.role,
      at: nowMs() };
  }

  if (to === "cancelled") {
    if (!note) return { ok: false, error: "a cancelled request needs its reason" };
  }

  const before = record.status;
  record.status = to;
  record.updated = nowMs();
  record.history.unshift({ at: record.updated, by: text(who.accountName || who.id, 80) || who.role,
    from: before, to: to, note: note });
  const audit = [entry("service." + to, record, { before: { status: before },
    after: { status: to }, note: note })];
  await save(record, audit);
  return { ok: true, request: view(record), storage: mode(), audit: audit };
}

/* The answers compared on the request's own basis: the currency, the delivery term and
   the quantity it asked for. The comparison chooses nobody. */
async function compare(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = requests.get(text(body.id, 80));
  if (!record) return { ok: false, status: 404, error: "unknown service request" };
  if (!mine(who, record)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "another representative's request is not yours" };
  }
  if (!rbac.allows(who.role, "service:read")) {
    return { ok: false, status: 403, permission: "service:read",
      error: "this role may not read the service requests" };
  }
  if (!record.responses.length) {
    return { ok: false, error: "no answer has arrived yet" };
  }
  const basis = { currency: record.currency, unit: record.unit || "",
    incoterm: record.incoterm || "", destCountry: record.destination,
    qty: amount(record.quantity) || record.quantity };
  const compared = quote.compare(record.responses.map(function (one) {
    /* A service answer is its price: it carries no separate freight, insurance or
       document lines, so those are zero here and the total is the answer's own
       price — not an "unknown" that hides the cheapest answer. */
    return { id: one.id, supplierId: one.provider, price: one.price,
      currency: one.currency, unit: one.unit || basis.unit, qty: basis.qty,
      incoterm: basis.incoterm, validUntil: 0, destCountry: basis.destCountry,
      freight: 0, insurance: 0, packingCost: 0, handling: 0, documentsCost: 0 };
  }), basis, [], nowMs());
  return { ok: true, id: record.id, status: record.status, basis: compared.basis,
    offers: compared.offers, cheapest: compared.cheapest, choice: null };
}

/* The line an award puts into the deal's cost file: the chosen answer, as an
   **estimated** cost, linked to the request it came from. Nothing becomes a verified
   cost by an award: a person verifies it, against its document, as every line is. */
const CATEGORY = {
  freight_sea: "freight", freight_air: "freight", freight_road: "freight",
  freight_rail: "freight", shipping_line: "freight", forwarder: "freight",
  warehouse: "storage", port: "storage", specialized: "other",
  insurance: "insurance", customs: "customs",
  documents: "documents", storage: "storage", packing: "packing",
  inspection: "inspection", sampling: "inspection", local_rep: "agent",
  banking: "banking", other: "other"
};

async function find(id) {
  await load();
  return requests.get(text(id, 80)) || null;
}

function costLine(record, who) {
  if (!record) return { ok: false, error: "unknown service request" };
  if (!rbac.allows(who && who.role, "cost:write")) {
    return { ok: false, status: 403, permission: "cost:write",
      error: "this role may not write a cost line" };
  }
  if (record.status !== "awarded" || !record.awarded) {
    return { ok: false,
      error: "only an awarded service request is a cost of the deal: this one is " + record.status };
  }
  if (!record.requestId) {
    return { ok: false,
      error: "this request is not linked to a case, so no deal's cost can take it" };
  }
  return { ok: true, requestId: record.requestId, line: {
    category: CATEGORY[record.kind] || "other",
    description: "IRX service " + record.kind.replace(/_/g, " ") + ": " + record.title,
    provider: record.awarded.provider,
    country: record.destination,
    basis: "fixed",
    amount: String(record.awarded.price),
    currency: record.awarded.currency,
    unit: record.unit,
    /* The link: the cost of the deal and the answer of the service request are one
       fact, and the page reads which request it came from. */
    serviceId: record.id,
    source: "the awarded service request " + record.id,
    note: record.awarded.reason
  } };
}

function forget() {
  requests.clear();
}

module.exports = {
  KINDS: KINDS,
  MODES: MODES,
  STATES: STATES,
  MOVES: MOVES,
  mode: mode,
  attach: attach,
  load: load,
  view: view,
  mine: mine,
  list: list,
  create: create,
  compose: compose,
  step: step,
  compare: compare,
  find: find,
  costLine: costLine,
  forget: forget,
  PREFIX: PREFIX
};
