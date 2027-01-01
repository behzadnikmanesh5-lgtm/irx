/* IRX — targeted checks for international member profiles and the communication
   centre. No database, no network, no external message and no secrets: synthetic
   records in memory only. */
const { spawn } = require("child_process");
const nodePath = require("path");
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 13).toString("base64");
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET = "irx-member-test-session-secret-not-real-0123456789";
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";

const members = require("../server/members.js");
const accounts = require("../server/accounts.js");
const parties = require("../server/parties.js");
const acquisition = require("../server/acquisition.js");
const commcenter = require("../server/commcenter.js");
const rbac = require("../server/rbac.js");

const failures = [];
let passed = 0;
function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 200) + ")" : ""));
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
    OWNER_PASSWORD: "member-owner-pass-9", OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com", OWNER_NAME: "Member Test Owner",
    IRX_MFA_KEY: Buffer.alloc(32, 13).toString("base64"),
    SESSION_SECRET: "irx-member-test-session-secret-not-real-0123456789",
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

async function httpSuite() {
  const port = 18198;
  const server = await startServer(port);
  ok("the HTTP server starts for the member/communication checks", server.up === true,
    server.log().slice(0, 300));
  if (!server.up) return;
  try {
    const login = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "member-owner-pass-9" }) });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the owner signs in for the member/communication HTTP checks",
      login.status === 200 && Boolean(cookie));
    const ownerHead = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };

    const madeParty = await ask(port, "/api/parties", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Rhein Handel GmbH",
        country: "DE", city: "Köln",
        profile: { tradingName: "Rhein Handel", registrationNumber: "HRB 777",
          registrationCountry: "DE", address: "Ringstrasse 2", representativeName: "Lena Klein",
          representativePosition: "Director", businessEmail: "lena@example.com",
          businessPhone: "+49 221 555 0100", preferredLanguage: "ar",
          businessActivities: ["wholesale"], productsServices: ["pistachios"] } }) });
    const partyId = String((madeParty.body && madeParty.body.party && madeParty.body.party.id) || "");
    ok("a company with an international profile is registered over HTTP",
      madeParty.status === 200 && partyId.indexOf("BUY-") === 0 &&
      madeParty.body.party.profile.tradingName === "Rhein Handel", madeParty.text.slice(0, 200));

    const invited = await ask(port, "/api/accounts", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "invite", name: "Lena Klein",
        email: "lena.member@example.com", role: "sales", partyId: partyId,
        profile: { country: "DE", city: "Köln", address: "Ringstrasse 2",
          postalCode: "50667", phone: "+49 221 555 0100", language: "ar",
          businessActivity: "wholesale", businessRole: "director" } }) });
    const token = String((invited.body && invited.body.token) || "");
    const accountId = String((invited.body && invited.body.account && invited.body.account.id) || "");
    ok("a member account is invited with its international profile and linked company",
      invited.status === 200 && Boolean(token) && accountId.indexOf("USR-") === 0 &&
      invited.body.account.partyId === partyId, invited.text.slice(0, 200));
    const accepted = await ask(port, "/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "member-strong-pass-9" }) });
    const memberLogin = await ask(port, "/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "lena.member@example.com", password: "member-strong-pass-9" }) });
    const memberCookie = String(memberLogin.headers.get("set-cookie") || "").split(";")[0];
    ok("the invited member activates and signs in", accepted.status === 200 &&
      memberLogin.status === 200 && Boolean(memberCookie));
    const memberHead = { "content-type": "application/json", "x-irx-csrf": "1", cookie: memberCookie };

    const anonymousMembers = await ask(port, "/api/members");
    const anonymousInbox = await ask(port, "/api/inbox");
    ok("member directory and conversation inbox stay closed without a session",
      anonymousMembers.status === 401 && anonymousInbox.status === 401);

    const profileGet = await ask(port, "/api/profile", { headers: { cookie: memberCookie } });
    ok("a signed-in member reads their own profile and linked company",
      profileGet.status === 200 && profileGet.body.ok === true &&
      profileGet.body.account.id === accountId &&
      profileGet.body.account.profile.city === "Köln" &&
      profileGet.body.company && profileGet.body.company.id === partyId &&
      profileGet.body.company.profile.registrationNumber === "HRB 777");
    const profilePost = await ask(port, "/api/profile", { method: "POST", headers: memberHead,
      body: JSON.stringify({ name: "Lena Klein", profile: { country: "DE", city: "Bonn",
        address: "Marktplatz 5", postalCode: "53111", phone: "+49 228 555 0100",
        language: "zh", businessActivity: "food trade", businessRole: "owner" },
        company: { tradingName: "Rhein Handel Bonn", address: "Marktplatz 5", city: "Bonn",
          preferredLanguage: "zh",
          businessActivities: ["food trade", "import"], productsServices: ["dates"] } }) });
    ok("a member updates their own profile and linked company over HTTP",
      profilePost.status === 200 && profilePost.body.account.profile.city === "Bonn" &&
      profilePost.body.account.profile.language === "zh" &&
      profilePost.body.company.profile.tradingName === "Rhein Handel Bonn");

    const dirGet = await ask(port, "/api/members?country=DE&language=zh", { headers: { cookie: cookie } });
    ok("management finds the member and company by country and language",
      dirGet.status === 200 && dirGet.body.ok === true &&
      dirGet.body.members.some(function (one) { return one.id === accountId && one.email === "lena.member@example.com"; }) &&
      dirGet.body.companies.some(function (one) { return one.id === partyId; }));

    const conv = await ask(port, "/api/inbox", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "create", subject: "Rhein Handel inquiry",
        memberId: accountId, partyId: partyId, channel: "internal",
        followUp: { due: "2026-12-31", note: "send the offer" } }) });
    const convId = String((conv.body && conv.body.conversation && conv.body.conversation.id) || "");
    ok("management opens a conversation over the unified inbox route",
      conv.status === 200 && convId.indexOf("CNV-") === 0,
      conv.text.slice(0, 200));
    const sent = await ask(port, "/api/inbox", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "message", id: convId, dir: "out", lang: "fa",
        text: "پیام اصلی", translations: { en: { text: "Original message in English" } } }) });
    ok("a multilingual message and its optional translation are recorded over HTTP",
      sent.status === 200 && sent.body.message.text === "پیام اصلی" &&
      sent.body.message.translations.en.text === "Original message in English" &&
      sent.body.delivery.external === false);
    const noted = await ask(port, "/api/inbox", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "note", id: convId, note: "private manager note" }) });
    ok("the internal note is stored over HTTP", noted.status === 200 && noted.body.ok === true);

    const ownerInbox = await ask(port, "/api/inbox?memberId=" + encodeURIComponent(accountId),
      { headers: { cookie: cookie } });
    const memberInbox = await ask(port, "/api/inbox", { headers: { cookie: memberCookie } });
    ok("management sees the conversation with its private note, the member sees only the member view",
      ownerInbox.status === 200 && ownerInbox.body.conversations.length >= 1 &&
      JSON.stringify(ownerInbox.body.conversations[0].notes).indexOf("private manager note") >= 0 &&
      memberInbox.status === 200 && memberInbox.body.conversations.length === 1 &&
      memberInbox.body.conversations[0].notes === undefined &&
      JSON.stringify(memberInbox.body).indexOf("private manager note") === -1);

    const tplGet = await ask(port, "/api/templates", { headers: { cookie: cookie } });
    const tplRender = await ask(port, "/api/templates", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "render", id: "cooperation_invitation", lang: "en",
        values: { name: "Lena Klein", company: "Rhein Handel", product: "pistachios" } }) });
    ok("templates are readable and render locally over HTTP",
      tplGet.status === 200 && tplGet.body.templates.length >= 7 &&
      tplRender.status === 200 && tplRender.body.body.indexOf("Lena Klein") >= 0 &&
      tplRender.body.translation.automatic === false);
  } finally {
    await stopServer(server);
  }
}

async function main() {
  accounts.forget();
  parties.forget();
  await acquisition.attach(null);
  await parties.attach(null);
  await accounts.attach(null);
  await commcenter.attach(null);

  const owner = { id: "USR-OWNER", role: "owner", name: "Owner" };
  const manager = { id: "USR-MANAGER", role: "manager", name: "Manager" };

  /* Individual profile validation and persistence on the existing account record. */
  const badCountry = members.cleanIndividualProfile({ country: "DEU" }, {});
  ok("an individual country must be two letters", badCountry.ok === false &&
    /two-letter/.test(String(badCountry.error)));
  const badLang = members.cleanIndividualProfile({ language: "not a tag" }, {});
  ok("an invalid preferred language tag is refused", badLang.ok === false);
  const openLang = members.cleanIndividualProfile({ language: "pt-BR" }, {});
  ok("a language outside the initial presets is accepted (no fixed whitelist)",
    openLang.ok === true && openLang.profile.language === "pt-br");
  const partyMade = await parties.create({ kind: "buyer", company: "Nordhandel GmbH",
    officialName: "Nordhandel GmbH", country: "DE", city: "Hamburg",
    contact: { name: "Anna Weber", email: "anna@example.com", phone: "+49 40 123456" },
    profile: { tradingName: "Nordhandel", registrationNumber: "HRB 12345",
      registrationCountry: "DE", headquartersAddress: "Hafenstrasse 1",
      representativeName: "Anna Weber", representativePosition: "Director",
      businessEmail: "office@example.com", businessPhone: "+49 40 555000",
      preferredLanguage: "ar", businessActivities: ["food import", "wholesale"],
      productsServices: ["pistachios", "dates"] } }, owner);
  ok("an international company profile is saved on the existing party record", partyMade.ok === true &&
    partyMade.party && partyMade.party.id.indexOf("BUY-") === 0 &&
    partyMade.party.registryIds.indexOf("HRB12345") !== -1);
  const partyRow = await parties.find(partyMade.party && partyMade.party.id);
  const partyId = partyRow && partyRow.id;
  ok("the saved company profile keeps its fields", Boolean(partyRow) &&
    partyRow.profile.tradingName === "Nordhandel" &&
    partyRow.profile.registrationNumber === "HRB 12345" &&
    partyRow.profile.address === "Hafenstrasse 1" &&
    partyRow.profile.businessActivities.join(",") === "food import,wholesale" &&
    partyRow.profile.productsServices.join(",") === "pistachios,dates");

  const invite = await accounts.create({ name: "Anna Weber", email: "anna@example.com",
    role: "sales", partyId: partyId,
    profile: { country: "DE", city: "Hamburg", address: "Hafenstrasse 1",
      postalCode: "20457", phone: "+49 40 123456", language: "ar",
      businessActivity: "food import", businessRole: "managing director" } });
  ok("an account invitation accepts an international profile", invite.ok === true &&
    invite.account.profile.country === "DE" && invite.account.profile.language === "ar" &&
    invite.account.partyId === partyId);
  const updated = await accounts.updateProfile(invite.account.id, { name: "Anna Weber",
    profile: { country: "DE", city: "Bremen", language: "zh", businessActivity: "trade" } },
    { id: owner.id, role: "owner" });
  ok("a member can complete and update the individual profile", updated.ok === true &&
    updated.account.profile.city === "Bremen" && updated.account.profile.country === "DE" &&
    updated.account.profile.language === "zh" && updated.account.name === "Anna Weber");

  const salesView = parties.view(partyRow, { id: "USR-SALES", role: "sales" }, {});
  const ownerView = parties.view(partyRow, owner, {});
  ok("private company profile fields are kept to the private roles",
    salesView.contact === null && salesView.profile.businessEmail === undefined &&
    ownerView.profile.businessEmail === "office@example.com" &&
    ownerView.profile.registrationNumber === "HRB 12345");
  const salesProfileUpdate = await parties.updateProfile({ id: partyRow.id,
    tradingName: "Nordhandel Trading", preferredLanguage: "zh" }, owner);
  ok("a company profile can be updated without changing its verification status",
    salesProfileUpdate.ok === true && salesProfileUpdate.party.profile.tradingName === "Nordhandel Trading" &&
    salesProfileUpdate.party.status === partyRow.status);

  /* Directory search and privacy. */
  const accountRows = await accounts.list();
  const partyRows = (await parties.list(owner, {}, {})).parties || [];
  const dir = members.directory({ who: owner, accounts: accountRows, companies: partyRows,
    conversations: [], filters: { country: "DE", language: "zh" }, storage: "memory" });
  ok("the directory finds the international member and company by country and language",
    dir.ok === true && dir.members.length === 1 && dir.members[0].id === invite.account.id &&
    dir.members[0].profile.city === "Bremen" && dir.members[0].email === "anna@example.com" &&
    dir.companies.length >= 1);
  const dirSales = members.directory({ who: { id: "USR-OTHER", role: "sales" },
    accounts: accountRows, companies: partyRows, conversations: [],
    filters: {}, storage: "memory" });
  ok("a role without private-contact rights sees the directory with contacts withheld",
    dirSales.members.length === 1 && dirSales.members[0].contactWithheld === true &&
    dirSales.members[0].email === undefined && dirSales.companies[0].contact === undefined);

  /* Conversation record, scoping, notes, multilingual message and manual translation. */
  const context = { accounts: accountRows, parties: await parties.every(),
    requests: [{ id: "REQ-1" }], deals: [{ id: "DEAL-1" }] };
  const created = await commcenter.createConversation({ subject: "Pistachio inquiry",
    memberId: invite.account.id, channel: "internal", assignee: manager.id,
    followUp: { due: "2026-12-31", note: "call about offer" },
    links: { requestId: "REQ-1" } }, owner, context);
  ok("a conversation record is created with member, company, subject, channel and trade link",
    created.ok === true && created.conversation.id.indexOf("CNV-") === 0 &&
    created.conversation.memberId === invite.account.id &&
    created.conversation.partyId === partyId &&
    created.conversation.subject === "Pistachio inquiry" &&
    created.conversation.links.requestId === "REQ-1" &&
    created.conversation.followUp.due === "2026-12-31");
  const convId = created.conversation.id;

  const msgOut = await commcenter.conversationAction({ action: "message", id: convId,
    dir: "out", lang: "fa", text: "سلام، پیشنهاد ما آماده است",
    translations: { en: { text: "Hello, our offer is ready" } } }, manager, context);
  ok("outgoing multilingual message preserves the original and stores an optional translation",
    msgOut.ok === true && msgOut.message.lang === "fa" &&
    msgOut.message.text === "سلام، پیشنهاد ما آماده است" &&
    msgOut.message.translations.en.text === "Hello, our offer is ready" &&
    msgOut.delivery.external === false && msgOut.conversation.status === "replied");
  const messageId = msgOut.message.id;
  const tr = await commcenter.conversationAction({ action: "translate", id: convId,
    messageId: messageId, targetLang: "zh", text: "您好，我们的报价已准备好" }, manager, context);
  ok("a manual translation is stored without replacing the original message",
    tr.ok === true && tr.translation.automatic === false &&
    tr.translation.originalPreserved === true && tr.message.text === "سلام، پیشنهاد ما آماده است" &&
    tr.message.translations.zh.text === "您好，我们的报价已准备好" &&
    tr.message.translations.en.text === "Hello, our offer is ready");
  const lowTr = await commcenter.conversationAction({ action: "translate", id: convId,
    messageId: messageId, targetLang: "ru", text: "Тестовый перевод", confidence: "low" }, manager, context);
  ok("a low-confidence translation is flagged uncertain while the original stays intact",
    lowTr.ok === true && lowTr.message.translations.ru.uncertain === true &&
    lowTr.message.translations.ru.confidence === "low" &&
    lowTr.message.text === "سلام، پیشنهاد ما آماده است");
  const detected = await commcenter.conversationAction({ action: "message", id: convId,
    dir: "in", visibleToMember: false,
    text: "سلام، این پیام آزمایشی برای تشخیص زبان است" }, manager, context);
  ok("message language is detected locally when not declared and marked heuristic",
    detected.ok === true && detected.message.lang === "fa" &&
    detected.message.detectedLang === "fa" &&
    detected.message.langConfidence === "high", JSON.stringify(detected.message || {}).slice(0, 180));
  const mediaMsg = await commcenter.conversationAction({ action: "message", id: convId,
    dir: "in", lang: "fa", text: "", visibleToMember: false,
    media: [{ kind: "image", sourceName: "invoice.jpg",
      originalText: "فاکتور ۲۵۰ دلار", translation: { lang: "en", text: "Invoice USD 250",
        confidence: "low" } }] }, manager, context);
  ok("provider-independent image/audio/document/meeting content keeps original and translation separate",
    mediaMsg.ok === true && mediaMsg.message.media.length === 1 &&
    mediaMsg.message.media[0].kind === "image" &&
    mediaMsg.message.media[0].originalText === "فاکتور ۲۵۰ دلار" &&
    mediaMsg.message.media[0].translations.en.text === "Invoice USD 250" &&
    mediaMsg.message.media[0].translations.en.uncertain === true &&
    mediaMsg.message.media[0].provider === "none" &&
    mediaMsg.message.media[0].status === "provided");
  const pendingMedia = await commcenter.conversationAction({ action: "message", id: convId,
    dir: "in", lang: "en", text: "", visibleToMember: false,
    media: [{ kind: "voice", sourceName: "voice-note.ogg" }] }, manager, context);
  ok("an audio/voice item without supplied transcript waits for an approved provider, without calling one",
    pendingMedia.ok === true && pendingMedia.message.media[0].kind === "voice" &&
    pendingMedia.message.media[0].status === "pending_provider" &&
    pendingMedia.message.media[0].originalText === "" &&
    pendingMedia.message.media[0].provider === "none");
  const note = await commcenter.conversationAction({ action: "note", id: convId,
    note: "internal: confirm the buyer budget before release" }, manager, context);
  ok("an internal management note is stored separately from member-visible messages",
    note.ok === true && note.note.internal === true && note.conversation.notes.length === 1);
  const upd = await commcenter.conversationAction({ action: "update", id: convId,
    status: "pending", followUp: { due: "2026-12-30", note: "waiting documents", done: false },
    links: { dealId: "DEAL-1" } }, manager, context);
  ok("conversation status, follow-up and deal link can be updated",
    upd.ok === true && upd.conversation.status === "pending" &&
    upd.conversation.followUp.note === "waiting documents" &&
    upd.conversation.links.dealId === "DEAL-1");

  const ownerList = await commcenter.listConversations({ who: owner, filters: { q: "Pistachio" } });
  const memberList = await commcenter.listConversations({ who: { id: invite.account.id, role: "sales",
    partyId: partyId } });
  const outsiderList = await commcenter.listConversations({ who: { id: "USR-OUT", role: "sales" } });
  const memberView = memberList.conversations[0] || null;
  const ownerConv = ownerList.conversations[0] || null;
  ok("the conversation is visible to management and its own member, not to another account",
    ownerList.conversations.length === 1 && memberList.conversations.length === 1 &&
    outsiderList.conversations.length === 0 && ownerConv.notes.length === 1);
  ok("the member-facing view hides internal notes and management history",
    Boolean(memberView) && memberView.notes === undefined && memberView.history === undefined &&
    JSON.stringify(memberView).indexOf("confirm the buyer budget") === -1 &&
    memberView.messages.length === 1);
  const supplierNote = await commcenter.conversationAction({ action: "note", id: convId,
    note: "supplier cannot add internal notes" }, { id: invite.account.id, role: "supplier" }, context);
  ok("a supplier member cannot add an internal management note", supplierNote.ok === false &&
    supplierNote.status === 403);

  /* Templates: seven prepared kinds, five languages, controlled placeholders. */
  const tplList = await commcenter.listTemplates();
  ok("the seven prepared multilingual templates exist",
    tplList.ok === true && tplList.templates.length >= 7 &&
    tplList.templates.every(function (one) {
      return ["en", "fa", "ar", "zh", "ru"].every(function (lang) { return Boolean(one.languages[lang]); });
    }));
  const render = commcenter.renderTemplate({ id: "welcome", lang: "en",
    values: { name: "Anna Weber" } });
  ok("a template renders its controlled placeholders locally without a provider",
    render.ok === true && render.subject.indexOf("Welcome") >= 0 &&
    render.text === undefined && render.body.indexOf("Anna Weber") !== -1 &&
    render.translation.automatic === false);
  const badTpl = await commcenter.saveTemplate({ id: "bad", name: "Bad",
    languages: { en: { subject: "Hi", body: "Hello {{secretField}}" } } }, owner);
  ok("an unknown template placeholder is refused", badTpl.ok === false &&
    /placeholders allowed/.test(String(badTpl.error)));
  const goodTpl = await commcenter.saveTemplate({ id: "custom_ar", name: "Custom Arabic",
    category: "introduction",
    languages: { ar: { subject: "مرحبا {{name}}", body: "نص تجريبي" },
      zh: { subject: "你好 {{name}}", body: "测试内容" },
      ru: { subject: "Здравствуйте {{name}}", body: "Тест" } } }, owner);
  ok("a template can store Arabic, Chinese and Russian content",
    goodTpl.ok === true && goodTpl.template.languages.ar.body === "نص تجريبي" &&
    goodTpl.template.languages.zh.body === "测试内容" &&
    goodTpl.template.languages.ru.body === "Тест");

  /* Channel status distinguishes implemented/configured/connected/verified/disabled. */
  const status = commcenter.channelStatus();
  const internal = (status.channels || []).filter(function (one) { return one.id === "internal"; })[0] || {};
  const email = (status.channels || []).filter(function (one) { return one.id === "email"; })[0] || {};
  ok("channel status separates implemented, configured, connected, verified and disabled",
    status.ok === true && internal.implemented === true && internal.state === "operationally_verified" &&
    email.implemented === false && email.connected === false && email.disabled === true &&
    status.translation.automatic === false);

  ok("the new routes carry explicit permissions",
    rbac.permissionFor("GET", "/api/members") === "party:read" &&
    rbac.permissionFor("POST", "/api/inbox") === "message:write" &&
    rbac.permissionFor("POST", "/api/profile") === "state:read" &&
    rbac.permissionFor("GET", "/api/templates") === "message:read");

  await httpSuite();
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] membercenter FAILED: " + failures.length + " failed, " +
      passed + " passed");
    failures.forEach(function (one) { console.error("  - " + one); });
    process.exit(1);
  }
  console.log("[irx] membercenter passed: " + passed + " checks (memory only, no network)");
}).catch(function (err) {
  console.error("[irx] membercenter crashed: " + (err && err.stack || err));
  process.exit(1);
});
