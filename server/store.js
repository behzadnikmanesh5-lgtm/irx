/* IRX — the central store. Postgres when DATABASE_URL is set, an in-memory
   copy otherwise. The API always edits one document, and every change bumps the
   version so a client can tell whether it is looking at fresh data. */

const { irxSeedState } = require("../irx-data.js");
const { applyAction, submitRFQ } = require("./actions.js");
const showcase = require("./showcase.js");
const telegram = require("./telegram.js");
const translate = require("./translate.js");
const db = require("./db.js");

let mode = "memory";
let doc = null;
let version = 1;
let pool = null;
let reason = "";
/* A connection string entered in the app itself, once, for this process. */
let override = "";

/* Why the connection failed, in one word, so it can be shown safely without
   exposing a host, a user or a driver's message. */
function why(err) {
  const text = String((err && err.message) || "");
  if (/ETIMEDOUT|timed out|timeout/i.test(text)) return "timeout";
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo|dns/i.test(text)) return "dns";
  if (/certificate|TLS|SSL|self.signed/i.test(text)) return "tls";
  if (/SASL|password|authentication|role .* does not exist/i.test(text)) return "credentials";
  if (/ECONNREFUSED|refused/i.test(text)) return "refused";
  return "unknown";
}

/* A pasted connection string often arrives with quotes, a stray space or the
   variable's own name in front, and a copy from Neon's psql tab as
   `psql 'postgresql://…'`; those are taken off here, and the string is taken
   from where the scheme begins, so a paste is not refused for its wrapper. */
function normalise(raw) {
  let value = String(raw || "").trim()
    .replace(/^["'`\u2018\u2019\u201c\u201d]+|["'`\u2018\u2019\u201c\u201d]+$/g, "")
    .replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, "")
    .trim();
  if (!value) return "";
  const at = value.search(/postgres(ql)?:\/\//i);
  if (at > 0) value = value.slice(at);
  value = value.replace(/["'`\u2018\u2019\u201c\u201d;\\s]+$/g, "").trim();
  /* `channel_binding=require` is for clients that implement it; the driver here
     does not, and Neon puts it in the copy, so it is taken off rather than
     letting the sign-in fail on it. */
  value = value.replace(/([?&])channel_binding=[^&]*/i, "$1").replace(/[?&]$/, "");
  if (/^postgres(ql)?:\/\//i.test(value)) return value;
  /* The scheme is often left off when a host is pasted; it is put back rather
     than refusing the connection for it. */
  if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?(\/|\?|$)/i.test(value)) {
    return "postgresql://" + value;
  }
  return value;
}

function databaseUrl() {
  return normalise(override || process.env.DATABASE_URL || "");
}

async function init() {
  const url = databaseUrl();

  if (url) {
    try {
      const { Pool } = require("pg");
      pool = new Pool({
        connectionString: url,
        max: 4,
        ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }
      });

      await db.ensure(pool);

      if (await db.isEmpty(pool)) {
        await db.seed(pool);
      }

      doc = await db.read(pool);
      version = await db.readVersion(pool);
      mode = "postgres";
    } catch (err) {
      console.error("[irx] database unavailable, falling back to memory:", err.message);
      if (pool) {
        try {
          await pool.end();
        } catch (closeErr) {
          /* nothing else to do */
        }
      }
      pool = null;
      mode = "memory";
      reason = why(err);
    }
  }

  if (!doc) {
    doc = irxSeedState();
    version = 1;
  }

  if (!Array.isArray(doc.messages)) doc.messages = [];

  return { mode: mode, version: version, reason: reason };
}

async function reload() {
  if (!pool) return;
  try {
    doc = await db.read(pool);
  } catch (err) {
    console.error("[irx] reload failed:", err.message);
  }
}

async function persist(full) {
  if (!pool) return;

  const client = await pool.connect();
  try {
    await client.query("begin");
    await db.write(client, doc, Boolean(full));
    await db.writeVersion(client, version);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

async function commit(full) {
  version += 1;
  try {
    await persist(full);
    return { ok: true };
  } catch (err) {
    console.error("[irx] write failed:", err.message);
    await reload();
    return { ok: false, error: "database write failed" };
  }
}

function snapshot() {
  return { storage: mode, version: version, data: doc, reason: reason };
}

async function act(action) {
  const result = applyAction(doc, action);
  if (!result.ok) return result;

  const saved = await commit(false);
  if (!saved.ok) return saved;

  return { ok: true, id: result.id || null, version: version, data: doc };
}

async function intake(payload) {
  const result = submitRFQ(doc, payload);
  if (!result.ok) return result;

  const saved = await commit(false);
  if (!saved.ok) return saved;

  return { ok: true, id: result.id, version: version };
}

async function reset() {
  doc = irxSeedState();
  await commit(true);
  return snapshot();
}

/* The supplier's own file number, counted in the document like every other
   record's number, so two devices cannot hand out the same one after a reload. */
function nextNumber(kind) {
  if (!doc.seq) doc.seq = {};
  doc.seq[kind] = (doc.seq[kind] || 0) + 1;
  return doc.seq[kind];
}

/* A supplier registers a product in a short form. A product and a country of
   origin are enough to open a file; the same product from the same way back is
   the file already here, not a second one; and nothing is published until the
   owner approves it. The answer carries only the public words, never the private
   way back to the supplier. */
async function registerSupplier(payload) {
  const result = showcase.registration(payload);
  if (!result.ok) return result;
  const record = result.record;
  if (!Array.isArray(doc.intake)) doc.intake = [];
  const twin = showcase.duplicate(doc.intake, record);
  if (twin) {
    return { ok: false, duplicate: true, error: "this product is already in a supplier file",
      code: twin.code || "" };
  }
  record.id = "SUP-INT-" + Date.now();
  record.code = "IRX-SUP-" + String(nextNumber("supplierFile")).padStart(6, "0");
  record.at = Date.now();
  doc.intake.unshift(record);
  doc.intake = doc.intake.slice(0, 500);

  const saved = await commit(false);
  if (!saved.ok) return saved;

  return { ok: true, code: record.code, product: record.product, country: record.country,
    status: record.status };
}

async function send(payload) {
  if (!Array.isArray(doc.messages)) doc.messages = [];
  const body = payload || {};
  const message = {
    id: "MSG-" + Date.now(),
    dir: "out",
    at: Date.now(),
    fa: String(body.fa || "").slice(0, 4000),
    en: String(body.en || "").slice(0, 4000),
    buyer: String(body.buyer || "").slice(0, 160),
    read: true
  };

  doc.messages.unshift(message);
  doc.messages = doc.messages.slice(0, 80);

  let sent = false;
  if (body.chat && telegram.configured()) {
    try {
      await telegram.send(body.chat, message.en || message.fa);
      sent = true;
    } catch (err) {
      console.error("[irx] telegram send failed:", err.message);
    }
  }

  const saved = await commit(false);
  if (!saved.ok) return saved;

  return { ok: true, id: message.id, sent: sent, at: message.at };
}

async function incoming(payload) {
  if (!Array.isArray(doc.messages)) doc.messages = [];
  const body = payload || {};
  const text = String(body.text || "").slice(0, 4000);
  if (!text) return { ok: false, error: "empty message" };

  const en = await translate.toEnglish(text);
  const message = {
    id: "MSG-" + Date.now(),
    dir: "in",
    at: body.at || Date.now(),
    fa: text,
    en: en,
    buyer: String(body.name || "").slice(0, 160),
    read: false
  };

  doc.messages.unshift(message);
  doc.messages = doc.messages.slice(0, 80);

  const saved = await commit(false);
  if (!saved.ok) return saved;

  return { ok: true, id: message.id, en: en };
}

/* A connection string the owner types in the app's own screen, so it never has to
   be pasted into a key. It is tried at once; only a working one is kept, and it
   is never written to a file or logged. */
async function connectWith(raw) {
  const cleaned = normalise(raw);
  if (!cleaned || !/^postgres(ql)?:\/\//i.test(cleaned)) {
    return { ok: false, error: "the string must start with postgresql:// (a host alone is made into one)" };
  }
  if (pool) {
    try { await pool.end(); } catch (err) { /* nothing to do */ }
    pool = null;
  }
  override = cleaned;
  const info = await init();
  if (info.mode !== "postgres") {
    override = "";
    return { ok: false, error: info.reason || "the connection failed" };
  }
  const snap = snapshot();
  return {
    ok: true,
    storage: info.mode,
    version: info.version,
    buyers: (snap.data.buyers || []).length,
    suppliers: (snap.data.suppliers || []).length
  };
}

module.exports = {
  init: init,
  act: act,
  intake: intake,
  registerSupplier: registerSupplier,
  send: send,
  incoming: incoming,
  reset: reset,
  snapshot: snapshot,
  connectWith: connectWith
};
