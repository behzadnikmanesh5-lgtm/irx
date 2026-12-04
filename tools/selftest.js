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

const deal = p1.normalise({ company: "Saffron House BV", stage: "deal" }, "buyer");
ok("a deal is qualified", deal.qualified === true);

ok("an email finds a duplicate",
  Boolean(p1.duplicate([{ email: "a@b.example" }], { email: " A@B.example " })));
ok("the legal form does not hide a duplicate",
  Boolean(p1.duplicate([{ company: "Nordhandel GmbH" }], { company: "Nordhandel" })));
ok("another company is not a duplicate",
  p1.duplicate([{ company: "Nordhandel GmbH" }], { company: "Gulf Foods LLC" }) === null);

const weak = p1.score(p1.normalise({ stage: "lead", last: 9000 }, "buyer"));
const strong = p1.score(p1.normalise(
  { stage: "deal", verified: true, value: 120000, confidence: 80, last: 60 }, "buyer"));
ok("a deal outranks a lead", strong.score > weak.score);
ok("a score stays inside 0 and 100", strong.score <= 100 && weak.score >= 0);
ok("a score names its reasons", strong.why.length >= 3);

const moved = p1.move(p1.normalise({ stage: "lead" }, "buyer"), "negotiation", "quote sent");
ok("a stage change is dated", moved.history.length === 1 && moved.history[0].to === "negotiation");
ok("a stage change qualifies the buyer", moved.qualified === true);

if (failures.length) {
  console.error("[irx] self-test FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] self-test: " + passed + " checks passed");
