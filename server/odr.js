/* IRX — the Owner Decision Register (ODR), the one runtime register of the
   policies the Owner has approved. The historical ledger stays in
   docs/IRX-OWNER-DECISIONS.md; this file holds the current wording, its version
   and the changes made after it.

   What is enforced here, not in a page:
   - only the owner changes a decision or a grant, and every change names the
     Owner authorization it was made under;
   - a change writes a new version and keeps the previous wording in history:
     a decision is never silently rewritten;
   - the owner reads the full register; another account reads only the active
     policy portions of the topics the owner explicitly granted it, never the
     approval evidence or the change history;
   - every grant and revocation is recorded with its actor, time, note and audit
     line. Private management, financial or personal information is never put in
     a technical view by this file.
   No external service is called and no decision is made here on the Owner's
   behalf. */

const crypto = require("crypto");
const db = require("./db.js");
const accounts = require("./accounts.js");

const PREFIX = "irx:odr:";
const GRANT_PREFIX = "irx:odrgrant:";
const TOPICS = ["identity", "commercial", "commission", "communication", "language",
  "privacy", "security", "infrastructure", "legal", "discovery", "operations", "governance"];
const STATUSES = ["active", "superseded", "rejected", "owner_required", "withdrawn"];

const SEED = [
  { id: "OD-01", topic: "identity", status: "active", date: "2026-12-15",
    wording: "IRX is an introduction and trade-facilitation platform, not a seller or goods owner; Iran is one market; the four trade paths are domestic, export, import and global service; independent representatives only; controlled stepwise disclosure with no default direct contact.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-01" },
  { id: "OD-02", topic: "commission", status: "superseded", date: "2026-12-15",
    wording: "Historical reward policy: buyer 15% and supplier 15% of net IRX commission actually collected, combined cap 25%, service 10-15% of divisible net service income, 180-day attribution, payment only after collection and owner approval.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-02; rate and cap parts superseded by OD-29-03",
    supersededBy: "OD-29-03" },
  { id: "OD-03", topic: "operations", status: "active", date: "2026-12-15",
    wording: "Zero-cost policy: no paid service, API, model, infrastructure, subscription or credit without the Owner's separate approval; free alternatives or a connectable boundary are used.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-03" },
  { id: "OD-04", topic: "security", status: "active", date: "2026-12-15",
    wording: "No commit, push, merge, deploy, real migration or database change, secret change, reset or restore, real payment, real message or external channel without the Owner's explicit permission.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-04" },
  { id: "OD-14", topic: "commission", status: "active", date: "2026-12-16",
    wording: "A representative share is paid only after the deal is fully settled with IRX, the income is collected, the share is approved, and the owner or an authorised finance role records the real deposit with its receipt; no final payment state before the real deposit.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-14" },
  { id: "OD-15", topic: "commission", status: "superseded", date: "2026-12-16",
    wording: "Historical service reward policy: 10-15% shown only as a suggested rate; final amount and terms negotiated and approved for each collaboration.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-15; rate framework superseded by OD-29-03",
    supersededBy: "OD-29-03" },
  { id: "OD-24", topic: "privacy", status: "active", date: "2026-12-28",
    wording: "NO OWNER APPROVAL = NO DISCLOSURE = NO DIRECT CONTACT. Registration, matching, invitation or cooperation never authorises disclosure of another party's identity or contact; any release is explicit, scoped to recipient and fields, persistent and auditable, and enforced by the API and data access.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-24 and OD-25" },
  { id: "OD-28", topic: "discovery", status: "active", date: "2026-12-30",
    wording: "The global market-data source register keeps source provenance, rights, usage restrictions, retrieval time, confidence and review state. Only approved free/open sources may be activated; discovered legal entities are not verified buyers, suppliers or active offers, and production ingestion needs separate Owner approval.",
    approvalEvidence: "docs/IRX-OWNER-DECISIONS.md OD-28" },
  { id: "OD-29-01", topic: "identity", status: "active", date: "2026-12-31",
    wording: "Public brand is IRX; public positioning is 'IRX — GLOBAL B2B TRADE NETWORK'; IRX is an international B2B trade facilitation and management network, not a seller, inventory owner or unrestricted marketplace. Support all countries and regions architecturally, with actual activity subject to applicable laws, sanctions and jurisdiction. Use one neutral international visual identity with no country-specific themes; the IRX name is unchanged in every language.",
    approvalEvidence: "Owner directive 2026-12-31, sections 4 and 7" },
  { id: "OD-29-02", topic: "language", status: "active", date: "2026-12-31",
    wording: "Users choose and retain their preferred interface language and may change it; interface language and correspondence language are independent. Languages are not limited to a fixed whitelist; any valid language tag is accepted architecturally, with English as the initial base language and activation/quality managed in phases. The owner-facing reports are Persian by default and inbound owner communications must be understandable in Persian.",
    approvalEvidence: "Owner directive 2026-12-31, sections 4, 5 and 9" },
  { id: "OD-29-03", topic: "commission", status: "active", date: "2026-12-31",
    wording: "Commission and representative reward terms are By Agreement. No fixed commission rate or combined cap is current policy and none is displayed as current policy. For each collaboration the financial terms are privately agreed and approved by the Owner before work begins; payment remains conditional on the agreed obligations and IRX receiving the corresponding income. Historical agreements and payments are preserved; the 15/25 and 10-15 historical policies are superseded.",
    approvalEvidence: "Owner directive 2026-12-31, section 7; supersedes rate and cap parts of OD-02 and OD-15" },
  { id: "OD-29-04", topic: "commercial", status: "active", date: "2026-12-31",
    wording: "For barter and trade exchange implement only a lightweight request and discovery board: register goods or services, country, quantity and conditions; review and remove confidential information before publication; allow interest; IRX manages review, introduction and negotiation. Do not build a settlement, valuation, multilateral offset or barter execution engine.",
    approvalEvidence: "Owner directive 2026-12-31, section 7" },
  { id: "OD-29-05", topic: "security", status: "active", date: "2026-12-31",
    wording: "Owner MFA is currently rejected by the Owner and is not reopened as a launch blocker. Strong password, baseline login protection, least privilege, role-based access, confidential data protection, audit trails and the separate development database for restore verification remain required; no new MFA blocker is raised from this decision.",
    approvalEvidence: "Owner directive 2026-12-31, section 10" },
  { id: "OD-29-06", topic: "legal", status: "active", date: "2026-12-31",
    wording: "Use the approved simple, low-cost sanctions screening: screen relevant company/person names and countries, flag potential matches for human review, do not automatically reject on name similarity alone, and do not claim legal compliance or complete sanctions coverage without evidence and approval.",
    approvalEvidence: "Owner directive 2026-12-31, section 8" },
  { id: "OD-29-07", topic: "governance", status: "active", date: "2026-12-31",
    wording: "This Owner Decision Register is the single authoritative record of current Owner-approved policies. Preserve history and mark superseded decisions; record id, wording, status, approval evidence, date, previous version and change history; record who changed what, when and under which Owner authorization. Only the Owner and explicitly authorised people read the full register; programmers read only granted policy portions. Access and modifications are auditable and confidential management, financial or personal information is not exposed unnecessarily.",
    approvalEvidence: "Owner directive 2026-12-31, section 3" },
  { id: "OD-29-08", topic: "communication", status: "active", date: "2026-12-31",
    wording: "Preserve original messages and store any translation separately; mark uncertain translations; never overwrite the original. The architecture covers text, audio transcription, OCR, UI and product translation and feasible meeting translation, but no paid AI, translation, SMTP, Telegram, WhatsApp, Instagram or other external service is activated without explicit Owner approval. Owner-facing alerts, reports and summaries are Persian by default and may also be produced in other languages. AI and automation may advise but may not approve contracts, disclose identities, commit IRX financially or send binding external communications.",
    approvalEvidence: "Owner directive 2026-12-31, sections 5 and 6" },
  { id: "OD-29-09", topic: "operations", status: "active", date: "2026-12-31",
    wording: "IRX acts as introducer and trade facilitator, not seller or guarantor. No public numeric pricing (Price on Request). Company membership is not verification; company verification is not product verification; AI discovery is never verification. Keep one traceable commercial case with role-based access, separate sources/dates/confidence, independent logistics and service providers, and preserve owner-approved confidentiality, consent, commission and commission-payment rules.",
    approvalEvidence: "Owner directive 2026-12-31, sections 7 to 10" }
];

let pool = null;
const decisions = new Map();
const grants = new Map();
let loaded = false;

function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }
function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 400);
}
function has(value, key) { return Boolean(value && Object.prototype.hasOwnProperty.call(value, key)); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function idOf(value) {
  return text(value, 80).toUpperCase().replace(/[^A-Z0-9._-]/g, "-");
}
function dayOf(value) {
  const raw = text(value, 10);
  if (!raw) return new Date(nowMs()).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const t = new Date(raw + "T00:00:00Z");
  return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === raw ? raw : "";
}
function seedRecord(one) {
  return { id: one.id, topic: one.topic, status: one.status, wording: one.wording,
    approvalEvidence: one.approvalEvidence, date: one.date,
    supersededBy: one.supersededBy || "", version: 1, previousVersion: null,
    changeHistory: [], createdAt: Date.UTC(2026, 11, 31), updatedAt: Date.UTC(2026, 11, 31),
    updatedBy: "owner" };
}
function seed() {
  SEED.forEach(function (one) {
    if (!decisions.has(one.id)) decisions.set(one.id, seedRecord(one));
  });
}
function sortedDecisions() {
  return Array.from(decisions.values()).sort(function (left, right) {
    return String(left.id).localeCompare(String(right.id), "en", { numeric: true });
  });
}
function decisionView(record, full) {
  if (!record) return null;
  if (full) return clone(record);
  return { id: record.id, topic: record.topic, status: record.status,
    wording: record.wording, date: record.date, version: record.version,
    supersededBy: record.supersededBy || "", updatedAt: record.updatedAt || 0 };
}
function grantView(record) {
  if (!record) return null;
  return { accountId: record.accountId, active: Boolean(record.active),
    topics: (record.topics || []).slice(), grantedBy: record.grantedBy || "",
    grantedAt: Number(record.grantedAt) || 0, revokedBy: record.revokedBy || "",
    revokedAt: Number(record.revokedAt) || 0, note: record.note || "" };
}

async function attach(connection) {
  pool = connection || null;
  decisions.clear();
  grants.clear();
  loaded = false;
  if (pool) await load();
  else seed();
}

async function load(strict) {
  if (!pool) {
    if (!decisions.size) seed();
    return { decisions: decisions, grants: grants };
  }
  if (loaded && !strict) return { decisions: decisions, grants: grants };
  try {
    const rows = await db.readMeta(pool, PREFIX);
    decisions.clear();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) decisions.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    seed();
    const grow = await db.readMeta(pool, GRANT_PREFIX);
    grants.clear();
    grow.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.accountId) grants.set(record.accountId, record);
      } catch (err) { /* same */ }
    });
    loaded = true;
  } catch (err) {
    console.error("[irx] the Owner Decision Register could not be read:", err.message);
    if (strict) throw err;
  }
  return { decisions: decisions, grants: grants };
}

async function saveDecision(record, audit) {
  decisions.set(record.id, record);
  loaded = true;
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

async function saveGrant(record, audit) {
  grants.set(record.accountId, record);
  loaded = true;
  if (pool) await db.writeMetaAudited(pool, GRANT_PREFIX + record.accountId,
    JSON.stringify(record), audit);
  return audit;
}

function ownerOnly(who) {
  return Boolean(who && String(who.role || "") === "owner");
}

function grantTopicsFor(accountId) {
  const record = grants.get(String(accountId || ""));
  if (!record || record.active !== true) return null;
  return Array.isArray(record.topics) && record.topics.length ? record.topics.slice() : [];
}

async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  await load();
  const isOwner = ownerOnly(actor);
  const asked = text(body.topic, 40).toLowerCase();
  if (asked && TOPICS.indexOf(asked) === -1) {
    return { ok: false, status: 400, error: "topic must be one of: " + TOPICS.join(", ") };
  }
  const full = isOwner;
  if (!isOwner) {
    const allowed = grantTopicsFor(actor.id);
    if (!allowed) {
      return { ok: false, status: 403, permission: "policy:owner",
        error: "the Owner Decision Register is restricted to the owner and explicitly authorised accounts" };
    }
    if (asked && allowed.indexOf("*") === -1 && allowed.indexOf(asked) === -1) {
      return { ok: false, status: 403, permission: "policy:owner",
        error: "this account is not authorised to read the topic: " + asked };
    }
    const rows = sortedDecisions().filter(function (one) {
      if (one.status !== "active") return false;
      const topics = Array.isArray(allowed) ? allowed : [];
      if (topics.indexOf("*") !== -1) return true;
      if (asked) return one.topic === asked && topics.indexOf(asked) !== -1;
      return topics.indexOf(one.topic) !== -1;
    });
    return { ok: true, storage: mode(), full: false,
      access: { accountId: text(actor.id, 80), topics: allowed.slice() },
      decisions: rows.map(function (one) { return decisionView(one, false); }) };
  }
  const rows = sortedDecisions().filter(function (one) {
    return !asked || one.topic === asked;
  });
  const out = { ok: true, storage: mode(), full: true,
    access: { accountId: text(actor.id, 80) || "owner", topics: TOPICS.slice(), all: true },
    topics: TOPICS.slice(), statuses: STATUSES.slice(),
    decisions: rows.map(function (one) { return decisionView(one, true); }) };
  if (body.grants === true) {
    out.grants = Array.from(grants.values()).map(grantView)
      .sort(function (left, right) { return left.accountId < right.accountId ? -1 : 1; });
  }
  return out;
}

async function set(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!ownerOnly(actor)) {
    return { ok: false, status: 403, permission: "policy:owner",
      error: "only the owner changes the Owner Decision Register" };
  }
  await load(true);
  const id = idOf(body.id);
  if (!/^[A-Z0-9][A-Z0-9._-]{1,79}$/.test(id)) {
    return { ok: false, status: 400,
      error: "a decision id starts with a letter or digit and uses letters, digits, dot, dash or underscore" };
  }
  const wording = text(body.wording, 8000);
  if (wording.length < 8) {
    return { ok: false, status: 400, error: "a decision needs its current wording" };
  }
  const topic = text(body.topic, 40).toLowerCase();
  if (TOPICS.indexOf(topic) === -1) {
    return { ok: false, status: 400, error: "topic must be one of: " + TOPICS.join(", ") };
  }
  const status = text(body.status, 20).toLowerCase() || "active";
  if (STATUSES.indexOf(status) === -1) {
    return { ok: false, status: 400, error: "status must be one of: " + STATUSES.join(", ") };
  }
  const evidence = text(body.approvalEvidence, 400);
  if (!evidence) {
    return { ok: false, status: 400,
      error: "a decision names the Owner approval evidence it rests on" };
  }
  const authorization = text(body.authorization, 400);
  if (!authorization) {
    return { ok: false, status: 400,
      error: "a change names the Owner authorization it was made under" };
  }
  const date = dayOf(body.date);
  if (!date) return { ok: false, status: 400, error: "date must be a real day YYYY-MM-DD" };
  const at = nowMs();
  const actorId = text(actor.id, 80) || "owner";
  const existing = decisions.get(id) || null;
  const change = {
    at: at, by: actorId, role: "owner", action: existing ? "odr.change" : "odr.create",
    authorization: authorization, note: text(body.changeNote || body.note, 300)
  };
  let record;
  if (existing) {
    const before = clone(existing);
    const history = Array.isArray(existing.changeHistory) ? existing.changeHistory.slice(0, 100) : [];
    history.unshift(change);
    record = {
      id: id, topic: topic, status: status, wording: wording,
      approvalEvidence: evidence, date: date,
      supersededBy: text(body.supersededBy, 80).toUpperCase(),
      version: (Number(existing.version) || 1) + 1,
      previousVersion: {
        version: Number(existing.version) || 1, wording: existing.wording,
        status: existing.status, topic: existing.topic,
        approvalEvidence: existing.approvalEvidence, date: existing.date,
        supersededBy: existing.supersededBy || "", updatedAt: existing.updatedAt || 0,
        updatedBy: existing.updatedBy || ""
      },
      changeHistory: history, createdAt: existing.createdAt || at,
      updatedAt: at, updatedBy: actorId,
      before: before
    };
    delete record.before;
  } else {
    record = { id: id, topic: topic, status: status, wording: wording,
      approvalEvidence: evidence, date: date,
      supersededBy: text(body.supersededBy, 80).toUpperCase(), version: 1,
      previousVersion: null, changeHistory: [change],
      createdAt: at, updatedAt: at, updatedBy: actorId };
  }
  const audit = [{ action: existing ? "odr.change" : "odr.create", recordTable: "odr",
    recordId: id, source: "odr", actor: actorId, role: "owner", result: "ok",
    before: existing ? { version: existing.version, status: existing.status,
      wording: existing.wording } : null,
    after: { version: record.version, status: status, topic: topic },
    note: change.note || authorization }];
  await saveDecision(record, audit);
  return { ok: true, decision: decisionView(record, true), storage: mode(), audit: audit };
}

async function grant(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!ownerOnly(actor)) {
    return { ok: false, status: 403, permission: "policy:owner",
      error: "only the owner grants access to the Owner Decision Register" };
  }
  await load(true);
  const accountId = text(body.accountId, 80);
  if (!accountId) return { ok: false, status: 400, error: "a grant names an accountId" };
  const found = await accounts.find(accountId);
  if (!found) return { ok: false, status: 404, error: "unknown account: " + accountId };
  const rawTopics = Array.isArray(body.topics) ? body.topics
    : String(body.topics === undefined || body.topics === null ? "" : body.topics).split(",");
  let topics = rawTopics.map(function (one) { return text(one, 40).toLowerCase(); }).filter(Boolean);
  if (!topics.length) topics = ["*"];
  const bad = topics.filter(function (one) { return one !== "*" && TOPICS.indexOf(one) === -1; });
  if (bad.length) return { ok: false, status: 400, error: "topics must be '*' or: " + TOPICS.join(", ") };
  topics = topics.filter(function (one, index) { return topics.indexOf(one) === index; });
  const authorization = text(body.authorization, 400);
  if (!authorization) {
    return { ok: false, status: 400,
      error: "a grant names the Owner authorization it was made under" };
  }
  const at = nowMs();
  const actorId = text(actor.id, 80) || "owner";
  const old = grants.get(accountId) || null;
  const history = old && Array.isArray(old.history) ? old.history.slice(0, 100) : [];
  const change = { at: at, by: actorId, action: old ? "grant.change" : "grant.create",
    authorization: authorization, note: text(body.note, 300) };
  if (old) history.unshift(Object.assign({}, change, { beforeTopics: old.topics || [] }));
  else history.unshift(change);
  const record = { accountId: accountId, active: true, topics: topics,
    grantedBy: actorId, grantedAt: at, note: text(body.note, 300),
    authorization: authorization, history: history };
  const audit = [{ action: old ? "odr.grant.change" : "odr.grant", recordTable: "odr_grants",
    recordId: accountId, source: "odr", actor: actorId, role: "owner", result: "ok",
    after: { topics: topics }, note: record.note || authorization }];
  await saveGrant(record, audit);
  return { ok: true, grant: grantView(record), storage: mode(), audit: audit };
}

async function revoke(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!ownerOnly(actor)) {
    return { ok: false, status: 403, permission: "policy:owner",
      error: "only the owner revokes access to the Owner Decision Register" };
  }
  await load(true);
  const accountId = text(body.accountId, 80);
  if (!accountId) return { ok: false, status: 400, error: "a revocation names an accountId" };
  const old = grants.get(accountId);
  if (!old) return { ok: false, status: 404, error: "no grant for account: " + accountId };
  const authorization = text(body.authorization, 400);
  if (!authorization) {
    return { ok: false, status: 400,
      error: "a revocation names the Owner authorization it was made under" };
  }
  const at = nowMs();
  const actorId = text(actor.id, 80) || "owner";
  const history = Array.isArray(old.history) ? old.history.slice(0, 100) : [];
  history.unshift({ at: at, by: actorId, action: "grant.revoke",
    authorization: authorization, note: text(body.note, 300) });
  const record = Object.assign({}, old, { active: false, revokedBy: actorId,
    revokedAt: at, history: history });
  const audit = [{ action: "odr.grant.revoke", recordTable: "odr_grants",
    recordId: accountId, source: "odr", actor: actorId, role: "owner", result: "ok",
    before: { topics: old.topics || [] }, note: text(body.note, 300) || authorization }];
  await saveGrant(record, audit);
  return { ok: true, grant: grantView(record), storage: mode(), audit: audit };
}

function forget() {
  decisions.clear();
  grants.clear();
  loaded = false;
}

module.exports = {
  PREFIX: PREFIX, GRANT_PREFIX: GRANT_PREFIX, TOPICS: TOPICS, STATUSES: STATUSES,
  SEED: SEED,
  attach: attach, load: load, forget: forget, mode: mode,
  read: read, set: set, grant: grant, revoke: revoke,
  decisionView: decisionView, grantView: grantView
};
