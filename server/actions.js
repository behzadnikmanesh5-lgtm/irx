/* IRX — action semantics, shared by the API for every storage mode.
   The command center sends { type, id?, text? } and the server applies it
   to the single IRX document. */

const RISK = require("./risk.js");
const showcase = require("./showcase.js");
const bypass = require("./bypass.js");
const p1 = require("../shared/p1.js");
/* The reverse auction's rules are here and only here: this file keeps what the
   engine says and writes it down, so a rule cannot differ between the page, the
   test and the database. */
const auctionEngine = require("./auction.js");
/* The case's steps are one list, in server/request.js: the case a request opens
   here takes its first step and its status from it, so no second list of steps lives
   in this file. */
const requestEngine = require("./request.js");
/* Structured payment terms and a cheque: one rule for a case and an offer. */
const paymentterms = require("./paymentterms.js");
const outbox = require("./outbox.js");
const scope = require("./scope.js");
const rbac = require("./rbac.js");
const registry = require("./registry.js");
const taxonomy = require("./taxonomy.js");
/* Whether a product is one the public catalogue publishes: the one list of the
   site (content.js), read here so a request and a page cannot disagree. */
const catalogue = require("./catalogue.js");

const BUYER_FLOW = ["lead", "verified", "quoted", "negotiation", "deal"];

function ok() {
  return { ok: true };
}

function fail(error) {
  return { ok: false, error: error };
}

function findById(list, id) {
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].id === id) return list[i];
  }
  return null;
}

function nextId(doc, kind, prefix) {
  if (!doc.seq) doc.seq = {};
  doc.seq[kind] = (doc.seq[kind] || 1) + 1;
  return prefix + "-" + String(doc.seq[kind]).padStart(6, "0");
}

function pushLog(doc, fa, en) {
  if (!Array.isArray(doc.log)) doc.log = [];
  doc.log.unshift({ at: Date.now(), fa: fa, en: en });
  doc.log = doc.log.slice(0, 200);
}

function logBoth(doc, fa, en, enText) {
  pushLog(doc, fa, enText === undefined ? en : enText);
}

function stageName(stage, lang) {
  const names = {
    lead: ["سرنخ", "Lead"],
    verified: ["اعتبارسنجی", "Verified"],
    quoted: ["پیشنهاد ارسال‌شده", "Quoted"],
    negotiation: ["در مذاکره", "Negotiation"],
    deal: ["معامله", "Deal"],
    contract: ["قرارداد", "Contract"],
    inspection: ["بازرسی", "Inspection"],
    shipping: ["حمل", "Shipping"],
    closed: ["تکمیل‌شده", "Closed"],
    new: ["جدید", "New"],
    matching: ["در تطبیق", "Matching"]
  };
  const pair = names[stage] || [stage, stage];
  return lang === "fa" ? pair[0] : pair[1];
}

function routeCommand(text) {
  const value = String(text || "").toLowerCase();
  if (/قیمت|quote|پیشنهاد|price/.test(value)) return "u11";
  if (/خریدار|buyer|import/.test(value)) return "u03";
  if (/تأمین|تامین|supplier|factory|کارخانه/.test(value)) return "u04";
  if (/تلگرام|telegram|واتساپ|whatsapp|اینستاگرام|instagram/.test(value)) return "u14";
  if (/حمل|لجستیک|logistic|freight|shipping/.test(value)) return "u23";
  if (/هشدار|ریسک|risk|alert|تحریم/.test(value)) return "u27";
  if (/ترجمه|translate|مکاتبه|email/.test(value)) return "u13";
  return "u01";
}

function applyAction(doc, action) {
  if (!doc || typeof doc !== "object") return fail("no state");
  const type = action && action.type;
  const id = action && action.id;
  /* A case is named `caseId` by the pages that work on one (portal, trade desk);
     `id` stays the record the action changes, so both keys are read here and the
     follow-up actions below ask for the case itself. */
  const caseId = action && action.caseId;
  const text = action && action.text;

  /* The ordinary creates of the core lists: stamped with the signed-in account by
     server/scope.js and written in the same transaction as the change. */
  if (type === "buyer-create") {
    const company = cleanText(action && action.company, 120);
    if (company.length < 2) return fail("a buyer needs its company name");
    const country = cleanText(action && action.country, 80);
    const row = { id: nextId(doc, "buy", "BUY"), company: company,
      country: { fa: country, en: country }, city: cleanText(action && action.city, 80),
      industry: { fa: "", en: "" }, product: cleanText(action && action.product, 120),
      stage: "lead", value: 0, score: 40, verified: false, last: 0,
      email: cleanText(action && action.email, 160).toLowerCase() };
    doc.buyers = Array.isArray(doc.buyers) ? doc.buyers : [];
    doc.buyers.unshift(row);
    logBoth(doc, "خریدار " + company + " ثبت شد", "Buyer " + company + " registered");
    return { ok: true, id: row.id };
  }

  if (type === "supplier-create") {
    const name = cleanText(action && action.name, 120);
    if (name.length < 2) return fail("a supplier needs its name");
    const city = cleanText(action && action.city, 80);
    const path = cleanText(action && action.path, 20).toLowerCase();
    if (path && requestEngine.PATHS.indexOf(path) === -1) {
      return fail("the trade path is one of: " + requestEngine.PATHS.join(", "));
    }
    /* The delivery capability the supplier declares (EXW…DDP) and the
       certificates it names: a level outside the one Incoterms list is refused,
       and the row carries exactly what the supplier wrote. */
    const delivery = showcase.delivery(action);
    if (!delivery.ok) return fail(delivery.error);
    const row = { id: nextId(doc, "sup", "SUP"), name: name,
      city: { fa: city, en: city }, product: cleanText(action && action.product, 120),
      level: 0, capacity: cleanText(action && action.capacity, 120),
      moq: cleanText(action && action.moq, 80), score: 40, path: path,
      incoterms: delivery.levels, levels: delivery.levels,
      certificates: delivery.certificates };
    doc.suppliers = Array.isArray(doc.suppliers) ? doc.suppliers : [];
    doc.suppliers.unshift(row);
    logBoth(doc, "تأمین‌کننده " + name + " ثبت شد", "Supplier " + name + " registered");
    return { ok: true, id: row.id };
  }

  /* The command center's RFQ is the site's own validated intake, through the one
     rule (see `createRFQ`): the RFQ, its buyer, the case with its first step,
     the task, the alert and the audit line are all written into this one change,
     so a refusal leaves none of them and no half a request. */
  if (type === "rfq-create") {
    const person = action && action.person;
    return createRFQ(doc, action, {
      actor: cleanText(person && person.id, 80) || "owner",
      role: cleanText(person && person.role, 40) || "owner",
      source: "action",
      note: "a validated RFQ and its linked records were created from the command action"
    });
  }

  /* An out-of-catalogue request is linked to the opportunity or the party it was
     taken for; the store resolves the reference before this rule runs and the
     row, its alert and its audit line are written together. */
  if (type === "rfq-catalog-link") {
    return linkRfqCatalog(doc, action || {});
  }

  if (type === "request-create") {
    const product = cleanText(action && action.product, 120);
    if (product.length < 2) return fail("a request needs its product");
    const buyerId = cleanText(action && action.buyerId, 80);
    const buyer = findById(doc.buyers, buyerId);
    if (!buyerId || !buyer) return fail("a request needs an existing buyer");
    const buyerAccess = scope.buyerLink(action && action.person, buyer);
    if (!buyerAccess.ok) return fail(buyerAccess.error);
    const person = action && action.person;
    const opened = requestEngine.open(doc, {
      buyerId: buyer.id,
      buyer: cleanText(buyer.company, 120),
      product: product,
      category: cleanText(action && action.category, 60),
      activity: cleanText(action && (action.activity || action.sector), 80),
      qty: cleanText(action && action.qty, 40),
      unit: cleanText(action && action.unit, 20),
      path: cleanText(action && action.path, 20).toLowerCase(),
      destCountry: cleanText(action && (action.destCountry || action.country), 80),
      incoterm: cleanText(action && action.incoterm, 20).toUpperCase(),
      paymentTerms: cleanText(action && action.paymentTerms, 120),
      payment: action && action.payment !== undefined ? action.payment : undefined,
      source: "action",
      owner: cleanText(person && person.id, 80) || "owner",
      ownerRole: cleanText(person && person.role, 40) || "owner"
    });
    if (!opened.ok) return fail(opened.error);
    const row = opened.record;
    logBoth(doc, "درخواست " + row.id + " ساخته شد", "Request " + row.id + " opened");
    return { ok: true, id: row.id, audit: [{
      action: "request.create", recordTable: "requests", recordId: row.id,
      requestId: cleanText(action && action.requestId, 120),
      actor: cleanText(person && person.id, 80) || "owner",
      role: cleanText(person && person.role, 40) || "owner",
      after: { code: row.code, buyerId: row.buyerId, product: row.product, qty: row.qty },
      note: "a request was opened from the command action"
    }] };
  }

  if (type === "alert-create") {
    const fa = cleanText(action && action.fa, 200);
    const en = cleanText(action && action.en, 200);
    if (fa.length < 2 && en.length < 2) return fail("an alert needs its text");
    /* A notification names one of the allowed channels; any other is refused
       before the alert is written, and an alert that names none stays for the
       internal channel. */
    const rawChannel = cleanText(action && action.channel, 20).toLowerCase();
    if (rawChannel && outbox.CHANNELS.indexOf(rawChannel) === -1) {
      return fail("the channel is one of: " + outbox.CHANNELS.join(", "));
    }
    const channel = rawChannel || "internal";
    const row = { id: nextId(doc, "alert", "AL"),
      level: cleanText(action && action.level, 20) || "info", fa: fa, en: en,
      ref: cleanText(action && action.ref, 80), channel: channel, age: 0, done: false };
    doc.alerts = Array.isArray(doc.alerts) ? doc.alerts : [];
    doc.alerts.unshift(row);
    logBoth(doc, "هشدار تازه ثبت شد", "Alert added");
    return { ok: true, id: row.id, channel: channel };
  }

  /* A message of the command center: the message, the outbox row it needs to be
     delivered and the audit line that says who wrote it are written into this one
     change, so after the commit there is never a message without its row, never
     a row without its message and never one without its audit line. A message
     with a recipient is also a delivery, so its outbox row is made here; a
     message with nobody to deliver it to is only a note and gets no row it could
     never send. The row's idempotency key is the request's own when the caller
     gave one, so a resent command after a restart is still one message, not two. */
  if (type === "message-create") {
    const body = action || {};
    const fa = cleanText(body.fa, 4000);
    const en = cleanText(body.en, 4000);
    if (!fa && !en) return fail("a message needs its text");
    if (RISK.isRisky([fa, en, body.buyer])) {
      return fail("suspicious request: weapons or other dangerous goods are never " +
        "sent in wartime; the manager decides");
    }
    /* A message is sent on one of the allowed channels; a channel outside the
       list is refused before the message or its outbox row is written, and a
       message that names none stays on the internal channel. */
    const rawChannel = cleanText(body.channel, 20).toLowerCase();
    if (rawChannel && outbox.CHANNELS.indexOf(rawChannel) === -1) {
      return fail("the channel is one of: " + outbox.CHANNELS.join(", "));
    }
    const channel = rawChannel || "internal";
    const person = body.person;
    const at = Date.now();
    const message = {
      id: nextId(doc, "message", "MSG"),
      dir: "out",
      at: at,
      fa: fa,
      en: en,
      buyer: cleanText(body.buyer, 160),
      channel: channel,
      read: true
    };
    /* The message is stamped with the account that wrote it, so it is theirs to
       read and every other account's book stays its own. */
    scope.stamp(person, "messages", message);
    doc.messages = Array.isArray(doc.messages) ? doc.messages : [];
    doc.messages.unshift(message);
    doc.messages = doc.messages.slice(0, 80);
    const to = cleanText(body.chat || body.to, 120);
    const requestId = cleanText(body.requestId, 120);
    /* A message that carries a way to reach someone round IRX - an e-mail, a
       phone number, a link, a messenger handle, a QR code or a logo - is held
       for review before it is queued, so nothing reaches a channel unseen.
       Nothing is delivered by this action; the release queues it. One scan
       (server/bypass.js) reads the words and records which part carried the
       sign. */
    const scan = bypass.scan({ text: [fa, en, message.buyer] });
    const flags = scan.flags;
    const held = scan.held;
    if (held) {
      message.held = true;
      message.flags = flags;
      message.sources = scan.sources;
      message.to = to;
      message.channel = channel;
      logBoth(doc, "پیام دارای راه تماس برای بررسی مالک کنار گذاشته شد",
        "A message with a way to reach someone was held for the owner");
    }
    const queued = to && !held
      ? outbox.queue(doc, {
        /* A command names its channel; when it names none the row is kept for
           the internal channel, never handed to a channel outside the company. */
        channel: channel,
        to: to,
        body: message.en || message.fa,
        messageId: message.id,
        at: at,
        key: requestId ? ("REQ:" + requestId).slice(0, 64) : "MSG:" + message.id
      })
      : null;
    if (queued && queued.ok === false) {
      return fail(queued.error || "the outbox refused the message");
    }
    logBoth(doc, "پیام ثبت شد" + (queued ? " و در صف ارسال قرار گرفت" : ""),
      "Message recorded" + (queued ? " and queued for delivery" : ""));
    return { ok: true, id: message.id, at: at, held: held, flags: flags,
      outbox: queued && queued.entry ? queued.entry.id : "",
      queued: Boolean(queued && queued.entry && !queued.repeated),
      audit: [{
        action: "message.create", recordTable: "messages", recordId: message.id,
        actor: cleanText(person && person.id, 80) || "owner",
        role: cleanText(person && person.role, 40) || "owner",
        source: "action",
        after: { buyer: message.buyer, channel: channel,
          outbox: queued && queued.entry ? queued.entry.id : "" },
        note: queued ? "a message and its outbox row were recorded together"
          : "a message was recorded with no recipient to deliver it to"
      }] };
  }

  if (type === "request-delete") return moveTrash(doc, "requests", "request", id);
  if (type === "request-back") return restoreTrash(doc, "requests", "request", id);
  if (type === "offer-delete") return moveTrash(doc, "offers", "offer", id);
  if (type === "offer-back") return restoreTrash(doc, "offers", "offer", id);
  if (type === "deal-delete") return moveTrash(doc, "deals", "deal", id);
  if (type === "deal-back") return restoreTrash(doc, "deals", "deal", id);
  if (type === "task-delete") return moveTrash(doc, "tasks", "task", id);
  if (type === "task-back") return restoreTrash(doc, "tasks", "task", id);
  if (type === "request-archive" || type === "request-unarchive") {
    const row = findById(doc.requests, id);
    if (!row) return fail("unknown request");
    row.archived = type === "request-archive";
    row.archivedAt = row.archived ? Date.now() : 0;
    logBoth(doc, row.archived ? "درخواست بایگانی شد" : "درخواست از بایگانی بازگشت",
      row.archived ? "Request archived" : "Request restored from archive");
    return ok();
  }

  if (type === "unit-toggle") {
    const unit = findById(doc.units, id);
    if (!unit) return fail("unknown unit");
    unit.status = unit.status === "active" || unit.status === "waiting" ? "paused" : "active";
    unit.last = 0;
    logBoth(doc, "وضعیت واحد " + unit.name.fa + " به " + unit.status + " تغییر کرد", "Unit " + unit.name.en + " set to " + unit.status);
    return ok();
  }

  if (type === "buyer-advance") {
    const buyer = findById(doc.buyers, id);
    if (!buyer) return fail("unknown buyer");
    const index = BUYER_FLOW.indexOf(buyer.stage);
    if (index === -1 || index === BUYER_FLOW.length - 1) return ok();
    buyer.stage = BUYER_FLOW[index + 1];
    buyer.last = 0;
    if (buyer.stage === "verified") buyer.verified = true;
    logBoth(doc, "خریدار " + buyer.company + " به مرحله " + stageName(buyer.stage, "fa") + " رفت", "Buyer " + buyer.company + " moved to " + stageName(buyer.stage, "en"));
    return ok();
  }

  if (type === "task-create") {
    const buyer = findById(doc.buyers, id);
    if (!buyer) return fail("unknown buyer");
    const taskId = nextId(doc, "task", "TASK");
    doc.tasks.unshift({ id: taskId, title: "پیگیری با " + buyer.company, owner: "u03", dueInDays: 1, status: "open" });
    buyer.last = 0;
    logBoth(doc, "وظیفه پیگیری برای " + buyer.company + " ساخته شد", "Follow-up task created for " + buyer.company);
    return { ok: true, id: taskId };
  }

  if (type === "supplier-verify") {
    const supplier = findById(doc.suppliers, id);
    if (!supplier) return fail("unknown supplier");
    if (supplier.level >= 3) return ok();
    supplier.level += 1;
    const level = ["ثبت‌شده", "هویت بررسی‌شده", "توان تولید ارزیابی‌شده", "معامله‌شده"][supplier.level];
    const levelEn = ["Registered", "Identity verified", "Capacity verified", "Deal verified"][supplier.level];
    logBoth(doc, "سطح ارزیابی " + supplier.name + " به " + level + " رسید", "Supplier " + supplier.name + " raised to " + levelEn);
    return ok();
  }

  if (type === "supplier-quote") {
    const supplier = findById(doc.suppliers, id);
    if (!supplier) return fail("unknown supplier");
    const taskId = nextId(doc, "task", "TASK");
    doc.tasks.unshift({ id: taskId, title: "دریافت قیمت از " + supplier.name, owner: "u11", dueInDays: 2, status: "open" });
    logBoth(doc, "درخواست قیمت از " + supplier.name + " آماده شد", "Quote request prepared for " + supplier.name);
    return { ok: true, id: taskId };
  }

  if (type === "rfq-match") {
    const rfq = findById(doc.rfqs, id);
    if (!rfq) return fail("unknown RFQ");
    rfq.matched += 1;
    if (rfq.stage === "new") rfq.stage = "matching";
    logBoth(doc, "یک تأمین‌کننده جدید برای " + rfq.id + " تطبیق داده شد", "One more supplier matched to " + rfq.id);
    return ok();
  }

  if (type === "rfq-quote") {
    const rfq = findById(doc.rfqs, id);
    if (!rfq) return fail("unknown RFQ");
    rfq.quotes += 1;
    if (rfq.stage === "new" || rfq.stage === "matching") rfq.stage = "quoted";
    logBoth(doc, "پیشنهاد قیمت برای " + rfq.id + " ثبت شد", "Quote logged for " + rfq.id);
    return ok();
  }

  /* ---- the deal: the twenty-stage road of shared/p1.js, and no second list ----

     A deal is made from a case: the owner names the offer it is made on, so the
     case, that offer and the deal are one file and the price the deal was made on
     is kept in it. It is made once per case. Every move after that is the
     engine's - one stage forward, a side state with its reason, a lost deal that
     keeps its reason - and each move is written to the audit trail, in the same
     transaction as the record it changed. A record saved under one of the road's
     older names still opens on its step. */

  if (type === "deal-create") {
    const cases = list(doc, "requests");
    /* The case is named by `caseId` (or `id`), never by `requestId`: that key is
       a repeat's own key (see store.act), so a case named there would make the
       second deal on the case look like a repeat of the first instead of the
       refusal it is. */
    const named = cleanText((action && action.caseId) || id, 80);
    if (!named) return fail("a deal is made from a case");
    const request = [named, named.indexOf("REQ-") === 0 ? named : "REQ-" + named]
      .map(function (key) { return findById(cases, key); })
      .filter(Boolean)[0];
    if (!request) return fail("unknown case");
    const twin = (doc.deals || []).filter(function (one) {
      return one.requestId === request.id;
    })[0];
    if (twin) return fail("this case already has its deal (" + twin.id + ")");
    const offer = findById(doc.offers, cleanText(action && action.offerId, 80));
    if (!offer) return fail("a deal is made on the offer the owner chose");
    if (offer.requestId !== request.id) return fail("that offer is on another case");
    if (offer.status === "withdrawn") return fail("a withdrawn offer is not the one a deal is made on");
    const supplier = offer.supplierId ? findById(doc.suppliers, offer.supplierId) : null;
    const rfq = findById(doc.rfqs, rfqOf(request.id));
    const buyer = request.buyerId ? findById(doc.buyers, request.buyerId) : null;
    const at = Date.now();
    /* The case reached its comparison: the owner has read the offers and chosen
       one, so the deal starts where the case really is — not on its first stage,
       which would claim a road nobody walked. */
    const stage = "offer_evaluation";
    /* The buyer of the case keeps the deal: a scoped account reads only the
       deals its own id owns, so a deal made by the owner on an account's case
       carries that account's id, not the owner's. A case with no account
       behind it is the caller's and is stamped by scope.stampChange as before. */
    const dealOwner = cleanText(request.ownerId, 80) ||
      cleanText(buyer && buyer.ownerId, 80);
    /* The delivery commitment the buyer sees after the offer is chosen: taken
       from the chosen offer and its case, with nothing invented. A deal whose
       offer and case name none has no commitment (null), not an empty promise. */
    const delivery = dealDelivery(offer, request, rfq);
    const record = {
      id: nextId(doc, "deal", "DEAL"),
      requestId: request.id,
      offerId: offer.id,
      supplierId: offer.supplierId || "",
      ownerId: dealOwner,
      product: request.product || (rfq ? rfq.product : ""),
      buyerCompany: (buyer && buyer.company) || (rfq && rfq.buyer) || "",
      supplierName: supplier ? supplier.name : "",
      value: amountOf(offer.price) || 0,
      /* The commission and the fee are the owner's terms: nothing here invents
         them, and they stay empty until the owner writes them. */
      commission: 0,
      fee: 0,
      delivery: delivery,
      stage: stage,
      status: "",
      qualified: true,
      lostReason: "",
      history: [{ at: at, from: "", to: stage,
        note: "made from " + request.id + " on offer " + (offer.no || offer.id) }],
      at: at,
      updatedAt: at
    };
    p1.seal(record);
    const deals = list(doc, "deals");
    deals.unshift(record);
    doc.deals = deals.slice(0, 500);
    /* The offer the deal was made on is marked, so the case shows which price was
       chosen; the other offers are left exactly as they were. */
    offer.status = "chosen";
    offer.chosenAt = at;
    offer.updatedAt = at;
    logBoth(doc, "معاملهٔ " + record.id + " از پروندهٔ " + request.id + " ساخته شد",
      "Deal " + record.id + " made from case " + request.id);
    return { ok: true, id: record.id, stage: record.stage, audit: [{
      action: "deal.create", recordTable: "deals", recordId: record.id,
      requestId: request.id,
      after: { stage: record.stage, offer: offer.id, supplier: offer.supplierId || "",
        owner: record.ownerId || "",
        incoterm: delivery ? delivery.incoterm : "",
        deliveryPlace: delivery ? delivery.deliveryPlace : "" },
      note: "deal " + record.id + " on case " + request.id
    }] };
  }

  if (type === "deal-advance") {
    const deal = findById(doc.deals, id);
    if (!deal) return fail("unknown deal");
    const road = p1.onRoad(deal.stage);
    if (!road) {
      return fail("this deal is on a stage the road does not have (" + String(deal.stage || "") + ")");
    }
    const why = cleanText(action && action.note, 200) || "moved by the owner";
    const before = deal.stage;
    /* An older name is put on the road before the move, so the record is written
       with the stage the page shows. A refusal is never saved: the change is made
       on a copy and the copy reaches the records only when the rule agrees. */
    deal.stage = road;
    const moved = p1.advance(deal, why);
    if (!moved.ok) return fail(moved.error);
    deal.updatedAt = Date.now();
    logBoth(doc, "معاملهٔ " + deal.id + " به مرحلهٔ " + p1.label(moved.stage, true) + " رفت",
      "Deal " + deal.id + " moved to " + p1.label(moved.stage, false));
    return { ok: true, id: deal.id, stage: moved.stage, from: before,
      history: moved.history, audit: [{
        action: "deal.advance", recordTable: "deals", recordId: deal.id,
        requestId: deal.requestId || "", before: { stage: before },
        after: { stage: moved.stage }, note: why
      }] };
  }

  /* A deal that was lost keeps the reason it was lost for, and the tasks that
     were tied to it are settled in the same change: each one is named by the
     page, all of them are checked before anything is written, and then they are
     cancelled, so no task is left open for a deal that ended and nothing is
     half written. A deal that is already lost is refused rather than written
     twice: a repeated request must not add a second history line, and a request
     with an unknown task must not change the deal at all. */
  if (type === "deal-lost") {
    const deal = findById(doc.deals, id);
    if (!deal) return fail("unknown deal");
    if (deal.status === "lost" || deal.stage === "lost") return fail("this deal is already lost");
    if (deal.status === "completed" || p1.onRoad(deal.stage) === "completed") {
      return fail("a completed deal is not lost afterwards");
    }
    const road = p1.onRoad(deal.stage);
    if (!road) {
      return fail("this deal is on a stage the road does not have (" + String(deal.stage || "") + ")");
    }
    const reason = cleanText(action && action.reason, 200);
    if (!reason) return fail("a lost deal needs its reason");
    const named = Array.isArray(action && action.tasks) ? action.tasks.slice(0, 20) : [];
    const settle = [];
    for (const value of named) {
      const taskId = String(value || "");
      if (!taskId) continue;
      if (settle.some(function (task) { return task.id === taskId; })) continue;
      const task = findById(doc.tasks, taskId);
      if (!task) return fail("unknown task: " + taskId);
      settle.push(task);
    }

    /* Nothing above this line has changed the deal or a task: a refusal leaves
       the document exactly as it was. */
    const before = deal.stage;
    deal.stage = road;
    const gone = p1.lose(deal, reason);
    if (!gone.ok) return fail(gone.error);
    deal.updatedAt = Date.now();
    settle.forEach(function (task) {
      task.status = "cancelled";
    });
    logBoth(doc,
      "معامله " + deal.id + " از دست رفت (" + reason + ")" +
        (settle.length ? " و " + settle.length + " وظیفهٔ وابسته لغو شد" : ""),
      "Deal " + deal.id + " lost (" + reason + ")" +
        (settle.length ? " and " + settle.length + " tied task(s) cancelled" : ""));
    return { ok: true, id: deal.id, stage: before, status: "lost",
      tasks: settle.length, audit: [{
        action: "deal.lost", recordTable: "deals", recordId: deal.id,
        requestId: deal.requestId || "", before: { stage: before, status: "" },
        after: { stage: road, status: "lost", reason: reason },
        note: reason
      }] };
  }

  if (type === "alert-resolve") {
    const alert = findById(doc.alerts, id);
    if (!alert) return fail("unknown alert");
    alert.done = true;
    logBoth(doc, "هشدار رسیدگی شد: " + alert.fa, "Alert resolved: " + alert.en);
    return ok();
  }

  if (type === "task-done") {
    const task = findById(doc.tasks, id);
    if (!task) return fail("unknown task");
    task.status = "done";
    logBoth(doc, "وظیفه انجام شد: " + task.title, "Task completed: " + task.title);
    return ok();
  }

  if (type === "command") {
    const clean = String(text || "").trim();
    if (!clean) return fail("empty command");
    if (RISK.isRisky(clean)) {
      return fail("suspicious request: weapons or other dangerous goods are never sent in wartime; the manager decides");
    }
    const unitId = action && action.unit ? action.unit : routeCommand(clean);
    const unit = findById(doc.units, unitId) || findById(doc.units, routeCommand(clean)) || doc.units[0];
    const taskId = nextId(doc, "task", "TASK");
    doc.tasks.unshift({ id: taskId, title: clean, owner: unit.id, dueInDays: 0, status: "open" });
    unit.task = { fa: clean, en: clean };
    unit.outputs += 1;
    unit.last = 0;
    logBoth(doc, "فرمان مرکزی: «" + clean + "» به " + unit.name.fa + " سپرده شد", "Command center: “" + clean + "” routed to " + unit.name.en);
    return { ok: true, id: taskId };
  }

  /* A message held by the bypass scan is released or rejected by a role that
     holds the held evidence (owner, manager, compliance: `held:read`): the
     release queues it once, the rejection keeps it out of the outbox, a
     rejection needs its reason, and the decision is written in the audit trail.
     A second review is refused. */
  if (type === "message-review") {
    const list = Array.isArray(doc.messages) ? doc.messages : [];
    const row = findById(list, id);
    if (!row) return fail("unknown message");
    const person = action && action.person;
    if (person && person.role && !rbac.allows(person.role, "held:read")) {
      return { ok: false, permission: "held:read",
        error: "only the owner, the manager or compliance reviews a held message" };
    }
    if (!row.held) return fail("this message is not held for review");
    const decision = cleanText(action && action.decision, 20).toLowerCase() || "release";
    if (decision !== "release" && decision !== "reject") {
      return fail("the decision is release or reject");
    }
    const reason = cleanText(action && action.reason, 300);
    if (decision === "reject" && !reason) {
      return fail("rejecting a held message needs its reason");
    }
    const by = cleanText(person && person.id, 80) || "owner";
    row.held = false;
    row.reviewedBy = by;
    row.reviewedAt = Date.now();
    row.reviewDecision = decision;
    row.reviewReason = reason;
    const audit = [{
      action: decision === "reject" ? "message.reject" : "message.release",
      recordTable: "messages", recordId: row.id,
      actor: by, role: cleanText(person && person.role, 40) || "owner",
      source: "action", after: { decision: decision, reason: reason },
      note: reason || "a held message was released"
    }];
    if (decision === "reject") {
      row.rejected = true;
      logBoth(doc, "پیام مشکوک توسط مالک رد شد", "A held message was rejected by the owner");
      return { ok: true, id: row.id, decision: decision, audit: audit };
    }
    row.rejected = false;
    let queued = null;
    const to = cleanText(row.to, 120);
    if (to) {
      queued = outbox.queue(doc, {
        channel: cleanText(row.channel, 20) || "internal",
        to: to, body: row.en || row.fa, messageId: row.id, at: Date.now(),
        key: "REL:" + row.id
      });
      if (queued && queued.ok === false) {
        return fail(queued.error || "the outbox refused the message");
      }
    }
    logBoth(doc, "پیام مشکوک توسط مالک آزاد شد", "A held message was released by the owner");
    return { ok: true, id: row.id, decision: decision,
      outbox: queued && queued.entry ? queued.entry.id : "",
      queued: Boolean(queued && queued.entry && !queued.repeated), audit: audit };
  }

  /* A message is moved to the trash whole, so it can be put back exactly as it
     was; the trash is the same list the page shows under Settings. */
  if (type === "message-delete") {
    const list = Array.isArray(doc.messages) ? doc.messages : [];
    const at = list.findIndex(function (item) { return item.id === id; });
    if (at < 0) return fail("unknown message");
    const gone = list.splice(at, 1)[0];
    doc.trash = doc.trash || [];
    doc.trash.unshift({ id: "TR-" + Date.now(), kind: "message", at: Date.now(), record: gone });
    doc.trash = doc.trash.slice(0, 60);
    logBoth(doc, "پیام به سطل آشغال رفت", "Message moved to the trash");
    return ok();
  }

  if (type === "message-back") {
    doc.trash = doc.trash || [];
    const at = doc.trash.findIndex(function (item) { return item.id === id; });
    if (at < 0) return fail("unknown trash item");
    if (!doc.trash[at] || doc.trash[at].kind !== "message") {
      return fail("this trash item is not a message");
    }
    const back = doc.trash.splice(at, 1)[0];
    doc.messages = doc.messages || [];
    doc.messages.unshift(back.record || {});
    doc.messages = doc.messages.slice(0, 80);
    logBoth(doc, "پیام از سطل آشغال برگشت", "Message restored from the trash");
    return ok();
  }

  /* A contact of the account's own address book: the row is stamped with the
     account that made it by server/scope.js, so two accounts' books do not mix.
     The row carries the whole card — the name, title and channel, and the
     company, country, city, phone, email, role, language, tags, status and
     note — and the same way to reach a person twice is one contact, not two
     (a conflict the page answers with the row already there). */
  if (type === "contact-create") {
    const card = contactCard(action, null, true);
    if (!card.ok) return fail(card.error);
    const twin = contactTwin(doc, card.fields, "", action && action.person);
    if (twin) {
      return { ok: false, conflict: true,
        error: "a contact with this " + twin + " is already in the address book" };
    }
    const row = Object.assign({ id: nextId(doc, "contact", "C") }, card.fields,
      { at: Date.now() });
    doc.contacts = Array.isArray(doc.contacts) ? doc.contacts : [];
    doc.contacts.unshift(row);
    doc.contacts = doc.contacts.slice(0, 500);
    logBoth(doc, "مخاطب " + row.name + " افزوده شد", "Contact " + row.name + " added");
    return { ok: true, id: row.id };
  }

  /* An edit changes the fields the action names and leaves the rest of the
     card as it was; the contact keeps its id, its owner and its place in the
     book, so a message that points at it still does. */
  if (type === "contact-edit") {
    const list = Array.isArray(doc.contacts) ? doc.contacts : [];
    const row = findById(list, id);
    if (!row) return fail("unknown contact");
    const card = contactCard(action, row, false);
    if (!card.ok) return fail(card.error);
    const twin = contactTwin(doc, card.fields, row.id, action && action.person);
    if (twin) {
      return { ok: false, conflict: true,
        error: "a contact with this " + twin + " is already in the address book" };
    }
    Object.assign(row, card.fields);
    logBoth(doc, "مخاطب " + row.name + " ویرایش شد", "Contact " + row.name + " edited");
    return { ok: true, id: row.id };
  }

  /* One contact may be reached on several channel accounts; each is added and
     taken off on its own, so removing one never removes the contact or another
     account, and the same channel and handle twice is refused as a conflict. */
  if (type === "contact-account-add") {
    const list = Array.isArray(doc.contacts) ? doc.contacts : [];
    const row = findById(list, id);
    if (!row) return fail("unknown contact");
    const made = normalAccount(action);
    if (!made.ok) return fail(made.error);
    row.accounts = Array.isArray(row.accounts) ? row.accounts.slice() : [];
    if (row.accounts.length >= 10) return fail("a contact keeps at most ten channel accounts");
    const twin = row.accounts.filter(function (one) {
      return one && one.channel === made.record.channel &&
        contactHandle(one.handle) === contactHandle(made.record.handle);
    })[0];
    if (twin) {
      return { ok: false, conflict: true,
        error: "this " + made.record.channel + " account is already on the contact" };
    }
    row.accounts.push(made.record);
    logBoth(doc, "حساب " + made.record.channel + " به مخاطب " + row.name + " افزوده شد",
      "A " + made.record.channel + " account was added to contact " + row.name);
    return { ok: true, id: row.id, account: made.record };
  }

  if (type === "contact-account-remove") {
    const list = Array.isArray(doc.contacts) ? doc.contacts : [];
    const row = findById(list, id);
    if (!row) return fail("unknown contact");
    const accounts = Array.isArray(row.accounts) ? row.accounts.slice() : [];
    const channel = cleanText(action && action.channel, 20).toLowerCase();
    const handle = contactHandle(action && action.handle);
    const at = accounts.findIndex(function (one) {
      return one && one.channel === channel && contactHandle(one.handle) === handle;
    });
    if (at < 0) return fail("this channel account is not on the contact");
    const gone = accounts.splice(at, 1)[0];
    row.accounts = accounts;
    logBoth(doc, "حساب " + gone.channel + " از مخاطب " + row.name + " برداشته شد",
      "The " + gone.channel + " account was taken off contact " + row.name);
    return { ok: true, id: row.id, channel: gone.channel, handle: gone.handle };
  }

  /* ---- the suppliers, offers and threads of one case ----
     A supplier invited to a case has its own offers and its own thread of notes:
     two suppliers on one case never share a thread, an offer names the supplier
     that made it, and taking a supplier off needs its reason and keeps its offers
     and notes as what they were. Every rule is server/request.js; this file finds
     the case and applies it in one change. ---- */
  if (type === "request-supplier-add") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, id);
    if (!row) return fail("unknown request");
    const out = requestEngine.addSupplier(row, cleanText(action && action.supplierId, 80), Date.now());
    if (!out.ok) {
      return { ok: false, conflict: /already/.test(out.error), status: 400, error: out.error };
    }
    logBoth(doc, "تأمین‌کننده به پرونده " + row.id + " افزوده شد",
      "A supplier was invited to case " + row.id);
    return { ok: true, id: row.id, count: out.count, audit: [{
      action: "request.supplierAdd", recordTable: "requests", recordId: row.id,
      requestId: row.id, actor: cleanText(action && action.person && action.person.id, 80) || "owner",
      role: cleanText(action && action.person && action.person.role, 40) || "owner",
      after: { supplierId: cleanText(action && action.supplierId, 80) },
      note: "a supplier was invited to the case" }] };
  }

  if (type === "request-supplier-remove") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, id);
    if (!row) return fail("unknown request");
    const supplierId = cleanText(action && action.supplierId, 80);
    const out = requestEngine.removeSupplier(row, supplierId,
      action && (action.reason || action.why), Date.now());
    if (!out.ok) {
      return { ok: false, conflict: /already off/.test(out.error), status: 400, error: out.error };
    }
    logBoth(doc, "تأمین‌کننده از پرونده " + row.id + " برداشته شد",
      "A supplier was taken off case " + row.id);
    return { ok: true, id: row.id, offers: out.offers, audit: [{
      action: "request.supplierRemove", recordTable: "requests", recordId: row.id,
      requestId: row.id, actor: cleanText(action && action.person && action.person.id, 80) || "owner",
      role: cleanText(action && action.person && action.person.role, 40) || "owner",
      before: { supplierId: supplierId },
      note: cleanText(action && (action.reason || action.why), 300) || "supplier taken off" }] };
  }

  if (type === "request-offer-add") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, id);
    if (!row) return fail("unknown request");
    const offer = Object.assign({}, action || {}, { id: undefined, type: undefined,
      person: undefined, requestId: undefined });
    const out = requestEngine.addOffer(row, offer, Date.now());
    if (!out.ok) return { ok: false, status: 400, error: out.error };
    logBoth(doc, "پیشنهاد برای پرونده " + row.id + " ثبت شد",
      "An offer was recorded on case " + row.id);
    return { ok: true, id: row.id, offer: out.offer, audit: [{
      action: "request.offerAdd", recordTable: "requests", recordId: row.id,
      requestId: row.id, actor: cleanText(action && action.person && action.person.id, 80) || "owner",
      role: cleanText(action && action.person && action.person.role, 40) || "owner",
      after: { offerId: out.offer.id, supplierId: out.offer.supplierId,
        price: out.offer.price, currency: out.offer.currency },
      note: "a supplier's offer was recorded on the case" }] };
  }

  /* ---- the follow-ups of a case, and where the case stands ----
     What is left to do on a case is kept on the case itself, so the owner's desk
     and the buyer's portal read the same line. A follow-up is added to a case that
     is still being worked, is closed once as done or, with its reason, as dropped,
     and every one of the two is written to the case's history and to the audit
     trail. The rules are server/request.js; this file finds the case and applies
     them in one change. ---- */
  if (type === "case-task-add") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, caseId || id);
    if (!row) return fail("unknown case");
    const person = action && action.person;
    const out = requestEngine.taskAdd(row, {
      title: action && (action.title || action.text),
      dueDate: action && (action.dueDate || action.due)
    }, person, Date.now());
    if (!out.ok) {
      return { ok: false, conflict: /already open/.test(out.error), status: 400, error: out.error };
    }
    logBoth(doc, "پیگیری برای پرونده " + row.id + " ثبت شد",
      "A follow-up was added to case " + row.id);
    return { ok: true, id: row.id, task: out.task, progress: out.progress, audit: [{
      action: "request.taskAdd", recordTable: "requests", recordId: row.id,
      requestId: row.id, actor: cleanText(person && person.id, 80) || "owner",
      role: cleanText(person && person.role, 40) || "owner",
      after: { taskId: out.task.id, title: out.task.title, dueDate: out.task.dueDate },
      note: "a follow-up was added to the case" }] };
  }

  if (type === "case-task-done" || type === "case-task-cancel") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, caseId || id);
    if (!row) return fail("unknown case");
    const person = action && action.person;
    const wanted = type === "case-task-done" ? "done" : "cancelled";
    const out = requestEngine.taskClose(row, action && (action.taskId || action.task),
      wanted, action && (action.reason || action.why), person, Date.now());
    if (!out.ok) {
      return { ok: false, conflict: /already /.test(out.error), status: 400, error: out.error };
    }
    logBoth(doc, "پیگیری " + out.task.title + " در پرونده " + row.id + " " +
      (wanted === "done" ? "بسته شد" : "کنار گذاشته شد"),
      "A follow-up on case " + row.id + " was " + wanted);
    return { ok: true, id: row.id, task: out.task, progress: out.progress, audit: [{
      action: wanted === "done" ? "request.taskDone" : "request.taskCancel",
      recordTable: "requests", recordId: row.id, requestId: row.id,
      actor: cleanText(person && person.id, 80) || "owner",
      role: cleanText(person && person.role, 40) || "owner",
      after: { taskId: out.task.id, status: out.task.status },
      note: cleanText(action && (action.reason || action.why), 300) ||
        ("a follow-up was " + wanted) }] };
  }

  if (type === "request-supplier-note") {
    const list = Array.isArray(doc.requests) ? doc.requests : [];
    const row = findById(list, id);
    if (!row) return fail("unknown request");
    const supplierId = cleanText(action && action.supplierId, 80);
    const note = cleanText(action && (action.text || action.note), 2000);
    if (!supplierId) return fail("a note names the supplier whose thread it is");
    if (!note) return fail("a note needs its text");
    const supplier = (row.suppliers || []).filter(function (one) {
      return one && one.id === supplierId;
    })[0];
    if (!supplier) return fail("this supplier is not on the case");
    if (supplier.status === "removed") return fail("this supplier is off the case");
    row.threads = row.threads && typeof row.threads === "object" ? row.threads : {};
    row.threads[supplierId] = Array.isArray(row.threads[supplierId])
      ? row.threads[supplierId] : [];
    const at = Date.now();
    const person = action && action.person;
    row.threads[supplierId].unshift({ at: at,
      by: cleanText(person && person.id, 80) || "owner", text: note });
    row.threads[supplierId] = row.threads[supplierId].slice(0, 100);
    row.updated = at;
    return { ok: true, id: row.id, supplierId: supplierId,
      thread: row.threads[supplierId], audit: [{
        action: "request.supplierNote", recordTable: "requests", recordId: row.id,
        requestId: row.id, actor: cleanText(person && person.id, 80) || "owner",
        role: cleanText(person && person.role, 40) || "owner",
        after: { supplierId: supplierId }, note: "a note was written in one supplier's thread" }] };
  }

  /* A contact is moved to the trash whole, so it can be put back exactly as it
     was, with the same id: a message keeps pointing at that id, and a contact
     that comes back does not sit in the book twice. */
  if (type === "contact-delete") {
    const list = Array.isArray(doc.contacts) ? doc.contacts : [];
    const at = list.findIndex(function (item) { return item.id === id; });
    if (at < 0) return fail("unknown contact");
    const gone = list.splice(at, 1)[0];
    doc.trash = doc.trash || [];
    doc.trash.unshift({ id: "TR-" + Date.now(), kind: "contact", at: Date.now(), record: gone });
    doc.trash = doc.trash.slice(0, 60);
    logBoth(doc, "مخاطب به سطل آشغال رفت", "Contact moved to the trash");
    return ok();
  }

  /* Three deletes are three things, never one: a contact's channel link can be
     taken off without losing the contact, the contact itself goes to the trash,
     and a supplier's link to a case is taken off on the case. A channel taken
     off is written in the log, because a lost way to reach someone is a fact
     the owner must see; a contact with no channel is not a deleted contact. */
  if (type === "contact-channel") {
    const list = Array.isArray(doc.contacts) ? doc.contacts : [];
    const contact = list.filter(function (item) { return item.id === id; })[0];
    if (!contact) return fail("unknown contact");
    if (!contact.channel) return fail("this contact has no channel to take off");
    const gone = contact.channel;
    contact.channel = "";
    logBoth(doc, "کانال " + gone + " از مخاطب " + contact.name + " برداشته شد",
      "Channel " + gone + " taken off " + contact.name);
    return { ok: true, channel: gone };
  }

  if (type === "contact-back") {
    doc.trash = doc.trash || [];
    const at = doc.trash.findIndex(function (item) { return item.id === id; });
    if (at < 0) return fail("unknown trash item");
    /* A trash item is restored only into the list it came from: a message put
       back here as a contact would sit in the address book as one, and the trash
       row would be spent. The check is the action's own, as it is for a message
       and for every restore of the generic path: the owner reaches this action
       without a scope check and is refused here, while a scoped account is
       refused the wrong kind by server/scope.js before the action is applied. */
    if (!doc.trash[at] || doc.trash[at].kind !== "contact") {
      return fail("this trash item is not a contact");
    }
    const back = doc.trash.splice(at, 1)[0];
    const record = back.record && typeof back.record === "object" ? back.record : {};
    doc.contacts = Array.isArray(doc.contacts) ? doc.contacts : [];
    const twin = doc.contacts.filter(function (item) {
      return item && record.id && item.id === record.id;
    })[0];
    if (!twin) doc.contacts.unshift(record);
    doc.contacts = doc.contacts.slice(0, 500);
    logBoth(doc, "مخاطب از سطل آشغال برگشت", "Contact restored from the trash");
    return ok();
  }

  /* One list of the Command Center's own records, sent by the page as it
     changes: checked for its shape, kept to the sample's size, and written with
     every table by the store inside one transaction. The units, the messages and
     the activity log are never touched by it. */
  if (type === "records") {
    const LISTS = { buyers: 500, suppliers: 500, products: 500, rfqs: 500,
      deals: 500, tasks: 500, alerts: 500, trash: 60, contacts: 500 };
    const key = action && action.list;
    const rows = action && action.rows;
    if (!Object.prototype.hasOwnProperty.call(LISTS, key)) return fail("unknown list");
    if (!Array.isArray(rows)) return fail("records are not a list");
    if (rows.length > LISTS[key]) return fail("too many records for " + key);
    if (JSON.stringify(rows).length > 18000) return fail("records are too large for " + key);
    /* The address book keeps one contact per way to reach a person: a list
       that carries the same email twice (the database's own unique index) or
       the same phone twice in one account's book is a conflict, not a list
       that silently drops one of them. */
    if (key === "contacts") {
      const seen = {};
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const email = registry.emailOf(row.email);
        if (email) {
          if (seen["email:" + email]) {
            return { ok: false, conflict: true,
              error: "two contacts carry the same email: " + email };
          }
          seen["email:" + email] = true;
        }
        const phone = registry.phoneOf(row.phone);
        if (phone) {
          const book = "phone:" + String(row.ownerId || "") + ":" + phone;
          if (seen[book]) {
            return { ok: false, conflict: true,
              error: "two contacts carry the same phone: " + phone };
          }
          seen[book] = true;
        }
      }
    }
    doc[key] = rows;
    const name = { buyers: ["خریداران", "buyers"], suppliers: ["تأمین‌کنندگان", "suppliers"],
      products: ["محصولات", "products"], rfqs: ["درخواست‌ها", "RFQs"], deals: ["معاملات", "deals"],
      tasks: ["وظایف", "tasks"], alerts: ["اعلان‌ها", "notifications"],
      trash: ["سطل آشغال", "trash"], contacts: ["مخاطبین", "contacts"] }[key];
    logBoth(doc, "فهرست " + name[0] + " در مرکز فرمان ذخیره شد", "Command Center " + name[1] + " saved");
    return ok();
  }

  /* A supplier's file changes status; only the owner approves it, and only an
     approved product reaches the public showcase. The status is one of the six,
     so a page cannot invent a seventh that nobody reviews. */
  if (type === "intake-move") {
    const intake = Array.isArray(doc.intake) ? doc.intake : [];
    const item = findById(intake, id);
    if (!item) return fail("unknown supplier file");
    const result = showcase.move(item, action && action.status);
    if (!result.ok) return result;
    logBoth(doc,
      "وضعیت پروندهٔ تأمین‌کننده " + item.code + " به " + showcase.label(action.status, true) + " تغییر کرد",
      "Supplier file " + item.code + " set to " + showcase.label(action.status, false));
    return ok();
  }

  /* ---- the trade core: the case, its offers, the reverse auction, its bids ----

     Every rule below is about what must not happen. An offer never rewrites an
     earlier price; a bid is a new row, not an overwrite; no bid is taken after
     the round closes; an auction is awarded once, with a reason and by a person;
     and a supplier never sees another supplier's number. The decision is the
     owner's: nothing here chooses a winner on its own, and the assistant only
     reads.

     A case is made once per RFQ, from the RFQ's own fields, so the RFQ the site
     took and the case the offers hang on cannot drift apart. */

  if (type === "offer-create") {
    /* `requestId` is the key of a repeat (see store.act), so the case a change
       is about is named by `rfqId` for an RFQ and `caseId` for a case an
       account opened itself: the second offer on one case is a second offer,
       not a repeat of the first. */
    let request = findById(doc.requests, cleanText(action && action.caseId, 80));
    let rfq = request ? null
      : findById(doc.rfqs, (action && action.rfqId) || id || (action && action.requestId));
    if (!request && !rfq) return fail("unknown request");
    const side = action && action.side === "buyer" ? "buyer" : "supplier";
    const supplier = findById(doc.suppliers, action && action.supplierId);
    /* A buyer-side offer on a case names its price only: no supplier stands
       behind it. A supplier-side offer names the supplier it is made for. */
    if (!supplier && side === "supplier") return fail("unknown supplier");
    const price = amountOf(action && action.price);
    if (!(price > 0)) return fail("an offer needs its price");
    const currency = cleanText(action && action.currency, 8).toUpperCase();
    if (!currency) return fail("an offer needs its currency");
    const supplierId = supplier ? supplier.id : "";
    const offers = list(doc, "offers");
    const caseKey = request ? request.id : "REQ-" + rfq.id;
    const twin = offers.filter(function (one) {
      return one.requestId === caseKey && (one.supplierId || "") === supplierId &&
        one.side === side && one.status !== "withdrawn";
    })[0];
    if (twin) {
      return fail("this supplier already has an offer on the case (" + twin.no + "); revise that one");
    }

    if (!request) {
      request = ensureCase(doc, rfq);
      if (!request) return fail("the case for this request could not be opened");
    }
    const at = Date.now();
    /* The structured payment term and the cheque of an offer: the same rule a
       case uses. An invalid one refuses the offer; a supplier that sent only the
       structured terms gets their one short line as its text. */
    const paid = paymentterms.parse(action && action.payment);
    if (!paid.ok) return fail(paid.error);
    const record = {
      id: nextId(doc, "offer", "OFF"),
      requestId: request.id,
      /* The four keys of the case this offer is made on: the offer carries the
         same country, category, product and activity the case carries, kept in
         server/taxonomy.js, so a filter finds the offer with its case. */
      taxonomy: taxonomy.of(request),
      supplierId: supplierId,
      side: side,
      price: price,
      currency: currency,
      unit: cleanText(action && action.unit, 20) || "MT",
      qty: cleanText(action && action.qty, 40) ||
        String((request && request.qty) || (rfq && rfq.qty) || ""),
      specs: cleanText(action && action.specs, 300),
      quality: cleanText(action && action.quality, 120),
      packing: cleanText(action && action.packing, 120),
      incoterm: cleanText(action && action.incoterm, 12).toUpperCase(),
      readyDays: numberOf(action && action.readyDays),
      transitDays: numberOf(action && action.transitDays),
      validUntil: cleanText(action && action.validUntil, 10),
      paymentTerms: cleanText(action && action.paymentTerms, 120) ||
        (paid.payment ? paymentterms.line(paid.payment) : ""),
      payment: paid.payment ? paymentterms.view(paid.payment) : null,
      documents: cleanText(action && action.documents, 300),
      extraCost: amountOf(action && action.extraCost) || 0,
      /* The cost lines beside the price, as the supplier gives them: a line it
         did not give is left out, so the comparison names it missing instead of
         reading a zero nobody quoted. */
      cost: costLines(action && action.cost),
      status: "received",
      version: 1,
      at: at,
      updatedAt: at
    };
    /* A buyer-side offer a scoped account made on its own case is the account's
       book: `ownerId` names the account that made it, so no other account can
       read it and the same account makes its deal on it. */
    const maker = action && action.person && String(action.person.id || "");
    if (side === "buyer" && maker) record.ownerId = maker;
    record.no = record.id;
    offers.unshift(record);
    doc.offers = offers.slice(0, 500);
    logBoth(doc, "پیشنهاد " + record.no + " برای " + caseKey + " ثبت شد",
      "Offer " + record.no + " recorded for " + caseKey);
    return { ok: true, id: record.id, no: record.no, audit: [{
      action: "offer.create", recordTable: "offers", recordId: record.id,
      requestId: request.id, requestKey: cleanText(action && action.requestKey, 120),
      after: { price: record.price, currency: record.currency, supplier: supplierId },
      note: "offer " + record.no + " on " + caseKey
    }] };
  }

  if (type === "offer-revise") {
    const offer = findById(doc.offers, id || (action && action.offerId));
    if (!offer) return fail("unknown offer");
    if (offer.status === "withdrawn") return fail("a withdrawn offer is not revised");
    const price = amountOf(action && action.price);
    if (!(price > 0)) return fail("a revision needs its price");
    const before = { price: offer.price, currency: offer.currency };
    offer.price = price;
    if (action && action.currency) offer.currency = cleanText(action.currency, 8).toUpperCase();
    ["unit", "qty", "quality", "packing", "incoterm", "paymentTerms", "documents", "validUntil"].forEach(function (field) {
      if (action && action[field] !== undefined) offer[field] = cleanText(action[field], 300);
    });
    /* A revised structured payment term replaces the old one; a supplier that
       sends only the structured terms gets their one short line as its text. */
    if (action && action.payment !== undefined) {
      const paid = paymentterms.parse(action.payment);
      if (!paid.ok) return fail(paid.error);
      offer.payment = paid.payment ? paymentterms.view(paid.payment) : null;
      if (action.paymentTerms === undefined) {
        offer.paymentTerms = paid.payment ? paymentterms.line(paid.payment) : "";
      }
    }
    if (action && action.extraCost !== undefined) offer.extraCost = amountOf(action.extraCost) || 0;
    if (action && action.cost !== undefined) offer.cost = costLines(action.cost);
    offer.version = (Number(offer.version) || 1) + 1;
    offer.status = "received";
    offer.updatedAt = Date.now();
    logBoth(doc, "پیشنهاد " + offer.no + " بازنگری شد (نسخهٔ " + offer.version + ")",
      "Offer " + offer.no + " revised (version " + offer.version + ")");
    return { ok: true, id: offer.id, version: offer.version, audit: [{
      action: "offer.revise", recordTable: "offers", recordId: offer.id,
      requestId: offer.requestId, before: before,
      after: { price: offer.price, currency: offer.currency, version: offer.version },
      note: "revision " + offer.version
    }] };
  }

  if (type === "offer-withdraw") {
    const offer = findById(doc.offers, id || (action && action.offerId));
    if (!offer) return fail("unknown offer");
    if (offer.status === "withdrawn") return fail("this offer is already withdrawn");
    offer.status = "withdrawn";
    offer.updatedAt = Date.now();
    logBoth(doc, "پیشنهاد " + offer.no + " پس گرفته شد", "Offer " + offer.no + " withdrawn");
    return { ok: true, id: offer.id, audit: [{
      action: "offer.withdraw", recordTable: "offers", recordId: offer.id,
      requestId: offer.requestId, before: { status: "received" }, after: { status: "withdrawn" },
      note: cleanText(action && action.reason, 200)
    }] };
  }

  /* ---- the reverse auction: the rules are server/auction.js and this file only
     keeps them and writes them down. There is one rule engine, so the page, the
     test and the database cannot come to a different answer.

     The chain is the product's: the owner opens a round, the owner invites the
     suppliers, a supplier accepts the rules, and only then may it bid. A
     competitor's price is never shown to another supplier, and no winner is
     chosen by the system: the owner chooses, and says why. The buyer of the
     round is not chosen here either: it is the buyer of the request's own case
     (`auction-create` below reads it from the chain the document holds). ---- */

  if (type === "auction-create") {
    const rfq = findById(doc.rfqs, id || (action && action.rfqId));
    if (!rfq) return fail("unknown request");
    const auctions = list(doc, "auctions");
    const busy = auctions.filter(function (one) {
      return one.rfqId === rfq.id &&
        ["draft", "scheduled", "running"].indexOf(one.status) !== -1;
    })[0];
    if (busy) return fail("this request already has an auction (" + busy.code + ")");
    const minutes = numberOf(action && action.minutes) || 24 * 60;
    /* A round is at most a week and at least five minutes: a window nobody can
       watch is not a control, and an open-ended one is not a round. */
    const span = Math.min(Math.max(minutes, 5), 7 * 24 * 60);
    const at = Date.now();

    /* ---- the buyer of the round is the buyer of its own deal, read from the
       chain the document holds and from no other row. The chain is the case the
       request opened (`REQ-<rfq id>`, server/request.js) and the RFQ itself:
       the case is the file of the deal's owner, and its `buyerId` is the buyer
       the case was opened with (`ensureCase` copies it from the RFQ, and
       `request-create` and server/store.js `requestOpen` name a buyer row).
       On PostgreSQL the case is the word of the chain that lasts: `rfqs` keeps
       no `buyer_id` column, so once the row is reloaded or the server is
       restarted only `requests.buyer_id` still says who the buyer is.
       Round 50 took the first buyer row the book held when the chain named
       none, and the literal word "owner" when the book was empty: that could
       hand a round to a company the deal never named, and it wrote an id no
       buyer row holds (refused by `auctions_buyer_id_fkey` on PostgreSQL).
       Every rule is checked before anything is written: no buyer in the chain,
       a buyer that is not a buyer row, a name that is not the chain's buyer,
       and a buyer the signed-in account may not reach all refuse the round
       whole. The change is made on the staged copy (server/store.js
       `changeWith`), so a refusal leaves no case and no auction behind. ---- */
    const dealCase = findById(doc.requests, "REQ-" + rfq.id);
    const chainId = cleanText((dealCase && dealCase.buyerId) || rfq.buyerId, 80);
    if (!chainId) {
      return fail("this request has no buyer: an auction needs the buyer of its case");
    }
    const named = cleanText(action && action.buyerId, 80);
    if (named && named !== chainId) {
      return fail("the buyer named is not the buyer of this request");
    }
    const buyer = findById(doc.buyers, chainId);
    if (!buyer) return fail("the buyer of this request is not a buyer row: " + chainId);
    const buyerAccess = scope.buyerLink(action && action.person, buyer);
    if (!buyerAccess.ok) return fail(buyerAccess.error);

    const request = ensureCase(doc, rfq);
    if (!request) return fail("the case for this request could not be opened");
    const made = auctionEngine.create({
      rfqId: rfq.id,
      buyerId: buyer.id,
      product: rfq.product,
      qty: numberOf(action && action.qty) || numberOf(String(rfq.qty || "").replace(/[^0-9.]/g, "")),
      unit: cleanText(action && action.unit, 20) || "MT",
      currency: cleanText(action && action.currency, 8).toUpperCase(),
      incoterm: cleanText(action && action.incoterm, 12).toUpperCase(),
      type: action && action.mode === "live" ? "live" : "sealed",
      opensAt: at,
      closesAt: at + span * 60 * 1000,
      now: at
    });
    if (!made.ok) return fail(made.error);
    const record = made.record;
    record.id = nextId(doc, "auction", "AUC");
    record.code = record.id;
    record.requestId = request.id;
    record.destCountry = record.destination || (rfq.dest && rfq.dest.en) || "";
    record.originCountry = "";
    record.ownerRole = "owner";
    record.updatedAt = at;
    auctions.unshift(record);
    doc.auctions = auctions.slice(0, 200);
    logBoth(doc, "حراج معکوس " + record.code + " برای " + rfq.id + " ساخته شد",
      "Reverse auction " + record.code + " created for " + rfq.id);
    return { ok: true, id: record.id, code: record.code, status: record.status,
      buyerId: record.buyerId, closesAt: record.closesAt, audit: [{
        action: "auction.create", recordTable: "auctions", recordId: record.id,
        requestId: request.id, after: { rfq: rfq.id, buyer: buyer.id, type: record.type,
          status: record.status },
        note: "auction " + record.code
      }] };
  }

  /* The owner invites a supplier, and a supplier accepts the rules. Both are the
     engine's, and only an accepted supplier may bid. */
  if (type === "auction-invite" || type === "auction-accept") {
    const row = findById(doc.auctions, id || (action && action.auctionId));
    if (!row) return fail("unknown auction");
    const supplier = findById(doc.suppliers, action && action.supplierId);
    if (!supplier) return fail("unknown supplier");
    const at = Date.now();
    const view = auctionView(doc, row);
    const done = type === "auction-invite"
      ? auctionEngine.invite(view, supplier.id, at)
      : auctionEngine.accept(view, supplier.id, at);
    if (!done.ok) return fail(done.error);
    saveParticipants(doc, row.id, view, at);
    row.updatedAt = at;
    logBoth(doc,
      (type === "auction-invite" ? "دعوت به " : "پذیرش قواعد توسط ") + supplier.name + " (" + row.code + ")",
      (type === "auction-invite" ? "Invited " : "Rules accepted by ") + supplier.name + " (" + row.code + ")");
    return { ok: true, id: row.id, supplierId: supplier.id, audit: [{
      action: type === "auction-invite" ? "auction.invite" : "auction.accept",
      recordTable: "auction_participants", recordId: "PART-" + row.id + "-" + supplier.id,
      requestId: row.requestId, after: { supplier: supplier.id, auction: row.id },
      note: row.code
    }] };
  }

  /* Only the owner opens the round, and only when a supplier has accepted the
     rules: a round nobody may join is not a round. */
  if (type === "auction-open") {
    const row = findById(doc.auctions, id || (action && action.auctionId));
    if (!row) return fail("unknown auction");
    const at = Date.now();
    const view = auctionView(doc, row);
    const opened = auctionEngine.open(view, at);
    if (!opened.ok) return fail(opened.error);
    row.status = view.status;
    row.updatedAt = at;
    logBoth(doc, "دور " + row.code + " باز شد", "Round " + row.code + " opened");
    return { ok: true, id: row.id, status: row.status, audit: [{
      action: "auction.open", recordTable: "auctions", recordId: row.id,
      requestId: row.requestId, before: { status: "draft" }, after: { status: row.status }
    }] };
  }

  if (type === "auction-bid") {
    const row = findById(doc.auctions, id || (action && action.auctionId));
    if (!row) return fail("unknown auction");
    const supplier = findById(doc.suppliers, action && action.supplierId);
    if (!supplier) return fail("unknown supplier");
    const at = Date.now();
    const view = auctionView(doc, row);
    const placed = auctionEngine.place(view, {
      /* The id is the auction's and the version's, so two auctions that close at
         the same millisecond cannot hand out one id for two bids. */
      id: "BID-" + row.id + "-" + (view.bids.reduce(function (most, one) {
        return Math.max(most, Number(one.version) || 0);
      }, 0) + 1),
      participantId: supplier.id,
      price: amountOf(action && action.price),
      currency: cleanText(action && action.currency, 8).toUpperCase() || row.currency,
      qty: numberOf(action && action.qty) || row.qty,
      unit: cleanText(action && action.unit, 20) || row.unit,
      incoterm: cleanText(action && action.incoterm, 12).toUpperCase() || row.incoterm,
      readyDays: numberOf(action && action.readyDays),
      transitDays: numberOf(action && action.transitDays),
      freight: numberOf(action && action.freight),
      insurance: numberOf(action && action.insurance),
      payment: cleanText(action && action.paymentTerms, 120),
      quality: cleanText(action && action.quality, 120),
      validUntil: Number(row.closesAt) || 0,
      documents: cleanText(action && action.documents, 300),
      notes: cleanText(action && action.notes, 300),
      requestId: cleanText(action && action.requestKey, 120)
    }, at);
    if (!placed.ok) return fail(placed.error);
    row.updatedAt = at;
    if (placed.repeated) {
      return { ok: true, id: placed.bid.id, version: placed.bid.version, repeated: true };
    }
    const rows = saveBids(doc, row.id, view, at);
    const record = rows.filter(function (one) { return one.id === placed.bid.id; })[0];
    /* The log names the auction and the version only: the other bidders are never
       named beside a price. */
    logBoth(doc, "پیشنهاد تازه در " + row.code + " ثبت شد (نسخهٔ " + record.version + ")",
      "A new sealed bid arrived on " + row.code + " (version " + record.version + ")");
    return { ok: true, id: record.id, version: record.version, audit: [{
      action: "auction.bid", recordTable: "auction_bids", recordId: record.id,
      requestId: row.requestId, requestKey: record.requestKey,
      after: { price: record.price, currency: record.currency, version: record.version },
      note: "sealed bid on " + row.code
    }] };
  }

  if (type === "auction-close") {
    const row = findById(doc.auctions, id || (action && action.auctionId));
    if (!row) return fail("unknown auction");
    if (row.status === "awarded") return fail("an awarded auction is not closed again");
    if (row.status === "closed") return fail("this auction is already closed");
    if (row.status !== "running") return fail("this auction is " + row.status);
    row.status = "closed";
    row.closesAt = Math.min(Number(row.closesAt) || Date.now(), Date.now());
    row.updatedAt = Date.now();
    logBoth(doc, "حراج " + row.code + " بسته شد", "Auction " + row.code + " closed");
    return { ok: true, id: row.id, audit: [{
      action: "auction.close", recordTable: "auctions", recordId: row.id,
      requestId: row.requestId, before: { status: "running" }, after: { status: "closed" }
    }] };
  }

  /* The award is the one commercial act in this file, and it is a person's: the
     engine refuses it without a reason, it refuses a bid that is not on this
     auction, and it refuses a second award - the chosen bid is never overwritten.
     Nothing is signed and no deal is opened here. */
  if (type === "auction-award") {
    const row = findById(doc.auctions, id || (action && action.auctionId));
    if (!row) return fail("unknown auction");
    const at = Date.now();
    const view = auctionView(doc, row);
    const chosen = auctionEngine.award(view,
      { bidId: cleanText(action && action.bidId, 80),
        reason: cleanText(action && action.reason, 300) },
      cleanText(action && action.actor, 80) || "owner", at);
    if (!chosen.ok) return fail(chosen.error);
    row.status = view.status;
    row.chosenBidId = view.chosen.bidId;
    row.chosenReason = view.chosen.reason;
    row.awardedAt = at;
    row.updatedAt = at;
    const bid = findById(doc.bids, view.chosen.bidId);
    if (bid) {
      bid.status = "chosen";
      bid.updatedAt = at;
    }
    logBoth(doc, "برندهٔ " + row.code + " انتخاب شد: " + row.chosenReason,
      "Auction " + row.code + " awarded: " + row.chosenReason);
    return { ok: true, id: row.id, bidId: row.chosenBidId, audit: [{
      action: "auction.award", recordTable: "auctions", recordId: row.id,
      requestId: row.requestId,
      before: { chosenBidId: "" }, after: { chosenBidId: row.chosenBidId, reason: row.chosenReason },
      note: "awarded by the owner"
    }] };
  }

  return fail("unknown action: " + type);
}

function cleanText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max || 160);
}

/* ---- the address book: the card of one contact ----
   A contact is more than a name: the company, the country and the city, the
   way to reach it (email and phone), its role, language, tags, status and
   note. The name, title and channel sit in the row's own columns; the rest of
   the card follows the same action, so a contact is created and edited whole. */
const CONTACT_LINES = [["company", 120], ["country", 60], ["city", 80],
  ["role", 80], ["language", 20], ["status", 20], ["note", 400]];

function contactTags(value) {
  const raw = Array.isArray(value) ? value
    : String(value === null || value === undefined ? "" : value).split(",");
  const out = [];
  raw.forEach(function (one) {
    const tag = cleanText(one, 30);
    if (tag && out.indexOf(tag) === -1) out.push(tag);
  });
  return out.slice(0, 12);
}

/* The card a create or an edit writes: a field the action names replaces the
   one the row had, and a field it does not name stays as it was, so an edit
   can change one line without erasing the others. The email is kept in its
   normal form (lower case) and must be a real address; a phone needs at least
   seven digits to be compared. */
function contactCard(action, base, creating) {
  const body = action && typeof action === "object" ? action : {};
  const old = base && typeof base === "object" ? base : {};
  const has = function (key) {
    return Object.prototype.hasOwnProperty.call(body, key);
  };
  const pickText = function (key, max) {
    return has(key) ? cleanText(body[key], max) : cleanText(old[key], max);
  };
  const name = pickText("name", 120);
  if (name.length < 2) return { ok: false, error: "a contact needs its name" };
  const fields = { name: name, title: pickText("title", 80),
    channel: pickText("channel", 40) };
  CONTACT_LINES.forEach(function (pair) {
    fields[pair[0]] = pickText(pair[0], pair[1]);
  });
  fields.status = fields.status || "active";
  fields.tags = has("tags") ? contactTags(body.tags) : contactTags(old.tags);
  const emailGiven = has("email") ? body.email : old.email;
  const emailText = cleanText(emailGiven, 160);
  if (emailText) {
    const email = registry.emailOf(emailText);
    if (!email) return { ok: false, error: "the email address is not valid" };
    fields.email = email;
  } else {
    fields.email = "";
  }
  const phoneGiven = has("phone") ? body.phone : old.phone;
  const phone = cleanText(phoneGiven, 40);
  if (phone && !registry.phoneOf(phone)) {
    return { ok: false, error: "the phone number needs at least seven digits" };
  }
  fields.phone = phone;
  const accounts = has("accounts") ? normalAccounts(body.accounts)
    : { ok: true, list: Array.isArray(old.accounts) ? old.accounts.slice() : [] };
  if (!accounts.ok) return { ok: false, error: accounts.error };
  fields.accounts = accounts.list;
  return { ok: true, fields: fields, creating: Boolean(creating) };
}

/* The same way to reach a person twice is one contact, not two: the email and
   the phone are compared in their normal form. The email is the one the
   database keeps unique (migration 001), so it is checked across the book;
   the phone is checked inside the book the account reads, so two accounts can
   write the same number. The answer names the field that matched, never
   another account's row. */
function contactTwin(doc, fields, exceptId, person) {
  const email = registry.emailOf(fields && fields.email);
  const phone = registry.phoneOf(fields && fields.phone);
  if (!email && !phone) return "";
  const rows = Array.isArray(doc && doc.contacts) ? doc.contacts : [];
  const who = person && typeof person === "object" ? person : {};
  const own = String(who.id || "");
  const all = Boolean(who.role) && rbac.allows(who.role, "records:all");
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || (exceptId && String(row.id || "") === String(exceptId))) continue;
    if (email && registry.emailOf(row.email) === email) return "email";
    if (!phone || registry.phoneOf(row.phone) !== phone) continue;
    const sameBook = all || (own ? String(row.ownerId || "") === own : !row.ownerId);
    if (sameBook) return "phone";
  }
  return "";
}

/* ---- the channel accounts of a contact: one person, several ways to be reached ----
   A contact may carry more than one channel account (a Telegram handle, a WhatsApp
   number, an e-mail address, an Instagram handle), kept on the contact in its own
   list so one account can be taken off without losing the contact or another
   account. The channel is one of the six, the handle is kept without a leading @
   and compared in its normal form. */
const CONTACT_CHANNELS = ["telegram", "whatsapp", "instagram", "email", "linkedin", "other"];

function contactHandle(value) {
  return String(value === null || value === undefined ? "" : value).trim()
    .replace(/^@+/, "").toLowerCase().slice(0, 120);
}

function normalAccount(input) {
  const body = input && typeof input === "object" ? input : {};
  const channel = cleanText(body.channel, 20).toLowerCase();
  if (CONTACT_CHANNELS.indexOf(channel) === -1) {
    return { ok: false, error: "the channel is one of: " + CONTACT_CHANNELS.join(", ") };
  }
  const handle = cleanText(body.handle, 120).replace(/^@+/, "");
  if (!handle) return { ok: false, error: "a channel account needs its handle" };
  return { ok: true, record: { channel: channel, handle: handle,
    label: cleanText(body.label, 80), at: Date.now() } };
}

function normalAccounts(value) {
  const rows = Array.isArray(value) ? value : [];
  const out = [];
  for (const one of rows.slice(0, 10)) {
    const made = normalAccount(one);
    if (!made.ok) return { ok: false, error: made.error };
    const twin = out.filter(function (two) {
      return two.channel === made.record.channel &&
        contactHandle(two.handle) === contactHandle(made.record.handle);
    })[0];
    if (twin) continue;
    out.push(made.record);
  }
  return { ok: true, list: out };
}

/* A price or a quantity arrives as a number or as text with a unit in it; the
   number in it is what is kept, and anything else is null, not zero. */
function amountOf(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[^0-9.\-]/g, ""));
  return isFinite(n) ? n : null;
}

function numberOf(value) {
  const n = amountOf(value);
  return n === null ? null : n;
}

/* The cost lines a supplier gives beside its price — freight, insurance, the cost
   of packing, handling and the cost of the documents — as one object: a line it
   did not give is left out, so a reader knows it is missing and never reads it
   as a zero. The packing description and the list of documents are the offer's
   own fields and are not these lines. */
function costLines(input) {
  const body = input && typeof input === "object" ? input : {};
  const out = {};
  ["freight", "insurance", "packingCost", "handling", "documentsCost"]
    .forEach(function (line) {
      const value = amountOf(body[line]);
      if (value !== null) out[line] = value;
    });
  return out;
}

/* The delivery commitment a chosen offer and its case give the buyer: the
   Incoterm, the place, the port, the destination country and the days the
   supplier said it needs before it is ready and in transit. Every value comes
   from the offer, its case or the RFQ the case hangs on; nothing is guessed,
   and a case with none of them has no commitment (null). */
function dealDelivery(offer, request, rfq) {
  const one = offer && typeof offer === "object" ? offer : {};
  const caseFile = request && typeof request === "object" ? request : {};
  const ask = rfq && typeof rfq === "object" ? rfq : {};
  const incoterm = cleanText(one.incoterm, 20).toUpperCase() ||
    cleanText(caseFile.incoterm, 20).toUpperCase() ||
    cleanText(ask.incoterm, 20).toUpperCase();
  const deliveryPlace = cleanText(caseFile.deliveryPlace, 80) ||
    cleanText(ask.deliveryPlace, 80);
  const port = cleanText(caseFile.port, 80) || cleanText(ask.port, 80);
  const destCountry = (cleanText(caseFile.destCountry, 2) ||
    cleanText(ask.destCountry, 2)).toUpperCase();
  const ready = numberOf(one.readyDays);
  const transit = numberOf(one.transitDays);
  const readyDays = ready !== null && ready > 0 ? ready : 0;
  const transitDays = transit !== null && transit > 0 ? transit : 0;
  if (!incoterm && !deliveryPlace && !port && !destCountry &&
      !readyDays && !transitDays) return null;
  return { incoterm: incoterm, deliveryPlace: deliveryPlace, port: port,
    destCountry: destCountry, readyDays: readyDays, transitDays: transitDays };
}

/* A list that a change may be the first to use: a document read from a database
   that has never held an offer has no `offers` in it at all. */
function list(doc, key) {
  if (!Array.isArray(doc[key])) doc[key] = [];
  return doc[key];
}

/* A row moved whole to the trash keeps every field, its owner included, so the
   same account restores exactly what it deleted and no other account reads it. */
function moveTrash(doc, listKey, kind, id) {
  const rows = Array.isArray(doc[listKey]) ? doc[listKey] : [];
  const at = rows.findIndex(function (item) { return item.id === id; });
  if (at < 0) return fail("unknown " + kind);
  const gone = rows.splice(at, 1)[0];
  doc.trash = Array.isArray(doc.trash) ? doc.trash : [];
  doc.trash.unshift({ id: "TR-" + Date.now() + "-" + kind, kind: kind,
    at: Date.now(), record: gone });
  doc.trash = doc.trash.slice(0, 120);
  logBoth(doc, kind + " به سطل آشغال رفت", kind + " moved to the trash");
  return ok();
}

function restoreTrash(doc, listKey, kind, id) {
  doc.trash = Array.isArray(doc.trash) ? doc.trash : [];
  const at = doc.trash.findIndex(function (item) { return item.id === id; });
  if (at < 0) return fail("unknown trash item");
  const back = doc.trash[at];
  if (back.kind !== kind) return fail("this trash item is not a " + kind);
  const record = back.record && typeof back.record === "object" ? back.record : {};
  doc.trash.splice(at, 1);
  const rows = list(doc, listKey);
  const twin = rows.filter(function (item) {
    return item && record.id && item.id === record.id;
  })[0];
  if (!twin) rows.unshift(record);
  return ok();
}

/* The case a request's offers and auction hang on. It is made once per RFQ and
   named after it, so the RFQ the site took and the case in the trade core are
   the same thing without a second column to keep in step. */
function rfqOf(requestId) {
  return String(requestId || "").replace(/^REQ-/, "");
}

/* The case a request's offers and auction hang on. It is made by the one engine,
   server/request.js, so the number, the first step and the history come from the rule
   file and not from a second copy here. A request the engine refuses leaves no case:
   `null` is returned and the caller says why, rather than writing half a case.

   The case is named after its RFQ and is resolved by that name and nothing else:
   `offer-create` and `deal-create` reach a case through the RFQ they name, so returning
   a different request's file here would hang an offer on the wrong case. A request that
   repeats one already here is refused before an RFQ is made (see `submitRFQ`), which is
   where the engine's own duplicate rule is asked. */
function ensureCase(doc, rfq) {
  const id = "REQ-" + rfq.id;
  const found = findById(doc.requests, id);
  if (found) return found;
  const made = requestEngine.open(doc, {
    id: id,
    buyerId: rfq.buyerId || "",
    buyer: rfq.buyer || "",
    product: rfq.product,
    qty: rfq.qty,
    unit: rfq.unit || "",
    quality: rfq.quality || "",
    packing: rfq.packing || "",
    currency: rfq.currency || "",
    originCountry: rfq.originCountry || "",
    destCountry: rfq.destCountry || (rfq.dest && rfq.dest.en) || (rfq.dest && rfq.dest.fa) || "",
    port: rfq.port || "",
    incoterm: rfq.incoterm || "",
    deliveryPlace: rfq.deliveryPlace || "",
    deliveryWindow: rfq.deliveryWindow || "",
    readyDays: rfq.readyDays || "",
    transitDays: rfq.transitDays || "",
    dueDate: rfq.dueDate || "",
    specs: rfq.specs || "",
    targetPrice: rfq.targetPrice || "",
    budget: rfq.budget || "",
    paymentTerms: rfq.paymentTerms || "",
    documents: rfq.documents || [],
    buyerMessage: rfq.message || "",
    source: rfq.source || "website",
    path: rfq.path || "",
    owner: "owner",
    ownerRole: "owner"
  }, { id: id });
  return made.ok ? made.record : null;
}

/* The engine's view of one auction: the row, with the participants and the bids
   read from the two tables they are kept in. The engine never writes to the
   document itself, so this file stays the only place that writes it down. */
function auctionView(doc, row) {
  const view = Object.assign({}, row);
  view.participants = (doc.participants || []).filter(function (one) {
    return one.auctionId === row.id;
  }).map(function (one) {
    return { id: one.supplierId, status: one.status, at: one.invitedAt,
      acceptedAt: one.acceptedAt || 0 };
  });
  view.bids = (doc.bids || []).filter(function (one) {
    return one.auctionId === row.id;
  }).map(function (one) {
    return { id: one.id, requestId: one.requestKey || "", participantId: one.supplierId,
      version: one.version, at: one.at, price: one.price, currency: one.currency,
      qty: one.qty, unit: one.unit, incoterm: one.incoterm, readyDays: one.readyDays,
      transitDays: one.transitDays, freight: one.freight, insurance: one.insurance,
      payment: one.paymentTerms || "", validUntil: one.validUntil && Number(one.validUntil),
      quality: one.quality, documents: one.documents, notes: one.notes };
  });
  view.events = [];
  return view;
}

/* The participants the engine changed are written back: the invitation, the
   acceptance and a removal all keep the supplier's own row, so a supplier that
   accepted the rules is never asked again. */
function saveParticipants(doc, auctionId, view, at) {
  const all = list(doc, "participants");
  const kept = all.filter(function (one) { return one.auctionId !== auctionId; });
  const rows = view.participants.map(function (one) {
    return { id: "PART-" + auctionId + "-" + one.id, auctionId: auctionId,
      supplierId: one.id, status: one.status, invitedAt: Number(one.at) || at,
      acceptedAt: Number(one.acceptedAt) || 0, removedReason: "", updatedAt: at };
  });
  doc.participants = rows.concat(kept).slice(0, 2000);
  return rows;
}

/* Only the bids the engine added are written: a version that was there stays as
   it was, so a price a decision was made on is never changed underneath it. */
function saveBids(doc, auctionId, view, at) {
  const all = list(doc, "bids");
  const known = {};
  all.forEach(function (one) { known[one.id] = true; });
  const added = view.bids.filter(function (one) { return !known[one.id]; })
    .map(function (one) {
      return { id: one.id, auctionId: auctionId, supplierId: one.participantId,
        participantId: "PART-" + auctionId + "-" + one.participantId,
        version: one.version, at: Number(one.at) || at, price: one.price,
        currency: one.currency, qty: one.qty, unit: one.unit || "",
        incoterm: one.incoterm || "", readyDays: one.readyDays,
        transitDays: one.transitDays, freight: one.freight, insurance: one.insurance,
        paymentTerms: one.payment || "", quality: one.quality || "",
        validUntil: Number(one.validUntil) || 0, documents: one.documents || "",
        notes: one.notes || "", requestKey: one.requestId || "", status: "received",
        updatedAt: at };
    });
  doc.bids = added.concat(all).slice(0, 1000);
  return added;
}

/* The one validated RFQ intake: the site's public form and the command center's
   `rfq-create` action make the same records by the same rule, so the request the
   site took and the request the owner opened cannot differ in their validation,
   their number or their audit line. The RFQ, the buyer it names, the case with
   its first step, the task, the alert and the audit line are written into the
   draft document together and the caller commits them once: a refusal leaves none
   of them, never half a request. */
function createRFQ(doc, payload, origin) {
  const body = payload && typeof payload === "object" ? payload : {};
  const who = origin && typeof origin === "object" ? origin : {};
  const actor = cleanText(who.actor, 80) || "public";
  const role = cleanText(who.role, 40) || "anonymous";
  const source = cleanText(who.source, 40) || "public-rfq";
  const note = cleanText(who.note, 300) ||
    "a validated public RFQ and its linked records were created";
  const from = source === "action"
    ? { fa: "مرکز فرمان", en: "the command center" }
    : { fa: "وب‌سایت", en: "the website" };
  const product = cleanText(body.product, 120);
  const email = cleanText(body.email, 160);
  const company = cleanText(body.company || body.name, 120);
  const country = cleanText(body.country || body.destCountry || body.destination, 80);
  const quantity = cleanText(body.quantity !== undefined ? body.quantity : body.qty, 40);
  const message = cleanText(body.message, 1200);

  if (product.length < 2) return fail("product is required");
  if (RISK.isRisky([product, message, company])) {
    return fail("suspicious request: weapons or other dangerous goods are never accepted in wartime");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("a valid email is required");
  if (company.length < 2) return fail("company or name is required");
  if (!country) return fail("country or city is required");
  const path = cleanText(body.path, 20).toLowerCase();
  if (path && ["domestic", "export", "import", "service"].indexOf(path) === -1) {
    return fail("the trade path is domestic, export, import or service");
  }

  const at = Date.now();
  const intake = Object.assign({}, body, {
    buyerId: "",
    buyer: company,
    product: product,
    qty: quantity || "to be confirmed",
    country: country,
    destCountry: country,
    destination: country,
    dest: { fa: country, en: country },
    email: email,
    buyerEmail: email,
    message: message
  });
  const duplicate = requestEngine.findDuplicate(list(doc, "rfqs"), intake, at);
  if (duplicate) {
    const twin = duplicate.record;
    const caseId = (doc.requests || []).filter(function (one) {
      return one && one.id === "REQ-" + twin.id;
    }).map(function (one) { return one.id; })[0] || twin.caseId || "";
    logBoth(doc, "درخواست تکراری برای " + twin.id + " — مشخصات درخواست یکسان است",
      "Repeated RFQ " + twin.id + " — normalized buyer and request terms match");
    return { ok: true, id: twin.id, caseId: caseId, repeated: true,
      duplicateReason: duplicate.reason, audit: [{
        action: "rfq.duplicate", recordTable: "rfqs", recordId: twin.id,
        requestId: caseId, actor: actor, role: role, source: source,
        result: "repeated",
        after: { rfqId: twin.id, caseId: caseId, reason: duplicate.reason,
          matchedFields: duplicate.fields },
        note: "duplicate reason: " + duplicate.reason
      }] };
  }

  const id = nextId(doc, "rfq", "RFQ");
  const buyerId = nextId(doc, "buy", "BUY");
  /* Whether the product is one the public catalogue publishes: a request for a
     product the catalogue does not publish is out-of-catalogue, and it is then
     linked to the opportunity or the party it was taken for, never to a
     catalogue row. */
  const catalogStatus = catalogue.has(product) ? "listed" : "outside";
  const documents = Array.isArray(body.documents)
    ? body.documents.map(function (one) { return cleanText(one, 60); }).filter(Boolean)
    : (body.documents ? String(body.documents).split(/[,;]/)
      .map(function (one) { return cleanText(one, 60); }).filter(Boolean) : []);
  const request = {
    id: id,
    buyerId: buyerId,
    product: product,
    qty: quantity || "to be confirmed",
    unit: cleanText(body.unit, 20),
    quality: cleanText(body.quality, 120),
    packing: cleanText(body.packing, 120),
    specs: cleanText(body.specs || body.specifications, 300),
    currency: cleanText(body.currency, 8).toUpperCase(),
    originCountry: cleanText(body.originCountry || body.origin, 80),
    destCountry: country,
    port: cleanText(body.port, 80),
    incoterm: cleanText(body.incoterm, 20).toUpperCase(),
    deliveryPlace: cleanText(body.deliveryPlace, 80),
    deliveryWindow: cleanText(body.deliveryWindow, 120),
    dueDate: cleanText(body.dueDate || body.deliveryDate, 40),
    readyDays: cleanText(body.readyDays, 40),
    transitDays: cleanText(body.transitDays, 40),
    paymentTerms: cleanText(body.paymentTerms, 120),
    targetPrice: cleanText(body.targetPrice, 80),
    budget: cleanText(body.budget, 80),
    documents: documents,
    buyerEmail: email,
    message: message,
    dest: { fa: country, en: country },
    buyer: company,
    dueInDays: 14,
    matched: 0,
    quotes: 0,
    stage: "new",
    at: at,
    createdAt: at,
    source: source === "action" ? "action" : "website",
    path: path,
    catalogRef: "",
    catalogType: "",
    catalogStatus: catalogStatus
  };
  /* The case is opened with the request, so an offer has something to hang on from
     the first minute and no step has to be remembered later. A request whose case
     cannot be opened is refused whole: no request is left without its case. */
  const caseRecord = ensureCase(doc, request);
  if (!caseRecord) return fail("the case for this request could not be opened");
  list(doc, "rfqs").unshift(request);

  list(doc, "buyers").unshift({
    id: buyerId,
    company: company,
    country: { fa: country, en: country },
    city: "—",
    industry: { fa: source === "action" ? "درخواست مرکز فرمان" : "درخواست وب‌سایت",
      en: source === "action" ? "Command center request" : "Website inquiry" },
    product: product,
    stage: "lead",
    value: 0,
    score: 40,
    verified: false,
    last: 0,
    email: email
  });

  const taskId = nextId(doc, "task", "TASK");
  list(doc, "tasks").unshift({
    id: taskId,
    title: "بررسی درخواست جدید " + from.fa + " " + id,
    owner: "u08",
    dueInDays: 0,
    status: "open"
  });

  const alertId = nextId(doc, "alert", "AL");
  list(doc, "alerts").unshift({
    id: alertId,
    level: "critical",
    fa: "درخواست خرید جدید از " + from.fa + ": " + product,
    en: "New RFQ from " + from.en + ": " + product,
    ref: id,
    channel: "internal",
    age: 0,
    done: false
  });

  logBoth(doc, "درخواست خرید جدید از " + from.fa + ": " + id + " — " + product,
    "New RFQ from " + from.en + ": " + id + " — " + product);

  if (message) {
    logBoth(doc, "توضیح خریدار برای " + id + ": " + message,
      "Buyer note for " + id + ": " + message);
  }

  return { ok: true, id: id, caseId: caseRecord.id, catalogStatus: catalogStatus,
    audit: [{
    action: "rfq.create", recordTable: "rfqs", recordId: id,
    requestId: caseRecord.id, actor: actor, role: role, source: source,
    after: { buyerId: buyerId, caseId: caseRecord.id, product: product, qty: request.qty,
      catalogStatus: catalogStatus },
    note: note
  }] };
}

/* Link an out-of-catalogue request to the opportunity or the party it was taken
   for. The link is kept on the request itself (`catalogRef`, `catalogType`,
   `catalogStatus`), one alert says so and one audit line records it, in the
   same change as the request. A request whose product is in the catalogue is
   not an out-of-catalogue request: it is linked to its catalogue row, and a
   link to a lead or a party is refused. A link to the same reference twice is
   a duplicate; another reference replaces it.

   The store resolves the reference before this rule runs (an opportunity is
   read through the acquisition register, a party through the party registry),
   and a direct call keeps the reference as it is written. */
function linkRfqCatalog(doc, payload) {
  const body = payload && typeof payload === "object" ? payload : {};
  const rfqs = list(doc, "rfqs");
  const id = cleanText(body.id || body.rfqId, 80);
  const row = findById(rfqs, id);
  if (!row) return fail("unknown request: " + id);
  const ref = cleanText(body.catalogRef, 80);
  if (!ref) return fail("name the opportunity or the party: catalogRef");
  const type = cleanText(body.catalogType, 20).toLowerCase() ||
    (ref.indexOf("LEAD-") === 0 ? "opportunity" : "party");
  if (type !== "opportunity" && type !== "party") {
    return fail("catalogType is opportunity or party");
  }
  if (catalogue.has(row.product)) {
    return fail("the product " + row.product +
      " is in the catalogue: not an out-of-catalogue request");
  }
  if (row.catalogStatus === "linked" && row.catalogRef === ref) {
    return { ok: false, duplicate: true, status: 409,
      error: "this request is already linked to " + ref };
  }
  const person = body.person && typeof body.person === "object" ? body.person : {};
  const actor = cleanText(body.actor, 80) || cleanText(person.id, 80) || "owner";
  const role = cleanText(body.role, 40) || cleanText(person.role, 40) || "owner";
  const at = Date.now();
  const beforeRef = row.catalogRef || "";
  const beforeStatus = row.catalogStatus || "outside";
  row.catalogRef = ref;
  row.catalogType = type;
  row.catalogStatus = "linked";
  row.catalogLinkedAt = at;
  row.catalogLinkedBy = actor;
  row.history = Array.isArray(row.history) ? row.history : [];
  row.history.unshift({ at: at, by: actor, from: beforeRef, to: ref,
    note: "linked to the out-of-catalogue " + type + " " + ref });
  row.history = row.history.slice(0, 30);
  const fa = "درخواست خارج کاتالوگ " + row.id + " به " + ref + " وصل شد";
  const en = "The out-of-catalogue request " + row.id + " was linked to " + ref;
  const alert = {
    id: nextId(doc, "alert", "AL"),
    level: "normal",
    fa: fa,
    en: en,
    ref: row.id,
    catalogRef: ref,
    channel: "internal",
    age: 0,
    done: false
  };
  list(doc, "alerts").unshift(alert);
  logBoth(doc, fa, en);
  return { ok: true, id: row.id, caseId: "REQ-" + row.id, catalogRef: ref,
    catalogType: type, status: "linked", alert: alert, audit: [{
      action: "rfq.catalogLink", recordTable: "rfqs", recordId: row.id,
      requestId: "REQ-" + row.id, actor: actor, role: role, source: "action",
      before: { catalogRef: beforeRef, catalogStatus: beforeStatus },
      after: { catalogRef: ref, catalogType: type, catalogStatus: "linked" },
      note: en
    }] };
}

function submitRFQ(doc, payload) {
  return createRFQ(doc, payload, { actor: "public", role: "anonymous",
    source: "public-rfq",
    note: "a validated public RFQ and its linked records were created" });
}

module.exports = {
  applyAction: applyAction,
  routeCommand: routeCommand,
  submitRFQ: submitRFQ,
  linkRfqCatalog: linkRfqCatalog
};
