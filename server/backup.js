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
const store = require("./store.js");
const vault = require("./mfaVault.js");
const localdemo = require("./localdemo.js");

const SCHEMA_VERSION = 1;
const TABLES = ["units", "buyers", "suppliers", "messages", "rfqs", "deals", "tasks",
  "alerts", "products", "channels", "trash", "contacts", "suppliers_intake", "seq",
  "meta", "activity", "backups"];

/* The tables the migration adds. A backup must carry them the day they exist,
   and must not fail the day they do not: so they are read only when the
   database says they are there, and written back only when they are there. The
   list is the migration's own list, in one place, so the two cannot drift. */
const OPTIONAL = ["requests", "request_suppliers", "offers", "negotiations",
  "negotiation_events", "documents", "document_versions", "contracts", "inspections",
  "shipments", "commission_agreements", "commission_payments", "audit_event", "outbox",
  "roles", "users", "sessions",
  /* The reverse buying auction: a bid is a version, never an overwrite. */
  "auctions", "auction_participants", "auction_rounds", "auction_bids",
  "auction_bid_versions", "auction_events", "auction_evaluations",
  /* Market intelligence: a price is a record, never a cell. */
  "market_sources", "market_prices", "market_price_versions", "market_analysis",
  "market_alerts", "market_ingest_log"];

/* The order a restore writes in: a parent before its child, so a foreign key
   always has its row; and the order it clears in, exactly the other way, so no
   child is left pointing at a row that was already deleted. A restore that
   cleared a parent first would stop on its own key and roll back - which is
   safe, but it means no restore ever runs. */
function orderForRestore(list) {
  const tables = Array.isArray(list) ? list.slice() : [];
  return { inserts: tables.slice(), deletes: tables.slice().reverse() };
}

/* Which tables this backup covers, given the tables the database really has:
   every required table, and the optional ones that exist. A pure function, so a
   test can prove it without a database. */
function tablesFor(present) {
  const there = Array.isArray(present) ? present : [];
  return TABLES.concat(OPTIONAL.filter(function (table) {
    return there.indexOf(table) !== -1;
  }));
}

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
    host: host ? host.slice(0, 6) + "…" + host.slice(-6) : "",
    looks: looks(url)
  };
}

function hostOf(url) {
  try { return new URL(url).hostname || ""; } catch (err) { return ""; }
}

function checksum(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

/* The signature is a key of its own, kept outside the backup and read from the
   app's key card: a file that carried its own key would prove nothing, because
   whoever changed the file could sign it again. The value of the key is never
   written into a reply, a log or a file. A short key is refused rather than
   used: a signature with four characters is not a signature. */
const MIN_KEY = 32;

function signKey() {
  return String(process.env.BACKUP_SIGNING_KEY || "").trim();
}

function signing() {
  const key = signKey();
  if (key.length < MIN_KEY) return false;
  if (process.env.IRX_ENV === "production" && localdemo.isDemoSecret(key)) return false;
  return true;
}

function signatureOf(text) {
  const key = signKey();
  if (!key) return "";
  if (process.env.IRX_ENV === "production" && localdemo.isDemoSecret(key)) return "";
  return crypto.createHmac("sha256", key).update(String(text)).digest("hex");
}

/* A signature is compared without a shortcut that would let a wrong one pass: the
   length is checked, then every byte is compared in constant time. */
function sameSignature(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length || !a.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function make(url) {
  return new Pool({
    connectionString: url,
    max: 2,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false
      : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
  });
}

function liveUrl() {
  /* A preview never reads the live database, and an invalid or contradicted
     environment reads and writes nothing at all: a copy of live records in a test
     is the same mistake as a write there, only quieter. Closed: no live connection. */
  const env = store.environment();
  if (env.sandboxed || env.blocked) return "";
  return clean(process.env.DATABASE_URL || "");
}

/* The development connection can also be typed in the app's own screen, once for
   this process, exactly like the live one — it is never written into a file, a
   reply or a log. */
let devOverride = "";

function devUrl() {
  /* An invalid environment opens no connection, development one included: a
     blocked process has no database of any kind. */
  if (store.environment().blocked) return "";
  return clean(devOverride || process.env.DATABASE_URL_DEV || "");
}

/* A string typed in the app is tried before it is kept: it must be a whole
   connection string, must not be the live database, and must answer. Only then
   does it become the development connection. */
async function setDev(raw) {
  /* A blocked environment opens nothing: not even a string typed for the dev
     connection, because it would be a connection and a blocked environment has
     none. */
  if (store.environment().blocked) {
    return { ok: false, error: "IRX_ENV is " + store.environment().mode + ": nothing is opened" };
  }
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
    if (String(err && err.missing || "").length) {
      try { await trial.end(); } catch (closeErr) {}
      return { ok: false, error: "the database schema is not ready: " +
        String((err && err.message) || "").slice(0, 120) };
    }
    try { await trial.end(); } catch (closeErr) {}
    return { ok: false, error: "the connection failed: " + String((err && err.message) || "").slice(0, 120) };
  }
  if (devPool) { try { await devPool.end(); } catch (err) {} }
  devPool = trial;
  devOverride = value;
  const info = identify(value);
  return { ok: true, dev: { host: info.host, database: info.database, fingerprint: info.fingerprint } };
}

/* What a pasted value looks like, in one word and without a character of it, so
   a half copy is named instead of only refused: the whole string, one whose
   `postgresql://` was left out, one that starts at the host (the copy lost
   `user:password@`), a psql line, a single word, or something else. */
function looks(url) {
  const text = String(url || "");
  if (!text) return "empty";
  if (/^postgres(ql)?:\/\//i.test(text)) {
    if (text.indexOf("@") < 0) return "no-credentials";
    return hostOf(text) ? "whole" : "no-host";
  }
  if (/^https?:\/\//i.test(text)) return "web-address";
  if (/^psql\b/i.test(text)) return "psql-line";
  if (text.indexOf("@") > 0) return "no-scheme";
  if (/^[A-Za-z0-9_.-]+\//.test(text)) return "host-and-database";
  if (/^[A-Za-z0-9_.-]+$/.test(text)) return "one-word";
  return "not-a-string";
}

const LOOK_WHY = {
  empty: "DATABASE_URL_DEV is empty",
  "no-credentials": "DATABASE_URL_DEV has postgresql:// but no user:password@; copy the string again with Neon's Copy button",
  "no-host": "DATABASE_URL_DEV has no host after the @; paste all of it",
  "no-scheme": "DATABASE_URL_DEV has user:password@ but not postgresql://; paste all of it",
  "web-address": "a web page address was pasted, not a connection string; in Neon open Connect and press the Copy button beside the string",
  "psql-line": "a psql command was pasted; copy the connection string itself, not the psql line",
  "host-and-database": "DATABASE_URL_DEV starts at the host, so the copy lost postgresql://user:password@; in Neon press the string's Copy button rather than selecting it by hand",
  "one-word": "DATABASE_URL_DEV is a single word, not a connection string",
  "not-a-string": "DATABASE_URL_DEV is not a connection string"
};

/* The development connection must be its own and must be a real connection
   string: a restore is refused when it is missing, when it cannot be parsed,
   or when it points at the same host as the live one. */
function separate() {
  /* A live process may not carry a development string at all: the two words
     contradict each other, so the gate is closed before any host is compared,
     and the reason says which contradiction it is rather than naming a setting
     that is in fact set. */
  if (store.environment().contradicted) {
    return { ok: false, why: "IRX_ENV is production and DATABASE_URL_DEV is also set: " +
      "the host is contradictory, so a live process has no separate development connection " +
      "and a restore is refused" };
  }
  const live = liveUrl();
  const dev = devUrl();
  if (!dev) return { ok: false, why: "DATABASE_URL_DEV is not set; no restore runs without a separate development connection" };
  if (!live) return { ok: false, why: "DATABASE_URL is not set; there is no live connection to keep apart" };
  const liveHost = hostOf(live);
  const devHost = hostOf(dev);
  if (!liveHost) return { ok: false, why: "DATABASE_URL cannot be read as a connection string" };
  if (!devHost) {
    return { ok: false, why: LOOK_WHY[looks(dev)] || "DATABASE_URL_DEV is not a whole connection string; paste all of postgresql://…?sslmode=require" };
  }
  if (liveHost === devHost) return { ok: false, why: "the live and dev connection strings point at the same host; a restore is refused" };
  return { ok: true, why: "" };
}

/* Which database a connection is really talking to, asked of the server itself:
   the name, the address it came in on and the port. Two strings can differ while
   reaching one database (an alias, a pooler, a second name for the same host), so
   this is the proof, and the strings alone are not. */
async function identity(pool) {
  const result = await pool.query(
    "select current_database() as db, coalesce(inet_server_addr()::text,'') as addr, " +
    "coalesce(inet_server_port(),0)::text as port"
  );
  const row = (result.rows && result.rows[0]) || {};
  return String(row.db || "") + "@" + String(row.addr || "") + ":" + String(row.port || "");
}

/* Proof that the live and development connections are apart, before anything is
   written. The raw identity never leaves this function: only a short fingerprint
   of each comes back, so no address is written into a reply. */
async function apart() {
  const pair = separate();
  if (!pair.ok) return { ok: false, why: pair.why };
  const livePool = live();
  const devPool = dev();
  if (!livePool || !devPool) return { ok: false, why: "one of the two connections is missing" };
  let liveId = "";
  let devId = "";
  try {
    liveId = await identity(livePool);
  } catch (err) {
    return { ok: false, why: "the live database could not say which database it is: " + String((err && err.message) || "").slice(0, 100) };
  }
  try {
    devId = await identity(devPool);
  } catch (err) {
    return { ok: false, why: "the development database could not be reached: " + String((err && err.message) || "").slice(0, 100) };
  }
  const same = liveId === devId;
  return {
    ok: !same,
    why: same ? "both connections reach the same database; a restore is refused" : "",
    live: checksum(liveId).slice(0, 12),
    dev: checksum(devId).slice(0, 12)
  };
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

/* Which tables the database really has: a name it does not answer with is not
   read as an empty table, it is simply not part of this backup. */
async function existing(pool) {
  try {
    const result = await pool.query(
      "select table_name from information_schema.tables where table_schema = current_schema()"
    );
    return (result.rows || []).map(function (row) {
      return String(row.table_name || "");
    });
  } catch (err) {
    return [];
  }
}

/* Every table is read as the rows it holds, column for column, so a restore can
   write them back exactly as they were — no field is renamed or lost. A table
   this database does not have yet is read as empty, so a fresh branch is still
   backed up; but any other failure (a dropped connection, a permission, a
   broken table) stops the whole backup with its own error, because a backup
   that quietly leaves a table out is worse than no backup: it looks whole. */
async function dump(pool, options) {
  if (!pool) throw new Error("no database connection");
  /* Closed by default: a backup that cannot be signed is not handed out, because
     a file nobody can prove is a file nobody should restore. The owner reads the
     reason on the database page and sets the key card. */
  if (!signing()) {
    throw new Error("BACKUP_SIGNING_KEY is not set (or is shorter than " + MIN_KEY +
      " characters): a backup without a signature cannot be proven, so none is made");
  }
  const list = tablesFor(await existing(pool));
  const tables = { };
  for (const table of list) {
    try {
      const result = await pool.query("select * from " + table);
      tables[table] = result.rows;
    } catch (err) {
      /* 42P01 is "undefined_table": the table was never made here, so nothing
         was lost by reading it as empty. Everything else is a real failure. */
      if (err && err.code === "42P01") {
        tables[table] = [];
        continue;
      }
      const why = String((err && err.message) || "unreadable");
      throw new Error("the backup stopped: table " + table + " could not be read (" + why.slice(0, 120) + ")");
    }
  }
  /* A new backup never carries a plaintext MFA secret: if one remains in the
     stored rows (including an old snapshot in the backups table), the file is
     refused with its own code instead of handed out with a secret inside. */
  if (!(options && options.skipPlaintextCheck)) {
    vault.assertNoPlaintextInDump(tables);
  }
  const body = JSON.stringify(tables);
  const digest = checksum(body);
  return {
    product: "IRX backup",
    schemaVersion: SCHEMA_VERSION,
    at: new Date().toISOString(),
    tables: tables,
    counts: await counts(pool),
    checksum: digest,
    /* The signature covers the checksum, which covers every table: a file whose
       rows were changed and re-checksummed no longer matches its signature, and
       the key that made it is not in the file. */
    signature: signatureOf(digest),
    signedAt: new Date().toISOString()
  };
}

/* The file is checked before anything is written: its shape, its version, the
   name of every table, the signature, and then the checksum. The signature is
   checked first, because a file whose rows were changed can be re-checksummed by
   whoever changed it; the signature is made with a key that is not in the file.
   Every refusal here is closed: nothing is written and nothing is read as if it
   were whole. */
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
  /* A table the migration adds may be in the file; when it is, it must be whole
     and every row a record, or the file is refused rather than half written. */
  for (const table of OPTIONAL) {
    if (!(table in doc.tables)) continue;
    if (!Array.isArray(doc.tables[table])) {
      return { ok: false, why: "table " + table + " is not a list in the backup" };
    }
    for (const row of doc.tables[table]) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        return { ok: false, why: "a row of " + table + " is not a record" };
      }
    }
  }
  /* A file made before the key was set has no signature. It stays readable as a
     document, and it is never restored: an unsigned file cannot be told from a
     changed one. */
  if (!doc.signature || typeof doc.signature !== "string") {
    return { ok: false, why: "this backup has no signature (it was made before BACKUP_SIGNING_KEY was set); it is read-only, and a restore needs a signed backup" };
  }
  if (!signing()) {
    return { ok: false, why: "BACKUP_SIGNING_KEY is not set (or is shorter than " + MIN_KEY + " characters), so no signature can be checked; the restore is refused" };
  }
  if (!sameSignature(doc.signature, signatureOf(checksum(JSON.stringify(doc.tables))))) {
    return { ok: false, why: "the signature does not match this file; it was changed, or it was signed with another key" };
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
  /* The MFA pre-check runs before any write: a backup that holds MFA secrets
     is refused when the vault key is missing or does not match its records, and
     a plaintext secret is accepted only with a valid key so it can be migrated
     right after the restore commits. */
  const mfaCheck = vault.checkRestoreDocument(doc.tables);
  if (!mfaCheck.ok) {
    return { ok: false, code: mfaCheck.code, error: mfaCheck.error };
  }

  const before = await dump(pool, { skipPlaintextCheck: true });
  const snapshotId = "B-" + Date.now();
  /* The tables this database has, so a table the migration has not added yet is
     not written to, and one it has added is restored with the rest. */
  const list = tablesFor(await existing(pool));
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("create table if not exists backups (id text primary key, at_ms bigint not null, doc jsonb not null)");
    await client.query("insert into backups (id, at_ms, doc) values ($1,$2,$3)", [
      snapshotId, Date.now(), JSON.stringify(before)
    ]);
    /* Cleared child-first, then written parent-first: a key never points at a
       row that is gone, and nothing is half written. */
    const order = orderForRestore(list);
    for (const table of order.deletes) {
      if (table === "backups" || table === "audit_event") continue;
      if (!Array.isArray(doc.tables[table])) continue;
      await client.query("delete from " + table);
    }
    for (const table of order.inserts) {
      if (table === "backups" || table === "audit_event") continue;
      if (!Array.isArray(doc.tables[table])) continue;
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

  /* After the commit the restored rows are migrated on the target pool: a
     legacy plaintext secret is encrypted and verified, and the marker records
     it. If that fails the restored data is there but the MFA state is not
     complete, and the answer says so instead of calling it finished. */
  let mfa = null;
  try {
    mfa = await vault.migratePool(pool, { repair: Boolean(mfaCheck.repair) });
  } catch (err) {
    console.error("[irx] restored, but the MFA migration failed:",
      (err && err.message) || err);
    return {
      ok: false,
      committed: true,
      code: (err && err.code) || "mfa_key_unavailable",
      error: "restore was committed, but the MFA migration failed: " +
        String((err && err.message) || err).slice(0, 160),
      target: "dev",
      by: by || "",
      snapshot: snapshotId,
      at: new Date().toISOString()
    };
  }

  return {
    ok: true,
    target: "dev",
    by: by || "",
    snapshot: snapshotId,
    at: new Date().toISOString(),
    checked: check.ok,
    before: before.counts,
    after: await counts(pool),
    mfa: mfa
  };
}

/* The visitor's answer: configuration only, no connection, no host, no lookup and
   no ping. It says whether a restore could run and why not, and the same fields the
   owner's status gives for those facts. */
function quick() {
  const pair = separate();
  return {
    separate: pair.ok,
    why: pair.why,
    schemaVersion: SCHEMA_VERSION,
    liveConfigured: Boolean(liveUrl()),
    devConfigured: Boolean(devUrl()),
    signing: { ok: signing() }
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
    schemaVersion: SCHEMA_VERSION,
    /* Whether a backup can be signed at all, and why not. The key itself is
       never echoed: only the fact, and the length it must reach. */
    signing: {
      ok: signing(),
      keyName: "BACKUP_SIGNING_KEY",
      minLength: MIN_KEY,
      why: signing() ? "" : "BACKUP_SIGNING_KEY is not set (or is shorter than " + MIN_KEY +
        " characters): no backup is made and no restore is accepted"
    }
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

  /* The strings differing is not proof; each connection is asked which database
     it is. Nothing is written before both answers differ. */
  const proof = await apart();
  if (!proof.ok) {
    return {
      ok: false, stage: "apart", error: proof.why, wrote: false,
      liveInfo: liveInfo, devInfo: devInfo
    };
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
      /* The stronger proof: which database each connection actually reached. */
      databaseIdentity: { ok: true, live: proof.live, dev: proof.dev },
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

module.exports = { dump, restore, validate, status, quick, separate, apart, counts, live, dev, hostOf, TABLES,
  identify, selftest, last, setDev, looks, checksum, signatureOf, signing, MIN_KEY, SCHEMA_VERSION,
  OPTIONAL, tablesFor, existing, orderForRestore };

