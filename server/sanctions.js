/* IRX — the sanctions register and the screening of a party or a person.
   The list is the owner's own register of a public official source: the owner
   names the source, its page and the names on it, and the register never fetches
   a list or calls a paid service by itself. Screening a name is a reading of that
   register: the name and its aliases are compared in one normal form, every hit
   is written down with the list it came from and the size of the list at that
   moment, and a name that matches nothing is still written down, as "no hit".

   Where it lives: one JSON record per entry in the `meta` table under
   `irx:sanction:<id>`, and one per screening under `irx:sanctionscreen:<id>`,
   each written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - only the owner adds or takes off an entry, and the same name on the same
     list is one entry, not two (a conflict, not a silent overwrite);
   - only the owner, the manager and compliance screen a name; the sales and
     supplier roles read the list but are refused a screening;
   - a name to screen is required and is kept in its normal form; every match
     names the entry, the list and the country it was listed with;
   - a screening is written once and is never rewritten; a hit is a true reading
     of this register and is never shown as a legal clearance (the source and its
     currency remain the owner's decision). */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:sanction:";
const SCREEN_PREFIX = "irx:sanctionscreen:";
const FLAG_PREFIX = "irx:sanctionflag:";
const ADDERS = ["owner"];
const SCREENERS = ["owner", "manager", "compliance"];
const KEEP = 2000;
const KEEP_SCREENS = 500;

let pool = null;
const entries = new Map();
const screens = new Map();
const flags = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf(prefix) {
  return prefix + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* The one normal form a name is compared in: lower case, the Arabic and Persian
   letters unified, the diacritics out, punctuation and the double space out. */
function normal(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/[\u064A\u0649\u06CC]/g, "ی")
    .replace(/[\u0643]/g, "ک")
    .replace(/[\u0629]/g, "ه")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "ا")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

function namesOf(value) {
  const raw = Array.isArray(value) ? value
    : String(value === null || value === undefined ? "" : value).split(/[,;\n]/);
  const out = [];
  raw.forEach(function (one) {
    const key = normal(one);
    if (key && out.indexOf(key) === -1) out.push(key);
  });
  return out.slice(0, 30);
}

async function attach(connection) {
  pool = connection || null;
  entries.clear();
  screens.clear();
  flags.clear();
}

async function load(key, map, prefix) {
  const id = text(key, 80);
  if (!id) return null;
  if (!pool) return map.has(id) ? (map.get(id) || null) : null;
  try {
    const rows = await db.readMeta(pool, prefix + id);
    const found = rows.filter(function (row) { return row.key === prefix + id; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) map.set(id, record);
    return record;
  } catch (err) {
    console.error("[irx] the sanctions record could not be read:", err.message);
    return null;
  }
}

async function every(map, prefix) {
  if (!pool) return Array.from(map.values());
  try {
    const rows = await db.readMeta(pool, prefix);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { map.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the sanctions records could not be read:", err.message);
    return Array.from(map.values());
  }
}

async function save(record, map, prefix, audit) {
  map.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, prefix + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "sanctions",
    recordId: record.id, source: "sanctions" }, extra || {});
}

function denied(why) {
  return { ok: false, status: 403, permission: "records:own", error: why };
}

function view(record) {
  if (!record) return null;
  return Object.assign({}, record, { aliases: (record.aliases || []).slice(0, 30) });
}

/* One entry of the register: its name, the list it came from, the source page,
   the aliases it is also known by and the country on the list. The same normal
   name on the same list is one entry, not two. */
async function add(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (ADDERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner adds an entry to the sanctions register");
  }
  const name = text(body.name, 160);
  if (name.length < 2) return { ok: false, status: 400, error: "an entry needs its name" };
  const listName = text(body.list || body.listName, 80);
  if (!listName) return { ok: false, status: 400, error: "an entry names the list it came from" };
  const sourceUrl = text(body.sourceUrl || body.url, 200);
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
    return { ok: false, status: 400, error: "the source page is an https address" };
  }
  const country = text(body.country, 2).toUpperCase();
  if (country && !/^[A-Z]{2}$/.test(country)) {
    return { ok: false, status: 400, error: "the country is ISO2" };
  }
  const all = await every(entries, PREFIX);
  const twin = all.filter(function (one) {
    return normal(one.name) === normal(name) && one.list === listName;
  })[0];
  if (twin) {
    return { ok: false, conflict: true,
      error: "this name is already on that list (" + twin.id + ")" };
  }
  const at = nowMs();
  const record = { id: idOf("SAN-"), name: name, list: listName,
    sourceUrl: sourceUrl, country: country, aliases: namesOf(body.aliases),
    reason: text(body.reason || body.note, 300),
    addedBy: text(actor.id, 80) || "owner", addedAt: at };
  const audit = [entry("sanction.add", record, { note: listName })];
  await save(record, entries, PREFIX, audit);
  return { ok: true, entry: view(record), storage: mode(), audit: audit };
}

async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (ADDERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner takes an entry off the sanctions register");
  }
  const record = await load(body.id, entries, PREFIX);
  if (!record) return { ok: false, status: 404, error: "unknown sanctions entry" };
  entries.delete(record.id);
  if (pool) await db.deleteMeta(pool, PREFIX + record.id);
  return { ok: true, id: record.id, storage: mode() };
}

/* The reading of this register against a name: the same normal form, the name
   or any of its aliases. It is a reading of the list the owner keeps and never
   a legal clearance. */
function match(all, subject) {
  const wanted = namesOf([subject.name].concat(Array.isArray(subject.aliases)
    ? subject.aliases : []));
  const country = text(subject.country, 2).toUpperCase();
  if (!wanted.length) return [];
  return (all || []).filter(function (one) {
    const keys = [normal(one.name)].concat(one.aliases || []);
    const hit = wanted.some(function (key) { return keys.indexOf(key) !== -1; });
    if (!hit) return false;
    return true;
  }).map(function (one) {
    return { id: one.id, name: one.name, list: one.list, country: one.country || "",
      sourceUrl: one.sourceUrl || "", sameCountry: Boolean(country && one.country &&
        country === one.country) };
  });
}

/* A screening is written down once — hit or no hit — with the list it was read
   against and the size of that list at that moment. Only the owner, the manager
   and compliance screen a name; the other roles read the list and are refused
   the screening. */
async function screen(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (SCREENERS.indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner, the manager or compliance screens a name " +
      "against the sanctions register");
  }
  const name = text(body.name, 160);
  if (name.length < 2) return { ok: false, status: 400, error: "a screening needs the name it reads" };
  const all = await every(entries, PREFIX);
  const found = match(all, body);
  const at = nowMs();
  const record = { id: idOf("SCR-"), at: at, by: text(actor.id, 80) || "compliance",
    role: text(actor.role, 40) || "", subject: {
      kind: text(body.subjectKind || body.kind, 20) || "party",
      id: text(body.subjectId || body.id, 80), name: name,
      country: text(body.country, 2).toUpperCase() },
    hit: found.length > 0, matches: found.map(function (one) { return one.id; }),
    matchesDetail: found, listSize: all.length,
    note: text(body.note, 300) ||
      "a reading of the owner's sanctions register, not a legal clearance" };
    const audit = [entry("sanction.screen", record, { note: record.hit
    ? ("hit: " + found.map(function (one) { return one.list; }).join(", ")) : "no hit" })];
  await save(record, screens, SCREEN_PREFIX, audit);
  /* A hit on a known subject raises a flag and holds it until the owner or
     compliance takes it off with a reason: nothing is blocked automatically. */
  if (record.hit && record.subject.id) {
    const key = text(record.subject.id, 80);
    const markId = FLAG_PREFIX + record.subject.kind + ":" + key;
    const mark = { id: markId, kind: text(record.subject.kind, 20) || "party",
      subjectId: key, name: name, screeningId: record.id,
      lists: found.map(function (one) { return one.list; }), at: at,
      by: text(actor.id, 80) || "compliance", held: true, clearedBy: "",
      clearedAt: 0, reason: "" };
    flags.set(mark.id, mark);
    const flagAudit = entry("sanction.flag", record,
      { note: "hit for " + mark.kind + " " + key });
    if (pool) await db.writeMetaAudited(pool, mark.id, JSON.stringify(mark), [flagAudit]);
    audit.push(flagAudit);
  }
  return { ok: true, screening: record, hit: record.hit, matches: found,
    storage: mode(), audit: audit };
}

/* The flag of one subject, or null: it is what holds a party or a case until
   the owner or compliance clears it. */
async function flagOf(kind, id) {
  const key = FLAG_PREFIX + text(kind, 20) + ":" + text(id, 80);
  if (!pool) return flags.has(key) ? flags.get(key) : null;
  try {
    const rows = await db.readMeta(pool, key);
    const found = rows.filter(function (row) { return row.key === key; })[0];
    if (!found) return null;
    return JSON.parse(found.value);
  } catch (err) {
    return flags.has(key) ? flags.get(key) : null;
  }
}

/* The owner or compliance takes a flag off, with its reason, once. */
async function clearFlag(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (["owner", "compliance"].indexOf(String(actor.role || "")) === -1) {
    return denied("only the owner or compliance clears a sanction flag");
  }
  const kind = text(body.kind, 20) || "party";
  const id = text(body.subjectId || body.id, 80);
  if (!id) return { ok: false, status: 400, error: "clearing a flag names its subject id" };
  const record = await flagOf(kind, id);
  if (!record) return { ok: false, status: 404, error: "unknown sanction flag" };
  if (!record.held) return { ok: false, conflict: true, error: "this flag is already cleared" };
  const reason = text(body.reason || body.why, 300);
  if (!reason) return { ok: false, status: 400, error: "clearing a flag needs its reason" };
  record.held = false;
  record.clearedBy = text(actor.id, 80) || "owner";
  record.clearedAt = nowMs();
  record.reason = reason;
  flags.set(record.id, record);
  const audit = [entry("sanction.clear", record, { note: reason })];
  if (pool) await db.writeMetaAudited(pool, record.id, JSON.stringify(record), audit);
  return { ok: true, flag: record, storage: mode(), audit: audit };
}

async function flagsList(input, who) {
  const actor = who || (input && input.who) || {};
  if (!actor.id && !actor.role) return denied("flags are read by a signed-in account");
  const all = await every(flags, FLAG_PREFIX);
  return { ok: true, storage: mode(),
    flags: all.filter(function (one) {
      return one.held !== false || SCREENERS.indexOf(String(actor.role || "")) !== -1;
    }).slice(-KEEP) };
}

/* The list is read by any signed-in role; the screening records are read only
   by the roles that may screen (owner, manager, compliance). */
async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) {
    return denied("the sanctions register is read by a signed-in account");
  }
  const all = await every(entries, PREFIX);
  const out = { ok: true, storage: mode(), listSize: all.length,
    entries: all.slice(0, KEEP).map(view),
    note: "the owner's own register of a named public source, not a legal clearance" };
  if (SCREENERS.indexOf(String(actor.role || "")) !== -1) {
    const found = await every(screens, SCREEN_PREFIX);
    out.screenings = found.sort(function (left, right) {
      return Number(right.at || 0) - Number(left.at || 0);
    }).slice(0, KEEP_SCREENS);
  }
  return out;
}

function forget() {
  entries.clear();
  screens.clear();
  flags.clear();
}

module.exports = {
  PREFIX: PREFIX, SCREEN_PREFIX: SCREEN_PREFIX, FLAG_PREFIX: FLAG_PREFIX,
  ADDERS: ADDERS, SCREENERS: SCREENERS,
  mode: mode, normal: normal, namesOf: namesOf, match: match, view: view,
  attach: attach, load: load, every: every, add: add, remove: remove,
  screen: screen, read: read, flagOf: flagOf, clearFlag: clearFlag,
  flagsList: flagsList, forget: forget
};
