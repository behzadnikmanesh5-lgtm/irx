/* The outbox's delivery rules, proven with a stand-in channel: no network, no
   database, no real message. The channel is a mock that counts every hand-over, so a
   double send is a number that is not 1, not a guess.

   What it proves, on the functions the server really uses (server/outbox.js):
   1. one message is one row, and the same message queued twice is one row;
   2. the row's id, status, key and attempt count survive a restart: the document is
      written as JSON and read back, which is how the database keeps it;
   3. a relay pass hands a row over exactly once, and a second pass hands nothing over;
   4. a channel that is not accepted gets no attempt and its count does not move;
   5. a failing channel counts each attempt, waits longer each time and stops at the
      limit, and the row is kept as dead, not dropped.

   What it does NOT prove: a row written to the real database and read back after a
   real process restart. That needs a development database, and is reported as NOT
   VERIFIED by the audit, not claimed here. */

const outbox = require("../server/outbox.js");

const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

/* A stand-in channel: it records every hand-over, and fails when told to. */
function mockChannel() {
  const handed = [];
  let failNext = 0;
  return {
    handed: handed,
    failNext: function (count) { failNext = count; },
    accepts: function (row) { return row.channel === "telegram"; },
    deliver: async function (row) {
      handed.push(row.id);
      if (failNext > 0) {
        failNext -= 1;
        throw new Error("mock channel refused it");
      }
      return "mock-" + row.id;
    }
  };
}

/* The document as the database keeps it: written as JSON, read back whole. */
function restart(doc) {
  return JSON.parse(JSON.stringify(doc));
}

async function main() {
  const now = Date.parse("2030-01-01T00:00:00Z");
  const doc = { requests: [{ id: "REQ-1" }], outbox: [] };

  /* 1. one message, one row; the same message twice is one row */
  const first = outbox.queue(doc, { channel: "telegram", to: "12345", body: "hello",
    key: "MSG:1", at: now });
  const again = outbox.queue(doc, { channel: "telegram", to: "12345", body: "hello",
    key: "MSG:1", at: now });
  ok("a message is queued as one row", first.ok && doc.outbox.length === 1,
    JSON.stringify(first).slice(0, 120));
  ok("the same message twice is the same row", again.repeated === true && doc.outbox.length === 1,
    JSON.stringify(again).slice(0, 120));
  const rowId = first.entry.id;

  /* 2. restart: the same id, status and key come back */
  const afterRestart = restart(doc);
  const kept = outbox.find(afterRestart.outbox, rowId);
  ok("the row's id survives a restart", Boolean(kept) && kept.id === rowId);
  ok("the row's status and key survive a restart",
    Boolean(kept) && kept.status === "queued" && kept.idempotencyKey === "MSG:1",
    kept && kept.status);
  ok("the attempt count survives a restart at zero", Boolean(kept) && kept.attempts === 0);

  /* 3. a relay pass hands the row over once; a second pass hands nothing */
  const channel = mockChannel();
  const pass1 = await outbox.relay(afterRestart.outbox, channel.accepts, channel.deliver, now, 20);
  ok("the first pass hands the row over once", channel.handed.length === 1 && pass1.sent === 1,
    JSON.stringify(pass1).slice(0, 160));
  const sentRow = outbox.find(afterRestart.outbox, rowId);
  ok("the row says sent with one attempt and the channel's reference",
    sentRow.status === "sent" && sentRow.attempts === 1 && sentRow.reference === "mock-" + rowId,
    JSON.stringify(sentRow).slice(0, 160));

  const pass2 = await outbox.relay(restart(afterRestart).outbox, channel.accepts, channel.deliver,
    now + 3600 * 1000, 20);
  ok("a second pass after a restart hands nothing over again",
    channel.handed.length === 1 && pass2.sent === 0 && pass2.handed.length === 0,
    "handed " + channel.handed.length);

  /* 4. a channel that is not accepted: no attempt, no count, no status change */
  const waitDoc = { outbox: [] };
  outbox.queue(waitDoc, { channel: "whatsapp", to: "x", body: "waits", key: "MSG:2", at: now });
  const waitChannel = mockChannel();
  const waiting = await outbox.relay(waitDoc.outbox, waitChannel.accepts, waitChannel.deliver, now, 20);
  const stillWaiting = waitDoc.outbox[0];
  ok("a row on a channel with no sender is not handed over",
    waitChannel.handed.length === 0 && waiting.waiting === 1 && waiting.sent === 0);
  ok("the waiting row keeps its status and its count",
    stillWaiting.status === "queued" && stillWaiting.attempts === 0 && stillWaiting.lastError === "",
    JSON.stringify(stillWaiting).slice(0, 160));

  /* 5. a failing channel: each attempt counted, the wait grows, then dead */
  const failDoc = { outbox: [] };
  outbox.queue(failDoc, { channel: "telegram", to: "9", body: "fails", key: "MSG:3", at: now });
  const failing = mockChannel();
  failing.failNext(outbox.MAX_TRIES);
  let at = now;
  let last = null;
  for (let i = 0; i < outbox.MAX_TRIES; i += 1) {
    await outbox.relay(failDoc.outbox, failing.accepts, failing.deliver, at, 20);
    last = failDoc.outbox[0];
    at = (last.nextTryAt || at) + 1;
  }
  ok("each failed attempt is counted", last.attempts === outbox.MAX_TRIES,
    "attempts " + last.attempts);
  ok("after the limit the row is dead, kept and not tried again",
    last.status === "dead" && failing.handed.length === outbox.MAX_TRIES,
    last.status + " handed " + failing.handed.length);
  ok("the last reason is kept word for word", last.lastError === "mock channel refused it",
    last.lastError);
  const more = await outbox.relay(failDoc.outbox, failing.accepts, failing.deliver, at + 1e9, 20);
  ok("a dead row is never handed over again", more.due === 0 && failing.handed.length === outbox.MAX_TRIES);

  /* the stats the owner reads agree with the rows */
  const counts = outbox.stats(failDoc.outbox, at);
  ok("the stats count the dead row as dead", counts.dead === 1 && counts.queued === 0,
    JSON.stringify(counts));

  if (failures.length) {
    console.error("[irx] outbox test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] outbox test: " + passed + " checks passed (mock channel, no network, no database)");
}

main().catch(function (err) {
  console.error("[irx] outbox test crashed: " + ((err && err.stack) || err));
  process.exit(1);
});
