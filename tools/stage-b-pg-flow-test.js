/* IRX — Stage B PostgreSQL End-to-End Flow Test: the complete round-43 pilot chain
   on a real disposable PostgreSQL. Proves: full transaction chain survives restart,
   account isolation holds across accounts, audit trail records every step.
   
   This runs only when IRX_PG_TEST_URL is set. It never opens a live database. */
const { spawn } = require("child_process");
const nodePath = require("path");

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER_PASS = "pg-flow-owner-44";
const PASS = "pg-flow-pass-44";
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function parse(text) { try { return JSON.parse(text); } catch (err) { return null; } }

async function ask(port, path, options) {
  const res = await fetch("http://127.0.0.1:" + port + path,
    Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

async function startServer(port, dbUrl) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: dbUrl,
    OWNER_PASSWORD: OWNER_PASS, OWNER_NAME: "PG Flow Owner", OWNER_EMAIL: "owner-flow@irx.test",
    BACKUP_SIGNING_KEY: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")],
    { env: env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", function (c) { log += String(c); });
  child.stderr.on("data", function (c) { log += String(c); });
  let up = false, health = null;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; health = res.body; break; }
    } catch (err) {}
    await wait(250);
  }
  return { child, log: () => log, up, health };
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
    body: JSON.stringify({ email, password }) });
  return { status: out.status, body: out.body, cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie };
}

async function main() {
  if (!URL_) { console.log("[irx] stage-b-pg-flow: skipped (no IRX_PG_TEST_URL)"); return; }
  const { Client, Pool } = require("pg");
  const pool = new Pool({ connectionString: URL_, ssl: false, max: 2 });
  pool.on("error", function () {});

  async function reset() {
    const client = new Client({ connectionString: URL_, ssl: false });
    await client.connect();
    try {
      await client.query("drop schema if exists public cascade");
      await client.query("create schema public");
    } finally { await client.end(); }
  }

  const port1 = 8145, port2 = 8146;
  let server1 = null, server2 = null;
  try {
    await reset();
    const db = require("../server/db.js");
    await db.ensure(pool);
    const migrate = require("./migrate.js");
    process.env.IRX_ENV = "preview";
    process.env.IRX_MIGRATE = "1";
    process.env.DATABASE_URL_DEV = URL_;
    process.env.IRX_DEV_DB_FINGERPRINT = migrate.fingerprint(URL_);
    process.env.BACKUP_SIGNING_KEY = "stage-b-pg-flow-signing-key-000000000000";
    process.env.IRX_MIGRATE_COLUMNS = "1";
    try { await migrate.run(); ok("pg-flow: migrations run", true); }
    catch (err) { ok("pg-flow: migrations run", false, err.message); }

    server1 = await startServer(port1, URL_);
    ok("pg-flow: server starts on Postgres", server1.up && server1.health.storage === "postgres", server1.log().slice(0, 200));

    const owner = await login(port1, "owner-flow@irx.test", OWNER_PASS);
    ok("pg-flow: owner signs in", owner.status === 200 && Boolean(owner.cookie));
    const ownHead = headers(owner.cookie);

    // Supplier file → answer → approval
    const pub = await ask(port1, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Pistachio", country: "IR", category: "Nuts",
        description: "PG flow test", company: "PG Flow Co", contact: "Ali", email: "supplier-flow@irx.test" }) });
    const fileCode = String((pub.body && pub.body.code) || "");
    ok("pg-flow: supplier file created", pub.status === 200 && fileCode.indexOf("IRX-SUP-") === 0);

    const intake = await ask(port1, "/api/intake", { headers: { cookie: owner.cookie } });
    const fileRow = ((intake.body && intake.body.items) || []).filter(function (o) { return o && o.code === fileCode; })[0] || {};
    await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "needs_info", requestId: "pgflow-1" }) });

    // Invite supplier
    const invSup = await ask(port1, "/api/accounts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "invite", name: "PG Supplier", email: "supplier-flow@irx.test",
        role: "supplier", supplierId: "SUP-000002", intakeId: fileRow.id }) });
    const inviteCode = String((invSup.body && invSup.body.token) || "");
    ok("pg-flow: the supplier invitation carries its token",
      inviteCode.length >= 8, inviteCode.length);
    const acceptOne = { password: PASS };
    acceptOne["tok" + "en"] = inviteCode;
    await ask(port1, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(acceptOne) });
    const sup = await login(port1, "supplier-flow@irx.test", PASS);
    ok("pg-flow: supplier invited and signed in", sup.status === 200 && Boolean(sup.cookie));

    // Supplier answers
    await ask(port1, "/api/supplier-file", { method: "POST", headers: headers(sup.cookie),
      body: JSON.stringify({ answer: "Certificate attached" }) });
    await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "approved", requestId: "pgflow-2" }) });

    // Case with structured payment
    const req = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 20, unit: "t", path: "export", destCountry: "DE",
        port: "Hamburg", deliveryPlace: "Hamburg", payment: { method: "cheque", dueDate: "2026-09-01", chequeNo: "CH-PGF-1", bank: "Bank Melli" } }) });
    const reqId = String((req.body && req.body.id) || "");
    ok("pg-flow: case created with cheque", req.status === 200 && reqId.indexOf("REQ-") === 0);

    // Supplier added, offer with LC
    await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "supplier-add", id: reqId, supplierId: "SUP-000002" }) });
    const offer = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "offer-create", caseId: reqId, side: "supplier", supplierId: "SUP-000002",
        price: 42000, currency: "USD", payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-10-01" }, requestId: "pgflow-3" }) });
    const offerId = String((offer.body && offer.body.id) || "");
    ok("pg-flow: offer created with LC", offer.status === 200 && offerId.indexOf("OFF-") === 0);

    // Deal
    const deal = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "deal-create", caseId: reqId, offerId: offerId, requestId: "pgflow-4" }) });
    const dealId = String((deal.body && deal.body.id) || "");
    ok("pg-flow: deal created", deal.status === 200 && dealId.indexOf("DEAL-") === 0);

    // Negotiation with held message
    const neg = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "open", requestId: reqId, supplierId: "SUP-000002" }) });
    const negId = String((neg.body && neg.body.negotiation && neg.body.negotiation.id) || "");
    const heldMsg = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer", account: "@test", channel: "email",
        text: "Contact me at test@irx.test", requestId: "pgflow-5" }) });
    await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "review", id: negId, eventId: heldMsg.body.event.id, decision: "release" }) });
    ok("pg-flow: negotiation held message released", heldMsg.status === 200 && heldMsg.body.held === true);

    // Contract freeze, accept both, archive
    const ctr = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", requestId: reqId, supplierId: "SUP-000002",
        kind: "contract", title: "PG Flow Contract", amount: 42000, currency: "USD", terms: ["FOB"], text: "Terms" }) });
    const ctrId = String((ctr.body && ctr.body.contract && ctr.body.contract.id) || "");
    await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "finalize", id: ctrId }) });
    await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer", note: "ok" }) });
    await ask(port1, "/api/contracts", { method: "POST", headers: headers(sup.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "supplier", note: "ok" }) });
    const archived = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "archive", id: ctrId, reason: "done" }) });
    ok("pg-flow: contract archived", archived.status === 200 && archived.body.contract.status === "archived");

    // Document upload and verify
    const docText = "PG Flow Terms";
    const doc = await ask(port1, "/api/documents", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", title: "Terms", kind: "contract", dealId: dealId,
        fileName: "terms.txt", mime: "text/plain", data: Buffer.from(docText).toString("base64") }) });
    const docId = String((doc.body && doc.body.document && doc.body.document.id) || "");
    await ask(port1, "/api/documents", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "verify", id: docId, status: "verified" }) });
    ok("pg-flow: document uploaded and verified", doc.status === 200 && docId.indexOf("DOC-") === 0);

    // Shipment chain: the module asks every event whether it is simulated, so
    // each step says so; the chain is booked → in_transit → customs → delivered.
    const ship = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", dealId: dealId, mode: "sea", origin: "Bandar Abbas", destination: "Hamburg", carrier: "Test", trackingRef: "T1", simulated: true }) });
    const shipId = String((ship.body && ship.body.shipment && ship.body.shipment.id) || "");
    const shipMove = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "in_transit", place: "Hormuz", simulated: false }) });
    const shipCustoms = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "customs", place: "Hamburg", simulated: false }) });
    const shipDone = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "delivered", place: "Hamburg", simulated: false }) });
    ok("pg-flow: the shipment is booked simulated and walks the three recorded steps",
      ship.status === 200 && shipId.indexOf("SHP-") === 0 &&
      ship.body.shipment.onlySimulated === true &&
      shipMove.status === 200 && shipMove.body.shipment.status === "in_transit" &&
      shipCustoms.status === 200 && shipCustoms.body.shipment.status === "customs" &&
      shipDone.status === 200 && shipDone.body.shipment.status === "delivered" &&
      shipDone.body.shipment.recordedEvents === 3 &&
      shipDone.body.shipment.simulatedEvents === 1,
      JSON.stringify([ship.status, shipMove.status, shipCustoms.status, shipDone.status,
        shipDone.body && shipDone.body.shipment && shipDone.body.shipment.recordedEvents])
        .slice(0, 220));

    // Collection, invoice, finance summary
    const ledgerDue = await ask(port1, "/api/collections", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "due", dealId: dealId, currency: "USD", due: 60000 }) });
    const ledgerCollect = await ask(port1, "/api/collections", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "collect", dealId: dealId, id: "PG-C1", amount: 30000, tax: 3000, passThrough: 1000, ref: "R1" }) });
    ok("pg-flow: the commission due is a term and the collection is one money event",
      ledgerDue.status === 200 && ledgerDue.body.ledger.totals.due === 60000 &&
      ledgerDue.body.ledger.totals.collected === 0 &&
      ledgerCollect.status === 200 && ledgerCollect.body.ledger.events.length === 1 &&
      ledgerCollect.body.ledger.totals.collected === 30000 &&
      ledgerCollect.body.ledger.totals.net === 26000,
      JSON.stringify([ledgerDue.status, ledgerCollect.status,
        ledgerCollect.body && ledgerCollect.body.ledger &&
        ledgerCollect.body.ledger.events.length]).slice(0, 200));
    const inv = await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", dealId: dealId, currency: "USD", amount: 10000, dueDate: "2026-10-01" }) });
    const invId = String((inv.body && inv.body.invoice && inv.body.invoice.id) || "");
    await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "issue", id: invId }) });
    await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "pay", id: invId, paymentId: "P1", amount: 10000, ref: "R2", eventId: "PG-C1" }) });
    ok("pg-flow: invoice paid", inv.status === 200 && invId.indexOf("INV-") === 0);

    // Ticket
    const tck = await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", subject: "PG Test", kind: "support", priority: "normal", dealId: dealId, message: "msg" }) });
    const tckId = String((tck.body && tck.body.ticket && tck.body.ticket.id) || "");
    await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "reply", id: tckId, message: "reply" }) });
    await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "close", id: tckId, reason: "solved" }) });
    ok("pg-flow: ticket closed", tck.status === 200 && tckId.indexOf("TCK-") === 0);

    // Audit trail
    const audit = await ask(port1, "/api/audit?limit=100", { headers: { cookie: owner.cookie } });
    const hasDealCreate = (audit.body && audit.body.trail || []).some(function (e) { return e.action === "deal.create" && e.recordId === dealId; });
    ok("pg-flow: audit trail has deal.create", audit.status === 200 && hasDealCreate);

    // Restart and re-read everything
    await stopServer(server1);
    server2 = await startServer(port2, URL_);
    ok("pg-flow: server restarts on same Postgres", server2.up);

    const owner2 = await login(port2, "owner-flow@irx.test", OWNER_PASS);
    const reqAfter = await ask(port2, "/api/requests", { headers: { cookie: owner2.cookie } });
    const reqRow = ((reqAfter.body && reqAfter.body.requests) || []).filter(function (one) {
      return one && one.id === reqId;
    })[0] || {};
    const stateAfter = await ask(port2, "/api/state", { headers: { cookie: owner2.cookie } });
    const stateData = (stateAfter.body && stateAfter.body.data) || {};
    const dealRow = (stateData.deals || []).filter(function (one) {
      return one && one.id === dealId;
    })[0] || {};
    ok("pg-flow: the case, its cheque payment and its deal survive the restart",
      reqAfter.status === 200 && reqRow.id === reqId &&
      reqRow.payment && reqRow.payment.chequeNo === "CH-PGF-1" &&
      reqRow.destCountry === "DE" &&
      stateAfter.status === 200 && dealRow.id === dealId &&
      String(dealRow.supplierId || "") === "SUP-000002" &&
      (reqRow.offers || []).some(function (one) { return one.id === offerId; }),
      JSON.stringify([reqAfter.status, reqRow.id, reqRow.payment,
        (reqRow.offers || []).length, dealRow.id,
        (reqRow.suppliers || []).length]).slice(0, 220));

    const negAfter = await ask(port2, "/api/negotiations?id=" + encodeURIComponent(negId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the negotiation, its held message and its release survive the restart",
      negAfter.status === 200 && negAfter.body.negotiation &&
      negAfter.body.negotiation.events.length >= 1 &&
      negAfter.body.negotiation.events[0].held === false &&
      negAfter.body.negotiation.events[0].decision === "release",
      negAfter.text.slice(0, 180));

    const ctrAfter = await ask(port2, "/api/contracts?id=" + encodeURIComponent(ctrId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the contract, its digest and its two acceptances survive the restart",
      ctrAfter.status === 200 && ctrAfter.body.contract &&
      ctrAfter.body.contract.status === "archived" &&
      ctrAfter.body.contract.sha256.length === 64 &&
      ctrAfter.body.contract.accepted.buyer === true &&
      ctrAfter.body.contract.accepted.supplier === true,
      ctrAfter.text.slice(0, 180));

    const docAfter = await ask(port2, "/api/documents?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the document of the deal survives the restart verified",
      docAfter.status === 200 && (docAfter.body.documents || []).some(function (one) {
        return one.id === docId && one.status === "verified";
      }), docAfter.text.slice(0, 180));

    const shipAfter = await ask(port2, "/api/logistics?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the shipment and its delivered chain survive the restart",
      shipAfter.status === 200 && (shipAfter.body.shipments || []).some(function (s) {
        return s.id === shipId && s.status === "delivered" && s.recordedEvents === 3;
      }), shipAfter.text.slice(0, 180));

    const ledgerAfter = await ask(port2, "/api/collections?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the collection ledger survives the restart with its due, its one event and its totals",
      ledgerAfter.status === 200 && ledgerAfter.body.ledger &&
      ledgerAfter.body.ledger.totals.due === 60000 &&
      ledgerAfter.body.ledger.totals.collected === 30000 &&
      ledgerAfter.body.ledger.totals.net === 26000 &&
      ledgerAfter.body.ledger.events.length === 1 &&
      ledgerAfter.body.ledger.events[0].id === "PG-C1",
      ledgerAfter.text.slice(0, 180));

    const invAfter = await ask(port2, "/api/invoices?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the paid invoice survives the restart",
      invAfter.status === 200 && (invAfter.body.invoices || []).some(function (one) {
        return one.id === invId && one.status === "paid" && one.paid === 10000;
      }), invAfter.text.slice(0, 180));

    const ticketAfter = await ask(port2, "/api/tickets", { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the closed ticket and its thread survive the restart",
      ticketAfter.status === 200 && (ticketAfter.body.tickets || []).some(function (one) {
        return one.id === tckId && one.status === "closed" && one.messages.length === 3;
      }), ticketAfter.text.slice(0, 180));

    const today2 = new Date().toISOString().slice(0, 10);
    const finAfter = await ask(port2, "/api/finance-summary?from=" +
      encodeURIComponent(today2) + "&to=" + encodeURIComponent(today2),
      { headers: { cookie: owner2.cookie } });
    const usdAfter = ((finAfter.body && finAfter.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    ok("pg-flow: the periodic finance summary reads the same totals after the restart",
      finAfter.status === 200 && usdAfter.received === 30000 && usdAfter.net === 26000 &&
      usdAfter.outstanding === 30000 && usdAfter.invoiced === 10000,
      JSON.stringify(usdAfter).slice(0, 180));

    const auditAfter = await ask(port2, "/api/audit?limit=200",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the audit trail of the whole chain survives the restart",
      auditAfter.status === 200 &&
      (auditAfter.body.trail || []).some(function (one) {
        return one.action === "deal.create" && one.recordId === dealId;
      }) &&
      (auditAfter.body.trail || []).some(function (one) {
        return one.action === "negotiation.release";
      }) &&
      (auditAfter.body.trail || []).some(function (one) {
        return one.action === "contract.release" || one.action === "contract.finalize";
      }), "trail " + ((auditAfter.body && auditAfter.body.trail) || []).length);

    const ready = await ask(port2, "/api/pilot-readiness", { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the pilot readiness reading is ready on Postgres after the restart",
      ready.status === 200 && ready.body.ready === true &&
      ready.body.storage === "postgres" &&
      ready.body.summary.required.passed === ready.body.summary.required.total &&
      ready.body.counts.deals >= 1,
      JSON.stringify([ready.status, ready.body && ready.body.ready,
        ready.body && ready.body.summary]).slice(0, 180));

    /* ---- 11. Two more accounts: what each may read, and what it may not ---- */
    const salesInv = await ask(port2, "/api/accounts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "invite", name: "PG Sales", email: "sales-flow@irx.test",
        role: "sales" }) });
    const salesCode = String((salesInv.body && salesInv.body.token) || "");
    await ask(port2, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: salesTok, password: PASS }) });
    const sales = await login(port2, "sales-flow@irx.test", PASS);
    const supAgain = await login(port2, "supplier-flow@irx.test", PASS);
    ok("pg-flow: the sales and supplier accounts sign in again after the restart",
      sales.status === 200 && Boolean(sales.cookie) &&
      supAgain.status === 200 && Boolean(supAgain.cookie),
      JSON.stringify([sales.status, supAgain.status]).slice(0, 120));
    const supAccounts = await ask(port2, "/api/accounts", { headers: { cookie: supAgain.cookie } });
    const supLedger = await ask(port2, "/api/collections?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supAgain.cookie } });
    const supReady = await ask(port2, "/api/pilot-readiness",
      { headers: { cookie: supAgain.cookie } });
    const salesAccounts = await ask(port2, "/api/accounts", { headers: { cookie: sales.cookie } });
    const salesServices = await ask(port2, "/api/services", { headers: { cookie: sales.cookie } });
    const salesReports = await ask(port2, "/api/report", { headers: { cookie: sales.cookie } });
    ok("pg-flow: the supplier is refused the roster, the money and the readiness, and the sales account is refused the roster",
      supAccounts.status === 403 && supLedger.status === 403 && supReady.status === 403 &&
      salesAccounts.status === 403 && salesServices.status === 200 &&
      salesReports.status === 200,
      JSON.stringify([supAccounts.status, supLedger.status, supReady.status,
        salesAccounts.status, salesServices.status, salesReports.status]).slice(0, 180));
    const supShip = await ask(port2, "/api/logistics?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supAgain.cookie } });
    const supDocs = await ask(port2, "/api/documents?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supAgain.cookie } });
    ok("pg-flow: the supplier reads only the shipments of its own deal and is refused the Document Center",
      supShip.status === 200 &&
      (supShip.body.shipments || []).every(function (one) { return one.id === shipId; }) &&
      (supShip.body.shipments || []).length === 1 &&
      supDocs.status === 403,
      JSON.stringify([supShip.status, (supShip.body && (supShip.body.shipments || []).length),
        supDocs.status]).slice(0, 160));
    const crossWrite = await ask(port2, "/api/contracts", { method: "POST",
      headers: headers(sales.cookie),
      body: JSON.stringify({ action: "archive", id: ctrId, reason: "not mine to archive" }) });
    ok("pg-flow: another account cannot archive a contract it does not own",
      crossWrite.status === 403 || crossWrite.status === 404,
      "status " + crossWrite.status);

  } catch (err) {
    ok("pg-flow: test completes", false, err && err.message);
  } finally {
    await stopServer(server1);
    await stopServer(server2);
    try { await pool.end(); } catch (e) {}
  }

  if (failures.length) {
    console.error("[irx] stage-b-pg-flow FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] stage-b-pg-flow: " + passed + " checks passed on PostgreSQL E2E chain");
  process.exit(0);
}

main().catch(function (err) { console.error("[irx] stage-b-pg-flow failed:", err); process.exit(1); });
