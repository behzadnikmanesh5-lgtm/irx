/* IRX — the buyers and the suppliers: one company each, their verification, and
   what they are linked to. It is the one central registry of companies
   (OD-18): a discovered lead is promoted into it, a representative registers
   into it, and every candidate is compared with it before a record is made.

   Where it lives: one JSON record per company in the `meta` table under
   `irx:party:<id>`, written whole with its audit line in one transaction, the
   same shape the representative registry uses.

   What is enforced here, not in a page:
   - a company is `buyer` or `supplier` (`kind`), and a party is not a second
     copy of an account: an account names the party it acts for (`partyId`), and
     a party lists the accounts and the cases that are its own;
   - one company is registered once (`server/registry.js`): a definite duplicate
     is refused with 409, a probable duplicate goes to the manager's review
     (202) and no record, attribution or commission is made until the manager
     approves; a review the manager approved (`reviewId`) registers it, and a
     claim of `meta` stops two simultaneous registrations from making two
     records;
   - who registered the company is kept (`registeredBy`: ai, manager,
     representative, owner, trade): a company AI or the manager registered earns
     no representative's introduction commission;
   - the company's verification and each product's verification are separate: a
     verified company carries no verified product, and a product is verified one
     at a time;
   - the contact details are private: they are shown to the owner, the manager
     and compliance, and no other role receives them in any answer;
   - every act is written to the audit trail with the record. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const registry = require("./registry.js");
const acquisition = require("./acquisition.js");
const costing = require("./costing.js");
const requestRules = require("./request.js");
const taxonomy = require("./taxonomy.js");
const members = require("./members.js");

const PREFIX = "irx:party:";
/* The claim of one promoted lead: a lead is turned into one party record, also
   when two promotions of it arrive at the same moment. It is not the company
   claim, so promoting a lead never takes the claim of the company's name. */
const PROMOTE_PREFIX = "irx:leadpromote:";
/* One registry for the whole trade: the buyer, the supplier, the service
   provider and the forwarder are one record with a kind, the same keys and the
   same rules — a provider is not a second registry beside the buyer's. */
const KINDS = ["buyer", "supplier", "provider", "forwarder"];
const KIND_PREFIX = { buyer: "BUY", supplier: "SUP", provider: "PRV", forwarder: "FWD" };
const STATUSES = ["registered", "under_review", "verified", "rejected", "suspended"];
const PRIVATE_ROLES = ["owner", "manager", "compliance"];

let pool = null;
const parties = new Map();
const claims = new Set();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function strings(value, max, limit) {
  const list = Array.isArray(value) ? value : (text(value, 400) ? [value] : []);
  return list.map(function (one) { return text(one, max || 120); }).filter(Boolean)
    .slice(0, limit || 40);
}

function idOf(kind) {
  return (KIND_PREFIX[kind] || "PTY") + "-" +
    nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  parties.clear();
  claims.clear();
}

async function load(strict) {
  if (!pool) return;
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    parties.clear();
    next.forEach(function (record, id) { parties.set(id, record); });
  } catch (err) {
    console.error("[irx] the parties could not be read:", err.message);
    if (strict) throw err;
  }
}

async function save(record, audit) {
  parties.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

/* One key claimed once, in memory or in the `meta` table of the database:
   the primary key is the lock two requests and two instances share. */
async function takeClaim(key) {
  if (!key) return { ok: false, error: "the claim has no key" };
  if (!pool) {
    if (claims.has(key)) return { ok: false, duplicate: true, key: key };
    claims.add(key);
    return { ok: true, key: key, store: null };
  }
  try {
    const taken = await db.claimMeta(pool, key, mode());
    if (!taken) return { ok: false, duplicate: true, key: key };
    return { ok: true, key: key, store: pool };
  } catch (err) {
    console.error("[irx] the claim could not be kept:", err.message);
    return { ok: false, storage: true, status: 500,
      error: "the registry claim could not be kept" };
  }
}

async function dropClaim(hold) {
  if (!hold || hold.ok !== true || !hold.key) return;
  if (!hold.store) { claims.delete(hold.key); return; }
  try {
    await db.deleteMeta(hold.store, hold.key);
  } catch (err) {
    console.error("[irx] the claim could not be released:", err.message);
  }
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "parties",
    recordId: record.id, source: "party" }, extra || {});
}

function everything(who) {
  /* `system` is the internal reader of the matching engine: it reads every
     company and never the private contact — PRIVATE_ROLES does not name it. */
  if (who && who.role === "system") return true;
  return rbac.allows(who && who.role, "records:all");
}

function deniedOwn(why) {
  return { ok: false, status: 403, permission: "records:own", error: why };
}

function redactedCheck() {
  return { ok: true, storage: mode(), detailed: false, redacted: true,
    note: "the duplicate check details are available to roles that may read the whole registry" };
}

function redactedReview(record) {
  if (!record) return null;
  return { id: text(record.id, 80), kind: text(record.kind, 20),
    status: text(record.status, 20), at: Number(record.at) || 0,
    decidedAt: Number(record.decidedAt) || 0 };
}

function redactedDuplicate() {
  return { ok: false, duplicate: true, status: 409, redacted: true,
    error: "this company was not registered as new; an authorized role can review the registry match" };
}

/* The case or deal ids of the rows this account owns, from the document rows
   the store hands in: a request or a deal is the account's own by `ownerId`,
   the one rule server/scope.js reads for those two lists. */
function ownedIds(rows, who) {
  const id = text(who && who.id, 80);
  const out = {};
  if (!id) return out;
  (Array.isArray(rows) ? rows : []).forEach(function (one) {
    if (one && one.id && String(one.ownerId || "") === id) out[String(one.id)] = true;
  });
  return out;
}

function ownLinked(linked, rows, who) {
  const mine = ownedIds(rows, who);
  return (Array.isArray(linked) ? linked : []).filter(function (one) {
    return mine[String(one)] === true;
  });
}

/* The cases of this company that the account owns: the ones the company's record
   already links, and the ones the account opened for this company by naming it in
   `partyId` even before a link is written. */
function ownRequestsFor(record, who, doc) {
  const own = ownLinked(record.requests, doc && doc.requests, who);
  const id = text(who && who.id, 80);
  const seen = {};
  own.forEach(function (one) { seen[String(one)] = true; });
  (Array.isArray(doc && doc.requests) ? doc.requests : []).forEach(function (one) {
    if (!one || !one.id || !id) return;
    if (String(one.partyId || "") !== String(record.id)) return;
    if (String(one.ownerId || "") !== id) return;
    if (seen[String(one.id)]) return;
    seen[String(one.id)] = true;
    own.push(String(one.id));
  });
  return own;
}

/* May this person read this company? A role that reads every row reads every
   company. Any other account reads the company it acts for — the account in
   `accounts`, or the party the session names as its own — and a company whose
   case or deal it owns, and no other: another account's company is not read
   through a direct id. */
function sees(record, who, doc) {
  if (!record) return false;
  if (everything(who)) return true;
  const id = text(who && who.id, 80);
  if (id && (record.accounts || []).indexOf(id) !== -1) return true;
  if (who && who.partyId && String(who.partyId) === String(record.id)) return true;
  if (id && ownRequestsFor(record, who, doc).length) return true;
  if (id && ownLinked(record.deals, doc && doc.deals, who).length) return true;
  return false;
}

/* The public face of a company: the contact details only for the roles that may
   see them, and for any other account only the links that are its own — its own
   account id, its own cases and its own deals — never another account's id and
   never its history. A role that may not see the contact is told it is
   withheld, never given an empty string that reads like "we have no contact". */
function view(record, who, doc) {
  if (!record) return null;
  const priv = PRIVATE_ROLES.indexOf(text(who && who.role, 20)) !== -1;
  const all = everything(who);
  const id = text(who && who.id, 80);
  const out = { id: record.id, kind: record.kind, company: record.company,
    officialName: record.officialName || record.company,
    /* The name the public sees instead of the company's own name: an alias the
       company chose, empty until it writes one. */
    publicAlias: record.publicAlias || "",
    aliases: (record.aliases || []).slice(0, 20),
    website: record.website || "",
    domain: registry.domainOf(record.website || ""),
    registryIds: registry.idsOf(record),
    registeredBy: record.registeredBy || "",
    relatedTo: (record.relatedTo || []).slice(0, 20),
    group: record.group || "", category: record.category || "",
    subcategory: record.subcategory || "",
    country: record.country, city: record.city, sector: record.sector,
    activity: record.activity || record.sector || "",
    /* The four keys of the one taxonomy, the same words a case, a listing and
       an offer carry. */
    taxonomy: taxonomy.of(record),
    status: record.status, path: record.path || "",
    levels: (record.levels || []).slice(),
    certificates: (record.certificates || []).slice(),
    products: record.products.map(function (one) {
      return Object.assign({}, one);
    }),
    accounts: all ? record.accounts.slice()
      : (id && record.accounts.indexOf(id) !== -1 ? [id] : []),
    requests: all ? record.requests.slice()
      : ownRequestsFor(record, who, doc),
    deals: all ? (record.deals || []).slice()
      : ownLinked(record.deals, doc && doc.deals, who),
    created: record.created, updated: record.updated,
    history: all ? (record.history || []).slice(0, 20)
      : (record.history || []).filter(function (one) {
        return one && id && String(one.by || "") === id;
      }).slice(0, 20) };
  if (priv) out.contact = Object.assign({}, record.contact);
  else out.contact = null;
  const rawProfile = record.profile && typeof record.profile === "object" ? record.profile : {
    tradingName: "", registrationCountry: record.country || "",
    registrationNumber: "",
    address: "", city: record.city || "", region: "", postalCode: "",
    website: record.website || "",
    representativeName: (record.contact && record.contact.name) || "",
    representativePosition: "",
    businessEmail: (record.contact && record.contact.email) || "",
    businessPhone: (record.contact && record.contact.phone) || "",
    businessActivities: record.activity ? [record.activity] : [],
    productsServices: (record.products || []).map(function (one) { return one.name; }),
    preferredLanguage: ""
  };
  if (priv) out.profile = Object.assign({}, rawProfile);
  else out.profile = {
    tradingName: rawProfile.tradingName || "",
    registrationCountry: rawProfile.registrationCountry || record.country || "",
    businessActivities: (rawProfile.businessActivities || []).slice(),
    productsServices: (rawProfile.productsServices || []).slice(),
    preferredLanguage: rawProfile.preferredLanguage || ""
  };
  out.language = rawProfile.preferredLanguage || "";
  return out;
}

/* The member's own company profile: the same record, read whole for the account
   that acts for it; never another company's contact. */
function selfView(record) {
  return view(record, { id: "", role: "owner" }, null);
}

/* The companies this person may read: every one for a role that reads every
   row, and for any other account only its own rows. A filter names the kind of
   the party or one of the four taxonomy keys and narrows only what the caller
   may already read: another account's company is never found by a filter. */
async function list(who, doc, input) {
  await load();
  const q = input && typeof input === "object" ? input : {};
  const kind = text(q.kind, 20).toLowerCase();
  if (kind && KINDS.indexOf(kind) === -1) {
    return { ok: false, status: 400, error: "the kind is one of: " + KINDS.join(", ") };
  }
  const f = taxonomy.filter(q);
  const all = Array.from(parties.values());
  const rows = (everything(who) ? all : all.filter(function (one) {
    return sees(one, who, doc);
  })).filter(function (one) {
    if (kind && one.kind !== kind) return false;
    return taxonomy.matches(one, f);
  });
  return { ok: true, storage: mode(), kinds: KINDS.slice(), filters: f,
    parties: rows.map(function (one) {
      return view(one, who, doc);
    }) };
}

/* Raw records for the central registry check (server/registry.js), without a
   view: every field is compared, including the private contact. */
async function every() {
  await load(true);
  return Array.from(parties.values());
}

/* One company is registered once. A candidate is compared with the whole
   central registry — the parties and the discovered leads — and the answer is
   `definite` (refused 409), `probable` (the manager's review, 202) or `new`. A
   review the manager approved registers the company; a lead being promoted
   (`fromLead`) is not compared with itself and keeps the lead's claim. */
async function create(input, who) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  const detailed = everything(actor);
  const kind = text(body.kind, 20);
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, error: "a party is a buyer, a supplier, a provider or a forwarder" };
  }
  const company = text(body.company || body.officialName || body.legalName, 160);
  if (company.length < 2) return { ok: false, error: "the company name is required" };
  /* The name the public sees instead of the company's own name: an alias the
     company chose; empty until it writes one, and never a second company name
     in the duplicate check. */
  const publicAlias = text(body.publicAlias, 80);
  const nestedProfile = body.profile && typeof body.profile === "object" ? body.profile : {};
  const rawCountry = text(body.country, 2) || text(body.registrationCountry, 2) ||
    text(nestedProfile.registrationCountry, 2) || text(nestedProfile.country, 2);
  const country = rawCountry.toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return { ok: false, error: "a country is two letters: IR, AE, TR…" };
  /* A trade path, when the company states one, is one of the four of
     server/request.js; a delivery level is one of the Incoterms list of
     server/costing.js. A word outside either list is refused, never stored. */
  const path = text(body.path, 20).toLowerCase();
  if (path && requestRules.PATHS.indexOf(path) === -1) {
    return { ok: false, error: "the trade path is one of: " + requestRules.PATHS.join(", ") };
  }
  const delivery = costing.deliveryLevels(body.levels !== undefined ? body.levels : body.incoterms);
  if (!delivery.ok) return { ok: false, error: delivery.error };
  const certificates = strings(body.certificates, 80, 20);
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const actorRole = text(actor.role, 20);
  const byRole = actorRole === "owner" ? "owner" : (actorRole === "manager" ? "manager"
    : (actorRole === "trade" ? "trade" : (actorRole === "sales" ? "representative" : "unknown")));
  let registeredBy = text(body.registeredBy, 40).toLowerCase();
  if (!registeredBy) registeredBy = byRole;
  if (registry.REGISTERED_BY.indexOf(registeredBy) === -1) registeredBy = "unknown";

  const candidate = { kind: kind, company: company, officialName: text(body.officialName, 160),
    aliases: strings(body.aliases, 120, 20), country: country,
    city: text(body.city, 80) || text(nestedProfile.city, 80),
    website: text(body.website || body.domain, 300) || text(nestedProfile.website, 300),
    registryIds: strings(body.registryIds, 80, 20),
    contact: body.contact && typeof body.contact === "object" ? body.contact : {},
    sector: text(body.sector, 80) || text(body.area, 80) || text(body.activity, 80),
    category: text(body.category, 60), products: strings(body.products, 120, 40),
    services: strings(body.services, 120, 40), relatedTo: strings(body.relatedTo, 120, 20) };
  const cleanedProfile = members.cleanCompanyProfile(body, {}, {
    country: country, city: candidate.city, website: candidate.website, contact: candidate.contact });
  if (!cleanedProfile.ok) return { ok: false, status: 400, error: cleanedProfile.error };
  const profile = cleanedProfile.profile;
  if (profile.registrationNumber && candidate.registryIds.indexOf(profile.registrationNumber) === -1) {
    candidate.registryIds.push(profile.registrationNumber);
  }
  candidate.contact = {
    name: text((body.contact && body.contact.name) || profile.representativeName, 120),
    email: text((body.contact && body.contact.email) || profile.businessEmail, 160).toLowerCase(),
    phone: text((body.contact && body.contact.phone) || profile.businessPhone, 40)
  };
  if (profile.productsServices.length) {
    candidate.products = candidate.products.concat(profile.productsServices)
      .filter(function (one, at, all) { return all.indexOf(one) === at; }).slice(0, 40);
  }

  const fromLead = text(body.fromLead || body.leadId, 80);
  const reviewId = text(body.reviewId, 80);
  /* A company promoted from a discovered lead (OD-19, round 32): the lead must
     be the same company, it must not already be promoted, and who registered it
     is the lead's own answer. `fromLead` alone can therefore not take a record
     out of the duplicate check — a company another lead already holds, or one
     AI, the manager or a manual entry registered, keeps that origin. */
  let lead = null;
  if (fromLead) {
    lead = await acquisition.load(fromLead);
    if (!lead) return { ok: false, status: 404, error: "unknown lead: " + fromLead };
    if (registry.normalName(lead.company) !== registry.normalName(company)) {
      if (!detailed) return { ok: false, status: 404, error: "unknown lead" };
      return { ok: false, error: "the lead " + fromLead + " names another company (" +
        lead.company + ")" };
    }
    if (lead.status === "promoted") {
      if (!detailed) {
        return { ok: false, duplicate: true, status: 409, redacted: true,
          error: "this lead was already promoted" };
      }
      return { ok: false, duplicate: true,
        error: "this lead was already promoted (" + lead.partyId + ")" };
    }
    if (lead.status === "rejected") return { ok: false, error: "a rejected lead is not promoted" };
    const leadOrigin = text(lead.registeredBy, 40).toLowerCase();
    if (registry.REGISTERED_BY.indexOf(leadOrigin) !== -1) registeredBy = leadOrigin;
  }
  let approved = null;
  if (reviewId) {
    approved = await acquisition.partyReview(reviewId, company);
    if (!approved) {
      return { ok: false, status: 404,
        error: "no approved review waits for this company: " + reviewId };
    }
  } else {
    const leads = (await acquisition.every(true)).filter(function (one) {
      return one && one.id !== fromLead;
    });
    const found = registry.classify(candidate, { parties: Array.from(parties.values()),
      leads: leads });
    if (found.state === "definite") {
      if (!detailed) return redactedDuplicate();
      const first = found.matched[0] || {};
      return { ok: false, duplicate: true, state: "definite", reasons: found.reasons,
        matched: found.matched,
        error: "this " + kind + " company is already in the central registry (" +
          (first.id || "a record") + "): " + (found.reasons[0] || "") };
    }
    if (found.state === "probable") {
      const opened = await acquisition.submitReview("party", candidate, found, by, actor);
      if (!opened.review) {
        if (opened.storage) {
          return { ok: false, storage: true, status: 500,
            error: opened.error || "the probable review could not be read" };
        }
        if (!detailed) {
          return { ok: false, probable: true, inFlight: true, status: 202, redacted: true,
            review: null,
            error: "this company is waiting for the registry review; an authorized role can review the match" };
        }
        return { ok: false, probable: true, inFlight: true, state: "probable", status: 202,
          reasons: found.reasons, matched: found.matched, review: null,
          audit: opened.audit || [], error: opened.error ||
            "another probable review of this company is being opened: no second review is made" };
      }
      if (!detailed) {
        return { ok: false, probable: true, state: "review", status: 202, redacted: true,
          review: redactedReview(opened.review),
          error: "this company is waiting for the registry review; no attribution or commission is made until then" };
      }
      return { ok: false, probable: true, state: "probable", status: 202,
        reasons: found.reasons, matched: found.matched, review: opened.review,
        audit: opened.audit,
        error: "this " + kind + " company may already be in the central registry: the " +
          "manager reviews it (" + opened.review.id + "); no attribution or commission " +
          "is made until then" };
    }
  }

  /* One approved manager's review registers one company only: the claim closes
     the race between two requests that name the same review with different
     countries (the company claim below would not meet). It is kept after the
     record is written. */
  let reviewHold = null;
  if (approved) {
    reviewHold = await takeClaim(acquisition.REVIEW_USE_PREFIX + approved.id);
    if (!reviewHold.ok) {
      if (reviewHold.storage) return reviewHold;
      return { ok: false, duplicate: true, status: 409,
        error: "this approved review has already been used for a registration" };
    }
  }

  /* The claim: one company is registered once, also by two requests at the same
     moment. A promoted lead holds its own claim (`irx:leadpromote:<lead>`), kept
     once: a second registration of the same lead is refused, and the lead's own
     claim is not taken twice. */
  const claimKey = fromLead ? PROMOTE_PREFIX + fromLead : acquisition.CLAIM_PREFIX +
    registry.claimOf(candidate);
  const claim = fromLead ? claimKey : registry.claimOf(candidate);
  let claimHold = null;
  const releaseHolds = async function () {
    await dropClaim(claimHold);
    await dropClaim(reviewHold);
  };
  if (claim) {
    claimHold = await takeClaim(claimKey);
    if (!claimHold.ok) {
      if (claimHold.storage) {
        await dropClaim(reviewHold);
        return { ok: false, storage: true, status: 500,
          error: "the registry claim could not be kept" };
      }
      if (fromLead) {
        await releaseHolds();
        return { ok: false, duplicate: true,
          error: "this lead is already being promoted to a party record: no second record is made" };
      }
      const again = registry.classify(candidate, { parties: Array.from(parties.values()),
        leads: await acquisition.every(true) });
      if (again.state === "definite") {
        await releaseHolds();
        if (!detailed) return redactedDuplicate();
        const first = again.matched[0] || {};
        return { ok: false, duplicate: true, state: "definite", reasons: again.reasons,
          matched: again.matched,
          error: "this " + kind + " company is already in the central registry (" +
            (first.id || "a record") + "): " + (again.reasons[0] || "") };
      }
      await releaseHolds();
      if (!detailed) {
        return { ok: false, duplicate: true, inFlight: true, status: 409, redacted: true,
          error: "this company could not be registered now; an authorized role can review it" };
      }
      return { ok: false, duplicate: true, inFlight: true, state: "probable",
        error: "another registration of this company is in progress: no second record is made" };
    }
  }

  const id = idOf(kind);
  const record = { id: id, kind: kind, company: company,
    officialName: candidate.officialName || company, aliases: candidate.aliases,
    publicAlias: publicAlias,
    website: candidate.website, registryIds: candidate.registryIds,
    registeredBy: registeredBy, relatedTo: candidate.relatedTo,
    group: text(body.group, 20).toLowerCase(), category: candidate.category,
    subcategory: text(body.subcategory, 80), country: country,
    city: candidate.city, sector: candidate.sector,
    activity: text(body.activity, 80) || candidate.sector, status: "registered",
    path: path, levels: delivery.levels, certificates: certificates,
    contact: {
      name: text((body.contact && body.contact.name) || profile.representativeName, 120),
      email: text((body.contact && body.contact.email) || profile.businessEmail, 160).toLowerCase(),
      phone: text((body.contact && body.contact.phone) || profile.businessPhone, 40)
    },
    profile: profile,
    products: [], accounts: (everything(actor) || !text(actor.id, 80)
      ? [] : [text(actor.id, 80)]),
    requests: [], deals: [], created: at, updated: at,
    history: [{ at: at, by: by, to: "registered",
      note: "the company was registered" }] };
  const audit = [entry("party.create", record, { after: { kind: kind, company: company,
    country: country, registeredBy: registeredBy }, note: company })];
  try {
    await save(record, audit);
  } catch (err) {
    await releaseHolds();
    throw err;
  }
  if (approved) await acquisition.markReviewUsed(approved.id, id, by);
  return { ok: true, party: view(record, actor), storage: mode(), audit: audit,
    review: approved ? acquisition.viewReview(approved) : null };
}

async function move(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = parties.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown party" };
  if (!sees(record, who, body)) return deniedOwn("this party belongs to another account");
  const status = text(body.status, 20);
  if (STATUSES.indexOf(status) === -1) {
    return { ok: false, error: "the status is one of: " + STATUSES.join(", ") };
  }
  const note = text(body.reason, 200);
  if (["rejected", "suspended"].indexOf(status) !== -1 && !note) {
    return { ok: false, error: "a " + status + " company needs its reason" };
  }
  const before = record.status;
  record.status = status;
  record.updated = nowMs();
  record.history.unshift({ at: record.updated, by: text(who && who.id, 80) || "owner",
    from: before, to: status, note: note });
  const audit = [entry("party.status", record, { before: { status: before },
    after: { status: status }, note: note })];
  await save(record, audit);
  return { ok: true, party: view(record, who, body), storage: mode(), audit: audit };
}

/* One product of a company, verified on its own: a verified company carries no
   verified product. The owner's or the manager's act. */
async function product(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = parties.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown party" };
  if (!sees(record, who, body)) return deniedOwn("this party belongs to another account");
  if (["rejected", "suspended"].indexOf(record.status) !== -1) {
    return { ok: false, error: "a company that is " + record.status + " is given no product" };
  }
  const name = text(body.product, 120);
  if (!name) return { ok: false, error: "name the product" };
  const status = text(body.status, 20) || "pending";
  if (["pending", "verified", "rejected"].indexOf(status) === -1) {
    return { ok: false, error: "a product is pending, verified or rejected" };
  }
  /* A delivery level declared for one product is one of the Incoterms list and
     is kept on that product alone; the company's own levels are not changed. */
  const levels = costing.deliveryLevels(body.levels !== undefined ? body.levels : body.incoterms);
  if (!levels.ok) return { ok: false, error: levels.error };
  const found = record.products.filter(function (one) {
    return one.name.toLowerCase() === name.toLowerCase();
  })[0];
  const at = nowMs();
  if (found) {
    if (found.status === status && !levels.levels.length) {
      return { ok: false, duplicate: true, error: "this product is already " + status };
    }
    found.status = status;
    if (levels.levels.length) found.levels = levels.levels;
  } else {
    record.products.unshift({ id: "PRD-" + nowMs().toString(36).toUpperCase() + "-" +
      crypto.randomBytes(2).toString("hex").toUpperCase(), name: name, status: status,
      levels: levels.levels, at: at });
    record.products = record.products.slice(0, 200);
  }
  record.updated = at;
  record.history.unshift({ at: at, by: text(who && who.id, 80) || "owner",
    to: record.status, note: "the product " + name + " is " + status });
  const audit = [entry("party.product", record, { after: { product: name, status: status } })];
  await save(record, audit);
  return { ok: true, party: view(record, who, body), storage: mode(), audit: audit };
}

/* One party by its own id, read through when a database exists. Used by the
   request route to prove the party a request is opened for exists before it is
   linked, and by any caller that needs the whole record without a view. */
async function find(id) {
  await load();
  return parties.get(text(id, 80)) || null;
}

/* A party is linked to the account that acts for it, and to the requests and the
   deals that are its own. A link is a fact of the record, not a permission: what
   an account may read is still decided by server/scope.js. The same account twice
   is refused, never silently repeated. */
async function link(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = parties.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown party" };
  if (!sees(record, who, body)) return deniedOwn("this party belongs to another account");
  const account = text(body.account, 80);
  const requestId = text(body.requestId, 80);
  const dealId = text(body.dealId, 80);
  if (!account && !requestId && !dealId) {
    return { ok: false, error: "name an account, a request or a deal to link" };
  }
  /* A scoped account links only its own account to its own company, and only
     a case or a deal it owns: another account's id, case or deal is refused. */
  if (!everything(who)) {
    const own = text(who && who.id, 80);
    if (account && account !== own) {
      return deniedOwn("a scoped account links only its own account to a company");
    }
    if (requestId) {
      const request = (Array.isArray(body.requests) ? body.requests : []).filter(function (one) {
        return one && one.id === requestId;
      })[0];
      if (!request || String(request.ownerId || "") !== own) {
        return deniedOwn("this case belongs to another account");
      }
    }
    if (dealId) {
      const deal = (Array.isArray(body.deals) ? body.deals : []).filter(function (one) {
        return one && one.id === dealId;
      })[0];
      if (!deal || String(deal.ownerId || "") !== own) {
        return deniedOwn("this deal belongs to another account");
      }
    }
  }
  if (account && record.accounts.indexOf(account) !== -1) {
    return { ok: false, duplicate: true, error: "this account is already linked to the party" };
  }
  if (requestId && record.requests.indexOf(requestId) !== -1) {
    return { ok: false, duplicate: true, error: "this request is already linked to the party" };
  }
  record.deals = Array.isArray(record.deals) ? record.deals : [];
  if (dealId && record.deals.indexOf(dealId) !== -1) {
    return { ok: false, duplicate: true, error: "this deal is already linked to the party" };
  }
  const at = nowMs();
  const note = [];
  if (account) { record.accounts.push(account); note.push("account " + account); }
  if (requestId) { record.requests.push(requestId); note.push("request " + requestId); }
  if (dealId) { record.deals.push(dealId); note.push("deal " + dealId); }
  record.accounts = record.accounts.slice(0, 50);
  record.requests = record.requests.slice(0, 200);
  record.deals = record.deals.slice(0, 200);
  record.updated = at;
  record.history.unshift({ at: at, by: text(who && who.id, 80) || "owner",
    to: record.status, note: "linked: " + note.join(", ") });
  const audit = [entry("party.link", record, { after: { accounts: record.accounts.slice(),
    requests: record.requests.slice(), deals: record.deals.slice() }, note: note.join(", ") })];
  await save(record, audit);
  return { ok: true, party: view(record, who, body), storage: mode(), audit: audit };
}

/* Before a company is registered: what the central registry says about it —
   `definite`, `probable` or `new` — without writing anything. The same
   comparison `create` makes, so the check and the act cannot disagree. */
async function check(input, who) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!everything(actor)) return redactedCheck();
  const found = registry.classify({ company: body.company || body.officialName,
    officialName: body.officialName, aliases: body.aliases, country: body.country,
    city: body.city, website: body.website || body.domain, registryIds: body.registryIds,
    sector: body.sector || body.area, category: body.category, products: body.products,
    services: body.services, contact: body.contact, relatedTo: body.relatedTo },
  { parties: Array.from(parties.values()), leads: await acquisition.every(true) });
  return Object.assign({ ok: true, storage: mode(), detailed: true }, found);
}

/* A member completes or updates the profile of the company it acts for, or the
   owner/manager updates a company profile. Status, verification and product
   verification are not changed here; the company's legal identity stays with
   the registry and duplicate rules. */
async function updateProfile(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const record = parties.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown party" };
  if (!sees(record, who, body)) return deniedOwn("this party belongs to another account");
  const fallback = {
    country: record.country || "", city: record.city || "",
    website: record.website || "", contact: record.contact || {}
  };
  const cleaned = members.cleanCompanyProfile(body, record.profile || fallback, fallback);
  if (!cleaned.ok) return { ok: false, status: 400, error: cleaned.error };
  const at = nowMs();
  record.profile = cleaned.profile;
  if (cleaned.profile.registrationNumber) {
    record.registryIds = Array.isArray(record.registryIds) ? record.registryIds : [];
    if (record.registryIds.indexOf(cleaned.profile.registrationNumber) === -1) {
      record.registryIds.push(cleaned.profile.registrationNumber);
    }
  }
  if (cleaned.profile.website) record.website = cleaned.profile.website;
  if (cleaned.profile.city) record.city = cleaned.profile.city;
  record.contact = record.contact && typeof record.contact === "object" ? record.contact : {};
  if (cleaned.profile.businessEmail) record.contact.email = cleaned.profile.businessEmail;
  if (cleaned.profile.businessPhone) record.contact.phone = cleaned.profile.businessPhone;
  if (cleaned.profile.representativeName) record.contact.name = cleaned.profile.representativeName;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: text(who && who.id, 80) || "member",
    to: record.status, note: "company profile updated" });
  const audit = [entry("party.profile", record, { after: {
    country: cleaned.profile.registrationCountry || record.country || "",
    language: cleaned.profile.preferredLanguage || "" }, note: "profile updated" })];
  await save(record, audit);
  return { ok: true, party: view(record, who, body), storage: mode(), audit: audit };
}

function forget() {
  parties.clear();
  claims.clear();
}

module.exports = { PREFIX: PREFIX, KINDS: KINDS, STATUSES: STATUSES, PRIVATE_ROLES: PRIVATE_ROLES,
  mode: mode, attach: attach, load: load, every: every, view: view, selfView: selfView,
  sees: sees, list: list,
  create: create, move: move, product: product, link: link, find: find, check: check,
  updateProfile: updateProfile,
  forget: forget };
