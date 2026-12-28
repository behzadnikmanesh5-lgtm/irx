/* IRX — the synthetic values of the zero-budget local demo, in one place.

   These values are public: they are derived from a fixed label in this file so
   that a local demo keeps the same owner password, session secret, vault key and
   backup signing key across restarts without storing a secret. They are only for
   the preview sandbox (tools/local.js sets IRX_ENV=preview); production refuses
   them, so a copied demo value cannot become a live credential by accident. */

const crypto = require("crypto");

const OWNER_EMAIL = "owner@local.test";
const OWNER_NAME = "Local Demo Owner";
const OWNER_PASSWORD = "local-demo-owner-pass";
const DEMO_KEY_LABEL = "irx-local-demo-v2|";

function demoBytes(label, bytes) {
  return crypto.createHash("sha256").update(DEMO_KEY_LABEL + label)
    .digest().subarray(0, bytes || 32);
}

const SESSION_SECRET = demoBytes("session", 32).toString("hex");
const VAULT_KEY = demoBytes("vault", 32).toString("base64");
const BACKUP_SIGNING_KEY = demoBytes("backup", 32).toString("hex");
const DEMO_SECRETS = [OWNER_PASSWORD, SESSION_SECRET, VAULT_KEY, BACKUP_SIGNING_KEY];

function text(value) {
  return String(value === undefined || value === null ? "" : value).trim();
}

function isDemoPassword(value) {
  return String(value === undefined || value === null ? "" : value) === OWNER_PASSWORD;
}

function isDemoSecret(value) {
  const v = text(value);
  if (!v) return false;
  return v === SESSION_SECRET || v === VAULT_KEY || v === BACKUP_SIGNING_KEY ||
    v === OWNER_PASSWORD;
}

module.exports = {
  OWNER_EMAIL: OWNER_EMAIL,
  OWNER_NAME: OWNER_NAME,
  OWNER_PASSWORD: OWNER_PASSWORD,
  DEMO_KEY_LABEL: DEMO_KEY_LABEL,
  demoBytes: demoBytes,
  SESSION_SECRET: SESSION_SECRET,
  VAULT_KEY: VAULT_KEY,
  BACKUP_SIGNING_KEY: BACKUP_SIGNING_KEY,
  DEMO_SECRETS: DEMO_SECRETS,
  isDemoPassword: isDemoPassword,
  isDemoSecret: isDemoSecret
};
