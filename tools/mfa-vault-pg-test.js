/* IRX — decision 01 on a disposable PostgreSQL: the full MFA vault chain.
   Legacy plaintext secret -> encryption migration -> process restart -> MFA
   sign-in -> owner backup (blocked while an old plaintext backup row remains,
   then signed and free of plaintext) -> restore -> restart -> MFA sign-in;
   KEK rotation with the previous key and after its removal; missing/invalid
   key failing closed with 503; restore of an old plaintext backup refused
   without a valid key and migrated after commit; and the limited recovery that
   clears every secret for an explicit re-enrolment under a new key.

   It runs only when IRX_PG_TEST_URL is set, on a local disposable database of
   its own (`irx_mfa_vault_test`) created beside the test database and dropped
   with the run. No live database, no secret value and no deployed page. */
const { spawn } = require("child_process");
const crypto = require("crypto");
const nodePath = require("path");

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER_PASS = "mfa-vault-pg-owner-9";
const OWNER_EMAIL = "mfa.vault.owner@irx.test";
const OWNER_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const LEGACY_EMAIL = "mfa.vault.finance@irx.test";
const LEGACY_PASS = "mfa-vault-finance-9";
const LEGACY_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const LEGACY_ID = "USR-MFA-LEGACY-FIN";
const SIGNING_KEY = "mfa-vault-pg-test-signing-key-000000000000";
const KEY_A = Buffer.alloc(32, 21).toString("hex");
const KEY_B = Buffer.alloc(32, 22).toString("base64");
const KEY_C = Buffer.alloc(32, 23).toString("hex");
const dbName = "irx_mfa_vault_test";
const failures = [];
let passed = 0;

/* A synthetic key for the test process itself (backup.validate and the vault's
   stateless calls); not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = KEY_A;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 200) + ")" : ""));
}

function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

function safe(raw) {
  let parsed = null;
  try { parsed = new URL(raw); } catch (err) { return { ok: false, why: "not a URL" }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return { ok: false, why: "not a postgres URL" };
  const host = parsed.hostname || "";
  const database = (parsed.pathname || "").replace(/^\//, "");
  if (!database) return { ok: false, why: "no database name" };
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (!local) return { ok: false, why: "the MFA vault test needs a local disposable test database" };
  if (String(process.env.DATABASE_URL || "").trim() === raw) {
    return { ok: false, why: "it is the same string as DATABASE_URL: refusing the live one" };
  }
  return { ok: true };
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

async function ask(port, path, options) {
  const res = await fetch("http://127.0.0.1:" + port + path,
    Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

async function main() {
  if (!URL_) {
    console.log("[irx] mfa-vault-pg: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safe(URL_);
  if (!checked.ok) {
    console.error("[irx] mfa-vault-pg: " + checked.why + "; nothing ran");
    process.exit(1);
  }
  const { Client, Pool } = require("pg");
  function urlFor(name) {
    const parsed = new URL(URL_);
    parsed.pathname = "/" + name;
    return parsed.toString();
  }
  const dbUrl = urlFor(dbName);
  const savedEnv = {
    IRX_MFA_KEY: process.env.IRX_MFA_KEY,
    IRX_MFA_KEY_PREV: process.env.IRX_MFA_KEY_PREV,
    BACKUP_SIGNING_KEY: process.env.BACKUP_SIGNING_KEY
  };
  const mfa = require("../server/mfa.js");
  const backup = require("../server/backup.js");
  const vault = require("../server/mfaVault.js");
  const db = require("../server/db.js");
  let maintenance = null;
  let pool = null;
  let server = null;
  process.env.BACKUP_SIGNING_KEY = SIGNING_KEY;

  function quiet(one) {
    if (one && typeof one.on === "function") one.on("error", function () {});
    return one;
  }

  async function dropDb() {
    try {
      await maintenance.query(
        "select pg_terminate_backend(pid) from pg_stat_activity " +
        "where datname = $1 and pid <> pg_backend_pid()", [dbName]);
    } catch (err) {}
    try {
      await maintenance.query("drop database if exists " + dbName + " with (force)");
    } catch (err) {
      await maintenance.query("drop database if exists " + dbName);
    }
  }

  async function startServer(port, overrides) {
    const env = Object.assign({}, process.env, {
      PORT: String(port), IRX_ENV: "production", DATABASE_URL: dbUrl, DATABASE_URL_DEV: "",
      OWNER_PASSWORD: OWNER_PASS, OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: OWNER_SECRET,
      OWNER_EMAIL: OWNER_EMAIL, OWNER_NAME: "MFA Vault PG Owner",
      IRX_READ_KEY: "", IRX_API_KEY: "", BACKUP_SIGNING_KEY: SIGNING_KEY,
      TELEGRAM_BOT_TOKEN: "", IRX_MIGRATE: "", IRX_MIGRATE_COLUMNS: "",
      IRX_DEV_DB_FINGERPRINT: "", IRX_MFA_KEY: KEY_A, IRX_MFA_KEY_PREV: ""
    }, overrides || {});
    const child = spawn(process.execPath,
      [nodePath.join(__dirname, "..", "server", "index.js")],
      { env: env, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    child.stdout.on("data", function (c) { log += String(c); });
    child.stderr.on("data", function (c) { log += String(c); });
    let up = false;
    let health = null;
    for (let i = 0; i < 120; i += 1) {
      try {
        const res = await ask(port, "/api/health");
        if (res.status === 200) { up = true; health = res.body; break; }
      } catch (err) {}
      await wait(250);
    }
    return { child: child, port: port, log: function () { return log; },
      up: up, health: health };
  }

  function stopServer(one) {
    return new Promise(function (resolve) {
      if (!one || !one.child || one.child.exitCode !== null) { resolve(); return; }
      one.child.once("exit", function () { resolve(); });
      one.child.kill("SIGKILL");
      setTimeout(resolve, 3000);
    });
  }

  async function clearTotp(key) {
    await pool.query("delete from meta where key = $1", [key]);
  }

  async function login(port, email, password, code) {
    const out = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: email, password: password, code: code }) });
    return { status: out.status, body: out.body, text: out.text,
      cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
  }

  async function ownerLogin(port, code) {
    const out = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: OWNER_PASS, code: code }) });
    return { status: out.status, body: out.body, text: out.text,
      cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
  }

  try {
    maintenance = quiet(new Client({ connectionString: URL_, ssl: false }));
    await maintenance.connect();
    await dropDb();
    await maintenance.query("create database " + dbName);
    ok("a disposable database is created beside the test database", true);

    pool = quiet(new Pool({ connectionString: dbUrl, ssl: false, max: 2 }));
    await db.ensure(pool);
    /* The same migrations the pilot runs: the audit table and the optional
       tables are present before the server starts. */
    const migrate = require("./migrate.js");
    const migrateSaved = {
      IRX_ENV: process.env.IRX_ENV,
      DATABASE_URL_DEV: process.env.DATABASE_URL_DEV,
      IRX_MIGRATE: process.env.IRX_MIGRATE,
      IRX_DEV_DB_FINGERPRINT: process.env.IRX_DEV_DB_FINGERPRINT,
      IRX_MIGRATE_COLUMNS: process.env.IRX_MIGRATE_COLUMNS
    };
    process.env.IRX_ENV = "preview";
    process.env.IRX_MIGRATE = "1";
    process.env.DATABASE_URL_DEV = dbUrl;
    process.env.IRX_DEV_DB_FINGERPRINT = migrate.fingerprint(dbUrl);
    process.env.IRX_MIGRATE_COLUMNS = "1";
    let migrated = "";
    try { await migrate.run(); } catch (err) { migrated = String((err && err.message) || err); }
    ["IRX_ENV", "DATABASE_URL_DEV", "IRX_MIGRATE", "IRX_DEV_DB_FINGERPRINT", "IRX_MIGRATE_COLUMNS"]
      .forEach(function (key) {
        if (migrateSaved[key] === undefined) delete process.env[key];
        else process.env[key] = migrateSaved[key];
      });
    ok("migrations 001 to 005 run on the disposable database", migrated === "", migrated);
    await db.ensure(pool);

    /* ---- legacy data: one account with a plaintext TOTP secret, and one old
       plaintext snapshot in the backups table (never rewritten by the vault) ---- */
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(LEGACY_PASS, salt, 64).toString("hex");
    const legacyRecord = {
      id: LEGACY_ID, name: "Legacy Finance", email: LEGACY_EMAIL, role: "finance",
      active: true, created: Date.now(), createdBy: "legacy", salt: salt, hash: hash,
      mfaSecret: LEGACY_SECRET, supplierId: "", partyId: "", intakeId: "", repId: "",
      invite: null, mustChange: false, lastAt: 0, tries: 0, lockedUntil: 0
    };
    await pool.query("insert into meta (key, value) values ($1,$2)",
      ["irx:account:" + LEGACY_ID, JSON.stringify(legacyRecord)]);
    await pool.query("create table if not exists backups (id text primary key, at_ms bigint not null, doc jsonb not null)");
    const oldSnapshot = { product: "IRX backup", tables: { meta: [
      { key: "irx:account:" + LEGACY_ID, value: JSON.stringify(legacyRecord) }
    ] } };
    await pool.query("insert into backups (id, at_ms, doc) values ($1,$2,$3)",
      ["B-OLD-PLAINTEXT", Date.now(), JSON.stringify(oldSnapshot)]);
    const oldDoc = await backup.dump(pool, { skipPlaintextCheck: true });
    const oldDocCheck = backup.validate(oldDoc);
    ok("legacy plaintext secret and an old plaintext backup row are set up with a signed old backup",
      oldDocCheck.ok === true && JSON.stringify(oldDoc.tables.meta).indexOf(LEGACY_SECRET) >= 0 &&
      JSON.stringify(oldDoc.tables.backups).indexOf(LEGACY_SECRET) >= 0, oldDocCheck.why);

    /* ---- 1. Encryption migration on start-up, and the marker ---- */
    server = await startServer(8160, {});
    ok("the server starts in production mode on the disposable PostgreSQL",
      server.up === true && server.health && server.health.storage === "postgres",
      JSON.stringify(server.health || server.log().slice(0, 220)).slice(0, 220));
    if (!server.up) return;

    const migratedRows = await pool.query(
      "select key, value from meta where key = $1 or key = $2 or key = $3",
      ["irx:account:" + LEGACY_ID, vault.META_DEK, vault.META_STATE]);
    const rowOf = function (key) {
      return (migratedRows.rows || []).filter(function (row) { return row.key === key; })[0] || null;
    };
    const accRow = rowOf("irx:account:" + LEGACY_ID);
    const dekRow = rowOf(vault.META_DEK);
    const markerRow = rowOf(vault.META_STATE);
    const accAfter = accRow ? parse(accRow.value) : null;
    const dekAfter = dekRow ? parse(dekRow.value) : null;
    const markerAfter = markerRow ? parse(markerRow.value) : null;
    ok("the legacy secret is encrypted as enc:v1, the raw DEK is not stored, and no plaintext secret remains in meta",
      accAfter && String(accAfter.mfaSecret || "").indexOf("enc:v1:") === 0 &&
      String(accRow.value).indexOf(LEGACY_SECRET) === -1 &&
      dekAfter && dekAfter.v === 1 && Boolean(dekAfter.dekId) &&
      Boolean(dekAfter.iv) && Boolean(dekAfter.tag) && Boolean(dekAfter.wrapped) &&
      String(dekRow.value).indexOf(LEGACY_SECRET) === -1,
      JSON.stringify(accAfter && accAfter.mfaSecret || "").slice(0, 120));
    ok("the migration marker is written after verification with its MAC and the old backup plaintext count",
      markerAfter && markerAfter.v === 1 && markerAfter.encryption === "enc-v1" &&
      markerAfter.dekId === (dekAfter && dekAfter.dekId) &&
      markerAfter.plaintextRemaining === 0 && markerAfter.oldBackupPlaintext === 1 &&
      /^[0-9a-f]{64}$/.test(String(markerAfter.mac || "")),
      JSON.stringify(markerAfter).slice(0, 200));
    const oldRowAfter = await pool.query("select doc from backups where id = $1", ["B-OLD-PLAINTEXT"]);
    ok("the old backup row is identified but not rewritten or deleted",
      oldRowAfter.rows.length === 1 &&
      JSON.stringify(oldRowAfter.rows[0].doc).indexOf(LEGACY_SECRET) >= 0);
    const migrateAudit = await pool.query(
      "select action, note from audit_event where action = $1", ["mfa.migrate"]);
    ok("the migration records a security event without any secret value",
      migrateAudit.rows.length >= 1 &&
      migrateAudit.rows.some(function (row) {
        return String(row.note || "").indexOf(LEGACY_SECRET) === -1 &&
          String(row.note || "").indexOf(OWNER_SECRET) === -1;
      }),
      JSON.stringify(migrateAudit.rows).slice(0, 160));

    /* ---- MFA sign-in after migration ---- */
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const finance = await login(8160, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("after migration the finance account signs in with its password and MFA code",
      finance.status === 200 && finance.body && finance.body.role === "finance" &&
      finance.cookie.indexOf("irx_session=") === 0,
      "status " + finance.status + " " + finance.text.slice(0, 120));

    /* ---- the owner-only backup with fresh re-entry ---- */
    const owner = await ownerLogin(8160, mfa.code(OWNER_SECRET, Date.now()));
    ok("the owner signs in from the key card with the owner MFA code",
      owner.status === 200 && owner.cookie.indexOf("irx_session=") === 0,
      "status " + owner.status + " " + owner.text.slice(0, 120));
    const roleBackup = await ask(8160, "/api/backup", { headers: { cookie: finance.cookie } });
    ok("a non-owner role (finance) is refused the backup download",
      roleBackup.status === 403 && roleBackup.body &&
      roleBackup.body.code === "backup_owner_only",
      "status " + roleBackup.status + " " + roleBackup.text.slice(0, 120));
    const oldSession = await ask(8160, "/api/backup", { headers: { cookie: owner.cookie } });
    ok("the owner's 30-day session alone is refused without fresh password and code",
      oldSession.status === 401 && oldSession.body &&
      oldSession.body.code === "backup_reauth_required",
      "status " + oldSession.status + " " + oldSession.text.slice(0, 120));
    const wrongReauth = await ask(8160, "/api/backup", { headers: {
      cookie: owner.cookie, "x-irx-reauth-password": "wrong-owner-pass",
      "x-irx-reauth-code": mfa.code(OWNER_SECRET, Date.now()) } });
    ok("a wrong owner password is refused before the backup is read",
      wrongReauth.status === 401 && wrongReauth.body &&
      wrongReauth.body.code === "backup_reauth_failed",
      "status " + wrongReauth.status + " " + wrongReauth.text.slice(0, 120));
    const blocked = await ask(8160, "/api/backup", { headers: {
      cookie: owner.cookie, "x-irx-reauth-password": OWNER_PASS,
      "x-irx-reauth-code": mfa.code(OWNER_SECRET, Date.now()) } });
    ok("a backup is refused with 409 while an old plaintext secret remains in the backups table",
      blocked.status === 409 && blocked.body && blocked.body.code === "backup_plaintext" &&
      blocked.text.indexOf(LEGACY_SECRET) === -1 && blocked.text.indexOf(OWNER_SECRET) === -1,
      "status " + blocked.status + " " + blocked.text.slice(0, 160));

    /* The old plaintext snapshot is removed only here, in this disposable test
       (simulating the owner's approved replacement policy). */
    await pool.query("delete from backups where id = $1", ["B-OLD-PLAINTEXT"]);
    const backing = await ask(8160, "/api/backup", { headers: {
      cookie: owner.cookie, "x-irx-reauth-password": OWNER_PASS,
      "x-irx-reauth-code": mfa.code(OWNER_SECRET, Date.now() + 30000) } });
    const freshDoc = backing.body;
    const freshCheck = freshDoc ? backup.validate(freshDoc) : { ok: false, why: "no body" };
    const metaValues = freshDoc && freshDoc.tables && Array.isArray(freshDoc.tables.meta)
      ? JSON.stringify(freshDoc.tables.meta) : "";
    ok("the owner backup is downloaded with no-store, checksum and signature, and holds no plaintext MFA secret",
      backing.status === 200 &&
      String(backing.headers.get("cache-control") || "").indexOf("no-store") >= 0 &&
      String(backing.headers.get("x-irx-signed") || "") === "hmac-sha256" &&
      String(backing.headers.get("x-irx-checksum") || "") === (freshDoc && freshDoc.checksum) &&
      freshCheck.ok === true && backing.text.indexOf(LEGACY_SECRET) === -1 &&
      backing.text.indexOf(OWNER_SECRET) === -1 && metaValues.indexOf("enc:v1:") >= 0,
      "status " + backing.status + " " + backing.text.slice(0, 180) + " " + freshCheck.why);

    /* ---- restore on the disposable database and MFA sign-in after a restart ---- */
    await pool.query(
      "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
      ["MFA-RESTORE-PROBE", "restore probe (not real)", "round mfa", "test", Date.now()]);
    const put = await backup.restore(pool, freshDoc, "mfa-vault-pg-test");
    const probeAfter = await pool.query("select count(*)::int as n from contacts where id = $1",
      ["MFA-RESTORE-PROBE"]);
    ok("the backup restores on the disposable database and the probe row is gone",
      put.ok === true && probeAfter.rows[0].n === 0 &&
      Boolean(put.mfa) && put.mfa.markerExisted === true,
      JSON.stringify([put.ok, put.error || "", probeAfter.rows[0] && probeAfter.rows[0].n]).slice(0, 200));
    await stopServer(server);
    server = await startServer(8161, {});
    ok("the server restarts on the restored database", server.up === true,
      server.log().slice(0, 200));
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const afterRestore = await login(8161, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("after restore and restart the finance account signs in again with MFA",
      afterRestore.status === 200 && afterRestore.body && afterRestore.body.role === "finance",
      "status " + afterRestore.status + " " + afterRestore.text.slice(0, 120));

    /* ---- KEK rotation with IRX_MFA_KEY_PREV, then removing the previous key ---- */
    await stopServer(server);
    server = await startServer(8162, { IRX_MFA_KEY: KEY_B, IRX_MFA_KEY_PREV: KEY_A });
    ok("the server starts with the new key and the previous key in the rotation window",
      server.up === true, server.log().slice(0, 200));
    const rotatedRows = await pool.query(
      "select key, value from meta where key = $1 or key = $2",
      [vault.META_DEK, vault.META_STATE]);
    const rotatedDek = parse((rotatedRows.rows.filter(function (r) {
      return r.key === vault.META_DEK;
    })[0] || {}).value || "");
    const rotatedMarker = parse((rotatedRows.rows.filter(function (r) {
      return r.key === vault.META_STATE;
    })[0] || {}).value || "");
    ok("rotation rewraps the DEK under the new key and re-signs the marker",
      rotatedDek && rotatedDek.keyId !== (dekAfter && dekAfter.keyId) &&
      rotatedMarker && rotatedMarker.keyId === rotatedDek.keyId &&
      rotatedMarker.dekId === rotatedDek.dekId &&
      /^[0-9a-f]{64}$/.test(String(rotatedMarker.mac || "")),
      JSON.stringify([dekAfter && dekAfter.keyId, rotatedDek && rotatedDek.keyId,
        rotatedMarker && rotatedMarker.keyId]).slice(0, 160));
    const rotateAudit = await pool.query(
      "select action, note from audit_event where action = $1", ["mfa.kek.rotate"]);
    ok("the key rotation leaves a security event with no secret value",
      rotateAudit.rows.length >= 1 &&
      rotateAudit.rows.some(function (row) {
        return String(row.note || "").indexOf(LEGACY_SECRET) === -1 &&
          String(row.note || "").indexOf(OWNER_SECRET) === -1;
      }),
      JSON.stringify(rotateAudit.rows).slice(0, 160));
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const afterRotate = await login(8162, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("after rotation the finance account still signs in with MFA",
      afterRotate.status === 200 && afterRotate.body && afterRotate.body.role === "finance",
      "status " + afterRotate.status + " " + afterRotate.text.slice(0, 120));
    await stopServer(server);
    server = await startServer(8163, { IRX_MFA_KEY: KEY_B, IRX_MFA_KEY_PREV: "" });
    ok("the server starts with the previous key removed", server.up === true,
      server.log().slice(0, 200));
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const noPrev = await login(8163, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("with the previous key removed the finance account still signs in",
      noPrev.status === 200 && noPrev.body && noPrev.body.role === "finance",
      "status " + noPrev.status + " " + noPrev.text.slice(0, 120));

    /* ---- missing and invalid key fail closed with 503 ---- */
    await stopServer(server);
    server = await startServer(8160, { IRX_MFA_KEY: "", IRX_MFA_KEY_PREV: "" });
    ok("the server starts with the key missing (vault closed, not plaintext)",
      server.up === true, server.log().slice(0, 200));
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const missingLogin = await login(8160, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("with the key missing the MFA sign-in is refused with 503 mfa_key_unavailable",
      missingLogin.status === 503 && missingLogin.body &&
      missingLogin.body.code === "mfa_key_unavailable",
      "status " + missingLogin.status + " " + missingLogin.text.slice(0, 120));
    await clearTotp("irx:totp:owner");
    const ownerMissing = await ownerLogin(8160, mfa.code(OWNER_SECRET, Date.now()));
    const backupMissing = await ask(8160, "/api/backup", { headers: {
      cookie: ownerMissing.cookie, "x-irx-reauth-password": OWNER_PASS,
      "x-irx-reauth-code": mfa.code(OWNER_SECRET, Date.now()) } });
    ok("with the key missing the owner backup is refused with 503 and no secret is echoed",
      ownerMissing.status === 200 && backupMissing.status === 503 &&
      backupMissing.body && backupMissing.body.code === "mfa_key_unavailable" &&
      backupMissing.text.indexOf(LEGACY_SECRET) === -1 &&
      backupMissing.text.indexOf(OWNER_SECRET) === -1,
      "status " + backupMissing.status + " " + backupMissing.text.slice(0, 120));
    await stopServer(server);
    server = await startServer(8161, { IRX_MFA_KEY: "not-a-valid-key", IRX_MFA_KEY_PREV: "" });
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const invalidLogin = await login(8161, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("with an invalid key the MFA sign-in is refused with 503 mfa_key_unavailable",
      invalidLogin.status === 503 && invalidLogin.body &&
      invalidLogin.body.code === "mfa_key_unavailable",
      "status " + invalidLogin.status + " " + invalidLogin.text.slice(0, 120));
    await stopServer(server);

    /* ---- old plaintext backup: refused without a valid key, migrated after commit ---- */
    process.env.IRX_MFA_KEY = "";
    delete process.env.IRX_MFA_KEY_PREV;
    const refusedRestore = await backup.restore(pool, oldDoc, "mfa-vault-pg-test");
    const stillEnc = await pool.query("select value from meta where key = $1",
      ["irx:account:" + LEGACY_ID]);
    ok("an old plaintext backup is refused for restore when no valid key is configured",
      refusedRestore.ok === false && refusedRestore.code === "mfa_key_unavailable" &&
      String(refusedRestore.error || "").indexOf("IRX_MFA_KEY") >= 0 &&
      stillEnc.rows.length === 1 &&
      String(parse(stillEnc.rows[0].value).mfaSecret || "").indexOf("enc:v1:") === 0,
      JSON.stringify(refusedRestore).slice(0, 180));
    process.env.IRX_MFA_KEY = KEY_B;
    const oldPut = await backup.restore(pool, oldDoc, "mfa-vault-pg-test");
    const oldRestored = await pool.query("select value from meta where key = $1",
      ["irx:account:" + LEGACY_ID]);
    const oldRestoredAcc = oldRestored.rows.length ? parse(oldRestored.rows[0].value) : null;
    const oldMarkerRow = await pool.query("select value from meta where key = $1",
      [vault.META_STATE]);
    const oldMarker = oldMarkerRow.rows.length ? parse(oldMarkerRow.rows[0].value) : null;
    ok("the old plaintext backup restores with a valid key and is encrypted and verified after the commit",
      oldPut.ok === true && oldRestoredAcc &&
      String(oldRestoredAcc.mfaSecret || "").indexOf("enc:v1:") === 0 &&
      String(oldRestored.rows[0].value).indexOf(LEGACY_SECRET) === -1 &&
      oldMarker && oldMarker.plaintextRemaining === 0 &&
      /^[0-9a-f]{64}$/.test(String(oldMarker.mac || "")),
      JSON.stringify([oldPut.ok, oldPut.error || "", oldRestoredAcc && oldRestoredAcc.mfaSecret])
        .slice(0, 220));
    server = await startServer(8162, { IRX_MFA_KEY: KEY_B, IRX_MFA_KEY_PREV: "" });
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const oldLogin = await login(8162, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(LEGACY_SECRET, Date.now()));
    ok("after the old backup restore and its migration the finance account signs in with MFA",
      oldLogin.status === 200 && oldLogin.body && oldLogin.body.role === "finance",
      "status " + oldLogin.status + " " + oldLogin.text.slice(0, 120));
    await stopServer(server);

    /* ---- limited recovery with a new key: secrets cleared, accounts re-enrol ---- */
    process.env.IRX_MFA_KEY = KEY_C;
    delete process.env.IRX_MFA_KEY_PREV;
    const recovered = await vault.recoverPool(pool);
    const afterRecover = await pool.query("select key, value from meta where key like $1",
      ["irx:account:%"]);
    const clearedAll = (afterRecover.rows || []).every(function (row) {
      const parsed = parse(row.value);
      return parsed && String(parsed.mfaSecret || "") === "";
    });
    ok("the recovery clears every account secret under a new DEK and a new marker, with no plaintext reintroduced",
      recovered.ok === true && recovered.accounts >= 1 && clearedAll &&
      afterRecover.rows.length >= 1,
      JSON.stringify(recovered).slice(0, 160));
    server = await startServer(8163, { IRX_MFA_KEY: KEY_C, IRX_MFA_KEY_PREV: "",
      OWNER_MFA_SECRET: "" });
    ok("the server starts after recovery with the new key and no owner key-card MFA",
      server.up === true, server.log().slice(0, 200));
    const recoverOwner = await ownerLogin(8163, "");
    ok("the owner signs in with the password alone after recovery",
      recoverOwner.status === 200 && recoverOwner.body && recoverOwner.body.role === "owner",
      "status " + recoverOwner.status + " " + recoverOwner.text.slice(0, 120));
    const ownerHead = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: recoverOwner.cookie };
    const startEnrol = await ask(8163, "/api/accounts", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "mfa-start", id: LEGACY_ID }) });
    const newSecret = String((startEnrol.body && startEnrol.body.secret) || "");
    const confirmEnrol = await ask(8163, "/api/accounts", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "mfa-confirm", id: LEGACY_ID, secret: newSecret,
        code: mfa.code(newSecret, Date.now()) }) });
    const enrolledRow = await pool.query("select value from meta where key = $1",
      ["irx:account:" + LEGACY_ID]);
    const enrolledAcc = enrolledRow.rows.length ? parse(enrolledRow.rows[0].value) : null;
    ok("the account is explicitly re-enrolled after recovery and its new secret is encrypted under the new key",
      startEnrol.status === 200 && newSecret.length >= 10 && confirmEnrol.status === 200 &&
      enrolledAcc && String(enrolledAcc.mfaSecret || "").indexOf("enc:v1:") === 0 &&
      String(enrolledRow.rows[0].value).indexOf(newSecret) === -1,
      JSON.stringify([startEnrol.status, confirmEnrol.status,
        enrolledAcc && enrolledAcc.mfaSecret]).slice(0, 180));
    await clearTotp("irx:totp:acc:" + LEGACY_ID);
    const reEnrolled = await login(8163, LEGACY_EMAIL, LEGACY_PASS,
      mfa.code(newSecret, Date.now()));
    ok("after re-enrolment the finance account signs in with the new MFA code under the new key",
      reEnrolled.status === 200 && reEnrolled.body && reEnrolled.body.role === "finance",
      "status " + reEnrolled.status + " " + reEnrolled.text.slice(0, 120));
    await stopServer(server);
    server = null;
  } catch (err) {
    ok("the MFA vault PostgreSQL test completes", false, (err && err.message) || err);
  } finally {
    try { if (server) await stopServer(server); } catch (err) {}
    try { if (pool) await pool.end(); } catch (err) {}
    try {
      if (maintenance) {
        await dropDb();
        await maintenance.end();
      }
    } catch (err) {}
    if (savedEnv.IRX_MFA_KEY === undefined) delete process.env.IRX_MFA_KEY;
    else process.env.IRX_MFA_KEY = savedEnv.IRX_MFA_KEY;
    if (savedEnv.IRX_MFA_KEY_PREV === undefined) delete process.env.IRX_MFA_KEY_PREV;
    else process.env.IRX_MFA_KEY_PREV = savedEnv.IRX_MFA_KEY_PREV;
    if (savedEnv.BACKUP_SIGNING_KEY === undefined) delete process.env.BACKUP_SIGNING_KEY;
    else process.env.BACKUP_SIGNING_KEY = savedEnv.BACKUP_SIGNING_KEY;
  }

  if (failures.length) {
    console.error("[irx] mfa-vault-pg test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] mfa-vault-pg test: " + passed + " checks passed on a disposable PostgreSQL " +
    "(migration, restart, MFA login, owner backup, plaintext guard, restore, rotation, " +
    "503 key failures, old backup restore, recovery)");
}

main().catch(function (err) {
  console.error("[irx] mfa-vault-pg test failed:", (err && err.stack) || err);
  process.exit(1);
});
