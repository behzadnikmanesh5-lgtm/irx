/* IRX — meetings: the online meeting room of a case or a deal, its schedule in
   each participant's own time zone, the invitations and answers, the minutes,
   and a free phrase glossary as the translation substitute.

   Where it lives: one JSON record per meeting in the `meta` table under
   `irx:meet:<id>`, written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a meeting belongs to the company and to a case or a deal; it names no private
     contact detail of anybody — only a display name, a role in the meeting and a
     time zone;
   - at least ten participants are supported (up to 50); each invitation has its
     own answer (invited / accepted / declined) and a reminder stamp;
   - the company roles that read every row read and manage every meeting; any
     other account reads, joins, leaves and answers ONLY a meeting its own account
     id is a participant of, and a direct id of another meeting is refused;
   - joining, leaving, the answer, the minutes and the cancel are recorded with
     their time and the person; a cancelled meeting takes no join and no minutes;
   - a proposed slot is one where each participant's own local hour is inside the
     agreed window and, once a meeting or its people are named, it is clear of
     their other active meetings in the company; the local time is computed with
     the built-in time zone data and nothing is fetched;
   - moving a meeting to a new time is refused when it overlaps another active
     meeting of the same participants, with that meeting named and the next free
     slots offered; creating a meeting never fails for an overlap — it reports
     the overlapping meetings and the free slots beside the new meeting;
   - a meeting keeps the documents of its record (minutes, agenda, decision or
     attachment, as text): only the company roles that write add or remove one,
     and the documents are read only through the meeting, which only the company
     readers and its own participants may see;
   - translation is a free phrase glossary (fa/en) with its limits said plainly:
     it is a substitute for live interpretation, never claimed as a full
     automatic translation and it calls no paid service. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:meet:";
/* The states a meeting stands in: scheduled, waiting for the owner's approval,
   held, and cancelled. A waiting meeting is not a state of its own kind — it is a
   scheduled meeting that nobody may act on yet. */
const STATUSES = ["scheduled", "awaiting_owner", "held", "cancelled"];
const INVITE = ["invited", "accepted", "declined"];
const MANDATORY_SUPPORTED = 10;
const MAX_PARTICIPANTS = 50;
const LANG = ["fa", "en"];
const DOC_KINDS = ["minutes", "agenda", "decision", "attachment"];
const MAX_DOCS = 20;
const GLOSSARY = [
  ["hello", "سلام"], ["welcome", "خوش آمدید"], ["thank you", "متشکرم"],
  ["price", "قیمت"], ["quantity", "مقدار"], ["delivery", "تحویل"],
  ["payment", "پرداخت"], ["contract", "قرارداد"], ["invoice", "صورتحساب"],
  ["shipment", "محموله"], ["port", "بندر"], ["inspection", "بازرسی"],
  ["certificate", "گواهی"], ["quality", "کیفیت"], ["packing", "بسته‌بندی"],
  ["discount", "تخفیف"], ["agreement", "توافق"], ["meeting", "جلسه"],
  ["next week", "هفتهٔ آینده"], ["tomorrow", "فردا"], ["today", "امروز"],
  ["incoterm", "اینکوترم"], ["freight", "کرایهٔ حمل"], ["customs", "گمرک"],
  ["sample", "نمونه"]
];

let pool = null;
const meetings = new Map();

function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }
function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}
function idOf() {
  return "MTG-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) { pool = connection || null; meetings.clear(); }

async function load(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return meetings.has(key) ? (meetings.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) meetings.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the meeting could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(meetings.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { meetings.set(record.id, record); out.push(record); }
      } catch (err) { /* not one of ours */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the meetings could not be read:", err.message);
    return Array.from(meetings.values());
  }
}

async function save(record, audit) {
  meetings.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "meetings",
    recordId: record.id, source: "meeting" }, extra || {});
}

function view(record) {
  if (!record) return null;
  var live = (record.participants || []);
  return { id: record.id, title: record.title, dealId: record.dealId || "",
    requestId: record.requestId || "", startsAt: record.startsAt, durationMin: record.durationMin,
    timezone: record.timezone, status: record.status, agenda: record.agenda || "",
    minutes: record.minutes || "",
    docs: (record.docs || []).map(function (one) { return Object.assign({}, one); }),
    sourceLang: record.sourceLang || "en",
    targetLang: record.targetLang || "fa", createdBy: record.createdBy, created: record.created,
    updated: record.updated, cancelledReason: record.cancelledReason || "",
    /* A sensitive meeting is not a meeting until the owner has opened it: it is
       created waiting, and the answer says whose decision it is. */
    sensitive: Boolean(record.sensitive),
    awaitingOwner: record.status === "awaiting_owner",
    approval: record.approval && record.approval.at ? {
      by: record.approval.by, at: record.approval.at, note: record.approval.note || ""
    } : null,
    counts: { total: live.length, accepted: live.filter(function (one) { return one.invite === "accepted"; }).length,
      declined: live.filter(function (one) { return one.invite === "declined"; }).length },
    participants: live.map(function (one) {
      return { id: one.id, name: one.name, role: one.role, tz: one.tz,
        accountId: one.accountId || "", invite: one.invite, remindedAt: one.remindedAt || 0,
        joinedAt: one.joinedAt || 0, leftAt: one.leftAt || 0,
        localTime: localOf(record.startsAt, one.tz) };
    }),
    history: (record.history || []).slice(0, 30) };
}

function tzValid(tz) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: String(tz || "") }); return true; }
  catch (err) { return false; }
}

function localParts(at, tz) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit",
      minute: "2-digit", hour12: false }).formatToParts(new Date(Number(at) || 0));
    const map = {};
    parts.forEach(function (one) { map[one.type] = one.value; });
    return map;
  } catch (err) { return {}; }
}

function localOf(at, tz) {
  const p = localParts(at, tz);
  return p.year ? p.year + "-" + p.month + "-" + p.day + " " + p.hour + ":" + p.minute : "";
}

function localHour(at, tz) {
  const p = localParts(at, tz);
  return p.hour ? Number(p.hour) : null;
}

/* The span and the people of a meeting, for the calendar checks: two meetings
   clash when their spans overlap and at least one participant is the same.
   A person is the account id when one is named: two accounts with the same
   display name are two people, a name never links to an account, and a name
   without an account identifies only against another row without one. */
function spanOf(record) {
  const start = Number(record && record.startsAt) || 0;
  const minutes = Math.min(Math.max(Math.round(Number(record && record.durationMin) || 60), 15), 480);
  return { start: start, end: start + minutes * 60000 };
}

function samePerson(left, right) {
  const la = left && left.accountId ? String(left.accountId) : "";
  const ra = right && right.accountId ? String(right.accountId) : "";
  if (la || ra) return Boolean(la && ra && la === ra);
  const ln = String(left && left.name || "").trim().toLowerCase();
  const rn = String(right && right.name || "").trim().toLowerCase();
  return Boolean(ln && ln === rn);
}

function sharedPeople(left, right) {
  const mine = Array.isArray(left) ? left : ((left && left.participants) || []);
  const theirs = Array.isArray(right) ? right : ((right && right.participants) || []);
  return mine.some(function (a) {
    return theirs.some(function (b) { return samePerson(a, b); });
  });
}

function overlaps(left, right) {
  const x = spanOf(left);
  const y = spanOf(right);
  return Boolean(x.start) && Boolean(y.start) && x.start < y.end && y.start < x.end;
}

/* The busy spans of the people named, taken from the company's other meetings
   that are not cancelled; the meeting being moved or suggested is left out. */
function calendarBusy(people, rows, skipId) {
  const mine = Array.isArray(people) ? people : ((people && people.participants) || []);
  const out = [];
  (rows || []).forEach(function (one) {
    if (!one || one.status === "cancelled" || one.id === skipId) return;
    if (!sharedPeople(mine, one)) return;
    const span = spanOf(one);
    if (span.start && span.end > span.start) out.push(span);
  });
  return out;
}

function brief(record) {
  return { id: record.id, title: record.title, startsAt: record.startsAt,
    durationMin: record.durationMin, status: record.status };
}

/* A window of proposed slots over the next `days` days: every hour whose local
   time for EVERY time zone given falls inside 08:00–19:00 and whose whole span
   (the meeting's duration) is clear of the busy spans given. Returns the
   earliest slots first, with each zone's own local time beside the UTC slot. */
function propose(input) {
  const body = input && typeof input === "object" ? input : {};
  const zones = (Array.isArray(body.zones) ? body.zones : []).map(function (one) {
    return tzValid(one) ? String(one) : "";
  }).filter(Boolean);
  const list = zones.length ? zones : ["UTC"];
  const from = Number(body.from) || nowMs();
  const days = Math.min(Math.max(Math.round(Number(body.days) || 3), 1), 14);
  const durationMin = Math.min(Math.max(Math.round(Number(body.durationMin) || 60), 15), 480);
  const busy = (Array.isArray(body.busy) ? body.busy : []).map(function (one) {
    const start = Number(one && (one.start !== undefined ? one.start : one.startsAt)) || 0;
    const end = Number(one && one.end) ||
      (start + Math.min(Math.max(Math.round(Number(one && one.durationMin) || durationMin), 15), 480) * 60000);
    return start && end > start ? { start: start, end: end } : null;
  }).filter(Boolean);
  const slots = [];
  const start = new Date(from);
  start.setUTCMinutes(0, 0, 0);
  const first = start.getTime() + 3600 * 1000;
  for (let h = 0; h < days * 24 && slots.length < 8; h += 1) {
    const at = first + h * 3600 * 1000;
    const fits = list.every(function (tz) {
      const hour = localHour(at, tz);
      return hour !== null && hour >= 8 && hour < 19;
    });
    if (!fits) continue;
    const end = at + durationMin * 60000;
    if (busy.some(function (one) { return at < one.end && one.start < end; })) continue;
    const locals = {};
    list.forEach(function (tz) { locals[tz] = localOf(at, tz); });
    slots.push({ at: at, end: end, iso: new Date(at).toISOString(), locals: locals });
  }
  return { ok: true, zones: list, durationMin: durationMin, busy: busy.length, slots: slots,
    note: slots.length ? "slots inside 08:00–19:00 local for every participant, clear of their other meetings"
      : "no hour in the range fits every time zone and the busy times: widen the days or the meeting is split" };
}

/* Calendar-aware suggestions: the caller names a meeting (its people and their
   zones, and the other meetings they attend) or people and zones directly; the
   proposed slots are clear of every active meeting those people already have. */
async function suggest(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const rows = await every();
  const target = body.id ? await load(body.id) : null;
  if (body.id && !target) return { ok: false, status: 404, error: "unknown meeting" };
  if (target && body.who && !maySee(who, target)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this meeting is not available to this account" };
  }
  let chosen = target ? (target.participants || []) : [];
  if (!target && Array.isArray(body.participants)) {
    chosen = body.participants.map(function (one) {
      const row = one && typeof one === "object" ? one : {};
      return { name: text(row.name, 80), tz: text(row.tz, 60) || "UTC",
        accountId: text(row.accountId, 80) };
    }).filter(function (one) { return one.name || one.accountId; });
  }
  const asked = (Array.isArray(body.zones) ? body.zones : []).map(function (one) {
    return tzValid(one) ? String(one) : "";
  }).filter(Boolean);
  const zones = asked.length ? asked
    : chosen.map(function (one) { return one && one.tz; }).filter(tzValid);
  const busy = chosen.length ? calendarBusy(chosen, rows, target ? target.id : "") : [];
  const made = propose({ zones: zones.length ? zones : ["UTC"], from: body.from,
    days: body.days, durationMin: body.durationMin, busy: busy });
  return Object.assign({}, made, { meetingId: target ? target.id : "",
    people: chosen.length, busy: busy.length });
}

/* The free translation substitute: a phrase glossary and a word-by-word fallback,
   with its limits said plainly. No paid service, no model call, no key. */
function translate(input) {
  const body = input && typeof input === "object" ? input : {};
  const from = text(body.from, 5).toLowerCase() || "en";
  const to = text(body.to, 5).toLowerCase() || "fa";
  const line = text(body.text, 2000);
  if (LANG.indexOf(from) === -1 || LANG.indexOf(to) === -1) {
    return { ok: false, error: "the languages are fa and en" };
  }
  if (from === to) return { ok: true, from: from, to: to, text: line,
    method: "glossary", terms: 0,
    note: "the same language: the text is returned as it is" };
  let out = line;
  let terms = 0;
  GLOSSARY.forEach(function (pair) {
    const en = pair[0];
    const fa = pair[1];
    const src = from === "en" ? en : fa;
    const dst = from === "en" ? fa : en;
    const re = new RegExp("(^|\\s)" + src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|\\s|[.,!?;:])", "gi");
    out = out.replace(re, function (match, lead) { terms += 1; return lead + dst; });
  });
  return { ok: true, from: from, to: to, text: out, method: "glossary", terms: terms,
    note: "a free phrase glossary substituted " + terms +
      " known term(s); it is not a full automatic translation and it uses no paid service" };
}

function companyReader(who) {
  return rbac.allows(who && who.role, "records:all");
}

/* May this caller read this meeting? The company roles read every meeting; any
   other account reads a meeting only when its own account id is a participant of
   it. A direct id never widens that. */
function maySee(who, record) {
  if (companyReader(who)) return true;
  if (!who || !who.id) return false;
  return (record.participants || []).some(function (one) {
    return one && one.accountId && one.accountId === who.id;
  });
}

async function list(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  await load(body.id);
  const all = await every();
  const rows = all.filter(function (record) { return maySee(who, record); })
    .sort(function (left, right) { return Number(left.startsAt || 0) - Number(right.startsAt || 0); });
  return { ok: true, storage: mode(), meetings: rows.slice(0, 200).map(view),
    mandatorySupported: MANDATORY_SUPPORTED, maxParticipants: MAX_PARTICIPANTS };
}

async function read(input) {
  const body = input && typeof input === "object" ? input : {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown meeting" };
  if (!maySee(body.who || {}, record)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this meeting is not available to this account" };
  }
  return { ok: true, meeting: view(record), storage: mode() };
}

/* Creating, inviting and managing a meeting is the company's act (records:write):
   the owner, the manager, trade, sales and finance. It stays in the same audit
   trail as every other record. */
async function create(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  if (!rbac.allows(who.role, "records:write")) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not create a meeting" };
  }
  const title = text(body.title, 160);
  if (title.length < 2) return { ok: false, error: "a meeting needs its title" };
  /* A role without records:all links a meeting to a case or a deal of its own
     only: another account's case or deal is refused before the room is made. */
  const linkCase = text(body.requestId, 80);
  const linkDeal = text(body.dealId, 80);
  if (!rbac.allows(who.role, "records:all") && (linkCase || linkDeal)) {
    const own = String(who.id || "");
    if (linkCase) {
      const cases = Array.isArray(body.cases) ? body.cases : [];
      const found = cases.filter(function (one) {
        return one && one.id === linkCase;
      })[0];
      if (!found || !own || String(found.ownerId || "") !== own) {
        return { ok: false, status: 403, permission: "records:own",
          error: "this case belongs to another account" };
      }
    }
    if (linkDeal) {
      const deals = Array.isArray(body.deals) ? body.deals : [];
      const found = deals.filter(function (one) {
        return one && one.id === linkDeal;
      })[0];
      if (!found || !own || String(found.ownerId || "") !== own) {
        return { ok: false, status: 403, permission: "records:own",
          error: "this deal belongs to another account" };
      }
    }
  }
  const startsAt = Number(body.startsAt) || 0;
  if (!startsAt) return { ok: false, error: "a meeting needs its time (startsAt, ms)" };
  const tz = text(body.timezone, 60) || "UTC";
  if (!tzValid(tz)) return { ok: false, error: "the time zone is not a known IANA name: " + tz };
  const durationMin = Math.min(Math.max(Math.round(Number(body.durationMin) || 60), 15), 480);
  const sourceLang = LANG.indexOf(text(body.sourceLang, 5).toLowerCase()) !== -1
    ? text(body.sourceLang, 5).toLowerCase() : "en";
  const targetLang = LANG.indexOf(text(body.targetLang, 5).toLowerCase()) !== -1
    ? text(body.targetLang, 5).toLowerCase() : "fa";
  const people = Array.isArray(body.participants) ? body.participants.slice(0, MAX_PARTICIPANTS) : [];
  const at = nowMs();
  const by = text(body.by, 80) || text(who.id, 80) || "owner";
  const participants = [{ id: "P-1", name: by, role: "organizer", tz: tz,
    accountId: String(who.id || ""), invite: "accepted", remindedAt: 0,
    joinedAt: 0, leftAt: 0 }];
  for (const one of people) {
    if (participants.length >= MAX_PARTICIPANTS) break;
    const row = one && typeof one === "object" ? one : {};
    const name = text(row.name, 80);
    if (!name) continue;
    const zone = text(row.tz, 60) || "UTC";
    const index = participants.length + 1;
    participants.push({ id: "P-" + index, name: name,
      role: text(row.role, 20) || "attendee", tz: tzValid(zone) ? zone : "UTC",
      accountId: text(row.accountId, 80), invite: "invited", remindedAt: 0,
      joinedAt: 0, leftAt: 0 });
  }
  const record = { id: idOf(), title: title, dealId: linkDeal,
    requestId: linkCase, startsAt: startsAt, durationMin: durationMin,
    timezone: tz, status: "scheduled", agenda: text(body.agenda, 1000), minutes: "",
    docs: [],
    sourceLang: sourceLang, targetLang: targetLang, participants: participants,
    createdBy: by, created: at, updated: at, cancelledReason: "",
    /* A meeting anyone may join is scheduled at once. A sensitive one — a
       negotiation, a dispute, a price — is created waiting: it is not opened,
       no reminder goes out and nobody is asked to join until the owner has
       approved it. `sensitiveReason` is the caller's own line, never invented. */
    sensitive: Boolean(body.sensitive),
    approval: null,
    sensitiveReason: Boolean(body.sensitive) ? text(body.sensitiveReason, 200) : "",
    history: [{ at: at, by: by, what: "created", note: title }] };
  if (record.sensitive) {
    record.status = "awaiting_owner";
    record.history.unshift({ at: at, by: by, what: "awaiting_owner",
      note: record.sensitiveReason || "a sensitive meeting waits for the owner" });
  }
  /* Creating a meeting never fails because its people have another one at that
     time: the overlapping meetings and the next free slots are reported beside
     it, so the caller can move it. */
  const existing = await every();
  const busy = participants.length ? calendarBusy(participants, existing, "") : [];
  const conflicts = existing.filter(function (one) {
    return one && one.status !== "cancelled" && overlaps(record, one) &&
      sharedPeople(record, one);
  }).map(brief);
  const fitting = propose({ zones: participants.map(function (one) { return one.tz; }),
    from: startsAt, days: 7, durationMin: durationMin, busy: busy });
  const audit = [entry("meeting.create", record, { requestId: record.requestId,
    after: { title: title, dealId: record.dealId, startsAt: startsAt,
      participants: participants.length, timezone: tz,
      sensitive: record.sensitive, status: record.status }, note: title })];
  await save(record, audit);
  return { ok: true, meeting: view(record), conflicts: conflicts,
    alternatives: fitting.slots.slice(0, 3), storage: mode(), audit: audit };
}

async function act(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const record = await load(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown meeting" };
  const by = text(body.by, 80) || text(who.id, 80) || "owner";
  /* A role that reads every row acts on every meeting; any other company role
     acts on a meeting it is a participant of (its own account id on the row)
     and no other, so a direct id never widens it. A participant that is not the
     company's staff still answers and joins its own invitation only. */
  const company = companyReader(who);
  const staff = rbac.allows(who.role, "records:write");
  const mine = (record.participants || []).filter(function (one) {
    return one && who.id && one.accountId === who.id;
  })[0] || null;
  if (!company && !mine) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this meeting is not available to this account" };
  }
  /* The meeting's own company account manages it — invites, reminds, moves it,
     keeps its minutes and cancels it; another account's meeting is refused. */
  const own = company || (staff && Boolean(mine));
  const action = text(body.action, 30) || text(body.what, 30);
  const at = nowMs();

  /* A sensitive meeting waits for the owner. Until it is approved it takes no
     invitation, no reminder, no answer and no minutes: the only act it accepts is
     the owner opening it (or the company cancelling it). */
  const waiting = record.status === "awaiting_owner";
  if (waiting && action !== "approve" && action !== "cancel") {
    return { ok: false, status: 409, awaitingOwner: true,
      error: "this meeting is sensitive and waits for the owner's approval before " +
        "any invitation, reminder or answer" };
  }

  if (action === "approve") {
    /* The owner's own act, by role and nothing else: the manager, the trade desk
       and the finance role may run the company, and none of them opens a meeting
       the owner set aside. An approval that already happened is refused rather
       than written twice, so the record keeps who opened it, and when. */
    if (String(who.role || "") !== "owner") {
      return { ok: false, status: 403, permission: "records:all",
        error: "a sensitive meeting is opened by the owner" };
    }
    if (!record.sensitive) {
      return { ok: false, status: 400, error: "this meeting is not sensitive: it needs no approval" };
    }
    if (!waiting) {
      return { ok: false, status: 409, duplicate: true,
        error: "this meeting is already " + record.status };
    }
    const note = text(body.note || body.reason, 200);
    record.status = "scheduled";
    record.approval = { by: by, at: at, note: note };
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "approved", note: note || "opened by the owner" });
    const audit = [entry("meeting.approve", record, { after: { status: "scheduled" },
      note: note || "a sensitive meeting was opened by the owner" })];
    await save(record, audit);
    return { ok: true, meeting: view(record), audit: audit };
  }

  if (action === "invite") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company adds an invitation" };
    if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
    const rows = Array.isArray(body.participants) ? body.participants : [];
    let added = 0;
    for (const one of rows) {
      if (record.participants.length >= MAX_PARTICIPANTS) break;
      const row = one && typeof one === "object" ? one : {};
      const name = text(row.name, 80);
      if (!name) continue;
      if (record.participants.some(function (p) { return p.name === name; })) continue;
      const zone = text(row.tz, 60) || "UTC";
      record.participants.push({ id: "P-" + (record.participants.length + 1), name: name,
        role: text(row.role, 20) || "attendee", tz: tzValid(zone) ? zone : "UTC",
        accountId: text(row.accountId, 80), invite: "invited", remindedAt: 0,
        joinedAt: 0, leftAt: 0 });
      added += 1;
    }
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "invited", note: added + " added" });
    const audit = [entry("meeting.invite", record, { after: { added: added }, note: by })];
    await save(record, audit);
    return { ok: true, meeting: view(record), added: added, audit: audit };
  }
  if (action === "remind") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company sends a reminder" };
    let count = 0;
    record.participants.forEach(function (one) {
      if (one.invite === "invited" && !one.remindedAt) { one.remindedAt = at; count += 1; }
    });
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "reminded", note: count + " invited" });
    const audit = [entry("meeting.remind", record, { after: { reminded: count }, note: by })];
    await save(record, audit);
    return { ok: true, meeting: view(record), reminded: count, audit: audit };
  }
  if (action === "respond") {
    if (!mine) return { ok: false, status: 403, permission: "records:own",
      error: "only an invited participant answers for itself" };
    const answer = text(body.invite, 20);
    if (INVITE.indexOf(answer) === -1 || answer === "invited") {
      return { ok: false, error: "an answer is accepted or declined" };
    }
    mine.invite = answer;
    record.updated = at;
    record.history.unshift({ at: at, by: mine.name, what: "answered", note: answer });
    const audit = [entry("meeting.respond", record, { after: { id: mine.id, invite: answer },
      note: mine.name })];
    await save(record, audit);
    return { ok: true, meeting: view(record), audit: audit };
  }
  if (action === "join" || action === "leave") {
    if (!mine) return { ok: false, status: 403, permission: "records:own",
      error: "only a participant joins its own meeting" };
    if (action === "join") {
      if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
      if (mine.invite === "declined") {
        return { ok: false, error: "a declined invitation does not join; answer again first" };
      }
      mine.joinedAt = at;
      mine.leftAt = 0;
      if (record.participants.length >= 2 && record.status === "scheduled") record.status = "held";
    } else {
      mine.leftAt = at;
    }
    record.updated = at;
    record.history.unshift({ at: at, by: mine.name, what: action,
      note: record.participants.filter(function (p) { return p.joinedAt && !p.leftAt; }).length + " in the room" });
    const audit = [entry("meeting." + action, record, { after: { id: mine.id }, note: mine.name })];
    await save(record, audit);
    return { ok: true, meeting: view(record), audit: audit };
  }
  if (action === "minutes") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company records the minutes" };
    if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
    if (body.agenda !== undefined) record.agenda = text(body.agenda, 1000);
    if (body.minutes !== undefined) record.minutes = text(body.minutes, 4000);
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "minutes", note: record.minutes.slice(0, 80) });
    const audit = [entry("meeting.minutes", record, { after: { minutes: record.minutes.length },
      note: by })];
    await save(record, audit);
    return { ok: true, meeting: view(record), audit: audit };
  }
  if (action === "reschedule") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company moves a meeting" };
    if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
    const nextStart = Number(body.startsAt !== undefined ? body.startsAt : body.at) || 0;
    if (!nextStart) return { ok: false, error: "a new time is needed (startsAt, ms)" };
    const nextMin = body.durationMin !== undefined
      ? Math.min(Math.max(Math.round(Number(body.durationMin) || 60), 15), 480)
      : (Number(record.durationMin) || 60);
    const candidate = { startsAt: nextStart, durationMin: nextMin,
      participants: record.participants };
    const all = await every();
    const clashes = all.filter(function (one) {
      return one && one.id !== record.id && one.status !== "cancelled" &&
        overlaps(candidate, one) && sharedPeople(candidate, one);
    }).map(brief);
    if (clashes.length) {
      const busyTimes = calendarBusy(record.participants, all, record.id);
      const fitting = propose({ zones: record.participants.map(function (one) { return one.tz; }),
        from: nextStart, days: 7, durationMin: nextMin, busy: busyTimes });
      return { ok: false, status: 409, duplicate: true, conflict: true,
        conflicts: clashes, alternatives: fitting.slots.slice(0, 3),
        error: "this time overlaps another meeting of the same participants" };
    }
    const priorStart = record.startsAt;
    record.startsAt = nextStart;
    record.durationMin = nextMin;
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "rescheduled", to: record.status,
      note: new Date(nextStart).toISOString() });
    const audit = [entry("meeting.reschedule", record, {
      before: { startsAt: priorStart }, after: { startsAt: nextStart, durationMin: nextMin },
      note: by })];
    await save(record, audit);
    return { ok: true, meeting: view(record), conflicts: [],
      storage: mode(), audit: audit };
  }
  if (action === "doc-add") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company attaches a meeting document" };
    if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
    const title = text(body.title, 160);
    if (title.length < 2) return { ok: false, status: 400,
      error: "a meeting document needs its title" };
    const kind = text(body.kind, 20).toLowerCase() || "attachment";
    if (DOC_KINDS.indexOf(kind) === -1) {
      return { ok: false, status: 400,
        error: "the document kind is one of: " + DOC_KINDS.join(", ") };
    }
    const docText = text(body.text !== undefined ? body.text : body.body, 4000);
    if (!docText) return { ok: false, status: 400, error: "a meeting document needs its text" };
    const docs = Array.isArray(record.docs) ? record.docs : [];
    if (docs.length >= MAX_DOCS) {
      return { ok: false, status: 400,
        error: "a meeting keeps at most " + MAX_DOCS + " documents" };
    }
    let next = 1;
    docs.forEach(function (one) {
      const found = /^MDOC-(\d+)$/.exec(String(one && one.id || ""));
      if (found && Number(found[1]) >= next) next = Number(found[1]) + 1;
    });
    const doc = { id: "MDOC-" + next, title: title, kind: kind, text: docText,
      at: at, by: by };
    record.docs = docs.concat([doc]);
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "document", to: record.status,
      note: doc.id + " " + title });
    const audit = [entry("meeting.docAdd", record, {
      after: { id: doc.id, title: title, kind: kind }, note: title })];
    await save(record, audit);
    return { ok: true, meeting: view(record), document: doc, storage: mode(), audit: audit };
  }
  if (action === "doc-remove") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company removes a meeting document" };
    if (record.status === "cancelled") return { ok: false, error: "this meeting is cancelled" };
    const docId = text(body.docId || body.documentId, 80);
    const docs = Array.isArray(record.docs) ? record.docs : [];
    const found = docs.filter(function (one) { return one && String(one.id) === docId; })[0];
    if (!found) return { ok: false, status: 404, error: "unknown meeting document" };
    record.docs = docs.filter(function (one) { return !one || String(one.id) !== docId; });
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "document removed", to: record.status,
      note: docId + " " + found.title });
    const audit = [entry("meeting.docRemove", record, {
      before: { id: docId, title: found.title, kind: found.kind }, note: found.title })];
    await save(record, audit);
    return { ok: true, meeting: view(record), removed: docId, storage: mode(), audit: audit };
  }
  if (action === "cancel") {
    if (!own) return { ok: false, status: 403, permission: "records:write",
      error: "only the company cancels a meeting" };
    if (record.status === "cancelled") return { ok: false, duplicate: true,
      error: "this meeting is already cancelled" };
    const reason = text(body.reason, 200);
    if (!reason) return { ok: false, error: "cancelling a meeting needs its reason" };
    record.status = "cancelled";
    record.cancelledReason = reason;
    record.updated = at;
    record.history.unshift({ at: at, by: by, what: "cancelled", note: reason });
    const audit = [entry("meeting.cancel", record, { after: { status: "cancelled" },
      note: reason })];
    await save(record, audit);
    return { ok: true, meeting: view(record), audit: audit };
  }
  return { ok: false, error: "action must be invite, remind, respond, join, leave, " +
    "minutes, approve, cancel, propose, reschedule, doc-add or doc-remove" };
}

function forget() { meetings.clear(); }

module.exports = {
  PREFIX: PREFIX,
  STATUSES: STATUSES,
  INVITE: INVITE,
  DOC_KINDS: DOC_KINDS,
  MAX_DOCS: MAX_DOCS,
  MANDATORY_SUPPORTED: MANDATORY_SUPPORTED,
  MAX_PARTICIPANTS: MAX_PARTICIPANTS,
  mode: mode,
  attach: attach,
  load: load,
  view: view,
  list: list,
  read: read,
  create: create,
  act: act,
  propose: propose,
  suggest: suggest,
  translate: translate,
  localOf: localOf,
  localHour: localHour,
  tzValid: tzValid,
  overlaps: overlaps,
  samePerson: samePerson,
  sharedPeople: sharedPeople,
  spanOf: spanOf,
  forget: forget
};
