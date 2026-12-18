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

async function listProviders(who) {
  await load();
  if (!rbac.allows(who && who.role, "service:read")) {
    return { ok: false, status: 403, permission: "service:read",
      error: "this role may not read the service providers" };
  }
  const at = nowMs();
  const all = Array.from(providers.values()).sort(function (left, right) {
    return String(left.name).localeCompare(String(right.name));
  });
  return { ok: true, storage: mode(), providers: all.map(function (one) {
    return view(one, who, at);
  }) };
}

async function find(id) {
  await load();
  return providers.get(text(id, 80)) || null;
}

function forget() {
  providers.clear();
}

module.exports = { PREFIX: PREFIX, PRIVATE_ROLES: PRIVATE_ROLES, mode: mode,
  attach: attach, load: load, view: view, create: create, list: listProviders,
  find: find, forget: forget };
