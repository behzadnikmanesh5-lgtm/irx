/* IRX — Round 43: the real backup and restore on a disposable PostgreSQL.
   This is the proof the six-part self-test was waiting for: two databases of
   this run's own, made beside the test database and dropped with it, with the
   app's real backup module over the real `pg` driver and no live database.

   It proves, on real rows:
   - the two connections are told apart before any write (hosts and database
     identity), and the live database is counted before and after;
   - the six-part selftest runs on the development database: backup, test row,
     restore, damaged file refused, live untouched;
   - a fresh dump is signed and validates; a row changed without a new
     signature, a row changed and re-checksummed with the old signature, a
     changed checksum field and a file signed with another key are each refused
     with the reason that names them; without the key no dump is made;
   - a restore removes an extra row, puts back a deleted row and the meta JSON,
     and a new connection reads what the restore wrote (not a pool's copy);
   - the live database is untouched by the whole run.

   It runs only when IRX_PG_TEST_URL is set, and only on a local database whose
   name is not the live string: it creates `irx_bk_live` and `irx_bk_dev` beside
   it, writes only into those two, and never opens DATABASE_URL. No live
   database, no secret, no production host; it needs no channel and no server. */
const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

/* A connection that is closed by the server or by the end of its pool can
   raise an event of its own after the last await of this script. A concise
   line at the end of the step says what it was; a dump of the socket and the
   client says nothing a reader can use. */
function brief(value) {
  if (value && value.stack) return String(value.stack).slice(0, 300);
  if (value && value.message) return String(value.message).slice(0, 300);
  if (value && value.constructor && value.constructor.name) {
    return value.constructor.name;
  }
  return String(value).slice(0, 300);
}
process.on("unhandledRejection", function (reason) {
  console.error("[irx] backup-pg: an unhandled rejection: " + brief(reason));
  process.exit(1);
});
process.on("uncaughtException", function (err) {
  console.error("[irx] backup-pg: an uncaught error: " + brief(err));
  process.exit(1);
});

/* A local database only, and never the live string itself: this test creates
   two databases on the server it is given. A remote host is refused rather than
   written to. */
function safe(raw) {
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
  if (!local) {
    return { ok: false, why: "the backup test creates its two databases beside a local " +
      "test database; the host is not local" };
  }
  if (String(process.env.DATABASE_URL || "").trim() === raw) {
    return { ok: false, why: "it is the same string as DATABASE_URL: refusing the live one" };
  }
  return { ok: true, host: host, database: database };
}

async function main() {
  if (!URL_) {
    console.log("[irx] backup-pg: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safe(URL_);
  if (!checked.ok) {
    console.error("[irx] backup-pg: " + checked.why + "; nothing ran");
    process.exit(1);
  }
  const { Client, Pool } = require("pg");

  const LIVE_DB = "irx_bk_live";
  const DEV_DB = "irx_bk_dev";
  function urlFor(name, host) {
    const parsed = new URL(URL_);
    parsed.pathname = "/" + name;
    if (host) parsed.hostname = host;
    return parsed.toString();
  }
  /* Two hostnames for the same local server: the gate compares hosts, and the
     identity query behind it compares the databases themselves. */
  const liveUrl = urlFor(LIVE_DB, checked.host);
  const devHost = checked.host === "localhost" ? "127.0.0.1" : "localhost";
  const devUrl = urlFor(DEV_DB, devHost);

  const saved = {
    IRX_ENV: process.env.IRX_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_DEV: process.env.DATABASE_URL_DEV,
    BACKUP_SIGNING_KEY: process.env.BACKUP_SIGNING_KEY
  };
  const KEY = "round43-backup-test-signing-key-0000000000000000";
  const OTHER_KEY = "round43-another-signing-key-11111111111111111";

  /* The live process of this test: the production word, the live string and no
     development string (the pair is contradictory in one process); the
     development connection is handed to the backup module by its own setter. */
  process.env.IRX_ENV = "production";
  process.env.DATABASE_URL = liveUrl;
  delete process.env.DATABASE_URL_DEV;
  process.env.BACKUP_SIGNING_KEY = KEY;

  const store = require("../server/store.js");
  const db = require("../server/db.js");
  const backup = require("../server/backup.js");
const odr = require("../server/odr.js");

  let maintenance = null;

  /* A pool or a client with no 'error' listener turns an idle connection's
     error into an uncaught exception of the whole process; every connection
     this test holds gets its listener, so a closed socket is an event and not
     a crash. */
  function quiet(one) {
    if (one && typeof one.on === "function") one.on("error", function () {});
    return one;
  }

  async function dropDb(name) {
    try {
      await maintenance.query(
        "select pg_terminate_backend(pid) from pg_stat_activity " +
        "where datname = $1 and pid <> pg_backend_pid()", [name]);
    } catch (err) { /* nothing left to terminate */ }
    try {
      await maintenance.query("drop database if exists " + name + " with (force)");
    } catch (err) {
      await maintenance.query("drop database if exists " + name);
    }
  }

  try {
    maintenance = quiet(new Client({ connectionString: URL_, ssl: false }));
    await maintenance.connect();
    await dropDb(LIVE_DB);
    await maintenance.query("create database " + LIVE_DB);
    await dropDb(DEV_DB);
    await maintenance.query("create database " + DEV_DB);
    ok("the two test databases are made beside the test database", true);

    /* The live database of this run: the base schema and one sentinel row, so
       "untouched" is a number and a row, not a promise. */
    const liveSetup = quiet(new Pool({ connectionString: liveUrl, ssl: false, max: 2 }));
    try {
      await db.ensure(liveSetup);
      await liveSetup.query(
        "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
        ["LIVE-1", "Live sentinel (not real)", "round 43", "test", Date.now()]);
    } finally {
      await liveSetup.end();
    }

    const env = store.environment();
    ok("the test process is a valid production host with its live string only",
      env.production === true && env.blocked === false &&
      String(process.env.DATABASE_URL_DEV || "") === "",
      JSON.stringify(env));

    const paired = await backup.setDev(devUrl);
    ok("the development connection is accepted beside the live one and its schema is ready",
      paired.ok === true && paired.dev && paired.dev.database === DEV_DB &&
      String(paired.dev.host).length > 0, JSON.stringify(paired).slice(0, 200));
    quiet(backup.live());
    quiet(backup.dev());

    const pair = backup.separate();
    const proof = await backup.apart();
    ok("the two connections are proven apart before any write: hosts and database identity",
      pair.ok === true && proof.ok === true && Boolean(proof.live) &&
      Boolean(proof.dev) && proof.live !== proof.dev,
      JSON.stringify([pair.why, proof]).slice(0, 220));

    const liveBefore = await backup.counts(backup.live());
    ok("the live database holds its sentinel row before the test",
      liveBefore.contacts === 1, JSON.stringify(liveBefore).slice(0, 220));

    /* ---- the six-part selftest on the development database ---- */
    const selftest = await backup.selftest("round43");
    const st = selftest.tests || {};
    ok("the six-part selftest runs on the disposable database and every part passes",
      selftest.ok === true &&
      st.environmentsDiffer && st.environmentsDiffer.ok === true &&
      st.databaseIdentity && st.databaseIdentity.ok === true &&
      st.devBackup && st.devBackup.ok === true &&
      st.testRowWritten && st.testRowWritten.ok === true &&
      st.restoreBack && st.restoreBack.ok === true &&
      st.damagedFileRefused && st.damagedFileRefused.ok === true &&
      st.liveUntouched && st.liveUntouched.ok === true,
      JSON.stringify(selftest).slice(0, 260));

    /* ---- the signature, one refusal at a time ---- */
    const dev = backup.dev();
    const doc = await backup.dump(dev);
    const fresh = backup.validate(doc);
    ok("a fresh backup of the development database is signed and validates",
      fresh.ok === true && String(doc.signature).length === 64 &&
      String(doc.checksum).length === 64 && doc.product === "IRX backup" &&
      Boolean(doc.signedAt) && Boolean(doc.at) &&
      Array.isArray(doc.tables.contacts) && doc.tables.contacts.length >= 0,
      fresh.why);

    function clone(value) { return JSON.parse(JSON.stringify(value)); }

    const rowChanged = clone(doc);
    rowChanged.tables.contacts.push({ id: "HAND-1", name: "hand written", title: "",
      channel: "", at_ms: 0, rev: 1 });
    const rowChangedCheck = backup.validate(rowChanged);
    ok("a row added without a new signature is refused and the refusal names the signature",
      rowChangedCheck.ok === false &&
      String(rowChangedCheck.why).indexOf("signature") >= 0, rowChangedCheck.why);

    const rehashed = clone(doc);
    rehashed.tables.contacts.push({ id: "HAND-2", name: "hand written twice", title: "",
      channel: "", at_ms: 0, rev: 1 });
    rehashed.checksum = backup.checksum(JSON.stringify(rehashed.tables));
    const rehashedCheck = backup.validate(rehashed);
    ok("a row added and re-checksummed with the old signature is refused",
      rehashedCheck.ok === false &&
      String(rehashedCheck.why).indexOf("signature") >= 0, rehashedCheck.why);

    const badHash = clone(doc);
    badHash.checksum = "0".repeat(64);
    const badHashCheck = backup.validate(badHash);
    ok("a file whose checksum field was changed is refused and names the checksum",
      badHashCheck.ok === false &&
      String(badHashCheck.why).indexOf("checksum") >= 0, badHashCheck.why);

    process.env.BACKUP_SIGNING_KEY = OTHER_KEY;
    const otherSignature = backup.signatureOf(doc.checksum);
    process.env.BACKUP_SIGNING_KEY = KEY;
    const foreign = clone(doc);
    foreign.signature = otherSignature;
    const foreignCheck = backup.validate(foreign);
    ok("a file signed with another key is refused",
      foreignCheck.ok === false && otherSignature !== doc.signature &&
      String(foreignCheck.why).indexOf("signature") >= 0, foreignCheck.why);

    delete process.env.BACKUP_SIGNING_KEY;
    let noKey = "";
    try { await backup.dump(dev); } catch (err) { noKey = String((err && err.message) || ""); }
    process.env.BACKUP_SIGNING_KEY = KEY;
    ok("without the signing key no backup is made and the refusal names the key",
      noKey.indexOf("BACKUP_SIGNING_KEY") >= 0, noKey);

    /* ---- a restore removes what came after and puts back what was before ---- */
    const keepId = "KEEP-" + Date.now();
    const metaKey = "irx:neg:round43-demo";
    const metaValue = JSON.stringify({ id: "NEG-ROUND43", requestId: "REQ-ROUND43",
      supplierId: "SUP-1", status: "open", events: [] });
    const archKey = "irx:product:PRD-ROUND43";
    const archValue = JSON.stringify({ id: "PRD-ROUND43", name: "Round 43 product",
      status: "confirmed", sources: [], history: [] });
    const odrKey = "irx:odr:OD-29-03-TEST";
    const odrValue = JSON.stringify({ id: "OD-29-03-TEST", topic: "identity", status: "active",
      wording: "ODR restore test policy", approvalEvidence: "backup restore test",
      date: "2026-12-31", supersededBy: "", version: 3, previousVersion: { version: 2,
        wording: "old test wording" }, changeHistory: [{ at: Date.now(), by: "owner",
        action: "odr.change", authorization: "test", note: "restore drill" }],
      createdAt: Date.now(), updatedAt: Date.now(), updatedBy: "owner" });
    const odrGrantKey = "irx:odrgrant:USR-READER-TEST";
    const odrGrantValue = JSON.stringify({ accountId: "USR-READER-TEST", active: true,
      topics: ["identity"], grantedBy: "owner", grantedAt: Date.now(), note: "restore drill",
      history: [] });
    await dev.query(
      "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
      [keepId, "Kept row (not real)", "round 43", "test", Date.now()]);
    await dev.query("insert into meta (key, value) values ($1,$2) " +
      "on conflict (key) do update set value = excluded.value", [metaKey, metaValue]);
    await dev.query("insert into meta (key, value) values ($1,$2) " +
      "on conflict (key) do update set value = excluded.value", [archKey, archValue]);
    await dev.query("insert into meta (key, value) values ($1,$2) " +
      "on conflict (key) do update set value = excluded.value", [odrKey, odrValue]);
    await dev.query("insert into meta (key, value) values ($1,$2) " +
      "on conflict (key) do update set value = excluded.value", [odrGrantKey, odrGrantValue]);
    const before = await backup.dump(dev);

    await dev.query(
      "insert into contacts (id, name, title, channel, at_ms) values ($1,$2,$3,$4,$5)",
      ["EXTRA-1", "Extra row (not real)", "round 43", "test", Date.now()]);
    await dev.query("update meta set value = $2 where key = $1", [metaKey, "{\"changed\":true}"]);
    await dev.query("update meta set value = $2 where key = $1", [archKey, "{\"changed\":true}"]);
    await dev.query("delete from contacts where id = $1", [keepId]);

    const put = await backup.restore(dev, before, "round43");
    const afterPut = await backup.counts(dev);
    ok("a restore removes an extra row, puts back the deleted row and the meta JSON, with a snapshot",
      put.ok === true && Boolean(put.snapshot) && put.target === "dev" &&
      put.by === "round43" && afterPut.contacts === before.counts.contacts &&
      afterPut.meta === before.counts.meta,
      JSON.stringify([put.ok, put.error || "", afterPut.contacts, before.counts.contacts,
        afterPut.meta, before.counts.meta]).slice(0, 220));

    /* The Owner Decision Register reads the restored versioned decision and
       its account grant through the same meta store after a reload. */
    odr.forget();
    await odr.attach(dev);
    const restoredOdr = await odr.read({ grants: true }, { role: "owner", id: "USR-OWNER" });
    const restoredGranted = await odr.read({}, { role: "sales", id: "USR-READER-TEST" });
    const restoredDecision = (restoredOdr.decisions || []).filter(function (one) {
      return one.id === "OD-29-03-TEST";
    })[0] || null;
    ok("ODR decision versions, grants and topic-only view survive backup, restore and reload",
      restoredOdr.ok === true && restoredGranted.ok === true && Boolean(restoredDecision) &&
      restoredDecision.version === 3 && restoredDecision.previousVersion &&
      restoredDecision.previousVersion.version === 2 &&
      restoredDecision.changeHistory.length === 1 &&
      (restoredGranted.decisions || []).some(function (one) {
        return one.id === "OD-29-03-TEST" && one.wording === "ODR restore test policy";
      }) && (restoredGranted.decisions || []).every(function (one) {
        return one.approvalEvidence === undefined && one.changeHistory === undefined;
      }), JSON.stringify([restoredDecision && restoredDecision.version,
        (restoredGranted.decisions || []).map(function (one) { return one.id; })]).slice(0, 220));

    /* A new connection, not the pool this process kept: what a restart would
       read is in the database itself. */
    const reader = quiet(new Client({ connectionString: devUrl, ssl: false }));
    await reader.connect();
    try {
      const keptRows = await reader.query("select id, name from contacts where id = $1",
        [keepId]);
      const extraRows = await reader.query("select id from contacts where id = $1", ["EXTRA-1"]);
      const metaRows = await reader.query("select value from meta where key = $1", [metaKey]);
      const archRows = await reader.query("select value from meta where key = $1", [archKey]);
      ok("a new connection reads the restored row and the meta JSON, and no extra row",
        keptRows.rows.length === 1 && keptRows.rows[0].name === "Kept row (not real)" &&
        extraRows.rows.length === 0 &&
        metaRows.rows.length === 1 && String(metaRows.rows[0].value) === metaValue &&
        archRows.rows.length === 1 && String(archRows.rows[0].value) === archValue,
        JSON.stringify([keptRows.rows.length, extraRows.rows.length, metaRows.rows.length,
          archRows.rows.length, metaRows.rows[0] && metaRows.rows[0].value]).slice(0, 220));
    } finally {
      await reader.end();
    }

    /* ---- the live database: the same counts and the same row ---- */
    const liveAfter = await backup.counts(backup.live());
    const liveRows = await backup.live().query("select id, name from contacts");
    ok("the live database is untouched: the same counts and the same sentinel row",
      JSON.stringify(liveAfter) === JSON.stringify(liveBefore) &&
      liveRows.rows.length === 1 && liveRows.rows[0].id === "LIVE-1" &&
      liveRows.rows[0].name === "Live sentinel (not real)",
      JSON.stringify([liveBefore, liveAfter]).slice(0, 240));
  } catch (err) {
    ok("the backup and restore test completes", false, (err && err.message) || err);
  } finally {
    /* Pools first, then the two databases: a dropped database is not left with
       a connection pointing at it. The disposable databases are dropped even
       when a check failed; a leftover would be cleared by the next run. */
    try {
      const livePool = backup.live();
      if (livePool) await livePool.end();
    } catch (err) {}
    try {
      const devPool = backup.dev();
      if (devPool) await devPool.end();
    } catch (err) {}
    try {
      if (maintenance) {
        await dropDb(DEV_DB);
        await dropDb(LIVE_DB);
      }
    } catch (err) {}
    try { if (maintenance) await maintenance.end(); } catch (err) {}
    if (saved.IRX_ENV === undefined) delete process.env.IRX_ENV;
    else process.env.IRX_ENV = saved.IRX_ENV;
    if (saved.DATABASE_URL === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = saved.DATABASE_URL;
    if (saved.DATABASE_URL_DEV === undefined) delete process.env.DATABASE_URL_DEV;
    else process.env.DATABASE_URL_DEV = saved.DATABASE_URL_DEV;
    if (saved.BACKUP_SIGNING_KEY === undefined) delete process.env.BACKUP_SIGNING_KEY;
    else process.env.BACKUP_SIGNING_KEY = saved.BACKUP_SIGNING_KEY;
  }

  if (failures.length) {
    console.error("[irx] backup-pg test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] backup-pg test: " + passed + " checks passed on a disposable PostgreSQL " +
    "(signed dump, signature and checksum refusals, restore with meta JSON, new connection, " +
    "live untouched)");
}

main().catch(function (err) {
  console.error("[irx] backup-pg test failed:", (err && err.stack) || err);
  process.exit(1);
});
