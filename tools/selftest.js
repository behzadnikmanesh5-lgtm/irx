/* The build runs this: the P1 rules are checked before anything is published,
   so a rule that breaks fails the publish instead of reaching the owner. */

const p1 = require("../shared/p1.js");

const failures = [];
let passed = 0;

function ok(name, condition) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name);
}

const buyer = p1.normalise({ company: "Nordhandel GmbH", stage: "lead" }, "buyer");
ok("a record gets its source", buyer.source === "sample");
ok("a record gets a history", Array.isArray(buyer.history));
ok("a record gets a purchase history", Array.isArray(buyer.orders));
ok("a lead is not qualified", buyer.qualified === false);

const deal = p1.normalise({ company: "Saffron House BV", stage: "completed" }, "buyer");
ok("a completed deal is qualified", deal.qualified === true);

ok("an email finds a duplicate",
  Boolean(p1.duplicate([{ email: "a@b.example" }], { email: " A@B.example " })));
ok("the legal form does not hide a duplicate",
  Boolean(p1.duplicate([{ company: "Nordhandel GmbH" }], { company: "Nordhandel" })));
ok("another company is not a duplicate",
  p1.duplicate([{ company: "Nordhandel GmbH" }], { company: "Gulf Foods LLC" }) === null);

const weak = p1.score(p1.normalise({ stage: "lead", last: 9000 }, "buyer"));
const strong = p1.score(p1.normalise(
  { stage: "completed", verified: true, value: 120000, confidence: 80, last: 60 }, "buyer"));
ok("a deal outranks a lead", strong.score > weak.score);
ok("a score stays inside 0 and 100", strong.score <= 100 && weak.score >= 0);
ok("a score names its reasons", strong.why.length >= 3);

const moved = p1.move(p1.normalise({ stage: "lead" }, "buyer"), "final_negotiation", "quote sent");
ok("a stage change is dated", moved.history.length === 1 && moved.history[0].to === "final_negotiation");
ok("a stage change qualifies the buyer", moved.qualified === true);

const draft = p1.message({ country: { en: "Germany" }, contact: "Müller", product: "pistachio" }, "");
ok("a message names the country", draft.indexOf("Germany") >= 0);
ok("a message asks for the quantity", draft.indexOf("quantity") >= 0);

const ranked = p1.compare([
  { price: 1, level: 1, verified: false, leadDays: 40 },
  { price: 3, level: 3, verified: true, leadDays: 5 }
]);
ok("the best offer is not simply the cheapest", ranked[0].quote.price === 3);
ok("every offer names its reasons", ranked[0].why.length >= 3);

ok("a price above the floor needs nobody", p1.within(10, 15, 12).ok === true);
ok("a price below the floor waits for the owner", p1.within(10, 15, 9).approval === true);

const bought = p1.addOrder(p1.normalise({}, "buyer"), { product: "saffron", qty: "2 kg", value: 2000 });
ok("a purchase is kept", bought.orders.length === 1);

const earned = p1.profit({ value: 10000, cost: 7000, freight: 500, fee: 100 });
ok("profit is after the costs", earned.profit === 2400);

const gone = p1.lost(p1.normalise({ stage: "final_negotiation" }, "buyer"), "price");
ok("a lost deal keeps its reason", gone.lostReason === "price" && gone.stage === "lost");

ok("a deal has twenty stages", p1.STAGES.length === 20);
ok("a deal has eight side states", p1.STATUSES.length === 8);
ok("a stage is named in Persian too", p1.label("supplier_sourcing", true).indexOf("تأمین") >= 0);
ok("a stage is named in English", p1.label("payment", false) === "Paid & settled");
ok("an unknown key is still readable", p1.label("on_hold", false) === "On hold");

ok("search finds Persian however the ye is typed",
  p1.search([{ name: { fa: "پسته", en: "pistachio" } }], "پسته", ["name"]).length === 1);
ok("search finds a word with an Arabic kaf",
  p1.search([{ name: { fa: "کشمش", en: "" } }], "كشمش", ["name"]).length === 1);
ok("search finds a word typed a letter short",
  p1.search([{ company: "Nordhandel" }], "nordhan", ["company"]).length === 1);
ok("search leaves out a record without the word",
  p1.search([{ company: "Gulf" }], "nordhandel", ["company"]).length === 0);

const cells = p1.rows("company,country\nNordhandel,Germany\n\"Gulf Foods, LLC\",UAE");
ok("a CSV line is read", cells.length === 3 && cells[2][0] === "Gulf Foods, LLC");
ok("a CSV value is trimmed", cells[1][1] === "Germany");

const looked = p1.review(cells.slice(1), ["company", "country"],
  [{ company: "Nordhandel GmbH" }]);
ok("an import is reviewed", looked.good.length === 1 && looked.bad.length === 1);
ok("a failed line is named", looked.bad[0].line === 1);
ok("a failed line says why", looked.bad[0].why.indexOf("already in the records") === 0);
ok("every line is counted", looked.lines === 2);

const short = p1.review([["Nordhandel", ""]], ["company", "country"], []);
ok("a missing field is a failed line", short.bad.length === 1 &&
  short.bad[0].why.indexOf("missing") === 0);

/* The hard rule is checked on the words it must catch and on the words it must
   not, because a false refusal on a real export (enamel, glass, pistachios) costs
   an order, and a missed one costs the licence. */
const risk = require("../server/risk.js");
const mustCatch = ["we need 500 rifles", "R I F L E", "rif-le", "نارنجک و مهمات",
  "سلاح‌ها را می‌خواهیم", "explosive material", "nerve agent", "پیش‌ساز شیمیایی",
  "۵۰۰ کیلو تریاک"];
mustCatch.forEach(function (text) {
  ok("the hard rule catches: " + text, risk.isRisky(text) === true);
});
const mustPass = ["پسته ۵۰۰ کیلوگرم", "فرش دستباف", "میناکاری اصفهان و مینیاتور",
  "ظرف شیشه و بلور", "زعفران سرگل", "saffron and pistachio", "mineral water",
  "handmade ceramic", "important letter to the buyer"];
mustPass.forEach(function (text) {
  ok("the hard rule lets through: " + text, risk.isRisky(text) === false);
});
ok("an empty text is not risky", risk.isRisky("") === false);
ok("a list is risky if one entry is", risk.isRisky(["pistachio", "rifle"]) === true);
ok("a list of clean entries is not", risk.isRisky(["pistachio", "saffron"]) === false);

/* A backup file is checked before anything is written, and the check must not be
   talked round: a row added by hand, a table removed, or a step in the schema
   version is refused. No database is touched here: the document is made up, and
   `dump` (which needs a database) is not called. */
const backup = require("../server/backup.js");

function emptyBackup() {  const doc = { product: "IRX backup", schemaVersion: backup.SCHEMA_VERSION,
    at: new Date().toISOString(), tables: {}, counts: {}, checksum: "" };
  backup.TABLES.forEach(function (table) { doc.tables[table] = []; });
  doc.checksum = backup.checksum(JSON.stringify(doc.tables));
  return doc;
}

ok("a whole backup is accepted", backup.validate(emptyBackup()).ok === true);
ok("a backup survives being written and read", backup.validate(
  JSON.parse(JSON.stringify(emptyBackup()))).ok === true);

const changed = emptyBackup();
changed.tables.contacts.push({ id: "C-1", name: "hand written" });
const changedCheck = backup.validate(changed);
ok("a row added by hand is refused", changedCheck.ok === false);
ok("the refusal names the checksum", String(changedCheck.why).indexOf("checksum") >= 0);

const missing = emptyBackup();
delete missing.tables.buyers;
ok("a missing table is refused", backup.validate(missing).ok === false);

const older = emptyBackup();
older.schemaVersion = Number(backup.SCHEMA_VERSION) + 1;
ok("another schema version is refused", backup.validate(older).ok === false);

const notBackup = emptyBackup();
notBackup.product = "something else";
ok("another product's file is refused", backup.validate(notBackup).ok === false);

ok("an empty file is refused", backup.validate(null).ok === false);

/* The restore is refused before a single write while the development
   connection is not set: no database is touched, and the reason says why. */
const apart = backup.separate();
ok("the restore is refused while the environments are not apart", apart.ok === false);
ok("the refusal says which setting is missing",
  String(apart.why).indexOf("DATABASE_URL_DEV") >= 0);

/* A pasted connection string is named, not only refused: a half copy is the
   common mistake, and the owner needs the sentence that says which half is
   missing. The server hands `looks` the value after `clean`, so these are the
   raw shapes it must still name; nothing is connected to, and every string
   below is made up. */
ok("a whole string is recognised",
  backup.looks("postgresql://user:pass@ep-x.neon.tech/neondb?sslmode=require") === "whole");
ok("a string without its scheme is named",
  backup.looks("user:pass@ep-x.neon.tech/neondb") === "no-scheme");
ok("a copy that lost user:password@ is named",
  backup.looks("ep-x.neon.tech/neondb?sslmode=require") === "host-and-database");
ok("a psql line is named", backup.looks("psql 'postgresql://x'") === "psql-line");
ok("a single word is named", backup.looks("npg_secret") === "one-word");
ok("a web page address is named",
  backup.looks("https://console.neon.tech/app/projects/x/branches/y") === "web-address");
ok("an empty value is named", backup.looks("") === "empty");

/* The rules above cover shared/p1.js only. The server files are checked here
   too, so a syntax error fails the build instead of reaching a publish, where
   its only sign would be a page that never answers. Nothing is run: each file
   is parsed, not executed, so no connection and no password is touched. */
const fs = require("fs");
const nodePath = require("path");
const { execFileSync } = require("child_process");

const serverDir = nodePath.join(__dirname, "..", "server");
const serverFiles = fs.readdirSync(serverDir).filter(function (name) {
  return name.slice(-3) === ".js";
});
ok("the server has files to check", serverFiles.length > 0);
serverFiles.forEach(function (name) {
  try {
    execFileSync(process.execPath, ["--check", nodePath.join(serverDir, name)], { stdio: "pipe" });
    passed += 1;
  } catch (err) {
    failures.push("server/" + name + " does not parse");
  }
});

/* The pages that are served must exist and be whole, or the owner gets a blank
   screen with no idea why. irx.html is a redirect stub on purpose, so it is
   held to a smaller floor than the two real pages. */
[["index.html", 2000], ["irx-command.html", 2000], ["irx.html", 120]].forEach(function (pair) {
  const file = nodePath.join(__dirname, "..", pair[0]);
  ok(pair[0] + " is here", fs.existsSync(file));
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  ok(pair[0] + " is not an empty file", text.length > pair[1]);
});

if (failures.length) {
  console.error("[irx] self-test FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] self-test: " + passed + " checks passed");
