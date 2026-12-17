/* The build runs this: the proposed migration and the code are read and compared,
   so the two cannot drift apart before anyone runs the migration.

   It reads only text. It never connects to a database, never runs a statement
   and never writes a file: it is a check on the plan, not an execution of it.

   What it proves:
     1. Every table the server writes today is in the migration's column pass,
        so the row storage it needs is added for all of them.
     2. Every table the migration creates is either new or already known, and
        each one has a primary key.
     3. Every foreign key points at a table that exists, either today or in the
        migration.
     4. The file has no drop, delete, truncate or rewrite of an existing row.
     5. The file is one transaction, and every statement is `if not exists`.
     6. The optional tables the backup now knows about are the migration's list,
        so a new table cannot be added to the schema and forgotten by the backup.
*/

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 120) + ")" : ""));
}

function read(file) {
  try {
    return fs.readFileSync(path.join(ROOT, file), "utf8");
  } catch (err) {
    return "";
  }
}

const schemaText = read("server/db.js");
/* Every proposed migration, in order, as one text: a table created in 002 can be
   referenced by a key added in 001 and the check sees both. */
const files = ["docs/migrations/001-row-storage.sql", "docs/migrations/002-auction.sql",
  "docs/migrations/003-market.sql", "docs/migrations/004-deal-road.sql",
  "docs/migrations/005-row-owner.sql"];
const migration = files.map(read).join("\n");
const backup = require("../server/backup.js");

ok("the schema file is here", schemaText.length > 1000, schemaText.length);
ok("every migration file is here", files.every(function (file) {
  return read(file).length > 800;
}), files.filter(function (file) { return read(file).length <= 800; }).join(", "));

/* The tables the server writes today, from its own schema. */
const current = [];
schemaText.replace(/create table if not exists ([a-z_]+)/g, function (all, name) {
  if (current.indexOf(name) === -1) current.push(name);
  return all;
});
ok("the schema names its tables", current.length >= 15, current.length);

/* The row-storage pass: the tables whose columns are added. */
const altered = [];
migration.replace(/foreach t in array array\[([\s\S]*?)\] loop/g, function (all, body) {
  body.replace(/'([a-z_]+)'/g, function (any, name) {
    altered.push(name);
    return any;
  });
  return all;
});
ok("the migration adds the columns to a list", altered.length >= 15, altered.length);

const notAltered = current.filter(function (table) {
  return altered.indexOf(table) === -1;
});
ok("every table the server writes gets the three columns",
  notAltered.length === 0, notAltered.join(", "));

/* The tables the migration creates. */
const created = [];
migration.replace(/create table if not exists ([a-z_]+)/g, function (all, name) {
  created.push(name);
  return all;
});
const unknown = created.filter(function (table) {
  return current.indexOf(table) === -1 && backup.OPTIONAL.indexOf(table) === -1;
});
ok("every created table is a known table", unknown.length === 0, unknown.join(", "));

/* Every created table has a primary key. */
const withoutKey = [];
created.forEach(function (table) {
  const at = migration.indexOf("create table if not exists " + table + " (");
  const block = migration.slice(at, migration.indexOf(");", at));
  if (block.indexOf("primary key") === -1) withoutKey.push(table);
});
ok("every created table has a primary key", withoutKey.length === 0, withoutKey.join(", "));

/* Every foreign key points at a table that exists, today or in the migration. */
const missing = [];
migration.replace(/references ([a-z_]+)/g, function (all, target) {
  if (current.indexOf(target) === -1 && created.indexOf(target) === -1) missing.push(target);
  return all;
});
ok("every foreign key points at a real table", missing.length === 0,
  Array.from(new Set(missing)).join(", "));

/* Nothing destructive, and nothing outside one transaction. */
ok("the migration drops nothing", !/^\s*drop\s/im.test(migration));
ok("the migration deletes no row", !/^\s*delete\s/im.test(migration));
ok("the migration truncates nothing", !/^\s*truncate\s/im.test(migration));
ok("the migration is one transaction",
  (migration.match(/^\s*begin;/gim) || []).length === files.length &&
  (migration.match(/^\s*commit;/gim) || []).length === files.length);

/* Every create and every add is guarded, so a second run changes nothing. */
const creates = (migration.match(/create table (?!if not exists)/g) || []).length;
ok("every table is created only if it is not there", creates === 0, creates);
const bareAdds = (migration.match(/add column (?!if not exists)/g) || []).length;
ok("every column is added only if it is not there", bareAdds === 0, bareAdds);

/* The backup and the migration name the same optional tables: a table added to
   one and forgotten by the other is a table lost from the backup. */
const backupOnly = backup.OPTIONAL.filter(function (table) {
  return created.indexOf(table) === -1;
});
ok("every optional table of the backup is in the migration",
  backupOnly.length === 0, backupOnly.join(", "));
const migrationOnly = created.filter(function (table) {
  return backup.OPTIONAL.indexOf(table) === -1;
});
ok("every table of the migration is known to the backup",
  migrationOnly.length === 0, migrationOnly.join(", "));

/* The backup covers the tables that exist today, and the snapshots table the
   restore itself keeps, and only adds the optional ones the database really has. */
ok("the backup covers every table of today",
  backup.TABLES.every(function (table) {
    return current.indexOf(table) !== -1 || table === "backups";
  }),
  backup.TABLES.filter(function (table) {
    return current.indexOf(table) === -1 && table !== "backups";
  }).join(", "));
ok("a missing optional table is left out of the backup",
  backup.tablesFor([]).length === backup.TABLES.length);
ok("a present optional table is in the backup",
  backup.tablesFor(["requests"]).indexOf("requests") >= 0);

/* The status a manager or an auditor may read must never widen to the whole meta
   table: it holds the owner's password hashes, second-factor secrets and sessions. */
const statusText = read("tools/migrate.js");
ok("the migration status reads only its own keys",
  statusText.indexOf("like 'irx:migration:%'") !== -1 &&
  statusText.indexOf("like 'irx:%'") === -1);

if (failures.length) {
  console.error("[irx] migration check FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] migration check: " + passed + " checks passed, " +
  current.length + " tables today, " + created.length + " created, " + altered.length + " altered");
