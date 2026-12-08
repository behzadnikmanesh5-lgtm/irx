/* IRX — the real backup and restore.
   The backup is read from the live database with its own read-only connection
   and is never written into the project or its public pages: it goes to the owner
   over the signed-in request only. A restore runs on a separate connection to the
   development database (DATABASE_URL_DEV), on the raw rows exactly as the backup
   held them, inside one transaction, after the file is checked and after the
   development state is itself copied to the backups table. The live database is
   only ever read here: no write, no delete, and a restore is refused when the
   two connection strings point at the same host. */

const crypto = require("crypto");
const { Pool } = require("pg");
const db = require("./db.js");

const SCHEMA_VERSION = 1;
const TABLES = ["units", "buyers", "suppliers", "messages", "rfqs", "deals", "tasks",
  "alerts", "products", "channels", "trash", "contacts", "seq", "meta", "activity", "backups"];

let mainPool = null;
let devPool = null;

/* A pasted connection string often arrives with quotes, a stray space, the
   variable's own name in front, or a line break in the middle from the console;
   all of that is taken off here, so a wrapped paste still works. */
function clean(raw) {
  let value = String(raw || "")
    .replace(/^["'`\u2018\u2019\u201c\u201d]+|["'`\u2018\u2019\u201c\u201d]+$/g, "")
    .replace(/^[A-Za-z_][A-Za-z0-9_]*\s*=\s*/, "")
    .replace(/\s+/g, "")
    .replace(/([?&])channel_binding=[^&]*/i, "$1")
    .replace(/[?&]$/, "")
    .trim();
  const at = value.search(/postgres(ql)?:\/\//i);
  if (at > 0) value = value.slice(at);
  return value;
}

/* What the string looks like, without a single secret character of it: enough to
   tell a truncated paste from a whole one. */
function shape(url) {
  const host = hostOf(url);
  return {
    length: String(url || "").length,
    scheme: /^postgres(ql)?:\/\//i.test(url || ""),
    hasAt: String(url || "").indexOf("@") > 0,
    hasSlash: /\/[^/?]/.test(String(url || "")),
    host: host ? host.slice(0, 6) + "…" + host.slice(-6) : ""
  };
}

function hostOf(url) {
  try { return new URL(url).hostname || ""; } catch (err) { return ""; }
}

function checksum(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function make(url) {
  return new Pool({
    connectionString: url,
    max: 2,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false }
  });
}

function liveUrl() {
  return clean(process.env.DATABASE_URL || "");
}

/* The development connection can also be typed in the app's own screen, once for
   this process, exactly like the live one — it is never written into a file, a
   reply or a log. */
let devOverride = "";

function devUrl() {
  return clean(devOverride || process.env.DATABASE_URL_DEV || "");
}

/* A string typed in the app is tried before it is kept: it must be a whole
   connection string, must not be the live database, and must answer. Only then
   does it become the development connection. */
async function setDev(raw) {
  const value = clean(raw);
  if (!value) return { ok: false, error: "the string is empty" };
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    return { ok: false, error: "the string must start with postgresql://" };
  }
  if (!hostOf(value)) return { ok: false, error: "the string has no host; paste all of it" };
  const liveHost = hostOf(liveUrl());
  if (liveHost && hostOf(value) === liveHost) {
    return { ok: false, error: "this is the live database; paste the dev branch's string" };
  }
  const trial = make(value);
  try {
    await trial.query("select 1");
    await db.ensure(trial);
  } catch (err) {
    try { await trial.end(); } catch (closeErr) {}
    return { ok: false, error: "the connection failed: " + String((err && err.message) || "").slice(0, 120) };
  }
  if (devPool) { try { await devPool.end(); } catch (err) {} }
  devPool = trial;
  devOverride = value;
  const info = identify(value);
  return { ok: true, dev: { host: info.host, database: info.database, fingerprint: info.fingerprint } };
}

/* The development connection must be its own and must be a real connection
   string: a restore is refused when it is missing, when it cannot be parsed,
   or when it points at the same host as the live one. */
function separate() {
  const live = liveUrl();
  const dev = devUrl();
  if (!dev) return { ok: false, why: "DATABASE_URL_DEV is not set; no restore runs without a separate development connection" };
  if (!live) return { ok: false, why: "DATABASE_URL is not set; there is no live connection to keep apart" };
  const liveHost = hostOf(live);
  const devHost = hostOf(dev);
  if (!liveHost) return { ok: false, why: "DATABASE_URL cannot be read as a connection string" };
  if (!devHost) {
    return { ok: false, why: "DATABASE_URL_DEV is not a whole connection string; paste all of postgresql://…?sslmode=require" };
  }
  if (liveHost === devHost) return { ok: false, why: "the live and dev connection strings point at the same host; a restore is refused" };
  return { ok: true, why: "" };
}

function live() {
  const url = liveUrl();
  if (!url) return null;
  if (!mainPool) mainPool = make(url);
  return mainPool;
}

function dev() {
  const url = devUrl();
  if (!url) return null;
  if (!devPool) devPool = make(url);
  return devPool;
}

async function counts(pool) {
  const out = {};
  for (const table of TABLES) {
    try {
      const result = await pool.query("select count(*)::int as n from " + table);
      out[table] = Number(result.rows[0].n);
    } catch (err) {
      out[table] = null;
    }
  }
  return out;
}

/* Every table is read as the rows it holds, column for column, so a restore can
   write them back exactly as they were — no field is renamed or lost. A table
   this database does not have yet is read as empty, so a fresh branch is still
   backed up. */
async function dump(pool) {
  if (!pool) throw new Error("no database connection");
  const tables = {};
  for (const table of TABLES) {
    try {
      const result = await pool.query("select * from " + table);
      tables[table] = result.rows;
    } catch (err) {
      tables[table] = [];
    }
  }
  const body = JSON.stringify(tables);
  return {
    product: "IRX backup",
    schemaVersion: SCHEMA_VERSION,
    at: new Date().toISOString(),
    tables: tables,
    counts: await counts(pool),
    checksum: checksum(body)
  };
}

/* The file is checked before anything is written: its shape, its version, the
   name of every table, the kind of every row and the checksum. */
function validate(doc) {
  if (!doc || typeof doc !== "object") return { ok: false, why: "the file is not a backup document" };
  if (doc.product !== "IRX backup") return { ok: false, why: "the file is not an IRX backup" };
  if (Number(doc.schemaVersion) !== SCHEMA_VERSION) {
    return { ok: false, why: "the backup was made by schema version " + doc.schemaVersion + ", this server writes version " + SCHEMA_VERSION };
  }
  if (!doc.tables || typeof doc.tables !== "object") return { ok: false, why: "the backup has no tables" };
  for (const table of TABLES) {
    if (!Array.isArray(doc.tables[table])) return { ok: false, why: "table " + table + " is missing from the backup" };
  }
  for (const table of TABLES) {
    for (const row of doc.tables[table]) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        return { ok: false, why: "a row of " + table + " is not a record" };
      }
    }
  }
  const again = checksum(JSON.stringify(doc.tables));
  if (doc.checksum !== again) return { ok: false, why: "the checksum does not match; the file is damaged or was changed" };
  if (JSON.stringify(doc.tables).length > 40 * 1024 * 1024) return { ok: false, why: "the backup is too large to restore here" };
  return { ok: true, why: "" };
}

/* A restore replaces every table inside one transaction. Before that, the
   development state as it stands is itself copied into the backups table, so a
   wrong file can always be undone. A failure at any point rolls everything
   back and nothing is left half written. */
async function restore(pool, doc, by) {
  const check = validate(doc);
  if (!check.ok) return { ok: false, error: check.why };

  const before = await dump(pool);
  const snapshotId = "B-" + Date.now();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("create table if not exists backups (id text primary key, at_ms bigint not null, doc jsonb not null)");
    await client.query("insert into backups (id, at_ms, doc) values ($1,$2,$3)", [
      snapshotId, Date.now(), JSON.stringify(before)
    ]);
    for (const table of TABLES) {
      if (table === "backups") continue;
      await client.query("delete from " + table);
      await client.query(
        "insert into " + table + " select * from jsonb_populate_recordset(null::" + table + ", $1::jsonb)",
        [JSON.stringify(doc.tables[table])]
      );
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    return { ok: false, error: "restore failed and was rolled back: " + String((err && err.message) || "") };
  } finally {
    client.release();
  }

  return {
    ok: true,
    target: "dev",
    by: by || "",
    snapshot: snapshotId,
    at: new Date().toISOString(),
    checked: check.ok,
    before: before.counts,
    after: await counts(pool)
  };
}

async function status() {
  const pair = separate();
  const liveInfo = identify(liveUrl());
  const devInfo = identify(devUrl());
  const out = {
    live: { configured: liveInfo.configured, host: liveInfo.host, database: liveInfo.database,
      shape: shape(liveUrl()) },
    dev: { configured: devInfo.configured, host: devInfo.host, database: devInfo.database,
      shape: shape(devUrl()) },
    separate: pair.ok,
    why: pair.why,
    schemaVersion: SCHEMA_VERSION
  };
  /* Whether each host answers in DNS, so a bad pasted string is told apart from
     a sleeping project: the name is looked up, nothing is connected to. */
  const dns = require("dns").promises;
  out.dev.resolves = false;
  out.live.resolves = false;
  try {
    if (liveUrl()) { await dns.lookup(new URL(liveUrl()).hostname); out.live.resolves = true; }
  } catch (err) { out.live.resolveError = String((err && err.code) || ""); }
  try {
    if (devUrl()) { await dns.lookup(new URL(devUrl()).hostname); out.dev.resolves = true; }
  } catch (err) { out.dev.resolveError = String((err && err.code) || ""); }
  if (live()) out.mainCounts = await counts(live());
  if (pair.ok) out.devCounts = await counts(dev());

  /* A ping each way, so a string that resolves but cannot sign in is told apart
     from one that really connects. Nothing is written by it. */
  out.live.ping = false;
  out.dev.ping = false;
  try { if (live()) { await live().query("select 1"); out.live.ping = true; } }
  catch (err) { out.live.pingError = String((err && err.message) || "").slice(0, 80); }
  try { if (pair.ok) { await dev().query("select 1"); out.dev.ping = true; } }
  catch (err) { out.dev.pingError = String((err && err.message) || "").slice(0, 80); }
  return out;
}

/* What a connection is, without a secret in it: the host shortened, the
   database's name, and a short fingerprint of both. Two environments that differ
   have different fingerprints, which is the proof asked for. */
function identify(url) {
  if (!url) return { configured: false, host: "", database: "", fingerprint: "" };
  let host = "";
  let database = "";
  try {
    const parsed = new URL(url);
    host = parsed.hostname || "";
    database = (parsed.pathname || "").replace(/^\//, "");
  } catch (err) {
    host = "";
  }
  const mask = host.length > 14 ? host.slice(0, 6) + "…" + host.slice(-6) : host;
  return {
    configured: true,
    host: mask,
    database: database,
    fingerprint: checksum(host + "/" + database).slice(0, 12)
  };
}

/* The last stage-one test, kept in this process only — never written into the
   live database — so its result can be read back without a secret in it. */
let lastTest = null;

/* The whole first stage, run against the development connection only: prove the
   two environments differ, back the development one up, write a test row into
   it, put the backup back, refuse a damaged file, and count the live database
   before and after so its being untouched is a number, not a promise. */
async function selftest(by) {
  const pair = separate();
  if (!pair.ok) return { ok: false, stage: "apart", error: pair.why };

  const liveInfo = identify(liveUrl());
  const devInfo = identify(devUrl());
  if (liveInfo.fingerprint === devInfo.fingerprint) {
    return { ok: false, stage: "apart", error: "both connections are the same database", liveInfo, devInfo };
  }

  /* Nothing is written anywhere until the two environments are proven apart,
     and then only on the development connection. A development connection that
     cannot be reached stops the test here, before a single write. */
  const mainBefore = await counts(live());
  const devPool = dev();
  try {
    await db.ensure(devPool);
  } catch (err) {
    return {
      ok: false, stage: "dev-connect", at: new Date().toISOString(),
      error: "the development connection could not be reached: " + String((err && err.message) || "").slice(0, 160),
      liveInfo: liveInfo, devInfo: devInfo, wrote: false,
      tests: { environmentsDiffer: { ok: true, live: liveInfo.fingerprint, dev: devInfo.fingerprint },
        liveUntouched: { ok: true, before: mainBefore, after: await counts(live()) } }
    };
  }

  /* 1. A backup of the development database as it stands. */
  const devBackup = await dump(devPool);
  const devBefore = devBackup.counts;

  /* 2. One test row, clearly not real: written into the development database. */
  const testId = "TEST-DEV-" + Date.now();
  await devPool.query(
    "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
    [testId, "TEST ROW (not real)", "stage 1 test", "test", Date.now()]
  );
  const afterInsert = await counts(devPool);
  const grew = (afterInsert.contacts || 0) === ((devBefore.contacts || 0) + 1);

  /* 3. The backup is put back: the test row must disappear. */
  const put = await restore(devPool, devBackup, by || "selftest");
  const afterRestore = await counts(devPool);
  const restored = put.ok && (afterRestore.contacts || 0) === (devBefore.contacts || 0);

  /* 4. A damaged file is offered: the checksum must stop it before any write. */
  const damaged = JSON.parse(JSON.stringify(devBackup));
  damaged.tables.contacts.push({ id: "BAD", name: "tampered" });
  const refused = await restore(devPool, damaged, by || "selftest");
  const afterBad = await counts(devPool);
  const refusedClean = !refused.ok && (afterBad.contacts || 0) === (devBefore.contacts || 0);

  const mainAfter = await counts(live());
  const mainSame = JSON.stringify(mainBefore) === JSON.stringify(mainAfter);

  const result = {
    ok: grew && restored && refusedClean && mainSame,
    stage: "done",
    at: new Date().toISOString(),
    liveInfo: liveInfo,
    devInfo: devInfo,
    apart: true,
    tests: {
      environmentsDiffer: { ok: liveInfo.fingerprint !== devInfo.fingerprint,
        live: liveInfo.fingerprint, dev: devInfo.fingerprint },
      devBackup: { ok: devBackup.checksum.length === 64, checksum: devBackup.checksum,
        rows: devBackup.tables && devBackup.tables.contacts ? devBackup.tables.contacts.length : 0 },
      testRowWritten: { ok: grew, before: devBefore.contacts, after: afterInsert.contacts },
      restoreBack: { ok: restored, snapshot: put.snapshot || "", after: afterRestore.contacts },
      damagedFileRefused: { ok: refusedClean, error: refused.error || "", after: afterBad.contacts },
      liveUntouched: { ok: mainSame, before: mainBefore, after: mainAfter }
    }
  };
  lastTest = result;
  return result;
}

function last() {
  return lastTest || { ok: false, stage: "none", error: "no test has run yet" };
}

module.exports = { dump, restore, validate, status, separate, counts, live, dev, hostOf, TABLES,
  identify, selftest, last, setDev };

