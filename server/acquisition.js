/* IRX — the discovery register and the central registry check: a company
   found in a public, permitted source, with its evidence, before it becomes
   anything. One record per lead in the `meta` table under `irx:acq:<id>`; one
   review under `irx:leadreview:<id>`, one activity under `irx:leadact:<id>`,
   a category under `irx:leadcat:<key>`, a search scope under
   `irx:leadscope:<id>`, a claim under `irx:leadclaim:<hash>` and a discovery
   source under `irx:leadsource:<id>`.

   The lines this file keeps (OD-16, OD-17, OD-18, OD-19):
   - a discovered company is never a verified party. A lead starts
     `discovered`; a person marks it `reviewed`, then either promotes it into
     a party record (which starts at `registered` like every company, its own
     verification still ahead) or rejects it with a reason;
   - the source is part of the record and is required: a lead with no source
     is not a lead; the source page, the day and the day of the last check
     are kept, and a later source is added to the history and not written over
     the first one;
   - the origin is the server's answer, never the caller's (OD-19, round 32):
     a record with a registered `sourceId` is a `source` discovery, with the
     source's name, its page on the source's domain and its evidence; a
     record without one is a `manual` entry, which needs its origin, its
     evidence and the person who entered it, is registered by `manual`
     (never AI, never a representative's introduction) and is counted in no
     automatic discovery statistics. No path of this API can turn one into
     the other by removing or forging `sourceId`;
   - the sources are a register of their own (OD-19): the built-ins of
     `server/registry.js` and the ones the manager adds, each `proposed`,
     `approved`, `rejected` or `paused`. Nothing is collected and no record
     is made from a source the owner has not approved: `discover` with a
     `sourceId` needs an approved source, a page URL on its domain and the
     evidence it rests on; only the owner approves a source, and each fetch
     (its day, its code or its error) is reported here and not guessed;
   - a recheck is a real fetch (round 32, `server/sourcefetch.js`), not a
     note in the history: only an approved `free_open` source is fetched,
     one https page on its domain, with a timeout, a size cap and a minimum
     interval; the page is inspected (the company must be named on it, and a
     hash tells whether it changed). A failure is recorded on the record and
     on the source, the day of the last real check does not move, and the
     validation stays the owner's or the manager's (`validate`). The first
     source, its page and its evidence are never written over;
   - every candidate is compared with the whole central registry
     (`server/registry.js`): `definite` is refused as a duplicate, `probable`
     goes to the manager's review (`pending`) and no attribution or
     commission is made until the manager decides, `new` is registered as
     `unverified`;
   - a claim of `meta` is taken before a record is written, so two
     simultaneous registrations of one company cannot both make a record;
   - the manager alone decides a review (`owner`, `manager`), validates a
     record (`confirmed`, `flagged`, `suspected_duplicate`, `rejected`), adds
     a category or a search scope; a category list is open and the built-ins
     of `server/registry.js` are extended, never overwritten, by the manager;
   - a representative's supplementary information or opportunity about an
     existing company is recorded as a new activity and reviewed by the
     manager: it never becomes an attribution and never earns a commission.
     A company that AI or the manager registered earns no representative
     commission (`registry.mayAttribute`). */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const registry = require("./registry.js");
const sourcefetch = require("./sourcefetch.js");

const PREFIX = "irx:acq:";
const KINDS = ["buyer", "supplier"];
const STATUSES = ["discovered", "reviewed", "promoted", "rejected"];
const REVIEW_ROLES = ["owner", "manager", "trade", "sales"];
/* The prefixes of the other records of this register do NOT begin with `PREFIX`:
   a read of `irx:acq:%` in `meta` would return every row that begins with it —
   a review or a category was read back as a lead until each had its own prefix
   (`irx:leadreview:`, `irx:leadcat:`, `irx:leadscope:`, `irx:leadact:`,
   `irx:leadclaim:`). */
const CATEGORY_PREFIX = "irx:leadcat:";
const SCOPE_PREFIX = "irx:leadscope:";
const REVIEW_PREFIX = "irx:leadreview:";
const ACTIVITY_PREFIX = "irx:leadact:";
const CLAIM_PREFIX = "irx:leadclaim:";
/* The discovery sources (OD-19) live under their own prefix too: a built-in
   source of `server/registry.js` keeps its state here (approved, rejected,
   paused, its last fetch), and a source the manager added keeps its whole
   record here. */
const SOURCE_PREFIX = "irx:leadsource:";
/* One controlled fetch of a source at a time (OD-19, round 34): the hold is a
   key in `meta` (no migration) with an expiry. It stops two requests from
   reading the same quota count and both fetching; it is released on finish and
   expires after a crash so a source is never locked forever. */
const HOLD_PREFIX = "irx:leadfetchhold:";
const HOLD_MS = sourcefetch.LIMITS.timeoutMs * 2 *
  (sourcefetch.LIMITS.maxRedirects + 1) + 5000;
/* One approved manager's review is used for one registration only (round 34):
   the claim in `meta` (no migration) closes the race between two registrations
   that both read the same approved review. It is kept after the record is
   written and released only when the write itself failed. */
const REVIEW_USE_PREFIX = "irx:leadreviewuse:";
/* One opening or one decision of a review at a time (round 34 continuation):
   these are short locks with an expiry, in `meta` (no migration), so a crash
   never leaves a review locked forever and two requests cannot both open a
   review or both decide one. */
const REVIEW_OPEN_PREFIX = "irx:leadreviewopen:";
const REVIEW_LOCK_PREFIX = "irx:leadreviewlock:";
const REVIEW_LOCK_MS = 30000;
const DECIDERS = ["owner", "manager"];
const REVIEW_STATUSES = ["pending", "approved", "rejected"];
const VALIDATION = registry.VALIDATION;
const OPEN_SCOPE = { id: "all", builtin: true, active: true, countries: [], categories: [],
  name: { en: "All countries and all categories", fa: "همهٔ کشورها و همهٔ دسته‌ها" } };

let pool = null;
const leads = new Map();
const reviews = new Map();
const categories = new Map();
const scopes = new Map();
const activities = new Map();
const claims = new Set();
const sources = new Map();
const holds = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf(prefix) {
  return (prefix || "LEAD") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* One key claimed once, in memory or in the `meta` table of the database:
   the primary key is the lock two requests and two instances share. A claim
   that cannot be kept because the store refused fails closed. */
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
      error: "the claim could not be kept" };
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

/* A short timed lock of one review in the same `meta` table, with an expiry
   kept in the value: a crash never locks a review forever, and an expired
   value is removed only when the exact value is still there. */
async function acquireReviewLock(key, at) {
  const token = crypto.randomBytes(8).toString("hex");
  const until = at + REVIEW_LOCK_MS;
  const value = token + "|" + until;
  const busy = function (wait) {
    return { ok: false, status: 429, code: "in_flight",
      retryAfterMs: Math.max(1, Math.round(wait)),
      error: "this review is being changed now: no second request at the same moment" };
  };
  if (!pool) {
    const held = holds.get(key);
    if (held && held.until > at) return busy(held.until - at);
    holds.set(key, { token: token, value: value, until: until });
    return { ok: true, key: key, value: value, store: null };
  }
  const store = pool;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let claimed = false;
    try {
      claimed = await db.claimMeta(store, key, value);
    } catch (err) {
      console.error("[irx] the review lock could not be kept:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the review could not be locked" };
    }
    if (claimed) return { ok: true, key: key, value: value, store: store };
    let rows = null;
    try {
      rows = await db.readMeta(store, key);
    } catch (err) {
      console.error("[irx] the review lock could not be read:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the review could not be locked" };
    }
    const found = rows.filter(function (row) { return row.key === key; })[0];
    if (!found) continue;
    const parts = String(found.value || "").split("|");
    const oldUntil = Number(parts[parts.length - 1]) || 0;
    if (oldUntil > at) return busy(oldUntil - at);
    try {
      await store.query("delete from meta where key = $1 and value = $2",
        [key, found.value]);
    } catch (err) {
      console.error("[irx] an expired review lock could not be released:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the review could not be locked" };
    }
  }
  return busy(500);
}

async function releaseReviewLock(lock) {
  if (!lock || lock.ok !== true || !lock.key || !lock.value) return;
  if (!lock.store) {
    const held = holds.get(lock.key);
    if (held && held.value === lock.value) holds.delete(lock.key);
    return;
  }
  try {
    await lock.store.query("delete from meta where key = $1 and value = $2",
      [lock.key, lock.value]);
  } catch (err) {
    console.error("[irx] the review lock could not be released:", err.message);
  }
}

function strings(value, max, limit) {
  const list = Array.isArray(value) ? value : (text(value, 400) ? [value] : []);
  return list.map(function (one) { return text(one, max || 120); }).filter(Boolean)
    .slice(0, limit || 40);
}

async function attach(connection) {
  pool = connection || null;
  leads.clear();
  reviews.clear();
  categories.clear();
  scopes.clear();
  activities.clear();
  claims.clear();
  sources.clear();
  holds.clear();
}

async function loadOne(prefix, map, id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return map.has(key) ? (map.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, prefix + key);
    const found = rows.filter(function (row) { return row.key === prefix + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) map.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the record could not be read:", err.message);
    return null;
  }
}

async function loadEvery(prefix, map, strict) {
  if (!pool) return Array.from(map.values());
  try {
    const rows = await db.readMeta(pool, prefix);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { map.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the records could not be read:", err.message);
    if (strict) throw err;
    return Array.from(map.values());
  }
}

async function load(id) {
  return loadOne(PREFIX, leads, id);
}

/* A lead of this register is named `LEAD-…`: a row of another prefix (an old
   row made before the other records had their own prefix) is never read as a
   lead. */
async function every(strict) {
  const rows = await loadEvery(PREFIX, leads, strict === true);
  return rows.filter(function (one) {
    return String((one && one.id) || "").indexOf("LEAD-") === 0;
  });
}

async function save(record, audit, prefix, map) {
  const into = map || leads;
  into.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, (prefix || PREFIX) + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "leads",
    recordId: record.id, source: "acquisition" }, extra || {});
}

/* What one record says in the registry: the source's public words and, for the
   owner and the manager only, the public contact the source published. */
function view(record, who) {
  if (!record) return null;
  const role = text(who && who.role, 20);
  const open = role === "owner" || role === "manager";
  return { id: record.id, kind: record.kind, company: record.company,
    officialName: record.officialName || record.company,
    aliases: (record.aliases || []).slice(0, 20),
    website: record.website || "",
    domain: registry.domainOf(record.website || record.domain || ""),
    registryIds: registry.idsOf(record),
    contactPublic: open && record.contactPublic ? Object.assign({}, record.contactPublic) : null,
    country: record.country, city: record.city || "",
    group: record.group || "", category: record.category || "",
    subcategory: record.subcategory || "",
    product: record.product || "",
    products: (record.products || []).slice(0, 20),
    services: (record.services || []).slice(0, 20),
    routes: (record.routes || []).slice(0, 20),
    countriesCovered: (record.countriesCovered || []).slice(0, 50),
    capacity: record.capacity || "",
    channels: (record.channels || []).slice(0, 20),
    source: record.source, sourceUrl: record.sourceUrl || "",
    sourceId: record.sourceId || "",
    origin: record.origin || (record.sourceId ? "source" : "manual"),
    registrant: record.registrant || "",
    sourceHistory: (record.sourceHistory || []).slice(0, 20),
    sourceHash: record.sourceHash || "",
    lastCheck: viewCheck(record.lastCheck),
    checks: (record.checks || []).slice(0, 10).map(viewCheck),
    evidence: record.evidence, note: record.note,
    status: record.status, partyId: record.partyId || "",
    registeredBy: record.registeredBy || "",
    reviewId: record.reviewId || "",
    validation: record.validation ? { status: record.validation.status,
      confidence: Number(record.validation.confidence) || 0,
      by: record.validation.by || "", at: Number(record.validation.at) || 0,
      note: record.validation.note || "" }
      : { status: "unverified", confidence: 0, by: "", at: 0, note: "" },
    lastCheckedAt: Number(record.lastCheckedAt) || 0,
    by: record.by, at: record.at, updated: record.updated,
    history: (record.history || []).slice(0, 20) };
}

/* One check of a record's page (OD-19, round 32): what was fetched, when,
   what came back and whether the page named the company. `ok` is true only
   when the page was really fetched and its content inspected; it is never a
   verification of the company. */
function viewCheck(one) {
  if (!one || typeof one !== "object") return null;
  return { at: Number(one.at) || 0, by: one.by || "", url: one.url || "",
    sourceId: one.sourceId || "", result: one.result || "", ok: one.ok === true,
    code: one.code || "", http: Number(one.http) || 0, bytes: Number(one.bytes) || 0,
    hash: one.hash || "", matched: one.matched === true,
    matchedBy: one.matchedBy || "", changed: one.changed === true ? true
      : (one.changed === false ? false : null), note: one.note || "" };
}

function viewReview(record) {
  if (!record) return null;
  return { id: record.id, kind: record.kind, company: record.company,
    officialName: record.officialName || record.company,
    country: record.country, city: record.city || "",
    category: record.category || "", state: record.state || "probable",
    reasons: (record.reasons || []).slice(0, 20),
    matched: (record.matched || []).slice(0, 20),
    status: record.status, registered: record.registered || "",
    by: record.by || "", at: Number(record.at) || 0,
    decidedBy: record.decidedBy || "", decidedAt: Number(record.decidedAt) || 0,
    reason: record.reason || "", history: (record.history || []).slice(0, 20) };
}

function viewActivity(record) {
  if (!record) return null;
  return { id: record.id, partyId: record.partyId || "",
    company: record.company || "", repId: record.repId || "",
    note: record.note, evidence: record.evidence || "",
    source: record.source, sourceUrl: record.sourceUrl || "",
    status: record.status, by: record.by || "", at: Number(record.at) || 0,
    updated: Number(record.updated) || 0, reason: record.reason || "",
    history: (record.history || []).slice(0, 20) };
}

function denied(permission) {
  return { ok: false, status: 403, permission: permission,
    error: "this role may not " + permission };
}

/* The duplicate check names records of the whole central registry. Only a role
   that reads every row receives those details; any other signed-in account gets
   the same redacted answer whether a record exists or not, so the check cannot
   be used to probe the registry. */
function canSeeRegistryDetail(actor) {
  return Boolean(actor && (actor.role === "system" ||
    rbac.allows(actor.role, "records:all")));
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
    error: "this record was not registered as new; an authorized role can review the registry match" };
}

function leadVisible(record, actor) {
  if (canSeeRegistryDetail(actor)) return true;
  if (!record || !actor || !actor.id) return false;
  return String(record.registrant || "") === String(actor.id) ||
    String(record.by || "") === String(actor.id);
}

function decider(actor) {
  return Boolean(actor && DECIDERS.indexOf(text(actor.role, 20)) !== -1);
}

/* The person acting: the session the route handed, or the `who` of a body that
   came through the store without one. */
function actorOf(who, body) {
  if (who && typeof who === "object" && who.role) return who;
  if (body && typeof body === "object" && body.who && body.who.role) return body.who;
  return who && typeof who === "object" ? who : {};
}

/* The categories: the built-ins of `server/registry.js` and the ones the manager
   added. The list is not closed and nothing built-in is rewritten by a stored
   category of the same key: the manager extends the list. */
function categoriesMerged() {
  const out = registry.CATEGORIES.map(function (one) {
    return Object.assign({}, one, { builtin: true });
  });
  Array.from(categories.values()).forEach(function (one) {
    const at = out.findIndex(function (row) { return row.key === one.key; });
    if (at >= 0) out[at] = Object.assign({}, one, { builtin: false });
    else out.push(Object.assign({}, one, { builtin: false }));
  });
  return out;
}

function categoryKnown(key) {
  const needle = text(key, 60).toLowerCase();
  if (!needle) return null;
  return categoriesMerged().filter(function (one) { return one.key === needle; })[0] || null;
}

/* The sources of the discovery engine (OD-19): the built-ins of
   `server/registry.js` and the ones the manager added, each with the state
   the owner and the manager gave it (`proposed`, `approved`, `rejected` or
   `paused`, the day of its last fetch and its error). Nothing is collected
   and no record is made from a source the owner has not approved: a built-in
   starts `proposed`, and so does a source the manager added. */
function sourcesMerged() {
  const out = registry.SOURCES.map(function (one) {
    const stored = sources.get(one.id) || {};
    return Object.assign({}, one, {
      status: stored.status || "proposed",
      statusReason: stored.statusReason || "",
      approvedBy: stored.approvedBy || "",
      decidedBy: stored.decidedBy || "",
      decidedAt: Number(stored.decidedAt) || 0,
      resumeStatus: stored.resumeStatus || "",
      lastFetchAt: Number(stored.lastFetchAt) || 0,
      lastAutomaticAt: Number(stored.lastAutomaticAt) || 0,
      fetchDay: Number(stored.fetchDay) || 0,
      fetchCount: Number(stored.fetchCount) || 0,
      lastOkAt: Number(stored.lastOkAt) || 0,
      lastError: stored.lastError || "",
      okCount: Number(stored.okCount) || 0,
      errorCount: Number(stored.errorCount) || 0,
      lastCheckedAt: Number(stored.lastCheckedAt) || 0,
      by: stored.by || "",
      at: Number(stored.at) || 0,
      updated: Number(stored.updated) || 0,
      history: (stored.history || []).slice(0, 20),
      builtin: true,
      why: one.why || "",
      note: one.note || "",
      needsOwnerApproval: one.access !== "free_open"
    });
  });
  Array.from(sources.values()).forEach(function (one) {
    if (!one || !one.id) return;
    if (registry.SOURCES.some(function (row) { return row.id === one.id; })) return;
    out.push(Object.assign({}, one, { builtin: false,
      needsOwnerApproval: one.access !== "free_open" }));
  });
  return out;
}

function sourceFind(id) {
  const key = text(id, 60).toLowerCase();
  if (!key) return null;
  return sourcesMerged().filter(function (one) { return one.id === key; })[0] || null;
}

/* What the panel reads of one source: the public definition, its state and
   the days of its fetches, without anything a source never gave. */
function viewSource(one) {
  if (!one) return null;
  const status = one.status || "proposed";
  return { id: one.id, name: one.name, domain: one.domain,
    countries: (one.countries || []).slice(0, 80),
    groups: (one.groups || []).slice(0, 3),
    access: one.access, license: one.license || "",
    why: one.why || "", note: one.note || "",
    needsOwnerApproval: one.access !== "free_open",
    builtin: one.builtin === true, status: status,
    approved: status === "approved",
    statusReason: one.statusReason || "", approvedBy: one.approvedBy || "",
    decidedBy: one.decidedBy || "", decidedAt: Number(one.decidedAt) || 0,
    lastFetchAt: Number(one.lastFetchAt) || 0, lastOkAt: Number(one.lastOkAt) || 0,
    lastError: one.lastError || "", okCount: Number(one.okCount) || 0,
    errorCount: Number(one.errorCount) || 0,
    lastCheckedAt: Number(one.lastCheckedAt) || 0,
    fetchCount: Number(one.fetchCount) || 0,
    fetchDay: Number(one.fetchDay) || 0,
    dailyCap: sourcefetch.LIMITS.maxPerDay,
    dailyLeft: Math.max(0, sourcefetch.LIMITS.maxPerDay -
      (Number(one.fetchDay) === Math.floor(Date.now() / 86400000)
        ? Number(one.fetchCount) || 0 : 0)),
    by: one.by || "", at: Number(one.at) || 0, updated: Number(one.updated) || 0,
    history: (one.history || []).slice(0, 20) };
}

/* The state of a built-in source, which is all of it this file stores: its
   definition stays in `server/registry.js`, one copy. */
function sourceStateRow(one) {
  return { id: one.id, builtin: one.builtin === true, status: one.status,
    statusReason: one.statusReason || "", approvedBy: one.approvedBy || "",
    decidedBy: one.decidedBy || "", decidedAt: Number(one.decidedAt) || 0,
    resumeStatus: one.resumeStatus || "",
    lastFetchAt: Number(one.lastFetchAt) || 0,
    lastAutomaticAt: Number(one.lastAutomaticAt) || 0,
    fetchDay: Number(one.fetchDay) || 0,
    fetchCount: Number(one.fetchCount) || 0,
    lastOkAt: Number(one.lastOkAt) || 0,
    lastError: one.lastError || "", okCount: Number(one.okCount) || 0,
    errorCount: Number(one.errorCount) || 0,
    lastCheckedAt: Number(one.lastCheckedAt) || 0,
    by: one.by || "", at: Number(one.at) || 0, updated: Number(one.updated) || 0,
    history: (one.history || []).slice(0, 20) };
}

async function saveSource(one, audit) {
  const row = one.builtin ? sourceStateRow(one) : one;
  await save(row, audit, SOURCE_PREFIX, sources);
  return one;
}

function sourceStep(one, step) {
  one.history = [step].concat(Array.isArray(one.history) ? one.history : []).slice(0, 20);
}

/* The page of a new record must be on the domain of the source it is said to
   come from: the same domain or a subdomain of it, nothing else. */
function onDomain(page, domain) {
  const host = registry.domainOf(page);
  if (!host || !domain) return false;
  if (host === domain) return true;
  return host.length > domain.length &&
    host.slice(-(domain.length + 1)) === "." + domain;
}

/* A new page or a new source goes to the front of the history, and the
   first one never drops out of it, however many pages come: the original
   source and its page stay in the record. */
function sourceHistoryPush(list, step, cap) {
  const limit = cap || 20;
  const rows = Array.isArray(list) ? list : [];
  const first = rows.length ? rows[rows.length - 1] : null;
  const out = [step].concat(rows).slice(0, limit);
  if (first && out.indexOf(first) === -1 && out.length) out[out.length - 1] = first;
  return out;
}

/* The central registry a candidate is compared with: the parties (handed by the
   caller) and the leads of this register. */
async function check(input, who, known) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:write") && !rbac.allows(actor.role, "party:read")) {
    return denied("records:write");
  }
  if (!canSeeRegistryDetail(actor)) return redactedCheck();
  const found = await findDuplicate(body, known);
  return Object.assign({ ok: true, storage: mode(), detailed: true }, found);
}

/* Submit a probable duplicate to the manager: the candidate waits here, not in
   the register of companies, and no attribution or commission is made until the
   manager decides. */
async function submitReview(kind, candidate, found, by, who) {
  /* One pending review per company: a second probable attempt answers with
     the review already waiting, never a second row in the manager's list. */
  await loadEvery(REVIEW_PREFIX, reviews, true);
  const name = registry.normalName(candidate.company);
  const country = text(candidate.country, 2).toUpperCase();
  const findWaiting = function () {
    return Array.from(reviews.values()).filter(function (one) {
      return one && one.status === "pending" && one.kind === kind && one.country === country &&
        registry.normalName(one.company) === name;
    })[0] || null;
  };
  const waiting = findWaiting();
  if (waiting) return { review: viewReview(waiting), audit: [], existing: true };
  const at = nowMs();
  const openKey = REVIEW_OPEN_PREFIX + crypto.createHash("sha256")
    .update([kind, country, name].join("|")).digest("hex").slice(0, 24);
  const lock = await acquireReviewLock(openKey, at);
  if (!lock.ok) {
    if (lock.storage) {
      return { review: null, audit: [], status: 500, storage: true, error: lock.error };
    }
    await loadEvery(REVIEW_PREFIX, reviews, true);
    const raced = findWaiting();
    if (raced) return { review: viewReview(raced), audit: [], existing: true };
    return { review: null, inFlight: true, status: 202, audit: [],
      error: "another review of this company is being opened: no second review is made" };
  }
  try {
    await loadEvery(REVIEW_PREFIX, reviews, true);
    const raced = findWaiting();
    if (raced) return { review: viewReview(raced), audit: [], existing: true };
    const record = { id: idOf("REVIEW"), kind: kind, company: text(candidate.company, 160),
      officialName: text(candidate.officialName || candidate.company, 160),
      country: country, city: text(candidate.city, 80),
      category: text(candidate.category, 60), state: found.state || "probable",
      reasons: (found.reasons || []).slice(0, 20),
      matched: (found.matched || []).slice(0, 20),
      candidate: candidate, status: "pending", registered: "",
      by: text(by, 80) || "unknown", at: at, decidedBy: "", decidedAt: 0, reason: "",
      history: [{ at: at, by: text(by, 80) || "unknown", to: "pending",
        note: "sent to the manager: " + ((found.reasons || [])[0] || "a probable duplicate") }] };
    const audit = [entry("lead.review.open", record, { after: { kind: record.kind,
      company: record.company, country: record.country, reasons: record.reasons },
      note: record.company })];
    await save(record, audit, REVIEW_PREFIX, reviews);
    return { review: viewReview(record), audit: audit };
  } finally {
    await releaseReviewLock(lock);
  }
}

async function approvedReview(id, company) {
  const record = await loadOne(REVIEW_PREFIX, reviews, id);
  if (!record || record.status !== "approved" || record.registered) return null;
  if (company && registry.normalName(company) !== registry.normalName(record.company)) return null;
  return record;
}

async function markReviewUsed(id, recordId, by) {
  const at = nowMs();
  const lock = await acquireReviewLock(REVIEW_LOCK_PREFIX + text(id, 80), at);
  if (!lock.ok) return null;
  try {
    const record = await loadOne(REVIEW_PREFIX, reviews, id);
    if (!record || record.status !== "approved" || record.registered) return null;
    record.registered = text(recordId, 80);
    record.status = "approved";
    record.history = record.history || [];
    record.history.unshift({ at: at, by: text(by, 80) || "system", to: "registered",
      note: "registered as " + record.registered });
    await save(record, [], REVIEW_PREFIX, reviews);
    return record;
  } finally {
    await releaseReviewLock(lock);
  }
}

async function reviewDecide(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager decides a probable duplicate" };
  }
  const record = await loadOne(REVIEW_PREFIX, reviews, body.id);
  if (!record) return { ok: false, status: 404, error: "unknown review" };
  if (record.status !== "pending") {
    return { ok: false, duplicate: true,
      error: "this review is already " + record.status + " (" + record.id + ")" };
  }
  const decision = text(body.decision, 20).toLowerCase();
  if (["approved", "rejected"].indexOf(decision) === -1) {
    return { ok: false, error: "a decision is approved or rejected" };
  }
  const reason = text(body.reason, 300);
  if (decision === "rejected" && !reason) {
    return { ok: false, error: "rejecting a probable duplicate needs its reason" };
  }
  const at = nowMs();
  const byName = text(body.by, 80) || text(actor.id, 80) || "owner";
  const id = text(body.id, 80);
  const lock = await acquireReviewLock(REVIEW_LOCK_PREFIX + id, at);
  if (!lock.ok) {
    if (lock.storage) return lock;
    return { ok: false, duplicate: true, status: 409, code: "in_flight",
      error: "this review is already being decided: no second decision" };
  }
  try {
    const fresh = await loadOne(REVIEW_PREFIX, reviews, id);
    if (!fresh) return { ok: false, status: 404, error: "unknown review" };
    if (fresh.status !== "pending") {
      return { ok: false, duplicate: true,
        error: "this review is already " + fresh.status + " (" + fresh.id + ")" };
    }
    fresh.status = decision;
    fresh.reason = reason;
    fresh.decidedBy = byName;
    fresh.decidedAt = at;
    fresh.history = fresh.history || [];
    fresh.history.unshift({ at: at, by: byName, from: "pending", to: decision, note: reason });
    const audit = [entry("lead.review." + decision, fresh, { before: { status: "pending" },
      after: { status: decision, registered: fresh.registered }, note: reason || fresh.company })];
    await save(fresh, audit, REVIEW_PREFIX, reviews);
    return { ok: true, review: viewReview(fresh), next: decision === "approved"
      ? "register the " + (fresh.kind === "party" ? "company" : "lead") +
        " again with reviewId " + fresh.id
      : "", storage: mode(), audit: audit };
  } finally {
    await releaseReviewLock(lock);
  }
}

function reviewByLead(reviewId) {
  return Array.from(reviews.values()).filter(function (one) {
    return one.id === reviewId;
  })[0] || null;
}

async function findDuplicate(candidate, known) {
  let partyRows = Array.isArray(known) ? known
    : (known && Array.isArray(known.parties) ? known.parties : null);
  if (!partyRows) partyRows = await require("./parties.js").every();
  return registry.classify(candidate, {
    parties: partyRows, leads: await every(true)
  });
}

function candidateOf(body, allowed) {
  const valid = allowed || categoriesMerged();
  const kind = text(body.kind, 20);
  const company = text(body.company || body.officialName, 160);
  const country = text(body.country, 2).toUpperCase();
  const source = text(body.source, 160);
  const category = text(body.category, 60).toLowerCase();
  const group = text(body.group, 20).toLowerCase();
  const known = category ? valid.filter(function (one) { return one.key === category; })[0] : null;
  return {
    kind: kind, company: company, country: country, source: source,
    category: category, group: group, known: known
  };
}

/* A discovered lead: a company, a kind, a country and the source it came from.
   A discovery is not a verification and this file stores no such word. The
   candidate is compared with the whole central registry first: a definite
   duplicate is refused, a probable duplicate goes to the manager's review, and
   nothing is registered or attributed until the manager decides. */
async function discover(input, who, known) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "records:write")) return denied("records:write");
  const detailed = canSeeRegistryDetail(actor);
  const valid = categoriesMerged();
  const check0 = candidateOf(body, valid);
  if (KINDS.indexOf(check0.kind) === -1) return { ok: false, error: "a lead is a buyer or a supplier" };
  if (check0.company.length < 2) return { ok: false, error: "the company name is required" };
  if (!/^[A-Z]{2}$/.test(check0.country)) return { ok: false, error: "a country is two letters: IR, AE, TR…" };
  /* The origin is the server's answer (OD-19, round 32). With a registered
     source: the source must be approved by the owner, the page URL must be
     on its domain, the evidence recorded, and the source's own name is the
     one this file keeps — another name in the body is refused. Without a
     sourceId the record is a manual entry: it needs its origin, its
     evidence and the person who entered it, and it is registered by
     `manual`. A body that claims the other origin is refused. */
  await loadEvery(SOURCE_PREFIX, sources, true);
  const sourceId = text(body.sourceId, 60).toLowerCase();
  const claimed = text(body.origin, 20).toLowerCase();
  let picked = null;
  /* The page is checked as it was written, before anything is stripped: a
     URL carrying sign-in must be refused, not quietly cleaned into a valid one. */
  let sourcePage = text(body.sourceUrl, 300);
  if (sourceId) {
    if (claimed === "manual") {
      return { ok: false, error: "a record with a registered source is a source discovery, not a manual entry" };
    }
    picked = sourceFind(sourceId);
    if (!picked) return { ok: false, status: 404, error: "unknown source: " + sourceId };
    if (picked.status !== "approved") {
      return { ok: false, status: 403, permission: "source:approved",
        error: "the source " + sourceId + " is not approved by the owner (" + picked.status + ")" };
    }
    const page = sourcePage;
    if (!page) {
      return { ok: false, error: "a discovery from a registered source names the page URL it was found on" };
    }
    const checkedPage = sourcefetch.checkUrl(page, picked.domain);
    if (!checkedPage.ok) {
      return { ok: false, error: "the page is not a permitted https page of the approved source " +
        picked.id };
    }
    sourcePage = sourcefetch.safeUrl(checkedPage.url);
    if (text(body.evidence, 400).length < 2) {
      return { ok: false, error: "a discovery from a registered source records the evidence it rests on" };
    }
    if (check0.source && registry.normalName(check0.source) !== registry.normalName(picked.name) &&
        check0.source.toLowerCase() !== picked.id) {
      return { ok: false, error: "the source " + check0.source + " is not the registered source " +
        picked.id + " (" + picked.name + ")" };
    }
    check0.source = picked.name;
  }
  const origin = sourceId ? "source" : "manual";
  if (origin === "manual") {
    if (claimed === "source") {
      return { ok: false, error: "a source discovery names its registered sourceId: without one the record is a manual entry" };
    }
    if (check0.source.length < 2) {
      return { ok: false, error: "a manual record names the public origin it was taken from" };
    }
    if (text(body.evidence, 400).length < 2) {
      return { ok: false, error: "a manual record records the evidence it rests on" };
    }
    if (!text(actor.id, 80) && !text(body.registrant, 80) && !text(body.by, 80)) {
      return { ok: false, error: "a manual record names the person who registered it" };
    }
    sourcePage = sourcefetch.safeUrl(sourcePage);
  }
  if (check0.category && !check0.known) {
    return { ok: false, error: "unknown category: " + check0.category +
      " — a category is one of the list, or one the manager added" };
  }
  const group = check0.group || (check0.known ? check0.known.group : "");
  if (group && !registry.GROUPS.some(function (one) { return one.key === group; })) {
    return { ok: false, error: "unknown group: " + group + " — trade, transport or service" };
  }
  const actorRole = text(actor.role, 20);
  const byRole = actorRole === "owner" ? "owner" : (actorRole === "manager" ? "manager"
    : (actorRole === "trade" ? "trade" : "representative"));
  let registeredBy = "";
  if (origin === "manual") {
    /* A manual entry is registered by `manual`: it is no AI discovery and
       no representative's introduction, whatever the body claims. */
    registeredBy = "manual";
  } else {
    registeredBy = text(body.registeredBy || body.discoveredBy, 40).toLowerCase();
    if (!registeredBy || registeredBy === "manual") registeredBy = byRole;
    if (registry.REGISTERED_BY.indexOf(registeredBy) === -1) registeredBy = "unknown";
  }
  const registrant = text(body.registrant, 80) || text(actor.id, 80) || text(body.by, 80) || "";

  /* A review the manager approved for this company: it is registered now. */
  const reviewId = text(body.reviewId, 80);
  let approved = null;
  if (reviewId) {
    approved = await approvedReview(reviewId, check0.company);
    if (!approved) {
      return { ok: false, status: 404,
        error: "no approved review waits for this company: " + reviewId };
    }
  } else {
    const found = await findDuplicate({ kind: check0.kind, company: check0.company,
      officialName: text(body.officialName, 160), aliases: strings(body.aliases, 120, 20),
      country: check0.country, city: text(body.city, 80), website: text(body.website || body.domain, 300),
      registryIds: strings(body.registryIds, 80, 20), contactPublic: body.contactPublic,
      sector: text(body.sector, 80), category: check0.category,
      products: strings(body.products || body.product, 120, 40),
      services: strings(body.services, 120, 40), relatedTo: strings(body.relatedTo, 120, 20) }, known);
    if (found.state === "definite") {
      if (!detailed) return redactedDuplicate();
      const first = found.matched[0] || {};
      return { ok: false, duplicate: true, state: "definite", reasons: found.reasons,
        matched: found.matched,
        error: "this " + check0.kind + " is already in the central registry (" +
          (first.id || "a record") + "): " + (found.reasons[0] || "") };
    }
    if (found.state === "probable") {
      const byName = text(actor.id, 80) || text(body.by, 80) || "owner";
      const opened = await submitReview("lead", {
        kind: check0.kind, company: check0.company,
        officialName: text(body.officialName || check0.company, 160),
        country: check0.country, city: text(body.city, 80),
        category: check0.category, group: group,
        aliases: strings(body.aliases, 120, 20), website: text(body.website || body.domain, 300),
        registryIds: strings(body.registryIds, 80, 20), contactPublic: body.contactPublic,
        source: check0.source, sourceUrl: sourcePage,
        sourceId: sourceId, origin: origin, registrant: registrant,
        evidence: text(body.evidence, 400), note: text(body.note, 300),
        products: strings(body.products || body.product, 120, 40),
        services: strings(body.services, 120, 40),
        registeredBy: registeredBy
      }, found, byName, actor);
      if (!opened.review) {
        if (opened.storage) {
          return { ok: false, status: 500, storage: true,
            error: opened.error || "the probable review could not be read" };
        }
        if (!detailed) {
          return { ok: false, probable: true, inFlight: true, status: 202, redacted: true,
            review: null,
            error: "this record is waiting for the registry review; an authorized role can review the match" };
        }
        return { ok: false, probable: true, inFlight: true, status: 202, state: "probable",
          reasons: found.reasons, matched: found.matched, review: null,
          audit: opened.audit || [], error: opened.error ||
            "another probable review of this company is being opened: no second review is made" };
      }
      if (!detailed) {
        return { ok: false, probable: true, status: 202, redacted: true,
          review: redactedReview(opened.review),
          error: "this record is waiting for the registry review; no attribution is made until the manager decides" };
      }
      return { ok: false, probable: true, status: 202, state: "probable",
        reasons: found.reasons, matched: found.matched,
        review: opened.review, audit: opened.audit,
        error: "this " + check0.kind + " may already be in the registry: the manager reviews it (" +
          opened.review.id + "); no attribution or commission is made until then" };
    }
  }

  /* The claim of an approved review: one manager's decision registers one
     record only, even when two requests name the same review with different
     countries (the company claim below would not meet). It is kept after the
     record is written. */
  let reviewClaim = null;
  if (approved) {
    reviewClaim = await takeClaim(REVIEW_USE_PREFIX + approved.id);
    if (!reviewClaim.ok) {
      if (reviewClaim.storage) {
        return { ok: false, status: 500, storage: true,
          error: "the approved review could not be claimed" };
      }
      return { ok: false, duplicate: true, status: 409,
        error: "this approved review has already been used for a registration" };
    }
  }

  /* The claim: one company is registered once, also by two requests at the same
     moment. The key of the claim is the hash of the name and the country. */
  const claim = registry.claimOf({ company: check0.company, aliases: strings(body.aliases, 120, 20),
    country: check0.country, website: text(body.website || body.domain, 300) });
  const claimKey = CLAIM_PREFIX + claim;
  let claimHold = null;
  const releaseHolds = async function () {
    await dropClaim(claimHold);
    await dropClaim(reviewClaim);
  };
  if (claim) {
    claimHold = await takeClaim(claimKey);
    if (!claimHold.ok) {
      if (claimHold.storage) {
        await dropClaim(reviewClaim);
        return { ok: false, status: 500, storage: true,
          error: "the registry claim could not be kept" };
      }
      const again = await findDuplicate({ kind: check0.kind, company: check0.company,
        country: check0.country }, known);
      if (again.state === "definite") {
        await releaseHolds();
        if (!detailed) return redactedDuplicate();
        const first = again.matched[0] || {};
        return { ok: false, duplicate: true, state: "definite", reasons: again.reasons,
          matched: again.matched,
          error: "this " + check0.kind + " is already in the central registry (" +
            (first.id || "a record") + "): " + (again.reasons[0] || "") };
      }
      await releaseHolds();
      if (!detailed) {
        return { ok: false, duplicate: true, inFlight: true, status: 409, redacted: true,
          error: "this record could not be registered now; an authorized role can review it" };
      }
      return { ok: false, duplicate: true, inFlight: true, state: "probable",
        error: "another registration of this company is in progress: no second record is made" };
    }
  }

  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const confidence = Math.min(Math.max(Math.round(Number(body.confidence) || 0), 0), 100);
  if (body.confidence !== undefined && !isFinite(Number(body.confidence))) {
    await releaseHolds();
    return { ok: false, error: "the confidence is a number from 0 to 100" };
  }
  const record = { id: idOf("LEAD"), kind: check0.kind, company: check0.company,
    officialName: text(body.officialName || check0.company, 160),
    aliases: strings(body.aliases, 120, 20),
    website: text(body.website || body.domain, 300),
    registryIds: strings(body.registryIds, 80, 20),
    contactPublic: body.contactPublic && typeof body.contactPublic === "object"
      ? { name: text(body.contactPublic.name, 120), email: text(body.contactPublic.email, 160).toLowerCase(),
        phone: text(body.contactPublic.phone, 40), website: text(body.contactPublic.website, 300),
        channel: text(body.contactPublic.channel, 80) } : null,
    country: check0.country, city: text(body.city, 80),
    group: group, category: check0.category, subcategory: text(body.subcategory, 80),
    product: text(body.product || (strings(body.products, 120, 1)[0] || ""), 120),
    products: strings(body.products, 120, 40), services: strings(body.services, 120, 40),
    routes: strings(body.routes, 120, 40), countriesCovered: strings(body.countriesCovered, 2, 60)
      .map(function (one) { return one.toUpperCase(); }),
    capacity: text(body.capacity, 120), channels: strings(body.channels, 80, 20),
    source: check0.source, sourceUrl: sourcePage,
    sourceId: sourceId, origin: origin, registrant: registrant,
    sourceHistory: [{ at: at, source: check0.source, sourceUrl: sourcePage,
      sourceId: sourceId, by: by }],
    evidence: text(body.evidence, 400), note: text(body.note, 300),
    status: "discovered", partyId: "", registeredBy: registeredBy, reviewId: reviewId,
    validation: { status: "unverified", confidence: confidence, by: "", at: 0, note: "" },
    lastCheckedAt: at, by: by, at: at, updated: at,
    history: [{ at: at, by: by, to: "discovered",
      note: (origin === "manual" ? "entered manually from " : "found in ") + check0.source }] };
  const audit = [entry("lead.discover", record, { after: { kind: record.kind,
    company: record.company, country: record.country, source: record.source,
    sourceId: record.sourceId || "", origin: record.origin, registrant: record.registrant,
    category: record.category, registeredBy: registeredBy }, note: record.company })];
  try {
    await save(record, audit, PREFIX, leads);
  } catch (err) {
    await releaseHolds();
    throw err;
  }
  if (approved) await markReviewUsed(approved.id, record.id, by);
  return { ok: true, lead: view(record, actor), storage: mode(), audit: audit,
    review: approved ? viewReview(approved) : null };
}

/* A review the manager approved for a company registration (server/parties.js
   asks this one before it registers): the review's candidate is the record. */
async function partyReview(id, company) {
  return approvedReview(id, company);
}

/* A person marks a discovered lead reviewed, or rejects it with the reason. A
   promoted lead is not moved again. */
async function move(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (REVIEW_ROLES.indexOf(text(actor.role, 20)) === -1 && actor.role !== "owner") {
    return denied("records:write");
  }
  const record = await load(body.id);
  if (!record || !leadVisible(record, actor)) {
    return { ok: false, status: 404, error: "unknown lead" };
  }
  const status = text(body.status, 20);
  if (["reviewed", "rejected"].indexOf(status) === -1) {
    return { ok: false, error: "a lead is marked reviewed or rejected" };
  }
  if (record.status === "promoted") {
    return { ok: false, error: "a promoted lead is not moved again" };
  }
  if (record.status === status) {
    return { ok: false, duplicate: true, error: "this lead is already " + status };
  }
  const reason = text(body.reason, 300);
  if (status === "rejected" && !reason) {
    return { ok: false, error: "a rejected lead needs its reason" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const before = record.status;
  record.status = status;
  record.updated = at;
  record.lastCheckedAt = at;
  if (status === "rejected") {
    record.validation = { status: "rejected", confidence: Number(record.validation && record.validation.confidence) || 0,
      by: by, at: at, note: reason };
  }
  /* A new source named with the review is added to the history: the first
     source of the record is never written over. */
  const source = text(body.source, 160);
  if (source && source !== record.source) {
    record.sourceHistory = sourceHistoryPush(record.sourceHistory, { at: at, source: source,
      sourceUrl: sourcefetch.safeUrl(body.sourceUrl), by: by });
  }
  record.history.unshift({ at: at, by: by, from: before, to: status, note: reason });
  const audit = [entry("lead." + status, record, { before: { status: before },
    after: { status: status }, note: reason })];
  await save(record, audit, PREFIX, leads);
  return { ok: true, lead: view(record, actor), storage: mode(), audit: audit };
}

/* The lead became a party record (made by the caller, server/parties.js): the
   lead is marked promoted with the party's id and keeps its own history. */
async function promoted(input, partyId) {
  const body = input && typeof input === "object" ? input : {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown lead" };
  if (record.status === "promoted") {
    return { ok: false, duplicate: true, error: "this lead was already promoted (" + record.partyId + ")" };
  }
  if (record.status === "rejected") {
    return { ok: false, error: "a rejected lead is not promoted" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || "owner";
  record.status = "promoted";
  record.partyId = text(partyId, 80);
  record.updated = at;
  record.history.unshift({ at: at, by: by, from: "reviewed", to: "promoted",
    note: "a party record was made: " + record.partyId });
  const audit = [entry("lead.promote", record, { after: { partyId: record.partyId },
    note: record.company })];
  await save(record, audit, PREFIX, leads);
  return { ok: true, lead: view(record), storage: mode(), audit: audit };
}

/* The manager checks the source and the evidence of a record and marks it: the
   record's own validation, never a party's verification. `flagged` marks a
   record that is incomplete, old or conflicting; `confirmed` that its source
   was checked; `suspected_duplicate` sends it back to the registry check. */
async function validate(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager validates a discovered record" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown lead" };
  const status = text(body.status, 30).toLowerCase();
  if (VALIDATION.indexOf(status) === -1 || status === "unverified") {
    return { ok: false, error: "the validation is one of: " + VALIDATION.join(", ") };
  }
  const confidence = body.confidence === undefined
    ? Number(record.validation && record.validation.confidence) || 0
    : Math.round(Number(body.confidence));
  if (!isFinite(confidence) || confidence < 0 || confidence > 100) {
    return { ok: false, error: "the confidence is a number from 0 to 100" };
  }
  const note = text(body.note, 300);
  if (status === "flagged" && !note) {
    return { ok: false, error: "a flagged record names what is incomplete, old or in conflict" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const before = record.validation ? record.validation.status : "unverified";
  record.validation = { status: status, confidence: confidence, by: by, at: at, note: note };
  record.lastCheckedAt = at;
  record.updated = at;
  record.history.unshift({ at: at, by: by, to: "validation:" + status, note: note });
  const audit = [entry("lead.validate", record, { before: { validation: before },
    after: { validation: status, confidence: confidence }, note: note || record.company })];
  await save(record, audit, PREFIX, leads);
  return { ok: true, lead: view(record, actor), storage: mode(), audit: audit };
}

/* The categories the manager added, and the list the record names. */
async function categoryList(input) {
  const body = input && typeof input === "object" ? input : {};
  const actor = body.who || {};
  if (!rbac.allows(actor.role, "party:read")) return denied("party:read");
  await loadEvery(CATEGORY_PREFIX, categories);
  return { ok: true, storage: mode(), groups: registry.GROUPS,
    categories: categoriesMerged() };
}

async function category(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager manages the categories" };
  }
  const key = text(body.key, 60).toLowerCase().replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) {
    return { ok: false, error: "the key of a category is lowercase letters, digits and _: e.g. customs_broker" };
  }
  if (registry.CATEGORIES.some(function (one) { return one.key === key; })) {
    return { ok: false, error: "this category is a built-in one: " + key };
  }
  const group = text(body.group, 20).toLowerCase();
  if (!registry.GROUPS.some(function (one) { return one.key === group; })) {
    return { ok: false, error: "the group is trade, transport or service" };
  }
  const en = text(body.en || body.name, 160);
  const fa = text(body.fa, 160);
  if (!en && !fa) return { ok: false, error: "a category needs its name in English or Persian" };
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const record = { id: key, key: key, group: group, en: en || fa, fa: fa || en,
    by: by, at: at, updated: at, history: [{ at: at, by: by, to: "added", note: key }] };
  const audit = [entry("lead.category", record, { after: { key: key, group: group, en: record.en,
    fa: record.fa }, recordTable: "lead_categories", note: key })];
  await save(record, audit, CATEGORY_PREFIX, categories);
  return { ok: true, category: record, storage: mode(), audit: audit };
}

/* The search scopes the manager sets (the countries and the categories of one
   search); without any, the open scope of every country and every category. */
async function scopeList(input) {
  const body = input && typeof input === "object" ? input : {};
  const actor = body.who || {};
  if (!rbac.allows(actor.role, "party:read")) return denied("party:read");
  const rows = (await loadEvery(SCOPE_PREFIX, scopes)).map(function (one) {
    return Object.assign({}, one);
  });
  return { ok: true, storage: mode(), scopes: rows.length ? rows : [OPEN_SCOPE] };
}

async function scope(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager sets a search scope" };
  }
  const name = text(body.name, 120);
  if (name.length < 2) return { ok: false, error: "a search scope needs its name" };
  const countries = strings(body.countries, 2, 200).map(function (one) { return one.toUpperCase(); });
  if (countries.some(function (one) { return !/^[A-Z]{2}$/.test(one); })) {
    return { ok: false, error: "a country of a scope is two letters: IR, AE, TR…" };
  }
  const list = strings(body.categories, 60, 100).map(function (one) { return one.toLowerCase(); });
  const valid = categoriesMerged();
  const unknown = list.filter(function (one) { return !valid.some(function (row) { return row.key === one; }); });
  if (unknown.length) {
    return { ok: false, error: "unknown category in the scope: " + unknown[0] };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const record = { id: text(body.id, 80) || idOf("SCOPE"), name: name,
    countries: countries, categories: list, active: body.active !== false,
    by: by, at: at, updated: at, history: [{ at: at, by: by, to: "saved", note: name }] };
  const audit = [entry("lead.scope", record, { after: { name: name, countries: countries,
    categories: list, active: record.active }, recordTable: "lead_scopes", note: name })];
  await save(record, audit, SCOPE_PREFIX, scopes);
  return { ok: true, scope: record, storage: mode(), audit: audit };
}

/* ---- the register of discovery sources (OD-19): the proposed sources, the
   owner's approval, the paused and rejected ones, the fetch reports and the
   old records ---- */

/* The sources and their state: the built-ins of `server/registry.js`, each
   starting `proposed`, and the ones the manager added. A reader sees the
   access of each (free open data, free with a key, terms to review, paid)
   and whether it still needs the owner's approval and why. */
async function sourcesList(input) {
  const body = input && typeof input === "object" ? input : {};
  const actor = body.who || {};
  if (!rbac.allows(actor.role, "party:read")) return denied("party:read");
  await loadEvery(SOURCE_PREFIX, sources, true);
  const rows = sourcesMerged();
  const visibleLeads = canSeeRegistryDetail(actor)
    ? await every()
    : (await every()).filter(function (one) { return leadVisible(one, actor); });
  const count = function (status) {
    return rows.filter(function (one) { return (one.status || "proposed") === status; }).length;
  };
  return { ok: true, storage: mode(), groups: registry.GROUPS,
    access: registry.ACCESS, statuses: registry.SOURCE_STATUSES,
    sources: rows.map(viewSource),
    stats: statsOf(visibleLeads, rows),
    summary: { total: rows.length, approved: count("approved"),
      proposed: count("proposed"), rejected: count("rejected"),
      paused: count("paused"),
      needsOwnerApproval: rows.filter(function (one) { return one.access !== "free_open"; }).length,
      openData: rows.filter(function (one) { return one.access === "free_open"; }).length } };
}

/* A source the manager adds to the register: its name, its domain, the
   countries and the groups of activity it covers, the access it asks for and
   why the owner's approval is needed. A built-in source is never rewritten
   here, and a source already in the register keeps its state. */
async function sourceSave(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager manages the discovery sources" };
  }
  const id = text(body.key || body.id, 60).toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(id)) {
    return { ok: false, error: "the key of a source is lowercase letters, digits and _: e.g. local_chamber" };
  }
  if (registry.SOURCES.some(function (one) { return one.id === id; })) {
    return { ok: false, error: "this source is a built-in one: " + id };
  }
  const name = text(body.name, 160);
  if (name.length < 2) return { ok: false, error: "a source needs its name" };
  const domain = registry.domainOf(body.domain || body.url || body.website);
  if (!domain) return { ok: false, error: "a source names its domain: e.g. chamber.example" };
  /* A country is read as written: trimming a longer word to two letters would
     accept "Iran" as IR instead of refusing it. */
  const rawCountries = Array.isArray(body.countries) ? body.countries
    : (text(body.countries, 400) ? [body.countries] : []);
  const countries = rawCountries.map(function (one) {
    return text(one, 80).toUpperCase();
  }).filter(Boolean).slice(0, 80);
  const list0 = countries.length ? countries : ["*"];
  if (list0.some(function (one) { return one !== "*" && !/^[A-Z]{2}$/.test(one); })) {
    return { ok: false, error: "a country of a source is two letters (IR, DE…) or * for every country" };
  }
  const groups = strings(body.groups || body.group, 20, 3)
    .map(function (one) { return one.toLowerCase(); });
  if (!groups.length) {
    return { ok: false, error: "a source names its group: trade, transport or service" };
  }
  const badGroup = groups.filter(function (one) {
    return !registry.GROUPS.some(function (row) { return row.key === one; });
  });
  if (badGroup.length) {
    return { ok: false, error: "unknown group: " + badGroup[0] + " — trade, transport or service" };
  }
  const access = text(body.access, 20).toLowerCase();
  if (registry.ACCESS.indexOf(access) === -1) {
    return { ok: false, error: "the access is one of: " + registry.ACCESS.join(", ") };
  }
  const license = text(body.license, 120);
  const why = text(body.why, 300);
  if (access !== "free_open" && why.length < 2) {
    return { ok: false, error: "a source that is not open data names why the owner's approval is needed" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const before = sources.get(id) || null;
  /* An approval belongs to the source the owner approved: changing its domain
     or its access after that approval puts it back to `proposed`, so a manager
     cannot turn an approved source into a different place (or open data) and
     keep the owner's approval. The day's count and interval stay, so editing
     a source never resets its quota. */
  const approvalLost = Boolean(before) &&
    (before.domain !== domain || before.access !== access) &&
    (before.status !== "proposed" || Boolean(before.approvedBy) ||
      before.resumeStatus === "approved");
  const record = { id: id, key: id, name: name, domain: domain,
    countries: Array.from(new Set(list0)), groups: groups,
    access: access, license: license, why: why,
    needsOwnerApproval: access !== "free_open", builtin: false,
    status: approvalLost ? "proposed" : (before ? (before.status || "proposed") : "proposed"),
    statusReason: approvalLost ? "the domain or access changed: the owner's approval is needed again"
      : (before ? before.statusReason || "" : ""),
    approvedBy: approvalLost ? "" : (before ? before.approvedBy || "" : ""),
    decidedBy: approvalLost ? "" : (before ? before.decidedBy || "" : ""),
    decidedAt: approvalLost ? 0 : (before ? Number(before.decidedAt) || 0 : 0),
    resumeStatus: approvalLost ? "" : (before ? before.resumeStatus || "" : ""),
    lastFetchAt: before ? Number(before.lastFetchAt) || 0 : 0,
    lastAutomaticAt: before ? Number(before.lastAutomaticAt) || 0 : 0,
    fetchDay: before ? Number(before.fetchDay) || 0 : 0,
    fetchCount: before ? Number(before.fetchCount) || 0 : 0,
    lastOkAt: before ? Number(before.lastOkAt) || 0 : 0,
    lastError: before ? before.lastError || "" : "",
    okCount: before ? Number(before.okCount) || 0 : 0,
    errorCount: before ? Number(before.errorCount) || 0 : 0,
    lastCheckedAt: before ? Number(before.lastCheckedAt) || 0 : 0,
    by: before ? before.by || by : by, at: before ? Number(before.at) || at : at,
    updated: at,
    history: [{ at: at, by: by, to: approvalLost ? "proposed" : (before ? "updated" : "added"),
      note: approvalLost ? "the domain or access changed: the owner's approval is needed again"
        : (name + " · " + domain) }].concat(before && Array.isArray(before.history)
      ? before.history : []).slice(0, 20) };
  const audit = [entry("lead.source.save", record, { recordTable: "lead_sources",
    recordId: record.id, before: before ? { domain: before.domain, access: before.access,
      status: before.status } : undefined,
    after: { name: name, domain: domain, groups: groups,
      access: access, countries: record.countries, status: record.status }, note: name })];
  await saveSource(record, audit);
  return { ok: true, source: viewSource(record), storage: mode(), audit: audit };
}

/* Pausing a source and resuming it: a paused source is not collected from and
   no record is made from it; resuming it returns it to the state it had
   before the pause, never to an approval it never had. */
async function sourceState(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager manages the discovery sources" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  const one = sourceFind(body.id);
  if (!one) return { ok: false, status: 404, error: "unknown source: " + text(body.id, 60) };
  const decision = text(body.decision, 20).toLowerCase();
  if (["paused", "resumed"].indexOf(decision) === -1) {
    return { ok: false, error: "a source is paused or resumed" };
  }
  const reason = text(body.reason, 300);
  if (decision === "paused" && reason.length < 2) {
    return { ok: false, error: "pausing a source needs its reason" };
  }
  if (decision === "paused" && one.status === "paused") {
    return { ok: false, duplicate: true, error: "this source is already paused" };
  }
  if (decision === "resumed" && one.status !== "paused") {
    return { ok: false, duplicate: true, error: "this source is not paused (" + one.status + ")" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const before = one.status;
  if (decision === "paused") {
    one.resumeStatus = before;
    one.status = "paused";
  } else {
    one.status = ["proposed", "approved", "rejected"].indexOf(one.resumeStatus) !== -1
      ? one.resumeStatus : (one.approvedBy ? "approved" : "proposed");
    one.resumeStatus = "";
  }
  one.statusReason = reason;
  one.updated = at;
  one.by = by;
  one.at = Number(one.at) || at;
  sourceStep(one, { at: at, by: by, from: before, to: one.status,
    note: decision + (reason ? ": " + reason : "") });
  const audit = [entry("lead.source.state", one, { recordTable: "lead_sources",
    recordId: one.id, before: { status: before }, after: { status: one.status },
    note: reason || one.name })];
  await saveSource(one, audit);
  return { ok: true, source: viewSource(one), storage: mode(), audit: audit };
}

/* The owner alone approves a source or rejects it: a source that is not
   approved is not collected from, and a rejected source names its reason. */
async function sourceApprove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (text(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner approves a discovery source" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  const one = sourceFind(body.id);
  if (!one) return { ok: false, status: 404, error: "unknown source: " + text(body.id, 60) };
  const decision = text(body.decision, 20).toLowerCase();
  if (["approved", "rejected"].indexOf(decision) === -1) {
    return { ok: false, error: "a decision is approved or rejected" };
  }
  const reason = text(body.reason, 300);
  if (decision === "rejected" && reason.length < 2) {
    return { ok: false, error: "rejecting a source needs its reason" };
  }
  if (one.status === decision) {
    return { ok: false, duplicate: true, error: "this source is already " + decision };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const before = one.status;
  one.status = decision;
  one.statusReason = reason;
  one.decidedBy = by;
  one.decidedAt = at;
  one.resumeStatus = "";
  if (decision === "approved") one.approvedBy = by;
  one.updated = at;
  one.by = by;
  one.at = Number(one.at) || at;
  sourceStep(one, { at: at, by: by, from: before, to: decision, note: reason || one.name });
  const audit = [entry("lead.source." + decision, one, { recordTable: "lead_sources",
    recordId: one.id, before: { status: before },
    after: { status: decision, approvedBy: decision === "approved" ? by : one.approvedBy || "" },
    note: reason || one.name })];
  await saveSource(one, audit);
  return { ok: true, source: viewSource(one), storage: mode(), audit: audit };
}

/* A fetch of a source reported by the person who ran it: its day, whether it
   worked, and on a failure its code (403, timeout, robots…) and note. The
   state of the source is updated and its status is not changed here: pausing
   or approving a source stays the owner's and the manager's decision. */
async function sourceReport(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager reports a fetch of a discovery source" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  const one = sourceFind(body.id);
  if (!one) return { ok: false, status: 404, error: "unknown source: " + text(body.id, 60) };
  const good = body.ok === true || body.ok === "true" || body.ok === 1 || body.ok === "ok";
  const code = text(body.code, 60);
  if (!good && !code) {
    return { ok: false, error: "a failed fetch names its code: 403, timeout, robots, empty…" };
  }
  const note = text(body.note, 300);
  const at = Number(body.at) > 0 ? Number(body.at) : nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  one.lastFetchAt = at;
  one.lastCheckedAt = at;
  one.updated = nowMs();
  one.by = by;
  one.at = Number(one.at) || one.updated;
  if (good) {
    one.lastOkAt = at;
    one.lastError = "";
    one.okCount = (Number(one.okCount) || 0) + 1;
  } else {
    one.lastError = code + (note ? " — " + note : "");
    one.errorCount = (Number(one.errorCount) || 0) + 1;
  }
  sourceStep(one, { at: at, by: by, to: good ? "fetched" : "fetch failed",
    note: good ? (note || "ok") : one.lastError });
  const audit = [entry("lead.source.report", one, { recordTable: "lead_sources",
    recordId: one.id, after: { ok: good, code: good ? "" : code, lastFetchAt: at,
      lastError: one.lastError }, note: good ? (note || one.name) : one.lastError })];
  await saveSource(one, audit);
  return { ok: true, source: viewSource(one), storage: mode(), audit: audit };
}

/* ---- the real check of a record's page (OD-19, round 32) ---- */

/* The codes a controlled fetch can give, as the record and the panel read
   them: a page that is gone, a site that blocks, a rate limit, an address
   that is not public (this server, a private network, a metadata service),
   a name that does not resolve, a status, invalid content, too large, a
   redirect, a timeout or the day's own ceiling (`daily_cap`). */
function resultOfCode(code) {
  const key = String(code || "");
  if (key === "timeout") return "timeout";
  if (key === "gone") return "gone";
  if (["blocked", "remote_rate_limit", "redirect_off_domain", "off_domain",
    "insecure", "bad_url", "private_address", "dns_failed", "redirect",
    "daily_cap", "http_3", "http_4"].indexOf(key) !== -1) return "blocked";
  if (["content_type", "too_large", "empty"].indexOf(key) !== -1) return "invalid";
  if (key.indexOf("http_4") === 0) return "blocked";
  return "unavailable";
}

function fetchError(fetched) {
  const code = text(fetched && fetched.code, 60) || "error";
  const note = text(fetched && fetched.note, 120);
  return code + (note ? " — " + note : "");
}

/* The minimum interval between two controlled fetches of one source: the
   day of its last fetch made here is kept in the source's own state, so a
   restart does not reset the limit. A reported fetch (sourceReport) is not
   a fetch made here and does not start the interval. */
function rateWait(one, at) {
  const last = Number(one && one.lastAutomaticAt) || 0;
  if (!last) return 0;
  const gap = at - last;
  return gap < sourcefetch.LIMITS.minIntervalMs
    ? Math.max(1, sourcefetch.LIMITS.minIntervalMs - gap) : 0;
}

/* The hold of one source's fetch. In memory it is one map entry checked and
   set without an intervening await; with a database it is one `claimMeta` row
   (the primary key is the lock two processes share, no migration). The expiry
   is kept with the row and deleted only when the exact expired value is still
   there, so a lock another process has just taken again is never removed. */
async function acquireFetchHold(sourceId, at) {
  const id = text(sourceId, 60).toLowerCase();
  const key = HOLD_PREFIX + id;
  const token = crypto.randomBytes(8).toString("hex");
  const until = at + HOLD_MS;
  const value = token + "|" + until;
  const busy = function (wait) {
    return { ok: false, status: 429, code: "in_flight",
      retryAfterMs: Math.max(1, Math.round(wait)),
      error: "the source " + id + " is being fetched now: no second fetch at the same moment" };
  };
  if (!pool) {
    const held = holds.get(key);
    if (held && held.until > at) return busy(held.until - at);
    holds.set(key, { token: token, value: value, until: until });
    return { ok: true, key: key, value: value, store: null };
  }
  const store = pool;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let claimed = false;
    try {
      claimed = await db.claimMeta(store, key, value);
    } catch (err) {
      console.error("[irx] the fetch hold could not be kept:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the discovery fetch could not be reserved" };
    }
    if (claimed) return { ok: true, key: key, value: value, store: store };
    let rows = null;
    try {
      rows = await db.readMeta(store, key);
    } catch (err) {
      console.error("[irx] the fetch hold could not be read:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the discovery fetch could not be reserved" };
    }
    const found = rows.filter(function (row) { return row.key === key; })[0];
    if (!found) continue;
    const parts = String(found.value || "").split("|");
    const oldUntil = Number(parts[parts.length - 1]) || 0;
    if (oldUntil > at) return busy(oldUntil - at);
    try {
      await store.query("delete from meta where key = $1 and value = $2",
        [key, found.value]);
    } catch (err) {
      console.error("[irx] an expired fetch hold could not be released:", err.message);
      return { ok: false, status: 500, storage: true,
        error: "the discovery fetch could not be reserved" };
    }
  }
  return busy(500);
}

async function releaseFetchHold(hold) {
  if (!hold || !hold.key || !hold.value) return;
  if (!hold.store) {
    const held = holds.get(hold.key);
    if (held && held.value === hold.value) holds.delete(hold.key);
    return;
  }
  try {
    await hold.store.query("delete from meta where key = $1 and value = $2",
      [hold.key, hold.value]);
  } catch (err) {
    console.error("[irx] the fetch hold could not be released:", err.message);
  }
}

/* Reserve one fetch of a source before any request is made: hold the source,
   read its state again from the store (strictly, never from a stale copy),
   check the owner's approval, the open access, the day's ceiling and the
   minimum interval, then write the day's count and the start time before
   fetching. A second instance, a restart, or a crash after this line can
   never make the ceiling pass or forget the interval. A crash before the
   page is fetched loses one slot of the day (conservative, never over quota). */
async function reserveFetch(sourceId, at) {
  const hold = await acquireFetchHold(sourceId, at);
  if (!hold.ok) return hold;
  const refused = async function (result) {
    await releaseFetchHold(hold);
    return result;
  };
  try {
    await loadEvery(SOURCE_PREFIX, sources, true);
    const one = sourceFind(sourceId);
    if (!one) {
      return await refused({ ok: false, status: 404, error: "unknown source: " + sourceId });
    }
    if (one.status !== "approved") {
      return await refused({ ok: false, status: 403, permission: "source:approved",
        error: "the source " + sourceId + " is not approved by the owner (" + one.status + ")" });
    }
    if (one.access !== "free_open") {
      return await refused({ ok: false, status: 403, permission: "source:access",
        error: "the source " + sourceId + " is " + one.access +
          ": only an open source is fetched here, with no key and no terms to review" });
    }
    const cap = sourcefetch.dailyWait(one, at);
    if (cap.wait) {
      const day = Math.floor(at / 86400000);
      const next = (day + 1) * 86400000 - at;
      return await refused({ ok: false, status: 429, code: "daily_cap",
        retryAfterMs: Math.max(1, next),
        error: "this server has already made " + cap.max +
          " fetches of this source today: no more today" });
    }
    const wait = rateWait(one, at);
    if (wait > 0) {
      return await refused({ ok: false, status: 429, retryAfterMs: wait,
        error: "the source " + sourceId + " was fetched less than " +
          Math.round(sourcefetch.LIMITS.minIntervalMs / 1000) + " s ago: wait before the next fetch" });
    }
    const day = Math.floor(at / 86400000);
    const sameDay = Number(one.fetchDay) === day;
    one.fetchDay = day;
    one.fetchCount = (sameDay ? Number(one.fetchCount) || 0 : 0) + 1;
    one.lastAutomaticAt = at;
    one.updated = at;
    const audit = [entry("lead.source.fetch.reserve", one, {
      recordTable: "lead_sources", recordId: one.id,
      after: { fetchDay: day, fetchCount: one.fetchCount, lastAutomaticAt: at },
      note: one.name + " · fetch reserved" })];
    try {
      await saveSource(one, audit);
    } catch (err) {
      console.error("[irx] the fetch reservation could not be saved:", err.message);
      await releaseFetchHold(hold);
      return { ok: false, status: 500, storage: true,
        error: "the discovery fetch could not be reserved" };
    }
    return { ok: true, source: one, hold: hold };
  } catch (err) {
    console.error("[irx] the discovery source could not be read for a fetch:", err.message);
    await releaseFetchHold(hold);
    return { ok: false, status: 500, storage: true,
      error: "the discovery source could not be read for a fetch" };
  }
}

/* A real fetch is reported on the source: its day, its result, its error
   and its counts; the status of the source is not changed here. A fetch
   reserved before its request (`info.reserved`) was already counted and
   already moved the interval, so it is not counted a second time here. */
function applyFetch(one, info) {
  const at = Number(info.at) || nowMs();
  one.lastFetchAt = at;
  one.lastCheckedAt = at;
  one.updated = at;
  one.by = info.by || one.by || "";
  one.at = Number(one.at) || at;
  /* The day's count of fetches made here (OD-19, round 33): a report of a
     fetch by a person (`automatic: false`) is not a fetch made here and
     does not count toward the ceiling of LIMITS.maxPerDay. */
  if (info.automatic !== false && info.reserved !== true) {
    const day = Math.floor(at / 86400000);
    const sameDay = Number(one.fetchDay) === day;
    one.fetchCount = (sameDay ? Number(one.fetchCount) || 0 : 0) + 1;
    one.fetchDay = day;
    one.lastAutomaticAt = at;
  }
  if (info.ok) {
    one.lastOkAt = at;
    one.lastError = "";
    one.okCount = (Number(one.okCount) || 0) + 1;
  } else {
    one.lastError = info.error || "error";
    one.errorCount = (Number(one.errorCount) || 0) + 1;
  }
  sourceStep(one, { at: at, by: info.by || "owner",
    to: info.ok ? "fetched" : "fetch failed",
    note: info.note || (info.ok ? "ok" : one.lastError) });
  return one;
}

/* A new check of a discovered record against its source: a real fetch and
   an inspection of what came back, never a note in the history. Only a
   source the owner approved and that is `free_open` is fetched: one https
   page on its domain, a short timeout, a capped answer, and a minimum
   interval between two fetches. The page is hashed and read for the
   company's name: a hash that differs from the last one is a changed page,
   a page that does not name the company is recorded as not found, and a
   network error, a timeout, a gone or blocked page or invalid content is
   recorded as what it is. A failed fetch does not move the day of the last
   real check, and no check ever changes the validation or the status of
   the record: that stays the owner's or the manager's decision
   (`validate`). The first source, its page and its evidence are never
   written over. The transport and the clock of the third argument are for
   the tests only; the server calls it with none. */
async function recheck(input, who, opts) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager checks a source page again" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown lead" };
  if (record.status === "rejected") {
    return { ok: false, error: "a rejected lead is not checked again" };
  }
  const sourceId = text(record.sourceId, 60).toLowerCase();
  if (!sourceId) {
    return { ok: false, error: "a recheck fetches the page of a registered source: " +
      "this record is a manual entry with no approved source" };
  }
  if (body.sourceId && text(body.sourceId, 60).toLowerCase() !== sourceId) {
    return { ok: false, error: "this record came from the source " + sourceId +
      ": a recheck does not change its source" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  let picked = sourceFind(sourceId);
  if (!picked) return { ok: false, status: 404, error: "unknown source: " + sourceId };
  if (picked.status !== "approved") {
    return { ok: false, status: 403, permission: "source:approved",
      error: "the source " + sourceId + " is not approved by the owner (" + picked.status + ")" };
  }
  if (picked.access !== "free_open") {
    return { ok: false, status: 403, permission: "source:access",
      error: "the source " + sourceId + " is " + picked.access +
        ": only an open source is fetched here, with no key and no terms to review" };
  }
  const lastPage = record.lastCheck && record.lastCheck.url ? record.lastCheck.url
    : (record.sourceUrl || "");
  const pageInput = text(body.sourceUrl, 300) || lastPage;
  if (!pageInput) return { ok: false, error: "a recheck names the page URL it checks" };
  const checkedPage = sourcefetch.checkUrl(pageInput, picked.domain);
  if (!checkedPage.ok) {
    return { ok: false, error: "the page is not a permitted https page of the approved source " +
      picked.id };
  }
  const page = checkedPage.url;
  const savedPage = sourcefetch.safeUrl(page);
  const clock = opts && typeof opts.clock === "function" ? opts.clock : nowMs;
  const transport = opts && typeof opts.transport === "function" ? opts.transport : undefined;
  const resolve = opts && typeof opts.resolve === "function" ? opts.resolve : undefined;
  const at = clock();
  const reserved = await reserveFetch(sourceId, at);
  if (!reserved.ok) return reserved;
  picked = reserved.source;
  try {
    const stillPage = sourcefetch.checkUrl(page, picked.domain);
    if (!stillPage.ok) {
      return { ok: false, error: "the page is not a permitted https page of the approved source " +
        picked.id };
    }
    const by = text(body.by, 80) || text(actor.id, 80) || "owner";
    const note = text(body.note, 300);
    const before = Number(record.lastCheckedAt) || 0;
    const beforeHash = record.sourceHash || "";
    const fetched = await sourcefetch.fetchControlled({ url: page, domain: picked.domain,
      transport: transport, resolve: resolve, source: picked, at: at,
      dailyReserved: true });
  const checkedAt = clock();
  let result = "";
  let contentOk = false;
  let matched = false;
  let matchedBy = "";
  let hash = "";
  let bytes = 0;
  let code = "";
  let http = 0;
  if (!fetched.ok) {
    code = fetched.code || "error";
    http = Number(fetched.http) || 0;
    result = resultOfCode(code);
  } else {
    contentOk = true;
    bytes = Number(fetched.bytes) || 0;
    hash = fetched.hash || "";
    http = Number(fetched.http) || 0;
    const seen = sourcefetch.inspect(fetched.text, record);
    matched = seen.matched === true;
    matchedBy = seen.matchedBy || "";
    if (!matched) result = "not_found";
    else if (!beforeHash) result = "fetched";
    else result = beforeHash === hash ? "same" : "changed";
  }
  const check = { at: checkedAt, by: by,
    url: sourcefetch.safeUrl(fetched.ok && fetched.finalUrl ? fetched.finalUrl : page),
    sourceId: sourceId, result: result,
    ok: contentOk, code: code, http: http, bytes: bytes, hash: hash, matched: matched,
    matchedBy: matchedBy,
    changed: contentOk && matched && beforeHash ? beforeHash !== hash : null,
    note: contentOk
      ? (matched
        ? (result === "changed" ? "the page changed since the last check" : note)
        : "the page does not name the company")
      : fetchError(fetched) };
  /* The fetch is reported on the source (its day, its error and its
     counts); the status of the source is not changed here. */
  applyFetch(picked, { at: checkedAt, by: by, ok: contentOk,
    reserved: true,
    error: contentOk ? "" : fetchError(fetched),
    note: "recheck of " + record.id + ": " + result });
  const sourceAudit = [entry("lead.source.fetch", picked, { recordTable: "lead_sources",
    recordId: picked.id, after: { ok: contentOk, code: contentOk ? "" : code, result: result,
      lastFetchAt: checkedAt, lastError: picked.lastError },
    note: picked.name + " · " + result })];
  await saveSource(picked, sourceAudit);
  /* The record: the check is kept, a new page is added to the history (the
     first source and page stay), and only a real fetch whose content was
     inspected moves the day of the last check. The validation and the
     status of the record are never changed here. */
  record.checks = [check].concat(Array.isArray(record.checks) ? record.checks : []).slice(0, 10);
  record.lastCheck = check;
  const knownPage = (record.sourceHistory || []).some(function (one) {
    return one && one.sourceUrl === savedPage;
  });
  if (page !== record.sourceUrl && !knownPage) {
    record.sourceHistory = sourceHistoryPush(record.sourceHistory, { at: checkedAt,
      source: picked.name, sourceId: sourceId, sourceUrl: savedPage, by: by });
  }
  if (contentOk) {
    record.lastCheckedAt = checkedAt;
    record.sourceHash = hash;
    record.updated = checkedAt;
  }
  record.history.unshift({ at: checkedAt, by: by,
    to: contentOk ? "checked:" + result : "check failed",
    note: note || (contentOk ? result : fetchError(fetched)) });
  const audit = [entry("lead.recheck", record, {
    before: { lastCheckedAt: before, sourceHash: beforeHash },
    after: { lastCheckedAt: Number(record.lastCheckedAt) || 0, result: result,
      matched: matched, hash: hash, code: contentOk ? "" : code, sourceId: sourceId },
    note: note || record.company })];
  await save(record, audit, PREFIX, leads);
  return { ok: true, checked: contentOk, result: result, check: viewCheck(check),
    lead: view(record, actor), source: viewSource(picked), storage: mode(),
    audit: audit.concat(sourceAudit) };
  } finally {
    await releaseFetchHold(reserved.hold);
  }
}

/* A prepared, limited test of one free public source (OD-19, round 32): one
   query of the three built-ins that need no key (gleif, wikidata, overpass),
   built from a fixed template with one company name, fetched under the same
   control as `recheck` and shown as candidate fields. It writes no lead and
   no party: nothing is collected into the register. The source must be
   approved by the owner and be `free_open`. */
async function probe(input, who, opts) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager runs the prepared test of a discovery source" };
  }
  await loadEvery(SOURCE_PREFIX, sources, true);
  const sourceId = text(body.sourceId || body.id, 60).toLowerCase();
  let one = sourceFind(sourceId);
  if (!one) return { ok: false, status: 404, error: "unknown source: " + text(sourceId, 60) };
  if (one.status !== "approved") {
    return { ok: false, status: 403, permission: "source:approved",
      error: "the source " + sourceId + " is not approved by the owner (" + one.status + ")" };
  }
  if (one.access !== "free_open") {
    return { ok: false, status: 403, permission: "source:access",
      error: "the source " + sourceId + " is " + one.access +
        ": the prepared test uses an open source only, with no key and no terms to review" };
  }
  const asked = text(body.name || body.company, 160);
  const url = sourcefetch.probeUrl(sourceId, asked);
  if (!url) {
    return { ok: false, error: "no prepared query for the source " + sourceId +
      " (a probe is prepared for gleif, wikidata, overpass and nominatim), or the company name is missing" };
  }
  const clock = opts && typeof opts.clock === "function" ? opts.clock : nowMs;
  const transport = opts && typeof opts.transport === "function" ? opts.transport : undefined;
  const resolve = opts && typeof opts.resolve === "function" ? opts.resolve : undefined;
  const at = clock();
  const reserved = await reserveFetch(sourceId, at);
  if (!reserved.ok) return reserved;
  one = reserved.source;
  try {
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const fetched = await sourcefetch.fetchControlled({ url: url, domain: one.domain,
    transport: transport, resolve: resolve, source: one, at: at, dailyReserved: true });
  const doneAt = clock();
  applyFetch(one, { at: doneAt, by: by, ok: Boolean(fetched.ok), reserved: true,
    error: fetched.ok ? "" : fetchError(fetched),
    note: "prepared test: " + (fetched.ok ? "fetched" : text(fetched.code, 60)) });
  let candidates = [];
  let read = null;
  if (fetched.ok) {
    read = sourcefetch.extract(sourceId, fetched.text);
    candidates = read.ok ? read.candidates.slice(0, 5) : [];
  }
  /* Candidate quality and the central-registry check are shown before a
     manager can record anything. A failed registry read is not the same as
     `new`: it leaves the duplicate state unavailable and registration must retry. */
  let known = null;
  let duplicateCheck = candidates.length ? "unavailable" : "not_run";
  if (candidates.length) {
    try {
      const parties = require("./parties.js");
      known = { parties: await parties.every(), leads: await every(true) };
      duplicateCheck = "complete";
    } catch (err) {
      console.error("[irx] the registry could not be read for the prepared test");
    }
    candidates = candidates.map(function (one) {
      const confidence = sourcefetch.confidenceOf(one.name, asked);
      const flags = Array.isArray(one.reviewFlags) ? one.reviewFlags.slice(0, 12) : [];
      const addFlag = function (flag) {
        if (flags.indexOf(flag) === -1) flags.push(flag);
      };
      const ids = Array.isArray(one.registryIds) ? one.registryIds.slice(0, 10) : [];
      if (!one.name) addFlag("missing_name");
      if (!one.country) addFlag("missing_country");
      if (!ids.length && !one.id && !one.lei) addFlag("missing_source_id");
      if (!sourcefetch.safeUrl(one.sourceUrl)) addFlag("missing_evidence_page");
      if (confidence < 100) addFlag("name_not_exact");
      const incomplete = flags.some(function (flag) {
        return ["missing_name", "missing_country", "missing_source_id", "missing_evidence_page",
          "registration_status_missing", "entity_status_missing", "description_missing"]
          .indexOf(flag) !== -1;
      });
      const ambiguous = one.ambiguous === true || confidence < 100 ||
        flags.indexOf("identity_ambiguous") !== -1;
      const found = known ? registry.classify({ company: one.name, country: one.country || "",
        website: one.website || "", registryIds: ids }, known) : null;
      return Object.assign({}, one, { registryIds: ids, sourceUrl: sourcefetch.safeUrl(one.sourceUrl),
        confidence: confidence, incomplete: incomplete, ambiguous: ambiguous,
        needsHumanReview: true,
        reviewStatus: incomplete ? "incomplete" : (ambiguous ? "ambiguous" : "review_required"),
        reviewFlags: flags, duplicate: found ? found.state : "unavailable",
        duplicateReasons: found ? (found.reasons || []).slice(0, 5)
          : ["central_registry_unavailable"] });
    });
  }
  const result = fetched.ok ? "fetched" : resultOfCode(fetched.code);
  const audit = [entry("lead.source.probe", one, { recordTable: "lead_sources",
    recordId: one.id, after: { ok: Boolean(fetched.ok), result: result,
      candidates: candidates.length, lastFetchAt: doneAt }, note: one.name })];
  await saveSource(one, audit);
  return { ok: true, probed: Boolean(fetched.ok && read && read.ok),
    fetched: Boolean(fetched.ok), result: result,
    code: fetched.ok ? "" : text(fetched.code, 60),
    note: fetched.ok ? ((read && read.error) || "") : text(fetched.note, 200),
    candidates: candidates, count: candidates.length, duplicateCheck: duplicateCheck,
    bytes: Number(fetched.bytes) || 0, hash: fetched.hash || "",
    url: sourcefetch.safeUrl(fetched.finalUrl || url),
    source: viewSource(one), storage: mode(), audit: audit };
  } finally {
    await releaseFetchHold(reserved.hold);
  }
}

/* The discovery statistics (OD-19, round 32): a record counts as an
   automatic discovery only when its origin is `source` and the source it
   names is approved by the owner now. A manual entry is counted apart and
   never as automatic; a record whose source is waiting for approval,
   paused or rejected is counted apart too. Nothing here changes a record. */
function statsOf(rows, merged) {
  const approved = (merged || []).filter(function (one) { return one.status === "approved"; })
    .map(function (one) { return one.id; });
  const out = { total: rows.length, automatic: 0, manual: 0, fromSourceNotApproved: 0,
    byOrigin: { source: 0, manual: 0 },
    byStatus: { discovered: 0, reviewed: 0, promoted: 0, rejected: 0 }, bySource: {} };
  rows.forEach(function (one) {
    const origin = one.origin || (one.sourceId ? "source" : "manual");
    out.byOrigin[origin] = (out.byOrigin[origin] || 0) + 1;
    const status = text(one.status, 20) || "discovered";
    out.byStatus[status] = (out.byStatus[status] || 0) + 1;
    if (origin === "source" && one.sourceId) {
      out.bySource[one.sourceId] = (out.bySource[one.sourceId] || 0) + 1;
      if (approved.indexOf(one.sourceId) !== -1) out.automatic += 1;
      else out.fromSourceNotApproved += 1;
    } else {
      out.manual += 1;
    }
  });
  return out;
}

async function statistics() {
  await loadEvery(SOURCE_PREFIX, sources, true);
  return { ok: true, storage: mode(), stats: statsOf(await every(), sourcesMerged()) };
}

/* The old records: a lead not checked within `days` (180 by default) and a
   source not fetched within `days` once it was fetched at all. Nothing is
   changed here: the manager reads them and decides which to check again. */
async function stale(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = body.who || {};
  if (!rbac.allows(actor.role, "party:read")) return denied("party:read");
  if (!canSeeRegistryDetail(actor)) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the stale registry reading is for roles that may read the whole registry" };
  }
  const days = body.days === undefined || body.days === null || body.days === ""
    ? 180 : Math.round(Number(body.days));
  if (!isFinite(days) || days < 1) {
    return { ok: false, error: "days is a number of days from 1" };
  }
  const now = Number(body.now) > 0 ? Number(body.now) : nowMs();
  const cutoff = now - days * 86400000;
  const rows = (await every()).filter(function (one) {
    const at = Number(one.lastCheckedAt) || Number(one.at) || 0;
    return at < cutoff;
  }).sort(function (left, right) {
    return (Number(left.lastCheckedAt) || Number(left.at) || 0) -
      (Number(right.lastCheckedAt) || Number(right.at) || 0);
  });
  await loadEvery(SOURCE_PREFIX, sources, true);
  const sourceRows = sourcesMerged().filter(function (one) {
    const at = Number(one.lastFetchAt) || 0;
    return at > 0 && at < cutoff;
  }).sort(function (left, right) {
    return (Number(left.lastFetchAt) || 0) - (Number(right.lastFetchAt) || 0);
  });
  return { ok: true, storage: mode(), days: days, now: now, cutoff: cutoff,
    count: rows.length,
    leads: rows.slice(0, 200).map(function (one) { return view(one, actor); }),
    sourceCount: sourceRows.length,
    sources: sourceRows.map(viewSource) };
}

/* A representative's supplementary information or opportunity about a company
   already in the registry (the party is handed by the caller, `server/parties.js`
   has found it): recorded as a new activity and reviewed by the manager. It is
   never an attribution and it never earns a commission. */
async function activity(input, who, company) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!rbac.allows(actor.role, "records:write")) return denied("records:write");
  if (!company) return { ok: false, status: 404, error: "unknown company: " + text(body.partyId, 80) };
  const note = text(body.note, 600);
  if (note.length < 2) return { ok: false, error: "the activity names what the information is" };
  const source = text(body.source, 160);
  if (source.length < 2) return { ok: false, error: "the activity names its public source" };
  const repId = text(actor.repId, 80) ||
    (rbac.allows(actor.role, "records:all") ? text(body.repId, 80) : "");
  if (!repId) {
    return { ok: false, status: 403, permission: "records:own",
      error: "an activity names the representative it comes from" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  const sourcePage = sourcefetch.safeUrl(body.sourceUrl);
  const record = { id: idOf("ACT"), partyId: text(company.id, 80),
    company: text(company.company, 160), repId: repId, note: note,
    evidence: text(body.evidence, 400), source: source, sourceUrl: sourcePage,
    status: "submitted", by: by, at: at, updated: at, reason: "",
    history: [{ at: at, by: by, to: "submitted", note: source }] };
  const audit = [entry("rep.activity", record, { recordTable: "representative_activities",
    recordId: record.id, requestId: text(body.requestId, 80),
    after: { partyId: record.partyId, repId: record.repId, source: source },
    note: "a new activity about a company already in the registry: no attribution" })];
  await save(record, audit, ACTIVITY_PREFIX, activities);
  return { ok: true, activity: viewActivity(record), storage: mode(), audit: audit,
    note: "recorded as a new activity; it is not an introduction and earns no commission" };
}

async function activityReview(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = actorOf(who, body);
  if (!decider(actor)) {
    return { ok: false, status: 403, permission: "party:write",
      error: "only the owner or the manager reviews an activity" };
  }
  const record = await loadOne(ACTIVITY_PREFIX, activities, body.id);
  if (!record) return { ok: false, status: 404, error: "unknown activity" };
  if (record.status !== "submitted") {
    return { ok: false, duplicate: true, error: "this activity is already " + record.status };
  }
  const status = text(body.status, 20).toLowerCase();
  if (["reviewed", "rejected"].indexOf(status) === -1) {
    return { ok: false, error: "an activity is reviewed or rejected" };
  }
  const reason = text(body.reason, 300);
  if (status === "rejected" && !reason) {
    return { ok: false, error: "a rejected activity needs its reason" };
  }
  const at = nowMs();
  const by = text(body.by, 80) || text(actor.id, 80) || "owner";
  record.status = status;
  record.reason = reason;
  record.updated = at;
  record.history.unshift({ at: at, by: by, from: "submitted", to: status, note: reason });
  const audit = [entry("rep.activity." + status, record, {
    recordTable: "representative_activities", recordId: record.id,
    before: { status: "submitted" }, after: { status: status }, note: reason || record.note })];
  await save(record, audit, ACTIVITY_PREFIX, activities);
  return { ok: true, activity: viewActivity(record), storage: mode(), audit: audit };
}

/* The list a reader may see: the discovered records, the reviews waiting for the
   manager, the categories and the scopes the manager set, and the activities of
   the representatives. The public contact of a record is the owner's and the
   manager's only. */
async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "party:read")) return denied("party:read");
  const full = rbac.allows(who.role, "records:all") || who.role === "system";
  const actorId = text(who.id, 80);
  const rows = (await every()).filter(function (one) {
    if (full) return true;
    if (!actorId) return false;
    return String(one.by || "") === actorId || String(one.registrant || "") === actorId;
  }).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  const reviewRows = (await loadEvery(REVIEW_PREFIX, reviews)).filter(function (one) {
    if (full) return true;
    return Boolean(actorId) && String(one.by || "") === actorId;
  }).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  const activityRows = (await loadEvery(ACTIVITY_PREFIX, activities)).filter(function (one) {
    if (full) return true;
    if (who.repId && String(one.repId || "") === String(who.repId)) return true;
    return Boolean(actorId) && String(one.by || "") === actorId;
  }).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  await loadEvery(CATEGORY_PREFIX, categories);
  await loadEvery(SCOPE_PREFIX, scopes);
  await loadEvery(SOURCE_PREFIX, sources, true);
  const scopeRows = Array.from(scopes.values());
  const mergedSources = sourcesMerged();
  return { ok: true, storage: mode(), leads: rows.slice(0, 300).map(function (one) {
    return view(one, who);
  }), reviews: reviewRows.slice(0, 100).map(function (one) {
    return full ? viewReview(one) : redactedReview(one);
  }),
    categories: categoriesMerged(),
    scopes: scopeRows.length ? scopeRows.map(function (one) { return Object.assign({}, one); })
      : [OPEN_SCOPE],
    activities: activityRows.slice(0, 100).map(viewActivity),
    sources: mergedSources.map(viewSource),
    stats: statsOf(rows, mergedSources) };
}

function forget() {
  leads.clear();
  reviews.clear();
  categories.clear();
  scopes.clear();
  activities.clear();
  claims.clear();
  sources.clear();
  holds.clear();
}

module.exports = {
  PREFIX: PREFIX,
  KINDS: KINDS,
  STATUSES: STATUSES,
  REVIEW_ROLES: REVIEW_ROLES,
  REVIEW_STATUSES: REVIEW_STATUSES,
  VALIDATION: VALIDATION,
  DECIDERS: DECIDERS,
  CATEGORY_PREFIX: CATEGORY_PREFIX,
  SCOPE_PREFIX: SCOPE_PREFIX,
  REVIEW_PREFIX: REVIEW_PREFIX,
  ACTIVITY_PREFIX: ACTIVITY_PREFIX,
  CLAIM_PREFIX: CLAIM_PREFIX,
  REVIEW_USE_PREFIX: REVIEW_USE_PREFIX,
  SOURCE_PREFIX: SOURCE_PREFIX,
  OPEN_SCOPE: OPEN_SCOPE,
  mode: mode,
  attach: attach,
  load: load,
  every: every,
  view: view,
  viewCheck: viewCheck,
  viewReview: viewReview,
  viewActivity: viewActivity,
  viewSource: viewSource,
  sourcesMerged: sourcesMerged,
  discover: discover,
  check: check,
  move: move,
  promoted: promoted,
  validate: validate,
  categoriesMerged: categoriesMerged,
  categoryList: categoryList,
  category: category,
  scopeList: scopeList,
  scope: scope,
  sourcesList: sourcesList,
  sourceSave: sourceSave,
  sourceState: sourceState,
  sourceApprove: sourceApprove,
  sourceReport: sourceReport,
  recheck: recheck,
  probe: probe,
  stale: stale,
  statistics: statistics,
  statsOf: statsOf,
  activity: activity,
  activityReview: activityReview,
  submitReview: submitReview,
  approvedReview: approvedReview,
  partyReview: partyReview,
  markReviewUsed: markReviewUsed,
  reviewDecide: reviewDecide,
  reviewByLead: reviewByLead,
  list: list,
  forget: forget
};
