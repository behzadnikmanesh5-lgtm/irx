/* IRX — the market registry: one record per country and trade path, added and
   turned on or off by the owner without a code change, with the settings a
   market reads in — its currency, its language and its appearance. One record
   in `meta` under `irx:market:<COUNTRY>-<path>`, written whole with its audit
   line. Any signed-in account reads the list; only the owner adds, changes,
   turns a market on or off, or takes it off. Nothing here prices anything,
   holds a stock or calls a model. */

const db = require("./db.js");
const rbac = require("./rbac.js");

const PREFIX = "irx:market:";
const PATHS = ["domestic", "export", "import", "service"];
const LANGUAGES = ["fa", "en"];
const APPEARANCE = ["light", "dark", "auto"];
const KEEP = 400;
const WRITER = "owner";

let pool = null;
const markets = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function given(body, key) {
  return Object.prototype.hasOwnProperty.call(body, key);
}

async function attach(connection) {
  pool = connection || null;
  markets.clear();
}

async function load(id) {
  const key = text(id, 120);
  if (!key) return null;
  if (!pool) return markets.has(key) ? (markets.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) markets.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the market could not be read:", err.message);
    return null;
  }
}

async function every() {
  if (!pool) return Array.from(markets.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { markets.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the markets could not be read:", err.message);
    return Array.from(markets.values());
  }
}

async function persist(record, audit) {
  markets.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "markets",
    recordId: record.id, source: "market", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

function view(record) {
  if (!record) return null;
  return { id: record.id, country: record.country, path: record.path,
    name: record.name || "", active: record.active !== false,
    currency: record.currency || "", language: record.language || "",
    appearance: record.appearance || "", note: record.note || "",
    created: record.created || 0, createdBy: record.createdBy || "",
    updated: record.updated || 0, updatedBy: record.updatedBy || "" };
}

/* The list, narrowed by the country, the trade path or the active state the
   caller names: `active` is 1 for the open markets and 0 for the closed ones,
   and anything else is refused rather than silently read as all. */
async function list(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the markets" };
  }
  const country = text(body.country, 20).toUpperCase();
  const path = text(body.path, 20).toLowerCase();
  const open = text(body.active, 8).toLowerCase();
  if (open && ["1", "true", "0", "false"].indexOf(open) === -1) {
    return { ok: false, status: 400, error: "the active filter is 1 or 0" };
  }
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400, error: "the trade path is one of: " + PATHS.join(", ") };
  }
  const all = await every();
  const rows = all.filter(function (one) {
    if (country && one.country !== country) return false;
    if (path && one.path !== path) return false;
    if (open === "1" || open === "true") return one.active !== false;
    if (open === "0" || open === "false") return one.active === false;
    return true;
  }).sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  });
  return { ok: true, storage: mode(), paths: PATHS.slice(),
    languages: LANGUAGES.slice(), appearance: APPEARANCE.slice(),
    count: rows.length, markets: rows.slice(0, KEEP).map(view) };
}

/* The owner adds a market, changes its settings, turns it on or off, or takes
   it off. One market per country and trade path: the same pair twice is a
   conflict, not a second row. A market's country and path stay as they were;
   another country or path is another market. */
async function save(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (String(actor.role || "") !== WRITER) {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner manages a market" };
  }
  const action = text(body.action, 20).toLowerCase();
  const by = text(actor.id, 80) || "owner";
  const at = Date.now();
  if (action === "remove") return remove(body, actor);
  if (action === "toggle") {
    const id = text(body.id, 120);
    const current = await load(id);
    if (!current) return { ok: false, status: 404, error: "unknown market: " + id };
    const changed = Object.assign({}, current, { active: current.active === false,
      updated: at, updatedBy: by });
    const audit = [entry("market.edit", changed, actor, {
      before: { active: current.active !== false },
      after: { active: changed.active },
      note: "the owner " + (changed.active ? "opened" : "closed") +
        " the market " + changed.country + "/" + changed.path })];
    await persist(changed, audit);
    return { ok: true, market: view(changed), storage: mode(), audit: audit };
  }
  const id = text(body.id, 120);
  const current = id ? await load(id) : null;
  if (id && !current) return { ok: false, status: 404, error: "unknown market: " + id };
  let country = current ? current.country : text(body.country, 20).toUpperCase();
  let path = current ? current.path : text(body.path, 20).toLowerCase();
  if (current) {
    if (given(body, "country") && text(body.country, 20).toUpperCase() !== current.country) {
      return { ok: false, status: 400,
        error: "a market's country stays as it was; add another market instead" };
    }
    if (given(body, "path") && text(body.path, 20).toLowerCase() !== current.path) {
      return { ok: false, status: 400,
        error: "a market's trade path stays as it was; add another market instead" };
    }
  } else {
    if (!/^[A-Z]{2}$/.test(country)) {
      return { ok: false, status: 400, error: "the country is a two-letter code (e.g. IR)" };
    }
    if (PATHS.indexOf(path) === -1) {
      return { ok: false, status: 400, error: "the trade path is one of: " + PATHS.join(", ") };
    }
  }
  const currency = given(body, "currency") ? text(body.currency, 20).toUpperCase()
    : (current ? current.currency : "USD");
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, status: 400, error: "the currency is a three-letter code (e.g. USD)" };
  }
  const language = given(body, "language") ? text(body.language, 8).toLowerCase()
    : (current ? current.language : "fa");
  if (LANGUAGES.indexOf(language) === -1) {
    return { ok: false, status: 400, error: "the language is one of: " + LANGUAGES.join(", ") };
  }
  const appearance = given(body, "appearance") ? text(body.appearance, 12).toLowerCase()
    : (current ? current.appearance : "light");
  if (APPEARANCE.indexOf(appearance) === -1) {
    return { ok: false, status: 400,
      error: "the appearance is one of: " + APPEARANCE.join(", ") };
  }
  const active = given(body, "active")
    ? !(body.active === false || body.active === "false" || body.active === 0 || body.active === "0")
    : (current ? current.active !== false : true);
  const fallbackName = country + " " + path;
  const name = given(body, "name") ? (text(body.name, 120) || fallbackName)
    : (current ? (current.name || fallbackName) : fallbackName);
  const note = given(body, "note") ? text(body.note, 300)
    : (current ? (current.note || "") : "");
  const marketId = current ? current.id : "MKT-" + country + "-" + path;
  if (!current && (await load(marketId))) {
    return { ok: false, conflict: true, status: 409,
      error: "this market already exists: " + country + "/" + path + " (" + marketId + ")" };
  }
  const record = { id: marketId, country: country, path: path, name: name,
    active: active, currency: currency, language: language, appearance: appearance,
    note: note,
    created: current ? current.created || at : at,
    createdBy: current ? current.createdBy || by : by,
    updated: at, updatedBy: by };
  const before = current ? { active: current.active !== false, currency: current.currency,
    language: current.language, appearance: current.appearance, name: current.name,
    note: current.note || "" } : null;
  const audit = [entry(current ? "market.edit" : "market.create", record, actor, {
    before: before,
    after: { country: country, path: path, active: active, currency: currency,
      language: language, appearance: appearance },
    note: note || (current ? "market " + country + "/" + path + " changed"
      : "market " + country + "/" + path + " added") })];
  await persist(record, audit);
  return { ok: true, market: view(record), storage: mode(), audit: audit };
}

async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (String(actor.role || "") !== WRITER) {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner manages a market" };
  }
  const id = text(body.id, 120);
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown market: " + id };
  markets.delete(current.id);
  const audit = [entry("market.remove", current, actor, {
    before: { country: current.country, path: current.path,
      active: current.active !== false, currency: current.currency,
      language: current.language, appearance: current.appearance },
    note: "market " + current.country + "/" + current.path + " removed" })];
  if (pool) {
    await db.deleteMeta(pool, PREFIX + current.id);
    await db.appendAudit(pool, audit);
  }
  return { ok: true, id: current.id, storage: mode(), audit: audit };
}

/* The closed market a country and path name, if the owner turned it off: a
   request for a closed market is refused with rule market-inactive. No record
   for the pair means the market stays as it was, so an older book keeps
   working and no code list decides. */
async function closed(country, path) {
  const wanted = text(country, 20).toUpperCase();
  const way = text(path, 20).toLowerCase();
  if (!wanted || !way) return null;
  const all = await every();
  const found = all.filter(function (one) {
    return one.country === wanted && one.path === way && one.active === false;
  })[0];
  return found ? view(found) : null;
}

function forget() {
  markets.clear();
}

module.exports = { PREFIX: PREFIX, PATHS: PATHS, LANGUAGES: LANGUAGES,
  APPEARANCE: APPEARANCE, mode: mode, attach: attach, load: load, every: every,
  view: view, list: list, save: save, remove: remove, closed: closed, forget: forget };
