/* IRX — the controlled server-side owner recovery command.

   No HTTP endpoint exists for recovery. Run this on the server (or in a
   maintenance job) with the database connection and the owner env key-card values
   already set in the environment:

     node tools/owner-recover.js preflight
     node tools/owner-recover.js recover --confirm
     node tools/owner-recover.js recover --confirm --reset-password
     node tools/owner-recover.js recover --confirm --reset-mfa
     node tools/owner-recover.js transfer-mfa --confirm

   - preflight is read-only: it reports whether USR-OWNER exists, is active, holds
     the owner role, has a password and MFA, and whether the env vault key parses.
     It never prints a secret, a salt, a hash or a connection string.
   - recover restores USR-OWNER as the active primary owner, ends every owner
     session, and records an audit line. It creates no session or token and never
     returns a credential. --reset-password and --reset-mfa are explicit choices.
   - transfer-mfa seals the env OWNER_MFA_SECRET into an owner account that has
     no MFA yet, once; it refuses to overwrite an existing secret.

   The database is the deployment's own: DATABASE_URL_DEV for IRX_ENV=preview,
   DATABASE_URL for IRX_ENV=production. The target host and database name are
   printed in shortened form, never the full connection string. */

function usage() {
  console.log("usage: node tools/owner-recover.js preflight");
  console.log("       node tools/owner-recover.js recover --confirm [--reset-password] [--reset-mfa] [--clear-mfa]");
  console.log("       node tools/owner-recover.js transfer-mfa --confirm");
}

function poolFor(url) {
  const { Pool } = require("pg");
  return new Pool({
    connectionString: url,
    max: 2,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false
      : { rejectUnauthorized: String(process.env.IRX_DB_TLS_INSECURE || "").trim() !== "1" }
  });
}

function targetOf(url) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname || "";
    const dbName = (parsed.pathname || "").replace(/^\//, "");
    const mask = host.length > 14 ? host.slice(0, 6) + "…" + host.slice(-6) : host;
    return { host: mask, database: dbName };
  } catch (err) {
    return { host: "", database: "" };
  }
}

function databaseUrl() {
  const env = String(process.env.IRX_ENV || "").trim();
  if (env !== "production" && env !== "preview") {
    return { ok: false, why: "IRX_ENV must be production or preview for the recovery command" };
  }
  const value = env === "preview"
    ? String(process.env.DATABASE_URL_DEV || "").trim()
    : String(process.env.DATABASE_URL || "").trim();
  if (!value) {
    return { ok: false, why: (env === "preview" ? "DATABASE_URL_DEV" : "DATABASE_URL") + " is not set" };
  }
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    return { ok: false, why: "the database string is not a postgres URL" };
  }
  return { ok: true, url: value, env: env };
}

async function preflight() {
  const target = databaseUrl();
  if (!target.ok) {
    console.log(JSON.stringify({ ok: false, error: target.why }, null, 2));
    return 1;
  }
  const pool = poolFor(target.url);
  try {
    const exists = await pool.query("select to_regclass('public.meta') as table_name");
    if (!exists.rows.length || !exists.rows[0].table_name) {
      console.log(JSON.stringify({ ok: false, error: "the meta table is not present" }, null, 2));
      return 1;
    }
    const rows = await pool.query(
      "select key, value from meta where key = $1 or key = $2",
      ["irx:account:USR-OWNER", "irx:owner:initialized"]);
    const byKey = {};
    (rows.rows || []).forEach(function (row) { byKey[row.key] = row.value; });
    let owner = null;
    let ownerError = "";
    if (byKey["irx:account:USR-OWNER"]) {
      try {
        const record = JSON.parse(byKey["irx:account:USR-OWNER"]);
        owner = {
          id: record.id || "",
          name: record.name || "",
          email: record.email || "",
          role: record.role || "",
          active: Boolean(record.active),
          pending: Boolean(record.invite),
          hasPassword: Boolean(record.salt && record.hash),
          hasMfa: Boolean(record.mfaSecret),
          credentialVersion: Number(record.credVersion || 0)
        };
      } catch (err) {
        ownerError = "the stored owner record is not valid JSON";
      }
    }
    const sessionRows = await pool.query(
      "select value from meta where key like 'irx:session:%'");
    let sessionCount = 0;
    let sessionOpen = 0;
    (sessionRows.rows || []).forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (!record || !record.id) return;
        sessionCount += 1;
        if (!record.ended) sessionOpen += 1;
      } catch (err) { /* a malformed row is not counted as a session */ }
    });
    let vaultKeyValid = false;
    let mfaReadable = null;
    let mfaReason = "";
    let ownerSecret = "";
    try {
      require("../server/mfaVault.js")._parseKey(String(process.env.IRX_MFA_KEY || "").trim(), "IRX_MFA_KEY");
      vaultKeyValid = true;
    } catch (err) {
      vaultKeyValid = false;
    }
    if (owner && owner.hasMfa && byKey["irx:account:USR-OWNER"]) {
      try {
        const stored = JSON.parse(byKey["irx:account:USR-OWNER"]);
        ownerSecret = String(stored.mfaSecret || "");
      } catch (err) { ownerSecret = ""; }
    }
    if (ownerSecret && ownerSecret.indexOf("enc:v1:") === 0) {
      const vault = require("../server/mfaVault.js");
      const keys = vault.envKeys();
      if (keys.error) {
        mfaReadable = false;
        mfaReason = String((keys.error && (keys.error.reason || keys.error.code)) || "invalid_key");
      } else if (!keys.current) {
        mfaReadable = false;
        mfaReason = "missing_key";
      } else {
        try {
          const vaultRows = await pool.query("select key, value from meta where key = $1 or key = $2",
            [vault.META_DEK, vault.META_STATE]);
          const stored = {};
          (vaultRows.rows || []).forEach(function (row) { stored[row.key] = row.value; });
          const dekRecord = stored[vault.META_DEK] ? JSON.parse(stored[vault.META_DEK]) : null;
          const marker = stored[vault.META_STATE] ? JSON.parse(stored[vault.META_STATE]) : null;
          const candidates = [keys.current];
          if (keys.previous) candidates.push(keys.previous);
          let rawDek = null;
          for (const candidate of candidates) {
            if (marker && !vault._markerOk(marker, candidate)) continue;
            const unwrapped = dekRecord ? vault._unwrapDek(dekRecord, candidate) : null;
            if (unwrapped) { rawDek = unwrapped; break; }
          }
          if (!rawDek || !dekRecord) {
            mfaReadable = false;
            mfaReason = "vault_key_mismatch";
          } else {
            vault._openValue({ dek: rawDek, dekId: dekRecord.dekId }, "USR-OWNER", ownerSecret);
            mfaReadable = true;
          }
        } catch (err) {
          mfaReadable = false;
          mfaReason = String((err && (err.reason || err.code || err.message)) || "unreadable");
        }
      }
    } else if (ownerSecret) {
      mfaReadable = true;
      mfaReason = "legacy_plaintext";
    }
    const out = {
      ok: Boolean(owner && owner.active && owner.role === "owner"),
      environment: target.env,
      target: targetOf(target.url),
      initialized: String(byKey["irx:owner:initialized"] || "") === "1",
      owner: owner,
      ownerError: ownerError,
      mfaReadable: mfaReadable,
      mfaReason: mfaReason,
      sessions: { total: sessionCount, open: sessionOpen },
      sessionKeySource: String(process.env.SESSION_SECRET || "").length ? "SESSION_SECRET"
        : (String(process.env.IRX_MFA_KEY || "").trim().length ? "IRX_MFA_KEY" : "process-random"),
      env: {
        passwordConfigured: Boolean(String(process.env.OWNER_PASSWORD || "").length ||
          String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0),
        mfaConfigured: Boolean(String(process.env.OWNER_MFA_SECRET || "").trim()),
        vaultKeyValid: vaultKeyValid
      }
    };
    console.log(JSON.stringify(out, null, 2));
    return out.ok ? 0 : 2;
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: String((err && err.message) || err).slice(0, 200) }, null, 2));
    return 1;
  } finally {
    try { await pool.end(); } catch (err) {}
  }
}

async function withAccounts(fn) {
  const target = databaseUrl();
  if (!target.ok) {
    console.log(JSON.stringify({ ok: false, error: target.why }, null, 2));
    return 1;
  }
  const accounts = require("../server/accounts.js");
  const pool = poolFor(target.url);
  try {
    await pool.query("select 1 from meta limit 1");
    await accounts.attach(pool);
    const result = await fn(accounts, target);
    console.log(JSON.stringify(Object.assign({ environment: target.env, target: targetOf(target.url) },
      result), null, 2));
    return result && result.ok ? 0 : 1;
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: String((err && err.message) || err).slice(0, 200) }, null, 2));
    return 1;
  } finally {
    try { await pool.end(); } catch (err) {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = String(args[0] || "");
  const confirm = args.indexOf("--confirm") !== -1;
  if (!command || command === "--help" || command === "-h") {
    usage();
    return 0;
  }
  if (command === "preflight") return preflight();
  if (command === "recover") {
    if (!confirm) {
      console.log("recover needs --confirm; nothing was changed");
      return 1;
    }
    return withAccounts(function (accounts) {
      return accounts.recoverOwner({
        confirm: true,
        resetPassword: args.indexOf("--reset-password") !== -1,
        resetMfa: args.indexOf("--reset-mfa") !== -1,
        clearMfa: args.indexOf("--clear-mfa") !== -1
      });
    });
  }
  if (command === "transfer-mfa") {
    if (!confirm) {
      console.log("transfer-mfa needs --confirm; nothing was changed");
      return 1;
    }
    return withAccounts(function (accounts) {
      return accounts.transferOwnerMfa({ confirm: true });
    });
  }
  usage();
  return 1;
}

main().then(function (code) {
  process.exitCode = code;
}).catch(function (err) {
  console.error("[irx] owner recovery failed:", (err && err.message) || err);
  process.exitCode = 1;
});
