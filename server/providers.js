/* IRX — the service-provider registry: a forwarder, a customs broker, an
   insurer or an inspector is qualified once and used on every request. One
   record per provider in the `meta` table under `irx:provider:<id>`, written
   whole with its audit line in one transaction — the same home and the same
   shape server/parties.js and server/reps.js use.

   What is enforced here, not in a page:
   - the name, the country (two letters), the capability kinds (the list of
     server/services.js is handed in, so the two files cannot disagree about
     what a provider may offer), the licence number and its date;
   - a provider is registered once: the same normalised name in the same
     country is a duplicate, never a second record;
   - the contact details are private: they are shown to the owner, the manager
     and compliance only, and every other role is told they are withheld;
   - the licence expiry is computed here and shown with the provider: a licence
     whose date has passed is `expired`, never silently current. */

const crypto = require("crypto");
const rbac = require("./rbac.js");
const db = require("./db.js");

const PREFIX = "irx:provider:";
const PRIVATE_ROLES = ["owner", "manager", "compliance"];

/* The four ways a shipment travels: the one list the services and the
   shipments read (server/services.js, server/logistics.js). */
const MODES = ["road", "sea", "rail", "air"];

/* The fields of a provider's category: each capability has its own facts —
   a line its vessels and routes, a forwarder its modes and network, a warehouse
   its capacity and cold storage, a port its UN/LOCODE and berths, a customs
   broker its offices, an inspector its standards, an insurer its cover and a
   specialised provider its scope. A field outside the list of the provider's
   own kinds is refused, never stored. */
const CATEGORY_FIELDS = {
  shipping_line: { vessels: { kind: "list", max: 80 }, routes: { kind: "list", max: 80 },
    imo: { kind: "text", max: 40 }, ports: { kind: "list", max: 80 } },
  forwarder: { modes: { kind: "modes" }, routes: { kind: "list", max: 80 },
    network: { kind: "text", max: 200 } },
  warehouse: { city: { kind: "text", max: 80 }, capacity: { kind: "number" },
    palletCapacity: { kind: "number" }, cold: { kind: "boolean" },
    hazmat: { kind: "boolean" } },
  port: { portCode: { kind: "code" }, terminal: { kind: "text", max: 120 },
    berths: { kind: "number" }, storageArea: { kind: "number" } },
  customs: { offices: { kind: "list", max: 80 }, brokerageZones: { kind: "list", max: 80 } },
  inspection: { standards: { kind: "list", max: 80 }, laboratories: { kind: "list", max: 80 },
    scope: { kind: "text", max: 300 } },
  insurance: { coverages: { kind: "list", max: 80 }, maxCover: { kind: "number" },
    currency: { kind: "currency" } },
  specialized: { scope: { kind: "text", max: 300 }, equipment: { kind: "list", max: 80 } }
};

let pool = null;
const providers = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function list(value, max, limit) {
  const rows = Array.isArray(value) ? value
    : (text(value, 400) ? String(value).split(/[,;|]/) : []);
  const out = [];
  rows.forEach(function (one) {
    const item = text(one, max || 60);
    if (item && out.indexOf(item) === -1) out.push(item);
  });
  return out.slice(0, limit || 20);
}

function keyOf(name) {
  return text(name, 160).toLowerCase().replace(/\s+/g, " ");
}

function idOf() {
  return "PRV-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* The category fields this provider may declare: the fields of its own kinds
   and of no other category. */
function allowedFor(kinds) {
  const out = {};
  (Array.isArray(kinds) ? kinds : []).forEach(function (kind) {
    const table = CATEGORY_FIELDS[kind];
    if (!table) return;
    Object.keys(table).forEach(function (field) {
      if (!out[field]) out[field] = table[field];
    });
  });
  return out;
}

function modesOf(value) {
  const rows = Array.isArray(value) ? value
    : String(value === null || value === undefined ? "" : value).split(/[,;|]/);
  const out = [];
  rows.forEach(function (one) {
    const name = text(one, 20).toLowerCase();
    if (name && out.indexOf(name) === -1) out.push(name);
  });
  return out;
}

/* The category fields a provider declares: each one must be a field of one of
   its own kinds, and its value is checked against that field — a mode is one
   of the four, a port code is a UN/LOCODE, a number is positive, a list is a
   list of words, a currency is three letters. A field outside the category or
   a value outside its rule is refused, never stored. */
function detailsOf(input, kinds) {
  const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const allowed = allowedFor(kinds);
  const out = {};
  const keys = Object.keys(body).slice(0, 30);
  for (const key of keys) {
    const spec = allowed[key];
    if (!spec) {
      return { ok: false, error: "the field " + key +
        " is not a field of this provider's category (" +
        (Object.keys(allowed).length ? Object.keys(allowed).join(", ") : "no category field") + ")" };
    }
    const value = body[key];
    if (value === undefined || value === null || value === "") continue;
    if (spec.kind === "modes") {
      const named = modesOf(value);
      if (!named.length) continue;
      const bad = named.filter(function (one) { return MODES.indexOf(one) === -1; });
      if (bad.length) {
        return { ok: false, error: "a transport mode is one of: " + MODES.join(", ") +
          " (" + bad.join(", ") + " is not)" };
      }
      out[key] = named;
      continue;
    }
    if (spec.kind === "list") {
      const rows = list(value, spec.max, 20);
      if (rows.length) out[key] = rows;
      continue;
    }
    if (spec.kind === "text") {
      const cleaned = text(value, spec.max);
      if (cleaned) out[key] = cleaned;
      continue;
    }
    if (spec.kind === "number") {
      const n = Number(value);
      if (!isFinite(n) || n <= 0) {
        return { ok: false, error: "the field " + key + " is a positive number" };
      }
      out[key] = n;
      continue;
    }
    if (spec.kind === "boolean") {
      if (value === true || value === "true" || value === 1 || value === "1") out[key] = true;
      else if (value === false || value === "false" || value === 0 || value === "0") out[key] = false;
      else return { ok: false, error: "the field " + key + " is true or false" };
      continue;
    }
    if (spec.kind === "code") {
      const code = text(value, 10).toUpperCase().replace(/\s+/g, "");
      if (!/^[A-Z]{2}[A-Z0-9]{3}$/.test(code)) {
        return { ok: false, error: "the field " + key +
          " is a UN/LOCODE: two letters and three letters or digits" };
      }
      out[key] = code;
      continue;
    }
    if (spec.kind === "currency") {
      const cur = text(value, 3).toUpperCase();
      if (!/^[A-Z]{3}$/.test(cur)) {
        return { ok: false, error: "the field " + key + " is a currency: three letters" };
      }
      out[key] = cur;
      continue;
    }
  }
  return { ok: true, details: out };
}

/* The public profile of a provider: an allow-list, so the contact details,
   the account that registered it and its history cannot leak by accident. It
   names the company, the country, its categories, the validity of its licence
   and its rating and category fields — and never a contact, an e-mail or a
   phone. */
function publicView(record, at) {
  if (!record) return null;
  const validUntil = text(record.licence && record.licence.validUntil, 10);
  const expired = Boolean(validUntil) && validUntil < day(at);
  return {
    id: record.id,
    name: record.name,
    country: record.country,
    kinds: (record.kinds || []).slice(),
    rating: Number(record.rating) || 0,
    licence: { validUntil: validUntil, expired: expired },
    details: Object.assign({}, record.details || {})
  };
}

async function attach(connection) {
  pool = connection || null;
  providers.clear();
}

async function load(strict) {
  if (!pool) return;
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    providers.clear();
    next.forEach(function (record, id) { providers.set(id, record); });
  } catch (err) {
    console.error("[irx] the service providers could not be read:", err.message);
    if (strict) throw err;
  }
}

async function save(record, audit) {
  providers.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function day(at) {
  return new Date(Number(at) || nowMs()).toISOString().slice(0, 10);
}

function view(record, who, at) {
  if (!record) return null;
  const priv = PRIVATE_ROLES.indexOf(text(who && who.role, 20)) !== -1;
  const validUntil = text(record.licence && record.licence.validUntil, 10);
  const expired = Boolean(validUntil) && validUntil < day(at);
  return {
    id: record.id,
    name: record.name,
    country: record.country,
    kinds: (record.kinds || []).slice(),
    licence: { number: text(record.licence && record.licence.number, 80),
      validUntil: validUntil, expired: expired },
    details: Object.assign({}, record.details || {}),
    contact: priv ? Object.assign({}, record.contact || {}) : null,
    rating: Number(record.rating) || 0,
    created: Number(record.created) || 0,
    updated: Number(record.updated) || 0,
    history: (record.history || []).slice(0, 20)
  };
}

async function create(input, who, allowed) {
  await load(true);
  if (!rbac.allows(who && who.role, "service:write")) {
    return { ok: false, status:403, permission: "service:write",
      error: "this role may not register a service provider" };
  }
  const body = input && typeof input === "object" ? input : {};
  const name = text(body.name || body.company, 160);
  if (name.length < 2) return { ok: false, error: "a provider needs its name" };
  const country = text(body.country, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return { ok: false, error: "a country is two letters: IR, AE, TR…" };
  const allowedKinds = (Array.isArray(allowed) ? allowed : []).map(function (one) {
    return text(one, 40).toLowerCase();
  }).filter(Boolean);
  const kinds = list(body.kinds, 40, allowedKinds.length || 20).map(function (one) {
    return one.toLowerCase();
  });
  if (!kinds.length) {
    return { ok: false, error: "a provider names at least one capability: " +
      (allowedKinds.length ? allowedKinds.join(", ") : "a service kind") };
  }
  const unknown = kinds.filter(function (one) {
    return allowedKinds.indexOf(one) === -1;
  });
  if (unknown.length) {
    return { ok: false, error: "a provider kind is one of: " + allowedKinds.join(", ") +
      " (" + unknown.join(", ") + " is not)" };
  }
  /* The category fields of this provider: only the fields of its own kinds and
     each value under its rule. */
  const details = detailsOf(body.details, kinds);
  if (!details.ok) return { ok: false, error: details.error };
  const licence = body.licence && typeof body.licence === "object" ? body.licence : {};
  const number = text(licence.number || body.licenceNumber, 80);
  if (number.length < 2) return { ok: false, error: "a provider needs its licence number" };
  const validUntil = text(licence.validUntil || body.licenceValidUntil, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    return { ok: false, error: "the licence validity is a date: YYYY-MM-DD" };
  }
  const contactBody = body.contact && typeof body.contact === "object" ? body.contact : {};
  const email = text(contactBody.email || body.email, 160).toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "the contact e-mail is not a valid address" };
  }
  const ratingWanted = body.rating === undefined || body.rating === "" ? 0 : Number(body.rating);
  if (!isFinite(ratingWanted) || ratingWanted < 0 || ratingWanted > 5) {
    return { ok: false, error: "the rating is a number between 0 and 5" };
  }

  const twin = Array.from(providers.values()).filter(function (one) {
    return keyOf(one.name) === keyOf(name) && one.country === country;
  })[0];
  if (twin) {
    return { ok: false, duplicate: true, status: 409,
      error: "this provider is already in the registry (" + twin.id + ")" };
  }

  const at = nowMs();
  const by = text(body.by || (who && who.id), 80) || "owner";
  const record = {
    id: idOf(),
    name: name,
    country: country,
    kinds: kinds,
    licence: { number: number, validUntil: validUntil },
    details: details.details,
    contact: { name: text(contactBody.name, 120), email: email,
      phone: text(contactBody.phone || body.phone, 40) },
    rating: ratingWanted,
    created: at,
    updated: at,
    createdBy: by,
    history: [{ at: at, by: by, note: "the provider was registered" }]
  };
  const audit = [{ action: "provider.create", recordTable: "providers",
    recordId: record.id, actor: by, role: text(who && who.role, 40) || "owner",
    after: { name: name, country: country, kinds: kinds, licence: validUntil },
    note: name }];
  await save(record, audit);
  return { ok: true, provider: view(record, who, at), storage: mode(), audit: audit };
}

/* The providers a role may read, narrowed by the category, the country or the
   transport mode the filter names. A filter never widens what the role may
   read; a kind or a mode outside the lists is refused, never ignored. */
async function listProviders(who, input, allowed) {
  await load();
  if (!rbac.allows(who && who.role, "service:read")) {
    return { ok: false, status: 403, permission: "service:read",
      error: "this role may not read the service providers" };
  }
  const q = input && typeof input === "object" ? input : {};
  const kind = text(q.kind, 40).toLowerCase();
  const allowedKinds = (Array.isArray(allowed) ? allowed : []).map(function (one) {
    return text(one, 40).toLowerCase();
  }).filter(Boolean);
  if (kind && allowedKinds.length && allowedKinds.indexOf(kind) === -1) {
    return { ok: false, status: 400, error: "a provider kind is one of: " + allowedKinds.join(", ") };
  }
  const country = text(q.country, 2).toUpperCase();
  if (q.country && !/^[A-Z]{2}$/.test(country)) {
    return { ok: false, status: 400, error: "a country is two letters: IR, AE, TR…" };
  }
  const travel = text(q.mode, 20).toLowerCase();
  if (travel && MODES.indexOf(travel) === -1) {
    return { ok: false, status: 400, error: "a transport mode is one of: " + MODES.join(", ") };
  }
  const at = nowMs();
  const all = Array.from(providers.values()).sort(function (left, right) {
    return String(left.name).localeCompare(String(right.name));
  }).filter(function (one) {
    if (kind && (one.kinds || []).indexOf(kind) === -1) return false;
    if (country && one.country !== country) return false;
    if (travel && modesOf((one.details || {}).modes).indexOf(travel) === -1) return false;
    return true;
  });
  return { ok: true, storage: mode(), filters: { kind: kind, country: country, mode: travel },
    providers: all.map(function (one) {
      return view(one, who, at);
    }) };
}

/* The public profile of the providers: read without a session, by id or by
   the category, the country and the transport mode, and only the allow-list
   of publicView — never a contact, an e-mail or a phone. */
async function publicRead(input) {
  await load();
  const q = input && typeof input === "object" ? input : {};
  const at = nowMs();
  const id = text(q.id, 80);
  if (id) {
    const found = providers.get(id);
    if (!found) return { ok: false, status: 404, error: "unknown provider" };
    return { ok: true, storage: mode(), provider: publicView(found, at) };
  }
  const kind = text(q.kind, 40).toLowerCase();
  const country = text(q.country, 2).toUpperCase();
  if (q.country && !/^[A-Z]{2}$/.test(country)) {
    return { ok: false, status: 400, error: "a country is two letters: IR, AE, TR…" };
  }
  const travel = text(q.mode, 20).toLowerCase();
  if (travel && MODES.indexOf(travel) === -1) {
    return { ok: false, status: 400, error: "a transport mode is one of: " + MODES.join(", ") };
  }
  const rows = Array.from(providers.values()).filter(function (one) {
    if (kind && (one.kinds || []).indexOf(kind) === -1) return false;
    if (country && one.country !== country) return false;
    if (travel && modesOf((one.details || {}).modes).indexOf(travel) === -1) return false;
    return true;
  }).sort(function (left, right) {
    return String(left.name).localeCompare(String(right.name));
  });
  return { ok: true, storage: mode(), count: rows.length,
    filters: { kind: kind, country: country, mode: travel },
    providers: rows.slice(0, 200).map(function (one) { return publicView(one, at); }) };
}

async function find(id) {
  await load();
  return providers.get(text(id, 80)) || null;
}

function forget() {
  providers.clear();
}

module.exports = { PREFIX: PREFIX, PRIVATE_ROLES: PRIVATE_ROLES, MODES: MODES,
  CATEGORY_FIELDS: CATEGORY_FIELDS, mode: mode,
  attach: attach, load: load, view: view, publicView: publicView, create: create,
  list: listProviders, publicRead: publicRead, detailsOf: detailsOf,
  find: find, forget: forget };
