/* IRX — partner acquisition and communication: one record per partner
   conversation, from identifying the company to a confirmed registration.

   What is kept apart, on purpose:
   - one conversation per partner and purpose. The same partner, purpose and
     message template is one thread across channels; a second channel for the
     same step is refused as a duplicate, so a company is not written to by
     e-mail and Telegram at once;
   - identity is checked before writing: the partner must be a company in the
     central registry or a discovered lead, and the existing contact history is
     reported with the new record;
   - the message is prepared in English and Persian. This module never calls a
     channel itself: the store hands the prepared message to the existing
     outbox (`/api/message`), and a channel that is not configured keeps the
     message prepared instead of claiming delivery;
   - a response is classified by rules and kept; a routine question is answered
     only from an approved FAQ of the owner, otherwise the conversation is
     escalated to management;
   - a registration link, a registration and a product/service confirmation are
     recorded with their dates, and a confirmation is never implied by a match
     or an introduction. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:outreach:";
const FAQ_KEY = "irx:outreachfaq";
const CHANNELS = ["email", "website_form", "telegram", "whatsapp", "instagram", "other"];
const STATES = ["prepared", "contacted", "replied", "registered", "confirmed",
  "escalated", "closed"];
const CLASSES = ["positive", "question", "objection", "unsubscribe", "other"];
const WRITERS = ["owner", "manager", "trade", "sales"];
const READERS = ["owner", "manager", "trade", "sales", "compliance", "auditor"];
const CONTACT_ROLES = ["owner", "manager", "compliance"];
const KEEP = 300;
const KEEP_MESSAGES = 80;

let pool = null;
const records = new Map();
let faqs = [];

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 300);
}

function idOf(prefix) {
  return (prefix || "OUTR") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function dayOf(value) {
  const raw = text(value, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const at = new Date(raw + "T00:00:00Z");
  return !isNaN(at.getTime()) && at.toISOString().slice(0, 10) === raw ? raw : "";
}

async function attach(connection) {
  pool = connection || null;
  records.clear();
  faqs = [];
}

async function load(strict) {
  if (!pool) return Array.from(records.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    records.clear();
    next.forEach(function (record, id) { records.set(id, record); });
    const faqRow = await db.readMeta(pool, FAQ_KEY);
    const hit = faqRow.filter(function (row) { return row.key === FAQ_KEY; })[0];
    if (hit) {
      try {
        const parsed = JSON.parse(hit.value);
        faqs = Array.isArray(parsed) ? parsed : [];
      } catch (err) { faqs = []; }
    }
    return Array.from(records.values());
  } catch (err) {
    console.error("[irx] the partner outreach could not be read:", err.message);
    if (strict) throw err;
    return Array.from(records.values());
  }
}

async function save(record, audit) {
  records.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}

async function saveFaqs(audit) {
  if (pool) {
    await db.writeMetaAudited(pool, FAQ_KEY, JSON.stringify(faqs), audit || []);
  }
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "outreach",
    recordId: record.id, source: "outreach" }, extra || {});
}

function contactVisible(who, record) {
  if (!who || !who.role) return true;
  const role = text(who.role, 20);
  return CONTACT_ROLES.indexOf(role) !== -1 || role === "system";
}

function canTouch(record, who) {
  const actor = who || {};
  if (rbac.allows(actor.role, "records:all")) return true;
  return Boolean(actor.id && String(record.by || "") === String(actor.id));
}

function view(record, who) {
  if (!record) return null;
  const showContact = contactVisible(who, record);
  const partner = Object.assign({}, record.partner || {});
  if (!showContact) {
    delete partner.email;
    delete partner.phone;
    delete partner.website;
    delete partner.domain;
  }
  const registration = record.registration ? Object.assign({}, record.registration) : null;
  if (registration && !showContact) delete registration.token;
  return {
    id: record.id, partner: partner,
    purpose: record.purpose || "", template: record.template || "",
    language: record.language || "bilingual",
    channel: record.channel || "", state: record.state || "prepared",
    messages: (record.messages || []).slice(0, KEEP_MESSAGES).map(function (one) {
      const copy = Object.assign({}, one);
      if (!showContact) delete copy.to;
      return copy;
    }),
    responses: (record.responses || []).slice(0, 50).map(function (one) {
      return Object.assign({}, one);
    }),
    followUps: (record.followUps || []).slice(0, 50).map(function (one) {
      return Object.assign({}, one);
    }),
    registration: registration,
    escalation: record.escalation ? Object.assign({}, record.escalation) : null,
    history: (record.history || []).slice(0, 50),
    by: record.by || "", created: Number(record.created) || 0,
    updated: Number(record.updated) || 0
  };
}

function partnerOf(body, context) {
  const b = body && typeof body === "object" ? body : {};
  const partyId = text(b.partyId, 80);
  const leadId = text(b.leadId, 80);
  const parties = Array.isArray(context && context.parties) ? context.parties : [];
  const leads = Array.isArray(context && context.leads) ? context.leads : [];
  if (partyId) {
    const found = parties.filter(function (one) { return one && one.id === partyId; })[0] || null;
    if (!found) return { ok: false, status: 404, error: "unknown partner company: " + partyId };
    const contact = found.contact && typeof found.contact === "object" ? found.contact : {};
    return { ok: true, partner: {
      kind: "party", id: found.id, company: found.company || found.name || "",
      email: text(contact.email, 160).toLowerCase(), phone: text(contact.phone, 40),
      website: text(found.website, 300), domain: text(found.domain, 160)
    } };
  }
  if (leadId) {
    const found = leads.filter(function (one) { return one && one.id === leadId; })[0] || null;
    if (!found) return { ok: false, status: 404, error: "unknown partner lead: " + leadId };
    const contact = found.contactPublic && typeof found.contactPublic === "object"
      ? found.contactPublic : {};
    return { ok: true, partner: {
      kind: "lead", id: found.id, company: found.company || found.name || "",
      email: text(contact.email, 160).toLowerCase(), phone: text(contact.phone, 40),
      website: text(found.website || contact.website, 300),
      domain: text(found.domain, 160)
    } };
  }
  return { ok: false, status: 400,
    error: "identify the partner first: partyId or leadId" };
}

function partnerKeyOf(partner, email) {
  if (partner.kind === "party" && partner.id) return "party:" + partner.id;
  if (partner.kind === "lead" && partner.id) return "lead:" + partner.id;
  if (email) return "email:" + email;
  return "company:" + text(partner.company, 120).toLowerCase();
}

function historyOf(list, key, email) {
  return (Array.isArray(list) ? list : []).filter(function (one) {
    if (!one) return false;
    if (one.partnerKey === key) return true;
    const contact = (one.partner && one.partner.email) || "";
    return Boolean(email && contact && contact.toLowerCase() === email);
  }).map(function (one) {
    return { id: one.id, purpose: one.purpose, template: one.template,
      channel: one.channel, state: one.state, updated: Number(one.updated) || 0 };
  });
}

function duplicateAcrossChannels(list, candidate) {
  const rows = Array.isArray(list) ? list : [];
  return rows.filter(function (one) {
    if (!one || one.id === candidate.id) return false;
    if (["closed"].indexOf(one.state) !== -1) return false;
    if (one.partnerKey !== candidate.partnerKey) return false;
    if (text(one.purpose, 160).toLowerCase() !== text(candidate.purpose, 160).toLowerCase()) return false;
    if (text(one.template, 80).toLowerCase() !== text(candidate.template, 80).toLowerCase()) return false;
    return (one.messages || []).some(function (msg) {
      return msg && ["prepared", "queued", "sent"].indexOf(msg.status) !== -1;
    });
  })[0] || null;
}

function compose(body, partner) {
  const b = body && typeof body === "object" ? body : {};
  const company = text(partner.company, 160) || "Partner";
  const purpose = text(b.purpose, 160) || "cooperation";
  const product = text(b.product, 140);
  const link = text(b.registrationLink || b.link, 300);
  const linkLine = link ? "\n\n" + link : "";
  const en = text(b.en || b.messageEn || b.message, 4000) ||
    ("Dear " + company + ",\n\nIRX is an independent trade facilitation house working from Iran. " +
      "We are reaching you about " + purpose + (product ? " for " + product : "") + ".\n" +
      "If this is relevant, please reply here or register with IRX so we can prepare the details." +
      linkLine + "\n\nBest regards,\nIRX — International Trade");
  const fa = text(b.fa || b.messageFa, 4000) ||
    ("با سلام،\n\n" + company + " گرامی، IRX یک مجموعهٔ مستقل تسهیل تجارت از ایران است. " +
      "دربارهٔ " + purpose + (product ? " برای " + product : "") + " با شما تماس می‌گیریم.\n" +
      "در صورت تمایل، پاسخ دهید یا در IRX ثبت‌نام کنید تا جزئیات را آماده کنیم." +
      linkLine + "\n\nبا احترام،\nIRX — تجارت بین‌الملل");
  return { en: en, fa: fa, subject: text(b.subject, 180) || ("IRX — " + purpose) };
}

async function prepare(input, who, context) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not prepare partner communication" };
  }
  await load(true);
  const picked = partnerOf(body, context || {});
  if (!picked.ok) return picked;
  const partner = picked.partner;
  const purpose = text(body.purpose, 160) || "cooperation";
  const template = text(body.template, 80) || "initial";
  const channel = text(body.channel, 30).toLowerCase() || "email";
  if (CHANNELS.indexOf(channel) === -1) {
    return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const key = partnerKeyOf(partner, partner.email);
  const existingHistory = historyOf(Array.from(records.values()), key, partner.email);
  const candidate = { id: "", partnerKey: key, partner: partner,
    purpose: purpose, template: template, channel: channel };
  const twin = duplicateAcrossChannels(Array.from(records.values()), candidate);
  if (twin) {
    return { ok: false, status: 409, duplicate: true, existingId: twin.id,
      existingChannel: twin.channel, contactHistory: existingHistory,
      error: "this partner was already contacted for this purpose and template on " +
        twin.channel + " (" + twin.id + "): one communication, not two channels" };
  }
  const composed = compose(body, partner);
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = {
    id: idOf("OUTR"), partnerKey: key, partner: partner,
    purpose: purpose, template: template, channel: channel,
    language: text(body.language, 20) || "bilingual",
    state: "prepared", messages: [{
      id: idOf("OMSG"), at: at, channel: channel,
      to: text(body.to, 160) || partner.email || partner.phone || "",
      subject: composed.subject, en: composed.en, fa: composed.fa,
      status: "prepared", outboxId: "", messageId: "", by: by
    }],
    responses: [], followUps: [], registration: null, escalation: null,
    by: by, created: at, updated: at,
    history: [{ at: at, by: by, action: "outreach.prepare",
      note: purpose + " on " + channel }]
  };
  const audit = [entry("outreach.prepare", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { partner: partner.id, partnerKind: partner.kind, channel: channel,
      purpose: purpose, template: template, contactHistory: existingHistory.length },
    note: purpose })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), contactHistory: existingHistory,
    channelConfigured: Boolean(context && context.availability &&
      context.availability[channel]), storage: mode(), audit: audit };
}

function availability() {
  return {
    email: Boolean(process.env.SMTP_URL),
    website_form: true,
    telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    whatsapp: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID),
    instagram: Boolean(process.env.INSTAGRAM_TOKEN),
    other: true
  };
}

async function sendPlan(input, who, context) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  await load(true);
  const id = text(body.id, 80);
  if (!id) return { ok: false, status: 400, error: "name the outreach record: id" };
  const record = records.get(id) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record: " + id };
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not send partner communication" };
  }
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const messageId = text(body.messageId, 80);
  const message = (record.messages || []).filter(function (one) {
    return !messageId || one.id === messageId;
  })[0] || null;
  if (!message) return { ok: false, status: 404, error: "no prepared message in this outreach" };
  if (message.status === "queued" || message.status === "sent") {
    return { ok: false, status: 409, duplicate: true,
      error: "this message is already " + message.status };
  }
  const channel = text(body.channel, 30).toLowerCase() || message.channel;
  if (CHANNELS.indexOf(channel) === -1) {
    return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const twin = duplicateAcrossChannels(Array.from(records.values()), {
    id: record.id, partnerKey: record.partnerKey, purpose: record.purpose, template: record.template
  });
  if (twin) {
    return { ok: false, status: 409, duplicate: true, existingId: twin.id,
      existingChannel: twin.channel,
      error: "another communication for this partner, purpose and template is already open on " +
        twin.channel };
  }
  const channels = context && context.availability ? context.availability : availability();
  if (!channels[channel]) {
    return { ok: false, status: 409, code: "channel_unavailable", channel: channel,
      available: Object.keys(channels).filter(function (key) { return channels[key]; }),
      error: "the channel " + channel + " is not configured: the message stays prepared" };
  }
  const to = text(body.to, 160) || message.to || "";
  if (!to) return { ok: false, status: 400, error: "the partner has no address for this channel" };
  return { ok: true, plan: { record: record, message: message, channel: channel, to: to,
    contactReleased: contactVisible(actor, record),
    en: message.en, fa: message.fa, subject: message.subject,
    requestId: "outreach-" + record.id + "-" + message.id } };
}

async function markQueued(input, who, outcome) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not send partner communication" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const message = (record.messages || []).filter(function (one) {
    return one.id === text(body.messageId, 80);
  })[0] || null;
  if (!message) return { ok: false, status: 404, error: "unknown outreach message" };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const held = Boolean(outcome && outcome.held);
  const manual = Boolean(outcome && outcome.manual);
  message.status = held ? "held" : (manual ? "prepared" : "queued");
  message.channel = text(body.channel, 30).toLowerCase() || message.channel;
  message.outboxId = text(outcome && outcome.outbox, 80);
  message.messageId = text(outcome && outcome.messageId, 80);
  message.to = text(body.to, 160) || message.to;
  message.queuedAt = manual || held ? 0 : at;
  record.channel = message.channel;
  record.state = held || manual ? "prepared" : "contacted";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: held ? "outreach.held"
    : (manual ? "outreach.preparedChannel" : "outreach.queued"),
    note: message.channel + " " + (message.outboxId || "") });
  const audit = [entry(held ? "outreach.held" : (manual ? "outreach.preparedChannel" : "outreach.queued"),
    record, {
      actor: by, role: text(actor.role, 40) || "owner",
      after: { channel: message.channel, outboxId: message.outboxId,
        messageId: message.messageId, status: message.status },
      note: held ? "the bypass scan held the message for the owner"
        : (manual ? "prepared for a channel without an outbox row"
          : "queued through the outbox; delivery is not claimed until a channel receives it")
    })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), storage: mode(), audit: audit };
}

function classify(textIn) {
  const value = String(textIn || "").toLowerCase();
  if (/(unsubscribe|remove me|stop sending|opt out|لغو|حذف)/.test(value)) return "unsubscribe";
  if (/(not interested|no thanks|too expensive|no budget|not now|فعلاً نه|نیاز نداریم)/.test(value)) {
    return "objection";
  }
  if (/(\?|؟|price|quote|moq|how|what|when|where|send details|catalog|قیمت|چطور|چند|شرایط)/.test(value)) {
    return "question";
  }
  if (/(yes|interested|please send|let'?s|ready|proceed|cooperate|send us|بله|ممنون|همکاری|ارسال)/.test(value)) {
    return "positive";
  }
  return "other";
}

function faqFor(textIn, list) {
  const value = String(textIn || "").toLowerCase();
  return (Array.isArray(list) ? list : []).filter(function (one) {
    if (!one || one.active === false) return false;
    const keys = Array.isArray(one.keywords) ? one.keywords : [];
    return keys.some(function (key) {
      const needle = String(key || "").toLowerCase();
      return needle.length >= 2 && value.indexOf(needle) !== -1;
    });
  })[0] || null;
}

async function respond(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not record partner communication" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const replyText = text(body.text || body.message, 3000);
  if (replyText.length < 2) return { ok: false, status: 400, error: "a response needs its text" };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const classification = CLASSES.indexOf(text(body.classification, 20)) !== -1
    ? text(body.classification, 20) : classify(replyText);
  const matched = faqFor(replyText, faqs);
  const draft = matched ? {
    topic: text(matched.topic, 80), en: text(matched.en, 2000), fa: text(matched.fa, 2000),
    approved: true
  } : null;
  const response = { id: idOf("ORSP"), at: at, by: by, text: replyText,
    classification: classification, faqTopic: matched ? text(matched.topic, 80) : "",
    draft: draft, escalated: classification === "other" || !matched };
  record.responses = Array.isArray(record.responses) ? record.responses : [];
  record.responses.unshift(response);
  record.responses = record.responses.slice(0, 50);
  if (classification === "unsubscribe") record.state = "closed";
  else if (record.state !== "registered" && record.state !== "confirmed") record.state = "replied";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.response",
    note: classification + (draft ? " (approved FAQ: " + draft.topic + ")" : " (needs management)") });
  const audit = [entry("outreach.response", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { classification: classification, faqTopic: response.faqTopic,
      escalated: response.escalated }, note: classification })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), response: response,
    draft: draft, escalate: record.state === "closed" ? false : !draft,
    storage: mode(), audit: audit };
}

async function followUp(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not record a follow-up" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const due = body.due ? dayOf(body.due) : "";
  if (!due) return { ok: false, status: 400, error: "a follow-up names its day: YYYY-MM-DD" };
  const note = text(body.note, 300) || "follow up";
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.followUps = Array.isArray(record.followUps) ? record.followUps : [];
  const row = { id: idOf("OFU"), at: at, by: by, due: due, note: note, done: false };
  record.followUps.unshift(row);
  record.followUps = record.followUps.slice(0, 50);
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.followUp", note: due + " " + note });
  const audit = [entry("outreach.followUp", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { id: row.id, due: due, note: note }, note: note })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), followUp: row, storage: mode(), audit: audit };
}

async function escalate(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not escalate partner communication" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < 2) return { ok: false, status: 400, error: "escalation needs its reason" };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.escalation = { at: at, by: by, reason: reason, resolved: false };
  record.state = "escalated";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.escalate", note: reason });
  const audit = [entry("outreach.escalate", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { reason: reason }, note: reason })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), escalation: record.escalation,
    storage: mode(), audit: audit };
}

async function registration(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not record a registration" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const link = text(body.link, 300);
  if (!link || !(link.indexOf("/") === 0 || /^https:\/\//i.test(link))) {
    return { ok: false, status: 400,
      error: "the registration link is a site path or an https address" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.registration = {
    link: link, token: text(body.token, 120), status: text(body.status, 20) || "link-provided",
    registeredAt: body.registeredAt ? dayOf(body.registeredAt) : "",
    confirmedAt: body.confirmedAt ? dayOf(body.confirmedAt) : "",
    note: text(body.note, 200), by: by, at: at
  };
  if (record.state !== "confirmed") record.state = "registered";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.registration",
    note: (record.registration.status || "link-provided") + " " + link });
  const audit = [entry("outreach.registration", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: Object.assign({}, record.registration), note: link })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), registration: record.registration,
    storage: mode(), audit: audit };
}

async function confirm(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not confirm a registration" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const day = body.confirmedAt ? dayOf(body.confirmedAt) : new Date(at).toISOString().slice(0, 10);
  if (!day) return { ok: false, status: 400, error: "the confirmation day is a real day: YYYY-MM-DD" };
  record.registration = Object.assign({}, record.registration || {}, {
    link: record.registration && record.registration.link || "/irx-portal.html",
    status: "confirmed", confirmedAt: day, confirmedBy: by,
    productOrService: text(body.productOrService || body.product, 140),
    offeringId: text(body.offeringId, 80)
  });
  record.state = "confirmed";
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.confirmed",
    note: day + " " + text(body.productOrService || body.product, 140) });
  const audit = [entry("outreach.confirmed", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: Object.assign({}, record.registration), note: day })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), registration: record.registration,
    storage: mode(), audit: audit };
}

async function close(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (WRITERS.indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not close partner communication" };
  }
  await load(true);
  const record = records.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown outreach record" };
  if (!canTouch(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this outreach belongs to another account" };
  }
  if (record.state === "closed") {
    return { ok: false, status: 409, duplicate: true, error: "this outreach is already closed" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < 2) return { ok: false, status: 400, error: "closing an outreach needs its reason" };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.state = "closed";
  record.closedReason = reason;
  record.updated = at;
  record.history.unshift({ at: at, by: by, action: "outreach.close", note: reason });
  const audit = [entry("outreach.close", record, {
    actor: by, role: text(actor.role, 40) || "owner",
    after: { state: "closed", reason: reason }, note: reason })];
  await save(record, audit);
  return { ok: true, outreach: view(record, actor), storage: mode(), audit: audit };
}

async function faqAdd(input, who) {
  const actor = who || {};
  const body = input && typeof input === "object" ? input : {};
  if (["owner", "manager"].indexOf(text(actor.role, 20)) === -1) {
    return { ok: false, status: 403, permission: "records:write",
      error: "only the owner or the manager approves a routine answer" };
  }
  await load(true);
  const topic = text(body.topic, 80);
  const en = text(body.en, 2000);
  const fa = text(body.fa, 2000);
  const keywords = Array.isArray(body.keywords) ? body.keywords
    : String(body.keywords || "").split(/[,;|]/);
  const keys = keywords.map(function (one) { return text(one, 40).toLowerCase(); })
    .filter(Boolean).slice(0, 20);
  if (!topic || !en || !fa || !keys.length) {
    return { ok: false, status: 400,
      error: "an approved answer needs its topic, English, Persian and keywords" };
  }
  const at = nowMs();
  const row = { id: idOf("FAQ"), topic: topic, keywords: keys, en: en, fa: fa,
    active: true, by: text(actor.id, 80) || "owner", at: at };
  faqs = faqs.filter(function (one) { return one.topic !== topic; });
  faqs.unshift(row);
  faqs = faqs.slice(0, 100);
  const audit = [{ action: "outreach.faq", recordTable: "outreach_faqs",
    recordId: row.id, actor: row.by, role: text(actor.role, 40) || "owner",
    source: "outreach", after: { topic: topic, keywords: keys }, note: topic }];
  await saveFaqs(audit);
  return { ok: true, faq: row, faqs: faqs.map(function (one) { return Object.assign({}, one); }),
    storage: mode(), audit: audit };
}

async function faqList() {
  await load();
  return { ok: true, storage: mode(),
    faqs: faqs.map(function (one) { return Object.assign({}, one); }) };
}

async function list(who, input) {
  await load();
  const actor = who || {};
  const role = text(actor.role, 20);
  if (!rbac.allows(actor.role, "message:read") && !rbac.allows(actor.role, "party:read")) {
    return { ok: false, status: 403, permission: "party:read",
      error: "this role may not read partner communication" };
  }
  if (READERS.indexOf(role) === -1) {
    return { ok: false, status: 403, permission: "message:read",
      error: "this role may not read the internal partner communication register" };
  }
  const body = input && typeof input === "object" ? input : {};
  const id = text(body.id, 80);
  const full = rbac.allows(actor.role, "records:all");
  const state = text(body.state, 30).toLowerCase();
  if (state && STATES.indexOf(state) === -1) {
    return { ok: false, status: 400, error: "the state is one of: " + STATES.join(", ") };
  }
  if (id) {
    const one = records.get(id) || null;
    if (!one) return { ok: false, status: 404, error: "unknown outreach record: " + id };
    if (!full && String(one.by || "") !== String(actor.id || "")) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this outreach belongs to another account" };
    }
    return { ok: true, storage: mode(), outreach: view(one, actor) };
  }
  const rows = Array.from(records.values()).filter(function (one) {
    if (state && one.state !== state) return false;
    if (full) return true;
    return String(one.by || "") === String(actor.id || "");
  }).sort(function (left, right) {
    return Number(right.updated || 0) - Number(left.updated || 0);
  });
  return { ok: true, storage: mode(), total: rows.length,
    availability: availability(),
    channels: CHANNELS.slice(), states: STATES.slice(), responses: CLASSES.slice(),
    outreach: rows.slice(0, KEEP).map(function (one) { return view(one, actor); }) };
}

function forget() {
  records.clear();
  faqs = [];
}

module.exports = {
  PREFIX: PREFIX, CHANNELS: CHANNELS, STATES: STATES, CLASSES: CLASSES,
  WRITERS: WRITERS, READERS: READERS, mode: mode, attach: attach, load: load, view: view,
  contactVisible: contactVisible,
  availability: availability, classify: classify, faqFor: faqFor,
  prepare: prepare, sendPlan: sendPlan, markQueued: markQueued,
  respond: respond, followUp: followUp, escalate: escalate,
  registration: registration, confirm: confirm, close: close,
  faqAdd: faqAdd, faqList: faqList, list: list, forget: forget
};
