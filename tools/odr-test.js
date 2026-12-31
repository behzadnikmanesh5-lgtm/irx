/* IRX — targeted checks for the Owner Decision Register. The register is in
   memory for this suite: no database, no network outside 127.0.0.1, no secret
   and no external message. It proves owner-only changes, version history,
   topic-limited grants, owner-only full access and audit lines. */
const { spawn } = require("child_process");
const nodePath = require("path");
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 14).toString("base64");
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = "irx-odr-test-session-secret-not-real-0123456789";
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";

const failures = [];
let passed = 0;
function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 220) + ")" : ""));
}
function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
async function ask(port, path, options) {
  const res = await fetch("http://127.0.0.1:" + port + path, Object.assign({ redirect: "manual" }, options || {}));
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (err) { body = null; }
  return { status: res.status, text: text, body: body, headers: res.headers };
}
async function startServer(port) {
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", DATABASE_URL: "", DATABASE_URL_DEV: "",
    OWNER_PASSWORD: "odr-owner-pass-9", OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com", OWNER_NAME: "ODR Test Owner",
    IRX_MFA_KEY: Buffer.alloc(32, 14).toString("base64"),
    SESSION_SECRET: "irx-odr-test-session-secret-not-real-0123456789",
    OWNER_ALLOW_NO_MFA: "1", IRX_AI_OFF: "1",
    TELEGRAM_BOT_TOKEN: "", SMTP_URL: "", WHATSAPP_TOKEN: "", WHATSAPP_PHONE_ID: "",
    INSTAGRAM_TOKEN: "", IRX_API_KEY: "", IRX_READ_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")],
    { env: env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", function (c) { log += String(c); });
  child.stderr.on("data", function (c) { log += String(c); });
  let up = false;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await ask(port, "/api/health");
      if (res.status === 200) { up = true; break; }
    } catch (err) { /* starting */ }
    await wait(150);
  }
  return { child: child, up: up, log: function () { return log; } };
}
function stopServer(server) {
  return new Promise(function (resolve) {
    if (!server || !server.child || server.child.exitCode !== null) { resolve(); return; }
    server.child.once("exit", function () { resolve(); });
    server.child.kill("SIGKILL");
  });
}

async function main() {
  const port = 18199;
  const server = await startServer(port);
  ok("the HTTP server starts for the ODR checks", server.up === true,
    server.log().slice(0, 300));
  if (!server.up) return;
  try {
    const ownerLogin = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "odr-owner-pass-9" }) });
    const ownerCookie = String(ownerLogin.headers.get("set-cookie") || "").split(";")[0];
    const ownerHead = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerCookie };
    ok("the owner signs in for the ODR checks",
      ownerLogin.status === 200 && Boolean(ownerCookie));

    const anonymous = await ask(port, "/api/odr");
    ok("the Owner Decision Register is closed without a session",
      anonymous.status === 401);

    const full = await ask(port, "/api/odr", { headers: { cookie: ownerCookie } });
    const fullDecisions = (full.body && full.body.decisions) || [];
    const oldRate = fullDecisions.filter(function (one) { return one.id === "OD-02"; })[0] || null;
    const agreed = fullDecisions.filter(function (one) { return one.id === "OD-29-03"; })[0] || null;
    ok("the owner reads the full register with current and superseded decisions",
      full.status === 200 && full.body && full.body.full === true &&
      fullDecisions.length >= 10 && Boolean(oldRate) && oldRate.status === "superseded" &&
      oldRate.wording.indexOf("15%") >= 0 && Boolean(agreed) &&
      agreed.status === "active" && agreed.topic === "commission" &&
      Array.isArray(agreed.changeHistory), full.text.slice(0, 180));

    const invited = await ask(port, "/api/accounts", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "invite", name: "ODR Reader",
        email: "odr.reader@example.com", role: "sales" }) });
    const token = String((invited.body && invited.body.token) || "");
    const readerId = String((invited.body && invited.body.account &&
      invited.body.account.id) || "");
    await ask(port, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "odr-reader-pass-9" }) });
    const readerLogin = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "odr.reader@example.com",
        password: "odr-reader-pass-9" }) });
    const readerCookie = String(readerLogin.headers.get("set-cookie") || "").split(";")[0];
    const readerHead = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: readerCookie };
    ok("an ordinary account is created and signs in for the grant checks",
      invited.status === 200 && readerId.indexOf("USR-") === 0 &&
      readerLogin.status === 200 && Boolean(readerCookie));

    const denied = await ask(port, "/api/odr", { headers: { cookie: readerCookie } });
    ok("without an explicit grant an account is refused the register",
      denied.status === 403 && denied.body && denied.body.ok === false);

    const grant = await ask(port, "/api/odr", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "grant", accountId: readerId, topics: ["commission"],
        authorization: "ODR test owner authorization", note: "commission work only" }) });
    ok("the owner grants one account one topic, with the authorization recorded",
      grant.status === 200 && grant.body && grant.body.ok === true &&
      grant.body.grant.active === true &&
      grant.body.grant.topics.join(",") === "commission" &&
      grant.body.grant.note === "commission work only", grant.text.slice(0, 180));

    const limited = await ask(port, "/api/odr", { headers: { cookie: readerCookie } });
    const limitedRows = (limited.body && limited.body.decisions) || [];
    const limitedAgreed = limitedRows.filter(function (one) { return one.id === "OD-29-03"; })[0] || null;
    ok("the granted account reads only active policy text of its granted topic, not history or evidence",
      limited.status === 200 && limited.body && limited.body.full === false &&
      limitedRows.length >= 1 && Boolean(limitedAgreed) &&
      limitedRows.every(function (one) {
        return one.topic === "commission" && one.status === "active" &&
          one.approvalEvidence === undefined && one.changeHistory === undefined;
      }) && limitedAgreed.wording.indexOf("By Agreement") >= 0);
    ok("the granted account cannot read a topic outside its grant",
      (await ask(port, "/api/odr?topic=identity", { headers: { cookie: readerCookie } })).status === 403);
    ok("a non-owner cannot change a decision",
      (await ask(port, "/api/odr", { method: "POST", headers: readerHead,
        body: JSON.stringify({ action: "set", id: "OD-29-03", topic: "commission",
          status: "active", wording: "changed by a non-owner",
          approvalEvidence: "none", authorization: "none" }) })).status === 403);

    const changed = await ask(port, "/api/odr", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "set", id: "OD-29-03", topic: "commission",
        status: "active", wording: "Commission and representative reward terms are By Agreement. " +
          "Terms are agreed and approved for each collaboration before work begins.",
        approvalEvidence: "Owner directive test revision",
        authorization: "ODR test owner authorization", changeNote: "test revision" }) });
    ok("the owner changes a decision and the previous wording and version are preserved",
      changed.status === 200 && changed.body && changed.body.ok === true &&
      changed.body.decision.version === 2 &&
      changed.body.decision.previousVersion &&
      changed.body.decision.previousVersion.version === 1 &&
      changed.body.decision.previousVersion.wording.indexOf("No fixed commission rate") >= 0 &&
      changed.body.decision.changeHistory.some(function (one) {
        return one && one.authorization === "ODR test owner authorization" &&
          one.note === "test revision";
      }), changed.text.slice(0, 180));
    ok("a change without Owner approval evidence is refused",
      (await ask(port, "/api/odr", { method: "POST", headers: ownerHead,
        body: JSON.stringify({ action: "set", id: "OD-29-03", topic: "commission",
          status: "active", wording: "A wording with no evidence at all",
          authorization: "test" }) })).status === 400);
    ok("the Owner's authorization is recorded even though the decision's meaning is changed only by the owner",
      changed.body && Array.isArray(changed.body.decision.changeHistory));

    const grantsRead = await ask(port, "/api/odr?grants=1", { headers: { cookie: ownerCookie } });
    ok("the owner reads the grant list with its account and topics",
      grantsRead.status === 200 && Array.isArray(grantsRead.body.grants) &&
      grantsRead.body.grants.some(function (one) {
        return one.accountId === readerId && one.active === true &&
          one.topics.join(",") === "commission";
      }));
    const revoked = await ask(port, "/api/odr", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "revoke", accountId: readerId,
        authorization: "ODR test owner authorization", note: "work finished" }) });
    ok("the owner revokes the grant and the account is refused again",
      revoked.status === 200 && revoked.body.grant.active === false &&
      (await ask(port, "/api/odr", { headers: { cookie: readerCookie } })).status === 403);

    const audit = await ask(port, "/api/audit?limit=100", { headers: { cookie: ownerCookie } });
    const trail = (audit.body && audit.body.trail) || [];
    ok("the register's reads and changes are in the audit trail without decision contents",
      audit.status === 200 && trail.some(function (one) { return one.action === "odr.grant"; }) &&
      trail.some(function (one) { return one.action === "odr.change"; }) &&
      trail.some(function (one) { return one.action === "odr.read"; }) &&
      trail.every(function (one) {
        return String(one.note || "").indexOf("Commission and representative reward") === -1;
      }));
  } finally {
    await stopServer(server);
  }
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] odr FAILED: " + failures.length + " failed, " + passed + " passed");
    failures.forEach(function (one) { console.error("  - " + one); });
    process.exit(1);
  }
  console.log("[irx] odr passed: " + passed + " checks (memory only, no network)");
}).catch(function (err) {
  console.error("[irx] odr crashed: " + (err && err.stack || err));
  process.exit(1);
});
