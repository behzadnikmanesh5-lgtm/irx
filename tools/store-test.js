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
    "the message list is pruned inside its window");
  assert.deepStrictEqual(db.windowOf("trash"), { on: "at_ms", cap: 120 },
    "the trash is pruned inside its window");
  assert.strictEqual(db.windowOf("buyers"), null, "a list without a cap is pruned whole");

  /* The document's short names must resolve to real trade tables on every write.
     Capture SQL without opening a database or executing a DELETE. */
  const statements = [];
  const recorder = { query: async function (sql) { statements.push(sql); } };
  await db.dropMissing(recorder, "participants", ["PART-test"]);
  await db.dropMissing(recorder, "bids", ["BID-test"]);
  assert.ok(statements[0].startsWith("delete from auction_participants where id"));
  assert.ok(statements[0].includes("from auction_participants order by updated_ms"));
  assert.ok(statements[1].startsWith("delete from auction_bids where id"));
  assert.ok(statements[1].includes("from auction_bids order by at_ms"));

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

  const changedRole = await accounts.setRole(accountId, "trade", "owner");
  assert.strictEqual(changedRole.ok, true, "a role change succeeds for a low-risk role");
  assert.strictEqual(accounts.live(sessionId), null,
    "a role change ends sessions in this process");
  assert.strictEqual(JSON.parse(meta.get("irx:session:" + sessionId)).ended, true,
    "a role change persists the session revocation");

  sessionRecord.role = "trade";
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
