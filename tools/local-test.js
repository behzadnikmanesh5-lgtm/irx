/* IRX — the local operating path test.

   Starts the real tools/local.js launcher as a child process in both modes:
   memory (no database) and a disposable PostgreSQL sandbox. It checks owner
   login, the session cookie and restart behaviour, owner pages, a synthetic
   write, migration instructions, a trade write with audit/outbox, shutdown and
   backup/restore. It also proves the launcher never reaches an inherited live
   database or external keys, and that production refuses the synthetic
   local-demo password and keys. No real data, no outside host, no paid service. */

const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const os = require("os");
const fs = require("fs");

const localdemo = require("../server/localdemo.js");

const ROOT = path.join(__dirname, "..");
const LOCAL = path.join(__dirname, "local.js");
const MIGRATE = path.join(__dirname, "migrate.js");
const PG_URL = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER_PASSWORD = localdemo.OWNER_PASSWORD;
const OWNER_EMAIL = localdemo.OWNER_EMAIL;
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 220) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

function freePort() {
  return new Promise(function (resolve, reject) {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", function () {
      const port = server.address().port;
      server.close(function () { resolve(port); });
    });
  });
}

async function ask(base, pathname, options) {
  try {
    const res = await fetch(base + pathname,
      Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    return { status: res.status, headers: res.headers, text: text, body: parse(text) };
  } catch (err) {
    return {
      status: 0,
      headers: { get: function () { return ""; } },
      text: "",
      body: null,
      error: String((err && err.message) || err)
    };
  }
}

function cleanBaseEnv() {
  const env = Object.assign({}, process.env);
  [
    "IRX_ENV", "DATABASE_URL", "DATABASE_URL_DEV", "SESSION_SECRET",
    "IRX_MFA_KEY", "IRX_MFA_KEY_PREV", "BACKUP_SIGNING_KEY",
    "OWNER_PASSWORD", "OWNER_PASSWORD_HASH", "OWNER_MFA_SECRET",
    "OWNER_EMAIL", "OWNER_NAME", "OWNER_ALLOW_NO_MFA", "IRX_AI_OFF",
    "IRX_API_KEY", "IRX_READ_KEY", "TELEGRAM_BOT_TOKEN", "SMTP_URL",
    "AI_API_KEY", "ANTHROPIC_API_KEY", "IRX_MIGRATE", "IRX_MIGRATE_COLUMNS",
    "IRX_DEV_DB_FINGERPRINT", "IRX_SCHEMA_INIT", "IRX_AI_BUDGET_USD",
    "IRX_DB_TLS_INSECURE", "SESSION_HOURS"
  ].forEach(function (key) { delete env[key]; });
  return env;
}

function startLocal(port, extraArgs, overrides) {
  const env = cleanBaseEnv();
  Object.assign(env, overrides || {});
  const child = spawn(process.execPath,
    [LOCAL, "--port", String(port)].concat(extraArgs || []), {
      cwd: ROOT,
      env: env,
      stdio: ["ignore", "pipe", "pipe"]
    });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  let exited = false;
  let code = null;
  let signal = null;
  child.on("exit", function (value, sig) { exited = true; code = value; signal = sig; });
  const base = "http://127.0.0.1:" + port;
  return {
    child: child,
    base: base,
    log: function () { return log; },
    exited: function () { return exited; },
    code: function () { return code; },
    signal: function () { return signal; },
    waitReady: async function () {
      for (let i = 0; i < 160 && !exited; i += 1) {
        const res = await ask(base, "/api/health");
        if (res.status === 200) return res;
        await wait(100);
      }
      return null;
    }
  };
}

function startProduction(port, overrides) {
  const env = cleanBaseEnv();
  Object.assign(env, overrides || {});
  env.PORT = String(port);
  const child = spawn(process.execPath,
    [path.join(ROOT, "server", "index.js")], {
      cwd: ROOT,
      env: env,
      stdio: ["ignore", "pipe", "pipe"]
    });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  let exited = false;
  let code = null;
  let signal = null;
  child.on("exit", function (value, sig) { exited = true; code = value; signal = sig; });
  const base = "http://127.0.0.1:" + port;
  return {
    child: child,
    base: base,
    log: function () { return log; },
    exited: function () { return exited; },
    code: function () { return code; },
    signal: function () { return signal; },
    waitReady: async function () {
      for (let i = 0; i < 160 && !exited; i += 1) {
        const res = await ask(base, "/api/health");
        if (res.status === 200) return res;
        await wait(100);
      }
      return null;
    }
  };
}

function stop(child, sig) {
  return new Promise(function (resolve) {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve({ code: child ? child.exitCode : null, signal: child ? child.signalCode : null });
      return;
    }
    let done = false;
    const finish = function (code, signal) {
      if (done) return;
      done = true;
      resolve({ code: code, signal: signal });
    };
    child.once("exit", finish);
    try { child.kill(sig || "SIGTERM"); } catch (err) {}
    setTimeout(function () {
      if (done) return;
      try { child.kill("SIGKILL"); } catch (err) {}
    }, 5000);
  });
}

async function portClosed(base) {
  for (let i = 0; i < 40; i += 1) {
    const res = await ask(base, "/api/health");
    if (res.status === 0) return true;
    await wait(100);
  }
  return false;
}

function waitExit(child, ms) {
  return new Promise(function (resolve) {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve({ exited: true, code: child.exitCode, signal: child.signalCode });
      return;
    }
    let done = false;
    const finish = function (code, signal) {
      if (done) return;
      done = true;
      resolve({ exited: true, code: code, signal: signal });
    };
    child.once("exit", finish);
    setTimeout(function () {
      if (done) return;
      try { child.kill("SIGKILL"); } catch (err) {}
      resolve({ exited: false, code: null, signal: null });
    }, ms || 5000);
  });
}

function runNode(args, overrides) {
  return new Promise(function (resolve) {
    const env = Object.assign(cleanBaseEnv(), overrides || {});
    const child = spawn(process.execPath, args, {
      cwd: ROOT,
      env: env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let out = "";
    let err = "";
    child.stdout.on("data", function (chunk) { out += String(chunk); });
    child.stderr.on("data", function (chunk) { err += String(chunk); });
    child.on("exit", function (code, signal) { resolve({ code: code, signal: signal, out: out, err: err }); });
  });
}

function trapServer() {
  let connections = 0;
  const sockets = new Set();
  const server = net.createServer(function (socket) {
    connections += 1;
    sockets.add(socket);
    socket.on("close", function () { sockets.delete(socket); });
    socket.on("error", function () {});
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve({
        port: server.address().port,
        count: function () { return connections; },
        close: function () {
          sockets.forEach(function (socket) { try { socket.destroy(); } catch (err) {} });
          return new Promise(function (done) { server.close(function () { done(); }); });
        }
      });
    });
  });
}

function integrationOf(body, key) {
  const list = (body && body.integrations) || [];
  return list.filter(function (one) { return one && one.key === key; })[0] || {};
}

function pageHasHtml(res) {
  return res.status === 200 && /text\/html/i.test(String(res.headers.get("content-type") || "")) &&
    res.text.length > 100;
}

async function productionFreshDatabaseTest() {
  if (!PG_URL) {
    console.log("[irx] local-test: production fresh database portion skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safePg(PG_URL);
  if (!checked.ok) {
    ok("the production PostgreSQL test URL is a local disposable database", false, checked.why);
    return;
  }
  const { Client } = require("pg");
  const migrate = require("./migrate.js");
  const mfa = require("../server/mfa.js");
  const DB_NAME = "irx_prod_fresh_test";
  const parsed = new URL(PG_URL);
  parsed.pathname = "/" + DB_NAME;
  const prodUrl = parsed.toString();
  const SESSION = "irx-prod-test-session-secret-0123456789abcdef";
  const VAULT = Buffer.alloc(32, 41).toString("hex");
  const BACKUP = "irx-prod-test-backup-signing-key-0123456789";
  const OWNER_PASS = "prod-test-owner-pass-9";
  const OWNER_MFA = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const OWNER_EMAIL = "production.owner@irx.test";
  const prodEnv = {
    IRX_ENV: "production", DATABASE_URL: prodUrl, DATABASE_URL_DEV: "",
    OWNER_PASSWORD: OWNER_PASS, OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: OWNER_MFA, OWNER_EMAIL: OWNER_EMAIL,
    OWNER_NAME: "Production Fresh Owner",
    SESSION_SECRET: SESSION, IRX_MFA_KEY: VAULT, BACKUP_SIGNING_KEY: BACKUP,
    IRX_AI_OFF: "1", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: "", IRX_READ_KEY: "",
    IRX_MIGRATE: "", IRX_MIGRATE_COLUMNS: "", IRX_DEV_DB_FINGERPRINT: "",
    IRX_SCHEMA_INIT: "", IRX_DB_TLS_INSECURE: ""
  };
  const maintenance = new Client({ connectionString: PG_URL, ssl: false });
  maintenance.on("error", function () {});
  let server = null;
  let query = null;
  async function dropDb() {
    try {
      await maintenance.query(
        "select pg_terminate_backend(pid) from pg_stat_activity " +
        "where datname = $1 and pid <> pg_backend_pid()", [DB_NAME]);
    } catch (err) {}
    try {
      await maintenance.query("drop database if exists " + DB_NAME + " with (force)");
    } catch (err) {
      try { await maintenance.query("drop database if exists " + DB_NAME); } catch (err2) {}
    }
  }
  async function countOf(table) {
    const result = await query.query("select count(*)::int as n from " + table);
    return Number(result.rows[0].n);
  }
  try {
    await maintenance.connect();
    await dropDb();
    await maintenance.query("create database " + DB_NAME);
    query = new Client({ connectionString: prodUrl, ssl: false });
    query.on("error", function () {});
    await query.connect();
    const port = await freePort();

    server = startProduction(port, prodEnv);
    const health = await server.waitReady();
    ok("a production server starts on a fresh empty database",
      Boolean(health) && health.body && health.body.storage === "postgres" &&
      health.body.env === "production" && health.body.pool === true,
      server.log().slice(-300));
    if (!health) return;
    const emptyTables = ["units", "buyers", "suppliers", "rfqs", "deals", "tasks",
      "alerts", "messages", "products", "channels"];
    const counts = {};
    for (const table of emptyTables) counts[table] = await countOf(table);
    ok("production startup writes no sample/demo record into an empty database",
      emptyTables.every(function (table) { return counts[table] === 0; }),
      JSON.stringify(counts));
    const emptyShowcase = await ask(server.base, "/api/public/showcase");
    ok("the public showcase is empty on a production database with no approved file",
      emptyShowcase.status === 200 && emptyShowcase.body &&
      emptyShowcase.body.ok === true && emptyShowcase.body.count === 0 &&
      Array.isArray(emptyShowcase.body.items) && emptyShowcase.body.items.length === 0,
      emptyShowcase.text.slice(0, 160));
    const anonState = await ask(server.base, "/api/state");
    ok("a public visitor cannot read internal state or inquiries", anonState.status === 401,
      "status " + anonState.status);
    await stop(server.child, "SIGTERM");
    server = null;

    const migRun = await runNode([MIGRATE], Object.assign({}, prodEnv, {
      IRX_MIGRATE: "1", IRX_MIGRATE_COLUMNS: "1",
      IRX_DEV_DB_FINGERPRINT: migrate.fingerprint(prodUrl)
    }));
    ok("the approved production migration applies 001-005 to a fresh database",
      migRun.code === 0 && /001 applied/.test(migRun.out) &&
      /005 applied/.test(migRun.out) && /migrations done/.test(migRun.out),
      (migRun.out + migRun.err).slice(0, 320));
    if (migRun.code !== 0) return;

    server = startProduction(port, prodEnv);
    const health2 = await server.waitReady();
    ok("the production server starts after migration with the trade core, road, cost, owner and indexes",
      Boolean(health2) && health2.body && health2.body.storage === "postgres" &&
      health2.body.trade === true && health2.body.road === true &&
      health2.body.cost === true && health2.body.owner === true &&
      health2.body.ownerIndexes && health2.body.ownerIndexes.present === 5,
      JSON.stringify(health2 && health2.body).slice(0, 300));
    if (!health2) return;

    const login = await ask(server.base, "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: OWNER_PASS, code: mfa.code(OWNER_MFA, Date.now()) })
    });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the production owner signs in with password and MFA",
      login.status === 200 && login.body && login.body.ok === true &&
      login.body.role === "owner" && login.body.mfa === true &&
      cookie.indexOf("irx_session=") === 0,
      "status " + login.status + " " + login.text.slice(0, 160));
    if (!cookie) return;

    const state0 = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
    const data0 = (state0.body && state0.body.data) || {};
    const beforeLists = ["units", "buyers", "suppliers", "rfqs", "deals", "tasks",
      "alerts", "messages", "products", "channels", "intake", "requests"];
    const beforeSample = beforeLists.some(function (list) {
      return (data0[list] || []).some(function (one) { return one && one.sample === true; });
    });
    ok("the production owner state holds no sample record, sample mark or seed catalogue before real data",
      state0.status === 200 &&
      beforeLists.every(function (list) { return (data0[list] || []).length === 0; }) &&
      beforeSample === false && Number(data0.fixedCost) === 0 &&
      Array.isArray(data0.regions) && data0.regions.length === 0 &&
      Object.keys(data0.seq || {}).length === 0,
      JSON.stringify({ lists: beforeLists.map(function (list) {
        return [list, (data0[list] || []).length];
      }), fixedCost: data0.fixedCost, sample: beforeSample }).slice(0, 260));

    const readiness = await ask(server.base, "/api/pilot-readiness", { headers: { cookie: cookie } });
    ok("the production readiness reading passes every required check on the fresh migrated database",
      readiness.status === 200 && readiness.body && readiness.body.ok === true &&
      readiness.body.ready === true &&
      readiness.body.summary && readiness.body.summary.required &&
      readiness.body.summary.required.passed === readiness.body.summary.required.total,
      JSON.stringify(readiness.body && { ready: readiness.body.ready,
        summary: readiness.body.summary, failed: (readiness.body.checks || [])
          .filter(function (one) { return !one.ok; }).map(function (one) { return one.key; }) })
        .slice(0, 240));

    const inquiry = {
      name: "Synthetic Production Buyer",
      company: "Synthetic Production Buyer Ltd",
      email: "synthetic.production.buyer@example.test",
      country: "Germany",
      product: "Saffron, Negin grade 1",
      quantity: "12 kg",
      message: "Synthetic production-path inquiry. Not a real customer."
    };
    const first = await ask(server.base, "/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(inquiry)
    });
    const rfqId = String((first.body && first.body.id) || "");
    ok("a public inquiry is accepted on the production database with its reference and case",
      first.status === 200 && first.body && first.body.ok === true &&
      /^RFQ-\d+$/.test(rfqId) && first.body.caseId === "REQ-" + rfqId &&
      first.text.indexOf(inquiry.email) === -1 &&
      Object.keys(first.body).sort().join(",") === "caseId,id,ok",
      "status " + first.status + " " + first.text.slice(0, 160));
    if (!rfqId) return;

    const dbRows = await query.query(
      "select (select count(*)::int from buyers) as buyers, " +
      "(select count(*)::int from rfqs) as rfqs, " +
      "(select count(*)::int from requests) as requests, " +
      "(select count(*)::int from audit_event where action = 'rfq.create') as audit");
    const row = dbRows.rows[0] || {};
    ok("the accepted inquiry is persisted in PostgreSQL with its case and audit row in the same transaction",
      Number(row.buyers) === 1 && Number(row.rfqs) === 1 &&
      Number(row.requests) === 1 && Number(row.audit) === 1,
      JSON.stringify(row));
    const storedEmail = await query.query("select email from buyers where company = $1",
      [inquiry.company]);
    ok("the inquiry contact is stored privately in the database, not in a public answer",
      storedEmail.rows.length === 1 &&
      storedEmail.rows[0].email === inquiry.email);

    const state1 = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
    const data1 = (state1.body && state1.body.data) || {};
    const realBuyer = (data1.buyers || []).filter(function (one) {
      return one && one.company === inquiry.company;
    })[0] || null;
    const anySample = beforeLists.some(function (list) {
      return (data1[list] || []).some(function (one) { return one && one.sample === true; });
    });
    ok("the owner sees the real inquiry and case, with no sample row or sample mark beside it",
      state1.status === 200 && Boolean(realBuyer) && anySample === false &&
      (data1.rfqs || []).length === 1 && (data1.rfqs || [])[0].id === rfqId &&
      (data1.requests || []).length === 1 && (data1.requests || [])[0].id === "REQ-" + rfqId &&
      (data1.products || []).length === 0,
      JSON.stringify({ buyer: Boolean(realBuyer), sample: anySample,
        rfqs: (data1.rfqs || []).length, requests: (data1.requests || []).length })
        .slice(0, 220));

    const publicShow = await ask(server.base, "/api/public/showcase");
    const publicLeak = publicShow.text.indexOf(inquiry.email) !== -1 ||
      publicShow.text.indexOf(inquiry.name) !== -1 ||
      publicShow.text.indexOf(inquiry.company) !== -1;
    ok("the public showcase stays empty and never reveals the inquiry contact",
      publicShow.status === 200 && publicShow.body && publicShow.body.count === 0 &&
      publicLeak === false, publicShow.text.slice(0, 160));

    const anonAudit = await ask(server.base, "/api/audit");
    const anonIntake = await ask(server.base, "/api/intake");
    ok("a public visitor cannot read the owner audit trail or supplier files",
      anonAudit.status === 401 && anonIntake.status === 401,
      anonAudit.status + "/" + anonIntake.status);

    /* The public form has its own ceiling: ten accepted requests per address per
       hour. This test has used one; nine more fill it and the next is refused. */
    let rateLimited = 0;
    for (let i = 0; i < 9; i += 1) {
      const extra = await ask(server.base, "/api/public/rfq", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.assign({}, inquiry, {
          quantity: String(100 + i) + " kg",
          message: "Synthetic production-path inquiry " + i
        }))
      });
      if (extra.status !== 200) rateLimited = extra.status;
    }
    const eleventh = await ask(server.base, "/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, inquiry, {
        quantity: "999 kg", message: "Synthetic production-path inquiry over the ceiling"
      }))
    });
    ok("the public inquiry form accepts ten requests per address per hour and refuses the next",
      rateLimited === 0 && eleventh.status === 429 && eleventh.body &&
      eleventh.body.ok === false, "last " + rateLimited + " eleventh " + eleventh.status);

    await stop(server.child, "SIGTERM");
    server = null;
    server = startProduction(port, prodEnv);
    const health3 = await server.waitReady();
    ok("the production server restarts on the same database", Boolean(health3) &&
      health3.body && health3.body.storage === "postgres",
      server.log().slice(-240));
    if (!health3) return;
    const state2 = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
    const data2 = (state2.body && state2.body.data) || {};
    ok("the inquiry, its case and its owner session survive a real production restart",
      state2.status === 200 &&
      (data2.rfqs || []).some(function (one) { return one && one.id === rfqId; }) &&
      (data2.buyers || []).some(function (one) {
        return one && one.company === inquiry.company;
      }) &&
      (data2.requests || []).some(function (one) { return one && one.id === "REQ-" + rfqId; }),
      "status " + state2.status);

    const migStatus = await ask(server.base, "/api/migration-status", {
      headers: { cookie: cookie, "x-irx-csrf": "1" }
    });
    ok("the owner migration status reads the production database after a real production migration",
      migStatus.status === 200 && migStatus.body && migStatus.body.ok === true &&
      migStatus.body["irx:target"] === migrate.fingerprint(prodUrl) &&
      migStatus.body["irx:migration:005:status"].indexOf("applied@") === 0,
      migStatus.status + " " + migStatus.text.slice(0, 160));
  } catch (err) {
    ok("the production fresh database test completes", false, (err && err.message) || err);
  } finally {
    if (server && !server.exited()) {
      try { await stop(server.child, "SIGKILL"); } catch (err) {}
    }
    if (query) { try { await query.end(); } catch (err) {} }
    if (maintenance) {
      try { await dropDb(); } catch (err) {}
      try { await maintenance.end(); } catch (err) {}
    }
  }
}

async function memoryModeTest() {
  const port = await freePort();
  const trap = await trapServer();
  const trapLive = "postgresql://user:pass@127.0.0.1:" + trap.port + "/live_neondb";
  const trapDev = "postgresql://user:pass@127.0.0.1:" + trap.port + "/dev_neondb";
  const polluted = {
    IRX_ENV: "production",
    DATABASE_URL: trapLive,
    DATABASE_URL_DEV: trapDev,
    SESSION_SECRET: "inherited-session-secret-0123456789abcdef",
    IRX_MFA_KEY: Buffer.alloc(32, 9).toString("base64"),
    BACKUP_SIGNING_KEY: "inherited-backup-signing-key-0123456789abcdef",
    OWNER_PASSWORD: "inherited-owner-password-9",
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    OWNER_ALLOW_NO_MFA: "0",
    IRX_AI_OFF: "",
    AI_API_KEY: "synthetic-ai-key",
    ANTHROPIC_API_KEY: "synthetic-anthropic-key",
    TELEGRAM_BOT_TOKEN: "synthetic-telegram-token",
    WHATSAPP_TOKEN: "synthetic-whatsapp-token",
    WHATSAPP_PHONE_ID: "synthetic-phone-id",
    INSTAGRAM_TOKEN: "synthetic-instagram-token",
    SMTP_URL: "smtps://user:pass@smtp.example",
    TRIPO_API_KEY: "synthetic-tripo-key",
    MESHY_API_KEY: "synthetic-meshy-key",
    DIVAR_TOKEN: "synthetic-divar-token",
    IRX_API_KEY: "synthetic-irx-key",
    IRX_READ_KEY: "synthetic-irx-read-key",
    IRX_MIGRATE: "1",
    IRX_MIGRATE_COLUMNS: "1",
    IRX_DEV_DB_FINGERPRINT: "deadbeef00",
    IRX_SCHEMA_INIT: "1",
    IRX_AI_BUDGET_USD: "5",
    IRX_DB_TLS_INSECURE: "1"
  };
  let server = startLocal(port, [], polluted);
  try {
    const health = await server.waitReady();
    ok("memory local demo starts and answers health", Boolean(health),
      server.log().slice(-300));
    if (!health) return;
    ok("memory local demo is preview, sandboxed, memory and has no pool",
      health.body && health.body.env === "preview" && health.body.sandboxed === true &&
      health.body.storage === "memory" && health.body.pool === false &&
      health.body.auth === true && health.body.ok === true,
      JSON.stringify(health.body).slice(0, 240));
    ok("memory local demo never connects to the inherited live or dev database",
      trap.count() === 0, "connections " + trap.count());
    const logText = server.log();
    ok("memory local demo prints the local-demo banner and no fallback",
      logText.indexOf("LOCAL DEMO") >= 0 && logText.indexOf("storage: memory only") >= 0 &&
      logText.indexOf("falling back to memory") === -1, logText.slice(0, 320));
    ok("memory local demo starts no telegram and exposes no inherited secret",
      logText.indexOf("telegram bot connected") === -1 &&
      logText.indexOf("inherited-owner-password") === -1 &&
      logText.indexOf(trapLive) === -1 && logText.indexOf(trapDev) === -1,
      logText.slice(-320));

    const inherited = await ask(server.base, "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "inherited-owner-password-9" })
    });
    ok("the inherited owner password is not accepted", inherited.status === 401,
      "status " + inherited.status);

    const login = await ask(server.base, "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: OWNER_PASSWORD })
    });
    const setCookie = String(login.headers.get("set-cookie") || "");
    const cookie = setCookie.split(";")[0];
    ok("the local-demo owner signs in without MFA",
      login.status === 200 && login.body && login.body.ok === true &&
      login.body.role === "owner" && login.body.mfa === false &&
      cookie.indexOf("irx_session=") === 0,
      "status " + login.status + " " + login.text.slice(0, 120));
    ok("the session cookie is HttpOnly, SameSite and carries a CSRF cookie",
      /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie) &&
      /irx_csrf=/.test(setCookie), setCookie.slice(0, 220));

    const me = await ask(server.base, "/api/auth/me", { headers: { cookie: cookie } });
    ok("the owner session is live and names the local demo owner",
      me.status === 200 && me.body && me.body.signedIn === true &&
      me.body.role === "owner" && me.body.user === localdemo.OWNER_NAME &&
      me.body.storage === "memory",
      "status " + me.status + " " + me.text.slice(0, 160));

    const system = await ask(server.base, "/api/system", { headers: { cookie: cookie } });
    ok("no external service is configured in the local demo",
      system.status === 200 &&
      ["database", "database_dev", "telegram", "whatsapp", "instagram", "email", "ai", "model3d", "divar"]
        .every(function (key) {
          const one = integrationOf(system.body, key);
          return one.status !== true && one.configured !== true;
        }),
      JSON.stringify(((system.body && system.body.integrations) || []).map(function (one) {
        return [one.key, one.status, one.configured];
      })).slice(0, 300));
    ok("the system reply carries no inherited secret or trap URL",
      system.text.indexOf(trapLive) === -1 && system.text.indexOf(trapDev) === -1 &&
      system.text.indexOf("inherited-owner-password") === -1 &&
      system.text.indexOf("synthetic-ai-key") === -1,
      system.text.slice(0, 160));

    const home = await ask(server.base, "/");
    ok("the public catalogue is open without a session",
      home.status === 200 && home.text.indexOf("IRX") >= 0, "status " + home.status);
    const noSession = await ask(server.base, "/irx-command.html");
    ok("an owner page without a session shows the sign-in page",
      noSession.status === 401 && noSession.text.indexOf("/api/auth/login") >= 0,
      "status " + noSession.status);
    const pages = ["/irx.html", "/irx-board.html", "/irx-command.html",
      "/irx-trade.html", "/irx-db.html", "/irx-accounts.html", "/irx-cost.html",
      "/irx-reps.html", "/irx-members.html"];
    for (const page of pages) {
      const res = await ask(server.base, page, { headers: { cookie: cookie } });
      ok("owner page " + page + " opens with the session", pageHasHtml(res),
        "status " + res.status);
    }

    const write = await ask(server.base, "/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "buyer-create", company: "Local Demo Memory Buyer",
        country: "Iran", requestId: "local-memory-buyer-1" })
    });
    ok("the owner writes a synthetic buyer in memory mode",
      write.status === 200 && write.body && write.body.ok === true &&
      String(write.body.id || "").indexOf("BUY-") === 0 && write.body.storage === "memory",
      "status " + write.status + " " + write.text.slice(0, 160));
    const state = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
    const buyers = (state.body && state.body.data && state.body.data.buyers) || [];
    ok("the written buyer is in the state",
      state.status === 200 && buyers.some(function (one) {
        return one && one.company === "Local Demo Memory Buyer";
      }), "status " + state.status);

    const exit = await stop(server.child, "SIGTERM");
    ok("SIGTERM stops the memory local demo cleanly",
      exit.signal === "SIGTERM" || exit.code === 0, JSON.stringify(exit));
    ok("the stopped memory local demo no longer answers",
      await portClosed(server.base));

    server = startLocal(port, [], polluted);
    const health2 = await server.waitReady();
    ok("the memory local demo starts again", Boolean(health2), server.log().slice(-200));
    if (!health2) return;
    const meRestart = await ask(server.base, "/api/auth/me", { headers: { cookie: cookie } });
    ok("a memory-mode restart ends the old session",
      meRestart.status === 200 && meRestart.body && meRestart.body.signedIn === false,
      "status " + meRestart.status + " " + meRestart.text.slice(0, 120));

    const login2 = await ask(server.base, "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: OWNER_PASSWORD })
    });
    const cookie2 = String(login2.headers.get("set-cookie") || "").split(";")[0];
    ok("the local-demo owner signs in again after a restart",
      login2.status === 200 && cookie2.indexOf("irx_session=") === 0,
      "status " + login2.status);
    const state2 = await ask(server.base, "/api/state", { headers: { cookie: cookie2 } });
    const buyers2 = (state2.body && state2.body.data && state2.body.data.buyers) || [];
    ok("a memory restart restores the sample data and loses the synthetic write",
      !buyers2.some(function (one) { return one && one.company === "Local Demo Memory Buyer"; }),
      "status " + state2.status);
    const logout = await ask(server.base, "/api/auth/logout", {
      method: "POST",
      headers: { "x-irx-csrf": "1", cookie: cookie2 }
    });
    ok("signing out is accepted", logout.status === 200, "status " + logout.status);
    const meOut = await ask(server.base, "/api/auth/me", { headers: { cookie: cookie2 } });
    ok("signing out ends the session",
      meOut.status === 200 && meOut.body && meOut.body.signedIn === false,
      "status " + meOut.status + " " + meOut.text.slice(0, 120));

    const exit2 = await stop(server.child, "SIGTERM");
    ok("the restarted memory local demo stops on SIGTERM",
      exit2.signal === "SIGTERM" || exit2.code === 0, JSON.stringify(exit2));
    ok("the restarted memory local demo port is closed",
      await portClosed(server.base));
  } finally {
    if (server && !server.exited()) {
      try { await stop(server.child, "SIGKILL"); } catch (err) {}
    }
    await trap.close();
  }
}

async function negativeStartTests() {
  const port = await freePort();
  const live = "postgresql://user:pass@127.0.0.1:1/live_neondb";
  const same = startLocal(port, ["--db", live], { DATABASE_URL: live });
  const exit = await waitExit(same.child, 6000);
  ok("--db equal to the inherited live DATABASE_URL is refused before start",
    exit.exited && exit.code !== 0 &&
    same.log().indexOf("same database as the live DATABASE_URL") >= 0,
    same.log().slice(0, 260));

  const port2 = await freePort();
  const unreachable = startLocal(port2,
    ["--db", "postgresql://postgres:postgres@127.0.0.1:1/irx_demo"], {});
  const exit2 = await waitExit(unreachable.child, 8000);
  ok("an unreachable --db stops the launcher instead of falling back to memory",
    exit2.exited && exit2.code !== 0 &&
    unreachable.log().indexOf("could not be reached") >= 0 &&
    unreachable.log().indexOf("listening") === -1,
    unreachable.log().slice(0, 300));
}

async function productionDemoRefusalTests() {
  const sessionScript =
    "const auth=require('./server/auth.js');" +
    "const s=auth.sessionSecretStatus();" +
    "console.log(JSON.stringify({ok:s.ok,reason:s.reason,signing:auth.signingReady()}));";
  const sessionRun = await runNode(["-e", sessionScript], {
    IRX_ENV: "production",
    SESSION_SECRET: localdemo.SESSION_SECRET,
    IRX_MFA_KEY: Buffer.alloc(32, 11).toString("base64"),
    DATABASE_URL: "", DATABASE_URL_DEV: ""
  });
  const sessionBody = parse((sessionRun.out.trim().split("\n").pop()) || "");
  ok("production refuses the synthetic local-demo SESSION_SECRET",
    sessionRun.code === 0 && sessionBody && sessionBody.ok === false &&
    sessionBody.reason === "synthetic_demo_value" && sessionBody.signing === false,
    sessionRun.out + sessionRun.err);

  const backupScript =
    "const b=require('./server/backup.js');" +
    "console.log(JSON.stringify({signing:b.signing(),sig:b.signatureOf('x')}));";
  const backupRun = await runNode(["-e", backupScript], {
    IRX_ENV: "production",
    BACKUP_SIGNING_KEY: localdemo.BACKUP_SIGNING_KEY,
    IRX_MFA_KEY: Buffer.alloc(32, 11).toString("base64"),
    DATABASE_URL: "", DATABASE_URL_DEV: ""
  });
  const backupBody = parse((backupRun.out.trim().split("\n").pop()) || "");
  ok("production refuses the synthetic local-demo backup signing key",
    backupRun.code === 0 && backupBody && backupBody.signing === false &&
    backupBody.sig === "", backupRun.out + backupRun.err);

  const vaultScript =
    "const v=require('./server/mfaVault.js');" +
    "try{v._parseKey(process.env.IRX_MFA_KEY,'IRX_MFA_KEY');console.log('ACCEPTED')}" +
    "catch(e){console.log(JSON.stringify({code:e.code,reason:e.reason,message:e.message}))}";
  const vaultRun = await runNode(["-e", vaultScript], {
    IRX_ENV: "production",
    IRX_MFA_KEY: localdemo.VAULT_KEY
  });
  const vaultBody = parse((vaultRun.out.trim().split("\n").pop()) || "");
  ok("production refuses the synthetic local-demo vault key",
    vaultRun.code === 0 && vaultBody && vaultBody.reason === "invalid_key" &&
    /synthetic local-demo/.test(String(vaultBody.message || "")),
    vaultRun.out + vaultRun.err);

  const vaultPreviewRun = await runNode(["-e", vaultScript], {
    IRX_ENV: "preview",
    IRX_MFA_KEY: localdemo.VAULT_KEY
  });
  ok("the synthetic local-demo vault key still works in preview",
    vaultPreviewRun.code === 0 && /ACCEPTED/.test(vaultPreviewRun.out),
    vaultPreviewRun.out + vaultPreviewRun.err);

  const accountsScript =
    "const a=require('./server/accounts.js');" +
    "a.seedOwner().then(r=>console.log(JSON.stringify({ok:r.ok,code:r.code,created:r.created})));";
  const accountsRun = await runNode(["-e", accountsScript], {
    IRX_ENV: "production",
    OWNER_PASSWORD: localdemo.OWNER_PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    IRX_MFA_KEY: Buffer.alloc(32, 11).toString("base64"),
    DATABASE_URL: "", DATABASE_URL_DEV: ""
  });
  const accountsBody = parse((accountsRun.out.trim().split("\n").pop()) || "");
  ok("production Bootstrap refuses the synthetic local-demo owner password",
    accountsRun.code === 0 && accountsBody && accountsBody.ok === false &&
    accountsBody.code === "owner_demo_credential" && accountsBody.created === false,
    accountsRun.out + accountsRun.err);
}

function safePg(raw) {
  let parsed = null;
  try { parsed = new URL(raw); } catch (err) { return { ok: false, why: "not a URL" }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) {
    return { ok: false, why: "not a postgres URL" };
  }
  const host = parsed.hostname || "";
  const database = (parsed.pathname || "").replace(/^\//, "");
  if (!database) return { ok: false, why: "no database name" };
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" ||
    host === "[::1]";
  if (!local) return { ok: false, why: "not a local test database" };
  if (String(process.env.DATABASE_URL || "").trim() === raw) {
    return { ok: false, why: "same string as DATABASE_URL" };
  }
  return { ok: true, host: host, database: database };
}

function runCommand(command, args) {
  return new Promise(function (resolve) {
    let child;
    try {
      child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      resolve({ code: null, missing: true, out: "", err: String(err.message || err) });
      return;
    }
    let out = "";
    let err = "";
    let missing = false;
    child.on("error", function (error) {
      missing = true;
      err += String((error && error.message) || error);
      resolve({ code: null, missing: true, out: out, err: err });
    });
    child.stdout.on("data", function (chunk) { out += String(chunk); });
    child.stderr.on("data", function (chunk) { err += String(chunk); });
    child.on("close", function (code) { resolve({ code: code, missing: missing, out: out, err: err }); });
  });
}

async function backupRestoreCheck(sourceUrl, maintenance, restoreDb) {
  const dump = await runCommand("pg_dump", ["--version"]);
  const restoreTool = await runCommand("pg_restore", ["--version"]);
  if (dump.missing || restoreTool.missing || dump.code !== 0 || restoreTool.code !== 0) {
    console.log("[irx] local-test: pg_dump/pg_restore not found; backup runbook not executed here");
    return;
  }
  const parsed = new URL(sourceUrl);
  parsed.pathname = "/" + restoreDb;
  const restoreUrl = parsed.toString();
  const customFile = path.join(os.tmpdir(), "irx-local-test-" + process.pid + ".dump");
  try {
    try { await maintenance.query("drop database if exists " + restoreDb + " with (force)"); } catch (err) {
      try { await maintenance.query("drop database if exists " + restoreDb); } catch (err2) {}
    }
    await maintenance.query("create database " + restoreDb);
    const customDump = await runCommand("pg_dump",
      ["--format=custom", "--no-owner", "--file=" + customFile, sourceUrl]);
    ok("pg_dump makes a custom-format local demo backup", customDump.code === 0 &&
      fs.existsSync(customFile), customDump.err.slice(0, 220));
    if (customDump.code !== 0 || !fs.existsSync(customFile)) return;
    const restored = await runCommand("pg_restore",
      ["--no-owner", "--dbname=" + restoreUrl, customFile]);
    /* A pg_restore newer than the PostgreSQL server may reject a SET for a
       server parameter the older server does not know (transaction_timeout was
       added in PostgreSQL 17). That single version note is ignored; the data
       check below proves every table and row really restored. */
    const errors = String(restored.err || "").split("\n").filter(function (line) {
      return /ERROR:/.test(line);
    });
    const onlyVersionNote = errors.length === 1 && /transaction_timeout/.test(errors[0]);
    ok("pg_restore restores the backup into a fresh database",
      restored.code === 0 || onlyVersionNote, restored.err.slice(0, 220));
    if (restored.code !== 0 && !onlyVersionNote) return;
    const { Client } = require("pg");
    const reader = new Client({ connectionString: restoreUrl, ssl: false });
    reader.on("error", function () {});
    await reader.connect();
    try {
      const ownerRow = await reader.query("select value from meta where key = $1",
        ["irx:account:USR-OWNER"]);
      const buyerRow = await reader.query(
        "select count(*)::int as n from buyers where company = $1",
        ["Local Demo Persistent Buyer"]);
      ok("the restored local demo database holds the owner and the synthetic buyer",
        ownerRow.rows.length === 1 &&
        String(ownerRow.rows[0].value).indexOf("Local Demo Owner") >= 0 &&
        Number(buyerRow.rows[0].n) === 1,
        "owner rows " + ownerRow.rows.length + ", buyer rows " + Number(buyerRow.rows[0].n));
    } finally {
      try { await reader.end(); } catch (err) {}
    }
  } finally {
    try { fs.unlinkSync(customFile); } catch (err) {}
    try { await maintenance.query("drop database if exists " + restoreDb + " with (force)"); } catch (err) {
      try { await maintenance.query("drop database if exists " + restoreDb); } catch (err2) {}
    }
  }
}

async function postgresModeTest() {
  if (!PG_URL) {
    console.log("[irx] local-test: PostgreSQL portion skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safePg(PG_URL);
  if (!checked.ok) {
    ok("the PostgreSQL test URL is a local disposable database", false, checked.why);
    return;
  }
  const { Client } = require("pg");
  const migrate = require("./migrate.js");
  const DB_NAME = "irx_local_test";
  const RESTORE_DB = "irx_local_restore";
  const parsed = new URL(PG_URL);
  parsed.pathname = "/" + DB_NAME;
  const localUrl = parsed.toString();
  const maintenance = new Client({ connectionString: PG_URL, ssl: false });
  maintenance.on("error", function () {});
  await maintenance.connect();
  async function dropDb(name) {
    try {
      await maintenance.query(
        "select pg_terminate_backend(pid) from pg_stat_activity " +
        "where datname = $1 and pid <> pg_backend_pid()", [name]);
    } catch (err) {}
    try {
      await maintenance.query("drop database if exists " + name + " with (force)");
    } catch (err) {
      try { await maintenance.query("drop database if exists " + name); } catch (err2) {}
    }
  }
  let server = null;
  try {
    await dropDb(DB_NAME);
    await maintenance.query("create database " + DB_NAME);
    const port = await freePort();
    const env = {
      DATABASE_URL: PG_URL,
      DATABASE_URL_DEV: "postgresql://user:pass@127.0.0.1:1/should_not_be_used",
      IRX_ENV: "production",
      OWNER_PASSWORD: "inherited-owner-password-9",
      AI_API_KEY: "synthetic-ai-key",
      TELEGRAM_BOT_TOKEN: "synthetic-telegram-token"
    };
    server = startLocal(port, ["--db", localUrl], env);
    const health = await server.waitReady();
    ok("the persistent local demo starts on PostgreSQL", Boolean(health),
      server.log().slice(-300));
    if (!health) return;
    ok("the persistent local demo is preview and uses only the --db sandbox database",
      health.body && health.body.env === "preview" && health.body.sandboxed === true &&
      health.body.storage === "postgres" && health.body.pool === true &&
      health.body.dev === migrate.fingerprint(localUrl),
      JSON.stringify(health.body).slice(0, 260));
    ok("a fresh local demo database has the base tables before migration",
      health.body && health.body.trade === false,
      JSON.stringify({ trade: health.body && health.body.trade }));

    const login = await ask(server.base, "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: OWNER_PASSWORD })
    });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the local-demo owner signs in on PostgreSQL",
      login.status === 200 && login.body && login.body.ok === true &&
      cookie.indexOf("irx_session=") === 0,
      "status " + login.status + " " + login.text.slice(0, 120));

    const buyer = await ask(server.base, "/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "buyer-create", company: "Local Demo Persistent Buyer",
        country: "Iran", requestId: "local-pg-buyer-1" })
    });
    ok("the owner writes a synthetic buyer on PostgreSQL",
      buyer.status === 200 && buyer.body && buyer.body.ok === true &&
      String(buyer.body.id || "").indexOf("BUY-") === 0 &&
      buyer.body.storage === "postgres",
      "status " + buyer.status + " " + buyer.text.slice(0, 160));

    const exit = await stop(server.child, "SIGTERM");
    ok("SIGTERM stops the PostgreSQL local demo",
      exit.signal === "SIGTERM" || exit.code === 0, JSON.stringify(exit));
    ok("the stopped PostgreSQL local demo port is closed",
      await portClosed(server.base));

    const migrateRun = await runNode([MIGRATE], {
      IRX_ENV: "preview",
      IRX_MIGRATE: "1",
      IRX_MIGRATE_COLUMNS: "1",
      DATABASE_URL: "",
      DATABASE_URL_DEV: localUrl,
      IRX_DEV_DB_FINGERPRINT: migrate.fingerprint(localUrl),
      BACKUP_SIGNING_KEY: "irx-local-test-signing-key-0123456789abcdef",
      IRX_SCHEMA_INIT: ""
    });
    ok("the local migration command applies 001-005 to the sandbox database",
      migrateRun.code === 0 && /001 applied/.test(migrateRun.out) &&
      /005 applied/.test(migrateRun.out) && /migrations done/.test(migrateRun.out),
      (migrateRun.out + migrateRun.err).slice(0, 320));

    server = startLocal(port, ["--db", localUrl], env);
    const health2 = await server.waitReady();
    ok("the persistent local demo restarts on the migrated database", Boolean(health2),
      server.log().slice(-300));
    if (!health2) return;
    ok("the migrated local demo reports trade, road, cost, owner and all five indexes",
      health2.body && health2.body.storage === "postgres" &&
      health2.body.trade === true && health2.body.road === true &&
      health2.body.cost === true && health2.body.owner === true &&
      health2.body.ownerIndexes && health2.body.ownerIndexes.present === 5,
      JSON.stringify(health2.body).slice(0, 280));

    const meAfter = await ask(server.base, "/api/auth/me", { headers: { cookie: cookie } });
    ok("a PostgreSQL restart keeps the owner session",
      meAfter.status === 200 && meAfter.body && meAfter.body.signedIn === true &&
      meAfter.body.role === "owner",
      "status " + meAfter.status + " " + meAfter.text.slice(0, 140));

    const stateAfter = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
    const buyersAfter = (stateAfter.body && stateAfter.body.data &&
      stateAfter.body.data.buyers) || [];
    ok("a PostgreSQL restart keeps the synthetic buyer",
      buyersAfter.some(function (one) {
        return one && one.company === "Local Demo Persistent Buyer";
      }), "status " + stateAfter.status);

    const message = await ask(server.base, "/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "message-create", fa: "پیام آزمایشی محلی",
        en: "Local demo trade message", buyer: "Local Demo", channel: "internal",
        to: "local-demo-desk", requestId: "local-pg-msg-1" })
    });
    const outboxId = String((message.body && message.body.answer &&
      message.body.answer.outbox) || "");
    ok("a trade write with audit and outbox succeeds after migration",
      message.status === 200 && message.body && message.body.ok === true &&
      message.body.answer && message.body.answer.ok === true && outboxId.indexOf("OUT-") === 0,
      "status " + message.status + " " + message.text.slice(0, 200));

    const exit2 = await stop(server.child, "SIGTERM");
    ok("the migrated PostgreSQL local demo stops on SIGTERM",
      exit2.signal === "SIGTERM" || exit2.code === 0, JSON.stringify(exit2));
    ok("the stopped migrated local demo port is closed",
      await portClosed(server.base));

    server = startLocal(port, ["--db", localUrl], env);
    const health3 = await server.waitReady();
    ok("the migrated PostgreSQL local demo starts a third time", Boolean(health3),
      server.log().slice(-300));
    if (health3) {
      const state3 = await ask(server.base, "/api/state", { headers: { cookie: cookie } });
      const messages = (state3.body && state3.body.data &&
        state3.body.data.messages) || [];
      const outbox = (state3.body && state3.body.data &&
        state3.body.data.outbox) || [];
      ok("the trade message and its outbox row read back after a real restart",
        messages.some(function (one) {
          return one && one.en === "Local demo trade message";
        }) && outbox.some(function (one) { return one && one.id === outboxId; }),
        "status " + state3.status + " outbox " + outboxId);
    }

    await backupRestoreCheck(localUrl, maintenance, RESTORE_DB);
  } finally {
    if (server && !server.exited()) {
      try { await stop(server.child, "SIGKILL"); } catch (err) {}
    }
    try { await dropDb(RESTORE_DB); } catch (err) {}
    try { await dropDb(DB_NAME); } catch (err) {}
    try { await maintenance.end(); } catch (err) {}
  }
}

async function main() {
  await memoryModeTest();
  await negativeStartTests();
  await productionDemoRefusalTests();
  await postgresModeTest();
  await productionFreshDatabaseTest();
  if (failures.length) {
    console.error("[irx] local test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] local test: " + passed + " checks passed (memory demo, PostgreSQL demo, " +
    "production fresh database without samples, owner login/session, pages, migration, " +
    "trade write, restart, rate limit, shutdown, demo-secret refusal)");
}

main().catch(function (err) {
  console.error("[irx] local test failed:", (err && err.stack) || err);
  process.exit(1);
});
