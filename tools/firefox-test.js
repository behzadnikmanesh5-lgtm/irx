/* IRX — the Stage B pages in a real Firefox, driven over the W3C WebDriver
   protocol with the fetch Node already has: no npm package, no published page.

   Why this file exists: the browser suite until now was Chrome over the DevTools
   protocol, which says nothing about the other engine a buyer may open the desk
   in. The runner image carries Firefox and geckodriver, so the same command page
   is loaded, signed in, measured and switched to Persian here as well, at the
   desktop (1280×800) and the phone (430×932) window sizes.

   What is claimed, and what is not: every check below ran in this Firefox; the
   screenshots are kept for the owner. Safari (WebKit) and a real Android device
   are NOT in this runner, and this file does not pretend they are. */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const nodePath = require("path");

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
/* Synthetic preview/test opt-in and session signing secret, not real secrets. */
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-test-session-secret-not-real-0123456789abcdef";

const OWNER_PASS = "browser-owner-pass-9";
const ROLE_PASS = "firefox-role-pass-9";
const PORT = 8122;
const BASE = "http://127.0.0.1:" + PORT;
const SHOTS = nodePath.join(__dirname, "..", "browser-shots");
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) { passed += 1; return; }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

async function ask(path, options) {
  const res = await fetch(BASE + path, Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

/* One role account made the way the server makes one: the owner invites it and
   the invitation's own token is accepted with a password. The session of the
   browser is still the browser's own: this only makes the account it signs in
   with through the portal's form. */
async function inviteAccount(ownerCookie, name, email, role) {
  const invited = await ask("/api/accounts", { method: "POST",
    headers: headers(ownerCookie),
    body: JSON.stringify({ action: "invite", name: name, email: email, role: role }) });
  const token = String((invited.body && invited.body.token) || "");
  if (invited.status !== 200 || !token) return false;
  const accepted = await ask("/api/accounts/accept", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: token, password: ROLE_PASS }) });
  return accepted.status === 200;
}

function setValueScript(selector, value) {
  return "(function(){var el=document.querySelector(" + JSON.stringify(selector) + ");" +
    "if(!el)return false;el.value=" + JSON.stringify(value) + ";" +
    "el.dispatchEvent(new Event('input',{bubbles:true}));" +
    "el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()";
}

function submitScript(selector) {
  return "(function(){var el=document.querySelector(" + JSON.stringify(selector) + ");" +
    "if(!el)return false;el.requestSubmit();return true;})()";
}

function clickScript(selector) {
  return "(function(){var el=document.querySelector(" + JSON.stringify(selector) + ");" +
    "if(!el)return false;el.click();return true;})()";
}

function firstExisting(list) {
  for (const one of list.filter(Boolean)) {
    try {
      fs.accessSync(one, fs.constants.X_OK);
      return one;
    } catch (err) { /* the next name */ }
  }
  return "";
}

function geckoPath() {
  const dir = String(process.env.GECKOWEBDRIVER || "");
  return firstExisting([dir ? nodePath.join(dir, "geckodriver") : "",
    dir, "/usr/local/share/gecko_driver/geckodriver", "/usr/local/bin/geckodriver",
    "/usr/bin/geckodriver"]);
}

/* One WebDriver call: POST or GET to the driver with its JSON body, and the value
   the protocol puts under `value`. A driver error is raised with its own words so
   a failure names what the browser refused. */
async function drive(port, method, path, body) {
  const res = await fetch("http://127.0.0.1:" + port + path, {
    method: method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  const answer = parse(text) || {};
  if (answer.value && answer.value.error) {
    const info = answer.value;
    throw new Error("webdriver: " + String(info.error || "") + " " +
      String(info.message || "").split("\n")[0]);
  }
  return answer.value === undefined ? answer : answer.value;
}

/* The WebDriver protocol runs this string as the BODY of a function, so a script
   written as an expression yields nothing unless it is returned. Chrome's
   DevTools protocol evaluates the same text as an expression, which is why the
   one suite writes `(function(){…})()` and this one has to say `return`. */
function body(script) {
  const text = String(script || "").trim();
  if (/^return\b/.test(text)) return text;
  return "return " + text;
}

async function waitFor(port, session, expression, timeout) {
  const until = Date.now() + (timeout || 10000);
  while (Date.now() < until) {
    try {
      const answer = await drive(port, "POST", "/session/" + session + "/execute/sync", {
        script: body(expression), args: []
      });
      if (answer) return true;
    } catch (err) { /* the page is still loading or the node is not there yet */ }
    await wait(150);
  }
  return false;
}

async function run(port, session, script) {
  return drive(port, "POST", "/session/" + session + "/execute/sync",
    { script: body(script), args: [] });
}

  /* The requests the page itself makes need the signed-in cookie, and a script
     that fetches is a promise this protocol does not wait for unless the script
     calls its callback. A plain XMLHttpRequest in the same-origin page does wait,
     so the page's own records are read that way here and the session is never
     handed out of the browser. */
  const FIRST_CASE = "(function(){var x=new XMLHttpRequest();" +
    "x.open('GET','/api/requests',false);x.setRequestHeader('Accept','application/json');x.send();" +
    "try{var d=JSON.parse(x.responseText||'{}');var rows=(d&&d.requests)||[];" +
    "return rows.length?String(rows[0].id):'';}catch(err){return '';}})()";

async function shot(port, session, name) {
  try {
    fs.mkdirSync(SHOTS, { recursive: true });
    const data = await drive(port, "GET", "/session/" + session + "/screenshot");
    fs.writeFileSync(nodePath.join(SHOTS, name + ".png"), Buffer.from(String(data), "base64"));
  } catch (err) { /* a picture is for the owner, not a check */ }
}

/* The page as the reader sees it: the width of the document against the window,
   the panels that are actually shown, the columns of the KPI row and the height
   in screens. The same measures the Chrome suite takes, so the two engines are
   compared on one set of numbers and not on two opinions. */
const MEASURE = "(function(){var v=document.getElementById('view');" +
  "function shown(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
  "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
  "var panels=v?Array.prototype.filter.call(v.querySelectorAll('.panel'),shown).length:-1;" +
  "var k=v?v.querySelector('.kpis'):null;" +
  "var cols=k?String(getComputedStyle(k).gridTemplateColumns||'').split(' ').filter(Boolean).length:0;" +
  "return {inner:window.innerWidth,height:window.innerHeight," +
  "scroll:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth," +
  "bodyW:document.body.scrollWidth," +
  "screens:window.innerHeight?Math.round((document.documentElement.scrollHeight/window.innerHeight)*100)/100:0," +
  "panels:panels,kpiCols:cols,lang:document.documentElement.lang," +
  "dir:document.documentElement.dir,title:document.title," +
  "viewport:Boolean(document.querySelector('meta[name=viewport]'))};})()";

const ROOMS = [
  ["emailMgmt", "[data-room-act=mail-load]", "email"],
  ["opportunities", "#oppLoadForm", "opportunities"],
  ["users", "#usrInviteForm", "users"],
  ["services", "#svcCreateForm", "services"],
  ["security", "#securityOut", "security"],
  ["readiness", "#readinessOut", "readiness"],
  ["documents", "#docUploadForm", "documents"],
  ["tickets", "#ticketCreateForm", "tickets"],
  ["logistics", "#shipCreateForm", "logistics"],
  ["negotiations", "#negOpenForm", "negotiations"],
  ["contracts", "#ctrCreateForm", "contracts"],
  ["market", "#mktImportForm", "market"],
  ["listings", "#listingCreateForm", "listings"]
];

/* The rooms that render buttons and no form: their page is read and their
   actions are buttons, so a form count is not the measure of them. */
const NO_FORM_ROOMS = ["emailMgmt", "security", "readiness"];

async function pageSuite(port, session, label, width, height, wanted) {
  await drive(port, "POST", "/session/" + session + "/window/rect",
    { width: width, height: height, x: 0, y: 0 });
  /* Every suite loads the page anew, not a hash move inside the page that ran
     before: the query makes the navigation a real document load. */
  await drive(port, "POST", "/session/" + session + "/url",
    { url: BASE + "/irx-command.html?run=" + label + "-" + Date.now() });
  const gate = await waitFor(port, session, "!!document.getElementById('p')", 15000);
  const gateShape = await run(port, session,
    "(function(){return {lang:document.documentElement.lang,dir:document.documentElement.dir," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth," +
    "height:window.innerHeight," +
    "hasPassword:!!document.querySelector('input[type=password]')};})()");
  ok(label + ": the owner gate is served, RTL and fits the window",
    gate && gateShape && gateShape.hasPassword === true &&
    gateShape.lang === "fa" && gateShape.dir === "rtl" &&
    gateShape.width <= gateShape.inner + 1, JSON.stringify(gateShape));

  /* The layout is chosen by the viewport the window really has, not by the size
     that was requested: the headless Firefox on this runner keeps a minimum
     window width (a 430 px request is measured at 500 px). The page's own
     breakpoint is 760 px, so the measured width decides mobile or desktop, and
     the measured size is printed so no reader mistakes the two. */
  const mobile = Boolean(gateShape && gateShape.inner <= 760);
  console.log("[irx] firefox test: " + label + " window requested " + width + "x" + height +
    ", measured inner " + (gateShape && gateShape.inner) + "x" +
    (gateShape && gateShape.height) + " (" + (mobile ? "mobile" : "desktop") + " layout" +
    (gateShape && gateShape.inner !== width
      ? "; the headless runner keeps a minimum window width" : "") + ")");
  ok(label + ": the window really is at the " + (wanted === "phone" ? "phone" : "desktop") +
    " layout by its measured width",
    gateShape && (wanted === "phone"
      ? mobile === true && gateShape.inner <= 760
      : mobile === false && gateShape.inner > 760),
    JSON.stringify(gateShape));

  /* The sign-in form is filled and submitted through the DOM, the way a person
     does it; the server's answer is the session cookie. */
  await run(port, session,
    "(function(){var p=document.getElementById('p');p.value=" + JSON.stringify(OWNER_PASS) +
    ";p.dispatchEvent(new Event('input',{bubbles:true}));" +
    "document.getElementById('f').requestSubmit();return true;})()");
  const ready = await waitFor(port, session,
    "!!document.getElementById('view') && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 20000);
  ok(label + ": the owner signs in and the dashboard renders", ready);
  if (!ready) return;

  /* The page remembers the language it was left in (a switch from the suite
     before is still in this browser's storage), so English is asked for on
     purpose here: the LTR check of this viewport is then a real check, and
     the Persian RTL check follows it on the same window. */
  await run(port, session,
    "(function(){var b=document.querySelector(\"#lang [data-lang='en']\");" +
    "if(b)b.click();return true;})()");
  await waitFor(port, session, "document.documentElement.lang === 'en'", 8000);

  const m = await run(port, session, MEASURE);
  console.log("[irx] firefox test: dashboard " + label + " inner=" + (m && m.inner) +
    " screens=" + (m && m.screens) +
    " panels=" + (m && m.panels) + " kpiCols=" + (m && m.kpiCols));
  ok(label + ": no horizontal overflow on the dashboard",
    m && m.inner > 0 && m.width <= m.inner + 1 && m.bodyW <= m.inner + 1, JSON.stringify(m));
  ok(label + ": the page declares its language, direction and viewport",
    m && m.viewport === true && Boolean(m.title) && m.lang === "en" && m.dir === "ltr",
    JSON.stringify(m));
  const phoneLayout = Boolean(m && m.inner <= 760);
  if (phoneLayout) {
    ok(label + ": the phone dashboard fits two screens and two panels",
      m && m.screens <= 2 && m.panels <= 2 && m.kpiCols <= 2,
      "screens " + (m && m.screens) + " panels " + (m && m.panels));
  } else {
    ok(label + ": the desktop dashboard keeps the wide arrangement",
      m && m.panels >= 6 && m.kpiCols === 5,
      "panels " + (m && m.panels) + " cols " + (m && m.kpiCols));
  }
  await shot(port, session, "firefox-command-" + label);

  /* Every visible control is named and big enough to touch. */
  const scan = await run(port, session,
    "(function(){var issues=[];var count=0;" +
    "Array.prototype.forEach.call(document.querySelectorAll('input,select,textarea,button')," +
    "function(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
    "if(!(r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'))return;" +
    "count+=1;var name='';if(el.tagName==='BUTTON'){name=String(el.textContent||'').trim()||" +
    "el.getAttribute('aria-label')||'';}else{name=el.getAttribute('aria-label')||" +
    "el.getAttribute('title')||'';if(!name&&el.labels&&el.labels.length){" +
    "name=String(el.labels[0].textContent||'').trim();}}" +
    "if(!name)issues.push('no name: '+el.tagName+'#'+el.id);" +
    "if(r.height<24||r.width<24)issues.push('small: '+(el.id||el.tagName));});" +
    "return {issues:issues,count:count};})()");
  ok(label + ": every visible control has a name and a 24 px target",
    scan && scan.issues.length === 0 && scan.count > 0,
    scan ? scan.issues.join(" | ") + " (controls " + scan.count + ")" : "no answer");

  /* Persian: the switch turns the page RTL with no overflow. */
  await run(port, session,
    "(function(){var a=document.querySelector(\"#lang [data-lang='fa']\");" +
    "if(a)a.click();return true;})()");
  const faReady = await waitFor(port, session, "document.documentElement.lang === 'fa'", 8000);
  const faM = await run(port, session, MEASURE);
  ok(label + ": the Persian switch makes the page RTL without overflow",
    faReady && faM && faM.dir === "rtl" && faM.width <= faM.inner + 1 &&
    faM.bodyW <= faM.inner + 1, JSON.stringify(faM));
  if (phoneLayout) {
    ok(label + ": the Persian phone dashboard still fits two screens and two panels",
      faM && faM.screens <= 2 && faM.panels <= 2,
      "screens " + (faM && faM.screens) + " panels " + (faM && faM.panels));
  }
  await shot(port, session, "firefox-command-fa-" + label);

  /* The rooms of this release: each loads its own page in the second engine,
     shows its form and its load button, and does not push the page sideways.
     The email page has buttons and no form (its read and its queue row are
     actions, not a form), so it is measured by its buttons alone. */
  for (const room of ROOMS) {
    await run(port, session, "location.hash='#/" + room[0] + "';true");
    const shown = await waitFor(port, session,
      "!!document.querySelector(" + JSON.stringify(room[1]) + ")", 8000);
    const shape = await run(port, session,
      "(function(){var v=document.getElementById('view');return {" +
      "width:document.documentElement.scrollWidth,inner:window.innerWidth," +
      "bodyW:document.body.scrollWidth," +
      "forms:v?v.querySelectorAll('form').length:0," +
      "buttons:v?v.querySelectorAll('button').length:0};})()");
    ok(label + ": the " + room[2] + " page renders in Firefox with no horizontal overflow",
      shown && shape && shape.buttons >= 1 &&
      (NO_FORM_ROOMS.indexOf(room[0]) !== -1 ? true : shape.forms >= 1) &&
      shape.width <= shape.inner + 1 && shape.bodyW <= shape.inner + 1,
      JSON.stringify(shape));
  }

  /* The email page reads the server's answer in this engine too: the inbox and
     the outbox are named, and the outbox shows its own durable state. */
  await run(port, session, "location.hash='#/emailMgmt';true");
  await waitFor(port, session, "!!document.querySelector(\"[data-room-act='mail-load']\")", 8000);
  await run(port, session,
    "document.querySelector(\"[data-room-act='mail-load']\").click();true");
  const mailShown = await waitFor(port, session,
    "document.getElementById('view').textContent.indexOf('Correspondence') >= 0 || " +
    "document.getElementById('view').textContent.indexOf('مکاتبات') >= 0", 10000);
  ok(label + ": the correspondence is read from the server in Firefox", mailShown);
  await run(port, session,
    "document.querySelector(\"[data-room-act='mail-queue']\").click();true");
  const queueShown = await waitFor(port, session,
    "document.getElementById('view').textContent.indexOf('Outbox') >= 0 || " +
    "document.getElementById('view').textContent.indexOf('صندوق') >= 0", 10000);
  ok(label + ": the outbox state is read from the server in Firefox", queueShown);

  /* The opportunities page reads the matching engine for a real case. */
  await run(port, session, "location.hash='#/opportunities';true");
  await waitFor(port, session, "!!document.getElementById('oppLoadForm')", 8000);
  const caseId = await run(port, session, FIRST_CASE);
  if (caseId) {
    await run(port, session,
      "(function(){var el=document.getElementById('oppCaseIn');el.value=" + JSON.stringify(caseId) +
      ";el.dispatchEvent(new Event('input',{bubbles:true}));" +
      "document.getElementById('oppLoadForm').requestSubmit();return true;})()");
    const ranked = await waitFor(port, session,
      "document.getElementById('view').textContent.indexOf('The case it was read against') >= 0 || " +
      "document.getElementById('view').textContent.indexOf('پرونده‌ای که با آن سنجیده شد') >= 0", 10000);
    const rankedOut = await run(port, session,
      "(function(){var v=document.getElementById('view');return {" +
      "err:String((v.querySelector('.err')||{}).textContent||'')," +
      "rows:v.querySelectorAll('table tbody tr').length};})()");
    ok(label + ": the matching ranking is read from the server in Firefox with no error",
      ranked && rankedOut && rankedOut.err === "", JSON.stringify(rankedOut));
  }

  /* Signing out takes the session away and the server sends its own sign-in
     gate again: the sign-out button sits on the settings view and is clicked
     like a person does; the route ends the session and the page reloads. */
  await run(port, session, "location.hash='#/settings';true");
  const outReady = await waitFor(port, session,
    "!!document.querySelector(\"[data-signout]\")", 10000);
  await run(port, session,
    "(function(){var b=document.querySelector(\"[data-signout]\");" +
    "if(b)b.click();return true;})()");
  const gatedAgain = await waitFor(port, session, "!!document.getElementById('p')", 10000);
  ok(label + ": signing out brings the server gate back", outReady && gatedAgain);
}

/* The portal in Firefox: the supplier registers a listing through the form,
   the server refuses an empty one and the form shows it, the publish button puts
   the listing in the catalogue; the buyer signs in, searches for it, creates a
   list, adds the listing, deletes the list and restores it with its item. Every
   click is the page's own button and every submit its own form. */
async function portalSuite(port, session, label, data) {
  const tag = "Firefox listing " + label;
  const listName = "Firefox list " + label;
  const cardLabel = "portal-firefox/" + label;
  await drive(port, "POST", "/session/" + session + "/url",
    { url: BASE + "/irx-portal.html?run=portal-" + label + "-" + Date.now() });
  const gate = await waitFor(port, session, "!!document.getElementById('in')", 15000);
  ok(cardLabel + ": the portal loads for the supplier in Firefox", gate);
  await run(port, session, setValueScript("#email", data.supplierEmail));
  await run(port, session, setValueScript("#password", ROLE_PASS));
  await run(port, session, submitScript("#in"));
  const signed = await waitFor(port, session, "!!document.getElementById('myLstForm')", 15000);
  ok(cardLabel + ": the supplier signs in at the portal in Firefox and its listing form is shown",
    signed === true);
  if (!signed) return;
  await run(port, session, setValueScript("#myProd", ""));
  await run(port, session, setValueScript("#myCountry", ""));
  await run(port, session, submitScript("#myLstForm"));
  const blankErr = await waitFor(port, session, "(function(){var e=document.getElementById('myLstErr');" +
    "return !!e && e.textContent.indexOf('product') >= 0;})()", 10000);
  ok(cardLabel + ": an empty listing is refused by the server and the form shows the error in Firefox",
    blankErr === true);
  await run(port, session, setValueScript("#myProd", tag));
  await run(port, session, setValueScript("#myCountry", "IR"));
  await run(port, session, setValueScript("#myCat", "Nuts"));
  await run(port, session, setValueScript("#myPath", "export"));
  await run(port, session, setValueScript("#myMoq", "5 t"));
  await run(port, session, setValueScript("#myUnit", "t"));
  await run(port, session, setValueScript("#myDesc", "Registered from the portal in Firefox."));
  await run(port, session, setValueScript("#mySpecs", "Grade: Akbari"));
  await run(port, session, submitScript("#myLstForm"));
  const created = await waitFor(port, session,
    "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){var t=rows[i].textContent;" +
    "if(t.indexOf(" + JSON.stringify(tag) + ")>=0 && t.indexOf('Draft')>=0)return true;}" +
    "return false;})()", 15000);
  ok(cardLabel + ": the supplier registers a listing in the portal in Firefox", created === true);
  const lstId = await run(port, session,
    "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf(" + JSON.stringify(tag) + ")>=0){" +
    "var s=rows[i].querySelector('small');if(s)return String(s.textContent||'').trim();}}return '';})()");
  const publishClicked = await run(port, session,
    "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf(" + JSON.stringify(tag) + ")>=0){" +
    "var b=rows[i].querySelector('[data-lstpub]');if(b){b.click();return true;}}}return false;})()");
  const published = await waitFor(port, session,
    "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){var t=rows[i].textContent;" +
    "if(t.indexOf(" + JSON.stringify(tag) + ")>=0 && t.indexOf('Published')>=0)return true;}" +
    "return false;})()", 15000);
  ok(cardLabel + ": the publish button puts the listing in the catalogue in Firefox",
    publishClicked === true && published === true && String(lstId).indexOf("LST-") === 0);
  const fits = await run(port, session,
    "(function(){return document.documentElement.scrollWidth<=window.innerWidth+1 && " +
    "document.body.scrollWidth<=window.innerWidth+1;})()");
  ok(cardLabel + ": the portal with a listing has no horizontal overflow in Firefox",
    fits === true);
  await shot(port, session, "firefox-portal-listings-" + label);
  await run(port, session, clickScript("#out"));
  await waitFor(port, session, "!!document.getElementById('in')", 10000);
  await run(port, session, setValueScript("#email", data.buyerEmail));
  await run(port, session, setValueScript("#password", ROLE_PASS));
  await run(port, session, submitScript("#in"));
  const buyerIn = await waitFor(port, session, "!!document.getElementById('lstSearch') && " +
    "!!document.getElementById('mlForm')", 15000);
  ok(cardLabel + ": the buyer signs in at the portal in Firefox and the catalogue and My Lists are shown",
    buyerIn === true);
  if (!buyerIn) return;
  /* The filter goes first and the search second, as in the Chrome suite: the
     sign-in's own read already puts the just-published listing on the page, so
     a search sent first would find its answer already on the page and the next
     form would be filled while its request still runs. The portal builds its
     answer from state, not from the form, so a late answer rebuilds the form
     and loses what was filled. The wrong path hides a row that was there, so
     only the filter's own answer hides it; the export search then brings it
     back only with its own answer. */
  await run(port, session, setValueScript("#lstQ", tag));
  await run(port, session, setValueScript("#lstPath", "domestic"));
  await run(port, session, submitScript("#lstSearch"));
  const filteredOut = await waitFor(port, session,
    "document.getElementById('lstSearch') !== null && " +
    "document.getElementById('app').textContent.indexOf(" + JSON.stringify(tag) + ") === -1",
    15000);
  ok(cardLabel + ": the trade path filter hides the listing when the path does not match in Firefox",
    filteredOut === true);
  await run(port, session, setValueScript("#lstQ", tag));
  await run(port, session, setValueScript("#lstPath", "export"));
  await run(port, session, submitScript("#lstSearch"));
  const found = await waitFor(port, session,
    "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){var t=rows[i].textContent;" +
    "if(t.indexOf(" + JSON.stringify(tag) + ")>=0 && t.indexOf('Export')>=0)return true;}" +
    "return false;})()", 15000);
  ok(cardLabel + ": the buyer's search finds the published listing in Firefox", found === true);
  await run(port, session, setValueScript("#mlName", listName));
  await run(port, session, submitScript("#mlForm"));
  const listMade = await waitFor(port, session, "!!document.getElementById('mlAddForm') && " +
    "(function(){var hs=document.querySelectorAll('#app .panel h2');for(var i=0;i<hs.length;i++){" +
    "if(hs[i].textContent.indexOf(" + JSON.stringify(listName) + ")>=0)return true;}" +
    "return false;})()", 15000);
  ok(cardLabel + ": the buyer creates a list in the portal in Firefox", listMade === true);
  if (!listMade) return;
  await run(port, session, "(function(){var s=document.getElementById('mlPick');if(!s)return false;" +
    "for(var i=0;i<s.options.length;i++){if(s.options[i].textContent.indexOf(" +
    JSON.stringify(listName) + ")>=0){s.value=s.options[i].value;return true;}}return false;})()");
  await run(port, session, setValueScript("#mlListing", String(lstId)));
  await run(port, session, submitScript("#mlAddForm"));
  const added = await waitFor(port, session,
    "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){var p=hs[i].parentElement;return Boolean(p.querySelector('[data-mlremove]')) && " +
    "p.textContent.indexOf(" + JSON.stringify(tag) + ")>=0;}}return false;})()", 15000);
  ok(cardLabel + ": the published listing is added to the list in Firefox", added === true);
  await run(port, session, "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){var b=hs[i].parentElement.querySelector('[data-mldel]');if(b){b.click();return true;}}}" +
    "return false;})()");
  const deleted = await waitFor(port, session,
    "document.getElementById('app').textContent.indexOf('Deleted lists') >= 0 && " +
    "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){return Boolean(hs[i].parentElement.querySelector('[data-mlrestore]'));}}return false;})()", 15000);
  ok(cardLabel + ": the deleted list moves to the deleted lists in Firefox", deleted === true);
  await run(port, session, "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){var b=hs[i].parentElement.querySelector('[data-mlrestore]');if(b){b.click();return true;}}}" +
    "return false;})()");
  const restored = await waitFor(port, session,
    "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){return Boolean(hs[i].parentElement.querySelector('[data-mlrename]')) && " +
    "Boolean(hs[i].parentElement.querySelector('[data-mlremove]'));}}return false;})()", 15000);
  ok(cardLabel + ": the deleted list is restored with its item in Firefox", restored === true);
  await run(port, session, clickScript("#out"));
  await waitFor(port, session, "!!document.getElementById('in')", 10000);
}

/* The public catalogue's own filter in Firefox: the generated page hides and
   shows its cards inside the browser with no request, in English and in
   Persian (RTL). The page is static and needs no account; the window is the
   one the suite before it set, so the same checks run at both page sizes. */
async function catalogueSuite(port, session, label) {
  const cardLabel = "catalogue-firefox/" + label;
  await drive(port, "POST", "/session/" + session + "/url",
    { url: BASE + "/products/?run=catalogue-" + label + "-" + Date.now() });
  const opened = await waitFor(port, session,
    "!!document.querySelector('[data-cat-filters]') && " +
    "document.querySelectorAll('.grid .card[data-words]').length >= 3", 15000);
  ok(cardLabel + ": the catalogue loads with its filter and every card in Firefox", opened === true);
  if (!opened) return;
  const total = Number(await run(port, session,
    "document.querySelectorAll('.grid .card[data-words]').length"));
  const counted = await waitFor(port, session,
    "(function(){var c=document.querySelector('[data-cat-count]');" +
    "return !!c && c.textContent.indexOf(" + JSON.stringify(String(total)) + ") === 0;})()", 5000);
  ok(cardLabel + ": the catalogue says how many products are shown in Firefox",
    counted === true && total >= 3, String(total));
  await run(port, session, setValueScript("[data-cat-search]", "saffron"));
  const searched = await waitFor(port, session,
    "(function(){var shown=[];document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown.push(c.textContent.toLowerCase());});" +
    "return shown.length===2 && shown.every(function(t){return t.indexOf('saffron')>=0;});})()", 5000);
  ok(cardLabel + ": the search keeps only the matching products in Firefox", searched === true);
  await run(port, session, setValueScript("[data-cat-search]", "zzz-no-such-product"));
  const noMatch = await waitFor(port, session,
    "(function(){var e=document.querySelector('[data-cat-empty]');var shown=0;" +
    "document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown+=1;});return shown===0 && !!e && e.hidden===false;})()", 5000);
  ok(cardLabel + ": a search with no match hides every card and shows the no-match text in Firefox",
    noMatch === true);
  await run(port, session, setValueScript("[data-cat-search]", ""));
  await run(port, session, setValueScript("[data-cat-market]", "rugs"));
  const byMarket = await waitFor(port, session,
    "(function(){var shown=0,good=true;document.querySelectorAll('.grid .card[data-words]')" +
    ".forEach(function(c){if(!c.hidden){shown+=1;if(c.getAttribute('data-cat')!=='rugs')good=false;}});" +
    "return good && shown===2;})()", 5000);
  ok(cardLabel + ": the market filter keeps only the cards of that market in Firefox",
    byMarket === true);
  await run(port, session, setValueScript("[data-cat-market]", ""));
  await run(port, session, setValueScript("[data-cat-country]", "IR"));
  const byCountry = await waitFor(port, session,
    "(function(){var shown=0,good=true;document.querySelectorAll('.grid .card[data-words]')" +
    ".forEach(function(c){if(!c.hidden){shown+=1;if(c.getAttribute('data-origin')!=='IR')good=false;}});" +
    "return good && shown===" + String(total) + ";})()", 5000);
  ok(cardLabel + ": the origin filter keeps the cards of that origin in Firefox",
    byCountry === true);
  await drive(port, "POST", "/session/" + session + "/url",
    { url: BASE + "/fa/products/?run=catalogue-fa-" + label + "-" + Date.now() });
  const faReady = await waitFor(port, session,
    "!!document.querySelector('[data-cat-filters]') && document.documentElement.lang==='fa' && " +
    "document.documentElement.dir==='rtl'", 15000);
  await run(port, session, setValueScript("[data-cat-search]", "زعفران"));
  const faFound = await waitFor(port, session,
    "(function(){var shown=0;document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown+=1;});return shown===2;})()", 5000);
  const faFits = await run(port, session,
    "(function(){return document.documentElement.scrollWidth<=window.innerWidth+1 && " +
    "document.body.scrollWidth<=window.innerWidth+1;})()");
  ok(cardLabel + ": the Persian catalogue filters in RTL with its own words and no horizontal overflow in Firefox",
    faReady === true && faFound === true && faFits === true);
}

async function main() {
  const firefox = firstExisting([process.env.FIREFOX_BIN, "/usr/bin/firefox",
    "/usr/local/bin/firefox", "/opt/firefox/firefox", "/snap/bin/firefox"]);
  const driver = geckoPath();
  if (!firefox || !driver) {
    console.log("[irx] firefox test: skipped (no Firefox or no geckodriver on this machine: " +
      "firefox=" + JSON.stringify(firefox) + " driver=" + JSON.stringify(driver) + ")");
    return;
  }
  const env = Object.assign({}, process.env, {
    PORT: String(PORT), IRX_ENV: "preview", OWNER_PASSWORD: OWNER_PASS,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", OWNER_EMAIL: "owner@example.com",
    OWNER_NAME: "Firefox Test Owner", IRX_READ_KEY: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const server = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")],
    { env: env, stdio: ["ignore", "pipe", "pipe"] });
  let serverLog = "";
  server.stdout.on("data", function (chunk) { serverLog += String(chunk); });
  server.stderr.on("data", function (chunk) { serverLog += String(chunk); });
  let up = false;
  for (let i = 0; i < 80; i += 1) {
    try {
      if ((await ask("/api/health")).status === 200) { up = true; break; }
    } catch (err) { /* the server is still starting */ }
    await wait(250);
  }
  if (!up) {
    console.error("[irx] firefox test: the server did not start:\n" + serverLog.slice(0, 600));
    server.kill("SIGKILL");
    process.exit(1);
  }

  /* The two role accounts the portal is driven with: the owner invites them by
     the real route and each accepts its own token with its password; the
     browser signs in through the portal's own form. */
  const ownerLogin = await ask("/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1" },
    body: JSON.stringify({ password: OWNER_PASS }) });
  const ownerCookie = String(ownerLogin.headers.get("set-cookie") || "").split(";")[0];
  const supplierMade = await inviteAccount(ownerCookie, "Firefox Supplier",
    "firefox.supplier@example.com", "supplier");
  const buyerMade = await inviteAccount(ownerCookie, "Firefox Buyer",
    "firefox.buyer@example.com", "sales");
  ok("firefox test: the supplier and buyer accounts are invited for the portal",
    Boolean(ownerCookie) && supplierMade === true && buyerMade === true);
  const portalData = { supplierEmail: "firefox.supplier@example.com",
    buyerEmail: "firefox.buyer@example.com" };

  const driverPort = 4445;
  const profile = fs.mkdtempSync(nodePath.join(os.tmpdir(), "irx-firefox-"));
  const gecko = spawn(driver, ["--port", String(driverPort), "--allow-hosts", "127.0.0.1,localhost"],
    { env: Object.assign({}, process.env, { MOZ_HEADLESS: "1" }),
      stdio: ["ignore", "pipe", "pipe"] });
  let geckoLog = "";
  gecko.stdout.on("data", function (chunk) { geckoLog += String(chunk); });
  gecko.stderr.on("data", function (chunk) { geckoLog += String(chunk); });
  let listening = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch("http://127.0.0.1:" + driverPort + "/status");
      if (res.status === 200) { listening = true; break; }
    } catch (err) { /* the driver is still starting */ }
    await wait(250);
  }
  if (!listening) {
    console.error("[irx] firefox test: geckodriver did not start: " + geckoLog.slice(0, 400));
    server.kill("SIGKILL");
    gecko.kill("SIGKILL");
    process.exit(1);
  }

  let session = "";
  try {
    const made = await drive(driverPort, "POST", "/session", {
      capabilities: { alwaysMatch: { browserName: "firefox",
        "moz:firefoxOptions": {
          binary: firefox,
          args: ["-headless", "-width", "1280", "-height", "800"],
          prefs: { "dom.webnotifications.enabled": false, "media.volume_scale": "0.0" }
        } } }
    });
    session = String((made && made.sessionId) || "");
    ok("firefox test: the browser opens a session", Boolean(session));
    if (!session) throw new Error("no session: " + JSON.stringify(made).slice(0, 200));
    /* The W3C "Get Session Capabilities" call answers with the capabilities
       themselves (the session's own browserVersion); the user agent of the
       engine is the second way to ask it, never a guess. */
    const version = await drive(driverPort, "GET", "/session/" + session);
    let engine = String((version && (version.browserVersion ||
      (version.capabilities && version.capabilities.browserVersion))) || "");
    if (!engine) {
      try {
        const ua = String(await run(driverPort, session,
          "String(navigator.userAgent || '')") || "");
        const found = ua.match(/Firefox\/([0-9.]+)/);
        if (found) engine = found[1];
      } catch (err) { /* the second way to ask the engine */ }
    }
    console.log("[irx] firefox test: Firefox " + engine + " headless, geckodriver " +
      String(geckoPath()));
    ok("firefox test: the engine reports its own version", engine.length > 0, engine);

    await pageSuite(driverPort, session, "desktop", 1280, 800, "desktop");
    await portalSuite(driverPort, session, "desktop", portalData);
    await catalogueSuite(driverPort, session, "desktop");
    await pageSuite(driverPort, session, "phone", 430, 932, "phone");
    await portalSuite(driverPort, session, "phone", portalData);
    await catalogueSuite(driverPort, session, "phone");
  } catch (err) {
    ok("firefox test completes", false, (err && err.message) || String(err));
  } finally {
    try { if (session) await drive(driverPort, "DELETE", "/session/" + session); } catch (err) {}
    try { gecko.kill("SIGKILL"); } catch (err) {}
    try { server.kill("SIGKILL"); } catch (err) {}
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (err) {}
  }

  if (failures.length) {
    console.error("[irx] firefox test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] firefox test: " + passed +
    " checks passed in a real Firefox (desktop 1280x800 and phone 430x932)");
  process.exit(0);
}

main().catch(function (err) {
  console.error("[irx] firefox test failed:", (err && err.stack) || err);
  process.exit(1);
});
