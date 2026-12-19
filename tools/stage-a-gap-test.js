/* IRX — the two Stage A gaps that need the database path, proven with a
   stand-in database and a real restart of the Store, with no database, no
   network, no channel and no external message.

   What it proves (the rules themselves are server/store.js and server/db.js):

   1. A message whose repeat is answered from the Outbox row after a real
      restart. A second process is started (its memory, and with it the repeat
      map, is empty), it reads the document back from the stand-in database's
      file, and the same request is made again: the answer is the first
      message's id, and nothing is written — no message, no Outbox row, no
      audit line, and the version does not move. The same for the page's own
      route (store.send).

   2. A change refused, before anything is written, when the database does not
      have the trade tables the migration makes: the stand-in database is
      opened without them, the store starts on it (Postgres mode, trade core
      off), an RFQ and a message are both refused with a storage refusal and
      no statement of any kind is written; the document, the version and the
      rows stay exactly as they were. A change that writes no trade row (a
      buyer) is still kept, and writes nothing of the trade tables.

   What it does NOT prove, and does not claim: real PostgreSQL behaviour —
   two concurrent writers, an error the server raises mid-transaction, a lost
   connection or a crash. Those need a real database and are reported as NOT
   RUN. */

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const nodePath = require("path");

const CHILD = nodePath.join(__dirname, "stage-a-child.js");

const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 200) + ")" : ""));
}

function run(file, step, mode) {
  const answer = spawnSync(process.execPath, [CHILD, file, step, mode], {
    encoding: "utf8",
    env: Object.assign({}, process.env, { IRX_ENV: "preview", DATABASE_URL: "" })
  });
  const text = String(answer.stdout || "");
  const line = text.split("\n").filter(function (one) {
    return one.indexOf("STAGE-A:") === 0;
  })[0];
  if (!line) {
    return { ok: false, error: "the step " + step + " printed no answer: " +
      String(answer.stderr || "").slice(0, 400) };
  }
  try {
    return { ok: true, value: JSON.parse(line.slice("STAGE-A:".length)) };
  } catch (err) {
    return { ok: false, error: "the step " + step + " printed no JSON: " + err.message };
  }
}

function fail(name, result) {
  ok(name, false, result && result.error ? result.error : "no answer");
}

function main() {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "irx-stage-a-"));

  try {
    /* ---- Gap 1: the Outbox row after a real restart of the Store ---- */
    const first = nodePath.join(dir, "restart.json");

    const opened = run(first, "message", "trade");
    if (!opened.ok) {
      fail("the store starts on the stand-in database and writes the first message", opened);
    } else {
      ok("the store starts in Postgres mode on the stand-in database, the trade core on",
        opened.value.mode === "postgres" && opened.value.storage === "postgres" &&
        opened.value.pool === true && opened.value.trade === true &&
        opened.value.snapshotTrade === true,
        JSON.stringify([opened.value.mode, opened.value.storage, opened.value.pool,
          opened.value.trade, opened.value.reason]));
      ok("the first message writes the message, its outbox row and its audit line together",
        opened.value.call.ok === true && opened.value.call.repeated === false &&
        opened.value.call.writes > 0 && opened.value.call.reply &&
        opened.value.call.reply.queued === true &&
        opened.value.db.messages === 1 && opened.value.db.outbox === 1 &&
        opened.value.db.audit === 1 && opened.value.after.messages === 1 &&
        opened.value.after.outbox === 1,
        JSON.stringify(opened.value.call));
    }
    const firstId = opened.ok ? String(opened.value.call.id || "") : "";

    /* A second process is a real restart: it has no memory of the first, and it
       reads the document back from the stand-in database's file. */
    const restarted = run(first, "message-repeat", "trade");
    if (!restarted.ok) {
      fail("the same message request after the restart is answered from the Outbox row", restarted);
    } else {
      ok("a fresh process reads the message and the outbox row back from the database",
        restarted.value.mode === "postgres" && restarted.value.loaded.messages === 1 &&
        restarted.value.loaded.outbox === 1 && restarted.value.db.outbox === 1,
        JSON.stringify(restarted.value.loaded));
      ok("the repeat after the restart is answered with the first message and writes nothing",
        restarted.value.call.ok === true && restarted.value.call.repeated === true &&
        restarted.value.call.id === firstId && restarted.value.call.writes === 0 &&
        restarted.value.call.reply && restarted.value.call.reply.repeated === true &&
        restarted.value.call.reply.id === firstId &&
        restarted.value.call.versionAfter === restarted.value.call.versionBefore,
        JSON.stringify(restarted.value.call));
      ok("the repeat after the restart adds no message, no outbox row and no audit line",
        restarted.value.db.messages === 1 && restarted.value.db.outbox === 1 &&
        restarted.value.db.audit === 1 && restarted.value.after.messages === 1 &&
        restarted.value.after.outbox === 1,
        JSON.stringify([restarted.value.db, restarted.value.after]));
    }

    const sent = run(first, "send", "trade");
    if (!sent.ok) {
      fail("the page's message is written with its outbox row and its audit line", sent);
    } else {
      ok("the page's message is written with its outbox row and its audit line",
        sent.value.call.ok === true && sent.value.call.repeated === false &&
        sent.value.call.queued === true && sent.value.call.writes > 0 &&
        sent.value.db.messages === 2 && sent.value.db.outbox === 2 &&
        sent.value.db.audit === 2,
        JSON.stringify(sent.value.call));
    }
    const sentId = sent.ok ? String(sent.value.call.id || "") : "";

    const sentAgain = run(first, "send-repeat", "trade");
    if (!sentAgain.ok) {
      fail("the page's repeat after the restart is answered from the Outbox row", sentAgain);
    } else {
      ok("the page's repeat after the restart is answered with the first message and writes nothing",
        sentAgain.value.call.ok === true && sentAgain.value.call.repeated === true &&
        sentAgain.value.call.id === sentId && sentAgain.value.call.writes === 0 &&
        sentAgain.value.db.messages === 2 && sentAgain.value.db.outbox === 2 &&
        sentAgain.value.db.audit === 2,
        JSON.stringify(sentAgain.value.call));
    }

    let kept = null;
    try { kept = JSON.parse(fs.readFileSync(first, "utf8")); } catch (err) { kept = null; }
    ok("the database file keeps two messages, two outbox rows with their request keys, two audit lines",
      Boolean(kept) && (kept.rows.messages || []).length === 2 &&
      (kept.rows.outbox || []).length === 2 &&
      (kept.rows.outbox || []).filter(function (row) {
        return row.idempotency_key === "REQ:gap-msg-1";
      }).length === 1 &&
      (kept.rows.outbox || []).filter(function (row) {
        return row.idempotency_key === "REQ:gap-send-1";
      }).length === 1 &&
      (kept.rows.audit_event || []).length === 2,
      kept ? JSON.stringify([(kept.rows.messages || []).length,
        (kept.rows.outbox || []).length, (kept.rows.audit_event || []).length])
        : "the stand-in database's file was not written");

    /* ---- Gap 2: refused before writing, without the trade tables ---- */
    const second = nodePath.join(dir, "no-trade.json");
    const refused = run(second, "refuse-trade", "notrade");

    if (!refused.ok) {
      fail("a change is refused before writing when the trade tables are absent", refused);
    } else {
      ok("the store starts in Postgres mode on a database without the trade tables",
        refused.value.mode === "postgres" && refused.value.storage === "postgres" &&
        refused.value.pool === true && refused.value.trade === false &&
        refused.value.snapshotTrade === false,
        JSON.stringify([refused.value.mode, refused.value.trade, refused.value.snapshotTrade]));
      ok("an RFQ is refused before a single statement is written when the trade tables are absent",
        refused.value.rfq.ok === false && refused.value.rfq.storage === true &&
        refused.value.rfq.why === "a missing table" && refused.value.rfq.writes === 0,
        JSON.stringify(refused.value.rfq));
      ok("a message is refused before a single statement is written when the trade tables are absent",
        refused.value.send.ok === false && refused.value.send.storage === true &&
        refused.value.send.writes === 0,
        JSON.stringify(refused.value.send));
      const dbKeys = ["messages", "outbox", "audit", "rfqs", "requests", "buyers", "tasks", "alerts"];
      const docKeys = ["messages", "outbox", "rfqs", "requests", "buyers", "tasks", "alerts"];
      ok("the refusals leave the document, the version and the rows exactly as they were",
        refused.value.refused.sameDoc === true &&
        refused.value.refused.versionAfter === refused.value.refused.versionBefore &&
        dbKeys.every(function (key) {
          return refused.value.refused.db[key] === refused.value.afterBuyer.dbBefore[key];
        }) &&
        docKeys.every(function (key) {
          return refused.value.refused.doc[key] === refused.value.afterBuyer.dbBefore[key];
        }),
        JSON.stringify(refused.value.refused));
      ok("a change that writes no trade row is still kept, and writes nothing of the trade tables",
        refused.value.buyer.ok === true &&
        refused.value.afterBuyer.db.buyers === refused.value.afterBuyer.dbBefore.buyers + 1 &&
        refused.value.afterBuyer.doc.buyers === refused.value.afterBuyer.dbBefore.buyers + 1 &&
        ["messages", "outbox", "audit", "rfqs", "requests", "tasks", "alerts"].every(function (key) {
          return refused.value.afterBuyer.db[key] === refused.value.afterBuyer.dbBefore[key];
        }),
        JSON.stringify(refused.value.afterBuyer));
    }

    let fileCheck = null;
    try { fileCheck = JSON.parse(fs.readFileSync(second, "utf8")); } catch (err) { fileCheck = null; }
    ok("the database file itself has none of the trade tables",
      Boolean(fileCheck) &&
      ["requests", "offers", "auctions", "auction_participants", "auction_bids",
        "audit_event", "outbox"].every(function (table) {
        return fileCheck.tables.indexOf(table) === -1 &&
          !Object.prototype.hasOwnProperty.call(fileCheck.rows, table);
      }),
      fileCheck ? fileCheck.tables.join(",") : "the stand-in database's file was not written");
    ok("the database file keeps the buyer that was accepted and nothing of the trade core",
      Boolean(fileCheck) && (fileCheck.rows.buyers || []).some(function (row) {
        return refused.ok && row.id === refused.value.buyer.id;
      }) &&
      (fileCheck.rows.buyers || []).length === refused.value.afterBuyer.dbBefore.buyers + 1 &&
      (fileCheck.rows.rfqs || []).length === refused.value.afterBuyer.dbBefore.rfqs &&
      (fileCheck.rows.requests || []).length === 0 &&
      (fileCheck.rows.messages || []).length === 0 &&
      (fileCheck.rows.outbox || []).length === 0 &&
      (fileCheck.rows.audit_event || []).length === 0,
      fileCheck ? JSON.stringify([(fileCheck.rows.buyers || []).length,
        (fileCheck.rows.rfqs || []).length]) : "the stand-in database's file was not written");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  if (failures.length) {
    console.error("[irx] stage-a-gap FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] stage-a-gap: " + passed + " checks passed");
}

main();
