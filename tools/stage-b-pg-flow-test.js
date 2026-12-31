/* IRX — the whole pilot trade on one disposable PostgreSQL.

   What this file proves, and nowhere else: the round-43 chain is not a set of
   pieces any more. One case is opened with a structured cheque, a supplier is
   invited and accepts with its own invitation token, its offer carries a letter
   of credit, the deal is made on that offer, a negotiation message that carries
   an e-mail is held and then released by the owner, the contract is frozen with
   its digest, accepted by both sides and archived with its reason, the document
   is kept, read back raw and verified, the shipment walks booked → in_transit →
   customs → delivered with its simulated and recorded events counted apart, the
   collection ledger keeps its term and its one money event, the invoice is issued
   and paid, the ticket is opened, answered and closed, and the periodic summary
   counts the day.

   Then the process is killed and started again on the same database, and every
   one of those records is read back by a fresh session. After that, two more
   accounts are made and each is refused exactly what is not its own, and the rows
   are counted in the tables themselves so "in PostgreSQL" is a query, not a view.

   It runs only when IRX_PG_TEST_URL is set, only on a local test database whose
   name is not the live string, and it drops and recreates that database's public
   schema. It never opens DATABASE_URL and needs no channel. */
const { spawn } = require("child_process");
const nodePath = require("path");

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
/* Synthetic preview/test opt-in and session signing secret, not real secrets. */
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-test-session-secret-not-real-0123456789abcdef";

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER_PASS = "pg-flow-owner-44";
const PASS = "pg-flow-pass-44";
const OWNER_EMAIL = "owner-flow@irx.test";
const SUP_EMAIL = "supplier-flow@irx.test";
const SALES_EMAIL = "sales-flow@irx.test";
const SIGNING_KEY = "stage-b-pg-flow-signing-key-000000000000";
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 220) + ")" : ""));
}

function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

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

async function startServer(port, dbUrl) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: dbUrl,
    OWNER_PASSWORD: OWNER_PASS, OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_NAME: "PG Flow Owner", OWNER_EMAIL: OWNER_EMAIL,
    BACKUP_SIGNING_KEY: SIGNING_KEY, TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: "",
    IRX_READ_KEY: "", IRX_MIGRATE: "", IRX_MIGRATE_COLUMNS: "", IRX_DEV_DB_FINGERPRINT: ""
  });
  const child = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")],
    { env: env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", function (c) { log += String(c); });
  child.stderr.on("data", function (c) { log += String(c); });
  let up = false;
  let health = null;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; health = res.body; break; }
    } catch (err) { /* the server is still starting */ }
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
  return { status: out.status, body: out.body,
    cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

/* An account made the way the server makes one: the owner invites it, the
   invitation's OWN token is accepted with a password, and the account signs in.
   The token is read from the answer and used at once and is never written down
   here, so a run cannot pass on a token that belongs to another invitation. */
async function inviteAndSignIn(port, ownerCookie, name, email, role, extra, address) {
  const invited = await ask(port, "/api/accounts", { method: "POST",
    headers: headers(ownerCookie),
    body: JSON.stringify(Object.assign({ action: "invite", name: name, email: email,
      role: role }, extra || {})) });
  const token = String((invited.body && invited.body.token) || "");
  if (invited.status !== 200 || !token) {
    return { invited: invited, token: token, accepted: null, signed: null, cookie: "" };
  }
  /* The public form's allowance of one address per hour is already used by the
     earlier steps: an account invited later accepts from its own address. */
  const acceptHead = { "content-type": "application/json" };
  if (address) acceptHead["x-forwarded-for"] = String(address);
  const accepted = await ask(port, "/api/accounts/accept", { method: "POST",
    headers: acceptHead,
    body: JSON.stringify({ token: token, password: PASS }) });
  const signed = await login(port, email, PASS);
  return { invited: invited, token: token, accepted: accepted, signed: signed,
    cookie: signed.cookie };
}

/* The audit line each step of the chain must leave, in the names the modules
   actually write: the offer of the case is made by `offer-create` and leaves
   `offer.create`; `document.verified` is the status itself, and a payment is
   `invoice.payment`, not `invoice.pay`. */
const CHAIN_ACTIONS = ["deal.create", "request.supplierAdd", "offer.create",
  "negotiation.open", "negotiation.post", "negotiation.release",
  "contract.create", "contract.finalize",
  "contract.accept", "contract.agreed", "contract.obligation.done",
  "contract.obligation.waived", "contract.archive",
  "document.create", "document.verified",
  "shipment.create", "shipment.in_transit", "shipment.customs", "shipment.delivered",
  "collection.due", "collection.collection",
  "invoice.create", "invoice.issue", "invoice.payment",
  "ticket.create", "ticket.reply", "ticket.close"];

function missingActions(trail) {
  return CHAIN_ACTIONS.filter(function (action) {
    return !trail.some(function (one) { return one && one.action === action; });
  });
}

async function main() {
  if (!URL_) {
    console.log("[irx] stage-b-pg-flow: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const { Client, Pool } = require("pg");
  const pool = new Pool({ connectionString: URL_, ssl: false, max: 2 });
  pool.on("error", function () {});

  async function reset() {
    const client = new Client({ connectionString: URL_, ssl: false });
    client.on("error", function () {});
    await client.connect();
    try {
      await client.query("drop schema if exists public cascade");
      await client.query("create schema public");
    } finally { await client.end(); }
  }

  const port1 = 8145;
  const port2 = 8146;
  let server1 = null;
  let server2 = null;

  try {
    /* ---- 0. A fresh schema, then migrations 001 to 005 by the real command ---- */
    await reset();
    const db = require("../server/db.js");
    await db.ensure(pool);
    const migrate = require("./migrate.js");
    const saved = {
      IRX_ENV: process.env.IRX_ENV,
      DATABASE_URL_DEV: process.env.DATABASE_URL_DEV,
      IRX_MIGRATE: process.env.IRX_MIGRATE,
      IRX_DEV_DB_FINGERPRINT: process.env.IRX_DEV_DB_FINGERPRINT,
      BACKUP_SIGNING_KEY: process.env.BACKUP_SIGNING_KEY,
      IRX_MIGRATE_COLUMNS: process.env.IRX_MIGRATE_COLUMNS
    };
    process.env.IRX_ENV = "preview";
    process.env.IRX_MIGRATE = "1";
    process.env.DATABASE_URL_DEV = URL_;
    process.env.IRX_DEV_DB_FINGERPRINT = migrate.fingerprint(URL_);
    process.env.BACKUP_SIGNING_KEY = SIGNING_KEY;
    process.env.IRX_MIGRATE_COLUMNS = "1";
    let migrated = "";
    try { await migrate.run(); }
    catch (err) { migrated = String((err && err.message) || err); }
    ok("pg-flow: migrations 001 to 005 run on the disposable database",
      migrated === "", migrated);
    function restore(key, value) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    restore("IRX_ENV", saved.IRX_ENV);
    restore("DATABASE_URL_DEV", saved.DATABASE_URL_DEV);
    restore("IRX_MIGRATE", saved.IRX_MIGRATE);
    restore("IRX_DEV_DB_FINGERPRINT", saved.IRX_DEV_DB_FINGERPRINT);
    restore("BACKUP_SIGNING_KEY", saved.BACKUP_SIGNING_KEY);
    restore("IRX_MIGRATE_COLUMNS", saved.IRX_MIGRATE_COLUMNS);

    /* ---- 1. The real server on the real test database ---- */
    server1 = await startServer(port1, URL_);
    ok("pg-flow: the server starts on the disposable PostgreSQL",
      server1.up === true && server1.health && server1.health.storage === "postgres" &&
      server1.health.trade === true,
      JSON.stringify(server1.health || server1.log().slice(0, 240)).slice(0, 240));
    if (!server1.up) return;

    const owner = await login(port1, OWNER_EMAIL, OWNER_PASS);
    ok("pg-flow: the owner signs in against PostgreSQL",
      owner.status === 200 && Boolean(owner.cookie), owner.status + "");
    if (!owner.cookie) return;
    const ownHead = headers(owner.cookie);

    /* ---- 2. A supplier's public file, its answer and the owner's approval ---- */
    const pub = await ask(port1, "/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Pistachio kernels", country: "IR",
        category: "Nuts", description: "PG flow supplier file",
        company: "PG Flow Co", contact: "Ali Reza", email: SUP_EMAIL,
        levels: ["CIF"] }) });
    const fileCode = String((pub.body && pub.body.code) || "");
    const intake = await ask(port1, "/api/intake", { headers: { cookie: owner.cookie } });
    const fileRow = ((intake.body && intake.body.items) || []).filter(function (one) {
      return one && one.code === fileCode;
    })[0] || {};
    ok("pg-flow: the public supplier file is written and the owner's queue names it",
      pub.status === 200 && fileCode.indexOf("IRX-SUP-") === 0 && Boolean(fileRow.id),
      JSON.stringify([pub.status, fileCode, fileRow.id]).slice(0, 200));
    if (!fileRow.id) return;

    const question = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "needs_info",
        requestId: "pgflow-question" }) });
    const supplier = await inviteAndSignIn(port1, owner.cookie, "PG Flow Supplier",
      SUP_EMAIL, "supplier", { supplierId: "SUP-000002", intakeId: fileRow.id });
    ok("pg-flow: the supplier account is invited for its file, accepts its own token and signs in",
      question.status === 200 &&
      supplier.invited.status === 200 && supplier.token.length >= 8 &&
      supplier.accepted && supplier.accepted.status === 200 &&
      supplier.signed && supplier.signed.status === 200 &&
      supplier.signed.body.role === "supplier" &&
      supplier.signed.body.account.intakeId === fileRow.id &&
      supplier.signed.body.account.supplierId === "SUP-000002",
      JSON.stringify([question.status, supplier.invited.status,
        supplier.accepted && supplier.accepted.status,
        supplier.accepted && supplier.accepted.body && supplier.accepted.body.error,
        supplier.signed && supplier.signed.status,
        supplier.signed && supplier.signed.body && supplier.signed.body.error])
        .slice(0, 240));
    if (!supplier.cookie) return;

    const ownFile = await ask(port1, "/api/supplier-file",
      { headers: { cookie: supplier.cookie } });
    const answered = await ask(port1, "/api/supplier-file", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ answer: "The certificate is attached" }) });
    const fileApproved = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "approved",
        requestId: "pgflow-approve" }) });
    ok("pg-flow: the supplier reads its own file, answers, and the owner approves it",
      ownFile.status === 200 && ownFile.body.file.id === fileRow.id &&
      answered.status === 200 && answered.body.file.status === "under_review" &&
      answered.body.file.answers.length === 1 &&
      fileApproved.status === 200,
      JSON.stringify([ownFile.status, answered.status,
        answered.body && answered.body.file && answered.body.file.status,
        fileApproved.status]).slice(0, 220));

    /* ---- 3. The case with its structured cheque, the supplier and its offer ---- */
    const req = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 20, unit: "t",
        path: "export", destCountry: "DE", port: "Hamburg", incoterm: "CIF",
        deliveryPlace: "Hamburg warehouse", buyerMessage: "PG flow pilot case",
        payment: { method: "cheque", dueDate: "2026-09-01", chequeNo: "CH-PGF-1",
          bank: "Bank Melli" } }) });
    const reqId = String((req.body && req.body.id) || "");
    ok("pg-flow: the case is opened with its destination, its delivery place and its cheque",
      req.status === 200 && reqId.indexOf("REQ-") === 0 &&
      req.body.request.destCountry === "DE" &&
      req.body.request.deliveryPlace === "Hamburg warehouse" &&
      req.body.request.payment && req.body.request.payment.chequeNo === "CH-PGF-1" &&
      String(req.body.request.paymentTerms || "").indexOf("CH-PGF-1") >= 0,
      JSON.stringify([req.status, reqId,
        req.body && req.body.request && req.body.request.payment]).slice(0, 240));
    if (!reqId) return;

    const addSup = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "supplier-add", id: reqId,
        supplierId: "SUP-000002" }) });
    const offer = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "offer-create", caseId: reqId, side: "supplier",
        supplierId: "SUP-000002", price: 42000, currency: "USD",
        incoterm: "CIF", readyDays: 10, transitDays: 18,
        payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-10-01" },
        requestId: "pgflow-offer" }) });
    const offerId = String((offer.body && offer.body.id) || "");
    ok("pg-flow: the supplier joins the case and its offer carries a letter of credit",
      addSup.status === 200 && offer.status === 200 && offerId.indexOf("OFF-") === 0 &&
      offer.body.answer && offer.body.answer.no === offerId,
      JSON.stringify([addSup.status, offer.status, offerId]).slice(0, 200));
    if (!offerId) return;

    const deal = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "deal-create", caseId: reqId, offerId: offerId,
        requestId: "pgflow-deal" }) });
    const dealId = String((deal.body && deal.body.id) || "");
    ok("pg-flow: the deal is made on the case and the offer the owner chose",
      deal.status === 200 && dealId.indexOf("DEAL-") === 0 &&
      deal.body.answer && deal.body.answer.stage === "offer_evaluation",
      JSON.stringify([deal.status, dealId,
        deal.body && deal.body.answer && deal.body.answer.stage]).slice(0, 200));
    if (!dealId) return;

    /* ---- 4. The negotiation: a message with an e-mail is held, then released ---- */
    const neg = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "open", requestId: reqId, supplierId: "SUP-000002" }) });
    const negId = String((neg.body && neg.body.negotiation && neg.body.negotiation.id) || "");
    const plain = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@pgflow_owner", channel: "telegram",
        text: "we can ship within three weeks", requestId: "pgflow-neg-plain" }) });
    const held = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@pgflow_owner", channel: "telegram",
        text: "write to me at " + SUP_EMAIL, requestId: "pgflow-neg-held" }) });
    const heldId = String((held.body && held.body.event && held.body.event.id) || "");
    const released = await ask(port1, "/api/negotiations", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "review", id: negId, eventId: heldId,
        decision: "release" }) });
    ok("pg-flow: the negotiation opens, a plain message is not held and an e-mail message is released once",
      neg.status === 200 && negId.indexOf("NEG-") === 0 &&
      plain.status === 200 && plain.body.held === false &&
      held.status === 200 && held.body.held === true && held.body.flags.email === true &&
      released.status === 200 && released.body.event.held === false &&
      released.body.event.decision === "release",
      JSON.stringify([neg.status, plain.body && plain.body.held,
        held.body && held.body.held, released.status]).slice(0, 240));

    /* ---- 5. The contract: frozen, accepted by both sides, archived ---- */
    const ctr = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", requestId: reqId, supplierId: "SUP-000002",
        dealId: dealId, kind: "contract", title: "PG flow contract", amount: 42000, currency: "USD",
        terms: ["FOB Bandar Abbas", "Letter of credit at sight"],
        text: "Goods: 20 t pistachio kernels, delivered to Hamburg.",
        obligations: ["buyer | Open the letter of credit | 2026-06-01",
          "supplier | Ship the goods | 2026-07-01",
          "buyer | Pay the balance | 2026-08-01"] }) });
    const ctrId = String((ctr.body && ctr.body.contract && ctr.body.contract.id) || "");
    const frozen = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "finalize", id: ctrId }) });
    const digest = String((frozen.body && frozen.body.contract &&
      frozen.body.contract.sha256) || "");
    const acceptBuyer = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer",
        note: "the buyer accepts" }) });
    const acceptSupplier = await ask(port1, "/api/contracts", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "accept", id: ctrId, side: "supplier",
        note: "the supplier accepts" }) });
    const oblDone = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-1",
        act: "done", note: "bank opened the credit" }) });
    const oblSupDone = await ask(port1, "/api/contracts", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-2",
        act: "done", note: "shipped on 20 June" }) });
    const oblWaive = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "obligation", id: ctrId, obligationId: "OBL-3",
        act: "waived", reason: "the balance was settled by offset" }) });
    const archiveNoReason = await ask(port1, "/api/contracts", { method: "POST",
      headers: ownHead, body: JSON.stringify({ action: "archive", id: ctrId }) });
    const archived = await ask(port1, "/api/contracts", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "archive", id: ctrId, reason: "pilot flow done" }) });
    ok("pg-flow: the contract is frozen with its digest, accepted by both sides with signatures, its obligations settled and archived with its reason",
      ctr.status === 200 && ctrId.indexOf("CTR-") === 0 && frozen.status === 200 &&
      digest.length === 64 &&
      acceptBuyer.status === 200 && acceptBuyer.body.agreed === false &&
      acceptSupplier.status === 200 && acceptSupplier.body.agreed === true &&
      acceptSupplier.body.contract.status === "agreed" &&
      acceptBuyer.body.contract.signatures.buyer.sha256 === digest &&
      acceptSupplier.body.contract.signatures.supplier.sha256 === digest &&
      oblDone.status === 200 && oblDone.body.contract.obligations[0].status === "done" &&
      oblSupDone.status === 200 && oblSupDone.body.contract.obligations[1].status === "done" &&
      oblWaive.status === 200 && oblWaive.body.contract.obligations[2].status === "waived" &&
      archiveNoReason.status === 400 &&
      archived.status === 200 && archived.body.contract.status === "archived" &&
      archived.body.contract.sha256 === digest,
      JSON.stringify([ctr.status, frozen.status, acceptBuyer.status,
        acceptSupplier.status, oblDone.status, oblSupDone.status, oblWaive.status,
        archiveNoReason.status, archived.status]).slice(0, 240));

    /* ---- 6. The document: kept, read back raw, verified ---- */
    const docText = "PG flow terms: FOB Bandar Abbas; 20 t pistachio kernels; Hamburg.";
    const doc = await ask(port1, "/api/documents", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", title: "PG flow terms", kind: "contract",
        dealId: dealId, fileName: "terms-pgflow.txt", mime: "text/plain",
        data: Buffer.from(docText, "utf8").toString("base64") }) });
    const docId = String((doc.body && doc.body.document && doc.body.document.id) || "");
    const docRaw = await ask(port1, "/api/documents?raw=" + encodeURIComponent(docId),
      { headers: { cookie: owner.cookie } });
    const docVerified = await ask(port1, "/api/documents", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "verify", id: docId, status: "verified" }) });
    ok("pg-flow: the document is kept, read back raw and verified",
      doc.status === 200 && docId.indexOf("DOC-") === 0 &&
      doc.body.document.status === "pending" &&
      docRaw.status === 200 && docRaw.text.indexOf("FOB Bandar Abbas") >= 0 &&
      docVerified.status === 200 && docVerified.body.document.status === "verified",
      JSON.stringify([doc.status, docRaw.status, docVerified.status]).slice(0, 200));

    /* ---- 7. The shipment: booked simulated, then the three recorded steps ---- */
    const ship = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", dealId: dealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", carrier: "PG Flow Line",
        trackingRef: "PGF-TRK-1", simulated: true }) });
    const shipId = String((ship.body && ship.body.shipment && ship.body.shipment.id) || "");
    const shipNoFlag = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "in_transit",
        place: "Hormuz" }) });
    const shipMove = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "in_transit",
        place: "Hormuz", simulated: false }) });
    const shipCustoms = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "customs",
        place: "Hamburg", simulated: false }) });
    const shipDone = await ask(port1, "/api/logistics", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "event", id: shipId, code: "delivered",
        place: "Hamburg", simulated: false }) });
    ok("pg-flow: the shipment is booked simulated, an event without its flag is refused, and the chain is walked",
      ship.status === 200 && shipId.indexOf("SHP-") === 0 &&
      ship.body.shipment.status === "booked" &&
      ship.body.shipment.onlySimulated === true &&
      shipNoFlag.status === 400 &&
      shipMove.status === 200 && shipMove.body.shipment.status === "in_transit" &&
      shipCustoms.status === 200 && shipCustoms.body.shipment.status === "customs" &&
      shipDone.status === 200 && shipDone.body.shipment.status === "delivered" &&
      shipDone.body.shipment.recordedEvents === 3 &&
      shipDone.body.shipment.simulatedEvents === 1,
      JSON.stringify([ship.status, shipNoFlag.status, shipMove.status,
        shipCustoms.status, shipDone.status,
        shipDone.body && shipDone.body.shipment &&
        shipDone.body.shipment.recordedEvents]).slice(0, 260));

    /* ---- 8. The money: a term, one money event, an invoice, the day's summary ---- */
    const ledgerDue = await ask(port1, "/api/collections", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "due", dealId: dealId, currency: "USD",
        due: 60000 }) });
    const ledgerCollect = await ask(port1, "/api/collections", { method: "POST",
      headers: ownHead,
      body: JSON.stringify({ action: "collect", dealId: dealId, id: "PG-C1",
        amount: 30000, tax: 3000, passThrough: 1000, ref: "PG-RCPT-1" }) });
    const ledgerTwice = await ask(port1, "/api/collections", { method: "POST",
      headers: ownHead,
      body: JSON.stringify({ action: "collect", dealId: dealId, id: "PG-C1",
        amount: 30000, tax: 3000, passThrough: 1000, ref: "PG-RCPT-1" }) });
    ok("pg-flow: the commission due is a term, the collection is one money event and the same id twice is refused",
      ledgerDue.status === 200 && ledgerDue.body.ledger.totals.due === 60000 &&
      ledgerDue.body.ledger.totals.collected === 0 &&
      ledgerCollect.status === 200 && ledgerCollect.body.ledger.events.length === 1 &&
      ledgerCollect.body.ledger.totals.collected === 30000 &&
      ledgerCollect.body.ledger.totals.tax === 3000 &&
      ledgerCollect.body.ledger.totals.passThrough === 1000 &&
      ledgerCollect.body.ledger.totals.net === 26000 &&
      ledgerCollect.body.ledger.totals.outstanding === 30000 &&
      ledgerTwice.status === 409,
      JSON.stringify([ledgerDue.status, ledgerCollect.status, ledgerTwice.status,
        ledgerCollect.body && ledgerCollect.body.ledger &&
        ledgerCollect.body.ledger.totals]).slice(0, 260));

    const invoice = await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", dealId: dealId, currency: "USD",
        amount: 10000, dueDate: "2026-10-01" }) });
    const invoiceId = String((invoice.body && invoice.body.invoice &&
      invoice.body.invoice.id) || "");
    const issued = await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "issue", id: invoiceId }) });
    const paid = await ask(port1, "/api/invoices", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "pay", id: invoiceId, paymentId: "PG-PAY-1",
        amount: 10000, ref: "PG-RCPT-1", eventId: "PG-C1" }) });
    ok("pg-flow: the invoice is drafted, issued and paid from the collection event",
      invoice.status === 200 && invoiceId.indexOf("INV-") === 0 &&
      invoice.body.invoice.status === "draft" &&
      issued.status === 200 && issued.body.invoice.status === "issued" &&
      paid.status === 200 && paid.body.invoice.status === "paid" &&
      paid.body.invoice.paid === 10000 && paid.body.invoice.balance === 0,
      JSON.stringify([invoice.status, issued.status, paid.status]).slice(0, 200));

    const commissionTruth = await ask(port1, "/api/commission?deal=" +
      encodeURIComponent(dealId), { headers: { cookie: owner.cookie } });
    ok("pg-flow: the commission truth of the deal reads the deal and names its source",
      commissionTruth.status === 200 && commissionTruth.body.dealId === dealId &&
      Boolean(commissionTruth.body.source),
      commissionTruth.text.slice(0, 200));

    const today = new Date().toISOString().slice(0, 10);
    const finSum = await ask(port1, "/api/finance-summary?from=" +
      encodeURIComponent(today) + "&to=" + encodeURIComponent(today),
      { headers: { cookie: owner.cookie } });
    const usd = ((finSum.body && finSum.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    ok("pg-flow: the periodic summary counts the day from the real records",
      finSum.status === 200 && finSum.body.days === 1 &&
      usd.received === 30000 && usd.tax === 3000 && usd.passThrough === 1000 &&
      usd.net === 26000 && usd.outstanding === 30000 && usd.invoiced === 10000,
      JSON.stringify([finSum.status, usd]).slice(0, 260));

    /* ---- 9. The ticket: opened, answered, closed ---- */
    const ticket = await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", subject: "PG flow ticket",
        kind: "support", priority: "normal", dealId: dealId,
        message: "Please confirm the pilot documents." }) });
    const ticketId = String((ticket.body && ticket.body.ticket &&
      ticket.body.ticket.id) || "");
    const replied = await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "reply", id: ticketId,
        message: "The documents are in the Document Center." }) });
    const closed = await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "close", id: ticketId,
        reason: "answered and closed" }) });
    ok("pg-flow: the ticket is opened, answered and closed with its reason",
      ticket.status === 200 && ticketId.indexOf("TCK-") === 0 &&
      ticket.body.ticket.status === "open" &&
      replied.status === 200 && replied.body.ticket.status === "answered" &&
      closed.status === 200 && closed.body.ticket.status === "closed" &&
      closed.body.ticket.closeReason === "answered and closed",
      JSON.stringify([ticket.status, replied.status, closed.status]).slice(0, 200));

    /* ---- 10. The audit trail of the whole chain, before the restart ---- */
    const audit = await ask(port1, "/api/audit?limit=400",
      { headers: { cookie: owner.cookie } });
    const trailBefore = (audit.body && audit.body.trail) || [];
    const missingBefore = missingActions(trailBefore);
    ok("pg-flow: the audit trail holds one line for every step of the chain",
      audit.status === 200 && missingBefore.length === 0,
      "missing: " + missingBefore.join(", ") + " (trail " + trailBefore.length + ")");

    const versionBefore = Number((await ask(port1, "/api/health")).body.version);
    ok("pg-flow: the version moved with the writes", Number.isFinite(versionBefore) &&
      versionBefore > 0, versionBefore + "");

    /* ---- 10b. The listing, the saved list and the outbox row: written before
       the restart and read back after it. Nothing leaves the process: the outbox
       row is the owner's own internal test row, never handed to a person. ---- */
    const lstCreate = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "create", product: "PG flow pistachio kernels",
        country: "IR", category: "Nuts", path: "export", moq: "20 t", unit: "t",
        publicAlias: "PG Flow Alias",
        description: "PG flow listing: 25 kg bags, packing list with every lot.",
        conditions: "FOB Bandar Abbas", specs: [["Grade", "Akbari"]],
        levels: ["CIF"] }) });
    const lstId = String((lstCreate.body && lstCreate.body.listing &&
      lstCreate.body.listing.id) || "");
    const lstPublish = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "publish", id: lstId }) });
    const mlCreate = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "list-create", name: "PG flow saved list" }) });
    const mlId = String((mlCreate.body && mlCreate.body.myList &&
      mlCreate.body.myList.id) || "");
    const mlAdd = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "list-add", id: mlId, listingId: lstId }) });
    ok("pg-flow: a listing is created and published and a saved list holds it",
      lstCreate.status === 200 && lstId.indexOf("LST-") === 0 &&
      lstPublish.status === 200 && lstPublish.body.listing.status === "published" &&
      lstPublish.body.listing.publishedAt > 0 &&
      mlCreate.status === 200 && mlId.indexOf("MLST-") === 0 &&
      mlAdd.status === 200 && mlAdd.body.myList.items.length === 1,
      JSON.stringify([lstCreate.status, lstPublish.status, mlCreate.status,
        mlAdd.status]).slice(0, 200));
    /* A deleted listing and a deleted saved list: both are kept as rows, so the
       restart reads them back and a restore brings them back. */
    const goneLst = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "create", product: "PG flow deleted listing",
        country: "IR", path: "domestic" }) });
    const goneLstId = String((goneLst.body && goneLst.body.listing &&
      goneLst.body.listing.id) || "");
    await ask(port1, "/api/listings", { method: "POST", headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "publish", id: goneLstId }) });
    const goneLstDeleted = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "delete", id: goneLstId, reason: "pilot delete" }) });
    const goneMl = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "list-create", name: "PG flow deleted list" }) });
    const goneMlId = String((goneMl.body && goneMl.body.myList &&
      goneMl.body.myList.id) || "");
    await ask(port1, "/api/listings", { method: "POST", headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "list-add", id: goneMlId, listingId: lstId }) });
    const goneMlDeleted = await ask(port1, "/api/listings", { method: "POST",
      headers: headers(supplier.cookie),
      body: JSON.stringify({ action: "list-delete", id: goneMlId }) });
    ok("pg-flow: a listing and a saved list are deleted before the restart and kept as rows",
      goneLst.status === 200 && goneLstDeleted.status === 200 &&
      goneLstDeleted.body.listing.status === "deleted" &&
      goneMlDeleted.status === 200 && goneMlDeleted.body.deleted === goneMlId,
      JSON.stringify([goneLstDeleted.status, goneMlDeleted.status]).slice(0, 160));
    const outboxQueued = await ask(port1, "/api/outbox", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "test" }) });
    const outboxId = String((outboxQueued.body && outboxQueued.body.outbox) || "");
    const outboxBefore = await ask(port1, "/api/outbox",
      { headers: { cookie: owner.cookie } });
    ok("pg-flow: the owner's internal outbox test row is queued in the database before the restart",
      outboxQueued.status === 200 && outboxId.indexOf("OUT-") === 0 &&
      outboxQueued.body.queued === true &&
      outboxBefore.status === 200 && outboxBefore.body.durable === true &&
      outboxBefore.body.storage === "postgres" &&
      (outboxBefore.body.rows || []).some(function (one) {
        return one && one.id === outboxId && one.status === "queued" &&
          one.channel === "internal";
      }),
      JSON.stringify([outboxQueued.status, outboxId,
        outboxBefore.body && outboxBefore.body.durable]).slice(0, 200));

    /* ---- 10b. The two controls of sign-in kept in the database: the window of
       wrong passwords from one address, and the step of an account's own code ---- */
    const mfaRule = require("../server/mfa.js");
    const windowAddress = "203.0.113.77";
    const windowHead = { "content-type": "application/json", "x-irx-csrf": "1",
      "x-forwarded-for": windowAddress };
    const wrongCodes = [];
    for (let i = 0; i < 5; i += 1) {
      const wrongOut = await ask(port1, "/api/auth/login", { method: "POST",
        headers: windowHead, body: JSON.stringify({ password: "pg-flow-wrong-" + i }) });
      wrongCodes.push(wrongOut.status);
    }
    const sixthOut = await ask(port1, "/api/auth/login", { method: "POST",
      headers: windowHead, body: JSON.stringify({ password: OWNER_PASS }) });
    ok("pg-flow: five wrong passwords from one address close the sign-in window there and the sixth waits",
      wrongCodes.every(function (code) { return code === 401; }) && sixthOut.status === 429,
      JSON.stringify(wrongCodes.concat(sixthOut.status)));

    const MFA_EMAIL = "finance-flow@irx.test";
    const MFA_PASS = "pg-flow-mfa-pass-44";
    const mfaInvited = await ask(port1, "/api/accounts", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "invite", name: "PG Flow Finance", email: MFA_EMAIL,
        role: "finance" }) });
    const mfaToken = String((mfaInvited.body && mfaInvited.body.token) || "");
    const mfaFirst = await ask(port1, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: mfaToken, password: MFA_PASS }) });
    const mfaSecret = String((mfaFirst.body && mfaFirst.body.secret) || "");
    const mfaCode = mfaRule.code(mfaSecret, Date.now());
    const mfaDone = await ask(port1, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: mfaToken, password: MFA_PASS, mfaSecret: mfaSecret,
        code: mfaCode }) });
    const mfaSigned = await ask(port1, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: MFA_EMAIL, password: MFA_PASS, code: mfaCode }) });
    const mfaAgain = await ask(port1, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: MFA_EMAIL, password: MFA_PASS, code: mfaCode }) });
    ok("pg-flow: a finance account proves its authenticator, one code is one sign-in, and the same code is refused again",
      mfaInvited.status === 200 && mfaToken.length >= 8 && mfaFirst.status === 428 &&
      mfaSecret.length >= 10 && mfaDone.status === 200 &&
      Boolean(mfaDone.body && mfaDone.body.account) && mfaDone.body.account.mfa === true &&
      mfaSigned.status === 200 && mfaSigned.body && mfaSigned.body.role === "finance" &&
      mfaAgain.status === 401 && mfaAgain.body && mfaAgain.body.mfa === true &&
      String(mfaAgain.body.error || "").indexOf("already used") >= 0,
      JSON.stringify([mfaInvited.status, mfaFirst.status, mfaDone.status, mfaSigned.status,
        mfaAgain.status, mfaAgain.body && mfaAgain.body.error]).slice(0, 240));

    /* ---- 10c. The reverse auction on the trade tables: a sealed bid, a second
       version and the owner's award are written before the restart and read back
       after it (auctions, auction_participants, auction_bids - migration 002) ---- */
    const auctionRfq = await ask(port1, "/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "PG flow reverse auction",
        company: "PG Flow Auction Co", email: "auction.flow@example.com",
        country: "Germany", quantity: "500 kg", unit: "kg", incoterm: "CIF" }) });
    const auctionRfqId = String((auctionRfq.body && auctionRfq.body.id) || "");
    /* ---- round 51: the buyer of the round is the buyer of its request's own
       case, read from the chain — the case the request opened and the RFQ — and
       never the first buyer row of the book. A second public request puts its
       own buyer row in front of the book, so the first request's buyer is no
       longer the first row: a round that took the first buyer row would name
       another company. `requests.buyer_id` is the chain's lasting word on
       PostgreSQL: `rfqs` keeps no buyer column. ---- */
    const auctionRfqTwo = await ask(port1, "/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "saffron", message: "PG flow second buyer",
        company: "PG Flow Second Buyer", email: "auction.second@example.com",
        country: "Netherlands", quantity: "12 kg", unit: "kg", incoterm: "CIF" }) });
    const auctionRfqTwoId = String((auctionRfqTwo.body && auctionRfqTwo.body.id) || "");
    const auctionStateBefore = await ask(port1, "/api/state",
      { headers: { cookie: owner.cookie } });
    const auctionDataBefore = (auctionStateBefore.body && auctionStateBefore.body.data) || {};
    const buyersBefore = auctionDataBefore.buyers || [];
    const auctionBuyer = buyersBefore.filter(function (one) {
      return one && one.company === "PG Flow Auction Co";
    })[0] || {};
    const otherBuyer = buyersBefore.filter(function (one) {
      return one && one.company === "PG Flow Second Buyer";
    })[0] || {};
    const auctionCaseRow = (auctionDataBefore.requests || []).filter(function (one) {
      return one && one.id === "REQ-" + auctionRfqId;
    })[0] || {};
    /* A second public request puts its own buyer in front of the book in this
       process (the change is kept in the copy it was made on): the first
       request's buyer is no longer the first buyer row, so a round that took
       the first buyer row would link another company. */
    const firstBookBuyer = buyersBefore[0] || {};
    ok("pg-flow: the second request's buyer is the first buyer row of the book and the request's case carries its own buyer",
      auctionRfq.status === 200 && auctionRfqTwo.status === 200 &&
      Boolean(auctionRfqTwoId) && Boolean(auctionBuyer.id) &&
      Boolean(otherBuyer.id) && auctionBuyer.id !== otherBuyer.id &&
      firstBookBuyer.id === otherBuyer.id && firstBookBuyer.id !== auctionBuyer.id &&
      auctionCaseRow.id === "REQ-" + auctionRfqId &&
      auctionCaseRow.buyerId === auctionBuyer.id,
      JSON.stringify([auctionRfq.status, auctionRfqTwo.status, auctionBuyer.id,
        otherBuyer.id, firstBookBuyer.id,
        auctionCaseRow.buyerId]).slice(0, 260));

    const auctionMade = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-create", rfqId: auctionRfqId, currency: "USD",
        qty: "500", unit: "kg", minutes: "60" }) });
    const auctionId = String((auctionMade.body && auctionMade.body.id) || "");
    const auctionMadeState = await ask(port1, "/api/state",
      { headers: { cookie: owner.cookie } });
    const auctionMadeRow = ((auctionMadeState.body && auctionMadeState.body.data &&
      auctionMadeState.body.data.auctions) || []).filter(function (one) {
      return one && one.id === auctionId;
    })[0] || {};
    ok("pg-flow: the auction is linked to its own request's buyer, not the newer buyer row in front of the book",
      auctionMade.status === 200 && auctionId.indexOf("AUC-") === 0 &&
      auctionMadeRow.id === auctionId &&
      auctionMadeRow.buyerId === auctionBuyer.id &&
      auctionMadeRow.buyerId !== otherBuyer.id &&
      auctionMadeRow.buyerId !== "owner" &&
      auctionMade.body.answer && auctionMade.body.answer.buyerId === auctionBuyer.id,
      JSON.stringify([auctionMade.status, auctionId, auctionMadeRow.buyerId,
        auctionBuyer.id, otherBuyer.id]).slice(0, 240));
    const auctionLinkPg = await pool.query(
      "select buyer_id from auctions where id = $1", [auctionId]);
    ok("pg-flow: the auction's buyer link is the buyer of its case in the auctions table itself",
      auctionLinkPg.rows.length === 1 &&
      auctionLinkPg.rows[0].buyer_id === auctionBuyer.id,
      JSON.stringify(auctionLinkPg.rows[0] || null).slice(0, 160));
    const auctionInvite = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-invite", auctionId: auctionId,
        supplierId: "SUP-000002" }) });
    const auctionAccept = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-accept", auctionId: auctionId,
        supplierId: "SUP-000002" }) });
    const auctionOpen = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-open", auctionId: auctionId }) });
    const auctionFirst = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: "SUP-000002", price: "1150", currency: "USD",
        requestKey: "PGFLOW-B1" }) });
    const auctionNext = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: "SUP-000002", price: "1130", currency: "USD",
        requestKey: "PGFLOW-B2" }) });
    const auctionAwarded = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-award", auctionId: auctionId,
        bidId: auctionFirst.body && auctionFirst.body.id,
        reason: "best total cost and transit" }) });
    ok("pg-flow: the reverse auction opens, a sealed bid is taken in two versions and the owner awards one with a reason",
      auctionRfq.status === 200 && auctionRfqId.length > 0 &&
      auctionMade.status === 200 && auctionId.indexOf("AUC-") === 0 &&
      auctionInvite.status === 200 && auctionAccept.status === 200 &&
      auctionOpen.status === 200 && auctionOpen.body.answer &&
      auctionOpen.body.answer.status === "running" &&
      auctionFirst.status === 200 && auctionFirst.body.answer &&
      auctionFirst.body.answer.version === 1 &&
      auctionNext.status === 200 && auctionNext.body.answer &&
      auctionNext.body.answer.version === 2 &&
      auctionAwarded.status === 200,
      JSON.stringify([auctionRfq.status, auctionRfqId, auctionMade.status, auctionId,
        auctionInvite.status, auctionAccept.status, auctionOpen.status,
        auctionFirst.status, auctionNext.status, auctionAwarded.status,
        auctionAwarded.body && auctionAwarded.body.error]).slice(0, 280));

    /* ---- 10d. The buyer named is the buyer of the request: a wrong name is
       refused with no case and no auction written, the request's own buyer is
       taken without a name, and a request with no buyer in its chain is
       refused as a validation error with no row left behind. ---- */
    const auctionRfqThree = await ask(port1, "/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "dates", message: "PG flow third buyer",
        company: "PG Flow Third Buyer", email: "auction.third@example.com",
        country: "Türkiye", quantity: "40 kg", unit: "kg", incoterm: "CIF" }) });
    const auctionRfqThreeId = String((auctionRfqThree.body && auctionRfqThree.body.id) || "");
    const stateThree = await ask(port1, "/api/state", { headers: { cookie: owner.cookie } });
    const threeData = (stateThree.body && stateThree.body.data) || {};
    const thirdBuyerRow = (threeData.buyers || []).filter(function (one) {
      return one && one.company === "PG Flow Third Buyer";
    })[0] || {};
    const auctionsBeforeThree = (threeData.auctions || []).length;
    const requestsBeforeThree = (threeData.requests || []).length;
    const wrongAuction = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-create", rfqId: auctionRfqThreeId,
        buyerId: auctionBuyer.id, currency: "USD", qty: "40", minutes: "60" }) });
    const stateWrong = await ask(port1, "/api/state", { headers: { cookie: owner.cookie } });
    const wrongData = (stateWrong.body && stateWrong.body.data) || {};
    const wrongAuctions = (wrongData.auctions || []).filter(function (one) {
      return one && one.rfqId === auctionRfqThreeId;
    });
    /* The case of the third request is the one the public request opened; the
       refused round adds no second case and leaves that case as it was. */
    const wrongCase = (wrongData.requests || []).filter(function (one) {
      return one && one.id === "REQ-" + auctionRfqThreeId;
    });
    const wrongRows = await pool.query(
      "select buyer_id, status from requests where id = $1",
      ["REQ-" + auctionRfqThreeId]);
    ok("pg-flow: an auction naming a buyer that is not the buyer of its request is refused and leaves the case and the book as they were",
      auctionRfqThree.status === 200 && Boolean(auctionRfqThreeId) &&
      Boolean(thirdBuyerRow.id) && thirdBuyerRow.id !== auctionBuyer.id &&
      wrongAuction.status === 400 &&
      String((wrongAuction.body && wrongAuction.body.error) || "")
        .indexOf("buyer of this request") >= 0 &&
      wrongAuctions.length === 0 &&
      (wrongData.auctions || []).length === auctionsBeforeThree &&
      (wrongData.requests || []).length === requestsBeforeThree &&
      wrongCase.length === 1 && wrongCase[0].buyerId === thirdBuyerRow.id &&
      wrongCase[0].status === "received" &&
      wrongRows.rows.length === 1 &&
      wrongRows.rows[0].buyer_id === thirdBuyerRow.id &&
      wrongRows.rows[0].status === "received",
      JSON.stringify([auctionRfqThree.status, wrongAuction.status,
        wrongAuction.body && wrongAuction.body.error, wrongAuctions.length,
        wrongCase.length, wrongRows.rows[0] && wrongRows.rows[0].buyer_id]).slice(0, 280));

    const rightAuction = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-create", rfqId: auctionRfqThreeId,
        currency: "USD", qty: "40", minutes: "60" }) });
    const rightLinkPg = await pool.query(
      "select buyer_id from auctions where id = $1",
      [String((rightAuction.body && rightAuction.body.id) || "")]);
    ok("pg-flow: the auction without a named buyer takes the buyer of its own request and stores it",
      rightAuction.status === 200 && rightLinkPg.rows.length === 1 &&
      rightLinkPg.rows[0].buyer_id === thirdBuyerRow.id &&
      rightLinkPg.rows[0].buyer_id !== "owner",
      JSON.stringify([rightAuction.status, rightAuction.body && rightAuction.body.error,
        rightLinkPg.rows[0] && rightLinkPg.rows[0].buyer_id]).slice(0, 220));

    const seedAuction = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "auction-create", rfqId: "RFQ-000001", currency: "USD",
        qty: "5", minutes: "60" }) });
    const seedRows = await pool.query(
      "select (select count(*)::int from auctions where rfq_id = $1) as a," +
      " (select count(*)::int from requests where id = $2) as c",
      ["RFQ-000001", "REQ-RFQ-000001"]);
    ok("pg-flow: a request with no buyer in its chain is refused as a validation error and leaves no case or auction row",
      seedAuction.status === 400 &&
      String((seedAuction.body && seedAuction.body.error) || "").indexOf("no buyer") >= 0 &&
      seedRows.rows[0].a === 0 && seedRows.rows[0].c === 0,
      JSON.stringify([seedAuction.status, seedAuction.body && seedAuction.body.error,
        seedRows.rows[0]]).slice(0, 240));

    /* A public request is left with no auction until after the restart: its
       RFQ row is read from a table that keeps no buyer column, so a round made
       on it after the restart can only take its buyer from the case
       (`requests.buyer_id`). */
    const auctionRfqLater = await ask(port1, "/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "PG flow later buyer",
        company: "PG Flow Later Buyer", email: "auction.later@example.com",
        country: "Germany", quantity: "25 kg", unit: "kg", incoterm: "CIF" }) });
    const auctionRfqLaterId = String((auctionRfqLater.body && auctionRfqLater.body.id) || "");
    const stateLater = await ask(port1, "/api/state", { headers: { cookie: owner.cookie } });
    const laterData = (stateLater.body && stateLater.body.data) || {};
    const laterBuyer = (laterData.buyers || []).filter(function (one) {
      return one && one.company === "PG Flow Later Buyer";
    })[0] || {};
    const laterCase = (laterData.requests || []).filter(function (one) {
      return one && one.id === "REQ-" + auctionRfqLaterId;
    })[0] || {};
    ok("pg-flow: a request left for after the restart opens its case with its buyer",
      auctionRfqLater.status === 200 && Boolean(auctionRfqLaterId) &&
      Boolean(laterBuyer.id) &&
      laterCase.id === "REQ-" + auctionRfqLaterId &&
      laterCase.buyerId === laterBuyer.id,
      JSON.stringify([auctionRfqLater.status, laterBuyer.id,
        laterCase.buyerId]).slice(0, 200));

    /* ---- 10e. The owner's AI policy is a record of this database: limited to
       offers, it is written in meta before the restart, governs the assistant,
       and is read back and still governs it after the restart. ---- */
    const polBefore = await ask(port1, "/api/policy", { method: "POST", headers: ownHead,
      body: JSON.stringify({ mode: "limited", stages: ["offer"], note: "pg flow policy" }) });
    const polMeta = await pool.query("select value from meta where key = $1", ["irx:policy:ai"]);
    const asstBlockedBefore = await ask(port1, "/api/assistant", { method: "POST", headers: ownHead,
      body: JSON.stringify({ text: "hello", stage: "meeting" }) });
    const asstOfferBefore = await ask(port1, "/api/assistant", { method: "POST", headers: ownHead,
      body: JSON.stringify({ text: "hello", stage: "offer" }) });
    ok("pg-flow: the owner's AI policy is written to the database and limits the assistant to its stages",
      polBefore.status === 200 && polBefore.body.policy.mode === "limited" &&
      polMeta.rows.length === 1 &&
      String(polMeta.rows[0].value).indexOf('"stages":["offer"]') >= 0 &&
      asstBlockedBefore.status === 403 && asstOfferBefore.status === 200,
      JSON.stringify([polBefore.status, polMeta.rows.length, asstBlockedBefore.status,
        asstOfferBefore.status]).slice(0, 220));

    /* ---- 10f. The market registry in this database: the owner adds a market
       with its settings, closes it so a case for it is refused with rule
       market-inactive, and the switch is written in the audit table. ---- */
    const pgMktAdd = await ask(port1, "/api/markets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "add", country: "ZZ", path: "export",
        currency: "EUR", language: "en", appearance: "dark",
        name: "PG flow market", note: "pg flow market" }) });
    const pgMktMeta = await pool.query("select value from meta where key = $1",
      ["irx:market:MKT-ZZ-export"]);
    const pgMktOpenCase = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZZ" }) });
    const pgMktOff = await ask(port1, "/api/markets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "toggle", id: "MKT-ZZ-export" }) });
    const pgMktClosedCase = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZZ" }) });
    const pgMktAudit = await pool.query(
      "select action, actor, source, record_id from audit_event where record_id = $1 order by id",
      ["MKT-ZZ-export"]);
    ok("pg-flow: a market with its settings is written to the database, closing it refuses a case with rule market-inactive and the switch is audited",
      pgMktAdd.status === 200 && pgMktAdd.body.market.id === "MKT-ZZ-export" &&
      pgMktAdd.body.market.currency === "EUR" &&
      pgMktAdd.body.market.language === "en" &&
      pgMktAdd.body.market.appearance === "dark" &&
      pgMktMeta.rows.length === 1 &&
      String(pgMktMeta.rows[0].value).indexOf('"appearance":"dark"') >= 0 &&
      pgMktOpenCase.status === 200 && pgMktOff.status === 200 &&
      pgMktOff.body.market.active === false &&
      pgMktClosedCase.status === 400 &&
      String(pgMktClosedCase.body.error || "").indexOf("market-inactive") > 0 &&
      pgMktAudit.rows.some(function (one) { return one.action === "market.create"; }) &&
      pgMktAudit.rows.some(function (one) { return one.action === "market.edit"; }),
      JSON.stringify([pgMktAdd.status, pgMktClosedCase.status,
        pgMktAudit.rows]).slice(0, 220));

    /* ---- 10g. The country restrictions in this database: the owner restricts
       a country with its reason and paths; a case for it is refused with 403
       and rule country-restricted; the refusal is in the audit table. ---- */
    const pgRstAdd = await ask(port1, "/api/restrictions", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "add", country: "ZY", reason: "pg flow restriction",
        paths: ["export"] }) });
    const pgRstMeta = await pool.query("select value from meta where key = $1",
      ["irx:restriction:RST-ZY"]);
    const pgRstCase = await ask(port1, "/api/requests", { method: "POST", headers: ownHead,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZY" }) });
    const pgRstAudit = await pool.query(
      "select action from audit_event where record_id = $1 order by id", ["RST-ZY"]);
    const pgRstBlock = await pool.query(
      "select action from audit_event where action = $1 and source = $2",
      ["restriction.block", "restriction"]);
    ok("pg-flow: a country restriction is written to the database, a case for it is refused with rule country-restricted and the refusal is audited",
      pgRstAdd.status === 200 && pgRstAdd.body.restriction.id === "RST-ZY" &&
      pgRstMeta.rows.length === 1 &&
      String(pgRstMeta.rows[0].value).indexOf("pg flow restriction") >= 0 &&
      pgRstCase.status === 403 && pgRstCase.body.rule === "country-restricted" &&
      pgRstAudit.rows.some(function (one) { return one.action === "restriction.add"; }) &&
      pgRstBlock.rows.length >= 1,
      JSON.stringify([pgRstAdd.status, pgRstCase.status, pgRstAudit.rows.length,
        pgRstBlock.rows.length]).slice(0, 220));

    /* ---- 10h. The one party registry and the one taxonomy in this database:
       a provider is a party row with its kind, its alias and the four keys,
       and the party and listing filters find it before the restart. ---- */
    const pgTaxAdd = await ask(port1, "/api/parties", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", kind: "provider",
        company: "PG Flow Lines Co", country: "de", category: "Logistics",
        activity: "Freight", publicAlias: "PG Alias Lines" }) });
    const pgTaxId = String((pgTaxAdd.body && pgTaxAdd.body.party &&
      pgTaxAdd.body.party.id) || "");
    const pgTaxProduct = await ask(port1, "/api/parties", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "product", id: pgTaxId,
        product: "Customs clearance" }) });
    const pgTaxMeta = await pool.query("select value from meta where key = $1",
      ["irx:party:" + pgTaxId]);
    const pgTaxParty = await ask(port1, "/api/parties?kind=provider&country=de" +
      "&activity=freight&product=" + encodeURIComponent("Customs clearance"),
      { headers: { cookie: owner.cookie } });
    const pgTaxListing = await ask(port1, "/api/listings?country=IR&category=Nuts&product=" +
      encodeURIComponent("PG flow pistachio kernels"),
      { headers: { cookie: owner.cookie } });
    ok("pg-flow: a provider party is a party row in the database with its alias and the one taxonomy, and the party and listing filters find it",
      pgTaxAdd.status === 200 && pgTaxId.indexOf("PRV-") === 0 &&
      pgTaxAdd.body.party.publicAlias === "PG Alias Lines" &&
      pgTaxAdd.body.party.taxonomy.country === "DE" &&
      pgTaxAdd.body.party.taxonomy.activity === "freight" &&
      pgTaxProduct.status === 200 && pgTaxMeta.rows.length === 1 &&
      String(pgTaxMeta.rows[0].value).indexOf("PG Alias Lines") >= 0 &&
      pgTaxParty.status === 200 && pgTaxParty.body.parties.length === 1 &&
      pgTaxParty.body.parties[0].id === pgTaxId &&
      pgTaxListing.status === 200 && pgTaxListing.body.count >= 1 &&
      pgTaxListing.body.listings.some(function (one) {
        return one.id === lstId && one.publicAlias === "PG Flow Alias" &&
          one.taxonomy.product === "pg flow pistachio kernels";
      }),
      JSON.stringify([pgTaxAdd.status, pgTaxParty.status,
        (pgTaxParty.body.parties || []).length,
        pgTaxListing.body && pgTaxListing.body.count]).slice(0, 240));

    /* ---- 10i. The provider category with its fields in this database: an air
       forwarder with its modes, the registry filter by the mode, and the
       public profile without a contact. ---- */
    const pgCat = await ask(port1, "/api/providers", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", name: "PG Flow Air Forwarder",
        country: "AE", kinds: ["forwarder"],
        licence: { number: "PG-LIC-R75", validUntil: "2027-01-01" },
        details: { modes: ["air", "road"], network: "Gulf and Europe" },
        contact: { name: "PG Contact", email: "pg.forwarder@example.com",
          phone: "+971500000001" } }) });
    const pgCatId = String((pgCat.body && pgCat.body.provider &&
      pgCat.body.provider.id) || "");
    const pgCatMeta = await pool.query("select value from meta where key = $1",
      ["irx:provider:" + pgCatId]);
    const pgCatList = await ask(port1, "/api/providers?kind=forwarder&country=AE&mode=air",
      { headers: { cookie: owner.cookie } });
    ok("pg-flow: a provider category with its fields is a provider row in the database and its register filters by the mode",
      pgCat.status === 200 && pgCatId.indexOf("PRV-") === 0 &&
      pgCat.body.provider.details.modes.join(",") === "air,road" &&
      pgCat.body.provider.details.network === "Gulf and Europe" &&
      pgCatMeta.rows.length === 1 &&
      String(pgCatMeta.rows[0].value).indexOf("PG Flow Air Forwarder") >= 0 &&
      pgCatList.status === 200 && pgCatList.body.providers.length === 1 &&
      pgCatList.body.providers[0].id === pgCatId &&
      pgCatList.body.filters.mode === "air",
      JSON.stringify([pgCat.status, pgCatList.status,
        (pgCatList.body.providers || []).length]).slice(0, 240));

    /* ---- 10j. The out-of-catalogue request linked to its party, and the service
       request referred from the deal in this database ---- */
    const pgR77Party = await ask(port1, "/api/parties", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "PG Flow Catalogue Co", country: "DE" }) });
    const pgR77PartyId = String((pgR77Party.body && pgR77Party.body.party &&
      pgR77Party.body.party.id) || "");
    const pgR77Rfq = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "rfq-create", product: "Lithium cells", qty: 500,
        company: "PG Flow Lithium Buyer", country: "Germany",
        email: "pgflow.lithium@example.com", path: "export",
        requestId: "pgflow-rfq-outside" }) });
    const pgR77RfqId = String((pgR77Rfq.body && pgR77Rfq.body.answer &&
      pgR77Rfq.body.answer.id) || "");
    const pgR77Link = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "rfq-catalog-link", id: pgR77RfqId,
        catalogRef: pgR77PartyId }) });
    const pgR77Meta = await pool.query("select value from meta where key = $1",
      ["irx:rfqcatalog:" + pgR77RfqId]);
    const pgR77Audit = await pool.query(
      "select action from audit_event where record_id = $1 order by id", [pgR77RfqId]);
    ok("pg-flow: an out-of-catalogue request is linked to its party in the database, with its alert and its audit line",
      pgR77Party.status === 200 && pgR77PartyId.indexOf("BUY-") === 0 &&
      pgR77Rfq.status === 200 && pgR77RfqId.indexOf("RFQ-") === 0 &&
      pgR77Link.status === 200 && pgR77Link.body.answer.catalogRef === pgR77PartyId &&
      pgR77Link.body.answer.status === "linked" &&
      pgR77Link.body.answer.catalogType === "party" &&
      pgR77Meta.rows.length === 1 &&
      String(pgR77Meta.rows[0].value).indexOf(pgR77PartyId) >= 0 &&
      pgR77Audit.rows.some(function (one) { return one.action === "rfq.catalogLink"; }) &&
      pgR77Audit.rows.some(function (one) { return one.action === "rfq.create"; }),
      JSON.stringify([pgR77Party.status, pgR77Rfq.status, pgR77Link.status,
        pgR77Meta.rows.length]).slice(0, 240));

    /* The account accepts its invitation from its own address: the public form's
       allowance of one address per hour is already used by the earlier steps. */
    const pgDeskHead = { "content-type": "application/json", "x-irx-csrf": "1",
      "x-forwarded-for": "198.51.100.77" };
    const pgDeskInvited = await ask(port1, "/api/accounts", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "invite", name: "PG Flow Deal Desk",
        email: "pgflow.desk@irx.test", role: "sales" }) });
    const pgDeskToken = String((pgDeskInvited.body && pgDeskInvited.body.token) || "");
    const pgDeskAccepted = await ask(port1, "/api/accounts/accept", { method: "POST",
      headers: pgDeskHead,
      body: JSON.stringify({ token: pgDeskToken, password: PASS }) });
    const pgDeskSigned = await ask(port1, "/api/auth/login", { method: "POST",
      headers: pgDeskHead,
      body: JSON.stringify({ email: "pgflow.desk@irx.test", password: PASS }) });
    const pgDeskCookie = String(pgDeskSigned.headers.get("set-cookie") || "").split(";")[0];
    const pgDesk = { cookie: pgDeskCookie };
    const pgDeskCase = await ask(port1, "/api/requests", { method: "POST",
      headers: headers(pgDesk.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 3, unit: "t",
        path: "export", destCountry: "DE", currency: "USD" }) });
    const pgDeskCaseId = String((pgDeskCase.body && pgDeskCase.body.id) || "");
    const pgDeskOffer = await ask(port1, "/api/action", { method: "POST",
      headers: headers(pgDesk.cookie),
      body: JSON.stringify({ type: "offer-create", caseId: pgDeskCaseId, side: "buyer",
        price: "800", currency: "USD", incoterm: "CIF", readyDays: 4, transitDays: 12,
        requestId: "pgflow-desk-offer" }) });
    const pgDeskOfferId = String((pgDeskOffer.body && pgDeskOffer.body.id) || "");
    const pgDeskDeal = await ask(port1, "/api/action", { method: "POST",
      headers: headers(pgDesk.cookie),
      body: JSON.stringify({ type: "deal-create", caseId: pgDeskCaseId,
        offerId: pgDeskOfferId, requestId: "pgflow-desk-deal" }) });
    const pgDeskDealId = String((pgDeskDeal.body && pgDeskDeal.body.id) || "");
    const pgDeskSvc = await ask(port1, "/api/services", { method: "POST",
      headers: headers(pgDesk.cookie),
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "PG Flow deal desk freight", destination: "Hamburg", currency: "USD",
        dealId: pgDeskDealId }) });
    const pgDeskSvcId = String((pgDeskSvc.body && pgDeskSvc.body.request &&
      pgDeskSvc.body.request.id) || "");
    const pgDeskSvcMeta = await pool.query("select value from meta where key = $1",
      ["irx:svc:" + pgDeskSvcId]);
    const pgDeskSvcAudit = await pool.query(
      "select action from audit_event where record_id = $1", [pgDeskSvcId]);
    ok("pg-flow: a service request referred from a deal is written with its deal and its case, its row and its audit line in the database",
      Boolean(pgDesk.cookie) && pgDeskCase.status === 200 &&
      pgDeskCaseId.indexOf("REQ-") === 0 && pgDeskOffer.status === 200 &&
      pgDeskOfferId.indexOf("OFF-") === 0 && pgDeskDeal.status === 200 &&
      pgDeskDealId.indexOf("DEAL-") === 0 && pgDeskSvc.status === 200 &&
      pgDeskSvcId.indexOf("SRV-") === 0 &&
      pgDeskSvc.body.request.dealId === pgDeskDealId &&
      pgDeskSvc.body.request.requestId === pgDeskCaseId &&
      pgDeskSvcMeta.rows.length === 1 &&
      String(pgDeskSvcMeta.rows[0].value).indexOf(pgDeskDealId) >= 0 &&
      pgDeskSvcAudit.rows.some(function (one) { return one.action === "service.create"; }),
      JSON.stringify([pgDeskCase.status, pgDeskOffer.status, pgDeskDeal.status,
        pgDeskSvc.status, pgDeskSvcId, pgDeskInvited.status, pgDeskAccepted.status,
        pgDeskSigned.status,
        pgDeskSvc.body && pgDeskSvc.body.error]).slice(0, 240));

    /* ---- 10k. The one inbox and the allowed channels in this database: the
       ticket, the message on email and the notification on instagram are
       written with their channel before the restart ---- */
    const pgR78BadMsg = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "message-create", fa: "کانال نامعتبر",
        en: "bad channel", to: "pgflow-desk", channel: "fax",
        requestId: "pgflow-r78-badmsg" }) });
    const pgR78BadAlert = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "alert-create", fa: "کانال نامعتبر",
        en: "bad channel", channel: "pigeon", requestId: "pgflow-r78-badalert" }) });
    const pgR78BadSend = await ask(port1, "/api/message", { method: "POST", headers: ownHead,
      body: JSON.stringify({ fa: "کانال نامعتبر", en: "bad channel", chat: "pgflow-78",
        channel: "fax", requestId: "pgflow-r78-badsend" }) });
    ok("pg-flow: a message or a notification on a channel outside the allowed list is refused with 400",
      pgR78BadMsg.status === 400 && pgR78BadAlert.status === 400 &&
      pgR78BadSend.status === 400,
      JSON.stringify([pgR78BadMsg.status, pgR78BadAlert.status,
        pgR78BadSend.status]).slice(0, 200));
    const pgR78Msg = await ask(port1, "/api/message", { method: "POST", headers: ownHead,
      body: JSON.stringify({ fa: "پیام صندوق پایگاه", en: "PG Flow inbox message",
        buyer: "PG Flow", chat: "pgflow-inbox", channel: "email",
        requestId: "pgflow-r78-msg" }) });
    const pgR78MsgId = String((pgR78Msg.body && pgR78Msg.body.id) || "");
    const pgR78Alert = await ask(port1, "/api/action", { method: "POST", headers: ownHead,
      body: JSON.stringify({ type: "alert-create", fa: "اعلان صندوق پایگاه",
        en: "PG Flow inbox notification", channel: "instagram",
        requestId: "pgflow-r78-alert" }) });
    const pgR78AlertId = String((pgR78Alert.body && pgR78Alert.body.id) || "");
    const pgR78Ticket = await ask(port1, "/api/tickets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", subject: "PG Flow inbox ticket",
        message: "The inbox reads this ticket after the restart" }) });
    const pgR78TicketId = String((pgR78Ticket.body && pgR78Ticket.body.ticket &&
      pgR78Ticket.body.ticket.id) || "");
    const pgR78TicketMeta = await pool.query("select value from meta where key = $1",
      ["irx:ticket:" + pgR78TicketId]);
    const pgR78AlertMeta = await pool.query("select value from meta where key = $1",
      ["irx:alertmeta:" + pgR78AlertId]);
    const pgR78MsgMeta = await pool.query("select value from meta where key = $1",
      ["irx:msgreview:" + pgR78MsgId]);
    ok("pg-flow: the ticket, the message on email and the notification on instagram are written to the database with their channels",
      pgR78Msg.status === 200 && pgR78MsgId.indexOf("MSG-") === 0 &&
      pgR78Alert.status === 200 && pgR78AlertId.indexOf("AL-") === 0 &&
      pgR78Ticket.status === 200 && pgR78TicketId.indexOf("TCK-") === 0 &&
      pgR78TicketMeta.rows.length === 1 &&
      pgR78AlertMeta.rows.length === 1 &&
      String(pgR78AlertMeta.rows[0].value).indexOf("instagram") >= 0 &&
      pgR78MsgMeta.rows.length === 1 &&
      String(pgR78MsgMeta.rows[0].value).indexOf("email") >= 0,
      JSON.stringify([pgR78Msg.status, pgR78Alert.status, pgR78Ticket.status,
        pgR78AlertMeta.rows.length, pgR78MsgMeta.rows.length]).slice(0, 240));
    const pgR78InboxBefore = await ask(port1, "/api/inbox",
      { headers: { cookie: owner.cookie } });
    ok("pg-flow: the inbox joins the owner's ticket, message and negotiation thread on their channels before the restart",
      pgR78InboxBefore.status === 200 && pgR78InboxBefore.body.ok === true &&
      pgR78InboxBefore.body.channels.join(",") === "email,telegram,instagram,whatsapp,internal" &&
      (pgR78InboxBefore.body.items || []).some(function (one) {
        return one.kind === "ticket" && one.id === pgR78TicketId &&
          one.channel === "internal" && one.status === "open";
      }) &&
      (pgR78InboxBefore.body.items || []).some(function (one) {
        return one.kind === "message" && one.id === pgR78MsgId &&
          one.channel === "email" && one.status === "read";
      }) &&
      (pgR78InboxBefore.body.items || []).some(function (one) {
        return one.kind === "negotiation" && one.id === negId &&
          one.channel === "telegram" && one.status === "open";
      }),
      pgR78InboxBefore.text.slice(0, 240));

    /* ---- 10l. The case tools, the rep status and the anonymous analytics in
       this database: a tool run, a draft contract, an approved introduction, a
       published listing's view and a buyer's case are written before the
       restart and read back after it ---- */
    const pgR79ToolParty = await ask(port1, "/api/parties", { method: "POST",
      headers: ownHead,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "PG Flow Tool Supplier Co", country: "IR", levels: ["CIF"],
        path: "export" }) });
    const pgR79ToolPartyId = String((pgR79ToolParty.body && pgR79ToolParty.body.party &&
      pgR79ToolParty.body.party.id) || "");
    const pgR79Product = await ask(port1, "/api/parties", { method: "POST",
      headers: ownHead,
      body: JSON.stringify({ action: "product", id: pgR79ToolPartyId,
        product: "Pistachio kernels", status: "verified" }) });
    const pgR79ToolsOpen = await ask(port1, "/api/tools?case=" + encodeURIComponent(reqId),
      { headers: { cookie: owner.cookie } });
    const pgR79ToolsSup = await ask(port1, "/api/tools?case=" + encodeURIComponent(reqId),
      { headers: { cookie: supplier.cookie } });
    const pgR79Search = await ask(port1, "/api/tools", { method: "POST", headers: ownHead,
      body: JSON.stringify({ caseId: reqId, tool: "search", q: "Pistachio kernels",
        requestId: "pgflow-r79-search" }) });
    const pgR79Match = await ask(port1, "/api/tools", { method: "POST", headers: ownHead,
      body: JSON.stringify({ caseId: reqId, tool: "match",
        requestId: "pgflow-r79-match" }) });
    const pgR79Translate = await ask(port1, "/api/tools", { method: "POST", headers: ownHead,
      body: JSON.stringify({ caseId: reqId, tool: "translate", text: "سلام قرارداد",
        requestId: "pgflow-r79-translate" }) });
    const pgR79Contract = await ask(port1, "/api/tools", { method: "POST", headers: ownHead,
      body: JSON.stringify({ caseId: reqId, tool: "contract",
        requestId: "pgflow-r79-contract" }) });
    const pgR79ContractId = String((pgR79Contract.body && pgR79Contract.body.contract &&
      pgR79Contract.body.contract.id) || "");
    const pgR79ContractMeta = await pool.query("select key from meta where key = $1",
      ["irx:contract:" + pgR79ContractId]);
    const pgR79ToolAudit = await pool.query(
      "select count(*)::int as n from audit_event where action = $1 and record_id = $2 and source = $3",
      ["case.tool", reqId, "tools"]);
    ok("pg-flow: the case tools open on the case, search, match, translate and make one draft contract, all written in this database and its trail",
      pgR79ToolParty.status === 200 && pgR79ToolPartyId.indexOf("SUP-") === 0 &&
      pgR79Product.status === 200 && pgR79ToolsOpen.status === 200 &&
      pgR79ToolsOpen.body.ok === true && pgR79ToolsOpen.body.scope === "all" &&
      pgR79ToolsOpen.body.tools.join(",") === "search,match,translate,contract" &&
      pgR79ToolsSup.status === 403 && pgR79Search.status === 200 &&
      pgR79Search.body.ok === true && pgR79Search.body.caseId === reqId &&
      pgR79Search.body.hits.some(function (one) {
        return one.kind === "supplier" && one.supplierId === pgR79ToolPartyId &&
          one.score === 1;
      }) && pgR79Search.body.hits.some(function (one) {
        return one.kind === "product" && one.score === 0.5;
      }) &&
      pgR79Match.status === 200 && pgR79Match.body.ok === true &&
      pgR79Match.body.candidates.some(function (one) {
        return one.supplierId === pgR79ToolPartyId && one.reasons.length >= 1;
      }) &&
      pgR79Translate.status === 200 && pgR79Translate.body.ok === true &&
      pgR79Translate.body.translated === "hello contract" &&
      pgR79Translate.body.terms === 2 &&
      pgR79Contract.status === 200 && pgR79Contract.body.ok === true &&
      pgR79ContractId.indexOf("CTR-") === 0 &&
      pgR79Contract.body.contract.requestId === reqId &&
      pgR79Contract.body.contract.supplierId === "SUP-000002" &&
      pgR79Contract.body.contract.amount === 42000 &&
      pgR79Contract.body.contract.currency === "USD" &&
      pgR79Contract.body.contract.status === "draft" &&
      pgR79ContractMeta.rows.length === 1 && pgR79ToolAudit.rows[0].n >= 4,
      JSON.stringify([pgR79ToolsOpen.status, pgR79ToolsSup.status, pgR79Search.status,
        pgR79Match.status, pgR79Translate.status, pgR79Contract.status,
        pgR79ContractId, pgR79ToolAudit.rows[0] && pgR79ToolAudit.rows[0].n,
        pgR79ToolParty.status, pgR79Product.status, pgR79ToolsOpen.body &&
        pgR79ToolsOpen.body.scope, pgR79Search.body && (pgR79Search.body.hits || []).length,
        pgR79Match.body && (pgR79Match.body.candidates || []).length,
        pgR79Contract.body && pgR79Contract.body.contract &&
        pgR79Contract.body.contract.supplierId, pgR79Contract.body && pgR79Contract.body.contract &&
        pgR79Contract.body.contract.amount, pgR79ContractMeta.rows.length]).slice(0, 300));

    const pgR79Rep = await ask(port1, "/api/reps", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "create", name: "PG Flow Rep Web",
        email: "pgflow.rep.web@irx.test", country: "AE", region: "Gulf" }) });
    const pgR79RepId = String((pgR79Rep.body && pgR79Rep.body.representative &&
      pgR79Rep.body.representative.id) || "");
    for (const pgR79Step of ["under_review", "approved", "active"]) {
      await ask(port1, "/api/reps", { method: "POST", headers: ownHead,
        body: JSON.stringify({ action: "status", id: pgR79RepId, status: pgR79Step }) });
    }
    const pgR79RepAccount = await inviteAndSignIn(port1, owner.cookie,
      "PG Flow Rep Account", "pgflow.rep.web.acct@irx.test", "sales",
      { repId: pgR79RepId }, "198.51.100.78");
    const pgR79CollAt = Number((ledgerCollect.body && ledgerCollect.body.ledger &&
      ledgerCollect.body.ledger.events && ledgerCollect.body.ledger.events[0] &&
      ledgerCollect.body.ledger.events[0].at) || Date.now());
    const pgR79Approve = await ask(port1, "/api/collections", { method: "POST",
      headers: ownHead,
      body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: dealId, eventId: "PG-C1",
        attributions: [{ repId: pgR79RepId, side: "buyer", approvedAt: pgR79CollAt,
          evidenced: true, registeredBy: "discovery" }],
        note: "pg flow introduction" }) });
    const pgR79Buyer = await inviteAndSignIn(port1, owner.cookie,
      "PG Flow Analytics Buyer", "pgflow.analytics@irx.test", "sales", {},
      "198.51.100.79");
    const pgR79BuyerCase = await ask(port1, "/api/requests", { method: "POST",
      headers: headers(pgR79Buyer.cookie),
      body: JSON.stringify({ product: "PG flow pistachio kernels", qty: 5, unit: "t",
        path: "export", destCountry: "IR" }) });
    const pgR79BuyerCaseId = String((pgR79BuyerCase.body && pgR79BuyerCase.body.id) || "");
    const pgR79ListingView = await ask(port1, "/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: pgR79Buyer.cookie } });
    const pgR79Market = await ask(port1, "/api/markets", { method: "POST", headers: ownHead,
      body: JSON.stringify({ action: "add", country: "IR", path: "export",
        currency: "USD", name: "Iran export" }) });
    const pgR79StatusBefore = await ask(port1, "/api/rep-status",
      { headers: { cookie: owner.cookie } });
    const pgR79AnaBefore = await ask(port1, "/api/analytics?country=IR&product=" +
      encodeURIComponent("PG flow pistachio kernels") + "&path=export",
      { headers: { cookie: owner.cookie } });
    ok("pg-flow: the rep status counts the approved introduction and the analytics count the listing, its view and the buyer's case before the restart",
      pgR79Rep.status === 200 && pgR79RepId.indexOf("REP-") === 0 &&
      pgR79RepAccount.signed && pgR79RepAccount.signed.status === 200 &&
      pgR79Approve.status === 200 && pgR79Approve.body.ok === true &&
      pgR79Buyer.signed && pgR79Buyer.signed.status === 200 &&
      Boolean(pgR79Buyer.cookie) && pgR79BuyerCase.status === 200 &&
      pgR79BuyerCaseId.indexOf("REQ-") === 0 &&
      pgR79ListingView.status === 200 && pgR79Market.status === 200 &&
      pgR79StatusBefore.status === 200 && pgR79StatusBefore.body.ok === true &&
      pgR79StatusBefore.body.network.total === 1 &&
      pgR79StatusBefore.body.network.active === 1 &&
      pgR79StatusBefore.body.introductions.some(function (one) {
        return one.repId === pgR79RepId && one.side === "buyer" &&
          one.state === "payable" && one.minor === 3900 && one.currency === "USD";
      }) &&
      pgR79StatusBefore.body.introductionsBy.minor.USD === 3900 &&
      pgR79AnaBefore.status === 200 && pgR79AnaBefore.body.ok === true &&
      pgR79AnaBefore.body.total.listings === 1 && pgR79AnaBefore.body.total.views === 1 &&
      pgR79AnaBefore.body.total.requests === 1 &&
      pgR79AnaBefore.body.rows.length === 1 &&
      pgR79AnaBefore.body.rows[0].listings === 1 &&
      pgR79AnaBefore.body.rows[0].views === 1 &&
      pgR79AnaBefore.body.rows[0].requests === 1 &&
      pgR79AnaBefore.body.markets.length === 1 &&
      pgR79AnaBefore.body.markets[0].country === "IR" &&
      pgR79AnaBefore.body.markets[0].path === "export" &&
      pgR79AnaBefore.body.markets[0].active === true &&
      pgR79AnaBefore.body.markets[0].views === 1,
      JSON.stringify([pgR79Rep.status, pgR79Approve.status,
        pgR79Approve.body && pgR79Approve.body.error,
        pgR79BuyerCase.status, pgR79ListingView.status, pgR79Market.status,
        pgR79StatusBefore.status, pgR79AnaBefore.status,
        pgR79AnaBefore.body && pgR79AnaBefore.body.total]).slice(0, 260));

    /* The marketing of the representative is written before the restart: the
       campaign at its own cost and the local market invitation under an alias
       only, and they are read back after the restart. */
    const pgR79Campaign = await ask(port1, "/api/rep-marketing", { method: "POST",
      headers: headers(pgR79RepAccount.cookie),
      body: JSON.stringify({ action: "create", title: "PG flow local campaign",
        channel: "referral", country: "AE", region: "Gulf", product: "Pistachios" }) });
    const pgR79CampaignId = String((pgR79Campaign.body && pgR79Campaign.body.campaign &&
      pgR79Campaign.body.campaign.id) || "");
    const pgR79Cost = await ask(port1, "/api/rep-marketing", { method: "POST",
      headers: headers(pgR79RepAccount.cookie),
      body: JSON.stringify({ action: "cost", campaignId: pgR79CampaignId, amount: 2500,
        currency: "USD", day: "2026-12-23", reference: "PG flow booth" }) });
    const pgR79Invite = await ask(port1, "/api/rep-marketing", { method: "POST",
      headers: headers(pgR79RepAccount.cookie),
      body: JSON.stringify({ action: "invite", campaignId: pgR79CampaignId, country: "AE",
        region: "Gulf", product: "Pistachios", company: "PG Local Company",
        contact: "PG Local Buyer", email: "pg.local.buyer@irx.test",
        phone: "+971 50 000 1234", alias: "PG Local Partner",
        note: "the local market of the representative" }) });
    const pgR79InviteId = String((pgR79Invite.body && pgR79Invite.body.invitation &&
      pgR79Invite.body.invitation.id) || "");
    ok("pg-flow: the representative's campaign, its cost and the local market invitation under an alias are recorded before the restart",
      pgR79Campaign.status === 200 && pgR79CampaignId.indexOf("CMP-") === 0 &&
      pgR79Campaign.body.campaign.repId === pgR79RepId &&
      pgR79Campaign.body.campaign.borneBy === "representative" &&
      pgR79Cost.status === 200 && pgR79Cost.body.campaign.costCount === 1 &&
      pgR79Invite.status === 200 && pgR79InviteId.indexOf("RMI-") === 0 &&
      pgR79Invite.body.public.alias === "PG Local Partner" &&
      JSON.stringify(pgR79Invite.body.public).indexOf("PG Local Company") === -1 &&
      JSON.stringify(pgR79Invite.body.public).indexOf("pg.local.buyer@irx.test") === -1,
      JSON.stringify([pgR79Campaign.status, pgR79Cost.status, pgR79Invite.status,
        pgR79Campaign.body && pgR79Campaign.body.error,
        pgR79Invite.body && pgR79Invite.body.error]).slice(0, 200));

    /* The banners of the site are recorded before the restart too: one on the
       home page and one in the air services, each with its own days and the
       owner who recorded it. */
    const pgR83Home = await ask(port1, "/api/banners", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "create", title: "PG flow home banner",
        placement: "home", starts: "2026-12-01", ends: "2026-12-31",
        note: "the banner before the restart" }) });
    const pgR83HomeId = String((pgR83Home.body && pgR83Home.body.banner &&
      pgR83Home.body.banner.id) || "");
    const pgR83Air = await ask(port1, "/api/banners", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "create", title: "PG flow air banner",
        placement: "air", starts: "2026-12-10", ends: "2026-12-20" }) });
    const pgR83AirId = String((pgR83Air.body && pgR83Air.body.banner &&
      pgR83Air.body.banner.id) || "");
    ok("pg-flow: the banners of the home page and the air services are recorded before the restart with their own days",
      pgR83Home.status === 200 && pgR83HomeId.indexOf("BNR-") === 0 &&
      pgR83Home.body.banner.placement === "home" &&
      pgR83Home.body.banner.starts === "2026-12-01" &&
      pgR83Home.body.banner.ends === "2026-12-31" &&
      pgR83Home.body.banner.owner === "USR-OWNER" &&
      pgR83Air.status === 200 && pgR83AirId.indexOf("BNR-") === 0 &&
      pgR83Air.body.banner.placement === "air",
      JSON.stringify([pgR83Home.status, pgR83Air.status,
        pgR83Home.body && pgR83Home.body.error,
        pgR83Air.body && pgR83Air.body.error]).slice(0, 200));

    /* The saved discovery follow-up is recorded before the restart too: the
       company the discovery engine shows is saved with its note and its day,
       so the suggestion is read back from the database after the restart. */
    const pgR86Save = await ask(port1, "/api/discovery-saves", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "save", kind: "party", refId: pgR79ToolPartyId,
        note: "the suggestion before the restart", day: "2026-03-01" }) });
    const pgR86SaveId = String((pgR86Save.body && pgR86Save.body.saved &&
      pgR86Save.body.saved.id) || "");
    ok("pg-flow: a discovery suggestion is saved before the restart with its note and its day",
      pgR86Save.status === 200 && pgR86SaveId.indexOf("DSV-") === 0 &&
      pgR86Save.body.saved.kind === "party" &&
      pgR86Save.body.saved.refId === pgR79ToolPartyId &&
      pgR86Save.body.saved.note === "the suggestion before the restart" &&
      pgR86Save.body.saved.day === "2026-03-01" &&
      pgR86Save.body.saved.ownerRole === "owner",
      JSON.stringify([pgR86Save.status, pgR86SaveId,
        pgR86Save.body && pgR86Save.body.error]).slice(0, 200));

    /* The local market watch list is put on before the restart too: DE and the
       export path of the cases of this database, with the engine's gap and
       the demand of the cases as its previous reading, so the market is read
       back from the database after the restart. */
    const pgR89Add = await ask(port1, "/api/watchlist", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const pgR89WatchId = String((pgR89Add.body && pgR89Add.body.watch &&
      pgR89Add.body.watch.id) || "");
    ok("pg-flow: a market is put on the watch list before the restart with the engine's gap and the demand of its cases as the previous reading",
      pgR89Add.status === 200 && pgR89WatchId.indexOf("WCH-") === 0 &&
      pgR89Add.body.watch.country === "DE" && pgR89Add.body.watch.path === "export" &&
      pgR89Add.body.watch.previous && pgR89Add.body.watch.previous.cases >= 2 &&
      pgR89Add.body.watch.previous.gap &&
      pgR89Add.body.watch.previous.gap.side === "buyer",
      JSON.stringify([pgR89Add.status, pgR89WatchId,
        pgR89Add.body && pgR89Add.body.watch && pgR89Add.body.watch.previous]).slice(0, 240));

    /* The owner's note on the watched market is written before the restart
       too: it is kept in the same record in meta and read back after the
       restart beside the market in the list row and the CSV. */
    const pgR96Note = await ask(port1, "/api/watchlist", { method: "POST",
      headers: headers(owner.cookie),
      body: JSON.stringify({ action: "note", id: pgR89WatchId,
        note: "Demand grows after the harvest" }) });

    /* The archive of a removed market is written before the restart too: a
       market put on, noted and taken off leaves its snapshot in the meta row
       `irx:watcharchive`, which is read back from the database after the
       restart. */
    const pgR106PreHeaders = Object.assign({}, headers(owner.cookie),
      { "x-forwarded-for": "198.51.100.82" });
    const pgR106Add = await ask(port1, "/api/watchlist", { method: "POST",
      headers: pgR106PreHeaders,
      body: JSON.stringify({ action: "add", country: "XW", path: "domestic" }) });
    const pgR106Id = String((pgR106Add.body && pgR106Add.body.watch &&
      pgR106Add.body.watch.id) || "");
    const pgR106Note = await ask(port1, "/api/watchlist", { method: "POST",
      headers: pgR106PreHeaders,
      body: JSON.stringify({ action: "note", id: pgR106Id,
        note: "kept in the archive across the restart" }) });
    const pgR106Remove = await ask(port1, "/api/watchlist", { method: "POST",
      headers: pgR106PreHeaders,
      body: JSON.stringify({ action: "remove", id: pgR106Id,
        reason: "the archive before the restart" }) });
    const pgR106MetaBefore = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgR106SnapsBefore = [];
    try {
      const parsedBefore = JSON.parse(String((pgR106MetaBefore.rows[0] || {}).value || ""));
      if (Array.isArray(parsedBefore)) pgR106SnapsBefore = parsedBefore;
    } catch (err) { pgR106SnapsBefore = []; }
    const pgR106Before = pgR106SnapsBefore.filter(function (one) {
      return one && one.country === "XW" && one.path === "domestic";
    })[0] || null;
    ok("pg-flow: a market removed before the restart leaves its snapshot with its note and reason in the archive meta row",
      pgR106Add.status === 200 && pgR106Id.indexOf("WCH-") === 0 &&
      pgR106Note.status === 200 && pgR106Remove.status === 200 &&
      pgR106Remove.body && pgR106Remove.body.ok === true &&
      Boolean(pgR106Before) &&
      pgR106Before.note === "kept in the archive across the restart" &&
      pgR106Before.by === "USR-OWNER" &&
      pgR106Before.reason === "the archive before the restart" &&
      Number(pgR106Before.removedAt) > 0,
      JSON.stringify([pgR106Add.status, pgR106Remove.status,
        pgR106Before]).slice(0, 240));

    /* ---- 11. A real restart: the process ends and starts again on the same database ---- */
    await stopServer(server1);
    server1 = null;
    await wait(800);
    server2 = await startServer(port2, URL_);
    ok("pg-flow: the server starts again on the same PostgreSQL",
      server2.up === true && server2.health && server2.health.storage === "postgres" &&
      server2.health.trade === true &&
      server2.health.dependencies && server2.health.dependencies.database &&
      server2.health.dependencies.database.ok === true &&
      server2.health.dependencies.database.storage === "postgres" &&
      server2.health.dependencies.database.required === false,
      JSON.stringify(server2.health || server2.log().slice(0, 240)).slice(0, 240));
    if (!server2.up) return;

    const owner2 = await login(port2, OWNER_EMAIL, OWNER_PASS);
    ok("pg-flow: the owner signs in again after the restart",
      owner2.status === 200 && Boolean(owner2.cookie), owner2.status + "");
    if (!owner2.cookie) return;

    /* The AI policy reads back from the database after the restart and still
       limits the assistant to the stage the owner named. */
    const polAfter = await ask(port2, "/api/policy", { headers: { cookie: owner2.cookie } });
    const asstBlockedAfter = await ask(port2, "/api/assistant", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ text: "hello", stage: "meeting" }) });
    ok("pg-flow: the AI policy reads back from the database after the restart and still limits the assistant",
      polAfter.status === 200 && polAfter.body.policy.mode === "limited" &&
      (polAfter.body.policy.stages || []).length === 1 &&
      polAfter.body.policy.stages[0] === "offer" &&
      polAfter.body.policy.note === "pg flow policy" &&
      polAfter.body.policy.default === false && asstBlockedAfter.status === 403,
      JSON.stringify([polAfter.status, polAfter.body && polAfter.body.policy,
        asstBlockedAfter.status]).slice(0, 240));

    /* The market registry reads back from the database after the restart: the
       closed market with its settings still refuses a case with its rule. */
    const pgMktAfter = await ask(port2, "/api/markets?country=ZZ&path=export",
      { headers: { cookie: owner2.cookie } });
    const pgMktAfterCase = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZZ" }) });
    const pgMktAfterAudit = await pool.query(
      "select action from audit_event where record_id = $1 order by id",
      ["MKT-ZZ-export"]);
    ok("pg-flow: the closed market with its settings reads back from the database after the restart and still refuses a case",
      pgMktAfter.status === 200 && pgMktAfter.body.count === 1 &&
      pgMktAfter.body.markets[0].active === false &&
      pgMktAfter.body.markets[0].currency === "EUR" &&
      pgMktAfter.body.markets[0].language === "en" &&
      pgMktAfter.body.markets[0].appearance === "dark" &&
      pgMktAfterCase.status === 400 &&
      String(pgMktAfterCase.body.error || "").indexOf("market-inactive") > 0 &&
      pgMktAfterAudit.rows.some(function (one) { return one.action === "market.edit"; }),
      JSON.stringify([pgMktAfter.status, pgMktAfter.body && pgMktAfter.body.count,
        pgMktAfterCase.status]).slice(0, 220));

    /* The country restriction reads back from the database after the restart:
       the case is still refused, and taking the restriction off opens it. */
    const pgRstAfter = await ask(port2, "/api/restrictions?country=ZY",
      { headers: { cookie: owner2.cookie } });
    const pgRstAfterCase = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZY" }) });
    const pgRstAfterRemove = await ask(port2, "/api/restrictions", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: "RST-ZY" }) });
    const pgRstAfterOpen = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "ZY" }) });
    const pgRstRemoveAudit = await pool.query(
      "select action from audit_event where record_id = $1 order by id", ["RST-ZY"]);
    ok("pg-flow: the country restriction reads back after the restart, still refuses a case, and its removal is audited",
      pgRstAfter.status === 200 && pgRstAfter.body.count === 1 &&
      pgRstAfter.body.restrictions[0].country === "ZY" &&
      pgRstAfter.body.restrictions[0].reason === "pg flow restriction" &&
      pgRstAfterCase.status === 403 &&
      pgRstAfterCase.body.rule === "country-restricted" &&
      pgRstAfterRemove.status === 200 &&
      pgRstAfterOpen.status === 200 &&
      pgRstRemoveAudit.rows.some(function (one) { return one.action === "restriction.remove"; }),
      JSON.stringify([pgRstAfter.status, pgRstAfterCase.status,
        pgRstAfterRemove.status, pgRstAfterOpen.status]).slice(0, 220));

    /* The provider party, its alias and the taxonomy keys read back from the
       database after the restart, and the filters still find them. */
    const pgTaxAfter = await ask(port2, "/api/parties?kind=provider&country=DE" +
      "&product=" + encodeURIComponent("Customs clearance"),
      { headers: { cookie: owner2.cookie } });
    const pgTaxListingAfter = await ask(port2, "/api/listings?country=IR&category=Nuts" +
      "&product=" + encodeURIComponent("PG flow pistachio kernels"),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the provider party, its alias and the taxonomy keys read back after the restart, and the filters still find the party and the listing",
      pgTaxAfter.status === 200 && pgTaxAfter.body.parties.length === 1 &&
      pgTaxAfter.body.parties[0].id === pgTaxId &&
      pgTaxAfter.body.parties[0].publicAlias === "PG Alias Lines" &&
      pgTaxAfter.body.parties[0].taxonomy.category === "logistics" &&
      pgTaxAfter.body.parties[0].taxonomy.products.indexOf("customs clearance") >= 0 &&
      pgTaxListingAfter.status === 200 && pgTaxListingAfter.body.count >= 1 &&
      pgTaxListingAfter.body.listings.some(function (one) {
        return one.id === lstId && one.publicAlias === "PG Flow Alias" &&
          one.taxonomy.country === "IR" && one.taxonomy.category === "nuts" &&
          one.taxonomy.product === "pg flow pistachio kernels";
      }),
      JSON.stringify([pgTaxAfter.status, (pgTaxAfter.body.parties || []).length,
        pgTaxListingAfter.status,
        pgTaxListingAfter.body && pgTaxListingAfter.body.count]).slice(0, 240));

    /* The aggregate demand reads back from the database after the restart: the
       case is counted by country, product and path, and no buyer or case id is
       in the answer. */
    const pgDemand = await ask(port2, "/api/demand?country=ZY&product=" +
      encodeURIComponent("Pistachio kernels") + "&path=export",
      { headers: { cookie: owner2.cookie } });
    const pgDemandText = JSON.stringify(pgDemand.body || {});
    ok("pg-flow: the aggregate demand reads back after the restart, counts the case by country, product and path and names no buyer or case id",
      pgDemand.status === 200 && pgDemand.body.ok === true &&
      pgDemand.body.anonymous === true &&
      pgDemand.body.storage === "postgres" &&
      pgDemand.body.total.requests === 1 && pgDemand.body.rows.length === 1 &&
      pgDemand.body.rows[0].country === "ZY" &&
      pgDemand.body.rows[0].product === "pistachio kernels" &&
      pgDemand.body.rows[0].path === "export" &&
      pgDemand.body.rows[0].qty === 2 &&
      pgDemandText.indexOf("REQ-") === -1 &&
      pgDemandText.indexOf("buyerId") === -1 &&
      pgDemandText.indexOf("ownerId") === -1,
      JSON.stringify([pgDemand.status, pgDemand.body && pgDemand.body.total,
        pgDemand.body && pgDemand.body.rows]).slice(0, 240));

    /* The provider category reads back from the database after the restart, and
       its public profile stays an allow-list with no contact. */
    const pgCatAfter = await ask(port2, "/api/providers?kind=forwarder&mode=air",
      { headers: { cookie: owner2.cookie } });
    const pgCatPublic = await ask(port2, "/api/public/provider?id=" + encodeURIComponent(pgCatId));
    ok("pg-flow: the provider's category and its public profile read back after the restart without a contact",
      pgCatAfter.status === 200 && pgCatAfter.body.providers.length === 1 &&
      pgCatAfter.body.providers[0].id === pgCatId &&
      pgCatAfter.body.providers[0].details.modes.join(",") === "air,road" &&
      pgCatPublic.status === 200 && pgCatPublic.body.provider.id === pgCatId &&
      pgCatPublic.body.provider.kinds.join(",") === "forwarder" &&
      pgCatPublic.body.provider.details.network === "Gulf and Europe" &&
      pgCatPublic.text.indexOf("pg.forwarder@example.com") === -1 &&
      pgCatPublic.text.indexOf("PG Contact") === -1 &&
      pgCatPublic.text.indexOf("971500000001") === -1 &&
      pgCatPublic.text.indexOf('"contact"') === -1,
      JSON.stringify([pgCatAfter.status, pgCatPublic.status,
        (pgCatAfter.body.providers || []).length]).slice(0, 240));

    /* The out-of-catalogue request's link and the deal's service request read
       back from the database after the restart, and the deal's owner still
       reads its own service request. */
    const pgR77StateAfter = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const pgR77DataAfter = (pgR77StateAfter.body && pgR77StateAfter.body.data) || {};
    const pgR77RfqAfter = (pgR77DataAfter.rfqs || []).filter(function (one) {
      return one.id === pgR77RfqId;
    })[0] || {};
    const pgR77AlertRows = await pool.query("select id from alerts where ref = $1",
      [pgR77RfqId]);
    ok("pg-flow: the out-of-catalogue request keeps its link and its alert after the restart",
      pgR77StateAfter.status === 200 &&
      pgR77RfqAfter.catalogRef === pgR77PartyId &&
      pgR77RfqAfter.catalogType === "party" &&
      pgR77RfqAfter.catalogStatus === "linked" &&
      pgR77AlertRows.rows.length >= 1,
      JSON.stringify(pgR77RfqAfter).slice(0, 240));
    const pgDesk2 = await login(port2, "pgflow.desk@irx.test", PASS);
    const pgDeskSvcAfter = await ask(port2, "/api/services",
      { headers: { cookie: pgDesk2.cookie } });
    ok("pg-flow: the service request referred from the deal reads back with its deal and case, and the deal's owner still reads it",
      pgDesk2.status === 200 && Boolean(pgDesk2.cookie) &&
      pgDeskSvcAfter.status === 200 &&
      (pgDeskSvcAfter.body.requests || []).some(function (one) {
        return one.id === pgDeskSvcId && one.dealId === pgDeskDealId &&
          one.requestId === pgDeskCaseId;
      }),
      JSON.stringify([pgDesk2.status, pgDeskSvcAfter.status,
        (pgDeskSvcAfter.body && pgDeskSvcAfter.body.requests || []).length]).slice(0, 240));

    /* The one inbox and the notification channel read back from the database
       after the restart: the ticket, the message on email and the negotiation
       thread stay on their channels, the filter is the server's, and the
       notification keeps the channel it was sent on. */
    const pgR78InboxAfter = await ask(port2, "/api/inbox",
      { headers: { cookie: owner2.cookie } });
    const pgR78InboxEmail = await ask(port2, "/api/inbox?channel=email",
      { headers: { cookie: owner2.cookie } });
    const pgR78InboxBad = await ask(port2, "/api/inbox?channel=fax",
      { headers: { cookie: owner2.cookie } });
    const pgR78StateAfter = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const pgR78AlertAfter = ((pgR78StateAfter.body && pgR78StateAfter.body.data &&
      pgR78StateAfter.body.data.alerts) || []).filter(function (one) {
      return one.id === pgR78AlertId;
    })[0] || {};
    ok("pg-flow: the inbox joins the ticket, message and negotiation thread after the restart on their channels, and the notification keeps its channel",
      pgR78InboxAfter.status === 200 && pgR78InboxAfter.body.ok === true &&
      (pgR78InboxAfter.body.items || []).some(function (one) {
        return one.kind === "ticket" && one.id === pgR78TicketId &&
          one.channel === "internal" && one.status === "open";
      }) &&
      (pgR78InboxAfter.body.items || []).some(function (one) {
        return one.kind === "message" && one.id === pgR78MsgId &&
          one.channel === "email" && one.status === "read";
      }) &&
      (pgR78InboxAfter.body.items || []).some(function (one) {
        return one.kind === "negotiation" && one.id === negId &&
          one.channel === "telegram" && one.status === "open";
      }) &&
      pgR78InboxEmail.status === 200 &&
      (pgR78InboxEmail.body.items || []).every(function (one) {
        return one.channel === "email";
      }) &&
      (pgR78InboxEmail.body.items || []).some(function (one) {
        return one.id === pgR78MsgId;
      }) &&
      pgR78InboxBad.status === 400 &&
      pgR78StateAfter.status === 200 && pgR78AlertAfter.channel === "instagram",
      JSON.stringify([pgR78InboxAfter.status, pgR78InboxEmail.status,
        pgR78InboxBad.status, pgR78AlertAfter.channel]).slice(0, 240));

    /* ---- 11a. The case tools, the status view of the representatives and the
       introductions, and the anonymous analytics read back from the database
       after the restart: the case opens its tools, the draft contract and the
       audit line are still there, the introduction is read by its own
       representative only, and the analytics count the listing, its view and
       the buyer's case with no identity ---- */
    const pgR79ToolsAfter = await ask(port2, "/api/tools?case=" + encodeURIComponent(reqId),
      { headers: { cookie: owner2.cookie } });
    const pgR79ContractsAfter = await ask(port2, "/api/contracts?case=" +
      encodeURIComponent(reqId), { headers: { cookie: owner2.cookie } });
    const pgR79StatusAfter = await ask(port2, "/api/rep-status",
      { headers: { cookie: owner2.cookie } });
    const pgR79RepLogin = await login(port2, "pgflow.rep.web.acct@irx.test", PASS);
    const pgR79StatusOwnAfter = await ask(port2, "/api/rep-status",
      { headers: { cookie: pgR79RepLogin.cookie } });
    const pgR79AuditAfter = await ask(port2, "/api/audit?limit=200",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the case tools, the draft contract and the status view read back after the restart",
      pgR79ToolsAfter.status === 200 && pgR79ToolsAfter.body.ok === true &&
      pgR79ToolsAfter.body.caseId === reqId &&
      pgR79ToolsAfter.body.tools.join(",") === "search,match,translate,contract" &&
      pgR79ContractsAfter.status === 200 &&
      ((pgR79ContractsAfter.body && pgR79ContractsAfter.body.contracts) || [])
        .some(function (one) {
          return one && one.id === pgR79ContractId && one.requestId === reqId &&
            one.status === "draft" && one.amount === 42000;
        }) &&
      pgR79StatusAfter.status === 200 && pgR79StatusAfter.body.ok === true &&
      pgR79StatusAfter.body.network.total === 1 &&
      pgR79StatusAfter.body.network.active === 1 &&
      pgR79StatusAfter.body.introductions.some(function (one) {
        return one.repId === pgR79RepId && one.minor === 3900 &&
          one.state === "payable";
      }) &&
      pgR79RepLogin.status === 200 && pgR79StatusOwnAfter.status === 200 &&
      pgR79StatusOwnAfter.body.ok === true && pgR79StatusOwnAfter.body.scope === "own" &&
      pgR79StatusOwnAfter.body.network.total === 1 &&
      pgR79StatusOwnAfter.body.representatives[0].id === pgR79RepId &&
      pgR79StatusOwnAfter.body.introductions.length === 1 &&
      pgR79StatusOwnAfter.body.introductions.every(function (one) {
        return one.repId === pgR79RepId;
      }) &&
      ((pgR79AuditAfter.body && pgR79AuditAfter.body.trail) || []).some(function (one) {
        return one && one.action === "case.tool" && one.recordId === reqId &&
          one.source === "tools";
      }) &&
      ((pgR79AuditAfter.body && pgR79AuditAfter.body.trail) || []).some(function (one) {
        return one && one.action === "contract.create" && one.recordId === pgR79ContractId;
      }),
      JSON.stringify([pgR79ToolsAfter.status, pgR79ContractsAfter.status,
        pgR79StatusAfter.status, pgR79RepLogin.status, pgR79StatusOwnAfter.status,
        pgR79StatusOwnAfter.body && pgR79StatusOwnAfter.body.network]).slice(0, 260));
    const pgR79AnaAfter = await ask(port2, "/api/analytics?country=IR&product=" +
      encodeURIComponent("PG flow pistachio kernels") + "&path=export",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the analytics read back after the restart and count the published listing, its view and the buyer's case with no identity",
      pgR79AnaAfter.status === 200 && pgR79AnaAfter.body.ok === true &&
      pgR79AnaAfter.body.anonymous === true &&
      pgR79AnaAfter.body.total.listings === 1 && pgR79AnaAfter.body.total.views === 1 &&
      pgR79AnaAfter.body.total.inquiries === 0 &&
      pgR79AnaAfter.body.total.requests === 1 &&
      pgR79AnaAfter.body.rows.length === 1 &&
      pgR79AnaAfter.body.rows[0].country === "IR" &&
      pgR79AnaAfter.body.rows[0].product === "pg flow pistachio kernels" &&
      pgR79AnaAfter.body.rows[0].listings === 1 &&
      pgR79AnaAfter.body.rows[0].views === 1 &&
      pgR79AnaAfter.body.rows[0].requests === 1 &&
      pgR79AnaAfter.body.markets.some(function (one) {
        return one.country === "IR" && one.path === "export" && one.active === true &&
          one.listings === 1 && one.views === 1 && one.requests === 1;
      }) &&
      pgR79AnaAfter.text.indexOf(lstId) === -1 &&
      pgR79AnaAfter.text.indexOf("ownerId") === -1 &&
      pgR79AnaAfter.text.indexOf("supplierId") === -1,
      JSON.stringify([pgR79AnaAfter.status, pgR79AnaAfter.body && pgR79AnaAfter.body.total,
        pgR79AnaAfter.body && (pgR79AnaAfter.body.rows || []).length]).slice(0, 240));

    /* ---- 11b. The sign-in window and the authenticator step read back from the
       database: the new process refuses the same code and the same address ---- */
    const mfaAfterAgain = await ask(port2, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: MFA_EMAIL, password: MFA_PASS, code: mfaCode }) });
    const mfaNext = mfaRule.code(mfaSecret, Date.now() + 30000);
    const mfaAfterIn = await ask(port2, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: MFA_EMAIL, password: MFA_PASS, code: mfaNext }) });
    const stillClosed = await ask(port2, "/api/auth/login", { method: "POST",
      headers: windowHead, body: JSON.stringify({ password: OWNER_PASS }) });
    ok("pg-flow: the code used before the restart is refused after it, the next code signs in, and the closed sign-in window is still closed",
      mfaAfterAgain.status === 401 && mfaAfterAgain.body && mfaAfterAgain.body.mfa === true &&
      mfaAfterIn.status === 200 && mfaAfterIn.body && mfaAfterIn.body.role === "finance" &&
      stillClosed.status === 429,
      JSON.stringify([mfaAfterAgain.status, mfaAfterAgain.body && mfaAfterAgain.body.error,
        mfaAfterIn.status, mfaAfterIn.body && mfaAfterIn.body.error,
        stillClosed.status]).slice(0, 240));

    /* ---- 11c. The awarded auction and its bid versions read back from the
       trade tables after the restart ---- */
    const auctionAfter = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const auctionData = (auctionAfter.body && auctionAfter.body.data) || {};
    const auctionRow = (auctionData.auctions || []).filter(function (one) {
      return one && one.id === auctionId;
    })[0] || {};
    const auctionBids = (auctionData.bids || []).filter(function (one) {
      return one && one.auctionId === auctionId;
    });
    const auctionParts = (auctionData.participants || []).filter(function (one) {
      return one && one.auctionId === auctionId;
    });
    ok("pg-flow: the awarded auction, its two bid versions and the supplier's acceptance read back after the restart",
      auctionAfter.status === 200 && auctionRow.id === auctionId &&
      auctionRow.status === "awarded" &&
      auctionRow.buyerId === auctionBuyer.id &&
      auctionRow.chosenBidId === (auctionFirst.body && auctionFirst.body.id) &&
      auctionRow.chosenReason === "best total cost and transit" &&
      auctionBids.length === 2 &&
      auctionBids.every(function (one) { return one.supplierId === "SUP-000002"; }) &&
      auctionBids.some(function (one) { return one.version === 1 && one.price === 1150; }) &&
      auctionBids.some(function (one) { return one.version === 2 && one.price === 1130; }) &&
      auctionParts.length === 1 && auctionParts[0].supplierId === "SUP-000002" &&
      auctionParts[0].status === "accepted",
      JSON.stringify([auctionAfter.status, auctionRow.id, auctionRow.status,
        String(auctionRow.buyerId || ""), String(auctionRow.chosenBidId || ""),
        auctionBids.length, auctionParts.length,
        auctionParts[0] && auctionParts[0].status]).slice(0, 280));
    const auctionLinkAfter = await pool.query(
      "select buyer_id from auctions where id = $1", [auctionId]);
    ok("pg-flow: the auction's buyer link is still the buyer of its case in the auctions table after the restart",
      auctionLinkAfter.rows.length === 1 &&
      auctionLinkAfter.rows[0].buyer_id === auctionBuyer.id,
      JSON.stringify(auctionLinkAfter.rows[0] || null).slice(0, 160));

    /* ---- 11d. A round made after the restart resolves its buyer from the
       case: `rfqs` keeps no buyer column, so the RFQ row of the request left
       before the restart has no buyer once it is read back from the database,
       while `requests.buyer_id` still names the buyer the case was opened for.
       The auction therefore takes the buyer of the case, not a first buyer
       row of the book. ---- */
    const restartState = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const restartData = (restartState.body && restartState.body.data) || {};
    const restartRfqRow = (restartData.rfqs || []).filter(function (one) {
      return one && one.id === auctionRfqLaterId;
    })[0] || {};
    const restartCaseRow = (restartData.requests || []).filter(function (one) {
      return one && one.id === "REQ-" + auctionRfqLaterId;
    })[0] || {};
    const restartAuction = await ask(port2, "/api/action", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ type: "auction-create", rfqId: auctionRfqLaterId,
        currency: "USD", qty: "25", minutes: "60" }) });
    const restartAuctionId = String((restartAuction.body && restartAuction.body.id) || "");
    const restartAuctionPg = restartAuctionId
      ? await pool.query("select buyer_id from auctions where id = $1", [restartAuctionId])
      : { rows: [] };
    const restartCasePg = await pool.query(
      "select buyer_id from requests where id = $1", ["REQ-" + auctionRfqLaterId]);
    ok("pg-flow: a round made after the restart resolves its buyer from the case and stores it in the auctions table",
      restartState.status === 200 &&
      restartRfqRow.id === auctionRfqLaterId && !restartRfqRow.buyerId &&
      restartCaseRow.id === "REQ-" + auctionRfqLaterId &&
      restartCaseRow.buyerId === laterBuyer.id &&
      restartAuction.status === 200 && restartAuctionId.indexOf("AUC-") === 0 &&
      restartAuction.body.answer &&
      restartAuction.body.answer.buyerId === laterBuyer.id &&
      restartAuctionPg.rows.length === 1 &&
      restartAuctionPg.rows[0].buyer_id === laterBuyer.id &&
      restartCasePg.rows.length === 1 &&
      restartCasePg.rows[0].buyer_id === laterBuyer.id,
      JSON.stringify([restartState.status, restartRfqRow.id, restartRfqRow.buyerId,
        restartCaseRow.buyerId, laterBuyer.id, restartAuction.status,
        restartAuction.body && restartAuction.body.error,
        restartAuctionPg.rows[0] && restartAuctionPg.rows[0].buyer_id]).slice(0, 280));

    const requestsAfter = await ask(port2, "/api/requests",
      { headers: { cookie: owner2.cookie } });
    const caseAfter = ((requestsAfter.body && requestsAfter.body.requests) || [])
      .filter(function (one) { return one && one.id === reqId; })[0] || {};
    const stateAfter = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const stateData = (stateAfter.body && stateAfter.body.data) || {};
    const dealAfter = (stateData.deals || []).filter(function (one) {
      return one && one.id === dealId;
    })[0] || {};
    const caseOffers = (stateData.offers || []).filter(function (one) {
      return one && one.requestId === reqId;
    });
    ok("pg-flow: the case, its cheque, its supplier, its offer and its deal read back after the restart",
      requestsAfter.status === 200 && caseAfter.id === reqId &&
      caseAfter.payment && caseAfter.payment.chequeNo === "CH-PGF-1" &&
      String(caseAfter.paymentTerms || "").indexOf("CH-PGF-1") >= 0 &&
      caseAfter.destCountry === "DE" &&
      caseAfter.deliveryPlace === "Hamburg warehouse" &&
      (caseAfter.suppliers || []).some(function (one) {
        return one && one.id === "SUP-000002" && one.status !== "removed";
      }) &&
      stateAfter.status === 200 && dealAfter.id === dealId &&
      String(dealAfter.requestId || "") === reqId &&
      String(dealAfter.offerId || "") === offerId &&
      String(dealAfter.supplierId || "") === "SUP-000002" &&
      dealAfter.stage === "offer_evaluation" &&
      caseOffers.some(function (one) { return one && one.id === offerId; }),
      JSON.stringify([requestsAfter.status, caseAfter.id, caseAfter.payment,
        (caseAfter.suppliers || []).length, dealAfter.id, dealAfter.stage,
        caseOffers.length]).slice(0, 280));

    const filesAfter = await ask(port2, "/api/intake",
      { headers: { cookie: owner2.cookie } });
    const fileAfter = ((filesAfter.body && filesAfter.body.items) || []).filter(function (one) {
      return one && one.id === fileRow.id;
    })[0] || {};
    ok("pg-flow: the supplier's file, its one answer and the owner's approval read back after the restart",
      filesAfter.status === 200 && fileAfter.id === fileRow.id &&
      fileAfter.status === "approved" &&
      Array.isArray(fileAfter.answers) && fileAfter.answers.length === 1 &&
      fileAfter.answers[0].text === "The certificate is attached",
      JSON.stringify([filesAfter.status, fileAfter.id, fileAfter.status,
        (fileAfter.answers || []).length]).slice(0, 240));

    const negAfter = await ask(port2, "/api/negotiations?id=" + encodeURIComponent(negId),
      { headers: { cookie: owner2.cookie } });
    const negEvents = (negAfter.body && negAfter.body.negotiation &&
      negAfter.body.negotiation.events) || [];
    ok("pg-flow: the negotiation keeps both messages and the release after the restart",
      negAfter.status === 200 && negAfter.body.negotiation.id === negId &&
      negEvents.length === 2 &&
      negEvents.some(function (one) {
        return one.id === heldId && one.held === false && one.decision === "release";
      }) &&
      negEvents.some(function (one) { return one.held === false && !one.decision; }),
      negAfter.text.slice(0, 260));

    const ctrAfter = await ask(port2, "/api/contracts?id=" + encodeURIComponent(ctrId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the contract, its digest, both signatures, its settled obligations and its archive read back after the restart",
      ctrAfter.status === 200 && ctrAfter.body.contract &&
      ctrAfter.body.contract.status === "archived" &&
      ctrAfter.body.contract.sha256 === digest &&
      ctrAfter.body.contract.accepted.buyer === true &&
      ctrAfter.body.contract.accepted.supplier === true &&
      ctrAfter.body.contract.signatures.buyer.sha256 === digest &&
      ctrAfter.body.contract.signatures.supplier.sha256 === digest &&
      ctrAfter.body.contract.obligations[0].status === "done" &&
      ctrAfter.body.contract.obligations[1].status === "done" &&
      ctrAfter.body.contract.obligations[2].status === "waived" &&
      ctrAfter.body.contract.dealId === dealId &&
      ctrAfter.body.contract.accounting &&
      ctrAfter.body.contract.accounting.dealId === dealId &&
      typeof ctrAfter.body.contract.accounting.collected === "number" &&
      ctrAfter.body.contract.archivedReason === "pilot flow done",
      ctrAfter.text.slice(0, 260));

    /* The role and stage gate after the restart: the archived contract takes no
       new version, the refusal names its stage, and the refusal is written in
       the database audit trail with its source. */
    const ctrStageRefused = await ask(port2, "/api/contracts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "revise", id: ctrId }) });
    ok("pg-flow: the stage gate refuses a new version of the archived contract after the restart",
      ctrStageRefused.status === 400 &&
      ctrStageRefused.text.indexOf('"stage":"archived"') >= 0 &&
      ctrStageRefused.text.indexOf('"stageRefused":true') >= 0,
      ctrStageRefused.text.slice(0, 200));
    const stageTrailAfter = await ask(port2, "/api/audit?limit=100",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the stage refusal is written in the database audit trail with its stage and source",
      stageTrailAfter.status === 200 &&
      stageTrailAfter.text.indexOf('"source":"stage"') >= 0 &&
      stageTrailAfter.text.indexOf("revise contract in stage archived") >= 0,
      stageTrailAfter.text.slice(0, 260));

    const docAfter = await ask(port2, "/api/documents?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    const docRawAfter = await ask(port2, "/api/documents?raw=" + encodeURIComponent(docId),
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the document and its bytes read back verified after the restart",
      docAfter.status === 200 && (docAfter.body.documents || []).some(function (one) {
        return one && one.id === docId && one.status === "verified";
      }) &&
      docRawAfter.status === 200 &&
      docRawAfter.text.indexOf("FOB Bandar Abbas") >= 0,
      JSON.stringify([docAfter.status, docRawAfter.status,
        docRawAfter.headers.get("content-length")]).slice(0, 220));

    const shipAfter = await ask(port2, "/api/logistics?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    const shipRow = (shipAfter.body && shipAfter.body.shipments || []).filter(function (one) {
      return one && one.id === shipId;
    })[0] || {};
    ok("pg-flow: the shipment reads back delivered with its four events counted apart after the restart",
      shipAfter.status === 200 && shipRow.id === shipId &&
      shipRow.status === "delivered" &&
      shipRow.recordedEvents === 3 && shipRow.simulatedEvents === 1 &&
      (shipRow.events || []).length === 4,
      JSON.stringify([shipAfter.status, shipRow.status, shipRow.recordedEvents,
        shipRow.simulatedEvents]).slice(0, 220));

    const dealsAfter = await ask(port2, "/api/state",
      { headers: { cookie: owner2.cookie } });
    const dealRow = ((dealsAfter.body && dealsAfter.body.data &&
      dealsAfter.body.data.deals) || []).filter(function (one) {
      return one && one.id === dealId;
    })[0] || {};
    ok("pg-flow: the deal's delivery commitment reads back after the restart",
      dealsAfter.status === 200 && dealRow.id === dealId &&
      dealRow.delivery && dealRow.delivery.incoterm === "CIF" &&
      dealRow.delivery.deliveryPlace === "Hamburg warehouse" &&
      dealRow.delivery.port === "Hamburg" &&
      dealRow.delivery.destCountry === "DE" &&
      dealRow.delivery.readyDays === 10 &&
      dealRow.delivery.transitDays === 18,
      JSON.stringify([dealsAfter.status, dealRow.delivery]).slice(0, 240));

    const ledgerAfter = await ask(port2, "/api/collections?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    const ledgerRow = (ledgerAfter.body && ledgerAfter.body.ledger) || {};
    ok("pg-flow: the ledger reads back its term, its one money event and its totals after the restart",
      ledgerAfter.status === 200 && ledgerRow.totals &&
      ledgerRow.totals.due === 60000 && ledgerRow.totals.collected === 30000 &&
      ledgerRow.totals.net === 26000 && ledgerRow.totals.outstanding === 30000 &&
      ledgerRow.events.length === 1 && ledgerRow.events[0].id === "PG-C1" &&
      ledgerRow.events[0].ref === "PG-RCPT-1",
      ledgerAfter.text.slice(0, 260));

    const invAfter = await ask(port2, "/api/invoices?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner2.cookie } });
    const invRow = (invAfter.body && invAfter.body.invoices || []).filter(function (one) {
      return one && one.id === invoiceId;
    })[0] || {};
    ok("pg-flow: the paid invoice reads back with its payment after the restart",
      invAfter.status === 200 && invRow.id === invoiceId &&
      invRow.status === "paid" && invRow.paid === 10000 && invRow.balance === 0 &&
      (invRow.payments || []).length === 1,
      JSON.stringify([invAfter.status, invRow.id, invRow.status, invRow.paid])
        .slice(0, 220));

    const ticketsAfter = await ask(port2, "/api/tickets",
      { headers: { cookie: owner2.cookie } });
    const ticketRow = (ticketsAfter.body && ticketsAfter.body.tickets || [])
      .filter(function (one) { return one && one.id === ticketId; })[0] || {};
    ok("pg-flow: the closed ticket and its three-message thread read back after the restart",
      ticketsAfter.status === 200 && ticketRow.id === ticketId &&
      ticketRow.status === "closed" && ticketRow.closeReason === "answered and closed" &&
      (ticketRow.messages || []).length === 3,
      JSON.stringify([ticketsAfter.status, ticketRow.id, ticketRow.status,
        (ticketRow.messages || []).length]).slice(0, 220));

    const today2 = new Date().toISOString().slice(0, 10);
    const finAfter = await ask(port2, "/api/finance-summary?from=" +
      encodeURIComponent(today2) + "&to=" + encodeURIComponent(today2),
      { headers: { cookie: owner2.cookie } });
    const usdAfter = ((finAfter.body && finAfter.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    ok("pg-flow: the periodic summary reads the same totals after the restart",
      finAfter.status === 200 && usdAfter.received === 30000 &&
      usdAfter.tax === 3000 && usdAfter.passThrough === 1000 &&
      usdAfter.net === 26000 && usdAfter.outstanding === 30000 &&
      usdAfter.invoiced === 10000,
      JSON.stringify(usdAfter).slice(0, 240));

    const auditAfter = await ask(port2, "/api/audit?limit=400",
      { headers: { cookie: owner2.cookie } });
    const trailAfter = (auditAfter.body && auditAfter.body.trail) || [];
    const missingAfter = missingActions(trailAfter);
    ok("pg-flow: the whole audit trail survives the restart with every step still in it",
      auditAfter.status === 200 && missingAfter.length === 0 &&
      trailAfter.some(function (one) {
        return one.action === "deal.create" && one.recordId === dealId;
      }) && trailAfter.some(function (one) {
        return one.action === "negotiation.release" && one.recordId === negId;
      }) && trailAfter.some(function (one) {
        return one.action === "contract.archive" && one.recordId === ctrId;
      }),
      "missing after restart: " + missingAfter.join(", ") +
        " (trail " + trailAfter.length + ")");
    ok("pg-flow: the owner's AI policy change is in the audit trail with its actor, source and note",
      trailAfter.some(function (one) {
        return one.action === "policy.ai.set" && one.recordId === "policy.ai" &&
          one.role === "owner" && one.source === "policy" &&
          String(one.note || "") === "pg flow policy";
      }),
      trailAfter.filter(function (one) { return one.action === "policy.ai.set"; })
        .map(function (one) { return one.action + ":" + one.recordId + ":" + one.source; })
        .join(", ").slice(0, 160));

    /* ---- 11b. The outbox row after the restart: read back from the table, a
       relay with no channel makes no attempt and loses nothing ---- */
    const outboxAfter = await ask(port2, "/api/outbox",
      { headers: { cookie: owner2.cookie } });
    const outboxRow = (outboxAfter.body && outboxAfter.body.rows || []).filter(function (one) {
      return one && one.id === outboxId;
    })[0] || {};
    ok("pg-flow: the queued outbox row reads back from the database after the restart",
      outboxAfter.status === 200 && outboxAfter.body.durable === true &&
      outboxAfter.body.storage === "postgres" &&
      outboxRow.id === outboxId && outboxRow.status === "queued" &&
      outboxRow.channel === "internal" && Number(outboxRow.attempts || 0) === 0,
      JSON.stringify([outboxAfter.status, outboxRow.id, outboxRow.status,
        outboxRow.channel]).slice(0, 220));
    const relayed = await ask(port2, "/api/outbox/relay", { method: "POST",
      headers: headers(owner2.cookie) });
    const outboxRelayed = await ask(port2, "/api/outbox",
      { headers: { cookie: owner2.cookie } });
    const outboxRowAfter = (outboxRelayed.body && outboxRelayed.body.rows || [])
      .filter(function (one) { return one && one.id === outboxId; })[0] || {};
    ok("pg-flow: a relay with no channel configured makes no attempt and leaves the queued row in place",
      relayed.status === 200 && relayed.body.ok === true &&
      relayed.body.waiting >= 1 && relayed.body.sent === 0 &&
      outboxRowAfter.id === outboxId && outboxRowAfter.status === "queued" &&
      Number(outboxRowAfter.attempts || 0) === 0,
      JSON.stringify([relayed.status, relayed.body && relayed.body.due,
        relayed.body && relayed.body.waiting, outboxRowAfter.status,
        outboxRowAfter.attempts]).slice(0, 220));

    const ready = await ask(port2, "/api/pilot-readiness",
      { headers: { cookie: owner2.cookie } });
    const allChecks = (ready.body && ready.body.checks) || [];
    const requiredChecks = allChecks.filter(function (one) {
      return one && one.level === "required";
    });
    const advisoryChecks = allChecks.filter(function (one) {
      return one && one.level !== "required";
    });
    const outboxCheck = advisoryChecks.filter(function (one) {
      return one && one.key === "outboxDurable";
    })[0] || {};
    ok("pg-flow: the pilot readiness reading is ready on PostgreSQL after the restart and its outboxDurable advisory check is true",
      ready.status === 200 && ready.body.ready === true &&
      ready.body.storage === "postgres" &&
      ready.body.summary.required.passed === ready.body.summary.required.total &&
      requiredChecks.length >= 6 &&
      requiredChecks.every(function (one) { return one.ok === true; }) &&
      outboxCheck.ok === true &&
      ready.body.counts.deals >= 1 && ready.body.counts.requests >= 1,
      JSON.stringify([ready.status, ready.body && ready.body.ready,
        ready.body && ready.body.summary, requiredChecks.length,
        advisoryChecks.length, outboxCheck]).slice(0, 260));
    ok("pg-flow: the readiness reading carries no connection string, host or password",
      ready.text.indexOf("postgresql://") === -1 &&
      ready.text.indexOf("SI_SECRET") === -1,
      ready.text.slice(0, 160));

    /* ---- 12. Two more accounts: what each may read, and what it may not ---- */
    const sales = await inviteAndSignIn(port2, owner2.cookie, "PG Flow Sales",
      SALES_EMAIL, "sales");
    ok("pg-flow: a sales account is invited, accepts its own token and signs in after the restart",
      sales.invited.status === 200 && sales.token.length >= 8 &&
      sales.accepted && sales.accepted.status === 200 &&
      sales.signed && sales.signed.status === 200 &&
      sales.signed.body.role === "sales",
      JSON.stringify([sales.invited.status, sales.accepted && sales.accepted.status,
        sales.accepted && sales.accepted.body && sales.accepted.body.error,
        sales.signed && sales.signed.status]).slice(0, 240));
    if (!sales.cookie) return;

    /* ---- 12a (round 68). The company's operating costs, the profit statement
       and the liabilities over PostgreSQL: the owner records an entry, a finance
       account approves the entry it did not write, the register and the statement
       read back by currency, and the entry is a meta row of this database before
       the second restart. ---- */
    const pgFinEmail = "pgflow.finance@irx.test";
    const pgFinPass = "pg-flow-fin-pass-68";
    const pgFinRules = require("../server/mfa.js");
    const pgFinInvited = await ask(port2, "/api/accounts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "invite", name: "PG Flow Finance 68",
        email: pgFinEmail, role: "finance" }) });
    const pgFinToken = String((pgFinInvited.body && pgFinInvited.body.token) || "");
    const pgFinFirst = await ask(port2, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: pgFinToken, password: pgFinPass }) });
    const pgFinSecret = String((pgFinFirst.body && pgFinFirst.body.secret) || "");
    const pgFinCode = pgFinRules.code(pgFinSecret, Date.now());
    const pgFinDone = await ask(port2, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: pgFinToken, password: pgFinPass,
        mfaSecret: pgFinSecret, code: pgFinCode }) });
    /* The code of the accept step is spent; the next step's code signs in, as a
       person's authenticator would hand it. */
    const pgFinLoginCode = pgFinRules.code(pgFinSecret, Date.now() + 30000);
    const pgFinance = await ask(port2, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: pgFinEmail, password: pgFinPass,
        code: pgFinLoginCode }) });
    const pgFinanceCookie = String(pgFinance.headers.get("set-cookie") || "")
      .split(";")[0];
    ok("pg-flow: a finance account proves its authenticator and signs in for the operating costs",
      pgFinInvited.status === 200 && pgFinToken.length >= 8 && pgFinFirst.status === 428 &&
      pgFinSecret.length >= 10 && pgFinDone.status === 200 &&
      pgFinance.status === 200 && Boolean(pgFinanceCookie),
      JSON.stringify([pgFinInvited.status, pgFinFirst.status, pgFinDone.status,
        pgFinance.status]).slice(0, 200));
    const pgExpDay = new Date().toISOString().slice(0, 10);
    const pgExpense = await ask(port2, "/api/expenses", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "record", category: "rent", amount: 123400,
        currency: "USD", date: pgExpDay, note: "PG flow office rent", vendor: "Tower Co" }) });
    const pgExpenseId = String((pgExpense.body && pgExpense.body.expense &&
      pgExpense.body.expense.id) || "");
    const pgExpenseSales = await ask(port2, "/api/expenses",
      { headers: { cookie: sales.cookie } });
    ok("pg-flow: the owner records an operating cost in the database and a sales account reads none of it",
      pgExpense.status === 200 && pgExpenseId.indexOf("EXP-") === 0 &&
      pgExpense.body.expense.status === "recorded" &&
      pgExpense.body.storage === "postgres" &&
      pgExpenseSales.status === 403 && pgExpenseSales.body.permission === "cost:read",
      JSON.stringify([pgExpense.status, pgExpenseId, pgExpenseSales.status]).slice(0, 200));
    const pgExpenseSelf = await ask(port2, "/api/expenses", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "approve", id: pgExpenseId }) });
    const pgExpenseApproved = await ask(port2, "/api/expenses", { method: "POST",
      headers: headers(pgFinanceCookie),
      body: JSON.stringify({ action: "approve", id: pgExpenseId }) });
    ok("pg-flow: the cost is approved by another person and not by the one who recorded it",
      pgExpenseSelf.status === 400 && pgExpenseApproved.status === 200 &&
      pgExpenseApproved.body.expense.status === "approved" &&
      Array.isArray(pgExpenseApproved.body.audit) &&
      pgExpenseApproved.body.audit[0].action === "expense.approve",
      JSON.stringify([pgExpenseSelf.status, pgExpenseApproved.status]).slice(0, 160));
    const pgExpenseList = await ask(port2, "/api/expenses?status=approved",
      { headers: { cookie: owner2.cookie } });
    const pgExpenseUsd = ((pgExpenseList.body && pgExpenseList.body.totals) || [])
      .filter(function (one) { return one.currency === "USD"; })[0] || {};
    ok("pg-flow: the register adds the approved entry by currency",
      pgExpenseList.status === 200 && pgExpenseUsd.approved >= 123400 &&
      pgExpenseUsd.approvedCount >= 1, JSON.stringify(pgExpenseUsd).slice(0, 180));
    const pgPnl = await ask(port2, "/api/pnl?from=" + pgExpDay + "&to=" + pgExpDay,
      { headers: { cookie: owner2.cookie } });
    const pgPnlUsd = ((pgPnl.body && pgPnl.body.currencies) || [])
      .filter(function (one) { return one.currency === "USD"; })[0] || {};
    ok("pg-flow: the profit statement applies its formula by currency on this database",
      pgPnl.status === 200 && pgPnl.body.ok === true &&
      String(pgPnl.body.formula || "").indexOf("net profit") === 0 &&
      pgPnlUsd.operating >= 123400 &&
      pgPnlUsd.netProfit ===
        pgPnlUsd.netIncome - pgPnlUsd.rewardsApproved - pgPnlUsd.operating &&
      pgPnlUsd.ownerShare === pgPnlUsd.netProfit,
      JSON.stringify([pgPnl.status, pgPnlUsd.netProfit]).slice(0, 180));
    const pgOwed = await ask(port2, "/api/liabilities",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the liabilities name their parts and add up on this database",
      pgOwed.status === 200 && Array.isArray(pgOwed.body.currencies) &&
      Array.isArray(pgOwed.body.cheques) && Array.isArray(pgOwed.body.payables) &&
      (pgOwed.body.currencies || []).every(function (one) {
        return one.incoming === one.cheques + one.receivables &&
          one.net === one.incoming - one.outgoing;
      }),
      JSON.stringify([pgOwed.status, (pgOwed.body && pgOwed.body.currencies || [])
        .length]).slice(0, 160));
    const pgExpenseMeta = await pool.query("select key from meta where key = $1",
      ["irx:expense:" + pgExpenseId]);
    const pgExpenseAudit = await pool.query(
      "select count(*)::int as n from audit_event where action = $1 and record_id = $2",
      ["expense.approve", pgExpenseId]);
    ok("pg-flow: the operating cost is a meta row of this database and its approval an audit row",
      pgExpenseMeta.rows.length === 1 && pgExpenseAudit.rows[0].n >= 1,
      JSON.stringify([pgExpenseMeta.rows.length,
        pgExpenseAudit.rows[0].n]).slice(0, 160));

    const supplierAgain = await login(port2, SUP_EMAIL, PASS);
    ok("pg-flow: the supplier's own account signs in again after the restart",
      supplierAgain.status === 200 && Boolean(supplierAgain.cookie),
      supplierAgain.status + "");
    if (!supplierAgain.cookie) return;

    /* ---- 11c. The listing and the saved list after the restart: the supplier's
       own account reads them back as published, the item still resolved, and
       the rows are meta rows of this database ---- */
    const lstAfter = await ask(port2, "/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: supplierAgain.cookie } });
    const mlAfter = await ask(port2, "/api/listings?kind=mylists&id=" +
      encodeURIComponent(mlId), { headers: { cookie: supplierAgain.cookie } });
    const lstMeta = await pool.query(
      "select key from meta where key = $1 or key = $2",
      ["irx:listing:" + lstId, "irx:mylist:" + mlId]);
    ok("pg-flow: the listing and the saved list read back after the restart and are meta rows of this database",
      lstAfter.status === 200 && lstAfter.body.listing.id === lstId &&
      lstAfter.body.listing.status === "published" &&
      lstAfter.body.listing.product === "PG flow pistachio kernels" &&
      lstAfter.body.listing.path === "export" &&
      mlAfter.status === 200 && mlAfter.body.myList.id === mlId &&
      mlAfter.body.myList.items.length === 1 &&
      mlAfter.body.myList.items[0].listingId === lstId &&
      mlAfter.body.myList.items[0].available === true &&
      mlAfter.body.myList.items[0].product === "PG flow pistachio kernels" &&
      lstMeta.rows.length === 2,
      JSON.stringify([lstAfter.status, lstAfter.body && lstAfter.body.listing &&
        lstAfter.body.listing.status, mlAfter.status,
        mlAfter.body && mlAfter.body.myList && mlAfter.body.myList.items &&
        mlAfter.body.myList.items.length, lstMeta.rows.length]).slice(0, 260));
    const goneLstAfter = await ask(port2, "/api/listings?id=" + encodeURIComponent(goneLstId),
      { headers: { cookie: supplierAgain.cookie } });
    const goneMlAfter = await ask(port2, "/api/listings?kind=mylists&deleted=1",
      { headers: { cookie: supplierAgain.cookie } });
    const goneMlRead = await ask(port2, "/api/listings?kind=mylists&id=" +
      encodeURIComponent(goneMlId), { headers: { cookie: supplierAgain.cookie } });
    ok("pg-flow: the deleted listing and the deleted saved list read back after the restart and the deleted list is not read directly",
      goneLstAfter.status === 200 && goneLstAfter.body.listing.id === goneLstId &&
      goneLstAfter.body.listing.status === "deleted" &&
      goneMlAfter.status === 200 && goneMlAfter.body.deleted === true &&
      goneMlAfter.body.myLists.some(function (one) {
        return one && one.id === goneMlId && one.deleted === true && one.count === 1;
      }) &&
      goneMlRead.status === 404,
      JSON.stringify([goneLstAfter.status, goneLstAfter.body && goneLstAfter.body.listing &&
        goneLstAfter.body.listing.status, goneMlAfter.status,
        goneMlRead.status]).slice(0, 240));
    const goneRestore = await ask(port2, "/api/listings", { method: "POST",
      headers: headers(supplierAgain.cookie),
      body: JSON.stringify({ action: "restore", id: goneLstId }) });
    const goneMlRestore = await ask(port2, "/api/listings", { method: "POST",
      headers: headers(supplierAgain.cookie),
      body: JSON.stringify({ action: "list-restore", id: goneMlId }) });
    const goneMlBack = await ask(port2, "/api/listings?kind=mylists&id=" +
      encodeURIComponent(goneMlId), { headers: { cookie: supplierAgain.cookie } });
    ok("pg-flow: the deleted listing and the deleted saved list restore after the restart",
      goneRestore.status === 200 && goneRestore.body.listing.status === "draft" &&
      goneMlRestore.status === 200 && goneMlRestore.body.myList.deleted === false &&
      goneMlBack.status === 200 && goneMlBack.body.myList.items.length === 1,
      JSON.stringify([goneRestore.status, goneRestore.body && goneRestore.body.listing &&
        goneRestore.body.listing.status, goneMlRestore.status,
        goneMlBack.body && goneMlBack.body.myList &&
        goneMlBack.body.myList.items.length]).slice(0, 200));
    const lstAudit = await ask(port2, "/api/audit?limit=400",
      { headers: { cookie: owner2.cookie } });
    const lstTrail = (lstAudit.body && lstAudit.body.trail) || [];
    ok("pg-flow: the audit trail keeps the listing's and the saved list's lines after the restart",
      lstAudit.status === 200 &&
      lstTrail.some(function (one) { return one.action === "listing.create" && one.recordId === lstId; }) &&
      lstTrail.some(function (one) { return one.action === "listing.publish" && one.recordId === lstId; }) &&
      lstTrail.some(function (one) { return one.action === "mylist.create" && one.recordId === mlId; }) &&
      lstTrail.some(function (one) { return one.action === "mylist.add" && one.recordId === mlId; }),
      JSON.stringify([lstAudit.status, lstTrail.length]).slice(0, 120));

    const supRoster = await ask(port2, "/api/accounts",
      { headers: { cookie: supplierAgain.cookie } });
    const supLedger = await ask(port2, "/api/collections?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supplierAgain.cookie } });
    const supReady = await ask(port2, "/api/pilot-readiness",
      { headers: { cookie: supplierAgain.cookie } });
    const supDocs = await ask(port2, "/api/documents?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supplierAgain.cookie } });
    const supNewCase = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(supplierAgain.cookie),
      body: JSON.stringify({ product: "Walnuts", qty: 1 }) });
    ok("pg-flow: the supplier is refused the roster, the money, the readiness, the documents and opening a case",
      supRoster.status === 403 && supLedger.status === 403 && supReady.status === 403 &&
      supDocs.status === 403 && supNewCase.status === 403,
      JSON.stringify([supRoster.status, supLedger.status, supReady.status,
        supDocs.status, supNewCase.status]).slice(0, 220));

    const supShip = await ask(port2, "/api/logistics?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: supplierAgain.cookie } });
    ok("pg-flow: the supplier reads only the shipments of its own deal",
      supShip.status === 200 && (supShip.body.shipments || []).length === 1 &&
      supShip.body.shipments[0].id === shipId,
      JSON.stringify([supShip.status,
        (supShip.body && (supShip.body.shipments || []).length)]).slice(0, 180));

    /* The answers of the file are read by the owner's queue (above) and by the
       supplier on its own file; the queue itself is refused to the supplier,
       whose role has no `intake:read`. */
    const supOwnFile = await ask(port2, "/api/supplier-file",
      { headers: { cookie: supplierAgain.cookie } });
    const supIntake = await ask(port2, "/api/intake",
      { headers: { cookie: supplierAgain.cookie } });
    ok("pg-flow: the supplier reads its own answer on its own file and is refused the owner's queue of answers",
      supOwnFile.status === 200 && supOwnFile.body.file &&
      supOwnFile.body.file.id === fileRow.id &&
      Array.isArray(supOwnFile.body.file.answers) &&
      supOwnFile.body.file.answers.length === 1 &&
      supOwnFile.body.file.answers[0].text === "The certificate is attached" &&
      supIntake.status === 403,
      JSON.stringify([supOwnFile.status, supIntake.status,
        supOwnFile.body && supOwnFile.body.file &&
        (supOwnFile.body.file.answers || []).length]).slice(0, 220));

    const salesRoster = await ask(port2, "/api/accounts",
      { headers: { cookie: sales.cookie } });
    const salesServices = await ask(port2, "/api/services",
      { headers: { cookie: sales.cookie } });
    const salesReports = await ask(port2, "/api/report", { headers: { cookie: sales.cookie } });
    ok("pg-flow: the sales account is refused the roster and reads its own services and report",
      salesRoster.status === 403 && salesServices.status === 200 &&
      salesReports.status === 200,
      JSON.stringify([salesRoster.status, salesServices.status,
        salesReports.status]).slice(0, 180));

    const crossArchive = await ask(port2, "/api/contracts", { method: "POST",
      headers: headers(sales.cookie),
      body: JSON.stringify({ action: "archive", id: ctrId, reason: "not mine to archive" }) });
    ok("pg-flow: another account cannot archive a contract that is not its own",
      crossArchive.status === 403 || crossArchive.status === 404,
      "status " + crossArchive.status);

    /* A scoped account does not open a reverse auction on another account's
       request and buyer: the action is refused before anything is written, and
       the one auction of that request is still its own row in the table. */
    const salesAuction = await ask(port2, "/api/action", { method: "POST",
      headers: headers(sales.cookie),
      body: JSON.stringify({ type: "auction-create", rfqId: auctionRfqId,
        buyerId: auctionBuyer.id, currency: "USD", qty: "500", unit: "kg",
        minutes: "60" }) });
    const salesAuctionRows = await pool.query(
      "select count(*)::int as n from auctions where rfq_id = $1", [auctionRfqId]);
    ok("pg-flow: a sales account cannot open an auction on another account's request and no auction is written",
      salesAuction.status === 403 &&
      String((salesAuction.body && salesAuction.body.error) || "")
        .indexOf("auction-create") >= 0 &&
      salesAuctionRows.rows[0].n === 1,
      JSON.stringify([salesAuction.status,
        salesAuction.body && salesAuction.body.error,
        salesAuctionRows.rows[0].n]).slice(0, 220));

    const anon = await ask(port2, "/api/requests");
    const anonReadiness = await ask(port2, "/api/pilot-readiness");
    ok("pg-flow: an anonymous caller is refused the records and the readiness reading",
      anon.status === 401 && anonReadiness.status === 401,
      JSON.stringify([anon.status, anonReadiness.status]).slice(0, 140));

    /* ---- 12b. The scoped company lists across a real second restart: the
       company registry, the shipments, the meetings and the duplicate check
       read and change their own account's rows only, and two accounts with the
       same display name stay apart after the process ends and starts again. ---- */
    const salesCtr = await ask(port2, "/api/contracts?id=" + encodeURIComponent(ctrId),
      { headers: { cookie: sales.cookie } });
    const salesCtrList = await ask(port2, "/api/contracts", { headers: { cookie: sales.cookie } });
    const supCtr = await ask(port2, "/api/contracts?id=" + encodeURIComponent(ctrId),
      { headers: { cookie: supplierAgain.cookie } });
    ok("pg-flow: the contract reads back for its own supplier and is refused to another account and left out of its list",
      salesCtr.status === 403 && salesCtrList.status === 200 &&
      (salesCtrList.body.contracts || []).length === 0 &&
      supCtr.status === 200 && supCtr.body.contract.id === ctrId,
      JSON.stringify([salesCtr.status, salesCtrList.status,
        (salesCtrList.body && salesCtrList.body.contracts || []).length,
        supCtr.status]).slice(0, 200));
    const sameA = await inviteAndSignIn(port2, owner2.cookie, "Same Name Sales",
      "pgflow.same.a@irx.test", "sales");
    const sameB = await inviteAndSignIn(port2, owner2.cookie, "Same Name Sales",
      "pgflow.same.b@irx.test", "sales");
    const sameAId = String((sameA.signed && sameA.signed.body && sameA.signed.body.account &&
      sameA.signed.body.account.id) || "");
    const sameBId = String((sameB.signed && sameB.signed.body && sameB.signed.body.account &&
      sameB.signed.body.account.id) || "");
    ok("pg-flow: two accounts with the same display name sign in with their own ids",
      sameA.invited.status === 200 && sameA.accepted && sameA.accepted.status === 200 &&
      sameA.signed && sameA.signed.status === 200 &&
      sameB.invited.status === 200 && sameB.accepted && sameB.accepted.status === 200 &&
      sameB.signed && sameB.signed.status === 200 &&
      sameAId.indexOf("USR-") === 0 && sameBId.indexOf("USR-") === 0 &&
      sameAId !== sameBId && sameA.cookie !== sameB.cookie,
      JSON.stringify([sameAId, sameBId, sameA.invited.status,
        sameB.signed && sameB.signed.status]).slice(0, 200));
    if (!sameA.cookie || !sameB.cookie) return;
    const pgParty = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "PG Same Name Trading Co", country: "DE",
        contact: { name: "PG Same Contact", email: "pg.same.contact@irx.test" } }) });
    const pgPartyId = String((pgParty.body && pgParty.body.party && pgParty.body.party.id) || "");
    const pgCase = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 4, unit: "kg",
        currency: "USD", destCountry: "DE" }) });
    const pgCaseId = String((pgCase.body && pgCase.body.id) || "");
    const pgOffer = await ask(port2, "/api/action", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ type: "offer-create", caseId: pgCaseId, side: "buyer",
        price: "600", currency: "USD", incoterm: "CIF", readyDays: 3, transitDays: 10,
        requestId: "pg-same-offer-1" }) });
    const pgOfferId = String((pgOffer.body && pgOffer.body.id) || "");
    const pgDeal = await ask(port2, "/api/action", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ type: "deal-create", caseId: pgCaseId, offerId: pgOfferId,
        requestId: "pg-same-deal-1" }) });
    const pgDealId = String((pgDeal.body && pgDeal.body.id) || "");
    const pgLink = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ action: "link", id: pgPartyId, requestId: pgCaseId,
        dealId: pgDealId }) });
    const pgShipment = await ask(port2, "/api/logistics", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ action: "create", dealId: pgDealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: true }) });
    const pgShipmentId = String((pgShipment.body && pgShipment.body.shipment &&
      pgShipment.body.shipment.id) || "");
    const pgMeeting = await ask(port2, "/api/meetings", { method: "POST",
      headers: headers(sameA.cookie),
      body: JSON.stringify({ action: "create", title: "PG same-name room",
        startsAt: Date.now() + 5 * 86400000, timezone: "UTC",
        requestId: pgCaseId, dealId: pgDealId,
        participants: [{ name: "PG Guest", tz: "UTC" }] }) });
    const pgMeetingId = String((pgMeeting.body && pgMeeting.body.meeting &&
      pgMeeting.body.meeting.id) || "");
    ok("pg-flow: the same-named account registers its company, case, deal, shipment and meeting",
      pgParty.status === 200 && pgPartyId.indexOf("BUY-") === 0 &&
      (pgParty.body.party.accounts || []).indexOf(sameAId) >= 0 &&
      pgCase.status === 200 && pgCaseId.indexOf("REQ-") === 0 &&
      pgOffer.status === 200 && pgDeal.status === 200 && pgDealId.indexOf("DEAL-") === 0 &&
      pgLink.status === 200 && pgShipment.status === 200 &&
      pgShipmentId.indexOf("SHP-") === 0 &&
      pgMeeting.status === 200 && pgMeetingId.indexOf("MTG-") === 0,
      JSON.stringify([pgParty.status, pgCase.status, pgOffer.status, pgDeal.status,
        pgLink.status, pgShipment.status, pgMeeting.status]).slice(0, 240));
    const pgOtherParty = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(sameB.cookie),
      body: JSON.stringify({ action: "status", id: pgPartyId, status: "verified" }) });
    const pgOtherShip = await ask(port2, "/api/logistics", { method: "POST",
      headers: headers(sameB.cookie),
      body: JSON.stringify({ action: "create", dealId: pgDealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: true }) });
    const pgOtherMeet = await ask(port2, "/api/meetings", { method: "POST",
      headers: headers(sameB.cookie),
      body: JSON.stringify({ action: "cancel", id: pgMeetingId, reason: "not mine" }) });
    ok("pg-flow: another same-named account changes no company, no shipment and no meeting of the first",
      pgOtherParty.status === 403 && pgOtherShip.status === 403 && pgOtherMeet.status === 403,
      JSON.stringify([pgOtherParty.status, pgOtherShip.status, pgOtherMeet.status]).slice(0, 140));

    /* The process ends and starts again on the same database: nothing of these
       rows lives in the memory of the process that wrote them. */
    await stopServer(server2);
    server2 = null;
    await wait(800);
    server2 = await startServer(port2, URL_);
    ok("pg-flow: the server starts a second time on the same PostgreSQL",
      server2.up === true && server2.health && server2.health.storage === "postgres",
      JSON.stringify(server2.health || server2.log().slice(0, 200)).slice(0, 200));
    if (!server2.up) return;
    const owner3 = await login(port2, OWNER_EMAIL, OWNER_PASS);
    const sameA2 = await login(port2, "pgflow.same.a@irx.test", PASS);
    const sameB2 = await login(port2, "pgflow.same.b@irx.test", PASS);
    ok("pg-flow: the owner and both same-named accounts sign in again after the second restart",
      owner3.status === 200 && Boolean(owner3.cookie) &&
      sameA2.status === 200 && Boolean(sameA2.cookie) &&
      sameB2.status === 200 && Boolean(sameB2.cookie) &&
      String((sameA2.body && sameA2.body.account && sameA2.body.account.id) || "") === sameAId &&
      String((sameB2.body && sameB2.body.account && sameB2.body.account.id) || "") === sameBId,
      JSON.stringify([owner3.status, sameA2.status, sameB2.status]).slice(0, 140));
    /* The approved operating cost written before this second restart, and the
       statement over it, read back from the database by the new process. */
    const pgExpenseAfter = await ask(port2, "/api/expenses",
      { headers: { cookie: owner3.cookie } });
    const pgExpenseRow = ((pgExpenseAfter.body && pgExpenseAfter.body.items) || [])
      .filter(function (one) { return one && one.id === pgExpenseId; })[0] || {};
    const pgPnlAfter = await ask(port2, "/api/pnl?from=" + pgExpDay + "&to=" + pgExpDay,
      { headers: { cookie: owner3.cookie } });
    const pgPnlAfterUsd = ((pgPnlAfter.body && pgPnlAfter.body.currencies) || [])
      .filter(function (one) { return one.currency === "USD"; })[0] || {};
    ok("pg-flow: the approved operating cost and the profit statement read back after the second restart",
      pgExpenseAfter.status === 200 && pgExpenseAfter.body.storage === "postgres" &&
      pgExpenseRow.id === pgExpenseId && pgExpenseRow.status === "approved" &&
      pgExpenseRow.amount === 123400 && pgExpenseRow.category === "rent" &&
      pgExpenseRow.approvedBy === String((pgFinance.body && pgFinance.body.account &&
        pgFinance.body.account.id) || "") &&
      pgPnlAfter.status === 200 && pgPnlAfterUsd.operating >= 123400 &&
      pgPnlAfterUsd.ownerShare === pgPnlAfterUsd.netProfit,
      JSON.stringify([pgExpenseAfter.status, pgExpenseRow.id, pgExpenseRow.status,
        pgPnlAfterUsd.operating]).slice(0, 220));
    const pgAParties = await ask(port2, "/api/parties", { headers: { cookie: sameA2.cookie } });
    const pgBParties = await ask(port2, "/api/parties", { headers: { cookie: sameB2.cookie } });
    const pgARow = ((pgAParties.body && pgAParties.body.parties) || []).filter(function (one) {
      return one && one.id === pgPartyId;
    })[0] || {};
    ok("pg-flow: after the restart the company reads back for its own account alone, with its own links only",
      pgAParties.status === 200 && (pgAParties.body.parties || []).length === 1 &&
      pgARow.id === pgPartyId && pgARow.contact === null &&
      (pgARow.accounts || []).length === 1 && pgARow.accounts[0] === sameAId &&
      (pgARow.requests || []).indexOf(pgCaseId) >= 0 &&
      (pgARow.deals || []).indexOf(pgDealId) >= 0 &&
      pgBParties.status === 200 && (pgBParties.body.parties || []).length === 0,
      JSON.stringify([pgAParties.status,
        (pgAParties.body && pgAParties.body.parties || []).length,
        pgBParties.status,
        (pgBParties.body && pgBParties.body.parties || []).length]).slice(0, 200));
    const pgOtherAfter = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(sameB2.cookie),
      body: JSON.stringify({ action: "status", id: pgPartyId, status: "suspended",
        reason: "not mine" }) });
    const pgOwnAfter = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(sameA2.cookie),
      body: JSON.stringify({ action: "status", id: pgPartyId, status: "verified" }) });
    ok("pg-flow: after the restart another account still changes no field of the company and its own account does",
      pgOtherAfter.status === 403 && pgOwnAfter.status === 200 &&
      pgOwnAfter.body.party.status === "verified",
      JSON.stringify([pgOtherAfter.status, pgOwnAfter.status]).slice(0, 120));
    const pgShipsA = await ask(port2, "/api/logistics", { headers: { cookie: sameA2.cookie } });
    const pgShipsB = await ask(port2, "/api/logistics", { headers: { cookie: sameB2.cookie } });
    ok("pg-flow: after the restart the shipment reads back for its own account only and the same-named account reads none",
      pgShipsA.status === 200 && pgShipsA.body.scoped === true &&
      (pgShipsA.body.shipments || []).length === 1 &&
      pgShipsA.body.shipments[0].id === pgShipmentId &&
      pgShipsB.status === 200 && pgShipsB.body.scoped === true &&
      (pgShipsB.body.shipments || []).length === 0,
      JSON.stringify([pgShipsA.status,
        (pgShipsA.body && pgShipsA.body.shipments || []).length,
        pgShipsB.status,
        (pgShipsB.body && pgShipsB.body.shipments || []).length]).slice(0, 200));
    const pgShipOtherAfter = await ask(port2, "/api/logistics", { method: "POST",
      headers: headers(sameB2.cookie),
      body: JSON.stringify({ action: "event", id: pgShipmentId, code: "in_transit",
        simulated: false }) });
    const pgShipOwnAfter = await ask(port2, "/api/logistics", { method: "POST",
      headers: headers(sameA2.cookie),
      body: JSON.stringify({ action: "event", id: pgShipmentId, code: "in_transit",
        simulated: false }) });
    ok("pg-flow: after the restart the shipment's own account records the event and the other is refused",
      pgShipOtherAfter.status === 403 && pgShipOwnAfter.status === 200 &&
      pgShipOwnAfter.body.shipment.status === "in_transit",
      JSON.stringify([pgShipOtherAfter.status, pgShipOwnAfter.status]).slice(0, 120));
    const pgMeetA = await ask(port2, "/api/meetings", { headers: { cookie: sameA2.cookie } });
    const pgMeetB = await ask(port2, "/api/meetings", { headers: { cookie: sameB2.cookie } });
    const pgMeetBRead = await ask(port2, "/api/meetings?id=" + encodeURIComponent(pgMeetingId),
      { headers: { cookie: sameB2.cookie } });
    const pgMeetBAct = await ask(port2, "/api/meetings", { method: "POST",
      headers: headers(sameB2.cookie),
      body: JSON.stringify({ action: "cancel", id: pgMeetingId, reason: "not mine" }) });
    const pgMeetAAct = await ask(port2, "/api/meetings", { method: "POST",
      headers: headers(sameA2.cookie),
      body: JSON.stringify({ action: "cancel", id: pgMeetingId,
        reason: "closed after the restart" }) });
    ok("pg-flow: after the restart the meeting is read and changed by its own account alone",
      pgMeetA.status === 200 && (pgMeetA.body.meetings || []).some(function (one) {
        return one && one.id === pgMeetingId;
      }) &&
      pgMeetB.status === 200 && (pgMeetB.body.meetings || []).length === 0 &&
      pgMeetBRead.status === 403 && pgMeetBAct.status === 403 &&
      pgMeetAAct.status === 200 && pgMeetAAct.body.meeting.status === "cancelled",
      JSON.stringify([pgMeetA.status, pgMeetB.status, pgMeetBRead.status,
        pgMeetBAct.status, pgMeetAAct.status]).slice(0, 200));
    const pgDedupeB = await ask(port2, "/api/dedupe", { headers: { cookie: sameB2.cookie } });
    ok("pg-flow: the duplicate check of the same-named account with no rows of its own is empty after the restart",
      pgDedupeB.status === 200 && Array.isArray(pgDedupeB.body.groups) &&
      pgDedupeB.body.groups.length === 0, pgDedupeB.text.slice(0, 160));
    const pgMeta = await pool.query(
      "select key from meta where key = $1 or key = $2 or key = $3",
      ["irx:party:" + pgPartyId, "irx:meet:" + pgMeetingId, "irx:ship:" + pgShipmentId]);
    ok("pg-flow: the company, the meeting and the shipment are meta rows of this database after the second restart",
      pgMeta.rows.length === 3, pgMeta.rows.length + " of 3");

    /* ---- 12e. The registry of the representatives and their dashboard, the
       ownership of an introduction and its pages on PostgreSQL after the
       restart: a record with country, region and status, a filtered and paged
       list, the dashboard of one repId and the 403 of another, a
       representative's deal change refused (403), and one introduction
       approved once while two approvals claim it at the same moment ---- */
    const pgR80Rep = await ask(port2, "/api/reps", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "create", name: "PG Flow Rep Eighty",
        email: "pgflow.rep80@irx.test", country: "TR", region: "Anatolia" }) });
    const pgR80RepId = String((pgR80Rep.body && pgR80Rep.body.representative &&
      pgR80Rep.body.representative.id) || "");
    for (const pgR80Step of ["under_review", "approved", "active"]) {
      await ask(port2, "/api/reps", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "status", id: pgR80RepId, status: pgR80Step }) });
    }
    const pgR80Filter = await ask(port2, "/api/reps?country=TR&region=Anatolia&status=active" +
      "&q=" + encodeURIComponent("Rep Eighty"), { headers: { cookie: owner2.cookie } });
    const pgR80Page = await ask(port2, "/api/reps?limit=1&page=2",
      { headers: { cookie: owner2.cookie } });
    const pgR80BadStatus = await ask(port2, "/api/reps?status=sleeping",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the representative is a record with its country, region and status in this database, and the list narrows and pages",
      pgR80Rep.status === 200 && pgR80RepId.indexOf("REP-") === 0 &&
      pgR80Rep.body.representative.country === "TR" &&
      pgR80Rep.body.representative.region === "Anatolia" &&
      pgR80Filter.status === 200 && pgR80Filter.body.total === 1 &&
      pgR80Filter.body.representatives.length === 1 &&
      pgR80Filter.body.representatives[0].id === pgR80RepId &&
      pgR80Filter.body.representatives[0].active === true &&
      pgR80Page.status === 200 && pgR80Page.body.page === 2 &&
      pgR80Page.body.total >= 2 && pgR80Page.body.pages >= 2 &&
      pgR80Page.body.limit === 1 && pgR80Page.body.representatives.length === 1 &&
      pgR80BadStatus.status === 400,
      JSON.stringify([pgR80Rep.status, pgR80Filter.status,
        pgR80Filter.body && pgR80Filter.body.total,
        pgR80Page.body && pgR80Page.body.total,
        pgR80BadStatus.status]).slice(0, 220));
    const pgR80Dash = await ask(port2, "/api/rep-dashboard",
      { headers: { cookie: pgR79RepLogin.cookie } });
    const pgR80DashOther = await ask(port2, "/api/rep-dashboard?repId=" +
      encodeURIComponent(pgR80RepId), { headers: { cookie: pgR79RepLogin.cookie } });
    const pgR80DashOwner = await ask(port2, "/api/rep-dashboard?repId=" +
      encodeURIComponent(pgR79RepId), { headers: { cookie: owner2.cookie } });
    const pgR80DashNone = await ask(port2, "/api/rep-dashboard",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the dashboard of a representative reads its own record and its own introductions, and another repId is 403",
      pgR80Dash.status === 200 && pgR80Dash.body.ok === true &&
      pgR80Dash.body.scope === "own" && pgR80Dash.body.repId === pgR79RepId &&
      pgR80Dash.body.record && pgR80Dash.body.record.id === pgR79RepId &&
      pgR80Dash.body.record.country === "AE" &&
      pgR80Dash.body.introductions.some(function (one) {
        return one.dealId === dealId && one.side === "buyer" &&
          one.state === "payable" && one.minor === 3900;
      }) &&
      pgR80Dash.text.indexOf(pgR80RepId) === -1 &&
      pgR80DashOther.status === 403 && pgR80DashOther.body.permission === "records:own" &&
      pgR80DashOwner.status === 200 && pgR80DashOwner.body.scope === "all" &&
      pgR80DashOwner.body.repId === pgR79RepId &&
      pgR80DashNone.status === 400,
      JSON.stringify([pgR80Dash.status, pgR80DashOther.status,
        pgR80DashOwner.status, pgR80DashNone.status,
        pgR80Dash.body && pgR80Dash.body.counts]).slice(0, 240));
    const pgR80DealTry = await ask(port2, "/api/action", { method: "POST",
      headers: headers(pgR79RepLogin.cookie),
      body: JSON.stringify({ type: "deal-create", caseId: reqId, offerId: offerId,
        requestId: "pgflow-rep80-deal" }) });
    const pgR80DealRows = await pool.query(
      "select count(*)::int as n from deals where request_id = $1", [reqId]);
    ok("pg-flow: a representative changes no deal, and no deal row is written by its refused change",
      pgR80DealTry.status === 403 && pgR80DealTry.body.permission === "records:own" &&
      String(pgR80DealTry.body.error).indexOf("representative") >= 0 &&
      pgR80DealRows.rows[0].n === 1,
      JSON.stringify([pgR80DealTry.status, pgR80DealTry.body && pgR80DealTry.body.error,
        pgR80DealRows.rows[0] && pgR80DealRows.rows[0].n]).slice(0, 200));
    await ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "due", dealId: "DEAL-PG-R80-1", currency: "USD",
        due: 2000 }) });
    await ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-PG-R80-1", id: "PG80-1",
        amount: 2000, ref: "R-PG80-1" }) });
    const pgR80Attribution = { repId: pgR80RepId, side: "buyer",
      approvedAt: Date.now() - 9000, evidenced: true, agreedBp: 1500 };
    const pgR80Race = await Promise.all([
      ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: "DEAL-PG-R80-1",
          eventId: "PG80-1", attributions: [pgR80Attribution] }) }),
      ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: "DEAL-PG-R80-1",
          eventId: "PG80-1", attributions: [pgR80Attribution] }) })]);
    const pgR80RaceStatus = pgR80Race.map(function (one) { return one.status; }).sort();
    const pgR80Approvals = await pool.query(
      "select key from meta where key like $1", ["irx:reward-ok:DEAL-PG-R80-1:%"]);
    const pgR80Holds = await pool.query(
      "select key from meta where key like $1", ["irx:rewardhold:%"]);
    ok("pg-flow: two approvals of one income at the same moment: one is kept in the database and the other is 409",
      pgR80RaceStatus[0] === 200 && pgR80RaceStatus[1] === 409 &&
      pgR80Approvals.rows.length === 1 && pgR80Holds.rows.length === 0,
      JSON.stringify([pgR80RaceStatus, pgR80Approvals.rows.length,
        pgR80Holds.rows.length]).slice(0, 160));
    await ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "collect", dealId: "DEAL-PG-R80-1", id: "PG80-2",
        amount: 400, ref: "R-PG80-2" }) });
    const pgR80Twin = await ask(port2, "/api/collections", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: "DEAL-PG-R80-1",
        eventId: "PG80-2", attributions: [pgR80Attribution] }) });
    ok("pg-flow: the same introduction on the same deal and side twice is a duplicate (409)",
      pgR80Twin.status === 409 && pgR80Twin.body.duplicate === true &&
      String(pgR80Twin.body.error).indexOf("already approved") >= 0,
      pgR80Twin.text.slice(0, 160));
    const pgR80Party = await ask(port2, "/api/parties", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "PG Flow Reward Supply Co", country: "IR" }) });
    const pgR80PartyId = String((pgR80Party.body && pgR80Party.body.party &&
      pgR80Party.body.party.id) || "");
    for (const pgR80Deal of [["DEAL-PG-R80-2", "PG80-3"], ["DEAL-PG-R80-3", "PG80-4"]]) {
      await ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "due", dealId: pgR80Deal[0], currency: "USD",
          due: 900 }) });
      await ask(port2, "/api/collections", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "collect", dealId: pgR80Deal[0], id: pgR80Deal[1],
          amount: 900, ref: "R-" + pgR80Deal[1] }) });
    }
    const pgR80Owned = await ask(port2, "/api/collections", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: "DEAL-PG-R80-2",
        eventId: "PG80-3", attributions: [{ repId: pgR80RepId, side: "supplier",
          approvedAt: Date.now() - 9000, evidenced: true, partyId: pgR80PartyId }] }) });
    const pgR80Stolen = await ask(port2, "/api/collections", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "reward-approve", agreedBp: 1500, dealId: "DEAL-PG-R80-3",
        eventId: "PG80-4", attributions: [{ repId: pgR79RepId, side: "supplier",
          approvedAt: Date.now() - 9000, evidenced: true, partyId: pgR80PartyId }] }) });
    const pgR80Conflict = await pool.query(
      "select count(*)::int as n from audit_event where action = $1 and record_id = $2",
      ["reward.conflict", "DEAL-PG-R80-3"]);
    const pgR80Meta = await pool.query(
      "select key from meta where key like $1", ["irx:reward-ok:DEAL-PG-R80-%"]);
    ok("pg-flow: a company on one side belongs to one representative, the conflict is 409 and its line is in the audit table",
      pgR80Party.status === 200 && pgR80PartyId.indexOf("SUP-") === 0 &&
      pgR80Owned.status === 200 && pgR80Owned.body.ok === true &&
      pgR80Stolen.status === 409 && pgR80Stolen.body.ownership === true &&
      String(pgR80Stolen.body.error).indexOf("another representative") >= 0 &&
      pgR80Conflict.rows[0].n >= 1 && pgR80Meta.rows.length === 2,
      JSON.stringify([pgR80Party.status, pgR80Owned.status, pgR80Stolen.status,
        pgR80Conflict.rows[0] && pgR80Conflict.rows[0].n,
        pgR80Meta.rows.length]).slice(0, 220));

    /* ---- 12f. The marketing of a representative after the restart: the
       campaign and its cost written before the restart are read back from the
       database, a second representative's campaign and invitation are added
       for its own local market, the aliases are listed publicly with no direct
       contact, and the Scope keeps each representative to its own. ---- */
    const pgR80Campaign = await ask(port2, "/api/rep-marketing", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "create", repId: pgR80RepId,
        title: "PG flow Gulf campaign", channel: "event", country: "TR",
        region: "Anatolia", product: "Pistachios" }) });
    const pgR80CampaignId = String((pgR80Campaign.body && pgR80Campaign.body.campaign &&
      pgR80Campaign.body.campaign.id) || "");
    const pgR80Cost = await ask(port2, "/api/rep-marketing", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "cost", repId: pgR80RepId,
        campaignId: pgR80CampaignId, amount: 1200,
        currency: "EUR", day: "2026-12-24", reference: "PG flow print" }) });
    const pgR80Invite = await ask(port2, "/api/rep-marketing", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "invite", repId: pgR80RepId, campaignId: pgR80CampaignId,
        country: "TR", region: "Anatolia", product: "Pistachios",
        company: "PG Gulf Local Co", contact: "PG Gulf Buyer",
        email: "pg.gulf.buyer@irx.test", phone: "+90 555 000 1234",
        alias: "PG Gulf Local Partner", note: "the local market after the restart" }) });
    const pgR80InviteId = String((pgR80Invite.body && pgR80Invite.body.invitation &&
      pgR80Invite.body.invitation.id) || "");
    const pgR80Foreign = await ask(port2, "/api/rep-marketing", { method: "POST",
      headers: headers(pgR79RepLogin.cookie),
      body: JSON.stringify({ action: "create", title: "PG rep names another",
        channel: "referral", country: "AE", repId: pgR80RepId }) });
    const pgR80OwnCampaign = await ask(port2, "/api/rep-marketing", { method: "POST",
      headers: headers(pgR79RepLogin.cookie),
      body: JSON.stringify({ action: "create", title: "PG rep own campaign",
        channel: "social", country: "AE", region: "Gulf", product: "Pistachios" }) });
    const pgR80OwnCampaignId = String((pgR80OwnCampaign.body && pgR80OwnCampaign.body.campaign &&
      pgR80OwnCampaign.body.campaign.id) || "");
    const pgR80OwnList = await ask(port2, "/api/rep-marketing",
      { headers: { cookie: pgR79RepLogin.cookie } });
    const pgR80OwnOther = await ask(port2, "/api/rep-marketing?repId=" +
      encodeURIComponent(pgR80RepId), { headers: { cookie: pgR79RepLogin.cookie } });
    const pgR80OwnerList = await ask(port2, "/api/rep-marketing?repId=" +
      encodeURIComponent(pgR79RepId), { headers: { cookie: owner2.cookie } });
    const pgR80OwnerGulf = await ask(port2, "/api/rep-marketing?repId=" +
      encodeURIComponent(pgR80RepId), { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the marketing before the restart reads back from the database after it, and each representative records its own only",
      pgR80Campaign.status === 200 && pgR80CampaignId.indexOf("CMP-") === 0 &&
      pgR80Cost.status === 200 && pgR80Cost.body.campaign.costCount === 1 &&
      pgR80Invite.status === 200 && pgR80InviteId.indexOf("RMI-") === 0 &&
      pgR80Foreign.status === 403 && pgR80Foreign.body.permission === "records:own" &&
      pgR80OwnCampaign.status === 200 && pgR80OwnCampaignId.indexOf("CMP-") === 0 &&
      pgR80OwnList.status === 200 && pgR80OwnList.body.ok === true &&
      pgR80OwnList.body.scope === "own" && pgR80OwnList.body.repId === pgR79RepId &&
      pgR80OwnList.body.campaigns.length === 2 &&
      pgR80OwnList.body.campaigns.some(function (one) {
        return one.id === pgR79CampaignId && one.totals.length === 1 &&
          one.totals[0].currency === "USD" && one.totals[0].amount === 2500;
      }) &&
      pgR80OwnList.body.invites.some(function (one) {
        return one.id === pgR79InviteId && one.alias === "PG Local Partner";
      }) &&
      pgR80OwnList.text.indexOf(pgR80CampaignId) === -1 &&
      pgR80OwnList.text.indexOf("PG flow Gulf campaign") === -1 &&
      pgR80OwnList.text.indexOf(pgR80RepId) === -1 &&
      pgR80OwnOther.status === 403 && pgR80OwnOther.body.permission === "records:own" &&
      pgR80OwnerList.status === 200 && pgR80OwnerList.body.scope === "all" &&
      pgR80OwnerList.body.repId === pgR79RepId &&
      pgR80OwnerList.body.campaigns.length === 2 &&
      pgR80OwnerGulf.status === 200 && pgR80OwnerGulf.body.campaigns.length === 1 &&
      pgR80OwnerGulf.body.campaigns[0].id === pgR80CampaignId &&
      pgR80OwnerGulf.body.campaigns[0].totals.length === 1 &&
      pgR80OwnerGulf.body.campaigns[0].totals[0].currency === "EUR" &&
      pgR80OwnerGulf.body.campaigns[0].totals[0].amount === 1200 &&
      pgR80OwnerGulf.body.invites.length === 1 &&
      pgR80OwnerGulf.body.invites[0].id === pgR80InviteId,
      JSON.stringify([pgR80Campaign.status, pgR80OwnCampaign.status,
        pgR80OwnList.status, pgR80OwnList.body && pgR80OwnList.body.campaigns &&
        pgR80OwnList.body.campaigns.length, pgR80OwnOther.status,
        pgR80OwnerGulf.status, pgR80OwnerGulf.body && pgR80OwnerGulf.body.campaigns &&
        pgR80OwnerGulf.body.campaigns.length,
        pgR80OwnCampaign.body && pgR80OwnCampaign.body.error]).slice(0, 280));
    const pgR80PublicTR = await ask(port2, "/api/public/rep-invites?country=TR");
    const pgR80PublicAE = await ask(port2, "/api/public/rep-invites?country=AE");
    ok("pg-flow: the public list after the restart shows the alias only, with no company, contact, email, phone, repId or campaign",
      pgR80PublicTR.status === 200 && pgR80PublicTR.body.count === 1 &&
      pgR80PublicTR.text.indexOf("PG Gulf Local Partner") >= 0 &&
      pgR80PublicTR.text.indexOf("PG Gulf Local Co") === -1 &&
      pgR80PublicTR.text.indexOf("PG Gulf Buyer") === -1 &&
      pgR80PublicTR.text.indexOf("pg.gulf.buyer@irx.test") === -1 &&
      pgR80PublicTR.text.indexOf("+90 555 000 1234") === -1 &&
      pgR80PublicTR.text.indexOf(pgR80RepId) === -1 &&
      pgR80PublicTR.text.indexOf("PG flow Gulf campaign") === -1 &&
      pgR80PublicAE.status === 200 && pgR80PublicAE.body.count === 1 &&
      pgR80PublicAE.text.indexOf("PG Local Partner") >= 0 &&
      pgR80PublicAE.text.indexOf("PG Local Company") === -1 &&
      pgR80PublicAE.text.indexOf("PG Local Buyer") === -1 &&
      pgR80PublicAE.text.indexOf("pg.local.buyer@irx.test") === -1 &&
      pgR80PublicAE.text.indexOf("+971 50 000 1234") === -1 &&
      pgR80PublicAE.text.indexOf(pgR79RepId) === -1 &&
      pgR80PublicAE.text.indexOf("PG flow local campaign") === -1 &&
      pgR80PublicTR.body.items.every(function (one) {
        return Object.keys(one).sort().join(",") === "alias,at,country,id,product,region,status";
      }),
      JSON.stringify([pgR80PublicTR.status, pgR80PublicTR.body && pgR80PublicTR.body.count,
        pgR80PublicAE.status, pgR80PublicAE.body && pgR80PublicAE.body.count,
        pgR80PublicTR.text.slice(0, 120)]).slice(0, 240));
    /* ---- 12g. The internal discovery engine after the restart: the company
       and the case written before it are read back from the database, the
       company fits the need, and a scoped account is refused the engine. ---- */
    const pgR81Need = await ask(port2, "/api/discovery?kind=supplier&country=IR&product=" +
      encodeURIComponent("Pistachio kernels") + "&path=export",
      { headers: { cookie: owner2.cookie } });
    const pgR81NeedCand = ((pgR81Need.body && pgR81Need.body.candidates) || []).filter(function (one) {
      return one && one.partyId === pgR79ToolPartyId;
    })[0] || null;
    const pgR81Party = await ask(port2, "/api/discovery?party=" +
      encodeURIComponent(pgR79ToolPartyId), { headers: { cookie: owner2.cookie } });
    const pgR81PartyOpp = ((pgR81Party.body && pgR81Party.body.opportunities) || []).filter(function (one) {
      return one && one.id === reqId;
    })[0] || null;
    const pgR81Scoped = await ask(port2, "/api/discovery?kind=supplier",
      { headers: { cookie: pgR79RepLogin.cookie } });
    ok("pg-flow: after the restart the discovery engine reads the company and the open case back from the database",
      pgR81Need.status === 200 && pgR81Need.body.mode === "need" &&
      Boolean(pgR81NeedCand) && pgR81NeedCand.score >= 50 &&
      String(pgR81NeedCand.reasons.join(" | ")).indexOf("the company carries the product asked for") >= 0 &&
      pgR81Party.status === 200 && pgR81Party.body.mode === "party" &&
      Boolean(pgR81PartyOpp) && pgR81PartyOpp.kind === "case" &&
      pgR81Scoped.status === 403,
      JSON.stringify([pgR81Need.status, pgR81Party.status, pgR81Scoped.status,
        pgR81NeedCand && pgR81NeedCand.score, pgR81PartyOpp && pgR81PartyOpp.score]).slice(0, 200));
    const pgR80Rows = await pool.query(
      "select key from meta where key like $1 or key like $2",
      ["irx:repcampaign:%", "irx:repinvite:%"]);
    const pgR80AuditRows = await pool.query(
      "select action, record_table, actor, role, source, record_id from audit_event" +
        " where action like $1", ["marketing.%"]);
    ok("pg-flow: the campaigns, their costs and the invitations are meta rows and every one has its audit row in the database",
      pgR80Rows.rows.length >= 4 &&
      pgR80Rows.rows.some(function (row) { return row.key === "irx:repcampaign:" + pgR79CampaignId; }) &&
      pgR80Rows.rows.some(function (row) { return row.key === "irx:repinvite:" + pgR79InviteId; }) &&
      pgR80Rows.rows.some(function (row) { return row.key === "irx:repcampaign:" + pgR80CampaignId; }) &&
      pgR80Rows.rows.some(function (row) { return row.key === "irx:repinvite:" + pgR80InviteId; }) &&
      pgR80AuditRows.rows.some(function (one) {
        return one.action === "marketing.create" && one.record_table === "rep_campaigns" &&
          one.record_id === pgR79CampaignId && one.source === "marketing" &&
          one.role === "sales";
      }) &&
      pgR80AuditRows.rows.some(function (one) {
        return one.action === "marketing.cost" && one.record_table === "rep_campaigns" &&
          one.record_id === pgR79CampaignId && one.source === "marketing";
      }) &&
      pgR80AuditRows.rows.some(function (one) {
        return one.action === "marketing.invite" && one.record_table === "rep_invites" &&
          one.record_id === pgR79InviteId && one.source === "marketing" &&
          one.role === "sales";
      }),
      JSON.stringify([pgR80Rows.rows.length, pgR80AuditRows.rows.length,
        pgR80AuditRows.rows.slice(0, 3)]).slice(0, 240));

    /* ---- 12g. The banners of the site after the restart: the banner recorded
       before the restart is read back from the database with its owner, the
       public list shows it only at its own placement and on its own days, and
       its public words carry no note; removing it leaves the public list and
       is written in the audit table. ---- */
    const pgR83List = await ask(port2, "/api/banners", { headers: { cookie: owner2.cookie } });
    const pgR83Public = await ask(port2, "/api/public/banners?placement=home&day=2026-12-15");
    const pgR83Before = await ask(port2, "/api/public/banners?placement=home&day=2026-11-30");
    const pgR83AirRead = await ask(port2, "/api/public/banners?placement=air&day=2026-12-15");
    const pgR83Rows = await pool.query(
      "select key from meta where key like $1", ["irx:banner:%"]);
    ok("pg-flow: a banner recorded before the restart is read back from the database, its public list keeps its placement and its days, and its public words carry no note",
      pgR83List.status === 200 && pgR83List.body.ok === true &&
      pgR83List.body.count === 2 &&
      pgR83List.body.banners.some(function (one) {
        return one.id === pgR83HomeId && one.placement === "home" &&
          one.starts === "2026-12-01" && one.ends === "2026-12-31" &&
          one.owner === "USR-OWNER" && one.status === "active" &&
          one.note === "the banner before the restart";
      }) &&
      pgR83Public.status === 200 && pgR83Public.body.count === 1 &&
      pgR83Public.body.items[0].id === pgR83HomeId &&
      pgR83Public.body.items[0].title === "PG flow home banner" &&
      pgR83Public.text.indexOf("the banner before the restart") === -1 &&
      pgR83Public.text.indexOf("USR-OWNER") === -1 &&
      pgR83Before.status === 200 && pgR83Before.body.count === 0 &&
      pgR83AirRead.status === 200 && pgR83AirRead.body.count === 1 &&
      pgR83AirRead.body.items[0].id === pgR83AirId &&
      pgR83Rows.rows.some(function (row) { return row.key === "irx:banner:" + pgR83HomeId; }) &&
      pgR83Rows.rows.some(function (row) { return row.key === "irx:banner:" + pgR83AirId; }),
      JSON.stringify([pgR83List.status, pgR83List.body && pgR83List.body.count,
        pgR83Public.body && pgR83Public.body.count, pgR83Before.body && pgR83Before.body.count,
        pgR83AirRead.status, pgR83Rows.rows.length]).slice(0, 240));
    const pgR83Removed = await ask(port2, "/api/banners", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: pgR83HomeId }) });
    const pgR83Gone = await ask(port2, "/api/public/banners?placement=home&day=2026-12-15");
    const pgR83Audit = await pool.query(
      "select action, record_table, actor, role, source, record_id from audit_event" +
        " where action like $1", ["banner.%"]);
    ok("pg-flow: the owner takes the banner off, it leaves the public list, and the recording and the removal are audit rows",
      pgR83Removed.status === 200 && pgR83Removed.body.ok === true &&
      pgR83Gone.status === 200 && pgR83Gone.body.count === 0 &&
      pgR83Audit.rows.some(function (one) {
        return one.action === "banner.create" && one.record_id === pgR83HomeId &&
          one.record_table === "banners" && one.source === "banner" &&
          one.actor === "USR-OWNER" && one.role === "owner";
      }) &&
      pgR83Audit.rows.some(function (one) {
        return one.action === "banner.remove" && one.record_id === pgR83HomeId &&
          one.record_table === "banners" && one.source === "banner";
      }),
      JSON.stringify([pgR83Removed.status, pgR83Gone.body && pgR83Gone.body.count,
        pgR83Audit.rows.length]).slice(0, 200));
    await ask(port2, "/api/banners", { method: "POST", headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: pgR83AirId }) });

    /* ---- 12h. The saved discovery follow-ups after the restart: the suggestion
       saved before it is read back from the database with its note and its
       day, saved a second time it is the same row, a scoped account changes
       nothing, and the owner takes it off: the removal is an audit row. ---- */
    const pgR86List = await ask(port2, "/api/discovery-saves",
      { headers: { cookie: owner2.cookie } });
    const pgR86Rows = await pool.query(
      "select key from meta where key like $1", ["irx:dsv:%"]);
    const pgR86ScopedSave = await ask(port2, "/api/discovery-saves", { method: "POST",
      headers: headers(pgR79RepLogin.cookie),
      body: JSON.stringify({ action: "save", kind: "party", refId: pgR79ToolPartyId,
        note: "a scoped account's note", day: "2026-03-01" }) });
    const pgR86Twin = await ask(port2, "/api/discovery-saves", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "save", kind: "party", refId: pgR79ToolPartyId,
        note: "a second note", day: "2026-04-01" }) });
    ok("pg-flow: the saved discovery suggestion is read back from the database after the restart, unique, and a scoped account is refused",
      pgR86List.status === 200 && pgR86List.body.ok === true &&
      pgR86List.body.count === 1 &&
      pgR86List.body.saves.some(function (one) {
        return one.id === pgR86SaveId && one.kind === "party" &&
          one.refId === pgR79ToolPartyId &&
          one.note === "the suggestion before the restart" &&
          one.day === "2026-03-01" && one.owner === "USR-OWNER" && one.status === "saved";
      }) &&
      pgR86List.text.indexOf('"contact"') === -1 &&
      pgR86List.text.indexOf('"email"') === -1 &&
      pgR86List.text.indexOf('"phone"') === -1 &&
      pgR86Rows.rows.some(function (row) { return row.key === "irx:dsv:" + pgR86SaveId; }) &&
      pgR86Twin.status === 409 && pgR86Twin.body.duplicate === true &&
      pgR86Twin.body.saved && pgR86Twin.body.saved.id === pgR86SaveId &&
      pgR86ScopedSave.status === 403,
      JSON.stringify([pgR86List.status, pgR86List.body && pgR86List.body.count,
        pgR86Twin.status, pgR86ScopedSave.status, pgR86Rows.rows.length]).slice(0, 220));
    const pgR86Removed = await ask(port2, "/api/discovery-saves", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: pgR86SaveId }) });
    const pgR86Gone = await ask(port2, "/api/discovery-saves",
      { headers: { cookie: owner2.cookie } });
    const pgR86MetaGone = await pool.query(
      "select key from meta where key = $1", ["irx:dsv:" + pgR86SaveId]);
    const pgR86Audit = await pool.query(
      "select action, record_table, actor, role, source, record_id from audit_event" +
        " where action like $1", ["discovery.%"]);
    ok("pg-flow: the owner takes the saved suggestion off after the restart, the row leaves meta and the list, and both acts are audit rows",
      pgR86Removed.status === 200 && pgR86Removed.body.ok === true &&
      pgR86Removed.body.id === pgR86SaveId &&
      pgR86Gone.status === 200 && pgR86Gone.body.count === 0 &&
      pgR86MetaGone.rows.length === 0 &&
      pgR86Audit.rows.some(function (one) {
        return one.action === "discovery.save" && one.record_id === pgR86SaveId &&
          one.record_table === "discovery_saves" && one.source === "discovery" &&
          one.actor === "USR-OWNER" && one.role === "owner";
      }) &&
      pgR86Audit.rows.some(function (one) {
        return one.action === "discovery.unsave" && one.record_id === pgR86SaveId &&
          one.record_table === "discovery_saves" && one.source === "discovery";
      }),
      JSON.stringify([pgR86Removed.status, pgR86Gone.body && pgR86Gone.body.count,
        pgR86MetaGone.rows.length, pgR86Audit.rows.length]).slice(0, 200));

    /* ---- 12i. The periodic discovery report after the restart: the engine's
       reading of the cases of the range is read back from the database — the
       needs, the candidates and the gaps counted by country, product and the
       trade path with no identity in the answer, and its CSV is a file ---- */
    const pgR87From = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const pgR87To = new Date(Date.now()).toISOString().slice(0, 10);
    const pgR87Read = await ask(port2, "/api/discovery-report?from=" + pgR87From +
      "&to=" + pgR87To, { headers: { cookie: owner2.cookie } });
    const pgR87Row = ((pgR87Read.body && pgR87Read.body.rows) || []).filter(function (one) {
      return one && one.country === "DE" && one.product === "pistachio kernels" &&
        one.path === "export";
    })[0] || null;
    const pgR87Csv = await ask(port2, "/api/discovery-report?format=csv&from=" +
      pgR87From + "&to=" + pgR87To, { headers: { cookie: owner2.cookie } });
    const pgR87Bad = await ask(port2, "/api/discovery-report?from=" + pgR87To +
      "&to=" + pgR87From, { headers: { cookie: owner2.cookie } });
    const pgR87Anon = await ask(port2, "/api/discovery-report?from=" + pgR87From +
      "&to=" + pgR87To);
    ok("pg-flow: the periodic discovery report reads the needs of the range back from the database, its CSV is a file, and an invalid range is 400",
      pgR87Read.status === 200 && pgR87Read.body.ok === true &&
      pgR87Read.body.report === "discovery-period" &&
      pgR87Read.body.from === pgR87From && pgR87Read.body.to === pgR87To &&
      pgR87Read.body.days === 2 &&
      Boolean(pgR87Row) && pgR87Row.needs >= 1 && pgR87Row.candidates >= 1 &&
      pgR87Read.body.totals && pgR87Read.body.totals.needs >= pgR87Row.needs &&
      pgR87Read.text.indexOf('"partyId"') === -1 &&
      pgR87Read.text.indexOf('"caseId"') === -1 &&
      pgR87Read.text.indexOf('"company"') === -1 &&
      pgR87Read.text.indexOf(reqId) === -1 &&
      pgR87Csv.status === 200 &&
      String(pgR87Csv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      pgR87Csv.text.indexOf("country,product,path,needs,candidates,gaps") >= 0 &&
      pgR87Csv.text.indexOf("\nDE,pistachio kernels,export,") >= 0 &&
      pgR87Bad.status === 400 && pgR87Anon.status === 401,
      JSON.stringify([pgR87Read.status, pgR87Read.body && pgR87Read.body.totals,
        pgR87Row, pgR87Csv.status, pgR87Bad.status, pgR87Anon.status]).slice(0, 220));

    /* ---- 12j. The market gap alert for the local representative after the
       restart: a gap the discovery engine reads in a fresh country with an
       active representative and its account is queued as an internal
       notification and one outbox row on the internal channel — the rows are
       in the database, a second run of the day queues nothing, and the
       representative's account reads its own alert ---- */
    const pgR88Day = new Date().toISOString().slice(0, 10);
    const pgR88Case = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 3, unit: "t",
        path: "export", destCountry: "OM" }) });
    await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, unit: "t",
        path: "export", destCountry: "OM" }) });
    await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "export", destCountry: "OM" }) });
    const pgR88Rep = await ask(port2, "/api/reps", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "create", name: "PG Flow Gap Rep",
        email: "pgflow.gaprep@irx.test", country: "OM", region: "Gulf" }) });
    const pgR88RepId = String((pgR88Rep.body && pgR88Rep.body.representative &&
      pgR88Rep.body.representative.id) || "");
    for (const pgR88Step of ["under_review", "approved", "active"]) {
      await ask(port2, "/api/reps", { method: "POST", headers: headers(owner2.cookie),
        body: JSON.stringify({ action: "status", id: pgR88RepId, status: pgR88Step }) });
    }
    const pgR88Account = await inviteAndSignIn(port2, owner2.cookie,
      "PG Flow Gap Account", "pgflow.gapacct@irx.test", "sales",
      { repId: pgR88RepId }, "198.51.100.81");
    const pgR88AccountId = String((pgR88Account.invited && pgR88Account.invited.body &&
      pgR88Account.invited.body.account && pgR88Account.invited.body.account.id) || "");
    const pgR88Run = await ask(port2, "/api/rep-gap-alerts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ day: pgR88Day }) });
    const pgR88Made = ((pgR88Run.body && pgR88Run.body.notifications) || []).filter(function (one) {
      return one && one.accountId === pgR88AccountId;
    })[0] || null;
    const pgR88Again = await ask(port2, "/api/rep-gap-alerts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ day: pgR88Day }) });
    const pgR88OutRows = await pool.query(
      "select id, channel, to_ref, idempotency_key, body from outbox where idempotency_key = $1",
      [String((pgR88Made && pgR88Made.key) || "")]);
    const pgR88AlertRows = await pool.query(
      "select id, level, ref, done from alerts where id = $1",
      [String((pgR88Made && pgR88Made.alertId) || "")]);
    const pgR88State = await ask(port2, "/api/state",
      { headers: { cookie: pgR88Account.cookie || "" } });
    const pgR88Alerts = (pgR88State.body && pgR88State.body.data &&
      pgR88State.body.data.alerts) || [];
    ok("pg-flow: the market gap alert queues an internal notification and one outbox row after the restart, the rows are in the database, a second run queues nothing and the representative's account reads its own alert",
      pgR88Case.status === 200 && pgR88Rep.status === 200 &&
      pgR88RepId.indexOf("REP-") === 0 && pgR88AccountId.indexOf("USR-") === 0 &&
      pgR88Run.status === 200 && pgR88Run.body.ok === true &&
      pgR88Run.body.channel === "internal" && Boolean(pgR88Made) &&
      String(pgR88Made.alertId || "").indexOf("AL-") === 0 &&
      String(pgR88Made.outboxId || "").indexOf("OUT-") === 0 &&
      pgR88OutRows.rows.length === 1 &&
      pgR88OutRows.rows[0].channel === "internal" &&
      pgR88OutRows.rows[0].to_ref === pgR88AccountId &&
      pgR88OutRows.rows[0].idempotency_key === pgR88Made.key &&
      String(pgR88OutRows.rows[0].body || "").indexOf("@") === -1 &&
      pgR88AlertRows.rows.length === 1 &&
      pgR88AlertRows.rows[0].level === "info" &&
      pgR88AlertRows.rows[0].ref === "gap:OM:export:" + pgR88Day &&
      pgR88AlertRows.rows[0].done === false &&
      pgR88Alerts.some(function (one) {
        return one && one.id === pgR88Made.alertId && one.channel === "internal" &&
          one.ownerId === pgR88AccountId;
      }) &&
      pgR88Again.status === 200 && pgR88Again.body.queued === 0 &&
      pgR88Again.body.repeated >= 1,
      JSON.stringify([pgR88Case.status, pgR88Rep.status, pgR88Run.status,
        pgR88Made, pgR88OutRows.rows.length, pgR88AlertRows.rows.length,
        pgR88Again.body && pgR88Again.body.queued]).slice(0, 240));

    /* ---- 12k. The local market watch list after the restart: the market put
       on before it is read back from the database with the discovery engine's
       gap and the demand of the DE/export cases, with no new demand and no
       identity; a case opened now is new demand, a new reading replaces the
       previous one, and the owner takes the market off with its reason: the
       row leaves meta and the list, and the removal is an audit row ---- */
    const pgR89List = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR89Row = ((pgR89List.body && pgR89List.body.watches) || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const pgR89Meta = await pool.query(
      "select key from meta where key = $1", ["irx:watch:" + pgR89WatchId]);
    ok("pg-flow: the market on the watch list is read back from the database after the restart with the engine's gap and no new demand, and no identity",
      pgR89List.status === 200 && pgR89List.body.ok === true &&
      pgR89List.body.count === 1 && Boolean(pgR89Row) &&
      pgR89Row.id === pgR89WatchId && pgR89Row.new.cases === 0 &&
      pgR89Row.demand.cases >= 2 &&
      pgR89Row.previous.cases === pgR89Row.demand.cases &&
      pgR89Row.gap && pgR89Row.gap.side === "buyer" &&
      Array.isArray(pgR89Row.reasons) && pgR89Row.reasons.length >= 1 &&
      pgR89List.text.indexOf('"partyId"') === -1 &&
      pgR89List.text.indexOf('"caseId"') === -1 &&
      pgR89List.text.indexOf('"company"') === -1 &&
      pgR89Meta.rows.length === 1,
      JSON.stringify([pgR89List.status, pgR89List.body && pgR89List.body.count,
        pgR89Row && pgR89Row.demand, pgR89Row && pgR89Row.new,
        pgR89Meta.rows.length]).slice(0, 240));
    const pgR89NewCase = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, unit: "t",
        path: "export", destCountry: "DE" }) });
    const pgR89NewList = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR89NewRow = ((pgR89NewList.body && pgR89NewList.body.watches) || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const pgR89Read = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "read", id: pgR89WatchId }) });
    const pgR89AfterList = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR89AfterRow = ((pgR89AfterList.body && pgR89AfterList.body.watches) || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    ok("pg-flow: a case opened after the restart is new demand on the watched market and a new reading replaces the previous one",
      pgR89NewCase.status === 200 && Boolean(pgR89NewRow) &&
      pgR89NewRow.new.cases === 1 && pgR89NewRow.new.qty === 2 &&
      pgR89Read.status === 200 && pgR89Read.body.ok === true &&
      pgR89Read.body.updated === 1 &&
      Array.isArray(pgR89Read.body.ids) && pgR89Read.body.ids[0] === pgR89WatchId &&
      Boolean(pgR89AfterRow) && pgR89AfterRow.new.cases === 0 &&
      pgR89AfterRow.previous.cases === pgR89NewRow.demand.cases,
      JSON.stringify([pgR89NewCase.status, pgR89NewRow && pgR89NewRow.new,
        pgR89Read.body && pgR89Read.body.updated,
        pgR89AfterRow && pgR89AfterRow.new]).slice(0, 240));

    /* ---- 12k2. The watch alert after the restart: the reading above found
       new demand in DE/export and queued an internal alert and an outbox row
       for the owner's account — the rows are in the database with the day's
       own key, no contact in the words and nothing sent; a second new demand
       in the same market on the same day is not queued again ---- */
    const pgR90Day = new Date().toISOString().slice(0, 10);
    const pgR90Key = "WATCH:" + pgR90Day + ":DE:export";
    const pgR90Made = ((pgR89Read.body && pgR89Read.body.alerts) || []).filter(function (one) {
      return one && one.key === pgR90Key;
    })[0] || null;
    const pgR90AlertRows = await pool.query(
      "select id, level, ref, done from alerts where id = $1",
      [String((pgR90Made && pgR90Made.alertId) || "")]);
    const pgR90OutRows = await pool.query(
      "select id, channel, to_ref, idempotency_key, body from outbox where idempotency_key = $1",
      [pgR90Key]);
    const pgR90OwnRows = await pool.query(
      "select value from meta where key = $1",
      ["irx:own:alerts:" + String((pgR90Made && pgR90Made.alertId) || "")]);
    const pgR90State = await ask(port2, "/api/state", { headers: { cookie: owner2.cookie } });
    const pgR90Alerts = (pgR90State.body && pgR90State.body.data &&
      pgR90State.body.data.alerts) || [];
    ok("pg-flow: the watch alert queues an internal alert and one outbox row for the owner's account after the restart, the rows are in the database, and nothing is sent",
      pgR89Read.status === 200 && Boolean(pgR90Made) &&
      String(pgR90Made.alertId || "").indexOf("AL-") === 0 &&
      String(pgR90Made.outboxId || "").indexOf("OUT-") === 0 &&
      pgR90Made.accountId === "USR-OWNER" && pgR90Made.country === "DE" &&
      pgR90Made.path === "export" && pgR90Made.watchId === pgR89WatchId &&
      pgR90AlertRows.rows.length === 1 &&
      pgR90AlertRows.rows[0].level === "info" &&
      pgR90AlertRows.rows[0].ref === "watch:DE:export:" + pgR90Day &&
      pgR90AlertRows.rows[0].done === false &&
      pgR90OwnRows.rows.length === 1 &&
      String(pgR90OwnRows.rows[0].value).indexOf("USR-OWNER") >= 0 &&
      pgR90OutRows.rows.length === 1 &&
      pgR90OutRows.rows[0].channel === "internal" &&
      pgR90OutRows.rows[0].to_ref === "USR-OWNER" &&
      pgR90OutRows.rows[0].idempotency_key === pgR90Key &&
      String(pgR90OutRows.rows[0].body || "").indexOf("DE / export") >= 0 &&
      String(pgR90OutRows.rows[0].body || "").indexOf("@") === -1 &&
      pgR90Alerts.some(function (one) {
        return one && one.id === pgR90Made.alertId && one.channel === "internal" &&
          one.ownerId === "USR-OWNER" && one.done === false;
      }),
      JSON.stringify([pgR90Made, pgR90AlertRows.rows.length, pgR90OutRows.rows.length,
        pgR90OwnRows.rows.length]).slice(0, 240));
    const pgR90Case = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "export", destCountry: "DE" }) });
    const pgR90Read = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "read", id: pgR89WatchId }) });
    const pgR90OutAgain = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key = $1", [pgR90Key]);
    const pgR90AlertAgain = await pool.query(
      "select count(*)::int as n from alerts where ref = $1",
      ["watch:DE:export:" + pgR90Day]);
    ok("pg-flow: a second new demand in the watched market on the same day is not queued again — one alert and one outbox row for the market on the day",
      pgR90Case.status === 200 && pgR90Read.status === 200 &&
      pgR90Read.body.ok === true && pgR90Read.body.updated === 1 &&
      Array.isArray(pgR90Read.body.alerts) && pgR90Read.body.alerts.length === 0 &&
      pgR90OutAgain.rows[0].n === 1 && pgR90AlertAgain.rows[0].n === 1,
      JSON.stringify([pgR90Case.status, pgR90Read.body && pgR90Read.body.alerts &&
        pgR90Read.body.alerts.length, pgR90OutAgain.rows[0].n,
        pgR90AlertAgain.rows[0].n]).slice(0, 240));

    /* ---- 12k3. The periodic watch summary after the restart: every market
       on the watch list for the day — the cases of the range that ask there,
       the quantity, the engine's gap now, the written reasons and the totals,
       as the numbers and as a CSV file; no buyer or case id is in the answer
       and an invalid range is 400 ---- */
    const pgR91Day = new Date().toISOString().slice(0, 10);
    const pgR91Read = await ask(port2, "/api/watch-summary?from=" + pgR91Day +
      "&to=" + pgR91Day, { headers: { cookie: owner2.cookie } });
    const pgR91Row = ((pgR91Read.body && pgR91Read.body.rows) || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const pgR91Totals = (pgR91Read.body && pgR91Read.body.totals) || {};
    const pgR91Csv = await ask(port2, "/api/watch-summary?format=csv&from=" + pgR91Day +
      "&to=" + pgR91Day, { headers: { cookie: owner2.cookie } });
    const pgR91Bad = await ask(port2, "/api/watch-summary?from=" + pgR91Day +
      "&to=2026-01-01", { headers: { cookie: owner2.cookie } });
    const pgR91Anon = await ask(port2, "/api/watch-summary?from=" + pgR91Day +
      "&to=" + pgR91Day);
    ok("pg-flow: the periodic watch summary reads every watched market after the restart with the cases of the range, the quantity, the gap now, the reasons, the totals and a CSV file, and no identity",
      pgR91Read.status === 200 && pgR91Read.body.ok === true &&
      pgR91Read.body.report === "watch-period" &&
      pgR91Read.body.from === pgR91Day && pgR91Read.body.days === 1 &&
      pgR91Read.body.rows.length === 1 && Boolean(pgR91Row) &&
      pgR91Row.newCases === 4 && pgR91Row.newQty === 26 &&
      pgR91Row.gap && pgR91Row.gap.side === "buyer" &&
      Array.isArray(pgR91Row.gap.missing) && pgR91Row.gap.missing.indexOf("listing") >= 0 &&
      Array.isArray(pgR91Row.reasons) &&
      pgR91Row.reasons.some(function (one) { return one.indexOf("4 new cases") >= 0; }) &&
      pgR91Totals.newCases === 4 && pgR91Totals.newQty === 26 &&
      pgR91Totals.gaps === 1 && pgR91Totals.rows === 1 &&
      pgR91Read.text.indexOf('"partyId"') === -1 &&
      pgR91Read.text.indexOf('"caseId"') === -1 &&
      pgR91Read.text.indexOf('"company"') === -1 &&
      pgR91Read.text.indexOf(reqId) === -1 &&
      pgR91Csv.status === 200 &&
      String(pgR91Csv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(pgR91Csv.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(pgR91Csv.headers.get("x-irx-rows") || "") === "1" &&
      pgR91Csv.text.indexOf("country,path,newCases,newQty,gap,missing") === 0 &&
      pgR91Csv.text.indexOf("\nDE,export,4,26,buyer,listing") >= 0 &&
      pgR91Csv.text.indexOf(reqId) === -1 &&
      pgR91Bad.status === 400 && pgR91Anon.status === 401,
      JSON.stringify([pgR91Read.status, pgR91Row && pgR91Row.newCases,
        pgR91Row && pgR91Row.newQty, pgR91Totals, pgR91Csv.status,
        pgR91Bad.status, pgR91Anon.status]).slice(0, 240));

    /* ---- 12k4. The export and the import of the watch list after the
       restart: the watched markets are a CSV file, and a text of markets —
       one a line — adds the new market with its previous reading, counts
       the existing one and leaves it on the list once; a bad line is 400
       naming its line and imports nothing ---- */
    const pgR92Csv = await ask(port2, "/api/watchlist?format=csv",
      { headers: { cookie: owner2.cookie } });
    const pgR92Bad = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "import", text: "DE,export\nGermany,export" }) });
    const pgR92Import = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "import",
        text: "country,path\nDE,export\nOM,export\nDE,export\n" }) });
    const pgR92ImportId = String(((pgR92Import.body && pgR92Import.body.ids) || [])[0] || "");
    const pgR92Meta = await pool.query(
      "select value from meta where key = $1", ["irx:watch:" + pgR92ImportId]);
    const pgR92List = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR92Row = ((pgR92List.body && pgR92List.body.watches) || []).filter(function (one) {
      return one && one.country === "OM" && one.path === "export";
    })[0] || null;
    const pgR92CsvAfter = await ask(port2, "/api/watchlist?format=csv",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the watch list exports as a CSV file after the restart, and an import adds the new market with its previous reading, counts the existing one, and a bad line is 400 naming its line",
      pgR92Csv.status === 200 &&
      String(pgR92Csv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(pgR92Csv.headers.get("x-irx-rows") || "") === "1" &&
      pgR92Csv.text.indexOf("country,path") === 0 &&
      pgR92Csv.text.indexOf("\nDE,export") >= 0 &&
      pgR92Bad.status === 400 && pgR92Bad.body.line === 2 &&
      String(pgR92Bad.body.error || "").indexOf("line 2") >= 0 &&
      pgR92Import.status === 200 && pgR92Import.body.ok === true &&
      pgR92Import.body.added === 1 && pgR92Import.body.existing === 2 &&
      pgR92ImportId.indexOf("WCH-") === 0 &&
      pgR92Meta.rows.length === 1 &&
      String(pgR92Meta.rows[0].value).indexOf('"cases":3') >= 0 &&
      String(pgR92Meta.rows[0].value).indexOf('"side":"buyer"') >= 0 &&
      pgR92List.status === 200 && pgR92List.body.count === 2 &&
      Boolean(pgR92Row) && pgR92Row.previous &&
      pgR92Row.previous.cases === 3 && pgR92Row.previous.qty === 6 &&
      pgR92CsvAfter.status === 200 &&
      String(pgR92CsvAfter.headers.get("x-irx-rows") || "") === "2" &&
      pgR92CsvAfter.text.indexOf("\nDE,export") >= 0 &&
      pgR92CsvAfter.text.indexOf("\nOM,export") >= 0,
      JSON.stringify([pgR92Csv.status, pgR92Bad.status,
        pgR92Import.body && pgR92Import.body.added,
        pgR92Import.body && pgR92Import.body.existing,
        pgR92List.body && pgR92List.body.count,
        pgR92Row && pgR92Row.previous && pgR92Row.previous.cases]).slice(0, 240));
    await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: pgR92ImportId,
        reason: "the import check is done" }) });

    /* ---- 12k5. The history of the readings of the watch after the
       restart: the readings taken since it was put on are kept in the
       market's own record and read back from the database — newest first,
       at most ten, the day, the cases and the quantity — and the list row
       gives the history beside its previous reading; taking the market off
       takes its history too ---- */
    const pgR93Day = new Date().toISOString().slice(0, 10);
    const pgR93Read = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "read", id: pgR89WatchId }) });
    const pgR93Meta = await pool.query(
      "select value from meta where key = $1", ["irx:watch:" + pgR89WatchId]);
    let pgR93Record = null;
    try {
      pgR93Record = JSON.parse(String((pgR93Meta.rows[0] || {}).value || "{}"));
    } catch (err) { pgR93Record = null; }
    const pgR93Hist = (pgR93Record && Array.isArray(pgR93Record.history))
      ? pgR93Record.history : [];
    const pgR93List = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR93Row = ((pgR93List.body && pgR93List.body.watches) || []).filter(function (one) {
      return one && one.id === pgR89WatchId;
    })[0] || null;
    const pgR93Rows = (pgR93Row && Array.isArray(pgR93Row.history))
      ? pgR93Row.history : [];
    ok("pg-flow: the history of the readings is kept in the market's own record and read back after the restart, newest first with the day, the cases and the quantity, and the list row gives it beside its previous reading",
      pgR93Read.status === 200 && pgR93Read.body.ok === true &&
      pgR93Read.body.updated === 1 &&
      pgR93Hist.length === 3 &&
      pgR93Hist[0].cases === 4 && pgR93Hist[0].qty === 26 &&
      pgR93Hist[1].cases === 3 && pgR93Hist[1].qty === 25 &&
      pgR93Hist[2].cases === 2 && pgR93Hist[2].qty === 23 &&
      pgR93Hist[0].day === pgR93Day && pgR93Hist[2].day === pgR93Day &&
      pgR93List.status === 200 && Boolean(pgR93Row) &&
      pgR93Rows.length === 3 && pgR93Rows[0].cases === 4 &&
      pgR93Rows[0].qty === 26 && pgR93Rows[0].day === pgR93Day &&
      pgR93Rows[2].cases === 2 && pgR93Rows[2].qty === 23 &&
      pgR93List.text.indexOf('"partyId"') === -1 &&
      pgR93List.text.indexOf('"caseId"') === -1 &&
      pgR93List.text.indexOf('"company"') === -1 &&
      pgR93List.text.indexOf(reqId) === -1,
      JSON.stringify([pgR93Hist.length, pgR93Hist[0], pgR93Hist[2]]).slice(0, 240));

    /* ---- 12k6. The owner's note on the watched market after the restart:
       a short note written before the restart is kept in the market's own
       record in meta, survives a new reading, and is read back beside the
       market in the list row and the CSV; no name, email or case id is in
       the answer ---- */
    const pgR96Csv = await ask(port2, "/api/watchlist?format=csv",
      { headers: { cookie: owner2.cookie } });
    const pgR96Audit = await pool.query(
      "select action, record_table, source, record_id, role from audit_event" +
        " where action = $1 and record_id = $2", ["watch.note", pgR89WatchId]);
    ok("pg-flow: the owner's note on the watched market is kept in the record in the database, read back after the restart beside the market in the list row and the CSV, and carries no identity",
      pgR96Note.status === 200 && pgR96Note.body && pgR96Note.body.ok === true &&
      pgR96Note.body.note === "Demand grows after the harvest" &&
      pgR93Record && pgR93Record.note === "Demand grows after the harvest" &&
      pgR93Row && pgR93Row.note === "Demand grows after the harvest" &&
      pgR93Row.country === "DE" && pgR93Row.path === "export" &&
      pgR93List.text.indexOf('"partyId"') === -1 &&
      pgR93List.text.indexOf('"caseId"') === -1 &&
      pgR93List.text.indexOf('"company"') === -1 &&
      pgR93List.text.indexOf("@") === -1 &&
      pgR96Csv.status === 200 &&
      String(pgR96Csv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(pgR96Csv.headers.get("x-irx-rows") || "") === "1" &&
      pgR96Csv.text.indexOf("country,path,note") === 0 &&
      pgR96Csv.text.indexOf("\nDE,export,Demand grows after the harvest") >= 0 &&
      pgR96Csv.text.indexOf("@") === -1 &&
      pgR96Csv.text.indexOf(reqId) === -1 &&
      pgR96Audit.rows.length === 1 &&
      pgR96Audit.rows[0].record_table === "watches" &&
      pgR96Audit.rows[0].source === "watchlist" &&
      pgR96Audit.rows[0].role === "owner",
      JSON.stringify([pgR96Note.status, pgR93Row && pgR93Row.note,
        pgR96Csv.text.slice(0, 120), pgR96Audit.rows.length]).slice(0, 240));

    /* ---- 12k7. The weekly watch digest after the restart: a new case in the
       watched market is this week's new demand; the pass queues one outbox
       row on the internal channel for the account with the week's key and the
       list of that week's markets and the reason of each, no contact and no
       case id, a second pass in the same week adds nothing, and the outbox
       row and its audit line are rows of the database ---- */
    const pgR97Day = new Date().toISOString().slice(0, 10);
    const pgR97Case = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "export", destCountry: "DE" }) });
    const pgR97Plan = await ask(port2, "/api/watch-digest?day=" + pgR97Day,
      { headers: { cookie: owner2.cookie } });
    const pgR97Run = await ask(port2, "/api/watch-digest", { method: "POST",
      headers: headers(owner2.cookie), body: JSON.stringify({ day: pgR97Day }) });
    const pgR97Made = ((pgR97Run.body && pgR97Run.body.notifications) || []).filter(function (one) {
      return one && one.accountId === (pgR93Row && pgR93Row.by);
    })[0] || null;
    const pgR97Again = await ask(port2, "/api/watch-digest", { method: "POST",
      headers: headers(owner2.cookie), body: JSON.stringify({ day: pgR97Day }) });
    const pgR97Out = await pool.query(
      "select id, channel, to_ref, idempotency_key, body, status from outbox" +
        " where idempotency_key like $1", ["WATCHWEEK:%"]);
    const pgR97Audit = await pool.query(
      "select action, record_table, source, record_id, role from audit_event" +
        " where action = $1", ["watch.digest"]);
    ok("pg-flow: the weekly watch digest queues one outbox row on the internal channel for the account with the week's markets and reasons, and a second pass in the same week adds nothing",
      pgR97Case.status === 200 && pgR97Plan.status === 200 &&
      pgR97Plan.body && pgR97Plan.body.ok === true &&
      pgR97Plan.body.channel === "internal" &&
      pgR97Plan.body.rows && pgR97Plan.body.rows.length === 1 &&
      pgR97Plan.body.rows[0].accountId === (pgR93Row && pgR93Row.by) &&
      pgR97Plan.body.rows[0].queued === false &&
      pgR97Run.status === 200 && pgR97Run.body && pgR97Run.body.ok === true &&
      pgR97Run.body.channel === "internal" && pgR97Run.body.queued >= 1 &&
      Boolean(pgR97Made) && String(pgR97Made.outboxId || "").indexOf("OUT-") === 0 &&
      pgR97Out.rows.length === 1 &&
      pgR97Out.rows[0].channel === "internal" &&
      pgR97Out.rows[0].to_ref === (pgR93Row && pgR93Row.by) &&
      pgR97Out.rows[0].status === "queued" &&
      pgR97Out.rows[0].idempotency_key === pgR97Made.key &&
      String(pgR97Out.rows[0].idempotency_key || "").indexOf("WATCHWEEK:") === 0 &&
      String(pgR97Out.rows[0].body || "").indexOf("DE / export") >= 0 &&
      String(pgR97Out.rows[0].body || "").indexOf("new case") >= 0 &&
      String(pgR97Out.rows[0].body || "").indexOf("@") === -1 &&
      String(pgR97Out.rows[0].body || "").indexOf("REQ-") === -1 &&
      String(pgR97Out.rows[0].body || "").indexOf(reqId) === -1 &&
      pgR97Again.status === 200 && pgR97Again.body && pgR97Again.body.ok === true &&
      pgR97Again.body.queued === 0 && pgR97Again.body.repeated >= 1 &&
      pgR97Audit.rows.length === 1 &&
      pgR97Audit.rows[0].record_table === "outbox" &&
      pgR97Audit.rows[0].source === "watchlist",
      JSON.stringify([pgR97Run.status, pgR97Out.rows.length,
        pgR97Out.rows[0] && pgR97Out.rows[0].idempotency_key,
        pgR97Again.body && pgR97Again.body.queued,
        pgR97Audit.rows.length]).slice(0, 240));

    /* ---- 12k7b. The daily watch digest on PostgreSQL after the restart: a
       new case in the watched market is the day's new demand; the pass queues
       one outbox row on the internal channel for the account with the day's
       key WATCHDAY:<day>:<account> and the list of that day's markets and the
       reason of each, no contact and no case id, a second pass in the same day
       adds nothing, the GET returns the queued row and the day's plan, and the
       outbox row and its audit line are rows of the database ---- */
    const pgR97bPlan = await ask(port2, "/api/watch-daily?day=" + pgR97Day,
      { headers: { cookie: owner2.cookie } });
    const pgR97bRun = await ask(port2, "/api/watch-daily", { method: "POST",
      headers: headers(owner2.cookie), body: JSON.stringify({ day: pgR97Day }) });
    const pgR97bMade = ((pgR97bRun.body && pgR97bRun.body.notifications) || []).filter(function (one) {
      return one && one.accountId === (pgR93Row && pgR93Row.by);
    })[0] || null;
    const pgR97bAgain = await ask(port2, "/api/watch-daily", { method: "POST",
      headers: headers(owner2.cookie), body: JSON.stringify({ day: pgR97Day }) });
    const pgR97bOut = await pool.query(
      "select id, channel, to_ref, idempotency_key, body, status from outbox" +
        " where idempotency_key like $1", ["WATCHDAY:%"]);
    const pgR97bAudit = await pool.query(
      "select action, record_table, source, record_id, role from audit_event" +
        " where action = $1", ["watch.daily"]);
    const pgR97bRead = await ask(port2, "/api/watch-daily?day=" + pgR97Day,
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the daily watch digest queues one outbox row on the internal channel for the account with the day's markets and reasons, reads back the queued row and the day's plan, and a second pass in the same day adds nothing",
      pgR97bPlan.status === 200 && pgR97bPlan.body && pgR97bPlan.body.ok === true &&
      pgR97bPlan.body.channel === "internal" &&
      pgR97bPlan.body.day === pgR97Day &&
      pgR97bPlan.body.rows && pgR97bPlan.body.rows.length === 1 &&
      pgR97bPlan.body.rows[0].key === "WATCHDAY:" + pgR97Day + ":" + (pgR93Row && pgR93Row.by) &&
      pgR97bPlan.body.rows[0].day === pgR97Day &&
      pgR97bPlan.body.rows[0].accountId === (pgR93Row && pgR93Row.by) &&
      pgR97bPlan.body.rows[0].queued === false &&
      pgR97bPlan.body.rows[0].count === 1 &&
      pgR97bPlan.body.rows[0].markets &&
      pgR97bPlan.body.rows[0].markets[0].country === "DE" &&
      pgR97bPlan.body.rows[0].markets[0].path === "export" &&
      Array.isArray(pgR97bPlan.body.rows[0].markets[0].reasons) &&
      pgR97bPlan.body.rows[0].markets[0].reasons.some(function (one) {
        return String(one).indexOf("new case") >= 0;
      }) &&
      pgR97bPlan.text.indexOf("@") === -1 &&
      pgR97bPlan.text.indexOf("REQ-") === -1 &&
      pgR97bPlan.text.indexOf(reqId) === -1 &&
      pgR97bRun.status === 200 && pgR97bRun.body && pgR97bRun.body.ok === true &&
      pgR97bRun.body.channel === "internal" && pgR97bRun.body.day === pgR97Day &&
      pgR97bRun.body.queued >= 1 &&
      Boolean(pgR97bMade) && String(pgR97bMade.outboxId || "").indexOf("OUT-") === 0 &&
      pgR97bMade.key === "WATCHDAY:" + pgR97Day + ":" + (pgR93Row && pgR93Row.by) &&
      pgR97bOut.rows.length === 1 &&
      pgR97bOut.rows[0].channel === "internal" &&
      pgR97bOut.rows[0].to_ref === (pgR93Row && pgR93Row.by) &&
      pgR97bOut.rows[0].status === "queued" &&
      pgR97bOut.rows[0].idempotency_key === pgR97bMade.key &&
      String(pgR97bOut.rows[0].idempotency_key || "").indexOf("WATCHDAY:") === 0 &&
      String(pgR97bOut.rows[0].body || "").indexOf("DE / export") >= 0 &&
      String(pgR97bOut.rows[0].body || "").indexOf("new case") >= 0 &&
      String(pgR97bOut.rows[0].body || "").indexOf("@") === -1 &&
      String(pgR97bOut.rows[0].body || "").indexOf("REQ-") === -1 &&
      String(pgR97bOut.rows[0].body || "").indexOf(reqId) === -1 &&
      pgR97bAgain.status === 200 && pgR97bAgain.body && pgR97bAgain.body.ok === true &&
      pgR97bAgain.body.queued === 0 && pgR97bAgain.body.repeated >= 1 &&
      pgR97bAudit.rows.length === 1 &&
      pgR97bAudit.rows[0].record_table === "outbox" &&
      pgR97bAudit.rows[0].source === "watchlist" &&
      pgR97bRead.status === 200 && pgR97bRead.body && pgR97bRead.body.ok === true &&
      pgR97bRead.body.day === pgR97Day &&
      Array.isArray(pgR97bRead.body.queuedDigests) &&
      pgR97bRead.body.queuedDigests.some(function (one) {
        return one && one.key === pgR97bMade.key && one.day === pgR97Day &&
          one.accountId === (pgR93Row && pgR93Row.by) &&
          Array.isArray(one.markets) && one.markets.length === 1 &&
          one.markets[0].country === "DE" && one.markets[0].path === "export";
      }) &&
      pgR97bRead.text.indexOf("@") === -1 &&
      pgR97bRead.text.indexOf("REQ-") === -1 &&
      pgR97bRead.text.indexOf(reqId) === -1,
      JSON.stringify([pgR97bRun.status, pgR97bOut.rows.length,
        pgR97bOut.rows[0] && pgR97bOut.rows[0].idempotency_key,
        pgR97bAgain.body && pgR97bAgain.body.queued,
        pgR97bAudit.rows.length]).slice(0, 240));

    /* ---- 12k8. The cap of watched markets for each account on PostgreSQL:
       an account keeps at most fifty watched markets; adding one more is 409
       with a written error, an import obeys the same cap and imports nothing
       over it, and taking a market off frees a place ---- */
    const pgR98Paths = ["domestic", "export", "import", "service"];
    const pgR98Headers = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.98" });
    const pgR98Made = [];
    for (let pgR98I = 0; pgR98I < 49; pgR98I += 1) {
      const pgR98Add = await ask(port2, "/api/watchlist", { method: "POST",
        headers: pgR98Headers,
        body: JSON.stringify({ action: "add",
          country: String.fromCharCode(65 + Math.floor(pgR98I / 4)) +
            String.fromCharCode(65 + (pgR98I % 4)),
          path: pgR98Paths[pgR98I % 4] }) });
      if (pgR98Add.status === 200 && pgR98Add.body && pgR98Add.body.watch &&
        pgR98Add.body.watch.id) {
        pgR98Made.push(String(pgR98Add.body.watch.id));
      }
    }
    const pgR98Over = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR98Headers,
      body: JSON.stringify({ action: "add", country: "ZZ", path: "service" }) });
    const pgR98ImportOver = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR98Headers,
      body: JSON.stringify({ action: "import",
        text: "country,path\nZZ,service\nZY,service\n" }) });
    const pgR98Remove = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR98Headers,
      body: JSON.stringify({ action: "remove", id: pgR98Made[0],
        reason: "the cap check frees a place" }) });
    const pgR98Freed = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR98Headers,
      body: JSON.stringify({ action: "import", text: "country,path\nZZ,service\n" }) });
    const pgR98FreedId = String((((pgR98Freed.body && pgR98Freed.body.markets) || [])
      .filter(function (one) {
        return one && one.country === "ZZ" && one.path === "service";
      })[0] || {}).id || "");
    const pgR98Again = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR98Headers,
      body: JSON.stringify({ action: "add", country: "ZY", path: "service" }) });
    const pgR98Meta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR98List = await ask(port2, "/api/watchlist?format=csv",
      { headers: { cookie: owner2.cookie } });
    for (const pgR98One of pgR98Made.slice(1).concat([pgR98FreedId])) {
      await ask(port2, "/api/watchlist", { method: "POST",
        headers: pgR98Headers,
        body: JSON.stringify({ action: "remove", id: pgR98One,
          reason: "the cap check is done" }) });
    }
    const pgR98Left = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: an account keeps at most fifty watched markets on PostgreSQL — adding one more is 409 with a written error, an import obeys the same cap and imports nothing over it, and taking a market off frees a place",
      pgR98Made.length === 49 &&
      pgR98Over.status === 409 && pgR98Over.body && pgR98Over.body.ok === false &&
      pgR98Over.body.cap === true &&
      String(pgR98Over.body.error || "").indexOf("50") >= 0 &&
      pgR98ImportOver.status === 409 && pgR98ImportOver.body &&
      pgR98ImportOver.body.cap === true &&
      String(pgR98ImportOver.body.error || "").indexOf("50") >= 0 &&
      pgR98Remove.status === 200 && pgR98Freed.status === 200 &&
      pgR98Freed.body && pgR98Freed.body.ok === true &&
      pgR98Freed.body.added === 1 && pgR98FreedId.indexOf("WCH-") === 0 &&
      pgR98Again.status === 409 && pgR98Again.body && pgR98Again.body.ok === false &&
      pgR98Again.body.cap === true &&
      pgR98Meta.rows[0].n === 50 &&
      String(pgR98List.headers.get("x-irx-rows") || "") === "50" &&
      pgR98Left.status === 200 && pgR98Left.body && pgR98Left.body.count === 1,
      JSON.stringify([pgR98Made.length, pgR98Over.status,
        pgR98ImportOver.status, pgR98Freed.status, pgR98Again.status,
        pgR98Meta.rows[0].n,
        pgR98Left.body && pgR98Left.body.count]).slice(0, 240));
    const pgR89Removed = await ask(port2, "/api/watchlist", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "remove", id: pgR89WatchId,
        reason: "the market is covered now" }) });
    const pgR89Gone = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR89MetaGone = await pool.query(
      "select key from meta where key = $1", ["irx:watch:" + pgR89WatchId]);
    const pgR89Audit = await pool.query(
      "select action, record_table, actor, role, source, record_id, note from audit_event" +
        " where action like $1", ["watch.%"]);
    ok("pg-flow: the owner takes the market off the watch list after the restart with its reason, the row leaves meta and the list, and the removal is an audit row with the reason",
      pgR89Removed.status === 200 && pgR89Removed.body.ok === true &&
      pgR89Removed.body.id === pgR89WatchId &&
      pgR89Gone.status === 200 && pgR89Gone.body.count === 0 &&
      pgR89MetaGone.rows.length === 0 &&
      pgR89Audit.rows.some(function (one) {
        return one.action === "watch.add" && one.record_id === pgR89WatchId &&
          one.record_table === "watches" && one.source === "watchlist";
      }) &&
      pgR89Audit.rows.some(function (one) {
        return one.action === "watch.remove" && one.record_id === pgR89WatchId &&
          one.record_table === "watches" && one.source === "watchlist" &&
          one.role === "owner" &&
          String(one.note || "").indexOf("the market is covered now") >= 0;
      }),
      JSON.stringify([pgR89Removed.status, pgR89Gone.body && pgR89Gone.body.count,
        pgR89MetaGone.rows.length, pgR89Audit.rows.length]).slice(0, 240));

    /* ---- 12k9. Clearing every watched market of one account on PostgreSQL:
       the owner clears all markets whose by is one account with a reason of
       two letters at least; only that account's markets leave meta, each
       with its own watch.remove audit line carrying the same reason, the
       account's cap is freed, a short reason or no account id is 400 and an
       account with no market is 404 ---- */
    const pgR102Headers = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.99" });
    const pgR102Short = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER", reason: "x" }) });
    const pgR102NoAccount = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "clear", reason: "no account named" }) });
    const pgR102Nobody = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-NOBODY",
        reason: "no market of this account" }) });
    ok("pg-flow: a clear with a short reason or no account id is 400 on PostgreSQL and an account with no watched market is 404",
      pgR102Short.status === 400 && pgR102NoAccount.status === 400 &&
      pgR102Nobody.status === 404,
      JSON.stringify([pgR102Short.status, pgR102NoAccount.status,
        pgR102Nobody.status]).slice(0, 160));
    const pgR102AddA = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "add", country: "JP", path: "export" }) });
    const pgR102AddB = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "add", country: "KR", path: "import" }) });
    const pgR102IdA = String((pgR102AddA.body && pgR102AddA.body.watch &&
      pgR102AddA.body.watch.id) || "");
    const pgR102IdB = String((pgR102AddB.body && pgR102AddB.body.watch &&
      pgR102AddB.body.watch.id) || "");
    const pgR102Clear = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER",
        reason: "the account's markets are covered" }) });
    const pgR102List = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR102Meta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR102Audit = await pool.query(
      "select action, record_table, actor, role, source, record_id, note from audit_event" +
        " where action = $1 and record_id in ($2,$3)",
      ["watch.remove", pgR102IdA, pgR102IdB]);
    const pgR102Again = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR102Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER",
        reason: "the account's markets are covered" }) });
    ok("pg-flow: clearing one account on PostgreSQL takes its markets out of meta with a watch.remove audit row carrying the same reason for each, frees its cap and a second clear is 404",
      pgR102AddA.status === 200 && pgR102AddA.body && pgR102AddA.body.ok === true &&
      pgR102AddB.status === 200 && pgR102AddB.body && pgR102AddB.body.ok === true &&
      pgR102IdA.indexOf("WCH-") === 0 && pgR102IdB.indexOf("WCH-") === 0 &&
      pgR102Clear.status === 200 && pgR102Clear.body &&
      pgR102Clear.body.ok === true && pgR102Clear.body.removed === 2 &&
      Array.isArray(pgR102Clear.body.ids) && pgR102Clear.body.ids.length === 2 &&
      pgR102Clear.body.ids.indexOf(pgR102IdA) >= 0 &&
      pgR102Clear.body.ids.indexOf(pgR102IdB) >= 0 &&
      Array.isArray(pgR102Clear.body.audit) && pgR102Clear.body.audit.length === 2 &&
      pgR102Clear.body.audit.every(function (one) {
        return one && one.action === "watch.remove" &&
          one.recordTable === "watches" && one.source === "watchlist" &&
          one.actor === "USR-OWNER" && one.role === "owner" &&
          one.reason === "the account's markets are covered" &&
          String(one.note || "").indexOf("the account's markets are covered") >= 0 &&
          pgR102Clear.body.ids.indexOf(one.recordId) >= 0;
      }) &&
      pgR102List.status === 200 && pgR102List.body && pgR102List.body.ok === true &&
      pgR102List.body.count === 0 && pgR102List.body.cap &&
      pgR102List.body.cap.used === 0 && pgR102List.body.cap.left === 50 &&
      pgR102Meta.rows[0].n === 0 &&
      pgR102Audit.rows.length === 2 &&
      pgR102Audit.rows.every(function (one) {
        return one.record_table === "watches" && one.source === "watchlist" &&
          one.actor === "USR-OWNER" && one.role === "owner" &&
          String(one.note || "").indexOf("the account's markets are covered") >= 0;
      }) &&
      pgR102Again.status === 404,
      JSON.stringify([pgR102Clear.status, pgR102Clear.body && pgR102Clear.body.removed,
        pgR102Meta.rows[0].n, pgR102Audit.rows.length,
        pgR102Again.status]).slice(0, 240));

    /* ---- 12k10. Replacing one watched market with a fresh one on PostgreSQL:
       the fresh market keeps every rule of the add first and a bad country or
       a duplicate leaves everything as it was; on success the old meta row
       leaves, the fresh record takes its place with its previous reading and
       the watch.remove (with the reason) and watch.add audit lines are written
       in one chain; at the cap the removal frees the place so the replacement
       fits and the list stays at fifty ---- */
    const pgR103Headers = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.90" });
    const pgR103Short = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: "WCH-NOPE", country: "TH",
        path: "service", reason: "x" }) });
    const pgR103Unknown = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: "WCH-NOPE", country: "TH",
        path: "service", reason: "unknown market" }) });
    const pgR103AddA = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "add", country: "SG", path: "import" }) });
    const pgR103AddB = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "add", country: "MY", path: "export" }) });
    const pgR103IdA = String((pgR103AddA.body && pgR103AddA.body.watch &&
      pgR103AddA.body.watch.id) || "");
    const pgR103IdB = String((pgR103AddB.body && pgR103AddB.body.watch &&
      pgR103AddB.body.watch.id) || "");
    const pgR103Country = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: pgR103IdA, country: "Germany",
        path: "service", reason: "bad country" }) });
    const pgR103Dup = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: pgR103IdA, country: "MY",
        path: "export", reason: "a duplicate market" }) });
    const pgR103Still = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: a replace with a short reason or a bad country is 400, an unknown market is 404 and a duplicate is 409 naming its row on PostgreSQL while the list stays as it was",
      pgR103Short.status === 400 && pgR103Unknown.status === 404 &&
      pgR103Country.status === 400 &&
      pgR103AddA.status === 200 && pgR103AddB.status === 200 &&
      pgR103IdA.indexOf("WCH-") === 0 && pgR103IdB.indexOf("WCH-") === 0 &&
      pgR103Dup.status === 409 && pgR103Dup.body &&
      pgR103Dup.body.duplicate === true && pgR103Dup.body.watch &&
      pgR103Dup.body.watch.id === pgR103IdB &&
      pgR103Still.status === 200 && pgR103Still.body &&
      pgR103Still.body.ok === true && pgR103Still.body.count === 2 &&
      (pgR103Still.body.watches || []).some(function (one) {
        return one && one.id === pgR103IdA && one.country === "SG" &&
          one.path === "import";
      }) &&
      (pgR103Still.body.watches || []).some(function (one) {
        return one && one.id === pgR103IdB && one.country === "MY" &&
          one.path === "export";
      }),
      JSON.stringify([pgR103Short.status, pgR103Unknown.status,
        pgR103Country.status, pgR103Dup.status]).slice(0, 200));
    const pgR103Make = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: pgR103IdA, country: "TH",
        path: "service", reason: "the market is replaced on PostgreSQL" }) });
    const pgR103NewId = String((pgR103Make.body && pgR103Make.body.watch &&
      pgR103Make.body.watch.id) || "");
    const pgR103OldMeta = await pool.query(
      "select count(*)::int as n from meta where key = $1", ["irx:watch:" + pgR103IdA]);
    const pgR103NewMeta = await pool.query(
      "select value from meta where key = $1", ["irx:watch:" + pgR103NewId]);
    let pgR103Record = null;
    try {
      pgR103Record = JSON.parse(String((pgR103NewMeta.rows[0] || {}).value || ""));
    } catch (err) { pgR103Record = null; }
    const pgR103List = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR103Meta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR103RemoveAudit = await pool.query(
      "select action, record_table, actor, role, source, record_id, note from audit_event" +
        " where action = $1 and record_id = $2", ["watch.remove", pgR103IdA]);
    const pgR103AddAudit = await pool.query(
      "select action, record_table, actor, role, source, record_id from audit_event" +
        " where action = $1 and record_id = $2", ["watch.add", pgR103NewId]);
    ok("pg-flow: replacing a market on PostgreSQL moves the meta row in one chain, with the watch.remove audit carrying the reason and the watch.add audit for the fresh market with its previous reading",
      pgR103Make.status === 200 && pgR103Make.body &&
      pgR103Make.body.ok === true && pgR103Make.body.removed &&
      pgR103Make.body.removed.id === pgR103IdA &&
      pgR103NewId.indexOf("WCH-") === 0 && pgR103NewId !== pgR103IdA &&
      pgR103Make.body.watch.country === "TH" &&
      pgR103Make.body.watch.path === "service" &&
      pgR103Make.body.watch.previous &&
      Array.isArray(pgR103Make.body.audit) &&
      pgR103Make.body.audit.length === 2 &&
      pgR103Make.body.audit[0].action === "watch.remove" &&
      pgR103Make.body.audit[0].recordId === pgR103IdA &&
      pgR103Make.body.audit[0].reason === "the market is replaced on PostgreSQL" &&
      pgR103Make.body.audit[1].action === "watch.add" &&
      pgR103Make.body.audit[1].recordId === pgR103NewId &&
      pgR103OldMeta.rows[0].n === 0 &&
      pgR103NewMeta.rows.length === 1 && pgR103Record &&
      pgR103Record.country === "TH" && pgR103Record.path === "service" &&
      pgR103Record.by === "USR-OWNER" && pgR103Record.reading &&
      pgR103List.status === 200 && pgR103List.body &&
      pgR103List.body.ok === true && pgR103List.body.count === 2 &&
      pgR103List.body.cap && pgR103List.body.cap.used === 2 &&
      pgR103List.body.cap.left === 48 &&
      pgR103Meta.rows[0].n === 2 &&
      pgR103RemoveAudit.rows.length === 1 &&
      pgR103RemoveAudit.rows[0].record_table === "watches" &&
      pgR103RemoveAudit.rows[0].source === "watchlist" &&
      pgR103RemoveAudit.rows[0].actor === "USR-OWNER" &&
      pgR103RemoveAudit.rows[0].role === "owner" &&
      String(pgR103RemoveAudit.rows[0].note || "")
        .indexOf("the market is replaced on PostgreSQL") >= 0 &&
      pgR103AddAudit.rows.length === 1 &&
      pgR103AddAudit.rows[0].record_table === "watches" &&
      pgR103AddAudit.rows[0].source === "watchlist" &&
      pgR103AddAudit.rows[0].actor === "USR-OWNER" &&
      pgR103AddAudit.rows[0].role === "owner",
      JSON.stringify([pgR103Make.status, pgR103NewId, pgR103OldMeta.rows[0].n,
        pgR103Meta.rows[0].n, pgR103List.body && pgR103List.body.count]).slice(0, 240));
    const pgR103Paths = ["domestic", "export", "import", "service"];
    for (let pgR103I = 0; pgR103I < 48; pgR103I += 1) {
      await ask(port2, "/api/watchlist", { method: "POST", headers: pgR103Headers,
        body: JSON.stringify({ action: "add",
          country: String.fromCharCode(65 + Math.floor(pgR103I / 4)) +
            String.fromCharCode(65 + (pgR103I % 4)),
          path: pgR103Paths[pgR103I % 4] }) });
    }
    const pgR103Full = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR103FullRow = ((pgR103Full.body && pgR103Full.body.watches) || [])
      .filter(function (one) {
        return one && one.country === "AA" && one.path === "domestic";
      })[0] || {};
    const pgR103CapRep = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "replace", id: pgR103FullRow.id, country: "ZZ",
        path: "service", reason: "the cap place is freed on PostgreSQL" }) });
    const pgR103AfterCap = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR103CapNewId = String((pgR103CapRep.body && pgR103CapRep.body.watch &&
      pgR103CapRep.body.watch.id) || "");
    const pgR103CapMeta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR103Over = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "add", country: "ZY", path: "service" }) });
    const pgR103Clean = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR103Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER",
        reason: "the replace check is done" }) });
    const pgR103Empty = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR103EmptyMeta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    ok("pg-flow: at the cap on PostgreSQL the removal inside the replacement frees the place, the fresh market fits and the count stays fifty, and the check cleans up",
      pgR103Full.status === 200 && pgR103Full.body &&
      pgR103Full.body.ok === true && pgR103Full.body.count === 50 &&
      pgR103Full.body.cap && pgR103Full.body.cap.used === 50 &&
      pgR103Full.body.cap.left === 0 && pgR103FullRow.id &&
      pgR103CapRep.status === 200 && pgR103CapRep.body &&
      pgR103CapRep.body.ok === true &&
      pgR103CapRep.body.removed.id === pgR103FullRow.id &&
      pgR103CapRep.body.watch.country === "ZZ" &&
      pgR103CapRep.body.watch.path === "service" &&
      pgR103CapNewId.indexOf("WCH-") === 0 &&
      pgR103AfterCap.status === 200 && pgR103AfterCap.body &&
      pgR103AfterCap.body.ok === true && pgR103AfterCap.body.count === 50 &&
      pgR103AfterCap.body.cap.used === 50 && pgR103AfterCap.body.cap.left === 0 &&
      (pgR103AfterCap.body.watches || []).some(function (one) {
        return one && one.id === pgR103CapNewId && one.country === "ZZ" &&
          one.path === "service";
      }) &&
      (pgR103AfterCap.body.watches || []).every(function (one) {
        return one && one.id !== pgR103FullRow.id;
      }) &&
      pgR103CapMeta.rows[0].n === 50 &&
      pgR103Over.status === 409 && pgR103Over.body && pgR103Over.body.cap === true &&
      pgR103Clean.status === 200 && pgR103Clean.body &&
      pgR103Clean.body.ok === true && pgR103Clean.body.removed === 50 &&
      pgR103Empty.status === 200 && pgR103Empty.body &&
      pgR103Empty.body.ok === true && pgR103Empty.body.count === 0 &&
      pgR103EmptyMeta.rows[0].n === 0,
      JSON.stringify([pgR103Full.body && pgR103Full.body.cap,
        pgR103CapRep.status, pgR103CapMeta.rows[0].n,
        pgR103Over.status, pgR103Clean.body && pgR103Clean.body.removed]).slice(0, 240));

    /* ---- 12k11. The near-cap alert on PostgreSQL: when an add brings an
       account's watched markets to forty (eighty percent of the cap of
       fifty), one internal alert and one outbox row are queued for that
       account in the same change, with the day's key, used 40 and left 10 and
       no contact in the words; below forty nothing is queued, a later add on
       the same day queues no second row, and the check cleans up ---- */
    const pgR105Day = new Date().toISOString().slice(0, 10);
    const pgR105Mfa = require("../server/mfa.js");
    const pgR105Email = "pgflow.capowner@irx.test";
    const pgR105Pass = "pg-flow-cap-owner-pass-55";
    const pgR105Invited = await ask(port2, "/api/accounts", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ action: "invite", name: "PG Flow Cap Owner",
        email: pgR105Email, role: "owner" }) });
    const pgR105Token = String((pgR105Invited.body && pgR105Invited.body.token) || "");
    const pgR105AcceptHead = { "content-type": "application/json",
      "x-forwarded-for": "198.51.100.85" };
    const pgR105First = await ask(port2, "/api/accounts/accept", { method: "POST",
      headers: pgR105AcceptHead,
      body: JSON.stringify({ token: pgR105Token, password: pgR105Pass }) });
    const pgR105Secret = String((pgR105First.body && pgR105First.body.secret) || "");
    const pgR105Code = pgR105Mfa.code(pgR105Secret, Date.now());
    const pgR105Done = await ask(port2, "/api/accounts/accept", { method: "POST",
      headers: pgR105AcceptHead,
      body: JSON.stringify({ token: pgR105Token, password: pgR105Pass,
        mfaSecret: pgR105Secret, code: pgR105Code }) });
    const pgR105Signed = await ask(port2, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: pgR105Email, password: pgR105Pass,
        code: pgR105Code }) });
    const pgR105AccountId = String((pgR105Invited.body && pgR105Invited.body.account &&
      pgR105Invited.body.account.id) || "");
    const pgR105Cookie = String(pgR105Signed.headers.get("set-cookie") || "")
      .split(";")[0];
    const pgR105Key = "WATCHCAP:" + pgR105Day + ":" + pgR105AccountId;
    const pgR105KeyBefore = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key = $1", [pgR105Key]);
    const pgR105AlertBefore = await pool.query(
      "select count(*)::int as n from alerts where ref like $1",
      ["watchcap:%:" + pgR105AccountId]);
    const pgR105BaseOut = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key like $1",
      ["WATCHCAP:%"]);
    const pgR105BaseAlerts = await pool.query(
      "select count(*)::int as n from alerts where ref like $1", ["watchcap:%"]);
    const pgR105Headers = Object.assign({}, headers(pgR105Cookie),
      { "x-forwarded-for": "198.51.100.86" });
    const pgR105Paths = ["domestic", "export", "import", "service"];
    const pgR105Market = function (i) {
      return { country: String.fromCharCode(77 + Math.floor(i / 4)) +
        String.fromCharCode(65 + (i % 4)), path: pgR105Paths[i % 4] };
    };
    let pgR105SeedOk = true;
    for (let pgR105I = 0; pgR105I < 39; pgR105I += 1) {
      const pgR105Add = await ask(port2, "/api/watchlist", { method: "POST",
        headers: pgR105Headers,
        body: JSON.stringify(Object.assign({ action: "add" }, pgR105Market(pgR105I))) });
      if (pgR105Add.status !== 200 || !pgR105Add.body || pgR105Add.body.ok !== true ||
        pgR105Add.body.capAlert) {
        pgR105SeedOk = false;
      }
    }
    const pgR105At39Meta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR105At39Out = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key like $1",
      ["WATCHCAP:%"]);
    const pgR105At39Alerts = await pool.query(
      "select count(*)::int as n from alerts where ref like $1", ["watchcap:%"]);
    ok("pg-flow: below forty watched markets on PostgreSQL no near-cap alert is queued — thirty-nine adds leave the outbox and alerts as they were",
      pgR105Invited.status === 200 && pgR105First.status === 428 &&
      pgR105Done.status === 200 && pgR105Signed.status === 200 &&
      pgR105AccountId.indexOf("USR-") === 0 && pgR105SeedOk &&
      pgR105KeyBefore.rows[0].n === 0 && pgR105AlertBefore.rows[0].n === 0 &&
      pgR105At39Meta.rows[0].n === 39 &&
      pgR105At39Out.rows[0].n === pgR105BaseOut.rows[0].n &&
      pgR105At39Alerts.rows[0].n === pgR105BaseAlerts.rows[0].n,
      JSON.stringify([pgR105AccountId, pgR105SeedOk, pgR105At39Meta.rows[0].n,
        pgR105At39Out.rows[0].n, pgR105BaseOut.rows[0].n]).slice(0, 240));

    const pgR105Forty = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR105Headers,
      body: JSON.stringify(Object.assign({ action: "add" }, pgR105Market(39))) });
    const pgR105Cap = pgR105Forty.body && pgR105Forty.body.capAlert;
    const pgR105OutRows = await pool.query(
      "select id, channel, to_ref, idempotency_key, status, body from outbox" +
        " where idempotency_key = $1", [pgR105Key]);
    const pgR105AlertRows = await pool.query(
      "select id, level, ref, done, fa, en from alerts where id = $1",
      [String((pgR105Cap && pgR105Cap.alertId) || "")]);
    const pgR105AlertMeta = await pool.query(
      "select value from meta where key = $1",
      ["irx:alertmeta:" + String((pgR105Cap && pgR105Cap.alertId) || "")]);
    const pgR105OwnerMeta = await pool.query(
      "select value from meta where key = $1",
      ["irx:own:alerts:" + String((pgR105Cap && pgR105Cap.alertId) || "")]);
    const pgR105Audit = await pool.query(
      "select action, record_table, actor, role, source, record_id from audit_event" +
        " where action = $1 and record_id = $2",
      ["watch.cap", String((pgR105Cap && pgR105Cap.alertId) || "")]);
    const pgR105State = await ask(port2, "/api/state",
      { headers: { cookie: pgR105Cookie } });
    const pgR105Alerts = (pgR105State.body && pgR105State.body.data &&
      pgR105State.body.data.alerts) || [];
    const pgR105StateAlert = pgR105Alerts.filter(function (one) {
      return one && one.id === (pgR105Cap && pgR105Cap.alertId);
    })[0] || null;
    ok("pg-flow: the fortieth market on PostgreSQL queues one internal alert and one internal outbox row for the account with used 40 and left 10, the day's key, its audit line and no contact or case id in the words",
      pgR105Forty.status === 200 && pgR105Forty.body &&
      pgR105Forty.body.ok === true && Boolean(pgR105Cap) &&
      pgR105Cap.key === pgR105Key && pgR105Cap.day === pgR105Day &&
      pgR105Cap.accountId === pgR105AccountId &&
      pgR105Cap.used === 40 && pgR105Cap.left === 10 &&
      String(pgR105Cap.alertId || "").indexOf("AL-") === 0 &&
      String(pgR105Cap.outboxId || "").indexOf("OUT-") === 0 &&
      pgR105OutRows.rows.length === 1 &&
      pgR105OutRows.rows[0].channel === "internal" &&
      pgR105OutRows.rows[0].to_ref === pgR105AccountId &&
      pgR105OutRows.rows[0].idempotency_key === pgR105Key &&
      pgR105OutRows.rows[0].status === "queued" &&
      String(pgR105OutRows.rows[0].body || "").indexOf("40 of 50") >= 0 &&
      String(pgR105OutRows.rows[0].body || "").indexOf("10 places are left") >= 0 &&
      String(pgR105OutRows.rows[0].body || "").indexOf("@") === -1 &&
      String(pgR105OutRows.rows[0].body || "").indexOf("REQ-") === -1 &&
      pgR105AlertRows.rows.length === 1 &&
      pgR105AlertRows.rows[0].level === "info" &&
      pgR105AlertRows.rows[0].ref === "watchcap:" + pgR105Day + ":" + pgR105AccountId &&
      pgR105AlertRows.rows[0].done === false &&
      String(pgR105AlertRows.rows[0].en || "").indexOf("40 of 50") >= 0 &&
      String(pgR105AlertRows.rows[0].fa || "").indexOf("40") >= 0 &&
      pgR105AlertMeta.rows.length === 1 &&
      String(pgR105AlertMeta.rows[0].value || "").indexOf('"channel":"internal"') >= 0 &&
      pgR105OwnerMeta.rows.length === 1 &&
      String(pgR105OwnerMeta.rows[0].value || "").indexOf(pgR105AccountId) >= 0 &&
      pgR105Audit.rows.length === 1 &&
      pgR105Audit.rows[0].record_table === "alerts" &&
      pgR105Audit.rows[0].source === "watchlist" &&
      pgR105Audit.rows[0].actor === pgR105AccountId &&
      pgR105Audit.rows[0].role === "owner" &&
      Boolean(pgR105StateAlert) &&
      pgR105StateAlert.channel === "internal" &&
      pgR105StateAlert.ownerId === pgR105AccountId &&
      JSON.stringify(pgR105StateAlert).indexOf("@") === -1 &&
      JSON.stringify(pgR105StateAlert).indexOf("REQ-") === -1,
      JSON.stringify([pgR105Cap, pgR105OutRows.rows.length,
        pgR105AlertRows.rows.length, pgR105Audit.rows.length]).slice(0, 240));

    const pgR105FortyFirst = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR105Headers,
      body: JSON.stringify(Object.assign({ action: "add" }, pgR105Market(40))) });
    const pgR105Meta41 = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR105Out41 = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key like $1",
      ["WATCHCAP:%"]);
    const pgR105Alerts41 = await pool.query(
      "select count(*)::int as n from alerts where ref like $1", ["watchcap:%"]);
    const pgR105OwnerKey = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key like $1",
      ["WATCHCAP:%:USR-OWNER"]);
    ok("pg-flow: the forty-first market on the same day queues no second row for the account on PostgreSQL, while the earlier replace at fifty left its account to one row of the day",
      pgR105FortyFirst.status === 200 && pgR105FortyFirst.body &&
      pgR105FortyFirst.body.ok === true && !pgR105FortyFirst.body.capAlert &&
      pgR105Meta41.rows[0].n === 41 &&
      pgR105Out41.rows[0].n === pgR105BaseOut.rows[0].n + 1 &&
      pgR105Alerts41.rows[0].n === pgR105BaseAlerts.rows[0].n + 1 &&
      pgR105OwnerKey.rows[0].n === 1,
      JSON.stringify([pgR105FortyFirst.status, pgR105Meta41.rows[0].n,
        pgR105Out41.rows[0].n, pgR105OwnerKey.rows[0].n]).slice(0, 240));

    const pgR105Clean = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR105Headers,
      body: JSON.stringify({ action: "clear", accountId: pgR105AccountId,
        reason: "the near-cap check on PostgreSQL is done" }) });
    const pgR105EmptyMeta = await pool.query(
      "select count(*)::int as n from meta where key like $1", ["irx:watch:%"]);
    const pgR105ListAfter = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgR105OutAfter = await pool.query(
      "select count(*)::int as n from outbox where idempotency_key like $1",
      ["WATCHCAP:%"]);
    ok("pg-flow: the near-cap check cleans up its markets and keeps the one row of the day in the outbox",
      pgR105Clean.status === 200 && pgR105Clean.body &&
      pgR105Clean.body.ok === true && pgR105Clean.body.removed === 41 &&
      pgR105EmptyMeta.rows[0].n === 0 &&
      pgR105ListAfter.status === 200 && pgR105ListAfter.body &&
      pgR105ListAfter.body.ok === true && pgR105ListAfter.body.count === 0 &&
      pgR105OutAfter.rows[0].n === pgR105BaseOut.rows[0].n + 1,
      JSON.stringify([pgR105Clean.body && pgR105Clean.body.removed,
        pgR105EmptyMeta.rows[0].n,
        pgR105OutAfter.rows[0].n]).slice(0, 200));

    /* ---- 12k12. The archive of removed watched markets after the restart:
       each market taken off — remove, clear or replace — is a snapshot in the
       meta row `irx:watcharchive`, read back from the database after the
       restart; only the owner reads it, filtered by account and a range of
       days, as rows or a CSV, with an invalid range 400 and a scoped account
       403 ---- */
    const pgR106Day = new Date().toISOString().slice(0, 10);
    const pgR106Base = await ask(port2, "/api/watch-archive",
      { headers: { cookie: owner2.cookie } });
    const pgR106BaseBody = pgR106Base.body || {};
    const pgR106Reborn = (pgR106BaseBody.rows || []).filter(function (one) {
      return one && one.country === "XW" && one.path === "domestic" &&
        one.reason === "the archive before the restart";
    })[0] || null;
    const pgR106Headers = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.83" });
    const pgR106AddA = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "add", country: "YA", path: "domestic" }) });
    const pgR106IdA = String((pgR106AddA.body && pgR106AddA.body.watch &&
      pgR106AddA.body.watch.id) || "");
    const pgR106NoteA = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "note", id: pgR106IdA,
        note: "the archive clear note" }) });
    const pgR106AddB = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "add", country: "YB", path: "export" }) });
    const pgR106Clear = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER",
        reason: "the archive clear after the restart" }) });
    const pgR106AddC = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "add", country: "YC", path: "import" }) });
    const pgR106IdC = String((pgR106AddC.body && pgR106AddC.body.watch &&
      pgR106AddC.body.watch.id) || "");
    const pgR106NoteC = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "note", id: pgR106IdC,
        note: "the archive replace note" }) });
    const pgR106Replace = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "replace", id: pgR106IdC, country: "YD",
        path: "service", reason: "the archive replace after the restart" }) });
    const pgR106ReplaceId = String((pgR106Replace.body && pgR106Replace.body.watch &&
      pgR106Replace.body.watch.id) || "");
    const pgR106Clean = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgR106Headers,
      body: JSON.stringify({ action: "clear", accountId: "USR-OWNER",
        reason: "the archive check on PostgreSQL is done" }) });
    const pgR106Meta = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgR106Snaps = [];
    try {
      const parsed = JSON.parse(String((pgR106Meta.rows[0] || {}).value || ""));
      if (Array.isArray(parsed)) pgR106Snaps = parsed;
    } catch (err) { pgR106Snaps = []; }
    const pgR106Find = function (reason) {
      return pgR106Snaps.filter(function (one) {
        return one && one.reason === reason;
      });
    };
    const pgR106ClearSnaps = pgR106Find("the archive clear after the restart");
    const pgR106ReplaceSnap =
      pgR106Find("the archive replace after the restart")[0] || null;
    const pgR106CleanSnaps = pgR106Find("the archive check on PostgreSQL is done");
    const pgR106After = await ask(port2, "/api/watch-archive",
      { headers: { cookie: owner2.cookie } });
    const pgR106AfterBody = pgR106After.body || {};
    const pgR106RebornAfter = (pgR106AfterBody.rows || []).filter(function (one) {
      return one && one.country === "XW" && one.path === "domestic" &&
        one.reason === "the archive before the restart";
    })[0] || null;
    const pgR106ReplaceOut = (pgR106AfterBody.rows || []).filter(function (one) {
      return one && one.reason === "the archive replace after the restart";
    })[0] || null;
    const pgR106ClearOut = (pgR106AfterBody.rows || []).filter(function (one) {
      return one && one.reason === "the archive clear after the restart";
    });
    const pgR106CleanOut = (pgR106AfterBody.rows || []).filter(function (one) {
      return one && one.reason === "the archive check on PostgreSQL is done";
    });
    ok("pg-flow: after the restart the archive reads back from its meta row with the pre-restart snapshot and one for clear and replace, newest first and with no contact",
      pgR106Base.status === 200 && pgR106BaseBody.ok === true &&
      Boolean(pgR106Reborn) &&
      pgR106Reborn.note === "kept in the archive across the restart" &&
      pgR106Reborn.account === "USR-OWNER" &&
      pgR106Reborn.reason === "the archive before the restart" &&
      Number(pgR106Reborn.removedAt) > 0 &&
      pgR106AddA.status === 200 && pgR106NoteA.status === 200 &&
      pgR106AddB.status === 200 && pgR106Clear.status === 200 &&
      pgR106Clear.body && pgR106Clear.body.removed === 2 &&
      pgR106AddC.status === 200 && pgR106NoteC.status === 200 &&
      pgR106Replace.status === 200 && pgR106ReplaceId.indexOf("WCH-") === 0 &&
      pgR106Clean.status === 200 && pgR106Clean.body &&
      pgR106Clean.body.removed === 1 &&
      pgR106Meta.rows.length === 1 && Array.isArray(pgR106Snaps) &&
      pgR106Snaps.length <= 200 &&
      pgR106ClearSnaps.length === 2 &&
      pgR106ClearSnaps.some(function (one) {
        return one.country === "YA" && one.path === "domestic" &&
          one.note === "the archive clear note" && one.by === "USR-OWNER";
      }) &&
      pgR106ClearSnaps.some(function (one) {
        return one.country === "YB" && one.path === "export" &&
          one.by === "USR-OWNER";
      }) &&
      Boolean(pgR106ReplaceSnap) && pgR106ReplaceSnap.country === "YC" &&
      pgR106ReplaceSnap.path === "import" &&
      pgR106ReplaceSnap.note === "the archive replace note" &&
      pgR106ReplaceSnap.by === "USR-OWNER" &&
      pgR106CleanSnaps.length === 1 &&
      pgR106CleanSnaps[0].country === "YD" &&
      pgR106CleanSnaps[0].path === "service" &&
      pgR106After.status === 200 && pgR106AfterBody.ok === true &&
      Boolean(pgR106RebornAfter) &&
      pgR106RebornAfter.note === "kept in the archive across the restart" &&
      Boolean(pgR106ReplaceOut) && pgR106ReplaceOut.country === "YC" &&
      pgR106ReplaceOut.account === "USR-OWNER" &&
      pgR106ClearOut.length === 2 && pgR106CleanOut.length === 1 &&
      pgR106AfterBody.rows[0].reason === "the archive check on PostgreSQL is done" &&
      (pgR106AfterBody.rows || []).every(function (one) {
        return one && one.country && one.path && typeof one.note === "string" &&
          typeof one.removedAt === "number" && typeof one.reason === "string" &&
          one.account;
      }) &&
      JSON.stringify(pgR106AfterBody).indexOf("@") === -1,
      JSON.stringify([pgR106Base.status, pgR106Clear.status,
        pgR106Replace.status, pgR106Snaps.length,
        pgR106After.status]).slice(0, 240));

    const pgR106Account = await ask(port2, "/api/watch-archive?account=USR-NOBODY",
      { headers: { cookie: owner2.cookie } });
    const pgR106Range = await ask(port2, "/api/watch-archive?from=" + pgR106Day +
      "&to=" + pgR106Day, { headers: { cookie: owner2.cookie } });
    const pgR106Tomorrow =
      new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const pgR106Yesterday =
      new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const pgR106Future = await ask(port2, "/api/watch-archive?from=" + pgR106Tomorrow,
      { headers: { cookie: owner2.cookie } });
    const pgR106BadFrom = await ask(port2, "/api/watch-archive?from=2026-02-30&to=" +
      pgR106Day, { headers: { cookie: owner2.cookie } });
    const pgR106BadOrder = await ask(port2, "/api/watch-archive?from=" + pgR106Day +
      "&to=" + pgR106Yesterday, { headers: { cookie: owner2.cookie } });
    const pgR106Xml = await ask(port2, "/api/watch-archive?format=xml&from=" +
      pgR106Day + "&to=" + pgR106Day, { headers: { cookie: owner2.cookie } });
    const pgR106Anon = await ask(port2, "/api/watch-archive?from=" + pgR106Day +
      "&to=" + pgR106Day);
    const pgR106Sales = await ask(port2, "/api/watch-archive?from=" + pgR106Day +
      "&to=" + pgR106Day,
      { headers: { cookie: pgR88Account.cookie || "" } });
    const pgR106Post = await ask(port2, "/api/watch-archive", { method: "PUT",
      headers: headers(owner2.cookie), body: JSON.stringify({}) });
    const pgR106Csv = await ask(port2, "/api/watch-archive?format=csv&from=" +
      pgR106Day + "&to=" + pgR106Day, { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the watch archive over HTTP filters by account and range, refuses an invalid range, a format it does not know, a scoped account or anonymous caller and another method, and its CSV is the same rows with the header",
      pgR106Account.status === 200 && pgR106Account.body &&
      pgR106Account.body.ok === true && pgR106Account.body.count === 0 &&
      (pgR106Account.body.rows || []).length === 0 &&
      pgR106Range.status === 200 && pgR106Range.body &&
      pgR106Range.body.ok === true &&
      pgR106Range.body.count === pgR106AfterBody.count &&
      pgR106Range.body.from === pgR106Day && pgR106Range.body.to === pgR106Day &&
      pgR106Future.status === 200 && pgR106Future.body &&
      pgR106Future.body.count === 0 &&
      pgR106BadFrom.status === 400 && pgR106BadOrder.status === 400 &&
      pgR106Xml.status === 400 && pgR106Anon.status === 401 &&
      pgR106Sales.status === 403 && pgR106Post.status === 405 &&
      pgR106Csv.status === 200 &&
      String(pgR106Csv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(pgR106Csv.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(pgR106Csv.headers.get("x-irx-rows") || "") ===
        String(pgR106AfterBody.count) &&
      pgR106Csv.text.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      pgR106Csv.text.indexOf("the archive clear after the restart") >= 0 &&
      pgR106Csv.text.indexOf("the archive clear note") >= 0 &&
      pgR106Csv.text.indexOf("@") === -1,
      JSON.stringify([pgR106Account.status, pgR106Range.status,
        pgR106BadFrom.status, pgR106Sales.status, pgR106Csv.status]).slice(0, 240));

    /* ---- 12k13. Restoring one archived market on PostgreSQL: the owner
       names the archive row by removedAt, country and path; the market comes
       back with the note and account of its row and a fresh previous reading,
       its own meta row and its watch.restore audit row are in the database,
       a second restore of the same market is 409 and an unknown row is 404 ---- */
    const pgR106RestoreRow = (pgR106AfterBody.rows || []).filter(function (one) {
      return one && one.country === "YA" && one.path === "domestic" &&
        one.note === "the archive clear note" &&
        one.reason === "the archive clear after the restart";
    })[0] || null;
    const pgR106RestoreHeaders = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.81" });
    const pgR106RestoreStart = Date.now();
    const pgR106Restore = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgR106RestoreHeaders,
      body: JSON.stringify({ action: "restore",
        removedAt: pgR106RestoreRow && pgR106RestoreRow.removedAt,
        country: "YA", path: "domestic" }) });
    const pgR106RestoreWatch = String((pgR106Restore.body && pgR106Restore.body.watch &&
      pgR106Restore.body.watch.id) || "");
    const pgR106RestoreMeta = await pool.query(
      "select value from meta where key = $1", ["irx:watch:" + pgR106RestoreWatch]);
    const pgR106RestoreAudit = await pool.query(
      "select action, record_table, source, record_id, role from audit_event" +
        " where action = $1 and record_id = $2",
      ["watch.restore", pgR106RestoreWatch]);
    const pgR106RestoreAgain = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgR106RestoreHeaders,
      body: JSON.stringify({ action: "restore",
        removedAt: pgR106RestoreRow && pgR106RestoreRow.removedAt,
        country: "YA", path: "domestic" }) });
    const pgR106RestoreUnknown = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgR106RestoreHeaders,
      body: JSON.stringify({ action: "restore", removedAt: 1, country: "ZZ",
        path: "service" }) });
    const pgR106RestoreList = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    ok("pg-flow: the owner restores one archived market on PostgreSQL with the note and account of its row, a fresh previous reading and its watch.restore audit row in the database, while a second restore is 409 and an unknown row 404",
      pgR106RestoreRow && pgR106Restore.status === 200 &&
      pgR106Restore.body && pgR106Restore.body.ok === true &&
      pgR106Restore.body.watch && pgR106Restore.body.watch.country === "YA" &&
      pgR106Restore.body.watch.path === "domestic" &&
      pgR106Restore.body.watch.note === "the archive clear note" &&
      pgR106Restore.body.watch.by === "USR-OWNER" &&
      pgR106Restore.body.watch.previous &&
      pgR106Restore.body.watch.previous.at >= pgR106RestoreStart &&
      pgR106RestoreWatch.indexOf("WCH-") === 0 &&
      pgR106RestoreMeta.rows.length === 1 &&
      String(pgR106RestoreMeta.rows[0].value || "").indexOf("the archive clear note") >= 0 &&
      pgR106RestoreAudit.rows.length === 1 &&
      pgR106RestoreAudit.rows[0].action === "watch.restore" &&
      pgR106RestoreAudit.rows[0].record_table === "watches" &&
      pgR106RestoreAudit.rows[0].source === "watchlist" &&
      pgR106RestoreAudit.rows[0].role === "owner" &&
      pgR106RestoreAgain.status === 409 &&
      pgR106RestoreAgain.body && pgR106RestoreAgain.body.ok === false &&
      pgR106RestoreAgain.body.duplicate === true &&
      pgR106RestoreUnknown.status === 404 &&
      pgR106RestoreList.status === 200 && pgR106RestoreList.body &&
      pgR106RestoreList.body.watches &&
      pgR106RestoreList.body.watches.some(function (one) {
        return one && one.id === pgR106RestoreWatch && one.country === "YA" &&
          one.path === "domestic" && one.note === "the archive clear note";
      }),
      JSON.stringify([pgR106Restore.status, pgR106RestoreWatch,
        pgR106RestoreAgain.status, pgR106RestoreUnknown.status,
        pgR106RestoreAudit.rows.length]).slice(0, 240));

    /* ---- 12k14. Restoring every archived market of one account on
       PostgreSQL: the archive rows of the account come back newest first with
       the note and account of each row and a fresh previous reading, each in
       its own meta row with its watch.restore audit row in the database; a
       market already on the list is skipped as existing, the archive seeds
       stay, and a second pass restores nothing ---- */
    const pgBulkArchiveMeta = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgBulkSnaps = [];
    try {
      const pgBulkParsed = JSON.parse(String((pgBulkArchiveMeta.rows[0] || {}).value || ""));
      if (Array.isArray(pgBulkParsed)) pgBulkSnaps = pgBulkParsed;
    } catch (err) { pgBulkSnaps = []; }
    const pgBulkAt = Date.now();
    const pgBulkSeeds = [
      { country: "XB", path: "export", note: "bulk pg newer", by: "USR-PGBULK",
        removedAt: pgBulkAt + 3000, reason: "bulk pg newer reason" },
      { country: "XC", path: "import", note: "bulk pg older", by: "USR-PGBULK",
        removedAt: pgBulkAt + 2000, reason: "bulk pg older reason" },
      { country: "YA", path: "domestic", note: "bulk pg existing",
        by: "USR-PGBULK", removedAt: pgBulkAt + 1000,
        reason: "bulk pg existing reason" }
    ];
    await pool.query(
      "insert into meta (key, value) values ($1,$2)" +
        " on conflict (key) do update set value = excluded.value",
      ["irx:watcharchive",
        JSON.stringify(pgBulkSeeds.concat(pgBulkSnaps).slice(0, 200))]);
    const pgBulkHeaders = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.80" });
    const pgBulkStart = Date.now();
    const pgBulk = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgBulkHeaders,
      body: JSON.stringify({ action: "restore-account",
        account: "USR-PGBULK" }) });
    const pgBulkBody = (pgBulk && pgBulk.body) || {};
    const pgBulkIds = Array.isArray(pgBulkBody.ids) ? pgBulkBody.ids : [];
    const pgBulkNewId = String(pgBulkIds[0] || "");
    const pgBulkOldId = String(pgBulkIds[1] || "");
    const pgBulkMeta = await pool.query(
      "select key, value from meta where key = $1 or key = $2",
      ["irx:watch:" + pgBulkNewId, "irx:watch:" + pgBulkOldId]);
    const pgBulkMetaById = {};
    (pgBulkMeta.rows || []).forEach(function (row) {
      try {
        pgBulkMetaById[String(row.key)] = JSON.parse(String(row.value || ""));
      } catch (err) { /* left out of the check */ }
    });
    const pgBulkNewRec = pgBulkMetaById["irx:watch:" + pgBulkNewId] || null;
    const pgBulkOldRec = pgBulkMetaById["irx:watch:" + pgBulkOldId] || null;
    const pgBulkAudit = await pool.query(
      "select action, actor, record_table, source, record_id, role from audit_event" +
        " where action = $1 and record_id in ($2,$3) order by id",
      ["watch.restore", pgBulkNewId, pgBulkOldId]);
    const pgBulkArchiveAfter = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgBulkAfterSnaps = [];
    try {
      const pgBulkAfterParsed =
        JSON.parse(String((pgBulkArchiveAfter.rows[0] || {}).value || ""));
      if (Array.isArray(pgBulkAfterParsed)) pgBulkAfterSnaps = pgBulkAfterParsed;
    } catch (err) { pgBulkAfterSnaps = []; }
    const pgBulkAgain = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgBulkHeaders,
      body: JSON.stringify({ action: "restore-account",
        account: "USR-PGBULK" }) });
    const pgBulkNoAccount = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgBulkHeaders, body: JSON.stringify({ action: "restore-account" }) });
    const pgBulkList = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgBulkClean = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgBulkHeaders,
      body: JSON.stringify({ action: "clear", accountId: "USR-PGBULK",
        reason: "the bulk restore pg check is done" }) });
    ok("pg-flow: the owner restores every archived market of one account on PostgreSQL newest first with the note and account of each row, a fresh previous reading and its watch.restore audit row in the database, skipping an existing market as existing, keeping the archive and restoring nothing on a second pass",
      pgBulk.status === 200 && pgBulkBody.ok === true &&
      pgBulkBody.account === "USR-PGBULK" && pgBulkBody.restored === 2 &&
      pgBulkIds.length === 2 &&
      pgBulkNewId.indexOf("WCH-") === 0 && pgBulkOldId.indexOf("WCH-") === 0 &&
      Array.isArray(pgBulkBody.audit) && pgBulkBody.audit.length === 2 &&
      pgBulkBody.audit[0] && pgBulkBody.audit[0].action === "watch.restore" &&
      pgBulkBody.audit[0].after &&
      pgBulkBody.audit[0].after.fromRemovedAt === pgBulkAt + 3000 &&
      pgBulkBody.audit[0].after.account === "USR-PGBULK" &&
      pgBulkBody.audit[1] && pgBulkBody.audit[1].after &&
      pgBulkBody.audit[1].after.fromRemovedAt === pgBulkAt + 2000 &&
      Array.isArray(pgBulkBody.skipped) && pgBulkBody.skipped.length === 1 &&
      pgBulkBody.skipped[0] && pgBulkBody.skipped[0].country === "YA" &&
      pgBulkBody.skipped[0].path === "domestic" &&
      pgBulkBody.skipped[0].reason === "existing" &&
      pgBulkBody.skipped[0].removedAt === pgBulkAt + 1000 &&
      pgBulkMeta.rows.length === 2 &&
      pgBulkNewRec && pgBulkNewRec.country === "XB" &&
      pgBulkNewRec.path === "export" && pgBulkNewRec.note === "bulk pg newer" &&
      pgBulkNewRec.by === "USR-PGBULK" && pgBulkNewRec.reading &&
      pgBulkNewRec.reading.at >= pgBulkStart &&
      pgBulkOldRec && pgBulkOldRec.country === "XC" &&
      pgBulkOldRec.path === "import" && pgBulkOldRec.note === "bulk pg older" &&
      pgBulkOldRec.by === "USR-PGBULK" && pgBulkOldRec.reading &&
      pgBulkOldRec.reading.at >= pgBulkStart &&
      pgBulkAudit.rows.length === 2 &&
      pgBulkAudit.rows.every(function (row) {
        return row.action === "watch.restore" && row.actor === "USR-OWNER" &&
          row.record_table === "watches" && row.source === "watchlist" &&
          row.role === "owner" &&
          (row.record_id === pgBulkNewId || row.record_id === pgBulkOldId);
      }) &&
      pgBulkSeeds.every(function (seed) {
        return pgBulkAfterSnaps.some(function (one) {
          return one && one.country === seed.country && one.path === seed.path &&
            one.note === seed.note && one.by === seed.by &&
            one.removedAt === seed.removedAt;
        });
      }) &&
      pgBulkAgain.status === 200 && pgBulkAgain.body &&
      pgBulkAgain.body.ok === true && pgBulkAgain.body.restored === 0 &&
      Array.isArray(pgBulkAgain.body.ids) && pgBulkAgain.body.ids.length === 0 &&
      Array.isArray(pgBulkAgain.body.audit) && pgBulkAgain.body.audit.length === 0 &&
      Array.isArray(pgBulkAgain.body.skipped) &&
      pgBulkAgain.body.skipped.length === 3 &&
      pgBulkAgain.body.skipped.every(function (one) {
        return one && one.reason === "existing";
      }) &&
      pgBulkNoAccount.status === 400 &&
      pgBulkList.status === 200 && pgBulkList.body &&
      Array.isArray(pgBulkList.body.watches) &&
      pgBulkList.body.watches.some(function (one) {
        return one && one.id === pgBulkNewId && one.country === "XB" &&
          one.path === "export" && one.note === "bulk pg newer" &&
          one.by === "USR-PGBULK";
      }) &&
      pgBulkList.body.watches.some(function (one) {
        return one && one.id === pgBulkOldId && one.country === "XC" &&
          one.path === "import" && one.note === "bulk pg older" &&
          one.by === "USR-PGBULK";
      }) &&
      pgBulkClean.status === 200 && pgBulkClean.body &&
      pgBulkClean.body.ok === true && pgBulkClean.body.removed === 2,
      JSON.stringify([pgBulk.status, pgBulkBody.restored,
        pgBulkBody.skipped, pgBulkAudit.rows.length,
        pgBulkAgain.body && pgBulkAgain.body.skipped]).slice(0, 240));

    /* ---- 12k15. Restoring the archived markets that match the archive
       filters on PostgreSQL: the rows of the account in the range of days come
       back newest first with the note and account of each row and a fresh
       previous reading, each in its own meta row with its watch.restore audit
       row in the database; a market already on the list is skipped as
       existing, another account's row is left out, the archive seeds stay, a
       bad filter is 400 and a second pass restores nothing ---- */
    const pgFiltHeaders = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.81" });
    const pgFiltAt = Date.now();
    const pgFiltDay = new Date(pgFiltAt).toISOString().slice(0, 10);
    const pgFiltExisting = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "add", country: "YF", path: "service" }) });
    const pgFiltExistingBody = (pgFiltExisting && pgFiltExisting.body) || {};
    const pgFiltExistingId = String((pgFiltExistingBody.watch &&
      pgFiltExistingBody.watch.id) || "");
    const pgFiltMeta = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgFiltSnaps = [];
    try {
      const pgFiltParsed =
        JSON.parse(String((pgFiltMeta.rows[0] || {}).value || ""));
      if (Array.isArray(pgFiltParsed)) pgFiltSnaps = pgFiltParsed;
    } catch (err) { pgFiltSnaps = []; }
    const pgFiltSeeds = [
      { country: "XD", path: "export", note: "filter pg newer",
        by: "USR-PGFILT", removedAt: pgFiltAt + 3000,
        reason: "filter pg newer reason" },
      { country: "XE", path: "import", note: "filter pg older",
        by: "USR-PGFILT", removedAt: pgFiltAt + 2000,
        reason: "filter pg older reason" },
      { country: "YF", path: "service", note: "filter pg existing",
        by: "USR-PGFILT", removedAt: pgFiltAt + 1000,
        reason: "filter pg existing reason" },
      { country: "XG", path: "domestic", note: "filter pg other account",
        by: "USR-PGOTHER", removedAt: pgFiltAt + 4000,
        reason: "filter pg other reason" }
    ];
    await pool.query(
      "insert into meta (key, value) values ($1,$2)" +
        " on conflict (key) do update set value = excluded.value",
      ["irx:watcharchive",
        JSON.stringify(pgFiltSeeds.concat(pgFiltSnaps).slice(0, 200))]);
    const pgFiltStart = Date.now();
    const pgFilt = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: "USR-PGFILT",
        from: pgFiltDay, to: pgFiltDay }) });
    const pgFiltBody = (pgFilt && pgFilt.body) || {};
    const pgFiltIds = Array.isArray(pgFiltBody.ids) ? pgFiltBody.ids : [];
    const pgFiltNewId = String(pgFiltIds[0] || "");
    const pgFiltOldId = String(pgFiltIds[1] || "");
    const pgFiltMetaRows = await pool.query(
      "select key, value from meta where key = $1 or key = $2",
      ["irx:watch:" + pgFiltNewId, "irx:watch:" + pgFiltOldId]);
    const pgFiltById = {};
    (pgFiltMetaRows.rows || []).forEach(function (row) {
      try { pgFiltById[String(row.key)] = JSON.parse(String(row.value || "")); }
      catch (err) { /* left out of the check */ }
    });
    const pgFiltNewRec = pgFiltById["irx:watch:" + pgFiltNewId] || null;
    const pgFiltOldRec = pgFiltById["irx:watch:" + pgFiltOldId] || null;
    const pgFiltAudit = await pool.query(
      "select action, actor, record_table, source, record_id, role from audit_event" +
        " where action = $1 and record_id in ($2,$3) order by id",
      ["watch.restore", pgFiltNewId, pgFiltOldId]);
    const pgFiltArchiveAfter = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgFiltAfterSnaps = [];
    try {
      const pgFiltAfterParsed =
        JSON.parse(String((pgFiltArchiveAfter.rows[0] || {}).value || ""));
      if (Array.isArray(pgFiltAfterParsed)) pgFiltAfterSnaps = pgFiltAfterParsed;
    } catch (err) { pgFiltAfterSnaps = []; }
    const pgFiltAgain = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: "USR-PGFILT",
        from: pgFiltDay, to: pgFiltDay }) });
    const pgFiltBad = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", country: "DEU" }) });
    const pgFiltList = await ask(port2, "/api/watchlist",
      { headers: { cookie: owner2.cookie } });
    const pgFiltClean = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "clear", accountId: "USR-PGFILT",
        reason: "the filter restore pg check is done" }) });
    const pgFiltCleanOnList = await ask(port2, "/api/watchlist", { method: "POST",
      headers: pgFiltHeaders,
      body: JSON.stringify({ action: "remove", id: pgFiltExistingId,
        reason: "the filter restore pg check is done" }) });
    ok("pg-flow: the owner restores the archived markets that match the account and days on PostgreSQL newest first with the note and account of each row, a fresh previous reading and its watch.restore audit row in the database, skipping an existing market as existing, leaving another account's row out, keeping the archive and restoring nothing on a second pass",
      pgFiltExisting.status === 200 &&
      pgFiltExistingId.indexOf("WCH-") === 0 &&
      pgFilt.status === 200 && pgFiltBody.ok === true &&
      pgFiltBody.account === "USR-PGFILT" && pgFiltBody.from === pgFiltDay &&
      pgFiltBody.to === pgFiltDay && pgFiltBody.restored === 2 &&
      pgFiltIds.length === 2 &&
      pgFiltNewId.indexOf("WCH-") === 0 && pgFiltOldId.indexOf("WCH-") === 0 &&
      Array.isArray(pgFiltBody.audit) && pgFiltBody.audit.length === 2 &&
      pgFiltBody.audit[0] && pgFiltBody.audit[0].action === "watch.restore" &&
      pgFiltBody.audit[0].after &&
      pgFiltBody.audit[0].after.fromRemovedAt === pgFiltAt + 3000 &&
      pgFiltBody.audit[0].after.account === "USR-PGFILT" &&
      pgFiltBody.audit[1] && pgFiltBody.audit[1].after &&
      pgFiltBody.audit[1].after.fromRemovedAt === pgFiltAt + 2000 &&
      Array.isArray(pgFiltBody.skipped) && pgFiltBody.skipped.length === 1 &&
      pgFiltBody.skipped[0] && pgFiltBody.skipped[0].country === "YF" &&
      pgFiltBody.skipped[0].path === "service" &&
      pgFiltBody.skipped[0].reason === "existing" &&
      pgFiltBody.skipped[0].removedAt === pgFiltAt + 1000 &&
      pgFiltMetaRows.rows.length === 2 &&
      pgFiltNewRec && pgFiltNewRec.country === "XD" &&
      pgFiltNewRec.path === "export" && pgFiltNewRec.note === "filter pg newer" &&
      pgFiltNewRec.by === "USR-PGFILT" && pgFiltNewRec.reading &&
      pgFiltNewRec.reading.at >= pgFiltStart &&
      pgFiltOldRec && pgFiltOldRec.country === "XE" &&
      pgFiltOldRec.path === "import" && pgFiltOldRec.note === "filter pg older" &&
      pgFiltOldRec.by === "USR-PGFILT" && pgFiltOldRec.reading &&
      pgFiltOldRec.reading.at >= pgFiltStart &&
      pgFiltAudit.rows.length === 2 &&
      pgFiltAudit.rows.every(function (row) {
        return row.action === "watch.restore" && row.actor === "USR-OWNER" &&
          row.record_table === "watches" && row.source === "watchlist" &&
          row.role === "owner" &&
          (row.record_id === pgFiltNewId || row.record_id === pgFiltOldId);
      }) &&
      pgFiltSeeds.every(function (seed) {
        return pgFiltAfterSnaps.some(function (one) {
          return one && one.country === seed.country && one.path === seed.path &&
            one.note === seed.note && one.by === seed.by &&
            one.removedAt === seed.removedAt;
        });
      }) &&
      pgFiltAgain.status === 200 && pgFiltAgain.body &&
      pgFiltAgain.body.ok === true && pgFiltAgain.body.restored === 0 &&
      Array.isArray(pgFiltAgain.body.ids) && pgFiltAgain.body.ids.length === 0 &&
      Array.isArray(pgFiltAgain.body.audit) && pgFiltAgain.body.audit.length === 0 &&
      Array.isArray(pgFiltAgain.body.skipped) &&
      pgFiltAgain.body.skipped.length === 3 &&
      pgFiltAgain.body.skipped.every(function (one) {
        return one && one.reason === "existing";
      }) &&
      pgFiltBad.status === 400 &&
      pgFiltList.status === 200 && pgFiltList.body &&
      Array.isArray(pgFiltList.body.watches) &&
      pgFiltList.body.watches.some(function (one) {
        return one && one.id === pgFiltNewId && one.country === "XD" &&
          one.path === "export" && one.note === "filter pg newer" &&
          one.by === "USR-PGFILT";
      }) &&
      pgFiltList.body.watches.some(function (one) {
        return one && one.id === pgFiltOldId && one.country === "XE" &&
          one.path === "import" && one.note === "filter pg older" &&
          one.by === "USR-PGFILT";
      }) &&
      !pgFiltList.body.watches.some(function (one) {
        return one && one.country === "XG" && one.path === "domestic";
      }) &&
      pgFiltClean.status === 200 && pgFiltClean.body &&
      pgFiltClean.body.ok === true && pgFiltClean.body.removed === 2 &&
      pgFiltCleanOnList.status === 200 && pgFiltCleanOnList.body &&
      pgFiltCleanOnList.body.ok === true,
      JSON.stringify([pgFilt.status, pgFiltBody.restored,
        pgFiltBody.skipped, pgFiltAudit.rows.length,
        pgFiltAgain.body && pgFiltAgain.body.skipped]).slice(0, 240));

    /* ---- 12k17. Queueing the daily digest for one account on PostgreSQL:
       two markets of two accounts restored from the archive have a new case
       on a fresh day; POST /api/watch-daily with the account trimmed queues
       only that account's WATCHDAY row and limits the answer's accounts,
       markets and notifications to it, an unknown account answers 200 with
       queued 0, the day's key and the watch.daily audit line are rows of the
       database, and the other account is not queued until its own pass ---- */
    const pgQday = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10);
    const pgQheaders = Object.assign({}, headers(owner2.cookie),
      { "x-forwarded-for": "198.51.100.77" });
    const pgQarchiveMeta = await pool.query(
      "select value from meta where key = $1", ["irx:watcharchive"]);
    let pgQarchiveRows = [];
    try {
      const pgQParsed = JSON.parse(String((pgQarchiveMeta.rows[0] || {}).value || ""));
      if (Array.isArray(pgQParsed)) pgQarchiveRows = pgQParsed;
    } catch (err) { pgQarchiveRows = []; }
    const pgQat = Date.now();
    const pgQseeds = [
      { country: "XH", path: "export", note: "pg daily queue account a",
        by: "USR-PGWDAY-A", removedAt: pgQat + 2000,
        reason: "pg daily queue account a reason" },
      { country: "XI", path: "export", note: "pg daily queue account b",
        by: "USR-PGWDAY-B", removedAt: pgQat + 1000,
        reason: "pg daily queue account b reason" }
    ];
    await pool.query(
      "insert into meta (key, value) values ($1,$2)" +
        " on conflict (key) do update set value = excluded.value",
      ["irx:watcharchive",
        JSON.stringify(pgQseeds.concat(pgQarchiveRows).slice(0, 200))]);
    const pgQrestoreA = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgQheaders,
      body: JSON.stringify({ action: "restore-account", account: "USR-PGWDAY-A" }) });
    const pgQrestoreB = await ask(port2, "/api/watch-archive", { method: "POST",
      headers: pgQheaders,
      body: JSON.stringify({ action: "restore-account", account: "USR-PGWDAY-B" }) });
    const pgQreqA = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "export", destCountry: "XH" }) });
    const pgQreqB = await ask(port2, "/api/requests", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "export", destCountry: "XI" }) });
    const pgQcaseId = String((pgQreqB.body && pgQreqB.body.id) || "");
    const pgQplan = await ask(port2, "/api/watch-daily?day=" + pgQday,
      { headers: { cookie: owner2.cookie } });
    const pgQplanRows = (pgQplan.body && pgQplan.body.rows) || [];
    const pgQplanA = pgQplanRows.filter(function (one) {
      return one && one.accountId === "USR-PGWDAY-A";
    })[0] || null;
    const pgQplanB = pgQplanRows.filter(function (one) {
      return one && one.accountId === "USR-PGWDAY-B";
    })[0] || null;
    const pgQrunA = await ask(port2, "/api/watch-daily", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ day: pgQday, account: "  USR-PGWDAY-A  " }) });
    const pgQrunABody = pgQrunA.body || {};
    const pgQnotesA = Array.isArray(pgQrunABody.notifications) ? pgQrunABody.notifications : [];
    const pgQmadeA = pgQnotesA[0] || null;
    const pgQoutboxA = await pool.query(
      "select id, to_ref, idempotency_key from outbox where idempotency_key like $1",
      ["WATCHDAY:" + pgQday + ":%"]);
    const pgQauditA = await pool.query(
      "select action, record_table, source, record_id, role from audit_event" +
        " where action = $1 and record_id = $2",
      ["watch.daily", String((pgQmadeA && pgQmadeA.outboxId) || "")]);
    const pgQreadB = await ask(port2, "/api/watch-daily?day=" + pgQday +
      "&account=USR-PGWDAY-B", { headers: { cookie: owner2.cookie } });
    const pgQreadBRow = ((pgQreadB.body && pgQreadB.body.rows) || []).filter(function (one) {
      return one && one.accountId === "USR-PGWDAY-B";
    })[0] || null;
    ok("pg-flow: queueing the daily digest for one account on PostgreSQL queues only that account's outbox row with the day's key and its watch.daily audit row in the database, limits the answer to that account and leaves the other unqueued",
      pgQrestoreA.status === 200 && pgQrestoreB.status === 200 &&
      pgQreqA.status === 200 && pgQreqB.status === 200 &&
      pgQcaseId.indexOf("REQ-") === 0 &&
      pgQplan.status === 200 && Boolean(pgQplanA) && Boolean(pgQplanB) &&
      pgQplanA.queued === false && pgQplanB.queued === false &&
      pgQrunA.status === 200 && pgQrunABody.ok === true &&
      pgQrunABody.day === pgQday && pgQrunABody.queued === 1 &&
      pgQrunABody.accounts === 1 && pgQrunABody.markets === 1 &&
      pgQnotesA.length === 1 && Boolean(pgQmadeA) &&
      pgQmadeA.accountId === "USR-PGWDAY-A" &&
      pgQmadeA.key === "WATCHDAY:" + pgQday + ":USR-PGWDAY-A" &&
      pgQrunA.text.indexOf("USR-PGWDAY-B") === -1 &&
      pgQrunA.text.indexOf("@") === -1 && pgQrunA.text.indexOf("REQ-") === -1 &&
      pgQrunA.text.indexOf(pgQcaseId) === -1 &&
      pgQoutboxA.rows.length === 1 &&
      pgQoutboxA.rows[0].to_ref === "USR-PGWDAY-A" &&
      pgQoutboxA.rows[0].idempotency_key === pgQmadeA.key &&
      pgQauditA.rows.length === 1 &&
      pgQauditA.rows[0].record_table === "outbox" &&
      pgQauditA.rows[0].source === "watchlist" &&
      pgQauditA.rows[0].role === "owner" &&
      pgQreadB.status === 200 && Boolean(pgQreadBRow) &&
      pgQreadBRow.queued === false &&
      ((pgQreadB.body && pgQreadB.body.queuedDigests) || []).length === 0,
      JSON.stringify([pgQrunA.status, pgQrunABody.queued, pgQrunABody.accounts,
        pgQnotesA.length, pgQoutboxA.rows.length, pgQauditA.rows.length,
        pgQreadBRow && pgQreadBRow.queued]).slice(0, 240));
    const pgQnobody = await ask(port2, "/api/watch-daily", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ day: pgQday, account: "  USR-NOBODY  " }) });
    const pgQnobodyBody = pgQnobody.body || {};
    const pgQoutboxStill = await pool.query(
      "select id from outbox where idempotency_key like $1",
      ["WATCHDAY:" + pgQday + ":%"]);
    const pgQrunB = await ask(port2, "/api/watch-daily", { method: "POST",
      headers: headers(owner2.cookie),
      body: JSON.stringify({ day: pgQday, account: "USR-PGWDAY-B" }) });
    const pgQrunBBody = pgQrunB.body || {};
    const pgQnotesB = Array.isArray(pgQrunBBody.notifications) ? pgQrunBBody.notifications : [];
    const pgQmadeB = pgQnotesB[0] || null;
    const pgQoutboxBoth = await pool.query(
      "select id, to_ref, idempotency_key from outbox where idempotency_key like $1" +
        " order by id", ["WATCHDAY:" + pgQday + ":%"]);
    const pgQauditBoth = await pool.query(
      "select action, record_table, source, record_id from audit_event" +
        " where action = $1 and record_id in ($2,$3)",
      ["watch.daily", String((pgQmadeA && pgQmadeA.outboxId) || ""),
        String((pgQmadeB && pgQmadeB.outboxId) || "")]);
    const pgQclean = [];
    for (const pgQaccount of ["USR-PGWDAY-A", "USR-PGWDAY-B"]) {
      pgQclean.push(await ask(port2, "/api/watchlist", { method: "POST",
        headers: pgQheaders,
        body: JSON.stringify({ action: "clear", accountId: pgQaccount,
          reason: "the pg daily queue account check is done" }) }));
    }
    ok("pg-flow: the daily digest queue pass for an unknown account answers 200 with queued 0 and queues nobody, a later pass queues the other account's own row, and the day's outbox rows and watch.daily audit rows are in the database",
      pgQnobody.status === 200 && pgQnobodyBody.ok === true &&
      pgQnobodyBody.day === pgQday && pgQnobodyBody.queued === 0 &&
      pgQnobodyBody.accounts === 0 && pgQnobodyBody.markets === 0 &&
      Array.isArray(pgQnobodyBody.notifications) &&
      pgQnobodyBody.notifications.length === 0 &&
      pgQoutboxStill.rows.length === 1 &&
      pgQrunB.status === 200 && pgQrunBBody.ok === true &&
      pgQrunBBody.queued >= 1 && pgQrunBBody.accounts === 1 &&
      pgQnotesB.length === pgQrunBBody.queued &&
      pgQnotesB.every(function (one) {
        return one && one.accountId === "USR-PGWDAY-B" &&
          one.key === "WATCHDAY:" + pgQday + ":USR-PGWDAY-B";
      }) &&
      pgQrunB.text.indexOf("USR-PGWDAY-A") === -1 &&
      pgQrunB.text.indexOf("@") === -1 && pgQrunB.text.indexOf("REQ-") === -1 &&
      pgQrunB.text.indexOf(pgQcaseId) === -1 &&
      pgQoutboxBoth.rows.length === 2 &&
      pgQoutboxBoth.rows[0].to_ref === "USR-PGWDAY-A" &&
      pgQoutboxBoth.rows[1].to_ref === "USR-PGWDAY-B" &&
      pgQoutboxBoth.rows[0].idempotency_key === "WATCHDAY:" + pgQday + ":USR-PGWDAY-A" &&
      pgQoutboxBoth.rows[1].idempotency_key === "WATCHDAY:" + pgQday + ":USR-PGWDAY-B" &&
      pgQauditBoth.rows.length === 2 &&
      pgQauditBoth.rows.every(function (one) {
        return one && one.record_table === "outbox" &&
          one.source === "watchlist";
      }) &&
      pgQclean.every(function (one) { return one && one.status === 200; }),
      JSON.stringify([pgQnobody.status, pgQnobodyBody.queued,
        pgQrunB.status, pgQrunBBody.queued, pgQoutboxBoth.rows.length,
        pgQauditBoth.rows.length]).slice(0, 240));

    /* ---- 13. The rows are in the database itself, not only in a view of it ---- */
    const stored = await pool.query(
      "select count(*)::int as n from requests where id = $1", [reqId]);
    const storedOffers = await pool.query(
      "select count(*)::int as n from offers where request_id = $1 and supplier_id = $2",
      [reqId, "SUP-000002"]);
    const storedDeals = await pool.query(
      "select count(*)::int as n from deals where id = $1", [dealId]);
    const storedAudit = await pool.query(
      "select count(*)::int as n from audit_event where action = $1 and record_id = $2",
      ["deal.create", dealId]);
    ok("pg-flow: the case, its offer, its deal and its audit line are rows of the tables themselves",
      stored.rows[0].n === 1 && storedOffers.rows[0].n === 1 &&
      storedDeals.rows[0].n === 1 && storedAudit.rows[0].n >= 1,
      JSON.stringify([stored.rows[0].n, storedOffers.rows[0].n,
        storedDeals.rows[0].n, storedAudit.rows[0].n]).slice(0, 180));

    const metaRows = await pool.query(
      "select key from meta where key like $1 or key like $2 or key like $3 or key like $4",
      ["irx:neg:" + negId, "irx:contract:" + ctrId, "irx:doc:" + docId,
        "irx:ticket:" + ticketId]);
    ok("pg-flow: the negotiation, the contract, the document and the ticket are meta rows of this database",
      metaRows.rows.length === 4, metaRows.rows.length + " of 4");
  } catch (err) {
    ok("pg-flow: the flow test completes", false, (err && err.stack) || String(err));
  } finally {
    await stopServer(server1);
    await stopServer(server2);
    try { await pool.end(); } catch (err) {}
  }

  if (failures.length) {
    console.error("[irx] stage-b-pg-flow FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] stage-b-pg-flow: " + passed +
    " checks passed on PostgreSQL (one chain, a real restart, isolation, permissions)");
  process.exit(0);
}

main().catch(function (err) {
  console.error("[irx] stage-b-pg-flow failed:", (err && err.stack) || err);
  process.exit(1);
});
