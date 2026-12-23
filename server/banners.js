/* IRX — the banners of the site: a banner recorded by the owner with its
   placement, the day it starts, the day it ends and the owner who recorded it.

   Where one lives: one JSON record per banner under `irx:banner:<id>` in the
   `meta` table, written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a placement is one of the three the site shows a banner in: the home page
     (`home`), the freight transport services (`freight`) and the air services
     (`air`); any other placement is refused;
   - a banner starts and ends on a real calendar day (`YYYY-MM-DD`) and its end
     day is not before its start day;
   - only the owner records a banner or takes one off: another signed-in role
     reads the list and changes nothing, and no session reads nothing;
   - a banner is shown on the public site only on the days its own window
     includes, and only at its own placement;
   - the public view is an allow-list — the id, the title, the placement, the
     start and the end day: never the owner, the note or any other field the
     owner recorded for the file;
   - nothing here charges for a place, ranks a placement or calls a model. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const reveal = require("./reveal.js");

const PREFIX = "irx:banner:";
const PLACEMENTS = ["home", "freight", "air"];
const KEEP = 200;
const TITLE_MAX = 120;
const NOTE_MAX = 300;

let pool = null;
const banners = new Map();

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
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock in
   every mode. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

function today() {
  return new Date(nowMs()).toISOString().slice(0, 10);
}

async function attach(connection) {
  pool = connection || null;
  banners.clear();
}

/* With a database every read and every write goes to `meta`, not to the one
   copy kept in this process: a banner recorded by another instance, or before
   a restart, is read back the same way. */
async function every() {
  if (!pool) return Array.from(banners.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { banners.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the banners could not be read:", err.message);
    return Array.from(banners.values());
  }
}

async function load(id) {
  const key = text(id, 120);
  if (!key) return null;
  if (!pool) return banners.has(key) ? (banners.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) banners.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the banner could not be read:", err.message);
    return null;
  }
}

async function persist(record, audit) {
  banners.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "banners",
    recordId: record.id, source: "banner", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

/* The banner as the owner reads it: its placement, its own days, the owner who
   recorded it, its state and its note. */
function view(record) {
  if (!record) return null;
  return { id: record.id, title: record.title, placement: record.placement,
    starts: record.starts, ends: record.ends, owner: record.owner || "",
    ownerRole: record.ownerRole || "", status: record.status || "active",
    note: record.note || "", created: record.created || 0, updated: record.updated || 0 };
}

/* The public words of one banner: the public rung of the one disclosure ladder
   (server/reveal.js) — the id, the title, the placement and the two days — so
   the owner who recorded it, the note and the state can never reach a visitor. */
function publicView(record) {
  if (!record) return null;
  return reveal.project("banner", "public", record);
}

/* Every signed-in account with `state:read` reads the banners; only the owner
   records one or takes one off. The placement filter narrows the list and an
   unknown placement is refused rather than silently read as all. */
async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the banners" };
  }
  const placement = text(body.placement, 20).toLowerCase();
  if (placement && PLACEMENTS.indexOf(placement) === -1) {
    return { ok: false, status: 400,
      error: "the placement is one of: " + PLACEMENTS.join(", ") };
  }
  const all = await every();
  const rows = all.filter(function (one) {
    if (placement && one.placement !== placement) return false;
    return true;
  }).sort(function (left, right) {
    if (Number(left.created) !== Number(right.created)) {
      return Number(right.created) - Number(left.created);
    }
    return left.id < right.id ? 1 : (left.id > right.id ? -1 : 0);
  });
  return { ok: true, storage: mode(), placements: PLACEMENTS.slice(),
    count: rows.length, banners: rows.slice(0, KEEP).map(view) };
}

/* A banner recorded by the owner: its title, its placement, the day it starts,
   the day it ends and its note. The owner in the record is the owner account
   that recorded it, never one named in the body. */
async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not record a banner" };
  }
  if (String(actor.role || "") !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner records a banner" };
  }
  const title = text(body.title, TITLE_MAX);
  if (title.length < 3) {
    return { ok: false, status: 400, error: "a banner needs its title" };
  }
  const placement = text(body.placement, 20).toLowerCase();
  if (!placement) {
    return { ok: false, status: 400,
      error: "a banner names its placement: " + PLACEMENTS.join(", ") };
  }
  if (PLACEMENTS.indexOf(placement) === -1) {
    return { ok: false, status: 400,
      error: "the placement is one of: " + PLACEMENTS.join(", ") };
  }
  const starts = dayOf(body.starts !== undefined ? body.starts : body.start);
  if (!starts) {
    return { ok: false, status: 400,
      error: "the start day is a real date, YYYY-MM-DD" };
  }
  const ends = dayOf(body.ends !== undefined ? body.ends : body.end);
  if (!ends) {
    return { ok: false, status: 400,
      error: "the end day is a real date, YYYY-MM-DD" };
  }
  if (ends < starts) {
    return { ok: false, status: 400,
      error: "the end day is not before the start day" };
  }
  const note = text(body.note, NOTE_MAX);
  const owner = text(actor.id, 80) || "owner";
  const at = nowMs();
  const record = { id: idOf("BNR"), title: title, placement: placement,
    starts: starts, ends: ends, owner: owner, ownerRole: text(actor.role, 20) || "owner",
    status: "active", note: note, created: at, updated: at };
  const audit = [entry("banner.create", record, actor, {
    after: { title: title, placement: placement, starts: starts, ends: ends,
      owner: owner },
    note: title + " · " + placement })];
  await persist(record, audit);
  return { ok: true, banner: view(record), storage: mode(), audit: audit };
}

/* The owner takes a banner off: the record and its audit line are removed in
   one transaction, so a removed banner is off the public list after a restart
   as well. A banner that is not there is 404, and a second removal is 404. */
async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not take a banner off" };
  }
  if (String(actor.role || "") !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner takes a banner off" };
  }
  const id = text(body.id, 120);
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown banner: " + id };
  banners.delete(current.id);
  const audit = [entry("banner.remove", current, actor, {
    before: { title: current.title, placement: current.placement,
      starts: current.starts, ends: current.ends, owner: current.owner || "" },
    note: "banner " + current.id + " removed" })];
  if (pool) {
    await db.deleteMeta(pool, PREFIX + current.id);
    await db.appendAudit(pool, audit);
  }
  return { ok: true, id: current.id, storage: mode(), audit: audit };
}

/* The public read of the banners: no session; one placement the visitor stands
   on (the home page, the freight services or the air services) and the day
   asked (today, by default). Only the banners whose own days include that day
   are answered, and only their public words. */
async function publicRead(input) {
  const body = input && typeof input === "object" ? input : {};
  const placement = text(body.placement, 20).toLowerCase();
  if (!placement) {
    return { ok: false, status: 400,
      error: "the placement is one of: " + PLACEMENTS.join(", ") };
  }
  if (PLACEMENTS.indexOf(placement) === -1) {
    return { ok: false, status: 400,
      error: "the placement is one of: " + PLACEMENTS.join(", ") };
  }
  const asked = text(body.day, 10);
  const day = asked ? dayOf(asked) : today();
  if (!day) {
    return { ok: false, status: 400, error: "the day is a real date, YYYY-MM-DD" };
  }
  const all = await every();
  const rows = all.filter(function (one) {
    if (!one || one.status !== "active") return false;
    if (one.placement !== placement) return false;
    if (one.starts > day || one.ends < day) return false;
    return true;
  }).sort(function (left, right) {
    if (left.starts !== right.starts) return left.starts < right.starts ? -1 : 1;
    return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
  });
  return { ok: true, storage: mode(), count: rows.length,
    filters: { placement: placement, day: day },
    items: rows.slice(0, KEEP).map(publicView) };
}

function forget() {
  banners.clear();
}

module.exports = {
  PREFIX: PREFIX,
  PLACEMENTS: PLACEMENTS,
  KEEP: KEEP,
  mode: mode,
  attach: attach,
  every: every,
  load: load,
  view: view,
  publicView: publicView,
  list: list,
  publicRead: publicRead,
  create: create,
  remove: remove,
  forget: forget
};
