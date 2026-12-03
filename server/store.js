/* IRX — the central store. Postgres when DATABASE_URL is set, an in-memory
   copy otherwise. The API always edits one document, and every change bumps the
   version so a client can tell whether it is looking at fresh data. */

const { irxSeedState } = require("../irx-data.js");
const { applyAction, submitRFQ } = require("./actions.js");
const db = require("./db.js");

let mode = "memory";
let doc = null;
let version = 1;
let pool = null;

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
    }
  }

  if (!doc) {
    doc = irxSeedState();
    version = 1;
  }

  return { mode: mode, version: version };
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
  return { storage: mode, version: version, data: doc };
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

module.exports = {
  init: init,
  act: act,
  intake: intake,
  reset: reset,
  snapshot: snapshot
};
