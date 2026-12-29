/* IRX — architecture persistence on a disposable PostgreSQL.

   The canonical product and its supplier offering, a public demand record, an
   outreach thread, a logistics referral with its actual receipt, and an explicit
   contact release are written through the real HTTP server, the process is
   stopped and started again on the same database, and every record is read back
   through the API. The meta rows and audit lines are counted in PostgreSQL
   itself, so "persisted" is a query and not a view.

   Runs only when IRX_PG_TEST_URL is set, only on a local or test database, and
   drops that database's public schema. It never opens DATABASE_URL, never sends
   an external message and never touches the live database. */
const { spawn } = require("child_process");
const nodePath = require("path");

if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 13).toString("base64");
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-architecture-pg-session-secret-not-real-0123456789";

const URL_ = String(process.env.IRX_PG_TEST_URL || "").trim();
const OWNER_EMAIL = "arch-owner@irx.test";
const OWNER_PASS = "arch-pg-owner-pass-9";
const SIGNING_KEY = "arch-pg-signing-key-000000000000";
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 220) + ")" : ""));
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

function safe(raw) {
  let parsed = null;
  try { parsed = new URL(raw); } catch (err) { return { ok: false, why: "not a URL" }; }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return { ok: false, why: "not a postgres URL" };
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

async function startServer(port, dbUrl) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: dbUrl,
    OWNER_PASSWORD: OWNER_PASS, OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_EMAIL: OWNER_EMAIL, OWNER_NAME: "Architecture PG Owner",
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
  let health = null;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; health = res.body; break; }
    } catch (err) { /* starting */ }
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

async function login(port) {
  const out = await ask(port, "/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1" },
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASS }) });
  return { status: out.status, body: out.body,
    cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

async function main() {
  if (!URL_) {
    console.log("[irx] architecture-pg: skipped (IRX_PG_TEST_URL is not set)");
    return;
  }
  const checked = safe(URL_);
  if (!checked.ok) {
    console.error("[irx] architecture-pg: " + checked.why + "; nothing ran");
    process.exit(1);
  }
  const { Client, Pool } = require("pg");
  const pool = new Pool({ connectionString: URL_, ssl: false, max: 2 });
  const port = 8194;
  let server = null;
  try {
    const client = new Client({ connectionString: URL_, ssl: false });
    await client.connect();
    try {
      await client.query("drop schema public cascade");
      await client.query("create schema public");
    } finally {
      await client.end();
    }

    /* A fresh schema, then migrations 001 to 005 by the real command, so the
       audit table and trade tables exist as they do on a deployed database. */
    const db = require("../server/db.js");
    await db.ensure(pool);
    const migrate = require("./migrate.js");
    const savedEnv = {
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
    function restoreEnv(key, value) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    restoreEnv("IRX_ENV", savedEnv.IRX_ENV);
    restoreEnv("DATABASE_URL_DEV", savedEnv.DATABASE_URL_DEV);
    restoreEnv("IRX_MIGRATE", savedEnv.IRX_MIGRATE);
    restoreEnv("IRX_DEV_DB_FINGERPRINT", savedEnv.IRX_DEV_DB_FINGERPRINT);
    restoreEnv("BACKUP_SIGNING_KEY", savedEnv.BACKUP_SIGNING_KEY);
    restoreEnv("IRX_MIGRATE_COLUMNS", savedEnv.IRX_MIGRATE_COLUMNS);
    ok("architecture-pg: migrations 001 to 005 run on the disposable database",
      migrated === "", migrated);

    server = await startServer(port, URL_);
    ok("architecture-pg: the server starts on the disposable database",
      server.up === true && server.health && server.health.storage === "postgres",
      JSON.stringify(server.health || server.log().slice(0, 300)).slice(0, 260));
    if (!server.up) return;

    const signed = await login(port);
    const owner = signed.cookie;
    ok("architecture-pg: the owner signs in", signed.status === 200 && Boolean(owner));

    const supplierParty = await ask(port, "/api/parties", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "create", kind: "supplier", company: "PG Arch Supplier Co",
        country: "IR", contact: { name: "PG Arch Person", email: "pg.arch.supplier@example.com",
          phone: "+98 912 555 8001" } }) });
    const supplierId = String(supplierParty.body && supplierParty.body.party &&
      supplierParty.body.party.id || "");
    const buyerParty = await ask(port, "/api/parties", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "create", kind: "buyer", company: "PG Arch Buyer Co",
        country: "DE", contact: { name: "PG Arch Buyer", email: "pg.arch.buyer@example.com",
          phone: "+49 40 555 8002" } }) });
    const buyerId = String(buyerParty.body && buyerParty.body.party &&
      buyerParty.body.party.id || "");
    ok("architecture-pg: the supplier and buyer companies are written",
      supplierParty.status === 200 && supplierId.indexOf("SUP-") === 0 &&
      buyerParty.status === 200 && buyerId.indexOf("BUY-") === 0,
      JSON.stringify([supplierParty.status, supplierId, supplierParty.body,
        buyerParty.status, buyerId, buyerParty.body]).slice(0, 240));

    const pDiscover = await ask(port, "/api/products", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "discover", product: "PG Persistent Pistachio",
        category: "food", source: "public trade directory",
        sourceUrl: "https://directory.example/pg-pistachio",
        evidence: "the public directory lists PG Persistent Pistachio" }) });
    const pRegister = await ask(port, "/api/products", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "register", product: "PG Persistent Pistachio",
        partyId: supplierId, supplierName: "PG Arch Supplier Co",
        supplierKey: supplierId, email: "pg.arch.supplier@example.com",
        confirmed: true, moq: "3 t", unit: "t", specs: [["grade", "A"]] }) });
    const productId = String(pRegister.body && pRegister.body.product &&
      pRegister.body.product.id || "");
    ok("architecture-pg: the product and its confirmed supplier offering are written",
      pDiscover.status === 200 && pRegister.status === 200 &&
      productId.indexOf("PRD-") === 0 && pRegister.body.product.confirmedSuppliers === 1);

    const demand = await ask(port, "/api/demand-intel", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "add", title: "PG persistent demand",
        product: "PG Persistent Pistachio", category: "food", country: "DE",
        qty: "40", unit: "t", path: "import", source: "public procurement portal",
        sourceUrl: "https://tender.example/pg-1", evidence: "published notice",
        sourceQuality: 5, publishedAt: "2026-12-27" }) });
    const demandId = String(demand.body && demand.body.demand && demand.body.demand.id || "");
    ok("architecture-pg: the public demand record is written",
      demand.status === 200 && demandId.indexOf("DMD-") === 0);

    const outreach = await ask(port, "/api/outreach", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "prepare", partyId: supplierId,
        purpose: "cooperation", template: "initial", channel: "email",
        product: "PG Persistent Pistachio" }) });
    const outreachId = String(outreach.body && outreach.body.outreach &&
      outreach.body.outreach.id || "");
    ok("architecture-pg: the partner outreach thread is written",
      outreach.status === 200 && outreachId.indexOf("OUTR-") === 0);

    const contactRelease = await ask(port, "/api/disclosure", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "contact-release", subjectId: supplierId,
        recipientId: buyerId, fields: ["email", "phone"], purpose: "PG contact introduction" }) });
    const releaseId = String(contactRelease.body && contactRelease.body.contactRelease &&
      contactRelease.body.contactRelease.id || "");
    ok("architecture-pg: the explicit contact release is written",
      contactRelease.status === 200 && releaseId.indexOf("CNR-") === 0,
      JSON.stringify([contactRelease.status, contactRelease.body]).slice(0, 240));

    const provider = await ask(port, "/api/providers", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ name: "PG Arch Logistics Co", country: "IR",
        kinds: ["forwarder"], licence: { number: "PG-LIC-1", validUntil: "2028-01-01" },
        contact: { name: "PG Provider", email: "pg.arch.provider@example.com" } }) });
    const providerId = String(provider.body && provider.body.provider &&
      provider.body.provider.id || "");
    const referral = await ask(port, "/api/referrals", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "create", providerId: providerId,
        customerPartyId: buyerId, basis: "percent_of_service_fee",
        baseMinor: 200000, rateBp: 1000, currency: "USD" }) });
    const referralId = String(referral.body && referral.body.referral &&
      referral.body.referral.id || "");
    const eligible = await ask(port, "/api/referrals", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "eligible", id: referralId, note: "service done" }) });
    const receipt = await ask(port, "/api/referrals", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ action: "receive", id: referralId, amountMinor: 20000,
        ref: "PG-BANK-1", receiptId: "PG-RCP-1", day: "2026-12-28" }) });
    ok("architecture-pg: the logistics referral, its eligibility and its actual receipt are written",
      provider.status === 200 && referral.status === 200 &&
      eligible.status === 200 && receipt.status === 200 &&
      receipt.body.referral.status === "received" &&
      receipt.body.referral.receivedMinor === 20000);

    const pgCase = await ask(port, "/api/requests", { method: "POST", headers: headers(owner),
      body: JSON.stringify({ product: "PG Persistent Pistachio", qty: 30, unit: "t",
        path: "import", destCountry: "DE", partyId: buyerId }) });
    const pgCaseId = String(pgCase.body && pgCase.body.id || "");
    const pgCaseSupplier = await ask(port, "/api/requests", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "supplier-add", id: pgCaseId,
        supplierId: supplierId }) });
    const pgCaseOffer = await ask(port, "/api/requests", { method: "POST",
      headers: headers(owner),
      body: JSON.stringify({ action: "offer-add", id: pgCaseId,
        supplierId: supplierId, price: 5000, currency: "USD" }) });
    ok("architecture-pg: the opportunity case, its supplier and offer are written",
      pgCase.status === 200 && pgCaseId.indexOf("REQ-") === 0 &&
      pgCaseSupplier.status === 200 && pgCaseOffer.status === 200);

    await stopServer(server);
    server = null;
    await wait(700);
    server = await startServer(port, URL_);
    ok("architecture-pg: the server restarts on the same database",
      server.up === true && server.health && server.health.storage === "postgres",
      JSON.stringify(server.health || server.log().slice(0, 240)).slice(0, 240));
    if (!server.up) return;

    const after = await login(port);
    const cookie = after.cookie;
    ok("architecture-pg: the owner signs in after the restart", after.status === 200 && Boolean(cookie));

    const productsAfter = await ask(port, "/api/products", { headers: { cookie: cookie } });
    const productRow = ((productsAfter.body && productsAfter.body.products) || []).filter(function (one) {
      return one.id === productId;
    })[0] || {};
    const publicAfter = await ask(port, "/api/public/products?q=" +
      encodeURIComponent("PG Persistent Pistachio"));
    ok("architecture-pg: the product, its source history and its confirmed offering read back after restart",
      productsAfter.status === 200 && productRow.id === productId &&
      productRow.status === "confirmed" &&
      productRow.origin && productRow.origin.kind === "ai_discovered" &&
      productRow.offerings.length === 1 && productRow.offerings[0].confirmed === true &&
      productRow.offerings[0].partyId === supplierId &&
      productRow.offerings[0].moq === "3 t" &&
      publicAfter.status === 200 && publicAfter.body.products.length === 1 &&
      publicAfter.body.products[0].suppliers === 1,
      JSON.stringify([productRow, publicAfter.body]).slice(0, 240));

    const demandAfter = await ask(port, "/api/demand-intel?raw=1", { headers: { cookie: cookie } });
    ok("architecture-pg: the public demand record reads back after restart",
      demandAfter.status === 200 &&
      (demandAfter.body.records || []).some(function (one) {
        return one.id === demandId && one.sourceQuality === 5 &&
          one.publishedAt === "2026-12-27";
      }));
    const demandRanked = await ask(port, "/api/demand-intel?product=" +
      encodeURIComponent("PG Persistent Pistachio") + "&country=DE&path=import",
      { headers: { cookie: cookie } });
    const demandSupply = ((demandRanked.body && demandRanked.body.rows) || [])[0] || {};
    ok("architecture-pg: the demand desk reads the persisted supplier offering after restart",
      demandRanked.status === 200 &&
      (demandSupply.supply && demandSupply.supply.offerings || []).some(function (one) {
        return one.productId === productId && one.partyId === supplierId &&
          one.confirmed === true;
      }),
      JSON.stringify(demandSupply.supply || {}).slice(0, 240));
    const opportunityAfter = await ask(port, "/api/opportunity?caseId=" +
      encodeURIComponent(pgCaseId), { headers: { cookie: cookie } });
    const opportunitySupplier = ((opportunityAfter.body && opportunityAfter.body.opportunity &&
      opportunityAfter.body.opportunity.suppliers) || []).filter(function (one) {
      return one.supplierId === supplierId;
    })[0] || {};
    ok("architecture-pg: the central opportunity reads back after restart with its supplier and offer and no transaction claim",
      opportunityAfter.status === 200 &&
      opportunityAfter.body.opportunity.product.canonicalId === productId &&
      opportunitySupplier.offers.length === 1 &&
      opportunitySupplier.offers[0].price === 5000 &&
      opportunityAfter.body.opportunity.outcome === "negotiated" &&
      opportunityAfter.body.opportunity.completedTransaction === false &&
      opportunityAfter.body.opportunity.ownerAuthorizations.some(function (one) {
        return one.id === releaseId && one.fields.indexOf("email") !== -1 &&
          one.fields.indexOf("phone") !== -1;
      }) &&
      opportunityAfter.text.indexOf("pg.arch.buyer@example.com") === -1 &&
      opportunityAfter.text.indexOf("pg.arch.supplier@example.com") === -1,
      JSON.stringify(opportunityAfter.body && opportunityAfter.body.opportunity).slice(0, 240));
    const outreachAfter = await ask(port, "/api/outreach?id=" + encodeURIComponent(outreachId),
      { headers: { cookie: cookie } });
    ok("architecture-pg: the outreach thread reads back after restart",
      outreachAfter.status === 200 && outreachAfter.body.outreach &&
      outreachAfter.body.outreach.id === outreachId &&
      outreachAfter.body.outreach.messages.length === 1);
    const releaseAfter = await ask(port, "/api/disclosure?contactId=" + encodeURIComponent(releaseId),
      { headers: { cookie: cookie } });
    ok("architecture-pg: the explicit contact release and its fields read back after restart",
      releaseAfter.status === 200 && releaseAfter.body && releaseAfter.body.contactRelease &&
      releaseAfter.body.contactRelease.id === releaseId &&
      releaseAfter.body.released && releaseAfter.body.released.email === "pg.arch.supplier@example.com" &&
      releaseAfter.body.released.phone === "+98 912 555 8001",
      JSON.stringify([releaseId, releaseAfter.status, releaseAfter.body]).slice(0, 240));
    const referralAfter = await ask(port, "/api/referrals?id=" + encodeURIComponent(referralId),
      { headers: { cookie: cookie } });
    ok("architecture-pg: the referral, expected commission and actual receipt read back after restart",
      referralAfter.status === 200 && referralAfter.body.referral &&
      referralAfter.body.referral.id === referralId &&
      referralAfter.body.referral.expectedMinor === 20000 &&
      referralAfter.body.referral.receivedMinor === 20000 &&
      referralAfter.body.referral.status === "received" &&
      referralAfter.body.referral.receipts.some(function (one) {
        return one.id === "PG-RCP-1" && one.ref === "PG-BANK-1";
      }));

    const meta = await pool.query(
      "select key from meta where key = $1 or key = $2 or key = $3 or key = $4 or key = $5 or key like $6",
      ["irx:product:" + productId, "irx:demandintel:" + demandId,
        "irx:outreach:" + outreachId, "irx:contactrelease:" + releaseId,
        "irx:referral:" + referralId, "irx:offering:%"]);
    const keys = meta.rows.map(function (one) { return one.key; });
    const count = await pool.query(
      "select count(*)::int as n from meta where key like $1 or key like $2 or key like $3 or key like $4 or key like $5 or key like $6",
      ["irx:product:%", "irx:offering:%", "irx:demandintel:%", "irx:outreach:%",
        "irx:contactrelease:%", "irx:referral:%"]);
    const audit = await pool.query(
      "select action from audit_event where action in ('product.discover','product.supplierConfirmed'," +
      "'demand.add','contact.release','outreach.prepare','referral.create','referral.eligible','referral.receipt')");
    const actions = audit.rows.map(function (one) { return one.action; });
    ok("architecture-pg: the records live in PostgreSQL meta and the audit lines are in audit_event",
      keys.some(function (one) { return one === "irx:product:" + productId; }) &&
      keys.some(function (one) { return one.indexOf("irx:offering:") === 0; }) &&
      keys.some(function (one) { return one === "irx:demandintel:" + demandId; }) &&
      keys.some(function (one) { return one === "irx:outreach:" + outreachId; }) &&
      keys.some(function (one) { return one === "irx:contactrelease:" + releaseId; }) &&
      keys.some(function (one) { return one === "irx:referral:" + referralId; }) &&
      count.rows[0].n >= 6 &&
      ["product.discover", "product.supplierConfirmed", "demand.add", "contact.release",
        "outreach.prepare", "referral.create", "referral.eligible", "referral.receipt"]
        .every(function (one) { return actions.indexOf(one) >= 0; }),
      JSON.stringify({ keys: keys.slice(0, 10), count: count.rows[0].n,
        actions: actions.slice(0, 12) }).slice(0, 260));
  } finally {
    if (server) await stopServer(server);
    try { await pool.end(); } catch (err) {}
  }
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] architecture-pg FAILED: " + failures.length + " failed, " +
      passed + " passed");
    failures.forEach(function (one) { console.error("  - " + one); });
    process.exit(1);
  }
  console.log("[irx] architecture-pg passed: " + passed + " checks");
}).catch(function (err) {
  console.error("[irx] architecture-pg crashed: " + (err && err.stack || err));
  process.exit(1);
});
