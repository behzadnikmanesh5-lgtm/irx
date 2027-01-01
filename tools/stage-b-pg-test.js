/* IRX — Stage B on a real, isolated and disposable PostgreSQL: the supplier's own
   file and its answer, the buyer's edit, the provider registry, the duplicate
   check and the company 360 view, over HTTP against the real server and the real
   database. It proves what the memory suites cannot: the rows are in PostgreSQL,
   they read back after a real process restart, a failed commit rolls the whole
   transaction back, one account does not read or change another's row, the
   permissions hold, and a database without the trade tables refuses before
   writing.

   It runs only when IRX_PG_TEST_URL is set, and only on a local or test database
   whose name is not the live string: it drops and recreates the public schema of
   that database and runs migrations 001 to 005 in it. It never opens
   DATABASE_URL, never touches the live database and needs no channel. */
const { spawn } = require("child_process");
const nodePath = require("path");

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
/* Synthetic preview/test opt-in and session signing secret, not real secrets. */
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-test-session-secret-not-real-0123456789abcdef";

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER = { email: "owner@example.com", password: "stage-b-pg-owner-pass-9" };
const PASS = "stage-b-pg-account-9";
const failures = [];
let passed = 0;
let stageBStep = "startup";

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

function evidence(name, condition, detail) {
  ok(name, condition, detail);
  console.log("[irx] P1 " + (condition ? "PASS " : "FAIL ") + name +
    (detail ? ": " + String(detail).slice(0, 240) : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

/* A local or test database only, and never the live string itself: this test
   empties the public schema of the database it is given. */
function safe(raw) {
  let parsed = null;
  try { parsed = new URL(raw); } catch (err) { return { ok: false, why: "not a URL" }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) {
    return { ok: false, why: "not a postgres URL" };
  }
  const host = parsed.hostname || "";
  const database = (parsed.pathname || "").replace(/^\//, "");
  if (!database) return { ok: false, why: "no database name" };
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" ||
    host === "[::1]";
  if (!local && !/test/i.test(database)) {
    return { ok: false, why: "not localhost and the database name has no 'test': refusing" };
  }
  if (String(process.env.DATABASE_URL || "").trim() === raw) {
    return { ok: false, why: "it is the same string as DATABASE_URL: refusing the live one" };
  }
  return { ok: true, database: database };
}

async function ask(port, path, options) {
  const res = await fetch("http://127.0.0.1:" + port + path,
    Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

async function startServer(port, url) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: url,
    OWNER_PASSWORD: OWNER.password, OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_EMAIL: OWNER.email, OWNER_NAME: "Stage B PG Owner",
    IRX_READ_KEY: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: "",
    IRX_MIGRATE: "", IRX_MIGRATE_COLUMNS: "", IRX_DEV_DB_FINGERPRINT: ""
  });
  const child = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")], {
      env: env, stdio: ["ignore", "pipe", "pipe"]
    });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  let up = false;
  let health = null;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; health = res.body; break; }
    } catch (err) {}
    await wait(250);
  }
  return { child: child, log: function () { return log; }, up: up, health: health };
}

function stopServer(server) {
  return new Promise(function (resolve) {
    if (!server || !server.child || server.child.exitCode !== null) { resolve(); return; }
    server.child.once("exit", function () { resolve(); });
    server.child.kill("SIGKILL");
    setTimeout(resolve, 3000);
  });
}

async function login(port, email, password) {
  const out = await ask(port, "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1" },
    body: JSON.stringify({ email: email, password: password }) });
  return { status: out.status, body: out.body, text: out.text,
    cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

async function inviteAccount(port, ownerCookie, name, email, role, intakeId) {
  const invited = await ask(port, "/api/accounts", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: ownerCookie },
    body: JSON.stringify({ action: "invite", name: name, email: email, role: role,
      intakeId: intakeId || "" }) });
  if (invited.status !== 200 || !invited.body || !invited.body.token) {
    return { invited: invited, signedIn: null };
  }
  await ask(port, "/api/accounts/accept", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: invited.body.token, password: PASS }) });
  const signedIn = await login(port, email, PASS);
  return { invited: invited, signedIn: signedIn,
    id: String((signedIn.body && signedIn.body.account &&
      signedIn.body.account.id) || ""),
    cookie: signedIn.cookie };
}

async function main() {
  if (!URL_) {
    console.log("[irx] stage-b-pg: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safe(URL_);
  if (!checked.ok) {
    console.error("[irx] stage-b-pg: " + checked.why + "; nothing ran");
    process.exit(1);
  }
  const { Client, Pool } = require("pg");
  const pool = new Pool({ connectionString: URL_, ssl: false, max: 2 });
  let server = null;
  let server2 = null;
  let server3 = null;
  let raceServer = null;
  let capServer = null;

  async function reset() {
    const client = new Client({ connectionString: URL_, ssl: false });
    await client.connect();
    try {
      await client.query("drop schema public cascade");
      await client.query("create schema public");
    } finally {
      await client.end();
    }
  }

  async function one(sql, values) {
    const out = await pool.query(sql, values || []);
    return out.rows[0] || null;
  }

  try {
    /* ---- 1. A fresh base schema, then migrations 001 to 005 by the real run ---- */
    await reset();
    const db = require("../server/db.js");
    await db.ensure(pool);
    const migrate = require("./migrate.js");
    process.env.IRX_ENV = "preview";
    process.env.IRX_MIGRATE = "1";
    process.env.DATABASE_URL_DEV = URL_;
    process.env.IRX_DEV_DB_FINGERPRINT = migrate.fingerprint(URL_);
    process.env.BACKUP_SIGNING_KEY = "stage-b-pg-test-signing-key-000000000000";
    process.env.IRX_MIGRATE_COLUMNS = "1";
    try {
      await migrate.run();
      ok("the five migrations run on the isolated Postgres test database", true);
    } catch (err) {
      ok("the five migrations run on the isolated Postgres test database", false, err.message);
    }
    const applied = await pool.query(
      "select key, value from meta where key like 'irx:migration:%:status' order by key");
    ok("all five migration files are recorded applied in the test database",
      applied.rows.length === 5 && applied.rows.every(function (row) {
        return String(row.value).indexOf("applied@") === 0;
      }), JSON.stringify(applied.rows.length));
    const schema = await pool.query(
      "select table_name from information_schema.tables where table_schema = 'public'");
    const tables = schema.rows.map(function (row) { return row.table_name; });
    ok("the trade tables, audit and outbox exist in the test database",
      ["requests", "offers", "audit_event", "outbox"].every(function (name) {
        return tables.indexOf(name) !== -1;
      }), tables.length + " tables");
    const columns = await pool.query(
      "select count(*)::int as n from information_schema.columns " +
      "where table_schema = 'public' and column_name = 'owner_id'");
    ok("the five owner_id columns of 005 exist", Number(columns.rows[0].n) === 5,
      columns.rows[0].n);
    const indexes = await pool.query(
      "select indexname from pg_indexes where schemaname = 'public' " +
      "and indexname = any($1::text[])", [["messages_owner", "contacts_owner",
        "tasks_owner", "requests_owner", "deals_owner"]]);
    ok("the five indexes of 005 exist", indexes.rows.length === 5, indexes.rows.length);
    const emailOnce = await pool.query(
      "select indexdef from pg_indexes where schemaname = 'public' " +
      "and indexname = 'contacts_email_once'");
    ok("the contact email unique index of 001 is in the test database",
      emailOnce.rows.length === 1 &&
      String(emailOnce.rows[0].indexdef).indexOf("lower(email)") >= 0,
      emailOnce.rows.length + "");

    /* ---- 2. The real server on the real test database ---- */
    const port = 8135;
    server = await startServer(port, URL_);
    ok("the server starts on the real test Postgres", server.up === true, server.log());
    if (!server.up) return;
    ok("the health line says Postgres, the trade core and the owner columns are there",
      server.health.storage === "postgres" && server.health.pool === true &&
      server.health.trade === true && server.health.owner === true &&
      Boolean(server.health.ownerIndexes) &&
      Number(server.health.ownerIndexes.present) === 5, JSON.stringify(server.health));

    const owner = await login(port, OWNER.email, OWNER.password);
    ok("the owner signs in against Postgres", owner.status === 200 && Boolean(owner.cookie),
      "status " + owner.status);
    let ownerCookie = owner.cookie;

    /* ---- 3. The supplier's own file: answer, persistence, isolation ---- */
    const fileA = await ask(port, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Pistachio kernels", country: "IR",
        category: "Nuts", description: "PG supplier file", company: "PG Supplier A",
        contact: "Ali", email: "pg.a.file@example.com", levels: ["CIF"],
        certificates: ["ISO 9001"] }) });
    ok("the supplier file is written to Postgres", fileA.status === 200 &&
      Boolean(fileA.body && fileA.body.code), fileA.text.slice(0, 120));
    const queue = await ask(port, "/api/intake", { headers: { cookie: ownerCookie } });
    const fileRow = ((queue.body && queue.body.items) || []).filter(function (one) {
      return one && one.code === (fileA.body && fileA.body.code);
    })[0] || {};
    const fileId = String(fileRow.id || "");
    ok("the file has an id and its level in the database", Boolean(fileId),
      queue.text.slice(0, 120));
    const otherFile = await ask(port, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Walnuts", country: "IR", category: "Nuts",
        description: "PG other file", company: "PG Supplier Other",
        contact: "Reza", email: "pg.other@example.com" }) });
    const queueAgain = await ask(port, "/api/intake", { headers: { cookie: ownerCookie } });
    const otherRow = ((queueAgain.body && queueAgain.body.items) || []).filter(function (one) {
      return one && one.code === (otherFile.body && otherFile.body.code);
    })[0] || {};
    ok("a second supplier file has its own id", Boolean(otherRow.id) &&
      otherRow.id !== fileId);

    const a = await inviteAccount(port, ownerCookie, "PG Supplier A",
      "pg.a@example.com", "supplier", fileId);
    ok("a supplier account is invited for an existing file and signs in",
      a.invited.status === 200 && a.signedIn && a.signedIn.status === 200 &&
      a.signedIn.body.role === "supplier" &&
      a.signedIn.body.account && a.signedIn.body.account.intakeId === fileId,
      a.invited.text.slice(0, 100));
    const meA = await ask(port, "/api/auth/me", { headers: { cookie: a.cookie } });
    ok("the session record keeps the supplier file id in Postgres",
      meA.status === 200 && meA.body.intakeId === fileId);
    const readA = await ask(port, "/api/supplier-file", { headers: { cookie: a.cookie } });
    ok("the supplier reads its own file from Postgres",
      readA.status === 200 && readA.body.file && readA.body.file.id === fileId &&
      readA.body.file.status === "submitted" &&
      readA.body.file.levels.indexOf("CIF") >= 0, readA.text.slice(0, 140));
    ok("a file that is not needs_info takes no answer",
      (await ask(port, "/api/supplier-file", { method: "POST", headers: headers(a.cookie),
        body: JSON.stringify({ answer: "too early" }) })).status === 400);
    await ask(port, "/api/action", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ type: "intake-move", id: fileId, status: "needs_info",
        requestId: "pg-intake-move" }) });
    const answered = await ask(port, "/api/supplier-file", { method: "POST",
      headers: headers(a.cookie),
      body: JSON.stringify({ answer: "PG persistence answer" }) });
    ok("the supplier's answer is accepted and written to Postgres",
      answered.status === 200 && answered.body.ok === true &&
      answered.body.file.status === "under_review" &&
      answered.body.file.answers.length === 1, answered.text.slice(0, 160));
    const intakeRow = await one(
      "select status, body from suppliers_intake where id = $1", [fileId]);
    ok("the row and its JSON body in suppliers_intake hold the answer",
      Boolean(intakeRow) && intakeRow.status === "under_review" &&
      intakeRow.body && Array.isArray(intakeRow.body.answers) &&
      intakeRow.body.answers[0].text === "PG persistence answer" &&
      (intakeRow.body.levels || []).indexOf("CIF") >= 0,
      JSON.stringify(intakeRow).slice(0, 180));
    ok("a supplier account is refused another supplier's file by its id",
      (await ask(port, "/api/supplier-file?id=" + encodeURIComponent(otherRow.id),
        { headers: { cookie: a.cookie } })).status === 403);

    /* ---- 4. Accounts, ownership and the buyer's edit on Postgres ---- */
    const b = await inviteAccount(port, ownerCookie, "PG Buyer B",
      "pg.b@example.com", "sales", "");
    const c = await inviteAccount(port, ownerCookie, "PG Buyer C",
      "pg.c@example.com", "sales", "");
    ok("the two buyer accounts sign in against Postgres",
      b.signedIn && b.signedIn.status === 200 && c.signedIn &&
      c.signedIn.status === 200 && b.id && c.id && b.id !== c.id,
      String(b.signedIn && b.signedIn.status) + "/" + String(c.signedIn && c.signedIn.status));
    ok("an account with no file link reads no supplier file",
      (await ask(port, "/api/supplier-file", { headers: { cookie: b.cookie } })).status === 403);
    const bBuyer = await ask(port, "/api/action", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG Buyer Co",
        country: "Germany", requestId: "pg-buyer-b" }) });
    ok("account B makes its own buyer in the requests table path", bBuyer.status === 200 &&
      Boolean(bBuyer.body && bBuyer.body.id), bBuyer.text.slice(0, 120));
    const caseB = await ask(port, "/api/requests", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: "20 tons", unit: "t",
        path: "export", destCountry: "DE" }) });
    const caseBId = String((caseB.body && caseB.body.id) || "");
    ok("account B opens its case in the requests table", caseB.status === 200 &&
      caseBId.indexOf("REQ-ACCT-") === 0, caseB.text.slice(0, 140));
    const cBuyer = await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG Buyer C Co",
        country: "Germany", requestId: "pg-buyer-c" }) });
    const caseC = await ask(port, "/api/requests", { method: "POST", headers: headers(c.cookie),
      body: JSON.stringify({ product: "Dates", qty: "40 tons", path: "import",
        destCountry: "DE" }) });
    const caseCId = String((caseC.body && caseC.body.id) || "");
    ok("account C opens its own case", cBuyer.status === 200 && caseC.status === 200 &&
      Boolean(caseCId) && caseCId !== caseBId);
    const edited = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "edit", id: caseBId, qty: "25 tons",
        incoterm: "CIF", deliveryPlace: "Hamburg warehouse", port: "Hamburg" }) });
    ok("the buyer edits its case on Postgres and the history keeps both values",
      edited.status === 200 && edited.body.ok === true &&
      edited.body.history.note.indexOf("20 tons") >= 0 &&
      edited.body.history.note.indexOf("25 tons") >= 0,
      edited.text.slice(0, 200));
    const requestRow = await one(
      "select owner_id, incoterm, status, note from requests where id = $1", [caseBId]);
    let payload = null;
    try {
      payload = JSON.parse(String((requestRow && requestRow.note) || "")
        .replace(/^IRX_REQUEST_V1:/, ""));
    } catch (err) { payload = null; }
    ok("the requests row and its payload in Postgres carry the owner and the new values",
      Boolean(requestRow) && requestRow.owner_id === b.id &&
      requestRow.incoterm === "CIF" && requestRow.status === "received" &&
      payload && payload.qty === "25 tons" && payload.ownerId === b.id &&
      payload.history && payload.history[0] && payload.history[0].changed &&
      payload.history[0].changed.qty.before === "20 tons" &&
      payload.history[0].changed.qty.after === "25 tons",
      JSON.stringify(requestRow).slice(0, 200));
    ok("another account cannot edit account B's case on Postgres",
      (await ask(port, "/api/requests", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ action: "edit", id: caseBId, qty: "99 tons" }) })).status === 403);
    ok("a supplier account cannot edit a case on Postgres",
      (await ask(port, "/api/requests", { method: "POST", headers: headers(a.cookie),
        body: JSON.stringify({ action: "edit", id: caseBId, qty: "99 tons" }) })).status === 403);
    ok("an invalid edit is refused and leaves the row as it was",
      (await ask(port, "/api/requests", { method: "POST", headers: headers(b.cookie),
        body: JSON.stringify({ action: "edit", id: caseBId, path: "space" }) })).status === 400 &&
      (await one("select incoterm from requests where id = $1", [caseBId])).incoterm === "CIF");

    /* ---- 4a. the suppliers, offers and one thread each of account B's case ---- */
    const casePost = function (cookie, body) {
      return ask(port, "/api/requests", { method: "POST", headers: headers(cookie),
        body: JSON.stringify(body) });
    };
    const caseListB = async function () {
      const out = await ask(port, "/api/requests", { headers: { cookie: b.cookie } });
      return ((out.body && out.body.requests) || []).filter(function (one) {
        return one.id === caseBId;
      })[0] || {};
    };
    const pSupA = await casePost(b.cookie, { action: "supplier-add", id: caseBId,
      supplierId: "SUP-1" });
    const pSupB = await casePost(b.cookie, { action: "supplier-add", id: caseBId,
      supplierId: "SUP-2" });
    const pSupDup = await casePost(b.cookie, { action: "supplier-add", id: caseBId,
      supplierId: "SUP-1" });
    const pOffer = await casePost(b.cookie, { action: "offer-add", id: caseBId,
      supplierId: "SUP-1", price: 1200, currency: "USD" });
    const pNoteA = await casePost(b.cookie, { action: "supplier-note", id: caseBId,
      supplierId: "SUP-1", text: "PG supplier A thread" });
    const pNoteB = await casePost(b.cookie, { action: "supplier-note", id: caseBId,
      supplierId: "SUP-2", text: "PG supplier B thread" });
    const pCaseRow = await caseListB();
    ok("two suppliers sit on account B's case in Postgres, each with its own offer and thread",
      pSupA.status === 200 && pSupB.status === 200 && pSupDup.status === 409 &&
      pOffer.status === 200 && pNoteA.status === 200 && pNoteB.status === 200 &&
      pCaseRow.suppliers.length === 2 && pCaseRow.offers.length === 1 &&
      pCaseRow.threads["SUP-1"][0].text === "PG supplier A thread" &&
      pCaseRow.threads["SUP-2"][0].text === "PG supplier B thread",
      JSON.stringify([pSupDup.status, pCaseRow.threads || {}]).slice(0, 180));
    ok("another account cannot add a supplier to account B's case, and the owner is refused an unknown case",
      (await casePost(c.cookie, { action: "supplier-add", id: caseBId,
        supplierId: "SUP-3" })).status === 403 &&
      (await casePost(ownerCookie, { action: "supplier-add", id: "REQ-NOT-THERE",
        supplierId: "SUP-3" })).status === 400);
    const pRemoveNo = await casePost(b.cookie, { action: "supplier-remove", id: caseBId,
      supplierId: "SUP-1" });
    const pRemove = await casePost(b.cookie, { action: "supplier-remove", id: caseBId,
      supplierId: "SUP-1", reason: "PG no capacity" });
    const pNoteOff = await casePost(b.cookie, { action: "supplier-note", id: caseBId,
      supplierId: "SUP-1", text: "later" });
    const pCaseAfter = await caseListB();
    ok("taking a supplier off needs its reason, keeps its offer and stops its thread",
      pRemoveNo.status === 400 && pRemove.status === 200 && pNoteOff.status === 400 &&
      pCaseAfter.suppliers.filter(function (one) { return one.id === "SUP-1"; })[0].status ===
        "removed" &&
      pCaseAfter.offers.filter(function (one) { return one.supplierId === "SUP-1"; }).length === 1,
      JSON.stringify([pRemoveNo.status, pRemove.status, pNoteOff.status]));

    /* The deal of account B's case: the owner chooses an offer, and the deal
       carries account B as its owner and the delivery commitment of the chosen
       offer and case. Account C reads none of it. */
    const bDealOffer = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "offer-create", caseId: caseBId, side: "supplier",
        supplierId: "SUP-000002", price: 1500, currency: "USD",
        incoterm: "CIF", readyDays: 9, transitDays: 17,
        requestId: "pg-deal-offer" }) });
    const bDealOfferId = String((bDealOffer.body && bDealOffer.body.id) || "");
    const pgDeal = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "deal-create", caseId: caseBId,
        offerId: bDealOfferId, requestId: "pg-deal-create" }) });
    const pgDealId = String((pgDeal.body && pgDeal.body.id) || "");
    const stateBAfterDeal = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const stateCAfterDeal = await ask(port, "/api/state", { headers: { cookie: c.cookie } });
    const bDealRow = ((stateBAfterDeal.body && stateBAfterDeal.body.data &&
      stateBAfterDeal.body.data.deals) || []).filter(function (one) {
      return one && one.id === pgDealId;
    })[0] || {};
    const cDealRow = ((stateCAfterDeal.body && stateCAfterDeal.body.data &&
      stateCAfterDeal.body.data.deals) || []).filter(function (one) {
      return one && one.id === pgDealId;
    })[0] || {};
    ok("the deal of account B's case belongs to B with its delivery commitment and C reads none of it",
      bDealOffer.status === 200 && bDealOfferId.indexOf("OFF-") === 0 &&
      pgDeal.status === 200 && pgDealId.indexOf("DEAL-") === 0 &&
      bDealRow.id === pgDealId && bDealRow.ownerId === b.id &&
      bDealRow.delivery && bDealRow.delivery.incoterm === "CIF" &&
      bDealRow.delivery.deliveryPlace === "Hamburg warehouse" &&
      bDealRow.delivery.port === "Hamburg" &&
      bDealRow.delivery.destCountry === "DE" &&
      bDealRow.delivery.readyDays === 9 && bDealRow.delivery.transitDays === 17 &&
      !cDealRow.id,
      JSON.stringify([pgDeal.status, bDealRow.ownerId, bDealRow.delivery, cDealRow.id])
        .slice(0, 240));
    const pgDealRoad = await one("select road from deals where id = $1", [pgDealId]);
    ok("the deal and its delivery commitment are in the Postgres deals row",
      Boolean(pgDealRoad) && pgDealRoad.road && pgDealRoad.road.delivery &&
      pgDealRoad.road.delivery.incoterm === "CIF" &&
      pgDealRoad.road.delivery.deliveryPlace === "Hamburg warehouse" &&
      pgDealRoad.road.delivery.readyDays === 9 &&
      pgDealRoad.road.delivery.transitDays === 17,
      JSON.stringify(pgDealRoad).slice(0, 240));

    /* ---- 4a-bis. The negotiation room of account B's case on Postgres ---- */
    const negPost = function (cookie, body) {
      return ask(port, "/api/negotiations", { method: "POST", headers: headers(cookie),
        body: JSON.stringify(body) });
    };
    const negOpenB = await negPost(b.cookie, { action: "open", requestId: caseBId,
      supplierId: "SUP-2" });
    const negId = String((negOpenB.body && negOpenB.body.negotiation &&
      negOpenB.body.negotiation.id) || "");
    const negOpenAgain = await negPost(b.cookie, { action: "open", requestId: caseBId,
      supplierId: "SUP-2" });
    ok("account B opens one negotiation thread of its case in Postgres",
      negOpenB.status === 200 && negOpenB.body.repeated === false &&
      negId.indexOf("NEG-") === 0 && negOpenAgain.status === 200 &&
      negOpenAgain.body.repeated === true &&
      negOpenAgain.body.negotiation.id === negId,
      JSON.stringify([negOpenB.status, negOpenAgain.body]).slice(0, 160));
    const negBuyerPost = await negPost(b.cookie, { action: "post", id: negId,
      side: "buyer", account: "@pg_buyer", channel: "telegram",
      text: "we need 25 tons CIF", requestId: "pg-neg-1" });
    const negBuyerRepeat = await negPost(b.cookie, { action: "post", id: negId,
      side: "buyer", account: "@pg_buyer", channel: "telegram",
      text: "we need 25 tons CIF", requestId: "pg-neg-1" });
    const negSupplierPost = await negPost(ownerCookie, { action: "post", id: negId,
      side: "supplier", account: "+98 912 111 2233", channel: "whatsapp",
      text: "we offer 1200 USD", requestId: "pg-neg-2" });
    const negWrongSide = await negPost(b.cookie, { action: "post", id: negId,
      side: "supplier", account: "@pg_buyer", channel: "telegram",
      text: "wrong side", requestId: "pg-neg-3" });
    ok("both sides post in the thread, one requestId is one event and a wrong side is 403",
      negBuyerPost.status === 200 && negBuyerRepeat.status === 200 &&
      negBuyerRepeat.body.repeated === true &&
      negBuyerRepeat.body.event.id === negBuyerPost.body.event.id &&
      negSupplierPost.status === 200 &&
      negSupplierPost.body.event.side === "supplier" &&
      negSupplierPost.body.negotiation.events.length === 2 &&
      negWrongSide.status === 403,
      JSON.stringify([negBuyerPost.status, negBuyerRepeat.status,
        negSupplierPost.status, negWrongSide.status]).slice(0, 160));
    const negListC = await ask(port, "/api/negotiations", { headers: { cookie: c.cookie } });
    ok("another account reads none of account B's negotiation thread",
      negListC.status === 200 &&
      (negListC.body.negotiations || []).every(function (one) {
        return one.id !== negId;
      }), (negListC.body.negotiations || []).length + "");
    const negCloseB = await negPost(b.cookie, { action: "close", id: negId,
      reason: "price agreed" });
    const negCloseOwner = await negPost(ownerCookie, { action: "close", id: negId,
      reason: "price agreed" });
    const negCloseTwice = await negPost(ownerCookie, { action: "close", id: negId,
      reason: "again" });
    const negPostClosed = await negPost(b.cookie, { action: "post", id: negId,
      side: "buyer", account: "@pg_buyer", channel: "telegram", text: "late",
      requestId: "pg-neg-4" });
    const negMeta = await one("select value from meta where key = $1", ["irx:neg:" + negId]);
    ok("the thread is closed once by the owner, a closed thread takes no message and it is in Postgres",
      negCloseB.status === 403 && negCloseOwner.status === 200 &&
      negCloseTwice.status === 409 && negPostClosed.status === 400 &&
      Boolean(negMeta) && String(negMeta.value).indexOf('"status":"closed"') >= 0,
      JSON.stringify([negCloseB.status, negCloseOwner.status, negCloseTwice.status,
        negPostClosed.status]).slice(0, 160));
    const stateB = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const stateC = await ask(port, "/api/state", { headers: { cookie: c.cookie } });
    const stateOwner = await ask(port, "/api/state", { headers: { cookie: ownerCookie } });
    const idsB = ((stateB.body && stateB.body.data && stateB.body.data.requests) || [])
      .map(function (one) { return one.id; });
    const idsC = ((stateC.body && stateC.body.data && stateC.body.data.requests) || [])
      .map(function (one) { return one.id; });
    const idsOwner = ((stateOwner.body && stateOwner.body.data &&
      stateOwner.body.data.requests) || []).map(function (one) { return one.id; });
    ok("the scoped state is one account's own rows and the owner reads both",
      idsB.indexOf(caseBId) >= 0 && idsB.indexOf(caseCId) === -1 &&
      idsC.indexOf(caseCId) >= 0 && idsC.indexOf(caseBId) === -1 &&
      idsOwner.indexOf(caseBId) >= 0 && idsOwner.indexOf(caseCId) >= 0,
      JSON.stringify([idsB.length, idsC.length, idsOwner.length]));

    /* ---- 4b. CRUD, archive, delete and restore, status and API permissions ---- */
    const crudCase = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Saffron", qty: "5 kg", unit: "kg",
        path: "export", destCountry: "DE" }) });
    const crudCaseId = String((crudCase.body && crudCase.body.id) || "");
    ok("account B opens a case for the archive and trash checks", crudCase.status === 200 &&
      crudCaseId.indexOf("REQ-ACCT-") === 0 && crudCaseId !== caseBId,
      crudCase.text.slice(0, 140));
    /* A follow-up on the case: added by its own account, read in its own copy with
       the step the case stands on, and closed as done — all three before the
       restart, so the record itself has to carry them. */
    const pgTaskAdd = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "case-task-add", caseId: crudCaseId,
        title: "PG follow-up before the restart", dueDate: "2026-12-30",
        requestId: "pg-case-task-b" }) });
    const pgTaskId = String((pgTaskAdd.body && pgTaskAdd.body.answer &&
      pgTaskAdd.body.answer.task && pgTaskAdd.body.answer.task.id) || "");
    const pgTaskTwo = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "case-task-add", caseId: crudCaseId,
        title: "PG dropped follow-up", requestId: "pg-case-task-b-2" }) });
    const pgTaskTwoId = String((pgTaskTwo.body && pgTaskTwo.body.answer &&
      pgTaskTwo.body.answer.task && pgTaskTwo.body.answer.task.id) || "");
    const pgTaskDone = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "case-task-done", caseId: crudCaseId,
        taskId: pgTaskId, requestId: "pg-case-task-b-done" }) });
    const pgTaskDrop = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "case-task-cancel", caseId: crudCaseId,
        taskId: pgTaskTwoId, reason: "PG dropped it before the restart",
        requestId: "pg-case-task-b-drop" }) });
    ok("a follow-up is added, closed and dropped on a case before the restart",
      pgTaskAdd.status === 200 && pgTaskId.indexOf("CT-") === 0 &&
      pgTaskTwo.status === 200 && pgTaskDone.status === 200 &&
      pgTaskDone.body.answer && pgTaskDone.body.answer.task &&
      pgTaskDone.body.answer.task.status === "done" &&
      pgTaskDrop.status === 200 && pgTaskDrop.body.answer &&
      pgTaskDrop.body.answer.task &&
      pgTaskDrop.body.answer.task.status === "cancelled" &&
      pgTaskDrop.body.answer.progress.tasks.done === 1 &&
      pgTaskDrop.body.answer.progress.tasks.cancelled === 1,
      [pgTaskAdd.status, pgTaskDone.status, pgTaskDrop.status].join(","));
    ok("another account cannot add a follow-up to account B's case",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "case-task-add", caseId: crudCaseId,
          title: "C should not be here", requestId: "pg-case-task-c" }) })).status === 403);
    const archived = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "request-archive", id: crudCaseId,
        requestId: "pg-archive-b" }) });
    const listArchived = await ask(port, "/api/requests", { headers: { cookie: b.cookie } });
    const archivedRow = ((listArchived.body && listArchived.body.requests) || []).filter(
      function (one) { return one.id === crudCaseId; })[0] || {};
    const stateArchived = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    ok("account B archives its own case without deleting it",
      archived.status === 200 && archived.body.ok === true &&
      archivedRow.archived === true && Number(archivedRow.archivedAt) > 0 &&
      listArchived.status === 200 &&
      ((stateArchived.body && stateArchived.body.data &&
        stateArchived.body.data.trash) || []).every(function (one) {
        return !one || !one.record || one.record.id !== crudCaseId;
      }), JSON.stringify(archivedRow).slice(0, 160));
    ok("another account cannot archive account B's case and a supplier cannot either",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "request-archive", id: crudCaseId,
          requestId: "pg-archive-c" }) })).status === 403 &&
      (await ask(port, "/api/action", { method: "POST", headers: headers(a.cookie),
        body: JSON.stringify({ type: "request-archive", id: crudCaseId,
          requestId: "pg-archive-a" }) })).status === 403);
    const unarchived = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "request-unarchive", id: crudCaseId,
        requestId: "pg-unarchive-owner" }) });
    const listUnarchived = await ask(port, "/api/requests", { headers: { cookie: b.cookie } });
    const unarchivedRow = ((listUnarchived.body && listUnarchived.body.requests) || []).filter(
      function (one) { return one.id === crudCaseId; })[0] || {};
    ok("the owner restores the case from the archive without a delete",
      unarchived.status === 200 && unarchivedRow.archived === false &&
      Number(unarchivedRow.archivedAt || 0) === 0 &&
      listUnarchived.status === 200, JSON.stringify(unarchivedRow).slice(0, 160));
    const archivedAgain = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "request-archive", id: crudCaseId,
        requestId: "pg-archive-b-again" }) });
    const trashCase = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "request-delete", id: crudCaseId,
        requestId: "pg-trash-b" }) });
    const stateAfterTrash = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const afterTrashRequests = ((stateAfterTrash.body && stateAfterTrash.body.data &&
      stateAfterTrash.body.data.requests) || []).map(function (one) { return one.id; });
    const trashRow = ((stateAfterTrash.body && stateAfterTrash.body.data &&
      stateAfterTrash.body.data.trash) || []).filter(function (one) {
      return one && one.kind === "request" && one.record && one.record.id === crudCaseId;
    })[0] || null;
    ok("account B deletes its own case to the trash, not out of the records",
      archivedAgain.status === 200 && trashCase.status === 200 &&
      afterTrashRequests.indexOf(crudCaseId) === -1 && Boolean(trashRow) &&
      Boolean(trashRow.id), stateAfterTrash.text.slice(0, 160));
    const stateCTrash = await ask(port, "/api/state", { headers: { cookie: c.cookie } });
    ok("another account reads none of account B's trash item",
      ((stateCTrash.body && stateCTrash.body.data && stateCTrash.body.data.trash) || [])
        .every(function (one) { return !one || !one.record || one.record.id !== crudCaseId; }));
    ok("another account cannot restore account B's trash item",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "request-back", id: trashRow && trashRow.id,
          requestId: "pg-back-c" }) })).status === 403);
    const restored = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "request-back", id: trashRow && trashRow.id,
        requestId: "pg-back-b" }) });
    const stateRestored = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const restoredRow = ((stateRestored.body && stateRestored.body.data &&
      stateRestored.body.data.requests) || []).filter(function (one) {
        return one.id === crudCaseId;
      })[0] || {};
    ok("account B restores its case with the archive flag it was trashed with",
      restored.status === 200 && restoredRow.id === crudCaseId &&
      restoredRow.archived === true,
      JSON.stringify(restoredRow).slice(0, 160));

    const contact = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG CRUD Contact",
        title: "Buyer", channel: "telegram", company: "PG Buyer Co", country: "Germany",
        city: "Hamburg", email: "  PG.Contact@Example.com ", phone: "+98 912 345 6789",
        role: "Purchasing manager", language: "en", tags: "vip, buyer", status: "active",
        note: "PG contact note", requestId: "pg-contact-create" }) });
    const contactId = String((contact.body && contact.body.id) || "");
    const stateContact = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const stateContactC = await ask(port, "/api/state", { headers: { cookie: c.cookie } });
    const contactRow = ((stateContact.body && stateContact.body.data &&
      stateContact.body.data.contacts) || []).filter(function (one) {
        return one.id === contactId;
      })[0] || {};
    ok("account B creates a full contact card of its own, and account C does not read it",
      contact.status === 200 && Boolean(contactId) && contactRow.id === contactId &&
      contactRow.name === "PG CRUD Contact" && contactRow.title === "Buyer" &&
      contactRow.channel === "telegram" && contactRow.company === "PG Buyer Co" &&
      contactRow.country === "Germany" && contactRow.city === "Hamburg" &&
      contactRow.email === "pg.contact@example.com" &&
      contactRow.phone === "+98 912 345 6789" && contactRow.role === "Purchasing manager" &&
      contactRow.language === "en" && contactRow.status === "active" &&
      Array.isArray(contactRow.tags) && contactRow.tags.join(",") === "vip,buyer" &&
      contactRow.note === "PG contact note" &&
      ((stateContactC.body && stateContactC.body.data &&
        stateContactC.body.data.contacts) || []).every(function (one) {
        return one.id !== contactId;
      }), contact.text.slice(0, 120));
    const contactState = async function () {
      const out = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
      return ((out.body && out.body.data && out.body.data.contacts) || []).filter(function (one) {
        return one.id === contactId;
      })[0] || {};
    };
    const contactAccountA = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-account-add", id: contactId,
        channel: "telegram", handle: "@pg_buyer", label: "PG Telegram",
        requestId: "pg-contact-account-a" }) });
    const contactAccountB = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-account-add", id: contactId,
        channel: "whatsapp", handle: "+98 912 345 6790",
        requestId: "pg-contact-account-b" }) });
    const contactAccountDup = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-account-add", id: contactId,
        channel: "telegram", handle: "pg_buyer",
        requestId: "pg-contact-account-dup" }) });
    const withAccounts = await contactState();
    ok("two channel accounts of the contact are written to Postgres, and the same twice is 409",
      contactAccountA.status === 200 && contactAccountB.status === 200 &&
      contactAccountDup.status === 409 && withAccounts.accounts.length === 2 &&
      withAccounts.accounts[0].channel === "telegram" &&
      withAccounts.accounts[1].channel === "whatsapp",
      JSON.stringify([contactAccountDup.status, withAccounts.accounts || []]).slice(0, 180));
    const contactAccountGone = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-account-remove", id: contactId,
        channel: "telegram", handle: "PG_BUYER",
        requestId: "pg-contact-account-gone" }) });
    const afterAccounts = await contactState();
    ok("one channel account is taken off, and the contact and the other account stay",
      contactAccountGone.status === 200 && afterAccounts.id === contactId &&
      afterAccounts.accounts.length === 1 &&
      afterAccounts.accounts[0].channel === "whatsapp",
      JSON.stringify(afterAccounts.accounts || []));
    const contactDb = await one("select email from contacts where id = $1", [contactId]);
    const cardMeta = await one("select value from meta where key = $1",
      ["irx:contactcard:" + contactId]);
    ok("the email is in the contacts.email column and the card is a meta row in Postgres",
      Boolean(contactDb) && contactDb.email === "pg.contact@example.com" &&
      Boolean(cardMeta) && String(cardMeta.value).indexOf("PG Buyer Co") >= 0 &&
      String(cardMeta.value).indexOf("pg.contact@example.com") >= 0,
      JSON.stringify([contactDb, cardMeta && String(cardMeta.value).slice(0, 80)]));
    const contactDupEmail = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG Duplicate Email",
        email: "PG.CONTACT@EXAMPLE.COM", requestId: "pg-contact-dup-email" }) });
    const contactDupPhone = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG Duplicate Phone",
        phone: "+989123456789", requestId: "pg-contact-dup-phone" }) });
    const badContact = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG Bad Email",
        email: "not-an-email", requestId: "pg-contact-bad-email" }) });
    const stateAfterDup = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    ok("a second contact with the same email or phone is 409 in the database, and a bad field is 400",
      contactDupEmail.status === 409 && contactDupPhone.status === 409 &&
      badContact.status === 400 &&
      ((stateAfterDup.body && stateAfterDup.body.data &&
        stateAfterDup.body.data.contacts) || []).length === 1,
      [contactDupEmail.status, contactDupPhone.status, badContact.status].join(","));
    const contactSecond = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG Second Contact",
        email: "pg.second@example.com", phone: "+98 912 345 6790",
        requestId: "pg-contact-second" }) });
    const contactSecondId = String((contactSecond.body && contactSecond.body.id) || "");
    const editDupEmail = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-edit", id: contactSecondId,
        email: "PG.CONTACT@EXAMPLE.COM", requestId: "pg-contact-edit-dup-email" }) });
    const editDupPhone = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-edit", id: contactSecondId,
        phone: "+989123456789", email: "", requestId: "pg-contact-edit-dup-phone" }) });
    ok("an edit to the same email or phone as another contact is 409 on Postgres",
      editDupEmail.status === 409 && editDupPhone.status === 409,
      [editDupEmail.status, editDupPhone.status].join(","));
    const contactEdited = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-edit", id: contactId,
        company: "PG Buyer Co Ltd", tags: "vip, priority", note: "PG contact note edited",
        requestId: "pg-contact-edit" }) });
    const stateEdited = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const editedRow = ((stateEdited.body && stateEdited.body.data &&
      stateEdited.body.data.contacts) || []).filter(function (one) {
        return one.id === contactId;
      })[0] || {};
    ok("the contact is edited field by field, keeps what was not given and stays in Postgres",
      contactEdited.status === 200 && editedRow.title === "Buyer" &&
      editedRow.channel === "telegram" && editedRow.email === "pg.contact@example.com" &&
      editedRow.phone === "+98 912 345 6789" && editedRow.company === "PG Buyer Co Ltd" &&
      editedRow.tags.join(",") === "vip,priority" &&
      editedRow.note === "PG contact note edited",
      JSON.stringify(editedRow).slice(0, 160));
    ok("another account cannot edit account B's contact, and the owner is refused an unknown contact",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "contact-edit", id: contactId, note: "C edited",
          requestId: "pg-contact-edit-c" }) })).status === 403 &&
      (await ask(port, "/api/action", { method: "POST", headers: headers(ownerCookie),
        body: JSON.stringify({ type: "contact-edit", id: "C-NOT-THERE", note: "none",
          requestId: "pg-contact-edit-none" }) })).status === 400);
    const channelOff = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-channel", id: contactId,
        requestId: "pg-contact-channel" }) });
    const contactTrash = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-delete", id: contactId,
        requestId: "pg-contact-trash" }) });
    const stateContactTrash = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const contactTrashRow = ((stateContactTrash.body && stateContactTrash.body.data &&
      stateContactTrash.body.data.trash) || []).filter(function (one) {
        return one && one.kind === "contact" && one.record && one.record.id === contactId;
      })[0] || null;
    ok("the channel is taken off, then the contact goes to the trash",
      channelOff.status === 200 && channelOff.body.ok === true &&
      channelOff.body.answer && channelOff.body.answer.channel === "telegram" &&
      contactTrash.status === 200 && Boolean(contactTrashRow) &&
      ((stateContactTrash.body.data.contacts) || []).every(function (one) {
        return one.id !== contactId;
      }), stateContactTrash.text.slice(0, 140));
    ok("another account cannot restore account B's contact from the trash",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "contact-back",
          id: contactTrashRow && contactTrashRow.id,
          requestId: "pg-contact-back-c" }) })).status === 403);
    const contactRestored = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-back", id: contactTrashRow && contactTrashRow.id,
        requestId: "pg-contact-back" }) });
    const stateContactBack = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const contactBackRow = ((stateContactBack.body && stateContactBack.body.data &&
      stateContactBack.body.data.contacts) || []).filter(function (one) {
        return one.id === contactId;
      })[0] || {};
    const contactBackDb = await one("select email from contacts where id = $1", [contactId]);
    ok("the contact comes back with its id, its channel off, its card and its owner",
      contactRestored.status === 200 && contactBackRow.id === contactId &&
      contactBackRow.channel === "" && contactBackRow.ownerId === b.id &&
      contactBackRow.email === "pg.contact@example.com" &&
      contactBackRow.company === "PG Buyer Co Ltd" &&
      contactBackRow.note === "PG contact note edited" &&
      contactBackRow.accounts && contactBackRow.accounts.length === 1 &&
      contactBackRow.accounts[0].channel === "whatsapp" &&
      contactBackDb && contactBackDb.email === "pg.contact@example.com",
      JSON.stringify(contactBackRow).slice(0, 160));

    /* P1 1.18 — a message goes to the trash and comes back on the real
       Postgres, with its own id, its text and its owner; another account
       neither reads the basket item nor restores it. */
    const bMessage = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "message-create", fa: "پیام PG", en: "PG message",
        buyer: "PG Buyer", requestId: "pg-message-create" }) });
    const bMessageId = String((bMessage.body && bMessage.body.id) || "");
    const bMsgTrash = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "message-delete", id: bMessageId,
        requestId: "pg-message-delete" }) });
    const stateMsgTrash = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const msgTrashRow = ((stateMsgTrash.body && stateMsgTrash.body.data &&
      stateMsgTrash.body.data.trash) || []).filter(function (one) {
        return one && one.kind === "message" && one.record && one.record.id === bMessageId;
      })[0] || null;
    ok("a message goes to the trash and is read as a message row on Postgres",
      bMessage.status === 200 && Boolean(bMessageId) && bMsgTrash.status === 200 &&
      Boolean(msgTrashRow) &&
      ((stateMsgTrash.body.data.messages) || []).every(function (one) {
        return one.id !== bMessageId;
      }), stateMsgTrash.text.slice(0, 140));
    const msgBackC = await ask(port, "/api/action", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ type: "message-back", id: msgTrashRow && msgTrashRow.id,
        requestId: "pg-message-back-c" }) });
    const msgBack = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "message-back", id: msgTrashRow && msgTrashRow.id,
        requestId: "pg-message-back" }) });
    const stateMsgBack = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const msgBackRow = ((stateMsgBack.body && stateMsgBack.body.data &&
      stateMsgBack.body.data.messages) || []).filter(function (one) {
        return one.id === bMessageId;
      })[0] || {};
    ok("only its own account restores the message, with the same id and its text",
      msgBackC.status === 403 && msgBack.status === 200 &&
      msgBackRow.id === bMessageId && msgBackRow.en === "PG message" &&
      msgBackRow.ownerId === b.id, JSON.stringify(msgBackRow).slice(0, 140));

    /* P1 1.12 — a message with a phone or an email is held for the owner:
       it is queued by the owner's release, once, and a second review is
       refused; the held state and its release survive a restart (meta). */
    const heldMessage = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "message-create", fa: "تماس +98 912 345 6789",
        en: "Call +98 912 345 6789", chat: "12345", channel: "telegram",
        requestId: "pg-held-message" }) });
    const heldMessageId = String((heldMessage.body && heldMessage.body.id) || "");
    const stateHeld = await ask(port, "/api/state", { headers: { cookie: ownerCookie } });
    const heldOutbox = ((stateHeld.body && stateHeld.body.data &&
      stateHeld.body.data.outbox) || []).filter(function (one) {
        return one && one.messageId === heldMessageId;
      });
    ok("a message with a phone is held on Postgres and is not queued before the owner releases it",
      heldMessage.status === 200 && heldMessage.body.answer.held === true &&
      heldMessage.body.answer.queued === false && Boolean(heldMessageId) &&
      heldOutbox.length === 0, JSON.stringify(heldMessage.body).slice(0, 160));
    const heldReviewC = await ask(port, "/api/action", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ type: "message-review", id: heldMessageId,
        decision: "release", requestId: "pg-held-review-c" }) });
    const heldRelease = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "message-review", id: heldMessageId,
        decision: "release", requestId: "pg-held-release" }) });
    const heldAgain = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "message-review", id: heldMessageId,
        decision: "release", requestId: "pg-held-again" }) });
    const stateHeldAfter = await ask(port, "/api/state", { headers: { cookie: ownerCookie } });
    const heldAfterRow = ((stateHeldAfter.body && stateHeldAfter.body.data &&
      stateHeldAfter.body.data.messages) || []).filter(function (one) {
        return one.id === heldMessageId;
      })[0] || {};
    const heldQueued = ((stateHeldAfter.body && stateHeldAfter.body.data &&
      stateHeldAfter.body.data.outbox) || []).filter(function (one) {
        return one && one.messageId === heldMessageId;
      });
    ok("only the owner releases the held message once, the release queues it and a second is refused",
      heldReviewC.status === 403 && heldRelease.status === 200 &&
      heldRelease.body.answer.queued === true && heldAgain.status === 400 &&
      heldAfterRow.held === false && heldQueued.length === 1,
      JSON.stringify([heldReviewC.status, heldRelease.status, heldAgain.status,
        heldQueued.length]).slice(0, 160));

    const buyerMoved = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "buyer-advance", id: bBuyer.body.id,
        requestId: "pg-buyer-advance" }) });
    const taskMade = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "task-create", id: bBuyer.body.id,
        requestId: "pg-task-create" }) });
    const taskId = String((taskMade.body && taskMade.body.id) || "");
    const taskDone = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "task-done", id: taskId,
        requestId: "pg-task-done" }) });
    const stateMoved = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    const movedBuyer = ((stateMoved.body && stateMoved.body.data &&
      stateMoved.body.data.buyers) || []).filter(function (one) {
        return one.id === (bBuyer.body && bBuyer.body.id);
      })[0] || {};
    const movedTask = ((stateMoved.body && stateMoved.body.data &&
      stateMoved.body.data.tasks) || []).filter(function (one) {
        return one.id === taskId;
      })[0] || {};
    ok("the buyer advances and its task changes status to done on Postgres",
      buyerMoved.status === 200 && taskMade.status === 200 &&
      taskDone.status === 200 && movedBuyer.stage === "verified" &&
      movedBuyer.verified === true && movedTask.status === "done" &&
      movedTask.ownerId === b.id,
      JSON.stringify([movedBuyer.stage, movedTask.status]).slice(0, 140));
    ok("another account cannot advance account B's buyer or finish its task",
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "buyer-advance", id: bBuyer.body.id,
          requestId: "pg-buyer-advance-c" }) })).status === 403 &&
      (await ask(port, "/api/action", { method: "POST", headers: headers(c.cookie),
        body: JSON.stringify({ type: "task-done", id: taskId,
          requestId: "pg-task-done-c" }) })).status === 403);

    /* ---- the API permissions of each role, on the real server ---- */
    ok("no session reads no record: state, messages and requests are 401",
      (await ask(port, "/api/state")).status === 401 &&
      (await ask(port, "/api/messages")).status === 401 &&
      (await ask(port, "/api/requests")).status === 401);
    ok("a sales account is refused the owner's routes",
      (await ask(port, "/api/audit", { headers: { cookie: b.cookie } })).status === 403 &&
      (await ask(port, "/api/intake", { headers: { cookie: b.cookie } })).status === 403 &&
      (await ask(port, "/api/accounts", { headers: { cookie: b.cookie } })).status === 403 &&
      (await ask(port, "/api/cost?deal=DEAL-000005",
        { headers: { cookie: b.cookie } })).status === 403 &&
      (await ask(port, "/api/reset", { method: "POST", headers: headers(b.cookie),
        body: JSON.stringify({ action: "reset" }) })).status === 403);
    ok("a sales account reads its own book and the routes its role owns",
      (await ask(port, "/api/messages", { headers: { cookie: b.cookie } })).status === 200 &&
      (await ask(port, "/api/report", { headers: { cookie: b.cookie } })).status === 200 &&
      (await ask(port, "/api/dedupe", { headers: { cookie: b.cookie } })).status === 200 &&
      (await ask(port, "/api/requests", { headers: { cookie: b.cookie } })).status === 200);
    ok("a supplier account reads the state and messages but not the company routes",
      (await ask(port, "/api/state", { headers: { cookie: a.cookie } })).status === 200 &&
      (await ask(port, "/api/messages", { headers: { cookie: a.cookie } })).status === 200 &&
      (await ask(port, "/api/audit", { headers: { cookie: a.cookie } })).status === 403 &&
      (await ask(port, "/api/intake", { headers: { cookie: a.cookie } })).status === 403 &&
      (await ask(port, "/api/report", { headers: { cookie: a.cookie } })).status === 403 &&
      (await ask(port, "/api/services", { headers: { cookie: a.cookie } })).status === 403 &&
      (await ask(port, "/api/company?id=BUY-000001",
        { headers: { cookie: a.cookie } })).status === 403);
    const migrationStatus = await ask(port, "/api/migration-status",
      { headers: { cookie: ownerCookie } });
    const migrationBody = migrationStatus.body || {};
    ok("the owner reads the applied migrations from the real Postgres",
      migrationStatus.status === 200 && migrationBody.ok === true &&
      ["001", "002", "003", "004", "005"].every(function (id) {
        return String(migrationBody["irx:migration:" + id + ":status"] || "")
          .indexOf("applied@") === 0;
      }) && Boolean(migrationBody["irx:target"]), migrationStatus.text.slice(0, 160));
    ok("the migration record is refused to a sales account",
      (await ask(port, "/api/migration-status",
        { headers: { cookie: b.cookie } })).status === 403);

    /* ---- 5. The provider registry in meta, the service request and the audit ---- */
    const prov = await ask(port, "/api/providers", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", name: "PG Forwarder", country: "IR",
        kinds: ["freight_sea", "customs"],
        licence: { number: "PG-LIC-1", validUntil: "2027-01-01" },
        contact: { email: "pg.provider@example.com", phone: "+981234567890" },
        rating: 4 }) });
    const provId = String((prov.body && prov.body.provider && prov.body.provider.id) || "");
    ok("the provider is written to Postgres", prov.status === 200 &&
      provId.indexOf("PRV-") === 0, prov.text.slice(0, 140));
    const provRow = await one("select value from meta where key = $1",
      ["irx:provider:" + provId]);
    ok("the provider row is in meta with its licence, kinds and contact",
      Boolean(provRow) && String(provRow.value).indexOf("PG Forwarder") >= 0 &&
      String(provRow.value).indexOf("PG-LIC-1") >= 0 &&
      String(provRow.value).indexOf("pg.provider@example.com") >= 0);
    ok("the same provider is a duplicate and a bad kind is refused",
      (await ask(port, "/api/providers", { method: "POST", headers: headers(ownerCookie),
        body: JSON.stringify({ action: "create", name: "PG Forwarder", country: "IR",
          kinds: ["freight_sea"],
          licence: { number: "PG-LIC-2", validUntil: "2027-01-01" } }) })).status === 409 &&
      (await ask(port, "/api/providers", { method: "POST", headers: headers(ownerCookie),
        body: JSON.stringify({ action: "create", name: "PG Bad Kind", country: "IR",
          kinds: ["teleport"],
          licence: { number: "PG-LIC-3", validUntil: "2027-01-01" } }) })).status === 400);
    const expiredProv = await ask(port, "/api/providers", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", name: "PG Expired", country: "IR",
        kinds: ["customs"], licence: { number: "PG-LIC-4", validUntil: "2020-01-01" } }) });
    ok("a passed licence date is reported expired from Postgres",
      expiredProv.status === 200 && expiredProv.body.provider.licence.expired === true);
    const provOwner = await ask(port, "/api/providers", { headers: { cookie: ownerCookie } });
    const provB = await ask(port, "/api/providers", { headers: { cookie: b.cookie } });
    ok("the provider contact reaches the owner and is withheld from a sales account",
      provOwner.status === 200 && provOwner.text.indexOf("pg.provider@example.com") >= 0 &&
      provB.status === 200 && provB.text.indexOf("pg.provider@example.com") === -1);
    ok("a supplier account reads no provider registry",
      (await ask(port, "/api/providers", { headers: { cookie: a.cookie } })).status === 403);
    const svcOne = await ask(port, "/api/services", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "PG sea freight one", requestId: caseBId, origin: "Bandar Abbas",
        destination: "Hamburg", quantity: "20", unit: "t", currency: "USD",
        providers: [provId] }) });
    const svcTwo = await ask(port, "/api/services", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "PG sea freight two", requestId: caseBId, origin: "Bandar Abbas",
        destination: "Rotterdam", quantity: "20", unit: "t", currency: "USD",
        providers: [provId] }) });
    const svcOneId = String((svcOne.body && svcOne.body.request &&
      svcOne.body.request.id) || "");
    ok("two service requests name the provider id and keep it in Postgres",
      svcOne.status === 200 && svcTwo.status === 200 &&
      svcOne.body.request.providerIds.indexOf(provId) >= 0 &&
      svcTwo.body.request.providerIds.indexOf(provId) >= 0 && Boolean(svcOneId),
      svcOne.text.slice(0, 140));
    ok("an unknown provider id is refused before the service request",
      (await ask(port, "/api/services", { method: "POST", headers: headers(ownerCookie),
        body: JSON.stringify({ action: "create", kind: "freight_sea",
          title: "PG sea freight bad", requestId: caseBId, destination: "Hamburg",
          currency: "USD", providers: ["PRV-NOT-THERE"] }) })).status === 404);

    /* ---- 6. The company 360 view and the duplicate check on Postgres ---- */
    const party360 = await ask(port, "/api/parties", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "buyer", company: "PG 360 Co",
        country: "DE", contact: { name: "PG Contact", email: "pg.360@example.com" } }) });
    const party360Id = String((party360.body && party360.body.party &&
      party360.body.party.id) || "");
    const bBuyer360 = await ask(port, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG 360 Co",
        country: "Germany", requestId: "pg-360-buyer-b" }) });
    const bCase360 = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Saffron", qty: 10, path: "domestic",
        buyerId: String((bBuyer360.body && bBuyer360.body.id) || ""), destCountry: "DE" }) });
    const cBuyer360 = await ask(port, "/api/action", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG 360 Co",
        country: "Germany", requestId: "pg-360-buyer-c" }) });
    const cCase360 = await ask(port, "/api/requests", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ product: "Dates", qty: 40, path: "import",
        buyerId: String((cBuyer360.body && cBuyer360.body.id) || ""), destCountry: "DE" }) });
    const viewOwner = await ask(port, "/api/company?id=" + encodeURIComponent(party360Id),
      { headers: { cookie: ownerCookie } });
    const ownerCases = ((viewOwner.body && viewOwner.body.requests) || []).map(function (one) {
      return one.id;
    });
    ok("the owner's 360 view on Postgres shows both cases and the contact",
      party360.status === 200 && viewOwner.status === 200 &&
      ownerCases.indexOf(bCase360.body.id) >= 0 &&
      ownerCases.indexOf(cCase360.body.id) >= 0 &&
      viewOwner.text.indexOf("pg.360@example.com") >= 0, viewOwner.text.slice(0, 200));
    const viewB = await ask(port, "/api/company?id=" + encodeURIComponent(party360Id),
      { headers: { cookie: b.cookie } });
    const bCases = ((viewB.body && viewB.body.requests) || []).map(function (one) {
      return one.id;
    });
    ok("the scoped 360 view on Postgres reads only its own case and hides the contact",
      viewB.status === 200 && bCases.indexOf(bCase360.body.id) >= 0 &&
      bCases.indexOf(cCase360.body.id) === -1 &&
      viewB.body.company && viewB.body.company.contact === null &&
      viewB.text.indexOf("pg.360@example.com") === -1, viewB.text.slice(0, 200));
    ok("a supplier account reads no company 360 view",
      (await ask(port, "/api/company?id=" + encodeURIComponent(party360Id),
        { headers: { cookie: a.cookie } })).status === 403);
    const partyD = await ask(port, "/api/parties", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "buyer", company: "PG Dedupe Co",
        country: "DE" }) });
    const dedupePartyId = String((partyD.body && partyD.body.party &&
      partyD.body.party.id) || "");
    const buyerD = await ask(port, "/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG Dedupe Co Ltd",
        country: "Germany", requestId: "pg-dedupe-buyer" }) });
    const dedupeOut = await ask(port, "/api/dedupe", { headers: { cookie: ownerCookie } });
    ok("the duplicate check on Postgres reports a company and its buyer row as one",
      partyD.status === 200 && buyerD.status === 200 && dedupeOut.status === 200 &&
      (dedupeOut.body.groups || []).some(function (one) {
        return one.ids.indexOf(dedupePartyId) >= 0 &&
          one.ids.indexOf(String(buyerD.body.id || "")) >= 0;
      }), dedupeOut.text.slice(0, 200));

    /* ---- 6b. Two servers, one version, real Postgres: one writer wins, the
       other is refused 409 and the version in the database moves once ---- */
    const cross = await inviteAccount(port, ownerCookie, "PG Cross Session",
      "pg.cross@example.com", "sales", "");
    const racePort = 8139;
    raceServer = await startServer(racePort, URL_);
    ok("a second server starts on the same Postgres for the two-writer check",
      raceServer.up === true, raceServer.log());
    if (raceServer.up) {
      const raceOwner = await login(racePort, OWNER.email, OWNER.password);
      const raceStateA = await ask(port, "/api/state", { headers: { cookie: ownerCookie } });
      const raceStateB = await ask(racePort, "/api/state",
        { headers: { cookie: raceOwner.cookie } });
      const versionA = Number((raceStateA.body && raceStateA.body.version) || 0);
      const versionB = Number((raceStateB.body && raceStateB.body.version) || 0);
      ok("both servers read the same version from the shared Postgres",
        raceOwner.status === 200 && versionA === versionB && versionA > 0,
        [versionA, versionB].join(","));
      const baseRows = ((raceStateA.body && raceStateA.body.data &&
        raceStateA.body.data.products) || []);
      const rowsA = baseRows.concat([{ id: "p-race-a", fa: "کالای الف",
        en: "Race product A", group: "test" }]);
      const rowsB = baseRows.concat([{ id: "p-race-b", fa: "کالای ب",
        en: "Race product B", group: "test" }]);
      const raceSend = function (p, cookie, rows) {
        return ask(p, "/api/action", { method: "POST", headers: headers(cookie),
          body: JSON.stringify({ type: "records", list: "products", rows: rows, at: versionA }) });
      };
      const raced = await Promise.all([
        raceSend(port, ownerCookie, rowsA),
        raceSend(racePort, raceOwner.cookie, rowsB)
      ]);
      const statuses = raced.map(function (one) { return one.status; });
      const winner = raced[0].status === 200 ? "p-race-a" : "p-race-b";
      const loser = winner === "p-race-a" ? "p-race-b" : "p-race-a";
      ok("two simultaneous writers on one version over two servers: one 200 and one 409",
        statuses.filter(function (one) { return one === 200; }).length === 1 &&
        statuses.filter(function (one) { return one === 409; }).length === 1,
        statuses.join(","));
      const raceAfter = await ask(port, "/api/state", { headers: { cookie: ownerCookie } });
      const raceIds = ((raceAfter.body && raceAfter.body.data &&
        raceAfter.body.data.products) || []).map(function (one) { return one.id; });
      const raceVersion = Number((raceAfter.body && raceAfter.body.version) || 0);
      ok("the winner's row is in Postgres, the loser's is not, and the version moved once",
        raceIds.indexOf(winner) >= 0 && raceIds.indexOf(loser) === -1 &&
        raceVersion === versionA + 1, [raceVersion, winner, loser].join("|"));
      /* ---- a session opened on one instance is refused by the other at once
         after the account's sessions are revoked on the first ---- */
      const raceB = await login(racePort, "pg.cross@example.com", PASS);
      const raceBBefore = await ask(racePort, "/api/state", {
        headers: { cookie: raceB.cookie } });
      const raceBRevoke = await ask(port, "/api/accounts/revoke", { method: "POST",
        headers: headers(ownerCookie), body: JSON.stringify({ uid: cross.id }) });
      const raceBAfter = await ask(racePort, "/api/state", {
        headers: { cookie: raceB.cookie } });
      ok("a session opened on one instance is refused by the other after revocation on PostgreSQL",
        raceB.status === 200 && raceBBefore.status === 200 && raceBRevoke.status === 200 &&
        raceBAfter.status === 401,
        JSON.stringify([raceB.status, raceBBefore.status, raceBRevoke.status,
          raceBAfter.status]).slice(0, 160));
      await stopServer(raceServer);
      raceServer = null;
    }

    /* ---- 6c. A JPEG document is kept in Postgres without its EXIF segment ---- */
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x12]),
      Buffer.from("Exif\u0000\u0000", "latin1"), Buffer.alloc(10, 7)]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1,
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0xff, 0xd9])]);
    const jpegDoc = await ask(port, "/api/documents", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG JPEG photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.jpg", mime: "image/jpeg",
        data: jpeg.toString("base64") }) });
    const jpegDocId = String((jpegDoc.body && jpegDoc.body.document &&
      jpegDoc.body.document.id) || "");
    const jpegRaw = await ask(port, "/api/documents?raw=" + encodeURIComponent(jpegDocId),
      { headers: { cookie: ownerCookie } });
    const jpegMeta = await one("select value from meta where key = $1",
      ["irx:doc:" + jpegDocId]);
    ok("a JPEG document is kept in Postgres without its EXIF segment and the pixels stay",
      jpegDoc.status === 200 && jpegDoc.body.document.file.withoutMetadata === true &&
      jpegDoc.body.document.file.bytes === jpeg.length - app1.length &&
      jpegRaw.status === 200 &&
      Number(jpegRaw.headers.get("content-length")) === jpeg.length - app1.length &&
      Boolean(jpegMeta) && String(jpegMeta.value).indexOf('"withoutMetadata":true') >= 0,
      JSON.stringify([jpegDoc.status, jpegDoc.body.document &&
        jpegDoc.body.document.file]).slice(0, 180));

    /* ---- 6d. The sanctions register and its screening on Postgres ---- */
    const sanEntry = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", name: "PG Sanctioned Trading Co",
        list: "PG national list", sourceUrl: "https://example.gov/pg-list",
        country: "IR", aliases: ["pg sanctioned trading"] }) });
    const sanId = String((sanEntry.body && sanEntry.body.entry &&
      sanEntry.body.entry.id) || "");
    const sanDup = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", name: "pg-sanctioned trading co",
        list: "PG national list" }) });
    ok("the owner adds a sanctions entry to Postgres and the same name on the list is 409",
      sanEntry.status === 200 && sanId.indexOf("SAN-") === 0 &&
      sanDup.status === 409, JSON.stringify([sanEntry.status, sanDup.status]));
    const sanAddB = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "add", name: "B Added Entry", list: "PG list" }) });
    const sanScreenB = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "screen", name: "PG Sanctioned Trading Co" }) });
    const sanScreenHit = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "screen", name: "PG Sanctioned Trading Co",
        kind: "supplier", id: "SUP-1", country: "IR" }) });
    const sanScreenMiss = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "screen", name: "PG Clean Company",
        country: "DE" }) });
    const sanHitId = String((sanScreenHit.body && sanScreenHit.body.screening &&
      sanScreenHit.body.screening.id) || "");
    const sanMissId = String((sanScreenMiss.body && sanScreenMiss.body.screening &&
      sanScreenMiss.body.screening.id) || "");
    ok("a name on the register is a hit, another is none, and a sales account is refused the screening",
      sanAddB.status === 403 && sanScreenB.status === 403 &&
      sanScreenHit.status === 200 && sanScreenHit.body.hit === true &&
      sanScreenHit.body.matches.length === 1 &&
      sanScreenHit.body.matches[0].id === sanId &&
      sanScreenHit.body.matches[0].sameCountry === true &&
      sanScreenHit.body.screening.listSize === 1 &&
      sanScreenMiss.status === 200 && sanScreenMiss.body.hit === false &&
      sanScreenMiss.body.screening.listSize === 1 &&
      sanHitId.indexOf("SCR-") === 0 && sanMissId.indexOf("SCR-") === 0 &&
      sanScreenMiss.body.screening.note.indexOf("not a legal clearance") >= 0,
      JSON.stringify([sanAddB.status, sanScreenB.status, sanScreenHit.body.hit,
        sanScreenMiss.body.hit]).slice(0, 160));
    const sanMeta = await one("select value from meta where key = $1", ["irx:sanction:" + sanId]);
    const scrMeta = await one("select value from meta where key = $1",
      ["irx:sanctionscreen:" + sanHitId]);
    ok("the sanctions entry and its screening are rows in Postgres meta",
      Boolean(sanMeta) && String(sanMeta.value).indexOf("PG Sanctioned Trading Co") >= 0 &&
      Boolean(scrMeta) && String(scrMeta.value).indexOf('"hit":true') >= 0 &&
      String(scrMeta.value).indexOf('"listSize":1') >= 0,
      JSON.stringify([Boolean(sanMeta), Boolean(scrMeta)]));

    /* ---- 6e. The contract room on Postgres ---- */
    const ctrSupInvite = await ask(port, "/api/accounts", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "invite", name: "PG Supplier Two",
        email: "pg.sup2@example.com", role: "supplier", supplierId: "SUP-2" }) });
    await ask(port, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: ctrSupInvite.body.token, password: PASS }) });
    const ctrSupLogin = await login(port, "pg.sup2@example.com", PASS);
    const ctrSupId = String((ctrSupLogin.body && ctrSupLogin.body.account &&
      ctrSupLogin.body.account.id) || "");
    const ctrCreate = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "create", requestId: caseBId, supplierId: "SUP-2",
        kind: "proforma", title: "PG proforma 20 t", amount: 60000, currency: "USD",
        terms: ["CIF Hamburg", "50% advance"],
        obligations: ["buyer | Open the letter of credit | 2026-06-15",
          "supplier | Ship the goods | 2026-05-20"] }) });
    const ctrId = String((ctrCreate.body && ctrCreate.body.contract &&
      ctrCreate.body.contract.id) || "");
    const ctrNotOwn = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ action: "create", requestId: caseBId, supplierId: "SUP-2",
        kind: "proforma", title: "Not its case" }) });
    const ctrEditDraft = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "edit", id: ctrId, amount: 58000,
        terms: ["CIF Hamburg", "50% advance", "shipment in May"] }) });
    const ctrFinal = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "finalize", id: ctrId }) });
    const ctrEditFinal = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "edit", id: ctrId, title: "Late change" }) });
    ok("a contract is made from a case in Postgres, edited as a draft and frozen with its own digest",
      ctrCreate.status === 200 && ctrId.indexOf("CTR-") === 0 &&
      ctrCreate.body.contract.status === "draft" &&
      ctrCreate.body.contract.obligations.length === 2 &&
      ctrNotOwn.status === 403 && ctrEditDraft.status === 200 &&
      ctrEditDraft.body.contract.amount === 58000 &&
      ctrFinal.status === 200 && ctrFinal.body.contract.status === "final" &&
      ctrFinal.body.contract.sha256.length === 64 &&
      ctrFinal.body.contract.frozen.terms.length === 3 &&
      ctrEditFinal.status === 400,
      JSON.stringify([ctrCreate.status, ctrNotOwn.status, ctrFinal.status,
        ctrEditFinal.status]));
    const ctrAcceptBuyer = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    const ctrAcceptAgain = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    const ctrAcceptByC = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "supplier" }) });
    const ctrAcceptSup = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ctrSupLogin.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "supplier" }) });
    ok("the buyer and the supplier accept the final version in Postgres and both sides make it agreed",
      ctrSupLogin.status === 200 && Boolean(ctrSupId) &&
      ctrAcceptBuyer.status === 200 && ctrAcceptBuyer.body.agreed === false &&
      ctrAcceptAgain.status === 409 && ctrAcceptByC.status === 403 &&
      ctrAcceptSup.status === 200 && ctrAcceptSup.body.agreed === true &&
      ctrAcceptSup.body.contract.status === "agreed" &&
      ctrAcceptSup.body.contract.accepted.supplier === true &&
      ctrAcceptSup.body.contract.accepts.supplier.by === ctrSupId &&
      ctrAcceptBuyer.body.contract.signatures.buyer.sha256 ===
        ctrFinal.body.contract.sha256 &&
      ctrAcceptSup.body.contract.signatures.supplier.sha256 ===
        ctrFinal.body.contract.sha256 &&
      ctrAcceptSup.body.contract.signatures.supplier.signer === ctrSupId,
      JSON.stringify([ctrAcceptBuyer.status, ctrAcceptAgain.status,
        ctrAcceptByC.status, ctrAcceptSup.status, ctrSupLogin.status]));
    const ctrOblNoNote = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-1",
        act: "done" }) });
    const ctrOblDone = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-1",
        act: "done", note: "bank opened the credit" }) });
    const ctrOblSupDone = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ctrSupLogin.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-2",
        act: "done", note: "shipped in May" }) });
    const ctrOblWrong = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(c.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-1",
        act: "done", note: "not its case" }) });
    ok("an agreed contract's obligations settle in Postgres by their own side once",
      ctrOblNoNote.status === 400 && ctrOblDone.status === 200 &&
      ctrOblDone.body.contract.obligations[0].status === "done" &&
      ctrOblDone.body.contract.obligations[0].statusBy === b.id &&
      ctrOblSupDone.status === 200 &&
      ctrOblSupDone.body.contract.obligations[1].status === "done" &&
      ctrOblSupDone.body.contract.obligations[1].statusBy === ctrSupId &&
      ctrOblWrong.status === 403 &&
      ctrOblSupDone.body.contract.sha256 === ctrFinal.body.contract.sha256,
      JSON.stringify([ctrOblNoNote.status, ctrOblDone.status, ctrOblSupDone.status,
        ctrOblWrong.status]).slice(0, 160));
    const ctrMeta = await one("select value from meta where key = $1", ["irx:contract:" + ctrId]);
    const ctrRevise = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "revise", id: ctrId }) });
    const ctrNewId = String((ctrRevise.body && ctrRevise.body.contract &&
      ctrRevise.body.contract.id) || "");
    const ctrOldMeta = await one("select value from meta where key = $1", ["irx:contract:" + ctrId]);
    const ctrNewMeta = await one("select value from meta where key = $1",
      ["irx:contract:" + ctrNewId]);
    ok("the contract version and its freeze are a row in Postgres meta, and a new version supersedes it",
      Boolean(ctrMeta) && String(ctrMeta.value).indexOf('"status":"agreed"') >= 0 &&
      String(ctrMeta.value).indexOf('"sha256":"' + ctrFinal.body.contract.sha256 + '"') >= 0 &&
      String(ctrMeta.value).indexOf('"status":"done"') >= 0 &&
      String(ctrMeta.value).indexOf('"signer":"' + b.id + '"') >= 0 &&
      ctrRevise.status === 200 && ctrNewId.indexOf("CTR-") === 0 &&
      ctrRevise.body.contract.version === 2 && ctrRevise.body.contract.replaces === ctrId &&
      ctrRevise.body.contract.obligations.length === 2 &&
      ctrRevise.body.contract.obligations.every(function (one) {
        return one.status === "pending" && one.statusBy === "";
      }) &&
      Boolean(ctrOldMeta) && String(ctrOldMeta.value).indexOf('"status":"superseded"') >= 0 &&
      String(ctrOldMeta.value).indexOf('"supersededBy":"' + ctrNewId + '"') >= 0 &&
      Boolean(ctrNewMeta) && String(ctrNewMeta.value).indexOf('"version":2') >= 0 &&
      String(ctrNewMeta.value).indexOf('"replaces":"' + ctrId + '"') >= 0,
      JSON.stringify([Boolean(ctrMeta), ctrRevise.status, Boolean(ctrOldMeta),
        Boolean(ctrNewMeta)]));
    const ctrFinalTwo = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "finalize", id: ctrNewId }) });
    await ask(port, "/api/contracts", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ action: "accept", id: ctrNewId, side: "buyer" }) });
    await ask(port, "/api/contracts", { method: "POST", headers: headers(ctrSupLogin.cookie),
      body: JSON.stringify({ action: "accept", id: ctrNewId, side: "supplier" }) });
    const ctrNewObl = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrNewId, obligationId: "OBL-1",
        act: "done", note: "done on the new version" }) });
    const ctrArchiveNo = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "archive", id: ctrNewId }) });
    const ctrArchive = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "archive", id: ctrNewId, reason: "PG files closed" }) });
    const ctrArchiveTwice = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "archive", id: ctrNewId, reason: "again" }) });
    const ctrReviseArchived = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "revise", id: ctrNewId }) });
    ok("an agreed contract is archived with its reason once, and the archived version takes no new version",
      ctrFinalTwo.status === 200 && ctrNewObl.status === 200 &&
      ctrNewObl.body.contract.obligations[0].status === "done" &&
      ctrArchiveNo.status === 400 &&
      ctrArchive.status === 200 && ctrArchive.body.contract.status === "archived" &&
      ctrArchive.body.contract.archivedReason === "PG files closed" &&
      ctrArchiveTwice.status === 409 && ctrReviseArchived.status === 400,
      JSON.stringify([ctrFinalTwo.status, ctrNewObl.status, ctrArchiveNo.status,
        ctrArchive.status, ctrArchiveTwice.status, ctrReviseArchived.status]));

    /* ---- 6f. The market CSV import, its review and the recorded prices on Postgres ---- */
    const mktHead = "product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt,supplierRef,validUntil\n";
    const mktCsv = mktHead +
      "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "almonds,GLOBAL_REFERENCE_PRICE,9.10,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "dates,GLOBAL_REFERENCE_PRICE,abc,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "saffron,VERIFIED_SUPPLIER_QUOTE,110,USD,kg,SRC-quote,2026-03-01,2026-03-02,SUP-9,2030-01-01\n";
    const mktImport = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "import", fileName: "pg-prices.csv",
        sourceName: "Open reference", sourceUrl: "https://example.org/list", csv: mktCsv }) });
    const mktId = String((mktImport.body && mktImport.body.review &&
      mktImport.body.review.id) || "");
    const mktSales = await ask(port, "/api/market", { method: "POST",
      headers: headers(b.cookie), body: JSON.stringify({ action: "import", csv: mktCsv }) });
    const mktBefore = await ask(port, "/api/market", { headers: { cookie: ownerCookie } });
    const mktApproveB = await ask(port, "/api/market", { method: "POST",
      headers: headers(b.cookie), body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktApprove = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktApproveTwice = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktAfter = await ask(port, "/api/market", { headers: { cookie: ownerCookie } });
    ok("a market CSV import is reviewed in Postgres and nothing is recorded before the owner approves",
      mktImport.status === 200 && mktId.indexOf("MKR-") === 0 &&
      mktImport.body.review.status === "pending" &&
      mktImport.body.review.counts.lines === 5 && mktImport.body.review.counts.good === 3 &&
      mktImport.body.review.counts.bad === 1 && mktImport.body.review.counts.skipped === 1 &&
      mktSales.status === 403 && mktBefore.body.count === 0 &&
      mktApproveB.status === 403 && mktApprove.status === 200 &&
      mktApprove.body.imported === 3 && mktApproveTwice.status === 409 &&
      mktAfter.body.count === 3,
      JSON.stringify([mktImport.status, mktApprove.status, mktAfter.body.count]).slice(0, 160));
    const mktReviewMeta = await one("select value from meta where key = $1",
      ["irx:marketreview:" + mktId]);
    const mktPriceId = String((mktApprove.body.review.imported || [])[0] || "");
    const mktPriceMeta = await one("select value from meta where key = $1",
      ["irx:price:" + mktPriceId]);
    ok("the import review and each recorded price are rows in Postgres meta",
      Boolean(mktReviewMeta) && String(mktReviewMeta.value).indexOf('"status":"approved"') >= 0 &&
      String(mktReviewMeta.value).indexOf('"imported":["' + mktPriceId + '"') >= 0 &&
      Boolean(mktPriceMeta) && String(mktPriceMeta.value).indexOf("SRC-") >= 0 &&
      String(mktPriceMeta.value).indexOf('"value":7.4') >= 0,
      JSON.stringify([Boolean(mktReviewMeta), mktPriceId, Boolean(mktPriceMeta)]));
    const mktAgain = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "import", csv: mktCsv +
        "barberry,GLOBAL_REFERENCE_PRICE,12,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" }) });
    const mktAgainId = String((mktAgain.body && mktAgain.body.review &&
      mktAgain.body.review.id) || "");
    const mktRejectNo = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "reject", id: mktAgainId }) });
    const mktReject = await ask(port, "/api/market", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "reject", id: mktAgainId, reason: "PG not this month" }) });
    const mktCountAfter = await ask(port, "/api/market", { headers: { cookie: ownerCookie } });
    const mktPublic = await ask(port, "/api/market?public=1", { headers: { cookie: b.cookie } });
    ok("a second import skips what is recorded, a rejected import records nothing, and the public view hides the supplier",
      mktAgain.status === 200 && mktAgain.body.review.counts.skipped === 4 &&
      mktAgain.body.review.counts.good === 1 && mktAgain.body.review.counts.bad === 1 &&
      mktAgain.body.review.good[0].product === "barberry" &&
      mktRejectNo.status === 400 && mktReject.status === 200 &&
      mktReject.body.review.status === "rejected" &&
      mktCountAfter.body.count === 3 && mktPublic.status === 200 &&
      mktPublic.body.prices.length === 3 &&
      mktPublic.body.prices.some(function (one) {
        return one.available === true && one.product === "pistachio";
      }) &&
      mktPublic.body.prices.some(function (one) {
        return one.available === false && one.product === "saffron";
      }) &&
      mktPublic.text.indexOf("SUP-9") === -1,
      JSON.stringify([mktAgain.status, mktReject.status, mktPublic.status]).slice(0, 160));

    /* ---- 6g. Finance, logistics, meetings, tickets and sessions on Postgres ---- */
    /* The collection events the invoice payments name: the register reads the ledger
       of the same deal, so each payment is backed by a recorded collection in its
       own currency. DEAL-000005 is kept in USD; DEAL-000004 in EUR for the cheque. */
    const pgColInv1 = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "COL-PG-INV-1",
        currency: "USD", amount: 500000, ref: "PG-RCPT-INV-1" }) });
    const pgColInv2 = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "COL-PG-INV-2",
        amount: 400000, ref: "PG-RCPT-INV-2" }) });
    const pgColChq = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000004", id: "COL-PG-CHQ-1",
        currency: "EUR", amount: 120000, ref: "PG-RCPT-CHQ-1" }) });
    ok("the collection events behind the Postgres invoices are recorded in their own ledger",
      pgColInv1.status === 200 && pgColInv2.status === 200 && pgColChq.status === 200,
      JSON.stringify([pgColInv1.status, pgColInv2.status, pgColChq.status]).slice(0, 140));
    const pgInv = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 500000, dueDate: "2027-01-31" }) });
    const pgInvId = String((pgInv.body && pgInv.body.invoice && pgInv.body.invoice.id) || "");
    const pgInvIssue = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "issue", id: pgInvId }) });
    const pgInvPay = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "pay", id: pgInvId, paymentId: "PAY-PG-1",
        amount: 200000, ref: "PG-REF-1", eventId: "COL-PG-INV-1" }) });
    const pgInvPayAgain = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "pay", id: pgInvId, paymentId: "PAY-PG-1",
        amount: 100000, ref: "PG-REF-1", eventId: "COL-PG-INV-1" }) });
    const pgInvOver = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "pay", id: pgInvId, paymentId: "PAY-PG-2",
        amount: 400000, ref: "PG-REF-2", eventId: "COL-PG-INV-2" }) });
    const pgInvVoidPaid = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "void", id: pgInvId, reason: "PG late" }) });
    const pgInv2 = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", dealId: "DEAL-000006", currency: "USD",
        amount: 100000 }) });
    const pgInv2Id = String((pgInv2.body && pgInv2.body.invoice && pgInv2.body.invoice.id) || "");
    await ask(port, "/api/invoices", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "issue", id: pgInv2Id }) });
    const pgInvVoidNo = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "void", id: pgInv2Id }) });
    const pgInvVoid = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "void", id: pgInv2Id, reason: "PG cancelled" }) });
    const pgInvVoidTwice = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "void", id: pgInv2Id, reason: "PG again" }) });
    const pgInvList = await ask(port, "/api/invoices?deal=DEAL-000005",
      { headers: { cookie: ownerCookie } });
    const pgInvB = await ask(port, "/api/invoices?deal=DEAL-000005",
      { headers: { cookie: b.cookie } });
    ok("an invoice is issued and paid in Postgres, a payment is once, and a void needs its reason",
      pgInv.status === 200 && pgInvId.indexOf("INV-") === 0 && pgInvIssue.status === 200 &&
      pgInvIssue.body.invoice.status === "issued" && pgInvPay.status === 200 &&
      pgInvPay.body.invoice.paid === 200000 && pgInvPay.body.invoice.balance === 300000 &&
      pgInvPay.body.invoice.status === "partially_paid" &&
      pgInvPayAgain.status === 409 && pgInvOver.status === 400 &&
      pgInvVoidPaid.status === 400 && pgInv2.status === 200 &&
      pgInvVoidNo.status === 400 && pgInvVoid.status === 200 &&
      pgInvVoid.body.invoice.status === "void" && pgInvVoidTwice.status === 409 &&
      pgInvB.status === 403 && pgInvList.status === 200 &&
      (pgInvList.body.invoices || []).some(function (one) {
        return one.id === pgInvId && one.paid === 200000 && one.balance === 300000;
      }),
      JSON.stringify([pgInv.status, pgInvIssue.status, pgInvPay.status, pgInvPayAgain.status,
        pgInvVoid.status, pgInvVoidTwice.status]).slice(0, 160));
    const pgChqInv = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", dealId: "DEAL-000004", currency: "EUR",
        amount: 300000, dueDate: "2027-02-20" }) });
    const pgChqInvId = String((pgChqInv.body && pgChqInv.body.invoice &&
      pgChqInv.body.invoice.id) || "");
    await ask(port, "/api/invoices", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "issue", id: pgChqInvId }) });
    const pgChq1 = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-add", id: pgChqInvId, chequeNo: "PG-CHQ-1",
        bank: "Bank Melli", dueDate: "2027-02-15", amount: 120000 }) });
    const pgChq1Id = String((pgChq1.body && pgChq1.body.cheque &&
      pgChq1.body.cheque.id) || "");
    const pgChqDup = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-add", id: pgChqInvId, chequeNo: "pg-chq-1",
        bank: "bank melli", dueDate: "2027-02-16", amount: 1000 }) });
    const pgChq2 = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-add", id: pgChqInvId, chequeNo: "PG-CHQ-2",
        bank: "Bank Saderat", dueDate: "2027-02-17", amount: 80000 }) });
    const pgChq2Id = String((pgChq2.body && pgChq2.body.cheque &&
      pgChq2.body.cheque.id) || "");
    const pgChqBounceNo = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-bounce", id: pgChqInvId,
        chequeId: pgChq2Id }) });
    const pgChqBounce = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-bounce", id: pgChqInvId,
        chequeId: pgChq2Id, reason: "PG bank returned it" }) });
    const pgChqClear = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-clear", id: pgChqInvId,
        chequeId: pgChq1Id, eventId: "COL-PG-CHQ-1" }) });
    const pgChqClearTwice = await ask(port, "/api/invoices", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "cheque-clear", id: pgChqInvId,
        chequeId: pgChq1Id, eventId: "COL-PG-CHQ-2" }) });
    const pgChqMeta = await one("select value from meta where key = $1",
      ["irx:invoice:" + pgChqInvId]);
    ok("invoice cheques are kept in Postgres with their settlement and a cleared cheque becomes a payment",
      pgChqInv.status === 200 && pgChqInvId.indexOf("INV-") === 0 &&
      pgChq1.status === 200 && pgChq1.body.invoice.pendingCheques === 120000 &&
      pgChqDup.status === 409 && pgChqBounceNo.status === 400 &&
      pgChqBounce.status === 200 && pgChqBounce.body.cheque.status === "bounced" &&
      pgChqClear.status === 200 && pgChqClear.body.invoice.paid === 120000 &&
      pgChqClear.body.invoice.status === "partially_paid" &&
      pgChqClear.body.invoice.pendingCheques === 0 &&
      pgChqClear.body.invoice.payments.some(function (one) {
        return one.method === "cheque" && one.eventId === "COL-PG-CHQ-1";
      }) && pgChqClearTwice.status === 409 && Boolean(pgChqMeta) &&
      String(pgChqMeta.value).indexOf('"chequeNo":"PG-CHQ-1"') >= 0 &&
      String(pgChqMeta.value).indexOf('"status":"cleared"') >= 0 &&
      String(pgChqMeta.value).indexOf('"reason":"PG bank returned it"') >= 0,
      JSON.stringify([pgChqInv.status, pgChq1.status, pgChqDup.status,
        pgChqBounce.status, pgChqClear.status, pgChqClearTwice.status]).slice(0, 180));
    const pgInvMeta = await one("select value from meta where key = $1", ["irx:invoice:" + pgInvId]);
    ok("the invoice and its payment are rows in Postgres meta",
      Boolean(pgInvMeta) && String(pgInvMeta.value).indexOf('"id":"PAY-PG-1"') >= 0 &&
      String(pgInvMeta.value).indexOf('"amount":200000') >= 0,
      JSON.stringify([Boolean(pgInvMeta)]));
    const pgDue = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "due", dealId: "DEAL-000007", currency: "USD",
        due: 500000 }) });
    const pgCollect = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000007", id: "COL-PG-1",
        amount: 300000, ref: "PG-RCPT-1", tax: 0, passThrough: 0 }) });
    const pgCollectAgain = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000007", id: "COL-PG-1",
        amount: 300000, ref: "PG-RCPT-1" }) });
    const pgRefund = await ask(port, "/api/collections", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "refund", dealId: "DEAL-000007", id: "COL-PG-2",
        amount: 50000, ref: "PG-RFND-1" }) });
    const pgLedger = await ask(port, "/api/collections?deal=DEAL-000007",
      { headers: { cookie: ownerCookie } });
    const pgLedgerB = await ask(port, "/api/collections?deal=DEAL-000007",
      { headers: { cookie: b.cookie } });
    ok("the commission due and its collection are recorded in Postgres and one event id counts once",
      pgDue.status === 200 && pgDue.body.ledger.due === 500000 &&
      pgCollect.status === 200 && pgCollect.body.ledger.totals.collected === 300000 &&
      pgCollectAgain.status === 409 && pgRefund.status === 200 &&
      pgLedger.status === 200 && pgLedger.body.ledger.events.length === 2 &&
      pgLedgerB.status === 403,
      JSON.stringify([pgDue.status, pgCollect.status, pgCollectAgain.status,
        pgRefund.status, pgLedgerB.status]).slice(0, 160));
    const pgRate = await ask(port, "/api/rates", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", from: "USD", to: "EUR", rate: "0.9200",
        source: "PG test board", kind: "market", at: 1765000000000 }) });
    const pgRateId = String((pgRate.body && pgRate.body.rate && pgRate.body.rate.id) || "");
    const pgRateDup = await ask(port, "/api/rates", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", from: "USD", to: "EUR", rate: "0.9200",
        source: "PG test board", kind: "market", at: 1765000000000 }) });
    const pgRateExpire = await ask(port, "/api/rates", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "expire", id: pgRateId }) });
    const pgRateExpireTwice = await ask(port, "/api/rates", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "expire", id: pgRateId }) });
    const pgRateList = await ask(port, "/api/rates", { headers: { cookie: ownerCookie } });
    ok("a rate is recorded and expired in Postgres once, and the same rate twice is 409",
      pgRate.status === 200 && pgRateId.indexOf("RATE-") === 0 &&
      pgRateDup.status === 409 && pgRateExpire.status === 200 &&
      pgRateExpire.body.rate.expires > 0 && pgRateExpireTwice.status === 409 &&
      pgRateList.status === 200 &&
      (pgRateList.body.rates || []).some(function (one) {
        return one.id === pgRateId && one.from === "USD" && one.to === "EUR";
      }),
      JSON.stringify([pgRate.status, pgRateDup.status, pgRateExpire.status,
        pgRateExpireTwice.status]).slice(0, 160));
    const pgShip = await ask(port, "/api/logistics", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: false,
        carrier: "PG Line" }) });
    const pgShipId = String((pgShip.body && pgShip.body.shipment && pgShip.body.shipment.id) || "");
    const pgShipEvent = await ask(port, "/api/logistics", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "event", id: pgShipId, code: "in_transit",
        place: "Jebel Ali", simulated: true }) });
    const pgShipNoLabel = await ask(port, "/api/logistics", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "event", id: pgShipId, code: "customs", place: "Hamburg" }) });
    const pgShipBadStep = await ask(port, "/api/logistics", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "event", id: pgShipId, code: "delivered",
        simulated: false }) });
    const pgShipList = await ask(port, "/api/logistics?deal=DEAL-000005",
      { headers: { cookie: ownerCookie } });
    ok("a shipment and its events are recorded in Postgres with simulated and recorded kept apart",
      pgShip.status === 200 && pgShipId.indexOf("SHP-") === 0 &&
      pgShip.body.shipment.status === "booked" &&
      pgShipEvent.status === 200 && pgShipEvent.body.shipment.status === "in_transit" &&
      pgShipEvent.body.shipment.simulatedEvents === 1 &&
      pgShipEvent.body.shipment.recordedEvents === 1 &&
      pgShipNoLabel.status === 400 && pgShipBadStep.status === 400 &&
      pgShipList.status === 200 &&
      (pgShipList.body.shipments || []).some(function (one) {
        return one.id === pgShipId && one.status === "in_transit";
      }),
      JSON.stringify([pgShip.status, pgShipEvent.status, pgShipNoLabel.status,
        pgShipBadStep.status]).slice(0, 160));
    const pgMeet = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG meeting",
        startsAt: Date.now() + 3600000, timezone: "Asia/Tehran", durationMin: 45,
        dealId: "DEAL-000005",
        participants: [{ name: "PG Guest", role: "attendee", tz: "Europe/Berlin" }] }) });
    const pgMeetId = String((pgMeet.body && pgMeet.body.meeting && pgMeet.body.meeting.id) || "");
    /* A meeting room with ten participants on PostgreSQL: the organizer plus ten
       invited people, eleven rows in all, kept in the database and read back
       after the restart. */
    const pgMeetTen = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG ten-person room",
        startsAt: Date.now() + 7200000, timezone: "UTC", durationMin: 60,
        dealId: "DEAL-000005",
        participants: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (i) {
          return { name: "PG Guest " + i, role: "attendee",
            tz: i % 2 ? "Europe/Berlin" : "UTC" };
        }) }) });
    const pgMeetTenId = String((pgMeetTen.body && pgMeetTen.body.meeting &&
      pgMeetTen.body.meeting.id) || "");
    const pgMeetTenList = await ask(port, "/api/meetings", { headers: { cookie: ownerCookie } });
    ok("a meeting room with ten participants is created and kept on PostgreSQL",
      pgMeetTen.status === 200 && pgMeetTenId.indexOf("MTG-") === 0 &&
      pgMeetTen.body.meeting.status === "scheduled" &&
      pgMeetTen.body.meeting.participants.length === 11 &&
      pgMeetTen.body.meeting.participants.filter(function (one) {
        return one.role === "attendee" && one.invite === "invited";
      }).length === 10 &&
      pgMeetTen.body.meeting.counts && pgMeetTen.body.meeting.counts.total === 11 &&
      pgMeetTenList.status === 200 &&
      (pgMeetTenList.body.meetings || []).some(function (one) {
        return one.id === pgMeetTenId && one.participants.length === 11;
      }),
      JSON.stringify([pgMeetTen.status, pgMeetTenId,
        pgMeetTen.body && pgMeetTen.body.meeting &&
        (pgMeetTen.body.meeting.participants || []).length]).slice(0, 200));
    /* A sensitive meeting on PostgreSQL: created waiting, refused an invitation,
       opened by the owner with its note — all three before the restart, so the
       approval itself has to come back from the database. */
    const pgSensitive = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG sensitive room",
        startsAt: Date.now() + 5 * 3600000, timezone: "UTC", sensitive: true,
        sensitiveReason: "a price is on the table",
        participants: [{ name: "PG Sensitive Guest", tz: "Europe/Berlin" }] }) });
    const pgSensitiveId = String((pgSensitive.body && pgSensitive.body.meeting &&
      pgSensitive.body.meeting.id) || "");
    const pgSensitiveInvite = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "invite", id: pgSensitiveId,
        participants: [{ name: "PG Late Guest", tz: "UTC" }] }) });
    const pgSensitiveOpen = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "approve", id: pgSensitiveId,
        note: "the owner read the price on PG" }) });
    ok("a sensitive meeting waits on PostgreSQL and the owner opens it once",
      pgSensitive.status === 200 && pgSensitiveId.indexOf("MTG-") === 0 &&
      pgSensitive.body.meeting.status === "awaiting_owner" &&
      pgSensitiveInvite.status === 409 && pgSensitiveInvite.body.awaitingOwner === true &&
      pgSensitiveOpen.status === 200 &&
      pgSensitiveOpen.body.meeting.status === "scheduled" &&
      pgSensitiveOpen.body.meeting.approval &&
      pgSensitiveOpen.body.meeting.approval.note === "the owner read the price on PG",
      JSON.stringify([pgSensitive.status, pgSensitiveInvite.status,
        pgSensitiveOpen.status]).slice(0, 160));
    const pgMeetInvite = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "invite", id: pgMeetId,
        participants: [{ name: "PG Second", role: "attendee", tz: "UTC" }] }) });    const pgMeetPropose = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "propose", zones: ["Asia/Tehran", "Europe/Berlin"] }) });
    const pgMeetTranslate = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "translate", from: "en", to: "fa",
        text: "shipment and invoice" }) });
    const pgMeetList = await ask(port, "/api/meetings", { headers: { cookie: ownerCookie } });
    const pgMeetC = await ask(port, "/api/meetings", { headers: { cookie: c.cookie } });
    const pgMeetCId = await ask(port, "/api/meetings?id=" + encodeURIComponent(pgMeetId),
      { headers: { cookie: c.cookie } });
    ok("a meeting is created and managed in Postgres, a proposed slot keeps the working hours, and a stranger reads none",
      pgMeet.status === 200 && pgMeetId.indexOf("MTG-") === 0 &&
      pgMeet.body.meeting.status === "scheduled" &&
      pgMeet.body.meeting.participants.length === 2 &&
      pgMeetInvite.status === 200 && pgMeetInvite.body.added === 1 &&
      pgMeetPropose.status === 200 && pgMeetPropose.body.slots.length > 0 &&
      pgMeetPropose.body.zones.indexOf("Asia/Tehran") >= 0 &&
      pgMeetTranslate.status === 200 && pgMeetTranslate.body.method === "glossary" &&
      pgMeetList.status === 200 &&
      (pgMeetList.body.meetings || []).some(function (one) { return one.id === pgMeetId; }) &&
      pgMeetC.status === 200 &&
      (pgMeetC.body.meetings || []).every(function (one) { return one.id !== pgMeetId; }) &&
      pgMeetCId.status === 403,
      JSON.stringify([pgMeet.status, pgMeetInvite.status, pgMeetPropose.status,
        pgMeetTranslate.status, pgMeetCId.status]).slice(0, 160));
    const pgMeetDoc = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "doc-add", id: pgMeetId,
        title: "PG minutes", kind: "minutes",
        text: "The PG parties agreed on 20 t." }) });
    const pgMeetDocBad = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "doc-add", id: pgMeetId, title: "Bad",
        kind: "video", text: "x" }) });
    const pgMeetMoveStart = Date.now() + 4 * 86400000;
    const pgMeetMove = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "reschedule", id: pgMeetId,
        startsAt: pgMeetMoveStart }) });
    const pgMeetSuggest = await ask(port, "/api/meetings", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "propose", id: pgMeetId, from: Date.now(), days: 2 }) });
    ok("a meeting document is kept in Postgres and a meeting moves to a free time with its calendar-aware slots",
      pgMeetDoc.status === 200 && pgMeetDoc.body.document.id === "MDOC-1" &&
      pgMeetDoc.body.meeting.docs.length === 1 &&
      pgMeetDocBad.status === 400 &&
      pgMeetMove.status === 200 && pgMeetMove.body.meeting.startsAt === pgMeetMoveStart &&
      pgMeetSuggest.status === 200 && Array.isArray(pgMeetSuggest.body.slots) &&
      pgMeetSuggest.body.slots.length > 0,
      JSON.stringify([pgMeetDoc.status, pgMeetDocBad.status, pgMeetMove.status,
        pgMeetSuggest.status]).slice(0, 180));
    const pgTicket = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", subject: "PG ticket",
        message: "The PG ticket body", kind: "support", priority: "high",
        dealId: "DEAL-000005" }) });
    const pgTicketId = String((pgTicket.body && pgTicket.body.ticket &&
      pgTicket.body.ticket.id) || "");
    const pgTicketReply = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "reply", id: pgTicketId, message: "PG reply" }) });
    const pgTicketCloseNo = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ action: "close", id: pgTicketId }) });
    const pgTicketClose = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "close", id: pgTicketId, reason: "PG solved" }) });
    const pgTicketLate = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "reply", id: pgTicketId, message: "late" }) });
    const pgTicketTwice = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "close", id: pgTicketId, reason: "again" }) });
    const pgTicketsB = await ask(port, "/api/tickets", { headers: { cookie: b.cookie } });
    ok("a ticket is opened, answered and closed in Postgres once, and another account reads none of it",
      pgTicket.status === 200 && pgTicketId.indexOf("TCK-") === 0 &&
      pgTicket.body.ticket.status === "open" &&
      pgTicketReply.status === 200 && pgTicketReply.body.ticket.messages.length === 2 &&
      pgTicketCloseNo.status === 400 && pgTicketClose.status === 200 &&
      pgTicketClose.body.ticket.status === "closed" &&
      pgTicketLate.status === 400 && pgTicketTwice.status === 409 &&
      pgTicketsB.status === 200 &&
      (pgTicketsB.body.tickets || []).every(function (one) { return one.id !== pgTicketId; }),
      JSON.stringify([pgTicket.status, pgTicketReply.status, pgTicketCloseNo.status,
        pgTicketClose.status, pgTicketLate.status, pgTicketTwice.status]).slice(0, 160));
    const twinA = await inviteAccount(port, ownerCookie, "PG Ticket Twin",
      "pg.twin1@example.com", "sales", "");
    const twinB = await inviteAccount(port, ownerCookie, "PG Ticket Twin",
      "pg.twin2@example.com", "sales", "");
    const pgTwinTicket = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(twinA.cookie),
      body: JSON.stringify({ action: "create", subject: "PG twin ticket",
        message: "Two accounts with one name own their tickets apart." }) });
    const pgTwinId = String((pgTwinTicket.body && pgTwinTicket.body.ticket &&
      pgTwinTicket.body.ticket.id) || "");
    const pgTwinBList = await ask(port, "/api/tickets", { headers: { cookie: twinB.cookie } });
    const pgTwinBReply = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(twinB.cookie),
      body: JSON.stringify({ action: "reply", id: pgTwinId, message: "not mine" }) });
    const pgTwinBClose = await ask(port, "/api/tickets", { method: "POST",
      headers: headers(twinB.cookie),
      body: JSON.stringify({ action: "close", id: pgTwinId, reason: "not mine" }) });
    ok("two accounts with the same name own their tickets apart in Postgres",
      twinA.id && twinB.id && twinA.id !== twinB.id &&
      pgTwinTicket.status === 200 && pgTwinId.indexOf("TCK-") === 0 &&
      pgTwinTicket.text.indexOf('"byId":"' + twinA.id + '"') >= 0 &&
      pgTwinBList.status === 200 &&
      (pgTwinBList.body.tickets || []).every(function (one) { return one.id !== pgTwinId; }) &&
      pgTwinBReply.status === 403 && pgTwinBClose.status === 403,
      JSON.stringify([twinA.id, twinB.id, pgTwinTicket.status, pgTwinBList.status,
        pgTwinBReply.status, pgTwinBClose.status]).slice(0, 200));
    const pgSessList = await ask(port, "/api/accounts/sessions",
      { headers: { cookie: ownerCookie } });
    const pgSessB = ((pgSessList.body && pgSessList.body.sessions) || []).filter(function (one) {
      return one && one.uid === b.id;
    });
    const pgRevoke = await ask(port, "/api/accounts/revoke", { method: "POST",
      headers: headers(ownerCookie), body: JSON.stringify({ uid: c.id }) });
    const pgRevokedRead = await ask(port, "/api/state", { headers: { cookie: c.cookie } });
    const pgOtherRead = await ask(port, "/api/state", { headers: { cookie: b.cookie } });
    ok("the owner lists the sessions in Postgres and revoking an account's sessions ends them at once",
      pgSessList.status === 200 && pgSessB.length >= 1 && pgRevoke.status === 200 &&
      Array.isArray(pgRevoke.body.ended) && pgRevoke.body.ended.length >= 1 &&
      pgRevokedRead.status === 401 && pgOtherRead.status === 200,
      JSON.stringify([pgSessList.status, pgSessB.length, pgRevoke.status,
        pgRevokedRead.status, pgOtherRead.status]).slice(0, 160));

    /* ---- 7. The audit rows and the count of them ---- */
    const auditRows = await pool.query(
      "select action, record_table, record_id, actor, role from audit_event order by id");
    const actions = auditRows.rows.map(function (row) { return row.action; });
    ok("the audit trail in Postgres holds the Stage B actions with their actors",
      actions.indexOf("supplierFile.answer") >= 0 &&
      actions.indexOf("request.edit") >= 0 &&
      actions.indexOf("provider.create") >= 0 &&
      actions.indexOf("request.open") >= 0 &&
      actions.indexOf("contract.finalize") >= 0 &&
      actions.indexOf("contract.obligation.done") >= 0 &&
      actions.indexOf("contract.archive") >= 0 &&
      actions.indexOf("meeting.docAdd") >= 0 &&
      actions.indexOf("meeting.reschedule") >= 0 &&
      actions.indexOf("invoice.chequeAdd") >= 0 &&
      actions.indexOf("invoice.chequeClear") >= 0 &&
      actions.indexOf("invoice.chequeBounce") >= 0 &&
      actions.indexOf("market.import") >= 0 &&
      actions.indexOf("market.import.approve") >= 0 &&
      actions.indexOf("market.price") >= 0 &&
      auditRows.rows.filter(function (row) {
        return row.action === "market.import.approve";
      }).every(function (row) { return row.role === "owner"; }) &&
      auditRows.rows.filter(function (row) { return row.action === "supplierFile.answer"; })
        .every(function (row) { return row.actor === a.id && row.role === "supplier"; }) &&
      auditRows.rows.filter(function (row) { return row.action === "request.edit"; })
        .every(function (row) { return row.actor === b.id && row.role === "sales"; }) &&
      auditRows.rows.filter(function (row) { return row.action === "contract.create"; })
        .length > 0 && auditRows.rows.filter(function (row) {
        return row.action === "contract.create";
      }).every(function (row) { return row.actor === b.id && row.role === "sales"; }) &&
      auditRows.rows.filter(function (row) { return row.action === "contract.accept"; })
        .length > 0 && auditRows.rows.filter(function (row) {
        return row.action === "contract.accept" && row.actor === ctrSupId;
      }).length > 0 && auditRows.rows.filter(function (row) {
        return row.action === "contract.accept" && row.actor === ctrSupId;
      }).every(function (row) { return row.role === "supplier"; }) &&
      auditRows.rows.filter(function (row) {
        return row.action === "contract.accept" && row.actor === b.id;
      }).every(function (row) { return row.role === "sales"; }),
      JSON.stringify(actions.slice(0, 12)));
    const auditCount = Number((await one("select count(*)::int as n from audit_event")).n);
    const versionBefore = Number((await ask(port, "/api/health")).body.version);
    let versionAtRestart = versionBefore;

    /* ---- 7b. Round 41 on Postgres: the structured payment term and cheque,
       the supplier hold on the paths that write, the review of a held text,
       disclosure control, the WebP/GIF metadata and the periodic summary ---- */
    const r41Today = new Date().toISOString().slice(0, 10);
    const r41Case = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg", path: "export",
        deliveryPlace: "PG warehouse, call +98 912 111 2233",
        payment: { method: "cheque", dueDate: "2026-06-01", chequeNo: "CH-PG-1",
          bank: "Bank Melli" } }) });
    const r41CaseId = String((r41Case.body && r41Case.body.id) || "");
    const r41BadPay = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg",
        payment: { method: "cheque", chequeNo: "CH-PG-2" } }) });
    const r41Note = await one("select note from requests where id = $1", [r41CaseId]);
    ok("a case with a structured cheque payment is kept in Postgres, and an incomplete cheque is refused",
      r41Case.status === 200 && r41Case.body.request.payment.chequeNo === "CH-PG-1" &&
      r41Case.body.request.paymentTerms.indexOf("CH-PG-1") >= 0 &&
      r41BadPay.status === 400 && Boolean(r41Note) &&
      String(r41Note.note).indexOf("IRX_REQUEST_V1:") === 0 &&
      String(r41Note.note).indexOf('"chequeNo":"CH-PG-1"') >= 0,
      JSON.stringify([r41Case.status, r41BadPay.status]).slice(0, 140));
    const r41SuppA = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "supplier-add", id: r41CaseId, supplierId: "SUP-1" }) });
    await ask(port, "/api/requests", { method: "POST", headers: headers(b.cookie),
      body: JSON.stringify({ action: "supplier-add", id: r41CaseId, supplierId: "SUP-2" }) });
    const r41Offer = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "offer-add", id: r41CaseId, supplierId: "SUP-1",
        price: 1200, currency: "USD",
        payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-07-01" } }) });
    ok("an offer with a structured letter of credit is kept on the case in Postgres",
      r41SuppA.status === 200 && r41Offer.status === 200 &&
      r41Offer.body.answer.offer.payment.bank === "Bank Saderat" &&
      r41Offer.body.answer.offer.payment.method === "lc" &&
      r41Offer.body.answer.offer.paymentTerms.indexOf("Bank Saderat") >= 0,
      JSON.stringify([r41SuppA.status, r41Offer.status]).slice(0, 140));
    const r41Neg = await ask(port, "/api/negotiations", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "open", requestId: r41CaseId, supplierId: "SUP-2" }) });
    const r41NegId = String((r41Neg.body && r41Neg.body.negotiation &&
      r41Neg.body.negotiation.id) || "");
    const r41NegPost = await ask(port, "/api/negotiations", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "post", id: r41NegId, side: "buyer",
        account: "@pg_buyer", channel: "telegram",
        text: "mail me at buyer.r41@example.com for the papers", requestId: "pg-r41-neg-1" }) });
    const r41NegReviewB = await ask(port, "/api/negotiations", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "review", id: r41NegId,
        eventId: r41NegPost.body && r41NegPost.body.event && r41NegPost.body.event.id,
        decision: "release" }) });
    const r41NegRelease = await ask(port, "/api/negotiations", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "review", id: r41NegId,
        eventId: r41NegPost.body && r41NegPost.body.event && r41NegPost.body.event.id,
        decision: "release" }) });
    const r41NegReviewAgain = await ask(port, "/api/negotiations", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "review", id: r41NegId,
        eventId: r41NegPost.body && r41NegPost.body.event && r41NegPost.body.event.id,
        decision: "release" }) });
    const r41NegMeta = await one("select value from meta where key = $1",
      ["irx:neg:" + r41NegId]);
    ok("a held negotiation message is released once in Postgres and the hold is kept in meta",
      r41Neg.status === 200 && r41NegPost.status === 200 &&
      r41NegPost.body.held === true && r41NegReviewB.status === 403 &&
      r41NegRelease.status === 200 && r41NegRelease.body.event.held === false &&
      r41NegReviewAgain.status === 409 && Boolean(r41NegMeta) &&
      String(r41NegMeta.value).indexOf('"held":false') >= 0 &&
      String(r41NegMeta.value).indexOf('"decision":"release"') >= 0,
      JSON.stringify([r41NegPost.status, r41NegReviewB.status, r41NegRelease.status,
        r41NegReviewAgain.status]).slice(0, 160));
    const r41Ctr = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "create", requestId: r41CaseId, supplierId: "SUP-1",
        kind: "contract", title: "PG round 41 contract", amount: 900, currency: "USD",
        terms: ["FOB Bandar Abbas"], text: "PG contract, call +98 912 111 2233" }) });
    const r41CtrId = String((r41Ctr.body && r41Ctr.body.contract &&
      r41Ctr.body.contract.id) || "");
    const r41CtrFinal = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "finalize", id: r41CtrId }) });
    const r41CtrSha = String((r41CtrFinal.body && r41CtrFinal.body.contract &&
      r41CtrFinal.body.contract.sha256) || "");
    const r41CtrReview = await ask(port, "/api/contracts", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "review", id: r41CtrId, decision: "release" }) });
    const r41CtrMeta = await one("select value from meta where key = $1",
      ["irx:contract:" + r41CtrId]);
    ok("a held contract is frozen with its digest, released in Postgres and the digest never moves",
      r41Ctr.status === 200 && r41Ctr.body.contract.held === true &&
      r41CtrFinal.status === 200 && r41CtrSha.length === 64 &&
      r41CtrReview.status === 200 && r41CtrReview.body.contract.held === false &&
      r41CtrReview.body.contract.sha256 === r41CtrSha &&
      Boolean(r41CtrMeta) && String(r41CtrMeta.value).indexOf('"held":false') >= 0 &&
      String(r41CtrMeta.value).indexOf(r41CtrSha) >= 0,
      JSON.stringify([r41Ctr.status, r41CtrFinal.status, r41CtrReview.status]).slice(0, 160));

    /* the supplier and party hold on the paths that write */
    const r41Party = await ask(port, "/api/parties", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "PG Round41 Hold Co", country: "IR" }) });
    const r41PartyId = String((r41Party.body && r41Party.body.party &&
      r41Party.body.party.id) || "");
    await ask(port, "/api/sanctions", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", name: "PG Round41 Hold Co",
        list: "PG list", country: "IR" }) });
    const r41Screen = await ask(port, "/api/sanctions", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "screen", name: "PG Round41 Hold Co",
        subjectKind: "party", subjectId: r41PartyId, country: "IR" }) });
    const r41HeldCase = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Dates", qty: 3, unit: "t", path: "export",
        partyId: r41PartyId }) });
    const r41HeldCaseId = String((r41HeldCase.body && r41HeldCase.body.id) || "");
    const r41Link = await ask(port, "/api/parties", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "link", id: r41PartyId,
        account: "USR-PG-R41-HOLD-LINK" }) });
    await ask(port, "/api/sanctions", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "clear", kind: "party", subjectId: r41PartyId,
        reason: "PG not the listed company" }) });
    const r41FreeCase = await ask(port, "/api/requests", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ product: "Dates", qty: 4, unit: "t", path: "export",
        partyId: r41PartyId }) });
    ok("a case opened for a company held by a sanction flag carries the hold in Postgres, and a cleared flag no longer holds",
      r41Party.status === 200 && r41Screen.status === 200 &&
      r41Screen.body.hit === true && r41HeldCase.status === 200 &&
      r41HeldCase.body.sanctionHold === true &&
      r41HeldCase.body.request.sanctionHold === true &&
      r41HeldCase.body.request.sanctionFlag.indexOf(r41PartyId) > 0 &&
      r41Link.status === 200 && r41Link.body.party.sanctionHold === true &&
      r41FreeCase.status === 200 && r41FreeCase.body.sanctionHold === false &&
      r41FreeCase.body.request.sanctionHold === undefined,
      JSON.stringify([r41Party.status, r41Screen.status, r41HeldCase.status,
        r41Link.body && r41Link.body.party && r41Link.body.party.sanctionHold,
        r41FreeCase.body && r41FreeCase.body.sanctionHold]).slice(0, 180));

    /* disclosure control: only the named fields leave, and nothing while held */
    const r41Disc = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "mark", subjectKind: "request",
        subjectId: r41CaseId, fields: "product,deliveryPlace", recipient: "PG Bank",
        purpose: "PG trade finance check" }) });
    const r41DiscId = String((r41Disc.body && r41Disc.body.disclosure &&
      r41Disc.body.disclosure.id) || "");
    const r41DiscHeld = await ask(port, "/api/disclosure?id=" + encodeURIComponent(r41DiscId),
      { headers: { cookie: ownerCookie } });
    const r41DiscReleaseB = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ action: "release", id: r41DiscId, decision: "release" }) });
    const r41DiscRelease = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "release", id: r41DiscId, decision: "release" }) });
    const r41DiscRead = await ask(port, "/api/disclosure?id=" + encodeURIComponent(r41DiscId),
      { headers: { cookie: ownerCookie } });
    const r41DiscOther = await ask(port, "/api/disclosure?id=" + encodeURIComponent(r41DiscId),
      { headers: { cookie: a.cookie } });
    const r41DiscMeta = await one("select value from meta where key = $1",
      ["irx:disclose:" + r41DiscId]);
    ok("a held disclosure leaves nothing in Postgres until it is released, then only the named fields",
      r41Disc.status === 200 && r41Disc.body.held === true && Boolean(r41DiscId) &&
      r41DiscHeld.status === 200 && r41DiscHeld.body.released === null &&
      r41DiscReleaseB.status === 403 && r41DiscRelease.status === 200 &&
      r41DiscRead.status === 200 && r41DiscRead.body.released.product === "Saffron" &&
      r41DiscRead.body.released.deliveryPlace.indexOf("912") > 0 &&
      r41DiscRead.body.released.qty === undefined &&
      r41DiscRead.body.released.buyerMessage === undefined &&
      r41DiscOther.status === 403 && Boolean(r41DiscMeta) &&
      String(r41DiscMeta.value).indexOf('"held":false') >= 0,
      JSON.stringify([r41Disc.status, r41DiscHeld.status, r41DiscReleaseB.status,
        r41DiscRelease.status, r41DiscOther.status]).slice(0, 180));

    /* the periodic finance summary of the day: the ledger of DEAL-000007 and the
       issued invoice of DEAL-000005 are the records already written above */
    const r41Fin = await ask(port, "/api/finance-summary?from=" + encodeURIComponent(r41Today) +
      "&to=" + encodeURIComponent(r41Today), { headers: { cookie: ownerCookie } });
    const r41FinB = await ask(port, "/api/finance-summary?from=" + encodeURIComponent(r41Today) +
      "&to=" + encodeURIComponent(r41Today), { headers: { cookie: b.cookie } });
    const r41FinBad = await ask(port, "/api/finance-summary?from=2026-02-30&to=" +
      encodeURIComponent(r41Today), { headers: { cookie: ownerCookie } });
    const r41Usd = ((r41Fin.body && r41Fin.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    ok("the periodic finance summary reads the Postgres ledgers, invoices and payments by currency",
      r41Fin.status === 200 && r41Fin.body.days === 1 &&
      r41FinB.status === 403 && r41FinBad.status === 400 &&
      r41Usd.received === 1200000 && r41Usd.refunds === 50000 &&
      r41Usd.net === 1150000 && r41Usd.outstanding === 250000 &&
      r41Usd.invoiced === 500000 && r41Usd.paidOut === 0 &&
      r41Usd.ledgers === 2 && r41Usd.events === 4 && r41Usd.invoices === 1,
      JSON.stringify([r41Fin.status, r41FinB.status, r41FinBad.status, r41Usd]).slice(0, 220));

    /* the WebP and the GIF: metadata taken off before they are kept */
    const r41WebpChunk = function (name, data) {
      const head = Buffer.alloc(8);
      head.write(name, 0, 4, "ascii");
      head.writeUInt32LE(data.length, 4);
      return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
    };
    const r41WebpFlags = Buffer.alloc(10, 0);
    r41WebpFlags[0] = 0x0c;
    const r41Webp = Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.alloc(4),
      Buffer.from("WEBP", "ascii"), r41WebpChunk("VP8X", r41WebpFlags),
      r41WebpChunk("EXIF", Buffer.from("Exif\u0000\u0000pg-camera-place", "latin1")),
      r41WebpChunk("VP8 ", Buffer.from([9, 8, 7, 6, 5, 4]))]);
    r41Webp.writeUInt32LE(r41Webp.length - 8, 4);
    const r41WebpMade = await ask(port, "/api/documents", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG WebP photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.webp", mime: "image/webp",
        data: r41Webp.toString("base64") }) });
    const r41WebpId = String((r41WebpMade.body && r41WebpMade.body.document &&
      r41WebpMade.body.document.id) || "");
    const r41WebpRaw = await ask(port, "/api/documents?raw=" + encodeURIComponent(r41WebpId),
      { headers: { cookie: ownerCookie } });
    const r41WebpMeta = await one("select value from meta where key = $1", ["irx:doc:" + r41WebpId]);
    ok("a WebP document is kept without its EXIF chunk in Postgres and its VP8X flags are cleared",
      r41WebpMade.status === 200 &&
      r41WebpMade.body.document.file.withoutMetadata === true &&
      r41WebpMade.body.document.file.bytes === r41Webp.length -
        r41WebpChunk("EXIF", Buffer.from("Exif\u0000\u0000pg-camera-place", "latin1")).length &&
      r41WebpRaw.status === 200 && r41WebpRaw.text.indexOf("EXIF") === -1 &&
      r41WebpRaw.text.indexOf("VP8X") >= 0 &&
      Boolean(r41WebpMeta) &&
      String(r41WebpMeta.value).indexOf('"withoutMetadata":true') >= 0,
      JSON.stringify([r41WebpMade.status, r41WebpMade.body.document &&
        r41WebpMade.body.document.file]).slice(0, 180));
    const r41GifSub = function (data) {
      return Buffer.concat([Buffer.from([data.length]), Buffer.from(data, "latin1"),
        Buffer.from([0])]);
    };
    const r41GifImage = Buffer.concat([Buffer.from([0x2c]), Buffer.alloc(9, 0),
      Buffer.from([2]), r41GifSub("pg-pixels")]);
    const r41Gif = Buffer.concat([Buffer.from("GIF89a", "ascii"), Buffer.alloc(7, 0),
      Buffer.from([0x21, 0xfe]), r41GifSub("pg comment block"), r41GifImage,
      Buffer.from([0x3b])]);
    const r41GifMade = await ask(port, "/api/documents", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", title: "PG GIF photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.gif", mime: "image/gif",
        data: r41Gif.toString("base64") }) });
    const r41GifId = String((r41GifMade.body && r41GifMade.body.document &&
      r41GifMade.body.document.id) || "");
    const r41GifRaw = await ask(port, "/api/documents?raw=" + encodeURIComponent(r41GifId),
      { headers: { cookie: ownerCookie } });
    ok("a GIF document is kept without its comment block in Postgres and the image stays",
      r41GifMade.status === 200 &&
      r41GifMade.body.document.file.withoutMetadata === true &&
      r41GifMade.body.document.file.bytes === r41Gif.length -
        (2 + r41GifSub("pg comment block").length) &&
      r41GifRaw.status === 200 && r41GifRaw.text.indexOf("pg comment") === -1 &&
      r41GifRaw.text.indexOf("pg-pixels") >= 0,
      JSON.stringify([r41GifMade.status, r41GifMade.body.document &&
        r41GifMade.body.document.file]).slice(0, 180));
    /* ---- 7c. the pilot readiness reading on Postgres ---- */
    const readyPg = await ask(port, "/api/pilot-readiness",
      { headers: { cookie: ownerCookie } });
    const readyPgSup = await ask(port, "/api/pilot-readiness",
      { headers: { cookie: a.cookie } });
    const readyPgChecks = (readyPg.body && readyPg.body.checks) || [];
    const readyPgIndexes = readyPgChecks.filter(function (one) {
      return one.key === "ownerIndexes";
    })[0] || {};
    const readyPgAudit = readyPgChecks.filter(function (one) {
      return one.key === "auditTrail";
    })[0] || {};
    ok("the pilot readiness reading is ready on PostgreSQL and names its required checks as passed",
      readyPg.status === 200 && readyPg.body.ready === true &&
      readyPg.body.storage === "postgres" &&
      readyPg.body.summary.required.total >= 5 &&
      readyPg.body.summary.required.passed === readyPg.body.summary.required.total &&
      readyPgIndexes.ok === true && readyPgIndexes.level === "required" &&
      readyPgAudit.ok === true && readyPgAudit.level === "required" &&
      readyPgSup.status === 403 && readyPg.text.indexOf("postgresql://") === -1,
      JSON.stringify([readyPg.status, readyPg.body && readyPg.body.ready,
        readyPg.body && readyPg.body.summary, readyPgSup.status]).slice(0, 200));

    /* The version the restart is compared with is read after the round-41
       writes: a change made before the restart is in the document it reads. */
    versionAtRestart = Number((await ask(port, "/api/health")).body.version);

    /* A legacy case written before the payload marker existed and with no
       owner: the restarted server must still read it as it was. */
    await pool.query(
      "insert into requests (id, code, product, status, note, updated_ms) " +
      "values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing",
      ["REQ-LEGACY-PG", "IRX-REQ-999991", "Walnuts", "received",
        "a legacy note with no marker", 1700000000000]);

    /* ---- 8. A real restart: the same cookies, the same records ---- */
    await stopServer(server);
    const port2 = 8136;
    server2 = await startServer(port2, URL_);
    ok("the server starts again on the same Postgres", server2.up === true, server2.log());
    if (!server2.up) return;
    ok("the restart reads the same version and the trade core from Postgres",
      server2.health.version === versionAtRestart && server2.health.storage === "postgres" &&
      server2.health.trade === true && server2.health.owner === true &&
      Boolean(server2.health.ownerIndexes) &&
      Number(server2.health.ownerIndexes.present) === 5, JSON.stringify(server2.health));
    const ownerStill = await ask(port2, "/api/state", { headers: { cookie: ownerCookie } });
    ok("the owner's session and the document survive the restart",
      ownerStill.status === 200 && Boolean(ownerStill.body && ownerStill.body.data));
    const fileStill = await ask(port2, "/api/supplier-file", { headers: { cookie: a.cookie } });
    ok("the supplier's session, file, status and answer survive the restart",
      fileStill.status === 200 && fileStill.body.file &&
      fileStill.body.file.id === fileId &&
      fileStill.body.file.status === "under_review" &&
      fileStill.body.file.answers.length === 1 &&
      fileStill.body.file.answers[0].text === "PG persistence answer",
      fileStill.text.slice(0, 180));
    const caseStill = await ask(port2, "/api/requests", { headers: { cookie: b.cookie } });
    const caseRow = ((caseStill.body && caseStill.body.requests) || []).filter(function (one) {
      return one.id === caseBId;
    })[0] || {};
    ok("the edited case reads back after the restart with both history values",
      caseStill.status === 200 && caseRow.qty === "25 tons" &&
      caseRow.incoterm === "CIF" && caseRow.path === "export" &&
      caseRow.history && caseRow.history.some(function (one) {
        return one && one.changed && one.changed.qty &&
          one.changed.qty.before === "20 tons" && one.changed.qty.after === "25 tons";
      }) &&
      caseRow.history.some(function (one) {
        return one && String(one.note || "").indexOf("supplier SUP-1 taken off") >= 0;
      }),
      JSON.stringify(caseRow).slice(0, 200));
    const legacyList = await ask(port2, "/api/requests", { headers: { cookie: ownerCookie } });
    const legacyRow = ((legacyList.body && legacyList.body.requests) || []).filter(function (one) {
      return one.id === "REQ-LEGACY-PG";
    })[0] || {};
    ok("a legacy case with a plain note and no owner reads back after the restart",
      legacyList.status === 200 && legacyRow.id === "REQ-LEGACY-PG" &&
      legacyRow.note === "a legacy note with no marker" &&
      legacyRow.ownerId === "" && legacyRow.product === "Walnuts" &&
      legacyRow.status === "received", JSON.stringify(legacyRow).slice(0, 200));
    const legacyB = await ask(port2, "/api/requests", { headers: { cookie: b.cookie } });
    ok("the legacy ownerless case is not in a scoped account's list and it cannot change it",
      legacyB.status === 200 &&
      ((legacyB.body && legacyB.body.requests) || []).every(function (one) {
        return one.id !== "REQ-LEGACY-PG";
      }) &&
      (await ask(port2, "/api/action", { method: "POST", headers: headers(b.cookie),
        body: JSON.stringify({ type: "request-archive", id: "REQ-LEGACY-PG",
          requestId: "pg-legacy-archive-b" }) })).status === 403 &&
      (await ask(port2, "/api/requests", { method: "POST", headers: headers(b.cookie),
        body: JSON.stringify({ action: "edit", id: "REQ-LEGACY-PG", qty: "9 kg" }) })).status === 403);
    const crudStill = await ask(port2, "/api/state", { headers: { cookie: b.cookie } });
    const crudStillData = (crudStill.body && crudStill.body.data) || {};
    const crudStillCase = (crudStillData.requests || []).filter(function (one) {
      return one.id === crudCaseId;
    })[0] || {};
    const crudStillContact = (crudStillData.contacts || []).filter(function (one) {
      return one.id === contactId;
    })[0] || {};
    const crudStillBuyer = (crudStillData.buyers || []).filter(function (one) {
      return one.id === (bBuyer.body && bBuyer.body.id);
    })[0] || {};
    const crudStillTask = (crudStillData.tasks || []).filter(function (one) {
      return one.id === taskId;
    })[0] || {};
    const crudStillMessage = (crudStillData.messages || []).filter(function (one) {
      return one.id === bMessageId;
    })[0] || {};
    ok("the archived, restored and status-changed rows survive the restart",
      crudStill.status === 200 && crudStillCase.id === crudCaseId &&
      crudStillCase.archived === true && crudStillContact.id === contactId &&
      crudStillContact.channel === "" && crudStillBuyer.stage === "verified" &&
      crudStillTask.status === "done" && crudStillMessage.id === bMessageId &&
      crudStillMessage.en === "PG message" && crudStillMessage.ownerId === b.id,
      JSON.stringify([crudStillCase.archived, crudStillContact.id, crudStillBuyer.stage,
        crudStillTask.status, crudStillMessage.id]).slice(0, 160));
    const cardStill = await one("select email from contacts where id = $1", [contactId]);
    ok("the full contact card and its email column survive the restart",
      crudStillContact.email === "pg.contact@example.com" &&
      crudStillContact.company === "PG Buyer Co Ltd" &&
      crudStillContact.phone === "+98 912 345 6789" &&
      crudStillContact.country === "Germany" && crudStillContact.city === "Hamburg" &&
      crudStillContact.role === "Purchasing manager" &&
      Array.isArray(crudStillContact.tags) &&
      crudStillContact.tags.join(",") === "vip,priority" &&
      crudStillContact.note === "PG contact note edited" &&
      crudStillContact.ownerId === b.id &&
      Array.isArray(crudStillContact.accounts) && crudStillContact.accounts.length === 1 &&
      crudStillContact.accounts[0].channel === "whatsapp" &&
      cardStill && cardStill.email === "pg.contact@example.com",
      JSON.stringify(crudStillContact).slice(0, 180));
    const crudStillCaseB = (crudStillData.requests || []).filter(function (one) {
      return one.id === caseBId;
    })[0] || {};
    const crudStillHeld = (crudStillData.messages || []).filter(function (one) {
      return one.id === heldMessageId;
    })[0] || {};
    /* The follow-ups of the case are on the record after the restart: the case
       comes back with its step, its two closed lines and the reason one was
       dropped for, and the account's own copy carries no account behind them. */
    const pgStillTasks = Array.isArray(crudStillData.requests)
      ? ((crudStillData.requests || []).filter(function (one) {
        return one.id === crudCaseId;
      })[0] || {}).tasks || []
      : [];
    const pgStillCase = (crudStillData.requests || []).filter(function (one) {
      return one.id === crudCaseId;
    })[0] || {};
    ok("the follow-ups of a case survive the restart with their results and reasons",
      pgStillCase.id === crudCaseId && Array.isArray(pgStillCase.tasks) &&
      pgStillCase.tasks.some(function (one) {
        return one.status === "done" && one.title === "PG follow-up before the restart";
      }) &&
      pgStillCase.tasks.some(function (one) {
        return one.status === "cancelled" && one.why === "PG dropped it before the restart";
      }) &&
      pgStillCase.progress && pgStillCase.progress.total === 17 &&
      pgStillCase.progress.tasks.done === 1 && pgStillCase.progress.tasks.cancelled === 1 &&
      pgStillTasks.every(function (one) { return one.by === undefined; }),
      JSON.stringify([pgStillCase.progress, pgStillTasks]).slice(0, 240));
    const pgTaskRow = await one("select note from requests where id = $1", [crudCaseId]);
    ok("the follow-ups are in the case's own payload in PostgreSQL",
      Boolean(pgTaskRow) && String(pgTaskRow.note || "")
        .indexOf("PG follow-up before the restart") >= 0,
      String(pgTaskRow && pgTaskRow.note).slice(0, 160));
    const ownerForOutbox = await ask(port2, "/api/state",
      { headers: { cookie: ownerCookie } });
    const ownerStillOutbox = (ownerForOutbox.body && ownerForOutbox.body.data &&
      ownerForOutbox.body.data.outbox) || [];
    /* The suppliers, offers and threads of a case are the owner's file, not the
       account's: account B reads its own case as a buyer (suppliers as letters,
       no thread, no supplier id), while the owner's desk reads the whole record
       with both suppliers, the offer and both threads. */
    const ownerCaseBRow = ((ownerForOutbox.body && ownerForOutbox.body.data &&
      ownerForOutbox.body.data.requests) || []).filter(function (one) {
      return one && one.id === caseBId;
    })[0] || {};
    ok("the case suppliers, offers, threads and the reviewed message survive the restart",
      ownerCaseBRow.suppliers && ownerCaseBRow.suppliers.length === 2 &&
      ownerCaseBRow.offers && ownerCaseBRow.offers.length === 1 &&
      ownerCaseBRow.threads && ownerCaseBRow.threads["SUP-1"] &&
      ownerCaseBRow.threads["SUP-1"][0].text === "PG supplier A thread" &&
      ownerCaseBRow.threads["SUP-2"] &&
      ownerCaseBRow.threads["SUP-2"][0].text === "PG supplier B thread" &&
      ownerCaseBRow.progress && ownerCaseBRow.progress.total === 17 &&
      crudStillHeld.id === heldMessageId && crudStillHeld.held === false &&
      crudStillHeld.reviewDecision === "release" &&
      ownerStillOutbox.filter(function (one) {
        return one && one.messageId === heldMessageId;
      }).length === 1,
      JSON.stringify([ownerCaseBRow.id, crudStillHeld.id, ownerStillOutbox.length])
        .slice(0, 180));
    ok("the account reads its own case as a buyer: letters for suppliers and no thread",
      crudStillCaseB.id === caseBId &&
      Array.isArray(crudStillCaseB.suppliers) && crudStillCaseB.suppliers.length === 2 &&
      crudStillCaseB.suppliers.every(function (one) { return typeof one === "string"; }) &&
      crudStillCaseB.threads === undefined &&
      crudStillCaseB.progress && crudStillCaseB.progress.total === 17 &&
      (crudStillCaseB.offers || []).every(function (one) {
        return one.supplierId === undefined;
      }),
      JSON.stringify([crudStillCaseB.suppliers, crudStillCaseB.threads,
        crudStillCaseB.progress]).slice(0, 200));
    const negStill = await ask(port2, "/api/negotiations?id=" + encodeURIComponent(negId),
      { headers: { cookie: b.cookie } });
    ok("the negotiation thread, its two sides and its closing survive the restart",
      negStill.status === 200 && negStill.body.negotiation &&
      negStill.body.negotiation.status === "closed" &&
      negStill.body.negotiation.closedReason === "price agreed" &&
      negStill.body.negotiation.events.length === 2 &&
      negStill.body.negotiation.events[0].side === "supplier" &&
      negStill.body.negotiation.events[0].channel === "whatsapp" &&
      negStill.body.negotiation.events[1].side === "buyer" &&
      negStill.body.negotiation.events[1].account === "@pg_buyer",
      negStill.text.slice(0, 160));
    const sanStill = await ask(port2, "/api/sanctions", { headers: { cookie: ownerCookie } });
    ok("the sanctions entry and its screening records survive the restart",
      sanStill.status === 200 &&
      (sanStill.body.entries || []).some(function (one) { return one.id === sanId; }) &&
      (sanStill.body.screenings || []).some(function (one) {
        return one.id === sanHitId && one.hit === true &&
        one.matches.indexOf(sanId) >= 0 && one.listSize === 1;
      }) &&
      (sanStill.body.screenings || []).some(function (one) {
        return one.id === sanMissId && one.hit === false && one.matches.length === 0;
      }), sanStill.text.slice(0, 160));
    const ctrStill = await ask(port2, "/api/contracts", { headers: { cookie: b.cookie } });
    ok("the contract versions, their digests and their acceptances survive the restart",
      ctrStill.status === 200 &&
      (ctrStill.body.contracts || []).some(function (one) {
        return one.id === ctrNewId && one.status === "archived" &&
          one.version === 2 && one.replaces === ctrId &&
          one.accepted.buyer === true && one.accepted.supplier === true &&
          one.sha256.length === 64 && one.archivedReason === "PG files closed" &&
          one.obligations[0].status === "done" &&
          one.obligations[1].status === "pending" &&
          one.signatures.buyer.sha256 === one.sha256 &&
          one.signatures.supplier.sha256 === one.sha256;
      }) &&
      (ctrStill.body.contracts || []).some(function (one) {
        return one.id === ctrId && one.status === "superseded" &&
          one.supersededBy === ctrNewId && one.accepted.buyer === true &&
          one.accepted.supplier === true && one.sha256.length === 64 &&
          one.obligations[0].status === "done" &&
          one.obligations[1].status === "done" &&
          one.signatures.buyer.sha256 === one.sha256;
      }), ctrStill.text.slice(0, 160));
    const mktStill = await ask(port2, "/api/market", { headers: { cookie: ownerCookie } });
    const mktReviewsStill = await ask(port2, "/api/market?reviews=1",
      { headers: { cookie: ownerCookie } });
    ok("the market prices and the import reviews survive the restart",
      mktStill.status === 200 && mktStill.body.count === 3 &&
      (mktStill.body.prices || []).some(function (one) {
        return one.id === mktPriceId && one.product === "pistachio" && one.value === 7.4;
      }) &&
      mktReviewsStill.status === 200 &&
      (mktReviewsStill.body.reviews || []).some(function (one) {
        return one.id === mktId && one.status === "approved" && one.imported.length === 3;
      }) &&
      (mktReviewsStill.body.reviews || []).some(function (one) {
        return one.id === mktAgainId && one.status === "rejected" &&
          one.rejectReason === "PG not this month";
      }), mktStill.text.slice(0, 160));
    const pgDealBStill = await ask(port2, "/api/state", { headers: { cookie: b.cookie } });
    const pgDealCStill = await ask(port2, "/api/state", { headers: { cookie: c.cookie } });
    const pgDealBRow = ((pgDealBStill.body && pgDealBStill.body.data &&
      pgDealBStill.body.data.deals) || []).filter(function (one) {
      return one && one.id === pgDealId;
    })[0] || {};
    const pgDealCRow = ((pgDealCStill.body && pgDealCStill.body.data &&
      pgDealCStill.body.data.deals) || []).filter(function (one) {
      return one && one.id === pgDealId;
    })[0] || {};
    ok("account B's deal and its delivery commitment survive the restart on PostgreSQL and C reads none of it",
      pgDealBStill.status === 200 && pgDealBRow.id === pgDealId &&
      pgDealBRow.ownerId === b.id && pgDealBRow.delivery &&
      pgDealBRow.delivery.incoterm === "CIF" &&
      pgDealBRow.delivery.deliveryPlace === "Hamburg warehouse" &&
      pgDealBRow.delivery.port === "Hamburg" &&
      pgDealBRow.delivery.destCountry === "DE" &&
      pgDealBRow.delivery.readyDays === 9 &&
      pgDealBRow.delivery.transitDays === 17 &&
      pgDealCStill.status === 401 && !pgDealCRow.id,
      JSON.stringify([pgDealBStill.status, pgDealBRow.ownerId, pgDealBRow.delivery,
        pgDealCStill.status, pgDealCRow.id]).slice(0, 240));
    const seedStill = await ask(port2, "/api/state", { headers: { cookie: ownerCookie } });
    const seedData = (seedStill.body && seedStill.body.data) || {};
    const seedBuyersAll = seedData.buyers || [];
    const seedTasksAll = seedData.tasks || [];
    ok("every sample seed row reads back from Postgres marked sample and a record added later is not",
      seedStill.status === 200 &&
      seedBuyersAll.filter(function (one) { return one.sample === true; }).length === 9 &&
      seedBuyersAll.some(function (one) { return one.sample !== true; }) &&
      (seedData.suppliers || []).length > 0 &&
      (seedData.suppliers || []).every(function (one) { return one.sample === true; }) &&
      (seedData.rfqs || []).length > 0 &&
      (seedData.rfqs || []).every(function (one) { return one.sample === true; }) &&
      (seedData.deals || []).length > 0 &&
      (seedData.deals || []).filter(function (one) { return one.sample === true; }).length > 0 &&
      (seedData.deals || []).some(function (one) { return one.sample !== true; }) &&
      (seedData.alerts || []).length > 0 &&
      (seedData.alerts || []).every(function (one) { return one.sample === true; }) &&
      (seedData.products || []).filter(function (one) { return one.sample === true; }).length === 15 &&
      (seedData.products || []).some(function (one) { return one.sample !== true; }) &&
      seedTasksAll.filter(function (one) { return one.sample === true; }).length === 5 &&
      seedTasksAll.some(function (one) { return one.sample !== true; }),
      JSON.stringify([seedBuyersAll.length, seedTasksAll.length]).slice(0, 140));
    const pgInvStill = await ask(port2, "/api/invoices?deal=DEAL-000005",
      { headers: { cookie: ownerCookie } });
    const pgChqStill = await ask(port2, "/api/invoices?deal=DEAL-000004",
      { headers: { cookie: ownerCookie } });
    ok("the invoice cheque and its settled payment read back after the restart on PostgreSQL",
      pgChqStill.status === 200 &&
      (pgChqStill.body.invoices || []).some(function (one) {
        return one.id === pgChqInvId && one.paid === 120000 &&
          one.status === "partially_paid" &&
          one.cheques.some(function (c) {
            return c.chequeNo === "PG-CHQ-1" && c.status === "cleared" &&
              c.paymentId && c.eventId === "COL-PG-CHQ-1";
          }) &&
          one.cheques.some(function (c) {
            return c.chequeNo === "PG-CHQ-2" && c.status === "bounced" &&
              c.reason === "PG bank returned it";
          });
      }), pgChqStill.text.slice(0, 200));
    const pgLedgerStill = await ask(port2, "/api/collections?deal=DEAL-000007",
      { headers: { cookie: ownerCookie } });
    const pgRateStill = await ask(port2, "/api/rates", { headers: { cookie: ownerCookie } });
    const pgShipStill = await ask(port2, "/api/logistics?deal=DEAL-000005",
      { headers: { cookie: ownerCookie } });
    const pgMeetStill = await ask(port2, "/api/meetings", { headers: { cookie: ownerCookie } });
    const pgMeetTenStill = await ask(port2, "/api/meetings?id=" + encodeURIComponent(pgMeetTenId),
      { headers: { cookie: ownerCookie } });
    const pgMeetDocStill = await ask(port2, "/api/meetings?id=" + encodeURIComponent(pgMeetId),
      { headers: { cookie: ownerCookie } });
    ok("the meeting document and the moved time read back after the restart on PostgreSQL",
      pgMeetDocStill.status === 200 && pgMeetDocStill.body.meeting &&
      pgMeetDocStill.body.meeting.startsAt === pgMeetMoveStart &&
      pgMeetDocStill.body.meeting.docs.length === 1 &&
      pgMeetDocStill.body.meeting.docs[0].id === "MDOC-1" &&
      pgMeetDocStill.body.meeting.docs[0].title === "PG minutes" &&
      pgMeetDocStill.body.meeting.docs[0].kind === "minutes" &&
      pgMeetDocStill.body.meeting.docs[0].text === "The PG parties agreed on 20 t.",
      JSON.stringify([pgMeetDocStill.status, pgMeetDocStill.body &&
        pgMeetDocStill.body.meeting && pgMeetDocStill.body.meeting.docs]).slice(0, 200));
    ok("the ten-person meeting room reads back after the restart with its eleven people on PostgreSQL",
      pgMeetTenStill.status === 200 && pgMeetTenStill.body.meeting &&
      pgMeetTenStill.body.meeting.id === pgMeetTenId &&
      pgMeetTenStill.body.meeting.status === "scheduled" &&
      pgMeetTenStill.body.meeting.participants.length === 11 &&
      pgMeetTenStill.body.meeting.participants.filter(function (one) {
        return one.role === "attendee";
      }).length === 10 &&
      pgMeetTenStill.body.meeting.participants.some(function (one) {
        return one.name === "PG Guest 10";
      }),
      JSON.stringify([pgMeetTenStill.status, pgMeetTenStill.body &&
        pgMeetTenStill.body.meeting && (pgMeetTenStill.body.meeting.participants || []).length
      ]).slice(0, 200));
    /* The owner's opening of the sensitive meeting is on the record after the
       restart: who opened it, when, and the note the owner wrote. */
    const pgSensitiveStill = await ask(port2,
      "/api/meetings?id=" + encodeURIComponent(pgSensitiveId),
      { headers: { cookie: ownerCookie } });
    ok("the owner's opening of a sensitive meeting reads back after the restart",
      pgSensitiveStill.status === 200 && pgSensitiveStill.body.meeting &&
      pgSensitiveStill.body.meeting.id === pgSensitiveId &&
      pgSensitiveStill.body.meeting.sensitive === true &&
      pgSensitiveStill.body.meeting.status === "scheduled" &&
      pgSensitiveStill.body.meeting.awaitingOwner === false &&
      pgSensitiveStill.body.meeting.approval &&
      pgSensitiveStill.body.meeting.approval.note === "the owner read the price on PG" &&
      Number(pgSensitiveStill.body.meeting.approval.at) > 0 &&
      (pgSensitiveStill.body.meeting.participants || []).length === 2,
      JSON.stringify([pgSensitiveStill.status, pgSensitiveStill.body &&
        pgSensitiveStill.body.meeting && pgSensitiveStill.body.meeting.approval]).slice(0, 200));
    const pgTicketStill = await ask(port2, "/api/tickets", { headers: { cookie: ownerCookie } });
    const pgTwinAStill = await ask(port2, "/api/tickets", { headers: { cookie: twinA.cookie } });
    const pgTwinBStill = await ask(port2, "/api/tickets", { headers: { cookie: twinB.cookie } });
    const pgRevokedStill = await ask(port2, "/api/state", { headers: { cookie: c.cookie } });
    ok("the same-name ticket stays with its own account after the restart on PostgreSQL",
      pgTwinAStill.status === 200 &&
      (pgTwinAStill.body.tickets || []).some(function (one) { return one.id === pgTwinId; }) &&
      pgTwinBStill.status === 200 &&
      (pgTwinBStill.body.tickets || []).every(function (one) { return one.id !== pgTwinId; }),
      JSON.stringify([pgTwinAStill.status, pgTwinBStill.status]).slice(0, 120));
    ok("the invoice, ledger, rate, shipment, meeting, ticket and session end survive the restart",
      pgInvStill.status === 200 &&
      (pgInvStill.body.invoices || []).some(function (one) {
        return one.id === pgInvId && one.paid === 200000 && one.balance === 300000;
      }) &&
      pgLedgerStill.status === 200 && pgLedgerStill.body.ledger.events.length === 2 &&
      pgLedgerStill.body.ledger.totals.collected === 300000 &&
      pgRateStill.status === 200 &&
      (pgRateStill.body.rates || []).some(function (one) {
        return one.id === pgRateId && one.expires > 0;
      }) &&
      pgShipStill.status === 200 &&
      (pgShipStill.body.shipments || []).some(function (one) {
        return one.id === pgShipId && one.status === "in_transit" &&
          one.simulatedEvents === 1 && one.recordedEvents === 1;
      }) &&
      pgMeetStill.status === 200 &&
      (pgMeetStill.body.meetings || []).some(function (one) {
        return one.id === pgMeetId && one.participants.length === 3 &&
          one.status === "scheduled";
      }) &&
      pgTicketStill.status === 200 &&
      (pgTicketStill.body.tickets || []).some(function (one) {
        return one.id === pgTicketId && one.status === "closed" &&
          one.closeReason === "PG solved" && one.messages.length === 3;
      }) &&
      pgRevokedStill.status === 401,
      JSON.stringify([pgInvStill.status, pgLedgerStill.status, pgRateStill.status,
        pgShipStill.status, pgMeetStill.status, pgTicketStill.status,
        pgRevokedStill.status]).slice(0, 160));
    const jpegStill = await ask(port2,
      "/api/documents?raw=" + encodeURIComponent(jpegDocId),
      { headers: { cookie: ownerCookie } });
    const jpegMetaStill = await one("select value from meta where key = $1",
      ["irx:doc:" + jpegDocId]);
    ok("the JPEG document without its EXIF segment survives the restart",
      jpegStill.status === 200 &&
      Number(jpegStill.headers.get("content-length")) === jpeg.length - app1.length &&
      Boolean(jpegMetaStill) &&
      String(jpegMetaStill.value).indexOf('"withoutMetadata":true') >= 0,
      jpegStill.status + " " + jpegStill.headers.get("content-length"));
    const r41RequestsStill = await ask(port2, "/api/requests",
      { headers: { cookie: ownerCookie } });
    const r41Rows = (r41RequestsStill.body && r41RequestsStill.body.requests) || [];
    const r41CaseStill = r41Rows.filter(function (one) { return one.id === r41CaseId; })[0] || {};
    const r41HeldStill = r41Rows.filter(function (one) { return one.id === r41HeldCaseId; })[0] || {};
    const r41FreeStill = r41Rows.filter(function (one) {
      return one.id === r41FreeCase.body.id;
    })[0] || {};
    ok("the structured payment of the case and offer and the sanction hold read back after the restart",
      r41RequestsStill.status === 200 &&
      r41CaseStill.payment && r41CaseStill.payment.chequeNo === "CH-PG-1" &&
      String(r41CaseStill.paymentTerms || "").indexOf("CH-PG-1") >= 0 &&
      r41HeldStill.sanctionHold === true &&
      r41HeldStill.sanctionFlag.indexOf(r41PartyId) > 0 &&
      r41FreeStill.sanctionHold === undefined,
      JSON.stringify([r41CaseStill.payment, r41HeldStill.sanctionHold]).slice(0, 180));
    const r41NegStill = await ask(port2, "/api/negotiations?id=" + encodeURIComponent(r41NegId),
      { headers: { cookie: ownerCookie } });
    ok("the released negotiation message survives the restart with its hold cleared",
      r41NegStill.status === 200 && r41NegStill.body.negotiation &&
      r41NegStill.body.negotiation.events[0].held === false &&
      r41NegStill.body.negotiation.events[0].decision === "release",
      r41NegStill.text.slice(0, 160));
    const r41CtrStill = await ask(port2, "/api/contracts?id=" + encodeURIComponent(r41CtrId),
      { headers: { cookie: ownerCookie } });
    ok("the contract, its digest and its released hold survive the restart",
      r41CtrStill.status === 200 && r41CtrStill.body.contract &&
      r41CtrStill.body.contract.held === false &&
      r41CtrStill.body.contract.sha256 === r41CtrSha &&
      r41CtrStill.body.contract.review && r41CtrStill.body.contract.review.decision === "release",
      r41CtrStill.text.slice(0, 160));
    const r41DiscStill = await ask(port2, "/api/disclosure?id=" + encodeURIComponent(r41DiscId),
      { headers: { cookie: ownerCookie } });
    ok("the disclosure survives the restart and still releases only the named fields",
      r41DiscStill.status === 200 && r41DiscStill.body.released &&
      r41DiscStill.body.released.product === "Saffron" &&
      r41DiscStill.body.released.qty === undefined &&
      r41DiscStill.body.disclosure.held === false,
      r41DiscStill.text.slice(0, 160));
    const r41FinStill = await ask(port2, "/api/finance-summary?from=" +
      encodeURIComponent(r41Today) + "&to=" + encodeURIComponent(r41Today),
      { headers: { cookie: ownerCookie } });
    const r41UsdStill = ((r41FinStill.body && r41FinStill.body.currencies) || [])
      .filter(function (one) { return one.currency === "USD"; })[0] || {};
    ok("the periodic finance summary reads the same totals after the restart",
      r41FinStill.status === 200 && r41UsdStill.received === 1200000 &&
      r41UsdStill.outstanding === 250000 && r41UsdStill.invoiced === 500000 &&
      r41UsdStill.net === 1150000 && r41UsdStill.ledgers === 2,
      JSON.stringify(r41UsdStill).slice(0, 180));
    const r41WebpStill = await ask(port2,
      "/api/documents?raw=" + encodeURIComponent(r41WebpId),
      { headers: { cookie: ownerCookie } });
    const r41GifStill = await ask(port2,
      "/api/documents?raw=" + encodeURIComponent(r41GifId),
      { headers: { cookie: ownerCookie } });
    ok("the WebP and the GIF without their metadata survive the restart",
      r41WebpStill.status === 200 &&
      Number(r41WebpStill.headers.get("content-length")) ===
        r41WebpMade.body.document.file.bytes &&
      r41WebpStill.text.indexOf("EXIF") === -1 &&
      r41GifStill.status === 200 &&
      Number(r41GifStill.headers.get("content-length")) ===
        r41GifMade.body.document.file.bytes &&
      r41GifStill.text.indexOf("pg comment") === -1,
      JSON.stringify([r41WebpStill.status, r41GifStill.status]).slice(0, 120));
    const readyPgStill = await ask(port2, "/api/pilot-readiness",
      { headers: { cookie: ownerCookie } });
    ok("the pilot readiness reading is still ready after the restart with its schema and its audit trail in Postgres",
      readyPgStill.status === 200 && readyPgStill.body.ready === true &&
      readyPgStill.body.storage === "postgres" &&
      readyPgStill.body.summary.required.passed === readyPgStill.body.summary.required.total,
      JSON.stringify([readyPgStill.status, readyPgStill.body && readyPgStill.body.ready,
        readyPgStill.body && readyPgStill.body.summary]).slice(0, 160));
    const dupAfterRestart = await ask(port2, "/api/action", { method: "POST",
      headers: headers(b.cookie),
      body: JSON.stringify({ type: "contact-create", name: "PG Dup After Restart",
        email: " PG.Contact@Example.com ", requestId: "pg-contact-dup-after" }) });
    ok("a second contact with the same email is still a conflict after the restart",
      dupAfterRestart.status === 409, "status " + dupAfterRestart.status);
    const provStill = await ask(port2, "/api/providers", { headers: { cookie: ownerCookie } });
    ok("the provider registry survives the restart from Postgres",
      provStill.status === 200 && provStill.text.indexOf(provId) >= 0 &&
      provStill.text.indexOf("pg.provider@example.com") >= 0,
      provStill.text.slice(0, 160));
    const svcsStill = await ask(port2, "/api/services", { headers: { cookie: ownerCookie } });
    ok("the two service requests and their provider id survive the restart",
      svcsStill.status === 200 &&
      (svcsStill.body.requests || []).filter(function (one) {
        return one.providerIds && one.providerIds.indexOf(provId) >= 0;
      }).length === 2, svcsStill.text.slice(0, 160));
    const companyStill = await ask(port2, "/api/company?id=" + encodeURIComponent(party360Id),
      { headers: { cookie: ownerCookie } });
    ok("the 360 view and the duplicate check read the same records after the restart",
      companyStill.status === 200 &&
      (companyStill.body.requests || []).some(function (one) {
        return one.id === bCase360.body.id;
      }) &&
      (await ask(port2, "/api/dedupe", { headers: { cookie: ownerCookie } })).body.groups
        .some(function (one) { return one.ids.indexOf(dedupePartyId) >= 0; }),
      companyStill.text.slice(0, 160));

    /* ---- 9. A real rollback: the audit insert fails and nothing is kept ---- */
    const rollbackFile = await ask(port2, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Walnuts", country: "IR", category: "Nuts",
        description: "PG rollback file", company: "PG Rollback Co",
        contact: "Reza", email: "pg.rollback.file@example.com" }) });
    const q2 = await ask(port2, "/api/intake", { headers: { cookie: ownerCookie } });
    const rollbackRow = ((q2.body && q2.body.items) || []).filter(function (one) {
      return one && one.code === (rollbackFile.body && rollbackFile.body.code);
    })[0] || {};
    const rollbackId = String(rollbackRow.id || "");
    await ask(port2, "/api/action", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ type: "intake-move", id: rollbackId, status: "needs_info",
        requestId: "pg-rollback-move" }) });
    const a2 = await inviteAccount(port2, ownerCookie, "PG Supplier A2",
      "pg.a2@example.com", "supplier", rollbackId);
    ok("the second supplier account is linked to the rollback file",
      Boolean(a2.cookie) && Boolean(rollbackId), a2.invited.text.slice(0, 120));
    await pool.query(
      "create or replace function irx_test_rollback() returns trigger language plpgsql as $$ " +
      "begin raise exception 'stage b rollback test'; end $$");
    await pool.query("drop trigger if exists irx_test_rollback_trg on audit_event");
    await pool.query("create trigger irx_test_rollback_trg before insert on audit_event " +
      "for each row execute function irx_test_rollback()");
    const versionRollback = Number((await ask(port2, "/api/health")).body.version);
    const auditBeforeRollback = Number((await one(
      "select count(*)::int as n from audit_event")).n);
    const rolled = await ask(port2, "/api/supplier-file", { method: "POST",
      headers: headers(a2.cookie),
      body: JSON.stringify({ answer: "This answer must roll back" }) });
    ok("the failed commit is answered as a storage failure, not as saved",
      rolled.status !== 200 && rolled.body && rolled.body.ok === false &&
      rolled.body.storage === true, rolled.text.slice(0, 160));
    const rowAfterRollback = await one(
      "select status, body from suppliers_intake where id = $1", [rollbackId]);
    ok("the rollback leaves the file needs_info with no answer and no audit row",
      rowAfterRollback && rowAfterRollback.status === "needs_info" &&
      rowAfterRollback.body && Array.isArray(rowAfterRollback.body.answers) &&
      rowAfterRollback.body.answers.length === 0 &&
      Number((await one("select count(*)::int as n from audit_event")).n) ===
        auditBeforeRollback, JSON.stringify(rowAfterRollback).slice(0, 160));
    ok("the version in the database is not moved by the failed commit",
      Number((await ask(port2, "/api/health")).body.version) === versionRollback);
    const readRollback = await ask(port2, "/api/supplier-file",
      { headers: { cookie: a2.cookie } });
    ok("the supplier reads its file still needs_info after the rollback",
      readRollback.status === 200 && readRollback.body.file.status === "needs_info" &&
      readRollback.body.file.answers.length === 0);
    await pool.query("drop trigger if exists irx_test_rollback_trg on audit_event");
    await pool.query("drop function if exists irx_test_rollback()");
    const retried = await ask(port2, "/api/supplier-file", { method: "POST",
      headers: headers(a2.cookie),
      body: JSON.stringify({ answer: "The answer is kept after the rollback" }) });
    const rowRetried = await one(
      "select status, body from suppliers_intake where id = $1", [rollbackId]);
    const auditRetried = await one(
      "select actor from audit_event where action = 'supplierFile.answer' " +
      "and record_id = $1 order by id desc", [rollbackId]);
    ok("the same answer is kept after the trigger is dropped, with its audit row",
      retried.status === 200 && retried.body.ok === true &&
      rowRetried && rowRetried.status === "under_review" &&
      rowRetried.body.answers[0].text === "The answer is kept after the rollback" &&
      auditRetried && auditRetried.actor === a2.id, retried.text.slice(0, 160));
    const legacyAfter = await ask(port2, "/api/requests", { headers: { cookie: ownerCookie } });
    const legacyAgain = ((legacyAfter.body && legacyAfter.body.requests) || []).filter(function (one) {
      return one.id === "REQ-LEGACY-PG";
    })[0] || {};
    const legacyDb = await one("select owner_id, note from requests where id = $1",
      ["REQ-LEGACY-PG"]);
    ok("the legacy case keeps its plain note and no owner after the later writes",
      legacyAgain.id === "REQ-LEGACY-PG" &&
      legacyAgain.note === "a legacy note with no marker" &&
      legacyAgain.ownerId === "" && legacyDb && legacyDb.owner_id === null &&
      String(legacyDb.note).indexOf("IRX_REQUEST_V1:") === 0,
      JSON.stringify(legacyAgain).slice(0, 160));

    /* ---- 9c. Capped lists keep every row outside their read window: more
       records than each of the nine caps (messages 80, contacts 500,
       suppliers_intake 500, trash 120, requests/offers 500, auctions 200,
       participants 2000, bids 1000), then a restart and a real write through
       the server. Every row before the write must still be there after it:
       rows outside the window, their cards/reviews and other accounts' rows.
       An update inside the window changes only that row, an allowed message
       delete removes only its own row, and its restore brings it back ---- */
    stageBStep = "P1 cap fixture: prerequisite RFQ and suppliers";
    const capAt = Date.now() + 3600000;
    const capTrashAt = capAt - 3600000 - 130000;
    await pool.query(
      "insert into rfqs (id, product) values ('CAP-RFQ-001', 'Pistachio kernels')" +
      " on conflict (id) do nothing");
    await pool.query(
      "insert into suppliers (id, name) " +
      "select 'CAP-SUP-' || lpad(g::text, 3, '0'), 'Cap Supplier ' || g " +
      "from generate_series(1, 410) g on conflict (id) do nothing");
    stageBStep = "P1 cap fixture: messages and contacts";
    await pool.query(
      "insert into messages (id, dir, at_ms, fa, en, buyer, read) " +
      "select 'CAP-MSG-' || lpad(g::text, 3, '0'), 'in', $1, 'cap', 'cap', '', false " +
      "from generate_series(1, 90) g", [capAt]);
    await pool.query(
      "insert into contacts (id, name, title, channel, at_ms) " +
      "select 'CAP-CNT-' || lpad(g::text, 3, '0'), 'Cap Contact ' || g, '', '', $1 " +
      "from generate_series(1, 510) g", [capAt]);
    await pool.query(
      "insert into meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
      ["irx:contactcard:CAP-CNT-001", JSON.stringify({ note: "older capped contact card" })]);
    stageBStep = "P1 cap fixture: supplier intake and trash";
    await pool.query(
      "insert into suppliers_intake (id, code, product, country, at_ms) " +
      "select 'CAP-INT-' || lpad(g::text, 3, '0'), 'CAP-INT-CODE-' || g, 'Pistachio kernels', 'IR', $1 " +
      "from generate_series(1, 510) g", [capAt]);
    await pool.query(
      "insert into trash (id, kind, at_ms, body) " +
      "select 'CAP-TR-' || lpad(g::text, 3, '0'), 'message', $1::bigint + g::bigint * 1000, '{}' " +
      "from generate_series(1, 130) g", [capTrashAt]);
    await pool.query(
      "insert into requests (id, code, product, status, note, updated_ms) " +
      "select 'CAP-REQ-' || lpad(g::text, 3, '0'), 'CAP-CODE-' || g, 'Pistachio kernels', 'received', 'IRX_REQUEST_V1:{}', $1 " +
      "from generate_series(1, 510) g", [capAt]);
    await pool.query(
      "update requests set owner_id = case id when 'CAP-REQ-501' then $1 else $2 end " +
      "where id in ('CAP-REQ-501', 'CAP-REQ-502')", [b.id, c.id]);
    stageBStep = "P1 cap fixture: offers and auctions";
    await pool.query(
      "insert into offers (id, offer_no, request_id, side, price, currency, qty, status, version, updated_ms) " +
      "select 'CAP-OFF-' || lpad(g::text, 3, '0'), 'CAP-OFF-NO-' || g, 'CAP-REQ-001', 'supplier', 10, 'USD', '1', 'received', 1, $1 " +
      "from generate_series(1, 510) g", [capAt]);
    await pool.query(
      "insert into auctions (id, code, rfq_id, product, qty, currency, opens_at_ms, closes_at_ms, updated_ms) " +
      "select 'CAP-AUC-' || lpad(g::text, 3, '0'), 'CAP-AUC-CODE-' || g, 'CAP-RFQ-001', 'Pistachio kernels', 1, 'USD', 1, 2, $1 " +
      "from generate_series(1, 210) g", [capAt]);
    stageBStep = "P1 cap fixture: participants and bids";
    await pool.query(
      "insert into auction_participants (id, auction_id, supplier_id, status, invited_at_ms, updated_ms) " +
      "select 'CAP-PART-' || lpad(g::text, 4, '0'), " +
      "case when g <= 100 then 'CAP-AUC-011' when g <= 510 then 'CAP-AUC-001' " +
      "when g <= 910 then 'CAP-AUC-002' when g <= 1310 then 'CAP-AUC-003' " +
      "when g <= 1710 then 'CAP-AUC-004' else 'CAP-AUC-005' end, " +
      "'CAP-SUP-' || lpad((case when g <= 100 then g when g <= 510 then g - 100 " +
      "when g <= 910 then g - 510 when g <= 1310 then g - 910 " +
      "when g <= 1710 then g - 1310 else g - 1710 end)::text, 3, '0'), " +
      "'invited', $1, $1 from generate_series(1, 2010) g", [capAt]);
    await pool.query(
      "insert into auction_bids (id, auction_id, supplier_id, participant_id, version, at_ms, price, currency, qty, status, updated_ms) " +
      "select 'CAP-BID-' || lpad(g::text, 4, '0'), 'CAP-AUC-011', " +
      "'CAP-SUP-' || lpad((1 + ((g - 1) % 100))::text, 3, '0'), " +
      "'CAP-PART-' || lpad((1 + ((g - 1) % 100))::text, 4, '0'), " +
      "1 + ((g - 1) / 100), $1, 10, 'USD', 1, 'received', $1 " +
      "from generate_series(1, 1010) g", [capAt]);
    await pool.query(
      "insert into meta (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
      ["irx:msgreview:CAP-MSG-001", JSON.stringify({ held: true, flags: { email: true } })]);
    stageBStep = "P1 cap fixture: review metadata and row counts";
    const capTables = [["messages", "CAP-MSG-"], ["contacts", "CAP-CNT-"],
      ["suppliers_intake", "CAP-INT-"], ["trash", "CAP-TR-"],
      ["requests", "CAP-REQ-"], ["offers", "CAP-OFF-"],
      ["auctions", "CAP-AUC-"], ["auction_participants", "CAP-PART-"],
      ["auction_bids", "CAP-BID-"]];
    const capCounts = async function () {
      const out = {};
      for (const pair of capTables) {
        const row = await one("select count(*)::int as n from " + pair[0] + " where id like $1", [pair[1] + "%"]);
        out[pair[0]] = Number(row && row.n);
      }
      return out;
    };
    const capSnapshot = async function () {
      const out = { counts: {}, ids: {} };
      for (const pair of capTables) {
        const rows = await pool.query("select id from " + pair[0] + " order by id");
        out.ids[pair[0]] = rows.rows.map(function (row) { return String(row.id); });
        out.counts[pair[0]] = out.ids[pair[0]].length;
      }
      return out;
    };
    const capSameRecords = function (before, after) {
      return capTables.every(function (pair) {
        const table = pair[0];
        const beforeIds = before && before.ids && before.ids[table];
        const afterIds = after && after.ids && after.ids[table];
        return Array.isArray(beforeIds) && Array.isArray(afterIds) &&
          before.counts[table] === after.counts[table] &&
          beforeIds.length === before.counts[table] &&
          afterIds.length === after.counts[table] &&
          JSON.stringify(beforeIds) === JSON.stringify(afterIds);
      });
    };
    const capBefore = await capCounts();
    ok("the PostgreSQL fixture holds more rows than every capped window before the write",
      capBefore.messages === 90 && capBefore.contacts === 510 &&
      capBefore.suppliers_intake === 510 && capBefore.trash === 130 &&
      capBefore.requests === 510 && capBefore.offers === 510 &&
      capBefore.auctions === 210 && capBefore.auction_participants === 2010 &&
      capBefore.auction_bids === 1010,
      JSON.stringify(capBefore));
    const capPartRows = await pool.query(
      "select id from auction_participants where id like 'CAP-PART-%' order by id");
    const capBidRows = await pool.query(
      "select id, participant_id from auction_bids where id like 'CAP-BID-%' order by id");
    const capPartIds = capPartRows.rows.map(function (row) { return String(row.id); });
    const capBidIds = capBidRows.rows.map(function (row) { return String(row.id); });
    const capPartIdSet = new Set(capPartIds);
    const capBidIdSet = new Set(capBidIds);
    evidence("the fixture has 2,010 unique participant IDs and 1,010 unique bid IDs with valid participant references",
      capPartIds.length === 2010 && capPartIdSet.size === 2010 &&
      capPartIds[0] === "CAP-PART-0001" && capPartIds[2009] === "CAP-PART-2010" &&
      capBidIds.length === 1010 && capBidIdSet.size === 1010 &&
      capBidIds[0] === "CAP-BID-0001" && capBidIds[1009] === "CAP-BID-1010" &&
      capBidRows.rows.every(function (row) { return capPartIdSet.has(String(row.participant_id)); }),
      JSON.stringify({ participants: capPartIds.length, uniqueParticipants: capPartIdSet.size,
        bids: capBidIds.length, uniqueBids: capBidIdSet.size }));
    stageBStep = "P1 cap fixture: restart and account isolation";
    const capPort = 8138;
    capServer = await startServer(capPort, URL_);
    evidence("a fresh server process restarts against Postgres and reads the capped-list schema",
      capServer.up === true && capServer.health.storage === "postgres" &&
      capServer.health.trade === true,
      JSON.stringify({ up: capServer.up, storage: capServer.health && capServer.health.storage,
        trade: capServer.health && capServer.health.trade }));
    const capOwner = await login(capPort, OWNER.email, OWNER.password);
    ok("the owner signs in on the capped-window server", capOwner.status === 200 &&
      Boolean(capOwner.cookie), "status " + capOwner.status);
    const capRequestsA = await ask(capPort, "/api/requests",
      { headers: { cookie: a.cookie } });
    const capRequestsB = await ask(capPort, "/api/requests",
      { headers: { cookie: b.cookie } });
    const capLoginC = await login(capPort, "pg.c@example.com", PASS);
    const capRequestsC = await ask(capPort, "/api/requests",
      { headers: { cookie: capLoginC.cookie } });
    const capRequestIdsA = ((capRequestsA.body && capRequestsA.body.requests) || [])
      .map(function (one) { return one.id; });
    const capRequestIdsB = ((capRequestsB.body && capRequestsB.body.requests) || [])
      .map(function (one) { return one.id; });
    const capRequestIdsC = ((capRequestsC.body && capRequestsC.body.requests) || [])
      .map(function (one) { return one.id; });
    evidence("account A reads only its own empty request scope, not B's or C's records",
      capRequestsA.status === 200 && capRequestsA.body &&
      Array.isArray(capRequestsA.body.requests) && capRequestsA.body.count === 0 &&
      capRequestIdsA.indexOf("CAP-REQ-501") === -1 &&
      capRequestIdsA.indexOf("CAP-REQ-502") === -1,
      JSON.stringify({ status: capRequestsA.status, count: capRequestIdsA.length,
        accountB: capRequestIdsA.indexOf("CAP-REQ-501") >= 0,
        accountC: capRequestIdsA.indexOf("CAP-REQ-502") >= 0 }));
    evidence("account B reads its capped request and not account C's request",
      capRequestsB.status === 200 && capRequestIdsB.indexOf("CAP-REQ-501") >= 0 &&
      capRequestIdsB.indexOf("CAP-REQ-502") === -1,
      JSON.stringify({ status: capRequestsB.status, count: capRequestIdsB.length,
        own: capRequestIdsB.indexOf("CAP-REQ-501") >= 0,
        other: capRequestIdsB.indexOf("CAP-REQ-502") >= 0 }));
    evidence("account C signs in again after the earlier revocation, reads its capped request and not B's request",
      capLoginC.status === 200 && capLoginC.body && capLoginC.body.role === "sales" &&
      capLoginC.body.account && capLoginC.body.account.id === c.id &&
      capRequestsC.status === 200 && capRequestIdsC.indexOf("CAP-REQ-502") >= 0 &&
      capRequestIdsC.indexOf("CAP-REQ-501") === -1,
      JSON.stringify({ loginStatus: capLoginC.status, sessionAccount:
        capLoginC.body && capLoginC.body.account && capLoginC.body.account.id,
        status: capRequestsC.status, count: capRequestIdsC.length,
        own: capRequestIdsC.indexOf("CAP-REQ-502") >= 0,
        other: capRequestIdsC.indexOf("CAP-REQ-501") >= 0 }));
    stageBStep = "P1 capped write and full-row retention check";
    const capRecordsBefore = await capSnapshot();
    const capWrite = await ask(capPort, "/api/action", { method: "POST",
      headers: headers(capOwner.cookie),
      body: JSON.stringify({ type: "buyer-create", company: "PG Cap Window Buyer",
        requestId: "pg-cap-window-write" }) });
    const capAfter = await capCounts();
    const capRecordsAfter = await capSnapshot();
    const capBuyerId = String((capWrite.body && capWrite.body.id) || "");
    const capBuyerRow = capBuyerId ? await one("select id from buyers where id = $1", [capBuyerId]) : null;
    const capRecordsUnchanged = capSameRecords(capRecordsBefore, capRecordsAfter);
    const capOld = {
      msg: await one("select id from messages where id = $1", ["CAP-MSG-001"]),
      cnt: await one("select id from contacts where id = $1", ["CAP-CNT-001"]),
      int: await one("select id from suppliers_intake where id = $1", ["CAP-INT-001"]),
      tr: await one("select id from trash where id = $1", ["CAP-TR-001"]),
      req: await one("select id from requests where id = $1", ["CAP-REQ-001"]),
      off: await one("select id from offers where id = $1", ["CAP-OFF-001"]),
      auc: await one("select id from auctions where id = $1", ["CAP-AUC-001"]),
      part: await one("select id from auction_participants where id = $1", ["CAP-PART-0001"]),
      bid: await one("select id from auction_bids where id = $1", ["CAP-BID-0001"]),
      review: await one("select value from meta where key = $1", ["irx:msgreview:CAP-MSG-001"]),
      card: await one("select value from meta where key = $1", ["irx:contactcard:CAP-CNT-001"]),
      caseB: await one("select owner_id from requests where id = $1", [caseBId]),
      caseC: await one("select owner_id from requests where id = $1", [caseCId]),
      capCaseB: await one("select owner_id from requests where id = $1", ["CAP-REQ-501"]),
      capCaseC: await one("select owner_id from requests where id = $1", ["CAP-REQ-502"])
    };
    evidence("a real application-path write preserves every capped-table count and record ID, the metadata and both accounts' records",
      capWrite.status === 200 && Boolean(capBuyerRow) && capRecordsUnchanged &&
      JSON.stringify(capAfter) === JSON.stringify(capBefore) &&
      Boolean(capOld.msg) && Boolean(capOld.cnt) && Boolean(capOld.int) &&
      Boolean(capOld.tr) && Boolean(capOld.req) && Boolean(capOld.off) &&
      Boolean(capOld.auc) && Boolean(capOld.part) && Boolean(capOld.bid) &&
      Boolean(capOld.review) && capOld.review.value.indexOf("email") >= 0 &&
      Boolean(capOld.card) && capOld.card.value.indexOf("older capped contact card") >= 0 &&
      capOld.caseB && capOld.caseB.owner_id === b.id &&
      capOld.caseC && capOld.caseC.owner_id === c.id &&
      capOld.capCaseB && capOld.capCaseB.owner_id === b.id &&
      capOld.capCaseC && capOld.capCaseC.owner_id === c.id,
      "status=" + capWrite.status + " buyerPersisted=" + Boolean(capBuyerRow) +
        " allCountsAndIDsUnchanged=" + capRecordsUnchanged +
        " counts=" + JSON.stringify(capRecordsBefore.counts));
    stageBStep = "P1 authorized message deletion and recovery";
    const capDel = await ask(capPort, "/api/action", { method: "POST",
      headers: headers(capOwner.cookie),
      body: JSON.stringify({ type: "message-delete", id: "CAP-MSG-090",
        requestId: "pg-cap-window-delete" }) });
    const capAfterDel = await one("select count(*)::int as n from messages where id like 'CAP-MSG-%'");
    const capDelRow = await one("select id from messages where id = $1", ["CAP-MSG-090"]);
    const capOldStill = await one("select id from messages where id = $1", ["CAP-MSG-001"]);
    const capState = await ask(capPort, "/api/state", { headers: { cookie: capOwner.cookie } });
    const capTruncated = (capState.body && capState.body.data && capState.body.data.truncated) || [];
    const capStateMessages = ((capState.body && capState.body.data &&
      capState.body.data.messages) || []);
    const capNeedTruncated = ["messages", "contacts", "suppliers_intake", "trash", "requests",
      "offers", "auctions", "participants", "bids"];
    evidence("the capped read names every truncated list and shows only its window",
      capState.status === 200 &&
      capNeedTruncated.every(function (name) { return capTruncated.indexOf(name) >= 0; }) &&
      capStateMessages.length > 0 && capStateMessages.length <= 80 &&
      !capStateMessages.some(function (one) { return one && one.id === "CAP-MSG-001"; }),
      JSON.stringify({ truncated: capTruncated, messages: capStateMessages.length }).slice(0, 260));
    const capTrash = (((capState.body && capState.body.data && capState.body.data.trash) || [])
      .filter(function (one) { return one && one.record && one.record.id === "CAP-MSG-090"; })[0]) || {};
    const capBack = await ask(capPort, "/api/action", { method: "POST",
      headers: headers(capOwner.cookie),
      body: JSON.stringify({ type: "message-back", id: String(capTrash.id || ""),
        requestId: "pg-cap-window-back" }) });
    const capBackRow = await one("select id from messages where id = $1", ["CAP-MSG-090"]);
    const capAfterBack = await one("select count(*)::int as n from messages where id like 'CAP-MSG-%'");
    evidence("the authorized message deletion removes only CAP-MSG-090 and preserves the older message",
      capDel.status === 200 && Number(capAfterDel.n) === 89 && !capDelRow &&
      Boolean(capOldStill) && Boolean(capTrash.id),
      JSON.stringify({ status: capDel.status, remaining: Number(capAfterDel.n),
        targetDeleted: !capDelRow, olderMessagePresent: Boolean(capOldStill),
        trashItemPresent: Boolean(capTrash.id) }));
    evidence("the authorized message recovery restores the same ID and the original message count",
      capBack.status === 200 && capBackRow && capBackRow.id === "CAP-MSG-090" &&
      Number(capAfterBack.n) === 90,
      JSON.stringify({ status: capBack.status, restoredId: capBackRow && capBackRow.id,
        remaining: Number(capAfterBack.n) }));
    stageBStep = "P1 contact edit without loss of capped rows";
    const capContactBefore = await capSnapshot();
    const capEdit = await ask(capPort, "/api/action", { method: "POST",
      headers: headers(capOwner.cookie),
      body: JSON.stringify({ type: "contact-edit", id: "CAP-CNT-510",
        name: "CAP Contact Updated", requestId: "pg-cap-window-edit" }) });
    const capEdited = await one("select name from contacts where id = $1", ["CAP-CNT-510"]);
    const capCntAfter = await one("select count(*)::int as n from contacts where id like 'CAP-CNT-%'");
    const capContactAfter = await capSnapshot();
    const capContactRecordsUnchanged = capSameRecords(capContactBefore, capContactAfter);
    evidence("editing CAP-CNT-510 changes its value while preserving every capped-table count and record ID",
      capEdit.status === 200 && capEdited && capEdited.name === "CAP Contact Updated" &&
      Number(capCntAfter.n) === 510 && capContactRecordsUnchanged,
      "status=" + capEdit.status + " edited=" + Boolean(capEdited &&
        capEdited.name === "CAP Contact Updated") + " contactCount=" + Number(capCntAfter.n) +
        " allCountsAndIDsUnchanged=" + capContactRecordsUnchanged);
    await stopServer(capServer);
    capServer = null;

    /* ---- Decision 02: the controlled owner recovery command on this disposable DB ---- */
    await stopServer(server2);
    server2 = null;
    const recoverTool = nodePath.join(__dirname, "owner-recover.js");
    const recoveryFingerprint = require("./migrate.js").fingerprint(URL_);
    const runOwnerTool = function (args, overrides) {
      return new Promise(function (resolve) {
        const tool = spawn(process.execPath, [recoverTool].concat(args), {
          env: Object.assign({}, process.env, {
            IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: URL_,
            OWNER_PASSWORD: OWNER.password, OWNER_PASSWORD_HASH: "",
            OWNER_MFA_SECRET: "", OWNER_EMAIL: OWNER.email,
            OWNER_ALLOW_NO_MFA: "1",
            SESSION_SECRET: process.env.SESSION_SECRET ||
              "irx-test-session-secret-not-real-0123456789abcdef",
            IRX_MFA_KEY: process.env.IRX_MFA_KEY || ""
          }, overrides || {}),
          stdio: ["ignore", "pipe", "pipe"]
        });
        let out = "";
        let err = "";
        tool.stdout.on("data", function (chunk) { out += String(chunk); });
        tool.stderr.on("data", function (chunk) { err += String(chunk); });
        tool.on("close", function (code) { resolve({ code: code, out: out, err: err,
          text: out + err }); });
      });
    };
    const jsonFromTool = function (printed) {
      const at = String(printed || "").indexOf("{");
      if (at < 0) return {};
      try { return JSON.parse(String(printed).slice(at)); } catch (err) { return {}; }
    };
    const recOwnerBeforeRow = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    const recInitBefore = await one(
      "select value from meta where key = $1", ["irx:owner:initialized"]);
    const recVaultBefore = Number((await one(
      "select count(*)::int as n from meta where key in ('irx:mfa:dek','irx:mfa:state')")).n);
    const recAuditBefore = Number((await one(
      "select count(*)::int as n from audit_event where action = $1", ["owner.recover"])).n);
    const preflightTool = await runOwnerTool(["preflight"]);
    const preflightBody = jsonFromTool(preflightTool.out);
    const recOwnerAfterPreflight = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    const recVaultAfterPreflight = Number((await one(
      "select count(*)::int as n from meta where key in ('irx:mfa:dek','irx:mfa:state')")).n);
    ok("owner-recover preflight reports the active USR-OWNER without any secret value",
      preflightTool.code === 0 && preflightBody.ok === true && preflightBody.owner &&
      preflightBody.owner.id === "USR-OWNER" && preflightBody.owner.active === true &&
      preflightBody.owner.role === "owner" && preflightBody.owner.hasPassword === true &&
      preflightBody.sessions && typeof preflightBody.sessions.total === "number" &&
      typeof preflightBody.sessionKeySource === "string" &&
      preflightBody.sessionSecret && preflightBody.sessionSecret.ok === true &&
      preflightBody.vault && preflightBody.vault.keyValid === true &&
      preflightBody.vault.plaintextMfaSecrets === 0 &&
      Array.isArray(preflightBody.blockers) && preflightBody.blockers.length === 0 &&
      preflightTool.text.indexOf(OWNER.password) === -1,
      preflightTool.out.slice(0, 260));
    ok("owner-recover preflight is read-only and leaves the owner record and vault metadata unchanged",
      recOwnerBeforeRow && recOwnerAfterPreflight &&
      recOwnerBeforeRow.value === recOwnerAfterPreflight.value &&
      recVaultAfterPreflight === recVaultBefore && recInitBefore !== null);
    const contradictTool = await runOwnerTool(["preflight"], {
      IRX_ENV: "production", DATABASE_URL: URL_, DATABASE_URL_DEV: URL_
    });
    const contradictBody = jsonFromTool(contradictTool.out);
    ok("owner-recover rejects production with DATABASE_URL_DEV set as contradictory",
      contradictTool.code !== 0 && contradictBody.ok === false &&
      contradictBody.code === "env_contradicted" &&
      Array.isArray(contradictBody.blockers) &&
      contradictBody.blockers.indexOf("env_contradicted") >= 0,
      contradictTool.out.slice(0, 200));
    const invalidEnvTool = await runOwnerTool(["preflight"], { IRX_ENV: "dev" });
    const invalidEnvBody = jsonFromTool(invalidEnvTool.out);
    ok("owner-recover rejects an invalid IRX_ENV instead of choosing a database",
      invalidEnvTool.code !== 0 && invalidEnvBody.ok === false &&
      invalidEnvBody.code === "env_invalid",
      invalidEnvTool.out.slice(0, 180));
    const missingSecretTool = await runOwnerTool(["preflight"], { SESSION_SECRET: "" });
    const missingSecretBody = jsonFromTool(missingSecretTool.out);
    ok("owner-recover preflight blocks when SESSION_SECRET is missing",
      missingSecretTool.code !== 0 && missingSecretBody.ok === false &&
      missingSecretBody.sessionSecret && missingSecretBody.sessionSecret.ok === false &&
      missingSecretBody.sessionSecret.reason === "missing" &&
      missingSecretBody.blockers.indexOf("session_secret_missing") >= 0,
      missingSecretTool.out.slice(0, 220));
    const shortSecretTool = await runOwnerTool(["preflight"], { SESSION_SECRET: "too-short" });
    const shortSecretBody = jsonFromTool(shortSecretTool.out);
    ok("owner-recover preflight blocks when SESSION_SECRET is too short",
      shortSecretTool.code !== 0 && shortSecretBody.ok === false &&
      shortSecretBody.sessionSecret && shortSecretBody.sessionSecret.reason === "too_short" &&
      shortSecretBody.blockers.indexOf("session_secret_invalid") >= 0,
      shortSecretTool.out.slice(0, 220));
    const notIndependentTool = await runOwnerTool(["preflight"], {
      SESSION_SECRET: process.env.IRX_MFA_KEY || ""
    });
    const notIndependentBody = jsonFromTool(notIndependentTool.out);
    ok("owner-recover preflight blocks a SESSION_SECRET that reuses IRX_MFA_KEY",
      notIndependentTool.code !== 0 && notIndependentBody.ok === false &&
      notIndependentBody.sessionSecret &&
      notIndependentBody.sessionSecret.reason === "not_independent" &&
      notIndependentBody.blockers.indexOf("session_secret_invalid") >= 0,
      notIndependentTool.out.slice(0, 220));
    const missingExpectTool = await runOwnerTool(["recover", "--confirm"]);
    const missingExpectBody = jsonFromTool(missingExpectTool.out);
    const wrongExpectTool = await runOwnerTool(["recover", "--confirm",
      "--expect-fingerprint", "0000000000"]);
    const wrongExpectBody = jsonFromTool(wrongExpectTool.out);
    const recOwnerAfterNeg = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    const recVaultAfterNeg = Number((await one(
      "select count(*)::int as n from meta where key in ('irx:mfa:dek','irx:mfa:state')")).n);
    const recAuditAfterNeg = Number((await one(
      "select count(*)::int as n from audit_event where action = $1", ["owner.recover"])).n);
    ok("owner-recover mutations require a matching expected database fingerprint and change nothing when refused",
      missingExpectTool.code !== 0 &&
      missingExpectBody.code === "expected_fingerprint_required" &&
      wrongExpectTool.code !== 0 &&
      wrongExpectBody.code === "target_fingerprint_mismatch" &&
      recOwnerAfterNeg && recOwnerBeforeRow &&
      recOwnerAfterNeg.value === recOwnerBeforeRow.value &&
      recVaultAfterNeg === recVaultBefore &&
      recAuditAfterNeg === recAuditBefore,
      JSON.stringify([missingExpectBody.code, wrongExpectBody.code]).slice(0, 180));
    const productionNoMfaTool = await runOwnerTool(["recover", "--confirm",
      "--expect-fingerprint", recoveryFingerprint], {
      IRX_ENV: "production", DATABASE_URL: URL_, DATABASE_URL_DEV: "",
      OWNER_MFA_SECRET: "", OWNER_ALLOW_NO_MFA: "0",
      IRX_MFA_KEY: process.env.IRX_MFA_KEY || ""
    });
    const productionNoMfaBody = jsonFromTool(productionNoMfaTool.out);
    const recOwnerAfterNoMfa = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    const recAuditAfterNoMfa = Number((await one(
      "select count(*)::int as n from audit_event where action = $1", ["owner.recover"])).n);
    ok("production recovery refuses to recover the owner without a valid MFA secret and leaves no partial change",
      productionNoMfaTool.code !== 0 && productionNoMfaBody.ok === false &&
      productionNoMfaBody.code === "owner_mfa_required" &&
      recOwnerAfterNoMfa && recOwnerBeforeRow &&
      recOwnerAfterNoMfa.value === recOwnerBeforeRow.value &&
      recAuditAfterNoMfa === recAuditBefore,
      productionNoMfaTool.out.slice(0, 220));
    const badVaultTool = await runOwnerTool(["recover", "--confirm",
      "--expect-fingerprint", recoveryFingerprint], {
      IRX_ENV: "production", DATABASE_URL: URL_, DATABASE_URL_DEV: "",
      OWNER_MFA_SECRET: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      IRX_MFA_KEY: "not-a-valid-key"
    });
    const badVaultBody = jsonFromTool(badVaultTool.out);
    const recOwnerAfterBadVault = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    ok("production recovery fails closed when the vault key cannot seal the MFA secret",
      badVaultTool.code !== 0 && badVaultBody.ok === false &&
      badVaultBody.code === "mfa_key_unavailable" &&
      recOwnerAfterBadVault && recOwnerBeforeRow &&
      recOwnerAfterBadVault.value === recOwnerBeforeRow.value,
      badVaultTool.out.slice(0, 220));
    const recoverySecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    const recovered = await runOwnerTool(["recover", "--confirm",
      "--expect-fingerprint", recoveryFingerprint], {
      IRX_ENV: "production", DATABASE_URL: URL_, DATABASE_URL_DEV: "",
      OWNER_MFA_SECRET: recoverySecret,
      IRX_MFA_KEY: process.env.IRX_MFA_KEY || ""
    });
    const recoveredBody = jsonFromTool(recovered.out);
    const recOwnerAfterRecovery = await one(
      "select value from meta where key = $1", ["irx:account:USR-OWNER"]);
    const recOwnerAfterObj = recOwnerAfterRecovery ?
      JSON.parse(recOwnerAfterRecovery.value) : null;
    ok("owner-recover shows the target and plan before mutation and restores the primary owner with a sealed MFA secret",
      recovered.code === 0 && recoveredBody.ok === true && recoveredBody.account &&
      recoveredBody.account.id === "USR-OWNER" && recoveredBody.account.active === true &&
      recoveredBody.account.role === "owner" && recoveredBody.account.mfa === true &&
      !("session" in recoveredBody) &&
      recoveredBody.plan && recoveredBody.plan.target &&
      recoveredBody.plan.target.fingerprint === recoveryFingerprint &&
      recoveredBody.plan.attach && recoveredBody.plan.attach.migrateVault === false &&
      recoveredBody.plan.attach.vaultMigrationNeeded === false &&
      Array.isArray(recoveredBody.audit) && recoveredBody.audit[0].action === "owner.recover" &&
      recoveredBody.auditRecorded === true &&
      recovered.out.indexOf("[irx] target ") >= 0 &&
      recovered.out.indexOf("[irx] plan recover ") >= 0 &&
      recovered.out.indexOf("[irx] target ") < recovered.out.indexOf("{\n") &&
      recOwnerAfterObj && String(recOwnerAfterObj.mfaSecret || "").indexOf("enc:v1:") === 0 &&
      String(recOwnerAfterObj.mfaSecret || "").indexOf(recoverySecret) === -1 &&
      recovered.text.indexOf(OWNER.password) === -1 &&
      recovered.text.indexOf(recoverySecret) === -1,
      JSON.stringify([recovered.code, recoveredBody.ok, recoveredBody.plan &&
        recoveredBody.plan.effect, recoveredBody.audit]).slice(0, 260));
    const recAuditRow = await one(
      "select id, actor, role, action, source, record_table, record_id, result, before, after, note " +
      "from audit_event where action = $1 order by id desc limit 1", ["owner.recover"]);
    const recAuditRowText = recAuditRow ? await one(
      "select row_to_json(a)::text as row from audit_event a where id = $1", [recAuditRow.id]) : null;
    ok("the owner.recover audit row is proven by a direct SELECT and carries no secret or sensitive value",
      recAuditRow && recAuditRow.actor === "operator" && recAuditRow.role === "system" &&
      recAuditRow.source === "recovery" && recAuditRow.record_table === "accounts" &&
      recAuditRow.record_id === "USR-OWNER" && recAuditRow.result === "ok" &&
      recAuditRow.before === null && recAuditRow.after === null &&
      typeof recAuditRow.note === "string" &&
      recAuditRow.note.indexOf("restored by the controlled recovery command") >= 0 &&
      recAuditRowText &&
      recAuditRowText.row.indexOf(OWNER.password) === -1 &&
      recAuditRowText.row.indexOf(recoverySecret) === -1 &&
      recAuditRowText.row.indexOf("enc:v1:") === -1,
      JSON.stringify(recAuditRow).slice(0, 240));
    await pool.query("alter table audit_event rename to audit_event_hold");
    let auditFailed = null;
    try {
      auditFailed = await runOwnerTool(["recover", "--confirm",
        "--expect-fingerprint", recoveryFingerprint]);
    } finally {
      await pool.query("alter table audit_event_hold rename to audit_event");
    }
    const auditFailedBody = jsonFromTool(auditFailed ? auditFailed.out : "");
    ok("owner-recover does not report full success when its audit row cannot be written",
      auditFailed && auditFailed.code !== 0 && auditFailedBody.ok === false &&
      auditFailedBody.code === "audit_not_recorded" &&
      auditFailedBody.auditRecorded === false &&
      auditFailedBody.account && auditFailedBody.account.id === "USR-OWNER" &&
      auditFailedBody.account.active === true,
      auditFailed ? auditFailed.out.slice(0, 240) : "the audit failure probe did not run");

    /* ---- 10. A database without the trade tables refuses before writing ---- */
    await pool.query("drop table if exists outbox, audit_event, auction_bids, " +
      "auction_participants, auctions, offers, request_suppliers, requests cascade");
    const port3 = 8137;
    server3 = await startServer(port3, URL_);
    ok("the server starts on a database without the trade tables",
      server3.up === true && server3.health.storage === "postgres" &&
      server3.health.trade === false, JSON.stringify(server3.health));
    if (!server3.up) return;
    /* The recovery tests above ended every owner session and set the owner's
       second factor; sign the test owner in again for the rest of this run. */
    await pool.query("delete from meta where key = $1", ["irx:totp:owner"]);
    const reloginMfa = require("../server/mfa.js");
    const ownerRelogin = await ask(port3, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: OWNER.email, password: OWNER.password,
        code: reloginMfa.code(recoverySecret, Date.now()) }) });
    ownerCookie = String(ownerRelogin.headers.get("set-cookie") || "").split(";")[0];
    ok("the owner can sign in again after recovery with the sealed MFA code",
      ownerRelogin.status === 200 && Boolean(ownerCookie),
      ownerRelogin.status + " " + ownerRelogin.text.slice(0, 120));
    const fileC = await ask(port3, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Dates", country: "IR", category: "Nuts",
        description: "PG missing table file", company: "PG Missing Co",
        contact: "Ali", email: "pg.missing.file@example.com" }) });
    const q3 = await ask(port3, "/api/intake", { headers: { cookie: ownerCookie } });
    const missingRow = ((q3.body && q3.body.items) || []).filter(function (one) {
      return one && one.code === (fileC.body && fileC.body.code);
    })[0] || {};
    const missingId = String(missingRow.id || "");
    await ask(port3, "/api/action", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ type: "intake-move", id: missingId, status: "needs_info",
        requestId: "pg-missing-move" }) });
    const a3 = await inviteAccount(port3, ownerCookie, "PG Supplier A3",
      "pg.a3@example.com", "supplier", missingId);
    const refused = await ask(port3, "/api/supplier-file", { method: "POST",
      headers: headers(a3.cookie),
      body: JSON.stringify({ answer: "This answer has no audit table" }) });
    ok("a supplier answer without the trade tables is refused before it is written",
      refused.status !== 200 && refused.body && refused.body.ok === false &&
      refused.body.storage === true &&
      String(refused.body.why || refused.body.error || "").indexOf("missing table") >= 0,
      refused.text.slice(0, 180));
    const missingRowAfter = await one(
      "select status, body from suppliers_intake where id = $1", [missingId]);
    ok("the refusal leaves the file needs_info with no answer and no partial write",
      missingRowAfter && missingRowAfter.status === "needs_info" &&
      missingRowAfter.body && Array.isArray(missingRowAfter.body.answers) &&
      missingRowAfter.body.answers.length === 0,
      JSON.stringify(missingRowAfter).slice(0, 160));
    const providersBefore = Number((await one(
      "select count(*)::int as n from meta where key like 'irx:provider:%'")).n);
    const failedProvider = await ask(port3, "/api/providers", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", name: "PG Missing Table Provider",
        country: "IR", kinds: ["customs"],
        licence: { number: "PG-LIC-9", validUntil: "2027-01-01" } }) });
    const providersAfter = Number((await one(
      "select count(*)::int as n from meta where key like 'irx:provider:%'")).n);
    ok("a provider whose audit line cannot be written is refused and its meta row rolls back",
      failedProvider.status !== 200 && providersAfter === providersBefore,
      failedProvider.status + " / " + providersBefore + " to " + providersAfter);
  } catch (err) {
    ok("the Stage B Postgres test completes", false,
      stageBStep + ": " + ((err && err.stack) || err));
  } finally {
    await stopServer(server);
    await stopServer(server2);
    await stopServer(server3);
    await stopServer(raceServer);
    await stopServer(capServer);
    try { await pool.end(); } catch (err) {}
    try { await reset(); } catch (err) {}
  }
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] stage-b-pg FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] stage-b-pg: " + passed + " checks passed on " +
    "PostgreSQL (restart, rollback, ownership, permissions, error paths)");
  process.exit(0);
}).catch(function (err) {
  console.error("[irx] stage-b-pg failed:", (err && err.stack) || err);
  process.exit(1);
});
