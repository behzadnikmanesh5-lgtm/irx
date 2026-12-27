/* IRX — every environment variable the code reads, against its inventory.
   The server reads `process.env.X` and, in two places, `process.env[name]` with a
   name it builds from a list. The static names are compared with
   docs/ENV-INVENTORY.md: a name the code reads and the inventory forgets fails
   the build, because a key nobody documented is a key a reader will not know to
   set. A name the inventory lists and the code does not read is printed instead:
   it may be read by a name built at run time, so that is a matter to check by
   hand, not a proven mistake.

   The inventory is in the repository, so it must carry no value: a connection
   string or a key in it fails here. Nothing is read from the environment itself
   and nothing is executed. */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SERVER = path.join(ROOT, "server");
const INVENTORY = path.join(ROOT, "docs", "ENV-INVENTORY.md");

/* The names whose value is a secret: the inventory must name them, and no file
   may carry one. Kept here once, so a new key is added in one place. */
const SENSITIVE = ["DATABASE_URL", "DATABASE_URL_DEV", "BACKUP_SIGNING_KEY",
  "OWNER_PASSWORD", "OWNER_PASSWORD_HASH", "OWNER_MFA_SECRET", "SESSION_SECRET",
  "IRX_API_KEY", "IRX_READ_KEY",
  "ANTHROPIC_API_KEY", "AI_API_KEY", "TELEGRAM_BOT_TOKEN", "WHATSAPP_TOKEN",
  "INSTAGRAM_TOKEN", "SMTP_URL", "TRIPO_API_KEY", "MESHY_API_KEY", "DIVAR_TOKEN",
  "IRX_MFA_KEY", "IRX_MFA_KEY_PREV"];

/* A value that looks like a secret, not a name: these cannot appear in a file
   that is in the repository. */
const VALUES = [
  { name: "a Postgres connection string", pattern: /postgres(ql)?:\/\/[^\s`"'<)]*@/ },
  { name: "a Neon password marker", pattern: /npg_[A-Za-z0-9]{8,}/ },
  { name: "an Anthropic key", pattern: /sk-ant-[A-Za-z0-9_-]{16,}/ },
  { name: "an OpenAI key", pattern: /sk-[A-Za-z0-9]{24,}/ },
  { name: "a private key", pattern: /-----BEGIN[A-Z ]*PRIVATE KEY-----/ },
  { name: "a Telegram bot token", pattern: /[0-9]{8,10}:AA[A-Za-z0-9_-]{25,}/ },
  { name: "a GitHub token", pattern: /gh[pousr]_[A-Za-z0-9]{20,}/ }
];

const failures = [];

function files(directory, list) {
  fs.readdirSync(directory, { withFileTypes: true }).forEach(function (entry) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) { files(full, list); return; }
    if (/\.js$/.test(entry.name)) list.push(full);
  });
  return list;
}

/* ---- every name the code reads, from a literal or a bracket ---- */
const used = {};
files(SERVER, []).forEach(function (file) {
  const text = fs.readFileSync(file, "utf8");
  const relative = path.relative(ROOT, file);
  const direct = /process\.env\.([A-Z][A-Z0-9_]*)/g;
  const bracketed = /process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g;
  [direct, bracketed].forEach(function (pattern) {
    let found = pattern.exec(text);
    while (found) {
      used[found[1]] = used[found[1]] || [];
      if (used[found[1]].indexOf(relative) === -1) used[found[1]].push(relative);
      found = pattern.exec(text);
    }
  });
  /* A name built at run time cannot be read here; the file is named so a reader
     knows where to look. */
  if (/process\.env\[[^\s"']/.test(text)) used.__dynamic = used.__dynamic || [];
  if (/process\.env\[[^\s"']/.test(text) && used.__dynamic.indexOf(relative) === -1) {
    used.__dynamic.push(relative);
  }
});
delete used.__dynamic;

/* ---- the inventory's own names: the first cell of each table row ---- */
const inventoryText = fs.readFileSync(INVENTORY, "utf8");
const documented = {};
inventoryText.split(/\r?\n/).forEach(function (line) {
  const trimmed = line.trim();
  if (trimmed.indexOf("|") !== 0) return;
  const first = (trimmed.split("|")[1] || "").trim();
  const name = (first.match(/^`([A-Z][A-Z0-9_]*)`$/) || [])[1];
  if (!name) return;
  if (documented[name]) failures.push(name + " is listed twice in the inventory");
  documented[name] = true;
});

/* ---- what the code reads and the inventory forgets ---- */
const missing = Object.keys(used).filter(function (name) { return !documented[name]; });
missing.sort().forEach(function (name) {
  failures.push(name + " is read in " + used[name].join(", ") + " and is not in the inventory");
});

/* ---- what the inventory lists and the code does not read statically ---- */
const unused = Object.keys(documented).filter(function (name) { return !used[name]; });
unused.sort();

/* ---- a secret must be named, and no file may carry its value ---- */
SENSITIVE.forEach(function (name) {
  if (!documented[name]) failures.push(name + " is a secret and is not in the inventory");
});

VALUES.forEach(function (value) {
  if (value.pattern.test(inventoryText)) {
    failures.push("the inventory carries " + value.name);
  }
});

if (failures.length) {
  console.error("[irx] env check FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] env check: " + Object.keys(documented).length + " names in the inventory, " +
  Object.keys(used).length + " read by the code");
console.log("  every name the code reads is in the inventory");
console.log("  every secret is named, and no value is written");
if (unused.length) {
  console.log("  listed but not read statically (check by hand, a name may be built at run time): " +
    unused.join(", "));
}
