/* IRX — the lightweight Barter & Trade Exchange request board (OD-29-04).
   One meta record per request (`irx:barter:*`); no settlement, valuation,
   guarantee or multilateral offset engine. Published discovery never returns
   confidential notes, creator email or another party's identity/contact; an
   expression of interest is recorded against the signed-in account and only
   management (records:all) sees the interest list. No external channel is called. */
const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:barter:";
const KINDS = ["offer", "request"];
const STATUSES = ["review", "published", "rejected", "closed"];
let pool = null;
const rows = new Map();
let loaded = false;
function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }
function text(v, max) { return String(v === null || v === undefined ? "" : v).trim().slice(0, max || 200); }
function idOf(prefix) {
  return (prefix || "BTR") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(3).toString("hex").toUpperCase();
}
function country(v) { const c = text(v, 10).toUpperCase(); return /^[A-Z]{2}$/.test(c) ? c : ""; }
function number(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 10000) / 10000 : null; }
function day(v) { const d = text(v, 20); return d ? d.slice(0, 10) : new Date(nowMs()).toISOString().slice(0, 10); }
async function attach(connection) {
  pool = connection || null;
  rows.clear();
  loaded = false;
  if (pool) await load();
}
async function load(strict) {
  if (!pool) return rows;
  if (loaded && !strict) return rows;
  try {
    const list = await db.readMeta(pool, PREFIX);
    rows.clear();
    list.forEach(function (row) {
      try { const r = JSON.parse(row.value); if (r && r.id) rows.set(r.id, r); } catch (e) { /* ignore */ }
    });
    loaded = true;
  } catch (err) {
    console.error("[irx] barter board could not be read:", err.message);
    if (strict) throw err;
  }
  return rows;
}
async function save(record, audit) {
  rows.set(record.id, record);
  loaded = true;
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}
function isManager(who) { return rbac.allows(who && who.role, "records:all"); }
function publicView(record, manager) {
  const out = { id: record.id, kind: record.kind, title: record.title,
    description: record.description, category: record.category || "",
    country: record.country, market: record.market || "",
    quantity: record.quantity, unit: record.unit, conditions: record.conditions || "",
    status: record.status, createdAt: record.createdAt, updatedAt: record.updatedAt,
    reviewNote: record.reviewNote || "", caseRef: record.caseRef || "",
    interestCount: Array.isArray(record.interests) ? record.interests.length : 0 };
  if (manager) {
    out.confidentialNotes = record.confidentialNotes || "";
    out.createdBy = record.createdBy || ""; out.createdByName = record.createdByName || "";
    out.interests = (record.interests || []).map(function (one) {
      return { id: one.id, accountId: one.accountId, byName: one.byName, message: one.message,
        at: one.at, status: one.status, caseRef: one.caseRef || "" };
    });
    out.history = (record.history || []).slice(0, 100);
  }
  return out;
}
function auditLine(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "barter", recordId: record.id,
    source: "barter", actor: text(actor && actor.id, 80) || "member",
    role: text(actor && actor.role, 40), result: "ok" }, extra || {});
}
async function list(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const manager = isManager(actor);
  const q = text(body.q, 120).toLowerCase();
  const wantedKind = text(body.kind, 20).toLowerCase();
  const wantedCountry = country(body.country);
  const wantedStatus = text(body.status, 20).toLowerCase();
  const out = Array.from(rows.values()).filter(function (r) {
    if (!manager && r.status !== "published") return false;
    if (wantedKind && r.kind !== wantedKind) return false;
    if (wantedCountry && r.country !== wantedCountry) return false;
    if (wantedStatus && r.status !== wantedStatus) return false;
    if (!q) return true;
    return [r.title, r.description, r.category, r.market, r.country, r.conditions]
      .join(" ").toLowerCase().indexOf(q) !== -1;
  }).sort(function (a, b) { return Number(b.updatedAt || 0) - Number(a.updatedAt || 0); })
    .slice(0, 200).map(function (r) { return publicView(r, manager); });
  return { ok: true, storage: mode(), board: "barter-trade-exchange",
    policy: { lightweight: true, settlement: false, valuation: false, multilateralOffset: false,
      confidentialFieldsHiddenUntilManagement: true, contactDisclosure: "NO OWNER APPROVAL = NO DISCLOSURE = NO DIRECT CONTACT" },
    statuses: STATUSES.slice(), kinds: KINDS.slice(), canReview: manager, items: out };
}
async function create(input, who) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return { ok: false, status: 401, error: "sign in first" };
  const kind = text(body.kind, 20).toLowerCase();
  if (KINDS.indexOf(kind) === -1) return { ok: false, status: 400, error: "kind must be offer or request" };
  const title = text(body.title, 160);
  const description = text(body.description || body.details, 2000);
  const code = country(body.country);
  const qty = number(body.quantity);
  const unit = text(body.unit, 40);
  if (title.length < 3) return { ok: false, status: 400, error: "a title is required" };
  if (description.length < 3) return { ok: false, status: 400, error: "a description is required" };
  if (!code) return { ok: false, status: 400, error: "country is a two-letter code" };
  if (qty === null) return { ok: false, status: 400, error: "quantity must be greater than zero" };
  if (!unit) return { ok: false, status: 400, error: "unit is required" };
  const at = nowMs();
  const record = { id: idOf("BTR"), kind: kind, title: title, description: description,
    category: text(body.category, 80), country: code, market: text(body.market, 120),
    quantity: qty, unit: unit, conditions: text(body.conditions, 2000),
    confidentialNotes: text(body.confidentialNotes || body.privateNotes, 3000),
    status: "review", reviewNote: "", createdBy: text(actor.id, 80),
    createdByName: text(body.contactName || actor.name || actor.id, 120),
    createdAt: at, updatedAt: at, interests: [], caseRef: "",
    history: [{ at: at, by: text(actor.id, 80) || "member", action: "barter.create" }] };
  const audit = [auditLine("barter.create", record, actor, { after: { kind: kind, status: "review" } })];
  await save(record, audit);
  return { ok: true, item: publicView(record, isManager(actor)), storage: mode(), audit: audit };
}
async function action(input, who, context) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = rows.get(text(body.id, 80));
  if (!record) return { ok: false, status: 404, error: "unknown barter request" };
  const act = text(body.action, 20).toLowerCase();
  const at = nowMs();
  const manager = isManager(actor);
  const owner = actor.role === "owner";
  const by = text(actor.id || actor.role, 80) || "member";
  if (act === "interest") {
    if (!actor.id && !actor.role) return { ok: false, status: 401, error: "sign in first" };
    if (record.status !== "published") return { ok: false, status: 409, error: "this request is not published for interest" };
    if (record.createdBy && record.createdBy === actor.id) return { ok: false, status: 400, error: "the publisher cannot express interest" };
    record.interests = Array.isArray(record.interests) ? record.interests : [];
    if (record.interests.some(function (one) { return one && one.accountId === text(actor.id, 80); })) {
      return { ok: false, status: 409, duplicate: true, error: "an interest from this account is already recorded" };
    }
    const interest = { id: idOf("INT"), accountId: text(actor.id, 80), byName: text(actor.name || actor.id, 120),
      message: text(body.message, 1000), at: at, status: "open", caseRef: "" };
    record.interests.unshift(interest);
    record.updatedAt = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "barter.interest" });
    const audit = [auditLine("barter.interest", record, actor, { note: "interest recorded; no contact disclosed" })];
    await save(record, audit);
    return { ok: true, interest: { id: interest.id, at: at, status: "open" },
      item: publicView(record, manager), storage: mode(), contactDisclosed: false, audit: audit };
  }
  if (act === "review" || act === "update" || act === "close") {
    if (!manager && !(owner || actor.role === "manager" || actor.role === "trade" ||
        (actor.id && actor.id === record.createdBy))) {
      return { ok: false, status: 403, error: "this request may be changed by its creator or management" };
    }
    if (act === "review") {
      const status = text(body.status, 20).toLowerCase() || "published";
      if (STATUSES.indexOf(status) === -1) return { ok: false, status: 400, error: "status is review, published, rejected or closed" };
      if (!manager && record.createdBy !== actor.id) return { ok: false, status: 403, error: "review is for management" };
      record.status = status;
      record.reviewNote = text(body.reviewNote, 500);
    } else if (act === "close") {
      record.status = "closed";
    } else {
      if (body.title !== undefined) { const t = text(body.title, 160); if (t.length < 3) return { ok: false, status: 400, error: "a title is required" }; record.title = t; }
      if (body.description !== undefined) { const d = text(body.description, 2000); if (d.length < 3) return { ok: false, status: 400, error: "a description is required" }; record.description = d; }
      if (body.conditions !== undefined) record.conditions = text(body.conditions, 2000);
      if (body.market !== undefined) record.market = text(body.market, 120);
      if (body.unit !== undefined) { const u = text(body.unit, 40); if (!u) return { ok: false, status: 400, error: "unit is required" }; record.unit = u; }
      if (body.quantity !== undefined) { const qv = number(body.quantity); if (qv === null) return { ok: false, status: 400, error: "quantity must be greater than zero" }; record.quantity = qv; }
      if (body.confidentialNotes !== undefined) record.confidentialNotes = text(body.confidentialNotes, 3000);
      record.status = "review";
    }
    record.updatedAt = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "barter." + act });
    const audit = [auditLine("barter." + act, record, actor, { after: { status: record.status } })];
    await save(record, audit);
    return { ok: true, item: publicView(record, manager), storage: mode(), audit: audit };
  }
  if (act === "case") {
    if (!manager && !owner) return { ok: false, status: 403, error: "a follow-up case is opened by management" };
    const interestId = text(body.interestId, 80);
    const list = Array.isArray(record.interests) ? record.interests : [];
    const chosen = list.filter(function (one) { return !interestId || one.id === interestId; })[0] || null;
    if (interestId && !chosen) return { ok: false, status: 404, error: "unknown interest: " + interestId };
    let reference = "";
    if (body.requestId) {
      const requestId = text(body.requestId, 80);
      if (context && Array.isArray(context.requests) &&
          !context.requests.some(function (one) { return one && one.id === requestId; })) {
        return { ok: false, status: 404, error: "unknown case: " + requestId };
      }
      reference = requestId;
    }
    const caseRef = "BAR-CASE-" + nowMs().toString(36).toUpperCase() + "-" +
      crypto.randomBytes(2).toString("hex").toUpperCase();
    record.caseRef = caseRef;
    if (chosen) { chosen.status = "case"; chosen.caseRef = caseRef; }
    record.updatedAt = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "barter.case", note: caseRef });
    const audit = [auditLine("barter.case", record, actor, { after: { caseRef: caseRef, requestId: reference },
      note: "IRX-managed follow-up; no introduction disclosed" })];
    await save(record, audit);
    return { ok: true, caseRef: caseRef, requestId: reference, item: publicView(record, true),
      storage: mode(), audit: audit };
  }
  return { ok: false, status: 400, error: "action must be review, update, close, interest or case" };
}
function forget() { rows.clear(); loaded = false; }
module.exports = { PREFIX: PREFIX, KINDS: KINDS, STATUSES: STATUSES,
  attach: attach, load: load, forget: forget, mode: mode,
  list: list, create: create, action: action };
