/* IRX — action semantics, shared by the API for every storage mode.
   The command center sends { type, id?, text? } and the server applies it
   to the single IRX document. */

const RISK = require("./risk.js");
const showcase = require("./showcase.js");
const p1 = require("../shared/p1.js");

const BUYER_FLOW = ["lead", "verified", "quoted", "negotiation", "deal"];
const DEAL_FLOW = ["negotiation", "contract", "inspection", "shipping", "closed"];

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
  const text = action && action.text;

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

  if (type === "deal-advance") {
    const deal = findById(doc.deals, id);
    if (!deal || deal.stage === "closed") return ok();
    const index = DEAL_FLOW.indexOf(deal.stage);
    deal.stage = DEAL_FLOW[Math.min(index === -1 ? 0 : index + 1, DEAL_FLOW.length - 1)];
    logBoth(doc, "معامله " + deal.id + " به مرحله " + stageName(deal.stage, "fa") + " رفت", "Deal " + deal.id + " moved to " + stageName(deal.stage, "en"));
    return ok();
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
    if (deal.stage === "lost") return fail("this deal is already lost");
    if (deal.stage === "closed") return fail("a completed deal is not lost afterwards");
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
    p1.lost(deal, reason);
    settle.forEach(function (task) {
      task.status = "cancelled";
    });
    logBoth(doc,
      "معامله " + deal.id + " از دست رفت (" + reason + ")" +
        (settle.length ? " و " + settle.length + " وظیفهٔ وابسته لغو شد" : ""),
      "Deal " + deal.id + " lost (" + reason + ")" +
        (settle.length ? " and " + settle.length + " tied task(s) cancelled" : ""));
    return { ok: true, id: deal.id, stage: before, tasks: settle.length };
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
    const back = doc.trash.splice(at, 1)[0];
    doc.messages = doc.messages || [];
    doc.messages.unshift(back.record || {});
    doc.messages = doc.messages.slice(0, 80);
    logBoth(doc, "پیام از سطل آشغال برگشت", "Message restored from the trash");
    return ok();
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

  return fail("unknown action: " + type);
}

function cleanText(value, max) {
  return String(value == null ? "" : value).trim().slice(0, max || 160);
}

function submitRFQ(doc, payload) {
  const body = payload && typeof payload === "object" ? payload : {};
  const product = cleanText(body.product, 120);
  const email = cleanText(body.email, 160);
  const company = cleanText(body.company || body.name, 120);
  const country = cleanText(body.country, 80);
  const quantity = cleanText(body.quantity, 40);
  const message = cleanText(body.message, 1200);

  if (product.length < 2) return fail("product is required");
  if (RISK.isRisky([product, message, company])) {
    return fail("suspicious request: weapons or other dangerous goods are never accepted in wartime");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("a valid email is required");
  if (company.length < 2) return fail("company or name is required");
  if (!country) return fail("country or city is required");

  const id = nextId(doc, "rfq", "RFQ");

  doc.rfqs.unshift({
    id: id,
    product: product,
    qty: quantity || "to be confirmed",
    dest: { fa: country, en: country },
    buyer: company,
    dueInDays: 14,
    matched: 0,
    quotes: 0,
    stage: "new",
    source: "website"
  });

  const buyerId = nextId(doc, "buy", "BUY");
  doc.buyers.unshift({
    id: buyerId,
    company: company,
    country: { fa: country, en: country },
    city: "—",
    industry: { fa: "درخواست وب‌سایت", en: "Website inquiry" },
    product: product,
    stage: "lead",
    value: 0,
    score: 40,
    verified: false,
    last: 0,
    email: email
  });

  const taskId = nextId(doc, "task", "TASK");
  doc.tasks.unshift({
    id: taskId,
    title: "بررسی درخواست جدید وب‌سایت " + id,
    owner: "u08",
    dueInDays: 0,
    status: "open"
  });

  const alertId = nextId(doc, "alert", "AL");
  doc.alerts.unshift({
    id: alertId,
    level: "critical",
    fa: "درخواست خرید جدید از وب‌سایت: " + product,
    en: "New RFQ from the website: " + product,
    ref: id,
    age: 0,
    done: false
  });

  logBoth(doc, "درخواست خرید جدید از وب‌سایت: " + id + " — " + product, "New RFQ from the website: " + id + " — " + product);

  if (message) {
    logBoth(doc, "توضیح خریدار برای " + id + ": " + message, "Buyer note for " + id + ": " + message);
  }

  return { ok: true, id: id };
}

module.exports = {
  applyAction: applyAction,
  routeCommand: routeCommand,
  submitRFQ: submitRFQ
};
