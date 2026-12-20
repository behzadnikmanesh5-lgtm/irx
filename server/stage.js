/* IRX — role and stage access control, in one table, checked in the server
   before a change reaches its module (row 183).

   server/rbac.js answers "may this role reach this route at all". This file
   answers the second half of the same question: is the record at a stage where
   the action is taken, and may this role take it at that stage?

   - a record in a stage the action is not taken in is refused with 400, and the
     answer names the stages it is taken in;
   - a role that may make the change in general, but not at this record's stage
     (only the owner voids an invoice, only a verifier clears a cheque, only the
     owner or the manager archives an agreed contract, only the case's own
     account accepts the buyer side) is refused with 403 and names its reason;
   - a stage the module itself reports as a conflict (a second acceptance, a
     second archive, a second close) is left to the module, which answers 409;
   - an unknown record is left to the module, which answers 404;
   - nothing here writes a record. The refusal is written in the audit trail by
     the store wrapper that called this gate (access.denied, source "stage").

   The table is the one place a stage rule is read: a new action has to be given
   its stages and its roles here, or it is not stage-gated at all. */
const rbac = require("./rbac.js");

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function hasRole(list, actor) {
  return list.indexOf(String((actor && actor.role) || "")) !== -1;
}

/* The roles and predicates the table names. */
function writer(actor) {
  return rbac.allows(actor.role, "doc:write") ||
    (rbac.allows(actor.role, "records:write") && rbac.allows(actor.role, "records:own"));
}

function buyerOrSupplierSide(actor, record, body) {
  const side = text(body && body.side, 20).toLowerCase();
  /* A side that is neither buyer nor supplier is the module's own 400: the
     stage gate lets it through so the message stays the module's. */
  if (side !== "buyer" && side !== "supplier") return true;
  if (rbac.allows(actor.role, "records:all")) return true;
  if (side === "buyer") {
    return Boolean(actor.id) && String(actor.id) === String(record.ownerId || "");
  }
  return actor.role === "supplier" && Boolean(actor.supplierId) &&
    String(actor.supplierId) === String(record.supplierId || "");
}

function archiver(actor) {
  return hasRole(["owner", "manager"], actor) ||
    rbac.allows(actor.role, "records:all");
}

function reviewer(actor) {
  return hasRole(["owner", "manager", "compliance"], actor) ||
    rbac.allows(actor.role, "records:all");
}

function verifier(actor) {
  return hasRole(["owner", "manager", "compliance"], actor);
}

function ticketOpener(actor, record) {
  if (!rbac.allows(actor.role, "message:write")) return false;
  if (rbac.allows(actor.role, "records:all")) return true;
  return Boolean(actor.id) && record.byId === actor.id;
}

function ticketCloser(actor, record) {
  if (!rbac.allows(actor.role, "records:write")) return false;
  if (rbac.allows(actor.role, "records:all")) return true;
  return Boolean(actor.id) && record.byId === actor.id;
}

function shipmentWriter(actor) {
  if (rbac.allows(actor.role, "service:write")) return true;
  return rbac.allows(actor.role, "records:own") && Boolean(actor.supplierId);
}

const FAMILIES = {
  /* The invoice: issued once from draft; paid, a cheque added or cleared only
     while issued or partly paid; voided only by the owner and never after a
     payment or a pending cheque. */
  invoice: {
    load: function (id) { return require("./invoices.js").load(id); },
    stage: function (record) { return require("./invoices.js").statusOf(record); },
    actions: {
      issue: { stages: { draft: "perm:cost:write" }, permission: "cost:write" },
      pay: { stages: { issued: "perm:cost:write", partially_paid: "perm:cost:write" },
        permission: "cost:write" },
      "cheque-add": { stages: { issued: "perm:cost:write", partially_paid: "perm:cost:write" },
        permission: "cost:write" },
      "cheque-clear": { stages: { issued: "perm:cost:verify", partially_paid: "perm:cost:verify" },
        permission: "cost:verify" },
      "cheque-bounce": { stages: { issued: "perm:cost:verify", partially_paid: "perm:cost:verify" },
        permission: "cost:verify" },
      void: { stages: { draft: ["owner"], issued: ["owner"], partially_paid: ["owner"] },
        permission: "cost:final", defer: ["void"] }
    }
  },

  /* The contract room: the draft is the only version edited or finalised, a new
     version comes from a final or agreed one, only a final version is accepted
     (the buyer side by the case's own account, the supplier side by the
     supplier's own account, or a role that reads every row), the obligations
     settle on an agreed one, only an agreed version is archived (owner or
     manager), and only a held version is reviewed (owner, manager or
     compliance). */
  contract: {
    load: function (id) { return require("./contracts.js").load(id); },
    stage: function (record) { return record.status || ""; },
    actions: {
      edit: { stages: { draft: writer }, permission: "doc:write" },
      finalize: { stages: { draft: writer }, permission: "doc:write",
        defer: ["final", "agreed", "superseded"] },
      revise: { stages: { final: writer, agreed: writer }, permission: "doc:write" },
      accept: { stages: { final: buyerOrSupplierSide }, permission: "records:own",
        defer: ["agreed"] },
      obligation: { stages: { agreed: "any" }, permission: "records:own" },
      archive: { stages: { agreed: archiver }, permission: "contract:archive",
        defer: ["archived"] },
      review: { stages: { held: reviewer }, permission: "doc:verify",
        stage: function (record) { return record.held ? "held" : "unheld"; },
        defer: ["unheld"] }
    }
  },

  /* The Document Center: a document is verified or rejected only by a verifier
     and not after it was superseded; the same decision twice is the module's
     own conflict (409). */
  document: {
    load: function (id) { return require("./documents.js").load(id); },
    stage: function (record) { return record.status || ""; },
    actions: {
      verify: { stages: { pending: verifier, verified: verifier, rejected: verifier },
        permission: "doc:verify" }
    }
  },

  /* A ticket: the account that opened it (or a role that reads every row)
     answers while it is open or answered; a closed ticket takes no reply, and
     closing it twice is the module's own conflict (409). */
  ticket: {
    load: function (id) { return require("./tickets.js").load(id); },
    stage: function (record) { return record.status || ""; },
    actions: {
      reply: { stages: { open: ticketOpener, answered: ticketOpener },
        permission: function (actor) {
          return rbac.allows(actor.role, "message:write") ? "records:own" : "message:write";
        } },
      close: { stages: { open: ticketCloser, answered: ticketCloser },
        permission: function (actor) {
          return rbac.allows(actor.role, "records:write") ? "records:own" : "records:write";
        }, defer: ["closed"] }
    }
  },

  /* A shipment: the company's writer (service:write) or the supplier account of
     its deal records an event while the shipment still moves; delivered and
     cancelled are final and take nothing more. */
  shipment: {
    load: function (id) { return require("./logistics.js").load(id); },
    stage: function (record) { return record.status || ""; },
    actions: {
      event: { stages: { booked: shipmentWriter, in_transit: shipmentWriter,
        customs: shipmentWriter, delayed: shipmentWriter },
        permission: "service:write" }
    }
  }
};

function allowedBy(rule, actor, record, body) {
  if (rule === "any") return true;
  if (typeof rule === "function") return Boolean(rule(actor, record, body));
  if (typeof rule === "string") {
    if (rule.indexOf("perm:") === 0) return rbac.allows(actor.role, rule.slice(5));
    return actor.role === rule;
  }
  if (Array.isArray(rule)) return hasRole(rule, actor);
  return false;
}

function permissionOf(spec, actor) {
  const one = spec && spec.permission;
  if (typeof one === "function") return String(one(actor) || "");
  return String(one || "stage");
}

/* The one question the server asks before a change: is the record at a stage
   where this action is taken, and may this role take it there? */
async function check(family, action, input) {
  const body = input && typeof input === "object" ? input : {};
  const actor = body.who || {};
  const found = FAMILIES[family];
  if (!found || !found.actions[action]) return { ok: true };
  const spec = found.actions[action];
  const id = text(body.id, 80);
  if (!id) return { ok: true };
  let record = null;
  try { record = await found.load(id); } catch (err) { record = null; }
  if (!record) return { ok: true };
  const stageOf = typeof spec.stage === "function" ? spec.stage : found.stage;
  const stage = String(stageOf(record) || "");
  const stages = spec.stages || {};
  const allowed = Object.keys(stages);
  const mayAnywhere = allowed.some(function (name) {
    return allowedBy(stages[name], actor, record, body);
  });
  if (!mayAnywhere) {
    return { ok: false, status: 403, permission: permissionOf(spec, actor),
      stage: stage, stageRefused: true,
      error: "at stage " + stage + " this role may not " + action + " the " + family };
  }
  if (allowed.indexOf(stage) !== -1) {
    if (!allowedBy(stages[stage], actor, record, body)) {
      return { ok: false, status: 403, permission: permissionOf(spec, actor),
        stage: stage, stageRefused: true,
        error: "at stage " + stage + " this role may not " + action + " the " + family };
    }
    return { ok: true };
  }
  if ((spec.defer || []).indexOf(stage) !== -1) return { ok: true };
  return { ok: false, status: 400, stage: stage, stageRefused: true,
    error: "the " + family + " is " + stage + ": " + action + " is taken in " +
      (allowed.join(", ") || "no stage") };
}

module.exports = { FAMILIES: FAMILIES, check: check };
