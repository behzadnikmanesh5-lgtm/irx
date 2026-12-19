/* IRX — one process of the Stage A gap test: a real Store restart is a second
   process, because the repeat map (`seen`) lives only in memory and a process
   that has just started has none of it.

   What this file does: it hands tools/standin-pg.js to server/store.js in place
   of the `pg` module (so the store's own start-up, its own change path and
   server/db.js's own SQL run unchanged, and no socket is opened), runs the one
   step the test asked for, and prints the answer as one line:

     STAGE-A:{...json...}

   What it is not: a server, a database or a test runner of its own. The
   assertions are in tools/stage-a-gap-test.js; this file only runs the step and
   says what happened. No message reaches a channel: every row is `internal` and
   no relay is started. */

const Module = require("module");
const standin = require("./standin-pg.js");

const file = process.argv[2];
const step = String(process.argv[3] || "");
const withTrade = String(process.argv[4] || "trade") !== "notrade";

/* A preview with its own (stand-in) database: the live string is never set, and
   no channel or key card is configured. */
process.env.IRX_ENV = "preview";
process.env.DATABASE_URL = "";
process.env.DATABASE_URL_DEV = "postgresql://user:pass@127.0.0.1:1/neondb";
process.env.TELEGRAM_BOT_TOKEN = "";
process.env.IRX_API_KEY = "";
process.env.IRX_READ_KEY = "";
process.env.BACKUP_SIGNING_KEY = "";

const made = standin.open(file, { trade: withTrade });

const realLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "pg") return { Pool: made.Pool };
  return realLoad.apply(this, arguments);
};

const store = require("../server/store.js");
const db = require("../server/db.js");

const person = { id: "USR-STAGE-A", role: "owner" };
const message = { type: "message-create", fa: "سلام", en: "hello after the restart",
  buyer: "Gulf Foods", to: "12345", channel: "internal",
  requestId: "gap-msg-1", person: person };
const sent = { fa: "سلام", en: "hello from the page", chat: "12345",
  channel: "internal", requestId: "gap-send-1", person: person };

function counts() {
  const rows = made.state.data.rows;
  const of = function (table) { return (rows[table] || []).length; };
  return { messages: of("messages"), outbox: of("outbox"), audit: of("audit_event"),
    rfqs: of("rfqs"), requests: of("requests"), buyers: of("buyers"),
    tasks: of("tasks"), alerts: of("alerts") };
}

function documentCounts() {
  const data = store.snapshot().data;
  const of = function (key) { return (data[key] || []).length; };
  return { messages: of("messages"), outbox: of("outbox"), rfqs: of("rfqs"),
    requests: of("requests"), buyers: of("buyers"), tasks: of("tasks"),
    alerts: of("alerts") };
}

async function main() {
  const started = await store.init();
  const snap = store.snapshot();
  const out = { step: step, mode: started.mode, storage: snap.storage,
    reason: started.reason || "", pool: snap.pool, trade: db.tradeReady(), snapshotTrade: snap.trade,
    version: snap.version, loaded: documentCounts(), db: counts() };

  if (step === "message" || step === "message-repeat") {
    const before = made.state.writes;
    const versionBefore = snap.version;
    const answer = await store.act(message);
    const after = store.snapshot();
    out.call = { ok: answer.ok, storage: Boolean(answer.storage),
      why: answer.why || "", error: String(answer.error || ""),
      id: answer.id || "", repeated: Boolean(answer.repeated),
      versionBefore: versionBefore, versionAfter: after.version,
      writes: made.state.writes - before,
      reply: answer.answer ? { id: answer.answer.id || "",
        repeated: Boolean(answer.answer.repeated),
        queued: Boolean(answer.answer.queued),
        outbox: answer.answer.outbox || "" } : null };
    out.after = documentCounts();
    out.db = counts();
  }

  if (step === "send" || step === "send-repeat") {
    const before = made.state.writes;
    const versionBefore = snap.version;
    const answer = await store.send(sent);
    const after = store.snapshot();
    out.call = { ok: answer.ok, storage: Boolean(answer.storage),
      why: answer.why || "", error: String(answer.error || ""),
      id: answer.id || "", repeated: Boolean(answer.repeated),
      queued: Boolean(answer.queued), outbox: answer.outbox || "",
      versionBefore: versionBefore, versionAfter: after.version,
      writes: made.state.writes - before };
    out.after = documentCounts();
    out.db = counts();
  }

  if (step === "refuse-trade") {
    const docBefore = JSON.stringify(snap.data);
    const versionBefore = snap.version;
    const dbBefore = counts();

    const startedWrites = made.state.writes;
    const rfq = await store.act({ type: "rfq-create", product: "Pistachio kernels",
      qty: 250, unit: "kg", company: "Gulf Foods", country: "Germany",
      email: "buyer@example.com", path: "export", person: person,
      requestId: "gap-rfq-1" });
    out.rfq = { ok: rfq.ok, storage: Boolean(rfq.storage), why: rfq.why || "",
      error: String(rfq.error || ""), writes: made.state.writes - startedWrites };

    const startedSend = made.state.writes;
    const note = await store.send({ fa: "سلام", en: "hello", to: "12345",
      channel: "internal", requestId: "gap-send-refused", person: person });
    out.send = { ok: note.ok, storage: Boolean(note.storage), why: note.why || "",
      error: String(note.error || ""), writes: made.state.writes - startedSend };

    out.refused = { sameDoc: JSON.stringify(store.snapshot().data) === docBefore,
      versionBefore: versionBefore, versionAfter: store.snapshot().version,
      doc: documentCounts(), db: counts() };

    /* A change that writes no trade row needs none of the trade tables: a buyer
       is still kept, and nothing of the trade tables is written. */
    const startedBuyer = made.state.writes;
    const buyer = await store.act({ type: "buyer-create", company: "Stage A buyer",
      country: "Germany", person: person, requestId: "gap-buyer-1" });
    out.buyer = { ok: buyer.ok, id: buyer.id || "",
      writes: made.state.writes - startedBuyer };
    out.afterBuyer = { version: store.snapshot().version, doc: documentCounts(),
      db: counts(), dbBefore: dbBefore };
  }

  process.stdout.write("STAGE-A:" + JSON.stringify(out) + "\n");
}

main().then(function () {
  process.exit(0);
}).catch(function (err) {
  process.stderr.write("[stage-a-child] " + String((err && err.stack) || err) + "\n");
  process.exit(1);
});
