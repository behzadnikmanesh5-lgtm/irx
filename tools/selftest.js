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

/* The reverse buying auction, checked on its rules alone: no database, no clock
   of its own, and no real supplier anywhere. Every rule below is the one the
   auction will follow the day it is connected. */
const auction = require("../server/auction.js");
const NOW = 1000;
const made = auction.create({ rfqId: "RFQ-1", buyerId: "BUY-1", product: "pistachio",
  qty: 500, unit: "kg", currency: "usd", incoterm: "cif", opensAt: NOW,
  closesAt: NOW + 1000, now: NOW });
ok("an auction is made from a real RFQ", made.ok === true && made.record.rfqId === "RFQ-1");
ok("sealed bid is the default", made.record.type === "sealed");
ok("an auction without an RFQ is refused",
  auction.create({ buyerId: "B", product: "x", qty: 1, currency: "USD" }).ok === false);
ok("a closing time before the opening is refused",
  auction.create({ rfqId: "R", buyerId: "B", product: "x", qty: 1, currency: "USD",
    opensAt: 10, closesAt: 5 }).ok === false);
ok("a quantity of zero is refused",
  auction.create({ rfqId: "R", buyerId: "B", product: "x", qty: 0, currency: "USD",
    opensAt: 1, closesAt: 2 }).ok === false);

const race = made.record;
ok("a bid before the auction opens is refused",
  auction.canBid(race, { participantId: "S1", price: 10, currency: "USD", qty: 1 }, NOW).ok === false);
ok("an invitation is needed", auction.invite(race, "S1", NOW).ok === true);
ok("the same supplier is not invited twice", auction.invite(race, "S1", NOW).ok === false);
ok("the rules must be accepted before a bid", auction.accept(race, "S1", NOW).ok === true);
ok("a second supplier is invited and accepts",
  auction.invite(race, "S2", NOW).ok === true && auction.accept(race, "S2", NOW).ok === true);
ok("an invitation after the start is refused",
  (function () {
    auction.open(race, NOW);
    return auction.invite(race, "S9", NOW).ok === false;
  })());
ok("an auction with an accepted supplier opens", race.status === "running");

const first = auction.place(race, { participantId: "S1", price: "1,200", currency: "usd",
  qty: 500, unit: "kg", incoterm: "cif", transitDays: 20, payment: "LC",
  requestId: "BID-REQ-1" }, NOW + 10);
ok("a sealed bid is accepted", first.ok === true && first.bid.price === 1200,
  first.bid && first.bid.price);
ok("the first bid is version one", first.bid.version === 1);
ok("the same request twice is one bid", (function () {
  const again = auction.place(race, { participantId: "S1", price: "1,100", currency: "USD",
    qty: 500, unit: "kg", incoterm: "CIF", requestId: "BID-REQ-1" }, NOW + 20);
  return again.ok === true && again.repeated === true && race.bids.length === 1;
})());

const second = auction.place(race, { participantId: "S1", price: 1150, currency: "USD",
  qty: 500, unit: "kg", incoterm: "CIF", transitDays: 18, payment: "LC",
  freight: 50, insurance: 10 }, NOW + 30);
ok("a new price is a new version", second.ok === true && second.bid.version === 2);
ok("the earlier version stays in the history", race.bids.length === 2);
ok("a bid after the deadline is refused",
  auction.canBid(race, { participantId: "S1", price: 1000, currency: "USD", qty: 1 },
    race.closesAt + 1).ok === false);
ok("a missing mandatory field is refused", (function () {
  const strict = auction.create({ rfqId: "R", buyerId: "B", product: "x", qty: 1,
    currency: "USD", opensAt: 1, closesAt: 2, mandatory: ["quality"] }).record;
  auction.invite(strict, "S2", 1);
  auction.accept(strict, "S2", 1);
  auction.open(strict, 1);
  return auction.canBid(strict, { participantId: "S2", price: 5, currency: "USD", qty: 1 }, 1).ok === false;
})());

/* What a supplier may see: its own bids and how many are competing, and never
   another supplier's name or price. */
const rival = auction.place(race, { participantId: "S2", price: 900, currency: "USD",
  qty: 500, unit: "kg", incoterm: "CIF", transitDays: 25, payment: "LC",
  freight: 60, insurance: 10 }, NOW + 40);
ok("a second supplier bids", Boolean(rival.bid), rival.error);
const seen = auction.view(race, "S1");
ok("a supplier sees only its own bids",
  seen.bids.length === 2 && seen.bids.every(function (bid) { return !("participantId" in bid); }));
ok("a supplier never sees a rival price",
  JSON.stringify(seen).indexOf("900") === -1, JSON.stringify(seen).slice(0, 80));
ok("a supplier never sees a rival name", JSON.stringify(seen).indexOf("S2") === -1);
ok("the competitor count is shown", seen.competitors === 1, seen.competitors);

/* The comparison: a total cost that is not complete is never counted as zero. */
const incomplete = auction.totalCost({ price: 1000, freight: null, insurance: 20, currency: "USD" });
ok("a missing cost is not zero",
  incomplete.complete === false && incomplete.unknown.indexOf("freight") >= 0);

const judged = auction.evaluate(race, race.bids);
ok("every complete bid is ranked", judged.offers.filter(function (offer) {
  return !offer.out;
}).length === 2, judged.offers.length);
ok("a rank carries its reason", judged.offers.every(function (offer) {
  return offer.out || String(offer.why).indexOf("score") >= 0;
}));
ok("the cheaper bid ranks first", (function () {
  const ranked = judged.offers.filter(function (offer) { return !offer.out && offer.rank; });
  return ranked[0].price === 900;
})(), judged.offers.map(function (offer) { return offer.price + ":" + offer.rank; }).join(" "));
ok("the system only suggests, it does not choose",
  race.status === "running" && Boolean(judged.suggestion) && !race.chosen);
ok("an award without a reason is refused",
  auction.award(race, { bidId: rival.bid.id }, "owner", NOW + 50).ok === false);
ok("an award needs a real bid",
  auction.award(race, { bidId: "BID-none", reason: "cheapest" }, "owner", NOW + 50).ok === false);

const chosen = auction.award(race, { bidId: rival.bid.id, reason: "cheapest complete offer" },
  "owner", NOW + 60);
ok("the owner awards the auction with a reason",
  chosen.ok === true && race.status === "awarded" && race.chosen.bidId === rival.bid.id);
ok("the award is in the history", race.events.some(function (one) { return one.kind === "award"; }));
ok("an awarded auction cannot be awarded again",
  auction.award(race, { bidId: rival.bid.id, reason: "again" }, "owner", NOW + 70).ok === false);

/* Different currencies are not compared as if they were one currency. */
const mixedAuction = auction.create({ rfqId: "R", buyerId: "B", product: "x", qty: 1,
  currency: "USD", incoterm: "CIF", opensAt: 1, closesAt: 900 }).record;
auction.invite(mixedAuction, "S3", 1);
auction.accept(mixedAuction, "S3", 1);
auction.open(mixedAuction, 2);
auction.place(mixedAuction, { participantId: "S3", price: 10, currency: "EUR", qty: 1,
  unit: "", incoterm: "CIF" }, 3);
const mixed = auction.evaluate(mixedAuction, mixedAuction.bids);
ok("another currency is not ranked", mixed.offers[0].out === true, mixed.offers[0].why);

/* An empty auction is void with its reason, and never silently. */
ok("an empty auction needs its reason", auction.empty(mixedAuction, "", 5).ok === false);
ok("an empty auction is recorded",
  auction.empty(mixedAuction, "no valid offer", 5).ok === true &&
  mixedAuction.status === "failed");

/* The buyer's own request for an auction, and the offer of it: the system never
   offers an auction it cannot run, and never offers the same one twice. */
const asked = auction.request({ rfqId: "RFQ-1", buyerId: "BUY-1", entry: "at_request" });
ok("a buyer can ask for an auction at the form", asked.ok === true &&
  asked.record.status === "requested" && asked.record.entry === "at_request");
ok("an auction request without an RFQ is refused",
  auction.request({ buyerId: "BUY-1" }).ok === false);

const thin = auction.feasible({ eligibleSuppliers: 1, qty: 500, daysAvailable: 10 });
ok("one supplier is not enough", thin.ok === false && thin.why.indexOf("three") >= 0, thin.why);
const worth = auction.feasible({ eligibleSuppliers: 4, qty: 500, daysAvailable: 10, daysNeeded: 5 });
ok("four suppliers and enough time is worth it", worth.ok === true);

ok("an auction that is not worth it is not offered",
  auction.offer(asked.record, NOW).ok === false);
ok("the check says why it is not worth it",
  auction.check(asked.record, { eligibleSuppliers: 2, qty: 500, daysAvailable: 10 }, NOW).ok === true &&
  asked.record.status === "not_feasible");

const good = auction.request({ rfqId: "RFQ-2", buyerId: "BUY-1", entry: "after_offer" });
auction.check(good.record, { eligibleSuppliers: 4, qty: 500, daysAvailable: 10, daysNeeded: 5 }, NOW);
ok("a good request waits for the owner", good.record.status === "awaiting_approval");
ok("the owner sees the same reason the buyer got",
  good.record.check && good.record.check.ok === true);
ok("the auction is offered to the buyer", auction.offer(good.record, NOW).ok === true &&
  good.record.status === "suggested");
ok("the same auction is not offered twice", auction.offer(good.record, NOW).ok === false);

ok("the buyer says no, and the reason is kept",
  auction.answer(good.record, false, "we already have a supplier", NOW).ok === true &&
  good.record.declinedAt > 0 && good.record.reason.indexOf("already") >= 0);
ok("a declined auction is never offered again", auction.offer(good.record, NOW).ok === false);
ok("a declined auction cannot be approved",
  auction.approve(good.record, "owner", NOW).ok === false);

const willing = auction.request({ rfqId: "RFQ-3", buyerId: "BUY-1" });
auction.check(willing.record, { eligibleSuppliers: 5, qty: 900, daysAvailable: 12, daysNeeded: 7 }, NOW);
ok("an approval needs its owner", auction.approve(willing.record, "", NOW).ok === false);
ok("the owner approves, and only then may it start",
  auction.approve(willing.record, "owner", NOW).ok === true &&
  willing.record.status === "approved" && willing.record.approvedBy === "owner");

const stopped = auction.request({ rfqId: "RFQ-4", buyerId: "BUY-1" });
auction.check(stopped.record, { eligibleSuppliers: 5, qty: 900, daysAvailable: 12, daysNeeded: 7 }, NOW);
ok("a cancelled request is recorded with its reason",
  auction.cancel(stopped.record, "the buyer withdrew", NOW).ok === true &&
  stopped.record.status === "cancelled");
ok("a cancelled request is not offered", auction.offer(stopped.record, NOW).ok === false);

/* The quote standard: what a request needs, what makes two quotes comparable,
   and what a supplier's own numbers say. No database, no clock. */
const quote = require("../server/quote.js");
const base = { currency: "USD", unit: "kg", incoterm: "CIF" };

const thinRfq = quote.readiness({ product: "pistachio", qty: 500, unit: "kg" });
ok("a request without a destination is not ready", thinRfq.ready === false &&
  thinRfq.missing.indexOf("destCountry") >= 0, thinRfq.missing.join(","));
ok("a request without a quantity is not ready",
  quote.readiness({ product: "x", unit: "kg", destCountry: "DE", incoterm: "CIF",
    currency: "USD" }).missing.indexOf("qty") >= 0);
const fullRfq = quote.readiness({ product: "pistachio", qty: 500, unit: "kg",
  destCountry: "DE", incoterm: "CIF", currency: "USD", quality: "grade A",
  packing: "25 kg bags", paymentTerms: "LC", deliveryPlace: "Hamburg",
  dueDate: "2026-02-01" });
ok("a complete request is ready", fullRfq.ready === true && fullRfq.score === 100,
  fullRfq.score);
ok("a fuller request scores higher than a thin one", fullRfq.score > thinRfq.score);

const quoteGood = { id: "Q1", supplierId: "S1", price: 1000, currency: "USD", unit: "kg",
  incoterm: "CIF", freight: 50, insurance: 10, packing: 5, handling: 5,
  documents: 5, validUntil: 9000 };
const comparableCheck = quote.comparable(quoteGood, base);
ok("a quote with the same basis is comparable", comparableCheck.ok === true);
ok("another currency is not comparable",
  quote.comparable({ currency: "EUR", unit: "kg", incoterm: "CIF" }, base).ok === false);
ok("another delivery term is not comparable",
  quote.comparable({ currency: "USD", unit: "kg", incoterm: "FOB" }, base).ok === false);
ok("another unit is not comparable",
  quote.comparable({ currency: "USD", unit: "t", incoterm: "CIF" }, base).ok === false);

ok("a rate without a date is not a rate",
  quote.convert(100, "EUR", "USD", [{ from: "EUR", to: "USD", rate: 1.1 }]).ok === false);
ok("a rate with its date converts",
  quote.convert(100, "EUR", "USD",
    [{ from: "EUR", to: "USD", rate: 1.1, at: 1765000000000 }]).value === 110);
ok("the same currency converts by one",
  quote.convert(100, "USD", "USD", []).value === 100);

ok("the total is the goods plus every known line",
  quote.totalCost(quoteGood, [], base).total === 1075, quote.totalCost(quoteGood, [], base).total);
const missingLine = Object.assign({}, quoteGood);
delete missingLine.insurance;
ok("a missing cost line is not zero",
  quote.totalCost(missingLine, [], base).complete === false &&
  quote.totalCost(missingLine, [], base).unknown.indexOf("insurance") >= 0);
ok("a total that is not complete has no number",
  quote.totalCost(missingLine, [], base).total === null);

const quoteOther = Object.assign({}, quoteGood, { id: "Q2", supplierId: "S2", price: 900 });
const quoteExpired = Object.assign({}, quoteGood, { id: "Q3", supplierId: "S3", price: 800,
  validUntil: 500 });
const quoteForeign = Object.assign({}, quoteGood, { id: "Q4", supplierId: "S4",
  currency: "EUR" });
const compared = quote.compare([quoteGood, quoteOther, quoteExpired, quoteForeign], base, [], 1000);
ok("an expired quote is not a price",
  compared.offers.filter(function (one) { return one.id === "Q3"; })[0].out === true &&
  compared.offers.filter(function (one) { return one.id === "Q3"; })[0].why.indexOf("expired") >= 0);
ok("a quote in another currency is out with its reason",
  compared.offers.filter(function (one) { return one.id === "Q4"; })[0].out === true);
ok("the cheaper quote ranks first",
  compared.offers.filter(function (one) { return one.rank === 1; })[0].id === "Q2");
ok("the difference from the cheapest is named",
  compared.offers.filter(function (one) { return one.id === "Q1"; })[0].overCheapest === 100);
ok("the comparison chooses nobody", compared.choice === null);

const revised = Object.assign({}, quoteGood, { version: 1, history: [] });
ok("a new price is a new version",
  quote.revise(revised, { price: 950, note: "better lot" }, 2000).ok === true &&
  revised.version === 2 && revised.price === 950);
ok("the earlier price stays in the history",
  revised.history.length === 1 && revised.history[0].before === 1000 &&
  revised.history[0].after === 950);

const measured = quote.performance([
  { id: "a", kind: "asked", at: 0 }, { id: "a", kind: "answered", at: 7200000, dueAt: 9000000 },
  { id: "b", kind: "asked", at: 0 }, { id: "b", kind: "answered", at: 10800000, dueAt: 9000000 },
  { id: "c", kind: "asked", at: 0 }, { id: "c", kind: "answered", at: 3600000, dueAt: 7200000 },
  { id: "d", kind: "asked", at: 0 }
]);
ok("the answers are counted", measured.asked === 4 && measured.answered === 3,
  measured.asked + "/" + measured.answered);
ok("a late answer is counted late", measured.late === 1, measured.late);
ok("the average is from the real times", measured.averageHours === 2, measured.averageHours);
ok("three answers are enough to measure", measured.enough === true);
ok("two answers are not enough to judge",
  quote.performance([{ id: "a", kind: "asked", at: 0 },
    { id: "a", kind: "answered", at: 10 }]).enough === false);

const exception = quote.exception({ dealId: "DEAL-1", kind: "price", why: "supplier raised it 12%" });
ok("a price change needs the owner", exception.ok === true &&
  exception.record.needsApproval === true && exception.record.severity === "critical");
ok("a delay is not the same as a price change",
  quote.exception({ dealId: "DEAL-1", kind: "delay", why: "two weeks late" }).record
    .severity === "high");
ok("an exception without its deal is refused",
  quote.exception({ kind: "delay", why: "late" }).ok === false);
ok("an exception without a reason is refused",
  quote.exception({ dealId: "DEAL-1", kind: "delay" }).ok === false);

/* The multi-model gateway and the growth numbers: routing, cost, health, funnel,
   source and the publishing gate. No provider is called and no key is read. */
const ai = require("../server/ai.js");

const noModelKey = ai.route("draft", { keys: {} });
ok("without a key no model is asked", noModelKey.ok === false &&
  noModelKey.why.indexOf("no model key") >= 0);
const fast = ai.route("draft", { keys: { AI_API_KEY: "set" } });
ok("a cheap task takes the fast model", fast.ok === true && fast.model === "fast");
const careful = ai.route("analyse", { keys: { AI_API_KEY: "set" } });
ok("an analysis takes the primary model", careful.ok === true && careful.model === "gpt");
ok("Claude is asked before the other primary",
  ai.route("analyse", { keys: { AI_API_KEY: "set", ANTHROPIC_API_KEY: "set" } }).model === "claude");
ok("a search needs an embedding model",
  ai.route("search", { keys: { AI_API_KEY: "set" } }).model === "embedded");
ok("a search is refused when no embedding key is set",
  ai.route("search", { keys: {} }).ok === false);
ok("an unhealthy primary is skipped for a healthy fast model",
  ai.route("draft", { keys: { AI_API_KEY: "set" }, health: { fast: "down" } }).model === "gpt");
ok("every model down is refused with its reason",
  ai.route("analyse", { keys: { AI_API_KEY: "set" }, health: { gpt: "down" } }).ok === false);
ok("a used-up budget refuses the call",
  ai.route("draft", { keys: { AI_API_KEY: "set" }, spent: 5, budget: 5 }).ok === false);

const price = ai.cost("fast", 2000, 1000);
ok("a cost is counted from the tokens", price.ok === true && price.usd > 0 && price.usd < 0.01,
  price.usd);
ok("an unknown model has no price", ai.cost("nothing", 1, 1).ok === false);

const healthy = ai.health("gpt", { ok: true }, 1000, []);
ok("one success keeps the provider up", healthy.state === "up" && healthy.failures === 0);
let history = [];
for (let i = 0; i < 3; i += 1) history = ai.health("gpt", { ok: false }, 1000 + i, history).history;
ok("three failures take the provider out", ai.health("gpt", { ok: false }, 2000, history).state === "down");
ok("a failure long ago does not count",
  ai.health("gpt", { ok: false }, 400000, history).state === "up");

const funnelCounted = ai.funnel({ visits: 1000, pageViews: 2400, rfqs: 40, qualified: 20,
  offers: 12, deals: 3, commission: 4500 });
ok("the funnel counts what it was given", funnelCounted.rfqs === 40 && funnelCounted.deals === 3);
ok("a rate is counted from the counts", funnelCounted.rfqRate === 4, funnelCounted.rfqRate);
ok("the visit to deal rate is counted", funnelCounted.visitToDeal === 0.3,
  funnelCounted.visitToDeal);
const emptyFunnel = ai.funnel({});
ok("a rate with no denominator is unknown, not zero",
  emptyFunnel.rfqRate === null && emptyFunnel.measured === false);
ok("an estimate is marked as one", ai.funnel({ visits: 10, rfqs: 1, estimated: true }).estimated === true);

const unknownSource = ai.attribution({ campaign: "spring" });
ok("a lead without a source is unattributed", unknownSource.source === "unattributed" &&
  unknownSource.ok === false);
ok("a lead keeps its recorded source",
  ai.attribution({ source: "google", campaign: "spring" }).source === "google");

const growthDraft = { title: "Saffron for Germany", body: "…", reviewedBy: "owner" };
ok("a reviewed draft with no price may be published", ai.publishable(growthDraft).ok === true);
ok("a draft with no review is not published",
  ai.publishable({ title: "x", body: "y" }).blockers.indexOf("no human review") >= 0);
ok("a price nobody confirmed is not published",
  ai.publishable(Object.assign({}, growthDraft, { price: "USD 1000" })).ok === false);
ok("a supplier's own field blocks publishing",
  ai.publishable(Object.assign({}, growthDraft, { supplierField: "phone" })).ok === false);
ok("a claim nobody confirmed blocks publishing",
  ai.publishable(Object.assign({}, growthDraft, { claim: "best in the world" })).ok === false);

/* The remaining dimensions a price must agree on before it is a comparison:
   quality, destination, packing, payment, delivery place, quantity, capacity,
   the documents the buyer asked for, and an estimated price. */
const richBase = { currency: "USD", unit: "kg", incoterm: "CIF", destCountry: "DE",
  product: "pistachio", qty: 500, quality: "grade A", packing: "25 kg bags",
  paymentTerms: "LC at sight", deliveryPlace: "Hamburg",
  documents: ["COA", "CO"] };
const richGood = Object.assign({}, quoteGood, { destCountry: "DE", product: "pistachio",
  qty: 500, unit: "kg", quality: "grade A", packing: "25 kg bags",
  paymentTerms: "LC at sight", deliveryPlace: "Hamburg", documents: ["COA", "CO"],
  moq: 100, capacity: 2000 });
ok("a quote that agrees on every dimension is comparable",
  quote.comparable(richGood, richBase).ok === true,
  JSON.stringify(quote.comparable(richGood, richBase).differences));
ok("another grade is not the same grade",
  quote.comparable(Object.assign({}, richGood, { quality: "grade B" }), richBase).ok === false);
ok("an undeclared grade is unverified, not equal", (function () {
  const check = quote.comparable(Object.assign({}, richGood, { quality: "" }), richBase);
  return check.ok === true && check.unverified.indexOf("quality") >= 0;
})());
ok("another destination blocks the comparison",
  quote.comparable(Object.assign({}, richGood, { destCountry: "NL" }), richBase).ok === false);
ok("another delivery place blocks the comparison",
  quote.comparable(Object.assign({}, richGood, { deliveryPlace: "Rotterdam" }), richBase).ok === false);
ok("another product blocks the comparison",
  quote.comparable(Object.assign({}, richGood, { product: "saffron" }), richBase).ok === false);
ok("a quantity below the request blocks it",
  quote.comparable(Object.assign({}, richGood, { qty: 200 }), richBase).ok === false);
ok("a minimum order above the request blocks it",
  quote.comparable(Object.assign({}, richGood, { moq: 900 }), richBase).ok === false);
ok("a capacity below the request blocks it",
  quote.comparable(Object.assign({}, richGood, { capacity: 100 }), richBase).ok === false);
ok("a missing document is named", (function () {
  const check = quote.comparable(Object.assign({}, richGood, { documents: ["COA"] }), richBase);
  return check.unverified.indexOf("document:CO") >= 0;
})());
ok("another packing is a difference that does not block",
  quote.comparable(Object.assign({}, richGood, { packing: "50 kg bags" }), richBase)
    .differences.some(function (one) { return one.field === "packing" && one.blocking === false; }));
ok("another payment term is a difference that does not block",
  quote.comparable(Object.assign({}, richGood, { paymentTerms: "TT" }), richBase)
    .differences.some(function (one) { return one.field === "paymentTerms"; }));
ok("an estimated price is marked, not confirmed",
  quote.comparable(Object.assign({}, richGood, { estimated: true }), richBase)
    .estimates.indexOf("price") >= 0);

/* Market intelligence: a price is a record before it is a number. No provider is
   called, no clock is read, and no supplier identity ever reaches a public view. */
const market = require("../server/market.js");
const T = 1765000000000;

const paidSource = market.source({ name: "Paid feed", type: "exchange", paid: true, adapter: "x" });
ok("a paid source is registered but inactive", paidSource.ok === true &&
  paidSource.record.active === false && paidSource.record.inactiveWhy.indexOf("paid") >= 0);
const openSource = market.source({ name: "Open reference", type: "government",
  adapter: "csv", redistributable: true });
ok("a free source with an adapter is active", openSource.record.active === true);
ok("a source without an adapter is not active",
  market.source({ name: "No adapter", type: "exchange" }).record.active === false);
ok("an unknown source type is refused",
  market.source({ name: "x", type: "blog" }).ok === false);

const marketPrice = { product: "pistachio", grade: "Akbari", value: "7.40", currency: "usd",
  unit: "kg", sourceId: "SRC-open", publishedAt: T, fetchedAt: T + 1000,
  kindClass: "GLOBAL_REFERENCE_PRICE" };
const marketReading = market.record(marketPrice, T + 2000);
ok("a public reference price is a record", marketReading.ok === true &&
  marketReading.record.value === 7.4);
ok("a price without its source is refused",
  market.record(Object.assign({}, marketPrice, { sourceId: "" })).ok === false);
ok("a price without its publication date is refused",
  market.record(Object.assign({}, marketPrice, { publishedAt: 0 })).ok === false);
ok("a price without a kind is refused",
  market.record(Object.assign({}, marketPrice, { kindClass: "SOMETHING" })).ok === false);
ok("a verified quote needs its supplier and validity",
  market.record(Object.assign({}, marketPrice, { kindClass: "VERIFIED_SUPPLIER_QUOTE" })).ok === false);
ok("a verified quote with both is a record",
  market.record(Object.assign({}, marketPrice, { kindClass: "VERIFIED_SUPPLIER_QUOTE",
    supplierRef: "SUP-9", validUntil: T + 86400000 }), T).ok === true);

const stale = market.record(Object.assign({}, marketPrice,
  { kindClass: "VERIFIED_SUPPLIER_QUOTE", supplierRef: "SUP-9", validUntil: T - 1000 }), T);
ok("a quote past its validity is expired", stale.record.status === "expired" &&
  stale.record.stale === true);
ok("a current quote is current", marketReading.record.status === "current");
/* A reference has no validity of its own, so its own day decides: an old
   number is stale even when nobody wrote an expiry on it. */
const oldReference = market.record(Object.assign({}, marketPrice, { publishedAt: T }), T);
ok("a fresh reference is not stale", oldReference.record.stale === false);
const twoDays = market.record(Object.assign({}, marketPrice, { publishedAt: T }), T + 2 * 86400000);
ok("a reference two days old is stale", twoDays.record.stale === true);

const publicPrice = market.publicView(marketReading.record, T + 3000);
ok("a public reference is shown with its source and dates",
  publicPrice.available === true && publicPrice.sourceId === "SRC-open" &&
  publicPrice.publishedAt === T);
const hiddenQuote = market.record(Object.assign({}, marketPrice,
  { kindClass: "VERIFIED_SUPPLIER_QUOTE", supplierRef: "SUP-9", validUntil: T + 86400000 }), T);
const publicQuote = market.publicView(hiddenQuote.record, T);
ok("a verified quote is not public", publicQuote.available === false);
ok("the public view carries no supplier", JSON.stringify(publicQuote).indexOf("SUP-9") === -1);
ok("a missing price is unavailable, not zero",
  market.publicView(null, T).available === false &&
  market.publicView(null, T).why.indexOf("no price") >= 0);
/* An expired price of a public kind is shown, and labelled expired: the point
   is that a stale number is never shown as current. */
const stalePublic = market.record(Object.assign({}, marketPrice, { validUntil: T - 1000 }), T);
const expiredView = market.publicView(stalePublic.record, T);
ok("an expired price is labelled expired",
  expiredView.available === true && expiredView.label === "expired", expiredView.label);
ok("an expired private quote is not public at all",
  market.publicView(stale.record, T).available === false);

const list = [];
market.ingest(list, marketReading.record);
const again = market.ingest(list, market.record(marketPrice, T + 2000).record);
ok("the same reading twice is one record", list.length === 1 && again.repeated === true);

const other = market.record(Object.assign({}, marketPrice, { currency: "EUR" }), T).record;
ok("another currency is not comparable",
  market.comparable(marketReading.record, other).ok === false);
ok("another kind of price is not comparable",
  market.comparable(marketReading.record, hiddenQuote.record).ok === false);
ok("the same basis is comparable",
  market.comparable(marketReading.record,
    market.record(Object.assign({}, marketPrice, { value: 8 }), T).record).ok === true);

ok("an analysis without records is refused",
  market.analysis({ text: "the market rose" }).ok === false);
ok("an analysis that cites its records is accepted",
  market.analysis({ text: "the market rose", cited: [marketReading.record.id] }).ok === true &&
  market.analysis({ text: "x", cited: ["P-1"] }).binding === false);

const landed = market.landedCost({ price: 1000, freight: 50, insurance: 10, inland: 20,
  handling: 5, customs: 5, port: 5, documents: 5, currency: "USD" });
ok("a complete landed cost is summed", landed.complete === true && landed.total === 1100,
  landed.total);
const partial = market.landedCost({ price: 1000, freight: 50, currency: "USD" });
ok("an unknown cost is not zero", partial.complete === false &&
  partial.unknown.indexOf("insurance") >= 0 && partial.total === null);
const doubled = market.landedCost({ price: 1000, freight: 50, insurance: 10, inland: 20,
  handling: 5, customs: 5, port: 5, documents: 5, currency: "USD", included: ["freight"] });
ok("a cost already in the price is not added twice", doubled.total === 1050, doubled.total);
const air = market.landedCost({ price: 0, currency: "USD" });
ok("a landed cost without the goods is refused", air.ok === false && air.total === null);
const airCost = market.landedCost({ price: 100, currency: "USD", freight: 0, insurance: 0,
  inland: 0, handling: 0, customs: 0, port: 0, documents: 0, mode: "air",
  actualWeight: 10, volumeCm3: 120000, divisor: 6000, ratePerKg: 2 });
ok("air freight counts the greater weight", airCost.total === 140, airCost.total);
const airNoDivisor = market.landedCost({ price: 100, currency: "USD", freight: 0,
  insurance: 0, inland: 0, handling: 0, customs: 0, port: 0, documents: 0, mode: "air",
  actualWeight: 10, volumeCm3: 120000, ratePerKg: 2 });
ok("air freight without a divisor stays unknown", airNoDivisor.complete === false &&
  airNoDivisor.unknown.indexOf("chargeableWeight") >= 0);

/* The visibility table: who may see which price, and that a supplier's identity
   never leaves the owner's side. No database, no session - only the rule. */
ok("a market reference is public", market.allowed("GLOBAL_REFERENCE_PRICE", "public").ok === true);
ok("a market reference carries no supplier, even for the owner",
  market.allowed("GLOBAL_REFERENCE_PRICE", "manager").fields.indexOf("supplierRef") === -1);
ok("an indicative price is not public",
  market.allowed("SUPPLIER_INDICATIVE_PRICE", "public").ok === false);
ok("an indicative price is not for a buyer either",
  market.allowed("SUPPLIER_INDICATIVE_PRICE", "buyer").ok === false);
ok("an indicative price is for the owner",
  market.allowed("SUPPLIER_INDICATIVE_PRICE", "manager").ok === true);
ok("a verified quote is not public",
  market.allowed("VERIFIED_SUPPLIER_QUOTE", "public").ok === false);
ok("a buyer sees a quote only for its own request",
  market.allowed("VERIFIED_SUPPLIER_QUOTE", "buyer", { sameRequest: false }).ok === false);
ok("a buyer sees its own quote without the supplier name", (function () {
  const table = market.allowed("VERIFIED_SUPPLIER_QUOTE", "buyer", { sameRequest: true });
  return table.ok === true && table.anonymous === true &&
    table.fields.indexOf("supplierRef") === -1;
})());
ok("the owner sees the supplier of a quote",
  market.allowed("VERIFIED_SUPPLIER_QUOTE", "manager").fields.indexOf("supplierRef") >= 0);
ok("a confirmed transaction is not public",
  market.allowed("CONFIRMED_TRANSACTION_PRICE", "public").ok === false);
ok("an estimate is not public", market.allowed("IRX_ESTIMATED_PRICE", "public").ok === false);
ok("an estimate is labelled for the buyer who asked",
  market.allowed("IRX_ESTIMATED_PRICE", "buyer", { sameRequest: true }).ok === true);
ok("an unknown class is refused for everyone",
  market.allowed("SOMETHING", "manager").ok === false);

const ownerView = market.project(hiddenQuote.record, "manager");
ok("the owner's projection names the supplier",
  ownerView.ok === true && ownerView.supplier === "SUP-9", ownerView.supplier);
const buyerView = market.project(hiddenQuote.record, "buyer", { sameRequest: true });
ok("the buyer's projection hides the supplier",
  buyerView.ok === true && buyerView.supplier === "Supplier A", buyerView.supplier);
ok("the buyer's projection carries no supplier reference",
  JSON.stringify(buyerView).indexOf("SUP-9") === -1);
ok("a private price is not projected to a visitor",
  market.project(hiddenQuote.record, "public").ok === false);
ok("a public reference is projected without a supplier",
  market.project(marketReading.record, "public").ok === true &&
  market.project(marketReading.record, "public").supplier === "Supplier A");

/* ---- A1/A2: one gateway, typed provider errors, no bypass ----
   Every assertion here runs without a network: a missing key and a missing model
   are decided before any request is made, and the bypass check reads the files. */
const provider = require("../server/provider.js");
const anthropic = require("../server/provider-anthropic.js");
const openai = require("../server/provider-openai.js");

ok("the Anthropic key is its own", anthropic.KEY === "ANTHROPIC_API_KEY");
ok("the OpenAI key is its own", openai.KEY === "AI_API_KEY");
ok("each adapter names its own provider", anthropic.ID === "anthropic" &&
  openai.ID === "openai");
ok("an HTTP 401 is an auth failure", provider.classify(401) === "auth");
ok("an HTTP 429 is a rate failure", provider.classify(429) === "rate");
ok("an HTTP 500 is a server failure", provider.classify(500) === "server");
ok("an HTTP 400 is a bad request", provider.classify(400) === "bad-request");
ok("only timeout, rate and server may be retried",
  provider.retryable("timeout") === true && provider.retryable("rate") === true &&
  provider.retryable("server") === true && provider.retryable("auth") === false);
ok("an unknown code fails safely as a server error",
  provider.fail("nonsense").code === "server");
ok("a typed failure keeps its code", provider.fail("auth", "no").code === "auth");

delete process.env.ANTHROPIC_API_KEY;
delete process.env.AI_API_KEY;
ok("the Anthropic adapter refuses without its key", anthropic.configured() === false);
ok("the OpenAI adapter refuses without its key", openai.configured() === false);

/* A refusal must be thrown with its code and before any request is made. Each
   adapter is asked in a small child process, so the rule is proven without
   reaching a provider and without an unhandled promise in this file. */
const runChild = require("child_process").execFileSync;
function adapterCode(file) {
  const script = "const m=require(" + JSON.stringify(file) + ");" +
    "(async()=>{try{await m.chat({messages:[]});console.log('ok')}" +
    "catch(e){console.log(e.code||'none')}})()";
  return String(runChild(process.execPath, ["-e", script], { encoding: "utf8" })).trim();
}
ok("the Anthropic adapter fails with no-key before any request",
  adapterCode(require("path").join(__dirname, "..", "server", "provider-anthropic.js")) === "no-key");
ok("the OpenAI adapter fails with no-key before any request",
  adapterCode(require("path").join(__dirname, "..", "server", "provider-openai.js")) === "no-key");

/* The switch: with it on, nothing is asked at all. */
process.env.IRX_AI_OFF = "1";
ok("the kill switch is read", ai.off() === true);
ok("no model is asked while the switch is on",
  ai.route("draft", { keys: { AI_API_KEY: "x" } }).ok === false &&
  ai.route("draft", { keys: { AI_API_KEY: "x" } }).why.indexOf("switched off") >= 0);
ok("the candidates list is empty while the switch is on",
  ai.candidates("draft", { keys: { AI_API_KEY: "x" } }).length === 0);
process.env.IRX_AI_OFF = "";

/* Selection: the owner's model, then the agent's, then the task kind. */
const picked = ai.candidates("analyse", { keys: { AI_API_KEY: "x", ANTHROPIC_API_KEY: "y" } });
ok("the primary of a careful task is Claude first", picked[0] && picked[0].id === "claude",
  picked.map(function (one) { return one.id; }).join(","));
ok("an explicit model is taken first",
  ai.candidates("analyse", { keys: { AI_API_KEY: "x" }, model: "fast" })[0].id === "fast");
ok("an agent model is taken before the task kind",
  ai.candidates("analyse", { keys: { AI_API_KEY: "x" }, agentModel: "fast" })[0].id === "fast");
ok("a model without its key is never a candidate",
  ai.candidates("analyse", { keys: { AI_API_KEY: "x" } })
    .every(function (one) { return one.id !== "claude"; }));
ok("a used-up budget leaves no candidate",
  ai.candidates("draft", { keys: { AI_API_KEY: "x" }, spent: 9, budget: 9 }).length === 0);
ok("a healthy model is up and a failing one goes down", (function () {
  ai.note("gpt", true, 1000);
  const up = ai.healthOf("gpt");
  ai.note("gpt", false, 2000);
  ai.note("gpt", false, 2001);
  ai.note("gpt", false, 2002);
  return up === "up" && ai.healthOf("gpt") === "down";
})());

/* The bypass is gone: no provider URL and no key name is read in the assistant
   or the translator - both ask the gateway. */
const fs2 = require("fs");
const path2 = require("path");
const assistantText = fs2.readFileSync(path2.join(__dirname, "..", "server", "assistant.js"), "utf8");
const translateText = fs2.readFileSync(path2.join(__dirname, "..", "server", "translate.js"), "utf8");
ok("the assistant names no provider URL",
  assistantText.indexOf("api.openai.com") === -1 && assistantText.indexOf("api.anthropic.com") === -1);
ok("the translator names no provider URL",
  translateText.indexOf("api.openai.com") === -1 && translateText.indexOf("api.anthropic.com") === -1);
ok("the assistant asks the gateway", assistantText.indexOf("ai.ask") >= 0);
ok("the translator asks the gateway", translateText.indexOf("ai.ask") >= 0);
ok("the assistant reads no environment value at all",
  assistantText.indexOf("process.env") === -1, "process.env in assistant.js");

/* The assistant's own behaviour is kept: the hard rule answers before any model
   is asked, so it is checked in a child process too. */
function assistantSays(text) {
  const script = "const a=require(" + JSON.stringify(require("path").join(__dirname, "..", "server", "assistant.js")) + ");" +
    "(async()=>{try{const r=await a.chat(" + JSON.stringify(text) + ");console.log(String(r.en||''))}" +
    "catch(e){console.log('THREW ' + String(e.message||''))}})()";
  return String(runChild(process.execPath, ["-e", script], { encoding: "utf8" })).trim();
}
ok("the assistant still refuses a dangerous request",
  assistantSays("we need rifles").indexOf("does not work with weapons") >= 0);
ok("the assistant still answers without a key, from the templates",
  assistantSays("hello") === "No model key is set, so I answer from the prepared templates. Enter ANTHROPIC_API_KEY or AI_API_KEY in the app's API keys to get real answers.");

/* The case: one number, one road forward, several suppliers without mixing,
   and a buyer who never sees a supplier's name. No database, no clock. */
const request = require("../server/request.js");
const T2 = 1765000000000;

ok("the case number is six digits", request.code(125) === "IRX-REQ-000125",
  request.code(125));
ok("a case with no number is refused", request.code(0) === "");

const ask = { buyerId: "BUY-1", product: "pistachio", qty: 500, unit: "kg",
  currency: "usd", destination: "Germany", incoterm: "CIF", quality: "grade A" };
const opened = request.create(ask, 125, T2);
ok("a case is opened with its number", opened.ok === true &&
  opened.record.code === "IRX-REQ-000125" && opened.record.status === "received");
ok("its opening is in its history", opened.record.history.length === 1 &&
  opened.record.history[0].to === "received");
ok("a case without a product is refused",
  request.create({ buyerId: "B", qty: 1, unit: "kg", currency: "USD" }, 1, T2).ok === false);
ok("a case without a quantity is refused",
  request.create({ buyerId: "B", product: "x", unit: "kg", currency: "USD" }, 1, T2).ok === false);
ok("a case without a number from the sequence is refused",
  request.create(ask, 0, T2).ok === false);
ok("the case keeps its buyer and its specification",
  opened.record.buyerId === "BUY-1" && opened.record.quality === "grade A");

/* The same request twice is one case. */
ok("the same request again is the case already here",
  Boolean(request.duplicate([opened.record], ask, T2 + 1000)));
ok("another product is not a duplicate",
  request.duplicate([opened.record], Object.assign({}, ask, { product: "saffron" }), T2) === null);
ok("another quantity is not a duplicate",
  request.duplicate([opened.record], Object.assign({}, ask, { qty: 900 }), T2) === null);
ok("the same request a year later is a new case",
  request.duplicate([opened.record], ask, T2 + 400 * 24 * 3600 * 1000) === null);

const caseFile = opened.record;
ok("the case moves one step forward",
  request.advance(caseFile, "buyer_check", "owner", "checked", T2).ok === true &&
  caseFile.status === "buyer_check");
ok("a step already passed is refused",
  request.advance(caseFile, "received", "owner", "", T2).ok === false);
ok("a step two ahead is refused",
  request.advance(caseFile, "sourcing", "owner", "", T2).ok === false);
ok("an unknown step is refused",
  request.advance(caseFile, "teleported", "owner", "", T2).ok === false);
ok("a side state needs its reason",
  request.advance(caseFile, "on_hold", "owner", "", T2).ok === false);
ok("a side state with its reason is recorded",
  request.advance(caseFile, "on_hold", "owner", "the buyer is travelling", T2).ok === true &&
  caseFile.sideReason.indexOf("travelling") >= 0);
request.advance(caseFile, "validated", "owner", "", T2);
ok("the case is validated", caseFile.status === "validated");

/* Several suppliers on one case, each with its own offer. */
ok("a supplier is invited", request.addSupplier(caseFile, "SUP-1", T2).ok === true);
ok("the same supplier twice is refused",
  request.addSupplier(caseFile, "SUP-1", T2).ok === false);
request.addSupplier(caseFile, "SUP-2", T2);
ok("two suppliers are on the case", caseFile.suppliers.length === 2);
ok("an offer from a supplier on the case is taken", (function () {
  const one = request.addOffer(caseFile, { supplierId: "SUP-1", price: "1,200",
    currency: "USD", qty: 500, unit: "kg", incoterm: "CIF", validUntil: T2 + 86400000 }, T2);
  const two = request.addOffer(caseFile, { supplierId: "SUP-2", price: 1100,
    currency: "USD", qty: 500, unit: "kg", incoterm: "CIF", validUntil: T2 + 86400000 }, T2);
  return one.ok === true && two.ok === true && caseFile.offers.length === 2;
})());
ok("a second price from one supplier is a new version", (function () {
  const again = request.addOffer(caseFile, { supplierId: "SUP-1", price: 1150,
    currency: "USD", qty: 500, unit: "kg", incoterm: "CIF" }, T2);
  return again.ok === true && again.offer.version === 2 &&
    caseFile.offers.filter(function (one) { return one.supplierId === "SUP-1"; }).length === 2;
})());
ok("an offer from a supplier not on the case is refused",
  request.addOffer(caseFile, { supplierId: "SUP-9", price: 10, currency: "USD" }, T2).ok === false);
ok("an offer without a price is refused",
  request.addOffer(caseFile, { supplierId: "SUP-1", currency: "USD" }, T2).ok === false);

/* What the buyer may see: their case, and the suppliers named as letters. */
const buyerCaseView = request.view(caseFile, "buyer");
ok("the buyer reads the case", buyerCaseView.ok === true && buyerCaseView.full === false);
ok("the buyer sees the offers' numbers",
  buyerCaseView.record.offers.length === 3 && buyerCaseView.record.offers[0].price > 0);
ok("the buyer sees no supplier id",
  JSON.stringify(buyerCaseView).indexOf("SUP-1") === -1 &&
  JSON.stringify(buyerCaseView).indexOf("SUP-2") === -1);
ok("the buyer sees the suppliers as letters",
  buyerCaseView.record.suppliers.indexOf("Supplier A") === 0,
  buyerCaseView.record.suppliers.join(","));
const ownerView2 = request.view(caseFile, "manager");
ok("the owner reads the whole case", ownerView2.ok === true && ownerView2.full === true &&
  ownerView2.record === caseFile);

/* The case ends with its result and its reason, once. */
ok("a case is not completed before it is delivered",
  request.close(caseFile, "completed", "all good", T2).ok === false);
request.advance(caseFile, "sourcing", "owner", "", T2);
request.advance(caseFile, "supplier_check", "owner", "", T2);
request.advance(caseFile, "quotes", "owner", "", T2);
/* An offer cannot be prepared on a case that has no offer yet. */
const emptyCase = request.create(ask, 127, T2).record;
request.advance(emptyCase, "buyer_check", "owner", "", T2);
request.advance(emptyCase, "validated", "owner", "", T2);
request.advance(emptyCase, "sourcing", "owner", "", T2);
request.advance(emptyCase, "supplier_check", "owner", "", T2);
request.advance(emptyCase, "quotes", "owner", "", T2);
ok("an offer is not prepared before a quote is on the case",
  request.advance(emptyCase, "offer_prepared", "owner", "", T2).ok === false);

/* The way forward to delivery, then the close. */
["offer_prepared", "negotiating", "agreed", "risk_documents", "contract",
  "inspection", "logistics", "delivery"].forEach(function (step) {
  request.advance(caseFile, step, "owner", "", T2);
});
ok("the case reached delivery", caseFile.status === "delivery", caseFile.status);
ok("the case is closed with its result",
  request.close(caseFile, "completed", "delivered and paid", T2).ok === true &&
  caseFile.status === "closed" && caseFile.result.outcome === "completed");
ok("a closed case is not closed twice",
  request.close(caseFile, "completed", "again", T2).ok === false);
ok("a closed case takes no new supplier",
  request.addSupplier(caseFile, "SUP-3", T2).ok === false);
ok("a close without its reason is refused",
  request.close(request.create(ask, 126, T2).record, "lost", "", T2).ok === false);

/* The three deletes are three things: the channel link, the supplier's link to a
   case, the contact itself. No database, no clock. */
const linked = request.create(Object.assign({}, ask, { product: "saffron" }), 200, T2).record;
request.addSupplier(linked, "SUP-1", T2);
ok("a supplier is taken off the case with its reason",
  request.removeSupplier(linked, "SUP-1", "no capacity this month", T2).ok === true &&
  linked.suppliers[0].status === "removed" &&
  linked.suppliers[0].removedReason.indexOf("capacity") >= 0);
ok("the supplier stays in the book of the case", linked.suppliers.length === 1);
ok("taking a supplier off without a reason is refused", (function () {
  const other = request.create(Object.assign({}, ask, { product: "cumin" }), 201, T2).record;
  request.addSupplier(other, "SUP-2", T2);
  return request.removeSupplier(other, "SUP-2", "", T2).ok === false &&
    other.suppliers[0].status === "invited";
})());
ok("a supplier already off is not taken off twice",
  request.removeSupplier(linked, "SUP-1", "again", T2).ok === false);
ok("a supplier not on the case is refused",
  request.removeSupplier(linked, "SUP-9", "why", T2).ok === false);

/* ---- M-52: the twenty stages of a deal, with a sealed history ----
   Every rule runs without a database and without waiting. */
const road = p1.normalise({ id: "D-1", company: "Nordhandel", stage: "new_lead", status: "" }, "buyer");
ok("the deal has twenty stages and each one has a next",
  p1.STAGES.length === 20 && p1.next("new_lead") === "initial_contact" &&
  p1.next("completed") === "", p1.next("completed"));

/* One step at a time, and the whole road is walked. */
let walked = 0;
for (let i = 0; i < 25; i += 1) {
  const step = p1.advance(road, "test " + i);
  if (step.ok) walked += 1;
}
ok("the deal walks one stage at a time to the end", walked === 19 && road.stage === "completed",
  walked + " / " + road.stage);
ok("its last stage does not move again", p1.advance(road, "again").ok === false);
ok("its history has an entry for each step", road.history.length === 19,
  road.history.length);
ok("the history is sealed and intact", p1.verify(road).ok === true, p1.verify(road).why);

/* An edited history is found, not trusted. */
const copied = JSON.parse(JSON.stringify(road));
copied.history[3].from = "shipment";
const tampered = p1.verify(copied);
ok("an edited history is refused", tampered.ok === false &&
  String(tampered.why).indexOf("changed") >= 0, tampered.why);
const appended = JSON.parse(JSON.stringify(road));
appended.history.unshift({ at: 1, from: "x", to: "y", note: "a line nobody wrote" });
ok("a history line added by hand is refused", p1.verify(appended).ok === false);

/* A job that was lost, and the way back. */
const lostDeal = p1.normalise({ id: "D-2", company: "Gulf Foods", stage: "contract", status: "" }, "buyer");
ok("a lost deal needs its reason", p1.lose(lostDeal, "").ok === false && !lostDeal.status);
ok("a lost deal keeps its reason", p1.lose(lostDeal, "price and payment terms").ok === true &&
  lostDeal.status === "lost" && String(lostDeal.lostReason).indexOf("payment") >= 0);
ok("a lost deal does not move forward", p1.advance(lostDeal, "again").ok === false);
ok("a lost deal is not lost twice", p1.lose(lostDeal, "again").ok === false);
ok("a lost deal is reopened with its reason",
  p1.reopen(lostDeal, "the buyer returned").ok === true && lostDeal.status === "" &&
  lostDeal.stage === "contract");
ok("a deal that is not lost is not reopened", p1.reopen(lostDeal, "why").ok === false);
ok("the reopen is in its history", lostDeal.history[0].from === "lost" ||
  lostDeal.history.some(function (one) { return one.from === "lost"; }));

/* A side status is not a stage: it stops the road, and the resume says why. */
const waiting = p1.normalise({ id: "D-3", company: "Saffron House", stage: "supplier_sourcing", status: "" }, "buyer");
ok("a status that is not a side state is refused", p1.hold(waiting, "sleeping", "x").ok === false);
ok("a side status needs its reason", p1.hold(waiting, "on_hold", "").ok === false);
ok("a side status is held", p1.hold(waiting, "pending_approval", "the owner must approve the price").ok === true &&
  waiting.status === "pending_approval" && waiting.stage === "supplier_sourcing");
ok("a held deal does not move", p1.advance(waiting, "x").ok === false);
ok("a resume needs its reason", p1.resume(waiting, "").ok === false);
ok("a resumed deal is on its road again",
  p1.resume(waiting, "the price was approved").ok === true && waiting.status === "" &&
  waiting.stage === "supplier_sourcing");
ok("a deal on its road is not resumed", p1.resume(waiting, "why").ok === false);
ok("a completed deal is not reopened here",
  p1.reopen(road, "why").ok === false &&
  p1.reopen(road, "why").error.indexOf("lost or cancelled") >= 0);

/* The deal road and the case road are two different records: they keep their
   own names where they overlap (contract, inspection), and neither one is the
   other. Mixing them is mixing two files, not two lists of names. */
const requestSteps = require("../server/request.js").STEPS;
const caseFile2 = require("../server/request.js").create({ buyerId: "B", product: "x",
  qty: 1, unit: "kg", currency: "USD" }, 1, 1).record;
ok("the deal road has twenty steps and the case road seventeen",
  p1.STAGES.length === 20 && requestSteps.length === 17);
ok("a case has its number and a deal has its stage",
  Boolean(caseFile2.code) && p1.STAGES.indexOf(caseFile2.status) === -1 &&
  !caseFile2.stage && p1.STEPS === undefined);
ok("each rule keeps to its own record",
  p1.verify(road).ok === true && Array.isArray(caseFile2.suppliers) &&
  !Array.isArray(road.suppliers));
ok("the deal has no case number and the case has no deal stage",
  !("code" in road) && !("stage" in caseFile2));

/* A backup file is checked before anything is written, and the check must not be
   talked round: a row added by hand, a table removed, a step in the schema
   version, or a file re-checksummed after a change is refused. The signature is
   made with a key of its own (BACKUP_SIGNING_KEY) that never goes inside the
   file; here the key is set in this process only, and every document below is
   made up. No database is touched: `dump`, which needs one, is not called. */
const backup = require("../server/backup.js");

/* A restore writes a parent before its child and clears the child first: a key
   never points at a row that is gone. A pure function, proven without a
   database. */
const order = backup.orderForRestore(["units", "buyers", "categories", "contacts"]);
ok("the restore writes in the order it was given",
  order.inserts.join(",") === "units,buyers,categories,contacts", order.inserts.join(","));
ok("the restore clears in the opposite order",
  order.deletes.join(",") === "contacts,categories,buyers,units", order.deletes.join(","));
ok("the restore order does not change the list it was given", (function () {
  const list = ["a", "b"];
  backup.orderForRestore(list);
  return list.join(",") === "a,b";
})());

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
