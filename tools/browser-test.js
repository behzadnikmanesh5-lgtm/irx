/* IRX — the real browser test of the Stage B pages and workflows: the company
   360 page, the supplier's own file page and the buyer's portal, at the phone
   size (430×932) and at the desktop size (1280×800), in a real Chrome driven
   over the DevTools protocol. It starts the real server in memory mode, signs in
   with the real accounts, answers a file, edits and filters a case, creates a
   request through the page, switches the language to Persian (RTL) and back, and
   measures: no horizontal overflow, a name and a target size for every control,
   no console error, and a measured load time.

   No npm package is added: Chrome is the browser the runner and a desktop
   already have (CHROME_BIN overrides it), and the protocol runs over the
   WebSocket built into Node 22. Nothing is published, deployed or sent out. */
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const nodePath = require("path");

const OWNER_PASS = "browser-owner-pass-9";
const PASS = "browser-account-pass-9";
const PORT = 8120;
const BASE = "http://127.0.0.1:" + PORT;
const SHOTS = nodePath.join(__dirname, "..", "browser-shots");
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 160) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function parse(text) {
  try { return JSON.parse(text); } catch (err) { return null; }
}

async function ask(path, options) {
  const res = await fetch(BASE + path,
    Object.assign({ redirect: "manual" }, options || {}));
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text, body: parse(text) };
}

async function login(email, password) {
  const out = await ask("/api/auth/login", { method: "POST",
    headers: { "content-type": "application/json", "x-irx-csrf": "1" },
    body: JSON.stringify({ email: email, password: password }) });
  return { status: out.status, body: out.body, text: out.text,
    cookie: String(out.headers.get("set-cookie") || "").split(";")[0] };
}

function headers(cookie) {
  return { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
}

async function inviteAccount(ownerCookie, name, email, role, intakeId) {
  const invited = await ask("/api/accounts", { method: "POST",
    headers: headers(ownerCookie),
    body: JSON.stringify({ action: "invite", name: name, email: email, role: role,
      intakeId: intakeId || "" }) });
  if (invited.status !== 200 || !invited.body || !invited.body.token) {
    return { invited: invited, signed: null };
  }
  await ask("/api/accounts/accept", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: invited.body.token, password: PASS }) });
  const signed = await login(email, PASS);
  return { invited: invited, signed: signed, cookie: signed.cookie };
}

function chromePath() {
  const list = [process.env.CHROME_BIN, "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/opt/google/chrome/chrome"].filter(Boolean);
  for (const one of list) {
    try {
      fs.accessSync(one, fs.constants.X_OK);
      return one;
    } catch (err) { /* try the next name */ }
  }
  return "";
}

async function launchChrome(bin) {
  const dir = fs.mkdtempSync(nodePath.join(os.tmpdir(), "irx-browser-"));
  const child = spawn(bin, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", "--user-data-dir=" + dir, "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  let socket = "";
  await new Promise(function (resolve, reject) {
    const timer = setTimeout(function () {
      reject(new Error("Chrome did not open its debugging port: " + log.slice(0, 200)));
    }, 25000);
    function look(chunk) {
      log += String(chunk);
      const found = log.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (found) {
        socket = found[1];
        clearTimeout(timer);
        resolve();
      }
    }
    child.stdout.on("data", look);
    child.stderr.on("data", look);
    child.once("exit", function () {
      clearTimeout(timer);
      reject(new Error("Chrome exited before its port: " + log.slice(0, 200)));
    });
  });
  return { child: child, socket: socket, dir: dir };
}

async function openSocket(url) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket(url);
    const timer = setTimeout(function () { reject(new Error("the browser socket timed out")); }, 15000);
    ws.addEventListener("open", function () { clearTimeout(timer); resolve(ws); });
    ws.addEventListener("error", function () {
      clearTimeout(timer);
      reject(new Error("the browser socket refused the connection"));
    });
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.next = 1;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener("message", (event) => {
      let msg = null;
      try { msg = JSON.parse(String(event.data)); } catch (err) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const pending = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(pending.timer);
        if (msg.error) pending.reject(new Error(String(msg.error.message || "CDP error")));
        else pending.resolve(msg.result || {});
        return;
      }
      this.listeners.forEach(function (fn) { fn(msg); });
    });
  }

  on(fn) { this.listeners.push(fn); }

  send(method, params, sessionId, timeout) {
    const id = this.next;
    this.next += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(function () {
        this.pending.delete(id);
        reject(new Error("the browser did not answer " + method));
      }.bind(this), timeout || 15000);
      this.pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      const message = { id: id, method: method, params: params || {} };
      if (sessionId) message.sessionId = sessionId;
      this.ws.send(JSON.stringify(message));
    });
  }

  close() { try { this.ws.close(); } catch (err) {} }
}

async function openPage(cdp, viewport) {
  const context = await cdp.send("Target.createBrowserContext", {});
  const target = await cdp.send("Target.createTarget", {
    url: "about:blank", browserContextId: context.browserContextId
  });
  const attached = await cdp.send("Target.attachToTarget", {
    targetId: target.targetId, flatten: true
  });
  const page = {
    session: attached.sessionId,
    context: context.browserContextId,
    errors: [],
    width: viewport.width,
    label: viewport.name
  };
  cdp.on(function (msg) {
    if (msg.sessionId !== page.session) return;
    if (msg.method === "Runtime.exceptionThrown") {
      const detail = msg.params.exceptionDetails || {};
      page.errors.push("exception: " +
        String((detail.exception && detail.exception.description) || detail.text || ""));
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      page.errors.push("console: " + (msg.params.args || []).map(function (one) {
        return String(one.value !== undefined ? one.value : one.description || "");
      }).join(" "));
    }
    if (msg.method === "Log.entryAdded" && msg.params.entry &&
        msg.params.entry.level === "error") {
      page.errors.push("log: " + String(msg.params.entry.text || ""));
    }
  });
  await cdp.send("Page.enable", {}, page.session);
  await cdp.send("Runtime.enable", {}, page.session);
  await cdp.send("Log.enable", {}, page.session);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: viewport.width, height: viewport.height,
    deviceScaleFactor: viewport.scale, mobile: viewport.mobile
  }, page.session);
  await cdp.send("Emulation.setTouchEmulationEnabled", {
    enabled: Boolean(viewport.mobile)
  }, page.session);

  page.ev = async function (expression) {
    const out = await cdp.send("Runtime.evaluate", {
      expression: expression, returnByValue: true, awaitPromise: true
    }, page.session);
    if (out.exceptionDetails) {
      throw new Error("evaluate failed: " + String((out.exceptionDetails.exception &&
        out.exceptionDetails.exception.description) || out.exceptionDetails.text || ""));
    }
    return out.result ? out.result.value : undefined;
  };
  page.goto = async function (path) {
    await cdp.send("Page.navigate", { url: BASE + path }, page.session);
    for (let i = 0; i < 120; i += 1) {
      try {
        if ((await page.ev("document.readyState")) === "complete") return true;
      } catch (err) { /* the page is still loading */ }
      await wait(100);
    }
    return false;
  };
  page.waitFor = async function (expression, timeout) {
    const until = Date.now() + (timeout || 10000);
    while (Date.now() < until) {
      try {
        if (await page.ev(expression)) return true;
      } catch (err) { /* the page is still loading */ }
      await wait(100);
    }
    return false;
  };
  page.setValue = function (selector, value) {
    return page.ev("(function(){var el=document.querySelector(" + JSON.stringify(selector) +
      ");if(!el)return false;el.value=" + JSON.stringify(value) +
      ";el.dispatchEvent(new Event('input',{bubbles:true}));" +
      "el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()");
  };
  page.click = function (selector) {
    return page.ev("(function(){var el=document.querySelector(" + JSON.stringify(selector) +
      ");if(!el)return false;el.click();return true;})()");
  };
  page.submit = function (selector) {
    return page.ev("(function(){var el=document.querySelector(" + JSON.stringify(selector) +
      ");if(!el)return false;el.requestSubmit();return true;})()");
  };
  page.shot = async function (name) {
    try {
      fs.mkdirSync(SHOTS, { recursive: true });
      const out = await cdp.send("Page.captureScreenshot", { format: "png" }, page.session);
      fs.writeFileSync(nodePath.join(SHOTS, name + ".png"), Buffer.from(out.data, "base64"));
    } catch (err) { /* a screenshot is for the owner, not a check */ }
  };
  page.dispose = async function () {
    try {
      await cdp.send("Target.disposeBrowserContext", {
        browserContextId: page.context
      }, undefined);
    } catch (err) { /* the context is already gone */ }
  };
  return page;
}

const VIEWPORTS = [
  { name: "phone", width: 430, height: 932, scale: 3, mobile: true },
  { name: "desktop", width: 1280, height: 800, scale: 1, mobile: false }
];

async function layout(page, label) {
  const out = await page.ev("(function(){return {inner:window.innerWidth," +
    "scroll:document.documentElement.scrollWidth," +
    "body:document.body?document.body.scrollWidth:0," +
    "lang:document.documentElement.lang,dir:document.documentElement.dir," +
    "viewport:Boolean(document.querySelector('meta[name=viewport]'))," +
    "title:document.title};})()");
  ok(label + ": no horizontal overflow", out && out.inner > 0 &&
    out.scroll <= out.inner + 1 && out.body <= out.inner + 1,
    JSON.stringify(out));
  ok(label + ": the page declares its language, direction and viewport",
    out && out.viewport === true && Boolean(out.title) &&
    out.lang === "en" && out.dir === "ltr", JSON.stringify(out));
  return out;
}

async function accessibility(page, label) {
  const out = await page.ev("(function(){var issues=[];" +
    "var controls=document.querySelectorAll('input,select,textarea,button');" +
    "function visible(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
    "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
    "var count=0;Array.prototype.forEach.call(controls,function(el){if(!visible(el))return;" +
    "count+=1;var name='';if(el.tagName==='BUTTON'){name=String(el.textContent||'').trim()||" +
    "el.getAttribute('aria-label')||'';}else{name=el.getAttribute('aria-label')||" +
    "el.getAttribute('title')||'';if(!name&&el.labels&&el.labels.length){" +
    "name=String(el.labels[0].textContent||'').trim();}}" +
    "if(!name)issues.push('no name: '+el.tagName+'#'+el.id);" +
    "var r=el.getBoundingClientRect();if(r.height<24||r.width<24)issues.push(" +
    "'small target: '+(el.id||el.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height));});" +
    "var images=document.querySelectorAll('img:not([alt])').length;" +
    "if(images)issues.push('an image without alt: '+images);" +
    "return {issues:issues,count:count};})()");
  ok(label + ": every control has a name and a target size of 24 px or more",
    out && out.issues.length === 0 && out.count > 0,
    out ? out.issues.join(" | ") + " (controls " + out.count + ")" : "no answer");
}

async function cleanErrors(page, label) {
  ok(label + ": no console error and no uncaught exception",
    page.errors.length === 0, page.errors.join(" | "));
}

async function signIn(page, email, password) {
  await page.setValue("#email", email);
  await page.setValue("#password", password);
  await page.submit("#in");
}

async function checkLanguageToggle(page, label) {
  await page.click("[data-lang='fa']");
  const fa = await page.waitFor("document.documentElement.lang === 'fa'", 5000);
  const faLayout = await page.ev("(function(){return {inner:window.innerWidth," +
    "scroll:document.documentElement.scrollWidth," +
    "body:document.body?document.body.scrollWidth:0,dir:document.documentElement.dir," +
    "pressed:document.querySelector(\"[data-lang='fa']\").getAttribute('aria-pressed')};})()");
  ok(label + ": the Persian switch makes the page RTL without overflow",
    fa && faLayout && faLayout.dir === "rtl" && faLayout.pressed === "true" &&
    faLayout.scroll <= faLayout.inner + 1 && faLayout.body <= faLayout.inner + 1,
    JSON.stringify(faLayout));
  await page.click("[data-lang='en']");
  const en = await page.waitFor("document.documentElement.lang === 'en'", 5000);
  ok(label + ": the English switch returns the page to LTR",
    en && (await page.ev("document.documentElement.dir")) === "ltr");
}

async function companyScenario(page, viewport, data) {
  let started = 0;
  const label = "company/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-company.html?id=" + encodeURIComponent(data.companyId));
  ok(label + ": the page loads for a signed-out visitor", opened &&
    await page.waitFor("document.getElementById('in') !== null", 8000));
  await layout(page, label + " signed out");
  await accessibility(page, label + " signed out");
  started = Date.now();
  await signIn(page, "owner@example.com", OWNER_PASS);
  const ready = await page.waitFor("document.getElementById('look') !== null && " +
    "document.body.textContent.indexOf(" + JSON.stringify(data.companyName) + ") >= 0", 10000);
  const elapsed = Date.now() - started;
  ok(label + ": the owner signs in and the 360 view renders in under 8 s",
    ready && elapsed < 8000, elapsed + " ms");
  await layout(page, label + " signed in");
  await accessibility(page, label + " signed in");
  const view = await page.ev("(function(){var text=document.body.textContent||'';" +
    "var row=document.querySelector('#app table tbody tr');var table=document.querySelector('#app table');" +
    "return {text:text,row:row?row.textContent.replace(/\\s+/g,' ').trim():''," +
    "scrolls:document.querySelectorAll('#app .scroll').length," +
    "inside:Boolean(table&&table.parentElement&&table.parentElement.classList.contains('scroll'))," +
    "overflow:table?getComputedStyle(table.parentElement).overflowX:'none'," +
    "nested:document.querySelectorAll('#app section.panel section.panel').length};})()");
  ok(label + ": the company, its case and the contact are on one screen",
    view && view.text.indexOf(data.companyName) >= 0 &&
    view.text.indexOf(data.caseId) >= 0 &&
    view.text.indexOf("browser.360@example.com") >= 0,
    view ? view.text.slice(0, 160) : "no view");
  ok(label + ": the case table sits in a horizontal scroll wrapper and the panels are not nested",
    view && view.row.indexOf(data.caseId) >= 0 && view.row.indexOf("export") >= 0 &&
    view.inside && view.overflow === "auto" && view.nested === 0,
    view ? JSON.stringify([view.row, view.inside, view.overflow, view.nested]) : "no view");
  await page.shot("company-" + viewport.name);
  await checkLanguageToggle(page, label);
  await page.click("#out");
  ok(label + ": signing out returns the sign-in form",
    await page.waitFor("document.getElementById('in') !== null", 5000));
  await cleanErrors(page, label);
}

async function supplierScenario(page, viewport, data) {
  const label = "supplier/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-supplier.html");
  ok(label + ": the page loads for a signed-out visitor", opened &&
    await page.waitFor("document.getElementById('in') !== null", 8000));
  await layout(page, label + " signed out");
  await accessibility(page, label + " signed out");
  const started = Date.now();
  await signIn(page, data.email, PASS);
  const ready = await page.waitFor("document.getElementById('fileForm') !== null && " +
    "document.body.textContent.indexOf(\"Needs more information\") >= 0", 10000);
  const elapsed = Date.now() - started;
  ok(label + ": the supplier signs in and its own file waits for an answer in under 8 s",
    ready && elapsed < 8000, elapsed + " ms");
  await layout(page, label + " signed in");
  await accessibility(page, label + " signed in");
  await page.setValue("#fileAnswer", "Browser answer: the lab report is attached");
  await page.submit("#fileForm");
  const answered = await page.waitFor("document.body.textContent.indexOf(\"Under review\") >= 0 && " +
    "document.body.textContent.indexOf(\"Browser answer: the lab report is attached\") >= 0", 10000);
  ok(label + ": the answer is sent from the page and the file reads Under review",
    answered && await page.ev("document.getElementById('fileForm') === null"));
  await layout(page, label + " after the answer");
  await page.shot("supplier-" + viewport.name);
  await checkLanguageToggle(page, label);
  await page.click("#out");
  await cleanErrors(page, label);
}

async function portalScenario(page, viewport, data) {
  const label = "portal/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-portal.html");
  ok(label + ": the portal loads for a signed-out visitor", opened &&
    await page.waitFor("document.getElementById('in') !== null", 8000));
  await layout(page, label + " signed out");
  await accessibility(page, label + " signed out");
  const started = Date.now();
  await signIn(page, data.email, PASS);
  /* The portal carries more than one table now: the listings and the saved
     lists have tables of their own, so the buyer's cases are read from the
     case table itself (the one marked data-reqtable), not from every row of
     the page. The check is the same check: the buyer's two cases and their
     path filter. */
  const reqRows = "#app table[data-reqtable] tbody tr";
  const ready = await page.waitFor("document.querySelector('#pathPick') !== null && " +
    "document.querySelectorAll('" + reqRows + "').length >= 2", 10000);
  const elapsed = Date.now() - started;
  ok(label + ": the buyer signs in and its two cases with their path filter load in under 8 s",
    ready && elapsed < 8000, elapsed + " ms");
  await layout(page, label + " signed in");
  await accessibility(page, label + " signed in");
  const labels = await page.ev("(function(){var out=[];" +
    "document.querySelectorAll('" + reqRows + "').forEach(function (tr) {" +
    "out.push(tr.textContent.replace(/\\s+/g,' ').trim());});return out;})()");
  ok(label + ": each case carries its trade path label, not the raw key only",
    labels.some(function (one) { return one.indexOf("Saffron") >= 0 && one.indexOf("Export") >= 0; }) &&
    labels.some(function (one) { return one.indexOf("Dates") >= 0 && one.indexOf("Domestic") >= 0; }),
    JSON.stringify(labels));
  const tableInScroll = await page.ev("(function(){var t=document.querySelector('#app table[data-reqtable]');" +
    "return Boolean(t&&t.parentElement&&t.parentElement.classList.contains('scroll')&&" +
    "getComputedStyle(t.parentElement).overflowX==='auto');})()");
  ok(label + ": the case table sits in a horizontal scroll wrapper", tableInScroll === true);
  await page.setValue("#pathPick", "export");
  const onlyExport = await page.waitFor("(function(){var rows=document.querySelectorAll('" + reqRows + "');" +
    "return rows.length===1&&rows[0].textContent.indexOf('Saffron')>=0&&" +
    "rows[0].textContent.indexOf('Export')>=0;})()", 5000);
  ok(label + ": the path filter keeps the export case only", onlyExport);
  await page.setValue("#pathPick", "domestic");
  const onlyDomestic = await page.waitFor("(function(){var rows=document.querySelectorAll('" + reqRows + "');" +
    "return rows.length===1&&rows[0].textContent.indexOf('Dates')>=0&&" +
    "rows[0].textContent.indexOf('Domestic')>=0;})()", 5000);
  ok(label + ": the path filter keeps the domestic case only", onlyDomestic);
  await page.setValue("#pathPick", "");
  const allAgain = await page.waitFor("document.querySelectorAll('" + reqRows + "').length >= 2", 5000);
  ok(label + ": the filter returns to every case", allAgain);
  const before = await page.ev("document.querySelectorAll('" + reqRows + "').length");
  await page.setValue("#product", "Pistachio kernels");
  await page.setValue("#qty", "5 tons");
  await page.setValue("#path", "import");
  await page.setValue("#dest", "DE");
  await page.submit("#req");
  const created = await page.waitFor("document.body.textContent.indexOf(\"The request was opened.\") >= 0 && " +
    "document.querySelectorAll('" + reqRows + "').length === " + (before + 1) +
    " && document.body.textContent.indexOf('Pistachio kernels') >= 0", 10000);
  ok(label + ": the buyer opens a request through the page and it appears with its path label",
    created && (await page.ev("document.body.textContent.indexOf('Import') >= 0")) === true);
  await layout(page, label + " after the new case");
  await page.shot("portal-" + viewport.name);
  await checkLanguageToggle(page, label);
  const faOption = await page.ev("(function(){document.querySelector(\"[data-lang='fa']\").click();" +
    "return true;})()");
  const rtlOption = await page.waitFor("document.documentElement.lang === 'fa' && " +
    "(function(){var o=document.querySelector(\"#pathPick option[value='export']\");" +
    "return Boolean(o&&o.textContent.indexOf('صادرات')>=0);})()", 5000);
  ok(label + ": the Persian page shows the path filter in Persian", faOption === true && rtlOption);
  await page.click("[data-lang='en']");
  await page.waitFor("document.documentElement.lang === 'en'", 5000);
  await page.click("#out");
  await cleanErrors(page, label);
}

async function commandScenario(page, viewport, contactData) {
  const label = "command/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  ok(label + ": the server's owner gate loads for a signed-out visitor", opened &&
    await page.waitFor("document.getElementById('p') !== null", 8000));
  const gate = await page.ev("(function(){return {inner:window.innerWidth," +
    "scroll:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth," +
    "bodyW:document.body.scrollWidth,lang:document.documentElement.lang," +
    "dir:document.documentElement.dir,title:document.title," +
    "viewport:Boolean(document.querySelector('meta[name=viewport]'))};})()");
  ok(label + ": the server's owner gate is RTL, declares its viewport and has no overflow",
    gate && gate.viewport === true && Boolean(gate.title) && gate.lang === "fa" &&
    gate.dir === "rtl" && gate.width <= gate.inner + 1 && gate.bodyW <= gate.inner + 1,
    JSON.stringify(gate));
  /* The gate itself is answered 401 with the sign-in page, which the browser
     logs as one failed document; only the dashboard's own errors are counted. */
  await wait(150);
  page.errors.length = 0;
  await page.setValue("#p", OWNER_PASS);
  await page.submit("#f");
  const ready = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5 && " +
    "document.getElementById('view').textContent.length > 200", 10000);
  ok(label + ": the owner signs in and the dashboard renders", ready);
  if (!ready) return;
  function measure(extra) {
    return page.ev("(function(){var v=document.getElementById('view');" +
      "function shown(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
      "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
      "var panels=Array.prototype.filter.call(v.querySelectorAll('.panel'),shown).length;" +
      "var k=document.querySelector('#view .kpis');" +
      "var cols=k?String(getComputedStyle(k).gridTemplateColumns||'').split(' ').filter(Boolean).length:0;" +
      "return {inner:window.innerWidth,height:window.innerHeight," +
      "scroll:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth," +
      "bodyW:document.body.scrollWidth," +
      "screens:Math.round((document.documentElement.scrollHeight/window.innerHeight)*100)/100," +
      "panels:panels,kpiCols:cols,lang:document.documentElement.lang," +
      "dir:document.documentElement.dir,title:document.title," +
      "viewport:Boolean(document.querySelector('meta[name=viewport]'))};})()");
  }
  const m = await measure();
  console.log("[irx] browser test: dashboard " + viewport.name + " screens=" +
    (m && m.screens) + " height=" + (m && m.scroll) + " panels=" + (m && m.panels) +
    " kpiCols=" + (m && m.kpiCols));
  ok(label + ": no horizontal overflow on the dashboard", m &&
    m.inner > 0 && m.width <= m.inner + 1 && m.bodyW <= m.inner + 1, JSON.stringify(m));
  ok(label + ": the dashboard declares language, direction and viewport", m &&
    m.viewport === true && Boolean(m.title) && m.lang === "en" && m.dir === "ltr",
    JSON.stringify(m));
  const scan = await page.ev("(function(){var issues=[];" +
    "function visible(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
    "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
    "var count=0;Array.prototype.forEach.call(document.querySelectorAll('input,select,textarea,button')," +
    "function(el){if(!visible(el))return;count+=1;var name='';" +
    "if(el.tagName==='BUTTON'){name=String(el.textContent||'').trim()||" +
    "el.getAttribute('aria-label')||'';}else{name=el.getAttribute('aria-label')||" +
    "el.getAttribute('title')||'';if(!name&&el.labels&&el.labels.length){" +
    "name=String(el.labels[0].textContent||'').trim();}}" +
    "if(!name)issues.push('no name: '+el.tagName+'#'+el.id);" +
    "var r=el.getBoundingClientRect();if(r.height<24||r.width<24)issues.push(" +
    "'small target: '+(el.id||el.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height));});" +
    "return {issues:issues,count:count};})()");
  ok(label + ": every visible control has a name and a target size of 24 px or more",
    scan && scan.issues.length === 0 && scan.count > 0,
    scan ? scan.issues.join(" | ") + " (controls " + scan.count + ")" : "no answer");
  if (viewport.name === "phone") {
    ok(label + ": the phone dashboard fits in two screens", m && m.screens <= 2,
      "screens " + (m && m.screens) + " height " + (m && m.scroll));
    ok(label + ": the phone dashboard shows at most two panels and two cards per row",
      m && m.panels <= 2 && m.kpiCols <= 2,
      "panels " + (m && m.panels) + " cols " + (m && m.kpiCols));
  } else {
    ok(label + ": the desktop dashboard keeps the wide arrangement",
      m && m.panels >= 6 && m.kpiCols === 5,
      "panels " + (m && m.panels) + " cols " + (m && m.kpiCols));
  }
  await page.shot("command-" + viewport.name);
  /* Every sample row carries its own label: the buyers view holds the nine seed
     buyers, each marked Sample, and the buyer added for the 360 page has no
     sample mark. */
  await page.ev("location.hash = '#/buyers'");
  const sampleReady = await page.waitFor("document.querySelectorAll('#view table tbody tr').length >= 10 && " +
    "document.querySelectorAll('#view .sampleRow').length >= 9", 8000);
  const sampleView = await page.ev("(function(){var trs=document.querySelectorAll('#view table tbody tr');" +
    "var marks=document.querySelectorAll('#view .sampleRow');var texts=[];" +
    "for(var i=0;i<marks.length;i++){texts.push(String(marks[i].textContent||'').trim());}" +
    "var inRows=0;for(var j=0;j<marks.length;j++){if(marks[j].closest('tr'))inRows+=1;}" +
    "return {rows:trs.length,marks:marks.length,inRows:inRows," +
    "allSample:texts.length>0&&texts.every(function(x){return x==='Sample';})," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": every sample row on the buyers page carries its own Sample label and the added buyer none",
    sampleReady && sampleView && sampleView.rows >= 10 && sampleView.marks === 9 &&
    sampleView.inRows === 9 && sampleView.allSample === true &&
    sampleView.width <= sampleView.inner + 1, JSON.stringify(sampleView));
  await page.ev("location.hash = '#/'");
  await page.waitFor("document.querySelectorAll('#view .kpis .kpi').length >= 5", 8000);
  if (viewport.name === "phone") await page.click("#burger");
  await page.click("#lang [data-lang='fa']");
  const fa = await page.waitFor("document.documentElement.lang === 'fa'", 5000);
  if (viewport.name === "phone") await page.click("#veil");
  await wait(200);
  const faM = await measure();
  console.log("[irx] browser test: dashboard fa " + viewport.name + " screens=" +
    (faM && faM.screens) + " height=" + (faM && faM.scroll) + " panels=" +
    (faM && faM.panels));
  ok(label + ": the Persian dashboard is RTL without overflow",
    fa && faM && faM.dir === "rtl" && faM.width <= faM.inner + 1 &&
    faM.bodyW <= faM.inner + 1, JSON.stringify(faM));
  if (viewport.name === "phone") {
    ok(label + ": the Persian phone dashboard still fits two screens and two panels",
      faM && faM.screens <= 2 && faM.panels <= 2,
      "screens " + (faM && faM.screens) + " panels " + (faM && faM.panels));
  }
  await page.ev("location.hash = '#/buyers'");
  const faSampleReady = await page.waitFor("document.querySelectorAll('#view table tbody tr').length >= 10 && " +
    "document.querySelectorAll('#view .sampleRow').length >= 9", 8000);
  const faSample = await page.ev("(function(){var marks=document.querySelectorAll('#view .sampleRow');" +
    "var texts=[];for(var i=0;i<marks.length;i++){texts.push(String(marks[i].textContent||'').trim());}" +
    "return {marks:marks.length,allFa:texts.length>0&&texts.every(function(x){return x==='نمونه';})," +
    "dir:document.documentElement.dir,width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the Persian sample row label is نمونه and the RTL buyers page does not overflow",
    faSampleReady && faSample && faSample.marks === 9 && faSample.allFa === true &&
    faSample.dir === "rtl" && faSample.width <= faSample.inner + 1, JSON.stringify(faSample));
  await page.ev("location.hash = '#/'");
  await page.waitFor("document.querySelectorAll('#view .kpis .kpi').length >= 5", 8000);
  await page.shot("command-fa-" + viewport.name);
  await page.click("#lang [data-lang='en']");
  await page.waitFor("document.documentElement.lang === 'en'", 5000);
  if (contactData && contactData.contactId) {
    await page.ev("location.hash = '#/contacts'");
    const listed = await page.waitFor("document.getElementById('contactForm') !== null && " +
      "document.body.textContent.indexOf(" + JSON.stringify(contactData.contactName) + ") >= 0 && " +
      "document.body.textContent.indexOf(" + JSON.stringify(contactData.contactEmail) + ") >= 0", 8000);
    ok(label + ": the contacts view lists the full card with its email", listed);
    const chats = await page.ev("(function(){var rows=document.querySelectorAll('tr[data-open]');" +
      "for(var i=0;i<rows.length;i++){if((rows[i].getAttribute('data-open')||'').indexOf('contact|')===0){" +
      "var found=rows[i].querySelectorAll('[data-openchat]');var out=[];" +
      "for(var j=0;j<found.length;j++){var r=found[j].getBoundingClientRect();" +
      "out.push({chat:String(found[j].getAttribute('data-openchat')||'')," +
      "label:String(found[j].getAttribute('aria-label')||''),w:Math.round(r.width)," +
      "h:Math.round(r.height)});}return out;}}return [];})()");
    ok(label + ": the contact shows its two channel accounts as buttons with a name and a target size",
      chats && chats.length === 2 &&
      chats.some(function (one) { return one.chat.indexOf("telegram|Browser_Buyer|") === 0; }) &&
      chats.some(function (one) { return one.chat.indexOf("whatsapp|+98 912 000 5678|") === 0; }) &&
      chats.every(function (one) {
        return one.label.indexOf(one.chat.split("|")[1]) >= 0 && one.w >= 24 && one.h >= 24;
      }), JSON.stringify(chats));
    const chatClicked = await page.ev("(function(){var rows=document.querySelectorAll('tr[data-open]');" +
      "for(var i=0;i<rows.length;i++){if((rows[i].getAttribute('data-open')||'').indexOf('contact|')===0){" +
      "var b=rows[i].querySelector('[data-openchat]');if(b){b.click();return true;}}}return false;})()");
    const chatOpen = await page.waitFor("location.hash === '#/messaging' && " +
      "document.querySelector(\"input[data-modsearch='messaging']\") !== null && " +
      "document.querySelector(\"input[data-modsearch='messaging']\").value === 'browser_buyer'", 6000);
    ok(label + ": clicking a channel account opens the messaging view filtered to that account",
      chatClicked && chatOpen);
    await page.ev("location.hash = '#/contacts'");
    await page.waitFor("document.getElementById('contactForm') !== null", 6000);
    const openedCard = await page.ev("(function(){var rows=document.querySelectorAll('tr[data-open]');" +
      "for(var i=0;i<rows.length;i++){if((rows[i].getAttribute('data-open')||'').indexOf('contact|')===0){" +
      "rows[i].click();return true;}}return false;})()");
    const sheet = await page.waitFor("document.getElementById('sheet') !== null && " +
      "document.getElementById('sheet').querySelector(\"[data-field='company']\") !== null", 5000);
    const fields = await page.ev("(function(){var s=document.getElementById('sheet');" +
      "function val(k){var el=s.querySelector(\"[data-field='\"+k+\"']\");return el?el.value:null;}" +
      "return {email:val('email'),phone:val('phone'),company:val('company'),note:val('note')," +
      "tags:val('tags'),count:s.querySelectorAll('[data-field]').length};})()");
    ok(label + ": a contact opens in the sheet with every field of its card editable",
      openedCard && sheet && fields && fields.count === 13 &&
      fields.email === contactData.contactEmail && fields.company === "Browser Card Co" &&
      fields.phone === "+98 912 000 1234" && fields.tags === "vip, buyer",
      JSON.stringify(fields));
    await page.setValue("#sheet [data-field='note']", "Edited in Chrome");
    await page.click("#sheet [data-save]");
    const backToList = await page.waitFor("document.getElementById('contactForm') !== null && " +
      "document.getElementById('contactForm').querySelector('#contactNote') !== null", 5000);
    const reopened = await page.ev("(function(){var rows=document.querySelectorAll('tr[data-open]');" +
      "for(var i=0;i<rows.length;i++){if((rows[i].getAttribute('data-open')||'').indexOf('contact|')===0){" +
      "rows[i].click();return true;}}return false;})()");
    const savedAgain = await page.waitFor("document.getElementById('sheet') !== null && " +
      "document.getElementById('sheet').querySelector(\"[data-field='note']\") !== null && " +
      "document.getElementById('sheet').querySelector(\"[data-field='note']\").value === 'Edited in Chrome'", 5000);
    const kept = await page.ev("(function(){var s=document.getElementById('sheet');" +
      "function val(k){var el=s.querySelector(\"[data-field='\"+k+\"']\");return el?el.value:null;}" +
      "return {note:val('note'),email:val('email'),company:val('company'),name:val('name')};})()");
    ok(label + ": an edit in the sheet changes the note and keeps the rest of the card",
      backToList && reopened && savedAgain && kept &&
      kept.note === "Edited in Chrome" && kept.email === contactData.contactEmail &&
      kept.company === "Browser Card Co" && kept.name === contactData.contactName,
      JSON.stringify(kept));
    await page.shot("command-contacts-" + viewport.name);
  }
  await cleanErrors(page, label);
}

/* The round-41 rooms in the command page: the negotiation room, the contract
   room, the sanctions register, the market data store and disclosure control
   open on the server's answer, and the periodic summary form is on the finance
   page. Each is measured in the real browser for overflow and for the answer
   the page was given, never for a rule the page decides itself. */
async function roomsScenario(page, viewport) {
  const label = "rooms/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  ok(label + ": the command page loads for the rooms", opened &&
    await page.waitFor("document.getElementById('p') !== null", 8000));
  await wait(150);
  page.errors.length = 0;
  await page.setValue("#p", OWNER_PASS);
  await page.submit("#f");
  const ready = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in before the rooms", ready);
  if (!ready) return;
  const rooms = [
    ["negotiations", "#negOpenForm", "negotiations"],
    ["contracts", "#ctrCreateForm", "contracts"],
    ["sanctions", "#sanAddForm", "sanctions"],
    ["market", "#mktImportForm", "market"],
    ["disclosure", "#dscMarkForm", "disclosure"],
    ["documents", "#docUploadForm", "documents"],
    ["tickets", "#ticketCreateForm", "tickets"],
    ["logistics", "#shipCreateForm", "logistics"],
    ["users", "#usrInviteForm", "users"],
    ["services", "#svcCreateForm", "services"],
    ["security", "[data-room-act=sec-load]", "security"],
    ["readiness", "[data-room-act=ready-load]", "readiness"],
    ["emailMgmt", "[data-room-act=mail-load]", "emailMgmt"],
    ["opportunities", "#oppLoadForm", "opportunities"],
    ["listings", "#listingCreateForm", "listings"]
  ];
  for (const room of rooms) {
    await page.ev("location.hash = '#/" + room[0] + "'");
    const shown = await page.waitFor("document.querySelector('" + room[1] + "') !== null && " +
      "document.getElementById('view').textContent.length > 100", 8000);
    const shape = await page.ev("(function(){var v=document.getElementById('view');" +
      "var forms=v.querySelectorAll('form').length;" +
      "var buttons=v.querySelectorAll('button').length;" +
      "var fields=v.querySelectorAll('input,select,textarea').length;" +
      "return {width:document.documentElement.scrollWidth,inner:window.innerWidth," +
      "bodyW:document.body.scrollWidth,forms:forms,buttons:buttons,fields:fields," +
      "lang:document.documentElement.lang,dir:document.documentElement.dir};})()");
    ok(label + ": the " + room[2] + " room renders its forms with no horizontal overflow",
      shown && shape && shape.buttons >= 1 &&
      (room[2] === "readiness" || room[2] === "security" || room[2] === "emailMgmt" ||
        (shape.forms >= 1 && shape.fields >= 1)) &&
      shape.width <= shape.inner + 1 && shape.bodyW <= shape.inner + 1,
      JSON.stringify(shape));
  }
  /* the pilot readiness reading: the load button fetches the server's answer
     and the page shows its checks, with no error and no overflow */
  await page.ev("location.hash = '#/readiness'");
  await page.waitFor("document.querySelector(\"[data-room-act='ready-load']\") !== null", 8000);
  await page.click("[data-room-act='ready-load']");
  const readyShown = await page.waitFor("document.getElementById('view').textContent.indexOf('storage') >= 0 && " +
    "document.getElementById('view').textContent.indexOf('tradeTables') >= 0", 8000);
  const readyShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var rows=v.querySelectorAll('table tbody tr').length;" +
    "return {rows:rows,err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the pilot readiness reading is shown from the server with its checks and no error",
    readyShown && readyShape && readyShape.rows >= 6 && readyShape.err === "" &&
    readyShape.width <= readyShape.inner + 1, JSON.stringify(readyShape));
  /* the accounts page reads the owner's roster from the server: the seeded
     owner account is shown and no error is written */
  await page.ev("location.hash = '#/users'");
  await page.waitFor("document.querySelector(\"[data-room-act='usr-load']\") !== null", 8000);
  await page.click("[data-room-act='usr-load']");
  const usersShown = await page.waitFor("document.getElementById('view').textContent.indexOf('owner@example.com') >= 0", 8000);
  const usersOut = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the accounts page reads the owner's roster from the server with no error",
    usersShown && usersOut && usersOut.rows >= 1 && usersOut.err === "" &&
    usersOut.width <= usersOut.inner + 1, JSON.stringify(usersOut));
  /* the service requests page reads its list from the server with no error */
  await page.ev("location.hash = '#/services'");
  await page.waitFor("document.querySelector(\"[data-room-act='svc-load']\") !== null", 8000);
  await page.click("[data-room-act='svc-load']");
  const svcShown = await page.waitFor("document.getElementById('svcCreateForm') !== null && " +
    "document.getElementById('view').textContent.indexOf('Service requests') >= 0", 8000);
  const svcOut = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the service requests page reads the list from the server with no error",
    svcShown && svcOut && svcOut.err === "" && svcOut.width <= svcOut.inner + 1,
    JSON.stringify(svcOut));
  /* the security page reads the security checks of the pilot readiness reading */
  await page.ev("location.hash = '#/security'");
  await page.waitFor("document.querySelector(\"[data-room-act='sec-load']\") !== null", 8000);
  await page.click("[data-room-act='sec-load']");
  const secShown = await page.waitFor("document.getElementById('view').textContent.indexOf('signIn') >= 0 && " +
    "document.getElementById('view').textContent.indexOf('secondFactor') >= 0", 8000);
  const secOut = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the security page reads the security checks from the server with no error",
    secShown && secOut && secOut.rows >= 4 && secOut.err === "" &&
    secOut.width <= secOut.inner + 1, JSON.stringify(secOut));
  /* the email management page reads the correspondence and the outbox from the
     server, and queues one internal test row that no channel can hand to a person */
  await page.ev("location.hash = '#/emailMgmt'");
  await page.waitFor("document.querySelector(\"[data-room-act='mail-load']\") !== null", 8000);
  await page.click("[data-room-act='mail-load']");
  const mailShown = await page.waitFor("document.getElementById('view').textContent.indexOf('Correspondence') >= 0 || " +
    "document.getElementById('view').textContent.indexOf('مکاتبات') >= 0", 8000);
  const mailOut = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the email management page reads the correspondence from the server with no error",
    mailShown && mailOut && mailOut.rows >= 1 && mailOut.err === "" &&
    mailOut.width <= mailOut.inner + 1, JSON.stringify(mailOut));
  await page.click("[data-room-act='mail-queue']");
  const queueShown = await page.waitFor(
    "document.getElementById('view').textContent.indexOf('Outbox queue') >= 0 || " +
    "document.getElementById('view').textContent.indexOf('صف صندوق خروجی') >= 0", 8000);
  ok(label + ": the outbox queue is read from the server and shows its own state", queueShown);
  await page.click("[data-room-act='mail-test']");
  const queued = await page.waitFor("document.getElementById('view').textContent.indexOf('internal') >= 0", 8000);
  ok(label + ": the internal test row is queued and the queue reads it back", queued);
  /* the opportunities page reads the matching engine's ranking for a case. The
     case it reads is the first one the server hands the signed-in owner, so the
     page is measured against a real record and not a name written here. */
  await page.ev("location.hash = '#/opportunities'");
  await page.waitFor("document.getElementById('oppLoadForm') !== null", 8000);
  const firstCase = await page.ev("(async function(){var r=await fetch('/api/requests'," +
    "{headers:{Accept:'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.requests)||[];return rows.length?String(rows[0].id):'';})()");
  ok(label + ": the owner's own case list gives the opportunities page a case to read",
    typeof firstCase === "string" && firstCase.length > 0, String(firstCase));
  if (firstCase) {
    await page.setValue("#oppCaseIn", firstCase);
    await page.submit("#oppLoadForm");
    const oppShown = await page.waitFor("document.getElementById('view').textContent.indexOf('The case it was read against') >= 0 || " +
      "document.getElementById('view').textContent.indexOf('پرونده‌ای که با آن سنجیده شد') >= 0", 8000);
    const oppOut = await page.ev("(function(){var v=document.getElementById('view');" +
      "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
      "ranked:v.querySelectorAll('table tbody tr').length," +
      "empty:String((v.querySelector('.empty')||{}).textContent||'')," +
      "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
    ok(label + ": the opportunities page reads the matching ranking from the server with no error",
      oppShown && oppOut && oppOut.err === "" &&
      (oppOut.ranked >= 1 || oppOut.empty.length > 0) &&
      oppOut.width <= oppOut.inner + 1, JSON.stringify(oppOut));
  }
  /* the sanctions register reads the server's answer: the load button fetches
     the list and the page shows it (empty or with entries), never an error */
  await page.ev("location.hash = '#/sanctions'");
  await page.waitFor("document.querySelector(\"[data-room-act='san-load']\") !== null", 8000);
  await page.click("[data-room-act='san-load']");
  const loaded = await page.waitFor("document.getElementById('view').textContent.indexOf('Entries') >= 0 || " +
    "document.getElementById('view').textContent.indexOf('ورودی') >= 0", 8000);
  const loadedOut = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the sanctions list is read from the server with no error shown",
    loaded && loadedOut && loadedOut.err === "" &&
    loadedOut.width <= loadedOut.inner + 1, JSON.stringify(loadedOut));
  /* the finance page holds the periodic summary form */
  await page.ev("location.hash = '#/finance'");
  const finReady = await page.waitFor("document.getElementById('finSumForm') !== null && " +
    "document.getElementById('finSumOut') !== null", 8000);
  ok(label + ": the finance page holds the periodic summary form and its answer area",
    finReady);
  await page.ev("location.hash = '#/negotiations'");
  await page.waitFor("document.querySelector('#negOpenForm') !== null", 8000);
  await page.click("#lang [data-lang='fa']");
  const faReady = await page.waitFor("document.documentElement.lang === 'fa' && " +
    "document.documentElement.dir === 'rtl'", 5000);
  const faShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {title:String((v.querySelector('.title h1')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth," +
    "bodyW:document.body.scrollWidth};})()");
  ok(label + ": the negotiation room is RTL in Persian and has no horizontal overflow",
    faReady && faShape && faShape.title.length > 0 &&
    faShape.width <= faShape.inner + 1 && faShape.bodyW <= faShape.inner + 1,
    JSON.stringify(faShape));
  await page.shot("rooms-" + viewport.name);
  await cleanErrors(page, label);
}

async function main() {
  if (fs.existsSync(SHOTS)) fs.rmSync(SHOTS, { recursive: true, force: true });
  const bin = chromePath();
  if (!bin) {
    console.log("[irx] browser test: skipped (no Chrome binary found)");
    return;
  }
  const env = Object.assign({}, process.env, {
    PORT: String(PORT), IRX_ENV: "preview", OWNER_PASSWORD: OWNER_PASS,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", OWNER_EMAIL: "owner@example.com",
    OWNER_NAME: "Browser Test Owner", IRX_READ_KEY: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const server = spawn(process.execPath,
    [nodePath.join(__dirname, "..", "server", "index.js")], {
      env: env, stdio: ["ignore", "pipe", "pipe"]
    });
  let serverLog = "";
  server.stdout.on("data", function (chunk) { serverLog += String(chunk); });
  server.stderr.on("data", function (chunk) { serverLog += String(chunk); });
  let chrome = null;
  let cdp = null;
  try {
    let up = false;
    for (let i = 0; i < 120; i += 1) {
      try { if ((await ask("/api/health")).status === 200) { up = true; break; } }
      catch (err) {}
      await wait(250);
    }
    ok("the browser test server starts in memory mode", up === true, serverLog);
    if (!up) return;

    /* ---- The records the pages read: two supplier files, two buyer cases and
       one company with its case, all made through the real routes first ---- */
    const owner = await login("owner@example.com", OWNER_PASS);
    ok("the owner signs in for the browser test", owner.status === 200 && Boolean(owner.cookie));
    const ownerCookie = owner.cookie;
    const suppliers = [];
    for (const one of [
      { product: "Pistachio kernels", email: "browser.supplier1@example.com",
        name: "Browser Supplier One", account: "browser.s1@example.com" },
      { product: "Walnuts", email: "browser.supplier2@example.com",
        name: "Browser Supplier Two", account: "browser.s2@example.com" }
    ]) {
      const registered = await ask("/api/public/supplier", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ product: one.product, country: "IR", category: "Nuts",
          description: "Browser supplier file", company: one.name, contact: "Ali",
          email: one.email, levels: ["CIF"] }) });
      const queue = await ask("/api/intake", { headers: { cookie: ownerCookie } });
      const row = ((queue.body && queue.body.items) || []).filter(function (item) {
        return item && item.code === (registered.body && registered.body.code);
      })[0] || {};
      await ask("/api/action", { method: "POST", headers: headers(ownerCookie),
        body: JSON.stringify({ type: "intake-move", id: row.id, status: "needs_info",
          requestId: "browser-needs-" + one.account }) });
      const account = await inviteAccount(ownerCookie, one.name, one.account,
        "supplier", row.id);
      suppliers.push({ fileId: row.id, email: one.account, account: account });
    }
    ok("two supplier files are linked to two accounts and wait for an answer",
      suppliers.every(function (one) {
        return Boolean(one.fileId) && one.account && one.account.signed &&
          one.account.signed.status === 200;
      }));

    const buyerAccount = await inviteAccount(ownerCookie, "Browser Buyer",
      "browser.buyer@example.com", "sales", "");
    const buyerCookie = buyerAccount.cookie;
    const caseExport = await ask("/api/requests", { method: "POST",
      headers: headers(buyerCookie),
      body: JSON.stringify({ product: "Saffron", qty: "12 kg", path: "export",
        destCountry: "DE" }) });
    const caseDomestic = await ask("/api/requests", { method: "POST",
      headers: headers(buyerCookie),
      body: JSON.stringify({ product: "Dates", qty: "40 tons", path: "domestic",
        destCountry: "DE" }) });
    ok("the buyer account has an export and a domestic case for the portal",
      buyerCookie && caseExport.status === 200 && caseDomestic.status === 200);

    const company = await ask("/api/parties", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Browser 360 Co",
        country: "DE", contact: { name: "Browser Contact", email: "browser.360@example.com" } }) });
    const companyId = String((company.body && company.body.party && company.body.party.id) || "");
    const companyBuyer = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "buyer-create", company: "Browser 360 Co",
        country: "Germany", requestId: "browser-360-buyer" }) });
    const companyCase = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "request-create", buyerId: companyBuyer.body.id,
        product: "Pistachio kernels", qty: 10, incoterm: "CIF", destCountry: "DE",
        path: "export", requestId: "browser-360-case" }) });
    const companyData = { companyId: companyId, companyName: "Browser 360 Co",
      caseId: String((companyCase.body && companyCase.body.id) || "") };
    ok("the company, its buyer and its case are ready for the 360 page",
      Boolean(companyId) && companyBuyer.status === 200 && companyCase.status === 200,
      companyCase.text.slice(0, 120));
    const portalData = { email: "browser.buyer@example.com" };
    const browserContact = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "contact-create", name: "Browser Card Contact",
        title: "Buyer", channel: "telegram", company: "Browser Card Co",
        country: "Germany", city: "Hamburg", email: "browser.card@example.com",
        phone: "+98 912 000 1234", role: "Purchasing manager", language: "en",
        tags: "vip, buyer", note: "Created for the browser test",
        requestId: "browser-contact-card" }) });
    const contactData = { contactId: String((browserContact.body && browserContact.body.id) || ""),
      contactName: "Browser Card Contact", contactEmail: "browser.card@example.com" };
    ok("the full contact card is ready for the command page",
      browserContact.status === 200 && Boolean(contactData.contactId),
      browserContact.text.slice(0, 120));
    const contactAccountA = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "contact-account-add", id: contactData.contactId,
        channel: "telegram", handle: "@Browser_Buyer",
        requestId: "browser-contact-account-a" }) });
    const contactAccountB = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "contact-account-add", id: contactData.contactId,
        channel: "whatsapp", handle: "+98 912 000 5678",
        requestId: "browser-contact-account-b" }) });
    const contactWithAccounts = await ask("/api/state",
      { headers: { cookie: ownerCookie } });
    const contactRowNow = ((contactWithAccounts.body && contactWithAccounts.body.data &&
      contactWithAccounts.body.data.contacts) || []).filter(function (one) {
      return one.id === contactData.contactId;
    })[0] || {};
    ok("two channel accounts are added to the contact for the command page",
      contactAccountA.status === 200 && contactAccountB.status === 200 &&
      Array.isArray(contactRowNow.accounts) && contactRowNow.accounts.length === 2 &&
      contactRowNow.accounts[0].channel === "telegram" &&
      contactRowNow.accounts[1].channel === "whatsapp",
      JSON.stringify(contactRowNow.accounts || []).slice(0, 160));

    chrome = await launchChrome(bin);
    const ws = await openSocket(chrome.socket);
    cdp = new CDP(ws);
    const version = await cdp.send("Browser.getVersion", {});
    console.log("[irx] browser test: " + String(version.product || "Chrome") + " at " +
      PORT + " (memory server)");

    for (const viewport of VIEWPORTS) {
      const page = await openPage(cdp, viewport);
      try {
        await companyScenario(page, viewport, companyData);
      } finally { await page.dispose(); }
      const pageTwo = await openPage(cdp, viewport);
      try {
        await supplierScenario(pageTwo, viewport,
          { email: suppliers[viewport.name === "phone" ? 0 : 1].email });
      } finally { await pageTwo.dispose(); }
      const pageThree = await openPage(cdp, viewport);
      try {
        await portalScenario(pageThree, viewport, portalData);
      } finally { await pageThree.dispose(); }
      const pageFour = await openPage(cdp, viewport);
      try {
        await commandScenario(pageFour, viewport, contactData);
      } finally { await pageFour.dispose(); }
      const pageFive = await openPage(cdp, viewport);
      try {
        await roomsScenario(pageFive, viewport);
      } finally { await pageFive.dispose(); }
    }
    await cdp.send("Browser.close", {});
    cdp.close();
  } catch (err) {
    ok("the browser test completes", false, (err && err.stack) || err);
  } finally {
    try { if (cdp) cdp.close(); } catch (err) {}
    try { if (chrome && chrome.child) chrome.child.kill("SIGKILL"); } catch (err) {}
    try { if (server) server.kill("SIGKILL"); } catch (err) {}
    try { if (chrome && chrome.dir) fs.rmSync(chrome.dir, { recursive: true, force: true }); }
    catch (err) {}
  }
}

main().then(function () {
  if (failures.length) {
    console.error("[irx] browser test FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] browser test: " + passed + " checks passed, " +
    "phone 430x932 and desktop 1280x800, screenshots in browser-shots/");
  process.exit(0);
}).catch(function (err) {
  console.error("[irx] browser test failed:", (err && err.stack) || err);
  process.exit(1);
});
