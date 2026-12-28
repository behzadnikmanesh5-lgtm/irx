/* IRX — the controlled run of migrations 001 to 005 on the approved
   database, and nowhere else. It runs only when the owner has turned it on:

     IRX_MIGRATE=1, BACKUP_SIGNING_KEY (32+ characters),
     IRX_DEV_DB_FINGERPRINT — the fingerprint the owner approved, and
       IRX_ENV=preview with DATABASE_URL_DEV (the development database), or
       IRX_ENV=production with DATABASE_URL only (no DATABASE_URL_DEV, which
       would contradict a production environment).
     The two files that add columns (004, 005) are a second key of their own,
     IRX_MIGRATE_COLUMNS=1; without it they are held, and the tables of 001 to
     003 still apply.

   It holds one PostgreSQL advisory lock, so two invocations of this explicit
   maintenance command cannot both run; a second waits nothing and stops.
   Each file runs in its own transaction, its status is `running`, then `applied`
   or `failed`, and only an applied one is skipped on the next run: the run after
   a failure starts at the first file that did not apply. A refusal throws; it
   never runs half of a file. Nothing is executed by this file being present. */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const LOCK = 4154141597; /* a constant advisory lock id for this project */

/* The tables migrations 001 to 003 create, each with the file it comes from, and
   the two files that add columns to tables that already exist: the schema check
   counts these, and the fifteen tables the server uses today are counted apart
   from them. A file whose tables list is empty is proven by its columns instead,
   so an `add column` that did not take cannot be recorded as applied. */
const FILES = [
  { id: "001", file: "001-row-storage.sql", tables: ["requests", "request_suppliers", "offers",
    "negotiations", "negotiation_events", "documents", "document_versions", "contracts",
    "inspections", "shipments", "commission_agreements", "commission_payments", "audit_event",
    "outbox", "roles", "users", "sessions"] },
  { id: "002", file: "002-auction.sql", tables: ["auctions", "auction_participants",
    "auction_rounds", "auction_bids", "auction_bid_versions", "auction_events",
    "auction_evaluations"] },
  { id: "003", file: "003-market.sql", tables: ["market_sources", "market_prices",
    "market_price_versions", "market_analysis", "market_alerts", "market_ingest_log"] },
  { id: "004", file: "004-deal-road.sql", tables: [],
    columns: [{ table: "deals", column: "road" }, { table: "offers", column: "cost" }] },
  { id: "005", file: "005-row-owner.sql", tables: [],
    columns: [{ table: "messages", column: "owner_id" }, { table: "contacts", column: "owner_id" },
      { table: "tasks", column: "owner_id" }, { table: "requests", column: "owner_id" },
      { table: "deals", column: "owner_id" }] }
];
const CREATED = FILES.reduce(function (list, part) { return list.concat(part.tables); }, []);

/* Why the run refused, in the words it refused with, so the owner reads it from
   `/api/migration-status` instead of a log he cannot see. It holds no secret:
   no host, no user, no string and no record. */
let last = "";

function stop(why) {
  last = why;
  const err = new Error("IRX migration stopped: " + why);
  err.refused = true;
  throw err;
}

function fingerprint(url) {
  let host = "";
  let database = "";
  try {
    const parsed = new URL(url);
    host = parsed.hostname || "";
    database = (parsed.pathname || "").replace(/^\//, "");
  } catch (err) {
    return "";
  }
  if (!host || !database) return "";
  return crypto.createHash("sha256").update(host + "/" + database).digest("hex").slice(0, 10);
}

async function identity(client) {
  const result = await client.query(
    "select current_database() as db, current_user as usr, " +
    "coalesce(inet_server_addr()::text,'') as addr, coalesce(inet_server_port(),0)::text as port"
  );
  const row = result.rows[0] || {};
  return crypto.createHash("sha256")
    .update([row.db, row.usr, row.addr, row.port].join("@")).digest("hex").slice(0, 12);
}

async function schema(client) {
  const result = await client.query(
    "select table_name from information_schema.tables where table_schema = 'public' order by table_name"
  );
  return result.rows.map(function (row) { return row.table_name; });
}

/* The columns a file adds are checked the same way its tables are: a file that
   ran without its `add column` taking effect is a failure, not an `applied`. */
async function missingColumns(client, wanted) {
  const gone = [];
  for (const one of wanted) {
    const result = await client.query(
      "select column_name from information_schema.columns " +
      "where table_schema = 'public' and table_name = $1", [one.table]);
    const have = result.rows.map(function (row) { return row.column_name; });
    if (have.indexOf(one.column) === -1) gone.push(one.table + "." + one.column);
  }
  return gone;
}

async function remember(client, key, value) {
  await client.query(
    "insert into meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
    [key, value]
  );
}

async function read(client, key) {
  try {
    const result = await client.query("select value from meta where key = $1", [key]);
    return result.rows.length ? String(result.rows[0].value) : "";
  } catch (err) {
    return "";
  }
}

async function run() {
  if (process.env.IRX_MIGRATE !== "1") stop("IRX_MIGRATE is not 1");
  const targetEnv = String(process.env.IRX_ENV || "");
  let url = "";
  let urlName = "";
  if (targetEnv === "preview") {
    url = String(process.env.DATABASE_URL_DEV || "").trim();
    urlName = "DATABASE_URL_DEV";
    if (!url) stop("DATABASE_URL_DEV is not set: there is no separate database to migrate");
  } else if (targetEnv === "production") {
    if (String(process.env.DATABASE_URL_DEV || "").trim()) {
      stop("IRX_ENV is production but DATABASE_URL_DEV is also set: " +
        "the environment is contradictory, so nothing runs");
    }
    url = String(process.env.DATABASE_URL || "").trim();
    urlName = "DATABASE_URL";
    if (!url) stop("DATABASE_URL is not set: there is no database to migrate");
  } else {
    stop("IRX_ENV is not preview or production");
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) stop(urlName + " is not a connection string");
  const approved = String(process.env.IRX_DEV_DB_FINGERPRINT || "").trim();
  if (!approved) {
    stop("IRX_DEV_DB_FINGERPRINT is not set: the destination is not approved, so nothing runs " +
      "(read the fingerprint for the target database and set it once you have checked it)");
  }
  const target = fingerprint(url);
  if (!target) stop(urlName + " cannot be read as a host and a database");
  if (target !== approved) {
    stop(urlName + " is not the database the owner approved (" + target + " is not " + approved + ")");
  }
  const key = String(process.env.BACKUP_SIGNING_KEY || "");
  if (key.length < 32) {
    stop("BACKUP_SIGNING_KEY is not set (32 characters or more): the record of the change cannot be signed");
  }
  /* The two files that add columns (004, 005) are a second approval, not the
     first: the owner turns them on with their own key, so a run he turned on for
     the tables never adds a column he did not ask for. Unset is held, which is
     the same as no. */
  const withColumns = process.env.IRX_MIGRATE_COLUMNS === "1";

  const { Client } = require("pg");
  const client = new Client({
    connectionString: url,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false
      : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
  });

  await client.connect();
  try {
    /* One lock for the server's call and the hand-run: a second start finds it
       held and stops, rather than running beside the first. */
    const lock = await client.query("select pg_try_advisory_lock($1) as held", [LOCK]);
    if (!lock.rows[0] || lock.rows[0].held !== true) {
      stop("another migration run holds the lock; nothing ran here");
    }
    try {
      /* The additive migrations alter the base tables the server owns. On a
         fresh database those tables do not exist yet, so the base schema is
         made (or verified) here before the first migration runs. */
      await require("../server/db.js").ensure(client);
      const before = await identity(client);
      await client.query("create table if not exists meta (key text primary key, value text not null)");
      const recorded = await read(client, "irx:dev:fingerprint");
      if (recorded && recorded !== before) {
        stop("the database is not the one this run recorded last time (" + before + " is not " + recorded + ")");
      }
      await remember(client, "irx:dev:fingerprint", before);
      console.log("[irx] migration target " + before + " (fingerprint " + target + ")");

      const tablesBefore = await schema(client);
      const known = await read(client, "irx:migration:schema");
      if (known && known !== before) stop("the schema record belongs to another database");

      for (const part of FILES) {
        const statusKey = "irx:migration:" + part.id + ":status";
        const state = await read(client, statusKey);
        if (state.indexOf("applied") === 0 && state.indexOf(before) >= 0) {
          console.log("[irx] " + part.id + " was already applied to this database");
          continue;
        }
        if (part.columns && !withColumns) {
          await remember(client, statusKey, "held@" + before);
          console.log("[irx] " + part.id + " is held: IRX_MIGRATE_COLUMNS is not 1");
          continue;
        }
        const text = fs.readFileSync(path.join(ROOT, "docs", "migrations", part.file), "utf8");
        /* A file that removes or rewrites an existing row is refused before a
           statement of it runs: these migrations are additive. */
        /* A file that removes a table, a column or a row is refused before a
           statement of it runs: these migrations are additive. `on delete set
           null` on a foreign key is not a removal of a row, so it is allowed. */
        const body = text.replace(/--[^\n]*/g, "");
        if (/\b(drop\s+(table|column|schema)|truncate\s+table|delete\s+from)\b/i.test(body)) {
          await remember(client, statusKey, "refused@" + before);
          stop(part.file + " carries a statement that removes or rewrites an existing row");
        }
        await remember(client, statusKey, "running@" + before + "@" + new Date().toISOString());
        try {
          /* The file carries its own transaction: it is applied whole, or its
             own rollback puts it back. */
          await client.query(text);
        } catch (err) {
          await remember(client, statusKey, "failed@" + before + "@" + new Date().toISOString() +
            "@" + String(err.message || "").slice(0, 120));
          stop(part.file + " failed and its own transaction put it back: " + err.message);
        }
        const tablesNow = await schema(client);
        const missing = part.tables.filter(function (table) { return tablesNow.indexOf(table) === -1; });
        if (missing.length) {
          await remember(client, statusKey, "failed@" + before + "@missing " + missing.join(","));
          stop(part.file + " ran but these tables are not there: " + missing.join(", "));
        }
        if (part.columns && part.columns.length) {
          const gone = await missingColumns(client, part.columns);
          if (gone.length) {
            await remember(client, statusKey, "failed@" + before + "@missing " + gone.join(","));
            stop(part.file + " ran but these columns are not there: " + gone.join(", "));
          }
        }
        await remember(client, statusKey, "applied@" + before + "@" + new Date().toISOString());
        console.log("[irx] " + part.id + " applied");
      }

      const after = await identity(client);
      if (after !== before) stop("the database changed during the run: " + before + " to " + after);
      const tablesAfter = await schema(client);
      const missing = CREATED.filter(function (table) { return tablesAfter.indexOf(table) === -1; });
      if (missing.length) stop("the thirty tables are not all there: " + missing.join(", "));
      await remember(client, "irx:migration:schema", before);
      await remember(client, "irx:migration:last", before + "@" + new Date().toISOString() +
        " " + tablesAfter.length + " tables in the schema, " + CREATED.length +
        " of them created by 001 to 003, columns of 004 and 005 " +
        (withColumns ? "applied" : "held"));
      console.log("[irx] migrations done on " + before + ": " + CREATED.length +
        " tables from 001 to 003, " +
        (withColumns ? "the columns of 004 and 005" : "the columns of 004 and 005 held") +
        ", " + tablesAfter.length + " tables in the schema");
    } finally {
      try { await client.query("select pg_advisory_unlock($1)", [LOCK]); } catch (err) {}
    }
  } finally {
    await client.end();
  }
}

/* What the last run recorded, for the owner: the status of each of the five
   files, the fingerprint of the database and the time, and no host, user, string
   or record. It reads only, and it reads only the migration's own keys: the meta
   table also holds the accounts (their password hashes and second-factor secrets)
   and the sessions, which no reader of this status may see. */
async function status() {
  const targetEnv = String(process.env.IRX_ENV || "");
  let url = "";
  if (targetEnv === "preview") {
    url = String(process.env.DATABASE_URL_DEV || "").trim();
    if (!url) stop("DATABASE_URL_DEV is not set");
  } else if (targetEnv === "production") {
    if (String(process.env.DATABASE_URL_DEV || "").trim()) {
      stop("IRX_ENV is production but DATABASE_URL_DEV is also set");
    }
    url = String(process.env.DATABASE_URL || "").trim();
    if (!url) stop("DATABASE_URL is not set");
  } else {
    stop("IRX_ENV is not preview or production");
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) stop("the database URL is not a connection string");
  const { Client } = require("pg");
  const client = new Client({
    connectionString: url,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false
      : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
  });
  await client.connect();
  try {
    const out = {};
    try {
      const rows = await client.query(
        "select key, value from meta where key like 'irx:migration:%' or key = 'irx:dev:fingerprint' order by key");
      rows.rows.forEach(function (row) { out[row.key] = String(row.value); });
    } catch (err) {
      out["irx:meta"] = "absent";
    }
    out["irx:target"] = fingerprint(url);
    out["irx:refusal"] = last;
    return out;
  } finally {
    await client.end();
  }
}

module.exports = { run: run, status: status, FILES: FILES, CREATED: CREATED.length,
  fingerprint: fingerprint };

if (require.main === module) {
  run().then(function () {
    process.exit(0);
  }).catch(function (err) {
    console.error("[irx] " + ((err && err.message) || err));
    process.exit(1);
  });
}
