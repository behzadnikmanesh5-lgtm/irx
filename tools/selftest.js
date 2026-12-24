/* The build runs this: the P1 rules are checked before anything is published,
   so a rule that breaks fails the publish instead of reaching the owner. */

const p1 = require("../shared/p1.js");

const failures = [];
let passed = 0;

/* A crash is reported with the line it happened on, so a broken rule is found
   instead of a bare message: this file is read by a person when the build fails. */
process.on("uncaughtException", function (err) {
  console.error("[irx] self-test crashed: " +
    String((err && err.stack) || err).split("\n").slice(0, 4).join(" · "));
  process.exit(1);
});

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

const requestRules = require("../server/request.js");
const normalizedRequest = { id: "RFQ-NORMAL", buyer: "Sample Buyer", product: "saffron",
  qty: "20 tons", message: "Please\t send   the quote", at: 1000 };
const retryRequest = { buyer: "Sample Buyer", product: "saffron", qty: "20 tons",
  message: "Please send the quote" };
ok("request duplicate detection normalizes tabs and repeated whitespace",
  Boolean(requestRules.findDuplicate([normalizedRequest], retryRequest, 2000)));

const dbMapping = require("../server/db.js");
const fullRequest = { id: "REQ-ROUNDTRIP", code: "IRX-REQ-000001", buyerId: "BUY-1",
  product: "saffron", qty: "20 tons", currency: "USD", originCountry: "Iran",
  destCountry: "Germany", deliveryPlace: "Hamburg", deliveryWindow: "June",
  dueDate: "2026-04-20", readyDays: "12", transitDays: "8", targetPrice: "4000",
  budget: "5000", documents: ["certificate"], buyerMessage: "private buyer note",
  history: [{ at: 1, to: "received" }], note: "internal note", ownerId: "USR-1" };
const requestRow = dbMapping.requestFromRow({ id: fullRequest.id, code: fullRequest.code,
  buyer_id: fullRequest.buyerId, product: fullRequest.product, qty: fullRequest.qty,
  unit: null, quality: null, packing: null, origin_country: fullRequest.originCountry,
  dest_country: fullRequest.destCountry, incoterm: null, port: null, due_date: fullRequest.dueDate,
  payment_terms: null, status: "received", owner_role: "owner",
  note: dbMapping.requestNote(fullRequest), updated_ms: 100, owner_id: fullRequest.ownerId });
ok("request database mapping preserves extended terms, documents, history and ownership",
  requestRow.deliveryPlace === fullRequest.deliveryPlace &&
  requestRow.deliveryWindow === fullRequest.deliveryWindow &&
  requestRow.targetPrice === fullRequest.targetPrice &&
  requestRow.budget === fullRequest.budget &&
  requestRow.buyerMessage === fullRequest.buyerMessage &&
  requestRow.history[0].to === "received" && requestRow.ownerId === fullRequest.ownerId &&
  requestRow.note === fullRequest.note);
ok("request due dates use the typed database column only for valid ISO dates",
  dbMapping.requestSqlDate("2026-04-20") === "2026-04-20" &&
  dbMapping.requestSqlDate("within two weeks") === null);
ok("a request's owner survives in the note payload when the owner column is absent",
  dbMapping.requestFromRow({ id: fullRequest.id, code: fullRequest.code,
    buyer_id: fullRequest.buyerId, product: fullRequest.product, qty: fullRequest.qty,
    status: "received", note: dbMapping.requestNote(fullRequest),
    updated_ms: 100, owner_id: null }).ownerId === fullRequest.ownerId);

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
  incoterm: "CIF", freight: 50, insurance: 10, packingCost: 5, handling: 5,
  documentsCost: 5, validUntil: 9000 };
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
/* The packing a buyer reads is a description, and its cost is a line of its
   own: a description read as money would add a number nobody quoted. */
ok("a packing description is not read as money",
  quote.totalCost(Object.assign({}, quoteGood, { packing: "25 kg bags" }), [], base).total === 1075,
  quote.totalCost(Object.assign({}, quoteGood, { packing: "25 kg bags" }), [], base).total);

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

const marketCsv = market.csv("product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt\n" +
  "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02\n" +
  "\"pistachio, kernels\",GLOBAL_REFERENCE_PRICE,8.10,USD,kg,SRC-open,2026-03-01,2026-03-02");
ok("a market CSV is read by its header: a quoted comma stays one value and a date is read to its day",
  marketCsv.ok === true && marketCsv.rows.length === 2 && marketCsv.rows[0].line === 2 &&
  marketCsv.rows[1].line === 3 && marketCsv.rows[1].fields.product === "pistachio, kernels" &&
  marketCsv.rows[0].fields.kindClass === "GLOBAL_REFERENCE_PRICE" &&
  market.moment(marketCsv.rows[0].fields.publishedAt) === Date.parse("2026-03-01T00:00:00Z") &&
  market.moment("not-a-date") === null);
ok("a market CSV without a required column, with an unknown column or with no row is refused",
  market.csv("product,value\npistachio,7.4").ok === false &&
  market.csv("product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt,colour\n" +
    "pistachio,GLOBAL_REFERENCE_PRICE,7.4,USD,kg,SRC,2026-03-01,2026-03-02,red").ok === false &&
  market.csv("product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt").ok === false &&
  market.csv("").ok === false);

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

/* P1 1.19 — the first-message rule, named and tested on the instructions the
   assistant is given: the first message to a buyer carries no quantity and no
   price; it asks what the buyer needs, the packing and the destination; the
   numbers are agreed privately after the reply. What a model does with the
   instruction is not claimed here (no paid call). */
const assistantRules = require("../server/assistant.js");
ok("the first-message rule is named and tested in the assistant's own instructions",
  typeof assistantRules.SYSTEM === "string" &&
  /first message to a buyer never carries a quantity or a price/i.test(assistantRules.SYSTEM) &&
  /first ask what the buyer needs, packing and destination/i.test(assistantRules.SYSTEM) &&
  /numbers are agreed privately after the reply/i.test(assistantRules.SYSTEM),
  String(assistantRules.SYSTEM || "").slice(0, 80));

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
const timedCase = request.create({ buyer: "Website buyer", product: "pistachio", qty: "500 kg",
  deliveryWindow: "June", readyDays: "12", transitDays: "8", targetPrice: "USD 5/kg" }, 126, T2);
ok("the case retains timing and target commercial terms from intake",
  timedCase.ok && timedCase.record.deliveryWindow === "June" &&
  timedCase.record.readyDays === "12" && timedCase.record.transitDays === "8" &&
  timedCase.record.targetPrice === "USD 5/kg");

/* The same request twice is one case. */
ok("the same request again is the case already here",
  Boolean(request.duplicate([opened.record], ask, T2 + 1000)));
const intakeFingerprint = {
  id: "RFQ-FINGERPRINT", buyer: "North Trade", product: "Pistachio", qty: "500 kg",
  unit: "kg", quality: "Grade A", packing: "Vacuum", specs: "Crop 2026", currency: "USD",
  originCountry: "Iran", destCountry: "Germany", port: "Hamburg", incoterm: "CIF",
  deliveryPlace: "Hamburg warehouse", deliveryWindow: "June", dueDate: "2027-06-01",
  readyDays: "12", transitDays: "8", paymentTerms: "Net 30", targetPrice: "USD 5/kg",
  budget: "USD 2,500", documents: ["COO", "Health cert"],
  message: "500 kg to Hamburg", buyerEmail: "Buyer@Example.com", at: T2
};
const matchingIntake = Object.assign({}, intakeFingerprint, {
  buyer: " north   trade ", product: "PISTACHIO", qty: "500 KG",
  documents: ["Health cert", "COO"], buyerEmail: " buyer@example.com "
});
const intakeMatch = request.findDuplicate([intakeFingerprint], matchingIntake, T2 + 1000);
ok("the intake fingerprint normalizes equivalent values and returns its reason",
  Boolean(intakeMatch) && intakeMatch.record.id === intakeFingerprint.id &&
  intakeMatch.reason === "normalized_same_buyer_and_request_terms_within_7_days" &&
  intakeMatch.fields.indexOf("destination") >= 0);
[
  ["quantity", { qty: "600 kg" }], ["unit", { unit: "MT" }],
  ["destination", { destCountry: "Netherlands" }], ["origin", { originCountry: "Turkey" }],
  ["port", { port: "Rotterdam" }], ["incoterm", { incoterm: "FOB" }],
  ["quality", { quality: "Grade B" }], ["packing", { packing: "Carton" }],
  ["specification", { specs: "Different crop" }], ["currency", { currency: "EUR" }],
  ["target price", { targetPrice: "USD 4/kg" }], ["budget", { budget: "USD 3,000" }],
  ["delivery place", { deliveryPlace: "Rotterdam" }],
  ["delivery window", { deliveryWindow: "July" }], ["due date", { dueDate: "2027-07-01" }],
  ["ready time", { readyDays: "20" }], ["transit time", { transitDays: "15" }],
  ["payment terms", { paymentTerms: "LC at sight" }],
  ["documents", { documents: ["COO"] }], ["request note", { message: "different notes" }],
  ["contact", { buyerEmail: "other@example.com" }]
].forEach(function (change) {
  ok("a changed " + change[0] + " remains a distinct RFQ",
    request.findDuplicate([intakeFingerprint], Object.assign({}, matchingIntake, change[1]), T2 + 1000) === null);
});
ok("an identical request after the dedupe window is new",
  request.findDuplicate([intakeFingerprint], matchingIntake, T2 + 8 * 24 * 3600 * 1000) === null);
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

/* A record saved under a name the road no longer uses stands on the step that
   name means, and a name nobody knows is unknown - never the first step, which
   would claim a road the record never walked. */
ok("an older stage name is the road's own step",
  p1.onRoad("negotiation") === "initial_negotiation" &&
  p1.onRoad("closed") === "completed" && p1.onRoad("shipment") === "shipment");
ok("a name the road does not have is not guessed",
  p1.onRoad("teleported") === "" && p1.onRoad("") === "" && p1.onRoad(null) === "");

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

/* A restore needs two connections, and a live process must never carry a
   development string: that pair is contradictory, so the gate is closed before a
   host is compared. The rules the gate is built on are read directly — one host
   is one database server, two hosts are two, and a half-pasted string is named
   — because a comparison that can never be reached would be a test with nothing
   behind it. Every string below is made up, nothing is connected to, and this
   process's own environment is put back as it was found. */
const savedLiveUrl = process.env.DATABASE_URL;
const savedDevUrl = process.env.DATABASE_URL_DEV;
const savedHostMode = process.env.IRX_ENV;
process.env.IRX_ENV = "production";

process.env.DATABASE_URL = "postgresql://user:pass@one-host.example/neondb?sslmode=require";
process.env.DATABASE_URL_DEV = "postgresql://user:pass@one-host.example/other?sslmode=require";
const contradictedPair = backup.separate();
ok("a live process with a development string is refused as contradictory",
  contradictedPair.ok === false && String(contradictedPair.why).indexOf("contradictory") >= 0,
  contradictedPair.why);

ok("two strings on one host are one database server",
  backup.hostOf(process.env.DATABASE_URL) === backup.hostOf(process.env.DATABASE_URL_DEV));
ok("the same host with another database is still one host",
  backup.hostOf("postgresql://user:pass@one-host.example/second-db") ===
    backup.hostOf(process.env.DATABASE_URL));
ok("two strings on different hosts are two servers",
  backup.hostOf(process.env.DATABASE_URL) !==
    backup.hostOf("postgresql://user:pass@dev-host.example/other?sslmode=require"));
ok("a half-pasted dev string is named",
  backup.looks("dev-host.example/neondb?sslmode=require") === "host-and-database");

if (savedLiveUrl === undefined) delete process.env.DATABASE_URL;
else process.env.DATABASE_URL = savedLiveUrl;
if (savedDevUrl === undefined) delete process.env.DATABASE_URL_DEV;
else process.env.DATABASE_URL_DEV = savedDevUrl;
if (savedHostMode === undefined) delete process.env.IRX_ENV;
else process.env.IRX_ENV = savedHostMode;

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
const vm = require("vm");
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

/* M-107: the sample label is on the page in both languages, and it is bound to
   the server's own answer about where the records are. This is read from the page
   source, not from an open browser: the badge exists, both labels exist, the
   answer decides it, and a record the server stores is never labelled. */
const commandPage = fs.readFileSync(nodePath.join(__dirname, "..", "irx-command.html"), "utf8");
ok("the sample badge is on the page", commandPage.indexOf('id="sampleBadge"') > 0);
ok("the sample badge is written in English",
  commandPage.indexOf('sampleBadge: "SAMPLE DATA"') > 0);
ok("the sample badge is written in Persian",
  commandPage.indexOf('sampleBadge: "داده نمونه"') > 0);
ok("the badge is shown for the memory records only",
  commandPage.indexOf('state.sample = Boolean(data && data.storage === "memory");') > 0);
ok("an unknown answer is never labelled sample",
  commandPage.indexOf("state.sample = false") > 0);
ok("a stored record is not labelled sample",
  commandPage.indexOf("badge.hidden = !state.sample;") > 0);
ok("the badge is read at start-up", commandPage.indexOf("readSample();") > 0);
ok("sample labels start hidden while the record source is unknown",
  commandPage.indexOf('device: "auto", sample: false') > 0);
ok("the page heading sample badge waits for a sample health answer",
  commandPage.indexOf("if (state.sample && title && !titleBadge)") > 0);
ok("a hidden sample badge stays hidden despite the tag display rule",
  commandPage.indexOf("#sampleBadge[hidden] { display:none; }") > 0);
/* M-107, the rest of it: every row of the seed says it is sample data, and
   the command page labels each sample row beside its own name — no sample
   figure sits on the page without its mark. */
const seedForSample = require("../irx-data.js").irxSeedState();
const seedSampleLists = ["units", "buyers", "suppliers", "carriers", "rfqs",
  "deals", "alerts", "tasks", "products", "channels", "regions", "log"];
ok("every row of the sample seed says it is sample data",
  seedSampleLists.every(function (list) {
    return Array.isArray(seedForSample[list]) && seedForSample[list].length > 0 &&
      seedForSample[list].every(function (one) { return one && one.sample === true; });
  }), seedSampleLists.filter(function (list) {
    return !(Array.isArray(seedForSample[list]) && seedForSample[list].length > 0 &&
      seedForSample[list].every(function (one) { return one && one.sample === true; }));
  }).join(","));
ok("a sample row is marked on the command page in both languages",
  commandPage.indexOf('sampleRow: "Sample"') > 0 &&
  commandPage.indexOf('sampleRow: "نمونه"') > 0 &&
  commandPage.indexOf("function sampleMark(row)") > 0 &&
  commandPage.indexOf("row && row.sample === true") > 0);
ok("every record list on the command page marks its sample rows",
  ["sampleMark(b)", "sampleMark(s)", "sampleMark(p)", "sampleMark(r)",
    "sampleMark(x)", "sampleMark(c)", "sampleMark(task)", "sampleMark(alert)",
    "sampleMark(region)"].every(function (mark) {
    return commandPage.indexOf(mark) > 0;
  }));

const dueStart = commandPage.indexOf("  function dueText(days) {");
const dueEnd = commandPage.indexOf("  function ageText(minutes) {", dueStart);
let dueTextTest = null;
if (dueStart >= 0 && dueEnd > dueStart) {
  try {
    dueTextTest = vm.runInNewContext(commandPage.slice(dueStart, dueEnd) + "\ndueText;", {
      t: function (key) { return key === "unknown" ? "Unknown" : "Due today"; },
      esc: function (value) { return String(value); },
      num: function (value) { return String(value); }
    });
  } catch (err) {}
}
ok("a missing RFQ due date is unknown, not due today",
  Boolean(dueTextTest) && dueTextTest(undefined).indexOf("Unknown") >= 0 &&
    dueTextTest(0).indexOf("Due today") >= 0);

const actionStart = commandPage.indexOf("  function actionRows(rows, fallback) {");
const actionEnd = commandPage.indexOf("  VIEWS.dashboard = function () {", actionStart);
let actionBucketsTest = null;
if (actionStart >= 0 && actionEnd > actionStart) {
  try {
    actionBucketsTest = vm.runInNewContext(commandPage.slice(actionStart, actionEnd) + "\nactionBuckets;", {
      pick: function (words) { return words.en; }
    });
  } catch (err) {}
}
const actionFixture = {
  rfqs: [
    { id: "RFQ-OPEN", buyer: "Buyer", product: "Pistachio", qty: "2 t", quotes: 0, dueInDays: 8 },
    { id: "RFQ-CLOSED", quotes: 0, stage: "closed", dueInDays: 1 },
    { id: "RFQ-INACTIVE", quotes: 0, status: "inactive", dueInDays: 1 },
    { id: "RFQ-CANCELLED", quotes: 0, stage: "cancelled", dueInDays: 1 },
    { id: "RFQ-UNKNOWN", buyer: "Unknown", dueInDays: 10 },
    { id: "RFQ-SOON", product: "Saffron", quotes: 2, dueInDays: 2 }
  ],
  tasks: [
    { id: "TASK-LATE", title: "late", status: "open", dueInDays: -2 },
    { id: "TASK-TODAY", title: "today", status: "open", dueInDays: 0 },
    { id: "TASK-FUTURE", title: "future", status: "open", dueInDays: 4 },
    { id: "TASK-SOON", title: "soon", status: "open", dueInDays: 2 },
    { id: "TASK-DONE", title: "done", status: "done", dueInDays: -1 },
    { id: "TASK-RFQ", title: "follow up RFQ-OPEN", status: "open", dueInDays: -1 }
  ],
  alerts: [
    { id: "AL-RFQ", ref: "RFQ-OPEN", done: false, en: "RFQ alert" },
    { id: "AL-OTHER", ref: "SUP-1", done: false, en: "other alert" },
    { id: "AL-DONE", ref: "SUP-2", done: true, en: "resolved" }
  ],
  buyers: []
};
const actionResult = actionBucketsTest ? actionBucketsTest(actionFixture) : null;
const actionIds = function (rows) { return (rows || []).map(function (row) { return row.id; }); };
ok("the closed, inactive and cancelled RFQ fixture creates no action",
  Boolean(actionResult) && !actionIds(actionResult.waiting).some(function (id) {
    return id === "RFQ-CLOSED" || id === "RFQ-INACTIVE" || id === "RFQ-CANCELLED";
  }));
ok("an RFQ with unknown quote data is not called unquoted",
  Boolean(actionResult) && actionIds(actionResult.waiting).indexOf("RFQ-UNKNOWN") === -1);
ok("overdue, due-today and due-soon tasks are separate fixture buckets",
  Boolean(actionResult) && actionIds(actionResult.late).join(",") === "TASK-LATE" &&
    actionIds(actionResult.dueToday).join(",") === "TASK-TODAY" &&
    actionIds(actionResult.dueSoonTasks).join(",") === "TASK-SOON");
ok("the RFQ fixture suppresses only alerts linked to an actionable RFQ",
  Boolean(actionResult) && actionIds(actionResult.alerts).join(",") === "AL-OTHER");
ok("the active RFQ and due-soon fixture are retained",
  Boolean(actionResult) && actionIds(actionResult.waiting).indexOf("RFQ-OPEN") >= 0 &&
    actionIds(actionResult.soon).indexOf("RFQ-SOON") >= 0);
ok("the alert badges use the shared Action Center bucket",
  commandPage.indexOf("var unread = actionBuckets(state.data).alerts.length;") > 0);
ok("Waiting on You is derived from the dashboard's current document and shared buckets",
  commandPage.indexOf("var d = state.data;") > 0 &&
  commandPage.indexOf("var actions = actionBuckets(d);") > 0 &&
  commandPage.indexOf("var todoItems = actions.summary.map") > 0);

/* The static hosts serve files, not code: a guard in server/index.js does nothing
   there. So the rule is written in the publishing configuration too, and this test
   reads it there. The repository is public, so a file is still readable on GitHub;
   the point is that the site's own address never serves it. */
const netlify = fs.readFileSync(nodePath.join(__dirname, "..", "netlify.toml"), "utf8");
[["/docs/*", "the reports"], ["/docs", "the reports' folder"], ["/tools/*", "the tools"],
  ["/.github/*", "the workflow"], ["/REPORT.md", "the project's report"],
  ["/README.md", "the readme"], ["/CREDITS.md", "the credits"]].forEach(function (pair) {
  const at = netlify.indexOf('from = "' + pair[0] + '"');
  const block = at === -1 ? "" : netlify.slice(at, at + 120);
  ok("the public site refuses " + pair[1], block.indexOf("status = 404") > 0, pair[0]);
});

/* The allowlist is the first layer, not the rules: the output is built from a
   list, so a file that is not named is never uploaded. These read the build and
   the two hosts to prove the list is the one being used. */
ok("the static host publishes only the allowlist", netlify.indexOf('publish = "_site"') > 0);
ok("the static host builds with the allowlist",
  netlify.indexOf('command = "node tools/publish-site.js"') > 0);
ok("every rule also holds over a file the host happens to have",
  (netlify.match(/force = true/g) || []).length >= 13, netlify.match(/force = true/g));
ok("the bare folder names are refused as well",
  netlify.indexOf('from = "/server"') > 0 && netlify.indexOf('from = "/tools"') > 0 &&
  netlify.indexOf('from = "/.github"') > 0);

/* The Pages job copies the site's own files one by one, so a folder that is not
   named there is not published: the reports cannot ride along by accident. */
const pages = fs.readFileSync(nodePath.join(__dirname, "..", ".github", "workflows", "pages.yml"), "utf8");
ok("the Pages job builds the allowlist", pages.indexOf("node tools/publish-site.js") > 0);
ok("the Pages job uploads the allowlist folder", pages.indexOf("path: _site") > 0);
ok("the Pages job copies no folder of its own", pages.indexOf("cp index.html") === -1);

/* The one allowlist: the build reads it from tools/site-files.js, and both hosts'
   own configuration is compared with the same module. A list typed twice is a list
   that can differ once, so the test reads the module, not a copy of it. */
const publishSite = fs.readFileSync(nodePath.join(__dirname, "..", "tools", "publish-site.js"), "utf8");
const siteFiles = require("./site-files.js");
ok("the static host publishes the one folder",
  netlify.indexOf('publish = "' + siteFiles.SITE_DIR + '"') > 0);
ok("the static host runs the one command",
  netlify.indexOf('command = "' + siteFiles.COMMAND + '"') > 0);
ok("the Pages job runs the one command", pages.indexOf(siteFiles.COMMAND) > 0);
ok("the Pages job uploads the one folder",
  pages.indexOf("path: " + siteFiles.SITE_DIR) > 0);
ok("the build reads the one allowlist",
  publishSite.indexOf('require("./site-files.js")') > 0);
ok("the build holds no second allowlist",
  publishSite.indexOf("const FORBIDDEN") === -1 && publishSite.indexOf("const FILES") === -1);
ok("the allowlist names the private folders",
  ["docs", "tools", "server", ".github"].every(function (folder) {
    return siteFiles.FORBIDDEN.indexOf(folder) !== -1;
  }), siteFiles.FORBIDDEN.join(","));
ok("the allowlist needs the pictures, the 3D library and the built pages",
  siteFiles.NEEDED.indexOf("images/hero-ship.jpg") >= 0 &&
  siteFiles.NEEDED.indexOf("vendor/three.min.js") >= 0 &&
  siteFiles.NEEDED.indexOf("products/index.html") >= 0);
ok("no allowed file is also forbidden",
  siteFiles.FILES.concat(siteFiles.FOLDERS).every(function (name) {
    return siteFiles.FORBIDDEN.indexOf(name.split("/")[0]) === -1;
  }));
ok("a document in the output fails the build",
  publishSite.indexOf("is a document in the output") > 0);
ok("the build starts from an empty folder",
  publishSite.indexOf("fs.rmSync(OUT, { recursive: true, force: true })") > 0);

/* Which environment a process says it is, and where it may connect. Proven with
   no connection: only the word and the target are read. Exactly two words are
   accepted, and any other value — a capital letter, a space, an empty string, a
   word such as dev, or nothing at all — is blocked: no pool, no backup, no seed
   and no write, so a wrong value can never fall back to the live database. */
const store = require("../server/store.js");
const keepMode = process.env.IRX_ENV;
const keepLive = process.env.DATABASE_URL;
const keepDev = process.env.DATABASE_URL_DEV;
process.env.DATABASE_URL = "postgresql://live-host.example/neondb";
process.env.DATABASE_URL_DEV = "postgresql://dev-host.example/neondb";

delete process.env.IRX_ENV;
ok("without the word the environment is blocked",
  store.environment().blocked && store.environment().mode === "invalid");
ok("a blocked environment opens no database", store.targetUrl() === "", store.targetUrl());

/* A live process that also carries a development string is contradictory, and
   that is read first: neither string may win, so the process is blocked and
   targets nothing. The development string is taken away below, because a live
   process reads the live string alone. */
process.env.IRX_ENV = "production";
ok("production with a development string is contradictory and blocked",
  store.environment().contradicted && store.environment().blocked &&
  store.targetUrl() === "", store.targetUrl());

delete process.env.DATABASE_URL_DEV;
ok("production is accepted as the live environment",
  store.environment().production && !store.environment().sandboxed &&
  !store.environment().blocked);
ok("production uses the live database",
  store.targetUrl().indexOf("live-host.example") >= 0, store.targetUrl());

/* The preview reads its own string, so it is put back for this rule: a preview
   that carries both strings targets only the development one. */
process.env.DATABASE_URL_DEV = "postgresql://dev-host.example/neondb";
process.env.IRX_ENV = "preview";
ok("preview is accepted as a sandbox", store.environment().sandboxed);
ok("a preview uses the development database",
  store.targetUrl().indexOf("dev-host.example") >= 0 &&
  store.targetUrl().indexOf("live-host.example") === -1, store.targetUrl());

delete process.env.DATABASE_URL_DEV;
ok("a preview without its own database uses nothing",
  store.targetUrl() === "", store.targetUrl());

process.env.DATABASE_URL_DEV = "postgresql://dev-host.example/neondb";
["Preview", " preview", "preview ", "PRODUCTION", "Production", "dev", "development",
  "productio", ""].forEach(function (value) {
  process.env.IRX_ENV = value;
  ok(JSON.stringify(value) + " is blocked and opens nothing",
    store.environment().blocked && store.targetUrl() === "", store.targetUrl());
});

process.env.IRX_ENV = "production";
delete process.env.DATABASE_URL;
/* The development string is taken away too, so this is the live process with no
   live string and nothing else: a contradictory host would be blocked for the
   other reason, and the rule below would prove nothing. */
delete process.env.DATABASE_URL_DEV;
ok("a live process without a live database stays empty, never on the dev one",
  store.targetUrl() === "", store.targetUrl());

/* The health counters: a change kept is counted, and a write that reached the
   database is counted apart from it, so the owner reads a number instead of
   trusting a sentence. Nothing is connected here: the shape and the two zeroes
   are what is read. */
const healthShape = store.snapshot();
ok("the health counters are numbers",
  typeof healthShape.writes === "number" && typeof healthShape.saves === "number");
ok("a process before start-up reports no write and no pool",
  healthShape.writes === 0 && healthShape.pool === false, String(healthShape.writes));
ok("the health counters are added where they are kept",
  fs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8")
    .indexOf("writes += 1") > 0 &&
  fs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8")
    .indexOf("saves += 1") > 0);

/* The lost update: every write carries the version it was made against, and a
   write made on a stale copy is refused by the database, not silently kept. The
   check is a text read of the store, since no database is opened here. */
const storeText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8");
ok("a write moves the stored version only from the value it read",
  storeText.indexOf("where key = 'version' and value = $1") > 0);

/* The version check and the row write are one transaction, in that order: the
   row lock on the version row is held from the check until the commit, so a
   second writer waits and then finds the version moved and is refused. Read
   from the order of the statements in the file, not from a database. */
const startTx = storeText.indexOf('await client.query("begin")');
const moveVersion = storeText.indexOf("update meta set value = $2 where key = 'version' and value = $1");
const writeRows = storeText.indexOf("await db.write(client, doc");
const endTx = storeText.indexOf('await client.query("commit")');
ok("the version check and the row write are one transaction, in that order",
  startTx > 0 && startTx < moveVersion && moveVersion < writeRows && writeRows < endTx,
  startTx + "," + moveVersion + "," + writeRows + "," + endTx);
const serverText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "index.js"), "utf8");
ok("server startup never invokes the migration runner",
  serverText.indexOf('require("../tools/migrate.js").run()') === -1);
const actionsText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "actions.js"), "utf8");
ok("the case opened by a request takes its step from the one step list",
  actionsText.indexOf('require("./request.js")') > 0 &&
  (actionsText.indexOf("requestEngine.create(") > 0 ||
    actionsText.indexOf("requestEngine.open(") > 0) &&
  actionsText.indexOf("step: 0") === -1);
ok("public RFQ duplicate checks use the one request engine",
  actionsText.indexOf("requestEngine.findDuplicate(") > 0 &&
  actionsText.indexOf("function duplicate(") === -1);

/* The one case engine, run here with no database: a numeric quantity and the words a
   buyer writes are both accepted, the request path and the internal path open the same
   case, the step and history come from the one list, a repeat opens no second case,
   and a request the engine refuses leaves no case at all. */
const caseRequest = require("../server/request.js");
const numericCase = caseRequest.create({ buyerId: "B", product: "pistachio", qty: 10,
  unit: "MT", currency: "USD" }, 7, 1000);
ok("a case opens with a numeric quantity",
  numericCase.ok === true && numericCase.record.qty === 10 &&
  numericCase.record.code === "IRX-REQ-000007" &&
  numericCase.record.step === 0 && numericCase.record.status === caseRequest.STEPS[0] &&
  numericCase.record.history[0].to === caseRequest.STEPS[0]);
const wordingCase = caseRequest.create({ buyer: "Website buyer", product: "bitumen",
  qty: "to be confirmed" }, 8, 1000);
ok("a case opens with the words a buyer wrote for the quantity",
  wordingCase.ok === true && wordingCase.record.qty === "to be confirmed" &&
  wordingCase.record.buyerId === "" && wordingCase.record.buyer === "Website buyer");
ok("a request without its product or quantity is refused",
  caseRequest.create({ buyerId: "B", product: "", qty: 10 }, 9, 1000).ok === false &&
  caseRequest.create({ buyerId: "B", product: "x", qty: "" }, 9, 1000).ok === false);
ok("a case without its number from the sequence is refused",
  caseRequest.create({ buyerId: "B", product: "x", qty: 1 }, 0, 1000).ok === false);
const twinCase = caseRequest.duplicate([numericCase.record],
  { buyerId: "B", product: "pistachio", qty: 10 }, 2000);
ok("the same request twice is the case already here, not a second one",
  Boolean(twinCase) && twinCase.id === numericCase.record.id);

/* The words a website buyer writes are compared as words, and a buyer with no account
   is matched by the name it gave: the same company asking again in the week is one
   request, and a different company asking for the same thing is a second one. */
ok("a written quantity is compared as words",
  Boolean(caseRequest.duplicate([wordingCase.record],
    { buyer: "Website buyer", product: "bitumen", qty: "to be confirmed" }, 2000)));
ok("a written quantity is never the same as a number",
  caseRequest.sameQty("to be confirmed", 500) === false &&
  caseRequest.sameQty(500, "500") === true);
ok("a buyer named without an account is matched by its name",
  Boolean(caseRequest.duplicate([{ buyer: "Nordhandel GmbH", product: "pistachio",
    qty: "500 kg", createdAt: 1000 }],
  { buyer: "nordhandel gmbh", product: "Pistachio", qty: "500 kg" }, 2000)));
ok("a different company asking for the same goods is a new request",
  caseRequest.duplicate([{ buyer: "Nordhandel GmbH", product: "pistachio",
    qty: "500 kg", createdAt: 1000 }],
  { buyer: "Gulf Foods LLC", product: "pistachio", qty: "500 kg" }, 2000) === null);
ok("an undated request is never matched as a repeat",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10 }],
    { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("a cancelled status is not the twin of a new request",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 1000,
    status: "cancelled" }], { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("a cancelled stage is not the twin of a new request",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 1000,
    stage: "cancelled" }], { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("a closed stage is not the twin of a new request",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 1000,
    stage: "closed" }], { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("an inactive status is not the twin of a new request",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 1000,
    status: "inactive" }], { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("a future-dated request is not a duplicate",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 3000 }],
    { buyer: "A", product: "p", qty: 10 }, 2000) === null);
ok("a request at the seven-day boundary is no longer a duplicate",
  caseRequest.duplicate([{ buyer: "A", product: "p", qty: 10, createdAt: 1000 }],
    { buyer: "A", product: "p", qty: 10 }, 1000 + 7 * 24 * 3600 * 1000) === null);
ok("a written quantity normalizes case and repeated whitespace",
  Boolean(caseRequest.duplicate([wordingCase.record],
    { buyer: "Website buyer", product: "bitumen", qty: "  TO   BE CONFIRMED " }, 2000)));
ok("the case opened from a request is the one the action path writes",
  actionsText.indexOf("ensureCase(doc, rfq)") > 0 &&
  actionsText.indexOf("the case for this request could not be opened") > 0);
ok("a stale writer is refused with a conflict, not a silent overwrite",
  storeText.indexOf("version conflict") > 0 && storeText.indexOf("err.conflict = true") > 0);

/* The row storage: a change writes each row it holds as an upsert on the row's
   own key, deletes only the rows it no longer holds, and never empties a table
   to write it again; each row carries the revision of the change that wrote it.
   Read from the code: the build has no database, so nothing here is a database
   test, and none is claimed as one. */
const dbText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "db.js"), "utf8");
ok("a change writes each row as an upsert", dbText.indexOf("on conflict (id) do update set") > 0);
ok("a change never empties a table to write it again",
  dbText.indexOf('client.query("delete from " + table);') === -1);
ok("only the rows a change no longer holds are deleted",
  dbText.indexOf('"delete from " + sqlTable + " where "') > 0);
ok("each row carries the revision of the change that wrote it",
  dbText.indexOf("rev = units.rev + 1") > 0 &&
  dbText.indexOf("add column if not exists rev") > 0);
ok("the ordered lists keep a stable id for every row",
  dbText.indexOf('"p" + pad(at)') > 0 && dbText.indexOf('"c" + pad(at)') > 0);

/* The id of a product and of a channel comes from the record, not from its
   place: the write and the read both carry it, the seed gives every record one,
   and a record saved before ids existed still gets the id of its place so it is
   never lost. */
ok("a product and a channel are written with the id they carry",
  dbText.indexOf("productId(product, p)") > 0 &&
  dbText.indexOf("channelId(channel, c)") > 0);
ok("a product and a channel are read back with their id",
  dbText.indexOf("products: products.rows.map") > 0 &&
  dbText.indexOf("id: row.id, fa: row.fa") > 0);
const seedText = fs.readFileSync(nodePath.join(__dirname, "..", "irx-data.js"), "utf8");
ok("every seeded product and channel carries an id",
  seedText.indexOf('channel.id = channel.id || "c"') > 0 &&
  seedText.indexOf('product.id = product.id || "p"') > 0);

/* A list is read inside its window and a row outside the window is kept:
   only a row the document no longer holds is deleted, so a read cap can never
   delete a record it did not show (D3-02). */
ok("a capped list is read inside its window and kept past it",
  dbText.indexOf("const WINDOW = { messages:") > 0 &&
  dbText.indexOf("never cuts at the read window") === -1 &&
  dbText.indexOf("where \" + KEY[table] + \" <> all($1::text[])") > 0);
ok("writes are queued one after another",
  storeText.indexOf("queue.then(") > 0);

/* A blocked environment opens no development connection either: even with a
   development string set, the backup module returns no pool, so nothing connects. */
const keepBlockedDev = process.env.DATABASE_URL_DEV;
process.env.DATABASE_URL_DEV = "postgresql://dev-host.example/neondb";
process.env.IRX_ENV = "dev";
ok("a blocked environment gives the backup module no development connection",
  backup.dev() === null, String(backup.dev()));
if (keepBlockedDev === undefined) delete process.env.DATABASE_URL_DEV;
else process.env.DATABASE_URL_DEV = keepBlockedDev;


if (keepMode === undefined) delete process.env.IRX_ENV;
else process.env.IRX_ENV = keepMode;
if (keepLive === undefined) delete process.env.DATABASE_URL;
else process.env.DATABASE_URL = keepLive;
if (keepDev === undefined) delete process.env.DATABASE_URL_DEV;
else process.env.DATABASE_URL_DEV = keepDev;

if (keepMode === undefined) delete process.env.IRX_ENV;
else process.env.IRX_ENV = keepMode;
if (keepLive === undefined) delete process.env.DATABASE_URL;
else process.env.DATABASE_URL = keepLive;
if (keepDev === undefined) delete process.env.DATABASE_URL_DEV;
else process.env.DATABASE_URL_DEV = keepDev;

/* ---- the trade core: the case, the offers, the reverse auction and the bids.
   These are the rules themselves, run in this process with no database: the
   tables are made by the migration, so what a database does with them is a
   separate test that has to run on a dev database. Nothing here is claimed as
   one. ---- */
(function () {
const actions = require("../server/actions.js");

function tradeDoc() {
  return {
    seq: {},
    /* Two buyers, and the buyer of this request is not the first row of the
       book: a round that took the first buyer row would link the wrong company
       (round 51). `BUY-AUCTION` is the buyer of RFQ-000001; `BUY-FIRST` sits
       in front of it and is the buyer of another company the deal never named. */
    buyers: [{ id: "BUY-FIRST", company: "First Buyer Co" },
      { id: "BUY-AUCTION", company: "Auction Buyer Co", ownerId: "USR-OWNER" }],
    rfqs: [{ id: "RFQ-000001", product: "pistachio", qty: "20",
      buyerId: "BUY-AUCTION", buyer: "Auction Buyer Co",
      dest: { fa: "Germany", en: "Germany" },
      incoterm: "CIF", deliveryPlace: "Hamburg warehouse", port: "Hamburg",
      destCountry: "DE" }],
    suppliers: [{ id: "SP-01", name: "A" }, { id: "SP-02", name: "B" }],
    requests: [], offers: [], auctions: [], bids: [], log: []
  };
}

const trade = tradeDoc();
const oneOffer = actions.applyAction(trade, { type: "offer-create", requestId: "RFQ-000001",
  supplierId: "SP-01", price: "1200", currency: "usd", qty: "20",
  incoterm: "CIF", readyDays: "14", transitDays: "21" });
ok("an offer opens the case its request hangs on", oneOffer.ok === true &&
  trade.requests.length === 1 && trade.offers.length === 1);
ok("the case is named after its request", trade.requests[0].id === "REQ-RFQ-000001");
ok("an offer is written to the audit trail", Array.isArray(oneOffer.audit) &&
  oneOffer.audit.length === 1 && oneOffer.audit[0].action === "offer.create");

const twoOffer = actions.applyAction(trade, { type: "offer-create", requestId: "RFQ-000001",
  supplierId: "SP-02", price: "1180", currency: "USD", qty: "20" });
ok("a second supplier joins the same case, not a second one",
  twoOffer.ok === true && trade.requests.length === 1 && trade.offers.length === 2);

const sameSupplier = actions.applyAction(trade, { type: "offer-create", requestId: "RFQ-000001",
  supplierId: "SP-01", price: "1", currency: "USD" });
ok("a supplier cannot hold two prices on one case", sameSupplier.ok === false);

const revised = actions.applyAction(trade, { type: "offer-revise", offerId: oneOffer.id,
  price: "1190" });
ok("a revision is a new version of the same offer", revised.ok === true &&
  revised.version === 2 && trade.offers.length === 2);
ok("a revision is written to the audit trail", Array.isArray(revised.audit) &&
  revised.audit[0].action === "offer.revise");

const auction = actions.applyAction(trade, { type: "auction-create",
  person: { id: "USR-OWNER", role: "owner" },
  rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
ok("an auction is created on the request, as a draft", auction.ok === true &&
  trade.auctions.length === 1 && trade.auctions[0].status === "draft");
ok("the auction takes the buyer of its own request, not the first buyer row of the book",
  auction.ok === true && trade.auctions[0].buyerId === "BUY-AUCTION" &&
  trade.auctions[0].buyerId !== "BUY-FIRST",
  String(auction.error || "") + " " + String(trade.auctions[0] && trade.auctions[0].buyerId));
const secondAuction = actions.applyAction(trade, { type: "auction-create",
  person: { id: "USR-OWNER", role: "owner" }, rfqId: "RFQ-000001" });
ok("a request keeps one auction", secondAuction.ok === false && trade.auctions.length === 1);

/* The invitation is the owner's and the acceptance is the supplier's: without an
   accepted supplier a round cannot open and no bid is taken. */
const invite = actions.applyAction(trade, { type: "auction-invite", auctionId: auction.id,
  supplierId: "SP-01" });
ok("the owner invites a supplier", invite.ok === true && trade.participants.length === 1 &&
  trade.participants[0].status === "invited");
const noAcceptance = actions.applyAction(trade, { type: "auction-open", auctionId: auction.id });
ok("a round does not open before a supplier accepts the rules", noAcceptance.ok === false &&
  trade.auctions[0].status === "draft");
actions.applyAction(trade, { type: "auction-invite", auctionId: auction.id, supplierId: "SP-02" });
const accept = actions.applyAction(trade, { type: "auction-accept", auctionId: auction.id,
  supplierId: "SP-01" });
ok("a supplier accepts the rules", accept.ok === true &&
  trade.participants.filter(function (one) { return one.status === "accepted"; }).length === 1);
const opened = actions.applyAction(trade, { type: "auction-open", auctionId: auction.id });
ok("the owner opens the round", opened.ok === true && trade.auctions[0].status === "running");

/* A bid is a version, never an overwrite: the price a supplier gave first is
   still there after the next one. */
const bidOne = actions.applyAction(trade, { type: "auction-bid", auctionId: auction.id,
  supplierId: "SP-01", price: "1150", requestKey: "K-1" });
ok("a bid is a row of its own, version 1", bidOne.ok === true && bidOne.version === 1 &&
  trade.bids.length === 1);
const repeated = actions.applyAction(trade, { type: "auction-bid", auctionId: auction.id,
  supplierId: "SP-01", price: "1140", requestKey: "K-1" });
ok("the same bid asked for twice is one bid", repeated.ok === true &&
  repeated.repeated === true && trade.bids.length === 1);
const bidTwo = actions.applyAction(trade, { type: "auction-bid", auctionId: auction.id,
  supplierId: "SP-01", price: "1130", requestKey: "K-2" });
ok("a later price is a new version, never an overwrite", bidTwo.ok === true &&
  bidTwo.version === 2 && trade.bids.length === 2 &&
  trade.bids.some(function (row) { return row.price === 1150; }));
ok("a bid is written to the audit trail", Array.isArray(bidOne.audit) &&
  bidOne.audit[0].action === "auction.bid" && bidOne.audit[0].requestKey === "K-1");
const notAccepted = actions.applyAction(trade, { type: "auction-bid", auctionId: auction.id,
  supplierId: "SP-02", price: "1100" });
ok("a supplier that has not accepted the rules cannot bid", notAccepted.ok === false);

/* The round closes: a bid that arrives after it is not taken. */
trade.auctions[0].closesAt = Date.now() - 1000;
const late = actions.applyAction(trade, { type: "auction-bid", auctionId: auction.id,
  supplierId: "SP-01", price: "1100", requestKey: "K-3" });
ok("a bid after the round closes is refused", late.ok === false && trade.bids.length === 2);
trade.auctions[0].closesAt = Date.now() + 60000;

/* The award is a person's act: a reason, a bid on this auction, and one award
   only - the chosen bid is never overwritten. */
const noReason = actions.applyAction(trade, { type: "auction-award", auctionId: auction.id,
  bidId: bidOne.id });
ok("an award without a reason is refused", noReason.ok === false &&
  trade.auctions[0].chosenBidId !== bidOne.id);
const strayBid = actions.applyAction(trade, { type: "auction-award", auctionId: auction.id,
  bidId: "BID-999999", reason: "a bid that is not here" });
ok("only a bid on this auction can be awarded", strayBid.ok === false);
const awarded = actions.applyAction(trade, { type: "auction-award", auctionId: auction.id,
  bidId: bidOne.id, reason: "best total cost and transit" });
ok("the owner awards with a reason", awarded.ok === true &&
  trade.auctions[0].chosenBidId === bidOne.id && trade.auctions[0].status === "awarded");
ok("the award is written to the audit trail", Array.isArray(awarded.audit) &&
  awarded.audit[0].action === "auction.award");
const againAward = actions.applyAction(trade, { type: "auction-award", auctionId: auction.id,
  bidId: bidTwo.id, reason: "a second choice" });
ok("the chosen bid is never overwritten", againAward.ok === false &&
  trade.auctions[0].chosenBidId === bidOne.id);

/* ---- the deal road: a deal is made from the case, and moved by the engine ----
   The twenty stages are shared/p1.js's, so this block names no stage the engine
   does not have, and every move is written to the audit trail. */
const noOffer = actions.applyAction(trade, { type: "deal-create",
  caseId: "REQ-RFQ-000001" });
ok("a deal is not made without the offer the owner chose",
  noOffer.ok === false && (trade.deals || []).length === 0);
ok("a deal is not made on an offer that is not here",
  actions.applyAction(trade, { type: "deal-create", caseId: "REQ-RFQ-000001",
    offerId: "OFF-999999" }).ok === false);
ok("a deal is not made from a case that is not here",
  actions.applyAction(trade, { type: "deal-create", caseId: "REQ-RFQ-000099",
    offerId: oneOffer.id }).ok === false);

const made = actions.applyAction(trade, { type: "deal-create",
  caseId: "REQ-RFQ-000001", offerId: oneOffer.id });
ok("a deal is made from the case on the offer the owner chose", made.ok === true &&
  (trade.deals || []).length === 1 && trade.deals[0].requestId === "REQ-RFQ-000001" &&
  trade.deals[0].offerId === oneOffer.id && trade.deals[0].stage === "offer_evaluation",
  made.error);
ok("the deal carries the buyer of its case and the delivery commitment of the chosen offer",
  trade.deals[0].ownerId === "USR-OWNER" && trade.deals[0].delivery &&
  trade.deals[0].delivery.incoterm === "CIF" &&
  trade.deals[0].delivery.deliveryPlace === "Hamburg warehouse" &&
  trade.deals[0].delivery.port === "Hamburg" &&
  trade.deals[0].delivery.destCountry === "DE" &&
  trade.deals[0].delivery.readyDays === 14 &&
  trade.deals[0].delivery.transitDays === 21,
  JSON.stringify(trade.deals[0].delivery));
ok("the deal is written to the audit trail with its case",
  Array.isArray(made.audit) && made.audit[0].action === "deal.create" &&
  made.audit[0].requestId === "REQ-RFQ-000001");
ok("the offer the deal was made on is marked, and the other is untouched",
  trade.offers.filter(function (one) { return one.id === oneOffer.id; })[0].status === "chosen" &&
  trade.offers.filter(function (one) { return one.id === twoOffer.id; })[0].status === "received");
ok("a case has one deal, not two",
  actions.applyAction(trade, { type: "deal-create", caseId: "REQ-RFQ-000001",
    offerId: twoOffer.id }).ok === false && trade.deals.length === 1);

const step1 = actions.applyAction(trade, { type: "deal-advance", id: made.id });
ok("the deal moves one stage forward", step1.ok === true &&
  step1.stage === "offer_submitted" && trade.deals[0].stage === "offer_submitted",
  step1.error);
ok("the move is written to the audit trail with both stages",
  Array.isArray(step1.audit) && step1.audit[0].action === "deal.advance" &&
  step1.audit[0].before.stage === "offer_evaluation" &&
  step1.audit[0].after.stage === "offer_submitted");
ok("the history of the move is sealed and intact",
  p1.verify(trade.deals[0]).ok === true, p1.verify(trade.deals[0]).why);

/* A record saved before the road existed still walks it, and a stage nobody
   knows is refused rather than guessed. */
trade.deals.push({ id: "DEAL-OLD-1", product: "x", stage: "contract", value: 1 });
const oldStep = actions.applyAction(trade, { type: "deal-advance", id: "DEAL-OLD-1" });
ok("a deal saved under an older name opens on its step",
  oldStep.ok === true && trade.deals[1].stage === "goods_preparation",
  oldStep.error + " " + trade.deals[1].stage);
trade.deals.push({ id: "DEAL-STRANGE-1", product: "y", stage: "sleeping", value: 0 });
ok("a stage the road does not have is refused, not rounded",
  actions.applyAction(trade, { type: "deal-advance", id: "DEAL-STRANGE-1" }).ok === false &&
  trade.deals[2].stage === "sleeping");

/* A deal that is lost keeps its reason, does not move afterwards, and a
   completed deal is not lost. */
ok("a lost deal needs its reason",
  actions.applyAction(trade, { type: "deal-lost", id: made.id }).ok === false &&
  !trade.deals[0].status);
const lostDeal2 = actions.applyAction(trade, { type: "deal-lost", id: made.id,
  reason: "the buyer went to another supplier" });
ok("the deal is lost with the reason it was lost for", lostDeal2.ok === true &&
  trade.deals[0].status === "lost" &&
  trade.deals[0].lostReason.indexOf("another supplier") >= 0);
ok("the lost deal keeps its stage and its reason is in the history",
  trade.deals[0].stage === "offer_submitted" &&
  trade.deals[0].history[0].to === "lost" &&
  p1.verify(trade.deals[0]).ok === true);
ok("a lost deal is written to the audit trail",
  Array.isArray(lostDeal2.audit) && lostDeal2.audit[0].action === "deal.lost");
ok("a lost deal does not move forward",
  actions.applyAction(trade, { type: "deal-advance", id: made.id }).ok === false);
ok("a lost deal is not lost twice",
  actions.applyAction(trade, { type: "deal-lost", id: made.id, reason: "again" }).ok === false);
trade.deals[1].stage = "completed";
ok("a completed deal is not lost afterwards",
  actions.applyAction(trade, { type: "deal-lost", id: "DEAL-OLD-1",
    reason: "too late" }).ok === false);

/* The trade tables are the migration's, not this file's: nothing is created at
   start-up, so the code and the migration cannot become two definitions of one
   table. The case, its offers, the auction, its bids and the audit trail are
   read only when they are all there. */
ok("the trade tables are made by the migration, not by the server",
  dbText.indexOf("create table if not exists requests") === -1 &&
  dbText.indexOf("to_regclass('public.' || name)") > 0);
ok("every trade row is an upsert on its own id, never a rewrite of the table",
  dbText.indexOf("on conflict (id) do update set code = excluded.code") > 0 &&
  dbText.indexOf("on conflict (id) do update set auction_id = excluded.auction_id") > 0);
ok("the audit rows are written in the change's own transaction",
  dbText.indexOf("insert into audit_event") > 0 &&
  dbText.indexOf('await client.query("commit")') > 0);
ok("a trade table is pruned only where the migration made it",
  dbText.indexOf("const prune = tradeReady ?") > 0);
ok("the audit trail can be read, and only read",
  typeof store.auditTrail === "function");
})();

/* ---- Round 58: the buyer of a case owns its deal, and the delivery
   commitment the buyer reads is the one the chosen offer and its case carry.
   A deal whose case and offer name no delivery term has no commitment (null),
   not an invented one. Rules only; the PostgreSQL and restart proof is in
   tools/stage-b-pg-test.js and tools/stage-b-pg-flow-test.js. ---- */
(function () {
  const actions = require("../server/actions.js");
  const doc = {
    seq: {}, buyers: [], rfqs: [],
    suppliers: [{ id: "SP-01", name: "A" }],
    requests: [
      { id: "REQ-BUYER-1", product: "Dates", qty: 2, ownerId: "USR-BUYER",
        buyer: "Buyer Co", incoterm: "CIF", deliveryPlace: "Hamburg warehouse",
        port: "Hamburg", destCountry: "DE", suppliers: [], offers: [], tasks: [],
        events: [], history: [], status: "offer_evaluation", step: 0 },
      { id: "REQ-BARE-1", product: "Dates", qty: 2, ownerId: "USR-BUYER",
        buyer: "Buyer Co", suppliers: [], offers: [], tasks: [], events: [],
        history: [], status: "offer_evaluation", step: 0 }
    ],
    offers: [], auctions: [], bids: [], participants: [], deals: [],
    tasks: [], alerts: [], messages: [], outbox: [], contacts: [], trash: [], log: []
  };
  const offer = actions.applyAction(doc, { type: "offer-create",
    caseId: "REQ-BUYER-1", side: "supplier", supplierId: "SP-01",
    price: "100", currency: "USD", incoterm: "CIF", readyDays: "14",
    transitDays: "21" });
  const deal = actions.applyAction(doc, { type: "deal-create",
    caseId: "REQ-BUYER-1", offerId: offer.id });
  ok("the deal of a buyer's case belongs to that buyer and keeps its delivery commitment",
    deal.ok === true && doc.deals.length === 1 &&
    doc.deals[0].ownerId === "USR-BUYER" && doc.deals[0].delivery &&
    doc.deals[0].delivery.incoterm === "CIF" &&
    doc.deals[0].delivery.deliveryPlace === "Hamburg warehouse" &&
    doc.deals[0].delivery.port === "Hamburg" &&
    doc.deals[0].delivery.destCountry === "DE" &&
    doc.deals[0].delivery.readyDays === 14 &&
    doc.deals[0].delivery.transitDays === 21, deal.error);
  const bareOffer = actions.applyAction(doc, { type: "offer-create",
    caseId: "REQ-BARE-1", side: "supplier", supplierId: "SP-01",
    price: "90", currency: "USD" });
  const bareDeal = actions.applyAction(doc, { type: "deal-create",
    caseId: "REQ-BARE-1", offerId: bareOffer.id });
  const bareRow = doc.deals.filter(function (one) {
    return one.id === bareDeal.id;
  })[0] || {};
  ok("a deal with no delivery term has no invented commitment",
    bareDeal.ok === true && bareRow.ownerId === "USR-BUYER" &&
    bareRow.delivery === null, JSON.stringify(bareRow.delivery));
})();

/* ---- Round 51: the buyer of a reverse auction is the buyer of its own deal,
   read from the chain the document holds — the case the request opened and the
   RFQ itself — and never the first buyer row of the book or a made-up word.
   Every refusal comes before anything is written, so no case and no auction is
   left behind. Rules only: no database, no restart, no PostgreSQL is claimed
   here; the database and restart proof is tools/stage-b-pg-flow-test.js. ---- */
(function () {
  const actions = require("../server/actions.js");

  function chainDoc() {
    return {
      seq: {},
      buyers: [
        { id: "BUY-FIRST", company: "First Buyer Co" },
        { id: "BUY-DEAL", company: "Deal Buyer Co", ownerId: "USR-OWNER" },
        { id: "BUY-WRONG", company: "Other Account Co", ownerId: "USR-OTHER" },
        { id: "BUY-SAMPLE", company: "Sample Buyer Co" }
      ],
      suppliers: [{ id: "SP-01", name: "A" }],
      rfqs: [{ id: "RFQ-000001", product: "pistachio", qty: "20",
        buyerId: "BUY-DEAL", buyer: "Deal Buyer Co",
        dest: { fa: "Germany", en: "Germany" } }],
      requests: [], offers: [], auctions: [], bids: [], participants: [],
      tasks: [], alerts: [], deals: [], messages: [], outbox: [], contacts: [],
      trash: [], log: []
    };
  }
  const owner = { id: "USR-OWNER", role: "owner" };
  const seller = { id: "USR-SELLER", role: "sales" };

  const doc = chainDoc();
  const made = actions.applyAction(doc, { type: "auction-create", person: owner,
    rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
  ok("round 51: the auction takes the buyer of its request's case, not the first buyer row of the book",
    made.ok === true && doc.auctions.length === 1 &&
    doc.auctions[0].buyerId === "BUY-DEAL" &&
    doc.auctions[0].buyerId !== "BUY-FIRST",
    String(made.error || "") + " " + String(doc.auctions[0] && doc.auctions[0].buyerId));
  ok("round 51: the case the auction opened carries that same buyer",
    doc.requests.length === 1 && doc.requests[0].id === "REQ-RFQ-000001" &&
    doc.requests[0].buyerId === "BUY-DEAL");
  ok("round 51: the audit line and the answer name the buyer of the chain",
    Array.isArray(made.audit) && made.audit[0].after.buyer === "BUY-DEAL" &&
    made.buyerId === "BUY-DEAL");

  const named = chainDoc();
  const wrongName = actions.applyAction(named, { type: "auction-create", person: owner,
    rfqId: "RFQ-000001", buyerId: "BUY-FIRST", currency: "USD", minutes: "60" });
  ok("round 51: a buyer named that is not the buyer of the request is refused and nothing is written",
    wrongName.ok === false &&
    String(wrongName.error || "").indexOf("buyer of this request") >= 0 &&
    named.auctions.length === 0 && named.requests.length === 0,
    String(wrongName.error || ""));

  const noBuyer = chainDoc();
  noBuyer.rfqs = [{ id: "RFQ-000002", product: "saffron", qty: "5" }];
  const none = actions.applyAction(noBuyer, { type: "auction-create", person: owner,
    rfqId: "RFQ-000002", currency: "USD", minutes: "60" });
  ok("round 51: a request with no buyer in its chain is refused and leaves no case or auction",
    none.ok === false && String(none.error || "").indexOf("no buyer") >= 0 &&
    noBuyer.auctions.length === 0 && noBuyer.requests.length === 0 &&
    noBuyer.log.length === 0,
    String(none.error || ""));

  const ghost = chainDoc();
  ghost.rfqs = [{ id: "RFQ-000003", product: "dates", qty: "10", buyerId: "BUY-GHOST" }];
  const gone = actions.applyAction(ghost, { type: "auction-create", person: owner,
    rfqId: "RFQ-000003", currency: "USD", minutes: "60" });
  ok("round 51: a buyer id that is not a buyer row is refused and leaves no case or auction",
    gone.ok === false && String(gone.error || "").indexOf("not a buyer row") >= 0 &&
    ghost.auctions.length === 0 && ghost.requests.length === 0,
    String(gone.error || ""));

  /* The case is the chain's first word: an open case names the buyer even when
     the RFQ row names another one, because on PostgreSQL the RFQ row keeps no
     buyer at all after a reload and only the case still says who the buyer is. */
  const caseFirst = chainDoc();
  caseFirst.buyers[0].ownerId = "USR-OWNER";
  caseFirst.requests = [{ id: "REQ-RFQ-000001", code: "IRX-REQ-000001",
    buyerId: "BUY-FIRST", product: "pistachio", qty: 20, status: "received",
    owner: "owner", ownerRole: "owner" }];
  const chainSaid = actions.applyAction(caseFirst, { type: "auction-create", person: owner,
    rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
  ok("round 51: an open case names the buyer of the auction before the RFQ row does",
    chainSaid.ok === true && caseFirst.auctions.length === 1 &&
    caseFirst.auctions[0].buyerId === "BUY-FIRST" && caseFirst.requests.length === 1,
    String(chainSaid.error || "") + " " + String(caseFirst.auctions[0] && caseFirst.auctions[0].buyerId));

  /* Ownership isolation: a scoped account reaches only the buyer its own account
     made; another account's buyer and a sample buyer with no owner are refused
     with nothing written. */
  const ownDoc = chainDoc();
  ownDoc.rfqs = [{ id: "RFQ-000001", product: "pistachio", qty: "20",
    buyerId: "BUY-OWN" }];
  ownDoc.buyers.push({ id: "BUY-OWN", company: "Own Buyer Co", ownerId: "USR-SELLER" });
  const ownSaid = actions.applyAction(ownDoc, { type: "auction-create", person: seller,
    rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
  ok("round 51: a sales account opens the round on the buyer its own account made",
    ownSaid.ok === true && ownDoc.auctions.length === 1 &&
    ownDoc.auctions[0].buyerId === "BUY-OWN", String(ownSaid.error || ""));

  const otherDoc = chainDoc();
  otherDoc.rfqs = [{ id: "RFQ-000001", product: "pistachio", qty: "20",
    buyerId: "BUY-WRONG" }];
  const otherSaid = actions.applyAction(otherDoc, { type: "auction-create", person: seller,
    rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
  ok("round 51: another account's buyer is refused to a sales account and leaves no case or auction",
    otherSaid.ok === false &&
    String(otherSaid.error || "").indexOf("another account") >= 0 &&
    otherDoc.auctions.length === 0 && otherDoc.requests.length === 0,
    String(otherSaid.error || ""));

  const sampleDoc = chainDoc();
  sampleDoc.rfqs = [{ id: "RFQ-000001", product: "pistachio", qty: "20",
    buyerId: "BUY-SAMPLE" }];
  const sampleSaid = actions.applyAction(sampleDoc, { type: "auction-create", person: seller,
    rfqId: "RFQ-000001", currency: "USD", minutes: "60" });
  ok("round 51: a buyer with no owner account is refused to a sales account and leaves no case or auction",
    sampleSaid.ok === false &&
    String(sampleSaid.error || "").indexOf("no owner account") >= 0 &&
    sampleDoc.auctions.length === 0 && sampleDoc.requests.length === 0,
    String(sampleSaid.error || ""));
})();

/* ---- Stage A: the buyer a case names, the trash item a restore puts back, the
   RFQ that opens its records together and the message with its outbox row and
   its audit line. These are the rules themselves, run on a document copy with
   no database and no channel: nothing is delivered, nothing is persisted, and no
   database or restart behaviour is claimed here. ---- */
(function () {
  const actions = require("../server/actions.js");
  const scope = require("../server/scope.js");

  function stageADoc() {
    return {
      seq: {},
      buyers: [{ id: "BUY-A", company: "A's buyer", ownerId: "USR-A" },
        { id: "BUY-B", company: "B's buyer", ownerId: "USR-B" },
        { id: "BUY-LEGACY", company: "Sample buyer" }],
      suppliers: [{ id: "SP-01", name: "A" }],
      rfqs: [], requests: [], offers: [], auctions: [], bids: [],
      participants: [], tasks: [], alerts: [], deals: [], messages: [],
      outbox: [], contacts: [], trash: [], log: []
    };
  }

  const boss = scope.person({ id: "USR-OWNER", role: "owner" });
  const sellerA = scope.person({ id: "USR-A", role: "sales" });
  const buyers = [{ id: "BUY-A", ownerId: "USR-A" }, { id: "BUY-B", ownerId: "USR-B" },
    { id: "BUY-LEGACY" }];

  /* buyerLink: the buyer a case names belongs to the account that names it. */
  ok("buyerLink: the owner links any existing buyer, the sample one included",
    scope.buyerLink(boss, buyers[0]).ok === true &&
    scope.buyerLink(boss, buyers[2]).ok === true);
  ok("buyerLink: a scoped account links only the buyer its own account made",
    scope.buyerLink(sellerA, buyers[0]).ok === true);
  ok("buyerLink: another account's buyer is refused",
    scope.buyerLink(sellerA, buyers[1]).ok === false);
  ok("buyerLink: a sample buyer with no owner is refused to a scoped account",
    scope.buyerLink(sellerA, buyers[2]).ok === false);
  ok("buyerLink: a missing buyer is refused",
    scope.buyerLink(boss, null).ok === false &&
    scope.buyerLink(sellerA, { id: "" }).ok === false &&
    scope.buyerLink(sellerA, { company: "no id" }).ok === false);
  ok("buyerLink: a caller with no account is refused a buyer",
    scope.buyerLink(scope.person({ role: "sales" }), buyers[0]).ok === false);

  /* request-create: the number from the sequence, the id from the server, and a
     buyer that exists and belongs to the account that names it. */
  const reqDoc = stageADoc();
  const reqOne = actions.applyAction(reqDoc, { type: "request-create",
    id: "REQ-FORGED-99", buyerId: "BUY-A", product: "Pistachio kernels",
    qty: 500, person: sellerA });
  ok("request-create: the case takes its number from the sequence and ignores the id it was given",
    reqOne.ok === true && reqOne.id === "REQ-000001" &&
    reqDoc.requests.length === 1 && reqDoc.requests[0].code === "IRX-REQ-000001" &&
    reqDoc.seq.req === 1,
    JSON.stringify([reqOne, reqDoc.seq, (reqDoc.requests[0] || {}).id]));
  const reqTwo = actions.applyAction(reqDoc, { type: "request-create",
    buyerId: "BUY-A", product: "Saffron", qty: 20, person: sellerA });
  ok("request-create: the counter moves once per case",
    reqTwo.ok === true && reqTwo.id === "REQ-000002" && reqDoc.seq.req === 2 &&
    reqDoc.requests.length === 2);
  const reqBefore = JSON.stringify(reqDoc);
  ok("request-create: a buyer that names no buyer row is refused and writes nothing",
    actions.applyAction(reqDoc, { type: "request-create", buyerId: "BUY-NONE",
      product: "Pistachio", qty: 1, person: sellerA }).ok === false &&
    JSON.stringify(reqDoc) === reqBefore);
  ok("request-create: a sample buyer with no owner is refused to a scoped account",
    actions.applyAction(reqDoc, { type: "request-create", buyerId: "BUY-LEGACY",
      product: "Pistachio", qty: 1, person: sellerA }).ok === false &&
    JSON.stringify(reqDoc) === reqBefore);
  ok("request-create: another account's buyer is refused",
    actions.applyAction(reqDoc, { type: "request-create", buyerId: "BUY-B",
      product: "Pistachio", qty: 1, person: sellerA }).ok === false &&
    JSON.stringify(reqDoc) === reqBefore);
  ok("request-create: a caller with no account is refused before the buyer is looked at",
    actions.applyAction(reqDoc, { type: "request-create", buyerId: "BUY-A",
      product: "Pistachio", qty: 1 }).ok === false &&
    JSON.stringify(reqDoc) === reqBefore);
  const reqOwnerLegacy = actions.applyAction(reqDoc, { type: "request-create",
    buyerId: "BUY-LEGACY", product: "Pistachio", qty: 1, person: boss });
  ok("request-create: the owner opens a case on a sample buyer",
    reqOwnerLegacy.ok === true && reqOwnerLegacy.id === "REQ-000003" &&
    reqDoc.seq.req === 3);

  /* contact-back: a trash item is restored only into the list it came from, in
     the action itself, so the owner and a scoped account get the same answer. */
  const trashDoc = stageADoc();
  trashDoc.contacts = [{ id: "C-1", name: "Own contact" }];
  trashDoc.messages = [{ id: "MSG-1", fa: "پیام", en: "message" }];
  trashDoc.trash = [
    { id: "TR-C", kind: "contact", at: 1, record: { id: "C-1", name: "Own contact" } },
    { id: "TR-M", kind: "message", at: 2, record: { id: "MSG-1", fa: "پیام", en: "message" } }
  ];
  const wrongBack = actions.applyAction(trashDoc, { type: "contact-back", id: "TR-M" });
  ok("contact-back refuses a trash item that is not a contact and leaves it in the trash",
    wrongBack.ok === false && trashDoc.trash.length === 2 &&
    trashDoc.contacts.length === 1 && trashDoc.messages.length === 1);
  const wrongMessage = actions.applyAction(trashDoc, { type: "message-back", id: "TR-C" });
  ok("message-back refuses a trash item that is not a message",
    wrongMessage.ok === false && trashDoc.trash.length === 2);
  const rightBack = actions.applyAction(trashDoc, { type: "contact-back", id: "TR-C" });
  ok("contact-back restores the contact with its own id and restores nothing else",
    rightBack.ok === true && trashDoc.trash.length === 1 &&
    trashDoc.contacts.some(function (one) { return one.id === "C-1"; }) &&
    trashDoc.messages.length === 1);

  /* contact-create and contact-edit: the whole card — company, country, city,
     the way to reach it, role, language, tags, status and note — its normal
     form, and the duplicate check on the email and the phone. */
  const cardDoc = stageADoc();
  cardDoc.seq = { contact: 1 };
  const sellerB = scope.person({ id: "USR-B", role: "sales" });
  const cardMade = actions.applyAction(cardDoc, { type: "contact-create",
    name: "  Card Contact ", title: "Buyer", channel: "telegram",
    company: "Card Co", country: "Germany", city: "Hamburg",
    email: "  Card.Contact@Example.com ", phone: "+98 912 555 0101",
    role: "Purchasing manager", language: "en", tags: "vip, buyer, vip",
    note: "A full contact card", person: sellerA });
  const cardRow = cardDoc.contacts[0] || {};
  cardRow.ownerId = "USR-A";
  ok("contact-create writes the whole card and keeps the email in its normal form",
    cardMade.ok === true && cardMade.id === "C-000002" &&
    cardRow.name === "Card Contact" && cardRow.title === "Buyer" &&
    cardRow.channel === "telegram" && cardRow.company === "Card Co" &&
    cardRow.country === "Germany" && cardRow.city === "Hamburg" &&
    cardRow.email === "card.contact@example.com" &&
    cardRow.phone === "+98 912 555 0101" && cardRow.role === "Purchasing manager" &&
    cardRow.language === "en" && cardRow.status === "active" &&
    cardRow.tags.join(",") === "vip,buyer" && cardRow.note === "A full contact card",
    JSON.stringify(cardRow));
  const cardCount = cardDoc.contacts.length;
  const dupEmail = actions.applyAction(cardDoc, { type: "contact-create",
    name: "Second", email: "CARD.CONTACT@example.com", person: sellerA });
  const dupPhone = actions.applyAction(cardDoc, { type: "contact-create",
    name: "Second", phone: "+989125550101", person: sellerA });
  const badEmail = actions.applyAction(cardDoc, { type: "contact-create",
    name: "Second", email: "not-an-email", person: sellerA });
  const badPhone = actions.applyAction(cardDoc, { type: "contact-create",
    name: "Second", phone: "123", person: sellerA });
  ok("a second contact with the same email or phone is a conflict and writes nothing",
    dupEmail.ok === false && dupEmail.conflict === true &&
    dupPhone.ok === false && dupPhone.conflict === true &&
    badEmail.ok === false && badPhone.ok === false &&
    cardDoc.contacts.length === cardCount, JSON.stringify([dupEmail, dupPhone]));
  const otherBook = actions.applyAction(cardDoc, { type: "contact-create",
    name: "B's contact", email: "b.contact@example.com", phone: "+98 912 555 0101",
    person: sellerB });
  const otherRow = cardDoc.contacts.filter(function (one) {
    return one.id === otherBook.id;
  })[0] || {};
  otherRow.ownerId = "USR-B";
  ok("another account may keep the same phone in its own book",
    otherBook.ok === true && cardDoc.contacts.length === cardCount + 1);
  const secondA = actions.applyAction(cardDoc, { type: "contact-create",
    name: "A second", email: "a.second@example.com", phone: "+98 912 555 0102",
    person: sellerA });
  const secondRow = cardDoc.contacts.filter(function (one) {
    return one.id === secondA.id;
  })[0] || {};
  secondRow.ownerId = "USR-A";
  const cardEdited = actions.applyAction(cardDoc, { type: "contact-edit",
    id: cardMade.id, company: "Card Co Ltd", tags: "vip, priority",
    note: "Edited card note", person: sellerA });
  ok("contact-edit changes the fields it names and keeps the rest of the card",
    cardEdited.ok === true && cardRow.name === "Card Contact" &&
    cardRow.title === "Buyer" && cardRow.channel === "telegram" &&
    cardRow.email === "card.contact@example.com" &&
    cardRow.phone === "+98 912 555 0101" && cardRow.company === "Card Co Ltd" &&
    cardRow.tags.join(",") === "vip,priority" && cardRow.note === "Edited card note");
  const editDupEmail = actions.applyAction(cardDoc, { type: "contact-edit",
    id: secondRow.id, email: "CARD.CONTACT@example.com", person: sellerA });
  const editDupPhone = actions.applyAction(cardDoc, { type: "contact-edit",
    id: secondRow.id, phone: "+989125550101", email: "", person: sellerA });
  const editOtherPhone = actions.applyAction(cardDoc, { type: "contact-edit",
    id: otherRow.id, phone: "+989125550101", email: "", person: sellerB });
  ok("an edit to another contact's email or phone in the same book is a conflict",
    editDupEmail.ok === false && editDupEmail.conflict === true &&
    editDupPhone.ok === false && editDupPhone.conflict === true &&
    secondRow.email === "a.second@example.com" &&
    secondRow.phone === "+98 912 555 0102", JSON.stringify([editDupEmail, editDupPhone]));
  ok("the same phone in another account's book is not a conflict on edit",
    editOtherPhone.ok === true && otherRow.phone === "+989125550101");
  ok("contact-edit refuses an unknown contact and an invalid email",
    actions.applyAction(cardDoc, { type: "contact-edit", id: "C-NONE",
      note: "x", person: sellerA }).ok === false &&
    actions.applyAction(cardDoc, { type: "contact-edit", id: cardMade.id,
      email: "not-an-email", person: sellerA }).ok === false &&
    cardRow.email === "card.contact@example.com");
  const dupList = actions.applyAction(cardDoc, { type: "records", list: "contacts",
    rows: [{ id: "C-1", name: "One", email: "same@example.com" },
      { id: "C-2", name: "Two", email: "SAME@example.com" }] });
  ok("a contacts list with the same email twice is refused as a conflict",
    dupList.ok === false && dupList.conflict === true);

  /* rfq-create: the site's one validated intake; every record it names is written
     into the draft or none of them is. */
  const rfqDoc = stageADoc();
  rfqDoc.seq = { rfq: 1, buy: 1, task: 1, alert: 1 };
  const rfqBefore = JSON.stringify(rfqDoc);
  ok("rfq-create: an RFQ without an email is refused and writes nothing",
    actions.applyAction(rfqDoc, { type: "rfq-create", product: "Pistachio kernels",
      qty: 500, company: "Gulf Foods", country: "Germany", person: boss }).ok === false &&
    JSON.stringify(rfqDoc) === rfqBefore);
  ok("rfq-create: a trade path that is not one of the four is refused and writes nothing",
    actions.applyAction(rfqDoc, { type: "rfq-create", product: "Pistachio kernels",
      qty: 500, company: "Gulf Foods", country: "Germany",
      email: "buyer@example.com", path: "teleport", person: boss }).ok === false &&
    JSON.stringify(rfqDoc) === rfqBefore);
  const rfqMade = actions.applyAction(rfqDoc, { type: "rfq-create",
    product: "Pistachio kernels", qty: 500, unit: "kg", company: "Gulf Foods",
    country: "Germany", email: "buyer@example.com", path: "export",
    person: boss, requestId: "stage-a-rfq-1" });
  ok("rfq-create writes the RFQ, its buyer, the case, the task and the alert together",
    rfqMade.ok === true && rfqMade.id === "RFQ-000002" &&
    rfqMade.caseId === "REQ-RFQ-000002" &&
    rfqDoc.rfqs.length === 1 && rfqDoc.rfqs[0].id === "RFQ-000002" &&
    rfqDoc.buyers.filter(function (one) { return one.id === "BUY-000002"; }).length === 1 &&
    rfqDoc.requests.length === 1 && rfqDoc.requests[0].id === "REQ-RFQ-000002" &&
    rfqDoc.requests[0].buyerId === "BUY-000002" &&
    rfqDoc.tasks.length === 1 && rfqDoc.alerts.length === 1 &&
    rfqDoc.alerts[0].ref === "RFQ-000002",
    JSON.stringify([rfqMade, rfqDoc.buyers.length, rfqDoc.requests.length,
      rfqDoc.tasks.length, rfqDoc.alerts.length]));
  ok("rfq-create writes its audit line in the same change, naming the account that asked",
    Array.isArray(rfqMade.audit) && rfqMade.audit.length === 1 &&
    rfqMade.audit[0].action === "rfq.create" &&
    rfqMade.audit[0].recordTable === "rfqs" &&
    rfqMade.audit[0].recordId === "RFQ-000002" &&
    rfqMade.audit[0].requestId === "REQ-RFQ-000002" &&
    rfqMade.audit[0].actor === "USR-OWNER" && rfqMade.audit[0].source === "action");
  ok("rfq-create keeps its own numbers from the sequence",
    rfqDoc.seq.rfq === 2 && rfqDoc.seq.buy === 2 && rfqDoc.seq.req === 1 &&
    rfqDoc.seq.task === 2 && rfqDoc.seq.alert === 2);
  const rfqAgain = actions.applyAction(rfqDoc, { type: "rfq-create",
    product: "Pistachio kernels", qty: 500, company: "Gulf Foods",
    country: "Germany", email: "buyer@example.com", path: "export", person: boss });
  ok("rfq-create: the same RFQ twice is one RFQ, case, buyer, task and alert",
    rfqAgain.ok === true && rfqAgain.id === "RFQ-000002" && rfqAgain.repeated === true &&
    rfqDoc.rfqs.length === 1 && rfqDoc.requests.length === 1 &&
    rfqDoc.buyers.filter(function (one) { return one.company === "Gulf Foods"; }).length === 1 &&
    rfqDoc.tasks.length === 1 && rfqDoc.alerts.length === 1 &&
    Array.isArray(rfqAgain.audit) && rfqAgain.audit[0].action === "rfq.duplicate");

  /* message-create: the message, its outbox row and its audit line are one change;
     nothing is delivered here - the row stays queued for a channel. */
  const msgDoc = stageADoc();
  const msgBefore = JSON.stringify(msgDoc);
  ok("message-create refuses a message with no text and writes nothing",
    actions.applyAction(msgDoc, { type: "message-create", fa: "", en: "" }).ok === false &&
    JSON.stringify(msgDoc) === msgBefore);
  ok("message-create refuses a suspicious message and writes nothing",
    actions.applyAction(msgDoc, { type: "message-create", fa: "سلاح",
      en: "a rifle" }).ok === false && JSON.stringify(msgDoc) === msgBefore);
  const msgMade = actions.applyAction(msgDoc, { type: "message-create",
    fa: "سلام", en: "hello", buyer: "Gulf Foods", to: "12345", channel: "internal",
    requestId: "stage-a-msg-1", person: sellerA });
  ok("message-create writes the message, the outbox row and the audit line together",
    msgMade.ok === true && msgDoc.messages.length === 1 &&
    msgDoc.messages[0].id === msgMade.id && msgDoc.messages[0].ownerId === "USR-A" &&
    msgDoc.outbox.length === 1 && msgDoc.outbox[0].messageId === msgMade.id &&
    msgDoc.outbox[0].channel === "internal" && msgDoc.outbox[0].status === "queued" &&
    msgDoc.outbox[0].attempts === 0 &&
    msgDoc.outbox[0].idempotencyKey === "REQ:stage-a-msg-1" &&
    msgMade.queued === true && msgMade.outbox === msgDoc.outbox[0].id,
    JSON.stringify([msgMade, msgDoc.outbox[0]]));
  ok("message-create writes its audit line in the same change, naming who wrote it",
    Array.isArray(msgMade.audit) && msgMade.audit.length === 1 &&
    msgMade.audit[0].action === "message.create" &&
    msgMade.audit[0].recordTable === "messages" &&
    msgMade.audit[0].recordId === msgMade.id &&
    msgMade.audit[0].actor === "USR-A" && msgMade.audit[0].role === "sales" &&
    msgMade.audit[0].source === "action");
  const msgNote = actions.applyAction(msgDoc, { type: "message-create",
    fa: "یادداشت", en: "a note", person: boss });
  ok("message-create: a message with nobody to deliver it to is a note with no outbox row",
    msgNote.ok === true && msgDoc.messages.length === 2 && msgDoc.outbox.length === 1);
  const msgInternal = actions.applyAction(msgDoc, { type: "message-create",
    fa: "درون‌سازمانی", en: "internal", to: "ops@example.com", person: boss,
    requestId: "stage-a-msg-2" });
  ok("message-create: a command that names no channel keeps its row for the internal one",
    msgInternal.ok === true && msgDoc.outbox.length === 2 &&
    msgDoc.outbox[0].channel === "internal" &&
    msgDoc.outbox[0].idempotencyKey === "REQ:stage-a-msg-2");
})();

/* ---- the second factor, the permission table and the outbox: the three rules a
   restart is allowed to test, because none of them needs a socket or a database.
   The TOTP numbers below are the RFC's own vectors (RFC 6238, appendix B, the SHA1
   rows), and the six-digit values are the last six of the eight the RFC prints:
   if this file's TOTP ever drifts from the standard, an authenticator app and the
   server stop agreeing and these three lines say so. ---- */
(function () {
  const mfa = require("../server/mfa.js");
  const matrix = require("../server/rbac.js");
  const outbox = require("../server/outbox.js");
  const readText = function (file) {
    return require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8");
  };

  /* RFC 6238's secret, as base32: the twenty bytes of "12345678901234567890". */
  const RFC = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

  ok("the second factor makes the code the RFC prints for 59 s",
    mfa.code(RFC, 59 * 1000) === "287082", mfa.code(RFC, 59 * 1000));
  ok("and for 1111111109 s", mfa.code(RFC, 1111111109 * 1000) === "081804",
    mfa.code(RFC, 1111111109 * 1000));
  ok("and for 20000000000 s", mfa.code(RFC, 20000000000 * 1000) === "353130",
    mfa.code(RFC, 20000000000 * 1000));

  mfa.forget();
  ok("a code the app shows is accepted", mfa.verify(RFC, "287082", 59 * 1000).ok === true);
  ok("the same code is not a second sign-in",
    mfa.verify(RFC, "287082", 59 * 1000).ok === false);
  mfa.forget();
  ok("one step of drift is accepted, so a slow clock still signs in",
    mfa.verify(RFC, mfa.code(RFC, 89 * 1000), 59 * 1000).ok === true);
  mfa.forget();
  ok("a wrong code is refused", mfa.verify(RFC, "000000", 59 * 1000).ok === false);
  ok("five digits are not a code", mfa.verify(RFC, "28708", 59 * 1000).ok === false);
  ok("a secret that is not base32 is not configured, not a weak code",
    mfa.verify("not-base32!!", "287082", 59 * 1000).configured === false);
  ok("a secret shorter than ten bytes is refused rather than used",
    mfa.verify("GEZDGNBV", mfa.code("GEZDGNBV", 59 * 1000), 59 * 1000).configured === false);
  const enrolled = mfa.enrol("test");
  ok("an enrolment secret is a secret an app accepts, and a URI to scan",
    mfa.code(enrolled.secret, Date.now()).length === 6 &&
    enrolled.uri.indexOf("otpauth://totp/") === 0 &&
    enrolled.uri.indexOf(enrolled.secret) > 0 && enrolled.secret.length === 32);

  /* The permission table: eight roles, one answer per question, and no right that
     is not a route. */
  const eight = ["owner", "manager", "trade", "sales", "supplier", "compliance",
    "finance", "auditor"];
  ok("the eight roles of the migration are the eight here",
    matrix.NAMES.length === 8 && eight.every(function (name) {
      return matrix.NAMES.indexOf(name) !== -1;
    }), matrix.NAMES.join(","));
  ok("the owner may do everything the server names",
    matrix.PERMISSIONS.every(function (right) { return matrix.allows("owner", right); }));
  ok("a right that is not in the table is refused to the owner too",
    matrix.allows("owner", "everything") === false);
  ok("the auditor reads the trail and cannot change a record",
    matrix.allows("auditor", "audit:read") === true &&
    matrix.allows("auditor", "records:write") === false);
  ok("the auditor does not open the owner's screens, which write as they load",
    matrix.allows("auditor", "page:owner") === false);
  ok("compliance reads the trail and cannot edit what it audits",
    matrix.allows("compliance", "audit:read") === true &&
    matrix.allows("compliance", "records:write") === false);
  ok("a supplier's role reads only its own offers, never the owner's records",
    matrix.rights("supplier").length === 4 &&
    matrix.allows("supplier", "records:own") &&
    matrix.allows("supplier", "records:all") === false &&
    matrix.allows("supplier", "records:write") === false);
  ok("a seller is given its own book, not every row of the company",
    matrix.allows("sales", "records:own") &&
    matrix.allows("sales", "records:all") === false);
  ok("the one who reads everything has records:all, and the others do not",
    matrix.allows("owner", "records:all") && matrix.allows("manager", "records:all") &&
    matrix.allows("auditor", "records:all") && matrix.allows("finance", "records:all"));
  ok("only the owner may replace a database's records or hand out an account",
    matrix.allows("owner", "restore:write") && !matrix.allows("manager", "restore:write") &&
    matrix.allows("owner", "account:write") && !matrix.allows("manager", "account:write"));
  ok("every right of every role is a permission the server knows",
    matrix.NAMES.every(function (role) {
      return matrix.rights(role).every(function (right) {
        return matrix.PERMISSIONS.indexOf(right) !== -1;
      });
    }));
  ok("a role that is not in the table has nothing", matrix.allows("guest", "state:read") === false &&
    matrix.rights("guest").length === 0);
  ok("each write route names the right it needs",
    matrix.permissionFor("POST", "/api/action") === "records:write" &&
    matrix.permissionFor("POST", "/api/restore") === "restore:write" &&
    matrix.permissionFor("POST", "/api/reset") === "reset:write" &&
    matrix.permissionFor("POST", "/api/message") === "message:write");
  ok("a route that is not in the table is answered by its own guard",
    matrix.permissionFor("POST", "/api/public/rfq") === "" &&
    matrix.permissionFor("GET", "/api/health") === "");
  /* The table is not decoration: every right in it is enforced by the server — as the
     gate of a real route, or by the one scope guard (a row's right, which is asked of
     the row and not of the route). A route cannot lose its right, and a right cannot
     become a word, without this failing. */
  const indexText = readText("server/index.js") + readText("server/scope.js");
  const ungated = matrix.ROUTES.filter(function (row) {
    return indexText.indexOf('refuses(req, res, "' + row[2] + '")') === -1;
  }).map(function (row) { return row[1]; }).filter(function (one) { return one; });
  ok("every right in the table is the gate of a real route", ungated.length === 0,
    ungated.join(", "));
  const unenforced = matrix.PERMISSIONS.filter(function (right) {
    return indexText.indexOf('"' + right + '"') === -1;
  });
  ok("every right in the table is enforced somewhere in the server: " +
    unenforced.join(","), unenforced.length === 0);

  /* ---- the record-level scope: which rows, and which change ---- */
  const scope = require("../server/scope.js");
  const supA = scope.person({ id: "USR-A", role: "supplier", supplierId: "SUP-1" });
  const supB = scope.person({ id: "USR-B", role: "supplier", supplierId: "SUP-2" });
  const ownerPerson = scope.person({ id: "USR-OWNER", role: "owner" });
  const salesPerson = scope.person({ id: "USR-S", role: "sales" });
  const offers = [
    { id: "OFF-1", supplierId: "SUP-1", price: 100 },
    { id: "OFF-2", supplierId: "SUP-2", price: 90 }
  ];
  ok("a supplier is given only the offers of its own supplier",
    scope.visible(supA, "offers", offers).rows.length === 1 &&
    scope.visible(supA, "offers", offers).rows[0].id === "OFF-1");
  ok("another supplier's offer is not in the answer at all",
    JSON.stringify(scope.visible(supA, "offers", offers)).indexOf("OFF-2") === -1);
  ok("the owner reads every row", scope.visible(ownerPerson, "offers", offers).rows.length === 2);
  /* P1: every list carries the account id a row belongs to (its owner index
     when the column is not there yet). A row with no owner stays the owner's
     alone, a scoped account reads only its own row, and a list the scope table
     does not know is refused with its name — never shown whole. */
  ok("a row with no owner is withheld from a scoped account, not shown whole",
    scope.visible(supA, "rfqs", [{ id: "RFQ-1" }]).ok === true &&
    scope.visible(supA, "rfqs", [{ id: "RFQ-1" }]).rows.length === 0 &&
    JSON.stringify(scope.visible(supA, "rfqs", [{ id: "RFQ-1" }])).indexOf("RFQ-1") === -1);
  ok("a seller reads an rfq only when it carries its own account",
    scope.visible(salesPerson, "rfqs", [{ id: "RFQ-1" }]).rows.length === 0 &&
    scope.visible(salesPerson, "rfqs", [{ id: "RFQ-1", ownerId: "USR-S" }]).rows.length === 1);
  ok("a list the scope table does not know is refused, not shown whole and not shown empty",
    scope.visible(supA, "not-a-list", [{ id: "x" }]).ok === false &&
    scope.visible(supA, "not-a-list", [{ id: "x" }]).list === "not-a-list");
  ok("a supplier not linked to a supplier is given no row",
    scope.visible(scope.person({ role: "supplier" }), "offers", offers).ok === false);

  /* The row a change makes carries its person: one stamp, so a new action cannot
     create a row nobody owns, and every list a change may touch has a field. */
  const stamped = { id: "MSG-1" };
  scope.stamp(supA, "messages", stamped);
  ok("an account-owned row is stamped with the stable account id", stamped.ownerId === "USR-A");
  const supplierStamped = { id: "OFF-NEW" };
  scope.stamp(supA, "offers", supplierStamped);
  ok("a supplier-owned row is stamped with the linked supplier id",
    supplierStamped.supplierId === "SUP-1");
  ok("a row that already has an owner keeps it", (function () {
    const row = { id: "X", ownerId: "USR-Z" };
    scope.stamp(supA, "messages", row);
    return row.ownerId === "USR-Z";
  })());
  ok("a row made with nobody signed in stays unscoped, and is read by no scoped role",
    (function () {
      const row = { id: "Y" };
      scope.stamp(scope.person({ role: "owner" }), "messages", row);
      return !row.ownerId &&
        scope.visible(supA, "messages", [row]).rows.length === 0;
    })());
  ok("every change the scope table allows is about a list that carries its owner",
    Object.keys(scope.CHANGES).every(function (type) {
      return Boolean(scope.OWNER[scope.CHANGES[type]]);
    }));

  const scopedDoc = scope.document(supA, {
    version: 3, seq: { offer: 2 }, units: [{ id: "u01" }], buyers: [{ id: "BUY-1" }],
    suppliers: [{ id: "SUP-1" }, { id: "SUP-2" }], rfqs: [{ id: "RFQ-1" }],
    requests: [{ id: "REQ-1" }], deals: [{ id: "DEAL-1" }], tasks: [{ id: "TASK-1" }],
    offers: offers, bids: [], participants: [], messages: [], contacts: []
  });
  ok("the document a supplier reads is its own offers and empty company lists",
    scopedDoc.ok === true && scopedDoc.data.offers.length === 1 &&
    Array.isArray(scopedDoc.data.buyers) && scopedDoc.data.buyers.length === 0 &&
    Array.isArray(scopedDoc.data.suppliers) && scopedDoc.data.suppliers.length === 0 &&
    Array.isArray(scopedDoc.data.rfqs) && scopedDoc.data.rfqs.length === 0 &&
    !("fixedCost" in scopedDoc.data) &&
    !("regions" in scopedDoc.data) &&
    scopedDoc.data.requests.length === 0 && scopedDoc.data.deals.length === 0);
  ok("a row of a formerly unscoped list stays hidden when it has no owner for this account",
    scope.visible(supA, "buyers", [{ id: "BUY-LEGACY" }, { id: "BUY-OWN", ownerId: "USR-A" }]).rows.length === 1 &&
    scope.visible(ownerPerson, "buyers", [{ id: "BUY-LEGACY" }]).rows.length === 1);
  ok("the owner's document is whole", (function () {
    const whole = scope.document(ownerPerson, { version: 1, offers: offers,
      buyers: [{ id: "B" }], deals: [{ id: "D" }] });
    return whole.ok === true && whole.data.offers.length === 2 &&
      whole.data.buyers.length === 1 && whole.withheld.length === 0;
  })());

  ok("a supplier may change its own offer when the row is present",
    scope.checkChange(supA, { type: "offer-revise", id: "OFF-1" },
      { offers: offers }).ok === true);
  ok("a supplier cannot change another supplier's offer",
    scope.checkChange(supA, { type: "offer-revise", id: "OFF-2" },
      { offers: offers }).ok === false);
  ok("a supplier may not make a change the scope table does not know",
    scope.checkChange(supA, { type: "unit-toggle", id: "u01" }, {}).ok === false);
  ok("a scoped role cannot replace a whole list or create a cross-party deal",
    scope.checkChange(salesPerson, { type: "records", list: "messages" }, {}).ok === false &&
    scope.checkChange(salesPerson, { type: "deal-create" }, {}).ok === false);
  ok("a seller may change only its own deal",
    scope.checkChange(salesPerson, { type: "deal-advance", id: "DEAL-OWN" },
      { deals: [{ id: "DEAL-OWN", ownerId: "USR-S" },
        { id: "DEAL-OTHER", ownerId: "USR-X" }] }).ok === true &&
    scope.checkChange(salesPerson, { type: "deal-advance", id: "DEAL-OTHER" },
      { deals: [{ id: "DEAL-OWN", ownerId: "USR-S" },
        { id: "DEAL-OTHER", ownerId: "USR-X" }] }).ok === false);
  ok("the owner may make every change", scope.checkChange(ownerPerson, {
    type: "deal-advance", id: "DEAL-1" }).ok === true);
  ok("every list of the scope table names the field it is scoped by, or null",
    scope.LISTS.every(function (list) {
      return Object.prototype.hasOwnProperty.call(scope.OWNER, list);
    }) && Object.keys(scope.OWNER).every(function (list) {
      return scope.LISTS.indexOf(list) !== -1;
    }));
  ok("every change the scope table allows is about a list it knows",
    Object.keys(scope.CHANGES).every(function (type) {
      return scope.LISTS.indexOf(scope.CHANGES[type]) !== -1;
    }));

  /* The outbox: one event one row, a wait that grows, a row that stops being tried,
     and a message that is sent once. */
  const box = {};
  const first = outbox.queue(box, { channel: "telegram", to: "100", body: "hello", at: 1000 });
  ok("a message is one row, queued", first.ok === true && (box.outbox || []).length === 1 &&
    box.outbox[0].status === "queued" && box.outbox[0].attempts === 0, first.error);
  ok("the same words to the same recipient are the same message, not a second row",
    outbox.queue(box, { channel: "telegram", to: "100", body: "hello", at: 2000 }).repeated === true &&
    box.outbox.length === 1);
  ok("a different recipient is a second row",
    outbox.queue(box, { channel: "telegram", to: "200", body: "hello", at: 2000 }).ok === true &&
    box.outbox.length === 2);
  ok("an empty message is not queued",
    outbox.queue(box, { channel: "telegram", to: "100", body: "  " }).ok === false);
  ok("a channel the server does not send on is kept as internal, not invented",
    outbox.queue(box, { channel: "smoke", to: "1", body: "signal" }).entry.channel === "internal");
  ok("a case that is not in the document is not named on the row",
    outbox.queue(box, { channel: "internal", body: "note", requestId: "REQ-NONE" })
      .entry.requestId === "");
  /* A message the owner really means to send twice carries its own key, so two
     identical texts are two deliveries rather than one the second sender waits for. */
  const keyed = {};
  outbox.queue(keyed, { channel: "telegram", to: "7", body: "same", key: "MSG:1" });
  outbox.queue(keyed, { channel: "telegram", to: "7", body: "same", key: "MSG:2" });
  ok("two messages with their own keys are two rows, even with the same words",
    keyed.outbox.length === 2, String(keyed.outbox.length));

  const rows = box.outbox;
  const byTo = function (to) {
    return rows.filter(function (row) { return row.to === to; })[0];
  };
  ok("everything queued is due at once",
    outbox.due(rows, 500, 50).length === rows.length, String(outbox.due(rows, 500, 50).length));

  const one = byTo("100");
  const refused = outbox.failed(one, 1000, "the channel said no");
  ok("a failed attempt is counted and waits",
    refused.ok === true && one.attempts === 1 && one.status === "retrying", one.status);
  ok("the reason it failed is kept word for word", one.lastError === "the channel said no");
  ok("a failed row is not tried again before its wait is over",
    outbox.due([one], 1001, 10).length === 0 &&
    outbox.due([one], 1000 + outbox.BACKOFF[0], 10).length === 1);
  for (let i = 0; i < outbox.MAX_TRIES - 1; i += 1) outbox.failed(one, 2000, "no");
  ok("after five attempts the row is dead, and no longer tried",
    one.attempts === outbox.MAX_TRIES && one.status === "dead" &&
    outbox.due([one], Date.now() + 365 * 24 * 3600 * 1000, 10).length === 0);

  const two = byTo("200");
  ok("a delivered message is sent, with the moment it was",
    outbox.sent(two, 5000).ok === true && two.status === "sent" && two.sentAt === 5000);
  ok("a message is sent once", outbox.sent(two, 6000).repeated === true);
  ok("a sent message cannot be failed afterwards", outbox.failed(two, 7000, "x").ok === false);
  ok("an unknown row is refused, not made up",
    outbox.sent(null).ok === false && outbox.failed(null, 1, "x").ok === false);
  const counted = outbox.stats(rows, 500);
  ok("the counts say what is waiting and what is done",
    counted.sent === 1 && counted.dead === 1 && counted.queued >= 1 && counted.rows === rows.length,
    JSON.stringify(counted));

  /* The outbox in the database: written in the change's own transaction, never
     pruned by a change, and the table the proposed migration defines. */
  ok("the outbox row is written in the same transaction as the change",
    dbText.indexOf("insert into outbox") > 0 &&
    dbText.indexOf('await client.query("commit")') > 0);
  ok("the outbox is not pruned by a change: a delivery record is not a list",
    dbText.indexOf("TABLES.concat(Object.keys(TRADE))") > 0 &&
    dbText.indexOf("outbox: { on:") === -1);
  ok("the outbox table is one the migration must have made",
    dbText.indexOf('"audit_event", "outbox"') > 0);
  ok("the database refuses the same message twice by its own key",
    readText("docs/migrations/001-row-storage.sql").indexOf("idempotency_key text not null unique") > 0);
})();

/* ---- the accounts: who may sign in, with what, and how a session ends ---- */
(async function () {
  const accounts = require("../server/accounts.js");
  const mfa = require("../server/mfa.js");
  accounts.forget();

  const problem = accounts.passwordProblem;
  ok("a short password is refused", problem("short", "a@b.co").length > 0);
  ok("one of the first passwords anybody tries is refused",
    problem("password", "a@b.co").length > 0);
  ok("a password with the address in it is refused",
    problem("behzad-12345", "behzad@irx.trade").length > 0);
  ok("a repeated character is not a password", problem("aaaaaaaaaaaa", "a@b.co").length > 0);
  ok("a long password without the address is accepted",
    problem("copper-kettle-9", "behzad@irx.trade") === "");

  const made = await accounts.create({ name: "Sara Ahmadi", email: " Sara@Example.com ",
    role: "manager" }, "owner");
  ok("the owner invites a person, with an invitation instead of a password",
    made.ok === true && String(made.token).length >= 32 &&
    made.account.email === "sara@example.com" && made.account.pending === true,
    made.error);
  ok("the invitation is nowhere in the record, only its hash",
    JSON.stringify(accounts.view(await accounts.find(made.account.id))).indexOf(made.token) === -1 &&
    JSON.stringify(await accounts.find(made.account.id)).indexOf(made.token) === -1);
  const asStored = await accounts.find(made.account.id);
  ok("the public view of an account carries no salt, no hash and no secret",
    ["salt", "hash", "mfaSecret", "invite"].every(function (key) {
      return !(key in accounts.view(asStored));
    }));
  ok("one account per address", (await accounts.create({ name: "Twin",
    email: "sara@example.com", role: "sales" })).duplicate === true);
  ok("a role outside the eight is refused", (await accounts.create({ name: "X",
    email: "x@example.com", role: "superuser" })).ok === false);
  ok("an invitation is not a sign-in yet", (await accounts.byEmail("sara@example.com")).active === false);
  ok("a wrong invitation is not known",
    (await accounts.accept({ token: "not-a-token", password: "copper-kettle-9" })).status === 404);
  ok("the invited person sets a password the rule accepts",
    (await accounts.accept({ token: made.token, password: "short" })).status === 400);

  /* A manager can hand out records and read the company, so a password alone is not
     enough: the first step answers with a secret, and the account stays unusable
     until a code from that secret arrives with it. */
  const step = await accounts.accept({ token: made.token, password: "copper-kettle-9" });
  ok("a role that needs a second factor gets a secret first, and no account yet",
    step.status === 428 && step.step === "mfa" && String(step.secret).length >= 10 &&
    String(step.uri).indexOf("otpauth://totp/") === 0, JSON.stringify(step).slice(0, 120));
  ok("the account is still not usable after the first step",
    (await accounts.byEmail("sara@example.com")).active === false);
  ok("a wrong code does not activate the account",
    (await accounts.accept({ token: made.token, password: "copper-kettle-9",
      mfaSecret: step.secret, code: "000000" })).status === 401);
  const done = await accounts.accept({ token: made.token, password: "copper-kettle-9",
    mfaSecret: step.secret, code: mfa.code(step.secret, Date.now()) });
  ok("the account is active once the authenticator is proved",
    done.ok === true && done.account.active === true && done.account.mfa === true &&
    done.account.pending === false, done.error);
  ok("the account's activation is on the audit trail",
    Array.isArray(done.audit) && done.audit[0].action === "account.activate");
  ok("an invitation is used once and is not a way in again",
    (await accounts.accept({ token: made.token, password: "copper-kettle-9" })).status === 404);

  /* Sign-in: the password, then the account's own code. */
  ok("a wrong password is refused before any code is asked for",
    (await accounts.signin({ email: "sara@example.com", password: "not-it-at-all" })).status === 401);
  const noCode = await accounts.signin({ email: "sara@example.com", password: "copper-kettle-9" });
  ok("the right password without a code is not a sign-in for a manager",
    noCode.ok === false && noCode.mfa === true, JSON.stringify(noCode).slice(0, 100));
  const wrong = await accounts.signin({ email: "sara@example.com",
    password: "copper-kettle-9", code: "000000" });
  ok("the right password with a wrong code is refused", wrong.ok === false);
  const sara = await accounts.signin({ email: "sara@example.com",
    password: "copper-kettle-9", code: mfa.code(step.secret, Date.now()) });
  ok("the account signs in with its own password and its own code",
    sara.ok === true && sara.role === "manager", sara.error);

  /* Ten wrong passwords lock the account whatever address they come from. */
  let locked = null;
  for (let i = 0; i < 10; i += 1) {
    locked = await accounts.signin({ email: "sara@example.com", password: "wrong-" + i });
  }
  ok("ten wrong passwords lock the account, so a botnet gains nothing",
    locked.status === 429 || (await accounts.byEmail("sara@example.com")).lockedUntil > Date.now(),
    String(locked.status));
  await accounts.find(made.account.id).then(function (one) {
    one.lockedUntil = 0;
    one.tries = 0;
    return accounts.setRole(one.id, "manager", "owner");
  });

  /* A role that cannot move money or records signs in with one factor. */
  const salesInvite = await accounts.create({ name: "Reza Karimi",
    email: "reza@example.com", role: "sales" }, "owner");
  const sales = await accounts.accept({ token: salesInvite.token,
    password: "cotton-market-7" });
  ok("a role that needs no second factor is active from the password alone",
    sales.ok === true && sales.account.active === true && sales.account.mfaRequired === false,
    sales.error);
  const reza = await accounts.signin({ email: "reza@example.com", password: "cotton-market-7" });
  ok("that account signs in with its password alone", reza.ok === true && reza.role === "sales",
    reza.error);

  /* The trade desk holds every row of the company and may replace it, so it needs
     the second factor as the manager does (round 50: the roadmap's A14). */
  const rbacRules = require("../server/rbac.js");
  ok("the trade role needs a second factor, and the sales, supplier and auditor roles do not",
    rbacRules.needsSecondFactor("trade") === true &&
    rbacRules.SECOND_FACTOR.indexOf("trade") >= 0 &&
    rbacRules.needsSecondFactor("sales") === false &&
    rbacRules.needsSecondFactor("supplier") === false &&
    rbacRules.needsSecondFactor("auditor") === false);
  ok("finance, compliance and the owner are on the second-factor list too",
    rbacRules.needsSecondFactor("finance") === true &&
    rbacRules.needsSecondFactor("compliance") === true &&
    rbacRules.needsSecondFactor("owner") === true);
  const tradeInvite = await accounts.create({ name: "Nima Rahimi",
    email: "nima@example.com", role: "trade" }, "owner");
  const tradeFirst = await accounts.accept({ token: tradeInvite.token,
    password: "cedar-market-7" });
  ok("a trade account is not active from the password alone: it gets a secret first",
    tradeFirst.status === 428 && tradeFirst.step === "mfa" &&
    String(tradeFirst.secret).length >= 10, JSON.stringify(tradeFirst).slice(0, 120));
  const tradeDone = await accounts.accept({ token: tradeInvite.token,
    password: "cedar-market-7", mfaSecret: tradeFirst.secret,
    code: mfa.code(tradeFirst.secret, Date.now()) });
  ok("the trade account is active once its authenticator is proved",
    tradeDone.ok === true && tradeDone.account.active === true &&
    tradeDone.account.mfa === true && tradeDone.account.mfaRequired === true,
    tradeDone.error);
  const nima = await accounts.signin({ email: "nima@example.com",
    password: "cedar-market-7", code: mfa.code(tradeFirst.secret, Date.now()) });
  ok("the trade account signs in with its password and its own code",
    nima.ok === true && nima.account && nima.account.role === "trade", nima.error);

  /* A role that needs a second factor cannot be handed to an account that has none. */
  ok("a role that needs a second factor is not given to an account without one",
    (await accounts.setRole(reza.account.id, "finance", "owner")).ok === false);

  /* Sessions: one is opened by a sign-in, and ending it ends the access at once. */
  const opened = await accounts.sessionStart({ uid: reza.account.id, role: "sales",
    address: "1.2.3.4" });
  ok("a sign-in opens a session record", accounts.live(opened.id) !== null &&
    accounts.sessionsOf(reza.account.id).length === 1);
  await accounts.sessionEnd(opened.id);
  ok("an ended session is not live any more", accounts.live(opened.id) === null);
  await accounts.sessionStart({ uid: reza.account.id, role: "sales", address: "1.2.3.4" });
  await accounts.revokeAll(reza.account.id);
  ok("ending every session of one account leaves none of them live",
    accounts.sessionsOf(reza.account.id).length === 0);

  /* Suspending stops the sign-in, and the last owner is never removed. */
  await accounts.setActive(reza.account.id, false, "owner");
  ok("a suspended account cannot sign in",
    (await accounts.signin({ email: "reza@example.com", password: "cotton-market-7" })).status === 403);
  /* The owner is a record like everybody else, seeded once from the key cards: the
     test sets the two values a key card would hold and checks the one record. */
  process.env.OWNER_PASSWORD = "owner-long-password-9";
  process.env.OWNER_EMAIL = "owner@irx.trade";
  process.env.OWNER_MFA_SECRET = "";
  await accounts.seedOwner();
  const owner = await accounts.byEmail(process.env.OWNER_EMAIL);
  ok("the owner is an account like everybody else, with the owner role",
    owner !== null && owner.role === "owner" && owner.active === true &&
    String(owner.hash).length === 128);
  ok("seeding the owner twice writes nothing",
    (await accounts.seedOwner()).created === false);
  ok("the last owner is never removed", (await accounts.remove(owner.id, "owner")).ok === false);
  accounts.forget();
})();

/* ---- a code is remembered per scope: one process, many accounts ---- */
(function () {
  const mfa = require("../server/mfa.js");
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const at = 59 * 1000;
  mfa.forget("acc:one");
  mfa.forget("acc:two");
  ok("two accounts can use the same code in the same thirty seconds",
    mfa.verify(secret, "287082", at, "acc:one").ok === true &&
    mfa.verify(secret, "287082", at, "acc:two").ok === true);
  ok("and the same account cannot use it twice",
    mfa.verify(secret, "287082", at, "acc:one").ok === false);
  ok("a code whose step the database already holds is refused, as after a restart",
    mfa.verify(secret, "287082", at, "acc:restart", 1).ok === false &&
    mfa.verify(secret, "287082", at, "acc:restart", 0).ok === true,
    "the stored step 1 refuses the code of step 1; with no stored step it is accepted");
})();

/* ---- the money of a deal: currencies, rates, the cost file and the three prices ----
   Every rule runs without a database and without a clock: the moment is passed in. */
(async function () {
  const money = require("../server/costing.js");
  const costs = require("../server/costs.js");
  const rbac = require("../server/rbac.js");
  const documentRules = require("../server/documents.js");
  costs.forget();
  documentRules.forget();

  /* A number is an integer of its currency's own minor unit, never a float. */
  ok("an amount is kept in the currency's own minor unit",
    money.parse("1,234.5", 2).minor === 123450n &&
    money.show(123450n, 2) === "1234.50" &&
    money.parse("1200", 0).minor === 1200n && money.show(1200n, 0) === "1200");
  ok("a third decimal on a two-decimal currency is refused, not rounded away",
    money.parse("1.005", 2).ok === false);
  ok("three decimals of a dinar are a real amount", money.parse("1.234", 3).minor === 1234n);
  ok("an amount is written back as it was read",
    money.show(money.parse("-12.30", 2).minor, 2) === "-12.30");

  /* One division, rounded once, by one rule. */
  ok("a division rounds half away from zero",
    money.divRound(5n, 2n) === 3n && money.divRound(-5n, 2n) === -3n &&
    money.divRound(1n, 3n) === 0n && money.divRound(2n, 3n) === 1n);

  /* A currency a caller brings joins the list; a bad one is refused. */
  ok("a currency is three letters and 0 to 4 decimals",
    money.register("XTS", 2).currency.exponent === 2 &&
    money.register("XT", 2).ok === false && money.register("XTS", 7).ok === false);
  ok("an unknown currency is refused rather than guessed",
    money.convert(1, "XZZ", "USD", [], 1).ok === false);

  const rates = [
    { id: "R1", from: "EUR", to: "USD", rate: "1.08", kind: "market", source: "a bank", at: 1, expires: 0 },
    { id: "R2", from: "TRY", to: "EUR", rate: "0.028", kind: "bank", source: "a bank", at: 1, expires: 0 },
    { id: "R3", from: "USD", to: "IRR", rate: "600000", kind: "manual", source: "the owner", at: 1, expires: 100 }
  ];
  ok("the same currency converts by one",
    money.convert(100, "USD", "USD", rates, 1).minor === 10000n);
  ok("a direct rate is used with its own record",
    money.convert(100, "EUR", "USD", rates, 1).minor === 10800n &&
    money.convert(100, "EUR", "USD", rates, 1).path.length === 1);
  ok("a conversion without a direct rate goes through one middle currency, and says so",
    money.convert(100, "TRY", "USD", rates, 1).minor === 302n &&
    money.convert(100, "TRY", "USD", rates, 1).path.length === 2);
  ok("an expired rate is not a price",
    money.convert(100, "USD", "IRR", rates, 200).ok === false);
  ok("a rate recorded after the moment is not used before it",
    money.convert(100, "EUR", "USD", rates, 0).ok === false);
  ok("a rate as text is read with ten decimals at most",
    money.rateValue("1.0000000001").ok === true && money.rateValue("1.00000000001").ok === false);

  /* The line's own arithmetic: one basis per line, and a basis nobody knows is
     refused instead of costing zero. */
  const goodsFile = { dealId: "DEAL-000001", baseCurrency: "USD",
    goods: { qty: "500", unit: "kg", price: "1200", currency: "USD" },
    offer: { incoterm: "CIF" }, lines: [] };
  const ctx = { file: goodsFile, rates: rates, at: 1 };
  ok("a fixed line is its amount", money.lineCost({ amount: "150", currency: "USD",
    basis: "fixed" }, ctx).minor === 15000n);
  ok("a per-unit line is the amount times the quantity",
    money.lineCost({ amount: "0.5", currency: "USD", basis: "per_unit", quantity: "500" },
      ctx).minor === 25000n);
  ok("a per-day line is the amount times the days",
    money.lineCost({ amount: "120", currency: "USD", basis: "per_day", quantity: "3" },
      ctx).minor === 36000n);
  ok("a percentage is taken from the goods' own value",
    money.lineCost({ amount: "10", currency: "USD", basis: "percent",
      percentOf: "goods" }, ctx).minor === 12000n);
  ok("a percentage of a line that is not here is refused",
    money.lineCost({ amount: "10", currency: "USD", basis: "percent",
      percentOf: "line:CL-9" }, ctx).ok === false);
  ok("a basis nobody knows is refused",
    money.lineCost({ amount: "1", currency: "USD", basis: "per_miracle" }, ctx).ok === false);

  /* A cost that the delivery term in the price already covers is not added twice. */
  const coveredByCif = money.covered(goodsFile);
  ok("a CIF price already covers the freight and the insurance",
    Boolean(coveredByCif.freight) && Boolean(coveredByCif.insurance) &&
    !coveredByCif.customs);
  const withFreight = Object.assign({}, goodsFile, { lines: [
    { id: "CL-F", category: "freight", description: "sea freight", amount: "800",
      currency: "USD", basis: "fixed", status: "verified" },
    { id: "CL-C", category: "customs", description: "clearing", amount: "200",
      currency: "USD", basis: "fixed", status: "verified" }
  ] });
  const sumCif = money.totals(withFreight, { rates: rates, at: 1 });
  ok("a freight line inside a CIF price is shown, and not added again",
    sumCif.ok === true && sumCif.included.length === 1 &&
    sumCif.verified.value === "1400.00", sumCif.verified && sumCif.verified.value);
  ok("the same file on FOB is the freight as a cost of its own", (function () {
    const fob = Object.assign({}, withFreight, { offer: { incoterm: "FOB" } });
    return money.totals(fob, { rates: rates, at: 1 }).verified.value === "2200.00";
  })());

  /* A total of a missing part has no number at all. */
  const thin = Object.assign({}, goodsFile, { lines: [
    { id: "CL-1", category: "freight", description: "sea freight", amount: "800",
      currency: "EUR", basis: "fixed", status: "estimated" },
    { id: "CL-2", category: "customs", description: "clearing", currency: "USD",
      basis: "fixed", status: "verified" }
  ] });
  const thinSum = money.totals(thin, { rates: rates, at: 1 });
  ok("a line that cannot be computed leaves the total without a number",
    thinSum.estimated.complete === false && thinSum.unknown.length === 1 &&
    thinSum.unknown[0].id === "CL-2");
  const expiredSum = money.totals(thin, { rates: rates, at: 200 });
  ok("an expired rate leaves the total without a number",
    expiredSum.unknown.length >= 1 && expiredSum.verified.complete === false);

  /* The three states: estimated, verified, and the final offer. */
  const mixed = Object.assign({}, goodsFile, { offer: { incoterm: "FOB" }, lines: [
    { id: "CL-A", category: "freight", description: "sea freight", amount: "800",
      currency: "USD", basis: "fixed", status: "verified" },
    { id: "CL-B", category: "agent", description: "the agent's fee", amount: "100",
      currency: "USD", basis: "fixed", status: "estimated" }
  ] });
  const mixedSum = money.totals(mixed, { rates: rates, at: 1 });
  ok("the estimated total holds both and the verified total only the verified",
    mixedSum.estimated.value === "2100.00" && mixedSum.verified.value === "2000.00",
    mixedSum.estimated.value + " / " + mixedSum.verified.value);
  ok("the cost of one unit of the goods is named", mixedSum.perUnit.value === "4.00" &&
    mixedSum.perUnit.unit === "kg", mixedSum.perUnit && mixedSum.perUnit.value);

  const early = money.finalOffer(mixed, { currency: "USD", incoterm: "CIF",
    validUntil: "2026-12-31", price: "2500" }, { rates: rates, at: 1 });
  ok("a final offer is not made on an estimated line", early.ok === false &&
    early.estimated.indexOf("CL-B") >= 0);
  const allVerified = Object.assign({}, mixed, { lines: mixed.lines.map(function (one) {
    return Object.assign({}, one, { status: "verified" });
  }) });
  const made = money.finalOffer(allVerified, { currency: "USD", incoterm: "CIF",
    validUntil: "2026-12-31", price: "2500" }, { rates: rates, at: 1 });
  ok("the final offer is made from verified lines, with its version and its validity",
    made.ok === true && made.offer.version === 1 && made.offer.incoterm === "CIF" &&
    made.offer.validUntil === "2026-12-31");
  ok("a CIF offer does not add the freight beside the price a second time",
    made.ok === true && made.offer.build === "1300.00" &&
    made.offer.margin === "1200.00");
  ok("the same lines on FOB are the freight as a cost of its own", (function () {
    const fob = money.finalOffer(allVerified, { currency: "USD", incoterm: "FOB",
      validUntil: "2026-12-31", price: "2500" }, { rates: rates, at: 1 });
    return fob.ok === true && fob.offer.cost === "2100.00";
  })());
  ok("a price below the verified cost and the commission is refused",
    money.finalOffer(allVerified, { currency: "USD", incoterm: "CIF",
      validUntil: "2026-12-31", price: "100" }, { rates: rates, at: 1 }).ok === false);
  ok("an offer in a currency with no recorded rate is refused, not converted",
    money.finalOffer(allVerified, { currency: "EUR", incoterm: "CIF",
      validUntil: "2026-12-31" }, { rates: rates, at: 1 }).ok === false);

  /* A scenario is a question: it changes no official total. */
  const question = money.scenario(allVerified, [{ lineId: "CL-A",
    patch: { amount: "900" } }], { rates: rates, at: 1 });
  ok("a scenario is computed beside the official total, with its difference",
    question.ok === true && question.official.verified.value === "2100.00" &&
    question.changed.verified.value === "2200.00" &&
    question.difference === "100.00" && question.direction === "more");
  ok("a scenario about a line that is not here is refused",
    money.scenario(allVerified, [{ lineId: "CL-Z", patch: {} }], { rates: rates, at: 1 }).ok === false);

  /* A periodic cost is allocated so the shares add up to the whole exactly. */
  const shares = money.allocate({ currency: "USD", amount: "100" },
    [{ id: "a", weight: 1 }, { id: "b", weight: 1 }, { id: "c", weight: 1 }]);
  ok("a periodic cost is allocated exactly, not by rounding each share",
    shares.ok === true && shares.check === true &&
    shares.shares.map(function (one) { return one.value; }).join(",") === "33.34,33.33,33.33",
    shares.shares && shares.shares.map(function (one) { return one.value; }).join(","));

  /* A rate that expired, or one that moved further than a fifth, is a warning. */
  const warned = money.rateWarnings(rates.concat([
    { id: "R4", from: "USD", to: "IRR", rate: "900000", kind: "manual", source: "x", at: 2 }
  ]), 200);
  ok("an expired rate and a rate that jumped are both named",
    warned.some(function (one) { return one.kind === "expired"; }) &&
    warned.some(function (one) { return one.kind === "unusual"; }));

  /* ---- the cost file of a deal: the acts, their order and their permission ---- */
  const deal = { id: "DEAL-000005", product: "Pistachio kernels", value: 96000,
    buyerCompany: "Warsaw Nuts", supplierName: "Rafsanjan Pistachio Union" };
  const owner = { role: "owner", margin: true };
  const trade = { role: "trade", margin: false };
  const finance = { role: "finance", margin: true };
  const sales = { role: "sales", margin: false };
  const auditor = { role: "auditor", margin: true };

  ok("a role without the right may not read a cost file",
    (await costs.read({ deal: deal, viewer: sales })).permission === "cost:read");
  const opened = await costs.open({ deal: deal, viewer: owner, baseCurrency: "USD",
    by: "owner" });
  ok("the cost file of a deal is opened once, with its goods and its base currency",
    opened.ok === true && opened.file.dealId === "DEAL-000005" &&
    opened.file.goods.price === "96000" && opened.file.baseCurrency === "USD");
  const again = await costs.open({ deal: deal, viewer: owner, by: "owner" });
  ok("a second open is the file already here", again.existed === true &&
    again.file.id === opened.file.id);

  const add = await costs.addLine({ deal: deal, viewer: trade, by: "Sara (trade)",
    line: { category: "freight", description: "sea freight Bandar Abbas → Hamburg",
      provider: "A forwarder", country: "DE", basis: "fixed", amount: "1850",
      currency: "USD" } });
  ok("a cost line is written with its arithmetic checked",
    add.ok === true && add.line.status === "estimated" &&
    add.line.cost.value === "1850.00", add.error);
  ok("a line that is already in the file is refused",
    (await costs.addLine({ deal: deal, viewer: trade, by: "Sara (trade)",
      line: { category: "freight", description: "sea freight Bandar Abbas → Hamburg",
        provider: "A forwarder", country: "DE", basis: "fixed", amount: "1850",
        currency: "USD" } })).duplicate === true);
  ok("the commission is not a cost line",
    (await costs.addLine({ deal: deal, viewer: owner, by: "owner",
      line: { category: "commission", amount: "2", currency: "USD", basis: "fixed" } })).ok === false);

  /* The one who wrote a line is not the one who verifies it, and a verified cost
     needs its document — a real document of this deal in the Document Center. */
  const freightDoc = await documentRules.create({ title: "Freight invoice", kind: "invoice",
    dealId: deal.id, fileName: "freight-invoice.pdf", mime: "application/pdf",
    data: Buffer.from("freight invoice").toString("base64"),
    who: { role: "owner", id: "USR-OWNER" } });
  const freightDocId = (freightDoc.document && freightDoc.document.id) || "";
  ok("a verified cost needs its document or its source",
    (await costs.verifyLine({ deal: deal, viewer: finance, by: "Reza (finance)",
      lineId: add.line.id })).ok === false);
  ok("a fabricated document id verifies no cost line",
    (await costs.verifyLine({ deal: deal, viewer: finance, by: "Reza (finance)",
      lineId: add.line.id, documentId: "DOC-NOT-REAL" })).ok === false);
  ok("the line's own author does not verify it",
    (await costs.verifyLine({ deal: deal, viewer: owner, by: "Sara (trade)",
      lineId: add.line.id, documentId: freightDocId })).ok === false);
  const verified = await costs.verifyLine({ deal: deal, viewer: finance,
    by: "Reza (finance)", lineId: add.line.id, documentId: freightDocId,
    source: "the forwarder's offer" });
  ok("another person verifies the line against its document",
    verified.ok === true && verified.line.status === "verified" &&
    verified.line.documentId === freightDocId, verified.error);
  ok("a line already verified is not verified twice",
    (await costs.verifyLine({ deal: deal, viewer: finance, by: "Reza (finance)",
      lineId: add.line.id, documentId: freightDocId })).duplicate === true);

  /* The commission is the owner's own line, and it is kept apart. */
  ok("the commission is not set by a role that may only write costs",
    (await costs.commission({ deal: deal, viewer: trade, by: "Sara (trade)",
      mode: "percent", value: "2" })).permission === "cost:write");
  const commission = await costs.commission({ deal: deal, viewer: owner, by: "owner",
    mode: "percent", value: "2" });
  ok("the owner sets the commission as its own line",
    commission.ok === true && commission.line.category === "commission" &&
    commission.line.status === "verified", commission.error);
  const commissionTotals = (await costs.read({ deal: deal, viewer: owner, rates: rates,
    at: 1 })).totals;
  ok("the commission is a line of the totals, apart from the provider's costs",
    commissionTotals.commission.value === "1920.00" &&
    commissionTotals.verified.value === "99770.00",
    commissionTotals.commission.value + " / " + commissionTotals.verified.value);

  /* The final offer: one version more every time, and an earlier one stays. */
  const first = await costs.finalPrice({ deal: deal, viewer: owner, by: "owner",
    currency: "USD", incoterm: "CIF", validUntil: "2026-12-31", price: "100000" });
  ok("the final offer is made with its version, currency and validity",
    first.ok === true && first.offer.version === 1 && first.offer.currency === "USD" &&
    first.offer.validUntil === "2026-12-31", first.error);
  ok("the final offer counts the commission once, apart from the cost",
    first.ok === true && first.offer.cost === "97850.00" &&
    first.offer.commission === "1920.00" && first.offer.build === "99770.00" &&
    first.offer.margin === "230.00",
    [first.offer && first.offer.cost, first.offer && first.offer.commission,
      first.offer && first.offer.build, first.offer && first.offer.margin].join(" / "));
  const second = await costs.finalPrice({ deal: deal, viewer: owner, by: "owner",
    currency: "USD", incoterm: "CIF", validUntil: "2027-01-31", price: "101000" });
  const afterSecond = await costs.read({ deal: deal, viewer: owner, rates: rates, at: 1 });
  ok("a second final offer is a second version, and the first is still here",
    second.ok === true && second.offer.version === 2 &&
    afterSecond.file.versions.length === 2 &&
    afterSecond.file.versions[1].version === 1,
    second.error + " " + (afterSecond.file && afterSecond.file.versions.length));
  ok("a role without the right may not make the final offer",
    (await costs.finalPrice({ deal: deal, viewer: trade, by: "Sara (trade)",
      currency: "USD", incoterm: "CIF", validUntil: "2027-01-31", price: "100000" }))
      .permission === "cost:final");

  /* The margin is computed here, and only a role that may see it receives it. */
  const forOwner = await costs.read({ deal: deal, viewer: owner, rates: rates, at: 1 });
  const forTrade = await costs.read({ deal: deal, viewer: trade, rates: rates, at: 1 });
  ok("the owner reads the margin of the deal",
    forOwner.ok === true && forOwner.margin && forOwner.margin.known === true,
    String(forOwner.ok) + " / " + (forOwner.margin === undefined ? "no margin key"
      : forOwner.margin === null ? "margin null" : "margin " + String(forOwner.margin.known)) +
      " / " + (forOwner.file ? "file" : "no file"));
  ok("a role without the margin right is given no margin at all",
    forTrade.ok === true && forTrade.margin === null);
  ok("the auditor reads it, because reconciling is the audit",
    (await costs.read({ deal: deal, viewer: auditor, rates: rates, at: 1 })).margin !== null);

  /* A scenario writes nothing: the official total is the same afterwards. */
  const probe = await costs.read({ deal: deal, viewer: owner, rates: rates, at: 1 });
  ok("the deal's file is still here after the final offers",
    probe.ok === true && Boolean(probe.file),
    String(probe.ok) + " / " + (probe.file ? "file" : "no file") + " / " + String(probe.storage));
  const before = ((await costs.read({ deal: deal, viewer: owner, rates: rates,
    at: 1 })).file || { version: 0 }).version;
  const question2 = await costs.scenario({ deal: deal, viewer: owner,
    changes: [{ lineId: add.line.id, patch: { amount: "2000" } }], rates: rates, at: 1 });
  const after = ((await costs.read({ deal: deal, viewer: owner, rates: rates,
    at: 1 })).file || { version: 0 }).version;
  ok("a scenario changes no official number and no version",
    question2.ok === true && before === after && before > 0, before + " → " + after);

  /* A rejected line is kept, and it is not in the total. */
  const rejected = await costs.moveLine({ deal: deal, viewer: finance, by: "Reza (finance)",
    lineId: add.line.id, status: "rejected", reason: "the invoice does not match" });
  ok("a line is rejected with its reason and stays in the file",
    rejected.ok === true && rejected.line.status === "rejected" &&
    rejected.line.history[0].reason.indexOf("invoice") >= 0);
  ok("a rejected line needs its reason",
    (await costs.moveLine({ deal: deal, viewer: finance, by: "Reza (finance)",
      lineId: add.line.id, status: "rejected", reason: "" })).ok === false);

  /* The permission table itself: the rights this file checks are in one place. */
  ok("the cost rights are in the one permission table",
    ["cost:read", "cost:write", "cost:verify", "cost:final", "margin:read",
      "rate:read", "rate:write"].every(function (name) {
      return rbac.PERMISSIONS.indexOf(name) !== -1;
    }));
  ok("a seller is not given the cost of a deal",
    !rbac.allows("sales", "cost:read") && rbac.allows("finance", "cost:verify") &&
    !rbac.allows("trade", "margin:read") && rbac.allows("auditor", "margin:read"));
  costs.forget();
})();

/* The person a row belongs to (the proposed 005), written by the one file that
   writes the rows: only where the migration has made the column, in the same
   transaction as the row, and read back with it. The build has no database, so this
   is a check on the code and is not claimed as a database test. */
(function () {
  const dbText = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "db.js"), "utf8");
  ok("the owner column is written only where the migration made it; the meta payload is written always",
    dbText.indexOf("async function writeOwner(") > 0 &&
    dbText.indexOf("if (!ownerReady || OWNER_TABLES.indexOf(table) === -1) return;") > 0 &&
    dbText.indexOf("irx:own:") > 0);
  ok("each of the five scoped lists writes it with its row",
    ['writeOwner(client, "messages"', 'writeOwner(client, "contacts"',
      'writeOwner(client, "tasks"', 'writeOwner(client, "requests"',
      'writeOwner(client, "deals"'].every(function (call) {
      return dbText.indexOf(call) > 0;
    }));
  /* An offer has no `owner_id` column: the buyer-side offer's account is kept in
     the payload alone, with the same row, and read back with the offer — without
     it a restarted server shows the account no offer of its own (D2-18). */
  ok("a buyer-side offer writes and reads its owner in the payload, with no column",
    dbText.indexOf('writeOwner(client, "offers"') > 0 &&
    dbText.indexOf('owners["offers:"') > 0);
  ok("the column's presence is read once at start-up, and the column is not created here",
    dbText.indexOf("ownerReady = OWNER_TABLES.every(") > 0 &&
    dbText.indexOf("column_name = 'owner_id'") > 0 &&
    dbText.indexOf("add column if not exists owner_id") === -1);
  ok("the person is read back with every row, from the column or the meta payload",
    ['owners["deals:"', 'owners["tasks:"', 'owners["messages:"', 'owners["contacts:"',
      'owners["offers:"'].every(function (one) { return dbText.indexOf(one) > 0; }));
})();

/* ---- the independent representatives: the one road of a status, the one owner
   of a customer, and the owner's own commission ---- */
(async function () {
  const reps = require("../server/reps.js");
  reps.forget();
  const owner = { role: "owner", id: "USR-OWNER" };
  const manager = { role: "manager", id: "USR-M" };
  const seller = { role: "sales", id: "USR-S" };
  const supplier = { role: "supplier", id: "USR-SUP" };

  const made = await reps.create({ role: "owner", name: "Karim Haddad",
    email: "karim@example.com", country: "ae", region: "Gulf",
    languages: ["ar", "en"] }, "owner");
  ok("the owner creates a representative, registered and with its country",
    made.ok === true && made.representative.status === "registered" &&
    made.representative.country === "AE", made.error);
  ok("the representative is on the audit trail", Array.isArray(made.audit) &&
    made.audit[0].action === "rep.create");
  ok("one representative per address", (await reps.create({ role: "owner",
    name: "Twin", email: "karim@example.com", country: "AE" },
    "owner")).duplicate === true);
  ok("a country that is not two letters is refused", (await reps.create({
    role: "owner", name: "X", email: "x@example.com", country: "UAE" },
    "owner")).ok === false);
  ok("a manager does not create a representative, only the owner's act",
    (await reps.create({ role: "sales", name: "Y", email: "y@example.com",
      country: "TR" }, "sales")).permission === "rep:write");

  const id = made.representative.id;
  /* The status walks the one road, and a suspension keeps its reason. */
  ok("a representative is not taken straight to active",
    (await reps.move({ role: "owner", id: id, status: "active" }, "owner")).ok === false);
  await reps.move({ role: "owner", id: id, status: "under_review" }, "owner");
  const approved = await reps.move({ role: "owner", id: id, status: "approved" }, "owner");
  ok("registered → under review → approved", approved.ok === true &&
    approved.representative.status === "approved");
  ok("a suspension needs its reason",
    (await reps.move({ role: "owner", id: id, status: "inactive" }, "owner")).ok === false);
  const active = await reps.move({ role: "owner", id: id, status: "active" }, "owner");
  ok("an approved representative becomes active", active.ok === true &&
    active.representative.status === "active");
  ok("a status nobody knows is refused",
    (await reps.move({ role: "owner", id: id, status: "sleeping" }, "owner")).ok === false);

  /* A customer belongs to one representative, and a record is given only to one
     that is active. */
  const assigned = await reps.assign({ role: "manager", id: id, kind: "customer",
    recordId: "BUY-000001", title: "Nordhandel" }, "manager");
  ok("an active representative is given a customer", assigned.ok === true &&
    assigned.representative.customers === 1, assigned.error);
  ok("the same customer again is refused, not counted twice",
    (await reps.assign({ role: "owner", id: id, kind: "customer",
      recordId: "BUY-000001" }, "owner")).duplicate === true);
  const other = await reps.create({ role: "owner", name: "Laila Nasser",
    email: "laila@example.com", country: "TR", region: "Anatolia" }, "owner");
  ok("a customer of one representative is not given to another",
    (await reps.assign({ role: "owner", id: other.representative.id, kind: "customer",
      recordId: "BUY-000001" }, "owner")).duplicate === true);
  ok("a record that is not a customer or a mission is the owner's act",
    (await reps.assign({ role: "owner", id: id, kind: "deal",
      recordId: "DEAL-1" }, "owner")).ok === false);
  ok("a registered representative is given nothing",
    (await reps.assign({ role: "owner", id: other.representative.id, kind: "mission",
      recordId: "MS-1" }, "owner")).ok === false);
  ok("taking a record away needs its reason",
    (await reps.unassign({ role: "owner", id: id, kind: "customer",
      recordId: "BUY-000001", reason: "" }, "owner")).ok === false);
  const away = await reps.unassign({ role: "owner", id: id, kind: "customer",
    recordId: "BUY-000001", reason: "the customer moved to Türkiye" }, "owner");
  ok("a record is taken away with its reason and stays in the history",
    away.ok === true && away.representative.customers === 0 &&
    away.representative.history.some(function (one) {
      return String(one.note).indexOf("moved to") >= 0;
    }));

  /* The commission is the owner's own term. */
  ok("a manager does not set the commission, even with the network's rights",
    (await reps.commission({ role: "manager", id: id, mode: "percent", value: "5",
      currency: "USD" }, "manager")).permission === "rep:write");
  const paid = await reps.commission({ role: "owner", id: id, mode: "percent",
    value: "5", currency: "USD" }, "owner");
  ok("the owner sets the commission", paid.ok === true &&
    paid.representative.commission.mode === "percent" &&
    paid.representative.commission.value === 5);

  /* A representative reads its own record and no other. */
  const ownRecord = await reps.list(Object.assign({}, seller, { repId: id }));
  ok("a representative reads one record, its own", ownRecord.ok === true &&
    ownRecord.representatives.length === 1 &&
    ownRecord.representatives[0].id === id, JSON.stringify(ownRecord).slice(0, 140));
  const otherRecord = await reps.list(Object.assign({}, seller,
    { repId: other.representative.id }));
  ok("another representative's record is not in its answer",
    otherRecord.representatives.length === 1 &&
    otherRecord.representatives[0].id !== id);
  ok("the owner reads every representative",
    (await reps.list(owner)).representatives.length === 2);
  ok("a supplier is not given the network",
    (await reps.list(supplier)).permission === "rep:read");
  ok("an account that is not linked to a representative has no record",
    (await reps.list(seller)).permission === "records:own");
  ok("another representative's performance is not yours to read",
    (await reps.performance({ role: "sales", id: id, repId: other.representative.id,
      action: "performance" })).permission === "records:own");
  reps.forget();
})();

/* ---- the service requests: the request, its approval, the one send and the answers ---- */
(async function () {
  let marker = "create";
  try {
  const services = require("../server/services.js");
  services.forget();
  const owner = { role: "owner", id: "USR-OWNER", accountName: "owner" };
  const manager = { role: "manager", id: "USR-M", accountName: "manager" };
  const rep = { role: "sales", id: "USR-R", repId: "REP-1", accountName: "rep" };
  const other = { role: "sales", id: "USR-R2", repId: "REP-2", accountName: "rep2" };
  const supplier = { role: "supplier", id: "USR-SUP" };

  const made = await services.create({ role: "owner", kind: "freight_sea",
    title: "Sea freight to Hamburg", requestId: "REQ-RFQ-000001", repId: "REP-1",
    origin: "Bandar Abbas", destination: "Hamburg", quantity: "20", unit: "t",
    incoterm: "CIF", deadline: "2026-03-01", currency: "USD", channel: "email",
    providers: ["A forwarder"] }, owner);
  ok("a service request is opened as a draft, linked to its case and its representative",
    made.ok === true && made.request.status === "draft" &&
    made.request.requestId === "REQ-RFQ-000001" && made.request.repId === "REP-1",
    made.error);
  ok("the opening is on the audit trail", Array.isArray(made.audit) &&
    made.audit[0].action === "service.create" && made.audit[0].requestId === "REQ-RFQ-000001");
  const id = made.request.id;
  const step = async function (status, who, extra) {
    marker = "step " + status;
    return services.step(Object.assign({ id: id, status: status, note: "for the test" },
      extra || {}), who);
  };
  ok("a service that is not in the list is refused",
    (await services.create({ role: "owner", kind: "rocket", title: "X",
      destination: "Mars", currency: "USD" }, owner)).ok === false);
  ok("a case that is not a REQ- is refused",
    (await services.create({ role: "owner", kind: "customs", title: "Clearing",
      requestId: "RFQ-1", destination: "DE", currency: "USD" }, owner)).ok === false);
  ok("a request that is not sent for approval is not approved",
    (await services.step(Object.assign({ id: id, status: "approved" }), owner)).ok === false);

  const pending = await step("pending_approval", rep);
  ok("the message is composed for the approval, with what the provider needs",
    pending.ok === true && String(pending.request.message).indexOf("Hamburg") >= 0 &&
    String(pending.request.message).indexOf("Bandar Abbas") >= 0 &&
    pending.request.message.indexOf("buyer") === -1);
  ok("the one who opened it does not approve it",
    (await step("approved", { role: "owner", id: "USR-OWNER" })).ok === false);
  ok("a role that may not approve is refused",
    (await step("approved", rep)).permission === "service:approve");
  const approved = await step("approved", manager);
  ok("another person approves it, and the approval carries its name and moment",
    approved.ok === true && approved.request.status === "approved" &&
    approved.request.approvedBy === "manager" && approved.request.approvedAt > 0);
  ok("a request that is not approved is not sent",
    (await services.step(Object.assign({ id: id, status: "sent" }), owner)).ok === false);
  /* A send with no channel is not queued: the store's sender is the only one that
     can, and without it nothing is queued. */
  ok("a request is not queued without a sender",
    (await step("queued", owner)).ok === false);
  const queued = await services.step({ id: id, status: "queued" }, owner,
    function (record) { return { id: "OUT-1", ok: true, channel: record.channel }; });
  ok("an approved request is queued once, with the row of its message",
    queued.ok === true && queued.request.status === "queued" &&
    queued.request.outboxId === "OUT-1", queued.error);
  const sent = await step("sent", owner);
  ok("a queued request becomes sent only with its queued message",
    sent.ok === true && sent.request.sentAt > 0);
  ok("an answer without its price is refused",
    (await step("answered", owner, { provider: "A forwarder" })).ok === false);
  const answered = await step("answered", owner, { provider: "A forwarder", price: "1850",
    currency: "USD", unit: "t", days: "24", validUntil: "2026-03-01" });
  ok("a provider's answer is recorded against the request it answered",
    answered.ok === true && answered.request.responses.length === 1 &&
    answered.request.responses[0].price === 1850 &&
    answered.request.responses[0].verified === false);
  await step("answered", owner, { provider: "A second forwarder", price: "2100",
    currency: "USD", unit: "t", days: "18" });
  const compared = await services.compare({ id: id }, owner);
  ok("the answers are compared on the request's own basis",
    compared.ok === true && compared.offers.length === 2 && compared.choice === null,
    compared.error);
  ok("the cheapest is ranked first, and it is not the choice",
    compared.offers.filter(function (one) { return one.rank === 1; })[0].id ===
      answered.request.responses[1].id && compared.cheapest !== null);
  ok("an award without its reason is refused",
    (await services.step(Object.assign({ id: id, status: "awarded" },
      { responseId: answered.request.responses[0].id }), owner)).ok === false);
  ok("a role that may not award is refused",
    (await services.step(Object.assign({ id: id, status: "awarded" },
      { responseId: answered.request.responses[0].id, note: "the best transit" }),
      rep)).permission === "service:award");
  const awarded = await step("awarded", owner,
    { responseId: answered.request.responses[0].id, note: "the best transit and price" });
  ok("the owner awards with its reason, and the chosen answer is named",
    awarded.ok === true && awarded.request.awarded.responseId ===
      answered.request.responses[0].id);
  ok("a second award of the same request is refused",
    (await services.step(Object.assign({ id: id, status: "awarded" },
      { responseId: answered.request.responses[1].id, note: "a second choice" }),
      owner)).duplicate === true);

  /* A representative reads its own requests and no other's. */
  const ownList = await services.list(rep);
  ok("a representative reads its own request only", ownList.ok === true &&
    ownList.requests.length === 1 && ownList.requests[0].repId === "REP-1");
  const otherList = await services.list(other);
  ok("another representative's request is not in its answer",
    otherList.ok === true && otherList.requests.length === 0);
  ok("the owner reads every request", (await services.list(owner)).requests.length === 1);
  ok("a supplier is given no service request",
    (await services.list(supplier)).permission === "service:read");
  services.forget();
  } catch (err) {
    ok("the service rules failed at " + marker + " (" + err.message + ")", false);
  }
})();

/* ---- the management report: every number is a count of the records given ---- */
(function () {
  const ops = require("../server/opsreport.js");
  const at = Date.parse("2026-02-01T00:00:00Z");
  const network = ops.representatives([{ status: "active" }, { status: "active" },
    { status: "suspended" }, { status: "registered" }, { status: "approved" },
    { status: "something" }]);
  ok("the network is counted by its status, and only an active one may work",
    network.total === 6 && network.active === 2 && network.canOperate === 2 &&
    network.suspended === 1 && network.by.registered === 1 &&
    network.by.approved === 1 && network.by.other === 1);

  const list = [
    { id: "S1", status: "draft", repId: "R1", requestId: "REQ-A" },
    { id: "S2", status: "pending_approval", repId: "R1", requestId: "REQ-A" },
    { id: "S3", status: "sent", repId: "R1", requestId: "REQ-A", deadline: "2026-01-01" },
    { id: "S4", status: "answered", repId: "R2", requestId: "REQ-A" },
    { id: "S5", status: "awarded", repId: "R2", requestId: "REQ-A" },
    { id: "S6", status: "draft", repId: "", requestId: "REQ-A" },
    { id: "S7", status: "draft", repId: "R1", requestId: "RFQ-1" }
  ];
  const service = ops.services(list, at);
  ok("the service requests are counted by their state",
    service.total === 7 && service.drafts === 3 && service.needsApproval === 1 &&
    service.awaitingAnswer === 1 && service.awarded === 1 && service.unapproved === 4,
    service.total + " / " + service.drafts);
  ok("a request past its deadline and not answered is late",
    service.late === 1, String(service.late));
  ok("a request that names no representative, and one whose case is not REQ-, are named",
    service.gaps.length === 2 && service.wrongRep === 1 &&
    service.gaps.some(function (one) { return one.why.indexOf("REQ-") >= 0; }) &&
    service.gaps.some(function (one) { return one.why.indexOf("representative") >= 0; }),
    JSON.stringify(service.gaps).slice(0, 160));

  const whole = ops.summary({ representatives: [{ id: "R1", status: "active" },
    { id: "R2", status: "active" }], services: list }, at);
  ok("a request whose representative is not in the network is named, not counted",
    whole.ok === true && whole.orphanRequests.length === 0 && whole.whole === false);
  ok("the report says what it does not hold, instead of counting it",
    (function () {
      const orphan = ops.summary({ representatives: [{ id: "R1", status: "active" }],
        services: [{ id: "S8", status: "draft", repId: "R9", requestId: "REQ-A" }] }, at);
      return orphan.orphanRequests.length === 1 &&
        orphan.orphanRequests[0].repId === "R9" && orphan.whole === false;
    })());
  ok("no record is no number invented", (function () {
    const none = ops.summary({ representatives: [], services: [] }, at);
    return none.network.total === 0 && none.services.total === 0 &&
      none.services.late === 0 && none.whole === true;
  })());
})();

/* ---- the award of a service request as one line of the deal's cost ---- */
(async function () {
  let where = "cost-line";
  try {
  const services = require("../server/services.js");
  const costs = require("../server/costs.js");
  services.forget();
  costs.forget();
  const owner = { role: "owner", id: "USR-OWNER", accountName: "owner" };
  const deal = { id: "DEAL-000005", product: "Pistachio kernels", value: 96000,
    qty: "20", unit: "t" };
  const made = await services.create({ role: "owner", kind: "freight_sea",
    title: "Sea freight to Hamburg", requestId: "REQ-RFQ-000001", repId: "REP-1",
    destination: "Hamburg", quantity: "20", unit: "t", incoterm: "CIF",
    currency: "USD", providers: ["A forwarder"] }, owner);
  const id = made.request.id;
  const before = await services.find(id);
  ok("a service request that is not awarded is no cost of a deal",
    services.costLine(before, owner).ok === false);
  const walk = async function (status, extra) {
    return services.step(Object.assign({ id: id, status: status, note: "for the test" },
      extra || {}), owner, status === "queued" ? function (record) {
        return { id: "OUT-1", ok: true, channel: record.channel };
      } : null);
  };
  await walk("pending_approval");
  await services.step({ id: id, status: "approved", note: "checked" },
    { role: "manager", id: "USR-M", accountName: "manager" });
  await walk("queued");
  await walk("sent");
  await walk("answered", { provider: "A forwarder", price: "1850", currency: "USD",
    unit: "t", days: "24" });
  const awarded = await walk("awarded",
    { responseId: (await services.find(id)).responses[0].id, note: "the best transit" });
  const line = services.costLine(await services.find(id), owner);
  ok("an awarded request is one cost line, estimated and linked to the request",
    awarded.ok === true && line.ok === true && line.line.category === "freight" &&
    line.line.serviceId === id && line.line.amount === "1850" &&
    line.line.currency === "USD", line.error);
  where = "role";
  ok("a role that may not write a cost is given no line",
    services.costLine(await services.find(id), { role: "sales", id: "USR-S" })
      .permission === "cost:write");
  where = "add";
  const added = await costs.addLine({ deal: deal, viewer: { role: "owner",
    margin: true }, line: line.line, by: "owner" });
  where = "added";
  ok("the line is in the deal's cost file, estimated, and it names the request",
    added.ok === true && added.line.status === "estimated" &&
    added.line.serviceId === id, added.error);
  where = "totals";
  ok("the award does not make it a verified cost",
    added.ok === true && added.totals.verified.value === "96000.00" &&
    added.totals.estimated.value === "97850.00",
    added.error);
  where = "twice";
  ok("the same award twice is one line, refused",
    (await costs.addLine({ deal: deal, viewer: { role: "owner" }, line: line.line,
      by: "owner" })).duplicate === true);
  services.forget();
  costs.forget();
  } catch (err) {
    ok("the cost-of-an-award rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the reward engine: the owner's policy, unchanged, as rules ---- */
(function () {
  const rewards = require("../server/rewards.js");
  const T0 = 1767225600000; /* 2026-01-01T00:00:00Z, a fixed moment */
  const DAY = 24 * 60 * 60 * 1000;
  const income = { id: "INC-1", kind: "commission", currency: "USD", collected: 100000,
    tax: 0, refunds: 0, chargebacks: 0, passThrough: 0, actual: true, at: T0 + DAY };
  const buyer = { repId: "REP-1", side: "buyer", approvedAt: T0, evidenced: true };
  const supplier = { repId: "REP-2", side: "supplier", approvedAt: T0, evidenced: true };

  const one = rewards.reward({ income: income, attributions: [buyer], ownerApproved: true });
  ok("a buyer introduction earns 15% of the net collected commission",
    one.ok === true && one.rewards[0].minor === 15000 && one.state === "payable" &&
    one.payable === true, one.why);
  const oneSupplier = rewards.reward({ income: income, attributions: [supplier],
    ownerApproved: true });
  ok("a supplier introduction earns 15% of the same net commission",
    oneSupplier.ok === true && oneSupplier.rewards[0].minor === 15000, oneSupplier.why);

  const twoSplit = rewards.reward({ income: income, attributions: [buyer, supplier],
    ownerApproved: true });
  ok("two representatives together are capped at 25% of the net, not 30%",
    twoSplit.ok === true && twoSplit.capped === true && twoSplit.total === 25000 &&
    twoSplit.rewards[0].minor + twoSplit.rewards[1].minor === 25000,
    String(twoSplit.total));

  const oneRep = rewards.reward({ income: income, ownerApproved: true,
    attributions: [buyer, Object.assign({}, supplier, { repId: "REP-1" })] });
  ok("one representative who introduced both sides is capped at 25%",
    oneRep.ok === true && oneRep.total === 25000, String(oneRep.total));

  const deducted = rewards.net({ collected: 100000, tax: 5000, refunds: 3000,
    chargebacks: 2000, passThrough: 10000 });
  ok("the basis is net of tax, refunds, chargebacks and pass-through",
    deducted.ok === true && deducted.minor === 80000, String(deducted.minor));
  ok("a deduction more than what was collected is refused",
    rewards.net({ collected: 100, refunds: 200 }).ok === false);

  const estimated = rewards.reward({ income: Object.assign({}, income, { actual: false }),
    attributions: [buyer], ownerApproved: true });
  ok("an uncollected income is estimated and never payable",
    estimated.ok === true && estimated.state === "estimated" && estimated.payable === false);
  const confirmed = rewards.reward({ income: income, attributions: [buyer],
    ownerApproved: false });
  ok("a collected income without the owner's approval is confirmed, not payable",
    confirmed.ok === true && confirmed.state === "confirmed" && confirmed.payable === false);

  const late = rewards.reward({ income: Object.assign({}, income, { at: T0 + 181 * DAY }),
    attributions: [buyer], ownerApproved: true });
  ok("income collected after 180 days earns no reward",
    late.ok === false && late.expired === true, late.why);
  const lastDay = rewards.reward({ income: Object.assign({}, income, { at: T0 + 180 * DAY }),
    attributions: [buyer], ownerApproved: true });
  ok("income collected on the 180th day is still attributable", lastDay.ok === true);

  const twice = rewards.reward({ income: income, attributions: [buyer],
    ownerApproved: true, seen: ["INC-1"] });
  ok("the same collected income is rewarded once, not twice",
    twice.repeated === true && twice.rewards.length === 0);

  const serviceIncome = { id: "INC-2", kind: "service", currency: "USD",
    collected: 20000, actual: true, at: T0 + DAY };
  const service = { repId: "REP-3", side: "service", approvedAt: T0, evidenced: true };
  const agreed = rewards.reward({ income: serviceIncome, attributions: [service],
    serviceRateBp: 1200, agreedMinor: 2400, ownerApproved: true });
  ok("a service reward is the agreed amount, and 10 to 15% is only the suggested rate shown",
    agreed.ok === true && agreed.total === 2400 && agreed.rewards[0].agreed === true &&
    agreed.suggested && agreed.suggested.minBp === 1000 &&
    agreed.suggested.maxBp === 1500, String(agreed.why));
  ok("a service reward with no agreed amount waits for the negotiation, no rate is computed",
    (function () {
      const none = rewards.reward({ income: serviceIncome, attributions: [service],
        serviceRateBp: 1200, ownerApproved: true });
      return none.ok === false && none.negotiable === true && none.total === undefined;
    })());
  ok("a suggested service rate outside 10 to 15% is refused",
    rewards.reward({ income: serviceIncome, attributions: [service],
      serviceRateBp: 1600 }).ok === false &&
    rewards.reward({ income: serviceIncome, attributions: [service],
      serviceRateBp: 900 }).ok === false);

  ok("an introduction without its evidence earns no reward",
    rewards.reward({ income: income, ownerApproved: true,
      attributions: [Object.assign({}, buyer, { evidenced: false })] }).ok === false);
  ok("a record registered by AI earns no representative commission",
    rewards.reward({ income: income, ownerApproved: true,
      attributions: [Object.assign({}, buyer, { registeredBy: "ai" })] }).ok === false);
  ok("a record registered by the manager earns no representative commission",
    rewards.reward({ income: income, ownerApproved: true,
      attributions: [Object.assign({}, supplier, { registeredBy: "manager" })] }).ok === false);
  ok("one introduction is registered once, not twice",
    rewards.reward({ income: income, ownerApproved: true,
      attributions: [buyer, Object.assign({}, buyer)] }).duplicate === true);

  const odd = rewards.reward({ income: Object.assign({}, income, { collected: 100001 }),
    attributions: [buyer, supplier], ownerApproved: true });
  ok("a capped odd total adds up to the cent",
    odd.ok === true && odd.total === 25000 &&
    odd.rewards[0].minor + odd.rewards[1].minor === 25000, String(odd.total));
})();

/* ---- the collection ledger: a contract is not money, and the reward follows the
   money actually collected ---- */
(async function () {
  let where = "collections";
  try {
    const collections = require("../server/collections.js");
    const rewards = require("../server/rewards.js");
    const reps = require("../server/reps.js");
    collections.forget();
    reps.forget();
    const finance = { role: "finance", id: "USR-F" };
    const sales = { role: "sales", id: "USR-S" };
    const T0 = 1767225600000;
    const DAY = 24 * 60 * 60 * 1000;

    const term = await collections.due({ dealId: "DEAL-9", currency: "USD", due: 2500,
      who: finance, offerVersion: "v3" });
    ok("the commission due is recorded as a term, with its own currency",
      term.ok === true && term.ledger.due === 2500 && term.ledger.totals.collected === 0 &&
      term.ledger.totals.status === "uncollected", term.error);
    ok("a contract is not money: the collection stays zero",
      term.ok === true && term.ledger.totals.collected === 0 && term.ledger.totals.net === 0);

    where = "role";
    ok("a seller may not record a collection",
      (await collections.event({ dealId: "DEAL-9", id: "M-1", amount: 100,
        ref: "R-1", who: sales })).permission === "cost:write");

    where = "first";
    const first = await collections.event({ dealId: "DEAL-9", id: "M-1", amount: 1000,
      ref: "R-1", tax: 50, who: finance, at: T0 + DAY });
    ok("a collection names its id, its receipt and its date",
      first.ok === true && first.ledger.totals.collected === 1000 &&
      first.ledger.totals.net === 950 && first.ledger.totals.status === "partial",
      first.error);
    ok("the same event twice is refused, not counted twice",
      (await collections.event({ dealId: "DEAL-9", id: "M-1", amount: 1000,
        ref: "R-1", who: finance })).duplicate === true);
    ok("a collection without its receipt reference is refused",
      (await collections.event({ dealId: "DEAL-9", id: "M-2", amount: 100,
        who: finance })).ok === false);
    ok("a collection in another currency is refused",
      (await collections.event({ dealId: "DEAL-9", id: "M-3", amount: 100,
        ref: "R-3", currency: "EUR", who: finance })).ok === false);
    ok("a refund cannot take away more than was collected and kept",
      (await collections.event({ dealId: "DEAL-9", id: "M-4", amount: 2000,
        ref: "R-4", kind: "refund", who: finance })).ok === false);

    where = "settle";
    const second = await collections.event({ dealId: "DEAL-9", id: "M-5", amount: 1700,
      ref: "R-5", who: finance, at: T0 + 2 * DAY });
    ok("the ledger settles when the money reaches the commission due",
      second.ok === true && second.ledger.totals.status === "settled" &&
      second.ledger.totals.outstanding === 0, second.error);
    const back = await collections.event({ dealId: "DEAL-9", id: "M-6", amount: 100,
      ref: "R-6", kind: "chargeback", who: finance, at: T0 + 3 * DAY });
    ok("a chargeback is its own event, and the net falls by it",
      back.ok === true && back.ledger.totals.chargebacks === 100, back.error);

    where = "reward";
    const record = await collections.load("DEAL-9");
    const base = collections.incomeOf(record, "M-5");
    ok("the income handed to the reward is the money actually collected",
      base.ok === true && base.income.id === "M-5" && base.income.collected === 1700 &&
      base.income.chargebacks === 100 && base.income.at === T0 + 2 * DAY, base.why);

    const made = await reps.create({ role: "owner", name: "Karim Haddad",
      email: "karim@example.com", country: "AE" }, "owner");
    await reps.move({ role: "owner", id: made.representative.id, status: "under_review" }, "owner");
    await reps.move({ role: "owner", id: made.representative.id, status: "approved" }, "owner");
    await reps.move({ role: "owner", id: made.representative.id, status: "active" }, "owner");
    const repId = made.representative.id;
    const attribution = { repId: repId, side: "buyer", approvedAt: T0, evidenced: true };

    const rewarded = rewards.reward({ income: base.income, ownerApproved: true,
      attributions: [attribution] });
    ok("the reward follows the collected net: 15% of what IRX kept",
      rewarded.ok === true && rewarded.state === "payable" && rewarded.total === 240,
      rewarded.why);
    const unapproved = rewards.reward({ income: base.income, ownerApproved: false,
      attributions: [attribution] });
    ok("without the owner's approval the reward is confirmed, not payable",
      unapproved.state === "confirmed" && unapproved.payable === false);

    const empty = await collections.due({ dealId: "DEAL-10", currency: "USD", due: 500,
      who: finance });
    ok("a contract with no collection hands no income to the reward",
      empty.ok === true && collections.incomeOf(await collections.load("DEAL-10"), "").ok === false);

    const storeText = require("fs").readFileSync(
      require("path").join(__dirname, "..", "server", "store.js"), "utf8");
    ok("the ledger and the reward are joined in one place",
      storeText.indexOf("collectionReward: collectionReward") > 0 &&
      storeText.indexOf("collectionEvent: guarded(collectionEvent)") > 0 &&
      storeText.indexOf("collectionDue: guarded(collectionDue)") > 0);
    collections.forget();
    reps.forget();
  } catch (err) {
    ok("the collection ledger rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the buyers and the suppliers: a company, its verification and each
   product verified apart; the private contact only for the roles that may see it */
(async function () {
  let where = "parties";
  try {
    const parties = require("../server/parties.js");
    parties.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const sales = { role: "sales", id: "USR-S" };
    const made = await parties.create({ kind: "buyer", company: "Nordhandel GmbH",
      country: "de", city: "Hamburg", sector: "food",
      contact: { name: "Anna", email: "anna@example.com", phone: "+49 40 1" } }, owner);
    ok("a company is registered as a buyer with its country",
      made.ok === true && made.party.kind === "buyer" && made.party.country === "DE" &&
      made.party.status === "registered", made.error);
    ok("the owner sees the private contact details",
      Boolean(made.party.contact) && made.party.contact.email === "anna@example.com");
    const id = made.party.id;

    where = "products";
    const verifiedCompany = await parties.move({ id: id, status: "verified" }, owner);
    ok("a company may be verified and carries no verified product",
      verifiedCompany.ok === true && verifiedCompany.party.status === "verified" &&
      verifiedCompany.party.products.length === 0);
    const product = await parties.product({ id: id, product: "Pistachio kernels",
      status: "verified" }, owner);
    ok("a product is verified apart from the company",
      product.ok === true && product.party.products[0].status === "verified", product.error);
    ok("the same product in the same state is refused",
      (await parties.product({ id: id, product: "pistachio kernels", status: "verified" },
        owner)).duplicate === true);

    where = "private";
    await parties.link({ id: id, account: "USR-S" }, owner);
    const all = await parties.list(sales);
    ok("another role receives no contact details",
      all.ok === true && all.parties.length === 1 && all.parties[0].contact === null &&
      all.parties[0].company === "Nordhandel GmbH",
      String(all.parties[0] && all.parties[0].contact));
    ok("a rejected company needs its reason",
      (await parties.move({ id: id, status: "rejected" }, owner)).ok === false);
    ok("a party is a buyer or a supplier",
      (await parties.create({ kind: "broker", company: "X", country: "AE" },
        owner)).ok === false);
    ok("the same company is not registered twice", (await parties.create({
      kind: "buyer", company: "nordhandel gmbh", country: "DE" }, owner)).duplicate === true);
    ok("the same company on another side is the same company, not a second record",
      (await parties.create({ kind: "supplier", company: "Nordhandel GmbH",
        country: "DE" }, owner)).duplicate === true);
    parties.forget();
  } catch (err) {
    ok("the party rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the five behaviours built last, each with its own named assertion ---- */
(function () {
  const sets = [];
  for (let i = 0; i < 15; i += 1) sets.push([i]);
  const mapped = dbMapping.readResultSets(sets);
  ok("database result sets are mapped in query order: rfqs is the fourth, messages the fifth",
    mapped.units[0] === 0 && mapped.rfqs[0] === 3 && mapped.messages[0] === 4 &&
    mapped.intake[0] === 14, [mapped.rfqs[0], mapped.messages[0], mapped.intake[0]].join(","));

  const quoteScope = require("../server/scope.js");
  ok("quote comparison is open only to a role that reads every row",
    quoteScope.canCompareQuotes({ role: "owner" }) === true &&
    quoteScope.canCompareQuotes({ role: "sales" }) === false &&
    quoteScope.canCompareQuotes({ role: "supplier" }) === false);
})();

/* ---- the margin comes from the saved final-offer snapshot, and a replaced
   commission stays in the file as removed history ---- */
(async function () {
  let where = "margin snapshot";
  try {
    const costs = require("../server/costs.js");
    const documentRules = require("../server/documents.js");
    costs.forget();
    documentRules.forget();
    const deal = { id: "DEAL-SNAP-1", product: "Saffron", value: 96000 };
    const owner = { role: "owner", margin: true };
    const finance = { role: "finance", margin: true };
    await costs.open({ deal: deal, viewer: owner, baseCurrency: "USD", by: "owner" });
    const line = await costs.addLine({ deal: deal, viewer: owner, by: "owner",
      line: { category: "freight", description: "sea freight Hamburg", provider: "A forwarder",
        country: "DE", basis: "fixed", amount: "1850", currency: "USD" } });
    where = "document";
    const snapDoc = await documentRules.create({ title: "Freight invoice (snapshot)",
      kind: "invoice", dealId: deal.id, fileName: "freight-snap.pdf", mime: "application/pdf",
      data: Buffer.from("freight snap").toString("base64"),
      who: { role: "owner", id: "USR-OWNER" } });
    where = "verify";
    await costs.verifyLine({ deal: deal, viewer: finance, by: "Reza (finance)",
      lineId: line.line.id, documentId: snapDoc.document.id,
      source: "the forwarder's offer" });
    where = "commission";
    const first = await costs.commission({ deal: deal, viewer: owner, by: "owner",
      mode: "percent", value: "2" });
    where = "final";
    const offer = await costs.finalPrice({ deal: deal, viewer: owner, by: "owner",
      currency: "USD", incoterm: "CIF", validUntil: "2026-12-31", price: "100000" });
    ok("the final offer counts the commission once apart from the verified cost",
      offer.ok === true && offer.offer.cost === "97850.00" &&
      offer.offer.commission === "1920.00" && offer.offer.build === "99770.00" &&
      offer.offer.margin === "230.00", offer.error || "offer not made");

    where = "replace";
    const second = await costs.commission({ deal: deal, viewer: owner, by: "owner",
      mode: "percent", value: "5" });
    const file = (await costs.read({ deal: deal, viewer: owner, at: 1 })).file;
    const old = file.lines.filter(function (one) { return one.id === first.line.id; })[0];
    ok("a replaced commission keeps the earlier line marked removed, never deleted",
      second.ok === true && Boolean(old) && old.status === "removed" &&
      old.history.some(function (one) { return one.what === "removed"; }),
      old ? old.status : "the earlier line is gone");

    where = "snapshot";
    const after = await costs.read({ deal: deal, viewer: owner, at: 1 });
    ok("the margin stays the saved offer's snapshot after the commission changes",
      after.ok === true && after.margin && after.margin.known === true &&
      after.margin.margin.value === "230.00" && after.totals.commission.value === "4800.00",
      [after.margin && after.margin.known, after.margin && after.margin.margin &&
        after.margin.margin.value, after.totals && after.totals.commission &&
        after.totals.commission.value].join(" / "));
    costs.forget();
  } catch (err) {
    ok("the margin snapshot rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- a party is linked to the account that acts for it and to its deals ---- */
(async function () {
  let where = "party link";
  try {
    const parties = require("../server/parties.js");
    parties.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const made = await parties.create({ kind: "supplier", company: "Rafsanjan Union",
      country: "IR", contact: { name: "Reza", email: "reza@example.com" } }, owner);
    const id = made.party.id;
    const linked = await parties.link({ id: id, account: "USR-SUP-1",
      dealId: "DEAL-000005" }, owner);
    ok("a party is linked to its account and its deal",
      linked.ok === true && linked.party.accounts.indexOf("USR-SUP-1") >= 0 &&
      linked.party.deals.indexOf("DEAL-000005") >= 0, linked.error);
    ok("the same account twice is refused, not repeated",
      (await parties.link({ id: id, account: "USR-SUP-1" }, owner)).duplicate === true);
    ok("a link with nothing to link is refused",
      (await parties.link({ id: id }, owner)).ok === false);
    ok("a party is found by its id and an unknown id is null",
      (await parties.find(id)).id === id && (await parties.find("SUP-NONE")) === null);
    parties.forget();
  } catch (err) {
    ok("the party link rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the Document Center: an allow-listed type, a size cap, no path from the
   caller, a version chain that keeps the old one, and a verifier who is not any
   role ---- */
(async function () {
  let where = "documents";
  try {
    const documents = require("../server/documents.js");
    documents.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const created = await documents.create({ title: "Bill of lading", kind: "certificate",
      dealId: "DEAL-000005", fileName: "../../etc/passwd.pdf", mime: "application/pdf",
      data: Buffer.from("hello").toString("base64"), who: owner });
    ok("a document is attached to a deal and the caller's name is only a bare name",
      created.ok === true && created.document.dealId === "DEAL-000005" &&
      created.document.file.name === "passwd.pdf" && created.document.file.bytes === 5,
      created.error);
    ok("the list view carries no bytes",
      created.document.file.data === undefined &&
      created.document.file.sha256 && created.document.file.sha256.length === 64);

    where = "permission";
    ok("a role without doc:read is refused the documents",
      (await documents.list({ who: { role: "supplier" } })).permission === "doc:read");
    const raw = await documents.file({ id: created.document.id, who: owner });
    ok("the raw file comes back only through file(), as its own bytes",
      raw.ok === true && Buffer.from(raw.data, "base64").toString() === "hello", raw.error);

    where = "limits";
    ok("a file type not on the list is refused",
      (await documents.create({ title: "A program", dealId: "DEAL-1", fileName: "a.exe",
        mime: "application/x-msdownload", data: Buffer.from("x").toString("base64"),
        who: owner })).ok === false);
    ok("a document with no deal and no party is refused",
      (await documents.create({ title: "No owner", fileName: "a.pdf", mime: "application/pdf",
        data: Buffer.from("x").toString("base64"), who: owner })).ok === false);
    ok("a role without doc:write attaches no document",
      (await documents.create({ title: "By sales", dealId: "DEAL-1", fileName: "a.pdf",
        mime: "application/pdf", data: Buffer.from("x").toString("base64"),
        who: { role: "sales", id: "S" } })).permission === "doc:write");

    where = "verify";
    const verified = await documents.verify({ id: created.document.id, status: "verified",
      who: { role: "compliance", id: "C" } });
    ok("compliance verifies a document", verified.ok === true &&
      verified.document.status === "verified", verified.error);
    ok("a document already verified is not verified twice",
      (await documents.verify({ id: created.document.id, status: "verified",
        who: owner })).duplicate === true);

    where = "versions";
    const v2 = await documents.create({ title: "Bill of lading v2", kind: "certificate",
      dealId: "DEAL-000005", fileName: "bol-v2.pdf", mime: "application/pdf",
      data: Buffer.from("hello again").toString("base64"), who: owner,
      replaces: created.document.id });
    const old = await documents.load(created.document.id);
    ok("a new version keeps the old one marked superseded",
      v2.ok === true && v2.document.version === 2 && old.status === "superseded",
      v2.error || (old && old.status));
    ok("a superseded version is not verified again",
      (await documents.verify({ id: old.id, status: "verified", who: owner })).ok === false);
    documents.forget();
  } catch (err) {
    ok("the document rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the synthetic trade chain, every record fictional and in this process
   only: buyer, supplier, verified product, commission term, a collection, and a
   reward that is payable only with the owner's approval. No payment is made. ---- */
(async function () {
  let where = "trade chain";
  try {
    const parties = require("../server/parties.js");
    const collections = require("../server/collections.js");
    const rewards = require("../server/rewards.js");
    const reps = require("../server/reps.js");
    parties.forget(); collections.forget(); reps.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const finance = { role: "finance", id: "USR-FIN" };
    const T0 = 1767225600000;
    const DAY = 24 * 60 * 60 * 1000;

    const buyer = await parties.create({ kind: "buyer", company: "Nordhandel GmbH",
      country: "DE", city: "Hamburg", contact: { name: "Anna", email: "anna@example.com" } },
      owner);
    const supplier = await parties.create({ kind: "supplier",
      company: "Rafsanjan Pistachio Union", country: "IR", city: "Rafsanjan" }, owner);
    ok("chain 1: a buyer company and a supplier company are registered",
      buyer.ok === true && supplier.ok === true && buyer.party.kind === "buyer" &&
      supplier.party.kind === "supplier");
    await parties.move({ id: supplier.party.id, status: "verified" }, owner);
    const product = await parties.product({ id: supplier.party.id,
      product: "Pistachio kernels", status: "verified" }, owner);
    ok("chain 2: the supplier and its product are verified separately",
      product.ok === true && product.party.products[0].status === "verified");

    where = "link";
    const dealId = "DEAL-CHAIN-1";
    await parties.link({ id: buyer.party.id, account: "USR-BUYER", dealId: dealId }, owner);
    await parties.link({ id: supplier.party.id, account: "USR-SUPPLIER", dealId: dealId }, owner);
    const rep = await reps.create({ role: "owner", name: "Karim Haddad",
      email: "karim.chain@example.com", country: "AE" }, "owner");
    for (const status of ["under_review", "approved", "active"]) {
      await reps.move({ role: "owner", id: rep.representative.id, status: status }, "owner");
    }
    const repId = rep.representative.id;

    where = "collection";
    const term = await collections.due({ dealId: dealId, currency: "USD", due: 2500,
      who: finance });
    const paid = await collections.event({ dealId: dealId, id: "M-CHAIN-1", amount: 2500,
      ref: "SWIFT-778", who: finance, at: T0 + DAY });
    ok("chain 3: the commission due is a term and the receipt settles the collection",
      term.ok === true && paid.ok === true && paid.ledger.totals.collected === 2500 &&
      paid.ledger.totals.net === 2500 && paid.ledger.totals.status === "settled", paid.error);

    where = "reward";
    const income = collections.incomeOf(await collections.load(dealId), "M-CHAIN-1");
    const attribution = { repId: repId, side: "buyer", approvedAt: T0, evidenced: true };
    const waiting = rewards.reward({ income: income.income, ownerApproved: false,
      attributions: [attribution] });
    ok("chain 4: the reward on collected money is confirmed until the owner approves it",
      waiting.ok === true && waiting.state === "confirmed" && waiting.total === 375 &&
      waiting.payable === false, waiting.why);
    const payable = rewards.reward({ income: income.income, ownerApproved: true,
      attributions: [attribution] });
    ok("chain 5: only the owner's approval makes it payable, and nothing is paid",
      payable.ok === true && payable.state === "payable" && payable.payable === true &&
      payable.total === 375, payable.why);
    ok("chain 6: the same collected income is never rewarded twice",
      rewards.reward({ income: income.income, ownerApproved: true,
        attributions: [attribution], seen: [income.income.id] }).repeated === true);
    parties.forget(); collections.forget(); reps.forget();
  } catch (err) {
    ok("the synthetic trade chain failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- a request states its trade path, and a word that is not one of the four is
   refused, never stored ---- */
(function () {
  const requestRules = require("../server/request.js");
  const ask = { buyerId: "B", product: "pistachio", qty: 10, unit: "kg", currency: "USD" };
  const good = requestRules.create(Object.assign({}, ask, { path: "export" }), 9, 1000);
  ok("a request states its trade path: domestic, export, import or service",
    good.ok === true && good.record.path === "export" &&
    requestRules.create(Object.assign({}, ask, { path: "domestic" }), 9, 1000).ok === true &&
    requestRules.create(Object.assign({}, ask, { path: "space" }), 9, 1000).ok === false,
    good.error || String(good.record && good.record.path));
})();

/* ---- the follow-ups of a case and where it stands: a line is added to a case that
   is still being worked, closed once, and the progress a page shows is read from
   the case itself ---- */
(function () {
  const rules = require("../server/request.js");
  const made = rules.create({ buyerId: "B", product: "pistachio", qty: 10, unit: "kg",
    currency: "USD", path: "export" }, 21, 5000);
  const record = made.record;
  const who = { id: "USR-OWNER", role: "owner" };

  const first = rules.taskAdd(record, { title: "Ask the supplier for a certificate",
    dueDate: "2026-12-30" }, who, 6000);
  ok("a follow-up is added to a case that is still being worked",
    first.ok === true && first.task.status === "open" &&
      first.task.title === "Ask the supplier for a certificate" &&
      first.task.dueDate === "2026-12-30" && record.tasks.length === 1 &&
      record.history[0].note.indexOf("follow-up added") === 0,
    JSON.stringify(first.error || (record.tasks[0] || {}).title));

  const twice = rules.taskAdd(record, { title: "ask the supplier for a certificate" }, who, 6100);
  ok("the same open follow-up twice on one case is refused",
    twice.ok === false && /already open/.test(twice.error) && record.tasks.length === 1,
    twice.error || String(record.tasks.length));

  const blank = rules.taskAdd(record, { title: "   " }, who, 6200);
  ok("a follow-up needs its line", blank.ok === false && /needs its line/.test(blank.error),
    blank.error || "accepted");

  const road = rules.progress(record);
  ok("the progress of a case is read from the case itself",
    road.step === 0 && road.total === rules.STEPS.length && road.current === "received" &&
      road.next === "buyer_check" && road.percent > 0 && road.percent < 10 &&
      road.tasks.open === 1 && road.tasks.done === 0,
    JSON.stringify(road));

  const done = rules.taskClose(record, first.task.id, "done", "", who, 7000);
  ok("a follow-up closes once as done and keeps who closed it",
    done.ok === true && done.task.status === "done" && done.task.closedBy === "USR-OWNER" &&
      done.progress.tasks.open === 0 && done.progress.tasks.done === 1,
    JSON.stringify(done.error || done.task));

  const again = rules.taskClose(record, first.task.id, "cancelled", "not needed", who, 7100);
  ok("a follow-up that is closed is not closed a second time",
    again.ok === false && /already done/.test(again.error), again.error || "accepted");

  const second = rules.taskAdd(record, { title: "Book the inspection" }, who, 7200);
  const noWhy = rules.taskClose(record, second.task.id, "cancelled", "", who, 7300);
  ok("dropping a follow-up needs its reason",
    noWhy.ok === false && /needs its reason/.test(noWhy.error) &&
      record.tasks.filter(function (one) { return one.status === "open"; }).length === 1,
    noWhy.error || "accepted");

  const dropped = rules.taskClose(record, second.task.id, "cancelled", "the buyer cancelled it",
    who, 7400);
  ok("a follow-up that is dropped keeps the reason it was dropped for",
    dropped.ok === true && dropped.task.status === "cancelled" &&
      dropped.task.why === "the buyer cancelled it" &&
      dropped.progress.tasks.cancelled === 1,
    JSON.stringify(dropped.error || dropped.task));

  /* A closed case takes no new follow-up, and a step of the case still moves only
     forward: the follow-up never advances the case itself. */
  const closedCase = rules.create({ buyerId: "B", product: "saffron", qty: 2, unit: "kg",
    currency: "USD" }, 22, 5000).record;
  closedCase.status = "closed";
  closedCase.step = rules.STEPS.length - 1;
  const late = rules.taskAdd(closedCase, { title: "One more thing" }, who, 8000);
  ok("a case that is closed takes no new follow-up",
    late.ok === false && /takes no new follow-up/.test(late.error), late.error || "accepted");
  ok("a follow-up never advances the case",
    rules.progress(closedCase).percent === 100 && closedCase.step === rules.STEPS.length - 1 &&
      closedCase.status === "closed",
    JSON.stringify([closedCase.status, closedCase.step]));

  /* What the buyer reads: where the case stands and what is followed up, with no
     supplier and no account behind a line. */
  const buyerCopy = rules.view(record, "buyer");
  ok("the buyer reads where the case stands and what is followed up on it",
    buyerCopy.ok === true && buyerCopy.full === false &&
      buyerCopy.record.progress.step === 0 && buyerCopy.record.nextStep === "buyer_check" &&
      Array.isArray(buyerCopy.record.tasks) && buyerCopy.record.tasks.length === 2 &&
      buyerCopy.record.path === "export",
    JSON.stringify([buyerCopy.record && buyerCopy.record.progress,
      (buyerCopy.record.tasks || []).length]));
  ok("the buyer's copy of a case carries no account and no supplier id",
    buyerCopy.record.tasks.every(function (one) {
      return one.by === undefined && one.closedBy === undefined;
    }) &&
      buyerCopy.record.suppliers.every(function (one) { return typeof one === "string"; }) &&
      buyerCopy.record.owner === undefined && buyerCopy.record.ownerId === undefined,
    JSON.stringify(buyerCopy.record.suppliers));

  /* The owner's desk reads the whole record: the same case is not two cases. */
  const ownerCopy = rules.view(record, "owner");
  ok("the owner reads the whole case, with its follow-ups",
    ownerCopy.ok === true && ownerCopy.full === true &&
      ownerCopy.record.tasks.length === 2 && ownerCopy.record === record);
})();

/* ---- the owner's approval of a collected income's reward: one record per income,
   written by the owner only, naming the exact numbers, and paying nothing ---- */
(async function () {
  let where = "approval";
  try {
    const collections = require("../server/collections.js");
    const reps = require("../server/reps.js");
    collections.forget();
    reps.forget();
    const T0 = 1767225600000;
    const DAY = 24 * 60 * 60 * 1000;
    const owner = { role: "owner", id: "USR-OWNER" };
    const finance = { role: "finance", id: "USR-FIN" };
    const dealId = "DEAL-APP-1";
    await collections.due({ dealId: dealId, currency: "USD", due: 2500, who: finance });
    await collections.event({ dealId: dealId, id: "M-APP-1", amount: 2500, ref: "R-APP",
      who: finance, at: T0 + DAY });
    const rep = await reps.create({ role: "owner", name: "Karim Haddad",
      email: "karim.app@example.com", country: "AE" }, "owner");
    for (const status of ["under_review", "approved", "active"]) {
      await reps.move({ role: "owner", id: rep.representative.id, status: status }, "owner");
    }
    const attribution = { repId: rep.representative.id, side: "buyer", approvedAt: T0,
      evidenced: true };

    where = "role";
    ok("a role that is not the owner approves no payable reward",
      (await collections.approveReward({ dealId: dealId, eventId: "M-APP-1",
        attributions: [attribution], who: finance })).permission === "cost:final");

    where = "approve";
    const approved = await collections.approveReward({ dealId: dealId, eventId: "M-APP-1",
      attributions: [attribution], who: owner });
    ok("the owner's approval is one record naming the exact numbers",
      approved.ok === true && approved.approval.state === "payable" &&
      approved.approval.total === 375 && approved.approval.rewards[0].minor === 375,
      approved.error || String(approved.approval && approved.approval.total));
    ok("the same collected income is approved once",
      (await collections.approveReward({ dealId: dealId, eventId: "M-APP-1",
        attributions: [attribution], who: owner })).duplicate === true);
    ok("the deal's approvals are read back with the ledger",
      (await collections.approvalsOf(dealId)).length === 1);

    where = "empty";
    await collections.due({ dealId: "DEAL-APP-2", currency: "USD", due: 100, who: finance });
    ok("a contract with no collection has no reward to approve",
      (await collections.approveReward({ dealId: "DEAL-APP-2", attributions: [attribution],
        who: owner })).ok === false);
    collections.forget();
    reps.forget();
  } catch (err) {
    ok("the reward approval rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the portal page: a sign-in for the buyer and supplier accounts, reading only
   the server's own scoped answers; the session record carries the party it acts for ---- */
(async function () {
  let where = "portal";
  try {
    const accounts = require("../server/accounts.js");
    const opened = await accounts.sessionStart({ uid: "USR-B", role: "sales",
      partyId: "BUY-1", supplierId: "" });
    ok("a session keeps the party the account acts for",
      opened.partyId === "BUY-1" && opened.role === "sales", opened.partyId);
    const page = require("fs").readFileSync(
      require("path").join(__dirname, "..", "irx-portal.html"), "utf8");
    ok("the portal page signs in and reads the scoped server answers",
      page.indexOf("/api/auth/login") > 0 && page.indexOf("/api/requests") > 0 &&
      page.indexOf("/api/auth/me") > 0 && page.indexOf("/api/state") > 0 &&
      page.indexOf("/api/tickets") > 0);
  } catch (err) {
    ok("the portal rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the matching engine: a ranking of the records with its reasons — product,
   quantity against capacity, country, delivery term, payment term, documents and
   target price — and never a choice; a pending product is not a verified product ---- */
(function () {
  const matching = require("../server/matching.js");
  const request = { id: "REQ-1", product: "Pistachio kernels", qty: "20 tons",
    destCountry: "DE", incoterm: "CIF", paymentTerms: "LC at sight",
    documents: ["certificate of origin"], currency: "USD", targetPrice: "5.5" };
  const candidates = [
    { id: "SUP-1", kind: "supplier", company: "Rafsanjan Union", country: "IR", status: "verified",
      capacity: "500 tons", incoterms: ["FOB", "CIF"], paymentTerms: ["LC at sight"],
      documents: ["certificate of origin", "phytosanitary certificate"], price: "5.20",
      currency: "USD", products: [{ name: "Pistachio kernels", status: "verified" }] },
    { id: "SUP-2", kind: "supplier", company: "Hamburg Nuts", country: "DE", status: "registered",
      price: "6.50", currency: "USD",
      products: [{ name: "Pistachio kernels", status: "pending" }] },
    { id: "SUP-3", kind: "supplier", company: "Saffron House", country: "IR", status: "verified",
      products: [{ name: "Saffron threads", status: "verified" }] },
    { id: "SUP-4", kind: "supplier", company: "Blocked Co", country: "IR", status: "suspended",
      products: [{ name: "Pistachio kernels", status: "verified" }] },
    { id: "SUP-5", kind: "supplier", company: "Tehran Kernels", country: "DE", status: "verified",
      capacity: "10 tons", products: [{ name: "Pistachio kernels", status: "verified" }] }
  ];
  const ranked = matching.rank(request, candidates);
  ok("the matching engine ranks the fullest verified offer first and excludes a non-matching or suspended one",
    ranked.length === 3 && ranked[0].supplierId === "SUP-1" && ranked[1].supplierId === "SUP-5" &&
    ranked[2].supplierId === "SUP-2" && ranked[0].score === 90 && ranked[1].score === 75 &&
    ranked[2].score === 50 && ranked.every(function (one) {
      return one.supplierId !== "SUP-3" && one.supplierId !== "SUP-4";
    }), JSON.stringify(ranked.map(function (one) { return [one.supplierId, one.score]; })));
  ok("the score names its reasons: delivery, payment, documents, price and capacity",
    ranked[0].reasons.indexOf("the capacity covers the requested quantity") >= 0 &&
    ranked[0].reasons.indexOf("the supplier offers the requested delivery term (CIF)") >= 0 &&
    ranked[0].reasons.indexOf("the supplier accepts the requested payment term") >= 0 &&
    ranked[0].reasons.indexOf("every document the request names is held") >= 0 &&
    ranked[0].reasons.indexOf("the offered price is within the target") >= 0);
  ok("a candidate's reasons say only what its record says: a pending product is not verified",
    ranked[2].verifiedProduct === false && ranked[2].verifiedCompany === false &&
    ranked[2].reasons.indexOf("the matching product is verified") === -1 &&
    ranked[2].reasons.indexOf("the supplier is in the destination country") >= 0 &&
    ranked[2].reasons.indexOf("the offered price is within the target") === -1);
  ok("a capacity that does not cover the quantity scores as recorded, not as covering",
    ranked[1].reasons.indexOf("the capacity covers the requested quantity") === -1 &&
    ranked[1].reasons.indexOf("a capacity is recorded") >= 0);
  ok("the engine returns a ranking and never chooses a supplier",
    Object.keys(ranked[0]).indexOf("chosen") === -1);
})();

/* ---- the acquisition register: a discovered lead is never verified; a person
   reviews it, then promotes it into a party (its own verification still ahead) or
   rejects it with a reason ---- */
(async function () {
  let where = "acquisition";
  try {
    const acquisition = require("../server/acquisition.js");
    acquisition.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const trader = { role: "trade", id: "USR-TRADE" };
    const seller = { role: "supplier", id: "USR-S", supplierId: "SUP-1" };
    ok("a lead with no source is not recorded",
      (await acquisition.discover({ kind: "supplier", company: "Anadolu Nuts",
        country: "TR", source: "" }, owner)).ok === false);
    where = "discover";
    const lead = await acquisition.discover({ kind: "supplier", company: "Anadolu Nuts",
      country: "TR", product: "Pistachio kernels", source: "a public trade directory",
      evidence: "a listing page" }, trader);
    ok("a discovered lead is recorded as discovered, never as verified",
      lead.ok === true && lead.lead.status === "discovered" &&
      lead.lead.source === "a public trade directory" &&
      lead.lead.origin === "manual" && lead.lead.registeredBy === "manual" &&
      lead.lead.registrant === "USR-TRADE", lead.error);
    ok("the same company is not registered as a second lead",
      (await acquisition.discover({ kind: "supplier", company: "anadolu nuts",
        country: "TR", source: "another public directory",
        evidence: "a second page" }, trader)).duplicate === true);
    ok("a supplier role records no lead",
      (await acquisition.discover({ kind: "supplier", company: "X Co", country: "TR",
        source: "a directory" }, seller)).ok === false);
    where = "review";
    const reviewed = await acquisition.move({ id: lead.lead.id, status: "reviewed" }, trader);
    ok("a person marks the lead reviewed", reviewed.ok === true &&
      reviewed.lead.status === "reviewed", reviewed.error);
    ok("a rejected lead needs its reason",
      (await acquisition.move({ id: lead.lead.id, status: "rejected", reason: "" },
        trader)).ok === false);
    where = "promote";
    const promoted = await acquisition.promoted({ id: lead.lead.id, by: "owner" }, "SUP-9");
    ok("the lead is promoted to a party record, its own verification still ahead",
      promoted.ok === true && promoted.lead.status === "promoted" &&
      promoted.lead.partyId === "SUP-9");
    ok("a promoted lead is not promoted twice",
      (await acquisition.promoted({ id: lead.lead.id }, "SUP-10")).duplicate === true);
    acquisition.forget();
  } catch (err) {
    ok("the acquisition rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the AI usage ledger and its ceiling: every call costs micro-USD, a period
   with no budget spends nothing, and a call that would pass the ceiling is refused ---- */
(function () {
  const usage = require("../server/aiusage.js");
  const T0 = 1767225600000;
  const DAY = 24 * 60 * 60 * 1000;
  ok("a call's cost is tokens times the price of a thousand, in micro-USD",
    usage.costMicros(1000, 0.003) === 3000 && usage.costMicros(500, 0.002) === 1000);
  ok("a usage row without its model or without a cost is refused",
    usage.row({ tokens: 100, pricePer1k: 0.003 }, T0).ok === false &&
    usage.row({ model: "gpt", tokens: 100 }, T0).ok === false);
  const first = usage.row({ model: "gpt", task: "assistant", tokens: 1000,
    pricePer1k: 0.002 }, T0);
  const second = usage.row({ model: "gpt", tokens: 2000, pricePer1k: 0.002 }, T0 + DAY / 2);
  ok("a usage row names the model, the tokens and the cost in micro-USD",
    first.ok === true && first.row.usdMicros === 2000 && first.row.model === "gpt",
    first.why);
  const entries = [first.row, second.row];
  const today = usage.since(entries, T0 + DAY / 2, DAY);
  ok("the period reads only the rows inside it",
    today.length === 2 && usage.totals(today).usdMicros === 6000 &&
    usage.since(entries, T0 + 2 * DAY, DAY).length === 0);
  ok("no ceiling means no call: the AI spends nothing",
    usage.allowed(entries, { at: T0 + DAY / 2, budgetMicros: 0 }).ok === false &&
    usage.allowed(entries, { at: T0 + DAY / 2 }).ok === false);
  ok("a call below the ceiling is allowed and the rest is named",
    usage.allowed(entries, { at: T0 + DAY / 2, budgetMicros: 20000,
      estimateMicros: 1000 }).ok === true &&
    usage.allowed(entries, { at: T0 + DAY / 2, budgetMicros: 20000,
      estimateMicros: 1000 }).left === 13000);
  ok("a call that would pass the ceiling is refused",
    usage.allowed(entries, { at: T0 + DAY / 2, budgetMicros: 6000,
      estimateMicros: 1 }).ok === false &&
    usage.allowed(entries, { at: T0 + DAY / 2, budgetMicros: 6000,
      estimateMicros: 1 }).why.indexOf("ceiling") >= 0);
})();

/* ---- the assistant is governed: no model call when the owner's ceiling refuses
   it, and with no key set the prepared answer stands without recording a cost ---- */
(async function () {
  let where = "assistant budget";
  try {
    const assistant = require("../server/assistant.js");
    let asked = 0;
    let refused = "";
    try {
      await assistant.chat("What is the pipeline worth?", [], {
        allowed: async function () { asked += 1;
          return { ok: false, why: "the ceiling of the period is reached" }; }
      });
    } catch (err) {
      refused = String((err && err.message) || "");
    }
    ok("the assistant calls no model when the owner's ceiling refuses it",
      asked === 1 && refused.indexOf("budget") >= 0 && refused.indexOf("ceiling") >= 0,
      refused);
    let recorded = 0;
    const answer = await assistant.chat("What is the pipeline worth?", [], {
      allowed: async function () { return { ok: true }; },
      record: async function () { recorded += 1; }
    });
    ok("with the ceiling allowed and no key set, the prepared answer stands and nothing is recorded",
      Boolean(answer && (answer.en || answer.fa)) && recorded === 0);
  } catch (err) {
    ok("the assistant budget rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the logistics register: the chain moves forward, every event says
   simulated or recorded, and delivered or cancelled is final ---- */
(async function () {
  let where = "logistics";
  try {
    const logistics = require("../server/logistics.js");
    logistics.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const seller = { role: "supplier", id: "USR-S", supplierId: "SUP-1" };
    ok("a shipment belongs to a deal and names its origin and destination",
      (await logistics.create({ mode: "sea", origin: "Bandar Abbas",
        destination: "Hamburg", simulated: true }, owner)).ok === false);
    ok("a shipment event must say simulated or recorded",
      (await logistics.create({ dealId: "DEAL-1", mode: "sea", origin: "Bandar Abbas",
        destination: "Hamburg" }, owner)).ok === false);
    const made = await logistics.create({ dealId: "DEAL-1", mode: "sea",
      origin: "Bandar Abbas", destination: "Hamburg", simulated: true }, owner);
    ok("a shipment is booked with its first event, labelled simulated",
      made.ok === true && made.shipment.status === "booked" &&
      made.shipment.events[0].simulated === true && made.shipment.onlySimulated === true,
      made.error);
    ok("a supplier role changes no shipment",
      (await logistics.event({ id: made.shipment.id, code: "in_transit" }, seller))
        .permission === "service:write");
    where = "chain";
    ok("the chain does not jump a step",
      (await logistics.event({ id: made.shipment.id, code: "customs", simulated: false },
        owner)).ok === false);
    const moved = await logistics.event({ id: made.shipment.id, code: "in_transit",
      place: "at sea", simulated: false }, owner);
    ok("a recorded event is counted apart from the simulated ones",
      moved.ok === true && moved.shipment.status === "in_transit" &&
      moved.shipment.simulatedEvents === 1 && moved.shipment.recordedEvents === 1 &&
      moved.shipment.onlySimulated === false, moved.error);
    ok("a delayed shipment needs its reason",
      (await logistics.event({ id: made.shipment.id, code: "delayed",
        simulated: true }, owner)).ok === false);
    await logistics.event({ id: made.shipment.id, code: "customs", simulated: true }, owner);
    const done = await logistics.event({ id: made.shipment.id, code: "delivered",
      simulated: false }, owner);
    ok("the shipment is delivered and nothing moves after it",
      done.ok === true && done.shipment.status === "delivered" &&
      (await logistics.event({ id: made.shipment.id, code: "cancelled",
        reason: "test", simulated: true }, owner)).ok === false);
    logistics.forget();
  } catch (err) {
    ok("the logistics rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the support centre: a ticket of one person, answered and closed with its
   reason; a role without records:all reads and answers only its own ---- */
(async function () {
  let where = "tickets";
  try {
    const tickets = require("../server/tickets.js");
    tickets.forget();
    const supplier = { role: "supplier", id: "USR-S1" };
    const other = { role: "supplier", id: "USR-S2" };
    const owner = { role: "owner", id: "USR-OWNER" };
    ok("a ticket needs its subject and what it is about",
      (await tickets.create({ subject: "", message: "x" }, supplier)).ok === false);
    where = "create";
    const made = await tickets.create({ subject: "Customs delay at Hamburg",
      kind: "complaint", priority: "high", dealId: "DEAL-1",
      message: "The container is held." }, supplier);
    ok("a supplier opens a ticket with its kind and priority",
      made.ok === true && made.ticket.status === "open" &&
      made.ticket.kind === "complaint" && made.ticket.messages.length === 1, made.error);
    where = "reply";
    const reply = await tickets.reply({ id: made.ticket.id, message: "Any update?" }, owner);
    ok("another person answers the ticket and it reads answered",
      reply.ok === true && reply.ticket.status === "answered" &&
      reply.ticket.messages.length === 2, reply.error);
    const listOwn = await tickets.list({ who: supplier });
    const listOther = await tickets.list({ who: other });
    ok("a role without records:all reads only its own ticket",
      listOwn.tickets.length === 1 && listOther.tickets.length === 0);
    ok("another account does not answer this ticket",
      (await tickets.reply({ id: made.ticket.id, message: "hi" }, other)).status === 403);
    ok("another account does not close this ticket",
      (await tickets.close({ id: made.ticket.id, reason: "not mine" }, other)).status === 403);
    ok("closing a ticket needs its reason",
      (await tickets.close({ id: made.ticket.id, reason: "" }, owner)).ok === false);
    where = "close";
    const closed = await tickets.close({ id: made.ticket.id,
      reason: "resolved with the forwarder" }, owner);
    ok("the ticket is closed and takes no reply",
      closed.ok === true && closed.ticket.status === "closed" &&
      (await tickets.reply({ id: made.ticket.id, message: "one more thing" },
        supplier)).ok === false);
    tickets.forget();
  } catch (err) {
    ok("the ticket rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the report's commission truth block: the two totals are shown side by side
   and a difference is counted, never silently replaced ---- */
(function () {
  const report = require("../server/report.js");
  const doc = { deals: [
    { id: "D-1", stage: "contract", value: 1000, commission: 50, fee: 0 },
    { id: "D-2", stage: "contract", value: 2000, commission: 100, fee: 0 },
    { id: "D-3", stage: "lead", value: 500, commission: 25, fee: 0 }
  ] };
  const truths = [
    { dealId: "D-1", source: "cost-file", commission: { value: "60.00", currency: "USD" },
      dealCommission: 50, differs: true },
    { dealId: "D-2", source: "deal-record", commission: { value: "100", currency: "" },
      dealCommission: 100, differs: false },
    { dealId: "D-3", source: "none", commission: null, dealCommission: 25, differs: false }
  ];
  const out = report.summary(doc, { storage: "memory", version: 1 }, truths);
  ok("the report shows the commission truth apart from the raw deal sum, counting conflicts",
    out.deals.commission === 175 && out.commissionTruth.deals === 3 &&
    out.commissionTruth.fromCostFile === 1 && out.commissionTruth.fromDealRecord === 1 &&
    out.commissionTruth.none === 1 && out.commissionTruth.conflicts === 1 &&
    out.commissionTruth.costFileTotal === 60 && out.commissionTruth.dealRecordTotal === 175 &&
    out.commissionTruth.source === "mixed",
    JSON.stringify(out.commissionTruth));
  const csv = report.csv(out);
  ok("the CSV carries the commission truth rows and the conflict count",
    csv.indexOf("commissionTruth,costFileTotal,60") >= 0 &&
    csv.indexOf("commissionTruth,conflicts,1") >= 0);
})();

/* ---- the representative's commission payment: the four simple states, the day
   of settlement read from the ledger's own events, the approved share and the
   real deposit with its receipt. What needs a stored record is exercised over
   HTTP (ownerListsTest); the pure rules and the module's own gate are here. ---- */
(function () {
  const payments = require("../server/payments.js");
  const source = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "payments.js"), "utf8");
  ok("the payment has the four simple states of the owner's policy",
    payments.STATUSES.length === 4 &&
    payments.STATUSES.indexOf("waiting_settlement") !== -1 &&
    payments.STATUSES.indexOf("eligible") !== -1 &&
    payments.STATUSES.indexOf("awaiting_deposit") !== -1 &&
    payments.STATUSES.indexOf("paid") !== -1);
  ok("a share is paid only after settlement and approval, and paid only with the record",
    payments.statusOf(false, true, false) === "waiting_settlement" &&
    payments.statusOf(true, false, false) === "eligible" &&
    payments.statusOf(true, true, false) === "awaiting_deposit" &&
    payments.statusOf(true, true, true) === "paid");
  ok("the day of settlement is read from the ledger's own events, and only when it settled",
    payments.settledAt({ due: 100, events: [
      { kind: "collection", at: 5000, amount: 60 },
      { kind: "collection", at: 9000, amount: 40 }
    ] }) === new Date(9000).toISOString().slice(0, 10) &&
    payments.settledAt({ due: 100, events: [{ kind: "collection", at: 5000, amount: 60 }] }) === "");
  ok("only the owner or a finance role records a payment, and only after the deposit",
    payments.PAYERS.join(",") === "owner,finance" &&
    source.indexOf("only the owner or a finance role records a representative's payment") > 0 &&
    source.indexOf("the deal is not fully settled with IRX") > 0 &&
    source.indexOf("the owner has not approved the reward of this collected income yet") > 0 &&
    source.indexOf("the paid amount is the approved share") > 0);
  ok("the receipt is the image of the real deposit, linked and never changed or deleted",
    source.indexOf("the receipt image is needed") > 0 &&
    source.indexOf("this share is already recorded as paid") > 0 &&
    source.indexOf("this receipt is already attached to another payment") > 0 &&
    source.indexOf("another representative's receipt is not yours to read") > 0 &&
    ["remove", "delete", "edit", "change", "update"].every(function (name) {
      return typeof payments[name] === "undefined";
    }));
})();

/* ---- the Finance page's invoices panel: a view and a form over /api/invoices,
   the draft prefilled from the Commission truth row of the chosen deal, and an
   action offered only where the invoice's own status and the role's right allow
   it. Read from the page's text; the display itself is measured in a browser. ---- */
(function () {
  const page = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-command.html"), "utf8");
  ok("the finance page reads and changes the invoice register through its route",
    page.indexOf("id='invoiceList'") > 0 && page.indexOf("id='invoiceForm'") > 0 &&
    page.indexOf('"/api/invoices"') > 0 && page.indexOf("wireFinance();") > 0);
  ok("the draft is prefilled from the Commission truth row of the chosen deal",
    page.indexOf("commissionTruthRows") > 0 && page.indexOf("INVOICES.truth") > 0 &&
    page.indexOf("invTruth") > 0 && page.indexOf("Prefilled from commission truth") > 0);
  ok("issue and void are offered only where the status and the role allow them",
    page.indexOf("data-inv-issue") > 0 && page.indexOf("data-inv-void") > 0 &&
    page.indexOf('role === "owner"') > 0 && page.indexOf('"cost:write"') > 0);
})();

/* ---- the P1 final report: the file in docs/ read through its own owner route,
   with a button in the reports view and no second copy of the text in the page ---- */
(function () {
  const page = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-command.html"), "utf8");
  const index = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "index.js"), "utf8");
  ok("the P1 final report is in the documents map and read through its own route",
    index.indexOf('"/api/p1-final": "P1-FINAL-REPORT.md"') > 0);
  ok("the reports view opens the P1 final report, and the page keeps no copy of it",
    page.indexOf("data-p1final='1'") > 0 && page.indexOf("[data-p1final]") > 0 &&
    page.indexOf('"/api/p1-final"') > 0 && page.indexOf("P1 FINAL REPORT") === -1);
})();

/* ---- the representative's commission payment on the two pages: the finance
   page lists the shares and records the real deposit with its receipt; the
   representative's own page shows the share, its state and the receipt ---- */
(function () {
  const command = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-command.html"), "utf8");
  const repsPage = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-reps.html"), "utf8");
  ok("the finance page lists the shares and records the deposit with its receipt",
    command.indexOf("id='payoutList'") > 0 && command.indexOf("id='payoutForm'") > 0 &&
    command.indexOf('"/api/rep-payments"') > 0 && command.indexOf("wirePayouts();") > 0 &&
    command.indexOf("id='payReceipt'") > 0 && command.indexOf("FileReader") > 0);
  ok("the finance page shows the four simple states of the owner's policy",
    command.indexOf("Waiting for deal settlement") > 0 &&
    command.indexOf("Eligible for payment") > 0 &&
    command.indexOf("Awaiting company deposit") > 0 &&
    command.indexOf("Paid") > 0);
  ok("the finance page shows the owner's approval of each reward beside the share",
    command.indexOf("Owner's approval") > 0 && command.indexOf("approvedBy") > 0 &&
    command.indexOf("approvedAt") > 0);
  ok("the representative's own page shows the share, its state and the receipt",
    repsPage.indexOf("id=\"myPay\"") > 0 &&
    repsPage.indexOf('ask("/api/rep-payments")') > 0 &&
    repsPage.indexOf("Waiting for deal settlement") > 0 &&
    repsPage.indexOf("Eligible for payment") > 0 &&
    repsPage.indexOf("Awaiting company deposit") > 0 &&
    repsPage.indexOf("Paid") > 0 &&
    repsPage.indexOf("/api/rep-payments?receipt=") > 0);
})();

/* ---- P3: the supplier's own page — sign-in, its own offers from the state the
   server scopes to its supplier id, and shipments only where the role has
   service:read. Read from the page's text; the rows are exercised over HTTP. ---- */
(function () {
  const page = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-supplier.html"), "utf8");
  ok("the supplier page signs in and reads the scoped state and its own offers",
    page.indexOf("/api/auth/login") > 0 && page.indexOf("/api/state") > 0 &&
    page.indexOf("data.offers") > 0 && page.indexOf("/api/auth/me") > 0 &&
    page.indexOf("/api/auth/logout") > 0);
  ok("the supplier page reads shipments only where the role has service:read",
    page.indexOf('indexOf("service:read")') > 0 && page.indexOf("/api/logistics") > 0);
  ok("the supplier page is bilingual and mobile-first",
    page.indexOf("fa:") > 0 && page.indexOf("dir") > 0 &&
    page.indexOf("viewport") > 0 && page.indexOf("grid-template-columns") > 0);
})();

/* ---- P4: meetings — the room, the schedule in each time zone and the free
   translation substitute (pure rules; the room is exercised over HTTP) ---- */
(function () {
  const meetings = require("../server/meetings.js");
  ok("a meeting supports at least ten participants and names its states and invites",
    meetings.MANDATORY_SUPPORTED >= 10 && meetings.MAX_PARTICIPANTS >= 10 &&
    meetings.STATUSES.join(",") === "scheduled,awaiting_owner,held,cancelled" &&
    meetings.INVITE.join(",") === "invited,accepted,declined");
  const slots = meetings.propose({ zones: ["Asia/Tehran", "Europe/Berlin"],
    from: Date.UTC(2026, 11, 16, 0, 0, 0), days: 2 });
  ok("a proposed slot keeps every participant's local hour inside the working window",
    slots.ok === true && slots.slots.length > 0 && slots.slots.every(function (one) {
      return Object.keys(one.locals).every(function (tz) {
        const hour = Number(String(one.locals[tz]).slice(11, 13));
        return hour >= 8 && hour < 19;
      });
    }), String(slots.slots.length));
  const firstBusy = meetings.propose({ zones: ["Asia/Tehran", "Europe/Berlin"],
    from: Date.UTC(2026, 11, 16, 0, 0, 0), days: 2,
    busy: [{ start: slots.slots[0].at, end: slots.slots[0].at + 3600000 }] });
  ok("a busy span removes the slot it covers and keeps every other free",
    firstBusy.ok === true && firstBusy.busy === 1 &&
    firstBusy.slots.length > 0 &&
    firstBusy.slots.every(function (one) {
      return one.at >= slots.slots[0].at + 3600000 ||
        one.at + 3600000 <= slots.slots[0].at;
    }) && firstBusy.slots[0].at > slots.slots[0].at);
  ok("two meetings overlap only when their spans share time, and documents name their kinds",
    meetings.overlaps({ startsAt: Date.UTC(2026, 11, 16, 9, 0, 0), durationMin: 60 },
      { startsAt: Date.UTC(2026, 11, 16, 9, 30, 0), durationMin: 60 }) === true &&
    meetings.overlaps({ startsAt: Date.UTC(2026, 11, 16, 9, 0, 0), durationMin: 60 },
      { startsAt: Date.UTC(2026, 11, 16, 10, 0, 0), durationMin: 60 }) === false &&
    meetings.sharedPeople({ participants: [{ accountId: "USR-A" }, { name: "Guest" }] },
      { participants: [{ accountId: "USR-B" }, { name: "guest" }] }) === true &&
    meetings.sharedPeople({ participants: [{ accountId: "USR-A", name: "Sara" }] },
      { participants: [{ accountId: "USR-B", name: "Sara" }] }) === false &&
    meetings.sharedPeople({ participants: [{ accountId: "USR-A", name: "Sara A" }] },
      { participants: [{ accountId: "USR-A", name: "Sara B" }] }) === true &&
    meetings.sharedPeople({ participants: [{ accountId: "USR-A", name: "Sara" }] },
      { participants: [{ name: "Sara" }] }) === false &&
    meetings.sharedPeople({ participants: [{ name: "Sara" }] },
      { participants: [{ name: "sara" }] }) === true &&
    meetings.samePerson({ accountId: "USR-A", name: "Sara" },
      { accountId: "USR-B", name: "Sara" }) === false &&
    meetings.samePerson({ accountId: "USR-A", name: "Sara" },
      { accountId: "USR-A", name: "Other" }) === true &&
    meetings.sharedPeople({ participants: [{ name: "Guest One" }] },
      { participants: [{ name: "Guest Two" }] }) === false &&
    meetings.DOC_KINDS.join(",") === "minutes,agenda,decision,attachment" &&
    meetings.MAX_DOCS === 20);
  ok("two zones on the same instant show their different local times",
    meetings.localOf(Date.UTC(2026, 11, 16, 12, 0, 0), "UTC") === "2026-12-16 12:00" &&
    meetings.localOf(Date.UTC(2026, 11, 16, 12, 0, 0), "Asia/Tehran") === "2026-12-16 15:30");
  const tr = meetings.translate({ from: "en", to: "fa", text: "price and delivery today" });
  ok("the free translation substitute says what it is and calls no paid service",
    tr.ok === true && tr.method === "glossary" && tr.text.indexOf("قیمت") >= 0 &&
    tr.text.indexOf("تحویل") >= 0 && tr.note.indexOf("not a full automatic translation") >= 0 &&
    meetings.translate({ from: "fr", to: "fa", text: "x" }).ok === false);
})();

/* ---- P4: a sensitive meeting waits for the owner. Created waiting, it takes no
   invitation, no reminder, no answer and no minutes; the owner opens it once, and
   no other role opens it at all. In memory only: no database, no server. ---- */
(async function () {
  const meetings = require("../server/meetings.js");
  try {
    meetings.attach(null);
    meetings.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const manager = { role: "manager", id: "USR-MGR" };
    const sales = { role: "sales", id: "USR-SALES" };
    const at = Date.UTC(2026, 11, 20, 9, 0, 0);
    const made = await meetings.create({ title: "Price for the buyer", startsAt: at,
      timezone: "UTC", durationMin: 45, sensitive: true, who: owner,
      sensitiveReason: "a price is on the table" }, owner);
    ok("a sensitive meeting is created waiting for the owner",
      made.ok === true && made.meeting.status === "awaiting_owner" &&
      made.meeting.sensitive === true && made.meeting.awaitingOwner === true &&
      made.meeting.approval === null &&
      made.audit[0].after.status === "awaiting_owner",
      JSON.stringify([made.error, made.meeting && made.meeting.status]));
    const invite = await meetings.act({ action: "invite", id: made.meeting.id,
      who: owner, participants: [{ name: "Guest", tz: "Europe/Berlin" }] });
    ok("a meeting that waits for the owner takes no invitation",
      invite.ok === false && invite.status === 409 && invite.awaitingOwner === true,
      invite.error || "accepted");
    const remind = await meetings.act({ action: "remind", id: made.meeting.id, who: owner });
    ok("a meeting that waits for the owner sends no reminder",
      remind.ok === false && remind.status === 409, remind.error || "accepted");
    const minutes = await meetings.act({ action: "minutes", id: made.meeting.id,
      who: owner, minutes: "nothing to record yet" });
    ok("a meeting that waits for the owner records no minutes",
      minutes.ok === false && minutes.status === 409, minutes.error || "accepted");
    const byManager = await meetings.act({ action: "approve", id: made.meeting.id,
      who: manager });
    ok("the manager does not open a sensitive meeting",
      byManager.ok === false && byManager.status === 403, byManager.error || "accepted");
    const bySales = await meetings.act({ action: "approve", id: made.meeting.id,
      who: sales });
    ok("a sales account does not open a sensitive meeting",
      bySales.status === 403, bySales.error || "accepted");
    const opened = await meetings.act({ action: "approve", id: made.meeting.id,
      who: owner, note: "the owner read the price" });
    ok("the owner opens the sensitive meeting once, with its note",
      opened.ok === true && opened.meeting.status === "scheduled" &&
      opened.meeting.awaitingOwner === false &&
      opened.meeting.approval && opened.meeting.approval.by === "USR-OWNER" &&
      opened.meeting.approval.note === "the owner read the price",
      JSON.stringify([opened.error, opened.meeting && opened.meeting.approval]));
    const twice = await meetings.act({ action: "approve", id: made.meeting.id, who: owner });
    ok("an approved meeting is not opened a second time",
      twice.ok === false && twice.status === 409, twice.error || "accepted");
    const invited = await meetings.act({ action: "invite", id: made.meeting.id,
      who: owner, participants: [{ name: "Guest", tz: "Europe/Berlin" }] });
    ok("once opened, the meeting takes its invitation",
      invited.ok === true && invited.added === 1, invited.error || "refused");
    const plain = await meetings.create({ title: "Weekly desk", startsAt: at,
      timezone: "UTC", who: owner }, owner);
    const approvePlain = await meetings.act({ action: "approve", id: plain.meeting.id,
      who: owner });
    ok("a meeting that is not sensitive needs no approval",
      plain.ok === true && plain.meeting.status === "scheduled" &&
      plain.meeting.sensitive === false && approvePlain.ok === false &&
      approvePlain.status === 400, approvePlain.error || "accepted");
  } finally {
    meetings.forget();
  }
})();

/* ---- round 61: calendar-aware meeting scheduling and its authorized documents.
   A busy span of the same people removes a slot; moving onto another meeting of
   the same people is refused with that meeting named and free slots offered;
   only the company roles that write add or remove a document, the documents are
   read only through the meeting by the company readers and its participants,
   and a sensitive meeting that waits takes no document until the owner opens it. ---- */
(async function () {
  const meetings = require("../server/meetings.js");
  try {
    meetings.attach(null);
    meetings.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const partner = { role: "supplier", id: "USR-P1", supplierId: "SUP-1" };
    const stranger = { role: "supplier", id: "USR-P9", supplierId: "SUP-9" };
    const at = Date.UTC(2026, 11, 20, 9, 0, 0);
    const madeA = await meetings.create({ title: "Calendar A", startsAt: at,
      timezone: "UTC", durationMin: 60, who: owner, participants: [
        { name: "Partner One", tz: "Europe/Berlin", accountId: "USR-P1" }] }, owner);
    const aId = String((madeA.meeting && madeA.meeting.id) || "");
    const madeB = await meetings.create({ title: "Calendar B", startsAt: at,
      timezone: "UTC", durationMin: 60, who: owner,
      participants: [{ name: "Partner One", tz: "Europe/Berlin", accountId: "USR-P1" }] }, owner);
    const bId = String((madeB.meeting && madeB.meeting.id) || "");
    ok("a created meeting reports the other meeting of its people and the free slots beside it",
      madeA.ok === true && madeB.ok === true &&
      madeB.conflicts.length === 1 && madeB.conflicts[0].id === aId &&
      madeB.alternatives.length > 0 &&
      madeA.meeting.docs.length === 0 && madeB.meeting.docs.length === 0,
      JSON.stringify([madeB.conflicts, madeB.alternatives.length]));
    const suggested = await meetings.suggest({ id: aId, who: owner, days: 2,
      from: at }, owner);
    const suggestedOther = await meetings.suggest({ id: aId, who: stranger, days: 2,
      from: at }, stranger);
    const suggestedMissing = await meetings.suggest({ id: "MTG-NONE", who: owner }, owner);
    ok("calendar-aware slots avoid the busy meeting of the same people and a stranger gets none",
      suggested.ok === true && suggested.busy >= 1 && suggested.slots.length > 0 &&
      suggested.slots.every(function (one) {
        return one.at >= at + 3600000 || one.end <= at;
      }) &&
      suggestedOther.status === 403 && suggestedMissing.status === 404,
      JSON.stringify([suggested.busy, suggested.slots.length, suggestedOther.status]));
    const clash = await meetings.act({ action: "reschedule", id: bId,
      startsAt: at + 1800000, durationMin: 60, who: owner }, owner);
    const moved = await meetings.act({ action: "reschedule", id: bId,
      startsAt: at + 3 * 3600000, durationMin: 60, who: owner }, owner);
    const rescheduleGone = await meetings.act({ action: "reschedule", id: bId,
      startsAt: at + 4 * 3600000, who: partner }, partner);
    ok("moving a meeting onto another meeting of its people is refused with alternatives, and a free time moves it",
      clash.ok === false && clash.status === 409 && clash.conflict === true &&
      clash.conflicts.some(function (one) { return one.id === aId; }) &&
      clash.alternatives.length > 0 &&
      moved.ok === true && moved.meeting.startsAt === at + 3 * 3600000 &&
      moved.meeting.durationMin === 60 && moved.meeting.startsAt !== at &&
      rescheduleGone.status === 403,
      JSON.stringify([clash.status, moved.ok, rescheduleGone.status]));
    const docMade = await meetings.act({ action: "doc-add", id: aId, who: owner,
      title: "Board minutes", kind: "minutes", text: "The parties agreed on 20 t." }, owner);
    const docBadKind = await meetings.act({ action: "doc-add", id: aId, who: owner,
      title: "Bad kind", kind: "video", text: "x" }, owner);
    const docNoText = await meetings.act({ action: "doc-add", id: aId, who: owner,
      title: "No text", kind: "note", text: "" }, owner);
    const docNoTitle = await meetings.act({ action: "doc-add", id: aId, who: owner,
      title: " ", kind: "minutes", text: "x" }, owner);
    const docByPartner = await meetings.act({ action: "doc-add", id: aId, who: partner,
      title: "Partner doc", kind: "attachment", text: "not allowed" }, partner);
    const readPartner = await meetings.read({ id: aId, who: partner });
    const readStranger = await meetings.read({ id: aId, who: stranger });
    ok("only the company attaches a document, and the participant reads it through the meeting while a stranger reads none",
      docMade.ok === true && docMade.document.id === "MDOC-1" &&
      docMade.document.kind === "minutes" &&
      docBadKind.status === 400 && docNoText.status === 400 && docNoTitle.status === 400 &&
      docByPartner.status === 403 &&
      readPartner.ok === true && readPartner.meeting.docs.length === 1 &&
      readPartner.meeting.docs[0].title === "Board minutes" &&
      readPartner.meeting.docs[0].text === "The parties agreed on 20 t." &&
      readPartner.meeting.docs[0].by === "USR-OWNER" &&
      readStranger.status === 403,
      JSON.stringify([docMade.error, docBadKind.status, docByPartner.status,
        readPartner.status, readStranger.status]).slice(0, 200));
    const docRemoveByPartner = await meetings.act({ action: "doc-remove", id: aId,
      docId: "MDOC-1", who: partner }, partner);
    const docRemove = await meetings.act({ action: "doc-remove", id: aId,
      docId: "MDOC-1", who: owner }, owner);
    const docRemoveAgain = await meetings.act({ action: "doc-remove", id: aId,
      docId: "MDOC-1", who: owner }, owner);
    const waitingSensitive = await meetings.create({ title: "Waiting calendar",
      startsAt: at + 6 * 3600000, timezone: "UTC", sensitive: true, who: owner }, owner);
    const waitDoc = await meetings.act({ action: "doc-add", id: waitingSensitive.meeting.id,
      title: "Early doc", kind: "attachment", text: "not yet", who: owner }, owner);
    await meetings.act({ action: "approve", id: waitingSensitive.meeting.id, who: owner }, owner);
    const openedDoc = await meetings.act({ action: "doc-add", id: waitingSensitive.meeting.id,
      title: "Opened doc", kind: "decision", text: "the decision after opening", who: owner }, owner);
    ok("a waiting sensitive meeting takes no document until the owner opens it, and a removed document is gone",
      docRemoveByPartner.status === 403 && docRemove.ok === true &&
      docRemove.meeting.docs.length === 0 && docRemoveAgain.status === 404 &&
      waitDoc.status === 409 && waitDoc.awaitingOwner === true &&
      openedDoc.ok === true && openedDoc.meeting.docs.length === 1 &&
      openedDoc.meeting.docs[0].kind === "decision",
      JSON.stringify([docRemoveByPartner.status, docRemove.status,
        docRemoveAgain.status, waitDoc.status, openedDoc.status]));
    meetings.forget();
  } catch (err) {
    ok("the meeting calendar and documents rules failed (" + err.message + ")", false);
  }
})();

/* ---- P4: the meetings page over the real route: create, invite, answer, join
   and leave, remember, cancel with its reason, minutes, schedule and the free
   glossary with its limit said ---- */
(function () {
  const page = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-meetings.html"), "utf8");
  ok("the meetings page creates, invites, answers, joins, reminds, records and cancels through the real route",
    page.indexOf('"/api/meetings"') > 0 && page.indexOf('action: "create"') > 0 &&
    page.indexOf('action: "invite"') > 0 && page.indexOf('action: "respond"') > 0 &&
    page.indexOf("data-act='join'") > 0 && page.indexOf("data-act='leave'") > 0 &&
    page.indexOf("data-act='remind'") > 0 && page.indexOf('action: "minutes"') > 0 &&
    page.indexOf('action: "cancel"') > 0);
  ok("the meetings page offers the schedule and the free glossary with its limit said",
    page.indexOf('action: "propose"') > 0 && page.indexOf('action: "translate"') > 0 &&
    page.indexOf("not a full automatic translation") > 0 && page.indexOf("no paid service") > 0);
  ok("the meetings page is bilingual, RTL/LTR and mobile-first",
    page.indexOf("fa:") > 0 && page.indexOf("dir") > 0 && page.indexOf("viewport") > 0 &&
    page.indexOf("grid-template-columns") > 0);
  /* A sensitive meeting is created waiting and only the owner opens it: the box
     says so before the form is sent, the card says it waits, and the opening act
     is offered to the owner alone. */
  ok("the meetings page offers the sensitive flag and the owner's own opening act",
    page.indexOf("id='mSensitive'") > 0 && page.indexOf("sensitive: Boolean(") > 0 &&
    page.indexOf("data-approve=") > 0 && page.indexOf('action: "approve"') > 0 &&
    page.indexOf("S.me.role === \"owner\"") > 0 &&
    page.indexOf("data-sensitive='1'") > 0);
  ok("the meetings page attaches an authorized document, moves a meeting and names the meeting in the slots",
    page.indexOf("mDocForm") > 0 && page.indexOf('action: "doc-add"') > 0 &&
    page.indexOf('action: "doc-remove"') > 0 && page.indexOf('action: "reschedule"') > 0 &&
    page.indexOf("data-doc-rm") > 0 && page.indexOf("data-move") > 0 &&
    page.indexOf("slMeet") > 0 && page.indexOf("mDocKind") > 0 &&
    page.indexOf("docsT") > 0 && page.indexOf("rescheduleTo") > 0);
})();

/* ---- the invoice register: draft → issued → paid, payments tied to the collection
   event, never over the invoice, never the same payment twice, void is the owner's ---- */
(async function () {
  let where = "invoices";
  try {
    const invoices = require("../server/invoices.js");
    invoices.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const finance = { role: "finance", id: "USR-F" };
    const sales = { role: "sales", id: "USR-S" };
    ok("an invoice needs a deal, a currency and an amount",
      (await invoices.create({ dealId: "", currency: "USD", amount: 100 }, finance)).ok === false);
    const made = await invoices.create({ dealId: "DEAL-1", currency: "USD", amount: 2500,
      dueDate: "2026-03-01" }, finance);
    ok("an invoice is created as a draft", made.ok === true &&
      made.invoice.status === "draft", made.error);
    ok("a draft invoice takes no payment",
      (await invoices.pay({ id: made.invoice.id, paymentId: "P-0", amount: 100,
        ref: "R", eventId: "M-1" }, finance)).ok === false);
    where = "issue";
    const issued = await invoices.issue({ id: made.invoice.id }, finance);
    ok("a draft invoice is issued once", issued.ok === true &&
      issued.invoice.status === "issued");
    where = "pay";
    const first = await invoices.pay({ id: made.invoice.id, paymentId: "P-1", amount: 1000,
      ref: "R-1", eventId: "M-1" }, finance);
    ok("a partial payment is counted and the balance stands",
      first.ok === true && first.invoice.status === "partially_paid" &&
      first.invoice.paid === 1000 && first.invoice.balance === 1500, first.error);
    ok("the same payment twice is refused",
      (await invoices.pay({ id: made.invoice.id, paymentId: "P-1", amount: 1000,
        ref: "R-1", eventId: "M-1" }, finance)).duplicate === true);
    ok("payments never exceed the invoice",
      (await invoices.pay({ id: made.invoice.id, paymentId: "P-2", amount: 2000,
        ref: "R-2", eventId: "M-2" }, finance)).ok === false);
    ok("a payment names the collection-ledger event it came from",
      (await invoices.pay({ id: made.invoice.id, paymentId: "P-3", amount: 500,
        ref: "R-3" }, finance)).ok === false);
    const paid = await invoices.pay({ id: made.invoice.id, paymentId: "P-4", amount: 1500,
      ref: "R-4", eventId: "M-2" }, finance);
    ok("the invoice is paid when the payments reach its amount",
      paid.ok === true && paid.invoice.status === "paid" && paid.invoice.balance === 0);
    ok("a paid invoice is not voided",
      (await invoices.voidInvoice({ id: made.invoice.id, reason: "test" }, owner)).ok === false);
    where = "void";
    const draft = await invoices.create({ dealId: "DEAL-2", currency: "USD", amount: 500 },
      finance);
    ok("only the owner voids an invoice, with its reason",
      (await invoices.voidInvoice({ id: draft.invoice.id, reason: "duplicate" },
        finance)).permission === "cost:final" &&
      (await invoices.voidInvoice({ id: draft.invoice.id, reason: "" }, owner)).ok === false &&
      (await invoices.voidInvoice({ id: draft.invoice.id, reason: "duplicate" },
        owner)).ok === true);
    ok("a seller may not read or create invoices",
      (await invoices.list({ who: sales })).permission === "cost:read" &&
      (await invoices.create({ dealId: "D", currency: "USD", amount: 10 },
        sales)).permission === "cost:write");
    invoices.forget();
  } catch (err) {
    ok("the invoice rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- P1 isolation for the four owner-scoped lists: deals, tasks, messages,
   contacts. A row belongs to one account id; another account never sees or changes
   it; a row with no owner is seen only by a role that reads every row; and the
   stamp puts the caller's account id on a new row. ---- */
(function () {
  const scope = require("../server/scope.js");
  const A = scope.person({ id: "USR-A", role: "sales" });
  const B = scope.person({ id: "USR-B", role: "sales" });
  const boss = scope.person({ id: "USR-OWNER", role: "owner" });
  const rows = [
    { id: "D-1", ownerId: "USR-A", stage: "contract" },
    { id: "D-2", ownerId: "USR-B", stage: "contract" },
    { id: "D-3", stage: "lead" }
  ];
  ["deals", "tasks", "messages", "contacts", "rfqs", "buyers", "suppliers",
    "alerts", "intake", "units", "products", "channels"].forEach(function (list) {
    const visA = scope.visible(A, list, rows);
    const visB = scope.visible(B, list, rows);
    ok("another account reads only its own row in " + list,
      visA.ok === true && visB.ok === true &&
      visA.rows.every(function (one) { return one.ownerId === "USR-A" || one.id === "D-1"; }) &&
      visB.rows.every(function (one) { return one.ownerId === "USR-B" || one.id === "D-2"; }) &&
      visA.rows.some(function (one) { return one.id === "D-1"; }) &&
      visB.rows.some(function (one) { return one.id === "D-2"; }) &&
      !visA.rows.some(function (one) { return one.id === "D-2"; }) &&
      !visB.rows.some(function (one) { return one.id === "D-1"; }) &&
      visA.rows.length === 1, list + " rows " + visA.rows.length);
    ok("a row with no owner is withheld from a scoped account in " + list,
      !visA.rows.some(function (one) { return one.id === "D-3"; }));
    ok("the owner reads every row of " + list,
      scope.visible(boss, list, rows).rows.length === 3);
  });
  const ownDeal = { id: "D-1", ownerId: "USR-A", lostReason: "", status: "open" };
  const otherDeal = { id: "D-2", ownerId: "USR-B", lostReason: "", status: "open" };
  const doc = { deals: [ownDeal, otherDeal], tasks: [{ id: "T-1", ownerId: "USR-B", status: "open" }] };
  ok("an account cannot advance or lose another account's deal",
    scope.checkChange(A, { type: "deal-advance", id: "D-2" }, doc).ok === false &&
    scope.checkChange(A, { type: "deal-lost", id: "D-2", tasks: [] }, doc).ok === false &&
    scope.checkChange(A, { type: "deal-advance", id: "D-1" }, doc).ok === true);
  ok("a deal-lost naming another account's task is refused",
    scope.checkChange(A, { type: "deal-lost", id: "D-1", tasks: ["T-1"] }, doc).ok === false);
  const fresh = { id: "D-9", stage: "lead" };
  scope.stamp(A, "deals", fresh);
  ok("a new row is stamped with the account that made it",
    fresh.ownerId === "USR-A" && scope.mine(A, "deals", fresh) === true &&
    scope.mine(B, "deals", fresh) === false);
  const kept = { id: "D-8", ownerId: "USR-B" };
  scope.stamp(A, "deals", kept);
  ok("a row that already carries its owner keeps it", kept.ownerId === "USR-B");
  /* The trash is a whole copy of the row: the person is the `ownerId` inside the
     copy, so an account reads and restores what it deleted and never another
     account's item or a legacy item with no owner. */
  const basket = [
    { id: "TR-1", kind: "contact", record: { id: "C-1", ownerId: "USR-A" } },
    { id: "TR-2", kind: "contact", record: { id: "C-2", ownerId: "USR-B" } },
    { id: "TR-3", kind: "message", record: { id: "M-1" } }
  ];
  const trashA = scope.visible(A, "trash", basket);
  ok("an account reads only the trash of what it deleted",
    trashA.ok === true && trashA.rows.length === 1 && trashA.rows[0].id === "TR-1");
  ok("a legacy trashed item with no owner is read by the owner only",
    scope.visible(A, "trash", basket).rows.every(function (one) { return one.id !== "TR-3"; }) &&
    scope.visible(boss, "trash", basket).rows.length === 3);
  ok("an account restores its own trashed contact and never another's",
    scope.checkChange(A, { type: "contact-back", id: "TR-1" }, { trash: basket }).ok === true &&
    scope.checkChange(A, { type: "contact-back", id: "TR-2" }, { trash: basket }).ok === false &&
    scope.checkChange(A, { type: "contact-back", id: "TR-3" }, { trash: basket }).ok === false);
  ok("an account edits its own contact and never another account's",
    scope.checkChange(A, { type: "contact-edit", id: "C-1" },
      { contacts: [{ id: "C-1", ownerId: "USR-A" }] }).ok === true &&
    scope.checkChange(A, { type: "contact-edit", id: "C-2" },
      { contacts: [{ id: "C-2", ownerId: "USR-B" }] }).ok === false &&
    scope.checkChange(A, { type: "contact-edit", id: "C-3" },
      { contacts: [{ id: "C-3" }] }).ok === false);
})();

/* ---- P1 durable ownership: writeOwner keeps the owner in meta in the same
   transaction, removes it when the row has none, and readOwnerIndex reads it back ---- */
(async function () {
  try {
    const dbRules = require("../server/db.js");
    const calls = [];
    const client = { query: async function (sql, params) {
      calls.push({ sql: String(sql), params: params || [] });
      return { rows: [] };
    } };
    await dbRules.writeOwner(client, "deals", { id: "D-1", ownerId: "USR-A" });
    await dbRules.writeOwner(client, "tasks", { id: "T-1", ownerId: "" });
    const put = calls.filter(function (one) {
      return one.sql.indexOf("insert into meta") === 0;
    })[0];
    const del = calls.filter(function (one) {
      return one.sql.indexOf("delete from meta") === 0;
    })[0];
    ok("the owner of a deal is kept in meta in the same transaction as the row",
      Boolean(put) && put.params[0] === "irx:own:deals:D-1" &&
      JSON.parse(put.params[1]).ownerId === "USR-A" &&
      JSON.parse(put.params[1]).table === "deals", put ? put.params[0] : "no insert");
    ok("a row with no owner has its meta key removed, not left stale",
      Boolean(del) && del.params[0] === "irx:own:tasks:T-1");
    const pool = { query: async function () {
      return { rows: [
        { key: "irx:own:deals:D-1",
          value: JSON.stringify({ table: "deals", id: "D-1", ownerId: "USR-A" }) },
        { key: "irx:own:messages:M-9",
          value: JSON.stringify({ table: "messages", id: "M-9", ownerId: "USR-B" }) },
        { key: "irx:own:contacts:C-1", value: "not json" }
      ] };
    } };
    const index = await dbRules.readOwnerIndex(pool);
    ok("the owner payload is read back per list and an unreadable value is ignored",
      index["deals:D-1"] === "USR-A" && index["messages:M-9"] === "USR-B" &&
      Object.keys(index).length === 2);
  } catch (err) {
    ok("the durable ownership rules failed (" + err.message + ")", false);
  }
})();

/* ---- round 62: the invoice cheques — registered with their number, bank, real
   due date and amount; a pending cheque reserves the balance; clearing names the
   collection event and becomes a payment; bouncing names its reason; the hand
   that records is not the one that confirms, and the same cheque is settled once. */
(async function () {
  const invoices = require("../server/invoices.js");
  try {
    invoices.attach(null);
    invoices.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const trade = { role: "trade", id: "USR-TRADE" };
    const finance = { role: "finance", id: "USR-FIN" };
    const made = await invoices.create({ dealId: "DEAL-CHQ", currency: "USD",
      amount: 100000, dueDate: "2027-01-10" }, trade);
    const invId = String((made.invoice && made.invoice.id) || "");
    const draftChq = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-1",
      bank: "Bank Melli", dueDate: "2027-01-05", amount: 40000 }, trade);
    await invoices.issue({ id: invId }, trade);
    const badDate = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-BAD",
      bank: "Bank Melli", dueDate: "2027-02-30", amount: 10000 }, trade);
    const chq1 = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-1",
      bank: "Bank Melli", dueDate: "2027-01-05", amount: 40000 }, trade);
    const chq1Id = String((chq1.cheque && chq1.cheque.id) || "");
    const dup = await invoices.chequeAdd({ id: invId, chequeNo: "chq-1",
      bank: "bank melli", dueDate: "2027-01-06", amount: 10000 }, trade);
    const over = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-OVER",
      bank: "Bank Melli", dueDate: "2027-01-06", amount: 70000 }, trade);
    const clearByTrade = await invoices.chequeClear({ id: invId, chequeId: chq1Id,
      eventId: "COL-1" }, trade);
    const chq2 = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-2",
      bank: "Bank Saderat", dueDate: "2027-01-08", amount: 20000 }, owner);
    const bounceNo = await invoices.chequeBounce({ id: invId,
      chequeId: chq2.cheque.id }, finance);
    const bounce = await invoices.chequeBounce({ id: invId,
      chequeId: chq2.cheque.id, reason: "the bank returned it" }, finance);
    const cleared = await invoices.chequeClear({ id: invId, chequeId: chq1Id,
      eventId: "COL-CHQ-1" }, finance);
    const clearTwice = await invoices.chequeClear({ id: invId, chequeId: chq1Id,
      eventId: "COL-CHQ-2" }, finance);
    const pending = await invoices.chequeAdd({ id: invId, chequeNo: "CHQ-3",
      bank: "Bank Sepah", dueDate: "2027-01-09", amount: 10000 }, trade);
    const voidPending = await invoices.voidInvoice({ id: invId,
      reason: "not yet" }, owner);
    const bouncePending = await invoices.chequeBounce({ id: invId,
      chequeId: pending.cheque.id, reason: "settled another way" }, owner);
    const after = await invoices.load(invId);
    ok("an invoice cheque keeps its number, bank, due date and amount, reserves the balance and settles once",
      draftChq.status === 400 && badDate.status === 400 && chq1.ok === true &&
      chq1.cheque.status === "pending" && chq1.invoice.pendingCheques === 40000 &&
      dup.duplicate === true && over.status === 400 && clearByTrade.status === 403 &&
      bounceNo.status === 400 && bounce.ok === true && bounce.cheque.status === "bounced" &&
      bounce.cheque.reason === "the bank returned it" && cleared.ok === true &&
      cleared.invoice.paid === 40000 && cleared.invoice.status === "partially_paid" &&
      cleared.invoice.pendingCheques === 0 &&
      cleared.invoice.payments.some(function (p) {
        return p.id === cleared.paymentId && p.method === "cheque" &&
          p.eventId === "COL-CHQ-1" && p.amount === 40000;
      }) &&
      cleared.invoice.cheques.filter(function (c) { return c.id === chq1Id; })[0].status === "cleared" &&
      clearTwice.duplicate === true && pending.ok === true &&
      voidPending.status === 400 && bouncePending.ok === true &&
      after && after.cheques.length === 3 &&
      invoices.CHEQUE_STATUSES.join(",") === "pending,cleared,bounced",
      JSON.stringify([draftChq.status, badDate.status, dup.status, over.status,
        clearByTrade.status, bounceNo.status, clearTwice.status,
        voidPending.status]).slice(0, 200));
    invoices.forget();
  } catch (err) {
    ok("the invoice cheque rules failed (" + err.message + ")", false);
  }
})();

/* ---- every page's own script parses and a hidden button stays hidden: the
   meetings page had one parenthesis too many (its script died at parse time, so a
   signed-out visitor saw a blank page and the Sign out button) — the build
   compiles each inline script of every irx page, and the three pages with a
   hidden Sign out make the attribute win over the .btn flex box ---- */
(function () {
  const fs = require("fs");
  const nodePath = require("path");
  const root = nodePath.join(__dirname, "..");
  const names = fs.readdirSync(root).filter(function (name) {
    return /^irx.*\.html$/.test(name);
  });
  const broken = [];
  names.forEach(function (name) {
    const page = fs.readFileSync(nodePath.join(root, name), "utf8");
    const pattern = /<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g;
    let match;
    while ((match = pattern.exec(page))) {
      if (!match[1].trim()) continue;
      try { new Function(match[1]); } catch (err) { broken.push(name + ": " + err.message); }
    }
  });
  ok("every page's own script parses", broken.length === 0, broken.join(" | "));
  ok("a hidden button stays hidden although .btn is a flex box",
    ["irx-meetings.html", "irx-supplier.html", "irx-portal.html"].every(function (name) {
      const page = fs.readFileSync(nodePath.join(root, name), "utf8");
      return page.indexOf(".btn[hidden] { display:none; }") > 0;
    }));
})();

/* ---- OD-18: one company one record in the central registry: the duplicate
   check (definite, probable, new), the manager's review, the categories and the
   scopes, the representative's activity (never an attribution), the validation
   and the claim that stops two simultaneous registrations ---- */
(async function () {
  let where = "registry";
  try {
    const registry = require("../server/registry.js");
    const acquisition = require("../server/acquisition.js");
    const sourcefetch = require("../server/sourcefetch.js");
    const parties = require("../server/parties.js");
    const rewards = require("../server/rewards.js");
    ok("a name is one key: the legal form and the case do not split it",
      registry.normalName("Khorasan Saffron Co. Ltd.") === "khorasan saffron" &&
      registry.normalName("KHORASAN SAFFRON LLC") === "khorasan saffron" &&
      registry.normalName("شركت نمونه") === registry.normalName("شرکت نمونه") &&
      registry.normalName(undefined) === "");
    ok("two names with a small change of order share their words",
      registry.tokensOf("Gulf Foods Trading").join(" ") ===
      registry.tokensOf("Foods Trading Gulf").join(" ") &&
      registry.tokensOf("Solo").length === 0);
    ok("a domain is the host only, and never the path of a page",
      registry.domainOf("https://WWW.Example.com/path?q=1") === "example.com" &&
      registry.domainOf("sales@example.org") === "example.org" &&
      registry.domainOf("not a host") === "");

    const existing = [
      { id: "BUY-1", kind: "buyer", company: "Khorasan Saffron Co. Ltd.", country: "IR",
        website: "https://khorasan-saffron.com", registeredBy: "ai",
        registryIds: ["IR-123456"], products: ["Saffron Negin"] },
      { id: "SUP-2", kind: "supplier", company: "Gulf Foods Trading", country: "AE",
        registeredBy: "manager" },
      { id: "SUP-3", kind: "supplier", company: "Anatolia Nuts", country: "TR",
        registeredBy: "representative" }
    ];
    const reg = { parties: existing, leads: [] };
    ok("a small change of the name or another country is still probable, not bypassed",
      registry.classify({ company: "Khorasan Saffron", country: "TR" }, reg).state === "probable" &&
      registry.classify({ company: "KHORASAN SAFFRON LLC", country: "IR" }, reg).state === "definite");
    ok("the same website domain is a definite duplicate, whatever the name",
      registry.classify({ company: "Another Name", country: "DE",
        website: "https://www.khorasan-saffron.com/" }, reg).state === "definite");
    ok("the same registry or trade id is a definite duplicate",
      registry.classify({ company: "Another Name", country: "DE",
        registryIds: ["ir 123456"] }, reg).state === "definite" &&
      registry.classify({ company: "Unrelated Entity", country: "DE",
        registryIds: ["254900BLYIXBFFRLUJ90"] }, { parties: [{ id: "SUP-LEI",
          company: "A Different Entity", country: "IR",
          registryIds: ["254900BLYIXBFFRLUJ90"] }], leads: [] }).state === "definite");
    ok("the same words in another order are probable, not a new company",
      registry.classify({ company: "Trading Gulf Foods", country: "OM" }, reg).state === "probable");
    ok("a known relationship to a registered company is probable",
      registry.classify({ company: "New Nameless", country: "DE",
        relatedTo: ["SUP-3"] }, reg).state === "probable");
    ok("a new company in a new country is new",
      registry.classify({ company: "Baltic Timber AB", country: "SE" }, reg).state === "new");
    ok("a company AI or the manager registered earns no representative commission",
      registry.mayAttribute({ registeredBy: "ai" }).ok === false &&
      registry.mayAttribute({ registeredBy: "manager" }).ok === false &&
      registry.mayAttribute({ registeredBy: "representative" }).ok === true &&
      registry.mayAttribute({ registeredBy: "owner" }).ok === true);

    acquisition.forget(); parties.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const manager = { role: "manager", id: "USR-M" };
    const rep = { role: "sales", id: "USR-S", repId: "REP-1" };
    const trader = { role: "trade", id: "USR-T" };

    where = "registry-check";
    const fresh = await parties.create({ kind: "buyer", company: "Khorasan Saffron Co",
      country: "IR", website: "https://khorasan-saffron.com", registeredBy: "ai" }, owner);
    ok("a new company is registered with who registered it", fresh.ok === true &&
      fresh.party.registeredBy === "ai", fresh.error);
    const checkOne = await acquisition.check({ company: "Khorasan Saffron LLC",
      country: "TR" }, trader, await parties.every());
    ok("the check before registration names a probable duplicate",
      checkOne.ok === true && checkOne.state === "probable" &&
      checkOne.reasons.length > 0, checkOne.reasons.join("; "));

    where = "probable";
    const probable = await parties.create({ kind: "supplier", company: "Khorasan Saffron Co",
      country: "TR" }, rep);
    ok("a probable duplicate waits for the manager, with no party made",
      probable.ok === false && probable.probable === true && probable.status === 202 &&
      probable.review && probable.review.status === "pending", probable.error);
    ok("no party is made by a probable duplicate", (await parties.every()).length === 1,
      (await parties.every()).length);
    ok("only the manager decides the review",
      (await acquisition.reviewDecide({ id: probable.review.id, decision: "approved" },
        rep)).permission === "party:write" &&
      (await acquisition.reviewDecide({ id: probable.review.id, decision: "approved" },
        manager)).ok === true);
    ok("a review is decided once",
      (await acquisition.reviewDecide({ id: probable.review.id, decision: "rejected",
        reason: "late" }, manager)).duplicate === true);
    const byReview = await parties.create({ kind: "supplier", company: "Khorasan Saffron Co",
      country: "TR", reviewId: probable.review.id }, rep);
    ok("an approved review registers the company",
      byReview.ok === true && byReview.party.status === "registered" &&
      byReview.party.registeredBy === "representative", byReview.error);
    ok("a review registers one company only",
      (await parties.create({ kind: "buyer", company: "Other Co", country: "DE",
        reviewId: probable.review.id }, rep)).status === 404);

    where = "discovery";
    const leadNew = await acquisition.discover({ kind: "supplier", company: "Baltic Timber AB",
      country: "SE", source: "a public trade directory", evidence: "the directory page",
      category: "forwarder", website: "https://baltic-timber.se", products: ["Timber"],
      confidence: 80 }, trader, await parties.every());
    ok("a new company is discovered unverified, with its category, source and confidence",
      leadNew.ok === true && leadNew.lead.validation.status === "unverified" &&
      leadNew.lead.category === "forwarder" && leadNew.lead.group === "transport" &&
      leadNew.lead.validation.confidence === 80 && leadNew.lead.sourceHistory.length === 1,
      leadNew.error);
    ok("a manual record is no AI discovery and no representative's introduction",
      leadNew.lead.origin === "manual" && leadNew.lead.registeredBy === "manual" &&
      leadNew.lead.sourceId === "" && leadNew.lead.registrant === "USR-T", leadNew.error);
    ok("a category not in the list is refused",
      (await acquisition.discover({ kind: "buyer", company: "X Co", country: "DE",
        source: "a directory", evidence: "a page", category: "not_a_category" },
        trader)).ok === false);
    const probableLead = await acquisition.discover({ kind: "supplier",
      company: "Khorasan Saffron Co", country: "DE", source: "a directory",
      evidence: "a directory page" }, trader, await parties.every());
    ok("a probable lead goes to the manager, not to the register",
      probableLead.ok === false && probableLead.probable === true &&
      probableLead.status === 202 && (await acquisition.every()).every(function (one) {
        return one.company !== "Khorasan Saffron Co" || one.country !== "DE";
      }), probableLead.error);
    const againLead = await acquisition.discover({ kind: "supplier",
      company: "Khorasan Saffron Co", country: "DE", source: "another directory",
      evidence: "another page" }, trader, await parties.every());
    ok("a second probable attempt answers with the review already waiting",
      againLead.probable === true && againLead.review.id === probableLead.review.id,
      againLead.error);

    where = "validation";
    const flagged0 = await acquisition.validate({ id: leadNew.lead.id, status: "flagged",
      note: "the source is old" }, manager);
    ok("the manager marks a record incomplete or old, with its note",
      flagged0.ok === true && flagged0.lead.validation.status === "flagged", flagged0.error);
    ok("a representative does not validate a record",
      (await acquisition.validate({ id: leadNew.lead.id, status: "confirmed" }, rep))
        .permission === "party:write");
    ok("the manager confirms the checked source, with its confidence",
      (await acquisition.validate({ id: leadNew.lead.id, status: "confirmed",
        confidence: 90, note: "checked the page" }, owner)).lead.validation.status === "confirmed");
    ok("a second source is kept in the history, not written over the first",
      (await acquisition.move({ id: leadNew.lead.id, status: "reviewed",
        source: "the association register", sourceUrl: "https://assoc.se/list" }, trader))
        .lead.sourceHistory[0].source === "the association register");

    where = "categories";
    ok("a representative adds no category",
      (await acquisition.category({ key: "rail_operator", group: "transport",
        en: "Rail operator" }, rep)).permission === "party:write");
    ok("the manager adds a category, and the list is not closed",
      (await acquisition.category({ key: "rail_operator", group: "transport",
        en: "Rail operator", fa: "اپراتور ریلی" }, manager)).ok === true &&
      (await acquisition.categoryList({ who: owner })).categories.some(function (one) {
        return one.key === "rail_operator" && one.builtin === false;
      }));
    ok("a built-in category is not rewritten by the manager",
      (await acquisition.category({ key: "buyer", group: "trade", en: "X" },
        manager)).ok === false);
    ok("the manager sets a search scope of countries and categories",
      (await acquisition.scope({ name: "Iran to Europe", countries: ["IR", "DE"],
        categories: ["buyer", "rail_operator"] }, manager)).ok === true &&
      (await acquisition.scopeList({ who: owner })).scopes.length >= 1);
    ok("a scope with an unknown category is refused",
      (await acquisition.scope({ name: "Bad", categories: ["nothing"] },
        manager)).ok === false);

    where = "activity";
    const partyFor = (await parties.every())[0];
    const act = await acquisition.activity({ partyId: partyFor.id,
      note: "A new office in Tehran", source: "the company's news page",
      evidence: "a news item" }, rep, partyFor);
    ok("a representative's supplementary information is a new activity, not an attribution",
      act.ok === true && act.activity.partyId === partyFor.id &&
      act.activity.repId === "REP-1" && act.activity.status === "submitted" &&
      act.note.indexOf("no commission") > 0, act.error);
    ok("an account with no representative linked records no activity",
      (await acquisition.activity({ partyId: partyFor.id, note: "No rep linked here",
        source: "a news page", repId: "REP-9" }, { role: "sales", id: "USR-S2" },
        partyFor)).permission === "records:own");
    ok("the manager reviews the activity once",
      (await acquisition.activityReview({ id: act.activity.id, status: "reviewed" },
        manager)).ok === true &&
      (await acquisition.activityReview({ id: act.activity.id, status: "rejected" },
        manager)).duplicate === true);

    where = "simultaneous";
    parties.forget(); acquisition.forget();
    const both = await Promise.all([
      parties.create({ kind: "buyer", company: "Parallel Trading Co", country: "AE" }, owner),
      parties.create({ kind: "buyer", company: "parallel trading", country: "AE" }, owner)
    ]);
    const made0 = both.filter(function (one) { return one.ok === true; });
    const held0 = both.filter(function (one) { return one.ok === false; });
    ok("two simultaneous registrations of one company make one record, not two",
      made0.length === 1 && held0.length === 1 && held0[0].duplicate === true &&
      (await parties.every()).length === 1, "made " + made0.length + ", held " + held0.length);
    const leadsBoth = await Promise.all([
      acquisition.discover({ kind: "supplier", company: "Parallel Steel Co", country: "TR",
        source: "a directory", evidence: "a directory page" }, trader),
      acquisition.discover({ kind: "supplier", company: "parallel steel", country: "TR",
        source: "another directory", evidence: "another page" }, trader)
    ]);
    const leadMade = leadsBoth.filter(function (one) { return one.ok === true; });
    ok("two simultaneous discoveries of one company make one lead, not two",
      leadMade.length === 1 && (await acquisition.every()).length === 1,
      "made " + leadMade.length + ", leads " + (await acquisition.every()).length);
    parties.forget(); acquisition.forget();

    /* ---- OD-19: the register of discovery sources: the free and proposed
       sources, the owner's approval, the page on the source's domain, the
       fetch reports, the pause and resume, and the old records ---- */
    where = "sources";
    const sourceList0 = await acquisition.sourcesList({ who: owner });
    ok("the source register lists the built-in sources, every one proposed until the owner approves",
      sourceList0.ok === true && sourceList0.sources.length >= 30 &&
      sourceList0.sources.every(function (one) { return one.builtin === true; }) &&
      sourceList0.sources.every(function (one) { return one.status === "proposed"; }) &&
      sourceList0.sources.some(function (one) { return one.id === "gleif" &&
        one.access === "free_open" && one.needsOwnerApproval === false; }) &&
      sourceList0.sources.some(function (one) { return one.id === "google" &&
        one.access === "paid" && one.needsOwnerApproval === true && one.why.length > 10; }),
      sourceList0.error);
    ok("every source names its domain, access, groups and countries, and who needs the owner's approval",
      sourceList0.sources.every(function (one) {
        return registry.domainOf(one.domain) === one.domain &&
          ["free_open", "free_key", "terms_review", "paid"].indexOf(one.access) !== -1 &&
          one.groups.length > 0 && one.groups.every(function (g) {
            return ["trade", "transport", "service"].indexOf(g) !== -1;
          }) &&
          one.countries.length > 0 && one.countries.every(function (c) {
            return c === "*" || /^[A-Z]{2}$/.test(c);
          }) &&
          (one.access === "free_open"
            ? one.needsOwnerApproval === false
            : one.needsOwnerApproval === true && one.why.length > 5);
      }));
    ok("the source register covers all three groups, every country and single countries",
      ["trade", "transport", "service"].every(function (g) {
        return sourceList0.sources.some(function (one) { return one.groups.indexOf(g) !== -1; });
      }) &&
      sourceList0.sources.some(function (one) { return one.countries.indexOf("*") !== -1; }) &&
      sourceList0.sources.some(function (one) { return one.countries.indexOf("GB") !== -1; }) &&
      sourceList0.sources.filter(function (one) { return one.access === "free_open"; }).length >= 3 &&
      sourceList0.sources.filter(function (one) { return one.access === "paid"; }).length >= 2);
    ok("the register list carries the sources too",
      (await acquisition.list({ who: owner })).sources.length === sourceList0.sources.length);
    ok("a representative reads the source register but saves none",
      (await acquisition.sourcesList({ who: rep })).ok === true &&
      (await acquisition.sourceSave({ key: "local_chamber", name: "Isfahan Chamber",
        domain: "chamber.example", groups: ["trade"], access: "free_open" }, rep))
        .permission === "party:write");
    ok("a supplier account reads no discovery source",
      (await acquisition.sourcesList({ who: { role: "supplier", id: "USR-SUP" } })).status === 403);
    ok("the manager does not rewrite a built-in source",
      (await acquisition.sourceSave({ key: "gleif", name: "GLEIF again",
        domain: "gleif.org", groups: ["trade"], access: "free_open" }, manager)).ok === false);

    where = "source-save";
    const custom = await acquisition.sourceSave({ key: "local_chamber",
      name: "Isfahan Chamber of Commerce", domain: "https://www.chamber.example/directory",
      countries: ["ir"], groups: ["trade", "service"], access: "free_open" }, manager);
    ok("the manager adds a source of the register, proposed and uncollected",
      custom.ok === true && custom.source.id === "local_chamber" &&
      custom.source.domain === "chamber.example" && custom.source.builtin === false &&
      custom.source.status === "proposed" && custom.source.needsOwnerApproval === false &&
      custom.source.countries.indexOf("IR") !== -1 && custom.source.groups.length === 2,
      custom.error);
    ok("a source that is not open data names why the owner's approval is needed",
      (await acquisition.sourceSave({ key: "paid_list", name: "Paid list",
        domain: "list.example", groups: ["trade"], access: "terms_review" }, manager)).ok === false);
    ok("a source with an unknown access, group, country, domain or key is refused",
      (await acquisition.sourceSave({ key: "bad_access", name: "Bad", domain: "bad.example",
        groups: ["trade"], access: "free" }, manager)).ok === false &&
      (await acquisition.sourceSave({ key: "bad_group", name: "Bad", domain: "bad.example",
        groups: ["travel"], access: "free_open" }, manager)).ok === false &&
      (await acquisition.sourceSave({ key: "bad_country", name: "Bad", domain: "bad.example",
        countries: ["Iran"], groups: ["trade"], access: "free_open" }, manager)).ok === false &&
      (await acquisition.sourceSave({ key: "bad_domain", name: "Bad", domain: "not a host",
        groups: ["trade"], access: "free_open" }, manager)).ok === false &&
      (await acquisition.sourceSave({ key: "x", name: "Bad", domain: "bad.example",
        groups: ["trade"], access: "free_open" }, manager)).ok === false);

    where = "source-approval";
    ok("no record is made from a source the owner has not approved",
      (await acquisition.discover({ kind: "supplier", company: "Chamber Steel Co",
        country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://chamber.example/members/steel",
        evidence: "the directory entry" }, trader, await parties.every())).status === 403);
    ok("a discovery naming an unknown source is refused",
      (await acquisition.discover({ kind: "supplier", company: "Chamber Steel Co",
        country: "IR", sourceId: "no_such_source",
        sourceUrl: "https://chamber.example/members/steel",
        evidence: "a page" }, trader, await parties.every())).status === 404);
    ok("only the owner approves a source, and once",
      (await acquisition.sourceApprove({ id: "local_chamber", decision: "approved" },
        manager)).permission === "party:write" &&
      (await acquisition.sourceApprove({ id: "local_chamber", decision: "approved" },
        owner)).ok === true &&
      (await acquisition.sourceApprove({ id: "local_chamber", decision: "approved" },
        owner)).duplicate === true);
    ok("a rejected source names its reason",
      (await acquisition.sourceApprove({ id: "local_chamber", decision: "rejected" },
        owner)).ok === false);

    where = "source-discover";
    const fromSource = await acquisition.discover({ kind: "supplier",
      company: "Chamber Steel Co", country: "IR", sourceId: "local_chamber",
      sourceUrl: "https://chamber.example/members/steel",
      evidence: "the directory entry" }, trader, await parties.every());
    ok("an approved source registers the record with its source, page and evidence",
      fromSource.ok === true && fromSource.lead.sourceId === "local_chamber" &&
      fromSource.lead.source === "Isfahan Chamber of Commerce" &&
      fromSource.lead.sourceHistory[0].sourceId === "local_chamber" &&
      fromSource.lead.evidence === "the directory entry", fromSource.error);
    ok("a page outside the domain of the source is refused",
      (await acquisition.discover({ kind: "supplier", company: "Other Chamber Co",
        country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://elsewhere.example/page", evidence: "a page" }, trader)).ok === false &&
      (await acquisition.discover({ kind: "supplier", company: "Other Chamber Co",
        country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://chamber.example.evil.test/x", evidence: "a page" },
        trader)).ok === false);
    ok("a discovery from a registered source names its page and its evidence",
      (await acquisition.discover({ kind: "supplier", company: "Other Chamber Co",
        country: "IR", sourceId: "local_chamber", evidence: "a page" }, trader)).ok === false &&
      (await acquisition.discover({ kind: "supplier", company: "Other Chamber Co",
        country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://chamber.example/members/other" }, trader)).ok === false);
    ok("a subdomain of the source is on its domain",
      (await acquisition.discover({ kind: "supplier", company: "Sub Chamber Co",
        country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://members.chamber.example/x", evidence: "a page" },
        trader)).ok === true);

    where = "source-pause";
    ok("a paused source is not collected from, and resumes to its approved state",
      (await acquisition.sourceState({ id: "local_chamber", decision: "paused",
        reason: "the robots file refused the robot" }, manager)).source.status === "paused" &&
      (await acquisition.discover({ kind: "supplier", company: "Paused Chamber Co",
        country: "IR", sourceId: "local_chamber", sourceUrl: "https://chamber.example/x",
        evidence: "a page" }, trader)).status === 403 &&
      (await acquisition.sourceState({ id: "local_chamber", decision: "resumed" },
        manager)).source.status === "approved" &&
      (await acquisition.sourceState({ id: "local_chamber", decision: "paused" },
        manager)).ok === false &&
      (await acquisition.sourceState({ id: "local_chamber", decision: "resumed" },
        manager)).duplicate === true);

    where = "source-report";
    const reportAt = Date.now() - 200 * 86400000;
    const reported = await acquisition.sourceReport({ id: "local_chamber", ok: false,
      code: "403", note: "the site refused the robot", at: reportAt }, manager);
    ok("a failed fetch is reported with its code and kept on the source",
      reported.ok === true && reported.source.lastError.indexOf("403") === 0 &&
      reported.source.errorCount === 1 && reported.source.lastFetchAt === reportAt &&
      reported.source.status === "approved", reported.error);
    ok("a failed fetch with no code is refused",
      (await acquisition.sourceReport({ id: "local_chamber", ok: false }, manager)).ok === false);
    ok("a working fetch clears the error and is counted",
      (await acquisition.sourceReport({ id: "local_chamber", ok: true,
        note: "12 companies" }, manager)).source.lastError === "" &&
      (await acquisition.sourceReport({ id: "local_chamber", ok: true },
        manager)).source.okCount === 2);
    ok("a supplier account reports no fetch",
      (await acquisition.sourceReport({ id: "local_chamber", ok: true },
        { role: "supplier", id: "USR-SUP" })).permission === "party:write");

    where = "source-stale";
    const oldLead = fromSource.lead.id;
    const staleOld = await acquisition.stale({ who: manager, days: 180,
      now: Date.now() + 200 * 86400000 });
    ok("an old record and an old fetched source are listed for a new check",
      staleOld.ok === true &&
      staleOld.leads.some(function (one) { return one.id === oldLead; }) &&
      staleOld.sources.some(function (one) { return one.id === "local_chamber"; }) &&
      staleOld.sources.every(function (one) { return one.lastFetchAt > 0; }),
      staleOld.error);
    ok("no record is old when it was just checked",
      (await acquisition.stale({ who: manager })).leads.every(function (one) {
        return one.id !== oldLead;
      }));

    /* ---- OD-19, round 32: a manual entry against a source discovery, the
       controlled real recheck, the prepared free-source tests, the
       statistics and the anti-forging rules ---- */
    where = "duplicates-round32";
    ok("an alias, a shared domain and a different registry id still name one company",
      registry.classify({ company: "A Brand New Name", country: "TR",
        aliases: ["Khorasan Saffron Co"] }, reg).state === "probable" &&
      registry.classify({ company: "A Brand New Name", country: "DE",
        website: "https://www.khorasan-saffron.com", registryIds: ["IR-999999"] },
        reg).state === "definite" &&
      registry.classify({ company: "A Brand New Name", country: "DE",
        registryIds: ["IR-123456"] }, reg).state === "definite");
    const twoSources = await acquisition.sourceSave({ key: "second_source",
      name: "Second Source", domain: "second.example", groups: ["trade"],
      access: "free_open" }, manager);
    ok("one company discovered from two sources makes one record, not two",
      twoSources.ok === true &&
      (await acquisition.sourceApprove({ id: "second_source", decision: "approved" },
        owner)).ok === true &&
      (await acquisition.discover({ kind: "supplier", company: "Chamber Steel Co",
        country: "IR", sourceId: "second_source",
        sourceUrl: "https://second.example/steel",
        evidence: "the second directory" }, trader)).duplicate === true &&
      (await acquisition.every()).filter(function (one) {
        return registry.normalName(one.company) === "chamber steel";
      }).length === 1);

    where = "manual-origin";
    ok("a manual record without evidence is refused",
      (await acquisition.discover({ kind: "supplier", company: "No Evidence Co",
        country: "IR", source: "a directory" }, trader)).ok === false);
    ok("a manual record without a registrant is refused",
      (await acquisition.discover({ kind: "supplier", company: "No Registrant Co",
        country: "IR", source: "a directory", evidence: "a page" },
        { role: "trade" })).ok === false);
    ok("a manual record cannot claim the source origin",
      (await acquisition.discover({ kind: "supplier", company: "Claimed Source Co",
        country: "IR", source: "a directory", evidence: "a page",
        origin: "source" }, trader)).ok === false);
    const manual = await acquisition.discover({ kind: "supplier",
      company: "Bazaar Handmade Rugs Co", country: "IR",
      source: "the bazaar's public listing", evidence: "a photo of the listing",
      registeredBy: "ai" }, trader);
    ok("a manual record is registered by manual, whatever the body claims",
      manual.ok === true && manual.lead.origin === "manual" &&
      manual.lead.registeredBy === "manual" && manual.lead.registrant === "USR-T" &&
      manual.lead.sourceId === "", manual.error);
    ok("a manual record is no introduction: the policy refuses a commission for it",
      registry.mayAttribute({ registeredBy: "manual" }).ok === false &&
      registry.mayAttribute({ registeredBy: "manual" }).blocked === true &&
      registry.REGISTERED_BY.indexOf("manual") !== -1 &&
      registry.ORIGINS.join(",") === "source,manual");
    ok("a manual record is judged once, as any other",
      (await acquisition.discover({ kind: "supplier", company: "Bazaar Handmade Rugs Co",
        country: "IR", source: "another list", evidence: "a page" }, trader)).duplicate === true);

    where = "manual-promote";
    ok("a promotion naming a lead of another company is refused",
      (await parties.create({ kind: "supplier", company: "Another Company Here",
        country: "IR", fromLead: manual.lead.id }, owner)).ok === false &&
      (await parties.create({ kind: "supplier", company: "Bazaar Handmade Rugs Co",
        country: "IR", fromLead: "LEAD-NOT-THERE" }, owner)).status === 404);
    await acquisition.move({ id: manual.lead.id, status: "reviewed" }, trader);
    const manualParty = await parties.create({ kind: "supplier",
      company: "Bazaar Handmade Rugs Co", country: "IR",
      registeredBy: "ai", fromLead: manual.lead.id }, owner);
    ok("a company promoted from a manual record keeps that it was entered by hand",
      manualParty.ok === true && manualParty.party.registeredBy === "manual",
      manualParty.error);
    const T0 = 1767225600000;
    const manualReward = rewards.reward({ income: { id: "INC-MANUAL-1",
      kind: "commission", currency: "USD", collected: 100000, actual: true,
      at: T0 + 86400000 }, ownerApproved: true,
      attributions: [{ repId: "REP-1", side: "supplier", approvedAt: T0,
        evidenced: true, partyId: manualParty.party.id }],
      registry: [{ id: manualParty.party.id, registeredBy: "manual" }] });
    ok("a manual record earns no representative commission",
      manualReward.ok === false && manualReward.blocked === true &&
      manualReward.why.indexOf("by hand") >= 0, manualReward.why);
    ok("a genuine introduction of a company a representative registered is still rewarded",
      (function () {
        const allowed = rewards.reward({ income: { id: "INC-REP-1", kind: "commission",
          currency: "USD", collected: 100000, actual: true, at: T0 + 86400000 },
          ownerApproved: true,
          attributions: [{ repId: "REP-1", side: "supplier", approvedAt: T0,
            evidenced: true, registeredBy: "representative" }] });
        return allowed.ok === true;
      })());
    ok("a manual record cannot be given a sourceId or an origin to earn one",
      (await acquisition.discover({ kind: "supplier", company: "Forged Origin Co",
        country: "IR", sourceId: "local_chamber", origin: "manual",
        sourceUrl: "https://chamber.example/x", evidence: "a page" }, trader)).ok === false &&
      (await acquisition.discover({ kind: "supplier", company: "Forged Source Co",
        country: "IR", sourceId: "local_chamber", source: "GLEIF LEI records",
        sourceUrl: "https://chamber.example/x", evidence: "a page" }, trader)).ok === false);
    const promoteLead = await acquisition.discover({ kind: "supplier",
      company: "Simultaneous Promotion Co", country: "OM",
      source: "a public list", evidence: "a page" }, trader);
    await acquisition.move({ id: promoteLead.lead.id, status: "reviewed" }, trader);
    const promotions = await Promise.all([
      parties.create({ kind: "supplier", company: "Simultaneous Promotion Co",
        country: "OM", fromLead: promoteLead.lead.id }, owner),
      parties.create({ kind: "supplier", company: "Simultaneous Promotion Co",
        country: "OM", fromLead: promoteLead.lead.id }, owner)
    ]);
    const madePromotions = promotions.filter(function (one) { return one.ok === true; });
    ok("one lead is promoted once, also when two promotions arrive together",
      madePromotions.length === 1 && promotions.filter(function (one) {
        return one.ok === false && one.duplicate === true;
      }).length === 1 &&
      (await parties.every()).filter(function (one) {
        return registry.normalName(one.company) === "simultaneous promotion";
      }).length === 1,
      "made " + madePromotions.length);
    ok("a promotion keeps the lead's own origin, whatever the body claims",
      madePromotions.length === 1 && madePromotions[0].party.registeredBy === "manual");

    where = "discovery-stats";
    const stats0 = (await acquisition.sourcesList({ who: owner })).stats;
    ok("only records from a source approved now count as automatic discoveries",
      stats0.total === 4 && stats0.automatic === 2 && stats0.manual === 2 &&
      stats0.fromSourceNotApproved === 0 && stats0.byOrigin.source === 2 &&
      stats0.byOrigin.manual === 2 && stats0.bySource.local_chamber === 2,
      JSON.stringify(stats0));
    ok("the list carries the same statistics",
      (await acquisition.list({ who: owner })).stats.automatic === 2 &&
      (await acquisition.statistics()).stats.total === 4);
    const pausedForStats = await acquisition.sourceState({ id: "local_chamber",
      decision: "paused", reason: "a check of the discovery statistics" }, manager);
    const statsPaused = (await acquisition.sourcesList({ who: owner })).stats;
    ok("a paused source's records are counted apart, never as automatic discoveries",
      pausedForStats.ok === true && statsPaused.automatic === 0 &&
      statsPaused.fromSourceNotApproved === 2 && statsPaused.manual === 2 &&
      (await acquisition.sourceState({ id: "local_chamber", decision: "resumed" },
        manager)).source.status === "approved");

    where = "recheck-fetch";
    const answer = function (status, type, body, extra) {
      const all = Object.assign({ "content-type": type }, extra || {});
      return { status: status, headers: { get: function (name) {
        const key = String(name).toLowerCase();
        return Object.prototype.hasOwnProperty.call(all, key) ? String(all[key]) : "";
      } }, text: async function () { return String(body); } };
    };
    const pageText = function (name, extra) {
      return "<html><head><title>" + name + "</title></head><body><h1>" + name +
        "</h1><p>Member directory page.</p>" + (extra || "") + "</body></html>";
    };
    let tick = Date.now() + 10000;
    const clock = function () { return tick; };
    /* A stand-in DNS for the tests: every host answers with one public
       address; the address guard of the fetch is proved below on its own. */
    const resolvePublic = async function () {
      return [{ address: "93.184.216.34", family: 4 }];
    };
    resolvePublic.resolve = resolvePublic;
    const steelPage = function () { return answer(200, "text/html; charset=utf-8",
      pageText("Chamber Steel Co", "<p>Melting and rolling steel.</p>")); };
    const check1 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: steelPage, clock: clock, resolve: resolvePublic });
    ok("a recheck fetches the page and finds the company on it",
      check1.ok === true && check1.checked === true && check1.result === "fetched" &&
      check1.check.hash.length >= 16 && check1.check.bytes > 0 &&
      check1.check.matched === true && check1.check.matchedBy === "name" &&
      check1.check.http === 200 && check1.lead.lastCheckedAt === tick &&
      check1.lead.status === "discovered" &&
      check1.lead.validation.status === "unverified" &&
      check1.source.lastFetchAt === tick && check1.source.lastError === "",
      check1.error || JSON.stringify(check1.check));
    ok("a check never writes over the first source, its page or its evidence",
      check1.lead.source === "Isfahan Chamber of Commerce" &&
      check1.lead.sourceUrl === "https://chamber.example/members/steel" &&
      check1.lead.evidence === "the directory entry" &&
      check1.lead.sourceHistory.length === 1 && check1.lead.checks.length === 1,
      JSON.stringify(check1.lead.sourceHistory));
    tick += 3000;
    const check2 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: steelPage, clock: clock, resolve: resolvePublic });
    ok("a page that did not change is recorded as the same",
      check2.ok === true && check2.checked === true && check2.result === "same" &&
      check2.check.hash === check1.check.hash && check2.check.changed === false,
      check2.result);
    tick += 3000;
    const changedPage = function () { return answer(200, "text/html",
      pageText("Chamber Steel Co", "<p>A new page since the last check.</p>")); };
    const check3 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: changedPage, clock: clock, resolve: resolvePublic });
    ok("a changed page is recorded as changed, with its new hash",
      check3.ok === true && check3.result === "changed" && check3.check.changed === true &&
      check3.check.hash !== check1.check.hash &&
      check3.lead.sourceHash === check3.check.hash &&
      check3.lead.source === "Isfahan Chamber of Commerce", check3.result);
    tick += 3000;
    const check4 = await acquisition.recheck({ id: oldLead,
      sourceUrl: "https://members.chamber.example/steel", note: "the member page" }, manager,
      { transport: changedPage, clock: clock, resolve: resolvePublic });
    ok("a new page is added to the history and the first one stays in it",
      check4.ok === true && check4.checked === true &&
      check4.lead.sourceHistory[0].sourceUrl === "https://members.chamber.example/steel" &&
      check4.lead.sourceHistory[check4.lead.sourceHistory.length - 1].sourceUrl ===
        "https://chamber.example/members/steel" &&
      check4.lead.sourceUrl === "https://chamber.example/members/steel", check4.error);
    const limited = await acquisition.recheck({ id: oldLead }, manager,
      { transport: changedPage, clock: clock, resolve: resolvePublic });
    ok("a second fetch of the same source in the minimum interval is refused",
      limited.ok === false && limited.status === 429 && limited.retryAfterMs > 0);
    tick += 3000;
    const otherPage = function () { return answer(200, "text/html",
      pageText("Some Other Company")); };
    const check5 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: otherPage, clock: clock, resolve: resolvePublic });
    ok("a page that does not name the company is not found, not verified",
      check5.ok === true && check5.checked === true && check5.result === "not_found" &&
      check5.check.matched === false && check5.lead.validation.status === "unverified" &&
      check5.lead.status === "discovered", check5.result);
    const goodAt = check5.lead.lastCheckedAt;
    tick += 3000;
    const binaryPage = function () { return answer(200, "application/octet-stream", "bin"); };
    const check6 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: binaryPage, clock: clock, resolve: resolvePublic });
    ok("an answer of an unexpected type is recorded as invalid content, not a check",
      check6.ok === true && check6.checked === false && check6.result === "invalid" &&
      check6.check.code === "content_type" && check6.lead.lastCheckedAt === goodAt &&
      check6.lead.validation.status === "unverified" &&
      check6.source.lastError.indexOf("content_type") === 0, check6.source.lastError);
    tick += 3000;
    const hugePage = function () { return answer(200, "text/html",
      "<html>" + "x".repeat(210000) + "</html>"); };
    const check7 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: hugePage, clock: clock, resolve: resolvePublic });
    ok("a page larger than the cap is refused as too large, not read",
      check7.ok === true && check7.checked === false && check7.result === "invalid" &&
      check7.check.code === "too_large" && check7.lead.lastCheckedAt === goodAt);
    tick += 3000;
    const gonePage = function () { return answer(404, "text/html", "not found"); };
    const check8 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: gonePage, clock: clock, resolve: resolvePublic });
    ok("a removed page is recorded as gone, and the record is not updated",
      check8.ok === true && check8.checked === false && check8.result === "gone" &&
      check8.check.http === 404 && check8.lead.lastCheckedAt === goodAt &&
      check8.source.lastError.indexOf("gone") === 0);
    tick += 3000;
    const blockedPage = function () { return answer(403, "text/html", "no"); };
    const check9 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: blockedPage, clock: clock, resolve: resolvePublic });
    ok("a page that refuses the fetch is recorded as blocked",
      check9.ok === true && check9.result === "blocked" && check9.check.http === 403);
    tick += 3000;
    const timedOut = function () {
      return Promise.reject(Object.assign(new Error("timed out"), { name: "TimeoutError" }));
    };
    const check10 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: timedOut, clock: clock, resolve: resolvePublic });
    ok("a fetch that times out is recorded as a timeout, not a check",
      check10.ok === true && check10.checked === false && check10.result === "timeout" &&
      check10.check.code === "timeout" && check10.lead.lastCheckedAt === goodAt);
    tick += 3000;
    const offline = function () {
      return Promise.reject(Object.assign(new Error("getaddrinfo ENOTFOUND"),
        { code: "ENOTFOUND" }));
    };
    const check11 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: offline, clock: clock, resolve: resolvePublic });
    ok("a network error is recorded, and the day of the last real check does not move",
      check11.ok === true && check11.result === "unavailable" &&
      check11.check.code === "network" && check11.lead.lastCheckedAt === goodAt);
    tick += 3000;
    let hops = 0;
    const redirectPage = function () {
      hops += 1;
      if (hops === 1) return Promise.resolve(answer(302, "text/html", "",
        { location: "https://members.chamber.example/moved" }));
      return Promise.resolve(answer(200, "text/html", pageText("Chamber Steel Co")));
    };
    const check12 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: redirectPage, clock: clock, resolve: resolvePublic });
    ok("a redirect on the domain of the source is followed and checked",
      check12.ok === true && check12.checked === true && hops === 2 &&
      check12.check.url === "https://members.chamber.example/moved",
      check12.check ? check12.check.url : check12.error);
    /* The ceiling is 12 fetches of one source per UTC day. The checks above
       have used the twelve; the redirect-off-domain check continues on the
       next day rather than weakening the ceiling. */
    tick = (Math.floor(tick / 86400000) + 1) * 86400000 + 3000;
    let lost = 0;
    const offDomain = function () {
      lost += 1;
      return Promise.resolve(answer(302, "text/html", "",
        { location: "https://elsewhere.example/page" }));
    };
    const check13 = await acquisition.recheck({ id: oldLead }, manager,
      { transport: offDomain, clock: clock, resolve: resolvePublic });
    ok("a redirect off the domain of the source is refused before it is followed",
      check13.ok === true && check13.checked === false && check13.result === "blocked" &&
      check13.check.code === "redirect_off_domain" && lost === 1);
    ok("a check of a manual record has no source to fetch",
      (await acquisition.recheck({ id: manual.lead.id }, manager,
        { transport: steelPage, clock: clock, resolve: resolvePublic })).ok === false);
    ok("a recheck is the owner's or the manager's act only",
      (await acquisition.recheck({ id: oldLead }, trader,
        { transport: steelPage, clock: clock, resolve: resolvePublic })).permission === "party:write" &&
      (await acquisition.recheck({ id: oldLead }, { role: "supplier", id: "USR-SUP" }))
        .permission === "party:write");
    ok("a recheck does not change the source of a record",
      (await acquisition.recheck({ id: oldLead, sourceId: "wikidata" }, manager,
        { transport: steelPage, clock: clock, resolve: resolvePublic })).ok === false);
    ok("a page off the domain of the source is refused before any fetch",
      (await acquisition.recheck({ id: oldLead, sourceUrl: "https://elsewhere.example/x" },
        manager, { transport: steelPage, clock: clock, resolve: resolvePublic })).ok === false);

    where = "probe";
    const gleifJson = JSON.stringify({ data: [{ type: "fuzzycompletions",
      attributes: { value: "Maersk A/S" },
      relationships: { "lei-records": { data: { id: "254900BLYIXBFFRLUJ90" } } } }] });
    const apiAnswer = function (body) {
      return function () { return Promise.resolve(answer(200, "application/json", body)); };
    };
    ok("the prepared queries are fixed templates with the name only",
      sourcefetch.probeUrl("gleif", "Maersk").indexOf("https://api.gleif.org/api/v1/lei-records?filter%5Bentity.legalName%5D=") === 0 &&
      sourcefetch.probeUrl("wikidata", "Maersk").indexOf("https://www.wikidata.org/w/api.php?") === 0 &&
      sourcefetch.probeUrl("overpass", "Maersk").indexOf("https://overpass-api.de/api/interpreter?data=") === 0 &&
      sourcefetch.probeUrl("nominatim", "Maersk").indexOf("https://nominatim.openstreetmap.org/search?q=") === 0 &&
      decodeURIComponent(sourcefetch.probeUrl("overpass", 'Maersk"]["office"];out;'))
        .indexOf(";out;") === -1 &&
      decodeURIComponent(sourcefetch.probeUrl("nominatim", 'Maersk&limit=100&foo=bar'))
        .indexOf("&limit=100") === -1 &&
      sourcefetch.probeUrl("local_chamber", "Maersk") === "" &&
      sourcefetch.probeUrl("gleif", "") === "");
    ok("a source the owner has not approved runs no prepared test",
      (await acquisition.probe({ sourceId: "gleif", name: "Maersk" }, manager,
        { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic })).status === 403);
    ok("a representative runs no prepared test",
      (await acquisition.probe({ sourceId: "gleif", name: "Maersk" }, trader,
        { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic })).permission === "party:write");
    ok("the owner approves gleif, wikidata and overpass for the prepared tests",
      (await acquisition.sourceApprove({ id: "gleif", decision: "approved" }, owner)).ok === true &&
      (await acquisition.sourceApprove({ id: "wikidata", decision: "approved" }, owner)).ok === true &&
      (await acquisition.sourceApprove({ id: "overpass", decision: "approved" }, owner)).ok === true);
    tick += 3000;
    const probed = await acquisition.probe({ sourceId: "gleif", name: "Maersk" }, manager,
      { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic });
    ok("the prepared test of GLEIF reads one query and returns its candidates, writing no lead",
      probed.ok === true && probed.probed === true && probed.count === 1 &&
      probed.candidates[0].name === "Maersk A/S" &&
      probed.candidates[0].lei === "254900BLYIXBFFRLUJ90" &&
      probed.candidates[0].registryIds[0] === "254900BLYIXBFFRLUJ90" &&
      probed.candidates[0].identityHint === "legal_entity" &&
      probed.candidates[0].incomplete === true &&
      probed.candidates[0].reviewFlags.indexOf("registration_status_missing") >= 0 &&
      probed.duplicateCheck === "complete" &&
      probed.candidates[0].sourceUrl.indexOf("api.gleif.org") > 0 &&
      (await acquisition.every()).every(function (one) { return one.company !== "Maersk A/S"; }),
      probed.error || JSON.stringify(probed.candidates));
    ok("a second fetch of the same source in the minimum interval is refused",
      (await acquisition.probe({ sourceId: "gleif", name: "Maersk" }, manager,
        { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic })).status === 429);
    tick += 3000;
    const wikidataJson = JSON.stringify({ search: [{ id: "Q18224", label: "Maersk",
      description: "Global logistics company" }] });
    const probedW = await acquisition.probe({ sourceId: "wikidata", name: "Maersk" }, manager,
      { transport: apiAnswer(wikidataJson), clock: clock, resolve: resolvePublic });
    ok("the prepared test of Wikidata returns the item and its page",
      probedW.ok === true && probedW.probed === true && probedW.count === 1 &&
      probedW.candidates[0].id === "Q18224" &&
      probedW.candidates[0].sourceUrl === "https://www.wikidata.org/wiki/Q18224",
      probedW.error || JSON.stringify(probedW.candidates));
    tick += 3000;
    const overpassJson = JSON.stringify({ elements: [{ type: "node", id: 123,
      tags: { name: "Maersk", office: "company", website: "https://maersk.com" } }] });
    const probedO = await acquisition.probe({ sourceId: "overpass", name: "Maersk" }, manager,
      { transport: apiAnswer(overpassJson), clock: clock, resolve: resolvePublic });
    ok("the prepared test of Overpass returns the tags that were found",
      probedO.ok === true && probedO.probed === true && probedO.count === 1 &&
      probedO.candidates[0].kind === "company" &&
      probedO.candidates[0].website === "https://maersk.com" &&
      probedO.candidates[0].sourceUrl === "https://www.openstreetmap.org/node/123",
      probedO.error || JSON.stringify(probedO.candidates));
    ok("a source that is not open has no prepared fetch",
      (await acquisition.sourceSave({ key: "terms_source", name: "Terms source",
        domain: "terms.example", groups: ["trade"], access: "terms_review",
        why: "the terms restrict automated collection" }, manager)).ok === true &&
      (await acquisition.sourceApprove({ id: "terms_source", decision: "approved" },
        owner)).ok === true &&
      (await acquisition.probe({ sourceId: "terms_source", name: "Terms" }, manager,
        { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic })).permission === "source:access");
    ok("a custom open source has no prepared query",
      (await acquisition.probe({ sourceId: "local_chamber", name: "Chamber" }, manager,
        { transport: apiAnswer(gleifJson), clock: clock, resolve: resolvePublic })).ok === false);
    const termsLead = await acquisition.discover({ kind: "supplier",
      company: "Terms Test Co", country: "TR", sourceId: "terms_source",
      sourceUrl: "https://terms.example/page", evidence: "the page" }, trader);
    ok("a source that is not open is not fetched by a recheck either",
      termsLead.ok === true && termsLead.lead.origin === "source" &&
      (await acquisition.recheck({ id: termsLead.lead.id }, manager,
        { transport: answer(200, "text/html", pageText("Terms Test Co")), clock: clock }))
        .permission === "source:access");
    /* ---- OD-19, round 33: the address guard of the controlled fetch — private,
       loopback, link-local and metadata addresses, DNS rebinding, every redirect
       target checked in full, the day's ceiling, errors that leak nothing — and
       the rehearsal of the first real discovery with a prepared candidate ---- */
    where = "address-guard";
    ok("a private, loopback, link-local or metadata address is never a public destination",
      ["127.0.0.1", "10.0.0.5", "172.16.0.1", "192.168.1.1", "169.254.169.254",
        "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "::",
        "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:10.0.0.1", "::ffff:169.254.169.254",
        "2606:4700::1111", "2606:4700:4700::1111"].map(function (one) {
        return sourcefetch.isPrivateAddress(one).blocked;
      }).join(",") ===
      "true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,true,false,false" &&
      sourcefetch.isPrivateAddress("93.184.216.34").blocked === false &&
      sourcefetch.isPrivateAddress("8.8.8.8").blocked === false &&
      sourcefetch.isPrivateAddress("not an address").blocked === true);
    ok("dotted IPv4-in-IPv6 and bracketed mapped literals are checked as IPv4",
      sourcefetch.isPrivateAddress("::ffff:127.0.0.1").blocked === true &&
      sourcefetch.isPrivateAddress("[::ffff:169.254.169.254]").blocked === true &&
      sourcefetch.isPrivateAddress("::ffff:8.8.8.8").blocked === false &&
      sourcefetch.hostAllowed("[::ffff:127.0.0.1]").code === "private_address" &&
      sourcefetch.hostAllowed("0x7f000001").ok === false);
    ok("localhost, metadata hosts, internal names and bare machine names are refused",
      sourcefetch.hostAllowed("localhost").code === "private_address" &&
      sourcefetch.hostAllowed("metadata.google.internal").code === "private_address" &&
      sourcefetch.hostAllowed("metadata").code === "private_address" &&
      sourcefetch.hostAllowed("kubernetes.default").code === "private_address" &&
      sourcefetch.hostAllowed("intranet").code === "private_address" &&
      sourcefetch.hostAllowed("buildsrv").code === "private_address" &&
      sourcefetch.hostAllowed("foo.local").code === "private_address" &&
      sourcefetch.hostAllowed("127.0.0.1").code === "private_address" &&
      sourcefetch.hostAllowed("app.internal").code === "private_address" &&
      sourcefetch.hostAllowed("gleif.org").ok === true &&
      sourcefetch.hostAllowed("api.gleif.org").ok === true &&
      sourcefetch.checkUrl("https://localhost/x", "localhost").code === "private_address" &&
      sourcefetch.checkUrl("https://127.0.0.1/x", "127.0.0.1").code === "private_address");
    const resolverOf = function (answers) {
      let asked = 0;
      return { asked: function () { return asked; }, resolve: async function (host) {
        asked += 1;
        const one = answers[host];
        if (!one) throw Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" });
        return one;
      } };
    };
    const publicDns = resolverOf({ "api.gleif.org": [{ address: "8.8.8.8", family: 4 }] });
    const reboundDns = resolverOf({ "api.gleif.org": [{ address: "93.184.216.34", family: 4 },
      { address: "10.0.0.7", family: 4 }] });
    const privateDns = resolverOf({ "api.gleif.org": [{ address: "169.254.169.254", family: 4 }] });
    const emptyDns = resolverOf({});
    const guardedPublic = await sourcefetch.guardHost("api.gleif.org", publicDns.resolve);
    const guardedMixed = await sourcefetch.guardHost("api.gleif.org", reboundDns.resolve);
    const guardedPrivate = await sourcefetch.guardHost("api.gleif.org", privateDns.resolve);
    const guardedNowhere = await sourcefetch.guardHost("api.gleif.org", emptyDns.resolve);
    const guardedLocal = await sourcefetch.guardHost("localhost", publicDns.resolve);
    ok("every DNS answer is checked and a mixed answer is refused whole (no rebinding)",
      guardedPublic.ok === true && guardedPublic.addresses[0] === "8.8.8.8" &&
      guardedMixed.ok === false && guardedMixed.code === "private_address" &&
      guardedPrivate.ok === false && guardedPrivate.code === "private_address" &&
      guardedNowhere.ok === false && guardedNowhere.code === "dns_failed" &&
      guardedLocal.ok === false && guardedLocal.code === "private_address" &&
      publicDns.asked() === 1 && reboundDns.asked() === 1 && emptyDns.asked() === 1,
      JSON.stringify(guardedMixed));

    where = "fetch-guard";
    let calls = 0;
    const neverCall = function () { calls += 1; return Promise.resolve(answer(200, "text/html", "secret")); };
    const refusedAddr = await sourcefetch.fetchControlled({
      url: "https://api.gleif.org/api/v1/lei-records/1", domain: "gleif.org",
      transport: neverCall, resolve: privateDns.resolve });
    const refusedMixed = await sourcefetch.fetchControlled({
      url: "https://api.gleif.org/api/v1/lei-records/1", domain: "gleif.org",
      transport: neverCall, resolve: reboundDns.resolve });
    ok("a host that resolves to a private or a mixed answer is refused before any request",
      refusedAddr.ok === false && refusedAddr.code === "private_address" &&
      refusedMixed.ok === false && refusedMixed.code === "private_address" &&
      calls === 0, JSON.stringify([refusedAddr.code, calls]));
    const redirectTo = function (location) {
      return function () { calls += 1; return Promise.resolve(answer(302, "text/html", "", { location: location })); };
    };
    const toBadPort = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: redirectTo("https://sub.gleif.org:8443/x"), resolve: resolvePublic.resolve });
    const toHttp = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: redirectTo("http://sub.gleif.org/x"), resolve: resolvePublic.resolve });
    const toElsewhere = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: redirectTo("https://elsewhere.example/x"), resolve: resolvePublic.resolve });
    const toCredentials = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: redirectTo("https://user:pass@sub.gleif.org/x"), resolve: resolvePublic.resolve });
    ok("every redirect target is checked in full: port, scheme, domain and no sign-in",
      toBadPort.ok === false && toBadPort.code === "bad_url" &&
      toHttp.ok === false && toHttp.code === "insecure" &&
      toElsewhere.ok === false && toElsewhere.code === "redirect_off_domain" &&
      toCredentials.ok === false && toCredentials.code === "bad_url" &&
      calls === 4, JSON.stringify([toBadPort.code, toHttp.code, toElsewhere.code, toCredentials.code, calls]));
    calls = 0;
    const mixedResolve = async function (host) {
      if (host === "api.gleif.org") return [{ address: "8.8.8.8", family: 4 }];
      return [{ address: "127.0.0.1", family: 4 }];
    };
    const hopTransport = async function () {
      calls += 1;
      if (calls === 1) return answer(302, "text/html", "", { location: "https://redirect.gleif.org/x" });
      return answer(200, "text/html", pageText("Gleif"));
    };
    const toPrivate = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: hopTransport, resolve: mixedResolve });
    ok("a redirect to a name of the source domain that resolves private is refused before it is fetched",
      toPrivate.ok === false && toPrivate.code === "private_address" && calls === 1,
      JSON.stringify([toPrivate.code, calls]));
    calls = 0;
    const goodTransport = async function () {
      calls += 1;
      if (calls === 1) return answer(302, "text/html", "", { location: "https://www.gleif.org/lei/123" });
      return answer(200, "text/html", "<html><body>Gleif record page</body></html>");
    };
    const followed = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: goodTransport, resolve: resolvePublic.resolve });
    ok("a redirect on the source domain is followed and checked again",
      followed.ok === true && followed.finalUrl === "https://www.gleif.org/lei/123" &&
      followed.hops === 1 && calls === 2, JSON.stringify([followed.code, followed.finalUrl, calls]));
    const leaking = async function () {
      throw Object.assign(new Error("connect failed for https://x/?token=Bearer%20s3cr3t at /srv/irx/.env"),
        { code: "ECONNREFUSED" });
    };
    const leaked = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: leaking, resolve: resolvePublic.resolve });
    ok("a network error is recorded without repeating a token, a path or a secret",
      leaked.ok === false && leaked.code === "network" &&
      leaked.note.indexOf("s3cr3t") === -1 && leaked.note.indexOf("/srv/irx") === -1 &&
      leaked.note.indexOf("Bearer") === -1 && leaked.note.indexOf("token") === -1,
      leaked.note);
    let capCalls = 0;
    const capNever = function () { capCalls += 1; return Promise.resolve(answer(200, "text/html", "x")); };
    const today = Math.floor(Date.now() / 86400000);
    const capped = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: capNever, resolve: resolvePublic.resolve,
      source: { id: "gleif", fetchDay: today, fetchCount: sourcefetch.LIMITS.maxPerDay } });
    ok("the day's ceiling of one source stops a further fetch before any request",
      capped.ok === false && capped.code === "daily_cap" && capped.http === 0 && capCalls === 0);
    const redacted = await sourcefetch.fetchControlled({
      url: "https://api.gleif.org/lei-records?token=private-secret#fragment",
      domain: "gleif.org", transport: apiAnswer("{}"), resolve: resolvePublic.resolve });
    const rejectedSecretUrl = sourcefetch.checkUrl(
      "https://elsewhere.example/path?token=private-secret#fragment", "gleif.org");
    ok("fetch results and URL validation errors do not expose query strings or fragments",
      redacted.ok === true && redacted.url === "https://api.gleif.org/lei-records" &&
      redacted.finalUrl === redacted.url &&
      JSON.stringify(redacted).indexOf("private-secret") === -1 &&
      JSON.stringify(rejectedSecretUrl).indexOf("private-secret") === -1);
    const nextMidnight = (today + 1) * 86400000;
    const dayBoundary = await sourcefetch.fetchControlled({
      url: "https://api.gleif.org/x", domain: "gleif.org", at: nextMidnight,
      source: { fetchDay: today, fetchCount: sourcefetch.LIMITS.maxPerDay },
      transport: apiAnswer("{}"), resolve: resolvePublic.resolve });
    ok("daily-cap checks use the supplied UTC day at a day boundary",
      dayBoundary.ok === true && sourcefetch.dailyWait({ fetchDay: today,
        fetchCount: sourcefetch.LIMITS.maxPerDay }, nextMidnight).wait === false);
    const pinned = sourcefetch.pinnedTransport({ resolve: privateDns.resolve });
    let pinnedError = null;
    try { await pinned("https://api.gleif.org/x", { timeoutMs: 1000, headers: {} }); }
    catch (err) { pinnedError = err; }
    ok("the server's own transport pins the socket to the checked address and refuses a private one",
      Boolean(pinnedError) && pinnedError.name === "GuardError" &&
      pinnedError.code === "private_address");
    const gleifPriv = (await acquisition.sourcesList({ who: owner })).sources
      .filter(function (one) { return one.id === "gleif"; })[0];
    ok("the register names the day's count, its ceiling and what is left of it",
      Boolean(gleifPriv) && gleifPriv.dailyCap === sourcefetch.LIMITS.maxPerDay &&
      typeof gleifPriv.dailyLeft === "number" && gleifPriv.dailyLeft >= 0 &&
      typeof gleifPriv.fetchCount === "number" && gleifPriv.approved === true,
      JSON.stringify(gleifPriv));

    where = "first-discovery-rehearsal";
    const rehearsalJson = JSON.stringify({ data: [{ type: "fuzzycompletions",
      attributes: { value: "Caspian Freight Co" },
      relationships: { "lei-records": { data: { id: "549300TESTLEI000001" } } } }] });
    tick += 3000;
    const rehearsal = await acquisition.probe({ sourceId: "gleif",
      name: "Caspian Freight Co" }, manager,
      { transport: apiAnswer(rehearsalJson), clock: clock, resolve: resolvePublic.resolve });
    ok("the rehearsal shows the manager the candidate with its name, its id and its page, writing no record",
      rehearsal.ok === true && rehearsal.probed === true && rehearsal.count === 1 &&
      rehearsal.candidates[0].name === "Caspian Freight Co" &&
      rehearsal.candidates[0].lei === "549300TESTLEI000001" &&
      rehearsal.candidates[0].sourceUrl === "https://api.gleif.org/api/v1/lei-records/549300TESTLEI000001" &&
      (await acquisition.every()).every(function (one) { return one.company !== "Caspian Freight Co"; }) &&
      (await parties.every()).every(function (one) { return one.company !== "Caspian Freight Co"; }),
      rehearsal.error || JSON.stringify(rehearsal.candidates));
    const rehearsalLead = await acquisition.discover({ kind: "supplier",
      company: rehearsal.candidates[0].name, country: "AE",
      sourceId: "gleif", sourceUrl: rehearsal.candidates[0].sourceUrl,
      evidence: "the GLEIF LEI record page of the candidate", confidence: 70 }, manager);
    ok("the manager's chosen candidate is registered as one lead: source, page, evidence, unverified",
      rehearsalLead.ok === true && rehearsalLead.lead.origin === "source" &&
      rehearsalLead.lead.sourceId === "gleif" &&
      rehearsalLead.lead.source === "GLEIF LEI records" &&
      rehearsalLead.lead.sourceUrl === rehearsal.candidates[0].sourceUrl &&
      rehearsalLead.lead.evidence === "the GLEIF LEI record page of the candidate" &&
      rehearsalLead.lead.validation.status === "unverified" &&
      rehearsalLead.lead.validation.confidence === 70 &&
      rehearsalLead.lead.registeredBy === "manager",
      rehearsalLead.error);
    ok("the duplicate check comes before a second registration",
      (await acquisition.discover({ kind: "supplier", company: "Caspian Freight Co",
        country: "AE", sourceId: "gleif", sourceUrl: rehearsal.candidates[0].sourceUrl,
        evidence: "the GLEIF LEI record page" }, manager)).duplicate === true);
    ok("a company AI registered is not registered or attributed again from a source",
      (await acquisition.discover({ kind: "buyer", company: "Khorasan Saffron Co",
        country: "IR", sourceId: "gleif",
        sourceUrl: "https://www.gleif.org/lei/00000000000000000000",
        evidence: "the LEI record page" }, manager)).duplicate === true);
    const rehearsalStats = (await acquisition.sourcesList({ who: owner })).stats;
    ok("the rehearsed lead counts as an automatic discovery of an approved source",
      rehearsalStats.automatic === 3 && rehearsalStats.bySource.gleif === 1 &&
      rehearsalStats.manual === 2, JSON.stringify(rehearsalStats));

    /* ---- OD-19, round 33: the candidate fields the manager is shown (name,
       country, category or kind, page, source, confidence, the duplicate
       check before anything is registered) and the free alternative for
       Overpass (Nominatim) ---- */
    where = "candidate-fields";
    const fullGleif = { data: [{ id: "254900BLYIXBFFRLUJ90",
      attributes: { lei: "254900BLYIXBFFRLUJ90",
        entity: { legalName: { name: "Chamber Steel Co", language: "en" },
          legalAddress: { country: "IR", city: "Isfahan" },
          legalForm: { id: "ZRPO" }, registeredAs: "12345678901", status: "ACTIVE" },
        registration: { status: "ISSUED" } } }] };
    const fullOut = sourcefetch.extractGleif(fullGleif);
    ok("a full GLEIF record is read with its country, city, legal form and status",
      fullOut.length === 1 && fullOut[0].name === "Chamber Steel Co" &&
      fullOut[0].country === "IR" && fullOut[0].city === "Isfahan" &&
      fullOut[0].legalForm === "ZRPO" && fullOut[0].legalStatus === "ISSUED" &&
      fullOut[0].entityStatus === "ACTIVE" &&
      fullOut[0].identityHint === "legal_entity" &&
      fullOut[0].registryIds[0] === "254900BLYIXBFFRLUJ90" &&
      fullOut[0].registeredAs === "12345678901" &&
      fullOut[0].sourceUrl === "https://api.gleif.org/api/v1/lei-records/254900BLYIXBFFRLUJ90",
      JSON.stringify(fullOut));
    ok("the confidence of an answer is a hint of the name against the name asked",
      sourcefetch.confidenceOf("Maersk A/S", "maersk a/s") === 100 &&
      sourcefetch.confidenceOf("Maersk A/S", "Maersk") === 80 &&
      sourcefetch.confidenceOf("Maersk A/S", "Unrelated Trading Co") < 80 &&
      sourcefetch.confidenceOf("", "Maersk") === 0);
    tick += 3000;
    const foundDup = await acquisition.probe({ sourceId: "gleif",
      name: "Chamber Steel Co" }, manager,
      { transport: apiAnswer(JSON.stringify(fullGleif)), clock: clock, resolve: resolvePublic.resolve });
    ok("the prepared test shows the manager the fields and flags a duplicate before any registration",
      foundDup.ok === true && foundDup.count === 1 &&
      foundDup.candidates[0].name === "Chamber Steel Co" &&
      foundDup.candidates[0].country === "IR" &&
      foundDup.candidates[0].sourceUrl === "https://api.gleif.org/api/v1/lei-records/254900BLYIXBFFRLUJ90" &&
      foundDup.candidates[0].confidence === 100 &&
      foundDup.candidates[0].duplicate === "definite" &&
      foundDup.candidates[0].duplicateReasons.length > 0 &&
      foundDup.source.id === "gleif" &&
      (await acquisition.every()).every(function (one) { return one.company !== "Chamber Steel Co" || one.country !== "IR" || one.id === oldLead || one.id === fromSource.lead.id; }),
      JSON.stringify(foundDup.candidates || foundDup.error));
    tick += 3000;
    const freshGleif = JSON.stringify({ data: [{ attributes: { lei: "549300NEWCO00000001",
      entity: { legalName: { name: "Brand New Shipping Co" }, legalAddress: { country: "AE" },
        legalForm: { id: "ZRPO" } }, registration: { status: "ISSUED" } } }] });
    const freshProbe = await acquisition.probe({ sourceId: "gleif",
      name: "Brand New Shipping Co" }, manager,
      { transport: apiAnswer(freshGleif), clock: clock, resolve: resolvePublic.resolve });
    ok("a candidate the registry does not hold is shown as new to the manager",
      freshProbe.ok === true && freshProbe.candidates[0].duplicate === "new" &&
      freshProbe.candidates[0].country === "AE" && freshProbe.candidates[0].confidence === 100,
      JSON.stringify(freshProbe.candidates || freshProbe.error));
    ok("the owner approves the free alternative for Overpass",
      (await acquisition.sourceApprove({ id: "nominatim", decision: "approved" }, owner)).ok === true);
    tick += 3000;
    const nominatimJson = JSON.stringify([
      { place_id: 1, osm_type: "node", osm_id: 123, category: "office", type: "company",
        name: "Brand New Shipping Co",
        address: { city: "Dubai", country_code: "ae" },
        extratags: { website: "https://brandnew.example" } },
      { place_id: 2, osm_type: "way", osm_id: 456, category: "landuse", type: "industrial",
        name: "Not A Company Place", address: { city: "Lima", country_code: "pe" } }
    ]);
    const nomProbe = await acquisition.probe({ sourceId: "nominatim",
      name: "Brand New Shipping Co" }, manager,
      { transport: apiAnswer(nominatimJson), clock: clock, resolve: resolvePublic.resolve });
    ok("the Nominatim probe shows the manager the OSM places with category, city and country",
      nomProbe.ok === true && nomProbe.probed === true && nomProbe.count === 2 &&
      nomProbe.candidates[0].name === "Brand New Shipping Co" &&
      nomProbe.candidates[0].category === "office:company" &&
      nomProbe.candidates[0].city === "Dubai" && nomProbe.candidates[0].country === "AE" &&
      nomProbe.candidates[0].website === "https://brandnew.example" &&
      nomProbe.candidates[0].sourceUrl === "https://www.openstreetmap.org/node/123" &&
      nomProbe.candidates[1].country === "PE" &&
      nomProbe.candidates[0].duplicate === "new" &&
      nomProbe.candidates[1].duplicate === "new",
      JSON.stringify(nomProbe.candidates || nomProbe.error));
    ok("a second Nominatim probe in the minimum interval is refused",
      (await acquisition.probe({ sourceId: "nominatim", name: "Brand New Shipping Co" },
        manager, { transport: apiAnswer(nominatimJson), clock: clock,
          resolve: resolvePublic.resolve })).status === 429);
    const afterNominatim = await acquisition.sourcesList({ who: owner });
    const nomView = afterNominatim.sources.filter(function (one) {
      return one.id === "nominatim";
    })[0];
    ok("the register shows the alternative source with its licence, groups and day's ceiling",
      Boolean(nomView) && nomView.access === "free_open" && nomView.license === "ODbL" &&
      nomView.groups.length === 3 && nomView.dailyCap === sourcefetch.LIMITS.maxPerDay &&
      nomView.status === "approved" && nomView.fetchCount >= 1 && nomView.errorCount === 0,
      JSON.stringify(nomView));
    acquisition.forget(); parties.forget();
    where = "panel";
    const commandPage = require("fs").readFileSync(
      require("path").join(__dirname, "..", "irx-command.html"), "utf8");
    ok("the discovery control panel reads and changes the register over the real route",
      commandPage.indexOf("VIEWS.discovery") > 0 &&
      commandPage.indexOf("wireDiscovery") > 0 &&
      commandPage.indexOf('"/api/acquisition"') > 0 &&
      commandPage.indexOf('action: "validate"') > 0 &&
      commandPage.indexOf('action: "decide"') > 0 &&
      commandPage.indexOf('action: "category"') > 0 &&
      commandPage.indexOf('action: "scope"') > 0 &&
      commandPage.indexOf('action: "activity-review"') > 0 &&
      commandPage.indexOf('action: "source"') > 0 &&
      commandPage.indexOf('action: "source-state"') > 0 &&
      commandPage.indexOf('action: "source-approve"') > 0 &&
      commandPage.indexOf('action: "source-report"') > 0 &&
      commandPage.indexOf('action: "recheck"') > 0 &&
      commandPage.indexOf('action: "probe"') > 0 &&
      commandPage.indexOf('action: "discover"') > 0 &&
      commandPage.indexOf("discDiscover") > 0 &&
      commandPage.indexOf("discProbe") > 0 &&
      commandPage.indexOf("probeOut") > 0 &&
      commandPage.indexOf("discCandDuplicate") > 0 &&
      commandPage.indexOf("discCandConfidence") > 0 &&
      commandPage.indexOf("discSources") > 0 &&
      commandPage.indexOf("discStats") > 0 &&
      commandPage.indexOf('["discovery", 0]') > 0);
    ok("the discovery panel sends an approved review id and reads a probable duplicate back",
      commandPage.indexOf("dcReview") > 0 &&
      commandPage.indexOf("discDiscReviewId") > 0 &&
      commandPage.indexOf('reviewId: ledgerValue("dcReview")') > 0 &&
      commandPage.indexOf("data.ok || data.probable") > 0 &&
      commandPage.indexOf("discCandIdentity") > 0 &&
      commandPage.indexOf("discCandReview") > 0);
    ok("the discovery panel prevents duplicate requests and fills a chosen candidate or review",
      commandPage.indexOf("discLock") > 0 &&
      commandPage.indexOf("DISC.posting") > 0 &&
      commandPage.indexOf("if (DISC.posting || DISC.loading) return;") > 0 &&
      commandPage.indexOf("data-cand") > 0 &&
      commandPage.indexOf("data-review-fill") > 0 &&
      commandPage.indexOf("data-lead-fill") > 0 &&
      commandPage.indexOf("data-source-fill") > 0 &&
      commandPage.indexOf("reviews waiting") > 0 &&
      commandPage.indexOf("dailyLeft") > 0 &&
      commandPage.indexOf('set("dcCompany", one.name || "")') > 0 &&
      commandPage.indexOf('set("ddId", target.getAttribute("data-review-fill"))') > 0);

    /* ---- OD-19, round 34: the remaining address forms, bounded stream
       reading, safe error output, candidate quality and the atomic fetch
       reservation across a restart and a second instance ---- */
    where = "round34-address";
    ok("IPv4 inside IPv6 is checked in its translated and full forms too",
      sourcefetch.isPrivateAddress("::ffff:0:127.0.0.1").blocked === true &&
      sourcefetch.isPrivateAddress("::ffff:0:169.254.169.254").blocked === true &&
      sourcefetch.isPrivateAddress("::ffff:0:8.8.8.8").blocked === false &&
      sourcefetch.isPrivateAddress("0:0:0:0:0:ffff:7f00:1").blocked === true &&
      sourcefetch.isPrivateAddress("[::ffff:0:10.0.0.1]").blocked === true);
    ok("fetch result URLs lose sign-in, query and fragment, and no other scheme is shown",
      sourcefetch.safeUrl("https://user:pass@api.gleif.org/x?token=s3cr3t#f") ===
        "https://api.gleif.org/x" &&
      sourcefetch.safeUrl("javascript:alert(1)") === "" &&
      sourcefetch.checkUrl("https://user:pass@sub.gleif.org/x", "gleif.org").code === "bad_url");
    where = "round34-stream";
    const neverResolve = function () { return new Promise(function () {}); };
    const timedDns = await sourcefetch.guardHost("api.gleif.org", neverResolve, 5);
    ok("a DNS answer that does not arrive stops at the address-guard limit",
      timedDns.ok === false && timedDns.code === "timeout");
    const streamAnswer = function (pieces, failAt) {
      let index = 0;
      let destroyed = false;
      const stream = {};
      stream[Symbol.asyncIterator] = function () {
        return { next: async function () {
          if (failAt !== undefined && index === failAt) {
            throw Object.assign(new Error("slow body"), { name: "TimeoutError" });
          }
          if (index >= pieces.length) return { done: true };
          const value = Buffer.from(pieces[index]);
          index += 1;
          return { done: false, value: value };
        }, return: async function () { return { done: true }; } };
      };
      stream.destroy = function () { destroyed = true; };
      return { response: { status: 200, headers: { get: function (name) {
        return String(name).toLowerCase() === "content-type" ? "text/html" : "";
      } }, body: stream, text: async function () { throw new Error("whole text must not be called"); } },
      destroyed: function () { return destroyed; } };
    };
    const large = streamAnswer(["<html>", "x".repeat(sourcefetch.LIMITS.maxBytes + 10)]);
    const largeAnswer = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/stream",
      domain: "gleif.org", transport: async function () { return large.response; },
      resolve: resolvePublic.resolve });
    ok("a streamed page is stopped at the cap and the stream is destroyed",
      largeAnswer.ok === false && largeAnswer.code === "too_large" && large.destroyed(),
      JSON.stringify([largeAnswer.code, large.destroyed()]));
    const slowStream = streamAnswer(["<html>"], 1);
    const slowAnswer = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/slow",
      domain: "gleif.org", transport: async function () { return slowStream.response; },
      resolve: resolvePublic.resolve });
    ok("a body that times out is recorded as a timeout, not as a network error",
      slowAnswer.ok === false && slowAnswer.code === "timeout", slowAnswer.code);
    const emptyAnswer = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/empty",
      domain: "gleif.org", transport: async function () { return null; },
      resolve: resolvePublic.resolve });
    ok("a broken answer from the transport fails closed as HTTP 0",
      emptyAnswer.ok === false && emptyAnswer.http === 0 && emptyAnswer.code === "http_0");

    where = "round34-extract";
    const wdOut = sourcefetch.extractWikidata({ search: [
      { id: "Q101", label: "Acme Trading", description: "Global logistics company" },
      { id: "Q102", label: "Acme Person", description: "Businessperson" },
      { id: "Q103", label: "Acme Place", description: "City in Germany" },
      { id: "Q104", label: "Acme Ambiguous", description: "Company and city" },
      { id: "Q105", label: "Acme Unknown" }
    ] });
    ok("Wikidata organization, person, place, ambiguous and missing descriptions stay apart",
      wdOut.length === 5 &&
      wdOut[0].identityHint === "organization_hint" && wdOut[0].ambiguous === false &&
      wdOut[1].identityHint === "person_or_family_hint" && wdOut[1].ambiguous === true &&
      wdOut[1].reviewFlags.indexOf("possible_non_company") >= 0 &&
      wdOut[2].identityHint === "place_hint" && wdOut[2].ambiguous === true &&
      wdOut[3].identityHint === "ambiguous_hint" && wdOut[3].ambiguous === true &&
      wdOut[3].reviewFlags.indexOf("identity_ambiguous") >= 0 &&
      wdOut[4].identityHint === "unclassified_hint" && wdOut[4].ambiguous === true &&
      wdOut[4].reviewFlags.indexOf("description_missing") >= 0 &&
      wdOut[0].sourceUrl === "https://www.wikidata.org/wiki/Q101" &&
      wdOut[0].reviewFlags.indexOf("type_unverified") >= 0);
    const osmOut = sourcefetch.extractOverpass({ elements: [
      { type: "node", id: 7, tags: { name: "Acme Office", office: "company",
        "addr:country": "IR", "addr:city": "Tehran" } },
      { type: "way", id: 8, tags: { name: "Some Park", landuse: "grass",
        "addr:country": "DE" } }
    ] });
    ok("an OSM office is a mapped business location and a mapped park is a place only",
      osmOut.length === 2 && osmOut[0].identityHint === "business_location" &&
      osmOut[0].ambiguous === true && osmOut[0].category === "company" &&
      osmOut[0].sourceUrl === "https://www.openstreetmap.org/node/7" &&
      osmOut[1].identityHint === "place_only" && osmOut[1].ambiguous === false &&
      osmOut[1].reviewFlags.indexOf("non_business_place") >= 0 &&
      osmOut[1].reviewFlags.indexOf("place_not_company_identity") >= 0 &&
      osmOut[0].reviewFlags.indexOf("trade_role_not_established") === -1);
    const nomOut = sourcefetch.extractNominatim([
      { osm_type: "node", osm_id: 1, category: "office", type: "company",
        name: "Acme Office", address: { city: "Dubai", country_code: "ae" } },
      { osm_type: "way", osm_id: 2, category: "landuse", type: "industrial",
        name: "Some Park", address: { city: "Lima", country_code: "pe" } }
    ]);
    ok("Nominatim keeps a business location apart from a place only",
      nomOut[0].identityHint === "business_location" && nomOut[0].ambiguous === true &&
      nomOut[1].identityHint === "place_only" && nomOut[1].ambiguous === false &&
      nomOut[1].reviewFlags.indexOf("non_business_place") >= 0 &&
      nomOut[1].reviewFlags.indexOf("place_not_company_identity") >= 0);
    const lapsed = sourcefetch.extractGleif({ data: [{ attributes: {
      lei: "549300LAPSED00000001",
      entity: { legalName: { name: "Lapsed Shipping Co" }, legalAddress: { country: "DE" },
        status: "INACTIVE" }, registration: { status: "LAPSED" } } }] });
    ok("a GLEIF record that is lapsed or inactive is flagged for review, never called active",
      lapsed.length === 1 && lapsed[0].country === "DE" &&
      lapsed[0].legalStatus === "LAPSED" && lapsed[0].entityStatus === "INACTIVE" &&
      lapsed[0].reviewFlags.indexOf("registration_not_issued") >= 0 &&
      lapsed[0].reviewFlags.indexOf("entity_not_active") >= 0 &&
      lapsed[0].reviewFlags.indexOf("trade_role_not_established") >= 0);
    const gleifArrayRel = sourcefetch.extractGleif({ data: [{
      attributes: { value: "Array Relationship Co" },
      relationships: { "lei-records": { data: [{ id: "549300ARRAY0000001" }] } } }] });
    const gleifMany = sourcefetch.extractGleif({ data: Array.from({ length: 7 }, function (_, i) {
      return { attributes: { value: "GLEIF Candidate " + i } };
    }) });
    ok("a GLEIF completion reads an array relationship and the answer keeps five candidates at most",
      gleifArrayRel.length === 1 && gleifArrayRel[0].name === "Array Relationship Co" &&
      gleifArrayRel[0].lei === "549300ARRAY0000001" &&
      gleifArrayRel[0].sourceUrl === "https://api.gleif.org/api/v1/lei-records/549300ARRAY0000001" &&
      gleifMany.length === 5,
      JSON.stringify([gleifArrayRel[0], gleifMany.length]));

    where = "round34-quota";
    const makeMetaPool = function () {
      const rows = new Map();
      const run = function (sql, values) {
        const q = String(sql || "").trim();
        const args = Array.isArray(values) ? values : [];
        if (q === "begin" || q === "commit" || q === "rollback") {
          return { rows: [], rowCount: 0 };
        }
        if (q.indexOf("select key, value from meta where key like $1") === 0) {
          const prefix = String(args[0] || "").replace(/%$/, "");
          const out = Array.from(rows.keys()).filter(function (key) {
            return key.indexOf(prefix) === 0;
          }).sort().map(function (key) { return { key: key, value: rows.get(key) }; });
          return { rows: out, rowCount: out.length };
        }
        if (q.indexOf("insert into meta (key, value) values ($1,$2) on conflict (key) do update") === 0) {
          rows.set(String(args[0]), String(args[1]));
          return { rows: [], rowCount: 1 };
        }
        if (q.indexOf("insert into meta (key, value) values ($1, $2) on conflict (key) do nothing") === 0) {
          const key = String(args[0]);
          if (rows.has(key)) return { rows: [], rowCount: 0 };
          rows.set(key, String(args[1]));
          return { rows: [], rowCount: 1 };
        }
        if (q.indexOf("delete from meta where key = $1 and value = $2") === 0) {
          const key = String(args[0]);
          if (rows.get(key) === String(args[1])) {
            rows.delete(key);
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        if (q.indexOf("insert into audit_event") === 0) return { rows: [], rowCount: 1 };
        throw new Error("the test pool does not know: " + q.slice(0, 60));
      };
      return { rows: rows, query: async function (sql, values) { return run(sql, values); },
        connect: async function () {
          return { query: async function (sql, values) { return run(sql, values); },
            release: function () {} };
        } };
    };
    const metaPool = makeMetaPool();
    parties.forget();
    acquisition.forget();
    await acquisition.attach(metaPool);
    const sourceById = function (listed, id) {
      return (listed.sources || []).filter(function (one) { return one.id === id; })[0] || null;
    };
    const registerSource = async function (key, domain, company, at) {
      const saved = await acquisition.sourceSave({ key: key, name: company + " source",
        domain: domain, groups: ["trade"], access: "free_open" }, manager);
      const approved = await acquisition.sourceApprove({ id: key, decision: "approved" },
        owner);
      const lead = await acquisition.discover({ kind: "supplier", company: company,
        country: "GB", sourceId: key, sourceUrl: "https://" + domain + "/members/one",
        evidence: "the public member page" }, trader);
      return { saved: saved, approved: approved, lead: lead, at: at };
    };
    const qbase = Math.floor(Date.now() / 86400000) * 86400000 + 1000;
    let qt = qbase;
    const qclock = function () { return qt; };
    const qSetup = await registerSource("quota_source", "quota.example",
      "Quota Ceiling Sources Ltd", qt);
    ok("the quota test source, approval and lead are made with synthetic data",
      qSetup.saved.ok === true && qSetup.approved.ok === true &&
      qSetup.lead.ok === true, qSetup.lead.error || qSetup.saved.error);
    let qCalls = 0;
    let qErrors = [];
    let qLastStart = 0;
    const qTransport = function () {
      qCalls += 1;
      return Promise.resolve(answer(200, "text/html", pageText("Quota Ceiling Sources Ltd")));
    };
    for (let i = 0; i < sourcefetch.LIMITS.maxPerDay; i += 1) {
      qt += 3000;
      qLastStart = qt;
      const one = await acquisition.recheck({ id: qSetup.lead.lead.id }, manager,
        { transport: qTransport, clock: qclock, resolve: resolvePublic });
      if (!(one.ok === true && one.checked === true)) {
        qErrors.push(String(one.error || one.result || "failed"));
      }
    }
    ok("the day's ceiling allows exactly maxPerDay fetches and counts each one once",
      qErrors.length === 0 && qCalls === sourcefetch.LIMITS.maxPerDay,
      "calls " + qCalls + " / " + qErrors.join("; "));
    qt += 3000;
    let qCapCalls = 0;
    const qCap = await acquisition.recheck({ id: qSetup.lead.lead.id }, manager,
      { transport: function () { qCapCalls += 1; return qTransport(); }, clock: qclock,
        resolve: resolvePublic });
    const qListed = await acquisition.sourcesList({ who: owner });
    const qView = sourceById(qListed, "quota_source");
    ok("the day's ceiling refuses the next fetch before any request and adds no error",
      qCap.ok === false && qCap.status === 429 && qCap.code === "daily_cap" &&
      qCap.retryAfterMs > 0 && qCapCalls === 0 &&
      Boolean(qView) && qView.fetchCount === sourcefetch.LIMITS.maxPerDay &&
      qView.lastFetchAt === qLastStart && qView.errorCount === 0 && qView.lastError === "",
      JSON.stringify([qCap.code, qCapCalls, qView && qView.fetchCount]));

    await acquisition.attach(metaPool);
    const qRestartView = sourceById(await acquisition.sourcesList({ who: owner }), "quota_source");
    ok("the quota count and last fetch survive a restart from the same database",
      Boolean(qRestartView) && qRestartView.fetchCount === sourcefetch.LIMITS.maxPerDay &&
      qRestartView.lastFetchAt === qLastStart);
    qt += 3000;
    let qRestartCalls = 0;
    const qRestartCap = await acquisition.recheck({ id: qSetup.lead.lead.id }, manager,
      { transport: function () { qRestartCalls += 1; return qTransport(); }, clock: qclock,
        resolve: resolvePublic });
    ok("the ceiling still refuses after a restart, with no request",
      qRestartCap.ok === false && qRestartCap.code === "daily_cap" && qRestartCalls === 0);

    where = "round34-interval";
    const rt = qbase + 2 * 86400000 + 3000;
    const rclock = function () { return rt; };
    const rSetup = await registerSource("restart_source", "restart.example",
      "Restart Interval Sources Ltd", rt);
    const rPage = function () {
      return Promise.resolve(answer(200, "text/html", pageText("Restart Interval Sources Ltd")));
    };
    const rFirst = await acquisition.recheck({ id: rSetup.lead.lead.id }, manager,
      { transport: rPage, clock: rclock, resolve: resolvePublic });
    await acquisition.attach(metaPool);
    let rCalls = 0;
    const rAgain = await acquisition.recheck({ id: rSetup.lead.lead.id }, manager,
      { transport: function () { rCalls += 1; return rPage(); }, clock: rclock,
        resolve: resolvePublic });
    ok("the minimum interval survives a restart, with no second request",
      rFirst.ok === true && rAgain.ok === false && rAgain.status === 429 &&
      rAgain.retryAfterMs > 0 && rCalls === 0);
    rt += 3000;
    const rAfter = await acquisition.recheck({ id: rSetup.lead.lead.id }, manager,
      { transport: rPage, clock: rclock, resolve: resolvePublic });
    ok("after the interval has passed the next fetch is allowed once",
      rAfter.ok === true && rAfter.checked === true);

    where = "round34-concurrent";
    const ct = qbase + 4 * 86400000 + 3000;
    const cclock = function () { return ct; };
    const cSetup = await registerSource("concurrent_source", "concurrent.example",
      "Concurrent Fetch Sources Ltd", ct);
    let cEntered = null;
    let cRelease = null;
    const cEnteredPromise = new Promise(function (done) { cEntered = done; });
    const cReleasePromise = new Promise(function (done) { cRelease = done; });
    let cCalls = 0;
    const cSlow = function () {
      cCalls += 1;
      cEntered();
      return cReleasePromise.then(function () {
        return answer(200, "text/html", pageText("Concurrent Fetch Sources Ltd"));
      });
    };
    const cFast = function () {
      return Promise.resolve(answer(200, "text/html", pageText("Concurrent Fetch Sources Ltd")));
    };
    const cFirstPromise = acquisition.recheck({ id: cSetup.lead.lead.id }, manager,
      { transport: cSlow, clock: cclock, resolve: resolvePublic });
    await cEnteredPromise;
    /* A second instance has none of this process's memory: it reads the same
       database, sees the hold written before the request, and makes no request. */
    acquisition.forget();
    const cSecond = await acquisition.recheck({ id: cSetup.lead.lead.id }, manager,
      { transport: cFast, clock: cclock, resolve: resolvePublic });
    ok("a second instance cannot start a second fetch of the same source",
      cSecond.ok === false && cSecond.status === 429 && cSecond.code === "in_flight" &&
      cCalls === 1, JSON.stringify([cSecond.status, cSecond.code, cCalls]));
    cRelease();
    const cFirst = await cFirstPromise;
    ok("the first fetch finishes with its source counted once",
      cFirst.ok === true && cFirst.checked === true, cFirst.error);
    ct += 3000;
    const cThird = await acquisition.recheck({ id: cSetup.lead.lead.id }, manager,
      { transport: cFast, clock: cclock, resolve: resolvePublic });
    const cView = sourceById(await acquisition.sourcesList({ who: owner }), "concurrent_source");
    ok("after the hold is released the next fetch is allowed and no second count was lost",
      cThird.ok === true && cThird.checked === true && cCalls === 1 &&
      Boolean(cView) && cView.fetchCount === 2 && cView.errorCount === 0,
      JSON.stringify([cThird.error, cView && cView.fetchCount, cCalls]));
    await acquisition.attach(null);
    acquisition.forget();
    parties.forget();

    /* ---- round 34, continuation: source approval after an edit, one approved
       review for one record, concurrent fetch reservation, the pinned socket,
       and failures that leak no internal text ---- */
    where = "round34-source-edit";
    const handOwner = { role: "owner", id: "USR-OWNER" };
    const handManager = { role: "manager", id: "USR-M" };
    const handTrader = { role: "trade", id: "USR-T" };
    const edited0 = await acquisition.sourceSave({ key: "edited_source",
      name: "Edited Source", domain: "first.example", groups: ["trade"],
      access: "free_open" }, handManager);
    const editedApproved = await acquisition.sourceApprove({ id: "edited_source",
      decision: "approved" }, handOwner);
    const editedMoved = await acquisition.sourceSave({ key: "edited_source",
      name: "Edited Source", domain: "second.example", groups: ["trade"],
      access: "free_open" }, handManager);
    ok("changing the domain of an approved source puts it back to proposed",
      edited0.ok === true && editedApproved.ok === true && editedMoved.ok === true &&
      editedMoved.source.status === "proposed" && editedMoved.source.approvedBy === "" &&
      editedMoved.source.decidedBy === "" && editedMoved.source.decidedAt === 0 &&
      editedMoved.source.domain === "second.example",
      editedMoved.error || JSON.stringify(editedMoved.source));
    const editedBlockedNew = await acquisition.discover({ kind: "supplier",
      company: "Edited Source New Co", country: "IR", sourceId: "edited_source",
      sourceUrl: "https://second.example/members/one", evidence: "the member page" },
      handTrader);
    const editedBlockedOld = await acquisition.discover({ kind: "supplier",
      company: "Edited Source Old Co", country: "IR", sourceId: "edited_source",
      sourceUrl: "https://first.example/members/one", evidence: "the member page" },
      handTrader);
    ok("the edited source makes no discovery before the owner approves it again",
      editedBlockedNew.status === 403 && editedBlockedOld.status === 403 &&
      editedBlockedNew.permission === "source:approved" &&
      editedBlockedOld.permission === "source:approved",
      JSON.stringify([editedBlockedNew.status, editedBlockedOld.status]));
    await acquisition.sourceApprove({ id: "edited_source", decision: "approved" },
      handOwner);
    const editedAccess = await acquisition.sourceSave({ key: "edited_source",
      name: "Edited Source", domain: "second.example", groups: ["trade"],
      access: "free_key", why: "a free key is needed" }, handManager);
    ok("changing the access of an approved source puts it back to proposed too",
      editedAccess.ok === true && editedAccess.source.status === "proposed" &&
      editedAccess.source.access === "free_key" &&
      editedAccess.source.needsOwnerApproval === true && editedAccess.source.approvedBy === "",
      editedAccess.error || JSON.stringify(editedAccess.source));

    where = "round34-parallel-quota";
    acquisition.forget();
    parties.forget();
    const parallelApproved = await acquisition.sourceSave({ key: "parallel_source",
      name: "Parallel Source", domain: "parallel.example", groups: ["trade"],
      access: "free_open" }, handManager);
    await acquisition.sourceApprove({ id: "parallel_source", decision: "approved" },
      handOwner);
    const parallelLead = await acquisition.discover({ kind: "supplier",
      company: "Parallel Fetch Ltd", country: "OM", sourceId: "parallel_source",
      sourceUrl: "https://parallel.example/members/one",
      evidence: "the public member page" }, handTrader);
    ok("the parallel fetch source and its lead are synthetic",
      parallelApproved.ok === true && parallelLead.ok === true, parallelLead.error);
    let parEntered = null;
    let parRelease = null;
    let parCalls = 0;
    const parEnteredPromise = new Promise(function (done) { parEntered = done; });
    const parReleasePromise = new Promise(function (done) { parRelease = done; });
    const parClock = function () { return Date.now() + 5000; };
    const parSlow = function () {
      parCalls += 1;
      parEntered();
      return parReleasePromise.then(function () {
        return answer(200, "text/html", pageText("Parallel Fetch Ltd"));
      });
    };
    const parFirstPromise = acquisition.recheck({ id: parallelLead.lead.id },
      handManager, { transport: parSlow, clock: parClock, resolve: resolvePublic });
    await parEnteredPromise;
    const parSecond = await acquisition.recheck({ id: parallelLead.lead.id },
      handManager, { transport: parSlow, clock: parClock, resolve: resolvePublic });
    ok("a concurrent recheck of the same source is in_flight before any second request",
      parSecond.ok === false && parSecond.status === 429 &&
      parSecond.code === "in_flight" && parCalls === 1,
      JSON.stringify([parSecond.status, parSecond.code, parCalls]));
    parRelease();
    const parFirst = await parFirstPromise;
    ok("the first concurrent recheck finishes with one fetch and one count",
      parFirst.ok === true && parFirst.checked === true && parCalls === 1,
      parFirst.error);

    where = "round34-review-use";
    acquisition.forget();
    parties.forget();
    await parties.create({ kind: "buyer", company: "Review Use Race Co",
      country: "IR" }, handOwner);
    const reviewUseWait = await acquisition.discover({ kind: "supplier",
      company: "Review Use Race Co", country: "DE", source: "a public directory",
      evidence: "a directory page" }, handTrader);
    ok("a probable discovery opens one review for the manager",
      reviewUseWait.probable === true && reviewUseWait.status === 202 &&
      Boolean(reviewUseWait.review) && reviewUseWait.review.status === "pending",
      reviewUseWait.error);
    const reviewUseDecision = await acquisition.reviewDecide({
      id: reviewUseWait.review.id, decision: "approved" }, handManager);
    ok("the manager approves the probable discovery review",
      reviewUseDecision.ok === true, reviewUseDecision.error);
    const reviewUseBoth = await Promise.all([
      acquisition.discover({ kind: "supplier", company: "Review Use Race Co",
        country: "DE", source: "a public directory", evidence: "a directory page",
        reviewId: reviewUseWait.review.id }, handTrader),
      acquisition.discover({ kind: "supplier", company: "Review Use Race Co",
        country: "OM", source: "a public directory", evidence: "a directory page",
        reviewId: reviewUseWait.review.id }, handTrader)
    ]);
    ok("one approved review registers one lead, also when two requests using it arrive together",
      reviewUseBoth.filter(function (one) { return one.ok === true; }).length === 1 &&
      reviewUseBoth.filter(function (one) {
        return one.ok === false && one.duplicate === true;
      }).length === 1 &&
      (await acquisition.every()).filter(function (one) {
        return registry.normalName(one.company) === "review use race";
      }).length === 1,
      JSON.stringify(reviewUseBoth.map(function (one) {
        return [one.ok, one.duplicate, one.status, one.error];
      })));

    await parties.create({ kind: "buyer", company: "Party Use Race Co",
      country: "IR" }, handOwner);
    const partyUseWait = await parties.create({ kind: "supplier",
      company: "Party Use Race Co", country: "DE" }, handTrader);
    ok("a probable company registration opens one review for the manager",
      partyUseWait.probable === true && partyUseWait.status === 202 &&
      Boolean(partyUseWait.review) && partyUseWait.review.status === "pending",
      partyUseWait.error);
    await acquisition.reviewDecide({ id: partyUseWait.review.id, decision: "approved" },
      handManager);
    const partyUseBoth = await Promise.all([
      parties.create({ kind: "supplier", company: "Party Use Race Co",
        country: "DE", reviewId: partyUseWait.review.id }, handOwner),
      parties.create({ kind: "supplier", company: "Party Use Race Co",
        country: "OM", reviewId: partyUseWait.review.id }, handOwner)
    ]);
    ok("one approved review registers one company, also when two requests using it arrive together",
      partyUseBoth.filter(function (one) { return one.ok === true; }).length === 1 &&
      partyUseBoth.filter(function (one) {
        return one.ok === false && one.duplicate === true;
      }).length === 1 &&
      (await parties.every()).filter(function (one) {
        return registry.normalName(one.company) === "party use race";
      }).length === 1,
      JSON.stringify(partyUseBoth.map(function (one) {
        return [one.ok, one.duplicate, one.status, one.error];
      })));

    where = "round34-review-open";
    acquisition.forget();
    parties.forget();
    await parties.create({ kind: "buyer", company: "Review Open Race Co",
      country: "IR" }, handOwner);
    const openBoth = await Promise.all([
      acquisition.discover({ kind: "supplier", company: "Review Open Race Co",
        country: "DE", source: "a public directory", evidence: "a directory page" },
        handTrader),
      acquisition.discover({ kind: "supplier", company: "Review Open Race Co",
        country: "DE", source: "a public directory", evidence: "a directory page" },
        handTrader)
    ]);
    const openedList = await acquisition.list({ who: handOwner });
    const openPending = openedList.reviews.filter(function (one) {
      return registry.normalName(one.company) === "review open race" &&
        one.status === "pending";
    });
    ok("two simultaneous probable discoveries open one pending review, not two",
      openBoth.filter(function (one) { return one.probable === true; }).length === 2 &&
      openPending.length === 1 &&
      openBoth.some(function (one) { return Boolean(one.review && one.review.id); }),
      JSON.stringify([openPending.length, openBoth.map(function (one) {
        return [one.probable, one.inFlight, one.review && one.review.id, one.error];
      })]));
    const openReviewId = openPending.length ? openPending[0].id : "";
    const decideBoth = await Promise.all([
      acquisition.reviewDecide({ id: openReviewId, decision: "approved" }, handManager),
      acquisition.reviewDecide({ id: openReviewId, decision: "rejected",
        reason: "a second decision at the same moment" }, handManager)
    ]);
    const decidedList = await acquisition.list({ who: handOwner });
    const decidedReview = decidedList.reviews.filter(function (one) {
      return one.id === openReviewId;
    })[0] || null;
    ok("a review is decided once when two decisions arrive together",
      decideBoth.filter(function (one) { return one.ok === true; }).length === 1 &&
      decideBoth.filter(function (one) {
        return one.ok === false && (one.duplicate === true || one.code === "in_flight");
      }).length === 1 &&
      Boolean(decidedReview) && ["approved", "rejected"].indexOf(decidedReview.status) !== -1,
      JSON.stringify([decideBoth.map(function (one) {
        return [one.ok, one.duplicate, one.code, one.error];
      }), decidedReview && decidedReview.status]));

    where = "round34-review-reject";
    acquisition.forget();
    parties.forget();
    await parties.create({ kind: "buyer", company: "Review Reject Race Co",
      country: "IR" }, handOwner);
    const rejectWait = await acquisition.discover({ kind: "supplier",
      company: "Review Reject Race Co", country: "DE", source: "a public directory",
      evidence: "a directory page" }, handTrader);
    const rejectDecided = await acquisition.reviewDecide({
      id: rejectWait.review.id, decision: "rejected",
      reason: "the manager rejected this probable duplicate" }, handManager);
    const resurrect = await acquisition.markReviewUsed(rejectWait.review.id,
      "LEAD-NOT-REAL", "manager");
    const rejectList = await acquisition.list({ who: handOwner });
    const rejectedReview = rejectList.reviews.filter(function (one) {
      return one.id === rejectWait.review.id;
    })[0] || null;
    ok("an approved review that was rejected cannot be marked used as approved",
      rejectDecided.ok === true && resurrect === null &&
      Boolean(rejectedReview) && rejectedReview.status === "rejected" &&
      rejectedReview.registered === "", JSON.stringify(rejectedReview));

    where = "round34-db-failure";
    acquisition.forget();
    parties.forget();
    const failingPool = {
      query: async function () { throw new Error("database unavailable secret /srv/irx"); },
      connect: async function () { throw new Error("database unavailable secret /srv/irx"); }
    };
    await acquisition.attach(failingPool);
    await parties.attach(failingPool);
    let discoverFailed = false;
    try {
      await acquisition.discover({ kind: "supplier", company: "Database Failure Co",
        country: "IR", source: "a directory", evidence: "a page" }, handTrader);
    } catch (err) { discoverFailed = true; }
    let partyFailed = false;
    try {
      await parties.create({ kind: "buyer", company: "Database Failure Buyer Co",
        country: "IR" }, handOwner);
    } catch (err) { partyFailed = true; }
    let probeFailed = false;
    try {
      await acquisition.probe({ sourceId: "gleif", name: "Database Failure Co" },
        handManager, { transport: apiAnswer("{}"), resolve: resolvePublic });
    } catch (err) { probeFailed = true; }
    ok("a database read failure stops discovery, registration and the prepared test",
      discoverFailed === true && partyFailed === true && probeFailed === true,
      JSON.stringify([discoverFailed, partyFailed, probeFailed]));
    const noSourceList = await acquisition.sourcesList({ who: handOwner }).catch(function (err) {
      return { ok: false, failed: true };
    });
    ok("a database read failure does not answer the source register from memory",
      noSourceList.ok === false && noSourceList.failed === true);
    await acquisition.attach(null);
    parties.attach(null);
    acquisition.forget();
    parties.forget();

    where = "round34-pin";
    const EventEmitter = require("events").EventEmitter;
    let pinOptions = null;
    let pinLookup = null;
    let pinAsked = 0;
    const pinResolve = async function () {
      pinAsked += 1;
      return pinAsked === 1 ? [{ address: "8.8.8.8", family: 4 }]
        : [{ address: "127.0.0.1", family: 4 }];
    };
    const pinRequest = function (options, onResponse) {
      pinOptions = options;
      const req = new EventEmitter();
      req.end = function () {
        options.lookup("api.gleif.org", { all: true }, function (err, rows) {
          pinLookup = { err: err, rows: rows };
          const res = new EventEmitter();
          res.statusCode = 200;
          res.headers = { "content-type": "text/html" };
          res[Symbol.asyncIterator] = async function* () { yield Buffer.from("ok"); };
          onResponse(res);
          req.emit("close");
        });
      };
      req.destroy = function () { req.emit("close"); };
      return req;
    };
    const pinGone = await sourcefetch.pinnedTransport({ resolve: pinResolve,
      request: pinRequest })("https://api.gleif.org/x", { timeoutMs: 1000, headers: {} });
    let pinAgain = null;
    pinOptions.lookup("api.gleif.org", { all: true }, function (err, rows) {
      pinAgain = rows;
    });
    ok("the pinned request connects only to the checked address and keeps the host name for TLS",
      pinGone.status === 200 && pinLookup && !pinLookup.err &&
      pinLookup.rows.length === 1 && pinLookup.rows[0].address === "8.8.8.8" &&
      pinAsked === 1 && pinOptions.host === "api.gleif.org" &&
      pinOptions.servername === "api.gleif.org" && pinOptions.port === 443 &&
      pinAgain && pinAgain.length === 1 && pinAgain[0].address === "8.8.8.8",
      JSON.stringify([pinOptions && pinOptions.host, pinOptions && pinOptions.servername,
        pinAsked, pinLookup]));

    where = "round34-errors";
    const secretErr = async function () {
      throw Object.assign(new Error("secret /srv/irx/.env https://x?token=abc"),
        { code: "EACCES" });
    };
    const secretOut = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: secretErr, resolve: resolvePublic });
    ok("an unexpected transport error fails closed without its message or path",
      secretOut.ok === false && secretOut.code === "network" &&
      secretOut.note.indexOf("secret") === -1 && secretOut.note.indexOf("/srv") === -1 &&
      secretOut.note.indexOf("token") === -1, secretOut.note);
    const leakDns = async function () {
      throw Object.assign(new Error("secret /srv/irx ENOTFOUND"), { code: "ENOTFOUND" });
    };
    const leakDnsOut = await sourcefetch.guardHost("api.gleif.org", leakDns, 100);
    ok("a DNS failure is recorded without its internal message",
      leakDnsOut.ok === false && leakDnsOut.code === "dns_failed" &&
      leakDnsOut.note.indexOf("secret") === -1, leakDnsOut.note);
    const timeoutErr = async function () {
      throw Object.assign(new Error("secret /srv/irx"), { name: "TimeoutError" });
    };
    const timeoutOut = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: timeoutErr, resolve: resolvePublic });
    ok("a timeout is recorded as a fixed timeout, without its message",
      timeoutOut.ok === false && timeoutOut.code === "timeout" &&
      timeoutOut.note.indexOf("secret") === -1, timeoutOut.note);
    const throwingBody = { status: 200, headers: { get: function (name) {
      return String(name).toLowerCase() === "content-type" ? "text/html" : "";
    } }, get body() { throw new Error("secret /srv/irx"); } };
    const bodyThrowOut = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: async function () { return throwingBody; },
      resolve: resolvePublic });
    ok("a response whose body cannot be read fails closed without its error",
      bodyThrowOut.ok === false && bodyThrowOut.code === "network" &&
      bodyThrowOut.note.indexOf("secret") === -1, bodyThrowOut.note);
    const throwingStatus = { get status() { throw new Error("secret /srv/irx"); },
      headers: { get: function () { return ""; } } };
    const statusThrowOut = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: async function () { return throwingStatus; },
      resolve: resolvePublic });
    ok("a response whose status cannot be read is HTTP 0, not a crash",
      statusThrowOut.ok === false && statusThrowOut.http === 0 &&
      statusThrowOut.code === "http_0",
      JSON.stringify([statusThrowOut.http, statusThrowOut.code]));
    const oddType = await sourcefetch.fetchControlled({ url: "https://api.gleif.org/x",
      domain: "gleif.org", transport: async function () {
        return answer(200, "text/html<script>", "ok");
      }, resolve: resolvePublic });
    ok("an unusual content type is refused and shown bounded without markup",
      oddType.ok === false && oddType.code === "content_type" &&
      oddType.note.indexOf("<") === -1 && oddType.note.indexOf("script>") === -1,
      oddType.note);

  } catch (err) {
    ok("the OD-18 rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- Stage B: the core trade workflows — the supplier file and its answer, the
   delivery capability, the service-provider registry, the duplicate check across
   the entities, the company 360 view and the buyer's edit of its own case. Pure
   rules and the in-memory modules: no database is opened, no channel is called
   and nothing is delivered here. ---- */
(async function () {
  let where = "delivery";
  try {
    const costing = require("../server/costing.js");
    const showcase = require("../server/showcase.js");
    const providers = require("../server/providers.js");
    const services = require("../server/services.js");
    const dedupe = require("../server/dedupe.js");
    const requestRules = require("../server/request.js");

    /* B7 — delivery-capability declaration: only the one Incoterms list is
       accepted, per supplier and per product, and the matching engine finds the
       supplier by that capability. */
    ok("a delivery level is one of the Incoterms list or refused",
      costing.deliveryLevels(["cif", "FOB", "cif"]).ok === true &&
      costing.deliveryLevels(["cif"]).levels.join(",") === "CIF" &&
      costing.deliveryLevels("EXW, DDP").levels.join(",") === "EXW,DDP" &&
      costing.deliveryLevels(["teleport"]).ok === false &&
      costing.deliveryLevels("").levels.length === 0);
    const declared = showcase.delivery({ levels: ["CIF", "DDP"], certificates: ["ISO 9001", "x"] });
    ok("a supplier declares its delivery levels and certificates through the showcase rule",
      declared.ok === true && declared.levels.join(",") === "CIF,DDP" &&
      declared.certificates.join(",") === "ISO 9001" &&
      showcase.delivery({ levels: ["CIFO"] }).ok === false);
    const matchingB = require("../server/matching.js");
    const rankedByLevel = matchingB.rank({ id: "REQ-B", product: "Pistachio kernels",
      qty: "20 tons", incoterm: "CIF", currency: "USD" }, [
      { id: "SUP-L1", kind: "supplier", company: "Level Supplier", country: "IR",
        status: "verified", levels: ["CIF"],
        products: [{ name: "Pistachio kernels", status: "verified" }] },
      { id: "SUP-L2", kind: "supplier", company: "Product Level Supplier", country: "IR",
        status: "verified",
        products: [{ name: "Pistachio kernels", status: "verified", levels: ["CIF"] }] }
    ]);
    ok("the matching engine finds a supplier by its declared capability, at the company or the product",
      rankedByLevel.length === 2 && rankedByLevel.every(function (one) {
        return one.reasons.indexOf("the supplier offers the requested delivery term (CIF)") >= 0;
      }), JSON.stringify(rankedByLevel.map(function (one) { return one.reasons; })));

    where = "parties";
    const partiesB = require("../server/parties.js");
    partiesB.forget();
    const ownerB = { role: "owner", id: "USR-OWNER" };
    const supplierB = await partiesB.create({ kind: "supplier", company: "Stage B Capability Co",
      country: "IR", levels: ["CIF"], certificates: ["ISO 9001"], path: "export" }, ownerB);
    ok("a party declares its delivery levels, certificates and trade path",
      supplierB.ok === true && supplierB.party.levels.join(",") === "CIF" &&
      supplierB.party.certificates.join(",") === "ISO 9001" &&
      supplierB.party.path === "export", supplierB.error);
    ok("a party refuses a delivery level outside the Incoterms list and a path outside the four",
      (await partiesB.create({ kind: "supplier", company: "Bad Level Co", country: "IR",
        levels: ["TELEPORT"] }, ownerB)).ok === false &&
      (await partiesB.create({ kind: "buyer", company: "Bad Path Co", country: "IR",
        path: "teleport" }, ownerB)).ok === false);
    const productB = await partiesB.product({ id: supplierB.party.id,
      product: "Pistachio kernels", status: "verified", levels: ["CIF"] }, ownerB);
    ok("a product declares its own delivery level apart from the company",
      productB.ok === true && productB.party.products[0].levels.join(",") === "CIF",
      productB.error);
    ok("a product refuses a delivery level outside the Incoterms list",
      (await partiesB.product({ id: supplierB.party.id, product: "Pistachio kernels",
        levels: ["TELEPORT"] }, ownerB)).ok === false);

    where = "supplier-file";
    const registered = showcase.registration({ product: "Pistachio kernels", country: "IR",
      category: "Nuts", description: "Stage B file", company: "Rafsanjan B",
      contact: "Ali", email: "b@example.com", levels: ["CIF"] });
    ok("a supplier file keeps the declared levels, certificates and an empty answer list",
      registered.ok === true && registered.record.levels.join(",") === "CIF" &&
      registered.record.answers.length === 0 && registered.record.ownerId === "" &&
      showcase.registration({ product: "Walnuts", country: "IR",
        levels: ["TELEPORT"] }).ok === false);
    const moqFile = showcase.registration({ product: "Saffron, Negin", country: "IR",
      category: "Saffron & spices", moq: "MOQ 1 kg", description: "Packed in tins" });
    const moqCard = showcase.project([Object.assign({}, moqFile.record, { status: "approved" })]);
    ok("a supplier file keeps the MOQ it declared and the approved public card carries it",
      moqFile.ok === true && moqFile.record.moq === "MOQ 1 kg" &&
      moqCard.length === 1 && moqCard[0].moq === "MOQ 1 kg" &&
      showcase.viewFile(moqFile.record).moq === "MOQ 1 kg" &&
      showcase.PUBLIC_FIELDS.indexOf("moq") >= 0,
      JSON.stringify([moqFile.record && moqFile.record.moq, moqCard[0] && moqCard[0].moq]));
    const fileB = registered.record;
    fileB.id = "SUP-INT-B";
    ok("a file that is not waiting for information takes no answer",
      showcase.answer(fileB, { answer: "too early" }, { id: "USR-B" }, 1000).ok === false &&
      fileB.status === "submitted");
    showcase.move(fileB, "needs_info");
    const unfilled = showcase.answer(fileB, { answer: " " }, { id: "USR-B" }, 1000);
    ok("an empty answer is refused and the file stays needs_info",
      unfilled.ok === false && fileB.status === "needs_info");
    const answered = showcase.answer(fileB, { answer: "The lab report is attached" },
      { id: "USR-B" }, 1000);
    ok("the supplier's answer leaves the file under_review and is kept in its own history",
      answered.ok === true && fileB.status === "under_review" &&
      fileB.answers[0].text === "The lab report is attached" &&
      fileB.answers[0].by === "USR-B" &&
      fileB.history[0].to === "under_review" &&
      showcase.answer(fileB, { answer: "again" }, { id: "USR-B" }, 2000).ok === false);
    const fileView = showcase.viewFile(fileB);
    ok("the supplier's own view names the status in both languages and the private fields",
      fileView.id === "SUP-INT-B" && fileView.status === "under_review" &&
      fileView.statusEn === "Under review" && fileView.statusFa.indexOf("بررسی") >= 0 &&
      fileView.private.company === "Rafsanjan B" && fileView.answers.length === 1);

    where = "provider";
    providers.forget();
    const createdProvider = await providers.create({ name: "Hormuz Forwarding", country: "IR",
      kinds: ["freight_sea", "customs"], licence: { number: "LIC-B-1", validUntil: "2027-01-01" },
      contact: { email: "ops@hormuz.example", phone: "+981234567890" }, rating: 4 },
      ownerB, services.KINDS);
    ok("a service provider is registered once with its kinds, licence and rating",
      createdProvider.ok === true && createdProvider.provider.id.indexOf("PRV-") === 0 &&
      createdProvider.provider.licence.expired === false &&
      createdProvider.provider.kinds.join(",") === "freight_sea,customs" &&
      createdProvider.provider.contact.email === "ops@hormuz.example",
      createdProvider.error);
    ok("the same provider in the same country is a duplicate",
      (await providers.create({ name: "hormuz forwarding", country: "IR", kinds: ["customs"],
        licence: { number: "LIC-B-2", validUntil: "2027-01-01" } },
        ownerB, services.KINDS)).duplicate === true);
    ok("a provider kind outside the service kinds and a bad licence date are refused",
      (await providers.create({ name: "Bad Kind Co", country: "IR", kinds: ["teleport"],
        licence: { number: "LIC-B-3", validUntil: "2027-01-01" } },
        ownerB, services.KINDS)).ok === false &&
      (await providers.create({ name: "Bad Date Co", country: "IR", kinds: ["customs"],
        licence: { number: "LIC-B-4", validUntil: "01-01-2027" } },
        ownerB, services.KINDS)).ok === false);
    const expired = await providers.create({ name: "Expired Licence Co", country: "IR",
      kinds: ["customs"], licence: { number: "LIC-B-5", validUntil: "2020-01-01" } },
      ownerB, services.KINDS);
    ok("a licence whose date has passed is reported expired",
      expired.ok === true && expired.provider.licence.expired === true);
    const listedForSales = await providers.list({ id: "USR-S-B", role: "sales" });
    const listedForOwner = await providers.list(ownerB);
    ok("a provider's contact reaches the owner and is withheld from a sales account",
      listedForSales.ok === true && listedForOwner.ok === true &&
      listedForOwner.providers.some(function (one) {
        return one.id === createdProvider.provider.id && one.contact &&
          one.contact.email === "ops@hormuz.example";
      }) &&
      listedForSales.providers.every(function (one) { return one.contact === null; }));
    ok("a supplier account reads no provider registry",
      (await providers.list({ id: "USR-SUP-B", role: "supplier" })).permission === "service:read");
    const serviceOne = await services.create({ kind: "freight_sea", title: "Sea freight B one",
      destination: "Hamburg", currency: "USD", providers: [createdProvider.provider.id] }, ownerB);
    const serviceTwo = await services.create({ kind: "freight_sea", title: "Sea freight B two",
      destination: "Rotterdam", currency: "USD", providers: [createdProvider.provider.id] }, ownerB);
    ok("a provider is named by its id on two service requests",
      serviceOne.ok === true && serviceTwo.ok === true &&
      serviceOne.request.providers.indexOf(createdProvider.provider.id) >= 0 &&
      serviceTwo.request.providers.indexOf(createdProvider.provider.id) >= 0 &&
      serviceOne.request.providerIds.indexOf(createdProvider.provider.id) >= 0,
      serviceOne.error || serviceTwo.error);
    ok("an unknown provider id is refused before the service request is made",
      (await services.create({ kind: "freight_sea", title: "Sea freight B bad",
        destination: "Hamburg", currency: "USD", providers: ["PRV-NOT-THERE"] },
        ownerB)).status === 404);
    services.forget();
    providers.forget();

    where = "dedupe";
    const groups = dedupe.find([
      { entity: "party", id: "SUP-1", kind: "supplier",
        company: "Gulf Foods Trading Co. Ltd.", country: "AE" },
      { entity: "buyer", id: "BUY-1", company: "Gulf Foods Trading LLC",
        email: "buy@gulffoods.example", country: "AE" },
      { entity: "supplier", id: "SUP-2", name: "Gulf Foods Trading", country: "AE" },
      { entity: "contact", id: "C-1", name: "Another Person", email: "buy@gulffoods.example" },
      { entity: "party", id: "SUP-3", company: "Anatolia Nuts", country: "TR" },
      { entity: "buyer", id: "BUY-3", company: "Anatolia Nuts", country: "TR" }
    ]);
    const gulf = groups.filter(function (one) { return one.ids.indexOf("SUP-1") >= 0; })[0] || null;
    ok("one company's identities are reported as one group with their ids",
      Boolean(gulf) && gulf.ids.indexOf("BUY-1") >= 0 && gulf.ids.indexOf("SUP-2") >= 0 &&
      gulf.ids.indexOf("C-1") >= 0 && gulf.reasons.indexOf("the same normalised name") >= 0 &&
      gulf.reasons.indexOf("the same e-mail") >= 0, JSON.stringify(gulf));
    const nutGroup = groups.filter(function (one) { return one.ids.indexOf("SUP-3") >= 0; })[0] || null;
    ok("a second company is reported on its own, and a single record is no group",
      Boolean(nutGroup) && nutGroup.ids.indexOf("BUY-3") >= 0 &&
      nutGroup.ids.indexOf("SUP-1") === -1 &&
      groups.every(function (one) { return one.ids.length >= 2; }));
    const byTax = dedupe.find([
      { entity: "party", id: "SUP-T1", company: "Alpha One", taxId: "IR-12345" },
      { entity: "buyer", id: "BUY-T1", company: "Beta Two", taxId: "ir 12345" }
    ]);
    ok("the same tax id joins two differently named records",
      byTax.length === 1 && byTax[0].ids.indexOf("SUP-T1") >= 0 &&
      byTax[0].ids.indexOf("BUY-T1") >= 0 &&
      byTax[0].reasons.indexOf("the same tax id") >= 0);
    ok("a record without an id is not reported and unrelated records stay apart",
      dedupe.find([{ entity: "buyer", company: "No Id Co" },
        { entity: "buyer", id: "BUY-X", company: "No Id Co" }]).length === 0);

    where = "request-edit";
    const madeCase = requestRules.create({ buyerId: "B", product: "Pistachio kernels",
      qty: "20 tons", unit: "t", path: "export", destCountry: "DE" }, 7, 1000);
    ok("a case is opened for the edit rule", madeCase.ok === true);
    const caseRow = madeCase.record;
    caseRow.ownerId = "USR-B";
    const edited = requestRules.edit(caseRow, { qty: "25 tons", incoterm: "CIF" },
      { id: "USR-B", role: "sales" }, 2000);
    ok("a buyer corrects a quantity and the case history shows both values",
      edited.ok === true && caseRow.qty === "25 tons" && caseRow.incoterm === "CIF" &&
      edited.changed.indexOf("qty") >= 0 &&
      edited.history.note.indexOf("20 tons") >= 0 &&
      edited.history.note.indexOf("25 tons") >= 0 &&
      edited.history.changed.qty.before === "20 tons" &&
      edited.history.changed.qty.after === "25 tons" &&
      caseRow.history[0] === edited.history &&
      edited.audit[0].action === "request.edit" &&
      edited.audit[0].before.qty === "20 tons" && edited.audit[0].after.qty === "25 tons",
      JSON.stringify(edited));
    const beforeEdit = JSON.stringify(caseRow);
    ok("an edit with an unknown trade path or an empty product is refused and changes nothing",
      requestRules.edit(caseRow, { path: "space" }, { id: "USR-B", role: "sales" }, 3000).ok === false &&
      requestRules.edit(caseRow, { product: "" }, { id: "USR-B", role: "sales" }, 3000).ok === false &&
      requestRules.edit(caseRow, {}, { id: "USR-B", role: "sales" }, 3000).ok === false &&
      JSON.stringify(caseRow) === beforeEdit);
    requestRules.advance(caseRow, "buyer_check", "owner", "checked", 4000);
    const stillBefore = requestRules.edit(caseRow, { qty: "30 tons" },
      { id: "USR-B", role: "sales" }, 5000);
    ok("a case still before validated is edited after the first check",
      stillBefore.ok === true && caseRow.qty === "30 tons");
    requestRules.advance(caseRow, "validated", "owner", "validated", 6000);
    ok("a case that has reached validated is not edited and its terms stay",
      requestRules.edit(caseRow, { qty: "99 tons" }, { id: "USR-B", role: "sales" }, 7000).ok === false &&
      caseRow.qty === "30 tons");

    where = "pages";
    const readTextB = function (file) {
      return require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8");
    };
    const portalB = readTextB("irx-portal.html");
    const supplierPageB = readTextB("irx-supplier.html");
    const companyB = readTextB("irx-company.html");
    ok("the buyer's page labels a case with its trade path and filters by the four paths",
      portalB.indexOf("pathPick") > 0 && portalB.indexOf("pathFilter") > 0 &&
      portalB.indexOf("domestic") > 0 && portalB.indexOf("export") > 0 &&
      portalB.indexOf("import") > 0 && portalB.indexOf("service") > 0);
    ok("the supplier's page reads its own file and answers the request for information",
      supplierPageB.indexOf("/api/supplier-file") > 0 && supplierPageB.indexOf("fileForm") > 0 &&
      supplierPageB.indexOf("needs_info") > 0);
    ok("the company page reads the 360 view through its route",
      companyB.indexOf("/api/company?id=") > 0 && companyB.indexOf("renderView") > 0 &&
      companyB.indexOf("?id=") > 0);
  } catch (err) {
    ok("the Stage B rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- P1/P2 round 40: channel accounts of a contact, the suppliers, offers and
   threads of one case, a held message and its review, and the image metadata
   taken off before a document is kept. All pure rules; no server, no database. ---- */
(function () {
  const readFile = function (file) {
    return require("fs").readFileSync(require("path").join(__dirname, "..", file), "utf8");
  };
  const scopeForTest = require("../server/scope.js");
  const actions = require("../server/actions.js");
  const boss = scopeForTest.person({ id: "USR-OWNER", role: "owner" });
  const sellerA = scopeForTest.person({ id: "USR-A", role: "sales" });
  const sellerB = scopeForTest.person({ id: "USR-B", role: "sales" });
  const freshDoc = function () {
    return { seq: {}, buyers: [{ id: "BUY-A", company: "A buyer", ownerId: "USR-A" },
      { id: "BUY-B", company: "B buyer", ownerId: "USR-B" }],
      suppliers: [], rfqs: [], requests: [], offers: [], auctions: [], bids: [],
      participants: [], tasks: [], alerts: [], deals: [], messages: [],
      outbox: [], contacts: [], trash: [], log: [] };
  };
  const doc0 = freshDoc();
  doc0.contacts = [{ id: "C-1", name: "Ali Rezaei", title: "Buyer",
    channel: "telegram", at: 1, ownerId: "USR-A" }];
  const added1 = actions.applyAction(doc0, { type: "contact-account-add",
    id: "C-1", channel: "telegram", handle: "@Ali_Rezaei", label: "Personal",
    person: sellerA });
  const added2 = actions.applyAction(doc0, { type: "contact-account-add",
    id: "C-1", channel: "whatsapp", handle: "+98 912 111 2233", person: sellerA });
  const dupAccount = actions.applyAction(doc0, { type: "contact-account-add",
    id: "C-1", channel: "telegram", handle: "ali_rezaei", person: sellerA });
  const badChannel = actions.applyAction(doc0, { type: "contact-account-add",
    id: "C-1", channel: "telepath", handle: "x", person: sellerA });
  const accounts = (doc0.contacts[0] || {}).accounts || [];
  ok("a contact carries several channel accounts of its own, each normalised",
    added1.ok === true && added2.ok === true && accounts.length === 2 &&
    accounts[0].channel === "telegram" && accounts[0].handle === "Ali_Rezaei" &&
    accounts[1].channel === "whatsapp" &&
    accounts[1].handle === "+98 912 111 2233", JSON.stringify(accounts));
  ok("the same channel and handle twice on one contact is a conflict, and an unknown channel is refused",
    dupAccount.ok === false && dupAccount.conflict === true &&
    badChannel.ok === false && accounts.length === 2);
  const removedAccount = actions.applyAction(doc0, { type: "contact-account-remove",
    id: "C-1", channel: "telegram", handle: "ali_rezaei", person: sellerA });
  ok("taking one channel account off keeps the contact and its other account",
    removedAccount.ok === true && removedAccount.channel === "telegram" &&
    (doc0.contacts[0].accounts || []).length === 1 &&
    doc0.contacts[0].accounts[0].channel === "whatsapp" &&
    doc0.contacts.length === 1);
  ok("an account that is not on the contact is refused",
    actions.applyAction(doc0, { type: "contact-account-remove", id: "C-1",
      channel: "telegram", handle: "ali_rezaei", person: sellerA }).ok === false);

  const accountsDoc = freshDoc();
  accountsDoc.contacts = [{ id: "C-1", name: "Sara", title: "Buyer",
    ownerId: "USR-A" }];
  const createdWithAccounts = actions.applyAction(accountsDoc, { type: "contact-create",
    name: "With Accounts", email: "with.accounts@example.com",
    accounts: [{ channel: "telegram", handle: "@with_accounts" }], person: sellerA });
  ok("a contact is created with its channel accounts and keeps its e-mail",
    createdWithAccounts.ok === true &&
    accountsDoc.contacts[0].accounts.length === 1 &&
    accountsDoc.contacts[0].email === "with.accounts@example.com");

  const caseDoc = freshDoc();
  caseDoc.requests = [];
  caseDoc.seq = { req: 1 };
  const opened = actions.applyAction(caseDoc, { type: "request-create",
    buyerId: "BUY-A", product: "Pistachio kernels", qty: 20, unit: "t",
    path: "export", destCountry: "Germany", person: boss });
  const caseId = opened.id;
  const supplierA = actions.applyAction(caseDoc, { type: "request-supplier-add",
    id: caseId, supplierId: "SUP-1", person: boss });
  const supplierB = actions.applyAction(caseDoc, { type: "request-supplier-add",
    id: caseId, supplierId: "SUP-2", person: boss });
  const supplierDup = actions.applyAction(caseDoc, { type: "request-supplier-add",
    id: caseId, supplierId: "SUP-1", person: boss });
  const offer1 = actions.applyAction(caseDoc, { type: "request-offer-add",
    id: caseId, supplierId: "SUP-1", price: 1200, currency: "USD", person: boss });
  const offer2 = actions.applyAction(caseDoc, { type: "request-offer-add",
    id: caseId, supplierId: "SUP-2", price: 1150, currency: "USD", person: boss });
  const offer3 = actions.applyAction(caseDoc, { type: "request-offer-add",
    id: caseId, supplierId: "SUP-1", price: 1190, currency: "USD", person: boss });
  const offerUnknown = actions.applyAction(caseDoc, { type: "request-offer-add",
    id: caseId, supplierId: "SUP-9", price: 1000, currency: "USD", person: boss });
  const caseRow = caseDoc.requests.filter(function (one) { return one.id === caseId; })[0] || {};
  ok("two suppliers sit on one case and each has its own offers",
    supplierA.ok === true && supplierB.ok === true &&
    caseRow.suppliers.length === 2 && supplierDup.ok === false &&
    caseRow.suppliers[0].offers === 2 && caseRow.suppliers[1].offers === 1 &&
    offer1.ok === true && offer2.ok === true && offer3.ok === true &&
    offer1.offer.version === 1 && offer3.offer.version === 2 &&
    offer3.offer.id !== offer1.offer.id &&
    caseRow.offers.length === 3 && offerUnknown.ok === false &&
    caseRow.offers.filter(function (one) { return one.supplierId === "SUP-1"; }).length === 2 &&
    caseRow.offers.filter(function (one) { return one.supplierId === "SUP-2"; }).length === 1,
    JSON.stringify([(caseRow.suppliers || []).length, (caseRow.offers || []).length]));
  const noteA = actions.applyAction(caseDoc, { type: "request-supplier-note",
    id: caseId, supplierId: "SUP-1", text: "We can do 20 t CIF Hamburg", person: boss });
  const noteB = actions.applyAction(caseDoc, { type: "request-supplier-note",
    id: caseId, supplierId: "SUP-2", text: "Our price is 1150 USD", person: boss });
  const noteGone = actions.applyAction(caseDoc, { type: "request-supplier-note",
    id: caseId, supplierId: "SUP-2", text: "" });
  const removedNoReason = actions.applyAction(caseDoc, { type: "request-supplier-remove",
    id: caseId, supplierId: "SUP-1", person: boss });
  const removed = actions.applyAction(caseDoc, { type: "request-supplier-remove",
    id: caseId, supplierId: "SUP-1", reason: "no capacity this month", person: boss });
  const noteRemoved = actions.applyAction(caseDoc, { type: "request-supplier-note",
    id: caseId, supplierId: "SUP-1", text: "later", person: boss });
  ok("each supplier has its own thread of notes and one is never the other",
    noteA.ok === true && noteB.ok === true && noteGone.ok === false &&
    caseRow.threads["SUP-1"].length === 1 &&
    caseRow.threads["SUP-1"][0].text === "We can do 20 t CIF Hamburg" &&
    caseRow.threads["SUP-2"].length === 1 &&
    caseRow.threads["SUP-2"][0].text === "Our price is 1150 USD", JSON.stringify(caseRow.threads));
  ok("taking a supplier off needs its reason, keeps its offers and stops its thread",
    removedNoReason.ok === false && removed.ok === true &&
    caseRow.suppliers.filter(function (one) { return one.id === "SUP-1"; })[0].status === "removed" &&
    caseRow.offers.filter(function (one) { return one.supplierId === "SUP-1"; }).length === 2 &&
    noteRemoved.ok === false);

  const msgDoc2 = freshDoc();
  msgDoc2.messages = [];
  msgDoc2.outbox = [];
  msgDoc2.contacts = [{ id: "C-9", name: "Buyer", channel: "telegram",
    ownerId: "USR-A" }];
  const heldMsg = actions.applyAction(msgDoc2, { type: "message-create",
    fa: "تماس ما +98 912 345 6789 یا t.me/irx_buyer", en: "Call me on +98 912 345 6789",
    to: "12345", channel: "telegram", requestId: "hold-1", person: sellerA });
  ok("a message carrying a phone or a link is held for the owner, not queued",
    heldMsg.ok === true && heldMsg.held === true &&
    heldMsg.flags && heldMsg.flags.phone === true && heldMsg.flags.handle === true &&
    msgDoc2.outbox.length === 0 &&
    msgDoc2.messages[0].held === true && msgDoc2.messages[0].ownerId === "USR-A",
    JSON.stringify([heldMsg, msgDoc2.outbox.length]));
  const reviewBySales = actions.applyAction(msgDoc2, { type: "message-review",
    id: heldMsg.id, decision: "release", person: sellerA });
  const released = actions.applyAction(msgDoc2, { type: "message-review",
    id: heldMsg.id, decision: "release", person: boss });
  const releasedAgain = actions.applyAction(msgDoc2, { type: "message-review",
    id: heldMsg.id, decision: "release", person: boss });
  ok("only a role that holds the held evidence releases a held message, and the release queues it once",
    reviewBySales.ok === false && reviewBySales.permission === "held:read" &&
    released.ok === true && released.queued === true && msgDoc2.outbox.length === 1 &&
    msgDoc2.outbox[0].messageId === heldMsg.id &&
    releasedAgain.ok === false, JSON.stringify([reviewBySales, released]));
  const heldMsg2 = actions.applyAction(msgDoc2, { type: "message-create",
    fa: "ایمیل من a@b.example است", en: "My email is a@b.example",
    to: "12345", channel: "telegram", person: sellerA });
  const rejectedNoReason = actions.applyAction(msgDoc2, { type: "message-review",
    id: heldMsg2.id, decision: "reject", person: boss });
  const stillHeld = msgDoc2.messages[0].held === true && msgDoc2.messages[0].rejected !== true;
  const rejected = actions.applyAction(msgDoc2, { type: "message-review",
    id: heldMsg2.id, decision: "reject", reason: "a leaked address", person: boss });
  ok("a rejected message stays out of the outbox, needs its reason and is recorded as rejected",
    heldMsg2.ok === true && heldMsg2.flags.email === true &&
    rejectedNoReason.ok === false && stillHeld &&
    rejected.ok === true && msgDoc2.outbox.length === 1 &&
    msgDoc2.messages[0].rejected === true && msgDoc2.messages[0].held === false &&
    msgDoc2.messages[0].reviewReason === "a leaked address" &&
    rejected.audit && rejected.audit[0].action === "message.reject",
    JSON.stringify([heldMsg2.flags, rejectedNoReason, rejected.ok, msgDoc2.outbox.length]));

  const docs = require("../server/documents.js");
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x12]),
    Buffer.from("Exif\u0000\u0000", "latin1"), Buffer.alloc(10, 7)]);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1,
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0xff, 0xd9])]);
  const jpegClean = docs.stripMetadata(jpeg, "image/jpeg");
  ok("a JPEG is kept without its EXIF APP1 segment and the pixels stay",
    jpegClean.length === jpeg.length - app1.length &&
    jpegClean.indexOf(Buffer.from("Exif", "latin1")) === -1 &&
    jpegClean[0] === 0xff && jpegClean[1] === 0xd8 &&
    jpegClean[jpegClean.length - 2] === 0xff && jpegClean[jpegClean.length - 1] === 0xd9 &&
    docs.stripMetadata(jpeg, "application/pdf").length === jpeg.length,
    JSON.stringify([jpeg.length, jpegClean.length]));

  const pngChunk = function (type, data) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 4, "ascii");
    return Buffer.concat([head, data, Buffer.alloc(4, 1)]);
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", Buffer.alloc(13, 2)), pngChunk("tEXt", Buffer.from("Author\u0000Camera", "latin1")),
    pngChunk("IEND", Buffer.alloc(0))]);
  const pngClean = docs.stripMetadata(png, "image/png");
  ok("a PNG is kept without its tEXt chunk and keeps its image chunks",
    pngClean.toString("ascii", 1, 4) === "PNG" &&
    pngClean.indexOf(Buffer.from("tEXt", "ascii")) === -1 &&
    pngClean.indexOf(Buffer.from("Author", "ascii")) === -1 &&
    pngClean.indexOf(Buffer.from("IHDR", "ascii")) >= 0 &&
    pngClean.indexOf(Buffer.from("IEND", "ascii")) >= 0 &&
    pngClean.length < png.length,
    JSON.stringify([png.length, pngClean.length]));

  const negRules = require("../server/negotiations.js");
  ok("the negotiation thread is seen by the owner, its supplier and the buyer of the case",
    negRules.sees({ supplierId: "SUP-1", ownerId: "USR-A" },
      { id: "USR-OWNER", role: "owner" }) === true &&
    negRules.sees({ supplierId: "SUP-1", ownerId: "USR-A" },
      { id: "USR-S1", role: "supplier", supplierId: "SUP-1" }) === true &&
    negRules.sees({ supplierId: "SUP-1", ownerId: "USR-A" },
      { id: "USR-A", role: "sales" }) === true &&
    negRules.sees({ supplierId: "SUP-1", ownerId: "USR-A" },
      { id: "USR-S2", role: "supplier", supplierId: "SUP-2" }) === false &&
    negRules.sees({ supplierId: "SUP-1", ownerId: "USR-A" },
      { id: "USR-X", role: "sales" }) === false);

  const sanRules = require("../server/sanctions.js");
  const sanList = [
    { id: "SAN-1", name: "Rafsanjan Pistachio Union", list: "EU consolidated",
      country: "IR", aliases: ["rafsanjan pistachio"] },
    { id: "SAN-2", name: "Gulf Foods Trading", list: "National list",
      country: "AE", aliases: ["gulf foods", "gulf food"] }
  ];
  ok("a sanctions name is compared in its normal form, with the letters unified",
    sanRules.normal("  شركت  رفسنجان ") === sanRules.normal("شرکت رفسنجان") &&
    sanRules.normal("Rafsanjan-Pistachio Union") === "rafsanjan pistachio union");
  const sanHit = sanRules.match(sanList, { name: "شركت رفسنجان پسته",
    aliases: ["Rafsanjan Pistachio Union"], country: "IR" });
  const sanAliasHit = sanRules.match(sanList, { name: "Gulf Food" });
  const sanMiss = sanRules.match(sanList, { name: "Nordhandel GmbH", country: "DE" });
  ok("a sanctions name or its alias is a hit, another name is none, and the country is named",
    sanHit.length === 1 && sanHit[0].id === "SAN-1" && sanHit[0].list === "EU consolidated" &&
    sanHit[0].sameCountry === true && sanAliasHit.length === 1 &&
    sanAliasHit[0].id === "SAN-2" && sanAliasHit[0].sameCountry === false &&
    sanMiss.length === 0 && sanRules.match(sanList, { name: " " }).length === 0);

  const ctrRules = require("../server/contracts.js");
  const ctrA = { kind: "proforma", title: "Proforma 50 t",
    terms: ["FOB Bandar Abbas", "50% advance"] };
  const ctrB = { kind: "proforma", title: "Proforma 50 t",
    terms: ["FOB Bandar Abbas", "50% advance"] };
  const ctrC = { kind: "proforma", title: "Proforma 50 t",
    terms: ["FOB Bandar Abbas", "100% advance"] };
  ok("a contract version has its own digest: the same terms are one digest, a changed term another",
    ctrRules.digest(ctrA) === ctrRules.digest(ctrB) &&
    ctrRules.digest(ctrA).length === 64 &&
    ctrRules.digest(ctrA) !== ctrRules.digest(ctrC) &&
    ctrRules.KINDS.join(",") === "contract,proforma,invoice,certificate" &&
    ctrRules.STATUSES.indexOf("superseded") >= 0 && ctrRules.STATUSES.indexOf("archived") >= 0);

  (async function () {
    try {
      const contracts = ctrRules;
      contracts.forget();
      const ctrCase = { id: "REQ-C1", ownerId: "USR-A", suppliers: [
        { id: "SUP-1", status: "invited" }, { id: "SUP-2", status: "removed" }] };
      const ownerP = { id: "USR-OWNER", role: "owner" };
      const buyerP = { id: "USR-A", role: "sales" };
      const otherP = { id: "USR-B", role: "sales" };
      const supP = { id: "USR-S1", role: "supplier", supplierId: "SUP-1" };
      const supGone = { id: "USR-S2", role: "supplier", supplierId: "SUP-2" };
      const noCase = await contracts.create({ requestId: "REQ-NONE", supplierId: "SUP-1",
        kind: "proforma", title: "Orphan", cases: [ctrCase] }, buyerP);
      const badSup = await contracts.create({ requestId: "REQ-C1", supplierId: "SUP-2",
        kind: "proforma", title: "Removed supplier", cases: [ctrCase] }, buyerP);
      const badKind = await contracts.create({ requestId: "REQ-C1", supplierId: "SUP-1",
        kind: "receipt", title: "Wrong kind", cases: [ctrCase] }, buyerP);
      const otherCase = await contracts.create({ requestId: "REQ-C1", supplierId: "SUP-1",
        kind: "proforma", title: "Other account", cases: [ctrCase] }, otherP);
      const supMakes = await contracts.create({ requestId: "REQ-C1", supplierId: "SUP-1",
        kind: "proforma", title: "Supplier makes", cases: [ctrCase] }, supP);
      const drafted = await contracts.create({ requestId: "REQ-C1", supplierId: "SUP-1",
        kind: "proforma", title: "Proforma 50 t", amount: 120000, currency: "usd",
        terms: ["FOB Bandar Abbas", "50% advance"], cases: [ctrCase] }, buyerP);
      const ctrId = String((drafted.contract && drafted.contract.id) || "");
      ok("a contract is made from an existing case and a supplier still on it, with one of the four kinds",
        noCase.status === 404 && badSup.status === 404 && badKind.status === 400 &&
        otherCase.status === 403 && supMakes.status === 403 &&
        drafted.ok === true && ctrId.indexOf("CTR-") === 0 &&
        drafted.contract.status === "draft" && drafted.contract.version === 1 &&
        drafted.contract.ownerId === "USR-A" && drafted.contract.accepted.buyer === false &&
        drafted.contract.sha256 === "" && drafted.contract.frozen === null,
        JSON.stringify([noCase.status, badSup.status, badKind.status, otherCase.status,
          drafted.ok]).slice(0, 160));
      const editOther = await contracts.edit({ id: ctrId, title: "Stolen" }, otherP);
      const editSup = await contracts.edit({ id: ctrId, title: "Supplier edit" }, supP);
      const editNothing = await contracts.edit({ id: ctrId }, buyerP);
      const edited = await contracts.edit({ id: ctrId, amount: 118000,
        terms: ["FOB Bandar Abbas", "50% advance", "To be agreed"] }, buyerP);
      ok("a draft is edited by its own account, another account or a supplier is refused, and nothing of it freezes yet",
        editOther.status === 403 && editSup.status === 403 && editNothing.status === 400 &&
        edited.ok === true && edited.contract.amount === 118000 &&
        edited.contract.terms.length === 3 && edited.contract.sha256 === "",
        JSON.stringify([editOther.status, editSup.status, editNothing.status]));
      const finalSup = await contracts.finalize({ id: ctrId }, supP);
      const finalized = await contracts.finalize({ id: ctrId }, buyerP);
      const editFinal = await contracts.edit({ id: ctrId, title: "After final" }, buyerP);
      const finalTwice = await contracts.finalize({ id: ctrId }, buyerP);
      ok("finalising freezes the snapshot and its sha256, an edit after it is refused, and it is finalised once",
        finalSup.status === 403 && finalized.ok === true &&
        finalized.contract.status === "final" &&
        finalized.contract.sha256.length === 64 &&
        finalized.contract.frozen && finalized.contract.frozen.amount === 118000 &&
        finalized.contract.frozen.terms.length === 3 &&
        editFinal.status === 400 && finalTwice.conflict === true,
        JSON.stringify([finalSup.status, finalTwice.status, editFinal.status]));
      const acceptOther = await contracts.accept({ id: ctrId, side: "buyer" }, otherP);
      const acceptSupWrongSide = await contracts.accept({ id: ctrId, side: "buyer" }, supP);
      const acceptBySeller = await contracts.accept({ id: ctrId, side: "supplier" }, buyerP);
      const acceptGone = await contracts.accept({ id: ctrId, side: "supplier" }, supGone);
      const acceptBuyer = await contracts.accept({ id: ctrId, side: "buyer" }, buyerP);
      const acceptBuyerAgain = await contracts.accept({ id: ctrId, side: "buyer" }, buyerP);
      const acceptSupplier = await contracts.accept({ id: ctrId, side: "supplier" }, supP);
      const acceptAfter = await contracts.accept({ id: ctrId, side: "buyer" }, buyerP);
      ok("each side accepts a final version once, the second side makes it agreed, and nothing is accepted after",
        acceptOther.status === 403 && acceptSupWrongSide.status === 403 &&
        acceptBySeller.status === 403 && acceptGone.status === 403 &&
        acceptBuyer.ok === true && acceptBuyer.agreed === false &&
        acceptBuyer.contract.accepted.buyer === true &&
        acceptBuyerAgain.conflict === true &&
        acceptSupplier.ok === true && acceptSupplier.agreed === true &&
        acceptSupplier.contract.status === "agreed" &&
        acceptSupplier.contract.agreedAt > 0 &&
        acceptAfter.conflict === true,
        JSON.stringify([acceptOther.status, acceptSupWrongSide.status,
          acceptBySeller.status, acceptGone.status]).slice(0, 160));
      const oldSha = acceptSupplier.contract.sha256;
      const revised = await contracts.revise({ id: ctrId }, buyerP);
      const newId = String((revised.contract && revised.contract.id) || "");
      const oldAfter = await contracts.read({ id: ctrId }, buyerP);
      const acceptOld = await contracts.accept({ id: ctrId, side: "buyer" }, ownerP);
      const acceptDraft = await contracts.accept({ id: newId, side: "buyer" }, buyerP);
      const reviseOld = await contracts.revise({ id: ctrId }, buyerP);
      ok("a new version replaces the agreed one, the old is superseded and keeps its digest and acceptances",
        revised.ok === true && newId.indexOf("CTR-") === 0 && newId !== ctrId &&
        revised.contract.version === 2 && revised.contract.replaces === ctrId &&
        revised.contract.status === "draft" && revised.contract.accepted.buyer === false &&
        revised.contract.sha256 === "" &&
        oldAfter.contract.status === "superseded" &&
        oldAfter.contract.supersededBy === newId &&
        oldAfter.contract.sha256 === oldSha &&
        oldAfter.contract.accepted.buyer === true && oldAfter.contract.accepted.supplier === true &&
        acceptOld.status === 400 && acceptDraft.status === 400 && reviseOld.status === 400,
        JSON.stringify([newId, oldAfter.contract.status, acceptOld.status,
          acceptDraft.status]).slice(0, 160));
      const finalTwo = await contracts.finalize({ id: newId }, buyerP);
      await contracts.accept({ id: newId, side: "buyer" }, buyerP);
      await contracts.accept({ id: newId, side: "supplier" }, supP);
      const archiveSeller = await contracts.archive({ id: newId, reason: "done" }, buyerP);
      const archiveNoReason = await contracts.archive({ id: newId }, ownerP);
      const archived = await contracts.archive({ id: newId, reason: "files closed" }, ownerP);
      const archiveTwice = await contracts.archive({ id: newId, reason: "again" }, ownerP);
      const reviseArchived = await contracts.revise({ id: newId }, ownerP);
      const readSup = await contracts.read({ id: newId }, supP);
      const readOther = await contracts.read({ id: newId }, otherP);
      const listBuyer = await contracts.read({ who: buyerP });
      ok("an agreed version is archived once by the owner or the manager with its reason, and an archived version takes no change",
        finalTwo.ok === true && finalTwo.contract.sha256 === oldSha &&
        archiveSeller.status === 403 && archiveNoReason.status === 400 &&
        archived.ok === true && archived.contract.status === "archived" &&
        archived.contract.archivedReason === "files closed" &&
        archived.contract.accepted.buyer === true &&
        archived.contract.accepted.supplier === true &&
        archiveTwice.conflict === true && reviseArchived.status === 400 &&
        readSup.ok === true && readSup.contract.id === newId &&
        readOther.status === 403 &&
        listBuyer.ok === true && listBuyer.contracts.length === 2 &&
        listBuyer.contracts.some(function (one) {
          return one.id === newId && one.status === "archived";
        }) &&
        listBuyer.contracts.some(function (one) {
          return one.id === ctrId && one.status === "superseded";
        }),
        JSON.stringify([archiveSeller.status, archiveNoReason.status,
          archiveTwice.status, reviseArchived.status]).slice(0, 160));
      contracts.forget();
    } catch (err) {
      ok("the contract room rules failed (" + err.message + ")", false);
    }
  })();

  /* ---- the contract's obligations and signature record: an obligation enters
     the frozen digest only as its definition, its state settles on an agreed
     contract by its own side (waived only by the owner or the manager with a
     reason), and each acceptance keeps the signer's signature of the digest. ---- */
  (async function () {
    try {
      const contracts = ctrRules;
      contracts.forget();
      const pCase = { id: "REQ-O1", ownerId: "USR-A", suppliers: [
        { id: "SUP-1", status: "invited" }] };
      const ownerO = { id: "USR-OWNER", role: "owner" };
      const managerO = { id: "USR-M", role: "manager" };
      const buyerO = { id: "USR-A", role: "sales" };
      const otherO = { id: "USR-B", role: "sales" };
      const supO = { id: "USR-S1", role: "supplier", supplierId: "SUP-1" };
      const plainDigest = contracts.digest({ title: "Same", terms: ["FOB"] });
      const oblDigest = contracts.digest({ title: "Same", terms: ["FOB"],
        obligations: [{ side: "buyer", title: "Pay", dueDate: "2026-06-01" }] });
      const doneDigest = contracts.digest({ title: "Same", terms: ["FOB"],
        obligations: [{ side: "buyer", title: "Pay", dueDate: "2026-06-01",
          status: "done", statusNote: "paid", statusBy: "USR-A", statusAt: 9 }] });
      ok("an obligation's definition enters the contract digest and its settled state does not",
        plainDigest !== oblDigest && oblDigest === doneDigest &&
        contracts.parseObligations(["buyer | Pay the advance | 2026-06-01 | bank"]).ok === true &&
        contracts.parseObligations("supplier | Ship the goods").ok === true &&
        contracts.parseObligations("seller | Pay").ok === false &&
        contracts.parseObligations("buyer | Pay | 2026-02-30").ok === false &&
        contracts.parseObligations(["buyer | Pay", "buyer | pay"]).ok === false &&
        contracts.parseObligations([]).ok === true &&
        contracts.OBLIGATION_STATUSES.join(",") === "pending,done,waived",
        JSON.stringify([plainDigest === oblDigest, oblDigest === doneDigest]));
      const badObl = await contracts.create({ requestId: "REQ-O1", supplierId: "SUP-1",
        kind: "contract", title: "Bad obligation", obligations: ["seller | Deliver"],
        cases: [pCase] }, buyerO);
      const made = await contracts.create({ requestId: "REQ-O1", supplierId: "SUP-1",
        kind: "contract", title: "Obligations contract", amount: 5000, currency: "USD",
        terms: ["FOB Bandar Abbas"],
        obligations: ["buyer | Open the letter of credit | 2026-06-01 | bank",
          "supplier | Ship 20 t | 2026-07-01"],
        cases: [pCase] }, buyerO);
      const id = String((made.contract && made.contract.id) || "");
      const draftAction = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done", note: "too early" }, buyerO);
      const edited = await contracts.edit({ id: id, obligations: [
        "buyer | Open the letter of credit | 2026-06-01 | bank",
        "supplier | Ship 20 t | 2026-07-01",
        "supplier | Provide the certificate | 2026-07-15",
        "buyer | Pay the balance | 2026-08-01"] }, buyerO);
      const editBad = await contracts.edit({ id: id, obligations: ["buyer | "] }, buyerO);
      ok("a contract is made and edited with its obligations, and an obligation settles only on an agreed version",
        badObl.status === 400 && made.ok === true &&
        made.contract.obligations.length === 2 &&
        made.contract.obligations[0].id === "OBL-1" &&
        made.contract.obligations[0].status === "pending" &&
        draftAction.status === 400 && edited.ok === true &&
        edited.contract.obligations.length === 4 && editBad.status === 400,
        JSON.stringify([badObl.status, draftAction.status, editBad.status]).slice(0, 160));
      const fin = await contracts.finalize({ id: id }, buyerO);
      const sha = String((fin.contract && fin.contract.sha256) || "");
      const accBuyer = await contracts.accept({ id: id, side: "buyer", note: "buyer signs" }, buyerO);
      const accSupplier = await contracts.accept({ id: id, side: "supplier", note: "supplier signs" }, supO);
      ok("accepting records each side's signature of the digest signed beside its acceptance",
        fin.ok === true && sha.length === 64 &&
        accBuyer.ok === true && accBuyer.contract.signatures.buyer &&
        accBuyer.contract.signatures.buyer.side === "buyer" &&
        accBuyer.contract.signatures.buyer.signer === "USR-A" &&
        accBuyer.contract.signatures.buyer.accountId === "USR-A" &&
        accBuyer.contract.signatures.buyer.role === "sales" &&
        accBuyer.contract.signatures.buyer.sha256 === sha &&
        accBuyer.contract.signatures.buyer.method === "authenticated acceptance" &&
        accBuyer.contract.signatures.buyer.at > 0 &&
        accBuyer.contract.signatures.buyer.statement.length > 0 &&
        accBuyer.contract.accepts.buyer.by === "USR-A" &&
        accSupplier.ok === true && accSupplier.contract.status === "agreed" &&
        accSupplier.contract.signatures.supplier.signer === "USR-S1" &&
        accSupplier.contract.signatures.supplier.sha256 === sha &&
        accSupplier.contract.accepts.supplier.by === "USR-S1" &&
        accSupplier.contract.signatures.buyer.at === accBuyer.contract.signatures.buyer.at,
        JSON.stringify([fin.status || 200, accBuyer.status || 200, accSupplier.status || 200]));
      const oblOther = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done", note: "not mine" }, otherO);
      const oblWrongSide = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done", note: "supplier on buyer" }, supO);
      const oblBuyerOnSup = await contracts.obligation({ id: id, obligationId: "OBL-2",
        act: "done", note: "buyer on supplier" }, buyerO);
      const oblNoNote = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done" }, buyerO);
      const oblUnknown = await contracts.obligation({ id: id, obligationId: "OBL-9",
        act: "done", note: "x" }, buyerO);
      const oblBadAct = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "pending" }, buyerO);
      const oblDone = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done", note: "the bank opened the credit" }, buyerO);
      const oblDoneTwice = await contracts.obligation({ id: id, obligationId: "OBL-1",
        act: "done", note: "again" }, buyerO);
      const oblWaiveSales = await contracts.obligation({ id: id, obligationId: "OBL-4",
        act: "waived", reason: "sales waives its own" }, buyerO);
      const oblSup = await contracts.obligation({ id: id, obligationId: "OBL-2",
        act: "done", note: "shipped on 15 June" }, supO);
      const oblWaiveNoReason = await contracts.obligation({ id: id, obligationId: "OBL-3",
        act: "waived" }, ownerO);
      const oblWaive = await contracts.obligation({ id: id, obligationId: "OBL-3",
        act: "waived", reason: "the buyer agreed to a later certificate" }, ownerO);
      const oblManagerWaive = await contracts.obligation({ id: id, obligationId: "OBL-4",
        act: "waived", reason: "the balance was settled by offset" }, managerO);
      const afterActions = await contracts.read({ id: id }, buyerO);
      ok("each side settles only its own obligation once, only the owner or the manager waives with a reason, and the digest never moves",
        oblOther.status === 403 && oblWrongSide.status === 403 &&
        oblBuyerOnSup.status === 403 && oblNoNote.status === 400 &&
        oblUnknown.status === 404 && oblBadAct.status === 400 &&
        oblDone.ok === true && oblDone.obligation.status === "done" &&
        oblDone.obligation.statusNote === "the bank opened the credit" &&
        oblDone.obligation.statusBy === "USR-A" && oblDoneTwice.conflict === true &&
        oblWaiveSales.status === 403 && oblSup.ok === true &&
        oblWaiveNoReason.status === 400 && oblWaive.ok === true &&
        oblWaive.obligation.status === "waived" &&
        oblWaive.obligation.statusNote === "the buyer agreed to a later certificate" &&
        oblManagerWaive.ok === true && oblManagerWaive.obligation.status === "waived" &&
        afterActions.contract.sha256 === sha &&
        contracts.digest(afterActions.contract) === sha &&
        afterActions.contract.frozen.obligations.length === 4 &&
        afterActions.contract.frozen.obligations[0].status === undefined &&
        afterActions.contract.obligations[0].status === "done" &&
        afterActions.contract.obligations[1].status === "done" &&
        afterActions.contract.obligations[2].status === "waived" &&
        afterActions.contract.obligations[2].statusBy === "USR-OWNER" &&
        afterActions.contract.obligations[3].status === "waived" &&
        afterActions.contract.obligations[3].statusBy === "USR-M" &&
        afterActions.contract.signatures.buyer.sha256 === sha &&
        afterActions.contract.signatures.supplier.sha256 === sha,
        JSON.stringify([oblOther.status, oblWrongSide.status, oblBuyerOnSup.status,
          oblNoNote.status, oblUnknown.status, oblBadAct.status, oblDoneTwice.status,
          oblWaiveSales.status, oblWaiveNoReason.status]).slice(0, 200));
      const revised = await contracts.revise({ id: id }, buyerO);
      const newId = String((revised.contract && revised.contract.id) || "");
      const oldRead = await contracts.read({ id: id }, buyerO);
      ok("a new version copies the obligations as pending and the superseded version keeps its settled state and signature",
        revised.ok === true && newId !== id && revised.contract.status === "draft" &&
        revised.contract.obligations.length === 4 &&
        revised.contract.obligations.every(function (one) {
          return one.status === "pending" && one.statusBy === "" && one.statusAt === 0;
        }) &&
        revised.contract.signatures.buyer === null &&
        oldRead.contract.status === "superseded" &&
        oldRead.contract.obligations[0].status === "done" &&
        oldRead.contract.signatures.buyer.sha256 === sha &&
        oldRead.contract.sha256 === sha,
        JSON.stringify([newId, revised.contract && revised.contract.status]).slice(0, 160));
      await contracts.finalize({ id: newId }, buyerO);
      await contracts.accept({ id: newId, side: "buyer", note: "new buyer" }, buyerO);
      await contracts.accept({ id: newId, side: "supplier", note: "new supplier" }, supO);
      const newDone = await contracts.obligation({ id: newId, obligationId: "OBL-1",
        act: "done", note: "done on the new version" }, buyerO);
      const newSha = String((newDone.contract && newDone.contract.sha256) || "");
      const newArchive = await contracts.archive({ id: newId, reason: "round 60 done" }, ownerO);
      const afterArchive = await contracts.obligation({ id: newId, obligationId: "OBL-2",
        act: "done", note: "too late" }, supO);
      ok("an archived contract takes no obligation action and keeps its digest and signatures",
        newDone.ok === true && newSha.length === 64 && newSha !== sha &&
        newDone.contract.obligations[0].status === "done" &&
        newDone.contract.obligations[1].status === "pending" &&
        newDone.contract.signatures.buyer.sha256 === newSha &&
        newDone.contract.signatures.supplier.sha256 === newSha &&
        newArchive.ok === true && newArchive.contract.status === "archived" &&
        afterArchive.status === 400,
        JSON.stringify([newDone.status || 200, newArchive.status || 200,
          afterArchive.status]).slice(0, 160));
      const dealCase = { id: "REQ-D1", ownerId: "USR-A", suppliers: [
        { id: "SUP-1", status: "invited" }] };
      const dealRow = { id: "DEAL-1", requestId: "REQ-D1" };
      const otherDeal = { id: "DEAL-2", requestId: "REQ-OTHER" };
      const badDeal = await contracts.create({ requestId: "REQ-D1", supplierId: "SUP-1",
        dealId: "DEAL-9", kind: "contract", title: "Bad deal", terms: ["FOB"],
        cases: [dealCase], deals: [dealRow, otherDeal] }, buyerO);
      const wrongDeal = await contracts.create({ requestId: "REQ-D1", supplierId: "SUP-1",
        dealId: "DEAL-2", kind: "contract", title: "Wrong deal", terms: ["FOB"],
        cases: [dealCase], deals: [dealRow, otherDeal] }, buyerO);
      const linked = await contracts.create({ requestId: "REQ-D1", supplierId: "SUP-1",
        dealId: "DEAL-1", kind: "contract", title: "Linked contract", terms: ["FOB"],
        cases: [dealCase], deals: [dealRow, otherDeal] }, buyerO);
      const linkedId = String((linked.contract && linked.contract.id) || "");
      const editWrongDeal = await contracts.edit({ id: linkedId, dealId: "DEAL-2",
        deals: [dealRow, otherDeal] }, buyerO);
      const frozenLink = await contracts.finalize({ id: linkedId }, buyerO);
      const editLinked = await contracts.edit({ id: linkedId, dealId: "DEAL-2",
        deals: [dealRow, otherDeal] }, buyerO);
      ok("a contract names the deal of its own case, the wrong case or an unknown deal is refused, and the link is frozen",
        badDeal.status === 404 && wrongDeal.status === 400 &&
        linked.ok === true && linked.contract.dealId === "DEAL-1" &&
        editWrongDeal.status === 400 &&
        frozenLink.ok === true && frozenLink.contract.frozen.dealId === "DEAL-1" &&
        editLinked.status === 400,
        JSON.stringify([badDeal.status, wrongDeal.status, editWrongDeal.status,
          editLinked.status]).slice(0, 160));
      contracts.forget();
    } catch (err) {
      ok("the contract obligations and signature rules failed (" + err.message + ")", false);
    }
  })();

  (async function () {
    try {
      const mstore = require("../server/marketstore.js");
      mstore.forget();
      const mOwner = { id: "USR-OWNER", role: "owner" };
      const mBuyer = { id: "USR-A", role: "sales" };
      const mTrade = { id: "USR-T", role: "trade" };
      const mHead = "product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt,supplierRef,validUntil\n";
      const mCsv = mHead +
        "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
        "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
        "almonds,GLOBAL_REFERENCE_PRICE,9.10,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
        "dates,GLOBAL_REFERENCE_PRICE,abc,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
        "saffron,VERIFIED_SUPPLIER_QUOTE,110,USD,kg,SRC-quote,2026-03-01,2026-03-02,SUP-9,2030-01-01\n";
      const mSalesImport = await mstore.propose({ csv: mCsv }, mBuyer);
      const mNoCsv = await mstore.propose({ csv: "" }, mTrade);
      const mBadCsv = await mstore.propose({ csv: "product,value\npistachio,7.4" }, mTrade);
      const mBadUrl = await mstore.propose({ csv: mCsv, sourceUrl: "not-a-url" }, mTrade);
      const mDraft = await mstore.propose({ csv: mCsv, fileName: "prices.csv",
        sourceName: "Open reference", sourceUrl: "https://example.org/list" }, mTrade);
      const mId = String((mDraft.review && mDraft.review.id) || "");
      ok("a market CSV import is held for review: every line counted, a failed line named and a duplicate skipped",
        mSalesImport.status === 403 && mNoCsv.status === 400 && mBadCsv.status === 400 &&
        mBadUrl.status === 400 && mDraft.ok === true && mId.indexOf("MKR-") === 0 &&
        mDraft.review.status === "pending" &&
        mDraft.review.counts.lines === 5 && mDraft.review.counts.good === 3 &&
        mDraft.review.counts.bad === 1 && mDraft.review.counts.skipped === 1 &&
        mDraft.review.good.length === 3 &&
        mDraft.review.good[0].line === 2 && mDraft.review.good[0].id.indexOf("PRC-") === 0 &&
        mDraft.review.bad[0].line === 5 && mDraft.review.bad[0].why.indexOf("positive value") >= 0 &&
        mDraft.review.skipped[0].line === 3 &&
        mDraft.review.skipped[0].why.indexOf("duplicate in this file") >= 0 &&
        mDraft.review.imported.length === 0,
        JSON.stringify([mSalesImport.status, mDraft.review && mDraft.review.counts]).slice(0, 160));
      const mListBefore = await mstore.list({ who: mOwner });
      const mSalesRead = await mstore.list({ who: mBuyer });
      const mSalesApprove = await mstore.approve({ id: mId }, mBuyer);
      const mApprove = await mstore.approve({ id: mId }, mOwner);
      const mApproveTwice = await mstore.approve({ id: mId }, mOwner);
      const mListAfter = await mstore.list({ who: mOwner });
      const mReadReview = await mstore.list({ id: mId }, mOwner);
      ok("nothing is recorded before the owner approves, then each candidate is recorded once",
        mListBefore.ok === true && mListBefore.count === 0 &&
        mSalesRead.status === 403 && mSalesApprove.status === 403 &&
        mApprove.ok === true && mApprove.imported === 3 && mApprove.skipped === 0 &&
        mApprove.review.status === "approved" &&
        mApprove.review.imported.length === 3 &&
        mApproveTwice.conflict === true &&
        mListAfter.ok === true && mListAfter.count === 3 &&
        mReadReview.ok === true && mReadReview.review.status === "approved",
        JSON.stringify([mListBefore.count, mApprove.imported, mApproveTwice.status]).slice(0, 160));
      const mAgain = await mstore.propose({ csv: mCsv +
        "barberry,GLOBAL_REFERENCE_PRICE,12,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" }, mTrade);
      const mAgainId = String((mAgain.review && mAgain.review.id) || "");
      ok("a second import of the same file skips what is already recorded and keeps only the new line",
        mAgain.ok === true && mAgain.review.counts.skipped === 4 &&
        mAgain.review.counts.bad === 1 && mAgain.review.counts.good === 1 &&
        mAgain.review.good[0].product === "barberry" && mAgain.review.good[0].line === 7 &&
        mAgain.review.good[0].id.indexOf("PRC-") === 0,
        JSON.stringify(mAgain.review && mAgain.review.counts).slice(0, 140));
      const mRejectNoReason = await mstore.reject({ id: mAgainId }, mOwner);
      const mBuyerReject = await mstore.reject({ id: mAgainId, reason: "x" }, mBuyer);
      const mRejected = await mstore.reject({ id: mAgainId, reason: "not this month" }, mOwner);
      const mApproveRejected = await mstore.approve({ id: mAgainId }, mOwner);
      const mCountAfter = await mstore.list({ who: mOwner });
      ok("a rejected import records nothing, needs its reason and is decided once",
        mRejectNoReason.status === 400 && mBuyerReject.status === 403 &&
        mRejected.ok === true && mRejected.review.status === "rejected" &&
        mRejected.review.rejectReason === "not this month" &&
        mApproveRejected.conflict === true && mCountAfter.count === 3,
        JSON.stringify([mRejectNoReason.status, mBuyerReject.status,
          mApproveRejected.status]).slice(0, 140));
      const mPublic = await mstore.list({ public: true, who: mBuyer });
      ok("the public market view shows the reference price and never a private quote's number or supplier",
        mPublic.ok === true && mPublic.prices.length === 3 &&
        mPublic.prices.some(function (one) {
          return one.available === true && one.product === "pistachio";
        }) &&
        mPublic.prices.some(function (one) {
          return one.available === false && one.product === "saffron";
        }) &&
        JSON.stringify(mPublic.prices).indexOf("SUP-9") === -1 &&
        (await mstore.list({ who: mBuyer })).status === 403,
        JSON.stringify(mPublic.prices).slice(0, 140));
      mstore.forget();
    } catch (err) {
      ok("the market import rules failed (" + err.message + ")", false);
    }
  })();

  (async function () {
    try {
      const negotiations = negRules;
      negotiations.forget();
      const caseRow = { id: "REQ-1", ownerId: "USR-A",
        suppliers: [{ id: "SUP-1", status: "invited" }, { id: "SUP-2", status: "invited" }] };
    const ownerP = { id: "USR-OWNER", role: "owner" };
    const buyerP = { id: "USR-A", role: "sales" };
    const supP = { id: "USR-S1", role: "supplier", supplierId: "SUP-1" };
    const supOther = { id: "USR-S2", role: "supplier", supplierId: "SUP-2" };
    const stranger = { id: "USR-X", role: "sales" };
    const opened = await negotiations.open({ requestId: "REQ-1", supplierId: "SUP-1",
      cases: [caseRow] }, buyerP);
    const openedAgain = await negotiations.open({ requestId: "REQ-1", supplierId: "SUP-1",
      cases: [caseRow] }, buyerP);
    const noSupplier = await negotiations.open({ requestId: "REQ-1", supplierId: "SUP-9",
      cases: [caseRow] }, ownerP);
    const noCase = await negotiations.open({ requestId: "REQ-NONE", supplierId: "SUP-1",
      cases: [caseRow] }, ownerP);
    const negId = opened.negotiation && opened.negotiation.id;
    ok("a negotiation opens once per case and supplier; a missing case or supplier is refused",
      opened.ok === true && opened.repeated === false && Boolean(negId) &&
      openedAgain.ok === true && openedAgain.repeated === true &&
      openedAgain.negotiation.id === negId && noSupplier.status === 404 &&
      noCase.status === 404, JSON.stringify([opened, openedAgain]));
    const buyerPost = await negotiations.post({ id: negId, side: "buyer",
      account: "@buyer_a", channel: "telegram", text: "we need 20 t CIF",
      requestId: "neg-req-1" }, buyerP);
    const buyerRepeat = await negotiations.post({ id: negId, side: "buyer",
      account: "@buyer_a", channel: "telegram", text: "we need 20 t CIF",
      requestId: "neg-req-1" }, buyerP);
    const supplierPost = await negotiations.post({ id: negId, side: "supplier",
      account: "+98 912 111 2233", channel: "whatsapp", text: "we can offer 1200",
      requestId: "neg-req-2" }, supP);
    const wrongSide = await negotiations.post({ id: negId, side: "supplier",
      account: "+98 912 111 2233", channel: "whatsapp", text: "other supplier",
      requestId: "neg-req-3" }, supOther);
    const noAccount = await negotiations.post({ id: negId, side: "buyer",
      channel: "telegram", text: "no account", requestId: "neg-req-4" }, buyerP);
    const strangerPost = await negotiations.post({ id: negId, side: "buyer",
      account: "@x", channel: "telegram", text: "hi", requestId: "neg-req-5" }, stranger);
    ok("both sides post with their channel account, one requestId is one event, and a stranger is refused",
      buyerPost.ok === true && buyerPost.repeated === false &&
      buyerRepeat.ok === true && buyerRepeat.repeated === true &&
      buyerRepeat.event.id === buyerPost.event.id &&
      supplierPost.ok === true && supplierPost.event.side === "supplier" &&
      wrongSide.status === 403 && noAccount.status === 400 &&
      strangerPost.status === 403 &&
      supplierPost.negotiation.events.length === 2,
      JSON.stringify([buyerPost, supplierPost, wrongSide]));
    const supplierList = await negotiations.read({ who: supP });
    const buyerList = await negotiations.read({ who: buyerP });
    const otherList = await negotiations.read({ who: supOther });
    const strangerList = await negotiations.read({ who: stranger });
    ok("the thread is read by the buyer, its supplier and the owner, and by no other account",
      supplierList.ok === true && supplierList.negotiations.length === 1 &&
      buyerList.ok === true && buyerList.negotiations.length === 1 &&
      otherList.ok === true && otherList.negotiations.length === 0 &&
      strangerList.negotiations.length === 0);
    const closedByBuyer = await negotiations.close({ id: negId, reason: "done" }, buyerP);
    const closed = await negotiations.close({ id: negId, reason: "price agreed" }, ownerP);
    const closedTwice = await negotiations.close({ id: negId, reason: "again" }, ownerP);
    const afterClose = await negotiations.post({ id: negId, side: "buyer",
      account: "@buyer_a", channel: "telegram", text: "late", requestId: "neg-req-6" }, buyerP);
    ok("closing is the owner's, needs its reason, is done once and a closed thread takes no message",
      closedByBuyer.status === 403 && closed.ok === true &&
      closed.negotiation.status === "closed" &&
      closed.negotiation.closedReason === "price agreed" &&
      closedTwice.conflict === true && afterClose.status === 400,
      JSON.stringify([closedByBuyer.status, closedTwice, afterClose]));
    negotiations.forget();
  } catch (err) {
    ok("the negotiation room rules failed (" + err.message + ")", false);
  }
})();

  const scopeRules = require("../server/scope.js");
  const A = scopeRules.person({ id: "USR-A", role: "sales" });
  const B = scopeRules.person({ id: "USR-B", role: "sales" });
  ok("a scoped account changes its own channel accounts and case supplier and never another's",
    scopeRules.checkChange(A, { type: "contact-account-add", id: "C-1" },
      { contacts: [{ id: "C-1", ownerId: "USR-A" }] }).ok === true &&
    scopeRules.checkChange(A, { type: "contact-account-remove", id: "C-1" },
      { contacts: [{ id: "C-1", ownerId: "USR-B" }] }).ok === false &&
    scopeRules.checkChange(A, { type: "request-supplier-note", id: "REQ-1" },
      { requests: [{ id: "REQ-1", ownerId: "USR-A" }] }).ok === true &&
    scopeRules.checkChange(A, { type: "request-offer-add", id: "REQ-1" },
      { requests: [{ id: "REQ-1", ownerId: "USR-B" }] }).ok === false &&
    scopeRules.checkChange(A, { type: "message-review", id: "MSG-1" },
      { messages: [{ id: "MSG-1", ownerId: "USR-A" }] }).ok === true &&
    scopeRules.checkChange(B, { type: "message-review", id: "MSG-1" },
      { messages: [{ id: "MSG-1", ownerId: "USR-A" }] }).ok === false);
  ok("the new change types are in the scope table and the channel list is one list",
    ["contact-account-add", "contact-account-remove", "request-supplier-add",
      "request-supplier-remove", "request-offer-add", "request-supplier-note",
      "case-task-add", "case-task-done", "case-task-cancel",
      "message-review"].every(function (type) {
      return Boolean(scopeRules.CHANGES[type]);
    }) && readFile("irx-command.html").indexOf("data-openchat") > 0);
  /* A follow-up is a line of the case it names: the account that owns the case
     writes, closes and drops it, and another account's case is refused — the
     change, the case it names and the row it lands on are one check. */
  ok("a follow-up is changed only on the case the account owns",
    scopeRules.checkChange(A, { type: "case-task-add", caseId: "REQ-1" },
      { requests: [{ id: "REQ-1", ownerId: "USR-A" }] }).ok === true &&
    scopeRules.checkChange(A, { type: "case-task-done", caseId: "REQ-1",
      taskId: "CT-1" }, { requests: [{ id: "REQ-1", ownerId: "USR-A" }] }).ok === true &&
    scopeRules.checkChange(A, { type: "case-task-cancel", caseId: "REQ-1",
      taskId: "CT-1" }, { requests: [{ id: "REQ-1", ownerId: "USR-B" }] }).ok === false &&
    scopeRules.checkChange(A, { type: "case-task-add", caseId: "REQ-NONE" },
      { requests: [{ id: "REQ-1", ownerId: "USR-A" }] }).ok === false &&
    scopeRules.checkChange(A, { type: "case-task-add" },
      { requests: [{ id: "REQ-1", ownerId: "USR-A" }] }).ok === false);
  /* ---- round 41: the structured payment terms and the cheque ---- */
  const payRules = require("../server/paymentterms.js");
  const payCash = payRules.parse({ method: "cash" });
  const payCheque = payRules.parse({ method: "cheque", dueDate: "2026-02-01",
    chequeNo: "CH-778899", bank: "Bank Melli", note: "on delivery" });
  const payNoNo = payRules.parse({ method: "cheque", dueDate: "2026-02-01" });
  const payNoBank = payRules.parse({ method: "cheque", dueDate: "2026-02-01",
    chequeNo: "CH-1" });
  const paySight = payRules.parse({ method: "cheque", chequeNo: "CH-1", bank: "Melli" });
  const payLc = payRules.parse({ method: "lc", bank: "Bank Saderat" });
  const payLcNoBank = payRules.parse({ method: "lc" });
  const payInstal = payRules.parse({ method: "instalment", dueDate: "2026-03-01", count: 4 });
  const payInstalNoDue = payRules.parse({ method: "instalment", count: 4 });
  const payInstalBad = payRules.parse({ method: "instalment", dueDate: "2026-03-01", count: 0 });
  const payBadDay = payRules.parse({ method: "cash", dueDate: "2026-02-30" });
  const payBadMethod = payRules.parse({ method: "bitcoin" });
  const payNone = payRules.parse(undefined);
  ok("a structured payment term is cash, cheque, letter of credit or instalment, with its own fields",
    payCash.ok === true && payCash.payment.method === "cash" &&
    payCheque.ok === true && payCheque.payment.chequeNo === "CH-778899" &&
    payCheque.payment.bank === "Bank Melli" &&
    payCheque.payment.dueDate === "2026-02-01" &&
    payLc.ok === true && payLc.payment.bank === "Bank Saderat" &&
    payInstal.ok === true && payInstal.payment.count === 4 &&
    payNone.ok === true && payNone.payment === null &&
    payRules.METHODS.join(",") === "cash,cheque,lc,instalment");
  ok("a cheque needs its date, its number and its bank; a letter of credit its bank; an instalment its date",
    payNoNo.ok === false && payNoBank.ok === false && paySight.ok === false &&
    payLcNoBank.ok === false && payInstalNoDue.ok === false &&
    payInstalBad.ok === false && payBadDay.ok === false && payBadMethod.ok === false,
    JSON.stringify([payNoNo.error, payLcNoBank.error, payInstalBad.error]));
  ok("the one short line of a structured payment names its method, its date and its cheque",
    payRules.line(payCheque.payment).indexOf("cheque") === 0 &&
    payRules.line(payCheque.payment).indexOf("due 2026-02-01") > 0 &&
    payRules.line(payCheque.payment).indexOf("CH-778899") > 0 &&
    payRules.line(null) === "" &&
    payRules.view({ method: "bitcoin" }) === null &&
    payRules.view(payCheque.payment).chequeNo === "CH-778899");

  /* ---- round 41: the WebP and GIF metadata ---- */
  const webpChunk = function (name, data) {
    const head = Buffer.alloc(8);
    head.write(name, 0, 4, "ascii");
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const webpFlags = Buffer.alloc(10, 0);
  webpFlags[0] = 0x0c;
  const webp = Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.alloc(4),
    Buffer.from("WEBP", "ascii"), webpChunk("VP8X", webpFlags),
    webpChunk("EXIF", Buffer.from("Exif\u0000\u0000camera-place", "latin1")),
    webpChunk("XMP ", Buffer.from("<x:xmpmeta>author</x:xmpmeta>", "latin1")),
    webpChunk("VP8 ", Buffer.from([1, 2, 3, 4, 5, 6]))]);
  webp.writeUInt32LE(webp.length - 8, 4);
  const webpClean = docs.stripMetadata(webp, "image/webp");
  ok("a WebP is kept without its EXIF and XMP chunks, its VP8X flags are cleared and the pixels stay",
    webpClean.indexOf(Buffer.from("EXIF", "ascii")) === -1 &&
    webpClean.indexOf(Buffer.from("XMP ", "ascii")) === -1 &&
    webpClean.indexOf(Buffer.from("VP8X", "ascii")) >= 0 &&
    webpClean.indexOf(Buffer.from("VP8 ", "ascii")) >= 0 &&
    webpClean[20] === 0x00 &&
    webpClean.readUInt32LE(4) === webpClean.length - 8 &&
    webpClean.length === webp.length - webpChunk("EXIF", Buffer.from("Exif\u0000\u0000camera-place", "latin1")).length -
      webpChunk("XMP ", Buffer.from("<x:xmpmeta>author</x:xmpmeta>", "latin1")).length &&
    docs.stripMetadata(webp, "image/jpeg").equals(webp) === true &&
    docs.stripMetadata(Buffer.from("RIFF\u0004\u0000\u0000\u0000WEBP", "latin1"), "image/webp").length === 12,
    JSON.stringify([webp.length, webpClean.length, webpClean[20]]));
  const gifSub = function (data) {
    return Buffer.concat([Buffer.from([data.length]), Buffer.from(data, "latin1"), Buffer.from([0])]);
  };
  const gifImage = Buffer.concat([Buffer.from([0x2c]), Buffer.alloc(9, 0),
    Buffer.from([2]), gifSub("pixels")]);
  const gif = Buffer.concat([Buffer.from("GIF89a", "ascii"), Buffer.alloc(7, 0),
    Buffer.from([0x21, 0xfe]), gifSub("comment by the camera app"), gifImage, Buffer.from([0x3b])]);
  const gifClean = docs.stripMetadata(gif, "image/gif");
  ok("a GIF is kept without its comment block and its image block stays byte for byte",
    gifClean.toString("ascii", 0, 6) === "GIF89a" &&
    gifClean.indexOf(Buffer.from("comment by the camera app", "latin1")) === -1 &&
    gifClean.indexOf(gifImage) >= 0 &&
    gifClean.length === gif.length - (2 + gifSub("comment by the camera app").length) &&
    gifClean[gifClean.length - 1] === 0x3b &&
    docs.stripMetadata(Buffer.from("not a gif at all", "latin1"), "image/gif").length === 16,
    JSON.stringify([gif.length, gifClean.length]));

  /* ---- round 41: the disclosure allow-list and the bypass filter ---- */
  const discRules = require("../server/disclosure.js");
  const discPick = discRules.fieldsOf("request", "product, buyerMessage, qty");
  const discPartyPick = discRules.fieldsOf("party", "company,contact,country");
  ok("the disclosure fields are an allow-list per subject kind, and a private detail is not one by default",
    discPick.fields.indexOf("product") !== -1 && discPick.fields.indexOf("qty") !== -1 &&
    discPick.allowed.indexOf("product") !== -1 && discPick.allowed.indexOf("qty") !== -1 &&
    discPick.allowed.indexOf("buyerMessage") === -1 &&
    discRules.KIND_FIELDS.request.indexOf("buyerMessage") === -1 &&
    discRules.KIND_FIELDS.request.indexOf("payment") !== -1 &&
    discPartyPick.allowed.indexOf("company") !== -1 &&
    discPartyPick.allowed.indexOf("contact") === -1 &&
    discRules.KIND_FIELDS.party.indexOf("contact") === -1 &&
    discRules.scanOf({ deliveryPlace: "Tehran, call +98 912 111 2233" },
      ["deliveryPlace"]).held === true &&
    discRules.scanOf({ product: "Pistachio kernels" }, ["product"]).held === false &&
    discRules.project({ held: true, fields: ["product"] }, { product: "x" }) === null &&
    discRules.project({ held: false, fields: ["product"] }, { product: "x", qty: 20 }).qty === undefined);

  /* ---- round 41: the finance summary days ---- */
  const finRules = require("../server/finance.js");
  ok("a period of the finance summary is two real days, the first not after the last",
    finRules.dayOf("2026-03-01") === "2026-03-01" &&
    finRules.dayOf("2026-02-30") === "" && finRules.dayOf("") === "" &&
    finRules.dayAt(Number(new Date("2026-03-01T12:00:00Z"))) === "2026-03-01" &&
    finRules.dayAt(0) === "" && finRules.MAX_DAYS === 366);

  (async function () {
    try {
      const payments = require("../server/negotiations.js");
      const negCase = { id: "REQ-PAY1", ownerId: "USR-OWN", suppliers: [
        { id: "SUP-9", status: "invited" }] };
      const negOwner = { id: "USR-OWN", role: "owner" };
      const negBuyer = { id: "USR-BUY", role: "sales" };
      const negOpened = await payments.open({ requestId: "REQ-PAY1", supplierId: "SUP-9",
        cases: [negCase] }, negBuyer);
      const negId = String((negOpened.negotiation && negOpened.negotiation.id) || "");
      const plain = await payments.post({ id: negId, side: "buyer", account: "@b",
        channel: "telegram", text: "we need 20 t CIF", requestId: "n-1" }, negBuyer);
      const flagged = await payments.post({ id: negId, side: "buyer", account: "@b",
        channel: "telegram", text: "write me at buyer@example.com", requestId: "n-2" }, negBuyer);
      ok("a negotiation message with an email, phone, link, handle or QR code is held for the owner",
        plain.ok === true && plain.held === false && plain.event.held === false &&
        flagged.ok === true && flagged.held === true && flagged.event.held === true &&
        flagged.flags.email === true &&
        flagged.negotiation.events.some(function (one) {
          return one.id === flagged.event.id && one.held === true;
        }), JSON.stringify([plain.held, flagged.held]));
      const reviewByBuyer = await payments.review({ id: negId,
        eventId: flagged.event.id, decision: "release" }, negBuyer);
      const reviewNoReason = await payments.review({ id: negId,
        eventId: flagged.event.id, decision: "reject" }, negOwner);
      const released = await payments.review({ id: negId,
        eventId: flagged.event.id, decision: "release" }, negOwner);
      const releasedTwice = await payments.review({ id: negId,
        eventId: flagged.event.id, decision: "release" }, negOwner);
      ok("a held negotiation message is released or rejected once by the owner or the manager",
        reviewByBuyer.status === 403 && reviewNoReason.status === 400 &&
        released.ok === true && released.event.held === false &&
        released.negotiation.events.filter(function (one) {
          return one.id === flagged.event.id;
        })[0].held === false &&
        releasedTwice.conflict === true,
        JSON.stringify([reviewByBuyer.status, reviewNoReason.status, releasedTwice.status]));
    } catch (err) {
      ok("the negotiation review rules failed (" + err.message + ")", false);
    }
  })();

  (async function () {
    try {
      const ctrs = require("../server/contracts.js");
      const ctrCase = { id: "REQ-CT1", ownerId: "USR-CT41", suppliers: [
        { id: "SUP-1", status: "invited" }] };
      const ctrOwner = { id: "USR-OWN", role: "owner" };
      const ctrBuyer = { id: "USR-CT41", role: "sales" };
      const ctrHeld = await ctrs.create({ requestId: "REQ-CT1", supplierId: "SUP-1",
        kind: "contract", title: "Contract with a way round", amount: 1000, currency: "USD",
        terms: ["FOB Bandar Abbas"], text: "questions: call +98 912 111 2233",
        cases: [ctrCase] }, ctrBuyer);
      const ctrHeldId = String((ctrHeld.contract && ctrHeld.contract.id) || "");
      const ctrClean = await ctrs.create({ requestId: "REQ-CT1", supplierId: "SUP-1",
        kind: "contract", title: "Clean contract", amount: 1000, currency: "USD",
        terms: ["FOB Bandar Abbas"], text: "delivery in thirty days",
        cases: [ctrCase] }, ctrBuyer);
      ok("a contract whose title, terms or text carries a way round IRX is held; a clean one is not",
        ctrHeld.ok === true && ctrHeld.contract.held === true &&
        ctrHeld.contract.flags.phone === true && ctrHeld.contract.review === null &&
        ctrClean.ok === true && ctrClean.contract.held === false &&
        ctrClean.contract.flags === null,
        JSON.stringify([ctrHeld.contract && ctrHeld.contract.held,
          ctrClean.contract && ctrClean.contract.held]));
      const ctrFinal = await ctrs.finalize({ id: ctrHeldId }, ctrBuyer);
      const ctrSha = ctrFinal.contract.sha256;
      const ctrReviewBuyer = await ctrs.review({ id: ctrHeldId, decision: "release" }, ctrBuyer);
      const ctrRejectNoReason = await ctrs.review({ id: ctrHeldId, decision: "reject" }, ctrOwner);
      const ctrReleased = await ctrs.review({ id: ctrHeldId, decision: "release" }, ctrOwner);
      const ctrAgain = await ctrs.review({ id: ctrHeldId, decision: "release" }, ctrOwner);
      ok("a held contract is released once by the owner, the manager or compliance, and its digest never moves",
        ctrFinal.ok === true && ctrSha.length === 64 &&
        ctrReviewBuyer.status === 403 && ctrRejectNoReason.status === 400 &&
        ctrReleased.ok === true && ctrReleased.contract.held === false &&
        ctrReleased.contract.review.decision === "release" &&
        ctrReleased.contract.sha256 === ctrSha &&
        ctrReleased.contract.frozen.amount === 1000 &&
        ctrAgain.conflict === true,
        JSON.stringify([ctrReviewBuyer.status, ctrReleased.contract && ctrReleased.contract.held]));
    } catch (err) {
      ok("the contract review rules failed (" + err.message + ")", false);
    }
  })();

  /* ---- round 41: the disclosure rule, with the case handed in ---- */
  (async function () {
    try {
      const discRules = require("../server/disclosure.js");
      const discOwner = { id: "owner", role: "owner" };
      const discSales = { id: "USR-DISC-A", role: "sales" };
      const discOther = { id: "USR-DISC-B", role: "sales" };
      const discCase = { id: "REQ-DISC-1", ownerId: "USR-DISC-A", product: "Saffron",
        qty: 5, unit: "kg", deliveryPlace: "Tehran, call +98 912 111 2233",
        buyerMessage: "a private note to the buyer", buyer: "Disc Buyer" };
      const markByOther = await discRules.mark({ subjectKind: "request",
        subjectId: "REQ-DISC-1", cases: [discCase], fields: ["product"],
        recipient: "Bank X", purpose: "trade finance" }, discOther);
      const markOutside = await discRules.mark({ subjectKind: "request",
        subjectId: "REQ-DISC-1", cases: [discCase], fields: ["buyerMessage"],
        recipient: "Bank X", purpose: "trade finance" }, discOwner);
      const markMissing = await discRules.mark({ subjectKind: "request",
        subjectId: "REQ-DISC-1", cases: [discCase], fields: ["payment"],
        recipient: "Bank X", purpose: "trade finance" }, discOwner);
      const markUnknown = await discRules.mark({ subjectKind: "party",
        subjectId: "PTY-NONE", fields: ["company"], recipient: "Bank X",
        purpose: "trade finance" }, discOwner);
      const marked = await discRules.mark({ subjectKind: "request",
        subjectId: "REQ-DISC-1", cases: [discCase], fields: ["product", "deliveryPlace"],
        recipient: "Bank X", purpose: "trade finance check" }, discSales);
      const discId = String((marked.disclosure && marked.disclosure.id) || "");
      ok("a disclosure names a case, allow-listed fields it carries, a recipient and a purpose",
        marked.ok === true && marked.held === true &&
        marked.disclosure.flags.phone === true &&
        markByOther.status === 403 && markOutside.status === 400 &&
        markMissing.status === 400 && markUnknown.status === 404,
        JSON.stringify([markByOther.status, markOutside.status, markMissing.status,
          markUnknown.status]));
      const heldRead = await discRules.read({ id: discId, subject: discCase, who: discOwner });
      const releaseBySales = await discRules.release({ id: discId,
        decision: "release" }, discSales);
      const releaseByOwner = await discRules.release({ id: discId,
        decision: "release" }, discOwner);
      const releasedRead = await discRules.read({ id: discId, subject: discCase, who: discOwner });
      const readByStranger = await discRules.read({ id: discId, subject: discCase, who: discOther });
      const readBySales = await discRules.read({ id: discId, subject: discCase, who: discSales });
      const listed = await discRules.read({ who: discOwner });
      ok("nothing leaves while a disclosure is held, then only the named fields leave",
        heldRead.ok === true && heldRead.held === true && heldRead.released === null &&
        releaseBySales.status === 403 && releaseByOwner.ok === true &&
        releasedRead.ok === true && releasedRead.held === false &&
        releasedRead.released.product === "Saffron" &&
        releasedRead.released.deliveryPlace.indexOf("912") > 0 &&
        releasedRead.released.qty === undefined &&
        releasedRead.released.buyer === undefined &&
        releasedRead.released.buyerMessage === undefined &&
        readByStranger.status === 403 && readBySales.ok === true &&
        readBySales.released !== null &&
        listed.ok === true && listed.disclosures.some(function (one) {
          return one.id === discId;
        }) &&
        discRules.project({ held: false, review: { decision: "reject" }, fields: ["product"] },
          { product: "Saffron" }) === null,
        JSON.stringify([heldRead.released, readByStranger.status]));
    } catch (err) {
      ok("the disclosure rules failed (" + err.message + ")", false);
    }
  })();

  /* ---- round 41: the supplier hold is carried on a negotiation and a contract ---- */
  (async function () {
    try {
      const sanctionsRules = require("../server/sanctions.js");
      const negotiationsRules = require("../server/negotiations.js");
      const contractsRules = require("../server/contracts.js");
      const holdOwner = { id: "owner", role: "owner" };
      const holdCase = { id: "REQ-HOLD-1", ownerId: "USR-HO", suppliers: [
        { id: "SUP-HOLD", status: "invited" }] };
      const holdCase2 = { id: "REQ-HOLD-2", ownerId: "USR-HO", suppliers: [
        { id: "SUP-HOLD", status: "invited" }] };
      const addedHold = await sanctionsRules.add({ name: "Hold Supplier Company",
        list: "Test list", country: "IR" }, holdOwner);
      const screened = await sanctionsRules.screen({ name: "Hold Supplier Company",
        subjectKind: "supplier", subjectId: "SUP-HOLD", country: "IR" }, holdOwner);
      const heldOpen = await negotiationsRules.open({ requestId: "REQ-HOLD-1",
        supplierId: "SUP-HOLD", cases: [holdCase] }, holdOwner);
      const heldContract = await contractsRules.create({ requestId: "REQ-HOLD-1",
        supplierId: "SUP-HOLD", kind: "contract", title: "Held supplier contract",
        terms: ["FOB Bandar Abbas"], cases: [holdCase] }, holdOwner);
      const clearedHold = await sanctionsRules.clearFlag({ kind: "supplier",
        subjectId: "SUP-HOLD", reason: "not the listed company" }, holdOwner);
      const freeOpen = await negotiationsRules.open({ requestId: "REQ-HOLD-2",
        supplierId: "SUP-HOLD", cases: [holdCase2] }, holdOwner);
      ok("a negotiation and a contract with a supplier held by a sanction flag carry the hold, and a cleared flag no longer holds",
        addedHold.ok === true && screened.ok === true && screened.hit === true &&
        heldOpen.ok === true && heldOpen.sanctionHold === true &&
        heldOpen.negotiation.sanctionHold === true &&
        heldOpen.negotiation.sanctionFlag.indexOf("SUP-HOLD") > 0 &&
        heldContract.ok === true && heldContract.contract.sanctionHold === true &&
        clearedHold.ok === true && clearedHold.flag.held === false &&
        freeOpen.ok === true && freeOpen.sanctionHold === false &&
        freeOpen.negotiation.sanctionHold === false,
        JSON.stringify([screened.hit, heldOpen.sanctionHold, heldContract.contract &&
          heldContract.contract.sanctionHold, freeOpen.sanctionHold]));
    } catch (err) {
      ok("the sanction hold paths failed (" + err.message + ")", false);
    }
  })();

  /* ---- round 41: the periodic finance summary on a period with no record ---- */
  (async function () {
    try {
      const finRules = require("../server/finance.js");
      const finOwner = { id: "owner", role: "owner" };
      const finSales = { id: "USR-FIN-A", role: "sales" };
      const refused = await finRules.summary({ who: finSales });
      const empty = await finRules.summary({ from: "2019-01-01", to: "2019-01-02",
        who: finOwner });
      const badDay = await finRules.summary({ from: "2026-02-30", to: "2026-03-01",
        who: finOwner });
      const reversed = await finRules.summary({ from: "2030-01-02", to: "2030-01-01",
        who: finOwner });
      const tooLong = await finRules.summary({ from: "2020-01-01", to: "2023-01-01",
        who: finOwner });
      ok("the periodic finance summary refuses a role without cost:read and a period that is not two real days",
        refused.status === 403 && empty.ok === true &&
        empty.currencies.length === 0 && empty.counts.events === 0 &&
        empty.counts.invoices === 0 && empty.days === 2 &&
        badDay.status === 400 && reversed.status === 400 && tooLong.status === 400,
        JSON.stringify([refused.status, badDay.status, reversed.status, tooLong.status,
          empty.currencies.length]));
    } catch (err) {
      ok("the finance summary rules failed (" + err.message + ")", false);
    }
  })();

  /* ---- round 46: product listings, their rank and My Lists (server/listings.js):
     the draft → published → archived flow, the public allow-list, one view per
     account per day, the inquiry, the rank from real signals, and a saved list
     that only its own account reads and changes. In memory only: no database and
     no server. ---- */
  (async function () {
    try {
      const listingsRules = require("../server/listings.js");
      listingsRules.forget();
      await listingsRules.attach(null);
      const lstSupplier = { id: "USR-LST-SUP", role: "supplier", supplierId: "SUP-LST-1" };
      const lstOther = { id: "USR-LST-OTHER", role: "supplier", supplierId: "SUP-LST-2" };
      const lstBuyer = { id: "USR-LST-BUYER", role: "sales" };
      const lstOwner = { id: "USR-LST-OWNER", role: "owner" };
      const badPath = await listingsRules.create({ product: "Pistachio kernels",
        country: "IR", path: "teleport" }, lstSupplier);
      const made = await listingsRules.create({ product: "Pistachio kernels",
        country: "IR", category: "Nuts", path: "export", moq: "20 t", unit: "t",
        description: "Packed in 25 kg bags. Write to seller@example.com",
        conditions: "FOB Bandar Abbas", specs: [["Grade", "Akbari"]],
        levels: ["CIF", "FOB"] }, lstSupplier);
      const lstId = String((made.listing && made.listing.id) || "");
      ok("a listing is created as a draft owned by its account, with its trade path and its terms",
        badPath.ok === false && made.ok === true && lstId.indexOf("LST-") === 0 &&
        made.listing.status === "draft" && made.listing.ownerId === "USR-LST-SUP" &&
        made.listing.path === "export" && made.listing.moq === "20 t" &&
        made.listing.specs.length === 1 && made.listing.levels.join(",") === "CIF,FOB" &&
        made.listing.flags.email === true &&
        made.audit[0].action === "listing.create",
        JSON.stringify([badPath.ok, made.ok, made.listing && made.listing.status]));
      const otherDraft = await listingsRules.read({ id: lstId }, lstOther);
      const ownerDraft = await listingsRules.read({ id: lstId }, lstOwner);
      const otherPublish = await listingsRules.publish({ id: lstId }, lstOther);
      const published = await listingsRules.publish({ id: lstId }, lstSupplier);
      const publishedTwice = await listingsRules.publish({ id: lstId }, lstSupplier);
      ok("only the listing's own account (or a company role) publishes it; another account is refused it",
        otherDraft.status === 403 && ownerDraft.ok === true &&
        ownerDraft.listing.status === "draft" &&
        otherPublish.status === 403 && published.ok === true &&
        published.listing.status === "published" && published.listing.publishedAt > 0 &&
        publishedTwice.conflict === true,
        JSON.stringify([otherDraft.status, ownerDraft.ok, otherPublish.status,
          publishedTwice.status]));
      const buyerRead = await listingsRules.read({ id: lstId }, lstBuyer);
      const buyerAgain = await listingsRules.read({ id: lstId }, lstBuyer);
      const ownRead = await listingsRules.read({ id: lstId }, lstSupplier);
      ok("a view is counted once per customer per day, the owner's reads add none, and the public view leaks no account",
        buyerRead.ok === true && buyerRead.listing.views === 1 &&
        buyerRead.listing.description.indexOf("seller@example.com") === -1 &&
        buyerRead.listing.ownerId === undefined &&
        buyerRead.listing.supplierId === undefined &&
        buyerAgain.listing.views === 1 &&
        ownRead.ok === true && ownRead.listing.views === 1 &&
        ownRead.listing.ownerId === "USR-LST-SUP",
        JSON.stringify([buyerRead.listing && buyerRead.listing.views,
          ownRead.listing && ownRead.listing.views]));
      const inquiry = await listingsRules.inquire({ id: lstId, text: "Quote 5 t CIF Hamburg",
        requestId: "lst-sel-inq-1" }, lstBuyer);
      const inquiryAgain = await listingsRules.inquire({ id: lstId, text: "Quote 5 t",
        requestId: "lst-sel-inq-1" }, lstBuyer);
      const ownInquiry = await listingsRules.inquire({ id: lstId, text: "Self" }, lstSupplier);
      const afterInquiry = await listingsRules.read({ id: lstId }, lstSupplier);
      ok("an inquiry is kept on the listing once per requestId and counted; the listing's own account does not inquire on it",
        inquiry.ok === true && inquiry.repeated === false &&
        inquiryAgain.repeated === true && ownInquiry.ok === false &&
        afterInquiry.listing.inquiries === 1 &&
        afterInquiry.listing.inquiriesLog.length === 1 &&
        afterInquiry.listing.inquiriesLog[0].text === "Quote 5 t CIF Hamburg",
        JSON.stringify([inquiry.ok, inquiryAgain.repeated, ownInquiry.ok,
          afterInquiry.listing && afterInquiry.listing.inquiries]));
      const bare = await listingsRules.create({ product: "Bare walnuts", country: "IR",
        path: "export" }, lstOther);
      await listingsRules.publish({ id: bare.listing.id }, lstOther);
      const search = await listingsRules.read({ q: "kernels", path: "export" }, lstBuyer);
      const domestic = await listingsRules.read({ path: "domestic" }, lstBuyer);
      const draftSearch = await listingsRules.read({ status: "draft" }, lstOther);
      ok("the catalogue searches its published listings and filters by trade path; another account's draft stays out",
        search.ok === true && search.count === 1 && search.listings[0].id === lstId &&
        search.listings[0].rank > 0 &&
        domestic.ok === true && domestic.count === 0 &&
        draftSearch.ok === true && draftSearch.listings.every(function (one) {
          return one.id !== lstId;
        }) &&
        listingsRules.rankOf(afterInquiry.listing, Date.now()) > 0 &&
        listingsRules.completeness(afterInquiry.listing) >= 6,
        JSON.stringify([search.count, domestic.count, draftSearch.count]));
      const ranked = await listingsRules.read({ path: "export" }, lstBuyer);
      ok("the complete fresh listing with an inquiry ranks above a bare listing",
        ranked.count === 2 && ranked.listings[0].id === lstId &&
        ranked.listings[0].rank > ranked.listings[1].rank &&
        String(ranked.rankNote).indexOf("no paid place") > 0,
        JSON.stringify(ranked.listings.map(function (one) { return [one.id, one.rank]; })));
      const archived = await listingsRules.archive({ id: lstId, reason: "season over" }, lstSupplier);
      const lockedUpdate = await listingsRules.update({ id: lstId, moq: "10 t" }, lstSupplier);
      const backDraft = await listingsRules.draft({ id: lstId }, lstSupplier);
      const archivedSearch = await listingsRules.read({ q: "kernels" }, lstBuyer);
      ok("an archived listing takes no edit until it is back in draft, and leaves the catalogue meanwhile",
        archived.ok === true && archived.listing.status === "archived" &&
        lockedUpdate.conflict === true && backDraft.ok === true &&
        backDraft.listing.status === "draft" && archivedSearch.count === 0,
        JSON.stringify([archived.ok, lockedUpdate.status, backDraft.ok, archivedSearch.count]));
      await listingsRules.publish({ id: lstId }, lstSupplier);
      const ml = await listingsRules.act({ action: "list-create", name: "Hamburg nuts" }, lstBuyer);
      const mlId = String((ml.myList && ml.myList.id) || "");
      const mlTwin = await listingsRules.act({ action: "list-create", name: "Hamburg nuts" }, lstBuyer);
      const mlAdd = await listingsRules.act({ action: "list-add", id: mlId, listingId: lstId }, lstBuyer);
      const mlAddAgain = await listingsRules.act({ action: "list-add", id: mlId, listingId: lstId }, lstBuyer);
      const mlNoDraft = await listingsRules.act({ action: "list-add", id: mlId, listingId: "" }, lstBuyer);
      ok("My Lists: a saved list is created per account, the same listing twice is one item and a missing id is refused",
        ml.ok === true && mlId.indexOf("MLST-") === 0 && mlTwin.conflict === true &&
        mlAdd.ok === true && mlAdd.myList.items.length === 1 &&
        mlAddAgain.repeated === true && mlAddAgain.myList.items.length === 1 &&
        mlNoDraft.ok === false,
        JSON.stringify([ml.ok, mlTwin.status, mlAdd.myList && mlAdd.myList.items.length]));
      const mlOtherRead = await listingsRules.act({ action: "list-add", id: mlId, listingId: lstId }, lstOther);
      const mlOtherDelete = await listingsRules.act({ action: "list-delete", id: mlId }, lstOther);
      const mlOwnerRead = await listingsRules.readLists({}, lstBuyer);
      const mlOtherList = await listingsRules.readLists({}, lstOther);
      ok("only the account that made a saved list reads or changes it",
        mlOtherRead.status === 403 && mlOtherDelete.status === 403 &&
        mlOwnerRead.ok === true && mlOwnerRead.myLists.length === 1 &&
        mlOwnerRead.myLists[0].items[0].product === "Pistachio kernels" &&
        mlOtherList.ok === true && mlOtherList.myLists.length === 0,
        JSON.stringify([mlOtherRead.status, mlOwnerRead.myLists && mlOwnerRead.myLists.length,
          mlOtherList.myLists && mlOtherList.myLists.length]));
      const mlRename = await listingsRules.act({ action: "list-rename", id: mlId,
        name: "Hamburg nuts 2026" }, lstBuyer);
      const mlRemove = await listingsRules.act({ action: "list-remove", id: mlId, listingId: lstId }, lstBuyer);
      const mlDelete = await listingsRules.act({ action: "list-delete", id: mlId }, lstBuyer);
      const mlGone = await listingsRules.readLists({ id: mlId }, lstBuyer);
      ok("a saved list is renamed, an item removed and the list deleted; a deleted list is not read",
        mlRename.ok === true && mlRename.myList.name === "Hamburg nuts 2026" &&
        mlRemove.ok === true && mlRemove.myList.items.length === 0 &&
        mlDelete.ok === true && mlGone.status === 404,
        JSON.stringify([mlRename.ok, mlRemove.ok, mlDelete.ok, mlGone.status]));
      /* deleting a listing keeps it out of the catalogue and out of every other
         account's view, and restoring puts it back in draft to publish again */
      const lstDeleted = await listingsRules.act({ action: "delete", id: lstId,
        reason: "out of season" }, lstSupplier);
      const buyerDeleted = await listingsRules.read({ id: lstId }, lstBuyer);
      const ownDeleted = await listingsRules.read({ id: lstId }, lstSupplier);
      const deletedSearch = await listingsRules.read({ q: "kernels" }, lstBuyer);
      const updateDeleted = await listingsRules.act({ action: "update", id: lstId,
        moq: "5 t" }, lstSupplier);
      const publishDeleted = await listingsRules.act({ action: "publish", id: lstId }, lstSupplier);
      const restoreByOther = await listingsRules.act({ action: "restore", id: lstId }, lstOther);
      const restored = await listingsRules.act({ action: "restore", id: lstId }, lstSupplier);
      const restoredTwice = await listingsRules.act({ action: "restore", id: lstId }, lstSupplier);
      ok("deleting a listing hides it from the catalogue and other accounts; restoring puts it back in draft to publish again",
        lstDeleted.ok === true && lstDeleted.listing.status === "deleted" &&
        lstDeleted.listing.deletedAt > 0 && buyerDeleted.status === 403 &&
        ownDeleted.ok === true && ownDeleted.listing.status === "deleted" &&
        deletedSearch.count === 0 && updateDeleted.conflict === true &&
        publishDeleted.conflict === true && restoreByOther.status === 403 &&
        restored.ok === true && restored.listing.status === "draft" &&
        restoredTwice.conflict === true,
        JSON.stringify([lstDeleted.ok, buyerDeleted.status, deletedSearch.count,
          updateDeleted.status, restored.listing && restored.listing.status]));
      await listingsRules.act({ action: "publish", id: lstId }, lstSupplier);
      /* a deleted saved list is kept where the deleted reading finds it, its
         name is free again, and restoring brings it back with its items */
      const mlDeletedRead = await listingsRules.readLists({ deleted: true }, lstBuyer);
      const mlActiveAfter = await listingsRules.readLists({}, lstBuyer);
      const mlRenameDeleted = await listingsRules.act({ action: "list-rename", id: mlId,
        name: "Nope" }, lstBuyer);
      const mlRestoreByOther = await listingsRules.act({ action: "list-restore", id: mlId }, lstOther);
      const mlRestored = await listingsRules.act({ action: "list-restore", id: mlId }, lstBuyer);
      const mlBack = await listingsRules.readLists({ id: mlId }, lstBuyer);
      const mlAddBack = await listingsRules.act({ action: "list-add", id: mlId,
        listingId: lstId }, lstBuyer);
      ok("a deleted saved list is kept for the deleted reading, its name is free, and restoring brings it back with its items",
        mlDeletedRead.ok === true && mlDeletedRead.count === 1 &&
        mlDeletedRead.myLists[0].id === mlId && mlDeletedRead.myLists[0].deleted === true &&
        mlActiveAfter.count === 0 && mlRenameDeleted.status === 404 &&
        mlRestoreByOther.status === 403 && mlRestored.ok === true &&
        mlBack.ok === true && mlBack.myList.id === mlId &&
        mlBack.myList.deleted === false &&
        mlAddBack.ok === true && mlAddBack.myList.items.length === 1,
        JSON.stringify([mlDeletedRead.count, mlActiveAfter.count,
          mlRenameDeleted.status, mlRestoreByOther.status, mlRestored.ok,
          mlBack.myList && mlBack.myList.deleted]));
      const readPage = function (file) {
        return require("fs").readFileSync(
          require("path").join(__dirname, "..", file), "utf8");
      };
      const commandPage = readPage("irx-command.html");
      const portalPage = readPage("irx-portal.html");
      ok("the command page has the listings room and the portal has the listings and My Lists panels",
        commandPage.indexOf('"/api/listings"') > 0 &&
        commandPage.indexOf("listingCreateForm") > 0 &&
        commandPage.indexOf("mlCreateForm") > 0 &&
        commandPage.indexOf("lstActDelete") > 0 && commandPage.indexOf("mlDeleted") > 0 &&
        commandPage.indexOf("VIEWS.listings") > 0 &&
        portalPage.indexOf('"/api/listings"') > 0 &&
        portalPage.indexOf("listingsBlock") > 0 &&
        portalPage.indexOf("myListingsBlock") > 0 &&
        portalPage.indexOf("myListsBlock") > 0 &&
        portalPage.indexOf("data-lstpub") > 0 && portalPage.indexOf("data-lstdel") > 0 &&
        portalPage.indexOf("data-lstrest") > 0 && portalPage.indexOf("data-mlrestore") > 0 &&
        portalPage.indexOf("data-mlrename") > 0 && portalPage.indexOf("mlRenameForm") > 0);
      ok("the listings route is in the permission table and the store hands it the caller",
        require("../server/rbac.js").permissionFor("POST", "/api/listings") === "records:own" &&
        readPage("server/index.js").indexOf('pathname === "/api/listings"') > 0 &&
        readPage("server/store.js").indexOf("listings.attach(pool)") > 0);
      listingsRules.forget();
    } catch (err) {
      ok("the listings and My Lists rules failed (" + err.message + ")", false);
    }
  })();

})();

/* ---- round 67: the one bypass scan, the held evidence queue, the document
   types the API declares and the report's held block. Pure rules: no server,
   no database and no channel is reached here. ---- */
(function () {
  const bypass = require("../server/bypass.js");
  const evidence = require("../server/evidence.js");
  const documentRules = require("../server/documents.js");
  const rbacRules = require("../server/rbac.js");
  const reportRules = require("../server/report.js");
  const pageText = require("fs").readFileSync(
    require("path").join(__dirname, "..", "irx-command.html"), "utf8");

  ok("the one scan finds every sign: an e-mail, a phone, a link, a handle, a QR code, a logo and a price",
    bypass.signs("mail buyer@example.com").email === true &&
    bypass.signs("call +98 912 345 6789").phone === true &&
    bypass.signs("see https://example.org/x").link === true &&
    bypass.signs("write to @irx_buyer").handle === true &&
    bypass.signs("scan the QR code").qr === true &&
    bypass.signs("our logo is on the box").logo === true &&
    bypass.signs("price 1200 USD").price === true &&
    bypass.signs("pistachio kernels 20 t").email === false &&
    bypass.signs("pistachio kernels 20 t").logo === false &&
    bypass.signs("pistachio kernels 20 t").price === false &&
    bypass.signs("delivered on 2026-03-01").phone === false);
  const byFileName = bypass.scan({ fileName: ["our-logo.png"] });
  const byMetadata = bypass.scan({ metadata: ["call +98 912 345 6789"] });
  const byBody = bypass.scan({ body: ["write to buyer@example.com"] });
  const onlyPrice = bypass.scan({ text: ["1200 USD"] });
  const cleanScan = bypass.scan({ text: ["pistachio kernels 20 t CIF Hamburg"] });
  ok("the scan holds a record by its text, file name, metadata or body and names where the sign was found",
    byFileName.held === true && byFileName.flags.logo === true &&
    byFileName.sources.fileName.indexOf("logo") !== -1 &&
    byMetadata.held === true && byMetadata.flags.phone === true &&
    byMetadata.sources.metadata.indexOf("phone") !== -1 &&
    byBody.held === true && byBody.flags.email === true &&
    byBody.sources.body.indexOf("email") !== -1 &&
    onlyPrice.held === false && onlyPrice.flags.price === true &&
    cleanScan.held === false && cleanScan.sources.text === undefined);
  const words = bypass.strings(Buffer.from("a\u0000hello\u0001worldwide\u0002ab", "latin1"));
  ok("the scan reads the printable words of a file body, four letters or more",
    words.indexOf("hello") !== -1 && words.indexOf("worldwide") !== -1 &&
    words.indexOf("ab") === -1 && words.indexOf("a") === -1, words.join(","));

  const heldItem = { id: "MSG-1", held: true, en: "secret@example.com", fa: "",
    flags: { email: true, phone: false, link: false, handle: false, qr: false,
      logo: false, price: false }, sources: { text: ["email"] }, at: 1000 };
  const collected = evidence.collect({
    messages: [heldItem, { id: "MSG-2", held: false, en: "plain" }],
    negotiations: [{ id: "NEG-1", events: [{ id: "NE-1", held: true, text: "x",
      flags: { phone: true }, sources: { text: ["phone"] }, side: "buyer", at: 2000 }] }],
    contracts: [{ id: "CTR-1", held: true, title: "T", flags: { logo: true },
      sources: { text: ["logo"] }, status: "draft", updated: 3000 }],
    documents: [], disclosures: []
  });
  const filteredKinds = evidence.filter(collected, { kind: "messages" });
  const filteredFlags = evidence.filter(collected, { flag: "phone,logo" });
  const badFilter = evidence.filter(collected, { kind: "nonsense", flag: "nonsense" });
  const countedHeld = evidence.summary(collected);
  const firstHeldMessage = collected.filter(function (one) {
    return one.kind === "messages";
  })[0] || {};
  ok("the held evidence is one queue over the five families, filtered by kind and by sign and counted",
    collected.length === 3 && filteredKinds.length === 1 &&
    filteredKinds[0].kind === "messages" &&
    filteredFlags.length === 2 && filteredFlags.every(function (one) {
      return one.kind === "negotiations" || one.kind === "contracts";
    }) && badFilter.length === 3 &&
    countedHeld.total === 3 && countedHeld.byKind.messages === 1 &&
    countedHeld.byKind.negotiations === 1 && countedHeld.byKind.contracts === 1 &&
    countedHeld.byKind.documents === 0 && countedHeld.byFlag.email === 1 &&
    countedHeld.byFlag.phone === 1 && countedHeld.byFlag.logo === 1 &&
    firstHeldMessage.title === "secret@example.com" &&
    firstHeldMessage.sources.text[0] === "email",
    JSON.stringify([collected.length, filteredKinds.length, countedHeld]));

  const declared = documentRules.types();
  ok("the document API declares the image types it accepts and names TIFF, HEIC and HEIF as not accepted yet",
    declared.mime.indexOf("application/pdf") !== -1 &&
    declared.images.indexOf("image/jpeg") !== -1 &&
    declared.images.indexOf("image/png") !== -1 &&
    declared.images.indexOf("image/webp") !== -1 &&
    declared.images.indexOf("image/gif") !== -1 &&
    declared.images.indexOf("image/tiff") === -1 &&
    declared.notAccepted.indexOf("image/tiff") !== -1 &&
    declared.notAccepted.indexOf("image/heic") !== -1 &&
    declared.notAccepted.indexOf("image/heif") !== -1 &&
    declared.maxBytes === 256 * 1024);

  ok("only the owner, the manager and compliance hold the held evidence",
    rbacRules.allows("owner", "held:read") && rbacRules.allows("manager", "held:read") &&
    rbacRules.allows("compliance", "held:read") &&
    !rbacRules.allows("sales", "held:read") && !rbacRules.allows("trade", "held:read") &&
    !rbacRules.allows("finance", "held:read") && !rbacRules.allows("auditor", "held:read") &&
    !rbacRules.allows("supplier", "held:read") &&
    rbacRules.permissionFor("GET", "/api/held") === "held:read" &&
    rbacRules.permissionFor("POST", "/api/held") === "held:read");

  const heldReport = reportRules.summary({ messages: [{ id: "MSG-1" }] },
    { storage: "memory", version: 1 }, [],
    { ok: true, items: [{ kind: "messages", id: "MSG-1", recordId: "MSG-1",
      flags: { email: true }, sources: { text: ["email"] }, at: 1000,
      title: "secret@example.com", text: "secret@example.com" }],
      byKind: { messages: 1 }, byFlag: { email: 1 } });
  const heldCsv = reportRules.csv(heldReport);
  const heldWithheld = reportRules.summary({}, { storage: "memory", version: 1 }, [], null);
  ok("the report lists the held evidence by kind and sign, never the held words, and withholds it from other roles",
    heldReport.held.total === 1 && heldReport.held.byKind.messages === 1 &&
    heldReport.held.byFlag.email === 1 && heldReport.held.items[0].kind === "messages" &&
    heldReport.held.items[0].title === undefined &&
    heldReport.held.items[0].text === undefined &&
    heldCsv.indexOf("held,total,1") >= 0 && heldCsv.indexOf("held,byKind.messages,1") >= 0 &&
    heldCsv.indexOf("held,byFlag.email,1") >= 0 && heldCsv.indexOf("held,items.count,1") >= 0 &&
    heldCsv.indexOf("secret@example.com") === -1 &&
    heldWithheld.held.withheld === true && heldWithheld.held.permission === "held:read" &&
    heldWithheld.held.items === undefined, heldCsv.slice(0, 200));

  ok("the command page carries the held evidence queue, its filter and its review",
    pageText.indexOf('"/api/held"') > 0 &&
    pageText.indexOf('roomLoadButton("held-load", "heldLoad")') > 0 &&
    pageText.indexOf("heldFilterForm") > 0 &&
    pageText.indexOf("heldKind") > 0 && pageText.indexOf("heldFlag") > 0 &&
    pageText.indexOf("heldReason") > 0 &&
    pageText.indexOf('"held-review|"') > 0 &&
    pageText.indexOf("heldTitle:") > 0 &&
    pageText.indexOf("docTypes") > 0 &&
    pageText.indexOf("supported.notAccepted") > 0);

  /* ---- round 68: the operating cost register and the profit statement ---- */
  const expenseRules = require("../server/expenses.js");
  const expenseRows = [
    { status: "approved", amount: 120000, currency: "usd", date: "2026-05-01", category: "rent" },
    { status: "recorded", amount: 5000, currency: "USD", date: "2026-05-02", category: "travel" },
    { status: "rejected", amount: 30000, currency: "USD", date: "2026-05-02", category: "software" },
    { status: "approved", amount: 900, currency: "EUR", date: "2026-05-03", category: "bank" }
  ];
  const expenseSum = expenseRules.totals(expenseRows, { from: "2026-05-01", to: "2026-05-31" });
  const expenseUsd = expenseSum.currencies.filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  const expenseLater = expenseRules.totals(expenseRows, { from: "2026-05-02", to: "2026-05-31" });
  const expenseLaterUsd = expenseLater.currencies.filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  ok("the operating cost register adds the approved entries, names the waiting ones apart and keeps two currencies apart",
    expenseRules.CATEGORIES.indexOf("rent") !== -1 &&
    expenseRules.CATEGORIES.indexOf("salary") !== -1 &&
    expenseRules.STATUSES.join(",") === "recorded,approved,rejected" &&
    expenseSum.currencies.length === 2 && expenseSum.approved === 2 &&
    expenseSum.pending === 1 && expenseSum.rejected === 1 &&
    expenseUsd.approved === 120000 && expenseUsd.approvedCount === 1 &&
    expenseUsd.pending === 5000 && expenseUsd.pendingCount === 1 &&
    expenseUsd.byCategory.rent === 120000 &&
    expenseLaterUsd.approved === 0 && expenseLaterUsd.pending === 5000,
    JSON.stringify(expenseSum));
  ok("an operating cost names a real day, and a day that is not a day is refused",
    expenseRules.dayOf("2026-05-01") === "2026-05-01" &&
    expenseRules.dayOf("2026-02-30") === "" && expenseRules.dayOf("1 May 2026") === "");

  const pnlSource = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "pnl.js"), "utf8");
  ok("the profit statement subtracts the approved rewards and the approved operating costs from the net income, and applies no percentage to the owner's share",
    pnlSource.indexOf("row.netProfit = row.netIncome - row.rewardsApproved - row.operating") > 0 &&
    pnlSource.indexOf("row.ownerShare = row.netProfit") > 0 &&
    pnlSource.indexOf("no percentage is applied to it") > 0 &&
    pnlSource.indexOf("finance.summary") > 0 &&
    pnlSource.indexOf("cheques") > 0 && pnlSource.indexOf("payables") > 0 &&
    pnlSource.indexOf("receivables") > 0);
  ok("the operating costs and the statement are routes with the money rights",
    rbacRules.permissionFor("GET", "/api/expenses") === "cost:read" &&
    rbacRules.permissionFor("POST", "/api/expenses") === "cost:write" &&
    rbacRules.permissionFor("GET", "/api/pnl") === "cost:read" &&
    rbacRules.permissionFor("GET", "/api/liabilities") === "cost:read" &&
    rbacRules.allows("finance", "cost:verify") && rbacRules.allows("manager", "cost:verify") &&
    rbacRules.allows("trade", "cost:write") && !rbacRules.allows("trade", "cost:verify") &&
    !rbacRules.allows("sales", "cost:read") && !rbacRules.allows("supplier", "cost:read"));
  const pnlText = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "pnl.js"), "utf8");
  const indexText68 = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "index.js"), "utf8");
  const storeText68 = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "store.js"), "utf8");
  ok("the server carries the operating cost register and the statement, in the store and on the route",
    indexText68.indexOf('pathname === "/api/expenses"') > 0 &&
    indexText68.indexOf('pathname === "/api/pnl"') > 0 &&
    storeText68.indexOf("expenses.attach(pool)") > 0 &&
    storeText68.indexOf("pnlRead: pnlRead") > 0 &&
    storeText68.indexOf("expenseApprove: guarded(expenseApprove)") > 0 &&
    pnlText.indexOf("liabilitiesOf") > 0);
  ok("the command page carries the operating cost register and the profit statement",
    pageText.indexOf("expTitle:") > 0 && pageText.indexOf("pnlTitle:") > 0 &&
    pageText.indexOf('roomLoadButton("exp-load", "expLoad")') > 0 &&
    pageText.indexOf("expFilterForm") > 0 && pageText.indexOf("expForm") > 0 &&
    pageText.indexOf("pnlForm") > 0 && pageText.indexOf("pnlOwnerShare") > 0 &&
    pageText.indexOf("'exp-approve|") > 0 && pageText.indexOf("'exp-reject|") > 0 &&
    pageText.indexOf("function expUrl()") > 0 && pageText.indexOf("function pnlUrl()") > 0);

  /* ---- round 69: the brokerage boundary — the model, its data contract and the
     one check a write goes through (server/broker.js). Pure rules: no server, no
     database and no record is touched here. ---- */
  const brokerRules = require("../server/broker.js");
  ok("the platform declares itself an introducer: no goods owned, no resale, no warehouse and no inventory",
    brokerRules.MODEL.role === "introducer" && brokerRules.MODEL.ownsGoods === false &&
    brokerRules.MODEL.resellsGoods === false && brokerRules.MODEL.holdsInventory === false &&
    brokerRules.MODEL.runsWarehouse === false &&
    brokerRules.statement().prohibitions.length === 3 &&
    brokerRules.statement().prohibitions.map(function (one) { return one.rule; }).join(",") ===
      "no-goods-ownership,no-inventory,no-resale" &&
    String(brokerRules.statement().statement).indexOf("owns no goods") > 0,
    JSON.stringify(brokerRules.statement().prohibitions));
  ok("the data contract names the goods-owning and inventory fields with what each one accepts and refuses",
    brokerRules.contract().version === 2 &&
    brokerRules.contract().irx.ownsGoods === false &&
    brokerRules.contract().limits &&
    brokerRules.contract().limits.maxDepth === 8 &&
    brokerRules.contract().limits.maxNodes === 12000 &&
    String(brokerRules.contract().walk).indexOf("every object and array") >= 0 &&
    brokerRules.contract().fields.length === brokerRules.FIELDS.length &&
    brokerRules.contract().fields.every(function (one) {
      return Boolean(one.name) && Boolean(one.accepts) && Boolean(one.refused) &&
        brokerRules.RULES.some(function (rule) { return rule.rule === one.rule; });
    }) &&
    brokerRules.contract().fields.map(function (one) { return one.name; })
      .indexOf("goodsOwnership") !== -1 &&
    brokerRules.contract().fields.map(function (one) { return one.name; })
      .indexOf("inventory") !== -1 &&
    brokerRules.contract().fields.map(function (one) { return one.name; })
      .indexOf("resale") !== -1);
  const brokerOwnership = brokerRules.check({ goodsOwnership: "IRX" });
  const brokerSupplier = brokerRules.check({ goodsOwnership: "supplier", resale: false });
  const brokerBool = brokerRules.check({ ownsGoods: true });
  const brokerStock = brokerRules.check({ stock: 0 });
  const brokerWarehouse = brokerRules.check({ warehouse: "Bandar Abbas" });
  const brokerNested = brokerRules.check({ product: "Pistachio", goods: { inventory: 10 } });
  const brokerResale = brokerRules.check({ resalePrice: 1200 });
  const brokerWords = brokerRules.check({ title: "stock of goods", note: "inventory" });
  const brokerClean = brokerRules.check({ product: "Pistachio kernels", qty: 12,
    goods: { origin: "Iran", owner: "supplier" } });
  ok("a record that makes IRX the owner, an inventory holder or a reseller is refused with its rule, and a broker record passes",
    brokerOwnership.ok === false && brokerOwnership.rule === "no-goods-ownership" &&
    brokerOwnership.field === "goodsOwnership" && brokerOwnership.status === 400 &&
    String(brokerOwnership.error).indexOf("no-goods-ownership") > 0 &&
    brokerSupplier.ok === true &&
    brokerBool.ok === false && brokerBool.rule === "no-goods-ownership" &&
    brokerStock.ok === false && brokerStock.rule === "no-inventory" &&
    brokerWarehouse.ok === false && brokerWarehouse.rule === "no-inventory" &&
    brokerNested.ok === false && brokerNested.rule === "no-inventory" &&
    brokerNested.field === "inventory" &&
    brokerResale.ok === false && brokerResale.rule === "no-resale" &&
    brokerWords.ok === true && brokerClean.ok === true,
    JSON.stringify([brokerOwnership, brokerStock, brokerNested]).slice(0, 240));
  /* round 70: the boundary walks the whole payload, not only the first level:
     nested objects and arrays at any depth, the alternate names of the fields,
     the allowed values and the free text, the limits of depth and size, and a
     payload the check never changes. */
  const brokerAliasSnake = brokerRules.check({ goods_ownership: "IRX" });
  const brokerAliasDash = brokerRules.check({ "goods-ownership": "platform" });
  const brokerAliasCaps = brokerRules.check({ Inventory_Qty: 5 });
  const brokerAliasSpace = brokerRules.check({ "Stock On Hand": 2 });
  const brokerDeep = brokerRules.check({ order: { lines: [{ sku: "A", tags: ["x"] },
    { lots: [{ warehouse_id: "W-1" }] }] } });
  const brokerInArray = brokerRules.check({ items: [{ sku: "A" }, { for_resale: true }] });
  const brokerRootArray = brokerRules.check([{ stockLevel: 3 }]);
  const brokerWrapped = brokerRules.check({ payload: { data: [{ record: {
    nested: [{ bin_location: "A-1" }] } }] } });
  const brokerPersian = brokerRules.check({ meta: { "موجودی": 4 } });
  const brokerPersianOwner = brokerRules.check({ goods: { "مالکیت کالا": "IRX" } });
  const brokerPersianSeller = brokerRules.check({ goods: { "مالکیت کالا": "تأمین‌کننده" } });
  const brokerAltRefuse = [
    brokerRules.check({ owns_goods: true }),
    brokerRules.check({ owner_of_goods: "IRX" }),
    brokerRules.check({ Title_Holder: "IRX" }),
    brokerRules.check({ on_hand: 4 }),
    brokerRules.check({ stock_on_hand: 0 }),
    brokerRules.check({ quantity_in_stock: 1 }),
    brokerRules.check({ warehouse_name: "A" }),
    brokerRules.check({ storage_location: "B" }),
    brokerRules.check({ stock: 0 }),
    brokerRules.check({ buy_for_resale: true }),
    brokerRules.check({ resale_price: 9 }),
    brokerRules.check({ reseller_price: 10 })
  ];
  const brokerAllowedNested = brokerRules.check({
    product: "Pistachio kernels", qty: 12,
    goodsOwnership: "supplier", ownsGoods: false, inventory: null, stock: "none",
    warehouse: "", resale: false, resalePrice: null,
    description: "stock of goods in a warehouse for resale",
    order: { lines: [{ sku: "A", note: "inventory and warehouse free text",
      goodsOwnership: "buyer", owner: "supplier", resale: false }] },
    items: [[{ goodsOwnership: "provider" }], null, "stock of goods"]
  });
  const brokerPayload = { goods: { items: [{ inventory: 3, note: "as written" }] },
    title: "stock and warehouse", tags: ["resale"] };
  const brokerBefore = JSON.stringify(brokerPayload);
  const brokerMut = brokerRules.check(brokerPayload);
  const brokerAfter = JSON.stringify(brokerPayload);
  ok("the boundary walks every object and array at any depth and matches the alternate names",
    brokerAliasSnake.ok === false && brokerAliasSnake.rule === "no-goods-ownership" &&
    brokerAliasSnake.field === "goods_ownership" && brokerAliasDash.ok === false &&
    brokerAliasDash.field === "goods-ownership" && brokerAliasCaps.ok === false &&
    brokerAliasCaps.rule === "no-inventory" && brokerAliasCaps.field === "Inventory_Qty" &&
    brokerAliasSpace.ok === false && brokerAliasSpace.field === "Stock On Hand" &&
    brokerDeep.ok === false && brokerDeep.rule === "no-inventory" &&
    brokerDeep.field === "warehouse_id" &&
    brokerDeep.path === "order.lines[1].lots[0].warehouse_id" &&
    brokerInArray.ok === false && brokerInArray.rule === "no-resale" &&
    brokerInArray.path === "items[1].for_resale" &&
    brokerRootArray.ok === false && brokerRootArray.path === "[0].stockLevel" &&
    brokerWrapped.ok === false && brokerWrapped.path ===
      "payload.data[0].record.nested[0].bin_location" &&
    brokerPersian.ok === false && brokerPersian.rule === "no-inventory" &&
    brokerPersianOwner.ok === false && brokerPersianOwner.rule === "no-goods-ownership" &&
    brokerPersianSeller.ok === true,
    JSON.stringify([brokerDeep, brokerInArray, brokerWrapped]).slice(0, 260));
  ok("every alternate name of the ownership, inventory, warehouse and resale fields is refused with its rule",
    brokerAltRefuse.slice(0, 3).every(function (one) {
      return one.ok === false && one.rule === "no-goods-ownership";
    }) &&
    brokerAltRefuse.slice(3, 8).every(function (one) {
      return one.ok === false && one.rule === "no-inventory";
    }) &&
    brokerAltRefuse[8].ok === false && brokerAltRefuse[8].rule === "no-inventory" &&
    brokerAltRefuse[9].ok === false && brokerAltRefuse[9].rule === "no-resale" &&
    brokerAltRefuse[10].ok === false && brokerAltRefuse[10].rule === "no-resale" &&
    brokerAltRefuse[11].ok === false && brokerAltRefuse[11].rule === "no-resale",
    JSON.stringify(brokerAltRefuse.map(function (one) { return one.rule; })));
  ok("the check never changes the payload, and free text and the allowed values pass at any depth",
    brokerMut.ok === false && brokerBefore === brokerAfter &&
    brokerMut.field === "inventory" && brokerMut.path === "goods.items[0].inventory" &&
    brokerAllowedNested.ok === true && brokerAllowedNested.allowed === true,
    JSON.stringify([brokerMut, brokerAllowedNested]).slice(0, 240));
  let brokerDeepOk = { inventory: null };
  for (let i = 0; i < 7; i += 1) brokerDeepOk = { layer: brokerDeepOk };
  let brokerDeepHit = { inventory: 1 };
  for (let i = 0; i < 7; i += 1) brokerDeepHit = { layer: brokerDeepHit };
  let brokerDeepToo = { inventory: 1 };
  for (let i = 0; i < 8; i += 1) brokerDeepToo = { layer: brokerDeepToo };
  const brokerTooDeep = brokerRules.check(brokerDeepToo);
  const brokerDepthEdge = brokerRules.check(brokerDeepHit);
  const brokerBoundaryOk = brokerRules.check(brokerDeepOk);
  const brokerBig = brokerRules.check({ rows: new Array(12001).fill(0) });
  const brokerSmall = brokerRules.check({ rows: new Array(100).fill(0) });
  ok("a payload deeper than the limit or larger than it is refused, and a payload at the edge passes",
    brokerDepthEdge.ok === false && brokerDepthEdge.rule === "no-inventory" &&
    brokerBoundaryOk.ok === true &&
    brokerTooDeep.ok === false && brokerTooDeep.rule === "payload-too-deep" &&
    brokerTooDeep.status === 400 &&
    brokerBig.ok === false && brokerBig.rule === "payload-too-large" &&
    brokerBig.status === 413 &&
    brokerSmall.ok === true &&
    brokerRules.MAX_DEPTH === 8 && brokerRules.MAX_NODES === 12000 &&
    brokerRules.refuse({ deep: { stock: 1 } }) !== null &&
    brokerRules.refuse({ deep: { note: "stock" } }) === null,
    JSON.stringify([brokerDepthEdge.rule, brokerTooDeep, brokerBig]).slice(0, 240));
  const brokerIndex = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "index.js"), "utf8");
  const brokerStore = require("fs").readFileSync(
    require("path").join(__dirname, "..", "server", "store.js"), "utf8");
  const brokerGuards = (brokerIndex.match(/broker\.refuse\(/g) || []).length;
  ok("the boundary is a route with the platform's own right, and every write route asks it before a record is made",
    rbacRules.permissionFor("GET", "/api/broker") === "state:read" &&
    rbacRules.permissionFor("POST", "/api/broker") === "state:read" &&
    rbacRules.allows("owner", "state:read") && rbacRules.allows("sales", "state:read") &&
    rbacRules.allows("supplier", "state:read") &&
    brokerIndex.indexOf('pathname === "/api/broker"') > 0 &&
    brokerGuards === 5 &&
    brokerStore.indexOf("brokerView: brokerView") > 0 &&
    brokerStore.indexOf("brokerCheck: brokerCheck") > 0,
    String(brokerGuards));
})();

/* ---- the one party registry and the one taxonomy: the buyer, the supplier,
   the provider and the forwarder are one record with a kind; the four keys —
   country, category, product, activity — are the same words in the parties,
   the cases, the listings and the offers, and a filter narrows only what the
   caller may already read (rows 21, 22, 27, 28, 32, 49) ---- */
(async function () {
  let where = "taxonomy";
  try {
    const taxonomy = require("../server/taxonomy.js");
    const partiesRules = require("../server/parties.js");
    const requestRules = require("../server/request.js");
    const listingsRules = require("../server/listings.js");
    const registryOwner = { role: "owner", id: "USR-OWNER" };
    const registrySales = { role: "sales", id: "USR-R73-S" };
    where = "taxonomy keys";
    const taxPartyRecord = { country: " ir ", category: "Nuts", sector: "Food",
      products: [{ name: "Pistachio   kernels" }, { name: "Saffron" }] };
    const taxCaseRecord = { destCountry: "ir", category: "nuts",
      product: "Pistachio Kernels", activity: "LOGISTICS" };
    const taxListingRecord = { country: "IR", category: "NUTS",
      product: "pistachio kernels" };
    const taxOfferRecord = { taxonomy: taxonomy.of(taxCaseRecord) };
    const taxPartyBefore = JSON.stringify(taxPartyRecord);
    ok("the taxonomy is the same four keys in every family and writes both sides the same way",
      taxonomy.KEYS.join(",") === "country,category,product,activity" &&
      taxonomy.country(" ir ") === "IR" &&
      taxonomy.key("category", "  Nuts  & Spices ") === "nuts & spices" &&
      taxonomy.key("product", "Pistachio   Kernels") === "pistachio kernels" &&
      taxonomy.key("activity", "Freight   Forwarding") === "freight forwarding" &&
      taxonomy.key("unknown", "x") === "" &&
      taxonomy.filter({ sector: "Food" }).activity === "food" &&
      taxonomy.filter({}).product === "" &&
      taxonomy.named({}) === false && taxonomy.named({ country: "IR" }) === true,
      JSON.stringify(taxonomy.of(taxPartyRecord)));
    where = "taxonomy keys of a record";
    const taxPartyKeys = taxonomy.of(taxPartyRecord);
    const taxCaseKeys = taxonomy.of(taxCaseRecord);
    const taxListingKeys = taxonomy.of(taxListingRecord);
    const taxOfferKeys = taxonomy.of(taxOfferRecord);
    ok("the four keys of a party, a case, a listing and an offer are the same words",
      taxPartyKeys.country === "IR" && taxPartyKeys.category === "nuts" &&
      taxPartyKeys.activity === "food" &&
      taxPartyKeys.products.join(",") === "pistachio kernels,saffron" &&
      taxCaseKeys.country === "IR" && taxCaseKeys.product === "pistachio kernels" &&
      taxCaseKeys.category === "nuts" && taxCaseKeys.activity === "logistics" &&
      taxListingKeys.country === "IR" && taxListingKeys.category === "nuts" &&
      taxListingKeys.product === "pistachio kernels" &&
      taxOfferKeys.country === "IR" && taxOfferKeys.category === "nuts" &&
      taxOfferKeys.product === "pistachio kernels" &&
      taxOfferKeys.activity === "logistics" &&
      taxOfferKeys.products.indexOf("pistachio kernels") >= 0 &&
      JSON.stringify(taxPartyRecord) === taxPartyBefore,
      JSON.stringify([taxPartyKeys, taxOfferKeys]).slice(0, 240));
    where = "taxonomy filter";
    ok("a filter narrows by any of the four keys, and a filter that names nothing keeps every row",
      taxonomy.matches(taxPartyRecord, {}) === true &&
      taxonomy.matches(taxPartyRecord, { country: "ir", product: "Saffron",
        activity: "FOOD" }) === true &&
      taxonomy.matches(taxCaseRecord, { country: "IR", product: "pistachio kernels",
        activity: "logistics" }) === true &&
      taxonomy.matches(taxListingRecord, { country: "ir", category: "nuts",
        product: "PISTACHIO KERNELS" }) === true &&
      taxonomy.matches(taxOfferRecord, { country: "IR", product: "pistachio kernels" }) === true &&
      taxonomy.matches(taxCaseRecord, { country: "DE" }) === false &&
      taxonomy.matches(taxPartyRecord, { category: "spices" }) === false &&
      taxonomy.matches(taxListingRecord, { product: "saffron" }) === false &&
      taxonomy.matches(taxCaseRecord, { activity: "food" }) === false &&
      taxonomy.pick([taxPartyRecord, taxCaseRecord, taxListingRecord, taxOfferRecord],
        { country: "IR", activity: "logistics" }).length === 2 &&
      taxonomy.pick([taxPartyRecord, taxCaseRecord, taxListingRecord, taxOfferRecord],
        { product: "saffron" }).length === 1 &&
      taxonomy.pick([taxPartyRecord, taxCaseRecord], {}).length === 2,
      JSON.stringify(taxonomy.filter({ country: "ir", product: "Saffron" })));

    where = "party registry kinds";
    partiesRules.forget();
    const regBuyer = await partiesRules.create({ kind: "buyer", company: "R73 Buyer Co",
      country: "IR", category: "Nuts", activity: "Wholesale" }, registryOwner);
    const regSupplier = await partiesRules.create({ kind: "supplier",
      company: "R73 Supplier Co", country: "DE", category: "Spices",
      activity: "Wholesale" }, registryOwner);
    const regProvider = await partiesRules.create({ kind: "provider",
      company: "R73 Lines Co", country: "ir", category: "Nuts", activity: "Logistics",
      publicAlias: "Gulf Nuts Lines" }, registryOwner);
    const regForwarder = await partiesRules.create({ kind: "forwarder",
      company: "R73 Forwarder Co", country: "TR", activity: "Logistics" }, registryOwner);
    const regBadKind = await partiesRules.create({ kind: "agent", company: "R73 Agent Co",
      country: "IR" }, registryOwner);
    const regProviderId = String((regProvider.party && regProvider.party.id) || "");
    const regForwarderId = String((regForwarder.party && regForwarder.party.id) || "");
    await partiesRules.product({ id: regProviderId, product: "Pistachio kernels" }, registryOwner);
    await partiesRules.product({ id: regForwarderId, product: "Saffron" }, registryOwner);
    const regProviderNow = await partiesRules.find(regProviderId);
    ok("the one registry registers a buyer, a supplier, a provider and a forwarder with its own kind, its alias and the same keys",
      regBuyer.ok === true && regBuyer.party.id.indexOf("BUY-") === 0 &&
      regSupplier.ok === true && regSupplier.party.id.indexOf("SUP-") === 0 &&
      regProvider.ok === true && regProviderId.indexOf("PRV-") === 0 &&
      regProvider.party.kind === "provider" &&
      regProvider.party.publicAlias === "Gulf Nuts Lines" &&
      regProvider.party.taxonomy.country === "IR" &&
      regProvider.party.taxonomy.category === "nuts" &&
      regProvider.party.taxonomy.activity === "logistics" &&
      taxonomy.of(regProviderNow).products.indexOf("pistachio kernels") >= 0 &&
      regForwarder.ok === true && regForwarderId.indexOf("FWD-") === 0 &&
      regBadKind.ok === false &&
      String(regBadKind.error || "").indexOf("provider or a forwarder") > 0,
      JSON.stringify([regProvider.party && regProvider.party.taxonomy,
        regBadKind.error]).slice(0, 240));

    where = "party filters";
    const regAll = await partiesRules.list(registryOwner, {}, { kind: "provider" });
    const regByKey = await partiesRules.list(registryOwner, {},
      { kind: "provider", country: "ir", product: "Pistachio kernels",
        activity: "Logistics" });
    const regByProduct = await partiesRules.list(registryOwner, {}, { product: "saffron" });
    const regByCountry = await partiesRules.list(registryOwner, {},
      { country: "TR", activity: "logistics" });
    const regBadList = await partiesRules.list(registryOwner, {}, { kind: "agent" });
    const regSalesBefore = await partiesRules.list(registrySales, {},
      { kind: "provider", country: "IR" });
    await partiesRules.link({ id: regProviderId, account: registrySales.id }, registryOwner);
    const regSalesAfter = await partiesRules.list(registrySales, {},
      { kind: "provider", country: "IR" });
    const regSalesOther = await partiesRules.list(registrySales, {}, { kind: "buyer" });
    ok("a party filter narrows by kind, country, product and activity after the scope, and another account reads none of the owner's",
      regAll.ok === true && regAll.parties.length === 1 &&
      regAll.parties[0].id === regProviderId &&
      regAll.kinds.join(",") === "buyer,supplier,provider,forwarder" &&
      regAll.filters.country === "" &&
      regByKey.ok === true && regByKey.parties.length === 1 &&
      regByKey.filters.country === "IR" && regByKey.filters.activity === "logistics" &&
      regByProduct.ok === true && regByProduct.parties.length === 1 &&
      regByProduct.parties[0].id === regForwarderId &&
      regByCountry.ok === true && regByCountry.parties.length === 1 &&
      regByCountry.parties[0].id === regForwarderId &&
      regBadList.ok === false && regBadList.status === 400 &&
      regSalesBefore.ok === true && regSalesBefore.parties.length === 0 &&
      regSalesAfter.ok === true && regSalesAfter.parties.length === 1 &&
      regSalesAfter.parties[0].id === regProviderId &&
      regSalesAfter.parties[0].contact === null &&
      regSalesOther.ok === true && regSalesOther.parties.length === 0,
      JSON.stringify([regAll.parties.length, regByKey.parties.length,
        regByProduct.parties.length, regSalesBefore.parties.length,
        regSalesAfter.parties.length]).slice(0, 240));

    where = "case taxonomy";
    const taxCaseMade = requestRules.create({ product: "Pistachio kernels", qty: 2,
      path: "export", destCountry: "IR", category: "Nuts", activity: "Logistics" },
      1, Date.now());
    const taxCaseKeysMade = taxCaseMade.ok ? taxonomy.of(taxCaseMade.record) : {};
    ok("a case keeps its category and activity and carries the same four keys",
      taxCaseMade.ok === true && taxCaseMade.record.category === "Nuts" &&
      taxCaseMade.record.activity === "Logistics" &&
      taxCaseKeysMade.country === "IR" && taxCaseKeysMade.category === "nuts" &&
      taxCaseKeysMade.product === "pistachio kernels" &&
      taxCaseKeysMade.activity === "logistics" &&
      taxonomy.matches(taxCaseMade.record, { country: "ir", activity: "logistics" }) === true &&
      taxonomy.matches(taxCaseMade.record, { product: "saffron" }) === false,
      JSON.stringify(taxCaseKeysMade));

    where = "listing taxonomy";
    listingsRules.forget();
    const taxListingMade = await listingsRules.create({ product: "Pistachio kernels",
      country: "ir", category: "nuts", path: "export",
      publicAlias: "Gulf Nuts Lines" }, registryOwner);
    const taxListingRead = await listingsRules.read({ country: "IR", category: "Nuts",
      product: "Pistachio kernels" }, registryOwner);
    const taxListingMiss = await listingsRules.read({ product: "saffron" }, registryOwner);
    ok("a listing keeps its public alias and the same four keys, and its filter finds it",
      taxListingMade.ok === true &&
      String(taxListingMade.listing.id || "").indexOf("LST-") === 0 &&
      taxListingMade.listing.publicAlias === "Gulf Nuts Lines" &&
      taxListingMade.listing.taxonomy.country === "IR" &&
      taxListingMade.listing.taxonomy.category === "nuts" &&
      taxListingMade.listing.taxonomy.product === "pistachio kernels" &&
      taxListingRead.ok === true && taxListingRead.count === 1 &&
      taxListingRead.listings[0].id === taxListingMade.listing.id &&
      taxListingMiss.ok === true && taxListingMiss.count === 0,
      JSON.stringify([taxListingMade.listing && taxListingMade.listing.taxonomy,
        taxListingRead.count, taxListingMiss.count]).slice(0, 240));

    where = "offer taxonomy";
    const taxOfferKeysMade = taxonomy.of({ taxonomy: taxonomy.of(taxCaseMade.record) });
    ok("an offer reads the four keys of the case it was made on, and the same filter finds it with the case",
      taxOfferKeysMade.country === "IR" && taxOfferKeysMade.category === "nuts" &&
      taxOfferKeysMade.product === "pistachio kernels" &&
      taxOfferKeysMade.activity === "logistics" &&
      taxonomy.matches({ taxonomy: taxonomy.of(taxCaseMade.record) },
        { country: "ir", product: "Pistachio kernels", activity: "logistics" }) === true &&
      taxonomy.matches({ taxonomy: taxonomy.of(taxCaseMade.record) },
        { category: "spices" }) === false,
      JSON.stringify(taxOfferKeysMade));
    partiesRules.forget();
    listingsRules.forget();
  } catch (err) {
    ok("the party registry and taxonomy rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the aggregate demand with no identity in it, and the public projection
   with no brand and no contact: country, product and path counts (row 39), the
   alias shown while the company and the e-mail are taken out (rows 32, 143) */
(async function () {
  let where = "demand";
  try {
    const demand = require("../server/demand.js");
    const showcaseRules = require("../server/showcase.js");
    where = "demand report";
    const demandDoc = { requests: [
      { id: "REQ-1", code: "IRX-REQ-000001", buyer: "Buyer One", buyerId: "BUY-1",
        ownerId: "USR-1", product: "Pistachio Kernels", qty: 10, unit: "t",
        path: "export", destCountry: "ir" },
      { id: "REQ-2", product: "pistachio kernels", qty: "20 t", unit: "t",
        path: "export", destCountry: "IR", buyer: "Buyer Two" },
      { id: "REQ-3", product: "Saffron", qty: 5, unit: "kg", path: "domestic",
        destCountry: "IR" },
      { id: "REQ-4", product: "Dates", qty: 3, path: "import", destCountry: "AE",
        buyerId: "BUY-9" }
    ] };
    const demandAll = demand.report(demandDoc, {});
    const demandText = JSON.stringify(demandAll);
    ok("the demand report counts cases by country, product and path and names no buyer, no owner and no case id",
      demandAll.ok === true && demandAll.anonymous === true &&
      demandAll.groupBy.join(",") === "country,product,path" &&
      demandAll.total.requests === 4 && demandAll.total.numeric === 3 &&
      demandAll.total.text === 1 && demandAll.total.qty === 18 &&
      demandAll.rows.length === 3 &&
      demandAll.rows[0].country === "IR" &&
      demandAll.rows[0].product === "pistachio kernels" &&
      demandAll.rows[0].path === "export" && demandAll.rows[0].requests === 2 &&
      demandAll.rows[0].qty === 10 && demandAll.rows[0].numeric === 1 &&
      demandAll.rows[0].text === 1 && demandAll.rows[0].units.join(",") === "t" &&
      demandAll.rows[1].product === "saffron" && demandAll.rows[1].qty === 5 &&
      demandAll.rows[2].country === "AE" && demandAll.rows[2].qty === 3 &&
      demandText.indexOf("Buyer") === -1 && demandText.indexOf("REQ-") === -1 &&
      demandText.indexOf("USR-") === -1 && demandText.indexOf("BUY-") === -1 &&
      demandDoc.requests[0].product === "Pistachio Kernels",
      JSON.stringify(demandAll).slice(0, 240));
    where = "demand filter";
    const demandCountry = demand.report(demandDoc,
      { country: "ir", product: "Pistachio kernels" });
    const demandPath = demand.report(demandDoc, { path: "domestic" });
    const demandBadPath = demand.report(demandDoc, { path: "space" });
    ok("the demand report filters by country, product and path and refuses a path outside the four",
      demandCountry.ok === true && demandCountry.rows.length === 1 &&
      demandCountry.rows[0].requests === 2 &&
      demandCountry.filters.country === "IR" &&
      demandCountry.filters.product === "pistachio kernels" &&
      demandPath.ok === true && demandPath.rows.length === 1 &&
      demandPath.rows[0].product === "saffron" &&
      demandBadPath.ok === false && demandBadPath.status === 400,
      JSON.stringify(demandCountry.filters));
    where = "brand-free projection";
    const brandFile = { code: "IRX-SUP-1", product: "Pistachio kernels", country: "IR",
      category: "Nuts", moq: "MOQ 2 kg", publicAlias: "Gulf Nuts Lines",
      description: "Round 74 Brand Co saffron, packed in tins. Write to " +
        "sales@brand.example.com or call +98 912 111 2233.",
      status: "approved",
      private: { company: "Round 74 Brand Co", email: "sales@brand.example.com" } };
    const brandCard = showcaseRules.project([brandFile])[0] || {};
    const brandCardText = JSON.stringify(brandCard);
    ok("the public projection takes the brand name and the contact out and shows the alias without an id",
      brandCard.product === "Pistachio kernels" &&
      brandCard.publicAlias === "Gulf Nuts Lines" &&
      brandCard.description.indexOf("packed in tins") >= 0 &&
      brandCard.description.indexOf("Brand Co") === -1 &&
      brandCard.description.indexOf("Round 74") === -1 &&
      brandCard.description.indexOf("@") === -1 &&
      brandCard.description.indexOf("912") === -1 &&
      brandCardText.indexOf("brand.example.com") === -1 &&
      brandCardText.indexOf("Round 74 Brand") === -1 &&
      brandCardText.indexOf('"company"') === -1 &&
      brandCardText.indexOf('"private"') === -1 &&
      showcaseRules.stripBrand("Round 74 Brand Co saffron", "Round 74 Brand Co") === "saffron" &&
      showcaseRules.brandOf(brandFile) === "Round 74 Brand Co" &&
      showcaseRules.PUBLIC_FIELDS.indexOf("publicAlias") >= 0 &&
      showcaseRules.PUBLIC_FIELDS.indexOf("company") === -1,
      brandCardText.slice(0, 240));
    where = "route and page";
    const rbacRules = require("../server/rbac.js");
    const fsRules = require("fs");
    const rootRules = require("path").join(__dirname, "..");
    const indexRules = fsRules.readFileSync(rootRules + "/server/index.js", "utf8");
    const storeRules = fsRules.readFileSync(rootRules + "/server/store.js", "utf8");
    const portalRules = fsRules.readFileSync(rootRules + "/irx-portal.html", "utf8");
    ok("the demand route stands with state:read, and the portal shows the public alias in both languages",
      rbacRules.permissionFor("GET", "/api/demand") === "state:read" &&
      rbacRules.allows("sales", "state:read") &&
      rbacRules.allows("supplier", "state:read") &&
      indexRules.indexOf('pathname === "/api/demand"') > 0 &&
      storeRules.indexOf('const demand = require("./demand.js")') > 0 &&
      storeRules.indexOf("demandRead: demandRead") > 0 &&
      portalRules.indexOf('lstAlias: "Public name"') > 0 &&
      portalRules.indexOf('lstAlias: "نام عمومی"') > 0 &&
      portalRules.indexOf("one.publicAlias") > 0,
      String(rbacRules.permissionFor("GET", "/api/demand")));
  } catch (err) {
    ok("the demand and brand-free rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the transport modes of the services and the shipments, the provider
   categories with their own fields, and the public profile of a provider as
   an allow-list without a contact (rows 53 to 64, 148 and 150) ---- */
(async function () {
  let where = "modes";
  try {
    const services = require("../server/services.js");
    const providers = require("../server/providers.js");
    const logistics = require("../server/logistics.js");
    const owner = { role: "owner", id: "USR-OWNER", accountName: "owner" };
    services.forget();
    logistics.forget();
    const seaSvc = await services.create({ kind: "freight_sea",
      title: "R75 sea freight", destination: "Hamburg", currency: "USD" }, owner);
    const roadSvc = await services.create({ kind: "freight_road",
      title: "R75 road freight", destination: "Tehran", currency: "USD" }, owner);
    const railSvc = await services.create({ kind: "freight_rail",
      title: "R75 rail freight", destination: "Istanbul", currency: "USD" }, owner);
    const airSvc = await services.create({ kind: "freight_air",
      title: "R75 air freight", destination: "Dubai", currency: "USD" }, owner);
    const fwdSvc = await services.create({ kind: "forwarder",
      title: "R75 forwarder", destination: "Dubai", currency: "USD", mode: "air" }, owner);
    const badMode = await services.create({ kind: "freight_sea", mode: "teleport",
      title: "R75 bad mode", destination: "Hamburg", currency: "USD" }, owner);
    ok("a service request travels road, sea, rail or air: the freight kind names its mode and another is refused",
      seaSvc.ok === true && seaSvc.request.mode === "sea" &&
      roadSvc.ok === true && roadSvc.request.mode === "road" &&
      railSvc.ok === true && railSvc.request.mode === "rail" &&
      airSvc.ok === true && airSvc.request.mode === "air" &&
      fwdSvc.ok === true && fwdSvc.request.mode === "air" &&
      badMode.ok === false &&
      services.MODES.join(",") === providers.MODES.join(",") &&
      services.MODES.join(",") === "road,sea,rail,air" &&
      services.KINDS.indexOf("forwarder") >= 0 && services.KINDS.indexOf("port") >= 0,
      JSON.stringify([seaSvc.request && seaSvc.request.mode, badMode.error]));

    where = "shipment mode";
    const railShip = await logistics.create({ dealId: "DEAL-R75", mode: "rail",
      origin: "Tehran", destination: "Istanbul", simulated: true }, owner);
    const badShip = await logistics.create({ dealId: "DEAL-R75", mode: "teleport",
      origin: "Tehran", destination: "Istanbul", simulated: true }, owner);
    const railList = await logistics.list({ dealId: "DEAL-R75", mode: "rail", who: owner });
    const airList = await logistics.list({ dealId: "DEAL-R75", mode: "air", who: owner });
    const badShipList = await logistics.list({ dealId: "DEAL-R75", mode: "teleport", who: owner });
    ok("the shipment travels the four modes, refuses another, and its register filters by the mode it took",
      railShip.ok === true && railShip.shipment.mode === "rail" &&
      badShip.ok === false &&
      railList.ok === true && railList.shipments.length === 1 &&
      railList.shipments[0].id === railShip.shipment.id &&
      railList.filters.mode === "rail" &&
      airList.ok === true && airList.shipments.length === 0 &&
      badShipList.ok === false && badShipList.status === 400,
      JSON.stringify([badShip.error, badShipList.status]));

    where = "provider categories";
    providers.forget();
    const lineProv = await providers.create({ name: "R75 Gulf Lines", country: "IR",
      kinds: ["shipping_line"], licence: { number: "LIC-R75-1", validUntil: "2027-01-01" },
      details: { vessels: ["M/V Gulf 1"], routes: ["Bandar Abbas → Jebel Ali"],
        ports: ["IRBND", "AEJEA"], imo: "IMO 1234567" },
      contact: { email: "line@r75.example", phone: "+98 912 000 1111" } },
      owner, services.KINDS);
    const fwdProv = await providers.create({ name: "R75 Air Forwarder", country: "IR",
      kinds: ["forwarder"], licence: { number: "LIC-R75-2", validUntil: "2027-01-01" },
      details: { modes: ["air", "road"], network: "Gulf and Europe" } }, owner, services.KINDS);
    const whProv = await providers.create({ name: "R75 Cold Store", country: "IR",
      kinds: ["warehouse"], licence: { number: "LIC-R75-3", validUntil: "2027-01-01" },
      details: { city: "Tehran", capacity: 5000, cold: true, hazmat: false } },
      owner, services.KINDS);
    const portProv = await providers.create({ name: "R75 Port Terminal", country: "IR",
      kinds: ["port"], licence: { number: "LIC-R75-4", validUntil: "2027-01-01" },
      details: { portCode: "irbnd", terminal: "Shahid Rajaee", berths: 4 } },
      owner, services.KINDS);
    const cusProv = await providers.create({ name: "R75 Customs House", country: "IR",
      kinds: ["customs"], licence: { number: "LIC-R75-5", validUntil: "2027-01-01" },
      details: { offices: ["Bandar Abbas", "Tehran"] } }, owner, services.KINDS);
    const insProv = await providers.create({ name: "R75 Cargo Insurer", country: "IR",
      kinds: ["insurance"], licence: { number: "LIC-R75-6", validUntil: "2027-01-01" },
      details: { coverages: ["cargo", "liability"], maxCover: 1000000, currency: "usd" } },
      owner, services.KINDS);
    const inpProv = await providers.create({ name: "R75 Inspection Co", country: "IR",
      kinds: ["inspection"], licence: { number: "LIC-R75-7", validUntil: "2027-01-01" },
      details: { standards: ["ISO 17020"], scope: "Quantity and quality survey" } },
      owner, services.KINDS);
    const specProv = await providers.create({ name: "R75 Specialised Co", country: "IR",
      kinds: ["specialized"], licence: { number: "LIC-R75-8", validUntil: "2027-01-01" },
      details: { scope: "Heavy lift survey", equipment: ["drone", "ultrasonic gauge"] } },
      owner, services.KINDS);
    ok("each provider category keeps its own fields and validates them: line, forwarder, warehouse, port, customs, insurance, inspection and specialised",
      lineProv.ok === true && lineProv.provider.kinds.join(",") === "shipping_line" &&
      lineProv.provider.details.imo === "IMO 1234567" &&
      lineProv.provider.details.ports.join(",") === "IRBND,AEJEA" &&
      fwdProv.ok === true && fwdProv.provider.details.modes.join(",") === "air,road" &&
      whProv.ok === true && whProv.provider.details.capacity === 5000 &&
      whProv.provider.details.cold === true && whProv.provider.details.hazmat === false &&
      portProv.ok === true && portProv.provider.details.portCode === "IRBND" &&
      portProv.provider.details.berths === 4 &&
      cusProv.ok === true && cusProv.provider.details.offices.join(",") === "Bandar Abbas,Tehran" &&
      insProv.ok === true && insProv.provider.details.currency === "USD" &&
      insProv.provider.details.maxCover === 1000000 &&
      inpProv.ok === true && inpProv.provider.details.standards.join(",") === "ISO 17020" &&
      specProv.ok === true && specProv.provider.details.equipment.length === 2,
      [lineProv.error, fwdProv.error, whProv.error, portProv.error, cusProv.error,
        insProv.error, inpProv.error, specProv.error].join(" | ").slice(0, 240));

    where = "category validation";
    const wrongField = await providers.create({ name: "R75 Wrong Field", country: "IR",
      kinds: ["warehouse"], licence: { number: "LIC-R75-9", validUntil: "2027-01-01" },
      details: { portCode: "IRBND" } }, owner, services.KINDS);
    const wrongCode = await providers.create({ name: "R75 Wrong Code", country: "IR",
      kinds: ["port"], licence: { number: "LIC-R75-10", validUntil: "2027-01-01" },
      details: { portCode: "TEH" } }, owner, services.KINDS);
    const wrongMode = await providers.create({ name: "R75 Wrong Mode", country: "IR",
      kinds: ["forwarder"], licence: { number: "LIC-R75-11", validUntil: "2027-01-01" },
      details: { modes: ["hyperloop"] } }, owner, services.KINDS);
    const wrongNumber = await providers.create({ name: "R75 Wrong Number", country: "IR",
      kinds: ["warehouse"], licence: { number: "LIC-R75-12", validUntil: "2027-01-01" },
      details: { capacity: -5 } }, owner, services.KINDS);
    const wrongBoolean = await providers.create({ name: "R75 Wrong Boolean", country: "IR",
      kinds: ["warehouse"], licence: { number: "LIC-R75-13", validUntil: "2027-01-01" },
      details: { cold: "maybe" } }, owner, services.KINDS);
    const afterRefusals = await providers.list(owner);
    ok("a field outside the provider's category and a value outside its rule are refused, never stored",
      wrongField.ok === false && String(wrongField.error).indexOf("not a field") > 0 &&
      wrongCode.ok === false && String(wrongCode.error).indexOf("UN/LOCODE") > 0 &&
      wrongMode.ok === false && String(wrongMode.error).indexOf("transport mode") > 0 &&
      wrongNumber.ok === false && wrongBoolean.ok === false &&
      afterRefusals.ok === true && afterRefusals.providers.length === 8,
      JSON.stringify([wrongField.error, wrongCode.error, wrongMode.error,
        wrongNumber.error, wrongBoolean.error]).slice(0, 240));

    where = "provider filters";
    const byKind = await providers.list(owner, { kind: "forwarder" }, services.KINDS);
    const byMode = await providers.list(owner, { mode: "air" }, services.KINDS);
    const byCountry = await providers.list(owner, { country: "ir", kind: "warehouse" },
      services.KINDS);
    const badKindFilter = await providers.list(owner, { kind: "teleport" }, services.KINDS);
    const badModeFilter = await providers.list(owner, { mode: "teleport" }, services.KINDS);
    ok("the provider registry filters by category, country and transport mode, and refuses a kind or a mode outside the lists",
      byKind.ok === true && byKind.providers.length === 1 &&
      byKind.providers[0].id === fwdProv.provider.id &&
      byMode.ok === true && byMode.providers.length === 1 &&
      byMode.providers[0].id === fwdProv.provider.id && byMode.filters.mode === "air" &&
      byCountry.ok === true && byCountry.providers.length === 1 &&
      byCountry.providers[0].id === whProv.provider.id &&
      badKindFilter.ok === false && badKindFilter.status === 400 &&
      badModeFilter.ok === false && badModeFilter.status === 400,
      JSON.stringify([byKind.providers.length, byMode.providers.length,
        badKindFilter.status, badModeFilter.status]).slice(0, 200));

    where = "public profile";
    const pubOne = await providers.publicRead({ id: lineProv.provider.id });
    const pubAll = await providers.publicRead({ country: "IR" });
    const pubByMode = await providers.publicRead({ kind: "forwarder", mode: "air" });
    const pubUnknown = await providers.publicRead({ id: "PRV-NOPE" });
    const pubBadMode = await providers.publicRead({ mode: "teleport" });
    const pubText = JSON.stringify(pubOne.provider || {});
    ok("the public provider profile is an allow-list without a contact, an e-mail or a phone, and reads by id, category, country and mode",
      pubOne.ok === true && pubOne.provider.id === lineProv.provider.id &&
      pubOne.provider.name === "R75 Gulf Lines" && pubOne.provider.country === "IR" &&
      pubOne.provider.kinds.join(",") === "shipping_line" &&
      pubOne.provider.licence.expired === false &&
      pubOne.provider.details.vessels.join(",") === "M/V Gulf 1" &&
      pubText.indexOf("line@r75.example") === -1 &&
      pubText.indexOf("912 000") === -1 &&
      pubText.indexOf('"contact"') === -1 &&
      pubText.indexOf('"createdBy"') === -1 &&
      pubText.indexOf('"history"') === -1 &&
      pubText.indexOf("LIC-R75-1") === -1 &&
      pubAll.ok === true && pubAll.providers.length === 8 &&
      pubAll.providers.every(function (one) {
        return one.contact === undefined && one.licence.number === undefined;
      }) &&
      pubByMode.ok === true && pubByMode.count === 1 &&
      pubByMode.providers[0].id === fwdProv.provider.id &&
      pubUnknown.status === 404 && pubBadMode.status === 400,
      pubText.slice(0, 240));
    providers.forget();
    services.forget();
    logistics.forget();
  } catch (err) {
    ok("the transport mode and provider category rules failed at " + where +
      " (" + err.message + ")", false);
  }
})();

/* ---- the out-of-catalogue request and its link to an opportunity or a party,
   and the service request referred from a deal or a case (rows 67 and 152) ---- */
(async function () {
  let where = "catalogue";
  try {
    const catalogue = require("../server/catalogue.js");
    const actions = require("../server/actions.js");
    const services = require("../server/services.js");
    const owner = { role: "owner", id: "USR-OWNER", accountName: "owner" };
    const sales = { role: "sales", id: "USR-SALES", accountName: "sales" };
    const other = { role: "sales", id: "USR-OTHER", accountName: "other" };

    catalogue.forget();
    ok("the catalogue names the published products in both languages and no other product is in it",
      catalogue.has("Akbari pistachios, roasted") === true &&
      catalogue.has("زعفران، نگین درجه یک") === true &&
      catalogue.has("Pistachio kernels") === false &&
      catalogue.has("Lithium cells") === false &&
      catalogue.has("") === false && catalogue.list().length >= 22,
      JSON.stringify(catalogue.list().slice(0, 3)));

    where = "rfq catalogue status";
    const doc = {
      seq: {}, buyers: [{ id: "BUY-A", company: "A's buyer", ownerId: "USR-A" },
        { id: "BUY-B", company: "B's buyer", ownerId: "USR-B" }],
      suppliers: [], rfqs: [], requests: [], offers: [], auctions: [], bids: [],
      participants: [], tasks: [], alerts: [], deals: [], messages: [],
      outbox: [], contacts: [], trash: [], log: []
    };
    const listedRfq = actions.applyAction(doc, { type: "rfq-create",
      product: "Akbari pistachios, roasted", qty: 20, company: "Gulf Foods",
      country: "Germany", email: "listed@example.com", path: "export",
      person: owner, requestId: "r77-listed" });
    const outsideRfq = actions.applyAction(doc, { type: "rfq-create",
      product: "Lithium cells", qty: 500, company: "Gulf Foods",
      country: "Germany", email: "outside@example.com", path: "export",
      person: owner, requestId: "r77-outside" });
    const listedRow = doc.rfqs.filter(function (one) { return one.id === listedRfq.id; })[0] || {};
    const outsideRow = doc.rfqs.filter(function (one) { return one.id === outsideRfq.id; })[0] || {};
    ok("a request for a product the catalogue publishes is listed, and one for another product is out-of-catalogue",
      listedRfq.ok === true && listedRfq.catalogStatus === "listed" &&
      listedRow.catalogStatus === "listed" && listedRow.catalogRef === "" &&
      outsideRfq.ok === true && outsideRfq.catalogStatus === "outside" &&
      outsideRow.catalogStatus === "outside" && outsideRow.catalogRef === "" &&
      outsideRow.catalogType === "" &&
      listedRfq.audit[0].after.catalogStatus === "listed" &&
      outsideRfq.audit[0].after.catalogStatus === "outside",
      JSON.stringify([listedRfq.ok, listedRfq.catalogStatus, outsideRfq.catalogStatus,
        outsideRow.catalogStatus]));

    where = "link refusals";
    const alertsBefore = doc.alerts.length;
    ok("an in-catalogue request is not linked to an opportunity or a party",
      actions.linkRfqCatalog(doc, { id: listedRfq.id, catalogRef: "BUY-A" }).ok === false &&
      doc.alerts.length === alertsBefore);
    ok("a link with no reference, an unknown request or a type outside the two is refused",
      actions.linkRfqCatalog(doc, { id: outsideRfq.id, catalogRef: "" }).ok === false &&
      actions.linkRfqCatalog(doc, { id: "RFQ-NOPE", catalogRef: "BUY-A" }).ok === false &&
      actions.linkRfqCatalog(doc, { id: outsideRfq.id, catalogRef: "BUY-A",
        catalogType: "railway" }).ok === false &&
      doc.alerts.length === alertsBefore);

    where = "party link";
    const linkedParty = actions.linkRfqCatalog(doc, { id: outsideRfq.id,
      catalogRef: "BUY-A", catalogType: "party", actor: "USR-A", role: "sales" });
    ok("an out-of-catalogue request is linked to its party with an alert and an audit line",
      linkedParty.ok === true && linkedParty.id === outsideRfq.id &&
      linkedParty.caseId === "REQ-" + outsideRfq.id &&
      linkedParty.catalogRef === "BUY-A" && linkedParty.catalogType === "party" &&
      linkedParty.status === "linked" &&
      outsideRow.catalogRef === "BUY-A" && outsideRow.catalogType === "party" &&
      outsideRow.catalogStatus === "linked" && outsideRow.catalogLinkedAt > 0 &&
      outsideRow.catalogLinkedBy === "USR-A" &&
      Array.isArray(outsideRow.history) && outsideRow.history.length === 1 &&
      outsideRow.history[0].to === "BUY-A" &&
      doc.alerts.length === alertsBefore + 1 &&
      linkedParty.alert && linkedParty.alert.id === doc.alerts[0].id &&
      doc.alerts[0].ref === outsideRfq.id && doc.alerts[0].catalogRef === "BUY-A" &&
      doc.alerts[0].level === "normal" &&
      Array.isArray(linkedParty.audit) &&
      linkedParty.audit[0].action === "rfq.catalogLink" &&
      linkedParty.audit[0].recordTable === "rfqs" &&
      linkedParty.audit[0].recordId === outsideRfq.id &&
      linkedParty.audit[0].requestId === "REQ-" + outsideRfq.id &&
      linkedParty.audit[0].actor === "USR-A" && linkedParty.audit[0].role === "sales" &&
      linkedParty.audit[0].before.catalogStatus === "outside" &&
      linkedParty.audit[0].before.catalogRef === "" &&
      linkedParty.audit[0].after.catalogRef === "BUY-A" &&
      linkedParty.audit[0].after.catalogType === "party" &&
      linkedParty.audit[0].after.catalogStatus === "linked",
      JSON.stringify([linkedParty.ok, linkedParty.error, outsideRow]).slice(0, 240));

    where = "duplicate link";
    const againLink = actions.linkRfqCatalog(doc, { id: outsideRfq.id, catalogRef: "BUY-A" });
    ok("the same link twice is a duplicate and adds no alert",
      againLink.ok === false && againLink.duplicate === true &&
      againLink.status === 409 && doc.alerts.length === alertsBefore + 1);

    where = "opportunity link";
    const linkedLead = actions.linkRfqCatalog(doc, { id: outsideRfq.id,
      catalogRef: "LEAD-R77-1" });
    ok("a reference that begins LEAD- is an opportunity when the type is not named, and the link replaces the party",
      linkedLead.ok === true && linkedLead.catalogRef === "LEAD-R77-1" &&
      linkedLead.catalogType === "opportunity" &&
      outsideRow.catalogRef === "LEAD-R77-1" &&
      outsideRow.catalogType === "opportunity" &&
      outsideRow.catalogStatus === "linked" &&
      outsideRow.history.length === 2 &&
      linkedLead.audit[0].before.catalogRef === "BUY-A" &&
      linkedLead.audit[0].before.catalogStatus === "linked" &&
      linkedLead.audit[0].after.catalogType === "opportunity" &&
      doc.alerts.length === alertsBefore + 2 &&
      doc.alerts[0].catalogRef === "LEAD-R77-1",
      JSON.stringify([linkedLead.ok, linkedLead.catalogType, outsideRow.catalogRef]));

    where = "named opportunity";
    const namedOpp = actions.linkRfqCatalog(doc, { id: outsideRfq.id,
      catalogRef: "OPP-R77", catalogType: "opportunity" });
    ok("a reference with the opportunity type is an opportunity and the link is kept",
      namedOpp.ok === true && namedOpp.catalogType === "opportunity" &&
      outsideRow.catalogRef === "OPP-R77" && outsideRow.catalogType === "opportunity" &&
      doc.alerts.length === alertsBefore + 3);

    where = "service from deal";
    services.forget();
    const caseDoc = {
      requests: [{ id: "REQ-CASE-1", ownerId: "USR-SALES" },
        { id: "REQ-OTHER-1", ownerId: "USR-OTHER" }],
      deals: [{ id: "DEAL-1", requestId: "REQ-CASE-1", ownerId: "USR-SALES" },
        { id: "DEAL-OTHER", requestId: "REQ-OTHER-1", ownerId: "USR-OTHER" },
        { id: "DEAL-BARE", requestId: "", ownerId: "USR-SALES" }]
    };
    const context = { requests: caseDoc.requests, deals: caseDoc.deals };
    const unknownDeal = await services.create({ kind: "freight_sea",
      title: "Sea freight for a missing deal", destination: "Hamburg",
      currency: "USD", dealId: "DEAL-NOPE" }, owner, context);
    ok("a service request for a deal that is not in the document is refused",
      unknownDeal.ok === false && unknownDeal.status === 404 &&
      String(unknownDeal.error).indexOf("unknown deal") === 0);
    const otherDeal = await services.create({ kind: "freight_sea",
      title: "Sea freight on another account's deal", destination: "Hamburg",
      currency: "USD", dealId: "DEAL-OTHER" }, sales, context);
    ok("another account's deal is refused for a service request",
      otherDeal.ok === false && otherDeal.status === 403 &&
      otherDeal.permission === "records:own");
    const mismatch = await services.create({ kind: "freight_sea",
      title: "Sea freight on the wrong case", destination: "Hamburg",
      currency: "USD", dealId: "DEAL-1", requestId: "REQ-OTHER-1" }, owner, context);
    ok("a service request on a deal that belongs to another case is refused",
      mismatch.ok === false && String(mismatch.error).indexOf("belongs to another case") > 0);

    const fromDeal = await services.create({ kind: "freight_sea",
      title: "Sea freight referred from the deal", destination: "Hamburg",
      currency: "USD", dealId: "DEAL-1" }, sales, context);
    ok("a service request is referred from a deal: the deal and the deal's case are kept on it, with the audit line",
      fromDeal.ok === true && fromDeal.request.dealId === "DEAL-1" &&
      fromDeal.request.requestId === "REQ-CASE-1" &&
      fromDeal.request.status === "draft" &&
      fromDeal.request.repId === "" &&
      String(fromDeal.request.history[0].note).indexOf("DEAL-1") > 0 &&
      Array.isArray(fromDeal.audit) &&
      fromDeal.audit[0].action === "service.create" &&
      fromDeal.audit[0].requestId === "REQ-CASE-1" &&
      fromDeal.audit[0].after.dealId === "DEAL-1" &&
      fromDeal.audit[0].after.requestId === "REQ-CASE-1",
      JSON.stringify([fromDeal.ok, fromDeal.error, fromDeal.request &&
        fromDeal.request.dealId, fromDeal.request && fromDeal.request.requestId]).slice(0, 240));

    const fromCase = await services.create({ kind: "customs",
      title: "Customs clearance referred from the case", destination: "Hamburg",
      currency: "USD", requestId: "REQ-CASE-1" }, sales, context);
    ok("a service request is referred from a case the account owns",
      fromCase.ok === true && fromCase.request.requestId === "REQ-CASE-1" &&
      fromCase.request.dealId === "",
      JSON.stringify([fromCase.ok, fromCase.error]).slice(0, 200));

    const otherCase = await services.create({ kind: "customs",
      title: "Customs on another account's case", destination: "Hamburg",
      currency: "USD", requestId: "REQ-OTHER-1" }, sales, context);
    ok("another account's case is refused for a service request",
      otherCase.ok === false && otherCase.status === 403 &&
      otherCase.permission === "records:own");

    const nobody = await services.create({ kind: "customs",
      title: "Customs with nobody to ask", destination: "Hamburg",
      currency: "USD" }, sales, context);
    ok("an account with no representative and no case or deal asks for nobody",
      nobody.ok === false && nobody.status === 403 &&
      nobody.permission === "records:own");

    where = "service list scope";
    const fromDealListSales = await services.list(sales, caseDoc);
    const fromDealListOther = await services.list(other, caseDoc);
    const fromDealListOwner = await services.list(owner, caseDoc);
    const fromDealListNobody = await services.list(
      Object.assign({}, sales, { id: "USR-NOBODY" }), caseDoc);
    ok("the owner of the case and the deal reads the service requests referred from them, and another account reads none",
      fromDealListSales.ok === true && fromDealListSales.requests.length === 2 &&
      fromDealListSales.requests.every(function (one) {
        return one.id === fromDeal.request.id || one.id === fromCase.request.id;
      }) &&
      fromDealListSales.requests.some(function (one) {
        return one.id === fromDeal.request.id && one.dealId === "DEAL-1" &&
          one.requestId === "REQ-CASE-1";
      }) &&
      fromDealListSales.requests.some(function (one) {
        return one.id === fromCase.request.id && one.dealId === "" &&
          one.requestId === "REQ-CASE-1";
      }) &&
      fromDealListOther.ok === true && fromDealListOther.requests.length === 0 &&
      fromDealListOwner.ok === true && fromDealListOwner.requests.length === 2 &&
      fromDealListNobody.ok === true && fromDealListNobody.requests.length === 0,
      JSON.stringify([fromDealListSales.requests.length, fromDealListOther.requests.length,
        fromDealListOwner.requests.length, fromDealListNobody.requests.length]).slice(0, 200));
    services.forget();
  } catch (err) {
    ok("the out-of-catalogue and deal referral rules failed at " + where +
      " (" + err.message + ")", false);
  }
})();

/* ---- the one inbox and the allowed channel list: email, telegram, instagram,
   whatsapp and internal (rows 168 and 169) ---- */
(async function () {
  let where = "channels";
  try {
    const outbox = require("../server/outbox.js");
    const actions = require("../server/actions.js");
    const inbox = require("../server/inbox.js");
    const negotiations = require("../server/negotiations.js");
    ok("the allowed channels are one list — email, telegram, instagram, whatsapp, internal — in the outbox, the negotiation room and the inbox",
      outbox.CHANNELS.join(",") === "email,telegram,instagram,whatsapp,internal" &&
      negotiations.CHANNELS.join(",") === outbox.CHANNELS.join(",") &&
      inbox.CHANNELS.join(",") === outbox.CHANNELS.join(","));

    where = "message channel";
    const doc = {
      seq: {}, buyers: [], suppliers: [], rfqs: [], requests: [], offers: [], auctions: [],
      bids: [], participants: [], tasks: [], alerts: [], deals: [], messages: [],
      outbox: [], contacts: [], trash: [], log: []
    };
    const boss = { role: "owner", id: "USR-OWNER", accountName: "owner" };
    const beforeMsg = JSON.stringify(doc);
    const badMsg = actions.applyAction(doc, { type: "message-create", fa: "پیام",
      en: "hello", to: "ops", channel: "fax", person: boss });
    ok("a message on a channel outside the allowed list is refused and writes nothing",
      badMsg.ok === false && String(badMsg.error).indexOf("email, telegram, instagram") >= 0 &&
      JSON.stringify(doc) === beforeMsg, JSON.stringify(badMsg));
    const emailMsg = actions.applyAction(doc, { type: "message-create", fa: "ایمیل",
      en: "by email", to: "ops", channel: "Email", requestId: "r78-email", person: boss });
    ok("a message on an allowed channel keeps the channel on its message and its outbox row",
      emailMsg.ok === true && doc.messages.length === 1 &&
      doc.messages[0].channel === "email" && doc.outbox.length === 1 &&
      doc.outbox[0].channel === "email" &&
      emailMsg.audit[0].after.channel === "email",
      JSON.stringify([emailMsg, doc.messages[0], doc.outbox[0]]).slice(0, 240));
    const autoMsg = actions.applyAction(doc, { type: "message-create", fa: "درون",
      en: "internal note", to: "desk", person: boss });
    ok("a message that names no channel keeps the internal one",
      autoMsg.ok === true && doc.messages[0].channel === "internal" &&
      doc.outbox[0].channel === "internal");

    where = "alert channel";
    const beforeAlert = doc.alerts.length;
    const badAlert = actions.applyAction(doc, { type: "alert-create", fa: "هشدار",
      en: "Alert", channel: "pigeon", person: boss });
    ok("a notification on a channel outside the allowed list is refused and writes nothing",
      badAlert.ok === false && doc.alerts.length === beforeAlert &&
      String(badAlert.error).indexOf("email, telegram, instagram") >= 0);
    const goodAlert = actions.applyAction(doc, { type: "alert-create", fa: "هشدار",
      en: "Alert", channel: "Instagram", person: boss });
    ok("a notification on an allowed channel keeps the channel on its row",
      goodAlert.ok === true && goodAlert.channel === "instagram" &&
      doc.alerts.length === beforeAlert + 1 && doc.alerts[0].channel === "instagram");
    const noteAlert = actions.applyAction(doc, { type: "alert-create", fa: "هشدار",
      en: "Plain alert", person: boss });
    ok("a notification that names no channel keeps the internal one",
      noteAlert.ok === true && noteAlert.channel === "internal" &&
      doc.alerts[0].channel === "internal");

    where = "inbox join";
    const rows = {
      tickets: [
        { id: "TCK-1", subject: "Open ticket", status: "open", opened: 3000, updated: 3100,
          by: "user" },
        { id: "TCK-2", subject: "Closed ticket", status: "closed", opened: 900,
          updated: 1000 }
      ],
      messages: [
        { id: "MSG-1", dir: "in", at: 2500, fa: "پیام تازه", read: false, channel: "telegram" },
        { id: "MSG-2", dir: "out", at: 1500, fa: "پیام ایمیل", read: true },
        { id: "MSG-3", dir: "out", at: 1200, fa: "در انتظار بررسی", read: true, held: true,
          channel: "telegram" }
      ],
      negotiations: [
        { id: "NEG-1", requestId: "REQ-1", supplierId: "SUP-1", status: "open",
          updated: 2000, events: [{ channel: "whatsapp", text: "آخرین پیام مذاکره" }] },
        { id: "NEG-2", requestId: "REQ-2", supplierId: "SUP-2", status: "closed",
          updated: 800, events: [] }
      ],
      outbox: [{ id: "OUT-1", channel: "email", messageId: "MSG-2" }],
      storage: "memory"
    };
    const all = inbox.read(rows);
    ok("the inbox joins the tickets, messages and negotiation threads in one list, newest first, with their channel and status",
      all.ok === true && all.counts.total === 7 &&
      all.counts.tickets === 2 && all.counts.messages === 3 &&
      all.counts.negotiations === 2 &&
      all.statuses.join(",") === "open,answered,closed,unread,read,held" &&
      all.items.map(function (one) { return one.kind + ":" + one.id; }).join(",") ===
        "ticket:TCK-1,message:MSG-1,negotiation:NEG-1,message:MSG-2,message:MSG-3,ticket:TCK-2,negotiation:NEG-2" &&
      all.items.filter(function (one) { return one.id === "MSG-1"; })[0].status === "unread" &&
      all.items.filter(function (one) { return one.id === "MSG-1"; })[0].channel === "telegram" &&
      all.items.filter(function (one) { return one.id === "MSG-2"; })[0].channel === "email" &&
      all.items.filter(function (one) { return one.id === "MSG-3"; })[0].status === "held" &&
      all.items.filter(function (one) { return one.id === "NEG-1"; })[0].channel === "whatsapp" &&
      all.items.filter(function (one) { return one.id === "NEG-1"; })[0].title === "آخرین پیام مذاکره" &&
      all.items.filter(function (one) { return one.id === "TCK-1"; })[0].channel === "internal" &&
      all.items.filter(function (one) { return one.id === "NEG-2"; })[0].channel === "internal",
      JSON.stringify(all.items.map(function (one) {
        return one.kind + ":" + one.id + ":" + one.channel + ":" + one.status;
      })).slice(0, 300));

    where = "inbox filters";
    const ask = function (extra) { return inbox.read(Object.assign({}, rows, extra || {})); };
    const byTelegram = ask({ channel: "telegram" });
    const byEmail = ask({ channel: "email" });
    const byInternal = ask({ channel: "internal" });
    const byOpen = ask({ status: "open" });
    const byClosed = ask({ status: "closed" });
    const byHeld = ask({ status: "held" });
    const byUnread = ask({ status: "unread" });
    const byBoth = ask({ channel: "whatsapp", status: "open" });
    ok("the inbox filters by channel and by status, and the two together, on the server",
      byTelegram.ok === true && byTelegram.counts.total === 2 &&
      byTelegram.items.map(function (one) { return one.id; }).join(",") === "MSG-1,MSG-3" &&
      byEmail.ok === true && byEmail.counts.total === 1 &&
      byEmail.items[0].id === "MSG-2" &&
      byInternal.ok === true && byInternal.counts.total === 3 &&
      byInternal.counts.tickets === 2 && byInternal.counts.negotiations === 1 &&
      byOpen.ok === true && byOpen.items.map(function (one) { return one.id; }).join(",") ===
        "TCK-1,NEG-1" &&
      byClosed.ok === true && byClosed.items.map(function (one) { return one.id; }).join(",") ===
        "TCK-2,NEG-2" &&
      byHeld.ok === true && byHeld.counts.total === 1 && byHeld.items[0].id === "MSG-3" &&
      byUnread.ok === true && byUnread.counts.total === 1 && byUnread.items[0].id === "MSG-1" &&
      byBoth.ok === true && byBoth.counts.total === 1 && byBoth.items[0].id === "NEG-1" &&
      byTelegram.filters.channel === "telegram" && byTelegram.filters.status === "",
      JSON.stringify([byTelegram.counts, byInternal.counts, byOpen.counts]).slice(0, 240));

    where = "inbox refusals";
    const badChannel = ask({ channel: "fax" });
    const badStatus = ask({ status: "sleeping" });
    ok("an inbox channel or status outside the allowed lists is refused with 400",
      badChannel.ok === false && badChannel.status === 400 &&
      String(badChannel.error).indexOf("email, telegram, instagram") > 0 &&
      badStatus.ok === false && badStatus.status === 400 &&
      String(badStatus.error).indexOf("open, answered, closed") > 0,
      JSON.stringify([badChannel, badStatus]).slice(0, 240));
  } catch (err) {
    ok("the inbox and channel rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the case tools, the analytics and the status view of the representatives
   and the introductions: one environment for search, match, translate and
   contract on one caseId, the anonymous counts of views, inquiries, requests
   and markets, and the status of the network and its introductions (rows 195,
   196, 201 and 204) ---- */
(async function () {
  let where = "case tools";
  try {
    const casetools = require("../server/casetools.js");
    const analytics = require("../server/analytics.js");
    const repstatus = require("../server/repstatus.js");
    const rbacRules = require("../server/rbac.js");
    const owner = { id: "USR-OWNER", role: "owner" };
    const seller = { id: "USR-S1", role: "sales" };
    const other = { id: "USR-S2", role: "sales" };
    const cases = [
      { id: "REQ-1", code: "IRX-REQ-000001", product: "Pistachio kernels",
        qty: "20 tons", unit: "t", destCountry: "DE", incoterm: "CIF",
        currency: "USD", targetPrice: "5000", path: "export", status: "received",
        ownerId: "USR-S1", suppliers: [{ id: "SUP-1", status: "invited" }],
        offers: [{ id: "OFF-1", supplierId: "SUP-1", price: 42000, currency: "USD",
          at: 1000 }, { id: "OFF-2", supplierId: "SUP-1", price: 41000,
          currency: "USD", at: 2000 }] },
      { id: "REQ-2", code: "IRX-REQ-000002", product: "Saffron", qty: 5,
        destCountry: "AE", path: "export", status: "received", ownerId: "USR-S2",
        suppliers: [], offers: [] }
    ];
    const parties = [
      { id: "SUP-1", kind: "supplier", company: "Rafsanjan Pistachio Co",
        country: "IR", status: "verified", products: [{ name: "Pistachio kernels",
          status: "verified" }] },
      { id: "BUY-1", kind: "buyer", company: "Pistachio Buyer Co",
        country: "DE", status: "verified", products: [{ name: "Pistachio kernels",
          status: "registered" }] }
    ];
    const catalogue = ["saffron, negin grade 1", "akbari pistachios, roasted",
      "bitumen 60/70"];

    const noCase = casetools.open({ requests: cases }, seller);
    ok("the case tools refuse a call without its caseId",
      noCase.ok === false && noCase.status === 400 && noCase.error.indexOf("caseId") > 0);
    const unknown = casetools.open({ caseId: "REQ-9", requests: cases }, seller);
    ok("the case tools refuse an unknown case with 404",
      unknown.ok === false && unknown.status === 404);
    const otherCase = casetools.open({ caseId: "REQ-1", requests: cases }, other);
    ok("another account's case is refused with 403 and the scope right",
      otherCase.ok === false && otherCase.status === 403 &&
      otherCase.permission === "records:own");
    const opened = casetools.open({ caseId: "REQ-1", requests: cases }, seller);
    ok("the tools open on the account's own case with the four tools and the contract right",
      opened.ok === true && opened.caseId === "REQ-1" &&
      opened.tools.join(",") === "search,match,translate,contract" &&
      opened.scope === "own" && opened.may.contract === true &&
      opened.case.product === "Pistachio kernels");
    const openedAll = casetools.open({ caseId: "REQ-2", requests: cases }, owner);
    ok("a role that reads every row opens the tools on any case",
      openedAll.ok === true && openedAll.scope === "all");

    where = "search";
    const noWords = casetools.run({ caseId: "REQ-1", tool: "search", q: "a",
      requests: cases, parties: parties, catalogue: catalogue }, seller);
    ok("a search needs its words", noWords.ok === false && noWords.status === 400);
    const searched = casetools.run({ caseId: "REQ-1", tool: "search", requests: cases,
      parties: parties, catalogue: catalogue }, seller);
    ok("the search reads the registry and the catalogue for the case and names each hit with its score",
      searched.ok === true && searched.tool === "search" && searched.caseId === "REQ-1" &&
      searched.query === "Pistachio kernels" && searched.hits.length === 2 &&
      searched.hits[0].kind === "supplier" && searched.hits[0].supplierId === "SUP-1" &&
      searched.hits[0].score === 1 && searched.hits[1].kind === "product" &&
      searched.hits[1].name.indexOf("pistachios") > 0 && searched.hits[1].score === 0.5 &&
      searched.audit[0].action === "case.tool" && searched.audit[0].source === "tools" &&
      searched.audit[0].recordId === "REQ-1" && searched.audit[0].after.tool === "search");
    const badTool = casetools.run({ caseId: "REQ-1", tool: "call", requests: cases }, seller);
    ok("a tool outside the four is refused", badTool.ok === false && badTool.status === 400);

    where = "match";
    const matched = casetools.run({ caseId: "REQ-1", tool: "match", requests: cases,
      parties: parties }, seller);
    ok("the match tool ranks the candidates for the case with their reasons",
      matched.ok === true && matched.tool === "match" && matched.caseId === "REQ-1" &&
      matched.candidates.length === 1 && matched.candidates[0].supplierId === "SUP-1" &&
      matched.candidates[0].score >= 40 && matched.candidates[0].reasons.length >= 1 &&
      matched.note.indexOf("never a choice") > 0 &&
      matched.audit[0].after.tool === "match");

    where = "translate";
    const badLang = casetools.run({ caseId: "REQ-1", tool: "translate", text: "سلام",
      from: "de", requests: cases }, seller);
    ok("a translation outside fa and en is refused",
      badLang.ok === false && badLang.status === 400);
    const translated = casetools.run({ caseId: "REQ-1", tool: "translate",
      text: "سلام قرارداد قیمت", requests: cases }, seller);
    ok("the translate tool uses the free glossary and says how many terms it changed",
      translated.ok === true && translated.from === "fa" && translated.to === "en" &&
      translated.translated.indexOf("hello") >= 0 &&
      translated.translated.indexOf("contract") >= 0 &&
      translated.terms === 3 && translated.method === "glossary" &&
      translated.audit[0].after.tool === "translate");

    where = "contract";
    const notWriter = casetools.run({ caseId: "REQ-1", tool: "contract",
      requests: cases }, { id: "USR-S1", role: "supplier" });
    ok("a role that writes no document makes no draft contract",
      notWriter.ok === false && notWriter.status === 403 &&
      notWriter.permission === "doc:write");
    const noSupplier = casetools.run({ caseId: "REQ-2", tool: "contract",
      requests: cases }, other);
    ok("a case with no supplier takes no draft contract",
      noSupplier.ok === false && noSupplier.status === 400 &&
      noSupplier.error.indexOf("supplier") > 0);
    const prepared = casetools.run({ caseId: "REQ-1", tool: "contract",
      requests: cases }, seller);
    ok("the contract tool prepares one draft on the case with the single supplier and its latest offer as the default amount",
      prepared.ok === true && prepared.contract.requestId === "REQ-1" &&
      prepared.contract.supplierId === "SUP-1" &&
      prepared.contract.amount === 41000 && prepared.contract.currency === "USD" &&
      prepared.contract.title.indexOf("IRX-REQ-000001") > 0 &&
      prepared.contract.kind === "contract" &&
      prepared.audit[0].after.tool === "contract");
    /* The offers of the real document are one list of their own, each naming
       its case: the default amount is read from that list as well, and an
       offer of another case or another supplier is never taken. */
    const offerRows = [
      { id: "OFF-1", requestId: "REQ-1", supplierId: "SUP-1", price: 42000,
        currency: "USD", at: 1000 },
      { id: "OFF-2", requestId: "REQ-1", supplierId: "SUP-1", price: 41000,
        currency: "USD", at: 2000 },
      { id: "OFF-3", requestId: "REQ-2", supplierId: "SUP-1", price: 900,
        currency: "EUR", at: 3000 }
    ];
    const bareCase = [{ id: "REQ-1", code: "IRX-REQ-000001", product: "Pistachio kernels",
      qty: "20 tons", unit: "t", destCountry: "DE", incoterm: "CIF",
      currency: "USD", path: "export", status: "received", ownerId: "USR-S1",
      suppliers: [{ id: "SUP-1", status: "invited" }] }];
    const fromList = casetools.run({ caseId: "REQ-1", tool: "contract",
      requests: bareCase, offers: offerRows }, seller);
    ok("the contract tool reads the latest offer of the supplier on the case from the document's offers list",
      fromList.ok === true && fromList.contract.supplierId === "SUP-1" &&
      fromList.contract.amount === 41000 && fromList.contract.currency === "USD");
    const many = cases.concat([{ id: "REQ-3", code: "IRX-REQ-000003", product: "Dates",
      qty: 10, path: "export", status: "received", ownerId: "USR-S1",
      suppliers: [{ id: "SUP-1", status: "invited" }, { id: "SUP-2", status: "invited" }],
      offers: [] }]);
    const picks = casetools.run({ caseId: "REQ-3", tool: "contract", requests: many },
      seller);
    ok("a case with two suppliers asks for the supplierId rather than choosing",
      picks.ok === false && picks.status === 400 &&
      picks.error.indexOf("2 suppliers") > 0);

    where = "analytics";
    const listingRows = [
      { id: "LST-1", status: "published", product: "Pistachio kernels", country: "IR",
        category: "Nuts", path: "export", views: 7, inquiries: 2, ownerId: "USR-S1" },
      { id: "LST-2", status: "draft", product: "Pistachio kernels", country: "IR",
        category: "Nuts", path: "export", views: 9, inquiries: 4, ownerId: "USR-S1" },
      { id: "LST-3", status: "published", product: "Saffron", country: "IR",
        category: "Spices", path: "export", views: 3, inquiries: 1, ownerId: "USR-S2" }
    ];
    const requestRows = [
      { id: "REQ-1", product: "Pistachio kernels", qty: 20, destCountry: "DE",
        path: "export", ownerId: "USR-S1" },
      { id: "REQ-2", product: "Saffron", qty: 5, destCountry: "IR", path: "domestic",
        ownerId: "USR-S2" }
    ];
    const marketRows = [
      { id: "MKT-IR-export", country: "IR", path: "export", name: "Iran export",
        active: true, currency: "USD" },
      { id: "MKT-IR-import", country: "IR", path: "import", name: "Iran import",
        active: false, currency: "EUR" }
    ];
    const badPath = analytics.report({ listings: listingRows, requests: requestRows,
      markets: marketRows, path: "space" });
    ok("the analytics refuse a path outside the four trade paths",
      badPath.ok === false && badPath.status === 400);
    const allAn = analytics.report({ listings: listingRows, requests: requestRows,
      markets: marketRows });
    const rowOf = function (out, country, product, path) {
      return out.rows.filter(function (one) {
        return one.country === country && one.product === product && one.path === path;
      })[0] || null;
    };
    const pst = allAn.ok ? rowOf(allAn, "IR", "pistachio kernels", "export") : null;
    const saf = allAn.ok ? rowOf(allAn, "IR", "saffron", "export") : null;
    const deRow = allAn.ok ? rowOf(allAn, "DE", "pistachio kernels", "export") : null;
    const dom = allAn.ok ? rowOf(allAn, "IR", "saffron", "domestic") : null;
    const marketEx = allAn.ok ? allAn.markets.filter(function (one) {
      return one.country === "IR" && one.path === "export";
    })[0] || null : null;
    const marketIm = allAn.ok ? allAn.markets.filter(function (one) {
      return one.country === "IR" && one.path === "import";
    })[0] || null : null;
    ok("the analytics count only the published listings' views and inquiries and the cases by country, product and path",
      allAn.ok === true && allAn.anonymous === true &&
      allAn.total.listings === 2 && allAn.total.views === 10 && allAn.total.inquiries === 3 &&
      allAn.total.requests === 2 &&
      pst && pst.listings === 1 && pst.views === 7 && pst.inquiries === 2 &&
      pst.requests === 0 &&
      saf && saf.listings === 1 && saf.views === 3 && saf.inquiries === 1 &&
      saf.requests === 0 &&
      deRow && deRow.listings === 0 && deRow.views === 0 && deRow.inquiries === 0 &&
      deRow.requests === 1 &&
      dom && dom.requests === 1,
      JSON.stringify(allAn.total));
    ok("the market performance carries the registry's state and the counts that fall in each market",
      marketEx && marketEx.active === true && marketEx.currency === "USD" &&
      marketEx.listings === 2 && marketEx.views === 10 && marketEx.inquiries === 3 &&
      marketEx.requests === 0 &&
      marketIm && marketIm.active === false && marketIm.currency === "EUR" &&
      marketIm.listings === 0 && marketIm.views === 0 && marketIm.requests === 0);
    const anonText = JSON.stringify(allAn);
    ok("the analytics carry no buyer, supplier, owner, account or listing id",
      anonText.indexOf("LST-") === -1 && anonText.indexOf("USR-") === -1 &&
      anonText.indexOf("ownerId") === -1 && anonText.indexOf("buyerId") === -1 &&
      anonText.indexOf("supplierId") === -1 && anonText.indexOf("accountId") === -1 &&
      anonText.indexOf("listingId") === -1);
    const byPath = analytics.report({ listings: listingRows, requests: requestRows,
      markets: marketRows, path: "export" });
    ok("the analytics filter by the trade path narrows the rows and the markets",
      byPath.ok === true && byPath.rows.length === 3 &&
      byPath.rows.every(function (one) { return one.path === "export"; }) &&
      byPath.markets.length === 1 && byPath.markets[0].path === "export" &&
      byPath.filters.path === "export");
    const byCountry = analytics.report({ listings: listingRows, requests: requestRows,
      markets: marketRows, country: "ir", product: "Saffron" });
    ok("the analytics filter by country and product narrows the rows",
      byCountry.ok === true && byCountry.rows.length === 2 &&
      byCountry.rows[0].product === "saffron" && byCountry.rows[0].path === "export" &&
      byCountry.rows[0].views === 3 &&
      byCountry.rows[1].product === "saffron" && byCountry.rows[1].path === "domestic" &&
      byCountry.rows[1].requests === 1 &&
      byCountry.total.listings === 1 && byCountry.total.views === 3 &&
      byCountry.total.requests === 1 &&
      byCountry.markets.some(function (one) {
        return one.path === "export" && one.views === 3;
      }));

    where = "rep status";
    const repsRows = [
      { id: "REP-1", name: "Karim Haddad", country: "AE", region: "Gulf",
        status: "active", customers: 2, missions: 1,
        commission: { mode: "percent", value: 10, currency: "USD" }, updated: 100 },
      { id: "REP-2", name: "Sara Nouri", country: "TR", region: "Anatolia",
        status: "registered", customers: 0, missions: 0,
        commission: { mode: "fixed", value: 0, currency: "USD" }, updated: 50 }
    ];
    const approvals = [
      { dealId: "DEAL-1", eventId: "COL-1", currency: "USD", state: "payable",
        approvedAt: 5000, note: "first introduction",
        rewards: [{ repId: "REP-1", side: "buyer", partyId: "BUY-1", bp: 1500,
          minor: 3900, capped: false }] },
      { dealId: "DEAL-2", eventId: "COL-2", currency: "USD", state: "payable",
        approvedAt: 7000, note: "second introduction",
        rewards: [{ repId: "REP-1", side: "supplier", partyId: "SUP-1", bp: 1500,
          minor: 1400, capped: false },
        { repId: "REP-9", side: "buyer", partyId: "BUY-9", bp: 1500,
          minor: 100, capped: false }] }
    ];
    const statusAll = repstatus.report({ representatives: repsRows,
      approvals: approvals, full: true, repId: "" });
    ok("the status view counts the network by status and the approved introductions with their shares",
      statusAll.ok === true && statusAll.scope === "all" &&
      statusAll.network.total === 2 && statusAll.network.by.active === 1 &&
      statusAll.network.by.registered === 1 && statusAll.network.active === 1 &&
      statusAll.network.suspended === 0 &&
      statusAll.introductions.length === 2 &&
      statusAll.introductionsBy.total === 2 && statusAll.introductionsBy.payable === 2 &&
      statusAll.introductionsBy.buyer === 1 && statusAll.introductionsBy.supplier === 1 &&
      statusAll.introductionsBy.minor.USD === 5300 &&
      statusAll.introductions[0].dealId === "DEAL-2" &&
      statusAll.introductions[0].repId === "REP-1" &&
      statusAll.introductions[0].side === "supplier" &&
      statusAll.gaps.length === 1 && statusAll.gaps[0].repId === "REP-9",
      JSON.stringify(statusAll.network));
    const statusOwn = repstatus.report({ representatives: [repsRows[0]],
      approvals: approvals, full: false, repId: "REP-1" });
    ok("a representative reads its own record and its own introductions only",
      statusOwn.ok === true && statusOwn.scope === "own" &&
      statusOwn.network.total === 1 && statusOwn.representatives.length === 1 &&
      statusOwn.representatives[0].id === "REP-1" &&
      statusOwn.introductions.length === 2 &&
      statusOwn.introductions.every(function (one) { return one.repId === "REP-1"; }) &&
      statusOwn.gaps.length === 0 &&
      statusOwn.introductionsBy.minor.USD === 5300);

    where = "routes";
    const indexText = require("fs").readFileSync(
      require("path").join(__dirname, "..", "server", "index.js"), "utf8");
    const storeText = require("fs").readFileSync(
      require("path").join(__dirname, "..", "server", "store.js"), "utf8");
    const commandPage = require("fs").readFileSync(
      require("path").join(__dirname, "..", "irx-command.html"), "utf8");
    const portalPage = require("fs").readFileSync(
      require("path").join(__dirname, "..", "irx-portal.html"), "utf8");
    const repsPage = require("fs").readFileSync(
      require("path").join(__dirname, "..", "irx-reps.html"), "utf8");
    ok("the case tools, the analytics and the rep status are routes with their rights",
      rbacRules.permissionFor("GET", "/api/tools") === "state:read" &&
      rbacRules.permissionFor("POST", "/api/tools") === "records:write" &&
      rbacRules.permissionFor("GET", "/api/analytics") === "state:read" &&
      rbacRules.permissionFor("GET", "/api/rep-status") === "rep:read" &&
      indexText.indexOf('pathname === "/api/tools"') > 0 &&
      indexText.indexOf('pathname === "/api/analytics"') > 0 &&
      indexText.indexOf('pathname === "/api/rep-status"') > 0 &&
      storeText.indexOf("caseToolRun: guarded(caseToolRun)") > 0 &&
      storeText.indexOf("analyticsRead: analyticsRead") > 0 &&
      storeText.indexOf("repStatusRead: repStatusRead") > 0);
    ok("the command page joins the tools, the analytics and the rep status into its navigation and reads them from their routes",
      commandPage.indexOf("VIEWS.tools") > 0 && commandPage.indexOf("VIEWS.analytics") > 0 &&
      commandPage.indexOf("VIEWS.repStatus") > 0 &&
      commandPage.indexOf('"/api/tools"') > 0 &&
      commandPage.indexOf('"/api/analytics"') > 0 &&
      commandPage.indexOf('"/api/rep-status"') > 0 &&
      commandPage.indexOf('["tools", 0]') > 0 &&
      commandPage.indexOf('["analytics", 0]') > 0 &&
      commandPage.indexOf('["repStatus", 0]') > 0);
    ok("the portal shows the case tools on the case card and the reps page shows the status view",
      portalPage.indexOf('"/api/tools"') > 0 &&
      portalPage.indexOf("data-case-tool") > 0 &&
      portalPage.indexOf("wireCaseTools") > 0 &&
      repsPage.indexOf('"/api/rep-status"') > 0 &&
      repsPage.indexOf("renderStatus") > 0);
  } catch (err) {
    ok("the case tools and analytics rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the mobile-first layout, the collapsible navigation, the one dashboard
   and the unified management tools: the pages, the dictionary in both
   languages and the one table the hub reads (rows 209, 218, 219, 225, 226) ---- */
(function () {
  let where = "pages";
  try {
    const root = nodePath.join(__dirname, "..");
    const read = function (name) { return fs.readFileSync(nodePath.join(root, name), "utf8"); };
    const command = read("irx-command.html");
    const stub = read("irx.html");
    const board = read("irx-board.html");

    where = "one dashboard";
    ok("the old board and the old page are redirect stubs to the one command centre",
      stub.indexOf("url=irx-command.html") > 0 && stub.indexOf('href="irx-command.html"') > 0 &&
      board.indexOf("url=irx-command.html") > 0 && board.indexOf('href="irx-command.html"') > 0 &&
      board.length > 120);
    const roots = fs.readdirSync(root).filter(function (name) {
      return /\.html$/i.test(name) && name !== "irx-board.html" && name !== "irx.html";
    });
    const linkedOld = roots.filter(function (name) {
      const text = read(name);
      return text.indexOf("irx-board.html") >= 0 ||
        /(?:href|src)\s*=\s*["'][^"']*irx\.html["']/.test(text);
    });
    ok("no page links to the two retired dashboards", linkedOld.length === 0, linkedOld.join(", "));
    ok("the command page holds the one dashboard and the management tools hub",
      command.indexOf("VIEWS.dashboard = function ()") > 0 &&
      command.indexOf("VIEWS.mngTools = function ()") > 0);

    where = "two main panels";
    ok("the dashboard marks its two main panels",
      (command.match(/panel dash-main/g) || []).length === 2);
    ok("the phone arrangement hides the wide dashboard panels on any screen",
      command.indexOf('html[data-device="mobile"] .dash-wide') > 0 &&
      command.indexOf('html[data-device="mobile"] .dash-charts') > 0 &&
      command.indexOf('html[data-device="mobile"] .dash-comm') > 0 &&
      command.indexOf('html[data-device="mobile"] .dash-strip') > 0);

    where = "navigation";
    ok("the navigation sections open and close with their own state",
      command.indexOf("function closedGroup(key)") > 0 &&
      command.indexOf("function isPhoneLayout()") > 0 &&
      command.indexOf("aria-expanded=") > 0 &&
      command.indexOf("open[key] = closedGroup(key);") > 0);
    ok("the drawer closes on the page a link opens",
      command.indexOf('document.body.classList.remove("nav-open");') > 0 &&
      command.indexOf('window.addEventListener("hashchange", function () {') > 0);
    ok("the management tools sit in one group of the navigation",
      command.indexOf('["gManagement", [["mngTools", 0]]]') > 0 &&
      command.indexOf('group[0] !== "gManagement"') > 0);

    where = "dictionary";
    const start = command.indexOf("  var T = {");
    const end = command.indexOf("  function t(key) {", start);
    const dict = vm.runInNewContext(command.slice(start, end) + "\n;({ en: T.en, fa: T.fa });", {});
    const used = {};
    const pattern = /\bt\("([A-Za-z0-9_]+)"\)/g;
    let found = pattern.exec(command);
    while (found) { used[found[1]] = true; found = pattern.exec(command); }
    const navStart = command.indexOf("  var NAV = [");
    const navEnd = command.indexOf("  var ICON = {", navStart);
    const nav = vm.runInNewContext(command.slice(navStart, navEnd) + "\n;NAV;", {});
    const dynamic = {};
    (nav || []).forEach(function (group) {
      dynamic[group[0]] = true;
      group[1].forEach(function (item) { dynamic[item[0]] = true; });
    });
    const wanted = Object.keys(used).concat(Object.keys(dynamic)).filter(function (key, at, all) {
      return all.indexOf(key) === at;
    });
    const missingEn = wanted.filter(function (key) {
      return typeof dict.en[key] !== "string" || !dict.en[key].trim();
    });
    ok("every word the page asks for is in the English dictionary" +
      (missingEn.length ? ": " + missingEn.slice(0, 25).join(", ") : ""), missingEn.length === 0);
    const missingFa = wanted.filter(function (key) {
      return typeof dict.fa[key] !== "string" || !dict.fa[key].trim();
    });
    ok("every word the page asks for is in the Persian dictionary" +
      (missingFa.length ? ": " + missingFa.slice(0, 25).join(", ") : ""), missingFa.length === 0);
    const onlyEn = Object.keys(dict.en).filter(function (key) {
      return typeof dict.fa[key] !== "string" || !dict.fa[key].trim();
    });
    const onlyFa = Object.keys(dict.fa).filter(function (key) {
      return typeof dict.en[key] !== "string" || !dict.en[key].trim();
    });
    ok("both dictionaries carry the same words" +
      (onlyEn.length || onlyFa.length ? ": en only " + onlyEn.slice(0, 25).join(", ") +
        " | fa only " + onlyFa.slice(0, 25).join(", ") : ""), onlyEn.length === 0 && onlyFa.length === 0);

    where = "the other owner screens";
    ["irx-trade.html", "irx-cost.html", "irx-reps.html"].forEach(function (name) {
      const text = read(name);
      ok(name + " wraps its tables in a scroll box", text.indexOf("class='scroll'") > 0 &&
        text.indexOf(".scroll{overflow-x:auto") > 0);
    });
    ["irx-trade.html", "irx-cost.html", "irx-reps.html", "irx-accounts.html",
      "irx-db.html"].forEach(function (name) {
      const text = read(name);
      ok(name + " keeps its page inside the screen", text.indexOf("overflow-x:hidden") > 0);
    });
  } catch (err) {
    ok("the layout rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the representatives' registry, their dashboard, the ownership of an
   introduction and the list of many representatives: the record with its
   country, region and status; the dashboard that shows only the repId of the
   caller; the 403 of changing a deal by a representative; one introduction
   approved once and belonging to one representative; and the page and search
   over many representatives (rows 83, 91, 95, 96, 97, 110 and 111) ---- */
(async function () {
  let where = "list";
  try {
    const reps = require("../server/reps.js");
    const collections = require("../server/collections.js");
    const parties = require("../server/parties.js");
    reps.forget(); collections.forget(); parties.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const T0 = 1767225600000;
    const DAY = 24 * 60 * 60 * 1000;

    const r1 = await reps.create({ role: "owner", name: "Karim Haddad",
      email: "karim.reg@example.com", country: "AE", region: "Gulf",
      products: "Pistachios" }, "owner");
    const r2 = await reps.create({ role: "owner", name: "Laila Nasser",
      email: "laila.reg@example.com", country: "TR", region: "Anatolia" }, "owner");
    const r3 = await reps.create({ role: "owner", name: "Omid Rahimi",
      email: "omid.reg@example.com", country: "IR", region: "South Asia" }, "owner");
    const r1id = r1.representative.id;
    const r2id = r2.representative.id;
    const r3id = r3.representative.id;
    ok("a representative carries its country, region and status",
      r1.ok === true && r1.representative.country === "AE" &&
      r1.representative.region === "Gulf" && r1.representative.status === "registered");
    for (const step of ["under_review", "approved", "active"]) {
      await reps.move({ role: "owner", id: r1id, status: step }, "owner");
    }

    const byCountry = await reps.list(Object.assign({}, owner, { country: "TR" }));
    ok("the list narrows by country",
      byCountry.ok === true && byCountry.representatives.length === 1 &&
      byCountry.representatives[0].id === r2id && byCountry.total === 1 &&
      byCountry.filters.country === "TR", JSON.stringify(byCountry.filters));
    const byRegion = await reps.list(Object.assign({}, owner, { region: "gulf" }));
    ok("the list narrows by region",
      byRegion.ok === true && byRegion.representatives.length === 1 &&
      byRegion.representatives[0].id === r1id);
    const byStatus = await reps.list(Object.assign({}, owner, { status: "active" }));
    ok("the list narrows by status",
      byStatus.ok === true && byStatus.representatives.length === 1 &&
      byStatus.representatives[0].id === r1id && byStatus.representatives[0].active === true);
    const bySearch = await reps.list(Object.assign({}, owner, { q: "laila" }));
    ok("the list searches the name, the email and the region",
      bySearch.ok === true && bySearch.representatives.length === 1 &&
      bySearch.representatives[0].id === r2id);
    const bySearchRegion = await reps.list(Object.assign({}, owner, { q: "anatolia" }));
    ok("the search reads the region as well",
      bySearchRegion.ok === true && bySearchRegion.representatives.some(function (one) {
        return one.id === r2id;
      }));
    ok("a country that is not two letters is refused",
      (await reps.list(Object.assign({}, owner, { country: "UAE" }))).status === 400 &&
      (await reps.list(Object.assign({}, owner, { country: "UAE" }))).ok === false);
    ok("a status outside the road is refused",
      (await reps.list(Object.assign({}, owner, { status: "sleeping" }))).status === 400);

    where = "paging";
    for (let i = 1; i <= 25; i += 1) {
      await reps.create({ role: "owner", name: "Bulk Rep " + i,
        email: "bulk.reg." + i + "@example.com", country: "IR", region: "Bulk " + i }, "owner");
    }
    const firstPage = await reps.list(owner);
    ok("the list is one page with its own size, its total and its page count",
      firstPage.ok === true && firstPage.representatives.length === reps.PAGE_SIZE &&
      firstPage.total === 28 && firstPage.page === 1 && firstPage.pages === 2 &&
      firstPage.limit === reps.PAGE_SIZE &&
      firstPage.representatives.length === 20,
      JSON.stringify([firstPage.representatives.length, firstPage.total,
        firstPage.page, firstPage.pages]).slice(0, 160));
    const secondPage = await reps.list(Object.assign({}, owner, { page: "2" }));
    ok("the second page holds the rest and nothing is counted twice",
      secondPage.ok === true && secondPage.representatives.length === 8 &&
      secondPage.page === 2 && secondPage.total === 28 &&
      secondPage.representatives.every(function (one) {
        return firstPage.representatives.every(function (two) { return two.id !== one.id; });
      }));
    const past = await reps.list(Object.assign({}, owner, { page: "9" }));
    ok("a page past the end is empty and the total still says 28",
      past.ok === true && past.representatives.length === 0 && past.total === 28 &&
      past.page === 9 && past.pages === 2);
    const big = await reps.list(Object.assign({}, owner, { limit: "1000" }));
    ok("a page carries at most the ceiling, and the search narrows the pages",
      big.ok === true && big.limit === reps.PAGE_MAX && big.representatives.length === 28 &&
      (await reps.list(Object.assign({}, owner, { q: "bulk rep" }))).total === 25 &&
      (await reps.list(Object.assign({}, owner, { country: "IR", q: "bulk rep", page: "2" })))
        .representatives.length === 5);
    const ownList = await reps.list({ role: "sales", id: "USR-R1", repId: r1id, country: "TR" });
    ok("a filter of a representative never widens its own record to another one",
      ownList.ok === true && ownList.representatives.length === 0 && ownList.total === 0);
    const ownList2 = await reps.list({ role: "sales", id: "USR-R1", repId: r1id, country: "AE" });
    ok("its own record answers its own filter",
      ownList2.ok === true && ownList2.representatives.length === 1 &&
      ownList2.representatives[0].id === r1id);

    where = "dashboard";
    ok("a supplier is not given the dashboard",
      (await reps.dashboard({ who: { role: "supplier", id: "USR-SUP" } })).permission === "rep:read");
    ok("an account not linked to a representative has no dashboard",
      (await reps.dashboard({ who: { role: "sales", id: "USR-NONE" } })).permission === "records:own");
    ok("the owner names the representative of the dashboard",
      (await reps.dashboard({ who: owner })).status === 400 &&
      (await reps.dashboard({ who: owner, repId: "REP-NOPE" })).status === 404);

    const givenCustomer = await reps.assign({ role: "owner", id: r1id, kind: "customer",
      recordId: "BUY-000001", title: "Nordhandel" }, "owner");
    const givenMission = await reps.assign({ role: "owner", id: r1id, kind: "mission",
      recordId: "MS-000001", title: "Visit Hamburg" }, "owner");
    const buyerRows = [
      { id: "BUY-000001", company: "Nordhandel GmbH", stage: "negotiation",
        verified: true, value: 148000 },
      { id: "BUY-000002", company: "Gulf Foods", stage: "quoted", verified: true, value: 56000 }];
    const requestRows = [
      { id: "REQ-A", code: "IRX-REQ-A", product: "Pistachios", qty: 20, unit: "t",
        status: "received", path: "export", destCountry: "DE", buyerId: "BUY-000001" },
      { id: "REQ-B", code: "IRX-REQ-B", product: "Saffron", qty: 5, unit: "kg",
        status: "received", path: "export", destCountry: "AE", buyerId: "BUY-000002" }];
    const approvalRows = [
      { dealId: "DEAL-D1", eventId: "COL-D1", currency: "USD", state: "payable",
        rewards: [{ repId: r1id, side: "buyer", minor: 3900 }],
        attributions: [{ repId: r1id, side: "buyer", approvedAt: T0, partyId: "BUY-P1" }] },
      { dealId: "DEAL-D2", eventId: "COL-D2", currency: "USD", state: "payable",
        rewards: [{ repId: r2id, side: "buyer", minor: 700 }],
        attributions: [{ repId: r2id, side: "buyer", approvedAt: T0 + DAY, partyId: "BUY-P2" }] }];
    const ownDash = await reps.dashboard({ who: { role: "sales", id: "USR-R1", repId: r1id },
      buyers: buyerRows, requests: requestRows, approvals: approvalRows });
    ok("the dashboard of a representative carries its record, customers, missions, opportunities and introductions",
      givenCustomer.ok === true && givenMission.ok === true && ownDash.ok === true &&
      ownDash.scope === "own" && ownDash.repId === r1id &&
      ownDash.record && ownDash.record.id === r1id &&
      ownDash.customers.length === 1 && ownDash.customers[0].id === "BUY-000001" &&
      ownDash.customers[0].stage === "negotiation" && ownDash.customers[0].verified === true &&
      ownDash.missions.length === 1 && ownDash.missions[0].id === "MS-000001" &&
      ownDash.opportunities.length === 1 && ownDash.opportunities[0].id === "REQ-A" &&
      ownDash.introductions.length === 1 && ownDash.introductions[0].dealId === "DEAL-D1" &&
      ownDash.introductions[0].minor === 3900 && ownDash.introductions[0].partyId === "BUY-P1" &&
      ownDash.counts.customers === 1 && ownDash.counts.introductions === 1,
      JSON.stringify([ownDash.counts, ownDash.opportunities && ownDash.opportunities.length]).slice(0, 200));
    ok("another representative is nowhere in its dashboard",
      JSON.stringify(ownDash).indexOf(r2id) === -1 &&
      JSON.stringify(ownDash).indexOf("BUY-000002") === -1 &&
      JSON.stringify(ownDash).indexOf("DEAL-D2") === -1);
    const otherDash = await reps.dashboard({ who: { role: "sales", id: "USR-R1", repId: r1id },
      repId: r2id, buyers: buyerRows, requests: requestRows, approvals: approvalRows });
    ok("a representative asking for another repId is refused with 403 and the own scope right",
      otherDash.ok === false && otherDash.status === 403 &&
      otherDash.permission === "records:own");
    const ownerDash = await reps.dashboard({ who: owner, repId: r2id, buyers: buyerRows,
      requests: requestRows, approvals: approvalRows });
    ok("a role that reads every row reads the dashboard of the representative it names",
      ownerDash.ok === true && ownerDash.scope === "all" && ownerDash.repId === r2id &&
      ownerDash.record.id === r2id && ownerDash.introductions.length === 1 &&
      ownerDash.introductions[0].dealId === "DEAL-D2");
    const missingOwn = await reps.dashboard({ who: { role: "sales", id: "USR-X",
      repId: "REP-NOPE" } });
    ok("an account whose representative is not in the network reads an empty dashboard",
      missingOwn.ok === true && missingOwn.record === null && missingOwn.customers.length === 0);

    where = "deal boundary";
    const scope = require("../server/scope.js");
    const repAccount = { role: "sales", id: "USR-R1", repId: r1id };
    const knownRep = Object.assign({}, repAccount, { rep: true });
    const dealDoc = { requests: [{ id: "REQ-A", ownerId: "USR-R1" }],
      deals: [{ id: "DEAL-D1", ownerId: "USR-R1" }] };
    ok("a representative changes no deal: create, advance, lost, delete and back are refused with 403",
      ["deal-create", "deal-advance", "deal-lost", "deal-delete", "deal-back"].every(function (type) {
        const checked = scope.checkChange(knownRep, { type: type, caseId: "REQ-A",
          id: "DEAL-D1" }, dealDoc);
        return checked.ok === false && checked.permission === "records:own" &&
          String(checked.error).indexOf("representative") >= 0;
      }));
    ok("the owner and the manager still change the deal",
      scope.checkChange(owner, { type: "deal-advance", id: "DEAL-D1" }, dealDoc).ok === true &&
      scope.checkChange({ role: "manager", id: "USR-M" }, { type: "deal-advance",
        id: "DEAL-D1" }, dealDoc).ok === true);
    ok("a sales account that is no representative keeps its own case's deal",
      scope.checkChange({ role: "sales", id: "USR-R1" }, { type: "deal-create",
        caseId: "REQ-A" }, dealDoc).ok === true &&
      scope.checkChange(Object.assign({}, repAccount, { rep: false }), { type: "deal-create",
        caseId: "REQ-A" }, dealDoc).ok === true);

    where = "suspended";
    await reps.move({ role: "owner", id: r1id, status: "suspended",
      reason: "the agreement is paused" }, "owner");
    const heldDash = await reps.dashboard({ who: repAccount, buyers: buyerRows,
      requests: requestRows, approvals: approvalRows });
    ok("a suspended representative reads nothing of the network: its dashboard is withheld",
      heldDash.ok === true && (heldDash.withheld || []).length === 1 &&
      heldDash.record === null && heldDash.customers.length === 0 &&
      heldDash.introductions.length === 0 &&
      String(heldDash.withheld[0].why).indexOf("suspended") >= 0);
    const ownerStill = await reps.dashboard({ who: owner, repId: r1id });
    ok("the owner still reads the record of a suspended representative",
      ownerStill.ok === true && ownerStill.record && ownerStill.record.id === r1id &&
      ownerStill.record.status === "suspended");

    where = "introduction";
    const finance = { role: "finance", id: "USR-FIN" };
    const makeIncome = async function (dealId, eventId, amount) {
      await collections.due({ dealId: dealId, currency: "USD", due: amount, who: finance });
      await collections.event({ dealId: dealId, id: eventId, amount: amount, ref: "R-" + eventId,
        who: finance, at: T0 + 2 * DAY });
    };
    const attribution = { repId: r2id, side: "buyer", approvedAt: T0, evidenced: true };
    await makeIncome("DEAL-U1", "U1", 2500);
    const introOk = await collections.approveReward({ dealId: "DEAL-U1", eventId: "U1",
      attributions: [attribution], who: owner });
    ok("the first introduction of a representative on one deal is approved once",
      introOk.ok === true && introOk.approval.rewards[0].minor === 375);
    await makeIncome("DEAL-U1", "U2", 1000);
    const introTwin = await collections.approveReward({ dealId: "DEAL-U1", eventId: "U2",
      attributions: [attribution], who: owner });
    ok("the same representative's introduction on the same deal and side twice is a duplicate (409)",
      introTwin.ok === false && introTwin.duplicate === true && introTwin.status === 409 &&
      String(introTwin.error).indexOf("already approved") >= 0, introTwin.error);
    const sameIncome = await collections.approveReward({ dealId: "DEAL-U1", eventId: "U1",
      attributions: [attribution], who: owner });
    ok("the same collected income is approved once",
      sameIncome.ok === false && sameIncome.duplicate === true && sameIncome.status === 409);
    await makeIncome("DEAL-U2", "U3", 2000);
    const introOtherDeal = await collections.approveReward({ dealId: "DEAL-U2", eventId: "U3",
      attributions: [attribution], who: owner });
    ok("the same representative on another deal is its own introduction",
      introOtherDeal.ok === true && introOtherDeal.approval.dealId === "DEAL-U2");
    await makeIncome("DEAL-U3", "U4", 2000);
    const introOtherRep = await collections.approveReward({ dealId: "DEAL-U3", eventId: "U4",
      attributions: [{ repId: r3id, side: "buyer", approvedAt: T0, evidenced: true }],
      who: owner });
    ok("another representative's buyer introduction on another deal is its own",
      introOtherRep.ok === true);

    const company = await parties.create({ role: "owner", kind: "supplier",
      company: "Gulf Introductions Co", country: "AE" }, "owner");
    const companyId = company.party.id;
    await makeIncome("DEAL-U4", "U5", 1500);
    const ownedIntro = await collections.approveReward({ dealId: "DEAL-U4", eventId: "U5",
      attributions: [{ repId: r2id, side: "supplier", approvedAt: T0, evidenced: true,
        partyId: companyId }], who: owner });
    ok("a company on one side is introduced by one representative",
      ownedIntro.ok === true && ownedIntro.approval.attributions[0].partyId === companyId);
    await makeIncome("DEAL-U5", "U6", 1500);
    const stolenIntro = await collections.approveReward({ dealId: "DEAL-U5", eventId: "U6",
      attributions: [{ repId: r3id, side: "supplier", approvedAt: T0, evidenced: true,
        partyId: companyId }], who: owner });
    ok("another representative claiming the same company on the same side is an ownership conflict (409)",
      stolenIntro.ok === false && stolenIntro.duplicate === true &&
      stolenIntro.ownership === true && stolenIntro.status === 409 &&
      String(stolenIntro.error).indexOf("another representative") >= 0);
    const sameIntroAgain = await collections.approveReward({ dealId: "DEAL-U6", eventId: "U7",
      attributions: [{ repId: r2id, side: "supplier", approvedAt: T0, evidenced: true,
        partyId: companyId }], who: owner });
    ok("the same representative claiming the same company again is a duplicate (409)",
      sameIntroAgain.ok === false && sameIntroAgain.duplicate === true &&
      sameIntroAgain.status === 409 && String(sameIntroAgain.error).indexOf("already introduced") >= 0);

    where = "concurrency";
    await makeIncome("DEAL-U7", "U8", 3000);
    const pair = await Promise.all([
      collections.approveReward({ dealId: "DEAL-U7", eventId: "U8",
        attributions: [{ repId: r3id, side: "supplier", approvedAt: T0, evidenced: true }],
        who: owner }),
      collections.approveReward({ dealId: "DEAL-U7", eventId: "U8",
        attributions: [{ repId: r3id, side: "supplier", approvedAt: T0, evidenced: true }],
        who: owner })]);
    const won = pair.filter(function (one) { return one.ok === true; });
    const lost = pair.filter(function (one) { return one.ok !== true; });
    ok("two approvals of the same income at the same moment: one wins and the other is a conflict",
      won.length === 1 && lost.length === 1 && lost[0].duplicate === true &&
      lost[0].status === 409, JSON.stringify(pair.map(function (one) {
        return [one.ok, one.duplicate, one.error && String(one.error).slice(0, 60)];
      })).slice(0, 200));
    ok("after the pair one approval is kept, and the claims are released",
      (await collections.approvalsOf("DEAL-U7")).length === 1 &&
      (await collections.approveReward({ dealId: "DEAL-U7", eventId: "U8",
        attributions: [{ repId: r3id, side: "supplier", approvedAt: T0, evidenced: true }],
        who: owner })).duplicate === true);

    where = "routes";
    const rbacRules = require("../server/rbac.js");
    const indexText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "index.js"), "utf8");
    const storeText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8");
    const scopeText = fs.readFileSync(nodePath.join(__dirname, "..", "server", "scope.js"), "utf8");
    const repsPage = fs.readFileSync(nodePath.join(__dirname, "..", "irx-reps.html"), "utf8");
    ok("the dashboard of a representative is a route with its right, and its page reads it",
      rbacRules.permissionFor("GET", "/api/rep-dashboard") === "rep:read" &&
      indexText.indexOf('pathname === "/api/rep-dashboard"') > 0 &&
      storeText.indexOf("repDashboardRead: repDashboardRead") > 0 &&
      storeText.indexOf("repAll: repAll") > 0 &&
      scopeText.indexOf("it does not change the deal") > 0 &&
      repsPage.indexOf('"/api/rep-dashboard"') > 0 &&
      repsPage.indexOf('id="myDash"') > 0 &&
      repsPage.indexOf("renderDash") > 0 &&
      repsPage.indexOf('id="repFilterCountry"') > 0 &&
      repsPage.indexOf('id="repFilterRegion"') > 0 &&
      repsPage.indexOf('id="repFilterStatus"') > 0 &&
      repsPage.indexOf('id="repFilterQ"') > 0 &&
      repsPage.indexOf("repPagePrev") > 0 && repsPage.indexOf("repPageNext") > 0);

    reps.forget(); collections.forget(); parties.forget();
  } catch (err) {
    ok("the representative registry rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the marketing of a representative: the campaign at its own cost, the
   local market invitation and the public alias-only view (rows 144, 242, 243) ---- */
(function () {
  try {
    const readFs = require("fs");
    const nodePath = require("path");
    const marketing = require("../server/repmarketing.js");
    ok("the marketing channels are one list of five, and the alias is the only public name",
      marketing.CHANNELS.join(",") === "event,referral,print,social,other");
    const sample = { id: "RMI-1", repId: "REP-1", campaignId: "CMP-1",
      alias: "Local Partner A", country: "TR", region: "Anatolia", product: "Pistachios",
      company: "Anadolu Local Co", contact: "Local Buyer", email: "local.buyer@example.com",
      phone: "+90 555 000 1234", note: "private note", status: "invited", at: 1000 };
    const shown = marketing.publicView(sample);
    const shownText = JSON.stringify(shown);
    ok("the public view of an invitation names the alias and the market only: no company, contact, email, phone, repId or campaign",
      shown.alias === "Local Partner A" && shown.country === "TR" &&
      shown.region === "Anatolia" && shown.product === "Pistachios" &&
      shown.status === "invited" && shown.at === 1000 &&
      shownText.indexOf("Anadolu Local Co") === -1 &&
      shownText.indexOf("Local Buyer") === -1 &&
      shownText.indexOf("local.buyer@example.com") === -1 &&
      shownText.indexOf("+90 555 000 1234") === -1 &&
      shownText.indexOf("REP-1") === -1 && shownText.indexOf("CMP-1") === -1 &&
      shownText.indexOf("private note") === -1 &&
      Object.keys(shown).sort().join(",") === "alias,at,country,id,product,region,status");
    const words = marketing.messageFor(sample);
    ok("the invitation words carry the alias and the market, never the private contact",
      words.indexOf("Local Partner A") >= 0 && words.indexOf("TR") >= 0 &&
      words.indexOf("Pistachios") >= 0 &&
      words.indexOf("local.buyer@example.com") === -1 &&
      words.indexOf("+90 555 000 1234") === -1 &&
      words.indexOf("Anadolu Local Co") === -1);
    const indexText = readFs.readFileSync(nodePath.join(__dirname, "..", "server", "index.js"), "utf8");
    const storeText = readFs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8");
    const repsPage = readFs.readFileSync(nodePath.join(__dirname, "..", "irx-reps.html"), "utf8");
    const rules = require("../server/rbac.js");
    ok("the marketing of a representative is a route with its right, a public alias-only route, and its page",
      rules.permissionFor("GET", "/api/rep-marketing") === "rep:read" &&
      rules.permissionFor("POST", "/api/rep-marketing") === "records:write" &&
      rules.permissionFor("GET", "/api/public/rep-invites") === "" &&
      indexText.indexOf('pathname === "/api/rep-marketing"') > 0 &&
      indexText.indexOf('pathname === "/api/public/rep-invites"') > 0 &&
      storeText.indexOf("repMarketingList: repMarketingList") > 0 &&
      storeText.indexOf("repMarketingCreate: guarded(repMarketingCreate)") > 0 &&
      storeText.indexOf("repMarketingPublic: repMarketingPublic") > 0 &&
      repsPage.indexOf('"/api/rep-marketing"') > 0 &&
      repsPage.indexOf('id="marketingBox"') > 0 &&
      repsPage.indexOf("renderMarketing") > 0 &&
      repsPage.indexOf('id="mkTitle"') > 0 && repsPage.indexOf('id="addCost"') > 0 &&
      repsPage.indexOf('id="createInvite"') > 0 &&
      repsPage.indexOf('id="mkInvAlias"') > 0);
  } catch (err) {
    ok("the representative marketing rules failed (" + err.message + ")", false);
  }
})();

(async function () {
  let where = "marketing create";
  try {
    const reps = require("../server/reps.js");
    const marketing = require("../server/repmarketing.js");
    reps.forget(); marketing.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const mkRep = async function (name, email, country, region) {
      const one = await reps.create({ role: "owner", name: name, email: email,
        country: country, region: region }, "owner");
      for (const step of ["under_review", "approved", "active"]) {
        await reps.move({ role: "owner", id: one.representative.id, status: step }, "owner");
      }
      return one.representative.id;
    };
    const repA = await mkRep("Marketing Rep A", "mkt.a@example.com", "TR", "Anatolia");
    const repB = await mkRep("Marketing Rep B", "mkt.b@example.com", "AE", "Gulf");
    const repS = await mkRep("Marketing Rep S", "mkt.s@example.com", "DE", "Europe");
    await reps.move({ role: "owner", id: repS, status: "suspended",
      reason: "paused" }, "owner");
    const salesA = { role: "sales", id: "USR-MA", repId: repA };
    const salesB = { role: "sales", id: "USR-MB", repId: repB };
    const salesS = { role: "sales", id: "USR-MS", repId: repS };
    const salesPlain = { role: "sales", id: "USR-MP" };
    const supplierWho = { role: "supplier", id: "USR-MSUP" };

    const noRep = await marketing.create({ role: "owner", title: "Owner no rep",
      channel: "referral", country: "TR" }, owner);
    const unknownRep = await marketing.create({ role: "owner", title: "Owner no rep",
      channel: "referral", country: "TR", repId: "REP-NOPE" }, owner);
    const pausedRep = await marketing.create({ role: "owner", title: "Owner paused rep",
      channel: "referral", country: "DE", repId: repS }, owner);
    const plainCreate = await marketing.create({ title: "Plain sales",
      channel: "referral", country: "TR", repId: repA }, salesPlain);
    const otherCreate = await marketing.create({ title: "Other rep",
      channel: "referral", country: "AE", repId: repB }, salesA);
    const supplierCreate = await marketing.create({ title: "Supplier",
      channel: "referral", country: "TR" }, supplierWho);
    const badChannel = await marketing.create({ title: "Bad channel",
      channel: "teleport", country: "TR" }, salesA);
    const badCountry = await marketing.create({ title: "Bad country",
      channel: "referral", country: "TUR" }, salesA);
    const created = await marketing.create({ title: "Anatolia local campaign",
      channel: "referral", country: "TR", region: "Anatolia", product: "Pistachios",
      note: "the representative's own campaign" }, salesA);
    const campaignId = String((created.campaign && created.campaign.id) || "");
    ok("a campaign of a representative is recorded for an active one only and by the right of the marketing",
      noRep.status === 400 && unknownRep.status === 404 && pausedRep.ok === false &&
      plainCreate.status === 403 && plainCreate.permission === "records:own" &&
      otherCreate.status === 403 && otherCreate.permission === "records:own" &&
      supplierCreate.status === 403 && supplierCreate.permission === "rep:read" &&
      badChannel.ok === false && badCountry.ok === false &&
      created.ok === true && campaignId.indexOf("CMP-") === 0 &&
      created.campaign.repId === repA && created.campaign.status === "active" &&
      created.campaign.borneBy === "representative" &&
      created.audit && created.audit[0].action === "marketing.create" &&
      created.audit[0].actor === "USR-MA" && created.audit[0].role === "sales",
      JSON.stringify([noRep.status, unknownRep.status, plainCreate.status,
        otherCreate.status, created.ok, created.error]).slice(0, 220));

    where = "marketing cost";
    const badAmount = await marketing.cost({ campaignId: campaignId, amount: "12.5",
      currency: "USD", day: "2026-12-23" }, salesA);
    const zeroAmount = await marketing.cost({ campaignId: campaignId, amount: 0,
      currency: "USD", day: "2026-12-23" }, salesA);
    const badMoney = await marketing.cost({ campaignId: campaignId, amount: 100,
      currency: "US", day: "2026-12-23" }, salesA);
    const badDay = await marketing.cost({ campaignId: campaignId, amount: 100,
      currency: "USD", day: "2026-02-30" }, salesA);
    const noCampaign = await marketing.cost({ amount: 100, currency: "USD",
      day: "2026-12-23" }, salesA);
    const foreignCost = await marketing.cost({ campaignId: campaignId, amount: 100,
      currency: "USD", day: "2026-12-23" }, salesB);
    const usdCost = await marketing.cost({ campaignId: campaignId, amount: 12500,
      currency: "USD", day: "2026-12-23", reference: "Local booth" }, salesA);
    const twinCost = await marketing.cost({ campaignId: campaignId, amount: 12500,
      currency: "USD", day: "2026-12-23", reference: "local booth" }, salesA);
    const eurCost = await marketing.cost({ campaignId: campaignId, amount: 3000,
      currency: "EUR", day: "2026-12-24", reference: "Print run" }, salesA);
    const totals = (eurCost.campaign && eurCost.campaign.totals) || [];
    ok("a cost is whole minor units in its own currency and day, twice is one cost, and two currencies are never added together",
      badAmount.ok === false && zeroAmount.ok === false && badMoney.ok === false &&
      badDay.ok === false && noCampaign.ok === false &&
      foreignCost.status === 403 && usdCost.ok === true &&
      usdCost.campaign.costCount === 1 &&
      twinCost.ok === false && twinCost.duplicate === true &&
      eurCost.ok === true && eurCost.campaign.costCount === 2 &&
      totals.length === 2 && totals[0].currency === "EUR" && totals[0].amount === 3000 &&
      totals[1].currency === "USD" && totals[1].amount === 12500 &&
      usdCost.audit && usdCost.audit[0].action === "marketing.cost" &&
      usdCost.audit[0].recordId === campaignId && usdCost.audit[0].actor === "USR-MA",
      JSON.stringify([badAmount.ok, foreignCost.status, usdCost.ok, twinCost.duplicate,
        totals]).slice(0, 240));

    where = "marketing invite";
    const noCompany = await marketing.invite({ country: "TR", email: "x@y.example" }, salesA);
    const badEmail = await marketing.invite({ country: "TR", company: "Anadolu Local Co",
      email: "not-an-email" }, salesA);
    const badMarket = await marketing.invite({ country: "TUR", company: "Anadolu Local Co" }, salesA);
    const otherMarket = await marketing.invite({ country: "AE", company: "Anadolu Local Co" }, salesA);
    const ownerOtherMarket = await marketing.invite({ repId: repA, country: "AE",
      company: "Anadolu Local Co" }, owner);
    const otherCampaign = await marketing.invite({ country: "AE", company: "Anadolu Local Co",
      campaignId: campaignId }, salesB);
    const noCampaignRow = await marketing.invite({ country: "TR", company: "Anadolu Local Co",
      campaignId: "CMP-NOPE" }, salesA);
    const invited = await marketing.invite({ campaignId: campaignId, country: "TR",
      region: "Anatolia", product: "Pistachios", company: "Anadolu Local Co",
      contact: "Local Buyer", email: "local.buyer@example.com", phone: "+90 555 000 1234",
      alias: "Local Pistachio Partner", note: "private note" }, salesA);
    const inviteId = String((invited.invitation && invited.invitation.id) || "");
    const privateText = JSON.stringify(invited.invitation || {});
    const publicText = JSON.stringify(invited.public || {});
    const inviteWords = String(invited.text || "");
    ok("a representative invites its own local market only, with the company private and the alias public",
      noCompany.ok === false && badEmail.ok === false && badMarket.ok === false &&
      otherMarket.status === 403 && otherMarket.permission === "records:own" &&
      ownerOtherMarket.ok === false &&
      otherCampaign.status === 403 && noCampaignRow.status === 404 &&
      invited.ok === true && inviteId.indexOf("RMI-") === 0 &&
      invited.invitation.repId === repA && invited.invitation.campaignId === campaignId &&
      invited.invitation.country === "TR" && invited.invitation.alias === "Local Pistachio Partner" &&
      privateText.indexOf("Anadolu Local Co") >= 0 &&
      privateText.indexOf("local.buyer@example.com") >= 0 &&
      publicText.indexOf("Local Pistachio Partner") >= 0 &&
      publicText.indexOf("Anadolu Local Co") === -1 &&
      publicText.indexOf("Local Buyer") === -1 &&
      publicText.indexOf("local.buyer@example.com") === -1 &&
      publicText.indexOf("+90 555 000 1234") === -1 &&
      publicText.indexOf(repA) === -1 && publicText.indexOf("Anatolia local campaign") === -1 &&
      inviteWords.indexOf("Local Pistachio Partner") >= 0 &&
      inviteWords.indexOf("local.buyer@example.com") === -1 &&
      invited.audit && invited.audit[0].action === "marketing.invite" &&
      invited.audit[0].actor === "USR-MA" && invited.audit[0].recordId === inviteId,
      JSON.stringify([invited.ok, invited.error, publicText]).slice(0, 260));
    const namedCompany = await marketing.invite({ country: "TR",
      company: "Anadolu Local Co", contact: "Local Buyer",
      email: "local.buyer@example.com", phone: "+90 555 000 1234",
      alias: "Anadolu Local Co local.buyer@example.com +90 555 000 1234" }, salesA);
    ok("an alias that carries a way to reach the company or its own name becomes a neutral local word",
      namedCompany.ok === true && namedCompany.invitation.alias === "Local company (TR)" &&
      JSON.stringify(namedCompany.public).indexOf("local.buyer@example.com") === -1 &&
      JSON.stringify(namedCompany.public).indexOf("Anadolu Local Co") === -1,
      JSON.stringify(namedCompany.invitation && namedCompany.invitation.alias));

    where = "marketing list";
    const ownerB = await marketing.create({ repId: repB, title: "Gulf local campaign",
      channel: "event", country: "AE", region: "Gulf", product: "Dates" }, owner);
    const gulfInvite = await marketing.invite({ country: "AE", company: "Gulf Local Co",
      contact: "Gulf Buyer", email: "gulf.local@example.com", phone: "+971 50 000 5678",
      alias: "Gulf Local Partner", product: "Dates" }, salesB);
    const ownList = await marketing.list({}, salesA);
    const ownOther = await marketing.list({ repId: repB }, salesA);
    const plainList = await marketing.list({}, salesPlain);
    const ownerList = await marketing.list({}, owner);
    const ownerA = await marketing.list({ repId: repA }, owner);
    const ownerAE = await marketing.list({ country: "AE" }, owner);
    const ownerBadChannel = await marketing.list({ channel: "teleport" }, owner);
    const ownerBadCountry = await marketing.list({ country: "UAE" }, owner);
    const pausedList = await marketing.list({}, salesS);
    const pausedCreate = await marketing.create({ title: "Paused rep campaign",
      channel: "referral", country: "DE" }, salesS);
    ok("each representative reads its own marketing only, the owner reads all with its filters, and a suspended one reads nothing",
      ownerB.ok === true && gulfInvite.ok === true &&
      ownList.ok === true && ownList.scope === "own" &&
      ownList.repId === repA && ownList.campaigns.length === 1 &&
      ownList.campaigns[0].id === campaignId &&
      ownList.invites.length === 2 &&
      JSON.stringify(ownList).indexOf("Gulf local campaign") === -1 &&
      JSON.stringify(ownList).indexOf(repB) === -1 &&
      ownOther.status === 403 && ownOther.permission === "records:own" &&
      plainList.status === 403 && plainList.permission === "records:own" &&
      ownerList.ok === true && ownerList.scope === "all" &&
      ownerList.campaigns.length === 2 && ownerList.invites.length === 3 &&
      ownerA.ok === true && ownerA.campaigns.length === 1 &&
      ownerA.campaigns[0].repId === repA &&
      ownerAE.ok === true && ownerAE.campaigns.length === 1 &&
      ownerAE.campaigns[0].repId === repB && ownerAE.invites.length === 1 &&
      ownerBadChannel.status === 400 && ownerBadCountry.status === 400 &&
      pausedList.ok === true && pausedList.campaigns.length === 0 &&
      (pausedList.withheld || []).length === 1 &&
      String(pausedList.withheld[0].why).indexOf("suspended") >= 0 &&
      pausedCreate.status === 403 && pausedCreate.permission === "records:own",
      JSON.stringify([ownList.ok, ownList.campaigns && ownList.campaigns.length,
        ownOther.status, ownerList.campaigns && ownerList.campaigns.length,
        pausedList.ok, pausedCreate.status]).slice(0, 240));

    where = "marketing public";
    const publicAll = await marketing.publicRead({});
    const publicListText = JSON.stringify(publicAll);
    const publicAE = await marketing.publicRead({ country: "ae" });
    const publicBad = await marketing.publicRead({ country: "UAE" });
    const publicProduct = await marketing.publicRead({ product: "pistachios" });
    ok("the public list of the local market invitations shows the alias and the market only, never a direct contact",
      publicAll.ok === true && publicAll.count === 3 && publicAll.items.length === 3 &&
      publicListText.indexOf("Local Pistachio Partner") >= 0 &&
      publicListText.indexOf("Gulf Local Partner") >= 0 &&
      publicListText.indexOf("local.buyer@example.com") === -1 &&
      publicListText.indexOf("+90 555 000 1234") === -1 &&
      publicListText.indexOf("gulf.local@example.com") === -1 &&
      publicListText.indexOf("+971 50 000 5678") === -1 &&
      publicListText.indexOf("Anadolu Local Co") === -1 &&
      publicListText.indexOf("Local Buyer") === -1 &&
      publicListText.indexOf(repA) === -1 && publicListText.indexOf(repB) === -1 &&
      publicListText.indexOf("Anatolia local campaign") === -1 &&
      publicAll.items.every(function (one) {
        return Object.keys(one).sort().join(",") === "alias,at,country,id,product,region,status";
      }) &&
      publicAE.ok === true && publicAE.count === 1 &&
      publicAE.items[0].alias === "Gulf Local Partner" && publicAE.items[0].country === "AE" &&
      publicBad.status === 400 &&
      publicProduct.ok === true && publicProduct.count === 1 &&
      JSON.stringify(publicProduct).indexOf("Local Pistachio Partner") >= 0,
      JSON.stringify([publicAll.ok, publicAll.count, publicAE.count, publicBad.status,
        publicProduct.count]).slice(0, 200));

    reps.forget(); marketing.forget();
  } catch (err) {
    ok("the representative marketing failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- the banners of the site: a banner with its placement, the day it starts
   and the day it ends and the owner who recorded it, shown on the home page and
   the freight and air service categories (rows 141, 142 and 240) ---- */
(function () {
  try {
    const banners = require("../server/banners.js");
    ok("the banner placements are the home page, the freight services and the air services",
      banners.PLACEMENTS.join(",") === "home,freight,air");
    const sample = { id: "BNR-1", title: "Gulf freight lanes", placement: "freight",
      starts: "2026-12-01", ends: "2026-12-31", owner: "USR-OWNER",
      ownerRole: "owner", status: "active", note: "private note", created: 1000 };
    const shown = banners.publicView(sample);
    const shownText = JSON.stringify(shown);
    ok("the public view of a banner names the title, the placement and the two days only: no owner, status or note",
      shown.id === "BNR-1" && shown.title === "Gulf freight lanes" &&
      shown.placement === "freight" && shown.starts === "2026-12-01" &&
      shown.ends === "2026-12-31" &&
      shownText.indexOf("USR-OWNER") === -1 &&
      shownText.indexOf("private note") === -1 &&
      shownText.indexOf("active") === -1 &&
      Object.keys(shown).sort().join(",") === "ends,id,placement,starts,title");
    const readFs = require("fs");
    const nodePath = require("path");
    const indexText = readFs.readFileSync(nodePath.join(__dirname, "..", "server", "index.js"), "utf8");
    const storeText = readFs.readFileSync(nodePath.join(__dirname, "..", "server", "store.js"), "utf8");
    const commandPage = readFs.readFileSync(nodePath.join(__dirname, "..", "irx-command.html"), "utf8");
    const homePage = readFs.readFileSync(nodePath.join(__dirname, "..", "index.html"), "utf8");
    const appText = readFs.readFileSync(nodePath.join(__dirname, "..", "app.js"), "utf8");
    const rules = require("../server/rbac.js");
    ok("the banners of the site are a route with its right, a public route, and the home page and the service categories show them",
      rules.permissionFor("GET", "/api/banners") === "state:read" &&
      rules.permissionFor("POST", "/api/banners") === "state:read" &&
      rules.permissionFor("GET", "/api/public/banners") === "" &&
      indexText.indexOf('pathname === "/api/banners"') > 0 &&
      indexText.indexOf('pathname === "/api/public/banners"') > 0 &&
      storeText.indexOf("bannerList: bannerList") > 0 &&
      storeText.indexOf("bannerCreate: guarded(bannerCreate)") > 0 &&
      storeText.indexOf("bannerRemove: guarded(bannerRemove)") > 0 &&
      storeText.indexOf("bannerPublicRead: bannerPublicRead") > 0 &&
      commandPage.indexOf('"/api/banners"') > 0 &&
      commandPage.indexOf("VIEWS.banners") > 0 &&
      commandPage.indexOf("data-room-act='bn-remove|") > 0 &&
      commandPage.indexOf("id='bannerForm'") > 0 &&
      homePage.indexOf('data-banner-placement="home"') > 0 &&
      homePage.indexOf('data-banner-placement="freight"') > 0 &&
      homePage.indexOf('data-banner-placement="air"') > 0 &&
      appText.indexOf("/api/public/banners?placement=") > 0);
  } catch (err) {
    ok("the banner rules failed (" + err.message + ")", false);
  }
})();

(async function () {
  let where = "banner create";
  try {
    const banners = require("../server/banners.js");
    banners.forget();
    const owner = { role: "owner", id: "USR-OWNER" };
    const sales = { role: "sales", id: "USR-BNR" };
    const anon = { role: "", id: "" };
    const badPlacement = await banners.create({ title: "A banner", placement: "roof",
      starts: "2026-12-01", ends: "2026-12-10" }, owner);
    const badTitle = await banners.create({ title: "ab", placement: "home",
      starts: "2026-12-01", ends: "2026-12-10" }, owner);
    const badStart = await banners.create({ title: "A banner", placement: "home",
      starts: "2026-02-30", ends: "2026-12-10" }, owner);
    const badEnd = await banners.create({ title: "A banner", placement: "home",
      starts: "2026-12-01", ends: "2026-12-32" }, owner);
    const badOrder = await banners.create({ title: "A banner", placement: "home",
      starts: "2026-12-10", ends: "2026-12-01" }, owner);
    const salesCreate = await banners.create({ title: "A banner", placement: "home",
      starts: "2026-12-01", ends: "2026-12-10" }, sales);
    const anonCreate = await banners.create({ title: "A banner", placement: "home",
      starts: "2026-12-01", ends: "2026-12-10" }, anon);
    const homeBanner = await banners.create({ title: "Home banner December", placement: "home",
      starts: "2026-12-01", ends: "2026-12-31", note: "inside note" }, owner);
    const homeId = String((homeBanner.banner && homeBanner.banner.id) || "");
    const freightBanner = await banners.create({ title: "Freight lanes banner",
      placement: "freight", starts: "2026-12-10", ends: "2026-12-20" }, owner);
    const airBanner = await banners.create({ title: "Air cargo banner",
      placement: "air", starts: "2026-12-10", ends: "2026-12-20" }, owner);
    ok("a banner is recorded by the owner only, with a placement, two real days and an owner in the record",
      badPlacement.status === 400 && badTitle.status === 400 &&
      badStart.status === 400 && badEnd.status === 400 && badOrder.status === 400 &&
      salesCreate.status === 403 && salesCreate.permission === "state:read" &&
      anonCreate.status === 403 && homeBanner.ok === true &&
      homeId.indexOf("BNR-") === 0 &&
      homeBanner.banner.placement === "home" &&
      homeBanner.banner.owner === "USR-OWNER" &&
      homeBanner.banner.status === "active" &&
      homeBanner.banner.starts === "2026-12-01" &&
      homeBanner.banner.ends === "2026-12-31" &&
      homeBanner.audit && homeBanner.audit[0].action === "banner.create" &&
      homeBanner.audit[0].recordTable === "banners" &&
      homeBanner.audit[0].actor === "USR-OWNER" &&
      freightBanner.ok === true && airBanner.ok === true,
      JSON.stringify([badPlacement.status, salesCreate.status, homeBanner.ok,
        homeBanner.error]).slice(0, 200));

    where = "banner public";
    const before = await banners.publicRead({ placement: "home", day: "2026-11-30" });
    const firstDay = await banners.publicRead({ placement: "home", day: "2026-12-01" });
    const inside = await banners.publicRead({ placement: "home", day: "2026-12-15" });
    const lastDay = await banners.publicRead({ placement: "home", day: "2026-12-31" });
    const after = await banners.publicRead({ placement: "home", day: "2027-01-01" });
    const freightBefore = await banners.publicRead({ placement: "freight", day: "2026-12-09" });
    const freightIn = await banners.publicRead({ placement: "freight", day: "2026-12-15" });
    const airIn = await banners.publicRead({ placement: "air", day: "2026-12-15" });
    const badRead = await banners.publicRead({ placement: "roof", day: "2026-12-15" });
    const badDay = await banners.publicRead({ placement: "home", day: "2026-02-30" });
    const badNoPlacement = await banners.publicRead({});
    const publicText = JSON.stringify(inside);
    ok("the public read shows a banner only at its own placement and on the days its own window includes, and only its public words",
      before.ok === true && before.count === 0 &&
      firstDay.count === 1 && firstDay.items[0].id === homeId &&
      inside.count === 1 && inside.items[0].title === "Home banner December" &&
      lastDay.count === 1 && after.count === 0 &&
      freightBefore.count === 0 && freightIn.count === 1 &&
      freightIn.items[0].title === "Freight lanes banner" &&
      airIn.count === 1 && airIn.items[0].title === "Air cargo banner" &&
      inside.items.every(function (one) {
        return Object.keys(one).sort().join(",") === "ends,id,placement,starts,title";
      }) &&
      publicText.indexOf("USR-OWNER") === -1 && publicText.indexOf("inside note") === -1 &&
      inside.filters.placement === "home" && inside.filters.day === "2026-12-15" &&
      badRead.status === 400 && badDay.status === 400 && badNoPlacement.status === 400,
      JSON.stringify([inside.count, freightIn.count, airIn.count, badRead.status]).slice(0, 200));

    where = "banner list and remove";
    const anonList = await banners.list({}, anon);
    const salesList = await banners.list({}, sales);
    const ownerList = await banners.list({}, owner);
    const homeList = await banners.list({ placement: "home" }, owner);
    const badList = await banners.list({ placement: "roof" }, owner);
    const salesRemove = await banners.remove({ id: homeId }, sales);
    const unknownRemove = await banners.remove({ id: "BNR-NOPE" }, owner);
    const removed = await banners.remove({ id: homeId }, owner);
    const removedAgain = await banners.remove({ id: homeId }, owner);
    const afterRemove = await banners.publicRead({ placement: "home", day: "2026-12-15" });
    const removedList = await banners.list({}, owner);
    ok("every signed-in account reads the banners, only the owner takes one off, and a removed banner leaves the public list",
      anonList.status === 403 && salesList.ok === true && salesList.count === 3 &&
      ownerList.ok === true && ownerList.count === 3 &&
      ownerList.placements.join(",") === "home,freight,air" &&
      homeList.ok === true && homeList.count === 1 &&
      badList.status === 400 &&
      salesRemove.status === 403 && unknownRemove.status === 404 &&
      removed.ok === true && removed.id === homeId &&
      removed.audit && removed.audit[0].action === "banner.remove" &&
      removedAgain.status === 404 &&
      afterRemove.count === 0 && removedList.count === 2 &&
      removedList.banners.every(function (one) { return one.id !== homeId; }),
      JSON.stringify([salesList.count, ownerList.count, salesRemove.status,
        removed.status, removedAgain.status, afterRemove.count]).slice(0, 240));
    banners.forget();
  } catch (err) {
    ok("the banner rules failed at " + where + " (" + err.message + ")", false);
  }
})();

/* ---- round 84: the one staged-disclosure ladder and the one coverage of the
   bypass scan (rows 229 and 230). One table, read by every module: a field is
   released only at the level it carries, a case rises with the facts on it, and
   every public answer is the public rung of its own kind. ---- */
(function () {
  let stage = "the levels";
  try {
    const reveal = require("../server/reveal.js");
    const revealRequest = require("../server/request.js");
    const revealDisclosure = require("../server/disclosure.js");
    const revealShowcase = require("../server/showcase.js");
    const revealListings = require("../server/listings.js");
    const revealBanners = require("../server/banners.js");
    const revealProviders = require("../server/providers.js");
    const revealMarketing = require("../server/repmarketing.js");
    const revealRbac = require("../server/rbac.js");
    const revealFs = require("fs");
    const revealPath = require("path");
    const revealRead = function (name) {
      return revealFs.readFileSync(revealPath.join(__dirname, "..", name), "utf8");
    };

    stage = "the ladder";
    ok("the staged disclosure has four levels in one order, and the ladder only grows",
      reveal.LEVELS.join(",") === "public,alias,identity,contact" &&
      reveal.KINDS.every(function (kind) {
        return reveal.LEVELS.every(function (level, index) {
          if (index === 0) return true;
          const lower = reveal.fields(kind, reveal.LEVELS[index - 1]);
          const here = reveal.fields(kind, level);
          return lower.every(function (field) {
            return here.indexOf(field) !== -1;
          });
        });
      }),
      reveal.KINDS.map(function (kind) {
        return kind + ":" + reveal.LEVELS.map(function (level) {
          return reveal.fields(kind, level).length;
        }).join("/");
      }).join(" "));
    ok("every step of a case carries a level, and the road ends where the disclosure allow-list ends",
      revealRequest.STEPS.length === 17 &&
      revealRequest.STEPS.every(function (step) {
        return reveal.LEVELS.indexOf(reveal.STAGE_LEVEL[step]) !== -1;
      }) &&
      reveal.STAGE_LEVEL.received === "public" && reveal.STAGE_LEVEL.sourcing === "alias" &&
      reveal.STAGE_LEVEL.negotiating === "identity" && reveal.STAGE_LEVEL.contract === "contact" &&
      reveal.STAGE_LEVEL.closed === "contact");
    stage = "the allow-list";
    ok("a case's ladder ends exactly at the disclosure allow-list it had",
      revealDisclosure.KIND_FIELDS.request.slice().sort().join(",") ===
        ["budget", "code", "currency", "deliveryPlace", "deliveryWindow", "destCountry",
          "documents", "dueDate", "incoterm", "originCountry", "packing", "path", "payment",
          "paymentTerms", "port", "product", "qty", "quality", "status", "targetPrice",
          "unit"].join(",") &&
      reveal.needed("request", "budget") === "contact" &&
      reveal.needed("request", "paymentTerms") === "identity" &&
      reveal.needed("request", "quality") === "alias" &&
      reveal.needed("request", "product") === "public",
      revealDisclosure.KIND_FIELDS.request.slice().sort().join(","));
    ok("a company's ladder ends exactly at its allow-list, and its contact is not on it at any level",
      revealDisclosure.KIND_FIELDS.party.slice().sort().join(",") ===
        ["aliases", "category", "certificates", "city", "company", "country", "group",
          "levels", "officialName", "path", "products", "sector", "status", "subcategory",
          "website"].join(",") &&
      reveal.fields("party", "contact").indexOf("contact") === -1 &&
      reveal.fields("party", "contact").indexOf("email") === -1 &&
      reveal.fields("party", "contact").indexOf("phone") === -1 &&
      reveal.needed("party", "company") === "identity" &&
      reveal.needed("party", "country") === "alias");

    stage = "the case rises";
    ok("a case is read at the level of the step it reached and of the facts its own record proves",
      reveal.levelOf("request", { status: "received" }) === "public" &&
      reveal.levelOf("request", { status: "quotes" }) === "alias" &&
      reveal.levelOf("request", { status: "negotiating" }) === "identity" &&
      reveal.levelOf("request", { status: "contract" }) === "contact" &&
      reveal.levelOf("request", {}) === "public" &&
      reveal.levelOf("request", { status: "on_hold", step: 3 }) === "alias" &&
      reveal.levelOf("request", { status: "received",
        suppliers: [{ id: "SUP-1" }] }) === "alias" &&
      reveal.levelOf("request", { status: "received", suppliers: [{ id: "SUP-1" }],
        offers: [{ price: 10, status: "received" }] }) === "identity" &&
      reveal.levelOf("request", { status: "received", suppliers: [{ id: "SUP-1" }],
        offers: [{ price: 10, status: "chosen" }] }) === "contact" &&
      reveal.levelOf("party", { status: "verified" }) === "identity" &&
      reveal.levelOf("banner", {}) === "public");
    ok("a field of a later level is refused with the level it waits for, and the same field passes at that level",
      reveal.check("request", "public", ["product", "budget"]).ok === false &&
      reveal.check("request", "public", ["product", "budget"]).outside.join(",") === "budget" &&
      reveal.check("request", "public", ["product", "budget"]).error.indexOf("public") >= 0 &&
      reveal.check("request", "public", ["product", "budget"]).error.indexOf("contact") >= 0 &&
      reveal.check("request", "alias", ["product", "quality"]).ok === true &&
      reveal.check("request", "contact", ["product", "budget"]).ok === true &&
      reveal.check("party", "alias", ["company"]).ok === false &&
      reveal.check("party", "identity", ["company"]).ok === true &&
      reveal.check("request", "public", ["email"]).error.indexOf("any level") > 0 &&
      reveal.check("unknown", "public", ["x"]).status === 400 &&
      reveal.check("request", "nowhere", ["x"]).status === 400);
    ok("the allow-list projection keeps only the fields of the level and never a private word",
      (function () {
        const row = { id: "RMI-1", alias: "Gulf Partner", country: "AE", region: "Gulf",
          product: "Dates", status: "invited", at: 7, company: "Gulf Co",
          contact: "Gulf Person", email: "gulf@example.com", phone: "+971 50 000 0000",
          repId: "REP-1", campaignId: "CMP-1", note: "private" };
        const shown = reveal.project("invite", "public", row);
        return Object.keys(shown).sort().join(",") ===
          "alias,at,country,id,product,region,status" &&
          JSON.stringify(shown).indexOf("Gulf Co") === -1 &&
          JSON.stringify(shown).indexOf("gulf@example.com") === -1 &&
          JSON.stringify(shown).indexOf("CMP-1") === -1 &&
          JSON.stringify(shown).indexOf("private") === -1;
      })());

    stage = "the modules";
    ok("every module with a public face narrows to its own rung of the one table",
      revealShowcase.PUBLIC_FIELDS.every(function (field) {
        return reveal.fields("listing", "public").indexOf(field) !== -1;
      }) &&
      Object.keys(revealListings.publicView({ id: "LST-1", product: "Pistachio",
        country: "IR", category: "nuts", publicAlias: "Alias", path: "export",
        description: "good", moq: "1", unit: "t", specs: [], levels: [], status: "published",
        publishedAt: 1, views: 0, inquiries: 0 }, Date.now())).every(function (field) {
        return reveal.fields("listing", "public").indexOf(field) !== -1;
      }) &&
      Object.keys(revealBanners.publicView({ id: "BNR-1", title: "A banner",
        placement: "home", starts: "2026-12-01", ends: "2026-12-02", owner: "USR-1",
        role: "owner", note: "private", status: "active" })).sort().join(",") ===
        "ends,id,placement,starts,title" &&
      Object.keys(revealProviders.publicView({ id: "PRV-1", name: "A forwarder",
        country: "TR", kinds: ["forwarder"], rating: 4, licence: { validUntil: "2027-01-01" },
        details: {}, contact: { email: "x@example.com" } }, Date.now())).every(function (field) {
        return reveal.fields("provider", "public").indexOf(field) !== -1;
      }) &&
      Object.keys(revealMarketing.publicView({ id: "RMI-1", alias: "Alias", country: "TR",
        region: "Anatolia", product: "Dates", status: "invited", at: 1,
        company: "A company", contact: "A person", email: "a@example.com" }))
        .sort().join(",") === "alias,at,country,id,product,region,status");
    ok("the disclosure module takes its allow-list from the ladder and asks it before a field leaves",
      revealRead("server/disclosure.js").indexOf('reveal.fields("request", "contact")') > 0 &&
      revealRead("server/disclosure.js").indexOf("reveal.check(kind, level, picked.fields)") > 0 &&
      revealRead("server/disclosure.js").indexOf("reveal.levelOf(kind, subject)") > 0 &&
      revealRead("server/banners.js").indexOf('reveal.project("banner", "public", record)') > 0 &&
      revealRead("server/repmarketing.js").indexOf('reveal.project("invite", "public", record)') > 0);

    stage = "the written policy";
    const written = reveal.policy();
    ok("the written policy names the levels, the steps, the kinds, the rules and the coverage of the scan",
      written.ok === true && written.version === 1 &&
      written.levels.length === 4 && written.stages.length === 17 &&
      written.kinds.length === 6 && written.rules.length >= 6 &&
      written.levels[0].key === "public" && written.levels[3].key === "contact" &&
      written.levels.every(function (one) {
        return one.fa.length > 3 && one.en.length > 2 && one.allowsEn.length > 20;
      }) &&
      written.kinds.every(function (one) {
        return Boolean(one.fields && one.fields.public && one.adds && one.adds.contact) &&
          Boolean(one.noteFa) && Boolean(one.noteEn);
      }) &&
      written.bypass.families.join(",") ===
        "messages,negotiations,contracts,documents,disclosures");
    ok("the one scan covers the four families of row 230 and its queue holds what it held",
      written.bypass.parts.documents.indexOf("metadata") !== -1 &&
      written.bypass.parts.documents.indexOf("body") !== -1 &&
      written.bypass.parts.documents.indexOf("fileName") !== -1 &&
      written.bypass.parts.contracts.indexOf("text") !== -1 &&
      written.bypass.parts.messages.indexOf("text") !== -1 &&
      written.bypass.families.indexOf("negotiations") !== -1 &&
      written.bypass.hold.indexOf("qr") !== -1 && written.bypass.hold.indexOf("logo") !== -1 &&
      written.bypass.signs.indexOf("price") !== -1 &&
      written.bypass.hold.indexOf("price") === -1 &&
      written.bypass.limits.join(" ").indexOf("pixels") > 0 &&
      require("../server/evidence.js").KINDS.join(",") === written.bypass.families.join(","));

    stage = "the route";
    const revealIndex = revealRead("server/index.js");
    const revealStore = revealRead("server/store.js");
    const revealPage = revealRead("irx-command.html");
    ok("the policy is a route with its right, the store hands it the caller, and the page reads it",
      revealRbac.permissionFor("GET", "/api/disclosure-policy") === "state:read" &&
      revealRbac.allows("sales", "state:read") && revealRbac.allows("supplier", "state:read") &&
      revealIndex.indexOf('pathname === "/api/disclosure-policy"') > 0 &&
      revealIndex.indexOf("store.disclosurePolicyRead(") > 0 &&
      revealStore.indexOf("disclosurePolicyRead: disclosurePolicyRead") > 0 &&
      revealStore.indexOf("reveal.policy()") > 0 &&
      revealPage.indexOf("/api/disclosure-policy") > 0 &&
      revealPage.indexOf('roomLoadButton("rev-load"') > 0 &&
      revealPage.indexOf("revPanel") > 0 &&
      revealPage.indexOf("revBypass") > 0);
  } catch (err) {
    ok("the staged-disclosure rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 85: the internal discovery engine — a need or a company, and the
   records already here (rows 48, 49, 50, 51, 52 and 241) ---- */
(function () {
  let stage = "the need";
  try {
    const finder = require("../server/discovery.js");
    const finderFs = require("fs");
    const finderPath = require("path");
    const finderRead = function (name) {
      return finderFs.readFileSync(finderPath.join(__dirname, "..", name), "utf8");
    };
    const finderRbac = require("../server/rbac.js");
    const finderMatching = require("../server/matching.js");

    stage = "the kinds";
    ok("the discovery engine knows the four kinds of party and the side each trade path needs",
      finder.KINDS.join(",") === "buyer,supplier,provider,forwarder" &&
      finder.SIDE_OF.export === "buyer" && finder.SIDE_OF.import === "supplier" &&
      finder.SIDE_OF.domestic === "supplier" && finder.SIDE_OF.service === "provider" &&
      finder.KEEP === 30 && finder.GAPS === 5);
    const finderBadKind = finder.needOf({ kind: "broker" }, []);
    const finderBadPath = finder.needOf({ path: "space" }, []);
    const finderNoCase = finder.needOf({ caseId: "REQ-NONE" }, []);
    const finderCase = { id: "REQ-DISC-1", status: "received", product: "Pistachio kernels",
      qty: "20 tons", destCountry: "DE", path: "export", currency: "USD",
      incoterm: "FOB", targetPrice: "3200", category: "Nuts", activity: "Wholesale" };
    const finderFromCase = finder.needOf({ caseId: "REQ-DISC-1" }, [finderCase]);
    ok("a need refuses a kind or a path outside the lists and an unknown case, and a case hands it its own keys",
      finderBadKind.status === 400 && finderBadPath.status === 400 &&
      finderNoCase.status === 404 && finderFromCase.ok === true &&
      finderFromCase.need.kind === "" && finderFromCase.need.product === "pistachio kernels" &&
      finderFromCase.need.country === "DE" && finderFromCase.need.path === "export" &&
      finderFromCase.need.qty === "20 tons" && finderFromCase.need.caseId === "REQ-DISC-1" &&
      finderFromCase.caseRecord === finderCase,
      JSON.stringify([finderBadKind.status, finderBadPath.status, finderNoCase.status,
        finderFromCase.need && finderFromCase.need.product]));

    stage = "the market";
    const finderClosed = finder.marketOf([{ id: "MKT-IR-export", country: "ir", path: "export",
      active: false }], "IR", "export");
    const finderOpen = finder.marketOf([], "IR", "export");
    ok("a market the owner closed is closed, and no market record leaves it open",
      finderClosed.known === true && finderClosed.open === false &&
      finderClosed.id === "MKT-IR-export" &&
      finderOpen.known === false && finderOpen.open === true);

    stage = "the candidates";
    const finderParties = [
      { id: "SUP-A", kind: "supplier", company: "Anatolia Nuts", country: "IR",
        status: "verified", capacity: "500 tons", products: [
          { name: "Pistachio kernels", status: "verified" }] },
      { id: "SUP-B", kind: "supplier", company: "Gulf Seeds", country: "AE",
        status: "registered", products: [{ name: "Saffron", status: "verified" }] },
      { id: "SUP-C", kind: "supplier", company: "Suspended Co", country: "IR",
        status: "suspended", products: [{ name: "Pistachio kernels", status: "verified" }] },
      { id: "SUP-D", kind: "supplier", company: "Closed Market Co", country: "ZD",
        status: "verified", products: [{ name: "Pistachio kernels", status: "verified" }] },
      { id: "BUY-E", kind: "buyer", company: "Buyer Co", country: "IR", status: "verified",
        products: [{ name: "Pistachio kernels", status: "verified" }] }
    ];
    const finderContext = {
      parties: finderParties,
      requests: [
        { id: "REQ-1", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "IR", path: "import", category: "Nuts", activity: "Wholesale",
          updatedAt: 5000 },
        { id: "REQ-2", status: "closed", product: "Pistachio kernels", qty: "5 tons",
          destCountry: "AE", path: "import", updatedAt: 5000 },
        { id: "REQ-3", status: "received", product: "Pistachio kernels", qty: "10 tons",
          destCountry: "AE", path: "import", updatedAt: 5000,
          suppliers: [{ id: "SUP-B" }] },
        { id: "REQ-4", status: "received", product: "Saffron", qty: "2 tons",
          destCountry: "ZY", path: "export", updatedAt: 5000 }
      ],
      listings: [
        { id: "LST-1", status: "published", product: "Pistachio kernels", country: "IR",
          path: "export", updatedAt: 4000, moq: "1 ton" },
        { id: "LST-2", status: "draft", product: "Pistachio kernels", country: "IR",
          path: "export", updatedAt: 4000 }
      ],
      markets: [{ id: "MKT-ZY", country: "ZY", path: "export", active: true },
        { id: "MKT-ZD", country: "ZD", path: "import", active: false }],
      byCompany: { "SUP-A": [{ id: "LST-1", status: "published", product: "Pistachio kernels",
        country: "IR", path: "export" }] },
      now: 6000
    };
    const finderNeed = { kind: "supplier", country: "IR", category: "Nuts",
      activity: "Wholesale", product: "Pistachio kernels", path: "import", qty: "10 tons" };
    const finderFound = finder.candidates(finderNeed, finderContext);
    const finderA = finderFound.filter(function (one) { return one.partyId === "SUP-A"; })[0] || null;
    const finderB = finderFound.filter(function (one) { return one.partyId === "SUP-B"; })[0] || null;
    const finderNames = finderFound.map(function (one) { return one.partyId; });
    ok("the candidates are the kind asked for, never one suspended or in a closed market, with a score and its reasons",
      Boolean(finderA) && !finderB && finderNames.indexOf("SUP-C") === -1 &&
      finderNames.indexOf("SUP-D") === -1 && finderNames.indexOf("BUY-E") === -1 &&
      finderA.score === 80 && finderA.verifiedCompany === true &&
      finderA.reasons.join(" | ").indexOf("the company is in the country asked for (IR)") >= 0 &&
      finderA.reasons.join(" | ").indexOf("the company carries the product asked for") >= 0 &&
      finderA.reasons.join(" | ").indexOf("the company is verified") >= 0 &&
      finderA.reasons.join(" | ").indexOf("a product of the company is verified") >= 0 &&
      finderA.reasons.join(" | ").indexOf("published listing of this product") >= 0 &&
      finderA.reasons.join(" | ").indexOf("the capacity covers the quantity asked for") >= 0 &&
      finderA.reasons.join(" | ").indexOf("open case") >= 0 &&
      finderA.marketOpen === true && finderA.marketKnown === false &&
      finderA.listings.length === 1 && finderA.listings[0].id === "LST-1" &&
      finderA.products.join(",") === "pistachio kernels" &&
      Object.keys(finderA).sort().join(",") ===
        "activity,category,company,country,kind,listings,marketKnown,marketOpen," +
        "opens,partyId,products,reasons,score,status,verifiedCompany",
      JSON.stringify(finderFound).slice(0, 240));
    ok("a need of another kind returns no company of the kind asked for, and no answer names a contact",
      finder.candidates({ kind: "provider", country: "IR" }, finderContext).length === 0 &&
      JSON.stringify(finderFound).indexOf("contact") === -1 &&
      JSON.stringify(finderFound).indexOf("email") === -1);

    stage = "the opportunities";
    const finderBuyer = finderParties.filter(function (one) { return one.kind === "buyer"; })[0];
    const finderOpps = finder.opportunitiesFor(finderBuyer, finderContext);
    const finderOppCase = finderOpps.filter(function (one) { return one.id === "REQ-1"; })[0] || null;
    const finderOppListing = finderOpps.filter(function (one) { return one.id === "LST-1"; })[0] || null;
    ok("a company is shown the open records it could serve: a published listing and an open case, never a closed one or a draft",
      Boolean(finderOppCase) && finderOppCase.kind === "case" &&
      finderOppCase.reasons.join(" | ").indexOf("the goods are the ones this company carries") >= 0 &&
      Boolean(finderOppListing) && finderOppListing.kind === "listing" &&
      finderOpps.every(function (one) {
        return one.id !== "REQ-2" && one.id !== "LST-2";
      }),
      JSON.stringify(finderOpps).slice(0, 240));
    ok("a case that already carries the company is no opportunity to it",
      finder.opportunitiesFor(finderParties[1], finderContext)
        .every(function (one) { return one.id !== "REQ-3"; }) &&
      finder.opportunitiesFor(finderParties[1], finderContext)
        .some(function (one) { return one.id === "REQ-4"; }));
    ok("a company whose market the owner closed is no candidate for that market",
      finder.candidates({ kind: "supplier", country: "ZD",
        product: "Pistachio kernels", path: "import" }, finderContext)
        .every(function (one) { return one.partyId !== "SUP-D"; }));

    stage = "the gaps";
    const finderGaps = finder.gapsOf(finderContext);
    const finderGapZY = finderGaps.filter(function (one) {
      return one.country === "ZY" && one.path === "export";
    })[0] || null;
    const finderGapIR = finderGaps.filter(function (one) {
      return one.country === "IR" && one.path === "import";
    })[0] || null;
    ok("a market with demand and no verified company on the side the path needs is a gap; a country a case asks in with no market record is one too",
      Boolean(finderGapZY) && finderGapZY.known === true && finderGapZY.open === true &&
      finderGapZY.side === "buyer" && finderGapZY.demand.cases === 1 &&
      finderGapZY.demand.qty === 2 &&
      finderGapZY.missing.indexOf("buyer") >= 0 && finderGapZY.missing.indexOf("listing") >= 0 &&
      Boolean(finderGapIR) && finderGapIR.known === false && finderGapIR.side === "supplier" &&
      finderGapIR.demand.cases === 1 && finderGapIR.demand.qty === 20 &&
      finderGapIR.missing.indexOf("listing") >= 0 &&
      finderGapIR.missing.indexOf("supplier") === -1 &&
      finderGaps.every(function (one) {
        return one.reasons.join(" | ").indexOf("open case") >= 0;
      }) &&
      finder.gapsOf({ requests: [], markets: [], parties: [], listings: [] }).length === 0,
      JSON.stringify(finderGaps).slice(0, 240));

    stage = "the reading";
    const finderEmpty = finder.read({ kind: "supplier", country: "IR",
      product: "Pistachio kernels", path: "import" }, finderContext, { role: "owner" });
    const finderNoParty = finder.read({ partyId: "SUP-NONE" }, finderContext, { role: "owner" });
    const finderSuspended = finder.read({ partyId: "SUP-C" }, finderContext, { role: "owner" });
    const finderByParty = finder.read({ partyId: "SUP-A" }, finderContext, { role: "owner" });
    ok("the reading answers a need with the companies and a company with its opportunities, and names a suspended or unknown company",
      finderEmpty.ok === true && finderEmpty.mode === "need" &&
      finderEmpty.engine === "internal-rules" &&
      finderEmpty.candidates.some(function (one) { return one.partyId === "SUP-A"; }) &&
      finderEmpty.opportunities.length === 0 && finderEmpty.need.kind === "supplier" &&
      finderEmpty.note.indexOf("no model, no network") >= 0 &&
      finderNoParty.status === 404 && finderSuspended.status === 400 &&
      finderByParty.ok === true && finderByParty.mode === "party" &&
      finderByParty.candidates.length === 0 &&
      finderByParty.opportunities.some(function (one) { return one.kind === "listing"; }) &&
      finderByParty.counts.opportunities === finderByParty.opportunities.length &&
      finderMatching.rank({ product: "Pistachio kernels", qty: "10 tons" },
        [{ id: "SUP-A", company: "Anatolia Nuts", country: "IR", status: "verified",
          capacity: "500 tons", products: [{ name: "Pistachio kernels", status: "verified" }] }])
        .length === 1);

    stage = "the route";
    const finderIndex = finderRead("server/index.js");
    const finderStore = finderRead("server/store.js");
    const finderPage = finderRead("irx-command.html");
    ok("the discovery engine is a route with the internal right, the store hands it the records, and the page reads it",
      finderRbac.permissionFor("GET", "/api/discovery") === "records:all" &&
      finderRbac.allows("supplier", "records:all") === false &&
      finderIndex.indexOf('pathname === "/api/discovery"') > 0 &&
      finderIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      finderStore.indexOf("discoveryRead: discoveryRead") > 0 &&
      finderStore.indexOf("discovery.read(") > 0 &&
      finderStore.indexOf('parties.list({ role: "system" })') > 0 &&
      finderPage.indexOf("/api/discovery") > 0 &&
      finderPage.indexOf('id=\'engForm\'') > 0 &&
      finderPage.indexOf("engOut()") > 0 &&
      finderPage.indexOf("rowLoadButton") === -1 &&
      finderPage.indexOf('roomLoadButton("eng-load"') > 0 &&
      finderPage.indexOf("engGaps") > 0);
  } catch (err) {
    ok("the discovery rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 86: the saved discovery follow-ups — a suggestion of the
   discovery engine saved by the owner or a manager with a note and a day,
   unique, read back after a restart, and no contact in the list ---- */
(async function () {
  let stage = "the kinds";
  try {
    const dsv = require("../server/discoverysaves.js");
    const dsvFs = require("fs");
    const dsvPath = require("path");
    const dsvRead = function (name) {
      return dsvFs.readFileSync(dsvPath.join(__dirname, "..", name), "utf8");
    };
    const dsvRbac = require("../server/rbac.js");

    ok("the saved discovery list knows its three kinds, the two roles that save it and its own store prefix",
      dsv.KINDS.join(",") === "party,case,listing" &&
      dsv.KEEPERS.join(",") === "owner,manager" &&
      dsv.KEEP === 200 && dsv.NOTE_MAX === 300 && dsv.PREFIX === "irx:dsv:");

    stage = "the suggestions";
    const dsvSources = {
      parties: [
        { id: "SUP-A", kind: "supplier", company: "Anatolia Nuts", country: "IR",
          status: "verified", products: [{ name: "Pistachio kernels", status: "verified" }] },
        { id: "SUP-C", kind: "supplier", company: "Suspended Co", country: "IR",
          status: "suspended", products: [{ name: "Pistachio kernels", status: "verified" }] }
      ],
      requests: [
        { id: "REQ-1", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "DE", path: "export", updatedAt: 5000 },
        { id: "REQ-2", status: "closed", product: "Pistachio kernels", qty: "5 tons",
          destCountry: "DE", path: "export", updatedAt: 5000 }
      ],
      listings: [
        { id: "LST-1", status: "published", product: "Pistachio kernels", country: "IR",
          path: "export", updatedAt: 4000 },
        { id: "LST-2", status: "draft", product: "Pistachio kernels", country: "IR",
          path: "export", updatedAt: 4000 }
      ]
    };
    const dsvOwner = { role: "owner", id: "USR-OWNER" };
    const dsvManager = { role: "manager", id: "USR-MGR" };
    const dsvTrade = { role: "trade", id: "USR-TRD" };
    const dsvSales = { role: "sales", id: "USR-SLS" };
    const dsvAnon = { role: "", id: "" };

    stage = "the refused saves";
    const dsvBadKind = await dsv.create({ kind: "broker", refId: "SUP-A", note: "follow up",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvNoRef = await dsv.create({ kind: "party", note: "follow up",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvUnknown = await dsv.create({ kind: "party", refId: "SUP-NOPE", note: "follow up",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvSuspended = await dsv.create({ kind: "party", refId: "SUP-C", note: "follow up",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvClosedCase = await dsv.create({ kind: "case", refId: "REQ-2", note: "follow up",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvDraftListing = await dsv.create({ kind: "listing", refId: "LST-2",
      note: "follow up", day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvNoNote = await dsv.create({ kind: "party", refId: "SUP-A", note: " ",
      day: "2026-03-01" }, dsvOwner, dsvSources);
    const dsvBadDay = await dsv.create({ kind: "party", refId: "SUP-A", note: "follow up",
      day: "2026-02-30" }, dsvOwner, dsvSources);
    const dsvSalesSave = await dsv.create({ kind: "party", refId: "SUP-A", note: "follow up",
      day: "2026-03-01" }, dsvSales, dsvSources);
    const dsvTradeSave = await dsv.create({ kind: "party", refId: "SUP-A", note: "follow up",
      day: "2026-03-01" }, dsvTrade, dsvSources);
    const dsvAnonSave = await dsv.create({ kind: "party", refId: "SUP-A", note: "follow up",
      day: "2026-03-01" }, dsvAnon, dsvSources);
    ok("a save refuses a kind outside the three, a missing or unknown suggestion, a closed case, a draft listing, an empty note and a day that is no date",
      dsvBadKind.status === 400 && dsvNoRef.status === 400 && dsvUnknown.status === 404 &&
      dsvSuspended.status === 404 && dsvClosedCase.status === 404 &&
      dsvDraftListing.status === 404 && dsvNoNote.status === 400 &&
      dsvBadDay.status === 400,
      JSON.stringify([dsvBadKind.status, dsvNoRef.status, dsvUnknown.status,
        dsvSuspended.status, dsvClosedCase.status, dsvDraftListing.status,
        dsvNoNote.status, dsvBadDay.status]));
    ok("only the owner or a manager saves a suggestion: a sales account and an anonymous caller are refused, and a trade account reads every row but saves nothing",
      dsvSalesSave.status === 403 && dsvAnonSave.status === 403 &&
      dsvTradeSave.status === 403 && dsvTradeSave.error.indexOf("owner or a manager") >= 0 &&
      dsvRbac.allows("trade", "records:all") === true &&
      dsvRbac.allows("sales", "records:all") === false,
      JSON.stringify([dsvSalesSave.status, dsvTradeSave.status, dsvTradeSave.error]));

    stage = "the save";
    const dsvParty = await dsv.create({ kind: "party", refId: "SUP-A",
      note: "Ask for a quote next week", day: "2026-03-01" }, dsvManager, dsvSources);
    const dsvPartySaved = dsvParty.saved || {};
    ok("the owner or a manager saves a company of the registry with its note and its day, and the record carries the name, the country and the product, and no contact",
      dsvParty.ok === true && String(dsvPartySaved.id).indexOf("DSV-") === 0 &&
      dsvPartySaved.kind === "party" && dsvPartySaved.refId === "SUP-A" &&
      dsvPartySaved.title === "Anatolia Nuts" && dsvPartySaved.country === "IR" &&
      dsvPartySaved.product === "Pistachio kernels" &&
      dsvPartySaved.note === "Ask for a quote next week" &&
      dsvPartySaved.day === "2026-03-01" && dsvPartySaved.status === "saved" &&
      dsvPartySaved.owner === "USR-MGR" && dsvPartySaved.ownerRole === "manager" &&
      JSON.stringify(dsvPartySaved).indexOf("contact") === -1 &&
      JSON.stringify(dsvPartySaved).indexOf("email") === -1 &&
      JSON.stringify(dsvPartySaved).indexOf("phone") === -1 &&
      Object.keys(dsvPartySaved).sort().join(",") ===
        "country,created,day,id,kind,note,owner,ownerRole,product,refId,status,title,updated" &&
      dsvParty.audit && dsvParty.audit[0].action === "discovery.save" &&
      dsvParty.audit[0].recordTable === "discovery_saves" &&
      dsvParty.audit[0].actor === "USR-MGR" && dsvParty.storage === "memory",
      JSON.stringify(dsvPartySaved).slice(0, 240));

    stage = "the uniqueness";
    const dsvTwin = await dsv.create({ kind: "party", refId: "SUP-A", note: "A second note",
      day: "2026-04-01" }, dsvOwner, dsvSources);
    const dsvCase = await dsv.create({ kind: "case", refId: "REQ-1",
      note: "Watch the buyer's answer", day: "2026-03-05" }, dsvOwner, dsvSources);
    const dsvListing = await dsv.create({ kind: "listing", refId: "LST-1",
      note: "Ask about the listing", day: "2026-03-07" }, dsvOwner, dsvSources);
    const dsvAll = await dsv.list({}, dsvOwner);
    ok("a suggestion is saved once: the same company saved twice is one row, and the second save is a 409 naming the row it already is",
      dsvTwin.ok === false && dsvTwin.duplicate === true && dsvTwin.status === 409 &&
      dsvTwin.saved && dsvTwin.saved.id === dsvPartySaved.id &&
      dsvAll.ok === true && dsvAll.count === 3 &&
      dsvAll.saves.filter(function (one) { return one.kind === "party"; }).length === 1 &&
      dsvAll.storage === "memory",
      JSON.stringify([dsvTwin.status, dsvAll.count]).slice(0, 200));
    ok("an open case and a published listing the engine shows are saved with their own product and country",
      dsvCase.ok === true && dsvCase.saved.kind === "case" &&
      dsvCase.saved.refId === "REQ-1" && dsvCase.saved.product === "Pistachio kernels" &&
      dsvCase.saved.country === "DE" && dsvCase.saved.day === "2026-03-05" &&
      dsvListing.ok === true && dsvListing.saved.kind === "listing" &&
      dsvListing.saved.refId === "LST-1" && dsvListing.saved.country === "IR" &&
      dsvListing.saved.product === "Pistachio kernels",
      JSON.stringify([dsvCase.saved, dsvListing.saved]).slice(0, 240));

    stage = "the list and the removal";
    const dsvSalesList = await dsv.list({}, dsvSales);
    const dsvAnonList = await dsv.list({}, dsvAnon);
    const dsvTradeList = await dsv.list({}, dsvTrade);
    const dsvTradeRemove = await dsv.remove({ id: dsvCase.saved.id }, dsvTrade);
    const dsvSalesRemove = await dsv.remove({ id: dsvCase.saved.id }, dsvSales);
    const dsvRemoved = await dsv.remove({ id: dsvCase.saved.id }, dsvManager);
    const dsvRemovedAgain = await dsv.remove({ id: dsvCase.saved.id }, dsvOwner);
    const dsvUnknownRemove = await dsv.remove({ id: "DSV-NOPE" }, dsvOwner);
    const dsvAfter = await dsv.list({}, dsvOwner);
    ok("a role that reads every row reads the list, no session reads nothing, only the owner or a manager takes a suggestion off, and a removed suggestion leaves the list",
      dsvSalesList.status === 403 && dsvAnonList.status === 403 &&
      dsvTradeList.ok === true && dsvTradeList.count === 3 &&
      dsvTradeRemove.status === 403 && dsvSalesRemove.status === 403 &&
      dsvRemoved.ok === true && dsvRemoved.id === dsvCase.saved.id &&
      dsvRemoved.audit && dsvRemoved.audit[0].action === "discovery.unsave" &&
      dsvRemoved.audit[0].recordTable === "discovery_saves" &&
      dsvRemovedAgain.status === 404 && dsvUnknownRemove.status === 404 &&
      dsvAfter.ok === true && dsvAfter.count === 2 &&
      dsvAfter.saves.every(function (one) { return one.id !== dsvCase.saved.id; }),
      JSON.stringify([dsvTradeList.count, dsvRemoved.status, dsvRemovedAgain.status,
        dsvAfter.count]).slice(0, 200));
    dsv.forget();

    stage = "the route";
    const dsvIndex = dsvRead("server/index.js");
    const dsvStore = dsvRead("server/store.js");
    const dsvPage = dsvRead("irx-command.html");
    ok("the saved discovery list is a route with the right of the discovery engine, the store hands it the registry as the internal reader, and the command page reads it",
      dsvRbac.permissionFor("GET", "/api/discovery-saves") === "records:all" &&
      dsvRbac.permissionFor("POST", "/api/discovery-saves") === "records:all" &&
      dsvIndex.indexOf('pathname === "/api/discovery-saves"') > 0 &&
      dsvIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      dsvIndex.indexOf("store.discoverySaveCreate(") > 0 &&
      dsvIndex.indexOf("store.discoverySaveRemove(") > 0 &&
      dsvStore.indexOf("discoverySaveList: discoverySaveList") > 0 &&
      dsvStore.indexOf("discoverySaveCreate: guarded(discoverySaveCreate)") > 0 &&
      dsvStore.indexOf("discoverySaveRemove: guarded(discoverySaveRemove)") > 0 &&
      dsvStore.indexOf("discoverysaves.list(") > 0 &&
      dsvStore.indexOf("discoverysaves.create(") > 0 &&
      dsvStore.indexOf("discoverysaves.remove(") > 0 &&
      dsvStore.indexOf('parties.list({ role: "system" })') > 0 &&
      dsvStore.indexOf("await discoverysaves.attach(pool)") > 0 &&
      dsvStore.indexOf("await discoverysaves.attach(null)") > 0 &&
      dsvPage.indexOf("/api/discovery-saves") > 0 &&
      dsvPage.indexOf("id='dsvForm'") > 0 &&
      dsvPage.indexOf("dsvOut()") > 0 &&
      dsvPage.indexOf('roomLoadButton("dsv-load"') > 0 &&
      dsvPage.indexOf("dsv-remove|") > 0 &&
      dsvPage.indexOf("dsvNoteIn") > 0 &&
      dsvPage.indexOf("dsvDayIn") > 0 &&
      dsvPage.indexOf("dsvHint") > 0);
  } catch (err) {
    ok("the saved discovery rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 87: the periodic discovery report — the needs, the candidates
   and the gaps of a range of days by country, product and trade path, from
   the engine's reading alone and with no identity in the answer ---- */
(function () {
  let stage = "the range";
  try {
    const dr = require("../server/discoveryreport.js");
    const drFs = require("fs");
    const drPath = require("path");
    const drRead = function (name) {
      return drFs.readFileSync(drPath.join(__dirname, "..", name), "utf8");
    };
    const drRbac = require("../server/rbac.js");
    const drMod = drRead("server/discoveryreport.js");

    ok("the discovery report names its own report, its three keys and its bound",
      dr.REPORT === "discovery-period" &&
      dr.GROUP.join(",") === "country,product,path" && dr.KEEP === 200 &&
      dr.dayOf("2026-04-10") === "2026-04-10" && dr.dayOf("2026-02-30") === "" &&
      drMod.indexOf('require("./discovery.js")') > 0 &&
      drMod.indexOf("discovery.read(") > 0 && drMod.indexOf("discovery.gapsOf(") > 0);

    stage = "the sources";
    const drAt = Date.parse("2026-04-10T10:00:00.000Z");
    const drOld = Date.parse("2026-03-01T10:00:00.000Z");
    const drSources = {
      parties: [
        { id: "SUP-A", kind: "supplier", company: "Anatolia Nuts", country: "IR",
          status: "verified", capacity: "500 tons",
          products: [{ name: "Pistachio kernels", status: "verified" }] },
        { id: "SUP-S", kind: "supplier", company: "Suspended Co", country: "IR",
          status: "suspended",
          products: [{ name: "Pistachio kernels", status: "verified" }] }
      ],
      requests: [
        { id: "REQ-IN", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "DE", path: "export", createdAt: drAt, updatedAt: drAt },
        { id: "REQ-OUT", status: "received", product: "Pistachio kernels", qty: "5 tons",
          destCountry: "DE", path: "export", createdAt: drOld, updatedAt: drOld },
        { id: "REQ-IN2", status: "received", product: "Saffron", qty: "2 tons",
          destCountry: "AE", path: "import", createdAt: drAt, updatedAt: drAt }
      ],
      listings: [
        { id: "LST-1", status: "published", product: "Pistachio kernels", country: "IR",
          path: "export", supplierId: "SUP-A", updatedAt: drAt }
      ],
      markets: []
    };
    const drOwner = { role: "owner", id: "USR-OWNER" };
    const drTrade = { role: "trade", id: "USR-TRD" };
    const drSales = { role: "sales", id: "USR-SLS" };
    const drAnon = { role: "", id: "" };

    stage = "the refused ranges";
    const drNoRange = dr.read({}, drSources, drOwner);
    const drNoFrom = dr.read({ to: "2026-04-30" }, drSources, drOwner);
    const drNoTo = dr.read({ from: "2026-04-01" }, drSources, drOwner);
    const drBadDay = dr.read({ from: "2026-02-30", to: "2026-04-30" }, drSources, drOwner);
    const drBackwards = dr.read({ from: "2026-04-30", to: "2026-04-01" }, drSources, drOwner);
    const drBadShape = dr.read({ from: "2026-4-1", to: "2026-04-30" }, drSources, drOwner);
    const drSalesRead = dr.read({ from: "2026-04-01", to: "2026-04-30" }, drSources, drSales);
    const drAnonRead = dr.read({ from: "2026-04-01", to: "2026-04-30" }, drSources, drAnon);
    ok("a range that is not two real days, or whose end is before its start, is 400, and a role without every row is 403",
      drNoRange.status === 400 && drNoFrom.status === 400 && drNoTo.status === 400 &&
      drBadDay.status === 400 && drBackwards.status === 400 &&
      drBadShape.status === 400 && drSalesRead.status === 403 &&
      drAnonRead.status === 403,
      JSON.stringify([drNoRange.status, drNoFrom.status, drNoTo.status,
        drBackwards.status, drSalesRead.status]));

    stage = "the reading";
    const drOut = dr.read({ from: "2026-04-01", to: "2026-04-30" }, drSources, drOwner);
    const drRows = drOut.rows || [];
    const drDE = drRows.filter(function (one) {
      return one.country === "DE" && one.product === "pistachio kernels" &&
        one.path === "export";
    })[0] || null;
    const drGapDE = drRows.filter(function (one) {
      return one.country === "DE" && one.product === "" && one.path === "export";
    })[0] || null;
    const drGapAE = drRows.filter(function (one) {
      return one.country === "AE" && one.product === "" && one.path === "import";
    })[0] || null;
    const drTradeRead = dr.read({ from: "2026-04-01", to: "2026-04-30" }, drSources, drTrade);
    ok("the report counts the needs of the range and the candidates the engine names for them, by country, product and trade path, and a case outside the range is not counted",
      drOut.ok === true && drOut.report === "discovery-period" &&
      drOut.anonymous === true && drOut.engine === "internal-rules" &&
      drOut.from === "2026-04-01" && drOut.to === "2026-04-30" && drOut.days === 30 &&
      drOut.groupBy.join(",") === "country,product,path" &&
      Boolean(drDE) && drDE.needs === 1 && drDE.candidates >= 1 &&
      drRows.filter(function (one) {
        return one.country === "DE" && one.needs > 0;
      }).length === 1 &&
      drTradeRead.ok === true && drTradeRead.totals.needs === drOut.totals.needs,
      JSON.stringify([drOut.totals, drDE]).slice(0, 240));
    ok("the report counts the engine's gaps over the cases of the range, with an empty product, and totals add up to the rows",
      Boolean(drGapDE) && drGapDE.gaps >= 1 && drGapDE.needs === 0 &&
      Boolean(drGapAE) && drGapAE.gaps >= 1 &&
      drOut.totals.needs === drRows.reduce(function (sum, one) { return sum + one.needs; }, 0) &&
      drOut.totals.candidates === drRows.reduce(function (sum, one) { return sum + one.candidates; }, 0) &&
      drOut.totals.gaps === drRows.reduce(function (sum, one) { return sum + one.gaps; }, 0) &&
      drOut.totals.rows === drRows.length &&
      drRows.every(function (one) {
        return Object.keys(one).sort().join(",") === "candidates,country,gaps,needs,path,product";
      }),
      JSON.stringify([drGapDE, drGapAE, drOut.totals]).slice(0, 240));
    ok("the report carries no buyer, no company, no account and no case or listing id",
      JSON.stringify(drOut).indexOf('"partyId"') === -1 &&
      JSON.stringify(drOut).indexOf('"caseId"') === -1 &&
      JSON.stringify(drOut).indexOf('"company"') === -1 &&
      JSON.stringify(drOut).indexOf('"supplierId"') === -1 &&
      JSON.stringify(drOut).indexOf('"email"') === -1 &&
      JSON.stringify(drOut).indexOf('"contact"') === -1 &&
      JSON.stringify(drOut).indexOf('"phone"') === -1 &&
      JSON.stringify(drOut).indexOf("REQ-IN") === -1 &&
      JSON.stringify(drOut).indexOf("SUP-A") === -1 &&
      JSON.stringify(drOut).indexOf("Anatolia") === -1);
    const drEmpty = dr.read({ from: "2025-01-01", to: "2025-01-31" }, drSources, drOwner);
    ok("a range with no case of its own counts no need, no candidate and no gap",
      drEmpty.ok === true && drEmpty.rows.length === 0 &&
      drEmpty.totals.needs === 0 && drEmpty.totals.candidates === 0 &&
      drEmpty.totals.gaps === 0 && drEmpty.days === 31,
      JSON.stringify(drEmpty.totals));

    stage = "the csv";
    const drCsv = dr.csv(drOut);
    const drCsvLines = drCsv.replace(/^\uFEFF/, "").split("\n");
    const drCsvDE = drCsvLines.filter(function (line) {
      return line.indexOf("DE,pistachio kernels,export,") === 0;
    })[0] || "";
    const drCsvFun = dr.csv({ rows: [{ country: "DE", product: "=SUM(A1)",
      path: "export", needs: 1, candidates: 0, gaps: 0 }] });
    const drCsvComma = dr.csv({ rows: [{ country: "DE", product: "nuts, raw",
      path: "export", needs: 1, candidates: 0, gaps: 0 }] });
    ok("the CSV is a header and one line per group, with the formula and the comma defused, and the file ends with a newline",
      drCsv.indexOf("\uFEFF") === 0 &&
      drCsvLines[0] === "country,product,path,needs,candidates,gaps" &&
      drCsvLines.length === drOut.rows.length + 2 &&
      drCsvDE.length > 0 && drCsvDE.indexOf(",1,") > 0 &&
      drCsvComma.indexOf("\"nuts, raw\"") > 0 &&
      drCsvFun.indexOf("'=SUM(A1)") > 0 &&
      drCsv.indexOf("\n\n") === -1 && drCsv.slice(-1) === "\n",
      drCsvLines.slice(0, 6).join(" | ").slice(0, 240));

    stage = "the route";
    const drIndex = drRead("server/index.js");
    const drStore = drRead("server/store.js");
    const drPage = drRead("irx-command.html");
    ok("the discovery report is a route with the right of the engine, the store hands it the engine's records, and the command page reads it and offers its CSV",
      drRbac.permissionFor("GET", "/api/discovery-report") === "records:all" &&
      drRbac.allows("trade", "records:all") === true &&
      drRbac.allows("sales", "records:all") === false &&
      drIndex.indexOf('pathname === "/api/discovery-report"') > 0 &&
      drIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      drIndex.indexOf("store.discoveryReportRead(") > 0 &&
      drIndex.indexOf("drRules.csv(") > 0 &&
      drStore.indexOf("discoveryReportRead: discoveryReportRead") > 0 &&
      drStore.indexOf("discoveryreport.read(") > 0 &&
      drStore.indexOf('parties.list({ role: "system" })') > 0 &&
      drStore.indexOf("listings.everyListing()") > 0 &&
      drStore.indexOf("markets.every()") > 0 &&
      drPage.indexOf("/api/discovery-report") > 0 &&
      drPage.indexOf("id='drForm'") > 0 &&
      drPage.indexOf("drOut()") > 0 &&
      drPage.indexOf('roomLoadButton("dr-load"') > 0 &&
      drPage.indexOf("data-drcsv") > 0 &&
      drPage.indexOf("drFromIn") > 0 &&
      drPage.indexOf("drToIn") > 0 &&
      drPage.indexOf("drHint") > 0);
  } catch (err) {
    ok("the discovery report rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 88: the market gap alert for the local representative — an
   internal notification and an outbox row queued for the account of an active
   representative in the country of a gap, once for each gap on each day, with
   no contact and only from the discovery engine's gap reading ---- */
(function () {
  let stage = "the rules";
  try {
    const rg = require("../server/repgapalerts.js");
    const rgFs = require("fs");
    const rgPath = require("path");
    const rgRead = function (name) {
      return rgFs.readFileSync(rgPath.join(__dirname, "..", name), "utf8");
    };
    const rgMod = rgRead("server/repgapalerts.js");
    const rgRbac = require("../server/rbac.js");
    const rgOutbox = require("../server/outbox.js");
    const rgBypass = require("../server/bypass.js");

    ok("the market gap alert uses the internal channel of the one allowed list, the gap key and the engine's own gap reading",
      rg.CHANNEL === "internal" && rgOutbox.CHANNELS.indexOf(rg.CHANNEL) !== -1 &&
      rg.KEY_PREFIX === "GAP:" && rg.LEVEL === "info" && rg.KEEP === 200 &&
      rg.dayOf("2026-04-10") === "2026-04-10" && rg.dayOf("2026-02-30") === "" &&
      rgMod.indexOf('require("./discovery.js")') > 0 &&
      rgMod.indexOf("discovery.gapsOf(") > 0 &&
      rgMod.indexOf('require("./outbox.js")') > 0);

    stage = "the sources";
    const rgSources = {
      parties: [],
      requests: [
        { id: "REQ-GAP", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ],
      listings: [],
      markets: [],
      reps: [
        { id: "REP-A", name: "A", email: "rep.a@example.test", country: "DE",
          status: "active" },
        { id: "REP-B", name: "B", email: "rep.b@example.test", country: "AE",
          status: "active" },
        { id: "REP-C", name: "C", email: "rep.c@example.test", country: "DE",
          status: "approved" },
        { id: "REP-D", name: "D", email: "rep.d@example.test", country: "DE",
          status: "suspended" },
        { id: "REP-E", name: "E", email: "rep.e@example.test", country: "DE",
          status: "active" }
      ],
      accounts: [
        { id: "USR-REPA", role: "sales", repId: "REP-A", active: true },
        { id: "USR-PEND", role: "sales", repId: "REP-A", active: false },
        { id: "USR-REPC", role: "sales", repId: "REP-C", active: true },
        { id: "USR-REPB", role: "sales", repId: "REP-B", active: true }
      ],
      outbox: []
    };
    const rgOwner = { role: "owner", id: "USR-OWNER" };
    const rgSales = { role: "sales", id: "USR-REPA" };
    const rgAnon = { role: "", id: "" };

    stage = "the reading";
    const rgNoDay = rg.read({ day: "2026-02-30" }, rgSources, rgOwner);
    const rgSalesRead = rg.read({ day: "2026-04-10" }, rgSources, rgSales);
    const rgAnonRead = rg.read({ day: "2026-04-10" }, rgSources, rgAnon);
    ok("a day that is no date is 400 and a role without every row is 403",
      rgNoDay.status === 400 && rgSalesRead.status === 403 && rgAnonRead.status === 403,
      JSON.stringify([rgNoDay.status, rgSalesRead.status, rgAnonRead.status]));

    const rgOut = rg.read({ day: "2026-04-10" }, rgSources, rgOwner);
    const rgRows = rgOut.rows || [];
    ok("only the active representative of the gap's country with an active account is told — no other representative or account",
      rgOut.ok === true && rgOut.channel === "internal" &&
      rgOut.day === "2026-04-10" && rgOut.gaps >= 1 &&
      rgRows.length === 1 && rgRows[0].repId === "REP-A" &&
      rgRows[0].accountId === "USR-REPA" && rgRows[0].country === "DE" &&
      rgRows[0].path === "export" && rgRows[0].queued === false &&
      rgOut.counts.fresh === 1 && rgOut.counts.queued === 0,
      JSON.stringify(rgRows).slice(0, 240));
    ok("the reading of the alert carries no contact and no email of the representative",
      JSON.stringify(rgOut).indexOf("@") === -1 &&
      JSON.stringify(rgOut).indexOf('"email"') === -1 &&
      JSON.stringify(rgOut).indexOf('"phone"') === -1 &&
      JSON.stringify(rgOut).indexOf("contact") === -1,
      JSON.stringify(rgOut).slice(0, 240));

    stage = "the alert and the queue";
    const rgWords = rg.wordsFor({ country: "DE", path: "export" });
    const rgScan = rgBypass.scan({ text: [rgWords.fa, rgWords.en] });
    ok("the words of the alert name the country and the path and carry no way to reach anyone",
      rgWords.en.indexOf("DE") >= 0 && rgWords.en.indexOf("export") >= 0 &&
      rgWords.fa.indexOf("DE") >= 0 && rgWords.fa.indexOf("صادرات") >= 0 &&
      rgScan.held === false && rgScan.flags.email === false &&
      rgScan.flags.phone === false && rgScan.flags.link === false &&
      rgScan.flags.handle === false && rgScan.flags.qr === false &&
      rgScan.flags.logo === false && rgScan.flags.price === false,
      JSON.stringify([rgWords, rgScan.flags]).slice(0, 240));

    const rgRow = rgRows[0] || {};
    const rgAlert = rg.alertOf(rgRow);
    const rgScanAlert = rgBypass.scan({ text: [rgAlert.fa, rgAlert.en] });
    ok("the alert is internal, on the representative's account, tied to its gap and day, and carries no contact",
      rgAlert.level === "info" && rgAlert.channel === "internal" &&
      rgAlert.ownerId === "USR-REPA" && rgAlert.done === false &&
      rgAlert.ref === "gap:DE:export:2026-04-10" &&
      rgAlert.en.indexOf("DE") >= 0 && rgAlert.fa.indexOf("DE") >= 0 &&
      rgScanAlert.held === false,
      JSON.stringify(rgAlert).slice(0, 240));
    const rgQueueDoc = { alerts: [], outbox: [] };
    const rgQueued = rgOutbox.queue(rgQueueDoc, rg.outboxOf(rgRow, 5000));
    const rgQueuedRow = (rgQueued && rgQueued.entry) || {};
    ok("the outbox row waits on the internal channel for the account itself, with the day's own key and no contact",
      rgQueued.ok === true && rgQueuedRow.channel === "internal" &&
      rgQueuedRow.to === "USR-REPA" && rgQueuedRow.status === "queued" &&
      rgQueuedRow.idempotencyKey === rgRow.key &&
      rgQueuedRow.idempotencyKey === "GAP:2026-04-10:USR-REPA:DE:export" &&
      rgQueuedRow.body === rgAlert.en && rgQueuedRow.body.indexOf("@") === -1 &&
      rgQueuedRow.body.indexOf("rep.a@example.test") === -1,
      JSON.stringify(rgQueuedRow).slice(0, 240));
    const rgAgain = rg.read({ day: "2026-04-10" }, Object.assign({}, rgSources,
      { outbox: rgQueueDoc.outbox }), rgOwner);
    const rgNext = rg.read({ day: "2026-04-11" }, Object.assign({}, rgSources,
      { outbox: rgQueueDoc.outbox }), rgOwner);
    ok("each gap is queued once for each account on each day: the same day is already queued and the next day is a new row",
      rgAgain.ok === true && rgAgain.rows.length === 1 && rgAgain.rows[0].queued === true &&
      rgAgain.counts.fresh === 0 && rgAgain.counts.queued === 1 &&
      rgNext.ok === true && rgNext.rows.length === 1 && rgNext.rows[0].queued === false &&
      rgNext.rows[0].key !== rgRow.key &&
      rg.keyOf("2026-04-10", "USR-REPA", "DE", "export") !==
        rg.keyOf("2026-04-11", "USR-REPA", "DE", "export") &&
      rg.keyOf("2026-04-10", "USR-REPA", "DE", "export") !==
        rg.keyOf("2026-04-10", "USR-REPA", "DE", "import"),
      JSON.stringify([rgAgain.counts, rgNext.rows && rgNext.rows[0].key]).slice(0, 240));
    const rgNoGap = rg.read({ day: "2026-04-10" }, Object.assign({}, rgSources,
      { requests: [] }), rgOwner);
    ok("a registry with no demand in the representative's country queues nothing",
      rgNoGap.ok === true && rgNoGap.gaps === 0 && rgNoGap.rows.length === 0 &&
      rgNoGap.counts.fresh === 0 && rgNoGap.counts.queued === 0,
      JSON.stringify(rgNoGap.counts));

    stage = "the route";
    const rgIndex = rgRead("server/index.js");
    const rgStore = rgRead("server/store.js");
    ok("the market gap alert is a route with the right of the engine, the store runs it in one change, and nothing is sent by it",
      rgRbac.permissionFor("GET", "/api/rep-gap-alerts") === "records:all" &&
      rgRbac.permissionFor("POST", "/api/rep-gap-alerts") === "records:all" &&
      rgRbac.allows("sales", "records:all") === false &&
      rgIndex.indexOf('pathname === "/api/rep-gap-alerts"') > 0 &&
      rgIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      rgIndex.indexOf("store.repGapAlertsRun(") > 0 &&
      rgIndex.indexOf("store.repGapAlertsRead(") > 0 &&
      rgStore.indexOf("repGapAlertsRead: repGapAlertsRead") > 0 &&
      rgStore.indexOf("repGapAlertsRun: guarded(repGapAlertsRun)") > 0 &&
      rgStore.indexOf("repgapalerts.read(") > 0 &&
      rgStore.indexOf("repgapalerts.alertOf(") > 0 &&
      rgStore.indexOf("repgapalerts.outboxOf(") > 0 &&
      rgStore.indexOf("outbox.queue(draft,") > 0 &&
      rgStore.indexOf('reps.all({ role: "owner" })') > 0 &&
      rgStore.indexOf("accounts.list()") > 0 &&
      rgStore.indexOf('parties.list({ role: "system" })') > 0);
  } catch (err) {
    ok("the market gap alert rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 89: the local market watch list — a country and a trade path the
   owner puts on the watch list, and, for each market, the discovery engine's
   gap and the demand that is new since the previous reading, with counts and
   written reasons and no identity; a removal records its reason ---- */
(async function () {
  let stage = "the rules";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlRbac = require("../server/rbac.js");
    const wlDiscovery = require("../server/discovery.js");
    wl.forget();

    ok("the local market watch list names its own prefix, its four paths, its bound and the engine's gap reading",
      wl.PREFIX === "irx:watch:" && wl.PATHS.join(",") === "domestic,export,import,service" &&
      wl.KEEP === 200 && wl.REASON_MIN === 2 && wl.COUNTRIES.test("DE") === true &&
      wl.COUNTRIES.test("Germany") === false && wl.mode() === "memory" &&
      wlMod.indexOf('require("./discovery.js")') > 0 &&
      wlMod.indexOf("discovery.gapsOf(") > 0 &&
      wlMod.indexOf('require("./taxonomy.js")') > 0 &&
      wlMod.indexOf('require("./request.js")') > 0 &&
      wlMod.indexOf("requestRules.PATHS") > 0,
      wlMod.slice(0, 160));

    stage = "the market and the reading";
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlAnon = { role: "", id: "" };
    const wlSources = {
      parties: [],
      requests: [
        { id: "REQ-W1", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-W2", status: "received", product: "Pistachio kernels", qty: 5,
          unit: "t", destCountry: "DE", path: "export", createdAt: 6000, updatedAt: 6000 }
      ],
      listings: [], markets: []
    };
    const wlSalesAdd = await wl.add({ country: "DE", path: "export" }, wlSales, wlSources);
    const wlAnonAdd = await wl.add({ country: "DE", path: "export" }, wlAnon, wlSources);
    const wlBadCountry = await wl.add({ country: "Germany", path: "export" }, wlOwner, wlSources);
    const wlBadPath = await wl.add({ country: "DE", path: "space" }, wlOwner, wlSources);
    const wlAdd = await wl.add({ country: "DE", path: "export" }, wlOwner, wlSources);
    const wlRow = wlAdd.watch || {};
    ok("only the owner puts a market on the watch list, and a country or a path outside the rule is refused",
      wlSalesAdd.status === 403 && wlAnonAdd.status === 403 &&
      wlBadCountry.status === 400 && wlBadPath.status === 400 &&
      wlAdd.ok === true && String(wlRow.id || "").indexOf("WCH-") === 0 &&
      wlRow.country === "DE" && wlRow.path === "export" &&
      wlRow.previous && wlRow.previous.cases === 2 && wlRow.previous.qty === 25 &&
      wlRow.previous.gap && wlRow.previous.gap.side === "buyer" &&
      wlRow.previous.gap.missing.indexOf("buyer") >= 0,
      JSON.stringify([wlSalesAdd.status, wlBadCountry.status, wlBadPath.status,
        wlRow.previous]).slice(0, 240));

    const wlTwin = await wl.add({ country: "DE", path: "export" }, wlOwner, wlSources);
    ok("the same country and path put on twice is one row and the second add is a conflict naming the row it already is",
      wlTwin.ok === false && wlTwin.duplicate === true && wlTwin.status === 409 &&
      wlTwin.watch && wlTwin.watch.id === wlRow.id,
      JSON.stringify(wlTwin).slice(0, 200));
    const wlImport = await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    ok("the same country on another path is another watch, with its own id and no gap without demand",
      wlImport.ok === true && String(wlImport.watch.id || "").indexOf("WCH-") === 0 &&
      wlImport.watch.id !== wlRow.id && wlImport.watch.path === "import" &&
      wlImport.watch.previous.cases === 0 && wlImport.watch.previous.gap === null,
      JSON.stringify(wlImport.watch).slice(0, 200));

    stage = "the list";
    const wlSalesList = await wl.list({}, wlSales, wlSources);
    const wlAnonList = await wl.list({}, wlAnon, wlSources);
    ok("any signed-in account reads the watch list and no session reads nothing",
      wlSalesList.ok === true && wlSalesList.count === 2 &&
      wlAnonList.status === 403,
      JSON.stringify([wlSalesList.count, wlAnonList.status]));
    const wlList = await wl.list({}, wlOwner, wlSources);
    const wlListRow = (wlList.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    const wlListText = JSON.stringify(wlList);
    ok("the list shows the engine's gap and the demand of the market, with no new case, written reasons and no identity",
      wlList.ok === true && wlList.count === 2 && Boolean(wlListRow) &&
      wlListRow.demand.cases === 2 && wlListRow.demand.qty === 25 &&
      wlListRow.new.cases === 0 && wlListRow.new.qty === 0 &&
      wlListRow.gap && wlListRow.gap.side === "buyer" &&
      wlListRow.gap.missing.indexOf("buyer") >= 0 &&
      wlListRow.gapNew === false &&
      Array.isArray(wlListRow.reasons) && wlListRow.reasons.length >= 1 &&
      wlListRow.at === wlRow.previous.at &&
      wlListRow.previous.cases === 2 &&
      wlListText.indexOf('"partyId"') === -1 && wlListText.indexOf('"caseId"') === -1 &&
      wlListText.indexOf('"company"') === -1 &&
      wlListText.indexOf("REQ-W1") === -1 && wlListText.indexOf("REQ-W2") === -1,
      wlListText.slice(0, 260));

    stage = "the new demand";
    const wlMore = { parties: [], requests: wlSources.requests.concat([
      { id: "REQ-W3", status: "received", product: "Pistachio kernels", qty: 7,
        unit: "t", destCountry: "DE", path: "export" }
    ]), listings: [], markets: [] };
    const wlNewList = await wl.list({}, wlOwner, wlMore);
    const wlNewRow = (wlNewList.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    ok("a case opened after the reading is new demand — counted with its reason and still no identity",
      Boolean(wlNewRow) && wlNewRow.new.cases === 1 && wlNewRow.new.qty === 7 &&
      wlNewRow.demand.cases === 3 && wlNewRow.demand.qty === 32 &&
      wlNewRow.reasons.some(function (one) { return one.indexOf("1 new case") >= 0; }) &&
      JSON.stringify(wlNewList).indexOf("REQ-W3") === -1,
      JSON.stringify(wlNewRow).slice(0, 260));

    stage = "the new reading";
    const wlReadOut = await wl.reading({ id: wlRow.id }, wlOwner, wlMore);
    const wlAfterList = await wl.list({}, wlOwner, wlMore);
    const wlAfterRow = (wlAfterList.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    const wlReadUnknown = await wl.reading({ id: "WCH-NOPE" }, wlOwner, wlMore);
    const wlReadSales = await wl.reading({ id: wlRow.id }, wlSales, wlMore);
    ok("only the owner takes a new reading, the new reading replaces the previous one and the new demand is zero again",
      wlReadOut.ok === true && wlReadOut.updated === 1 && Array.isArray(wlReadOut.ids) &&
      wlReadOut.ids[0] === wlRow.id && wlReadOut.at > 0 &&
      Array.isArray(wlReadOut.audit) && wlReadOut.audit[0].action === "watch.reading" &&
      wlReadOut.audit[0].recordTable === "watches" &&
      Boolean(wlAfterRow) && wlAfterRow.new.cases === 0 && wlAfterRow.new.qty === 0 &&
      wlAfterRow.previous.cases === 3 && wlAfterRow.previous.qty === 32 &&
      wlAfterRow.at === wlReadOut.at &&
      wlReadUnknown.status === 404 && wlReadSales.status === 403,
      JSON.stringify([wlReadOut.updated, wlAfterRow && wlAfterRow.new,
        wlReadUnknown.status, wlReadSales.status]).slice(0, 200));

    stage = "the gap change";
    const wlCover = {
      parties: [{ id: "SUP-FR", kind: "supplier", status: "verified", country: "FR" }],
      requests: [{ id: "REQ-FR", status: "received", product: "Pistachio kernels", qty: 4,
        destCountry: "FR", path: "import" }],
      listings: [{ id: "LST-FR", status: "published", country: "FR", path: "import",
        product: "Pistachio kernels" }],
      markets: []
    };
    const wlFr = await wl.add({ country: "FR", path: "import" }, wlOwner, wlCover);
    ok("a market with a verified supplier and a published listing is put on the watch list with no gap at the previous reading",
      wlFr.ok === true && wlFr.watch.previous.cases === 1 &&
      wlFr.watch.previous.gap === null,
      JSON.stringify(wlFr.watch).slice(0, 200));
    const wlOpen = await wl.list({}, wlOwner, Object.assign({}, wlCover, { listings: [] }));
    const wlOpenRow = (wlOpen.watches || []).filter(function (one) {
      return one && one.id === wlFr.watch.id;
    })[0] || null;
    const wlClosed = await wl.list({}, wlOwner, wlCover);
    const wlClosedRow = (wlClosed.watches || []).filter(function (one) {
      return one && one.id === wlFr.watch.id;
    })[0] || null;
    ok("the gap appears when the published listing leaves the market: it is new with its written reason and its missing side",
      Boolean(wlOpenRow) && wlOpenRow.gap && wlOpenRow.gap.side === "supplier" &&
      wlOpenRow.gap.missing.indexOf("listing") >= 0 && wlOpenRow.gapNew === true &&
      wlOpenRow.reasons.some(function (one) {
        return one.indexOf("a gap is open in this market and none was open") >= 0;
      }) && wlOpenRow.reasons.some(function (one) {
        return one.indexOf("no published listing") >= 0;
      }) &&
      Boolean(wlClosedRow) && wlClosedRow.gap === null && wlClosedRow.gapNew === false,
      JSON.stringify(wlOpenRow).slice(0, 260));

    stage = "the named market";
    const wlMany = { parties: [], listings: [], markets: [], requests: [
      { id: "REQ-M1", destCountry: "AA", path: "export", qty: 1 },
      { id: "REQ-M2", destCountry: "AB", path: "export", qty: 1 },
      { id: "REQ-M3", destCountry: "AC", path: "export", qty: 1 },
      { id: "REQ-M4", destCountry: "AD", path: "export", qty: 1 },
      { id: "REQ-M5", destCountry: "AE", path: "export", qty: 1 },
      { id: "REQ-M6", destCountry: "AF", path: "export", qty: 1 }
    ] };
    const wlManyTop = wlDiscovery.gapsOf(wlMany);
    const wlManyAF = wlDiscovery.gapsOf(wlMany, { country: "AF", path: "export" });
    const wlManyWatch = wl.gapAt(wlMany, "AF", "export");
    ok("a market named by the watch list reads its own gap row of the engine even beyond the five the whole reading names",
      wlManyTop.length === 5 &&
      wlManyTop.every(function (one) { return one.country !== "AF"; }) &&
      wlManyAF.length === 1 && wlManyAF[0].country === "AF" &&
      wlManyWatch && wlManyWatch.side === "buyer" &&
      wlManyWatch.missing.indexOf("buyer") >= 0 &&
      wl.gapAt(wlMany, "ZZ", "export") === null,
      JSON.stringify([wlManyTop.map(function (one) { return one.country; }),
        wlManyAF.length]).slice(0, 200));

    stage = "the removal";
    const wlNoReason = await wl.remove({ id: wlRow.id, reason: "" }, wlOwner);
    const wlNoReasonKey = await wl.remove({ id: wlRow.id }, wlOwner);
    const wlUnknown = await wl.remove({ id: "WCH-NOPE", reason: "no such market" }, wlOwner);
    const wlSalesRemove = await wl.remove({ id: wlRow.id,
      reason: "a scoped account's reason" }, wlSales);
    const wlRemove = await wl.remove({ id: wlRow.id, reason: "the market is covered now" }, wlOwner);
    ok("a removal needs its reason, the owner's reason is recorded in the audit line, and an unknown market or a scoped account is refused",
      wlNoReason.status === 400 && wlNoReasonKey.status === 400 &&
      wlUnknown.status === 404 && wlSalesRemove.status === 403 &&
      wlRemove.ok === true && wlRemove.id === wlRow.id &&
      wlRemove.reason === "the market is covered now" &&
      Array.isArray(wlRemove.audit) && wlRemove.audit[0].action === "watch.remove" &&
      wlRemove.audit[0].recordTable === "watches" &&
      wlRemove.audit[0].recordId === wlRow.id &&
      wlRemove.audit[0].reason === "the market is covered now" &&
      String(wlRemove.audit[0].note || "").indexOf("the market is covered now") >= 0,
      JSON.stringify([wlNoReason.status, wlUnknown.status, wlSalesRemove.status,
        wlRemove.audit && wlRemove.audit[0]]).slice(0, 200));
    const wlRemoveAgain = await wl.remove({ id: wlRow.id,
      reason: "the market is covered now" }, wlOwner);
    const wlGoneList = await wl.list({}, wlOwner, wlMore);
    ok("the same market removed twice is 404 too, and the list drops it",
      wlRemoveAgain.status === 404 && wlGoneList.ok === true &&
      wlGoneList.count === 2 &&
      (wlGoneList.watches || []).every(function (one) { return one.id !== wlRow.id; }),
      JSON.stringify([wlRemoveAgain.status, wlGoneList.count,
        (wlGoneList.watches || []).map(function (one) { return one.id; })]).slice(0, 200));

    stage = "the route";
    const wlIndex = wlRead("server/index.js");
    const wlStore = wlRead("server/store.js");
    const wlPage = wlRead("irx-command.html");
    ok("the watch list is a route with the read right of a signed-in account, the store keeps the owner's acts, and the command page reads it",
      wlRbac.permissionFor("GET", "/api/watchlist") === "state:read" &&
      wlRbac.permissionFor("POST", "/api/watchlist") === "state:read" &&
      wlRbac.allows("sales", "state:read") === true &&
      wlRbac.allows("owner", "state:read") === true &&
      wlIndex.indexOf('pathname === "/api/watchlist"') > 0 &&
      wlIndex.indexOf('refuses(req, res, "state:read")') > 0 &&
      wlIndex.indexOf("store.watchList(") > 0 &&
      wlIndex.indexOf("store.watchAdd(") > 0 &&
      wlIndex.indexOf("store.watchRemove(") > 0 &&
      wlIndex.indexOf("store.watchReading(") > 0 &&
      wlStore.indexOf("watchList: watchList") > 0 &&
      wlStore.indexOf("watchAdd: guarded(watchAdd)") > 0 &&
      wlStore.indexOf("watchRemove: guarded(watchRemove)") > 0 &&
      wlStore.indexOf("watchReading: guarded(watchReading)") > 0 &&
      wlStore.indexOf("watchlist.list(") > 0 &&
      wlStore.indexOf("watchlist.add(") > 0 &&
      wlStore.indexOf("watchlist.remove(") > 0 &&
      wlStore.indexOf("watchlist.reading(") > 0 &&
      wlStore.indexOf("await watchlist.attach(pool)") > 0 &&
      wlStore.indexOf("await watchlist.attach(null)") > 0 &&
      wlStore.indexOf('parties.list({ role: "system" })') > 0 &&
      wlStore.indexOf("listings.everyListing()") > 0 &&
      wlStore.indexOf("markets.every()") > 0 &&
      wlPage.indexOf("/api/watchlist") > 0 &&
      wlPage.indexOf("id='wlForm'") > 0 &&
      wlPage.indexOf("wlOut()") > 0 &&
      wlPage.indexOf('roomLoadButton("wl-load"') > 0 &&
      wlPage.indexOf("wl-remove|") > 0 &&
      wlPage.indexOf("wl-read|") > 0 &&
      wlPage.indexOf("wlReasonIn") > 0 &&
      wlPage.indexOf("wlHint") > 0 &&
      wlPage.indexOf('wlTitle: "Local market watch list"') > 0 &&
      wlPage.indexOf('wlTitle: "فهرست دیده‌بان بازار محلی"') > 0,
      wlPage.slice(0, 120));

    wl.forget();
  } catch (err) {
    ok("the watch list rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 90: the watch alert in the outbox — a new reading that finds new
   demand or a new gap in a watched market queues an internal alert and one
   outbox row on the internal channel for the owner's account, once for each
   market on each day with the day's own key, with no contact in the words and
   nothing sent ---- */
(async function () {
  let stage = "the rules";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlOutbox = require("../server/outbox.js");
    const wlBypass = require("../server/bypass.js");
    wl.forget();

    ok("the watch alert uses the internal channel of the one allowed list, the day's own key and the engine's gap reading",
      wl.CHANNEL === "internal" && wlOutbox.CHANNELS.indexOf(wl.CHANNEL) !== -1 &&
      wl.LEVEL === "info" && wl.KEY_PREFIX === "WATCH:" &&
      wl.keyOf("2026-04-10", "DE", "export") === "WATCH:2026-04-10:DE:export" &&
      wl.keyOf("2026-04-10", "DE", "export") !== wl.keyOf("2026-04-11", "DE", "export") &&
      wl.keyOf("2026-04-10", "DE", "export") !== wl.keyOf("2026-04-10", "DE", "import") &&
      wl.dayOf(Date.parse("2026-04-10T10:00:00.000Z")) === "2026-04-10" &&
      wlMod.indexOf('require("./outbox.js")') > 0 &&
      wlMod.indexOf("discovery.gapsOf(") > 0);

    stage = "the words";
    const wlWords = wl.wordsFor({ country: "DE", path: "export" });
    const wlScan = wlBypass.scan({ text: [wlWords.fa, wlWords.en] });
    ok("the words of the alert name the country and the path and carry no way to reach anyone",
      wlWords.en.indexOf("DE") >= 0 && wlWords.en.indexOf("export") >= 0 &&
      wlWords.fa.indexOf("DE") >= 0 && wlWords.fa.indexOf("صادرات") >= 0 &&
      wlScan.held === false && wlScan.flags.email === false &&
      wlScan.flags.phone === false && wlScan.flags.link === false &&
      wlScan.flags.handle === false && wlScan.flags.qr === false &&
      wlScan.flags.logo === false && wlScan.flags.price === false,
      JSON.stringify([wlWords, wlScan.flags]).slice(0, 240));

    const wlAlert = wl.alertOf({ country: "DE", path: "export", day: "2026-04-10",
      accountId: "USR-OWNER" });
    const wlScanAlert = wlBypass.scan({ text: [wlAlert.fa, wlAlert.en] });
    ok("the alert is internal, on the owner's account, tied to its market and day, and carries no contact",
      wlAlert.level === "info" && wlAlert.channel === "internal" &&
      wlAlert.ownerId === "USR-OWNER" && wlAlert.done === false &&
      wlAlert.ref === "watch:DE:export:2026-04-10" &&
      wlAlert.en.indexOf("DE") >= 0 && wlAlert.fa.indexOf("DE") >= 0 &&
      wlScanAlert.held === false,
      JSON.stringify(wlAlert).slice(0, 240));
    const wlQueueDoc = { alerts: [], outbox: [] };
    const wlQueued = wlOutbox.queue(wlQueueDoc, wl.outboxOf({ key: "WATCH:2026-04-10:DE:export",
      accountId: "USR-OWNER", country: "DE", path: "export", day: "2026-04-10" }, 5000));
    const wlQueuedRow = (wlQueued && wlQueued.entry) || {};
    ok("the outbox row waits on the internal channel for the owner's account with the day's own key and no contact",
      wlQueued.ok === true && wlQueuedRow.channel === "internal" &&
      wlQueuedRow.to === "USR-OWNER" && wlQueuedRow.status === "queued" &&
      wlQueuedRow.idempotencyKey === "WATCH:2026-04-10:DE:export" &&
      wlQueuedRow.body === wlAlert.en && wlQueuedRow.body.indexOf("@") === -1,
      JSON.stringify(wlQueuedRow).slice(0, 240));

    stage = "the reading";
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlBase = {
      parties: [], listings: [], markets: [], outbox: [],
      requests: [
        { id: "REQ-W1", status: "received", product: "Pistachio kernels", qty: "20 tons",
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlAdd = await wl.add({ country: "DE", path: "export" }, wlOwner, wlBase);
    const wlRow = wlAdd.watch || {};
    const wlMore = Object.assign({}, wlBase, {
      requests: wlBase.requests.concat([
        { id: "REQ-W2", status: "received", product: "Pistachio kernels", qty: 5,
          unit: "t", destCountry: "DE", path: "export" }
      ])
    });
    const wlReadOut = await wl.reading({ id: wlRow.id }, wlOwner, wlMore);
    const wlPlans = Array.isArray(wlReadOut.alerts) ? wlReadOut.alerts : [];
    const wlDay = wl.dayOf(wlReadOut.at);
    ok("a new reading that finds new demand queues one internal alert and one outbox row for the owner's account",
      wlAdd.ok === true && wlReadOut.ok === true && wlReadOut.updated === 1 &&
      wlPlans.length === 1 && wlPlans[0].key === "WATCH:" + wlDay + ":DE:export" &&
      wlPlans[0].day === wlDay && wlPlans[0].country === "DE" &&
      wlPlans[0].path === "export" && wlPlans[0].accountId === "USR-OWNER" &&
      wlPlans[0].watchId === wlRow.id &&
      wlPlans[0].alert && wlPlans[0].alert.channel === "internal" &&
      wlPlans[0].alert.ownerId === "USR-OWNER" &&
      wlPlans[0].alert.ref === "watch:DE:export:" + wlDay &&
      wlPlans[0].outbox && wlPlans[0].outbox.channel === "internal" &&
      wlPlans[0].outbox.to === "USR-OWNER" &&
      wlPlans[0].outbox.key === wlPlans[0].key &&
      JSON.stringify(wlPlans[0]).indexOf("@") === -1,
      JSON.stringify(wlPlans).slice(0, 260));

    const wlSame = Object.assign({}, wlMore, {
      requests: wlMore.requests.concat([
        { id: "REQ-W3", destCountry: "DE", path: "export", qty: 2 }
      ]),
      outbox: [{ id: "OUT-1", idempotencyKey: wlPlans[0].key, status: "queued" }]
    });
    const wlOnce = await wl.reading({ id: wlRow.id }, wlOwner, wlSame);
    const wlOncePlans = Array.isArray(wlOnce.alerts) ? wlOnce.alerts : [];
    const wlFailedRead = await wl.reading({ id: wlRow.id }, wlOwner,
      Object.assign({}, wlSame, {
        requests: wlSame.requests.concat([
          { id: "REQ-W4", destCountry: "DE", path: "export", qty: 3 }
        ]),
        outbox: [{ id: "OUT-0", idempotencyKey: wlPlans[0].key, status: "failed" }]
      }));
    const wlFailedPlans = Array.isArray(wlFailedRead.alerts) ? wlFailedRead.alerts : [];
    ok("each market is queued once on each day: the day's key already queued queues no second alert, and a failed row is not a queued one",
      wlOnce.ok === true && wlOnce.updated === 1 && wlOncePlans.length === 0 &&
      wlFailedRead.ok === true && wlFailedPlans.length === 1 &&
      wlFailedPlans[0].key === wlPlans[0].key,
      JSON.stringify([wlOncePlans.length, wlFailedPlans.length]).slice(0, 200));
    const wlQuiet = await wl.reading({ id: wlRow.id }, wlOwner, wlSame);
    ok("a reading with nothing new queues no alert",
      wlQuiet.ok === true && Array.isArray(wlQuiet.alerts) && wlQuiet.alerts.length === 0,
      JSON.stringify(wlQuiet.alerts).slice(0, 120));

    stage = "the new gap";
    const wlGapBase = {
      parties: [{ id: "SUP-FR", kind: "supplier", status: "verified", country: "FR" }],
      requests: [{ id: "REQ-FR", status: "received", product: "Pistachio kernels", qty: 4,
        destCountry: "FR", path: "import" }],
      listings: [{ id: "LST-FR", status: "published", country: "FR", path: "import",
        product: "Pistachio kernels" }],
      markets: [], outbox: []
    };
    const wlFr = await wl.add({ country: "FR", path: "import" }, wlOwner, wlGapBase);
    const wlFrRead = await wl.reading({ id: wlFr.watch.id }, wlOwner,
      Object.assign({}, wlGapBase, { listings: [] }));
    const wlFrPlans = Array.isArray(wlFrRead.alerts) ? wlFrRead.alerts : [];
    ok("a gap that appears in a watched market since the previous reading queues its alert too",
      wlFr.ok === true && wlFr.watch.previous.gap === null &&
      wlFrRead.ok === true && wlFrPlans.length === 1 &&
      wlFrPlans[0].key === "WATCH:" + wl.dayOf(wlFrRead.at) + ":FR:import" &&
      wlFrPlans[0].alert && wlFrPlans[0].alert.ref ===
        "watch:FR:import:" + wl.dayOf(wlFrRead.at),
      JSON.stringify(wlFrPlans).slice(0, 240));

    stage = "the store and the route";
    const wlStore = wlRead("server/store.js");
    const wlIndex = wlRead("server/index.js");
    ok("the reading in the store queues the alert and the outbox row in one change, and nothing is sent by it",
      wlStore.indexOf("plan.alert") > 0 &&
      wlStore.indexOf("plan.outbox") > 0 &&
      wlStore.indexOf("outbox.queue(draft,") > 0 &&
      wlStore.indexOf('applyAction(draft, Object.assign({ type: "alert-create" }') > 0 &&
      wlStore.indexOf('action: "watch.alert"') > 0 &&
      wlStore.indexOf('source: "watchlist"') > 0 &&
      wlStore.indexOf("source.outbox = outboxRows()") > 0 &&
      wlStore.indexOf("changeWith(") > 0 &&
      wlIndex.indexOf("store.watchReading(wlShared)") > 0);
    wl.forget();
  } catch (err) {
    ok("the watch alert rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 91: the periodic watch summary — a reading of every market on
   the watch list for a range of days, with the cases of the range, their
   quantity, the engine's gap now and the written reasons, with totals and a
   CSV, and no identity ---- */
(function () {
  let stage = "the rules";
  try {
    const ws = require("../server/watchsummary.js");
    const wsFs = require("fs");
    const wsPath = require("path");
    const wsRead = function (name) {
      return wsFs.readFileSync(wsPath.join(__dirname, "..", name), "utf8");
    };
    const wsMod = wsRead("server/watchsummary.js");
    const wsRbac = require("../server/rbac.js");

    ok("the watch summary names its own report, its two keys, its header and its bound",
      ws.REPORT === "watch-period" && ws.GROUP.join(",") === "country,path" &&
      ws.CSV_HEAD.join(",") === "country,path,newCases,newQty,gap,missing" &&
      ws.KEEP === 200 &&
      ws.dayOf("2026-04-10") === "2026-04-10" && ws.dayOf("2026-02-30") === "" &&
      wsMod.indexOf('require("./watchlist.js")') > 0 &&
      wsMod.indexOf("watchlist.gapAt(") > 0 &&
      wsMod.indexOf('require("./taxonomy.js")') > 0);

    stage = "the range and the right";
    const wsOwner = { role: "owner", id: "USR-OWNER" };
    const wsNobody = { role: "nobody", id: "USR-NONE" };
    const wsAt = Date.parse("2026-04-10T10:00:00.000Z");
    const wsOld = Date.parse("2026-03-01T10:00:00.000Z");
    const wsSources = {
      parties: [], listings: [], markets: [],
      watches: [
        { id: "WCH-1", country: "DE", path: "export" },
        { id: "WCH-2", country: "FR", path: "import" }
      ],
      requests: [
        { id: "REQ-R1", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: wsAt, updatedAt: wsAt },
        { id: "REQ-R2", status: "received", product: "Pistachio kernels", qty: "10 tons",
          destCountry: "DE", path: "export", createdAt: wsOld, updatedAt: wsOld },
        { id: "REQ-R3", status: "received", product: "Pistachio kernels", qty: 2,
          destCountry: "DE", path: "export", createdAt: wsAt, updatedAt: wsAt },
        { id: "REQ-R4", status: "received", product: "Pistachio kernels", qty: 7,
          destCountry: "IR", path: "export", createdAt: wsAt, updatedAt: wsAt }
      ]
    };
    const wsMissing = ws.read({ from: "2026-04-11" }, wsSources, wsOwner);
    const wsBadDay = ws.read({ from: "2026-04-10", to: "2026-02-30" }, wsSources, wsOwner);
    const wsBack = ws.read({ from: "2026-04-11", to: "2026-04-10" }, wsSources, wsOwner);
    const wsDenied = ws.read({ from: "2026-04-10", to: "2026-04-10" }, wsSources, wsNobody);
    ok("a range that is not two real days, or whose end is before its start, is 400, and a role without state:read is 403",
      wsMissing.status === 400 && wsBadDay.status === 400 && wsBack.status === 400 &&
      wsDenied.status === 403 && wsDenied.permission === "state:read",
      JSON.stringify([wsMissing.status, wsBadDay.status, wsBack.status, wsDenied.status]));

    const wsOut = ws.read({ from: "2026-04-10", to: "2026-04-10" }, wsSources, wsOwner);
    const wsRowDE = (wsOut.rows || []).filter(function (one) {
      return one.country === "DE" && one.path === "export";
    })[0] || null;
    const wsRowFR = (wsOut.rows || []).filter(function (one) {
      return one.country === "FR" && one.path === "import";
    })[0] || null;
    const wsText = JSON.stringify(wsOut);
    ok("for every watched market the summary counts the cases of the range, the quantity, the gap now and the written reasons, with totals and no identity",
      wsOut.ok === true && wsOut.report === "watch-period" &&
      wsOut.from === "2026-04-10" && wsOut.to === "2026-04-10" && wsOut.days === 1 &&
      wsOut.rows.length === 2 &&
      Boolean(wsRowDE) && wsRowDE.newCases === 2 && wsRowDE.newQty === 7 &&
      wsRowDE.gap && wsRowDE.gap.side === "buyer" &&
      wsRowDE.gap.missing.indexOf("buyer") >= 0 &&
      Array.isArray(wsRowDE.reasons) &&
      wsRowDE.reasons.some(function (one) { return one.indexOf("2 new cases") >= 0; }) &&
      wsRowDE.reasons.some(function (one) { return one.indexOf("no verified buyer") >= 0; }) &&
      Boolean(wsRowFR) && wsRowFR.newCases === 0 && wsRowFR.newQty === 0 &&
      wsRowFR.gap === null &&
      wsRowFR.reasons.some(function (one) { return one.indexOf("no gap is open") >= 0; }) &&
      wsOut.totals.newCases === 2 && wsOut.totals.newQty === 7 &&
      wsOut.totals.gaps === 1 && wsOut.totals.rows === 2 &&
      wsText.indexOf('"partyId"') === -1 && wsText.indexOf('"caseId"') === -1 &&
      wsText.indexOf('"company"') === -1 && wsText.indexOf("REQ-R1") === -1 &&
      wsText.indexOf("REQ-R4") === -1 && wsText.indexOf("WCH-1") === -1,
      JSON.stringify([wsOut.totals, wsRowDE && wsRowDE.newCases,
        wsRowDE && wsRowDE.newQty]).slice(0, 240));

    stage = "the CSV";
    const wsCsv = ws.csv(wsOut);
    const wsLines = wsCsv.split("\n");
    ok("the CSV is the same rows with the header and one line per market, the gap and the missing sides, and no identity",
      wsCsv.indexOf("\uFEFF") === 0 &&
      wsLines[0] === "\uFEFFcountry,path,newCases,newQty,gap,missing" &&
      wsLines[1] === "DE,export,2,7,buyer,buyer listing" &&
      wsLines[2] === "FR,import,0,0,," &&
      wsLines.length === 4 &&
      wsCsv.indexOf("REQ-R1") === -1 && wsCsv.indexOf("WCH-1") === -1,
      wsCsv.slice(0, 200));

    stage = "the route";
    const wsIndex = wsRead("server/index.js");
    const wsStore = wsRead("server/store.js");
    ok("the watch summary is a route with the right of the watch list, the store hands it the watched markets and the document, and nothing is sent by it",
      wsRbac.permissionFor("GET", "/api/watch-summary") === "state:read" &&
      wsRbac.allows("sales", "state:read") === true &&
      wsRbac.allows("supplier", "state:read") === true &&
      wsIndex.indexOf('pathname === "/api/watch-summary"') > 0 &&
      wsIndex.indexOf('refuses(req, res, "state:read")') > 0 &&
      wsIndex.indexOf("store.watchSummaryRead(") > 0 &&
      wsIndex.indexOf('require("./watchsummary.js")') > 0 &&
      wsIndex.indexOf("wsRules.csv(") > 0 &&
      wsStore.indexOf("watchSummaryRead: watchSummaryRead") > 0 &&
      wsStore.indexOf("watchsummary.read(") > 0 &&
      wsStore.indexOf("await watchlist.every()") > 0 &&
      wsStore.indexOf("parties: source.parties, requests: source.requests") > 0 &&
      wsStore.indexOf('parties.list({ role: "system" })') > 0);
  } catch (err) {
    ok("the watch summary rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 92: the export and the import of the watch list — the owner
   exports the watched markets as a CSV file and imports a text of markets,
   one a line, with the same rules of two-letter country and four paths; a
   bad line is 400 naming its line and imports nothing, an existing market
   is not put on again and is counted, and a new market is saved with its
   previous reading ---- */
(async function () {
  let stage = "the export";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlIndex = wlRead("server/index.js");
    const wlStore = wlRead("server/store.js");
    wl.forget();

    const wlCsv = wl.csv([
      { id: "WCH-2", country: "DE", path: "import" },
      { id: "WCH-1", country: "DE", path: "export" },
      { id: "WCH-3", country: "IR", path: "service" }
    ]);
    const wlCsvLines = wlCsv.split("\n");
    ok("the export is a CSV of the watched markets with the header and the markets sorted, and no identity",
      wlCsv.indexOf("\uFEFF") === 0 &&
      wlCsvLines[0] === "\uFEFFcountry,path,note" &&
      wlCsvLines[1] === "DE,export," && wlCsvLines[2] === "DE,import," &&
      wlCsvLines[3] === "IR,service," && wlCsvLines.length === 5 &&
      wl.csv([]) === "\uFEFFcountry,path,note\n",
      wlCsv.slice(0, 120));

    stage = "the lines";
    const wlHead = wl.linesOf("\uFEFFcountry,path\nDE,export\n\nFR,import\n");
    const wlBadCountry = wl.linesOf("country,path\nDE,export\nGermany,import\nIR,export\n");
    const wlBadPath = wl.linesOf("DE,space\n");
    const wlBadCols = wl.linesOf("DE,export\nDE\n");
    ok("each line is a two-letter country and one of the four trade paths, the header is skipped, and a bad line is 400 naming its line",
      wlHead.ok === true && wlHead.lines.length === 2 &&
      wlHead.lines[0].country === "DE" && wlHead.lines[0].path === "export" &&
      wlHead.lines[0].line === 2 && wlHead.lines[1].line === 4 &&
      wlBadCountry.ok === false && wlBadCountry.status === 400 &&
      wlBadCountry.line === 3 && wlBadCountry.error.indexOf("line 3") >= 0 &&
      wlBadPath.ok === false && wlBadPath.status === 400 &&
      wlBadPath.line === 1 && wlBadPath.error.indexOf("line 1") >= 0 &&
      wlBadCols.ok === false && wlBadCols.status === 400 &&
      wlBadCols.line === 2 && wlBadCols.error.indexOf("line 2") >= 0,
      JSON.stringify([wlHead.lines, wlBadCountry, wlBadPath, wlBadCols]).slice(0, 240));

    stage = "the import";
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlSources = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-I1", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "FR", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    await wl.add({ country: "DE", path: "export" }, wlOwner, wlSources);
    const wlDenied = await wl.importText({ text: "FR,import" }, wlSales, wlSources);
    const wlEmpty = await wl.importText({ text: "  " }, wlOwner, wlSources);
    const wlBad = await wl.importText(
      { text: "country,path\nFR,import\nGermany,export" }, wlOwner, wlSources);
    const wlBefore = await wl.every();
    const wlImported = await wl.importText(
      { text: "country,path\nDE,export\nFR,import\nDE,export\n\nIR,service\n" },
      wlOwner, wlSources);
    const wlAfter = await wl.every();
    const wlNewFR = (wlAfter || []).filter(function (one) {
      return one && one.country === "FR" && one.path === "import";
    })[0] || null;
    ok("the import adds the new markets with their previous reading, counts the existing markets without a second row, and a bad line is 400 with nothing imported",
      wlDenied.status === 403 && wlEmpty.status === 400 &&
      wlBad.ok === false && wlBad.status === 400 && wlBad.line === 3 &&
      String(wlBad.error || "").indexOf("line 3") >= 0 &&
      wlBefore.length === 1 &&
      wlImported.ok === true && wlImported.added === 2 &&
      wlImported.existing === 2 && wlImported.ids.length === 2 &&
      wlAfter.length === 3 && Boolean(wlNewFR) &&
      wlNewFR.reading && wlNewFR.reading.cases === 1 && wlNewFR.reading.qty === 4 &&
      Array.isArray(wlImported.audit) && wlImported.audit.length === 2 &&
      wlImported.audit[0].action === "watch.import" &&
      wlImported.audit[0].recordTable === "watches" &&
      wlImported.markets.some(function (one) {
        return one && one.country === "DE" && one.status === "existing";
      }),
      JSON.stringify([wlDenied.status, wlBad.line, wlImported.added,
        wlImported.existing, wlAfter.length]).slice(0, 200));

    stage = "the route";
    ok("the export and the import are the watch list route: a CSV file with state:read, an owner import, and the store keeps the imported rows",
      wlIndex.indexOf('wlFormat !== "json" && wlFormat !== "csv"') > 0 &&
      wlIndex.indexOf("wlRules.csv(") > 0 &&
      wlIndex.indexOf("irx-watch-list.csv") > 0 &&
      wlIndex.indexOf('wlAction !== "import"') > 0 &&
      wlIndex.indexOf("store.watchImport(wlShared)") > 0 &&
      wlIndex.indexOf('refuses(req, res, "state:read")') > 0 &&
      wlStore.indexOf("watchImport: guarded(watchImport)") > 0 &&
      wlStore.indexOf("watchlist.importText(") > 0);
    wl.forget();
  } catch (err) {
    ok("the watch export and import rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 93: the history of the readings of each watch — every new
   reading keeps the previous reading it replaced in the market's own history
   (newest first, at most ten, with the day, the cases and the quantity and
   no identity); the list row beside its previous reading gives that history
   so the demand trend is seen; taking the market off takes its history with
   it, and the history lives in the same record ---- */
(async function () {
  let stage = "the rules";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();

    const wlMany = [];
    for (let i = 0; i < 12; i += 1) {
      wlMany.push({ at: Date.parse("2026-04-01T00:00:00.000Z") + i * 86400000,
        cases: i + 1, qty: (i + 1) * 2 });
    }
    const wlNorm = wl.historyOf({ history: wlMany });
    ok("the history of a market keeps the last ten previous readings, newest first, with their day, cases and quantity and no identity",
      wl.HISTORY === 10 && wlNorm.length === 10 &&
      wlNorm[0].day === "2026-04-01" && wlNorm[0].cases === 1 && wlNorm[0].qty === 2 &&
      wlNorm[9].day === "2026-04-10" && wlNorm[9].cases === 10 &&
      wlNorm[9].qty === 20 &&
      JSON.stringify(wlNorm).indexOf("@") === -1 &&
      wlMod.indexOf("const HISTORY = 10;") > 0 &&
      wlMod.indexOf("record.history = pushHistory(record, before);") > 0 &&
      wlMod.indexOf("history: historyOf(record)") > 0 &&
      wlPage.indexOf("function wlTrend(one)") > 0 &&
      wlPage.indexOf("wlTrend(one)") > 0 &&
      wlPage.indexOf("one.history") > 0,
      JSON.stringify(wlNorm.slice(0, 2)).slice(0, 200));

    stage = "the reading";
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlBase = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-H1", status: "received", product: "Pistachio kernels", qty: 20,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlAdd = await wl.add({ country: "DE", path: "export" }, wlOwner, wlBase);
    const wlRow = wlAdd.watch || {};
    const wlFresh = await wl.list({}, wlOwner, wlBase);
    const wlFreshRow = (wlFresh.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    const wlMore = Object.assign({}, wlBase, {
      requests: wlBase.requests.concat([
        { id: "REQ-H2", status: "received", product: "Pistachio kernels", qty: 5,
          unit: "t", destCountry: "DE", path: "export" }
      ])
    });
    const wlReadOut = await wl.reading({ id: wlRow.id }, wlOwner, wlMore);
    const wlAfter = await wl.list({}, wlOwner, wlMore);
    const wlAfterRow = (wlAfter.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    const wlHist = Array.isArray(wlAfterRow && wlAfterRow.history)
      ? wlAfterRow.history : [];
    ok("a new reading keeps the previous reading it replaced in the market's history, and the list row gives it beside its previous reading",
      wlAdd.ok === true && wlReadOut.ok === true && wlReadOut.updated === 1 &&
      Boolean(wlFreshRow) && Array.isArray(wlFreshRow.history) &&
      wlFreshRow.history.length === 0 &&
      Boolean(wlAfterRow) && wlHist.length === 1 &&
      wlHist[0].cases === 1 && wlHist[0].qty === 20 &&
      wlHist[0].at === wlRow.previous.at &&
      wlHist[0].day === wl.dayOf(wlRow.previous.at) &&
      wlAfterRow.previous.cases === 2 && wlAfterRow.previous.qty === 25 &&
      wlAfterRow.history[0].cases !== wlAfterRow.previous.cases &&
      JSON.stringify(wlAfterRow.history).indexOf("REQ-") === -1,
      JSON.stringify(wlHist).slice(0, 200));

    stage = "the trend";
    for (let i = 0; i < 11; i += 1) {
      await wl.reading({ id: wlRow.id }, wlOwner, wlMore);
    }
    const wlTrend = await wl.list({}, wlOwner, wlMore);
    const wlTrendRow = (wlTrend.watches || []).filter(function (one) {
      return one && one.id === wlRow.id;
    })[0] || null;
    const wlTrendList = Array.isArray(wlTrendRow && wlTrendRow.history)
      ? wlTrendRow.history : [];
    const wlTrendText = JSON.stringify(wlTrendRow || {});
    ok("the history keeps at most ten previous readings, newest first, and carries no identity",
      wlTrendList.length === 10 &&
      wlTrendList.every(function (one) {
        return one && Number(one.cases) >= 0 && Number(one.qty) >= 0 &&
          String(one.day || "").length === 10;
      }) &&
      wlTrendList[0].cases === 2 && wlTrendList[0].qty === 25 &&
      wlTrendText.indexOf('"partyId"') === -1 &&
      wlTrendText.indexOf('"caseId"') === -1 &&
      wlTrendText.indexOf('"company"') === -1,
      JSON.stringify(wlTrendList.slice(0, 2)).slice(0, 200));

    stage = "the removal";
    const wlRemove = await wl.remove({ id: wlRow.id,
      reason: "the history check is done" }, wlOwner);
    const wlGone = await wl.every();
    const wlAgain = await wl.add({ country: "DE", path: "export" }, wlOwner, wlMore);
    const wlAgainList = await wl.list({}, wlOwner, wlMore);
    const wlAgainRow = (wlAgainList.watches || []).filter(function (one) {
      return one && one.id === wlAgain.watch.id;
    })[0] || null;
    ok("taking the market off takes its history with it, and a market put on again starts with no history",
      wlRemove.ok === true && wlGone.length === 0 &&
      wlAgain.ok === true && String(wlAgain.watch.id || "").indexOf("WCH-") === 0 &&
      wlAgain.watch.id !== wlRow.id &&
      Boolean(wlAgainRow) && Array.isArray(wlAgainRow.history) &&
      wlAgainRow.history.length === 0 &&
      wlAgainRow.previous.cases === 2 && wlAgainRow.previous.qty === 25,
      JSON.stringify(wlAgainRow && wlAgainRow.history).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch history rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 94: the new-gap view of the watch list — the server's filter
   keeps only the markets whose gap is new or whose missing side changed
   since the previous reading, with the written reasons, the new demand and
   the missing side now; a market with no new gap is not in this view, the
   filter runs in the server and the answer carries no identity ---- */
(async function () {
  let stage = "the filter";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();

    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlBase = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-G1", status: "received", product: "Pistachio kernels", qty: 20,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    await wl.add({ country: "DE", path: "export" }, wlOwner, wlBase);
    const wlBad = await wl.list({ gaps: "old" }, wlOwner, wlBase);
    const wlEmpty = await wl.list({ gaps: "new" }, wlOwner, wlBase);
    ok("the gaps filter is gaps=new — another value is 400 — and a market whose gap is not new is not in the view",
      wlBad.ok === false && wlBad.status === 400 && wlEmpty.ok === true &&
      wlEmpty.gaps === "new" && wlEmpty.count === 0 &&
      Array.isArray(wlEmpty.watches) && wlEmpty.watches.length === 0,
      JSON.stringify([wlBad.status, wlEmpty.count]).slice(0, 200));

    stage = "the new demand";
    const wlMore = Object.assign({}, wlBase, {
      requests: wlBase.requests.concat([
        { id: "REQ-G2", status: "received", product: "Pistachio kernels", qty: 5,
          unit: "t", destCountry: "DE", path: "export" }
      ])
    });
    const wlDemandOnly = await wl.list({ gaps: "new" }, wlOwner, wlMore);
    ok("new demand alone without a new or changed gap keeps the market out of the view",
      wlDemandOnly.ok === true && wlDemandOnly.count === 0,
      JSON.stringify(wlDemandOnly.watches).slice(0, 200));

    stage = "the changed gap";
    const wlShelf = Object.assign({}, wlMore, {
      listings: [{ id: "LST-G1", status: "published", country: "DE", path: "export",
        product: "Pistachio kernels" }]
    });
    const wlView = await wl.list({ gaps: "new" }, wlOwner, wlShelf);
    const wlRow = (wlView.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const wlText = JSON.stringify(wlView);
    ok("a market whose missing side changed since the previous reading is in the view with its reasons, its new demand and its missing side now, and no identity",
      wlView.ok === true && wlView.count === 1 && wlView.gaps === "new" &&
      Boolean(wlRow) && wlRow.gapNew === true &&
      wlRow.gap && wlRow.gap.side === "buyer" &&
      Array.isArray(wlRow.gap.missing) && wlRow.gap.missing.indexOf("listing") === -1 &&
      wlRow.gap.missing.indexOf("buyer") >= 0 &&
      wlRow.new.cases === 1 && wlRow.new.qty === 5 &&
      Array.isArray(wlRow.reasons) &&
      wlRow.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wlText.indexOf('"partyId"') === -1 && wlText.indexOf('"caseId"') === -1 &&
      wlText.indexOf('"company"') === -1 && wlText.indexOf("REQ-G1") === -1,
      JSON.stringify(wlRow).slice(0, 260));

    stage = "the new gap";
    const wlFresh = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-G3", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "FR", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    await wl.add({ country: "FR", path: "import" }, wlOwner, wlFresh);
    const wlBoth = { parties: [], markets: [],
      requests: wlMore.requests.concat(wlFresh.requests),
      listings: wlShelf.listings };
    const wlNoNew = await wl.list({ gaps: "new" }, wlOwner, wlBoth);
    ok("a market with a gap at its previous reading and no change is not in the view either",
      wlNoNew.ok === true && wlNoNew.count === 1 &&
      (wlNoNew.watches || []).every(function (one) { return one.country === "DE"; }),
      JSON.stringify((wlNoNew.watches || []).map(function (one) {
        return one.country;
      })).slice(0, 120));
    const wlFrShelf = Object.assign({}, wlBoth, {
      listings: wlBoth.listings.concat([
        { id: "LST-G2", status: "published", country: "FR", path: "import",
          product: "Pistachio kernels" }
      ])
    });
    const wlTwo = await wl.list({ gaps: "new" }, wlOwner, wlFrShelf);
    const wlFrRow = (wlTwo.watches || []).filter(function (one) {
      return one && one.country === "FR" && one.path === "import";
    })[0] || null;
    const wlTwoText = JSON.stringify(wlTwo);
    ok("the gap whose missing side changed is in the view with its supplier side and its reason, and the view carries no identity",
      wlTwo.ok === true && wlTwo.count === 2 && Boolean(wlFrRow) &&
      wlFrRow.gapNew === true && wlFrRow.gap.side === "supplier" &&
      wlFrRow.gap.missing.indexOf("listing") === -1 &&
      wlFrRow.gap.missing.indexOf("supplier") >= 0 &&
      wlFrRow.new.cases === 0 &&
      wlFrRow.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wlTwoText.indexOf('"partyId"') === -1 &&
      wlTwoText.indexOf('"caseId"') === -1 &&
      wlTwoText.indexOf('"company"') === -1,
      JSON.stringify(wlFrRow).slice(0, 240));

    stage = "the route and the page";
    ok("the gaps view runs in the server and the page only asks for it",
      wlIndex.indexOf('url.searchParams.get("gaps")') > 0 &&
      wlIndex.indexOf('gaps: String(url.searchParams.get("gaps") || "").trim()') > 0 &&
      wlPage.indexOf("data-room-act='wl-gaps'") > 0 &&
      wlPage.indexOf("/api/watchlist?gaps=new") > 0 &&
      wlPage.indexOf("wlGapsNone") > 0 &&
      wlPage.indexOf("wlGaps:") > 0);
    wl.forget();
  } catch (err) {
    ok("the watch gaps view rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 95: the country filter of the watch list — the server's filter
   keeps only the markets of that two-letter country, a country that is not
   two letters is 400, the country filter and the gaps filter work together,
   and the answer carries no identity; the page has the country filter form
   and its own empty text ---- */
(async function () {
  let stage = "the filter";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();

    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlNoSources = { parties: [], listings: [], markets: [], requests: [] };
    await wl.add({ country: "DE", path: "export" }, wlOwner, wlNoSources);
    await wl.add({ country: "DE", path: "import" }, wlOwner, wlNoSources);
    await wl.add({ country: "FR", path: "import" }, wlOwner, wlNoSources);

    const wlBadName = await wl.list({ country: "Germany" }, wlOwner, wlNoSources);
    const wlBadShort = await wl.list({ country: "D" }, wlOwner, wlNoSources);
    ok("the country filter is two letters — another value is 400 — and the rule is kept in the server",
      wlBadName.ok === false && wlBadName.status === 400 &&
      wlBadShort.ok === false && wlBadShort.status === 400 &&
      wlMod.indexOf("const country = upper(body.country, 60);") > 0 &&
      wlMod.indexOf('error: "the country filter is two letters: IR, DE…"') > 0,
      JSON.stringify([wlBadName.status, wlBadShort.status]).slice(0, 200));

    stage = "the country";
    const wlDe = await wl.list({ country: "de" }, wlOwner, wlNoSources);
    const wlOm = await wl.list({ country: "OM" }, wlOwner, wlNoSources);
    const wlDeText = JSON.stringify(wlDe);
    ok("only the markets of the country are in the view, with the country in the answer and no identity",
      wlDe.ok === true && wlDe.count === 2 && wlDe.country === "DE" &&
      Array.isArray(wlDe.watches) && wlDe.watches.length === 2 &&
      wlDe.watches.every(function (one) {
        return one && one.country === "DE" && one.gap === null &&
          one.gapNew === false;
      }) &&
      wlDe.watches.some(function (one) { return one.path === "export"; }) &&
      wlDe.watches.some(function (one) { return one.path === "import"; }) &&
      wlOm.ok === true && wlOm.count === 0 && wlOm.country === "OM" &&
      Array.isArray(wlOm.watches) && wlOm.watches.length === 0 &&
      wlDeText.indexOf('"partyId"') === -1 && wlDeText.indexOf('"caseId"') === -1 &&
      wlDeText.indexOf('"company"') === -1,
      JSON.stringify([wlDe.count, wlOm.count]).slice(0, 200));

    stage = "both filters";
    const wlDemand = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-C1", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-C2", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "FR", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlBoth = await wl.list({ gaps: "new" }, wlOwner, wlDemand);
    const wlFrOnly = await wl.list({ gaps: "new", country: "FR" }, wlOwner, wlDemand);
    const wlDeOnly = await wl.list({ gaps: "new", country: "DE" }, wlOwner, wlDemand);
    const wlBothNone = await wl.list({ gaps: "new", country: "OM" }, wlOwner, wlDemand);
    const wlDeAll = await wl.list({ country: "DE" }, wlOwner, wlDemand);
    const wlFrRow = (wlFrOnly.watches || []).filter(function (one) {
      return one && one.country === "FR" && one.path === "import";
    })[0] || null;
    const wlDeRow = (wlDeOnly.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const wlDeImport = (wlDeAll.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    const wlFrText = JSON.stringify(wlFrOnly);
    ok("the country filter and the gaps filter work together — each keeps its own market and the answer carries no identity",
      wlBoth.ok === true && wlBoth.count === 2 && wlBoth.gaps === "new" &&
      wlBoth.country === "" &&
      wlFrOnly.ok === true && wlFrOnly.count === 1 && wlFrOnly.gaps === "new" &&
      wlFrOnly.country === "FR" && Boolean(wlFrRow) && wlFrRow.gapNew === true &&
      wlFrRow.gap && wlFrRow.gap.side === "supplier" &&
      wlDeOnly.ok === true && wlDeOnly.count === 1 && wlDeOnly.country === "DE" &&
      Boolean(wlDeRow) && wlDeRow.gapNew === true && wlDeRow.gap &&
      wlDeRow.gap.side === "buyer" &&
      wlBothNone.ok === true && wlBothNone.count === 0 &&
      wlBothNone.country === "OM" &&
      wlDeAll.ok === true && wlDeAll.count === 2 && wlDeAll.country === "DE" &&
      Boolean(wlDeImport) && wlDeImport.gapNew === false &&
      wlDeImport.gap === null &&
      wlFrText.indexOf("REQ-C1") === -1 && wlFrText.indexOf("REQ-C2") === -1 &&
      wlFrText.indexOf('"partyId"') === -1 && wlFrText.indexOf('"caseId"') === -1,
      JSON.stringify([wlBoth.count, wlFrOnly.count, wlDeOnly.count,
        wlDeAll.count]).slice(0, 200));

    stage = "the refused pair";
    const wlBadPairGaps = await wl.list({ gaps: "old", country: "DE" }, wlOwner, wlDemand);
    const wlBadPairCountry = await wl.list({ gaps: "new", country: "Germany" }, wlOwner, wlDemand);
    ok("a bad gaps value and a bad country are both refused when the two filters are asked together",
      wlBadPairGaps.ok === false && wlBadPairGaps.status === 400 &&
      wlBadPairCountry.ok === false && wlBadPairCountry.status === 400,
      JSON.stringify([wlBadPairGaps.status, wlBadPairCountry.status]).slice(0, 120));

    stage = "the route and the page";
    ok("the route passes the country filter to the store and the page asks for it with its own empty text",
      wlIndex.indexOf('url.searchParams.get("country")') > 0 &&
      wlIndex.indexOf('country: String(url.searchParams.get("country") || "").trim()') > 0 &&
      wlPage.indexOf("id='wlFilterForm'") > 0 &&
      wlPage.indexOf("wlFilterCountryIn") > 0 &&
      wlPage.indexOf('"?country=" + encodeURIComponent(wlFilterCountry)') > 0 &&
      wlPage.indexOf('d.country ? t("wlCountryNone")') > 0 &&
      wlPage.indexOf("wlCountryNone:") > 0 &&
      wlPage.indexOf("wlCountryShow:") > 0 &&
      wlPage.indexOf("data-room-act='wl-gaps'") > 0);
    wl.forget();
  } catch (err) {
    ok("the watch country filter rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 96: the owner's note on each watched market — at most three
   hundred characters, kept in the same record (read back after a restart and
   carried beside the market in the list row and the CSV), with no email and
   no case id in it, and taking the market off takes its note too ---- */
(async function () {
  let stage = "the rules";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlIndex = wlRead("server/index.js");
    const wlStore = wlRead("server/store.js");
    wl.forget();

    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    const wlAdd = await wl.add({ country: "NL", path: "import" }, wlOwner, wlSources);
    const wlId = String((wlAdd.watch && wlAdd.watch.id) || "");
    const wlLong = await wl.note({ id: wlId, note: "x".repeat(301) }, wlOwner);
    const wlEmail = await wl.note({ id: wlId, note: "write to buyer@example.com" }, wlOwner);
    const wlCase = await wl.note({ id: wlId, note: "follow REQ-000005 this week" }, wlOwner);
    const wlNoId = await wl.note({ note: "no market named" }, wlOwner);
    const wlUnknown = await wl.note({ id: "WCH-NOPE", note: "unknown market" }, wlOwner);
    const wlDenied = await wl.note({ id: wlId, note: "a sales note" }, wlSales);
    ok("a note is at most 300 characters, carries no email and no case id, names its market and only the owner writes it",
      wlId.indexOf("WCH-") === 0 &&
      wlLong.ok === false && wlLong.status === 400 &&
      String(wlLong.error || "").indexOf("300") >= 0 &&
      wlEmail.ok === false && wlEmail.status === 400 &&
      wlCase.ok === false && wlCase.status === 400 &&
      wlNoId.ok === false && wlNoId.status === 400 &&
      wlUnknown.ok === false && wlUnknown.status === 404 &&
      wlDenied.ok === false && wlDenied.status === 403 &&
      wlMod.indexOf("const NOTE_MAX = 300;") > 0 &&
      wlMod.indexOf('entry("watch.note"') > 0 &&
      wlMod.indexOf('error: "a note is at most " + NOTE_MAX + " characters"') > 0 &&
      wlMod.indexOf("a note carries no email address: no @") > 0 &&
      wlMod.indexOf("a note carries no case id: no REQ-…") > 0,
      JSON.stringify([wlLong.status, wlEmail.status, wlCase.status,
        wlNoId.status, wlUnknown.status, wlDenied.status]).slice(0, 200));

    stage = "the saved note";
    const wlSaved = await wl.note({ id: wlId,
      note: "Demand grows after the harvest" }, wlOwner);
    const wlRow = await wl.load(wlId);
    const wlList = await wl.list({}, wlOwner, wlSources);
    const wlListRow = (wlList.watches || []).filter(function (one) {
      return one && one.id === wlId;
    })[0] || null;
    const wlListText = JSON.stringify(wlList);
    const wlCsv = wl.csv(wlList.watches);
    const wlCsvLines = wlCsv.split("\n");
    ok("the note is kept in the same record with the market, read back in the list row and the CSV beside that market, and carries no identity",
      wlSaved.ok === true && wlSaved.id === wlId &&
      wlSaved.note === "Demand grows after the harvest" &&
      wlSaved.watch && wlSaved.watch.note === "Demand grows after the harvest" &&
      Boolean(wlRow) && wlRow.note === "Demand grows after the harvest" &&
      wlRow.country === "NL" && wlRow.path === "import" &&
      Boolean(wlListRow) && wlListRow.note === "Demand grows after the harvest" &&
      wlListRow.country === "NL" &&
      wlListText.indexOf('"partyId"') === -1 &&
      wlListText.indexOf('"caseId"') === -1 &&
      wlListText.indexOf('"company"') === -1 &&
      wlListText.indexOf("@") === -1 &&
      wlCsvLines[0] === "\uFEFFcountry,path,note" &&
      wlCsvLines[1] === "NL,import,Demand grows after the harvest" &&
      wlSaved.audit && wlSaved.audit[0].action === "watch.note" &&
      wlSaved.audit[0].recordTable === "watches" &&
      wlSaved.audit[0].source === "watchlist" &&
      JSON.stringify(wlSaved.audit).indexOf("@") === -1,
      JSON.stringify([wlListRow, wlCsvLines[1]]).slice(0, 240));

    stage = "the change";
    const wlChange = await wl.note({ id: wlId,
      note: "Check, then call the office" }, wlOwner);
    const wlAfterChange = await wl.list({}, wlOwner, wlSources);
    const wlChangedRow = (wlAfterChange.watches || []).filter(function (one) {
      return one && one.id === wlId;
    })[0] || null;
    const wlQuotedCsv = wl.csv(wlAfterChange.watches).split("\n");
    ok("a note is rewritten in place and its comma is quoted in the CSV",
      wlChange.ok === true && wlChange.note === "Check, then call the office" &&
      Boolean(wlChangedRow) && wlChangedRow.note === "Check, then call the office" &&
      wlQuotedCsv[0] === "\uFEFFcountry,path,note" &&
      wlQuotedCsv[1] === 'NL,import,"Check, then call the office"',
      JSON.stringify(wlQuotedCsv.slice(0, 2)).slice(0, 200));

    stage = "the reading and the removal";
    const wlReadOut = await wl.reading({ id: wlId }, wlOwner, wlSources);
    const wlAfterRead = await wl.list({}, wlOwner, wlSources);
    const wlReadRow = (wlAfterRead.watches || []).filter(function (one) {
      return one && one.id === wlId;
    })[0] || null;
    const wlCleared = await wl.note({ id: wlId, note: "" }, wlOwner);
    const wlAfterClear = await wl.list({}, wlOwner, wlSources);
    const wlClearRow = (wlAfterClear.watches || []).filter(function (one) {
      return one && one.id === wlId;
    })[0] || null;
    const wlClearCsv = wl.csv(wlAfterClear.watches).split("\n");
    await wl.note({ id: wlId, note: "Taken off with its note" }, wlOwner);
    const wlRemove = await wl.remove({ id: wlId,
      reason: "the note check is done" }, wlOwner);
    const wlGone = await wl.every();
    const wlAgain = await wl.add({ country: "NL", path: "import" }, wlOwner, wlSources);
    const wlAgainList = await wl.list({}, wlOwner, wlSources);
    const wlAgainRow = (wlAgainList.watches || []).filter(function (one) {
      return one && one.id === wlAgain.watch.id;
    })[0] || null;
    ok("a new reading keeps the note, an empty note clears it, and taking the market off takes its note too",
      wlReadOut.ok === true && Boolean(wlReadRow) &&
      wlReadRow.note === "Check, then call the office" &&
      wlCleared.ok === true && wlCleared.note === "" &&
      Boolean(wlClearRow) && wlClearRow.note === "" &&
      wlClearCsv[1] === "NL,import," &&
      wlRemove.ok === true && wlGone.length === 0 &&
      wlAgain.ok === true && wlAgain.watch.note === "" &&
      Boolean(wlAgainRow) && wlAgainRow.note === "",
      JSON.stringify([wlReadRow && wlReadRow.note, wlClearRow && wlClearRow.note,
        wlClearCsv[1], wlAgainRow && wlAgainRow.note]).slice(0, 200));

    stage = "the route and the store";
    ok("the route takes the note action and the store keeps it in the watch record",
      wlIndex.indexOf('wlAction !== "note"') > 0 &&
      wlIndex.indexOf("store.watchNote(wlShared)") > 0 &&
      wlIndex.indexOf("a note names the market on the watch list: id") > 0 &&
      wlStore.indexOf("watchNote: guarded(watchNote)") > 0 &&
      wlStore.indexOf("watchlist.note(") > 0);
    wl.forget();
  } catch (err) {
    ok("the watch note rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 97: the weekly watch digest in the outbox — for each account
   with a watched market that has a new gap or new demand since its previous
   reading, one outbox row on the internal channel with the weekly key, the
   list of that week's markets and the reason of each, with no contact and no
   case id, once for each account in each week; a second run of the same week
   adds nothing ---- */
(function () {
  let stage = "the week";
  try {
    const wd = require("../server/watchdigest.js");
    const wdBypass = require("../server/bypass.js");
    const wdOutbox = require("../server/outbox.js");
    const wdRbac = require("../server/rbac.js");
    const wdFs = require("fs");
    const wdPath = require("path");
    const wdRead = function (name) {
      return wdFs.readFileSync(wdPath.join(__dirname, "..", name), "utf8");
    };
    const wdMod = wdRead("server/watchdigest.js");
    const wdIndex = wdRead("server/index.js");
    const wdStore = wdRead("server/store.js");
    const wdOwner = { role: "owner", id: "USR-OWNER" };
    const wdSales = { role: "sales", id: "USR-SALES" };

    ok("the week is the ISO week of the day on the UTC clock and the key is one week and one account",
      wd.CHANNEL === "internal" && wd.KEY_PREFIX === "WATCHWEEK:" && wd.KEEP === 200 &&
      wd.dayOf("2026-04-10") === "2026-04-10" && wd.dayOf("2026-02-30") === "" &&
      wd.weekOf("2026-04-06") === "2026-W15" && wd.weekOf("2026-04-12") === "2026-W15" &&
      wd.weekOf("2026-04-13") === "2026-W16" && wd.weekOf("2026-01-01") === "2026-W01" &&
      wd.weekOf("2025-12-29") === "2026-W01" && wd.weekOf("2027-01-01") === "2026-W53" &&
      wd.weekOf("2026-13-01") === "" &&
      wd.keyOf("2026-W15", "USR-A") === "WATCHWEEK:2026-W15:USR-A" &&
      wd.keyOf("2026-W15", "USR-A") !== wd.keyOf("2026-W16", "USR-A") &&
      wd.keyOf("2026-W15", "USR-A") !== wd.keyOf("2026-W15", "USR-B") &&
      wdMod.indexOf("function weekOf(") > 0 &&
      wdMod.indexOf('require("./watchlist.js")') > 0 &&
      wdMod.indexOf("watchlist.rowOf(record, rows)") > 0,
      JSON.stringify([wd.weekOf("2026-04-06"), wd.weekOf("2027-01-01")]).slice(0, 200));

    stage = "the scoped account and the bad day";
    const wdScoped = wd.read({ day: "2026-04-10" }, { watches: [] }, wdSales);
    const wdBadDay = wd.read({ day: "2026-02-30" }, { watches: [] }, wdOwner);
    ok("a scoped account reads no weekly digest and a day that is no date is 400",
      wdScoped.ok === false && wdScoped.status === 403 &&
      wdBadDay.ok === false && wdBadDay.status === 400,
      JSON.stringify([wdScoped.status, wdBadDay.status]));

    stage = "the digest rows";
    const wdWatches = [
      { id: "WCH-A1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-A2", country: "FR", path: "import", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-A3", country: "DE", path: "import", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-B1", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const wdSources = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-W1", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-W2", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-W3", status: "received", product: "Pistachio kernels", qty: 2,
          destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wdPlan = wd.read({ day: "2026-04-10" }, {
      watches: wdWatches, parties: wdSources.parties, requests: wdSources.requests,
      listings: wdSources.listings, markets: wdSources.markets, outbox: [] }, wdOwner);
    const wdRowA = (wdPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const wdRowB = (wdPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const wdPlanText = JSON.stringify(wdPlan);
    ok("each account with a watched market that has something new this week gets its own row with that week's markets and no case id",
      wdPlan.ok === true && wdPlan.channel === "internal" &&
      wdPlan.day === "2026-04-10" && wdPlan.week === "2026-W15" &&
      wdPlan.accounts === 2 && wdPlan.rows.length === 2 &&
      wdPlan.counts.accounts === 2 && wdPlan.counts.markets === 3 &&
      Boolean(wdRowA) && wdRowA.key === "WATCHWEEK:2026-W15:USR-A" &&
      wdRowA.queued === false && wdRowA.count === 2 &&
      wdRowA.markets.length === 2 &&
      wdRowA.markets.every(function (one) { return one.country === "DE"; }) &&
      wdRowA.markets[0].path === "export" && wdRowA.markets[1].path === "import" &&
      wdRowA.markets[0].newCases === 1 && wdRowA.markets[0].newQty === 5 &&
      wdRowA.markets[0].gapNew === true &&
      wdRowA.markets[0].reasons.indexOf("1 new case asks in this market since the previous reading") >= 0 &&
      wdRowA.markets[0].reasons.indexOf("5 more quantity is asked in this market since the previous reading") >= 0 &&
      wdRowA.markets[0].reasons.indexOf("a gap is open in this market and none was open at the previous reading") >= 0 &&
      wdRowA.markets[1].newCases === 1 && wdRowA.markets[1].newQty === 4 &&
      Boolean(wdRowB) && wdRowB.key === "WATCHWEEK:2026-W15:USR-B" &&
      wdRowB.count === 1 && wdRowB.markets[0].country === "OM" &&
      wdRowB.markets[0].path === "export" && wdRowB.markets[0].newCases === 1 &&
      wdRowB.markets[0].reasons[0] === "1 new case asks in this market since the previous reading" &&
      wdPlanText.indexOf("REQ-") === -1 && wdPlanText.indexOf("@") === -1 &&
      wdPlanText.indexOf('"email"') === -1 && wdPlanText.indexOf('"phone"') === -1,
      JSON.stringify(wdRowA && wdRowA.markets).slice(0, 240));

    stage = "the changed side";
    const wdMoved = wd.read({ day: "2026-04-10" }, {
      watches: [
        { id: "WCH-C1", country: "DE", path: "export", by: "USR-C",
          reading: { at: 1, cases: 1, qty: 5,
            gap: { side: "buyer", missing: ["buyer", "listing"] } } },
        { id: "WCH-C2", country: "FR", path: "import", by: "USR-C",
          reading: { at: 1, cases: 0, qty: 0, gap: null } }
      ],
      parties: [], requests: [
        { id: "REQ-W4", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ],
      listings: [{ id: "LST-W1", status: "published", country: "DE", path: "export",
        product: "Pistachio kernels" }],
      markets: []
    }, wdOwner);
    const wdMovedRow = (wdMoved.rows || [])[0] || null;
    const wdMovedMarket = wdMovedRow ? (wdMovedRow.markets || [])[0] || null : null;
    ok("a gap whose missing side changed since the previous reading is in the week with its reason, and a market with nothing new is not",
      wdMoved.ok === true && wdMoved.accounts === 1 && Boolean(wdMovedRow) &&
      wdMovedRow.count === 1 && Boolean(wdMovedMarket) &&
      wdMovedMarket.gapNew === true && wdMovedMarket.newCases === 0 &&
      wdMovedMarket.newQty === 0 &&
      wdMovedMarket.reasons.length === 1 &&
      wdMovedMarket.reasons[0] ===
        "the missing side of the gap changed since the previous reading (buyer)",
      JSON.stringify(wdMovedMarket).slice(0, 200));

    stage = "the words and the outbox";
    const wdWords = wd.wordsFor(wdRowA);
    const wdScan = wdBypass.scan({ text: [wdWords.fa, wdWords.en] });
    ok("the words of the digest list that week's markets with the reason of each and carry no contact and no case id",
      wdWords.en.indexOf("2026-W15") >= 0 &&
      wdWords.en.indexOf("DE / export") >= 0 &&
      wdWords.en.indexOf("DE / import") >= 0 &&
      wdWords.en.indexOf("1 new case asks in this market since the previous reading") >= 0 &&
      wdWords.en.indexOf("a gap is open in this market and none was open at the previous reading") >= 0 &&
      wdWords.fa.indexOf("2026-W15") >= 0 && wdWords.fa.indexOf("DE") >= 0 &&
      wdWords.fa.indexOf("صادرات") >= 0 &&
      wdWords.en.indexOf("@") === -1 && wdWords.fa.indexOf("@") === -1 &&
      wdWords.en.indexOf("REQ-") === -1 &&
      wdScan.held === false && wdScan.flags.email === false &&
      wdScan.flags.phone === false && wdScan.flags.link === false &&
      wdScan.flags.handle === false && wdScan.flags.qr === false &&
      wdScan.flags.logo === false && wdScan.flags.price === false,
      JSON.stringify([wdWords.en.slice(0, 160), wdScan.flags]).slice(0, 240));

    const wdQueueDoc = { alerts: [], outbox: [] };
    const wdOutboxRow = wd.outboxOf(wdRowA, 5000);
    const wdQueued = wdOutbox.queue(wdQueueDoc, wdOutboxRow);
    const wdQueuedEntry = (wdQueued && wdQueued.entry) || {};
    ok("the outbox row waits on the internal channel for the account with its weekly key and no contact",
      wdOutboxRow.channel === "internal" && wdOutboxRow.to === "USR-A" &&
      wdOutboxRow.key === "WATCHWEEK:2026-W15:USR-A" && wdOutboxRow.at === 5000 &&
      wdOutboxRow.body === wdWords.en &&
      wdQueued.ok === true && wdQueuedEntry.channel === "internal" &&
      wdQueuedEntry.to === "USR-A" && wdQueuedEntry.status === "queued" &&
      wdQueuedEntry.idempotencyKey === "WATCHWEEK:2026-W15:USR-A" &&
      String(wdQueuedEntry.body || "").indexOf("DE / export") >= 0 &&
      String(wdQueuedEntry.body || "").indexOf("@") === -1 &&
      String(wdQueuedEntry.body || "").indexOf("REQ-") === -1,
      JSON.stringify(wdQueuedEntry).slice(0, 240));

    const wdAgain = wd.read({ day: "2026-04-11" }, {
      watches: wdWatches, parties: wdSources.parties, requests: wdSources.requests,
      listings: wdSources.listings, markets: wdSources.markets,
      outbox: wdQueueDoc.outbox }, wdOwner);
    const wdAgainA = (wdAgain.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const wdAgainB = (wdAgain.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const wdNextWeek = wd.read({ day: "2026-04-13" }, {
      watches: wdWatches, parties: wdSources.parties, requests: wdSources.requests,
      listings: wdSources.listings, markets: wdSources.markets,
      outbox: wdQueueDoc.outbox }, wdOwner);
    const wdNextA = (wdNextWeek.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    ok("a second run in the same week is already queued for that account, another account is its own row, and the next week is a new row",
      wdAgain.ok === true && wdAgain.week === "2026-W15" &&
      Boolean(wdAgainA) && wdAgainA.queued === true &&
      wdAgainA.outboxId === wdQueuedEntry.id &&
      Boolean(wdAgainB) && wdAgainB.queued === false &&
      wdAgain.counts.queued === 1 && wdAgain.counts.fresh === 1 &&
      wdNextWeek.ok === true && wdNextWeek.week === "2026-W16" &&
      Boolean(wdNextA) && wdNextA.queued === false &&
      wdNextA.key === "WATCHWEEK:2026-W16:USR-A" &&
      wdNextA.key !== wdAgainA.key,
      JSON.stringify([wdAgain.counts, wdNextA && wdNextA.key]).slice(0, 240));

    stage = "the route";
    ok("the weekly digest is a route with the right of the engine, the store hands it the watched markets and the outbox, and nothing is sent by it",
      wdRbac.permissionFor("GET", "/api/watch-digest") === "records:all" &&
      wdRbac.permissionFor("POST", "/api/watch-digest") === "records:all" &&
      wdRbac.allows("sales", "records:all") === false &&
      wdIndex.indexOf('pathname === "/api/watch-digest"') > 0 &&
      wdIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      wdIndex.indexOf("store.watchDigestRead(") > 0 &&
      wdIndex.indexOf("store.watchDigestRun(") > 0 &&
      wdStore.indexOf("watchDigestRead: watchDigestRead") > 0 &&
      wdStore.indexOf("watchDigestRun: guarded(watchDigestRun)") > 0 &&
      wdStore.indexOf("watchdigest.read(") > 0 &&
      wdStore.indexOf("watchdigest.outboxOf(") > 0 &&
      wdStore.indexOf("outbox.queue(draft,") > 0 &&
      wdStore.indexOf('action: "watch.digest"') > 0 &&
      wdStore.indexOf("watchlist.every()") > 0 &&
      wdStore.indexOf("outboxRows()") > 0);
  } catch (err) {
    ok("the weekly watch digest rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 98: the cap of watched markets for each account — an account
   keeps at most fifty watched markets; adding one more is 409 with a written
   error, an import obeys the same cap and imports nothing over it, taking a
   market off frees a place, and another account has its own count ---- */
(async function () {
  let stage = "the cap of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlEmpty = { parties: [], listings: [], markets: [], requests: [] };
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlOther = { role: "owner", id: "USR-OTHER" };
    const wlPaths = ["domestic", "export", "import", "service"];
    const wlMarket = function (at) {
      return { country: String.fromCharCode(65 + Math.floor(at / 4)) +
        String.fromCharCode(65 + (at % 4)), path: wlPaths[at % 4] };
    };
    wl.forget();
    ok("the cap of watched markets is fifty for each account and the rule is kept in the server",
      wl.ACCOUNT_CAP === 50 &&
      wlMod.indexOf("const ACCOUNT_CAP = 50;") > 0 &&
      wlMod.indexOf("function countOf(") > 0 &&
      wlMod.indexOf("function capError(") > 0 &&
      wlMod.indexOf('"this account keeps at most " + ACCOUNT_CAP + " watched markets: "') > 0 &&
      wlMod.indexOf("countOf(all, actor.id) >= ACCOUNT_CAP") > 0 &&
      wlMod.indexOf("countOf(all, actor.id) + Object.keys(pending).length > ACCOUNT_CAP") > 0,
      JSON.stringify([wl.ACCOUNT_CAP, wlMod.indexOf("function countOf(")]).slice(0, 200));

    stage = "the cap of the add";
    let wlAdded = 0;
    for (let wlI = 0; wlI < 50; wlI += 1) {
      const wlMade = await wl.add(wlMarket(wlI), wlOwner, wlEmpty);
      if (wlMade.ok === true) wlAdded += 1;
    }
    const wlOver = await wl.add({ country: "ZZ", path: "service" }, wlOwner, wlEmpty);
    const wlAtCap = await wl.list({}, wlOwner, wlEmpty);
    const wlOtherOne = await wl.add({ country: "ZZ", path: "service" }, wlOther, wlEmpty);
    ok("an account keeps at most fifty watched markets — adding one more is 409 with a written error — and another account has its own count",
      wlAdded === 50 && wlAtCap.ok === true && wlAtCap.count === 50 &&
      wlOver.ok === false && wlOver.status === 409 && wlOver.cap === true &&
      String(wlOver.error || "").indexOf("50") >= 0 &&
      String(wlOver.error || "").indexOf("take one off to add another") >= 0 &&
      wlOtherOne.ok === true && wlOtherOne.watch.country === "ZZ" &&
      wlOtherOne.watch.by === "USR-OTHER" &&
      (await wl.every()).length === 51,
      JSON.stringify([wlAdded, wlOver.status, wlOver.error]).slice(0, 200));

    stage = "the place freed";
    const wlFirst = wlMarket(0);
    const wlFirstRow = (await wl.every()).filter(function (one) {
      return one && one.country === wlFirst.country && one.path === wlFirst.path;
    })[0] || null;
    const wlRemoved = await wl.remove({ id: wlFirstRow && wlFirstRow.id,
      reason: "the cap check is done" }, wlOwner);
    const wlFreed = await wl.add({ country: "ZY", path: "service" }, wlOwner, wlEmpty);
    const wlAgain = await wl.add({ country: "ZZ", path: "import" }, wlOwner, wlEmpty);
    ok("taking a market off frees a place on the cap for that account",
      wlRemoved.ok === true && wlFreed.ok === true &&
      wlFreed.watch.country === "ZY" && wlFreed.watch.path === "service" &&
      wlFreed.watch.by === "USR-OWNER" &&
      wlAgain.ok === false && wlAgain.status === 409 && wlAgain.cap === true,
      JSON.stringify([wlRemoved.ok, wlFreed.ok, wlAgain.status]).slice(0, 200));

    stage = "the cap of the import";
    wl.forget();
    let wlImportAdded = 0;
    for (let wlJ = 0; wlJ < 49; wlJ += 1) {
      const wlTwo = await wl.add(wlMarket(wlJ), wlOwner, wlEmpty);
      if (wlTwo.ok === true) wlImportAdded += 1;
    }
    const wlImpOver = await wl.importText(
      { text: "country,path\nZZ,service\nZY,service\n" }, wlOwner, wlEmpty);
    const wlImpStill = await wl.list({}, wlOwner, wlEmpty);
    const wlImpNew = await wl.importText(
      { text: "country,path\nAA,domestic\nZZ,service\n" }, wlOwner, wlEmpty);
    const wlImpFull = await wl.list({}, wlOwner, wlEmpty);
    const wlImpMore = await wl.importText(
      { text: "ZY,service" }, wlOwner, wlEmpty);
    const wlImpExisting = await wl.importText(
      { text: "AA,domestic\n" }, wlOwner, wlEmpty);
    ok("an import obeys the same cap of fifty: over the cap it is 409 and imports nothing, a line that fits is added and an existing market is only counted",
      wlImportAdded === 49 &&
      wlImpOver.ok === false && wlImpOver.status === 409 && wlImpOver.cap === true &&
      String(wlImpOver.error || "").indexOf("50") >= 0 &&
      String(wlImpOver.error || "").indexOf("take one off or import fewer") >= 0 &&
      wlImpStill.ok === true && wlImpStill.count === 49 &&
      wlImpNew.ok === true && wlImpNew.added === 1 && wlImpNew.existing === 1 &&
      wlImpFull.ok === true && wlImpFull.count === 50 &&
      wlImpMore.ok === false && wlImpMore.status === 409 && wlImpMore.cap === true &&
      wlImpExisting.ok === true && wlImpExisting.added === 0 &&
      wlImpExisting.existing === 1,
      JSON.stringify([wlImpOver.status, wlImpOver.error, wlImpNew.added,
        wlImpFull.count]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch cap rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 99: the sort of the watch list — the server orders the list by
   the country and the trade path by default, and by country, path, newest or
   oldest when asked; any other sort is 400 naming the four, the order comes
   after the gaps and country filters on the rows they return, and the answer
   carries no identity; the page has the sort select beside its filters ---- */
(async function () {
  let stage = "the sort of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the watch list takes its order from the server — country, path, new or old — and the rule is kept in the server and the page",
      wl.SORTS.length === 4 && wl.SORTS.indexOf("country") >= 0 &&
      wl.SORTS.indexOf("path") >= 0 && wl.SORTS.indexOf("new") >= 0 &&
      wl.SORTS.indexOf("old") >= 0 &&
      wlMod.indexOf('const SORTS = ["country", "path", "new", "old"];') > 0 &&
      wlMod.indexOf("function orderOf(") > 0 &&
      wlMod.indexOf('"the sort of the watch list is one of: " + SORTS.join(", ")') > 0 &&
      wlIndex.indexOf('url.searchParams.get("sort")') > 0 &&
      wlIndex.indexOf('sort: String(url.searchParams.get("sort") || "").trim()') > 0 &&
      wlPage.indexOf("id='wlSortIn'") > 0 &&
      wlPage.indexOf('"sort=" +') > 0 &&
      wlPage.indexOf("wlSortCountry:") > 0 && wlPage.indexOf("wlSortPath:") > 0 &&
      wlPage.indexOf("wlSortNew:") > 0 && wlPage.indexOf("wlSortOld:") > 0,
      JSON.stringify([wl.SORTS, wlMod.indexOf("function orderOf(")]).slice(0, 200));

    stage = "the refused sort";
    const wlBadSort = await wl.list({ sort: "cheap" }, wlOwner, wlSources);
    const wlUpperSort = await wl.list({ sort: "PATH" }, wlOwner, wlSources);
    ok("a sort other than country, path, new or old is 400 naming the four and the sort is read without case",
      wlBadSort.ok === false && wlBadSort.status === 400 &&
      ["country", "path", "new", "old"].every(function (one) {
        return String(wlBadSort.error || "").indexOf(one) >= 0;
      }) &&
      wlUpperSort.ok === true && wlUpperSort.sort === "path",
      String(wlBadSort.error || "").slice(0, 200));

    stage = "the orders";
    const wlWait = function () {
      return new Promise(function (resolve) { setTimeout(resolve, 5); });
    };
    const wlSeed = [["FR", "import"], ["DE", "service"], ["AE", "export"], ["DE", "import"]];
    for (const wlOne of wlSeed) {
      await wl.add({ country: wlOne[0], path: wlOne[1] }, wlOwner, wlSources);
      await wlWait();
    }
    const wlPairs = function (out) {
      return (out.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",");
    };
    const wlDefault = await wl.list({}, wlOwner, wlSources);
    const wlCountrySort = await wl.list({ sort: "country" }, wlOwner, wlSources);
    const wlPathSort = await wl.list({ sort: "path" }, wlOwner, wlSources);
    const wlNewSort = await wl.list({ sort: "new" }, wlOwner, wlSources);
    const wlOldSort = await wl.list({ sort: "old" }, wlOwner, wlSources);
    const wlCountryExpected = "AE/export,DE/import,DE/service,FR/import";
    const wlPathExpected = "AE/export,DE/import,FR/import,DE/service";
    ok("the watch list is by the country and the trade path by default and by country, path, newest or oldest when asked",
      wlDefault.ok === true && wlDefault.count === 4 && wlDefault.sort === "" &&
      wlPairs(wlDefault) === wlCountryExpected &&
      wlCountrySort.ok === true && wlCountrySort.sort === "country" &&
      wlPairs(wlCountrySort) === wlCountryExpected &&
      wlPathSort.ok === true && wlPathSort.sort === "path" &&
      wlPairs(wlPathSort) === wlPathExpected &&
      wlNewSort.ok === true && wlNewSort.sort === "new" &&
      wlPairs(wlNewSort) === "DE/import,AE/export,DE/service,FR/import" &&
      wlOldSort.ok === true && wlOldSort.sort === "old" &&
      wlPairs(wlOldSort) === "FR/import,DE/service,AE/export,DE/import",
      JSON.stringify([wlPairs(wlDefault), wlPairs(wlPathSort),
        wlPairs(wlNewSort), wlPairs(wlOldSort)]).slice(0, 240));

    stage = "the order after the filters";
    const wlDemand = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-S1", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-S2", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "FR", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlGapSorted = await wl.list({ gaps: "new", sort: "path" }, wlOwner, wlDemand);
    const wlCountryNewSort = await wl.list({ country: "DE", sort: "new" }, wlOwner, wlDemand);
    const wlCountryOldSort = await wl.list({ country: "DE", sort: "old" }, wlOwner, wlDemand);
    const wlBadPair = await wl.list({ country: "DE", sort: "cheap" }, wlOwner, wlDemand);
    const wlText = JSON.stringify(wlGapSorted) + JSON.stringify(wlCountryNewSort);
    ok("the order comes after the gaps and country filters on the rows they return and the answer carries no identity",
      wlGapSorted.ok === true && wlGapSorted.gaps === "new" &&
      wlGapSorted.sort === "path" && wlGapSorted.count === 2 &&
      wlPairs(wlGapSorted) === "DE/import,FR/import" &&
      (wlGapSorted.watches || []).every(function (one) {
        return one && one.gapNew === true;
      }) &&
      wlCountryNewSort.ok === true && wlCountryNewSort.country === "DE" &&
      wlCountryNewSort.sort === "new" && wlCountryNewSort.count === 2 &&
      wlPairs(wlCountryNewSort) === "DE/import,DE/service" &&
      wlCountryOldSort.ok === true && wlCountryOldSort.sort === "old" &&
      wlPairs(wlCountryOldSort) === "DE/service,DE/import" &&
      wlBadPair.ok === false && wlBadPair.status === 400 &&
      wlText.indexOf("REQ-S1") === -1 && wlText.indexOf("REQ-S2") === -1 &&
      wlText.indexOf('"partyId"') === -1 && wlText.indexOf('"caseId"') === -1 &&
      wlText.indexOf('"company"') === -1,
      JSON.stringify([wlPairs(wlGapSorted), wlPairs(wlCountryNewSort)]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch sort rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 100: the cap of the signed-in account in the watch list answer —
   the list gives the limit of fifty, the markets that account holds on the
   list (by) and the places left never below zero, counted by the same rule
   and constant as the 409 of an add over the cap; the page shows the use of
   the cap beside the title as used of fifty ---- */
(async function () {
  let stage = "the cap of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlOther = { role: "owner", id: "USR-OTHER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the cap of the signed-in account comes from the server by the same rule as the 409 and the page shows the use of the cap beside the title",
      wl.ACCOUNT_CAP === 50 && typeof wl.capOf === "function" &&
      wlMod.indexOf("function capOf(") > 0 &&
      wlMod.indexOf("left: Math.max(0, ACCOUNT_CAP - used)") > 0 &&
      wlMod.indexOf("cap: capOf(all, actor.id)") > 0 &&
      wlPage.indexOf("id='wlCap'") > 0 &&
      wlPage.indexOf("d.cap.used") > 0 &&
      wlPage.indexOf("wlCap:") > 0 && wlPage.indexOf("wlCapOf:") > 0,
      JSON.stringify([wl.ACCOUNT_CAP, typeof wl.capOf]).slice(0, 200));

    stage = "the counts";
    const wlEmptyCap = await wl.list({}, wlOwner, wlSources);
    await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    await wl.add({ country: "DE", path: "export" }, wlOwner, wlSources);
    await wl.add({ country: "FR", path: "import" }, wlOther, wlSources);
    const wlOwnerCap = await wl.list({}, wlOwner, wlSources);
    const wlOtherCap = await wl.list({}, wlOther, wlSources);
    const wlSalesCap = await wl.list({}, wlSales, wlSources);
    ok("the list answer gives the signed-in account its own cap — the limit of fifty, the count by and the places left — and another account's markets do not count",
      wlEmptyCap.ok === true && wlEmptyCap.cap &&
      wlEmptyCap.cap.limit === 50 && wlEmptyCap.cap.used === 0 &&
      wlEmptyCap.cap.left === 50 &&
      wlOwnerCap.ok === true && wlOwnerCap.cap.limit === 50 &&
      wlOwnerCap.cap.used === 2 && wlOwnerCap.cap.left === 48 &&
      Object.keys(wlOwnerCap.cap).length === 3 &&
      wlOtherCap.ok === true && wlOtherCap.cap.limit === 50 &&
      wlOtherCap.cap.used === 1 && wlOtherCap.cap.left === 49 &&
      wlSalesCap.ok === true && wlSalesCap.cap.limit === 50 &&
      wlSalesCap.cap.used === 0 && wlSalesCap.cap.left === 50,
      JSON.stringify([wlOwnerCap.cap, wlOtherCap.cap, wlSalesCap.cap]).slice(0, 240));

    stage = "the filtered cap and the floor";
    const wlFilteredCap = await wl.list({ country: "DE" }, wlOwner, wlSources);
    const wlFilteredOther = await wl.list({ country: "FR" }, wlOwner, wlSources);
    const wlFakeAll = [];
    for (let wlI = 0; wlI < 53; wlI += 1) {
      wlFakeAll.push({ id: "WCH-F" + wlI, by: wlI < 52 ? "USR-OWNER" : "USR-OTHER" });
    }
    const wlFloor = wl.capOf(wlFakeAll, "USR-OWNER");
    const wlFloorOther = wl.capOf(wlFakeAll, "USR-OTHER");
    ok("the cap of a filtered list is still the account's whole count and the places left are never below zero",
      wlFilteredCap.ok === true && wlFilteredCap.count === 2 &&
      wlFilteredCap.cap.used === 2 && wlFilteredCap.cap.left === 48 &&
      wlFilteredOther.ok === true && wlFilteredOther.count === 1 &&
      wlFilteredOther.cap.used === 2 && wlFilteredOther.cap.left === 48 &&
      wlFloor.limit === 50 && wlFloor.used === 52 && wlFloor.left === 0 &&
      wlFloorOther.limit === 50 && wlFloorOther.used === 1 &&
      wlFloorOther.left === 49,
      JSON.stringify([wlFilteredCap.count, wlFilteredCap.cap,
        wlFloor]).slice(0, 240));

    stage = "the updates";
    const wlOwnerRow = ((await wl.every()).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0]) || {};
    const wlRemoved = await wl.remove({ id: wlOwnerRow.id,
      reason: "the cap check frees a place" }, wlOwner);
    const wlAfterRemove = await wl.list({}, wlOwner, wlSources);
    const wlImported = await wl.importText(
      { text: "country,path\nAE,export\n" }, wlOwner, wlSources);
    const wlAfterImport = await wl.list({}, wlOwner, wlSources);
    const wlImportExisting = await wl.importText(
      { text: "AE,export" }, wlOwner, wlSources);
    const wlAfterExisting = await wl.list({}, wlOwner, wlSources);
    ok("the cap in the list answer follows a removal and an import — one off frees a place and an import counts its new markets only",
      wlRemoved.ok === true && wlAfterRemove.ok === true &&
      wlAfterRemove.cap.used === 1 && wlAfterRemove.cap.left === 49 &&
      wlImported.ok === true && wlImported.added === 1 &&
      wlAfterImport.ok === true &&
      wlAfterImport.cap.limit === 50 && wlAfterImport.cap.used === 2 &&
      wlAfterImport.cap.left === 48 &&
      wlImportExisting.ok === true && wlImportExisting.added === 0 &&
      wlAfterExisting.cap.used === 2 && wlAfterExisting.cap.left === 48,
      JSON.stringify([wlAfterRemove.cap, wlAfterImport.cap]).slice(0, 240));

    stage = "the cap at fifty";
    wl.forget();
    const wlPaths = ["domestic", "export", "import", "service"];
    for (let wlJ = 0; wlJ < 50; wlJ += 1) {
      await wl.add({ country: String.fromCharCode(65 + Math.floor(wlJ / 4)) +
        String.fromCharCode(65 + (wlJ % 4)), path: wlPaths[wlJ % 4] }, wlOwner, wlSources);
    }
    const wlAtFifty = await wl.list({}, wlOwner, wlSources);
    const wlOver = await wl.add({ country: "ZZ", path: "service" }, wlOwner, wlSources);
    ok("at the limit the list answer gives fifty used and no place left, the same point where adding one more is 409",
      wlAtFifty.ok === true && wlAtFifty.cap.limit === 50 &&
      wlAtFifty.cap.used === 50 && wlAtFifty.cap.left === 0 &&
      wlOver.ok === false && wlOver.status === 409 && wlOver.cap === true,
      JSON.stringify([wlAtFifty.cap, wlOver.status]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch cap answer rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 101: the search of the watch list — q is the trimmed text of at
   most sixty characters (a longer one is 400) matched without case in the
   note of a market and in its country and trade path; it works with the
   gaps, country and sort parameters, the CSV of the view is built from the
   same rows and the answer carries no identity; the page has the search box
   beside the country filter ---- */
(async function () {
  let stage = "the search of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the search of the watch list is at most sixty characters, matches the note and the country and path, and the page keeps it beside the country filter",
      wlMod.indexOf("const q = lower(body.q, 61);") > 0 &&
      wlMod.indexOf("the search of the watch list is at most 60 characters") > 0 &&
      wlMod.indexOf(".toLowerCase().indexOf(q) >= 0") > 0 &&
      wlMod.indexOf("q: q, sort: sort") > 0 &&
      wlIndex.indexOf('url.searchParams.get("q")') > 0 &&
      wlIndex.indexOf('q: String(url.searchParams.get("q") || "").trim()') > 0 &&
      wlPage.indexOf("wlSearchIn") > 0 &&
      wlPage.indexOf('roomField("wlSearchIn", "wlSearch"') > 0 &&
      wlPage.indexOf('ledgerValue("wlSearchIn")') > 0 &&
      wlPage.indexOf('"q=" +') > 0 &&
      wlPage.indexOf("wlSearch:") > 0,
      JSON.stringify([wlMod.indexOf("const q = lower(body.q, 61);"),
        wlPage.indexOf("wlSearchIn")]).slice(0, 200));

    stage = "the refused search";
    const wlLongQ = await wl.list({ q: "x".repeat(61) }, wlOwner, wlSources);
    const wlSixtyQ = await wl.list({ q: "x".repeat(60) }, wlOwner, wlSources);
    const wlBlankQ = await wl.list({ q: "   " }, wlOwner, wlSources);
    ok("a search longer than sixty characters is 400 naming sixty, sixty characters pass and a blank search is no search",
      wlLongQ.ok === false && wlLongQ.status === 400 &&
      String(wlLongQ.error || "").indexOf("60") >= 0 &&
      wlSixtyQ.ok === true && wlSixtyQ.q === "x".repeat(60) &&
      wlSixtyQ.count === 0 &&
      wlBlankQ.ok === true && wlBlankQ.q === "",
      JSON.stringify([wlLongQ.status, wlLongQ.error]).slice(0, 200));

    stage = "the matches";
    await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    await wl.add({ country: "FR", path: "export" }, wlOwner, wlSources);
    await wl.add({ country: "AE", path: "import" }, wlOwner, wlSources);
    const wlRows = await wl.list({}, wlOwner, wlSources);
    const wlById = function (out, country, path) {
      return (out.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    const wlDeRow = wlById(wlRows, "DE", "import");
    const wlFrRow = wlById(wlRows, "FR", "export");
    await wl.note({ id: wlDeRow.id, note: "urgent dates shipment" }, wlOwner);
    await wl.note({ id: wlFrRow.id, note: "pistachio kernels" }, wlOwner);
    const wlByNote = await wl.list({ q: "  DATES  " }, wlOwner, wlSources);
    const wlByCountry = await wl.list({ q: "de" }, wlOwner, wlSources);
    const wlByPath = await wl.list({ q: "IMP" }, wlOwner, wlSources);
    const wlNone = await wl.list({ q: "zzz-no-match" }, wlOwner, wlSources);
    const wlByNoteText = JSON.stringify(wlByNote);
    ok("the search matches the note, the country and the path without case and trimming the text, and keeps no identity",
      wlByNote.ok === true && wlByNote.q === "dates" && wlByNote.count === 1 &&
      Boolean(wlById(wlByNote, "DE", "import")) &&
      wlByCountry.ok === true && wlByCountry.q === "de" &&
      wlByCountry.count === 1 && Boolean(wlById(wlByCountry, "DE", "import")) &&
      wlByPath.ok === true && wlByPath.q === "imp" && wlByPath.count === 2 &&
      Boolean(wlById(wlByPath, "DE", "import")) &&
      Boolean(wlById(wlByPath, "AE", "import")) &&
      wlNone.ok === true && wlNone.count === 0 &&
      (wlNone.watches || []).length === 0 &&
      wlByNoteText.indexOf("REQ-") === -1 &&
      wlByNoteText.indexOf('"partyId"') === -1 &&
      wlByNoteText.indexOf('"caseId"') === -1 &&
      wlByNoteText.indexOf('"company"') === -1,
      JSON.stringify([wlByNote.count, wlByCountry.count,
        wlByPath.count]).slice(0, 200));

    stage = "the combined filters and the CSV";
    const wlDemand = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-Q1", status: "received", product: "Pistachio kernels", qty: 6,
          destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlCombined = await wl.list({ q: "dates", gaps: "new", country: "DE",
      sort: "path" }, wlOwner, wlDemand);
    const wlMissed = await wl.list({ q: "dates", country: "FR" }, wlOwner, wlDemand);
    const wlSorted = await wl.list({ q: "import", sort: "path" }, wlOwner, wlDemand);
    const wlCsvText = wl.csv(wlCombined.watches);
    ok("the search works together with the gaps, country and sort parameters, keeps the order and the CSV of the view carries only the matching rows",
      wlCombined.ok === true && wlCombined.count === 1 &&
      wlCombined.gaps === "new" && wlCombined.country === "DE" &&
      wlCombined.q === "dates" && wlCombined.sort === "path" &&
      Boolean(wlById(wlCombined, "DE", "import")) &&
      wlMissed.ok === true && wlMissed.count === 0 &&
      wlSorted.ok === true && wlSorted.count === 2 &&
      (wlSorted.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "AE/import,DE/import" &&
      wlCsvText.indexOf("country,path,note") >= 0 &&
      wlCsvText.indexOf("DE,import,urgent dates shipment") >= 0 &&
      wlCsvText.indexOf("FR,export") === -1 &&
      wlCsvText.indexOf("AE,import") === -1,
      JSON.stringify([wlCombined.count, wlSorted.count]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch search rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 102: clearing every watched market of one account — the owner
   clears all markets whose by is one account with a reason of two letters at
   least; only that account's markets are taken off, each with its own
   watch.remove audit line carrying the same reason, the places of its cap
   are freed, an account with no market is 404, a short reason or no account
   id is 400, and only the owner clears ---- */
(async function () {
  let stage = "the clear of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlStore = wlRead("server/store.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlOther = { role: "owner", id: "USR-OTHER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the owner clears every market of one account with a reason — the rule is kept in the server, the store and the page",
      typeof wl.clear === "function" &&
      wlMod.indexOf("async function clear(") > 0 &&
      wlMod.indexOf("removed: ids.length") > 0 &&
      wlStore.indexOf("function watchClear(") > 0 &&
      wlStore.indexOf("watchClear: guarded(watchClear)") > 0 &&
      wlIndex.indexOf("action must be add, remove, replace, clear, read, import or note") > 0 &&
      wlIndex.indexOf("store.watchClear(wlShared)") > 0 &&
      wlPage.indexOf("data-room-act='wl-clear'") > 0 &&
      wlPage.indexOf("wlAccountIn") > 0 &&
      wlPage.indexOf("wlClear:") > 0,
      JSON.stringify([typeof wl.clear, wlIndex.indexOf("store.watchClear(wlShared)")]).slice(0, 200));

    stage = "the refused clear";
    await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    const wlClearSales = await wl.clear(
      { accountId: "USR-OWNER", reason: "a scoped clear" }, wlSales);
    const wlClearShort = await wl.clear(
      { accountId: "USR-OWNER", reason: "x" }, wlOwner);
    const wlClearNoAccount = await wl.clear(
      { reason: "no account named" }, wlOwner);
    const wlClearNobody = await wl.clear(
      { accountId: "USR-NOBODY", reason: "no market of this account" }, wlOwner);
    ok("a scoped account, a short reason, a missing account id and an account with no market are refused — 403, 400, 400 and 404",
      wlClearSales.ok === false && wlClearSales.status === 403 &&
      wlClearShort.ok === false && wlClearShort.status === 400 &&
      wlClearNoAccount.ok === false && wlClearNoAccount.status === 400 &&
      wlClearNobody.ok === false && wlClearNobody.status === 404,
      JSON.stringify([wlClearSales.status, wlClearShort.status,
        wlClearNoAccount.status, wlClearNobody.status]).slice(0, 200));

    stage = "the clear of one account";
    const wlOwnerRow = ((await wl.every()).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0]) || {};
    await wl.add({ country: "DE", path: "export" }, wlOwner, wlSources);
    const wlOtherAdd = await wl.add({ country: "FR", path: "import" }, wlOther, wlSources);
    const wlOtherId = String((wlOtherAdd.watch && wlOtherAdd.watch.id) || "");
    const wlClearOne = await wl.clear(
      { accountId: "USR-OWNER", reason: "the owner's markets are done" }, wlOwner);
    const wlAfterClear = await wl.list({}, wlOwner, wlSources);
    const wlAfterClearOther = await wl.list({}, wlOther, wlSources);
    const wlClearAgain = await wl.clear(
      { accountId: "USR-OWNER", reason: "the owner's markets are done" }, wlOwner);
    ok("clearing one account takes off only its own markets, writes a watch.remove audit line with the same reason for each, frees its cap and leaves the other account's market",
      wlClearOne.ok === true && wlClearOne.accountId === "USR-OWNER" &&
      wlClearOne.removed === 2 && Array.isArray(wlClearOne.ids) &&
      wlClearOne.ids.length === 2 &&
      wlClearOne.ids.indexOf(wlOwnerRow.id) >= 0 &&
      wlClearOne.reason === "the owner's markets are done" &&
      Array.isArray(wlClearOne.audit) && wlClearOne.audit.length === 2 &&
      wlClearOne.audit.every(function (one) {
        return one && one.action === "watch.remove" &&
          one.recordTable === "watches" && one.source === "watchlist" &&
          one.actor === "USR-OWNER" && one.role === "owner" &&
          one.reason === "the owner's markets are done" &&
          String(one.note || "").indexOf("the owner's markets are done") >= 0 &&
          wlClearOne.ids.indexOf(one.recordId) >= 0;
      }) &&
      wlAfterClear.ok === true && wlAfterClear.count === 1 &&
      (wlAfterClear.watches || []).length === 1 &&
      wlAfterClear.watches[0].id === wlOtherId &&
      wlAfterClear.cap.used === 0 && wlAfterClear.cap.left === 50 &&
      wlAfterClearOther.ok === true && wlAfterClearOther.count === 1 &&
      wlAfterClearOther.cap.used === 1 && wlAfterClearOther.cap.left === 49 &&
      (await wl.every()).length === 1 &&
      wlClearAgain.ok === false && wlClearAgain.status === 404,
      JSON.stringify([wlClearOne.removed, wlAfterClear.count,
        wlAfterClear.cap, wlClearAgain.status]).slice(0, 240));

    stage = "the other account and the imported markets";
    const wlClearOther = await wl.clear(
      { accountId: "USR-OTHER", reason: "the other markets are done" }, wlOwner);
    const wlEmptyAfterOther = await wl.list({}, wlOwner, wlSources);
    const wlClearImp = await wl.importText(
      { text: "country,path\nCA,import\nJP,export\n" }, wlOwner, wlSources);
    const wlClearImported = await wl.clear(
      { accountId: "USR-OWNER", reason: "the imported markets are done" }, wlOwner);
    const wlFinalClear = await wl.list({}, wlOwner, wlSources);
    const wlClearAfterAll = await wl.clear(
      { accountId: "USR-OWNER", reason: "nothing is left" }, wlOwner);
    ok("clearing another account takes its market off and clearing after an import takes the imported markets with their audit lines and an empty list",
      wlClearOther.ok === true && wlClearOther.removed === 1 &&
      wlClearOther.audit.length === 1 && wlClearOther.audit[0].recordId === wlOtherId &&
      wlEmptyAfterOther.ok === true && wlEmptyAfterOther.count === 0 &&
      wlEmptyAfterOther.cap.used === 0 && wlEmptyAfterOther.cap.left === 50 &&
      wlClearImp.ok === true && wlClearImp.added === 2 &&
      wlClearImported.ok === true && wlClearImported.removed === 2 &&
      wlClearImported.audit.length === 2 &&
      wlClearImported.audit.every(function (one) {
        return one && one.action === "watch.remove" &&
          one.reason === "the imported markets are done" &&
          wlClearImported.ids.indexOf(one.recordId) >= 0;
      }) &&
      wlFinalClear.ok === true && wlFinalClear.count === 0 &&
      wlFinalClear.cap.used === 0 && wlFinalClear.cap.left === 50 &&
      (await wl.every()).length === 0 &&
      wlClearAfterAll.ok === false && wlClearAfterAll.status === 404,
      JSON.stringify([wlClearOther.removed, wlClearImported.removed,
        wlFinalClear.count]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch clear rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 103: replacing one watched market with a fresh one — the owner
   gives the current market's id, the fresh country and path and the reason of
   the removal; the fresh market keeps every rule of the add first (two
   letters, one of the four paths, not on the list — 409 naming the row it
   is), and if a rule fails nothing changes; the current market leaves with
   its watch.remove audit and reason and the fresh one takes its place with
   its previous reading and a watch.add audit in the same chain; the cap
   place is freed by the removal and both changes answer one ok ---- */
(async function () {
  let stage = "the replace of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlStore = wlRead("server/store.js");
    const wlDb = wlRead("server/db.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlSales = { role: "sales", id: "USR-SALES" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the owner replaces one watched market with a fresh one in a single action — the rule is kept in the server, the store, the database and the page",
      typeof wl.replace === "function" &&
      wlMod.indexOf("async function replace(") > 0 &&
      wlStore.indexOf("function watchReplace(") > 0 &&
      wlStore.indexOf("watchReplace: guarded(watchReplace)") > 0 &&
      wlDb.indexOf("function swapMetaAudited(") > 0 &&
      wlDb.indexOf("swapMetaAudited: swapMetaAudited") > 0 &&
      wlIndex.indexOf("action must be add, remove, replace, clear, read, import or note") > 0 &&
      wlIndex.indexOf("store.watchReplace(wlShared)") > 0 &&
      wlPage.indexOf("wl-replace|") > 0 &&
      wlPage.indexOf("wlReplace:") > 0,
      JSON.stringify([typeof wl.replace,
        wlIndex.indexOf("store.watchReplace(wlShared)")]).slice(0, 200));

    stage = "the refused replace";
    const wlCur = await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    const wlCurId = String((wlCur.watch && wlCur.watch.id) || "");
    const wlKeep = await wl.add({ country: "FR", path: "export" }, wlOwner, wlSources);
    const wlKeepId = String((wlKeep.watch && wlKeep.watch.id) || "");
    const wlRepSales = await wl.replace({ id: wlCurId, country: "DE", path: "service",
      reason: "a scoped replace" }, wlSales, wlSources);
    const wlRepShort = await wl.replace({ id: wlCurId, country: "DE", path: "service",
      reason: "x" }, wlOwner, wlSources);
    const wlRepNoId = await wl.replace({ country: "DE", path: "service",
      reason: "no market named" }, wlOwner, wlSources);
    const wlRepUnknown = await wl.replace({ id: "WCH-NOPE", country: "DE", path: "service",
      reason: "unknown market" }, wlOwner, wlSources);
    const wlRepCountry = await wl.replace({ id: wlCurId, country: "Germany", path: "service",
      reason: "bad country" }, wlOwner, wlSources);
    const wlRepPath = await wl.replace({ id: wlCurId, country: "DE", path: "space",
      reason: "bad path" }, wlOwner, wlSources);
    const wlRepDup = await wl.replace({ id: wlCurId, country: "FR", path: "export",
      reason: "a duplicate market" }, wlOwner, wlSources);
    const wlAfterRefused = await wl.list({}, wlOwner, wlSources);
    ok("a scoped account, short reason, missing or unknown id and a bad country or path are refused 403, 400 and 404, a duplicate is 409 naming its row and nothing changes",
      wlRepSales.ok === false && wlRepSales.status === 403 &&
      wlRepShort.ok === false && wlRepShort.status === 400 &&
      wlRepNoId.ok === false && wlRepNoId.status === 400 &&
      wlRepUnknown.ok === false && wlRepUnknown.status === 404 &&
      wlRepCountry.ok === false && wlRepCountry.status === 400 &&
      wlRepPath.ok === false && wlRepPath.status === 400 &&
      wlRepDup.ok === false && wlRepDup.status === 409 &&
      wlRepDup.duplicate === true && wlRepDup.watch &&
      wlRepDup.watch.id === wlKeepId &&
      wlAfterRefused.ok === true && wlAfterRefused.count === 2 &&
      wlAfterRefused.watches.some(function (one) {
        return one && one.id === wlCurId && one.country === "DE" && one.path === "import";
      }) &&
      wlAfterRefused.watches.some(function (one) { return one && one.id === wlKeepId; }),
      JSON.stringify([wlRepSales.status, wlRepShort.status, wlRepNoId.status,
        wlRepUnknown.status, wlRepCountry.status, wlRepPath.status,
        wlRepDup.status]).slice(0, 200));

    stage = "the replace";
    const wlRep = await wl.replace({ id: wlCurId, country: "DE", path: "service",
      reason: "the market moved" }, wlOwner, wlSources);
    const wlNewId = String((wlRep.watch && wlRep.watch.id) || "");
    const wlAfterRep = await wl.list({}, wlOwner, wlSources);
    const wlEveryRep = await wl.every();
    ok("replacing a market removes it with its watch.remove audit and reason and places the fresh market with its previous reading and a watch.add audit in the same chain",
      wlRep.ok === true && wlRep.removed && wlRep.removed.id === wlCurId &&
      wlRep.removed.country === "DE" && wlRep.removed.path === "import" &&
      wlNewId.indexOf("WCH-") === 0 && wlNewId !== wlCurId &&
      wlRep.watch.country === "DE" && wlRep.watch.path === "service" &&
      wlRep.watch.by === "USR-OWNER" && wlRep.watch.previous &&
      typeof wlRep.watch.previous.at === "number" &&
      typeof wlRep.watch.previous.cases === "number" &&
      typeof wlRep.watch.previous.qty === "number" &&
      wlRep.reason === "the market moved" &&
      Array.isArray(wlRep.audit) && wlRep.audit.length === 2 &&
      wlRep.audit[0].action === "watch.remove" &&
      wlRep.audit[0].recordId === wlCurId &&
      wlRep.audit[0].recordTable === "watches" &&
      wlRep.audit[0].source === "watchlist" &&
      wlRep.audit[0].reason === "the market moved" &&
      String(wlRep.audit[0].note || "").indexOf("the market moved") >= 0 &&
      wlRep.audit[1].action === "watch.add" &&
      wlRep.audit[1].recordId === wlNewId &&
      wlRep.audit[1].recordTable === "watches" &&
      wlRep.audit[1].source === "watchlist" &&
      wlAfterRep.ok === true && wlAfterRep.count === 2 &&
      wlAfterRep.watches.some(function (one) {
        return one && one.id === wlNewId && one.country === "DE" && one.path === "service";
      }) &&
      wlAfterRep.watches.every(function (one) { return one && one.id !== wlCurId; }) &&
      wlEveryRep.length === 2 &&
      wlEveryRep.some(function (one) { return one && one.id === wlNewId; }) &&
      wlEveryRep.every(function (one) { return one && one.id !== wlCurId; }),
      JSON.stringify([wlRep.ok, wlNewId, wlRep.audit && wlRep.audit.length,
        wlAfterRep.count]).slice(0, 240));

    stage = "the cap place";
    wl.forget();
    const wlPaths = ["domestic", "export", "import", "service"];
    for (let wlI = 0; wlI < 50; wlI += 1) {
      await wl.add({ country: String.fromCharCode(65 + Math.floor(wlI / 4)) +
        String.fromCharCode(65 + (wlI % 4)), path: wlPaths[wlI % 4] }, wlOwner, wlSources);
    }
    const wlFull = await wl.list({}, wlOwner, wlSources);
    const wlFullRow = (await wl.every()).filter(function (one) {
      return one && one.country === "AA" && one.path === "domestic";
    })[0] || {};
    const wlCapRep = await wl.replace({ id: wlFullRow.id, country: "ZZ", path: "service",
      reason: "the cap place is freed" }, wlOwner, wlSources);
    const wlCapAfter = await wl.list({}, wlOwner, wlSources);
    const wlCapNewId = String((wlCapRep.watch && wlCapRep.watch.id) || "");
    const wlOverAfter = await wl.add({ country: "ZY", path: "service" }, wlOwner, wlSources);
    ok("at the cap the removal inside the replacement frees the place, so the fresh market fits and the count stays fifty",
      wlFull.ok === true && wlFull.cap.used === 50 && wlFull.cap.left === 0 &&
      wlCapRep.ok === true && wlCapRep.removed.id === wlFullRow.id &&
      wlCapRep.watch.country === "ZZ" && wlCapRep.watch.path === "service" &&
      wlCapNewId.indexOf("WCH-") === 0 &&
      wlCapAfter.ok === true && wlCapAfter.count === 50 &&
      wlCapAfter.cap.used === 50 && wlCapAfter.cap.left === 0 &&
      wlCapAfter.watches.some(function (one) {
        return one && one.id === wlCapNewId && one.country === "ZZ" && one.path === "service";
      }) &&
      wlCapAfter.watches.every(function (one) { return one && one.id !== wlFullRow.id; }) &&
      wlOverAfter.ok === false && wlOverAfter.status === 409 &&
      wlOverAfter.cap === true,
      JSON.stringify([wlFull.cap, wlCapAfter.cap,
        wlOverAfter.status]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch replace rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 104: the account filter of the watch list — account is the
   account id trimmed to at most eighty characters and keeps only the markets
   whose by is that account (the same rule as the cap); it works with the
   gaps, country, search and sort parameters, an account with no market is an
   empty list and never 400, the answer carries account and the CSV of the
   view is built from the same filtered rows ---- */
(async function () {
  let stage = "the account filter of the module";
  try {
    const wl = require("../server/watchlist.js");
    const wlFs = require("fs");
    const wlPath = require("path");
    const wlRead = function (name) {
      return wlFs.readFileSync(wlPath.join(__dirname, "..", name), "utf8");
    };
    const wlMod = wlRead("server/watchlist.js");
    const wlIndex = wlRead("server/index.js");
    const wlPage = wlRead("irx-command.html");
    wl.forget();
    const wlOwner = { role: "owner", id: "USR-OWNER" };
    const wlOther = { role: "owner", id: "USR-OTHER" };
    const wlSources = { parties: [], listings: [], markets: [], requests: [] };
    ok("the account filter of the watch list keeps only the markets whose by is that account — the rule is kept in the server and the page",
      wlMod.indexOf("const account = text(body.account, 80);") > 0 &&
      wlMod.indexOf('(text(one.by, 80) || "owner") === account') > 0 &&
      wlMod.indexOf("account: account, q: q, sort: sort") > 0 &&
      wlIndex.indexOf('url.searchParams.get("account")') > 0 &&
      wlIndex.indexOf('account: String(url.searchParams.get("account") || "").trim()') > 0 &&
      wlPage.indexOf("wlAccountFilterIn") > 0 &&
      wlPage.indexOf('roomField("wlAccountFilterIn", "wlAccountFilter"') > 0 &&
      wlPage.indexOf('ledgerValue("wlAccountFilterIn")') > 0 &&
      wlPage.indexOf('"account=" +') > 0 &&
      wlPage.indexOf("wlAccountFilter:") > 0,
      JSON.stringify([wlMod.indexOf("const account = text(body.account, 80);"),
        wlPage.indexOf("wlAccountFilterIn")]).slice(0, 200));

    stage = "the account filter";
    await wl.add({ country: "DE", path: "import" }, wlOwner, wlSources);
    await wl.add({ country: "FR", path: "export" }, wlOwner, wlSources);
    await wl.add({ country: "AE", path: "service" }, wlOther, wlSources);
    const wlAcctRows = await wl.list({}, wlOwner, wlSources);
    const wlAcctById = function (out, country, path) {
      return (out.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    const wlAcctDe = wlAcctById(wlAcctRows, "DE", "import");
    const wlAcctFr = wlAcctById(wlAcctRows, "FR", "export");
    const wlAcctAe = wlAcctById(wlAcctRows, "AE", "service");
    await wl.note({ id: wlAcctDe.id, note: "dates shipment" }, wlOwner);
    await wl.note({ id: wlAcctFr.id, note: "pistachio kernels" }, wlOwner);
    await wl.note({ id: wlAcctAe.id, note: "service sample" }, wlOther);
    const wlAcctOwner = await wl.list({ account: "USR-OWNER" }, wlOwner, wlSources);
    const wlAcctOther = await wl.list({ account: "USR-OTHER" }, wlOwner, wlSources);
    const wlAcctNobody = await wl.list({ account: "USR-NOBODY" }, wlOwner, wlSources);
    const wlAcctTrim = await wl.list({ account: "  USR-OWNER  " }, wlOwner, wlSources);
    const wlAcctLong = await wl.list({ account: "USR-" + "x".repeat(100) }, wlOwner, wlSources);
    const wlAcctAll = await wl.list({}, wlOwner, wlSources);
    ok("the account filter keeps only the markets whose by is that account — same rule as the cap — an unknown account is an empty list 200 and the text trims to eighty characters",
      wlAcctOwner.ok === true && wlAcctOwner.account === "USR-OWNER" &&
      wlAcctOwner.count === 2 &&
      (wlAcctOwner.watches || []).every(function (one) {
        return one && one.by === "USR-OWNER";
      }) &&
      Boolean(wlAcctById(wlAcctOwner, "DE", "import")) &&
      Boolean(wlAcctById(wlAcctOwner, "FR", "export")) &&
      wlAcctOther.ok === true && wlAcctOther.account === "USR-OTHER" &&
      wlAcctOther.count === 1 && Boolean(wlAcctById(wlAcctOther, "AE", "service")) &&
      wlAcctNobody.ok === true && wlAcctNobody.account === "USR-NOBODY" &&
      wlAcctNobody.count === 0 && (wlAcctNobody.watches || []).length === 0 &&
      wlAcctTrim.ok === true && wlAcctTrim.account === "USR-OWNER" &&
      wlAcctTrim.count === 2 &&
      wlAcctLong.ok === true &&
      String(wlAcctLong.account || "").length === 80 &&
      wlAcctLong.count === 0 &&
      wlAcctAll.ok === true && wlAcctAll.account === "" &&
      wlAcctAll.count === 3,
      JSON.stringify([wlAcctOwner.count, wlAcctOther.count,
        wlAcctNobody.count, String(wlAcctLong.account || "").length]).slice(0, 200));

    stage = "the account filter with the other filters";
    const wlAcctDemand = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-A1", status: "received", product: "Pistachio kernels", qty: 6,
          destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const wlAcctGap = await wl.list({ account: "USR-OWNER", gaps: "new" },
      wlOwner, wlAcctDemand);
    const wlAcctCountryQ = await wl.list({ account: "USR-OWNER", country: "FR",
      q: "pistachio" }, wlOwner, wlAcctDemand);
    const wlAcctQNo = await wl.list({ account: "USR-OWNER", q: "service" },
      wlOwner, wlAcctDemand);
    const wlAcctQOther = await wl.list({ account: "USR-OTHER", q: "service" },
      wlOwner, wlAcctDemand);
    ok("the account filter works together with the gaps, country and search filters and leaves out the markets of other accounts",
      wlAcctGap.ok === true && wlAcctGap.account === "USR-OWNER" &&
      wlAcctGap.gaps === "new" && wlAcctGap.count === 1 &&
      Boolean(wlAcctById(wlAcctGap, "DE", "import")) &&
      wlAcctCountryQ.ok === true && wlAcctCountryQ.account === "USR-OWNER" &&
      wlAcctCountryQ.country === "FR" && wlAcctCountryQ.q === "pistachio" &&
      wlAcctCountryQ.count === 1 &&
      Boolean(wlAcctById(wlAcctCountryQ, "FR", "export")) &&
      wlAcctQNo.ok === true && wlAcctQNo.q === "service" &&
      wlAcctQNo.count === 0 &&
      (wlAcctQNo.watches || []).length === 0 &&
      wlAcctQOther.ok === true && wlAcctQOther.account === "USR-OTHER" &&
      wlAcctQOther.q === "service" && wlAcctQOther.count === 1 &&
      Boolean(wlAcctById(wlAcctQOther, "AE", "service")),
      JSON.stringify([wlAcctGap.count, wlAcctCountryQ.count,
        wlAcctQNo.count, wlAcctQOther.count]).slice(0, 200));

    stage = "the order and the CSV";
    const wlAcctPath = await wl.list({ account: "USR-OWNER", sort: "path" },
      wlOwner, wlAcctDemand);
    const wlAcctDefault = await wl.list({ account: "USR-OWNER" }, wlOwner, wlAcctDemand);
    const wlAcctCsv = wl.csv(wlAcctCountryQ.watches);
    const wlAcctText = JSON.stringify(wlAcctPath);
    ok("the account filter keeps the order asked and the CSV of the view carries only the filtered account's rows, with no identity",
      wlAcctPath.ok === true && wlAcctPath.account === "USR-OWNER" &&
      wlAcctPath.sort === "path" &&
      (wlAcctPath.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "FR/export,DE/import" &&
      wlAcctDefault.ok === true &&
      (wlAcctDefault.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "DE/import,FR/export" &&
      wlAcctCsv.indexOf("country,path,note") >= 0 &&
      wlAcctCsv.indexOf("FR,export,pistachio kernels") >= 0 &&
      wlAcctCsv.indexOf("DE,import") === -1 &&
      wlAcctCsv.indexOf("AE,service") === -1 &&
      wlAcctText.indexOf("REQ-A1") === -1 &&
      wlAcctText.indexOf('"partyId"') === -1 &&
      wlAcctText.indexOf('"caseId"') === -1 &&
      wlAcctText.indexOf('"company"') === -1,
      JSON.stringify([wlAcctPath.watches && wlAcctPath.watches.map(function (one) {
        return one.country + "/" + one.path;
      }).join(","), wlAcctCsv.slice(0, 80)]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch account filter rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 105: the near-cap alert — when an add, an import or a
   replacement brings an account's watched markets to forty or more (eighty
   percent of the cap of fifty), one internal alert and one outbox row on the
   internal channel are queued for that account with the count used and the
   places left, once for each account on each day with the key
   WATCHCAP:<day>:<account>; below forty nothing is queued, and a second
   change on the same day queues no new row ---- */
(async function () {
  let stage = "the near-cap alert rules";
  try {
    const wl = require("../server/watchlist.js");
    const wlOutbox = require("../server/outbox.js");
    const capFs = require("fs");
    const capPath = require("path");
    const capRead = function (name) {
      return capFs.readFileSync(capPath.join(__dirname, "..", name), "utf8");
    };
    const capMod = capRead("server/watchlist.js");
    const capStore = capRead("server/store.js");
    ok("the near-cap alert keeps its threshold, key and queue in the server — forty of fifty, the day and the account in the key, an internal alert and an outbox row queued in one change",
      wl.CAP_NEAR === 40 && wl.CAP_KEY_PREFIX === "WATCHCAP:" &&
      wl.capKeyOf("2026-04-10", "USR-X") === "WATCHCAP:2026-04-10:USR-X" &&
      wl.capKeyOf("2026-04-10", "x".repeat(100)).length === 64 &&
      wl.capRefOf({ day: "2026-04-10", accountId: "x".repeat(100) }).length === 80 &&
      capMod.indexOf("const CAP_NEAR = 40;") > 0 &&
      capMod.indexOf('const CAP_KEY_PREFIX = "WATCHCAP:";') > 0 &&
      capMod.indexOf("function capPlanFor(") > 0 &&
      capStore.indexOf("watchCapQueue") > 0 &&
      capStore.indexOf('action: "watch.cap"') > 0 &&
      capStore.indexOf("source.outbox = outboxRows();") > 0,
      JSON.stringify([wl.CAP_NEAR, wl.capKeyOf("2026-04-10", "USR-X"),
        capStore.indexOf("watchCapQueue")]).slice(0, 200));

    wl.forget();
    const capOwner = { role: "owner", id: "USR-CAP" };
    const capPaths = ["domestic", "export", "import", "service"];
    const capMarket = function (i) {
      return { country: String.fromCharCode(66 + Math.floor(i / 4)) +
        String.fromCharCode(65 + (i % 4)), path: capPaths[i % 4] };
    };
    const capSources = { parties: [], listings: [], markets: [], requests: [] };
    let capPlansBelow = 0;
    let capLast = null;
    for (let i = 0; i < 39; i += 1) {
      capLast = await wl.add(capMarket(i), capOwner, capSources);
      if (!capLast.ok) break;
      if (capLast.capPlan) capPlansBelow += 1;
    }
    const capAt39 = await wl.list({}, capOwner, capSources);
    ok("below forty watched markets no near-cap alert is planned: thirty-nine adds carry no plan and the cap reads 39 used and 11 left",
      capLast && capLast.ok === true && capPlansBelow === 0 &&
      capAt39.ok === true && capAt39.cap.used === 39 && capAt39.cap.left === 11,
      JSON.stringify([capLast && capLast.ok, capPlansBelow,
        capAt39.cap]).slice(0, 200));

    stage = "the fortieth market";
    const capDay = wl.dayOf(Date.now());
    const capKey = "WATCHCAP:" + capDay + ":USR-CAP";
    const capForth = await wl.add(capMarket(39), capOwner, capSources);
    const capPlan = capForth.capPlan || null;
    const capAlert = capPlan ? capPlan.alert : {};
    const capRow = capPlan ? capPlan.outbox : {};
    const capWords = JSON.stringify([capAlert, capRow]);
    ok("the fortieth market plans one internal alert and one internal outbox row for the account with 40 used and 10 left, keyed by the day and the account and with no contact or case id in the words",
      capForth.ok === true && Boolean(capPlan) && capPlan.key === capKey &&
      capPlan.day === capDay && capPlan.accountId === "USR-CAP" &&
      capPlan.used === 40 && capPlan.left === 10 &&
      capAlert.channel === "internal" && capAlert.ownerId === "USR-CAP" &&
      capAlert.level === "info" && capAlert.done === false &&
      capAlert.ref === "watchcap:" + capDay + ":USR-CAP" &&
      String(capAlert.en || "").indexOf("40 of 50") >= 0 &&
      String(capAlert.en || "").indexOf("10 places are left") >= 0 &&
      String(capAlert.fa || "").indexOf("40") >= 0 &&
      String(capAlert.fa || "").indexOf("10") >= 0 &&
      String(capAlert.en || "").length <= 200 &&
      String(capAlert.fa || "").length <= 200 &&
      capRow.channel === "internal" && capRow.to === "USR-CAP" &&
      capRow.key === capKey && capRow.body === capAlert.en &&
      capWords.indexOf("@") === -1 && capWords.indexOf("REQ-") === -1 &&
      capWords.indexOf("http") === -1 && capWords.indexOf("www.") === -1,
      JSON.stringify([capPlan && capPlan.key, capAlert.ref,
        String(capAlert.en || "").length]).slice(0, 240));

    stage = "the queued row and the same day";
    const capDoc = { alerts: [], outbox: [] };
    const capQueued = wlOutbox.queue(capDoc, capRow);
    const capAgain = wlOutbox.queue(capDoc, capRow);
    ok("the planned row is one queued internal outbox row with the day's key and queueing it again is the same row",
      capQueued.ok === true && capQueued.entry.channel === "internal" &&
      capQueued.entry.to === "USR-CAP" && capQueued.entry.status === "queued" &&
      capQueued.entry.idempotencyKey === capKey && capDoc.outbox.length === 1 &&
      capAgain.ok === true && capAgain.repeated === true &&
      capDoc.outbox.length === 1,
      JSON.stringify([capQueued.entry && capQueued.entry.idempotencyKey,
        capDoc.outbox.length]).slice(0, 200));
    const capQueuedSources = Object.assign({}, capSources,
      { outbox: capDoc.outbox });
    const capFortyFirst = await wl.add(capMarket(40), capOwner, capQueuedSources);
    ok("when the count rises again on the same day the account's key is already in the outbox and no new plan is made",
      capFortyFirst.ok === true && !capFortyFirst.capPlan,
      JSON.stringify([capFortyFirst.ok, Boolean(capFortyFirst.capPlan)]).slice(0, 160));
    const capFailedSources = Object.assign({}, capSources,
      { outbox: [{ idempotencyKey: capKey, status: "failed" }] });
    const capAfterFailed = await wl.add(capMarket(41), capOwner, capFailedSources);
    ok("a row of the day that failed does not hold the key: the next add plans the alert again with the count now 42 and 8 left",
      capAfterFailed.ok === true && Boolean(capAfterFailed.capPlan) &&
      capAfterFailed.capPlan.key === capKey &&
      capAfterFailed.capPlan.used === 42 && capAfterFailed.capPlan.left === 8,
      JSON.stringify([capAfterFailed.capPlan && capAfterFailed.capPlan.used,
        capAfterFailed.capPlan && capAfterFailed.capPlan.left]).slice(0, 160));
    const capTomorrow = Date.now() + 24 * 60 * 60 * 1000;
    const capTomorrowPlan = wl.capPlanFor(await wl.every(), "USR-CAP",
      capTomorrow, capDoc.outbox);
    ok("another day is another key: the day's row does not hold the next day",
      Boolean(capTomorrowPlan) &&
      capTomorrowPlan.key === "WATCHCAP:" + wl.dayOf(capTomorrow) + ":USR-CAP" &&
      capTomorrowPlan.key !== capKey &&
      capTomorrowPlan.day === wl.dayOf(capTomorrow) &&
      capTomorrowPlan.used === 42 && capTomorrowPlan.left === 8,
      JSON.stringify(capTomorrowPlan && capTomorrowPlan.key).slice(0, 160));

    stage = "the import crossing forty";
    wl.forget();
    const capImporter = { role: "owner", id: "USR-CAP-OTHER" };
    let capImportSeedOk = true;
    for (let i = 0; i < 38; i += 1) {
      const one = await wl.add(capMarket(i), capImporter, capSources);
      if (!one.ok || one.capPlan) capImportSeedOk = false;
    }
    const capImportLines = capMarket(38).country + "," + capMarket(38).path +
      "\n" + capMarket(39).country + "," + capMarket(39).path + "\n";
    const capImported = await wl.importText({ text: capImportLines }, capImporter,
      capSources);
    const capImportKey = "WATCHCAP:" + capDay + ":USR-CAP-OTHER";
    ok("an import that brings the account to forty plans the alert for that account with used 40 and left 10 under its own key",
      capImportSeedOk && capImported.ok === true && capImported.added === 2 &&
      Boolean(capImported.capPlan) && capImported.capPlan.key === capImportKey &&
      capImported.capPlan.accountId === "USR-CAP-OTHER" &&
      capImported.capPlan.used === 40 && capImported.capPlan.left === 10 &&
      capImported.capPlan.alert.ownerId === "USR-CAP-OTHER" &&
      capImported.capPlan.outbox.to === "USR-CAP-OTHER" &&
      capImported.capPlan.alert.ref === "watchcap:" + capDay + ":USR-CAP-OTHER",
      JSON.stringify([capImported.added, capImported.capPlan &&
        capImported.capPlan.key]).slice(0, 200));
    const capImportSame = await wl.importText({
      text: capMarket(38).country + "," + capMarket(38).path + "\n" },
      capImporter, capSources);
    ok("an import that adds no market leaves the plan empty even at forty",
      capImportSame.ok === true && capImportSame.added === 0 &&
      capImportSame.existing === 1 && !capImportSame.capPlan,
      JSON.stringify([capImportSame.added,
        Boolean(capImportSame.capPlan)]).slice(0, 160));
    const capOtherList = [];
    for (let i = 0; i < 40; i += 1) {
      capOtherList.push({ id: "WCH-OTHER-" + i, country: capMarket(i).country,
        path: capMarket(i).path, by: "USR-CAP-OTHER" });
    }
    const capOtherPlan = wl.capPlanFor(capOtherList, "USR-CAP-OTHER", Date.now(), []);
    ok("another account has its own count and its own key in the day",
      Boolean(capOtherPlan) &&
      capOtherPlan.key === "WATCHCAP:" + capDay + ":USR-CAP-OTHER" &&
      capOtherPlan.accountId === "USR-CAP-OTHER" && capOtherPlan.used === 40 &&
      capOtherPlan.left === 10 && capOtherPlan.alert.ownerId === "USR-CAP-OTHER" &&
      capOtherPlan.outbox.to === "USR-CAP-OTHER" &&
      wl.capPlanFor(capOtherList, "USR-CAP-THIRD", Date.now(), []) === null,
      JSON.stringify([capOtherPlan && capOtherPlan.key,
        capOtherPlan && capOtherPlan.accountId]).slice(0, 200));

    stage = "the replace at forty";
    wl.forget();
    const capKeyToday = "WATCHCAP:" + capDay + ":USR-CAP";
    const capHoldSources = Object.assign({}, capSources,
      { outbox: [{ idempotencyKey: capKeyToday, status: "queued" }] });
    for (let i = 0; i < 40; i += 1) {
      await wl.add(capMarket(i), capOwner, capHoldSources);
    }
    const capRows = await wl.list({}, capOwner, capSources);
    const capFirst = (capRows.watches || []).filter(function (one) {
      return one && one.country === capMarket(0).country &&
        one.path === capMarket(0).path;
    })[0] || null;
    const capReplaced = await wl.replace({ id: capFirst && capFirst.id,
      country: "ZY", path: "service", reason: "the near-cap replace check" },
      capOwner, capSources);
    const capAfterReplace = await wl.list({}, capOwner, capSources);
    ok("a replacement at forty plans one alert with used 40 and left 10 and the count stays forty",
      Boolean(capFirst) && capReplaced.ok === true &&
      capReplaced.removed && capReplaced.removed.id === capFirst.id &&
      capReplaced.watch && capReplaced.watch.country === "ZY" &&
      capReplaced.watch.path === "service" &&
      Boolean(capReplaced.capPlan) && capReplaced.capPlan.key === capKeyToday &&
      capReplaced.capPlan.used === 40 && capReplaced.capPlan.left === 10 &&
      capAfterReplace.ok === true && capAfterReplace.count === 40 &&
      capAfterReplace.cap.used === 40 && capAfterReplace.cap.left === 10,
      JSON.stringify([capReplaced.ok,
        capReplaced.capPlan && capReplaced.capPlan.used,
        capAfterReplace.count]).slice(0, 200));
    wl.forget();
    for (let i = 0; i < 39; i += 1) {
      await wl.add(capMarket(i), capOwner, capSources);
    }
    const capRows39 = await wl.list({}, capOwner, capSources);
    const capFirst39 = (capRows39.watches || [])[0] || null;
    const capReplaced39 = await wl.replace({ id: capFirst39 && capFirst39.id,
      country: "ZX", path: "service", reason: "the below-cap replace check" },
      capOwner, capSources);
    const capAfter39 = await wl.list({}, capOwner, capSources);
    ok("a replacement that leaves the account at thirty-nine plans nothing",
      Boolean(capFirst39) && capReplaced39.ok === true &&
      !capReplaced39.capPlan && capAfter39.ok === true &&
      capAfter39.count === 39 && capAfter39.cap.used === 39 &&
      capAfter39.cap.left === 11,
      JSON.stringify([capReplaced39.ok, Boolean(capReplaced39.capPlan),
        capAfter39.count]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the near-cap alert rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 106: the archive of removed watched markets — every market
   taken off by remove, clear or replace is a snapshot with its country,
   path, note, by, removal time and reason; the archive keeps the two hundred
   newest in meta and is read back after a restart; only the owner reads it,
   filtered by account and a range of days, as rows or a CSV ---- */
(async function () {
  let stage = "the watch archive rules";
  try {
    const wl = require("../server/watchlist.js");
    const waFs = require("fs");
    const waPath = require("path");
    const waRead = function (name) {
      return waFs.readFileSync(waPath.join(__dirname, "..", name), "utf8");
    };
    const waMod = waRead("server/watchlist.js");
    const waStore = waRead("server/store.js");
    const waIndex = waRead("server/index.js");
    ok("the watch archive keeps its key, its cap of two hundred and its CSV header in the server — only the owner reads it at /api/watch-archive",
      wl.ARCHIVE_KEY === "irx:watcharchive" && wl.ARCHIVE_KEEP === 200 &&
      wl.ARCHIVE_CSV_HEAD.join(",") === "country,path,note,removedAt,reason,account" &&
      waMod.indexOf('const ARCHIVE_KEY = "irx:watcharchive";') > 0 &&
      waMod.indexOf("function archiveRead(") > 0 &&
      waMod.indexOf("function archiveCsv(") > 0 &&
      waStore.indexOf("watchArchiveRead") > 0 &&
      waIndex.indexOf('pathname === "/api/watch-archive"') > 0 &&
      waIndex.indexOf("format must be json or csv") > 0,
      JSON.stringify([wl.ARCHIVE_KEY, wl.ARCHIVE_KEEP,
        wl.ARCHIVE_CSV_HEAD.join(",")]).slice(0, 200));
    wl.forget();
    const waOwner = { role: "owner", id: "USR-OWNER" };
    const waOther = { role: "owner", id: "USR-OTHER" };
    const waSources = { parties: [], listings: [], markets: [], requests: [] };
    const waToday = wl.dayOf(Date.now());
    const waTomorrow = wl.dayOf(Date.now() + 86400000);
    const waYesterday = wl.dayOf(Date.now() - 86400000);

    stage = "the remove snapshot";
    const waAdded = await wl.add({ country: "DE", path: "import" }, waOwner, waSources);
    const waId = String((waAdded.watch && waAdded.watch.id) || "");
    const waNoted = await wl.note({ id: waId, note: "archive note, one" }, waOwner);
    const waRemoved = await wl.remove({ id: waId,
      reason: "the first archive reason" }, waOwner);
    const waStored = await wl.archiveLoad();
    const waStoredRow = waStored[0] || null;
    const waFirst = await wl.archiveRead({}, waOwner);
    const waFirstRow = (waFirst.rows || [])[0] || null;
    const waCsvText = wl.archiveCsv(waFirst).replace(/^\uFEFF/, "");
    ok("a removed market leaves a snapshot with its country, path, note, by, removal time and reason, shown as its account, and the CSV has the header and the quoted note",
      waNoted.ok === true && waRemoved.ok === true && waRemoved.id === waId &&
      Boolean(waStoredRow) && waStoredRow.by === "USR-OWNER" &&
      waStoredRow.note === "archive note, one" &&
      waStoredRow.reason === "the first archive reason" &&
      waFirst.ok === true && waFirst.count === 1 && Boolean(waFirstRow) &&
      waFirstRow.country === "DE" && waFirstRow.path === "import" &&
      waFirstRow.note === "archive note, one" &&
      typeof waFirstRow.removedAt === "number" && waFirstRow.removedAt > 0 &&
      waFirstRow.reason === "the first archive reason" &&
      waFirstRow.account === "USR-OWNER" &&
      waCsvText.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      waCsvText.indexOf('DE,import,"archive note, one",') >= 0 &&
      waCsvText.indexOf(",the first archive reason,USR-OWNER") >= 0,
      JSON.stringify([waFirstRow, waCsvText.slice(0, 80)]).slice(0, 240));

    stage = "the clear snapshots";
    await wl.add({ country: "FR", path: "export" }, waOther, waSources);
    await wl.add({ country: "AE", path: "service" }, waOther, waSources);
    const waCleared = await wl.clear({ accountId: "USR-OTHER",
      reason: "the clear archive reason" }, waOwner);
    const waAfterClear = await wl.archiveRead({}, waOwner);
    const waOtherRows = (waAfterClear.rows || []).filter(function (one) {
      return one && one.account === "USR-OTHER";
    });
    ok("clearing an account keeps a snapshot for each market taken off with the same reason and account",
      waCleared.ok === true && waCleared.removed === 2 &&
      waAfterClear.ok === true && waAfterClear.count === 3 &&
      waOtherRows.length === 2 &&
      waOtherRows.some(function (one) { return one.country === "FR" && one.path === "export"; }) &&
      waOtherRows.some(function (one) { return one.country === "AE" && one.path === "service"; }) &&
      waOtherRows.every(function (one) {
        return one.reason === "the clear archive reason" && one.note === "" &&
          one.removedAt > 0;
      }),
      JSON.stringify([waCleared.removed, waAfterClear.count,
        waOtherRows]).slice(0, 240));

    stage = "the replace snapshot";
    const waRepAdd = await wl.add({ country: "ES", path: "import" }, waOwner, waSources);
    const waRepId = String((waRepAdd.watch && waRepAdd.watch.id) || "");
    await wl.note({ id: waRepId, note: "the replaced note" }, waOwner);
    const waReplaced = await wl.replace({ id: waRepId, country: "IT",
      path: "service", reason: "the replace archive reason" }, waOwner, waSources);
    const waAfterReplace = await wl.archiveRead({}, waOwner);
    const waReplaceRow = (waAfterReplace.rows || []).filter(function (one) {
      return one && one.reason === "the replace archive reason";
    })[0] || null;
    ok("a replacement keeps a snapshot of the market taken off with its note and reason, and the fresh market is not in the archive",
      waReplaced.ok === true && waAfterReplace.ok === true &&
      waAfterReplace.count === 4 && Boolean(waReplaceRow) &&
      waReplaceRow.country === "ES" && waReplaceRow.path === "import" &&
      waReplaceRow.note === "the replaced note" &&
      waReplaceRow.account === "USR-OWNER" &&
      !(waAfterReplace.rows || []).some(function (one) {
        return one && one.country === "IT" && one.path === "service";
      }),
      JSON.stringify([waAfterReplace.count, waReplaceRow]).slice(0, 240));

    stage = "the filters and the role";
    const waByOther = await wl.archiveRead({ account: "  USR-OTHER  " }, waOwner);
    const waNobody = await wl.archiveRead({ account: "USR-NOBODY" }, waOwner);
    const waLong = await wl.archiveRead({ account: "USR-" + "x".repeat(100) }, waOwner);
    const waTodayRange = await wl.archiveRead({ from: waToday, to: waToday }, waOwner);
    const waTomorrowOnly = await wl.archiveRead({ from: waTomorrow }, waOwner);
    const waYesterdayOnly = await wl.archiveRead({ to: waYesterday }, waOwner);
    const waFromToday = await wl.archiveRead({ from: waToday }, waOwner);
    const waSales = await wl.archiveRead({}, { role: "sales", id: "USR-SALES" });
    const waManager = await wl.archiveRead({}, { role: "manager", id: "USR-MANAGER" });
    const waSupplier = await wl.archiveRead({}, { role: "supplier", id: "USR-SUP" });
    const waAuditor = await wl.archiveRead({}, { role: "auditor", id: "USR-AUD" });
    const waAnon = await wl.archiveRead({}, {});
    const waBadFrom = await wl.archiveRead({ from: "2026-02-30", to: waToday }, waOwner);
    const waBadTo = await wl.archiveRead({ to: "not-a-day" }, waOwner);
    const waBadOrder = await wl.archiveRead({ from: waTomorrow, to: waToday }, waOwner);
    ok("the archive filters by account and a range of real days, an invalid range is 400 and only the owner reads it — another role is 403",
      waByOther.ok === true && waByOther.account === "USR-OTHER" &&
      waByOther.count === 2 &&
      (waByOther.rows || []).every(function (one) {
        return one && one.account === "USR-OTHER";
      }) &&
      waNobody.ok === true && waNobody.count === 0 &&
      (waNobody.rows || []).length === 0 &&
      waLong.ok === true && String(waLong.account || "").length === 80 &&
      waLong.count === 0 &&
      waTodayRange.ok === true && waTodayRange.count === 4 &&
      waFromToday.ok === true && waFromToday.count === 4 &&
      waTomorrowOnly.ok === true && waTomorrowOnly.count === 0 &&
      waYesterdayOnly.ok === true && waYesterdayOnly.count === 0 &&
      waSales.status === 403 && waManager.status === 403 &&
      waSupplier.status === 403 && waAuditor.status === 403 &&
      waAnon.status === 403 &&
      waBadFrom.status === 400 && waBadTo.status === 400 &&
      waBadOrder.status === 400,
      JSON.stringify([waByOther.count, waNobody.count, waTodayRange.count,
        waSales.status, waManager.status, waBadFrom.status]).slice(0, 220));

    stage = "the cap of two hundred";
    wl.forget();
    const waSnaps = [];
    for (let waI = 200; waI >= 0; waI -= 1) {
      waSnaps.push(wl.archiveSnap({ country: "AA", path: "domestic", note: "",
        by: "USR-CAP" }, "r" + waI, Date.now() + waI));
    }
    await wl.archivePush(waSnaps);
    const waCapped = await wl.archiveRead({}, waOwner);
    const waReasons = (waCapped.rows || []).map(function (one) { return one.reason; });
    ok("the archive keeps only the two hundred newest snapshots and drops the oldest",
      waCapped.ok === true && waCapped.count === 200 &&
      waReasons.length === 200 && waReasons[0] === "r200" &&
      waReasons[199] === "r1" && waReasons.indexOf("r0") === -1,
      JSON.stringify([waCapped.count, waReasons[0], waReasons[199],
        waReasons.indexOf("r0")]).slice(0, 200));
    wl.forget();
  } catch (err) {
    ok("the watch archive rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 107: the import of the watch list with the optional note column —
   a line is country,path or country,path,note with the CSV quoting of a note
   that holds a comma, a quote or a newline; the note follows the owner's note
   rules (trimmed to three hundred characters, no @, no REQ-…) and a bad note
   is 400 naming its line; an existing market keeps its note and is counted in
   existing, and a new market is saved with its note and its previous reading;
   the exported CSV with the header country,path,note imports again ---- */
(async function () {
  let stage = "the note column of the import lines";
  try {
    const wl = require("../server/watchlist.js");
    wl.forget();
    const wnLines = wl.linesOf("\uFEFFcountry,path\nDE,import\nFR,export,\n" +
      "AE,service,\"Check, then call\"\nIT,service,\"Say \"\"hello\"\"\"\n" +
      "SE,export,\"  padded note  \"\n");
    const wnHead = wl.linesOf("country,path,note\nDE,import,note one\n");
    const wnMulti = wl.linesOf("country,path,note\nDE,import,\"line one\nline two\"\n" +
      "FR,export,last\n");
    ok("the import lines accept an optional third note column, quoted commas and quotes, a quoted newline and both headers, and a two-column line has an empty note",
      wnLines.ok === true && wnLines.lines.length === 5 &&
      wnLines.lines[0].country === "DE" && wnLines.lines[0].path === "import" &&
      wnLines.lines[0].note === "" && wnLines.lines[0].line === 2 &&
      wnLines.lines[1].country === "FR" && wnLines.lines[1].note === "" &&
      wnLines.lines[2].country === "AE" && wnLines.lines[2].path === "service" &&
      wnLines.lines[2].note === "Check, then call" && wnLines.lines[2].line === 4 &&
      wnLines.lines[3].country === "IT" && wnLines.lines[3].note === "Say \"hello\"" &&
      wnLines.lines[3].line === 5 &&
      wnLines.lines[4].country === "SE" && wnLines.lines[4].note === "padded note" &&
      wnLines.lines[4].line === 6 &&
      wnHead.ok === true && wnHead.lines.length === 1 &&
      wnHead.lines[0].country === "DE" && wnHead.lines[0].path === "import" &&
      wnHead.lines[0].note === "note one" && wnHead.lines[0].line === 2 &&
      wnMulti.ok === true && wnMulti.lines.length === 2 &&
      wnMulti.lines[0].country === "DE" && wnMulti.lines[0].line === 2 &&
      wnMulti.lines[0].note === "line one\nline two" &&
      wnMulti.lines[1].country === "FR" && wnMulti.lines[1].line === 4 &&
      wnMulti.lines[1].note === "last",
      JSON.stringify([wnLines.lines, wnHead.lines, wnMulti.lines]).slice(0, 240));

    stage = "the note rules of the import";
    const wnOwner = { role: "owner", id: "USR-OWNER" };
    const wnSources = { parties: [], listings: [], markets: [], requests: [] };
    const wnBadLong = wl.linesOf("country,path,note\nDE,import," + "x".repeat(301) + "\n");
    const wnBadEmail = wl.linesOf("DE,import,write to me@example.com\n");
    const wnBadReq = wl.linesOf("DE,import,see REQ-123 and follow\n");
    const wnBadCols = wl.linesOf("DE,import,one,two\n");
    const wnBadQuote = wl.linesOf("DE,import,\"not closed\n");
    const wnPartial = await wl.importText({ text: "country,path,note\n" +
      "PT,import,fine note\nGR,import,\"ok\"\nRO,import,bad@mail\n" }, wnOwner, wnSources);
    const wnAfterPartial = await wl.list({}, wnOwner, wnSources);
    ok("an imported note follows the owner's note rules — trimmed and at most three hundred characters, no email (@) and no case id (REQ-…) — and a bad note or line is 400 naming its line and imports nothing",
      wnBadLong.ok === false && wnBadLong.status === 400 && wnBadLong.line === 2 &&
      String(wnBadLong.error || "").indexOf("line 2") >= 0 &&
      String(wnBadLong.error || "").indexOf("300") >= 0 &&
      wnBadEmail.ok === false && wnBadEmail.status === 400 && wnBadEmail.line === 1 &&
      String(wnBadEmail.error || "").indexOf("line 1") >= 0 &&
      wnBadReq.ok === false && wnBadReq.status === 400 && wnBadReq.line === 1 &&
      String(wnBadReq.error || "").indexOf("line 1") >= 0 &&
      wnBadCols.ok === false && wnBadCols.status === 400 && wnBadCols.line === 1 &&
      wnBadQuote.ok === false && wnBadQuote.status === 400 && wnBadQuote.line === 1 &&
      wnPartial.ok === false && wnPartial.status === 400 && wnPartial.line === 4 &&
      String(wnPartial.error || "").indexOf("line 4") >= 0 &&
      wnAfterPartial.ok === true && wnAfterPartial.count === 0 &&
      (wnAfterPartial.watches || []).length === 0,
      JSON.stringify([wnBadLong, wnBadEmail, wnBadReq, wnBadCols, wnBadQuote,
        wnPartial]).slice(0, 240));

    stage = "the note of the imported market";
    wl.forget();
    await wl.add({ country: "DE", path: "import" }, wnOwner, wnSources);
    const wnSeed = await wl.list({}, wnOwner, wnSources);
    const wnSeedRow = (wnSeed.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    await wl.note({ id: wnSeedRow && wnSeedRow.id, note: "old note stays" }, wnOwner);
    const wnImported = await wl.importText({ text: "country,path,note\n" +
      "DE,import,attempted change\nFR,import,\"  New note, with comma  \"\n" +
      "AE,service,\"Say \"\"hello\"\" twice\"\nIT,service\nES,import,\n" +
      "FR,import,second note\n" }, wnOwner, wnSources);
    const wnList = await wl.list({}, wnOwner, wnSources);
    const wnRow = function (country, path) {
      return (wnList.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    ok("the import saves a note on a new market with its previous reading, leaves an existing market's note as it is and counts it, and a two-column line leaves the note empty",
      wnImported.ok === true && wnImported.added === 4 && wnImported.existing === 2 &&
      Array.isArray(wnImported.ids) && wnImported.ids.length === 4 &&
      wnList.ok === true && wnList.count === 5 &&
      Boolean(wnRow("DE", "import")) &&
      wnRow("DE", "import").id === (wnSeedRow && wnSeedRow.id) &&
      wnRow("DE", "import").note === "old note stays" &&
      Boolean(wnRow("FR", "import")) && wnRow("FR", "import").note === "New note, with comma" &&
      wnRow("FR", "import").previous && wnRow("FR", "import").by === "USR-OWNER" &&
      Boolean(wnRow("AE", "service")) && wnRow("AE", "service").note === "Say \"hello\" twice" &&
      wnRow("AE", "service").previous &&
      Boolean(wnRow("IT", "service")) && wnRow("IT", "service").note === "" &&
      wnRow("IT", "service").previous &&
      Boolean(wnRow("ES", "import")) && wnRow("ES", "import").note === "",
      JSON.stringify([wnImported.added, wnImported.existing,
        wnRow("FR", "import"), wnRow("DE", "import")]).slice(0, 240));

    stage = "the CSV of the list imports again";
    const wnIt = wnRow("IT", "service");
    await wl.note({ id: wnIt && wnIt.id, note: "line one\nline two" }, wnOwner);
    const wnFull = await wl.list({}, wnOwner, wnSources);
    const wnCsv = wl.csv(wnFull.watches);
    const wnCleared = await wl.clear({ accountId: "USR-OWNER",
      reason: "the note import check is done" }, wnOwner);
    const wnAgain = await wl.importText({ text: wnCsv }, wnOwner, wnSources);
    const wnBack = await wl.list({}, wnOwner, wnSources);
    const wnBackRow = function (country, path) {
      return (wnBack.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    ok("the exported CSV with the header country,path,note, its quoted commas and quotes and its quoted newline imports again with every note restored",
      wnCsv.indexOf("\uFEFFcountry,path,note") === 0 &&
      wnCsv.indexOf('FR,import,"New note, with comma"') >= 0 &&
      wnCsv.indexOf('AE,service,"Say ""hello"" twice"') >= 0 &&
      wnCsv.indexOf('IT,service,"line one\nline two"') >= 0 &&
      wnCleared.ok === true && wnCleared.removed === 5 &&
      wnAgain.ok === true && wnAgain.added === 5 && wnAgain.existing === 0 &&
      wnBack.ok === true && wnBack.count === 5 &&
      wnBackRow("DE", "import") && wnBackRow("DE", "import").note === "old note stays" &&
      wnBackRow("FR", "import") && wnBackRow("FR", "import").note === "New note, with comma" &&
      wnBackRow("AE", "service") && wnBackRow("AE", "service").note === "Say \"hello\" twice" &&
      wnBackRow("IT", "service") && wnBackRow("IT", "service").note === "line one\nline two" &&
      wnBackRow("ES", "import") && wnBackRow("ES", "import").note === "" &&
      wnBackRow("FR", "import").previous,
      JSON.stringify([wnAgain.added, wnAgain.existing, wnBack.count,
        wnCsv.split("\n").slice(0, 4)]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch note import rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 108: the weekly digests queued in the outbox shown on the watch
   panel — GET /api/watch-digest also returns the WATCHWEEK rows already in
   the outbox: the week, the account, that week's markets with the reason of
   each and the time queued, with no contact and no case id; the panel of the
   command page shows the list with a read button that asks the server; the
   access stays records:all and POST queues as before ---- */
(function () {
  let stage = "the queued weekly digests";
  try {
    const wd = require("../server/watchdigest.js");
    const wqFs = require("fs");
    const wqPath = require("path");
    const wqRead = function (name) {
      return wqFs.readFileSync(wqPath.join(__dirname, "..", name), "utf8");
    };
    const wqMod = wqRead("server/watchdigest.js");
    const wqStore = wqRead("server/store.js");
    const wqIndex = wqRead("server/index.js");
    const wqPage = wqRead("irx-command.html");
    const wqOwner = { role: "owner", id: "USR-OWNER" };
    const wqWatches = [
      { id: "WCH-Q1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-Q2", country: "DE", path: "import", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-Q3", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const wqRequests = [
      { id: "REQ-Q1", status: "received", product: "Pistachio kernels", qty: 5,
        destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
      { id: "REQ-Q2", status: "received", product: "Pistachio kernels", qty: 4,
        destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 },
      { id: "REQ-Q3", status: "received", product: "Pistachio kernels", qty: 2,
        destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
    ];
    const wqSources = { parties: [], listings: [], markets: [],
      requests: wqRequests, watches: wqWatches };
    const wqPlan = wd.read({ day: "2026-04-10" }, wqSources, wqOwner);
    const wqRowA = (wqPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const wqRowB = (wqPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const wqBodyA = wqRowA ? wd.outboxOf(wqRowA, 5000).body : "";
    const wqBodyB = wqRowB ? wd.outboxOf(wqRowB, 7000).body : "";
    const wqOutbox = [
      { id: "OUT-Q1", at: 5000, channel: "internal", to: "USR-A",
        idempotencyKey: "WATCHWEEK:2026-W15:USR-A", status: "queued",
        body: wqBodyA },
      { id: "OUT-Q2", at: 7000, channel: "internal", to: "USR-B",
        idempotencyKey: "WATCHWEEK:2026-W16:USR-B", status: "queued",
        body: wqBodyB },
      { id: "OUT-Q3", at: 8000, channel: "internal", to: "USR-A",
        idempotencyKey: "OTHER:2026-W15:USR-A", status: "queued",
        body: "not a digest" }
    ];
    const wqReadOut = wd.read({ day: "2026-04-11" },
      Object.assign({}, wqSources, { outbox: wqOutbox }), wqOwner);
    const wqDigests = wqReadOut.queuedDigests || [];
    const wqFirst = wqDigests[0] || null;
    const wqSecond = wqDigests[1] || null;
    const wqText = JSON.stringify(wqReadOut);
    ok("the weekly digest reading returns the queued WATCHWEEK rows from the outbox with week, account, markets and reasons and the queued time, newest first and with no contact or case id",
      wqPlan.ok === true && wqReadOut.ok === true &&
      Array.isArray(wqDigests) && wqDigests.length === 2 &&
      wqFirst && wqFirst.key === "WATCHWEEK:2026-W16:USR-B" &&
      wqFirst.week === "2026-W16" && wqFirst.accountId === "USR-B" &&
      wqFirst.queuedAt === 7000 && wqFirst.at === 7000 &&
      wqFirst.count === 1 && wqFirst.markets.length === 1 &&
      wqFirst.markets[0].country === "OM" && wqFirst.markets[0].path === "export" &&
      wqFirst.markets[0].reasons[0] ===
        "1 new case asks in this market since the previous reading" &&
      wqSecond && wqSecond.week === "2026-W15" && wqSecond.accountId === "USR-A" &&
      wqSecond.queuedAt === 5000 && wqSecond.markets.length === 2 &&
      wqSecond.markets[0].country === "DE" &&
      wqSecond.markets[0].path === "export" &&
      wqSecond.markets[0].reasons.length === 3 &&
      wqSecond.markets[0].reasons.indexOf(
        "1 new case asks in this market since the previous reading") >= 0 &&
      wqSecond.markets[0].reasons.indexOf(
        "5 more quantity is asked in this market since the previous reading") >= 0 &&
      wqSecond.markets[1].path === "import" &&
      wqSecond.markets[1].reasons.indexOf(
        "4 more quantity is asked in this market since the previous reading") >= 0 &&
      wqDigests.every(function (one) {
        return one && one.key.indexOf("WATCHWEEK:") === 0 && one.week &&
          one.accountId && Array.isArray(one.markets) && one.queuedAt > 0;
      }) &&
      wqText.indexOf("@") === -1 && wqText.indexOf("REQ-") === -1 &&
      wqText.indexOf("REQ-Q1") === -1 && wqText.indexOf('"email"') === -1 &&
      wqText.indexOf('"phone"') === -1 &&
      wqReadOut.rows.length === 2 &&
      (wqReadOut.rows || []).filter(function (one) {
        return one && one.accountId === "USR-A";
      })[0].queued === true &&
      (wqReadOut.rows || []).filter(function (one) {
        return one && one.accountId === "USR-B";
      })[0].queued === false,
      JSON.stringify([wqFirst, wqSecond]).slice(0, 240));

    stage = "the digest panel";
    ok("the digest panel of the command page shows the weekly digests list with a read button that asks the server, the route and store keep records:all, and POST is unchanged",
      wqMod.indexOf("function queuedDigestOf(") > 0 &&
      wqMod.indexOf("function marketsFromBody(") > 0 &&
      wqMod.indexOf("queuedDigests: queuedDigestsOf(queuedRows)") > 0 &&
      wqStore.indexOf("watchdigest.read(") > 0 &&
      wqStore.indexOf("outboxRows()") > 0 &&
      wqIndex.indexOf('pathname === "/api/watch-digest"') > 0 &&
      wqIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      wqIndex.indexOf("store.watchDigestRead(") > 0 &&
      wqIndex.indexOf("store.watchDigestRun(") > 0 &&
      wqPage.indexOf('roomLoadButton("wd-load", "wlDigestLoad")') > 0 &&
      wqPage.indexOf("id='wlDigestOut'") > 0 &&
      wqPage.indexOf('if (act === "wd-load")') > 0 &&
      wqPage.indexOf("ROOM.data.watchDigest") > 0 &&
      wqPage.indexOf("queuedDigests") > 0 &&
      (wqPage.match(/wlDigestTitle:/g) || []).length === 2 &&
      (wqPage.match(/wlDigestLoad:/g) || []).length === 2 &&
      (wqPage.match(/wlDigestNone:/g) || []).length === 2,
      JSON.stringify([wqMod.indexOf("queuedDigestsOf(queuedRows)"),
        wqPage.indexOf("id='wlDigestOut'"),
        wqIndex.indexOf('store.watchDigestRead(')]).slice(0, 200));
  } catch (err) {
    ok("the weekly digest panel rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 109: the removed market archive on the watch panel — GET
   /api/watch-archive takes the account and the two real days and answers the
   rows as JSON or the same filter as a CSV file; the watch panel has the form
   with its read button and its CSV button, the empty line and the server's
   error, and the page decides no rule of its own ---- */
(function () {
  let stage = "the archive panel";
  try {
    const waFs = require("fs");
    const waPath = require("path");
    const waRead = function (name) {
      return waFs.readFileSync(waPath.join(__dirname, "..", name), "utf8");
    };
    const waPage = waRead("irx-command.html");
    const waIndex = waRead("server/index.js");
    const waList = waRead("server/watchlist.js");
    ok("the watch panel's archive reads /api/watch-archive with the form's account and days, shows the rows and offers the same filter as a CSV file",
      waIndex.indexOf('pathname === "/api/watch-archive"') > 0 &&
      waIndex.indexOf("store.watchArchiveRead(") > 0 &&
      waList.indexOf("async function archiveRead(") > 0 &&
      waList.indexOf("function archiveCsv(") > 0 &&
      waPage.indexOf("id='wlArchiveForm'") > 0 &&
      waPage.indexOf('roomField("wlArchiveAccountIn"') > 0 &&
      waPage.indexOf('roomField("wlArchiveFromIn"') > 0 &&
      waPage.indexOf('roomField("wlArchiveToIn"') > 0 &&
      waPage.indexOf("id='wlArchiveOut'") > 0 &&
      waPage.indexOf("data-wacsv='1'") > 0 &&
      waPage.indexOf('roomLoad("watchArchive", wlArchiveUrl("json"))') > 0 &&
      waPage.indexOf('fetch(wlArchiveUrl("csv")') > 0 &&
      waPage.indexOf('download("irx-watch-archive.csv"') > 0 &&
      waPage.indexOf("ROOM.data.watchArchive") > 0 &&
      (waPage.match(/wlArchiveTitle:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveHint:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveAccount:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveFrom:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveTo:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveLoad:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveCsv:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveCountry:/g) || []).length === 2 &&
      (waPage.match(/wlArchivePath:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveNote:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveRemoved:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveReason:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveAccountCol:/g) || []).length === 2 &&
      (waPage.match(/wlArchiveNone:/g) || []).length === 2,
      JSON.stringify([waPage.indexOf("id='wlArchiveForm'"),
        waPage.indexOf("data-wacsv='1'"),
        waPage.indexOf('roomLoad("watchArchive"')]).slice(0, 200));
  } catch (err) {
    ok("the archive panel rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 110: the weekly digest CSV — GET /api/watch-digest with
   format=csv returns the queued WATCHWEEK rows as a file with the header
   week,account,country,path,reasons,queuedAt, one line per market and no
   contact or case id; the watch panel has a CSV button beside the weekly
   digest list that asks the server for that file; an unknown format is 400 ---- */
(function () {
  let stage = "the digest csv";
  try {
    const dc = require("../server/watchdigest.js");
    const dcFs = require("fs");
    const dcPath = require("path");
    const dcRead = function (name) {
      return dcFs.readFileSync(dcPath.join(__dirname, "..", name), "utf8");
    };
    const dcMod = dcRead("server/watchdigest.js");
    const dcIndex = dcRead("server/index.js");
    const dcPage = dcRead("irx-command.html");
    const dcReport = {
      queuedDigests: [
        { week: "2026-W16", accountId: "USR-B", queuedAt: 7000,
          markets: [{ country: "OM", path: "export",
            reasons: ["1 new case asks in this market since the previous reading"] }] },
        { week: "2026-W15", accountId: "USR-A", queuedAt: 5000,
          markets: [
            { country: "DE", path: "export",
              reasons: [
                "1 new case asks in this market since the previous reading",
                "the missing side of the gap changed since the previous reading (buyer, listing)"
              ] },
            { country: "DE", path: "import",
              reasons: ["4 more quantity is asked in this market since the previous reading"] }
          ] },
        { week: "2026-W14", accountId: "USR-C", queuedAt: 3000, markets: [] }
      ]
    };
    const dcRows = dc.rows(dcReport);
    const dcCsv = dc.csv(dcReport);
    const dcLines = dcCsv.split("\n").filter(function (one) { return one.length > 0; });
    ok("the weekly digest CSV carries the header week,account,country,path,reasons,queuedAt and one line per market of each queued digest, defused and quoted, with no contact or case id",
      dc.CSV_HEAD.join(",") === "week,account,country,path,reasons,queuedAt" &&
      dcRows.length === 5 && dcRows[0].join(",") === "week,account,country,path,reasons,queuedAt" &&
      dcLines.length === 5 &&
      dcCsv.charCodeAt(0) === 0xFEFF &&
      dcCsv.indexOf("\uFEFFweek,account,country,path,reasons,queuedAt") === 0 &&
      dcLines[1] === "2026-W16,USR-B,OM,export,1 new case asks in this market since the previous reading,7000" &&
      dcCsv.indexOf('2026-W15,USR-A,DE,export,"1 new case asks in this market since the previous reading; the missing side of the gap changed since the previous reading (buyer, listing)",5000') >= 0 &&
      dcCsv.indexOf("2026-W15,USR-A,DE,import,4 more quantity is asked in this market since the previous reading,5000") >= 0 &&
      dcCsv.indexOf("2026-W14,USR-C,,,,3000") >= 0 &&
      dcCsv.indexOf("@") === -1 && dcCsv.indexOf("REQ-") === -1 &&
      dcCsv.indexOf('"email"') === -1 && dcCsv.indexOf('"phone"') === -1 &&
      dcMod.indexOf("function csv(") > 0 &&
      dcMod.indexOf('const CSV_HEAD = ["week", "account", "country", "path", "reasons", "queuedAt"];') > 0,
      JSON.stringify(dcLines.slice(0, 3)).slice(0, 240));

    stage = "the digest csv route and button";
    ok("the weekly digest route answers format=csv with the queued WATCHWEEK rows as a file, an unknown format is 400, and the watch panel has the CSV button beside the weekly digest list",
      dcIndex.indexOf('const wdFormat = url.searchParams.get("format") || "json";') > 0 &&
      dcIndex.indexOf("wdRules.csv(listed)") > 0 &&
      dcIndex.indexOf("filename=irx-watch-digest.csv") > 0 &&
      dcIndex.indexOf("store.watchDigestRead(") > 0 &&
      dcPage.indexOf("data-wdcsv='1'") > 0 &&
      dcPage.indexOf('fetch("/api/watch-digest?format=csv"') > 0 &&
      dcPage.indexOf('download("irx-watch-digest.csv"') > 0 &&
      (dcPage.match(/wlDigestCsv:/g) || []).length === 2,
      JSON.stringify([dcPage.indexOf("data-wdcsv='1'"),
        dcIndex.indexOf("filename=irx-watch-digest.csv")]).slice(0, 200));
  } catch (err) {
    ok("the weekly digest CSV rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 111: the daily watch digest in the outbox — for each account
   with a watched market that has a new gap or new demand since its previous
   reading, one outbox row on the internal channel with the day's key
   WATCHDAY:<day>:<account>, the list of that day's markets and the reason of
   each, with no contact and no case id, once for each account in each day; a
   second run of the same day adds nothing; the panel of the watch list has
   the read and queue buttons ---- */
(function () {
  let stage = "the day and the key";
  try {
    const dd = require("../server/watchdaily.js");
    const ddBypass = require("../server/bypass.js");
    const ddOutbox = require("../server/outbox.js");
    const ddRbac = require("../server/rbac.js");
    const ddFs = require("fs");
    const ddPath = require("path");
    const ddRead = function (name) {
      return ddFs.readFileSync(ddPath.join(__dirname, "..", name), "utf8");
    };
    const ddMod = ddRead("server/watchdaily.js");
    const ddIndex = ddRead("server/index.js");
    const ddStore = ddRead("server/store.js");
    const ddPage = ddRead("irx-command.html");
    const ddOwner = { role: "owner", id: "USR-OWNER" };
    const ddSales = { role: "sales", id: "USR-SALES" };

    ok("the day is a real UTC day and the daily digest key is one day and one account",
      dd.CHANNEL === "internal" && dd.KEY_PREFIX === "WATCHDAY:" && dd.KEEP === 200 &&
      dd.dayOf("2026-04-10") === "2026-04-10" && dd.dayOf("2026-02-30") === "" &&
      dd.keyOf("2026-04-10", "USR-A") === "WATCHDAY:2026-04-10:USR-A" &&
      dd.keyOf("2026-04-10", "USR-A") !== dd.keyOf("2026-04-11", "USR-A") &&
      dd.keyOf("2026-04-10", "USR-A") !== dd.keyOf("2026-04-10", "USR-B") &&
      dd.dayOfKey("WATCHDAY:2026-04-10:USR-A") === "2026-04-10" &&
      dd.dayOfKey("WATCHDAY:2026-02-30:USR-A") === "" &&
      dd.dayOfKey("WATCHWEEK:2026-W15:USR-A") === "" &&
      ddMod.indexOf('const KEY_PREFIX = "WATCHDAY:";') > 0 &&
      ddMod.indexOf('require("./watchlist.js")') > 0 &&
      ddMod.indexOf("watchlist.rowOf(record, rows)") > 0,
      JSON.stringify([dd.keyOf("2026-04-10", "USR-A"),
        dd.dayOfKey("WATCHDAY:2026-02-30:USR-A")]).slice(0, 200));

    stage = "the scoped account and the bad day";
    const ddScoped = dd.read({ day: "2026-04-10" }, { watches: [] }, ddSales);
    const ddBadDay = dd.read({ day: "2026-02-30" }, { watches: [] }, ddOwner);
    ok("a scoped account reads no daily digest and a day that is no date is 400",
      ddScoped.ok === false && ddScoped.status === 403 &&
      ddBadDay.ok === false && ddBadDay.status === 400,
      JSON.stringify([ddScoped.status, ddBadDay.status]));

    stage = "the digest rows";
    const ddWatches = [
      { id: "WCH-A1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-A2", country: "FR", path: "import", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-A3", country: "DE", path: "import", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-B1", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const ddSources = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-D1", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-D2", status: "received", product: "Pistachio kernels", qty: 4,
          destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 },
        { id: "REQ-D3", status: "received", product: "Pistachio kernels", qty: 2,
          destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
      ]
    };
    const ddPlan = dd.read({ day: "2026-04-10" }, {
      watches: ddWatches, parties: ddSources.parties, requests: ddSources.requests,
      listings: ddSources.listings, markets: ddSources.markets, outbox: [] }, ddOwner);
    const ddRowA = (ddPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const ddRowB = (ddPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const ddPlanText = JSON.stringify(ddPlan);
    ok("each account with a watched market that has something new on the day gets its own daily row with that day's markets and reasons and no case id",
      ddPlan.ok === true && ddPlan.channel === "internal" &&
      ddPlan.day === "2026-04-10" && ddPlan.accounts === 2 &&
      ddPlan.rows.length === 2 && ddPlan.counts.accounts === 2 &&
      ddPlan.counts.markets === 3 &&
      Boolean(ddRowA) && ddRowA.key === "WATCHDAY:2026-04-10:USR-A" &&
      ddRowA.day === "2026-04-10" && ddRowA.queued === false && ddRowA.count === 2 &&
      ddRowA.markets.length === 2 &&
      ddRowA.markets.every(function (one) { return one.country === "DE"; }) &&
      ddRowA.markets[0].path === "export" && ddRowA.markets[1].path === "import" &&
      ddRowA.markets[0].newCases === 1 && ddRowA.markets[0].newQty === 5 &&
      ddRowA.markets[0].gapNew === true &&
      ddRowA.markets[0].reasons.indexOf("1 new case asks in this market since the previous reading") >= 0 &&
      ddRowA.markets[0].reasons.indexOf("5 more quantity is asked in this market since the previous reading") >= 0 &&
      ddRowA.markets[0].reasons.indexOf("a gap is open in this market and none was open at the previous reading") >= 0 &&
      ddRowA.markets[1].newCases === 1 && ddRowA.markets[1].newQty === 4 &&
      Boolean(ddRowB) && ddRowB.key === "WATCHDAY:2026-04-10:USR-B" &&
      ddRowB.count === 1 && ddRowB.markets[0].country === "OM" &&
      ddRowB.markets[0].path === "export" && ddRowB.markets[0].newCases === 1 &&
      ddPlanText.indexOf("REQ-") === -1 && ddPlanText.indexOf("@") === -1 &&
      ddPlanText.indexOf('"email"') === -1 && ddPlanText.indexOf('"phone"') === -1,
      JSON.stringify(ddRowA && ddRowA.markets).slice(0, 240));

    stage = "the changed side";
    const ddMoved = dd.read({ day: "2026-04-10" }, {
      watches: [
        { id: "WCH-C1", country: "DE", path: "export", by: "USR-C",
          reading: { at: 1, cases: 1, qty: 5,
            gap: { side: "buyer", missing: ["buyer", "listing"] } } },
        { id: "WCH-C2", country: "FR", path: "import", by: "USR-C",
          reading: { at: 1, cases: 0, qty: 0, gap: null } }
      ],
      parties: [], requests: [
        { id: "REQ-D4", status: "received", product: "Pistachio kernels", qty: 5,
          destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 }
      ],
      listings: [{ id: "LST-D1", status: "published", country: "DE", path: "export",
        product: "Pistachio kernels" }],
      markets: []
    }, ddOwner);
    const ddMovedRow = (ddMoved.rows || [])[0] || null;
    const ddMovedMarket = ddMovedRow ? (ddMovedRow.markets || [])[0] || null : null;
    ok("a gap whose missing side changed since the previous reading is in the day with its reason, and a market with nothing new is not",
      ddMoved.ok === true && ddMoved.accounts === 1 && Boolean(ddMovedRow) &&
      ddMovedRow.key === "WATCHDAY:2026-04-10:USR-C" &&
      ddMovedRow.count === 1 && Boolean(ddMovedMarket) &&
      ddMovedMarket.gapNew === true && ddMovedMarket.newCases === 0 &&
      ddMovedMarket.newQty === 0 && ddMovedMarket.reasons.length === 1 &&
      ddMovedMarket.reasons[0] ===
        "the missing side of the gap changed since the previous reading (buyer)",
      JSON.stringify(ddMovedMarket).slice(0, 200));

    stage = "the words and the outbox";
    const ddWords = dd.wordsFor(ddRowA);
    const ddScan = ddBypass.scan({ text: [ddWords.fa, ddWords.en] });
    ok("the words of the daily digest list that day's markets with the reason of each and carry no contact and no case id",
      ddWords.en.indexOf("2026-04-10") >= 0 &&
      ddWords.en.indexOf("DE / export") >= 0 &&
      ddWords.en.indexOf("DE / import") >= 0 &&
      ddWords.en.indexOf("1 new case asks in this market since the previous reading") >= 0 &&
      ddWords.fa.indexOf("2026-04-10") >= 0 && ddWords.fa.indexOf("DE") >= 0 &&
      ddWords.fa.indexOf("صادرات") >= 0 &&
      ddWords.en.indexOf("@") === -1 && ddWords.fa.indexOf("@") === -1 &&
      ddWords.en.indexOf("REQ-") === -1 &&
      ddScan.held === false && ddScan.flags.email === false &&
      ddScan.flags.phone === false && ddScan.flags.link === false &&
      ddScan.flags.handle === false && ddScan.flags.qr === false &&
      ddScan.flags.logo === false && ddScan.flags.price === false,
      JSON.stringify([ddWords.en.slice(0, 160), ddScan.flags]).slice(0, 240));

    const ddQueueDoc = { alerts: [], outbox: [] };
    const ddOutboxRow = dd.outboxOf(ddRowA, 5000);
    const ddQueued = ddOutbox.queue(ddQueueDoc, ddOutboxRow);
    const ddQueuedEntry = (ddQueued && ddQueued.entry) || {};
    const ddQueuedAgain = ddOutbox.queue(ddQueueDoc, ddOutboxRow);
    const ddBack = dd.marketsFromBody(ddOutboxRow.body);
    ok("the outbox row waits on the internal channel for the account with its daily key, the same day is one row and the words read back as that day's markets",
      ddOutboxRow.channel === "internal" && ddOutboxRow.to === "USR-A" &&
      ddOutboxRow.key === "WATCHDAY:2026-04-10:USR-A" && ddOutboxRow.at === 5000 &&
      ddOutboxRow.body === ddWords.en &&
      ddQueued.ok === true && ddQueuedEntry.channel === "internal" &&
      ddQueuedEntry.to === "USR-A" && ddQueuedEntry.status === "queued" &&
      ddQueuedEntry.idempotencyKey === "WATCHDAY:2026-04-10:USR-A" &&
      String(ddQueuedEntry.body || "").indexOf("DE / export") >= 0 &&
      String(ddQueuedEntry.body || "").indexOf("@") === -1 &&
      String(ddQueuedEntry.body || "").indexOf("REQ-") === -1 &&
      ddQueuedAgain.repeated === true &&
      ddQueuedAgain.entry && ddQueuedAgain.entry.id === ddQueuedEntry.id &&
      ddBack.length === 2 && ddBack[0].country === "DE" &&
      ddBack[0].path === "export" && ddBack[0].reasons.length >= 1,
      JSON.stringify(ddQueuedEntry).slice(0, 240));

    const ddWeeklyRow = { id: "OUT-WK1", at: 4000, channel: "internal", to: "USR-A",
      idempotencyKey: "WATCHWEEK:2026-W15:USR-A", status: "queued",
      body: "Your watch list for the week 2026-W15: DE / export — something new." };
    const ddAgain = dd.read({ day: "2026-04-10" }, {
      watches: ddWatches, parties: ddSources.parties, requests: ddSources.requests,
      listings: ddSources.listings, markets: ddSources.markets,
      outbox: ddQueueDoc.outbox.concat([ddWeeklyRow]) }, ddOwner);
    const ddAgainA = (ddAgain.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const ddAgainB = (ddAgain.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const ddQueuedFirst = (ddAgain.queuedDigests || [])[0] || null;
    const ddAgainText = JSON.stringify(ddAgain);
    const ddNextDay = dd.read({ day: "2026-04-11" }, {
      watches: ddWatches, parties: ddSources.parties, requests: ddSources.requests,
      listings: ddSources.listings, markets: ddSources.markets,
      outbox: ddQueueDoc.outbox }, ddOwner);
    const ddNextA = (ddNextDay.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    ok("a second run in the same day is already queued for that account and another account is its own row, the queued daily rows are read back with day, account, markets and queued time, and the next day is a new row",
      ddAgain.ok === true && ddAgain.day === "2026-04-10" &&
      Boolean(ddAgainA) && ddAgainA.queued === true &&
      ddAgainA.outboxId === ddQueuedEntry.id &&
      Boolean(ddAgainB) && ddAgainB.queued === false &&
      ddAgain.counts.queued === 1 && ddAgain.counts.fresh === 1 &&
      Array.isArray(ddAgain.queuedDigests) && ddAgain.queuedDigests.length === 1 &&
      Boolean(ddQueuedFirst) &&
      ddQueuedFirst.key === "WATCHDAY:2026-04-10:USR-A" &&
      ddQueuedFirst.day === "2026-04-10" && ddQueuedFirst.accountId === "USR-A" &&
      ddQueuedFirst.queuedAt === 5000 && ddQueuedFirst.at === 5000 &&
      ddQueuedFirst.count === 2 && ddQueuedFirst.markets.length === 2 &&
      ddQueuedFirst.markets[0].country === "DE" &&
      ddQueuedFirst.markets[0].path === "export" &&
      ddQueuedFirst.markets[0].reasons.indexOf(
        "1 new case asks in this market since the previous reading") >= 0 &&
      ddQueuedFirst.markets[1].path === "import" &&
      ddAgainText.indexOf("@") === -1 && ddAgainText.indexOf("REQ-") === -1 &&
      ddNextDay.ok === true && ddNextDay.day === "2026-04-11" &&
      Boolean(ddNextA) && ddNextA.queued === false &&
      ddNextA.key === "WATCHDAY:2026-04-11:USR-A" &&
      ddNextA.key !== ddAgainA.key,
      JSON.stringify([ddAgain.counts, ddQueuedFirst && ddQueuedFirst.key]).slice(0, 240));

    stage = "the route and the panel";
    ok("the daily digest is a route with the right of records:all, the store hands it the watched markets and the outbox and queues WATCHDAY rows with an audit line, and the watch panel has the read and queue buttons and the daily list",
      ddRbac.permissionFor("GET", "/api/watch-daily") === "records:all" &&
      ddRbac.permissionFor("POST", "/api/watch-daily") === "records:all" &&
      ddRbac.allows("sales", "records:all") === false &&
      ddIndex.indexOf('pathname === "/api/watch-daily"') > 0 &&
      ddIndex.indexOf('refuses(req, res, "records:all")') > 0 &&
      ddIndex.indexOf("store.watchDailyRead(") > 0 &&
      ddIndex.indexOf("store.watchDailyRun(") > 0 &&
      ddStore.indexOf('const watchdaily = require("./watchdaily.js");') > 0 &&
      ddStore.indexOf("watchDailyRead: watchDailyRead") > 0 &&
      ddStore.indexOf("watchDailyRun: guarded(watchDailyRun)") > 0 &&
      ddStore.indexOf("watchdaily.read(") > 0 &&
      ddStore.indexOf("watchdaily.outboxOf(") > 0 &&
      ddStore.indexOf("outbox.queue(draft,") > 0 &&
      ddStore.indexOf('action: "watch.daily"') > 0 &&
      ddStore.indexOf("watchlist.every()") > 0 &&
      ddStore.indexOf("outboxRows()") > 0 &&
      ddPage.indexOf('roomLoadButton("wn-load", "wlDailyLoad")') > 0 &&
      ddPage.indexOf("data-room-act='wn-queue'") > 0 &&
      ddPage.indexOf("id='wlDailyOut'") > 0 &&
      ddPage.indexOf('if (act === "wn-load")') > 0 &&
      ddPage.indexOf('if (act === "wn-queue")') > 0 &&
      ddPage.indexOf('roomSend("watchDaily", "/api/watch-daily"') > 0 &&
      ddPage.indexOf("ROOM.data.watchDaily") > 0 &&
      ddPage.indexOf("queuedDigests") > 0 &&
      (ddPage.match(/wlDailyTitle:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyHint:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyLoad:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyQueue:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyDay:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyAccount:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyMarkets:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyQueued:/g) || []).length === 2 &&
      (ddPage.match(/wlDailyNone:/g) || []).length === 2,
      JSON.stringify([ddIndex.indexOf('pathname === "/api/watch-daily"'),
        ddPage.indexOf("id='wlDailyOut'"),
        ddStore.indexOf('action: "watch.daily"')]).slice(0, 200));
  } catch (err) {
    ok("the daily watch digest rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 112: restoring a removed market from the watch archive — POST
   /api/watch-archive with action restore names an archived row by its removal
   time, country and path; only the owner does it; the market comes back with
   the note and account of that row and a fresh previous reading, and the
   audit is watch.restore; an unknown row is 404, an existing market 409 and a
   full account 409 with its written message; every archive row has the
   restore button in the watch panel ---- */
(async function () {
  let stage = "the archive restore rules";
  try {
    const wl = require("../server/watchlist.js");
    const rsFs = require("fs");
    const rsPath = require("path");
    const rsRead = function (name) {
      return rsFs.readFileSync(rsPath.join(__dirname, "..", name), "utf8");
    };
    const rsMod = rsRead("server/watchlist.js");
    const rsStore = rsRead("server/store.js");
    const rsIndex = rsRead("server/index.js");
    const rsPage = rsRead("irx-command.html");
    ok("the archive restore is a POST action on /api/watch-archive, kept by the module and store, with a restore button on every archive row",
      rsMod.indexOf("async function restore(") > 0 &&
      rsMod.indexOf('entry("watch.restore"') > 0 &&
      rsMod.indexOf("take one off to restore another") > 0 &&
      rsMod.indexOf("restore: restore") > 0 &&
      rsStore.indexOf("async function watchArchiveRestore(") > 0 &&
      rsStore.indexOf("watchArchiveRestore: guarded(watchArchiveRestore)") > 0 &&
      rsStore.indexOf("watchlist.restore(body, who, source)") > 0 &&
      rsIndex.indexOf('action must be restore') > 0 &&
      rsIndex.indexOf("store.watchArchiveRestore(") > 0 &&
      rsPage.indexOf("data-room-act='wl-restore|") > 0 &&
      rsPage.indexOf('if (bits[0] === "wl-restore")') > 0 &&
      rsPage.indexOf('fetch("/api/watch-archive", { method: "POST"') > 0 &&
      (rsPage.match(/wlArchiveRestore:/g) || []).length === 2,
      JSON.stringify([rsMod.indexOf("async function restore("),
        rsIndex.indexOf("action must be restore"),
        rsPage.indexOf("wl-restore|")]).slice(0, 200));

    wl.forget();
    const rsOwner = { role: "owner", id: "USR-OWNER" };
    const rsOther = { role: "owner", id: "USR-OTHER" };
    const rsEmpty = { parties: [], listings: [], markets: [], requests: [] };
    const rsAdded = await wl.add({ country: "DE", path: "import" }, rsOther, rsEmpty);
    const rsOldId = String((rsAdded.watch && rsAdded.watch.id) || "");
    const rsNoted = await wl.note({ id: rsOldId, note: "restored note, one" }, rsOther);
    const rsRemoved = await wl.remove({ id: rsOldId,
      reason: "restore archive reason" }, rsOwner);
    const rsRow = (await wl.archiveLoad())[0] || null;
    const rsManager = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "DE", path: "import" }, { role: "manager", id: "USR-MGR" }, rsEmpty);
    const rsSales = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "DE", path: "import" }, { role: "sales", id: "USR-SALES" }, rsEmpty);
    const rsAnon = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "DE", path: "import" }, {}, rsEmpty);
    const rsUnknown = await wl.restore({ removedAt: 1, country: "DE",
      path: "import" }, rsOwner, rsEmpty);
    const rsWrongCountry = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "FR", path: "import" }, rsOwner, rsEmpty);
    const rsBad = await wl.restore({ removedAt: 0, country: "DE",
      path: "import" }, rsOwner, rsEmpty);
    const rsSources = { parties: [], listings: [], markets: [], requests: [
      { id: "REQ-RS1", status: "received", product: "Pistachio kernels", qty: 7,
        destCountry: "DE", path: "import", createdAt: 5000, updatedAt: 5000 }
    ] };
    const rsBefore = Date.now();
    const rsBack = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "DE", path: "import" }, rsOwner, rsSources);
    const rsWatch = (rsBack && rsBack.watch) || null;
    const rsId = String((rsWatch && rsWatch.id) || "");
    const rsAudit = (rsBack && rsBack.audit && rsBack.audit[0]) || {};
    const rsList = await wl.every();
    const rsArchiveAfter = await wl.archiveLoad();
    const rsAgain = await wl.restore({ removedAt: rsRow && rsRow.removedAt,
      country: "DE", path: "import" }, rsOwner, rsSources);
    ok("the owner restores one archived market with the note and account of its row and a fresh previous reading, writing watch.restore, and only the owner restores while an unknown row is 404 and an existing market 409",
      rsNoted.ok === true && rsRemoved.ok === true && Boolean(rsRow) &&
      rsManager.status === 403 && rsSales.status === 403 && rsAnon.status === 403 &&
      rsUnknown.status === 404 && rsWrongCountry.status === 404 &&
      rsBad.status === 400 && rsOldId.indexOf("WCH-") === 0 &&
      rsBack.ok === true && Boolean(rsWatch) &&
      rsWatch.country === "DE" && rsWatch.path === "import" &&
      rsWatch.note === "restored note, one" &&
      rsWatch.by === "USR-OTHER" && rsId.indexOf("WCH-") === 0 &&
      rsId !== rsOldId && rsWatch.previous &&
      rsWatch.previous.cases === 1 && rsWatch.previous.qty === 7 &&
      rsWatch.previous.at >= rsBefore &&
      rsAudit.action === "watch.restore" && rsAudit.recordTable === "watches" &&
      rsAudit.recordId === rsId && rsAudit.source === "watchlist" &&
      rsAudit.actor === "USR-OWNER" && rsAudit.role === "owner" &&
      rsAudit.after && rsAudit.after.fromRemovedAt === rsRow.removedAt &&
      rsAudit.after.account === "USR-OTHER" &&
      rsBack.restored && rsBack.restored.removedAt === rsRow.removedAt &&
      rsBack.restored.account === "USR-OTHER" &&
      rsBack.restored.note === "restored note, one" &&
      rsBack.storage === "memory" &&
      rsList.some(function (one) { return one && one.id === rsId; }) &&
      rsArchiveAfter.some(function (one) {
        return one && one.removedAt === rsRow.removedAt &&
          one.country === "DE" && one.path === "import";
      }) &&
      rsAgain.ok === false && rsAgain.status === 409 && rsAgain.duplicate === true &&
      String(rsAgain.error || "").indexOf("already on the watch list") >= 0 &&
      rsAgain.watch && rsAgain.watch.id === rsId,
      JSON.stringify([rsWatch, rsAudit, rsAgain]).slice(0, 240));

    stage = "the cap of the restored account";
    wl.forget();
    const rsCapAt = Date.now();
    await wl.archivePush([wl.archiveSnap({ country: "ZZ", path: "service",
      note: "cap restore note", by: "USR-CAP" }, "the cap archive reason", rsCapAt)]);
    const rsCapActor = { role: "owner", id: "USR-CAP" };
    const rsPaths = ["domestic", "export", "import", "service"];
    for (let rsI = 0; rsI < 50; rsI += 1) {
      const rsC = String.fromCharCode(65 + Math.floor(rsI / 4)) +
        String.fromCharCode(65 + (rsI % 4));
      await wl.add({ country: rsC, path: rsPaths[rsI % 4] }, rsCapActor, rsEmpty);
    }
    const rsCapRow = (await wl.archiveLoad()).filter(function (one) {
      return one && one.country === "ZZ" && one.path === "service";
    })[0] || null;
    const rsCapFull = await wl.restore({ removedAt: rsCapRow && rsCapRow.removedAt,
      country: "ZZ", path: "service" }, rsOwner, rsEmpty);
    const rsCapBefore = await wl.every();
    const rsCapTarget = rsCapBefore.filter(function (one) {
      return one && one.by === "USR-CAP";
    })[0] || null;
    const rsCapFree = await wl.remove({ id: rsCapTarget && rsCapTarget.id,
      reason: "frees a cap place" }, rsOwner);
    const rsCapBack = await wl.restore({ removedAt: rsCapRow && rsCapRow.removedAt,
      country: "ZZ", path: "service" }, rsOwner, rsEmpty);
    ok("a restore into a full account is 409 with its written message and nothing added, and taking one market off opens the place for the restored market with the account of its archive row",
      Boolean(rsCapRow) && rsCapFull.ok === false &&
      rsCapFull.status === 409 && rsCapFull.cap === true &&
      String(rsCapFull.error || "").indexOf("50") >= 0 &&
      String(rsCapFull.error || "").indexOf("take one off to restore another") >= 0 &&
      rsCapBefore.length === 50 && Boolean(rsCapTarget) &&
      rsCapFree.ok === true && rsCapBack.ok === true && rsCapBack.watch &&
      rsCapBack.watch.country === "ZZ" && rsCapBack.watch.path === "service" &&
      rsCapBack.watch.note === "cap restore note" &&
      rsCapBack.watch.by === "USR-CAP" &&
      rsCapBack.watch.previous && rsCapBack.watch.previous.at > 0 &&
      (rsCapBack.audit || [])[0] &&
      (rsCapBack.audit || [])[0].action === "watch.restore" &&
      (rsCapBack.audit || [])[0].actor === "USR-OWNER" &&
      (rsCapBack.audit || [])[0].after &&
      (rsCapBack.audit || [])[0].after.account === "USR-CAP",
      JSON.stringify([rsCapFull, rsCapBack && rsCapBack.watch]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch archive restore rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 113: restoring every archived market of one account — POST
   /api/watch-archive with action restore-account and an account restores the
   account's archive rows newest first while the market is not on the list and
   the account has room under its cap of fifty; a market already on the list
   is skipped as existing and the rows after the cap is full as cap; every
   restored market keeps the note and account of its row, takes a fresh
   previous reading and writes watch.restore; the archive snapshots stay and
   only the owner does it; the archive panel has the restore-all button by
   the account filter ---- */
(async function () {
  let stage = "the archive restore-account rules";
  try {
    const wl = require("../server/watchlist.js");
    const bkFs = require("fs");
    const bkPath = require("path");
    const bkRead = function (name) {
      return bkFs.readFileSync(bkPath.join(__dirname, "..", name), "utf8");
    };
    const bkMod = bkRead("server/watchlist.js");
    const bkStore = bkRead("server/store.js");
    const bkIndex = bkRead("server/index.js");
    const bkPage = bkRead("irx-command.html");
    ok("the archive restore-account is a POST action on /api/watch-archive kept by the module and the store, with the restore-all button by the account filter",
      bkMod.indexOf("async function restoreAccount(") > 0 &&
      bkMod.indexOf("restoreAccount: restoreAccount") > 0 &&
      bkMod.indexOf("a restore-account names the account to restore") > 0 &&
      bkStore.indexOf("async function watchArchiveRestoreAccount(") > 0 &&
      bkStore.indexOf("watchArchiveRestoreAccount: guarded(watchArchiveRestoreAccount)") > 0 &&
      bkStore.indexOf("watchlist.restoreAccount(body, who, source)") > 0 &&
      bkIndex.indexOf('"restore-account"') > 0 &&
      bkIndex.indexOf("store.watchArchiveRestoreAccount(") > 0 &&
      bkIndex.indexOf("action must be restore, restore-account or restore-filter") > 0 &&
      bkPage.indexOf("data-room-act='wl-restore-account'") > 0 &&
      bkPage.indexOf('if (bits[0] === "wl-restore-account")') > 0 &&
      bkPage.indexOf('action: "restore-account"') > 0 &&
      bkPage.indexOf("بازگردانی همهٔ همین حساب") > 0 &&
      (bkPage.match(/wlArchiveRestoreAccount:/g) || []).length === 2,
      JSON.stringify([bkMod.indexOf("async function restoreAccount("),
        bkStore.indexOf("watchArchiveRestoreAccount:"),
        bkPage.indexOf("wl-restore-account")]).slice(0, 200));

    wl.forget();
    const bkOwner = { role: "owner", id: "USR-OWNER" };
    const bkAccount = "USR-BULK";
    const bkOther = "USR-OTHER";
    const bkEmpty = { parties: [], listings: [], markets: [], requests: [] };
    const bkAt = Date.now();
    const bkExisting = await wl.add({ country: "FR", path: "export" },
      { role: "owner", id: bkOther }, bkEmpty);
    await wl.archivePush([
      { country: "ZZ", path: "service", note: "bulk oldest", by: bkAccount,
        removedAt: bkAt + 3000, reason: "bulk oldest reason" },
      { country: "DE", path: "import", note: "bulk older dup", by: bkAccount,
        removedAt: bkAt + 2000, reason: "bulk older dup reason" },
      { country: "FR", path: "export", note: "bulk existing row", by: bkAccount,
        removedAt: bkAt + 4000, reason: "bulk existing reason" },
      { country: "ES", path: "domestic", note: "bulk other account",
        by: bkOther, removedAt: bkAt + 6000, reason: "bulk other reason" },
      { country: "DE", path: "import", note: "bulk newest", by: bkAccount,
        removedAt: bkAt + 5000, reason: "bulk newest reason" }
    ]);
    const bkAnon = await wl.restoreAccount({ account: bkAccount },
      {}, bkEmpty);
    const bkMgr = await wl.restoreAccount({ account: bkAccount },
      { role: "manager", id: "USR-MGR" }, bkEmpty);
    const bkSales = await wl.restoreAccount({ account: bkAccount },
      { role: "sales", id: "USR-SALES" }, bkEmpty);
    const bkMissing = await wl.restoreAccount({}, bkOwner, bkEmpty);
    const bkSources = { parties: [], listings: [], markets: [], requests: [
      { id: "REQ-BK1", status: "received", product: "Pistachio kernels",
        qty: 7, destCountry: "DE", path: "import", createdAt: 5000,
        updatedAt: 5000 }
    ] };
    const bkStart = Date.now();
    const bkDone = await wl.restoreAccount({ account: bkAccount },
      bkOwner, bkSources);
    const bkIds = Array.isArray(bkDone.ids) ? bkDone.ids : [];
    const bkAudit = Array.isArray(bkDone.audit) ? bkDone.audit : [];
    const bkSkipped = Array.isArray(bkDone.skipped) ? bkDone.skipped : [];
    const bkList = await wl.every();
    const bkFirst = bkList.filter(function (one) {
      return one && one.id === bkIds[0];
    })[0] || null;
    const bkSecond = bkList.filter(function (one) {
      return one && one.id === bkIds[1];
    })[0] || null;
    const bkArchive = await wl.archiveLoad();
    const bkAgain = await wl.restoreAccount({ account: bkAccount },
      bkOwner, bkSources);
    const bkNone = await wl.restoreAccount({ account: "USR-NOBODY" },
      bkOwner, bkEmpty);
    ok("the owner restores every archived market of one account newest first with the note and account of each row and a fresh previous reading, skipping existing markets as existing and writing watch.restore for each while the archive stays",
      bkExisting.ok === true && bkAnon.status === 403 && bkMgr.status === 403 &&
      bkSales.status === 403 && bkMissing.status === 400 &&
      String(bkMissing.error || "").indexOf("names the account") >= 0 &&
      bkDone.ok === true && bkDone.account === bkAccount &&
      bkDone.restored === 2 && bkIds.length === 2 &&
      bkIds[0].indexOf("WCH-") === 0 && bkIds[1].indexOf("WCH-") === 0 &&
      bkIds[0] !== bkIds[1] && bkAudit.length === 2 &&
      bkSkipped.length === 2 &&
      bkSkipped[0] && bkSkipped[0].country === "FR" &&
      bkSkipped[0].path === "export" && bkSkipped[0].reason === "existing" &&
      bkSkipped[0].removedAt === bkAt + 4000 &&
      bkSkipped[1] && bkSkipped[1].country === "DE" &&
      bkSkipped[1].path === "import" && bkSkipped[1].reason === "existing" &&
      bkSkipped[1].removedAt === bkAt + 2000 &&
      bkFirst && bkFirst.country === "DE" && bkFirst.path === "import" &&
      bkFirst.note === "bulk newest" && bkFirst.by === bkAccount &&
      bkFirst.previous && bkFirst.previous.cases === 1 &&
      bkFirst.previous.qty === 7 && bkFirst.previous.at >= bkStart &&
      bkSecond && bkSecond.country === "ZZ" && bkSecond.path === "service" &&
      bkSecond.note === "bulk oldest" && bkSecond.by === bkAccount &&
      bkSecond.previous && bkSecond.previous.at >= bkStart &&
      bkAudit[0].action === "watch.restore" &&
      bkAudit[0].recordTable === "watches" &&
      bkAudit[0].source === "watchlist" &&
      bkAudit[0].recordId === bkIds[0] &&
      bkAudit[0].actor === "USR-OWNER" && bkAudit[0].role === "owner" &&
      bkAudit[0].after && bkAudit[0].after.fromRemovedAt === bkAt + 5000 &&
      bkAudit[0].after.account === bkAccount &&
      bkAudit[1].action === "watch.restore" &&
      bkAudit[1].recordId === bkIds[1] &&
      bkAudit[1].after && bkAudit[1].after.fromRemovedAt === bkAt + 3000 &&
      bkAudit[1].after.account === bkAccount &&
      bkArchive.some(function (one) {
        return one && one.removedAt === bkAt + 5000 && one.country === "DE" &&
          one.path === "import" && one.by === bkAccount;
      }) &&
      bkArchive.some(function (one) {
        return one && one.removedAt === bkAt + 3000 && one.country === "ZZ";
      }) &&
      bkAgain.ok === true && bkAgain.restored === 0 &&
      bkAgain.ids.length === 0 && bkAgain.audit.length === 0 &&
      bkAgain.skipped.length === 4 &&
      bkAgain.skipped.every(function (one) {
        return one && one.reason === "existing";
      }) &&
      bkNone.ok === true && bkNone.restored === 0 &&
      bkNone.skipped.length === 0 && bkNone.ids.length === 0 &&
      bkNone.audit.length === 0,
      JSON.stringify([bkDone, bkSkipped, bkAgain && bkAgain.skipped]).slice(0, 240));

    stage = "the cap of the restored account rows";
    wl.forget();
    const bkCapAccount = "USR-BULKCAP";
    const bkCapActor = { role: "owner", id: bkCapAccount };
    const bkPaths = ["domestic", "export", "import", "service"];
    for (let bkJ = 0; bkJ < 49; bkJ += 1) {
      const bkC = String.fromCharCode(65 + Math.floor(bkJ / 4)) +
        String.fromCharCode(65 + (bkJ % 4));
      await wl.add({ country: bkC, path: bkPaths[bkJ % 4] },
        bkCapActor, bkEmpty);
    }
    const bkCapAt = Date.now();
    await wl.archivePush([
      { country: "ZC", path: "import", note: "cap three", by: bkCapAccount,
        removedAt: bkCapAt + 1000, reason: "cap three reason" },
      { country: "ZA", path: "domestic", note: "cap one", by: bkCapAccount,
        removedAt: bkCapAt + 3000, reason: "cap one reason" },
      { country: "ZB", path: "export", note: "cap two", by: bkCapAccount,
        removedAt: bkCapAt + 2000, reason: "cap two reason" }
    ]);
    const bkCapDone = await wl.restoreAccount({ account: bkCapAccount },
      bkOwner, bkEmpty);
    const bkCapList = await wl.every();
    const bkCapRow = bkCapList.filter(function (one) {
      return one && one.id === (bkCapDone.ids || [])[0];
    })[0] || null;
    const bkCapOwned = bkCapList.filter(function (one) {
      return one && one.by === bkCapAccount;
    });
    ok("with one place left under the cap only the newest archived market of the account is restored, the rows after the cap is full are skipped as cap, and the restored market keeps the note and account of its row with its watch.restore audit",
      bkCapDone.ok === true && bkCapDone.account === bkCapAccount &&
      bkCapDone.restored === 1 &&
      Array.isArray(bkCapDone.ids) && bkCapDone.ids.length === 1 &&
      Array.isArray(bkCapDone.audit) && bkCapDone.audit.length === 1 &&
      Array.isArray(bkCapDone.skipped) && bkCapDone.skipped.length === 2 &&
      bkCapDone.skipped[0] && bkCapDone.skipped[0].country === "ZB" &&
      bkCapDone.skipped[0].path === "export" &&
      bkCapDone.skipped[0].reason === "cap" &&
      bkCapDone.skipped[0].removedAt === bkCapAt + 2000 &&
      bkCapDone.skipped[1] && bkCapDone.skipped[1].country === "ZC" &&
      bkCapDone.skipped[1].path === "import" &&
      bkCapDone.skipped[1].reason === "cap" &&
      bkCapDone.skipped[1].removedAt === bkCapAt + 1000 &&
      bkCapRow && bkCapRow.country === "ZA" &&
      bkCapRow.path === "domestic" && bkCapRow.note === "cap one" &&
      bkCapRow.by === bkCapAccount && bkCapRow.previous &&
      bkCapRow.previous.at > 0 && bkCapOwned.length === 50 &&
      bkCapDone.audit[0].action === "watch.restore" &&
      bkCapDone.audit[0].recordId === bkCapDone.ids[0] &&
      bkCapDone.audit[0].actor === "USR-OWNER" &&
      bkCapDone.audit[0].after &&
      bkCapDone.audit[0].after.fromRemovedAt === bkCapAt + 3000 &&
      bkCapDone.audit[0].after.account === bkCapAccount,
      JSON.stringify([bkCapDone, bkCapOwned.length]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch archive restore-account rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 114: the daily digest CSV — GET /api/watch-daily with
   format=csv returns the queued WATCHDAY rows as a file with the header
   day,account,country,path,reasons,queuedAt, one line per market and no
   contact or case id; the watch panel has a CSV button beside the daily
   digest list that asks the server for that file; an unknown format is 400 ---- */
(function () {
  let stage = "the daily digest csv";
  try {
    const dn = require("../server/watchdaily.js");
    const dnFs = require("fs");
    const dnPath = require("path");
    const dnRead = function (name) {
      return dnFs.readFileSync(dnPath.join(__dirname, "..", name), "utf8");
    };
    const dnMod = dnRead("server/watchdaily.js");
    const dnIndex = dnRead("server/index.js");
    const dnPage = dnRead("irx-command.html");
    const dnReport = {
      queuedDigests: [
        { day: "2026-12-24", accountId: "USR-B", queuedAt: 7000,
          markets: [{ country: "OM", path: "export",
            reasons: ["1 new case asks in this market since the previous reading"] }] },
        { day: "2026-12-23", accountId: "USR-A", queuedAt: 5000,
          markets: [
            { country: "DE", path: "export",
              reasons: [
                "1 new case asks in this market since the previous reading",
                "the missing side of the gap changed since the previous reading (buyer, listing)"
              ] },
            { country: "DE", path: "import",
              reasons: ["4 more quantity is asked in this market since the previous reading"] }
          ] },
        { day: "2026-12-22", accountId: "USR-C", queuedAt: 3000, markets: [] }
      ]
    };
    const dnRows = dn.rows(dnReport);
    const dnCsv = dn.csv(dnReport);
    const dnLines = dnCsv.split("\n").filter(function (one) { return one.length > 0; });
    ok("the daily digest CSV carries the header day,account,country,path,reasons,queuedAt and one line per market of each queued digest, defused and quoted, with no contact or case id",
      dn.CSV_HEAD.join(",") === "day,account,country,path,reasons,queuedAt" &&
      dnRows.length === 5 &&
      dnRows[0].join(",") === "day,account,country,path,reasons,queuedAt" &&
      dnLines.length === 5 &&
      dnCsv.charCodeAt(0) === 0xFEFF &&
      dnCsv.indexOf("\uFEFFday,account,country,path,reasons,queuedAt") === 0 &&
      dnLines[1] === "2026-12-24,USR-B,OM,export,1 new case asks in this market since the previous reading,7000" &&
      dnCsv.indexOf('2026-12-23,USR-A,DE,export,"1 new case asks in this market since the previous reading; the missing side of the gap changed since the previous reading (buyer, listing)",5000') >= 0 &&
      dnCsv.indexOf("2026-12-23,USR-A,DE,import,4 more quantity is asked in this market since the previous reading,5000") >= 0 &&
      dnCsv.indexOf("2026-12-22,USR-C,,,,3000") >= 0 &&
      dnCsv.indexOf("@") === -1 && dnCsv.indexOf("REQ-") === -1 &&
      dnCsv.indexOf('"email"') === -1 && dnCsv.indexOf('"phone"') === -1 &&
      dnMod.indexOf("function csv(") > 0 &&
      dnMod.indexOf('const CSV_HEAD = ["day", "account", "country", "path", "reasons", "queuedAt"];') > 0,
      JSON.stringify(dnLines.slice(0, 3)).slice(0, 240));

    stage = "the daily digest csv route and button";
    ok("the daily digest route answers format=csv with the queued WATCHDAY rows as a file, an unknown format is 400, and the watch panel has the CSV button beside the daily digest list",
      dnIndex.indexOf('const wnFormat = url.searchParams.get("format") || "json";') > 0 &&
      dnIndex.indexOf("wnRules.csv(listed)") > 0 &&
      dnIndex.indexOf("filename=irx-watch-daily.csv") > 0 &&
      dnIndex.indexOf("store.watchDailyRead(") > 0 &&
      dnPage.indexOf("data-wndcsv='1'") > 0 &&
      dnPage.indexOf('fetch("/api/watch-daily?format=csv"') > 0 &&
      dnPage.indexOf('download("irx-watch-daily.csv"') > 0 &&
      dnPage.indexOf('target.hasAttribute("data-wndcsv")') > 0 &&
      (dnPage.match(/wlDailyCsv:/g) || []).length === 2,
      JSON.stringify([dnPage.indexOf("data-wndcsv='1'"),
        dnIndex.indexOf("filename=irx-watch-daily.csv")]).slice(0, 200));
  } catch (err) {
    ok("the daily digest CSV rules failed at " + stage + " (" + err.message + ")", false);
  }
})();

/* ---- round 115: the country and path filters of the watch archive —
   GET /api/watch-archive accepts country (two letters) and path (one of the
   four trade paths) beside account and from/to, applies the same filters to
   the CSV, refuses an invalid value with 400, and the archive panel has the
   two inputs beside the account and days ---- */
(async function () {
  let stage = "the archive country and path filters";
  try {
    const wl = require("../server/watchlist.js");
    const apFs = require("fs");
    const apPath = require("path");
    const apRead = function (name) {
      return apFs.readFileSync(apPath.join(__dirname, "..", name), "utf8");
    };
    const apMod = apRead("server/watchlist.js");
    const apIndex = apRead("server/index.js");
    const apPage = apRead("irx-command.html");
    ok("the archive route and panel carry the country and path filters beside account and days, in the module and in both cultures",
      apMod.indexOf("the country filter is two letters") > 0 &&
      apMod.indexOf("the path filter is one of:") > 0 &&
      apIndex.indexOf('country: String(url.searchParams.get("country") || "").trim(),') > 0 &&
      apIndex.indexOf('path: String(url.searchParams.get("path") || "").trim(),') > 0 &&
      apPage.indexOf('roomField("wlArchiveCountryIn"') > 0 &&
      apPage.indexOf('roomField("wlArchivePathIn"') > 0 &&
      apPage.indexOf('var country = ledgerValue("wlArchiveCountryIn");') > 0 &&
      apPage.indexOf('var path = ledgerValue("wlArchivePathIn");') > 0 &&
      apPage.indexOf('parts.push("country=" + encodeURIComponent(country))') > 0 &&
      apPage.indexOf('parts.push("path=" + encodeURIComponent(path))') > 0 &&
      (apPage.match(/wlArchiveCountryFilter:/g) || []).length === 2 &&
      (apPage.match(/wlArchivePathFilter:/g) || []).length === 2,
      JSON.stringify([apMod.indexOf("the country filter is two letters"),
        apIndex.indexOf('url.searchParams.get("country")'),
        apPage.indexOf("wlArchiveCountryIn")]).slice(0, 200));

    wl.forget();
    const apOwner = { role: "owner", id: "USR-OWNER" };
    const apOther = { role: "owner", id: "USR-OTHER" };
    const apDay = wl.dayOf(Date.now());
    const apYesterday = wl.dayOf(Date.now() - 86400000);
    const apNow = Date.now();
    await wl.archivePush([
      { country: "DE", path: "import", note: "de import today", by: "USR-OWNER",
        removedAt: apNow, reason: "filter r1" },
      { country: "DE", path: "export", note: "de export today", by: "USR-OWNER",
        removedAt: apNow, reason: "filter r2" },
      { country: "FR", path: "import", note: "fr import today", by: "USR-OTHER",
        removedAt: apNow, reason: "filter r3" },
      { country: "FR", path: "service", note: "fr service today",
        by: "USR-OWNER", removedAt: apNow, reason: "filter r4" },
      { country: "DE", path: "import", note: "de import yesterday",
        by: "USR-OWNER", removedAt: apNow - 86400000, reason: "filter r5" }
    ]);
    const apCountry = await wl.archiveRead({ country: " de " }, apOwner);
    const apPathOnly = await wl.archiveRead({ path: "IMPORT" }, apOwner);
    const apCombo = await wl.archiveRead({ account: "USR-OWNER", country: "de",
      path: "import", from: apDay, to: apDay }, apOwner);
    const apOtherCombo = await wl.archiveRead({ account: "USR-OTHER",
      country: "fr", path: "import" }, apOwner);
    const apBadCountry = await wl.archiveRead({ country: "DEU" }, apOwner);
    const apBadCountryShort = await wl.archiveRead({ country: "D" }, apOwner);
    const apBadPath = await wl.archiveRead({ path: "air" }, apOwner);
    const apCsvReport = await wl.archiveRead({ country: "DE", path: "import",
      from: apDay, to: apDay }, apOwner);
    const apCsv = wl.archiveCsv(apCsvReport);
    const apCsvLines = apCsv.split("\n").filter(function (one) {
      return one.length > 0;
    });
    ok("the archive filters by country and by path, alone and beside account and days, refuses an invalid country or path with 400, and the CSV carries only the rows of the same filters",
      apCountry.ok === true && apCountry.country === "DE" &&
      apCountry.path === "" && apCountry.account === "" &&
      apCountry.count === 3 &&
      apCountry.rows.every(function (one) { return one && one.country === "DE"; }) &&
      apPathOnly.ok === true && apPathOnly.path === "import" &&
      apPathOnly.country === "" && apPathOnly.count === 3 &&
      apPathOnly.rows.every(function (one) { return one && one.path === "import"; }) &&
      apCombo.ok === true && apCombo.account === "USR-OWNER" &&
      apCombo.country === "DE" && apCombo.path === "import" &&
      apCombo.from === apDay && apCombo.to === apDay &&
      apCombo.count === 1 && apCombo.rows[0] &&
      apCombo.rows[0].note === "de import today" &&
      apCombo.rows[0].country === "DE" && apCombo.rows[0].path === "import" &&
      apOtherCombo.ok === true && apOtherCombo.count === 1 &&
      apOtherCombo.rows[0] && apOtherCombo.rows[0].note === "fr import today" &&
      apBadCountry.status === 400 && apBadCountry.ok === false &&
      String(apBadCountry.error || "").indexOf("country filter") >= 0 &&
      apBadCountryShort.status === 400 &&
      apBadPath.status === 400 && apBadPath.ok === false &&
      String(apBadPath.error || "").indexOf("path filter") >= 0 &&
      apCsvReport.ok === true && apCsvReport.count === 1 &&
      apCsv.charCodeAt(0) === 0xFEFF &&
      apCsv.indexOf("\uFEFFcountry,path,note,removedAt,reason,account") === 0 &&
      apCsvLines.length === 2 &&
      apCsvLines[1].indexOf("DE,import,de import today,") === 0 &&
      apCsv.indexOf("de export today") === -1 &&
      apCsv.indexOf("fr import today") === -1 &&
      apCsv.indexOf("de import yesterday") === -1 &&
      apYesterday !== apDay,
      JSON.stringify([apCountry.count, apPathOnly.count, apCombo.count,
        apBadCountry.status, apBadPath.status]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the archive country and path filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 116: the watch list CSV button — the watch list filter form
   reads /api/watchlist?format=csv with the country, q, account and sort the
   fields hold and downloads irx-watch-list.csv, showing the server error; the
   route already answers the CSV of the filtered list ---- */
(async function () {
  let stage = "the watch list csv rules";
  try {
    const wl = require("../server/watchlist.js");
    const lcFs = require("fs");
    const lcPath = require("path");
    const lcRead = function (name) {
      return lcFs.readFileSync(lcPath.join(__dirname, "..", name), "utf8");
    };
    const lcPage = lcRead("irx-command.html");
    const lcIndex = lcRead("server/index.js");
    ok("the watch list panel has the CSV button and builds its URL from the country, search, account and sort fields with format=csv",
      lcPage.indexOf("function wlFilterUrl(format)") > 0 &&
      lcPage.indexOf('var wlFilterCountry = String(ledgerValue("wlFilterCountryIn") || "").trim();') > 0 &&
      lcPage.indexOf('var wlFilterQ = String(ledgerValue("wlSearchIn") || "").trim();') > 0 &&
      lcPage.indexOf('var wlFilterAccount = String(ledgerValue("wlAccountFilterIn") || "").trim();') > 0 &&
      lcPage.indexOf('var wlFilterSort = String(ledgerValue("wlSortIn") || "").trim();') > 0 &&
      lcPage.indexOf('if (format === "csv")') > 0 &&
      lcPage.indexOf('"format=csv"') > 0 &&
      lcPage.indexOf("data-wlcsv='1'") > 0 &&
      lcPage.indexOf('target.hasAttribute("data-wlcsv")') > 0 &&
      lcPage.indexOf('fetch(wlFilterUrl("csv")') > 0 &&
      lcPage.indexOf('download("irx-watch-list.csv"') > 0 &&
      lcPage.indexOf('roomLoad("watchlist", wlFilterUrl("json"))') > 0 &&
      (lcPage.match(/wlListCsv:/g) || []).length === 2 &&
      lcIndex.indexOf("irx-watch-list.csv") > 0 &&
      lcIndex.indexOf('wlFormat !== "json" && wlFormat !== "csv"') > 0 &&
      lcIndex.indexOf("wlRules.csv(listed.watches)") > 0,
      JSON.stringify([lcPage.indexOf("function wlFilterUrl(format)"),
        lcPage.indexOf("data-wlcsv='1'"),
        lcPage.indexOf("irx-watch-list.csv")]).slice(0, 200));

    wl.forget();
    const lcOwner = { role: "owner", id: "USR-OWNER" };
    const lcOther = { role: "owner", id: "USR-OTHER" };
    const lcSources = { parties: [], listings: [], markets: [], requests: [] };
    const lcAddedA = await wl.add({ country: "FR", path: "import" }, lcOwner, lcSources);
    const lcAddedB = await wl.add({ country: "AE", path: "export" }, lcOwner, lcSources);
    const lcAddedC = await wl.add({ country: "DE", path: "import" }, lcOther, lcSources);
    const lcIdA = String((lcAddedA.watch && lcAddedA.watch.id) || "");
    await wl.note({ id: lcIdA, note: "watch list csv note" }, lcOwner);
    const lcIdB = String((lcAddedB.watch && lcAddedB.watch.id) || "");
    await wl.note({ id: lcIdB, note: "other export note" }, lcOwner);
    const lcIdC = String((lcAddedC.watch && lcAddedC.watch.id) || "");
    await wl.note({ id: lcIdC, note: "other account note" }, lcOwner);
    const lcList = await wl.list({ country: "FR", q: "csv note",
      account: "USR-OWNER", sort: "new" }, lcOwner, lcSources);
    const lcCsv = wl.csv(lcList.watches);
    const lcLines = lcCsv.split("\n").filter(function (one) { return one.length > 0; });
    const lcOtherList = await wl.list({ account: "USR-OTHER", sort: "path" },
      lcOwner, lcSources);
    ok("the watch list keeps every filter together over the module and its CSV carries only the filtered row with its note and the header",
      lcAddedA.ok === true && lcAddedB.ok === true && lcAddedC.ok === true &&
      lcOwner.id === "USR-OWNER" && lcOther.id === "USR-OTHER" &&
      lcList.ok === true && lcList.count === 1 &&
      lcList.country === "FR" && lcList.q === "csv note" &&
      lcList.account === "USR-OWNER" && lcList.sort === "new" &&
      lcList.watches[0] && lcList.watches[0].country === "FR" &&
      lcList.watches[0].path === "import" &&
      lcList.watches[0].note === "watch list csv note" &&
      lcCsv.charCodeAt(0) === 0xFEFF &&
      lcCsv.indexOf("\uFEFFcountry,path,note") === 0 &&
      lcLines.length === 2 &&
      lcLines[1] === "FR,import,watch list csv note" &&
      lcCsv.indexOf("AE,export") === -1 &&
      lcCsv.indexOf("DE,import") === -1 &&
      lcOtherList.ok === true && lcOtherList.count === 1 &&
      lcOtherList.watches[0] && lcOtherList.watches[0].country === "DE" &&
      lcOtherList.account === "USR-OTHER" && lcOtherList.sort === "path",
      JSON.stringify([lcList.count, lcCsv.slice(0, 120),
        lcOtherList.count]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch list CSV rules failed at " + stage + " (" + err.message + ")",
      false);
  }
})();

/* ---- round 117: the trade path filter of the watch list — GET
   /api/watchlist accepts path (one of the four trade paths) beside gaps,
   country, q, account and sort, refuses another value with 400 naming the
   four, applies it to the CSV of the view, and the watch panel's filter form
   has the path select beside the country field ---- */
(async function () {
  let stage = "the watch list path filter rules";
  try {
    const wl = require("../server/watchlist.js");
    const lpFs = require("fs");
    const lpPathLib = require("path");
    const lpRead = function (name) {
      return lpFs.readFileSync(lpPathLib.join(__dirname, "..", name), "utf8");
    };
    const lpMod = lpRead("server/watchlist.js");
    const lpIndex = lpRead("server/index.js");
    const lpPage = lpRead("irx-command.html");
    ok("the path filter of the watch list is validated in the module and passed by the route, with its select in the panel and both cultures",
      lpMod.indexOf("the path filter is one of:") > 0 &&
      lpMod.indexOf("PATHS.indexOf(path) === -1") > 0 &&
      lpMod.indexOf("one.path === path") > 0 &&
      lpIndex.indexOf('path: String(url.searchParams.get("path") || "").trim(),') > 0 &&
      lpPage.indexOf("id='wlFilterPathIn'") > 0 &&
      lpPage.indexOf('var wlFilterPath = String(ledgerValue("wlFilterPathIn") || "").trim();') > 0 &&
      lpPage.indexOf('"path=" +') > 0 &&
      lpPage.indexOf("encodeURIComponent(wlFilterPath)") > 0 &&
      (lpPage.match(/wlPathFilter:/g) || []).length === 2 &&
      (lpPage.match(/wlPathAll:/g) || []).length === 2,
      JSON.stringify([lpMod.indexOf("the path filter is one of:"),
        lpIndex.indexOf('url.searchParams.get("path")'),
        lpPage.indexOf("wlFilterPathIn")]).slice(0, 200));

    wl.forget();
    const lpOwner = { role: "owner", id: "USR-OWNER" };
    const lpOther = { role: "owner", id: "USR-OTHER" };
    const lpBase = {
      parties: [], listings: [], markets: [],
      requests: [
        { id: "REQ-LP1", status: "received", product: "Pistachio kernels",
          qty: 5, destCountry: "DE", path: "import", createdAt: 5000,
          updatedAt: 5000 },
        { id: "REQ-LP2", status: "received", product: "Pistachio kernels",
          qty: 4, destCountry: "DE", path: "export", createdAt: 5000,
          updatedAt: 5000 }
      ]
    };
    await wl.add({ country: "DE", path: "import" }, lpOwner, lpBase);
    await wl.add({ country: "DE", path: "export" }, lpOwner, lpBase);
    const lpShelf = Object.assign({}, lpBase, {
      listings: [
        { id: "LST-LP1", status: "published", country: "DE", path: "import",
          product: "Pistachio kernels" },
        { id: "LST-LP2", status: "published", country: "DE", path: "export",
          product: "Pistachio kernels" }
      ]
    });
    const lpGapsAll = await wl.list({ gaps: "new" }, lpOwner, lpShelf);
    const lpGapsImport = await wl.list({ gaps: "new", path: "IMPORT" },
      lpOwner, lpShelf);
    const lpGapsExport = await wl.list({ gaps: "new", path: "export",
      country: "DE" }, lpOwner, lpShelf);
    const lpOwnerMarket = (lpGapsAll.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    const lpOwnerId = String((lpOwnerMarket && lpOwnerMarket.id) || "");
    await wl.note({ id: lpOwnerId, note: "path filter note" }, lpOwner);
    await wl.add({ country: "FR", path: "import" }, lpOther, lpBase);
    const lpOtherRow = (await wl.list({ country: "FR", path: "import" },
      lpOwner, lpBase)).watches[0] || null;
    await wl.note({ id: String((lpOtherRow && lpOtherRow.id) || ""),
      note: "path filter other" }, lpOwner);
    const lpCombined = await wl.list({ path: "import", q: "path filter",
      account: "USR-OWNER", sort: "new", country: "DE" }, lpOwner, lpShelf);
    const lpCsv = wl.csv(lpCombined.watches);
    const lpCsvLines = lpCsv.split("\n").filter(function (one) {
      return one.length > 0;
    });
    const lpDomestic = await wl.list({ path: "domestic" }, lpOwner, lpShelf);
    const lpBad = await wl.list({ path: "air" }, lpOwner, lpShelf);
    ok("the watch list filters by trade path alone and with gaps, country, search, account and sort, refuses another path with 400 naming the four, and the CSV carries only the filtered path row",
      lpGapsAll.ok === true && lpGapsAll.count === 2 &&
      lpGapsImport.ok === true && lpGapsImport.path === "import" &&
      lpGapsImport.count === 1 && lpGapsImport.watches[0] &&
      lpGapsImport.watches[0].country === "DE" &&
      lpGapsImport.watches[0].path === "import" &&
      lpGapsImport.watches[0].gapNew === true &&
      lpGapsExport.ok === true && lpGapsExport.path === "export" &&
      lpGapsExport.country === "DE" && lpGapsExport.count === 1 &&
      lpGapsExport.watches[0] && lpGapsExport.watches[0].path === "export" &&
      lpCombined.ok === true && lpCombined.count === 1 &&
      lpCombined.path === "import" && lpCombined.country === "DE" &&
      lpCombined.q === "path filter" && lpCombined.account === "USR-OWNER" &&
      lpCombined.sort === "new" &&
      lpCombined.watches[0] && lpCombined.watches[0].country === "DE" &&
      lpCombined.watches[0].path === "import" &&
      lpCombined.watches[0].note === "path filter note" &&
      lpCsv.charCodeAt(0) === 0xFEFF &&
      lpCsv.indexOf("\uFEFFcountry,path,note") === 0 &&
      lpCsvLines.length === 2 &&
      lpCsvLines[1] === "DE,import,path filter note" &&
      lpCsv.indexOf("FR,import") === -1 &&
      lpCsv.indexOf("DE,export") === -1 &&
      lpDomestic.ok === true && lpDomestic.path === "domestic" &&
      lpDomestic.count === 0 &&
      lpBad.ok === false && lpBad.status === 400 &&
      String(lpBad.error || "").indexOf("path filter") >= 0 &&
      String(lpBad.error || "").indexOf("domestic") >= 0 &&
      String(lpBad.error || "").indexOf("import") >= 0 &&
      String(lpBad.error || "").indexOf("service") >= 0,
      JSON.stringify([lpGapsAll.count, lpGapsImport.count,
        lpCombined.count, lpBad.error]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch list path filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 118: the search text of the watch archive — GET
   /api/watch-archive accepts q (trimmed to sixty characters, a longer one is
   400) matched without case in the note, country and path, works with
   account, country, path, from/to and the CSV of the archive, and the archive
   panel has the search input beside the other filters ---- */
(async function () {
  let stage = "the watch archive search rules";
  try {
    const wl = require("../server/watchlist.js");
    const aqFs = require("fs");
    const aqPathLib = require("path");
    const aqRead = function (name) {
      return aqFs.readFileSync(aqPathLib.join(__dirname, "..", name), "utf8");
    };
    const aqMod = aqRead("server/watchlist.js");
    const aqIndex = aqRead("server/index.js");
    const aqPage = aqRead("irx-command.html");
    ok("the archive search is validated in the module and passed by the route, with its input in the archive form and both cultures",
      aqMod.indexOf("the search of the watch archive is at most 60 characters") > 0 &&
      aqMod.indexOf("text(one.note, NOTE_MAX) + \" \" + one.country + \" \" + one.path") > 0 &&
      aqIndex.indexOf('q: String(url.searchParams.get("q") || "").trim(),') > 0 &&
      aqPage.indexOf('roomField("wlArchiveSearchIn"') > 0 &&
      aqPage.indexOf('var q = ledgerValue("wlArchiveSearchIn");') > 0 &&
      aqPage.indexOf('parts.push("q=" + encodeURIComponent(q))') > 0 &&
      (aqPage.match(/wlArchiveSearch:/g) || []).length === 2,
      JSON.stringify([aqMod.indexOf("the search of the watch archive"),
        aqPage.indexOf("wlArchiveSearchIn")]).slice(0, 200));

    wl.forget();
    const aqOwner = { role: "owner", id: "USR-OWNER" };
    const aqDay = wl.dayOf(Date.now());
    const aqNow = Date.now();
    await wl.archivePush([
      { country: "DE", path: "import", note: "Searchable Note One",
        by: "USR-OWNER", removedAt: aqNow, reason: "q r1" },
      { country: "FR", path: "export", note: "another record",
        by: "USR-OWNER", removedAt: aqNow, reason: "q r2" },
      { country: "AE", path: "service", note: "searchable note two",
        by: "USR-OTHER", removedAt: aqNow, reason: "q r3" }
    ]);
    const aqNote = await wl.archiveRead({ q: "searchable note" }, aqOwner);
    const aqImport = await wl.archiveRead({ q: "IMPORT" }, aqOwner);
    const aqAe = await wl.archiveRead({ q: " AE " }, aqOwner);
    const aqTrim = await wl.archiveRead({ q: "  NOTE  " }, aqOwner);
    const aqCombo = await wl.archiveRead({ q: "searchable",
      account: "USR-OTHER", country: "AE", path: "service",
      from: aqDay, to: aqDay }, aqOwner);
    const aqCsv = wl.archiveCsv(aqCombo);
    const aqCsvLines = aqCsv.split("\n").filter(function (one) {
      return one.length > 0;
    });
    const aqBad = await wl.archiveRead({ q: "x".repeat(61) }, aqOwner);
    const aqSixty = await wl.archiveRead({ q: "x".repeat(60) }, aqOwner);
    ok("the archive search matches the note, country and path without case, works with account, country, path and days and the CSV, trims the text and refuses more than sixty characters with 400",
      aqNote.ok === true && aqNote.q === "searchable note" &&
      aqNote.count === 2 && aqNote.rows.length === 2 &&
      aqNote.rows.every(function (one) {
        return one && ((one.note + " " + one.country + " " + one.path)
          .toLowerCase().indexOf("searchable note") >= 0);
      }) &&
      aqImport.ok === true && aqImport.count === 1 &&
      aqImport.rows[0] && aqImport.rows[0].country === "DE" &&
      aqImport.rows[0].path === "import" &&
      aqAe.ok === true && aqAe.q === "ae" && aqAe.count === 1 &&
      aqAe.rows[0] && aqAe.rows[0].country === "AE" &&
      aqTrim.ok === true && aqTrim.q === "note" && aqTrim.count === 2 &&
      aqCombo.ok === true && aqCombo.q === "searchable" &&
      aqCombo.account === "USR-OTHER" && aqCombo.country === "AE" &&
      aqCombo.path === "service" && aqCombo.from === aqDay &&
      aqCombo.to === aqDay && aqCombo.count === 1 &&
      aqCombo.rows[0] && aqCombo.rows[0].note === "searchable note two" &&
      aqCsv.charCodeAt(0) === 0xFEFF &&
      aqCsv.indexOf("\uFEFFcountry,path,note,removedAt,reason,account") === 0 &&
      aqCsvLines.length === 2 &&
      aqCsvLines[1].indexOf("AE,service,searchable note two,") === 0 &&
      aqCsv.indexOf("Searchable Note One") === -1 &&
      aqCsv.indexOf("another record") === -1 &&
      aqBad.ok === false && aqBad.status === 400 &&
      String(aqBad.error || "").indexOf("60") >= 0 &&
      aqSixty.ok === true && aqSixty.q.length === 60 && aqSixty.count === 0,
      JSON.stringify([aqNote.count, aqImport.count, aqAe.count,
        aqCombo.count, aqBad.status]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch archive search rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 119: restoring the archived markets that match the archive
   filters — POST /api/watch-archive with action restore-filter and the
   account, country, path and from/to filters restores the matching rows
   newest first while the market is not on the list and the account of the row
   has room under its cap of fifty; a market already on the list is skipped as
   existing and the rows after the cap is full as cap; every restored market
   keeps the note and account of its row, takes a fresh previous reading and
   writes watch.restore; the archive snapshots stay and only the owner does
   it; the archive panel has the button to restore the current filters ---- */
(async function () {
  let stage = "the archive restore-filter rules";
  try {
    const wl = require("../server/watchlist.js");
    const rfFs = require("fs");
    const rfPath = require("path");
    const rfRead = function (name) {
      return rfFs.readFileSync(rfPath.join(__dirname, "..", name), "utf8");
    };
    const rfMod = rfRead("server/watchlist.js");
    const rfStore = rfRead("server/store.js");
    const rfIndex = rfRead("server/index.js");
    const rfPage = rfRead("irx-command.html");
    ok("the archive restore-filter is a POST action on /api/watch-archive kept by the module and the store, with the restore-filters button in the archive form",
      rfMod.indexOf("async function restoreFilter(") > 0 &&
      rfMod.indexOf("restoreFilter: restoreFilter") > 0 &&
      rfMod.indexOf("the country filter is two letters") > 0 &&
      rfMod.indexOf("the period starts before it ends") > 0 &&
      rfStore.indexOf("async function watchArchiveRestoreFilter(") > 0 &&
      rfStore.indexOf("watchArchiveRestoreFilter: guarded(watchArchiveRestoreFilter)") > 0 &&
      rfStore.indexOf("watchlist.restoreFilter(body, who, source)") > 0 &&
      rfIndex.indexOf('"restore-filter"') > 0 &&
      rfIndex.indexOf("store.watchArchiveRestoreFilter(") > 0 &&
      rfIndex.indexOf("action must be restore, restore-account or restore-filter") > 0 &&
      rfPage.indexOf("data-room-act='wl-restore-filter'") > 0 &&
      rfPage.indexOf('if (bits[0] === "wl-restore-filter")') > 0 &&
      rfPage.indexOf('action: "restore-filter"') > 0 &&
      rfPage.indexOf("بازگردانی همین صافی‌ها") > 0 &&
      (rfPage.match(/wlArchiveRestoreFilter:/g) || []).length === 2,
      JSON.stringify([rfMod.indexOf("async function restoreFilter("),
        rfStore.indexOf("watchArchiveRestoreFilter:"),
        rfPage.indexOf("wl-restore-filter")]).slice(0, 200));

    wl.forget();
    const rfOwner = { role: "owner", id: "USR-OWNER" };
    const rfA = "USR-FILTA";
    const rfB = "USR-FILTB";
    const rfEmpty = { parties: [], listings: [], markets: [], requests: [] };
    await wl.add({ country: "FR", path: "export" },
      { role: "owner", id: rfA }, rfEmpty);
    const rfDay = wl.dayOf(Date.now());
    const rfEarlierDay = wl.dayOf(Date.now() - 86400000);
    const rfAt = Date.now();
    await wl.archivePush([
      { country: "ES", path: "domestic", note: "filter domestic", by: rfA,
        removedAt: rfAt + 1000, reason: "filter one" },
      { country: "DE", path: "import", note: "filter import older", by: rfA,
        removedAt: rfAt + 2000, reason: "filter two" },
      { country: "FR", path: "export", note: "filter existing", by: rfA,
        removedAt: rfAt + 3000, reason: "filter three" },
      { country: "AE", path: "service", note: "filter other account",
        by: rfB, removedAt: rfAt + 4000, reason: "filter four" },
      { country: "DE", path: "import", note: "filter import newest", by: rfA,
        removedAt: rfAt + 5000, reason: "filter five" }
    ]);
    const rfAnon = await wl.restoreFilter({}, {}, rfEmpty);
    const rfMgr = await wl.restoreFilter({}, { role: "manager", id: "USR-MGR" },
      rfEmpty);
    const rfSales = await wl.restoreFilter({}, { role: "sales", id: "USR-SALES" },
      rfEmpty);
    const rfBadCountry = await wl.restoreFilter({ country: "DEU" }, rfOwner, rfEmpty);
    const rfBadPath = await wl.restoreFilter({ path: "air" }, rfOwner, rfEmpty);
    const rfBadFrom = await wl.restoreFilter({ from: "2026-02-30" }, rfOwner, rfEmpty);
    const rfBadOrder = await wl.restoreFilter({ from: rfDay, to: rfEarlierDay },
      rfOwner, rfEmpty);
    const rfStart = Date.now();
    const rfCombo = await wl.restoreFilter({ account: rfA, country: "de",
      path: "IMPORT", from: rfDay, to: rfDay }, rfOwner, rfEmpty);
    const rfIds = Array.isArray(rfCombo.ids) ? rfCombo.ids : [];
    const rfAudit = Array.isArray(rfCombo.audit) ? rfCombo.audit : [];
    const rfSkipped = Array.isArray(rfCombo.skipped) ? rfCombo.skipped : [];
    const rfList = await wl.every();
    const rfFirst = rfList.filter(function (one) {
      return one && one.id === rfIds[0];
    })[0] || null;
    const rfRest = await wl.restoreFilter({ account: rfA, from: rfDay,
      to: rfDay }, rfOwner, rfEmpty);
    const rfRestSkipped = Array.isArray(rfRest.skipped) ? rfRest.skipped : [];
    const rfRestList = await wl.every();
    const rfRestRow = rfRestList.filter(function (one) {
      return one && one.id === (rfRest.ids || [])[0];
    })[0] || null;
    const rfOther = await wl.restoreFilter({ account: rfB, from: rfDay,
      to: rfDay }, rfOwner, rfEmpty);
    const rfAgain = await wl.restoreFilter({ account: rfA, from: rfDay,
      to: rfDay }, rfOwner, rfEmpty);
    const rfOtherDay = await wl.restoreFilter({ account: rfA, from: rfEarlierDay,
      to: rfEarlierDay }, rfOwner, rfEmpty);
    const rfNobody = await wl.restoreFilter({ account: "USR-NOBODY" },
      rfOwner, rfEmpty);
    const rfArchive = await wl.archiveLoad();
    ok("the owner restores the archived markets that match account, country, path and days newest first with the note and account of each row and a fresh previous reading, skipping existing markets as existing and writing watch.restore for each while the archive stays, and refuses a bad filter or another role",
      rfAnon.status === 403 && rfMgr.status === 403 && rfSales.status === 403 &&
      rfBadCountry.status === 400 && String(rfBadCountry.error || "").indexOf("two letters") >= 0 &&
      rfBadPath.status === 400 && String(rfBadPath.error || "").indexOf("path filter") >= 0 &&
      rfBadFrom.status === 400 && String(rfBadFrom.error || "").indexOf("from is a real day") >= 0 &&
      rfBadOrder.status === 400 && String(rfBadOrder.error || "").indexOf("starts before it ends") >= 0 &&
      rfCombo.ok === true && rfCombo.account === rfA &&
      rfCombo.country === "DE" && rfCombo.path === "import" &&
      rfCombo.from === rfDay && rfCombo.to === rfDay &&
      rfCombo.restored === 1 && rfIds.length === 1 &&
      rfIds[0].indexOf("WCH-") === 0 &&
      rfAudit.length === 1 && rfAudit[0].action === "watch.restore" &&
      rfAudit[0].recordTable === "watches" && rfAudit[0].source === "watchlist" &&
      rfAudit[0].recordId === rfIds[0] && rfAudit[0].actor === "USR-OWNER" &&
      rfAudit[0].role === "owner" && rfAudit[0].after &&
      rfAudit[0].after.country === "DE" && rfAudit[0].after.path === "import" &&
      rfAudit[0].after.account === rfA &&
      rfAudit[0].after.fromRemovedAt === rfAt + 5000 &&
      rfSkipped.length === 1 && rfSkipped[0] &&
      rfSkipped[0].country === "DE" && rfSkipped[0].path === "import" &&
      rfSkipped[0].reason === "existing" &&
      rfSkipped[0].removedAt === rfAt + 2000 &&
      rfFirst && rfFirst.country === "DE" && rfFirst.path === "import" &&
      rfFirst.note === "filter import newest" && rfFirst.by === rfA &&
      rfFirst.previous && rfFirst.previous.at >= rfStart &&
      rfRest.ok === true && rfRest.restored === 1 &&
      rfRestRow && rfRestRow.country === "ES" && rfRestRow.path === "domestic" &&
      rfRestRow.note === "filter domestic" && rfRestRow.by === rfA &&
      rfRestRow.previous && rfRestRow.previous.at >= rfStart &&
      rfRestSkipped.length === 2 &&
      rfRestSkipped.every(function (one) { return one && one.reason === "existing"; }) &&
      rfRestSkipped[0].country === "FR" && rfRestSkipped[0].path === "export" &&
      rfRestSkipped[1].country === "DE" && rfRestSkipped[1].path === "import" &&
      rfOther.ok === true && rfOther.restored === 1 &&
      rfOther.audit && rfOther.audit[0] && rfOther.audit[0].after &&
      rfOther.audit[0].after.account === rfB &&
      rfOther.audit[0].after.fromRemovedAt === rfAt + 4000 &&
      rfAgain.ok === true && rfAgain.restored === 0 &&
      rfAgain.ids.length === 0 && rfAgain.audit.length === 0 &&
      rfAgain.skipped.length === 4 &&
      rfAgain.skipped.every(function (one) { return one && one.reason === "existing"; }) &&
      rfOtherDay.ok === true && rfOtherDay.restored === 0 &&
      rfOtherDay.skipped.length === 0 && rfOtherDay.ids.length === 0 &&
      rfNobody.ok === true && rfNobody.restored === 0 &&
      rfNobody.skipped.length === 0 &&
      rfArchive.length === 5,
      JSON.stringify([rfCombo.restored, rfSkipped, rfRest && rfRest.restored,
        rfAgain && rfAgain.skipped.length]).slice(0, 240));

    stage = "the cap of the restore-filter rows";
    wl.forget();
    const rfCapAccount = "USR-FILTCAP";
    const rfCapActor = { role: "owner", id: rfCapAccount };
    const rfPaths = ["domestic", "export", "import", "service"];
    for (let rfJ = 0; rfJ < 49; rfJ += 1) {
      const rfC = String.fromCharCode(65 + Math.floor(rfJ / 4)) +
        String.fromCharCode(65 + (rfJ % 4));
      await wl.add({ country: rfC, path: rfPaths[rfJ % 4] },
        rfCapActor, rfEmpty);
    }
    const rfCapAt = Date.now();
    const rfCapDay = wl.dayOf(rfCapAt);
    await wl.archivePush([
      { country: "ZD", path: "import", note: "filter cap three",
        by: rfCapAccount, removedAt: rfCapAt + 1000, reason: "filter cap three reason" },
      { country: "ZF", path: "domestic", note: "filter cap one",
        by: rfCapAccount, removedAt: rfCapAt + 3000, reason: "filter cap one reason" },
      { country: "ZE", path: "export", note: "filter cap two",
        by: rfCapAccount, removedAt: rfCapAt + 2000, reason: "filter cap two reason" }
    ]);
    const rfCapDone = await wl.restoreFilter({ account: rfCapAccount,
      from: rfCapDay, to: rfCapDay }, rfOwner, rfEmpty);
    const rfCapList = await wl.every();
    const rfCapRow = rfCapList.filter(function (one) {
      return one && one.id === (rfCapDone.ids || [])[0];
    })[0] || null;
    const rfCapOwned = rfCapList.filter(function (one) {
      return one && one.by === rfCapAccount;
    });
    ok("with one place left under the cap only the newest archived market that matches the filters is restored, the rows after the cap is full are skipped as cap, and the restored market keeps the note and account of its row with its watch.restore audit",
      rfCapDone.ok === true && rfCapDone.restored === 1 &&
      Array.isArray(rfCapDone.ids) && rfCapDone.ids.length === 1 &&
      Array.isArray(rfCapDone.audit) && rfCapDone.audit.length === 1 &&
      Array.isArray(rfCapDone.skipped) && rfCapDone.skipped.length === 2 &&
      rfCapDone.skipped[0] && rfCapDone.skipped[0].country === "ZE" &&
      rfCapDone.skipped[0].path === "export" &&
      rfCapDone.skipped[0].reason === "cap" &&
      rfCapDone.skipped[0].removedAt === rfCapAt + 2000 &&
      rfCapDone.skipped[1] && rfCapDone.skipped[1].country === "ZD" &&
      rfCapDone.skipped[1].path === "import" &&
      rfCapDone.skipped[1].reason === "cap" &&
      rfCapDone.skipped[1].removedAt === rfCapAt + 1000 &&
      rfCapRow && rfCapRow.country === "ZF" &&
      rfCapRow.path === "domestic" && rfCapRow.note === "filter cap one" &&
      rfCapRow.by === rfCapAccount && rfCapRow.previous &&
      rfCapRow.previous.at > 0 && rfCapOwned.length === 50 &&
      rfCapDone.audit[0].action === "watch.restore" &&
      rfCapDone.audit[0].recordId === rfCapDone.ids[0] &&
      rfCapDone.audit[0].actor === "USR-OWNER" &&
      rfCapDone.audit[0].after &&
      rfCapDone.audit[0].after.fromRemovedAt === rfCapAt + 3000 &&
      rfCapDone.audit[0].after.account === rfCapAccount,
      JSON.stringify([rfCapDone, rfCapOwned.length]).slice(0, 240));
    wl.forget();
  } catch (err) {
    ok("the watch archive restore-filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 120: the account filter of the daily watch digest — GET
   /api/watch-daily with ?account= (trimmed to eighty characters) returns only
   that account's plan rows and queued digest rows, with the same filter in the
   CSV; an unknown account answers an empty 200 with no contact and no case
   id; the daily section of the watch panel has an account field beside its
   read, queue and CSV buttons and the read and CSV send it ---- */
(async function () {
  let stage = "the daily digest account filter";
  try {
    const wd = require("../server/watchdaily.js");
    const daFs = require("fs");
    const daPath = require("path");
    const daReadFile = function (name) {
      return daFs.readFileSync(daPath.join(__dirname, "..", name), "utf8");
    };
    const daMod = daReadFile("server/watchdaily.js");
    const daStore = daReadFile("server/store.js");
    const daIndex = daReadFile("server/index.js");
    const daPage = daReadFile("irx-command.html");
    ok("the daily digest account filter is kept by the module, the store and the route, and the watch panel has the account field beside the daily buttons in both cultures",
      daMod.indexOf("const account = text(body.account, 80);") > 0 &&
      daMod.indexOf("queuedDigestsOf(queuedRows, account, from, to)") > 0 &&
      daMod.indexOf("const matched = account ? out.filter(function (one) {") > 0 &&
      daStore.indexOf("watchdaily.read({ day: body.day, account: body.account,") > 0 &&
      daIndex.indexOf('account: String(url.searchParams.get("account") || "").trim(),') > 0 &&
      daPage.indexOf('roomField("wnAccountIn", "wlDailyAccountFilter"') > 0 &&
      daPage.indexOf("function wnAccountQuery(first)") > 0 &&
      daPage.indexOf("function wnDailyUrl()") > 0 &&
      daPage.indexOf('roomLoad("watchDaily", wnDailyUrl())') > 0 &&
      daPage.indexOf('roomSend("watchDaily", "/api/watch-daily"') > 0 &&
      daPage.indexOf('{ account: ledgerValue("wnAccountIn") }, wnDailyUrl())') > 0 &&
      daPage.indexOf('/api/watch-daily?format=csv" + wnAccountQuery("&")') > 0 &&
      (daPage.match(/wlDailyAccountFilter:/g) || []).length === 2 &&
      daPage.indexOf("صافی حساب (USR-…)") > 0,
      JSON.stringify([daMod.indexOf("text(body.account, 80)"),
        daStore.indexOf("account: body.account"),
        daIndex.indexOf('searchParams.get("account")')]).slice(0, 200));

    const daOwner = { role: "owner", id: "USR-OWNER" };
    const daRequests = [
      { id: "REQ-DA1", status: "received", product: "Pistachio kernels", qty: 5,
        destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
      { id: "REQ-DA2", status: "received", product: "Pistachio kernels", qty: 2,
        destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
    ];
    const daWatches = [
      { id: "WCH-DA1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-DA2", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const daBase = { watches: daWatches, parties: [], requests: daRequests,
      listings: [], markets: [], outbox: [] };
    const daPlan = wd.read({ day: "2026-04-12" }, daBase, daOwner);
    const daRowA = (daPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-A";
    })[0] || null;
    const daRowB = (daPlan.rows || []).filter(function (one) {
      return one && one.accountId === "USR-B";
    })[0] || null;
    const daOutbox = [
      { id: "OUT-DA1", at: 6000, channel: "internal", to: "USR-A",
        status: "queued", idempotencyKey: "WATCHDAY:2026-04-12:USR-A",
        body: wd.wordsFor(daRowA).en },
      { id: "OUT-DA2", at: 7000, channel: "internal", to: "USR-B",
        status: "queued", idempotencyKey: "WATCHDAY:2026-04-12:USR-B",
        body: wd.wordsFor(daRowB).en }
    ];
    const daSources = Object.assign({}, daBase, { outbox: daOutbox });
    const daAll = wd.read({ day: "2026-04-12" }, daSources, daOwner);
    const daFiltered = wd.read({ day: "2026-04-12", account: "  USR-A  " },
      daSources, daOwner);
    const daOther = wd.read({ day: "2026-04-12", account: "USR-B" },
      daSources, daOwner);
    const daNone = wd.read({ day: "2026-04-12", account: "USR-NOBODY" },
      daSources, daOwner);
    const daLong = wd.read({ day: "2026-04-12", account: "x".repeat(90) },
      daSources, daOwner);
    const daCsv = wd.csv(daFiltered);
    const daCsvLines = daCsv.split("\n").filter(function (one) { return one.length > 0; });
    const daText = JSON.stringify(daFiltered);
    ok("the reading returns only the plan rows and queued digests of the named account, trims the account to eighty characters, answers an unknown account with an empty 200 and keeps the same filter in the CSV with no contact or case id",
      daAll.ok === true && daAll.accounts === 2 && daAll.rows.length === 2 &&
      daAll.queuedDigests.length === 2 &&
      daFiltered.ok === true && daFiltered.account === "USR-A" &&
      daFiltered.day === "2026-04-12" && daFiltered.accounts === 1 &&
      daFiltered.markets === 1 && daFiltered.rows.length === 1 &&
      daFiltered.rows[0].accountId === "USR-A" &&
      daFiltered.rows[0].key === "WATCHDAY:2026-04-12:USR-A" &&
      daFiltered.rows[0].count === 1 &&
      daFiltered.rows[0].markets[0].country === "DE" &&
      daFiltered.rows[0].markets[0].path === "export" &&
      daFiltered.counts.accounts === 1 && daFiltered.counts.markets === 1 &&
      daFiltered.queuedDigests.length === 1 &&
      daFiltered.queuedDigests[0].accountId === "USR-A" &&
      daFiltered.queuedDigests[0].queuedAt === 6000 &&
      daOther.ok === true && daOther.account === "USR-B" &&
      daOther.rows.length === 1 && daOther.rows[0].accountId === "USR-B" &&
      daOther.rows[0].markets[0].country === "OM" &&
      daOther.queuedDigests.length === 1 &&
      daOther.queuedDigests[0].accountId === "USR-B" &&
      daNone.ok === true && daNone.account === "USR-NOBODY" &&
      daNone.accounts === 0 && daNone.markets === 0 &&
      daNone.rows.length === 0 && daNone.queuedDigests.length === 0 &&
      daNone.counts.accounts === 0 && daNone.counts.markets === 0 &&
      daNone.counts.queued === 0 && daNone.counts.fresh === 0 &&
      daLong.ok === true && daLong.account.length === 80 &&
      daCsv.charCodeAt(0) === 0xFEFF &&
      daCsv.indexOf("\uFEFFday,account,country,path,reasons,queuedAt") === 0 &&
      daCsvLines.length === 2 &&
      daCsvLines[1].indexOf("2026-04-12,USR-A,DE,export,") === 0 &&
      daCsv.indexOf("USR-B") === -1 &&
      daText.indexOf("@") === -1 && daText.indexOf("REQ-") === -1 &&
      daText.indexOf("REQ-DA1") === -1 && daCsv.indexOf("@") === -1 &&
      daCsv.indexOf("REQ-") === -1,
      JSON.stringify([daFiltered, daNone.counts, daLong.account.length]).slice(0, 240));
  } catch (err) {
    ok("the daily digest account filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 121: the range of days on the queued daily digests — GET
   /api/watch-daily takes optional from and to (real days YYYY-MM-DD, the end
   not before the start, otherwise 400) and narrows queuedDigests to the days
   inside that range; it works with day and account and in the CSV; the daily
   section of the watch panel has the two day fields beside the account field
   and the read and CSV send them ---- */
(async function () {
  let stage = "the daily digest range filter";
  try {
    const wd = require("../server/watchdaily.js");
    const drFs = require("fs");
    const drPath = require("path");
    const drRead = function (name) {
      return drFs.readFileSync(drPath.join(__dirname, "..", name), "utf8");
    };
    const drMod = drRead("server/watchdaily.js");
    const drStore = drRead("server/store.js");
    const drIndex = drRead("server/index.js");
    const drPage = drRead("irx-command.html");
    ok("the daily digest range filter is kept by the module, the store and the route, and the watch panel has the from and to day fields beside the account field in both cultures",
      drMod.indexOf("const fromRaw = text(body.from, 10);") > 0 &&
      drMod.indexOf("const toRaw = text(body.to, 10);") > 0 &&
      drMod.indexOf("from is a real day, YYYY-MM-DD") > 0 &&
      drMod.indexOf("to is a real day, YYYY-MM-DD") > 0 &&
      drMod.indexOf("the period starts before it ends: from is after to") > 0 &&
      drMod.indexOf("queuedDigestsOf(queuedRows, account, from, to)") > 0 &&
      drMod.indexOf("const since = dayOf(from);") > 0 &&
      drMod.indexOf("const until = dayOf(to);") > 0 &&
      drStore.indexOf("from: body.from, to: body.to }") > 0 &&
      drIndex.indexOf('from: String(url.searchParams.get("from") || "").trim(),') > 0 &&
      drIndex.indexOf('to: String(url.searchParams.get("to") || "").trim(),\n          who: wnWho });') > 0 &&
      drPage.indexOf('roomField("wnFromIn", "wlDailyFrom"') > 0 &&
      drPage.indexOf('roomField("wnToIn", "wlDailyTo"') > 0 &&
      drPage.indexOf('var from = ledgerValue("wnFromIn");') > 0 &&
      drPage.indexOf('var to = ledgerValue("wnToIn");') > 0 &&
      drPage.indexOf('parts.push("from=" + encodeURIComponent(from));') > 0 &&
      drPage.indexOf('parts.push("to=" + encodeURIComponent(to));') > 0 &&
      drPage.indexOf('/api/watch-daily?format=csv" + wnAccountQuery("&")') > 0 &&
      (drPage.match(/wlDailyFrom:/g) || []).length === 2 &&
      (drPage.match(/wlDailyTo:/g) || []).length === 2 &&
      drPage.indexOf("از روز (YYYY-MM-DD)") > 0 &&
      drPage.indexOf("تا روز (YYYY-MM-DD)") > 0,
      JSON.stringify([drMod.indexOf("text(body.from, 10)"),
        drStore.indexOf("from: body.from, to: body.to"),
        drPage.indexOf("wnFromIn")]).slice(0, 200));

    const drOwner = { role: "owner", id: "USR-OWNER" };
    const drRequests = [
      { id: "REQ-DR1", status: "received", product: "Pistachio kernels", qty: 5,
        destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
      { id: "REQ-DR2", status: "received", product: "Pistachio kernels", qty: 2,
        destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
    ];
    const drWatches = [
      { id: "WCH-DR1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-DR2", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const drMakeOut = function (day, account, at) {
      const row = { day: day, accountId: account, key: wd.keyOf(day, account),
        markets: [{ country: "DE", path: "export",
          reasons: ["1 new case asks in this market since the previous reading"] }] };
      const out = wd.outboxOf(row, at);
      return { id: "OUT-DR-" + day + "-" + account, at: out.at,
        channel: out.channel, to: out.to, status: "queued",
        idempotencyKey: out.key, body: out.body };
    };
    const drSources = {
      watches: drWatches, parties: [], requests: drRequests, listings: [],
      markets: [], outbox: [
        drMakeOut("2026-04-08", "USR-A", 1000),
        drMakeOut("2026-04-09", "USR-A", 2000),
        drMakeOut("2026-04-10", "USR-A", 3000),
        drMakeOut("2026-04-11", "USR-A", 4000),
        drMakeOut("2026-04-10", "USR-B", 5000)
      ]
    };
    const drAll = wd.read({ day: "2026-04-12" }, drSources, drOwner);
    const drRange = wd.read({ day: "2026-04-12", from: "2026-04-09",
      to: "2026-04-10" }, drSources, drOwner);
    const drAccRange = wd.read({ day: "2026-04-12", account: "USR-A",
      from: "2026-04-09", to: "2026-04-10" }, drSources, drOwner);
    const drFrom = wd.read({ day: "2026-04-12", account: "USR-A",
      from: "2026-04-10" }, drSources, drOwner);
    const drTo = wd.read({ day: "2026-04-12", account: "USR-A",
      to: "2026-04-09" }, drSources, drOwner);
    const drNone = wd.read({ day: "2026-04-12", account: "USR-A",
      from: "2026-01-01", to: "2026-01-02" }, drSources, drOwner);
    const drDayOnly = wd.read({ day: "2026-04-12", from: "2026-04-11",
      to: "2026-04-11" }, drSources, drOwner);
    const drBadFrom = wd.read({ day: "2026-04-12", from: "2026-02-30" },
      drSources, drOwner);
    const drBadTo = wd.read({ day: "2026-04-12", to: "2026-13-01" },
      drSources, drOwner);
    const drBadOrder = wd.read({ day: "2026-04-12", from: "2026-04-11",
      to: "2026-04-09" }, drSources, drOwner);
    const drCsv = wd.csv(drAccRange);
    const drCsvLines = drCsv.split("\n").filter(function (one) { return one.length > 0; });
    const drText = JSON.stringify(drAccRange);
    ok("the reading narrows the queued digests to the named range of days, works with the account filter, keeps the plan rows, answers an empty range with no queued row and refuses a bad day or a reversed range with 400, and the CSV carries only the rows of the range",
      drAll.ok === true && drAll.queuedDigests.length === 5 &&
      drAll.from === "" && drAll.to === "" &&
      drRange.ok === true && drRange.from === "2026-04-09" &&
      drRange.to === "2026-04-10" && drRange.rows.length === 2 &&
      drRange.queuedDigests.length === 3 &&
      drRange.queuedDigests.every(function (one) {
        return one && one.day >= "2026-04-09" && one.day <= "2026-04-10";
      }) &&
      drAccRange.ok === true && drAccRange.account === "USR-A" &&
      drAccRange.from === "2026-04-09" && drAccRange.to === "2026-04-10" &&
      drAccRange.rows.length === 1 && drAccRange.rows[0].accountId === "USR-A" &&
      drAccRange.queuedDigests.length === 2 &&
      drAccRange.queuedDigests[0].day === "2026-04-10" &&
      drAccRange.queuedDigests[0].accountId === "USR-A" &&
      drAccRange.queuedDigests[1].day === "2026-04-09" &&
      drAccRange.queuedDigests[1].accountId === "USR-A" &&
      drFrom.ok === true && drFrom.from === "2026-04-10" && drFrom.to === "" &&
      drFrom.queuedDigests.length === 2 &&
      drFrom.queuedDigests.every(function (one) {
        return one && one.accountId === "USR-A" && one.day >= "2026-04-10";
      }) &&
      drTo.ok === true && drTo.from === "" && drTo.to === "2026-04-09" &&
      drTo.queuedDigests.length === 2 &&
      drTo.queuedDigests.every(function (one) {
        return one && one.accountId === "USR-A" && one.day <= "2026-04-09";
      }) &&
      drNone.ok === true && drNone.queuedDigests.length === 0 &&
      drNone.rows.length === 1 && drNone.rows[0].accountId === "USR-A" &&
      drDayOnly.ok === true && drDayOnly.rows.length === 2 &&
      drDayOnly.queuedDigests.length === 1 &&
      drDayOnly.queuedDigests[0].day === "2026-04-11" &&
      drBadFrom.ok === false && drBadFrom.status === 400 &&
      String(drBadFrom.error || "").indexOf("from is a real day") >= 0 &&
      drBadTo.ok === false && drBadTo.status === 400 &&
      String(drBadTo.error || "").indexOf("to is a real day") >= 0 &&
      drBadOrder.ok === false && drBadOrder.status === 400 &&
      String(drBadOrder.error || "").indexOf("starts before it ends") >= 0 &&
      drCsv.charCodeAt(0) === 0xFEFF &&
      drCsv.indexOf("\uFEFFday,account,country,path,reasons,queuedAt") === 0 &&
      drCsvLines.length === 3 &&
      drCsvLines[1].indexOf("2026-04-10,USR-A,DE,export,") === 0 &&
      drCsvLines[2].indexOf("2026-04-09,USR-A,DE,export,") === 0 &&
      drCsv.indexOf("2026-04-11") === -1 && drCsv.indexOf("USR-B") === -1 &&
      drText.indexOf("@") === -1 && drText.indexOf("REQ-") === -1 &&
      drCsv.indexOf("@") === -1 && drCsv.indexOf("REQ-") === -1,
      JSON.stringify([drRange.queuedDigests.length, drAccRange.queuedDigests.length,
        drFrom.queuedDigests.length, drTo.queuedDigests.length,
        drBadFrom.status, drBadOrder.status]).slice(0, 240));
  } catch (err) {
    ok("the daily digest range filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

/* ---- round 122: the daily digest queue pass for one account — POST
   /api/watch-daily takes an optional account filter (trimmed to at most
   eighty characters) and queues only that account's WATCHDAY row; the answer's
   accounts, markets and notifications are that account's own, an unknown
   account answers 200 with queued 0, the day's key and the watch.daily audit
   line stay and the watch panel's queue button sends the typed account with
   its POST and reads back with the same filter ---- */
(async function () {
  let stage = "the daily digest queue for one account";
  try {
    const dq = require("../server/watchdaily.js");
    const dqOutbox = require("../server/outbox.js");
    const dqFs = require("fs");
    const dqPath = require("path");
    const dqRead = function (name) {
      return dqFs.readFileSync(dqPath.join(__dirname, "..", name), "utf8");
    };
    const dqMod = dqRead("server/watchdaily.js");
    const dqStore = dqRead("server/store.js");
    const dqIndex = dqRead("server/index.js");
    const dqPage = dqRead("irx-command.html");
    const dqRunCalls = dqStore.match(
      /watchdaily\.read\(\{ day: body\.day, account: body\.account \}, \{/g) || [];
    ok("the queue pass of the daily digest is kept by the store and the route for one account, and the watch panel's queue button sends the typed account and reads back with the same filter",
      dqStore.indexOf("async function watchDailyRun(") > 0 &&
      dqRunCalls.length === 2 &&
      dqStore.indexOf("watchdaily.outboxOf(") > 0 &&
      dqStore.indexOf('action: "watch.daily"') > 0 &&
      dqIndex.indexOf('account: String((wnBody && wnBody.account) || "").trim(),') > 0 &&
      dqIndex.indexOf("store.watchDailyRun({") > 0 &&
      dqPage.indexOf('{ account: ledgerValue("wnAccountIn") }, wnDailyUrl())') > 0 &&
      dqPage.indexOf('roomSend("watchDaily", "/api/watch-daily"') > 0 &&
      dqMod.indexOf("the same optional `account` filter") > 0 &&
      dqMod.indexOf("queues nothing and") > 0,
      JSON.stringify([dqRunCalls.length, dqIndex.indexOf("wnBody.account"),
        dqPage.indexOf('wnAccountIn") }, wnDailyUrl())')]).slice(0, 200));

    stage = "the queue filter rules";
    const dqWatches = [
      { id: "WCH-Q1", country: "DE", path: "export", by: "USR-A",
        reading: { at: 1, cases: 0, qty: 0, gap: null } },
      { id: "WCH-Q2", country: "OM", path: "export", by: "USR-B",
        reading: { at: 1, cases: 0, qty: 0, gap: null } }
    ];
    const dqRequests = [
      { id: "REQ-Q1", status: "received", product: "Pistachio kernels", qty: 5,
        destCountry: "DE", path: "export", createdAt: 5000, updatedAt: 5000 },
      { id: "REQ-Q2", status: "received", product: "Pistachio kernels", qty: 2,
        destCountry: "OM", path: "export", createdAt: 5000, updatedAt: 5000 }
    ];
    const dqSources = {
      watches: dqWatches, parties: [], requests: dqRequests, listings: [],
      markets: [], outbox: []
    };
    const dqOwner = { role: "owner", id: "USR-OWNER" };
    const dqOne = dq.read({ day: "2026-04-20", account: "  USR-A  " }, dqSources, dqOwner);
    const dqDoc = { alerts: [], outbox: [] };
    const dqFresh = (dqOne.rows || []).filter(function (one) { return !one.queued; });
    dqFresh.forEach(function (row) {
      dqOutbox.queue(dqDoc, dq.outboxOf(row, 7000));
    });
    const dqAfterA = dq.read({ day: "2026-04-20", account: "USR-A" }, {
      watches: dqWatches, parties: [], requests: dqRequests, listings: [],
      markets: [], outbox: dqDoc.outbox
    }, dqOwner);
    const dqAfterB = dq.read({ day: "2026-04-20", account: "USR-B" }, {
      watches: dqWatches, parties: [], requests: dqRequests, listings: [],
      markets: [], outbox: dqDoc.outbox
    }, dqOwner);
    const dqNobody = dq.read({ day: "2026-04-20", account: "  USR-NOBODY  " }, {
      watches: dqWatches, parties: [], requests: dqRequests, listings: [],
      markets: [], outbox: dqDoc.outbox
    }, dqOwner);
    const dqLong = dq.read({ day: "2026-04-20",
      account: "  " + "U".repeat(90) + "  " }, dqSources, dqOwner);
    const dqOneText = JSON.stringify(dqOne);
    ok("the reading for one account plans only that account's row with its counts, queues one WATCHDAY row with the day's key, leaves another account unqueued and answers an unknown account with an empty 200",
      dqOne.ok === true && dqOne.account === "USR-A" &&
      dqOne.accounts === 1 && dqOne.markets === 1 &&
      dqOne.rows.length === 1 && dqOne.rows[0].accountId === "USR-A" &&
      dqOne.rows[0].key === "WATCHDAY:2026-04-20:USR-A" &&
      dqOne.counts.accounts === 1 && dqOne.counts.markets === 1 &&
      dqOne.counts.fresh === 1 &&
      dqFresh.length === 1 && dqDoc.outbox.length === 1 &&
      dqDoc.outbox[0].idempotencyKey === "WATCHDAY:2026-04-20:USR-A" &&
      dqDoc.outbox[0].to === "USR-A" &&
      dqAfterA.ok === true && dqAfterA.rows.length === 1 &&
      dqAfterA.rows[0].queued === true && dqAfterA.counts.queued === 1 &&
      dqAfterA.counts.fresh === 0 && dqAfterA.queuedDigests.length === 1 &&
      dqAfterA.queuedDigests[0].accountId === "USR-A" &&
      dqAfterB.ok === true && dqAfterB.rows.length === 1 &&
      dqAfterB.rows[0].accountId === "USR-B" &&
      dqAfterB.rows[0].queued === false && dqAfterB.counts.queued === 0 &&
      dqAfterB.queuedDigests.length === 0 &&
      dqNobody.ok === true && dqNobody.accounts === 0 && dqNobody.markets === 0 &&
      dqNobody.rows.length === 0 && dqNobody.counts.fresh === 0 &&
      dqNobody.queuedDigests.length === 0 &&
      dqLong.ok === true && dqLong.account.length === 80 &&
      dqLong.rows.length === 0 &&
      dqOneText.indexOf("USR-B") === -1 &&
      dqOneText.indexOf("@") === -1 && dqOneText.indexOf("REQ-") === -1,
      JSON.stringify([dqOne.accounts, dqOne.markets,
        dqDoc.outbox.length, dqAfterB.rows[0] && dqAfterB.rows[0].queued,
        dqNobody.queuedDigests.length]).slice(0, 240));
  } catch (err) {
    ok("the daily digest queue account filter rules failed at " + stage + " (" +
      err.message + ")", false);
  }
})();

if (failures.length) {
  console.error("[irx] self-test FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] self-test: " + passed + " checks passed");
