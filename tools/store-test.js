/* The store's write rules, run in memory: a refused change leaves no trace, a
   valid change is kept and bumps the version, a repeat writes nothing, and the
   environment isolation holds: a live-looking DATABASE_URL is never opened by a
   preview or by a process whose IRX_ENV is missing or invalid. No test here opens
   a connection, so the build cannot reach a live database whatever the host holds. */
const assert = require("assert");

const LIVE = "postgresql://user:secret@ep-live-host.example/neondb?sslmode=require";
const DEV = "postgresql://user:secret@ep-dev-host.example/neondb?sslmode=require";

process.env.IRX_ENV = "preview";
delete process.env.DATABASE_URL_DEV;
process.env.DATABASE_URL = "";

const store = require("../server/store.js");

async function main() {
  const info = await store.init();
  assert.strictEqual(info.mode, "memory", "a sandbox without its own database stays in memory");

  const before = JSON.stringify(store.snapshot().data);

  /* 1. An action the rules refuse: the document must be exactly as it was. */
  const refused = await store.act({ type: "no-such-action", requestId: "T-REFUSED-1" });
  assert.strictEqual(refused.ok, false, "an unknown action is refused");
  assert.strictEqual(JSON.stringify(store.snapshot().data), before,
    "a refused action leaves no trace in the document");

  /* 2. A valid action is applied and kept. */
  const unit = store.snapshot().data.units[0];
  const beforeStatus = unit.status;
  const changed = await store.act({ type: "unit-toggle", id: unit.id, requestId: "T-OK-1" });
  assert.strictEqual(changed.ok, true, "a known action is accepted");
  const afterStatus = store.snapshot().data.units[0].status;
  assert.notStrictEqual(afterStatus, beforeStatus, "the accepted change is in the document");

  /* 3. The same request again writes nothing: the version does not move. */
  const versionAfterChange = store.snapshot().version;
  const again = await store.act({ type: "unit-toggle", id: unit.id, requestId: "T-OK-1" });
  assert.strictEqual(again.repeated, true, "a repeated request is recognised");
  assert.strictEqual(store.snapshot().version, versionAfterChange, "a repeat writes nothing");
  assert.strictEqual(store.snapshot().data.units[0].status, afterStatus,
    "a repeat does not change the document");

  /* 4. Concurrent changes to different rows are applied to the latest document,
     not to competing copies made from the same snapshot. */
  const concurrentUnits = store.snapshot().data.units.slice(0, 2);
  assert.strictEqual(concurrentUnits.length, 2, "the concurrency check has two units");
  const concurrentBefore = concurrentUnits.map(function (item) { return item.status; });
  const concurrentVersion = store.snapshot().version;
  const concurrentResults = await Promise.all(concurrentUnits.map(function (item, index) {
    return store.act({ type: "unit-toggle", id: item.id, requestId: "T-CONCURRENT-" + index });
  }));
  assert.ok(concurrentResults.every(function (result) { return result.ok; }),
    "both concurrent changes are accepted");
  const concurrentAfter = concurrentUnits.map(function (item) {
    return store.snapshot().data.units.filter(function (current) { return current.id === item.id; })[0].status;
  });
  assert.ok(concurrentAfter.every(function (status, index) { return status !== concurrentBefore[index]; }),
    "both concurrent changes remain in the document");
  assert.strictEqual(store.snapshot().version, concurrentVersion + 2,
    "both concurrent changes advance the version once");

  /* 5. The counters: no connection, and no write reached a database. */
  const snap = store.snapshot();
  assert.strictEqual(snap.pool, false, "no connection exists in memory mode");
  assert.strictEqual(snap.writes, 0, "no write reached a database");
  assert.ok(snap.saves >= 1, "the accepted change was kept");

  /* 5. Isolation with a live-looking string present. The environment decides the
     target, and nothing is opened: targetUrl is read, never connected. */
  process.env.DATABASE_URL = LIVE;
  delete process.env.DATABASE_URL_DEV;

  delete process.env.IRX_ENV;
  assert.strictEqual(store.environment().blocked, true, "no IRX_ENV is blocked");
  assert.strictEqual(store.targetUrl(), "", "a blocked process targets nothing, not even the live string");
  const blockedInit = await store.init();
  assert.strictEqual(blockedInit.mode, "blocked", "a blocked process opens nothing");
  assert.strictEqual(store.snapshot().pool, false, "a blocked process holds no pool");
  const blockedBefore = JSON.stringify(store.snapshot().data);
  const blockedWrite = await store.act({ type: "unit-toggle", id: unit.id, requestId: "T-BLOCKED-1" });
  assert.strictEqual(blockedWrite.ok, false, "a blocked process refuses a change");
  assert.strictEqual(blockedWrite.storage, true, "a blocked refusal is a storage refusal (503)");
  assert.strictEqual(JSON.stringify(store.snapshot().data), blockedBefore,
    "a refused change in a blocked process leaves the document unchanged");

  const blockedSend = await store.send({ fa: "must not persist", en: "must not persist" });
  assert.strictEqual(blockedSend.ok, false, "a blocked process refuses an outgoing message");
  const blockedIncoming = await store.incoming({ text: "must not persist" });
  assert.strictEqual(blockedIncoming.ok, false, "a blocked process refuses an incoming message");
  const blockedReset = await store.reset();
  assert.strictEqual(blockedReset.ok, false, "a blocked process refuses reset");
  assert.strictEqual(JSON.stringify(store.snapshot().data), blockedBefore,
    "blocked send, receive and reset leave the document unchanged");

  process.env.IRX_ENV = "preview";
  assert.strictEqual(store.targetUrl(), "", "a preview without DATABASE_URL_DEV targets nothing");
  assert.ok(store.targetUrl().indexOf("ep-live-host") === -1, "a preview never targets the live host");
  const previewInit = await store.init();
  assert.strictEqual(previewInit.mode, "memory", "a preview without its own database stays in memory");
  assert.strictEqual(store.snapshot().pool, false, "a preview without its own database holds no pool");

  /* ---- Stage A in memory: the central number of a case, the RFQ written with
     all its records in one change, a message with its outbox row and its audit
     line, a repeat that writes nothing, and a refused commit that leaves no
     message and no outbox row. No database is opened here: what is proven is the
     copy-on-write of this process and its memory audit trail, never a database
     transaction and never a restart. ---- */
  const stageOwner = { id: "USR-STAGE-A", role: "owner" };
  const madeBuyer = await store.act({ type: "buyer-create", company: "Stage A buyer",
    country: "Germany", person: stageOwner, requestId: "stage-a-buyer-1" });
  assert.strictEqual(madeBuyer.ok, true, "the owner makes a buyer for the Stage A case");
  const stageBuyer = store.snapshot().data.buyers.filter(function (one) {
    return one.id === madeBuyer.id;
  })[0];
  assert.ok(stageBuyer && stageBuyer.ownerId === "USR-STAGE-A",
    "the buyer made by the account is the account's own");

  const beforeCase = store.snapshot().version;
  const madeCase = await store.act({ type: "request-create", buyerId: madeBuyer.id,
    product: "Pistachio kernels", qty: 500, person: stageOwner, requestId: "stage-a-req-1" });
  assert.strictEqual(madeCase.ok, true, "the owner opens a case on its own buyer");
  assert.ok(String(madeCase.id).indexOf("REQ-") === 0, "the case number comes from the sequence");
  const madeCaseAgain = await store.act({ type: "request-create", buyerId: madeBuyer.id,
    product: "Pistachio kernels", qty: 500, person: stageOwner, requestId: "stage-a-req-1" });
  assert.strictEqual(madeCaseAgain.repeated, true, "the same request twice is one change");
  assert.strictEqual(store.snapshot().version, beforeCase + 1,
    "a repeated request writes nothing");

  /* Two cases opened at once get two numbers, never one: the queue holds the
     copies apart and the sequence moves once for each. */
  const raced = await Promise.all([
    store.act({ type: "request-create", buyerId: madeBuyer.id, product: "Saffron",
      qty: 20, person: stageOwner, requestId: "stage-a-race-1" }),
    store.act({ type: "request-create", buyerId: madeBuyer.id, product: "Dates",
      qty: 40, person: stageOwner, requestId: "stage-a-race-2" })
  ]);
  assert.strictEqual(raced[0].ok && raced[1].ok, true, "both concurrent cases are accepted");
  assert.notStrictEqual(raced[0].id, raced[1].id, "two concurrent cases get two numbers");
  const caseCodes = store.snapshot().data.requests.map(function (one) { return one.code; });
  assert.strictEqual(new Set(caseCodes).size, caseCodes.length,
    "no two cases share one number");

  /* The RFQ and the records it names are written together or not at all. */
  const beforeRfq = store.snapshot().data;
  const rfqCounts = { rfqs: beforeRfq.rfqs.length, buyers: beforeRfq.buyers.length,
    requests: beforeRfq.requests.length, tasks: beforeRfq.tasks.length,
    alerts: beforeRfq.alerts.length, version: store.snapshot().version };
  const rfqBad = await store.act({ type: "rfq-create", product: "Walnuts", qty: 100,
    company: "Stage A buyer", country: "Germany", person: stageOwner,
    requestId: "stage-a-rfq-bad" });
  assert.strictEqual(rfqBad.ok, false, "an RFQ without its email is refused");
  const afterBad = store.snapshot().data;
  assert.strictEqual(afterBad.rfqs.length, rfqCounts.rfqs, "a refused RFQ adds no RFQ");
  assert.strictEqual(afterBad.buyers.length, rfqCounts.buyers, "a refused RFQ adds no buyer");
  assert.strictEqual(afterBad.requests.length, rfqCounts.requests, "a refused RFQ adds no case");
  assert.strictEqual(afterBad.tasks.length, rfqCounts.tasks, "a refused RFQ adds no task");
  assert.strictEqual(afterBad.alerts.length, rfqCounts.alerts, "a refused RFQ adds no alert");
  assert.strictEqual(store.snapshot().version, rfqCounts.version,
    "a refused RFQ moves no version");

  const rfqMade = await store.act({ type: "rfq-create", product: "Walnuts", qty: 100,
    company: "Stage A buyer", country: "Germany", email: "stage.a@example.com",
    path: "export", person: stageOwner, requestId: "stage-a-rfq-1" });
  assert.strictEqual(rfqMade.ok, true, "a valid RFQ is accepted");
  const rfqAnswer = rfqMade.answer || {};
  const rfqState = store.snapshot().data;
  assert.strictEqual(rfqState.rfqs.length, rfqCounts.rfqs + 1, "one RFQ is added");
  assert.strictEqual(rfqState.buyers.length, rfqCounts.buyers + 1, "one buyer is added");
  assert.strictEqual(rfqState.requests.length, rfqCounts.requests + 1, "one case is added");
  assert.strictEqual(rfqState.tasks.length, rfqCounts.tasks + 1, "one task is added");
  assert.strictEqual(rfqState.alerts.length, rfqCounts.alerts + 1, "one alert is added");
  assert.ok(rfqState.requests.some(function (one) { return one.id === rfqAnswer.caseId; }),
    "the case is in the document under the id the answer names");
  assert.strictEqual(rfqAnswer.audit && rfqAnswer.audit[0].action, "rfq.create",
    "the RFQ change asks for its audit line in the same change");
  const rfqAgain = await store.act({ type: "rfq-create", product: "Walnuts", qty: 100,
    company: "Stage A buyer", country: "Germany", email: "stage.a@example.com",
    path: "export", person: stageOwner, requestId: "stage-a-rfq-2" });
  assert.strictEqual(rfqAgain.ok, true, "the same RFQ again is answered");
  assert.strictEqual(rfqAgain.answer && rfqAgain.answer.repeated, true,
    "the same RFQ again is a repeat");
  assert.strictEqual(store.snapshot().data.rfqs.length, rfqCounts.rfqs + 1,
    "the same RFQ again adds no RFQ");

  /* The message, its outbox row and its audit line are one change; nothing is
     delivered here - the row waits, queued, for a channel that is not set. */
  const beforeMsg = store.snapshot().data;
  const msgCounts = { messages: (beforeMsg.messages || []).length,
    outbox: (beforeMsg.outbox || []).length };
  const msgMade = await store.act({ type: "message-create", fa: "سلام", en: "hello",
    buyer: "Stage A buyer", to: "12345", channel: "internal", person: stageOwner,
    requestId: "stage-a-msg-1" });
  assert.strictEqual(msgMade.ok, true, "a message of the command center is accepted");
  const msgAnswer = msgMade.answer || {};
  assert.strictEqual(msgAnswer.queued, true, "its outbox row is queued");
  assert.ok(String(msgAnswer.outbox || "").indexOf("OUT-") === 0,
    "the answer names the outbox row it made");
  const afterMsg = store.snapshot().data;
  assert.strictEqual(afterMsg.messages.length, msgCounts.messages + 1, "one message is added");
  assert.strictEqual(afterMsg.outbox.length, msgCounts.outbox + 1, "one outbox row is added");
  const msgRow = afterMsg.outbox[0] || {};
  assert.strictEqual(msgRow.messageId, msgMade.id, "the row names its message");
  assert.strictEqual(msgRow.status, "queued", "the row waits for its channel");
  assert.strictEqual(msgRow.attempts, 0, "nothing was attempted");
  assert.strictEqual(msgRow.idempotencyKey, "REQ:stage-a-msg-1",
    "the row's key is the request's own");
  const auditNow = await store.auditTrail(50);
  assert.ok(auditNow.ok && auditNow.trail.some(function (one) {
    return one.action === "message.create" && one.recordId === msgMade.id;
  }), "the message and its audit line are in the same trail");

  const msgAgain = await store.act({ type: "message-create", fa: "سلام", en: "hello",
    buyer: "Stage A buyer", to: "12345", channel: "internal", person: stageOwner,
    requestId: "stage-a-msg-1" });
  assert.strictEqual(msgAgain.repeated, true, "the same message request is a repeat");
  assert.strictEqual(msgAgain.id, msgMade.id, "the repeat answers with the first message");
  assert.strictEqual(store.snapshot().data.messages.length, msgCounts.messages + 1,
    "the repeat adds no message");
  assert.strictEqual(store.snapshot().data.outbox.length, msgCounts.outbox + 1,
    "the repeat adds no outbox row");

  /* The page's own route: one send is one message and one row, and the same
     request twice is the first answer. */
  const sent = await store.send({ fa: "سلام", en: "hello from the build",
    chat: "12345", channel: "internal", requestId: "stage-a-send-1", person: stageOwner });
  assert.strictEqual(sent.ok, true, "the page's message is accepted");
  assert.strictEqual(sent.queued, true, "the page's message is queued");
  const sentAgain = await store.send({ fa: "سلام", en: "hello from the build",
    chat: "12345", channel: "internal", requestId: "stage-a-send-1", person: stageOwner });
  assert.strictEqual(sentAgain.repeated, true, "the page's repeat is a repeat");
  assert.strictEqual(sentAgain.id, sent.id, "the page's repeat is the same message");
  assert.strictEqual(store.snapshot().data.messages.length, msgCounts.messages + 2,
    "the page's send adds one message and its repeat none");
  assert.strictEqual(store.snapshot().data.outbox.length, msgCounts.outbox + 2,
    "the page's send adds one outbox row and its repeat none");

  /* A commit that is refused leaves neither the message nor its outbox row: the
     copy is put back when the commit does not accept it. This is the memory
     rollback of this process, not a database transaction. */
  const beforeBlocked = JSON.stringify(store.snapshot().data);
  process.env.IRX_ENV = "dev";
  const blockedMessage = await store.act({ type: "message-create", fa: "پیام",
    en: "blocked", to: "999", channel: "internal", person: stageOwner,
    requestId: "stage-a-msg-blocked" });
  process.env.IRX_ENV = "preview";
  assert.strictEqual(blockedMessage.ok, false, "a refused commit answers as a refusal");
  assert.strictEqual(JSON.stringify(store.snapshot().data), beforeBlocked,
    "a refused commit leaves no message and no outbox row");

  /* ---- Stage B in memory: a supplier file read and answered by its linked
     account, a buyer's own edit of its case, the service-provider registry, the
     duplicate check across the entities and the company 360 view. No database is
     opened: what is proven is the copy-on-write of this process, never a
     database transaction and never a restart. ---- */
  const userB = { id: "USR-STAGE-B", role: "sales" };
  const userC = { id: "USR-STAGE-C", role: "sales" };
  const ownerB = { id: "USR-STAGE-B-OWNER", role: "owner" };
  const buyerForB = await store.act({ type: "buyer-create", company: "Stage B buyer",
    country: "Germany", person: userB, requestId: "stage-b-buyer-1" });
  assert.strictEqual(buyerForB.ok, true, "account B makes its buyer");
  const caseForB = await store.requestOpen({ buyerId: buyerForB.id, product: "Pistachio kernels",
    qty: "20 tons", path: "export", who: userB, by: "Stage B account",
    requestId: "stage-b-case-1" });
  assert.strictEqual(caseForB.ok, true, "account B opens its case");
  const editedB = await store.requestEdit({ id: caseForB.id, qty: "25 tons",
    who: userB, requestId: "stage-b-edit-1" });
  assert.strictEqual(editedB.ok, true, "account B edits its own case before validated");
  assert.ok(editedB.changed.indexOf("qty") >= 0 &&
    editedB.history.note.indexOf("20 tons") >= 0 &&
    editedB.history.note.indexOf("25 tons") >= 0,
    "the edit keeps both values in the case history");
  const editedOther = await store.requestEdit({ id: caseForB.id, qty: "99 tons", who: userC });
  assert.strictEqual(editedOther.ok, false, "another account does not edit account B's case");
  assert.strictEqual(editedOther.status, 403, "the refusal names the ownership permission");
  assert.strictEqual(store.snapshot().data.requests.filter(function (one) {
    return one.id === caseForB.id;
  })[0].qty, "25 tons", "a refused edit changes nothing");

  const fileB = await store.registerSupplier({ product: "Pistachio kernels", country: "IR",
    category: "Nuts", description: "Stage B supplier file", company: "Rafsanjan Stage B",
    contact: "Ali", email: "stage.b.file@example.com", levels: ["CIF"] });
  assert.strictEqual(fileB.ok, true, "a supplier file is registered");
  const fileRow = store.snapshot().data.intake.filter(function (one) {
    return one.code === fileB.code;
  })[0];
  assert.ok(fileRow && fileRow.levels.join(",") === "CIF", "the file keeps its declared level");
  const invitedB = await store.accountInvite({ name: "Supplier B", email: "stage.b@example.com",
    role: "supplier", intakeId: fileRow.id });
  assert.strictEqual(invitedB.ok, true, "an account is invited for a supplier file that exists");
  assert.strictEqual((await store.accountInvite({ name: "Ghost", email: "ghost.b@example.com",
    role: "supplier", intakeId: "SUP-INT-NOT-THERE" })).status, 404,
    "an unknown supplier file link is refused before an account is made");
  await store.accountAccept({ token: invitedB.token, password: "stage-b-pass-9" });
  const signedB = await store.accountSignin({ email: "stage.b@example.com",
    password: "stage-b-pass-9" });
  assert.strictEqual(signedB.ok, true, "the supplier account signs in");
  assert.strictEqual(signedB.account.intakeId, fileRow.id, "the account view carries its file");
  const whoB = { id: signedB.account.id, role: "supplier", intakeId: fileRow.id };
  const readFile = await store.supplierFile({ who: whoB });
  assert.strictEqual(readFile.ok, true, "the supplier reads its own file");
  assert.strictEqual(readFile.file.status, "submitted", "the file says its status");
  assert.strictEqual((await store.supplierFile({ who: { id: userC.id, role: "sales" } })).status, 403,
    "an account with no linked file reads none");
  await store.act({ type: "intake-move", id: fileRow.id, status: "needs_info" });
  const answeredFile = await store.supplierFileAnswer({ answer: "The certificate is attached",
    who: whoB });
  assert.strictEqual(answeredFile.ok, true, "the supplier answers the request for information");
  assert.strictEqual(answeredFile.file.status, "under_review", "the file leaves needs_info");
  assert.strictEqual(store.snapshot().data.intake.filter(function (one) {
    return one.id === fileRow.id;
  })[0].answers.length, 1, "the answer is kept in the file");

  const providerB = await store.providerCreate({ name: "Stage B Forwarding", country: "IR",
    kinds: ["freight_sea"], licence: { number: "LIC-B-1", validUntil: "2027-01-01" },
    contact: { email: "stage.b.forwarder@example.com" }, who: ownerB });
  assert.strictEqual(providerB.ok, true, "a service provider is registered");
  assert.strictEqual((await store.providerCreate({ name: "Stage B Forwarding", country: "IR",
    kinds: ["freight_sea"], licence: { number: "LIC-B-2", validUntil: "2027-01-01" },
    who: ownerB })).duplicate, true, "the same provider is a duplicate");
  const listedProviders = await store.providerList({ who: userB });
  assert.strictEqual(listedProviders.ok, true, "a sales account reads the provider registry");
  assert.ok(listedProviders.providers.every(function (one) { return one.contact === null; }),
    "the provider contact is withheld from a sales account");
  const serviceB = await store.serviceCreate({ kind: "freight_sea", title: "Stage B sea freight",
    destination: "Hamburg", currency: "USD", providers: [providerB.provider.id],
    requestId: "REQ-RFQ-000001", person: ownerB });
  assert.strictEqual(serviceB.ok, true, "a service request names the provider by its id");
  assert.ok(serviceB.request.providerIds.indexOf(providerB.provider.id) >= 0,
    "the request keeps the provider id it names");

  const partyB = await store.partyCreate({ action: "create", kind: "buyer",
    company: "Stage B 360 Co", country: "DE", who: ownerB });
  assert.strictEqual(partyB.ok, true, "the company of the 360 view is registered");
  const partyBuyer = await store.act({ type: "buyer-create", company: "Stage B 360 Co",
    country: "Germany", requestId: "stage-b-360-buyer" });
  const partyCase = await store.requestOpen({ buyerId: partyBuyer.id, product: "Saffron",
    qty: 10, path: "domestic", who: userB, by: "Stage B account",
    requestId: "stage-b-360-case" });
  const viewOwner = await store.companyView({ id: partyB.party.id, who: ownerB });
  assert.strictEqual(viewOwner.ok, true, "the owner reads the company 360 view");
  assert.ok(viewOwner.requests.some(function (one) { return one.id === partyCase.id; }),
    "the company's case is in the owner's 360 view");
  const viewScoped = await store.companyView({ id: partyB.party.id, who: userC });
  assert.strictEqual(viewScoped.status, 403,
    "a scoped account with no relationship is refused the company 360 view");
  assert.strictEqual(String(JSON.stringify(viewScoped)).indexOf("Stage B 360 Co"), -1,
    "the refused 360 view carries no company identity");
  const groupsB = await store.dedupeList({ who: ownerB });
  assert.strictEqual(groupsB.ok, true, "the duplicate check is read");
  assert.ok(groupsB.groups.some(function (one) {
    return one.ids.indexOf(partyB.party.id) >= 0 && one.ids.indexOf(partyBuyer.id) >= 0;
  }), "the company and its buyer row are reported as one");

  /* ---- round 41: the structured payment terms, the sanction hold, the
     review of a held text, the disclosure projection and the periodic
     summary, all through the store in memory ---- */
  const payWho = { id: "owner", role: "owner" };
  const paySales = { id: "USR-PAY-S", role: "sales" };
  const paidCase = await store.requestOpen({ product: "Pistachio kernels", qty: 12,
    unit: "t", path: "export", payment: { method: "cheque", dueDate: "2026-06-01",
      chequeNo: "CH-445566", bank: "Bank Melli" }, who: paySales, buyer: "Pay Buyer" });
  assert.strictEqual(paidCase.ok, true, "a case with a structured cheque payment opens");
  assert.strictEqual(paidCase.request.payment.chequeNo, "CH-445566",
    "the cheque number is kept on the case");
  assert.ok(paidCase.request.paymentTerms.indexOf("CH-445566") >= 0,
    "the one short line of the structured payment becomes the free text");
  const payBad = await store.requestOpen({ product: "Saffron", qty: 2, unit: "kg",
    path: "export", payment: { method: "cheque", chequeNo: "CH-1" }, who: paySales,
    buyer: "Pay Buyer" });
  assert.strictEqual(payBad.ok, false, "a cheque without its bank or date is refused");
  const caseSupplied = await store.act({ type: "request-supplier-add", id: paidCase.id,
    supplierId: "SUP-1", person: payWho });
  assert.strictEqual(caseSupplied.ok, true, "the supplier is added to the case");
  const paidOffer = await store.act({ type: "request-offer-add", id: paidCase.id,
    supplierId: "SUP-1", price: 1200, currency: "USD",
    payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-07-01" },
    person: payWho });
  assert.strictEqual(paidOffer.ok, true, "an offer with a structured letter of credit is recorded");
  assert.strictEqual(paidOffer.answer.offer.payment.bank, "Bank Saderat",
    "the structured payment is kept on the offer");
  const offeredCase = (store.snapshot().data.requests || []).filter(function (one) {
    return one.id === paidCase.id;
  })[0] || {};
  assert.strictEqual(offeredCase.offers.length, 1, "the offer is in the case");
  assert.strictEqual(offeredCase.offers[0].payment.method, "lc",
    "the case's offer keeps its structured payment");
  const paidEdit = await store.requestEdit({ id: paidCase.id,
    payment: { method: "instalment", dueDate: "2026-08-01", count: 3 },
    who: payWho });
  assert.strictEqual(paidEdit.ok, true, "the buyer's structured payment is edited before validation");
  assert.strictEqual(paidEdit.after.payment.count, 3, "the instalments are kept");
  const paidEditBad = await store.requestEdit({ id: paidCase.id,
    payment: { method: "instalment", count: 3 }, who: payWho });
  assert.strictEqual(paidEditBad.ok, false, "an instalment without its first date is refused");

  /* the sanction hold on every path that writes a company or a case */
  const holdParty = await store.partyCreate({ kind: "supplier",
    company: "Store Hold Company", country: "IR", who: payWho });
  assert.strictEqual(holdParty.ok, true, "the company for the hold is registered");
  const holdEntry = await store.sanctionAdd({ name: "Store Hold Company",
    list: "Store test list", country: "IR", who: payWho });
  assert.strictEqual(holdEntry.ok, true, "the entry is in the register");
  const holdScreen = await store.sanctionScreen({ name: "Store Hold Company",
    subjectKind: "party", subjectId: holdParty.party.id, country: "IR", who: payWho });
  assert.strictEqual(holdScreen.hit, true, "the company matches the register");
  const heldCase = await store.requestOpen({ product: "Dates", qty: 3, unit: "t",
    path: "export", partyId: holdParty.party.id, who: paySales, buyer: "Hold Buyer" });
  assert.strictEqual(heldCase.sanctionHold, true, "the case opened for a held company carries the hold");
  assert.strictEqual(heldCase.request.sanctionHold, true, "the hold is written on the case itself");
  const heldLink = await store.partyLink({ id: holdParty.party.id,
    account: "USR-STORE-HOLD-LINK", who: payWho });
  assert.strictEqual(heldLink.party.sanctionHold, true, "a link carries the hold on the company");
  const heldSearch = await store.partyList({ who: payWho });
  assert.strictEqual(heldSearch.ok, true, "the company list is read");
  await store.sanctionClear({ kind: "party", subjectId: holdParty.party.id,
    reason: "not the listed company", who: payWho });
  const freeCase = await store.requestOpen({ product: "Dates", qty: 4, unit: "t",
    path: "export", partyId: holdParty.party.id, who: paySales, buyer: "Hold Buyer" });
  assert.strictEqual(freeCase.sanctionHold, false, "a cleared flag no longer holds a new case");
  assert.strictEqual(freeCase.request.sanctionHold, undefined,
    "a cleared flag writes no hold on a new case");

  /* the negotiation and contract rooms: a held text, reviewed once */
  const roomCase = await store.requestOpen({ product: "Saffron", qty: 5, unit: "kg",
    path: "export", who: paySales, buyer: "Room Buyer" });
  assert.strictEqual(roomCase.ok, true, "the case for the rooms is opened");
  await store.act({ type: "request-supplier-add", id: roomCase.id, supplierId: "SUP-2",
    person: payWho });
  const roomNeg = await store.negotiationOpen({ requestId: roomCase.id,
    supplierId: "SUP-2", who: payWho });
  assert.strictEqual(roomNeg.ok, true, "the negotiation thread is opened");
  const roomNegId = roomNeg.negotiation.id;
  const roomPost = await store.negotiationPost({ id: roomNegId, side: "buyer",
    account: "@room", channel: "telegram", text: "write me at room@example.com",
    requestId: "store-room-1", who: payWho });
  assert.strictEqual(roomPost.held, true, "the negotiation message with an email is held");
  const roomNegReview = await store.negotiationReview({ id: roomNegId,
    eventId: roomPost.event.id, decision: "release", who: payWho });
  assert.strictEqual(roomNegReview.ok, true, "the held negotiation message is released");
  assert.strictEqual(roomNegReview.event.held, false, "the released message is no longer held");
  const roomCtr = await store.contractCreate({ requestId: roomCase.id, supplierId: "SUP-2",
    kind: "contract", title: "Store held contract", amount: 500, currency: "USD",
    terms: ["FOB Bandar Abbas"], text: "call +98 912 111 2233", who: payWho });
  assert.strictEqual(roomCtr.ok, true, "the contract draft is made");
  assert.strictEqual(roomCtr.contract.held, true, "the contract text with a phone is held");
  const roomFinal = await store.contractFinalize({ id: roomCtr.contract.id, who: payWho });
  const roomSha = roomFinal.contract.sha256;
  const roomCtrReview = await store.contractReview({ id: roomCtr.contract.id,
    decision: "release", who: payWho });
  assert.strictEqual(roomCtrReview.ok, true, "the held contract is released");
  assert.strictEqual(roomCtrReview.contract.held, false, "the released contract is no longer held");
  assert.strictEqual(roomCtrReview.contract.sha256, roomSha,
    "releasing the hold does not move the frozen digest");
  const roomCtrAgain = await store.contractReview({ id: roomCtr.contract.id,
    decision: "release", who: payWho });
  assert.strictEqual(roomCtrAgain.conflict, true, "a reviewed contract takes no second review");

  /* ---- round 65: role and stage access control (row 183) through the store ----
     The stage table is asked before the module: a draft invoice takes no
     payment (400) and names its stage; a role that may not act at that stage
     is refused (403) with its permission; a draft contract is not accepted;
     and each refusal is written in the audit trail with its stage. ---- */
  const stageFinance = { id: "USR-STAGE-FIN", role: "finance" };
  const stageComp = { id: "USR-STAGE-COMP", role: "compliance" };
  /* The stage invoice is kept in EUR, not USD: the day's USD finance summary
     asserted further down names the one commission invoice it already knows. */
  const stagedInv = await store.invoiceCreate({ dealId: "DEAL-000005", currency: "EUR",
    amount: 900, dueDate: "2027-02-01", who: stageOwner });
  assert.strictEqual(stagedInv.ok, true, "an invoice is drafted for the stage gate");
  const stagePayDraft = await store.invoicePay({ id: stagedInv.invoice.id, paymentId: "STG-1",
    amount: 100, ref: "STG-R1", eventId: "STG-E1", who: stageFinance });
  assert.strictEqual(stagePayDraft.status, 400,
    "a draft invoice takes no payment through the stage gate");
  assert.strictEqual(stagePayDraft.stage, "draft", "the refusal names the stage it is in");
  assert.strictEqual(stagePayDraft.stageRefused, true, "the refusal is the stage gate's");
  const stageIssue = await store.invoiceIssue({ id: stagedInv.invoice.id, who: stageFinance });
  assert.strictEqual(stageIssue.ok, true, "the draft invoice is issued through the stage gate");
  const stageVoidOther = await store.invoiceVoid({ id: stagedInv.invoice.id,
    reason: "stage gate", who: stageFinance });
  assert.strictEqual(stageVoidOther.status, 403,
    "a role that is not the owner is refused the void at its stage");
  assert.strictEqual(stageVoidOther.permission, "cost:final",
    "the stage refusal names the missing right");
  /* The collection event a payment names: the invoice register reads the deal's own
     ledger, so the stage payment is backed by a recorded collection in EUR. */
  await store.collectionEvent({ dealId: "DEAL-000005", id: "STG-E2", kind: "collection",
    currency: "EUR", amount: 5000, ref: "STG-RCPT", who: stageOwner });
  const stagePay = await store.invoicePay({ id: stagedInv.invoice.id, paymentId: "STG-2",
    amount: 100, ref: "STG-R2", eventId: "STG-E2", who: stageFinance });
  assert.strictEqual(stagePay.ok, true, "an issued invoice takes the payment of a finance account");
  const stageTrail = await store.auditTrail(60);
  assert.ok((stageTrail.trail || []).some(function (one) {
    return one.action === "access.denied" && one.source === "stage" &&
      one.table === "invoice" && one.recordId === stagedInv.invoice.id &&
      String(one.note || "").indexOf("pay invoice in stage draft") >= 0;
  }), "the stage refusal is written in the audit trail with its stage");

  const stageCtr = await store.contractCreate({ requestId: roomCase.id, supplierId: "SUP-2",
    kind: "contract", title: "Stage gate contract", terms: ["FOB Bandar Abbas"],
    who: payWho });
  assert.strictEqual(stageCtr.ok, true, "the contract draft for the stage gate is made");
  const stageAcceptDraft = await store.contractAccept({ id: stageCtr.contract.id,
    side: "buyer", who: payWho });
  assert.strictEqual(stageAcceptDraft.status, 400, "only a final contract is accepted");
  assert.strictEqual(stageAcceptDraft.stage, "draft", "the refusal names the draft stage");
  const stageEditComp = await store.contractEdit({ id: stageCtr.contract.id,
    title: "Not the writer", who: stageComp });
  assert.strictEqual(stageEditComp.status, 403,
    "a role that may not write a document edits no draft at its stage");
  assert.strictEqual(stageEditComp.permission, "doc:write",
    "the edit refusal names the document right");

  const stageTicket = await store.ticketCreate({ subject: "Stage gate ticket",
    message: "A ticket for the stage gate", who: paySales });
  assert.strictEqual(stageTicket.ok, true, "a ticket is opened for the stage gate");
  const stageTicketId = stageTicket.ticket.id;
  const stageClosed = await store.ticketClose({ id: stageTicketId,
    reason: "closed for the stage gate", who: paySales });
  assert.strictEqual(stageClosed.ok, true, "the ticket closes at its stage");
  const stageReplyClosed = await store.ticketReply({ id: stageTicketId,
    message: "A reply after it is closed", who: paySales });
  assert.strictEqual(stageReplyClosed.status, 400,
    "a closed ticket takes no reply through the stage gate");
  assert.strictEqual(stageReplyClosed.stage, "closed", "the reply refusal names the closed stage");
  const stageCloseTwice = await store.ticketClose({ id: stageTicketId,
    reason: "again", who: paySales });
  assert.strictEqual(stageCloseTwice.duplicate, true,
    "closing a ticket twice stays the module's own conflict");

  /* disclosure control through the store: only the named fields leave */
  const discCase = await store.requestOpen({ product: "Saffron", qty: 5, unit: "kg",
    path: "export", deliveryPlace: "Tehran warehouse, call +98 912 111 2233",
    buyerMessage: "a private note", who: paySales, buyer: "Disc Buyer" });
  assert.strictEqual(discCase.ok, true, "the case for the disclosure is opened");
  const discMarked = await store.disclosureMark({ subjectKind: "request",
    subjectId: discCase.id, fields: ["product", "deliveryPlace"],
    recipient: "Bank X", purpose: "trade finance check", who: stageOwner });
  assert.strictEqual(discMarked.ok, true, "the disclosure is marked");
  assert.strictEqual(discMarked.held, true, "the disclosure with a phone in a field is held");
  const discHeld = await store.disclosureRead({ id: discMarked.disclosure.id, who: payWho });
  assert.strictEqual(discHeld.released, null, "nothing leaves while the disclosure is held");
  const discReleased = await store.disclosureRelease({ id: discMarked.disclosure.id,
    decision: "release", who: payWho });
  assert.strictEqual(discReleased.ok, true, "the held disclosure is released");
  const discRead = await store.disclosureRead({ id: discMarked.disclosure.id, who: payWho });
  assert.strictEqual(discRead.released.product, "Saffron", "the named product leaves");
  assert.ok(discRead.released.deliveryPlace.indexOf("912") > 0, "the named place leaves");
  assert.strictEqual(discRead.released.buyerMessage, undefined,
    "a field the disclosure did not name does not leave");

  /* ---- round 67: the one bypass scan, the held evidence queue and its review ----
     A document, a negotiation message, a contract version and a message carry a
     way to reach someone round IRX in their text, file name, text metadata or
     body: one scan holds them, the queue lists them for the owner, the manager
     and compliance only, the filter is the server's, and the release or the
     rejection needs its reason and is written in the audit trail. ---- */
  const heldSalesWho = { id: "USR-R67-S", role: "sales" };
  const heldTradeWho = { id: "USR-R67-T", role: "trade" };
  const heldManagerWho = { id: "USR-R67-M", role: "manager" };
  const heldComplianceWho = { id: "USR-R67-C", role: "compliance" };
  const heldKnown = await store.heldList({ who: payWho });
  assert.strictEqual(heldKnown.ok, true, "the owner reads the held evidence queue");
  assert.deepStrictEqual(heldKnown.kinds,
    ["messages", "negotiations", "contracts", "documents", "disclosures"],
    "the queue names its five families");
  assert.ok(heldKnown.flags.indexOf("logo") !== -1 && heldKnown.flags.indexOf("price") !== -1,
    "the queue names every sign of the one scan, a logo and a price among them");
  const heldSalesList = await store.heldList({ who: heldSalesWho });
  assert.strictEqual(heldSalesList.status, 403, "a sales account is refused the held evidence");
  assert.strictEqual(heldSalesList.permission, "held:read", "the refusal names the right");
  assert.strictEqual((await store.heldList({ who: heldTradeWho })).status, 403,
    "a trade account is refused the held evidence");
  assert.strictEqual((await store.heldList({ who: heldManagerWho })).ok, true,
    "the manager reads the held evidence");
  assert.strictEqual((await store.heldList({ who: heldComplianceWho })).ok, true,
    "compliance reads the held evidence");

  /* the document types the API declares, and an unknown image type refused */
  const docTypesList = await store.documentList({ who: payWho });
  assert.strictEqual(docTypesList.ok, true, "the document list is read by the owner");
  assert.ok(docTypesList.supported && Array.isArray(docTypesList.supported.mime) &&
    docTypesList.supported.mime.indexOf("application/pdf") !== -1 &&
    docTypesList.supported.images.indexOf("image/jpeg") !== -1 &&
    docTypesList.supported.images.indexOf("image/png") !== -1 &&
    docTypesList.supported.images.indexOf("image/webp") !== -1 &&
    docTypesList.supported.images.indexOf("image/gif") !== -1 &&
    docTypesList.supported.notAccepted.indexOf("image/tiff") !== -1 &&
    docTypesList.supported.notAccepted.indexOf("image/heic") !== -1 &&
    docTypesList.supported.notAccepted.indexOf("image/heif") !== -1 &&
    docTypesList.supported.maxBytes === 256 * 1024,
    "the document list declares the image types it accepts and the TIFF, HEIC and HEIF not accepted yet");
  const tiffRefused = await store.documentCreate({ title: "A TIFF scan", kind: "other",
    dealId: "DEAL-R67", fileName: "scan.tiff", mime: "image/tiff",
    data: Buffer.from("II*\u0000", "latin1").toString("base64"), who: payWho });
  assert.strictEqual(tiffRefused.ok, false, "an unknown image type is refused, not half-kept");
  assert.ok(String(tiffRefused.error || "").indexOf("image/jpeg") >= 0,
    "the refusal names the types that are accepted");

  /* a text document with a phone in its body, an e-mail in its file name, and a
     PNG whose text metadata carries an e-mail */
  const bodyDoc = await store.documentCreate({ title: "Lab report", kind: "other",
    dealId: "DEAL-R67", fileName: "lab.txt", mime: "text/plain",
    data: Buffer.from("Call +98 912 345 6789 before Thursday", "utf8").toString("base64"),
    who: payWho });
  assert.strictEqual(bodyDoc.ok, true, "the text document is kept");
  assert.strictEqual(bodyDoc.document.held, true, "a phone in the body holds the document");
  assert.strictEqual(bodyDoc.document.flags.phone, true, "the phone sign is recorded");
  assert.ok(bodyDoc.document.sources && bodyDoc.document.sources.body &&
    bodyDoc.document.sources.body.indexOf("phone") !== -1,
    "the scan names the body as the part that carried the phone");
  const nameDoc = await store.documentCreate({ title: "Commercial terms", kind: "contract",
    partyId: "PTY-R67", fileName: "terms-r67.buyer@example.com.pdf", mime: "application/pdf",
    data: Buffer.from("%PDF-1.4 terms", "latin1").toString("base64"), who: payWho });
  assert.strictEqual(nameDoc.ok, true, "the document with an e-mail in its name is kept");
  assert.strictEqual(nameDoc.document.held, true, "an e-mail in the file name holds the document");
  assert.ok(nameDoc.document.sources && nameDoc.document.sources.fileName &&
    nameDoc.document.sources.fileName.indexOf("email") !== -1,
    "the scan names the file name as the part that carried the e-mail");
  const pngChunk = function (type, data) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 4, "ascii");
    return Buffer.concat([head, data, Buffer.alloc(4, 1)]);
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", Buffer.alloc(13, 2)),
    pngChunk("tEXt", Buffer.from("Author\u0000camera.buyer@example.com", "latin1")),
    pngChunk("IEND", Buffer.alloc(0))]);
  const metaDoc = await store.documentCreate({ title: "Scanned receipt", kind: "receipt",
    dealId: "DEAL-R67", fileName: "receipt.png", mime: "image/png",
    data: png.toString("base64"), who: payWho });
  assert.strictEqual(metaDoc.ok, true, "the PNG document is kept");
  assert.strictEqual(metaDoc.document.file.withoutMetadata, true, "its text metadata is taken off");
  assert.strictEqual(metaDoc.document.held, true, "an e-mail in the image metadata holds the document");
  assert.strictEqual(metaDoc.document.flags.email, true, "the e-mail sign is recorded");
  assert.ok(metaDoc.document.sources && metaDoc.document.sources.metadata &&
    metaDoc.document.sources.metadata.indexOf("email") !== -1,
    "the scan names the metadata as the part that carried the e-mail");
  const nameDocId = nameDoc.document.id;
  const bodyDocId = bodyDoc.document.id;
  const heldDocs = await store.heldList({ who: payWho, kind: "documents", flag: "email" });
  assert.strictEqual(heldDocs.ok, true, "the document evidence is filtered by its kind and sign");
  assert.ok(heldDocs.items.some(function (one) {
    return one.kind === "documents" && one.id === nameDocId && one.flags.email === true;
  }), "the document held by its file name is in the filtered queue");
  assert.ok(heldDocs.items.every(function (one) { return one.kind === "documents"; }),
    "the kind filter drops every other family");
  const heldPhones = await store.heldList({ who: payWho, kind: "documents", flag: "phone" });
  assert.ok(heldPhones.items.some(function (one) { return one.id === bodyDocId; }) &&
    heldPhones.items.every(function (one) { return one.id !== nameDocId; }),
    "the sign filter keeps the phone document and drops the e-mail one");

  /* the review of a held document: only the three roles that hold it, a
     rejection needs its reason, the digest never moves and it is reviewed once */
  const heldReviewSales = await store.heldReview({ kind: "documents", id: nameDocId,
    decision: "release", who: heldSalesWho });
  assert.strictEqual(heldReviewSales.status, 403, "a sales account is refused the held review");
  assert.strictEqual(heldReviewSales.permission, "held:read", "the review refusal names the right");
  const heldReviewNoReason = await store.heldReview({ kind: "documents", id: nameDocId,
    decision: "reject", who: heldManagerWho });
  assert.strictEqual(heldReviewNoReason.status, 400, "rejecting a held document needs its reason");
  const heldReviewUnknown = await store.heldReview({ kind: "price", id: nameDocId,
    decision: "release", who: heldManagerWho });
  assert.strictEqual(heldReviewUnknown.status, 400, "a kind that is not one of the five is refused");
  const heldSha = nameDoc.document.file.sha256;
  const heldRejected = await store.heldReview({ kind: "documents", id: nameDocId,
    decision: "reject", reason: "round 67: an e-mail in the file name", who: heldManagerWho });
  assert.strictEqual(heldRejected.ok, true, "the manager rejects a held document with its reason");
  assert.strictEqual(heldRejected.kind, "documents", "the answer names the family");
  assert.strictEqual(heldRejected.document.held, false, "the rejected document is no longer held");
  assert.strictEqual(heldRejected.document.review.decision, "reject", "the decision is kept");
  assert.strictEqual(heldRejected.document.review.reason, "round 67: an e-mail in the file name");
  assert.strictEqual(heldRejected.document.file.sha256, heldSha, "the digest does not move");
  assert.ok(Array.isArray(heldRejected.audit) && heldRejected.audit[0].action === "document.reject",
    "the rejection is written as an audit line");
  const heldReviewAgain = await store.heldReview({ kind: "documents", id: nameDocId,
    decision: "release", who: heldManagerWho });
  assert.strictEqual(heldReviewAgain.ok, false, "a reviewed document takes no second review");
  const heldReleased = await store.heldReview({ kind: "documents", id: bodyDocId,
    decision: "release", who: heldComplianceWho });
  assert.strictEqual(heldReleased.ok, true, "compliance releases a held document");
  assert.strictEqual(heldReleased.document.held, false, "the released document is no longer held");
  assert.ok(Array.isArray(heldReleased.audit) && heldReleased.audit[0].action === "document.release",
    "the release is written as an audit line");

  /* the negotiation message and the contract version through the same queue */
  const heldQueueCase = await store.requestOpen({ product: "Raisins", qty: 2, unit: "kg",
    path: "export", who: paySales, buyer: "Round 67 Buyer" });
  assert.strictEqual(heldQueueCase.ok, true, "the case for the held queue is opened");
  await store.act({ type: "request-supplier-add", id: heldQueueCase.id, supplierId: "SUP-2",
    person: payWho });
  const heldNeg = await store.negotiationOpen({ requestId: heldQueueCase.id, supplierId: "SUP-2",
    who: payWho });
  const heldNegId = heldNeg.negotiation.id;
  const heldPost = await store.negotiationPost({ id: heldNegId, side: "buyer",
    account: "@r67_buyer", channel: "telegram", text: "write to r67.neg@example.com",
    requestId: "r67-neg-1", who: payWho });
  assert.strictEqual(heldPost.held, true, "the negotiation message with an e-mail is held");
  const heldNegReject = await store.heldReview({ kind: "negotiations", id: heldPost.event.id,
    decision: "reject", reason: "round 67: reached outside the room", who: heldManagerWho });
  assert.strictEqual(heldNegReject.ok, true, "the manager rejects a held negotiation message");
  assert.strictEqual(heldNegReject.kind, "negotiations", "the answer names the negotiation family");
  assert.strictEqual(heldNegReject.event.held, false, "the rejected message is no longer held");
  assert.strictEqual(heldNegReject.event.decision, "reject", "the negotiation decision is kept");
  assert.ok(Array.isArray(heldNegReject.audit) &&
    heldNegReject.audit[0].action === "negotiation.reject",
    "the negotiation rejection is written as an audit line");
  const heldCtr = await store.contractCreate({ requestId: heldQueueCase.id, supplierId: "SUP-2",
    kind: "contract", title: "Round 67 held contract", terms: ["FOB Bandar Abbas"],
    text: "questions: call +98 912 000 7777", who: payWho });
  assert.strictEqual(heldCtr.ok, true, "the contract for the held queue is drafted");
  assert.strictEqual(heldCtr.contract.held, true, "the contract text with a phone is held");
  const heldCtrReleased = await store.heldReview({ kind: "contracts",
    id: heldCtr.contract.id, decision: "release", who: heldComplianceWho });
  assert.strictEqual(heldCtrReleased.ok, true, "compliance releases a held contract");
  assert.strictEqual(heldCtrReleased.kind, "contracts", "the answer names the contract family");
  assert.strictEqual(heldCtrReleased.contract.held, false, "the released contract is no longer held");
  assert.ok(Array.isArray(heldCtrReleased.audit) &&
    heldCtrReleased.audit[0].action === "contract.release",
    "the contract release is written as an audit line");

  /* a message of the command center through the same queue */
  const heldMsg = await store.act({ type: "message-create", fa: "لوگو و ایمیل r67.msg@example.com",
    en: "Our logo and mail r67.msg@example.com", chat: "12345", channel: "telegram",
    requestId: "r67-held-msg", person: payWho });
  assert.strictEqual(heldMsg.ok, true, "the message with a logo and an e-mail is recorded");
  assert.strictEqual(heldMsg.answer.held, true, "the message with a logo and an e-mail is held");
  assert.strictEqual(heldMsg.answer.flags.logo, true, "the logo sign is recorded on the message");
  const heldMsgId = heldMsg.answer.id;
  const msgSalesReview = await store.heldReview({ kind: "messages", id: heldMsgId,
    decision: "release", who: heldSalesWho });
  assert.strictEqual(msgSalesReview.status, 403, "sales is refused the held message review");
  const msgNoReason = await store.heldReview({ kind: "messages", id: heldMsgId,
    decision: "reject", who: payWho });
  assert.strictEqual(msgNoReason.status, 400, "rejecting a held message needs its reason");
  const msgRejected = await store.heldReview({ kind: "messages", id: heldMsgId,
    decision: "reject", reason: "round 67: a logo in the message", who: heldManagerWho });
  assert.strictEqual(msgRejected.ok, true, "the manager rejects a held message");
  assert.strictEqual(msgRejected.kind, "messages", "the answer names the message family");
  const heldMsgRow = (store.snapshot().data.messages || []).filter(function (one) {
    return one.id === heldMsgId;
  })[0] || {};
  assert.strictEqual(heldMsgRow.held, false, "the rejected message is no longer held");
  assert.strictEqual(heldMsgRow.rejected, true, "the rejected message is recorded as rejected");
  assert.strictEqual(heldMsgRow.reviewReason, "round 67: a logo in the message");
  const heldTrail = await store.auditTrail(50);
  assert.ok((heldTrail.trail || []).some(function (one) {
    return one.action === "message.reject" && one.recordId === heldMsgId;
  }), "the message rejection is in the audit trail");

  const heldDone = await store.heldList({ who: payWho, kind: "documents" });
  assert.ok(heldDone.items.every(function (one) { return one.id !== nameDocId; }),
    "the rejected document leaves the queue");

  /* the periodic finance summary, by currency */
  const finToday = new Date().toISOString().slice(0, 10);
  const finDeal = "DEAL-000006";
  await store.collectionDue({ dealId: finDeal, currency: "USD", due: 50000, who: stageOwner });
  await store.collectionEvent({ dealId: finDeal, id: "STORE-FIN-1", kind: "collection",
    amount: 30000, tax: 3000, passThrough: 1000, ref: "STORE-RCPT-1", who: stageOwner });
  await store.collectionEvent({ dealId: finDeal, id: "STORE-FIN-2", kind: "refund",
    amount: 2000, ref: "STORE-RCPT-2", who: stageOwner });
  const storeBill = await store.invoiceCreate({ dealId: finDeal, currency: "USD",
    amount: 7000, dueDate: "2027-01-01", who: stageOwner });
  assert.strictEqual(storeBill.ok, true, "the commission invoice draft is made");
  await store.invoiceIssue({ id: storeBill.invoice.id, who: stageOwner });
  const finRefused = await store.financeSummary({ who: paySales });
  assert.strictEqual(finRefused.status, 403, "a role without cost:read is refused the summary");
  const finBad = await store.financeSummary({ from: "2026-02-30", to: finToday,
    who: stageOwner });
  assert.strictEqual(finBad.status, 400, "a day that is not a day is refused");
  const finBack = await store.financeSummary({ from: finToday, to: finToday,
    who: stageOwner });
  const finUsd = (finBack.currencies || []).filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  assert.strictEqual(finBack.ok, true, "the summary is read for the day");
  assert.strictEqual(finBack.days, 1, "one day is one day");
  assert.strictEqual(finUsd.received, 30000, "the collected money of the day is received");
  assert.strictEqual(finUsd.tax, 3000, "the tax kept apart is named");
  assert.strictEqual(finUsd.passThrough, 1000, "the pass-through kept apart is named");
  assert.strictEqual(finUsd.refunds, 2000, "the refund of the day is named");
  assert.strictEqual(finUsd.net, 24000, "the net is what IRX kept of the collections");
  assert.strictEqual(finUsd.outstanding, 22000, "the outstanding is what the ledger still owes");
  assert.strictEqual(finUsd.invoiced, 7000, "the issued commission invoice of the day is named");
  assert.strictEqual(finUsd.ledgers, 1, "one ledger was active in the period");
  const finEmpty = await store.financeSummary({ from: "2019-01-01", to: "2019-01-02",
    who: stageOwner });
  assert.strictEqual(finEmpty.ok, true, "a period with no event is an empty summary");
  assert.strictEqual(finEmpty.currencies.length, 0, "no currency is invented for an empty period");

  /* ---- round 68: the operating cost register, the profit statement and the
     liabilities beside it ----
     The company's own costs live apart from the cost file of a deal; the person
     who records an entry is not the one who approves it; a refusal carries its
     reason and is kept; net profit is the collected net income less the approved
     rewards and the approved operating costs, and the owner's share is that
     remainder; the liabilities are what stands as a whole today. ---- */
  const expFinanceWho = { id: "USR-R68-F", role: "finance" };
  const expComplianceWho = { id: "USR-R68-C", role: "compliance" };
  const expRefusedWrite = await store.expenseRecord({ category: "rent", amount: 1000,
    currency: "USD", note: "Round 68 refused", who: paySales });
  assert.strictEqual(expRefusedWrite.status, 403, "a sales account records no operating cost");
  assert.strictEqual(expRefusedWrite.permission, "cost:write", "the refusal names the right");
  const expBadCategory = await store.expenseRecord({ category: "yacht", amount: 1000,
    currency: "USD", note: "Round 68 bad category", who: stageOwner });
  assert.strictEqual(expBadCategory.ok, false, "a category outside the list is refused");
  assert.ok(String(expBadCategory.error).indexOf("rent") >= 0,
    "the refusal names the categories the register keeps");
  const expBadAmount = await store.expenseRecord({ category: "rent", amount: 0,
    currency: "USD", note: "Round 68 zero", who: stageOwner });
  assert.strictEqual(expBadAmount.ok, false, "a cost of nothing is no cost");
  const expNoNote = await store.expenseRecord({ category: "rent", amount: 1000,
    currency: "USD", who: stageOwner });
  assert.strictEqual(expNoNote.ok, false, "an entry says what it was for");

  const expRent = await store.expenseRecord({ category: "rent", amount: 120000,
    currency: "USD", date: finToday, note: "Round 68 office rent", vendor: "Tower Co",
    ref: "LEASE-1", who: stageOwner });
  assert.strictEqual(expRent.ok, true, "the owner records an operating cost");
  assert.strictEqual(expRent.expense.status, "recorded", "a new entry waits for its approval");
  assert.strictEqual(expRent.storage, "memory", "the memory copy says so");
  assert.ok(Array.isArray(expRent.audit) && expRent.audit[0].action === "expense.record",
    "the entry is written as an audit line");
  const expRentId = expRent.expense.id;
  const expTwin = await store.expenseRecord({ category: "rent", amount: 120000,
    currency: "USD", date: finToday, note: "Round 68 office rent", vendor: "Tower Co",
    ref: "LEASE-1", who: stageOwner });
  assert.strictEqual(expTwin.duplicate, true, "the same cost twice is one cost");
  const expSelfApprove = await store.expenseApprove({ id: expRentId, who: stageOwner });
  assert.strictEqual(expSelfApprove.ok, false,
    "the one who recorded the cost is not the one who approves it");
  const expByFinance = await store.expenseApprove({ id: expRentId, who: expFinanceWho });
  assert.strictEqual(expByFinance.ok, true, "finance approves the entry it did not record");
  assert.strictEqual(expByFinance.expense.status, "approved", "the approval is kept");
  assert.strictEqual(expByFinance.expense.approvedBy, "USR-R68-F", "the approver is named");
  assert.ok(Array.isArray(expByFinance.audit) &&
    expByFinance.audit[0].action === "expense.approve", "the approval is an audit line");
  const expAgain = await store.expenseApprove({ id: expRentId, who: expFinanceWho });
  assert.strictEqual(expAgain.duplicate, true, "an approved cost is not approved again");
  assert.strictEqual((await store.expenseApprove({ id: "EXP-UNKNOWN",
    who: expFinanceWho })).status, 404, "an unknown entry is not found");

  const expSoftware = await store.expenseRecord({ category: "software", amount: 30000,
    currency: "USD", date: finToday, note: "Round 68 hosting", who: stageOwner });
  const expSoftwareId = expSoftware.expense.id;
  const expPending = await store.expenseRecord({ category: "travel", amount: 5000,
    currency: "USD", date: finToday, note: "Round 68 a trip waiting", who: stageOwner });
  const expNoReason = await store.expenseReject({ id: expSoftwareId, who: expFinanceWho });
  assert.strictEqual(expNoReason.ok, false, "refusing an operating cost needs its reason");
  const expRejected = await store.expenseReject({ id: expSoftwareId,
    reason: "Round 68: billed to the supplier", who: expFinanceWho });
  assert.strictEqual(expRejected.ok, true, "finance refuses the entry with its reason");
  assert.strictEqual(expRejected.expense.status, "rejected", "the refusal is kept");
  assert.strictEqual(expRejected.expense.rejectReason, "Round 68: billed to the supplier");
  assert.ok(Array.isArray(expRejected.audit) &&
    expRejected.audit[0].action === "expense.reject", "the refusal is an audit line");
  const expRejectApproved = await store.expenseApprove({ id: expSoftwareId,
    who: expFinanceWho });
  assert.strictEqual(expRejectApproved.status, 409, "a rejected cost is not approved after it");

  const expListRefused = await store.expenseList({ who: paySales });
  assert.strictEqual(expListRefused.status, 403, "a sales account reads no operating cost");
  assert.strictEqual(expListRefused.permission, "cost:read", "the refusal names the right");
  const expAll = await store.expenseList({ who: stageOwner });
  assert.strictEqual(expAll.ok, true, "the owner reads the register");
  assert.ok(expAll.categories.indexOf("rent") !== -1 && expAll.statuses.indexOf("approved") !== -1,
    "the register names its categories and its states");
  assert.strictEqual(expAll.counts.total, 3, "three entries were recorded in this round");
  const expUsdTotal = (expAll.totals || []).filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  assert.strictEqual(expUsdTotal.approved, 120000, "the approved total counts the approved entry");
  assert.strictEqual(expUsdTotal.approvedCount, 1, "one entry is approved");
  assert.strictEqual(expUsdTotal.pending, 5000, "an entry waiting is named apart, not in the total");
  assert.strictEqual(expUsdTotal.pendingCount, 1, "one entry waits for its approval");
  const expRentOnly = await store.expenseList({ who: stageOwner, category: "rent" });
  assert.strictEqual(expRentOnly.count, 1, "the category filter keeps one entry");
  assert.strictEqual(expRentOnly.items[0].id, expRentId, "the kept entry is the rent");
  const expApprovedOnly = await store.expenseList({ who: stageOwner, status: "approved" });
  assert.ok(expApprovedOnly.items.every(function (one) { return one.status === "approved"; }),
    "the status filter keeps the approved entries only");
  const expOtherDay = await store.expenseList({ who: stageOwner, from: "2019-01-01",
    to: "2019-01-02" });
  assert.strictEqual(expOtherDay.count, 0, "a period the costs are not in keeps nothing");
  assert.strictEqual((await store.expenseList({ who: stageOwner, from: "2026-02-30" })).ok,
    false, "a day that is not a day is refused");
  assert.strictEqual((await store.expenseList({ who: expComplianceWho })).ok, true,
    "compliance reads the register with its money right");

  const pnlRefused = await store.pnlRead({ who: paySales });
  assert.strictEqual(pnlRefused.status, 403, "a sales account reads no profit statement");
  assert.strictEqual(pnlRefused.permission, "cost:read", "the refusal names the right");
  assert.strictEqual((await store.pnlRead({ from: "2026-02-30", who: stageOwner })).status,
    400, "the period is the summary's own and a bad day is refused");
  const pnlToday = await store.pnlRead({ from: finToday, to: finToday, who: stageOwner });
  assert.strictEqual(pnlToday.ok, true, "the owner reads the profit statement of the day");
  assert.strictEqual(pnlToday.storage, "memory", "the memory copy says so");
  assert.ok(String(pnlToday.formula || "").indexOf("net profit") === 0,
    "the statement names the formula it applies");
  const pnlUsd = (pnlToday.currencies || []).filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  assert.strictEqual(pnlUsd.collected, 30000, "the money collected in the day is named");
  assert.strictEqual(pnlUsd.deductions, 6000, "the tax, the pass-through and the refund are deductions");
  assert.strictEqual(pnlUsd.netIncome, 24000, "the net income is what IRX kept of the collections");
  assert.strictEqual(pnlUsd.operating, 120000, "the approved operating cost of the day is a cost");
  assert.strictEqual(pnlUsd.rewardsApproved, 0, "no reward was approved in the day");
  assert.strictEqual(pnlUsd.netProfit, 24000 - 120000,
    "net profit is the net income less the rewards and the approved operating costs");
  assert.strictEqual(pnlUsd.ownerShare, pnlUsd.netProfit,
    "the owner's share is the remainder, with no percentage applied to it");
  assert.strictEqual(pnlUsd.operatingPending, 5000,
    "the entry waiting for its approval is named, and counts in no profit");
  assert.ok(pnlToday.counts.expenses >= 2, "the statement counts the entries of the period");

  const pnlLiabilities = pnlToday.liabilities || {};
  assert.ok(pnlLiabilities.at === finToday, "the liabilities are dated with the day they are read");
  assert.ok(Array.isArray(pnlLiabilities.currencies) && Array.isArray(pnlLiabilities.cheques) &&
    Array.isArray(pnlLiabilities.payables), "the liabilities name their three parts");
  const owedUsd = (pnlLiabilities.currencies || []).filter(function (one) {
    return one.currency === "USD";
  })[0] || {};
  assert.ok(owedUsd.receivables >= 7000,
    "the unpaid balance of the issued invoice is what is still to come in");
  assert.strictEqual(owedUsd.incoming, owedUsd.cheques + owedUsd.receivables,
    "what is to come in is the pending cheques and the unpaid balances");
  assert.strictEqual(owedUsd.net, owedUsd.incoming - owedUsd.outgoing,
    "the net of the liabilities is what comes in less what is owed");
  assert.strictEqual((await store.liabilitiesRead({ who: paySales })).status, 403,
    "a sales account reads no liabilities");
  const owedAlone = await store.liabilitiesRead({ who: stageOwner });
  assert.strictEqual(owedAlone.ok, true, "the owner reads the liabilities on their own");
  assert.ok(owedAlone.currencies.every(function (one) {
    return one.netIncome === undefined && one.collected === undefined;
  }), "a liability is never read as an income");

  /* The audit line of each act is the one the module hands back with the record:
     with a database those lines are the `audit_event` rows (the PostgreSQL suite
     reads them back), and in the memory copy this process holds no trail of the
     meta records — so what is checked here is the line the act returned. */
  assert.ok(Array.isArray(expRent.audit) && expRent.audit[0].action === "expense.record" &&
    expRent.audit[0].recordId === expRentId, "the recorded entry names its audit line");
  assert.ok(Array.isArray(expByFinance.audit) &&
    expByFinance.audit[0].action === "expense.approve" &&
    expByFinance.audit[0].actor === "USR-R68-F" &&
    expByFinance.audit[0].role === "finance", "the approval names its actor and right");
  assert.ok(Array.isArray(expRejected.audit) &&
    expRejected.audit[0].action === "expense.reject" &&
    expRejected.audit[0].note === "Round 68: billed to the supplier",
    "the refusal carries its reason in the audit line");
  assert.strictEqual(expPending.expense.status, "recorded",
    "the entry that waits is recorded until someone else approves it");

  /* ---- round 42: the pilot readiness reading in memory ---- */
  const readyMemory = await store.readinessRead({ who: stageOwner });
  assert.strictEqual(readyMemory.ok, true, "the readiness reading is answered in memory");
  assert.strictEqual(readyMemory.storage, "memory", "the memory copy says so");
  assert.strictEqual(readyMemory.ready, false, "a memory copy is not ready for a pilot");
  assert.ok(Array.isArray(readyMemory.checks) && readyMemory.checks.length >= 8,
    "the reading names its checks");
  const readyStorage = readyMemory.checks.filter(function (one) {
    return one.key === "storage";
  })[0] || {};
  assert.strictEqual(readyStorage.ok, false, "the storage check fails in memory");
  assert.strictEqual(readyStorage.level, "required", "the storage check is required");
  assert.ok(readyMemory.summary && readyMemory.summary.required &&
    readyMemory.summary.required.total >= 5, "the required checks are counted");
  assert.ok(readyMemory.summary.required.passed < readyMemory.summary.required.total,
    "at least one required check fails in memory");
  assert.ok(typeof readyMemory.counts.buyers === "number" && readyMemory.counts.buyers >= 1,
    "the counts are numbers of records");
  assert.strictEqual(JSON.stringify(readyMemory).indexOf("postgresql://"), -1,
    "no connection string is in the reading");

  /* The session signing secret is a required readiness check: missing fails,
     an independent 32+ character value passes, and no value is in the answer. */
  const savedSessionSecret = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  const readyNoSecret = await store.readinessRead({ who: stageOwner });
  const noSecretCheck = (readyNoSecret.checks || []).filter(function (one) {
    return one.key === "sessionSecret";
  })[0] || {};
  assert.strictEqual(noSecretCheck.level, "required", "the session secret check is required");
  assert.strictEqual(noSecretCheck.ok, false, "missing SESSION_SECRET fails the readiness check");
  process.env.SESSION_SECRET = "irx-store-test-session-secret-not-real-0123456789";
  const readyWithSecret = await store.readinessRead({ who: stageOwner });
  const withSecretCheck = (readyWithSecret.checks || []).filter(function (one) {
    return one.key === "sessionSecret";
  })[0] || {};
  assert.strictEqual(withSecretCheck.ok, true, "a valid independent SESSION_SECRET passes the check");
  assert.strictEqual(JSON.stringify(readyWithSecret).indexOf(process.env.SESSION_SECRET), -1,
    "the readiness answer carries no SESSION_SECRET value");
  if (savedSessionSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = savedSessionSecret;

  /* ---- round 43: the accounts roster and the service request road in memory ---- */
  const rosterInvite = await store.accountInvite({ name: "Round 43 Roster",
    email: "round43.roster@example.com", role: "sales" });
  assert.strictEqual(rosterInvite.ok, true, "an account is invited in memory");
  const rosterAccept = await store.accountAccept({ token: rosterInvite.token,
    password: "round43-store-pass-9" });
  assert.strictEqual(rosterAccept.ok, true, "the invited account is accepted in memory");
  const roster = await store.accountList();
  assert.ok(Array.isArray(roster) && roster.some(function (one) {
    return one.email === "round43.roster@example.com" && one.role === "sales" &&
      one.active === true;
  }), "the roster names the invited account, its role and its active state");
  const rosterText = JSON.stringify(roster);
  assert.strictEqual(rosterText.indexOf("salt"), -1, "the roster carries no salt");
  assert.strictEqual(rosterText.indexOf("hash"), -1, "the roster carries no hash");
  assert.strictEqual(rosterText.indexOf("mfaSecret"), -1, "the roster carries no TOTP secret");
  const badRole = await store.accountRole({ id: rosterInvite.account.id,
    role: "buyer_research" });
  assert.strictEqual(badRole.ok, false, "a role outside the table is refused");

  const svcOpener = { id: "USR-STORE-R43", role: "sales", repId: "REP-STORE-43",
    accountName: "Store Rep" };
  const svcOwner = { id: "USR-STORE-R43-OWNER", role: "owner",
    accountName: "Store Owner" };
  const svcMade = await store.serviceCreate({ kind: "freight_sea",
    title: "Store sea freight", requestId: "REQ-STORE-43", origin: "Bandar Abbas",
    destination: "Hamburg", quantity: "20", unit: "t", incoterm: "CIF",
    deadline: "2026-12-01", currency: "USD", channel: "email",
    providers: ["Store Forwarder"], person: svcOpener,
    accountName: "Store Rep" });
  assert.strictEqual(svcMade.ok, true, "a service request is opened in memory");
  const svcId = svcMade.request.id;
  const svcPending = await store.serviceStep({ id: svcId, status: "pending_approval",
    person: svcOpener, accountName: "Store Rep" });
  assert.strictEqual(svcPending.ok, true, "the request asks for approval");
  const svcSelf = await store.serviceStep({ id: svcId, status: "approved",
    note: "the opener approves itself", person: svcOpener });
  assert.strictEqual(svcSelf.ok, false, "the opener does not approve its own request");
  const svcApproved = await store.serviceStep({ id: svcId, status: "approved",
    note: "checked against the case", person: svcOwner });
  assert.strictEqual(svcApproved.ok, true, "a person approves the request");
  const svcQueued = await store.serviceStep({ id: svcId, status: "queued",
    person: svcOwner });
  assert.strictEqual(svcQueued.ok, true, "the approved request is queued");
  const svcSent = await store.serviceStep({ id: svcId, status: "sent",
    person: svcOwner });
  assert.strictEqual(svcSent.ok, true, "the queued request is marked sent");
  const svcAnswer = await store.serviceStep({ id: svcId, status: "answered",
    provider: "Store Forwarder", price: "1800", currency: "USD", unit: "t", days: "22",
    person: svcOwner });
  assert.strictEqual(svcAnswer.ok, true, "the provider's answer is recorded");
  const svcCompare = await store.serviceCompare({ id: svcId, person: svcOwner });
  assert.strictEqual(svcCompare.ok, true, "the answer is compared on the request's basis");
  assert.strictEqual(svcCompare.offers.length, 1, "the comparison names the answer");
  assert.strictEqual(svcCompare.choice, null, "the comparison chooses nobody");
  const svcNoReason = await store.serviceStep({ id: svcId, status: "awarded",
    responseId: svcAnswer.request.responses[0].id, person: svcOwner });
  assert.strictEqual(svcNoReason.ok, false, "an award without its reason is refused");
  const svcAwarded = await store.serviceStep({ id: svcId, status: "awarded",
    responseId: svcAnswer.request.responses[0].id, note: "the best transit and price",
    person: svcOwner });
  assert.strictEqual(svcAwarded.ok, true, "the award with its reason is recorded");
  assert.strictEqual(svcAwarded.request.status, "awarded", "the request is awarded");
  const svcRead = await store.serviceList({ id: svcOwner.id, role: "owner" });
  assert.strictEqual(svcRead.ok, true, "the owner reads the service requests");
  assert.ok(svcRead.requests.some(function (one) { return one.id === svcId; }),
    "the awarded request is in the list");
  const svcScoped = await store.serviceList({ id: "USR-OTHER-R43", role: "sales",
    repId: "REP-OTHER-43" });
  assert.strictEqual(svcScoped.ok, true, "another sales account reads its own list");
  assert.strictEqual(svcScoped.requests.length, 0, "another representative reads none of it");

  process.env.DATABASE_URL_DEV = DEV;
  assert.ok(store.targetUrl().indexOf("ep-dev-host") >= 0, "a preview targets its own database");
  assert.strictEqual(store.targetUrl().indexOf("ep-live-host"), -1,
    "a preview with both strings targets only the development one");

  process.env.IRX_ENV = "production";
  process.env.DATABASE_URL = LIVE;
  process.env.DATABASE_URL_DEV = DEV;
  assert.strictEqual(store.environment().contradicted, true,
    "production with a dev string is contradictory and blocked");
  assert.strictEqual(store.targetUrl(), "", "a contradicted host targets nothing");

  /* The gap, asserted as it is and not hidden: a host set to production with only
     the live string is INDISTINGUISHABLE from the real live host. No check in this
     code can tell them apart, so it targets the live database. This is the
     remaining risk; it is closed only by a host identity the owner sets. */
  delete process.env.DATABASE_URL_DEV;
  assert.strictEqual(store.environment().contradicted, false,
    "a production host with only the live string is not flagged");
  assert.strictEqual(store.targetUrl().indexOf("ep-live-host") >= 0, true,
    "KNOWN GAP: a mis-set preview with only the live string targets production");

  /* A live process never replaces its records with the sample ones: the reset is
     closed on IRX_ENV=production, and the refusal says so rather than looking
     like a storage failure. Nothing is opened and nothing is written here. */
  const liveVersion = store.snapshot().version;
  const liveBefore = JSON.stringify(store.snapshot().data);
  const liveReset = await store.reset();
  assert.strictEqual(liveReset.ok, false, "a live process refuses the seed reset");
  assert.strictEqual(liveReset.closed, true, "the live refusal names the reset as closed");
  assert.ok(String(liveReset.error).indexOf("production") >= 0,
    "the live refusal says which environment it is");
  assert.strictEqual(store.snapshot().version, liveVersion,
    "a refused live reset does not advance the version");
  assert.strictEqual(JSON.stringify(store.snapshot().data), liveBefore,
    "a refused live reset leaves the document unchanged");

  /* A live process with no database fails closed at start-up: a missing or a
     malformed DATABASE_URL raises before any connection is made, so the process
     is never started on the sample records. Nothing is opened and the document
     is unchanged; the preview memory copy checked earlier is the one exception. */
  process.env.DATABASE_URL = "";
  await assert.rejects(function () { return store.init(); },
    /DATABASE_URL is not set/);
  assert.strictEqual(JSON.stringify(store.snapshot().data), liveBefore,
    "a refused live start leaves the document unchanged");
  assert.strictEqual(store.snapshot().pool, false,
    "a refused live start opens no pool");

  process.env.DATABASE_URL = "not-a-database-url";
  await assert.rejects(function () { return store.init(); },
    /not a postgres connection string/);
  assert.strictEqual(JSON.stringify(store.snapshot().data), liveBefore,
    "a malformed live string leaves the document unchanged");
  assert.strictEqual(store.snapshot().pool, false,
    "a malformed live string opens no pool");

  /* A production word beside a development string is contradictory and fails
     closed as well: it is never started on the sample records. */
  process.env.DATABASE_URL = "";
  process.env.DATABASE_URL_DEV = DEV;
  await assert.rejects(function () { return store.init(); },
    /DATABASE_URL_DEV is also set/);
  assert.strictEqual(JSON.stringify(store.snapshot().data), liveBefore,
    "a contradictory live start leaves the document unchanged");
  assert.strictEqual(store.snapshot().pool, false,
    "a contradictory live start opens no pool");

  process.env.IRX_ENV = "preview";
  process.env.DATABASE_URL = LIVE;
  process.env.DATABASE_URL_DEV = DEV;

  process.env.IRX_ENV = "dev";
  assert.strictEqual(store.targetUrl(), "", "a development word is blocked, not sandboxed");

  /* The id of a product and of a channel, and the window a capped list is
     pruned inside: pure rules, read with no database, so a record removed from
     the middle of a list can never hand its id to the next one, and a read cap
     can never delete a row it did not show. */
  const db = require("../server/db.js");
  assert.strictEqual(db.productId({ id: "p07", fa: "a" }, 2), "p07",
    "a product keeps the id it carries");
  assert.strictEqual(db.productId({ fa: "a" }, 2), "p03",
    "a product without an id gets the id of its place");
  assert.strictEqual(db.productId({ fa: "a" }, 9), "p10", "the tenth place is p10");
  assert.strictEqual(db.channelId({ id: "c09" }, 0), "c09", "a channel keeps the id it carries");
  assert.strictEqual(db.channelId({}, 11), "c12", "a channel without an id gets the id of its place");

  const threeRows = [{ id: "p01" }, { id: "p02" }, { id: "p03" }];
  const keptIds = threeRows.filter(function (row) { return row.id !== "p02"; }).map(db.productId);
  assert.strictEqual(keptIds.join(","), "p01,p03",
    "removing the middle row leaves the ids of the other rows alone");

  const seedDoc = require("../irx-data.js").irxSeedState();
  assert.ok(seedDoc.products.every(function (product) { return /^p\d{2,}$/.test(product.id); }),
    "every seeded product carries its id");
  assert.ok(seedDoc.channels.every(function (channel) { return /^c\d{2,}$/.test(channel.id); }),
    "every seeded channel carries its id");

  assert.deepStrictEqual(db.windowOf("messages"), { on: "at_ms", cap: 80 },
    "the message list is read inside its window");
  assert.deepStrictEqual(db.windowOf("trash"), { on: "at_ms", cap: 120 },
    "the trash is read inside its window");
  assert.strictEqual(db.windowOf("buyers"), null, "a list without a cap is read whole");

  /* The document's short names must resolve to real trade tables on every write.
     Capture SQL without opening a database or executing a DELETE. A row outside
     the read window is kept (D3-02): the prune is limited to the rows the window
     itself can see, so an older row is never compared with the capped copy. */
  const statements = [];
  const recorder = { query: async function (sql) { statements.push(sql); } };
  await db.dropMissing(recorder, "participants", ["PART-test"]);
  await db.dropMissing(recorder, "bids", ["BID-test"]);
  await db.dropMissing(recorder, "buyers", ["BUY-test"]);
  assert.ok(statements[0].startsWith("delete from auction_participants where id"));
  assert.ok(statements[0].includes("<> all($1::text[])"));
  assert.ok(statements[0].includes("id in (select id from auction_participants order by updated_ms desc, id desc limit 2000)"),
    "the prune only looks inside the capped window and never deletes older rows");
  assert.ok(statements[1].startsWith("delete from auction_bids where id"));
  assert.ok(statements[1].includes("<> all($1::text[])"));
  assert.ok(statements[1].includes("id in (select id from auction_bids order by at_ms desc, id desc limit 1000)"),
    "the prune only looks inside the capped window and never deletes older rows");
  assert.strictEqual(statements[2], "delete from buyers where id <> all($1::text[])",
    "a list without a cap keeps the full delete of rows removed from the document");

  /* Session reads use a metadata stand-in: no database connection is opened. It lets
     the test rehydrate a session, simulate a second instance ending it or changing its
     account, and prove a failed lookup refuses a cached cookie until storage recovers. */
  const accounts = require("../server/accounts.js");
  const accountId = "USR-SESSION-TEST";
  const sessionId = "SES-SESSION-TEST";
  const meta = new Map();
  const accountRecord = { id: accountId, role: "sales", active: true };
  const sessionRecord = { id: sessionId, uid: accountId, role: "sales",
    at: Date.now(), last: Date.now(), ended: false };
  meta.set("irx:account:" + accountId, JSON.stringify(accountRecord));
  meta.set("irx:session:" + sessionId, JSON.stringify(sessionRecord));
  const fakePool = {
    fail: false,
    query: async function (sql, values) {
      if (this.fail) throw new Error("simulated metadata outage");
      if (sql.indexOf("select key, value from meta where key like $1") === 0) {
        const prefix = String(values[0] || "").replace(/%$/, "");
        return { rows: Array.from(meta.entries()).filter(function (entry) {
          return entry[0].indexOf(prefix) === 0;
        }).map(function (entry) { return { key: entry[0], value: entry[1] }; }) };
      }
      if (sql.indexOf("insert into meta (key, value)") === 0) {
        meta.set(String(values[0]), String(values[1]));
        return { rows: [], rowCount: 1 };
      }
      throw new Error("unexpected fake metadata query");
    }
  };
  await accounts.attach(fakePool);
  assert.strictEqual(accounts.live(sessionId).role, "sales",
    "a persisted session and its active account are loaded");
  accounts.forget();
  await accounts.attach(fakePool);
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId).role, "sales",
    "a session can be rehydrated after the in-process cache is cleared");

  sessionRecord.ended = true;
  meta.set("irx:session:" + sessionId, JSON.stringify(sessionRecord));
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId), null,
    "a cached session is refused after another instance revokes it");

  sessionRecord.ended = false;
  accountRecord.role = "manager";
  meta.set("irx:session:" + sessionId, JSON.stringify(sessionRecord));
  meta.set("irx:account:" + accountId, JSON.stringify(accountRecord));
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId), null,
    "a session with a role changed elsewhere is refused");

  accountRecord.role = "sales";
  meta.set("irx:account:" + accountId, JSON.stringify(accountRecord));
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId).role, "sales",
    "a valid session is available before the outage check");
  fakePool.fail = true;
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId), null,
    "a database lookup failure fails closed instead of trusting the cache");
  fakePool.fail = false;
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId).role, "sales",
    "the session is reloaded when metadata reads recover");

  const changedRole = await accounts.setRole(accountId, "supplier", "owner");
  assert.strictEqual(changedRole.ok, true, "a role change succeeds for a low-risk role");
  assert.strictEqual(accounts.live(sessionId), null,
    "a role change ends sessions in this process");
  assert.strictEqual(JSON.parse(meta.get("irx:session:" + sessionId)).ended, true,
    "a role change persists the session revocation");

  sessionRecord.role = "supplier";
  sessionRecord.at = Date.now() - (accounts.sessionHours() * 3600 * 1000) - 1000;
  sessionRecord.ended = false;
  meta.set("irx:session:" + sessionId, JSON.stringify(sessionRecord));
  await accounts.refresh(sessionId);
  assert.strictEqual(accounts.live(sessionId), null, "an expired session stays refused after refresh");
  await accounts.attach(null);
  accounts.forget();

  console.log("[irx] store-test: refusal, acceptance, repeat, counters and isolation checked");
  console.log("[irx] store-test: session rehydration, revocation, role change, expiry and outage checked");
  console.log("[irx] store-test: KNOWN GAP asserted: a mis-set preview with only DATABASE_URL reaches production");
}

main().then(function () {
  process.exit(0);
}).catch(function (err) {
  console.error("[irx] store-test FAILED: " + err.message);
  process.exit(1);
});
