/* Targeted checks for the lightweight Barter & Trade Exchange board and the
   provider-independent Owner understanding pass. Memory preview only; no
   database, external service, provider, message or identity disclosure. */
const { spawn } = require("child_process");
const path = require("path");
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 15).toString("base64");
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = "irx-barter-test-session-secret-not-real-0123456789";
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
let passed = 0; const failed = [];
function ok(name, cond, detail) { if (cond) { passed += 1; return; } failed.push(name + (detail ? " (" + String(detail).slice(0, 180) + ")" : "")); }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
async function ask(port, p, opts) {
  const res = await fetch("http://127.0.0.1:" + port + p, Object.assign({ redirect: "manual" }, opts || {}));
  const text = await res.text(); let body = null; try { body = JSON.parse(text); } catch (e) { body = null; }
  return { status: res.status, body: body, text: text, headers: res.headers };
}
async function main() {
  const port = 18200;
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server", "index.js")], {
    env: Object.assign({}, process.env, { PORT: String(port), IRX_ENV: "preview",
      DATABASE_URL: "", DATABASE_URL_DEV: "", OWNER_PASSWORD: "barter-owner-pass-9",
      OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", OWNER_EMAIL: "owner@example.com",
      OWNER_NAME: "Barter Test Owner", IRX_MFA_KEY: process.env.IRX_MFA_KEY,
      SESSION_SECRET: process.env.SESSION_SECRET, OWNER_ALLOW_NO_MFA: "1", IRX_AI_OFF: "1",
      TELEGRAM_BOT_TOKEN: "", SMTP_URL: "", WHATSAPP_TOKEN: "", WHATSAPP_PHONE_ID: "",
      INSTAGRAM_TOKEN: "", IRX_API_KEY: "", IRX_READ_KEY: "" }),
    stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", function (c) { log += String(c); });
  child.stderr.on("data", function (c) { log += String(c); });
  let up = false;
  for (let i = 0; i < 120; i += 1) {
    try { if ((await ask(port, "/api/health")).status === 200) { up = true; break; } } catch (e) { /* wait */ }
    await wait(150);
  }
  ok("the preview server starts for barter and assistant checks", up, log.slice(0, 200));
  if (!up) return;
  try {
    const oLogin = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "barter-owner-pass-9" }) });
    const oCookie = String(oLogin.headers.get("set-cookie") || "").split(";")[0];
    const oHead = { "content-type": "application/json", "x-irx-csrf": "1", cookie: oCookie };
    const inv = await ask(port, "/api/accounts", { method: "POST", headers: oHead,
      body: JSON.stringify({ action: "invite", name: "Barter Member",
        email: "barter.member@example.com", role: "supplier" }) });
    const token = String((inv.body && inv.body.token) || "");
    const mId = String((inv.body && inv.body.account && inv.body.account.id) || "");
    await ask(port, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "barter-member-pass-9" }) });
    const mLogin = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "barter.member@example.com", password: "barter-member-pass-9" }) });
    const mCookie = String(mLogin.headers.get("set-cookie") || "").split(";")[0];
    const mHead = { "content-type": "application/json", "x-irx-csrf": "1", cookie: mCookie };

    ok("the barter board is closed without a session", (await ask(port, "/api/barter")).status === 401);
    const made = await ask(port, "/api/barter", { method: "POST", headers: oHead,
      body: JSON.stringify({ action: "create", kind: "offer", title: "Pistachio exchange",
        description: "Offer pistachios for dates", country: "IR", market: "Gulf",
        quantity: 200, unit: "kg", conditions: "exchange only",
        confidentialNotes: "owner phone +98 000" }) });
    const id = String((made.body && made.body.item && made.body.item.id) || "");
    ok("a barter request is created in review with its confidential note stored for management",
      made.status === 200 && id.indexOf("BTR-") === 0 && made.body.item.status === "review" &&
      made.body.item.confidentialNotes === "owner phone +98 000", made.text.slice(0, 180));
    const memberDraft = await ask(port, "/api/barter", { headers: { cookie: mCookie } });
    ok("an unpublished request is not shown to other signed-in members",
      memberDraft.status === 200 && !memberDraft.body.items.some(function (x) { return x.id === id; }));
    const pub = await ask(port, "/api/barter", { method: "POST", headers: oHead,
      body: JSON.stringify({ action: "review", id: id, status: "published", reviewNote: "ok" }) });
    ok("management publishes the request", pub.status === 200 && pub.body.item.status === "published");
    const memberView = await ask(port, "/api/barter?q=Pistachio", { headers: { cookie: mCookie } });
    const seen = (memberView.body.items || []).filter(function (x) { return x.id === id; })[0] || {};
    ok("published discovery hides confidential notes and creator/contact data",
      memberView.status === 200 && Boolean(seen.id) && seen.confidentialNotes === undefined &&
      seen.createdBy === undefined && seen.interests === undefined &&
      memberView.text.indexOf("+98 000") === -1);
    const inter = await ask(port, "/api/barter", { method: "POST", headers: mHead,
      body: JSON.stringify({ action: "interest", id: id, message: "interested" }) });
    ok("a signed-in member expresses interest without identity disclosure",
      inter.status === 200 && inter.body.ok === true && inter.body.contactDisclosed === false &&
      inter.body.interest.id.indexOf("INT-") === 0);
    const inter2 = await ask(port, "/api/barter", { method: "POST", headers: mHead,
      body: JSON.stringify({ action: "interest", id: id }) });
    ok("the same account cannot duplicate an expression of interest",
      inter2.status === 409 && inter2.body.duplicate === true);
    const mgr = await ask(port, "/api/barter?q=Pistachio", { headers: { cookie: oCookie } });
    const mgrSeen = (mgr.body.items || []).filter(function (x) { return x.id === id; })[0] || {};
    ok("management sees the private note and interest list",
      mgrSeen.confidentialNotes === "owner phone +98 000" &&
      Array.isArray(mgrSeen.interests) && mgrSeen.interests.length === 1 &&
      mgrSeen.interests[0].accountId === mId);
    const caseMade = await ask(port, "/api/barter", { method: "POST", headers: oHead,
      body: JSON.stringify({ action: "case", id: id,
        interestId: mgrSeen.interests[0].id }) });
    ok("management creates a follow-up case reference without direct contact",
      caseMade.status === 200 && String(caseMade.body.caseRef).indexOf("BAR-CASE-") === 0 &&
      caseMade.body.item.interests[0].status === "case");

    const analyzed = await ask(port, "/api/assistant/analyze", { method: "POST", headers: oHead,
      body: JSON.stringify({ subject: "پیشنهاد همکاری", text: "We offer exclusive supply for USD 25,000 with penalty and guarantee. Direct payment outside IRX is required urgently.", previousText: "Supply offer for USD 20,000" }) });
    ok("the local Owner understanding pass returns a Persian management summary and Owner-approval risk",
      analyzed.status === 200 && analyzed.body.ok === true && analyzed.body.provider === "heuristic" &&
      analyzed.body.automatic === false && analyzed.body.level === "owner_approval" &&
      analyzed.body.summary.indexOf("خلاصهٔ مدیریتی") >= 0 &&
      analyzed.body.amounts.some(function (a) { return a.indexOf("25,000") >= 0; }) &&
      analyzed.body.suspicious.length >= 1 && analyzed.body.comparison &&
      analyzed.body.comparison.addedAmounts.some(function (a) { return a.indexOf("25,000") >= 0; }) &&
      analyzed.body.requiresOwnerApproval === true);
  } finally {
    await new Promise(function (r) { if (child.exitCode !== null) return r(); child.once("exit", r); child.kill("SIGKILL"); });
  }
}
main().then(function () {
  if (failed.length) { console.error("[irx] barter-assistant FAILED: " + failed.length + " failed, " + passed + " passed"); failed.forEach(function (x) { console.error("  - " + x); }); process.exit(1); }
  console.log("[irx] barter-assistant passed: " + passed + " checks (memory only, no network)");
}).catch(function (e) { console.error("[irx] barter-assistant crashed: " + (e && e.stack || e)); process.exit(1); });
