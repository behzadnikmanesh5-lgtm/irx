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

/* The owner's report is counted from the records, so the count is checked on a
   made-up document: every figure here is known, and a wrong one fails the build.
   The report never carries a name or a way to reach anyone, so the CSV is
   searched for both. No database is touched. */
const report = require("../server/report.js");
const sample = {
  buyers: [
    { stage: "lead", value: 100, verified: false },
    { stage: "deal", value: 900, verified: true },
    { stage: "lead", value: 0, verified: false }
  ],
  suppliers: [{ level: 2 }, { level: 2 }, { level: 0 }],
  rfqs: [{ stage: "new", quotes: 0 }, { stage: "quoted", quotes: 3 }],
  deals: [{ stage: "contract", value: 5000, commission: 500, fee: 20 },
    { stage: "closed", value: 1000, commission: 100, fee: 0 }],
  tasks: [{ status: "open", dueInDays: -2 }, { status: "done", dueInDays: 1 }],
  alerts: [{ done: false }, { done: true }],
  messages: [{ read: false }, { read: true }, { read: true }],
  contacts: [{ name: "Someone", email: "someone@example.com" }],
  intake: [{ status: "approved", private: { email: "supplier@example.com" } },
    { status: "submitted", private: { email: "second@example.com" } }],
  channels: [{ spend: 10, leads: 2, deals: 1 }, { spend: 5, leads: 1, deals: 0 }]
};

const counted = report.summary(sample, { storage: "memory", version: 7 });
ok("the report counts every buyer", counted.buyers.total === 3, counted.buyers.total);
ok("the report counts a stage", counted.buyers.byStage.lead === 2, counted.buyers.byStage.lead);
ok("a stage with no record is 0", counted.buyers.byStage.negotiation === 0);
ok("the report counts verified buyers", counted.buyers.verified === 1);
ok("the report sums a value", counted.buyers.value === 1000, counted.buyers.value);
ok("the report counts suppliers by level", counted.suppliers.byLevel["2"] === 2);
ok("the report counts unanswered RFQs", counted.rfqs.unanswered === 1);
ok("the report sums commission", counted.deals.commission === 600, counted.deals.commission);
ok("the report counts late tasks", counted.tasks.late === 1);
ok("the report counts open tasks", counted.tasks.open === 1);
ok("the report counts unread messages", counted.messages.unread === 1);
ok("the report counts a supplier file by status", counted.supplierFiles.byStatus.approved === 1);
ok("the report sums channel spend", counted.channels.spend === 15);
ok("the report carries the storage and version", counted.storage === "memory" && counted.version === 7);

const empty = report.summary({}, { storage: "memory", version: 1 });
ok("an empty document counts 0 and does not throw", empty.buyers.total === 0 &&
  empty.deals.value === 0 && empty.channels.spend === 0);

const sheet = report.csv(counted);
ok("the CSV starts with a byte-order mark", sheet.charAt(0) === "\uFEFF");
ok("the CSV starts with its header",
  sheet.replace(/^\uFEFF/, "").split("\n")[0] === "section,key,value");
ok("the CSV carries a count", sheet.indexOf("buyers,total,3") >= 0);
ok("the CSV carries a nested stage", sheet.indexOf("buyers,byStage.lead,2") >= 0);
ok("the CSV carries no email", sheet.indexOf("@") === -1);
ok("the CSV carries no name", sheet.indexOf("Someone") === -1);
ok("the CSV carries no supplier file", sheet.indexOf("supplier@example.com") === -1);
ok("the CSV stays small", sheet.length < 20000, sheet.length);
ok("clean data reports no duplicate", counted.duplicates.buyers === 0, counted.duplicates.buyers);

/* A repeated record is counted as a duplicate, not as a second record. */
const repeated = report.summary({ buyers: [
  { id: "BUY-1", stage: "lead", value: 100 },
  { id: "BUY-1", stage: "deal", value: 900 },
  { id: "BUY-2", stage: "lead", value: 50 }
] }, { storage: "memory", version: 1 });
ok("a repeated id is reported", repeated.duplicates.buyers === 1, repeated.duplicates.buyers);
ok("a repeated id is still counted twice in the list", repeated.buyers.total === 3,
  repeated.buyers.total);

/* A cell a spreadsheet would run as a formula is defused. */
ok("a formula in a cell is defused", report.defuse("=HYPERLINK(\"http://x\")").charAt(0) === "'");
ok("a plus in a cell is defused", report.defuse("+1").charAt(0) === "'");
ok("an @ in a cell is defused", report.defuse("@SUM").charAt(0) === "'");
ok("a number is left as it is", report.defuse("500") === "500");
const tricked = report.csv({ at: "=1+1", storage: "memory", version: 1 });
ok("a defused cell is in the CSV with its quote", tricked.indexOf("'=1+1") >= 0);

/* A large document is counted without being copied, and the CSV stays the same
   size however many records there are: only counts travel. */
const many = { buyers: [], deals: [] };
for (let i = 0; i < 20000; i += 1) {
  many.buyers.push({ id: "BUY-" + i, stage: i % 2 ? "lead" : "deal", value: 10 });
  many.deals.push({ id: "DEAL-" + i, stage: "closed", value: 5, commission: 1, fee: 0 });
}
const big = report.summary(many, { storage: "postgres", version: 3 });
ok("twenty thousand buyers are counted", big.buyers.total === 20000, big.buyers.total);
ok("twenty thousand deals are summed", big.deals.value === 100000, big.deals.value);
ok("a large document still makes a small CSV", report.csv(big).length < 20000,
  report.csv(big).length);

/* A cell with a comma or a quote must not become two columns. */
const tricky = report.csv({ at: "a,b", storage: 'say "hi"', version: 1 });
ok("a comma in a cell is quoted", tricky.indexOf('"a,b"') >= 0);
ok("a quote in a cell is doubled", tricky.indexOf('"say ""hi"""') >= 0);

/* A backup file is checked before anything is written, and the check must not be
   talked round: a row added by hand, a table removed, a step in the schema
   version, or a file re-checksummed after a change is refused. The signature is
   made with a key of its own (BACKUP_SIGNING_KEY) that never goes inside the
   file; here the key is set in this process only, and every document below is
   made up. No database is touched: `dump`, which needs one, is not called. */
const backup = require("../server/backup.js");

const KEY = "build-check-only-signing-key-not-a-real-one";
process.env.BACKUP_SIGNING_KEY = KEY;

function emptyBackup() {
  const doc = { product: "IRX backup", schemaVersion: backup.SCHEMA_VERSION,
    at: new Date().toISOString(), tables: {}, counts: {}, checksum: "", signature: "" };
  backup.TABLES.forEach(function (table) { doc.tables[table] = []; });
  doc.checksum = backup.checksum(JSON.stringify(doc.tables));
  doc.signature = backup.signatureOf(doc.checksum);
  return doc;
}

/* 1. The file as it was made. */
ok("a signed backup is accepted", backup.validate(emptyBackup()).ok === true);
ok("a signed backup survives being written and read", backup.validate(
  JSON.parse(JSON.stringify(emptyBackup()))).ok === true);

/* 2. A row added by hand, with the checksum made again: the signature is what
   catches it, because the key that made it is not in the file. */
const changed = emptyBackup();
changed.tables.contacts.push({ id: "C-1", name: "hand written" });
changed.checksum = backup.checksum(JSON.stringify(changed.tables));
const changedCheck = backup.validate(changed);
ok("a row added and re-checksummed is refused", changedCheck.ok === false);
ok("the refusal names the signature",
  String(changedCheck.why).indexOf("signature") >= 0, changedCheck.why);

/* 3. A file signed with another key. */
const otherSignature = (function () {
  process.env.BACKUP_SIGNING_KEY = "another-key-entirely-and-long-enough-to-pass";
  const made = backup.signatureOf(emptyBackup().checksum);
  process.env.BACKUP_SIGNING_KEY = KEY;
  return made;
})();
const foreign = emptyBackup();
foreign.signature = otherSignature;
ok("a file signed with another key is refused", backup.validate(foreign).ok === false);

/* 4. A file made before signing existed: readable, never restorable. */
const old = emptyBackup();
delete old.signature;
const oldCheck = backup.validate(old);
ok("a backup without a signature is refused", oldCheck.ok === false);
ok("the refusal says it is read-only",
  String(oldCheck.why).indexOf("read-only") >= 0, oldCheck.why);

/* 5. No key at all: no signature can be checked, so nothing is accepted, and
   no backup is made either. Closed, never open. */
delete process.env.BACKUP_SIGNING_KEY;
const noKey = emptyBackup();
noKey.signature = "a".repeat(64);
const noKeyCheck = backup.validate(noKey);
ok("without the key no file is accepted", noKeyCheck.ok === false);
ok("the refusal names the key",
  String(noKeyCheck.why).indexOf("BACKUP_SIGNING_KEY") >= 0, noKeyCheck.why);
ok("without the key no backup is made", backup.signing() === false);

/* 6. A key that is too short is not a key. */
process.env.BACKUP_SIGNING_KEY = "short";
ok("a short key does not count as a key", backup.signing() === false);
process.env.BACKUP_SIGNING_KEY = "x".repeat(backup.MIN_KEY);
ok("a key of the full length counts", backup.signing() === true);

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
delete process.env.BACKUP_SIGNING_KEY;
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
