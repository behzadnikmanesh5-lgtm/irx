/* IRX — the member communication centre: one conversation record per member or
   company thread, multilingual message history with an explicit translation
   boundary, internal management notes kept apart from member-visible messages,
   reusable templates, and the channel-status projection over the existing outbox.

   Where records live: the existing `meta` table (`irx:conversation:<id>` and
   `irx:commtemplate:<id>`), the same store every other module uses. No second
   inbox table is created: the existing `/api/inbox` reads the tickets, messages
   and negotiations as before and joins these conversation records into the same
   list. Every change carries its audit line in the same meta write. No channel
   is called here; a message recorded with an external channel is marked as
   recorded, not sent. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const outbox = require("./outbox.js");
const members = require("./members.js");

const PREFIX = "irx:conversation:";
const TEMPLATE_PREFIX = "irx:commtemplate:";
const CHANNELS = outbox.CHANNELS.slice();
const CONVERSATION_STATUSES = ["open", "pending", "replied", "closed"];
/* The initial common presets; any valid language tag is accepted by
   knownLanguage(), so correspondence and templates are not limited to this
   list. English is the initial base language. */
const LANGUAGE_SET = members.LANGUAGES.slice();
const KEEP_MESSAGES = 200;
const KEEP_NOTES = 200;
const KEEP_HISTORY = 100;

const DEFAULT_TEMPLATES = [
  { id: "welcome", name: "Registration welcome", category: "registration",
    languages: {
      en: { subject: "Welcome to IRX", body: "Dear {{name}},\n\nWelcome to IRX — International Trade & Business Facilitation. Your profile is recorded; our team will review it and contact you about the next step." },
      fa: { subject: "به IRX خوش آمدید", body: "{{name}} گرامی،\n\nبه IRX خوش آمدید. نمایهٔ شما ثبت شد و تیم ما آن را بررسی می‌کند و برای گام بعدی با شما تماس می‌گیرد." }
    } },
  { id: "irx_introduction", name: "IRX introduction", category: "introduction",
    languages: {
      en: { subject: "Introducing IRX", body: "Dear {{name}},\n\nIRX is an independent international trade facilitation house connecting businesses across borders. We are pleased to introduce our services to {{company}}." },
      fa: { subject: "معرفی IRX", body: "{{name}} گرامی،\n\nIRX یک مجموعهٔ مستقل تسهیل تجارت بین‌الملل است که کسب‌وکارها را در سراسر مرزها پیوند می‌دهد. خوشحالیم که خدمات خود را به {{company}} معرفی کنیم." }
    } },
  { id: "cooperation_invitation", name: "Business cooperation invitation", category: "invitation",
    languages: {
      en: { subject: "Business cooperation invitation", body: "Dear {{name}},\n\nIRX would like to explore business cooperation with {{company}} for {{product}}. Please reply with your interest and the best contact for this matter." },
      fa: { subject: "دعوت به همکاری تجاری", body: "{{name}} گرامی،\n\nIRX مایل است همکاری تجاری با {{company}} را برای {{product}} بررسی کند. لطفاً علاقه‌مندی و بهترین راه تماس را پاسخ دهید." }
    } },
  { id: "additional_information", name: "Request for additional information", category: "follow_up",
    languages: {
      en: { subject: "Additional information requested", body: "Dear {{name}},\n\nTo continue with {{reference}}, we need a little more information about {{product}}. Could you reply with the missing details?" },
      fa: { subject: "درخواست اطلاعات تکمیلی", body: "{{name}} گرامی،\n\nبرای ادامهٔ {{reference}} به اطلاعات بیشتری دربارهٔ {{product}} نیاز داریم. لطفاً جزئیات موردنیاز را پاسخ دهید." }
    } },
  { id: "follow_up", name: "Follow-up", category: "follow_up",
    languages: {
      en: { subject: "Follow-up on {{reference}}", body: "Dear {{name}},\n\nWe are following up on {{reference}}. Please let us know if you need any clarification or would like to proceed." },
      fa: { subject: "پیگیری {{reference}}", body: "{{name}} گرامی،\n\nدر حال پیگیری {{reference}} هستیم. لطفاً اگر توضیح بیشتری لازم دارید یا مایل به ادامه هستید، اطلاع دهید." }
    } },
  { id: "trade_request_response", name: "Response to a trade request", category: "trade",
    languages: {
      en: { subject: "Response to your trade request", body: "Dear {{name}},\n\nThank you for your trade request about {{product}}. We are reviewing it and will respond with the next step shortly." },
      fa: { subject: "پاسخ به درخواست تجاری شما", body: "{{name}} گرامی،\n\nاز درخواست تجاری شما دربارهٔ {{product}} سپاسگزاریم. در حال بررسی آن هستیم و به‌زودی گام بعدی را اعلام می‌کنیم." }
    } },
  { id: "case_status", name: "Case status update", category: "trade",
    languages: {
      en: { subject: "Case status update: {{reference}}", body: "Dear {{name}},\n\nThe current status of {{reference}} is being reviewed. We will write again as soon as there is a confirmed update." },
      fa: { subject: "به‌روزرسانی وضعیت پرونده: {{reference}}", body: "{{name}} گرامی،\n\nوضعیت کنونی {{reference}} در حال بررسی است. به‌محض دریافت تأیید، دوباره اطلاع می‌دهیم." }
    } }
];

let pool = null;
const conversations = new Map();
const templates = new Map();
let loaded = false;

function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }
function text(value, max) { return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 300); }
function has(value, key) { return Boolean(value && Object.prototype.hasOwnProperty.call(value, key)); }
function idOf(prefix) {
  return (prefix || "CNV") + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(3).toString("hex").toUpperCase();
}
function dayOf(value) {
  const raw = text(value, 20);
  if (!raw) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const t = new Date(raw + "T00:00:00Z");
  return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === raw ? raw : "";
}
function knownChannel(value) {
  const key = text(value, 20).toLowerCase();
  return CHANNELS.indexOf(key) === -1 ? "" : key;
}
function knownLanguage(value) {
  const checked = members.cleanLanguage(value);
  return checked.ok ? checked.value : "";
}

/* Provider-independent multilingual architecture. Detection is a local script
   heuristic (marked as a heuristic, never as an external provider result);
   media records keep the original extraction/transcription and any translation
   separately, with their status and confidence. No audio, OCR, vision, meeting
   or translation service is called here. */
const MEDIA_KINDS = ["text", "audio", "voice", "image", "document", "meeting"];
const CONFIDENCE_LEVELS = ["high", "medium", "low", "unverified"];
function detectLanguage(value) {
  const raw = String(value || "").trim();
  if (!raw) return { lang: "", confidence: "unverified" };
  const counts = { fa: 0, ar: 0, he: 0, ru: 0, zh: 0, ja: 0, ko: 0, el: 0, latin: 0 };
  for (const ch of raw) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x0600 && cp <= 0x06FF) {
      if (/[\u067E\u0686\u0698\u06AF\u06A9\u06CC\u06F0-\u06F9]/.test(ch)) counts.fa += 1;
      else counts.ar += 1;
    } else if (cp >= 0x05D0 && cp <= 0x05EA) counts.he += 1;
    else if (cp >= 0x0400 && cp <= 0x04FF) counts.ru += 1;
    else if (cp >= 0x4E00 && cp <= 0x9FFF) counts.zh += 1;
    else if (cp >= 0x3040 && cp <= 0x30FF) counts.ja += 1;
    else if (cp >= 0xAC00 && cp <= 0xD7AF) counts.ko += 1;
    else if (cp >= 0x0370 && cp <= 0x03FF) counts.el += 1;
    else if (/[A-Za-z\u00C0-\u024F]/.test(ch)) counts.latin += 1;
  }
  const ranked = Object.keys(counts).filter(function (k) { return counts[k] > 0; })
    .sort(function (a, b) { return counts[b] - counts[a]; });
  if (!ranked.length) return { lang: "", confidence: "unverified" };
  let top = ranked[0];
  if ((top === "ar" || top === "fa") && counts.fa > 0) top = "fa";
  const total = ranked.reduce(function (s, k) { return s + counts[k]; }, 0);
  const share = counts[top] / total;
  const map = { fa: "fa", ar: "ar", he: "he", ru: "ru", zh: "zh", ja: "ja", ko: "ko", el: "el", latin: "en" };
  let conf = share >= 0.8 ? (top === "ar" || top === "latin" ? "medium" : "high") : (share >= 0.55 ? "medium" : "low");
  if (top === "fa" && counts.fa > 0) conf = counts.fa >= 2 ? "high" : "medium";
  if (top === "ar" && counts.fa > 0) { conf = "low"; }
  return { lang: map[top], confidence: conf };
}
function cleanMedia(value) {
  const list = Array.isArray(value) ? value : (value ? [value] : []);
  const out = [];
  for (const one of list.slice(0, 8)) {
    if (!one || typeof one !== "object") continue;
    const kind = text(one.kind || one.type || "document", 20).toLowerCase();
    if (MEDIA_KINDS.indexOf(kind) === -1) {
      return { ok: false, error: "media kind must be one of: " + MEDIA_KINDS.join(", ") };
    }
    const original = text(one.originalText || one.transcript || one.ocrText || one.extractedText, 8000);
    const sourceLangInput = one.sourceLang || one.language;
    const detected = detectLanguage(original);
    const sourceLang = sourceLangInput ? knownLanguage(sourceLangInput) : detected.lang;
    if (sourceLangInput && !sourceLang) {
      return { ok: false, error: "media source language must be a valid language tag" };
    }
    const trans = cleanTranslations(one.translations);
    if (!trans.ok) return trans;
    const translation = one.translation && typeof one.translation === "object" ? one.translation : null;
    if (translation) {
      const tLang = knownLanguage(translation.lang || translation.language);
      const tText = text(translation.text, 8000);
      if (translation.lang && !tLang) return { ok: false, error: "media translation language must be a valid language tag" };
      if (tLang && tText) {
        trans.translations[tLang] = { text: tText, lang: tLang,
          confidence: CONFIDENCE_LEVELS.indexOf(translation.confidence) !== -1 ? translation.confidence : "unverified",
          uncertain: translation.uncertain === true || translation.confidence === "low" };
      }
    }
    out.push({ id: idOf("MED"), kind: kind, sourceName: text(one.sourceName || one.name || one.fileName, 160),
      mime: text(one.mime, 100), size: Number(one.size) > 0 ? Number(one.size) : null,
      sourceLang: sourceLang || "", languageConfidence: sourceLangInput ? "declared" : detected.confidence,
      originalText: original, status: original ? "provided" : "pending_provider",
      provider: "none", translations: trans.translations,
      note: original ? "content supplied; no external provider called"
        : "awaiting an approved transcription/OCR provider; original content not yet extracted" });
  }
  return { ok: true, media: out };
}

async function attach(connection) {
  pool = connection || null;
  conversations.clear();
  templates.clear();
  loaded = false;
  if (pool) await load();
}

async function load(strict) {
  if (!pool) return { conversations: Array.from(conversations.values()),
    templates: Array.from(templates.values()) };
  if (loaded && !strict) return { conversations: Array.from(conversations.values()),
    templates: Array.from(templates.values()) };
  try {
    const rows = await db.readMeta(pool, PREFIX);
    conversations.clear();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) conversations.set(record.id, record);
      } catch (err) { /* leave a value this file did not write */ }
    });
    const trows = await db.readMeta(pool, TEMPLATE_PREFIX);
    templates.clear();
    trows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) templates.set(record.id, record);
      } catch (err) { /* same */ }
    });
    loaded = true;
  } catch (err) {
    console.error("[irx] the member communication centre could not be read:", err.message);
    if (strict) throw err;
  }
  return { conversations: Array.from(conversations.values()),
    templates: Array.from(templates.values()) };
}

async function saveConversation(record, audit) {
  conversations.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
}

async function saveTemplate(record, audit) {
  templates.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, TEMPLATE_PREFIX + record.id, JSON.stringify(record), audit || []);
}

function recordAction(action, record, extra) {
  return Object.assign({ action: action, recordTable: "conversations",
    recordId: record.id, source: "communication" }, extra || {});
}
function templateAction(action, record, extra) {
  return Object.assign({ action: action, recordTable: "commtemplates",
    recordId: record.id, source: "communication" }, extra || {});
}

function isManager(who) {
  return rbac.allows(who && who.role, "records:all");
}
function canSee(record, who) {
  if (!record || !who || !who.role) return false;
  if (isManager(who)) return true;
  const id = text(who.id, 80);
  if (id && record.memberId && record.memberId === id) return true;
  if (who.partyId && record.partyId && String(who.partyId) === record.partyId) return true;
  if (id && record.assignee && record.assignee.id === id) return true;
  if (id && record.createdBy === id) return true;
  return false;
}
function canManage(record, who) {
  if (!record || !who || !who.role) return false;
  if (isManager(who)) return true;
  const id = text(who.id, 80);
  if (id && record.assignee && record.assignee.id === id) return true;
  return Boolean(id && record.createdBy === id);
}

function cleanFollowUp(value, existing) {
  const old = existing && typeof existing === "object" ? existing : { due: "", note: "", done: false };
  const body = value && typeof value === "object" ? value : {};
  const out = { due: old.due || "", note: old.note || "", done: Boolean(old.done) };
  if (has(body, "due")) {
    const raw = text(body.due, 20);
    if (raw && !dayOf(raw)) return { ok: false, error: "a follow-up due date is YYYY-MM-DD" };
    out.due = raw;
  }
  if (has(body, "note")) out.note = text(body.note, 300);
  if (has(body, "done")) out.done = Boolean(body.done);
  if (has(body, "clear") && body.clear) { out.due = ""; out.note = ""; out.done = false; }
  out.updatedAt = nowMs();
  return { ok: true, followUp: out };
}

function cleanTranslations(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: true, translations: out };
  const keys = Object.keys(value);
  for (const key of keys) {
    const lang = knownLanguage(key);
    if (!lang) return { ok: false, error: "translation language must be a valid language tag such as en, fa or pt-BR" };
    const one = value[key];
    const body = one && typeof one === "object" ? text(one.text || one.body, 8000) : text(one, 8000);
    if (!body) continue;
    const confidence = one && typeof one === "object" && CONFIDENCE_LEVELS.indexOf(one.confidence) !== -1
      ? one.confidence : "unverified";
    out[lang] = { text: body, lang: lang, confidence: confidence,
      uncertain: confidence === "low" || (one && typeof one === "object" && one.uncertain === true) };
  }
  return { ok: true, translations: out };
}

function messageView(one) {
  if (!one) return null;
  return {
    id: one.id, at: Number(one.at) || 0, dir: one.dir || "in",
    lang: one.lang || "", detectedLang: one.detectedLang || "",
    langConfidence: one.langConfidence || "declared", text: one.text || "",
    translations: one.translations && typeof one.translations === "object" ? Object.assign({}, one.translations) : {},
    media: Array.isArray(one.media) ? one.media.map(function (m) { return Object.assign({}, m); }) : [],
    channel: one.channel || "internal", by: one.by || "", byId: one.byId || "",
    visibleToMember: one.visibleToMember !== false,
    delivery: one.delivery || "recorded", status: one.status || "recorded",
    templateId: one.templateId || ""
  };
}

function conversationView(record, who) {
  if (!record) return null;
  const manager = isManager(who);
  const messages = (record.messages || []).map(messageView)
    .filter(function (one) { return manager || one.visibleToMember; });
  const last = messages[0] || null;
  const out = {
    id: record.id, subject: record.subject || "", memberId: record.memberId || "",
    partyId: record.partyId || "", channel: record.channel || "internal",
    status: record.status || "open",
    created: Number(record.created) || 0, updated: Number(record.updated) || 0,
    createdBy: record.createdBy || "", createdById: record.createdById || "",
    messages: messages,
    messageCount: messages.length,
    unanswered: record.status === "open" ||
      Boolean(last && last.dir === "in" && record.status !== "closed" && record.status !== "replied"),
    lastAt: Number(record.updated || (last && last.at) || 0),
    lastDir: last ? last.dir : "",
    links: record.links && typeof record.links === "object" ? Object.assign({}, record.links) : {},
    followUp: record.followUp && typeof record.followUp === "object" ? Object.assign({}, record.followUp) : null
  };
  if (manager) {
    out.assignee = record.assignee && typeof record.assignee === "object"
      ? Object.assign({}, record.assignee) : null;
    out.notes = (record.notes || []).slice(0, KEEP_NOTES).map(function (note) {
      return { id: note.id || "", at: Number(note.at) || 0, by: note.by || "",
        byId: note.byId || "", text: note.text || "", internal: true };
    });
    out.history = (record.history || []).slice(0, KEEP_HISTORY).map(function (one) {
      return Object.assign({}, one);
    });
  }
  return out;
}

function conversationItem(record) {
  const view = conversationView(record, { role: "owner", id: "system" });
  return { kind: "conversation", id: view.id, title: view.subject, channel: view.channel,
    status: view.status, at: view.updated, memberId: view.memberId, partyId: view.partyId,
    assignee: view.assignee ? (view.assignee.name || view.assignee.id || "") : "",
    followUp: view.followUp, unanswered: view.unanswered, ref: view.id };
}

function findAccount(context, id) {
  const list = context && Array.isArray(context.accounts) ? context.accounts : [];
  return list.filter(function (one) { return one && one.id === id; })[0] || null;
}
function findParty(context, id) {
  const list = context && Array.isArray(context.parties) ? context.parties : [];
  return list.filter(function (one) { return one && one.id === id; })[0] || null;
}
function hasTradeRef(context, key, id) {
  const list = context && Array.isArray(context[key]) ? context[key] : [];
  return list.some(function (one) { return one && one.id === id; });
}
function linksOf(body, context) {
  const src = body && body.links && typeof body.links === "object" ? body.links : body;
  const out = {};
  if (has(src, "requestId")) {
    const id = text(src.requestId, 120);
    if (id && context && Array.isArray(context.requests) && !hasTradeRef(context, "requests", id)) {
      return { ok: false, status: 404, error: "unknown case: " + id };
    }
    out.requestId = id;
  }
  if (has(src, "dealId")) {
    const id = text(src.dealId, 120);
    if (id && context && Array.isArray(context.deals) && !hasTradeRef(context, "deals", id)) {
      return { ok: false, status: 404, error: "unknown deal: " + id };
    }
    out.dealId = id;
  }
  if (has(src, "opportunityId")) out.opportunityId = text(src.opportunityId, 120);
  if (has(src, "subjectId")) out.subjectId = text(src.subjectId, 120);
  return { ok: true, links: out };
}
function assigneeOf(value, context, fallback) {
  if (value === null || value === undefined || value === "") return null;
  const wanted = text(value, 120);
  if (!wanted) return null;
  const list = context && Array.isArray(context.accounts) ? context.accounts : [];
  const found = list.filter(function (one) {
    return one && (one.id === wanted || String(one.email || "").toLowerCase() === wanted.toLowerCase() ||
      String(one.name || "").toLowerCase() === wanted.toLowerCase());
  })[0] || null;
  if (found) return { id: found.id, name: found.name || found.id, role: found.role || "" };
  if (fallback) return { id: text(fallback.id, 80), name: text(fallback.name, 120) || text(fallback.id, 80),
    role: text(fallback.role, 20) };
  return { id: wanted, name: wanted, role: "" };
}

async function listConversations(input) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const filters = body.filters && typeof body.filters === "object" ? body.filters : body;
  const q = text(filters.q, 120).toLowerCase();
  const channel = knownChannel(filters.channel);
  const status = text(filters.status, 20).toLowerCase();
  const memberId = text(filters.memberId, 80);
  const partyId = text(filters.partyId, 80);
  const assignee = text(filters.assignee, 80).toLowerCase();
  const followUp = text(filters.followUp, 20).toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const rows = Array.from(conversations.values()).filter(function (record) {
    return canSee(record, who);
  }).filter(function (record) {
    if (memberId && record.memberId !== memberId) return false;
    if (partyId && record.partyId !== partyId) return false;
    if (channel && record.channel !== channel) return false;
    if (status && CONVERSATION_STATUSES.indexOf(status) !== -1 && record.status !== status) return false;
    if (assignee) {
      const owner = record.assignee || {};
      if (String(owner.id || "").toLowerCase() !== assignee &&
          String(owner.name || "").toLowerCase().indexOf(assignee) === -1) return false;
    }
    if (followUp) {
      const f = record.followUp || {};
      if (followUp === "open" && (!f.due && !f.note && !f.done)) return false;
      if (followUp === "pending" && (!f.due && !f.note || f.done)) return false;
      if (followUp === "overdue" && (!f.due || f.done || f.due >= today)) return false;
      if (followUp === "done" && !f.done) return false;
    }
    if (!q) return true;
    const hay = [record.subject, record.id, record.memberId, record.partyId,
      (record.messages || []).map(function (one) { return (one.text || "") + " " + (one.lang || ""); }).join(" "),
      (record.notes || []).map(function (one) { return one.text || ""; }).join(" ")]
      .join(" ").toLowerCase();
    return hay.indexOf(q) !== -1;
  }).sort(function (left, right) {
    return Number(right.updated || 0) - Number(left.updated || 0);
  });
  return { ok: true, storage: mode(), conversations: rows.map(function (record) {
    return conversationView(record, who);
  }) };
}

async function createConversation(input, who, context) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "message:write")) {
    return { ok: false, status: 403, permission: "message:write",
      error: "this role may not open a conversation" };
  }
  const subject = text(body.subject, 160);
  if (subject.length < 2) return { ok: false, status: 400, error: "a conversation needs its subject" };
  let memberId = text(body.memberId, 80);
  let partyId = text(body.partyId, 80);
  if (!memberId && !partyId) {
    return { ok: false, status: 400, error: "name the member or the company of the conversation" };
  }
  let account = null;
  if (memberId) {
    account = findAccount(context, memberId);
    if (!account) return { ok: false, status: 404, error: "unknown member: " + memberId };
    if (account.partyId) {
      if (partyId && partyId !== account.partyId) {
        return { ok: false, status: 400, error: "this member belongs to another company" };
      }
      partyId = account.partyId;
    }
  }
  if (partyId && !findParty(context, partyId)) {
    return { ok: false, status: 404, error: "unknown company: " + partyId };
  }
  if (!isManager(actor)) {
    const ownId = text(actor.id, 80);
    const ownParty = text(actor.partyId, 80);
    if (memberId && memberId !== ownId) {
      return { ok: false, status: 403, permission: "records:own",
        error: "another member's conversation is not yours to open" };
    }
    if (!memberId && partyId && partyId !== ownParty) {
      return { ok: false, status: 403, permission: "records:own",
        error: "another company's conversation is not yours to open" };
    }
    if (!memberId && !ownParty) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this account is not linked to a member or company" };
    }
  }
  const channel = knownChannel(body.channel) || "internal";
  if (text(body.channel, 20) && !knownChannel(body.channel)) {
    return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const linked = linksOf(body, context);
  if (!linked.ok) return linked;
  const follow = cleanFollowUp(body.followUp, null);
  if (!follow.ok) return { ok: false, status: 400, error: follow.error };
  const at = nowMs();
  const assignee = assigneeOf(has(body, "assignee") ? body.assignee : actor.id,
    context, { id: actor.id, name: actor.name || actor.id, role: actor.role });
  const record = {
    id: idOf("CNV"), subject: subject, memberId: memberId, partyId: partyId,
    channel: channel, status: "open", assignee: assignee,
    followUp: follow.followUp, links: linked.links,
    messages: [], notes: [],
    created: at, updated: at,
    createdBy: text(actor.name || actor.id, 80), createdById: text(actor.id, 80),
    history: [{ at: at, by: text(actor.id, 80) || "owner", action: "conversation.create",
      note: "subject: " + subject }]
  };
  const audit = [recordAction("conversation.create", record, {
    after: { subject: subject, memberId: memberId, partyId: partyId, channel: channel },
    note: subject })];
  await saveConversation(record, audit);
  return { ok: true, conversation: conversationView(record, actor),
    storage: mode(), audit: audit,
    delivery: { external: false, note: "conversation recorded; no channel is called" } };
}

async function conversationAction(input, who, context) {
  await load(true);
  const body = input && typeof input === "object" ? input : {};
  const actor = who || {};
  if (!rbac.allows(actor.role, "message:write")) {
    return { ok: false, status: 403, permission: "message:write",
      error: "this role may not change a conversation" };
  }
  const record = conversations.get(text(body.id, 80)) || null;
  if (!record) return { ok: false, status: 404, error: "unknown conversation" };
  if (!canSee(record, actor)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this conversation belongs to another member or company" };
  }
  const action = text(body.action, 20).toLowerCase() || "update";
  const at = nowMs();
  const by = text(actor.name || actor.id, 80) || "member";
  const byId = text(actor.id, 80);
  let audit = [];

  if (action === "update" || action === "followup" || action === "link" || action === "assign") {
    if (!canManage(record, actor)) {
      return { ok: false, status: 403, permission: "records:own",
        error: "only the responsible manager or the creator changes this conversation" };
    }
    if (has(body, "subject")) {
      const subject = text(body.subject, 160);
      if (subject.length < 2) return { ok: false, status: 400, error: "a conversation needs its subject" };
      record.subject = subject;
    }
    if (has(body, "channel")) {
      const channel = knownChannel(body.channel);
      if (!channel) return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
      record.channel = channel;
    }
    if (has(body, "status")) {
      const status = text(body.status, 20).toLowerCase();
      if (CONVERSATION_STATUSES.indexOf(status) === -1) {
        return { ok: false, status: 400,
          error: "the conversation status is one of: " + CONVERSATION_STATUSES.join(", ") };
      }
      record.status = status;
    }
    if (has(body, "assignee")) {
      record.assignee = assigneeOf(body.assignee, context, null);
    }
    if (has(body, "followUp") || action === "followup") {
      const follow = cleanFollowUp(has(body, "followUp") ? body.followUp : body, record.followUp);
      if (!follow.ok) return { ok: false, status: 400, error: follow.error };
      record.followUp = follow.followUp;
    }
    if (has(body, "links") || has(body, "requestId") || has(body, "dealId") || action === "link") {
      const linked = linksOf(body, context);
      if (!linked.ok) return linked;
      record.links = Object.assign({}, record.links || {}, linked.links);
    }
    record.updated = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "conversation." + action,
      note: "status " + record.status });
    if (record.history.length > KEEP_HISTORY) record.history.length = KEEP_HISTORY;
    audit = [recordAction("conversation." + action, record, {
      after: { status: record.status, channel: record.channel }, note: "status " + record.status })];
    await saveConversation(record, audit);
    return { ok: true, conversation: conversationView(record, actor), storage: mode(), audit: audit };
  }

  if (action === "note") {
    if (!canManage(record, actor) || (!isManager(actor) && !rbac.allows(actor.role, "records:write"))) {
      return { ok: false, status: 403, permission: "records:own",
        error: "only the responsible manager or the creator adds an internal note" };
    }
    const note = text(body.note || body.text, 2000);
    if (note.length < 1) return { ok: false, status: 400, error: "an internal note needs its text" };
    record.notes = Array.isArray(record.notes) ? record.notes : [];
    const row = { id: idOf("CNT"), at: at, by: by, byId: byId, text: note, internal: true };
    record.notes.unshift(row);
    if (record.notes.length > KEEP_NOTES) record.notes.length = KEEP_NOTES;
    record.updated = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "conversation.note", note: "internal note added" });
    if (record.history.length > KEEP_HISTORY) record.history.length = KEEP_HISTORY;
    audit = [recordAction("conversation.note", record, { note: "internal note added" })];
    await saveConversation(record, audit);
    return { ok: true, conversation: conversationView(record, actor), note: row,
      storage: mode(), audit: audit };
  }

  if (action === "message") {
    const original = text(body.text, 8000);
    const cleanedMedia = cleanMedia(body.media || body.attachments);
    if (!cleanedMedia.ok) return { ok: false, status: 400, error: cleanedMedia.error };
    if (original.length < 1 && !cleanedMedia.media.length) {
      return { ok: false, status: 400, error: "a message needs its text or an attached media record" };
    }
    const declaredLang = has(body, "lang") || has(body, "language") ? (body.lang || body.language) : "";
    const detected = detectLanguage(original);
    const lang = declaredLang ? knownLanguage(declaredLang) : (detected.lang || "en");
    if (!lang) return { ok: false, status: 400, error: "the language must be a valid language tag such as en, fa or pt-BR" };
    const direction = text(body.dir, 4).toLowerCase() === "out" ||
      (text(body.dir, 4).toLowerCase() !== "in" && actor.id && record.memberId && actor.id !== record.memberId)
      ? "out" : "in";
    const dir = text(body.dir, 4).toLowerCase() === "in" ? "in" :
      (text(body.dir, 4).toLowerCase() === "out" ? "out" : direction);
    const cleanTrans = cleanTranslations(body.translations);
    if (!cleanTrans.ok) return { ok: false, status: 400, error: cleanTrans.error };
    if (body.translation && typeof body.translation === "object" && body.translation.lang && body.translation.text) {
      const tlang = knownLanguage(body.translation.lang);
      if (!tlang) return { ok: false, status: 400, error: "the translation language must be a valid language tag such as en, fa or pt-BR" };
      const tconf = CONFIDENCE_LEVELS.indexOf(body.translation.confidence) !== -1
        ? body.translation.confidence : "unverified";
      cleanTrans.translations[tlang] = { text: text(body.translation.text, 8000), lang: tlang,
        confidence: tconf, uncertain: tconf === "low" || body.translation.uncertain === true };
    }
    const translations = {};
    Object.keys(cleanTrans.translations).forEach(function (key) {
      translations[key] = { text: cleanTrans.translations[key].text, lang: key,
        confidence: cleanTrans.translations[key].confidence || "unverified",
        uncertain: cleanTrans.translations[key].uncertain === true,
        by: by, byId: byId, at: at, edited: true };
    });
    const channel = knownChannel(body.channel) || record.channel || "internal";
    if (text(body.channel, 20) && !knownChannel(body.channel)) {
      return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
    }
    const message = {
      id: idOf("CMG"), at: at, dir: dir, lang: lang, detectedLang: detected.lang || "",
      langConfidence: declaredLang ? "declared" : detected.confidence, text: original,
      translations: translations, media: cleanedMedia.media,
      channel: channel, by: by, byId: byId,
      visibleToMember: body.visibleToMember !== false,
      delivery: "recorded", status: "recorded",
      templateId: text(body.templateId, 80)
    };
    record.messages = Array.isArray(record.messages) ? record.messages : [];
    record.messages.unshift(message);
    if (record.messages.length > KEEP_MESSAGES) record.messages.length = KEEP_MESSAGES;
    if (has(body, "status")) {
      const wanted = text(body.status, 20).toLowerCase();
      if (CONVERSATION_STATUSES.indexOf(wanted) === -1) {
        return { ok: false, status: 400,
          error: "the conversation status is one of: " + CONVERSATION_STATUSES.join(", ") };
      }
      record.status = wanted;
    } else {
      record.status = dir === "out" ? "replied" : "open";
    }
    record.updated = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "conversation.message",
      note: dir + " message recorded (" + lang + ")" });
    if (record.history.length > KEEP_HISTORY) record.history.length = KEEP_HISTORY;
    audit = [recordAction("conversation.message", record, {
      after: { dir: dir, lang: lang, channel: channel },
      note: dir + " message recorded; channel not called" })];
    await saveConversation(record, audit);
    return { ok: true, conversation: conversationView(record, actor), message: messageView(message),
      delivery: { external: false, recorded: true, channel: channel },
      storage: mode(), audit: audit };
  }

  if (action === "translate") {
    const messageId = text(body.messageId || body.message, 80);
    record.messages = Array.isArray(record.messages) ? record.messages : [];
    const message = record.messages.filter(function (one) { return one.id === messageId; })[0];
    if (!message) return { ok: false, status: 404, error: "unknown message: " + messageId };
    const target = knownLanguage(body.targetLang || body.target || body.lang);
    if (!target) return { ok: false, status: 400, error: "the target language must be a valid language tag such as en, fa or pt-BR" };
    const translated = text(body.text, 8000);
    if (translated.length < 1) return { ok: false, status: 400, error: "a translation needs its text" };
    const tconfidence = CONFIDENCE_LEVELS.indexOf(body.confidence) !== -1 ? body.confidence : "unverified";
    message.translations = message.translations && typeof message.translations === "object" ? message.translations : {};
    message.translations[target] = { text: translated, lang: target, by: by, byId: byId,
      at: at, edited: true, confidence: tconfidence,
      uncertain: tconfidence === "low" || body.uncertain === true };
    record.updated = at;
    record.history = Array.isArray(record.history) ? record.history : [];
    record.history.unshift({ at: at, by: by, action: "conversation.translation",
      note: "translation " + (message.lang || "?") + " -> " + target });
    if (record.history.length > KEEP_HISTORY) record.history.length = KEEP_HISTORY;
    audit = [recordAction("conversation.translation", record, {
      after: { messageId: messageId, target: target }, note: "manual translation saved" })];
    await saveConversation(record, audit);
    return { ok: true, conversation: conversationView(record, actor),
      message: messageView(message),
      translation: { automatic: false, provider: "manual", originalPreserved: true,
        originalLang: message.lang || "", targetLang: target },
      storage: mode(), audit: audit };
  }

  return { ok: false, status: 400,
    error: "action must be create, update, message, note, translate, followup, assign or link" };
}

function templateView(record) {
  const languages = {};
  const names = LANGUAGE_SET.slice();
  const stored = record.languages && typeof record.languages === "object" ? record.languages : {};
  Object.keys(stored).forEach(function (lang) {
    if (names.indexOf(lang) === -1) names.push(lang);
  });
  names.forEach(function (lang) {
    const body = stored[lang] ? stored[lang] : {};
    languages[lang] = { subject: body.subject || "", body: body.body || "" };
  });
  return { id: record.id, name: record.name || record.id, category: record.category || "general",
    builtIn: Boolean(record.builtIn), languages: languages,
    updated: Number(record.updated) || 0, updatedBy: record.updatedBy || "" };
}

function effectiveTemplates() {
  const out = [];
  const seen = {};
  DEFAULT_TEMPLATES.forEach(function (one) {
    const stored = templates.get(one.id);
    const record = stored ? Object.assign({}, one, stored, { builtIn: true }) : Object.assign({ builtIn: true }, one);
    out.push(record);
    seen[one.id] = true;
  });
  Array.from(templates.values()).forEach(function (one) {
    if (!seen[one.id]) out.push(Object.assign({ builtIn: false }, one));
  });
  out.sort(function (left, right) { return String(left.id).localeCompare(String(right.id)); });
  return out;
}

async function listTemplates() {
  await load();
  return { ok: true, storage: mode(), languages: LANGUAGE_SET.slice(),
    anyValidLanguage: true,
    placeholders: members.PLACEHOLDER_FIELDS.slice(),
    templates: effectiveTemplates().map(templateView),
    translation: { automatic: false, provider: "manual" } };
}

function validPlaceholders(value) {
  const names = [];
  const re = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
  let hit = re.exec(String(value || ""));
  while (hit) {
    if (names.indexOf(hit[1]) === -1) names.push(hit[1]);
    hit = re.exec(String(value || ""));
  }
  const bad = names.filter(function (name) { return members.PLACEHOLDER_FIELDS.indexOf(name) === -1; });
  return { ok: bad.length === 0, names: names, bad: bad };
}

async function saveTemplateAction(input, who) {
  await load(true);
  const actor = who || {};
  if (!rbac.allows(actor.role, "message:write")) {
    return { ok: false, status: 403, permission: "message:write",
      error: "this role may not change a message template" };
  }
  if (!rbac.allows(actor.role, "records:all") && actor.role !== "sales") {
    return { ok: false, status: 403, permission: "records:write",
      error: "only the owner, manager, trade or sales desk edits templates" };
  }
  const body = input && typeof input === "object" ? input : {};
  const rawId = text(body.id, 60).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const id = rawId || idOf("tpl").toLowerCase();
  const existing = templates.get(id) || null;
  const defaultOne = DEFAULT_TEMPLATES.filter(function (one) { return one.id === id; })[0] || null;
  const name = text(body.name, 120) || (existing && existing.name) || (defaultOne && defaultOne.name) || id;
  const category = text(body.category, 40) || (existing && existing.category) ||
    (defaultOne && defaultOne.category) || "general";
  const source = body.languages && typeof body.languages === "object" && !Array.isArray(body.languages)
    ? body.languages : body;
  const explicit = body.languages && typeof body.languages === "object" && !Array.isArray(body.languages)
    ? body.languages : null;
  const base = existing ? existing.languages || {} : (defaultOne ? defaultOne.languages || {} : {});
  const keys = LANGUAGE_SET.slice();
  Object.keys(base).forEach(function (key) {
    const lang = knownLanguage(key);
    if (!lang) return;
    if (keys.indexOf(lang) === -1) keys.push(lang);
  });
  if (explicit) {
    Object.keys(explicit).forEach(function (raw) {
      const lang = knownLanguage(raw);
      if (!lang) return;
      if (keys.indexOf(lang) === -1) keys.push(lang);
    });
    const badLang = Object.keys(explicit).filter(function (raw) { return !knownLanguage(raw); });
    if (badLang.length) {
      return { ok: false, status: 400,
        error: "language must be a valid language tag such as en, fa or pt-BR (bad: " +
          badLang.slice(0, 5).join(", ") + ")" };
    }
  }
  const langs = {};
  keys.forEach(function (lang) {
    const old = base[lang] && typeof base[lang] === "object" ? base[lang] : { subject: "", body: "" };
    const incoming = source && source[lang] && typeof source[lang] === "object" ? source[lang] : null;
    const subject = incoming && has(incoming, "subject") ? text(incoming.subject, 180) : text(old.subject, 180);
    const content = incoming && has(incoming, "body") ? text(incoming.body, 8000) : text(old.body, 8000);
    langs[lang] = { subject: subject, body: content };
  });
  for (const lang of Object.keys(langs)) {
    const one = langs[lang];
    const a = validPlaceholders(one.subject);
    const b = validPlaceholders(one.body);
    if (!a.ok || !b.ok) {
      return { ok: false, status: 400,
        error: "placeholders allowed: " + members.PLACEHOLDER_FIELDS.join(", ") +
          " (unknown: " + (a.bad.concat(b.bad).join(", ")) + ")" };
    }
  }
  const hasContent = Object.keys(langs).some(function (lang) {
    return Boolean((langs[lang].subject || "").trim() || (langs[lang].body || "").trim());
  });
  if (!hasContent) return { ok: false, status: 400, error: "a template needs content in at least one language" };
  const at = nowMs();
  const record = {
    id: id, name: name, category: category, languages: langs,
    updated: at, updatedBy: text(actor.id || actor.name, 80),
    history: (existing && Array.isArray(existing.history) ? existing.history : []).slice(0, 50)
  };
  record.history.unshift({ at: at, by: record.updatedBy, action: "template.save" });
  const audit = [templateAction(existing ? "template.update" : "template.create", record,
    { after: { name: name, category: category }, note: name })];
  await saveTemplate(record, audit);
  return { ok: true, template: templateView(Object.assign({ builtIn: Boolean(defaultOne) }, record)),
    storage: mode(), audit: audit };
}

function renderTemplate(input) {
  const body = input && typeof input === "object" ? input : {};
  const id = text(body.id, 60).toLowerCase();
  const list = effectiveTemplates();
  const record = list.filter(function (one) { return one.id === id; })[0];
  if (!record) return { ok: false, status: 404, error: "unknown template: " + id };
  const lang = knownLanguage(body.lang || body.language) || "en";
  const content = record.languages && record.languages[lang] ? record.languages[lang] : { subject: "", body: "" };
  const values = body.values && typeof body.values === "object" ? body.values : {};
  function fill(value) {
    return String(value || "").replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, function (whole, key) {
      if (members.PLACEHOLDER_FIELDS.indexOf(key) === -1) return whole;
      return text(values[key], 500);
    });
  }
  const available = LANGUAGE_SET.slice();
  Object.keys(record.languages || {}).forEach(function (one) {
    if (available.indexOf(one) === -1) available.push(one);
  });
  return { ok: true, id: record.id, lang: lang,
    subject: fill(content.subject), body: fill(content.body),
    availableLanguages: available, anyValidLanguage: true,
    translation: { automatic: false, provider: "manual", originalPreserved: true } };
}

function channelStatus() {
  const env = process.env || {};
  const configured = {
    internal: true,
    email: Boolean(String(env.SMTP_URL || "").trim()),
    whatsapp: Boolean(String(env.WHATSAPP_TOKEN || "").trim() && String(env.WHATSAPP_PHONE_ID || "").trim()),
    telegram: Boolean(String(env.TELEGRAM_BOT_TOKEN || "").trim()),
    instagram: Boolean(String(env.INSTAGRAM_TOKEN || "").trim())
  };
  const implemented = { internal: true, email: false, whatsapp: false, telegram: true, instagram: false };
  const rows = CHANNELS.map(function (id) {
    const isConfigured = Boolean(configured[id]);
    const isImplemented = Boolean(implemented[id]);
    const connected = id === "internal" ? true : false;
    const verified = id === "internal" ? true : false;
    const disabled = id === "internal" ? false : !isConfigured;
    const state = disabled ? "disabled" : (verified ? "operationally_verified" :
      (connected ? "connected" : (isConfigured ? "configured" : "implemented")));
    return { id: id, implemented: isImplemented, configured: isConfigured,
      connected: connected, operationallyVerified: verified, disabled: disabled, state: state,
      note: id === "internal"
        ? "in-app conversation records; stored and tested in CI, no external delivery"
        : (isImplemented
          ? (isConfigured ? "sender exists and its key is configured; no external delivery was verified in this process"
            : "sender exists; no key is configured, so nothing is sent")
          : "outbox channel reserved; no sender is implemented, so nothing is sent") };
  });
  return { ok: true, channels: rows,
    futureChannels: ["any channel added to server/outbox.js after owner approval"],
    translation: { automatic: false, provider: "manual", languages: LANGUAGE_SET.slice(),
      anyValidLanguage: true,
      note: "original text is always preserved; translations are stored only when a manager supplies them" } };
}

function translationInfo() {
  return { automatic: false, provider: "manual", languages: LANGUAGE_SET.slice(),
    anyValidLanguage: true,
    note: "provider-independent boundary; no external or paid translation service is called" };
}

function forget() {
  conversations.clear();
  templates.clear();
  loaded = false;
}

module.exports = {
  PREFIX: PREFIX, TEMPLATE_PREFIX: TEMPLATE_PREFIX,
  CHANNELS: CHANNELS, CONVERSATION_STATUSES: CONVERSATION_STATUSES,
  LANGUAGES: LANGUAGE_SET,
  attach: attach, load: load, mode: mode, forget: forget,
  listConversations: listConversations, createConversation: createConversation,
  conversationAction: conversationAction, conversationView: conversationView,
  conversationItem: conversationItem,
  listTemplates: listTemplates, saveTemplate: saveTemplateAction,
  renderTemplate: renderTemplate,
  channelStatus: channelStatus, translationInfo: translationInfo
};
