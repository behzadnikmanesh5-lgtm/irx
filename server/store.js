/* IRX — the central store. Postgres when DATABASE_URL is set, an in-memory
   copy otherwise. The API always edits one document, and every change bumps the
   version so a client can tell whether it is looking at fresh data. */

const { irxSeedState } = require("../irx-data.js");
const { applyAction, submitRFQ } = require("./actions.js");
const telegram = require("./telegram.js");
const translate = require("./translate.js");
const db = require("./db.js");

let mode = "memory";
let doc = null;
let version = 1;
let pool = null;
let reason = "";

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

async function init() {
  const url = process.env.DATABASE_URL;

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

module.exports = {
  init: init,
  act: act,
  intake: intake,
  send: send,
  incoming: incoming,
  reset: reset,
  snapshot: snapshot
};
