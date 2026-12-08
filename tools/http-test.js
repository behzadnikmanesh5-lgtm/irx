/* The build runs this: the server is started for real, with a password set, and
   asked the questions that matter — what an anonymous caller gets, what the
   owner gets, and whether the site still answers. It runs in memory mode (no
   database is set here) and touches nothing outside this build: no file, no
   record, no outside host. A failure fails the publish. */

const { spawn } = require("child_process");
const nodePath = require("path");

const PORT = 8099;
const BASE = "http://127.0.0.1:" + PORT;
const PASSWORD = "build-check-only-not-a-real-password";

const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 120) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/* A request that never follows a redirect and never throws on a status: the
   status itself is what is being tested. */
async function ask(path, options) {
  const opts = Object.assign({ redirect: "manual" }, options || {});
  const res = await fetch(BASE + path, opts);
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text };
}

async function main() {
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      OWNER_PASSWORD: PASSWORD,
      OWNER_PASSWORD_HASH: "",
      DATABASE_URL: "",
      DATABASE_URL_DEV: "",
      BACKUP_SIGNING_KEY: "",
      TELEGRAM_BOT_TOKEN: "",
      IRX_API_KEY: ""
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });

  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await ask("/api/health");
      if (res.status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }

  if (!up) {
    console.error("[irx] http test could not start the server:\n" + log);
    child.kill("SIGKILL");
    process.exit(1);
  }

  try {
    /* ---- the public site keeps working ---- */
    const home = await ask("/");
    ok("the public catalogue answers", home.status === 200, "status " + home.status);
    ok("the public catalogue is the real page", home.text.indexOf("IRX") >= 0);

    /* ---- the owner's screens are refused without the session ---- */
    const command = await ask("/irx-command.html");
    ok("/irx-command.html is refused without a session", command.status === 401, "status " + command.status);
    ok("/irx-command.html shows a password field instead", command.text.indexOf('type="password"') >= 0);
    ok("/irx-command.html leaks no dashboard", command.text.indexOf("COMMAND CENTER") === -1);

    const board = await ask("/irx-board.html");
    ok("/irx-board.html is refused without a session", board.status === 401, "status " + board.status);

    /* ---- the records and the owner's routes are refused without the session ---- */
    const messages = await ask("/api/messages");
    ok("/api/messages is refused without a session", messages.status === 401, "status " + messages.status);
    ok("/api/messages returns no record", messages.text.indexOf("Nordhandel") === -1 && messages.text.indexOf('"messages"') === -1);

    const state = await ask("/api/state");
    ok("/api/state is refused without a session", state.status === 401, "status " + state.status);

    /* ---- the picture of the install is the owner's own, not a map for a
       visitor: which services are configured, which host a database sits on ---- */
    const system = await ask("/api/system");
    ok("/api/system is refused without a session", system.status === 401, "status " + system.status);
    ok("/api/system names no integration for a visitor",
      system.text.indexOf("integrations") === -1, system.text.slice(0, 80));

    const net = await ask("/api/net");
    ok("/api/net is refused without a session", net.status === 401, "status " + net.status);

    const publicStatus = await ask("/api/backup/status");
    ok("the public backup status carries no host or database",
      publicStatus.text.indexOf("neondb") === -1 && publicStatus.text.indexOf("ep-") === -1,
      publicStatus.text.slice(0, 120));
    ok("the public backup status says whether a restore could run",
      publicStatus.text.indexOf('"separate":') >= 0, publicStatus.text.slice(0, 120));

    const translate = await ask("/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ text: "سلام" })
    });
    ok("/api/translate is refused without a session", translate.status === 401, "status " + translate.status);

    const assistant = await ask("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ text: "hello" })
    });
    ok("/api/assistant is refused without a session", assistant.status === 401, "status " + assistant.status);

    const action = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] })
    });
    ok("/api/action is refused without a session", action.status === 401, "status " + action.status);

    /* The reports are the project's own documents, kept in docs/ and readable
       only by the owner: they name what is not done yet. */
    const plan = await ask("/api/plan");
    ok("the plan is refused without a session", plan.status === 401, "status " + plan.status);
    const migration = await ask("/api/migration");
    ok("the migration review is refused without a session", migration.status === 401,
      "status " + migration.status);
    const readiness = await ask("/api/readiness");
    ok("the readiness report is refused without a session", readiness.status === 401,
      "status " + readiness.status);

    /* ---- the private folders stay private ---- */
    const docs = await ask("/docs/BACKUP.md");
    ok("/docs/ is not served", docs.status === 404, "status " + docs.status);
    const serverFile = await ask("/server/index.js");
    ok("/server/ is not served", serverFile.status === 404, "status " + serverFile.status);

    /* ---- the security headers are on the answer ---- */
    ok("nosniff is sent", String(home.headers.get("x-content-type-options") || "") === "nosniff");
    ok("a referrer policy is sent", Boolean(home.headers.get("referrer-policy")));
    const csp = String(home.headers.get("content-security-policy-report-only") || "");
    ok("a report-only CSP is sent", csp.indexOf("default-src") >= 0);
    ok("the CSP names no outside host", csp.indexOf("http") === -1, csp.slice(0, 60));

    /* ---- the wrong password is refused, the right one works ---- */
    const wrong = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password" })
    });
    ok("a wrong password is refused", wrong.status === 401, "status " + wrong.status);

    const right = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    ok("the owner's password signs in", right.status === 200, "status " + right.status);
    const cookie = String(right.headers.get("set-cookie") || "").split(";")[0];
    ok("the sign-in sets a session cookie", cookie.indexOf("irx_session=") === 0);
    ok("the cookie is HttpOnly", String(right.headers.get("set-cookie") || "").indexOf("HttpOnly") >= 0);

    /* ---- the owner still gets everything: the guard did not break the app ---- */
    const ownMessages = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("the owner reads the inbox", ownMessages.status === 200, "status " + ownMessages.status);

    const ownState = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the owner reads the records", ownState.status === 200, "status " + ownState.status);

    const ownSystem = await ask("/api/system", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner sees which services are configured", ownSystem.status === 200,
      "status " + ownSystem.status);
    ok("the owner's status names the integrations",
      ownSystem.text.indexOf('"integrations"') >= 0, ownSystem.text.slice(0, 80));

    const ownMigration = await ask("/api/migration",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the migration review", ownMigration.status === 200,
      "status " + ownMigration.status);

    const ownReadiness = await ask("/api/readiness",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the readiness report", ownReadiness.status === 200,
      "status " + ownReadiness.status);
    ok("the readiness report is the document itself",
      ownReadiness.text.indexOf("Final Readiness") >= 0, ownReadiness.text.slice(0, 80));
    ok("the migration review is the document itself",
      ownMigration.text.indexOf("بازبینی طرح مرحلهٔ ۳ و ۴") >= 0,
      ownMigration.text.slice(0, 80));

    /* ---- the owner's report: numbers counted from the records, read-only ---- */
    const beforeReport = await ask("/api/state", { headers: { cookie: cookie } });
    let beforeVersion = 0;
    let buyersInState = 0;
    let rfqsInState = 0;
    try {
      const doc = JSON.parse(beforeReport.text);
      beforeVersion = Number(doc.version) || 0;
      buyersInState = (doc.data.buyers || []).length;
      rfqsInState = (doc.data.rfqs || []).length;
    } catch (err) { beforeVersion = 0; }

    const reportAnon = await ask("/api/report");
    ok("the report is refused without a session", reportAnon.status === 401,
      "status " + reportAnon.status);

    const reportJSON = await ask("/api/report",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the report", reportJSON.status === 200, "status " + reportJSON.status);
    let counted = {};
    try { counted = JSON.parse(reportJSON.text); } catch (err) { counted = {}; }
    ok("the report counts the buyers it was given",
      Boolean(counted.buyers) && counted.buyers.total === buyersInState,
      (counted.buyers && counted.buyers.total) + " of " + buyersInState);
    ok("the report counts the RFQs it was given",
      Boolean(counted.rfqs) && counted.rfqs.total === rfqsInState,
      (counted.rfqs && counted.rfqs.total) + " of " + rfqsInState);
    ok("the report carries no email", reportJSON.text.indexOf("@") === -1,
      reportJSON.text.slice(0, 80));
    ok("the report carries no supplier name",
      reportJSON.text.indexOf("Nordlicht") === -1, reportJSON.text.slice(0, 80));

    const reportCSV = await ask("/api/report?format=csv",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the CSV report answers", reportCSV.status === 200, "status " + reportCSV.status);
    ok("the CSV report is sent as a CSV",
      String(reportCSV.headers.get("content-type") || "").indexOf("text/csv") >= 0,
      reportCSV.headers.get("content-type"));
    ok("the CSV report starts with its header",
      reportCSV.text.replace(/^\uFEFF/, "").split("\n")[0] === "section,key,value",
      reportCSV.text.slice(0, 40));
    ok("the CSV report carries no email", reportCSV.text.indexOf("@") === -1,
      reportCSV.text.slice(0, 80));

    const reportBad = await ask("/api/report?format=xml",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("an unknown report format is refused", reportBad.status === 400,
      "status " + reportBad.status);

    const afterReport = await ask("/api/state", { headers: { cookie: cookie } });
    let afterVersion = 0;
    try { afterVersion = Number(JSON.parse(afterReport.text).version) || 0; } catch (err) {}
    ok("the report writes nothing", afterVersion === beforeVersion,
      beforeVersion + " to " + afterVersion);

    /* ---- scenario F: a caller without the session cannot see a supplier's own
       file, and cannot reach any owner route that carries one ---- */
    const privateRoutes = ["/api/state", "/api/intake", "/api/report", "/api/messages",
      "/api/system", "/api/net"];
    let leakedRoutes = 0;
    for (const route of privateRoutes) {
      const answer = await ask(route);
      if (answer.status !== 401) leakedRoutes += 1;
      if (answer.text.indexOf("Nordlicht") >= 0 || answer.text.indexOf("@example.com") >= 0) {
        leakedRoutes += 1;
      }
    }
    ok("no owner route answers a caller without the session", leakedRoutes === 0,
      String(leakedRoutes));

    /* A wrong session is as good as none: a cookie signed with another key is
       refused by every one of those routes. */
    let forgedLeaks = 0;
    for (const route of privateRoutes) {
      const answer = await ask(route, { headers: { cookie: "irx_session=not.a-real-signature" } });
      if (answer.status !== 401) forgedLeaks += 1;
    }
    ok("a forged session opens no owner route", forgedLeaks === 0, String(forgedLeaks));

    const ownCommand = await ask("/irx-command.html", { headers: { cookie: cookie } });
    ok("the owner opens the dashboard", ownCommand.status === 200, "status " + ownCommand.status);
    /* The dashboard is one large document (about 200,000 characters); the
       sign-in card is about 1,500. Size alone tells them apart, and it does not
       depend on any word the dashboard also happens to contain. */
    ok("the owner gets the real dashboard, not the sign-in card",
      ownCommand.text.length > 20000, "length " + ownCommand.text.length);

    /* ---- nothing is sent without the owner, and nothing is sent by an AI ---- */
    const sendAnon = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ fa: "سلام", en: "Hello", buyer: "Test" })
    });
    ok("a message is refused without a session", sendAnon.status === 401,
      "status " + sendAnon.status);

    const sendNoHeader = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie },
      body: JSON.stringify({ fa: "سلام", en: "Hello", buyer: "Test" })
    });
    ok("a message is refused without the change header", sendNoHeader.status === 401,
      "status " + sendNoHeader.status);

    const sent = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ fa: "سلام، نمونه", en: "Hello, a test", buyer: "Test" })
    });
    ok("the owner prepares a message", sent.status === 200, "status " + sent.status);
    ok("a prepared message is not sent while the channel is off",
      sent.text.indexOf('"sent":false') >= 0, sent.text.slice(0, 80));
    let messageId = "";
    try { messageId = String(JSON.parse(sent.text).id || ""); } catch (err) { messageId = ""; }
    ok("the prepared message has its number", Boolean(messageId), sent.text.slice(0, 80));

    /* ---- a message goes to the trash and comes back ---- */
    const inbox = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("the prepared message is in the inbox", inbox.text.indexOf(messageId) >= 0,
      inbox.text.slice(0, 80));

    const binned = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "message-delete", id: messageId })
    });
    ok("a message is moved to the trash", binned.status === 200, "status " + binned.status);

    const afterDelete = await ask("/api/state", { headers: { cookie: cookie } });
    let trashId = "";
    let stillThere = true;
    try {
      const data = JSON.parse(afterDelete.text).data;
      stillThere = (data.messages || []).some(function (item) { return item.id === messageId; });
      trashId = String(((data.trash || [])[0] || {}).id || "");
    } catch (err) { trashId = ""; }
    ok("the message is out of the inbox", stillThere === false, messageId);
    ok("the trash holds the message", Boolean(trashId));

    const putBack = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "message-back", id: trashId })
    });
    ok("the message is put back", putBack.status === 200, "status " + putBack.status);

    const afterRestore = await ask("/api/state", { headers: { cookie: cookie } });
    let backInInbox = false;
    try {
      const data = JSON.parse(afterRestore.text).data;
      backInInbox = (data.messages || []).some(function (item) { return item.id === messageId; });
    } catch (err) { backInInbox = false; }
    ok("the message is in the inbox again", backInInbox === true, messageId);

    /* ---- the supplier showcase: a file opens, nothing is published ---- */
    const emptyShowcase = await ask("/api/public/showcase");
    ok("the public showcase answers", emptyShowcase.status === 200, "status " + emptyShowcase.status);
    ok("nothing is published before approval", emptyShowcase.text.indexOf('"items":[]') >= 0,
      emptyShowcase.text.slice(0, 80));

    const registered = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", country: "Iran", category: "nuts",
        description: "Shelled pistachios, 500 kg a month. Telegram @nordlicht_nuts",
        company: "Nordlicht Handel GmbH",
        contact: "Frau Müller", email: "buyer@example.com", phone: "+49 40 1234567" })
    });
    ok("a supplier registers a product", registered.status === 200, "status " + registered.status);
    ok("the registration returns a file number", registered.text.indexOf('"code":"IRX-SUP-') >= 0,
      registered.text.slice(0, 80));
    ok("the registration returns no private data", registered.text.indexOf("Nordlicht") === -1 &&
      registered.text.indexOf("buyer@example.com") === -1, registered.text.slice(0, 80));

    const againSupplier = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", country: "Iran",
        email: "buyer@example.com", company: "Nordlicht Handel GmbH" })
    });
    ok("the same product from the same supplier is one file", againSupplier.status === 409,
      "status " + againSupplier.status);

    const weaponSupplier = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "rifle", country: "Iran", company: "Test",
        email: "x@example.com" })
    });
    ok("a weapons product is refused", weaponSupplier.status === 422,
      "status " + weaponSupplier.status);

    const hidden = await ask("/api/public/showcase");
    ok("a file under review is not published", hidden.text.indexOf("pistachio") === -1,
      hidden.text.slice(0, 80));
    ok("the showcase carries no supplier", hidden.text.indexOf("Nordlicht") === -1 &&
      hidden.text.indexOf("buyer@example.com") === -1, hidden.text.slice(0, 80));

    const queue = await ask("/api/intake");
    ok("the supplier queue is refused without a session", queue.status === 401,
      "status " + queue.status);

    const ownQueue = await ask("/api/intake", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the supplier queue", ownQueue.status === 200, "status " + ownQueue.status);
    ok("the owner sees the private fields", ownQueue.text.indexOf("Nordlicht Handel GmbH") >= 0);
    ok("the owner sees the contact hidden in the public text",
      ownQueue.text.indexOf('"handle":true') >= 0 || ownQueue.text.indexOf('"email":true') >= 0,
      ownQueue.text.slice(0, 200));
    let fileId = "";
    try {
      fileId = String(JSON.parse(ownQueue.text).items[0].id || "");
    } catch (err) { fileId = ""; }
    ok("the queue names the file", Boolean(fileId), ownQueue.text.slice(0, 80));

    const approved = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "intake-move", id: fileId, status: "approved" })
    });
    ok("the owner approves the file", approved.status === 200, "status " + approved.status);

    const published = await ask("/api/public/showcase");
    ok("an approved product is published", published.text.indexOf("pistachio") >= 0,
      published.text.slice(0, 80));
    ok("the published card names no supplier", published.text.indexOf("Nordlicht") === -1 &&
      published.text.indexOf("buyer@example.com") === -1 &&
      published.text.indexOf("+49") === -1, published.text.slice(0, 120));
    ok("the published text carries no handle", published.text.indexOf("@nordlicht_nuts") === -1,
      published.text.slice(0, 160));

    const unknownFile = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "intake-move", id: "SUP-INT-none", status: "approved" })
    });
    ok("an unknown supplier file is refused", unknownFile.status === 400,
      "status " + unknownFile.status);

    /* ---- the activity log is written by the server, not by the page ---- */
    const forgeLog = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "log", rows: [] })
    });
    ok("a page cannot rewrite the activity log", forgeLog.status === 400,
      "status " + forgeLog.status);

    /* ---- the backup routes: nothing is written, and a restore that would reach
       the live database is refused before anything is read ---- */
    const backupFile = await ask("/api/backup");
    ok("the backup is refused without a session", backupFile.status === 401,
      "status " + backupFile.status);

    /* ---- a backup is only handed out when it can be signed ---- */
    const ownBackup = await ask("/api/backup", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("a backup without a signing key is refused", ownBackup.status === 409,
      "status " + ownBackup.status);
    ok("the refusal names the key", ownBackup.text.indexOf("BACKUP_SIGNING_KEY") >= 0,
      ownBackup.text.slice(0, 100));

    const backupStatus = await ask("/api/backup/status",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the status says whether a backup can be signed",
      backupStatus.text.indexOf('"signing":{"ok":false') >= 0,
      backupStatus.text.slice(0, 200));
    ok("the status never echoes the key",
      backupStatus.text.indexOf("build-check") === -1, backupStatus.text.slice(0, 200));
    const testRun = await ask("/api/backup/selftest", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" }, body: "{}" });
    ok("the restore test is refused without a session", testRun.status === 401,
      "status " + testRun.status);
    const unsafeRestore = await ask("/api/restore", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ backup: null }) });
    /* No development connection is set here, so the route answers 501 before it
       reads the file or asks who is calling: the live database is never the
       target of a restore. */
    ok("a restore without a separate environment is refused", unsafeRestore.status === 501,
      "status " + unsafeRestore.status);
    ok("the refusal names the missing setting",
      unsafeRestore.text.indexOf("DATABASE_URL_DEV") >= 0, unsafeRestore.text.slice(0, 100));

    /* ---- the same request twice is one change, not two ---- */
    const once = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", requestId: "build-idem-1",
        rows: [{ id: "C-IDEM-1", name: "One change", title: "test", channel: "test" }] }) };
    const firstWrite = await ask("/api/action", once);
    ok("the first request is applied", firstWrite.status === 200, "status " + firstWrite.status);
    let firstVersion = 0;
    try { firstVersion = Number(JSON.parse(firstWrite.text).version) || 0; } catch (err) {}
    const secondWrite = await ask("/api/action", once);
    ok("a repeated request is answered, not refused", secondWrite.status === 200,
      "status " + secondWrite.status);
    ok("a repeated request says it is a repeat",
      secondWrite.text.indexOf('"repeated":true') >= 0, secondWrite.text.slice(0, 120));
    let secondVersion = 0;
    try { secondVersion = Number(JSON.parse(secondWrite.text).version) || 0; } catch (err) {}
    ok("a repeated request writes nothing", secondVersion === firstVersion,
      firstVersion + " to " + secondVersion);
    /* Where the change really went: the build has no database, so the answer
       must say memory and never call a memory copy a database write. */
    ok("a change says where it was saved",
      firstWrite.text.indexOf('"storage":"memory"') >= 0, firstWrite.text.slice(0, 120));

    const oneMessage = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ fa: "یک پیام", en: "One message", buyer: "Test",
        requestId: "build-idem-2" }) };
    const sentOnce = await ask("/api/message", oneMessage);
    let sentId = "";
    try { sentId = String(JSON.parse(sentOnce.text).id || ""); } catch (err) {}
    const sentTwice = await ask("/api/message", oneMessage);
    let twiceId = "";
    try { twiceId = String(JSON.parse(sentTwice.text).id || ""); } catch (err) {}
    ok("a repeated send is the same message", Boolean(sentId) && sentId === twiceId,
      sentId + " then " + twiceId);
    const inboxAfter = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("a repeated send leaves one message", (function () {
      try {
        const list = JSON.parse(inboxAfter.text).messages || [];
        return list.filter(function (item) { return item.id === sentId; }).length === 1;
      } catch (err) { return false; }
    })());

    /* ---- scenario C: a lost deal keeps its reason, its history, and settles
       the tasks that were tied to it ---- */
    const beforeDeals = await ask("/api/state", { headers: { cookie: cookie } });
    let dealId = "";
    let secondDeal = "";
    let taskId = "";
    let dealsInState = 0;
    try {
      const data = JSON.parse(beforeDeals.text).data;
      /* A completed deal is not marked lost afterwards, so the test picks the
         deals that are still running. */
      const running = (data.deals || []).filter(function (item) {
        return item.stage !== "closed" && item.stage !== "lost";
      });
      dealId = String((running[0] || {}).id || "");
      secondDeal = String((running[1] || (data.deals || [])[0] || {}).id || "");
      taskId = String(((data.tasks || [])[0] || {}).id || "");
      dealsInState = (data.deals || []).length;
    } catch (err) { dealId = ""; }
    ok("the records name a deal and a task", Boolean(dealId) && Boolean(secondDeal) &&
      Boolean(taskId), dealsInState);

    const lostNoReason = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, tasks: [taskId] })
    });
    ok("a lost deal without a reason is refused", lostNoReason.status === 400,
      "status " + lostNoReason.status);

    const lostUnknownTask = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: secondDeal, reason: "price",
        tasks: ["TASK-none"] })
    });
    ok("an unknown task refuses the whole change", lostUnknownTask.status === 400,
      "status " + lostUnknownTask.status);

    const lost = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, reason: "buyer chose another supplier",
        tasks: [taskId] })
    });
    ok("the owner marks a deal lost", lost.status === 200, "status " + lost.status);

    const afterLost = await ask("/api/state", { headers: { cookie: cookie } });
    let lostDeal = null;
    let lostTask = null;
    let otherDeal = null;
    try {
      const data = JSON.parse(afterLost.text).data;
      lostDeal = (data.deals || []).filter(function (item) { return item.id === dealId; })[0];
      otherDeal = (data.deals || []).filter(function (item) { return item.id === secondDeal; })[0];
      lostTask = (data.tasks || []).filter(function (item) { return item.id === taskId; })[0];
    } catch (err) { lostDeal = null; }
    ok("the deal is lost", Boolean(lostDeal) && lostDeal.stage === "lost",
      lostDeal && lostDeal.stage);
    ok("the deal keeps its reason", Boolean(lostDeal) &&
      String(lostDeal.lostReason).indexOf("another supplier") >= 0,
      lostDeal && lostDeal.lostReason);
    ok("the deal keeps its history", Boolean(lostDeal) && Array.isArray(lostDeal.history) &&
      lostDeal.history.length > 0 && lostDeal.history[0].to === "lost",
      lostDeal && lostDeal.history && lostDeal.history.length);
    ok("the tied task is settled, not left open", Boolean(lostTask) &&
      lostTask.status === "cancelled", lostTask && lostTask.status);
    ok("the other deal is untouched", Boolean(otherDeal) && otherDeal.stage !== "lost",
      otherDeal && otherDeal.stage);
    ok("no deal is lost by counting", (function () {
      try {
        return JSON.parse(afterLost.text).data.deals.length === dealsInState;
      } catch (err) { return false; }
    })());

    const lostAgain = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, reason: "again", tasks: [] })
    });
    ok("a repeated lost request is refused", lostAgain.status === 400,
      "status " + lostAgain.status);

    const historyOnce = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the repeated request adds no second history line", (function () {
      try {
        const data = JSON.parse(historyOnce.text).data;
        const deal = data.deals.filter(function (item) { return item.id === dealId; })[0];
        return deal.history.filter(function (line) { return line.to === "lost"; }).length === 1;
      } catch (err) { return false; }
    })());

    /* ---- a contact goes to the trash and comes back ---- */
    const book = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "C-TRASH-1", name: "Trash Test", title: "buyer", channel: "test", at: 1 }] })
    });
    ok("a contact is written", book.status === 200, "status " + book.status);

    const contactGone = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-delete", id: "C-TRASH-1" })
    });
    ok("a contact is moved to the trash", contactGone.status === 200,
      "status " + contactGone.status);

    const bookAfter = await ask("/api/state", { headers: { cookie: cookie } });
    let inBook = true;
    let contactTrashId = "";
    try {
      const data = JSON.parse(bookAfter.text).data;
      inBook = (data.contacts || []).some(function (one) { return one.id === "C-TRASH-1"; });
      contactTrashId = String(((data.trash || []).filter(function (one) {
        return one.kind === "contact";
      })[0] || {}).id || "");
    } catch (err) { contactTrashId = ""; }
    ok("the contact is out of the book", inBook === false);
    ok("the trash holds the contact", Boolean(contactTrashId));

    const contactBack = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-back", id: contactTrashId })
    });
    ok("the contact is put back", contactBack.status === 200, "status " + contactBack.status);

    const bookAgain = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the contact is in the book again, with its id", (function () {
      try {
        const data = JSON.parse(bookAgain.text).data;
        return (data.contacts || []).filter(function (one) { return one.id === "C-TRASH-1"; })
          .length === 1;
      } catch (err) { return false; }
    })());

    const noContact = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-delete", id: "C-none" })
    });
    ok("an unknown contact is refused", noContact.status === 400, "status " + noContact.status);

    /* ---- the channel link is taken off the contact, not the contact ---- */
    await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "C-CHANNEL-1", name: "Channel Test", title: "buyer", channel: "telegram", at: 1 }] })
    });
    const channelOff = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-channel", id: "C-CHANNEL-1" })
    });
    ok("the channel is taken off the contact", channelOff.status === 200,
      "status " + channelOff.status);
    const afterChannel = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the contact stays, without its channel", (function () {
      try {
        const one = (JSON.parse(afterChannel.text).data.contacts || [])
          .filter(function (item) { return item.id === "C-CHANNEL-1"; })[0];
        return Boolean(one) && one.channel === "";
      } catch (err) { return false; }
    })());
    const channelAgain = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-channel", id: "C-CHANNEL-1" })
    });
    ok("a contact with no channel is refused, not deleted", channelAgain.status === 400,
      "status " + channelAgain.status);

    /* ---- a change with the session but without the page's own header is refused ---- */
    const noHeader = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] })
    });
    ok("a change without the change header is refused", noHeader.status === 401, "status " + noHeader.status);

    /* ---- a session is not a licence to rewrite the records without end ----
       The ceiling is 120 changes per address per minute and the changes above
       count towards it, so the loop counts how many are accepted before the
       first refusal instead of assuming a number. */
    const change = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] }) };
    let accepted = 0;
    let refused = 0;
    for (let i = 0; i < 200; i += 1) {
      const sent = await ask("/api/action", change);
      if (sent.status === 429) { refused = sent.status; break; }
      if (sent.status === 200) accepted += 1;
    }
    ok("changes are accepted up to a ceiling", accepted >= 100, "accepted " + accepted);
    ok("the ceiling is the one the server names", accepted <= 120, "accepted " + accepted);
    ok("a change past the ceiling is refused", refused === 429, "refused " + refused);

    /* ---- signing out ends the session ---- */
    const out = await ask("/api/auth/logout", {
      method: "POST",
      headers: { "x-irx-csrf": "1", cookie: cookie }
    });
    ok("signing out is accepted", out.status === 200, "status " + out.status);

    /* ---- a path that climbs out of the folder reaches nothing private ----
       A dot segment is either normalized away by the URL parser or refused by
       the server, and in no case is the body a file of the project's own. */
    const climbs = ["/..%2fserver%2findex.js", "/..%2f..%2fpackage.json",
      "/%2e%2e/docs/BACKUP.md", "/..%5cserver%5cindex.js", "/../.git/config"];
    for (const climb of climbs) {
      const res = await ask(climb);
      ok(climb + " is not served", res.status !== 200, "status " + res.status);
      ok(climb + " returns no source", res.text.indexOf("createServer") === -1 &&
        res.text.indexOf("require(") === -1, res.text.slice(0, 60));
    }

    /* ---- no answer carries a secret: not a connection string, not a key ---- */
    const quiet = [["/api/health", await ask("/api/health")],
      ["/api/system", await ask("/api/system")],
      ["/api/backup/status", await ask("/api/backup/status")]];
    for (const [name, res] of quiet) {
      const body = res.text || "";
      const clean = body.indexOf("postgresql://") === -1 && body.indexOf("postgres://") === -1 &&
        body.indexOf("npg_") === -1 && body.indexOf(PASSWORD) === -1;
      ok(name + " carries no connection string and no key", clean, body.slice(0, 60));
    }

    /* ---- the hard rule: a weapons request is refused, a real one is taken ---- */
    const weapons = await ask("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "rifle", message: "500 rifles, delivered",
        company: "Test Buyer", email: "buyer@example.com", country: "Germany" })
    });
    ok("a weapons request is refused", weapons.status === 422, "status " + weapons.status);

    const normal = await ask("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "Please quote 500 kg.",
        company: "Test Buyer", email: "buyer@example.com", country: "Germany",
        quantity: "500 kg" })
    });
    ok("a normal request is accepted", normal.status === 200, "status " + normal.status);
    ok("the accepted request returns its number", normal.text.indexOf('"id":"RFQ-') >= 0,
      normal.text.slice(0, 80));

    /* ---- a wrong password cannot be retried without end ---- */
    let lastTry = 0;
    for (let i = 0; i < 5; i += 1) {
      const tryAgain = await ask("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ password: "not-the-password-" + i })
      });
      lastTry = tryAgain.status;
    }
    ok("each of five wrong passwords is refused", lastTry === 401, "status " + lastTry);

    const sixth = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password-again" })
    });
    ok("the sixth attempt is blocked", sixth.status === 429, "status " + sixth.status);
  } finally {
    child.kill("SIGKILL");
  }

  if (failures.length) {
    console.error("[irx] http test FAILED: " + failures.join(" | "));
    process.exit(1);
  }

  console.log("[irx] http test: " + passed + " checks passed");
}

main().catch(function (err) {
  console.error("[irx] http test failed:", (err && err.message) || err);
  process.exit(1);
});
