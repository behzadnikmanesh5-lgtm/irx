#!/usr/bin/env node
/* IRX — zero-budget local demo launcher.
   Starts the real server in the preview sandbox (IRX_ENV=preview): memory with
   the synthetic sample records by default, or a PostgreSQL sandbox database
   when --db is given. The live DATABASE_URL is never used and production mode
   is never entered from here: external channel and AI keys are cleared for the
   process, and the owner password, SESSION_SECRET, vault key and backup signing
   key are fixed synthetic local-demo values (never production secrets), so a
   local --db demo keeps sign-in and vault records working across restarts.
   Production fail-closed controls are unchanged; this is a local demonstration,
   not production. */

const path = require("path");
const localdemo = require("../server/localdemo.js");

const OWNER_EMAIL = localdemo.OWNER_EMAIL;
const OWNER_NAME = localdemo.OWNER_NAME;
const OWNER_PASSWORD = localdemo.OWNER_PASSWORD;

/* Every variable that can reach a paid API, send a real message or open a
   database other than the one explicitly passed with --db. */
const CLEARED = [
  "DATABASE_URL", "DATABASE_URL_DEV",
  "TELEGRAM_BOT_TOKEN", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "INSTAGRAM_TOKEN",
  "SMTP_URL", "AI_API_KEY", "ANTHROPIC_API_KEY", "AI_MODEL", "ANTHROPIC_MODEL",
  "TRIPO_API_KEY", "MESHY_API_KEY", "DIVAR_TOKEN",
  "IRX_API_KEY", "IRX_READ_KEY",
  "IRX_MIGRATE", "IRX_MIGRATE_COLUMNS", "IRX_DEV_DB_FINGERPRINT", "IRX_SCHEMA_INIT",
  "IRX_AI_BUDGET_USD", "IRX_MFA_KEY_PREV", "SESSION_HOURS", "IRX_DB_TLS_INSECURE"
];

function usage() {
  console.log("usage: node tools/local.js [--port <port>] [--db <postgres-url>]");
  console.log("       node tools/local.js --check");
  console.log("");
  console.log("Starts the IRX server in the preview sandbox with synthetic sample data.");
  console.log("  --db <url>   use this PostgreSQL database as the sandbox DATABASE_URL_DEV");
  console.log("               (never pass the live production database)");
  console.log("  --port <n>   port to listen on (default 8080)");
  console.log("  --check      validate the launcher configuration and exit");
}

function parseArgs(argv) {
  const out = { check: false, help: false, port: 0, db: "" };
  const list = Array.isArray(argv) ? argv : [];
  for (let i = 0; i < list.length; i += 1) {
    const arg = String(list[i]);
    if (arg === "--help" || arg === "-h") { out.help = true; continue; }
    if (arg === "--check") { out.check = true; continue; }
    if (arg === "--port" || arg === "--db") {
      if (i + 1 >= list.length) throw new Error(arg + " needs a value");
      const value = String(list[i + 1]);
      i += 1;
      if (arg === "--port") out.port = value;
      else out.db = value;
      continue;
    }
    if (arg.indexOf("--port=") === 0) { out.port = arg.slice("--port=".length); continue; }
    if (arg.indexOf("--db=") === 0) { out.db = arg.slice("--db=".length); continue; }
    throw new Error("unknown argument: " + arg);
  }
  if (out.port !== 0 && out.port !== "") {
    const port = Number(out.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("--port must be a whole number from 1 to 65535");
    }
    out.port = port;
  } else {
    out.port = 0;
  }
  out.db = String(out.db || "").trim();
  if (out.db && !/^postgres(ql)?:\/\//i.test(out.db)) {
    throw new Error("--db must be a postgres:// or postgresql:// connection string");
  }
  return out;
}

/* A connection's host, port and database name, without its user, password or
   query string: the identity two strings share when they reach one database. */
function dbIdentity(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (!/^postgres(ql)?:$/i.test(parsed.protocol)) return "";
    const host = String(parsed.hostname || "").toLowerCase();
    const port = String(parsed.port || "5432");
    const database = String(parsed.pathname || "").replace(/^\//, "");
    if (!host || !database) return "";
    return host + ":" + port + "/" + database;
  } catch (err) {
    return "";
  }
}

/* Builds the preview-only environment from a base environment and options.
   Exported so the self-check and tests can inspect it without starting a
   server. The returned object never contains the live database URL or any
   paid-service or channel key from the base environment. */
function buildLocalEnv(base, options) {
  const source = base && typeof base === "object" ? base : {};
  const opts = options && typeof options === "object" ? options : {};
  const env = Object.assign({}, source);
  CLEARED.forEach(function (key) { delete env[key]; });
  delete env.OWNER_PASSWORD_HASH;
  delete env.OWNER_MFA_SECRET;
  delete env.OWNER_PASSWORD;
  delete env.SESSION_SECRET;
  delete env.IRX_MFA_KEY;
  delete env.BACKUP_SIGNING_KEY;
  delete env.IRX_AI_OFF;
  delete env.OWNER_ALLOW_NO_MFA;
  env.IRX_ENV = "preview";
  env.PORT = String(opts.port || source.PORT || 8080);
  env.OWNER_EMAIL = OWNER_EMAIL;
  env.OWNER_NAME = OWNER_NAME;
  env.OWNER_PASSWORD = OWNER_PASSWORD;
  env.OWNER_PASSWORD_HASH = "";
  env.OWNER_MFA_SECRET = "";
  env.OWNER_ALLOW_NO_MFA = "1";
  env.SESSION_SECRET = localdemo.SESSION_SECRET;
  env.IRX_MFA_KEY = localdemo.VAULT_KEY;
  env.BACKUP_SIGNING_KEY = localdemo.BACKUP_SIGNING_KEY;
  env.IRX_AI_OFF = "1";
  if (opts.db) {
    const db = String(opts.db).trim();
    if (!/^postgres(ql)?:\/\//i.test(db)) {
      throw new Error("--db must be a postgres:// or postgresql:// connection string");
    }
    const identity = dbIdentity(db);
    if (!identity) {
      throw new Error("--db must be a full postgres connection string with a host and a database name");
    }
    const live = String(source.DATABASE_URL || "").trim();
    if (live && dbIdentity(live) && dbIdentity(live) === identity) {
      throw new Error("--db is the same database as the live DATABASE_URL: pass a separate demo/dev database so preview never writes to the live one");
    }
    env.DATABASE_URL_DEV = db;
  }
  return env;
}

/* Real checks that run in CI without opening a port or a database. */
function selfCheck() {
  const failures = [];
  function check(name, condition) {
    if (!condition) failures.push(name);
  }
  const polluted = {
    IRX_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@live-host.example/neondb",
    DATABASE_URL_DEV: "postgresql://user:pass@dev-host.example/neondb",
    AI_API_KEY: "synthetic-ai-key",
    ANTHROPIC_API_KEY: "synthetic-anthropic-key",
    TELEGRAM_BOT_TOKEN: "synthetic-telegram-token",
    SMTP_URL: "smtps://user:pass@smtp.example",
    OWNER_PASSWORD: "a-prepopulated-password",
    OWNER_MFA_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    OWNER_ALLOW_NO_MFA: "0",
    IRX_AI_OFF: "",
    PORT: "18080"
  };
  const env = buildLocalEnv(polluted);
  check("IRX_ENV is preview", env.IRX_ENV === "preview");
  check("the live DATABASE_URL is cleared", env.DATABASE_URL === undefined);
  check("DATABASE_URL_DEV is cleared without --db", env.DATABASE_URL_DEV === undefined);
  check("the inherited owner password is replaced",
    typeof env.OWNER_PASSWORD === "string" && env.OWNER_PASSWORD.length >= 12 &&
    env.OWNER_PASSWORD !== polluted.OWNER_PASSWORD);
  check("the inherited owner MFA secret is cleared", env.OWNER_MFA_SECRET === "");
  check("the preview MFA opt-in is set", env.OWNER_ALLOW_NO_MFA === "1");
  check("paid AI and channel keys are cleared",
    env.AI_API_KEY === undefined && env.ANTHROPIC_API_KEY === undefined &&
    env.TELEGRAM_BOT_TOKEN === undefined && env.SMTP_URL === undefined &&
    env.IRX_AI_OFF === "1");
  check("the session secret is independent and long enough",
    env.SESSION_SECRET.length >= 32 &&
    env.SESSION_SECRET !== env.IRX_MFA_KEY &&
    env.SESSION_SECRET !== env.OWNER_PASSWORD);
  check("the vault key is 32 random bytes in base64",
    Buffer.from(env.IRX_MFA_KEY, "base64").length === 32);
  check("the backup signing key is long enough", env.BACKUP_SIGNING_KEY.length >= 32);
  check("the four local-demo credentials are distinct",
    new Set([env.SESSION_SECRET, env.IRX_MFA_KEY, env.BACKUP_SIGNING_KEY, env.OWNER_PASSWORD]).size === 4);
  const second = buildLocalEnv({});
  check("the synthetic demo keys and password are stable across starts",
    second.SESSION_SECRET === env.SESSION_SECRET &&
    second.IRX_MFA_KEY === env.IRX_MFA_KEY &&
    second.BACKUP_SIGNING_KEY === env.BACKUP_SIGNING_KEY &&
    second.OWNER_PASSWORD === env.OWNER_PASSWORD);
  check("the port is preserved", env.PORT === "18080");
  check("the live owner email is the local demo address", env.OWNER_EMAIL === OWNER_EMAIL);

  const dbEnv = buildLocalEnv({ DATABASE_URL: "postgresql://user:pass@live-host.example/neondb" },
    { port: 18081, db: "postgresql://user:pass@127.0.0.1:5432/irx_demo" });
  check("--db keeps preview mode",
    dbEnv.IRX_ENV === "preview" && dbEnv.DATABASE_URL === undefined &&
    dbEnv.DATABASE_URL_DEV === "postgresql://user:pass@127.0.0.1:5432/irx_demo");
  let refused = false;
  try { buildLocalEnv({}, { db: "mysql://user:pass@localhost/db" }); } catch (err) {
    refused = /postgres/.test(String((err && err.message) || err));
  }
  check("a non-postgres --db is refused", refused);
  let sameAsLive = false;
  try {
    buildLocalEnv({ DATABASE_URL: "postgresql://user:pass@live-host.example/neondb" },
      { db: "postgresql://user:pass@live-host.example/neondb" });
  } catch (err) {
    sameAsLive = /DATABASE_URL/.test(String((err && err.message) || err));
  }
  check("a --db equal to the live DATABASE_URL is refused", sameAsLive);
  let sameDbVariant = false;
  try {
    buildLocalEnv({ DATABASE_URL: "postgresql://user:pass@live-host.example:5432/neondb?sslmode=require" },
      { db: "postgres://another:secret@live-host.example/neondb" });
  } catch (err) {
    sameDbVariant = /same database as the live DATABASE_URL/.test(String((err && err.message) || err));
  }
  check("a --db reaching the same host and database as the live DATABASE_URL is refused", sameDbVariant);
  let incompleteDb = false;
  try { buildLocalEnv({}, { db: "postgresql://user:pass@localhost" }); } catch (err) {
    incompleteDb = /host and a database name/.test(String((err && err.message) || err));
  }
  check("a --db without a database name is refused", incompleteDb);
  check("the inherited TLS exception is cleared",
    buildLocalEnv({ IRX_DB_TLS_INSECURE: "1" }).IRX_DB_TLS_INSECURE === undefined);
  return {
    ok: failures.length === 0,
    failures: failures,
    environment: "preview",
    defaultStorage: "memory",
    databaseStorage: "postgresql (DATABASE_URL_DEV only)",
    production: false,
    liveDatabaseUsed: false,
    externalCalls: false
  };
}

/* Confirms the database given with --db answers before the server starts, so a
   mistyped or unreachable string stops the launcher instead of letting the
   preview fall back to memory and look like it is persisting when it is not.
   No password or connection string is printed. */
async function verifyDatabase(db) {
  const { Client } = require("pg");
  const client = new Client({
    connectionString: db,
    ssl: /localhost|127\.0\.0\.1/.test(db) ? false : { rejectUnauthorized: true }
  });
  if (typeof client.on === "function") client.on("error", function () {});
  try {
    await client.connect();
    await client.query("select 1");
  } finally {
    try { await client.end(); } catch (err) { /* already closed */ }
  }
}

function safeError(err) {
  return String((err && err.message) || err || "unknown error")
    .replace(/postgres(ql)?:\/\/[^\s]+/gi, "[connection string]")
    .slice(0, 200);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error("[irx] local: " + String((err && err.message) || err));
    process.exit(1);
  }
  if (args.help) {
    usage();
    process.exit(0);
  }
  if (args.check) {
    const result = selfCheck();
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.ok ? 0 : 1);
  }
  let env;
  try {
    env = buildLocalEnv(process.env, { port: args.port, db: args.db });
  } catch (err) {
    console.error("[irx] local: " + String((err && err.message) || err));
    process.exit(1);
  }
  if (args.db) {
    try {
      await verifyDatabase(args.db);
    } catch (err) {
      console.error("[irx] local: the PostgreSQL database could not be reached: " + safeError(err));
      console.error("[irx] local: create the database and check the --db string; nothing was started and no memory fallback was used");
      process.exit(1);
    }
  }
  Object.keys(process.env).forEach(function (key) {
    if (!Object.prototype.hasOwnProperty.call(env, key)) delete process.env[key];
  });
  Object.keys(env).forEach(function (key) { process.env[key] = env[key]; });
  const address = "http://localhost:" + process.env.PORT;
  console.log("[irx] LOCAL DEMO — synthetic sample data only, never real trade data");
  console.log("[irx] environment: preview (sandbox); production controls are not changed");
  console.log("[irx] storage: " + (args.db
    ? "PostgreSQL sandbox (DATABASE_URL_DEV only; the live DATABASE_URL is never used)"
    : "memory only — changes are lost on restart and the sample records return"));
  console.log("[irx] no external channel or AI call: channel and AI keys are cleared, IRX_AI_OFF=1");
  console.log("[irx] open: " + address + "/  and  " + address + "/irx-command.html");
  console.log("[irx] sign in as " + process.env.OWNER_EMAIL +
    " with this local-demo password: " + process.env.OWNER_PASSWORD);
  console.log("[irx] MFA is off for this local preview only (OWNER_ALLOW_NO_MFA=1); " +
    "production requires SESSION_SECRET and keeps owner MFA optional by explicit OWNER_ALLOW_NO_MFA=1");
  console.log("[irx] these are synthetic local-demo credentials, not production secrets");
  require(path.join(__dirname, "..", "server", "index.js"));
}

module.exports = { buildLocalEnv: buildLocalEnv, selfCheck: selfCheck, parseArgs: parseArgs,
  dbIdentity: dbIdentity };

if (require.main === module) {
  main().catch(function (err) {
    console.error("[irx] local: " + safeError(err));
    process.exit(1);
  });
}
