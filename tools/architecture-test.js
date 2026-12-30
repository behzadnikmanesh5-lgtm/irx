/* IRX — release-candidate architecture and Zero-Exposure suite.

   This file proves the behaviour that used to exist only as prose or only in a
   page: the canonical product registry and its match review, public demand
   intelligence separated from private cases, partner outreach across channels,
   logistics referral commission and receipts, the central opportunity view, and
   the explicit, scoped contact release. It also drives the real HTTP server in
   memory mode for the access paths a scoped account can try: the company 360
   view, the acquisition register, the public product view, the contact release
   and the private demand separation.

   Synthetic data only. No network, no external message, no live database and no
   production claim: PostgreSQL persistence is proved by architecture-pg-test.js
   on a disposable database in CI. */
const { spawn } = require("child_process");
const nodePath = require("path");

if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 11).toString("base64");
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-architecture-test-session-secret-not-real-0123456789";

const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 240) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

async function ask(port, path, options) {
  const res = await fetch("http://127.0.0.1:" + port + path,
    Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

async function moduleSuite() {
  const products = require("../server/products.js");
  const demandintel = require("../server/demandintel.js");
  const outreach = require("../server/outreach.js");
  const referrals = require("../server/referrals.js");
  const opportunity = require("../server/opportunity.js");
  const showcase = require("../server/showcase.js");

  const owner = { id: "USR-OWNER", role: "owner" };
  const manager = { id: "USR-MANAGER", role: "manager" };
  const supplierA = { id: "SUP-A", role: "supplier", partyId: "SUP-A" };
  const supplierB = { id: "SUP-B", role: "supplier", partyId: "SUP-B" };

  /* ---- 1. Product identity, supplier offerings and match review ---- */
  products.forget();
  const discovered = await products.discover({
    product: "Pistachio kernels", category: "food", unit: "kg",
    source: "public trade directory", sourceUrl: "https://directory.example/pistachio",
    evidence: "the directory lists pistachio kernels"
  }, owner);
  ok("a discovery records the canonical product with its source and no supplier yet",
    discovered.ok === true && discovered.matched === false &&
    discovered.product.status === "discovered" &&
    discovered.product.origin.kind === "ai_discovered" &&
    discovered.product.sources[0].source === "public trade directory",
    JSON.stringify(discovered).slice(0, 240));
  const productId = discovered.product.id;
  const discoveredPublic = products.publicView(discovered.product);
  ok("a discovery-only product says so publicly and counts zero confirmed suppliers",
    discoveredPublic.discoveryOnly === true && discoveredPublic.suppliers === 0 &&
    discoveredPublic.status === "ai_discovered" &&
    discoveredPublic.supplierCountBasis.indexOf("confirmed supplier offerings") >= 0);

  const offerA = await products.register({
    product: "Pistachio kernels", partyId: "SUP-A", supplierName: "Alpha Nuts Co",
    email: "alpha@example.com", confirmed: true, specs: [["moisture", "5%"]],
    moq: "1 t", unit: "kg", levels: ["FOB"], certificates: ["ISO 22000"],
    source: "supplier registration"
  }, owner, { parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier" }] });
  ok("a supplier registering an AI-discovered product matches the existing product and does not duplicate it",
    offerA.ok === true && offerA.matched === undefined && offerA.product.id === productId &&
    offerA.product.status === "confirmed" && offerA.confidence === 1 &&
    offerA.product.origin.kind === "ai_discovered" &&
    offerA.product.sources.some(function (one) { return one.source === "public trade directory"; }),
    JSON.stringify([offerA.ok, offerA.product && offerA.product.id, productId,
      offerA.confidence]).slice(0, 220));

  const offerB = await products.register({
    product: "Pistachio kernels", partyId: "SUP-B", supplierName: "Beta Foods Co",
    email: "beta@example.com", confirmed: true, specs: [["moisture", "6%"]],
    moq: "2 t", unit: "kg", source: "supplier registration"
  }, owner, { parties: [{ id: "SUP-B", company: "Beta Foods Co", kind: "supplier" }] });
  ok("several suppliers offer one product, each with its own offering, specs and confirmation",
    offerB.ok === true && offerB.product.id === productId &&
    offerB.product.offerings.length === 2 && offerB.product.confirmedSuppliers === 2 &&
    offerB.product.offerings.filter(function (one) {
      return one.partyId === "SUP-A" && one.moq === "1 t" && one.confirmed === true;
    }).length === 1 &&
    offerB.product.offerings.filter(function (one) {
      return one.partyId === "SUP-B" && one.moq === "2 t" && one.confirmed === true;
    }).length === 1,
    JSON.stringify(offerB.product && offerB.product.offerings).slice(0, 240));

  const offeringIndex = products.offeringIndex();
  ok("the internal supply index exposes offerings for demand matching without private contact",
    offeringIndex.filter(function (one) { return one.productId === productId; }).length === 2 &&
    JSON.stringify(offeringIndex).indexOf("alpha@example.com") === -1 &&
    JSON.stringify(offeringIndex).indexOf("beta@example.com") === -1,
    JSON.stringify(offeringIndex).slice(0, 200));

  const scopedView = await products.list(supplierA, {});
  ok("a scoped supplier reads only its own offering under the shared product, not the competitor's identity",
    scopedView.ok === true && scopedView.products.length === 1 &&
    scopedView.products[0].id === productId &&
    scopedView.products[0].offerings.length === 1 &&
    scopedView.products[0].offerings[0].partyId === "SUP-A" &&
    JSON.stringify(scopedView).indexOf("Beta Foods Co") === -1,
    JSON.stringify(scopedView).slice(0, 240));

  const publicList = await products.publicRead({});
  ok("the public product answer counts confirmed offerings and names no company or contact",
    publicList.ok === true && publicList.products.length === 1 &&
    publicList.products[0].suppliers === 2 && publicList.products[0].discoveryOnly === false &&
    JSON.stringify(publicList).indexOf("Alpha Nuts") === -1 &&
    JSON.stringify(publicList).indexOf("Beta Foods") === -1 &&
    JSON.stringify(publicList).indexOf("alpha@example.com") === -1 &&
    JSON.stringify(publicList).indexOf("beta@example.com") === -1);

  const probable = await products.discover({
    product: "Pistachio kernels premium", category: "food",
    source: "public trade directory", evidence: "the directory lists a premium grade"
  }, owner);
  ok("an ambiguous similar name opens a review and makes no second product",
    probable.ok === false && probable.probable === true && probable.status === 202 &&
    probable.candidates[0].productId === productId &&
    (await products.publicRead({})).products.length === 1,
    JSON.stringify(probable).slice(0, 220));
  const reviewId = probable.review.id;
  const decided = await products.reviewDecide({
    id: reviewId, decision: "reject", reason: "the premium grade is a separate product"
  }, manager);
  ok("the manager separates a probable match once and the original product is kept",
    decided.ok === true && decided.review.status === "rejected" &&
    decided.product.id !== productId && decided.product.name === "Pistachio kernels premium" &&
    decided.product.origin.kind === "manual",
    JSON.stringify(decided).slice(0, 240));

  const categoryTrap = await products.register({
    product: "Pistachio kernels", category: "industrial", partyId: "SUP-B",
    supplierName: "Beta Foods Co", confirmed: true, source: "supplier registration"
  }, owner, { parties: [{ id: "SUP-B", company: "Beta Foods Co", kind: "supplier" }] });
  ok("a different stated category is not merged on the name alone: it waits for review",
    categoryTrap.ok === false && categoryTrap.probable === true &&
    categoryTrap.candidates[0].conflict === true &&
    categoryTrap.candidates[0].score <= 0.6);
  const trapDecision = await products.reviewDecide({
    id: categoryTrap.review.id, decision: "approve",
    productId: productId, reason: "the category was written loosely"
  }, manager);
  ok("an approved review links the supplier offering to the chosen canonical product with its own specs",
    trapDecision.ok === true && trapDecision.product.id === productId &&
    trapDecision.product.offerings.some(function (one) {
      return one.partyId === "SUP-B" && one.confirmed === true;
    }));
  const reviewBySupplier = await products.reviewDecide({
    id: "PRV-NOPE", decision: "approve"
  }, supplierA);
  ok("only the owner or manager decides a product review", reviewBySupplier.status === 403);

  const unconfirmed = await products.register({
    product: "Unconfirmed Saffron", partyId: "SUP-A", supplierName: "Alpha Nuts Co",
    moq: "1 kg", unit: "kg"
  }, owner, { parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier" }] });
  ok("a supplier offering is registered unconfirmed unless confirmation is explicit",
    unconfirmed.ok === true && unconfirmed.offering.confirmed === false &&
    unconfirmed.offering.state === "registered" && unconfirmed.product.status === "registered");
  const mismatch = await products.register({
    product: "Saffron threads", productId: productId, partyId: "SUP-A",
    supplierName: "Alpha Nuts Co"
  }, owner, { parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier" }] });
  ok("an offering naming a product id with another product is refused instead of bypassing matching",
    mismatch.ok === false && mismatch.status === 400);
  const resubmitted = await products.register({
    product: "Pistachio kernels", partyId: "SUP-A", supplierName: "Alpha Nuts Co",
    confirmed: false, preserveConfirmation: true
  }, supplierA, { parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier" }] });
  ok("a supplier resubmitting an unchanged confirmed offering does not lose its confirmation",
    resubmitted.ok === true && resubmitted.offering.confirmed === true &&
    resubmitted.offering.state === "supplier_confirmed");
  const changedOffering = await products.register({
    product: "Pistachio kernels", partyId: "SUP-A", supplierName: "Alpha Nuts Co",
    confirmed: false, preserveConfirmation: true, specs: [["moisture", "4%"]]
  }, supplierA, { parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier" }] });
  ok("a changed offering after confirmation goes back to registered for the owner to confirm again",
    changedOffering.ok === true && changedOffering.offering.confirmed === false &&
    changedOffering.offering.state === "registered");
  const tradeView = await products.list({ id: "USR-TRADE", role: "trade" }, {});
  ok("offering contact details stay with the owner, manager and compliance, not every whole-registry role",
    tradeView.ok === true && JSON.stringify(tradeView).indexOf("alpha@example.com") === -1 &&
    JSON.stringify(tradeView).indexOf("beta@example.com") === -1);

  /* ---- 2. Global demand intelligence ---- */
  demandintel.forget();
  const now = Date.UTC(2026, 11, 28);
  const addDemand = async function (body, role) {
    return demandintel.add(body, { id: "USR-DESK", role: role || "owner" });
  };
  const d1 = await addDemand({
    title: "Kernels tender Germany", product: "Pistachio kernels", category: "food",
    country: "DE", qty: "50", unit: "t", path: "import",
    source: "public procurement portal", sourceUrl: "https://tender.example/de-1",
    evidence: "published notice 2026-12-27", sourceQuality: 5, publishedAt: "2026-12-27",
    buyerLabel: "Public buyer A"
  });
  const d2 = await addDemand({
    title: "Kernels request UAE", product: "Pistachio kernels", category: "food",
    country: "AE", qty: "20", unit: "t", path: "import",
    source: "public trade board", sourceUrl: "https://board.example/ae-1",
    evidence: "published notice 2026-11-01", sourceQuality: 3, publishedAt: "2026-11-01"
  });
  const d3 = await addDemand({
    title: "Older kernels request Germany", product: "Pistachio kernels", category: "food",
    country: "DE", qty: "10", unit: "t", path: "import",
    source: "old public list", sourceUrl: "https://old.example/de-2",
    evidence: "published notice 2026-01-01", sourceQuality: 1, publishedAt: "2026-01-01"
  });
  ok("a demand record requires its source, evidence, quality and publication day",
    d1.ok === true && d2.ok === true && d3.ok === true &&
    (await addDemand({ title: "No date", product: "Dates", country: "DE",
      source: "public", evidence: "notice", sourceQuality: 4 })).status === 400 &&
    (await addDemand({ title: "Bad quality", product: "Dates", country: "DE",
      source: "public", evidence: "notice", sourceQuality: 9, publishedAt: "2026-12-01" })).status === 400);
  const salesDemand = await addDemand({ title: "Sales cannot write", product: "Dates",
    country: "DE", source: "public", evidence: "notice", sourceQuality: 4,
    publishedAt: "2026-12-01" }, "sales");
  ok("only owner, manager or trade operations records public demand", salesDemand.status === 403);
  const duplicateDemand = await addDemand({
    title: "Kernels tender Germany", product: "Pistachio kernels", category: "food",
    country: "DE", qty: "50", unit: "t", path: "import",
    source: "public procurement portal", sourceUrl: "https://tender.example/de-1",
    evidence: "published notice 2026-12-27", sourceQuality: 5, publishedAt: "2026-12-27",
    buyerLabel: "Public buyer A"
  });
  ok("the same public demand from the same source is recorded once",
    duplicateDemand.ok === false && duplicateDemand.status === 409 &&
    duplicateDemand.duplicate === true && duplicateDemand.existingId === d1.demand.id);
  const rawDemand = await demandintel.list();
  ok("the demand list carries the trade path it was recorded for",
    rawDemand.ok === true && (rawDemand.records || []).some(function (one) {
      return one.id === d1.demand.id && one.path === "import";
    }));

  const rankContext = {
    markets: [
      { country: "DE", path: "import", active: true },
      { country: "AE", path: "import", active: false }
    ],
    products: await products.every(),
    parties: [{ id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier", country: "IR",
      status: "verified", products: [{ name: "Pistachio kernels", status: "verified" }] },
    { id: "SUP-SUSP", company: "Suspended Nuts Co", kind: "supplier", country: "IR",
      status: "suspended", products: [{ name: "Pistachio kernels", status: "verified" }] }]
  };
  const ranked = await demandintel.readAll({ product: "Pistachio kernels", country: "DE",
    path: "import", now: now }, rankContext);
  ok("the demand desk ranks fresh high-quality demand for the queried market and carries its reasons",
    ranked.ok === true && ranked.rows.length === 2 &&
    ranked.rows[0].id === d1.demand.id && ranked.rows[0].score > ranked.rows[1].score &&
    ranked.rows[0].components.freshness === 20 &&
    ranked.rows[0].components.productRelevance === 30 &&
    ranked.rows[0].components.marketSuitability === 30 &&
    ranked.rows[0].reasons.length >= 3 &&
    ranked.rows[0].supply.suppliers.some(function (one) { return one.partyId === "SUP-A"; }) &&
    ranked.rows[0].supply.suppliers.every(function (one) { return one.partyId !== "SUP-SUSP"; }),
    JSON.stringify(ranked.rows && ranked.rows.map(function (one) {
      return [one.id, one.score, one.components];
    })).slice(0, 240));
  const closedExcluded = await demandintel.readAll({ product: "Pistachio kernels",
    country: "AE", now: now }, rankContext);
  const closedIncluded = await demandintel.readAll({ product: "Pistachio kernels",
    country: "AE", now: now, includeClosedMarkets: true }, rankContext);
  ok("a market the owner closed is not called suitable unless the owner asks to include it",
    closedExcluded.rows.length === 0 && closedIncluded.rows.length === 1 &&
    closedIncluded.rows[0].id === d2.demand.id &&
    closedIncluded.rows[0].reasons.some(function (one) { return one.indexOf("inactive") >= 0; }),
    JSON.stringify([closedExcluded.rows, closedIncluded.rows]).slice(0, 240));
  const rankedText = JSON.stringify(ranked);
  ok("the ranked demand carries no private case id, owner account or contact detail",
    rankedText.indexOf("REQ-") === -1 && rankedText.indexOf("ownerId") === -1 &&
    rankedText.indexOf("@example.com") === -1 && rankedText.indexOf("buyerMessage") === -1);

  /* ---- 3. Partner acquisition and communication ---- */
  outreach.forget();
  const partner = { id: "SUP-A", company: "Alpha Nuts Co", kind: "supplier", country: "IR",
    contact: { name: "Alpha Person", email: "alpha.contact@example.com", phone: "+98 912 000 0001" } };
  const prepContext = {
    parties: [partner], leads: [],
    availability: { email: true, website_form: true, telegram: false, whatsapp: false,
      instagram: false, other: true }
  };
  const prepared = await outreach.prepare({
    partyId: "SUP-A", purpose: "cooperation", template: "initial",
    channel: "email", product: "Pistachio kernels"
  }, owner, prepContext);
  ok("partner communication is prepared in English and Persian from an existing company",
    prepared.ok === true && prepared.outreach.messages[0].en.indexOf("Alpha Nuts Co") >= 0 &&
    prepared.outreach.messages[0].fa.length > 20 &&
    prepared.outreach.partner.email === "alpha.contact@example.com" &&
    prepared.contactHistory.length === 0 &&
    prepared.channelConfigured === true,
    JSON.stringify(prepared).slice(0, 240));
  const outreachId = prepared.outreach.id;
  const twin = await outreach.prepare({
    partyId: "SUP-A", purpose: "cooperation", template: "initial",
    channel: "telegram", product: "Pistachio kernels"
  }, owner, prepContext);
  ok("the same partner, purpose and template is one thread across channels, not two",
    twin.status === 409 && twin.duplicate === true && twin.existingId === outreachId &&
    twin.existingChannel === "email");
  const unavailable = await outreach.prepare({
    partyId: "SUP-A", purpose: "logistics", template: "logistics",
    channel: "telegram"
  }, owner, prepContext);
  const planUnavailable = unavailable.ok ? await outreach.sendPlan({
    id: unavailable.outreach.id
  }, owner, prepContext) : unavailable;
  ok("a channel that is not configured keeps the message prepared and does not claim delivery",
    unavailable.ok === true && planUnavailable.status === 409 &&
    planUnavailable.code === "channel_unavailable" &&
    unavailable.outreach.state === "prepared");
  if (unavailable.ok) {
    await outreach.escalate({ id: unavailable.outreach.id, reason: "test cleanup" }, owner);
    await outreach.prepare({ id: unavailable.outreach.id, purpose: "logistics" }, owner, prepContext)
      .catch(function () {});
  }
  const plan = await outreach.sendPlan({ id: outreachId }, owner, prepContext);
  ok("a configured channel hands the prepared message to the outbox plan once",
    plan.ok === true && plan.plan.channel === "email" &&
    plan.plan.to === "alpha.contact@example.com" &&
    plan.plan.requestId.indexOf("outreach-" + outreachId) === 0,
    JSON.stringify(plan).slice(0, 240));
  const queued = await outreach.markQueued({
    id: outreachId, messageId: plan.plan.message.id, channel: "email",
    to: plan.plan.to
  }, owner, { outbox: "OB-ARCH-1", messageId: "MSG-ARCH-1" });
  ok("the outreach records the queued outbox row without claiming the channel delivered it",
    queued.ok === true && queued.outreach.state === "contacted" &&
    queued.outreach.messages[0].status === "queued" &&
    queued.outreach.messages[0].outboxId === "OB-ARCH-1");
  const planAgain = await outreach.sendPlan({ id: outreachId }, owner, prepContext);
  ok("the same message is not queued twice", planAgain.status === 409 && planAgain.duplicate === true);

  const question = await outreach.respond({
    id: outreachId, text: "What is your price and MOQ?"
  }, owner);
  ok("a routine question is classified and escalated when the owner has approved no answer",
    question.ok === true && question.response.classification === "question" &&
    question.draft === null && question.escalate === true &&
    question.outreach.state === "replied");
  const faq = await outreach.faqAdd({
    topic: "price and MOQ", keywords: ["price", "moq"],
    en: "The price is quoted after the specification is confirmed.",
    fa: "قیمت پس از تأیید مشخصات اعلام می‌شود."
  }, owner);
  const answered = await outreach.respond({
    id: outreachId, text: "Please tell us the price and MOQ."
  }, owner);
  ok("an approved FAQ answers a routine question in both languages without escalation",
    faq.ok === true && answered.ok === true &&
    answered.draft && answered.draft.approved === true &&
    answered.draft.topic === "price and MOQ" &&
    answered.escalate === false &&
    answered.outreach.responses[0].faqTopic === "price and MOQ");
  const reg = await outreach.registration({
    id: outreachId, link: "/irx-portal.html?invite=arch",
    registeredAt: "2026-12-27"
  }, owner);
  const confirmed = await outreach.confirm({
    id: outreachId, confirmedAt: "2026-12-28",
    productOrService: "Pistachio kernels"
  }, owner);
  ok("registration and product confirmation are recorded with their own dates",
    reg.ok === true && confirmed.ok === true &&
    confirmed.outreach.state === "confirmed" &&
    confirmed.registration.status === "confirmed" &&
    confirmed.registration.confirmedAt === "2026-12-28" &&
    confirmed.registration.productOrService === "Pistachio kernels");

  const salesOutreach = await outreach.prepare({
    partyId: "SUP-A", purpose: "sales outreach", template: "initial", channel: "email"
  }, { id: "USR-SALES-A", role: "sales" }, prepContext);
  ok("a sales account preparing an introduction does not see the partner's private contact",
    salesOutreach.ok === true && salesOutreach.outreach.partner.email === undefined &&
    salesOutreach.outreach.partner.phone === undefined &&
    salesOutreach.outreach.messages[0].to === undefined &&
    salesOutreach.outreach.partner.company === "Alpha Nuts Co" &&
    JSON.stringify(salesOutreach).indexOf("alpha.contact@example.com") === -1);
  const otherSales = await outreach.respond({
    id: salesOutreach.outreach.id, text: "yes, interested"
  }, { id: "USR-SALES-B", role: "sales" });
  ok("another sales account cannot read or change an outreach it does not own",
    otherSales.status === 403 && otherSales.permission === "records:own");
  const supplierReadsOutreach = await outreach.list({ id: "USR-SUP", role: "supplier",
    partyId: "SUP-A" }, {});
  ok("the partner company account does not read the internal outreach register",
    supplierReadsOutreach.status === 403 && supplierReadsOutreach.permission === "message:read");
  const duplicateBeforeClose = await outreach.prepare({
    partyId: "SUP-A", purpose: "sales outreach", template: "initial", channel: "email"
  }, owner, prepContext);
  const outreachClosed = await outreach.close({ id: salesOutreach.outreach.id,
    reason: "the thread was answered" }, owner);
  const openedAfterClose = await outreach.prepare({
    partyId: "SUP-A", purpose: "sales outreach", template: "initial", channel: "email"
  }, owner, prepContext);
  ok("an open thread blocks a duplicate across channels, and a closed one allows a new coordinated contact",
    duplicateBeforeClose.status === 409 && outreachClosed.ok === true &&
    outreachClosed.outreach.state === "closed" && openedAfterClose.ok === true);

  /* ---- 4. Logistics referrals and commission receipts ---- */
  referrals.forget();
  const referralContext = {
    provider: { id: "PRV-LOG-1", name: "Gulf Logistics Co", kinds: ["forwarder"] },
    parties: [{ id: "BUY-1", company: "Buyer One" }],
    requests: [{ id: "REQ-1" }, { id: "REQ-OPP-1" }],
    disclosures: [{ id: "DSC-1", held: false, review: null }]
  };
  const percent = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", opportunityId: "REQ-OPP-1",
    basis: "percent_of_service_fee", baseMinor: 100000, rateBp: 1500,
    currency: "USD", disclosureId: "DSC-1", disclosureRequired: true
  }, owner, referralContext);
  ok("a referral records the provider, the agreed percentage basis and the expected commission",
    percent.ok === true && percent.referral.expectedMinor === 15000 &&
    percent.referral.status === "introduced" &&
    percent.referral.outstandingMinor === 15000 &&
    percent.referral.customerName === "Buyer One" &&
    percent.referral.note === undefined);
  const duplicatePercent = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", opportunityId: "REQ-OPP-1",
    basis: "percent_of_service_fee", baseMinor: 100000, rateBp: 1500,
    currency: "USD", disclosureId: "DSC-1", disclosureRequired: true
  }, owner, referralContext);
  ok("the same provider, customer and opportunity is introduced once",
    duplicatePercent.ok === false && duplicatePercent.status === 409 &&
    duplicatePercent.duplicate === true && duplicatePercent.existingId === percent.referral.id);
  const zeroCommission = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", basis: "percent_of_service_fee",
    baseMinor: 1, rateBp: 1, currency: "USD"
  }, owner, referralContext);
  ok("a referral whose percentage rounds to zero minor units is refused",
    zeroCommission.ok === false && zeroCommission.status === 400);
  const notDisclosed = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", basis: "fixed_fee",
    fixedMinor: 25000, currency: "EUR", disclosureRequired: true
  }, owner, referralContext);
  ok("an introduction that discloses a contact names its owner disclosure record",
    notDisclosed.ok === false && notDisclosed.status === 400);
  const heldDisclosure = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", basis: "fixed_fee",
    fixedMinor: 25000, currency: "EUR", disclosureId: "DSC-HELD",
    disclosureRequired: true
  }, owner, Object.assign({}, referralContext, {
    disclosures: [{ id: "DSC-HELD", held: true, review: null }]
  }));
  ok("a held disclosure cannot be used for an introduction",
    heldDisclosure.ok === false && heldDisclosure.status === 409);
  const fixed = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1",
    basis: "fixed_fee", fixedMinor: 25000, currency: "EUR"
  }, owner, referralContext);
  ok("a fixed referral fee is kept as its own integer amount",
    fixed.ok === true && fixed.referral.expectedMinor === 25000 &&
    fixed.referral.basis === "fixed_fee");
  const releasedReferral = await referrals.create({
    providerId: "PRV-LOG-1", customerPartyId: "BUY-1", opportunityId: "REQ-1",
    serviceId: "SVC-RELEASE", basis: "fixed_fee", fixedMinor: 12000, currency: "USD",
    disclosureId: "CNR-1", disclosureRequired: true
  }, owner, Object.assign({}, referralContext, {
    disclosures: referralContext.disclosures.concat([{
      id: "CNR-1", subjectId: "BUY-1", recipientId: "PRV-LOG-1", fields: ["email"],
      purpose: "explicit contact introduction", status: "released", at: 1
    }])
  }));
  ok("a logistics introduction accepts an explicit owner contact-release record as its disclosure",
    releasedReferral.ok === true && releasedReferral.referral.disclosureId === "CNR-1");
  const tooEarly = await referrals.receive({
    id: percent.referral.id, amountMinor: 5000, ref: "BANK-1", receiptId: "RCP-1"
  }, owner);
  ok("an introduction is not eligible money before the service is marked eligible",
    tooEarly.ok === false && tooEarly.status === 409);
  const eligible = await referrals.eligible({
    id: percent.referral.id, note: "shipment delivered"
  }, owner);
  const firstReceipt = await referrals.receive({
    id: percent.referral.id, amountMinor: 5000, ref: "BANK-1", receiptId: "RCP-1",
    day: "2026-12-27"
  }, owner);
  const secondReceipt = await referrals.receive({
    id: percent.referral.id, amountMinor: 10000, ref: "BANK-2", receiptId: "RCP-2",
    day: "2026-12-28"
  }, owner);
  const duplicateReceipt = await referrals.receive({
    id: percent.referral.id, amountMinor: 1000, ref: "BANK-1", receiptId: "RCP-1"
  }, owner);
  const overReceipt = await referrals.receive({
    id: percent.referral.id, amountMinor: 1000, ref: "BANK-3", receiptId: "RCP-3"
  }, owner);
  const cancelWithMoney = await referrals.cancel({
    id: percent.referral.id, reason: "try cancel"
  }, owner);
  ok("receipts are recorded only after eligibility, cannot exceed the agreed amount and are never duplicated",
    eligible.ok === true && firstReceipt.ok === true &&
    secondReceipt.ok === true && secondReceipt.referral.status === "received" &&
    secondReceipt.referral.receivedMinor === 15000 &&
    duplicateReceipt.status === 409 && duplicateReceipt.duplicate === true &&
    overReceipt.status === 400 && cancelWithMoney.status === 409,
    JSON.stringify([eligible.ok, secondReceipt.status, duplicateReceipt.status,
      overReceipt.status, cancelWithMoney.status]).slice(0, 220));
  const scopedCreate = await referrals.create({
    providerId: "PRV-LOG-1", basis: "fixed_fee", fixedMinor: 1000, currency: "USD"
  }, { id: "USR-SALES", role: "sales" }, referralContext);
  ok("only the owner or manager records a referral agreement",
    scopedCreate.status === 403);

  /* ---- 5. The central opportunity view ---- */
  const request = {
    id: "REQ-OPP-1", code: "CASE-1", product: "Pistachio kernels", category: "food",
    qty: 50, unit: "t", currency: "USD", path: "import", destCountry: "DE",
    status: "quotes", step: 5, buyer: "Buyer One", partyId: "BUY-OPP",
    suppliers: [{ id: "SUP-A", name: "Alpha Nuts Co", status: "accepted" },
      { id: "SUP-B", name: "Beta Foods Co", status: "invited" }],
    offers: [
      { id: "OFF-A1", requestId: "REQ-OPP-1", supplierId: "SUP-A", price: 120, currency: "USD",
        qty: 50, unit: "t", status: "received", no: "A1" },
      { id: "OFF-B1", requestId: "REQ-OPP-1", supplierId: "SUP-B", price: 118, currency: "USD",
        qty: 50, unit: "t", status: "received", no: "B1" }
    ]
  };
  const opportunityContext = {
    requests: [request],
    buyers: [{ id: "BUYER-ROW-1", company: "Buyer One" }],
    offers: [],
    parties: [
      { id: "BUY-OPP", kind: "buyer", company: "Buyer One", country: "DE",
        contact: { email: "secret-buyer@example.com" } },
      { id: "SUP-A", kind: "supplier", company: "Alpha Nuts Co", country: "IR",
        status: "verified", contact: { email: "alpha@example.com" } },
      { id: "SUP-B", kind: "supplier", company: "Beta Foods Co", country: "IR",
        status: "invited", contact: { email: "beta@example.com" } }
    ],
    products: [],
    deals: [
      { id: "DEAL-A", requestId: "REQ-OPP-1", supplierId: "SUP-A", offerId: "OFF-A1",
        stage: "open", value: 6000, commission: 600, currency: "USD" },
      { id: "DEAL-B", requestId: "REQ-OPP-1", supplierId: "SUP-B", offerId: "OFF-B1",
        stage: "open", value: 5900, commission: 590, currency: "USD" }
    ],
    collections: [
      { dealId: "DEAL-A", currency: "USD", due: 6000, events: [
        { kind: "collection", amount: 1000, tax: 0, passThrough: 0 }
      ] },
      { dealId: "DEAL-B", currency: "USD", due: 5900, events: [] }
    ],
    negotiations: [],
    services: [{ id: "SVC-1", requestId: "REQ-OPP-1", kind: "freight_sea", mode: "sea",
      title: "Sea freight", status: "approved", providerIds: ["PRV-LOG-1", "PRV-LOG-2"] }],
    shipments: [],
    providers: [
      { id: "PRV-LOG-1", name: "Gulf Logistics Co", country: "IR", kinds: ["forwarder"] },
      { id: "PRV-LOG-2", name: "Hormuz Lines", country: "IR", kinds: ["shipping_line"] }
    ],
    referrals: [
      referrals.view(percent.referral),
      { id: "REF-OTHER", opportunityId: "REQ-OTHER", providerId: "PRV-LOG-1",
        providerName: "Gulf Logistics Co", basis: "fixed_fee", expectedMinor: 1000,
        receivedMinor: 0, currency: "USD", status: "introduced" }
    ],
    disclosures: [{ id: "DSC-OPP", subjectKind: "request", subjectId: "REQ-OPP-1",
      fields: ["product"], recipient: "SUP-A", purpose: "introduction", held: false,
      level: "alias", stage: "quotes", at: 1 }]
  };
  const opp = opportunity.view({ caseId: "REQ-OPP-1" }, opportunityContext);
  ok("the central opportunity joins one case with two separate suppliers, their offers and ledgers",
    opp.ok === true && opp.opportunity.suppliers.length === 2 &&
    opp.opportunity.suppliers[0].offers.length === 1 &&
    opp.opportunity.suppliers[1].offers.length === 1 &&
    opp.opportunity.suppliers[0].deals.length === 1 &&
    opp.opportunity.suppliers[1].deals.length === 1 &&
    opp.opportunity.suppliers[0].deals[0].id === "DEAL-A" &&
    opp.opportunity.suppliers[1].deals[0].id === "DEAL-B" &&
    opp.opportunity.suppliers[0].collectedByCurrency.USD === 1000 &&
    opp.opportunity.suppliers[1].collectedByCurrency.USD === 0,
    JSON.stringify(opp.opportunity.suppliers).slice(0, 260));
  ok("a match or introduction is not a completed transaction, and receipts come only from the ledger",
    opp.opportunity.outcome === "negotiated" &&
    opp.opportunity.completedTransaction === false &&
    opp.opportunity.actualCommissionReceipt === true &&
    opp.opportunity.logistics.referrals.length === 1 &&
    opp.opportunity.logistics.referrals[0].id === percent.referral.id &&
    opp.opportunity.logistics.referrals[0].expectedMinor === 15000 &&
    opp.opportunity.logistics.services[0].providers.length === 2,
    JSON.stringify([opp.opportunity.outcome, opp.opportunity.logistics.referrals]).slice(0, 240));
  const oppText = JSON.stringify(opp);
  ok("the opportunity view carries no contact, bank or private message detail",
    oppText.indexOf("@example.com") === -1 && oppText.indexOf("contact") === -1 &&
    oppText.indexOf("buyerMessage") === -1 && oppText.indexOf("iban") === -1);
  const closedContext = Object.assign({}, opportunityContext, {
    deals: opportunityContext.deals.map(function (one) {
      return one.id === "DEAL-A" ? Object.assign({}, one, { stage: "closed", status: "closed" }) : one;
    })
  });
  const closed = opportunity.view({ caseId: "REQ-OPP-1" }, closedContext);
  ok("a closed deal makes the opportunity a completed transaction; an open one does not",
    closed.ok === true && closed.opportunity.outcome === "transaction" &&
    closed.opportunity.completedTransaction === true &&
    opp.opportunity.completedTransaction === false);
  const lostContext = Object.assign({}, opportunityContext, {
    requests: [Object.assign({}, request, { status: "closed",
      result: { outcome: "lost", note: "the buyer cancelled" } })],
    deals: [], collections: [], services: [], referrals: [], disclosures: []
  });
  const lost = opportunity.view({ caseId: "REQ-OPP-1" }, lostContext);
  ok("a case closed as lost or cancelled is not counted as a completed transaction",
    lost.ok === true && lost.opportunity.outcome === "lost" &&
    lost.opportunity.completedTransaction === false);
  const completedContext = Object.assign({}, lostContext, {
    requests: [Object.assign({}, request, { status: "closed",
      result: { outcome: "completed", note: "delivered" } })]
  });
  const completed = opportunity.view({ caseId: "REQ-OPP-1" }, completedContext);
  ok("a case closed with the completed result is a transaction without a closed deal",
    completed.ok === true && completed.opportunity.outcome === "transaction" &&
    completed.opportunity.completedTransaction === true);
  const bareRequest = Object.assign({}, request, { suppliers: [], offers: [] });
  const bareContext = Object.assign({}, opportunityContext, {
    requests: [bareRequest], deals: [], collections: [], services: [], referrals: []
  });
  const heldIntro = opportunity.view({ caseId: "REQ-OPP-1" }, Object.assign({}, bareContext, {
    disclosures: [{ id: "DSC-HELD", subjectKind: "request", subjectId: "REQ-OPP-1",
      fields: ["product"], recipient: "SUP-A", purpose: "introduction", held: true, at: 1 }]
  }));
  ok("a held disclosure is not counted as an introduction",
    heldIntro.ok === true && heldIntro.opportunity.outcome !== "introduced" &&
    heldIntro.opportunity.completedTransaction === false);
  const authorizedContext = Object.assign({}, bareContext, {
    disclosures: [],
    releases: [{ id: "CNR-OPP", subjectId: "SUP-A", subjectCompany: "Alpha Nuts Co",
      recipientId: "BUY-OPP", recipientCompany: "Buyer One", fields: ["email"],
      purpose: "explicit introduction", status: "released", at: 1 }]
  });
  const authorizedOpp = opportunity.view({ caseId: "REQ-OPP-1" }, authorizedContext);
  ok("the central opportunity shows the owner's explicit authorization and counts it as the introduction without values",
    authorizedOpp.ok === true &&
    authorizedOpp.opportunity.ownerAuthorizations.length === 1 &&
    authorizedOpp.opportunity.ownerAuthorizations[0].fields.join(",") === "email" &&
    authorizedOpp.opportunity.outcome === "introduced" &&
    JSON.stringify(authorizedOpp).indexOf("@example.com") === -1);

  const showcaseCards = showcase.project([{
    code: "IRX-SUP-ARCH", product: "Saffron sales@example.com", country: "IR",
    category: "Spices", moq: "1 kg", publicAlias: "Alias +98 912 000 0000",
    description: "Round 99 Brand Co saffron. Write to sales@brand.example.com.",
    private: { company: "Round 99 Brand Co" }, status: "approved"
  }]);
  const showcaseText = JSON.stringify(showcaseCards);
  ok("every public showcase word is redacted of email, phone, link and supplier brand",
    showcaseCards.length === 1 && showcaseText.indexOf("@example.com") === -1 &&
    showcaseText.indexOf("+98 912 000 0000") === -1 &&
    showcaseText.indexOf("Round 99 Brand Co") === -1 &&
    showcaseCards[0].product.indexOf("Saffron") === 0);
}

async function startServer(port) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: "",
    OWNER_PASSWORD: "arch-owner-pass-9", OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com", OWNER_NAME: "Architecture Owner",
    IRX_READ_KEY: "", IRX_API_KEY: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "",
    SMTP_URL: "", OWNER_ALLOW_NO_MFA: "1",
    IRX_MIGRATE: "", IRX_MIGRATE_COLUMNS: "", IRX_DEV_DB_FINGERPRINT: ""
  });
  const child = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")],
    { env: env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", function (c) { log += String(c); });
  child.stderr.on("data", function (c) { log += String(c); });
  let up = false;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; break; }
    } catch (err) { /* starting */ }
    await wait(200);
  }
  return { child: child, log: function () { return log; }, up: up };
}

function stopServer(server) {
  return new Promise(function (resolve) {
    if (!server || !server.child || server.child.exitCode !== null) { resolve(); return; }
    server.child.once("exit", function () { resolve(); });
    server.child.kill("SIGKILL");
    setTimeout(resolve, 2500);
  });
}

async function login(port, email, password) {
  const out = await ask(port, "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1" },
    body: JSON.stringify(email ? { email: email, password: password } : { password: password }) });
  return { status: out.status, body: out.body,
    cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

async function invite(port, ownerCookie, name, email, role, extra, address) {
  const invited = await ask(port, "/api/accounts", { method: "POST",
    headers: headers(ownerCookie),
    body: JSON.stringify(Object.assign({ action: "invite", name: name, email: email, role: role },
      extra || {})) });
  const token = String((invited.body && invited.body.token) || "");
  if (invited.status !== 200 || !token) return { invited: invited, cookie: "" };
  await ask(port, "/api/accounts/accept", { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": address || "198.51.100.10" },
    body: JSON.stringify({ token: token, password: "arch-user-pass-9" }) });
  const signed = await login(port, email, "arch-user-pass-9");
  return { invited: invited, signed: signed, cookie: signed.cookie,
    accountId: String((invited.body && invited.body.account && invited.body.account.id) || "") };
}

async function httpSuite() {
  const port = 8193;
  const server = await startServer(port);
  if (!server.up) {
    ok("the architecture HTTP server starts", false, server.log().slice(0, 400));
    return;
  }
  try {
    const ownerLogin = await login(port, "", "arch-owner-pass-9");
    const owner = ownerLogin.cookie;
    ok("the owner signs in for the architecture HTTP suite",
      ownerLogin.status === 200 && Boolean(owner));

    const supplierParty = await ask(port, "/api/parties", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Secret Supplier Co", country: "IR",
        contact: { name: "Secret Supplier Person", email: "supplier.secret@example.com",
          phone: "+98 912 555 9001" }, website: "https://supplier-secret.example" }) });
    const supplierId = String(supplierParty.body && supplierParty.body.party &&
      supplierParty.body.party.id || "");
    const buyerParty = await ask(port, "/api/parties", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "Recipient Buyer Co", country: "DE",
        contact: { name: "Recipient Buyer Person", email: "buyer.recipient@example.com",
          phone: "+49 40 555 9002" } }) });
    const buyerId = String(buyerParty.body && buyerParty.body.party &&
      buyerParty.body.party.id || "");
    ok("the test companies exist with private contact details",
      supplierParty.status === 200 && supplierId.indexOf("SUP-") === 0 &&
      buyerParty.status === 200 && buyerId.indexOf("BUY-") === 0,
      JSON.stringify([supplierParty.status, supplierId, buyerParty.status, buyerId]));

    const recipient = await invite(port, owner, "Recipient Sales", "recipient.sales@example.com",
      "sales", { partyId: buyerId }, "198.51.100.21");
    const outsider = await invite(port, owner, "Outsider Sales", "outsider.sales@example.com",
      "sales", {}, "198.51.100.22");
    const supplierAccount = await invite(port, owner, "Supplier Account", "supplier.account@example.com",
      "supplier", { partyId: supplierId }, "198.51.100.23");
    ok("the scoped accounts sign in: one linked to the recipient buyer, one unlinked, one supplier",
      Boolean(recipient.cookie) && Boolean(outsider.cookie) && Boolean(supplierAccount.cookie));

    /* ---- direct API: a scoped account cannot open an unrelated company's file ---- */
    const outsiderCompany = await ask(port, "/api/company?id=" + encodeURIComponent(supplierId),
      { headers: { cookie: outsider.cookie } });
    const recipientOtherCompany = await ask(port, "/api/company?id=" + encodeURIComponent(supplierId),
      { headers: { cookie: recipient.cookie } });
    const ownerCompany = await ask(port, "/api/company?id=" + encodeURIComponent(supplierId),
      { headers: { cookie: owner } });
    ok("a scoped account is refused an unrelated company 360 view and sees no identity or contact in it",
      outsiderCompany.status === 403 &&
      outsiderCompany.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderCompany.text.indexOf("supplier.secret@example.com") === -1 &&
      recipientOtherCompany.status === 403 &&
      recipientOtherCompany.text.indexOf("supplier.secret@example.com") === -1,
      JSON.stringify([outsiderCompany.status, recipientOtherCompany.status,
        outsiderCompany.text.slice(0, 160)]).slice(0, 260));
    ok("the owner reads the company 360 view with its private contact",
      ownerCompany.status === 200 &&
      ownerCompany.text.indexOf("supplier.secret@example.com") >= 0);
    const recipientOwnCompany = await ask(port, "/api/company?id=" + encodeURIComponent(buyerId),
      { headers: { cookie: recipient.cookie } });
    ok("a linked account reads its own company but the contact is still withheld from the ordinary view",
      recipientOwnCompany.status === 200 && recipientOwnCompany.body &&
      recipientOwnCompany.body.company && recipientOwnCompany.body.company.contact === null &&
      recipientOwnCompany.text.indexOf("buyer.recipient@example.com") === -1);
    const outsiderUnknownCompany = await ask(port, "/api/company?id=" + encodeURIComponent("SUP-NOT-THERE"),
      { headers: { cookie: outsider.cookie } });
    ok("a scoped account receives the same refusal for an unknown and an unrelated company id",
      outsiderUnknownCompany.status === outsiderCompany.status &&
      outsiderUnknownCompany.status === 403 &&
      outsiderUnknownCompany.body.permission === outsiderCompany.body.permission &&
      outsiderUnknownCompany.body.error === outsiderCompany.body.error &&
      outsiderUnknownCompany.text.indexOf("SUP-NOT-THERE") === -1);

    /* ---- acquisition register: scoped accounts see only their own leads ---- */
    const ownerLead = await ask(port, "/api/acquisition", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Owner Hidden Lead Co", country: "IR", source: "public directory",
        evidence: "the public directory entry" }) });
    const outsiderLead = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Outsider Own Lead Co", country: "TR", source: "public directory",
        evidence: "the public directory entry",
        contactPublic: { email: "lead.contact@example.com" } }) });
    const outsiderList = await ask(port, "/api/acquisition", { headers: { cookie: outsider.cookie } });
    ok("the acquisition list gives a scoped account only its own leads and hides public contact from it",
      ownerLead.status === 200 && outsiderLead.status === 200 &&
      outsiderList.status === 200 &&
      outsiderList.text.indexOf("Outsider Own Lead Co") >= 0 &&
      outsiderList.text.indexOf("Owner Hidden Lead Co") === -1 &&
      outsiderList.text.indexOf("lead.contact@example.com") === -1,
      JSON.stringify([ownerLead.status, outsiderLead.status, outsiderList.status,
        outsiderList.text.slice(0, 200)]).slice(0, 260));
    const ownerList = await ask(port, "/api/acquisition", { headers: { cookie: owner } });
    ok("the owner's acquisition list still sees both leads and the public contact",
      ownerList.status === 200 &&
      ownerList.text.indexOf("Owner Hidden Lead Co") >= 0 &&
      ownerList.text.indexOf("Outsider Own Lead Co") >= 0 &&
      ownerList.text.indexOf("lead.contact@example.com") >= 0);
    const outsiderStale = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "stale", days: 1 }) });
    ok("the stale registry reading is not a scoped account's way to list other leads",
      outsiderStale.status === 403 &&
      outsiderStale.text.indexOf("Owner Hidden Lead Co") === -1 &&
      outsiderStale.text.indexOf("Outsider Own Lead Co") === -1);

    /* ---- the duplicate check is not a registry probe for a scoped account ---- */
    const ownerCheckExisting = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "check", company: "Secret Supplier Co",
        country: "IR" }) });
    const ownerCheckNew = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "check", company: "No Such Registry Co",
        country: "ZZ" }) });
    ok("an authorized role receives the full duplicate check with the matched record",
      ownerCheckExisting.status === 200 &&
      ownerCheckExisting.body.detailed === true &&
      ownerCheckExisting.body.state === "definite" &&
      ownerCheckExisting.body.matched.some(function (one) {
        return one.id === supplierId && one.company === "Secret Supplier Co";
      }) &&
      ownerCheckNew.status === 200 && ownerCheckNew.body.detailed === true &&
      ownerCheckNew.body.state === "new" && ownerCheckNew.body.matched.length === 0,
      JSON.stringify([ownerCheckExisting.body, ownerCheckNew.body]).slice(0, 240));
    const outsiderCheckExisting = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "check", company: "Secret Supplier Co",
        country: "IR" }) });
    const outsiderCheckNew = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "check", company: "No Such Registry Co",
        country: "ZZ" }) });
    ok("a scoped account gets the same redacted check answer whether the company exists or not",
      outsiderCheckExisting.status === 200 && outsiderCheckNew.status === 200 &&
      outsiderCheckExisting.body.detailed === false &&
      outsiderCheckExisting.body.redacted === true &&
      JSON.stringify(outsiderCheckExisting.body) === JSON.stringify(outsiderCheckNew.body) &&
      outsiderCheckExisting.body.state === undefined &&
      outsiderCheckExisting.body.matched === undefined &&
      outsiderCheckExisting.body.reasons === undefined &&
      outsiderCheckExisting.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderCheckExisting.text.indexOf(supplierId) === -1 &&
      outsiderCheckExisting.text.indexOf("supplier.secret@example.com") === -1,
      JSON.stringify([outsiderCheckExisting.body, outsiderCheckNew.body]).slice(0, 240));
    const outsiderPartyCheck = await ask(port, "/api/parties", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "check", company: "Secret Supplier Co",
        country: "IR" }) });
    const ownerPartyCheck = await ask(port, "/api/parties", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "check", company: "Secret Supplier Co",
        country: "IR" }) });
    ok("the party check follows the same rule: full details for owner, redacted for sales",
      outsiderPartyCheck.status === 200 &&
      outsiderPartyCheck.body.detailed === false &&
      outsiderPartyCheck.body.redacted === true &&
      outsiderPartyCheck.body.state === undefined &&
      outsiderPartyCheck.body.matched === undefined &&
      outsiderPartyCheck.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderPartyCheck.text.indexOf(supplierId) === -1 &&
      ownerPartyCheck.status === 200 && ownerPartyCheck.body.detailed === true &&
      ownerPartyCheck.body.state === "definite" &&
      ownerPartyCheck.body.matched.some(function (one) { return one.id === supplierId; }),
      JSON.stringify([outsiderPartyCheck.body, ownerPartyCheck.body]).slice(0, 260));
    const outsiderDupDiscover = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Secret Supplier Co", country: "IR", source: "public directory",
        evidence: "the public directory entry" }) });
    ok("a scoped duplicate discovery refusal keeps no matched id, company, reason or state",
      outsiderDupDiscover.status === 409 &&
      outsiderDupDiscover.body.duplicate === true &&
      outsiderDupDiscover.body.redacted === true &&
      outsiderDupDiscover.body.state === undefined &&
      outsiderDupDiscover.body.matched === undefined &&
      outsiderDupDiscover.body.reasons === undefined &&
      outsiderDupDiscover.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderDupDiscover.text.indexOf(supplierId) === -1 &&
      outsiderDupDiscover.text.indexOf("supplier.secret@example.com") === -1,
      outsiderDupDiscover.text.slice(0, 240));
    const outsiderProbableDiscover = await ask(port, "/api/acquisition", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Secret Supplier Co", country: "TR", source: "public directory",
        evidence: "the public directory entry" }) });
    ok("a scoped probable discovery returns a review reference and no match details",
      outsiderProbableDiscover.status === 202 &&
      outsiderProbableDiscover.body.probable === true &&
      outsiderProbableDiscover.body.redacted === true &&
      outsiderProbableDiscover.body.review &&
      String(outsiderProbableDiscover.body.review.id || "").indexOf("REVIEW-") === 0 &&
      outsiderProbableDiscover.body.review.status === "pending" &&
      outsiderProbableDiscover.body.review.company === undefined &&
      outsiderProbableDiscover.body.review.matched === undefined &&
      outsiderProbableDiscover.body.review.reasons === undefined &&
      outsiderProbableDiscover.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderProbableDiscover.text.indexOf(supplierId) === -1,
      outsiderProbableDiscover.text.slice(0, 260));
    const outsiderDupParty = await ask(port, "/api/parties", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Secret Supplier Co", country: "IR" }) });
    ok("a scoped duplicate company refusal keeps no matched id, company, reason or state",
      outsiderDupParty.status === 409 && outsiderDupParty.body.duplicate === true &&
      outsiderDupParty.body.redacted === true &&
      outsiderDupParty.body.state === undefined &&
      outsiderDupParty.body.matched === undefined &&
      outsiderDupParty.body.reasons === undefined &&
      outsiderDupParty.text.indexOf(supplierId) === -1 &&
      outsiderDupParty.text.indexOf("supplier.secret@example.com") === -1,
      outsiderDupParty.text.slice(0, 240));
    const outsiderProbableParty = await ask(port, "/api/parties", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Secret Supplier Co", country: "TR" }) });
    ok("a scoped probable company registration returns no match details",
      outsiderProbableParty.status === 202 && outsiderProbableParty.body.probable === true &&
      outsiderProbableParty.body.redacted === true &&
      outsiderProbableParty.body.review &&
      outsiderProbableParty.body.review.status === "pending" &&
      outsiderProbableParty.body.review.matched === undefined &&
      outsiderProbableParty.body.review.reasons === undefined &&
      outsiderProbableParty.text.indexOf("Secret Supplier Co") === -1 &&
      outsiderProbableParty.text.indexOf(supplierId) === -1,
      outsiderProbableParty.text.slice(0, 240));

    /* ---- no automatic contact release on an invitation or communication ---- */
    const outreachBefore = await ask(port, "/api/outreach", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "prepare", partyId: supplierId,
        purpose: "cooperation", template: "initial", channel: "email" }) });
    const duplicateOutreach = await ask(port, "/api/outreach", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "prepare", partyId: supplierId,
        purpose: "cooperation", template: "initial", channel: "telegram" }) });
    const recipientReleasesBefore = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: recipient.cookie } });
    ok("a cooperation message is prepared once across channels and creates no contact release by itself",
      outreachBefore.status === 200 && duplicateOutreach.status === 409 &&
      duplicateOutreach.body && duplicateOutreach.body.duplicate === true &&
      recipientReleasesBefore.status === 200 &&
      (recipientReleasesBefore.body.contactReleases || []).length === 0,
      JSON.stringify([outreachBefore.status, duplicateOutreach.status,
        recipientReleasesBefore.body]).slice(0, 240));
    const buyerOutreach = await ask(port, "/api/outreach", { method: "POST",
      headers: headers(recipient.cookie),
      body: JSON.stringify({ action: "prepare", partyId: buyerId,
        purpose: "buyer cooperation check", template: "initial", channel: "email" }) });
    ok("a scoped sales account preparing outreach sees the partner name but not its contact address",
      buyerOutreach.status === 200 &&
      buyerOutreach.body.outreach.partner.email === undefined &&
      buyerOutreach.body.outreach.messages[0].to === undefined &&
      buyerOutreach.text.indexOf("buyer.recipient@example.com") === -1,
      buyerOutreach.text.slice(0, 240));
    const supplierOutreachList = await ask(port, "/api/outreach",
      { headers: { cookie: supplierAccount.cookie } });
    ok("the partner company account is refused the internal outreach register",
      supplierOutreachList.status === 403 &&
      supplierOutreachList.text.indexOf("buyer.recipient@example.com") === -1);
    const concurrentOutreach = await Promise.all([
      ask(port, "/api/outreach", { method: "POST", headers: headers(owner),
        body: JSON.stringify({ action: "prepare", partyId: supplierId,
          purpose: "concurrent cooperation", template: "initial", channel: "email" }) }),
      ask(port, "/api/outreach", { method: "POST", headers: headers(owner),
        body: JSON.stringify({ action: "prepare", partyId: supplierId,
          purpose: "concurrent cooperation", template: "initial", channel: "telegram" }) })
    ]);
    const concurrentStatuses = concurrentOutreach.map(function (one) { return one.status; }).sort();
    ok("two simultaneous preparations across channels make one outreach thread",
      concurrentStatuses[0] === 200 && concurrentStatuses[1] === 409 &&
      concurrentOutreach.some(function (one) {
        return one.body && one.body.duplicate === true;
      }),
      JSON.stringify(concurrentOutreach.map(function (one) {
        return [one.status, one.body && one.body.duplicate];
      })));

    /* ---- explicit scoped contact release ---- */
    const notOwnerRelease = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(outsider.cookie),
      body: JSON.stringify({ action: "contact-release", subjectId: supplierId,
        recipientId: buyerId, fields: ["email"], purpose: "try to release" }) });
    const release = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "contact-release", subjectId: supplierId,
        recipientId: buyerId, fields: ["email", "phone"], purpose: "introduce for the RFQ" }) });
    const releaseId = String(release.body && release.body.contactRelease &&
      release.body.contactRelease.id || "");
    ok("only the owner or manager makes an explicit scoped contact release, and it carries only the named fields",
      notOwnerRelease.status === 403 &&
      release.status === 200 && releaseId.indexOf("CNR-") === 0 &&
      release.body.released.email === "supplier.secret@example.com" &&
      release.body.released.phone === "+98 912 555 9001" &&
      release.body.released.name === undefined &&
      release.body.released.website === undefined,
      JSON.stringify([notOwnerRelease.status, release.status, release.body]).slice(0, 260));
    const recipientRead = await ask(port, "/api/disclosure?contactId=" + encodeURIComponent(releaseId),
      { headers: { cookie: recipient.cookie } });
    const outsiderRead = await ask(port, "/api/disclosure?contactId=" + encodeURIComponent(releaseId),
      { headers: { cookie: outsider.cookie } });
    const supplierRead = await ask(port, "/api/disclosure?contactId=" + encodeURIComponent(releaseId),
      { headers: { cookie: supplierAccount.cookie } });
    ok("the named recipient reads the released contact; another account and the subject read nothing",
      recipientRead.status === 200 &&
      recipientRead.body.released.email === "supplier.secret@example.com" &&
      recipientRead.body.released.phone === "+98 912 555 9001" &&
      outsiderRead.status === 403 &&
      outsiderRead.text.indexOf("supplier.secret@example.com") === -1 &&
      supplierRead.status === 403 &&
      supplierRead.text.indexOf("supplier.secret@example.com") === -1,
      JSON.stringify([recipientRead.status, outsiderRead.status, supplierRead.status]).slice(0, 220));
    const recipientList = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: recipient.cookie } });
    const outsiderListReleases = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: outsider.cookie } });
    ok("the contact-release list shows one release to its recipient and none to another account",
      recipientList.status === 200 && recipientList.body.contactReleases.length === 1 &&
      recipientList.body.contactReleases[0].id === releaseId &&
      outsiderListReleases.status === 200 &&
      outsiderListReleases.body.contactReleases.length === 0);
    const recipientSecond = await invite(port, owner, "Recipient Second",
      "recipient.second@example.com", "sales", { partyId: buyerId }, "198.51.100.24");
    const explicitRelease = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "contact-release", subjectId: supplierId,
        recipientId: buyerId, recipientAccountId: recipient.accountId,
        fields: ["email"], purpose: "release to one named account only" }) });
    const explicitReleaseId = String(explicitRelease.body && explicitRelease.body.contactRelease &&
      explicitRelease.body.contactRelease.id || "");
    const namedRead = await ask(port, "/api/disclosure?contactId=" +
      encodeURIComponent(explicitReleaseId), { headers: { cookie: recipient.cookie } });
    const otherRead = await ask(port, "/api/disclosure?contactId=" +
      encodeURIComponent(explicitReleaseId), { headers: { cookie: recipientSecond.cookie } });
    const otherList = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: recipientSecond.cookie } });
    ok("a contact release naming one account is read by that account only, not every account of the company",
      Boolean(recipientSecond.cookie) && explicitRelease.status === 200 &&
      explicitReleaseId.indexOf("CNR-") === 0 && namedRead.status === 200 &&
      namedRead.body.released.email === "supplier.secret@example.com" &&
      otherRead.status === 403 &&
      otherRead.text.indexOf("supplier.secret@example.com") === -1 &&
      otherList.status === 200 &&
      otherList.body.contactReleases.every(function (one) {
        return one.id !== explicitReleaseId;
      }),
      JSON.stringify([explicitRelease.status, namedRead.status, otherRead.status,
        otherList.body && otherList.body.contactReleases.length]).slice(0, 240));

    /* ---- canonical product registry and its public projection over HTTP ---- */
    const pDiscover = await ask(port, "/api/products", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "discover", product: "Architecture Saffron",
        category: "food", source: "public trade directory",
        sourceUrl: "https://directory.example/saffron",
        evidence: "the public directory lists saffron" }) });
    const pRegister = await ask(port, "/api/products", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "register", product: "Architecture Saffron",
        supplierName: "Private Supplier Co", email: "private.supplier@example.com",
        confirmed: true, moq: "5 kg", unit: "kg" }) });
    const publicProducts = await ask(port, "/api/public/products");
    ok("the HTTP product registry matches one canonical product and its public answer names no company or contact",
      pDiscover.status === 200 && pRegister.status === 200 &&
      publicProducts.status === 200 &&
      publicProducts.body.products.some(function (one) {
        return one.id === pRegister.body.product.id && one.suppliers === 1 &&
          one.confirmed === true &&
          one.supplierCountBasis === "confirmed supplier offerings in the IRX product registry";
      }) &&
      publicProducts.text.indexOf("Private Supplier Co") === -1 &&
      publicProducts.text.indexOf("private.supplier@example.com") === -1,
      JSON.stringify([pDiscover.status, pRegister.status, publicProducts.status,
        publicProducts.text.slice(0, 200)]).slice(0, 280));
    const supplierSelfConfirm = await ask(port, "/api/products", { method: "POST",
      headers: headers(supplierAccount.cookie),
      body: JSON.stringify({ action: "register", product: "Architecture Saffron",
        confirmed: true, partyId: buyerId, supplierName: "Forged Supplier Name",
        moq: "1 kg", unit: "kg" }) });
    ok("a supplier account registers only for its linked company and cannot confirm its own offering",
      supplierSelfConfirm.status === 200 &&
      supplierSelfConfirm.body.offering.partyId === supplierId &&
      supplierSelfConfirm.body.offering.supplierName === "Secret Supplier Co" &&
      supplierSelfConfirm.body.offering.confirmed === false &&
      supplierSelfConfirm.body.offering.state === "registered",
      JSON.stringify(supplierSelfConfirm.body).slice(0, 240));

    /* ---- public supplier file approval updates the product registry and labels the public count ---- */
    const pubFile = await ask(port, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Architecture Showcase Dates", country: "IR",
        category: "food", description: "Dates in boxes", company: "Showcase Secret Co",
        contact: "Showcase Person", email: "showcase.secret@example.com",
        phone: "+98 912 555 9003" }) });
    const queue = await ask(port, "/api/intake", { headers: { cookie: owner } });
    const fileRow = ((queue.body && queue.body.items) || []).filter(function (one) {
      return one.code === (pubFile.body && pubFile.body.code);
    })[0] || {};
    const approveFile = await ask(port, "/api/action", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "approved" }) });
    const pubShowcase = await ask(port, "/api/public/showcase");
    const pubProductsAfter = await ask(port, "/api/public/products?q=" +
      encodeURIComponent("Architecture Showcase Dates"));
    ok("approving a supplier file confirms its offering, labels the showcase count and keeps private fields out",
      pubFile.status === 200 && approveFile.status === 200 &&
      approveFile.body.productRegistry && approveFile.body.productRegistry.ok === true &&
      pubShowcase.status === 200 &&
      pubShowcase.text.indexOf("supplierCountBasis") >= 0 &&
      pubShowcase.text.indexOf("Showcase Secret Co") === -1 &&
      pubShowcase.text.indexOf("showcase.secret@example.com") === -1 &&
      pubProductsAfter.status === 200 &&
      pubProductsAfter.body.products.some(function (one) {
        return one.name === "Architecture Showcase Dates" && one.suppliers === 1 &&
          one.status === "supplier_confirmed";
      }) &&
      pubProductsAfter.text.indexOf("Showcase Secret Co") === -1,
      JSON.stringify([pubFile.status, approveFile.status, approveFile.body,
        pubShowcase.text.slice(0, 180)]).slice(0, 280));

    /* ---- private customer inquiries stay out of the public demand desk ---- */
    const privateCase = await ask(port, "/api/requests", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ product: "Hidden Private RFQ Item", qty: 7, path: "export",
        destCountry: "DE" }) });
    const privateCaseId = String(privateCase.body && (privateCase.body.id || privateCase.body.caseId) || "");
    const demandRead = await ask(port, "/api/demand-intel?product=" +
      encodeURIComponent("Hidden Private RFQ Item"), { headers: { cookie: owner } });
    const demandBySales = await ask(port, "/api/demand-intel", { headers: { cookie: outsider.cookie } });
    const demandListBySales = await ask(port, "/api/demand-intel", { method: "POST",
      headers: headers(outsider.cookie), body: JSON.stringify({ action: "list" }) });
    ok("the internal demand desk reads ranked public demand and no private RFQ is counted there",
      privateCase.status === 200 && demandRead.status === 200 &&
      demandRead.body.count === 0 &&
      demandBySales.status === 403 && demandListBySales.status === 403,
      JSON.stringify([privateCase.status, privateCaseId, demandRead.status,
        demandRead.body, demandListBySales.status]).slice(0, 240));

    /* ---- routes keep their role boundaries for referrals and opportunity ---- */
    const referralsBySales = await ask(port, "/api/referrals", { headers: { cookie: outsider.cookie } });
    const opportunityByOwner = await ask(port, "/api/opportunity?caseId=" +
      encodeURIComponent(privateCaseId), { headers: { cookie: owner } });
    const opportunityBySales = await ask(port, "/api/opportunity?caseId=" +
      encodeURIComponent(privateCaseId), { headers: { cookie: outsider.cookie } });
    ok("referrals and the central opportunity view stay with the money and company-wide rights",
      referralsBySales.status === 403 &&
      opportunityBySales.status === 403 &&
      opportunityByOwner.status === 200 &&
      opportunityByOwner.body.opportunity &&
      opportunityByOwner.body.opportunity.id === privateCaseId &&
      opportunityByOwner.text.indexOf("supplier.secret@example.com") === -1,
      JSON.stringify([referralsBySales.status, opportunityBySales.status,
        opportunityByOwner.status]).slice(0, 220));
    const dataStatusOwner = await ask(port, "/api/data-status",
      { headers: { cookie: owner } });
    const dataStatusSupplier = await ask(port, "/api/data-status",
      { headers: { cookie: supplierAccount.cookie } });
    ok("the data-bank status reports sample and registry counts with no contact or name",
      dataStatusOwner.status === 200 && dataStatusOwner.body.ok === true &&
      dataStatusOwner.body.documentLists && dataStatusOwner.body.documentLists.buyers &&
      dataStatusOwner.body.documentLists.buyers.sample === 9 &&
      dataStatusOwner.body.parties.total >= 2 &&
      dataStatusOwner.body.acquisition.sourceRegistry.total >= 4 &&
      dataStatusOwner.body.products.total >= 1 &&
      dataStatusOwner.text.indexOf("supplier.secret@example.com") === -1 &&
      dataStatusOwner.text.indexOf("Secret Supplier Co") === -1 &&
      dataStatusSupplier.status === 403,
      JSON.stringify([dataStatusOwner.status, dataStatusOwner.body.parties,
        dataStatusSupplier.status]).slice(0, 240));
    /* ---- the approved nine-step product → demand → supplier → opportunity flow ---- */
    const flowProductName = "Flow Step Saffron 9";
    const flowDay = "2026-12-28";
    const flowDiscover = await ask(port, "/api/products", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "discover", product: flowProductName, category: "food",
        unit: "kg", source: "public trade directory",
        sourceUrl: "https://directory.example/flow-step-saffron",
        evidence: "the public directory lists the flow product" }) });
    const flowProductId = String(flowDiscover.body && flowDiscover.body.product &&
      flowDiscover.body.product.id || "");
    ok("flow 1/9: a product discovery creates the initial canonical product record",
      flowDiscover.status === 200 && flowProductId.indexOf("PRD-") === 0 &&
      flowDiscover.body.product.origin.kind === "ai_discovered",
      flowDiscover.text.slice(0, 200));

    const flowDemand = await ask(port, "/api/demand-intel", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "add", title: "Flow public demand",
        product: flowProductName, category: "food", country: "DE", qty: "25", unit: "kg",
        path: "import", source: "public procurement portal",
        sourceUrl: "https://tender.example/flow-step", evidence: "published demand notice",
        sourceQuality: 5, publishedAt: flowDay }) });
    const flowDemandTwin = await ask(port, "/api/demand-intel", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "add", title: "Flow public demand",
        product: flowProductName, category: "food", country: "DE", qty: "25", unit: "kg",
        path: "import", source: "public procurement portal",
        sourceUrl: "https://tender.example/flow-step", evidence: "published demand notice",
        sourceQuality: 5, publishedAt: flowDay }) });
    const flowLead = await ask(port, "/api/acquisition", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Flow Supplier Co", country: "IR", product: flowProductName,
        source: "public trade directory", evidence: "the supplier directory entry",
        contactPublic: { email: "flow.supplier@example.com", name: "Flow Supplier Person" } }) });
    const flowLeadId = String(flowLead.body && flowLead.body.lead && flowLead.body.lead.id || "");
    ok("flow 2/9: the related public demand and supplier lead are recorded",
      flowDemand.status === 200 && flowDemandTwin.status === 409 &&
      flowDemandTwin.body && flowDemandTwin.body.duplicate === true &&
      flowLead.status === 200 &&
      flowLeadId.indexOf("LEAD-") === 0 &&
      flowLead.body.productRegistry && flowLead.body.productRegistry[0] &&
      flowLead.body.productRegistry[0].matched === true &&
      flowLead.body.productRegistry[0].productId === flowProductId,
      JSON.stringify([flowDemand.status, flowDemandTwin.status, flowLead.status,
        flowLead.body && flowLead.body.productRegistry]).slice(0, 240));

    const flowRankBefore = await ask(port, "/api/demand-intel?product=" +
      encodeURIComponent(flowProductName) + "&country=DE&path=import",
      { headers: { cookie: owner } });
    const flowRowBefore = ((flowRankBefore.body && flowRankBefore.body.rows) || [])[0] || {};
    ok("flow 3/9: the demand desk matches the demand to the canonical product and keeps the offering list ready",
      flowRankBefore.status === 200 && flowRowBefore.id &&
      (flowRowBefore.supply.products || []).some(function (one) {
        return one.productId === flowProductId;
      }) && Array.isArray(flowRowBefore.supply.offerings),
      JSON.stringify(flowRowBefore.supply || {}).slice(0, 240));

    const flowInvite = await ask(port, "/api/outreach", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "prepare", leadId: flowLeadId, purpose: "supplier cooperation",
        template: "supplier_invitation", channel: "email", product: flowProductName,
        registrationLink: "/irx-portal.html?invite=flow9" }) });
    const flowInviteId = String(flowInvite.body && flowInvite.body.outreach &&
      flowInvite.body.outreach.id || "");
    ok("flow 4/9: a dedicated bilingual invitation with a registration link is prepared for the supplier",
      flowInvite.status === 200 && flowInviteId.indexOf("OUTR-") === 0 &&
      flowInvite.body.outreach.messages[0].en.indexOf("/irx-portal.html?invite=flow9") >= 0 &&
      flowInvite.body.outreach.messages[0].fa.indexOf("/irx-portal.html?invite=flow9") >= 0 &&
      flowInvite.body.outreach.messages[0].en.indexOf(flowProductName) >= 0 &&
      flowInvite.body.outreach.partner.email === "flow.supplier@example.com",
      JSON.stringify(flowInvite.body).slice(0, 260));

    const flowPromote = await ask(port, "/api/acquisition", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "promote", id: flowLeadId }) });
    const flowSupplierId = String(flowPromote.body && flowPromote.body.party &&
      flowPromote.body.party.id || "");
    const flowSupplierAccount = await invite(port, owner, "Flow Supplier Account",
      "flow.supplier.account@example.com", "supplier", { partyId: flowSupplierId },
      "198.51.100.41");
    const flowSupplierRegister = await ask(port, "/api/products", { method: "POST",
      headers: headers(flowSupplierAccount.cookie),
      body: JSON.stringify({ action: "register", product: flowProductName,
        moq: "2 t", unit: "kg", specs: [["grade", "A"]],
        source: "supplier account registration" }) });
    const flowOffering = flowSupplierRegister.body && flowSupplierRegister.body.offering;
    ok("flow 5/6/9: the supplier registers through its linked account, claims the existing product and gets its own offering without a duplicate",
      flowPromote.status === 200 && flowSupplierId.indexOf("SUP-") === 0 &&
      Boolean(flowSupplierAccount.cookie) &&
      flowSupplierRegister.status === 200 &&
      flowSupplierRegister.body.product.id === flowProductId &&
      flowOffering.partyId === flowSupplierId &&
      flowOffering.confirmed === false && flowOffering.state === "registered" &&
      flowSupplierRegister.body.product.history.every(function (one) {
        return !one || one.action !== "product.offering";
      }),
      JSON.stringify([flowPromote.status, flowSupplierRegister.status, flowOffering]).slice(0, 260));
    const flowProductsWhileRegistered = await ask(port, "/api/products?q=" +
      encodeURIComponent(flowProductName), { headers: { cookie: owner } });
    ok("flow 6/9: one canonical product remains while the supplier offering is separate",
      flowProductsWhileRegistered.status === 200 &&
      flowProductsWhileRegistered.body.total === 1 &&
      flowProductsWhileRegistered.body.products[0].id === flowProductId &&
      flowProductsWhileRegistered.body.products[0].offerings.some(function (one) {
        return one.partyId === flowSupplierId && one.confirmed === false;
      }),
      JSON.stringify(flowProductsWhileRegistered.body).slice(0, 240));

    const flowVerify = await ask(port, "/api/parties", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "product", id: flowSupplierId,
        product: flowProductName, status: "verified" }) });
    const flowProductsVerified = await ask(port, "/api/products?q=" +
      encodeURIComponent(flowProductName), { headers: { cookie: owner } });
    const flowProductVerified = ((flowProductsVerified.body && flowProductsVerified.body.products) || [])[0] || {};
    const flowOfferingVerified = (flowProductVerified.offerings || []).filter(function (one) {
      return one.partyId === flowSupplierId;
    })[0] || {};
    ok("flow 7/9: the owner verifies the product and confirms the supplier offering with its own date",
      flowVerify.status === 200 && flowProductsVerified.status === 200 &&
      flowProductVerified.id === flowProductId && flowProductVerified.status === "confirmed" &&
      flowProductVerified.confirmedSuppliers === 1 &&
      flowOfferingVerified.confirmed === true &&
      flowOfferingVerified.state === "supplier_confirmed" &&
      Number(flowOfferingVerified.confirmedAt) > 0,
      JSON.stringify(flowProductVerified).slice(0, 260));
    const flowRankAfter = await ask(port, "/api/demand-intel?product=" +
      encodeURIComponent(flowProductName) + "&country=DE&path=import",
      { headers: { cookie: owner } });
    const flowRowAfter = ((flowRankAfter.body && flowRankAfter.body.rows) || [])[0] || {};
    ok("flow 3b: after registration and confirmation the demand desk matches the confirmed offering and supplier",
      flowRankAfter.status === 200 &&
      (flowRowAfter.supply.offerings || []).some(function (one) {
        return one.productId === flowProductId && one.partyId === flowSupplierId &&
          one.confirmed === true && one.state === "supplier_confirmed";
      }) &&
      (flowRowAfter.supply.suppliers || []).some(function (one) {
        return one.partyId === flowSupplierId;
      }),
      JSON.stringify(flowRowAfter.supply || {}).slice(0, 260));

    const flowOutreachReg = await ask(port, "/api/outreach", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "registration", id: flowInviteId,
        link: "/irx-portal.html?invite=flow9", registeredAt: flowDay,
        status: "registered" }) });
    const flowOutreachConfirmed = await ask(port, "/api/outreach", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "confirm", id: flowInviteId, confirmedAt: flowDay,
        productOrService: flowProductName, offeringId: flowOfferingVerified.id }) });
    ok("flow 7b: the invitation tracks the supplier registration and product confirmation",
      flowOutreachReg.status === 200 && flowOutreachConfirmed.status === 200 &&
      flowOutreachConfirmed.body.outreach.state === "confirmed" &&
      flowOutreachConfirmed.body.registration.status === "confirmed" &&
      flowOutreachConfirmed.body.registration.offeringId === flowOfferingVerified.id,
      JSON.stringify(flowOutreachConfirmed.body).slice(0, 220));

    const flowBuyer = await ask(port, "/api/parties", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Flow Buyer Co",
        country: "DE", contact: { name: "Flow Buyer Person", email: "flow.buyer@example.com",
          phone: "+49 30 555 9009" } }) });
    const flowBuyerId = String(flowBuyer.body && flowBuyer.body.party &&
      flowBuyer.body.party.id || "");
    const flowCase = await ask(port, "/api/requests", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ product: flowProductName, qty: 20, unit: "kg",
        path: "import", destCountry: "DE", partyId: flowBuyerId }) });
    const flowCaseId = String(flowCase.body && flowCase.body.id || "");
    const flowAddSupplier = await ask(port, "/api/requests", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "supplier-add", id: flowCaseId,
        supplierId: flowSupplierId }) });
    const flowAddOffer = await ask(port, "/api/requests", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "offer-add", id: flowCaseId,
        supplierId: flowSupplierId, price: 4200, currency: "USD" }) });
    const flowOpp = await ask(port, "/api/opportunity?caseId=" + encodeURIComponent(flowCaseId),
      { headers: { cookie: owner } });
    const flowSupplierRow = ((flowOpp.body && flowOpp.body.opportunity &&
      flowOpp.body.opportunity.suppliers) || []).filter(function (one) {
      return one.supplierId === flowSupplierId;
    })[0] || {};
    ok("flow 8/9: the case forms a central opportunity with the canonical product, supplier offer and no completed-transaction claim",
      flowBuyer.status === 200 && flowCase.status === 200 && flowAddSupplier.status === 200 &&
      flowAddOffer.status === 200 && flowOpp.status === 200 &&
      flowOpp.body.opportunity.product.canonicalId === flowProductId &&
      flowSupplierRow.offers.length === 1 &&
      flowSupplierRow.offers[0].price === 4200 &&
      flowOpp.body.opportunity.outcome === "negotiated" &&
      flowOpp.body.opportunity.completedTransaction === false &&
      flowOpp.text.indexOf("flow.buyer@example.com") === -1,
      JSON.stringify([flowCase.status, flowAddSupplier.status, flowAddOffer.status,
        flowOpp.body && flowOpp.body.opportunity]).slice(0, 280));

    const flowBuyerAccount = await invite(port, owner, "Flow Buyer Account",
      "flow.buyer.account@example.com", "sales", { partyId: flowBuyerId },
      "198.51.100.42");
    const flowSupplierReleasesBefore = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: flowSupplierAccount.cookie } });
    const flowBuyerReleasesBefore = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: flowBuyerAccount.cookie } });
    const flowReleasesOwnerBefore = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: owner } });
    const flowDisclosuresBefore = await ask(port, "/api/disclosure?subjectKind=request&subjectId=" +
      encodeURIComponent(flowCaseId), { headers: { cookie: owner } });
    const flowSupplierCompanyBefore = await ask(port, "/api/company?id=" +
      encodeURIComponent(flowBuyerId), { headers: { cookie: flowSupplierAccount.cookie } });
    ok("flow 9 setup: match, registration, verification and invitation created no contact or disclosure by themselves",
      flowBuyerAccount.signed && flowSupplierReleasesBefore.status === 200 &&
      flowSupplierReleasesBefore.body.contactReleases.length === 0 &&
      flowBuyerReleasesBefore.status === 200 &&
      flowBuyerReleasesBefore.body.contactReleases.length === 0 &&
      flowReleasesOwnerBefore.status === 200 &&
      flowReleasesOwnerBefore.body.contactReleases.filter(function (one) {
        return one.subjectId === flowBuyerId;
      }).length === 0 &&
      flowDisclosuresBefore.status === 200 &&
      flowDisclosuresBefore.body.disclosures.length === 0 &&
      flowSupplierCompanyBefore.status === 403 &&
      flowSupplierCompanyBefore.text.indexOf("Flow Buyer Co") === -1 &&
      flowSupplierCompanyBefore.text.indexOf("flow.buyer@example.com") === -1,
      JSON.stringify([flowSupplierReleasesBefore.body, flowBuyerReleasesBefore.body,
        flowDisclosuresBefore.body, flowSupplierCompanyBefore.status]).slice(0, 260));
    const flowRelease = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "contact-release", subjectId: flowBuyerId,
        recipientId: flowSupplierId, fields: ["email"],
        purpose: "owner authorization to introduce the buyer for the flow opportunity" }) });
    const flowReleaseId = String(flowRelease.body && flowRelease.body.contactRelease &&
      flowRelease.body.contactRelease.id || "");
    const flowSupplierRead = await ask(port, "/api/disclosure?contactId=" +
      encodeURIComponent(flowReleaseId), { headers: { cookie: flowSupplierAccount.cookie } });
    const flowBuyerRead = await ask(port, "/api/disclosure?contactId=" +
      encodeURIComponent(flowReleaseId), { headers: { cookie: flowBuyerAccount.cookie } });
    const flowSupplierListAfter = await ask(port, "/api/disclosure?contact=1",
      { headers: { cookie: flowSupplierAccount.cookie } });
    ok("flow 9/9: only explicit owner authorization releases the named field to the named recipient",
      flowRelease.status === 200 && flowReleaseId.indexOf("CNR-") === 0 &&
      flowRelease.body.released.email === "flow.buyer@example.com" &&
      flowRelease.body.released.phone === undefined &&
      flowSupplierRead.status === 200 &&
      flowSupplierRead.body.released.email === "flow.buyer@example.com" &&
      flowSupplierRead.body.released.phone === undefined &&
      flowBuyerRead.status === 403 &&
      flowBuyerRead.text.indexOf("flow.buyer@example.com") === -1 &&
      flowSupplierListAfter.body.contactReleases.length === 1 &&
      flowSupplierListAfter.body.contactReleases[0].id === flowReleaseId,
      JSON.stringify([flowRelease.status, flowRelease.body, flowSupplierRead.status,
        flowBuyerRead.status]).slice(0, 280));
    const flowDisclosureMark = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: flowCaseId,
        fields: ["product", "qty"], recipient: "Flow Supplier",
        purpose: "introduce the opportunity after the owner's authorization" }) });
    const flowDisclosureId = String(flowDisclosureMark.body && flowDisclosureMark.body.disclosure &&
      flowDisclosureMark.body.disclosure.id || "");
    const flowDisclosureRead = await ask(port, "/api/disclosure?id=" +
      encodeURIComponent(flowDisclosureId), { headers: { cookie: owner } });
    const flowAudit = await ask(port, "/api/audit?limit=200", { headers: { cookie: owner } });
    ok("flow 9 audit: the owner's request disclosure is allow-listed, recorded and on the audit trail with the contact release",
      flowDisclosureMark.status === 200 && flowDisclosureId.indexOf("DSC-") === 0 &&
      flowDisclosureRead.status === 200 &&
      flowDisclosureRead.body.released.product === flowProductName &&
      Number(flowDisclosureRead.body.released.qty) === 20 &&
      flowDisclosureRead.body.released.buyerMessage === undefined &&
      flowDisclosureRead.text.indexOf("flow.buyer@example.com") === -1 &&
      flowAudit.status === 200 &&
      (flowAudit.body.trail || []).some(function (one) { return one.action === "contact.release"; }) &&
      (flowAudit.body.trail || []).some(function (one) { return one.action === "disclosure.mark"; }),
      JSON.stringify([flowDisclosureMark.body, flowDisclosureRead.body,
        (flowAudit.body.trail || []).slice(0, 3)]).slice(0, 280));
  } finally {
    await stopServer(server);
  }
}

async function main() {
  await moduleSuite();
  await httpSuite();
  if (failures.length) {
    console.error("[irx] architecture-test FAILED: " + failures.length + " failed, " +
      passed + " passed");
    failures.forEach(function (one) { console.error("  - " + one); });
    process.exit(1);
  }
  console.log("[irx] architecture-test passed: " + passed + " checks");
}

main().catch(function (err) {
  console.error("[irx] architecture-test crashed: " + (err && err.stack || err));
  process.exit(1);
});
