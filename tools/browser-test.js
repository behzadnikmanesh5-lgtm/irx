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

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
/* Synthetic preview/test opt-in and session signing secret, not real secrets. */
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-test-session-secret-not-real-0123456789abcdef";

const OWNER_PASS = "browser-owner-pass-9";
const PASS = "browser-account-pass-9";
const PORT = 8120;
const BASE = "http://127.0.0.1:" + PORT;
const SHOTS = nodePath.join(__dirname, "..", "browser-shots");
/* The flag file of the controlled cost-read fault the browser test toggles for the
   degraded commission-truth scenario (tools/browser-fault-server.js). */
const COST_FAULT_FILE = nodePath.join(os.tmpdir(), "irx-cost-fault-" + process.pid);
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

async function inviteAccount(ownerCookie, name, email, role, intakeId, extra, forward) {
  const invited = await ask("/api/accounts", { method: "POST",
    headers: headers(ownerCookie),
    body: JSON.stringify(Object.assign({ action: "invite", name: name, email: email,
      role: role, intakeId: intakeId || "" }, extra || {})) });
  if (invited.status !== 200 || !invited.body || !invited.body.token) {
    return { invited: invited, signed: null };
  }
  await ask("/api/accounts/accept", { method: "POST",
    headers: Object.assign({ "content-type": "application/json" },
      forward ? { "x-forwarded-for": forward } : {}),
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
    loads: 0,
    width: viewport.width,
    label: viewport.name
  };
  cdp.on(function (msg) {
    if (msg.sessionId !== page.session) return;
    if (msg.method === "Page.loadEventFired") page.loads += 1;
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
      page.errors.push("log: " + String(msg.params.entry.text || "").slice(0, 80) +
        (msg.params.entry.url ? " [" + String(msg.params.entry.url).slice(0, 80) + "]" : ""));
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
  /* Page.navigate answers when the browser starts the navigation, not when the
     new document is there: waiting only for readyState would read the old
     document (about:blank on a new page) and return before any script, cookie
     or sign-in could run on the page asked for. So wait for this navigation's
     own load event and the new document's address. */
  page.goto = async function (path) {
    const url = BASE + path;
    const before = page.loads;
    await cdp.send("Page.navigate", { url: url }, page.session);
    for (let i = 0; i < 120; i += 1) {
      if (page.loads > before) {
        try {
          const here = await page.ev("(function(){return {ready:document.readyState," +
            "href:String(location.href)};})()");
          if (here && here.ready === "complete" &&
              here.href.indexOf(url) === 0) return true;
        } catch (err) { /* the page is still loading */ }
      }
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
  /* Fill a form and submit it in one evaluation: a render between two
     Runtime.evaluate calls would replace the form and drop what was typed. */
  page.fillAndSubmit = function (selector, values) {
    const sets = Object.keys(values || {}).map(function (id) {
      return "var n=document.getElementById(" + JSON.stringify(id) + ");if(!n)return false;" +
        "n.value=" + JSON.stringify(String(values[id] === undefined ? "" : values[id])) + ";";
    }).join("");
    return page.ev("(function(){var f=document.querySelector(" + JSON.stringify(selector) +
      ");if(!f)return false;" + sets + "f.requestSubmit();return true;})()");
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

/* ---- meetings: the room with ten participants in the real browser ---- */
async function meetingsScenario(page, viewport) {
  const label = "meetings/" + viewport.name;
  /* The two viewports share one memory server, so each names its own room,
     document and moved time instead of reading the other viewport's rows. */
  const roomTitle = "Browser ten-person room " + viewport.name;
  const docTitle = "Browser " + viewport.name + " minutes";
  const docText = "The browser test recorded the " + viewport.name + " decision.";
  const sensitiveTitle = "Browser sensitive room " + viewport.name;
  const moveAt = viewport.name === "desktop" ? "2026-12-25T12:00" : "2026-12-24T12:00";
  const guests = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (i) {
    return "Browser Guest " + i + " | " + (i % 2 ? "Europe/Berlin" : "UTC");
  }).join("\n");
  page.errors.length = 0;
  const opened = await page.goto("/irx-meetings.html");
  ok(label + ": the meetings page loads for a signed-out visitor", opened &&
    await page.waitFor("document.getElementById('in') !== null", 8000));
  await layout(page, label + " signed out");
  await signIn(page, "owner@example.com", OWNER_PASS);
  const ready = await page.waitFor("document.getElementById('mk') !== null && " +
    "document.getElementById('mPeople') !== null", 10000);
  ok(label + ": the owner signs in and the meeting form is shown", ready);
  if (!ready) return;
  await page.setValue("#mTitle", roomTitle);
  await page.setValue("#mTz", "UTC");
  await page.setValue("#mWhen", "2026-12-22T10:00");
  await page.setValue("#mMin", "60");
  await page.setValue("#mPeople", guests);
  await page.submit("#mk");
  const created = await page.waitFor("document.body.textContent.indexOf(" +
    JSON.stringify(roomTitle) + ") >= 0 && " +
    "document.body.textContent.indexOf('✓ 1 / ✗ 0 / 11') >= 0", 10000);
  const meetWhy = created ? "" : await page.ev("(function(){var e=document.getElementById('errLine');" +
    "return String((e&&e.textContent)||'').slice(0,80)+' | '+String(location.search||'');})()");
  ok(label + ": a meeting room is created with ten participants (eleven people in the room)",
    created, meetWhy);
  if (!created) return;
  const openedCard = await page.ev("(function(){var bs=document.querySelectorAll('[data-open]');" +
    "if(!bs.length)return false;bs[0].click();return true;})()");
  const table = await page.waitFor("(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "if(rows.length!==11)return false;var last=false;" +
    "for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf('Browser Guest 10')>=0)last=true;}" +
    "return last;})()", 8000);
  ok(label + ": the room lists its eleven people, the ten invited guests included",
    openedCard && table);
  await layout(page, label + " open room");
  await accessibility(page, label + " open room");
  await checkLanguageToggle(page, label + " room");
  await page.shot("meetings-" + viewport.name + "-ten-people");
  await cleanErrors(page, label + " room");

  /* ---- the meeting's authorized document and its calendar-aware move, from the
     page's own forms: the document is attached to the open room, then the room
     is moved to a new UTC time and the card follows it. ---- */
  const roomId = await page.ev("(function(){var b=document.querySelector('[data-open]');" +
    "return b?String(b.getAttribute('data-open')||''):'';})()");
  const docFormShown = await page.waitFor("document.getElementById('mDocForm') !== null && " +
    "document.getElementById('mDocMeet') !== null && document.getElementById('mDocKind') !== null && " +
    "document.getElementById('slMeet') !== null", 8000);
  if (roomId && docFormShown) {
    await page.setValue("#mDocMeet", roomId);
    await page.setValue("#mDocTitle", docTitle);
    await page.setValue("#mDocText", docText);
    await page.submit("#mDocForm");
    const docShown = await page.waitFor("document.body.textContent.indexOf(" +
      JSON.stringify(docTitle) + ") >= 0 && " +
      "document.body.textContent.indexOf(" + JSON.stringify(docText) + ") >= 0", 10000);
    ok(label + ": a meeting document is attached from the page and shown on the open room",
      docShown === true);
    await page.setValue("#rs-" + roomId, moveAt);
    await page.ev("(function(){var b=document.querySelector('[data-move]');" +
      "if(b)b.click();return true;})()");
    const moved = await page.waitFor("(function(){var t=document.body.textContent||'';" +
      "return t.indexOf(" + JSON.stringify(moveAt.replace("T", " ") + " UTC") +
      ")>=0;})()", 10000);
    ok(label + ": the meeting moves to the new UTC time from the page", moved === true);
    await layout(page, label + " moved meeting");
  } else {
    ok(label + ": the meeting document form and the calendar-aware slots field are shown", false,
      JSON.stringify({ roomId: Boolean(roomId), docFormShown: Boolean(docFormShown) }));
  }

  /* ---- a sensitive meeting waits for the owner, and the owner opens it from the
     page's own button: the card says it waits, the reminder is refused, and the
     opening act is offered to the owner alone. ---- */
  await page.setValue("#mTitle", sensitiveTitle);
  await page.setValue("#mTz", "UTC");
  await page.setValue("#mWhen", "2026-12-23T09:00");
  await page.setValue("#mMin", "45");
  await page.setValue("#mPeople", "Sensitive Guest | Europe/Berlin");
  const flagged = await page.ev("(function(){var b=document.getElementById('mSensitive');" +
    "if(!b)return false;b.checked=true;return true;})()");
  await page.submit("#mk");
  const waiting = await page.waitFor("(function(){var t=document.body.textContent||'';" +
    "return t.indexOf(" + JSON.stringify(sensitiveTitle) + ")>=0 && " +
    "t.indexOf('waiting for the owner')>=0;})()", 10000);
  ok(label + ": a sensitive meeting is created waiting for the owner", flagged && waiting);
  if (waiting) {
    /* The owner's act is beside the card: the page asks for the note, and the
       answer is what the record keeps. */
    const offered = await page.waitFor("document.querySelectorAll('[data-approve]').length > 0", 8000);
    const whyNot = offered ? "" : await page.ev("(function(){var cards=document.querySelectorAll('#app .card');" +
      "var hit='';for(var i=0;i<cards.length;i++){if(cards[i].textContent.indexOf(" +
      JSON.stringify(sensitiveTitle) + ")>=0)" +
      "{hit=String(cards[i].textContent||'').replace(/\\s+/g,' ').slice(0,140);}}" +
      "return JSON.stringify({cards:cards.length,buttons:document.querySelectorAll('#app .card button').length," +
      "hit:hit});})()");
    ok(label + ": the owner is offered the opening act on the waiting meeting",
      offered === true, String(whyNot).slice(0, 220));
    if (!offered) return;
    await page.ev("(function(){window.prompt=function(){return 'opened in the browser test';};" +
      "var b=document.querySelector('[data-approve]');if(b)b.click();return true;})()");
    /* The waiting state ends when the act is gone and the card says the owner
       opened it: both read from the markup the server's answer produced. */
    const openedOk = await page.waitFor("(function(){var t=document.body.textContent||'';" +
      "return document.querySelectorAll('[data-approve]').length===0 && " +
      "t.indexOf('opened by the owner')>=0;})()", 10000);
    ok(label + ": the owner opens the sensitive meeting and the waiting act is gone",
      openedOk === true,
      JSON.stringify({ openedBy: await page.ev("document.body.textContent.indexOf('opened by the owner')"),
        approve: await page.ev("document.querySelectorAll('[data-approve]').length") }).slice(0, 160));
    await layout(page, label + " sensitive meeting");
    await page.shot("meetings-" + viewport.name + "-sensitive");
  }
  await cleanErrors(page, label + " sensitive");
}

/* ---- the contract room's deal link and accounting summary in the browser:
   the owner creates a contract on the deal of its case, creates a second one
   without a deal and edits it onto that deal, finalises and revises it so the
   new version keeps the link, and a supplier account without cost:read reads
   the contract with no accounting summary. ---- */
async function contractDealScenario(page, viewport, cdp) {
  const label = "contract-deal/" + viewport.name;
  const key = viewport.name + "-" + Date.now().toString(36);
  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  await page.ev("(function(){try{localStorage.setItem('irx.lang','en');}catch(e){}})()");
  await page.goto("/irx-command.html");
  await page.waitFor("document.getElementById('p') !== null || " +
    "document.getElementById('view') !== null", 8000);
  if (await page.ev("Boolean(document.getElementById('p'))")) {
    await page.setValue("#p", OWNER_PASS);
    await page.submit("#f");
  }
  const ready = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in to the command page", ready);
  if (!ready) return;
  page.errors.length = 0;
  const owner = await login("owner@example.com", OWNER_PASS);
  const ownerH = headers(owner.cookie);
  const supplierMade = await ask("/api/action", { method: "POST", headers: ownerH,
    body: JSON.stringify({ type: "supplier-create", name: "Browser Deal Supplier " + key,
      product: "Saffron", requestId: label + "-supplier-" + key }) });
  const supplierId = String((supplierMade.body || {}).id || "");
  const caseMade = await ask("/api/requests", { method: "POST", headers: ownerH,
    body: JSON.stringify({ product: "Saffron deal " + key, qty: 5, unit: "kg",
      path: "export", destCountry: "DE" }) });
  const caseId = String((caseMade.body || {}).id || "");
  const supplierAdded = await ask("/api/requests", { method: "POST", headers: ownerH,
    body: JSON.stringify({ action: "supplier-add", id: caseId, supplierId: supplierId }) });
  const offerMade = await ask("/api/action", { method: "POST", headers: ownerH,
    body: JSON.stringify({ type: "offer-create", caseId: caseId, side: "supplier",
      supplierId: supplierId, price: 4200, currency: "USD",
      requestId: label + "-offer-" + key }) });
  const offerId = String((offerMade.body || {}).id || "");
  const dealMade = await ask("/api/action", { method: "POST", headers: ownerH,
    body: JSON.stringify({ type: "deal-create", caseId: caseId, offerId: offerId,
      requestId: label + "-deal-" + key }) });
  const dealId = String((dealMade.body || {}).id || "");
  const due = await ask("/api/collections", { method: "POST", headers: ownerH,
    body: JSON.stringify({ action: "due", dealId: dealId, currency: "USD", due: 50000 }) });
  const collect = await ask("/api/collections", { method: "POST", headers: ownerH,
    body: JSON.stringify({ action: "collect", dealId: dealId, id: label + "-C1",
      amount: 30000, ref: label + "-R1" }) });
  const invoice = await ask("/api/invoices", { method: "POST", headers: ownerH,
    body: JSON.stringify({ action: "create", dealId: dealId, currency: "USD",
      amount: 40000, dueDate: "2027-01-31" }) });
  const setupOk = Boolean(supplierId && caseId && offerId && dealId) &&
    supplierAdded.status === 200 && due.status === 200 && collect.status === 200 &&
    invoice.status === 200;
  ok(label + ": the case, its deal, its ledger and its invoice are made for the contract room",
    setupOk, JSON.stringify([supplierMade.status, caseMade.status, supplierAdded.status,
      offerMade.status, dealMade.status, due.status, collect.status, invoice.status]).slice(0, 200));
  if (!setupOk) return;

  const withDealTitle = "Browser deal contract " + key;
  await page.ev("location.hash = '#/contracts'");
  const formShown = await page.waitFor("document.getElementById('ctrCreateForm') !== null && " +
    "document.getElementById('ctrDeal') !== null", 8000);
  if (!formShown) { ok(label + ": the contract form with the deal field is shown", false); return; }
  await page.fillAndSubmit("#ctrCreateForm", { ctrCase: caseId, ctrSup: supplierId,
    ctrDeal: dealId, ctrTitle: withDealTitle, ctrTerms: "FOB Bandar Abbas",
    ctrText: "The browser contract with the deal of its case." });
  const withDeal = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" +
    JSON.stringify(withDealTitle) + ")>=0 && t.indexOf(" + JSON.stringify(dealId) +
    ")>=0 && t.indexOf('collected 30,000')>=0 && t.indexOf('invoiced 40,000')>=0 && " +
    "t.indexOf('paid 0')>=0;})()", 10000);
  ok(label + ": the contract is created on the deal of its case and its accounting summary is shown",
    withDeal === true);

  const secondTitle = "Browser moved-deal contract " + key;
  await page.fillAndSubmit("#ctrCreateForm", { ctrCase: caseId, ctrSup: supplierId,
    ctrDeal: "", ctrTitle: secondTitle, ctrTerms: "FOB Bandar Abbas",
    ctrText: "The browser contract edited onto its case's deal." });
  const secondMade = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;return (v.textContent||'').indexOf(" +
    JSON.stringify(secondTitle) + ")>=0;})()", 10000);
  const listed = await ask("/api/contracts?case=" + encodeURIComponent(caseId),
    { headers: { cookie: owner.cookie } });
  const second = ((listed.body && listed.body.contracts) || []).filter(function (one) {
    return one && one.title === secondTitle;
  })[0] || {};
  const secondId = String(second.id || "");
  await page.fillAndSubmit("#ctrActionForm", { ctrId: secondId, ctrAct: "edit",
    ctrEditDeal: dealId });
  const movedDeal = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var cards=v.querySelectorAll('section.panel');" +
    "for(var i=0;i<cards.length;i++){var t=cards[i].textContent||'';" +
    "if(t.indexOf(" + JSON.stringify(secondTitle) + ")>=0 && t.indexOf(" +
    JSON.stringify(dealId) + ")>=0 && t.indexOf('collected 30,000')>=0 && " +
    "t.indexOf('invoiced 40,000')>=0)return true;}return false;})()", 10000);
  ok(label + ": the draft is edited onto its case's deal and the accounting summary follows",
    secondMade === true && secondId.indexOf("CTR-") === 0 && movedDeal === true,
    JSON.stringify([secondMade, secondId, movedDeal]).slice(0, 160));

  await page.fillAndSubmit("#ctrActionForm", { ctrId: secondId, ctrAct: "finalize" });
  const finalized = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var cards=v.querySelectorAll('section.panel');" +
    "for(var i=0;i<cards.length;i++){var t=cards[i].textContent||'';" +
    "if(t.indexOf(" + JSON.stringify(secondTitle) + ")>=0 && t.indexOf('v1')>=0 && " +
    "t.indexOf('final')>=0)return true;}return false;})()", 10000);
  const finalRead = await ask("/api/contracts?id=" + encodeURIComponent(secondId),
    { headers: { cookie: owner.cookie } });
  const finalStatus = String((finalRead.body && finalRead.body.contract &&
    finalRead.body.contract.status) || "");
  await page.fillAndSubmit("#ctrActionForm", { ctrId: secondId, ctrAct: "revise" });
  const revised = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var cards=v.querySelectorAll('section.panel');" +
    "for(var i=0;i<cards.length;i++){var t=cards[i].textContent||'';" +
    "if(t.indexOf(" + JSON.stringify(secondTitle) + ")>=0 && t.indexOf('v2')>=0 && " +
    "t.indexOf(" + JSON.stringify(dealId) + ")>=0 && " +
    "t.indexOf('collected 30,000')>=0)return true;}return false;})()", 10000);
  ok(label + ": the new contract version keeps the deal link and its accounting summary",
    finalized === true && revised === true,
    JSON.stringify([finalized, revised, finalStatus,
      (finalRead.body && finalRead.body.error) || ""]).slice(0, 160));

  const supplierEmail = "browser.deal." + key + "@example.com";
  const supplierPass = "browser-supplier-9";
  const invite = await ask("/api/accounts", { method: "POST", headers: ownerH,
    body: JSON.stringify({ action: "invite", name: "Browser Deal Supplier Account " + key,
      email: supplierEmail, role: "supplier", supplierId: supplierId }) });
  const accepted = await ask("/api/accounts/accept", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: invite.body && invite.body.token, password: supplierPass }) });
  if (accepted.status !== 200) {
    ok(label + ": the supplier account is invited and accepts for the accounting check",
      false, JSON.stringify([invite.status, accepted.status]).slice(0, 140));
    return;
  }
  const supplierLogin = await login(supplierEmail, supplierPass);
  if (supplierLogin.status !== 200 || !supplierLogin.cookie) {
    ok(label + ": the supplier account signs in for the accounting check", false,
      JSON.stringify([invite.status, accepted.status, supplierLogin.status]).slice(0, 160));
    return;
  }
  /* The supplier's own page is the page a supplier account may open: the owner's
     command page is refused to it by the server (`page:owner`). The supplier
     signs in there with its own address and password, reads the contract of its
     case with its deal link, and sees no accounting summary. */
  const supPage = await openPage(cdp, viewport);
  let supplierReady = false;
  let supplierSees = false;
  let supplierText = "";
  try {
    const supOpened = await supPage.goto("/irx-supplier.html");
    ok(label + ": the supplier page loads for a signed-out visitor", supOpened &&
      await supPage.waitFor("document.getElementById('in') !== null", 8000));
    supPage.errors.length = 0;
    await signIn(supPage, supplierEmail, supplierPass);
    supplierReady = await supPage.waitFor("document.getElementById('refine') !== null", 10000);
    supplierSees = await supPage.waitFor("(function(){var a=document.getElementById('app');" +
      "if(!a)return false;var t=a.textContent||'';return t.indexOf(" +
      JSON.stringify(withDealTitle) + ")>=0 && t.indexOf(" + JSON.stringify(dealId) +
      ")>=0;})()", 10000);
    supplierText = await supPage.ev("String((document.getElementById('app')||{}).textContent||'')");
    await cleanErrors(supPage, label + " supplier");
  } finally { await supPage.dispose(); }
  const noAccounting = String(supplierText || "").indexOf("collected 30,000") === -1 &&
    String(supplierText || "").indexOf("invoiced 40,000") === -1 &&
    String(supplierText || "").indexOf("paid 0") === -1;
  ok(label + ": a supplier account without cost:read reads the contract with no accounting summary",
    supplierReady === true && supplierSees === true && noAccounting === true,
    JSON.stringify([supplierReady, supplierSees, noAccounting]) + " " +
      String(supplierText || "").slice(0, 120));
  await cleanErrors(page, label);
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
  const dealRow = await page.ev("(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){var t=String(rows[i].textContent||'');" +
    "if(t.indexOf(" + JSON.stringify(data.dealId) + ")>=0)return t.replace(/\\s+/g,' ').trim();}" +
    "return '';})()");
  ok(label + ": the buyer reads its deal with the delivery commitment of the chosen offer",
    dealRow.indexOf(data.delivery.incoterm) >= 0 &&
    dealRow.indexOf(data.delivery.deliveryPlace) >= 0 &&
    dealRow.indexOf(data.delivery.port) >= 0 &&
    dealRow.indexOf(data.delivery.destCountry) >= 0 &&
    dealRow.indexOf(String(data.delivery.readyDays)) >= 0 &&
    dealRow.indexOf(String(data.delivery.transitDays)) >= 0,
    String(dealRow).slice(0, 200));
  const tableInScroll = await page.ev("(function(){var t=document.querySelector('#app table[data-reqtable]');" +
    "return Boolean(t&&t.parentElement&&t.parentElement.classList.contains('scroll')&&" +
    "getComputedStyle(t.parentElement).overflowX==='auto');})()");
  ok(label + ": the case table sits in a horizontal scroll wrapper", tableInScroll === true);

  /* ---- round 59: where each case stands, and what is followed up on it ---- */
  const road = await page.ev("(function(){var rows=document.querySelectorAll('" + reqRows + "');" +
    "var bar=document.querySelector('#app table[data-reqtable] [data-case-bar]');" +
    "var step=document.querySelector('#app table[data-reqtable] [data-case-step]');" +
    "var out={rows:rows.length,bar:Boolean(bar)," +
    "percent:bar?Number(bar.getAttribute('data-case-bar')):null," +
    "filled:bar&&bar.firstElementChild?" + 
    "String(bar.firstElementChild.getAttribute('style')||''):''," +
    "step:step?String(step.textContent||'').replace(/\\s+/g,' ').trim():''};" +
    "return out;})()");
  ok(label + ": each case shows its step of the seventeen and a bar filled from the record",
    road && road.rows >= 2 && road.bar === true && road.percent >= 1 &&
    road.percent <= 100 && road.filled.indexOf("width:" + road.percent + "%") >= 0 &&
    road.step.indexOf("Received") >= 0 && road.step.indexOf("17") >= 0,
    JSON.stringify(road));
  const followShown = await page.waitFor("(function(){var t=document.body.textContent||'';" +
    "return t.indexOf(" + JSON.stringify(data.followup) + ") >= 0;})()", 8000);
  ok(label + ": the follow-up the owner added is shown in the buyer's own case", followShown);
  const followPanel = await page.ev("(function(){var t=document.body.textContent||'';" +
    "return {hint:t.indexOf('Where the case stands')>=0," +
    "open:t.indexOf('open')>=0||t.indexOf('باز')>=0," +
    "nested:document.querySelectorAll('#app section.panel section.panel').length};})()");
  ok(label + ": the case road panel is a panel of its own and says where the case stands",
    followPanel && followPanel.hint === true && followPanel.nested === 0,
    JSON.stringify(followPanel));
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
  /* ---- round 75: each trade path has a section and a view of its own, with
     its own filter and its own bilingual label. ---- */
  const pathSecReady = await page.waitFor("(function(){var keys=['domestic','export','import','service'];" +
    "var names=['Domestic','Export','Import','Service'];" +
    "for(var i=0;i<keys.length;i++){var s=document.querySelector(\"#app section.panel[data-path-sec='\"+keys[i]+\"']\");" +
    "if(!s)return false;var h=s.querySelector('h2');" +
    "if(!h||String(h.textContent||'').indexOf(names[i])<0)return false;" +
    "if(!s.querySelector('[data-path-q]')||!s.querySelector('[data-path-form]')||" +
    "!s.querySelector('[data-path-count]'))return false;}return true;})()", 10000);
  ok(label + ": the portal has a section and view of its own for each of the four trade paths with its filter and label",
    pathSecReady === true);
  const pathSplit = await page.ev("(function(){function n(k){var s=document.querySelector(" +
    "\"#app [data-path-sec='\"+k+\"']\");return s?s.querySelectorAll('table tbody tr').length:0;}" +
    "var ex=document.querySelector(\"#app [data-path-sec='export'] table tbody\");" +
    "var dox=document.querySelector(\"#app [data-path-sec='domestic'] table tbody\");" +
    "return {export:n('export'),domestic:n('domestic'),import:n('import'),service:n('service')," +
    "exText:ex?String(ex.textContent||'').replace(/\\s+/g,' ').trim():''," +
    "doText:dox?String(dox.textContent||'').replace(/\\s+/g,' ').trim():''};})()");
  ok(label + ": the export section shows only the export case and the domestic section only the domestic one",
    pathSplit && pathSplit.export === 1 && pathSplit.domestic === 1 &&
    pathSplit.exText.indexOf("Saffron") >= 0 && pathSplit.exText.indexOf("Dates") === -1 &&
    pathSplit.doText.indexOf("Dates") >= 0 && pathSplit.doText.indexOf("Saffron") === -1,
    JSON.stringify(pathSplit));
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "zzz-no-match" });
  const pathFiltered = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#app [data-path-sec='export']\");if(!s)return false;" +
    "var rows=s.querySelectorAll('table tbody tr').length;var empty=s.querySelector('.empty');" +
    "return rows===0 && !!empty && String(empty.textContent||'').indexOf('No case matches the filter')>=0;" +
    "})()", 8000);
  ok(label + ": the filter of one trade path narrows only its own section", pathFiltered === true);
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "Saffron" });
  const pathBack = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#app [data-path-sec='export']\");if(!s)return false;" +
    "var rows=s.querySelectorAll('table tbody tr');return rows.length===1 && " +
    "String(rows[0].textContent||'').indexOf('Saffron')>=0;})()", 8000);
  ok(label + ": the filter of the export section finds its case by words again", pathBack === true);
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "" });
  await page.waitFor("document.querySelectorAll(" +
    "\"#app [data-path-sec='export'] table tbody tr\").length === 1", 8000);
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
  const pathImportShown = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#app [data-path-sec='import']\");if(!s)return false;" +
    "var rows=s.querySelectorAll('table tbody tr');if(rows.length<1)return false;" +
    "var got=false;for(var i=0;i<rows.length;i++){var t=String(rows[i].textContent||'');" +
    "if(t.indexOf('Pistachio kernels')>=0)got=true;" +
    "if(t.indexOf('Saffron')>=0||t.indexOf('Dates')>=0)return false;}" +
    "var tag=s.querySelector('[data-path-count]');" +
    "return got && !!tag && String(tag.textContent||'').trim()===String(rows.length);})()", 10000);
  ok(label + ": the new import case appears in the import section only, with its own count",
    pathImportShown === true);
  /* The case tools of the buyer's own case: the search button posts the caseId
     to /api/tools and the server's answer is shown beside the case card. */
  const newCaseId = await page.ev("(function(){var rows=document.querySelectorAll(" +
    "\"#app [data-path-sec='import'] table tbody tr\");if(!rows.length)return '';" +
    "var cell=rows[0].querySelector('td');return cell?String(cell.textContent||'').trim():'';})()");
  await page.click("[data-case-tool='" + String(newCaseId || "") + "|search']");
  const caseToolShown = await page.waitFor("(function(){var o=document.querySelector(" +
    "\"[data-tool-out='" + String(newCaseId || "") + "']\");if(!o)return false;" +
    "var t=String(o.textContent||'');return t.indexOf('hits')>=0 || t.indexOf('نتیجه')>=0;})()", 8000);
  const caseToolShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the case tools button on the buyer's case card runs the search and shows the server's answer",
    Boolean(newCaseId) && caseToolShown && caseToolShape &&
    caseToolShape.width <= caseToolShape.inner + 1, String(newCaseId));
  await layout(page, label + " after the new case");
  await page.shot("portal-" + viewport.name);
  await checkLanguageToggle(page, label);
  const faOption = await page.ev("(function(){document.querySelector(\"[data-lang='fa']\").click();" +
    "return true;})()");
  const rtlOption = await page.waitFor("document.documentElement.lang === 'fa' && " +
    "(function(){var o=document.querySelector(\"#pathPick option[value='export']\");" +
    "return Boolean(o&&o.textContent.indexOf('صادرات')>=0);})()", 5000);
  ok(label + ": the Persian page shows the path filter in Persian", faOption === true && rtlOption);
  const faPaths = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#app [data-path-sec='export']\");if(!s)return false;var h=s.querySelector('h2');" +
    "var l=s.querySelector('label span');return !!h && String(h.textContent||'').indexOf('صادرات')>=0 && " +
    "String(h.textContent||'').indexOf('مسیر تجاری')>=0 && !!l && " +
    "String(l.textContent||'').indexOf('صافی این مسیر تجاری')>=0;})()", 5000);
  ok(label + ": the Persian page names each trade path section and its filter in Persian",
    faPaths === true);
  /* The step of a case is in the language on screen too: the Persian page names
     the step the case stands on, not the server's key alone. */
  const faStep = await page.waitFor("(function(){var s=document.querySelector(" +
    "'#app table[data-reqtable] [data-case-step]');" +
    "var t=s?String(s.textContent||''):'';" +
    "if(t.indexOf('گام')<0)return false;" +
    "var body=document.body.textContent||'';" +
    "return body.indexOf('دریافت شد')>=0;})()", 5000);
  const faWidth = await page.ev("(function(){var b=document.querySelector(" +
    "'#app table[data-reqtable] [data-case-bar]');" +
    "return b?Number(b.getBoundingClientRect().width):0;})()");
  ok(label + ": the Persian page names the step of the case and the bar keeps its width",
    faStep === true && Number(faWidth) > 0, JSON.stringify([faStep, faWidth]));
  await page.shot("portal-case-" + viewport.name + "-fa");
  await page.click("[data-lang='en']");
  await page.waitFor("document.documentElement.lang === 'en'", 5000);
  await page.click("#out");
  await cleanErrors(page, label);
}

/* The listings and My Lists driven as a person drives them in the portal: the
   supplier registers a listing, edits it, publishes it, archives it, takes it
   back to draft, publishes it again, deletes it and restores it; the buyer
   searches for it, filters by the trade path, sends an inquiry, saves it in a
   list, renames the list, removes the item, gets the duplicate name's error
   from the server, deletes the list and restores it; another supplier sees
   none of the first supplier's own listings and none of the buyer's lists.
   Every click is the page's own button, every submit its own form; the rules
   are the server's. The two expected 4xx answers (an empty listing, a
   duplicate list name) are the browser's resource log, not an exception:
   page.errors is cleared after each, as the command gate's 401 is above. */
async function portalListingsScenario(page, viewport, data) {
  const label = "portal-listings/" + viewport.name;
  const tag = "E2E listing " + viewport.name;
  const listName = "E2E list " + viewport.name;
  const renamed = "E2E list renamed " + viewport.name;
  const rowHas = function (extra) {
    return "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
      "for(var i=0;i<rows.length;i++){var t=rows[i].textContent;" +
      "if(t.indexOf(" + JSON.stringify(tag) + ")>=0" +
      (extra ? " && t.indexOf(" + JSON.stringify(extra) + ")>=0" : "") +
      ")return true;}return false;})()";
  };
  const rowButton = function (selector) {
    return "(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
      "for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf(" +
      JSON.stringify(tag) + ")>=0){var b=rows[i].querySelector(" +
      JSON.stringify(selector) + ");if(b){b.click();return true;}}}return false;})()";
  };
  const listPanel = function (name, selector) {
    return "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
      "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" +
      JSON.stringify(name) + ")>=0){var b=hs[i].parentElement.querySelector(" +
      JSON.stringify(selector) + ");if(b){b.click();return true;}}}return false;})()";
  };
  const listHas = function (name, selector) {
    return "(function(){var hs=document.querySelectorAll('#app .panel h2');" +
      "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" +
      JSON.stringify(name) + ")>=0){return Boolean(hs[i].parentElement.querySelector(" +
      JSON.stringify(selector) + "));}}return false;})()";
  };
  page.errors.length = 0;
  const opened = await page.goto("/irx-portal.html");
  ok(label + ": the portal loads for the supplier", opened &&
    await page.waitFor("document.getElementById('in') !== null", 8000));
  /* A refused sign-in (401) shows the server's line with its request id as a
     short reference the owner can copy; the plain error is kept when there is
     no reference. */
  await page.setValue("#email", data.supplierEmail);
  await page.setValue("#password", "not-the-password-9");
  await page.submit("#in");
  const signRef = await page.waitFor("(function(){var e=document.getElementById('inErr');" +
    "if(!e)return false;var b=e.querySelector('button[data-irxref]');" +
    "return !!b && /^RQ-/.test(b.getAttribute('data-irxref')||'') && " +
    "e.textContent.indexOf('ref ') >= 0 && e.textContent.indexOf('stack') === -1;})()", 8000);
  ok(label + ": a refused sign-in shows the server's line and its request id", signRef);
  page.errors.length = 0;
  await signIn(page, data.supplierEmail, PASS);
  const signedIn = await page.waitFor("document.getElementById('myLstForm') !== null", 10000);
  ok(label + ": the supplier signs in and its listing form is shown", signedIn);
  if (!signedIn) return;

  /* ---- 1. an empty listing is refused by the server and the form shows it ---- */
  await page.setValue("#myProd", "");
  await page.setValue("#myCountry", "");
  await page.submit("#myLstForm");
  const blankErr = await page.waitFor("(function(){var e=document.getElementById('myLstErr');" +
    "return !!e && e.textContent.indexOf('product') >= 0;})()", 8000);
  ok(label + ": an empty listing is refused by the server and the form shows its error", blankErr);
  const listRef = await page.waitFor("(function(){var e=document.getElementById('myLstErr');" +
    "if(!e)return false;var b=e.querySelector('button[data-irxref]');" +
    "return !!b && /^RQ-/.test(b.getAttribute('data-irxref')||'') && " +
    "e.textContent.indexOf('ref ') >= 0;})()", 5000);
  ok(label + ": the refused listing shows its request id as a reference", listRef);
  const copyResult = await page.ev("(function(){var e=document.getElementById('myLstErr');" +
    "var b=e&&e.querySelector('button[data-irxref]');if(!b)return '';" +
    "var fake={writeText:function(t){window.__irxCopied=String(t);return Promise.resolve();}};" +
    "try{Object.defineProperty(navigator,'clipboard',{value:fake,configurable:true});}" +
    "catch(err){try{navigator.clipboard.writeText=fake.writeText;}catch(err2){}}" +
    "b.click();" +
    "return new Promise(function(resolve){setTimeout(function(){resolve(" +
    "String(b.getAttribute('data-irxref')||'')+'|'+String(window.__irxCopied||'')+'|'+" +
    "String(b.getAttribute('data-copied')||''));},80);});})()");
  const copyBits = String(copyResult || "").split("|");
  ok(label + ": the reference copies the request id alone and says it was copied",
    copyBits[0].indexOf("RQ-") === 0 && copyBits[0] === copyBits[1] &&
    copyBits[2] === "1",
    String(copyResult).slice(0, 80));
  /* A body with no request id shows only its message; a refused copy falls back
     and puts the button back to the id, with no second error. */
  const noRef = await page.ev("(function(){var e=document.createElement('p');" +
    "document.body.appendChild(e);" +
    "IRX_ERROR.show(e,{ok:false,error:'plain error without a reference'});" +
    "var out=e.textContent+'|'+Boolean(e.querySelector('button[data-irxref]'));" +
    "e.remove();return out;})()");
  ok(label + ": an error with no request id shows its message alone",
    noRef === "plain error without a reference|false", String(noRef));
  const refusedCopy = await page.ev("(function(){var e=document.getElementById('myLstErr');" +
    "var b=e&&e.querySelector('button[data-irxref]');if(!b)return '';" +
    "var denied=function(){return Promise.reject(new Error('denied'));};" +
    "try{Object.defineProperty(navigator,'clipboard',{value:{writeText:denied},configurable:true});}" +
    "catch(err){try{navigator.clipboard.writeText=denied;}catch(err2){}}" +
    "var old=document.execCommand;document.execCommand=function(){return false;};" +
    "b.click();return new Promise(function(resolve){setTimeout(function(){" +
    "document.execCommand=old;resolve(String(b.getAttribute('data-copied')||'')+'|'+" +
    "String(b.textContent||''));},120);});})()");
  ok(label + ": a refused copy turns the button back to the id with no error of its own",
    refusedCopy === "0|" + copyBits[0], String(refusedCopy).slice(0, 80));
  await wait(250);
  page.errors.length = 0;

  /* ---- 2. register a listing through the page ---- */
  await page.setValue("#myProd", tag);
  await page.setValue("#myCountry", "IR");
  await page.setValue("#myCat", "Nuts");
  await page.setValue("#myPath", "export");
  await page.setValue("#myMoq", "5 t");
  await page.setValue("#myUnit", "t");
  await page.setValue("#myDesc", "Registered from the portal: 25 kg bags.");
  await page.setValue("#mySpecs", "Grade: Akbari\nPacking: 25 kg bags");
  await page.submit("#myLstForm");
  const created = await page.waitFor(rowHas("Draft"), 10000);
  const cleanSuccess = await page.ev("(function(){var e=document.getElementById('myLstErr');" +
    "return !e || (String(e.textContent||'') === '' && !e.querySelector('button[data-irxref]'));})()");
  ok(label + ": a successful answer shows no error and no reference", cleanSuccess === true);
  /* The id is the row's own small element: the text of the cells is joined
     without a space, so a pattern over the row would run into the next cell. */
  const lstId = await page.ev("(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "for(var i=0;i<rows.length;i++){if(rows[i].textContent.indexOf(" + JSON.stringify(tag) + ")>=0){" +
    "var s=rows[i].querySelector('small');if(s)return String(s.textContent||'').trim();}}return '';})()");
  ok(label + ": the supplier registers a listing in the portal and it shows as a draft",
    created && String(lstId).indexOf("LST-") === 0, String(lstId));

  /* ---- 3. edit it: the form is filled from the listing and the new MOQ saves ---- */
  const editClicked = await page.ev(rowButton("[data-lstedit]"));
  const editing = await page.waitFor("document.getElementById('myLstCancel') !== null && " +
    "(function(){var el=document.getElementById('myProd');return !!el && " +
    "el.value.indexOf(" + JSON.stringify(tag) + ") === 0;})()", 8000);
  ok(label + ": the edit button opens the form filled from the listing",
    editClicked === true && editing === true);
  await page.setValue("#myMoq", "7 t");
  await page.submit("#myLstForm");
  const edited = await page.waitFor(rowHas("7 t"), 10000);
  ok(label + ": the edited MOQ is saved and shown in the supplier's own row", edited);
  await layout(page, label + " supplier with a listing");

  /* ---- 4. publish, archive, back to draft and publish again through the buttons ---- */
  await page.ev(rowButton("[data-lstpub]"));
  const published = await page.waitFor(rowHas("Published"), 10000);
  ok(label + ": the publish button puts the listing in the catalogue", published);
  await page.ev(rowButton("[data-lstarch]"));
  const archived = await page.waitFor(rowHas("Archived"), 10000);
  ok(label + ": the archive button takes the listing out of the catalogue", archived);
  await page.ev(rowButton("[data-lstdraft]"));
  const backDraft = await page.waitFor(rowHas("Draft"), 10000);
  ok(label + ": the back-to-draft button returns the listing to the draft", backDraft);
  await page.ev(rowButton("[data-lstpub]"));
  const publishedAgain = await page.waitFor(rowHas("Published"), 10000);
  ok(label + ": the listing is published again from the draft", publishedAgain);

  /* ---- 5. the buyer: path filter, search, inquiry, My Lists ---- */
  await page.click("#out");
  await page.waitFor("document.getElementById('in') !== null", 8000);
  await signIn(page, data.buyerEmail, PASS);
  const buyerIn = await page.waitFor("document.getElementById('lstSearch') !== null && " +
    "document.getElementById('mlForm') !== null", 10000);
  ok(label + ": the buyer signs in and the catalogue and My Lists are shown", buyerIn);
  if (!buyerIn) return;
  /* The filter goes first and the search second, one request in flight at a
     time: the sign-in's own read already puts the just-published listing on
     the page, and in the first viewport it is the only published listing, so
     a search sent first would find its answer already on the page and the
     next form would be filled while its request still runs. The portal builds
     its answer from state, not from the form, so a late answer would rebuild
     the form and lose what was filled. The filter hides a row that was there,
     so only the filter's own answer hides it. */
  await page.setValue("#lstQ", tag);
  await page.setValue("#lstPath", "domestic");
  await page.submit("#lstSearch");
  const filteredOut = await page.waitFor("document.getElementById('lstSearch') !== null && " +
    "document.getElementById('app').textContent.indexOf(" + JSON.stringify(tag) + ") === -1", 8000);
  ok(label + ": the trade path filter hides the listing when the path does not match", filteredOut);
  await page.setValue("#lstQ", tag);
  await page.setValue("#lstPath", "export");
  await page.submit("#lstSearch");
  /* The search's own answer is the only one E2E listing row with the path
     label on the page: the filter had just taken the row away, so the check
     waits for the list to show it again, not for a row that was already
     there before the search was sent. */
  const found = await page.waitFor("(function(){var rows=document.querySelectorAll('#app table tbody tr');" +
    "var all=0,mine=0;for(var i=0;i<rows.length;i++){var t=rows[i].textContent;" +
    "if(t.indexOf('E2E listing')>=0){all+=1;if(t.indexOf(" + JSON.stringify(tag) +
    ")>=0 && t.indexOf('Export')>=0)mine+=1;}}return all===1 && mine===1;})()", 10000);
  ok(label + ": the buyer's search finds the published listing with its path label", found);
  /* The filter hides it again, and clearing the filter finds it again: both
     are the page's own answers, each waited for after the row changed. */
  await page.setValue("#lstQ", tag);
  await page.setValue("#lstPath", "domestic");
  await page.submit("#lstSearch");
  const hiddenAgain = await page.waitFor("document.getElementById('lstSearch') !== null && " +
    "document.getElementById('app').textContent.indexOf(" + JSON.stringify(tag) + ") === -1", 8000);
  await page.setValue("#lstQ", tag);
  await page.setValue("#lstPath", "");
  await page.submit("#lstSearch");
  const foundAgain = await page.waitFor(rowHas("Export"), 10000);
  ok(label + ": clearing the filter finds the listing again",
    hiddenAgain === true && foundAgain === true);
  await page.ev(rowButton("[data-ask]"));
  const asking = await page.waitFor("document.getElementById('lstAskForm') !== null", 8000);
  ok(label + ": the inquiry button opens the inquiry form for that listing", asking);
  await page.setValue("#lstAskText", "Please quote 5 t CIF Hamburg from the portal");
  await page.submit("#lstAskForm");
  const asked = await page.waitFor("document.getElementById('app').textContent.indexOf('The inquiry was sent.') >= 0", 10000);
  ok(label + ": the inquiry is sent from the form and the page says so", asked);
  await page.setValue("#mlName", listName);
  await page.submit("#mlForm");
  const listMade = await page.waitFor("document.getElementById('mlAddForm') !== null && " +
    "(function(){var hs=document.querySelectorAll('#app .panel h2');for(var i=0;i<hs.length;i++){" +
    "if(hs[i].textContent.indexOf(" + JSON.stringify(listName) + ")>=0)return true;}return false;})()", 10000);
  ok(label + ": the buyer creates a list and it is shown with the add form", listMade);
  const pickMade = await page.ev("(function(){var s=document.getElementById('mlPick');" +
    "if(!s)return false;for(var i=0;i<s.options.length;i++){if(s.options[i].textContent.indexOf(" +
    JSON.stringify(listName) + ")>=0){s.value=s.options[i].value;return true;}}return false;})()");
  ok(label + ": the new list is the one the add form offers", pickMade === true);
  await page.setValue("#mlListing", String(lstId));
  await page.submit("#mlAddForm");
  const added = await page.waitFor("(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(listName) +
    ")>=0){var p=hs[i].parentElement;return Boolean(p.querySelector('[data-mlremove]')) && " +
    "p.textContent.indexOf(" + JSON.stringify(tag) + ")>=0;}}return false;})()", 10000);
  ok(label + ": the published listing is added to the list and shown with its product", added);
  await layout(page, label + " buyer with My Lists");
  await page.ev(listPanel(listName, "[data-mlrename]"));
  const renaming = await page.waitFor("document.getElementById('mlRenameForm') !== null", 8000);
  ok(label + ": the rename button opens the rename form", renaming);
  await page.setValue("#mlRenameName", renamed);
  await page.submit("#mlRenameForm");
  const renamedOk = await page.waitFor(listHas(renamed, "[data-mlrename]"), 10000);
  ok(label + ": the list is renamed and shown under its new name", renamedOk);
  await page.ev(listPanel(renamed, "[data-mlremove]"));
  const removed = await page.waitFor("(function(){var hs=document.querySelectorAll('#app .panel h2');" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(renamed) +
    ")>=0){var p=hs[i].parentElement;return Boolean(p.querySelector('[data-mlrename]')) && " +
    "!p.querySelector('[data-mlremove]');}}return false;})()", 10000);
  ok(label + ": the item is removed from the list", removed);
  await page.setValue("#mlName", renamed);
  await page.submit("#mlForm");
  const duplicateErr = await page.waitFor(
    "document.getElementById('app').textContent.indexOf('you already have a list with this name') >= 0", 10000);
  ok(label + ": a second list with the same name is refused and the server's error is shown", duplicateErr);
  await wait(250);
  page.errors.length = 0;
  await page.ev(listPanel(renamed, "[data-mldel]"));
  const deleted = await page.waitFor("document.getElementById('app').textContent.indexOf('Deleted lists') >= 0 && " +
    "(function(){var hs=document.querySelectorAll('#app .panel h2');var hasDel=false;var hasAct=false;" +
    "for(var i=0;i<hs.length;i++){if(hs[i].textContent.indexOf(" + JSON.stringify(renamed) + ")>=0){" +
    "if(hs[i].parentElement.querySelector('[data-mlrestore]'))hasDel=true;" +
    "if(hs[i].parentElement.querySelector('[data-mlrename]'))hasAct=true;}}return hasDel && !hasAct;})()", 10000);
  ok(label + ": the deleted list moves to the deleted lists with its restore button", deleted);
  await page.ev(listPanel(renamed, "[data-mlrestore]"));
  const restoredList = await page.waitFor(listHas(renamed, "[data-mlrename]"), 10000);
  ok(label + ": the deleted list is restored and shown with its items again", restoredList);
  await page.click("#out");
  await page.waitFor("document.getElementById('in') !== null", 8000);
  await cleanErrors(page, label + " buyer");

  /* ---- 6. back as the supplier: delete and restore the listing ---- */
  await signIn(page, data.supplierEmail, PASS);
  const supplierBack = await page.waitFor("document.getElementById('myLstForm') !== null && " +
    rowHas("Published"), 10000);
  ok(label + ": the supplier signs in again and reads its published listing", supplierBack);
  if (!supplierBack) return;
  await page.ev(rowButton("[data-lstdel]"));
  const deletedListing = await page.waitFor(rowHas("Deleted"), 10000);
  ok(label + ": the delete button marks the listing deleted", deletedListing);
  await page.ev(rowButton("[data-lstrest]"));
  const restoredListing = await page.waitFor(rowHas("Draft"), 10000);
  ok(label + ": the restore button brings the listing back in draft", restoredListing);
  await page.ev(rowButton("[data-lstpub]"));
  const finalPublish = await page.waitFor(rowHas("Published"), 10000);
  ok(label + ": the restored listing is published again", finalPublish);
  await page.click("#out");
  await page.waitFor("document.getElementById('in') !== null", 8000);

  /* ---- 7. another supplier sees none of the first supplier's own listings and none of the buyer's lists ---- */
  await signIn(page, data.otherSupplierEmail, PASS);
  const otherIn = await page.waitFor("document.getElementById('myLstForm') !== null && " +
    "document.getElementById('app').textContent.indexOf(" + JSON.stringify(renamed) + ") === -1", 10000);
  const otherOwn = await page.ev("(function(){var secs=document.querySelectorAll('#app section.panel');" +
    "for(var i=0;i<secs.length;i++){var h=secs[i].querySelector('h2');" +
    "if(h && h.textContent.indexOf('My listings')>=0){var rows=secs[i].querySelectorAll('table tbody tr');" +
    "for(var j=0;j<rows.length;j++){if(rows[j].textContent.indexOf(" + JSON.stringify(tag) + ")>=0)return false;}" +
    "return true;}}return false;})()");
  ok(label + ": another supplier sees none of the first supplier's own listings and none of the buyer's lists",
    otherIn === true && otherOwn === true);
  await page.click("#out");
  await page.waitFor("document.getElementById('in') !== null", 8000);
  await cleanErrors(page, label + " other supplier");
}

/* The public catalogue's own filter in a real browser: the search box, the
   market select and the origin select work inside the page with no request, in
   English (LTR) and in Persian (RTL), at the phone and the desktop size. */
async function catalogueScenario(page, viewport) {
  const label = "catalogue/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/products/");
  const ready = await page.waitFor("document.querySelector('[data-cat-filters]') !== null && " +
    "document.querySelectorAll('.grid .card[data-words]').length >= 3", 10000);
  ok(label + ": the catalogue loads with its filter and every card", opened && ready);
  if (!ready) return;
  const total = await page.ev("document.querySelectorAll('.grid .card[data-words]').length");
  const counted = await page.waitFor("(function(){var c=document.querySelector('[data-cat-count]');" +
    "return !!c && c.textContent.indexOf(" + JSON.stringify(String(total)) + ") === 0;})()", 5000);
  ok(label + ": the catalogue says how many products are shown", counted === true, String(total));
  await page.setValue("[data-cat-search]", "saffron");
  const searched = await page.waitFor("(function(){var shown=[];" +
    "document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown.push(c.textContent.toLowerCase());});" +
    "return shown.length===2 && shown.every(function(t){return t.indexOf('saffron')>=0;});})()", 5000);
  ok(label + ": the search keeps only the matching products", searched === true);
  await page.setValue("[data-cat-search]", "zzz-no-such-product");
  const noMatch = await page.waitFor("(function(){var e=document.querySelector('[data-cat-empty]');" +
    "var shown=0;document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown+=1;});return shown===0 && !!e && e.hidden===false;})()", 5000);
  ok(label + ": a search with no match shows the no-match text and hides every card", noMatch === true);
  await page.setValue("[data-cat-search]", "");
  await page.setValue("[data-cat-market]", "rugs");
  const byMarket = await page.waitFor("(function(){var shown=0,good=true;" +
    "document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden){shown+=1;if(c.getAttribute('data-cat')!=='rugs')good=false;}});" +
    "return good && shown===2;})()", 5000);
  ok(label + ": the market filter keeps only the cards of that market", byMarket === true);
  await page.setValue("[data-cat-market]", "");
  await page.setValue("[data-cat-country]", "IR");
  const byCountry = await page.waitFor("(function(){var shown=0,good=true;" +
    "document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden){shown+=1;if(c.getAttribute('data-origin')!=='IR')good=false;}});" +
    "return good && shown===" + String(total) + ";})()", 5000);
  ok(label + ": the origin filter keeps the cards of that origin", byCountry === true);
  await layout(page, label + " filtered");
  /* the Persian catalogue: the same filter with the Persian labels, in RTL */
  await page.goto("/fa/products/");
  const faReady = await page.waitFor("document.querySelector('[data-cat-filters]') !== null && " +
    "document.documentElement.lang === 'fa' && document.documentElement.dir === 'rtl'", 10000);
  await page.setValue("[data-cat-search]", "زعفران");
  const faFound = await page.waitFor("(function(){var shown=0;" +
    "document.querySelectorAll('.grid .card[data-words]').forEach(function(c){" +
    "if(!c.hidden)shown+=1;});return shown===2;})()", 5000);
  ok(label + ": the Persian catalogue filters in RTL with its own words", faReady && faFound);
  const faShape = await page.ev("(function(){return {inner:window.innerWidth," +
    "scroll:document.documentElement.scrollWidth,body:document.body?document.body.scrollWidth:0," +
    "lang:document.documentElement.lang,dir:document.documentElement.dir," +
    "viewport:Boolean(document.querySelector('meta[name=viewport]')),title:document.title};})()");
  ok(label + ": the Persian catalogue declares RTL, its language and viewport with no horizontal overflow",
    faShape && faShape.inner > 0 && faShape.scroll <= faShape.inner + 1 &&
    faShape.body <= faShape.inner + 1 && faShape.lang === "fa" && faShape.dir === "rtl" &&
    faShape.viewport === true && Boolean(faShape.title), JSON.stringify(faShape));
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
    ["inbox", "#inboxFilterForm", "inbox"],
    ["logistics", "#shipCreateForm", "logistics"],
    ["users", "#usrInviteForm", "users"],
    ["services", "#svcCreateForm", "services"],
    ["security", "[data-room-act=sec-load]", "security"],
    ["readiness", "[data-room-act=ready-load]", "readiness"],
    ["emailMgmt", "[data-room-act=mail-load]", "emailMgmt"],
    ["opportunities", "#oppLoadForm", "opportunities"],
    ["tools", "#toolsOpenForm", "tools"],
    ["analytics", "#anaFilterForm", "analytics"],
    ["repStatus", "#repStatusForm", "repStatus"],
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
        room[2] === "repStatus" ||
        (shape.forms >= 1 && shape.fields >= 1)) &&
      shape.width <= shape.inner + 1 && shape.bodyW <= shape.inner + 1,
      JSON.stringify(shape));
  }
  /* the internal discovery engine: a supplier is seeded with a verified product
     and a market, the form in the opportunities view asks for that need, and
     the candidate table the server answered is read in the real browser; a
     scoped account is refused the engine and the page writes no error */
  const discSeed = await page.ev("(async function(){var r=await fetch('/api/parties'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'create',kind:'supplier',company:" +
    JSON.stringify("Browser Disc Nuts " + viewport.name) + ",country:'TR'})});" +
    "var d=await r.json();var id=String((d&&d.party&&d.party.id)||'');" +
    "if(!id)return {status:r.status,id:'',why:String((d&&d.error)||'')};" +
    "var p=await fetch('/api/parties',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'product',id:id," +
    "product:'Pistachio kernels',status:'verified'})});" +
    "return {status:p.status,id:id,product:p.status};})()");
  await page.ev("location.hash = '#/opportunities'");
  const discForm = await page.waitFor("document.getElementById('engForm') !== null", 8000);
  await page.fillAndSubmit("#engForm", { engKindIn: "supplier", engCountryIn: "TR",
    engProductIn: "Pistachio kernels", engPathIn: "export", engPartyIn: "" });
  const discShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "return v && (v.textContent||'').indexOf(" + JSON.stringify(discSeed.id) + ")>=0;})()", 8000);
  const discShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v.querySelector('#engOut');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.textContent.indexOf('No company of the registry')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the discovery engine names the seeded company with its score and no error",
    discSeed && discSeed.id.length > 0 && discSeed.product === 200 && discForm && discShown &&
    discShape && discShape.err === "" && discShape.rows >= 1 &&
    discShape.width <= discShape.inner + 1, JSON.stringify(discShape));
  /* the saved discovery follow-ups: the suggestion the engine shows is saved
     with a note and a day in the opportunities view, the saved row is read
     back from the server with no contact and no error, and the owner removes
     it from the page; the list is empty again and the page does not overflow */
  const dsvForm = await page.waitFor("document.getElementById('dsvForm') !== null", 8000);
  await page.fillAndSubmit("#dsvForm", { dsvKindIn: "party", dsvRefIn: discSeed.id,
    dsvNoteIn: "Follow up on the quote", dsvDayIn: "2026-03-01" });
  const dsvShown = await page.waitFor("(function(){var out=document.getElementById('dsvOut');" +
    "return out && (out.textContent||'').indexOf(" + JSON.stringify(discSeed.id) + ")>=0;})()", 8000);
  const dsvShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#dsvOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "note:out?out.textContent.indexOf('Follow up on the quote')>=0:false," +
    "day:out?out.textContent.indexOf('2026-03-01')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const dsvApi = await page.ev("(async function(){var r=await fetch('/api/discovery-saves'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var t=JSON.stringify(d);var q=String.fromCharCode(34);" +
    "return {status:r.status,count:Number((d&&d.count)||0)," +
    "party:(d&&d.saves||[]).some(function(one){return one.kind==='party'&&" +
    "one.refId===" + JSON.stringify(discSeed.id) + "&&one.note==='Follow up on the quote';})," +
    "contact:t.indexOf(q+'contact'+q)>=0||t.indexOf(q+'email'+q)>=0||" +
    "t.indexOf(q+'phone'+q)>=0};})()");
  ok(label + ": the saved discovery suggestion is saved with its note and its day, read back from the server with no contact, and the page does not overflow",
    dsvForm && dsvShown && dsvShape && dsvShape.err === "" && dsvShape.rows >= 1 &&
    dsvShape.note && dsvShape.day && dsvShape.width <= dsvShape.inner + 1 &&
    dsvApi && dsvApi.status === 200 && dsvApi.count === 1 && dsvApi.party &&
    dsvApi.contact === false, JSON.stringify([dsvShape, dsvApi]).slice(0, 240));
  const dsvButton = await page.waitFor(
    "document.querySelector(\"[data-room-act^='dsv-remove']\") !== null", 8000);
  if (dsvButton) await page.click("[data-room-act^='dsv-remove']");
  const dsvGone = await page.waitFor("(function(){var out=document.getElementById('dsvOut');" +
    "return out && out.querySelector('.empty') !== null;})()", 8000);
  const dsvAfter = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#dsvOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the owner removes the saved discovery suggestion from the page, and the list is empty again",
    dsvButton && dsvGone && dsvAfter && dsvAfter.err === "" && dsvAfter.empty === true &&
    dsvAfter.width <= dsvAfter.inner + 1, JSON.stringify(dsvAfter));
  /* the periodic discovery report: the range form in the opportunities view
     reads the engine's report for the last two days — the needs, the
     candidates and the gaps counted by country, product and trade path with
     no identity, no error and no overflow — and the CSV is a file with its
     header; an invalid range is answered 400 */
  const drForm = await page.waitFor("document.getElementById('drForm') !== null", 8000);
  const drDayAt = function (offset) {
    return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  };
  const drFromDay = drDayAt(-1);
  const drToDay = drDayAt(0);
  await page.fillAndSubmit("#drForm", { drFromIn: drFromDay, drToIn: drToDay });
  const drShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#drOut'):null;" +
    "return out && out.querySelectorAll('table tbody tr').length >= 1 && " +
    "out.textContent.indexOf('DE')>=0;})()", 8000);
  const drShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#drOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "need:out?out.textContent.indexOf('pistachio kernels')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const drBaseline = page.errors.length;
  const drApi = await page.ev("(async function(){" +
    "var bad=await fetch('/api/discovery-report?from=2026-01-02&to=2026-01-01'," +
    "{headers:{'Accept':'application/json'}});var b=await bad.json();" +
    "var c=await fetch('/api/discovery-report?format=csv&from='+" +
    "encodeURIComponent(" + JSON.stringify(drFromDay) + ")+'&to='+encodeURIComponent(" +
    JSON.stringify(drToDay) + "));var t=await c.text();" +
    "return {bad:bad.status,badOk:Boolean(b&&b.ok===false),csv:c.status," +
    "csvType:String(c.headers.get('content-type')||''),head:t.slice(0,60)};})()");
  ok(label + ": the periodic discovery report reads the needs and the candidates of the range by country, product and path, and its CSV is a file",
    drForm && drShown && drShape && drShape.err === "" && drShape.rows >= 1 &&
    drShape.need === true && drShape.width <= drShape.inner + 1 &&
    drApi && drApi.bad === 400 && drApi.badOk === true && drApi.csv === 200 &&
    drApi.csvType.indexOf("text/csv") === 0 &&
    drApi.head.indexOf("country,product,path,needs,candidates,gaps") >= 0,
    JSON.stringify([drShape, drApi]).slice(0, 240));
  /* The invalid range was asked for on purpose: the browser logs it as one
     failed load of the discovery report, and every other error is a fault. */
  const drLogged = page.errors.slice(drBaseline);
  page.errors.length = drBaseline;
  ok(label + ": the invalid range logs only the refused load of the discovery report",
    drLogged.length >= 1 && drLogged.every(function (one) {
      return one.indexOf("400") >= 0 && one.indexOf("/api/discovery-report") >= 0;
    }), drLogged.join(" | ").slice(0, 200));
  /* the local market watch list: the owner puts the country and the path of
     the portal's import case on the watch list in the opportunities view —
     DE and the import path — the row is read back from the server with the
     engine's gap and the demand of the case, with no identity and no error,
     and the owner takes it off with its reason: the list is empty again and
     the page does not overflow */
  const wlForm = await page.waitFor("document.getElementById('wlForm') !== null", 8000);
  await page.fillAndSubmit("#wlForm", { wlCountryIn: "DE", wlPathIn: "import" });
  const wlShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelectorAll('table tbody tr').length >= 1 && " +
    "out.textContent.indexOf('DE') >= 0;})()", 8000);
  const wlShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "import:out?out.textContent.toLowerCase().indexOf('import')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var t=JSON.stringify(d);var q=String.fromCharCode(34);" +
    "var one=(d&&d.watches||[]).filter(function(x){return x&&x.country==='DE'&&" +
    "x.path==='import';})[0]||null;" +
    "return {status:r.status,count:Number((d&&d.count)||0)," +
    "demand:one?one.demand.cases:0,newCases:one?one.new.cases:-1," +
    "gapSide:one&&one.gap?String(one.gap.side||''):''," +
    "reasons:one&&Array.isArray(one.reasons)?one.reasons.length:0," +
    "identity:t.indexOf(q+'partyId'+q)>=0||t.indexOf(q+'caseId'+q)>=0||" +
    "t.indexOf(q+'company'+q)>=0};})()");
  ok(label + ": the local market watch list saves the market with the engine's gap and new demand, read back with no identity and no error",
    wlForm && wlShown && wlShape && wlShape.err === "" && wlShape.rows >= 1 &&
    wlShape.import === true && wlShape.width <= wlShape.inner + 1 &&
    wlApi && wlApi.status === 200 && wlApi.count === 1 && wlApi.demand >= 1 &&
    wlApi.newCases === 0 && wlApi.gapSide.length > 0 && wlApi.reasons >= 1 &&
    wlApi.identity === false, JSON.stringify([wlShape, wlApi]).slice(0, 240));
  const wlButton = await page.waitFor(
    "document.querySelector(\"[data-room-act^='wl-remove']\") !== null", 8000);
  if (wlButton) await page.setValue("#wlReasonIn", "checked in the browser");
  if (wlButton) await page.click("[data-room-act^='wl-remove']");
  const wlGone = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null;})()", 8000);
  const wlAfter = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the owner takes the market off the watch list with its reason, and the list is empty again",
    wlButton && wlGone && wlAfter && wlAfter.err === "" && wlAfter.empty === true &&
    wlAfter.width <= wlAfter.inner + 1, JSON.stringify(wlAfter));
  /* the new-gap view of the watch list: the button of the watch panel asks
     the server for its own gaps=new answer — a market the owner puts on the
     list has no gap yet, so the view is empty with its own empty text; a case
     in that market makes its gap new, so the view shows only that market
     with its missing side, its new demand and its written reasons, and no
     identity; the owner takes it off with its reason, and the list is empty
     again. Each viewport watches its own country. */
  const wlGapsCountry = viewport.name === "phone" ? "FR" : "IT";
  const wlGapsButton = await page.waitFor(
    "document.querySelector(\"[data-room-act='wl-gaps']\") !== null", 8000);
  if (wlGapsButton) await page.fillAndSubmit("#wlForm",
    { wlCountryIn: wlGapsCountry, wlPathIn: "import" });
  const wlGapsAdded = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelectorAll('table tbody tr').length >= 1 && " +
    "out.textContent.indexOf(" + JSON.stringify(wlGapsCountry) + ") >= 0;})()", 8000);
  if (wlGapsButton) await page.click("[data-room-act='wl-gaps']");
  const wlGapsEmpty = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market has a new gap') >= 0;})()", 8000);
  const wlGapsEmptyShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "note:out?out.textContent.indexOf('No market has a new gap or a changed missing side right now.')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlGapsCase = await page.ev("(async function(){var r=await fetch('/api/requests'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:1,path:'import'," +
    "destCountry:" + JSON.stringify(wlGapsCountry) + "})});" +
    "var d=await r.json();return {status:r.status,id:String((d&&d.id)||'')};})()");
  if (wlGapsButton) await page.click("[data-room-act='wl-gaps']");
  const wlGapsShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelectorAll('table tbody tr').length >= 1 && " +
    "out.textContent.indexOf(" + JSON.stringify(wlGapsCountry) + ") >= 0 && " +
    "out.textContent.indexOf('supplier') >= 0;})()", 8000);
  const wlGapsShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "country:out?out.textContent.indexOf(" + JSON.stringify(wlGapsCountry) + ")>=0:false," +
    "missing:out?out.textContent.indexOf('supplier')>=0:false," +
    "demand:out?out.textContent.indexOf('1 · 1')>=0:false," +
    "reason:out?out.textContent.indexOf('a gap is open in this market and none was open at the previous reading')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlGapsApi = await page.ev("(async function(){var r=await fetch('/api/watchlist?gaps=new'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var t=JSON.stringify(d);var q=String.fromCharCode(34);" +
    "var one=(d&&d.watches||[]).filter(function(x){return x&&x.country===" +
    JSON.stringify(wlGapsCountry) + "&&x.path==='import';})[0]||null;" +
    "return {status:r.status,gaps:String((d&&d.gaps)||''),count:Number((d&&d.count)||0)," +
    "rows:((d&&d.watches)||[]).length,gapNew:one?one.gapNew===true:false," +
    "side:one&&one.gap?String(one.gap.side||''):''," +
    "missing:one&&one.gap&&Array.isArray(one.gap.missing)?one.gap.missing.join(','):''," +
    "newCases:one&&one.new?Number(one.new.cases):-1," +
    "newQty:one&&one.new?Number(one.new.qty):-1," +
    "why:one&&Array.isArray(one.reasons)&&one.reasons.some(function(x){" +
    "return String(x).indexOf('a gap is open in this market and none was open at the previous reading')>=0;})," +
    "identity:t.indexOf(q+'partyId'+q)>=0||t.indexOf(q+'caseId'+q)>=0||" +
    "t.indexOf(q+'company'+q)>=0};})()");
  ok(label + ": the new-gap view of the watch list is empty without a new gap, and keeps only the market whose gap is new with its missing side, its new demand and its reasons and no identity",
    wlGapsButton && wlGapsAdded && wlGapsEmpty && wlGapsEmptyShape &&
    wlGapsEmptyShape.err === "" && wlGapsEmptyShape.empty === true &&
    wlGapsEmptyShape.note === true &&
    wlGapsEmptyShape.width <= wlGapsEmptyShape.inner + 1 &&
    wlGapsCase && wlGapsCase.status === 200 && wlGapsCase.id.length > 0 &&
    wlGapsShown && wlGapsShape && wlGapsShape.err === "" &&
    wlGapsShape.rows === 1 && wlGapsShape.empty === false &&
    wlGapsShape.country === true && wlGapsShape.missing === true &&
    wlGapsShape.demand === true && wlGapsShape.reason === true &&
    wlGapsShape.width <= wlGapsShape.inner + 1 &&
    wlGapsApi && wlGapsApi.status === 200 && wlGapsApi.gaps === "new" &&
    wlGapsApi.count === 1 && wlGapsApi.rows === 1 && wlGapsApi.gapNew === true &&
    wlGapsApi.side === "supplier" && wlGapsApi.missing.indexOf("supplier") >= 0 &&
    wlGapsApi.newCases === 1 && wlGapsApi.newQty === 1 && wlGapsApi.why === true &&
    wlGapsApi.identity === false,
    JSON.stringify([wlGapsEmptyShape, wlGapsShape, wlGapsApi]).slice(0, 240));
  const wlGapsRemoveButton = await page.waitFor(
    "document.querySelector(\"[data-room-act^='wl-remove']\") !== null", 8000);
  if (wlGapsRemoveButton) await page.setValue("#wlReasonIn", "the gaps view check is done");
  if (wlGapsRemoveButton) await page.click("[data-room-act^='wl-remove']");
  const wlGapsGone = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlGapsAfter = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlGapsAfterApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,count:Number((d&&d.count)||0)};})()");
  ok(label + ": the owner takes the market of the gaps view off with its reason, and the list is empty again",
    wlGapsRemoveButton && wlGapsGone && wlGapsAfter && wlGapsAfter.err === "" &&
    wlGapsAfter.empty === true && wlGapsAfter.width <= wlGapsAfter.inner + 1 &&
    wlGapsAfterApi && wlGapsAfterApi.status === 200 && wlGapsAfterApi.count === 0,
    JSON.stringify([wlGapsAfter, wlGapsAfterApi]));
  /* the country filter of the watch list: the filter form of the watch
     panel asks the server for its own country view — two markets of two
     countries are put on the list, the view keeps only the market of the
     chosen country, the server answers the same with the country and no
     identity, the two filters work together, a country with no watched
     market shows the page's own empty text, clearing the filter returns
     every watched market, and the owner takes both markets off. Each
     viewport watches its own countries. */
  const wlFilterOn = viewport.name === "phone" ? "DE" : "AE";
  const wlFilterOther = viewport.name === "phone" ? "TR" : "OM";
  const wlFilterNone = viewport.name === "phone" ? "OM" : "TR";
  const wlFilterReady = await page.waitFor("document.getElementById('wlFilterForm') !== null && " +
    "document.getElementById('wlFilterCountryIn') !== null", 8000);
  const wlFilterSeed = await page.ev("(async function(){var pairs=[" +
    "{country:" + JSON.stringify(wlFilterOn) + ",path:'import'}," +
    "{country:" + JSON.stringify(wlFilterOther) + ",path:'export'}];" +
    "var out=[];for(var i=0;i<pairs.length;i++){var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'add',country:pairs[i].country,path:pairs[i].path})});" +
    "var d=await r.json();out.push({status:r.status," +
    "id:String((d&&d.watch&&d.watch.id)||'')});}return out;})()");
  if (wlFilterReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: wlFilterOn });
  const wlFilterShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');" +
    "if(trs.length!==1)return false;var b=trs[0].querySelector('td b');" +
    "return b && String(b.textContent||'')===" + JSON.stringify(wlFilterOn) + ";})()", 8000);
  const wlFilterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "first:out?String((out.querySelector('table tbody tr td b')||{}).textContent||''):''," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlFilterApi = await page.ev("(async function(){var q=String.fromCharCode(34);" +
    "var a=await fetch('/api/watchlist?country='+encodeURIComponent(" +
    JSON.stringify(wlFilterOn) + "),{headers:{'Accept':'application/json'}});" +
    "var da=await a.json();var ta=JSON.stringify(da);" +
    "var b=await fetch('/api/watchlist?gaps=new&country='+encodeURIComponent(" +
    JSON.stringify(wlFilterOn) + "),{headers:{'Accept':'application/json'}});" +
    "var db=await b.json();var tb=JSON.stringify(db);" +
    "return {st:a.status,count:Number((da&&da.count)||0)," +
    "country:String((da&&da.country)||''),rows:((da&&da.watches)||[]).length," +
    "all:((da&&da.watches)||[]).every(function(x){return x&&x.country===" +
    JSON.stringify(wlFilterOn) + ";})," +
    "st2:b.status,count2:Number((db&&db.count)||0),gaps2:String((db&&db.gaps)||'')," +
    "country2:String((db&&db.country)||''),rows2:((db&&db.watches)||[]).length," +
    "identity:ta.indexOf(q+'partyId'+q)>=0||ta.indexOf(q+'caseId'+q)>=0||" +
    "ta.indexOf(q+'company'+q)>=0||tb.indexOf(q+'caseId'+q)>=0};})()");
  ok(label + ": the country filter of the watch list keeps only the market of that country, the server answers the same with no identity and the two filters work together",
    wlFilterReady && wlFilterSeed && wlFilterSeed.length === 2 &&
    wlFilterSeed.every(function (one) {
      return one && one.status === 200 && one.id.indexOf("WCH-") === 0;
    }) &&
    wlFilterShown && wlFilterShape && wlFilterShape.err === "" &&
    wlFilterShape.rows === 1 && wlFilterShape.empty === false &&
    wlFilterShape.first === wlFilterOn &&
    wlFilterShape.width <= wlFilterShape.inner + 1 &&
    wlFilterApi && wlFilterApi.st === 200 && wlFilterApi.count === 1 &&
    wlFilterApi.country === wlFilterOn && wlFilterApi.rows === 1 &&
    wlFilterApi.all === true &&
    wlFilterApi.st2 === 200 && wlFilterApi.count2 === 0 &&
    wlFilterApi.gaps2 === "new" && wlFilterApi.country2 === wlFilterOn &&
    wlFilterApi.rows2 === 0 && wlFilterApi.identity === false,
    JSON.stringify([wlFilterShape, wlFilterApi]).slice(0, 240));
  if (wlFilterReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: wlFilterNone });
  const wlFilterEmpty = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market of this country is on the watch list.') >= 0;})()", 8000);
  const wlFilterEmptyShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "note:out?out.textContent.indexOf('No market of this country is on the watch list.')>=0:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlFilterNoneApi = await page.ev("(async function(){var r=await fetch('/api/watchlist?country='+" +
    "encodeURIComponent(" + JSON.stringify(wlFilterNone) + ")," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,count:Number((d&&d.count)||0)," +
    "country:String((d&&d.country)||''),rows:((d&&d.watches)||[]).length};})()");
  if (wlFilterReady) await page.fillAndSubmit("#wlFilterForm", { wlFilterCountryIn: "" });
  const wlFilterCleared = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');" +
    "if(trs.length!==2)return false;" +
    "var a=trs[0].querySelector('td b'),b=trs[1].querySelector('td b');" +
    "var ca=a?String(a.textContent||''):'',cb=b?String(b.textContent||''):'';" +
    "return (ca===" + JSON.stringify(wlFilterOn) + "&&cb===" + JSON.stringify(wlFilterOther) + ")||" +
    "(ca===" + JSON.stringify(wlFilterOther) + "&&cb===" + JSON.stringify(wlFilterOn) + ");})()", 8000);
  const wlFilterClearedShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v? v.querySelector('#wlOut') : null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "empty:out?out.querySelector('.empty')!==null:false," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlFilterAllApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,count:Number((d&&d.count)||0)};})()");
  const wlFilterIds = (wlFilterSeed || []).map(function (one) {
    return String((one && one.id) || "");
  });
  const wlFilterClean = await page.ev("(async function(){var ids=" + JSON.stringify(wlFilterIds) +
    ";for(var i=0;i<ids.length;i++){await fetch('/api/watchlist',{method:'POST'," +
    "headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:ids[i],reason:'the country filter check is done'})});}" +
    "var r=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d=await r.json();return {status:r.status,count:Number((d&&d.count)||0)};})()");
  if (wlFilterReady) await page.click("[data-room-act='wl-load']");
  const wlFilterEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  ok(label + ": a country with no watched market shows the page's own empty text, clearing the filter returns every watched market, and the owner takes both markets off",
    wlFilterEmpty && wlFilterEmptyShape && wlFilterEmptyShape.err === "" &&
    wlFilterEmptyShape.empty === true && wlFilterEmptyShape.note === true &&
    wlFilterEmptyShape.width <= wlFilterEmptyShape.inner + 1 &&
    wlFilterNoneApi && wlFilterNoneApi.status === 200 && wlFilterNoneApi.count === 0 &&
    wlFilterNoneApi.country === wlFilterNone && wlFilterNoneApi.rows === 0 &&
    wlFilterCleared && wlFilterClearedShape && wlFilterClearedShape.err === "" &&
    wlFilterClearedShape.rows === 2 && wlFilterClearedShape.empty === false &&
    wlFilterClearedShape.width <= wlFilterClearedShape.inner + 1 &&
    wlFilterAllApi && wlFilterAllApi.status === 200 && wlFilterAllApi.count === 2 &&
    wlFilterClean && wlFilterClean.status === 200 && wlFilterClean.count === 0 &&
    wlFilterEnd,
    JSON.stringify([wlFilterEmptyShape, wlFilterNoneApi, wlFilterClearedShape,
      wlFilterAllApi, wlFilterClean]).slice(0, 240));
  /* the sort of the watch list: the sort select beside the country filter asks
     the server for the order it names — country and trade path by default,
     path, newest or oldest — the rows come back in that order, the order
     works with the country filter, a sort outside the four is refused 400
     naming them from the server, the answer carries no identity, and the
     owner takes the markets off. Each viewport sorts its own markets. */
  const wlSortA = viewport.name === "phone" ? "DE" : "IT";
  const wlSortB = viewport.name === "phone" ? "FR" : "ES";
  const wlSortC = viewport.name === "phone" ? "AE" : "OM";
  const wlSortPairs = [
    { country: wlSortB, path: "export" },
    { country: wlSortA, path: "service" },
    { country: wlSortC, path: "import" },
    { country: wlSortA, path: "domestic" }
  ];
  const wlSortCountries = function (list) {
    return list.map(function (one) { return one.country; }).join(",");
  };
  const wlSortByCountry = wlSortPairs.slice().sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  });
  const wlSortByPath = wlSortPairs.slice().sort(function (left, right) {
    if (left.path !== right.path) return left.path < right.path ? -1 : 1;
    return left.country < right.country ? -1 : (left.country > right.country ? 1 : 0);
  });
  const wlSortCountryOrder = wlSortCountries(wlSortByCountry);
  const wlSortPathOrder = wlSortCountries(wlSortByPath);
  const wlSortNewOrder = wlSortCountries(wlSortPairs.slice().reverse());
  const wlSortOldOrder = wlSortCountries(wlSortPairs);
  const wlSortReady = await page.waitFor("document.getElementById('wlSortIn') !== null", 8000);
  const wlSortDefault = await page.ev("(function(){var sel=document.getElementById('wlSortIn');" +
    "return {value:sel?String(sel.value||''):''," +
    "opts:sel?[].map.call(sel.options,function(o){return o.value;}).join(','):''};})()");
  const wlSortSeed = await page.ev("(async function(){var pairs=" + JSON.stringify(wlSortPairs) + ";" +
    "var out=[];for(var i=0;i<pairs.length;i++){" +
    "if(i>0)await new Promise(function(r){setTimeout(r,15);});" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'add',country:pairs[i].country," +
    "path:pairs[i].path})});var d=await r.json();out.push({status:r.status," +
    "id:String((d&&d.watch&&d.watch.id)||'')});}return out;})()");
  if (wlSortReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSortIn: "path" });
  const wlSortPathShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==4)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';}).join(',');" +
    "return cs===" + JSON.stringify(wlSortPathOrder) + ";})()", 8000);
  const wlSortShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "var sel=document.getElementById('wlSortIn');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "opts:sel?[].map.call(sel.options,function(o){return o.value;}).join(','):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSortApi = await page.ev("(async function(){var q=String.fromCharCode(34);" +
    "var a=await fetch('/api/watchlist?sort=path',{headers:{'Accept':'application/json'}});" +
    "var da=await a.json();var ta=JSON.stringify(da);" +
    "var c=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var dc=await c.json();" +
    "var cs=function(d){return ((d&&d.watches)||[]).map(function(x){return String((x&&x.country)||'');}).join(',');};" +
    "return {st:a.status,sort:String((da&&da.sort)||''),rows:cs(da)," +
    "defaultSort:String((dc&&dc.sort)||''),defaultRows:cs(dc)," +
    "identity:ta.indexOf(q+'partyId'+q)>=0||ta.indexOf(q+'caseId'+q)>=0||" +
    "ta.indexOf(q+'company'+q)>=0};})()");
  ok(label + ": the watch sort select asks the server for the path order with its four values and no identity",
    wlSortReady && wlSortSeed && wlSortSeed.length === 4 &&
    wlSortSeed.every(function (one) {
      return one && one.status === 200 && one.id.indexOf("WCH-") === 0;
    }) &&
    wlSortPathShown === true && wlSortShape && wlSortShape.err === "" &&
    wlSortShape.rows === 4 &&
    wlSortDefault && wlSortDefault.value === "country" &&
    wlSortDefault.opts === "country,path,new,old" &&
    wlSortShape.opts === "country,path,new,old" &&
    wlSortShape.width <= wlSortShape.inner + 1 &&
    wlSortApi && wlSortApi.st === 200 && wlSortApi.sort === "path" &&
    wlSortApi.rows === wlSortPathOrder &&
    wlSortApi.defaultSort === "" &&
    wlSortApi.defaultRows === wlSortCountryOrder &&
    wlSortApi.identity === false,
    JSON.stringify([wlSortShape, wlSortApi]).slice(0, 240));
  if (wlSortReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSortIn: "new" });
  const wlSortNewShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==4)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';}).join(',');" +
    "return cs===" + JSON.stringify(wlSortNewOrder) + ";})()", 8000);
  const wlSortNewShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlSortReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: wlSortA, wlSortIn: "new" });
  const wlSortPartyShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==2)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';}).join(',');" +
    "return cs===" + JSON.stringify([wlSortA, wlSortA].join(",")) + ";})()", 8000);
  const wlSortPartyShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "first:out?String((out.querySelector('table tbody tr td:nth-child(2)')||{}).textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlSortReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSortIn: "old" });
  const wlSortOldShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==4)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';}).join(',');" +
    "return cs===" + JSON.stringify(wlSortOldOrder) + ";})()", 8000);
  const wlSortOldShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSortApi2 = await page.ev("(async function(){var r=await fetch('/api/watchlist?country=" +
    encodeURIComponent(wlSortA) + "&sort=old'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,country:String((d&&d.country)||''),sort:String((d&&d.sort)||'')," +
    "paths:((d&&d.watches)||[]).map(function(x){return String((x&&x.path)||'');}).join(',')};})()");
  ok(label + ": the sort select orders the watch list by newest and oldest, and the country filter with a sort keeps only that country",
    wlSortNewShown === true && wlSortNewShape && wlSortNewShape.err === "" &&
    wlSortNewShape.rows === 4 &&
    wlSortNewShape.width <= wlSortNewShape.inner + 1 &&
    wlSortPartyShown === true && wlSortPartyShape && wlSortPartyShape.err === "" &&
    wlSortPartyShape.rows === 2 && wlSortPartyShape.first.indexOf("Domestic") >= 0 &&
    wlSortPartyShape.width <= wlSortPartyShape.inner + 1 &&
    wlSortOldShown === true && wlSortOldShape && wlSortOldShape.err === "" &&
    wlSortOldShape.rows === 4 &&
    wlSortOldShape.width <= wlSortOldShape.inner + 1 &&
    wlSortApi2 && wlSortApi2.status === 200 &&
    wlSortApi2.country === wlSortA && wlSortApi2.sort === "old" &&
    wlSortApi2.paths === "service,domestic",
    JSON.stringify([wlSortNewShape, wlSortPartyShape, wlSortOldShape,
      wlSortApi2]).slice(0, 240));
  const wlSortIds = (wlSortSeed || []).map(function (one) {
    return String((one && one.id) || "");
  });
  const wlSortClean = await page.ev("(async function(){var ids=" + JSON.stringify(wlSortIds) +
    ";for(var i=0;i<ids.length;i++){await fetch('/api/watchlist',{method:'POST'," +
    "headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:ids[i],reason:'the sort check is done'})});}" +
    "var r=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d=await r.json();return {status:r.status,count:Number((d&&d.count)||0)};})()");
  if (wlSortReady) await page.click("[data-room-act='wl-load']");
  const wlSortEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlSortEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the sort check leaves the watch list empty again with no error and no overflow",
    wlSortReady && wlSortClean && wlSortClean.status === 200 &&
    wlSortClean.count === 0 && wlSortEnd === true &&
    wlSortEndShape && wlSortEndShape.err === "" &&
    wlSortEndShape.width <= wlSortEndShape.inner + 1,
    JSON.stringify([wlSortClean, wlSortEndShape]).slice(0, 200));
  /* the cap of the signed-in account in the watch panel: the header shows the
     use of the cap as used of fifty beside the title from the server's
     answer, the count follows an add made from the form, an import becomes
     visible when the list is read again, and the owner takes the markets off;
     no error and no overflow at any step. Each viewport keeps its own markets. */
  const wlCapA = viewport.name === "phone" ? "DE" : "IT";
  const wlCapB = viewport.name === "phone" ? "FR" : "ES";
  const wlCapC = viewport.name === "phone" ? "AE" : "OM";
  const wlCapButton = await page.waitFor(
    "document.querySelector(\"[data-room-act='wl-load']\") !== null", 8000);
  if (wlCapButton) await page.click("[data-room-act='wl-load']");
  const wlCapZero = await page.waitFor("(function(){var c=document.getElementById('wlCap');" +
    "return c && String(c.textContent||'').indexOf('Watch cap')>=0 && " +
    "String(c.textContent||'').indexOf('0 of 50')>=0;})()", 8000);
  const wlCapShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;var panel=out?out.closest('section.panel'):null;" +
    "var head=panel?panel.querySelector('.head'):null;var c=head?head.querySelector('#wlCap'):null;" +
    "var h2=head?head.querySelector('h2'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "text:String(c?c.textContent:''),near:Boolean(h2&&c&&h2.nextElementSibling===c)," +
    "h2:String(h2?h2.textContent:'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlCapApiZero = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();var c=d&&d.cap?d.cap:{};" +
    "return {status:r.status,limit:Number(c.limit),used:Number(c.used),left:Number(c.left)," +
    "count:Number((d&&d.count)||0)};})()");
  ok(label + ": the watch panel shows the use of the cap beside its title as used of fifty from the server's answer",
    wlCapButton && wlCapZero === true && wlCapShape && wlCapShape.err === "" &&
    wlCapShape.near === true &&
    wlCapShape.h2.indexOf("Local market watch list") >= 0 &&
    wlCapShape.text.indexOf("Watch cap") >= 0 &&
    wlCapShape.text.indexOf("0 of 50") >= 0 &&
    wlCapShape.width <= wlCapShape.inner + 1 &&
    wlCapApiZero && wlCapApiZero.status === 200 &&
    wlCapApiZero.limit === 50 && wlCapApiZero.used === 0 &&
    wlCapApiZero.left === 50 && wlCapApiZero.count === 0,
    JSON.stringify([wlCapShape, wlCapApiZero]).slice(0, 240));
  if (wlCapButton) await page.fillAndSubmit("#wlForm",
    { wlCountryIn: wlCapA, wlPathIn: "import" });
  const wlCapOne = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===1 && c && " +
    "String(c.textContent||'').indexOf('1 of 50')>=0;})()", 8000);
  if (wlCapButton) await page.fillAndSubmit("#wlForm",
    { wlCountryIn: wlCapB, wlPathIn: "export" });
  const wlCapTwo = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===2 && c && " +
    "String(c.textContent||'').indexOf('2 of 50')>=0;})()", 8000);
  const wlCapAddShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;var c=document.getElementById('wlCap');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "text:String(c?c.textContent:'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlCapApiTwo = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();var c=d&&d.cap?d.cap:{};" +
    "return {status:r.status,limit:Number(c.limit),used:Number(c.used),left:Number(c.left)," +
    "count:Number((d&&d.count)||0)};})()");
  ok(label + ": the cap beside the title follows an add made from the form — one of fifty, then two of fifty",
    wlCapButton && wlCapOne === true && wlCapTwo === true &&
    wlCapAddShape && wlCapAddShape.err === "" && wlCapAddShape.rows === 2 &&
    wlCapAddShape.text.indexOf("2 of 50") >= 0 &&
    wlCapAddShape.width <= wlCapAddShape.inner + 1 &&
    wlCapApiTwo && wlCapApiTwo.status === 200 && wlCapApiTwo.limit === 50 &&
    wlCapApiTwo.used === 2 && wlCapApiTwo.left === 48 &&
    wlCapApiTwo.count === 2 &&
    wlCapApiTwo.used + wlCapApiTwo.left === wlCapApiTwo.limit,
    JSON.stringify([wlCapAddShape, wlCapApiTwo]).slice(0, 240));
  await page.setValue("#wlReasonIn", "the cap check takes one off");
  const wlCapRemoveButton = await page.waitFor(
    "document.querySelector(\"[data-room-act^='wl-remove|']\") !== null", 8000);
  if (wlCapRemoveButton) await page.click("[data-room-act^='wl-remove|']");
  const wlCapOneAgain = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===1 && c && " +
    "String(c.textContent||'').indexOf('1 of 50')>=0;})()", 8000);
  const wlCapImportBody = JSON.stringify({ action: "import",
    text: "country,path\n" + wlCapC + ",import\n" });
  const wlCapImport = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify(" + wlCapImportBody + ")});" +
    "var d=await r.json();return {status:r.status,ok:Boolean(d&&d.ok)," +
    "added:Number((d&&d.added)||0)};})()");
  if (wlCapButton) await page.click("[data-room-act='wl-load']");
  const wlCapAfterImport = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===2 && c && " +
    "String(c.textContent||'').indexOf('2 of 50')>=0;})()", 8000);
  const wlCapApiImport = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();var c=d&&d.cap?d.cap:{};" +
    "return {status:r.status,limit:Number(c.limit),used:Number(c.used),left:Number(c.left)," +
    "count:Number((d&&d.count)||0)};})()");
  const wlCapAfterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var c=document.getElementById('wlCap');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "text:String(c?c.textContent:'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlCapClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];for(var i=0;i<rows.length;i++){" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the cap check is done'})});}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();var c2=d2&&d2.cap?d2.cap:{};" +
    "return {status:r2.status,count:Number((d2&&d2.count)||0)," +
    "used:Number(c2.used||0),left:Number(c2.left||0)};})()");
  if (wlCapButton) await page.click("[data-room-act='wl-load']");
  const wlCapEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelector('.empty')!==null && c && " +
    "String(c.textContent||'').indexOf('0 of 50')>=0;})()", 8000);
  const wlCapEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the cap beside the title follows a removal and an import, and the owner takes the markets off back to zero of fifty",
    wlCapRemoveButton && wlCapOneAgain === true &&
    wlCapImport && wlCapImport.status === 200 && wlCapImport.ok === true &&
    wlCapImport.added === 1 && wlCapAfterImport === true &&
    wlCapApiImport && wlCapApiImport.status === 200 &&
    wlCapApiImport.used === 2 && wlCapApiImport.left === 48 &&
    wlCapApiImport.count === 2 &&
    wlCapAfterShape && wlCapAfterShape.err === "" &&
    wlCapAfterShape.text.indexOf("2 of 50") >= 0 &&
    wlCapAfterShape.width <= wlCapAfterShape.inner + 1 &&
    wlCapClean && wlCapClean.status === 200 && wlCapClean.count === 0 &&
    wlCapClean.used === 0 && wlCapClean.left === 50 &&
    wlCapEnd === true && wlCapEndShape && wlCapEndShape.err === "" &&
    wlCapEndShape.width <= wlCapEndShape.inner + 1,
    JSON.stringify([wlCapAfterShape, wlCapApiImport, wlCapClean,
      wlCapEndShape]).slice(0, 240));
  /* the search of the watch list: the search box beside the country filter
     asks the server for its q with the other filters and the order the page
     holds; the rows come back filtered on the note, the country and the path
     without case, a country and a search together narrow to the one market,
     the CSV of the same view carries the same rows, the answer carries no
     identity, and the owner takes the markets off. Each viewport searches
     its own markets. */
  const wlSearchA = viewport.name === "phone" ? "DE" : "IT";
  const wlSearchB = viewport.name === "phone" ? "FR" : "ES";
  const wlSearchReady = await page.waitFor(
    "document.getElementById('wlSearchIn') !== null", 8000);
  const wlSearchSeed = await page.ev("(async function(){var rows=[" +
    "{country:" + JSON.stringify(wlSearchA) + ",path:'import',note:'urgent dates shipment'}," +
    "{country:" + JSON.stringify(wlSearchB) + ",path:'export',note:'pistachio kernels'}];" +
    "var out=[];for(var i=0;i<rows.length;i++){" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'add',country:rows[i].country," +
    "path:rows[i].path})});var d=await r.json();var id=String((d&&d.watch&&d.watch.id)||'');" +
    "var nr=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'note',id:id,note:rows[i].note})});" +
    "var nd=await nr.json();out.push({add:r.status,note:nr.status," +
    "ok:Boolean(nd&&nd.ok),id:id});}return out;})()");
  if (wlSearchReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "DATES", wlSortIn: "path" });
  const wlSearchNoteShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==1)return false;" +
    "var b=trs[0].querySelector('td b');" +
    "return b && String(b.textContent||'')===" + JSON.stringify(wlSearchA) + ";})()", 8000);
  const wlSearchShape1 = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSearchApiNote = await page.ev("(async function(){var q=String.fromCharCode(34);" +
    "var r=await fetch('/api/watchlist?q='+encodeURIComponent('DATES')," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();var t=JSON.stringify(d);" +
    "return {status:r.status,q:String((d&&d.q)||''),count:Number((d&&d.count)||0)," +
    "country:((d&&d.watches)||[]).map(function(x){return String((x&&x.country)||'');}).join(',')," +
    "identity:t.indexOf(q+'partyId'+q)>=0||t.indexOf(q+'caseId'+q)>=0||" +
    "t.indexOf(q+'company'+q)>=0};})()");
  ok(label + ": the watch search box beside the country filter asks the server for its q and finds the market by its note without case",
    wlSearchReady && wlSearchSeed && wlSearchSeed.length === 2 &&
    wlSearchSeed.every(function (one) {
      return one && one.add === 200 && one.note === 200 && one.ok === true &&
        one.id.indexOf("WCH-") === 0;
    }) &&
    wlSearchNoteShown === true && wlSearchShape1 && wlSearchShape1.err === "" &&
    wlSearchShape1.rows === 1 &&
    wlSearchShape1.width <= wlSearchShape1.inner + 1 &&
    wlSearchApiNote && wlSearchApiNote.status === 200 &&
    wlSearchApiNote.q === "dates" && wlSearchApiNote.count === 1 &&
    wlSearchApiNote.country === wlSearchA &&
    wlSearchApiNote.identity === false,
    JSON.stringify([wlSearchShape1, wlSearchApiNote]).slice(0, 240));
  if (wlSearchReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: wlSearchA.toLowerCase(), wlSortIn: "path" });
  const wlSearchCountryShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==1)return false;" +
    "var b=trs[0].querySelector('td b');" +
    "return b && String(b.textContent||'')===" + JSON.stringify(wlSearchA) + ";})()", 8000);
  if (wlSearchReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "export", wlSortIn: "path" });
  const wlSearchPathShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==1)return false;" +
    "var b=trs[0].querySelector('td b');return b && String(b.textContent||'')===" +
    JSON.stringify(wlSearchB) + ";})()", 8000);
  const wlSearchShape2 = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSearchApiPath = await page.ev("(async function(){var r=await fetch('/api/watchlist?q=export'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,q:String((d&&d.q)||''),count:Number((d&&d.count)||0)," +
    "country:((d&&d.watches)||[]).map(function(x){return String((x&&x.country)||'');}).join(',')};})()");
  ok(label + ": the watch search finds a market by its country and by its trade path from the same form",
    wlSearchCountryShown === true && wlSearchPathShown === true &&
    wlSearchShape2 && wlSearchShape2.err === "" && wlSearchShape2.rows === 1 &&
    wlSearchShape2.width <= wlSearchShape2.inner + 1 &&
    wlSearchApiPath && wlSearchApiPath.status === 200 &&
    wlSearchApiPath.q === "export" && wlSearchApiPath.count === 1 &&
    wlSearchApiPath.country === wlSearchB,
    JSON.stringify([wlSearchShape2, wlSearchApiPath]).slice(0, 240));
  if (wlSearchReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: wlSearchA, wlSearchIn: "import", wlSortIn: "new" });
  const wlSearchCombinedShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==1)return false;" +
    "var b=trs[0].querySelector('td b');return b && String(b.textContent||'')===" +
    JSON.stringify(wlSearchA) + ";})()", 8000);
  const wlSearchCombinedShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSearchApiCombined = await page.ev("(async function(){var r=await fetch('/api/watchlist?country=" +
    encodeURIComponent(wlSearchA) + "&q=import&sort=new',{headers:{'Accept':'application/json'}});" +
    "var d=await r.json();return {status:r.status,q:String((d&&d.q)||'')," +
    "country:String((d&&d.country)||''),sort:String((d&&d.sort)||'')," +
    "count:Number((d&&d.count)||0)," +
    "paths:((d&&d.watches)||[]).map(function(x){return String((x&&x.path)||'');}).join(',')};})()");
  const wlSearchCsv = await page.ev("(async function(){var r=await fetch('/api/watchlist?format=csv&q=export'," +
    "{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "has:t.indexOf(" + JSON.stringify(wlSearchB + ",export,pistachio kernels") + ")>=0," +
    "other:t.indexOf(" + JSON.stringify(wlSearchA + ",import") + ")>=0};})()");
  const wlSearchClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];for(var i=0;i<rows.length;i++){" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the search check is done'})});}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();return {status:r2.status,count:Number((d2&&d2.count)||0)};})()");
  if (wlSearchReady) await page.click("[data-room-act='wl-load']");
  const wlSearchEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlSearchEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the watch search works with the country filter and the order, the CSV of the view carries only its market, and the owner takes both markets off",
    wlSearchCombinedShown === true && wlSearchCombinedShape &&
    wlSearchCombinedShape.err === "" && wlSearchCombinedShape.rows === 1 &&
    wlSearchCombinedShape.width <= wlSearchCombinedShape.inner + 1 &&
    wlSearchApiCombined && wlSearchApiCombined.status === 200 &&
    wlSearchApiCombined.q === "import" &&
    wlSearchApiCombined.country === wlSearchA &&
    wlSearchApiCombined.sort === "new" && wlSearchApiCombined.count === 1 &&
    wlSearchApiCombined.paths === "import" &&
    wlSearchCsv && wlSearchCsv.status === 200 && wlSearchCsv.rows === "1" &&
    wlSearchCsv.has === true && wlSearchCsv.other === false &&
    wlSearchClean && wlSearchClean.status === 200 && wlSearchClean.count === 0 &&
    wlSearchEnd === true && wlSearchEndShape && wlSearchEndShape.err === "" &&
    wlSearchEndShape.width <= wlSearchEndShape.inner + 1,
    JSON.stringify([wlSearchCombinedShape, wlSearchApiCombined,
      wlSearchCsv, wlSearchClean]).slice(0, 240));
  /* clearing every watched market of one account: the watch panel has the
     account field, the shared reason field and the button to take the
     account's markets off; two markets are put on the list, the button
     clears both at once with a reason, the panel comes back empty with the
     cap at zero of fifty, the server answers the same, there is no error and
     no overflow. Each viewport clears its own markets. */
  const wlClearA = viewport.name === "phone" ? "DE" : "IT";
  const wlClearB = viewport.name === "phone" ? "FR" : "ES";
  const wlClearReady = await page.waitFor(
    "document.getElementById('wlAccountIn') !== null && " +
    "document.querySelector(\"[data-room-act='wl-clear']\") !== null", 8000);
  const wlClearSeed = await page.ev("(async function(){var pairs=[" +
    "{country:" + JSON.stringify(wlClearA) + ",path:'import'}," +
    "{country:" + JSON.stringify(wlClearB) + ",path:'export'}];var out=[];" +
    "for(var i=0;i<pairs.length;i++){var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'add',country:pairs[i].country,path:pairs[i].path})});" +
    "var d=await r.json();out.push({status:r.status," +
    "id:String((d&&d.watch&&d.watch.id)||'')});}return out;})()");
  if (wlClearReady) await page.click("[data-room-act='wl-load']");
  const wlClearTwo = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===2 && c && " +
    "String(c.textContent||'').indexOf('2 of 50')>=0;})()", 8000);
  const wlClearPane = await page.ev("(function(){var v=document.getElementById('view');" +
    "var acc=document.getElementById('wlAccountIn');var reason=document.getElementById('wlReasonIn');" +
    "var btn=document.querySelector(\"[data-room-act='wl-clear']\");" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "account:Boolean(acc),reason:Boolean(reason),button:Boolean(btn)," +
    "label:String(btn?btn.textContent:'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlClearApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];return {status:r.status,count:Number((d&&d.count)||0)," +
    "by:String((rows[0]&&rows[0].by)||'')};})()");
  ok(label + ": the watch panel has the account field, the reason and the button to take every market of one account off",
    wlClearReady && wlClearSeed && wlClearSeed.length === 2 &&
    wlClearSeed.every(function (one) {
      return one && one.status === 200 && one.id.indexOf("WCH-") === 0;
    }) &&
    wlClearTwo === true && wlClearPane && wlClearPane.err === "" &&
    wlClearPane.account === true && wlClearPane.reason === true &&
    wlClearPane.button === true &&
    wlClearPane.label.indexOf("Take this account's markets off") >= 0 &&
    wlClearPane.width <= wlClearPane.inner + 1 &&
    wlClearApi && wlClearApi.status === 200 && wlClearApi.count === 2 &&
    wlClearApi.by.length > 0,
    JSON.stringify([wlClearPane, wlClearApi]).slice(0, 240));
  await page.setValue("#wlAccountIn", String((wlClearApi && wlClearApi.by) || ""));
  await page.setValue("#wlReasonIn", "the browser clear check");
  if (wlClearReady) await page.click("[data-room-act='wl-clear']");
  const wlClearEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelector('.empty') !== null && c && " +
    "String(c.textContent||'').indexOf('0 of 50')>=0 && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlClearEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlClearAfterApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,count:Number((d&&d.count)||0)," +
    "used:Number((d&&d.cap&&d.cap.used)||0),left:Number((d&&d.cap&&d.cap.left)||0)};})()");
  ok(label + ": the clear button takes both markets of the account off with its reason, empties the panel and frees the cap to zero of fifty",
    wlClearEnd === true && wlClearEndShape && wlClearEndShape.err === "" &&
    wlClearEndShape.width <= wlClearEndShape.inner + 1 &&
    wlClearAfterApi && wlClearAfterApi.status === 200 &&
    wlClearAfterApi.count === 0 && wlClearAfterApi.used === 0 &&
    wlClearAfterApi.left === 50,
    JSON.stringify([wlClearEndShape, wlClearAfterApi]).slice(0, 240));
  /* replacing one watched market with a fresh one: every row of the watch
     panel carries the replace button beside its other actions; the owner puts
     the fresh country and path in the form, writes the reason and presses the
     replace button of one row, and the row is swapped with the fresh market
     with its previous reading in one answer, the cap count unchanged, no
     error and no overflow. Each viewport replaces its own markets. */
  const wlRepA = viewport.name === "phone" ? "DE" : "IT";
  const wlRepB = viewport.name === "phone" ? "FR" : "ES";
  const wlRepC = viewport.name === "phone" ? "AE" : "OM";
  const wlRepReady = await page.waitFor(
    "document.querySelector(\"[data-room-act^='wl-replace|']\") !== null || " +
    "document.getElementById('wlCountryIn') !== null", 8000);
  const wlRepSeed = await page.ev("(async function(){var pairs=[" +
    "{country:" + JSON.stringify(wlRepA) + ",path:'import'}," +
    "{country:" + JSON.stringify(wlRepB) + ",path:'export'}];var out=[];" +
    "for(var i=0;i<pairs.length;i++){var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'add',country:pairs[i].country,path:pairs[i].path})});" +
    "var d=await r.json();out.push({status:r.status," +
    "id:String((d&&d.watch&&d.watch.id)||'')});}return out;})()");
  if (wlRepReady) await page.click("[data-room-act='wl-load']");
  const wlRepTwo = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var c=document.getElementById('wlCap');" +
    "return out && out.querySelectorAll('table tbody tr').length===2 && c && " +
    "String(c.textContent||'').indexOf('2 of 50')>=0;})()", 8000);
  const wlRepPane = await page.ev("(function(){var v=document.getElementById('view');" +
    "var btns=document.querySelectorAll(\"[data-room-act^='wl-replace|']\");" +
    "var labels=[].map.call(btns,function(b){return String(b.textContent||'');});" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "buttons:btns.length,labels:labels.join('|')," +
    "country:Boolean(document.getElementById('wlCountryIn'))," +
    "path:Boolean(document.getElementById('wlPathIn'))," +
    "reason:Boolean(document.getElementById('wlReasonIn'))," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": every row of the watch panel carries the replace button beside its actions",
    wlRepReady && wlRepSeed && wlRepSeed.length === 2 &&
    wlRepSeed.every(function (one) {
      return one && one.status === 200 && one.id.indexOf("WCH-") === 0;
    }) &&
    wlRepTwo === true && wlRepPane && wlRepPane.err === "" &&
    wlRepPane.buttons === 2 &&
    wlRepPane.labels.indexOf("Replace") >= 0 &&
    wlRepPane.country === true && wlRepPane.path === true &&
    wlRepPane.reason === true &&
    wlRepPane.width <= wlRepPane.inner + 1,
    JSON.stringify(wlRepPane).slice(0, 240));
  await page.setValue("#wlCountryIn", wlRepC);
  await page.setValue("#wlPathIn", "service");
  await page.setValue("#wlReasonIn", "the browser replace check");
  const wlRepClick = await page.ev("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');" +
    "for(var i=0;i<trs.length;i++){var b=trs[i].querySelector('td b');" +
    "if(b && String(b.textContent||'')===" + JSON.stringify(wlRepA) + "){" +
    "var btn=trs[i].querySelector(\"[data-room-act^='wl-replace|']\");" +
    "if(!btn)return false;btn.click();return true;}}return false;})()");
  const wlRepDone = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==2)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';});" +
    "return cs.indexOf(" + JSON.stringify(wlRepC) + ")>=0 && " +
    "cs.indexOf(" + JSON.stringify(wlRepB) + ")>=0 && " +
    "cs.indexOf(" + JSON.stringify(wlRepA) + ")<0 && " +
    "(out.textContent||'').toLowerCase().indexOf('service')>=0;})()", 8000);
  const wlRepShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;var c=document.getElementById('wlCap');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "cap:String(c?c.textContent:'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlRepApi = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];return {status:r.status,count:Number((d&&d.count)||0)," +
    "pairs:rows.map(function(x){return String((x&&x.country)||'')+'/'+String((x&&x.path)||'');}).join(',')," +
    "used:Number((d&&d.cap&&d.cap.used)||0),left:Number((d&&d.cap&&d.cap.left)||0)};})()");
  const wlRepClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];for(var i=0;i<rows.length;i++){" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the replace check is done'})});}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();return {status:r2.status,count:Number((d2&&d2.count)||0)};})()");
  if (wlRepReady) await page.click("[data-room-act='wl-load']");
  const wlRepEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlRepEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the replace button swaps the row with the fresh market in one answer, keeps the cap count and the owner takes the markets off",
    wlRepClick === true && wlRepDone === true && wlRepShape &&
    wlRepShape.err === "" && wlRepShape.rows === 2 &&
    wlRepShape.cap.indexOf("2 of 50") >= 0 &&
    wlRepShape.width <= wlRepShape.inner + 1 &&
    wlRepApi && wlRepApi.status === 200 && wlRepApi.count === 2 &&
    wlRepApi.used === 2 && wlRepApi.left === 48 &&
    wlRepApi.pairs.indexOf(wlRepC + "/service") >= 0 &&
    wlRepApi.pairs.indexOf(wlRepB + "/export") >= 0 &&
    wlRepApi.pairs.indexOf(wlRepA + "/") === -1 &&
    wlRepClean && wlRepClean.status === 200 && wlRepClean.count === 0 &&
    wlRepEnd === true && wlRepEndShape && wlRepEndShape.err === "" &&
    wlRepEndShape.width <= wlRepEndShape.inner + 1,
    JSON.stringify([wlRepShape, wlRepApi, wlRepClean]).slice(0, 240));
  /* the account filter of the watch list: the account box beside the search
     asks the server for its account with the other filters and the order the
     page holds; only the markets whose by is that account come back, an
     account with no market is an empty list with the page's own empty text,
     clearing the account returns every market, the account works with the
     search and the CSV of the same view is built from the same rows, the
     answer carries account, there is no error and no overflow, and the owner
     takes the markets off. Each viewport filters its own markets. */
  const wlAcctA = viewport.name === "phone" ? "DE" : "IT";
  const wlAcctB = viewport.name === "phone" ? "FR" : "ES";
  const wlAcctReady = await page.waitFor(
    "document.getElementById('wlAccountFilterIn') !== null", 8000);
  const wlAcctSeed = await page.ev("(async function(){var pairs=[" +
    "{country:" + JSON.stringify(wlAcctA) + ",path:'import'}," +
    "{country:" + JSON.stringify(wlAcctB) + ",path:'export'}];var out=[];" +
    "for(var i=0;i<pairs.length;i++){var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'add',country:pairs[i].country,path:pairs[i].path})});" +
    "var d=await r.json();out.push({status:r.status," +
    "id:String((d&&d.watch&&d.watch.id)||'')});}return out;})()");
  if (wlAcctReady) await page.click("[data-room-act='wl-load']");
  const wlAcctTwo = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelectorAll('table tbody tr').length===2;})()", 8000);
  const wlAcctByRead = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];return {status:r.status,count:Number((d&&d.count)||0)," +
    "by:String((rows[0]&&rows[0].by)||'')};})()");
  const wlAcctBy = String((wlAcctByRead && wlAcctByRead.by) || "");
  if (wlAcctReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "", wlAccountFilterIn: wlAcctBy,
      wlSortIn: "country" });
  const wlAcctShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==2)return false;" +
    "var cs=[].map.call(trs,function(tr){var b=tr.querySelector('td b');" +
    "return b?String(b.textContent||''):'';});" +
    "return cs.indexOf(" + JSON.stringify(wlAcctA) + ")>=0 && " +
    "cs.indexOf(" + JSON.stringify(wlAcctB) + ")>=0;})()", 8000);
  const wlAcctShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlAcctApi = await page.ev("(async function(){var r=await fetch('/api/watchlist?account='+" +
    "encodeURIComponent(" + JSON.stringify(wlAcctBy) + "),{headers:{'Accept':'application/json'}});" +
    "var d=await r.json();return {status:r.status,account:String((d&&d.account)||'')," +
    "count:Number((d&&d.count)||0)};})()");
  if (wlAcctReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "", wlAccountFilterIn: "USR-NOBODY",
      wlSortIn: "country" });
  const wlAcctNone = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlAcctNoneShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlAcctNoneApi = await page.ev("(async function(){var r=await fetch('/api/watchlist?account=USR-NOBODY'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,account:String((d&&d.account)||''),count:Number((d&&d.count)||0)};})()");
  if (wlAcctReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "", wlAccountFilterIn: "", wlSortIn: "country" });
  const wlAcctCleared = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelectorAll('table tbody tr').length===2;})()", 8000);
  ok(label + ": the account filter beside the search asks the server for that account's markets, an unknown account is an empty list and clearing returns every market",
    wlAcctReady && wlAcctSeed && wlAcctSeed.length === 2 &&
    wlAcctSeed.every(function (one) {
      return one && one.status === 200 && one.id.indexOf("WCH-") === 0;
    }) &&
    wlAcctTwo === true && wlAcctByRead && wlAcctByRead.status === 200 &&
    wlAcctByRead.count === 2 && wlAcctBy.length > 0 &&
    wlAcctShown === true && wlAcctShape && wlAcctShape.err === "" &&
    wlAcctShape.rows === 2 &&
    wlAcctShape.width <= wlAcctShape.inner + 1 &&
    wlAcctApi && wlAcctApi.status === 200 &&
    wlAcctApi.account === wlAcctBy && wlAcctApi.count === 2 &&
    wlAcctNone === true && wlAcctNoneShape && wlAcctNoneShape.err === "" &&
    wlAcctNoneShape.width <= wlAcctNoneShape.inner + 1 &&
    wlAcctNoneApi && wlAcctNoneApi.status === 200 &&
    wlAcctNoneApi.account === "USR-NOBODY" && wlAcctNoneApi.count === 0 &&
    wlAcctCleared === true,
    JSON.stringify([wlAcctShape, wlAcctApi, wlAcctNoneApi]).slice(0, 240));
  if (wlAcctReady) await page.fillAndSubmit("#wlFilterForm",
    { wlFilterCountryIn: "", wlSearchIn: "export", wlAccountFilterIn: wlAcctBy,
      wlSortIn: "path" });
  const wlAcctCombined = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var trs=out.querySelectorAll('table tbody tr');if(trs.length!==1)return false;" +
    "var b=trs[0].querySelector('td b');return b && String(b.textContent||'')===" +
    JSON.stringify(wlAcctB) + ";})()", 8000);
  const wlAcctCombinedShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlOut'):null;" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlAcctCombinedApi = await page.ev("(async function(){var r=await fetch('/api/watchlist?account='+" +
    "encodeURIComponent(" + JSON.stringify(wlAcctBy) + ")+'&q=export'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "return {status:r.status,account:String((d&&d.account)||'')," +
    "q:String((d&&d.q)||''),count:Number((d&&d.count)||0)," +
    "countries:((d&&d.watches)||[]).map(function(x){return String((x&&x.country)||'');}).join(',')};})()");
  const wlAcctCsv = await page.ev("(async function(){var r=await fetch('/api/watchlist?format=csv&account='+" +
    "encodeURIComponent(" + JSON.stringify(wlAcctBy) + ")+'&q=export'," +
    "{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "has:t.indexOf(" + JSON.stringify(wlAcctB + ",export") + ")>=0," +
    "other:t.indexOf(" + JSON.stringify(wlAcctA + ",import") + ")>=0};})()");
  const wlAcctClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];for(var i=0;i<rows.length;i++){" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the account filter check is done'})});}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();return {status:r2.status,count:Number((d2&&d2.count)||0)};})()");
  if (wlAcctReady) await page.click("[data-room-act='wl-load']");
  const wlAcctEnd = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "return out && out.querySelector('.empty') !== null && " +
    "out.textContent.indexOf('No market is on the watch list yet.') >= 0;})()", 8000);
  const wlAcctEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the account filter works with the search and the order, the CSV of the view carries only its rows, and the owner takes the markets off",
    wlAcctCombined === true && wlAcctCombinedShape &&
    wlAcctCombinedShape.err === "" && wlAcctCombinedShape.rows === 1 &&
    wlAcctCombinedShape.width <= wlAcctCombinedShape.inner + 1 &&
    wlAcctCombinedApi && wlAcctCombinedApi.status === 200 &&
    wlAcctCombinedApi.account === wlAcctBy &&
    wlAcctCombinedApi.q === "export" && wlAcctCombinedApi.count === 1 &&
    wlAcctCombinedApi.countries === wlAcctB &&
    wlAcctCsv && wlAcctCsv.status === 200 && wlAcctCsv.rows === "1" &&
    wlAcctCsv.has === true && wlAcctCsv.other === false &&
    wlAcctClean && wlAcctClean.status === 200 && wlAcctClean.count === 0 &&
    wlAcctEnd === true && wlAcctEndShape && wlAcctEndShape.err === "" &&
    wlAcctEndShape.width <= wlAcctEndShape.inner + 1,
    JSON.stringify([wlAcctCombinedShape, wlAcctCombinedApi,
      wlAcctCsv, wlAcctClean]).slice(0, 240));
  /* the trade path filter of the watch list: two markets of this viewport's
     country are added, the path select beside the country filter shows the
     four paths and all paths, reading with import shows only the import
     market, reading with export shows only the export market, and the CSV
     button sends the same path with format=csv and the file carries only that
     row; the markets are taken off and the fields cleared. Each viewport
     uses its own country. */
  const wlPfCountry = viewport.name === "phone" ? "EE" : "FI";
  const wlPfNote = "path filter note " + viewport.name;
  const wlPfOtherNote = "path filter other " + viewport.name;
  const wlPfReady = await page.waitFor(
    "document.getElementById('wlFilterForm') !== null && " +
    "document.getElementById('wlFilterCountryIn') !== null && " +
    "document.getElementById('wlFilterPathIn') !== null && " +
    "document.getElementById('wlSearchIn') !== null && " +
    "document.getElementById('wlAccountFilterIn') !== null && " +
    "document.getElementById('wlSortIn') !== null", 8000);
  const wlPfSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlPfCountry) + ";var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var idA=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var b=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'export'})});" +
    "var bd=await b.json();var idB=String((bd&&bd.watch&&bd.watch.id)||'');" +
    "var na=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:idA,note:" + JSON.stringify(wlPfNote) + "})});" +
    "var nb=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:idB,note:" + JSON.stringify(wlPfOtherNote) + "})});" +
    "return {addA:a.status,addB:b.status,ok:Boolean(ad&&ad.ok&&bd&&bd.ok)," +
    "noteA:na.status,noteB:nb.status,idA:idA,idB:idB};})()");
  const wlPfIdA = String((wlPfSetup && wlPfSetup.idA) || "");
  const wlPfIdB = String((wlPfSetup && wlPfSetup.idB) || "");
  const wlPfShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wlFilterForm');" +
    "var c=document.getElementById('wlFilterCountryIn');" +
    "var p=document.getElementById('wlFilterPathIn');" +
    "var opts=p?Array.prototype.map.call(p.options,function(o){return String(o.value||'');}):[];" +
    "return {select:Boolean(p&&form&&form.contains(p))," +
    "afterCountry:Boolean(c&&p&&(c.compareDocumentPosition(p)&4)!==0)," +
    "options:opts.length,values:opts.join(',')," +
    "label:Boolean(p&&p.parentNode&&String(p.parentNode.textContent||'').indexOf('Trade path filter')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlPfReady) {
    await page.fillAndSubmit("#wlFilterForm", {
      wlFilterCountryIn: wlPfCountry, wlFilterPathIn: "import",
      wlSearchIn: "", wlAccountFilterIn: "", wlSortIn: "country" });
  }
  const wlPfImportShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var rows=out.querySelectorAll('table tbody tr');" +
    "if(rows.length!==1)return false;var tds=rows[0].querySelectorAll('td');" +
    "return tds[0]&&String(tds[0].textContent||'')===" + JSON.stringify(wlPfCountry) +
    "&&tds[1]&&String(tds[1].textContent||'').indexOf('Import')>=0;})()", 8000);
  const wlPfImportShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlPfReady) {
    await page.fillAndSubmit("#wlFilterForm", {
      wlFilterCountryIn: wlPfCountry, wlFilterPathIn: "export",
      wlSearchIn: "", wlAccountFilterIn: "", wlSortIn: "country" });
  }
  const wlPfExportShown = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "if(!out)return false;var rows=out.querySelectorAll('table tbody tr');" +
    "if(rows.length!==1)return false;var tds=rows[0].querySelectorAll('td');" +
    "return tds[0]&&String(tds[0].textContent||'')===" + JSON.stringify(wlPfCountry) +
    "&&tds[1]&&String(tds[1].textContent||'').indexOf('Export')>=0;})()", 8000);
  if (wlPfReady) {
    await page.setValue("#wlFilterCountryIn", wlPfCountry);
    await page.setValue("#wlFilterPathIn", "export");
    await page.setValue("#wlSearchIn", "");
    await page.setValue("#wlAccountFilterIn", "");
    await page.setValue("#wlSortIn", "country");
  }
  const wlPfCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wlcsv]\");if(!b)return false;" +
    "window.__wpOrigFetch=window.fetch;" +
    "window.__wpOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wpReqs=[];window.__wpDownloads=[];" +
    "window.fetch=function(u,o){return window.__wpOrigFetch(u,o).then(function(r){" +
    "window.__wpReqs.push({url:String(u),status:r.status});return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wpDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlPfCsvWait = await page.waitFor("window.__wpReqs && window.__wpReqs.length >= 1 && " +
    "window.__wpDownloads && window.__wpDownloads.length >= 1", 8000);
  const wlPfCsvButton = await page.ev("(function(){" +
    "var req=(window.__wpReqs||[])[0]||{};" +
    "var out={url:String(req.url||''),status:Number(req.status||0)," +
    "download:String((window.__wpDownloads||[])[0]||'')};" +
    "if(window.__wpOrigFetch)window.fetch=window.__wpOrigFetch;" +
    "if(window.__wpOrigClick)HTMLAnchorElement.prototype.click=window.__wpOrigClick;" +
    "return out;})()");
  const wlPfCsvFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlPfCsvButton && wlPfCsvButton.url) + ";if(!u)return {status:0};" +
    "var r=await fetch(u,{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "head:t.indexOf('country,path,note')===0," +
    "row:t.indexOf(" + JSON.stringify(wlPfCountry + ",export," + wlPfOtherNote) + ")>=0," +
    "imported:t.indexOf(" + JSON.stringify(wlPfCountry + ",import") + ")>=0};})()");
  if (wlPfReady) {
    await page.setValue("#wlFilterCountryIn", "");
    await page.setValue("#wlFilterPathIn", "");
    await page.setValue("#wlSearchIn", "");
    await page.setValue("#wlAccountFilterIn", "");
    await page.setValue("#wlSortIn", "country");
  }
  const wlPfClean = await page.ev("(async function(){var ids=" +
    JSON.stringify([wlPfIdA, wlPfIdB]) + ";var out={status:200,removed:0};" +
    "for(var i=0;i<ids.length;i++){if(!ids[i])continue;" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:ids[i]," +
    "reason:'the path filter check is done'})});out.status=r.status;" +
    "var d=await r.json();if(d&&d.ok)out.removed++;}return out;})()");
  ok(label + ": the watch list path select beside the country filter shows all paths and the four paths, reading with import keeps only the import market and with export only the export market, and the CSV button sends the same path with format=csv and gets only that row",
    wlPfReady === true && wlPfSetup && wlPfSetup.addA === 200 &&
    wlPfSetup.addB === 200 && wlPfSetup.ok === true &&
    wlPfSetup.noteA === 200 && wlPfSetup.noteB === 200 &&
    wlPfIdA.length > 0 && wlPfIdB.length > 0 && wlPfShape &&
    wlPfShape.select === true && wlPfShape.afterCountry === true &&
    wlPfShape.options === 5 &&
    wlPfShape.values === ",domestic,export,import,service" &&
    wlPfShape.label === true && wlPfShape.err === "" &&
    wlPfShape.width <= wlPfShape.inner + 1 &&
    wlPfImportShown === true && wlPfImportShape &&
    wlPfImportShape.err === "" &&
    wlPfImportShape.width <= wlPfImportShape.inner + 1 &&
    wlPfExportShown === true && wlPfCsvClick === true &&
    wlPfCsvWait === true && wlPfCsvButton &&
    wlPfCsvButton.url.indexOf("/api/watchlist?") === 0 &&
    wlPfCsvButton.url.indexOf("country=" + encodeURIComponent(wlPfCountry)) >= 0 &&
    wlPfCsvButton.url.indexOf("path=export") >= 0 &&
    wlPfCsvButton.url.indexOf("format=csv") >= 0 &&
    wlPfCsvButton.status === 200 &&
    wlPfCsvButton.download === "irx-watch-list.csv" &&
    wlPfCsvFile && wlPfCsvFile.status === 200 &&
    wlPfCsvFile.rows === "1" && wlPfCsvFile.head === true &&
    wlPfCsvFile.row === true && wlPfCsvFile.imported === false &&
    wlPfClean && wlPfClean.removed === 2,
    JSON.stringify([wlPfShape, wlPfCsvButton, wlPfCsvFile,
      wlPfClean]).slice(0, 240));
  /* the watch list CSV button beside the filter form: two markets with notes
     are added for this viewport, the country, search, account and sort fields
     are set to narrow to one of them, and the button asks
     /api/watchlist?format=csv with the same filters and downloads
     irx-watch-list.csv; the file carries the header and only the matching row
     with its note; an invalid country shows the server's line in the toast
     and downloads nothing; the markets are taken off and the fields cleared. */
  const wlCsvCountry = viewport.name === "phone" ? "LT" : "LV";
  const wlCsvNote = "csv list note " + viewport.name;
  const wlCsvOtherNote = "csv other note " + viewport.name;
  const wlCsvReady = await page.waitFor(
    "document.getElementById('wlFilterForm') !== null && " +
    "document.getElementById('wlFilterCountryIn') !== null && " +
    "document.getElementById('wlSearchIn') !== null && " +
    "document.getElementById('wlAccountFilterIn') !== null && " +
    "document.getElementById('wlSortIn') !== null && " +
    "document.querySelector(\"[data-wlcsv]\") !== null", 8000);
  const wlCsvSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlCsvCountry) + ";var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var idA=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var b=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'export'})});" +
    "var bd=await b.json();var idB=String((bd&&bd.watch&&bd.watch.id)||'');" +
    "var na=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:idA,note:" + JSON.stringify(wlCsvNote) + "})});" +
    "var nb=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:idB,note:" + JSON.stringify(wlCsvOtherNote) + "})});" +
    "return {addA:a.status,addB:b.status,ok:Boolean(ad&&ad.ok&&bd&&bd.ok)," +
    "noteA:na.status,noteB:nb.status,idA:idA,idB:idB,by:by};})()");
  const wlCsvBy = String((wlCsvSetup && wlCsvSetup.by) || "");
  const wlCsvIdA = String((wlCsvSetup && wlCsvSetup.idA) || "");
  const wlCsvIdB = String((wlCsvSetup && wlCsvSetup.idB) || "");
  const wlCsvShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wlFilterForm');" +
    "var b=document.querySelector(\"[data-wlcsv]\");" +
    "return {button:Boolean(b),inForm:Boolean(form&&b&&form.contains(b))," +
    "label:b?String(b.textContent||''):''," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlCsvReady) {
    await page.setValue("#wlFilterCountryIn", wlCsvCountry);
    await page.setValue("#wlSearchIn", "csv list note");
    await page.setValue("#wlAccountFilterIn", wlCsvBy);
    await page.setValue("#wlSortIn", "path");
  }
  const wlCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wlcsv]\");if(!b)return false;" +
    "window.__wlCsvOrigFetch=window.fetch;" +
    "window.__wlCsvOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wlCsvReqs=[];window.__wlCsvDownloads=[];" +
    "window.fetch=function(u,o){return window.__wlCsvOrigFetch(u,o).then(function(r){" +
    "window.__wlCsvReqs.push({url:String(u),status:r.status});return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wlCsvDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlCsvWait = await page.waitFor("window.__wlCsvReqs && window.__wlCsvReqs.length >= 1 && " +
    "window.__wlCsvDownloads && window.__wlCsvDownloads.length >= 1", 8000);
  const wlCsvButton = await page.ev("(function(){" +
    "var req=(window.__wlCsvReqs||[])[0]||{};" +
    "var out={url:String(req.url||''),status:Number(req.status||0)," +
    "download:String((window.__wlCsvDownloads||[])[0]||'')};" +
    "if(window.__wlCsvOrigFetch)window.fetch=window.__wlCsvOrigFetch;" +
    "if(window.__wlCsvOrigClick)HTMLAnchorElement.prototype.click=window.__wlCsvOrigClick;" +
    "return out;})()");
  const wlCsvFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlCsvButton && wlCsvButton.url) + ";if(!u)return {status:0};" +
    "var r=await fetch(u,{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "disp:String(r.headers.get('content-disposition')||'')," +
    "head:t.indexOf('country,path,note')===0," +
    "row:t.indexOf(" + JSON.stringify(wlCsvCountry + ",import," + wlCsvNote) + ")>=0," +
    "other:t.indexOf(" + JSON.stringify(wlCsvCountry + ",export") + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0};})()");
  const wlCsvErrBase = page.errors.length;
  if (wlCsvReady) await page.setValue("#wlFilterCountryIn", "ZZZ");
  const wlCsvErrClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wlcsv]\");if(!b)return false;" +
    "window.__wlCsvErrOrigFetch=window.fetch;" +
    "window.__wlCsvErrOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wlCsvErrReqs=[];window.__wlCsvErrDownloads=[];" +
    "window.fetch=function(u,o){return window.__wlCsvErrOrigFetch(u,o).then(function(r){" +
    "window.__wlCsvErrReqs.push({url:String(u),status:r.status});return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wlCsvErrDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlCsvErrShown = await page.waitFor("window.__wlCsvErrReqs && " +
    "window.__wlCsvErrReqs.length >= 1 && window.__wlCsvErrReqs[0].status === 400 && " +
    "document.getElementById('toast') && " +
    "document.getElementById('toast').classList.contains('open') && " +
    "String(document.getElementById('toastText').textContent||'').indexOf('two letters')>=0", 8000);
  const wlCsvErr = await page.ev("(function(){var req=(window.__wlCsvErrReqs||[])[0]||{};" +
    "var out={url:String(req.url||''),status:Number(req.status||0)," +
    "downloads:(window.__wlCsvErrDownloads||[]).length," +
    "toast:String((document.getElementById('toastText')||{}).textContent||'')};" +
    "if(window.__wlCsvErrOrigFetch)window.fetch=window.__wlCsvErrOrigFetch;" +
    "if(window.__wlCsvErrOrigClick)HTMLAnchorElement.prototype.click=window.__wlCsvErrOrigClick;" +
    "return out;})()");
  page.errors.length = wlCsvErrBase;
  if (wlCsvReady) {
    await page.setValue("#wlFilterCountryIn", "");
    await page.setValue("#wlSearchIn", "");
    await page.setValue("#wlAccountFilterIn", "");
    await page.setValue("#wlSortIn", "country");
  }
  const wlCsvClean = await page.ev("(async function(){var ids=" +
    JSON.stringify([wlCsvIdA, wlCsvIdB]) + ";var out={status:200,removed:0};" +
    "for(var i=0;i<ids.length;i++){if(!ids[i])continue;" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:ids[i]," +
    "reason:'the watch list CSV check is done'})});out.status=r.status;" +
    "var d=await r.json();if(d&&d.ok)out.removed++;}return out;})()");
  ok(label + ": the watch list filter form's CSV button asks /api/watchlist?format=csv with the country, search, account and sort, downloads irx-watch-list.csv with only the matching row and its note, shows the server's error for a bad country without downloading, and the markets are taken off",
    wlCsvReady === true && wlCsvSetup && wlCsvSetup.addA === 200 &&
    wlCsvSetup.addB === 200 && wlCsvSetup.ok === true &&
    wlCsvSetup.noteA === 200 && wlCsvSetup.noteB === 200 &&
    wlCsvBy.length > 0 && wlCsvIdA.length > 0 && wlCsvIdB.length > 0 &&
    wlCsvShape && wlCsvShape.button === true && wlCsvShape.inForm === true &&
    wlCsvShape.label.indexOf("Download the watch list CSV") >= 0 &&
    wlCsvShape.err === "" && wlCsvShape.width <= wlCsvShape.inner + 1 &&
    wlCsvClick === true && wlCsvWait === true && wlCsvButton &&
    wlCsvButton.url.indexOf("/api/watchlist?") === 0 &&
    wlCsvButton.url.indexOf("country=" + encodeURIComponent(wlCsvCountry)) >= 0 &&
    wlCsvButton.url.indexOf("q=" + encodeURIComponent("csv list note")) >= 0 &&
    wlCsvButton.url.indexOf("account=" + encodeURIComponent(wlCsvBy)) >= 0 &&
    wlCsvButton.url.indexOf("sort=path") >= 0 &&
    wlCsvButton.url.indexOf("format=csv") >= 0 &&
    wlCsvButton.status === 200 &&
    wlCsvButton.download === "irx-watch-list.csv" &&
    wlCsvFile && wlCsvFile.status === 200 &&
    wlCsvFile.type.indexOf("text/csv") === 0 &&
    wlCsvFile.disp.indexOf("attachment") === 0 &&
    wlCsvFile.disp.indexOf("irx-watch-list.csv") >= 0 &&
    wlCsvFile.rows === "1" && wlCsvFile.head === true &&
    wlCsvFile.row === true && wlCsvFile.other === false &&
    wlCsvFile.hasAt === false && wlCsvFile.hasReq === false &&
    wlCsvErrClick === true && wlCsvErrShown === true && wlCsvErr &&
    wlCsvErr.status === 400 && wlCsvErr.downloads === 0 &&
    wlCsvErr.url.indexOf("country=ZZZ") >= 0 &&
    wlCsvErr.url.indexOf("format=csv") >= 0 &&
    wlCsvErr.toast.indexOf("two letters") >= 0 &&
    wlCsvClean && wlCsvClean.removed === 2,
    JSON.stringify([wlCsvShape, wlCsvButton, wlCsvFile, wlCsvErr,
      wlCsvClean]).slice(0, 240));
  /* the weekly digests of the watch list: the watch panel has the read
     button for the queued weekly digests; a watched market with a new case
     is digested (POST keeps its behaviour), the GET returns the queued
     WATCHWEEK rows with the week, account, markets and reasons and the queued
     time with no contact or case id, and pressing the button reads them from
     the server and shows the list with no error and no overflow; the owner
     takes the market off. Each viewport uses its own market and week. */
  const wlDigestCountry = viewport.name === "phone" ? "NL" : "SE";
  const wlDigestDay = viewport.name === "phone"
    ? new Date().toISOString().slice(0, 10)
    : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const wlDigestReady = await page.waitFor(
    "document.querySelector(\"[data-room-act='wd-load']\") !== null && " +
    "document.getElementById('wlDigestOut') !== null", 8000);
  const wlDigestSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlDigestCountry) + ";var day=" + JSON.stringify(wlDigestDay) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var q=await fetch('/api/requests',{method:'POST',headers:h," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:1,path:'import',destCountry:c})});" +
    "var qd=await q.json();var caseId=String((qd&&qd.id)||'');" +
    "var d=await fetch('/api/watch-digest',{method:'POST',headers:h," +
    "body:JSON.stringify({day:day})});var dd=await d.json();" +
    "var g=await fetch('/api/watch-digest?day='+encodeURIComponent(day)," +
    "{headers:{'Accept':'application/json'}});var gd=await g.json();" +
    "var text=JSON.stringify(gd);var rows=(gd&&gd.queuedDigests)||[];" +
    "var one=rows.filter(function(x){return x&&x.accountId===by&&" +
    "Array.isArray(x.markets)&&x.markets.some(function(m){return m&&m.country===c&&" +
    "m.path==='import';});})[0]||null;" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),by:by,caseStatus:q.status," +
    "caseId:caseId,post:d.status,postOk:Boolean(dd&&dd.ok)," +
    "postQueued:Number((dd&&dd.queued)||0),get:g.status,getOk:Boolean(gd&&gd.ok)," +
    "rows:rows.length,one:one,hasAt:text.indexOf('@')>=0," +
    "hasReq:text.indexOf('REQ-')>=0," +
    "hasCase:caseId.length>0&&text.indexOf(caseId)>=0};})()");
  const wlDigestWeek = String((wlDigestSetup && wlDigestSetup.one &&
    wlDigestSetup.one.week) || "");
  const wlDigestAccount = String((wlDigestSetup && wlDigestSetup.by) || "");
  const wlDigestQueuedText = wlDigestSetup && wlDigestSetup.one
    ? new Date(Number(wlDigestSetup.one.queuedAt)).toISOString()
      .slice(0, 16).replace("T", " ")
    : "";
  if (wlDigestReady) await page.click("[data-room-act='wd-load']");
  const wlDigestShown = await page.waitFor("(function(){var out=document.getElementById('wlDigestOut');" +
    "if(!out)return false;var t=out.textContent||'';" +
    "return out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlDigestWeek) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlDigestCountry) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlDigestAccount) + ")>=0 && " +
    "t.indexOf('new case')>=0;})()", 8000);
  const wlDigestShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlDigestOut'):null;" +
    "var btn=document.querySelector(\"[data-room-act='wd-load']\");" +
    "var t=out?String(out.textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "button:Boolean(btn),label:String(btn?btn.textContent:'')," +
    "week:t.indexOf(" + JSON.stringify(wlDigestWeek) + ")>=0," +
    "account:t.indexOf(" + JSON.stringify(wlDigestAccount) + ")>=0," +
    "market:t.indexOf(" + JSON.stringify(wlDigestCountry) + ")>=0," +
    "reason:t.indexOf('new case')>=0," +
    "queued:t.indexOf(" + JSON.stringify(wlDigestQueuedText) + ")>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDigestCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wdcsv]\");if(!b)return false;" +
    "window.__wdOrigFetch=window.fetch;" +
    "window.__wdOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wdReqs=[];window.__wdDownloads=[];" +
    "window.fetch=function(u,o){return window.__wdOrigFetch(u,o).then(function(r){" +
    "window.__wdReqs.push({url:String(u),status:r.status});return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wdDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlDigestCsvWait = await page.waitFor("window.__wdReqs && window.__wdReqs.length >= 1 && " +
    "window.__wdDownloads && window.__wdDownloads.length >= 1", 8000);
  const wlDigestCsvButton = await page.ev("(function(){" +
    "var req=(window.__wdReqs||[])[0]||{};" +
    "var out={url:String(req.url||''),status:Number(req.status||0)," +
    "download:String((window.__wdDownloads||[])[0]||'')};" +
    "if(window.__wdOrigFetch)window.fetch=window.__wdOrigFetch;" +
    "if(window.__wdOrigClick)HTMLAnchorElement.prototype.click=window.__wdOrigClick;" +
    "return out;})()");
  const wlDigestCsvFile = await page.ev("(async function(){var r=await fetch('/api/watch-digest?format=csv&day='+" +
    "encodeURIComponent(" + JSON.stringify(wlDigestDay) + ")," +
    "{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "disp:String(r.headers.get('content-disposition')||'')," +
    "head:t.indexOf('week,account,country,path,reasons,queuedAt')===0," +
    "week:t.indexOf(" + JSON.stringify(wlDigestWeek) + ")>=0," +
    "account:t.indexOf(" + JSON.stringify(wlDigestAccount) + ")>=0," +
    "country:t.indexOf(" + JSON.stringify(wlDigestCountry + ",import,") + ")>=0," +
    "reason:t.indexOf('new case')>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(String((wlDigestSetup && wlDigestSetup.caseId) || "")) + ".length>0&&t.indexOf(" +
    JSON.stringify(String((wlDigestSetup && wlDigestSetup.caseId) || "")) + ")>=0};})()");
  const wlDigestClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];var out={status:r.status,count:Number((d&&d.count)||0)};" +
    "for(var i=0;i<rows.length;i++){if(rows[i]&&rows[i].country===" +
    JSON.stringify(wlDigestCountry) + "){var x=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the digest check is done'})});out.status=x.status;}}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();out.count=Number((d2&&d2.count)||0);return out;})()");
  ok(label + ": the watch panel's weekly digests are read from the server by the read button with week, account, markets, reasons and queued time, the queued GET rows carry no contact or case id, and the market is taken off",
    wlDigestReady && wlDigestSetup && wlDigestSetup.add === 200 &&
    wlDigestSetup.addOk === true && wlDigestSetup.by.length > 0 &&
    wlDigestSetup.caseStatus === 200 && wlDigestSetup.caseId.length > 0 &&
    wlDigestSetup.post === 200 && wlDigestSetup.postOk === true &&
    wlDigestSetup.postQueued >= 1 && wlDigestSetup.get === 200 &&
    wlDigestSetup.getOk === true && wlDigestSetup.rows >= 1 &&
    wlDigestSetup.one && wlDigestSetup.one.week === wlDigestWeek &&
    wlDigestWeek.length > 0 &&
    wlDigestSetup.one.accountId === wlDigestAccount &&
    wlDigestSetup.one.queuedAt > 0 &&
    wlDigestSetup.one.markets.some(function (one) {
      return one && one.country === wlDigestCountry && one.path === "import" &&
        Array.isArray(one.reasons) && one.reasons.some(function (why) {
          return why.indexOf("new case") >= 0;
        });
    }) &&
    wlDigestSetup.hasAt === false && wlDigestSetup.hasReq === false &&
    wlDigestSetup.hasCase === false &&
    wlDigestShown === true && wlDigestShape && wlDigestShape.err === "" &&
    wlDigestShape.rows >= 1 && wlDigestShape.button === true &&
    wlDigestShape.label.indexOf("Read weekly digests") >= 0 &&
    wlDigestShape.week === true && wlDigestShape.account === true &&
    wlDigestShape.market === true && wlDigestShape.reason === true &&
    wlDigestShape.queued === true &&
    wlDigestShape.width <= wlDigestShape.inner + 1 &&
    wlDigestClean && wlDigestClean.status === 200 && wlDigestClean.count === 0,
    JSON.stringify([wlDigestSetup, wlDigestShape, wlDigestClean]).slice(0, 240));
  ok(label + ": the watch panel's weekly digest CSV button asks the server for format=csv and downloads the file, and the file carries the queued WATCHWEEK rows with the header and no contact or case id",
    wlDigestReady && wlDigestCsvClick === true && wlDigestCsvWait === true &&
    wlDigestCsvButton && wlDigestCsvButton.url === "/api/watch-digest?format=csv" &&
    wlDigestCsvButton.status === 200 &&
    wlDigestCsvButton.download === "irx-watch-digest.csv" &&
    wlDigestCsvFile && wlDigestCsvFile.status === 200 &&
    wlDigestCsvFile.type.indexOf("text/csv") === 0 &&
    wlDigestCsvFile.disp.indexOf("attachment") === 0 &&
    Number(wlDigestCsvFile.rows) >= 1 &&
    wlDigestCsvFile.head === true && wlDigestCsvFile.week === true &&
    wlDigestCsvFile.account === true && wlDigestCsvFile.country === true &&
    wlDigestCsvFile.reason === true &&
    wlDigestCsvFile.hasAt === false && wlDigestCsvFile.hasReq === false &&
    wlDigestCsvFile.hasCase === false,
    JSON.stringify([wlDigestCsvButton, wlDigestCsvFile]).slice(0, 240));
  /* the weekly digest account filter on the panel: the weekly section has an
     account field beside its read and CSV buttons; reading asks GET
     /api/watch-digest with the account and shows that account's row; another
     account with no row shows the empty list; the CSV button asks the same
     account filter with format=csv and downloads the file; the field is then
     cleared and the panel reads again with no error or overflow. */
  const wlDigestFilterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wdFilterForm');" +
    "var a=document.getElementById('wdAccountIn');" +
    "var load=document.querySelector(\"[data-room-act='wd-load']\");" +
    "var csv=document.querySelector(\"[data-wdcsv]\");" +
    "return {input:Boolean(a&&form&&form.contains(a))," +
    "buttons:Boolean(load&&csv&&form&&form.contains(load)&&form.contains(csv))," +
    "beforeLoad:Boolean(a&&load&&(a.compareDocumentPosition(load)&4)!==0)," +
    "beforeCsv:Boolean(a&&csv&&(a.compareDocumentPosition(csv)&4)!==0)," +
    "label:Boolean(a&&a.parentNode&&" +
    "String(a.parentNode.textContent||'').indexOf('Account filter')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDigestFilterHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wdfOrigFetch=window.fetch;window.__wdfCalls=[];" +
    "window.fetch=function(u,o){var s=String(u);var m=String((o&&o.method)||'GET').toUpperCase();" +
    "var entry={url:s,method:m,status:0,done:false};" +
    "if(s.indexOf('/api/watch-digest')===0){window.__wdfCalls.push(entry);}" +
    "var p=window.__wdfOrigFetch(u,o);" +
    "if(s.indexOf('/api/watch-digest')===0){p.then(function(r){entry.status=r.status;entry.done=true;}," +
    "function(){entry.done=true;});}" +
    "return p;};return true;})()");
  if (wlDigestFilterHook && wlDigestAccount.length > 0) {
    await page.setValue("#wdAccountIn", wlDigestAccount);
    await page.click("[data-room-act='wd-load']");
  }
  const wlDigestFilterFound = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDigestOut');var calls=window.__wdfCalls||[];" +
    "var get=calls.filter(function(c){return c.method==='GET'&&" +
    "String(c.url).indexOf('/api/watch-digest?account=')===0;})[0]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelectorAll('table tbody tr').length>=1 && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlDigestAccount) + ")>=0;})()", 8000);
  await wait(150);
  const wlDigestFilterRead = await page.ev("(function(){var calls=(window.__wdfCalls||[]).slice();" +
    "var get=calls.filter(function(c){return c.method==='GET'&&" +
    "String(c.url).indexOf('/api/watch-digest?account=')===0;})[0]||null;" +
    "var out=document.getElementById('wlDigestOut');var v=document.getElementById('view');" +
    "var t=out?String(out.textContent||''):'';" +
    "return {url:get?get.url:'',status:get?get.status:0," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "account:t.indexOf(" + JSON.stringify(wlDigestAccount) + ")>=0," +
    "week:t.indexOf(" + JSON.stringify(wlDigestWeek) + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlDigestFilterHook) {
    await page.setValue("#wdAccountIn", "USR-NOBODY");
    await page.click("[data-room-act='wd-load']");
  }
  const wlDigestFilterEmpty = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDigestOut');var calls=window.__wdfCalls||[];" +
    "var get=calls.filter(function(c){return c.method==='GET'&&" +
    "String(c.url)==='/api/watch-digest?account=USR-NOBODY';})[0]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')!==null;})()", 8000);
  await wait(150);
  if (wlDigestFilterHook && wlDigestAccount.length > 0) {
    await page.setValue("#wdAccountIn", wlDigestAccount);
  }
  const wlDigestFilterCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wdcsv]\");if(!b)return false;" +
    "window.__wdfOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wdfDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wdfDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlDigestFilterCsvWait = await page.waitFor("(function(){var u=(window.__wdfCalls||[]).filter(function(c){return String(c.url).indexOf('/api/watch-digest?format=csv')===0;});" +
    "return u.length>=1 && u[0].done===true && u[0].status===200 && " +
    "window.__wdfDownloads && window.__wdfDownloads.length>=1;})()", 8000);
  const wlDigestFilterCsv = await page.ev("(function(){var calls=(window.__wdfCalls||[]).slice();" +
    "var csv=calls.filter(function(c){return String(c.url).indexOf('/api/watch-digest?format=csv')===0;})[0]||null;" +
    "var out={url:csv?csv.url:'',status:csv?csv.status:0," +
    "download:String((window.__wdfDownloads||[])[0]||'')};" +
    "if(window.__wdfOrigClick)HTMLAnchorElement.prototype.click=window.__wdfOrigClick;" +
    "return out;})()");
  const wlDigestFilterFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlDigestFilterCsv && wlDigestFilterCsv.url) + ";" +
    "if(!u)return {status:0};var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('week,account,country,path,reasons,queuedAt')===0," +
    "lines:lines.length," +
    "acct:lines.slice(1).every(function(x){return x.indexOf(','+" +
    JSON.stringify(wlDigestAccount) + "+',')>=0;})," +
    "week:lines.slice(1).some(function(x){return x.indexOf(" +
    JSON.stringify(wlDigestWeek) + "+',')===0;})," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasNobody:t.indexOf('USR-NOBODY')>=0};})()");
  if (wlDigestFilterHook) {
    await page.setValue("#wdAccountIn", "");
    await page.click("[data-room-act='wd-load']");
  }
  const wlDigestFilterCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDigestOut');var calls=window.__wdfCalls||[];" +
    "var get=calls.filter(function(c){return c.method==='GET'&&c.url==='/api/watch-digest';})[0]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('table')!==null;})()", 8000);
  const wlDigestFilterEnd = await page.ev("(function(){" +
    "var v=document.getElementById('view');" +
    "var res={err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};" +
    "if(window.__wdfOrigFetch)window.fetch=window.__wdfOrigFetch;" +
    "return res;})()");
  ok(label + ": the watch panel's weekly digest account field sits beside the read and CSV buttons, the read and CSV send the typed account, an unknown account shows the empty list, the CSV file carries only that account's rows with the header and the field then clears and the panel reads again with no error or overflow",
    wlDigestFilterShape && wlDigestFilterShape.input === true &&
    wlDigestFilterShape.buttons === true &&
    wlDigestFilterShape.beforeLoad === true &&
    wlDigestFilterShape.beforeCsv === true &&
    wlDigestFilterShape.label === true && wlDigestFilterShape.err === "" &&
    wlDigestFilterShape.width <= wlDigestFilterShape.inner + 1 &&
    wlDigestFilterHook === true && wlDigestFilterFound === true &&
    wlDigestFilterRead && wlDigestFilterRead.status === 200 &&
    wlDigestFilterRead.err === "" && wlDigestFilterRead.rows >= 1 &&
    wlDigestFilterRead.account === true && wlDigestFilterRead.week === true &&
    wlDigestFilterRead.hasAt === false && wlDigestFilterRead.hasReq === false &&
    wlDigestFilterRead.width <= wlDigestFilterRead.inner + 1 &&
    wlDigestFilterRead.url === "/api/watch-digest?account=" +
      encodeURIComponent(wlDigestAccount) &&
    wlDigestFilterEmpty === true &&
    wlDigestFilterCsvClick === true && wlDigestFilterCsvWait === true &&
    wlDigestFilterCsv && wlDigestFilterCsv.status === 200 &&
    wlDigestFilterCsv.url === "/api/watch-digest?format=csv&account=" +
      encodeURIComponent(wlDigestAccount) &&
    wlDigestFilterCsv.download === "irx-watch-digest.csv" &&
    wlDigestFilterFile && wlDigestFilterFile.status === 200 &&
    wlDigestFilterFile.type.indexOf("text/csv") === 0 &&
    wlDigestFilterFile.head === true &&
    wlDigestFilterFile.lines >= 2 &&
    Number(wlDigestFilterFile.rows) === wlDigestFilterFile.lines - 1 &&
    wlDigestFilterFile.acct === true && wlDigestFilterFile.week === true &&
    wlDigestFilterFile.hasAt === false && wlDigestFilterFile.hasReq === false &&
    wlDigestFilterFile.hasNobody === false &&
    wlDigestFilterCleared === true && wlDigestFilterEnd &&
    wlDigestFilterEnd.err === "" &&
    wlDigestFilterEnd.width <= wlDigestFilterEnd.inner + 1,
    JSON.stringify([wlDigestFilterShape, wlDigestFilterRead,
      wlDigestFilterCsv, wlDigestFilterFile]).slice(0, 240));
  /* the periodic watch summary on the watch panel: the section has from and
     to day fields and the read and CSV buttons; reading asks
     GET /api/watch-summary with the range and shows the rows of country,
     path, new cases, new quantity, gap and written reasons with the totals,
     or the empty line when no market is on the list; the CSV button asks the
     same range with format=csv and downloads the file named after the range;
     a reversed range shows the server's line; the market is taken off and the
     panel reads again with no error or overflow. */
  const wlSumCountry = viewport.name === "phone" ? "CO" : "PE";
  const wlSumDay = new Date().toISOString().slice(0, 10);
  const wlSumNext = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const wlSumReady = await page.waitFor(
    "document.querySelector(\"[data-room-act='ws-load']\") !== null && " +
    "document.querySelector(\"[data-wscsv]\") !== null && " +
    "document.getElementById('wsFromIn') !== null && " +
    "document.getElementById('wsToIn') !== null && " +
    "document.getElementById('wlSummaryOut') !== null", 8000);
  const wlSumStart = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];" +
    "for(var i=0;i<rows.length;i++){if(!rows[i]||!rows[i].id)continue;" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the summary panel check starts empty'})});}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();return {status:r2.status,count:Number((d2&&d2.count)||0)};})()");
  const wlSumShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wsFilterForm');" +
    "var f=document.getElementById('wsFromIn');var t=document.getElementById('wsToIn');" +
    "var load=document.querySelector(\"[data-room-act='ws-load']\");" +
    "var csv=document.querySelector(\"[data-wscsv]\");" +
    "return {inputs:Boolean(f&&t&&form&&form.contains(f)&&form.contains(t))," +
    "buttons:Boolean(load&&csv&&form&&form.contains(load)&&form.contains(csv))," +
    "afterFrom:Boolean(f&&t&&(f.compareDocumentPosition(t)&4)!==0)," +
    "beforeLoad:Boolean(t&&load&&(t.compareDocumentPosition(load)&4)!==0)," +
    "labels:Boolean(f&&t&&f.parentNode&&t.parentNode&&" +
    "String(f.parentNode.textContent||'').indexOf('From day')>=0&&" +
    "String(t.parentNode.textContent||'').indexOf('To day')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSumHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wsmOrigFetch=window.fetch;window.__wsmCalls=[];" +
    "window.fetch=function(u,o){var s=String(u);var m=String((o&&o.method)||'GET').toUpperCase();" +
    "var entry={url:s,method:m,status:0,done:false};" +
    "if(s.indexOf('/api/watch-summary')===0){window.__wsmCalls.push(entry);}" +
    "var p=window.__wsmOrigFetch(u,o);" +
    "if(s.indexOf('/api/watch-summary')===0){p.then(function(r){entry.status=r.status;entry.done=true;}," +
    "function(){entry.done=true;});}" +
    "return p;};return true;})()");
  const wlSumRangeUrl = "/api/watch-summary?from=" + wlSumDay + "&to=" + wlSumDay;
  if (wlSumHook) {
    await page.setValue("#wsFromIn", wlSumDay);
    await page.setValue("#wsToIn", wlSumDay);
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumEmpty = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlSumRangeUrl) + ";});" +
    "var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')!==null;})()", 8000);
  await wait(150);
  const wlSumSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlSumCountry) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var id=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var q=await fetch('/api/requests',{method:'POST',headers:h," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:1,path:'import',destCountry:c})});" +
    "var qd=await q.json();var caseId=String((qd&&qd.id)||'');" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),id:id,caseId:caseId," +
    "caseStatus:q.status};})()");
  if (wlSumHook) {
    await page.setValue("#wsFromIn", wlSumDay);
    await page.setValue("#wsToIn", wlSumDay);
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlSumRangeUrl) + ";});" +
    "var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "hits.length>=2 && get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')===null && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumCountry) + ")>=0;})()", 8000);
  await wait(150);
  const wlSumRead = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');" +
    "var t=out?String(out.textContent||''):'';" +
    "var heads=out?Array.prototype.map.call(out.querySelectorAll('table thead th')," +
    "function(x){return String(x.textContent||'');}).join('|'):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0,heads:heads," +
    "country:t.indexOf(" + JSON.stringify(wlSumCountry) + ")>=0," +
    "cases:heads.indexOf('New cases')>=0&&heads.indexOf('New quantity')>=0," +
    "gap:heads.indexOf('Gap now')>=0,reasons:heads.indexOf('Written reasons')>=0&&" +
    "t.indexOf('in this market in the range')>=0," +
    "totals:t.indexOf('Totals')>=0&&t.indexOf('New cases 1')>=0&&" +
    "t.indexOf('New quantity 1')>=0&&t.indexOf('Markets 1')>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlSumHook && wlSumReady) {
    await page.setValue("#wsFromIn", wlSumDay);
    await page.setValue("#wsToIn", wlSumDay);
  }
  const wlSumCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wscsv]\");if(!b)return false;" +
    "window.__wsmOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wsmDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wsmDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlSumCsvWait = await page.waitFor("(function(){var u=(window.__wsmCalls||[]).filter(function(c){return String(c.url)===" +
    JSON.stringify("/api/watch-summary?from=" + wlSumDay + "&to=" + wlSumDay + "&format=csv") +
    ";});return u.length>=1 && u[0].done===true && u[0].status===200 && " +
    "window.__wsmDownloads && window.__wsmDownloads.length>=1;})()", 8000);
  const wlSumCsv = await page.ev("(function(){var calls=(window.__wsmCalls||[]).slice();" +
    "var csv=calls.filter(function(c){return String(c.url).indexOf('/api/watch-summary?')===0&&" +
    "String(c.url).indexOf('format=csv')>=0;})[0]||null;" +
    "var out={url:csv?csv.url:'',status:csv?csv.status:0," +
    "download:String((window.__wsmDownloads||[])[0]||'')};" +
    "if(window.__wsmOrigClick)HTMLAnchorElement.prototype.click=window.__wsmOrigClick;" +
    "return out;})()");
  const wlSumCsvFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlSumCsv && wlSumCsv.url) + ";" +
    "if(!u)return {status:0};var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('country,path,newCases,newQty,gap,missing')===0," +
    "lines:lines.length," +
    "row:t.indexOf(" + JSON.stringify(wlSumCountry + ",import,1,1,") + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(String((wlSumSetup && wlSumSetup.caseId) || "")) + ".length>0&&" +
    "t.indexOf(" + JSON.stringify(String((wlSumSetup && wlSumSetup.caseId) || "")) + ")>=0};})()");
  const wlSumErrBase = page.errors.length;
  if (wlSumReady) {
    await page.setValue("#wsFromIn", wlSumNext);
    await page.setValue("#wsToIn", wlSumDay);
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumErr = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var e=v.querySelector('.err');" +
    "return e!==null && String(e.textContent||'').indexOf('not before its start')>=0;})()", 8000);
  const wlSumErrShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;return {err:e?String(e.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  await wait(250);
  page.errors.length = wlSumErrBase;
  if (wlSumReady) {
    await page.setValue("#wsFromIn", wlSumDay);
    await page.setValue("#wsToIn", wlSumDay);
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');return v!==null && out!==null && " +
    "v.querySelector('.err')===null && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumCountry) + ")>=0;})()", 8000);
  await wait(150);
  const wlSumClean = await page.ev("(async function(){var id=" +
    JSON.stringify(String((wlSumSetup && wlSumSetup.id) || "")) + ";" +
    "if(!id)return {status:0,count:-1};var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:id," +
    "reason:'the summary panel check is done'})});" +
    "var g=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d=await g.json();return {status:r.status,count:Number((d&&d.count)||0)};})()");
  if (wlSumReady) {
    await page.setValue("#wsFromIn", "");
    await page.setValue("#wsToIn", "");
  }
  const wlSumEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var res={err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};" +
    "if(window.__wsmOrigFetch)window.fetch=window.__wsmOrigFetch;" +
    "return res;})()");
  ok(label + ": the watch panel's periodic summary section has the from and to day fields and the read and CSV buttons, reads GET /api/watch-summary with the range and shows the rows and totals or the empty line, downloads irx-watch-summary-<from>-<to>.csv with the header and row, shows the server's line for a reversed range and takes the market off with no error or overflow",
    wlSumReady === true && wlSumStart && wlSumStart.status === 200 &&
    wlSumStart.count === 0 && wlSumShape && wlSumShape.inputs === true &&
    wlSumShape.buttons === true && wlSumShape.afterFrom === true &&
    wlSumShape.beforeLoad === true && wlSumShape.labels === true &&
    wlSumShape.err === "" && wlSumShape.width <= wlSumShape.inner + 1 &&
    wlSumHook === true && wlSumEmpty === true &&
    wlSumSetup && wlSumSetup.add === 200 && wlSumSetup.addOk === true &&
    wlSumSetup.id.length > 0 && wlSumSetup.caseStatus === 200 &&
    wlSumSetup.caseId.length > 0 && wlSumShown === true &&
    wlSumRead && wlSumRead.err === "" && wlSumRead.rows >= 1 &&
    wlSumRead.country === true && wlSumRead.cases === true &&
    wlSumRead.gap === true && wlSumRead.reasons === true &&
    wlSumRead.totals === true && wlSumRead.hasAt === false &&
    wlSumRead.hasReq === false &&
    wlSumRead.width <= wlSumRead.inner + 1 &&
    wlSumCsvClick === true && wlSumCsvWait === true && wlSumCsv &&
    wlSumCsv.status === 200 &&
    wlSumCsv.url === "/api/watch-summary?from=" + wlSumDay + "&to=" +
      wlSumDay + "&format=csv" &&
    wlSumCsv.download === "irx-watch-summary-" + wlSumDay + "-" + wlSumDay + ".csv" &&
    wlSumCsvFile && wlSumCsvFile.status === 200 &&
    wlSumCsvFile.type.indexOf("text/csv") === 0 &&
    wlSumCsvFile.head === true && wlSumCsvFile.lines >= 2 &&
    Number(wlSumCsvFile.rows) === wlSumCsvFile.lines - 1 &&
    wlSumCsvFile.row === true && wlSumCsvFile.hasAt === false &&
    wlSumCsvFile.hasReq === false && wlSumCsvFile.hasCase === false &&
    wlSumErr === true && wlSumErrShape &&
    wlSumErrShape.err.indexOf("not before its start") >= 0 &&
    wlSumErrShape.width <= wlSumErrShape.inner + 1 &&
    wlSumCleared === true && wlSumClean && wlSumClean.status === 200 &&
    wlSumClean.count === 0 && wlSumEndShape && wlSumEndShape.err === "" &&
    wlSumEndShape.width <= wlSumEndShape.inner + 1,
    JSON.stringify([wlSumShape, wlSumRead, wlSumCsv, wlSumCsvFile,
      wlSumErrShape]).slice(0, 240));
  /* the periodic summary's country and path filters on the panel: the section
     has a country field and a path select beside the from and to days; the
     read button sends them and shows only the matching market; a combination
     with no market shows the empty line; the CSV sends the same filters; an
     invalid country shows the server's line; the markets are taken off. */
  const wlSumFCountryA = viewport.name === "phone" ? "MA" : "TN";
  const wlSumFCountryB = viewport.name === "phone" ? "DZ" : "EG";
  const wlSumFDay = new Date().toISOString().slice(0, 10);
  const wlSumFReady = await page.waitFor(
    "document.getElementById('wsCountryIn') !== null && " +
    "document.getElementById('wsPathIn') !== null && " +
    "document.querySelector(\"[data-room-act='ws-load']\") !== null", 8000);
  const wlSumFShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wsFilterForm');" +
    "var c=document.getElementById('wsCountryIn');var p=document.getElementById('wsPathIn');" +
    "var t=document.getElementById('wsToIn');" +
    "var load=document.querySelector(\"[data-room-act='ws-load']\");" +
    "var csv=document.querySelector(\"[data-wscsv]\");" +
    "var opts=p?Array.prototype.map.call(p.options,function(x){return String(x.value||'');}):[];" +
    "return {fields:Boolean(c&&p&&t&&form&&form.contains(c)&&form.contains(p))," +
    "afterTo:Boolean(t&&c&&p&&(t.compareDocumentPosition(c)&4)!==0&&" +
    "(c.compareDocumentPosition(p)&4)!==0)," +
    "buttons:Boolean(load&&csv&&form&&form.contains(load)&&form.contains(csv))," +
    "options:opts.join('|')," +
    "labels:Boolean(c&&p&&c.parentNode&&p.parentNode&&" +
    "String(c.parentNode.textContent||'').indexOf('Country filter')>=0&&" +
    "String(p.parentNode.textContent||'').indexOf('Trade path filter')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlSumFHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wsmfOrigFetch=window.fetch;window.__wsmfCalls=[];" +
    "window.fetch=function(u,o){var s=String(u);var m=String((o&&o.method)||'GET').toUpperCase();" +
    "var entry={url:s,method:m,status:0,done:false};" +
    "if(s.indexOf('/api/watch-summary')===0){window.__wsmfCalls.push(entry);}" +
    "var p=window.__wsmfOrigFetch(u,o);" +
    "if(s.indexOf('/api/watch-summary')===0){p.then(function(r){entry.status=r.status;entry.done=true;}," +
    "function(){entry.done=true;});}" +
    "return p;};return true;})()");
  const wlSumFStart = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];" +
    "for(var i=0;i<rows.length;i++){if(!rows[i]||!rows[i].id)continue;" +
    "await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the summary filter check starts empty'})});}" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:" + JSON.stringify(wlSumFCountryA) + ",path:'import'})});" +
    "var b=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:" + JSON.stringify(wlSumFCountryB) + ",path:'export'})});" +
    "var ae=await a.json();var be=await b.json();" +
    "var ids=[String((ae&&ae.watch&&ae.watch.id)||''),String((be&&be.watch&&be.watch.id)||'')];" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();return {status:r2.status,count:Number((d2&&d2.count)||0)," +
    "a:a.status,b:b.status,ids:ids};})()");
  const wlSumFUrlA = "/api/watch-summary?from=" + wlSumFDay + "&to=" + wlSumFDay +
    "&country=" + wlSumFCountryA;
  const wlSumFUrlPath = "/api/watch-summary?from=" + wlSumFDay + "&to=" + wlSumFDay +
    "&path=export";
  const wlSumFUrlBoth = "/api/watch-summary?from=" + wlSumFDay + "&to=" + wlSumFDay +
    "&country=" + wlSumFCountryA + "&path=export";
  if (wlSumFHook) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", wlSumFCountryA);
    await page.setValue("#wsPathIn", "");
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumFA = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmfCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlSumFUrlA) + ";});var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')===null && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumFCountryA) + ")>=0 && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumFCountryB) + ")===-1;})()", 8000);
  await wait(150);
  const wlSumFARead = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');" +
    "var t=out?String(out.textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "a:t.indexOf(" + JSON.stringify(wlSumFCountryA) + ")>=0," +
    "b:t.indexOf(" + JSON.stringify(wlSumFCountryB) + ")>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlSumFHook) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", "");
    await page.setValue("#wsPathIn", "export");
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumFPath = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmfCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlSumFUrlPath) + ";});var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')===null && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumFCountryB) + ")>=0 && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlSumFCountryA) + ")===-1;})()", 8000);
  await wait(150);
  const wlSumFPathRead = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');" +
    "var t=out?String(out.textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "b:t.indexOf(" + JSON.stringify(wlSumFCountryB) + ")>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlSumFHook) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", wlSumFCountryA);
    await page.setValue("#wsPathIn", "export");
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumFNone = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmfCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlSumFUrlBoth) + ";});var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('.empty')!==null;})()", 8000);
  await wait(150);
  if (wlSumFHook) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", wlSumFCountryA);
    await page.setValue("#wsPathIn", "import");
  }
  const wlSumFCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wscsv]\");if(!b)return false;" +
    "window.__wsmfOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wsmfDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wsmfDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlSumFCsvExpected = "/api/watch-summary?from=" + wlSumFDay + "&to=" +
    wlSumFDay + "&country=" + wlSumFCountryA + "&path=import&format=csv";
  const wlSumFCsvWait = await page.waitFor("(function(){var u=(window.__wsmfCalls||[]).filter(function(c){return String(c.url)===" +
    JSON.stringify(wlSumFCsvExpected) + ";});" +
    "return u.length>=1 && u[0].done===true && u[0].status===200 && " +
    "window.__wsmfDownloads && window.__wsmfDownloads.length>=1;})()", 8000);
  const wlSumFCsv = await page.ev("(function(){var calls=(window.__wsmfCalls||[]).slice();" +
    "var csv=calls.filter(function(c){return String(c.url)===" +
    JSON.stringify(wlSumFCsvExpected) + ";})[0]||null;" +
    "var out={url:csv?csv.url:'',status:csv?csv.status:0," +
    "download:String((window.__wsmfDownloads||[])[0]||'')};" +
    "if(window.__wsmfOrigClick)HTMLAnchorElement.prototype.click=window.__wsmfOrigClick;" +
    "return out;})()");
  const wlSumFCsvFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlSumFCsvExpected) + ";var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('country,path,newCases,newQty,gap,missing')===0," +
    "lines:lines.length," +
    "mine:lines.length===2&&lines[1].indexOf(" +
    JSON.stringify(wlSumFCountryA + ",import,0,0,") + ")===0," +
    "other:t.indexOf(" + JSON.stringify(wlSumFCountryB + ",export") + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0};})()");
  const wlSumFErrBase = page.errors.length;
  if (wlSumFReady) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", "DEU");
    await page.setValue("#wsPathIn", "");
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumFErr = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var e=v.querySelector('.err');" +
    "return e!==null && String(e.textContent||'').indexOf('two letters')>=0;})()", 8000);
  const wlSumFErrShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;return {err:e?String(e.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  await wait(250);
  page.errors.length = wlSumFErrBase;
  if (wlSumFReady) {
    await page.setValue("#wsFromIn", wlSumFDay);
    await page.setValue("#wsToIn", wlSumFDay);
    await page.setValue("#wsCountryIn", "");
    await page.setValue("#wsPathIn", "");
    await page.click("[data-room-act='ws-load']");
  }
  const wlSumFCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var t=out?String(out.textContent||''):'';" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "t.indexOf(" + JSON.stringify(wlSumFCountryA) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlSumFCountryB) + ")>=0;})()", 8000);
  await wait(150);
  const wlSumFClean = await page.ev("(async function(){var ids=" +
    JSON.stringify((wlSumFStart && wlSumFStart.ids) || []) + ";var out={status:200,removed:0};" +
    "for(var i=0;i<ids.length;i++){if(!ids[i])continue;" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({action:'remove',id:ids[i]," +
    "reason:'the summary filter check is done'})});out.status=r.status;" +
    "var d=await r.json();if(d&&d.ok)out.removed++;}" +
    "var g=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var gd=await g.json();out.count=Number((gd&&gd.count)||0);return out;})()");
  if (wlSumFReady) {
    await page.setValue("#wsFromIn", "");
    await page.setValue("#wsToIn", "");
    await page.setValue("#wsCountryIn", "");
    await page.setValue("#wsPathIn", "");
  }
  const wlSumFEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var res={err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};" +
    "if(window.__wsmfOrigFetch)window.fetch=window.__wsmfOrigFetch;" +
    "return res;})()");
  ok(label + ": the watch panel's periodic summary has the country field and path select beside the from and to days, the read button sends them and shows only the matching market, an empty combination shows the empty line, the CSV keeps the same filters, an invalid country shows the server's line and the markets are taken off with no error or overflow",
    wlSumFReady === true && wlSumFShape && wlSumFShape.fields === true &&
    wlSumFShape.afterTo === true && wlSumFShape.buttons === true &&
    wlSumFShape.options === "|domestic|export|import|service" &&
    wlSumFShape.labels === true && wlSumFShape.err === "" &&
    wlSumFShape.width <= wlSumFShape.inner + 1 &&
    wlSumFHook === true && wlSumFStart && wlSumFStart.status === 200 &&
    wlSumFStart.a === 200 && wlSumFStart.b === 200 &&
    wlSumFStart.count === 2 && wlSumFStart.ids.length === 2 &&
    wlSumFA === true && wlSumFARead && wlSumFARead.err === "" &&
    wlSumFARead.a === true && wlSumFARead.b === false &&
    wlSumFARead.rows >= 1 &&
    wlSumFARead.width <= wlSumFARead.inner + 1 &&
    wlSumFPath === true && wlSumFPathRead && wlSumFPathRead.err === "" &&
    wlSumFPathRead.b === true && wlSumFPathRead.rows >= 1 &&
    wlSumFPathRead.width <= wlSumFPathRead.inner + 1 &&
    wlSumFNone === true && wlSumFCsvClick === true && wlSumFCsvWait === true &&
    wlSumFCsv && wlSumFCsv.status === 200 && wlSumFCsv.url === wlSumFCsvExpected &&
    wlSumFCsv.download === "irx-watch-summary-" + wlSumFDay + "-" + wlSumFDay + ".csv" &&
    wlSumFCsvFile && wlSumFCsvFile.status === 200 &&
    wlSumFCsvFile.type.indexOf("text/csv") === 0 &&
    wlSumFCsvFile.head === true && wlSumFCsvFile.lines === 2 &&
    wlSumFCsvFile.rows === "1" && wlSumFCsvFile.mine === true &&
    wlSumFCsvFile.other === false && wlSumFCsvFile.hasAt === false &&
    wlSumFCsvFile.hasReq === false &&
    wlSumFErr === true && wlSumFErrShape &&
    wlSumFErrShape.err.indexOf("two letters") >= 0 &&
    wlSumFErrShape.width <= wlSumFErrShape.inner + 1 &&
    wlSumFCleared === true && wlSumFClean && wlSumFClean.removed === 2 &&
    wlSumFClean.count === 0 && wlSumFEndShape && wlSumFEndShape.err === "" &&
    wlSumFEndShape.width <= wlSumFEndShape.inner + 1,
    JSON.stringify([wlSumFShape, wlSumFARead, wlSumFPathRead,
      wlSumFCsv, wlSumFCsvFile, wlSumFErrShape]).slice(0, 240));
  /* comparing two ranges in the periodic summary on the panel: the section
     has a second from and to range and a comparison CSV button; reading with
     both ranges shows each market's two ranges, the differences, both gaps and
     the totals of both with their difference, marks a market new when only the
     summary range has demand and reduced when the comparison range has more;
     the comparison CSV button downloads irx-watch-summary-compare-<from>-
     <to>.csv with the comparison table; a reversed comparison range shows the
     server's line; the market is taken off with no error or overflow. */
  const wlCmpCountry = viewport.name === "phone" ? "LY" : "SD";
  const wlCmpDay = new Date().toISOString().slice(0, 10);
  const wlCmpPrev = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const wlCmpReady = await page.waitFor(
    "document.getElementById('wsCompareFromIn') !== null && " +
    "document.getElementById('wsCompareToIn') !== null && " +
    "document.querySelector(\"[data-wscmpcsv]\") !== null", 8000);
  const wlCmpShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wsFilterForm');" +
    "var f=document.getElementById('wsCompareFromIn');" +
    "var t=document.getElementById('wsCompareToIn');" +
    "var b=document.querySelector(\"[data-wscmpcsv]\");" +
    "var load=document.querySelector(\"[data-room-act='ws-load']\");" +
    "var csv=document.querySelector(\"[data-wscsv]\");" +
    "return {fields:Boolean(f&&t&&form&&form.contains(f)&&form.contains(t))," +
    "buttons:Boolean(b&&load&&csv&&form&&form.contains(b)&&form.contains(load)&&form.contains(csv))," +
    "afterTo:Boolean(t&&f&&(f.compareDocumentPosition(t)&4)!==0)," +
    "labels:Boolean(f&&t&&f.parentNode&&t.parentNode&&" +
    "String(f.parentNode.textContent||'').indexOf('Compare from day')>=0&&" +
    "String(t.parentNode.textContent||'').indexOf('Compare to day')>=0)," +
    "button:Boolean(b&&String(b.textContent||'').indexOf('comparison')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlCmpHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wsmcOrigFetch=window.fetch;window.__wsmcCalls=[];" +
    "window.fetch=function(u,o){var s=String(u);var m=String((o&&o.method)||'GET').toUpperCase();" +
    "var entry={url:s,method:m,status:0,done:false};" +
    "if(s.indexOf('/api/watch-summary')===0){window.__wsmcCalls.push(entry);}" +
    "var p=window.__wsmcOrigFetch(u,o);" +
    "if(s.indexOf('/api/watch-summary')===0){p.then(function(r){entry.status=r.status;entry.done=true;}," +
    "function(){entry.done=true;});}" +
    "return p;};return true;})()");
  const wlCmpSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlCmpCountry) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var id=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var q=await fetch('/api/requests',{method:'POST',headers:h," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:2,path:'import',destCountry:c})});" +
    "var qd=await q.json();var caseId=String((qd&&qd.id)||'');" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),id:id,caseId:caseId," +
    "caseStatus:q.status};})()");
  const wlCmpUrlNew = "/api/watch-summary?from=" + wlCmpDay + "&to=" + wlCmpDay +
    "&country=" + wlCmpCountry + "&path=import&compareFrom=" + wlCmpPrev +
    "&compareTo=" + wlCmpPrev;
  if (wlCmpHook) {
    await page.setValue("#wsFromIn", wlCmpDay);
    await page.setValue("#wsToIn", wlCmpDay);
    await page.setValue("#wsCountryIn", wlCmpCountry);
    await page.setValue("#wsPathIn", "import");
    await page.setValue("#wsCompareFromIn", wlCmpPrev);
    await page.setValue("#wsCompareToIn", wlCmpPrev);
    await page.click("[data-room-act='ws-load']");
  }
  const wlCmpNew = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmcCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlCmpUrlNew) + ";});var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelector('table')!==null && " +
    "String(out.textContent||'').indexOf(" + JSON.stringify(wlCmpCountry) + ")>=0;})()", 8000);
  await wait(150);
  const wlCmpNewRead = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');" +
    "var t=out?String(out.textContent||''):'';" +
    "var rows=out?out.querySelectorAll('table tbody tr'):[];" +
    "var last=rows.length?rows[rows.length-1].querySelectorAll('td'):[];" +
    "var tag=last.length?String(last[last.length-1].textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:rows.length,tag:tag," +
    "totals:t.indexOf('Comparison totals')>=0&&t.indexOf('Difference')>=0&&" +
    "t.indexOf('New cases 1')>=0&&t.indexOf('New quantity 2')>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(String((wlCmpSetup && wlCmpSetup.caseId) || "")) +
    ".length>0&&t.indexOf(" + JSON.stringify(String((wlCmpSetup && wlCmpSetup.caseId) || "")) + ")>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlCmpUrlRed = "/api/watch-summary?from=" + wlCmpPrev + "&to=" + wlCmpPrev +
    "&country=" + wlCmpCountry + "&path=import&compareFrom=" + wlCmpDay +
    "&compareTo=" + wlCmpDay;
  if (wlCmpHook) {
    await page.setValue("#wsFromIn", wlCmpPrev);
    await page.setValue("#wsToIn", wlCmpPrev);
    await page.setValue("#wsCountryIn", wlCmpCountry);
    await page.setValue("#wsPathIn", "import");
    await page.setValue("#wsCompareFromIn", wlCmpDay);
    await page.setValue("#wsCompareToIn", wlCmpDay);
    await page.click("[data-room-act='ws-load']");
  }
  const wlCmpRed = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var calls=window.__wsmcCalls||[];" +
    "var hits=calls.filter(function(c){return c.method==='GET'&&String(c.url)===" +
    JSON.stringify(wlCmpUrlRed) + ";});var get=hits[hits.length-1]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "get!==null && get.done===true && get.status===200 && " +
    "String(out.textContent||'').indexOf('Reduced')>=0;})()", 8000);
  await wait(150);
  const wlCmpRedRead = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');" +
    "var t=out?String(out.textContent||''):'';" +
    "var rows=out?out.querySelectorAll('table tbody tr'):[];" +
    "var last=rows.length?rows[rows.length-1].querySelectorAll('td'):[];" +
    "var tag=last.length?String(last[last.length-1].textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:rows.length,tag:tag," +
    "delta:t.indexOf('Difference')>=0&&t.indexOf('-1')>=0&&t.indexOf('-2')>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlCmpHook) {
    await page.setValue("#wsFromIn", wlCmpDay);
    await page.setValue("#wsToIn", wlCmpDay);
    await page.setValue("#wsCountryIn", wlCmpCountry);
    await page.setValue("#wsPathIn", "import");
    await page.setValue("#wsCompareFromIn", wlCmpPrev);
    await page.setValue("#wsCompareToIn", wlCmpPrev);
  }
  const wlCmpCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wscmpcsv]\");if(!b)return false;" +
    "window.__wsmcOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wsmcDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wsmcDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlCmpCsvExpected = "/api/watch-summary?from=" + wlCmpDay + "&to=" +
    wlCmpDay + "&country=" + wlCmpCountry + "&path=import&format=csv&compareFrom=" +
    wlCmpPrev + "&compareTo=" + wlCmpPrev;
  const wlCmpCsvWait = await page.waitFor("(function(){var u=(window.__wsmcCalls||[]).filter(function(c){return String(c.url)===" +
    JSON.stringify(wlCmpCsvExpected) + ";});" +
    "return u.length>=1 && u[0].done===true && u[0].status===200 && " +
    "window.__wsmcDownloads && window.__wsmcDownloads.length>=1;})()", 8000);
  const wlCmpCsv = await page.ev("(function(){var calls=(window.__wsmcCalls||[]).slice();" +
    "var csv=calls.filter(function(c){return String(c.url)===" +
    JSON.stringify(wlCmpCsvExpected) + ";})[0]||null;" +
    "var out={url:csv?csv.url:'',status:csv?csv.status:0," +
    "download:String((window.__wsmcDownloads||[])[0]||'')};" +
    "if(window.__wsmcOrigClick)HTMLAnchorElement.prototype.click=window.__wsmcOrigClick;" +
    "return out;})()");
  const wlCmpCsvFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlCmpCsvExpected) + ";" +
    "var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "var cells=String(lines[1]||'').split(',');" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('country,path,newCases,compareNewCases,caseDiff,newQty,compareNewQty,qtyDiff,gap,compareGap,gapChanged,isNew,isReduced')===0," +
    "lines:lines.length," +
    "mine:cells[0]===" + JSON.stringify(wlCmpCountry) + "&&cells[1]==='import'&&" +
    "cells[2]==='1'&&cells[3]==='0'&&cells[4]==='1'&&cells[5]==='2'&&cells[6]==='0'&&cells[7]==='2'&&" +
    "cells[10]===''&&cells[11]==='yes'&&cells[12]==='no'," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(String((wlCmpSetup && wlCmpSetup.caseId) || "")) +
    ".length>0&&t.indexOf(" + JSON.stringify(String((wlCmpSetup && wlCmpSetup.caseId) || "")) + ")>=0};})()");
  const wlCmpErrBase = page.errors.length;
  if (wlCmpReady) {
    await page.setValue("#wsFromIn", wlCmpDay);
    await page.setValue("#wsToIn", wlCmpDay);
    await page.setValue("#wsCountryIn", wlCmpCountry);
    await page.setValue("#wsPathIn", "import");
    await page.setValue("#wsCompareFromIn", wlCmpDay);
    await page.setValue("#wsCompareToIn", wlCmpPrev);
    await page.click("[data-room-act='ws-load']");
  }
  const wlCmpErr = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var e=v.querySelector('.err');" +
    "return e!==null && String(e.textContent||'').indexOf('before its start')>=0&&" +
    "String(e.textContent||'').indexOf('comparison')>=0;})()", 8000);
  const wlCmpErrShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;return {err:e?String(e.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  await wait(250);
  page.errors.length = wlCmpErrBase;
  if (wlCmpReady) {
    await page.setValue("#wsFromIn", wlCmpDay);
    await page.setValue("#wsToIn", wlCmpDay);
    await page.setValue("#wsCountryIn", wlCmpCountry);
    await page.setValue("#wsPathIn", "import");
    await page.setValue("#wsCompareFromIn", "");
    await page.setValue("#wsCompareToIn", "");
    await page.click("[data-room-act='ws-load']");
  }
  const wlCmpCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlSummaryOut');var t=out?String(out.textContent||''):'';" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "t.indexOf(" + JSON.stringify(wlCmpCountry) + ")>=0 && " +
    "t.indexOf('Comparison totals')===-1;})()", 8000);
  await wait(150);
  const wlCmpClean = await page.ev("(async function(){var id=" +
    JSON.stringify(String((wlCmpSetup && wlCmpSetup.id) || "")) + ";" +
    "if(!id)return {status:0,count:-1};var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:id," +
    "reason:'the summary comparison check is done'})});" +
    "var g=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d=await g.json();return {status:r.status,count:Number((d&&d.count)||0)};})()");
  if (wlCmpReady) {
    await page.setValue("#wsFromIn", "");
    await page.setValue("#wsToIn", "");
    await page.setValue("#wsCountryIn", "");
    await page.setValue("#wsPathIn", "");
    await page.setValue("#wsCompareFromIn", "");
    await page.setValue("#wsCompareToIn", "");
  }
  const wlCmpEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var res={err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};" +
    "if(window.__wsmcOrigFetch)window.fetch=window.__wsmcOrigFetch;" +
    "return res;})()");
  ok(label + ": the watch panel's periodic summary has a second from and to range and a comparison CSV button, reading with both ranges shows both ranges, the differences, both gaps and the totals with their difference, marks a new market and a reduced market, the comparison CSV is named after the summary range with the comparison table, a reversed comparison range shows the server's line and the market is taken off with no error or overflow",
    wlCmpReady === true && wlCmpShape && wlCmpShape.fields === true &&
    wlCmpShape.buttons === true && wlCmpShape.afterTo === true &&
    wlCmpShape.labels === true && wlCmpShape.button === true &&
    wlCmpShape.err === "" && wlCmpShape.width <= wlCmpShape.inner + 1 &&
    wlCmpHook === true && wlCmpSetup && wlCmpSetup.add === 200 &&
    wlCmpSetup.addOk === true && wlCmpSetup.id.length > 0 &&
    wlCmpSetup.caseStatus === 200 && wlCmpSetup.caseId.length > 0 &&
    wlCmpNew === true && wlCmpNewRead && wlCmpNewRead.err === "" &&
    wlCmpNewRead.rows >= 1 && wlCmpNewRead.tag === "New" &&
    wlCmpNewRead.totals === true && wlCmpNewRead.hasAt === false &&
    wlCmpNewRead.hasReq === false && wlCmpNewRead.hasCase === false &&
    wlCmpNewRead.width <= wlCmpNewRead.inner + 1 &&
    wlCmpRed === true && wlCmpRedRead && wlCmpRedRead.err === "" &&
    wlCmpRedRead.rows >= 1 && wlCmpRedRead.tag === "Reduced" &&
    wlCmpRedRead.delta === true &&
    wlCmpRedRead.width <= wlCmpRedRead.inner + 1 &&
    wlCmpCsvClick === true && wlCmpCsvWait === true && wlCmpCsv &&
    wlCmpCsv.status === 200 && wlCmpCsv.url === wlCmpCsvExpected &&
    wlCmpCsv.download === "irx-watch-summary-compare-" + wlCmpDay + "-" +
      wlCmpDay + ".csv" &&
    wlCmpCsvFile && wlCmpCsvFile.status === 200 &&
    wlCmpCsvFile.type.indexOf("text/csv") === 0 &&
    wlCmpCsvFile.head === true && wlCmpCsvFile.lines === 2 &&
    wlCmpCsvFile.rows === "1" && wlCmpCsvFile.mine === true &&
    wlCmpCsvFile.hasAt === false && wlCmpCsvFile.hasReq === false &&
    wlCmpCsvFile.hasCase === false &&
    wlCmpErr === true && wlCmpErrShape &&
    wlCmpErrShape.err.indexOf("comparison") >= 0 &&
    wlCmpErrShape.err.indexOf("not before its start") >= 0 &&
    wlCmpErrShape.width <= wlCmpErrShape.inner + 1 &&
    wlCmpCleared === true && wlCmpClean && wlCmpClean.status === 200 &&
    wlCmpClean.count === 0 && wlCmpEndShape && wlCmpEndShape.err === "" &&
    wlCmpEndShape.width <= wlCmpEndShape.inner + 1,
    JSON.stringify([wlCmpShape, wlCmpNewRead, wlCmpRedRead, wlCmpCsv,
      wlCmpCsvFile, wlCmpErrShape]).slice(0, 240));
  /* the daily digests of the watch list: the watch panel has the read and
     queue buttons; a watched market with a new case is in the day's plan; the
     read button asks GET /api/watch-daily and shows the list; the queue
     button asks POST and then reads the list with the day, account, market
     and reason, no error and no overflow; a second pass in the same day adds
     nothing and there is one row per account in the day; both sizes use the
     same day and account, so the second size also proves that one row; the
     owner takes the market off. */
  const wlDailyCountry = "PT";
  const wlDailyDay = new Date().toISOString().slice(0, 10);
  const wlDailyReady = await page.waitFor(
    "document.querySelector(\"[data-room-act='wn-load']\") !== null && " +
    "document.querySelector(\"[data-room-act='wn-queue']\") !== null && " +
    "document.getElementById('wlDailyOut') !== null", 8000);
  const wlDailySetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlDailyCountry) + ";var day=" + JSON.stringify(wlDailyDay) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'import'})});" +
    "var ad=await a.json();var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var q=await fetch('/api/requests',{method:'POST',headers:h," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:1,path:'import',destCountry:c})});" +
    "var qd=await q.json();var caseId=String((qd&&qd.id)||'');" +
    "var g=await fetch('/api/watch-daily?day='+encodeURIComponent(day)," +
    "{headers:{'Accept':'application/json'}});var gd=await g.json();" +
    "var text=JSON.stringify(gd);var rows=(gd&&gd.rows)||[];" +
    "var one=rows.filter(function(x){return x&&x.accountId===by&&" +
    "Array.isArray(x.markets)&&x.markets.some(function(m){return m&&m.country===c&&" +
    "m.path==='import';});})[0]||null;" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),by:by,caseStatus:q.status," +
    "caseId:caseId,get:g.status,getOk:Boolean(gd&&gd.ok),day:String((gd&&gd.day)||'')," +
    "rows:rows.length,one:one,hasAt:text.indexOf('@')>=0," +
    "hasReq:text.indexOf('REQ-')>=0,hasCase:caseId.length>0&&text.indexOf(caseId)>=0};})()");
  const wlDailyAccount = String((wlDailySetup && wlDailySetup.by) || "");
  const wlDailyCase = String((wlDailySetup && wlDailySetup.caseId) || "");
  if (wlDailyReady) await page.click("[data-room-act='wn-load']");
  const wlDailyLoaded = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDailyOut');" +
    "return v!==null && out!==null && out.querySelector('table')!==null && " +
    "v.querySelector('.err')===null;})()", 8000);
  if (wlDailyReady) await page.click("[data-room-act='wn-queue']");
  const wlDailyQueued = await page.waitFor("(function(){var out=document.getElementById('wlDailyOut');" +
    "if(!out)return false;var t=out.textContent||'';" +
    "return out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlDailyCountry) + ")>=0 && " +
    "t.indexOf('new case')>=0;})()", 8000);
  const wlDailyApi = await page.ev("(async function(){var day=" + JSON.stringify(wlDailyDay) +
    ";var by=" + JSON.stringify(wlDailyAccount) +
    ";var caseId=" + JSON.stringify(wlDailyCase) + ";" +
    "var r=await fetch('/api/watch-daily?day='+encodeURIComponent(day)," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var text=JSON.stringify(d);var list=(d&&d.queuedDigests)||[];" +
    "var key='WATCHDAY:'+day+':'+by;" +
    "var mine=list.filter(function(x){return x&&x.key===key;});" +
    "var plan=(d&&d.rows)||[];var row=plan.filter(function(x){return x&&x.accountId===by;})[0]||null;" +
    "var again=await fetch('/api/watch-daily',{method:'POST',headers:{'content-type':'application/json'," +
    "'x-irx-csrf':'1'},body:JSON.stringify({day:day})});var ag=await again.json();" +
    "return {status:r.status,ok:Boolean(d&&d.ok),day:String((d&&d.day)||'')," +
    "mine:mine.length,one:mine[0]||null,plan:Boolean(row),queued:Boolean(row&&row.queued)," +
    "again:again.status,againOk:Boolean(ag&&ag.ok),againQueued:Number((ag&&ag.queued)||0)," +
    "againRepeated:Number((ag&&ag.repeated)||0),hasAt:text.indexOf('@')>=0," +
    "hasReq:text.indexOf('REQ-')>=0,hasCase:caseId.length>0&&text.indexOf(caseId)>=0};})()");
  const wlDailyQueuedText = wlDailyApi && wlDailyApi.one && wlDailyApi.one.queuedAt
    ? new Date(Number(wlDailyApi.one.queuedAt)).toISOString().slice(0, 16).replace("T", " ")
    : "";
  const wlDailyShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlDailyOut'):null;" +
    "var load=document.querySelector(\"[data-room-act='wn-load']\");" +
    "var queue=document.querySelector(\"[data-room-act='wn-queue']\");" +
    "var t=out?String(out.textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "head:out?Array.prototype.map.call(out.querySelectorAll('table thead th')," +
    "function(x){return String(x.textContent||'');}).join('|'):''," +
    "load:Boolean(load),loadLabel:String(load?load.textContent:'')," +
    "queue:Boolean(queue),queueLabel:String(queue?queue.textContent:'')," +
    "day:t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0," +
    "account:t.indexOf(" + JSON.stringify(wlDailyAccount) + ")>=0," +
    "country:t.indexOf(" + JSON.stringify(wlDailyCountry) + ")>=0," +
    "reason:t.indexOf('new case')>=0," +
    "queued:t.indexOf(" + JSON.stringify(wlDailyQueuedText) + ")>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDailyClean = await page.ev("(async function(){var r=await fetch('/api/watchlist'," +
    "{headers:{'Accept':'application/json'}});var d=await r.json();" +
    "var rows=(d&&d.watches)||[];var out={status:r.status,count:Number((d&&d.count)||0)};" +
    "for(var i=0;i<rows.length;i++){if(rows[i]&&rows[i].country===" +
    JSON.stringify(wlDailyCountry) + "){var x=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'remove',id:rows[i].id," +
    "reason:'the daily digest check is done'})});out.status=x.status;}}" +
    "var r2=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var d2=await r2.json();out.count=Number((d2&&d2.count)||0);return out;})()");
  ok(label + ": the watch panel's daily digest read and queue buttons ask GET and POST /api/watch-daily, show one WATCHDAY row per account in the day with the market and reason and no contact or case id, a second pass adds nothing and the market is taken off",
    wlDailyReady === true && wlDailySetup && wlDailySetup.add === 200 &&
    wlDailySetup.addOk === true && wlDailySetup.by.length > 0 &&
    wlDailySetup.caseStatus === 200 && wlDailySetup.caseId.length > 0 &&
    wlDailySetup.get === 200 && wlDailySetup.getOk === true &&
    wlDailySetup.day === wlDailyDay && wlDailySetup.one &&
    wlDailySetup.one.key === "WATCHDAY:" + wlDailyDay + ":" + wlDailyAccount &&
    wlDailySetup.one.markets.some(function (one) {
      return one && one.country === wlDailyCountry && one.path === "import" &&
        Array.isArray(one.reasons) && one.reasons.some(function (why) {
          return why.indexOf("new case") >= 0;
        });
    }) &&
    wlDailySetup.hasAt === false && wlDailySetup.hasReq === false &&
    wlDailySetup.hasCase === false &&
    wlDailyLoaded === true && wlDailyQueued === true &&
    wlDailyShape && wlDailyShape.err === "" && wlDailyShape.rows >= 1 &&
    wlDailyShape.head.indexOf("Day") >= 0 &&
    wlDailyShape.head.indexOf("Account") >= 0 &&
    wlDailyShape.head.indexOf("Markets and reasons") >= 0 &&
    wlDailyShape.head.indexOf("Queued at") >= 0 &&
    wlDailyShape.load === true &&
    wlDailyShape.loadLabel.indexOf("Read daily digests") >= 0 &&
    wlDailyShape.queue === true &&
    wlDailyShape.queueLabel.indexOf("Queue daily digests") >= 0 &&
    wlDailyShape.day === true && wlDailyShape.account === true &&
    wlDailyShape.country === true && wlDailyShape.reason === true &&
    wlDailyShape.queued === true &&
    wlDailyShape.width <= wlDailyShape.inner + 1 &&
    wlDailyApi && wlDailyApi.status === 200 && wlDailyApi.ok === true &&
    wlDailyApi.day === wlDailyDay && wlDailyApi.mine === 1 &&
    wlDailyApi.one && wlDailyApi.one.day === wlDailyDay &&
    wlDailyApi.one.accountId === wlDailyAccount &&
    wlDailyApi.one.count >= 1 && wlDailyApi.plan === true &&
    wlDailyApi.queued === true && wlDailyApi.again === 200 &&
    wlDailyApi.againOk === true && wlDailyApi.againQueued === 0 &&
    wlDailyApi.againRepeated >= 1 && wlDailyApi.hasAt === false &&
    wlDailyApi.hasReq === false && wlDailyApi.hasCase === false &&
    wlDailyClean && wlDailyClean.status === 200 && wlDailyClean.count === 0,
    JSON.stringify([wlDailySetup, wlDailyShape, wlDailyApi,
      wlDailyClean]).slice(0, 240));
  const wlDailyCsvShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var b=document.querySelector(\"[data-wndcsv]\");" +
    "return {button:Boolean(b),label:b?String(b.textContent||''):''," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDailyCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wndcsv]\");if(!b)return false;" +
    "window.__wndOrigFetch=window.fetch;" +
    "window.__wndOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wndReqs=[];window.__wndDownloads=[];" +
    "window.fetch=function(u,o){return window.__wndOrigFetch(u,o).then(function(r){" +
    "window.__wndReqs.push({url:String(u),status:r.status});return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wndDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlDailyCsvWait = await page.waitFor("window.__wndReqs && window.__wndReqs.length >= 1 && " +
    "window.__wndDownloads && window.__wndDownloads.length >= 1", 8000);
  const wlDailyCsvButton = await page.ev("(function(){" +
    "var req=(window.__wndReqs||[])[0]||{};" +
    "var out={url:String(req.url||''),status:Number(req.status||0)," +
    "download:String((window.__wndDownloads||[])[0]||'')};" +
    "if(window.__wndOrigFetch)window.fetch=window.__wndOrigFetch;" +
    "if(window.__wndOrigClick)HTMLAnchorElement.prototype.click=window.__wndOrigClick;" +
    "return out;})()");
  const wlDailyCsvFile = await page.ev("(async function(){var r=await fetch('/api/watch-daily?format=csv&day='+" +
    "encodeURIComponent(" + JSON.stringify(wlDailyDay) + ")," +
    "{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "disp:String(r.headers.get('content-disposition')||'')," +
    "head:t.indexOf('day,account,country,path,reasons,queuedAt')===0," +
    "day:t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0," +
    "account:t.indexOf(" + JSON.stringify(wlDailyAccount) + ")>=0," +
    "country:t.indexOf(" + JSON.stringify(wlDailyCountry) + ")>=0," +
    "reason:t.indexOf('new case')>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(wlDailyCase) + ".length>0&&t.indexOf(" +
    JSON.stringify(wlDailyCase) + ")>=0};})()");
  ok(label + ": the watch panel's daily digest CSV button asks the server for format=csv and downloads the file, and the file carries the queued WATCHDAY rows with the header and no contact or case id",
    wlDailyCsvShape && wlDailyCsvShape.button === true &&
    wlDailyCsvShape.label.indexOf("Download the daily CSV") >= 0 &&
    wlDailyCsvShape.err === "" &&
    wlDailyCsvShape.width <= wlDailyCsvShape.inner + 1 &&
    wlDailyCsvClick === true && wlDailyCsvWait === true &&
    wlDailyCsvButton && wlDailyCsvButton.url === "/api/watch-daily?format=csv" &&
    wlDailyCsvButton.status === 200 &&
    wlDailyCsvButton.download === "irx-watch-daily.csv" &&
    wlDailyCsvFile && wlDailyCsvFile.status === 200 &&
    wlDailyCsvFile.type.indexOf("text/csv") === 0 &&
    wlDailyCsvFile.disp.indexOf("attachment") === 0 &&
    wlDailyCsvFile.disp.indexOf("irx-watch-daily.csv") >= 0 &&
    Number(wlDailyCsvFile.rows) >= 1 &&
    wlDailyCsvFile.head === true && wlDailyCsvFile.day === true &&
    wlDailyCsvFile.account === true && wlDailyCsvFile.country === true &&
    wlDailyCsvFile.reason === true &&
    wlDailyCsvFile.hasAt === false && wlDailyCsvFile.hasReq === false &&
    wlDailyCsvFile.hasCase === false,
    JSON.stringify([wlDailyCsvShape, wlDailyCsvButton, wlDailyCsvFile]).slice(0, 240));
  /* the daily digest account filter on the panel: the daily section has an
     account input beside its read, queue and CSV buttons; typing the account
     and reading asks GET /api/watch-daily?account=... and shows the row of
     that account; an account with no row shows the empty list; the CSV button
     asks the same filter with format=csv and the file carries only that
     account; no error and no overflow. */
  const wlDailyFilterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wnFilterForm');" +
    "var a=document.getElementById('wnAccountIn');" +
    "var load=document.querySelector(\"[data-room-act='wn-load']\");" +
    "var queue=document.querySelector(\"[data-room-act='wn-queue']\");" +
    "var csv=document.querySelector(\"[data-wndcsv]\");" +
    "return {input:Boolean(a&&form&&form.contains(a))," +
    "load:Boolean(load&&form&&form.contains(load))," +
    "queue:Boolean(queue&&form&&form.contains(queue))," +
    "csv:Boolean(csv&&form&&form.contains(csv))," +
    "after:Boolean(a&&load&&(a.compareDocumentPosition(load)&4)!==0)," +
    "label:Boolean(a&&a.parentNode&&String(a.parentNode.textContent||'').indexOf('Account filter')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDailyFilterHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wnfOrigFetch=window.fetch;window.__wnfUrls=[];" +
    "window.fetch=function(u,o){var s=String(u);" +
    "if(s.indexOf('/api/watch-daily')===0){window.__wnfUrls.push(s);}" +
    "return window.__wnfOrigFetch(u,o);};return true;})()");
  if (wlDailyFilterHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyFilterFound = await page.waitFor("(function(){var out=document.getElementById('wlDailyOut');" +
    "if(!out)return false;var t=String(out.textContent||'');" +
    "return out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlDailyAccount) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0;})()", 8000);
  await wait(150);
  const wlDailyFilterRead = await page.ev("(function(){var urls=(window.__wnfUrls||[]).slice();" +
    "var v=document.getElementById('view');var out=document.getElementById('wlDailyOut');" +
    "return {urls:urls,err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlDailyFilterHook) {
    await page.setValue("#wnAccountIn", "USR-NOBODY");
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyFilterEmpty = await page.waitFor("(function(){var out=document.getElementById('wlDailyOut');" +
    "var v=document.getElementById('view');return v!==null && out!==null && " +
    "out.querySelector('.empty')!==null && v.querySelector('.err')===null;})()", 8000);
  await wait(150);
  if (wlDailyFilterHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
  }
  const wlDailyFilterCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wndcsv]\");if(!b)return false;" +
    "window.__wnfCsvOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wnfDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wnfDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlDailyFilterCsvWait = await page.waitFor("(function(){var u=(window.__wnfUrls||[]).filter(function(x){return String(x).indexOf('/api/watch-daily?format=csv')===0;});" +
    "return u.length>=1 && window.__wnfDownloads && window.__wnfDownloads.length>=1;})()", 8000);
  const wlDailyFilterCsv = await page.ev("(function(){var urls=(window.__wnfUrls||[]).slice();" +
    "var csv=urls.filter(function(x){return String(x).indexOf('/api/watch-daily?format=csv')===0;})[0]||'';" +
    "var out={urls:urls,csv:String(csv),download:String((window.__wnfDownloads||[])[0]||'')};" +
    "if(window.__wnfOrigFetch)window.fetch=window.__wnfOrigFetch;" +
    "if(window.__wnfCsvOrigClick)HTMLAnchorElement.prototype.click=window.__wnfCsvOrigClick;" +
    "return out;})()");
  const wlDailyFilterFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlDailyFilterCsv && wlDailyFilterCsv.csv) + ";" +
    "if(!u)return {status:0};var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('day,account,country,path,reasons,queuedAt')===0," +
    "lines:lines.length," +
    "acct:lines.slice(1).every(function(x){return x.indexOf(','+" +
    JSON.stringify(wlDailyAccount) + "+',')>=0;})," +
    "day:t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0," +
    "country:t.indexOf(" + JSON.stringify(wlDailyCountry) + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(wlDailyCase) + ".length>0&&t.indexOf(" +
    JSON.stringify(wlDailyCase) + ")>=0};})()");
  const wlDailyFilterApi = await page.ev("(async function(){var day=" + JSON.stringify(wlDailyDay) +
    ";var by=" + JSON.stringify(wlDailyAccount) +
    ";var caseId=" + JSON.stringify(wlDailyCase) + ";" +
    "var g=await fetch('/api/watch-daily?day='+encodeURIComponent(day)+'&account='+encodeURIComponent(by)," +
    "{headers:{'Accept':'application/json'}});var gd=await g.json();var text=JSON.stringify(gd);" +
    "var e=await fetch('/api/watch-daily?day='+encodeURIComponent(day)+'&account=USR-NOBODY'," +
    "{headers:{'Accept':'application/json'}});var ed=await e.json();" +
    "return {status:g.status,ok:Boolean(gd&&gd.ok),account:String((gd&&gd.account)||'')," +
    "day:String((gd&&gd.day)||'')," +
    "planOk:Array.isArray(gd&&gd.rows)&&(gd.rows||[]).every(function(x){return x&&x.accountId===by;})," +
    "queuedOk:Array.isArray(gd&&gd.queuedDigests)&&(gd.queuedDigests||[]).length>=1&&" +
    "(gd.queuedDigests||[]).every(function(x){return x&&x.accountId===by;})," +
    "queued:((gd&&gd.queuedDigests)||[]).length," +
    "empty:Boolean(ed&&ed.ok)&&String((ed&&ed.account)||'')==='USR-NOBODY'&&" +
    "Array.isArray(ed&&ed.rows)&&(ed.rows||[]).length===0&&" +
    "Array.isArray(ed&&ed.queuedDigests)&&(ed.queuedDigests||[]).length===0&&" +
    "ed.accounts===0&&ed.markets===0," +
    "hasAt:text.indexOf('@')>=0,hasReq:text.indexOf('REQ-')>=0," +
    "hasCase:caseId.length>0&&text.indexOf(caseId)>=0};})()");
  if (wlDailyFilterHook) await page.setValue("#wnAccountIn", "");
  ok(label + ": the watch panel's daily digest account field sits beside the read, queue and CSV buttons, the read and CSV ask the server with account and show only that account's rows, an unknown account shows the empty list, and the CSV file carries only that account with no contact or case id",
    wlDailyFilterShape && wlDailyFilterShape.input === true &&
    wlDailyFilterShape.load === true && wlDailyFilterShape.queue === true &&
    wlDailyFilterShape.csv === true && wlDailyFilterShape.after === true &&
    wlDailyFilterShape.label === true && wlDailyFilterShape.err === "" &&
    wlDailyFilterShape.width <= wlDailyFilterShape.inner + 1 &&
    wlDailyFilterHook === true && wlDailyFilterFound === true &&
    wlDailyFilterRead && wlDailyFilterRead.err === "" &&
    wlDailyFilterRead.rows >= 1 &&
    wlDailyFilterRead.width <= wlDailyFilterRead.inner + 1 &&
    wlDailyFilterRead.urls.some(function (one) {
      return one === "/api/watch-daily?account=" + encodeURIComponent(wlDailyAccount);
    }) &&
    wlDailyFilterEmpty === true &&
    wlDailyFilterCsvClick === true && wlDailyFilterCsvWait === true &&
    wlDailyFilterCsv &&
    wlDailyFilterCsv.csv === "/api/watch-daily?format=csv&account=" +
      encodeURIComponent(wlDailyAccount) &&
    wlDailyFilterCsv.download === "irx-watch-daily.csv" &&
    wlDailyFilterCsv.urls.some(function (one) {
      return String(one).indexOf("account=USR-NOBODY") >= 0;
    }) &&
    wlDailyFilterFile && wlDailyFilterFile.status === 200 &&
    wlDailyFilterFile.type.indexOf("text/csv") === 0 &&
    wlDailyFilterFile.head === true &&
    Number(wlDailyFilterFile.rows) === wlDailyFilterFile.lines - 1 &&
    Number(wlDailyFilterFile.rows) >= 1 &&
    wlDailyFilterFile.acct === true && wlDailyFilterFile.day === true &&
    wlDailyFilterFile.country === true &&
    wlDailyFilterFile.hasAt === false && wlDailyFilterFile.hasReq === false &&
    wlDailyFilterFile.hasCase === false &&
    wlDailyFilterApi && wlDailyFilterApi.status === 200 &&
    wlDailyFilterApi.ok === true &&
    wlDailyFilterApi.account === wlDailyAccount &&
    wlDailyFilterApi.day === wlDailyDay &&
    wlDailyFilterApi.planOk === true && wlDailyFilterApi.queuedOk === true &&
    wlDailyFilterApi.queued >= 1 && wlDailyFilterApi.empty === true &&
    wlDailyFilterApi.hasAt === false && wlDailyFilterApi.hasReq === false &&
    wlDailyFilterApi.hasCase === false,
    JSON.stringify([wlDailyFilterShape, wlDailyFilterRead && wlDailyFilterRead.urls,
      wlDailyFilterCsv, wlDailyFilterFile, wlDailyFilterApi]).slice(0, 240));
  /* the range of days on the queued daily digests on the panel: the daily
     section has from and to day fields beside the account field; reading asks
     GET /api/watch-daily with from and to and shows the queued row of the
     day; another day with no queued row shows the empty list; the CSV button
     asks the same range with format=csv and the file carries only the rows of
     the range; a reversed range shows the server's error and no overflow. */
  const wlDailyNextDay = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const wlDailyRangeShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wnFilterForm');" +
    "var a=document.getElementById('wnAccountIn');" +
    "var f=document.getElementById('wnFromIn');" +
    "var t=document.getElementById('wnToIn');" +
    "var load=document.querySelector(\"[data-room-act='wn-load']\");" +
    "var csv=document.querySelector(\"[data-wndcsv]\");" +
    "return {inputs:Boolean(a&&f&&t&&form&&form.contains(a)&&form.contains(f)&&form.contains(t))," +
    "buttons:Boolean(load&&csv&&form&&form.contains(load)&&form.contains(csv))," +
    "afterAccount:Boolean(a&&f&&(a.compareDocumentPosition(f)&4)!==0)," +
    "afterFrom:Boolean(f&&t&&(f.compareDocumentPosition(t)&4)!==0)," +
    "labels:Boolean(f&&t&&f.parentNode&&t.parentNode&&" +
    "String(f.parentNode.textContent||'').indexOf('From day')>=0&&" +
    "String(t.parentNode.textContent||'').indexOf('To day')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDailyRangeHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wnrOrigFetch=window.fetch;window.__wnrUrls=[];" +
    "window.fetch=function(u,o){var s=String(u);" +
    "if(s.indexOf('/api/watch-daily')===0){window.__wnrUrls.push(s);}" +
    "return window.__wnrOrigFetch(u,o);};return true;})()");
  if (wlDailyRangeHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.setValue("#wnFromIn", wlDailyDay);
    await page.setValue("#wnToIn", wlDailyDay);
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyRangeFound = await page.waitFor("(function(){var out=document.getElementById('wlDailyOut');" +
    "var v=document.getElementById('view');if(!out||!v)return false;var t=String(out.textContent||'');" +
    "return v.querySelector('.err')===null && out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlDailyAccount) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlDailyDay) + ")>=0;})()", 8000);
  await wait(150);
  const wlDailyRangeRead = await page.ev("(function(){var urls=(window.__wnrUrls||[]).slice();" +
    "var v=document.getElementById('view');var out=document.getElementById('wlDailyOut');" +
    "return {urls:urls,err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlDailyRangeHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.setValue("#wnFromIn", wlDailyNextDay);
    await page.setValue("#wnToIn", wlDailyNextDay);
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyRangeEmpty = await page.waitFor("(function(){var out=document.getElementById('wlDailyOut');" +
    "var v=document.getElementById('view');return v!==null && out!==null && " +
    "out.querySelector('.empty')!==null && v.querySelector('.err')===null;})()", 8000);
  await wait(150);
  if (wlDailyRangeHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.setValue("#wnFromIn", wlDailyDay);
    await page.setValue("#wnToIn", wlDailyDay);
  }
  const wlDailyRangeCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wndcsv]\");if(!b)return false;" +
    "window.__wnrCsvOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wnrDownloads=[];" +
    "HTMLAnchorElement.prototype.click=function(){window.__wnrDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlDailyRangeCsvWait = await page.waitFor("(function(){var u=(window.__wnrUrls||[]).filter(function(x){return String(x).indexOf('/api/watch-daily?format=csv')===0;});" +
    "return u.length>=1 && window.__wnrDownloads && window.__wnrDownloads.length>=1;})()", 8000);
  const wlDailyRangeCsv = await page.ev("(function(){var urls=(window.__wnrUrls||[]).slice();" +
    "var csv=urls.filter(function(x){return String(x).indexOf('/api/watch-daily?format=csv')===0;})[0]||'';" +
    "var out={urls:urls,csv:String(csv),download:String((window.__wnrDownloads||[])[0]||'')};" +
    "if(window.__wnrOrigFetch)window.fetch=window.__wnrOrigFetch;" +
    "if(window.__wnrCsvOrigClick)HTMLAnchorElement.prototype.click=window.__wnrCsvOrigClick;" +
    "return out;})()");
  const wlDailyRangeFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlDailyRangeCsv && wlDailyRangeCsv.csv) + ";" +
    "if(!u)return {status:0};var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();var lines=t.split('\\n').filter(function(x){return x.length>0;});" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('day,account,country,path,reasons,queuedAt')===0," +
    "lines:lines.length," +
    "acct:lines.slice(1).every(function(x){return x.indexOf(','+" +
    JSON.stringify(wlDailyAccount) + "+',')>=0;})," +
    "day:lines.slice(1).every(function(x){return x.indexOf(" +
    JSON.stringify(wlDailyDay) + "+',')===0;})," +
    "country:t.indexOf(" + JSON.stringify(wlDailyCountry) + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "hasCase:" + JSON.stringify(wlDailyCase) + ".length>0&&t.indexOf(" +
    JSON.stringify(wlDailyCase) + ")>=0};})()");
  const wlDailyRangeErrBase = page.errors.length;
  const wlDailyRangeApi = await page.ev("(async function(){var day=" + JSON.stringify(wlDailyDay) +
    ";var next=" + JSON.stringify(wlDailyNextDay) +
    ";var by=" + JSON.stringify(wlDailyAccount) +
    ";var caseId=" + JSON.stringify(wlDailyCase) + ";" +
    "var g=await fetch('/api/watch-daily?day='+encodeURIComponent(day)+'&account='+encodeURIComponent(by)+'&from='+day+'&to='+day," +
    "{headers:{'Accept':'application/json'}});var gd=await g.json();var text=JSON.stringify(gd);" +
    "var badFrom=await fetch('/api/watch-daily?day='+encodeURIComponent(day)+'&from=2026-02-30'," +
    "{headers:{'Accept':'application/json'}});var badFromBody=await badFrom.json();" +
    "var badOrder=await fetch('/api/watch-daily?day='+encodeURIComponent(day)+'&from='+next+'&to='+day," +
    "{headers:{'Accept':'application/json'}});var badOrderBody=await badOrder.json();" +
    "return {status:g.status,ok:Boolean(gd&&gd.ok),account:String((gd&&gd.account)||'')," +
    "day:String((gd&&gd.day)||''),from:String((gd&&gd.from)||''),to:String((gd&&gd.to)||'')," +
    "queuedOk:Array.isArray(gd&&gd.queuedDigests)&&(gd.queuedDigests||[]).length>=1&&" +
    "(gd.queuedDigests||[]).every(function(x){return x&&x.accountId===by&&x.day===day;})," +
    "queued:((gd&&gd.queuedDigests)||[]).length," +
    "planOk:Array.isArray(gd&&gd.rows)&&(gd.rows||[]).every(function(x){return x&&x.accountId===by;})," +
    "badFrom:badFrom.status,fromErr:String((badFromBody&&badFromBody.error)||'')," +
    "badOrder:badOrder.status,orderErr:String((badOrderBody&&badOrderBody.error)||'')," +
    "hasAt:text.indexOf('@')>=0,hasReq:text.indexOf('REQ-')>=0," +
    "hasCase:caseId.length>0&&text.indexOf(caseId)>=0};})()");
  if (wlDailyRangeHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.setValue("#wnFromIn", wlDailyNextDay);
    await page.setValue("#wnToIn", wlDailyDay);
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyRangeError = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var e=v.querySelector('.err');" +
    "return e!==null && String(e.textContent||'').indexOf('before it ends')>=0;})()", 8000);
  const wlDailyRangeEndShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;" +
    "return {err:e?String(e.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  await wait(250);
  page.errors.length = wlDailyRangeErrBase;
  if (wlDailyRangeHook) {
    await page.setValue("#wnAccountIn", "");
    await page.setValue("#wnFromIn", "");
    await page.setValue("#wnToIn", "");
    await page.click("[data-room-act='wn-load']");
  }
  const wlDailyRangeCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDailyOut');return v!==null && out!==null && " +
    "v.querySelector('.err')===null && out.querySelector('table')!==null;})()", 8000);
  ok(label + ": the watch panel's daily digest from and to day fields sit beside the account field, the read and CSV ask the server with the range and the account, another day shows the empty list, a reversed range shows the server's error, and the CSV file carries only the rows of the range with no contact or case id",
    wlDailyRangeShape && wlDailyRangeShape.inputs === true &&
    wlDailyRangeShape.buttons === true &&
    wlDailyRangeShape.afterAccount === true &&
    wlDailyRangeShape.afterFrom === true &&
    wlDailyRangeShape.labels === true && wlDailyRangeShape.err === "" &&
    wlDailyRangeShape.width <= wlDailyRangeShape.inner + 1 &&
    wlDailyRangeHook === true && wlDailyRangeFound === true &&
    wlDailyRangeRead && wlDailyRangeRead.err === "" &&
    wlDailyRangeRead.rows >= 1 &&
    wlDailyRangeRead.width <= wlDailyRangeRead.inner + 1 &&
    wlDailyRangeRead.urls.some(function (one) {
      return one === "/api/watch-daily?account=" +
        encodeURIComponent(wlDailyAccount) + "&from=" + wlDailyDay +
        "&to=" + wlDailyDay;
    }) &&
    wlDailyRangeEmpty === true &&
    wlDailyRangeCsvClick === true && wlDailyRangeCsvWait === true &&
    wlDailyRangeCsv &&
    wlDailyRangeCsv.csv === "/api/watch-daily?format=csv&account=" +
      encodeURIComponent(wlDailyAccount) + "&from=" + wlDailyDay +
      "&to=" + wlDailyDay &&
    wlDailyRangeCsv.download === "irx-watch-daily.csv" &&
    wlDailyRangeCsv.urls.some(function (one) {
      return String(one) === "/api/watch-daily?account=" +
        encodeURIComponent(wlDailyAccount) + "&from=" + wlDailyNextDay +
        "&to=" + wlDailyNextDay;
    }) &&
    wlDailyRangeFile && wlDailyRangeFile.status === 200 &&
    wlDailyRangeFile.type.indexOf("text/csv") === 0 &&
    wlDailyRangeFile.head === true &&
    Number(wlDailyRangeFile.rows) === wlDailyRangeFile.lines - 1 &&
    Number(wlDailyRangeFile.rows) >= 1 &&
    wlDailyRangeFile.acct === true && wlDailyRangeFile.day === true &&
    wlDailyRangeFile.country === true &&
    wlDailyRangeFile.hasAt === false && wlDailyRangeFile.hasReq === false &&
    wlDailyRangeFile.hasCase === false &&
    wlDailyRangeApi && wlDailyRangeApi.status === 200 &&
    wlDailyRangeApi.ok === true &&
    wlDailyRangeApi.account === wlDailyAccount &&
    wlDailyRangeApi.day === wlDailyDay &&
    wlDailyRangeApi.from === wlDailyDay && wlDailyRangeApi.to === wlDailyDay &&
    wlDailyRangeApi.queuedOk === true && wlDailyRangeApi.queued >= 1 &&
    wlDailyRangeApi.planOk === true &&
    wlDailyRangeApi.badFrom === 400 &&
    wlDailyRangeApi.fromErr.indexOf("from is a real day") >= 0 &&
    wlDailyRangeApi.badOrder === 400 &&
    wlDailyRangeApi.orderErr.indexOf("starts before it ends") >= 0 &&
    wlDailyRangeApi.hasAt === false && wlDailyRangeApi.hasReq === false &&
    wlDailyRangeApi.hasCase === false &&
    wlDailyRangeError === true && wlDailyRangeEndShape &&
    wlDailyRangeEndShape.err.indexOf("before it ends") >= 0 &&
    wlDailyRangeEndShape.width <= wlDailyRangeEndShape.inner + 1 &&
    wlDailyRangeCleared === true,
    JSON.stringify([wlDailyRangeShape, wlDailyRangeRead && wlDailyRangeRead.urls,
      wlDailyRangeCsv, wlDailyRangeFile, wlDailyRangeApi,
      wlDailyRangeEndShape]).slice(0, 240));
  /* the queue button of the daily digest sends the typed account with its
     POST and then reads back with the same account filter: the account is in
     the request body and in the following GET, that account's row is shown
     with no error or overflow. */
  const wlDailyScopeShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlDailyScopeHook = await page.ev("(function(){if(!window.fetch)return false;" +
    "window.__wnqOrigFetch=window.fetch;window.__wnqCalls=[];" +
    "window.fetch=function(u,o){var s=String(u);var m=String((o&&o.method)||'GET').toUpperCase();" +
    "var entry={url:s,method:m,body:(o&&o.body)?String(o.body):'',status:0,done:false};" +
    "if(s.indexOf('/api/watch-daily')===0){window.__wnqCalls.push(entry);}" +
    "var p=window.__wnqOrigFetch(u,o);" +
    "if(s.indexOf('/api/watch-daily')===0){p.then(function(r){entry.status=r.status;entry.done=true;}," +
    "function(){entry.done=true;});}" +
    "return p;};return true;})()");
  if (wlDailyScopeHook && wlDailyAccount.length > 0) {
    await page.setValue("#wnAccountIn", wlDailyAccount);
    await page.setValue("#wnFromIn", "");
    await page.setValue("#wnToIn", "");
    await page.click("[data-room-act='wn-queue']");
  }
  const wlDailyScopeQueued = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlDailyOut');var calls=window.__wnqCalls||[];" +
    "var post=calls.filter(function(c){return c.method==='POST';})[0]||null;" +
    "var get=calls.filter(function(c){return c.method==='GET'&&" +
    "String(c.url).indexOf('/api/watch-daily?account=')===0;})[0]||null;" +
    "return v!==null && out!==null && v.querySelector('.err')===null && " +
    "post!==null && post.done===true && post.status===200 && " +
    "get!==null && get.done===true && get.status===200 && " +
    "out.querySelectorAll('table tbody tr').length>=1;})()", 8000);
  await wait(200);
  const wlDailyScopeRead = await page.ev("(function(){var calls=(window.__wnqCalls||[]).slice();" +
    "var post=calls.filter(function(c){return c.method==='POST';})[0]||null;" +
    "var get=calls.filter(function(c){return c.method==='GET'&&" +
    "String(c.url).indexOf('/api/watch-daily?account=')===0;})[0]||null;" +
    "var out=document.getElementById('wlDailyOut');var v=document.getElementById('view');" +
    "var t=out?String(out.textContent||''):'';" +
    "var res={postBody:post?post.body:'',postStatus:post?post.status:0," +
    "getUrl:get?get.url:'',getStatus:get?get.status:0," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "account:t.indexOf(" + JSON.stringify(wlDailyAccount) + ")>=0," +
    "hasAt:t.indexOf('@')>=0,hasReq:t.indexOf('REQ-')>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};" +
    "if(window.__wnqOrigFetch)window.fetch=window.__wnqOrigFetch;" +
    "return res;})()");
  const wlDailyScopePostAccount = (function () {
    try {
      return String((JSON.parse(wlDailyScopeRead.postBody) || {}).account || "");
    } catch (err) { return ""; }
  })();
  if (wlDailyScopeHook) await page.setValue("#wnAccountIn", "");
  ok(label + ": the watch panel's daily digest queue button sends the typed account with its POST and reads back the same account filter, showing that account's row with no error or overflow",
    wlDailyScopeHook === true && wlDailyScopeQueued === true &&
    wlDailyScopeShape && wlDailyScopeShape.err === "" &&
    wlDailyScopeShape.width <= wlDailyScopeShape.inner + 1 &&
    wlDailyScopeRead && wlDailyScopeRead.postStatus === 200 &&
    wlDailyScopeRead.getStatus === 200 &&
    wlDailyScopePostAccount === wlDailyAccount &&
    wlDailyScopeRead.getUrl === "/api/watch-daily?account=" +
      encodeURIComponent(wlDailyAccount) &&
    wlDailyScopeRead.err === "" && wlDailyScopeRead.rows >= 1 &&
    wlDailyScopeRead.account === true &&
    wlDailyScopeRead.hasAt === false && wlDailyScopeRead.hasReq === false &&
    wlDailyScopeRead.width <= wlDailyScopeRead.inner + 1,
    JSON.stringify([wlDailyScopeShape, wlDailyScopeRead]).slice(0, 240));
  /* the removed markets archive on the watch panel: the setup adds a watched
     market with a note and takes it off with a reason; the panel's form reads
     GET /api/watch-archive with the account and the two days and shows the
     row with country, path, note, removal time, reason and account; an
     account with no rows shows the empty line; the CSV button asks the same
     filter with format=csv; an invalid day shows the server's line and no
     overflow. Each viewport uses its own country. */
  const wlArchiveCountry = viewport.name === "phone" ? "PL" : "AT";
  const wlArchiveDay = new Date().toISOString().slice(0, 10);
  const wlArchiveNote = "archive panel note";
  const wlArchiveReason = "the archive panel check";
  const wlArchiveReady = await page.waitFor(
    "document.getElementById('wlArchiveForm') !== null && " +
    "document.getElementById('wlArchiveAccountIn') !== null && " +
    "document.getElementById('wlArchiveFromIn') !== null && " +
    "document.getElementById('wlArchiveToIn') !== null && " +
    "document.getElementById('wlArchiveOut') !== null && " +
    "document.querySelector(\"[data-wacsv]\") !== null", 8000);
  const wlArchiveSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlArchiveCountry) + ";var day=" + JSON.stringify(wlArchiveDay) +
    ";var note=" + JSON.stringify(wlArchiveNote) +
    ";var reason=" + JSON.stringify(wlArchiveReason) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:'service'})});" +
    "var ad=await a.json();var id=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var n=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:id,note:note})});" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'remove',id:id,reason:reason})});" +
    "var g=await fetch('/api/watch-archive?account='+encodeURIComponent(by)+" +
    "'&from='+day+'&to='+day,{headers:{'Accept':'application/json'}});" +
    "var gd=await g.json();var rows=(gd&&gd.rows)||[];" +
    "var one=rows.filter(function(x){return x&&x.country===c&&" +
    "x.path==='service'&&x.note===note&&x.reason===reason;})[0]||null;" +
    "var k=await fetch('/api/watch-archive?format=csv&account='+encodeURIComponent(by)+" +
    "'&from='+day+'&to='+day,{headers:{'Accept':'application/json'}});" +
    "var kt=await k.text();" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),note:n.status,remove:r.status," +
    "by:by,get:g.status,getOk:Boolean(gd&&gd.ok),rows:rows.length,one:one," +
    "csv:k.status,csvRows:String(k.headers.get('x-irx-rows')||'')," +
    "csvHeader:kt.indexOf('country,path,note,removedAt,reason,account')>=0," +
    "csvRow:kt.indexOf(','+reason+','+by)>=0};})()");
  const wlArchiveBy = String((wlArchiveSetup && wlArchiveSetup.by) || "");
  const wlArchiveAt = wlArchiveSetup && wlArchiveSetup.one &&
    wlArchiveSetup.one.removedAt
    ? new Date(Number(wlArchiveSetup.one.removedAt)).toISOString()
      .slice(0, 16).replace("T", " ")
    : "";
  if (wlArchiveReady) await page.fillAndSubmit("#wlArchiveForm", {
    wlArchiveAccountIn: wlArchiveBy, wlArchiveFromIn: wlArchiveDay,
    wlArchiveToIn: wlArchiveDay });
  const wlArchiveShown = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "if(!out)return false;var t=out.textContent||'';" +
    "return out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveCountry) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveNote) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveReason) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveBy) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveAt) + ")>=0;})()", 8000);
  const wlArchiveShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var out=v?v.querySelector('#wlArchiveOut'):null;" +
    "var btn=document.querySelector(\"[data-wacsv]\");" +
    "var t=out?String(out.textContent||''):'';" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "head:out?Array.prototype.map.call(out.querySelectorAll('table thead th')," +
    "function(x){return String(x.textContent||'');}).join('|'):''," +
    "button:Boolean(btn),label:String(btn?btn.textContent:'')," +
    "country:t.indexOf(" + JSON.stringify(wlArchiveCountry) + ")>=0," +
    "note:t.indexOf(" + JSON.stringify(wlArchiveNote) + ")>=0," +
    "reason:t.indexOf(" + JSON.stringify(wlArchiveReason) + ")>=0," +
    "account:t.indexOf(" + JSON.stringify(wlArchiveBy) + ")>=0," +
    "at:t.indexOf(" + JSON.stringify(wlArchiveAt) + ")>=0," +
    "path:t.indexOf('Service')>=0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlArchiveReady) await page.fillAndSubmit("#wlArchiveForm", {
    wlArchiveAccountIn: "USR-NOBODY", wlArchiveFromIn: wlArchiveDay,
    wlArchiveToIn: wlArchiveDay });
  const wlArchiveEmpty = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "if(!out)return false;var e=out.querySelector('.empty');" +
    "return e!==null && String(e.textContent||'').indexOf(" +
    JSON.stringify("No removed market is in the archive for this filter.") + ")>=0;})()", 8000);
  if (wlArchiveReady) {
    await page.setValue("#wlArchiveAccountIn", wlArchiveBy);
    await page.setValue("#wlArchiveFromIn", wlArchiveDay);
    await page.setValue("#wlArchiveToIn", wlArchiveDay);
  }
  const wlArchiveCsvClick = await page.ev("(function(){var b=document.querySelector(\"[data-wacsv]\");" +
    "if(!b)return false;" +
    "window.__waOrigFetch=window.fetch;" +
    "window.__waOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__waUrls=[];window.__waDownloads=[];" +
    "window.fetch=function(u,o){window.__waUrls.push(String(u));return window.__waOrigFetch(u,o);};" +
    "HTMLAnchorElement.prototype.click=function(){window.__waDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlArchiveCsvWait = await page.waitFor("window.__waUrls && window.__waUrls.length >= 1 && " +
    "window.__waDownloads && window.__waDownloads.length >= 1", 8000);
  const wlArchiveCsvUrl = await page.ev("(function(){" +
    "var out={url:String((window.__waUrls||[])[0]||'')," +
    "download:String((window.__waDownloads||[])[0]||'')};" +
    "if(window.__waOrigFetch)window.fetch=window.__waOrigFetch;" +
    "if(window.__waOrigClick)HTMLAnchorElement.prototype.click=window.__waOrigClick;" +
    "return out;})()");
  const wlArchiveErrBase = page.errors.length;
  if (wlArchiveReady) await page.fillAndSubmit("#wlArchiveForm", {
    wlArchiveAccountIn: "", wlArchiveFromIn: "2026-02-30", wlArchiveToIn: "" });
  const wlArchiveErrShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;" +
    "return e!==null && String(e.textContent||'').indexOf('from is a real day')>=0;})()", 8000);
  await wait(200);
  const wlArchiveErrShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var e=v?v.querySelector('.err'):null;" +
    "return {text:e?String(e.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  page.errors.length = wlArchiveErrBase;
  if (wlArchiveReady) await page.fillAndSubmit("#wlArchiveForm", {
    wlArchiveAccountIn: "USR-NOBODY", wlArchiveFromIn: wlArchiveDay,
    wlArchiveToIn: wlArchiveDay });
  const wlArchiveCleared = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "var out=document.getElementById('wlArchiveOut');" +
    "return v!==null && v.querySelector('.err')===null && " +
    "out!==null && out.querySelector('.empty')!==null;})()", 8000);
  ok(label + ": the watch panel's archive reads the removed markets from the server with the form's account and days, shows the rows and the empty state, the CSV button asks the same filter with format=csv, and an invalid day shows the server's line with no overflow",
    wlArchiveReady === true && wlArchiveSetup &&
    wlArchiveSetup.add === 200 && wlArchiveSetup.addOk === true &&
    wlArchiveSetup.note === 200 && wlArchiveSetup.remove === 200 &&
    wlArchiveSetup.by.length > 0 && wlArchiveSetup.get === 200 &&
    wlArchiveSetup.getOk === true && wlArchiveSetup.rows >= 1 &&
    wlArchiveSetup.one && wlArchiveSetup.one.country === wlArchiveCountry &&
    wlArchiveSetup.one.path === "service" &&
    wlArchiveSetup.one.note === wlArchiveNote &&
    wlArchiveSetup.one.reason === wlArchiveReason &&
    wlArchiveSetup.one.account === wlArchiveBy &&
    wlArchiveSetup.one.removedAt > 0 && wlArchiveAt.length > 0 &&
    wlArchiveSetup.csv === 200 &&
    wlArchiveSetup.csvRows === String(wlArchiveSetup.rows) &&
    wlArchiveSetup.csvHeader === true && wlArchiveSetup.csvRow === true &&
    wlArchiveShown === true && wlArchiveShape &&
    wlArchiveShape.err === "" && wlArchiveShape.rows >= 1 &&
    wlArchiveShape.head.indexOf("Country") >= 0 &&
    wlArchiveShape.head.indexOf("Trade path") >= 0 &&
    wlArchiveShape.head.indexOf("Note") >= 0 &&
    wlArchiveShape.head.indexOf("Removed at") >= 0 &&
    wlArchiveShape.head.indexOf("Reason") >= 0 &&
    wlArchiveShape.head.indexOf("Account") >= 0 &&
    wlArchiveShape.button === true &&
    wlArchiveShape.label.indexOf("Download the CSV") >= 0 &&
    wlArchiveShape.country === true && wlArchiveShape.note === true &&
    wlArchiveShape.reason === true && wlArchiveShape.account === true &&
    wlArchiveShape.at === true && wlArchiveShape.path === true &&
    wlArchiveShape.width <= wlArchiveShape.inner + 1 &&
    wlArchiveEmpty === true &&
    wlArchiveCsvClick === true && wlArchiveCsvWait === true &&
    wlArchiveCsvUrl && wlArchiveCsvUrl.url.indexOf("/api/watch-archive") === 0 &&
    wlArchiveCsvUrl.url.indexOf("format=csv") >= 0 &&
    wlArchiveCsvUrl.url.indexOf("account=" + encodeURIComponent(wlArchiveBy)) >= 0 &&
    wlArchiveCsvUrl.url.indexOf("from=" + wlArchiveDay) >= 0 &&
    wlArchiveCsvUrl.url.indexOf("to=" + wlArchiveDay) >= 0 &&
    wlArchiveCsvUrl.download === "irx-watch-archive.csv" &&
    wlArchiveErrShown === true && wlArchiveErrShape &&
    wlArchiveErrShape.text.indexOf("from is a real day") >= 0 &&
    wlArchiveErrShape.width <= wlArchiveErrShape.inner + 1 &&
    wlArchiveCleared === true,
    JSON.stringify([wlArchiveSetup, wlArchiveShape, wlArchiveCsvUrl,
      wlArchiveErrShape]).slice(0, 240));
  /* the archive panel's country and path filters beside the account and days:
     a removed market of this viewport is archived; the form reads with its
     country and path and shows the row and the request URL holds both; a
     different path shows the empty state; the CSV button asks the same filters
     with format=csv and the file carries the matching row; the two fields are
     cleared afterwards. Each viewport uses its own country. */
  const wlArchiveFilterReady = await page.waitFor(
    "document.getElementById('wlArchiveCountryIn') !== null && " +
    "document.getElementById('wlArchivePathIn') !== null && " +
    "document.getElementById('wlArchiveAccountIn') !== null && " +
    "document.getElementById('wlArchiveFromIn') !== null && " +
    "document.getElementById('wlArchiveToIn') !== null", 8000);
  const wlArchiveFilterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var f=document.getElementById('wlArchiveForm');" +
    "var c=document.getElementById('wlArchiveCountryIn');" +
    "var p=document.getElementById('wlArchivePathIn');" +
    "var a=document.getElementById('wlArchiveAccountIn');" +
    "var fr=document.getElementById('wlArchiveFromIn');" +
    "var to=document.getElementById('wlArchiveToIn');" +
    "return {ready:Boolean(f&&c&&p&&a&&fr&&to&&f.contains(c)&&f.contains(p))," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlArchiveFilterHook = await page.ev("(function(){var f=document.getElementById('wlArchiveForm');" +
    "if(!f)return false;window.__wafOrigFetch=window.fetch;window.__wafUrls=[];" +
    "window.fetch=function(u,o){window.__wafUrls.push(String(u));" +
    "return window.__wafOrigFetch(u,o);};return true;})()");
  if (wlArchiveFilterReady && wlArchiveFilterHook) {
    await page.fillAndSubmit("#wlArchiveForm", {
      wlArchiveAccountIn: wlArchiveBy, wlArchiveCountryIn: wlArchiveCountry,
      wlArchivePathIn: "service", wlArchiveFromIn: wlArchiveDay,
      wlArchiveToIn: wlArchiveDay });
  }
  const wlArchiveFilterShown = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "if(!out)return false;var country=" + JSON.stringify(wlArchiveCountry) + ";" +
    "var rows=out.querySelectorAll('table tbody tr');if(rows.length<1)return false;" +
    "for(var i=0;i<rows.length;i++){var tds=rows[i].querySelectorAll('td');" +
    "if(!(tds[0]&&String(tds[0].textContent||'')===country && " +
    "tds[1]&&String(tds[1].textContent||'').indexOf('Service')>=0))return false;}" +
    "return String(out.textContent||'').indexOf(" +
    JSON.stringify(wlArchiveNote) + ")>=0;})()", 8000);
  const wlArchiveFilterRead = await page.ev("(function(){" +
    "var urls=(window.__wafUrls||[]).filter(function(u){return String(u).indexOf('/api/watch-archive?')===0;});" +
    "var url=String(urls[0]||'');" +
    "if(window.__wafOrigFetch)window.fetch=window.__wafOrigFetch;" +
    "var v=document.getElementById('view');var out=document.getElementById('wlArchiveOut');" +
    "return {url:url,err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlArchiveFilterReady) {
    await page.fillAndSubmit("#wlArchiveForm", {
      wlArchiveAccountIn: wlArchiveBy, wlArchiveCountryIn: wlArchiveCountry,
      wlArchivePathIn: "domestic", wlArchiveFromIn: wlArchiveDay,
      wlArchiveToIn: wlArchiveDay });
  }
  const wlArchiveFilterEmpty = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "var v=document.getElementById('view');return v!==null && " +
    "v.querySelector('.err')===null && out!==null && " +
    "out.querySelector('.empty')!==null;})()", 8000);
  if (wlArchiveFilterReady) {
    await page.setValue("#wlArchiveAccountIn", wlArchiveBy);
    await page.setValue("#wlArchiveCountryIn", wlArchiveCountry);
    await page.setValue("#wlArchivePathIn", "service");
    await page.setValue("#wlArchiveFromIn", wlArchiveDay);
    await page.setValue("#wlArchiveToIn", wlArchiveDay);
  }
  const wlArchiveFilterCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wacsv]\");if(!b)return false;" +
    "window.__wafCsvOrigFetch=window.fetch;" +
    "window.__wafCsvOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__wafCsvUrls=[];window.__wafCsvDownloads=[];" +
    "window.fetch=function(u,o){return window.__wafCsvOrigFetch(u,o).then(function(r){" +
    "window.__wafCsvUrls.push(String(u));return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__wafCsvDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlArchiveFilterCsvWait = await page.waitFor("window.__wafCsvUrls && window.__wafCsvUrls.length >= 1 && " +
    "window.__wafCsvDownloads && window.__wafCsvDownloads.length >= 1", 8000);
  const wlArchiveFilterCsvUrl = await page.ev("(function(){" +
    "var out={url:String((window.__wafCsvUrls||[])[0]||'')," +
    "download:String((window.__wafCsvDownloads||[])[0]||'')};" +
    "if(window.__wafCsvOrigFetch)window.fetch=window.__wafCsvOrigFetch;" +
    "if(window.__wafCsvOrigClick)HTMLAnchorElement.prototype.click=window.__wafCsvOrigClick;" +
    "return out;})()");
  const wlArchiveFilterFile = await page.ev("(async function(){var url='/api/watch-archive?format=csv&account='+" +
    "encodeURIComponent(" + JSON.stringify(wlArchiveBy) + ")+'&country='+" +
    "encodeURIComponent(" + JSON.stringify(wlArchiveCountry) + ")+'&path=service&from='+" +
    "encodeURIComponent(" + JSON.stringify(wlArchiveDay) + ")+'&to='+" +
    "encodeURIComponent(" + JSON.stringify(wlArchiveDay) + ");" +
    "var r=await fetch(url,{headers:{'Accept':'application/json'}});var t=await r.text();" +
    "return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('country,path,note,removedAt,reason,account')===0," +
    "row:t.indexOf(" + JSON.stringify(wlArchiveCountry) + "+',service,')>=0," +
    "note:t.indexOf(" + JSON.stringify(wlArchiveNote) + ")>=0," +
    "reason:t.indexOf(" + JSON.stringify(wlArchiveReason) + ")>=0};})()");
  if (wlArchiveFilterReady) {
    await page.setValue("#wlArchiveCountryIn", "");
    await page.setValue("#wlArchivePathIn", "");
  }
  ok(label + ": the archive panel's country and path filters sit with the account and days, the read and CSV requests carry both and the CSV file carries only the matching rows, another path shows the empty state, and the fields are cleared afterwards",
    wlArchiveFilterReady === true && wlArchiveFilterShape &&
    wlArchiveFilterShape.ready === true && wlArchiveFilterShape.err === "" &&
    wlArchiveFilterShape.width <= wlArchiveFilterShape.inner + 1 &&
    wlArchiveFilterHook === true && wlArchiveFilterShown === true &&
    wlArchiveFilterRead && wlArchiveFilterRead.err === "" &&
    wlArchiveFilterRead.rows >= 1 &&
    wlArchiveFilterRead.width <= wlArchiveFilterRead.inner + 1 &&
    wlArchiveFilterRead.url.indexOf("/api/watch-archive?") === 0 &&
    wlArchiveFilterRead.url.indexOf("account=" + encodeURIComponent(wlArchiveBy)) >= 0 &&
    wlArchiveFilterRead.url.indexOf("country=" + encodeURIComponent(wlArchiveCountry)) >= 0 &&
    wlArchiveFilterRead.url.indexOf("path=service") >= 0 &&
    wlArchiveFilterRead.url.indexOf("from=" + wlArchiveDay) >= 0 &&
    wlArchiveFilterRead.url.indexOf("to=" + wlArchiveDay) >= 0 &&
    wlArchiveFilterEmpty === true &&
    wlArchiveFilterCsvClick === true && wlArchiveFilterCsvWait === true &&
    wlArchiveFilterCsvUrl &&
    wlArchiveFilterCsvUrl.url.indexOf("/api/watch-archive?") === 0 &&
    wlArchiveFilterCsvUrl.url.indexOf("format=csv") >= 0 &&
    wlArchiveFilterCsvUrl.url.indexOf("country=" + encodeURIComponent(wlArchiveCountry)) >= 0 &&
    wlArchiveFilterCsvUrl.url.indexOf("path=service") >= 0 &&
    wlArchiveFilterCsvUrl.url.indexOf("account=" + encodeURIComponent(wlArchiveBy)) >= 0 &&
    wlArchiveFilterCsvUrl.download === "irx-watch-archive.csv" &&
    wlArchiveFilterFile && wlArchiveFilterFile.status === 200 &&
    wlArchiveFilterFile.type.indexOf("text/csv") === 0 &&
    wlArchiveFilterFile.head === true &&
    Number(wlArchiveFilterFile.rows) >= 1 &&
    wlArchiveFilterFile.row === true && wlArchiveFilterFile.note === true &&
    wlArchiveFilterFile.reason === true,
    JSON.stringify([wlArchiveFilterShape, wlArchiveFilterRead,
      wlArchiveFilterCsvUrl, wlArchiveFilterFile]).slice(0, 240));
  /* the archive panel's search input beside the other filters: a removed
     market of this viewport is archived; the form reads with its search text
     and shows the row and the request URL holds q with the other filters; a
     text that matches nothing shows the empty state; the CSV button asks the
     same filter with format=csv and the file carries the matching row; the
     search field is cleared afterwards. Each viewport uses its own country. */
  const wlArchiveSearchReady = await page.waitFor(
    "document.getElementById('wlArchiveSearchIn') !== null && " +
    "document.getElementById('wlArchiveForm') !== null", 8000);
  const wlArchiveSearchShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var f=document.getElementById('wlArchiveForm');" +
    "var q=document.getElementById('wlArchiveSearchIn');" +
    "var a=document.getElementById('wlArchiveAccountIn');" +
    "return {input:Boolean(q&&f&&f.contains(q))," +
    "afterAccount:Boolean(a&&q&&(a.compareDocumentPosition(q)&4)!==0)," +
    "label:Boolean(q&&q.parentNode&&String(q.parentNode.textContent||'').indexOf('Search note, country or path')>=0)," +
    "err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlArchiveSearchHook = await page.ev("(function(){var f=document.getElementById('wlArchiveForm');" +
    "if(!f)return false;window.__waqOrigFetch=window.fetch;window.__waqUrls=[];" +
    "window.fetch=function(u,o){window.__waqUrls.push(String(u));" +
    "return window.__waqOrigFetch(u,o);};return true;})()");
  if (wlArchiveSearchReady && wlArchiveSearchHook) {
    await page.fillAndSubmit("#wlArchiveForm", {
      wlArchiveAccountIn: wlArchiveBy, wlArchiveCountryIn: wlArchiveCountry,
      wlArchivePathIn: "service", wlArchiveSearchIn: "archive panel",
      wlArchiveFromIn: wlArchiveDay, wlArchiveToIn: wlArchiveDay });
  }
  const wlArchiveSearchShown = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "if(!out)return false;var t=String(out.textContent||'');" +
    "return out.querySelectorAll('table tbody tr').length>=1 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveCountry) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveNote) + ")>=0 && " +
    "t.indexOf(" + JSON.stringify(wlArchiveReason) + ")>=0;})()", 8000);
  const wlArchiveSearchRead = await page.ev("(function(){" +
    "var urls=(window.__waqUrls||[]).filter(function(u){return String(u).indexOf('/api/watch-archive?')===0;});" +
    "var url=String(urls[0]||'');" +
    "if(window.__waqOrigFetch)window.fetch=window.__waqOrigFetch;" +
    "var v=document.getElementById('view');var out=document.getElementById('wlArchiveOut');" +
    "return {url:url,err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "rows:out?out.querySelectorAll('table tbody tr').length:0," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlArchiveSearchReady) {
    await page.fillAndSubmit("#wlArchiveForm", {
      wlArchiveAccountIn: wlArchiveBy, wlArchiveCountryIn: wlArchiveCountry,
      wlArchivePathIn: "service", wlArchiveSearchIn: "zzz-no-match",
      wlArchiveFromIn: wlArchiveDay, wlArchiveToIn: wlArchiveDay });
  }
  const wlArchiveSearchEmpty = await page.waitFor("(function(){var out=document.getElementById('wlArchiveOut');" +
    "var v=document.getElementById('view');return v!==null && " +
    "v.querySelector('.err')===null && out!==null && " +
    "out.querySelector('.empty')!==null;})()", 8000);
  if (wlArchiveSearchReady) {
    await page.setValue("#wlArchiveAccountIn", wlArchiveBy);
    await page.setValue("#wlArchiveCountryIn", wlArchiveCountry);
    await page.setValue("#wlArchivePathIn", "service");
    await page.setValue("#wlArchiveSearchIn", "archive panel");
    await page.setValue("#wlArchiveFromIn", wlArchiveDay);
    await page.setValue("#wlArchiveToIn", wlArchiveDay);
  }
  const wlArchiveSearchCsvClick = await page.ev("(function(){" +
    "var b=document.querySelector(\"[data-wacsv]\");if(!b)return false;" +
    "window.__waqCsvOrigFetch=window.fetch;" +
    "window.__waqCsvOrigClick=HTMLAnchorElement.prototype.click;" +
    "window.__waqCsvUrls=[];window.__waqCsvDownloads=[];" +
    "window.fetch=function(u,o){return window.__waqCsvOrigFetch(u,o).then(function(r){" +
    "window.__waqCsvUrls.push(String(u));return r;});};" +
    "HTMLAnchorElement.prototype.click=function(){window.__waqCsvDownloads.push(String(this.download||''));};" +
    "b.click();return true;})()");
  const wlArchiveSearchCsvWait = await page.waitFor("window.__waqCsvUrls && window.__waqCsvUrls.length >= 1 && " +
    "window.__waqCsvDownloads && window.__waqCsvDownloads.length >= 1", 8000);
  const wlArchiveSearchCsvUrl = await page.ev("(function(){" +
    "var out={url:String((window.__waqCsvUrls||[])[0]||'')," +
    "download:String((window.__waqCsvDownloads||[])[0]||'')};" +
    "if(window.__waqCsvOrigFetch)window.fetch=window.__waqCsvOrigFetch;" +
    "if(window.__waqCsvOrigClick)HTMLAnchorElement.prototype.click=window.__waqCsvOrigClick;" +
    "return out;})()");
  const wlArchiveSearchFile = await page.ev("(async function(){var u=" +
    JSON.stringify(wlArchiveSearchCsvUrl && wlArchiveSearchCsvUrl.url) +
    ";if(!u)return {status:0};var r=await fetch(u,{headers:{'Accept':'application/json'}});" +
    "var t=await r.text();return {status:r.status,rows:String(r.headers.get('x-irx-rows')||'')," +
    "type:String(r.headers.get('content-type')||'')," +
    "head:t.indexOf('country,path,note,removedAt,reason,account')===0," +
    "row:t.indexOf(" + JSON.stringify(wlArchiveCountry + ",service,") + ")>=0," +
    "note:t.indexOf(" + JSON.stringify(wlArchiveNote) + ")>=0," +
    "reason:t.indexOf(" + JSON.stringify(wlArchiveReason) + ")>=0};})()");
  if (wlArchiveSearchReady) {
    await page.setValue("#wlArchiveCountryIn", "");
    await page.setValue("#wlArchivePathIn", "");
    await page.setValue("#wlArchiveSearchIn", "");
  }
  ok(label + ": the archive panel's search input sits with the other filters, the read and CSV requests carry q with the account and country and path and days, a text that matches nothing shows the empty state, and the CSV file carries the matching row",
    wlArchiveSearchReady === true && wlArchiveSearchShape &&
    wlArchiveSearchShape.input === true &&
    wlArchiveSearchShape.afterAccount === true &&
    wlArchiveSearchShape.label === true && wlArchiveSearchShape.err === "" &&
    wlArchiveSearchShape.width <= wlArchiveSearchShape.inner + 1 &&
    wlArchiveSearchHook === true && wlArchiveSearchShown === true &&
    wlArchiveSearchRead && wlArchiveSearchRead.err === "" &&
    wlArchiveSearchRead.rows >= 1 &&
    wlArchiveSearchRead.width <= wlArchiveSearchRead.inner + 1 &&
    wlArchiveSearchRead.url.indexOf("/api/watch-archive?") === 0 &&
    wlArchiveSearchRead.url.indexOf("account=" + encodeURIComponent(wlArchiveBy)) >= 0 &&
    wlArchiveSearchRead.url.indexOf("country=" + encodeURIComponent(wlArchiveCountry)) >= 0 &&
    wlArchiveSearchRead.url.indexOf("path=service") >= 0 &&
    wlArchiveSearchRead.url.indexOf("q=" + encodeURIComponent("archive panel")) >= 0 &&
    wlArchiveSearchEmpty === true &&
    wlArchiveSearchCsvClick === true && wlArchiveSearchCsvWait === true &&
    wlArchiveSearchCsvUrl &&
    wlArchiveSearchCsvUrl.url.indexOf("/api/watch-archive?") === 0 &&
    wlArchiveSearchCsvUrl.url.indexOf("format=csv") >= 0 &&
    wlArchiveSearchCsvUrl.url.indexOf("q=" + encodeURIComponent("archive panel")) >= 0 &&
    wlArchiveSearchCsvUrl.url.indexOf("country=" + encodeURIComponent(wlArchiveCountry)) >= 0 &&
    wlArchiveSearchCsvUrl.url.indexOf("path=service") >= 0 &&
    wlArchiveSearchCsvUrl.download === "irx-watch-archive.csv" &&
    wlArchiveSearchFile && wlArchiveSearchFile.status === 200 &&
    wlArchiveSearchFile.type.indexOf("text/csv") === 0 &&
    wlArchiveSearchFile.head === true &&
    Number(wlArchiveSearchFile.rows) >= 1 &&
    wlArchiveSearchFile.row === true && wlArchiveSearchFile.note === true &&
    wlArchiveSearchFile.reason === true,
    JSON.stringify([wlArchiveSearchShape, wlArchiveSearchRead,
      wlArchiveSearchCsvUrl, wlArchiveSearchFile]).slice(0, 240));
  /* the archive panel's restore-all button beside the account filter: a
     removed market of this viewport is archived, the account filter is set to
     its account and the button posts restore-account; the server brings the
     archived markets of that account back to the watch list, the panel reads
     the watch list and the archive again with no error and no overflow, the
     archive row stays, and the account is cleared afterwards. Each viewport
     uses its own country and path. */
  const wlBulkCountry = viewport.name === "phone" ? "IS" : "NO";
  const wlBulkPath = viewport.name === "phone" ? "service" : "domestic";
  const wlBulkDay = new Date().toISOString().slice(0, 10);
  const wlBulkNote = "bulk archive panel note " + viewport.name;
  const wlBulkReason = "the bulk archive panel check " + viewport.name;
  const wlBulkSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlBulkCountry) + ";var p=" + JSON.stringify(wlBulkPath) +
    ";var note=" + JSON.stringify(wlBulkNote) + ";var reason=" +
    JSON.stringify(wlBulkReason) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:p})});" +
    "var ad=await a.json();var id=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var n=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:id,note:note})});" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'remove',id:id,reason:reason})});" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),note:n.status," +
    "remove:r.status,id:id,by:by};})()");
  const wlBulkBy = String((wlBulkSetup && wlBulkSetup.by) || "");
  const wlBulkButtonReady = await page.waitFor(
    "document.querySelector(\"[data-room-act='wl-restore-account']\") !== null && " +
    "document.getElementById('wlArchiveAccountIn') !== null", 8000);
  if (wlBulkButtonReady && wlBulkBy.length > 0) {
    await page.setValue("#wlArchiveAccountIn", wlBulkBy);
    await page.setValue("#wlArchiveFromIn", wlBulkDay);
    await page.setValue("#wlArchiveToIn", wlBulkDay);
  }
  const wlBulkShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wlArchiveForm');" +
    "var acc=document.getElementById('wlArchiveAccountIn');" +
    "var b=document.querySelector(\"[data-room-act='wl-restore-account']\");" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "button:Boolean(b),inForm:Boolean(form&&b&&form.contains(b))," +
    "afterAccount:Boolean(acc&&b&&(acc.compareDocumentPosition(b)&4)!==0)," +
    "label:b?String(b.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  if (wlBulkButtonReady && wlBulkBy.length > 0) {
    await page.click("[data-room-act='wl-restore-account']");
  }
  const wlBulkDom = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var arc=document.getElementById('wlArchiveOut');if(!out||!arc)return false;" +
    "var rows=out.querySelectorAll('table tbody tr');var found=false;" +
    "for(var i=0;i<rows.length;i++){var b=rows[i].querySelector('td b');" +
    "if(b&&String(b.textContent||'')===" + JSON.stringify(wlBulkCountry) +
    "){found=true;break;}}" +
    "return found && String(arc.textContent||'').indexOf(" +
    JSON.stringify(wlBulkNote) + ")>=0 && String(arc.textContent||'').indexOf(" +
    JSON.stringify(wlBulkReason) + ")>=0;})()", 8000);
  await wait(150);
  const wlBulkState = await page.ev("(async function(){var c=" +
    JSON.stringify(wlBulkCountry) + ";var p=" + JSON.stringify(wlBulkPath) +
    ";var by=" + JSON.stringify(wlBulkBy) + ";var day=" +
    JSON.stringify(wlBulkDay) + ";" +
    "var g=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var gd=await g.json();var rows=(gd&&gd.watches)||[];" +
    "var mine=rows.filter(function(x){return x&&x.country===c&&x.path===p;})[0]||null;" +
    "var a=await fetch('/api/watch-archive?account='+encodeURIComponent(by) +" +
    "'&from='+day+'&to='+day,{headers:{'Accept':'application/json'}});" +
    "var ad=await a.json();var arc=(ad&&ad.rows)||[];" +
    "var still=arc.some(function(x){return x&&x.country===c&&x.path===p&&" +
    "x.note===" + JSON.stringify(wlBulkNote) + "&&x.reason===" +
    JSON.stringify(wlBulkReason) + "&&x.account===by;});" +
    "return {get:g.status,ok:Boolean(gd&&gd.ok)," +
    "mine:mine?{note:mine.note,by:mine.by,previous:Boolean(mine.previous&&mine.previous.at)}:null," +
    "archive:a.status,still:still};})()");
  const wlBulkAfterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlBulkClean = await page.ev("(async function(){var by=" +
    JSON.stringify(wlBulkBy) + ";var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'clear',accountId:by," +
    "reason:'the bulk archive panel check is done'})});" +
    "var d=await r.json();return {status:r.status,ok:Boolean(d&&d.ok)," +
    "removed:Number((d&&d.removed)||0)};})()");
  ok(label + ": the archive panel's restore-all button sits by the account filter, posts restore-account for the typed account, brings the archived market back with its note and account, reads the watch list and the archive again with no error or overflow, keeps the archive row and clears afterwards",
    wlBulkButtonReady === true && wlBulkSetup &&
    wlBulkSetup.add === 200 && wlBulkSetup.addOk === true &&
    wlBulkSetup.note === 200 && wlBulkSetup.remove === 200 &&
    wlBulkBy.length > 0 && wlBulkShape && wlBulkShape.err === "" &&
    wlBulkShape.button === true && wlBulkShape.inForm === true &&
    wlBulkShape.afterAccount === true &&
    wlBulkShape.label.indexOf("Restore all for this account") >= 0 &&
    wlBulkShape.width <= wlBulkShape.inner + 1 &&
    wlBulkDom === true && wlBulkState && wlBulkState.get === 200 &&
    wlBulkState.ok === true && wlBulkState.mine &&
    wlBulkState.mine.note === wlBulkNote &&
    wlBulkState.mine.by === wlBulkBy &&
    wlBulkState.mine.previous === true &&
    wlBulkState.archive === 200 && wlBulkState.still === true &&
    wlBulkAfterShape && wlBulkAfterShape.err === "" &&
    wlBulkAfterShape.width <= wlBulkAfterShape.inner + 1 &&
    wlBulkClean && wlBulkClean.status === 200 && wlBulkClean.ok === true &&
    wlBulkClean.removed >= 1,
    JSON.stringify([wlBulkSetup, wlBulkShape, wlBulkState,
      wlBulkClean]).slice(0, 240));
  /* the archive panel's button to restore the current filters: a removed
     market of this viewport is archived, the archive form is set to its
     account and country and path and day, and the button posts restore-filter;
     the server brings the archived market back to the watch list, the panel
     reads the watch list and the archive again with no error and no overflow,
     the archive row stays, and the account is cleared afterwards. Each
     viewport uses its own country and path. */
  const wlFiltCountry = viewport.name === "phone" ? "AD" : "LI";
  const wlFiltPath = viewport.name === "phone" ? "export" : "import";
  const wlFiltDay = new Date().toISOString().slice(0, 10);
  const wlFiltNote = "filter archive panel note " + viewport.name;
  const wlFiltReason = "the filter archive panel check " + viewport.name;
  const wlFiltSetup = await page.ev("(async function(){var c=" +
    JSON.stringify(wlFiltCountry) + ";var p=" + JSON.stringify(wlFiltPath) +
    ";var note=" + JSON.stringify(wlFiltNote) + ";var reason=" +
    JSON.stringify(wlFiltReason) + ";" +
    "var h={'content-type':'application/json','x-irx-csrf':'1'};" +
    "var a=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'add',country:c,path:p})});" +
    "var ad=await a.json();var id=String((ad&&ad.watch&&ad.watch.id)||'');" +
    "var by=String((ad&&ad.watch&&ad.watch.by)||'');" +
    "var n=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'note',id:id,note:note})});" +
    "var r=await fetch('/api/watchlist',{method:'POST',headers:h," +
    "body:JSON.stringify({action:'remove',id:id,reason:reason})});" +
    "return {add:a.status,addOk:Boolean(ad&&ad.ok),note:n.status," +
    "remove:r.status,id:id,by:by};})()");
  const wlFiltBy = String((wlFiltSetup && wlFiltSetup.by) || "");
  const wlFiltButtonReady = await page.waitFor(
    "document.querySelector(\"[data-room-act='wl-restore-filter']\") !== null && " +
    "document.getElementById('wlArchiveForm') !== null && " +
    "document.getElementById('wlArchiveCountryIn') !== null", 8000);
  if (wlFiltButtonReady && wlFiltBy.length > 0) {
    await page.setValue("#wlArchiveAccountIn", wlFiltBy);
    await page.setValue("#wlArchiveCountryIn", wlFiltCountry);
    await page.setValue("#wlArchivePathIn", wlFiltPath);
    await page.setValue("#wlArchiveSearchIn", "");
    await page.setValue("#wlArchiveFromIn", wlFiltDay);
    await page.setValue("#wlArchiveToIn", wlFiltDay);
  }
  const wlFiltShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "var form=document.getElementById('wlArchiveForm');" +
    "var q=document.getElementById('wlArchiveSearchIn');" +
    "var b=document.querySelector(\"[data-room-act='wl-restore-filter']\");" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "button:Boolean(b),inForm:Boolean(form&&b&&form.contains(b))," +
    "afterSearch:Boolean(q&&b&&(q.compareDocumentPosition(b)&4)!==0)," +
    "label:b?String(b.textContent||''):''," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlFiltHook = await page.ev("(function(){var b=document.querySelector(\"[data-room-act='wl-restore-filter']\");" +
    "if(!b)return false;window.__wfrOrigFetch=window.fetch;window.__wfrPosts=[];" +
    "window.fetch=function(u,o){if(String(u)==='/api/watch-archive'&&o&&" +
    "String(o.method||'').toUpperCase()==='POST'){" +
    "window.__wfrPosts.push({url:String(u),body:String(o.body||'')});}" +
    "return window.__wfrOrigFetch(u,o);};return true;})()");
  if (wlFiltButtonReady && wlFiltHook && wlFiltBy.length > 0) {
    await page.click("[data-room-act='wl-restore-filter']");
  }
  const wlFiltDom = await page.waitFor("(function(){var out=document.getElementById('wlOut');" +
    "var arc=document.getElementById('wlArchiveOut');if(!out||!arc)return false;" +
    "var rows=out.querySelectorAll('table tbody tr');var found=false;" +
    "for(var i=0;i<rows.length;i++){var b=rows[i].querySelector('td b');" +
    "if(b&&String(b.textContent||'')===" + JSON.stringify(wlFiltCountry) +
    "){found=true;break;}}" +
    "return found && String(arc.textContent||'').indexOf(" +
    JSON.stringify(wlFiltNote) + ")>=0 && String(arc.textContent||'').indexOf(" +
    JSON.stringify(wlFiltReason) + ")>=0;})()", 8000);
  await wait(150);
  const wlFiltState = await page.ev("(async function(){var c=" +
    JSON.stringify(wlFiltCountry) + ";var p=" + JSON.stringify(wlFiltPath) +
    ";var by=" + JSON.stringify(wlFiltBy) + ";var day=" +
    JSON.stringify(wlFiltDay) + ";" +
    "var posts=(window.__wfrPosts||[]).slice();" +
    "if(window.__wfrOrigFetch)window.fetch=window.__wfrOrigFetch;" +
    "var g=await fetch('/api/watchlist',{headers:{'Accept':'application/json'}});" +
    "var gd=await g.json();var rows=(gd&&gd.watches)||[];" +
    "var mine=rows.filter(function(x){return x&&x.country===c&&x.path===p;})[0]||null;" +
    "var a=await fetch('/api/watch-archive?account='+encodeURIComponent(by)+" +
    "'&from='+day+'&to='+day,{headers:{'Accept':'application/json'}});" +
    "var ad=await a.json();var arc=(ad&&ad.rows)||[];" +
    "var still=arc.some(function(x){return x&&x.country===c&&x.path===p&&" +
    "x.note===" + JSON.stringify(wlFiltNote) + "&&x.reason===" +
    JSON.stringify(wlFiltReason) + "&&x.account===by;});" +
    "var post=posts[0]||null;var body=null;" +
    "try{body=post?JSON.parse(post.body):null;}catch(e){body=null;}" +
    "return {count:posts.length,url:post?post.url:'',action:body&&body.action," +
    "account:body&&body.account,country:body&&body.country,path:body&&body.path," +
    "from:body&&body.from,to:body&&body.to,get:g.status,ok:Boolean(gd&&gd.ok)," +
    "mine:mine?{note:mine.note,by:mine.by,previous:Boolean(mine.previous&&mine.previous.at)}:null," +
    "archive:a.status,still:still};})()");
  const wlFiltAfterShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v&&v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  const wlFiltClean = await page.ev("(async function(){var by=" +
    JSON.stringify(wlFiltBy) + ";var r=await fetch('/api/watchlist'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({action:'clear',accountId:by," +
    "reason:'the filter archive panel check is done'})});" +
    "var d=await r.json();return {status:r.status,ok:Boolean(d&&d.ok)," +
    "removed:Number((d&&d.removed)||0)};})()");
  ok(label + ": the archive panel's restore-filters button sits in the archive form and posts restore-filter with the account, country, path and days, brings the archived market back with its note and account and a fresh previous reading, reads the watch list and the archive again with no error or overflow, keeps the archive row and clears afterwards",
    wlFiltButtonReady === true && wlFiltSetup &&
    wlFiltSetup.add === 200 && wlFiltSetup.addOk === true &&
    wlFiltSetup.note === 200 && wlFiltSetup.remove === 200 &&
    wlFiltBy.length > 0 && wlFiltShape && wlFiltShape.err === "" &&
    wlFiltShape.button === true && wlFiltShape.inForm === true &&
    wlFiltShape.afterSearch === true &&
    wlFiltShape.label.indexOf("Restore these filters") >= 0 &&
    wlFiltShape.width <= wlFiltShape.inner + 1 &&
    wlFiltHook === true && wlFiltDom === true && wlFiltState &&
    wlFiltState.count === 1 && wlFiltState.url === "/api/watch-archive" &&
    wlFiltState.action === "restore-filter" &&
    wlFiltState.account === wlFiltBy &&
    wlFiltState.country === wlFiltCountry && wlFiltState.path === wlFiltPath &&
    wlFiltState.from === wlFiltDay && wlFiltState.to === wlFiltDay &&
    wlFiltState.get === 200 && wlFiltState.ok === true && wlFiltState.mine &&
    wlFiltState.mine.note === wlFiltNote && wlFiltState.mine.by === wlFiltBy &&
    wlFiltState.mine.previous === true &&
    wlFiltState.archive === 200 && wlFiltState.still === true &&
    wlFiltAfterShape && wlFiltAfterShape.err === "" &&
    wlFiltAfterShape.width <= wlFiltAfterShape.inner + 1 &&
    wlFiltClean && wlFiltClean.status === 200 && wlFiltClean.ok === true &&
    wlFiltClean.removed >= 1,
    JSON.stringify([wlFiltSetup, wlFiltShape, wlFiltState,
      wlFiltClean]).slice(0, 240));
  /* the one disclosure ladder: the written policy is read from the server on the
     disclosure page, and the table the page draws is the server's — the four
     levels and what each allows, the steps of a case with the level each proves,
     every kind of record with its fields, and the coverage of the one bypass
     scan. The page decides no level of its own, writes no error and does not
     overflow. */
  await page.ev("location.hash = '#/disclosure'");
  const revButton = await page.waitFor("document.querySelector(\"[data-room-act='rev-load']\") !== null", 8000);
  if (revButton) await page.click("[data-room-act='rev-load']");
  const revShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('One disclosure ladder')>=0 && " +
    "t.indexOf('Anti-circumvention coverage')>=0 && t.indexOf('metadata')>=0 && " +
    "t.indexOf('identity')>=0 && t.indexOf('contact')>=0;})()", 8000);
  const revShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the one disclosure ladder is read from the server and drawn as its own table",
    revButton && revShown && revShape && revShape.err === "" && revShape.rows >= 20 &&
    revShape.width <= revShape.inner + 1, JSON.stringify(revShape));
  /* the contract room renders its obligation fields inside the create form and
     the action form, so an obligation can be named and settled from the page */
  await page.ev("location.hash = '#/contracts'");
  const ctrReady = await page.waitFor("document.getElementById('ctrObligations') !== null && " +
    "document.getElementById('ctrObligId') !== null && " +
    "document.getElementById('ctrObligAct') !== null && " +
    "document.getElementById('ctrObligNote') !== null", 8000);
  const ctrShape = ctrReady ? await page.ev("(function(){var f=document.getElementById('ctrCreateForm');" +
    "var a=document.getElementById('ctrActionForm');" +
    "return {obl:Boolean(f && f.querySelector('#ctrObligations'))," +
    "id:Boolean(a && a.querySelector('#ctrObligId'))," +
    "act:Boolean(a && a.querySelector('#ctrObligAct'))," +
    "note:Boolean(a && a.querySelector('#ctrObligNote'))};})()") : null;
  ok(label + ": the contract room shows the obligation fields in its forms",
    ctrReady && ctrShape && ctrShape.obl && ctrShape.id && ctrShape.act && ctrShape.note,
    JSON.stringify(ctrShape));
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
  /* the owner's AI policy: saved from the security page, read back from the
     server on the same page, and the assistant answers 403 at a stage the
     policy leaves out; then the owner sets it back to allowed */
  const polFormShown = await page.waitFor("document.getElementById('polForm') !== null", 8000);
  await page.fillAndSubmit("#polForm", { polMode: "limited", polStages: "offer",
    polNote: "browser policy check" });
  const polShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('Current policy: limited to stages')>=0 && " +
    "t.indexOf('Stages (comma separated): offer')>=0 && " +
    "t.indexOf('browser policy check')>=0;})()", 8000);
  /* The browser logs the refused assistant call as a failed resource: only
     that entry is expected here, and it is cleared before the rooms go on.
     One assistant call per viewport keeps the address under the ten-call
     allowance the public forms and the account accept share. */
  const polBlocked = await page.ev("(async function(){var r=await fetch('/api/assistant'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({text:'hello',stage:'meeting'})});" +
    "return {status:r.status};})()");
  const polErrors = page.errors.slice();
  page.errors.length = 0;
  const polOnlyRefused = polErrors.every(function (one) {
    return one.indexOf("403") >= 0 && one.indexOf("/api/assistant") >= 0;
  });
  ok(label + ": the policy step logs only the refused assistant call",
    polOnlyRefused, polErrors.join(" | ").slice(0, 160));
  ok(label + ": the owner's AI policy is saved from the page and blocks the assistant outside its stages",
    polFormShown && polShown && polBlocked && polBlocked.status === 403,
    JSON.stringify([polFormShown, polShown, polBlocked]).slice(0, 200));
  await page.fillAndSubmit("#polForm", { polMode: "allowed", polStages: "", polNote: "" });
  const polBack = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;return (v.textContent||'').indexOf('Current policy: allowed')>=0;})()", 8000);
  ok(label + ": the owner sets the AI policy back to allowed", polBack === true);
  /* the held evidence of the bypass scan: a message with a logo and a phone
     is held, read from the server on the security page, filtered by its sign
     and released with its reason; it leaves the queue and is queued once */
  page.errors.length = 0;
  const heldMade = await page.ev("(async function(){var r=await fetch('/api/message'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({fa:'لوگو و تماس +98 912 345 6789',en:'Our logo and call +98 912 345 6789'," +
    "chat:'12345',channel:'telegram',requestId:'browser-r67-held-" + viewport.name + "'})});" +
    "var d=await r.json();return {status:r.status,id:String((d&&d.id)||'')," +
    "held:Boolean(d&&d.held),logo:Boolean(d&&d.flags&&d.flags.logo)," +
    "phone:Boolean(d&&d.flags&&d.flags.phone)};})()");
  ok(label + ": a message with a logo and a phone is held by the one bypass scan",
    heldMade && heldMade.status === 200 && heldMade.held === true &&
    heldMade.logo === true && heldMade.phone === true && heldMade.id.length > 0,
    JSON.stringify(heldMade));
  const heldId = heldMade ? heldMade.id : "";
  await page.ev("location.hash = '#/security'");
  const heldButton = await page.waitFor("document.querySelector(\"[data-room-act='held-load']\") !== null && " +
    "document.getElementById('heldFilterForm') !== null", 8000);
  await page.click("[data-room-act='held-load']");
  const heldShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "return v && (v.textContent||'').indexOf(" + JSON.stringify(heldId) + ") >= 0;})()", 8000);
  const heldShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "kind:Boolean(document.getElementById('heldKind'))," +
    "flag:Boolean(document.getElementById('heldFlag'))," +
    "reason:Boolean(document.getElementById('heldReason'))," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the held evidence queue is read from the server with its filter and no error",
    heldButton && heldShown && heldShape && heldShape.rows >= 1 && heldShape.err === "" &&
    heldShape.kind && heldShape.flag && heldShape.reason &&
    heldShape.width <= heldShape.inner + 1, JSON.stringify(heldShape));
  await page.fillAndSubmit("#heldFilterForm", { heldKind: "documents", heldFlag: "" });
  const heldFilteredOut = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" + JSON.stringify(heldId) +
    ") === -1 && (t.indexOf('No record is held.') >= 0 || t.indexOf('هیچ رکوردی') >= 0);})()", 8000);
  await page.fillAndSubmit("#heldFilterForm", { heldKind: "", heldFlag: "phone" });
  const heldFilteredIn = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;return (v.textContent||'').indexOf(" + JSON.stringify(heldId) +
    ") >= 0;})()", 8000);
  ok(label + ": the held evidence filter is the server's by kind and by sign",
    heldFilteredOut && heldFilteredIn, JSON.stringify([heldFilteredOut, heldFilteredIn]));
  await page.setValue("#heldReason", "browser release");
  await page.click("[data-room-act='held-review|messages|" + heldId + "|" + heldId + "|release']");
  const heldGone = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "return v && (v.textContent||'').indexOf(" + JSON.stringify(heldId) + ") === -1;})()", 8000);
  const heldState = await page.ev("(async function(){var r=await fetch('/api/state');" +
    "var d=await r.json();var m=((d&&d.data&&d.data.messages)||[]).filter(function(one){" +
    "return one.id===" + JSON.stringify(heldId) + ";})[0]||{};" +
    "var o=((d&&d.data&&d.data.outbox)||[]).filter(function(one){" +
    "return one&&one.messageId===" + JSON.stringify(heldId) + ";});" +
    "return {held:m.held,decision:m.reviewDecision,outbox:o.length};})()");
  ok(label + ": the held message is released from the page with its reason, leaves the queue and is queued once",
    heldGone && heldState && heldState.held === false &&
    heldState.decision === "release" && heldState.outbox === 1,
    JSON.stringify(heldState));
  /* the market registry on the security page: the owner adds a country and
     trade path with its settings, closes it so a case for it is refused, opens
     it again, edits it and removes it; every list comes from the server */
  page.errors.length = 0;
  await page.click("[data-room-act='mkt-load']");
  const mktEmpty = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('No market is loaded yet.')>=0 || t.indexOf('هنوز بازاری')>=0;})()", 8000);
  await page.fillAndSubmit("#mktForm", { mktCountryIn: "ZZ", mktPathIn: "export",
    mktCurrencyIn: "EUR", mktLangIn: "en", mktLookIn: "dark",
    mktNameIn: "Browser market ZZ", mktOnIn: "1", mktNoteIn: "browser market" });
  const mktShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('ZZ / export')>=0 && " +
    "t.indexOf('Browser market ZZ')>=0 && t.indexOf('EUR')>=0;})()", 8000);
  const mktState = await page.ev("(async function(){var r=await fetch('/api/markets');" +
    "var d=await r.json();var m=((d&&d.markets)||[]).filter(function(one){" +
    "return one.id==='MKT-ZZ-export';})[0]||{};" +
    "return {count:d&&d.count,country:m.country,path:m.path,currency:m.currency," +
    "language:m.language,appearance:m.appearance,active:m.active};})()");
  ok(label + ": the owner adds a market with its settings from the page and the server keeps it",
    mktEmpty && mktShown && mktState && mktState.count === 1 &&
    mktState.country === "ZZ" && mktState.path === "export" &&
    mktState.currency === "EUR" && mktState.language === "en" &&
    mktState.appearance === "dark" && mktState.active === true,
    JSON.stringify(mktState));
  await page.click("[data-room-act='mkt-toggle|MKT-ZZ-export']");
  const mktClosed = await page.waitFor("(async function(){var r=await fetch('/api/markets');" +
    "var d=await r.json();var m=((d&&d.markets)||[]).filter(function(one){" +
    "return one.id==='MKT-ZZ-export';})[0]||{};return m.active===false && " +
    "((document.getElementById('view')||{}).textContent||'').indexOf('ZZ / export')>=0;})()", 8000);
  const mktCaseClosed = await page.ev("(async function(){var r=await fetch('/api/requests'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:2,path:'export',destCountry:'ZZ'})});" +
    "var d=await r.json();return {status:r.status,error:String((d&&d.error)||'')};})()");
  await page.click("[data-room-act='mkt-toggle|MKT-ZZ-export']");
  const mktReopened = await page.waitFor("(async function(){var r=await fetch('/api/markets');" +
    "var d=await r.json();var m=((d&&d.markets)||[]).filter(function(one){" +
    "return one.id==='MKT-ZZ-export';})[0]||{};return m.active===true;})()", 8000);
  const mktCaseOpen = await page.ev("(async function(){var r=await fetch('/api/requests'," +
    "{method:'POST',headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({product:'Pistachio kernels',qty:2,path:'export',destCountry:'ZZ'})});" +
    "var d=await r.json();var id=String((d&&d.id)||'');" +
    "if(r.status===200 && id){await fetch('/api/action',{method:'POST'," +
    "headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({type:'request-delete',id:id})});}" +
    "return {status:r.status};})()");
  ok(label + ": a closed market refuses a case with rule market-inactive and opening it accepts the case again",
    mktClosed && mktCaseClosed && mktCaseClosed.status === 400 &&
    mktCaseClosed.error.indexOf("market-inactive") >= 0 &&
    mktReopened && mktCaseOpen && mktCaseOpen.status === 200,
    JSON.stringify([mktClosed, mktCaseClosed, mktCaseOpen]));
  await page.click("[data-room-act='mkt-edit|MKT-ZZ-export']");
  await page.fillAndSubmit("#mktForm", { mktIdIn: "MKT-ZZ-export", mktCountryIn: "ZZ",
    mktPathIn: "export", mktCurrencyIn: "USD", mktLangIn: "fa", mktLookIn: "light",
    mktNameIn: "Browser market ZZ v2", mktOnIn: "1", mktNoteIn: "edited in the browser" });
  const mktEdited = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;return (v.textContent||'').indexOf('Browser market ZZ v2')>=0 && " +
    "(v.textContent||'').indexOf('USD · fa · light')>=0;})()", 8000);
  ok(label + ": the owner edits the market settings from the page", mktEdited === true);
  await page.click("[data-room-act='mkt-remove|MKT-ZZ-export']");
  const mktRemoved = await page.waitFor("(async function(){var r=await fetch('/api/markets');" +
    "var d=await r.json();return d&&d.count===0;})()", 8000);
  const mktShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the owner removes the market from the page and the registry is empty",
    mktRemoved && mktShape && mktShape.width <= mktShape.inner + 1,
    JSON.stringify([mktRemoved, mktShape]));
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
  /* the one inbox: the owner's released message is shown from the server on
     its channel, the channel filter is the server's, and the view follows the
     one allowed channel list */
  await page.ev("location.hash = '#/inbox'");
  const inboxReady = await page.waitFor("document.getElementById('inboxFilterForm') !== null && " +
    "document.querySelector(\"[data-room-act='inbox-load']\") !== null", 8000);
  const inboxPick = await page.ev("(function(){var c=document.getElementById('inboxChannelIn');" +
    "var s=document.getElementById('inboxStatusIn');" +
    "var cv=c?Array.prototype.map.call(c.options,function(o){return String(o.value);}).join(','):'';" +
    "var sv=s?Array.prototype.map.call(s.options,function(o){return String(o.value);}).join(','):'';" +
    "return {channels:cv,statuses:sv,width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the inbox view carries the one allowed channel list and its status filter",
    inboxReady && inboxPick &&
    inboxPick.channels === ",email,telegram,instagram,whatsapp,internal" &&
    inboxPick.statuses === ",open,answered,closed,unread,read,held" &&
    inboxPick.width <= inboxPick.inner + 1, JSON.stringify(inboxPick));
  await page.click("[data-room-act='inbox-load']");
  const inboxShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" + JSON.stringify(heldId) +
    ")>=0 && t.indexOf('telegram')>=0 && t.indexOf('No line matches the filter.')<0;})()", 8000);
  const inboxShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "sel:Boolean(document.getElementById('inboxChannelIn'))," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the inbox reads the account's rows from the server on their channel with no error",
    inboxShown && inboxShape && inboxShape.rows >= 1 && inboxShape.err === "" &&
    inboxShape.sel && inboxShape.width <= inboxShape.inner + 1, JSON.stringify(inboxShape));
  await page.fillAndSubmit("#inboxFilterForm", { inboxChannelIn: "telegram", inboxStatusIn: "" });
  const inboxTelegram = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" + JSON.stringify(heldId) +
    ")>=0 && t.indexOf('telegram')>=0;})()", 8000);
  await page.fillAndSubmit("#inboxFilterForm", { inboxChannelIn: "email", inboxStatusIn: "" });
  const inboxEmail = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" + JSON.stringify(heldId) +
    ") === -1 && (t.indexOf('No line matches the filter.')>=0 || t.indexOf('هیچ ردیفی')>=0);})()", 8000);
  ok(label + ": the inbox channel filter is the server's — telegram keeps the message and email drops it",
    inboxTelegram && inboxEmail, JSON.stringify([inboxTelegram, inboxEmail]));
  await page.fillAndSubmit("#inboxFilterForm", { inboxChannelIn: "", inboxStatusIn: "" });
  await page.waitFor("(function(){var v=document.getElementById('view');" +
    "return v && (v.textContent||'').indexOf(" + JSON.stringify(heldId) + ")>=0;})()", 8000);
  await page.click("#lang [data-lang='fa']");
  const inboxFa = await page.waitFor("document.documentElement.lang === 'fa' && " +
    "(document.getElementById('view').textContent || '').indexOf('صندوق ورودی') >= 0", 8000);
  const inboxFaShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth,bodyW:document.body.scrollWidth};})()");
  ok(label + ": the inbox view is Persian and RTL with no horizontal overflow",
    inboxFa && inboxFaShape && inboxFaShape.width <= inboxFaShape.inner + 1 &&
    inboxFaShape.bodyW <= inboxFaShape.inner + 1, JSON.stringify(inboxFaShape));
  await page.click("#lang [data-lang='en']");
  await page.waitFor("document.documentElement.lang === 'en'", 5000);
  /* ---- round 75: the four trade paths, each a view of its own in the command
     page, with its own filter and its own bilingual label. ---- */
  await page.ev("location.hash = '#/paths'");
  const pathReady = await page.waitFor("document.querySelectorAll('#view section.panel[data-path-sec]').length === 4", 10000);
  const pathLabels = await page.ev("(function(){var out={sections:document.querySelectorAll('#view section.panel[data-path-sec]').length," +
    "labels:{},filter:0};" +
    "['domestic','export','import','service'].forEach(function(k){" +
    "var s=document.querySelector(\"#view section.panel[data-path-sec='\"+k+\"']\");if(!s)return;" +
    "var h=s.querySelector('h2');out.labels[k]=h?String(h.textContent||'').replace(/\\s+/g,' ').trim():'';" +
    "if(s.querySelector('[data-path-q]')&&s.querySelector('form[data-path-form]'))out.filter+=1;});" +
    "out.width=document.documentElement.scrollWidth;out.inner=window.innerWidth;" +
    "out.nav=Array.prototype.some.call(document.querySelectorAll('#nav a'),function(a){" +
    "return String(a.getAttribute('href')||'')==='#/paths';});return out;})()");
  ok(label + ": the command page has a view of its own for each of the four trade paths, with its label, its filter and its nav link",
    pathReady && pathLabels && pathLabels.sections === 4 && pathLabels.filter === 4 &&
    pathLabels.labels.domestic.indexOf("Domestic") >= 0 &&
    pathLabels.labels.export.indexOf("Export") >= 0 &&
    pathLabels.labels.import.indexOf("Import") >= 0 &&
    pathLabels.labels.service.indexOf("Service") >= 0 &&
    pathLabels.nav === true && pathLabels.width <= pathLabels.inner + 1,
    JSON.stringify(pathLabels));
  const pathData = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#view section.panel[data-path-sec='export']\");if(!s)return false;" +
    "var rows=s.querySelectorAll('table tbody tr');if(rows.length<1)return false;" +
    "for(var i=0;i<rows.length;i++){if(String(rows[i].textContent||'').indexOf('Export')<0)return false;}" +
    "var tag=s.querySelector('[data-path-count]');" +
    "return !!tag && Number(tag.textContent)>=rows.length;})()", 10000);
  ok(label + ": the export view reads the export cases from the server path filter only", pathData === true);
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "zzz-no-match" });
  const pathFiltered = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#view section.panel[data-path-sec='export']\");if(!s)return false;" +
    "return s.querySelectorAll('table tbody tr').length===0 && " +
    "(s.textContent||'').indexOf('No case matches the filter')>=0;})()", 8000);
  ok(label + ": the filter of the export view narrows only its own view", pathFiltered === true);
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "Saffron" });
  const pathFound = await page.waitFor("(function(){var s=document.querySelector(" +
    "\"#view section.panel[data-path-sec='export']\");if(!s)return false;" +
    "var rows=s.querySelectorAll('table tbody tr');if(rows.length<1)return false;" +
    "for(var i=0;i<rows.length;i++){if(String(rows[i].textContent||'').indexOf('Saffron')<0)return false;}" +
    "return true;})()", 8000);
  ok(label + ": the filter of the export view finds its Saffron case by words", pathFound === true);
  await page.fillAndSubmit("#pathForm-export", { "pathQ-export": "" });
  await page.waitFor("document.querySelectorAll(" +
    "\"#view section.panel[data-path-sec='export'] table tbody tr\").length >= 1", 8000);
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
  /* The case tools: the case is read from the server, opened in its room and a
     search runs on it; the case and its tools are shown, the search result is
     the server's, the audit trail keeps the run, with no error and no
     overflow. */
  const toolsCase = await page.ev("fetch('/api/requests',{headers:{'Accept':'application/json'}})" +
    ".then(function(r){return r.json();}).then(function(d){var rows=(d&&d.requests)||[];" +
    "return rows.length?String(rows[0].id):'';})");
  await page.ev("location.hash = '#/tools'");
  await page.waitFor("document.getElementById('toolsOpenForm') !== null && " +
    "document.getElementById('toolsRunForm') !== null", 8000);
  await page.fillAndSubmit("#toolsOpenForm", { toolsCaseIn: String(toolsCase || "") });
  const toolsShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" +
    JSON.stringify(String(toolsCase || "")) + ")>=0 && t.indexOf('contract')>=0 && " +
    "t.indexOf('search')>=0;})()", 8000);
  const toolsShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the tools room opens the case on the server and lists its four tools",
    Boolean(toolsCase) && toolsShown && toolsShape && toolsShape.err === "" &&
    toolsShape.width <= toolsShape.inner + 1, JSON.stringify(toolsShape));
  await page.setValue("#toolsToolIn", "search");
  await page.submit("#toolsRunForm");
  const toolsRan = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('Search results')>=0 || " +
    "t.indexOf('نتیجه‌های جست‌وجو')>=0;})()", 8000);
  const toolsRanShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": a tool runs on the case and its result is shown from the server with no error",
    toolsRan && toolsRanShape && toolsRanShape.err === "" &&
    toolsRanShape.width <= toolsRanShape.inner + 1, JSON.stringify(toolsRanShape));
  const toolsAudit = await page.ev("fetch('/api/audit?limit=80'," +
    "{headers:{'Accept':'application/json'}}).then(function(r){return r.json();})" +
    ".then(function(d){var rows=(d&&d.trail)||[];return rows.some(function(one){" +
    "return one&&one.action==='case.tool'&&String(one.recordId||'')===" +
    JSON.stringify(String(toolsCase || "")) + ";});})");
  ok(label + ": the tool run on the case is in the audit trail", toolsAudit === true);
  /* The analytics: the form reads the anonymous counts from the server; the
     page shows the four totals and the market table with no error and no
     overflow. */
  await page.ev("location.hash = '#/analytics'");
  await page.waitFor("document.getElementById('anaFilterForm') !== null", 8000);
  await page.fillAndSubmit("#anaFilterForm", { anaCountryIn: "", anaProductIn: "",
    anaPathIn: "" });
  const anaShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('Views')>=0 && " +
    "t.indexOf('Requests')>=0 && t.indexOf('Markets')>=0;})()", 8000);
  const anaShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the analytics room reads the anonymous counts from the server with no error",
    anaShown && anaShape && anaShape.err === "" &&
    anaShape.width <= anaShape.inner + 1, JSON.stringify(anaShape));
  /* The rep and introduction status: the form reads the network and the
     introductions from the server; the page shows the counts with no error and
     no overflow. */
  await page.ev("location.hash = '#/repStatus'");
  await page.waitFor("document.getElementById('repStatusForm') !== null", 8000);
  await page.submit("#repStatusForm");
  const repShown = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf('Network')>=0 && " +
    "t.indexOf('Introductions')>=0;})()", 8000);
  const repShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the rep status room reads the network and the introductions from the server with no error",
    repShown && repShape && repShape.err === "" &&
    repShape.width <= repShape.inner + 1, JSON.stringify(repShape));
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
  /* the finance page holds the periodic summary and the invoice cheque forms */
  await page.ev("location.hash = '#/finance'");
  const finReady = await page.waitFor("document.getElementById('finSumForm') !== null && " +
    "document.getElementById('finSumOut') !== null && " +
    "document.getElementById('chequeForm') !== null && " +
    "document.getElementById('chqInv') !== null && " +
    "document.getElementById('chqAct') !== null", 8000);
  ok(label + ": the finance page holds the periodic summary and the invoice cheque forms",
    finReady);
  /* the company's operating costs and the profit statement on the same page:
     the register is written from its own form, the row is read back from the
     server, the self-approval is refused by the server and said on the page, the
     register is filtered by its category, and the statement is read for the day —
     every figure the server's, no overflow in either size */
  page.errors.length = 0;
  const expFormShown = await page.waitFor("document.getElementById('expForm') !== null && " +
    "document.getElementById('expFilterForm') !== null && " +
    "document.getElementById('expCategoryFilter') !== null && " +
    "document.getElementById('pnlForm') !== null && " +
    "document.getElementById('pnlOut') !== null", 8000);
  const expNote = "browser rent 68 " + viewport.name;
  await page.fillAndSubmit("#expForm", { expCat: "rent", expAmountIn: "99000",
    expCurrencyIn: "USD", expDateIn: "", expVendorIn: "Tower Co", expRefIn: "LEASE-B",
    expNoteIn: expNote });
  const expShown = await page.waitFor("(function(){var t=document.getElementById('view').textContent||'';" +
    "return t.indexOf(" + JSON.stringify(expNote) + ") >= 0;})()", 8000);
  const expShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "rows:v.querySelectorAll('table tbody tr').length," +
    "button:Boolean(document.querySelector(\"[data-room-act^='exp-approve|']\"))," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": an operating cost is written from the page's form and read back in the register",
    expFormShown && expShown && expShape && expShape.rows >= 1 && expShape.err === "" &&
    expShape.button === true && expShape.width <= expShape.inner + 1,
    JSON.stringify(expShape));
  const approveAct = await page.ev("(function(){var b=document.querySelector(" +
    "\"[data-room-act^='exp-approve|']\");return b?String(b.getAttribute('data-room-act')):'';})()");
  await page.click("[data-room-act='" + String(approveAct || "") + "']");
  const expSelfRefused = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;return (v.textContent||'').indexOf('someone other than the one who recorded it') >= 0;})()", 8000);
  ok(label + ": the server refuses the one who recorded a cost approving it, and the page says so",
    typeof approveAct === "string" && approveAct.length > 0 && expSelfRefused === true,
    String(approveAct));
  await page.fillAndSubmit("#expFilterForm", { expCategoryFilter: "rent", expStatusFilter: "" });
  const expFiltered = await page.waitFor("(function(){var v=document.getElementById('view');" +
    "if(!v)return false;var t=v.textContent||'';return t.indexOf(" + JSON.stringify(expNote) +
    ") >= 0;})()", 8000);
  const expFilteredShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the operating cost register is filtered by the server with no overflow",
    expFiltered && expFilteredShape && expFilteredShape.width <= expFilteredShape.inner + 1,
    JSON.stringify(expFilteredShape));
  await page.fillAndSubmit("#pnlForm", { pnlFrom: "", pnlTo: "" });
  const pnlShown = await page.waitFor("(function(){var t=document.getElementById('view').textContent||'';" +
    "return (t.indexOf('Net profit') >= 0 || t.indexOf('سود خالص') >= 0) && " +
    "(t.indexOf(\"Owner's share\") >= 0 || t.indexOf('سهم مالک') >= 0);})()", 8000);
  const pnlShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {err:String((v.querySelector('.err')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the profit statement is read from the server with net profit and the owner's share",
    pnlShown && pnlShape && pnlShape.err === "" &&
    pnlShape.width <= pnlShape.inner + 1, JSON.stringify(pnlShape));
  /* The browser logs the refused self-approval as a failed resource: only that
     entry is expected here, and it is cleared before the scenario goes on. */
  const expErrors = page.errors.slice();
  page.errors.length = 0;
  ok(label + ": the block logs only the refused self-approval of the cost",
    expErrors.length >= 1 && expErrors.every(function (one) {
      return one.indexOf("400") >= 0 && one.indexOf("/api/expenses") >= 0;
    }), expErrors.join(" | ").slice(0, 200));
  await cleanErrors(page, label);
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
  /* the owner's AI policy panel carries its Persian labels and the policy the
     server already sent this page, with no overflow in RTL */
  await page.ev("location.hash = '#/security'");
  const faPol = await page.waitFor("document.getElementById('view').textContent.indexOf('سیاست هوش مصنوعی') >= 0 && " +
    "document.getElementById('view').textContent.indexOf('سیاست کنونی') >= 0 && " +
    "document.getElementById('view').textContent.indexOf('مجاز') >= 0", 8000);
  const faPolShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
    "inner:window.innerWidth,bodyW:document.body.scrollWidth};})()");
  ok(label + ": the AI policy panel is in Persian with no horizontal overflow",
    faPol && faPolShape && faPolShape.width <= faPolShape.inner + 1 &&
    faPolShape.bodyW <= faPolShape.inner + 1, JSON.stringify(faPolShape));
  await page.shot("rooms-" + viewport.name);
  await cleanErrors(page, label);
}

/* Every view of the command centre, by its own key: the layout sweep opens
   each of them in both languages and both sizes and measures the page. */
const COMMAND_VIEWS = ["mngTools", "dashboard", "today", "map", "aiStatus", "deals",
  "buyers", "parties", "suppliers", "sanctions", "rfqs", "matching", "tools",
  "logistics", "services", "risk", "contracts", "negotiations", "disclosure",
  "documents", "inbox", "messaging", "contacts", "tickets", "emailMgmt",
  "notifications", "tasks", "notes", "followup", "products", "listings", "paths",
  "market", "banners", "globalResearch", "opportunities", "competitors", "priceIntel",
  "tradeData", "users", "finance", "collections", "exportCost", "reports",
  "analytics", "repStatus", "audit", "ai", "discovery", "aiFinder", "growthEngine",
  "aiResearch", "aiAutomation", "knowledge", "settings", "integrations",
  "readiness", "database", "security", "aiSettings", "trash", "logs"];

/* One pass over every command view in the language on screen: each view
   renders with its own label and none of them is wider than the screen. */
async function sweepCommandViews(page, label, tag) {
  const rows = await page.ev("(async function(){var views=" + JSON.stringify(COMMAND_VIEWS) + ";" +
    "function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}" +
    "var out=[];for(var i=0;i<views.length;i++){" +
    "location.hash='#/'+views[i];await wait(50);" +
    "var v=document.getElementById('view');var h=v?v.querySelector('.title h1'):null;" +
    "out.push({view:views[i],len:v?String(v.textContent||'').trim().length:0," +
    "head:h?String(h.textContent||'').trim():''," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
    "inner:window.innerWidth});}" +
    "location.hash='#/';await wait(80);return out;})()");
  const list = Array.isArray(rows) ? rows : [];
  const bad = list.filter(function (one) {
    return one.len < 2 || one.width > one.inner + 1 || one.bodyW > one.inner + 1;
  });
  ok(label + ": every command view " + tag + " renders with no horizontal overflow",
    list.length === COMMAND_VIEWS.length && bad.length === 0,
    JSON.stringify(bad).slice(0, 420));
  const raw = list.filter(function (one) {
    return !one.head || one.head === one.view;
  });
  ok(label + ": every command view " + tag + " shows its own label, never the raw key",
    list.length === COMMAND_VIEWS.length && raw.length === 0,
    JSON.stringify(raw.map(function (one) { return one.view + "=" + one.head; })).slice(0, 320));
  return list;
}

/* The mobile-first layout, the collapsible navigation and the unified
   management tools, measured in the real browser: one dashboard of two main
   panels, the drawer's sections closed until opened, the appearance switch
   (Auto, Phone, Laptop) leaving the page with no overflow, every important
   screen in both sizes and both languages, and the forms that still work
   after the language and appearance switches. */
async function layoutScenario(page, viewport) {
  const label = "layout/" + viewport.name;
  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  ok(label + ": the command page loads for the layout checks", opened &&
    await page.waitFor("document.getElementById('p') !== null", 8000));
  await wait(150);
  page.errors.length = 0;
  await page.setValue("#p", OWNER_PASS);
  await page.submit("#f");
  const ready = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in before the layout checks", ready);
  if (!ready) return;
  const shape = await page.ev("(function(){var v=document.getElementById('view');" +
    "function shown(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
    "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
    "var panels=Array.prototype.filter.call(v.querySelectorAll('.panel'),shown);" +
    "var main=Array.prototype.filter.call(v.querySelectorAll('.dash-main'),shown);" +
    "var first=main[0]?Math.round(main[0].getBoundingClientRect().top):-1;" +
    "var second=main[1]?Math.round(main[1].getBoundingClientRect().top):-1;" +
    "var k=document.querySelector('#view .kpis');" +
    "var cols=k?String(getComputedStyle(k).gridTemplateColumns||'').split(' ').filter(Boolean).length:0;" +
    "var wide=Array.prototype.filter.call(v.querySelectorAll('.dash-wide,.dash-charts,.dash-comm,.dash-strip'),shown).length;" +
    "return {panels:panels.length,main:main.length,first:first,second:second,wide:wide," +
    "kpiCols:cols,width:document.documentElement.scrollWidth,inner:window.innerWidth," +
    "bodyW:document.body.scrollWidth,device:document.documentElement.getAttribute('data-device')};})()");
  ok(label + ": the dashboard is one dashboard of two main panels",
    shape && shape.main === 2 && shape.first >= 0 && shape.second > shape.first &&
    shape.width <= shape.inner + 1 && shape.bodyW <= shape.inner + 1, JSON.stringify(shape));
  if (viewport.name === "phone") {
    ok(label + ": the phone dashboard shows only its two main panels, stacked, with two cards per row",
      shape && shape.panels === 2 && shape.wide === 0 && shape.kpiCols <= 2 &&
      shape.device === "mobile", JSON.stringify(shape));
  } else {
    ok(label + ": the desk dashboard shows the wide arrangement beside the two main panels",
      shape && shape.panels >= 6 && shape.wide >= 4 && shape.kpiCols === 5 &&
      shape.device === "laptop", JSON.stringify(shape));
  }
  /* The navigation: sections that open and close with their own state; the
     phone drawer starts with its sections closed except the page it stands
     in, the desk rail with every section open. */
  const navShape = await page.ev("(function(){var nav=document.getElementById('nav');" +
    "function groups(){return document.querySelectorAll('#nav [data-group]');}" +
    "function links(){return document.querySelectorAll('#nav .link').length;}" +
    "var all=groups();var closed=0;for(var i=0;i<all.length;i++){if(all[i].getAttribute('aria-expanded')==='false')closed+=1;}" +
    "var before=links();var first=all[0];var after1=null;var aria1=null;var after2=null;" +
    "if(first){first.click();after1=links();aria1=document.querySelector('#nav [data-group]').getAttribute('aria-expanded');" +
    "document.querySelector('#nav [data-group]').click();after2=links();}" +
    "return {groups:all.length,closed:closed,links:before,after1:after1,after2:after2,aria1:aria1};})()");
  ok(label + ": the navigation sections open and close with their own state",
    navShape && navShape.groups >= 15 && navShape.after1 !== navShape.links &&
    navShape.aria1 === (viewport.name === "phone" ? "true" : "false") &&
    navShape.after2 === navShape.links, JSON.stringify(navShape));
  if (viewport.name === "phone") {
    ok(label + ": the phone drawer starts with its sections closed except the page it stands in",
      navShape && navShape.closed >= 10 && navShape.links <= 6, JSON.stringify(navShape));
  } else {
    ok(label + ": the desk rail starts with every section open",
      navShape && navShape.closed === 0 && navShape.links >= 40, JSON.stringify(navShape));
  }
  /* The appearance switch: choosing the phone arrangement on a wide screen
     gives the two-panel dashboard, choosing the laptop one on a phone keeps
     the page inside the screen, and Auto returns each to its own. */
  if (viewport.name === "phone") {
    await page.click("[data-device-set='laptop']");
    const laptop = await page.waitFor("document.documentElement.getAttribute('data-device') === 'laptop'", 4000);
    const lapShape = await page.ev("(function(){return {width:document.documentElement.scrollWidth," +
      "bodyW:document.body.scrollWidth,inner:window.innerWidth," +
      "device:document.documentElement.getAttribute('data-device')};})()");
    ok(label + ": the laptop appearance on a phone keeps the page without overflow",
      laptop && lapShape && lapShape.device === "laptop" &&
      lapShape.width <= lapShape.inner + 1 && lapShape.bodyW <= lapShape.inner + 1,
      JSON.stringify(lapShape));
    await page.click("[data-device-set='auto']");
    const autoBack = await page.waitFor("document.documentElement.getAttribute('data-device') === 'mobile'", 4000);
    ok(label + ": the automatic appearance returns the phone to its own arrangement", autoBack === true);
  } else {
    await page.click("[data-device-set='mobile']");
    const mobileOn = await page.waitFor("document.documentElement.getAttribute('data-device') === 'mobile'", 4000);
    const mobShape = await page.ev("(function(){var v=document.getElementById('view');" +
      "function shown(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
      "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
      "return {panels:Array.prototype.filter.call(v.querySelectorAll('.panel'),shown).length," +
      "main:Array.prototype.filter.call(v.querySelectorAll('.dash-main'),shown).length," +
      "device:document.documentElement.getAttribute('data-device')," +
      "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
    ok(label + ": the phone appearance on a wide screen gives the two-panel dashboard without overflow",
      mobileOn && mobShape && mobShape.device === "mobile" && mobShape.panels === 2 &&
      mobShape.main === 2 && mobShape.width <= mobShape.inner + 1 &&
      mobShape.bodyW <= mobShape.inner + 1, JSON.stringify(mobShape));
    await page.click("[data-device-set='auto']");
    const autoBack = await page.waitFor("document.documentElement.getAttribute('data-device') === 'laptop'", 4000);
    ok(label + ": the automatic appearance returns the desk to its own arrangement", autoBack === true);
  }
  /* The hub of the management tools: every section and every screen in one
     place, read from the same table, in both languages. */
  await page.ev("location.hash = '#/mngTools'");
  const hubEn = await page.waitFor("document.getElementById('view').textContent.indexOf('Management tools') >= 0", 6000);
  const hubShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {panels:v.querySelectorAll('.panel').length,links:v.querySelectorAll('a.btn').length," +
    "desks:v.querySelectorAll(\"a.btn[href^='/irx-\']\").length," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the management tools hub lists every section and the owner's desks with no overflow",
    hubEn && hubShape && hubShape.panels >= 15 && hubShape.links >= 60 &&
    hubShape.desks === 6 && hubShape.width <= hubShape.inner + 1 &&
    hubShape.bodyW <= hubShape.inner + 1, JSON.stringify(hubShape));
  /* The English sweep: every command view opens with its label and fits. */
  await sweepCommandViews(page, label, "in English");
  /* Decision 01: the backup download on the database view asks for the owner
     password and a fresh 6-digit code, in English, with no overflow; an empty
     click explains both fields in the page's own words. */
  await page.ev("location.hash = '#/database'");
  const backupFieldsEn = await page.waitFor("document.getElementById('backupPass') !== null && " +
    "document.getElementById('backupCode') !== null && " +
    "document.querySelector('[data-backup]') !== null", 6000);
  const backupShapeEn = await page.ev("(function(){var p=document.getElementById('backupPass');" +
    "var c=document.getElementById('backupCode');var f=p?p.closest('.field'):null;" +
    "var s=f?f.querySelector('span'):null;" +
    "return {pass:Boolean(p),code:Boolean(c),button:Boolean(document.querySelector('[data-backup]'))," +
    "label:String((s&&s.textContent)||'').trim()," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the backup download asks for the owner password and a fresh code in English with no overflow",
    backupFieldsEn && backupShapeEn && backupShapeEn.pass === true &&
    backupShapeEn.code === true && backupShapeEn.button === true &&
    backupShapeEn.label.indexOf("Owner password") >= 0 &&
    backupShapeEn.width <= backupShapeEn.inner + 1 &&
    backupShapeEn.bodyW <= backupShapeEn.inner + 1, JSON.stringify(backupShapeEn));
  await page.click("[data-backup]");
  const backupToastEn = await page.waitFor("document.getElementById('toast') && " +
    "document.getElementById('toast').classList.contains('open') && " +
    "String(document.getElementById('toastText').textContent||'').indexOf('Enter the owner password') >= 0", 6000);
  ok(label + ": the backup button explains the missing password and code in English",
    backupToastEn === true);
  /* The form that adds a buyer opens on the page, in English: its title and
     its fields carry their names and the open sheet fits the screen. */
  await page.ev("location.hash = '#/buyers'");
  await page.waitFor("document.querySelector(\"#view [data-add='buyer']\") !== null", 6000);
  await page.click("#view [data-add='buyer']");
  const sheetEn = await page.waitFor("document.getElementById('modal').classList.contains('open') && " +
    "document.querySelector('#sheet h3') !== null && " +
    "document.querySelectorAll('#sheet .field input').length >= 4", 5000);
  const sheetShape = await page.ev("(function(){var s=document.getElementById('sheet');" +
    "var title=s.querySelector('h3');var labels=s.querySelectorAll('.field span');" +
    "var named=true;for(var i=0;i<labels.length;i++){if(!String(labels[i].textContent||'').trim())named=false;}" +
    "return {title:title?String(title.textContent||'').trim():'',fields:labels.length,named:named," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the add-buyer sheet opens in English with its title and named fields",
    sheetEn && sheetShape && sheetShape.title === "Add Buyer" && sheetShape.fields >= 4 &&
    sheetShape.named === true && sheetShape.width <= sheetShape.inner + 1 &&
    sheetShape.bodyW <= sheetShape.inner + 1, JSON.stringify(sheetShape));
  await page.click("#sheet [data-close]");
  await page.waitFor("!document.getElementById('modal').classList.contains('open')", 4000);
  /* The Persian switch: the dashboard stays RTL with no overflow, the drawer
     and the pages keep their own words, and the hub and the add-buyer sheet
     open in Persian. */
  if (viewport.name === "phone") await page.click("#burger");
  await page.click("#lang [data-lang='fa']");
  const fa = await page.waitFor("document.documentElement.lang === 'fa'", 5000);
  if (viewport.name === "phone") await page.click("#veil");
  await wait(150);
  const faShape = await page.ev("(function(){return {inner:window.innerWidth," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
    "dir:document.documentElement.dir,lang:document.documentElement.lang};})()");
  ok(label + ": the Persian switch makes the command page RTL without overflow",
    fa && faShape && faShape.dir === "rtl" && faShape.lang === "fa" &&
    faShape.width <= faShape.inner + 1 && faShape.bodyW <= faShape.inner + 1,
    JSON.stringify(faShape));
  await page.ev("location.hash = '#/mngTools'");
  const hubFa = await page.waitFor("document.getElementById('view').textContent.indexOf('ابزارهای مدیریتی') >= 0", 6000);
  const hubFaShape = await page.ev("(function(){var v=document.getElementById('view');" +
    "return {panels:v.querySelectorAll('.panel').length,links:v.querySelectorAll('a.btn').length," +
    "desks:v.querySelectorAll(\"a.btn[href^='/irx-\']\").length," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the management tools hub is in Persian and lists every section with no overflow",
    hubFa && hubFaShape && hubFaShape.panels >= 15 && hubFaShape.links >= 60 &&
    hubFaShape.desks === 6 && hubFaShape.width <= hubFaShape.inner + 1 &&
    hubFaShape.bodyW <= hubFaShape.inner + 1, JSON.stringify(hubFaShape));
  await sweepCommandViews(page, label, "in Persian");
  /* Decision 01 in Persian: the same two fields carry Persian labels, the page
     stays RTL without overflow, and the empty click shows the Persian message. */
  await page.ev("location.hash = '#/database'");
  const backupFieldsFa = await page.waitFor("document.getElementById('backupPass') !== null && " +
    "document.getElementById('backupCode') !== null && " +
    "document.querySelector('[data-backup]') !== null", 6000);
  const backupShapeFa = await page.ev("(function(){var p=document.getElementById('backupPass');" +
    "var f=p?p.closest('.field'):null;var s=f?f.querySelector('span'):null;" +
    "return {pass:Boolean(p),code:Boolean(document.getElementById('backupCode'))," +
    "label:String((s&&s.textContent)||'').trim(),dir:document.documentElement.dir," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
    "inner:window.innerWidth};})()");
  ok(label + ": the backup download asks for the owner password and code in Persian, RTL and with no overflow",
    backupFieldsFa && backupShapeFa && backupShapeFa.pass === true &&
    backupShapeFa.code === true && backupShapeFa.label.indexOf("رمز مدیر") >= 0 &&
    backupShapeFa.dir === "rtl" &&
    backupShapeFa.width <= backupShapeFa.inner + 1 &&
    backupShapeFa.bodyW <= backupShapeFa.inner + 1, JSON.stringify(backupShapeFa));
  await page.click("[data-backup]");
  const backupToastFa = await page.waitFor("document.getElementById('toast') && " +
    "document.getElementById('toast').classList.contains('open') && " +
    "String(document.getElementById('toastText').textContent||'').indexOf('کد ۶ رقمی تازه') >= 0", 6000);
  ok(label + ": the backup button explains the missing password and code in Persian",
    backupToastFa === true);
  /* The same form in Persian after the language switch: it still opens with
     its Persian title and named fields, and the page never scrolls sideways. */
  await page.ev("location.hash = '#/buyers'");
  await page.waitFor("document.querySelector(\"#view [data-add='buyer']\") !== null", 6000);
  await page.click("#view [data-add='buyer']");
  const sheetFa = await page.waitFor("document.getElementById('modal').classList.contains('open') && " +
    "document.querySelector('#sheet h3') !== null && " +
    "document.querySelectorAll('#sheet .field input').length >= 4", 5000);
  const sheetFaShape = await page.ev("(function(){var s=document.getElementById('sheet');" +
    "var title=s.querySelector('h3');var labels=s.querySelectorAll('.field span');" +
    "var named=true;for(var i=0;i<labels.length;i++){if(!String(labels[i].textContent||'').trim())named=false;}" +
    "return {title:title?String(title.textContent||'').trim():'',fields:labels.length,named:named," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
  ok(label + ": the add-buyer sheet opens in Persian after the language switch, with named fields and no overflow",
    sheetFa && sheetFaShape && sheetFaShape.title === "افزودن خریدار" &&
    sheetFaShape.fields >= 4 && sheetFaShape.named === true &&
    sheetFaShape.width <= sheetFaShape.inner + 1 &&
    sheetFaShape.bodyW <= sheetFaShape.inner + 1, JSON.stringify(sheetFaShape));
  await page.click("#sheet [data-close]");
  await page.waitFor("!document.getElementById('modal').classList.contains('open')", 4000);
  /* The appearance switch in Persian: the phone arrangement on a desk and the
     laptop one on a phone still fit, and the two main panels stay in place. */
  if (viewport.name === "desktop") {
    await page.ev("location.hash = '#/'");
    await page.waitFor("document.querySelectorAll('#view .kpis .kpi').length >= 5", 6000);
    await page.click("[data-device-set='mobile']");
    await page.waitFor("document.documentElement.getAttribute('data-device') === 'mobile'", 4000);
    const faMob = await page.ev("(function(){var v=document.getElementById('view');" +
      "function shown(el){var r=el.getBoundingClientRect();var s=getComputedStyle(el);" +
      "return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';}" +
      "return {panels:Array.prototype.filter.call(v.querySelectorAll('.panel'),shown).length," +
      "main:Array.prototype.filter.call(v.querySelectorAll('.dash-main'),shown).length," +
      "dir:document.documentElement.dir,width:document.documentElement.scrollWidth," +
      "bodyW:document.body.scrollWidth,inner:window.innerWidth};})()");
    ok(label + ": the Persian phone appearance on a desk keeps its two panels, RTL and no overflow",
      faMob && faMob.dir === "rtl" && faMob.panels === 2 && faMob.main === 2 &&
      faMob.width <= faMob.inner + 1 && faMob.bodyW <= faMob.inner + 1, JSON.stringify(faMob));
    await page.click("[data-device-set='auto']");
    await page.waitFor("document.documentElement.getAttribute('data-device') === 'laptop'", 4000);
  }
  await page.shot("layout-fa-" + viewport.name);
  /* Back to English for the other pages: the choice follows the owner. */
  if (viewport.name === "phone") await page.click("#burger");
  await page.click("#lang [data-lang='en']");
  await page.waitFor("document.documentElement.lang === 'en'", 5000);
  if (viewport.name === "phone") await page.click("#veil");
  await wait(120);
  /* The other important screens: each opens with the signed-in owner, keeps
     inside the screen in both sizes, and declares its viewport and title. */
  const ownerScreens = [["/irx-trade.html", "trade core"], ["/irx-cost.html", "cost and price"],
    ["/irx-reps.html", "representatives"], ["/irx-accounts.html", "accounts"],
    ["/irx-db.html", "database"], ["/irx-odr.html", "owner decision register"],
    ["/irx-members.html", "members and communications"], ["/irx-barter.html", "barter board"]];
  for (const screen of ownerScreens) {
    const went = await page.goto(screen[0]);
    await wait(400);
    const pageShape = await page.ev("(function(){return {inner:window.innerWidth," +
      "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
      "viewport:Boolean(document.querySelector('meta[name=viewport]'))," +
      "title:document.title,text:document.body?String(document.body.textContent||'').trim().length:0," +
      "main:document.querySelectorAll('main,.card').length};})()");
    ok(label + ": the " + screen[1] + " page opens with its content, its viewport and no horizontal overflow",
      went && pageShape && pageShape.main >= 1 && pageShape.text > 40 &&
      pageShape.viewport === true && Boolean(pageShape.title) &&
      pageShape.width <= pageShape.inner + 1 && pageShape.bodyW <= pageShape.inner + 1,
      JSON.stringify(pageShape).slice(0, 300));
  }
  /* The Owner Decision Register and the barter board load their real data in
     the owner's browser: the register shows decisions and opens one, the board
     shows its form and records one review request without disclosing contact. */
  const odrWent = await page.goto("/irx-odr.html");
  await wait(600);
  const odrShape = await page.ev("(function(){var rows=document.querySelectorAll('#rows tr[data-id]');" +
    "if(rows.length) rows[0].click();" +
    "return {rows:rows.length, detail:String((document.getElementById('detail')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth, inner:window.innerWidth};})()");
  ok(label + ": the Owner Decision Register lists policies and opens one without overflow",
    odrWent && odrShape && odrShape.rows >= 1 && odrShape.detail.indexOf("OD-") >= 0 &&
    odrShape.width <= odrShape.inner + 1, JSON.stringify(odrShape).slice(0, 240));
  const barterWent = await page.goto("/irx-barter.html");
  await wait(500);
  const barterMade = await page.ev("(function(){" +
    "document.getElementById('cKind').value='offer';" +
    "document.getElementById('cTitle').value='Browser Barter " + viewport.name + "';" +
    "document.getElementById('cCountry').value='DE';" +
    "document.getElementById('cQty').value='10';document.getElementById('cUnit').value='kg';" +
    "document.getElementById('cDesc').value='Test exchange request';" +
    "document.getElementById('create').click();return true;})()");
  await wait(700);
  const barterShape = await page.ev("(function(){return {text:String((document.getElementById('list')||{}).textContent||'')," +
    "width:document.documentElement.scrollWidth, inner:window.innerWidth};})()");
  ok(label + ": the barter board records a review request in the owner's browser without overflow",
    barterWent && barterMade && barterShape && barterShape.text.indexOf("Browser Barter") >= 0 &&
    barterShape.width <= barterShape.inner + 1, JSON.stringify(barterShape).slice(0, 240));
  /* The database page asks the server for its migration state: with no
     database the honest answer is 503, which the browser logs as a failed
     resource. Every other error on these pages is a fault. */
  const stray = page.errors.filter(function (one) {
    return one.indexOf("migration-status") === -1;
  });
  ok(label + ": no console error and no uncaught exception on the layout pages",
    stray.length === 0, stray.join(" | ").slice(0, 320));
}

/* The representatives' registry and the dashboard of one representative, in
   the real browser: the owner creates representatives in the form, walks one
   along its road, gives it a buyer, narrows the network by country, region,
   status and words, and pages through many rows; then the account invited for
   that representative signs in, shows its own dashboard only, and a search or
   a dashboard asked for another representative never widens it. */
async function repsScenario(page, viewport, ownerCookie) {
  const label = "reps/" + viewport.name;
  const suffix = viewport.name;
  const first = { name: "Browser Rep One " + suffix,
    email: "browser.rep1." + suffix + "@example.com",
    country: suffix === "phone" ? "AE" : "TR",
    region: suffix === "phone" ? "Gulf" : "Anatolia" };
  const second = { name: "Browser Rep Two " + suffix,
    email: "browser.rep2." + suffix + "@example.com",
    country: suffix === "phone" ? "TR" : "AE",
    region: suffix === "phone" ? "Anatolia" : "Gulf" };
  const listState = function () {
    return page.ev("(function(){var cards=document.querySelectorAll('#reps .card');" +
      "var names=[];for(var i=0;i<cards.length;i++){var n=cards[i].querySelector('.name');" +
      "names.push(n?String(n.textContent||'').trim():'');}" +
      "var info=document.getElementById('repPageInfo');" +
      "var prev=document.getElementById('repPagePrev');var next=document.getElementById('repPageNext');" +
      "return {count:cards.length,names:names,info:String((info&&info.textContent)||'')," +
      "note:String((document.getElementById('note')||{}).textContent||'')," +
      "prev:prev?Boolean(prev.disabled):null,next:next?Boolean(next.disabled):null," +
      "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
      "inner:window.innerWidth};})()");
  };
  const waitList = async function (test, timeout) {
    const until = Date.now() + (timeout || 10000);
    let last = null;
    while (Date.now() < until) {
      try {
        last = await listState();
        if (test(last)) return last;
      } catch (err) { /* the page is still rendering */ }
      await wait(120);
    }
    return last;
  };
  const cardText = function (name) {
    return page.ev("(function(){var cards=document.querySelectorAll('#reps .card');" +
      "for(var i=0;i<cards.length;i++){if(String(cards[i].textContent||'').indexOf(" +
      JSON.stringify(name) + ")>=0)return String(cards[i].textContent||'');}return '';})()");
  };
  const findRep = async function (name) {
    const out = await ask("/api/reps?q=" + encodeURIComponent(name),
      { headers: { cookie: ownerCookie } });
    return ((out.body && out.body.representatives) || []).filter(function (one) {
      return one && one.name === name;
    })[0] || null;
  };
  const applyFilters = async function (values, test) {
    await page.setValue("#repFilterCountry", values.country || "");
    await page.setValue("#repFilterRegion", values.region || "");
    await page.setValue("#repFilterStatus", values.status || "");
    await page.setValue("#repFilterQ", values.q || "");
    await page.click("#repFilterGo");
    return test ? waitList(test) : null;
  };
  const shape = async function (tag) {
    const out = await page.ev("(function(){return {inner:window.innerWidth," +
      "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
      "lang:document.documentElement.lang,dir:document.documentElement.dir," +
      "viewport:Boolean(document.querySelector('meta[name=viewport]'))," +
      "title:document.title};})()");
    ok(label + ": the representatives page " + tag + " fits the screen with its viewport and title",
      out && out.viewport === true && Boolean(out.title) &&
      out.width <= out.inner + 1 && out.bodyW <= out.inner + 1, JSON.stringify(out));
    return out;
  };

  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  ok(label + ": the command page loads so the owner can sign in for the representatives",
    opened && await page.waitFor("document.getElementById('p') !== null", 8000));
  await wait(150);
  page.errors.length = 0;
  await page.setValue("#p", OWNER_PASS);
  await page.submit("#f");
  const signed = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in before the representatives checks", signed);
  if (!signed) return;
  const went = await page.goto("/irx-reps.html");
  const central = await page.waitFor("!document.getElementById('central').classList.contains('hidden') && " +
    "document.getElementById('repFilterCountry') !== null && " +
    "document.getElementById('repFilterRegion') !== null && " +
    "document.getElementById('repFilterStatus') !== null && " +
    "document.getElementById('repFilterQ') !== null && " +
    "document.getElementById('repPageInfo') !== null && " +
    "document.getElementById('repPagePrev') !== null && " +
    "document.getElementById('repPageNext') !== null", 10000);
  ok(label + ": the owner's central management shows the list with its filters and pages",
    went && central);
  if (!central) return;
  const shapeFa = await shape("in Persian");
  ok(label + ": the representatives page opens in Persian, right to left",
    shapeFa && shapeFa.lang === "fa" && shapeFa.dir === "rtl", JSON.stringify(shapeFa));
  await page.click("[data-irx-lang='en']");
  const english = await page.waitFor("document.documentElement.lang === 'en' && " +
    "document.documentElement.dir === 'ltr'", 4000);
  ok(label + ": the language switch turns the representatives page to English, left to right",
    english === true);
  await shape("in English");

  /* The two representatives of this viewport, created through the page's own
     form: each keeps its own country, region and email. The search names the
     representative being created, so the first page of a grown network still
     shows the one just made. */
  const createRep = async function (one) {
    await page.setValue("#repFilterQ", one.name);
    await page.setValue("#repName", one.name);
    await page.setValue("#repEmail", one.email);
    await page.setValue("#repCountry", one.country);
    await page.setValue("#repRegion", one.region);
    await page.click("#createRep");
    const state = await waitList(function (list) {
      return list.names.indexOf(one.name) !== -1;
    });
    return state && state.names.indexOf(one.name) !== -1 ? state : null;
  };
  const madeOne = await createRep(first);
  ok(label + ": the owner creates the first representative in the page form",
    madeOne !== null, madeOne ? "" : await page.ev("document.getElementById('note').textContent"));
  const madeTwo = await createRep(second);
  ok(label + ": the owner creates the second representative in the page form",
    madeTwo !== null, madeTwo ? "" : await page.ev("document.getElementById('note').textContent"));
  const listedBoth = await applyFilters({ q: "Browser Rep" }, function (one) {
    return one.count === (suffix === "phone" ? 2 : 4) &&
      one.names.indexOf(first.name) !== -1 && one.names.indexOf(second.name) !== -1;
  });
  ok(label + ": the search lists both representatives of this viewport together",
    listedBoth && listedBoth.names.indexOf(first.name) !== -1 &&
    listedBoth.names.indexOf(second.name) !== -1 && listedBoth.count === (suffix === "phone" ? 2 : 4),
    JSON.stringify(listedBoth && { count: listedBoth.count, names: listedBoth.names }).slice(0, 240));
  const repOne = await findRep(first.name);
  const repTwo = await findRep(second.name);
  const repOneId = String((repOne && repOne.id) || "");
  const repTwoId = String((repTwo && repTwo.id) || "");
  ok(label + ": both representatives are registered with their own country and region",
    repOne && repTwo && repOneId.indexOf("REP-") === 0 && repTwoId.indexOf("REP-") === 0 &&
    repOne.status === "registered" && repTwo.status === "registered" &&
    repOne.country === first.country && repOne.region === first.region &&
    repTwo.country === second.country && repTwo.region === second.region,
    JSON.stringify([repOne && repOne.status, repTwo && repTwo.status,
      repOne && repOne.country, repTwo && repTwo.country]).slice(0, 200));
  if (!madeOne || !madeTwo || !repOneId || !repTwoId) return;

  /* The one road from registered to active, walked by the page's own buttons:
     each step is sent, the list reloads, and the card shows the new status. */
  const cardHas = function (name, status) {
    return "(function(){var cards=document.querySelectorAll('#reps .card');" +
      "for(var i=0;i<cards.length;i++){var c=cards[i];" +
      "if(String(c.textContent||'').indexOf(" + JSON.stringify(name) + ")>=0){" +
      "var p=c.querySelector('.pill');return Boolean(p)&&String(p.textContent||'').trim()===" +
      JSON.stringify(status) + ";}}return false;})()";
  };
  for (const step of ["under_review", "approved", "active"]) {
    const clicked = await page.click("[data-status='" + repOneId + "|" + step + "']");
    const moved = clicked && await page.waitFor(cardHas(first.name, step), 10000);
    ok(label + ": the owner walks the representative along the road to " + step, moved);
  }
  const walked = await findRep(first.name);
  ok(label + ": the first representative is active after the three steps, the second still registered",
    walked && walked.status === "active" && repTwo && repTwo.status === "registered",
    JSON.stringify([walked && walked.status]).slice(0, 120));

  /* The customer the owner gives to the active representative from the page:
     the second is not active yet and is given nothing. */
  const buyerMade = await ask("/api/action", { method: "POST", headers: headers(ownerCookie),
    body: JSON.stringify({ type: "buyer-create", company: "Browser Rep Customer " + suffix,
      country: "Germany", requestId: "browser-rep-customer-" + suffix }) });
  const buyerId = String((buyerMade.body && buyerMade.body.id) || "");
  ok(label + ": the buyer the representative will follow is created",
    buyerMade.status === 200 && buyerId.indexOf("BUY-") === 0, buyerMade.text.slice(0, 120));
  await page.setValue("#repCustomer", buyerId);
  await page.click("[data-assign='" + repOneId + "']");
  const assignUntil = Date.now() + 10000;
  let assignedCard = "";
  while (Date.now() < assignUntil) {
    assignedCard = await cardText(first.name);
    if (assignedCard.indexOf("1 customer") >= 0) break;
    await wait(120);
  }
  ok(label + ": the owner gives the buyer to the representative from the page, and its card counts one customer",
    assignedCard.indexOf("1 customer") >= 0, assignedCard.slice(0, 200));

  /* The filters, each one narrowing the network to the one representative it
     names: country, region, status, and the words of a search. Every check
     asks for the other representative from the one showing before it, so a
     stale list can never satisfy the next check. */
  const byCountry = await applyFilters({ country: second.country, q: suffix }, function (one) {
    return one.count === 1 && one.names[0] === second.name && one.info.indexOf("total 1") >= 0;
  });
  ok(label + ": the country and the search narrow the network to the one representative in that country",
    byCountry && byCountry.count === 1 && byCountry.names[0] === second.name &&
    byCountry.info.indexOf("total 1") >= 0, JSON.stringify(byCountry && {
      count: byCountry.count, names: byCountry.names, info: byCountry.info }).slice(0, 240));
  const byRegion = await applyFilters({ region: first.region, q: suffix }, function (one) {
    return one.count === 1 && one.names[0] === first.name && one.info.indexOf("total 1") >= 0;
  });
  ok(label + ": the region and the search narrow the network to the one representative in that region",
    byRegion && byRegion.count === 1 && byRegion.names[0] === first.name &&
    byRegion.info.indexOf("total 1") >= 0, JSON.stringify(byRegion && {
      count: byRegion.count, names: byRegion.names, info: byRegion.info }).slice(0, 240));
  const byStatus = await applyFilters({ status: "registered", q: suffix }, function (one) {
    return one.count === 1 && one.names[0] === second.name && one.info.indexOf("total 1") >= 0;
  });
  ok(label + ": the status and the search narrow the network to the registered representative",
    byStatus && byStatus.count === 1 && byStatus.names[0] === second.name &&
    byStatus.info.indexOf("total 1") >= 0, JSON.stringify(byStatus && {
      count: byStatus.count, names: byStatus.names, info: byStatus.info }).slice(0, 240));
  const byEmail = await applyFilters({ q: first.email }, function (one) {
    return one.count === 1 && one.names[0] === first.name && one.info.indexOf("total 1") >= 0;
  });
  ok(label + ": a search by the address finds that one representative alone",
    byEmail && byEmail.count === 1 && byEmail.names[0] === first.name &&
    byEmail.info.indexOf("total 1") >= 0, JSON.stringify(byEmail && {
      count: byEmail.count, names: byEmail.names, info: byEmail.info }).slice(0, 240));
  const byName = await applyFilters({ q: second.name }, function (one) {
    return one.count === 1 && one.names[0] === second.name && one.info.indexOf("total 1") >= 0;
  });
  ok(label + ": a search by name finds the second representative alone",
    byName && byName.count === 1 && byName.names[0] === second.name &&
    byName.info.indexOf("total 1") >= 0, JSON.stringify(byName && {
      count: byName.count, names: byName.names, info: byName.info }).slice(0, 240));
  const badCountry = await applyFilters({ country: "UAE", q: suffix }, function (one) {
    return one.note.indexOf("two letters") >= 0 && one.count === 0;
  });
  ok(label + ": a country that is not two letters is refused and named in the page's note",
    badCountry && badCountry.note.indexOf("two letters") >= 0 && badCountry.count === 0,
    JSON.stringify(badCountry && { note: badCountry.note }).slice(0, 200));
  const resetList = await applyFilters({ q: suffix }, function (one) {
    return one.note === "" && one.count === 2 && one.info.indexOf("total 2") >= 0;
  });
  ok(label + ": clearing the refused country brings back both representatives",
    resetList && resetList.count === 2 && resetList.note === "" &&
    resetList.info.indexOf("total 2") >= 0, JSON.stringify(resetList && {
      count: resetList.count, info: resetList.info, note: resetList.note }).slice(0, 240));

  /* Twenty-two more representatives, so the network of this viewport fills
     more than one page: the page's Prev and Next move between twenty rows
     and the four that remain, and the page never overflows with them. */
  const bulk = [];
  let bulkOk = 0;
  for (let i = 1; i <= 22; i += 1) {
    const one = { name: "Bulk Rep " + suffix + " " + i,
      email: "browser.bulk." + suffix + "." + i + "@example.com", country: "IN", region: "Punjab" };
    bulk.push(one);
    const made = await ask("/api/reps", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", name: one.name, email: one.email,
        country: one.country, region: one.region }) });
    if (made.status === 200) bulkOk += 1;
  }
  const bulkFirst = await findRep(bulk[0].name);
  const bulkLast = await findRep(bulk[21].name);
  ok(label + ": twenty-two more representatives fill the network beyond one page",
    bulkOk === 22 && bulkFirst && bulkLast &&
    bulkFirst.status === "registered" && bulkLast.status === "registered",
    JSON.stringify([bulkOk, bulkFirst && bulkFirst.id, bulkLast && bulkLast.id]).slice(0, 200));
  const firstPage = await applyFilters({ q: suffix }, function (one) {
    return one.count === 20 && one.info.indexOf("page 1 of 2") >= 0;
  });
  ok(label + ": the first page shows twenty of the twenty-four representatives, Prev disabled and Next enabled",
    firstPage && firstPage.count === 20 && firstPage.info.indexOf("page 1 of 2") >= 0 &&
    firstPage.info.indexOf("total 24") >= 0 && firstPage.prev === true &&
    firstPage.next === false && firstPage.names[0] === first.name &&
    firstPage.names[1] === second.name && firstPage.names[19] === bulk[17].name &&
    firstPage.width <= firstPage.inner + 1 && firstPage.bodyW <= firstPage.inner + 1,
    JSON.stringify(firstPage && { count: firstPage.count, info: firstPage.info,
      first: firstPage.names[0], last: firstPage.names[19] }).slice(0, 240));
  await page.click("#repPageNext");
  const secondPage = await waitList(function (one) {
    return one.count === 4 && one.info.indexOf("page 2 of 2") >= 0;
  });
  ok(label + ": Next shows the second page of four rows, Prev enabled and Next disabled",
    secondPage && secondPage.count === 4 && secondPage.info.indexOf("page 2 of 2") >= 0 &&
    secondPage.info.indexOf("total 24") >= 0 && secondPage.prev === false &&
    secondPage.next === true && secondPage.names[0] === bulk[18].name &&
    secondPage.names[3] === bulk[21].name && secondPage.names.indexOf(first.name) === -1,
    JSON.stringify(secondPage && { count: secondPage.count, info: secondPage.info,
      names: secondPage.names }).slice(0, 240));
  await page.click("#repPagePrev");
  const pageBack = await waitList(function (one) {
    return one.count === 20 && one.info.indexOf("page 1 of 2") >= 0;
  });
  ok(label + ": Prev returns to the first page of twenty rows",
    pageBack && pageBack.count === 20 && pageBack.prev === true && pageBack.next === false,
    JSON.stringify(pageBack && { count: pageBack.count, info: pageBack.info }).slice(0, 200));
  await page.shot("reps-" + viewport.name);

  /* The account invited for this representative's repId: it signs in on the
     page, opens its own dashboard, and never sees the second representative,
     though a search names it and another dashboard is asked for. The accept
     shares the hourly allowance of the public forms, so this scenario asks
     from its own forwarded address, as the other forms keep theirs. */
  const repEmail = "browser.rep.acct." + suffix + "@example.com";
  const repAccount = await inviteAccount(ownerCookie, "Browser Rep Account " + suffix,
    repEmail, "sales", "", { repId: repOneId }, "203.0.113.81");
  ok(label + ": an account is invited for the representative's own repId",
    repAccount && repAccount.invited && repAccount.invited.status === 200 &&
    repAccount.signed && repAccount.signed.status === 200,
    JSON.stringify({ invited: repAccount && repAccount.invited && repAccount.invited.status,
      signed: repAccount && repAccount.signed && repAccount.signed.status,
      error: (repAccount && repAccount.signed && repAccount.signed.body &&
        repAccount.signed.body.error) || "" }).slice(0, 200));
  if (!repAccount || !repAccount.cookie) return;
  const repLogin = await page.ev("(function(){return fetch('/api/auth/login',{method:'POST'," +
    "headers:{'content-type':'application/json','x-irx-csrf':'1'}," +
    "body:JSON.stringify({email:" + JSON.stringify(repEmail) + ",password:" + JSON.stringify(PASS) + "})" +
    "}).then(function(r){return r.text().then(function(t){var b=null;try{b=JSON.parse(t);}catch(e){}" +
    "return {status:r.status,ok:Boolean(b&&b.ok===true)};});});})()");
  ok(label + ": the representative's account signs in in the browser",
    repLogin && repLogin.status === 200 && repLogin.ok === true, JSON.stringify(repLogin));
  const again = await page.goto("/irx-reps.html");
  const mineShown = await page.waitFor("document.getElementById('mine') !== null && " +
    "!document.getElementById('mine').classList.contains('hidden') && " +
    "document.getElementById('myDash') !== null && " +
    "document.getElementById('myDash').textContent.indexOf(" + JSON.stringify(first.name) + ") >= 0",
    10000);
  ok(label + ": the representative's account opens its own dashboard, not the central management",
    again && mineShown);
  if (!mineShown) return;
  const dashView = await page.ev("(function(){var mine=document.getElementById('mine');" +
    "var dash=document.getElementById('myDash');var myRep=document.getElementById('myRep');" +
    "var where=document.getElementById('where');var central=document.getElementById('central');" +
    "return {shown:mine?!mine.classList.contains('hidden'):false," +
    "centralHidden:central?central.classList.contains('hidden'):false," +
    "dash:dash?String(dash.textContent||''):'',rep:myRep?String(myRep.textContent||''):''," +
    "where:where?String(where.textContent||''):''," +
    "body:String(document.body.textContent||'')," +
    "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
    "inner:window.innerWidth,dir:document.documentElement.dir};})()");
  ok(label + ": the dashboard shows this representative's own record, its buyer customer and its counts",
    dashView && dashView.shown === true && dashView.centralHidden === true &&
    dashView.dash.indexOf(first.name) >= 0 && dashView.dash.indexOf(repOneId) >= 0 &&
    dashView.dash.indexOf(first.country) >= 0 && dashView.dash.indexOf(first.region) >= 0 &&
    dashView.dash.indexOf(buyerId) >= 0 && dashView.dash.indexOf("lead") >= 0 &&
    dashView.dash.indexOf("customers 1") >= 0 && dashView.dash.indexOf("missions 0") >= 0 &&
    dashView.dash.indexOf("introductions 0") >= 0 && dashView.rep.indexOf(first.name) >= 0 &&
    dashView.rep.indexOf(first.email) >= 0 && dashView.rep.indexOf("active") >= 0 &&
    dashView.where.indexOf(repOneId) >= 0,
    JSON.stringify(dashView && { dash: dashView.dash.slice(0, 220),
      rep: dashView.rep.slice(0, 140) }).slice(0, 340));
  ok(label + ": the second representative is nowhere on the representative's own page",
    dashView && dashView.body.indexOf(second.name) === -1 &&
    dashView.body.indexOf(repTwoId) === -1 && dashView.body.indexOf(second.email) === -1,
    JSON.stringify(dashView && { second: second.name, two: repTwoId }).slice(0, 200));
  ok(label + ": the representative's dashboard fits the screen without horizontal overflow",
    dashView && dashView.dir === "ltr" && dashView.width <= dashView.inner + 1 &&
    dashView.bodyW <= dashView.inner + 1,
    JSON.stringify(dashView && { width: dashView.width, bodyW: dashView.bodyW,
      inner: dashView.inner }).slice(0, 200));

  /* What the signed-in representative's own session reads: its dashboard
     alone, a search for the second never widens it, and another dashboard
     named by repId is refused with 403 records:own. */
  const repApi = await page.ev("(function(){var own=null;var other=null;" +
    "return fetch('/api/rep-dashboard').then(function(r){return r.json().then(function(b){" +
    "own={status:r.status,ok:Boolean(b&&b.ok===true),scope:b&&b.scope,repId:b&&b.repId};" +
    "return fetch('/api/rep-dashboard?repId='+encodeURIComponent(" + JSON.stringify(repTwoId) + "));" +
    "});}).then(function(r){return r.json().then(function(b){" +
    "other={status:r.status,ok:Boolean(b&&b.ok===true),permission:b&&b.permission};" +
    "return {own:own,other:other};});});})()");
  ok(label + ": the representative reads its own dashboard, and another dashboard is refused with 403 records:own",
    repApi && repApi.own && repApi.own.status === 200 && repApi.own.ok === true &&
    repApi.own.scope === "own" && repApi.own.repId === repOneId &&
    repApi.other && repApi.other.status === 403 && repApi.other.ok === false &&
    repApi.other.permission === "records:own", JSON.stringify(repApi).slice(0, 240));
  const repList = await page.ev("(function(){return fetch('/api/reps?q='+" +
    "encodeURIComponent(" + JSON.stringify(second.name) + "))" +
    ".then(function(r){return r.json().then(function(b){return {status:r.status,ok:Boolean(b&&b.ok===true)," +
    "total:b&&b.total,names:(b&&b.representatives||[]).map(function(x){return x&&x.name;})};});});})()");
  ok(label + ": a search by another representative's name never widens the representative's own list",
    repList && repList.status === 200 && repList.ok === true && repList.total === 0 &&
    repList.names.length === 0, JSON.stringify(repList).slice(0, 200));

  /* The marketing of the representative in the page: a campaign at its own
     cost, a cost on it and a local market invitation under an alias; the
     public list shows the alias only and no direct contact. */
  const marketingShown = await page.waitFor("document.getElementById('marketingBox') !== null && " +
    "!document.getElementById('marketingBox').classList.contains('hidden') && " +
    "document.getElementById('myMarketing') !== null && " +
    "document.getElementById('myMarketing').textContent.indexOf('no campaign yet') >= 0", 10000);
  ok(label + ": the representative's marketing section is open with no campaign yet", marketingShown);
  const campaignTitle = "Browser Local Campaign " + suffix;
  await page.setValue("#mkTitle", campaignTitle);
  await page.setValue("#mkChannel", "referral");
  await page.setValue("#mkCountry", first.country);
  await page.setValue("#mkRegion", first.region);
  await page.setValue("#mkProduct", "Pistachios");
  await page.setValue("#mkNote", "the representative's own campaign");
  await page.click("#createCampaign");
  const campaignMade = await page.waitFor("(function(){var m=document.getElementById('myMarketing');" +
    "if(!m)return false;var c=m.querySelector('[data-campaign]');" +
    "return Boolean(c)&&String(c.textContent||'').indexOf(" + JSON.stringify(campaignTitle) + ")>=0;})()", 10000);
  ok(label + ": the representative records its own campaign in the page", campaignMade);
  const campaignId = await page.ev("(function(){var c=document.querySelector('#myMarketing [data-campaign]');" +
    "return c?String(c.getAttribute('data-campaign')||''):'';})()");
  await page.setValue("#mkCostCampaign", campaignId);
  await page.setValue("#mkCostAmount", "12500");
  await page.setValue("#mkCostCurrency", "USD");
  await page.setValue("#mkCostDay", "2026-12-23");
  await page.setValue("#mkCostRef", "Browser local booth");
  await page.click("#addCost");
  const costMade = await page.waitFor("(function(){var m=document.getElementById('myMarketing');" +
    "if(!m)return false;var t=String(m.textContent||'');" +
    "return t.indexOf('12500 USD')>=0&&t.indexOf('Browser local booth')>=0;})()", 10000);
  ok(label + ": the representative records the campaign's own cost and its total in the page",
    campaignId.indexOf("CMP-") === 0 && costMade);
  const localEmail = "local.buyer." + suffix + "@example.com";
  const localCompany = "Browser Local Company " + suffix;
  const localAlias = "Browser Local Partner " + suffix;
  await page.setValue("#mkInvCampaign", campaignId);
  await page.setValue("#mkInvCountry", first.country);
  await page.setValue("#mkInvRegion", first.region);
  await page.setValue("#mkInvProduct", "Pistachios");
  await page.setValue("#mkInvCompany", localCompany);
  await page.setValue("#mkInvContact", "Browser Local Buyer");
  await page.setValue("#mkInvEmail", localEmail);
  await page.setValue("#mkInvPhone", "+90 555 000 4321");
  await page.setValue("#mkInvAlias", localAlias);
  await page.setValue("#mkInvNote", "invited for the local market");
  await page.click("#createInvite");
  const inviteShown = await page.waitFor("(function(){var m=document.getElementById('myMarketing');" +
    "if(!m)return false;var t=String(m.textContent||'');" +
    "return t.indexOf(" + JSON.stringify(localAlias) + ")>=0&&" +
    "t.indexOf(" + JSON.stringify(localCompany) + ")>=0;})()", 10000);
  ok(label + ": the representative introduces and invites its local market in the page", inviteShown);
  const publicList = await page.ev("(function(){return fetch('/api/public/rep-invites?country='+" +
    "encodeURIComponent(" + JSON.stringify(first.country) + "))" +
    ".then(function(r){return r.text().then(function(t){return {status:r.status,text:t};});});})()");
  ok(label + ": the public list shows the local market invitation under the alias only, with no direct contact",
    publicList && publicList.status === 200 &&
    publicList.text.indexOf(localAlias) >= 0 &&
    publicList.text.indexOf(localCompany) === -1 &&
    publicList.text.indexOf(localEmail) === -1 &&
    publicList.text.indexOf("+90 555 000 4321") === -1 &&
    publicList.text.indexOf(repOneId) === -1 &&
    publicList.text.indexOf(campaignTitle) === -1,
    JSON.stringify(publicList && { status: publicList.status,
      text: publicList.text.slice(0, 200) }).slice(0, 280));
  const otherMarketing = await page.ev("(function(){return fetch('/api/rep-marketing?repId='+" +
    "encodeURIComponent(" + JSON.stringify(repTwoId) + "))" +
    ".then(function(r){return r.json().then(function(b){return {status:r.status,permission:b&&b.permission};});});})()");
  ok(label + ": another representative's marketing is refused to the representative with 403 records:own",
    otherMarketing && otherMarketing.status === 403 &&
    otherMarketing.permission === "records:own", JSON.stringify(otherMarketing).slice(0, 160));
  await page.shot("reps-marketing-" + viewport.name);
  await page.shot("reps-dashboard-" + viewport.name);
  /* Three refusals are asked for on purpose: the country that is not two
     letters (400), the dashboard of another representative (403) and the
     marketing of another representative (403) are logged by the browser as
     failed loads; every other error is a fault. */
  const stray = page.errors.filter(function (one) {
    return one.indexOf("migration-status") === -1 && one.indexOf("country=UAE") === -1 &&
      one.indexOf("/api/rep-dashboard?repId=") === -1 &&
      one.indexOf("/api/rep-marketing?repId=") === -1;
  });
  ok(label + ": no console error and no uncaught exception on the representatives pages",
    stray.length === 0, stray.join(" | ").slice(0, 320));
}

/* The banners of the site in the real browser: the owner records a banner at
   the home page, one in the freight services and one in the air services on the
   command page, and the home page shows each one at its own place only — the
   home banner on the home page and the freight and air banners in their own
   service categories — with the public words alone and no note. A banner whose
   days are over and one whose days have not come are not shown; the page fits
   the screen and its console is clean. */
async function bannersScenario(page, viewport) {
  const label = "banners/" + viewport.name;
  const suffix = viewport.name;
  const dayAt = function (offset) {
    return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  };
  const from = dayAt(-2);
  const to = dayAt(2);
  const titles = { home: "Browser Home Banner " + suffix,
    freight: "Browser Freight Banner " + suffix, air: "Browser Air Banner " + suffix,
    past: "Browser Past Banner " + suffix, later: "Browser Later Banner " + suffix };
  page.errors.length = 0;
  const opened = await page.goto("/irx-command.html");
  ok(label + ": the command page loads so the owner can record a banner",
    opened && await page.waitFor("document.getElementById('p') !== null", 8000));
  await wait(150);
  page.errors.length = 0;
  await page.setValue("#p", OWNER_PASS);
  await page.submit("#f");
  const signed = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in before the banner checks", signed);
  if (!signed) return;
  await page.ev("location.hash = '#/banners'");
  const bannersShown = await page.waitFor("document.getElementById('bannerForm') !== null && " +
    "document.getElementById('bnTitle') !== null && " +
    "document.getElementById('bnPlacement') !== null && " +
    "document.getElementById('bnStarts') !== null && " +
    "document.getElementById('bnEnds') !== null && " +
    "document.querySelectorAll('#view h1').length >= 1", 10000);
  ok(label + ": the command page opens the banners view with its form and its title",
    bannersShown);
  if (!bannersShown) return;
  const createBanner = async function (title, placement, starts, ends) {
    await page.setValue("#bnTitle", title);
    await page.setValue("#bnPlacement", placement);
    await page.setValue("#bnStarts", starts);
    await page.setValue("#bnEnds", ends);
    await page.setValue("#bnNote", "private note " + suffix);
    await page.click("#bannerForm button[type='submit']");
    return page.waitFor("(function(){var v=document.getElementById('view');" +
      "return Boolean(v)&&String(v.textContent||'').indexOf(" + JSON.stringify(title) + ")>=0;})()", 10000);
  };
  const madeHome = await createBanner(titles.home, "home", from, to);
  ok(label + ": the owner records a home page banner in the command page", madeHome);
  const madeFreight = await createBanner(titles.freight, "freight", from, to);
  const madeAir = await createBanner(titles.air, "air", from, to);
  ok(label + ": the owner records a freight services banner and an air services banner",
    madeFreight && madeAir);
  const madePast = await createBanner(titles.past, "home", dayAt(-20), dayAt(-10));
  const madeLater = await createBanner(titles.later, "air", dayAt(10), dayAt(20));
  ok(label + ": the owner records a banner whose days are over and one whose days have not come",
    madePast && madeLater);
  await page.goto("/");
  const homeShown = await page.waitFor("(function(){var b=document.getElementById('adverts');" +
    "if(!b||b.hidden)return false;" +
    "var t=String(b.textContent||'');" +
    "return t.indexOf(" + JSON.stringify(titles.home) + ")>=0&&" +
    "t.indexOf(" + JSON.stringify(titles.freight) + ")===-1&&" +
    "t.indexOf(" + JSON.stringify(titles.air) + ")===-1&&" +
    "t.indexOf(" + JSON.stringify(titles.past) + ")===-1;})()", 10000);
  ok(label + ": the home page shows the home banner alone, never the freight, the air or the past one",
    homeShown);
  const catsShown = await page.waitFor("(function(){var f=document.querySelector('[data-banner-cat=\"freight\"]');" +
    "var a=document.querySelector('[data-banner-cat=\"air\"]');" +
    "if(!f||f.hidden||!a||a.hidden)return false;" +
    "var ft=String(f.textContent||''),at=String(a.textContent||'');" +
    "return ft.indexOf(" + JSON.stringify(titles.freight) + ")>=0&&" +
    "ft.indexOf(" + JSON.stringify(titles.home) + ")===-1&&" +
    "at.indexOf(" + JSON.stringify(titles.air) + ")>=0&&" +
    "at.indexOf(" + JSON.stringify(titles.later) + ")===-1;})()", 10000);
  ok(label + ": the freight and air service categories show their own banners alone, never the home banner or a future one",
    catsShown);
  const pruned = await page.ev("(function(){var b=document.body;" +
    "var t=String(b?b.textContent:'');" +
    "var band=document.getElementById('adverts');" +
    "return {past:t.indexOf(" + JSON.stringify(titles.past) + ")," +
    "later:t.indexOf(" + JSON.stringify(titles.later) + ")," +
    "note:t.indexOf('private note " + suffix + "')," +
    "adverts:document.querySelectorAll('.advert-label').length," +
    "home:band?band.querySelectorAll('.advert').length:0," +
    "width:document.documentElement.scrollWidth,bodyW:b?b.scrollWidth:0,inner:window.innerWidth};})()");
  ok(label + ": a past banner, a banner not yet started and the private note are nowhere on the home page, and the page fits the screen",
    pruned && pruned.past === -1 && pruned.later === -1 && pruned.note === -1 &&
    pruned.adverts >= 3 && pruned.home >= 1 &&
    pruned.width <= pruned.inner + 1 && pruned.bodyW <= pruned.inner + 1,
    JSON.stringify(pruned).slice(0, 240));
  await page.shot("banners-home-" + viewport.name);
  const stray = page.errors.filter(function (one) {
    return one.indexOf("migration-status") === -1;
  });
  ok(label + ": no console error and no uncaught exception on the banner pages",
    stray.length === 0, stray.join(" | ").slice(0, 320));
}

/* ---- international member profiles and the unified communication centre:
   owner management in irx-members.html and the member's own irx-profile.html,
   phone and desktop. Fixtures are synthetic and made through the real routes;
   no external channel is called and no message leaves the test server. ---- */
async function membersScenario(page, viewport, cdp, ownerCookie) {
  const label = "members/" + viewport.name;
  const suffix = viewport.name;
  const companyName = "Browser Member Co " + suffix;
  const tradingName = companyName + " Trading";
  const memberName = "Browser Member " + suffix;
  const memberEmail = "browser.member." + suffix + "@example.com";
  const memberPhone = suffix === "phone" ? "+49 30 5550101" : "+49 30 5550102";
  const subject = "Browser member inquiry " + suffix;
  const originalText = "پیام اصلی آزمایشی " + suffix;
  const translationText = "Browser translation " + suffix;
  const noteText = "Browser private internal note " + suffix;
  const forwardIp = viewport.name === "phone" ? "203.0.113.111" : "203.0.113.112";
  const browserFetch = function (target, path, method, body) {
    const opts = JSON.stringify({ method: method || "GET", hasBody: body !== undefined });
    return target.ev("(async function(){var o=" + opts + ";" +
      "var f={method:o.method,headers:{'content-type':'application/json','x-irx-csrf':'1'}};" +
      "if(o.hasBody)f.body=" + JSON.stringify(JSON.stringify(body || {})) + ";" +
      "var r=await fetch(" + JSON.stringify(path) + ",f);var t=await r.text();var b=null;" +
      "try{b=JSON.parse(t);}catch(e){}return {status:r.status,text:t,body:b};})()");
  };
  let memberPage = null;
  try {
    const partyCreated = await ask("/api/parties", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", kind: "buyer", company: companyName,
        country: "DE", city: "Berlin",
        profile: { tradingName: tradingName, registrationCountry: "DE",
          registrationNumber: "HRB " + (suffix === "phone" ? "901" : "902"),
          address: "Teststrasse 1", city: "Berlin", representativeName: memberName,
          representativePosition: "Director", businessEmail: memberEmail,
          businessPhone: memberPhone, preferredLanguage: "fa",
          businessActivities: ["wholesale"], productsServices: ["pistachios"] } }) });
    const partyId = String((partyCreated.body && partyCreated.body.party &&
      partyCreated.body.party.id) || "");
    ok(label + ": an international company is registered for the browser member scenario",
      partyCreated.status === 200 && partyId.indexOf("BUY-") === 0,
      partyCreated.text.slice(0, 180));
    if (!partyId) return;
    const invited = await ask("/api/accounts", { method: "POST", headers: headers(ownerCookie),
      body: JSON.stringify({ action: "invite", name: memberName, email: memberEmail,
        role: "sales", partyId: partyId,
        profile: { country: "DE", city: "Berlin", address: "Teststrasse 1",
          postalCode: "10115", phone: memberPhone, language: "fa",
          businessActivity: "wholesale", businessRole: "director" } }) });
    const token = String((invited.body && invited.body.token) || "");
    const accountId = String((invited.body && invited.body.account &&
      invited.body.account.id) || "");
    const accepted = await ask("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwardIp },
      body: JSON.stringify({ token: token, password: PASS }) });
    ok(label + ": the invited member account is created with its international profile and company",
      invited.status === 200 && Boolean(token) && accountId.indexOf("USR-") === 0 &&
      accepted.status === 200, invited.text.slice(0, 180));

    page.errors.length = 0;
    const opened = await page.goto("/irx-command.html");
    ok(label + ": the command page opens so the owner can sign in for the members page",
      opened && await page.waitFor("document.getElementById('p') !== null", 8000));
    await wait(150);
    page.errors.length = 0;
    await page.setValue("#p", OWNER_PASS);
    await page.submit("#f");
    const signed = await page.waitFor("document.getElementById('view') !== null && " +
      "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
    ok(label + ": the owner signs in before the member directory checks", signed);
    if (!signed) return;
    page.errors.length = 0;
    const went = await page.goto("/irx-members.html");
    const ready = await page.waitFor("document.getElementById('dirMsg') !== null && " +
      "String(document.getElementById('dirMsg').textContent || '').indexOf('Members:') >= 0", 12000);
    ok(label + ": the member management page opens and reads the directory",
      went && ready);
    if (!ready) return;
    await page.setValue("#dirQ", companyName);
    await page.setValue("#dirCountry", "DE");
    await page.setValue("#dirLang", "fa");
    await page.click("#dirLoad");
    const found = await page.waitFor("(function(){var m=document.getElementById('dirMembers');" +
      "var c=document.getElementById('dirCompanies');var mt=String(m?m.textContent:'');" +
      "var ct=String(c?c.textContent:'');return mt.indexOf(" + JSON.stringify(memberName) + ")>=0 && " +
      "ct.indexOf(" + JSON.stringify(companyName) + ")>=0;})()", 10000);
    ok(label + ": the management directory filters by country and language and shows the member and company",
      found);
    const openedCompany = await page.ev("(function(){var rows=document.querySelectorAll('#dirCompanies tr');" +
      "for(var i=0;i<rows.length;i++){if(String(rows[i].textContent||'').indexOf(" +
      JSON.stringify(companyName) + ")>=0){var b=rows[i].querySelector('button[data-company]');" +
      "if(b){b.click();return true;}}}return false;})()");
    const detailShown = await page.waitFor("(function(){var d=document.getElementById('profileDetail');" +
      "var t=String(d?d.textContent:'');return t.indexOf(" + JSON.stringify(companyName) + ")>=0 && " +
      "t.indexOf(" + JSON.stringify(memberEmail) + ")>=0 && t.indexOf('HRB')>=0;})()", 8000);
    ok(label + ": opening the company shows its private business profile to management",
      openedCompany && detailShown);

    await page.click("[data-tab='inbox']");
    const inboxShown = await page.waitFor("document.getElementById('inItems') !== null && " +
      "document.getElementById('newSubject') !== null && document.getElementById('inLoad') !== null", 8000);
    ok(label + ": the unified inbox tab opens with the conversation form", inboxShown);
    if (!inboxShown) return;
    await page.setValue("#newSubject", subject);
    await page.setValue("#newMember", accountId);
    await page.setValue("#newParty", partyId);
    await page.setValue("#newChannel", "internal");
    await page.setValue("#newDue", "2026-12-31");
    await page.setValue("#newFollowNote", "pilot follow-up " + suffix);
    await page.click("#newCreate");
    const created = await page.waitFor("(function(){var d=document.getElementById('convDetail');" +
      "return Boolean(d)&&String(d.textContent||'').indexOf(" + JSON.stringify(subject) + ")>=0 && " +
      "document.getElementById('mText')!==null;})()", 10000);
    ok(label + ": management creates a conversation for the member and company in the inbox",
      created);
    if (!created) return;
    await page.setValue("#mDir", "out");
    await page.setValue("#mLang", "fa");
    await page.setValue("#mText", originalText);
    await page.setValue("#mTrLang", "en");
    await page.setValue("#mTrText", translationText);
    await page.click("#mSend");
    const sent = await page.waitFor("(function(){var d=document.getElementById('convDetail');" +
      "var t=String(d?d.textContent:'');return t.indexOf(" + JSON.stringify(originalText) + ")>=0 && " +
      "t.indexOf(" + JSON.stringify(translationText) + ")>=0;})()", 10000);
    ok(label + ": the multilingual message keeps its original and the optional translation in the page",
      sent);
    await page.setValue("#nText", noteText);
    await page.click("#nAdd");
    const noted = await page.waitFor("(function(){var d=document.getElementById('convDetail');" +
      "return Boolean(d)&&String(d.textContent||'').indexOf(" + JSON.stringify(noteText) + ")>=0 && " +
      "document.querySelector('#convDetail .msg.internal')!==null;})()", 10000);
    ok(label + ": the internal management note is shown apart from member-visible messages",
      noted);

    const ownerInbox = await ask("/api/inbox?memberId=" + encodeURIComponent(accountId),
      { headers: { cookie: ownerCookie } });
    const ownerConv = ((ownerInbox.body && ownerInbox.body.conversations) || []).filter(function (one) {
      return one && one.subject === subject;
    })[0] || {};
    ok(label + ": management reads the conversation with its note, message and follow-up over HTTP",
      ownerInbox.status === 200 && ownerConv.id && ownerConv.memberId === accountId &&
      ownerConv.partyId === partyId &&
      JSON.stringify(ownerConv.notes || []).indexOf(noteText) >= 0 &&
      JSON.stringify(ownerConv.messages || []).indexOf(originalText) >= 0 &&
      JSON.stringify(ownerConv.messages || []).indexOf(translationText) >= 0 &&
      ownerConv.followUp && ownerConv.followUp.due === "2026-12-31",
      JSON.stringify(ownerConv).slice(0, 220));

    memberPage = await openPage(cdp, viewport);
    memberPage.errors.length = 0;
    const portalOpened = await memberPage.goto("/irx-portal.html");
    ok(label + ": the portal opens for the member's own profile checks",
      portalOpened && await memberPage.waitFor("document.getElementById('in') !== null", 8000));
    await signIn(memberPage, memberEmail, PASS);
    const memberSigned = await memberPage.waitFor("document.querySelector('#pathPick') !== null", 10000);
    ok(label + ": the invited member signs in for the profile checks", memberSigned);
    if (!memberSigned) return;
    memberPage.errors.length = 0;
    const profileOpened = await memberPage.goto("/irx-profile.html");
    const profileReady = await memberPage.waitFor("(function(){var n=document.getElementById('name');" +
      "var c=document.getElementById('cTrading');var p=document.getElementById('companyPanel');" +
      "return Boolean(n&&c&&p)&&p.style.display!=='none'&&n.value===" + JSON.stringify(memberName) +
      "&&c.value===" + JSON.stringify(tradingName) + ";})()", 10000);
    ok(label + ": the member profile page shows the individual and linked company details",
      profileOpened && profileReady);
    if (!profileReady) return;

    await memberPage.setValue("#country", "DEU");
    await memberPage.click("#save");
    const badCountry = await memberPage.waitFor("String(document.getElementById('msg').textContent||'')" +
      ".indexOf('two-letter')>=0", 5000);
    await memberPage.setValue("#country", "FR");
    await memberPage.setValue("#phone", "abc");
    await memberPage.click("#save");
    const badPhone = await memberPage.waitFor("String(document.getElementById('msg').textContent||'')" +
      ".indexOf('phone number may contain')>=0", 5000);
    ok(label + ": the profile page refuses a country that is not two letters and a phone with letters",
      badCountry && badPhone);
    const expectedErrors = memberPage.errors.filter(function (one) {
      return !/status of 400|400 \(Bad Request\)/.test(String(one || ""));
    });
    ok(label + ": the refused profile attempts raise no unexpected console error",
      expectedErrors.length === 0, expectedErrors.join(" | ").slice(0, 240));
    memberPage.errors.length = 0;
    await memberPage.setValue("#city", "Lyon");
    await memberPage.setValue("#address", "Rue de la Test 1");
    await memberPage.setValue("#postalCode", "69001");
    await memberPage.setValue("#phone", "+33 4 55 00 11 22");
    await memberPage.setValue("#language", "ar");
    await memberPage.setValue("#cTrading", tradingName + " Lyon");
    await memberPage.setValue("#cCity", "Lyon");
    await memberPage.setValue("#cCountry", "FR");
    await memberPage.click("#save");
    const saved = await memberPage.waitFor("(function(){var m=document.getElementById('msg');" +
      "var c=document.getElementById('country');var l=document.getElementById('language');" +
      "var t=document.getElementById('cTrading');var city=document.getElementById('city');" +
      "return Boolean(m&&c&&l&&t&&city)&&String(m.textContent||'').indexOf('Profile')>=0&&" +
      "c.value==='FR'&&l.value==='ar'&&city.value==='Lyon'&&t.value===" +
      JSON.stringify(tradingName + " Lyon") + ";})()", 10000);
    ok(label + ": the member updates the international profile and company from the profile page",
      saved);
    const profileApi = await browserFetch(memberPage, "/api/profile");
    ok(label + ": the updated profile is read back from the server for the member",
      profileApi.status === 200 && profileApi.body && profileApi.body.ok === true &&
      profileApi.body.account && profileApi.body.account.profile &&
      profileApi.body.account.profile.country === "FR" &&
      profileApi.body.account.profile.city === "Lyon" &&
      profileApi.body.account.profile.language === "ar" &&
      profileApi.body.account.profile.phone === "+33 4 55 00 11 22" &&
      profileApi.body.company && profileApi.body.company.profile &&
      profileApi.body.company.profile.tradingName === tradingName + " Lyon",
      profileApi.text.slice(0, 240));

    const memberDirectory = await browserFetch(memberPage, "/api/members?country=FR&language=ar");
    const ownRow = ((memberDirectory.body && memberDirectory.body.members) || []).filter(function (one) {
      return one && one.id === accountId;
    })[0] || {};
    ok(label + ": a non-management member gets the directory with private contact details withheld",
      memberDirectory.status === 200 && memberDirectory.body && memberDirectory.body.ok === true &&
      ownRow.contactWithheld === true && ownRow.email === undefined &&
      memberDirectory.text.indexOf(memberEmail) === -1,
      memberDirectory.text.slice(0, 220));
    const memberInbox = await browserFetch(memberPage, "/api/inbox");
    const memberConv = ((memberInbox.body && memberInbox.body.conversations) || []).filter(function (one) {
      return one && one.subject === subject;
    })[0] || {};
    ok(label + ": the member sees the member-visible conversation and translation, never the internal note",
      memberInbox.status === 200 && memberConv.id === ownerConv.id &&
      JSON.stringify(memberConv.messages || []).indexOf(originalText) >= 0 &&
      JSON.stringify(memberConv.messages || []).indexOf(translationText) >= 0 &&
      memberConv.notes === undefined && memberConv.history === undefined &&
      memberInbox.text.indexOf(noteText) === -1,
      memberInbox.text.slice(0, 220));
    const anonymousMembers = await ask("/api/members");
    const anonymousInbox = await ask("/api/inbox");
    const anonymousProfile = await ask("/api/profile");
    ok(label + ": member, inbox and profile routes stay closed without a session",
      anonymousMembers.status === 401 && anonymousInbox.status === 401 &&
      anonymousProfile.status === 401);
    const shape = await memberPage.ev("(function(){return {inner:window.innerWidth," +
      "width:document.documentElement.scrollWidth,bodyW:document.body.scrollWidth," +
      "title:document.title};})()");
    ok(label + ": the profile page fits the screen with no horizontal overflow",
      shape && shape.inner > 0 && shape.width <= shape.inner + 1 &&
      shape.bodyW <= shape.inner + 1 && Boolean(shape.title), JSON.stringify(shape));
    const memberErrors = memberPage.errors.filter(function (one) {
      return !/status of 400|400 \(Bad Request\)/.test(String(one || ""));
    });
    ok(label + ": the member profile and conversation checks have no unexpected console error",
      memberErrors.length === 0, memberErrors.join(" | ").slice(0, 280));
    const ownerErrors = page.errors.filter(function (one) {
      return one.indexOf("migration-status") === -1;
    });
    ok(label + ": the member management page has no unexpected console error",
      ownerErrors.length === 0, ownerErrors.join(" | ").slice(0, 280));
  } catch (err) {
    ok(label + ": the member profile and communication browser scenario completes", false,
      (err && err.message) || String(err));
  } finally {
    try { if (memberPage) await memberPage.dispose(); } catch (err) { /* gone */ }
  }
}

/* The commission truth of a deal when the cost file cannot be read (degraded):
   the server names the failure (degraded, costReadError, confidence uncertain), the
   finance panel shows a warning, and the invoice form says the figure is the deal
   record's and not a verified one. The warning is shown in English and in Persian,
   the healthy deal carries no warning, and after the fault is removed the page
   returns to its normal state. Phone and desktop. */
async function degradedTruthScenario(page, viewport, faultFile) {
  const label = "degraded/" + viewport.name;
  page.errors.length = 0;
  await page.goto("/irx-command.html");
  await page.ev("(function(){try{localStorage.setItem('irx.lang','en');}catch(e){}})()");
  await page.goto("/irx-command.html");
  await page.waitFor("document.getElementById('p') !== null || " +
    "document.getElementById('view') !== null", 8000);
  if (await page.ev("Boolean(document.getElementById('p'))")) {
    await page.setValue("#p", OWNER_PASS);
    await page.submit("#f");
  }
  const ready = await page.waitFor("document.getElementById('view') !== null && " +
    "document.querySelectorAll('#view .kpis .kpi').length >= 5", 10000);
  ok(label + ": the owner signs in before the degraded commission-truth checks", ready);
  if (!ready) return;
  page.errors.length = 0;
  const owner = await login("owner@example.com", OWNER_PASS);
  const ownerCookie = owner.cookie;
  try {
    fs.writeFileSync(faultFile, "on");
    /* The server's own answer while the cost read fails for DEAL-000005: the truth
       row of that deal is the fallback and says it is degraded with its reason. */
    const report = await ask("/api/report", { headers: { cookie: ownerCookie } });
    const rows = (report.body && report.body.commissionTruthRows) || [];
    const degradedRow = rows.filter(function (one) {
      return one && one.dealId === "DEAL-000005";
    })[0] || {};
    const healthyRow = rows.filter(function (one) {
      return one && one.dealId === "DEAL-000006";
    })[0] || {};
    ok(label + ": the report names the unreadable cost file as degraded with its reason",
      report.status === 200 && degradedRow.degraded === true &&
      degradedRow.confidence === "uncertain" &&
      String(degradedRow.costReadError || "").indexOf("simulated cost read failure") >= 0 &&
      degradedRow.source === "deal-record" &&
      report.body.commissionTruth &&
      report.body.commissionTruth.degraded === 1 &&
      healthyRow.degraded === false && healthyRow.confidence === "fallback",
      JSON.stringify({ report: report.status, degradedRow: degradedRow,
        healthy: healthyRow, block: report.body && report.body.commissionTruth })
        .slice(0, 260));

    await page.ev("location.hash = '#/finance'");
    const finShown = await page.waitFor("document.getElementById('financeTruth') !== null && " +
      "document.getElementById('invDeal') !== null && " +
      "document.getElementById('invDeal').options.length > 0", 10000);
    const finWarnShown = await page.waitFor(
      "(function(){var f=document.getElementById('financeTruth');if(!f)return false;" +
      "return (f.textContent||'').indexOf('Warning: the cost file could not be read for')>=0;})()",
      10000);
    ok(label + ": the finance panel shows the degraded warning in English",
      finShown === true && finWarnShown === true,
      String(await page.ev("String((document.getElementById('financeTruth')||{}).textContent||'')"))
        .slice(0, 220));

    await page.ev("(function(){var s=document.getElementById('invDeal');s.value='DEAL-000005';" +
      "s.dispatchEvent(new Event('change',{bubbles:true}));return s.value;})()");
    const invWarn = await page.waitFor(
      "(function(){var i=document.getElementById('invTruth');if(!i)return false;" +
      "var t=i.textContent||'';return t.indexOf('warning: the cost file could not be read')>=0 && " +
      "t.indexOf('(deal-record)')>=0;})()", 10000);
    const invText = String(await page.ev("String((document.getElementById('invTruth')||{}).textContent||'')"));
    ok(label + ": the invoice prefill shows the warning for the degraded deal and not a verified figure",
      invWarn === true && invText.indexOf("not a verified one") >= 0,
      invText.slice(0, 220));

    await page.ev("(function(){var s=document.getElementById('invDeal');s.value='DEAL-000006';" +
      "s.dispatchEvent(new Event('change',{bubbles:true}));return s.value;})()");
    const invHealthy = await page.waitFor(
      "(function(){var i=document.getElementById('invTruth');if(!i)return false;" +
      "var t=i.textContent||'';return t.indexOf('Prefilled from commission truth')>=0 && " +
      "t.indexOf('warning:')===-1;})()", 10000);
    ok(label + ": the healthy deal carries no warning in the invoice prefill",
      invHealthy === true,
      String(await page.ev("String((document.getElementById('invTruth')||{}).textContent||'')"))
        .slice(0, 200));

    /* Persian: the same warning is shown in the page's own language (RTL). */
    if (viewport.name === "phone") await page.click("#burger");
    await page.click("#lang [data-lang='fa']");
    const faOn = await page.waitFor("document.documentElement.lang === 'fa'", 5000);
    if (viewport.name === "phone") await page.click("#veil");
    await page.ev("location.hash = '#/'");
    await page.waitFor("location.hash === '#/' && document.getElementById('view') !== null", 5000);
    await page.ev("location.hash = '#/finance'");
    const faShown = await page.waitFor("(function(){var s=document.getElementById('invDeal');" +
      "if(!s)return false;for(var i=0;i<s.options.length;i++){" +
      "if(String(s.options[i].value)==='DEAL-000005')return true;}return false;})()", 10000);
    const faWarn = await page.waitFor(
      "(function(){var f=document.getElementById('financeTruth');if(!f)return false;" +
      "return (f.textContent||'').indexOf('هشدار: خواندن فایل هزینه')>=0;})()", 10000);
    const faPicked = await page.ev("(function(){var s=document.getElementById('invDeal');" +
      "if(!s)return '';s.value='DEAL-000005';" +
      "s.dispatchEvent(new Event('change',{bubbles:true}));return String(s.value);})()");
    const faInv = await page.waitFor(
      "(function(){var i=document.getElementById('invTruth');if(!i)return false;" +
      "return (i.textContent||'').indexOf('هشدار: فایل هزینه')>=0;})()", 10000);
    const faShape = await page.ev("(function(){return {inner:window.innerWidth," +
      "scroll:document.documentElement.scrollWidth," +
      "body:document.body?document.body.scrollWidth:0,dir:document.documentElement.dir};})()");
    const faDiag = await page.ev("(function(){var f=document.getElementById('financeTruth');" +
      "var i=document.getElementById('invTruth');var s=document.getElementById('invDeal');" +
      "return {fin:String((f&&f.textContent)||'').slice(0,120)," +
      "inv:String((i&&i.textContent)||'').slice(0,120)," +
      "deal:String((s&&s.value)||''),lang:document.documentElement.lang};})()");
    ok(label + ": the Persian finance panel and invoice prefill show the warning without overflow",
      faOn === true && faShown === true && faWarn === true && faPicked === "DEAL-000005" &&
      faInv === true && faShape &&
      faShape.dir === "rtl" && faShape.scroll <= faShape.inner + 1 &&
      faShape.body <= faShape.inner + 1,
      JSON.stringify({ faOn: faOn, faShown: faShown, faWarn: faWarn, faPicked: faPicked,
        faInv: faInv, faShape: faShape, faDiag: faDiag }).slice(0, 420));
    if (viewport.name === "phone") await page.click("#burger");
    await page.click("#lang [data-lang='en']");
    const enOn = await page.waitFor("document.documentElement.lang === 'en'", 5000);
    if (viewport.name === "phone") await page.click("#veil");
    ok(label + ": the English switch returns the finance view to LTR", enOn === true);

    /* The fault is removed: the page returns to its normal state. */
    fs.rmSync(faultFile, { force: true });
    await page.ev("location.hash = '#/'");
    await page.waitFor("location.hash === '#/' && document.getElementById('view') !== null", 5000);
    await page.ev("location.hash = '#/finance'");
    await page.waitFor("(function(){var s=document.getElementById('invDeal');" +
      "if(!s)return false;for(var i=0;i<s.options.length;i++){" +
      "if(String(s.options[i].value)==='DEAL-000005')return true;}return false;})()", 10000);
    const normalAgain = await page.waitFor(
      "(function(){var f=document.getElementById('financeTruth');if(!f)return false;" +
      "var t=f.textContent||'';return t.indexOf('Source')>=0 && t.indexOf('Warning:')===-1;})()",
      10000);
    await page.ev("(function(){var s=document.getElementById('invDeal');s.value='DEAL-000005';" +
      "s.dispatchEvent(new Event('change',{bubbles:true}));return s.value;})()");
    const invNormal = await page.waitFor(
      "(function(){var i=document.getElementById('invTruth');if(!i)return false;" +
      "var t=i.textContent||'';return t.indexOf('Prefilled from commission truth')>=0 && " +
      "t.indexOf('warning:')===-1;})()", 10000);
    ok(label + ": after the fault is removed the finance panel and the invoice prefill are normal",
      normalAgain === true && invNormal === true,
      String(await page.ev("String((document.getElementById('financeTruth')||{}).textContent||'')"))
        .slice(0, 200));
    await layout(page, label);
    await cleanErrors(page, label + " finance");
  } finally {
    try { fs.rmSync(faultFile, { force: true }); } catch (err) {}
  }
}

async function architectureScenario(buyerPage, ownerPage, viewport, data) {
  const label = "architecture/" + viewport.name;
  const browserFetch = function (page, path, method, body) {
    const opts = JSON.stringify({ method: method || "GET", hasBody: body !== undefined });
    return page.ev("(async function(){var o=" + opts + ";" +
      "var f={method:o.method,headers:{'content-type':'application/json','x-irx-csrf':'1'}};" +
      "if(o.hasBody)f.body=" + JSON.stringify(JSON.stringify(body || {})) + ";" +
      "var r=await fetch(" + JSON.stringify(path) + ",f);var t=await r.text();var b=null;" +
      "try{b=JSON.parse(t);}catch(e){}return {status:r.status,text:t,body:b};})()");
  };
  try {
    buyerPage.errors.length = 0;
    const opened = await buyerPage.goto("/irx-portal.html");
    ok(label + ": the portal opens for the scoped access-control check",
      opened && await buyerPage.waitFor("document.getElementById('in') !== null", 8000));
    await signIn(buyerPage, data.buyerEmail, PASS);
    const signedIn = await buyerPage.waitFor("document.querySelector('#pathPick') !== null", 10000);
    ok(label + ": the scoped sales account signs in for the route checks", signedIn);
    if (!signedIn) return;
    const buyerCheckExisting = await browserFetch(buyerPage, "/api/acquisition", "POST",
      { action: "check", company: data.companyName, country: "DE" });
    const buyerCheckNew = await browserFetch(buyerPage, "/api/acquisition", "POST",
      { action: "check", company: "No Such Browser Registry Co", country: "ZZ" });
    ok(label + ": the scoped browser account receives the same redacted duplicate answer for existing and new names",
      buyerCheckExisting.status === 200 && buyerCheckNew.status === 200 &&
      buyerCheckExisting.body && buyerCheckNew.body &&
      buyerCheckExisting.body.detailed === false && buyerCheckExisting.body.redacted === true &&
      JSON.stringify(buyerCheckExisting.body) === JSON.stringify(buyerCheckNew.body) &&
      buyerCheckExisting.body.state === undefined &&
      buyerCheckExisting.body.matched === undefined &&
      buyerCheckExisting.text.indexOf(data.companyName) === -1 &&
      buyerCheckExisting.text.indexOf(data.companyId) === -1 &&
      buyerCheckExisting.text.indexOf(data.contactEmail) === -1,
      JSON.stringify([buyerCheckExisting, buyerCheckNew]).slice(0, 240));
    const buyerCompany = await browserFetch(buyerPage, "/api/company?id=" +
      encodeURIComponent(data.companyId));
    ok(label + ": the scoped browser account cannot open the unrelated company 360 view",
      buyerCompany.status === 403 &&
      buyerCompany.text.indexOf(data.companyName) === -1 &&
      buyerCompany.text.indexOf(data.contactEmail) === -1,
      buyerCompany.text.slice(0, 180));
    const buyerDemand = await browserFetch(buyerPage, "/api/demand-intel");
    const buyerDemandList = await browserFetch(buyerPage, "/api/demand-intel", "POST",
      { action: "list" });
    const buyerStale = await browserFetch(buyerPage, "/api/acquisition", "POST",
      { action: "stale", days: 1 });
    const buyerOpportunity = await browserFetch(buyerPage, "/api/opportunity?caseId=" +
      encodeURIComponent(data.caseId));
    const buyerReferrals = await browserFetch(buyerPage, "/api/referrals");
    ok(label + ": the scoped browser account is refused the internal demand, opportunity and referral routes",
      buyerDemand.status === 403 && buyerDemandList.status === 403 &&
      buyerStale.status === 403 && buyerOpportunity.status === 403 &&
      buyerReferrals.status === 403,
      JSON.stringify([buyerDemand.status, buyerDemandList.status, buyerStale.status,
        buyerOpportunity.status, buyerReferrals.status]));
    const buyerProducts = await browserFetch(buyerPage, "/api/products?q=" +
      encodeURIComponent(data.productName));
    ok(label + ": the scoped browser account's product list carries no other supplier's identity or contact",
      buyerProducts.status === 200 &&
      buyerProducts.text.indexOf(data.productSupplier) === -1 &&
      buyerProducts.text.indexOf(data.productEmail) === -1,
      buyerProducts.text.slice(0, 180));
    const buyerPublic = await browserFetch(buyerPage, "/api/public/products?q=" +
      encodeURIComponent(data.productName));
    ok(label + ": the public product route answers in the browser without the supplier identity or contact",
      buyerPublic.status === 200 && buyerPublic.text.indexOf(data.productName) >= 0 &&
      buyerPublic.text.indexOf(data.productSupplier) === -1 &&
      buyerPublic.text.indexOf(data.productEmail) === -1,
      buyerPublic.text.slice(0, 180));
    const buyerErrors = buyerPage.errors.filter(function (one) {
      return !/status of 403/i.test(String(one || ""));
    });
    ok(label + ": the scoped browser checks have no unexpected console error",
      buyerErrors.length === 0, buyerErrors.join(" | "));

    ownerPage.errors.length = 0;
    const ownerOpen = await ownerPage.goto("/irx-company.html?id=" +
      encodeURIComponent(data.companyId));
    ok(label + ": the company page opens for the owner route checks",
      ownerOpen && await ownerPage.waitFor("document.getElementById('in') !== null", 8000));
    await signIn(ownerPage, "owner@example.com", OWNER_PASS);
    const ownerReady = await ownerPage.waitFor("document.getElementById('look') !== null", 10000);
    ok(label + ": the owner signs in for the architecture routes", ownerReady);
    if (!ownerReady) return;
    const ownerCheck = await browserFetch(ownerPage, "/api/acquisition", "POST",
      { action: "check", company: data.companyName, country: "DE" });
    ok(label + ": the authorized owner browser check names the matched record",
      ownerCheck.status === 200 && ownerCheck.body && ownerCheck.body.detailed === true &&
      ownerCheck.body.state === "definite" &&
      (ownerCheck.body.matched || []).some(function (one) {
        return one.id === data.companyId && one.company === data.companyName;
      }),
      JSON.stringify(ownerCheck.body).slice(0, 240));
    const ownerProducts = await browserFetch(ownerPage, "/api/products?q=" +
      encodeURIComponent(data.productName));
    const ownerDemand = await browserFetch(ownerPage, "/api/demand-intel?product=" +
      encodeURIComponent(data.productName));
    const ownerOutreach = await browserFetch(ownerPage, "/api/outreach?id=" +
      encodeURIComponent(data.outreachId));
    const ownerReferrals = await browserFetch(ownerPage, "/api/referrals?id=" +
      encodeURIComponent(data.referralId));
    const ownerOpportunity = await browserFetch(ownerPage, "/api/opportunity?caseId=" +
      encodeURIComponent(data.caseId));
    ok(label + ": the owner browser routes for products, demand, outreach, referrals and opportunity all answer",
      ownerProducts.status === 200 &&
      ownerProducts.body && ownerProducts.body.products.some(function (one) {
        return one.name === data.productName;
      }) &&
      ownerDemand.status === 200 && ownerOutreach.status === 200 &&
      ownerOutreach.body && ownerOutreach.body.outreach &&
      ownerOutreach.body.outreach.id === data.outreachId &&
      ownerReferrals.status === 200 && ownerReferrals.body && ownerReferrals.body.referral &&
      ownerReferrals.body.referral.id === data.referralId &&
      ownerOpportunity.status === 200 && ownerOpportunity.body &&
      ownerOpportunity.body.opportunity &&
      ownerOpportunity.body.opportunity.id === data.caseId,
      JSON.stringify([ownerProducts.status, ownerDemand.status, ownerOutreach.status,
        ownerReferrals.status, ownerOpportunity.status]).slice(0, 200));
    await cleanErrors(ownerPage, label + " owner");
  } catch (err) {
    ok(label + ": the architecture browser scenario completes", false,
      (err && err.message) || String(err));
  }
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
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: "",
    IRX_COST_FAULT_FILE: COST_FAULT_FILE, IRX_COST_FAULT_DEAL: "DEAL-000005"
  });
  const server = spawn(process.execPath,
    [nodePath.join(__dirname, "browser-fault-server.js")], {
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
        destCountry: "DE", incoterm: "CIF", deliveryPlace: "Hamburg warehouse",
        port: "Hamburg" }) });
    const exportCaseId = String((caseExport.body && caseExport.body.id) || "");
    const caseDomestic = await ask("/api/requests", { method: "POST",
      headers: headers(buyerCookie),
      body: JSON.stringify({ product: "Dates", qty: "40 tons", path: "domestic",
        destCountry: "DE" }) });
    ok("the buyer account has an export and a domestic case for the portal",
      buyerCookie && caseExport.status === 200 && caseDomestic.status === 200);
    const browserSupplier = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "supplier-create",
        name: "Browser Delivery Supplier", product: "Saffron",
        requestId: "browser-delivery-supplier" }) });
    const deliveryOffer = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "offer-create", caseId: exportCaseId,
        side: "supplier", supplierId: String((browserSupplier.body || {}).id || ""),
        price: "4200", currency: "USD", incoterm: "CIF", readyDays: 6,
        transitDays: 14, requestId: "browser-delivery-offer" }) });
    const deliveryDeal = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "deal-create", caseId: exportCaseId,
        offerId: String((deliveryOffer.body || {}).id || ""),
        requestId: "browser-delivery-deal" }) });
    const deliveryDealId = String((deliveryDeal.body && deliveryDeal.body.id) || "");
    ok("the chosen offer makes the buyer's deal with its delivery commitment",
      browserSupplier.status === 200 && deliveryOffer.status === 200 &&
      deliveryDeal.status === 200 && deliveryDealId.indexOf("DEAL-") === 0,
      deliveryDeal.text.slice(0, 160));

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
    const portalData = { email: "browser.buyer@example.com",
      dealId: deliveryDealId,
      followup: "browser-check-" + String(Math.round(Math.random() * 1e6)),
      delivery: { incoterm: "CIF", deliveryPlace: "Hamburg warehouse",
        port: "Hamburg", destCountry: "DE", readyDays: 6, transitDays: 14 } };
    /* The owner's desk adds a follow-up to the buyer's export case: the buyer's
       own copy of the case shows the line and the step the case stands on. */
    const browserFollowup = await ask("/api/action", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ type: "case-task-add", caseId: exportCaseId,
        title: portalData.followup, dueDate: "2026-12-30",
        requestId: "browser-case-followup" }) });
    ok("a follow-up is added to the buyer's case for the portal",
      browserFollowup.status === 200 && Boolean((browserFollowup.body || {}).answer) &&
      Boolean(browserFollowup.body.answer.task),
      browserFollowup.text.slice(0, 160));
    const portalListingData = { supplierEmail: "browser.s1@example.com",
      otherSupplierEmail: "browser.s2@example.com",
      buyerEmail: "browser.buyer@example.com" };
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

    /* ---- the architecture routes the real browser checks: one product, one
       public demand record, one provider referral and one prepared invitation ---- */
    const archProductName = "Browser Architecture Saffron";
    const archProductSupplier = "Browser Architecture Supplier";
    const archProductEmail = "browser.arch.supplier@example.com";
    const archProductDiscover = await ask("/api/products", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "discover", product: archProductName, category: "food",
        unit: "kg", source: "public trade directory",
        sourceUrl: "https://directory.example/browser-architecture",
        evidence: "the directory lists the browser architecture product" }) });
    const archProductRegister = await ask("/api/products", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "register", product: archProductName,
        supplierName: archProductSupplier, email: archProductEmail, confirmed: true,
        moq: "5 kg", unit: "kg" }) });
    const archDemand = await ask("/api/demand-intel", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "add", title: "Browser architecture demand",
        product: archProductName, category: "food", country: "DE", qty: "15",
        unit: "kg", path: "import", source: "public procurement portal",
        sourceUrl: "https://tender.example/browser-architecture",
        evidence: "published demand notice", sourceQuality: 5,
        publishedAt: "2026-12-28" }) });
    const archProvider = await ask("/api/providers", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ name: "Browser Architecture Logistics", country: "IR",
        kinds: ["forwarder"], licence: { number: "B-ARCH-1", validUntil: "2028-01-01" },
        contact: { email: "browser.arch.provider@example.com" } }) });
    const archProviderId = String(archProvider.body && archProvider.body.provider &&
      archProvider.body.provider.id || "");
    const archReferral = await ask("/api/referrals", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "create", providerId: archProviderId,
        customerPartyId: companyId, basis: "fixed_fee", fixedMinor: 5000,
        currency: "USD" }) });
    const archReferralId = String(archReferral.body && archReferral.body.referral &&
      archReferral.body.referral.id || "");
    const archOutreach = await ask("/api/outreach", { method: "POST",
      headers: headers(ownerCookie),
      body: JSON.stringify({ action: "prepare", partyId: companyId,
        purpose: "cooperation", template: "initial", channel: "email",
        product: archProductName,
        registrationLink: "/irx-portal.html?invite=browser-architecture" }) });
    const archOutreachId = String(archOutreach.body && archOutreach.body.outreach &&
      archOutreach.body.outreach.id || "");
    const archData = { companyId: companyId, companyName: "Browser 360 Co",
      contactEmail: "browser.360@example.com", caseId: companyData.caseId,
      productName: archProductName, productSupplier: archProductSupplier,
      productEmail: archProductEmail, buyerEmail: "browser.buyer@example.com",
      outreachId: archOutreachId, referralId: archReferralId };
    ok("the browser architecture fixture records are ready",
      archProductDiscover.status === 200 && archProductRegister.status === 200 &&
      archDemand.status === 200 && archProvider.status === 200 &&
      archReferral.status === 200 && archOutreach.status === 200 &&
      Boolean(archProviderId) && Boolean(archReferralId) && Boolean(archOutreachId),
      JSON.stringify([archProductDiscover.status, archProductRegister.status,
        archDemand.status, archProvider.status, archReferral.status,
        archOutreach.status]).slice(0, 200));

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
      const pageSix = await openPage(cdp, viewport);
      try {
        await portalListingsScenario(pageSix, viewport, portalListingData);
      } finally { await pageSix.dispose(); }
      const pageSeven = await openPage(cdp, viewport);
      try {
        await catalogueScenario(pageSeven, viewport);
      } finally { await pageSeven.dispose(); }
      const pageEight = await openPage(cdp, viewport);
      try {
        await meetingsScenario(pageEight, viewport);
      } finally { await pageEight.dispose(); }
      const pageNine = await openPage(cdp, viewport);
      try {
        await contractDealScenario(pageNine, viewport, cdp);
      } finally { await pageNine.dispose(); }
      const pageTen = await openPage(cdp, viewport);
      try {
        await layoutScenario(pageTen, viewport);
      } finally { await pageTen.dispose(); }
      const pageEleven = await openPage(cdp, viewport);
      try {
        await repsScenario(pageEleven, viewport, ownerCookie);
      } finally { await pageEleven.dispose(); }
      const pageTwelve = await openPage(cdp, viewport);
      try {
        await bannersScenario(pageTwelve, viewport);
      } finally { await pageTwelve.dispose(); }
      const pageThirteen = await openPage(cdp, viewport);
      try {
        await degradedTruthScenario(pageThirteen, viewport, COST_FAULT_FILE);
      } finally { await pageThirteen.dispose(); }
      const pageFourteen = await openPage(cdp, viewport);
      const pageFifteen = await openPage(cdp, viewport);
      try {
        await architectureScenario(pageFourteen, pageFifteen, viewport, archData);
      } finally {
        await pageFourteen.dispose();
        await pageFifteen.dispose();
      }
      const pageSixteen = await openPage(cdp, viewport);
      try {
        await membersScenario(pageSixteen, viewport, cdp, ownerCookie);
      } finally { await pageSixteen.dispose(); }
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
    try { fs.rmSync(COST_FAULT_FILE, { force: true }); } catch (err) {}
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
