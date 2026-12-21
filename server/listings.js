/* IRX — the product listings of the suppliers, and My Lists for a customer.

   Two records, one file:
   - a listing (`irx:listing:<id>`): one product an account registers for its
     supplier — its country, its category, its trade path (domestic, export,
     import or service), its MOQ and unit, its specifications, its supply
     conditions and the delivery levels it declares;
   - a saved list (`irx:mylist:<id>`): the customer's own "My Lists", private to
     the account that made it, holding published listing ids.

   Where they live: one JSON record per row in the `meta` table under those
   keys, written whole with its audit line in one transaction. No new column and
   no DDL: a restart reads them back as they were.

   What is enforced here, not in a page:
   - the draft → published → archived flow: only `publish` puts a listing in the
     catalogue, an archived listing takes no update until it is taken back to
     draft, and every move is recorded with its time and its account;
   - the account that made a listing (or a company role that reads every row)
     changes, publishes and archives it; any other account is refused its
     direct id, and only a published listing is visible to the catalogue;
   - the public view is an allow-list: product, country, category, trade path,
     MOQ, unit, specifications, levels, the words of the description with the
     ways to reach the supplier taken out, the view and inquiry counts and the
     rank. No account id, no supplier id and no private contact is in it;
   - one view is counted when an account other than the listing's own reads the
     listing, once per account per day; an inquiry is a customer's message kept
     on the listing with its time, and the same requestId twice is one inquiry;
   - the display rank is computed on every read from the real signals the
     listing carries — how fresh it is, how complete its fields are, how many
     views and inquiries it has — and never bought: there is no paid place;
   - a saved list belongs to the account that made it: only that account
     renames, adds to, removes from or deletes it; the same listing twice is one
     item; a listing that left the catalogue is shown as unavailable, not
     silently dropped. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const showcase = require("./showcase.js");
const taxonomy = require("./taxonomy.js");

const PREFIX = "irx:listing:";
const LIST_PREFIX = "irx:mylist:";
const PATHS = ["domestic", "export", "import", "service"];
const STATUSES = ["draft", "published", "archived"];
const KEEP = 300;
const MAX_SPECS = 12;
const MAX_INQUIRIES = 50;
const MAX_ITEMS = 100;
const SEEN_MAX = 200;
const DAY = 24 * 3600 * 1000;
const RANK_NOTE = "the display rank is computed from the listing's own signals " +
  "(how fresh it is, how complete its fields are, its views and its inquiries); " +
  "there is no paid place in the catalogue";

let pool = null;
const listings = new Map();
const lists = new Map();

function mode() { return pool ? "postgres" : "memory"; }
function nowMs() { return Date.now(); }

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function idOf(prefix) {
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

function dayOf(at) {
  return new Date(Number(at) || 0).toISOString().slice(0, 10);
}

async function attach(connection) {
  pool = connection || null;
  listings.clear();
  lists.clear();
}

async function loadListing(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return listings.has(key) ? (listings.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) listings.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the listing could not be read:", err.message);
    return null;
  }
}

async function everyListing() {
  if (!pool) return Array.from(listings.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { listings.set(record.id, record); out.push(record); }
      } catch (err) { /* not one of ours */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the listings could not be read:", err.message);
    return Array.from(listings.values());
  }
}

async function saveListing(record, audit) {
  listings.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit || []);
  return audit || [];
}

async function loadList(id) {
  const key = text(id, 80);
  if (!key) return null;
  if (!pool) return lists.has(key) ? (lists.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, LIST_PREFIX + key);
    const found = rows.filter(function (row) { return row.key === LIST_PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) lists.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the saved list could not be read:", err.message);
    return null;
  }
}

async function everyList() {
  if (!pool) return Array.from(lists.values());
  try {
    const rows = await db.readMeta(pool, LIST_PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { lists.set(record.id, record); out.push(record); }
      } catch (err) { /* not one of ours */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the saved lists could not be read:", err.message);
    return Array.from(lists.values());
  }
}

async function saveList(record, audit) {
  lists.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, LIST_PREFIX + record.id, JSON.stringify(record), audit || []);
  return audit || [];
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "listings",
    recordId: record.id, source: "listing" }, extra || {});
}

function listEntry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "mylists",
    recordId: record.id, source: "mylist" }, extra || {});
}

function denied(why) {
  return { ok: false, status: 403, permission: "records:own", error: why };
}

function company(who) {
  return rbac.allows(who && who.role, "records:all");
}

/* The account that made a listing (or a company role that reads every row) may
   change it; any other signed-in account only reads it in the catalogue. */
function mayManage(record, who) {
  if (!record) return false;
  if (company(who)) return true;
  return Boolean(who && who.id) && String(record.ownerId || "") === String(who.id);
}

function maySee(record, who) {
  if (!record) return false;
  if (record.status === "published") return Boolean(who && (who.id || who.role));
  return mayManage(record, who);
}

function ownsList(record, who) {
  return Boolean(record && who && who.id) &&
    String(record.ownerId || "") === String(who.id);
}

function mayReadList(record, who) {
  return company(who) || ownsList(record, who);
}

function specsOf(value) {
  const rows = Array.isArray(value) ? value : [];
  const out = [];
  rows.forEach(function (one) {
    let label = "";
    let valueText = "";
    if (Array.isArray(one)) {
      label = text(one[0], 60);
      valueText = text(one[1], 120);
    } else if (one && typeof one === "object") {
      label = text(one.label || one.name, 60);
      valueText = text(one.value || one.text, 120);
    }
    if (!label || !valueText) return;
    out.push({ label: label, value: valueText });
  });
  return out.slice(0, MAX_SPECS);
}

/* The editable fields of a listing: every new value is checked, a field left
   out of an update keeps the one the record already has. */
function normalise(body, base) {
  const b = body && typeof body === "object" ? body : {};
  const b0 = base || {};
  const pickText = function (key, max) {
    return b[key] === undefined ? text(b0[key], max) : text(b[key], max);
  };
  const product = pickText("product", 120);
  if (product.length < 2) return { ok: false, error: "a listing needs its product title" };
  const country = pickText("country", 80);
  if (country.length < 2) return { ok: false, error: "a listing needs the country of its product" };
  const path = pickText("path", 20).toLowerCase();
  if (PATHS.indexOf(path) === -1) {
    return { ok: false, error: "the trade path is one of: " + PATHS.join(", ") };
  }
  const category = pickText("category", 80);
  const description = pickText("description", 600);
  const moq = pickText("moq", 80);
  const unit = pickText("unit", 30);
  const conditions = pickText("conditions", 300);
  const specs = b.specs === undefined
    ? (Array.isArray(b0.specs) ? b0.specs.slice(0, MAX_SPECS) : [])
    : specsOf(b.specs);
  let levels = Array.isArray(b0.levels) ? b0.levels.slice() : [];
  if (b.levels !== undefined || b.incoterms !== undefined) {
    const given = showcase.delivery({ levels: b.levels !== undefined ? b.levels : b.incoterms });
    if (!given.ok) return { ok: false, error: given.error };
    levels = given.levels;
  }
  const flags = showcase.signs([product, description, conditions].join(" "));
  /* The name the public sees instead of the company's own name: an alias the
     supplier chose for the listing, empty until it writes one. */
  const publicAlias = pickText("publicAlias", 80);
  return { ok: true, fields: { product: product, country: country, category: category,
    publicAlias: publicAlias,
    path: path, description: description, moq: moq, unit: unit, conditions: conditions,
    specs: specs, levels: levels, flags: flags } };
}

/* How complete a listing's own fields are: seven real facts, nothing bought. */
function completeness(record) {
  let count = 0;
  if (record.description) count += 1;
  if (record.category) count += 1;
  if (record.country) count += 1;
  if (record.moq) count += 1;
  if (record.unit) count += 1;
  if (Array.isArray(record.specs) && record.specs.length) count += 1;
  if (Array.isArray(record.levels) && record.levels.length) count += 1;
  return count;
}

/* The display rank of one listing: computed on every read, never stored as a
   number a page could buy. Only a published listing has a rank. */
function rankOf(record, now) {
  if (!record || record.status !== "published") return 0;
  const at = Number(now) || nowMs();
  const publishedAt = Number(record.publishedAt || 0);
  if (!publishedAt) return 0;
  const ageDays = Math.max(0, (at - publishedAt) / DAY);
  const fresh = Math.max(0, 30 - ageDays);
  const complete = completeness(record) * 4;
  const views = Math.min(20, Math.floor(Number(record.views || 0) / 5));
  const inquiries = Math.min(22, Number(record.inquiries || 0) * 2);
  return Math.round((fresh + complete + views + inquiries) * 10) / 10;
}

/* What a visitor of the catalogue sees: an allow-list, so an account id, a
   supplier id or a private contact cannot leak by accident. The description is
   shown with the ways to reach the supplier round IRX taken out. */
function publicView(record, now) {
  if (!record) return null;
  return {
    id: record.id,
    product: record.product,
    country: record.country,
    category: record.category || "",
    publicAlias: record.publicAlias || "",
    /* The same four keys the party and the case carry: the country, the
       category and the product of this listing (server/taxonomy.js). */
    taxonomy: taxonomy.of(record),
    path: record.path,
    description: showcase.redact(record.description || ""),
    moq: record.moq || "",
    unit: record.unit || "",
    specs: (record.specs || []).map(function (one) { return [one.label, one.value]; }),
    levels: (record.levels || []).slice(),
    status: record.status,
    publishedAt: Number(record.publishedAt || 0),
    views: Number(record.views || 0),
    inquiries: Number(record.inquiries || 0),
    rank: rankOf(record, now)
  };
}

/* The listing as its own account (or a company role) reads it: the same public
   fields, and beside them the owner, the raw description, the flags found in it,
   the history and the inquiries it received. */
function adminView(record, now) {
  const base = publicView(record, now);
  if (!base) return null;
  return Object.assign(base, {
    description: record.description || "",
    ownerId: record.ownerId || "",
    supplierId: record.supplierId || "",
    createdBy: record.createdBy || "",
    created: Number(record.created || 0),
    updated: Number(record.updated || 0),
    archivedAt: Number(record.archivedAt || 0),
    deletedAt: Number(record.deletedAt || 0),
    flags: record.flags || null,
    history: (record.history || []).slice(0, 30),
    inquiriesLog: (record.inquiriesLog || []).slice(0, 20),
    completeness: completeness(record),
    rankNote: RANK_NOTE
  });
}

function viewList(record, viewer, byId, now) {
  if (!record) return null;
  const items = (record.items || []).map(function (one) {
    const listing = byId.get(String(one.listingId || "")) || null;
    const visible = Boolean(listing) && listing.status !== "deleted" &&
      (listing.status === "published" || mayManage(listing, viewer));
    return {
      listingId: one.listingId,
      at: Number(one.at || 0),
      available: visible,
      product: visible ? listing.product : "",
      country: visible ? listing.country : "",
      path: visible ? listing.path : "",
      status: visible ? listing.status : "",
      rank: visible ? rankOf(listing, now) : 0
    };
  });
  return { id: record.id, name: record.name, ownerId: record.ownerId || "",
    created: Number(record.created || 0), updated: Number(record.updated || 0),
    deleted: Boolean(record.deleted), deletedAt: Number(record.deletedAt || 0),
    items: items, count: items.length };
}

async function create(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:write") && !rbac.allows(actor.role, "records:own")) {
    return { ok: false, status: 403, permission: "records:write",
      error: "this role may not register a listing" };
  }
  const made = normalise(body, null);
  if (!made.ok) return { ok: false, status: 400, error: made.error };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const record = Object.assign({
    id: idOf("LST"),
    ownerId: text(actor.id, 80),
    supplierId: text(body.supplierId, 80) || text(actor.supplierId, 80),
    createdBy: by,
    created: at,
    updated: at,
    publishedAt: 0,
    archivedAt: 0,
    status: "draft",
    views: 0,
    inquiries: 0,
    seen: {},
    inquiriesLog: [],
    history: [{ at: at, by: by, what: "created", note: text(made.fields.product, 80) }]
  }, made.fields);
  const audit = [entry("listing.create", record, { note: record.product })];
  await saveListing(record, audit);
  return { ok: true, listing: adminView(record, at), rank: rankOf(record, at),
    storage: mode(), rankNote: RANK_NOTE, audit: audit };
}

async function update(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadListing(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown listing" };
  if (!mayManage(record, actor)) return denied("this listing belongs to another account");
  if (record.status === "deleted") {
    return { ok: false, status: 409, conflict: true,
      error: "this listing is deleted: restore it to draft first" };
  }
  if (record.status === "archived") {
    return { ok: false, status: 409, conflict: true,
      error: "this listing is archived: take it back to draft first" };
  }
  const made = normalise(body, record);
  if (!made.ok) return { ok: false, status: 400, error: made.error };
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  Object.assign(record, made.fields, { updated: at });
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "updated", note: record.product });
  record.history = record.history.slice(0, 30);
  const audit = [entry("listing.update", record, { note: record.id })];
  await saveListing(record, audit);
  return { ok: true, listing: adminView(record, at), rank: rankOf(record, at),
    storage: mode(), rankNote: RANK_NOTE, audit: audit };
}

/* The three moves of the listing: to the catalogue (`publish`), out of the
   catalogue for good until it is taken back to draft (`archive`), and back to
   the draft a person edits (`draft`). Each move names its account and its
   time; a move to the status the listing already has is a conflict, not a
   silent second publish. A deleted listing is restored to draft first. */
async function move(input, who, to) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadListing(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown listing" };
  if (!mayManage(record, actor)) return denied("this listing belongs to another account");
  if (record.status === "deleted") {
    return { ok: false, status: 409, conflict: true,
      error: "this listing is deleted: restore it to draft first" };
  }
  if (record.status === to) {
    return { ok: false, status: 409, conflict: true,
      error: "this listing is already " + to };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const reason = text(body.reason || body.why, 200);
  record.status = to;
  record.updated = at;
  if (to === "published") {
    record.publishedAt = at;
    record.archivedAt = 0;
  }
  if (to === "archived") record.archivedAt = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by,
    what: to === "published" ? "published" : (to === "archived" ? "archived" : "draft"),
    note: reason || record.product });
  record.history = record.history.slice(0, 30);
  const action = to === "published" ? "listing.publish"
    : (to === "archived" ? "listing.archive" : "listing.draft");
  const audit = [entry(action, record, { note: reason || record.product })];
  await saveListing(record, audit);
  return { ok: true, listing: adminView(record, at), rank: rankOf(record, at),
    storage: mode(), rankNote: RANK_NOTE, audit: audit };
}

async function publish(input, who) { return move(input, who, "published"); }
async function archive(input, who) { return move(input, who, "archived"); }
async function draft(input, who) { return move(input, who, "draft"); }

/* Deleting a listing takes it out of the catalogue and out of every other
   account's view, and keeps the record so it can be restored: it is not
   dropped. Its own account (and the company roles) still read it. */
async function removeListing(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadListing(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown listing" };
  if (!mayManage(record, actor)) return denied("this listing belongs to another account");
  if (record.status === "deleted") {
    return { ok: false, status: 409, conflict: true, error: "this listing is already deleted" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  const reason = text(body.reason || body.why, 200);
  record.status = "deleted";
  record.deletedAt = at;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "deleted", note: reason || record.product });
  record.history = record.history.slice(0, 30);
  const audit = [entry("listing.delete", record, { note: reason || record.product })];
  await saveListing(record, audit);
  return { ok: true, listing: adminView(record, at), rank: 0,
    storage: mode(), rankNote: RANK_NOTE, audit: audit };
}

/* Restoring a deleted listing puts it back in draft: it is published again to
   reach the catalogue, and the rank is computed again from that publish. */
async function restoreListing(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadListing(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown listing" };
  if (!mayManage(record, actor)) return denied("this listing belongs to another account");
  if (record.status !== "deleted") {
    return { ok: false, status: 409, conflict: true, error: "this listing is not deleted" };
  }
  const at = nowMs();
  const by = text(actor.id, 80) || "owner";
  record.status = "draft";
  record.deletedAt = 0;
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "restored", note: record.product });
  record.history = record.history.slice(0, 30);
  const audit = [entry("listing.restore", record, { note: record.product })];
  await saveListing(record, audit);
  return { ok: true, listing: adminView(record, at), rank: 0,
    storage: mode(), rankNote: RANK_NOTE, audit: audit };
}

/* An inquiry from a customer: one message kept on the listing, counted, and
   written down. Only a published listing takes one, the listing's own account
   does not inquire on it, and the same requestId twice is one inquiry. */
async function inquire(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadListing(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown listing" };
  if (!maySee(record, actor)) return denied("this listing is not available to this account");
  if (record.ownerId && String(record.ownerId) === String(actor.id || "")) {
    return { ok: false, status: 400, error: "the listing's own account does not inquire on it" };
  }
  if (record.status !== "published") {
    return { ok: false, status: 400, error: "only a published listing takes an inquiry" };
  }
  const at = nowMs();
  const requestId = text(body.requestId, 120);
  if (requestId) {
    const earlier = (record.inquiriesLog || []).filter(function (one) {
      return one && one.requestId === requestId;
    })[0];
    if (earlier) {
      return { ok: true, listing: publicView(record, at),
        inquiry: Object.assign({}, earlier), repeated: true, storage: mode() };
    }
  }
  const words = text(body.text !== undefined ? body.text : body.message, 1000);
  if (words.length < 2) return { ok: false, status: 400, error: "an inquiry needs its message" };
  const made = { id: idOf("LINQ"), at: at, by: text(actor.id, 80) || "account",
    text: words, requestId: requestId };
  record.inquiriesLog = Array.isArray(record.inquiriesLog) ? record.inquiriesLog : [];
  record.inquiriesLog.unshift(made);
  record.inquiriesLog = record.inquiriesLog.slice(0, MAX_INQUIRIES);
  record.inquiries = Number(record.inquiries || 0) + 1;
  record.updated = at;
  const audit = [entry("listing.inquire", record, { note: words.slice(0, 80) })];
  await saveListing(record, audit);
  return { ok: true, listing: publicView(record, at), inquiry: Object.assign({}, made),
    repeated: false, storage: mode(), audit: audit };
}

/* A view of one listing by an account that is not its own is counted once per
   account per day: the same account reading the same page twice is one view. */
async function countView(record, actor, now) {
  if (!record || record.status !== "published") return false;
  if (!actor || !actor.id) return false;
  if (mayManage(record, actor)) return false;
  const day = dayOf(now);
  record.seen = record.seen && typeof record.seen === "object" && !Array.isArray(record.seen)
    ? record.seen : {};
  if (record.seen[actor.id] === day) return false;
  if (Object.keys(record.seen).length >= SEEN_MAX) record.seen = {};
  record.seen[actor.id] = day;
  record.views = Number(record.views || 0) + 1;
  await saveListing(record, []);
  return true;
}

async function read(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return denied("a listing is read by a signed-in account");
  const at = nowMs();
  if (body.id) {
    const record = await loadListing(body.id);
    if (!record) return { ok: false, status: 404, error: "unknown listing" };
    if (!maySee(record, actor)) return denied("this listing is not available to this account");
    const manager = mayManage(record, actor);
    if (!manager) await countView(record, actor, at);
    return { ok: true, manager: manager,
      listing: manager ? adminView(record, at) : publicView(record, at),
      rank: rankOf(record, at), rankNote: RANK_NOTE, storage: mode() };
  }
  const q = text(body.q || body.query, 120).toLowerCase();
  /* The country, the category and the product read as the same four keys of
     server/taxonomy.js the parties and the cases read: "ir" finds "IR" and
     "Nuts" is the same category as "nuts". */
  const f = taxonomy.filter(body);
  const path = text(body.path, 20).toLowerCase();
  const status = text(body.status, 20).toLowerCase();
  const mine = body.mine === true || body.mine === "1" || body.mine === 1;
  const all = await everyListing();
  const rows = all.filter(function (record) {
    if (!maySee(record, actor)) return false;
    if (mine && !mayManage(record, actor)) return false;
    if (status && record.status !== status) return false;
    if (path && record.path !== path) return false;
    if (!taxonomy.matches(record, f)) return false;
    if (q) {
      /* The words a visitor reads are the words searched: the description is
         the redacted one, so a contact detail that is not shown is not found
         by a search either. */
      const hay = [record.product, showcase.redact(record.description || ""),
        record.category, record.country, record.moq, record.unit, record.path]
        .join(" ").toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  rows.sort(function (left, right) {
    const byRank = rankOf(right, at) - rankOf(left, at);
    if (byRank !== 0) return byRank;
    const leftAt = Number(left.publishedAt || left.updated || 0);
    const rightAt = Number(right.publishedAt || right.updated || 0);
    return rightAt - leftAt;
  });
  return { ok: true, storage: mode(), count: rows.length, filters: f,
    listings: rows.slice(0, KEEP).map(function (record) {
      return mayManage(record, actor) ? adminView(record, at) : publicView(record, at);
    }),
    paths: PATHS.slice(), statuses: STATUSES.slice(), rankNote: RANK_NOTE };
}

/* ---- My Lists: a customer's own saved lists of published listings ---- */

async function listCreate(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id) return { ok: false, status: 400, error: "a saved list belongs to a signed-in account" };
  const name = text(body.name, 80);
  if (name.length < 2) return { ok: false, status: 400, error: "a saved list needs its name" };
  const all = await everyList();
  const twin = all.filter(function (one) {
    return !one.deleted && ownsList(one, actor) &&
      String(one.name || "").toLowerCase() === name.toLowerCase();
  })[0];
  if (twin) {
    return { ok: false, status: 409, conflict: true,
      error: "you already have a list with this name", myList: { id: twin.id, name: twin.name } };
  }
  const at = nowMs();
  const record = { id: idOf("MLST"), ownerId: text(actor.id, 80), name: name,
    items: [], created: at, updated: at };
  const audit = [listEntry("mylist.create", record, { note: name })];
  await saveList(record, audit);
  return { ok: true, myList: viewList(record, actor, new Map(), at), storage: mode(),
    audit: audit };
}

async function listRename(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadList(body.id);
  if (!record || record.deleted) return { ok: false, status: 404, error: "unknown saved list" };
  if (!ownsList(record, actor)) return denied("this saved list belongs to another account");
  const name = text(body.name, 80);
  if (name.length < 2) return { ok: false, status: 400, error: "a saved list needs its name" };
  record.name = name;
  record.updated = nowMs();
  const audit = [listEntry("mylist.rename", record, { note: name })];
  await saveList(record, audit);
  return { ok: true, myList: await viewListFull(record, actor),
    storage: mode(), audit: audit };
}

async function listAdd(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadList(body.id);
  if (!record || record.deleted) return { ok: false, status: 404, error: "unknown saved list" };
  if (!ownsList(record, actor)) return denied("this saved list belongs to another account");
  const listingId = text(body.listingId, 80);
  if (!listingId) return { ok: false, status: 400, error: "an item names its listing: listingId" };
  const listing = await loadListing(listingId);
  if (!listing || listing.status !== "published") {
    return { ok: false, status: 404, error: "this listing is not in the catalogue: " + listingId };
  }
  record.items = Array.isArray(record.items) ? record.items : [];
  const earlier = record.items.filter(function (one) {
    return one && one.listingId === listingId;
  })[0];
  if (earlier) {
    return { ok: true, repeated: true, myList: await viewListFull(record, actor),
      storage: mode() };
  }
  if (record.items.length >= MAX_ITEMS) {
    return { ok: false, status: 400, error: "this saved list is full (" + MAX_ITEMS + " items)" };
  }
  record.items.unshift({ listingId: listingId, at: nowMs() });
  record.items = record.items.slice(0, MAX_ITEMS);
  record.updated = nowMs();
  const audit = [listEntry("mylist.add", record, { note: listingId })];
  await saveList(record, audit);
  return { ok: true, repeated: false, myList: await viewListFull(record, actor),
    storage: mode(), audit: audit };
}

async function listRemove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadList(body.id);
  if (!record || record.deleted) return { ok: false, status: 404, error: "unknown saved list" };
  if (!ownsList(record, actor)) return denied("this saved list belongs to another account");
  const listingId = text(body.listingId, 80);
  if (!listingId) return { ok: false, status: 400, error: "an item names its listing: listingId" };
  const before = Array.isArray(record.items) ? record.items.length : 0;
  record.items = (record.items || []).filter(function (one) {
    return one && one.listingId !== listingId;
  });
  if (record.items.length === before) {
    return { ok: false, status: 404, error: "this listing is not in the list: " + listingId };
  }
  record.updated = nowMs();
  const audit = [listEntry("mylist.remove", record, { note: listingId })];
  await saveList(record, audit);
  return { ok: true, myList: await viewListFull(record, actor),
    storage: mode(), audit: audit };
}

/* Deleting a saved list keeps the record and marks it deleted: it leaves the
   account's lists and a direct read answers 404, and `list-restore` brings it
   back with its items. A deleted list's name is free for a new list. */
async function listDelete(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadList(body.id);
  if (!record || record.deleted) return { ok: false, status: 404, error: "unknown saved list" };
  if (!ownsList(record, actor)) return denied("this saved list belongs to another account");
  const at = nowMs();
  record.deleted = true;
  record.deletedAt = at;
  record.updated = at;
  const audit = [listEntry("mylist.delete", record, { note: record.name,
    before: { name: record.name, items: (record.items || []).length }, at: at })];
  await saveList(record, audit);
  return { ok: true, deleted: record.id, deletedAt: at, storage: mode(), audit: audit };
}

/* Restoring a deleted saved list brings it back with its items as they were;
   only the account that made it restores it, and a list that is not deleted
   takes no restore. */
async function listRestore(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const record = await loadList(body.id);
  if (!record) return { ok: false, status: 404, error: "unknown saved list" };
  if (!ownsList(record, actor)) return denied("this saved list belongs to another account");
  if (!record.deleted) {
    return { ok: false, status: 409, conflict: true, error: "this saved list is not deleted" };
  }
  const at = nowMs();
  record.deleted = false;
  record.deletedAt = 0;
  record.updated = at;
  const audit = [listEntry("mylist.restore", record, { note: record.name })];
  await saveList(record, audit);
  return { ok: true, myList: await viewListFull(record, actor),
    storage: mode(), audit: audit };
}

/* The full view of one saved list: its items resolved against the listings the
   caller may see, read whole from the database so a direct read never shows a
   stale price of the record. */
async function viewListFull(record, viewer) {
  const byId = new Map();
  const ids = (record.items || []).map(function (one) { return String(one.listingId || ""); });
  for (const id of ids) {
    const listing = await loadListing(id);
    if (listing) byId.set(id, listing);
  }
  return viewList(record, viewer, byId, nowMs());
}

async function readLists(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!actor.id && !actor.role) return denied("a saved list is read by a signed-in account");
  const at = nowMs();
  if (body.id) {
    const record = await loadList(body.id);
    if (!record || record.deleted) return { ok: false, status: 404, error: "unknown saved list" };
    if (!mayReadList(record, actor)) return denied("this saved list belongs to another account");
    return { ok: true, myList: await viewListFull(record, actor), storage: mode() };
  }
  const onlyDeleted = body.deleted === true || body.deleted === "1" || body.deleted === 1;
  const all = await everyList();
  const rows = all.filter(function (one) {
    if (one.deleted ? !onlyDeleted : onlyDeleted) return false;
    return mayReadList(one, actor);
  })
    .sort(function (left, right) { return Number(right.updated || 0) - Number(left.updated || 0); })
    .slice(0, KEEP);
  const byId = new Map();
  (await everyListing()).forEach(function (listing) { byId.set(listing.id, listing); });
  return { ok: true, storage: mode(), count: rows.length, deleted: onlyDeleted,
    myLists: rows.map(function (one) { return viewList(one, actor, byId, at); }) };
}

/* The one door of the listing routes: the action names what it does, and the
   module decides whether that account may do it. */
async function act(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const action = text(body.action, 30).toLowerCase();
  if (action === "create") return create(body, actor);
  if (action === "update") return update(body, actor);
  if (action === "publish") return publish(body, actor);
  if (action === "archive") return archive(body, actor);
  if (action === "draft") return draft(body, actor);
  if (action === "delete") return removeListing(body, actor);
  if (action === "restore") return restoreListing(body, actor);
  if (action === "inquire") return inquire(body, actor);
  if (action === "list-create") return listCreate(body, actor);
  if (action === "list-rename") return listRename(body, actor);
  if (action === "list-add") return listAdd(body, actor);
  if (action === "list-remove") return listRemove(body, actor);
  if (action === "list-delete") return listDelete(body, actor);
  if (action === "list-restore") return listRestore(body, actor);
  return { ok: false, status: 400, error: "action must be create, update, publish, " +
    "archive, draft, delete, restore, inquire, list-create, list-rename, list-add, " +
    "list-remove, list-delete or list-restore" };
}

function forget() {
  listings.clear();
  lists.clear();
}

module.exports = {
  PREFIX: PREFIX,
  LIST_PREFIX: LIST_PREFIX,
  PATHS: PATHS,
  STATUSES: STATUSES,
  RANK_NOTE: RANK_NOTE,
  mode: mode,
  attach: attach,
  loadListing: loadListing,
  everyListing: everyListing,
  loadList: loadList,
  everyList: everyList,
  mayManage: mayManage,
  maySee: maySee,
  ownsList: ownsList,
  mayReadList: mayReadList,
  completeness: completeness,
  rankOf: rankOf,
  publicView: publicView,
  adminView: adminView,
  create: create,
  update: update,
  publish: publish,
  archive: archive,
  draft: draft,
  removeListing: removeListing,
  restoreListing: restoreListing,
  inquire: inquire,
  read: read,
  readLists: readLists,
  act: act,
  forget: forget
};
