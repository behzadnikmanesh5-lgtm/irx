/* IRX — disclosure control: what one record may say to a named recipient.
   A disclosure is one release of a few allow-listed fields of a case or of a
   company to one recipient, for one purpose, and nothing else leaves with it.

   Where it lives: one JSON record per disclosure in the `meta` table under
   `irx:disclose:<id>`, written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a disclosure names a subject that exists (a case in the records or a
     company in the registry), the fields it releases and the recipient and
     purpose it is for;
   - the fields are an allow-list per subject kind: a field outside the list,
     or a field the subject does not carry, is refused, and a private detail
     (a buyer's message, a company's contact) is only released when named;
   - a subject is released only up to the rung of the one disclosure ladder it
     has reached (server/reveal.js): a field of a later rung is refused with the
     rung it waits for, so a bank reads the goods and the delivery terms early,
     the payment record and the documents once there is an offer, and the
     buyer's own target price and budget only once the deal is made;
   - the released words are read by the one bypass filter (`showcase.signs`):
     a text that carries a way to reach someone round IRX is held for the
     owner or the manager until it is released, and nothing leaves while held;
   - the owner, the manager and compliance mark and review a disclosure; the
     account that owns the case, or an account linked to the company, marks
     one for its own subject and never another's;
   - a read returns the allow-listed fields only, and the list is the
     disclosures the account sees and no others. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const bypass = require("./bypass.js");
const parties = require("./parties.js");
const reveal = require("./reveal.js");

const PREFIX = "irx:disclose:";
/* A company's contact details are not a field of the staged ladder (see
   server/reveal.js). They leave by their own explicit, scoped and audited
   release record, made by the owner or the manager for one recipient. */
const CONTACT_PREFIX = "irx:contactrelease:";
const CONTACT_FIELDS = ["name", "email", "phone", "website"];
const CONTACT_APPROVERS = ["owner", "manager"];
/* The allow-list of each subject kind is the top rung of the one disclosure
   ladder (server/reveal.js): this module cannot carry a field the ladder does
   not, and the same table narrows it for a record that has not reached the top
   rung. */
const KIND_FIELDS = {
  request: reveal.fields("request", "contact"),
  party: reveal.fields("party", "contact")
};
const MARKERS = ["owner", "manager", "compliance"];
const REVIEWERS = ["owner", "manager", "compliance"];
const KEEP = 200;
const MAX_FIELDS = 20;

let pool = null;
const records = new Map();
const contactRecords = new Map();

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
  return "DSC-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  records.clear();
  contactRecords.clear();
}

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return records.has(key) ? (records.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) records.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the disclosure could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(records.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { records.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the disclosures could not be read:", err.message);
    return Array.from(records.values());
  }
}

async function save(record, audit) {
  records.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "disclosures",
    recordId: record.id, requestId: record.subjectKind === "request" ? record.subjectId : "",
    source: "disclosure", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

function denied(why, permission) {
  return { ok: false, status: 403, permission: permission || "records:own", error: why };
}

function view(record) {
  if (!record) return null;
  return { id: record.id, subjectKind: record.subjectKind, subjectId: record.subjectId,
    fields: (record.fields || []).slice(0, MAX_FIELDS), recipient: record.recipient || "",
    purpose: record.purpose || "", held: Boolean(record.held),
    /* The rung of the one ladder this release was made at, and the step the
       subject stood on: a reader sees how far the record had gone. */
    level: record.level || "", stage: record.stage || "",
    flags: record.flags || null, sources: record.sources || null,
    review: record.review && typeof record.review === "object"
      ? Object.assign({}, record.review) : null,
    by: record.by || "", at: record.at || 0, updated: record.updated || 0,
    note: record.note || "" };
}

/* The subject a disclosure is about: a case in the document, or a company in the
   registry. A caller that already holds the case (a test, or a rule that read it
   in the same change) may hand it in; nothing is changed by looking it up. */
async function subjectOf(kind, id, held) {
  const key = text(id, 80);
  if (!key) return null;
  if (kind === "request") {
    const rows = Array.isArray(held) ? held : casesOfDoc();
    return rows.filter(function (one) { return one && one.id === key; })[0] || null;
  }
  return parties.find(key);
}

/* The cases are read through the store when a disclosure is about one; the
   registry is read through server/parties.js. Nothing here changes either. */
function casesOfDoc() {
  try {
    const store = require("./store.js");
    const snap = store.snapshot();
    return (snap && snap.data && Array.isArray(snap.data.requests)) ? snap.data.requests : [];
  } catch (err) {
    return [];
  }
}

/* An account that is not one of the company's readers may mark only for the
   subject it owns: the account that opened the case, or one linked to the
   company. The same test is used for its read. */
function owns(kind, subject, who) {
  if (!subject || !who || !who.id) return false;
  if (kind === "request") {
    return String(subject.ownerId || "") === String(who.id);
  }
  return (Array.isArray(subject.accounts) ? subject.accounts : []).indexOf(String(who.id)) !== -1;
}

function sees(record, who, subject) {
  if (rbac.allows(who && who.role, "records:all")) return true;
  if (!who || !who.id) return false;
  if (String(record.by || "") === String(who.id)) return true;
  if (String(record.ownerId || "") === String(who.id)) return true;
  return subject ? owns(record.subjectKind, subject, who) : false;
}

/* The words of the released fields, read by the one bypass filter: a text that
   carries a way to reach someone round IRX holds the disclosure for review
   until it is released. An object value is read as its own JSON words. One
   scan: server/bypass.js. */
function scanOf(subject, fields) {
  const parts = [];
  fields.forEach(function (field) {
    const value = subject ? subject[field] : "";
    if (value === null || value === undefined) return;
    if (typeof value === "object") parts.push(JSON.stringify(value));
    else parts.push(String(value));
  });
  return bypass.scan({ text: parts });
}

function fieldsOf(kind, value) {
  const allowed = KIND_FIELDS[kind] || [];
  const raw = Array.isArray(value) ? value
    : String(value === null || value === undefined ? "" : value).split(/[,;\s]+/);
  const out = [];
  raw.forEach(function (one) {
    const key = text(one, 40);
    if (key && out.indexOf(key) === -1) out.push(key);
  });
  return { allowed: allowed, fields: out.slice(0, MAX_FIELDS), tooMany: out.length > MAX_FIELDS };
}

async function mark(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const kind = text(body.subjectKind || body.kind, 20).toLowerCase() || "request";
  if (!KIND_FIELDS[kind]) {
    return { ok: false, status: 400,
      error: "the subject is request (a case) or party (a company)" };
  }
  const subjectId = text(body.subjectId || body.id, 80);
  if (!subjectId) return { ok: false, status: 400, error: "a disclosure names its subject: subjectId" };
  const subject = await subjectOf(kind, subjectId, body.cases);
  if (!subject) {
    return { ok: false, status: 404, error: "unknown " + (kind === "request" ? "case" : "company") +
      ": " + subjectId };
  }
  const company = MARKERS.indexOf(String(actor.role || "")) !== -1;
  const own = rbac.allows(actor.role, "records:own") && rbac.allows(actor.role, "records:write") &&
    owns(kind, subject, actor);
  if (!company && !own) {
    return denied("only the owner, the manager, compliance or the account of the subject " +
      "marks a disclosure");
  }
  const picked = fieldsOf(kind, body.fields);
  if (!picked.fields.length) {
    return { ok: false, status: 400, error: "a disclosure names the fields it releases" };
  }
  if (picked.tooMany) {
    return { ok: false, status: 400, error: "a disclosure releases at most " + MAX_FIELDS + " fields" };
  }
  const outside = picked.fields.filter(function (one) {
    return picked.allowed.indexOf(one) === -1;
  });
  if (outside.length) {
    return { ok: false, status: 400,
      error: "the fields are allow-listed: " + outside.join(", ") + " is not one of " +
        picked.allowed.join(", ") };
  }
  const missing = picked.fields.filter(function (one) {
    return subject[one] === undefined;
  });
  if (missing.length) {
    return { ok: false, status: 400,
      error: "the subject carries no field: " + missing.join(", ") };
  }
  /* The rung of the one ladder the subject has reached (server/reveal.js): a
     field of a later rung waits for it, and the refusal names the rung. */
  const level = reveal.levelOf(kind, subject);
  const stage = kind === "request" ? reveal.stepOf(subject) : "";
  const staged = reveal.check(kind, level, picked.fields);
  if (!staged.ok) {
    return { ok: false, status: 400, level: level, stage: stage,
      outside: staged.outside, error: reveal.refused(kind, level, stage, staged) };
  }
  const recipient = text(body.recipient, 120);
  if (!recipient) return { ok: false, status: 400, error: "a disclosure names its recipient" };
  const purpose = text(body.purpose || body.why, 200);
  if (!purpose) return { ok: false, status: 400, error: "a disclosure names its purpose" };
  const scan = scanOf(subject, picked.fields);
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = { id: idOf(), subjectKind: kind, subjectId: subjectId,
    ownerId: kind === "request" ? text(subject.ownerId, 80) : "",
    fields: picked.fields, recipient: recipient, purpose: purpose,
    level: level, stage: stage,
    held: scan.held, flags: scan.held ? scan.flags : null,
    sources: scan.held ? scan.sources : null, review: null,
    by: by, at: at, updated: at, note: text(body.note, 300) };
  const audit = [entry("disclosure.mark", record, actor, {
    after: { subjectKind: kind, subjectId: subjectId, fields: picked.fields,
      recipient: recipient, level: level, stage: stage, held: scan.held },
    note: purpose })];
  await save(record, audit);
  return { ok: true, disclosure: view(record), held: scan.held, level: level,
    stage: stage, fields: picked.fields, storage: mode(), audit: audit };
}

/* The owner, the manager or compliance releases or rejects a held disclosure,
   once, with its reason when rejected. The record is kept; nothing is deleted. */
async function release(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (REVIEWERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner, the manager or compliance releases a held disclosure");
  }
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown disclosure" };
  if (!record.held) {
    return { ok: false, conflict: true, error: "this disclosure is not held for review" };
  }
  const decision = text(body.decision || body.act, 20).toLowerCase() || "release";
  if (["release", "reject"].indexOf(decision) === -1) {
    return { ok: false, status: 400, error: "the decision is release or reject" };
  }
  const reason = text(body.reason || body.why, 300);
  if (decision === "reject" && !reason) {
    return { ok: false, status: 400, error: "rejecting a held disclosure needs its reason" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.held = false;
  record.review = { decision: decision, by: by, role: text(actor.role, 40), at: at,
    reason: reason };
  record.updated = at;
  const audit = [entry(decision === "reject" ? "disclosure.reject" : "disclosure.release",
    record, actor, { note: reason || "a held disclosure was released" })];
  await save(record, audit);
  return { ok: true, disclosure: view(record), decision: decision, storage: mode(),
    audit: audit };
}

/* The projection: only the fields the disclosure named, and nothing at all while
   it is held for the owner. A rejected disclosure releases nothing either. */
function project(record, subject) {
  if (record.held) return null;
  if (record.review && record.review.decision === "reject") return null;
  const out = {};
  (record.fields || []).forEach(function (field) {
    if (subject && subject[field] !== undefined) out[field] = subject[field];
  });
  return out;
}

async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) {
    return denied("a disclosure is read by a signed-in account", "state:read");
  }
  if (body.id) {
    const record = await load(body.id);
    if (!record) return { ok: false, status: 404, error: "unknown disclosure" };
    const given = body.subject && typeof body.subject === "object" ? body.subject : null;
    const subject = given || await subjectOf(record.subjectKind, record.subjectId, body.cases);
    if (!sees(record, actor, subject)) {
      return denied("this disclosure belongs to another account");
    }
    const released = project(record, subject);
    return { ok: true, disclosure: view(record), released: released,
      held: Boolean(record.held), storage: mode(),
      note: released === null
        ? (record.held ? "held for the owner: nothing leaves until it is released"
          : "the disclosure was rejected: nothing is released")
        : "only the fields this disclosure named are released" };
  }
  const kind = text(body.subjectKind || body.kind, 20).toLowerCase();
  const subjectId = text(body.subjectId || body.subject, 80);
  const all = await every();
  const rows = [];
  for (const one of all) {
    if (kind && one.subjectKind !== kind) continue;
    if (subjectId && one.subjectId !== subjectId) continue;
    if (rbac.allows(actor.role, "records:all")) { rows.push(one); continue; }
    if (String(one.by || "") === String(actor.id || "") ||
        String(one.ownerId || "") === String(actor.id || "")) { rows.push(one); continue; }
    const subject = await subjectOf(one.subjectKind, one.subjectId);
    if (subject && owns(one.subjectKind, subject, actor)) rows.push(one);
  }
  rows.sort(function (left, right) { return Number(right.at || 0) - Number(left.at || 0); });
  return { ok: true, storage: mode(), disclosures: rows.slice(0, KEEP).map(view) };
}

/* ---- explicit contact release: a party's contact details leave only by this
   record, made by the owner or the manager for one named recipient. It is
   separate from the staged ladder on purpose: reveal.js keeps a company's
   contact out of every rung, and a match, a registration or a cooperation
   invitation never creates this record by itself. ---- */

function contactIdOf() {
  return "CNR-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function contactView(record, who) {
  if (!record) return null;
  const actor = who || {};
  const privileged = !who || ["owner", "manager", "compliance"].indexOf(text(actor.role, 20)) !== -1;
  const accounts = privileged ? (record.recipientAccounts || []).slice()
    : ((record.recipientAccountId && String(record.recipientAccountId) === String(actor.id || ""))
      ? [record.recipientAccountId] : []);
  return {
    id: record.id,
    subjectId: record.subjectId,
    subjectCompany: record.subjectCompany || "",
    recipientId: record.recipientId,
    recipientCompany: record.recipientCompany || "",
    recipientAccountId: record.recipientAccountId || "",
    recipientAccounts: accounts,
    fields: (record.fields || []).slice(),
    purpose: record.purpose || "",
    status: record.status || "released",
    by: privileged ? (record.by || "") : "",
    at: Number(record.at) || 0,
    updated: Number(record.updated) || 0,
    history: privileged ? (record.history || []).slice(0, 20) : []
  };
}

function contactEntry(record, actor, extra) {
  return Object.assign({ action: "contact.release", recordTable: "contact_releases",
    recordId: record.id, requestId: "", source: "disclosure",
    actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

async function saveContact(record, audit) {
  contactRecords.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, CONTACT_PREFIX + record.id,
    JSON.stringify(record), audit);
  return audit;
}

async function loadContact(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return contactRecords.get(key) || null;
  try {
    const rows = await db.readMeta(pool, CONTACT_PREFIX + key);
    const found = rows.filter(function (row) { return row.key === CONTACT_PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) contactRecords.set(record.id, record);
    return record;
  } catch (err) {
    console.error("[irx] the contact release could not be read:", err.message);
    return null;
  }
}

async function everyContact() {
  if (!pool) return Array.from(contactRecords.values());
  try {
    const rows = await db.readMeta(pool, CONTACT_PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { contactRecords.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the contact releases could not be read:", err.message);
    return Array.from(contactRecords.values());
  }
}

function contactSees(record, who) {
  const actor = who || {};
  const role = text(actor.role, 20);
  if (["owner", "manager", "compliance"].indexOf(role) !== -1) return true;
  if (!record) return false;
  if (record.recipientAccountId) {
    return Boolean(actor.id) &&
      String(actor.id) === String(record.recipientAccountId || "");
  }
  if (actor.id && (record.recipientAccounts || []).indexOf(String(actor.id)) !== -1) return true;
  if (actor.partyId && String(actor.partyId) === String(record.recipientId || "")) return true;
  return false;
}

function valuesOfContact(record) {
  const out = {};
  (record.fields || []).forEach(function (field) {
    if (record.values && record.values[field] !== undefined) {
      out[field] = record.values[field];
    }
  });
  return out;
}

async function contactMark(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (CONTACT_APPROVERS.indexOf(text(actor.role, 20)) === -1) {
    return denied("only the owner or the manager authorizes a contact release", "party:write");
  }
  const subjectId = text(body.subjectId || body.partyId || body.id, 80);
  if (!subjectId) return { ok: false, status: 400, error: "a contact release names its subject: subjectId" };
  const subject = await parties.find(subjectId);
  if (!subject) return { ok: false, status: 404, error: "unknown company: " + subjectId };
  const recipientId = text(body.recipientId || body.toPartyId, 80);
  if (!recipientId) {
    return { ok: false, status: 400, error: "a contact release names one recipient: recipientId" };
  }
  const recipient = await parties.find(recipientId);
  if (!recipient) return { ok: false, status: 404, error: "unknown recipient company: " + recipientId };
  const fields = fieldsOf("party", body.fields);
  if (!fields.fields.length) {
    return { ok: false, status: 400, error: "a contact release names the fields it releases" };
  }
  const outside = fields.fields.filter(function (one) {
    return CONTACT_FIELDS.indexOf(one) === -1;
  });
  if (outside.length) {
    return { ok: false, status: 400,
      error: "the contact fields are: " + CONTACT_FIELDS.join(", ") + "; not " + outside.join(", ") };
  }
  const contact = subject.contact && typeof subject.contact === "object" ? subject.contact : {};
  const values = {};
  const missing = [];
  fields.fields.forEach(function (field) {
    const value = text(field === "website"
      ? (contact[field] || subject.website) : contact[field], 300);
    if (!value) missing.push(field);
    else values[field] = value;
  });
  if (missing.length) {
    return { ok: false, status: 400,
      error: "the company carries no contact field: " + missing.join(", ") };
  }
  const purpose = text(body.purpose || body.why, 200);
  if (!purpose) return { ok: false, status: 400, error: "a contact release names its purpose" };
  const recipientAccountId = text(body.recipientAccountId || body.toAccountId, 80);
  const linkedAccounts = (Array.isArray(recipient.accounts) ? recipient.accounts : []).slice(0, 50);
  if (recipientAccountId && linkedAccounts.indexOf(recipientAccountId) === -1 &&
      recipient.id !== recipientAccountId) {
    let accountLinked = false;
    try {
      const accounts = require("./accounts.js");
      const found = await accounts.find(recipientAccountId);
      if (found && (String(found.partyId || "") === String(recipient.id) ||
          String(found.supplierId || "") === String(recipient.id))) {
        accountLinked = true;
        linkedAccounts.push(recipientAccountId);
      }
    } catch (err) { /* no account store: the company's own list is the scope */ }
    if (!accountLinked) {
      return { ok: false, status: 400,
        error: "the recipient account is not linked to the recipient company" };
    }
  }
  const recipientAccounts = recipientAccountId ? [recipientAccountId] : linkedAccounts;
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = {
    id: contactIdOf(), subjectId: subject.id, subjectCompany: subject.company || "",
    recipientId: recipient.id, recipientCompany: recipient.company || "",
    recipientAccountId: recipientAccountId, recipientAccounts: recipientAccounts,
    fields: fields.fields, values: values, purpose: purpose, status: "released",
    by: by, at: at, updated: at,
    history: [{ at: at, by: by, action: "contact.release",
      note: purpose + " → " + recipient.id }]
  };
  const audit = [contactEntry(record, actor, {
    after: { subjectId: subject.id, recipientId: recipient.id, fields: fields.fields,
      purpose: purpose, recipientAccountId: recipientAccountId },
    note: purpose
  })];
  await saveContact(record, audit);
  return { ok: true, contactRelease: contactView(record, actor), released: Object.assign({}, values),
    storage: mode(), audit: audit };
}

async function contactRead(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) {
    return denied("a contact release is read by a signed-in account", "state:read");
  }
  const id = text(body.contactId || body.id, 80);
  if (id) {
    const record = await loadContact(id);
    if (!record) return { ok: false, status: 404, error: "unknown contact release" };
    if (!contactSees(record, actor)) {
      return denied("this contact release belongs to another recipient");
    }
    return { ok: true, contactRelease: contactView(record, actor),
      released: valuesOfContact(record), storage: mode(),
      note: "only the fields this release named are given, and only to its recipient" };
  }
  const subjectId = text(body.subjectId || body.partyId, 80);
  const recipientId = text(body.recipientId, 80);
  const rows = (await everyContact()).filter(function (one) {
    if (!contactSees(one, actor)) return false;
    if (subjectId && one.subjectId !== subjectId) return false;
    if (recipientId && one.recipientId !== recipientId) return false;
    return true;
  }).sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  return { ok: true, storage: mode(),
    contactReleases: rows.slice(0, KEEP).map(function (one) { return contactView(one, actor); }) };
}

function forget() {
  records.clear();
  contactRecords.clear();
}

module.exports = {
  PREFIX: PREFIX, KIND_FIELDS: KIND_FIELDS, MARKERS: MARKERS, REVIEWERS: REVIEWERS,
  CONTACT_PREFIX: CONTACT_PREFIX, CONTACT_FIELDS: CONTACT_FIELDS,
  CONTACT_APPROVERS: CONTACT_APPROVERS,
  mode: mode, attach: attach, load: load, every: every, view: view, sees: sees,
  owns: owns, scanOf: scanOf, fieldsOf: fieldsOf, project: project,
  everyContact: everyContact,
  contactView: contactView, contactSees: contactSees, contactMark: contactMark,
  contactRead: contactRead,
  mark: mark, release: release, read: read, forget: forget
};
