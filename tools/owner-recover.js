/* IRX — the controlled server-side owner recovery command.

   No HTTP endpoint exists for recovery. Run this on the server (or in a
   maintenance job) with the database connection and the owner env key-card values
   already set in the environment:

     node tools/owner-recover.js preflight
     node tools/owner-recover.js recover --confirm --expect-fingerprint <fingerprint>
     node tools/owner-recover.js recover --confirm --expect-fingerprint <fingerprint> --reset-password
     node tools/owner-recover.js recover --confirm --expect-fingerprint <fingerprint> --reset-mfa
     node tools/owner-recover.js transfer-mfa --confirm --expect-fingerprint <fingerprint>

   - preflight is read-only: it reports whether USR-OWNER exists, is active, holds
     the owner role, has a password and MFA, whether the env vault key parses and
     the vault records are consistent, how many sessions are open, and whether
     SESSION_SECRET is present, valid and independent. It prints blockers and
     warnings, never a secret, a salt, a hash or a connection string.
   - recover restores USR-OWNER as the active primary owner, ends every owner
     session, and records an audit line. It creates no session or token and never
     returns a credential. --reset-password and --reset-mfa are explicit choices.
     A mutating command requires --expect-fingerprint matching the target computed
     by the same environment and database rules as server/store.js; the target and
     effect are printed before any change. accounts.attach is called with vault
     migration disabled so the command never rewrites unrelated account records;
     a vault key rotation is refused unless --allow-vault-rotation is passed.
   - transfer-mfa seals the env OWNER_MFA_SECRET into an owner account that has
     no MFA yet, once; it refuses to overwrite an existing secret.

   The database is the deployment's own: DATABASE_URL_DEV for IRX_ENV=preview,
   DATABASE_URL for IRX_ENV=production, with the same contradiction rules as
   server/store.js (production with DATABASE_URL_DEV set is refused). The target
   host and database name are printed in shortened form, never the connection
   string. */

function usage() {
  console.log("usage: node tools/owner-recover.js preflight");
  console.log("       node tools/owner-recover.js recover --confirm --expect-fingerprint <fingerprint>" +
    " [--reset-password] [--reset-mfa] [--clear-mfa] [--allow-vault-rotation] [--migrate-vault]");
  console.log("       node tools/owner-recover.js transfer-mfa --confirm" +
    " --expect-fingerprint <fingerprint> [--allow-vault-rotation] [--migrate-vault]");
}

function argValue(args, name) {
  const list = Array.isArray(args) ? args : [];
  for (let i = 0; i < list.length; i += 1) {
    const value = String(list[i] || "");
    if (value === name) return String(list[i + 1] || "");
    if (value.indexOf(name + "=") === 0) return value.slice(name.length + 1);
  }
  return "";
}

function hasArg(args, name) {
  return (Array.isArray(args) ? args : []).indexOf(name) !== -1;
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

function targetInfo(target) {
  const short = targetOf(target.url);
  return {
    host: short.host,
    database: short.database,
    fingerprint: target.fingerprint,
    spec: target.env + ":" + short.database + "@" + short.host
  };
}

/* The database is chosen by store.environment() and store.targetUrl(), the same
   functions the server uses: invalid IRX_ENV and a production host that also
   carries DATABASE_URL_DEV are refused before a connection is made. */
function databaseUrl() {
  const store = require("../server/store.js");
  const env = store.environment();
  if (env.blocked) {
    if (env.contradicted) {
      return { ok: false, code: "env_contradicted",
        why: "IRX_ENV is production but DATABASE_URL_DEV is also set: the environment is contradictory, so no database is chosen" };
    }
    return { ok: false, code: "env_invalid",
      why: "IRX_ENV must be exactly production or preview for the recovery command" };
  }
  const url = String(store.targetUrl() || "").trim();
  if (!url) {
    return { ok: false, code: "database_missing",
      why: (env.mode === "preview" ? "DATABASE_URL_DEV" : "DATABASE_URL") + " is not set" };
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    return { ok: false, code: "database_invalid", why: "the database string is not a postgres URL" };
  }
  const fingerprint = require("./migrate.js").fingerprint(url);
  if (!fingerprint) {
    return { ok: false, code: "target_invalid",
      why: "the database target cannot be read as a host and a database" };
  }
  return { ok: true, url: url, env: env.mode, fingerprint: fingerprint };
}

function parseObject(text) {
  try {
    const parsed = JSON.parse(String(text));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (err) {
    return null;
  }
}

async function readVault(pool) {
  const vault = require("../server/mfaVault.js");
  const cfg = vault.envKeys();
  const rawKey = String(process.env.IRX_MFA_KEY || "").trim();
  const out = {
    keyConfigured: rawKey.length > 0,
    keyValid: Boolean(cfg.current) && !cfg.error,
    keyReason: cfg.error ? String(cfg.error.reason || cfg.error.code || "invalid_key")
      : (rawKey ? (cfg.current ? "" : "invalid_key") : "missing_key"),
    hasDekRecord: false,
    hasStateMarker: false,
    consistent: true,
    reason: "",
    rotationNeeded: false,
    dekRaw: null,
    dekRecord: null
  };
  const rows = await pool.query("select key, value from meta where key = $1 or key = $2",
    [vault.META_DEK, vault.META_STATE]);
  const stored = {};
  (rows.rows || []).forEach(function (row) { stored[row.key] = row.value; });
  out.hasDekRecord = Boolean(stored[vault.META_DEK]);
  out.hasStateMarker = Boolean(stored[vault.META_STATE]);
  const dekRecord = out.hasDekRecord ? parseObject(stored[vault.META_DEK]) : null;
  const marker = out.hasStateMarker ? parseObject(stored[vault.META_STATE]) : null;
  if (out.hasDekRecord && !dekRecord) {
    out.consistent = false;
    out.reason = "dek_unreadable";
  }
  if (out.hasStateMarker && !marker) {
    out.consistent = false;
    out.reason = out.reason || "marker_unreadable";
  }
  if (marker && !dekRecord && out.consistent) {
    out.consistent = false;
    out.reason = "marker_without_dek";
  }
  if (!out.keyValid && (out.hasDekRecord || out.hasStateMarker)) {
    out.consistent = false;
    out.reason = out.reason || out.keyReason || "invalid_key";
  } else if (out.keyValid && (out.hasDekRecord || out.hasStateMarker) && out.consistent) {
    const candidates = [cfg.current];
    if (cfg.previous && cfg.previous.keyId !== cfg.current.keyId) candidates.push(cfg.previous);
    let chosen = null;
    let rawDek = null;
    for (const candidate of candidates) {
      const markerOk = marker ? vault._markerOk(marker, candidate) : true;
      const unwrapped = dekRecord ? vault._unwrapDek(dekRecord, candidate) : null;
      const okDek = dekRecord ? Boolean(unwrapped) : true;
      if (markerOk && okDek) {
        chosen = candidate;
        rawDek = unwrapped;
        break;
      }
    }
    if (!chosen) {
      out.consistent = false;
      out.reason = "vault_key_mismatch";
    } else {
      if (chosen.keyId !== cfg.current.keyId) out.rotationNeeded = true;
      out.dekRaw = rawDek;
      out.dekRecord = dekRecord;
    }
  }
  if (!out.consistent && !out.reason) out.reason = "vault_records_inconsistent";
  return out;
}

function openOwnerMfa(vaultInfo, storedSecret) {
  if (!storedSecret) return { readable: null, reason: "" };
  const value = String(storedSecret);
  if (value.indexOf("enc:v1:") === 0) {
    if (!vaultInfo.keyValid || !vaultInfo.consistent || !vaultInfo.dekRaw ||
        !vaultInfo.dekRecord) {
      return { readable: false,
        reason: vaultInfo.reason || vaultInfo.keyReason || "vault_key_mismatch" };
    }
    try {
      const vault = require("../server/mfaVault.js");
      vault._openValue({ dek: vaultInfo.dekRaw, dekId: vaultInfo.dekRecord.dekId },
        "USR-OWNER", value);
      return { readable: true, reason: "" };
    } catch (err) {
      return { readable: false,
        reason: String((err && (err.reason || err.code || err.message)) || "unreadable") };
    }
  }
  if (value.indexOf("enc:") === 0) {
    return { readable: false, reason: "malformed_encrypted_secret" };
  }
  return { readable: true, reason: "legacy_plaintext" };
}

async function inspectDatabase(pool) {
  const exists = await pool.query("select to_regclass('public.meta') as table_name");
  if (!exists.rows.length || !exists.rows[0].table_name) {
    return { ok: false, error: "the meta table is not present" };
  }
  const rows = await pool.query(
    "select key, value from meta where key = $1 or key = $2",
    ["irx:account:USR-OWNER", "irx:owner:initialized"]);
  const byKey = {};
  (rows.rows || []).forEach(function (row) { byKey[row.key] = row.value; });
  let record = null;
  let owner = null;
  let ownerError = "";
  if (byKey["irx:account:USR-OWNER"]) {
    try {
      record = parseObject(byKey["irx:account:USR-OWNER"]);
      if (!record) throw new Error("not an object");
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
      record = null;
      owner = null;
      ownerError = "the stored owner record is not valid JSON";
    }
  }
  const sessionRows = await pool.query(
    "select value from meta where key like 'irx:session:%'");
  let sessionCount = 0;
  let sessionOpen = 0;
  let ownerOpen = 0;
  (sessionRows.rows || []).forEach(function (row) {
    try {
      const session = JSON.parse(row.value);
      if (!session || !session.id) return;
      sessionCount += 1;
      if (!session.ended) {
        sessionOpen += 1;
        if (session.uid === "USR-OWNER") ownerOpen += 1;
      }
    } catch (err) { /* a malformed row is not counted as a session */ }
  });
  const vault = await readVault(pool);
  const accountRows = await pool.query(
    "select value from meta where key like 'irx:account:%'");
  const scanVault = require("../server/mfaVault.js").scan;
  let plaintextMfaSecrets = 0;
  (accountRows.rows || []).forEach(function (row) {
    try {
      const record = JSON.parse(String(row.value));
      if (record && typeof record === "object") {
        plaintextMfaSecrets += scanVault(record).plaintext.length;
      }
    } catch (err) { /* a malformed account row is left to the vault itself */ }
  });
  return {
    ok: true,
    record: record,
    owner: owner,
    ownerError: ownerError,
    initialized: String(byKey["irx:owner:initialized"] || "") === "1",
    sessions: { total: sessionCount, open: sessionOpen, ownerOpen: ownerOpen },
    vault: vault,
    plaintextMfaSecrets: plaintextMfaSecrets
  };
}

async function preflight() {
  const target = databaseUrl();
  if (!target.ok) {
    console.log(JSON.stringify({ ok: false, code: target.code, error: target.why,
      blockers: [target.code] }, null, 2));
    return 1;
  }
  const pool = poolFor(target.url);
  try {
    const snapshot = await inspectDatabase(pool);
    if (!snapshot.ok) {
      console.log(JSON.stringify({ ok: false, code: "meta_missing",
        error: snapshot.error, target: targetInfo(target), blockers: ["meta_missing"] }, null, 2));
      return 1;
    }
    const auth = require("../server/auth.js");
    const accounts = require("../server/accounts.js");
    const sessionSecret = auth.sessionSecretStatus();
    const policy = accounts.ownerMfaPolicy();
    const owner = snapshot.owner;
    const storedOwner = snapshot.record;
    const mfa = openOwnerMfa(snapshot.vault,
      owner && storedOwner ? String(storedOwner.mfaSecret || "") : "");
    const envMfaConfigured = Boolean(String(process.env.OWNER_MFA_SECRET || "").trim());
    const envPasswordConfigured = Boolean(String(process.env.OWNER_PASSWORD || "").length ||
      String(process.env.OWNER_PASSWORD_HASH || "").indexOf(":") > 0);
    const blockers = [];
    const warnings = [];
    if (!sessionSecret.ok) {
      blockers.push(sessionSecret.reason === "missing"
        ? "session_secret_missing" : "session_secret_invalid");
    }
    if (!owner) {
      if (snapshot.ownerError) blockers.push("owner_record_unreadable");
      else blockers.push("owner_missing");
    } else {
      if (owner.pending) blockers.push("owner_pending");
      if (!owner.active) blockers.push("owner_inactive");
      if (owner.role !== "owner") blockers.push("owner_role_changed");
      if (!owner.hasPassword) blockers.push("owner_no_password");
      if (owner.hasMfa) {
        if (mfa.readable !== true) blockers.push("owner_mfa_unreadable");
      } else if (policy.required) {
        blockers.push("owner_mfa_missing");
      } else if (policy.allowNoMfa) {
        warnings.push("owner_mfa_missing_allowed");
      }
    }
    if (!snapshot.vault.keyValid) {
      const keyBlocker = snapshot.vault.keyConfigured ? "vault_key_invalid" : "vault_key_missing";
      if (policy.production || (owner && owner.hasMfa) || envMfaConfigured) blockers.push(keyBlocker);
      else warnings.push(keyBlocker);
    } else if (!snapshot.vault.consistent) {
      blockers.push("vault_records_inconsistent");
    }
    if (snapshot.plaintextMfaSecrets > 0) {
      warnings.push("vault_plaintext_secrets_present");
    }
    const out = {
      ok: blockers.length === 0,
      ownerOk: Boolean(owner && owner.active && owner.role === "owner" && !owner.pending &&
        owner.hasPassword),
      environment: target.env,
      target: targetInfo(target),
      initialized: snapshot.initialized,
      owner: owner,
      ownerError: snapshot.ownerError,
      mfaReadable: mfa.readable,
      mfaReason: mfa.reason,
      sessions: snapshot.sessions,
      sessionSecret: {
        ok: sessionSecret.ok,
        configured: sessionSecret.configured,
        valid: sessionSecret.valid,
        independent: sessionSecret.independent,
        required: sessionSecret.required,
        source: sessionSecret.source,
        reason: sessionSecret.reason,
        minLength: sessionSecret.minLength
      },
      sessionKeySource: sessionSecret.source,
      vault: {
        keyConfigured: snapshot.vault.keyConfigured,
        keyValid: snapshot.vault.keyValid,
        keyReason: snapshot.vault.keyReason,
        hasDekRecord: snapshot.vault.hasDekRecord,
        hasStateMarker: snapshot.vault.hasStateMarker,
        consistent: snapshot.vault.consistent,
        reason: snapshot.vault.reason,
        rotationNeeded: snapshot.vault.rotationNeeded,
        plaintextMfaSecrets: snapshot.plaintextMfaSecrets
      },
      env: {
        passwordConfigured: envPasswordConfigured,
        mfaConfigured: envMfaConfigured,
        vaultKeyValid: snapshot.vault.keyValid,
        vaultKeyConfigured: snapshot.vault.keyConfigured
      },
      mfaPolicy: {
        production: policy.production,
        allowNoMfa: policy.allowNoMfa,
        required: policy.required
      },
      blockers: blockers,
      warnings: warnings
    };
    console.log(JSON.stringify(out, null, 2));
    return out.ok ? 0 : 2;
  } catch (err) {
    console.log(JSON.stringify({ ok: false,
      error: String((err && err.message) || err).slice(0, 200), target: targetInfo(target) }, null, 2));
    return 1;
  } finally {
    try { await pool.end(); } catch (err) {}
  }
}

function predictMfaMode(command, opts, owner, policy, envSecret) {
  if (command === "transfer-mfa") {
    if (owner && owner.hasMfa) return "keep";
    return envSecret ? "seal_env" : "none";
  }
  if (!owner) {
    if (opts.clearMfa) return "none";
    if (opts.resetMfa || opts.seedMfa || envSecret) return "seal_env";
    return policy.required ? "seal_env" : "none";
  }
  if (opts.clearMfa) return "clear";
  if (opts.resetMfa) return "seal_env";
  if (!owner.hasMfa && envSecret) return "seal_env";
  if (owner.hasMfa) return "keep";
  return policy.required ? "seal_env" : "none";
}

function buildPlan(command, args, target, snapshot) {
  const accounts = require("../server/accounts.js");
  const policy = accounts.ownerMfaPolicy();
  const opts = {
    resetPassword: hasArg(args, "--reset-password"),
    resetMfa: hasArg(args, "--reset-mfa"),
    clearMfa: hasArg(args, "--clear-mfa"),
    seedMfa: false
  };
  const envSecret = String(process.env.OWNER_MFA_SECRET || "").trim();
  const mfaMode = predictMfaMode(command, opts, snapshot.owner, policy, envSecret);
  const effect = command === "transfer-mfa" ? {
    action: "owner.mfa.transfer",
    alreadyConfigured: Boolean(snapshot.owner && snapshot.owner.hasMfa),
    mfaMode: mfaMode,
    mfaWillBeSet: mfaMode === "seal_env",
    vaultSeal: mfaMode === "seal_env",
    sessionsOwnerOpen: snapshot.sessions.ownerOpen,
    sessionsWillEnd: snapshot.sessions.ownerOpen,
    auditAction: "owner.mfa.transfer"
  } : {
    action: "owner.recover",
    create: !snapshot.owner,
    previousOwnerPresent: Boolean(snapshot.owner),
    resetPassword: opts.resetPassword,
    resetMfa: opts.resetMfa,
    clearMfa: opts.clearMfa,
    mfaMode: mfaMode,
    mfaRequired: policy.required,
    mfaWillBeSet: mfaMode === "seal_env" ||
      (mfaMode === "keep" && Boolean(snapshot.owner && snapshot.owner.hasMfa)),
    vaultSeal: mfaMode === "seal_env",
    vaultProvisioning: mfaMode === "seal_env" && !snapshot.vault.hasDekRecord &&
      !snapshot.vault.hasStateMarker,
    sessionsOwnerOpen: snapshot.sessions.ownerOpen,
    sessionsWillEnd: snapshot.sessions.ownerOpen,
    auditAction: "owner.recover"
  };
  const short = targetOf(target.url);
  return {
    command: command,
    environment: target.env,
    target: Object.assign({}, short, { fingerprint: target.fingerprint,
      spec: target.env + ":" + short.database + "@" + short.host }),
    owner: snapshot.owner,
    initialized: snapshot.initialized,
    effect: effect,
    vault: {
      keyConfigured: snapshot.vault.keyConfigured,
      keyValid: snapshot.vault.keyValid,
      keyReason: snapshot.vault.keyReason,
      hasDekRecord: snapshot.vault.hasDekRecord,
      hasStateMarker: snapshot.vault.hasStateMarker,
      consistent: snapshot.vault.consistent,
      reason: snapshot.vault.reason,
      rotationNeeded: snapshot.vault.rotationNeeded,
      plaintextMfaSecrets: snapshot.plaintextMfaSecrets
    },
    attach: {
      migrateVault: hasArg(args, "--migrate-vault"),
      vaultMigrationNeeded: snapshot.plaintextMfaSecrets > 0,
      rotateVaultKey: snapshot.vault.rotationNeeded
    }
  };
}

function planLine(effect) {
  const parts = [];
  Object.keys(effect || {}).sort().forEach(function (key) {
    const value = effect[key];
    if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
      parts.push(key + "=" + String(value));
    }
  });
  return parts.join(" ");
}

async function mutate(command, args, fn) {
  const target = databaseUrl();
  if (!target.ok) {
    console.log(JSON.stringify({ ok: false, code: target.code, error: target.why,
      blockers: [target.code] }, null, 2));
    return 1;
  }
  const expected = argValue(args, "--expect-fingerprint");
  if (!expected) {
    console.log(JSON.stringify({ ok: false, code: "expected_fingerprint_required",
      error: "a mutating command needs --expect-fingerprint <fingerprint> from preflight; nothing was changed",
      target: targetInfo(target) }, null, 2));
    return 1;
  }
  if (expected !== target.fingerprint) {
    console.log(JSON.stringify({ ok: false, code: "target_fingerprint_mismatch",
      error: "the target fingerprint does not match --expect-fingerprint; nothing was changed",
      expected: expected, target: targetInfo(target) }, null, 2));
    return 1;
  }
  const pool = poolFor(target.url);
  try {
    const snapshot = await inspectDatabase(pool);
    if (!snapshot.ok) {
      console.log(JSON.stringify({ ok: false, code: "meta_missing",
        error: snapshot.error, target: targetInfo(target) }, null, 2));
      return 1;
    }
    const plan = buildPlan(command, args, target, snapshot);
    const info = targetInfo(target);
    console.log("[irx] target environment=" + target.env + " host=" + info.host +
      " database=" + info.database + " fingerprint=" + target.fingerprint);
    console.log("[irx] plan " + command + " " + planLine(plan.effect));
    console.log("[irx] attach migrateVault=" + (plan.attach.migrateVault ? "true" : "false") +
      " vaultMigrationNeeded=" + (plan.attach.vaultMigrationNeeded ? "true" : "false") +
      " rotateVaultKey=" + (plan.attach.rotateVaultKey ? "true" : "false") +
      " vaultKeyValid=" + (plan.vault.keyValid ? "true" : "false") +
      " vaultConsistent=" + (plan.vault.consistent ? "true" : "false"));
    if (plan.attach.rotateVaultKey && !hasArg(args, "--allow-vault-rotation")) {
      console.log(JSON.stringify({ ok: false, code: "vault_rotation_needs_approval",
        error: "attaching the MFA vault would rotate the vault key; pass --allow-vault-rotation to confirm, nothing was changed",
        target: info, plan: plan }, null, 2));
      return 1;
    }
    if (plan.effect.vaultSeal && plan.attach.vaultMigrationNeeded &&
        !plan.attach.migrateVault) {
      console.log(JSON.stringify({ ok: false, code: "vault_migration_needed",
        error: "plaintext MFA secrets exist and sealing a new secret would write the vault marker before they are migrated; pass --migrate-vault to confirm, nothing was changed",
        target: info, plan: plan }, null, 2));
      return 1;
    }
    const accounts = require("../server/accounts.js");
    await accounts.attach(pool, { migrateVault: plan.attach.migrateVault });
    const result = await fn(accounts, target, plan);
    const output = Object.assign({ environment: target.env, target: info, plan: plan }, result);
    console.log(JSON.stringify(output, null, 2));
    return result && result.ok ? 0 : 1;
  } catch (err) {
    console.log(JSON.stringify({ ok: false,
      error: String((err && err.message) || err).slice(0, 200),
      target: targetInfo(target) }, null, 2));
    return 1;
  } finally {
    try { await pool.end(); } catch (err) {}
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = String(args[0] || "");
  const confirm = hasArg(args, "--confirm");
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
    return mutate("recover", args, function (accounts) {
      return accounts.recoverOwner({
        confirm: true,
        resetPassword: hasArg(args, "--reset-password"),
        resetMfa: hasArg(args, "--reset-mfa"),
        clearMfa: hasArg(args, "--clear-mfa")
      });
    });
  }
  if (command === "transfer-mfa") {
    if (!confirm) {
      console.log("transfer-mfa needs --confirm; nothing was changed");
      return 1;
    }
    return mutate("transfer-mfa", args, function (accounts) {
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
