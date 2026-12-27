/* IRX — the pilot readiness reading: one answer about this process and its
   database, taken from the facts the server already holds. No secret, no host,
   no address and no record is in it: only booleans, counts and short words.

   It reads and never changes anything: not a record, not a setting. A required
   check that fails means the process is not ready to carry a pilot on that point
   (records lost on restart, a schema column missing, no sign-in gate, no audit
   trail in the database); an advisory check is a hardening step, named so the
   owner can see it without it blocking the reading. */

const REQUIRED = "required";
const ADVISORY = "advisory";

function check(key, title, level, ok, note) {
  return { key: key, title: title, level: level, ok: Boolean(ok), note: note || "" };
}

function size(list) {
  return Array.isArray(list) ? list.length : 0;
}

/* The store, auth and backup are read here, when the reading is taken, not when
   this file is loaded: the store itself loads this file, and a top-level cycle
   would hand both a half-made module. */
async function read() {
  const store = require("./store.js");
  const auth = require("./auth.js");
  const backup = require("./backup.js");
  const snap = store.snapshot() || {};
  const data = snap.data || {};
  const pool = Boolean(snap.pool);
  const env = store.environment();
  const audit = await store.auditTrail(1);
  const quick = backup.quick();
  const outbox = snap.outbox || {};
  const stored = snap.storage === "postgres";
  const indexes = Number(snap.indexes || 0);
  const secret = auth.sessionSecretStatus();
  const checks = [
    check("storage", "Records kept in PostgreSQL", REQUIRED, stored,
      stored ? "the records are written to the database"
        : "the records stay in this process and are lost on restart" +
          (snap.reason ? " (" + String(snap.reason).slice(0, 120) + ")" : "")),
    check("tradeTables", "Trade tables in the database", REQUIRED,
      pool && snap.trade === true,
      pool && snap.trade === true ? "the case, offer, auction and outbox tables are present"
        : (pool ? "the trade tables are not in this database yet" : "no database is attached")),
    check("ownerColumns", "Row owner column", REQUIRED, pool && snap.owner === true,
      pool && snap.owner === true ? "the owner column of the proposal 005 is present"
        : (pool ? "the owner column is not in this database" : "no database is attached")),
    check("ownerIndexes", "Owner indexes (5 of 5)", REQUIRED, pool && indexes === 5,
      pool ? indexes + " of 5 indexes are present" : "no database is attached"),
    check("signIn", "Owner sign-in configured", REQUIRED, Boolean(auth.enabled()),
      auth.enabled() ? "the sign-in gate is on"
        : "no owner identity is configured (USR-OWNER or bootstrap credentials)"),
    check("sessionSecret", "Stable independent session signing key", REQUIRED, secret.ok,
      secret.ok ? "SESSION_SECRET is configured and independent of the vault key"
        : secret.reason === "missing"
          ? "SESSION_SECRET is missing: production sign-in and multi-instance sessions need a stable independent secret"
          : "SESSION_SECRET is " + secret.reason + ": it must be an independent secret of at least " +
            secret.minLength + " characters"),
    check("auditTrail", "Audit trail in the database", REQUIRED,
      Boolean(audit && audit.ok && audit.storage === "postgres"),
      audit && audit.storage === "postgres" ? "the audit trail is read from the database"
        : "the audit trail is kept in this process only"),
    check("secondFactor", "Second factor for the owner", ADVISORY, Boolean(auth.mfa()),
      auth.mfa() ? "a sign-in code is asked for" : "the owner account has no second factor"),
    check("outboxDurable", "Outbox rows kept in a table", ADVISORY,
      Boolean(outbox.durable),
      outbox.durable ? "outbox rows are written to the database: the PostgreSQL " +
          "suites read a queued row back after a real restart and try it without losing it"
        : "outbox rows are kept in this process only: DATABASE_URL (with the trade " +
          "tables of the migrations) is what makes them durable"),
    check("backupSigning", "Signed backup key", ADVISORY, Boolean(backup.signing()),
      backup.signing() ? "a backup can be signed with BACKUP_SIGNING_KEY"
        : "BACKUP_SIGNING_KEY is not set: no backup is made and no restore runs"),
    check("restoreSeparate", "Separate development database", ADVISORY,
      Boolean(quick && quick.separate),
      quick && quick.separate ? "a restore can run to another database"
        : (quick && quick.why) || "DATABASE_URL_DEV is not set")
  ];
  const required = checks.filter(function (one) { return one.level === REQUIRED; });
  const advisory = checks.filter(function (one) { return one.level === ADVISORY; });
  return {
    ok: true,
    at: new Date().toISOString(),
    storage: snap.storage || "memory",
    env: env.mode || "",
    version: Number(snap.version) || 0,
    ready: required.every(function (one) { return one.ok; }),
    summary: {
      required: { total: required.length,
        passed: required.filter(function (one) { return one.ok; }).length },
      advisory: { total: advisory.length,
        passed: advisory.filter(function (one) { return one.ok; }).length }
    },
    checks: checks,
    counts: {
      buyers: size(data.buyers), suppliers: size(data.suppliers),
      products: size(data.products), requests: size(data.requests),
      deals: size(data.deals), offers: size(data.offers),
      messages: size(data.messages)
    },
    note: "a reading of this process and its database: no secret, no host and no record is in it"
  };
}

module.exports = { REQUIRED: REQUIRED, ADVISORY: ADVISORY, check: check, read: read };
