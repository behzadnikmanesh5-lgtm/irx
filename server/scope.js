/* IRX — the one rule of record-level access: which rows of the document a person
   may read, and which record a change may touch.

   Why this file exists: a role's right (`server/rbac.js`) says what a role may do
   in a module. It does not say *which rows* that person may see. A supplier who
   may read offers must see its own offers only, and a representative the customers
   given to them — otherwise the module right is a key to the whole company.

   How it is enforced:
   - every read that returns records — `/api/state`, `/api/report`, the audit and
     the cost file — asks this file first, and a page never filters for itself;
   - a list whose row does not carry the person it belongs to is **refused** to a
     role without `records:all`, with the missing field named. It is not shown whole
     (that would be the leak) and not shown empty (that would be a lie);
   - a change is allowed only on a row the person owns, by the same table.

   This is deliberately fail-closed: supplier-linked rows are scoped by supplier id,
   while `ownerId` rows are scoped by the account id. Lists without either relationship
   are withheld from scoped roles; the owner-field migration is not run here. */

const rbac = require("./rbac.js");

/* For each list of the document, the field that names the person a row belongs to;
   `null` is a list whose field is not there yet. One table, so the read and the
   change cannot look at different fields. */
const OWNER = {
  offers: "supplierId",
  bids: "supplierId",
  participants: "supplierId",
  requests: "ownerId",
  deals: "ownerId",
  tasks: "ownerId",
  messages: "ownerId",
  contacts: "ownerId",
  /* A trashed row is a whole copy of the row it was: the person it belongs to is
     the `ownerId` inside that copy, so an account reads the basket for what it
     deleted and restores only that; a legacy item with no owner stays with the
     roles that read every row. */
  trash: "ownerId",
  rfqs: "ownerId",
  buyers: "ownerId",
  suppliers: "ownerId",
  alerts: "ownerId",
  intake: "ownerId",
  units: "ownerId",
  products: "ownerId",
  channels: "ownerId"
};

/* The lists this table knows. A list the document has and this table does not is a
   list nobody can scope, so the selftest compares the two. */
const LISTS = ["offers", "bids", "participants", "requests", "deals", "tasks",
  "messages", "contacts", "rfqs", "buyers", "suppliers", "alerts", "intake",
  "trash", "units", "products", "channels"];

/* Which list a change is about, for the actions a role without `records:all` may
   make. An action that is not here is refused to such a role: a new action is
   not a hole in the rule. */
const CHANGES = {
  "offer-create": "offers",
  "offer-revise": "offers",
  "offer-withdraw": "offers",
  "auction-bid": "bids",
  "auction-invite": "participants",
  "auction-accept": "participants",
  "buyer-create": "buyers",
  "buyer-advance": "buyers",
  "supplier-create": "suppliers",
  "supplier-verify": "suppliers",
  "supplier-quote": "suppliers",
  "rfq-match": "rfqs",
  "rfq-quote": "rfqs",
  "alert-create": "alerts",
  "alert-resolve": "alerts",
  "unit-toggle": "units",
  "intake-move": "intake",
  /* A deal, a task, a message and a contact are made by a signed-in person: the row
     carries their own account id, so it is theirs to read and to change. */
  "deal-create": "deals",
  "deal-advance": "deals",
  "deal-lost": "deals",
  "request-create": "requests",
  "request-delete": "requests",
  "request-back": "requests",
  "request-archive": "requests",
  "request-unarchive": "requests",
  "offer-delete": "offers",
  "offer-back": "offers",
  "deal-delete": "deals",
  "deal-back": "deals",
  "task-create": "tasks",
  "task-done": "tasks",
  "task-delete": "tasks",
  "task-back": "tasks",
  "message-create": "messages",
  "message-review": "messages",
  "contact-create": "contacts",
  "contact-edit": "contacts",
  "contact-account-add": "contacts",
  "contact-account-remove": "contacts",
  "request-supplier-add": "requests",
  "request-supplier-remove": "requests",
  "request-offer-add": "requests",
  "request-supplier-note": "requests",
  /* A follow-up on a case is a line of that case: the account that owns the case
     writes it, and another account's case is refused by the same check. */
  "case-task-add": "requests",
  "case-task-done": "requests",
  "case-task-cancel": "requests",
  /* Taking one channel off a contact is not deleting the contact: the account
     that owns the contact does it on its own row. */
  "contact-channel": "contacts",
  "contact-delete": "contacts",
  "contact-back": "contacts",
  "message-delete": "messages",
  "message-back": "messages"
};

/* Who is asking: the account's own id, its role, and the supplier (or customer)
   the account was invited for. Nothing else about a person is needed here. */
function person(input) {
  const body = input && typeof input === "object" ? input : {};
  return {
    id: String(body.id || body.uid || ""),
    role: String(body.role || ""),
    supplierId: String(body.supplierId || ""),
    /* The supplier file this account is linked to: server/showcase.js reads only
       the file the account names as its own intake id. */
    intakeId: String(body.intakeId || ""),
    /* The representative this account is: the one key a representative reads its own
       customers, missions and record with, and the one a request cannot change. */
    repId: String(body.repId || ""),
    /* The company this account acts for: the party record of server/parties.js it
       was invited for, read from the session record and never from the cookie. */
    partyId: String(body.partyId || "")
  };
}

function everything(who) {
  if (who && who.role === "service") return true;
  return rbac.allows(who && who.role, "records:all");
}

/* Quote comparison currently has no trusted buyer-to-case identity link. Until it
   does, only a role authorized for every record may use the raw comparison route. */
function canCompareQuotes(who) {
  return everything(who);
}

function ownerValue(who, field) {
  if (!who) return "";
  return String(field === "supplierId" ? (who.supplierId || "") : (who.id || ""));
}

/* May this person read this row? Supplier-owned rows use the supplier linked to
   the account; account-owned rows use the stable account id. */
function mine(who, list, row) {
  if (everything(who)) return true;
  /* A trashed row is a whole copy of the row it was: its person is the `ownerId`
     inside `record`, not a field of the basket row. An account reads and restores
     what it deleted; another account's item and a legacy item with no owner are
     both "no". */
  if (list === "trash") {
    return Boolean(who && who.id) &&
      String((row && row.record && row.record.ownerId) || "") === String(who.id);
  }
  const field = OWNER[list];
  const identity = ownerValue(who, field);
  if (field && identity && String((row && row[field]) || "") === identity) return true;
  /* An offer a buyer account made on its own case is the account's book: the
     offer carries the account that made it in `ownerId`. No other account reads
     it, and the supplier's own offers are still read by their supplier. */
  return list === "offers" && Boolean(who && who.id) &&
    String((row && row.ownerId) || "") === String(who.id);
}

/* The rows of one list this person may read, or the refusal. */
function visible(who, list, rows) {
  const all = Array.isArray(rows) ? rows : [];
  if (everything(who)) return { ok: true, rows: all };
  const field = OWNER[list];
  if (!field) {
    return { ok: false, permission: "records:own", list: list,
      error: "the list " + list + " does not carry the person it belongs to yet, " +
        "so a role without records:all is refused it rather than shown every row" };
  }
  /* An offer of a buyer account is filtered by the account that made it
     (`ownerId`), so the account needs no supplier link to read its offers. */
  const buyerOffers = list === "offers" && Boolean(who && who.id);
  if (!ownerValue(who, field) && !buyerOffers) {
    return { ok: false, permission: "records:own", list: list,
      error: "this account is not linked to the owner field for this list" };
  }
  return { ok: true, rows: all.filter(function (row) { return mine(who, list, row); }) };
}

/* The document as this person may read it: every list for the one who reads
   everything, and for anybody else only the lists whose rows are theirs. Global
   configuration and financial settings are intentionally not copied into a scoped
   response. */
function document(who, doc) {
  const source = doc && typeof doc === "object" ? doc : {};
  if (everything(who)) {
    return { ok: true, data: source, withheld: [] };
  }
  const out = {
    version: source.version,
    seq: {},
    log: []
  };
  const withheld = [];
  let given = 0;
  LISTS.forEach(function (list) {
    if (!Array.isArray(source[list])) return;
    const one = visible(who, list, source[list]);
    if (!one.ok) {
      withheld.push({ list: list, why: one.error });
      return;
    }
    out[list] = one.rows;
    given += 1;
  });
  /* A role that may read no list at all is refused, not given an empty company:
     an empty answer would look like "there is nothing" instead of "the lists do not
     carry their person yet". */
  if (!given) {
    return { ok: false, permission: "records:own",
      error: "no list of the document carries the person this account is for yet " +
        "(" + withheld.map(function (one) { return one.list; }).slice(0, 6).join(", ") +
        "…), so this role is refused rather than shown every row or an empty company" };
  }
  return { ok: true, data: out, withheld: withheld };
}

/* The person a row is stamped with when it is made: one place, so no page and no
   action can forget it. A row that already carries an owner keeps it, and a row made
   with nobody signed in (the public form) stays unscoped — and is therefore read by
   the roles that read every row and by no other. */
function stamp(who, list, row) {
  if (!row || typeof row !== "object") return row;
  const field = OWNER[list];
  if (!field || row[field]) return row;
  const identity = ownerValue(who, field);
  if (!identity) return row;
  row[field] = identity;
  return row;
}

/* The row a change made is stamped with the person who made it. The list is the one
   the change table names, so a new action cannot create a row nobody owns. */
function stampChange(who, draft, action, result) {
  const type = String((action && action.type) || "");
  const list = type === "records" ? String(action.list || "") : CHANGES[type];
  if (!list || !Array.isArray(draft && draft[list])) return;
  const id = result && result.id;
  if (!id) return;
  const row = draft[list].filter(function (one) { return one.id === id; })[0];
  if (row) stamp(who, list, row);
}

function denied(error, list) {
  return { ok: false, permission: "records:own", list: list || "", error: error };
}

function findRow(rows, id) {
  const key = String(id || "");
  return key && Array.isArray(rows)
    ? rows.filter(function (row) { return row && String(row.id || "") === key; })[0] || null
    : null;
}

/* The buyer a case names belongs to the account that names it, like every row an
   account makes: a scoped account opens a case only on a buyer its own account
   made (`ownerId`). A buyer with no owner — a sample row, or one made before
   the column existed — is the owner's alone: only a role that reads every row
   may open a case on it. A buyer of another account is refused. The buyer must
   exist: a case without its buyer is not a case. */
function buyerLink(who, buyer) {
  if (!buyer || typeof buyer !== "object" || !buyer.id) {
    return denied("a request needs an existing buyer", "buyers");
  }
  if (everything(who)) return { ok: true };
  if (!who || !who.id) {
    return denied("a case is opened by a signed-in account, not by an anonymous caller", "buyers");
  }
  if (!buyer.ownerId) {
    return denied("this buyer has no owner account: only a role that reads every row " +
      "may open a case on it", "buyers");
  }
  if (String(buyer.ownerId) !== String(who.id)) {
    return denied("this buyer belongs to another account", "buyers");
  }
  return { ok: true };
}

function ownedTarget(who, list, row) {
  return row && mine(who, list, row)
    ? { ok: true }
    : denied("this record is not available to this account", list);
}

/* Scoped changes are checked against the current document, not only against the
   action name. Whole-list replacement and cross-party operations remain owner-level
   until the data model can prove their complete ownership relationship. */
function checkChange(who, action, doc) {
  if (everything(who)) return { ok: true };
  const body = action && typeof action === "object" ? action : {};
  const type = String(body.type || "");
  if (!who || !who.id) {
    return denied("a role without records:all needs a signed-in account for this change", String(body.list || ""));
  }
  /* A representative introduces, and follows up the customers and the
     introductions the owner gave it: it does not carry out the deal. The store
     asks the registry first and hands in `rep: true` when the repId is a
     representative record, so a change of a deal by a representative's
     account is refused with 403, whatever the deal's own owner is; the owner
     and the manager are unchanged. */
  if (who.rep === true && ["deal-create", "deal-advance", "deal-lost", "deal-delete",
      "deal-back"].indexOf(type) !== -1) {
    return denied("a representative introduces and follows up; it does not change the deal", "deals");
  }
  if (body.ownerId && String(body.ownerId) !== String(who.id)) {
    return denied("a scoped account cannot give its change to another owner", CHANGES[type] || "");
  }
  if (type === "records") {
    return denied("replacing a whole list requires records:all", String(body.list || ""));
  }
  const source = doc && typeof doc === "object" ? doc : {};
  /* An out-of-catalogue request is linked by the desk that works it: a public
     request carries no owner, and a request an account opened is linked only by
     that account. */
  if (type === "rfq-catalog-link") {
    const rfq = findRow(source.rfqs, String(body.id || body.rfqId || ""));
    if (!rfq) return denied("this request is not available to this account", "rfqs");
    if (!rfq.ownerId) return { ok: true };
    return ownedTarget(who, "rfqs", rfq);
  }
  const list = CHANGES[type];
  if (!list || LISTS.indexOf(list) === -1) {
    return denied("a role without records:all may not make this change yet: " + type);
  }
  /* A buyer-side offer a case names is made on a case the account may read: the
     offer is the account's own book, and it needs no supplier id. An offer on
     an RFQ stays owner-level. */
  if (type === "offer-create") {
    const caseId = String(body.caseId || "");
    if (!caseId) {
      return denied("this action affects records that are not scoped to this account", list);
    }
    return ownedTarget(who, "requests", findRow(source.requests, caseId));
  }
  /* A follow-up names its case in `caseId` and changes nothing else: the case the
     account owns is the one it may add to, close, or drop a line of. */
  if (type === "case-task-add" || type === "case-task-done" || type === "case-task-cancel") {
    const caseId = String(body.caseId || body.id || "");
    if (!caseId) {
      return denied("a follow-up names the case it belongs to", list);
    }
    return ownedTarget(who, "requests", findRow(source.requests, caseId));
  }
  const field = OWNER[list];
  if (!field) {
    return denied("the list " + list + " does not carry the person it belongs to yet", list);
  }
  if (!who || !who.id || !ownerValue(who, field)) {
    return denied("this account has no identity for the records it may change", list);
  }

  const id = body.id || body.offerId || body.auctionId;
  /* A record a scoped account makes is its own: `stampChange` stamps the new row
     with the account, so the list it appears in is the account's book. It may make
     a contact, a task, a buyer, a supplier, an RFQ, a request, a message or an
     alert; an auction invitation touches a supplier relationship and stays
     owner-level. */
  if (["contact-create", "task-create", "buyer-create", "supplier-create",
    "request-create", "message-create", "alert-create"].indexOf(type) !== -1) {
    return { ok: true };
  }
  if (type === "deal-create") {
    const request = findRow(source.requests, String(body.caseId || body.id || ""));
    return ownedTarget(who, "requests", request);
  }
  if (type === "auction-invite") {
    return denied("this action affects records that are not scoped to this account", list);
  }
  if (type === "auction-accept" || type === "auction-bid") {
    if (!who.supplierId || String(body.supplierId || "") !== who.supplierId) {
      return denied("a supplier may act only for the supplier linked to its account", list);
    }
    const auctionId = String(body.auctionId || body.id || "");
    const participant = (source.participants || []).filter(function (row) {
      return row && String(row.auctionId || "") === auctionId &&
        String(row.supplierId || "") === who.supplierId;
    })[0];
    if (!participant || !mine(who, "participants", participant)) {
      return denied("this supplier has no invitation for this auction", list);
    }
    if (type === "auction-bid" && participant.status !== "accepted") {
      return denied("the supplier must accept the auction rules before bidding", list);
    }
    return { ok: true };
  }
  if (type === "contact-back" || type === "message-back" ||
      type === "request-back" || type === "offer-back" ||
      type === "deal-back" || type === "task-back") {
    const trash = findRow(source.trash, id);
    const kind = {
      "contact-back": "contact", "message-back": "message",
      "request-back": "request", "offer-back": "offer",
      "deal-back": "deal", "task-back": "task"
    }[type];
    const trashList = { contact: "contacts", message: "messages",
      request: "requests", offer: "offers", deal: "deals", task: "tasks" }[kind];
    if (!trash || trash.kind !== kind) {
      return denied("this record is not available to this account", list);
    }
    return ownedTarget(who, trashList, trash.record);
  }

  const target = findRow(source[list], id);
  const checked = ownedTarget(who, list, target);
  if (!checked.ok) return checked;
  if (type === "deal-lost") {
    const tasks = Array.isArray(body.tasks) ? body.tasks : [];
    for (const taskId of tasks) {
      const task = findRow(source.tasks, taskId);
      const taskAccess = ownedTarget(who, "tasks", task);
      if (!taskAccess.ok) return taskAccess;
    }
  }
  return { ok: true };
}

/* A buyer-side offer carries the account that made it in `ownerId`, so `mine`
   and `visible` read it for that account and for no other (D2-18). The offer table
   has no `owner_id` column, so that owner is kept in the same `irx:own` payload as
   the four lists (server/db.js reads it back with the offer). */
module.exports = {
  OWNER: OWNER,
  LISTS: LISTS,
  CHANGES: CHANGES,
  person: person,
  everything: everything,
  canCompareQuotes: canCompareQuotes,
  mine: mine,
  visible: visible,
  document: document,
  stamp: stamp,
  stampChange: stampChange,
  buyerLink: buyerLink,
  checkChange: checkChange
};
