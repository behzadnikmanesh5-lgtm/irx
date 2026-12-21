/* IRX — the contract room: one commercial paper of one case and one supplier,
   made from the case, versioned, and accepted by both sides.

   Where it lives: one JSON record per version in the `meta` table under
   `irx:contract:<id>`, written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a contract names an existing case and a supplier still on that case, and its
     kind is one of contract, proforma, invoice or certificate;
   - only a role that may write a document makes, edits or finalises a version,
     and only the account of the case does it (a role that reads every row may
     too); an account of another case is refused;
   - a draft is the only version edited: finalising freezes its facts (kind,
     title, amount, currency, terms and text), and the sha256 of that frozen
     snapshot is the version's own and is never rewritten; editing a final
     version is refused — a change is a new version that replaces it;
   - a new version replaces a final or agreed one: the old one is marked
     superseded and keeps its frozen snapshot, its digest and its acceptances,
     and the new one starts as a draft with its own version number;
   - a version is accepted side by side — once for the buyer side (the case's
     own account, or a role that reads every row) and once for the supplier
     side (the supplier account of that supplier, or a role that reads every
     row) — and only a final version is accepted; the second side makes it
     agreed, and an accepted side is not accepted again;
   - accepting a final version records the signer's signature beside the
     acceptance: the side, the signing account, the role, the time, the digest
     of the version that was accepted and the method. Nothing here judges
     legal standing or writes a legal statement — that is the owner's;
   - the parties' obligations are named on the version (a side, a title, an
     optional due date and a note): their definitions are frozen with the
     snapshot, and their state moves only after the contract is agreed — a
     side marks its own obligation done with its note, the owner or the
     manager waives one with its reason; an obligation settles once, and the
     frozen snapshot, its digest and the signatures never move;
   - an agreed version is archived with its reason by the owner or the manager,
     once, and an archived version is final: no edit, no new version, no
     acceptance, no second archive;
   - the legal text of a contract is the owner's: nothing here writes or
     interprets a law, it keeps the terms the parties put into it;
   - a contract may name the deal of its own case (`dealId`): the deal must
     exist and belong to the same case, the link enters the frozen snapshot and
     moves in a draft edit; the deal's accounting summary is read beside the
     contract only for a role that may read the cost. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const bypass = require("./bypass.js");
const sanctions = require("./sanctions.js");

const PREFIX = "irx:contract:";
const KINDS = ["contract", "proforma", "invoice", "certificate"];
const STATUSES = ["draft", "final", "agreed", "archived", "superseded"];
const SIDES = ["buyer", "supplier"];
const OBLIGATION_STATUSES = ["pending", "done", "waived"];
const WAIVERS = ["owner", "manager"];
const ARCHIVERS = ["owner", "manager"];
const REVIEWERS = ["owner", "manager", "compliance"];
const KEEP = 200;
const MAX_TERMS = 100;
const MAX_OBLIGATIONS = 50;

let pool = null;
const contracts = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf() {
  return "CTR-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function termsOf(value) {
  const raw = Array.isArray(value) ? value
    : String(value === null || value === undefined ? "" : value).split("\n");
  return raw.map(function (one) { return text(one, 200); }).filter(Boolean).slice(0, MAX_TERMS);
}

/* A due date is a real calendar day, written as YYYY-MM-DD; nothing is assumed
   when it is left out. */
function dateOf(value) {
  const day = text(value, 20);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return null;
  return day;
}

/* The parties' obligations are named one per line as `side | title | due | note`
   or as an object with those fields. Their definitions enter the frozen
   snapshot; their state (pending, done or waived) moves later and never enters
   it. Each side and title is named once, and at most fifty are carried. */
function parseObligations(value) {
  const list = [];
  const seen = {};
  if (value === null || value === undefined || value === "") return { ok: true, list: list };
  let raw = [];
  if (Array.isArray(value)) raw = value;
  else if (typeof value === "string") raw = value.split("\n");
  else return { ok: false, error: "the obligations are lines of side | title | due | note" };
  for (let i = 0; i < raw.length; i += 1) {
    const line = raw[i];
    if (line === null || line === undefined) continue;
    let side = "", title = "", due = "", note = "";
    if (typeof line === "object") {
      side = text(line.side, 20).toLowerCase();
      title = text(line.title, 160);
      due = text(line.dueDate || line.due, 20);
      note = text(line.note, 300);
    } else {
      const parts = String(line).split("|").map(function (one) { return one.trim(); });
      if (!parts.join("").trim()) continue;
      side = text(parts[0], 20).toLowerCase();
      title = text(parts[1], 160);
      due = text(parts[2], 20);
      note = text(parts.slice(3).join(" | "), 300);
    }
    if (!side && !title && !due && !note) continue;
    if (SIDES.indexOf(side) === -1) {
      return { ok: false, error: "an obligation's side is buyer or supplier: " + text(line, 80) };
    }
    if (title.length < 2) {
      return { ok: false, error: "an obligation needs its title: " + side };
    }
    const day = dateOf(due);
    if (day === null) {
      return { ok: false, error: "an obligation's due date is YYYY-MM-DD: " + due };
    }
    const key = side + "|" + title.toLowerCase();
    if (seen[key]) {
      return { ok: false, error: "each obligation is named once: " + side + " " + title };
    }
    seen[key] = true;
    if (list.length >= MAX_OBLIGATIONS) {
      return { ok: false, error: "a contract carries at most " + MAX_OBLIGATIONS + " obligations" };
    }
    list.push({ id: "OBL-" + (list.length + 1), side: side, title: title,
      dueDate: day, note: note, status: "pending", statusBy: "", statusAt: 0,
      statusNote: "" });
  }
  return { ok: true, list: list };
}

/* The definitions of the obligations, as the version freezes them: never the
   state that moves after the contract is agreed. */
function obligationsOf(value) {
  const raw = Array.isArray(value) ? value
    : (value && Array.isArray(value.obligations) ? value.obligations : []);
  return raw.map(function (one) {
    return { side: one.side, title: one.title, dueDate: one.dueDate || "",
      note: one.note || "" };
  });
}

/* A new version carries the same obligations, each starting again as pending. */
function pendingObligations(value) {
  return obligationsOf(value).map(function (one, index) {
    return { id: "OBL-" + (index + 1), side: one.side, title: one.title,
      dueDate: one.dueDate, note: one.note, status: "pending",
      statusBy: "", statusAt: 0, statusNote: "" };
  });
}

function acceptOf(record, side) {
  const held = record && record.accepts && record.accepts[side];
  if (!held) return null;
  const out = Object.assign({}, held);
  if (held.signature && typeof held.signature === "object") {
    out.signature = Object.assign({}, held.signature);
  }
  return out;
}

function signatureOf(record, side) {
  const held = record && record.accepts && record.accepts[side];
  return held && held.signature && typeof held.signature === "object"
    ? Object.assign({}, held.signature) : null;
}

function amountOf(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

async function attach(connection) {
  pool = connection || null;
  contracts.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return contracts.has(key) ? (contracts.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) contracts.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the contract could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(contracts.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { contracts.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the contracts could not be read:", err.message);
    return Array.from(contracts.values());
  }
}

async function save(record, audit) {
  contracts.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

/* The facts a version freezes: everything a party reads to accept it, and
   nothing that moves afterwards. The digest is the reading of this snapshot.
   The obligations enter as their definitions; their state is kept beside the
   frozen snapshot and never moves the digest. */
function contentOf(record) {
  return { requestId: record.requestId || "", supplierId: record.supplierId || "",
    dealId: record.dealId || "",
    kind: record.kind || "", title: record.title || "",
    amount: record.amount === undefined ? null : record.amount,
    currency: record.currency || "", terms: termsOf(record.terms),
    text: record.text || "", obligations: obligationsOf(record) };
}

/* The words of a contract that could carry a way round IRX: its title, its
   terms, its text and the titles and notes of its obligations. A way to reach
   someone found there holds the version for review until it is released; the
   hold is kept beside the frozen snapshot, so the digest and the acceptances
   of a version never move. One scan: server/bypass.js. */
function scanOf(record) {
  const obligations = (record && Array.isArray(record.obligations) ? record.obligations : [])
    .map(function (one) {
      return (one && one.title || "") + " " + (one && one.note || "");
    }).join(" ");
  return bypass.scan({ text: [record && record.title || "",
    termsOf(record && record.terms).join(" "), record && record.text || "",
    obligations] });
}

function digest(input) {
  return crypto.createHash("sha256").update(JSON.stringify(contentOf(input || {}))).digest("hex");
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "contracts",
    recordId: record.id, requestId: record.requestId || "", source: "contract",
    actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

function denied(why, permission) {
  return { ok: false, status: 403, permission: permission || "doc:write", error: why };
}

function view(record) {
  if (!record) return null;
  return { id: record.id, requestId: record.requestId, supplierId: record.supplierId,
    dealId: record.dealId || "",
    kind: record.kind, title: record.title, version: record.version,
    replaces: record.replaces || "", supersededBy: record.supersededBy || "",
    status: record.status, amount: record.amount === undefined ? null : record.amount,
    currency: record.currency || "", terms: termsOf(record.terms),
    text: record.text || "", sha256: record.sha256 || "",
    frozen: record.frozen ? Object.assign({}, record.frozen, {
      terms: termsOf(record.frozen.terms),
      obligations: obligationsOf(record.frozen) }) : null,
    obligations: (record.obligations || []).map(function (one) {
      return Object.assign({}, one);
    }),
    accepts: { buyer: acceptOf(record, "buyer"),
      supplier: acceptOf(record, "supplier") },
    signatures: { buyer: signatureOf(record, "buyer"),
      supplier: signatureOf(record, "supplier") },
    accepted: { buyer: Boolean(record.accepts && record.accepts.buyer),
      supplier: Boolean(record.accepts && record.accepts.supplier) },
    agreedAt: record.agreedAt || 0,
    held: Boolean(record.held), flags: record.flags || null,
    sources: record.sources || null,
    review: record.review && typeof record.review === "object"
      ? Object.assign({}, record.review) : null,
    sanctionHold: Boolean(record.sanctionHold), sanctionFlag: record.sanctionFlag || "",
    archivedBy: record.archivedBy || "", archivedAt: record.archivedAt || 0,
    archivedReason: record.archivedReason || "",
    ownerId: record.ownerId || "", createdBy: record.createdBy || "",
    created: record.created, updated: record.updated,
    history: (record.history || []).slice(0, 20) };
}

/* The case's own account reads its contracts, the supplier account of that
   supplier reads them, and the roles that read every row read them all. */
function sees(record, who) {
  if (rbac.allows(who && who.role, "records:all")) return true;
  if (who && who.role === "supplier") {
    return Boolean(who.supplierId) && Boolean(record.supplierId) &&
      String(record.supplierId) === String(who.supplierId);
  }
  return Boolean(who && who.id) && Boolean(record.ownerId) &&
    String(record.ownerId) === String(who.id);
}

/* A contract is written by a role that may write a document, or by a sales
   account that opened a case of its own (records:own with records:write) —
   the scope check keeps that account to its own case. A supplier account
   writes no contract: it accepts its side of a final one. */
function writer(actor) {
  const role = actor && actor.role;
  if (rbac.allows(role, "doc:write")) return true;
  return rbac.allows(role, "records:write") && rbac.allows(role, "records:own");
}

/* A contract is made from a case that exists and a supplier on that case. */
async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!writer(actor)) return denied("only a role that may write a document makes a contract", "doc:write");
  const requestId = text(body.requestId || body.caseId, 80);
  if (!requestId) {
    return { ok: false, status: 400, error: "a contract is made from a case: requestId" };
  }
  const cases = Array.isArray(body.cases) ? body.cases : null;
  const foundCase = cases ? cases.filter(function (one) {
    return one && one.id === requestId;
  })[0] : null;
  if (cases && !foundCase) {
    return { ok: false, status: 404, error: "unknown case: " + requestId };
  }
  if (foundCase && !rbac.allows(actor.role, "records:all") &&
      String(foundCase.ownerId || "") !== String(actor.id || "")) {
    return denied("this case belongs to another account", "records:own");
  }
  const supplierId = text(body.supplierId, 80);
  if (!supplierId) {
    return { ok: false, status: 400, error: "a contract names the supplier on its case" };
  }
  if (foundCase) {
    const supplier = (foundCase.suppliers || []).filter(function (one) {
      return one && one.id === supplierId && one.status !== "removed";
    })[0];
    if (!supplier) {
      return { ok: false, status: 404, error: "this supplier is not on the case" };
    }
  }
  const dealId = text(body.dealId, 80);
  if (dealId) {
    const deals = Array.isArray(body.deals) ? body.deals : null;
    const foundDeal = deals ? deals.filter(function (one) {
      return one && String(one.id) === dealId;
    })[0] : null;
    if (deals && !foundDeal) {
      return { ok: false, status: 404, error: "unknown deal: " + dealId };
    }
    if (foundDeal && foundDeal.requestId && String(foundDeal.requestId) !== requestId) {
      return { ok: false, status: 400, error: "this deal belongs to another case" };
    }
  }
  const kind = text(body.kind, 20) || "contract";
  if (KINDS.indexOf(kind) === -1) {
    return { ok: false, status: 400, error: "the kind is one of: " + KINDS.join(", ") };
  }
  const title = text(body.title, 160);
  if (title.length < 2) return { ok: false, status: 400, error: "a contract needs its title" };
  const amount = amountOf(body.amount);
  if (body.amount !== undefined && body.amount !== null && body.amount !== "" &&
      amount === null) {
    return { ok: false, status: 400, error: "the amount is a positive number" };
  }
  const currency = text(body.currency, 8).toUpperCase();
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const terms = termsOf(body.terms);
  const bodyText = text(body.text, 4000);
  const obligations = parseObligations(body.obligations);
  if (!obligations.ok) return { ok: false, status: 400, error: obligations.error };
  const scan = scanOf({ title: title, terms: terms, text: bodyText,
    obligations: obligations.list });
  /* A supplier held by a sanction flag is carried on the new draft: nothing is
     blocked automatically, and the owner or compliance clears the flag by name. */
  const flagged = supplierId ? await sanctions.flagOf("supplier", supplierId) : null;
  const supplierHeld = Boolean(flagged && flagged.held);
  const record = { id: idOf(), requestId: requestId, supplierId: supplierId,
    dealId: dealId,
    ownerId: foundCase ? text(foundCase.ownerId, 80) : by,
    kind: kind, title: title, version: 1, replaces: "", supersededBy: "",
    status: "draft", amount: amount, currency: currency, terms: terms,
    text: bodyText, sha256: "", frozen: null,
    obligations: obligations.list,
    accepts: { buyer: null, supplier: null }, agreedAt: 0,
    held: scan.held, flags: scan.held ? scan.flags : null,
    sources: scan.held ? scan.sources : null, review: null,
    sanctionHold: supplierHeld, sanctionFlag: supplierHeld ? flagged.id : "",
    archivedBy: "", archivedAt: 0, archivedReason: "",
    createdBy: by, created: at, updated: at,
    history: [{ at: at, by: by, what: "created", to: "draft",
      note: "version 1 from case " + requestId }] };
  const audit = [entry("contract.create", record, actor, {
    after: { requestId: requestId, supplierId: supplierId, kind: kind, title: title,
      version: 1, obligations: obligations.list.length }, note: title })];
  await save(record, audit);
  return { ok: true, contract: view(record), storage: mode(), audit: audit };
}

/* A draft is edited in place; a final version is not edited — it is replaced by
   a new version. One edit names what it changes, and nothing else moves. */
async function edit(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!writer(actor)) return denied("only a role that may write a document edits a contract", "doc:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(record, actor)) return denied("this contract belongs to another account", "records:own");
  if (record.status !== "draft") {
    return { ok: false, status: 400,
      error: "only a draft version is edited; make a new version from the " + record.status + " one" };
  }
  const before = contentOf(record);
  const changed = { dealId: false, kind: false, title: false, amount: false, currency: false,
    terms: false, text: false, obligations: false };
  if (body.dealId !== undefined) {
    const dealId = text(body.dealId, 80);
    if (dealId) {
      const deals = Array.isArray(body.deals) ? body.deals : null;
      const foundDeal = deals ? deals.filter(function (one) {
        return one && String(one.id) === dealId;
      })[0] : null;
      if (deals && !foundDeal) {
        return { ok: false, status: 404, error: "unknown deal: " + dealId };
      }
      if (foundDeal && foundDeal.requestId && String(foundDeal.requestId) !== String(record.requestId || "")) {
        return { ok: false, status: 400, error: "this deal belongs to another case" };
      }
    }
    record.dealId = dealId;
    changed.dealId = true;
  }
  if (body.kind !== undefined) {
    const kind = text(body.kind, 20);
    if (KINDS.indexOf(kind) === -1) {
      return { ok: false, status: 400, error: "the kind is one of: " + KINDS.join(", ") };
    }
    record.kind = kind;
    changed.kind = true;
  }
  if (body.title !== undefined) {
    const title = text(body.title, 160);
    if (title.length < 2) return { ok: false, status: 400, error: "a contract needs its title" };
    record.title = title;
    changed.title = true;
  }
  if (body.amount !== undefined) {
    const amount = amountOf(body.amount);
    if (amount === null) {
      return { ok: false, status: 400, error: "the amount is a positive number" };
    }
    record.amount = amount;
    changed.amount = true;
  }
  if (body.currency !== undefined) {
    record.currency = text(body.currency, 8).toUpperCase();
    changed.currency = true;
  }
  if (body.terms !== undefined) {
    record.terms = termsOf(body.terms);
    changed.terms = true;
  }
  if (body.text !== undefined) {
    record.text = text(body.text, 4000);
    changed.text = true;
  }
  if (body.obligations !== undefined) {
    const obligations = parseObligations(body.obligations);
    if (!obligations.ok) return { ok: false, status: 400, error: obligations.error };
    record.obligations = obligations.list;
    changed.obligations = true;
  }
  const after = contentOf(record);
  const moved = ["dealId", "kind", "title", "amount", "currency", "terms", "text", "obligations"].filter(function (field) {
    return changed[field] && JSON.stringify(before[field]) !== JSON.stringify(after[field]);
  });
  if (!moved.length) {
    return { ok: false, status: 400, error: "the edit changes nothing: name a field" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  /* A changed title, term or text is read again for a way round IRX: a draft
     that now carries one is held for the owner, and a draft made clean by the
     edit is no longer held. The frozen snapshot is not touched. */
  const scan = scanOf(record);
  record.held = scan.held;
  record.flags = scan.held ? scan.flags : null;
  record.sources = scan.held ? scan.sources : null;
  if (!scan.held) record.review = null;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "edited", to: "draft",
    note: "changed: " + moved.join(", ") });
  const audit = [entry("contract.edit", record, actor, {
    before: { title: before.title, amount: before.amount },
    after: { title: after.title, amount: after.amount }, note: "changed: " + moved.join(", ") })];
  await save(record, audit);
  return { ok: true, contract: view(record), storage: mode(), audit: audit };
}

/* Finalising freezes the version: its facts are kept as a snapshot and their
   sha256 becomes the version's own. An already final version is not finalised
   twice, and a version without its terms is not final. */
async function finalize(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!writer(actor)) return denied("only a role that may write a document finalises a contract", "doc:write");
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(record, actor)) return denied("this contract belongs to another account", "records:own");
  if (record.status === "final" || record.status === "agreed" || record.status === "superseded") {
    return { ok: false, conflict: true, error: "this version is already " + record.status };
  }
  if (record.status !== "draft") {
    return { ok: false, status: 400, error: "an archived version is not finalised" };
  }
  if (!termsOf(record.terms).length) {
    return { ok: false, status: 400, error: "a final version needs its terms" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const frozen = contentOf(record);
  const sha256 = digest(frozen);
  record.frozen = frozen;
  record.sha256 = sha256;
  record.status = "final";
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "finalized", to: "final",
    note: "version " + record.version + " sha256 " + sha256.slice(0, 12) });
  const audit = [entry("contract.finalize", record, actor, {
    after: { status: "final", version: record.version, sha256: sha256 },
    note: "version " + record.version + " final" })];
  await save(record, audit);
  return { ok: true, contract: view(record), storage: mode(), audit: audit };
}

/* A new version replaces a final or agreed one: the old version is marked
   superseded and keeps its frozen snapshot, its digest and its acceptances; the
   new version starts as a draft and nothing is accepted before it is final. */
async function revise(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!writer(actor)) return denied("only a role that may write a document makes a new version", "doc:write");
  const old = await load(body.id);
  if (!old) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(old, actor)) return denied("this contract belongs to another account", "records:own");
  if (old.status !== "final" && old.status !== "agreed") {
    return { ok: false, status: 400,
      error: old.status === "draft" ? "a draft is edited, not replaced"
        : "this version is " + old.status + " and takes no new version" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const prior = old.status;
  const freshTerms = termsOf(old.terms);
  const freshText = old.text || "";
  const scan = scanOf({ title: old.title, terms: freshTerms, text: freshText,
    obligations: pendingObligations(old.obligations) });
  const fresh = { id: idOf(), requestId: old.requestId, supplierId: old.supplierId,
    dealId: old.dealId || "",
    ownerId: old.ownerId || by, kind: old.kind, title: old.title,
    version: Number(old.version || 1) + 1, replaces: old.id, supersededBy: "",
    status: "draft", amount: old.amount === undefined ? null : old.amount,
    currency: old.currency || "", terms: freshTerms, text: freshText,
    sha256: "", frozen: null, obligations: pendingObligations(old.obligations),
    accepts: { buyer: null, supplier: null }, agreedAt: 0,
    held: scan.held, flags: scan.held ? scan.flags : null,
    sources: scan.held ? scan.sources : null, review: null,
    sanctionHold: Boolean(old.sanctionHold), sanctionFlag: old.sanctionFlag || "",
    archivedBy: "", archivedAt: 0, archivedReason: "", createdBy: by, created: at,
    updated: at, history: [{ at: at, by: by, what: "created", to: "draft",
      note: "version " + (Number(old.version || 1) + 1) + " replaces " + old.id +
        " (" + old.status + ")" }] };
  old.status = "superseded";
  old.supersededBy = fresh.id;
  old.updated = at;
  old.history = Array.isArray(old.history) ? old.history : [];
  old.history.unshift({ at: at, by: by, what: "superseded", to: "superseded",
    note: "version " + fresh.version + " is " + fresh.id });
  const audits = [
    entry("contract.superseded", old, actor, {
      before: { status: prior }, after: { supersededBy: fresh.id },
      note: "replaced by version " + fresh.version }),
    entry("contract.revise", fresh, actor, {
      after: { version: fresh.version, replaces: old.id }, note: "a new version of " + old.id })
  ];
  await save(old, [audits[0]]);
  await save(fresh, [audits[1]]);
  return { ok: true, contract: view(fresh), replaces: old.id, previous: view(old),
    storage: mode(), audit: audits };
}

/* One side of the acceptance: the buyer side is the case's own account, the
   supplier side is the supplier's own account, and a role that reads every row
   may accept either side. One side is accepted once, and only a final version
   is accepted: the second side makes it agreed. */
async function accept(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(record, actor)) return denied("this contract belongs to another account", "records:own");
  const side = text(body.side, 20).toLowerCase();
  if (SIDES.indexOf(side) === -1) {
    return { ok: false, status: 400, error: "the side is buyer or supplier" };
  }
  const broad = rbac.allows(actor.role, "records:all");
  if (!broad) {
    if (side === "buyer" && (!actor.id || String(actor.id) !== String(record.ownerId || ""))) {
      return denied("only the case's own account accepts the buyer side", "records:own");
    }
    if (side === "supplier" && (actor.role !== "supplier" || !actor.supplierId ||
        String(actor.supplierId) !== String(record.supplierId || ""))) {
      return denied("only the supplier's own account accepts the supplier side", "records:own");
    }
  }
  if (record.status === "agreed") {
    return { ok: false, conflict: true, error: "both sides have already accepted this version" };
  }
  if (record.status !== "final") {
    return { ok: false, status: 400,
      error: record.status === "draft" ? "only a final version is accepted"
        : "this version is " + record.status + " and takes no acceptance" };
  }
  if (record.accepts && record.accepts[side]) {
    return { ok: false, conflict: true,
      error: "the " + side + " side has already accepted this version" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const note = text(body.note, 300);
  record.accepts = record.accepts && typeof record.accepts === "object"
    ? record.accepts : { buyer: null, supplier: null };
  /* The signature recorded beside the acceptance names who signed, for which
     side and at what time, and pins the digest of the version accepted. It is
     a record of the act; the legal reading of it is the owner's. */
  const signature = { side: side, signer: by, accountId: by,
    role: text(actor.role, 40), at: at, sha256: record.sha256 || "",
    method: "authenticated acceptance",
    statement: "accepted this frozen version while signed in as this account" };
  record.accepts[side] = { by: by, role: text(actor.role, 40), at: at, note: note,
    signature: signature };
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "accepted " + side, to: record.status,
    note: note || "the " + side + " side accepted version " + record.version });
  const audit = [entry("contract.accept", record, actor, {
    after: { side: side, version: record.version }, note: "the " + side + " side accepted" })];
  const both = Boolean(record.accepts.buyer && record.accepts.supplier);
  if (both) {
    record.status = "agreed";
    record.agreedAt = at;
    record.history.unshift({ at: at, by: by, what: "agreed", to: "agreed",
      note: "both sides accepted version " + record.version });
    audit.push(entry("contract.agreed", record, actor, {
      after: { status: "agreed", version: record.version },
      note: "both sides accepted version " + record.version }));
  }
  await save(record, audit);
  return { ok: true, contract: view(record), agreed: both, storage: mode(), audit: audit };
}

/* An agreed contract is archived with its reason by the owner or the manager,
   once; an archived version is final. */
async function archive(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (ARCHIVERS.indexOf(String(actor.role || "")) === -1 &&
      !rbac.allows(actor.role, "records:all")) {
    return denied("only the owner or the manager archives a contract", "contract:archive");
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (record.status === "archived") {
    return { ok: false, conflict: true, error: "this contract is already archived" };
  }
  if (record.status !== "agreed") {
    return { ok: false, status: 400,
      error: "only an agreed contract is archived; this one is " + record.status };
  }
  const reason = text(body.reason || body.why, 300);
  if (!reason) return { ok: false, status: 400, error: "archiving needs its reason" };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.status = "archived";
  record.archivedBy = by;
  record.archivedAt = at;
  record.archivedReason = reason;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "archived", to: "archived", note: reason });
  const audit = [entry("contract.archive", record, actor, { note: reason })];
  await save(record, audit);
  return { ok: true, contract: view(record), storage: mode(), audit: audit };
}

/* A version held for the owner is released or rejected by the owner, the
   manager or compliance, once: the version, its frozen snapshot, its digest
   and its acceptances stay as they are, and only the hold and the decision
   are kept beside them. A version that is not held takes no review, and a
   rejection needs its reason. */
async function review(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "held:read")) {
    return { ok: false, status: 403, permission: "held:read",
      error: "only the owner, the manager or compliance reviews a held contract" };
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(record, actor)) {
    return denied("this contract belongs to another account", "records:own");
  }
  if (!record.held) {
    return { ok: false, conflict: true, error: "this contract is not held for review" };
  }
  const decision = text(body.decision || body.act, 20).toLowerCase() || "release";
  if (["release", "reject"].indexOf(decision) === -1) {
    return { ok: false, status: 400, error: "the decision is release or reject" };
  }
  const reason = text(body.reason || body.why, 300);
  if (decision === "reject" && !reason) {
    return { ok: false, status: 400, error: "rejecting a held contract needs its reason" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.held = false;
  record.review = { decision: decision, by: by, role: text(actor.role, 40), at: at,
    reason: reason };
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: decision === "reject" ? "rejected" : "released",
    to: record.status, note: reason || ("a held version was " + decision + "d for disclosure") });
  const audit = [entry(decision === "reject" ? "contract.reject" : "contract.release",
    record, actor, { note: reason || "a held version was released for disclosure" })];
  await save(record, audit);
  return { ok: true, contract: view(record), decision: decision, storage: mode(),
    audit: audit };
}

/* An obligation of an agreed contract is settled by the side it belongs to: the
   buyer side by the case's own account, the supplier side by that supplier's
   account, and a role that reads every row likewise. Marking it done needs its
   note; waiving it needs its reason and is the owner's or the manager's. An
   obligation already done or waived is not settled twice, and nothing here
   rewrites the frozen snapshot, its digest or the signatures. */
async function obligation(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown contract" };
  if (!sees(record, actor)) return denied("this contract belongs to another account", "records:own");
  const act = text(body.act || body.status, 20).toLowerCase();
  if (["done", "waived"].indexOf(act) === -1) {
    return { ok: false, status: 400, error: "the obligation's act is done or waived" };
  }
  if (record.status !== "agreed") {
    return { ok: false, status: 400,
      error: "obligations settle on an agreed contract; this one is " + record.status };
  }
  const found = (record.obligations || []).filter(function (one) {
    return one && String(one.id) === String(body.obligationId || body.obligation || "");
  })[0];
  if (!found) return { ok: false, status: 404, error: "unknown obligation" };
  if (found.status !== "pending") {
    return { ok: false, conflict: true,
      error: "this obligation is already " + found.status };
  }
  const broad = rbac.allows(actor.role, "records:all");
  if (!broad) {
    if (found.side === "buyer" &&
        (!actor.id || String(actor.id) !== String(record.ownerId || ""))) {
      return denied("only the case's own account settles the buyer side's obligation", "records:own");
    }
    if (found.side === "supplier" && (actor.role !== "supplier" || !actor.supplierId ||
        String(actor.supplierId) !== String(record.supplierId || ""))) {
      return denied("only the supplier's own account settles the supplier side's obligation",
        "records:own");
    }
  }
  if (act === "waived" && WAIVERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner or the manager waives an obligation", "doc:write");
  }
  const note = text(body.note || body.reason || body.why, 300);
  if (act === "done" && !note) {
    return { ok: false, status: 400, error: "marking an obligation done needs its note" };
  }
  if (act === "waived" && !note) {
    return { ok: false, status: 400, error: "waiving an obligation needs its reason" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  found.status = act;
  found.statusBy = by;
  found.statusAt = at;
  found.statusNote = note;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "obligation " + act, to: record.status,
    note: found.id + " " + act + ": " + (note || found.title) });
  const audit = [entry(act === "done" ? "contract.obligation.done" : "contract.obligation.waived",
    record, actor, { after: { obligationId: found.id, side: found.side, status: act },
      note: note })];
  await save(record, audit);
  return { ok: true, contract: view(record), obligation: Object.assign({}, found),
    storage: mode(), audit: audit };
}

/* One contract is read by id by an account that sees it; the list is the
   contracts the account sees and no others, newest first. */
async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return denied("a contract is read by a signed-in account");
  if (body.id) {
    const record = await load(body.id);
    if (!record) return { ok: false, status: 404, error: "unknown contract" };
    if (!sees(record, actor)) return denied("this contract belongs to another account");
    return { ok: true, contract: view(record), storage: mode() };
  }
  const requestId = text(body.requestId || body.caseId, 80);
  const kind = text(body.kind, 20);
  const all = await every();
  const rows = all.filter(function (one) {
    if (!sees(one, actor)) return false;
    if (requestId && one.requestId !== requestId) return false;
    if (kind && one.kind !== kind) return false;
    return true;
  }).sort(function (left, right) { return Number(right.updated || 0) - Number(left.updated || 0); });
  return { ok: true, storage: mode(), contracts: rows.slice(0, KEEP).map(view) };
}

function forget() {
  contracts.clear();
}

module.exports = {
  PREFIX: PREFIX, KINDS: KINDS, STATUSES: STATUSES, SIDES: SIDES,
  OBLIGATION_STATUSES: OBLIGATION_STATUSES, MAX_OBLIGATIONS: MAX_OBLIGATIONS,
  WAIVERS: WAIVERS, ARCHIVERS: ARCHIVERS, REVIEWERS: REVIEWERS, mode: mode,
  attach: attach, load: load, every: every, view: view, sees: sees, digest: digest,
  contentOf: contentOf, obligationsOf: obligationsOf, parseObligations: parseObligations,
  scanOf: scanOf, create: create, edit: edit, finalize: finalize, revise: revise,
  accept: accept, obligation: obligation, archive: archive, review: review,
  read: read, forget: forget
};
