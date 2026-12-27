/* The build runs this: the server is started for real, with a password set, and
   asked the questions that matter — what an anonymous caller gets, what the
   owner gets, and whether the site still answers. It runs in memory mode (no
   database is set here) and touches nothing outside this build: no file, no
   record, no outside host. A failure fails the publish. */

const { spawn } = require("child_process");
const nodePath = require("path");

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");

const PORT = 8099;
const BASE = "http://127.0.0.1:" + PORT;
const PASSWORD = "build-check-only-not-a-real-password";

const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 120) + ")" : ""));
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function blockedResetTest() {
  const port = 8100;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "postgresql://user:secret@ep-live-host.example/neondb?sslmode=require",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  delete env.IRX_ENV;
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askBlocked(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    return { status: res.status, headers: res.headers, text: await res.text() };
  }

  let up = false;
  try {
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askBlocked("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) {
      ok("the blocked-environment server starts without opening the configured database", false, log);
      return;
    }

    const login = await askBlocked("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the blocked-environment owner signs in", login.status === 200 && cookie.indexOf("irx_session=") === 0,
      "status " + login.status);

    const headers = { cookie: cookie };
    const before = await askBlocked("/api/state", { headers: headers });
    let beforeState = {};
    try { beforeState = JSON.parse(before.text); } catch (err) {}
    const reset = await askBlocked("/api/reset", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: "{}"
    });
    let resetBody = {};
    try { resetBody = JSON.parse(reset.text); } catch (err) {}
    ok("a reset in a blocked environment returns 503", reset.status === 503 && resetBody.storage === true,
      "status " + reset.status + ", body " + reset.text.slice(0, 100));

    const after = await askBlocked("/api/state", { headers: headers });
    let afterState = {};
    try { afterState = JSON.parse(after.text); } catch (err) {}
    ok("a blocked reset leaves the document and version unchanged",
      before.status === 200 && after.status === 200 &&
      JSON.stringify(beforeState.data) === JSON.stringify(afterState.data) &&
      beforeState.version === afterState.version,
      String(beforeState.version) + " to " + String(afterState.version));
  } catch (err) {
    ok("the blocked reset HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* A request that never follows a redirect and never throws on a status: the
   status itself is what is being tested. */
async function ask(path, options) {
  const opts = Object.assign({ redirect: "manual" }, options || {});
  const res = await fetch(BASE + path, opts);
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text };
}

/* A live process with no identity: no owner password and no write key. Every
   write route is closed, while the public site and the public form keep working.
   A live process with no identity is closed to its own records as well: the document,
   the supplier queue and the report answer 401, because a process nobody signed into
   is a process that has not been set up, and its records are not for the public.
   Nothing is written here, so the version must not move, and no database is opened. */
async function productionOpenTest() {
  const port = 8101;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "production",
    OWNER_PASSWORD: "",
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askOpen(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    return { status: res.status, headers: res.headers, text: await res.text() };
  }

  let up = false;
  try {
    for (let i = 0; i < 60; i += 1) {
      try {
        /* The health line answers 503 when a required dependency — the database
           of a live process — is not there, so the process being up is an answer
           with the dependency block, not only a 200. */
        const res = await askOpen("/api/health");
        if (res.status === 200 || res.status === 503) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) {
      ok("the live process without an identity starts", false, log);
      return;
    }

    const health = await askOpen("/api/health");
    let healthBody = {};
    try { healthBody = JSON.parse(health.text); } catch (err) {}
    ok("the live process without an identity says it is open", healthBody.auth === false,
      health.text.slice(0, 120));
    ok("a live process with no database answers its health 503 and names the missing dependency",
      health.status === 503 && healthBody.ok === false &&
      healthBody.dependencies && healthBody.dependencies.database &&
      healthBody.dependencies.database.required === true &&
      healthBody.dependencies.database.ok === false &&
      healthBody.dependencies.database.storage === "memory",
      "status " + health.status + " " + health.text.slice(0, 160));
    ok("the failed health answer carries its request id and no connection string",
      /^RQ-/.test(String(health.headers.get("x-irx-request-id") || "")) &&
      healthBody.requestId === health.headers.get("x-irx-request-id") &&
      health.text.indexOf("postgresql://") === -1,
      health.text.slice(0, 140));

    const home = await askOpen("/");
    ok("the public catalogue still answers", home.status === 200, "status " + home.status);

    const showcase = await askOpen("/api/public/showcase");
    ok("the public showcase still answers", showcase.status === 200, "status " + showcase.status);

    const rfq = await askOpen("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ product: "pistachio", email: "buyer@example.com",
        company: "Nordhandel", country: "Germany", quantity: "500 kg" })
    });
    ok("a live process with no database accepts no request from the public form",
      rfq.status === 503 && rfq.text.indexOf('"storage":true') >= 0 &&
      rfq.text.indexOf("no database") >= 0, "status " + rfq.status + " " + rfq.text.slice(0, 90));
    ok("the refusal gives no request number", rfq.text.indexOf('"id":"RFQ-') === -1,
      rfq.text.slice(0, 90));
    ok("a public intake hands out no session",
      !rfq.headers.get("set-cookie"), String(rfq.headers.get("set-cookie") || "none"));

    const badRFQ = await askOpen("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ product: "pistachio", company: "Nordhandel", country: "Germany" })
    });
    ok("a request without an address is refused", badRFQ.status === 503,
      "status " + badRFQ.status);

    const weapons = await askOpen("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ product: "weapons", email: "buyer@example.com",
        company: "Nordhandel", country: "Germany" })
    });
    ok("a weapons request is refused", weapons.status === 422, "status " + weapons.status);

    const before = await askOpen("/api/state");
    ok("the document is refused on a live process with no identity", before.status === 401,
      "status " + before.status);
    const healthBefore = await askOpen("/api/health");
    let versionBefore = -1;
    try { versionBefore = JSON.parse(healthBefore.text).version; } catch (err) {}

    const write = await askOpen("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ type: "unit-toggle", id: "u01", requestId: "T-OPEN-1" })
    });
    ok("a change is refused on a live process with no identity", write.status === 401,
      "status " + write.status + ", body " + write.text.slice(0, 100));

    const reset = await askOpen("/api/reset", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: "{}"
    });
    ok("the seed reset is refused on a live process with no identity", reset.status === 401,
      "status " + reset.status);

    const intake = await askOpen("/api/intake");
    ok("the supplier queue is refused on a live process with no identity", intake.status === 401,
      "status " + intake.status);

    const report = await askOpen("/api/report");
    ok("the owner's report is refused on a live process with no identity", report.status === 401,
      "status " + report.status);

    const after = await askOpen("/api/state");
    ok("the document is still refused after a refused write", after.status === 401,
      "status " + after.status);
    const healthAfter = await askOpen("/api/health");
    let versionAfter = -2;
    try { versionAfter = JSON.parse(healthAfter.text).version; } catch (err) {}
    ok("a refused write on the open live process moves no version",
      versionAfter === versionBefore && versionBefore > 0,
      String(versionBefore) + " to " + String(versionAfter));
  } catch (err) {
    ok("the live process without an identity test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* A live process never serves its records from memory when the database it was
   given is not reachable: a change accepted there would be lost on the next
   restart and the page that made it would have been told it succeeded. This runs
   one process against a closed port on this machine — no outside host is
   contacted — and proves that it stops with the reason and serves nothing. */
async function productionCutTest() {
  const port = 8110;
  const base = "http://127.0.0.1:" + port;
  const CUT = "postgresql://user:offline@127.0.0.1:1/neondb";
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "production",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: CUT,
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  let exited = false;
  let code = null;
  child.on("exit", function (value) { exited = true; code = value; });
  try {
    let answered = false;
    for (let i = 0; i < 40 && !exited; i += 1) {
      try {
        const res = await fetch(base + "/api/health");
        if (res.status === 200) answered = true;
      } catch (err) { /* the port is not open: the process is stopping */ }
      await wait(250);
    }
    ok("a live process does not answer when its database is cut", answered === false);
    ok("a live process stops when its database is cut", exited === true, "still running");
    ok("the stop is not a success", code !== 0, "exit code " + String(code));
    ok("the stop names the database", log.indexOf("database is not reachable") >= 0,
      log.slice(0, 160));
    ok("nothing is said to fall back to memory", log.indexOf("falling back to memory") === -1,
      log.slice(0, 160));
  } finally {
    if (!exited) child.kill("SIGKILL");
  }
}

/* A live process with no database: IRX_ENV=production and DATABASE_URL is not
   set. It serves the sample records and says where they are, and it accepts no
   change of the company's: a change kept in this process only would be lost on
   the next restart and the page that made it would have been told it succeeded.
   The seed reset stays closed with 403. Nothing is written, so the version does
   not move. */
async function productionNoDbTest() {
  const port = 8111;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "production",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askLive(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    return { status: res.status, headers: res.headers, text: text };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      /* A live process with no database is up and answers 503 on its health
         line, naming the required database it does not have. */
      const res = await askLive("/api/health");
      if (res.status === 200 || res.status === 503) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the live process without a database starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const health = await askLive("/api/health");
    ok("the live process without a database says where its records are",
      health.text.indexOf('"storage":"memory"') >= 0 &&
      health.text.indexOf('"pool":false') >= 0, health.text.slice(0, 160));
    let healthBody = {};
    try { healthBody = JSON.parse(health.text); } catch (err) {}
    ok("the live process without a database answers 503 with its dependency block",
      health.status === 503 && healthBody.ok === false &&
      healthBody.dependencies && healthBody.dependencies.database &&
      healthBody.dependencies.database.required === true &&
      healthBody.dependencies.database.ok === false &&
      healthBody.dependencies.database.storage === "memory" &&
      Boolean(healthBody.requestId) &&
      healthBody.requestId === health.headers.get("x-irx-request-id"),
      "status " + health.status + " " + health.text.slice(0, 180));
    const login = await askLive("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    ok("the owner signs in to read the sample records", login.status === 200,
      "status " + login.status);
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    const headers = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
    const before = await askLive("/api/state", { headers: { cookie: cookie } });
    let versionBefore = 0;
    try { versionBefore = JSON.parse(before.text).version; } catch (err) {}
    ok("the sample records are read on the live process",
      before.status === 200 && versionBefore > 0, "status " + before.status);

    const changes = [
      ["/api/action", { type: "records", list: "contacts", requestId: "prod-nodb-1",
        rows: [{ id: "C-PROD-NODB", name: "Never kept", title: "x", channel: "x" }] }],
      ["/api/message", { fa: "پیام آزمایشی", en: "A test message", requestId: "prod-nodb-2" }],
      ["/api/action", { type: "contact-create", requestId: "prod-nodb-3",
        id: "C-PROD-NODB-2", name: "Never kept", title: "x", channel: "x" }],
      ["/api/rates", { action: "add", from: "USD", to: "EUR", rate: "0.92" }],
      ["/api/cost", { action: "open", dealId: "DEAL-000005" }],
      ["/api/reps", { action: "create", name: "Never kept",
        email: "never@example.com", country: "AE" }],
      ["/api/services", { action: "create", kind: "freight_sea", title: "Never kept",
        destination: "Hamburg", currency: "USD" }],
      ["/api/public/rfq", { product: "pistachio", email: "buyer@example.com",
        company: "Nordhandel", country: "Germany", quantity: "500 kg" }]
    ];
    for (const [path, body] of changes) {
      const answer = await askLive(path, { method: "POST", headers: headers,
        body: JSON.stringify(body) });
      let parsed = {};
      try { parsed = JSON.parse(answer.text); } catch (err) { parsed = {}; }
      ok("a live process without a database accepts no change: " + path,
        answer.status === 503 && parsed.ok === false && parsed.storage === true &&
        String(parsed.error || "").indexOf("no database") >= 0,
        "status " + answer.status + ", " + answer.text.slice(0, 120));
    }
    const liveReset = await askLive("/api/reset", { method: "POST", headers: headers,
      body: "{}" });
    let liveResetBody = {};
    try { liveResetBody = JSON.parse(liveReset.text); } catch (err) {}
    ok("the seed reset is refused on the live process",
      liveReset.status === 403 && liveResetBody.closed === true,
      "status " + liveReset.status + ", body " + liveReset.text.slice(0, 100));
    const after = await askLive("/api/state", { headers: { cookie: cookie } });
    let versionAfter = -1;
    try { versionAfter = JSON.parse(after.text).version; } catch (err) {}
    ok("no refused change moved the live document", versionAfter === versionBefore,
      String(versionBefore) + " to " + String(versionAfter));
  } catch (err) {
    ok("the live process without a database test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Errors are traceable without exposing information: every answer carries a
   request id, a failed API answer names the same id in its body and writes one
   structured line in the server log — the method, the path without its query,
   the status and the time — and the health line has a dependency block that
   answers 503 when a required database is missing. This runs a preview process
   in memory with the password set (so a read without a session is a 401) and a
   request whose query carries a marker: the marker must not reach the log and
   no stack or connection string may reach the answer. */
async function traceableErrorTest() {
  const port = 8116;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askTrace(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await askTrace("/api/health")).status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the traceable-error server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const health = await askTrace("/api/health");
    const healthId = String(health.headers.get("x-irx-request-id") || "");
    ok("a preview on memory answers its health 200 with a dependency block that is not required",
      health.status === 200 && health.body && health.body.ok === true &&
      health.body.dependencies && health.body.dependencies.database &&
      health.body.dependencies.database.required === false &&
      health.body.dependencies.database.ok === false &&
      health.body.dependencies.database.storage === "memory" &&
      health.text.indexOf("postgresql://") === -1,
      "status " + health.status + " " + health.text.slice(0, 160));
    ok("a successful answer carries the request id in its header and not in its body",
      /^RQ-/.test(healthId) && health.body && health.body.requestId === undefined,
      healthId);

    const first = await askTrace("/api/state?secret=marker-value-1&token=abc");
    const firstHeader = String(first.headers.get("x-irx-request-id") || "");
    ok("a refused read carries its request id in the header and the body, and no stack or string",
      first.status === 401 && /^RQ-/.test(firstHeader) && first.body &&
      first.body.requestId === firstHeader &&
      first.text.indexOf("marker-value-1") === -1 &&
      first.text.indexOf("postgresql://") === -1 &&
      first.text.indexOf("\"stack\"") === -1 &&
      first.text.indexOf(" at ") === -1,
      "status " + first.status + " " + first.text.slice(0, 140));

    const second = await askTrace("/api/state");
    const secondHeader = String(second.headers.get("x-irx-request-id") || "");
    ok("two answers carry two different request ids",
      second.status === 401 && /^RQ-/.test(secondHeader) &&
      secondHeader !== firstHeader, firstHeader + " / " + secondHeader);

    const unknown = await askTrace("/api/not-a-route");
    const unknownHeader = String(unknown.headers.get("x-irx-request-id") || "");
    ok("an unknown endpoint is a 404 with its request id",
      unknown.status === 404 && unknown.body && unknown.body.requestId === unknownHeader &&
      /^RQ-/.test(unknownHeader), "status " + unknown.status + " " + unknown.text.slice(0, 120));

    /* The structured line is written for the failed answer, with the same id,
       and the marker that was sent in the query never reaches the log. */
    await wait(150);
    const line = "[irx] request id=" + firstHeader +
      " method=GET path=/api/state status=401 ms=";
    ok("the failed answer writes one structured log line with its id, method, path and status",
      log.indexOf(line) >= 0, log.slice(-240));
    ok("the query string never reaches the log line",
      log.indexOf("marker-value-1") === -1 && log.indexOf("token=abc") === -1,
      log.slice(-240));
    ok("the log carries no record, no stack and no connection string",
      log.indexOf("postgresql://") === -1 && log.indexOf(" at Object.") === -1);

    const signin = await askTrace("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password" }) });
    const signinHeader = String(signin.headers.get("x-irx-request-id") || "");
    ok("a refused sign-in carries its request id and names no password",
      signin.status === 401 && /^RQ-/.test(signinHeader) && signin.body &&
      signin.body.requestId === signinHeader &&
      signin.text.indexOf(PASSWORD) === -1,
      "status " + signin.status + " " + signin.text.slice(0, 140));
    await wait(150);
    ok("the refused sign-in writes its own structured line with its id",
      log.indexOf("[irx] request id=" + signinHeader +
        " method=POST path=/api/auth/login status=401 ms=") >= 0,
      log.slice(-200));

    /* ---- 400: an empty action by the owner is refused with a reference ---- */
    const ownerLogin = await askTrace("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    ok("the owner signs in for the error-reference checks", ownerLogin.status === 200,
      "status " + ownerLogin.status);
    const ownerHead = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(ownerLogin.headers.get("set-cookie") || "").split(";")[0] };
    const badAction = await askTrace("/api/action", { method: "POST", headers: ownerHead,
      body: "{}" });
    const badActionId = String(badAction.headers.get("x-irx-request-id") || "");
    ok("a 400 answer carries its request id in the header and the body",
      badAction.status === 400 && /^RQ-/.test(badActionId) && badAction.body &&
      badAction.body.requestId === badActionId, "status " + badAction.status);
    await wait(150);
    ok("the 400 answer writes its structured line with its id",
      log.indexOf("[irx] request id=" + badActionId +
        " method=POST path=/api/action status=400 ms=") >= 0, log.slice(-200));

    /* ---- 403: an auditor (reads every row, changes none) is refused a change ---- */
    const auditorInvite = await askTrace("/api/accounts", { method: "POST", headers: ownerHead,
      body: JSON.stringify({ action: "invite", name: "Trace Auditor",
        email: "trace.auditor@example.com", role: "auditor" }) });
    const auditorToken = String((auditorInvite.body && auditorInvite.body.token) || "");
    const auditorAccept = await askTrace("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: auditorToken, password: "trace-auditor-pass-9" }) });
    const auditorLogin = await askTrace("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "trace.auditor@example.com",
        password: "trace-auditor-pass-9" }) });
    const auditorCookie = String(auditorLogin.headers.get("set-cookie") || "").split(";")[0];
    const refusedAction = await askTrace("/api/action", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: auditorCookie },
      body: "{}" });
    const refusedId = String(refusedAction.headers.get("x-irx-request-id") || "");
    ok("a 403 answer carries its request id in the header and the body, and names the missing right",
      auditorInvite.status === 200 && auditorToken.length >= 8 &&
      auditorAccept.status === 200 &&
      auditorLogin.status === 200 && auditorCookie.indexOf("irx_session=") === 0 &&
      refusedAction.status === 403 && /^RQ-/.test(refusedId) && refusedAction.body &&
      refusedAction.body.requestId === refusedId &&
      refusedAction.body.permission === "records:write",
      JSON.stringify([auditorInvite.status, auditorAccept.status, auditorLogin.status,
        refusedAction.status, refusedAction.body && refusedAction.body.permission]).slice(0, 180));
    await wait(150);
    ok("the 403 answer writes its structured line with its id",
      log.indexOf("[irx] request id=" + refusedId +
        " method=POST path=/api/action status=403 ms=") >= 0, log.slice(-200));

    /* ---- 429: wrong owner passwords close the sign-in window with a reference ---- */
    let blocked = null;
    for (let i = 0; i < 6 && !blocked; i += 1) {
      const trying = await askTrace("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ password: "wrong-owner-" + i }) });
      if (trying.status === 429) blocked = trying;
    }
    const blockedId = blocked ? String(blocked.headers.get("x-irx-request-id") || "") : "";
    ok("a 429 answer carries its request id in the header and the body",
      Boolean(blocked) && /^RQ-/.test(blockedId) && blocked.body &&
      blocked.body.requestId === blockedId, blocked ? "status " + blocked.status : "no 429");
    await wait(150);
    ok("the 429 answer writes its structured line with its id",
      Boolean(blocked) && log.indexOf("[irx] request id=" + blockedId +
        " method=POST path=/api/auth/login status=429 ms=") >= 0, log.slice(-200));

    /* ---- the path in the log masks an e-mail and a long token ---- */
    const masked = await askTrace("/api/not-a-route/private.user@example.com/" +
      "0123456789abcdef0123456789abcd");
    const maskedId = String(masked.headers.get("x-irx-request-id") || "");
    await wait(150);
    ok("an e-mail and a long token in the path stay out of the log line",
      masked.status === 404 && /^RQ-/.test(maskedId) &&
      log.indexOf("[irx] request id=" + maskedId +
        " method=GET path=/api/not-a-route/[email]/[id] status=404 ms=") >= 0 &&
      log.indexOf("private.user@example.com") === -1 &&
      log.indexOf("0123456789abcdef0123456789abcd") === -1,
      log.slice(-200));
  } catch (err) {
    ok("the traceable-error test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The collection ledger over HTTP: only a signed-in role that reads every row
   reaches it, a scoped account is refused whole (so naming another deal reads
   nothing), a change needs the owner's session with the change header, the
   second factor is asked where the role needs it, only the owner approves a
   payable reward, and a repeated money event is refused, never counted twice. */
async function collectionLedgerTest() {
  const port = 8112;
  const base = "http://127.0.0.1:" + port;
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askC(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    return { status: res.status, headers: res.headers, text: text };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await askC("/api/health")).status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the collection ledger server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    ok("the ledger is refused without a session",
      (await askC("/api/collections?deal=DEAL-000005")).status === 401);
    const login = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    const owner = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
    ok("a ledger read names the deal",
      (await askC("/api/collections", { headers: { cookie: cookie } })).status === 400);
    ok("the owner reads an empty ledger",
      (await askC("/api/collections?deal=DEAL-000005", { headers: { cookie: cookie } })).status === 200);
    const due = await askC("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "due", dealId: "DEAL-000005", currency: "USD", due: 2500 }) });
    ok("the commission due is recorded as a term", due.status === 200 &&
      due.text.indexOf('"collected":0') >= 0, due.text.slice(0, 120));
    ok("a change without the change header is refused",
      (await askC("/api/collections", { method: "POST",
        headers: { "content-type": "application/json", cookie: cookie },
        body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "H-1",
          amount: 1000, ref: "R-1" }) })).status === 401);
    const collect = await askC("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "H-1",
        amount: 1000, ref: "R-1", at: 1767225600000 }) });
    ok("a collection is recorded with its receipt", collect.status === 200 &&
      collect.text.indexOf('"collected":1000') >= 0, collect.text.slice(0, 140));
    ok("the same money event twice is a conflict, not a second record",
      (await askC("/api/collections", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "H-1",
          amount: 1000, ref: "R-1" }) })).status === 409);
    ok("an action nobody knows is refused",
      (await askC("/api/collections", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "steal", dealId: "DEAL-000005" }) })).status === 400);
    ok("a refund above what was collected is refused",
      (await askC("/api/collections", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "refund", dealId: "DEAL-000005", id: "H-2",
          amount: 5000, ref: "R-2" }) })).status === 400);
    const reward = await askC("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reward", dealId: "DEAL-000005",
        attributions: [{ repId: "REP-NONE", side: "buyer",
          approvedAt: 1767225600000, evidenced: true }] }) });
    ok("a reward for an unknown representative is refused",
      reward.status === 400 && reward.text.indexOf("REP-NONE") >= 0, reward.text.slice(0, 120));

    /* ---- OD-18: a company AI registered in the central registry earns no
       representative commission, and a company id not in the registry is refused ---- */
    const aiParty = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "Khorasan AI Co", country: "IR", registeredBy: "ai" }) });
    let aiPartyId = "";
    try { aiPartyId = String(JSON.parse(aiParty.text).party.id || ""); } catch (err) {}
    ok("a company is registered with who registered it", aiParty.status === 200 &&
      aiParty.text.indexOf('"registeredBy":"ai"') >= 0, aiParty.text.slice(0, 140));
    const aiRep = await askC("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Rehaneh Check",
        email: "rehaneh.check@example.com", country: "DE" }) });
    let aiRepId = "";
    try { aiRepId = String(JSON.parse(aiRep.text).representative.id || ""); } catch (err) {}
    ok("a representative is registered for the commission test", aiRep.status === 200 &&
      aiRepId.indexOf("REP-") === 0, aiRep.text.slice(0, 120));
    const aiReward = await askC("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-000005",
        eventId: "H-1", attributions: [{ repId: aiRepId, side: "buyer",
          approvedAt: 1767225600000, evidenced: true, partyId: aiPartyId }] }) });
    ok("a company registered by AI earns no representative commission",
      aiReward.status === 400 && aiReward.text.indexOf("registered by ai") >= 0 &&
      aiReward.text.indexOf('"ok":false') >= 0, aiReward.text.slice(0, 160));
    ok("an attribution naming a company not in the registry is refused",
      (await askC("/api/collections", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-000005",
          eventId: "H-1", attributions: [{ repId: aiRepId, side: "buyer",
            approvedAt: 1767225600000, evidenced: true, partyId: "BUY-NOPE" }] }) })).status === 404);

    /* A scoped account: invited as `sales`, it reads no ledger at all. */
    const invited = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Sara Sales",
        email: "sara.ledger@example.com", role: "sales" }) });
    let token = "";
    try { token = String(JSON.parse(invited.text).token || ""); } catch (err) {}
    await askC("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "ledger-check-9" }) });
    const salesLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "sara.ledger@example.com",
        password: "ledger-check-9" }) });
    const salesCookie = String(salesLogin.headers.get("set-cookie") || "").split(";")[0];
    const salesHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: salesCookie };
    const scoped = await askC("/api/collections?deal=DEAL-000005",
      { headers: { cookie: salesCookie } });
    ok("a scoped account reads no ledger, by its own deal id or another",
      salesLogin.status === 200 && scoped.status === 403 &&
      scoped.text.indexOf("records:all") >= 0, "status " + scoped.status);
    ok("a scoped account changes no ledger",
      (await askC("/api/collections", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "H-9",
          amount: 100, ref: "R-9" }) })).status === 403);
    ok("a scoped account cannot approve a reward",
      (await askC("/api/collections", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "reward", dealId: "DEAL-000005",
          ownerApproved: true, attributions: [] }) })).status === 403);
    ok("a reward approval names the introduction it approves",
      (await askC("/api/collections", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-000005",
          eventId: "H-1" }) })).status === 400);
    ok("a scoped account records no reward approval",
      (await askC("/api/collections", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-000005",
          eventId: "H-1", attributions: [] }) })).status === 403);

    /* ---- the buyer/supplier registry, the party link, and the Document Center ---- */
    const party = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Rafsanjan Union", country: "IR" }) });
    let partyId = "";
    try { partyId = String(JSON.parse(party.text).party.id || ""); } catch (err) {}
    ok("a supplier party is registered over HTTP", party.status === 200 &&
      partyId.indexOf("SUP-") === 0, party.text.slice(0, 120));
    ok("the same company is not registered twice over HTTP",
      (await askC("/api/parties", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "create", kind: "supplier",
          company: "Rafsanjan Union", country: "IR" }) })).status === 409);
    const linked = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "link", id: partyId, account: "USR-SUP-1",
        dealId: "DEAL-000005" }) });
    ok("a party is linked to its account and deal over HTTP", linked.status === 200 &&
      linked.text.indexOf("USR-SUP-1") >= 0, linked.text.slice(0, 140));

    const doc = await askC("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Bill of lading", kind: "certificate",
        dealId: "DEAL-000005", fileName: "bol.pdf", mime: "application/pdf",
        data: Buffer.from("hello").toString("base64") }) });
    let docId = "";
    try { docId = String(JSON.parse(doc.text).document.id || ""); } catch (err) {}
    ok("a private document is attached to the deal over HTTP", doc.status === 200 &&
      docId.indexOf("DOC-") === 0 && doc.text.indexOf("hello") < 0, doc.text.slice(0, 140));
    const listing = await askC("/api/documents?deal=DEAL-000005", { headers: { cookie: cookie } });
    ok("the document list carries its metadata and no bytes", listing.status === 200 &&
      listing.text.indexOf("Bill of lading") >= 0 && listing.text.indexOf('"data"') < 0);
    const bytes = await askC("/api/documents?raw=" + encodeURIComponent(docId),
      { headers: { cookie: cookie } });
    ok("the raw document is an attachment with no-store", bytes.status === 200 &&
      bytes.text === "hello" &&
      String(bytes.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(bytes.headers.get("cache-control") || "").indexOf("no-store") >= 0,
      "status " + bytes.status);
    ok("a role without doc:read is refused the documents",
      (await askC("/api/documents?deal=DEAL-000005",
        { headers: { cookie: salesCookie } })).status === 403);
    const verified = await askC("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "verify", id: docId, status: "verified" }) });
    ok("the owner verifies a document over HTTP", verified.status === 200 &&
      verified.text.indexOf('"status":"verified"') >= 0, verified.text.slice(0, 120));

    /* ---- a signed-in account opens its own request and reads only that one ---- */
    const ask = await askC("/api/requests", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ product: "Pistachio kernels", qty: "20 tons",
        path: "export", destCountry: "DE" }) });
    let caseId = "";
    try { caseId = String(JSON.parse(ask.text).id || ""); } catch (err) {}
    ok("a signed-in account opens its own request with its trade path",
      ask.status === 200 && caseId.indexOf("REQ-ACCT-") === 0 &&
      ask.text.indexOf('"path":"export"') >= 0, ask.text.slice(0, 160));
    ok("the case of an account carries its name as buyer and no account id as buyerId",
      ask.text.indexOf('"buyerId":""') >= 0 &&
      ask.text.indexOf('"buyer":"Sara Sales"') >= 0, ask.text.slice(0, 220));
    const refusedPath = await askC("/api/requests", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ product: "Pistachio kernels", qty: "5 tons", path: "space" }) });
    ok("a trade path that is not one of the four is refused", refusedPath.status === 400);
    const mine = await askC("/api/requests", { headers: { cookie: salesCookie } });
    let mineRows = [];
    try { mineRows = JSON.parse(mine.text).requests || []; } catch (err) {}
    ok("the account reads its own request only",
      mine.status === 200 && mineRows.length === 1 && mineRows[0].id === caseId,
      "rows " + mineRows.length);
    const everyRequest = await askC("/api/requests", { headers: { cookie: cookie } });
    ok("the owner reads the request the account opened", everyRequest.status === 200 &&
      everyRequest.text.indexOf(caseId) >= 0);
    ok("no request is answered without a session",
      (await askC("/api/requests")).status === 401);
    ok("the portal page is served to a visitor without the owner's session",
      (await askC("/irx-portal.html")).status === 200);
    const me = await askC("/api/auth/me", { headers: { cookie: salesCookie } });
    ok("the signed-in account is told the party it acts for",
      me.status === 200 && me.text.indexOf('"partyId"') >= 0, me.text.slice(0, 140));

    /* ---- the matching engine and the acquisition register over HTTP ---- */
    const product = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "product", id: partyId, product: "Pistachio kernels",
        status: "verified" }) });
    ok("the supplier party's product is verified apart from the company",
      product.status === 200 && product.text.indexOf('"status":"verified"') >= 0,
      product.text.slice(0, 140));
    const match = await askC("/api/matching?request=" + encodeURIComponent(caseId),
      { headers: { cookie: cookie } });
    ok("the matching engine ranks the verified supplier for the buyer's request",
      match.status === 200 && match.text.indexOf(partyId) >= 0 &&
      match.text.indexOf("the product matches the request") >= 0, match.text.slice(0, 200));
    ok("a scoped account cannot call the matching engine",
      (await askC("/api/matching?request=" + encodeURIComponent(caseId),
        { headers: { cookie: salesCookie } })).status === 403);

    /* ---- the internal discovery engine over HTTP: the companies of the
       registry that fit a need, and the open records one company could serve,
       read from the records already here, with a score and its reasons ---- */
    const discBody = function (one) {
      try { return JSON.parse(one.text); } catch (err) { return null; }
    };
    const discNeed = await askC("/api/discovery?kind=supplier&country=IR&product=" +
      encodeURIComponent("Pistachio kernels"), { headers: { cookie: cookie } });
    const discNeedBody = discBody(discNeed) || {};
    const discCand = (discNeedBody.candidates || []).filter(function (one) {
      return one && one.partyId === partyId;
    })[0] || null;
    const discReasons = discCand ? discCand.reasons.join(" | ") : "";
    ok("the discovery engine names the supplier that fits a need, with its score and its reasons, and no contact",
      discNeed.status === 200 && discNeedBody.ok === true &&
      discNeedBody.mode === "need" && discNeedBody.engine === "internal-rules" &&
      Boolean(discCand) && discCand.score >= 50 &&
      discReasons.indexOf("the company is in the country asked for (IR)") >= 0 &&
      discReasons.indexOf("the company carries the product asked for") >= 0 &&
      discReasons.indexOf("a product of the company is verified") >= 0 &&
      discNeed.text.indexOf('"contact"') === -1 && discNeed.text.indexOf('"email"') === -1,
      JSON.stringify([discNeed.status, discNeedBody.mode, discCand && discCand.score,
        discReasons]).slice(0, 240));
    const discScoped = await askC("/api/discovery?kind=supplier",
      { headers: { cookie: salesCookie } });
    const discAnon = await askC("/api/discovery?kind=supplier");
    const discBadKind = await askC("/api/discovery?kind=broker", { headers: { cookie: cookie } });
    const discBadPath = await askC("/api/discovery?path=space", { headers: { cookie: cookie } });
    const discParty = await askC("/api/discovery?party=" + encodeURIComponent(partyId),
      { headers: { cookie: cookie } });
    const discPartyBody = discBody(discParty) || {};
    const discOpen = (discPartyBody.opportunities || []).filter(function (one) {
      return one && one.id === caseId;
    })[0] || null;
    const discNoParty = await askC("/api/discovery?party=SUP-NOPE",
      { headers: { cookie: cookie } });
    const discGaps = await askC("/api/discovery?country=IR&path=import",
      { headers: { cookie: cookie } });
    const discGapsBody = discBody(discGaps) || {};
    const discByCase = await askC("/api/discovery?case=" + encodeURIComponent(caseId),
      { headers: { cookie: cookie } });
    const discByCaseBody = discBody(discByCase) || {};
    const discAll = await askC("/api/discovery", { headers: { cookie: cookie } });
    const discAllBody = discBody(discAll) || {};
    ok("the discovery engine reads a company's open records, the gaps of a market, a closed role and an unknown company",
      discScoped.status === 403 && discAnon.status === 401 &&
      discBadKind.status === 400 && discBadPath.status === 400 &&
      discParty.status === 200 && discPartyBody.mode === "party" &&
      Boolean(discOpen) && discOpen.kind === "case" &&
      discPartyBody.counts && discPartyBody.counts.opportunities >= 1 &&
      (discPartyBody.candidates || []).length === 0 &&
      discNoParty.status === 404 &&
      discGaps.status === 200 && Array.isArray(discGapsBody.gaps) &&
      discByCase.status === 200 && discByCaseBody.mode === "need" &&
      discByCaseBody.need && discByCaseBody.need.caseId === caseId &&
      discByCaseBody.need.product === "pistachio kernels" &&
      discAll.status === 200 && discAllBody.mode === "need" &&
      Array.isArray(discAllBody.candidates) &&
      Array.isArray(discAllBody.opportunities),
      JSON.stringify([discScoped.status, discAnon.status, discBadKind.status,
        discBadPath.status, discParty.status, discNoParty.status,
        discByCaseBody.need && discByCaseBody.need.product,
        discGapsBody.gaps && discGapsBody.gaps.length]).slice(0, 240));

    /* ---- the saved discovery follow-ups over HTTP: a suggestion the discovery
       engine shows — a company or an open record — saved by the owner or a
       manager with a note and a day, unique, read back after a restart, and
       only the owner or a manager saves or takes one off ---- */
    const dsvBody = function (one) {
      try { return JSON.parse(one.text); } catch (err) { return null; }
    };
    const dsvSalesSave = await askC("/api/discovery-saves", { method: "POST",
      headers: salesHeaders, body: JSON.stringify({ action: "save", kind: "party",
        refId: partyId, note: "A scoped account's note", day: "2026-03-01" }) });
    const dsvAnonList = await askC("/api/discovery-saves");
    const dsvSalesList = await askC("/api/discovery-saves",
      { headers: { cookie: salesCookie } });
    const dsvBadKind = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "broker", refId: partyId,
        note: "A kind outside the three", day: "2026-03-01" }) });
    const dsvBadDay = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "party", refId: partyId,
        note: "A day that is no date", day: "2026-02-30" }) });
    const dsvNoNote = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "party", refId: partyId,
        note: " ", day: "2026-03-01" }) });
    const dsvUnknown = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "party", refId: "SUP-NOPE",
        note: "A company not in the registry", day: "2026-03-01" }) });
    const dsvBadAction = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "steal", id: "DSV-1" }) });
    const dsvInvited = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Dina Followup",
        email: "dina.followup@example.com", role: "manager" }) });
    let dsvToken = "";
    try { dsvToken = String(JSON.parse(dsvInvited.text).token || ""); } catch (err) {}
    const dsvHead = { "content-type": "application/json",
      "x-forwarded-for": "203.0.113.62" };
    const dsvStep = await askC("/api/accounts/accept", { method: "POST",
      headers: dsvHead,
      body: JSON.stringify({ token: dsvToken, password: "followup-ledger-9" }) });
    let dsvSecret = "";
    try { dsvSecret = String(JSON.parse(dsvStep.text).secret || ""); } catch (err) {}
    const dsvActivated = await askC("/api/accounts/accept", { method: "POST",
      headers: dsvHead,
      body: JSON.stringify({ token: dsvToken, password: "followup-ledger-9",
        mfaSecret: dsvSecret, code: mfa.code(dsvSecret, Date.now()) }) });
    const dsvLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1",
        "x-forwarded-for": "203.0.113.62" },
      body: JSON.stringify({ email: "dina.followup@example.com",
        password: "followup-ledger-9", code: mfa.code(dsvSecret, Date.now()) }) });
    const dsvCookie = String(dsvLogin.headers.get("set-cookie") || "").split(";")[0];
    const dsvManager = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: dsvCookie };
    ok("an invitation activates a manager with its own authenticator and its own code, and it signs in",
      dsvInvited.status === 200 && dsvStep.status === 428 && dsvSecret.length >= 10 &&
      dsvActivated.status === 200 && dsvLogin.status === 200 &&
      dsvCookie.indexOf("irx_session=") === 0,
      JSON.stringify([dsvInvited.status, dsvStep.status, dsvActivated.status,
        dsvLogin.status]).slice(0, 160));
    const dsvCaseSave = await askC("/api/discovery-saves", { method: "POST",
      headers: dsvManager, body: JSON.stringify({ action: "save", kind: "case",
        refId: caseId, note: "Watch the buyer's answer", day: "2026-03-05" }) });
    const dsvCaseBody = dsvBody(dsvCaseSave) || {};
    const dsvCaseSaved = dsvCaseBody.saved || {};
    ok("the manager saves an open case the discovery engine shows, with its note and its day",
      dsvCaseSave.status === 200 && dsvCaseBody.ok === true &&
      dsvCaseSaved.kind === "case" && dsvCaseSaved.refId === caseId &&
      dsvCaseSaved.note === "Watch the buyer's answer" &&
      dsvCaseSaved.day === "2026-03-05" && dsvCaseSaved.ownerRole === "manager" &&
      dsvCaseSave.text.indexOf('"contact"') === -1 &&
      dsvCaseSave.text.indexOf('"email"') === -1 &&
      dsvCaseSave.text.indexOf('"phone"') === -1,
      dsvCaseSave.text.slice(0, 200));
    const dsvPartySave = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "party", refId: partyId,
        note: "Ask for a quote next week", day: "2026-03-01" }) });
    const dsvPartyBody = dsvBody(dsvPartySave) || {};
    const dsvPartySaved = dsvPartyBody.saved || {};
    ok("the owner saves a company suggestion with its note and its day, and the saved row carries no contact",
      dsvPartySave.status === 200 && dsvPartyBody.ok === true &&
      String(dsvPartySaved.id || "").indexOf("DSV-") === 0 &&
      dsvPartySaved.kind === "party" && dsvPartySaved.refId === partyId &&
      dsvPartySaved.title === "Rafsanjan Union" &&
      dsvPartySaved.note === "Ask for a quote next week" &&
      dsvPartySaved.day === "2026-03-01" && dsvPartySaved.ownerRole === "owner",
      dsvPartySave.text.slice(0, 200));
    const dsvTwin = await askC("/api/discovery-saves", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "save", kind: "party", refId: partyId,
        note: "A second note", day: "2026-04-01" }) });
    const dsvTwinBody = dsvBody(dsvTwin) || {};
    ok("the same suggestion saved twice is one row and the second save is a conflict naming the row it already is",
      dsvTwin.status === 409 && dsvTwinBody.ok === false && dsvTwinBody.duplicate === true &&
      dsvTwinBody.saved && dsvTwinBody.saved.id === dsvPartySaved.id,
      dsvTwin.text.slice(0, 160));
    const dsvList = await askC("/api/discovery-saves", { headers: { cookie: cookie } });
    const dsvListBody = dsvBody(dsvList) || {};
    ok("a save refuses a kind outside the three, an empty note, a day that is no date, an unknown suggestion and an action nobody knows; and the list is read with the two rows and no contact",
      dsvBadKind.status === 400 && dsvBadDay.status === 400 && dsvNoNote.status === 400 &&
      dsvUnknown.status === 404 && dsvBadAction.status === 400 &&
      dsvAnonList.status === 401 && dsvSalesList.status === 403 &&
      dsvSalesSave.status === 403 &&
      dsvList.status === 200 && dsvListBody.ok === true &&
      dsvListBody.count === 2 &&
      (dsvListBody.saves || []).every(function (one) {
        return ["party", "case"].indexOf(one.kind) >= 0;
      }) &&
      dsvList.text.indexOf('"contact"') === -1 &&
      dsvList.text.indexOf('"email"') === -1 &&
      dsvList.text.indexOf('"phone"') === -1,
      JSON.stringify([dsvBadKind.status, dsvBadDay.status, dsvNoNote.status,
        dsvUnknown.status, dsvAnonList.status, dsvSalesList.status,
        dsvListBody.count]).slice(0, 200));
    const dsvCaseGone = await askC("/api/discovery-saves", { method: "POST",
      headers: dsvManager, body: JSON.stringify({ action: "remove", id: dsvCaseSaved.id }) });
    const dsvCaseGoneBody = dsvBody(dsvCaseGone) || {};
    const dsvCaseGoneAgain = await askC("/api/discovery-saves", { method: "POST",
      headers: owner, body: JSON.stringify({ action: "remove", id: dsvCaseSaved.id }) });
    const dsvPartyGone = await askC("/api/discovery-saves", { method: "POST",
      headers: owner, body: JSON.stringify({ action: "remove", id: dsvPartySaved.id }) });
    const dsvEmpty = await askC("/api/discovery-saves", { headers: { cookie: cookie } });
    const dsvEmptyBody = dsvBody(dsvEmpty) || {};
    ok("the manager or the owner takes a saved suggestion off, a second removal is 404, and the list is empty after the last one",
      dsvCaseGone.status === 200 && dsvCaseGoneBody.ok === true &&
      dsvCaseGoneBody.id === dsvCaseSaved.id &&
      dsvCaseGoneAgain.status === 404 &&
      dsvPartyGone.status === 200 &&
      dsvEmpty.status === 200 && dsvEmptyBody.count === 0 &&
      Array.isArray(dsvEmptyBody.saves) && dsvEmptyBody.saves.length === 0,
      JSON.stringify([dsvCaseGone.status, dsvCaseGoneAgain.status, dsvPartyGone.status,
        dsvEmptyBody.count]).slice(0, 160));

    /* ---- the periodic discovery report over HTTP: the needs, the candidates
       and the gaps of a range of days, counted by country, product and trade
       path with no identity, as the numbers and as a CSV file ---- */
    const drDay = function (offset) {
      return new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
    };
    const drFrom = drDay(-1);
    const drTo = drDay(0);
    const drRead = await askC("/api/discovery-report?from=" + drFrom + "&to=" + drTo,
      { headers: { cookie: cookie } });
    const drBodyOut = dsvBody(drRead) || {};
    const drRow = (drBodyOut.rows || []).filter(function (one) {
      return one && one.country === "DE" && one.product === "pistachio kernels" &&
        one.path === "export";
    })[0] || null;
    ok("the discovery report counts the needs of the range and the candidates the engine names for them, by country, product and trade path, with no identity",
      drRead.status === 200 && drBodyOut.ok === true &&
      drBodyOut.report === "discovery-period" && drBodyOut.anonymous === true &&
      drBodyOut.from === drFrom && drBodyOut.to === drTo && drBodyOut.days === 2 &&
      drBodyOut.groupBy && drBodyOut.groupBy.join(",") === "country,product,path" &&
      Boolean(drRow) && drRow.needs >= 1 && drRow.candidates >= 1 &&
      drBodyOut.totals && drBodyOut.totals.needs >= 1 &&
      drBodyOut.totals.candidates >= 1 && drBodyOut.totals.rows === drBodyOut.rows.length &&
      drRead.text.indexOf('"partyId"') === -1 &&
      drRead.text.indexOf('"caseId"') === -1 &&
      drRead.text.indexOf('"company"') === -1 &&
      drRead.text.indexOf('"contact"') === -1 &&
      drRead.text.indexOf('"email"') === -1 &&
      drRead.text.indexOf(caseId) === -1 && drRead.text.indexOf(partyId) === -1,
      drRead.text.slice(0, 240));
    ok("the discovery report refuses a range that is not two real days, a range whose end is before its start, a format it does not know, an anonymous caller and a scoped account",
      (await askC("/api/discovery-report?from=" + drFrom,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/discovery-report?from=" + drTo + "&to=" + drFrom,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/discovery-report?from=2026-02-30&to=" + drTo,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/discovery-report?from=" + drFrom + "&to=" + drTo + "&format=xml",
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/discovery-report?from=" + drFrom + "&to=" + drTo)).status === 401 &&
      (await askC("/api/discovery-report?from=" + drFrom + "&to=" + drTo,
        { headers: { cookie: salesCookie } })).status === 403);
    const drCsv = await askC("/api/discovery-report?format=csv&from=" + drFrom + "&to=" + drTo,
      { headers: { cookie: cookie } });
    ok("the discovery report is a CSV file with its header and one line per group, and no identity in its rows",
      drCsv.status === 200 &&
      String(drCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(drCsv.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      Number(drCsv.headers.get("x-irx-rows") || "0") >= 1 &&
      drCsv.text.indexOf("country,product,path,needs,candidates,gaps") === 0 &&
      drCsv.text.indexOf("\nDE,pistachio kernels,export,") >= 0 &&
      drCsv.text.indexOf("partyId") === -1 && drCsv.text.indexOf("caseId") === -1 &&
      drCsv.text.indexOf("Rafsanjan") === -1,
      drCsv.text.slice(0, 200));

    /* ---- the market gap alert for the local representative over HTTP: the
       gap the discovery engine reads in DE is queued as an internal
       notification and an outbox row for the active representative's account
       on the internal channel — once on the day, with no contact ---- */
    const rgRep = await askC("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Dina Gap Rep",
        email: "dina.gap.rep@example.com", country: "DE", region: "North" }) });
    let rgRepId = "";
    try { rgRepId = String(JSON.parse(rgRep.text).representative.id || ""); } catch (err) {}
    for (const rgStep of ["under_review", "approved", "active"]) {
      await askC("/api/reps", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "status", id: rgRepId, status: rgStep }) });
    }
    const rgInvited = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Dina Gap Account",
        email: "dina.gap.acct@example.com", role: "sales", repId: rgRepId }) });
    let rgToken = "";
    let rgAccountId = "";
    try {
      rgToken = String(JSON.parse(rgInvited.text).token || "");
      rgAccountId = String((JSON.parse(rgInvited.text).account || {}).id || "");
    } catch (err) {}
    const rgHead = { "content-type": "application/json", "x-forwarded-for": "203.0.113.63" };
    const rgAccepted = await askC("/api/accounts/accept", { method: "POST",
      headers: rgHead,
      body: JSON.stringify({ token: rgToken, password: "gap-alert-check-9" }) });
    const rgLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1",
        "x-forwarded-for": "203.0.113.63" },
      body: JSON.stringify({ email: "dina.gap.acct@example.com",
        password: "gap-alert-check-9" }) });
    const rgCookie = String(rgLogin.headers.get("set-cookie") || "").split(";")[0];
    ok("the representative of DE is active with its own account for the market gap alert",
      rgRep.status === 200 && rgRepId.indexOf("REP-") === 0 &&
      rgInvited.status === 200 && rgAccountId.indexOf("USR-") === 0 &&
      rgAccepted.status === 200 && rgLogin.status === 200 &&
      rgCookie.indexOf("irx_session=") === 0,
      JSON.stringify([rgRep.status, rgInvited.status, rgAccepted.status,
        rgLogin.status]).slice(0, 160));
    const rgDay = new Date().toISOString().slice(0, 10);
    const rgNextDay = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const rgPlanGet = await askC("/api/rep-gap-alerts?day=" + rgDay,
      { headers: { cookie: cookie } });
    const rgPlan = dsvBody(rgPlanGet) || {};
    const rgPlanRow = (rgPlan.rows || []).filter(function (one) {
      return one && one.accountId === rgAccountId && one.country === "DE" &&
        one.path === "export";
    })[0] || null;
    ok("the market gap alert reads the discovery engine's gap in DE and names the representative's account, not yet queued, with no contact",
      rgPlanGet.status === 200 && rgPlan.ok === true &&
      rgPlan.channel === "internal" && rgPlan.day === rgDay && rgPlan.gaps >= 1 &&
      Boolean(rgPlanRow) && rgPlanRow.repId === rgRepId &&
      rgPlanRow.queued === false &&
      rgPlanGet.text.indexOf("@") === -1 &&
      rgPlanGet.text.indexOf('"email"') === -1 &&
      rgPlanGet.text.indexOf('"phone"') === -1,
      rgPlanGet.text.slice(0, 240));
    const rgRun = await askC("/api/rep-gap-alerts", { method: "POST", headers: owner,
      body: JSON.stringify({ day: rgDay }) });
    const rgRan = dsvBody(rgRun) || {};
    const rgMade = (rgRan.notifications || []).filter(function (one) {
      return one && one.accountId === rgAccountId;
    })[0] || null;
    ok("the pass queues an internal notification and an outbox row for the account on the internal channel",
      rgRun.status === 200 && rgRan.ok === true && rgRan.channel === "internal" &&
      rgRan.day === rgDay && rgRan.queued >= 1 && Boolean(rgMade) &&
      String(rgMade.alertId || "").indexOf("AL-") === 0 &&
      String(rgMade.outboxId || "").indexOf("OUT-") === 0 &&
      rgRun.text.indexOf("@") === -1 &&
      rgRun.text.indexOf("dina.gap.rep@example.com") === -1 &&
      rgRun.text.indexOf("dina.gap.acct@example.com") === -1,
      rgRun.text.slice(0, 240));
    const rgRepState = await askC("/api/state", { headers: { cookie: rgCookie } });
    const rgRepBody = dsvBody(rgRepState) || {};
    const rgAlertRow = ((rgRepBody.data && rgRepBody.data.alerts) || []).filter(function (one) {
      return one && one.id === (rgMade && rgMade.alertId);
    })[0] || null;
    ok("the representative's account reads its own internal notification, tied to its gap and day",
      rgRepState.status === 200 && Boolean(rgAlertRow) &&
      rgAlertRow.channel === "internal" && rgAlertRow.done === false &&
      rgAlertRow.ownerId === rgAccountId &&
      String(rgAlertRow.en || "").indexOf("DE") >= 0 &&
      String(rgAlertRow.fa || "").indexOf("DE") >= 0 &&
      JSON.stringify(rgAlertRow).indexOf("@") === -1,
      JSON.stringify(rgAlertRow).slice(0, 200));
    const rgOutboxGet = await askC("/api/outbox", { headers: { cookie: cookie } });
    const rgOutboxBody = dsvBody(rgOutboxGet) || {};
    const rgOutboxRow = (rgOutboxBody.rows || []).filter(function (one) {
      return one && one.id === (rgMade && rgMade.outboxId);
    })[0] || null;
    ok("the outbox row waits on the internal channel for the account's id, with no contact in its words",
      rgOutboxGet.status === 200 && Boolean(rgOutboxRow) &&
      rgOutboxRow.channel === "internal" && rgOutboxRow.to === rgAccountId &&
      rgOutboxRow.status === "queued" &&
      String(rgOutboxRow.body || "").indexOf("DE") >= 0 &&
      String(rgOutboxRow.body || "").indexOf("@") === -1,
      JSON.stringify(rgOutboxRow).slice(0, 200));
    const rgAgain = await askC("/api/rep-gap-alerts", { method: "POST", headers: owner,
      body: JSON.stringify({ day: rgDay }) });
    const rgAgainBody = dsvBody(rgAgain) || {};
    ok("the same gap is not queued a second time on the same day",
      rgAgain.status === 200 && rgAgainBody.ok === true && rgAgainBody.queued === 0 &&
      rgAgainBody.repeated >= 1 && (rgAgainBody.notifications || []).length === 0,
      JSON.stringify([rgAgainBody.queued, rgAgainBody.repeated]).slice(0, 120));
    const rgNext = await askC("/api/rep-gap-alerts", { method: "POST", headers: owner,
      body: JSON.stringify({ day: rgNextDay }) });
    const rgNextBody = dsvBody(rgNext) || {};
    const rgNextMade = (rgNextBody.notifications || []).filter(function (one) {
      return one && one.accountId === rgAccountId;
    })[0] || null;
    ok("the next day queues the gap again as a new row",
      rgNext.status === 200 && rgNextBody.ok === true && rgNextBody.queued >= 1 &&
      Boolean(rgNextMade) && rgNextMade.outboxId !== (rgMade && rgMade.outboxId) &&
      rgNextMade.alertId !== (rgMade && rgMade.alertId),
      rgNext.text.slice(0, 160));
    ok("the market gap alert refuses a day that is no date, an anonymous caller and a scoped account",
      (await askC("/api/rep-gap-alerts?day=2026-02-30",
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/rep-gap-alerts", { method: "POST", headers: owner,
        body: JSON.stringify({ day: "2026-13-01" }) })).status === 400 &&
      (await askC("/api/rep-gap-alerts?day=" + rgDay)).status === 401 &&
      (await askC("/api/rep-gap-alerts?day=" + rgDay,
        { headers: { cookie: salesCookie } })).status === 403 &&
      (await askC("/api/rep-gap-alerts", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ day: rgDay }) })).status === 403);

    /* ---- the local market watch list over HTTP: the owner puts a country and
       a trade path on the watch list — DE and the export path — and reads the
       discovery engine's gap and the demand of the DE/export case, with the
       new demand counted against the previous reading and no identity; the
       market is on the list once, a case opened after the reading is new, a
       new reading replaces the previous one, and only the owner adds, reads
       again or takes one off with its reason ---- */
    const wlAnonList = await askC("/api/watchlist");
    const wlSalesList = await askC("/api/watchlist", { headers: { cookie: salesCookie } });
    const wlSalesAdd = await askC("/api/watchlist", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlAdd = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlAddBody = dsvBody(wlAdd) || {};
    const wlAddWatch = wlAddBody.watch || {};
    ok("the owner puts DE and the export path on the watch list with the engine's gap and the DE/export demand as its previous reading, and no contact in the answer",
      wlAdd.status === 200 && wlAddBody.ok === true &&
      String(wlAddWatch.id || "").indexOf("WCH-") === 0 &&
      wlAddWatch.country === "DE" && wlAddWatch.path === "export" &&
      wlAddWatch.previous && wlAddWatch.previous.cases >= 1 &&
      wlAddWatch.previous.gap && wlAddWatch.previous.gap.side === "buyer" &&
      wlAdd.text.indexOf("@") === -1 &&
      wlAnonList.status === 401 && wlSalesList.status === 200 && wlSalesAdd.status === 403,
      wlAdd.text.slice(0, 240));
    const wlTwin = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlTwinBody = dsvBody(wlTwin) || {};
    ok("the same country and path put on twice is one row and the second add is a conflict naming the row it already is",
      wlTwin.status === 409 && wlTwinBody.ok === false && wlTwinBody.duplicate === true &&
      wlTwinBody.watch && wlTwinBody.watch.id === wlAddWatch.id,
      wlTwin.text.slice(0, 160));
    const wlImport = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "import" }) });
    const wlImportBody = dsvBody(wlImport) || {};
    const wlImportWatch = wlImportBody.watch || {};
    const wlBadCountry = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "Germany", path: "export" }) });
    const wlBadPath = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "space" }) });
    ok("the same country on another path is another watch, and a country or path outside the rule is refused",
      wlImport.status === 200 && String(wlImportWatch.id || "").indexOf("WCH-") === 0 &&
      wlImportWatch.id !== wlAddWatch.id && wlImportWatch.path === "import" &&
      wlBadCountry.status === 400 && wlBadPath.status === 400,
      JSON.stringify([wlImport.status, wlImportWatch.id, wlBadCountry.status,
        wlBadPath.status]).slice(0, 200));
    const wlList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlListBody = dsvBody(wlList) || {};
    const wlRow = (wlListBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    ok("the watch list shows the engine's gap and the demand of the market, with no new case and no identity",
      wlList.status === 200 && wlListBody.ok === true && wlListBody.count === 2 &&
      Boolean(wlRow) && wlRow.new.cases === 0 &&
      wlRow.demand.cases === wlAddWatch.previous.cases && wlRow.demand.cases >= 1 &&
      wlRow.gap && wlRow.gap.side === "buyer" &&
      Array.isArray(wlRow.gap.missing) && wlRow.gap.missing.indexOf("buyer") >= 0 &&
      Array.isArray(wlRow.reasons) && wlRow.reasons.length >= 1 &&
      wlRow.previous.cases === wlRow.demand.cases &&
      wlList.text.indexOf('"partyId"') === -1 &&
      wlList.text.indexOf('"caseId"') === -1 &&
      wlList.text.indexOf('"company"') === -1 &&
      wlListBody.watches.every(function (one) {
        return one && one.country && one.path && one.demand && one.new && one.previous;
      }),
      wlList.text.slice(0, 240));
    const wlNewCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 5, unit: "t",
        path: "export", destCountry: "DE" }) });
    let wlNewCaseId = "";
    try { wlNewCaseId = String(JSON.parse(wlNewCase.text).id || ""); } catch (err) {}
    const wlNewList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlNewBody = dsvBody(wlNewList) || {};
    const wlNewRow = (wlNewBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    ok("a case opened after the reading is new demand — counted with its reason and still no identity",
      wlNewCase.status === 200 && Boolean(wlNewRow) && wlNewRow.new.cases === 1 &&
      wlNewRow.new.qty === 5 && wlNewRow.demand.cases === wlRow.demand.cases + 1 &&
      wlNewRow.reasons.some(function (one) { return one.indexOf("1 new case") >= 0; }) &&
      wlNewList.text.indexOf(caseId) === -1 &&
      wlNewList.text.indexOf(wlNewCaseId) === -1 &&
      wlNewList.text.indexOf('"caseId"') === -1,
      wlNewList.text.slice(0, 240));
    const wlRead = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlAddWatch.id }) });
    const wlReadBody = dsvBody(wlRead) || {};
    const wlAfterRead = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlAfterBody = dsvBody(wlAfterRead) || {};
    const wlAfterRow = (wlAfterBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    ok("a new reading replaces the previous one and the new demand is zero again",
      wlRead.status === 200 && wlReadBody.ok === true && wlReadBody.updated === 1 &&
      Array.isArray(wlReadBody.ids) && wlReadBody.ids[0] === wlAddWatch.id &&
      Boolean(wlAfterRow) && wlAfterRow.new.cases === 0 &&
      wlAfterRow.previous.cases === wlNewRow.demand.cases &&
      wlAfterRow.demand.cases === wlNewRow.demand.cases,
      JSON.stringify([wlReadBody.updated, wlAfterRow && wlAfterRow.new,
        wlAfterRow && wlAfterRow.demand]).slice(0, 200));
    /* the watch alert: the reading above found new demand in DE/export and
       queues an internal alert and an outbox row on the internal channel for
       the owner's account — once for each market on the day, with the day's
       own key, no contact in the words and nothing sent ---- */
    const wlAlertDay = new Date().toISOString().slice(0, 10);
    const wlAlertKey = "WATCH:" + wlAlertDay + ":DE:export";
    const wlAlertRow = (wlReadBody.alerts || []).filter(function (one) {
      return one && one.key === wlAlertKey;
    })[0] || null;
    const wlStateNow = await askC("/api/state", { headers: { cookie: cookie } });
    const wlStateNowBody = dsvBody(wlStateNow) || {};
    const wlAlertKept = ((wlStateNowBody.data && wlStateNowBody.data.alerts) || []).filter(function (one) {
      return one && one.id === (wlAlertRow && wlAlertRow.alertId);
    })[0] || null;
    ok("the new reading queues an internal alert for the owner's account, tied to its market and day and with no contact in the words",
      wlRead.status === 200 && Boolean(wlAlertRow) &&
      String(wlAlertRow.alertId || "").indexOf("AL-") === 0 &&
      String(wlAlertRow.outboxId || "").indexOf("OUT-") === 0 &&
      wlAlertRow.accountId === wlAddWatch.by && wlAlertRow.country === "DE" &&
      wlAlertRow.path === "export" && wlAlertRow.watchId === wlAddWatch.id &&
      wlAlertDay.length === 10 &&
      Boolean(wlAlertKept) && wlAlertKept.channel === "internal" &&
      wlAlertKept.ownerId === wlAddWatch.by && wlAlertKept.done === false &&
      wlAlertKept.ref === "watch:DE:export:" + wlAlertDay &&
      String(wlAlertKept.en || "").indexOf("DE") >= 0 &&
      String(wlAlertKept.fa || "").indexOf("DE") >= 0 &&
      JSON.stringify(wlAlertKept).indexOf("@") === -1,
      JSON.stringify([wlAlertRow, wlAlertKept]).slice(0, 240));
    const wlOutboxGet = await askC("/api/outbox", { headers: { cookie: cookie } });
    const wlOutboxBody = dsvBody(wlOutboxGet) || {};
    const wlOutboxRow = (wlOutboxBody.rows || []).filter(function (one) {
      return one && one.id === (wlAlertRow && wlAlertRow.outboxId);
    })[0] || null;
    ok("the outbox row waits on the internal channel for the owner's account with no contact in its words",
      wlOutboxGet.status === 200 && Boolean(wlOutboxRow) &&
      wlOutboxRow.channel === "internal" && wlOutboxRow.to === wlAddWatch.by &&
      wlOutboxRow.status === "queued" &&
      String(wlOutboxRow.body || "").indexOf("DE / export") >= 0 &&
      String(wlOutboxRow.body || "").indexOf("@") === -1,
      JSON.stringify(wlOutboxRow).slice(0, 200));
    const wlSameCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 3, unit: "t",
        path: "export", destCountry: "DE" }) });
    const wlSameRead = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlAddWatch.id }) });
    const wlSameBody = dsvBody(wlSameRead) || {};
    const wlOutboxAgain = await askC("/api/outbox", { headers: { cookie: cookie } });
    const wlOutboxAgainBody = dsvBody(wlOutboxAgain) || {};
    const wlOutboxSame = (wlOutboxAgainBody.rows || []).filter(function (one) {
      return one && one.channel === "internal" && one.to === wlAddWatch.by &&
        String(one.body || "").indexOf("DE / export") >= 0;
    });
    const wlQuietRead = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlAddWatch.id }) });
    const wlQuietBody = dsvBody(wlQuietRead) || {};
    ok("each market is queued once on each day: a second new demand on the same day queues no second alert, and a reading with nothing new queues none",
      wlSameCase.status === 200 && wlSameRead.status === 200 &&
      wlSameBody.ok === true && wlSameBody.updated === 1 &&
      Array.isArray(wlSameBody.alerts) && wlSameBody.alerts.length === 0 &&
      wlOutboxSame.length === 1 &&
      wlQuietRead.status === 200 && wlQuietBody.updated === 1 &&
      Array.isArray(wlQuietBody.alerts) && wlQuietBody.alerts.length === 0,
      JSON.stringify([wlSameBody.alerts && wlSameBody.alerts.length,
        wlOutboxSame.length, wlQuietBody.alerts && wlQuietBody.alerts.length]).slice(0, 200));
    /* ---- the periodic watch summary over HTTP: every market on the watch
       list for a range of days — the cases of the range that ask there, their
       quantity, the engine's gap now with the written reasons, the totals and
       a CSV file; an invalid range is 400, only a signed-in role with
       state:read reads it, and no buyer or case id is in the answer ---- */
    const wsDay = new Date().toISOString().slice(0, 10);
    const wsAnon = await askC("/api/watch-summary?from=" + wsDay + "&to=" + wsDay);
    const wsSales = await askC("/api/watch-summary?from=" + wsDay + "&to=" + wsDay,
      { headers: { cookie: salesCookie } });
    const wsRead = await askC("/api/watch-summary?from=" + wsDay + "&to=" + wsDay,
      { headers: { cookie: cookie } });
    const wsBody = dsvBody(wsRead) || {};
    const wsRowDE = (wsBody.rows || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    const wsRowImport = (wsBody.rows || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    ok("the periodic watch summary reads every market on the watch list — the new cases of the range, their quantity, the gap now and the written reasons, with totals and no identity",
      wsRead.status === 200 && wsBody.ok === true && wsBody.report === "watch-period" &&
      wsBody.from === wsDay && wsBody.to === wsDay && wsBody.days === 1 &&
      wsBody.rows.length === 2 &&
      Boolean(wsRowDE) && wsRowDE.newCases === 3 && wsRowDE.newQty === 28 &&
      wsRowDE.gap && wsRowDE.gap.side === "buyer" &&
      wsRowDE.gap.missing.indexOf("buyer") >= 0 &&
      Array.isArray(wsRowDE.reasons) &&
      wsRowDE.reasons.some(function (one) { return one.indexOf("3 new cases") >= 0; }) &&
      Boolean(wsRowImport) && wsRowImport.newCases === 0 && wsRowImport.newQty === 0 &&
      wsRowImport.gap === null &&
      wsRowImport.reasons.some(function (one) { return one.indexOf("no gap is open") >= 0; }) &&
      wsBody.totals.newCases === 3 && wsBody.totals.newQty === 28 &&
      wsBody.totals.gaps === 1 && wsBody.totals.rows === 2 &&
      wsRead.text.indexOf('"partyId"') === -1 &&
      wsRead.text.indexOf('"caseId"') === -1 &&
      wsRead.text.indexOf('"company"') === -1 &&
      wsRead.text.indexOf(caseId) === -1 &&
      wsRead.text.indexOf(wlNewCaseId) === -1 &&
      wsAnon.status === 401 && wsSales.status === 200,
      wsRead.text.slice(0, 240));
    const wsCsv = await askC("/api/watch-summary?format=csv&from=" + wsDay +
      "&to=" + wsDay, { headers: { cookie: cookie } });
    ok("the watch summary CSV is a file with the header and one line per market, the gap and the missing sides, and no identity",
      wsCsv.status === 200 &&
      String(wsCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wsCsv.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(wsCsv.headers.get("x-irx-rows") || "") === "2" &&
      wsCsv.text.indexOf("country,path,newCases,newQty,gap,missing") === 0 &&
      wsCsv.text.indexOf("\nDE,export,3,28,buyer,buyer listing") >= 0 &&
      wsCsv.text.indexOf("\nDE,import,0,0,,") >= 0 &&
      wsCsv.text.indexOf(caseId) === -1 && wsCsv.text.indexOf('"') === -1,
      wsCsv.text.slice(0, 240));
    ok("the watch summary refuses a range that is no two real days, an end before the start, a format it does not know and an anonymous caller",
      (await askC("/api/watch-summary?from=2026-02-30&to=" + wsDay,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/watch-summary?from=" + wsDay + "&to=2026-01-01",
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/watch-summary?from=" + wsDay,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/watch-summary?format=xml&from=" + wsDay + "&to=" + wsDay,
        { headers: { cookie: cookie } })).status === 400 &&
      (await askC("/api/watch-summary?from=" + wsDay + "&to=" + wsDay)).status === 401);
    const wsNamedCsv = await askC("/api/watch-summary?format=csv&from=" + wsDay +
      "&to=" + wsDay, { headers: { cookie: cookie } });
    const wsBadOrder = await askC("/api/watch-summary?from=" + wsDay +
      "&to=2026-01-01", { headers: { cookie: cookie } });
    const wsBadOrderBody = dsvBody(wsBadOrder) || {};
    const wsBadDaysBody = dsvBody(await askC("/api/watch-summary?from=" + wsDay,
      { headers: { cookie: cookie } })) || {};
    ok("the summary CSV names its file after the range and an invalid range answers 400 with the server's written line",
      wsNamedCsv.status === 200 &&
      String(wsNamedCsv.headers.get("content-disposition") || "").indexOf(
        "attachment; filename=irx-watch-summary-" + wsDay + "-" + wsDay + ".csv") >= 0 &&
      wsBadOrder.status === 400 &&
      String(wsBadOrderBody.error || "").indexOf("not before its start") >= 0 &&
      String(wsBadDaysBody.error || "").indexOf("two days") >= 0,
      JSON.stringify([wsNamedCsv.status,
        wsNamedCsv.headers.get("content-disposition"),
        wsBadOrder.status, wsBadOrderBody.error]).slice(0, 220));
    const wsPathFilter = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&path=EXPORT", { headers: { cookie: cookie } });
    const wsPathFilterBody = dsvBody(wsPathFilter) || {};
    const wsCountryFilter = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&country=" + encodeURIComponent(" de "),
      { headers: { cookie: cookie } });
    const wsCountryFilterBody = dsvBody(wsCountryFilter) || {};
    const wsBothFilter = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&country=DE&path=import", { headers: { cookie: cookie } });
    const wsBothFilterBody = dsvBody(wsBothFilter) || {};
    const wsNoMarket = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&country=FR&path=export", { headers: { cookie: cookie } });
    const wsNoMarketBody = dsvBody(wsNoMarket) || {};
    ok("the periodic watch summary filters its rows and totals by country and path and keeps the answer with no identity",
      wsPathFilter.status === 200 && wsPathFilterBody.ok === true &&
      wsPathFilterBody.path === "export" && wsPathFilterBody.country === "" &&
      Array.isArray(wsPathFilterBody.rows) && wsPathFilterBody.rows.length === 1 &&
      wsPathFilterBody.rows[0].country === "DE" && wsPathFilterBody.rows[0].path === "export" &&
      wsPathFilterBody.rows[0].newCases === 3 && wsPathFilterBody.rows[0].newQty === 28 &&
      wsPathFilterBody.totals.rows === 1 &&
      wsPathFilterBody.totals.newCases === 3 && wsPathFilterBody.totals.newQty === 28 &&
      wsPathFilterBody.totals.gaps === 1 &&
      wsCountryFilter.status === 200 && wsCountryFilterBody.ok === true &&
      wsCountryFilterBody.country === "DE" &&
      Array.isArray(wsCountryFilterBody.rows) &&
      wsCountryFilterBody.rows.length === 2 &&
      wsCountryFilterBody.rows.every(function (one) {
        return one && one.country === "DE";
      }) &&
      wsCountryFilterBody.totals.rows === 2 &&
      wsBothFilter.status === 200 && wsBothFilterBody.ok === true &&
      wsBothFilterBody.country === "DE" && wsBothFilterBody.path === "import" &&
      Array.isArray(wsBothFilterBody.rows) && wsBothFilterBody.rows.length === 1 &&
      wsBothFilterBody.rows[0].path === "import" &&
      wsBothFilterBody.totals.rows === 1 &&
      wsBothFilterBody.totals.newCases === 0 && wsBothFilterBody.totals.gaps === 0 &&
      wsNoMarket.status === 200 && wsNoMarketBody.ok === true &&
      Array.isArray(wsNoMarketBody.rows) && wsNoMarketBody.rows.length === 0 &&
      wsNoMarketBody.totals.rows === 0 && wsNoMarketBody.totals.newCases === 0 &&
      wsPathFilter.text.indexOf("@") === -1 && wsPathFilter.text.indexOf("REQ-") === -1 &&
      wsPathFilter.text.indexOf(caseId) === -1 &&
      wsCountryFilter.text.indexOf(caseId) === -1 &&
      wsBothFilter.text.indexOf(caseId) === -1,
      JSON.stringify([wsPathFilterBody.rows && wsPathFilterBody.rows.length,
        wsCountryFilterBody.rows && wsCountryFilterBody.rows.length,
        wsBothFilterBody.totals, wsNoMarketBody.totals]).slice(0, 240));
    const wsFilterCsv = await askC("/api/watch-summary?format=csv&from=" + wsDay +
      "&to=" + wsDay + "&country=DE&path=export", { headers: { cookie: cookie } });
    const wsFilterCsvLines = wsFilterCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wsBadCountry = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&country=DEU", { headers: { cookie: cookie } });
    const wsBadCountryBody = dsvBody(wsBadCountry) || {};
    const wsBadPath = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&path=air", { headers: { cookie: cookie } });
    const wsBadPathBody = dsvBody(wsBadPath) || {};
    ok("the watch summary CSV keeps the country and path filters and an invalid country or path is 400 with the written line",
      wsFilterCsv.status === 200 &&
      String(wsFilterCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wsFilterCsv.headers.get("x-irx-rows") || "") === "1" &&
      wsFilterCsv.text.indexOf("country,path,newCases,newQty,gap,missing") === 0 &&
      wsFilterCsvLines.length === 2 &&
      wsFilterCsv.text.indexOf("\nDE,export,3,28,buyer,buyer listing") >= 0 &&
      wsFilterCsv.text.indexOf("DE,import") === -1 &&
      wsFilterCsv.text.indexOf(caseId) === -1 &&
      wsBadCountry.status === 400 &&
      String(wsBadCountryBody.error || "").indexOf("two letters") >= 0 &&
      wsBadPath.status === 400 &&
      String(wsBadPathBody.error || "").indexOf("one of:") >= 0 &&
      String(wsBadPathBody.error || "").indexOf("domestic") >= 0 &&
      String(wsBadPathBody.error || "").indexOf("service") >= 0,
      JSON.stringify([wsFilterCsv.status, wsFilterCsv.headers.get("x-irx-rows"),
        wsBadCountry.status, wsBadCountryBody.error, wsBadPath.status,
        wsBadPathBody.error]).slice(0, 240));
    /* ---- comparing two ranges in the periodic watch summary: compareFrom
       and compareTo add each market's two ranges, the differences of new cases
       and new quantity, both gaps, the totals of both ranges and their
       difference, the new and reduced marks and the comparison CSV named
       irx-watch-summary-compare-<from>-<to>.csv; an invalid comparison range
       is 400 with its written line ---- */
    const wsPrevDay = new Date(Date.parse(wsDay + "T00:00:00.000Z") -
      86400000).toISOString().slice(0, 10);
    const wsCmpSame = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=" + wsDay + "&compareTo=" + wsDay,
      { headers: { cookie: cookie } });
    const wsCmpSameBody = dsvBody(wsCmpSame) || {};
    const wsCmpSameRow = ((wsCmpSameBody.compare && wsCmpSameBody.compare.rows) || [])
      .filter(function (one) {
        return one && one.country === "DE" && one.path === "export";
      })[0] || null;
    const wsCmpNew = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=" + wsPrevDay + "&compareTo=" + wsPrevDay,
      { headers: { cookie: cookie } });
    const wsCmpNewBody = dsvBody(wsCmpNew) || {};
    const wsCmpNewRow = ((wsCmpNewBody.compare && wsCmpNewBody.compare.rows) || [])
      .filter(function (one) {
        return one && one.country === "DE" && one.path === "export";
      })[0] || null;
    const wsCmpReduced = await askC("/api/watch-summary?from=" + wsPrevDay +
      "&to=" + wsPrevDay + "&compareFrom=" + wsDay + "&compareTo=" + wsDay,
      { headers: { cookie: cookie } });
    const wsCmpReducedBody = dsvBody(wsCmpReduced) || {};
    const wsCmpReducedRow = ((wsCmpReducedBody.compare &&
      wsCmpReducedBody.compare.rows) || []).filter(function (one) {
        return one && one.country === "DE" && one.path === "export";
      })[0] || null;
    const wsCmpFilter = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&country=DE&path=export&compareFrom=" + wsPrevDay +
      "&compareTo=" + wsPrevDay, { headers: { cookie: cookie } });
    const wsCmpFilterBody = dsvBody(wsCmpFilter) || {};
    ok("the periodic watch summary compares a second range: each market carries both ranges, the differences, both gaps, the totals of both and the difference, the new and reduced marks and the filter, with no identity",
      wsCmpSame.status === 200 && wsCmpSameBody.ok === true &&
      Boolean(wsCmpSameBody.compare) &&
      wsCmpSameBody.compare.from === wsDay && wsCmpSameBody.compare.to === wsDay &&
      wsCmpSameBody.compare.days === 1 &&
      Array.isArray(wsCmpSameBody.compare.rows) &&
      wsCmpSameBody.compare.rows.length === wsBody.rows.length &&
      wsCmpSameBody.compare.totals.newCases === wsBody.totals.newCases &&
      wsCmpSameBody.compare.totals.newQty === wsBody.totals.newQty &&
      wsCmpSameBody.compare.totals.rows === wsBody.totals.rows &&
      wsCmpSameBody.totals.gaps === wsCmpSameBody.compare.totals.gaps &&
      wsCmpSameBody.compare.delta.newCases === 0 &&
      wsCmpSameBody.compare.delta.newQty === 0 &&
      wsCmpSameBody.compare.delta.gaps === 0 &&
      wsCmpSameBody.compare.delta.rows === 0 &&
      Boolean(wsCmpSameRow) && wsCmpSameRow.caseDiff === 0 &&
      wsCmpSameRow.qtyDiff === 0 && wsCmpSameRow.isNew === false &&
      wsCmpSameRow.isReduced === false && wsCmpSameRow.gapChanged === false &&
      wsCmpSameRow.gap && wsCmpSameRow.compareGap &&
      wsCmpSameRow.gap.side === wsCmpSameRow.compareGap.side &&
      wsCmpNew.status === 200 && wsCmpNewBody.ok === true &&
      Boolean(wsCmpNewRow) && wsCmpNewRow.newCases === 3 &&
      wsCmpNewRow.compareNewCases === 0 && wsCmpNewRow.caseDiff === 3 &&
      wsCmpNewRow.newQty === 28 && wsCmpNewRow.compareNewQty === 0 &&
      wsCmpNewRow.qtyDiff === 28 && wsCmpNewRow.isNew === true &&
      wsCmpNewRow.isReduced === false && wsCmpNewRow.gapChanged === null &&
      wsCmpNewRow.compareGap === null &&
      wsCmpNewRow.gapKnown && wsCmpNewRow.gapKnown.primary === true &&
      wsCmpNewRow.gapKnown.compare === false &&
      wsCmpNewBody.compare.totals.newCases === 0 &&
      wsCmpNewBody.compare.totals.newQty === 0 &&
      wsCmpNewBody.compare.totals.gaps === 0 &&
      wsCmpNewBody.totals.gaps === 1 &&
      wsCmpNewBody.compare.totals.rows === 2 &&
      wsCmpNewBody.compare.delta.newCases === 3 &&
      wsCmpNewBody.compare.delta.newQty === 28 &&
      wsCmpNewBody.compare.delta.gaps === 1 &&
      wsCmpReduced.status === 200 && wsCmpReducedBody.ok === true &&
      Boolean(wsCmpReducedRow) && wsCmpReducedRow.newCases === 0 &&
      wsCmpReducedRow.compareNewCases === 3 &&
      wsCmpReducedRow.caseDiff === -3 && wsCmpReducedRow.newQty === 0 &&
      wsCmpReducedRow.compareNewQty === 28 &&
      wsCmpReducedRow.qtyDiff === -28 && wsCmpReducedRow.isNew === false &&
      wsCmpReducedRow.isReduced === true &&
      wsCmpReducedBody.compare.totals.newCases === 3 &&
      wsCmpReducedBody.totals.gaps === 0 &&
      wsCmpReducedBody.compare.totals.gaps === 1 &&
      wsCmpReducedBody.compare.delta.gaps === -1 &&
      wsCmpReducedBody.compare.delta.newCases === -3 &&
      wsCmpReducedBody.compare.delta.newQty === -28 &&
      wsCmpFilter.status === 200 && wsCmpFilterBody.ok === true &&
      wsCmpFilterBody.country === "DE" && wsCmpFilterBody.path === "export" &&
      Array.isArray(wsCmpFilterBody.compare.rows) &&
      wsCmpFilterBody.compare.rows.length === 1 &&
      wsCmpFilterBody.compare.rows[0].country === "DE" &&
      wsCmpFilterBody.compare.totals.rows === 1 &&
      wsCmpFilterBody.compare.delta.rows === 0 &&
      wsCmpSame.text.indexOf(caseId) === -1 &&
      wsCmpSame.text.indexOf("@") === -1 &&
      wsCmpSame.text.indexOf("REQ-") === -1,
      JSON.stringify([wsCmpNewRow, wsCmpReducedRow,
        wsCmpNewBody.compare && wsCmpNewBody.compare.delta,
        wsCmpFilterBody.compare && wsCmpFilterBody.compare.totals]).slice(0, 240));
    const wsCmpCsv = await askC("/api/watch-summary?format=csv&from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=" + wsPrevDay + "&compareTo=" + wsPrevDay,
      { headers: { cookie: cookie } });
    const wsCmpCsvLines = wsCmpCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wsCmpCsvRow = String(wsCmpCsvLines[1] || "").split(",");
    const wsCmpCsvRow2 = String(wsCmpCsvLines[2] || "").split(",");
    const wsCmpBadOrder = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=" + wsDay + "&compareTo=" + wsPrevDay,
      { headers: { cookie: cookie } });
    const wsCmpBadOrderBody = dsvBody(wsCmpBadOrder) || {};
    const wsCmpMissing = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=" + wsPrevDay,
      { headers: { cookie: cookie } });
    const wsCmpMissingBody = dsvBody(wsCmpMissing) || {};
    const wsCmpBadDay = await askC("/api/watch-summary?from=" + wsDay +
      "&to=" + wsDay + "&compareFrom=2026-02-30&compareTo=" + wsPrevDay,
      { headers: { cookie: cookie } });
    const wsCmpBadDayBody = dsvBody(wsCmpBadDay) || {};
    ok("the watch summary comparison CSV is named after the summary range with the comparison header and both range marks, and an invalid comparison range answers 400 with the written line",
      wsCmpCsv.status === 200 &&
      String(wsCmpCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wsCmpCsv.headers.get("content-disposition") || "").indexOf(
        "attachment; filename=irx-watch-summary-compare-" + wsDay + "-" + wsDay + ".csv") >= 0 &&
      String(wsCmpCsv.headers.get("x-irx-rows") || "") === "2" &&
      wsCmpCsv.text.indexOf("country,path,newCases,compareNewCases,caseDiff,newQty,compareNewQty,qtyDiff,gap,compareGap,gapChanged,isNew,isReduced") === 0 &&
      wsCmpCsvLines.length === 3 &&
      wsCmpCsvRow.slice(0, 8).join(",") === "DE,export,3,0,3,28,0,28" &&
      wsCmpCsvRow.slice(8, 10).join(",") === "buyer," &&
      wsCmpCsvRow.slice(10, 13).join(",") === ",yes,no" &&
      wsCmpCsvRow2.slice(0, 8).join(",") === "DE,import,0,0,0,0,0,0" &&
      wsCmpCsvRow2.slice(10, 13).join(",") === ",no,no" &&
      wsCmpCsv.text.indexOf(caseId) === -1 &&
      wsCmpCsv.text.indexOf("@") === -1 &&
      wsCmpCsv.text.indexOf("REQ-") === -1 &&
      wsCmpBadOrder.status === 400 &&
      String(wsCmpBadOrderBody.error || "").indexOf("comparison") >= 0 &&
      String(wsCmpBadOrderBody.error || "").indexOf("not before its start") >= 0 &&
      wsCmpMissing.status === 400 &&
      String(wsCmpMissingBody.error || "").indexOf("two days") >= 0 &&
      wsCmpBadDay.status === 400 &&
      String(wsCmpBadDayBody.error || "").indexOf("two days") >= 0 &&
      (await askC("/api/watch-summary?from=" + wsDay + "&to=" + wsDay +
        "&compareFrom=" + wsPrevDay + "&compareTo=" + wsPrevDay)).status === 401,
      JSON.stringify([wsCmpCsv.status, wsCmpCsv.headers.get("content-disposition"),
        wsCmpCsvRow, wsCmpCsvRow2, wsCmpBadOrderBody.error,
        wsCmpMissingBody.error, wsCmpBadDayBody.error]).slice(0, 240));
    const wlReadUnknown = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: "WCH-NOPE" }) });
    const wlNoReason = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlAddWatch.id, reason: "" }) });
    const wlNoReasonKey = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlAddWatch.id }) });
    const wlNoId = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", reason: "no market named" }) });
    const wlBadAction = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "steal", id: wlAddWatch.id }) });
    const wlSalesRemove = await askC("/api/watchlist", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "remove", id: wlAddWatch.id,
        reason: "a scoped account's reason" }) });
    ok("a new reading of an unknown market is 404, a removal without a reason or an id is refused, and so is an action nobody knows or a scoped account",
      wlReadUnknown.status === 404 && wlNoReason.status === 400 &&
      wlNoReasonKey.status === 400 && wlNoId.status === 400 &&
      wlBadAction.status === 400 && wlSalesRemove.status === 403,
      JSON.stringify([wlReadUnknown.status, wlNoReason.status, wlNoReasonKey.status,
        wlNoId.status, wlBadAction.status, wlSalesRemove.status]).slice(0, 200));
    const wlRemove = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlAddWatch.id,
        reason: "the market is covered now" }) });
    const wlRemoveBody = dsvBody(wlRemove) || {};
    const wlRemoveAgain = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlAddWatch.id,
        reason: "the market is covered now" }) });
    const wlAfterRemove = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlAfterRemoveBody = dsvBody(wlAfterRemove) || {};
    ok("the owner takes the market off with its reason, the reason is in the audit line, a second removal is 404 and the list keeps the other market",
      wlRemove.status === 200 && wlRemoveBody.ok === true &&
      wlRemoveBody.id === wlAddWatch.id &&
      wlRemoveBody.reason === "the market is covered now" &&
      Array.isArray(wlRemoveBody.audit) && wlRemoveBody.audit[0].action === "watch.remove" &&
      wlRemoveBody.audit[0].recordTable === "watches" &&
      wlRemoveBody.audit[0].recordId === wlAddWatch.id &&
      wlRemoveBody.audit[0].reason === "the market is covered now" &&
      wlRemoveAgain.status === 404 &&
      wlAfterRemove.status === 200 && wlAfterRemoveBody.count === 1 &&
      (wlAfterRemoveBody.watches || []).every(function (one) {
        return one && !(one.country === "DE" && one.path === "export");
      }),
      wlRemove.text.slice(0, 240));

    /* ---- the export and the import of the watch list over HTTP: the owner
       exports the watched markets as a CSV file and imports a text of
       markets, one a line — the same rules of country and path, a bad line
       400 naming its line and nothing imported, an existing market counted
       and not put on again, and a new market saved with its previous
       reading ---- */
    const wlCsvOut = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    ok("the export is a CSV file of the watched markets with the header, the market and no identity",
      wlCsvOut.status === 200 &&
      String(wlCsvOut.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wlCsvOut.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(wlCsvOut.headers.get("x-irx-rows") || "") === "1" &&
      wlCsvOut.text.indexOf("country,path") === 0 &&
      wlCsvOut.text.indexOf("\nDE,import") >= 0 &&
      wlCsvOut.text.indexOf("WCH-") === -1,
      wlCsvOut.text.slice(0, 200));
    const wlBadFormat = await askC("/api/watchlist?format=xml", { headers: { cookie: cookie } });
    const wlImportBad = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import", text: "country,path\nFR,import\nGermany,export" }) });
    const wlImportBadBody = dsvBody(wlImportBad) || {};
    const wlImportList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlImportListBody = dsvBody(wlImportList) || {};
    ok("an import with a bad line is 400 naming its line and imports nothing, and a format it does not know is refused",
      wlBadFormat.status === 400 &&
      wlImportBad.status === 400 && wlImportBadBody.line === 3 &&
      String(wlImportBadBody.error || "").indexOf("line 3") >= 0 &&
      wlImportList.status === 200 && wlImportListBody.count === 1,
      wlImportList.text.slice(0, 200));
    const wlSalesImport = await askC("/api/watchlist", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "import", text: "FR,import" }) });
    const wlNoText = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import", text: "" }) });
    const wlImportRun = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import",
        text: "country,path\nDE,import\nFR,import\nDE,import\nIR,service\n" }) });
    const wlImportRunBody = dsvBody(wlImportRun) || {};
    const wlAfterImport = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlAfterImportBody = dsvBody(wlAfterImport) || {};
    const wlFrRow = (wlAfterImportBody.watches || []).filter(function (one) {
      return one && one.country === "FR" && one.path === "import";
    })[0] || null;
    ok("the owner imports a text of markets: the new markets are saved with their previous reading, the existing market is counted and not put on again",
      wlSalesImport.status === 403 && wlNoText.status === 400 &&
      wlImportRun.status === 200 && wlImportRunBody.ok === true &&
      wlImportRunBody.added === 2 && wlImportRunBody.existing === 2 &&
      Array.isArray(wlImportRunBody.ids) && wlImportRunBody.ids.length === 2 &&
      wlAfterImport.status === 200 && wlAfterImportBody.count === 3 &&
      Boolean(wlFrRow) && wlFrRow.previous && wlFrRow.previous.cases === 0 &&
      wlFrRow.previous.gap === null,
      JSON.stringify([wlSalesImport.status, wlNoText.status, wlImportRunBody.added,
        wlImportRunBody.existing, wlAfterImportBody.count]).slice(0, 200));
    const wlCsvAfter = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    ok("the export after the import carries every watched market as one line each",
      wlCsvAfter.status === 200 &&
      String(wlCsvAfter.headers.get("x-irx-rows") || "") === "3" &&
      wlCsvAfter.text.indexOf("country,path") === 0 &&
      wlCsvAfter.text.indexOf("\nDE,import") >= 0 &&
      wlCsvAfter.text.indexOf("\nFR,import") >= 0 &&
      wlCsvAfter.text.indexOf("\nIR,service") >= 0,
      wlCsvAfter.text.slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: String((wlImportRunBody.ids || [])[0] || ""),
        reason: "the import check is done" }) });
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: String((wlImportRunBody.ids || [])[1] || ""),
        reason: "the import check is done" }) });

    /* ---- the history of the readings of each watch over HTTP: a new reading
       keeps the previous reading it replaced in the market's own history —
       newest first, at most ten, the day, the cases and the quantity, and no
       identity; the list row gives it beside its previous reading, and
       taking the market off takes its history with it ---- */
    const wlHistList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlHistListBody = dsvBody(wlHistList) || {};
    const wlHistImport = (wlHistListBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    ok("the watch list row carries an empty history before any new reading",
      wlHistList.status === 200 && Boolean(wlHistImport) &&
      Array.isArray(wlHistImport.history) && wlHistImport.history.length === 0,
      wlHistList.text.slice(0, 200));
    const wlHistAdd = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlHistAddBody = dsvBody(wlHistAdd) || {};
    const wlHistId = String((wlHistAddBody.watch && wlHistAddBody.watch.id) || "");
    const wlHistRead1 = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlHistId }) });
    const wlHistRead2 = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlHistId }) });
    const wlHistAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlHistAfterBody = dsvBody(wlHistAfter) || {};
    const wlHistRow = (wlHistAfterBody.watches || []).filter(function (one) {
      return one && one.id === wlHistId;
    })[0] || null;
    const wlHistRows = Array.isArray(wlHistRow && wlHistRow.history)
      ? wlHistRow.history : [];
    ok("new readings keep the previous readings in the market's history, newest first, with the day, the cases and the quantity and no identity",
      wlHistAdd.status === 200 && wlHistId.indexOf("WCH-") === 0 &&
      wlHistRead1.status === 200 && wlHistRead2.status === 200 &&
      wlHistAfter.status === 200 && Boolean(wlHistRow) &&
      wlHistRows.length === 2 &&
      wlHistRows[0].cases === 3 && wlHistRows[0].qty === 28 &&
      wlHistRows[0].day === wsDay && wlHistRows[1].day === wsDay &&
      wlHistRow.previous.cases === 3 &&
      wlHistAfter.text.indexOf('"partyId"') === -1 &&
      wlHistAfter.text.indexOf('"caseId"') === -1 &&
      wlHistAfter.text.indexOf('"company"') === -1 &&
      JSON.stringify(wlHistRows).indexOf("REQ-") === -1,
      JSON.stringify(wlHistRows).slice(0, 240));
    const wlHistRemove = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlHistId,
        reason: "the history check is done" }) });
    const wlHistAgain = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlHistAgainBody = dsvBody(wlHistAgain) || {};
    const wlHistAgainWatch = wlHistAgainBody.watch || {};
    const wlHistAgainList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlHistAgainListBody = dsvBody(wlHistAgainList) || {};
    const wlHistAgainRow = (wlHistAgainListBody.watches || []).filter(function (one) {
      return one && one.id === wlHistAgainWatch.id;
    })[0] || null;
    ok("taking the market off takes its history with it, and the market put on again starts with no history",
      wlHistRemove.status === 200 && wlHistAgain.status === 200 &&
      wlHistAgainWatch.id !== wlHistId &&
      Boolean(wlHistAgainRow) && Array.isArray(wlHistAgainRow.history) &&
      wlHistAgainRow.history.length === 0 &&
      wlHistAgainRow.previous.cases === 3,
      JSON.stringify(wlHistAgainRow && wlHistAgainRow.history).slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlHistAgainWatch.id,
        reason: "the history check is done" }) });

    /* ---- the new-gap view of the watch list over HTTP: the server's
       gaps=new filter keeps only the markets whose gap is new or whose
       missing side changed since the previous reading, with the written
       reasons, the new demand and the missing side now; a market with no
       new gap is not in the view, and the answer carries no identity ---- */
    const wlGapsBad = await askC("/api/watchlist?gaps=old", { headers: { cookie: cookie } });
    const wlGapsEmpty = await askC("/api/watchlist?gaps=new", { headers: { cookie: cookie } });
    const wlGapsEmptyBody = dsvBody(wlGapsEmpty) || {};
    ok("the gaps view is gaps=new — another value is 400 — and a market whose gap is not new is not in the view",
      wlGapsBad.status === 400 && wlGapsEmpty.status === 200 &&
      wlGapsEmptyBody.ok === true && wlGapsEmptyBody.gaps === "new" &&
      wlGapsEmptyBody.count === 0 &&
      (wlGapsEmptyBody.watches || []).length === 0,
      wlGapsEmpty.text.slice(0, 200));
    const wlGapsCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, unit: "t",
        path: "import", destCountry: "DE" }) });
    let wlGapsCaseId = "";
    try { wlGapsCaseId = String(JSON.parse(wlGapsCase.text).id || ""); } catch (err) {}
    const wlGapsNew = await askC("/api/watchlist?gaps=new", { headers: { cookie: cookie } });
    const wlGapsNewBody = dsvBody(wlGapsNew) || {};
    const wlGapsRow = (wlGapsNewBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    ok("a watched market whose gap is new since the previous reading is in the view with its missing side, its new demand and its written reasons, and no identity",
      wlGapsCase.status === 200 && wlGapsNew.status === 200 &&
      wlGapsNewBody.count === 1 && Boolean(wlGapsRow) &&
      wlGapsRow.gapNew === true && wlGapsRow.gap &&
      wlGapsRow.gap.side === "supplier" &&
      wlGapsRow.gap.missing.indexOf("supplier") >= 0 &&
      wlGapsRow.new.cases === 1 && wlGapsRow.new.qty === 2 &&
      Array.isArray(wlGapsRow.reasons) &&
      wlGapsRow.reasons.some(function (one) {
        return one.indexOf("a gap is open in this market and none was open") >= 0;
      }) &&
      wlGapsNew.text.indexOf('"partyId"') === -1 &&
      wlGapsNew.text.indexOf('"caseId"') === -1 &&
      wlGapsNew.text.indexOf('"company"') === -1 &&
      wlGapsNew.text.indexOf(wlGapsCaseId) === -1,
      wlGapsNew.text.slice(0, 240));
    const wlGapsRead = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlHistImport.id }) });
    const wlGapsSupplier = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Gap View Supplier DE", country: "DE" }) });
    let wlGapsSupplierId = "";
    try {
      wlGapsSupplierId = String(JSON.parse(wlGapsSupplier.text).party.id || "");
    } catch (err) {}
    const wlGapsVerified = await askC("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "status", id: wlGapsSupplierId,
        status: "verified" }) });
    const wlGapsChanged = await askC("/api/watchlist?gaps=new", { headers: { cookie: cookie } });
    const wlGapsChangedBody = dsvBody(wlGapsChanged) || {};
    const wlGapsChangedRow = (wlGapsChangedBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    ok("a gap whose missing side changed since the previous reading stays in the view with its changed reason and the missing side now",
      wlGapsRead.status === 200 && wlGapsSupplier.status === 200 &&
      wlGapsVerified.status === 200 &&
      wlGapsChanged.status === 200 && wlGapsChangedBody.count === 1 &&
      Boolean(wlGapsChangedRow) && wlGapsChangedRow.gapNew === true &&
      wlGapsChangedRow.gap.side === "supplier" &&
      wlGapsChangedRow.gap.missing.indexOf("listing") >= 0 &&
      wlGapsChangedRow.gap.missing.indexOf("supplier") === -1 &&
      wlGapsChangedRow.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wlGapsChanged.text.indexOf('"caseId"') === -1,
      wlGapsChanged.text.slice(0, 240));
    const wlGapsAdd = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export" }) });
    const wlGapsAddBody = dsvBody(wlGapsAdd) || {};
    const wlGapsExportId = String((wlGapsAddBody.watch && wlGapsAddBody.watch.id) || "");
    const wlGapsStill = await askC("/api/watchlist?gaps=new", { headers: { cookie: cookie } });
    const wlGapsStillBody = dsvBody(wlGapsStill) || {};
    const wlGapsFull = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlGapsFullBody = dsvBody(wlGapsFull) || {};
    const wlGapsExportRow = (wlGapsFullBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "export";
    })[0] || null;
    ok("a market whose gap is not new stays out of the view while the full list still has it with its gapNew flag",
      wlGapsAdd.status === 200 && wlGapsStill.status === 200 &&
      wlGapsStillBody.count === 1 &&
      (wlGapsStillBody.watches || []).every(function (one) {
        return one && !(one.country === "DE" && one.path === "export");
      }) &&
      wlGapsFull.status === 200 && wlGapsFullBody.count === 2 &&
      Boolean(wlGapsExportRow) && wlGapsExportRow.gapNew === false,
      wlGapsStill.text.slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlGapsExportId,
        reason: "the gaps view check is done" }) });

    /* ---- the country filter of the watch list over HTTP: the server's
       country filter keeps only the markets of that two-letter country, a
       country that is not two letters is 400, the country filter and the
       gaps filter work together, the CSV of the view carries its rows, and
       the answer carries no identity ---- */
    const wlCountryBad = await askC("/api/watchlist?country=Germany", { headers: { cookie: cookie } });
    const wlCountryShort = await askC("/api/watchlist?country=D", { headers: { cookie: cookie } });
    ok("the country filter is two letters — another value is 400",
      wlCountryBad.status === 400 && wlCountryShort.status === 400,
      wlCountryBad.text.slice(0, 160));
    const wlCountryAdd = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "FR", path: "import" }) });
    const wlCountryAddBody = dsvBody(wlCountryAdd) || {};
    const wlCountryFrId = String((wlCountryAddBody.watch && wlCountryAddBody.watch.id) || "");
    const wlCountryCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: "import", destCountry: "FR" }) });
    let wlCountryCaseId = "";
    try { wlCountryCaseId = String(JSON.parse(wlCountryCase.text).id || ""); } catch (err) {}
    const wlCountryDe = await askC("/api/watchlist?country=de", { headers: { cookie: cookie } });
    const wlCountryDeBody = dsvBody(wlCountryDe) || {};
    const wlCountryFr = await askC("/api/watchlist?country=FR", { headers: { cookie: cookie } });
    const wlCountryFrBody = dsvBody(wlCountryFr) || {};
    const wlCountryFrRow = (wlCountryFrBody.watches || []).filter(function (one) {
      return one && one.country === "FR" && one.path === "import";
    })[0] || null;
    const wlCountryNone = await askC("/api/watchlist?country=OM", { headers: { cookie: cookie } });
    const wlCountryNoneBody = dsvBody(wlCountryNone) || {};
    ok("only the markets of that country are in the view, with the country in the answer and no identity",
      wlCountryAdd.status === 200 && wlCountryFrId.indexOf("WCH-") === 0 &&
      wlCountryCase.status === 200 &&
      wlCountryDe.status === 200 && wlCountryDeBody.country === "DE" &&
      wlCountryDeBody.count === 1 &&
      (wlCountryDeBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import";
      }) &&
      wlCountryFr.status === 200 && wlCountryFrBody.country === "FR" &&
      wlCountryFrBody.count === 1 && Boolean(wlCountryFrRow) &&
      wlCountryFrRow.gapNew === true && wlCountryFrRow.gap &&
      wlCountryFrRow.gap.side === "supplier" &&
      wlCountryFrRow.gap.missing.indexOf("supplier") >= 0 &&
      wlCountryFrRow.reasons.some(function (one) {
        return one.indexOf("a gap is open in this market and none was open") >= 0;
      }) &&
      wlCountryNone.status === 200 && wlCountryNoneBody.country === "OM" &&
      wlCountryNoneBody.count === 0 &&
      (wlCountryNoneBody.watches || []).length === 0 &&
      wlCountryFr.text.indexOf('"partyId"') === -1 &&
      wlCountryFr.text.indexOf('"caseId"') === -1 &&
      wlCountryFr.text.indexOf('"company"') === -1 &&
      wlCountryFr.text.indexOf(wlCountryCaseId) === -1,
      wlCountryFr.text.slice(0, 240));
    const wlCountryNewBoth = await askC("/api/watchlist?gaps=new", { headers: { cookie: cookie } });
    const wlCountryNewBothBody = dsvBody(wlCountryNewBoth) || {};
    const wlCountryNewDe = await askC("/api/watchlist?gaps=new&country=DE", { headers: { cookie: cookie } });
    const wlCountryNewDeBody = dsvBody(wlCountryNewDe) || {};
    const wlCountryNewDeRow = (wlCountryNewDeBody.watches || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null;
    const wlCountryNewFr = await askC("/api/watchlist?gaps=new&country=FR", { headers: { cookie: cookie } });
    const wlCountryNewFrBody = dsvBody(wlCountryNewFr) || {};
    const wlCountryNewNone = await askC("/api/watchlist?gaps=new&country=OM", { headers: { cookie: cookie } });
    const wlCountryNewNoneBody = dsvBody(wlCountryNewNone) || {};
    const wlCountryNewBad = await askC("/api/watchlist?gaps=old&country=DE", { headers: { cookie: cookie } });
    ok("the country filter and the gaps filter work together — each keeps its own market and no identity is in the answer",
      wlCountryNewBoth.status === 200 && wlCountryNewBothBody.count === 2 &&
      wlCountryNewDe.status === 200 && wlCountryNewDeBody.gaps === "new" &&
      wlCountryNewDeBody.country === "DE" && wlCountryNewDeBody.count === 1 &&
      Boolean(wlCountryNewDeRow) && wlCountryNewDeRow.gapNew === true &&
      wlCountryNewDeRow.gap.side === "supplier" &&
      wlCountryNewDeRow.gap.missing.indexOf("listing") >= 0 &&
      wlCountryNewDeRow.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wlCountryNewFr.status === 200 && wlCountryNewFrBody.count === 1 &&
      wlCountryNewFrBody.country === "FR" &&
      (wlCountryNewFrBody.watches || []).every(function (one) {
        return one && one.country === "FR";
      }) &&
      wlCountryNewNone.status === 200 && wlCountryNewNoneBody.gaps === "new" &&
      wlCountryNewNoneBody.country === "OM" && wlCountryNewNoneBody.count === 0 &&
      wlCountryNewBad.status === 400 &&
      wlCountryNewDe.text.indexOf('"caseId"') === -1 &&
      wlCountryNewDe.text.indexOf('"company"') === -1 &&
      wlCountryNewDe.text.indexOf(wlCountryCaseId) === -1,
      wlCountryNewDe.text.slice(0, 240));
    const wlCountryCsv = await askC("/api/watchlist?format=csv&country=FR", { headers: { cookie: cookie } });
    ok("the CSV of the country view is a file with only the markets of that country",
      wlCountryCsv.status === 200 &&
      String(wlCountryCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wlCountryCsv.headers.get("x-irx-rows") || "") === "1" &&
      wlCountryCsv.text.indexOf("country,path") === 0 &&
      wlCountryCsv.text.indexOf("\nFR,import") >= 0 &&
      wlCountryCsv.text.indexOf("DE,import") === -1 &&
      wlCountryCsv.text.indexOf(wlCountryCaseId) === -1,
      wlCountryCsv.text.slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlCountryFrId,
        reason: "the country filter check is done" }) });
    const wlCountryAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlCountryAfterBody = dsvBody(wlCountryAfter) || {};
    ok("the owner takes the market of the country view off, and the list keeps its other market by country",
      wlCountryAfter.status === 200 && wlCountryAfterBody.count === 1 &&
      (wlCountryAfterBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import";
      }),
      wlCountryAfter.text.slice(0, 200));

    /* ---- the owner's note on a watched market over HTTP: at most three
       hundred characters, kept in the same record (so it is read back beside
       the market in the list row and the CSV), with no email and no case id
       in it, rewritten in place, kept through a new reading, cleared by an
       empty note, and taken off with the market ---- */
    const wlNoteAdd = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "NL", path: "import" }) });
    const wlNoteAddBody = dsvBody(wlNoteAdd) || {};
    const wlNoteId = String((wlNoteAddBody.watch && wlNoteAddBody.watch.id) || "");
    const wlNoteLong = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId, note: "x".repeat(301) }) });
    const wlNoteEmail = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId,
        note: "write to buyer@example.com" }) });
    const wlNoteCase = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId,
        note: "follow REQ-000005 this week" }) });
    const wlNoteNoId = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", note: "no market named" }) });
    const wlNoteUnknown = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: "WCH-NOPE", note: "unknown market" }) });
    const wlNoteSales = await askC("/api/watchlist", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "note", id: wlNoteId, note: "a sales note" }) });
    ok("a note is at most 300 characters, carries no email and no case id, names its market and only the owner writes it",
      wlNoteAdd.status === 200 && wlNoteId.indexOf("WCH-") === 0 &&
      wlNoteLong.status === 400 && wlNoteEmail.status === 400 &&
      wlNoteCase.status === 400 && wlNoteNoId.status === 400 &&
      wlNoteUnknown.status === 404 && wlNoteSales.status === 403,
      JSON.stringify([wlNoteLong.status, wlNoteEmail.status, wlNoteCase.status,
        wlNoteNoId.status, wlNoteUnknown.status, wlNoteSales.status]).slice(0, 200));
    const wlNoteSave = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId,
        note: "Demand grows after the harvest" }) });
    const wlNoteSaveBody = dsvBody(wlNoteSave) || {};
    const wlNoteList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlNoteListBody = dsvBody(wlNoteList) || {};
    const wlNoteRow = (wlNoteListBody.watches || []).filter(function (one) {
      return one && one.id === wlNoteId;
    })[0] || null;
    ok("the note is kept in the same record with the market and read back in the list row beside that market, with no identity",
      wlNoteSave.status === 200 && wlNoteSaveBody.ok === true &&
      wlNoteSaveBody.id === wlNoteId &&
      wlNoteSaveBody.note === "Demand grows after the harvest" &&
      Array.isArray(wlNoteSaveBody.audit) &&
      wlNoteSaveBody.audit[0].action === "watch.note" &&
      wlNoteSaveBody.audit[0].recordTable === "watches" &&
      wlNoteSaveBody.audit[0].source === "watchlist" &&
      wlNoteList.status === 200 && Boolean(wlNoteRow) &&
      wlNoteRow.note === "Demand grows after the harvest" &&
      wlNoteRow.country === "NL" && wlNoteRow.path === "import" &&
      wlNoteList.text.indexOf('"partyId"') === -1 &&
      wlNoteList.text.indexOf('"caseId"') === -1 &&
      wlNoteList.text.indexOf('"company"') === -1 &&
      wlNoteList.text.indexOf("@") === -1 &&
      wlNoteList.text.indexOf(caseId) === -1,
      wlNoteList.text.slice(0, 240));
    const wlNoteCsv = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    const wlNoteChange = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId,
        note: "Check, then call the office" }) });
    const wlNoteCsvAfter = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    ok("the CSV of the watch list carries the note beside its market and quotes its comma",
      wlNoteCsv.status === 200 &&
      String(wlNoteCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      wlNoteCsv.text.indexOf("country,path,note") === 0 &&
      wlNoteCsv.text.indexOf("\nNL,import,Demand grows after the harvest") >= 0 &&
      wlNoteCsv.text.indexOf("@") === -1 && wlNoteCsv.text.indexOf(caseId) === -1 &&
      wlNoteCsv.text.indexOf("WCH-") === -1 &&
      wlNoteChange.status === 200 &&
      wlNoteCsvAfter.text.indexOf("\nNL,import,\"Check, then call the office\"") >= 0,
      wlNoteCsvAfter.text.slice(0, 240));
    const wlNoteRead = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "read", id: wlNoteId }) });
    const wlNoteAfterRead = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlNoteAfterReadBody = dsvBody(wlNoteAfterRead) || {};
    const wlNoteReadRow = (wlNoteAfterReadBody.watches || []).filter(function (one) {
      return one && one.id === wlNoteId;
    })[0] || null;
    const wlNoteClear = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId, note: "" }) });
    const wlNoteClearList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlNoteClearBody = dsvBody(wlNoteClearList) || {};
    const wlNoteClearRow = (wlNoteClearBody.watches || []).filter(function (one) {
      return one && one.id === wlNoteId;
    })[0] || null;
    const wlNoteClearCsv = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    ok("a new reading keeps the note and an empty note clears it in the row and the CSV",
      wlNoteRead.status === 200 && Boolean(wlNoteReadRow) &&
      wlNoteReadRow.note === "Check, then call the office" &&
      wlNoteClear.status === 200 && Boolean(wlNoteClearRow) &&
      wlNoteClearRow.note === "" &&
      wlNoteClearCsv.text.indexOf("\nNL,import,\n") >= 0,
      wlNoteClearCsv.text.slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "note", id: wlNoteId,
        note: "Taken off with its note" }) });
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlNoteId,
        reason: "the note check is done" }) });
    const wlNoteAfterRemove = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlNoteAfterRemoveBody = dsvBody(wlNoteAfterRemove) || {};
    const wlNoteCsvAfterRemove = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    const wlNoteAgain = await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "NL", path: "import" }) });
    const wlNoteAgainBody = dsvBody(wlNoteAgain) || {};
    const wlNoteAgainId = String((wlNoteAgainBody.watch && wlNoteAgainBody.watch.id) || "");
    ok("taking the market off takes its note too, and the market put on again starts with no note",
      wlNoteAfterRemove.status === 200 && wlNoteAfterRemoveBody.count === 1 &&
      (wlNoteAfterRemoveBody.watches || []).length === 1 &&
      (wlNoteAfterRemoveBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import";
      }) &&
      wlNoteCsvAfterRemove.text.indexOf("NL,import") === -1 &&
      wlNoteCsvAfterRemove.text.indexOf("Taken off with its note") === -1 &&
      wlNoteAgain.status === 200 &&
      wlNoteAgainBody.watch && wlNoteAgainBody.watch.note === "" &&
      wlNoteAgainId !== wlNoteId,
      wlNoteAfterRemove.text.slice(0, 200));
    await askC("/api/watchlist", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: wlNoteAgainId,
        reason: "the note check is done" }) });

    /* ---- the weekly watch digest over HTTP: for each account with a watched
       market that has a new gap or new demand since its previous reading, one
       outbox row on the internal channel with the week's key, the list of that
       week's markets and the reason of each, no contact and no case id, once
       for each account in each week; a second run in the same week adds
       nothing and the next week is a new row ---- */
    const wdRules = require("../server/watchdigest.js");
    const wdDay = new Date().toISOString().slice(0, 10);
    const wdNextWeekDay = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const wdWeek = wdRules.weekOf(wdDay);
    const wdAnon = await askC("/api/watch-digest?day=" + wdDay);
    const wdSalesGet = await askC("/api/watch-digest?day=" + wdDay,
      { headers: { cookie: salesCookie } });
    const wdSalesPost = await askC("/api/watch-digest", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ day: wdDay }) });
    const wdBadGet = await askC("/api/watch-digest?day=2026-02-30", { headers: { cookie: cookie } });
    const wdBadPost = await askC("/api/watch-digest", { method: "POST", headers: owner,
      body: JSON.stringify({ day: "2026-13-01" }) });
    ok("the weekly watch digest refuses an anonymous caller, a scoped account and a day that is no date",
      wdAnon.status === 401 && wdSalesGet.status === 403 && wdSalesPost.status === 403 &&
      wdBadGet.status === 400 && wdBadPost.status === 400,
      JSON.stringify([wdAnon.status, wdSalesGet.status, wdSalesPost.status,
        wdBadGet.status, wdBadPost.status]).slice(0, 200));
    const wdPlan = await askC("/api/watch-digest?day=" + wdDay, { headers: { cookie: cookie } });
    const wdPlanBody = dsvBody(wdPlan) || {};
    const wdPlanRow = (wdPlanBody.rows || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    const wdPlanMarket = wdPlanRow ? (wdPlanRow.markets || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null : null;
    ok("the weekly digest reads the watched market with its reason for its account, not yet queued, with no contact and no case id",
      wdPlan.status === 200 && wdPlanBody.ok === true &&
      wdPlanBody.channel === "internal" && wdPlanBody.day === wdDay &&
      wdPlanBody.week === wdWeek && wdPlanBody.accounts === 1 &&
      Boolean(wdPlanRow) &&
      wdPlanRow.key === "WATCHWEEK:" + wdWeek + ":" + wlHistImport.by &&
      wdPlanRow.queued === false && wdPlanRow.count === 1 &&
      Boolean(wdPlanMarket) && wdPlanMarket.gapNew === true &&
      wdPlanMarket.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wdPlan.text.indexOf("@") === -1 &&
      wdPlan.text.indexOf("REQ-") === -1 &&
      wdPlan.text.indexOf(caseId) === -1,
      wdPlan.text.slice(0, 240));
    const wdRun = await askC("/api/watch-digest", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wdDay }) });
    const wdRan = dsvBody(wdRun) || {};
    const wdMade = (wdRan.notifications || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    ok("the digest pass queues one outbox row on the internal channel for the account with the week's key",
      wdRun.status === 200 && wdRan.ok === true && wdRan.channel === "internal" &&
      wdRan.day === wdDay && wdRan.week === wdWeek && wdRan.queued >= 1 &&
      Boolean(wdMade) && String(wdMade.outboxId || "").indexOf("OUT-") === 0 &&
      wdMade.key === "WATCHWEEK:" + wdWeek + ":" + wlHistImport.by &&
      (wdMade.markets || []).length === 1 &&
      wdRun.text.indexOf("@") === -1 && wdRun.text.indexOf("REQ-") === -1 &&
      wdRun.text.indexOf(caseId) === -1,
      wdRun.text.slice(0, 240));
    const wdOutboxGet = await askC("/api/outbox", { headers: { cookie: cookie } });
    const wdOutboxBody = dsvBody(wdOutboxGet) || {};
    const wdOutboxRow = (wdOutboxBody.rows || []).filter(function (one) {
      return one && one.id === (wdMade && wdMade.outboxId);
    })[0] || null;
    ok("the outbox row waits on the internal channel for the account's id with the week's markets and reasons and no contact in its words",
      wdOutboxGet.status === 200 && Boolean(wdOutboxRow) &&
      wdOutboxRow.channel === "internal" && wdOutboxRow.to === wlHistImport.by &&
      wdOutboxRow.status === "queued" &&
      String(wdOutboxRow.body || "").indexOf("DE / import") >= 0 &&
      String(wdOutboxRow.body || "").indexOf("missing side of the gap changed") >= 0 &&
      String(wdOutboxRow.body || "").indexOf("@") === -1 &&
      String(wdOutboxRow.body || "").indexOf("REQ-") === -1 &&
      String(wdOutboxRow.body || "").indexOf(caseId) === -1,
      JSON.stringify(wdOutboxRow).slice(0, 240));
    const wdAgain = await askC("/api/watch-digest", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wdDay }) });
    const wdAgainBody = dsvBody(wdAgain) || {};
    ok("a second run of the weekly digest in the same week adds nothing",
      wdAgain.status === 200 && wdAgainBody.ok === true && wdAgainBody.queued === 0 &&
      wdAgainBody.repeated >= 1 && (wdAgainBody.notifications || []).length === 0 &&
      wdAgainBody.week === wdWeek,
      JSON.stringify([wdAgainBody.queued, wdAgainBody.repeated]).slice(0, 120));
    const wdNext = await askC("/api/watch-digest", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wdNextWeekDay }) });
    const wdNextBody = dsvBody(wdNext) || {};
    const wdNextMade = (wdNextBody.notifications || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    ok("the digest of the next week is a new row with a new weekly key",
      wdNext.status === 200 && wdNextBody.ok === true && wdNextBody.queued >= 1 &&
      Boolean(wdNextMade) && wdNextMade.key !== (wdMade && wdMade.key) &&
      wdNextMade.outboxId !== (wdMade && wdMade.outboxId) &&
      wdNextBody.week === wdRules.weekOf(wdNextWeekDay) &&
      wdNextBody.week !== wdWeek,
      wdNext.text.slice(0, 160));
    const wdQueuedGet = await askC("/api/watch-digest?day=" + wdDay,
      { headers: { cookie: cookie } });
    const wdQueuedBody = dsvBody(wdQueuedGet) || {};
    const wdQueuedList = Array.isArray(wdQueuedBody.queuedDigests)
      ? wdQueuedBody.queuedDigests : [];
    const wdQueuedFirst = wdQueuedList.filter(function (one) {
      return one && one.week === wdWeek && one.accountId === wlHistImport.by;
    })[0] || null;
    const wdQueuedNext = wdQueuedList.filter(function (one) {
      return one && one.week === wdRules.weekOf(wdNextWeekDay) &&
        one.accountId === wlHistImport.by;
    })[0] || null;
    const wdQueuedMarket = wdQueuedFirst
      ? (wdQueuedFirst.markets || []).filter(function (one) {
        return one && one.country === "DE" && one.path === "import";
      })[0] || null
      : null;
    ok("the GET of the weekly digest also returns the queued WATCHWEEK rows from the outbox — the week, the account, that week's markets with their reasons and the queued time, with no contact or case id — and POST keeps the same behaviour",
      wdQueuedGet.status === 200 && wdQueuedBody.ok === true &&
      wdQueuedBody.week === wdWeek && wdQueuedList.length >= 2 &&
      Boolean(wdQueuedFirst) &&
      wdQueuedFirst.key === "WATCHWEEK:" + wdWeek + ":" + wlHistImport.by &&
      wdQueuedFirst.accountId === wlHistImport.by &&
      Number(wdQueuedFirst.queuedAt) > 0 &&
      wdQueuedFirst.at === wdQueuedFirst.queuedAt &&
      Boolean(wdQueuedMarket) && Array.isArray(wdQueuedMarket.reasons) &&
      wdQueuedMarket.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      Boolean(wdQueuedNext) &&
      wdQueuedNext.key ===
        "WATCHWEEK:" + wdRules.weekOf(wdNextWeekDay) + ":" + wlHistImport.by &&
      (wdQueuedBody.rows || []).some(function (one) {
        return one && one.accountId === wlHistImport.by && one.queued === true;
      }) &&
      wdQueuedGet.text.indexOf("@") === -1 &&
      wdQueuedGet.text.indexOf("REQ-") === -1 &&
      wdQueuedGet.text.indexOf(caseId) === -1,
      JSON.stringify([wdQueuedList.length, wdQueuedFirst,
        wdQueuedMarket]).slice(0, 240));

    const wdBadFormat = await askC("/api/watch-digest?format=xml&day=" + wdDay,
      { headers: { cookie: cookie } });
    const wdCsvGet = await askC("/api/watch-digest?format=csv&day=" + wdDay,
      { headers: { cookie: cookie } });
    const wdCsvLines = wdCsvGet.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wdCsvBadDay = await askC("/api/watch-digest?format=csv&day=2026-02-30",
      { headers: { cookie: cookie } });
    ok("the weekly digest CSV is a file with the header week,account,country,path,reasons,queuedAt and one line per queued market with no contact or case id, and an unknown format is 400",
      wdBadFormat.status === 400 && wdCsvBadDay.status === 400 &&
      wdCsvGet.status === 200 &&
      String(wdCsvGet.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wdCsvGet.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(wdCsvGet.headers.get("x-irx-rows") || "") === String(wdCsvLines.length - 1) &&
      wdCsvGet.text.indexOf("week,account,country,path,reasons,queuedAt") === 0 &&
      wdCsvGet.text.indexOf(wdWeek + "," + wlHistImport.by + ",DE,import,") >= 0 &&
      wdCsvGet.text.indexOf("missing side of the gap changed") >= 0 &&
      wdCsvGet.text.indexOf(wdRules.weekOf(wdNextWeekDay) + "," + wlHistImport.by + ",DE,import,") >= 0 &&
      wdCsvGet.text.indexOf("@") === -1 &&
      wdCsvGet.text.indexOf("REQ-") === -1 &&
      wdCsvGet.text.indexOf(caseId) === -1,
      wdCsvGet.text.slice(0, 240));

    /* ---- the daily watch digest over HTTP: for each account with a watched
       market that has a new gap or new demand since its previous reading, one
       outbox row on the internal channel with the day's key WATCHDAY:<day>:<account>,
       the list of that day's markets and the reason of each, no contact and no
       case id, once for each account in each day; a second run in the same day
       adds nothing and the next day is a new row ---- */
    const wnRules = require("../server/watchdaily.js");
    const wnDay = new Date().toISOString().slice(0, 10);
    const wnNextDay = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const wnAnon = await askC("/api/watch-daily?day=" + wnDay);
    const wnSalesGet = await askC("/api/watch-daily?day=" + wnDay,
      { headers: { cookie: salesCookie } });
    const wnSalesPost = await askC("/api/watch-daily", { method: "POST",
      headers: salesHeaders, body: JSON.stringify({ day: wnDay }) });
    const wnBadGet = await askC("/api/watch-daily?day=2026-02-30",
      { headers: { cookie: cookie } });
    const wnBadPost = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: "2026-13-01" }) });
    ok("the daily watch digest refuses an anonymous caller, a scoped account and a day that is no date",
      wnAnon.status === 401 && wnSalesGet.status === 403 && wnSalesPost.status === 403 &&
      wnBadGet.status === 400 && wnBadPost.status === 400,
      JSON.stringify([wnAnon.status, wnSalesGet.status, wnSalesPost.status,
        wnBadGet.status, wnBadPost.status]).slice(0, 200));
    const wnPlan = await askC("/api/watch-daily?day=" + wnDay,
      { headers: { cookie: cookie } });
    const wnPlanBody = dsvBody(wnPlan) || {};
    const wnPlanRow = (wnPlanBody.rows || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    const wnPlanMarket = wnPlanRow ? (wnPlanRow.markets || []).filter(function (one) {
      return one && one.country === "DE" && one.path === "import";
    })[0] || null : null;
    ok("the daily digest reads the watched market with its reason for its account, not yet queued, with no contact and no case id",
      wnPlan.status === 200 && wnPlanBody.ok === true &&
      wnPlanBody.channel === "internal" && wnPlanBody.day === wnDay &&
      wnPlanBody.accounts === 1 &&
      Boolean(wnPlanRow) &&
      wnPlanRow.key === "WATCHDAY:" + wnDay + ":" + wlHistImport.by &&
      wnPlanRow.day === wnDay && wnPlanRow.queued === false &&
      wnPlanRow.count === 1 &&
      Boolean(wnPlanMarket) && wnPlanMarket.gapNew === true &&
      wnPlanMarket.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      wnPlan.text.indexOf("@") === -1 &&
      wnPlan.text.indexOf("REQ-") === -1 &&
      wnPlan.text.indexOf(caseId) === -1,
      wnPlan.text.slice(0, 240));
    const wnRun = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnDay }) });
    const wnRan = dsvBody(wnRun) || {};
    const wnMade = (wnRan.notifications || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    const wnOutboxGet = await askC("/api/outbox", { headers: { cookie: cookie } });
    const wnOutboxBody = dsvBody(wnOutboxGet) || {};
    const wnOutboxRow = (wnOutboxBody.rows || []).filter(function (one) {
      return one && one.id === (wnMade && wnMade.outboxId);
    })[0] || null;
    ok("the daily digest pass queues one outbox row on the internal channel for the account with the day's key and markets and no contact",
      wnRun.status === 200 && wnRan.ok === true && wnRan.channel === "internal" &&
      wnRan.day === wnDay && wnRan.queued >= 1 &&
      Boolean(wnMade) && String(wnMade.outboxId || "").indexOf("OUT-") === 0 &&
      wnMade.key === "WATCHDAY:" + wnDay + ":" + wlHistImport.by &&
      wnMade.day === wnDay && (wnMade.markets || []).length === 1 &&
      wnRun.text.indexOf("@") === -1 && wnRun.text.indexOf("REQ-") === -1 &&
      wnRun.text.indexOf(caseId) === -1 &&
      wnOutboxGet.status === 200 && Boolean(wnOutboxRow) &&
      wnOutboxRow.channel === "internal" && wnOutboxRow.to === wlHistImport.by &&
      wnOutboxRow.status === "queued" &&
      String(wnOutboxRow.body || "").indexOf("DE / import") >= 0 &&
      String(wnOutboxRow.body || "").indexOf("missing side of the gap changed") >= 0 &&
      String(wnOutboxRow.body || "").indexOf("for the day " + wnDay) >= 0 &&
      String(wnOutboxRow.body || "").indexOf("@") === -1 &&
      String(wnOutboxRow.body || "").indexOf("REQ-") === -1 &&
      String(wnOutboxRow.body || "").indexOf(caseId) === -1,
      JSON.stringify(wnOutboxRow).slice(0, 240));
    const wnAgain = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnDay }) });
    const wnAgainBody = dsvBody(wnAgain) || {};
    ok("a second run of the daily digest in the same day adds nothing",
      wnAgain.status === 200 && wnAgainBody.ok === true &&
      wnAgainBody.queued === 0 && wnAgainBody.repeated >= 1 &&
      (wnAgainBody.notifications || []).length === 0 &&
      wnAgainBody.day === wnDay,
      JSON.stringify([wnAgainBody.queued, wnAgainBody.repeated]).slice(0, 120));
    const wnNext = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnNextDay }) });
    const wnNextBody = dsvBody(wnNext) || {};
    const wnNextMade = (wnNextBody.notifications || []).filter(function (one) {
      return one && one.accountId === wlHistImport.by;
    })[0] || null;
    ok("the daily digest of the next day is a new row with a new day key",
      wnNext.status === 200 && wnNextBody.ok === true && wnNextBody.queued >= 1 &&
      Boolean(wnNextMade) && wnNextMade.key !== (wnMade && wnMade.key) &&
      wnNextMade.outboxId !== (wnMade && wnMade.outboxId) &&
      wnNextMade.key === "WATCHDAY:" + wnNextDay + ":" + wlHistImport.by &&
      wnNextBody.day === wnNextDay,
      wnNext.text.slice(0, 160));
    const wnQueuedGet = await askC("/api/watch-daily?day=" + wnDay,
      { headers: { cookie: cookie } });
    const wnQueuedBody = dsvBody(wnQueuedGet) || {};
    const wnQueuedList = Array.isArray(wnQueuedBody.queuedDigests)
      ? wnQueuedBody.queuedDigests : [];
    const wnQueuedFirst = wnQueuedList.filter(function (one) {
      return one && one.day === wnDay && one.accountId === wlHistImport.by;
    })[0] || null;
    const wnQueuedNext = wnQueuedList.filter(function (one) {
      return one && one.day === wnNextDay && one.accountId === wlHistImport.by;
    })[0] || null;
    const wnQueuedMarket = wnQueuedFirst
      ? (wnQueuedFirst.markets || []).filter(function (one) {
        return one && one.country === "DE" && one.path === "import";
      })[0] || null
      : null;
    ok("the GET of the daily digest returns the queued WATCHDAY rows from the outbox — the day, the account, that day's markets with their reasons and the queued time, with no contact or case id — and marks the day's plan queued",
      wnQueuedGet.status === 200 && wnQueuedBody.ok === true &&
      wnQueuedBody.day === wnDay && wnQueuedList.length >= 2 &&
      Boolean(wnQueuedFirst) &&
      wnQueuedFirst.key === "WATCHDAY:" + wnDay + ":" + wlHistImport.by &&
      wnQueuedFirst.day === wnDay &&
      wnQueuedFirst.accountId === wlHistImport.by &&
      Number(wnQueuedFirst.queuedAt) > 0 &&
      wnQueuedFirst.at === wnQueuedFirst.queuedAt &&
      Boolean(wnQueuedMarket) && Array.isArray(wnQueuedMarket.reasons) &&
      wnQueuedMarket.reasons.some(function (one) {
        return one.indexOf("missing side of the gap changed") >= 0;
      }) &&
      Boolean(wnQueuedNext) &&
      wnQueuedNext.key === "WATCHDAY:" + wnNextDay + ":" + wlHistImport.by &&
      (wnQueuedBody.rows || []).some(function (one) {
        return one && one.accountId === wlHistImport.by && one.queued === true;
      }) &&
      wnQueuedGet.text.indexOf("@") === -1 &&
      wnQueuedGet.text.indexOf("REQ-") === -1 &&
      wnQueuedGet.text.indexOf(caseId) === -1,
      JSON.stringify([wnQueuedList.length, wnQueuedFirst,
        wnQueuedMarket]).slice(0, 240));

    const wnBadFormat = await askC("/api/watch-daily?format=xml&day=" + wnDay,
      { headers: { cookie: cookie } });
    const wnCsvGet = await askC("/api/watch-daily?format=csv&day=" + wnDay,
      { headers: { cookie: cookie } });
    const wnCsvLines = wnCsvGet.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wnCsvBadDay = await askC("/api/watch-daily?format=csv&day=2026-02-30",
      { headers: { cookie: cookie } });
    ok("the daily digest CSV is a file with the header day,account,country,path,reasons,queuedAt and one line per queued market with no contact or case id, and an unknown format is 400",
      wnBadFormat.status === 400 && wnCsvBadDay.status === 400 &&
      wnCsvGet.status === 200 &&
      String(wnCsvGet.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wnCsvGet.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(wnCsvGet.headers.get("content-disposition") || "").indexOf("irx-watch-daily.csv") >= 0 &&
      String(wnCsvGet.headers.get("x-irx-rows") || "") === String(wnCsvLines.length - 1) &&
      wnCsvGet.text.indexOf("day,account,country,path,reasons,queuedAt") === 0 &&
      wnCsvGet.text.indexOf(wnDay + "," + wlHistImport.by + ",DE,import,") >= 0 &&
      wnCsvGet.text.indexOf("missing side of the gap changed") >= 0 &&
      wnCsvGet.text.indexOf(wnNextDay + "," + wlHistImport.by + ",DE,import,") >= 0 &&
      wnCsvGet.text.indexOf("@") === -1 &&
      wnCsvGet.text.indexOf("REQ-") === -1 &&
      wnCsvGet.text.indexOf(caseId) === -1,
      wnCsvGet.text.slice(0, 240));

    const wnFilterAccount = String(wlHistImport.by || "");
    const wnAccGet = await askC("/api/watch-daily?day=" + wnDay + "&account=" +
      encodeURIComponent("  " + wnFilterAccount + "  "),
      { headers: { cookie: cookie } });
    const wnAccBody = dsvBody(wnAccGet) || {};
    const wnAccEmpty = await askC("/api/watch-daily?day=" + wnDay +
      "&account=USR-NOBODY", { headers: { cookie: cookie } });
    const wnAccEmptyBody = dsvBody(wnAccEmpty) || {};
    const wnAccCsv = await askC("/api/watch-daily?format=csv&day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount),
      { headers: { cookie: cookie } });
    const wnAccCsvLines = wnAccCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wnAccCsvEmpty = await askC("/api/watch-daily?format=csv&day=" + wnDay +
      "&account=USR-NOBODY", { headers: { cookie: cookie } });
    const wnAccCsvEmptyLines = wnAccCsvEmpty.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    ok("the daily digest GET filters the plan rows and queued digests by account, trims the account, answers an unknown account with an empty 200 and applies the same filter to the CSV",
      wnFilterAccount.length > 0 &&
      wnAccGet.status === 200 && wnAccBody.ok === true &&
      wnAccBody.account === wnFilterAccount && wnAccBody.day === wnDay &&
      Array.isArray(wnAccBody.rows) && wnAccBody.rows.length >= 1 &&
      wnAccBody.rows.every(function (one) {
        return one && one.accountId === wnFilterAccount;
      }) &&
      Array.isArray(wnAccBody.queuedDigests) && wnAccBody.queuedDigests.length >= 1 &&
      wnAccBody.queuedDigests.every(function (one) {
        return one && one.accountId === wnFilterAccount;
      }) &&
      wnAccBody.counts && wnAccBody.counts.accounts === wnAccBody.rows.length &&
      wnAccGet.text.indexOf("@") === -1 && wnAccGet.text.indexOf("REQ-") === -1 &&
      wnAccGet.text.indexOf(caseId) === -1 &&
      wnAccEmpty.status === 200 && wnAccEmptyBody.ok === true &&
      wnAccEmptyBody.account === "USR-NOBODY" &&
      Array.isArray(wnAccEmptyBody.rows) && wnAccEmptyBody.rows.length === 0 &&
      Array.isArray(wnAccEmptyBody.queuedDigests) &&
      wnAccEmptyBody.queuedDigests.length === 0 &&
      wnAccEmptyBody.accounts === 0 && wnAccEmptyBody.markets === 0 &&
      wnAccEmptyBody.counts && wnAccEmptyBody.counts.accounts === 0 &&
      wnAccEmptyBody.counts.markets === 0 && wnAccEmptyBody.counts.queued === 0 &&
      wnAccEmptyBody.counts.fresh === 0 &&
      wnAccCsv.status === 200 &&
      String(wnAccCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wnAccCsv.headers.get("content-disposition") || "").indexOf("irx-watch-daily.csv") >= 0 &&
      String(wnAccCsv.headers.get("x-irx-rows") || "") === String(wnAccCsvLines.length - 1) &&
      wnAccCsvLines.length >= 2 &&
      wnAccCsv.text.indexOf("day,account,country,path,reasons,queuedAt") === 0 &&
      wnAccCsvLines.slice(1).every(function (line) {
        return line.indexOf("," + wnFilterAccount + ",") > 0;
      }) &&
      wnAccCsv.text.indexOf("@") === -1 && wnAccCsv.text.indexOf("REQ-") === -1 &&
      wnAccCsv.text.indexOf(caseId) === -1 &&
      wnAccCsvEmpty.status === 200 &&
      String(wnAccCsvEmpty.headers.get("x-irx-rows") || "") === "0" &&
      wnAccCsvEmptyLines.length === 1 &&
      wnAccCsvEmpty.text.indexOf("day,account,country,path,reasons,queuedAt") === 0,
      JSON.stringify([wnAccBody.account, wnAccBody.rows && wnAccBody.rows.length,
        wnAccBody.queuedDigests && wnAccBody.queuedDigests.length,
        wnAccEmptyBody.counts, wnAccCsv.headers.get("x-irx-rows")]).slice(0, 240));

    const wnRangeBadFrom = await askC("/api/watch-daily?day=" + wnDay +
      "&from=2026-02-30", { headers: { cookie: cookie } });
    const wnRangeBadFromBody = dsvBody(wnRangeBadFrom) || {};
    const wnRangeBadTo = await askC("/api/watch-daily?day=" + wnDay +
      "&to=2026-13-01", { headers: { cookie: cookie } });
    const wnRangeBadToBody = dsvBody(wnRangeBadTo) || {};
    const wnRangeBadOrder = await askC("/api/watch-daily?day=" + wnDay +
      "&from=" + wnNextDay + "&to=" + wnDay, { headers: { cookie: cookie } });
    const wnRangeBadOrderBody = dsvBody(wnRangeBadOrder) || {};
    const wnRangeBoth = await askC("/api/watch-daily?day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount) +
      "&from=" + wnDay + "&to=" + wnNextDay, { headers: { cookie: cookie } });
    const wnRangeBothBody = dsvBody(wnRangeBoth) || {};
    const wnRangeNext = await askC("/api/watch-daily?day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount) +
      "&from=" + wnNextDay + "&to=" + wnNextDay, { headers: { cookie: cookie } });
    const wnRangeNextBody = dsvBody(wnRangeNext) || {};
    const wnRangeToday = await askC("/api/watch-daily?day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount) +
      "&from=" + wnDay + "&to=" + wnDay, { headers: { cookie: cookie } });
    const wnRangeTodayBody = dsvBody(wnRangeToday) || {};
    const wnRangeNone = await askC("/api/watch-daily?day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount) +
      "&from=2020-01-01&to=2020-01-02", { headers: { cookie: cookie } });
    const wnRangeNoneBody = dsvBody(wnRangeNone) || {};
    ok("the daily digest GET filters the queued digests by a range of real days, works with day and account, keeps the plan rows and refuses an invalid day or a reversed range with 400",
      wnRangeBadFrom.status === 400 && wnRangeBadFromBody.ok === false &&
      String(wnRangeBadFromBody.error || "").indexOf("from is a real day") >= 0 &&
      wnRangeBadTo.status === 400 &&
      String(wnRangeBadToBody.error || "").indexOf("to is a real day") >= 0 &&
      wnRangeBadOrder.status === 400 &&
      String(wnRangeBadOrderBody.error || "").indexOf("starts before it ends") >= 0 &&
      wnRangeBoth.status === 200 && wnRangeBothBody.ok === true &&
      wnRangeBothBody.from === wnDay && wnRangeBothBody.to === wnNextDay &&
      wnRangeBothBody.day === wnDay &&
      Array.isArray(wnRangeBothBody.rows) && wnRangeBothBody.rows.length >= 1 &&
      wnRangeBothBody.rows.every(function (one) {
        return one && one.accountId === wnFilterAccount;
      }) &&
      Array.isArray(wnRangeBothBody.queuedDigests) &&
      wnRangeBothBody.queuedDigests.length >= 2 &&
      wnRangeBothBody.queuedDigests.every(function (one) {
        return one && one.accountId === wnFilterAccount &&
          one.day >= wnDay && one.day <= wnNextDay;
      }) &&
      wnRangeBothBody.queuedDigests.some(function (one) {
        return one && one.day === wnDay;
      }) &&
      wnRangeBothBody.queuedDigests.some(function (one) {
        return one && one.day === wnNextDay;
      }) &&
      wnRangeNext.status === 200 && wnRangeNextBody.ok === true &&
      wnRangeNextBody.from === wnNextDay && wnRangeNextBody.to === wnNextDay &&
      Array.isArray(wnRangeNextBody.queuedDigests) &&
      wnRangeNextBody.queuedDigests.length >= 1 &&
      wnRangeNextBody.queuedDigests.every(function (one) {
        return one && one.day === wnNextDay;
      }) &&
      wnRangeToday.status === 200 && wnRangeTodayBody.ok === true &&
      Array.isArray(wnRangeTodayBody.queuedDigests) &&
      wnRangeTodayBody.queuedDigests.length >= 1 &&
      wnRangeTodayBody.queuedDigests.every(function (one) {
        return one && one.day === wnDay;
      }) &&
      wnRangeNone.status === 200 && wnRangeNoneBody.ok === true &&
      wnRangeNoneBody.from === "2020-01-01" && wnRangeNoneBody.to === "2020-01-02" &&
      Array.isArray(wnRangeNoneBody.queuedDigests) &&
      wnRangeNoneBody.queuedDigests.length === 0 &&
      Array.isArray(wnRangeNoneBody.rows) && wnRangeNoneBody.rows.length >= 1 &&
      wnRangeBoth.text.indexOf("@") === -1 && wnRangeBoth.text.indexOf("REQ-") === -1 &&
      wnRangeBoth.text.indexOf(caseId) === -1,
      JSON.stringify([wnRangeBadFrom.status, wnRangeBadTo.status,
        wnRangeBadOrder.status,
        wnRangeBothBody.queuedDigests && wnRangeBothBody.queuedDigests.length,
        wnRangeNextBody.queuedDigests && wnRangeNextBody.queuedDigests.length,
        wnRangeNoneBody.queuedDigests]).slice(0, 240));

    const wnRangeCsv = await askC("/api/watch-daily?format=csv&day=" + wnDay +
      "&account=" + encodeURIComponent(wnFilterAccount) +
      "&from=" + wnNextDay + "&to=" + wnNextDay, { headers: { cookie: cookie } });
    const wnRangeCsvLines = wnRangeCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wnRangeCsvBad = await askC("/api/watch-daily?format=csv&day=" + wnDay +
      "&from=" + wnNextDay + "&to=" + wnDay, { headers: { cookie: cookie } });
    ok("the daily digest CSV applies the range of days to the queued rows with the header and the filtered row count, and a reversed range with format=csv is 400",
      wnRangeCsv.status === 200 &&
      String(wnRangeCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wnRangeCsv.headers.get("content-disposition") || "").indexOf("irx-watch-daily.csv") >= 0 &&
      wnRangeCsvLines.length >= 2 &&
      String(wnRangeCsv.headers.get("x-irx-rows") || "") === String(wnRangeCsvLines.length - 1) &&
      wnRangeCsv.text.indexOf("day,account,country,path,reasons,queuedAt") === 0 &&
      wnRangeCsvLines.slice(1).every(function (line) {
        return line.indexOf(wnNextDay + ",") === 0 &&
          line.indexOf("," + wnFilterAccount + ",") > 0;
      }) &&
      wnRangeCsv.text.indexOf(wnDay + ",") === -1 &&
      wnRangeCsv.text.indexOf("@") === -1 && wnRangeCsv.text.indexOf("REQ-") === -1 &&
      wnRangeCsv.text.indexOf(caseId) === -1 &&
      wnRangeCsvBad.status === 400 &&
      String(wnRangeCsvBad.headers.get("content-type") || "").indexOf("application/json") >= 0,
      JSON.stringify([wnRangeCsv.status, wnRangeCsv.headers.get("x-irx-rows"),
        wnRangeCsvLines.length, wnRangeCsvBad.status]).slice(0, 240));

    /* ---- the near-cap alert of the watch list over HTTP: when an import
       brings an account's watched markets to forty (eighty percent of the cap
       of fifty), one internal alert and one outbox row on the internal channel
       are queued for that account with used 40 and left 10 and the day's key;
       below forty nothing is queued, a second change on the same day queues no
       new row, and the check leaves the list as it found it ---- */
    const capNearHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.87" });
    const capNearPaths = ["domestic", "export", "import", "service"];
    const capNearMarket = function (i) {
      return { country: String.fromCharCode(66 + Math.floor(i / 4)) +
        String.fromCharCode(65 + (i % 4)), path: capNearPaths[i % 4] };
    };
    const capNearStart = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capNearStartBody = dsvBody(capNearStart) || {};
    let capNearSeedOk = true;
    for (let capNearI = 0; capNearI < 38; capNearI += 1) {
      const capNearAdd = await askC("/api/watchlist", { method: "POST",
        headers: capNearHeaders,
        body: JSON.stringify(Object.assign({ action: "add" }, capNearMarket(capNearI))) });
      const capNearBody = dsvBody(capNearAdd) || {};
      if (capNearAdd.status !== 200 || capNearBody.ok !== true || capNearBody.capAlert) {
        capNearSeedOk = false;
      }
    }
    const capNearAt39 = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capNearAt39Body = dsvBody(capNearAt39) || {};
    const capNearState39 = await askC("/api/state", { headers: { cookie: cookie } });
    const capNearState39Body = dsvBody(capNearState39) || {};
    const capNearBeforeAlerts = ((capNearState39Body.data &&
      capNearState39Body.data.alerts) || []).filter(function (one) {
      return one && String(one.ref || "").indexOf("watchcap:") === 0;
    });
    const capNearOutbox39 = await askC("/api/outbox", { headers: { cookie: cookie } });
    const capNearOutbox39Body = dsvBody(capNearOutbox39) || {};
    const capNearBeforeRows = (capNearOutbox39Body.rows || []).filter(function (one) {
      return one && String(one.body || "").indexOf("near its cap") >= 0;
    });
    ok("below forty watched markets no near-cap alert is queued over HTTP: the thirty-eight adds carry no alert and the list holds thirty-nine markets with 39 used and 11 left",
      capNearStart.status === 200 && capNearStartBody.count === 1 &&
      capNearSeedOk && capNearAt39.status === 200 &&
      capNearAt39Body.ok === true && capNearAt39Body.count === 39 &&
      capNearAt39Body.cap && capNearAt39Body.cap.used === 39 &&
      capNearAt39Body.cap.left === 11 &&
      capNearBeforeAlerts.length === 0 && capNearBeforeRows.length === 0,
      JSON.stringify([capNearStartBody.count, capNearAt39Body.count,
        capNearAt39Body.cap, capNearBeforeAlerts.length,
        capNearBeforeRows.length]).slice(0, 240));

    const capNearImport = await askC("/api/watchlist", { method: "POST",
      headers: capNearHeaders,
      body: JSON.stringify({ action: "import", text: "LA,domestic\n" }) });
    const capNearImportBody = dsvBody(capNearImport) || {};
    const capNearDay = new Date().toISOString().slice(0, 10);
    const capNearAccount = String(capNearImportBody.capAlert &&
      capNearImportBody.capAlert.accountId ||
      ((capNearAt39Body.watches || [])[0] || {}).by || "");
    const capNearAlert = capNearImportBody.capAlert || null;
    const capNearKey = "WATCHCAP:" + capNearDay + ":" + capNearAccount;
    const capNearImportOk = capNearImport.status === 200 &&
      capNearImportBody.ok === true && capNearImportBody.added === 1 &&
      Boolean(capNearAlert) && capNearAlert.key === capNearKey &&
      capNearAlert.day === capNearDay &&
      capNearAlert.accountId === capNearAccount &&
      capNearAlert.used === 40 && capNearAlert.left === 10 &&
      String(capNearAlert.alertId || "").indexOf("AL-") === 0 &&
      String(capNearAlert.outboxId || "").indexOf("OUT-") === 0;
    const capNearState = await askC("/api/state", { headers: { cookie: cookie } });
    const capNearStateBody = dsvBody(capNearState) || {};
    const capNearAlertRow = ((capNearStateBody.data && capNearStateBody.data.alerts) ||
      []).filter(function (one) {
      return one && one.id === (capNearAlert && capNearAlert.alertId);
    })[0] || null;
    const capNearOutbox = await askC("/api/outbox", { headers: { cookie: cookie } });
    const capNearOutboxBody = dsvBody(capNearOutbox) || {};
    const capNearOutboxRow = (capNearOutboxBody.rows || []).filter(function (one) {
      return one && one.id === (capNearAlert && capNearAlert.outboxId);
    })[0] || null;
    const capNearText = JSON.stringify([capNearAlertRow, capNearOutboxRow]);
    ok("an import that brings the account to forty queues one internal alert and one internal outbox row for the account with used 40 and left 10, the day's key and no contact or case id in the words",
      capNearImportOk && Boolean(capNearAlertRow) &&
      capNearAlertRow.channel === "internal" &&
      capNearAlertRow.ownerId === capNearAccount &&
      capNearAlertRow.level === "info" && capNearAlertRow.done === false &&
      capNearAlertRow.ref === "watchcap:" + capNearDay + ":" + capNearAccount &&
      String(capNearAlertRow.en || "").indexOf("40 of 50") >= 0 &&
      String(capNearAlertRow.en || "").indexOf("10 places are left") >= 0 &&
      String(capNearAlertRow.fa || "").indexOf("40") >= 0 &&
      String(capNearAlertRow.fa || "").indexOf("10") >= 0 &&
      Boolean(capNearOutboxRow) && capNearOutboxRow.channel === "internal" &&
      capNearOutboxRow.to === capNearAccount &&
      capNearOutboxRow.status === "queued" &&
      String(capNearOutboxRow.body || "").indexOf("40 of 50") >= 0 &&
      String(capNearOutboxRow.body || "").indexOf("10 places are left") >= 0 &&
      capNearText.indexOf("@") === -1 && capNearText.indexOf("REQ-") === -1 &&
      capNearText.indexOf("http") === -1,
      JSON.stringify([capNearAlert, capNearAlertRow && capNearAlertRow.ref,
        capNearOutboxRow]).slice(0, 240));

    const capNearAdd41 = await askC("/api/watchlist", { method: "POST",
      headers: capNearHeaders,
      body: JSON.stringify({ action: "add", country: "LB", path: "domestic" }) });
    const capNearAdd41Body = dsvBody(capNearAdd41) || {};
    const capNearList41 = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capNearList41Body = dsvBody(capNearList41) || {};
    const capNearHome = ((capNearList41Body.watches || []).filter(function (one) {
      return one && one.country === "BA" && one.path === "domestic";
    })[0] || null);
    const capNearReplace = await askC("/api/watchlist", { method: "POST",
      headers: capNearHeaders,
      body: JSON.stringify({ action: "replace",
        id: String((capNearHome && capNearHome.id) || ""),
        country: "LC", path: "service", reason: "the near-cap HTTP check" }) });
    const capNearReplaceBody = dsvBody(capNearReplace) || {};
    const capNearState41 = await askC("/api/state", { headers: { cookie: cookie } });
    const capNearState41Body = dsvBody(capNearState41) || {};
    const capNearAlerts41 = ((capNearState41Body.data &&
      capNearState41Body.data.alerts) || []).filter(function (one) {
      return one &&
        String(one.ref || "") === "watchcap:" + capNearDay + ":" + capNearAccount;
    });
    const capNearOutbox41 = await askC("/api/outbox", { headers: { cookie: cookie } });
    const capNearOutbox41Body = dsvBody(capNearOutbox41) || {};
    const capNearRows41 = (capNearOutbox41Body.rows || []).filter(function (one) {
      return one && one.channel === "internal" && one.to === capNearAccount &&
        String(one.body || "").indexOf("near its cap") >= 0;
    });
    ok("a later add or replacement on the same day queues no second alert or outbox row: the account keeps one of each for the day",
      capNearAdd41.status === 200 && capNearAdd41Body.ok === true &&
      !capNearAdd41Body.capAlert && capNearList41Body.count === 41 &&
      Boolean(capNearHome) && capNearReplace.status === 200 &&
      capNearReplaceBody.ok === true && !capNearReplaceBody.capAlert &&
      capNearAlerts41.length === 1 && capNearRows41.length === 1,
      JSON.stringify([capNearAdd41.status, capNearReplace.status,
        capNearAlerts41.length, capNearRows41.length]).slice(0, 200));

    const capNearFinalList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capNearFinalBody = dsvBody(capNearFinalList) || {};
    const capNearExtra = (capNearFinalBody.watches || []).filter(function (one) {
      return one && !(one.country === "DE" && one.path === "import");
    });
    let capNearRemovedOk = true;
    for (const capNearRow of capNearExtra) {
      const capNearRemove = await askC("/api/watchlist", { method: "POST",
        headers: capNearHeaders,
        body: JSON.stringify({ action: "remove", id: capNearRow.id,
          reason: "the near-cap HTTP check is done" }) });
      if (capNearRemove.status !== 200) capNearRemovedOk = false;
    }
    const capNearAfterList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capNearAfterBody = dsvBody(capNearAfterList) || {};
    ok("after the near-cap HTTP check the added markets are off and the list keeps its first market",
      capNearExtra.length === 40 && capNearRemovedOk &&
      capNearAfterList.status === 200 && capNearAfterBody.ok === true &&
      capNearAfterBody.count === 1 &&
      (capNearAfterBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import";
      }),
      JSON.stringify([capNearExtra.length, capNearRemovedOk,
        capNearAfterBody.count]).slice(0, 200));

    /* ---- the cap of watched markets for each account over HTTP: an account
       keeps at most fifty watched markets; adding one more is 409 with a
       written error and nothing is added, an import obeys the same cap and
       imports nothing over it, and taking a market off frees a place ---- */
    const capPaths = ["domestic", "export", "import", "service"];
    const capHeaders = Object.assign({}, owner, { "x-forwarded-for": "198.51.100.97" });
    const capMade = [];
    for (let capI = 0; capI < 49; capI += 1) {
      const capAdd = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
        body: JSON.stringify({ action: "add",
          country: String.fromCharCode(65 + Math.floor(capI / 4)) +
            String.fromCharCode(65 + (capI % 4)),
          path: capPaths[capI % 4] }) });
      const capAddBody = dsvBody(capAdd) || {};
      if (capAdd.status === 200 && capAddBody.watch && capAddBody.watch.id) {
        capMade.push(String(capAddBody.watch.id));
      }
    }
    const capCsvFull = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    const capOver = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "add", country: "ZZ", path: "service" }) });
    const capOverBody = dsvBody(capOver) || {};
    const capAfterOver = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    ok("an account keeps at most fifty watched markets: adding one more is 409 with a written error and nothing is added",
      capMade.length === 49 &&
      String(capCsvFull.headers.get("x-irx-rows") || "") === "50" &&
      capOver.status === 409 && capOverBody.ok === false &&
      capOverBody.cap === true &&
      String(capOverBody.error || "").indexOf("50") >= 0 &&
      String(capOverBody.error || "").indexOf("take one off") >= 0 &&
      String(capAfterOver.headers.get("x-irx-rows") || "") === "50",
      capOver.text.slice(0, 240));
    const capImportOver = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "import",
        text: "country,path\nZZ,service\nZY,service\n" }) });
    const capImportOverBody = dsvBody(capImportOver) || {};
    const capImportStill = await askC("/api/watchlist?format=csv", { headers: { cookie: cookie } });
    const capImportExist = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "import", text: "AA,domestic\n" }) });
    const capImportExistBody = dsvBody(capImportExist) || {};
    ok("an import obeys the same cap of fifty: over the cap it is 409 and imports nothing, an existing market is only counted",
      capImportOver.status === 409 && capImportOverBody.ok === false &&
      capImportOverBody.cap === true &&
      String(capImportOverBody.error || "").indexOf("50") >= 0 &&
      String(capImportOverBody.error || "").indexOf("import fewer") >= 0 &&
      String(capImportStill.headers.get("x-irx-rows") || "") === "50" &&
      capImportExist.status === 200 && capImportExistBody.ok === true &&
      capImportExistBody.added === 0 && capImportExistBody.existing === 1,
      capImportOver.text.slice(0, 240));
    const capRemove = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "remove", id: capMade[0],
        reason: "the cap check frees a place" }) });
    const capFreed = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "import", text: "country,path\nZZ,service\n" }) });
    const capFreedBody = dsvBody(capFreed) || {};
    const capFreedId = String(((capFreedBody.markets || []).filter(function (one) {
      return one && one.country === "ZZ" && one.path === "service";
    })[0] || {}).id || "");
    const capAgain = await askC("/api/watchlist", { method: "POST", headers: capHeaders,
      body: JSON.stringify({ action: "add", country: "ZY", path: "service" }) });
    const capAgainBody = dsvBody(capAgain) || {};
    ok("taking a market off frees a place on the cap: the next import fits and the one after it is 409 again",
      capRemove.status === 200 && capFreed.status === 200 &&
      capFreedBody.ok === true && capFreedBody.added === 1 &&
      capFreedId.indexOf("WCH-") === 0 &&
      capAgain.status === 409 && capAgainBody.ok === false &&
      capAgainBody.cap === true,
      JSON.stringify([capRemove.status, capFreed.status, capAgain.status]).slice(0, 160));
    for (const capOne of capMade.slice(1).concat([capFreedId])) {
      await askC("/api/watchlist", { method: "POST", headers: capHeaders,
        body: JSON.stringify({ action: "remove", id: capOne,
          reason: "the cap check is done" }) });
    }
    const capAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const capAfterBody = dsvBody(capAfter) || {};
    ok("after the cap check the watch list keeps its first market",
      capAfter.status === 200 && capAfterBody.count === 1 &&
      (capAfterBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import";
      }),
      capAfter.text.slice(0, 200));

    /* ---- the sort of the watch list over HTTP: the server orders the list by
       the country and the trade path by default and by country, path, newest
       or oldest when asked, a sort outside the four is 400 naming them, the
       order comes after the country and gaps filters on the rows they return,
       and the answer carries no identity ---- */
    const sortHeaders = Object.assign({}, owner, { "x-forwarded-for": "198.51.100.96" });
    const sortWait = function () {
      return new Promise(function (resolve) { setTimeout(resolve, 10); });
    };
    const sortMade = [];
    const sortSeed = [["DE", "service"], ["FR", "import"], ["AE", "export"]];
    for (const sortOne of sortSeed) {
      const sortAdd = await askC("/api/watchlist", { method: "POST", headers: sortHeaders,
        body: JSON.stringify({ action: "add", country: sortOne[0], path: sortOne[1] }) });
      const sortAddBody = dsvBody(sortAdd) || {};
      if (sortAdd.status === 200 && sortAddBody.watch && sortAddBody.watch.id) {
        sortMade.push(String(sortAddBody.watch.id));
      }
      await sortWait();
    }
    const sortPairs = function (one) {
      const body = dsvBody(one) || {};
      return (body.watches || []).map(function (row) {
        return row && row.country && row.path ? row.country + "/" + row.path : "";
      }).join(",");
    };
    const sortBad = await askC("/api/watchlist?sort=cheap", { headers: { cookie: cookie } });
    const sortBadBody = dsvBody(sortBad) || {};
    const sortBadPair = await askC("/api/watchlist?country=DE&sort=cheap",
      { headers: { cookie: cookie } });
    ok("a sort other than country, path, new or old is 400 naming the four",
      sortBad.status === 400 && sortBadBody.ok === false &&
      ["country", "path", "new", "old"].every(function (one) {
        return String(sortBadBody.error || "").indexOf(one) >= 0;
      }) &&
      sortBadPair.status === 400,
      sortBad.text.slice(0, 200));
    const sortDefault = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const sortDefaultBody = dsvBody(sortDefault) || {};
    const sortCountry = await askC("/api/watchlist?sort=country", { headers: { cookie: cookie } });
    const sortCountryBody = dsvBody(sortCountry) || {};
    ok("the watch list is by the country and the trade path by default and with sort=country",
      sortMade.length === 3 &&
      sortDefault.status === 200 && sortDefaultBody.ok === true &&
      sortDefaultBody.count === 4 && sortDefaultBody.sort === "" &&
      sortPairs(sortDefault) === "AE/export,DE/import,DE/service,FR/import" &&
      sortCountry.status === 200 && sortCountryBody.ok === true &&
      sortCountryBody.sort === "country" &&
      sortPairs(sortCountry) === "AE/export,DE/import,DE/service,FR/import",
      JSON.stringify([sortPairs(sortDefault), sortCountryBody.sort]).slice(0, 200));
    const sortPath = await askC("/api/watchlist?sort=path", { headers: { cookie: cookie } });
    const sortPathBody = dsvBody(sortPath) || {};
    const sortNew = await askC("/api/watchlist?sort=new", { headers: { cookie: cookie } });
    const sortNewBody = dsvBody(sortNew) || {};
    const sortOld = await askC("/api/watchlist?sort=old", { headers: { cookie: cookie } });
    const sortOldBody = dsvBody(sortOld) || {};
    ok("sort=path, sort=new and sort=old put the watch list in their own order with no identity in the answer",
      sortPath.status === 200 && sortPathBody.ok === true && sortPathBody.sort === "path" &&
      sortPairs(sortPath) === "AE/export,DE/import,FR/import,DE/service" &&
      sortNew.status === 200 && sortNewBody.ok === true && sortNewBody.sort === "new" &&
      sortPairs(sortNew) === "AE/export,FR/import,DE/service,DE/import" &&
      sortOld.status === 200 && sortOldBody.ok === true && sortOldBody.sort === "old" &&
      sortPairs(sortOld) === "DE/import,DE/service,FR/import,AE/export" &&
      sortNew.text.indexOf('"partyId"') === -1 && sortNew.text.indexOf('"caseId"') === -1 &&
      sortNew.text.indexOf('"company"') === -1,
      JSON.stringify([sortPairs(sortPath), sortPairs(sortNew), sortPairs(sortOld)]).slice(0, 240));
    const sortCountryNew = await askC("/api/watchlist?country=DE&sort=new",
      { headers: { cookie: cookie } });
    const sortCountryNewBody = dsvBody(sortCountryNew) || {};
    const sortCountryOld = await askC("/api/watchlist?country=DE&sort=old",
      { headers: { cookie: cookie } });
    const sortCountryOldBody = dsvBody(sortCountryOld) || {};
    const sortGaps = await askC("/api/watchlist?gaps=new&country=DE&sort=path",
      { headers: { cookie: cookie } });
    const sortGapsBody = dsvBody(sortGaps) || {};
    ok("the order comes after the country and gaps filters on the rows they return",
      sortCountryNew.status === 200 && sortCountryNewBody.ok === true &&
      sortCountryNewBody.count === 2 && sortCountryNewBody.country === "DE" &&
      sortCountryNewBody.sort === "new" &&
      sortPairs(sortCountryNew) === "DE/service,DE/import" &&
      sortCountryOld.status === 200 && sortCountryOldBody.ok === true &&
      sortCountryOldBody.sort === "old" &&
      sortPairs(sortCountryOld) === "DE/import,DE/service" &&
      sortGaps.status === 200 && sortGapsBody.ok === true &&
      sortGapsBody.count === 1 && sortGapsBody.gaps === "new" &&
      sortGapsBody.country === "DE" && sortGapsBody.sort === "path" &&
      sortPairs(sortGaps) === "DE/import" &&
      (sortGapsBody.watches || []).every(function (one) {
        return one && one.country === "DE" && one.gapNew === true;
      }),
      JSON.stringify([sortPairs(sortCountryNew), sortPairs(sortGaps)]).slice(0, 200));
    for (const sortOne of sortMade) {
      await askC("/api/watchlist", { method: "POST", headers: sortHeaders,
        body: JSON.stringify({ action: "remove", id: sortOne,
          reason: "the sort check is done" }) });
    }
    const sortAfter = await askC("/api/watchlist?sort=old", { headers: { cookie: cookie } });
    const sortAfterBody = dsvBody(sortAfter) || {};
    ok("after the sort check the watch list keeps its first market",
      sortAfter.status === 200 && sortAfterBody.ok === true &&
      sortAfterBody.count === 1 && sortAfterBody.sort === "old" &&
      sortAfterBody.watches && sortAfterBody.watches[0] &&
      sortAfterBody.watches[0].country === "DE" &&
      sortAfterBody.watches[0].path === "import",
      sortAfter.text.slice(0, 200));

    /* ---- the cap of the signed-in account in the watch list answer over
       HTTP: the list gives the limit of fifty, the count of that account's
       markets (by) and the places left, counted by the same rule and the
       same constant as the 409 of an add over the cap, after an add, an
       import and a removal, and a filtered list keeps the whole count ---- */
    const capStateOf = function (one) {
      const body = dsvBody(one) || {};
      const cap = body.cap || {};
      return { status: one.status, ok: body.ok === true,
        limit: Number(cap.limit), used: Number(cap.used), left: Number(cap.left),
        keys: Object.keys(cap).sort().join(","), count: Number(body.count || 0) };
    };
    const capStateOwner = capStateOf(await askC("/api/watchlist",
      { headers: { cookie: cookie } }));
    const capStateSales = capStateOf(await askC("/api/watchlist",
      { headers: { cookie: salesCookie } }));
    ok("the watch list answer gives the signed-in account its own cap — fifty, used and left — and another account counts its own markets",
      capStateOwner.status === 200 && capStateOwner.ok === true &&
      capStateOwner.limit === 50 && capStateOwner.used === 1 &&
      capStateOwner.left === 49 && capStateOwner.keys === "left,limit,used" &&
      capStateOwner.count === 1 &&
      capStateSales.status === 200 && capStateSales.ok === true &&
      capStateSales.limit === 50 && capStateSales.used === 0 &&
      capStateSales.left === 50 && capStateSales.count === 1,
      JSON.stringify([capStateOwner, capStateSales]).slice(0, 240));
    const capStateHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.95" });
    const capStateAdd = await askC("/api/watchlist", { method: "POST",
      headers: capStateHeaders,
      body: JSON.stringify({ action: "add", country: "FR", path: "import" }) });
    const capStateAddBody = dsvBody(capStateAdd) || {};
    const capStateAddId = String((capStateAddBody.watch && capStateAddBody.watch.id) || "");
    const capStateAfterAdd = capStateOf(await askC("/api/watchlist",
      { headers: { cookie: cookie } }));
    const capStateImport = await askC("/api/watchlist", { method: "POST",
      headers: capStateHeaders,
      body: JSON.stringify({ action: "import", text: "country,path\nAE,export\n" }) });
    const capStateImportBody = dsvBody(capStateImport) || {};
    const capStateImportId = String((capStateImportBody.ids || [])[0] || "");
    const capStateAfterImport = capStateOf(await askC("/api/watchlist",
      { headers: { cookie: cookie } }));
    const capStateFiltered = capStateOf(await askC("/api/watchlist?country=DE&sort=path",
      { headers: { cookie: cookie } }));
    ok("an add and an import raise the used count of the account and lower the places left, and a filtered list keeps the whole count",
      capStateAdd.status === 200 && capStateAddBody.ok === true &&
      capStateAfterAdd.used === 2 && capStateAfterAdd.left === 48 &&
      capStateImport.status === 200 && capStateImportBody.ok === true &&
      capStateImportBody.added === 1 &&
      capStateAfterImport.used === 3 && capStateAfterImport.left === 47 &&
      capStateAfterImport.count === 3 &&
      capStateAfterImport.used + capStateAfterImport.left ===
        capStateAfterImport.limit &&
      capStateFiltered.status === 200 && capStateFiltered.ok === true &&
      capStateFiltered.count === 1 && capStateFiltered.used === 3 &&
      capStateFiltered.left === 47,
      JSON.stringify([capStateAfterAdd, capStateAfterImport,
        capStateFiltered]).slice(0, 240));
    const capStateDown = await askC("/api/watchlist", { method: "POST",
      headers: capStateHeaders,
      body: JSON.stringify({ action: "remove", id: capStateAddId,
        reason: "the cap check is done" }) });
    const capStateDownTwo = await askC("/api/watchlist", { method: "POST",
      headers: capStateHeaders,
      body: JSON.stringify({ action: "remove", id: capStateImportId,
        reason: "the cap check is done" }) });
    const capStateAfterRemove = capStateOf(await askC("/api/watchlist?sort=old",
      { headers: { cookie: cookie } }));
    ok("taking the markets off lowers the used count and frees the places, back to the one market at the start",
      capStateDown.status === 200 && capStateDownTwo.status === 200 &&
      capStateAfterRemove.status === 200 && capStateAfterRemove.ok === true &&
      capStateAfterRemove.count === 1 && capStateAfterRemove.used === 1 &&
      capStateAfterRemove.left === 49 && capStateAfterRemove.limit === 50,
      JSON.stringify(capStateAfterRemove).slice(0, 200));

    /* ---- the search of the watch list over HTTP: q is the trimmed text of
       at most sixty characters (a longer one is 400), matched without case in
       the note of a market and in its country and path; it works with the
       country, gaps and sort parameters, the CSV of the view carries only the
       matching rows and the answer carries no identity ---- */
    const qTestHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.94" });
    const qTestAdd = async function (country, path) {
      const made = await askC("/api/watchlist", { method: "POST", headers: qTestHeaders,
        body: JSON.stringify({ action: "add", country: country, path: path }) });
      const body = dsvBody(made) || {};
      return { status: made.status, id: String((body.watch && body.watch.id) || ""),
        by: String((body.watch && body.watch.by) || "") };
    };
    const qTestNote = async function (id, note) {
      const done = await askC("/api/watchlist", { method: "POST", headers: qTestHeaders,
        body: JSON.stringify({ action: "note", id: id, note: note }) });
      const body = dsvBody(done) || {};
      return { status: done.status, ok: body.ok === true };
    };
    const qTestA = await qTestAdd("FR", "import");
    const qTestB = await qTestAdd("AE", "export");
    const qTestNoteA = await qTestNote(qTestA.id, "distributor in Paris");
    const qTestNoteB = await qTestNote(qTestB.id, "pistachio buyer");
    const qTestLong = await askC("/api/watchlist?q=" + "x".repeat(61),
      { headers: { cookie: cookie } });
    const qTestLongBody = dsvBody(qTestLong) || {};
    const qTestSixty = await askC("/api/watchlist?q=" + "x".repeat(60),
      { headers: { cookie: cookie } });
    const qTestSixtyBody = dsvBody(qTestSixty) || {};
    const qTestBlank = await askC("/api/watchlist?q=%20%20",
      { headers: { cookie: cookie } });
    const qTestBlankBody = dsvBody(qTestBlank) || {};
    ok("a search longer than sixty characters is 400 naming sixty over HTTP, sixty characters pass and a blank search returns every market",
      qTestA.status === 200 && qTestA.id.indexOf("WCH-") === 0 &&
      qTestB.status === 200 && qTestB.id.indexOf("WCH-") === 0 &&
      qTestNoteA.status === 200 && qTestNoteA.ok === true &&
      qTestNoteB.status === 200 && qTestNoteB.ok === true &&
      qTestLong.status === 400 && qTestLongBody.ok === false &&
      String(qTestLongBody.error || "").indexOf("60") >= 0 &&
      qTestSixty.status === 200 && qTestSixtyBody.ok === true &&
      qTestSixtyBody.q === "x".repeat(60) && qTestSixtyBody.count === 0 &&
      qTestBlank.status === 200 && qTestBlankBody.ok === true &&
      qTestBlankBody.q === "" && qTestBlankBody.count === 3,
      qTestLong.text.slice(0, 200));
    const qTestNoteList = await askC("/api/watchlist?q=DISTRIBUTOR",
      { headers: { cookie: cookie } });
    const qTestNoteBody = dsvBody(qTestNoteList) || {};
    const qTestDe = await askC("/api/watchlist?q=de", { headers: { cookie: cookie } });
    const qTestDeBody = dsvBody(qTestDe) || {};
    const qTestExport = await askC("/api/watchlist?q=export",
      { headers: { cookie: cookie } });
    const qTestExportBody = dsvBody(qTestExport) || {};
    const qTestNone = await askC("/api/watchlist?q=zzz-no-match",
      { headers: { cookie: cookie } });
    const qTestNoneBody = dsvBody(qTestNone) || {};
    const qTestNoteRow = (qTestNoteBody.watches || [])[0] || {};
    const qTestDeRow = (qTestDeBody.watches || [])[0] || {};
    const qTestExportRow = (qTestExportBody.watches || [])[0] || {};
    ok("the search matches the note, the country and the path without case over HTTP and a text that matches nothing returns an empty list",
      qTestNoteList.status === 200 && qTestNoteBody.ok === true &&
      qTestNoteBody.q === "distributor" && qTestNoteBody.count === 1 &&
      qTestNoteRow.country === "FR" && qTestNoteRow.path === "import" &&
      qTestNoteRow.note === "distributor in Paris" &&
      qTestDe.status === 200 && qTestDeBody.ok === true &&
      qTestDeBody.q === "de" && qTestDeBody.count === 1 &&
      qTestDeRow.country === "DE" && qTestDeRow.path === "import" &&
      qTestExport.status === 200 && qTestExportBody.ok === true &&
      qTestExportBody.q === "export" && qTestExportBody.count === 1 &&
      qTestExportRow.country === "AE" && qTestExportRow.path === "export" &&
      qTestNone.status === 200 && qTestNoneBody.ok === true &&
      qTestNoneBody.count === 0 && (qTestNoneBody.watches || []).length === 0 &&
      qTestNoteList.text.indexOf('"partyId"') === -1 &&
      qTestNoteList.text.indexOf('"caseId"') === -1 &&
      qTestNoteList.text.indexOf('"company"') === -1,
      JSON.stringify([qTestNoteBody.count, qTestDeBody.count,
        qTestExportBody.count]).slice(0, 200));
    const qTestCombined = await askC("/api/watchlist?q=import&country=FR&sort=new",
      { headers: { cookie: cookie } });
    const qTestCombinedBody = dsvBody(qTestCombined) || {};
    const qTestOld = await askC("/api/watchlist?q=import&sort=old",
      { headers: { cookie: cookie } });
    const qTestOldBody = dsvBody(qTestOld) || {};
    const qTestCsv = await askC("/api/watchlist?format=csv&q=export",
      { headers: { cookie: cookie } });
    const qTestCsvPair = await askC("/api/watchlist?format=csv&q=import&country=FR",
      { headers: { cookie: cookie } });
    ok("the search works with the country and sort parameters and the CSV of the view carries only the matching rows with the note",
      qTestCombined.status === 200 && qTestCombinedBody.ok === true &&
      qTestCombinedBody.q === "import" && qTestCombinedBody.country === "FR" &&
      qTestCombinedBody.sort === "new" && qTestCombinedBody.count === 1 &&
      (qTestCombinedBody.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "FR/import" &&
      qTestOld.status === 200 && qTestOldBody.ok === true &&
      qTestOldBody.q === "import" && qTestOldBody.count === 2 &&
      (qTestOldBody.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "DE/import,FR/import" &&
      qTestOld.text.indexOf("REQ-") === -1 &&
      qTestOld.text.indexOf('"partyId"') === -1 &&
      qTestCsv.status === 200 &&
      String(qTestCsv.headers.get("x-irx-rows") || "") === "1" &&
      qTestCsv.text.indexOf("AE,export,pistachio buyer") >= 0 &&
      qTestCsv.text.indexOf("FR,import") === -1 &&
      qTestCsvPair.status === 200 &&
      String(qTestCsvPair.headers.get("x-irx-rows") || "") === "1" &&
      qTestCsvPair.text.indexOf("FR,import,distributor in Paris") >= 0 &&
      qTestCsvPair.text.indexOf("DE,import") === -1 &&
      qTestCsvPair.text.indexOf("AE,export") === -1,
      JSON.stringify([qTestCombinedBody.count, qTestOldBody.count,
        qTestCsv.text.slice(0, 80)]).slice(0, 240));
    const qTestBy = String(qTestA.by || "");
    const qTestCsvAll = await askC("/api/watchlist?format=csv&country=FR" +
      "&q=import&account=" + encodeURIComponent(qTestBy) + "&sort=new",
      { headers: { cookie: cookie } });
    const qTestCsvOld = await askC("/api/watchlist?format=csv&q=import&sort=old",
      { headers: { cookie: cookie } });
    ok("the watch list CSV answers the same country, search, account and sort filters as the list, with the header, the note and the file name irx-watch-list.csv",
      qTestBy.length > 0 && qTestCsvAll.status === 200 &&
      String(qTestCsvAll.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(qTestCsvAll.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(qTestCsvAll.headers.get("content-disposition") || "").indexOf("irx-watch-list.csv") >= 0 &&
      String(qTestCsvAll.headers.get("x-irx-rows") || "") === "1" &&
      qTestCsvAll.text.indexOf("country,path,note") === 0 &&
      qTestCsvAll.text.indexOf("\nFR,import,distributor in Paris") >= 0 &&
      qTestCsvAll.text.indexOf("AE,export") === -1 &&
      qTestCsvAll.text.indexOf("DE,import") === -1 &&
      qTestCsvOld.status === 200 &&
      String(qTestCsvOld.headers.get("x-irx-rows") || "") === "2" &&
      qTestCsvOld.text.indexOf("\nDE,import") >= 0 &&
      qTestCsvOld.text.indexOf("\nFR,import") > qTestCsvOld.text.indexOf("\nDE,import") &&
      qTestCsvOld.text.indexOf("@") === -1 &&
      qTestCsvOld.text.indexOf("REQ-") === -1,
      JSON.stringify([qTestBy, qTestCsvAll.status,
        qTestCsvAll.headers.get("x-irx-rows"),
        qTestCsvOld.text.slice(0, 120)]).slice(0, 240));
    const qTestPath = await askC("/api/watchlist?path=IMPORT&sort=path",
      { headers: { cookie: cookie } });
    const qTestPathBody = dsvBody(qTestPath) || {};
    const qTestPathExpected = (qTestBlankBody.watches || []).filter(function (one) {
      return one && one.path === "import";
    }).length;
    const qTestPathCsv = await askC("/api/watchlist?format=csv&path=export" +
      "&country=AE&q=export&account=" + encodeURIComponent(qTestBy) + "&sort=path",
      { headers: { cookie: cookie } });
    const qTestPathBad = await askC("/api/watchlist?path=air",
      { headers: { cookie: cookie } });
    const qTestPathBadBody = dsvBody(qTestPathBad) || {};
    ok("the path filter of the watch list keeps only the markets of that trade path, works with the other filters and the CSV, and an unknown path is 400 naming the four",
      qTestPath.status === 200 && qTestPathBody.ok === true &&
      qTestPathBody.path === "import" && qTestPathBody.sort === "path" &&
      qTestPathExpected >= 1 && qTestPathBody.count === qTestPathExpected &&
      (qTestPathBody.watches || []).length === qTestPathExpected &&
      (qTestPathBody.watches || []).every(function (one) {
        return one && one.path === "import";
      }) &&
      qTestPath.text.indexOf('"partyId"') === -1 &&
      qTestPath.text.indexOf('"company"') === -1 &&
      qTestPathCsv.status === 200 &&
      String(qTestPathCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(qTestPathCsv.headers.get("content-disposition") || "")
        .indexOf("irx-watch-list.csv") >= 0 &&
      String(qTestPathCsv.headers.get("x-irx-rows") || "") === "1" &&
      qTestPathCsv.text.indexOf("country,path,note") === 0 &&
      qTestPathCsv.text.indexOf("\nAE,export,pistachio buyer") >= 0 &&
      qTestPathCsv.text.indexOf("FR,import") === -1 &&
      qTestPathCsv.text.indexOf("DE,import") === -1 &&
      qTestPathBad.status === 400 && qTestPathBadBody.ok === false &&
      String(qTestPathBadBody.error || "").indexOf("path filter") >= 0 &&
      String(qTestPathBadBody.error || "").indexOf("domestic") >= 0 &&
      String(qTestPathBadBody.error || "").indexOf("import") >= 0 &&
      String(qTestPathBadBody.error || "").indexOf("service") >= 0,
      JSON.stringify([qTestPathBody.count, qTestPathExpected,
        qTestPathCsv.headers.get("x-irx-rows"),
        qTestPathBad.status]).slice(0, 240));
    const qTestDownA = await askC("/api/watchlist", { method: "POST", headers: qTestHeaders,
      body: JSON.stringify({ action: "remove", id: qTestA.id,
        reason: "the search check is done" }) });
    const qTestDownB = await askC("/api/watchlist", { method: "POST", headers: qTestHeaders,
      body: JSON.stringify({ action: "remove", id: qTestB.id,
        reason: "the search check is done" }) });
    const qTestAfter = await askC("/api/watchlist?q=distributor",
      { headers: { cookie: cookie } });
    const qTestAfterBody = dsvBody(qTestAfter) || {};
    const qTestAll = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const qTestAllBody = dsvBody(qTestAll) || {};
    ok("after the search check the two markets are off and the watch list keeps its first market with no search match",
      qTestDownA.status === 200 && qTestDownB.status === 200 &&
      qTestAfter.status === 200 && qTestAfterBody.ok === true &&
      qTestAfterBody.count === 0 &&
      qTestAll.status === 200 && qTestAllBody.ok === true &&
      qTestAllBody.count === 1 && qTestAllBody.q === "",
      qTestAfter.text.slice(0, 200));

    /* ---- clearing every watched market of one account over HTTP: the owner
       clears all markets whose by is one account with a reason of two letters
       at least, only that account's markets are taken off, each with its own
       watch.remove audit line carrying the same reason, the account's cap is
       freed, an account with no market is 404, a short reason or no account
       id is 400 and only the owner clears ---- */
    const clearStateHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.93" });
    const clearStateList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const clearStateListBody = dsvBody(clearStateList) || {};
    const clearStateRow = (clearStateListBody.watches || [])[0] || {};
    const clearStateAccount = String(clearStateRow.by || "");
    const clearStateFirstId = String(clearStateRow.id || "");
    const clearStateShort = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: clearStateAccount, reason: "x" }) });
    const clearStateNoAccount = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", reason: "no account named" }) });
    const clearStateNobody = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: "USR-NOBODY",
        reason: "no market of this account" }) });
    const clearStateSales = await askC("/api/watchlist", { method: "POST",
      headers: Object.assign({}, salesHeaders, { "x-forwarded-for": "198.51.100.92" }),
      body: JSON.stringify({ action: "clear", accountId: clearStateAccount,
        reason: "a scoped clear" }) });
    const clearStateStill = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const clearStateStillBody = dsvBody(clearStateStill) || {};
    ok("a clear over HTTP refuses a scoped account 403, a short reason and a missing account id 400, and an account with no market 404 while the list stays",
      clearStateAccount.length > 0 &&
      clearStateShort.status === 400 && clearStateNoAccount.status === 400 &&
      clearStateNobody.status === 404 && clearStateSales.status === 403 &&
      clearStateStill.status === 200 && clearStateStillBody.ok === true &&
      clearStateStillBody.count === 1 &&
      clearStateStill.text.indexOf('"partyId"') === -1,
      JSON.stringify([clearStateShort.status, clearStateNoAccount.status,
        clearStateNobody.status, clearStateSales.status]).slice(0, 200));
    const clearStateOne = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: clearStateAccount,
        reason: "the account's markets are done" }) });
    const clearStateOneBody = dsvBody(clearStateOne) || {};
    const clearStateAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const clearStateAfterBody = dsvBody(clearStateAfter) || {};
    const clearStateAgain = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: clearStateAccount,
        reason: "the account's markets are done" }) });
    ok("clearing the account over HTTP takes its market off with one watch.remove audit line carrying the reason, frees the cap and a second clear is 404",
      clearStateAccount === String((clearStateRow.by || "")) &&
      clearStateFirstId.indexOf("WCH-") === 0 &&
      clearStateOne.status === 200 && clearStateOneBody.ok === true &&
      clearStateOneBody.accountId === clearStateAccount &&
      clearStateOneBody.removed === 1 &&
      Array.isArray(clearStateOneBody.ids) &&
      clearStateOneBody.ids.length === 1 &&
      clearStateOneBody.ids[0] === clearStateFirstId &&
      Array.isArray(clearStateOneBody.audit) &&
      clearStateOneBody.audit.length === 1 &&
      clearStateOneBody.audit[0].action === "watch.remove" &&
      clearStateOneBody.audit[0].recordId === clearStateFirstId &&
      clearStateOneBody.audit[0].recordTable === "watches" &&
      clearStateOneBody.audit[0].source === "watchlist" &&
      clearStateOneBody.audit[0].reason === "the account's markets are done" &&
      clearStateAfter.status === 200 && clearStateAfterBody.ok === true &&
      clearStateAfterBody.count === 0 &&
      clearStateAfterBody.cap.used === 0 && clearStateAfterBody.cap.left === 50 &&
      clearStateAgain.status === 404,
      JSON.stringify([clearStateOne.status, clearStateOneBody.removed,
        clearStateAfterBody.count, clearStateAgain.status]).slice(0, 200));
    const clearStateImport = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "import", text: "country,path\nCA,import\nJP,export\n" }) });
    const clearStateImportBody = dsvBody(clearStateImport) || {};
    const clearStateTwo = await askC("/api/watchlist", { method: "POST",
      headers: clearStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: clearStateAccount,
        reason: "the imported markets are done" }) });
    const clearStateTwoBody = dsvBody(clearStateTwo) || {};
    const clearStateCsv = await askC("/api/watchlist?format=csv",
      { headers: { cookie: cookie } });
    ok("clearing after an import over HTTP takes both imported markets off with a watch.remove audit line for each and leaves the CSV empty",
      clearStateImport.status === 200 && clearStateImportBody.ok === true &&
      clearStateImportBody.added === 2 &&
      clearStateTwo.status === 200 && clearStateTwoBody.ok === true &&
      clearStateTwoBody.removed === 2 &&
      Array.isArray(clearStateTwoBody.audit) &&
      clearStateTwoBody.audit.length === 2 &&
      clearStateTwoBody.audit.every(function (one) {
        return one && one.action === "watch.remove" &&
          one.recordTable === "watches" && one.source === "watchlist" &&
          one.reason === "the imported markets are done" &&
          String(one.note || "").indexOf("the imported markets are done") >= 0 &&
          clearStateTwoBody.ids.indexOf(one.recordId) >= 0;
      }) &&
      clearStateCsv.status === 200 &&
      String(clearStateCsv.headers.get("x-irx-rows") || "") === "0",
      JSON.stringify([clearStateImportBody.added, clearStateTwoBody.removed,
        String(clearStateCsv.headers.get("x-irx-rows") || "")]).slice(0, 200));

    /* ---- replacing one watched market with a fresh one over HTTP: the owner
       gives the current market's id, the fresh country and path and the
       removal's reason; the fresh market keeps every rule of the add first
       and if a rule fails nothing changes; on success the current market
       leaves with a watch.remove audit and reason and the fresh one takes its
       place with its previous reading and a watch.add audit, one ok ---- */
    const repStateHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.91" });
    const repStateAddA = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "add", country: "DE", path: "import" }) });
    const repStateAddABody = dsvBody(repStateAddA) || {};
    const repStateIdA = String((repStateAddABody.watch && repStateAddABody.watch.id) || "");
    const repStateAddB = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "add", country: "FR", path: "export" }) });
    const repStateAddBBody = dsvBody(repStateAddB) || {};
    const repStateIdB = String((repStateAddBBody.watch && repStateAddBBody.watch.id) || "");
    const repStateSales = await askC("/api/watchlist", { method: "POST",
      headers: Object.assign({}, salesHeaders, { "x-forwarded-for": "198.51.100.89" }),
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "DE",
        path: "service", reason: "a scoped replace" }) });
    const repStateShort = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "DE",
        path: "service", reason: "x" }) });
    const repStateNoId = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", country: "DE", path: "service",
        reason: "no market named" }) });
    const repStateUnknown = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: "WCH-NOPE", country: "DE",
        path: "service", reason: "unknown market" }) });
    const repStateCountry = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "Germany",
        path: "service", reason: "bad country" }) });
    const repStatePath = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "DE",
        path: "space", reason: "bad path" }) });
    const repStateDup = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "FR",
        path: "export", reason: "a duplicate market" }) });
    const repStateDupBody = dsvBody(repStateDup) || {};
    const repStateStill = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const repStateStillBody = dsvBody(repStateStill) || {};
    ok("a replace over HTTP refuses a scoped account 403, short reason and missing id 400, an unknown market 404, a bad country or path 400 and a duplicate 409 naming its row while nothing changes",
      repStateAddA.status === 200 && repStateAddB.status === 200 &&
      repStateIdA.indexOf("WCH-") === 0 && repStateIdB.indexOf("WCH-") === 0 &&
      repStateSales.status === 403 && repStateShort.status === 400 &&
      repStateNoId.status === 400 && repStateUnknown.status === 404 &&
      repStateCountry.status === 400 && repStatePath.status === 400 &&
      repStateDup.status === 409 && repStateDupBody.ok === false &&
      repStateDupBody.duplicate === true && repStateDupBody.watch &&
      repStateDupBody.watch.id === repStateIdB &&
      repStateStill.status === 200 && repStateStillBody.ok === true &&
      repStateStillBody.count === 2 &&
      (repStateStillBody.watches || []).some(function (one) {
        return one && one.id === repStateIdA && one.country === "DE" &&
          one.path === "import";
      }) &&
      (repStateStillBody.watches || []).some(function (one) {
        return one && one.id === repStateIdB && one.country === "FR" &&
          one.path === "export";
      }),
      JSON.stringify([repStateSales.status, repStateShort.status,
        repStateNoId.status, repStateUnknown.status, repStateCountry.status,
        repStatePath.status, repStateDup.status]).slice(0, 240));
    const repStateMake = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "replace", id: repStateIdA, country: "DE",
        path: "service", reason: "the market moved over HTTP" }) });
    const repStateMakeBody = dsvBody(repStateMake) || {};
    const repStateNewId = String((repStateMakeBody.watch && repStateMakeBody.watch.id) || "");
    const repStateAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const repStateAfterBody = dsvBody(repStateAfter) || {};
    ok("replacing a market over HTTP removes it with its watch.remove audit and reason and places the fresh market with its previous reading and a watch.add audit, one ok",
      repStateMake.status === 200 && repStateMakeBody.ok === true &&
      repStateMakeBody.removed && repStateMakeBody.removed.id === repStateIdA &&
      repStateMakeBody.removed.country === "DE" &&
      repStateMakeBody.removed.path === "import" &&
      repStateNewId.indexOf("WCH-") === 0 && repStateNewId !== repStateIdA &&
      repStateMakeBody.watch.country === "DE" &&
      repStateMakeBody.watch.path === "service" &&
      repStateMakeBody.watch.previous &&
      typeof repStateMakeBody.watch.previous.at === "number" &&
      Array.isArray(repStateMakeBody.audit) &&
      repStateMakeBody.audit.length === 2 &&
      repStateMakeBody.audit[0].action === "watch.remove" &&
      repStateMakeBody.audit[0].recordId === repStateIdA &&
      repStateMakeBody.audit[0].reason === "the market moved over HTTP" &&
      String(repStateMakeBody.audit[0].note || "").indexOf("the market moved over HTTP") >= 0 &&
      repStateMakeBody.audit[1].action === "watch.add" &&
      repStateMakeBody.audit[1].recordId === repStateNewId &&
      repStateMakeBody.audit[1].recordTable === "watches" &&
      repStateMakeBody.audit[1].source === "watchlist" &&
      repStateAfter.status === 200 && repStateAfterBody.ok === true &&
      repStateAfterBody.count === 2 &&
      repStateAfterBody.cap.used === 2 && repStateAfterBody.cap.left === 48 &&
      (repStateAfterBody.watches || []).some(function (one) {
        return one && one.id === repStateNewId && one.country === "DE" &&
          one.path === "service";
      }) &&
      (repStateAfterBody.watches || []).some(function (one) {
        return one && one.id === repStateIdB;
      }) &&
      (repStateAfterBody.watches || []).every(function (one) {
        return one && one.id !== repStateIdA;
      }),
      JSON.stringify([repStateMake.status, repStateNewId,
        repStateAfterBody.count, repStateAfterBody.cap]).slice(0, 240));
    const repStateAccount = String(((repStateAfterBody.watches || [])[0] || {}).by || "");
    const repStateClean = await askC("/api/watchlist", { method: "POST",
      headers: repStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: repStateAccount,
        reason: "the replace check is done" }) });
    const repStateCleanBody = dsvBody(repStateClean) || {};
    const repStateEmpty = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const repStateEmptyBody = dsvBody(repStateEmpty) || {};
    ok("after the replace check the two markets are off again and the watch list is empty",
      repStateAccount.length > 0 && repStateClean.status === 200 &&
      repStateCleanBody.ok === true && repStateCleanBody.removed === 2 &&
      repStateEmpty.status === 200 && repStateEmptyBody.ok === true &&
      repStateEmptyBody.count === 0,
      JSON.stringify([repStateClean.status, repStateCleanBody.removed,
        repStateEmptyBody.count]).slice(0, 160));

    /* ---- the account filter of the watch list over HTTP: account keeps only
       the markets whose by is that account (the same rule as the cap),
       trimmed to eighty characters; it works with the gaps, country, search
       and sort parameters, an account with no market is an empty list 200,
       the answer carries account and the CSV is built from the same rows ---- */
    const acctStateHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.88" });
    const acctStateAddA = await askC("/api/watchlist", { method: "POST",
      headers: acctStateHeaders,
      body: JSON.stringify({ action: "add", country: "DE", path: "import" }) });
    const acctStateAddB = await askC("/api/watchlist", { method: "POST",
      headers: acctStateHeaders,
      body: JSON.stringify({ action: "add", country: "FR", path: "export" }) });
    const acctStateAddBBody = dsvBody(acctStateAddB) || {};
    const acctStateNoteB = await askC("/api/watchlist", { method: "POST",
      headers: acctStateHeaders,
      body: JSON.stringify({ action: "note",
        id: String((acctStateAddBBody.watch && acctStateAddBBody.watch.id) || ""),
        note: "pistachio kernels" }) });
    const acctStateAll = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const acctStateAllBody = dsvBody(acctStateAll) || {};
    const acctStateBy = String(((acctStateAllBody.watches || [])[0] || {}).by || "");
    const acctStateOwner = await askC("/api/watchlist?account=" + encodeURIComponent(acctStateBy),
      { headers: { cookie: cookie } });
    const acctStateOwnerBody = dsvBody(acctStateOwner) || {};
    const acctStateNobody = await askC("/api/watchlist?account=USR-NOBODY",
      { headers: { cookie: cookie } });
    const acctStateNobodyBody = dsvBody(acctStateNobody) || {};
    const acctStateLong = await askC("/api/watchlist?account=" +
      encodeURIComponent("USR-" + "x".repeat(100)), { headers: { cookie: cookie } });
    const acctStateLongBody = dsvBody(acctStateLong) || {};
    const acctStateBlank = await askC("/api/watchlist?account=%20%20",
      { headers: { cookie: cookie } });
    const acctStateBlankBody = dsvBody(acctStateBlank) || {};
    ok("the account filter over HTTP keeps only the markets whose by is that account, an unknown account is an empty list 200 and the text trims to eighty characters",
      acctStateAddA.status === 200 && acctStateAddB.status === 200 &&
      acctStateNoteB.status === 200 && acctStateBy.length > 0 &&
      acctStateOwner.status === 200 && acctStateOwnerBody.ok === true &&
      acctStateOwnerBody.account === acctStateBy &&
      acctStateOwnerBody.count === 2 &&
      (acctStateOwnerBody.watches || []).every(function (one) {
        return one && one.by === acctStateBy;
      }) &&
      acctStateNobody.status === 200 && acctStateNobodyBody.ok === true &&
      acctStateNobodyBody.account === "USR-NOBODY" &&
      acctStateNobodyBody.count === 0 &&
      (acctStateNobodyBody.watches || []).length === 0 &&
      acctStateLong.status === 200 && acctStateLongBody.ok === true &&
      String(acctStateLongBody.account || "").length === 80 &&
      acctStateLongBody.count === 0 &&
      acctStateBlank.status === 200 && acctStateBlankBody.ok === true &&
      acctStateBlankBody.account === "" && acctStateBlankBody.count === 2,
      JSON.stringify([acctStateOwnerBody.account, acctStateOwnerBody.count,
        acctStateNobodyBody.count,
        String(acctStateLongBody.account || "").length]).slice(0, 200));
    const acctStateCountry = await askC("/api/watchlist?account=" +
      encodeURIComponent(acctStateBy) + "&country=DE", { headers: { cookie: cookie } });
    const acctStateCountryBody = dsvBody(acctStateCountry) || {};
    const acctStateQ = await askC("/api/watchlist?account=" +
      encodeURIComponent(acctStateBy) + "&country=FR&q=pistachio",
      { headers: { cookie: cookie } });
    const acctStateQBody = dsvBody(acctStateQ) || {};
    const acctStatePath = await askC("/api/watchlist?account=" +
      encodeURIComponent(acctStateBy) + "&sort=path", { headers: { cookie: cookie } });
    const acctStatePathBody = dsvBody(acctStatePath) || {};
    const acctStateCsv = await askC("/api/watchlist?format=csv&account=" +
      encodeURIComponent(acctStateBy) + "&country=DE", { headers: { cookie: cookie } });
    const acctStateCsvNone = await askC("/api/watchlist?format=csv&account=USR-NOBODY",
      { headers: { cookie: cookie } });
    ok("the account filter works with the country, search and sort parameters over HTTP and the CSV carries only the filtered rows",
      acctStateCountry.status === 200 && acctStateCountryBody.ok === true &&
      acctStateCountryBody.account === acctStateBy &&
      acctStateCountryBody.country === "DE" &&
      acctStateCountryBody.count === 1 &&
      (acctStateCountryBody.watches || []).length === 1 &&
      acctStateCountryBody.watches[0].country === "DE" &&
      acctStateCountryBody.watches[0].path === "import" &&
      acctStateQ.status === 200 && acctStateQBody.ok === true &&
      acctStateQBody.account === acctStateBy &&
      acctStateQBody.country === "FR" && acctStateQBody.q === "pistachio" &&
      acctStateQBody.count === 1 &&
      (acctStateQBody.watches || [])[0].path === "export" &&
      acctStatePath.status === 200 && acctStatePathBody.ok === true &&
      acctStatePathBody.sort === "path" &&
      (acctStatePathBody.watches || []).map(function (one) {
        return one.country + "/" + one.path;
      }).join(",") === "FR/export,DE/import" &&
      acctStateCsv.status === 200 &&
      String(acctStateCsv.headers.get("x-irx-rows") || "") === "1" &&
      acctStateCsv.text.indexOf("DE,import") >= 0 &&
      acctStateCsv.text.indexOf("FR,export") === -1 &&
      acctStateCsvNone.status === 200 &&
      String(acctStateCsvNone.headers.get("x-irx-rows") || "") === "0",
      JSON.stringify([acctStateCountryBody.count, acctStateQBody.count,
        acctStatePathBody.sort,
        String(acctStateCsv.headers.get("x-irx-rows") || "")]).slice(0, 200));
    const acctStateClean = await askC("/api/watchlist", { method: "POST",
      headers: acctStateHeaders,
      body: JSON.stringify({ action: "clear", accountId: acctStateBy,
        reason: "the account filter check is done" }) });
    const acctStateCleanBody = dsvBody(acctStateClean) || {};
    const acctStateEmpty = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const acctStateEmptyBody = dsvBody(acctStateEmpty) || {};
    ok("after the account filter check the two markets are off and the watch list is empty",
      acctStateClean.status === 200 && acctStateCleanBody.ok === true &&
      acctStateCleanBody.removed === 2 &&
      acctStateEmpty.status === 200 && acctStateEmptyBody.ok === true &&
      acctStateEmptyBody.count === 0,
      JSON.stringify([acctStateClean.status, acctStateCleanBody.removed,
        acctStateEmptyBody.count]).slice(0, 160));

    /* ---- the archive of removed watched markets over HTTP: every market
       taken off — by remove, clear or replace — is a snapshot with its
       country, path, note, account, removal time and reason, kept in meta and
       read back after a restart; only the owner reads it, filtered by account
       and a range of real days, as JSON or a CSV with the header
       country,path,note,removedAt,reason,account; an invalid range is 400 and
       a scoped account 403 ---- */
    const waHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.84" });
    const waToday = new Date().toISOString().slice(0, 10);
    const waTomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const waYesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const waStart = await askC("/api/watch-archive", { headers: { cookie: cookie } });
    const waStartBody = dsvBody(waStart) || {};
    const waBaseCount = Number(waStartBody.count) || 0;
    const waAdd1 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "add", country: "DE", path: "import" }) });
    const waAdd1Body = dsvBody(waAdd1) || {};
    const waAdd1Id = String((waAdd1Body.watch && waAdd1Body.watch.id) || "");
    const waAccount = String((waAdd1Body.watch && waAdd1Body.watch.by) || "");
    const waNote1 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "note", id: waAdd1Id,
        note: "archive note, one" }) });
    const waRemove1 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "remove", id: waAdd1Id,
        reason: "the first archive reason" }) });
    const waAdd2 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "add", country: "FR", path: "export" }) });
    const waAdd3 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "add", country: "AE", path: "service" }) });
    const waClear1 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "clear", accountId: waAccount,
        reason: "the clear archive reason" }) });
    const waClear1Body = dsvBody(waClear1) || {};
    const waAdd4 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "add", country: "IT", path: "service" }) });
    const waAdd4Body = dsvBody(waAdd4) || {};
    const waAdd4Id = String((waAdd4Body.watch && waAdd4Body.watch.id) || "");
    const waNote4 = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "note", id: waAdd4Id,
        note: "the replaced note" }) });
    const waReplace = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "replace", id: waAdd4Id, country: "ES",
        path: "import", reason: "the replace archive reason" }) });
    const waReplaceBody = dsvBody(waReplace) || {};
    const waClean = await askC("/api/watchlist", { method: "POST", headers: waHeaders,
      body: JSON.stringify({ action: "clear", accountId: waAccount,
        reason: "the archive check is done" }) });
    const waCleanBody = dsvBody(waClean) || {};
    const waListAfter = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const waListAfterBody = dsvBody(waListAfter) || {};
    const waAfter = await askC("/api/watch-archive", { headers: { cookie: cookie } });
    const waAfterBody = dsvBody(waAfter) || {};
    const waRows = Array.isArray(waAfterBody.rows) ? waAfterBody.rows : [];
    const waFind = function (reason) {
      return waRows.filter(function (one) { return one && one.reason === reason; });
    };
    const waFirstRow = waFind("the first archive reason")[0] || null;
    const waClearRows = waFind("the clear archive reason");
    const waReplaceRow = waFind("the replace archive reason")[0] || null;
    const waCleanRow = waFind("the archive check is done")[0] || null;
    ok("remove, clear and replace over HTTP keep a snapshot of every market taken off, with its country, path, note, account, removal time and reason, and the fresh market of a replace is not in the archive",
      waStart.status === 200 && waStartBody.ok === true &&
      waAdd1.status === 200 && waNote1.status === 200 && waRemove1.status === 200 &&
      waAdd2.status === 200 && waAdd3.status === 200 &&
      waClear1.status === 200 && waClear1Body.removed === 2 &&
      waAdd4.status === 200 && waNote4.status === 200 &&
      waReplace.status === 200 && waReplaceBody.ok === true &&
      waClean.status === 200 && waCleanBody.removed === 1 &&
      waListAfter.status === 200 && waListAfterBody.count === 0 &&
      waAfter.status === 200 && waAfterBody.ok === true &&
      waAfterBody.count === waBaseCount + 5 && waRows.length === waAfterBody.count &&
      waAccount.length > 0 &&
      Boolean(waFirstRow) && waFirstRow.country === "DE" &&
      waFirstRow.path === "import" && waFirstRow.note === "archive note, one" &&
      typeof waFirstRow.removedAt === "number" && waFirstRow.removedAt > 0 &&
      waFirstRow.account === waAccount &&
      waClearRows.length === 2 &&
      waClearRows.some(function (one) {
        return one.country === "FR" && one.path === "export";
      }) &&
      waClearRows.some(function (one) {
        return one.country === "AE" && one.path === "service";
      }) &&
      Boolean(waReplaceRow) && waReplaceRow.country === "IT" &&
      waReplaceRow.path === "service" && waReplaceRow.note === "the replaced note" &&
      Boolean(waCleanRow) && waCleanRow.country === "ES" &&
      waCleanRow.path === "import" &&
      waRows[0] && waRows[0].reason === "the archive check is done" &&
      waRows.every(function (one) {
        return one && one.country && one.path &&
          typeof one.note === "string" && typeof one.removedAt === "number" &&
          typeof one.reason === "string" && one.account;
      }),
      JSON.stringify([waBaseCount, waAfterBody.count, waFirstRow, waReplaceRow,
        waCleanRow]).slice(0, 240));

    const waAccountOther = await askC("/api/watch-archive?account=USR-NOBODY",
      { headers: { cookie: cookie } });
    const waAccountOtherBody = dsvBody(waAccountOther) || {};
    const waAccountTrim = await askC("/api/watch-archive?account=" +
      encodeURIComponent("  " + waAccount + "  "), { headers: { cookie: cookie } });
    const waAccountTrimBody = dsvBody(waAccountTrim) || {};
    const waRange = await askC("/api/watch-archive?from=" + waToday +
      "&to=" + waToday, { headers: { cookie: cookie } });
    const waRangeBody = dsvBody(waRange) || {};
    const waFromTomorrow = await askC("/api/watch-archive?from=" + waTomorrow,
      { headers: { cookie: cookie } });
    const waFromTomorrowBody = dsvBody(waFromTomorrow) || {};
    const waToYesterday = await askC("/api/watch-archive?to=" + waYesterday,
      { headers: { cookie: cookie } });
    const waToYesterdayBody = dsvBody(waToYesterday) || {};
    const waBadFrom = await askC("/api/watch-archive?from=2026-02-30&to=" + waToday,
      { headers: { cookie: cookie } });
    const waBadOrder = await askC("/api/watch-archive?from=" + waToday +
      "&to=" + waYesterday, { headers: { cookie: cookie } });
    const waBadFormat = await askC("/api/watch-archive?format=xml&from=" + waToday +
      "&to=" + waToday, { headers: { cookie: cookie } });
    const waAnon = await askC("/api/watch-archive?from=" + waToday + "&to=" + waToday);
    const waSales = await askC("/api/watch-archive?from=" + waToday + "&to=" + waToday,
      { headers: { cookie: salesCookie } });
    const waPost = await askC("/api/watch-archive", { method: "PUT", headers: owner,
      body: JSON.stringify({}) });
    ok("the watch archive filters by account and a range of real days over HTTP, an invalid range or format is 400, an anonymous caller 401, a scoped account 403 and another method 405",
      waAccountOther.status === 200 && waAccountOtherBody.ok === true &&
      waAccountOtherBody.account === "USR-NOBODY" &&
      waAccountOtherBody.count === 0 &&
      (waAccountOtherBody.rows || []).length === 0 &&
      waAccountTrim.status === 200 && waAccountTrimBody.ok === true &&
      waAccountTrimBody.account === waAccount &&
      waAccountTrimBody.count === waAfterBody.count &&
      (waAccountTrimBody.rows || []).every(function (one) {
        return one && one.account === waAccount;
      }) &&
      waRange.status === 200 && waRangeBody.ok === true &&
      waRangeBody.from === waToday && waRangeBody.to === waToday &&
      waRangeBody.count === waAfterBody.count &&
      waFromTomorrow.status === 200 && waFromTomorrowBody.count === 0 &&
      waToYesterday.status === 200 && waToYesterdayBody.count === 0 &&
      waBadFrom.status === 400 && waBadOrder.status === 400 &&
      waBadFormat.status === 400 && waAnon.status === 401 &&
      waSales.status === 403 && waPost.status === 405,
      JSON.stringify([waAccountOtherBody.count, waAccountTrimBody.count,
        waRangeBody.count, waBadFrom.status, waSales.status, waPost.status]).slice(0, 240));

    const waCsv = await askC("/api/watch-archive?format=csv&from=" + waToday +
      "&to=" + waToday, { headers: { cookie: cookie } });
    const waCsvNone = await askC("/api/watch-archive?format=csv&account=USR-NOBODY",
      { headers: { cookie: cookie } });
    ok("the watch archive CSV is a file with the header country,path,note,removedAt,reason,account and one line per snapshot, quoted where the note has a comma",
      waCsv.status === 200 &&
      String(waCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(waCsv.headers.get("content-disposition") || "").indexOf("attachment") === 0 &&
      String(waCsv.headers.get("x-irx-rows") || "") === String(waAfterBody.count) &&
      waCsv.text.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      waCsv.text.indexOf('DE,import,"archive note, one",') >= 0 &&
      waCsv.text.indexOf(",the first archive reason," + waAccount) >= 0 &&
      waCsv.text.indexOf("the clear archive reason") >= 0 &&
      waCsv.text.indexOf("the replace archive reason") >= 0 &&
      waCsvNone.status === 200 &&
      String(waCsvNone.headers.get("x-irx-rows") || "") === "0" &&
      waCsvNone.text.indexOf("country,path,note,removedAt,reason,account") === 0,
      waCsv.text.slice(0, 240));

    const waCombo = await askC("/api/watch-archive?account=" +
      encodeURIComponent(waAccount) + "&from=" + waToday + "&to=" + waToday,
      { headers: { cookie: cookie } });
    const waComboBody = dsvBody(waCombo) || {};
    const waComboCsv = await askC("/api/watch-archive?format=csv&account=" +
      encodeURIComponent(waAccount) + "&from=" + waToday + "&to=" + waToday,
      { headers: { cookie: cookie } });
    ok("the watch archive combines the account filter with the range of real days over HTTP, and the CSV with the same filters carries only that account's rows",
      waCombo.status === 200 && waComboBody.ok === true &&
      waComboBody.account === waAccount &&
      waComboBody.from === waToday && waComboBody.to === waToday &&
      waComboBody.count === waAfterBody.count &&
      waComboBody.count >= 1 &&
      (waComboBody.rows || []).every(function (one) {
        return one && one.account === waAccount;
      }) &&
      waComboCsv.status === 200 &&
      String(waComboCsv.headers.get("x-irx-rows") || "") ===
        String(waComboBody.count) &&
      waComboCsv.text.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      waComboCsv.text.split("\n").slice(1).filter(function (line) {
        return line.length > 0;
      }).every(function (line) {
        return line.indexOf("," + waAccount) > 0;
      }) &&
      waComboCsv.text.indexOf("the archive check is done") >= 0,
      JSON.stringify([waComboBody.count, waComboCsv.headers.get("x-irx-rows")]).slice(0, 160));

    const waFilterDay = function (ms) {
      return ms ? new Date(Number(ms)).toISOString().slice(0, 10) : "";
    };
    const waFrRows = waRows.filter(function (one) {
      return one && one.country === "FR" &&
        waFilterDay(one.removedAt) === waToday;
    });
    const waServiceRows = waRows.filter(function (one) {
      return one && one.path === "service" &&
        waFilterDay(one.removedAt) === waToday;
    });
    const waDeImportRows = waRows.filter(function (one) {
      return one && one.account === waAccount && one.country === "DE" &&
        one.path === "import" && waFilterDay(one.removedAt) === waToday;
    });
    const waFilterCountry = await askC("/api/watch-archive?country=fr&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waFilterCountryBody = dsvBody(waFilterCountry) || {};
    const waFilterPath = await askC("/api/watch-archive?path=SERVICE&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waFilterPathBody = dsvBody(waFilterPath) || {};
    const waFilterCombo = await askC("/api/watch-archive?account=" +
      encodeURIComponent(waAccount) + "&country=de&path=IMPORT&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waFilterComboBody = dsvBody(waFilterCombo) || {};
    const waFilterCsv = await askC("/api/watch-archive?format=csv&account=" +
      encodeURIComponent(waAccount) + "&country=DE&path=import&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waFilterCsvLines = waFilterCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const waFilterBadCountry = await askC("/api/watch-archive?country=DEU",
      { headers: { cookie: cookie } });
    const waFilterBadCountryBody = dsvBody(waFilterBadCountry) || {};
    const waFilterBadPath = await askC("/api/watch-archive?path=air",
      { headers: { cookie: cookie } });
    const waFilterBadPathBody = dsvBody(waFilterBadPath) || {};
    ok("the watch archive filters by country and by path, alone and with account and days over HTTP, applies the same filters to the CSV and refuses an invalid country or path with 400",
      waFilterCountry.status === 200 && waFilterCountryBody.ok === true &&
      waFilterCountryBody.country === "FR" && waFilterCountryBody.path === "" &&
      waFilterCountryBody.account === "" &&
      waFilterCountryBody.from === waToday && waFilterCountryBody.to === waToday &&
      waFrRows.length >= 1 &&
      waFilterCountryBody.count === waFrRows.length &&
      (waFilterCountryBody.rows || []).every(function (one) {
        return one && one.country === "FR";
      }) &&
      waFilterPath.status === 200 && waFilterPathBody.ok === true &&
      waFilterPathBody.country === "" && waFilterPathBody.path === "service" &&
      waServiceRows.length >= 1 &&
      waFilterPathBody.count === waServiceRows.length &&
      (waFilterPathBody.rows || []).every(function (one) {
        return one && one.path === "service";
      }) &&
      (waFilterPathBody.rows || []).some(function (one) {
        return one && one.note === "the replaced note";
      }) &&
      waFilterCombo.status === 200 && waFilterComboBody.ok === true &&
      waFilterComboBody.account === waAccount &&
      waFilterComboBody.country === "DE" && waFilterComboBody.path === "import" &&
      waDeImportRows.length >= 1 &&
      waFilterComboBody.count === waDeImportRows.length &&
      (waFilterComboBody.rows || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import" &&
          one.account === waAccount;
      }) &&
      (waFilterComboBody.rows || []).some(function (one) {
        return one && one.note === "archive note, one";
      }) &&
      waFilterCsv.status === 200 &&
      String(waFilterCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(waFilterCsv.headers.get("x-irx-rows") || "") ===
        String(waDeImportRows.length) &&
      waFilterCsv.text.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      waFilterCsvLines.length === waDeImportRows.length + 1 &&
      waFilterCsvLines.slice(1).every(function (line) {
        return line.indexOf("DE,import,") === 0;
      }) &&
      waFilterCsv.text.indexOf("the replaced note") === -1 &&
      waFilterCsv.text.indexOf("@") === -1 &&
      waFilterBadCountry.status === 400 &&
      String(waFilterBadCountryBody.error || "").indexOf("country filter") >= 0 &&
      waFilterBadPath.status === 400 &&
      String(waFilterBadPathBody.error || "").indexOf("path filter") >= 0,
      JSON.stringify([waFilterCountryBody.count, waFilterPathBody.count,
        waFilterComboBody.count, waFilterBadCountry.status,
        waFilterBadPath.status]).slice(0, 240));

    const waQHay = function (one) {
      return one ? (String(one.note || "") + " " + one.country + " " +
        one.path).toLowerCase() : "";
    };
    const waQExpected = waRows.filter(function (one) {
      return one && waFilterDay(one.removedAt) === waToday &&
        waQHay(one).indexOf("note") >= 0;
    });
    const waQGet = await askC("/api/watch-archive?q=%20NOTE%20&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waQBody = dsvBody(waQGet) || {};
    const waQComboExpected = waRows.filter(function (one) {
      return one && one.account === waAccount && one.country === "DE" &&
        one.path === "import" && waFilterDay(one.removedAt) === waToday &&
        waQHay(one).indexOf("archive") >= 0;
    });
    const waQCombo = await askC("/api/watch-archive?q=archive&account=" +
      encodeURIComponent(waAccount) + "&country=DE&path=import&from=" +
      waToday + "&to=" + waToday, { headers: { cookie: cookie } });
    const waQComboBody = dsvBody(waQCombo) || {};
    const waQCsv = await askC("/api/watch-archive?format=csv&q=archive" +
      "&account=" + encodeURIComponent(waAccount) +
      "&country=DE&path=import&from=" + waToday + "&to=" + waToday,
      { headers: { cookie: cookie } });
    const waQCsvLines = waQCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const waQBad = await askC("/api/watch-archive?q=" + "x".repeat(61),
      { headers: { cookie: cookie } });
    const waQBadBody = dsvBody(waQBad) || {};
    ok("the watch archive search matches the note, country and path without case over HTTP, works with account, country, path and days and the CSV, trims the text and refuses more than sixty characters with 400",
      waQGet.status === 200 && waQBody.ok === true && waQBody.q === "note" &&
      waQBody.from === waToday && waQBody.to === waToday &&
      waQExpected.length >= 1 && waQBody.count === waQExpected.length &&
      (waQBody.rows || []).length === waQExpected.length &&
      (waQBody.rows || []).every(function (one) {
        return one && waQHay(one).indexOf("note") >= 0;
      }) &&
      waQCombo.status === 200 && waQComboBody.ok === true &&
      waQComboBody.q === "archive" && waQComboBody.account === waAccount &&
      waQComboBody.country === "DE" && waQComboBody.path === "import" &&
      waQComboExpected.length >= 1 &&
      waQComboBody.count === waQComboExpected.length &&
      (waQComboBody.rows || []).every(function (one) {
        return one && one.country === "DE" && one.path === "import" &&
          waQHay(one).indexOf("archive") >= 0;
      }) &&
      waQCsv.status === 200 &&
      String(waQCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(waQCsv.headers.get("x-irx-rows") || "") ===
        String(waQComboExpected.length) &&
      waQCsv.text.indexOf("country,path,note,removedAt,reason,account") === 0 &&
      waQCsvLines.length === waQComboExpected.length + 1 &&
      waQCsvLines.slice(1).every(function (line) {
        return line.indexOf("DE,import,") === 0 &&
          line.indexOf("archive note, one") >= 0;
      }) &&
      waQBad.status === 400 && waQBadBody.ok === false &&
      String(waQBadBody.error || "").indexOf("60") >= 0,
      JSON.stringify([waQBody.count, waQExpected.length,
        waQComboBody.count, waQBad.status]).slice(0, 240));

    /* ---- restoring one archived watched market over HTTP: the owner names
       the archive row by its removal time, country and path; the market comes
       back with the note and account of that row and a fresh previous reading,
       the audit is watch.restore and the archive row stays; an unknown row is
       404, a market already on the list 409, an unknown action 400, and a
       scoped account or anonymous caller is refused ---- */
    const waRestoreHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.85" });
    const waRestoreAnon = await askC("/api/watch-archive", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ action: "restore", removedAt: waFirstRow.removedAt,
        country: waFirstRow.country, path: waFirstRow.path }) });
    const waRestoreSales = await askC("/api/watch-archive", { method: "POST",
      headers: Object.assign({}, salesHeaders, { "x-forwarded-for": "198.51.100.86" }),
      body: JSON.stringify({ action: "restore", removedAt: waFirstRow.removedAt,
        country: waFirstRow.country, path: waFirstRow.path }) });
    const waRestoreAction = await askC("/api/watch-archive", { method: "POST",
      headers: waRestoreHeaders, body: JSON.stringify({ action: "remove" }) });
    const waRestoreUnknown = await askC("/api/watch-archive", { method: "POST",
      headers: waRestoreHeaders, body: JSON.stringify({ action: "restore",
        removedAt: 1, country: "ZZ", path: "service" }) });
    const waRestoreBad = await askC("/api/watch-archive", { method: "POST",
      headers: waRestoreHeaders, body: JSON.stringify({ action: "restore",
        removedAt: 0, country: "DE", path: "import" }) });
    ok("restoring a market from the watch archive needs the owner, the restore action, and a row named by removal time, country and path — otherwise 401/403/400/404",
      waRestoreAnon.status === 401 && waRestoreSales.status === 403 &&
      waRestoreAction.status === 400 && waRestoreUnknown.status === 404 &&
      waRestoreBad.status === 400,
      JSON.stringify([waRestoreAnon.status, waRestoreSales.status,
        waRestoreAction.status, waRestoreUnknown.status,
        waRestoreBad.status]).slice(0, 200));
    const waRestoreStart = Date.now();
    const waRestore = await askC("/api/watch-archive", { method: "POST",
      headers: waRestoreHeaders, body: JSON.stringify({ action: "restore",
        removedAt: waFirstRow.removedAt, country: waFirstRow.country,
        path: waFirstRow.path }) });
    const waRestoreBody = dsvBody(waRestore) || {};
    const waRestoredWatch = waRestoreBody.watch || null;
    const waRestoredId = String((waRestoredWatch && waRestoredWatch.id) || "");
    const waRestoreAudit = (waRestoreBody.audit || [])[0] || {};
    const waRestoredList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const waRestoredListBody = dsvBody(waRestoredList) || {};
    const waRestoredRow = (waRestoredListBody.watches || []).filter(function (one) {
      return one && one.id === waRestoredId;
    })[0] || null;
    const waRestoreAgain = await askC("/api/watch-archive", { method: "POST",
      headers: waRestoreHeaders, body: JSON.stringify({ action: "restore",
        removedAt: waFirstRow.removedAt, country: waFirstRow.country,
        path: waFirstRow.path }) });
    const waRestoreAgainBody = dsvBody(waRestoreAgain) || {};
    const waArchiveAfterRestore = await askC("/api/watch-archive",
      { headers: { cookie: cookie } });
    const waArchiveAfterBody = dsvBody(waArchiveAfterRestore) || {};
    const waStillArchived = (waArchiveAfterBody.rows || []).some(function (one) {
      return one && one.removedAt === waFirstRow.removedAt &&
        one.country === waFirstRow.country && one.path === waFirstRow.path &&
        one.note === waFirstRow.note;
    });
    ok("the owner restores one archived market to the watch list with the note and account of its row and a fresh previous reading, writing watch.restore, and a second restore of the same market is 409 while the archive row stays",
      waRestore.status === 200 && waRestoreBody.ok === true &&
      waRestoredWatch && waRestoredWatch.country === waFirstRow.country &&
      waRestoredWatch.path === waFirstRow.path &&
      waRestoredWatch.note === "archive note, one" &&
      waRestoredWatch.by === waAccount &&
      waRestoredWatch.previous && waRestoredWatch.previous.at >= waRestoreStart &&
      waRestoreAudit.action === "watch.restore" &&
      waRestoreAudit.recordTable === "watches" &&
      waRestoreAudit.recordId === waRestoredId &&
      waRestoreAudit.source === "watchlist" &&
      waRestoreAudit.role === "owner" &&
      waRestoreAudit.after && waRestoreAudit.after.fromRemovedAt === waFirstRow.removedAt &&
      waRestoreAudit.after.account === waAccount &&
      waRestoredList.status === 200 && waRestoredListBody.count >= 1 &&
      waRestoredRow && waRestoredRow.id === waRestoredId &&
      waRestoredRow.note === "archive note, one" &&
      waRestoredRow.by === waAccount &&
      waRestoreAgain.status === 409 && waRestoreAgainBody.ok === false &&
      waRestoreAgainBody.duplicate === true &&
      String(waRestoreAgainBody.error || "").indexOf("already on the watch list") >= 0 &&
      waStillArchived,
      JSON.stringify([waRestore.status, waRestoredWatch,
        waRestoreAgain.status]).slice(0, 240));
    await askC("/api/watchlist", { method: "POST", headers: waRestoreHeaders,
      body: JSON.stringify({ action: "remove", id: waRestoredId,
        reason: "the restore check is done" }) });

    /* ---- restoring every archived market of one account over HTTP: POST
       /api/watch-archive with action restore-account and the account restores
       that account's archive rows newest first while the market is not on the
       list and the account has room under its cap of fifty; an existing market
       is skipped as existing and the rows after the cap is full as cap; every
       restored market keeps the note and account of its row with a fresh
       previous reading and a watch.restore audit, the archive rows stay, and
       only the owner does it ---- */
    const waBulkHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.87" });
    const waBulkAnon = await askC("/api/watch-archive", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ action: "restore-account", account: waAccount }) });
    const waBulkSales = await askC("/api/watch-archive", { method: "POST",
      headers: Object.assign({}, salesHeaders,
        { "x-forwarded-for": "198.51.100.88" }),
      body: JSON.stringify({ action: "restore-account", account: waAccount }) });
    const waBulkNoAccount = await askC("/api/watch-archive", { method: "POST",
      headers: waBulkHeaders,
      body: JSON.stringify({ action: "restore-account" }) });
    const waBulkNoAccountBody = dsvBody(waBulkNoAccount) || {};
    ok("restoring all archived markets of an account needs the owner and the account, otherwise 401/403/400",
      waBulkAnon.status === 401 && waBulkSales.status === 403 &&
      waBulkNoAccount.status === 400 &&
      String(waBulkNoAccountBody.error || "").indexOf("names the account") >= 0,
      JSON.stringify([waBulkAnon.status, waBulkSales.status,
        waBulkNoAccount.status]).slice(0, 200));
    const waBulkBefore = await askC("/api/watch-archive?account=" +
      encodeURIComponent(waAccount), { headers: { cookie: cookie } });
    const waBulkBeforeBody = dsvBody(waBulkBefore) || {};
    const waBulkRows = (waBulkBeforeBody.rows || []).slice().sort(function (a, b) {
      return b.removedAt - a.removedAt;
    });
    const waBulkListBefore = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const waBulkListBeforeBody = dsvBody(waBulkListBefore) || {};
    const waBulkOnList = {};
    (waBulkListBeforeBody.watches || []).forEach(function (one) {
      if (one && one.country && one.path) {
        waBulkOnList[one.country + "/" + one.path] = true;
      }
    });
    let waBulkUsed = (waBulkListBeforeBody.watches || []).filter(function (one) {
      return one && one.by === waAccount;
    }).length;
    const waBulkExpectedRestored = [];
    const waBulkExpectedSkipped = [];
    waBulkRows.forEach(function (row) {
      const key = row.country + "/" + row.path;
      if (waBulkOnList[key]) {
        waBulkExpectedSkipped.push({ row: row, reason: "existing" });
        return;
      }
      if (waBulkUsed >= 50) {
        waBulkExpectedSkipped.push({ row: row, reason: "cap" });
        return;
      }
      waBulkOnList[key] = true;
      waBulkUsed += 1;
      waBulkExpectedRestored.push(row);
    });
    const waBulkStart = Date.now();
    const waBulkDone = await askC("/api/watch-archive", { method: "POST",
      headers: waBulkHeaders,
      body: JSON.stringify({ action: "restore-account", account: waAccount }) });
    const waBulkDoneBody = dsvBody(waBulkDone) || {};
    const waBulkIds = Array.isArray(waBulkDoneBody.ids) ? waBulkDoneBody.ids : [];
    const waBulkAudit = Array.isArray(waBulkDoneBody.audit) ? waBulkDoneBody.audit : [];
    const waBulkSkipped = Array.isArray(waBulkDoneBody.skipped) ? waBulkDoneBody.skipped : [];
    const waBulkList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const waBulkListBody = dsvBody(waBulkList) || {};
    const waBulkWatches = waBulkListBody.watches || [];
    const waBulkArchiveAfter = await askC("/api/watch-archive?account=" +
      encodeURIComponent(waAccount), { headers: { cookie: cookie } });
    const waBulkArchiveAfterBody = dsvBody(waBulkArchiveAfter) || {};
    const waBulkAgain = await askC("/api/watch-archive", { method: "POST",
      headers: waBulkHeaders,
      body: JSON.stringify({ action: "restore-account", account: waAccount }) });
    const waBulkAgainBody = dsvBody(waBulkAgain) || {};
    const waBulkClean = await askC("/api/watchlist", { method: "POST",
      headers: waBulkHeaders,
      body: JSON.stringify({ action: "clear", accountId: waAccount,
        reason: "the bulk restore check is done" }) });
    const waBulkCleanBody = dsvBody(waBulkClean) || {};
    ok("the owner restores every archived market of an account newest first, skipping existing markets as existing and the rows after the cap is full as cap, with the note and account of each row, a fresh previous reading, a watch.restore audit for each, the archive rows kept and restored 0 on a second pass",
      waBulkBefore.status === 200 && waBulkBeforeBody.ok === true &&
      waBulkRows.length >= 1 && waBulkExpectedRestored.length >= 1 &&
      waBulkDone.status === 200 && waBulkDoneBody.ok === true &&
      waBulkDoneBody.account === waAccount &&
      waBulkDoneBody.restored === waBulkExpectedRestored.length &&
      waBulkIds.length === waBulkExpectedRestored.length &&
      waBulkIds.every(function (one) { return String(one).indexOf("WCH-") === 0; }) &&
      waBulkAudit.length === waBulkExpectedRestored.length &&
      waBulkAudit.every(function (one, idx) {
        const want = waBulkExpectedRestored[idx];
        return want && one && one.action === "watch.restore" &&
          one.recordTable === "watches" && one.source === "watchlist" &&
          one.role === "owner" && one.recordId === waBulkIds[idx] &&
          one.after && one.after.country === want.country &&
          one.after.path === want.path &&
          one.after.fromRemovedAt === want.removedAt &&
          one.after.account === waAccount;
      }) &&
      waBulkSkipped.length === waBulkExpectedSkipped.length &&
      waBulkSkipped.every(function (one, idx) {
        const want = waBulkExpectedSkipped[idx];
        return want && one && one.country === want.row.country &&
          one.path === want.row.path &&
          one.removedAt === want.row.removedAt && one.reason === want.reason;
      }) &&
      waBulkList.status === 200 && waBulkListBody.ok === true &&
      waBulkWatches.filter(function (one) {
        return one && one.by === waAccount;
      }).length === waBulkUsed &&
      waBulkExpectedRestored.every(function (row) {
        const found = waBulkWatches.filter(function (one) {
          return one && one.country === row.country && one.path === row.path;
        })[0] || null;
        return found && found.by === waAccount && found.note === row.note &&
          found.previous && found.previous.at >= waBulkStart;
      }) &&
      waBulkArchiveAfter.status === 200 && waBulkArchiveAfterBody.ok === true &&
      waBulkArchiveAfterBody.count === waBulkBeforeBody.count &&
      waBulkAgain.status === 200 && waBulkAgainBody.ok === true &&
      waBulkAgainBody.restored === 0 &&
      Array.isArray(waBulkAgainBody.ids) && waBulkAgainBody.ids.length === 0 &&
      Array.isArray(waBulkAgainBody.audit) && waBulkAgainBody.audit.length === 0 &&
      Array.isArray(waBulkAgainBody.skipped) &&
      waBulkAgainBody.skipped.length === waBulkRows.length &&
      waBulkAgainBody.skipped.every(function (one) {
        return one && (one.reason === "existing" || one.reason === "cap");
      }) &&
      waBulkClean.status === 200 && waBulkCleanBody.ok === true &&
      waBulkCleanBody.removed === waBulkUsed,
      JSON.stringify([waBulkRows.length, waBulkExpectedRestored.length,
        waBulkExpectedSkipped.length, waBulkDone.status,
        waBulkDoneBody.restored, waBulkSkipped.slice(0, 2)]).slice(0, 240));

    /* ---- restoring the archived markets that match the archive filters over
       HTTP: POST /api/watch-archive with action restore-filter and the
       account, country, path and from/to filters restores the matching rows
       newest first while the market is not on the list and the account of the
       row has room under its cap of fifty; an existing market is skipped as
       existing, each restored market keeps the note and account of its row
       with a fresh previous reading and a watch.restore audit, the archive
       rows stay, a bad filter is 400 and only the owner does it ---- */
    const waFiltHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.89" });
    const waFiltAnon = await askC("/api/watch-archive", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ action: "restore-filter", country: "PT" }) });
    const waFiltSales = await askC("/api/watch-archive", { method: "POST",
      headers: Object.assign({}, salesHeaders,
        { "x-forwarded-for": "198.51.100.90" }),
      body: JSON.stringify({ action: "restore-filter", country: "PT" }) });
    const waFiltBadCountry = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", country: "DEU" }) });
    const waFiltBadCountryBody = dsvBody(waFiltBadCountry) || {};
    const waFiltBadPath = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", path: "air" }) });
    const waFiltBadPathBody = dsvBody(waFiltBadPath) || {};
    const waFiltBadFrom = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", from: "2026-02-30" }) });
    const waFiltBadOrder = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", from: waToday,
        to: "2020-01-01" }) });
    ok("the restore-filter action on the watch archive needs the owner and valid country, path and day filters — otherwise 401/403/400",
      waFiltAnon.status === 401 && waFiltSales.status === 403 &&
      waFiltBadCountry.status === 400 &&
      String(waFiltBadCountryBody.error || "").indexOf("two letters") >= 0 &&
      waFiltBadPath.status === 400 &&
      String(waFiltBadPathBody.error || "").indexOf("path filter") >= 0 &&
      waFiltBadFrom.status === 400 && waFiltBadOrder.status === 400,
      JSON.stringify([waFiltAnon.status, waFiltSales.status,
        waFiltBadCountry.status, waFiltBadPath.status, waFiltBadFrom.status,
        waFiltBadOrder.status]).slice(0, 200));

    const waFiltSeed = async function (country, path, note, reason) {
      const a = await askC("/api/watchlist", { method: "POST",
        headers: waFiltHeaders,
        body: JSON.stringify({ action: "add", country: country, path: path }) });
      const ab = dsvBody(a) || {};
      const id = String((ab.watch && ab.watch.id) || "");
      if (id) {
        await askC("/api/watchlist", { method: "POST", headers: waFiltHeaders,
          body: JSON.stringify({ action: "note", id: id, note: note }) });
      }
      if (id && reason) {
        await askC("/api/watchlist", { method: "POST", headers: waFiltHeaders,
          body: JSON.stringify({ action: "remove", id: id, reason: reason }) });
      }
      return { status: a.status, id: id,
        by: String((ab.watch && ab.watch.by) || "") };
    };
    const waFiltSeedExisting = await waFiltSeed("PT", "export",
      "filter restore existing", "filter restore existing reason");
    const waFiltBy = waFiltSeedExisting.by || waAccount;
    const waFiltBack = await askC("/api/watchlist", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "add", country: "PT", path: "export" }) });
    const waFiltBackBody = dsvBody(waFiltBack) || {};
    const waFiltSeedOne = await waFiltSeed("UY", "import",
      "filter restore import", "filter restore import reason");
    const waFiltSeedOther = await waFiltSeed("PY", "service",
      "filter restore other", "filter restore other reason");
    const waFiltBefore = await askC("/api/watch-archive",
      { headers: { cookie: cookie } });
    const waFiltBeforeBody = dsvBody(waFiltBefore) || {};
    const waFiltExisting = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: waFiltBy,
        country: "PT", path: "export", from: waToday, to: waToday }) });
    const waFiltExistingBody = dsvBody(waFiltExisting) || {};
    const waFiltExistingSkipped = Array.isArray(waFiltExistingBody.skipped)
      ? waFiltExistingBody.skipped : [];
    const waFiltStart = Date.now();
    const waFiltDone = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: waFiltBy,
        country: "UY", path: "import", from: waToday, to: waToday }) });
    const waFiltDoneBody = dsvBody(waFiltDone) || {};
    const waFiltIds = Array.isArray(waFiltDoneBody.ids) ? waFiltDoneBody.ids : [];
    const waFiltAudit = Array.isArray(waFiltDoneBody.audit) ? waFiltDoneBody.audit : [];
    const waFiltList = await askC("/api/watchlist",
      { headers: { cookie: cookie } });
    const waFiltListBody = dsvBody(waFiltList) || {};
    const waFiltRow = (waFiltListBody.watches || []).filter(function (one) {
      return one && one.id === waFiltIds[0];
    })[0] || null;
    const waFiltAfter = await askC("/api/watch-archive",
      { headers: { cookie: cookie } });
    const waFiltAfterBody = dsvBody(waFiltAfter) || {};
    const waFiltAgain = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: waFiltBy,
        country: "UY", path: "import", from: waToday, to: waToday }) });
    const waFiltAgainBody = dsvBody(waFiltAgain) || {};
    const waFiltAgainSkipped = Array.isArray(waFiltAgainBody.skipped)
      ? waFiltAgainBody.skipped : [];
    const waFiltOldDay = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: waFiltBy,
        country: "PY", path: "service", from: "2020-01-01", to: "2020-01-02" }) });
    const waFiltOldDayBody = dsvBody(waFiltOldDay) || {};
    const waFiltNobody = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: "USR-NOBODY",
        country: "PY", path: "service", from: waToday, to: waToday }) });
    const waFiltNobodyBody = dsvBody(waFiltNobody) || {};
    const waFiltOther = await askC("/api/watch-archive", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "restore-filter", account: waFiltBy,
        country: "PY", path: "service", from: waToday, to: waToday }) });
    const waFiltOtherBody = dsvBody(waFiltOther) || {};
    const waFiltOtherAudit = Array.isArray(waFiltOtherBody.audit)
      ? waFiltOtherBody.audit : [];
    const waFiltClean = await askC("/api/watchlist", { method: "POST",
      headers: waFiltHeaders,
      body: JSON.stringify({ action: "clear", accountId: waFiltBy,
        reason: "the filter restore check is done" }) });
    const waFiltCleanBody = dsvBody(waFiltClean) || {};
    ok("the owner restores the archived markets that match the account, country, path and days over HTTP newest first, skips an existing market as existing, keeps the note and account of each row with a fresh previous reading and a watch.restore audit, keeps the archive rows, applies the day and account filters and restores nothing on a second pass",
      waFiltSeedExisting.status === 200 && waFiltBack.status === 200 &&
      waFiltBackBody.ok === true && waFiltSeedOne.status === 200 &&
      waFiltSeedOther.status === 200 && waFiltBy.length > 0 &&
      waFiltBefore.status === 200 && waFiltBeforeBody.ok === true &&
      waFiltExisting.status === 200 && waFiltExistingBody.ok === true &&
      waFiltExistingBody.restored === 0 &&
      Array.isArray(waFiltExistingBody.ids) && waFiltExistingBody.ids.length === 0 &&
      Array.isArray(waFiltExistingBody.audit) && waFiltExistingBody.audit.length === 0 &&
      waFiltExistingSkipped.length === 1 &&
      waFiltExistingSkipped[0] && waFiltExistingSkipped[0].country === "PT" &&
      waFiltExistingSkipped[0].path === "export" &&
      waFiltExistingSkipped[0].reason === "existing" &&
      waFiltExistingSkipped[0].removedAt > 0 &&
      waFiltDone.status === 200 && waFiltDoneBody.ok === true &&
      waFiltDoneBody.account === waFiltBy && waFiltDoneBody.country === "UY" &&
      waFiltDoneBody.path === "import" && waFiltDoneBody.from === waToday &&
      waFiltDoneBody.to === waToday && waFiltDoneBody.restored === 1 &&
      waFiltIds.length === 1 && String(waFiltIds[0]).indexOf("WCH-") === 0 &&
      waFiltAudit.length === 1 && waFiltAudit[0].action === "watch.restore" &&
      waFiltAudit[0].recordTable === "watches" &&
      waFiltAudit[0].source === "watchlist" &&
      waFiltAudit[0].recordId === waFiltIds[0] &&
      waFiltAudit[0].role === "owner" && waFiltAudit[0].after &&
      waFiltAudit[0].after.country === "UY" &&
      waFiltAudit[0].after.path === "import" &&
      waFiltAudit[0].after.account === waFiltBy &&
      waFiltAudit[0].after.fromRemovedAt > 0 &&
      waFiltList.status === 200 && waFiltListBody.ok === true &&
      waFiltRow && waFiltRow.country === "UY" && waFiltRow.path === "import" &&
      waFiltRow.note === "filter restore import" && waFiltRow.by === waFiltBy &&
      waFiltRow.previous && waFiltRow.previous.at >= waFiltStart &&
      waFiltAfter.status === 200 && waFiltAfterBody.ok === true &&
      waFiltAfterBody.count === waFiltBeforeBody.count &&
      waFiltAgain.status === 200 && waFiltAgainBody.ok === true &&
      waFiltAgainBody.restored === 0 &&
      Array.isArray(waFiltAgainBody.ids) && waFiltAgainBody.ids.length === 0 &&
      Array.isArray(waFiltAgainBody.audit) && waFiltAgainBody.audit.length === 0 &&
      waFiltAgainSkipped.length === 1 &&
      waFiltAgainSkipped[0] && waFiltAgainSkipped[0].country === "UY" &&
      waFiltAgainSkipped[0].path === "import" &&
      waFiltAgainSkipped[0].reason === "existing" &&
      waFiltOldDay.status === 200 && waFiltOldDayBody.ok === true &&
      waFiltOldDayBody.restored === 0 &&
      Array.isArray(waFiltOldDayBody.skipped) &&
      waFiltOldDayBody.skipped.length === 0 &&
      waFiltNobody.status === 200 && waFiltNobodyBody.ok === true &&
      waFiltNobodyBody.restored === 0 &&
      Array.isArray(waFiltNobodyBody.skipped) &&
      waFiltNobodyBody.skipped.length === 0 &&
      waFiltOther.status === 200 && waFiltOtherBody.ok === true &&
      waFiltOtherBody.restored === 1 && waFiltOtherAudit.length === 1 &&
      waFiltOtherAudit[0].after &&
      waFiltOtherAudit[0].after.country === "PY" &&
      waFiltOtherAudit[0].after.path === "service" &&
      waFiltOtherAudit[0].after.account === waFiltBy &&
      waFiltClean.status === 200 && waFiltCleanBody.ok === true &&
      waFiltCleanBody.removed >= 3,
      JSON.stringify([waFiltExistingBody.skipped, waFiltDoneBody.restored,
        waFiltIds, waFiltAgainBody.skipped, waFiltOldDayBody.skipped,
        waFiltNobodyBody.skipped, waFiltOtherBody.restored]).slice(0, 240));

    /* ---- importing the watch list with the optional note column over HTTP:
       a line is country,path or country,path,note; a note follows the owner's
       rules (trimmed to three hundred characters, no @, no REQ-…) and a bad
       note is 400 naming its line, an existing market keeps its note and is
       counted, a two-column line leaves the note empty, and the exported CSV
       with the header country,path,note imports again ---- */
    const wlniHeaders = Object.assign({}, owner,
      { "x-forwarded-for": "198.51.100.80" });
    const wlniAdd = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "add", country: "DE", path: "import" }) });
    const wlniAddBody = dsvBody(wlniAdd) || {};
    const wlniId = String((wlniAddBody.watch && wlniAddBody.watch.id) || "");
    const wlniBy = String((wlniAddBody.watch && wlniAddBody.watch.by) || "");
    const wlniNote = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "note", id: wlniId, note: "old note stays" }) });
    const wlniImport = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "import", text: "country,path,note\n" +
        "DE,import,attempted change\nFR,import,\"  Buyer asks, wait  \"\n" +
        "AE,service,\"Say \"\"hello\"\" twice\"\nIT,service\nES,import,\n" +
        "FR,import,second note\n" }) });
    const wlniImportBody = dsvBody(wlniImport) || {};
    const wlniList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlniListBody = dsvBody(wlniList) || {};
    const wlniRow = function (country, path) {
      return (wlniListBody.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    ok("the note column of the import over HTTP saves a note on a new market with its previous reading, leaves an existing market's note as it is and counts it, and a two-column line leaves the note empty",
      wlniAdd.status === 200 && wlniId.indexOf("WCH-") === 0 &&
      wlniNote.status === 200 && wlniImport.status === 200 &&
      wlniImportBody.ok === true && wlniImportBody.added === 4 &&
      wlniImportBody.existing === 2 &&
      Array.isArray(wlniImportBody.ids) && wlniImportBody.ids.length === 4 &&
      wlniList.status === 200 && wlniListBody.ok === true &&
      wlniListBody.count === 5 &&
      Boolean(wlniRow("DE", "import")) &&
      wlniRow("DE", "import").id === wlniId &&
      wlniRow("DE", "import").note === "old note stays" &&
      Boolean(wlniRow("FR", "import")) &&
      wlniRow("FR", "import").note === "Buyer asks, wait" &&
      wlniRow("FR", "import").previous &&
      Boolean(wlniRow("AE", "service")) &&
      wlniRow("AE", "service").note === "Say \"hello\" twice" &&
      wlniRow("AE", "service").previous &&
      Boolean(wlniRow("IT", "service")) &&
      wlniRow("IT", "service").note === "" &&
      wlniRow("IT", "service").previous &&
      Boolean(wlniRow("ES", "import")) && wlniRow("ES", "import").note === "",
      JSON.stringify([wlniImport.status, wlniImportBody.added,
        wlniImportBody.existing, wlniRow("FR", "import")]).slice(0, 240));

    const wlniBadLong = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "import", text: "country,path,note\n" +
        "PT,import," + "x".repeat(301) + "\n" }) });
    const wlniBadLongBody = dsvBody(wlniBadLong) || {};
    const wlniBadEmail = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "import", text: "country,path,note\n" +
        "PT,import,fine note\nGR,import,someone@example.com\n" }) });
    const wlniBadEmailBody = dsvBody(wlniBadEmail) || {};
    const wlniBadReq = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "import", text: "country,path,note\n" +
        "PT,import,fine note\nRO,import,see REQ-123 and follow\n" }) });
    const wlniBadReqBody = dsvBody(wlniBadReq) || {};
    const wlniAfterBad = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlniAfterBadBody = dsvBody(wlniAfterBad) || {};
    ok("an import with a note that is too long, has an email or a case id is 400 with the line number and imports nothing",
      wlniBadLong.status === 400 && wlniBadLongBody.line === 2 &&
      String(wlniBadLongBody.error || "").indexOf("line 2") >= 0 &&
      wlniBadEmail.status === 400 && wlniBadEmailBody.line === 3 &&
      String(wlniBadEmailBody.error || "").indexOf("line 3") >= 0 &&
      wlniBadReq.status === 400 && wlniBadReqBody.line === 3 &&
      String(wlniBadReqBody.error || "").indexOf("line 3") >= 0 &&
      wlniAfterBad.status === 200 && wlniAfterBadBody.ok === true &&
      wlniAfterBadBody.count === 5 &&
      !(wlniAfterBadBody.watches || []).some(function (one) {
        return one && (one.country === "PT" || one.country === "GR" ||
          one.country === "RO");
      }),
      JSON.stringify([wlniBadLong.status, wlniBadLongBody.line,
        wlniBadEmail.status, wlniBadEmailBody.line, wlniBadReq.status,
        wlniBadReqBody.line, wlniAfterBadBody.count]).slice(0, 240));

    const wlniCsv = await askC("/api/watchlist?format=csv",
      { headers: { cookie: cookie } });
    const wlniClear = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "clear", accountId: wlniBy,
        reason: "the note import check is done" }) });
    const wlniClearBody = dsvBody(wlniClear) || {};
    const wlniAgain = await askC("/api/watchlist", { method: "POST",
      headers: wlniHeaders,
      body: JSON.stringify({ action: "import", text: wlniCsv.text }) });
    const wlniAgainBody = dsvBody(wlniAgain) || {};
    const wlniBack = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wlniBackBody = dsvBody(wlniBack) || {};
    const wlniBackRow = function (country, path) {
      return (wlniBackBody.watches || []).filter(function (one) {
        return one && one.country === country && one.path === path;
      })[0] || null;
    };
    ok("the exported CSV with the header country,path,note and its quoted notes imports again over HTTP with every note restored",
      wlniCsv.status === 200 && String(wlniCsv.headers.get("x-irx-rows") || "") === "5" &&
      wlniCsv.text.indexOf("country,path,note") === 0 &&
      wlniCsv.text.indexOf('FR,import,"Buyer asks, wait"') >= 0 &&
      wlniCsv.text.indexOf('AE,service,"Say ""hello"" twice"') >= 0 &&
      wlniClear.status === 200 && wlniClearBody.removed === 5 &&
      wlniAgain.status === 200 && wlniAgainBody.ok === true &&
      wlniAgainBody.added === 5 && wlniAgainBody.existing === 0 &&
      wlniBack.status === 200 && wlniBackBody.ok === true &&
      wlniBackBody.count === 5 &&
      wlniBackRow("DE", "import") && wlniBackRow("DE", "import").note === "old note stays" &&
      wlniBackRow("FR", "import") && wlniBackRow("FR", "import").note === "Buyer asks, wait" &&
      wlniBackRow("AE", "service") &&
      wlniBackRow("AE", "service").note === "Say \"hello\" twice" &&
      wlniBackRow("IT", "service") && wlniBackRow("IT", "service").note === "" &&
      wlniBackRow("ES", "import") && wlniBackRow("ES", "import").note === "",
      JSON.stringify([wlniCsv.status, wlniClearBody.removed,
        wlniAgainBody.added, wlniAgainBody.existing,
        wlniBackBody.count]).slice(0, 240));
    await askC("/api/watchlist", { method: "POST", headers: wlniHeaders,
      body: JSON.stringify({ action: "clear", accountId: wlniBy,
        reason: "the note import check is done" }) });

    const lead = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "supplier", company: "Anadolu Nuts",
        country: "TR", product: "Pistachio kernels", source: "a public trade directory",
        evidence: "the directory page" }) });
    let leadId = "";
    try { leadId = String(JSON.parse(lead.text).lead.id || ""); } catch (err) {}
    ok("a lead is discovered with its source", lead.status === 200 &&
      leadId.indexOf("LEAD-") === 0, lead.text.slice(0, 140));
    ok("the same company is not discovered as a second lead over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Anadolu Nuts", country: "TR",
          source: "another public directory", evidence: "a second page" }) })).status === 409);
    ok("a lead with no source is refused", (await askC("/api/acquisition", { method: "POST",
      headers: owner, body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "No Source Co", country: "TR", source: "" }) })).status === 400);
    ok("a manual record with no evidence is refused", (await askC("/api/acquisition",
      { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "No Evidence Co", country: "TR", source: "a directory" }) })).status === 400);
    const reviewed = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: leadId }) });
    ok("a person reviews the lead", reviewed.status === 200 &&
      reviewed.text.indexOf('"status":"reviewed"') >= 0, reviewed.text.slice(0, 120));
    const promoted = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "promote", id: leadId }) });
    let newParty = "";
    try { newParty = String(JSON.parse(promoted.text).party.id || ""); } catch (err) {}
    ok("the reviewed lead becomes a party record, registered and unverified",
      promoted.status === 200 && newParty.indexOf("SUP-") === 0 &&
      promoted.text.indexOf('"status":"registered"') >= 0, promoted.text.slice(0, 180));
    const leads = await askC("/api/acquisition", { headers: { cookie: cookie } });
    ok("the promoted lead keeps its history and the party's id",
      leads.status === 200 && leads.text.indexOf(newParty) >= 0 &&
      leads.text.indexOf('"status":"promoted"') >= 0);

    /* A discovered buyer lead promoted with a request: the new company is linked
       to the case it was discovered for, and an unknown request leaves no party. */
    const buyerLead = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "buyer", company: "Nordhandel GmbH",
        country: "DE", product: "Pistachio kernels", source: "the buyer's public inquiry",
        evidence: "the inquiry page" }) });
    let buyerLeadId = "";
    try { buyerLeadId = String(JSON.parse(buyerLead.text).lead.id || ""); } catch (err) {}
    await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: buyerLeadId }) });
    const badPromote = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "promote", id: buyerLeadId,
        requestId: "REQ-NOT-THERE" }) });
    ok("a promotion naming an unknown request makes no party",
      badPromote.status === 404, "status " + badPromote.status);
    const buyerPromote = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "promote", id: buyerLeadId, requestId: caseId }) });
    ok("a promoted buyer lead is linked to the request it was discovered for",
      buyerPromote.status === 200 && buyerPromote.text.indexOf(caseId) >= 0 &&
      buyerPromote.text.indexOf('"kind":"buyer"') >= 0, buyerPromote.text.slice(0, 200));

    /* ---- OD-18 over HTTP: the check before a registration, a probable
       duplicate sent to the manager's review, the decision, the categories,
       the scope, the validation and the representative's activity ---- */
    const checked = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "check", company: "Rafsanjan Union",
        country: "AE" }) });
    ok("the check before a registration names a probable duplicate over HTTP",
      checked.status === 200 && checked.text.indexOf('"state":"probable"') >= 0,
      checked.text.slice(0, 160));
    const waitLead = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Rafsanjan Union", country: "AE", source: "a public directory",
        evidence: "the directory page" }) });
    let waitReview = "";
    try { waitReview = String(JSON.parse(waitLead.text).review.id || ""); } catch (err) {}
    ok("a probable duplicate waits for the manager's review over HTTP",
      waitLead.status === 202 && waitReview.indexOf("REVIEW-") === 0 &&
      waitLead.text.indexOf('"ok":false') >= 0,
      "status " + waitLead.status + " " + waitLead.text.slice(0, 140));
    ok("only the manager or the owner decides a review over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "decide", id: waitReview,
          decision: "approved" }) })).status === 403);
    const decided = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "decide", id: waitReview, decision: "approved" }) });
    ok("the owner approves the review", decided.status === 200 &&
      decided.text.indexOf('"status":"approved"') >= 0, decided.text.slice(0, 160));
    const byDecision = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Rafsanjan Union", country: "AE", source: "a public directory",
        evidence: "the directory page", reviewId: waitReview, category: "forwarder" }) });
    let decidedLeadId = "";
    try { decidedLeadId = String(JSON.parse(byDecision.text).lead.id || ""); } catch (err) {}
    ok("the approved review registers the lead, with its category",
      byDecision.status === 200 && decidedLeadId.indexOf("LEAD-") === 0 &&
      byDecision.text.indexOf('"category":"forwarder"') >= 0, byDecision.text.slice(0, 160));
    ok("a used review registers no second record",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Rafsanjan Union", country: "AE", source: "a directory",
          evidence: "the directory page", reviewId: waitReview }) })).status === 404);
    ok("the owner adds a category over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "category", key: "rail_operator",
          group: "transport", en: "Rail operator", fa: "اپراتور ریلی" }) })).status === 200);
    const acqAll = await askC("/api/acquisition", { headers: { cookie: cookie } });
    ok("the list carries the manager's category and the review",
      acqAll.status === 200 && acqAll.text.indexOf('"key":"rail_operator"') >= 0 &&
      acqAll.text.indexOf('"builtin":false') >= 0 && acqAll.text.indexOf(waitReview) >= 0,
      acqAll.text.slice(0, 140));
    ok("the owner sets a scope over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "scope", name: "Iran to Europe",
          countries: ["IR", "DE"], categories: ["buyer", "rail_operator"] }) })).status === 200);
    const actHttp = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "activity", partyId: partyId, repId: aiRepId,
        note: "A second warehouse in Hamburg", source: "the company's news page" }) });
    ok("an activity about a company in the registry is recorded, not an attribution",
      actHttp.status === 200 && actHttp.text.indexOf("no commission") >= 0,
      actHttp.text.slice(0, 140));
    const flaggedHttp = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "validate", id: decidedLeadId,
        status: "flagged", note: "the source page is old" }) });
    ok("the owner flags an old source over HTTP", flaggedHttp.status === 200 &&
      flaggedHttp.text.indexOf('"status":"flagged"') >= 0,
      flaggedHttp.text.slice(0, 160));
    const acqAfter = await askC("/api/acquisition", { headers: { cookie: cookie } });
    ok("the list carries the scope and the activity",
      acqAfter.status === 200 && acqAfter.text.indexOf("Iran to Europe") >= 0 &&
      acqAfter.text.indexOf("A second warehouse in Hamburg") >= 0,
      acqAfter.text.slice(0, 140));

    /* ---- OD-19 over HTTP: the register of discovery sources, the owner's
       approval, the page on the source's domain, the fetch reports, the
       pause and resume, the recheck and the old records ---- */
    const srcList = await askC("/api/acquisition?sources=1", { headers: { cookie: cookie } });
    ok("the owner reads the source register over HTTP, every source proposed",
      srcList.status === 200 && srcList.text.indexOf('"id":"wikidata"') >= 0 &&
      srcList.text.indexOf('"status":"proposed"') >= 0 &&
      srcList.text.indexOf('"needsOwnerApproval":true') >= 0 &&
      srcList.text.indexOf('"needsOwnerApproval":false') >= 0, srcList.text.slice(0, 160));
    ok("a scoped account reads the sources but adds none over HTTP",
      (await askC("/api/acquisition?sources=1", { headers: { cookie: salesCookie } })).status === 200 &&
      (await askC("/api/acquisition", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "source", key: "local_chamber", name: "Chamber",
          domain: "chamber.example", groups: ["trade"], access: "free_open" }) })).status === 403);
    const srcSaved = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "source", key: "local_chamber",
        name: "Isfahan Chamber of Commerce", domain: "chamber.example",
        countries: ["IR"], groups: ["trade", "service"], access: "free_open" }) });
    ok("the owner adds a discovery source to the register over HTTP",
      srcSaved.status === 200 && srcSaved.text.indexOf('"builtin":false') >= 0 &&
      srcSaved.text.indexOf('"status":"proposed"') >= 0, srcSaved.text.slice(0, 160));
    ok("a source that is not approved registers no lead over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Chamber Steel Co", country: "IR", sourceId: "local_chamber",
          sourceUrl: "https://chamber.example/members/steel",
          evidence: "the directory entry" }) })).status === 403);
    ok("only the owner approves a source over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "source-approve", id: "local_chamber",
          decision: "approved" }) })).status === 403);
    const srcApproved = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "source-approve", id: "local_chamber",
        decision: "approved" }) });
    ok("the owner approves the source over HTTP",
      srcApproved.status === 200 && srcApproved.text.indexOf('"status":"approved"') >= 0,
      srcApproved.text.slice(0, 140));
    ok("a page outside the domain of an approved source is refused over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Chamber Steel Co", country: "IR", sourceId: "local_chamber",
          sourceUrl: "https://elsewhere.example/page",
          evidence: "a page" }) })).status === 400);
    ok("a page URL carrying sign-in is refused over HTTP, not quietly cleaned",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Sign In Page Co", country: "IR", sourceId: "local_chamber",
          sourceUrl: "https://user:pass@chamber.example/private",
          evidence: "a page" }) })).status === 400);
    const srcLead = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Chamber Steel Co", country: "IR", sourceId: "local_chamber",
        sourceUrl: "https://chamber.example/members/steel",
        evidence: "the directory entry" }) });
    let srcLeadId = "";
    try { srcLeadId = String(JSON.parse(srcLead.text).lead.id || ""); } catch (err) {}
    ok("a discovery from the approved source keeps its source, page and evidence over HTTP",
      srcLead.status === 200 && srcLeadId.indexOf("LEAD-") === 0 &&
      srcLead.text.indexOf('"sourceId":"local_chamber"') >= 0 &&
      srcLead.text.indexOf("the directory entry") >= 0, srcLead.text.slice(0, 180));
    const srcReport = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "source-report", id: "local_chamber", ok: false,
        code: "403", note: "the site refused the robot" }) });
    ok("a failed fetch is reported over HTTP with its code",
      srcReport.status === 200 && srcReport.text.indexOf('"errorCount":1') >= 0 &&
      srcReport.text.indexOf("403") >= 0, srcReport.text.slice(0, 160));
    const srcPaused = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "source-state", id: "local_chamber",
        decision: "paused", reason: "the robots file refused the robot" }) });
    ok("the owner pauses the source over HTTP and resumes it",
      srcPaused.status === 200 && srcPaused.text.indexOf('"status":"paused"') >= 0 &&
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "source-state", id: "local_chamber",
          decision: "resumed" }) })).text.indexOf('"status":"approved"') >= 0,
      srcPaused.text.slice(0, 140));
    /* ---- OD-19, round 32: a manual entry is not a source discovery, a
       recheck is a real fetch, and the statistics count only a record from
       a source approved now ---- */
    const manualLead = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "supplier",
        company: "Manual Entry Co", country: "OM", source: "the association's public list",
        evidence: "the list page", registeredBy: "ai" }) });
    let manualLeadId = "";
    try { manualLeadId = String(JSON.parse(manualLead.text).lead.id || ""); } catch (err) {}
    ok("a manual entry is no AI discovery and no representative's introduction over HTTP",
      manualLead.status === 200 && manualLeadId.indexOf("LEAD-") === 0 &&
      manualLead.text.indexOf('"origin":"manual"') >= 0 &&
      manualLead.text.indexOf('"registeredBy":"manual"') >= 0 &&
      manualLead.text.indexOf('"sourceId":""') >= 0, manualLead.text.slice(0, 200));
    ok("a manual record cannot claim the source origin over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Claimed Source Co", country: "OM", source: "a directory",
          evidence: "a page", origin: "source" }) })).status === 400);
    ok("a source discovery cannot name another source in its text over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "discover", kind: "supplier",
          company: "Chamber Steel Co", country: "IR", sourceId: "local_chamber",
          source: "GLEIF LEI records", sourceUrl: "https://chamber.example/members/steel",
          evidence: "the directory entry" }) })).status === 400);
    const srcRecheck = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "recheck", id: srcLeadId,
        sourceUrl: "https://members.chamber.example/steel" }) });
    ok("a recheck refuses a name that is not public before any request, not a check",
      srcRecheck.status === 200 && srcRecheck.text.indexOf('"checked":false') >= 0 &&
      (srcRecheck.text.indexOf('"result":"unavailable"') >= 0 ||
        srcRecheck.text.indexOf('"result":"timeout"') >= 0 ||
        srcRecheck.text.indexOf('"result":"blocked"') >= 0) &&
      srcRecheck.text.indexOf('"status":"unverified"') >= 0 &&
      srcRecheck.text.indexOf('"status":"discovered"') >= 0 &&
      srcRecheck.text.indexOf("s3cr3t") === -1, srcRecheck.text.slice(0, 240));
    ok("a second fetch of the source in the minimum interval is refused over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "recheck", id: srcLeadId }) })).status === 429);
    ok("a recheck of a manual record is refused over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "recheck", id: manualLeadId }) })).status === 400);
    ok("a scoped account runs no recheck over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "recheck", id: srcLeadId }) })).status === 403);
    ok("a scoped account runs no prepared candidate test over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "probe", sourceId: "local_chamber",
          name: "Chamber" }) })).status === 403);
    ok("the prepared test of a source the owner has not approved is refused over HTTP",
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "probe", sourceId: "wikidata",
          name: "Maersk" }) })).status === 403);
    const srcPaused2 = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "source-state", id: "local_chamber",
        decision: "paused", reason: "a recheck must not fetch a paused source" }) });
    ok("a paused source is not fetched by a recheck over HTTP",
      srcPaused2.status === 200 &&
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "recheck", id: srcLeadId }) })).status === 403 &&
      (await askC("/api/acquisition", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "source-state", id: "local_chamber",
          decision: "resumed" }) })).status === 200, srcPaused2.text.slice(0, 140));
    const srcStale = await askC("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "stale", days: 180,
        now: Date.now() + 200 * 86400000 }) });
    ok("the old records are listed over HTTP for a new check",
      srcStale.status === 200 && srcStale.text.indexOf(srcLeadId) >= 0,
      srcStale.text.slice(0, 140));
    const acqSourcesAfter = await askC("/api/acquisition", { headers: { cookie: cookie } });
    ok("the list carries the sources, the statistics and the origin of each record",
      acqSourcesAfter.status === 200 && acqSourcesAfter.text.indexOf("local_chamber") >= 0 &&
      acqSourcesAfter.text.indexOf('"id":"wikidata"') >= 0 &&
      acqSourcesAfter.text.indexOf('"stats":{"total"') >= 0 &&
      acqSourcesAfter.text.indexOf('"origin":"manual"') >= 0 &&
      acqSourcesAfter.text.indexOf('"origin":"source"') >= 0 &&
      acqSourcesAfter.text.indexOf('"manual":') >= 0,
      acqSourcesAfter.text.slice(0, 200));

    /* ---- the AI usage ledger and the governed assistant over HTTP ---- */
    ok("the AI usage ledger is refused without a session",
      (await askC("/api/ai-usage")).status === 401);
    const spend = await askC("/api/ai-usage", { headers: { cookie: cookie } });
    ok("the owner reads the AI ledger and the ceiling fails closed with no budget set",
      spend.status === 200 && spend.text.indexOf('"budgetMicros":0') >= 0 &&
      spend.text.indexOf('"allowed":false') >= 0, spend.text.slice(0, 160));
    const policyBefore = await askC("/api/policy", { headers: { cookie: cookie } });
    ok("the AI policy is readable as allowed when the owner has set none",
      policyBefore.status === 200 && policyBefore.text.indexOf('"default":true') >= 0 &&
      policyBefore.text.indexOf('"mode":"allowed"') >= 0,
      policyBefore.text.slice(0, 140));
    const policyProhibit = await askC("/api/policy", { method: "POST", headers: owner,
      body: JSON.stringify({ mode: "prohibited", note: "the pilot check" }) });
    const assistantProhibit = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "hello", stage: "meeting" }) });
    const policyLimitedNo = await askC("/api/policy", { method: "POST", headers: owner,
      body: JSON.stringify({ mode: "limited", stages: [] }) });
    const policyBadStage = await askC("/api/policy", { method: "POST", headers: owner,
      body: JSON.stringify({ mode: "limited", stages: ["nowhere"] }) });
    const policyLimited = await askC("/api/policy", { method: "POST", headers: owner,
      body: JSON.stringify({ mode: "limited", stages: ["offer"], note: "offers only" }) });
    const assistantNotStage = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "hello", stage: "meeting" }) });
    const assistantDefaultStage = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "hello" }) });
    const assistantOffer = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "hello", stage: "offer" }) });
    const policyAnon = await askC("/api/policy", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ mode: "allowed" }) });
    const policyBySales = await askC("/api/policy", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ mode: "prohibited", note: "not the owner" }) });
    const policyReadBySales = await askC("/api/policy", { headers: { cookie: salesCookie } });
    ok("only the owner sets the AI policy: the change needs the session, a scoped account reads it and is refused the write",
      policyAnon.status === 401 && policyBySales.status === 403 &&
      policyBySales.text.indexOf('"permission":"policy:owner"') >= 0 &&
      policyReadBySales.status === 200 &&
      policyReadBySales.text.indexOf('"mode":"limited"') >= 0 &&
      policyReadBySales.text.indexOf('"note":"offers only"') >= 0,
      JSON.stringify([policyAnon.status, policyBySales.status,
        policyReadBySales.status]).slice(0, 200));
    const policyAllowed = await askC("/api/policy", { method: "POST", headers: owner,
      body: JSON.stringify({ mode: "allowed", note: "all stages" }) });
    const assistantAllowed = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "hello", stage: "meeting" }) });
    ok("the owner's AI policy allows, limits by stage or prohibits the assistant",
      policyProhibit.status === 200 && policyProhibit.text.indexOf('"mode":"prohibited"') >= 0 &&
      assistantProhibit.status === 403 && policyLimitedNo.status === 400 &&
      policyBadStage.status === 400 && policyLimited.status === 200 &&
      assistantNotStage.status === 403 && assistantDefaultStage.status === 403 &&
      assistantOffer.status === 200 && policyAllowed.status === 200 &&
      assistantAllowed.status === 200,
      JSON.stringify([policyProhibit.status, assistantProhibit.status, policyLimitedNo.status,
        policyBadStage.status, assistantNotStage.status, assistantDefaultStage.status,
        assistantOffer.status, assistantAllowed.status]).slice(0, 200));
    const assistantCall = await askC("/api/assistant", { method: "POST", headers: owner,
      body: JSON.stringify({ text: "What is the pipeline worth?" }) });
    ok("with no model key set the assistant answers from the prepared templates",
      assistantCall.status === 200 && assistantCall.text.indexOf('"ok":true') >= 0,
      "status " + assistantCall.status + " " + assistantCall.text.slice(0, 120));

    /* ---- the logistics register over HTTP ---- */
    const ship = await askC("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: true }) });
    let shipId = "";
    try { shipId = String(JSON.parse(ship.text).shipment.id || ""); } catch (err) {}
    ok("a shipment is booked for the deal and labelled simulated", ship.status === 200 &&
      shipId.indexOf("SHP-") === 0 && ship.text.indexOf('"onlySimulated":true') >= 0,
      ship.text.slice(0, 140));
    ok("a shipment event without its label is refused",
      (await askC("/api/logistics", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "event", id: shipId, code: "in_transit" }) })).status === 400);
    const moved = await askC("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "event", id: shipId, code: "in_transit",
        simulated: false }) });
    ok("a recorded event moves the shipment and is counted apart",
      moved.status === 200 && moved.text.indexOf('"status":"in_transit"') >= 0 &&
      moved.text.indexOf('"recordedEvents":1') >= 0, moved.text.slice(0, 160));
    const shipped = await askC("/api/logistics?deal=DEAL-000005", { headers: { cookie: cookie } });
    ok("the deal's shipments are read back", shipped.status === 200 &&
      shipped.text.indexOf(shipId) >= 0);
    ok("no shipment is read without a session",
      (await askC("/api/logistics?deal=DEAL-000005")).status === 401);

    /* ---- the support centre over HTTP ---- */
    /* A second account with the same display name is a different person: the
       ticket belongs to the account id, not to the name on the screen. */
    const twinInvite = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Sara Sales",
        email: "sara.twin@example.com", role: "sales" }) });
    let twinToken = "";
    try { twinToken = String(JSON.parse(twinInvite.text).token || ""); } catch (err) {}
    await askC("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: twinToken, password: "twin-check-9" }) });
    const twinLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "sara.twin@example.com", password: "twin-check-9" }) });
    const twinCookie = String(twinLogin.headers.get("set-cookie") || "").split(";")[0];
    const twinHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: twinCookie };
    /* A second owner is its own account: it reads every ticket by records:all as
       the first owner does, but a ticket it opens carries its own account id,
       never the first owner's USR-OWNER. */
    const ownerTwoInvite = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Second Owner",
        email: "owner.two@example.com", role: "owner" }) });
    let ownerTwoToken = "";
    try { ownerTwoToken = String(JSON.parse(ownerTwoInvite.text).token || ""); } catch (err) {}
    const ownerTwoFirst = await askC("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: ownerTwoToken, password: "second-owner-9" }) });
    let ownerTwoSecret = "";
    try { ownerTwoSecret = String(JSON.parse(ownerTwoFirst.text).secret || ""); } catch (err) {}
    const ownerTwoDone = await askC("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: ownerTwoToken, password: "second-owner-9",
        mfaSecret: ownerTwoSecret, code: mfa.code(ownerTwoSecret, Date.now()) }) });
    const ownerTwoLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "owner.two@example.com", password: "second-owner-9",
        code: mfa.code(ownerTwoSecret, Date.now()) }) });
    const ownerTwo = (function (out) {
      try { return JSON.parse(out.text) || {}; } catch (err) { return {}; }
    })(ownerTwoLogin);
    const ownerTwoId = String((ownerTwo.account && ownerTwo.account.id) || "");
    const ownerTwoCookie = String(ownerTwoLogin.headers.get("set-cookie") || "").split(";")[0];
    const ownerTwoHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerTwoCookie };
    ok("a second owner account is active with its own authenticator and its own id",
      ownerTwoInvite.status === 200 && ownerTwoFirst.status === 428 &&
      ownerTwoDone.status === 200 && ownerTwoLogin.status === 200 &&
      ownerTwo.role === "owner" &&
      ownerTwoId.indexOf("USR-") === 0 && ownerTwoId !== "USR-OWNER",
      "status " + ownerTwoLogin.status + " " + ownerTwoLogin.text.slice(0, 120));
    /* A trade account at the stage gate: its role may write a cost but, at the
       invoice's stage, only the owner voids. The accept route shares one hourly
       allowance of ten calls with the assistant, so this account proves its
       authenticator from its own address: the calls of the accounts before it
       keep their allowance. */
    const tradeHead = { "content-type": "application/json",
      "x-forwarded-for": "203.0.113.61" };
    const tradeInvite = await askC("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Tara Trade",
        email: "tara.trade@example.com", role: "trade" }) });
    let tradeToken = "";
    try { tradeToken = String(JSON.parse(tradeInvite.text).token || ""); } catch (err) {}
    const tradeFirst = await askC("/api/accounts/accept", { method: "POST",
      headers: tradeHead,
      body: JSON.stringify({ token: tradeToken, password: "trade-check-9" }) });
    let tradeSecret = "";
    try { tradeSecret = String(JSON.parse(tradeFirst.text).secret || ""); } catch (err) {}
    await askC("/api/accounts/accept", { method: "POST",
      headers: tradeHead,
      body: JSON.stringify({ token: tradeToken, password: "trade-check-9",
        mfaSecret: tradeSecret, code: mfa.code(tradeSecret, Date.now()) }) });
    const tradeLogin = await askC("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1",
        "x-forwarded-for": "203.0.113.61" },
      body: JSON.stringify({ email: "tara.trade@example.com", password: "trade-check-9",
        code: mfa.code(tradeSecret, Date.now()) }) });
    const tradeCookie = String(tradeLogin.headers.get("set-cookie") || "").split(";")[0];
    const tradeHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: tradeCookie };
    ok("a trade account is active for the stage gate",
      tradeInvite.status === 200 && tradeFirst.status === 428 && tradeLogin.status === 200 &&
      Boolean(tradeCookie), "status " + tradeLogin.status);
    const tck = await askC("/api/tickets", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "create", subject: "Question on a request",
        message: "When is the quote expected?" }) });
    let ticketId = "";
    try { ticketId = String(JSON.parse(tck.text).ticket.id || ""); } catch (err) {}
    ok("a signed-in account opens its own support ticket", tck.status === 200 &&
      ticketId.indexOf("TCK-") === 0 && tck.text.indexOf('"status":"open"') >= 0,
      tck.text.slice(0, 140));
    ok("a ticket records the account id, not the display name, as its owner",
      tck.status === 200 && tck.text.indexOf('"byId":"USR-') >= 0 &&
      tck.text.indexOf('"byId":"Sara Sales"') === -1, tck.text.slice(0, 200));
    const ownTickets = await askC("/api/tickets", { headers: { cookie: salesCookie } });
    ok("the account reads its ticket", ownTickets.status === 200 &&
      ownTickets.text.indexOf(ticketId) >= 0);
    ok("closing a ticket needs its reason",
      (await askC("/api/tickets", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "close", id: ticketId, reason: "" }) })).status === 400);
    ok("no ticket is read without a session", (await askC("/api/tickets")).status === 401);
    const ownerTwoTicket = await askC("/api/tickets", { method: "POST",
      headers: ownerTwoHeaders, body: JSON.stringify({ action: "create",
        subject: "Second owner ticket", message: "The second owner opens its own ticket." }) });
    let ownerTwoTicketId = "";
    try {
      ownerTwoTicketId = String((JSON.parse(ownerTwoTicket.text).ticket || {}).id || "");
    } catch (err) {}
    const salesAfter = await askC("/api/tickets", { headers: { cookie: salesCookie } });
    ok("a second owner's ticket carries its own id and stays out of a scoped account's list",
      ownerTwoTicket.status === 200 && ownerTwoTicketId.indexOf("TCK-") === 0 &&
      ownerTwoTicket.text.indexOf('"byId":"' + ownerTwoId + '"') >= 0 &&
      ownerTwoTicket.text.indexOf('"byId":"USR-OWNER"') === -1 &&
      salesAfter.status === 200 && salesAfter.text.indexOf(ticketId) >= 0 &&
      salesAfter.text.indexOf(ownerTwoTicketId) === -1,
      ownerTwoTicket.text.slice(0, 160) + " | " + salesAfter.text.slice(0, 100));
    const ownerTwoList = await askC("/api/tickets", { headers: { cookie: ownerTwoCookie } });
    const ownerTwoReply = await askC("/api/tickets", { method: "POST",
      headers: ownerTwoHeaders, body: JSON.stringify({ action: "reply", id: ticketId,
        message: "Another owner answers." }) });
    let ownerTwoReplyBody = {};
    try { ownerTwoReplyBody = JSON.parse(ownerTwoReply.text) || {}; } catch (err) {}
    ok("a second owner reads and answers another account's ticket by records:all",
      ownerTwoList.status === 200 && ownerTwoList.text.indexOf(ticketId) >= 0 &&
      ownerTwoList.text.indexOf(ownerTwoTicketId) >= 0 &&
      ownerTwoReply.status === 200 && ownerTwoReplyBody.ticket &&
      ownerTwoReplyBody.ticket.status === "answered", ownerTwoReply.text.slice(0, 160));
    const ownerCloseTwo = await askC("/api/tickets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "close", id: ownerTwoTicketId,
        reason: "closed by the first owner" }) });
    let ownerCloseTwoBody = {};
    try { ownerCloseTwoBody = JSON.parse(ownerCloseTwo.text) || {}; } catch (err) {}
    ok("the first owner closes the second owner's ticket by records:all",
      ownerCloseTwo.status === 200 && ownerCloseTwoBody.ticket &&
      ownerCloseTwoBody.ticket.status === "closed" &&
      ownerCloseTwoBody.ticket.closeReason === "closed by the first owner",
      ownerCloseTwo.text.slice(0, 160));

    /* ---- the daily digest queue pass for one account over HTTP: a market
       watched by a second account and a market of the first owner both have
       a new case on a fresh day; POST /api/watch-daily with the account
       trimmed queues only that account's WATCHDAY row and limits the answer's
       accounts, markets and notifications to it, an unknown account answers
       200 with queued 0, the day's key and the watch.daily audit line stay,
       and the other account is not queued until its own pass ---- */
    const wnOneDay = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const wnOneHeaders = Object.assign({}, ownerTwoHeaders,
      { "x-forwarded-for": "198.51.100.76" });
    const wnOneStart = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wnOneStartBody = dsvBody(wnOneStart) || {};
    const wnOneTaken = {};
    (wnOneStartBody.watches || []).forEach(function (one) {
      if (one) wnOneTaken[String(one.country) + "/" + String(one.path)] = true;
    });
    const wnOnePairs = [];
    ["QA", "BH", "KW", "JO", "EG", "MA", "TN", "DZ"].forEach(function (cc) {
      ["service", "domestic", "export", "import"].forEach(function (pp) {
        wnOnePairs.push({ country: cc, path: pp });
      });
    });
    const wnOneFree = wnOnePairs.filter(function (one) {
      return !wnOneTaken[one.country + "/" + one.path];
    });
    let wnOneWatch = null;
    let wnOneMarket = wnOneFree[0] || null;
    for (let wnOneI = 0; wnOneI < wnOneFree.length && wnOneI < 4; wnOneI += 1) {
      const wnOneAdd = await askC("/api/watchlist", { method: "POST",
        headers: wnOneHeaders,
        body: JSON.stringify({ action: "add", country: wnOneFree[wnOneI].country,
          path: wnOneFree[wnOneI].path }) });
      const wnOneAddBody = dsvBody(wnOneAdd) || {};
      if (wnOneAdd.status === 200 && wnOneAddBody.watch) {
        wnOneWatch = wnOneAddBody.watch;
        wnOneMarket = wnOneFree[wnOneI];
        break;
      }
    }
    let wnOneOther = (wnOneStartBody.watches || []).filter(function (one) {
      return one && one.by !== ownerTwoId;
    })[0] || null;
    let wnOneAddedOtherId = "";
    if (!wnOneOther) {
      for (let wnOneJ = 5; wnOneJ < wnOneFree.length && wnOneJ < 9; wnOneJ += 1) {
        const wnOneOtherAdd = await askC("/api/watchlist", { method: "POST",
          headers: owner,
          body: JSON.stringify({ action: "add", country: wnOneFree[wnOneJ].country,
            path: wnOneFree[wnOneJ].path }) });
        const wnOneOtherBody = dsvBody(wnOneOtherAdd) || {};
        if (wnOneOtherAdd.status === 200 && wnOneOtherBody.watch) {
          wnOneOther = wnOneOtherBody.watch;
          wnOneAddedOtherId = String(wnOneOtherBody.watch.id || "");
          break;
        }
      }
    }
    const wnOneOtherCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: wnOneOther && wnOneOther.path, destCountry: wnOneOther && wnOneOther.country }) });
    const wnOneNewCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: wnOneMarket && wnOneMarket.path,
        destCountry: wnOneMarket && wnOneMarket.country }) });
    let wnOneCaseId = "";
    try { wnOneCaseId = String(JSON.parse(wnOneNewCase.text).id || ""); } catch (err) {}
    const wnOnePlan = await askC("/api/watch-daily?day=" + wnOneDay,
      { headers: { cookie: cookie } });
    const wnOnePlanBody = dsvBody(wnOnePlan) || {};
    const wnOnePlanRows = Array.isArray(wnOnePlanBody.rows) ? wnOnePlanBody.rows : [];
    const wnOneOtherAccount = String((wnOneOther && wnOneOther.by) || "owner");
    const wnOnePlanOther = wnOnePlanRows.filter(function (one) {
      return one && one.accountId === wnOneOtherAccount;
    })[0] || null;
    const wnOnePlanMine = wnOnePlanRows.filter(function (one) {
      return one && one.accountId === ownerTwoId;
    })[0] || null;
    const wnOneRun = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnOneDay, account: "  " + ownerTwoId + "  " }) });
    const wnOneRan = dsvBody(wnOneRun) || {};
    const wnOneNotes = Array.isArray(wnOneRan.notifications) ? wnOneRan.notifications : [];
    const wnOneMade = wnOneNotes[0] || null;
    const wnOneOutbox = await askC("/api/outbox?limit=200", { headers: { cookie: cookie } });
    const wnOneOutboxBody = dsvBody(wnOneOutbox) || {};
    const wnOneDayRows = (wnOneOutboxBody.rows || []).filter(function (one) {
      return one && String(one.body || "").indexOf("for the day " + wnOneDay) >= 0;
    });
    const wnOneAudit = await askC("/api/audit?limit=200", { headers: { cookie: cookie } });
    const wnOneTrail = (dsvBody(wnOneAudit) || {}).trail || [];
    const wnOneAuditRow = wnOneTrail.filter(function (one) {
      return one && one.action === "watch.daily" &&
        one.recordId === (wnOneMade && wnOneMade.outboxId);
    })[0] || null;
    const wnOneOtherAfter = await askC("/api/watch-daily?day=" + wnOneDay +
      "&account=" + encodeURIComponent(wnOneOtherAccount),
      { headers: { cookie: cookie } });
    const wnOneOtherAfterBody = dsvBody(wnOneOtherAfter) || {};
    const wnOneOtherAfterRow = (wnOneOtherAfterBody.rows || []).filter(function (one) {
      return one && one.accountId === wnOneOtherAccount;
    })[0] || null;
    ok("the daily digest POST filtered by account queues only that account's WATCHDAY row with the day's key, limits the answer's accounts, markets and notifications to it, leaves the other account unqueued, writes the watch.daily audit line and carries no contact or case id",
      wnOneWatch && wnOneWatch.id && wnOneWatch.by === ownerTwoId &&
      wnOneMarket && wnOneOther && wnOneOtherCase.status === 200 &&
      wnOneNewCase.status === 200 && wnOneCaseId.length > 0 &&
      wnOneOtherAccount.length > 0 && wnOneOtherAccount !== ownerTwoId &&
      wnOnePlan.status === 200 && Boolean(wnOnePlanMine) &&
      wnOnePlanMine.queued === false && Boolean(wnOnePlanOther) &&
      wnOnePlanOther.queued === false &&
      wnOneRun.status === 200 && wnOneRan.ok === true &&
      wnOneRan.day === wnOneDay && wnOneRan.queued === 1 &&
      wnOneRan.accounts === 1 && wnOneRan.markets === 1 &&
      wnOneNotes.length === 1 && Boolean(wnOneMade) &&
      wnOneMade.accountId === ownerTwoId &&
      wnOneMade.key === "WATCHDAY:" + wnOneDay + ":" + ownerTwoId &&
      wnOneMade.day === wnOneDay && wnOneMade.markets.length === 1 &&
      String(wnOneMade.outboxId || "").indexOf("OUT-") === 0 &&
      wnOneRan.counts && wnOneRan.counts.accounts === 1 &&
      wnOneRan.counts.markets === 1 &&
      wnOneRun.text.indexOf("@") === -1 &&
      wnOneRun.text.indexOf("REQ-") === -1 &&
      wnOneRun.text.indexOf(wnOneCaseId) === -1 &&
      wnOneDayRows.length === 1 && wnOneDayRows[0].to === ownerTwoId &&
      wnOneDayRows[0].id === wnOneMade.outboxId &&
      wnOneDayRows[0].channel === "internal" &&
      Boolean(wnOneAuditRow) && wnOneAuditRow.table === "outbox" &&
      wnOneAuditRow.source === "watchlist" &&
      wnOneOtherAfter.status === 200 && Boolean(wnOneOtherAfterRow) &&
      wnOneOtherAfterRow.queued === false &&
      (wnOneOtherAfterBody.queuedDigests || []).every(function (one) {
        return one && one.day !== wnOneDay;
      }),
      JSON.stringify([wnOneRun.status, wnOneRan.queued, wnOneRan.accounts,
        wnOneNotes.length, wnOneDayRows.length,
        wnOneOtherAfterRow && wnOneOtherAfterRow.queued,
        wnOneAuditRow && wnOneAuditRow.table, wnOneAuditRow && wnOneAuditRow.source,
        wnOnePlanMine && wnOnePlanMine.queued,
        (wnOneOtherAfterBody.queuedDigests || []).map(function (one) {
          return one && one.day;
        })]).slice(0, 240));
    const wnOneNobody = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnOneDay, account: "  USR-NOBODY  " }) });
    const wnOneNobodyBody = dsvBody(wnOneNobody) || {};
    const wnOneOutboxStill = await askC("/api/outbox?limit=200", { headers: { cookie: cookie } });
    const wnOneOutboxStillBody = dsvBody(wnOneOutboxStill) || {};
    const wnOneStillRows = (wnOneOutboxStillBody.rows || []).filter(function (one) {
      return one && String(one.body || "").indexOf("for the day " + wnOneDay) >= 0;
    });
    const wnOneOtherRun = await askC("/api/watch-daily", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wnOneDay, account: wnOneOtherAccount }) });
    const wnOneOtherRan = dsvBody(wnOneOtherRun) || {};
    const wnOneOtherNotes = Array.isArray(wnOneOtherRan.notifications)
      ? wnOneOtherRan.notifications : [];
    const wnOneOutboxBoth = await askC("/api/outbox?limit=200", { headers: { cookie: cookie } });
    const wnOneOutboxBothBody = dsvBody(wnOneOutboxBoth) || {};
    const wnOneBothRows = (wnOneOutboxBothBody.rows || []).filter(function (one) {
      return one && String(one.body || "").indexOf("for the day " + wnOneDay) >= 0;
    });
    ok("the daily digest POST for an unknown account answers 200 with queued 0 and queues nobody, and a later pass for the other account queues only that account's own row",
      wnOneNobody.status === 200 && wnOneNobodyBody.ok === true &&
      wnOneNobodyBody.day === wnOneDay && wnOneNobodyBody.queued === 0 &&
      wnOneNobodyBody.accounts === 0 && wnOneNobodyBody.markets === 0 &&
      Array.isArray(wnOneNobodyBody.notifications) &&
      wnOneNobodyBody.notifications.length === 0 &&
      Number(wnOneNobodyBody.repeated || 0) === 0 &&
      wnOneStillRows.length === 1 &&
      wnOneOtherRun.status === 200 && wnOneOtherRan.ok === true &&
      wnOneOtherRan.queued >= 1 && wnOneOtherRan.accounts === 1 &&
      wnOneOtherRan.markets >= 1 &&
      wnOneOtherNotes.length === wnOneOtherRan.queued &&
      wnOneOtherNotes.every(function (one) {
        return one && one.accountId === wnOneOtherAccount &&
          one.key === "WATCHDAY:" + wnOneDay + ":" + wnOneOtherAccount;
      }) &&
      wnOneOtherRan.counts && wnOneOtherRan.counts.accounts === 1 &&
      wnOneOtherRun.text.indexOf("@") === -1 &&
      wnOneOtherRun.text.indexOf("REQ-") === -1 &&
      wnOneOtherRun.text.indexOf(wnOneCaseId) === -1 &&
      wnOneBothRows.length === 2 &&
      wnOneBothRows.some(function (one) { return one.to === ownerTwoId; }) &&
      wnOneBothRows.some(function (one) { return one.to === wnOneOtherAccount; }) &&
      wnOneBothRows.filter(function (one) {
        return one.to === ownerTwoId;
      }).length === 1 &&
      wnOneBothRows.filter(function (one) {
        return one.to === wnOneOtherAccount;
      }).length === 1,
      JSON.stringify([wnOneNobody.status, wnOneNobodyBody.queued,
        wnOneOtherRun.status, wnOneOtherRan.queued,
        wnOneOtherNotes.length, wnOneBothRows.length,
        wnOneBothRows.map(function (one) { return one && one.to; }),
        wnOneStillRows.length]).slice(0, 240));
    if (wnOneWatch && wnOneWatch.id) {
      await askC("/api/watchlist", { method: "POST", headers: wnOneHeaders,
        body: JSON.stringify({ action: "remove", id: wnOneWatch.id,
          reason: "the daily queue account check is done" }) });
    }
    if (wnOneAddedOtherId) {
      await askC("/api/watchlist", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "remove", id: wnOneAddedOtherId,
          reason: "the daily queue account check is done" }) });
    }

    /* ---- the weekly digest GET filtered by account over HTTP: two accounts
       with a fresh watched market in a fresh week; the pass queues both
       WATCHWEEK rows; GET with the account trimmed returns only that account's
       plan rows and queued digests, an unknown account answers an empty 200,
       the CSV keeps the same filter and the answer carries no contact or case
       id ---- */
    const wdFDay = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const wdFWeek = wdRules.weekOf(wdFDay);
    const wdFHeaders = Object.assign({}, ownerTwoHeaders,
      { "x-forwarded-for": "198.51.100.74" });
    let wdFWatch = null;
    let wdFMarket = wnOneFree[4] || wnOneFree[0] || null;
    for (let wdFI = 4; wdFI < wnOneFree.length && wdFI < 8; wdFI += 1) {
      const wdFAdd = await askC("/api/watchlist", { method: "POST",
        headers: wdFHeaders,
        body: JSON.stringify({ action: "add", country: wnOneFree[wdFI].country,
          path: wnOneFree[wdFI].path }) });
      const wdFAddBody = dsvBody(wdFAdd) || {};
      if (wdFAdd.status === 200 && wdFAddBody.watch) {
        wdFWatch = wdFAddBody.watch;
        wdFMarket = wnOneFree[wdFI];
        break;
      }
    }
    const wdFList = await askC("/api/watchlist", { headers: { cookie: cookie } });
    const wdFListBody = dsvBody(wdFList) || {};
    let wdFOther = (wdFListBody.watches || []).filter(function (one) {
      return one && one.by !== ownerTwoId;
    })[0] || null;
    let wdFOtherAddedId = "";
    if (!wdFOther) {
      for (let wdFJ = 8; wdFJ < wnOneFree.length && wdFJ < 12; wdFJ += 1) {
        const wdFOtherAdd = await askC("/api/watchlist", { method: "POST",
          headers: owner,
          body: JSON.stringify({ action: "add", country: wnOneFree[wdFJ].country,
            path: wnOneFree[wdFJ].path }) });
        const wdFOtherBody = dsvBody(wdFOtherAdd) || {};
        if (wdFOtherAdd.status === 200 && wdFOtherBody.watch) {
          wdFOther = wdFOtherBody.watch;
          wdFOtherAddedId = String(wdFOtherBody.watch.id || "");
          break;
        }
      }
    }
    const wdFOtherAccount = String((wdFOther && wdFOther.by) || "owner");
    const wdFOtherCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: wdFOther && wdFOther.path,
        destCountry: wdFOther && wdFOther.country }) });
    const wdFCase = await askC("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, unit: "t",
        path: wdFMarket && wdFMarket.path,
        destCountry: wdFMarket && wdFMarket.country }) });
    let wdFCaseId = "";
    try { wdFCaseId = String(JSON.parse(wdFCase.text).id || ""); } catch (err) {}
    const wdFRun = await askC("/api/watch-digest", { method: "POST", headers: owner,
      body: JSON.stringify({ day: wdFDay }) });
    const wdFRan = dsvBody(wdFRun) || {};
    const wdFNotes = Array.isArray(wdFRan.notifications) ? wdFRan.notifications : [];
    const wdFGetMine = await askC("/api/watch-digest?day=" + wdFDay +
      "&account=" + encodeURIComponent("  " + ownerTwoId + "  "),
      { headers: { cookie: cookie } });
    const wdFGetMineBody = dsvBody(wdFGetMine) || {};
    const wdFGetOther = await askC("/api/watch-digest?day=" + wdFDay +
      "&account=" + encodeURIComponent(wdFOtherAccount),
      { headers: { cookie: cookie } });
    const wdFGetOtherBody = dsvBody(wdFGetOther) || {};
    const wdFEmpty = await askC("/api/watch-digest?day=" + wdFDay +
      "&account=USR-NOBODY", { headers: { cookie: cookie } });
    const wdFEmptyBody = dsvBody(wdFEmpty) || {};
    const wdFOtherQueued = (wdFGetOtherBody.queuedDigests || []).filter(function (one) {
      return one && one.accountId === wdFOtherAccount &&
        one.week === wdFWeek;
    })[0] || null;
    ok("the weekly digest GET filtered by account returns only that account's plan rows and queued WATCHWEEK rows, leaves the other account's rows to its own filter and answers an unknown account with an empty 200 and no contact or case id",
      wdFWatch && wdFWatch.id && wdFWatch.by === ownerTwoId &&
      wdFMarket && wdFOther && wdFCase.status === 200 &&
      wdFOtherCase.status === 200 && wdFCaseId.length > 0 &&
      wdFOtherAccount.length > 0 && wdFOtherAccount !== ownerTwoId &&
      wdFRun.status === 200 && wdFRan.ok === true &&
      wdFRan.week === wdFWeek && wdFRan.queued >= 2 &&
      wdFNotes.some(function (one) {
        return one && one.accountId === ownerTwoId &&
          one.key === "WATCHWEEK:" + wdFWeek + ":" + ownerTwoId;
      }) &&
      wdFNotes.some(function (one) {
        return one && one.accountId === wdFOtherAccount;
      }) &&
      wdFGetMine.status === 200 && wdFGetMineBody.ok === true &&
      wdFGetMineBody.account === ownerTwoId && wdFGetMineBody.week === wdFWeek &&
      wdFGetMineBody.accounts === 1 && wdFGetMineBody.markets >= 1 &&
      Array.isArray(wdFGetMineBody.rows) && wdFGetMineBody.rows.length === 1 &&
      wdFGetMineBody.rows[0].accountId === ownerTwoId &&
      wdFGetMineBody.rows[0].key === "WATCHWEEK:" + wdFWeek + ":" + ownerTwoId &&
      wdFGetMineBody.rows[0].queued === true &&
      Array.isArray(wdFGetMineBody.queuedDigests) &&
      wdFGetMineBody.queuedDigests.length === 1 &&
      wdFGetMineBody.queuedDigests[0].accountId === ownerTwoId &&
      wdFGetMineBody.queuedDigests[0].key === "WATCHWEEK:" + wdFWeek + ":" + ownerTwoId &&
      wdFGetMineBody.counts && wdFGetMineBody.counts.accounts === 1 &&
      wdFGetMineBody.counts.markets >= 1 &&
      wdFGetMine.text.indexOf("@") === -1 &&
      wdFGetMine.text.indexOf("REQ-") === -1 &&
      wdFGetMine.text.indexOf(wdFCaseId) === -1 &&
      wdFGetOther.status === 200 && wdFGetOtherBody.ok === true &&
      wdFGetOtherBody.account === wdFOtherAccount &&
      wdFGetOtherBody.accounts === 1 &&
      Array.isArray(wdFGetOtherBody.rows) && wdFGetOtherBody.rows.length === 1 &&
      wdFGetOtherBody.rows[0].accountId === wdFOtherAccount &&
      Array.isArray(wdFGetOtherBody.queuedDigests) &&
      wdFGetOtherBody.queuedDigests.every(function (one) {
        return one && one.accountId === wdFOtherAccount;
      }) &&
      Boolean(wdFOtherQueued) && wdFOtherQueued.week === wdFWeek &&
      wdFEmpty.status === 200 && wdFEmptyBody.ok === true &&
      wdFEmptyBody.account === "USR-NOBODY" && wdFEmptyBody.week === wdFWeek &&
      Array.isArray(wdFEmptyBody.rows) && wdFEmptyBody.rows.length === 0 &&
      Array.isArray(wdFEmptyBody.queuedDigests) &&
      wdFEmptyBody.queuedDigests.length === 0 &&
      wdFEmptyBody.accounts === 0 && wdFEmptyBody.markets === 0 &&
      wdFEmptyBody.counts && wdFEmptyBody.counts.accounts === 0 &&
      wdFEmptyBody.counts.markets === 0,
      JSON.stringify([wdFRun.status, wdFRan.queued, wdFNotes.length,
        wdFGetMineBody.rows && wdFGetMineBody.rows.length,
        wdFGetMineBody.queuedDigests && wdFGetMineBody.queuedDigests.length,
        wdFGetOtherBody.rows && wdFGetOtherBody.rows.length,
        wdFEmptyBody.rows && wdFEmptyBody.rows.length]).slice(0, 240));
    const wdFCsv = await askC("/api/watch-digest?format=csv&day=" + wdFDay +
      "&account=" + encodeURIComponent(ownerTwoId),
      { headers: { cookie: cookie } });
    const wdFCsvLines = wdFCsv.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    const wdFCsvEmpty = await askC("/api/watch-digest?format=csv&day=" + wdFDay +
      "&account=USR-NOBODY", { headers: { cookie: cookie } });
    const wdFCsvEmptyLines = wdFCsvEmpty.text.split("\n").filter(function (line) {
      return line.length > 0;
    });
    ok("the weekly digest CSV applies the account filter: it carries the header and only that account's queued rows with the filtered row count, an unknown account is the header alone, and no contact or case id",
      wdFCsv.status === 200 &&
      String(wdFCsv.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      String(wdFCsv.headers.get("content-disposition") || "").indexOf("irx-watch-digest.csv") >= 0 &&
      wdFCsvLines.length >= 2 &&
      String(wdFCsv.headers.get("x-irx-rows") || "") === String(wdFCsvLines.length - 1) &&
      wdFCsv.text.indexOf("week,account,country,path,reasons,queuedAt") === 0 &&
      wdFCsvLines.slice(1).every(function (line) {
        return line.indexOf(wdFWeek + "," + ownerTwoId + ",") === 0;
      }) &&
      wdFCsv.text.indexOf("," + wdFOtherAccount + ",") === -1 &&
      wdFCsv.text.indexOf("@") === -1 && wdFCsv.text.indexOf("REQ-") === -1 &&
      wdFCsv.text.indexOf(wdFCaseId) === -1 &&
      wdFCsvEmpty.status === 200 &&
      String(wdFCsvEmpty.headers.get("content-type") || "").indexOf("text/csv") === 0 &&
      wdFCsvEmpty.text.indexOf("week,account,country,path,reasons,queuedAt") === 0 &&
      wdFCsvEmptyLines.length === 1 &&
      String(wdFCsvEmpty.headers.get("x-irx-rows") || "") === "0",
      JSON.stringify([wdFCsv.status, wdFCsv.headers.get("x-irx-rows"),
        wdFCsvLines.length, wdFCsvEmpty.status,
        wdFCsvEmpty.headers.get("x-irx-rows")]).slice(0, 240));
    if (wdFWatch && wdFWatch.id) {
      await askC("/api/watchlist", { method: "POST", headers: wdFHeaders,
        body: JSON.stringify({ action: "remove", id: wdFWatch.id,
          reason: "the weekly digest account check is done" }) });
    }
    if (wdFOtherAddedId) {
      await askC("/api/watchlist", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "remove", id: wdFOtherAddedId,
          reason: "the weekly digest account check is done" }) });
    }

    const twinList = await askC("/api/tickets", { headers: { cookie: twinCookie } });
    ok("two accounts with the same name read their own tickets apart",
      twinLogin.status === 200 && twinList.status === 200 &&
      twinList.text.indexOf(ticketId) === -1, twinList.text.slice(0, 200));
    ok("another account with the same name does not answer this ticket",
      (await askC("/api/tickets", { method: "POST", headers: twinHeaders,
        body: JSON.stringify({ action: "reply", id: ticketId, message: "not mine" }) })).status === 403);
    ok("another account with the same name does not close this ticket",
      (await askC("/api/tickets", { method: "POST", headers: twinHeaders,
        body: JSON.stringify({ action: "close", id: ticketId, reason: "not mine" }) })).status === 403);
    const ownClosed = await askC("/api/tickets", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "close", id: ticketId, reason: "solved on the page" }) });
    ok("the account that opened the ticket closes it with its reason",
      ownClosed.status === 200 && ownClosed.text.indexOf('"status":"closed"') >= 0 &&
      ownClosed.text.indexOf("solved on the page") >= 0, ownClosed.text.slice(0, 160));

    /* ---- the one commission truth of a deal ---- */
    ok("the commission truth needs a deal id",
      (await askC("/api/commission", { headers: { cookie: cookie } })).status === 400);
    const truth = await askC("/api/commission?deal=DEAL-000005",
      { headers: { cookie: cookie } });
    ok("the commission truth names its source and carries the deal's commission",
      truth.status === 200 && truth.text.indexOf('"dealId":"DEAL-000005"') >= 0 &&
      truth.text.indexOf('"source"') >= 0, truth.text.slice(0, 160));
    ok("a scoped account without cost:read is refused the commission truth",
      (await askC("/api/commission?deal=DEAL-000005",
        { headers: { cookie: salesCookie } })).status === 403);
    const reportOut = await askC("/api/report", { headers: { cookie: cookie } });
    ok("the report carries the commission truth of its deals, naming any difference",
      reportOut.status === 200 && reportOut.text.indexOf('"commissionTruth"') >= 0 &&
      reportOut.text.indexOf('"differs"') >= 0, reportOut.text.slice(0, 160));

    /* ---- the invoice register over HTTP ---- */
    ok("no invoice is read without a session", (await askC("/api/invoices")).status === 401);
    const inv = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 2500, dueDate: "2026-03-01" }) });
    let invId = "";
    try { invId = String(JSON.parse(inv.text).invoice.id || ""); } catch (err) {}
    ok("the owner drafts an invoice for a deal", inv.status === 200 &&
      invId.indexOf("INV-") === 0 && inv.text.indexOf('"status":"draft"') >= 0,
      inv.text.slice(0, 140));
    const issuedInv = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invId }) });
    ok("the invoice is issued", issuedInv.status === 200 &&
      issuedInv.text.indexOf('"status":"issued"') >= 0, issuedInv.text.slice(0, 120));
    /* ---- the stage gate: a draft invoice takes no payment (400, naming the
       stage), only the owner voids at its stage (403 with cost:final), and the
       refusal is written in the audit trail with its stage and source ---- */
    const invDraft = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 1000, dueDate: "2026-04-01" }) });
    let invDraftId = "";
    try { invDraftId = String(JSON.parse(invDraft.text).invoice.id || ""); } catch (err) {}
    const payDraft = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invDraftId, paymentId: "I-DRAFT",
        amount: 100, ref: "R-DRAFT", eventId: "H-DRAFT" }) });
    ok("a payment on a draft invoice is refused by its stage and names the stage",
      invDraft.status === 200 && payDraft.status === 400 &&
      payDraft.text.indexOf('"stage":"draft"') >= 0 &&
      payDraft.text.indexOf('"stageRefused":true') >= 0, payDraft.text.slice(0, 160));
    const voidByTrade = await askC("/api/invoices", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "void", id: invId, reason: "not the owner" }) });
    ok("only the owner voids an invoice at its stage: another role is refused with its right",
      voidByTrade.status === 403 &&
      voidByTrade.text.indexOf('"permission":"cost:final"') >= 0,
      voidByTrade.text.slice(0, 160));
    const stageAudit = await askC("/api/audit?limit=100", { headers: { cookie: cookie } });
    ok("the stage refusal is written in the audit trail with its stage and source",
      stageAudit.status === 200 && stageAudit.text.indexOf('"source":"stage"') >= 0 &&
      stageAudit.text.indexOf("pay invoice in stage draft") >= 0,
      stageAudit.text.slice(0, 200));
    ok("a seller cannot pay an invoice",
      (await askC("/api/invoices", { method: "POST", headers: salesHeaders,
        body: JSON.stringify({ action: "pay", id: invId, paymentId: "I-1", amount: 100,
          ref: "R-1", eventId: "H-1" }) })).status === 403);
    const chqBad = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "CHQ-HTTP-0",
        bank: "Bank Melli", dueDate: "2026-02-30", amount: 500 }) });
    const chqOne = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "CHQ-HTTP-1",
        bank: "Bank Melli", dueDate: "2026-03-15", amount: 1000 }) });
    let chqOneId = "";
    try { chqOneId = String(JSON.parse(chqOne.text).cheque.id || ""); } catch (err) {}
    const chqDup = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "chq-http-1",
        bank: "bank melli", dueDate: "2026-03-16", amount: 200 }) });
    const chqOver = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "CHQ-HTTP-OVER",
        bank: "Bank Melli", dueDate: "2026-03-16", amount: 2000 }) });
    const chqBySales = await askC("/api/invoices", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "CHQ-HTTP-S",
        bank: "Bank Melli", dueDate: "2026-03-16", amount: 100 }) });
    const chqClearNoEvent = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-clear", id: invId, chequeId: chqOneId }) });
    const chqClear = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-clear", id: invId, chequeId: chqOneId,
        eventId: "H-1" }) });
    const chqClearAgain = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-clear", id: invId, chequeId: chqOneId,
        eventId: "COL-HTTP-CHQ-2" }) });
    const chqTwo = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: invId, chequeNo: "CHQ-HTTP-2",
        bank: "Bank Saderat", dueDate: "2026-03-20", amount: 500 }) });
    const chqBounceNo = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-bounce", id: invId,
        chequeId: JSON.parse(chqTwo.text).cheque.id }) });
    const chqBounce = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-bounce", id: invId,
        chequeId: JSON.parse(chqTwo.text).cheque.id, reason: "returned by the bank" }) });
    ok("an invoice cheque is registered once, reserves the balance, clears into a payment and bounces with its reason",
      chqBad.status === 400 && chqOne.status === 200 && chqOneId.indexOf("CHQ-") === 0 &&
      JSON.parse(chqOne.text).invoice.pendingCheques === 1000 &&
      chqDup.status === 409 && chqOver.status === 400 && chqBySales.status === 403 &&
      chqClearNoEvent.status === 400 && chqClear.status === 200 &&
      JSON.parse(chqClear.text).invoice.paid === 1000 &&
      JSON.parse(chqClear.text).invoice.status === "partially_paid" &&
      JSON.parse(chqClear.text).cheque.status === "cleared" &&
      chqClearAgain.status === 409 && chqBounceNo.status === 400 &&
      chqBounce.status === 200 && JSON.parse(chqBounce.text).cheque.status === "bounced",
      chqOne.text.slice(0, 160));

    /* ---- round 68: the company's operating costs, the profit statement and the
       liabilities beside it, over HTTP. The register is apart from the cost file
       of a deal, the person who records an entry is not the one who approves it,
       a refusal carries its reason, net profit is the collected net income less
       the approved rewards and the approved operating costs, and the owner's
       share is that remainder. ---- */
    const r68Today = new Date().toISOString().slice(0, 10);
    const r68Anon = await askC("/api/expenses");
    const r68SalesGet = await askC("/api/expenses", { headers: { cookie: salesHeaders.cookie } });
    const r68SalesPost = await askC("/api/expenses", { method: "POST", headers: salesHeaders,
      body: JSON.stringify({ action: "record", category: "rent", amount: 1000,
        currency: "USD", note: "round 68 refused" }) });
    ok("the operating cost register is refused without a session and to a role without the money right",
      r68Anon.status === 401 && r68SalesGet.status === 403 &&
      JSON.parse(r68SalesGet.text).permission === "cost:read" &&
      r68SalesPost.status === 403 &&
      JSON.parse(r68SalesPost.text).permission === "cost:write",
      JSON.stringify([r68Anon.status, r68SalesGet.status, r68SalesPost.status]));
    const r68RentBody = JSON.stringify({ action: "record", category: "rent", amount: 250000,
      currency: "USD", date: r68Today, note: "round 68 office rent", vendor: "Tower Co",
      ref: "LEASE-68" });
    const r68Rent = await askC("/api/expenses", { method: "POST", headers: owner,
      body: r68RentBody });
    const r68RentRead = JSON.parse(r68Rent.text);
    const r68RentId = String((r68RentRead.expense && r68RentRead.expense.id) || "");
    ok("the owner records an operating cost and it waits for its approval as an audit line",
      r68Rent.status === 200 && r68RentRead.ok === true &&
      r68RentId.indexOf("EXP-") === 0 && r68RentRead.expense.status === "recorded" &&
      r68RentRead.storage === "memory" && Array.isArray(r68RentRead.audit) &&
      r68RentRead.audit[0].action === "expense.record",
      r68Rent.text.slice(0, 180));
    const r68Twin = await askC("/api/expenses", { method: "POST", headers: owner,
      body: r68RentBody });
    const r68SelfApprove = await askC("/api/expenses", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: r68RentId }) });
    const r68TradeApprove = await askC("/api/expenses", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "approve", id: r68RentId }) });
    ok("the same cost twice is one cost, and its approval is neither the recorder's nor a role without cost:verify",
      r68Twin.status === 409 && r68SelfApprove.status === 400 &&
      r68TradeApprove.status === 403 &&
      JSON.parse(r68TradeApprove.text).permission === "cost:verify",
      JSON.stringify([r68Twin.status, r68SelfApprove.status, r68TradeApprove.status]));
    const r68Approved = await askC("/api/expenses", { method: "POST", headers: ownerTwoHeaders,
      body: JSON.stringify({ action: "approve", id: r68RentId }) });
    const r68ApprovedRead = JSON.parse(r68Approved.text);
    ok("the second person approves the cost and the register names who approved it",
      r68Approved.status === 200 && r68ApprovedRead.ok === true &&
      r68ApprovedRead.expense.status === "approved" &&
      r68ApprovedRead.expense.approvedBy === ownerTwoId &&
      Array.isArray(r68ApprovedRead.audit) &&
      r68ApprovedRead.audit[0].action === "expense.approve",
      r68Approved.text.slice(0, 180));
    const r68AgainApprove = await askC("/api/expenses", { method: "POST", headers: ownerTwoHeaders,
      body: JSON.stringify({ action: "approve", id: r68RentId }) });
    const r68Travel = await askC("/api/expenses", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "record", category: "travel", amount: 30000,
        currency: "USD", date: r68Today, note: "round 68 a trip billed elsewhere" }) });
    const r68TravelId = String((JSON.parse(r68Travel.text).expense &&
      JSON.parse(r68Travel.text).expense.id) || "");
    const r68NoReason = await askC("/api/expenses", { method: "POST", headers: ownerTwoHeaders,
      body: JSON.stringify({ action: "reject", id: r68TravelId }) });
    const r68Rejected = await askC("/api/expenses", { method: "POST", headers: ownerTwoHeaders,
      body: JSON.stringify({ action: "reject", id: r68TravelId,
        reason: "round 68: billed to the supplier" }) });
    const r68RejectedRead = JSON.parse(r68Rejected.text);
    ok("a refusal needs its reason, is decided once and never counts in a total",
      r68AgainApprove.status === 409 && r68NoReason.status === 400 &&
      r68Rejected.status === 200 &&
      r68RejectedRead.expense.status === "rejected" &&
      r68RejectedRead.expense.rejectReason === "round 68: billed to the supplier" &&
      Array.isArray(r68RejectedRead.audit) &&
      r68RejectedRead.audit[0].action === "expense.reject",
      JSON.stringify([r68AgainApprove.status, r68NoReason.status, r68Rejected.status]));
    const r68List = await askC("/api/expenses?status=approved", { headers: { cookie: cookie } });
    const r68ListBody = JSON.parse(r68List.text);
    const r68UsdTotal = ((r68ListBody.totals || []).filter(function (one) {
      return one.currency === "USD";
    })[0]) || {};
    ok("the register is filtered and added by the server, the approved total apart from the waiting one",
      r68List.status === 200 && r68ListBody.ok === true &&
      (r68ListBody.items || []).every(function (one) { return one.status === "approved"; }) &&
      r68UsdTotal.approved >= 250000 && r68UsdTotal.approvedCount >= 1 &&
      Array.isArray(r68ListBody.categories) &&
      r68ListBody.categories.indexOf("rent") !== -1,
      r68List.text.slice(0, 180));
    const r68BadDay = await askC("/api/expenses?from=2026-02-30&to=" + r68Today,
      { headers: { cookie: cookie } });
    ok("the register refuses a day that is not a day", r68BadDay.status === 400,
      r68BadDay.text.slice(0, 140));
    const r68PnlAnon = await askC("/api/pnl");
    const r68PnlSales = await askC("/api/pnl", { headers: { cookie: salesHeaders.cookie } });
    const r68PnlBad = await askC("/api/pnl?from=2026-02-30", { headers: { cookie: cookie } });
    const r68Pnl = await askC("/api/pnl?from=" + r68Today + "&to=" + r68Today,
      { headers: { cookie: cookie } });
    const r68PnlBody = JSON.parse(r68Pnl.text);
    const r68PnlUsd = ((r68PnlBody.currencies || []).filter(function (one) {
      return one.currency === "USD";
    })[0]) || {};
    ok("the profit statement is refused without a session and to sales, names its formula and applies it by currency",
      r68PnlAnon.status === 401 && r68PnlSales.status === 403 &&
      JSON.parse(r68PnlSales.text).permission === "cost:read" &&
      r68PnlBad.status === 400 && r68Pnl.status === 200 && r68PnlBody.ok === true &&
      String(r68PnlBody.formula || "").indexOf("net profit") === 0 &&
      r68PnlUsd.operating >= 250000 &&
      r68PnlUsd.netProfit ===
        r68PnlUsd.netIncome - r68PnlUsd.rewardsApproved - r68PnlUsd.operating &&
      r68PnlUsd.ownerShare === r68PnlUsd.netProfit &&
      r68PnlUsd.deductions ===
        r68PnlUsd.tax + r68PnlUsd.refunds + r68PnlUsd.chargebacks + r68PnlUsd.passThrough,
      JSON.stringify([r68PnlAnon.status, r68PnlSales.status, r68PnlBad.status,
        r68PnlUsd.netProfit]).slice(0, 180));
    /* a fresh invoice with a pending cheque: the liabilities are what stands as a
       whole today, never a figure of the period */
    const r68Bill = await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 400000, dueDate: "2027-01-01" }) });
    const r68BillId = String((JSON.parse(r68Bill.text).invoice &&
      JSON.parse(r68Bill.text).invoice.id) || "");
    await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: r68BillId }) });
    await askC("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: r68BillId, chequeNo: "CHQ-R68-1",
        bank: "Bank Melli", dueDate: "2027-02-01", amount: 150000 }) });
    const r68Owed = await askC("/api/liabilities", { headers: { cookie: cookie } });
    const r68OwedBody = JSON.parse(r68Owed.text);
    const r68OwedUsd = ((r68OwedBody.currencies || []).filter(function (one) {
      return one.currency === "USD";
    })[0]) || {};
    const r68OwedSales = await askC("/api/liabilities",
      { headers: { cookie: salesHeaders.cookie } });
    ok("the liabilities name the pending cheques, the unpaid balances and what IRX owes, and add up",
      r68Owed.status === 200 && r68OwedBody.ok === true &&
      Array.isArray(r68OwedBody.cheques) && Array.isArray(r68OwedBody.payables) &&
      r68OwedUsd.receivables >= 400000 && r68OwedUsd.cheques >= 150000 &&
      r68OwedUsd.incoming === r68OwedUsd.cheques + r68OwedUsd.receivables &&
      r68OwedUsd.net === r68OwedUsd.incoming - r68OwedUsd.outgoing &&
      r68OwedUsd.collected === undefined &&
      r68OwedSales.status === 403,
      JSON.stringify([r68Owed.status, r68OwedUsd, r68OwedSales.status]).slice(0, 200));
    /* The audit line of each act leaves with the answer: with a database the same
       lines are the `audit_event` rows (the PostgreSQL flow suite reads them back
       after a restart), and this memory server keeps no trail of the meta rows. */
    const r68Audited = (r68ApprovedRead.audit || []).concat(r68RejectedRead.audit || []);
    ok("the approval and the refusal of an operating cost answer with their audit lines and their actor",
      r68Audited.length === 2 &&
      r68Audited[0].action === "expense.approve" &&
      r68Audited[0].actor === ownerTwoId &&
      r68Audited[0].role === "owner" &&
      r68Audited[1].action === "expense.reject" &&
      r68Audited[1].note === "round 68: billed to the supplier" &&
      r68Audited[0].recordId === r68RentId &&
      r68Audited[1].recordId === r68TravelId,
      JSON.stringify(r68Audited).slice(0, 240));
  } catch (err) {
    ok("the collection ledger HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Two independent accounts over the four owner-scoped lists — deals, tasks,
   messages and contacts: account A makes a record and reads it; account B cannot
   read it or change it; the owner reads every row. A row with no owner (the
   sample rows) is invisible to a scoped account. A deal made by a scoped account
   needs an offer on a case of its own — offers hang on RFQ cases — so the deal
   here is made by the owner and stamped with A's account. Nothing of this is a
   database test: ownership after a restart is not provable without one. */
async function ownerListsTest() {
  const port = 8113;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", DATABASE_URL: "", DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askL(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      if ((await askL("/api/health")).status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the owner-lists server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const ownerLogin = await askL("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(ownerLogin.headers.get("set-cookie") || "").split(";")[0] };

    async function account(email, name, repId, role, supplierId) {
      const invited = await askL("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: name, email: email,
          role: role || "sales", repId: repId || "", supplierId: supplierId || "" }) });
      await askL("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: invited.body.token, password: "lists-pass-9" }) });
      const login = await askL("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: "lists-pass-9" }) });
      return { "content-type": "application/json", "x-irx-csrf": "1",
        cookie: String(login.headers.get("set-cookie") || "").split(";")[0],
        id: String((login.body && (login.body.account || login.body) || {}).id || "") };
    }
    const a = await account("lists.a@example.com", "Account A");
    const b = await account("lists.b@example.com", "Account B");
    ok("account A and account B sign in independently",
      Boolean(a.cookie) && Boolean(b.cookie) && a.cookie !== b.cookie);

    const aMsg = await askL("/api/message", { method: "POST", headers: a,
      body: JSON.stringify({ fa: "پیام الف", en: "Message of A", requestId: "lists-msg-a" }) });
    const aContact = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "contact-create", name: "A's own contact",
        company: "A's company", email: "lists.a.contact@example.com",
        phone: "+98 912 111 2233", note: "A's own card" }) });
    const ownerState = await askL("/api/state", { headers: { cookie: owner.cookie } });
    let buyerId = "";
    try { buyerId = String((ownerState.body.data.buyers[0] || {}).id || ""); } catch (err) {}
    const aTask = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "task-create", id: buyerId }) });
    ok("account A makes a message, a contact and a task of its own",
      aMsg.status === 200 && Boolean(aMsg.body.id) && aContact.status === 200 &&
      Boolean(aContact.body.id) && aTask.status === 200 && Boolean(aTask.body.id),
      [aMsg.status, aContact.status, aTask.status].join(","));

    /* The owner makes one deal and stamps it with A's account: a scoped account
       cannot make a deal itself (an offer hangs on an RFQ case, not on its own). */
    const stamped = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "records", list: "deals", rows: [
        { id: "DEAL-LISTS-A", requestId: "", offerId: "", supplierId: "",
          supplierName: "", product: "Pistachio", buyerCompany: "", value: 0,
          commission: 0, fee: 0, stage: "offer_evaluation", ownerId: a.id },
        { id: "DEAL-LISTS-NONE", requestId: "", offerId: "", supplierId: "",
          supplierName: "", product: "Saffron", buyerCompany: "", value: 0,
          commission: 0, fee: 0, stage: "offer_evaluation", ownerId: "" }
      ] }) });
    ok("the owner makes a deal stamped with A and one with no owner",
      stamped.status === 200 && Boolean(a.id), "status " + stamped.status);

    const aState = await askL("/api/state", { headers: { cookie: a.cookie } });
    const bState = await askL("/api/state", { headers: { cookie: b.cookie } });
    const ownerAll = await askL("/api/state", { headers: { cookie: owner.cookie } });
    const ids = function (answer, list) {
      try { return (answer.body.data[list] || []).map(function (one) { return one.id; }); }
      catch (err) { return []; }
    };
    ok("account A reads its own message and no sample message",
      ids(aState, "messages").length === 1 && ids(aState, "messages")[0] === aMsg.body.id,
      String(ids(aState, "messages").join(",")));
    ok("account B reads none of A's messages, contacts, tasks or deals",
      ids(bState, "messages").length === 0 && ids(bState, "contacts").length === 0 &&
      ids(bState, "tasks").length === 0 && ids(bState, "deals").length === 0,
      [ids(bState, "messages").length, ids(bState, "contacts").length,
        ids(bState, "tasks").length, ids(bState, "deals").length].join(","));
    ok("account A reads its own contact and task",
      ids(aState, "contacts").length === 1 && ids(aState, "contacts")[0] === aContact.body.id &&
      ids(aState, "tasks").length === 1 && ids(aState, "tasks")[0] === aTask.body.id &&
      (function () {
        const one = ((aState.body && aState.body.data && aState.body.data.contacts) || [])
          .filter(function (row) { return row.id === aContact.body.id; })[0] || {};
        return one.company === "A's company" &&
          one.email === "lists.a.contact@example.com" &&
          one.phone === "+98 912 111 2233" && one.note === "A's own card";
      })());
    ok("a deal with no owner is invisible to a scoped account",
      ids(aState, "deals").length === 1 && ids(aState, "deals")[0] === "DEAL-LISTS-A",
      ids(aState, "deals").join(","));
    ok("the owner reads every row: A's and the unowned deal",
      ids(ownerAll, "deals").indexOf("DEAL-LISTS-A") >= 0 &&
      ids(ownerAll, "deals").indexOf("DEAL-LISTS-NONE") >= 0 &&
      ids(ownerAll, "messages").indexOf(aMsg.body.id) >= 0 &&
      ids(ownerAll, "contacts").indexOf(aContact.body.id) >= 0 &&
      ids(ownerAll, "tasks").indexOf(aTask.body.id) >= 0);

    const attack = async function (path, type, id) {
      return askL(path, { method: "POST", headers: b,
        body: JSON.stringify({ type: type, id: id, requestId: "lists-attack-" + type }) });
    };
    ok("account B cannot advance or lose account A's deal",
      (await attack("/api/action", "deal-advance", "DEAL-LISTS-A")).status === 403 &&
      (await attack("/api/action", "deal-advance", "DEAL-LISTS-NONE")).status === 403 &&
      (await attack("/api/action", "deal-lost", "DEAL-LISTS-A")).status === 403);
    ok("account B cannot move account A's contact or message to the trash",
      (await attack("/api/action", "contact-delete", aContact.body.id)).status === 403 &&
      (await attack("/api/action", "message-delete", aMsg.body.id)).status === 403 &&
      (await attack("/api/action", "task-done", aTask.body.id)).status === 403);
    ok("account B cannot edit account A's contact",
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "contact-edit", id: aContact.body.id,
          note: "B edited", requestId: "lists-edit-b" }) })).status === 403);
    const aDupEmail = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "contact-create", name: "A duplicate email",
        email: "LISTS.A.CONTACT@example.com", requestId: "lists-dup-email" }) });
    const aDupPhone = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "contact-create", name: "A duplicate phone",
        phone: "+989121112233", requestId: "lists-dup-phone" }) });
    ok("account A's second contact with the same e-mail or phone is a conflict",
      aDupEmail.status === 409 && aDupPhone.status === 409,
      [aDupEmail.status, aDupPhone.status].join(","));
    const bContact = await askL("/api/action", { method: "POST", headers: b,
      body: JSON.stringify({ type: "contact-create", name: "B's contact",
        email: "lists.b.contact@example.com", phone: "+989121112233",
        requestId: "lists-contact-b" }) });
    const bBook = await askL("/api/state", { headers: { cookie: b.cookie } });
    const bBookRows = (bBook.body && bBook.body.data && bBook.body.data.contacts) || [];
    ok("account B keeps the same phone in its own book and reads only its own contact",
      bContact.status === 200 && bBookRows.length === 1 &&
      bBookRows[0].id === bContact.body.id &&
      bBookRows[0].phone === "+989121112233",
      JSON.stringify(bBookRows).slice(0, 140));
    ok("account A changes its own records",
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "deal-advance", id: "DEAL-LISTS-A" }) })).status === 200 &&
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "task-done", id: aTask.body.id }) })).status === 200 &&
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "contact-delete", id: aContact.body.id }) })).status === 200);
    ok("the owner keeps the right of every row",
      (await askL("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify({ type: "message-delete", id: aMsg.body.id,
          requestId: "lists-owner-delete-1" }) })).status === 200);

    /* Delete and restore in the basket: a trashed row is a whole copy of the row
       it was, so its person is the `ownerId` inside the copy. A reads the basket
       for its own items and restores only those; B reads none of it and restores
       none of A's; an item with no owner stays out of both baskets. */
    const bare = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "C-LISTS-NONE", name: "No owner", title: "", channel: "", at: 1 }
      ], requestId: "lists-bare-contact" }) });
    const bareGone = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "contact-delete", id: "C-LISTS-NONE",
        requestId: "lists-bare-delete" }) });
    ok("the owner deletes a contact with no owner",
      bare.status === 200 && bareGone.status === 200, bareGone.text.slice(0, 120));
    const basketA = await askL("/api/state", { headers: { cookie: a.cookie } });
    const basketB = await askL("/api/state", { headers: { cookie: b.cookie } });
    const basketAll = await askL("/api/state", { headers: { cookie: owner.cookie } });
    const trashA = (basketA.body.data && basketA.body.data.trash) || [];
    const trashB = (basketB.body.data && basketB.body.data.trash) || [];
    const trashAll = (basketAll.body.data && basketAll.body.data.trash) || [];
    const trContact = trashA.filter(function (one) { return one.kind === "contact"; })[0] || {};
    const trMessage = trashA.filter(function (one) { return one.kind === "message"; })[0] || {};
    const trBare = trashAll.filter(function (one) {
      return one.record && one.record.id === "C-LISTS-NONE";
    })[0] || {};
    ok("account A reads the basket of its own two deleted items",
      trashA.length === 2 && Boolean(trContact.record) &&
      trContact.record.id === aContact.body.id &&
      Boolean(trMessage.record) && trMessage.record.id === aMsg.body.id &&
      trContact.record.ownerId === a.id, trashA.length + "");
    ok("account B reads no item of account A's basket and no item with no owner",
      trashB.length === 0, trashB.length + "");
    ok("the owner reads the whole basket, the item with no owner included",
      trashAll.length === 3 && Boolean(trBare.id), trashAll.length + "");
    ok("account A restores its own contact from the basket",
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "contact-back", id: trContact.id,
          requestId: "lists-back-own-1" }) })).status === 200);
    ok("account B cannot restore account A's message or an item with no owner",
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "message-back", id: trMessage.id,
          requestId: "lists-back-b-1" }) })).status === 403 &&
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "contact-back", id: trBare.id,
          requestId: "lists-back-bare-1" }) })).status === 403);

    /* D2-18: a scoped account opens its own request, makes a buyer-side offer
       on it and the deal on that offer; another account touches neither. */
    const ownRequest = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 100, unit: "kg",
        currency: "USD", incoterm: "CIF", deliveryPlace: "Bandar Abbas warehouse",
        port: "Bandar Abbas", destCountry: "DE" }) });
    const ownRequestId = String(ownRequest.body.id || "");
    ok("account A opens its own request", ownRequest.status === 200 &&
      ownRequestId.indexOf("REQ-ACCT-") === 0, ownRequest.text.slice(0, 120));
    /* The database's `requests.buyer_id` points at a row of `buyers`: the account id
       is the owner of the case and never the buyer id, or the database refuses the
       case ("a link to a record that is not there") and only the memory copy keeps
       it. The buyer the page shows is the name the session acts with. */
    const ownCase = ownRequest.body.request || {};
    ok("the case an account opens keeps the account as owner and no buyer row id as buyer",
      String(ownCase.ownerId || "") === a.id && String(ownCase.buyerId || "") === "" &&
      String(ownCase.buyer || "") === "Account A",
      [ownCase.ownerId, ownCase.buyerId, ownCase.buyer].join("|"));
    const unknownBuyer = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 1, buyerId: "USR-NOT-A-BUYER",
        requestId: "lists-own-buyer-unknown" }) });
    ok("a buyer id that names no buyer row is refused",
      unknownBuyer.status === 404, unknownBuyer.text.slice(0, 120));
    const ownOffer = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "offer-create", caseId: ownRequestId,
        side: "buyer", price: "1200", currency: "USD",
        incoterm: "CIF", readyDays: 5, transitDays: 12,
        requestId: "lists-own-offer-1" }) });
    const ownOfferId = String(ownOffer.body.id || "");
    ok("account A makes a buyer-side offer on its own request",
      ownOffer.status === 200 && ownOfferId.indexOf("OFF-") === 0,
      ownOffer.text.slice(0, 120));
    ok("account B cannot make an offer on account A's request",
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "offer-create", caseId: ownRequestId,
          side: "buyer", price: "1100", currency: "USD",
          requestId: "lists-own-offer-b" }) })).status === 403);
    const ownDeal = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "deal-create", caseId: ownRequestId,
        offerId: ownOfferId, requestId: "lists-own-deal-1" }) });
    const ownDealId = String(ownDeal.body.id || "");
    ok("account A makes the deal on the offer of its own request",
      ownDeal.status === 200 && ownDealId.indexOf("DEAL-") === 0,
      ownDeal.text.slice(0, 120));
    ok("account B cannot advance account A's own deal",
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "deal-advance", id: ownDealId,
          requestId: "lists-own-adv-b" }) })).status === 403);
    ok("account A advances its own deal",
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "deal-advance", id: ownDealId,
          requestId: "lists-own-adv-a" }) })).status === 200);
    const afterOwn = await askL("/api/state", { headers: { cookie: a.cookie } });
    const bAfterOwn = await askL("/api/state", { headers: { cookie: b.cookie } });
    ok("account A reads its own request, offer and deal",
      ids(afterOwn, "requests").indexOf(ownRequestId) >= 0 &&
      ids(afterOwn, "offers").indexOf(ownOfferId) >= 0 &&
      ids(afterOwn, "deals").indexOf(ownDealId) >= 0,
      ids(afterOwn, "deals").join(","));
    ok("account B reads none of A's request, offer or deal",
      ids(bAfterOwn, "requests").indexOf(ownRequestId) === -1 &&
      ids(bAfterOwn, "offers").indexOf(ownOfferId) === -1 &&
      ids(bAfterOwn, "deals").indexOf(ownDealId) === -1,
      ids(bAfterOwn, "deals").join(","));
    const aDealRow = ((afterOwn.body && afterOwn.body.data &&
      afterOwn.body.data.deals) || []).filter(function (one) {
      return one && one.id === ownDealId;
    })[0] || {};
    ok("account A's deal carries its id and the delivery commitment of the case and offer",
      aDealRow.ownerId === a.id && aDealRow.delivery &&
      aDealRow.delivery.incoterm === "CIF" &&
      aDealRow.delivery.deliveryPlace === "Bandar Abbas warehouse" &&
      aDealRow.delivery.port === "Bandar Abbas" &&
      aDealRow.delivery.destCountry === "DE" &&
      aDealRow.delivery.readyDays === 5 && aDealRow.delivery.transitDays === 12,
      JSON.stringify(aDealRow).slice(0, 220));

    /* The owner makes the deal on a second case of account A: the deal still
       belongs to A (its case's owner) and carries the delivery commitment the
       chosen offer and case name; B reads none of it. */
    const ownRequest2 = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Dates", qty: "15 tons", unit: "t",
        path: "domestic", destCountry: "IR", incoterm: "FOB",
        deliveryPlace: "Tehran warehouse", port: "Bandar Abbas" }) });
    const ownRequest2Id = String(ownRequest2.body.id || "");
    const ownerOffer = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "offer-create", caseId: ownRequest2Id,
        side: "supplier", supplierId: "SUP-000003", price: "900", currency: "USD",
        incoterm: "FOB", readyDays: 4, transitDays: 8,
        requestId: "lists-owner-offer-2" }) });
    const ownerOfferId = String((ownerOffer.body && ownerOffer.body.id) || "");
    const ownerDeal = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "deal-create", caseId: ownRequest2Id,
        offerId: ownerOfferId, requestId: "lists-owner-deal-2" }) });
    const ownerDealId = String((ownerDeal.body && ownerDeal.body.id) || "");
    const afterOwnerDealA = await askL("/api/state", { headers: { cookie: a.cookie } });
    const afterOwnerDealB = await askL("/api/state", { headers: { cookie: b.cookie } });
    const ownerMadeRow = ((afterOwnerDealA.body && afterOwnerDealA.body.data &&
      afterOwnerDealA.body.data.deals) || []).filter(function (one) {
      return one && one.id === ownerDealId;
    })[0] || {};
    ok("the deal the owner makes on A's case belongs to A with its delivery commitment",
      ownRequest2.status === 200 && ownerOffer.status === 200 &&
      ownerOfferId.indexOf("OFF-") === 0 && ownerDeal.status === 200 &&
      ownerDealId.indexOf("DEAL-") === 0 &&
      ownerMadeRow.ownerId === a.id && ownerMadeRow.delivery &&
      ownerMadeRow.delivery.incoterm === "FOB" &&
      ownerMadeRow.delivery.deliveryPlace === "Tehran warehouse" &&
      ownerMadeRow.delivery.port === "Bandar Abbas" &&
      ownerMadeRow.delivery.destCountry === "IR" &&
      ownerMadeRow.delivery.readyDays === 4 &&
      ownerMadeRow.delivery.transitDays === 8 &&
      ids(afterOwnerDealB, "deals").indexOf(ownerDealId) === -1,
      JSON.stringify([ownerOffer.status, ownerDeal.status, ownerMadeRow.ownerId,
        ownerMadeRow.delivery]).slice(0, 240));

    /* ---- round 59: a case's follow-ups and where it stands. The owner's desk
       adds a line to account A's case; A reads it in its own copy with the step
       the case stands on; A closes its own line; B reads none of it and cannot
       add, close or drop one on A's case. The buyer's copy carries no supplier
       and no account behind a line. ---- */
    const caseForA = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "case-task-add", caseId: ownRequest2Id,
        title: "Ask the supplier for the mill certificate", dueDate: "2026-12-30",
        requestId: "case-task-owner-1" }) });
    const caseTaskId = String((caseForA.body && caseForA.body.answer &&
      caseForA.body.answer.task && caseForA.body.answer.task.id) || "");
    ok("the owner adds a follow-up to the case of an account",
      caseForA.status === 200 && caseTaskId.indexOf("CT-") === 0 &&
      caseForA.body.answer && caseForA.body.answer.progress &&
      caseForA.body.answer.progress.tasks.open === 1,
      caseForA.text.slice(0, 160));
    const aCaseCopy = (await askL("/api/state", { headers: { cookie: a.cookie } }))
      .body.data.requests.filter(function (row) { return row.id === ownRequest2Id; })[0] || {};
    ok("the account reads the follow-up and the step of its own case",
      aCaseCopy.progress && aCaseCopy.progress.step === 0 &&
      aCaseCopy.progress.current === "received" &&
      aCaseCopy.progress.total === 17 && aCaseCopy.nextStep === "buyer_check" &&
      Array.isArray(aCaseCopy.tasks) && aCaseCopy.tasks.length === 1 &&
      aCaseCopy.tasks[0].title === "Ask the supplier for the mill certificate",
      JSON.stringify([aCaseCopy.progress, aCaseCopy.tasks]).slice(0, 240));
    ok("the account's copy of its case carries no supplier, no buyer row and no account",
      aCaseCopy.ownerId === undefined && aCaseCopy.buyerId === undefined &&
      aCaseCopy.owner === undefined &&
      Array.isArray(aCaseCopy.suppliers) &&
      aCaseCopy.suppliers.every(function (one) { return typeof one === "string"; }) &&
      (aCaseCopy.tasks || []).every(function (one) {
        return one.by === undefined && one.closedBy === undefined;
      }) &&
      (aCaseCopy.offers || []).every(function (one) {
        return one.supplierId === undefined;
      }),
      JSON.stringify([aCaseCopy.suppliers, aCaseCopy.ownerId,
        (aCaseCopy.offers || [])[0]]).slice(0, 220));
    const ownerFull = await askL("/api/state", { headers: { cookie: owner.cookie } });
    const ownerCaseRow = ((ownerFull.body && ownerFull.body.data &&
      ownerFull.body.data.requests) || []).filter(function (row) {
      return row.id === ownRequest2Id;
    })[0] || {};
    ok("the owner reads the same case whole, with its follow-up and its progress",
      ownerCaseRow.id === ownRequest2Id &&
      (ownerCaseRow.tasks || []).some(function (one) { return one.id === caseTaskId; }) &&
      ownerCaseRow.progress && ownerCaseRow.progress.total === 17 &&
      ownerCaseRow.progress.tasks.open >= 1 &&
      ((ownerFull.body && ownerFull.body.data && ownerFull.body.data.offers) || [])
        .some(function (one) {
          return one.id === ownerOfferId && one.supplierId === "SUP-000003";
        }),
      JSON.stringify([(ownerCaseRow.tasks || []).length, ownerCaseRow.progress &&
        ownerCaseRow.progress.tasks]).slice(0, 200));
    ok("another account cannot add a follow-up to a case that is not its own",
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "case-task-add", caseId: ownRequest2Id,
          title: "B's own line", requestId: "case-task-b-1" }) })).status === 403 &&
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "case-task-done", caseId: ownRequest2Id,
          taskId: caseTaskId, requestId: "case-task-b-2" }) })).status === 403 &&
      (await askL("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "case-task-cancel", caseId: ownRequest2Id,
          taskId: caseTaskId, reason: "B does not want it",
          requestId: "case-task-b-3" }) })).status === 403);
    const aOwnTask = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "case-task-add", caseId: ownRequest2Id,
        title: "Send the packing list", dueDate: "2026-12-31",
        requestId: "case-task-a-1" }) });
    const aOwnTaskId = String((aOwnTask.body && aOwnTask.body.answer &&
      aOwnTask.body.answer.task && aOwnTask.body.answer.task.id) || "");
    ok("the account adds and closes a follow-up on its own case",
      aOwnTask.status === 200 && aOwnTaskId.indexOf("CT-") === 0 &&
      (await askL("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "case-task-done", caseId: ownRequest2Id,
          taskId: aOwnTaskId, requestId: "case-task-a-2" }) })).status === 200,
      aOwnTask.text.slice(0, 160));
    const aDropped = await askL("/api/action", { method: "POST", headers: b,
      body: JSON.stringify({ type: "case-task-cancel", caseId: ownRequest2Id,
        taskId: caseTaskId, reason: "not needed", requestId: "case-task-b-4" }) });
    ok("a follow-up that is dropped says why, and another account's case is not touched",
      aDropped.status === 403);
    const aCancelBare = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "case-task-cancel", caseId: ownRequest2Id,
        taskId: caseTaskId, requestId: "case-task-a-3" }) });
    ok("dropping a follow-up without its reason is refused",
      aCancelBare.status === 400, aCancelBare.text.slice(0, 140));
    const aDroppedOk = await askL("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "case-task-cancel", caseId: ownRequest2Id,
        taskId: caseTaskId, reason: "the supplier sent it with the offer",
        requestId: "case-task-a-4" }) });
    ok("the account drops a follow-up of its own case with its reason",
      aDroppedOk.status === 200 && aDroppedOk.body.answer &&
      aDroppedOk.body.answer.task &&
      aDroppedOk.body.answer.task.status === "cancelled" &&
      aDroppedOk.body.answer.task.why === "the supplier sent it with the offer",
      aDroppedOk.text.slice(0, 160));


    const repA = await askL("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Payout Rep A",
        email: "payout.a@example.com", country: "DE" }) });
    const repAId = String((repA.body.representative || {}).id || "");
    ok("a representative is created for the payment test", repA.status === 200 &&
      repAId.indexOf("REP-") === 0, repA.text.slice(0, 120));
    for (const step of ["under_review", "approved", "active"]) {
      await askL("/api/reps", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "status", id: repAId, status: step }) });
    }
    const repLinked = await account("lists.rep.a@example.com", "Rep A", repAId);
    const repOther = await account("lists.rep.b@example.com", "Rep B", "REP-NOT-A-REP");
    /* The trade desk holds every row and may replace it, so its account is not
       active until an authenticator is proved (round 50: the role joined the
       second-factor list, the roadmap's A14). */
    const mfaRule = require("../server/mfa.js");
    const traderInvite = await askL("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Trader",
        email: "lists.trade@example.com", role: "trade" }) });
    const traderToken = String((traderInvite.body && traderInvite.body.token) || "");
    const traderFirst = await askL("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: traderToken, password: "lists-pass-9" }) });
    const traderSecret = String((traderFirst.body && traderFirst.body.secret) || "");
    const traderDone = await askL("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: traderToken, password: "lists-pass-9",
        mfaSecret: traderSecret, code: mfaRule.code(traderSecret, Date.now()) }) });
    const traderLogin = await askL("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "lists.trade@example.com", password: "lists-pass-9",
        code: mfaRule.code(traderSecret, Date.now()) }) });
    ok("a trade account is not activated without an authenticator, and signs in with its own code",
      traderInvite.status === 200 && traderToken.length >= 8 &&
      traderFirst.status === 428 && traderSecret.length >= 10 &&
      traderDone.status === 200 && traderDone.body.account &&
      traderDone.body.account.mfa === true &&
      traderLogin.status === 200 && traderLogin.body.role === "trade" &&
      traderLogin.body.mfa === true,
      JSON.stringify([traderInvite.status, traderFirst.status, traderDone.status,
        traderLogin.status, traderLogin.text.slice(0, 80)]).slice(0, 200));
    const trader = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(traderLogin.headers.get("set-cookie") || "").split(";")[0],
      id: String((traderLogin.body && (traderLogin.body.account || traderLogin.body) || {}).id || "") };
    ok("the representative's account is linked to its representative",
      Boolean(repLinked.cookie) && Boolean(repOther.cookie) && Boolean(trader.cookie));
    const payDeal = "DEAL-PAY-1";
    await askL("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "due", dealId: payDeal, currency: "USD", due: 1000 }) });
    await askL("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: payDeal, id: "PC-1", amount: 600,
        ref: "R-1", currency: "USD", at: Date.now() - 5000 }) });
    const payApproved = await askL("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reward-approve", dealId: payDeal, eventId: "PC-1",
        attributions: [{ repId: repAId, side: "buyer", approvedAt: Date.now() - 9000,
          evidenced: true }] }) });
    ok("the owner's approval names the share for the representative",
      payApproved.status === 200 && payApproved.body.approval &&
      payApproved.body.approval.rewards[0].minor === 90, payApproved.text.slice(0, 120));
    const payList1 = await askL("/api/rep-payments", { headers: repLinked });
    ok("the representative reads its share as waiting for settlement, never as paid",
      payList1.status === 200 && payList1.body.shares.length === 1 &&
      payList1.body.shares[0].status === "waiting_settlement" &&
      payList1.body.shares[0].payment === null, payList1.text.slice(0, 160));
    const slip = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+9nAAAAABJRU5ErkJggg==";
    const payEarly = await askL("/api/rep-payments", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
        amount: 90, currency: "USD", paidAt: "2026-12-16", method: "bank", ref: "TX-1",
        receipt: { fileName: "slip.png", mime: "image/png", data: slip } }) });
    ok("a payment is refused before the deal is fully settled with IRX",
      payEarly.status === 409 && payEarly.text.indexOf("not fully settled") >= 0,
      payEarly.status + " " + payEarly.text.slice(0, 120));
    await askL("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: payDeal, id: "PC-2", amount: 400,
        ref: "R-2", currency: "USD" }) });
    const payList2 = await askL("/api/rep-payments", { headers: repLinked });
    ok("after settlement the share awaits the company's deposit and is not paid yet",
      payList2.status === 200 && payList2.body.shares[0].status === "awaiting_deposit" &&
      payList2.body.shares[0].payment === null, payList2.text.slice(0, 160));
    ok("another representative reads no row of it and a scoped account no ledger",
      (await askL("/api/rep-payments", { headers: repOther })).body.shares.length === 0 &&
      (await askL("/api/collections", { headers: repLinked })).status === 403);
    ok("a trade account records no payment: only the owner or finance does",
      (await askL("/api/rep-payments", { method: "POST", headers: trader,
        body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
          amount: 90, currency: "USD", method: "bank", ref: "TX-1",
          receipt: { fileName: "slip.png", mime: "image/png", data: slip } }) })).status === 403);
    const payWrong = await askL("/api/rep-payments", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
        amount: 85, currency: "USD", method: "bank", ref: "TX-1",
        receipt: { fileName: "slip.png", mime: "image/png", data: slip } }) });
    ok("a paid amount other than the approved share is refused, naming the share",
      payWrong.status === 400 && payWrong.text.indexOf("90 USD") >= 0, payWrong.text.slice(0, 120));
    ok("a payment without a real receipt image is refused",
      (await askL("/api/rep-payments", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
          amount: 90, currency: "USD", method: "bank", ref: "TX-1" }) })).status === 400);
    const payDone = await askL("/api/rep-payments", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
        amount: 90, currency: "USD", paidAt: "2026-12-16", method: "exchange",
        ref: "TX-9001", receipt: { fileName: "slip.png", mime: "image/png", data: slip } }) });
    const payId = String((payDone.body.payment || {}).id || "");
    ok("the owner records the real deposit with its receipt, linked to rep, deal and payment",
      payDone.status === 200 && payId.indexOf("PAY-") === 0 &&
      payDone.body.payment.repId === repAId && payDone.body.payment.dealId === payDeal &&
      payDone.body.payment.eventId === "PC-1" && payDone.body.payment.amount === 90 &&
      payDone.body.payment.ref === "TX-9001" &&
      payDone.body.payment.receipt.fileName === "slip.png" &&
      payDone.body.payment.receipt.data === undefined, payDone.text.slice(0, 160));
    const payList3 = await askL("/api/rep-payments", { headers: repLinked });
    ok("the representative now reads it as paid, with amount, date and receipt",
      payList3.status === 200 && payList3.body.shares[0].status === "paid" &&
      payList3.body.shares[0].payment.amount === 90 &&
      payList3.body.shares[0].payment.paidAt === "2026-12-16" &&
      payList3.body.shares[0].payment.receipt.fileName === "slip.png",
      payList3.text.slice(0, 160));
    ok("the same share is not recorded as paid twice",
      (await askL("/api/rep-payments", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "pay", repId: repAId, dealId: payDeal, eventId: "PC-1",
          amount: 90, currency: "USD", method: "bank", ref: "TX-2",
          receipt: { fileName: "slip2.png", mime: "image/png",
            data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" } }) })).status === 409);
    const payReceiptMine = await askL(
      "/api/rep-payments?receipt=" + encodeURIComponent(payId), { headers: repLinked });
    ok("the representative reads the receipt image of its own payment as an attachment",
      payReceiptMine.status === 200 &&
      String(payReceiptMine.headers.get("content-type")) === "image/png" &&
      String(payReceiptMine.headers.get("cache-control")) === "no-store" &&
      String(payReceiptMine.headers.get("content-disposition")).indexOf("attachment") === 0 &&
      payReceiptMine.text.length > 0, "status " + payReceiptMine.status);
    ok("another representative reads no receipt, the owner does, and a visitor nothing",
      (await askL("/api/rep-payments?receipt=" + encodeURIComponent(payId),
        { headers: repOther })).status === 403 &&
      (await askL("/api/rep-payments?receipt=" + encodeURIComponent(payId),
        { headers: { cookie: owner.cookie, "x-irx-csrf": "1" } })).status === 200 &&
      (await askL("/api/rep-payments")).status === 401);
    const sup = await account("lists.sup@example.com", "Supplier S", "", "supplier", "SUP-000001");
    const supOffer = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "offer-create", rfqId: "RFQ-000001",
        supplierId: "SUP-000001", side: "supplier", price: "500", currency: "USD" }) });
    ok("the owner records an offer for the supplier", supOffer.status === 200 &&
      String(supOffer.body.id || "").indexOf("OFF-") === 0, supOffer.text.slice(0, 120));
    const supState = await askL("/api/state", { headers: sup });
    ok("the supplier reads its own offer only and no other row of the company",
      supState.status === 200 && supState.body.data.offers.length === 1 &&
      supState.body.data.offers[0].supplierId === "SUP-000001" &&
      supState.body.data.offers[0].id === supOffer.body.id &&
      (supState.body.data.requests || []).length === 0,
      supState.text.slice(0, 160));
    const supPlain = await account("lists.sup2@example.com", "Supplier unlinked", "", "supplier", "");
    const supShips = await askL("/api/logistics", { headers: sup });
    ok("the supplier reads its own shipment register only, scoped, and the page is open",
      supShips.status === 200 && supShips.body.scoped === true &&
      Array.isArray(supShips.body.shipments) && supShips.body.shipments.length === 0 &&
      (await askL("/api/logistics", { headers: supPlain })).status === 403 &&
      (await askL("/api/logistics", { headers: trader })).status === 200 &&
      (await askL("/irx-supplier.html")).status === 200,
      supShips.text.slice(0, 120));
    ok("a supplier records no shipment and no event of a shipment it does not own",
      (await askL("/api/logistics", { method: "POST", headers: sup,
        body: JSON.stringify({ action: "create", dealId: "DEAL-000001" }) })).status === 403 &&
      (await askL("/api/logistics", { method: "POST", headers: supPlain,
        body: JSON.stringify({ action: "event", id: "SHIP-NOPE" }) })).status === 403 &&
      (await askL("/api/logistics", { method: "POST", headers: sup,
        body: JSON.stringify({ action: "event", id: "SHIP-NOPE", code: "in_transit",
          simulated: false }) })).status === 404);

    /* ---- P4: the meeting room, the schedule and the free translation substitute ---- */
    const mtgPeople = [];
    for (let i = 1; i <= 10; i += 1) {
      mtgPeople.push({ name: "Guest " + i, tz: i % 2 ? "Europe/Berlin" : "Asia/Tehran" });
    }
    const mtgStart = Date.now() + 86400000;
    const mtgMade = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "P4 room", dealId: "DEAL-000001",
        startsAt: mtgStart, timezone: "Asia/Tehran", sourceLang: "en",
        targetLang: "fa", participants: mtgPeople }) });
    const mtgId = String((mtgMade.body.meeting || {}).id || "");
    ok("a meeting is created with at least ten participants, its time zone and its case",
      mtgMade.status === 200 && mtgId.indexOf("MTG-") === 0 &&
      mtgMade.body.meeting.participants.length === 11 &&
      mtgMade.body.meeting.dealId === "DEAL-000001" &&
      String(mtgMade.body.meeting.participants[1].localTime).length === 16,
      mtgMade.text.slice(0, 160));
    const mtgRemind = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remind", id: mtgId }) });
    ok("the reminder marks the invited participants once",
      mtgRemind.status === 200 && mtgRemind.body.reminded === 10 &&
      mtgRemind.body.meeting.participants.filter(function (one) {
        return one.remindedAt;
      }).length === 10, mtgRemind.text.slice(0, 120));
    ok("another account reads no meeting by its id and no list of it",
      (await askL("/api/meetings?id=" + encodeURIComponent(mtgId),
        { headers: a })).status === 403 &&
      (await askL("/api/meetings", { headers: a })).body.meetings.length === 0);
    ok("a meeting keeps no private contact detail in its answer",
      mtgMade.text.indexOf("@example.com") === -1 && mtgMade.text.indexOf("lists.") === -1);
    const mtgSlots = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "propose", zones: ["Asia/Tehran", "Europe/Berlin"],
        from: Date.now(), days: 2 }) });
    ok("the schedule proposes slots inside each participant's working hours",
      mtgSlots.status === 200 && Array.isArray(mtgSlots.body.slots) &&
      mtgSlots.body.slots.length > 0, mtgSlots.text.slice(0, 120));
    const mtgClash = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "P4 clash room", startsAt: mtgStart,
        timezone: "UTC", durationMin: 60, participants: mtgPeople.slice(0, 2) }) });
    const mtgClashId = String((mtgClash.body.meeting || {}).id || "");
    const mtgSuggest = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "propose", id: mtgId, from: Date.now(), days: 2 }) });
    const mtgMoveClash = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reschedule", id: mtgClashId, startsAt: mtgStart }) });
    const mtgMove = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reschedule", id: mtgClashId,
        startsAt: mtgStart + 14400000 }) });
    ok("a created meeting reports its clash and free slots, moving onto a clash is refused, and a free time moves it",
      mtgClash.status === 200 && mtgClashId.indexOf("MTG-") === 0 &&
      mtgClash.body.conflicts.some(function (one) { return one.id === mtgId; }) &&
      mtgClash.body.alternatives.length > 0 &&
      mtgSuggest.status === 200 && mtgSuggest.body.busy >= 1 &&
      mtgSuggest.body.slots.length > 0 &&
      mtgSuggest.body.slots.every(function (one) {
        return one.at >= mtgStart + 3600000 || one.end <= mtgStart;
      }) &&
      mtgMoveClash.status === 409 && mtgMoveClash.body.conflict === true &&
      mtgMoveClash.body.conflicts.some(function (one) { return one.id === mtgId; }) &&
      mtgMoveClash.body.alternatives.length > 0 &&
      mtgMove.status === 200 && mtgMove.body.meeting.startsAt === mtgStart + 14400000,
      JSON.stringify([mtgClash.status, mtgSuggest.body && mtgSuggest.body.busy,
        mtgMoveClash.status, mtgMove.status]).slice(0, 180));
    const mtgDoc = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-add", id: mtgId, title: "P4 minutes",
        kind: "minutes", text: "The parties agreed on the P4 price." }) });
    const mtgDocBad = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-add", id: mtgId, title: "Bad", kind: "video",
        text: "x" }) });
    const mtgDocSup = await askL("/api/meetings", { method: "POST", headers: sup,
      body: JSON.stringify({ action: "doc-add", id: mtgId, title: "Supplier doc",
        kind: "attachment", text: "not allowed" }) });
    ok("a meeting document is attached by the company and refused to a supplier account",
      mtgDoc.status === 200 && mtgDoc.body.document.id === "MDOC-1" &&
      mtgDoc.body.document.kind === "minutes" &&
      mtgDoc.body.meeting.docs.length === 1 &&
      mtgDocBad.status === 400 && mtgDocSup.status === 403,
      JSON.stringify([mtgDoc.status, mtgDocBad.status, mtgDocSup.status]).slice(0, 160));
    const mtgReadDoc = await askL("/api/meetings?id=" + encodeURIComponent(mtgId),
      { headers: { cookie: owner.cookie } });
    ok("the attached meeting document reads back in the meeting",
      mtgReadDoc.status === 200 && mtgReadDoc.body.meeting.docs.length === 1 &&
      mtgReadDoc.body.meeting.docs[0].text === "The parties agreed on the P4 price.");
    const mtgDocRemove = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-remove", id: mtgId, docId: "MDOC-1" }) });
    const mtgDocGone = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-remove", id: mtgId, docId: "MDOC-1" }) });
    ok("a meeting document is removed once by the company",
      mtgDocRemove.status === 200 && mtgDocRemove.body.meeting.docs.length === 0 &&
      mtgDocGone.status === 404);
    const mtgTr = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "translate", from: "en", to: "fa",
        text: "price and delivery" }) });
    ok("the free translation substitute answers with its method and limit named",
      mtgTr.status === 200 && mtgTr.body.method === "glossary" &&
      mtgTr.body.text.indexOf("قیمت") >= 0 && mtgTr.body.note.length > 0);
    /* ---- round 59: a sensitive meeting waits for the owner. Created waiting, it
       takes no invitation and no reminder; a sales account cannot open it; the
       owner opens it once, and only then does the invitation go out. ---- */
    const mtgSensitive = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Sensitive price room",
        startsAt: Date.now() + 2 * 86400000, timezone: "UTC", durationMin: 45,
        sensitive: true, sensitiveReason: "a price is on the table",
        participants: [{ name: "Sensitive Guest", tz: "Europe/Berlin" }] }) });
    const sensitiveId = String((mtgSensitive.body.meeting || {}).id || "");
    const sensitiveDocWait = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-add", id: sensitiveId, title: "Early",
        kind: "attachment", text: "not yet" }) });
    ok("a sensitive meeting is created waiting for the owner",
      mtgSensitive.status === 200 && sensitiveId.indexOf("MTG-") === 0 &&
      mtgSensitive.body.meeting.status === "awaiting_owner" &&
      mtgSensitive.body.meeting.sensitive === true &&
      mtgSensitive.body.meeting.awaitingOwner === true &&
      mtgSensitive.body.meeting.approval === null &&
      sensitiveDocWait.status === 409 && sensitiveDocWait.body.awaitingOwner === true,
      mtgSensitive.text.slice(0, 160));
    const sensitiveInvite = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", id: sensitiveId,
        participants: [{ name: "Second Guest", tz: "UTC" }] }) });
    const sensitiveRemind = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remind", id: sensitiveId }) });
    ok("a meeting that waits for the owner takes no invitation and sends no reminder",
      sensitiveInvite.status === 409 && sensitiveInvite.body.awaitingOwner === true &&
      sensitiveRemind.status === 409,
      [sensitiveInvite.status, sensitiveRemind.status].join(","));
    const sensitiveSales = await askL("/api/meetings", { method: "POST", headers: a,
      body: JSON.stringify({ action: "approve", id: sensitiveId }) });
    ok("a sales account does not open a sensitive meeting",
      sensitiveSales.status === 403, sensitiveSales.text.slice(0, 140));
    const sensitiveOpen = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: sensitiveId,
        note: "the owner read the price" }) });
    const sensitiveAgain = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: sensitiveId }) });
    const sensitiveMe = await askL("/api/auth/me", { headers: { cookie: owner.cookie } });
    ok("the owner opens it once, and the record keeps who and when",
      sensitiveOpen.status === 200 &&
      sensitiveOpen.body.meeting.status === "scheduled" &&
      sensitiveOpen.body.meeting.awaitingOwner === false &&
      sensitiveOpen.body.meeting.approval &&
      String(sensitiveOpen.body.meeting.approval.by || "").length > 0 &&
      sensitiveOpen.body.meeting.approval.by === String((sensitiveMe.body || {}).user || "") &&
      sensitiveOpen.body.meeting.approval.note === "the owner read the price" &&
      Number(sensitiveOpen.body.meeting.approval.at) > 0 &&
      sensitiveAgain.status === 409,
      JSON.stringify([sensitiveOpen.status, sensitiveAgain.status,
        sensitiveOpen.body.meeting.approval,
        (sensitiveMe.body || {}).user]).slice(0, 200));
    const sensitiveAfter = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", id: sensitiveId,
        participants: [{ name: "Second Guest", tz: "UTC" }] }) });
    ok("once the owner has opened it, the meeting takes its invitation",
      sensitiveAfter.status === 200 && sensitiveAfter.body.added === 1,
      sensitiveAfter.text.slice(0, 140));
    const sensitiveDoc = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "doc-add", id: sensitiveId,
        title: "Opened decision", kind: "decision",
        text: "the decision after opening" }) });
    ok("once the owner has opened it, the sensitive meeting takes its document",
      sensitiveDoc.status === 200 && sensitiveDoc.body.meeting.docs.length === 1 &&
      sensitiveDoc.body.meeting.docs[0].kind === "decision",
      sensitiveDoc.text.slice(0, 140));
    const plainMeeting = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Plain desk meeting",
        startsAt: Date.now() + 3 * 86400000, timezone: "UTC" }) });
    const plainApprove = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: String((plainMeeting.body.meeting || {}).id || "") }) });
    ok("a meeting that is not sensitive is scheduled at once and needs no approval",
      plainMeeting.status === 200 && plainMeeting.body.meeting.status === "scheduled" &&
      plainMeeting.body.meeting.sensitive === false && plainApprove.status === 400,
      [plainMeeting.status, plainApprove.status].join(","));
    const mtgCancelNo = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cancel", id: mtgId }) });
    const mtgCancel = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cancel", id: mtgId, reason: "P4 test" }) });
    const mtgTwice = await askL("/api/meetings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cancel", id: mtgId, reason: "again" }) });
    ok("a cancelled meeting needs its reason and is cancelled once",
      mtgCancelNo.status === 400 && mtgCancel.status === 200 && mtgTwice.status === 409,
      [mtgCancelNo.status, mtgCancel.status, mtgTwice.status].join(","));

    /* ---- round 66: the scoped lists of the company — the companies, the
       shipments, the meetings, the duplicate check and the invoices — read and
       changed by the account that owns the row only. Two accounts with the same
       display name are two people: the stable account id is the key. ---- */
    const sameOne = await account("lists.same.one@example.com", "Same Name Sales", "REP-SAME-ONE");
    const sameTwo = await account("lists.same.two@example.com", "Same Name Sales");
    ok("two accounts with the same display name sign in with their own ids",
      Boolean(sameOne.cookie) && Boolean(sameTwo.cookie) && Boolean(sameOne.id) &&
      Boolean(sameTwo.id) && sameOne.id !== sameTwo.id && sameOne.cookie !== sameTwo.cookie,
      [sameOne.id, sameTwo.id].join("|"));
    const sameEmpty = await askL("/api/parties", { headers: { cookie: sameOne.cookie } });
    ok("a scoped account reads no company before it registers one",
      sameEmpty.status === 200 && (sameEmpty.body.parties || []).length === 0,
      sameEmpty.text.slice(0, 140));
    const sameParty = await askL("/api/parties", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "Same Name Trading Co", country: "DE",
        contact: { name: "Same Name Contact", email: "same.name.contact@example.com" } }) });
    const samePartyId = String((sameParty.body.party || {}).id || "");
    ok("the account that registers a company is linked to it, and the contact stays withheld from it",
      sameParty.status === 200 && samePartyId.indexOf("BUY-") === 0 &&
      (sameParty.body.party.accounts || []).indexOf(sameOne.id) >= 0 &&
      sameParty.body.party.contact === null &&
      String(sameParty.text).indexOf("same.name.contact@example.com") === -1,
      sameParty.text.slice(0, 160));
    const sameCase = await askL("/api/requests", { method: "POST", headers: sameOne,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 5, unit: "kg",
        currency: "USD", destCountry: "DE" }) });
    const sameCaseId = String(sameCase.body.id || "");
    const sameOffer = await askL("/api/action", { method: "POST", headers: sameOne,
      body: JSON.stringify({ type: "offer-create", caseId: sameCaseId, side: "buyer",
        price: "500", currency: "USD", incoterm: "CIF", readyDays: 3, transitDays: 10,
        requestId: "same-name-offer-1" }) });
    const sameOfferId = String(sameOffer.body.id || "");
    const sameDeal = await askL("/api/action", { method: "POST", headers: sameOne,
      body: JSON.stringify({ type: "deal-create", caseId: sameCaseId, offerId: sameOfferId,
        requestId: "same-name-deal-1" }) });
    const sameDealId = String(sameDeal.body.id || "");
    ok("the same-named account opens its own case, offer and deal",
      sameCase.status === 200 && sameCaseId.indexOf("REQ-") === 0 &&
      sameOffer.status === 200 && sameOfferId.indexOf("OFF-") === 0 &&
      sameDeal.status === 200 && sameDealId.indexOf("DEAL-") === 0,
      JSON.stringify([sameCase.status, sameOffer.status, sameDeal.status]).slice(0, 140));
    const sameListOne = await askL("/api/parties", { headers: { cookie: sameOne.cookie } });
    const sameListTwo = await askL("/api/parties", { headers: { cookie: sameTwo.cookie } });
    const sameListOwner = await askL("/api/parties", { headers: { cookie: owner.cookie } });
    ok("the account that registered the company reads its company alone, and the same-named account reads none of it",
      sameListOne.status === 200 && sameListOne.body.parties.length >= 1 &&
      sameListOne.body.parties.every(function (one) { return one.id === samePartyId; }) &&
      sameListTwo.status === 200 && sameListTwo.body.parties.length === 0 &&
      sameListOwner.status === 200 && sameListOwner.body.parties.some(function (one) {
        return one.id === samePartyId && one.accounts.indexOf(sameOne.id) >= 0;
      }),
      JSON.stringify([sameListOne.body.parties.length, sameListTwo.body.parties.length])
        .slice(0, 160));
    ok("another account changes no field of the company it does not act for",
      (await askL("/api/parties", { method: "POST", headers: sameTwo,
        body: JSON.stringify({ action: "status", id: samePartyId, status: "verified" }) })).status === 403 &&
      (await askL("/api/parties", { method: "POST", headers: sameTwo,
        body: JSON.stringify({ action: "product", id: samePartyId, product: "Pistachio kernels",
          status: "verified" }) })).status === 403 &&
      (await askL("/api/parties", { method: "POST", headers: sameOne,
        body: JSON.stringify({ action: "link", id: samePartyId, dealId: ownDealId }) })).status === 403 &&
      (await askL("/api/parties", { method: "POST", headers: sameOne,
        body: JSON.stringify({ action: "link", id: samePartyId, account: b.id }) })).status === 403,
      "statuses " + [samePartyId, ownDealId, b.id].join("|"));
    const sameOwnStatus = await askL("/api/parties", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "status", id: samePartyId, status: "verified" }) });
    const sameOwnProduct = await askL("/api/parties", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "product", id: samePartyId, product: "Pistachio kernels",
        status: "verified" }) });
    const sameOwnLink = await askL("/api/parties", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "link", id: samePartyId, requestId: sameCaseId,
        dealId: sameDealId }) });
    ok("the account that acts for the company changes its status, verifies its product and links its own case and deal",
      sameOwnStatus.status === 200 && sameOwnStatus.body.party.status === "verified" &&
      sameOwnProduct.status === 200 && sameOwnProduct.body.party.products[0].status === "verified" &&
      sameOwnLink.status === 200 &&
      sameOwnLink.body.party.requests.indexOf(sameCaseId) >= 0 &&
      sameOwnLink.body.party.deals.indexOf(sameDealId) >= 0 &&
      sameOwnLink.body.party.accounts.length === 1 && sameOwnLink.body.party.accounts[0] === sameOne.id &&
      sameOwnLink.body.party.contact === null,
      JSON.stringify([sameOwnStatus.status, sameOwnProduct.status, sameOwnLink.status]).slice(0, 160));
    const sameOwnerLink = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "link", id: samePartyId, requestId: ownRequestId,
        dealId: ownDealId }) });
    const sameView = await askL("/api/parties", { headers: { cookie: sameOne.cookie } });
    const sameRow = (sameView.body.parties || []).filter(function (one) {
      return one.id === samePartyId;
    })[0] || {};
    ok("the company view of a scoped account names only its own case and deal, not another account's",
      sameOwnerLink.status === 200 &&
      (sameRow.requests || []).indexOf(sameCaseId) >= 0 &&
      (sameRow.requests || []).indexOf(ownRequestId) === -1 &&
      (sameRow.deals || []).indexOf(sameDealId) >= 0 &&
      (sameRow.deals || []).indexOf(ownDealId) === -1 &&
      (sameRow.accounts || []).length === 1 && sameRow.accounts[0] === sameOne.id &&
      String(sameView.text).indexOf(ownRequestId) === -1 &&
      String(sameView.text).indexOf(ownDealId) === -1,
      JSON.stringify(sameRow).slice(0, 200));
    const sameDedupeTwo = await askL("/api/dedupe", { headers: { cookie: sameTwo.cookie } });
    const sameDedupeOne = await askL("/api/dedupe", { headers: { cookie: sameOne.cookie } });
    ok("a scoped account reads the duplicate check over its own rows only",
      sameDedupeTwo.status === 200 && (sameDedupeTwo.body.groups || []).length === 0 &&
      sameDedupeOne.status === 200 &&
      (sameDedupeOne.body.groups || []).every(function (one) {
        return (one.ids || []).length >= 2 &&
          (one.ids || []).every(function (id) { return id === samePartyId || id === sameDealId; });
      }),
      sameDedupeTwo.text.slice(0, 160));
    const sameShip = await askL("/api/logistics", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "create", dealId: sameDealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: true }) });
    const sameShipId = String((sameShip.body.shipment || {}).id || "");
    ok("a scoped account books a shipment of its own deal",
      sameShip.status === 200 && sameShipId.indexOf("SHP-") === 0,
      sameShip.text.slice(0, 140));
    const sameShipOther = await askL("/api/logistics", { method: "POST", headers: sameTwo,
      body: JSON.stringify({ action: "create", dealId: sameDealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", simulated: true }) });
    ok("another account books no shipment on the deal it does not own",
      sameShipOther.status === 403 && sameShipOther.body.permission === "records:own",
      sameShipOther.text.slice(0, 140));
    const sameShipsOne = await askL("/api/logistics", { headers: { cookie: sameOne.cookie } });
    const sameShipsTwo = await askL("/api/logistics", { headers: { cookie: sameTwo.cookie } });
    ok("the shipment register of a scoped account names its own deal's shipment only, and the other reads none",
      sameShipsOne.status === 200 && sameShipsOne.body.scoped === true &&
      sameShipsOne.body.shipments.length === 1 &&
      sameShipsOne.body.shipments[0].id === sameShipId &&
      sameShipsTwo.status === 200 && sameShipsTwo.body.scoped === true &&
      sameShipsTwo.body.shipments.length === 0,
      JSON.stringify([sameShipsOne.body.shipments.length,
        sameShipsTwo.body.shipments.length]).slice(0, 140));
    const sameShipEventOther = await askL("/api/logistics", { method: "POST", headers: sameTwo,
      body: JSON.stringify({ action: "event", id: sameShipId, code: "in_transit",
        simulated: false }) });
    const sameShipEventOwn = await askL("/api/logistics", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "event", id: sameShipId, code: "in_transit",
        simulated: false }) });
    ok("another account records no event on the shipment it does not own, and its own account does",
      sameShipEventOther.status === 403 && sameShipEventOwn.status === 200 &&
      sameShipEventOwn.body.shipment.status === "in_transit",
      JSON.stringify([sameShipEventOther.status, sameShipEventOwn.status]).slice(0, 120));
    /* ---- round 75: the shipment register filters by the mode it travels ---- */
    const sameShipSea = await askL("/api/logistics?mode=sea",
      { headers: { cookie: sameOne.cookie } });
    const sameShipAir = await askL("/api/logistics?mode=air",
      { headers: { cookie: sameOne.cookie } });
    const sameShipBad = await askL("/api/logistics?mode=teleport",
      { headers: { cookie: sameOne.cookie } });
    ok("round 75: the shipment register filters by the mode it travels and refuses a mode outside the four",
      sameShipSea.status === 200 && sameShipSea.body.shipments.length === 1 &&
      sameShipSea.body.shipments[0].id === sameShipId &&
      sameShipSea.body.filters.mode === "sea" &&
      sameShipAir.status === 200 && sameShipAir.body.shipments.length === 0 &&
      sameShipBad.status === 400,
      JSON.stringify([sameShipSea.status, (sameShipSea.body.shipments || []).length,
        (sameShipAir.body.shipments || []).length, sameShipBad.status]).slice(0, 160));
    const sameMeet = await askL("/api/meetings", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "create", title: "Same-name desk meeting",
        startsAt: Date.now() + 6 * 86400000, timezone: "UTC",
        dealId: ownDealId }) });
    const sameMeetId = String((sameMeet.body.meeting || {}).id || "");
    ok("a meeting linked to another account's deal is refused, and its own deal is accepted",
      sameMeet.status === 403 && sameMeet.body.permission === "records:own",
      sameMeet.text.slice(0, 140));
    const sameMeetOwn = await askL("/api/meetings", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "create", title: "Same-name desk meeting",
        startsAt: Date.now() + 6 * 86400000, timezone: "UTC",
        participants: [{ name: "Guest One", tz: "UTC" }],
        requestId: sameCaseId, dealId: sameDealId }) });
    const sameMeetOwnId = String((sameMeetOwn.body.meeting || {}).id || "");
    const sameMeetTwoList = await askL("/api/meetings", { headers: { cookie: sameTwo.cookie } });
    const sameMeetTwoRead = await askL("/api/meetings?id=" + encodeURIComponent(sameMeetOwnId),
      { headers: { cookie: sameTwo.cookie } });
    const sameMeetTwoAct = await askL("/api/meetings", { method: "POST", headers: sameTwo,
      body: JSON.stringify({ action: "cancel", id: sameMeetOwnId, reason: "not mine" }) });
    ok("a meeting made by one account is read and changed by it alone",
      sameMeetOwn.status === 200 && sameMeetOwnId.indexOf("MTG-") === 0 &&
      sameMeetOwn.body.meeting.participants[0].accountId === sameOne.id &&
      sameMeetOwn.body.meeting.requestId === sameCaseId &&
      sameMeetTwoList.status === 200 && sameMeetTwoList.body.meetings.length === 0 &&
      sameMeetTwoRead.status === 403 && sameMeetTwoAct.status === 403,
      JSON.stringify([sameMeetOwn.status, sameMeetTwoRead.status,
        sameMeetTwoAct.status]).slice(0, 160));
    const sameMeetOneAct = await askL("/api/meetings", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "cancel", id: sameMeetOwnId, reason: "the desk closed" }) });
    ok("the account that made the meeting cancels it",
      sameMeetOneAct.status === 200 &&
      sameMeetOneAct.body.meeting.status === "cancelled",
      sameMeetOneAct.text.slice(0, 140));
    const sameSvc = await askL("/api/services", { method: "POST", headers: sameOne,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Same-name sea freight", destination: "Hamburg", currency: "USD" }) });
    const sameSvcId = String((sameSvc.body.request || {}).id || "");
    const sameSvcListOne = await askL("/api/services", { headers: { cookie: sameOne.cookie } });
    const sameSvcListTwo = await askL("/api/services", { headers: { cookie: sameTwo.cookie } });
    const sameSvcOther = await askL("/api/services", { method: "POST", headers: sameTwo,
      body: JSON.stringify({ action: "compare", id: sameSvcId }) });
    ok("a service request is read and compared by its own representative account only",
      sameSvc.status === 200 && sameSvcId.indexOf("SRV-") === 0 &&
      sameSvcListOne.status === 200 && sameSvcListOne.body.requests.length === 1 &&
      sameSvcListOne.body.requests[0].id === sameSvcId &&
      sameSvcListTwo.status === 200 && sameSvcListTwo.body.requests.length === 0 &&
      sameSvcOther.status === 403,
      JSON.stringify([sameSvc.status, sameSvcListOne.body.requests.length,
        sameSvcListTwo.body.requests.length, sameSvcOther.status]).slice(0, 160));
    const sameInvoices = await askL("/api/invoices", { headers: { cookie: sameOne.cookie } });
    const sameInvoiceDeal = await askL("/api/invoices?deal=" + encodeURIComponent(sameDealId),
      { headers: { cookie: sameOne.cookie } });
    ok("a scoped account reads no invoice register and no invoice of its deal: the money is the company's",
      sameInvoices.status === 403 && sameInvoices.body.permission === "cost:read" &&
      sameInvoiceDeal.status === 403, sameInvoices.text.slice(0, 140));

    /* ---- round 69: the brokerage boundary over HTTP. IRX introduces the two
       sides of a trade and owns no goods, holds no inventory and runs no
       warehouse, and buys nothing to resell: the model and its data contract are
       published, a payload is answered with the rule it breaks, and the five
       write routes refuse a record that makes IRX an owner or a stockholder
       before anything is written. ---- */
    const bkrAnon = await askL("/api/broker");
    const bkrOwner = await askL("/api/broker", { headers: { cookie: owner.cookie } });
    const bkrModel = (bkrOwner.body && bkrOwner.body.model) || {};
    const bkrStatement = (bkrOwner.body && bkrOwner.body.statement) || {};
    const bkrContract = (bkrOwner.body && bkrOwner.body.contract) || {};
    ok("the platform publishes its brokerage model and the data contract of the fields it never carries",
      bkrAnon.status === 401 && bkrOwner.status === 200 &&
      bkrOwner.body.ok === true && bkrModel.role === "introducer" &&
      bkrModel.ownsGoods === false && bkrModel.resellsGoods === false &&
      bkrModel.holdsInventory === false && bkrModel.runsWarehouse === false &&
      String(bkrStatement.statement || "").indexOf("owns no goods") > 0 &&
      (bkrStatement.prohibitions || []).length === 3 &&
      (bkrStatement.prohibitions || []).map(function (one) { return one.rule; })
        .join(",") === "no-goods-ownership,no-inventory,no-resale" &&
      Array.isArray(bkrContract.fields) && bkrContract.fields.length >= 6 &&
      bkrContract.version === 2 && bkrContract.limits &&
      bkrContract.limits.maxDepth === 8 && bkrContract.limits.maxNodes === 12000 &&
      bkrContract.fields.every(function (one) {
        return Boolean(one.name) && Boolean(one.accepts) && Boolean(one.refused);
      }),
      bkrOwner.text.slice(0, 220));
    const bkrOwnership = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { goodsOwnership: "IRX" } }) });
    const bkrInventory = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { inventory: 500 } }) });
    const bkrResale = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { goods: { resalePrice: 1200 } } }) });
    const bkrClean = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { product: "Pistachio kernels", qty: 12,
        goodsOwnership: "supplier", resale: false, inventory: null } }) });
    ok("a payload is answered with the rule it breaks, and one that names the counterparty passes",
      bkrOwnership.status === 400 && bkrOwnership.body.rule === "no-goods-ownership" &&
      bkrOwnership.body.field === "goodsOwnership" &&
      bkrInventory.status === 400 && bkrInventory.body.rule === "no-inventory" &&
      bkrResale.status === 400 && bkrResale.body.rule === "no-resale" &&
      bkrResale.body.field === "resalePrice" &&
      bkrClean.status === 200 && bkrClean.body.allowed === true,
      JSON.stringify([bkrOwnership.body, bkrInventory.body, bkrResale.body]).slice(0, 240));
    /* round 70: the check walks the whole payload — nested objects and arrays
       at any depth, alternate names and the limits of depth and size — and a
       clean nested payload still passes */
    const bkrDeep = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { order: { lines: [{ sku: "A" },
        { lots: [{ Inventory_Qty: 5 }] }] } } }) });
    const bkrAlias = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { goods_ownership: "IRX" } }) });
    const bkrArray = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { items: [{ resale_price: 99 }] } }) });
    let bkrTooDeepBody = { inventory: 1 };
    for (let d = 0; d < 8; d += 1) bkrTooDeepBody = { layer: bkrTooDeepBody };
    const bkrTooDeep = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: bkrTooDeepBody }) });
    const bkrDeepClean = await askL("/api/broker", { method: "POST", headers: owner,
      body: JSON.stringify({ record: { order: { lines: [{ goodsOwnership: "supplier",
        note: "stock of goods", inventory: null, resale: false }] } } }) });
    ok("the boundary walks nested objects and arrays to any depth, matches every alternate name and refuses a payload past its limits",
      bkrDeep.status === 400 && bkrDeep.body.rule === "no-inventory" &&
      bkrDeep.body.field === "Inventory_Qty" &&
      bkrDeep.body.path === "order.lines[1].lots[0].Inventory_Qty" &&
      bkrAlias.status === 400 && bkrAlias.body.rule === "no-goods-ownership" &&
      bkrAlias.body.field === "goods_ownership" &&
      bkrArray.status === 400 && bkrArray.body.rule === "no-resale" &&
      bkrArray.body.field === "resale_price" &&
      bkrTooDeep.status === 400 && bkrTooDeep.body.rule === "payload-too-deep" &&
      bkrDeepClean.status === 200 && bkrDeepClean.body.allowed === true,
      JSON.stringify([bkrDeep.body, bkrAlias.body, bkrArray.body, bkrTooDeep.body]).slice(0, 260));
    const bkrContact = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "contact-create", name: "Round 69 owner",
        goodsOwnership: "IRX" }) });
    const bkrCase = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio", qty: 5, inventory: 100 }) });
    const bkrListing = await askL("/api/listings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", product: "Round 69 stock lot",
        stock: 40, currency: "USD" }) });
    const bkrParty = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "Round 69 reseller", resale: true }) });
    const bkrService = await askL("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Round 69 warehouse lot", warehouse: "Bandar Abbas" }) });
    ok("the record, case, listing, company and service routes refuse a goods-owning or inventory field with its rule",
      bkrContact.status === 400 && bkrContact.body.rule === "no-goods-ownership" &&
      bkrCase.status === 400 && bkrCase.body.rule === "no-inventory" &&
      bkrListing.status === 400 && bkrListing.body.rule === "no-inventory" &&
      bkrParty.status === 400 && bkrParty.body.rule === "no-resale" &&
      bkrService.status === 400 && bkrService.body.rule === "no-inventory",
      JSON.stringify([bkrContact.status, bkrCase.status, bkrListing.status,
        bkrParty.status, bkrService.status]).slice(0, 200));
    const bkrDeepWrite = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "contact-create", name: "Round 70 nested",
        meta: { order: { lines: [{ Inventory_Qty: 2 }] } } }) });
    const bkrDeepCase = await askL("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio", qty: 7,
        delivery: { notes: [{ bin_location: "B-2" }] } }) });
    ok("a forbidden field nested in an object or an array refuses the record and the case before anything is written",
      bkrDeepWrite.status === 400 && bkrDeepWrite.body.rule === "no-inventory" &&
      bkrDeepWrite.body.field === "Inventory_Qty" &&
      bkrDeepWrite.body.path === "meta.order.lines[0].Inventory_Qty" &&
      bkrDeepCase.status === 400 && bkrDeepCase.body.rule === "no-inventory" &&
      bkrDeepCase.body.field === "bin_location" &&
      bkrDeepCase.body.path === "delivery.notes[0].bin_location",
      JSON.stringify([bkrDeepWrite.body, bkrDeepCase.body]).slice(0, 220));
    const bkrNestedKept = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "contact-create", name: "Round 70 broker",
        company: "Round 70 introduced company", email: "round70.broker@example.com",
        meta: { order: { lines: [{ goodsOwnership: "supplier",
          note: "stock of goods", inventory: null }] } } }) });
    const bkrState = await askL("/api/state", { headers: { cookie: owner.cookie } });
    const bkrData = (bkrState.body && bkrState.body.data) || {};
    const bkrContacts = (bkrData.contacts || []).filter(function (one) {
      return one && one.name === "Round 69 owner";
    });
    const bkrDeepContacts = (bkrData.contacts || []).filter(function (one) {
      return one && one.name === "Round 70 nested";
    });
    const bkrCases = (bkrData.requests || []).filter(function (one) {
      return one && one.product === "Pistachio" && Number(one.qty) === 5 &&
        one.inventory !== undefined;
    });
    const bkrDeepCases = (bkrData.requests || []).filter(function (one) {
      return one && one.product === "Pistachio" && Number(one.qty) === 7;
    });
    const bkrNestedRow = (bkrData.contacts || []).filter(function (one) {
      return one && one.name === "Round 70 broker";
    });
    const bkrKept = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "contact-create", name: "Round 69 broker",
        company: "Round 69 introduced company", email: "round69.broker@example.com" }) });
    ok("a refused write leaves no record behind, a clean nested write is kept and an introducing record is still kept",
      bkrContacts.length === 0 && bkrDeepContacts.length === 0 &&
      bkrCases.length === 0 && bkrDeepCases.length === 0 &&
      bkrNestedKept.status === 200 && bkrNestedRow.length === 1 &&
      bkrKept.status === 200,
      JSON.stringify([bkrContacts.length, bkrDeepContacts.length, bkrCases.length,
        bkrDeepCases.length, bkrNestedKept.status]).slice(0, 160));

    /* ---- round 71: the market registry and its settings. The owner adds a
       country and trade path without a code change, sets its currency, language
       and appearance, opens or closes it, and takes it off; every signed-in
       account reads the list, and a case for a closed market is refused with
       rule market-inactive. ---- */
    const mktAnon = await askL("/api/markets");
    const mktSalesGet = await askL("/api/markets", { headers: { cookie: a.cookie } });
    const mktBadFilter = await askL("/api/markets?active=maybe", { headers: { cookie: owner.cookie } });
    const mktSalesPost = await askL("/api/markets", { method: "POST", headers: a,
      body: JSON.stringify({ action: "add", country: "DE", path: "export",
        currency: "EUR" }) });
    const mktBadCountry = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DEU", path: "export" }) });
    const mktBadPath = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "space" }) });
    const mktBadCurrency = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export", currency: "EURO" }) });
    const mktBadLanguage = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export", language: "de" }) });
    const mktBadLook = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export", appearance: "neon" }) });
    ok("the market registry is read by a signed-in account, refused without a session, and only the owner writes",
      mktAnon.status === 401 && mktSalesGet.status === 200 &&
      mktBadFilter.status === 400 &&
      mktSalesPost.status === 403 && mktSalesPost.body.permission === "state:read" &&
      String(mktSalesPost.body.error || "").indexOf("owner") > 0 &&
      mktBadCountry.status === 400 && mktBadPath.status === 400 &&
      mktBadCurrency.status === 400 && mktBadLanguage.status === 400 &&
      mktBadLook.status === 400,
      JSON.stringify([mktAnon.status, mktSalesGet.status, mktSalesPost.status,
        mktBadCountry.status, mktBadPath.status]).slice(0, 200));
    const mktAdded = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "DE", path: "export",
        currency: "EUR", language: "en", appearance: "dark",
        name: "Germany export", note: "round 71 market" }) });
    const mktDup = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "de", path: "export" }) });
    const mktListed = await askL("/api/markets?country=DE&path=export&active=1",
      { headers: { cookie: owner.cookie } });
    const mktWrong = await askL("/api/markets?country=DE&path=domestic",
      { headers: { cookie: owner.cookie } });
    ok("the owner adds a country and trade path without a code change, with its currency, language and appearance",
      mktAdded.status === 200 && mktAdded.body.market.id === "MKT-DE-export" &&
      mktAdded.body.market.active === true &&
      mktAdded.body.market.currency === "EUR" &&
      mktAdded.body.market.language === "en" &&
      mktAdded.body.market.appearance === "dark" &&
      mktAdded.body.audit[0].action === "market.create" &&
      mktDup.status === 409 &&
      mktListed.status === 200 && mktListed.body.count === 1 &&
      mktListed.body.markets[0].country === "DE" &&
      (mktListed.body.paths || []).indexOf("export") !== -1 &&
      mktWrong.status === 200 && mktWrong.body.count === 0,
      JSON.stringify([mktAdded.status, mktAdded.body && mktAdded.body.market,
        mktDup.status]).slice(0, 200));
    const mktEdit = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: "MKT-DE-export", currency: "USD",
        language: "fa", appearance: "light", name: "Germany export v2",
        active: false }) });
    const mktEditCountry = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: "MKT-DE-export", country: "AT" }) });
    const mktEditUnknown = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: "MKT-XX-export", currency: "USD" }) });
    const mktNoId = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", currency: "USD" }) });
    const mktClosed = await askL("/api/markets?country=DE&active=0",
      { headers: { cookie: owner.cookie } });
    const mktOpenList = await askL("/api/markets?country=DE&active=1",
      { headers: { cookie: owner.cookie } });
    ok("the owner changes the settings and closes a market, and its country and path stay as they were",
      mktEdit.status === 200 && mktEdit.body.market.currency === "USD" &&
      mktEdit.body.market.language === "fa" &&
      mktEdit.body.market.appearance === "light" &&
      mktEdit.body.market.name === "Germany export v2" &&
      mktEdit.body.market.active === false &&
      mktEdit.body.audit[0].action === "market.edit" &&
      mktEditCountry.status === 400 && mktEditUnknown.status === 404 &&
      mktNoId.status === 400 &&
      mktClosed.status === 200 && mktClosed.body.count === 1 &&
      mktOpenList.status === 200 && mktOpenList.body.count === 0,
      JSON.stringify([mktEdit.status, mktEditCountry.status, mktEditUnknown.status,
        mktClosed.body && mktClosed.body.count]).slice(0, 200));
    const mktCaseClosed = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 3, path: "export",
        destCountry: "DE" }) });
    ok("a case for a market the owner closed is refused with rule market-inactive",
      mktCaseClosed.status === 400 &&
      String(mktCaseClosed.body.error || "").indexOf("market-inactive") > 0,
      mktCaseClosed.text.slice(0, 160));
    const mktToggle = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "toggle", id: "MKT-DE-export" }) });
    const mktCaseOpen = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 3, path: "export",
        destCountry: "DE" }) });
    ok("the owner opens the market again and the case is accepted",
      mktToggle.status === 200 && mktToggle.body.market.active === true &&
      mktToggle.body.audit[0].action === "market.edit" &&
      mktCaseOpen.status === 200 && Boolean(mktCaseOpen.body.id),
      JSON.stringify([mktToggle.status,
        mktToggle.body && mktToggle.body.market && mktToggle.body.market.active,
        mktCaseOpen.status]).slice(0, 160));
    const mktRemoved = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: "MKT-DE-export" }) });
    const mktGone = await askL("/api/markets", { headers: { cookie: owner.cookie } });
    const mktRemoveAgain = await askL("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: "MKT-DE-export" }) });
    ok("the owner takes the market off and it leaves the list, with its audit line",
      mktRemoved.status === 200 && mktRemoved.body.id === "MKT-DE-export" &&
      mktRemoved.body.audit[0].action === "market.remove" &&
      mktGone.status === 200 && (mktGone.body.markets || []).every(function (one) {
        return one.id !== "MKT-DE-export";
      }) && mktRemoveAgain.status === 404,
      JSON.stringify([mktRemoved.status, mktRemoveAgain.status,
        mktGone.body && mktGone.body.count]).slice(0, 160));

    /* ---- round 72: the country restrictions the owner keeps. One record per
       country with its reason and optional paths; only the owner adds or takes
       it off; a restricted country is refused in a case, an offer and a company
       with 403 and rule country-restricted, and the refusal is in the Audit
       trail. ---- */
    const rstCase = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 4, path: "export",
        destCountry: "ZY" }) });
    const rstCaseId = String((rstCase.body && rstCase.body.id) || "");
    const rstAnon = await askL("/api/restrictions");
    const rstSalesGet = await askL("/api/restrictions", { headers: { cookie: a.cookie } });
    const rstSalesAdd = await askL("/api/restrictions", { method: "POST", headers: a,
      body: JSON.stringify({ action: "add", country: "ZY", reason: "sales" }) });
    const rstNoReason = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "ZY", reason: "" }) });
    const rstBadCountry = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "ZYA", reason: "test" }) });
    const rstBadPath = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "ZY", reason: "test", paths: ["space"] }) });
    const rstAdded = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "ZY", reason: "round 72 restriction",
        paths: ["export"] }) });
    const rstDup = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "zy", reason: "again" }) });
    ok("the country restriction list is read by a signed-in account, refused without a session, and only the owner writes",
      rstCase.status === 200 && rstAnon.status === 401 && rstSalesGet.status === 200 &&
      rstSalesAdd.status === 403 && rstSalesAdd.body.permission === "state:read" &&
      rstNoReason.status === 400 && rstBadCountry.status === 400 &&
      rstBadPath.status === 400 &&
      rstAdded.status === 200 && rstAdded.body.restriction.id === "RST-ZY" &&
      rstAdded.body.restriction.country === "ZY" &&
      rstAdded.body.restriction.paths.join(",") === "export" &&
      rstAdded.body.audit[0].action === "restriction.add" && rstDup.status === 409,
      JSON.stringify([rstAnon.status, rstSalesAdd.status, rstNoReason.status,
        rstBadCountry.status, rstAdded.status, rstDup.status]).slice(0, 200));
    const rstListed = await askL("/api/restrictions?country=ZY",
      { headers: { cookie: owner.cookie } });
    const rstCaseBlocked = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 4, path: "export",
        destCountry: "ZY" }) });
    const rstPartyBlocked = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer", company: "ZY Trading",
        country: "ZY" }) });
    const rstActionBlocked = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "request-create", product: "Pistachio kernels",
        qty: 4, path: "export", destCountry: "ZY", buyer: "ZY Buyer" }) });
    const rstOfferBlocked = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "offer-create", caseId: rstCaseId, side: "buyer",
        price: "1200", currency: "USD" }) });
    const rstAudit = await askL("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const rstBlocks = ((rstAudit.body && rstAudit.body.trail) || []).filter(function (one) {
      return one.action === "restriction.block" && one.source === "restriction" &&
        String(one.note || "").indexOf("country-restricted") > 0;
    });
    ok("a restricted country is refused in a case, an offer and a company with 403 and its rule, and the refusal is in the Audit trail",
      rstListed.status === 200 && rstListed.body.count === 1 &&
      rstCaseBlocked.status === 403 && rstCaseBlocked.body.rule === "country-restricted" &&
      String(rstCaseBlocked.body.error || "").indexOf("round 72 restriction") > 0 &&
      rstPartyBlocked.status === 403 && rstPartyBlocked.body.rule === "country-restricted" &&
      rstActionBlocked.status === 403 && rstActionBlocked.body.rule === "country-restricted" &&
      rstOfferBlocked.status === 403 && rstOfferBlocked.body.rule === "country-restricted" &&
      rstBlocks.length >= 4,
      JSON.stringify([rstCaseBlocked.status, rstPartyBlocked.status,
        rstActionBlocked.status, rstOfferBlocked.status,
        rstBlocks.length]).slice(0, 200));
    const rstRemoved = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: "RST-ZY" }) });
    const rstOfferOpen = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "offer-create", caseId: rstCaseId, side: "buyer",
        price: "1200", currency: "USD" }) });
    const rstCaseOpen = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 4, path: "export",
        destCountry: "ZY" }) });
    const rstCaseOpenId = String((rstCaseOpen.body && rstCaseOpen.body.id) || "");
    const rstGone = await askL("/api/restrictions", { headers: { cookie: owner.cookie } });
    const rstRemoveAgain = await askL("/api/restrictions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: "RST-ZY" }) });
    await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "request-delete", id: rstCaseId,
        requestId: "round72-rm-1" }) });
    if (rstCaseOpenId && rstCaseOpenId !== rstCaseId) {
      await askL("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify({ type: "request-delete", id: rstCaseOpenId,
          requestId: "round72-rm-2" }) });
    }
    ok("the owner takes the restriction off and the case, the offer and the case again are accepted",
      rstRemoved.status === 200 && rstRemoved.body.id === "RST-ZY" &&
      rstRemoved.body.audit[0].action === "restriction.remove" &&
      rstOfferOpen.status === 200 && rstCaseOpen.status === 200 &&
      rstGone.status === 200 && rstGone.body.count === 0 &&
      rstRemoveAgain.status === 404,
      JSON.stringify([rstRemoved.status, rstOfferOpen.status, rstCaseOpen.status,
        rstGone.body && rstGone.body.count, rstRemoveAgain.status]).slice(0, 160));

    /* ---- round 83: the banners of the site. The owner records a banner with
       its placement (the home page, the freight services or the air services),
       the day it starts, the day it ends and the owner in the record; every
       signed-in account reads the list; the public route shows only the
       banners whose days include the day asked, only at their own placement,
       and only their public words (no owner, no note). ---- */
    const bnrAnon = await askL("/api/banners");
    const bnrSalesBefore = await askL("/api/banners", { headers: { cookie: a.cookie } });
    const bnrSalesPost = await askL("/api/banners", { method: "POST", headers: a,
      body: JSON.stringify({ action: "create", title: "Sales banner", placement: "home",
        starts: "2026-12-01", ends: "2026-12-31" }) });
    const bnrBadPlace = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 bad place", placement: "roof",
        starts: "2026-12-01", ends: "2026-12-31" }) });
    const bnrBadTitle = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "ab", placement: "home",
        starts: "2026-12-01", ends: "2026-12-31" }) });
    const bnrBadDay = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 bad day", placement: "home",
        starts: "2026-02-30", ends: "2026-12-31" }) });
    const bnrBadOrder = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 bad order", placement: "home",
        starts: "2026-12-31", ends: "2026-12-01" }) });
    const bnrBadAction = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", title: "Round 83 bad action",
        placement: "home", starts: "2026-12-01", ends: "2026-12-31" }) });
    const bnrNoId = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove" }) });
    const bnrHome = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 home banner",
        placement: "home", starts: "2026-12-01", ends: "2026-12-31",
        note: "private note of the owner" }) });
    const bnrHomeId = String((bnrHome.body && bnrHome.body.banner &&
      bnrHome.body.banner.id) || "");
    const bnrFreight = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 freight banner",
        placement: "freight", starts: "2026-12-10", ends: "2026-12-20" }) });
    const bnrFreightId = String((bnrFreight.body && bnrFreight.body.banner &&
      bnrFreight.body.banner.id) || "");
    const bnrAir = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 83 air banner",
        placement: "air", starts: "2026-12-10", ends: "2026-12-20" }) });
    const bnrAirId = String((bnrAir.body && bnrAir.body.banner &&
      bnrAir.body.banner.id) || "");
    ok("a banner is recorded by the owner only, with a placement, two real days and the owner in the record",
      bnrAnon.status === 401 && bnrSalesBefore.status === 200 &&
      bnrSalesBefore.body.count === 0 &&
      bnrSalesPost.status === 403 && bnrSalesPost.body.permission === "state:read" &&
      String(bnrSalesPost.body.error || "").indexOf("owner") > 0 &&
      bnrBadPlace.status === 400 && bnrBadTitle.status === 400 &&
      bnrBadDay.status === 400 && bnrBadOrder.status === 400 &&
      bnrBadAction.status === 400 && bnrNoId.status === 400 &&
      bnrHome.status === 200 && bnrHomeId.indexOf("BNR-") === 0 &&
      bnrHome.body.banner.placement === "home" &&
      bnrHome.body.banner.starts === "2026-12-01" &&
      bnrHome.body.banner.ends === "2026-12-31" &&
      bnrHome.body.banner.owner === "USR-OWNER" &&
      bnrHome.body.banner.status === "active" &&
      bnrHome.body.audit[0].action === "banner.create" &&
      bnrHome.body.audit[0].recordTable === "banners" &&
      bnrHome.body.audit[0].source === "banner" &&
      bnrHome.body.audit[0].actor === "USR-OWNER" &&
      bnrHome.body.audit[0].role === "owner" &&
      bnrFreight.status === 200 && bnrAir.status === 200,
      JSON.stringify([bnrAnon.status, bnrSalesPost.status, bnrBadPlace.status,
        bnrHome.status, bnrHome.body && bnrHome.body.error]).slice(0, 240));

    const bnrPublic = await askL("/api/public/banners?placement=home&day=2026-12-15");
    const bnrBefore = await askL("/api/public/banners?placement=home&day=2026-11-30");
    const bnrFirst = await askL("/api/public/banners?placement=home&day=2026-12-01");
    const bnrLast = await askL("/api/public/banners?placement=home&day=2026-12-31");
    const bnrAfter = await askL("/api/public/banners?placement=home&day=2027-01-01");
    const bnrFreightRead = await askL("/api/public/banners?placement=freight&day=2026-12-15");
    const bnrAirRead = await askL("/api/public/banners?placement=air&day=2026-12-15");
    const bnrPublicToday = await askL("/api/public/banners?placement=home");
    const bnrBadPlacement = await askL("/api/public/banners?placement=roof");
    const bnrNoPlacement = await askL("/api/public/banners");
    const bnrBadReadDay = await askL("/api/public/banners?placement=home&day=2026-02-30");
    ok("the public banners show a banner only at its own placement and on the days its own window includes, and only its public words",
      bnrPublic.status === 200 && bnrPublic.body.ok === true &&
      bnrPublic.body.count === 1 && bnrPublic.body.items.length === 1 &&
      bnrPublic.body.items[0].id === bnrHomeId &&
      bnrPublic.body.items[0].title === "Round 83 home banner" &&
      bnrPublic.body.items[0].placement === "home" &&
      bnrPublic.body.filters.placement === "home" &&
      bnrPublic.body.filters.day === "2026-12-15" &&
      bnrPublic.text.indexOf("private note of the owner") === -1 &&
      bnrPublic.text.indexOf("USR-OWNER") === -1 &&
      bnrPublic.body.items.every(function (one) {
        return Object.keys(one).sort().join(",") === "ends,id,placement,starts,title";
      }) &&
      bnrBefore.body.count === 0 && bnrFirst.body.count === 1 &&
      bnrLast.body.count === 1 && bnrAfter.body.count === 0 &&
      bnrFreightRead.status === 200 && bnrFreightRead.body.count === 1 &&
      bnrFreightRead.body.items[0].title === "Round 83 freight banner" &&
      bnrAirRead.status === 200 && bnrAirRead.body.count === 1 &&
      bnrAirRead.body.items[0].title === "Round 83 air banner" &&
      bnrPublicToday.status === 200 && bnrPublicToday.body.ok === true &&
      bnrPublicToday.body.filters.day.indexOf("20") === 0 &&
      bnrBadPlacement.status === 400 && bnrNoPlacement.status === 400 &&
      bnrBadReadDay.status === 400,
      JSON.stringify([bnrPublic.status, bnrPublic.body && bnrPublic.body.count,
        bnrFreightRead.body && bnrFreightRead.body.count,
        bnrAirRead.body && bnrAirRead.body.count, bnrBadPlacement.status,
        bnrNoPlacement.status, bnrBadReadDay.status]).slice(0, 240));

    const bnrListSales = await askL("/api/banners", { headers: { cookie: a.cookie } });
    const bnrListAll = await askL("/api/banners?placement=home",
      { headers: { cookie: owner.cookie } });
    const bnrListBad = await askL("/api/banners?placement=roof",
      { headers: { cookie: owner.cookie } });
    const bnrAudit = await askL("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const bnrTrail = (bnrAudit.body && bnrAudit.body.trail) || [];
    ok("every signed-in account reads the banners, and the owner's recording of one is in the Audit trail",
      bnrListSales.status === 200 && bnrListSales.body.ok === true &&
      bnrListSales.body.count === 3 &&
      bnrListSales.body.placements.join(",") === "home,freight,air" &&
      bnrListAll.status === 200 && bnrListAll.body.count === 1 &&
      bnrListAll.body.banners[0].id === bnrHomeId &&
      bnrListBad.status === 400 &&
      bnrTrail.some(function (one) {
        return one && one.action === "banner.create" && one.recordId === bnrHomeId &&
          one.table === "banners" && one.source === "banner" &&
          one.actor === "USR-OWNER" && one.role === "owner";
      }),
      JSON.stringify([bnrListSales.status, bnrListSales.body && bnrListSales.body.count,
        bnrListAll.body && bnrListAll.body.count, bnrListBad.status]).slice(0, 200));

    const bnrSalesRemove = await askL("/api/banners", { method: "POST", headers: a,
      body: JSON.stringify({ action: "remove", id: bnrHomeId }) });
    const bnrUnknownRemove = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: "BNR-NOPE" }) });
    const bnrRemoved = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: bnrHomeId }) });
    const bnrRemovedAgain = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: bnrHomeId }) });
    const bnrGone = await askL("/api/public/banners?placement=home&day=2026-12-15");
    const bnrLeft = await askL("/api/banners", { headers: { cookie: owner.cookie } });
    const bnrAuditAfter = await askL("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const bnrTrailAfter = (bnrAuditAfter.body && bnrAuditAfter.body.trail) || [];
    ok("only the owner takes a banner off, and a removed banner leaves the public list with its removal in the Audit trail",
      bnrSalesRemove.status === 403 && bnrSalesRemove.body.permission === "state:read" &&
      bnrUnknownRemove.status === 404 &&
      bnrRemoved.status === 200 && bnrRemoved.body.id === bnrHomeId &&
      bnrRemoved.body.audit[0].action === "banner.remove" &&
      bnrRemovedAgain.status === 404 &&
      bnrGone.status === 200 && bnrGone.body.count === 0 &&
      bnrLeft.status === 200 && bnrLeft.body.count === 2 &&
      bnrTrailAfter.some(function (one) {
        return one && one.action === "banner.remove" && one.recordId === bnrHomeId &&
          one.table === "banners" && one.source === "banner";
      }),
      JSON.stringify([bnrSalesRemove.status, bnrUnknownRemove.status, bnrRemoved.status,
        bnrRemovedAgain.status, bnrGone.body && bnrGone.body.count,
        bnrLeft.body && bnrLeft.body.count]).slice(0, 200));
    await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: bnrFreightId }) });
    await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: bnrAirId }) });

    /* ---- round 73: the one party registry with its kinds (buyer, supplier,
       provider, forwarder) and the one taxonomy — country, category, product,
       activity — in the parties, the cases, the listings and the offers. A
       filter narrows only what the caller already reads. ---- */
    const taxBuyer = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Round 73 Buyer Co",
        country: "IR", category: "Nuts", activity: "Wholesale",
        products: ["Pistachio kernels"] }) });
    const taxProvider = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "provider", company: "Round 73 Lines Co",
        country: "ir", category: "Nuts", activity: "Logistics",
        products: ["Pistachio kernels"], publicAlias: "Gulf Nuts Lines" }) });
    const taxForwarder = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "forwarder", company: "Round 73 Forwarder Co",
        country: "TR", activity: "Logistics", products: ["Saffron"] }) });
    const taxBadKind = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "broker", company: "Round 73 Broker Co",
        country: "IR" }) });
    const taxProviderId = String((taxProvider.body && taxProvider.body.party &&
      taxProvider.body.party.id) || "");
    const taxForwarderId = String((taxForwarder.body && taxForwarder.body.party &&
      taxForwarder.body.party.id) || "");
    /* The products of a party are its own verified/pending list, not the words
       of its registration: each one is added through the same action. */
    const taxProviderProduct = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "product", id: taxProviderId,
        product: "Pistachio kernels" }) });
    const taxForwarderProduct = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "product", id: taxForwarderId,
        product: "Saffron" }) });
    ok("round 73: the one registry registers a buyer, a provider and a forwarder with a public alias and refuses another kind",
      taxBuyer.status === 200 &&
      String((taxBuyer.body.party && taxBuyer.body.party.id) || "").indexOf("BUY-") === 0 &&
      taxProvider.status === 200 && taxProviderId.indexOf("PRV-") === 0 &&
      taxProvider.body.party.publicAlias === "Gulf Nuts Lines" &&
      taxProvider.body.party.taxonomy.country === "IR" &&
      taxProvider.body.party.taxonomy.category === "nuts" &&
      taxProvider.body.party.taxonomy.activity === "logistics" &&
      taxProviderProduct.status === 200 && taxForwarderProduct.status === 200 &&
      taxForwarder.status === 200 && taxForwarderId.indexOf("FWD-") === 0 &&
      taxBadKind.status === 400 &&
      String(taxBadKind.body.error || "").indexOf("provider or a forwarder") > 0,
      JSON.stringify([taxBuyer.status, taxProvider.status, taxForwarder.status,
        taxBadKind.status]).slice(0, 200));
    const taxPartyHit = await askL("/api/parties?kind=provider&country=ir&product=" +
      encodeURIComponent("Pistachio kernels") + "&activity=logistics",
      { headers: { cookie: owner.cookie } });
    const taxPartyMiss = await askL("/api/parties?kind=provider&country=TR",
      { headers: { cookie: owner.cookie } });
    const taxPartyBad = await askL("/api/parties?kind=broker",
      { headers: { cookie: owner.cookie } });
    const taxSalesParties = await askL("/api/parties?kind=provider&country=IR",
      { headers: { cookie: a.cookie } });
    ok("round 73: the party list filters by kind, country, product and activity after the scope, and another account reads none of the owner's",
      taxPartyHit.status === 200 && taxPartyHit.body.parties.length === 1 &&
      taxPartyHit.body.parties[0].id === taxProviderId &&
      taxPartyHit.body.kinds.indexOf("forwarder") >= 0 &&
      taxPartyHit.body.filters.country === "IR" &&
      taxPartyMiss.status === 200 && taxPartyMiss.body.parties.length === 0 &&
      taxPartyBad.status === 400 &&
      taxSalesParties.status === 200 && taxSalesParties.body.parties.length === 0,
      JSON.stringify([taxPartyHit.status, (taxPartyHit.body.parties || []).length,
        (taxPartyMiss.body.parties || []).length,
        (taxSalesParties.body.parties || []).length]).slice(0, 200));
    const taxCase = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 2, path: "export",
        destCountry: "IR", category: "Nuts", activity: "Logistics" }) });
    const taxCaseId = String((taxCase.body && taxCase.body.id) || "");
    const taxCasesHit = await askL("/api/requests?country=ir&product=" +
      encodeURIComponent("Pistachio kernels") + "&activity=logistics",
      { headers: { cookie: a.cookie } });
    const taxCasesMiss = await askL("/api/requests?product=saffron",
      { headers: { cookie: a.cookie } });
    ok("round 73: the case carries its category and activity, and the case list filters by the same keys",
      taxCase.status === 200 && Boolean(taxCaseId) &&
      taxCasesHit.status === 200 && taxCasesHit.body.count === 1 &&
      taxCasesHit.body.requests[0].id === taxCaseId &&
      taxCasesHit.body.requests[0].taxonomy.category === "nuts" &&
      taxCasesHit.body.requests[0].taxonomy.country === "IR" &&
      taxCasesMiss.status === 200 && taxCasesMiss.body.count === 0,
      JSON.stringify([taxCase.status, taxCasesHit.status,
        taxCasesHit.body && taxCasesHit.body.count,
        taxCasesMiss.body && taxCasesMiss.body.count]).slice(0, 200));
    const taxListing = await askL("/api/listings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", product: "Pistachio kernels", country: "ir",
        category: "nuts", path: "export", publicAlias: "Round 73 Alias" }) });
    const taxListingId = String((taxListing.body && taxListing.body.listing &&
      taxListing.body.listing.id) || "");
    const taxPublished = await askL("/api/listings", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "publish", id: taxListingId }) });
    const taxListingsHit = await askL("/api/listings?country=IR&category=Nuts&product=" +
      encodeURIComponent("Pistachio kernels"),
      { headers: { cookie: owner.cookie } });
    const taxListingsMiss = await askL("/api/listings?product=saffron",
      { headers: { cookie: owner.cookie } });
    ok("round 73: the listing reads the same taxonomy keys, its filter finds it, and its public alias is carried",
      taxListing.status === 200 && Boolean(taxListingId) &&
      taxPublished.status === 200 &&
      taxListingsHit.status === 200 && taxListingsHit.body.count >= 1 &&
      taxListingsHit.body.listings.every(function (one) {
        return one.taxonomy && one.taxonomy.country === "IR" &&
          one.taxonomy.category === "nuts" &&
          one.taxonomy.product === "pistachio kernels";
      }) &&
      taxListingsHit.body.listings.some(function (one) {
        return one.id === taxListingId && one.publicAlias === "Round 73 Alias";
      }) &&
      taxListingsMiss.status === 200 && taxListingsMiss.body.count === 0,
      JSON.stringify([taxListing.status, taxListingsHit.status,
        taxListingsHit.body && taxListingsHit.body.count,
        taxListingsMiss.body && taxListingsMiss.body.count]).slice(0, 200));
    const taxOffer = await askL("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "offer-create", caseId: taxCaseId, side: "buyer",
        price: "1500", currency: "USD" }) });
    const taxOfferId = String((taxOffer.body && taxOffer.body.id) || "");
    const taxState = await askL("/api/state", { headers: { cookie: owner.cookie } });
    const taxOfferRow = (((taxState.body && taxState.body.data &&
      taxState.body.data.offers) || []).filter(function (one) {
      return one && one.id === taxOfferId;
    })[0]) || {};
    ok("round 73: the offer carries the four keys of its case, and the same filter finds it with the case",
      taxOffer.status === 200 && taxOfferId.indexOf("OFF-") === 0 &&
      taxOfferRow.taxonomy && taxOfferRow.taxonomy.country === "IR" &&
      taxOfferRow.taxonomy.category === "nuts" &&
      taxOfferRow.taxonomy.product === "pistachio kernels" &&
      taxOfferRow.taxonomy.activity === "logistics" &&
      taxOfferRow.taxonomy.products.indexOf("pistachio kernels") >= 0,
      JSON.stringify([taxOffer.status, taxOfferRow.taxonomy]).slice(0, 240));

    /* ---- round 74: the aggregate demand by country, product and path with no
       identity in it: no buyer, no owner and no case id. ---- */
    const dmdAnon = await askL("/api/demand");
    const dmdList = await askL("/api/demand", { headers: { cookie: a.cookie } });
    const dmdHit = await askL("/api/demand?country=ir&product=" +
      encodeURIComponent("Pistachio kernels") + "&path=export",
      { headers: { cookie: a.cookie } });
    const dmdBadPath = await askL("/api/demand?path=space", { headers: { cookie: a.cookie } });
    const dmdText = dmdList.text || "";
    ok("round 74: the aggregate demand counts the cases by country, product and path, is refused without a session and names no buyer, owner or case id",
      dmdAnon.status === 401 &&
      dmdList.status === 200 && dmdList.body.ok === true &&
      dmdList.body.anonymous === true &&
      dmdList.body.groupBy.join(",") === "country,product,path" &&
      dmdList.body.total.requests >= 3 &&
      dmdList.body.rows.length >= 1 &&
      dmdList.body.rows.every(function (one) {
        return typeof one.country === "string" && typeof one.product === "string" &&
          typeof one.path === "string" && typeof one.requests === "number" &&
          one.id === undefined && one.buyer === undefined &&
          one.ownerId === undefined && one.code === undefined;
      }) &&
      dmdText.indexOf("Account A") === -1 && dmdText.indexOf("REQ-") === -1 &&
      dmdText.indexOf("IRX-REQ") === -1 && dmdText.indexOf("USR-") === -1 &&
      dmdText.indexOf("ownerId") === -1 && dmdText.indexOf("buyerId") === -1 &&
      dmdHit.status === 200 && dmdHit.body.total.requests === 1 &&
      dmdHit.body.rows.length === 1 && dmdHit.body.rows[0].country === "IR" &&
      dmdHit.body.rows[0].product === "pistachio kernels" &&
      dmdHit.body.rows[0].path === "export" &&
      dmdHit.body.rows[0].qty === 2 && dmdHit.body.rows[0].numeric === 1 &&
      dmdBadPath.status === 400,
      JSON.stringify([dmdAnon.status, dmdList.status,
        dmdList.body && dmdList.body.total, dmdHit.body && dmdHit.body.total,
        dmdBadPath.status]).slice(0, 200));

    /* ---- round 75: each of the four trade paths has its own case list from
       the server's own path filter: domestic, export, import and service, each
       its own rows after the scope, and a path outside the four is refused. ---- */
    const pathImport = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Round 75 import lot", qty: 1, path: "import",
        destCountry: "IR" }) });
    const pathService = await askL("/api/requests", { method: "POST", headers: a,
      body: JSON.stringify({ product: "Round 75 service lot", qty: 1, path: "service",
        destCountry: "IR" }) });
    const pathServiceId = String((pathService.body && pathService.body.id) || "");
    const pathDomestic = await askL("/api/requests?path=domestic",
      { headers: { cookie: a.cookie } });
    const pathExport = await askL("/api/requests?path=export",
      { headers: { cookie: a.cookie } });
    const pathImportList = await askL("/api/requests?path=import",
      { headers: { cookie: a.cookie } });
    const pathServiceList = await askL("/api/requests?path=service",
      { headers: { cookie: a.cookie } });
    ok("round 75: each of the four trade paths has its own filtered case list from the server",
      pathImport.status === 200 && pathService.status === 200 &&
      pathDomestic.status === 200 && pathDomestic.body.count === 1 &&
      pathDomestic.body.filters.path === "domestic" &&
      pathDomestic.body.paths.join(",") === "domestic,export,import,service" &&
      pathDomestic.body.requests[0].product === "Dates" &&
      pathDomestic.body.requests[0].path === "domestic" &&
      pathExport.status === 200 && pathExport.body.count >= 2 &&
      pathExport.body.requests.every(function (one) { return one.path === "export"; }) &&
      pathExport.body.requests.some(function (one) { return one.id === taxCaseId; }) &&
      pathImportList.status === 200 && pathImportList.body.count === 1 &&
      pathImportList.body.requests[0].product === "Round 75 import lot" &&
      pathImportList.body.requests[0].path === "import" &&
      pathServiceList.status === 200 && pathServiceList.body.count === 1 &&
      pathServiceList.body.requests[0].product === "Round 75 service lot" &&
      pathServiceList.body.requests[0].path === "service",
      JSON.stringify([pathDomestic.body && pathDomestic.body.count,
        pathExport.body && pathExport.body.count,
        pathImportList.body && pathImportList.body.count,
        pathServiceList.body && pathServiceList.body.count]).slice(0, 200));
    const pathBad = await askL("/api/requests?path=space", { headers: { cookie: a.cookie } });
    const pathAnon = await askL("/api/requests?path=export");
    const pathOwner = await askL("/api/requests?path=service",
      { headers: { cookie: owner.cookie } });
    ok("round 75: the path filter refuses a path outside the four, needs a session and keeps the owner's own rows",
      pathBad.status === 400 &&
      String(pathBad.body.error || "").indexOf("domestic, export, import, service") > 0 &&
      pathAnon.status === 401 && pathOwner.status === 200 &&
      pathOwner.body.count === 1 && pathOwner.body.requests[0].path === "service" &&
      pathOwner.body.requests[0].id === pathServiceId,
      JSON.stringify([pathBad.status, pathAnon.status,
        pathOwner.body && pathOwner.body.count]).slice(0, 200));
  } catch (err) {
    ok("the owner-lists HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Round 40: the channel accounts of a contact, the suppliers, offers and threads
   of one case, a message held for the owner and its review, and the metadata
   taken off an image before a document is kept - over HTTP, in memory, no database. */
async function round40Test() {
  const port = 8141;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askR(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try { if ((await askR("/api/health")).status === 200) { up = true; break; } } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the round 40 server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const login = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    const act = function (type, extra) {
      return askR("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify(Object.assign({ type: type }, extra || {})) });
    };
    const contactsState = async function () {
      const out = await askR("/api/state", { headers: { cookie: owner.cookie } });
      return {
        contacts: (out.body && out.body.data && out.body.data.contacts) || [],
        messages: (out.body && out.body.data && out.body.data.messages) || [],
        outbox: (out.body && out.body.data && out.body.data.outbox) || [],
        requests: (out.body && out.body.data && out.body.data.requests) || []
      };
    };

    /* ---- a contact's channel accounts ---- */
    const card = await act("contact-create", { name: "Channel Contact",
      email: "channel.contact@example.com" });
    const cardId = String((card.body && card.body.id) || "");
    const accountA = await act("contact-account-add", { id: cardId,
      channel: "telegram", handle: "@Ali_Buyer" });
    const accountB = await act("contact-account-add", { id: cardId,
      channel: "whatsapp", handle: "+98 912 111 2233" });
    const accountDup = await act("contact-account-add", { id: cardId,
      channel: "telegram", handle: "ali_buyer" });
    const accountBad = await act("contact-account-add", { id: cardId,
      channel: "telepath", handle: "x" });
    const firstState = await contactsState();
    const firstCard = firstState.contacts.filter(function (one) {
      return one.id === cardId;
    })[0] || {};
    ok("two channel accounts of a contact are added over HTTP, and the same twice is 409",
      accountA.status === 200 && accountB.status === 200 &&
      accountDup.status === 409 && accountBad.status === 400 &&
      Array.isArray(firstCard.accounts) && firstCard.accounts.length === 2 &&
      firstCard.accounts[0].channel === "telegram" &&
      firstCard.accounts[1].channel === "whatsapp",
      JSON.stringify([accountDup.status, firstCard.accounts || []]));
    const accountGone = await act("contact-account-remove", { id: cardId,
      channel: "telegram", handle: "ali_buyer" });
    const afterAccount = (await contactsState()).contacts.filter(function (one) {
      return one.id === cardId;
    })[0] || {};
    ok("one channel account is taken off, and the contact and its other account stay",
      accountGone.status === 200 && afterAccount.id === cardId &&
      afterAccount.accounts.length === 1 &&
      afterAccount.accounts[0].channel === "whatsapp",
      JSON.stringify(afterAccount.accounts || []));

    /* ---- the suppliers, offers and one thread each on one case ---- */
    const caseMade = await askR("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 20, unit: "t",
        path: "export", destCountry: "Germany" }) });
    const caseId = String((caseMade.body && caseMade.body.id) || "");
    const casePost = function (body) {
      return askR("/api/requests", { method: "POST", headers: owner,
        body: JSON.stringify(body) });
    };
    const supA = await casePost({ action: "supplier-add", id: caseId,
      supplierId: "SUP-1" });
    const supB = await casePost({ action: "supplier-add", id: caseId,
      supplierId: "SUP-2" });
    const supDup = await casePost({ action: "supplier-add", id: caseId,
      supplierId: "SUP-1" });
    const offerA = await casePost({ action: "offer-add", id: caseId,
      supplierId: "SUP-1", price: 1200, currency: "USD" });
    const offerB = await casePost({ action: "offer-add", id: caseId,
      supplierId: "SUP-2", price: 1150, currency: "USD" });
    const noteA = await casePost({ action: "supplier-note", id: caseId,
      supplierId: "SUP-1", text: "our price 1200 USD CIF Hamburg" });
    const noteB = await casePost({ action: "supplier-note", id: caseId,
      supplierId: "SUP-2", text: "we can ship next week" });
    const caseList = await askR("/api/requests", { headers: { cookie: owner.cookie } });
    const caseRow = ((caseList.body && caseList.body.requests) || []).filter(function (one) {
      return one.id === caseId;
    })[0] || {};
    ok("two suppliers sit on one case over HTTP, each with its own offer and its own thread",
      caseMade.status === 200 && Boolean(caseId) && supA.status === 200 &&
      supB.status === 200 && supDup.status === 409 && offerA.status === 200 &&
      offerB.status === 200 && noteA.status === 200 && noteB.status === 200 &&
      caseRow.suppliers.length === 2 && caseRow.offers.length === 2 &&
      caseRow.threads["SUP-1"].length === 1 &&
      caseRow.threads["SUP-1"][0].text === "our price 1200 USD CIF Hamburg" &&
      caseRow.threads["SUP-2"].length === 1 &&
      caseRow.threads["SUP-2"][0].text === "we can ship next week",
      JSON.stringify([supDup.status, caseRow.threads || {}]).slice(0, 180));
    const removeNoReason = await casePost({ action: "supplier-remove", id: caseId,
      supplierId: "SUP-1" });
    const removeWithReason = await casePost({ action: "supplier-remove", id: caseId,
      supplierId: "SUP-1", reason: "no capacity this month" });
    const noteOff = await casePost({ action: "supplier-note", id: caseId,
      supplierId: "SUP-1", text: "later" });
    const caseAfter = ((await askR("/api/requests",
      { headers: { cookie: owner.cookie } })).body.requests || []).filter(function (one) {
      return one.id === caseId;
    })[0] || {};
    ok("taking a supplier off needs its reason, keeps its offer and stops its thread",
      removeNoReason.status === 400 && removeWithReason.status === 200 &&
      noteOff.status === 400 &&
      caseAfter.suppliers.filter(function (one) { return one.id === "SUP-1"; })[0].status ===
        "removed" &&
      caseAfter.offers.filter(function (one) { return one.supplierId === "SUP-1"; }).length === 1,
      JSON.stringify([removeNoReason.status, removeWithReason.status, noteOff.status]));

    /* ---- a held message and the owner's review ---- */
    const heldMsg = await askR("/api/message", { method: "POST", headers: owner,
      body: JSON.stringify({ fa: "تماس من +98 912 345 6789", en: "Call me on +98 912 345 6789",
        chat: "12345", channel: "telegram", requestId: "round40-hold" }) });
    const heldId = String((heldMsg.body && heldMsg.body.id) || "");
    const stateHeld = await contactsState();
    const heldRow = stateHeld.messages.filter(function (one) {
      return one.id === heldId;
    })[0] || {};
    ok("a message with a phone is held for the owner over HTTP and not queued",
      heldMsg.status === 200 && heldMsg.body.held === true &&
      heldMsg.body.queued === false && heldRow.held === true &&
      stateHeld.outbox.length === 0,
      JSON.stringify([heldMsg.body, stateHeld.outbox.length]).slice(0, 180));
    const invitedSales = await askR("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Round 40 Sales",
        email: "round40.sales@example.com", role: "sales" }) });
    await askR("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invitedSales.body.token, password: "round40-pass-9" }) });
    const salesLogin = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "round40.sales@example.com", password: "round40-pass-9" }) });
    const sales = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(salesLogin.headers.get("set-cookie") || "").split(";")[0] };
    const salesReview = await askR("/api/action", { method: "POST", headers: sales,
      body: JSON.stringify({ type: "message-review", id: heldId, decision: "release" }) });
    const released = await act("message-review", { id: heldId, decision: "release" });
    const twice = await act("message-review", { id: heldId, decision: "release" });
    const stateReleased = await contactsState();
    const releasedRow = stateReleased.messages.filter(function (one) {
      return one.id === heldId;
    })[0] || {};
    ok("only the owner releases a held message, its release queues it once and a second is refused",
      salesReview.status === 403 && released.status === 200 &&
      released.body.answer && released.body.answer.queued === true &&
      twice.status === 400 &&
      stateReleased.outbox.length === 1 &&
      stateReleased.outbox[0].messageId === heldId && releasedRow.held === false,
      JSON.stringify([salesReview.status, released.status, twice.status,
        stateReleased.outbox.length]));
    const heldMsg2 = await askR("/api/message", { method: "POST", headers: owner,
      body: JSON.stringify({ fa: "ایمیل من a@b.example", en: "My email is a@b.example",
        chat: "12345", channel: "telegram", requestId: "round40-hold-2" }) });
    const rejectNoReason = await act("message-review", { id: heldMsg2.body.id, decision: "reject" });
    const rejected = await act("message-review", { id: heldMsg2.body.id, decision: "reject",
      reason: "round 40: a private e-mail" });
    const stateRejected = await contactsState();
    const rejectedRow = stateRejected.messages.filter(function (one) {
      return one.id === heldMsg2.body.id;
    })[0] || {};
    ok("a rejected message needs its reason, stays out of the outbox and is recorded as rejected",
      heldMsg2.body.held === true && rejectNoReason.status === 400 &&
      rejected.status === 200 && stateRejected.outbox.length === 1 &&
      rejectedRow.rejected === true && rejectedRow.held === false &&
      rejectedRow.reviewReason === "round 40: a private e-mail",
      JSON.stringify([rejectNoReason.status, rejected.status, rejectedRow.held]));

    /* ---- the negotiation room: one thread per case and supplier ---- */
    const salesCase = await askR("/api/requests", { method: "POST", headers: sales,
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg", path: "export" }) });
    const salesCaseId = String((salesCase.body && salesCase.body.id) || "");
    const salesSup = await askR("/api/requests", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "supplier-add", id: salesCaseId, supplierId: "SUP-1" }) });
    const negOpen = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "open", requestId: salesCaseId,
        supplierId: "SUP-1" }) });
    const negId = String((negOpen.body && negOpen.body.negotiation &&
      negOpen.body.negotiation.id) || "");
    const negOpenAgain = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "open", requestId: salesCaseId,
        supplierId: "SUP-1" }) });
    ok("a negotiation opens once per case and supplier over HTTP",
      salesSup.status === 200 && salesCase.status === 200 && negOpen.status === 200 &&
      negOpen.body.repeated === false && Boolean(negId) &&
      negOpenAgain.status === 200 && negOpenAgain.body.repeated === true &&
      negOpenAgain.body.negotiation.id === negId,
      JSON.stringify([salesCase.status, negOpen.status, negOpenAgain.body]).slice(0, 160));
    const negBuyer = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@round40_buyer", channel: "telegram", text: "we need 5 kg",
        requestId: "r40-neg-1" }) });
    const negRepeat = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@round40_buyer", channel: "telegram", text: "we need 5 kg",
        requestId: "r40-neg-1" }) });
    const negOwnerSupplier = await askR("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: negId, side: "supplier",
        account: "+98 912 000 9999", channel: "whatsapp", text: "we offer 3800 USD",
        requestId: "r40-neg-2" }) });
    const negWrongSide = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "post", id: negId, side: "supplier",
        account: "@round40_buyer", channel: "telegram", text: "wrong side",
        requestId: "r40-neg-3" }) });
    ok("both sides post in the thread over HTTP, one requestId is one event and a wrong side is refused",
      negBuyer.status === 200 && negRepeat.status === 200 &&
      negRepeat.body.repeated === true &&
      negRepeat.body.event.id === negBuyer.body.event.id &&
      negOwnerSupplier.status === 200 &&
      negOwnerSupplier.body.event.side === "supplier" &&
      negOwnerSupplier.body.negotiation.events.length === 2 &&
      negWrongSide.status === 403,
      JSON.stringify([negBuyer.status, negRepeat.status, negOwnerSupplier.status,
        negWrongSide.status]).slice(0, 160));
    const negClosed = await askR("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "close", id: negId, reason: "price agreed" }) });
    const negClosedTwice = await askR("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "close", id: negId, reason: "again" }) });
    const negAfterClose = await askR("/api/negotiations", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@round40_buyer", channel: "telegram", text: "late",
        requestId: "r40-neg-4" }) });
    const negListBuyer = await askR("/api/negotiations", { headers: { cookie: sales.cookie } });
    ok("the thread is closed once by the owner, a closed thread takes no message, and the buyer reads its own thread",
      negClosed.status === 200 && negClosedTwice.status === 409 &&
      negAfterClose.status === 400 && negListBuyer.status === 200 &&
      (negListBuyer.body.negotiations || []).filter(function (one) {
        return one.id === negId && one.status === "closed";
      }).length === 1,
      JSON.stringify([negClosed.status, negClosedTwice.status, negAfterClose.status,
        (negListBuyer.body.negotiations || []).length]).slice(0, 160));

    /* ---- the sanctions register: the owner's own list and the screening ---- */
    const sanEntry = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", name: "Rafsanjan Pistachio Union",
        list: "EU consolidated", sourceUrl: "https://example.europa.eu/list",
        country: "IR", aliases: "rafsanjan pistachio" }) });
    const sanId = String((sanEntry.body && sanEntry.body.entry &&
      sanEntry.body.entry.id) || "");
    const sanDup = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", name: "rafsanjan-pistachio union",
        list: "EU consolidated" }) });
    const sanBadUrl = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", name: "Other Name", list: "National",
        sourceUrl: "not-a-url" }) });
    ok("the owner adds an entry to the sanctions register over HTTP and the same name twice is 409",
      sanEntry.status === 200 && sanId.indexOf("SAN-") === 0 &&
      sanDup.status === 409 && sanBadUrl.status === 400,
      JSON.stringify([sanEntry.status, sanDup.status, sanBadUrl.status]));
    const sanAddSales = await askR("/api/sanctions", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "add", name: "Sales Added", list: "EU" }) });
    const sanScreenSales = await askR("/api/sanctions", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "screen", name: "Rafsanjan Pistachio Union" }) });
    const sanScreenHit = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "screen", name: "شركت رفسنجان پيستاچيو",
        aliases: ["Rafsanjan Pistachio Union"], kind: "supplier", id: "SUP-1",
        country: "IR" }) });
    const sanScreenMiss = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "screen", name: "Nordhandel GmbH", country: "DE" }) });
    ok("a name or its alias that matches the register is a hit, another is none, and the sales role cannot screen",
      sanAddSales.status === 403 && sanScreenSales.status === 403 &&
      sanScreenHit.status === 200 && sanScreenHit.body.hit === true &&
      sanScreenHit.body.matches && sanScreenHit.body.matches.length === 1 &&
      sanScreenHit.body.matches[0].id === sanId &&
      sanScreenHit.body.matches[0].sameCountry === true &&
      sanScreenHit.body.screening && sanScreenHit.body.screening.listSize === 1 &&
      sanScreenHit.body.screening.id.indexOf("SCR-") === 0 &&
      sanScreenHit.body.screening.note.indexOf("not a legal clearance") >= 0 &&
      sanScreenMiss.status === 200 && sanScreenMiss.body.hit === false &&
      sanScreenMiss.body.matches.length === 0 &&
      sanScreenMiss.body.screening.listSize === 1,
      JSON.stringify([sanAddSales.status, sanScreenSales.status,
        sanScreenHit.body.hit, sanScreenMiss.body.hit]).slice(0, 160));
    const sanListSeller = await askR("/api/sanctions", { headers: { cookie: sales.cookie } });
    ok("the sales role reads the list and no screening record",
      sanListSeller.status === 200 &&
      (sanListSeller.body.entries || []).some(function (one) { return one.id === sanId; }) &&
      sanListSeller.body.screenings === undefined,
      JSON.stringify([sanListSeller.status, (sanListSeller.body.entries || []).length])
        .slice(0, 120));
    const sanGone = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "remove", id: sanId }) });
    const sanAfter = await askR("/api/sanctions", { headers: { cookie: owner.cookie } });
    ok("the owner takes the entry off and the screening record keeps the hit it read",
      sanGone.status === 200 &&
      (sanAfter.body.entries || []).every(function (one) { return one.id !== sanId; }) &&
      (sanAfter.body.screenings || []).some(function (one) {
        return one.hit === true && one.matches.indexOf(sanId) >= 0;
      }),
      JSON.stringify([sanGone.status, (sanAfter.body.entries || []).length]).slice(0, 140));

    /* A hit on a known subject raises a flag held until the owner clears it. */
    const sanFlags = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "flags" }) });
    const sanFlag = (sanFlags.body && sanFlags.body.flags || []).filter(function (one) {
      return one && one.subjectId === "SUP-1" && one.held === true;
    })[0];
    ok("a hit raises a held flag for its subject", sanFlags.status === 200 &&
      Boolean(sanFlag) && sanFlag.kind === "supplier", sanFlags.text.slice(0, 140));
    const sanClearSales = await askR("/api/sanctions", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "clear", kind: "supplier", id: "SUP-1", reason: "x" }) });
    const sanClearNoReason = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "clear", kind: "supplier", id: "SUP-1" }) });
    const sanClear = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "clear", kind: "supplier", id: "SUP-1",
        reason: "not the sanctioned party" }) });
    const sanClearTwice = await askR("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "clear", kind: "supplier", id: "SUP-1", reason: "again" }) });
    ok("only the owner or compliance clears a flag once, with its reason",
      sanClearSales.status === 403 && sanClearNoReason.status === 400 &&
      sanClear.status === 200 && sanClear.body.flag &&
      sanClear.body.flag.held === false && sanClearTwice.status === 409,
      JSON.stringify([sanClearSales.status, sanClearNoReason.status, sanClear.status,
        sanClearTwice.status]));

    /* ---- the contract room: draft, frozen version, both-side acceptance, archive ---- */
    const invitedSup = await askR("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Round 40 Supplier",
        email: "round40.supplier@example.com", role: "supplier", supplierId: "SUP-2" }) });
    await askR("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invitedSup.body.token, password: "round40-supp-9" }) });
    const supLogin = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "round40.supplier@example.com", password: "round40-supp-9" }) });
    const sup = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(supLogin.headers.get("set-cookie") || "").split(";")[0] };
    const ctrCreate = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-2",
        kind: "proforma", title: "Proforma 50 t pistachio", amount: 120000,
        currency: "usd", terms: ["FOB Bandar Abbas", "50% advance"] }) });
    const ctrId = String((ctrCreate.body && ctrCreate.body.contract &&
      ctrCreate.body.contract.id) || "");
    const ctrNoCase = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: "REQ-NOT-THERE", supplierId: "SUP-2",
        kind: "proforma", title: "Orphan" }) });
    const ctrGoneSup = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-1",
        kind: "proforma", title: "Removed supplier" }) });
    const ctrOtherSales = await askR("/api/contracts", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-2",
        kind: "proforma", title: "Not its case" }) });
    const ctrEditDraft = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: ctrId, amount: 118000,
        terms: ["FOB Bandar Abbas", "50% advance", "To be agreed"] }) });
    const ctrEditBySales = await askR("/api/contracts", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "edit", id: ctrId, title: "Stolen" }) });
    const ctrFinal = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: ctrId }) });
    const ctrEditFinal = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: ctrId, title: "After final" }) });
    const ctrFinalTwice = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: ctrId }) });
    ok("a contract is made from a case over HTTP, edited as a draft and frozen with its own digest",
      ctrCreate.status === 200 && ctrId.indexOf("CTR-") === 0 &&
      ctrCreate.body.contract.status === "draft" &&
      ctrCreate.body.contract.version === 1 && ctrCreate.body.contract.sha256 === "" &&
      ctrNoCase.status === 404 && ctrGoneSup.status === 404 &&
      ctrOtherSales.status === 403 && ctrEditBySales.status === 403 &&
      ctrEditDraft.status === 200 && ctrEditDraft.body.contract.amount === 118000 &&
      ctrEditDraft.body.contract.terms.length === 3 &&
      ctrFinal.status === 200 && ctrFinal.body.contract.status === "final" &&
      ctrFinal.body.contract.sha256.length === 64 &&
      ctrFinal.body.contract.frozen.amount === 118000 &&
      ctrEditFinal.status === 400 && ctrFinalTwice.status === 409,
      JSON.stringify([ctrCreate.status, ctrEditDraft.status, ctrFinal.status,
        ctrEditFinal.status, ctrFinalTwice.status]));
    const ctrAcceptBuyer = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer",
        note: "buyer accepts the proforma" }) });
    const ctrAcceptBuyerAgain = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    const ctrAcceptWrongSide = await askR("/api/contracts", { method: "POST", headers: sup,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    const ctrAcceptSupplier = await askR("/api/contracts", { method: "POST", headers: sup,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "supplier",
        note: "supplier accepts the proforma" }) });
    const ctrAcceptAfterAgreed = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    ok("the buyer and the supplier accept a final version once each over HTTP, and both sides make it agreed",
      ctrAcceptBuyer.status === 200 && ctrAcceptBuyer.body.agreed === false &&
      ctrAcceptBuyer.body.contract.accepted.buyer === true &&
      ctrAcceptBuyerAgain.status === 409 && ctrAcceptWrongSide.status === 403 &&
      ctrAcceptSupplier.status === 200 && ctrAcceptSupplier.body.agreed === true &&
      ctrAcceptSupplier.body.contract.status === "agreed" &&
      ctrAcceptAfterAgreed.status === 409,
      JSON.stringify([ctrAcceptBuyer.status, ctrAcceptBuyerAgain.status,
        ctrAcceptWrongSide.status, ctrAcceptSupplier.status,
        ctrAcceptAfterAgreed.status]));
    const ctrRevise = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "revise", id: ctrId }) });
    const ctrNewId = String((ctrRevise.body && ctrRevise.body.contract &&
      ctrRevise.body.contract.id) || "");
    const ctrOldRead = await askR("/api/contracts?id=" + encodeURIComponent(ctrId),
      { headers: { cookie: owner.cookie } });
    const ctrAcceptDraft = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrNewId, side: "buyer" }) });
    const ctrAcceptOld = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrId, side: "buyer" }) });
    const ctrFinalTwo = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: ctrNewId }) });
    await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: ctrNewId, side: "buyer" }) });
    await askR("/api/contracts", { method: "POST", headers: sup,
      body: JSON.stringify({ action: "accept", id: ctrNewId, side: "supplier" }) });
    const ctrArchiveSales = await askR("/api/contracts", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "archive", id: ctrNewId, reason: "done" }) });
    const ctrArchiveNoReason = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "archive", id: ctrNewId }) });
    const ctrArchive = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "archive", id: ctrNewId, reason: "files closed" }) });
    const ctrArchiveTwice = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "archive", id: ctrNewId, reason: "again" }) });
    const ctrReviseArchived = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "revise", id: ctrNewId }) });
    const ctrListSup = await askR("/api/contracts", { headers: { cookie: sup.cookie } });
    ok("a new version replaces the agreed one, the old is superseded, and an archived contract takes no change",
      ctrRevise.status === 200 && ctrNewId.indexOf("CTR-") === 0 &&
      ctrNewId !== ctrId && ctrRevise.body.contract.version === 2 &&
      ctrRevise.body.contract.replaces === ctrId &&
      ctrRevise.body.contract.status === "draft" &&
      ctrOldRead.body.contract.status === "superseded" &&
      ctrOldRead.body.contract.supersededBy === ctrNewId &&
      ctrOldRead.body.contract.accepted.buyer === true &&
      ctrOldRead.body.contract.accepted.supplier === true &&
      ctrOldRead.body.contract.sha256 === ctrFinal.body.contract.sha256 &&
      ctrAcceptDraft.status === 400 && ctrAcceptOld.status === 400 &&
      ctrFinalTwo.status === 200 && ctrArchiveSales.status === 403 &&
      ctrArchiveNoReason.status === 400 && ctrArchive.status === 200 &&
      ctrArchive.body.contract.status === "archived" &&
      ctrArchiveTwice.status === 409 && ctrReviseArchived.status === 400 &&
      ctrListSup.status === 200 &&
      (ctrListSup.body.contracts || []).some(function (one) {
        return one.id === ctrNewId && one.status === "archived" &&
          one.accepted.buyer === true && one.accepted.supplier === true;
      }) &&
      (ctrListSup.body.contracts || []).some(function (one) {
        return one.id === ctrId && one.status === "superseded";
      }),
      JSON.stringify([ctrRevise.status, ctrFinalTwo.status, ctrArchive.status,
        ctrArchiveTwice.status, ctrReviseArchived.status]));

    /* ---- round 67: the one bypass scan, the held evidence queue and its
       review over HTTP: a message, a negotiation message, a contract version
       and a document whose text, file name, text metadata or body carries a
       way to reach someone round IRX. Only the owner, the manager and
       compliance read the queue and decide; the kinds the API accepts are
       declared and an unknown image type is refused with 400. ---- */
    const heldLogo = await askR("/api/message", { method: "POST", headers: owner,
      body: JSON.stringify({ fa: "لوگو و ایمیل ما: round67.owner@example.com",
        en: "Our logo and mail: round67.owner@example.com", chat: "12345",
        channel: "telegram", requestId: "round67-hold-logo" }) });
    const heldLogoId = String((heldLogo.body && heldLogo.body.id) || "");
    const heldAnon = await askR("/api/held");
    const heldSalesGet = await askR("/api/held", { headers: { cookie: sales.cookie } });
    const heldOwnerGet = await askR("/api/held", { headers: { cookie: owner.cookie } });
    const heldItems = (heldOwnerGet.body && heldOwnerGet.body.items) || [];
    const heldQueueRow = heldItems.filter(function (one) { return one.id === heldLogoId; })[0] || {};
    ok("the held evidence queue is refused without a session and to sales, and the owner reads the held message with its signs and where they were found",
      heldAnon.status === 401 && heldSalesGet.status === 403 &&
      heldOwnerGet.status === 200 && heldOwnerGet.body.ok === true &&
      heldLogo.status === 200 && heldLogo.body.held === true &&
      heldLogo.body.flags && heldLogo.body.flags.logo === true &&
      heldLogo.body.flags.email === true && heldLogo.body.queued === false &&
      (heldOwnerGet.body.kinds || []).length === 5 &&
      heldOwnerGet.body.kinds.indexOf("messages") !== -1 &&
      heldOwnerGet.body.flags.indexOf("logo") !== -1 &&
      heldOwnerGet.body.flags.indexOf("price") !== -1 &&
      heldQueueRow.kind === "messages" && heldQueueRow.flags && heldQueueRow.flags.logo === true &&
      heldQueueRow.flags.email === true && heldQueueRow.sources && heldQueueRow.sources.text &&
      heldQueueRow.sources.text.indexOf("logo") !== -1 &&
      heldQueueRow.sources.text.indexOf("email") !== -1 &&
      typeof heldOwnerGet.body.total === "number" && heldOwnerGet.body.total >= 1 &&
      heldOwnerGet.body.byFlag && heldOwnerGet.body.byFlag.logo >= 1,
      JSON.stringify([heldAnon.status, heldSalesGet.status, heldOwnerGet.status,
        heldOwnerGet.body && heldOwnerGet.body.total]).slice(0, 180));
    const heldKindOnly = await askR("/api/held?kind=contracts", { headers: { cookie: owner.cookie } });
    const heldLogoOnly = await askR("/api/held?flag=logo", { headers: { cookie: owner.cookie } });
    const heldPriceOnly = await askR("/api/held?flag=price", { headers: { cookie: owner.cookie } });
    ok("the held evidence is filtered by kind and by sign on the server",
      heldKindOnly.status === 200 &&
      (heldKindOnly.body.items || []).every(function (one) { return one.kind === "contracts"; }) &&
      (heldKindOnly.body.items || []).every(function (one) { return one.id !== heldLogoId; }) &&
      heldLogoOnly.status === 200 &&
      (heldLogoOnly.body.items || []).some(function (one) { return one.id === heldLogoId; }) &&
      heldPriceOnly.status === 200 &&
      (heldPriceOnly.body.items || []).every(function (one) { return one.id !== heldLogoId; }),
      JSON.stringify([heldKindOnly.body && heldKindOnly.body.total,
        heldLogoOnly.body && heldLogoOnly.body.total]).slice(0, 160));
    const heldPostSales = await askR("/api/held", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "review", kind: "messages", id: heldLogoId,
        decision: "reject", reason: "round 67: sales" }) });
    const heldPostNoReason = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "messages", id: heldLogoId,
        decision: "reject" }) });
    const heldPostBadKind = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "price", id: heldLogoId,
        decision: "release" }) });
    const heldPostBadAction = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", kind: "messages", id: heldLogoId }) });
    ok("the held review is the three holder roles', a rejection needs its reason, and another action or kind is refused",
      heldPostSales.status === 403 && heldPostSales.body.permission === "held:read" &&
      heldPostNoReason.status === 400 && heldPostBadKind.status === 400 &&
      heldPostBadAction.status === 400,
      JSON.stringify([heldPostSales.status, heldPostNoReason.status, heldPostBadKind.status,
        heldPostBadAction.status]));
    const heldPostReject = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "messages", id: heldLogoId,
        decision: "reject", reason: "round 67: a logo in the message" }) });
    const heldPostAgain = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "messages", id: heldLogoId,
        decision: "release" }) });
    const stateHeldDone = await contactsState();
    const heldDoneRow = stateHeldDone.messages.filter(function (one) {
      return one.id === heldLogoId;
    })[0] || {};
    const heldAuditGet = await askR("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const heldAuditRow = ((heldAuditGet.body && heldAuditGet.body.trail) || []).filter(function (one) {
      return one.action === "message.reject" && one.recordId === heldLogoId;
    })[0] || {};
    ok("the held message is rejected once with its reason, leaves the queue and the decision is written in the Audit trail",
      heldPostReject.status === 200 && heldPostReject.body.ok === true &&
      heldPostReject.body.decision === "reject" &&
      heldPostReject.body.answer && heldPostReject.body.answer.decision === "reject" &&
      heldPostAgain.status === 400 &&
      heldDoneRow.held === false && heldDoneRow.rejected === true &&
      heldDoneRow.reviewReason === "round 67: a logo in the message" &&
      heldDoneRow.reviewedBy === "USR-OWNER" &&
      heldAuditRow.action === "message.reject" && heldAuditRow.role === "owner" &&
      heldAuditRow.actor === "USR-OWNER",
      JSON.stringify([heldPostReject.status, heldPostAgain.status, heldDoneRow]).slice(0, 200));
    const heldAfterReject = await askR("/api/held?flag=logo", { headers: { cookie: owner.cookie } });
    ok("the rejected message leaves the held evidence queue",
      heldAfterReject.status === 200 && (heldAfterReject.body.items || []).every(function (one) {
        return one.id !== heldLogoId;
      }));

    /* a held negotiation message through the same queue */
    const queueNeg = await askR("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "open", requestId: caseId, supplierId: "SUP-2" }) });
    const queueNegId = String((queueNeg.body && queueNeg.body.negotiation &&
      queueNeg.body.negotiation.id) || "");
    const queueNegPost = await askR("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: queueNegId, side: "supplier",
        account: "@round67_sup", channel: "telegram",
        text: "mail us at round67.neg@example.com", requestId: "r67-neg-1" }) });
    const queueNegEvent = String((queueNegPost.body && queueNegPost.body.event &&
      queueNegPost.body.event.id) || "");
    const queueNegList = await askR("/api/held?kind=negotiations&flag=email",
      { headers: { cookie: owner.cookie } });
    const queueNegRow = (queueNegList.body && queueNegList.body.items || []).filter(function (one) {
      return one.id === queueNegEvent;
    })[0] || {};
    ok("a negotiation message with an e-mail is held and listed under its record and signs",
      queueNeg.status === 200 && queueNegPost.status === 200 &&
      queueNegPost.body.held === true && queueNegPost.body.flags.email === true &&
      queueNegList.status === 200 && queueNegRow.kind === "negotiations" &&
      queueNegRow.recordId === queueNegId && queueNegRow.flags.email === true &&
      queueNegRow.sources && queueNegRow.sources.text &&
      queueNegRow.sources.text.indexOf("email") !== -1,
      JSON.stringify([queueNeg.status, queueNegPost.body && queueNegPost.body.held,
        queueNegRow]).slice(0, 200));
    const queueNegSales = await askR("/api/held", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "review", kind: "negotiations", id: queueNegEvent,
        decision: "release" }) });
    const queueNegReject = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "negotiations", id: queueNegEvent,
        decision: "reject", reason: "round 67: reached outside the room" }) });
    ok("the held negotiation message is rejected once by the owner and the audit line names it",
      queueNegSales.status === 403 &&
      queueNegReject.status === 200 && queueNegReject.body.ok === true &&
      queueNegReject.body.kind === "negotiations" &&
      queueNegReject.body.event && queueNegReject.body.event.held === false &&
      queueNegReject.body.event.decision === "reject" &&
      Array.isArray(queueNegReject.body.audit) &&
      queueNegReject.body.audit[0].action === "negotiation.reject",
      JSON.stringify([queueNegSales.status, queueNegReject.status,
        queueNegReject.body && queueNegReject.body.event]).slice(0, 200));

    /* a held contract version through the same queue: the digest never moves */
    const queueCtr = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-2",
        kind: "contract", title: "Round 67 held contract", amount: 800, currency: "USD",
        terms: ["FOB Bandar Abbas"], text: "questions: call +98 912 000 7777" }) });
    const queueCtrId = String((queueCtr.body && queueCtr.body.contract &&
      queueCtr.body.contract.id) || "");
    const queueCtrFinal = await askR("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: queueCtrId }) });
    const queueCtrSha = String((queueCtrFinal.body && queueCtrFinal.body.contract &&
      queueCtrFinal.body.contract.sha256) || "");
    const queueCtrList = await askR("/api/held?kind=contracts&flag=phone",
      { headers: { cookie: owner.cookie } });
    const queueCtrListed = (queueCtrList.body && queueCtrList.body.items || []).some(function (one) {
      return one.id === queueCtrId && one.flags.phone === true &&
        one.sources && one.sources.text && one.sources.text.indexOf("phone") !== -1;
    });
    const queueCtrNoReason = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "contracts", id: queueCtrId,
        decision: "reject" }) });
    const queueCtrReject = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "contracts", id: queueCtrId,
        decision: "reject", reason: "round 67: a phone in the text" }) });
    const queueCtrRead = await askR("/api/contracts?id=" + encodeURIComponent(queueCtrId),
      { headers: { cookie: owner.cookie } });
    ok("the held contract is rejected once through the queue, needs its reason and its digest never moves",
      queueCtr.status === 200 && queueCtr.body.contract.held === true &&
      queueCtrFinal.status === 200 && queueCtrSha.length === 64 &&
      queueCtrList.status === 200 && queueCtrListed === true &&
      queueCtrNoReason.status === 400 &&
      queueCtrReject.status === 200 && queueCtrReject.body.ok === true &&
      queueCtrReject.body.kind === "contracts" &&
      queueCtrReject.body.contract.held === false &&
      queueCtrReject.body.contract.sha256 === queueCtrSha &&
      Array.isArray(queueCtrReject.body.audit) &&
      queueCtrReject.body.audit[0].action === "contract.reject" &&
      queueCtrRead.status === 200 &&
      queueCtrRead.body.contract.review.decision === "reject",
      JSON.stringify([queueCtr.status, queueCtrNoReason.status, queueCtrReject.status,
        queueCtrRead.body && queueCtrRead.body.contract && queueCtrRead.body.contract.held]).slice(0, 200));

    /* the document types the API declares, and the document held by its body,
       its file name and its image metadata */
    const docTypesGet = await askR("/api/documents", { headers: { cookie: owner.cookie } });
    const docSupported = (docTypesGet.body && docTypesGet.body.supported) || {};
    ok("the documents API declares the image types it accepts and names TIFF and HEIC as not accepted yet",
      docTypesGet.status === 200 && Array.isArray(docSupported.mime) &&
      docSupported.mime.indexOf("application/pdf") !== -1 &&
      docSupported.mime.indexOf("image/jpeg") !== -1 &&
      Array.isArray(docSupported.images) &&
      docSupported.images.indexOf("image/jpeg") !== -1 &&
      docSupported.images.indexOf("image/png") !== -1 &&
      docSupported.images.indexOf("image/webp") !== -1 &&
      docSupported.images.indexOf("image/gif") !== -1 &&
      Array.isArray(docSupported.notAccepted) &&
      docSupported.notAccepted.indexOf("image/tiff") !== -1 &&
      docSupported.notAccepted.indexOf("image/heic") !== -1 &&
      docSupported.notAccepted.indexOf("image/heif") !== -1 &&
      docSupported.maxBytes === 256 * 1024,
      JSON.stringify(docSupported).slice(0, 200));
    const tiffDoc = await askR("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 67 TIFF", kind: "other",
        dealId: "DEAL-R67", fileName: "scan.tiff", mime: "image/tiff",
        data: Buffer.from("II*\u0000", "latin1").toString("base64") }) });
    ok("an unknown image type is refused with 400 and the accepted types are named",
      tiffDoc.status === 400 && tiffDoc.body.ok === false &&
      String(tiffDoc.body.error || "").indexOf("image/jpeg") >= 0,
      JSON.stringify([tiffDoc.status, tiffDoc.body && tiffDoc.body.error]).slice(0, 160));
    const bodyDocHttp = await askR("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 67 lab report", kind: "other",
        dealId: "DEAL-R67", fileName: "lab-r67.txt", mime: "text/plain",
        data: Buffer.from("Call +98 912 345 6789 before Thursday", "utf8").toString("base64") }) });
    const bodyDocHttpId = String((bodyDocHttp.body && bodyDocHttp.body.document &&
      bodyDocHttp.body.document.id) || "");
    const bodyDocHttpSha = String((bodyDocHttp.body && bodyDocHttp.body.document &&
      bodyDocHttp.body.document.file && bodyDocHttp.body.document.file.sha256) || "");
    ok("a document with a phone in its body is held and its body is named",
      bodyDocHttp.status === 200 && bodyDocHttp.body.document.held === true &&
      bodyDocHttp.body.document.flags.phone === true &&
      bodyDocHttp.body.document.sources && bodyDocHttp.body.document.sources.body &&
      bodyDocHttp.body.document.sources.body.indexOf("phone") !== -1,
      JSON.stringify([bodyDocHttp.status, bodyDocHttp.body.document &&
        bodyDocHttp.body.document.sources]).slice(0, 180));
    const nameDocHttp = await askR("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 67 terms", kind: "contract",
        partyId: "PTY-R67", fileName: "terms-r67.buyer@example.com.pdf",
        mime: "application/pdf", data: Buffer.from("%PDF-1.4 terms", "latin1").toString("base64") }) });
    const nameDocHttpId = String((nameDocHttp.body && nameDocHttp.body.document &&
      nameDocHttp.body.document.id) || "");
    ok("a document with an e-mail in its file name is held and its file name is named",
      nameDocHttp.status === 200 && nameDocHttp.body.document.held === true &&
      nameDocHttp.body.document.flags.email === true &&
      nameDocHttp.body.document.sources && nameDocHttp.body.document.sources.fileName &&
      nameDocHttp.body.document.sources.fileName.indexOf("email") !== -1,
      JSON.stringify([nameDocHttp.status, nameDocHttp.body.document &&
        nameDocHttp.body.document.sources]).slice(0, 180));
    const pngHead = function (type, data) {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 4, "ascii");
      return Buffer.concat([head, data, Buffer.alloc(4, 1)]);
    };
    const pngDoc = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngHead("IHDR", Buffer.alloc(13, 2)),
      pngHead("tEXt", Buffer.from("Author\u0000camera.buyer@example.com", "latin1")),
      pngHead("IEND", Buffer.alloc(0))]);
    const metaDocHttp = await askR("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 67 receipt", kind: "receipt",
        dealId: "DEAL-R67", fileName: "receipt-r67.png", mime: "image/png",
        data: pngDoc.toString("base64") }) });
    const metaDocHttpId = String((metaDocHttp.body && metaDocHttp.body.document &&
      metaDocHttp.body.document.id) || "");
    const metaRawHttp = await askR("/api/documents?raw=" + encodeURIComponent(metaDocHttpId),
      { headers: { cookie: owner.cookie } });
    ok("an image whose text metadata carries an e-mail is held by its metadata, and the metadata is taken off before it is kept",
      metaDocHttp.status === 200 && metaDocHttp.body.document.held === true &&
      metaDocHttp.body.document.file.withoutMetadata === true &&
      metaDocHttp.body.document.flags.email === true &&
      metaDocHttp.body.document.sources && metaDocHttp.body.document.sources.metadata &&
      metaDocHttp.body.document.sources.metadata.indexOf("email") !== -1 &&
      metaRawHttp.status === 200 && metaRawHttp.text.indexOf("Author") === -1 &&
      metaRawHttp.text.indexOf("camera.buyer@example.com") === -1,
      JSON.stringify([metaDocHttp.status, metaDocHttp.body.document &&
        metaDocHttp.body.document.sources]).slice(0, 180));
    const heldDocList = await askR("/api/held?kind=documents&flag=email",
      { headers: { cookie: owner.cookie } });
    const heldDocRow = (heldDocList.body && heldDocList.body.items || []).filter(function (one) {
      return one.id === metaDocHttpId;
    })[0] || {};
    ok("the document held by its metadata is listed in the held evidence queue with its source",
      heldDocList.status === 200 && heldDocRow.kind === "documents" &&
      heldDocRow.flags.email === true && heldDocRow.sources &&
      heldDocRow.sources.metadata &&
      heldDocRow.sources.metadata.indexOf("email") !== -1,
      JSON.stringify(heldDocRow).slice(0, 200));
    const docReviewSales = await askR("/api/held", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "review", kind: "documents", id: bodyDocHttpId,
        decision: "release" }) });
    const docReviewNoReason = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "documents", id: bodyDocHttpId,
        decision: "reject" }) });
    const docReviewReject = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "documents", id: bodyDocHttpId,
        decision: "reject", reason: "round 67: a phone in the body" }) });
    const docReviewAgain = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "documents", id: bodyDocHttpId,
        decision: "release" }) });
    const docRelease = await askR("/api/held", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", kind: "documents", id: nameDocHttpId,
        decision: "release" }) });
    const docRejectedRead = await askR("/api/documents?deal=DEAL-R67",
      { headers: { cookie: owner.cookie } });
    const docRejectedRow = (docRejectedRead.body && docRejectedRead.body.documents || []).filter(function (one) {
      return one.id === bodyDocHttpId;
    })[0] || {};
    ok("the held document is rejected once through the queue with its reason, and the digest never moves",
      docReviewSales.status === 403 && docReviewSales.body.permission === "held:read" &&
      docReviewNoReason.status === 400 && docReviewReject.status === 200 &&
      docReviewReject.body.ok === true && docReviewReject.body.kind === "documents" &&
      docReviewReject.body.document.held === false &&
      docReviewReject.body.document.review.decision === "reject" &&
      docReviewReject.body.document.file.sha256 === bodyDocHttpSha &&
      Array.isArray(docReviewReject.body.audit) &&
      docReviewReject.body.audit[0].action === "document.reject" &&
      docReviewAgain.status === 409 &&
      docRejectedRow.held === false &&
      docRejectedRow.review.reason === "round 67: a phone in the body",
      JSON.stringify([docReviewSales.status, docReviewNoReason.status, docReviewReject.status,
        docReviewAgain.status]).slice(0, 180));
    const heldDocAfterRelease = await askR("/api/held?kind=documents",
      { headers: { cookie: owner.cookie } });
    ok("the held document is released through the queue with its audit line and leaves it",
      docRelease.status === 200 && docRelease.body.ok === true &&
      docRelease.body.kind === "documents" &&
      docRelease.body.document.held === false &&
      Array.isArray(docRelease.body.audit) &&
      docRelease.body.audit[0].action === "document.release" &&
      heldDocAfterRelease.status === 200 &&
      (heldDocAfterRelease.body.items || []).every(function (one) {
        return one.id !== nameDocHttpId && one.id !== bodyDocHttpId;
      }) &&
      (heldDocAfterRelease.body.items || []).some(function (one) {
        return one.id === metaDocHttpId;
      }),
      JSON.stringify([docRelease.status, heldDocAfterRelease.body &&
        (heldDocAfterRelease.body.items || []).map(function (one) { return one.id; })]).slice(0, 180));

    /* the report names the held evidence for the three holder roles and the
       CSV counts it, without the held words; any other role is told it is
       withheld */
    const heldReportOwner = await askR("/api/report", { headers: { cookie: owner.cookie } });
    const heldReportBlock = (heldReportOwner.body && heldReportOwner.body.held) || {};
    const heldReportItem = (heldReportBlock.items || []).filter(function (one) {
      return one.id === metaDocHttpId;
    })[0] || {};
    ok("the owner's report names the held evidence by kind and sign, never the held words",
      heldReportOwner.status === 200 && heldReportBlock.total >= 1 &&
      heldReportBlock.byKind && heldReportBlock.byKind.documents >= 1 &&
      heldReportBlock.byFlag && heldReportBlock.byFlag.email >= 1 &&
      heldReportItem.kind === "documents" && heldReportItem.flags.email === true &&
      heldReportItem.sources && heldReportItem.sources.metadata &&
      heldReportItem.sources.metadata.indexOf("email") !== -1 &&
      heldReportItem.title === undefined && heldReportItem.text === undefined &&
      heldReportOwner.text.indexOf("Round 67 receipt") === -1 &&
      heldReportOwner.text.indexOf("camera.buyer@example.com") === -1 &&
      heldReportOwner.text.indexOf("@") === -1,
      JSON.stringify(heldReportItem).slice(0, 200));
    const heldReportCsv = await askR("/api/report?format=csv",
      { headers: { cookie: owner.cookie, "x-irx-csrf": "1" } });
    ok("the CSV report counts the held evidence by kind and sign and carries no held words",
      heldReportCsv.status === 200 &&
      heldReportCsv.text.indexOf("held,byKind.documents,") >= 0 &&
      heldReportCsv.text.indexOf("held,byFlag.email,") >= 0 &&
      heldReportCsv.text.indexOf("held,items.count,") >= 0 &&
      heldReportCsv.text.indexOf("Round 67 receipt") === -1 &&
      heldReportCsv.text.indexOf("camera.buyer@example.com") === -1,
      heldReportCsv.text.slice(0, 120));
    const heldReportSales = await askR("/api/report", { headers: { cookie: sales.cookie } });
    ok("a role without held:read reads the report with the held block withheld",
      heldReportSales.status === 200 &&
      heldReportSales.body.held && heldReportSales.body.held.withheld === true &&
      heldReportSales.body.held.permission === "held:read" &&
      heldReportSales.body.held.items === undefined,
      JSON.stringify(heldReportSales.body && heldReportSales.body.held).slice(0, 160));
    const heldReportFiltered = await askR("/api/report?kind=documents&flag=email",
      { headers: { cookie: owner.cookie } });
    const heldReportNoKind = await askR("/api/report?kind=messages",
      { headers: { cookie: owner.cookie } });
    ok("the report narrows its held block by the kind and the sign the caller names",
      heldReportFiltered.status === 200 &&
      heldReportFiltered.body.held && heldReportFiltered.body.held.total >= 1 &&
      (heldReportFiltered.body.held.items || []).every(function (one) {
        return one.kind === "documents";
      }) &&
      heldReportNoKind.status === 200 &&
      heldReportNoKind.body.held && heldReportNoKind.body.held.total === 0 &&
      (heldReportNoKind.body.held.items || []).length === 0 &&
      heldReportNoKind.body.held.byFlag && heldReportNoKind.body.held.byFlag.email === 0,
      JSON.stringify([heldReportFiltered.body && heldReportFiltered.body.held &&
        heldReportFiltered.body.held.total, heldReportNoKind.body && heldReportNoKind.body.held &&
        heldReportNoKind.body.held.total]).slice(0, 160));

    /* ---- the market data store: a CSV import with review and owner approval ---- */
    const mktHead = "product,kindClass,value,currency,unit,sourceId,publishedAt,fetchedAt,supplierRef,validUntil\n";
    const mktCsv = mktHead +
      "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "pistachio,GLOBAL_REFERENCE_PRICE,7.40,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "almonds,GLOBAL_REFERENCE_PRICE,9.10,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "dates,GLOBAL_REFERENCE_PRICE,abc,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" +
      "saffron,VERIFIED_SUPPLIER_QUOTE,110,USD,kg,SRC-quote,2026-03-01,2026-03-02,SUP-9,2030-01-01\n";
    const mktImport = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import", fileName: "round40-prices.csv",
        sourceName: "Open reference", sourceUrl: "https://example.org/list", csv: mktCsv }) });
    const mktId = String((mktImport.body && mktImport.body.review &&
      mktImport.body.review.id) || "");
    const mktSalesImport = await askR("/api/market", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "import", csv: mktCsv }) });
    const mktBadCsv = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import", csv: "product,value\npistachio,7.4" }) });
    const mktBefore = await askR("/api/market", { headers: { cookie: owner.cookie } });
    const mktSalesApprove = await askR("/api/market", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktApprove = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktApproveTwice = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: mktId }) });
    const mktAfter = await askR("/api/market", { headers: { cookie: owner.cookie } });
    ok("a market CSV import is reviewed line by line over HTTP and nothing is recorded before the owner approves",
      mktImport.status === 200 && mktId.indexOf("MKR-") === 0 &&
      mktImport.body.review.status === "pending" &&
      mktImport.body.review.counts.lines === 5 && mktImport.body.review.counts.good === 3 &&
      mktImport.body.review.counts.bad === 1 && mktImport.body.review.counts.skipped === 1 &&
      mktImport.body.review.bad[0].line === 5 &&
      mktImport.body.review.skipped[0].line === 3 &&
      mktSalesImport.status === 403 && mktBadCsv.status === 400 &&
      mktBefore.status === 200 && mktBefore.body.count === 0 &&
      mktSalesApprove.status === 403 && mktApprove.status === 200 &&
      mktApprove.body.imported === 3 &&
      mktApprove.body.review.status === "approved" &&
      mktApproveTwice.status === 409 &&
      mktAfter.status === 200 && mktAfter.body.count === 3,
      JSON.stringify([mktImport.status, mktApprove.status, mktAfter.body.count]).slice(0, 160));
    const mktPublic = await askR("/api/market?public=1", { headers: { cookie: sales.cookie } });
    const mktSalesList = await askR("/api/market", { headers: { cookie: sales.cookie } });
    const mktReviews = await askR("/api/market?reviews=1", { headers: { cookie: owner.cookie } });
    ok("the public market view shows the reference price only and never a private quote's supplier",
      mktPublic.status === 200 && mktPublic.body.prices.length === 3 &&
      mktPublic.body.prices.some(function (one) {
        return one.available === true && one.product === "pistachio";
      }) &&
      mktPublic.body.prices.some(function (one) {
        return one.available === false && one.product === "saffron";
      }) &&
      mktPublic.text.indexOf("SUP-9") === -1 &&
      mktSalesList.status === 403 &&
      mktReviews.status === 200 &&
      (mktReviews.body.reviews || []).some(function (one) {
        return one.id === mktId && one.status === "approved" && one.imported.length === 3;
      }),
      JSON.stringify([mktPublic.status, mktSalesList.status]).slice(0, 140));
    const mktAgain = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "import", csv: mktCsv +
        "barberry,GLOBAL_REFERENCE_PRICE,12,USD,kg,SRC-open,2026-03-01,2026-03-02,,\n" }) });
    const mktAgainId = String((mktAgain.body && mktAgain.body.review &&
      mktAgain.body.review.id) || "");
    const mktRejectNoReason = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reject", id: mktAgainId }) });
    const mktSalesReject = await askR("/api/market", { method: "POST", headers: sales,
      body: JSON.stringify({ action: "reject", id: mktAgainId, reason: "no" }) });
    const mktReject = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reject", id: mktAgainId, reason: "not this month" }) });
    const mktApproveRejected = await askR("/api/market", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: mktAgainId }) });
    const mktCountAfter = await askR("/api/market", { headers: { cookie: owner.cookie } });
    const mktReviewRead = await askR("/api/market?id=" + encodeURIComponent(mktAgainId),
      { headers: { cookie: owner.cookie } });
    ok("a second import skips what is recorded, and a rejected import records nothing and is decided once",
      mktAgain.status === 200 && mktAgain.body.review.counts.skipped === 4 &&
      mktAgain.body.review.counts.good === 1 && mktAgain.body.review.counts.bad === 1 &&
      mktAgain.body.review.good[0].product === "barberry" &&
      mktRejectNoReason.status === 400 && mktSalesReject.status === 403 &&
      mktReject.status === 200 && mktReject.body.review.status === "rejected" &&
      mktReject.body.review.rejectReason === "not this month" &&
      mktApproveRejected.status === 409 &&
      mktCountAfter.status === 200 && mktCountAfter.body.count === 3 &&
      mktReviewRead.status === 200 && mktReviewRead.body.review.status === "rejected",
      JSON.stringify([mktAgain.status, mktReject.status, mktApproveRejected.status]).slice(0, 140));

    /* ---- an image document is kept without its metadata ---- */
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x12]),
      Buffer.from("Exif\u0000\u0000", "latin1"), Buffer.alloc(10, 7)]);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), app1,
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0xff, 0xd9])]);
    const docMade = await askR("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "JPEG photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.jpg", mime: "image/jpeg",
        data: jpeg.toString("base64") }) });
    const docId = String((docMade.body && docMade.body.document &&
      docMade.body.document.id) || "");
    const rawDoc = await askR("/api/documents?raw=" + encodeURIComponent(docId),
      { headers: { cookie: owner.cookie } });
    ok("a JPEG document is kept without its EXIF segment and the pixels stay",
      docMade.status === 200 && docMade.body.document.file.withoutMetadata === true &&
      docMade.body.document.file.bytes === jpeg.length - app1.length &&
      rawDoc.status === 200 && rawDoc.text.indexOf("Exif") === -1 &&
      Number(rawDoc.headers.get("content-length")) === jpeg.length - app1.length,
      JSON.stringify([docMade.status, docMade.body.document && docMade.body.document.file,
        rawDoc.headers.get("content-length")]).slice(0, 180));
  } catch (err) {
    ok("the round 40 HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

async function round41Test() {
  const port = 8142;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function askH(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try { if ((await askH("/api/health")).status === 200) { up = true; break; } } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the round 41 server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const login = await askH("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    const today = new Date().toISOString().slice(0, 10);

    /* ---- the structured payment term and the cheque over HTTP ---- */
    const payCase = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg", path: "export",
        deliveryPlace: "HTTP warehouse, call +98 912 111 2233",
        buyerMessage: "a private note to the buyer",
        payment: { method: "cheque", dueDate: "2026-06-01", chequeNo: "CH-HTTP-1",
          bank: "Bank Melli" } }) });
    const payCaseId = String((payCase.body && payCase.body.id) || "");
    const payBad = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg",
        payment: { method: "instalment", count: 3 } }) });
    const payBadKind = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Saffron", qty: 5, unit: "kg",
        payment: { method: "bitcoin" } }) });
    ok("a case with a structured cheque payment is accepted over HTTP and an incomplete one is 400",
      payCase.status === 200 && payCase.body.request.payment.chequeNo === "CH-HTTP-1" &&
      payCase.body.request.payment.bank === "Bank Melli" &&
      payCase.body.request.paymentTerms.indexOf("CH-HTTP-1") >= 0 &&
      payBad.status === 400 && payBadKind.status === 400,
      JSON.stringify([payCase.status, payBad.status, payBadKind.status]).slice(0, 140));
    const paySup = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "supplier-add", id: payCaseId, supplierId: "SUP-1" }) });
    const payOffer = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "offer-add", id: payCaseId, supplierId: "SUP-1",
        price: 1200, currency: "USD",
        payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-07-01" } }) });
    const paySup2 = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "supplier-add", id: payCaseId, supplierId: "SUP-2" }) });
    const payOfferBad = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "offer-add", id: payCaseId, supplierId: "SUP-2",
        price: 1190, currency: "USD",
        payment: { method: "cheque", chequeNo: "CH-2" } }) });
    const payEdit = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "edit", id: payCaseId,
        payment: { method: "instalment", dueDate: "2026-08-01", count: 3 } }) });
    ok("an offer with a structured letter of credit is recorded over HTTP and the structured term is edited",
      paySup.status === 200 && paySup2.status === 200 && payOffer.status === 200 &&
      payOffer.body.answer.offer.payment.bank === "Bank Saderat" &&
      payOffer.body.answer.offer.payment.method === "lc" &&
      payOffer.body.answer.offer.paymentTerms.indexOf("Bank Saderat") >= 0 &&
      payOfferBad.status === 400 && payEdit.status === 200 &&
      payEdit.body.after.payment.count === 3,
      JSON.stringify([payOffer.status, payOfferBad.status, payEdit.status]).slice(0, 140));

    /* ---- the supplier hold on the case and on the link ---- */
    const holdParty = await askH("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "HTTP Hold Company", country: "IR" }) });
    const holdPartyId = String((holdParty.body && holdParty.body.party &&
      holdParty.body.party.id) || "");
    const holdAdd = await askH("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", name: "HTTP Hold Company",
        list: "HTTP list", country: "IR" }) });
    const holdScreen = await askH("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "screen", name: "HTTP Hold Company",
        subjectKind: "party", subjectId: holdPartyId, country: "IR" }) });
    const holdCase = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Dates", qty: 3, unit: "t", path: "export",
        partyId: holdPartyId }) });
    const holdCaseId = String((holdCase.body && holdCase.body.id) || "");
    const holdLink = await askH("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "link", id: holdPartyId,
        account: "USR-HTTP-HOLD-LINK" }) });
    const holdClear = await askH("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "clear", kind: "party", subjectId: holdPartyId,
        reason: "not the listed company" }) });
    const freeCase = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Dates", qty: 4, unit: "t", path: "export",
        partyId: holdPartyId }) });
    ok("a case opened for a company held by a sanction flag carries the hold over HTTP, and a cleared flag no longer holds",
      holdParty.status === 200 && holdAdd.status === 200 && holdScreen.status === 200 &&
      holdScreen.body.hit === true && holdCase.status === 200 &&
      holdCase.body.sanctionHold === true && holdCase.body.request.sanctionHold === true &&
      holdCase.body.request.sanctionFlag.indexOf(holdPartyId) > 0 &&
      holdLink.status === 200 && holdLink.body.party.sanctionHold === true &&
      holdClear.status === 200 && holdClear.body.flag.held === false &&
      freeCase.status === 200 && freeCase.body.sanctionHold === false &&
      freeCase.body.request.sanctionHold === undefined,
      JSON.stringify([holdParty.status, holdScreen.status, holdCase.status,
        holdLink.body && holdLink.body.party && holdLink.body.party.sanctionHold,
        freeCase.body && freeCase.body.sanctionHold]).slice(0, 180));

    /* ---- the negotiation room: a held message and its release over HTTP ---- */
    const negOpen = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "open", requestId: payCaseId, supplierId: "SUP-1" }) });
    const negId = String((negOpen.body && negOpen.body.negotiation &&
      negOpen.body.negotiation.id) || "");
    const negPlain = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@http_owner", channel: "telegram", text: "we need 5 kg", requestId: "h-neg-1" }) });
    const negHeld = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@http_owner", channel: "telegram",
        text: "mail me at http.owner@example.com", requestId: "h-neg-2" }) });
    const negBadAct = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: negId, eventId: negHeld.body.event.id,
        decision: "reject" }) });
    const negRelease = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: negId, eventId: negHeld.body.event.id,
        decision: "release" }) });
    const negTwice = await askH("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: negId, eventId: negHeld.body.event.id,
        decision: "release" }) });
    ok("a negotiation message with an email is held, a rejection needs its reason, and it is released once over HTTP",
      negOpen.status === 200 && negPlain.status === 200 && negPlain.body.held === false &&
      negHeld.status === 200 && negHeld.body.held === true &&
      negHeld.body.flags.email === true && negBadAct.status === 400 &&
      negRelease.status === 200 && negRelease.body.event.held === false &&
      negRelease.body.event.decision === "release" && negTwice.status === 409,
      JSON.stringify([negPlain.body && negPlain.body.held, negHeld.body && negHeld.body.held,
        negBadAct.status, negRelease.status, negTwice.status]).slice(0, 160));

    /* ---- the contract room: a held draft, its frozen digest and the release ---- */
    const ctrNew = await askH("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: payCaseId, supplierId: "SUP-1",
        kind: "contract", title: "HTTP held contract", amount: 900, currency: "USD",
        terms: ["FOB Bandar Abbas"], text: "questions: call +98 912 111 2233" }) });
    const ctrNewId = String((ctrNew.body && ctrNew.body.contract &&
      ctrNew.body.contract.id) || "");
    const ctrFinal = await askH("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: ctrNewId }) });
    const ctrSha = String((ctrFinal.body && ctrFinal.body.contract &&
      ctrFinal.body.contract.sha256) || "");
    const ctrRejectNo = await askH("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: ctrNewId, decision: "reject" }) });
    const ctrRelease = await askH("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: ctrNewId, decision: "release" }) });
    const ctrList = await askH("/api/contracts?id=" + encodeURIComponent(ctrNewId),
      { headers: { cookie: owner.cookie } });
    ok("a contract holding a phone number is frozen, released once over HTTP and its digest never moves",
      ctrNew.status === 200 && ctrNew.body.contract.held === true &&
      ctrNew.body.contract.flags.phone === true &&
      ctrFinal.status === 200 && ctrSha.length === 64 &&
      ctrRejectNo.status === 400 && ctrRelease.status === 200 &&
      ctrRelease.body.contract.held === false &&
      ctrRelease.body.contract.sha256 === ctrSha &&
      ctrList.status === 200 && ctrList.body.contract.review.decision === "release",
      JSON.stringify([ctrNew.status, ctrFinal.status, ctrRejectNo.status,
        ctrRelease.status]).slice(0, 160));

    /* ---- disclosure control over HTTP ---- */
    const dscBadField = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: payCaseId,
        fields: "buyerMessage", recipient: "HTTP Bank", purpose: "trade finance" }) });
    const dscMark = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: payCaseId,
        fields: "product,deliveryPlace", recipient: "HTTP Bank",
        purpose: "trade finance check" }) });
    const dscId = String((dscMark.body && dscMark.body.disclosure &&
      dscMark.body.disclosure.id) || "");
    const dscHeld = await askH("/api/disclosure?id=" + encodeURIComponent(dscId),
      { headers: { cookie: owner.cookie } });
    const dscRelease = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "release", id: dscId, decision: "release" }) });
    const dscRead = await askH("/api/disclosure?id=" + encodeURIComponent(dscId),
      { headers: { cookie: owner.cookie } });
    const dscList = await askH("/api/disclosure", { headers: { cookie: owner.cookie } });
    ok("a disclosure with a phone in a field is held over HTTP, then only the named fields leave",
      dscBadField.status === 400 && dscMark.status === 200 && dscMark.body.held === true &&
      dscMark.body.disclosure.flags.phone === true &&
      dscHeld.status === 200 && dscHeld.body.released === null &&
      dscRelease.status === 200 && dscRelease.body.disclosure.held === false &&
      dscRead.status === 200 && dscRead.body.released.product === "Saffron" &&
      dscRead.body.released.deliveryPlace.indexOf("912") > 0 &&
      dscRead.body.released.qty === undefined &&
      dscRead.body.released.buyer === undefined &&
      dscRead.body.released.buyerMessage === undefined &&
      dscList.status === 200 && (dscList.body.disclosures || []).some(function (one) {
        return one.id === dscId;
      }),
      JSON.stringify([dscBadField.status, dscMark.status, dscHeld.body && dscHeld.body.released,
        dscRelease.status, dscRead.status]).slice(0, 180));

    /* ---- the one disclosure ladder over HTTP: a field of a later rung waits
       for it, the goods leave at the public rung, and the same payment term is
       released once the case carries an offer ---- */
    const revAnon = await askH("/api/disclosure-policy");
    const revPolicy = await askH("/api/disclosure-policy", { headers: { cookie: owner.cookie } });
    const revFresh = await askH("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Barley", qty: 20, unit: "t", path: "import",
        paymentTerms: "cash against documents", budget: "12000 USD" }) });
    const revFreshId = String((revFresh.body && revFresh.body.id) || "");
    const revBudget = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: revFreshId,
        fields: "budget", recipient: "HTTP Bank", purpose: "trade finance" }) });
    const revPayment = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: revFreshId,
        fields: "paymentTerms", recipient: "HTTP Bank", purpose: "trade finance" }) });
    const revGoods = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: revFreshId,
        fields: "product,qty", recipient: "HTTP Forwarder", purpose: "freight booking" }) });
    const revOffered = await askH("/api/disclosure", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "mark", subjectKind: "request", subjectId: payCaseId,
        fields: "paymentTerms", recipient: "HTTP Bank",
        purpose: "trade finance at the offer" }) });
    ok("the written policy is read over HTTP, a later rung is refused at the public rung and released at the identity rung",
      revAnon.status === 401 &&
      revPolicy.status === 200 && revPolicy.body.ok === true &&
      revPolicy.body.levels.length === 4 && revPolicy.body.stages.length === 17 &&
      revPolicy.body.kinds.length === 6 &&
      revFresh.status === 200 &&
      revBudget.status === 400 && revBudget.body.level === "public" &&
      revBudget.body.error.indexOf("contact") > 0 &&
      revPayment.status === 400 && revPayment.body.level === "public" &&
      revPayment.body.error.indexOf("identity") > 0 &&
      revGoods.status === 200 && revGoods.body.level === "public" &&
      revOffered.status === 200 && revOffered.body.level === "identity" &&
      revOffered.body.disclosure.level === "identity" &&
      revOffered.body.disclosure.fields.join(",") === "paymentTerms",
      JSON.stringify([revAnon.status, revPolicy.status, revBudget.status,
        revBudget.body && revBudget.body.error, revPayment.status, revGoods.status,
        revOffered.status, revOffered.body && revOffered.body.level]).slice(0, 240));

    /* ---- the periodic finance summary over HTTP ---- */
    const finDue = await askH("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "due", dealId: "DEAL-HTTP-FIN", currency: "USD",
        due: 50000 }) });
    const finCollect = await askH("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-HTTP-FIN", id: "H-FIN-1",
        amount: 30000, tax: 3000, passThrough: 1000, ref: "H-RCPT-1" }) });
    const finRefund = await askH("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "refund", dealId: "DEAL-HTTP-FIN", id: "H-FIN-2",
        amount: 2000, ref: "H-RCPT-2" }) });
    const finSum = await askH("/api/finance-summary?from=" + encodeURIComponent(today) +
      "&to=" + encodeURIComponent(today), { headers: { cookie: owner.cookie } });
    const finUsd = ((finSum.body && finSum.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    const finBad = await askH("/api/finance-summary?from=2026-02-30&to=" +
      encodeURIComponent(today), { headers: { cookie: owner.cookie } });
    const finPost = await askH("/api/finance-summary", { method: "POST",
      headers: owner, body: "{}" });
    const finNoSession = await askH("/api/finance-summary");
    ok("the periodic finance summary reads received, net, outstanding and invoiced over HTTP and refuses a bad day",
      finDue.status === 200 && finCollect.status === 200 && finRefund.status === 200 &&
      finSum.status === 200 && finSum.body.days === 1 &&
      finUsd.received === 30000 && finUsd.tax === 3000 && finUsd.passThrough === 1000 &&
      finUsd.refunds === 2000 && finUsd.net === 24000 && finUsd.outstanding === 22000 &&
      finUsd.invoiced === 0 && finUsd.paidOut === 0 && finUsd.ledgers === 1 &&
      finUsd.events === 2 && finBad.status === 400 && finPost.status === 405 &&
      finNoSession.status === 401,
      JSON.stringify([finSum.status, finUsd, finBad.status, finPost.status]).slice(0, 220));

    /* ---- the WebP and the GIF over HTTP ---- */
    const webpChunk = function (name, data) {
      const head = Buffer.alloc(8);
      head.write(name, 0, 4, "ascii");
      head.writeUInt32LE(data.length, 4);
      return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
    };
    const webpFlags = Buffer.alloc(10, 0);
    webpFlags[0] = 0x0c;
    const webp = Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.alloc(4),
      Buffer.from("WEBP", "ascii"), webpChunk("VP8X", webpFlags),
      webpChunk("EXIF", Buffer.from("Exif\u0000\u0000http-camera-place", "latin1")),
      webpChunk("XMP ", Buffer.from("<x:xmpmeta>author</x:xmpmeta>", "latin1")),
      webpChunk("VP8 ", Buffer.from([9, 8, 7, 6, 5, 4]))]);
    webp.writeUInt32LE(webp.length - 8, 4);
    const webpMade = await askH("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "HTTP WebP photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.webp", mime: "image/webp",
        data: webp.toString("base64") }) });
    const webpId = String((webpMade.body && webpMade.body.document &&
      webpMade.body.document.id) || "");
    const webpRaw = await askH("/api/documents?raw=" + encodeURIComponent(webpId),
      { headers: { cookie: owner.cookie } });
    ok("a WebP document is kept without its EXIF and XMP chunks over HTTP and its VP8X flags are cleared",
      webpMade.status === 200 && webpMade.body.document.file.withoutMetadata === true &&
      webpMade.body.document.file.bytes === webp.length -
        webpChunk("EXIF", Buffer.from("Exif\u0000\u0000http-camera-place", "latin1")).length -
        webpChunk("XMP ", Buffer.from("<x:xmpmeta>author</x:xmpmeta>", "latin1")).length &&
      webpRaw.status === 200 && webpRaw.text.indexOf("EXIF") === -1 &&
      webpRaw.text.indexOf("XMP ") === -1 && webpRaw.text.indexOf("VP8X") >= 0 &&
      Number(webpRaw.headers.get("content-length")) === webpMade.body.document.file.bytes,
      JSON.stringify([webpMade.status, webpMade.body.document &&
        webpMade.body.document.file]).slice(0, 180));
    const gifSub = function (data) {
      return Buffer.concat([Buffer.from([data.length]), Buffer.from(data, "latin1"),
        Buffer.from([0])]);
    };
    const gifImage = Buffer.concat([Buffer.from([0x2c]), Buffer.alloc(9, 0),
      Buffer.from([2]), gifSub("http-pixels")]);
    const gif = Buffer.concat([Buffer.from("GIF89a", "ascii"), Buffer.alloc(7, 0),
      Buffer.from([0x21, 0xfe]), gifSub("http comment block"), gifImage,
      Buffer.from([0x3b])]);
    const gifMade = await askH("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "HTTP GIF photo", kind: "other",
        dealId: "DEAL-1", fileName: "photo.gif", mime: "image/gif",
        data: gif.toString("base64") }) });
    const gifId = String((gifMade.body && gifMade.body.document &&
      gifMade.body.document.id) || "");
    const gifRaw = await askH("/api/documents?raw=" + encodeURIComponent(gifId),
      { headers: { cookie: owner.cookie } });
    ok("a GIF document is kept without its comment block over HTTP and the image stays",
      gifMade.status === 200 && gifMade.body.document.file.withoutMetadata === true &&
      gifMade.body.document.file.bytes === gif.length -
        (2 + gifSub("http comment block").length) &&
      gifRaw.status === 200 && gifRaw.text.indexOf("http comment") === -1 &&
      gifRaw.text.indexOf("http-pixels") >= 0 &&
      Number(gifRaw.headers.get("content-length")) === gifMade.body.document.file.bytes,
      JSON.stringify([gifMade.status, gifMade.body.document &&
        gifMade.body.document.file]).slice(0, 180));
  } catch (err) {
    ok("the round 41 HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

async function round42Test() {
  const port = 8143;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function ask42(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try { if ((await ask42("/api/health")).status === 200) { up = true; break; } } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the round 42 server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const login = await ask42("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    const invitedSup = await ask42("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Round 42 Supplier",
        email: "round42.supplier@example.com", role: "supplier" }) });
    await ask42("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invitedSup.body.token, password: "round42-pass-9" }) });
    const supLogin = await ask42("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "round42.supplier@example.com",
        password: "round42-pass-9" }) });
    const supCookie = String(supLogin.headers.get("set-cookie") || "").split(";")[0];

    /* ---- a cross-site POST with a session cookie is refused on the rooms ---- */
    const evil = { "content-type": "application/json", "x-irx-csrf": "1",
      "sec-fetch-site": "cross-site", "origin": "https://evil.example",
      cookie: owner.cookie };
    const evilNeg = await ask42("/api/negotiations", { method: "POST", headers: evil,
      body: JSON.stringify({ action: "review", id: "NEG-X", eventId: "NE-X",
        decision: "release" }) });
    const evilSan = await ask42("/api/sanctions", { method: "POST", headers: evil,
      body: JSON.stringify({ action: "flags" }) });
    const evilCtr = await ask42("/api/contracts", { method: "POST", headers: evil,
      body: JSON.stringify({ action: "review", id: "CTR-X", decision: "release" }) });
    const evilMkt = await ask42("/api/market", { method: "POST", headers: evil,
      body: JSON.stringify({ action: "import", csv: "product,value\nx,1" }) });
    const evilDsc = await ask42("/api/disclosure", { method: "POST", headers: evil,
      body: JSON.stringify({ action: "release", id: "DSC-X", decision: "release" }) });
    const sameNeg = await ask42("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "bogus" }) });
    const sameSan = await ask42("/api/sanctions", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "flags" }) });
    ok("a cross-site POST with a session cookie is refused on the rooms and a same-origin one still reaches them",
      evilNeg.status === 403 && evilSan.status === 403 && evilCtr.status === 403 &&
      evilMkt.status === 403 && evilDsc.status === 403 &&
      sameNeg.status === 400 && sameSan.status === 200,
      JSON.stringify([evilNeg.status, evilSan.status, evilCtr.status, evilMkt.status,
        evilDsc.status, sameNeg.status, sameSan.status]).slice(0, 160));

    /* ---- the pilot readiness reading ---- */
    const readyAnon = await ask42("/api/pilot-readiness");
    const readySup = await ask42("/api/pilot-readiness", { headers: { cookie: supCookie } });
    const readyOwner = await ask42("/api/pilot-readiness", { headers: { cookie: owner.cookie } });
    const readyPost = await ask42("/api/pilot-readiness", { method: "POST", headers: owner,
      body: "{}" });
    const readyStorage = ((readyOwner.body && readyOwner.body.checks) || []).filter(function (one) {
      return one.key === "storage";
    })[0] || {};
    ok("the pilot readiness reading refuses a visitor and a supplier, and names the memory storage as not ready",
      readyAnon.status === 401 && readySup.status === 403 && readyPost.status === 405 &&
      readyOwner.status === 200 && readyOwner.body.ready === false &&
      readyOwner.body.storage === "memory" &&
      readyStorage.level === "required" && readyStorage.ok === false &&
      readyOwner.body.summary.required.passed < readyOwner.body.summary.required.total &&
      readyOwner.body.counts && readyOwner.body.counts.buyers >= 1 &&
      readyOwner.text.indexOf("postgresql://") === -1,
      JSON.stringify([readyAnon.status, readySup.status, readyPost.status,
        readyOwner.status, readyStorage]).slice(0, 180));

    /* ---- the room writes of one address are capped per minute ---- */
    const flood = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: owner.cookie, "x-forwarded-for": "203.0.113.42" };
    let allowedCount = 0;
    let limitedCount = 0;
    for (let i = 0; i < 241; i += 1) {
      const reached = await ask42("/api/sanctions", { method: "POST", headers: flood,
        body: JSON.stringify({ action: "flags" }) });
      if (reached.status === 200) allowedCount += 1;
      else if (reached.status === 429) limitedCount += 1;
    }
    ok("the room writes of one address are capped per minute and the next change is 429",
      allowedCount === 240 && limitedCount === 1,
      JSON.stringify([allowedCount, limitedCount]));
  } catch (err) {
    ok("the round 42 HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Round 43: one whole pilot trade over HTTP, end to end, on a real server with
   no database (memory mode): the supplier's public file, the owner's question
   and the supplier's answer, the owner's approval, the supplier and sales
   accounts, the case with its structured payment, the supplier and the offer,
   the deal, the negotiation with a held message and its release, the contract
   with its frozen digest, both acceptances and its archive, the document of the
   deal with its raw read and its verification, the shipment and its recorded
   events, the collection ledger, the invoice and its payment, the periodic
   finance summary, the support ticket, the audit trail and the pilot readiness
   reading. It also checks that an account is refused what is not its own.
   This is not a database test: the same records on PostgreSQL are in the
   Stage B suite; nothing here is claimed as a database test. */
async function round43Test() {
  const port = 8144;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function ask43(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try { if ((await ask43("/api/health")).status === 200) { up = true; break; } } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the round 43 server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const login = await ask43("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    const act = function (type, extra) {
      return ask43("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify(Object.assign({ type: type }, extra || {})) });
    };
    async function account(name, email, role, extra) {
      const invited = await ask43("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify(Object.assign({ action: "invite", name: name, email: email,
          role: role }, extra || {})) });
      const accepted = await ask43("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: invited.body.token, password: "round43-pass-9" }) });
      const signed = await ask43("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: "round43-pass-9" }) });
      const cookie = String(signed.headers.get("set-cookie") || "").split(";")[0];
      return { invited: invited, accepted: accepted, signed: signed, cookie: cookie,
        headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie } };
    }

    /* ---- 1. the supplier's public file, the owner's question, the supplier's answer ---- */
    const pubFile = await ask43("/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Pistachio kernels", country: "IR", category: "Nuts",
        description: "Round 43 pilot supplier file", company: "Round 43 Pilot Co",
        contact: "Sara Pilot", email: "round43.supplier@example.com", levels: ["CIF"] }) });
    const fileCode = String((pubFile.body && pubFile.body.code) || "");
    const intake = await ask43("/api/intake", { headers: { cookie: owner.cookie } });
    const fileRow = ((intake.body && intake.body.items) || []).filter(function (one) {
      return one && one.code === fileCode;
    })[0] || {};
    ok("the public supplier file is registered and the owner's queue names it",
      pubFile.status === 200 && fileCode.indexOf("IRX-SUP-") === 0 && Boolean(fileRow.id),
      JSON.stringify([pubFile.status, fileCode, fileRow.id]).slice(0, 160));
    const fileQuestion = await act("intake-move", { id: fileRow.id, status: "needs_info",
      requestId: "round43-intake-question" });
    const supplier = await account("Round 43 Supplier", "round43.supplier@example.com",
      "supplier", { supplierId: "SUP-000002", intakeId: fileRow.id });
    ok("the supplier account is invited for the file and signs in linked to it",
      fileQuestion.status === 200 && supplier.invited.status === 200 &&
      supplier.accepted.status === 200 && supplier.signed.status === 200 &&
      supplier.signed.body.role === "supplier" &&
      supplier.signed.body.account.intakeId === fileRow.id &&
      supplier.signed.body.account.supplierId === "SUP-000002",
      JSON.stringify([fileQuestion.status, supplier.invited.status,
        supplier.accepted.status, supplier.signed.status]).slice(0, 160));
    const ownFile = await ask43("/api/supplier-file", { headers: { cookie: supplier.cookie } });
    const answered = await ask43("/api/supplier-file", { method: "POST",
      headers: supplier.headers, body: JSON.stringify({ answer: "The certificate is attached" }) });
    ok("the supplier reads its own file, answers the question and the file goes to review",
      ownFile.status === 200 && ownFile.body.file.id === fileRow.id &&
      ownFile.body.file.status === "needs_info" &&
      answered.status === 200 && answered.body.ok === true &&
      answered.body.file.status === "under_review" &&
      answered.body.file.answers.length === 1,
      JSON.stringify([ownFile.status, answered.status,
        answered.body && answered.body.file && answered.body.file.status]).slice(0, 160));
    const fileApproved = await act("intake-move", { id: fileRow.id, status: "approved",
      requestId: "round43-intake-approve" });
    ok("the owner approves the answered file", fileApproved.status === 200,
      fileApproved.text.slice(0, 120));

    /* ---- 2. another account is refused what is not its own ---- */
    const buyer = await account("Round 43 Sales", "round43.sales@example.com", "sales");
    const supAccounts = await ask43("/api/accounts", { headers: { cookie: supplier.cookie } });
    const supLedger = await ask43("/api/collections?deal=DEAL-000005",
      { headers: { cookie: supplier.cookie } });
    const supCase = await ask43("/api/requests", { method: "POST", headers: supplier.headers,
      body: JSON.stringify({ product: "Walnuts", qty: 1 }) });
    const supServices = await ask43("/api/services", { headers: { cookie: supplier.cookie } });
    const supReady = await ask43("/api/pilot-readiness", { headers: { cookie: supplier.cookie } });
    const salesAccounts = await ask43("/api/accounts", { headers: { cookie: buyer.cookie } });
    const salesServices = await ask43("/api/services", { headers: { cookie: buyer.cookie } });
    ok("a supplier and a sales account are refused the accounts they may not read, and the supplier is refused the money, the services and the readiness",
      supplier.signed.status === 200 && buyer.signed.status === 200 &&
      supAccounts.status === 403 && supLedger.status === 403 && supCase.status === 403 &&
      supServices.status === 403 && supReady.status === 403 &&
      salesAccounts.status === 403 && salesServices.status === 200,
      JSON.stringify([supAccounts.status, supLedger.status, supCase.status,
        supServices.status, supReady.status, salesAccounts.status,
        salesServices.status]).slice(0, 180));

    /* ---- 3. the case with its structured payment, the supplier and its offer ---- */
    const payCase = await ask43("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ product: "Pistachio kernels", qty: 20, unit: "t",
        path: "export", destCountry: "DE", port: "Hamburg",
        deliveryPlace: "Hamburg warehouse", buyerMessage: "round 43 pilot case",
        payment: { method: "cheque", dueDate: "2026-09-01", chequeNo: "CH-R43-1",
          bank: "Bank Melli" } }) });
    const caseId = String((payCase.body && payCase.body.id) || "");
    ok("the case is opened with its destination, its delivery place and a structured cheque payment",
      payCase.status === 200 && Boolean(caseId) &&
      payCase.body.request.destCountry === "DE" &&
      payCase.body.request.paymentTerms.indexOf("CH-R43-1") >= 0 &&
      payCase.body.request.payment.chequeNo === "CH-R43-1",
      JSON.stringify([payCase.status, caseId]).slice(0, 120));
    const addSup = await ask43("/api/requests", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "supplier-add", id: caseId, supplierId: "SUP-000002" }) });
    const offer = await act("offer-create", { caseId: caseId, side: "supplier",
      supplierId: "SUP-000002", price: 42000, currency: "USD",
      payment: { method: "lc", bank: "Bank Saderat", dueDate: "2026-10-01" },
      requestId: "round43-offer" });
    const offerId = String((offer.body && offer.body.id) || "");
    ok("the supplier's offer is recorded on the case with a letter of credit",
      addSup.status === 200 && offer.status === 200 && offerId.indexOf("OFF-") === 0 &&
      offer.body.answer && offer.body.answer.no === offerId,
      JSON.stringify([addSup.status, offer.status, offerId]).slice(0, 140));
    const deal = await act("deal-create", { caseId: caseId, offerId: offerId,
      requestId: "round43-deal" });
    const dealId = String((deal.body && deal.body.id) || "");
    ok("the deal is made on the case and its chosen offer",
      deal.status === 200 && dealId.indexOf("DEAL-") === 0 &&
      deal.body.answer && deal.body.answer.stage === "offer_evaluation",
      JSON.stringify([deal.status, dealId,
        deal.body && deal.body.answer && deal.body.answer.stage]).slice(0, 140));

    /* ---- 3b. the service request: opened by the manager, approved by the owner ---- */
    const mfaRule = require("../server/mfa.js");
    const mgrInvite = await ask43("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Round 43 Manager",
        email: "round43.manager@example.com", role: "manager" }) });
    const mgrFirst = await ask43("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: mgrInvite.body.token, password: "round43-manager-9" }) });
    const mgrSecret = String((mgrFirst.body && mgrFirst.body.secret) || "");
    const mgrDone = await ask43("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: mgrInvite.body.token, password: "round43-manager-9",
        mfaSecret: mgrSecret, code: mfaRule.code(mgrSecret, Date.now()) }) });
    const mgrLogin = await ask43("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "round43.manager@example.com",
        password: "round43-manager-9", code: mfaRule.code(mgrSecret, Date.now()) }) });
    const mgrCookie = String(mgrLogin.headers.get("set-cookie") || "").split(";")[0];
    const mgr = { "content-type": "application/json", "x-irx-csrf": "1", cookie: mgrCookie };
    ok("the manager account is invited, proves its authenticator and signs in",
      mgrInvite.status === 200 && mgrFirst.status === 428 && mgrSecret.length >= 10 &&
      mgrDone.status === 200 && mgrDone.body.account.active === true &&
      mgrDone.body.account.mfa === true && mgrLogin.status === 200 &&
      mgrLogin.body.role === "manager",
      JSON.stringify([mgrInvite.status, mgrFirst.status, mgrDone.status,
        mgrLogin.status]).slice(0, 160));
    const svcMade = await ask43("/api/services", { method: "POST", headers: mgr,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Round 43 sea freight", requestId: caseId, origin: "Bandar Abbas",
        destination: "Hamburg", quantity: "20", unit: "t", incoterm: "CIF",
        deadline: "2026-12-01", currency: "USD", channel: "email",
        providers: ["Round 43 Forwarder"] }) });
    const svcId = String((svcMade.body && svcMade.body.request &&
      svcMade.body.request.id) || "");
    const svcPending = await ask43("/api/services", { method: "POST", headers: mgr,
      body: JSON.stringify({ action: "step", id: svcId, status: "pending_approval" }) });
    const svcSelf = await ask43("/api/services", { method: "POST", headers: mgr,
      body: JSON.stringify({ action: "approve", id: svcId, note: "itself" }) });
    const svcApprove = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "approve", id: svcId,
        note: "checked against the case" }) });
    const svcQueued = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "step", id: svcId, status: "queued" }) });
    const svcSent = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "step", id: svcId, status: "sent" }) });
    const svcAnswer = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "step", id: svcId, status: "answered",
        provider: "Round 43 Forwarder", price: "1800", currency: "USD", unit: "t",
        days: "22", validUntil: "2026-12-01" }) });
    const svcAnswerTwo = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "step", id: svcId, status: "answered",
        provider: "Second Round 43 Forwarder", price: "1900", currency: "USD",
        unit: "t", days: "18" }) });
    const svcCompare = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "compare", id: svcId }) });
    const svcRespond = (svcAnswer.body.request.responses || [])[0] || {};
    const svcNoReason = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "award", id: svcId,
        responseId: svcRespond.id }) });
    const svcAward = await ask43("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "award", id: svcId, responseId: svcRespond.id,
        note: "the best transit and price" }) });
    ok("the service request is opened by the manager, approved by another person, queued once, answered twice, compared and awarded",
      svcMade.status === 200 && svcId.indexOf("SRV-") === 0 &&
      svcMade.body.request.status === "draft" &&
      svcPending.status === 200 && svcSelf.status === 400 &&
      svcApprove.status === 200 && svcApprove.body.request.status === "approved" &&
      Boolean(svcApprove.body.request.approvedBy) &&
      svcQueued.status === 200 && Boolean(svcQueued.body.request.outboxId) &&
      svcSent.status === 200 && svcSent.body.request.status === "sent" &&
      svcAnswer.status === 200 && svcAnswerTwo.status === 200 &&
      svcAnswer.body.request.responses.length === 1 &&
      svcAnswerTwo.body.request.responses.length === 2 &&
      svcCompare.status === 200 && svcCompare.body.offers.length === 2 &&
      svcCompare.body.choice === null && svcNoReason.status === 400 &&
      svcAward.status === 200 && svcAward.body.request.status === "awarded",
      JSON.stringify([svcMade.status, svcSelf.status, svcApprove.status,
        svcCompare.status, svcNoReason.status, svcAward.status]).slice(0, 180));
    const svcOwnerList = await ask43("/api/services", { headers: { cookie: owner.cookie } });
    const svcMgrList = await ask43("/api/services", { headers: { cookie: mgrCookie } });
    const svcSalesList = await ask43("/api/services", { headers: { cookie: buyer.cookie } });
    ok("the awarded service request is read by the owner and the manager, and by no other account",
      svcOwnerList.status === 200 && svcMgrList.status === 200 &&
      svcSalesList.status === 200 &&
      (svcOwnerList.body.requests || []).some(function (one) { return one.id === svcId; }) &&
      (svcMgrList.body.requests || []).some(function (one) { return one.id === svcId; }) &&
      (svcSalesList.body.requests || []).length === 0,
      JSON.stringify([svcOwnerList.status, svcMgrList.status,
        (svcSalesList.body.requests || []).length]).slice(0, 160));

    /* ---- 4. the negotiation: a held message and its release ---- */
    const negOpen = await ask43("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "open", requestId: caseId, supplierId: "SUP-000002" }) });
    const negId = String((negOpen.body && negOpen.body.negotiation &&
      negOpen.body.negotiation.id) || "");
    const negPlain = await ask43("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@round43_owner", channel: "telegram",
        text: "we can ship in three weeks", requestId: "r43-neg-1" }) });
    const negHeld = await ask43("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "post", id: negId, side: "buyer",
        account: "@round43_owner", channel: "telegram",
        text: "write to round43.owner@example.com", requestId: "r43-neg-2" }) });
    const negReview = await ask43("/api/negotiations", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "review", id: negId,
        eventId: negHeld.body.event.id, decision: "release" }) });
    ok("the negotiation opens and a message with an email is held until the owner releases it once",
      negOpen.status === 200 && negPlain.status === 200 && negPlain.body.held === false &&
      negHeld.status === 200 && negHeld.body.held === true &&
      negHeld.body.flags.email === true &&
      negReview.status === 200 && negReview.body.event.held === false &&
      negReview.body.event.decision === "release",
      JSON.stringify([negOpen.status, negPlain.body && negPlain.body.held,
        negHeld.body && negHeld.body.held, negReview.status]).slice(0, 160));

    /* ---- 5. the contract: frozen, accepted by both sides, agreed and archived ---- */
    const contract = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-000002",
        dealId: dealId, kind: "contract", title: "Round 43 pilot contract", amount: 42000,
        currency: "USD", terms: ["FOB Bandar Abbas", "Letter of credit at sight"],
        text: "Goods: 20 t pistachio kernels. Delivery to Hamburg.",
        obligations: ["buyer | Open the letter of credit | 2026-06-01",
          "supplier | Ship the goods | 2026-07-01",
          "buyer | Pay the balance | 2026-08-01"] }) });
    const contractId = String((contract.body && contract.body.contract &&
      contract.body.contract.id) || "");
    const contractBadDeal = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", requestId: caseId, supplierId: "SUP-000002",
        dealId: "DEAL-NOPE", kind: "contract", title: "No such deal",
        terms: ["FOB Bandar Abbas"] }) });
    const contractFinal = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "finalize", id: contractId }) });
    const digest = String((contractFinal.body && contractFinal.body.contract &&
      contractFinal.body.contract.sha256) || "");
    const acceptBuyer = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "accept", id: contractId, side: "buyer",
        note: "buyer accepts" }) });
    const acceptSupplier = await ask43("/api/contracts", { method: "POST",
      headers: supplier.headers,
      body: JSON.stringify({ action: "accept", id: contractId, side: "supplier",
        note: "supplier accepts" }) });
    const oblNoNote = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-1",
        act: "done" }) });
    const oblWrongSide = await ask43("/api/contracts", { method: "POST",
      headers: supplier.headers,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-1",
        act: "done", note: "supplier on buyer side" }) });
    const oblDone = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-1",
        act: "done", note: "bank opened the credit" }) });
    const oblSupDone = await ask43("/api/contracts", { method: "POST",
      headers: supplier.headers,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-2",
        act: "done", note: "shipped on 20 June" }) });
    const oblTwice = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-1",
        act: "done", note: "again" }) });
    const oblWaive = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "obligation", id: contractId, obligationId: "OBL-3",
        act: "waived", reason: "the parties agreed to pay later" }) });
    const archiveNo = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "archive", id: contractId }) });
    const archive = await ask43("/api/contracts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "archive", id: contractId, reason: "pilot flow done" }) });
    const contractRead = await ask43("/api/contracts?id=" + encodeURIComponent(contractId),
      { headers: { cookie: owner.cookie } });
    ok("the contract is frozen with its digest, accepted by both sides with signatures, its obligations settled and archived",
      contract.status === 200 && contractId.indexOf("CTR-") === 0 &&
      contractBadDeal.status === 404 &&
      contract.body.contract.dealId === dealId &&
      contract.body.contract.accounting &&
      contract.body.contract.accounting.dealId === dealId &&
      typeof contract.body.contract.accounting.invoiced === "number" &&
      contractFinal.status === 200 && digest.length === 64 &&
      acceptBuyer.status === 200 && acceptBuyer.body.agreed === false &&
      acceptSupplier.status === 200 && acceptSupplier.body.agreed === true &&
      acceptSupplier.body.contract.status === "agreed" &&
      oblNoNote.status === 400 && oblDone.status === 200 &&
      oblWrongSide.status === 403 && oblSupDone.status === 200 &&
      oblTwice.status === 409 && oblWaive.status === 200 &&
      archiveNo.status === 400 && archive.status === 200 &&
      archive.body.contract.status === "archived" &&
      contractRead.status === 200 &&
      contractRead.body.contract.sha256 === digest &&
      contractRead.body.contract.accepted.buyer === true &&
      contractRead.body.contract.accepted.supplier === true &&
      contractRead.body.contract.signatures.buyer.sha256 === digest &&
      contractRead.body.contract.signatures.supplier.sha256 === digest &&
      contractRead.body.contract.signatures.buyer.signer.length > 0 &&
      contractRead.body.contract.signatures.buyer.signer ===
        acceptBuyer.body.contract.accepts.buyer.by &&
      contractRead.body.contract.obligations[0].status === "done" &&
      contractRead.body.contract.obligations[1].status === "done" &&
      contractRead.body.contract.obligations[2].status === "waived" &&
      contractRead.body.contract.obligations[2].statusNote === "the parties agreed to pay later",
      JSON.stringify([contract.status, contractFinal.status, acceptBuyer.status,
        acceptSupplier.status, oblNoNote.status, oblDone.status, oblWrongSide.status,
        archive.status]).slice(0, 180));

    /* ---- 6. the document of the deal: kept, read raw, verified ---- */
    const textDoc = "Round 43 terms: FOB Bandar Abbas; 20 t pistachio kernels; Hamburg.";
    const docMade = await ask43("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Round 43 terms", kind: "contract",
        dealId: dealId, fileName: "terms-r43.txt", mime: "text/plain",
        data: Buffer.from(textDoc, "utf8").toString("base64") }) });
    const docId = String((docMade.body && docMade.body.document &&
      docMade.body.document.id) || "");
    const docRaw = await ask43("/api/documents?raw=" + encodeURIComponent(docId),
      { headers: { cookie: owner.cookie } });
    const docVerified = await ask43("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "verify", id: docId, status: "verified" }) });
    const docList = await ask43("/api/documents?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner.cookie } });
    ok("the document of the deal is kept, read raw, verified and listed",
      docMade.status === 200 && docId.indexOf("DOC-") === 0 &&
      docMade.body.document.status === "pending" &&
      docRaw.status === 200 && docRaw.text.indexOf("FOB Bandar Abbas") >= 0 &&
      docVerified.status === 200 && docVerified.body.document.status === "verified" &&
      docList.status === 200 && (docList.body.documents || []).some(function (one) {
        return one.id === docId && one.status === "verified";
      }),
      JSON.stringify([docMade.status, docRaw.status, docVerified.status]).slice(0, 160));

    /* ---- 7. the shipment: booked simulated, then the forward chain ---- */
    const ship = await ask43("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: dealId, mode: "sea",
        origin: "Bandar Abbas", destination: "Hamburg", carrier: "IRX Pilot Line",
        trackingRef: "R43-TRK-1", simulated: true }) });
    const shipId = String((ship.body && ship.body.shipment &&
      ship.body.shipment.id) || "");
    const shipMoved = await ask43("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "event", id: shipId, code: "in_transit",
        place: "Hormuz", simulated: false }) });
    const shipCustoms = await ask43("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "event", id: shipId, code: "customs",
        place: "Hamburg", simulated: false }) });
    const shipDelivered = await ask43("/api/logistics", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "event", id: shipId, code: "delivered",
        place: "Hamburg", simulated: false }) });
    ok("the shipment is booked simulated, moves through the chain once and is delivered",
      ship.status === 200 && shipId.indexOf("SHP-") === 0 &&
      ship.body.shipment.onlySimulated === true &&
      shipMoved.status === 200 && shipMoved.body.shipment.status === "in_transit" &&
      shipCustoms.status === 200 && shipCustoms.body.shipment.status === "customs" &&
      shipDelivered.status === 200 && shipDelivered.body.shipment.status === "delivered" &&
      shipDelivered.body.shipment.recordedEvents === 3,
      JSON.stringify([ship.status, shipMoved.status, shipCustoms.status,
        shipDelivered.status]).slice(0, 160));

    /* ---- 8. the collection ledger, the invoice and the periodic summary ---- */
    const due = await ask43("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "due", dealId: dealId, currency: "USD", due: 60000 }) });
    const collect = await ask43("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: dealId, id: "R43-C1",
        amount: 30000, tax: 3000, passThrough: 1000, ref: "R43-RCPT-1" }) });
    ok("the commission due is a term and the collection is recorded with its receipt",
      due.status === 200 && due.body.ledger && due.body.ledger.totals &&
      due.body.ledger.totals.collected === 0 &&
      collect.status === 200 && collect.body.ledger && collect.body.ledger.totals &&
      collect.body.ledger.totals.collected === 30000,
      JSON.stringify([due.status, collect.status]).slice(0, 140));
    const invoice = await ask43("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: dealId, currency: "USD",
        amount: 10000, dueDate: "2026-10-01" }) });
    const invoiceId = String((invoice.body && invoice.body.invoice &&
      invoice.body.invoice.id) || "");
    const invoiceIssued = await ask43("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invoiceId }) });
    const invoicePaid = await ask43("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invoiceId, paymentId: "R43-PAY-1",
        amount: 10000, ref: "R43-RCPT-1", eventId: "R43-C1" }) });
    const commission = await ask43("/api/commission?deal=" + encodeURIComponent(dealId),
      { headers: { cookie: owner.cookie } });
    ok("the invoice of the deal is drafted, issued and paid from the collection event, and the commission truth reads the deal",
      invoice.status === 200 && invoiceId.indexOf("INV-") === 0 &&
      invoice.body.invoice.status === "draft" &&
      invoiceIssued.status === 200 && invoiceIssued.body.invoice.status === "issued" &&
      invoicePaid.status === 200 && invoicePaid.body.invoice.status === "paid" &&
      commission.status === 200 && commission.body.dealId === dealId,
      JSON.stringify([invoice.status, invoiceIssued.status, invoicePaid.status,
        commission.status]).slice(0, 160));
    const today = new Date().toISOString().slice(0, 10);
    const finSum = await ask43("/api/finance-summary?from=" + encodeURIComponent(today) +
      "&to=" + encodeURIComponent(today), { headers: { cookie: owner.cookie } });
    const usd = ((finSum.body && finSum.body.currencies) || []).filter(function (one) {
      return one.currency === "USD";
    })[0] || {};
    ok("the periodic finance summary reads the period's received, net, outstanding and invoiced from the real records",
      finSum.status === 200 && finSum.body.days === 1 &&
      usd.received === 30000 && usd.tax === 3000 && usd.passThrough === 1000 &&
      usd.net === 26000 && usd.outstanding === 30000 && usd.invoiced === 10000,
      JSON.stringify([finSum.status, usd]).slice(0, 220));

    /* ---- 9. the support ticket: opened, answered and closed ---- */
    const ticket = await ask43("/api/tickets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", subject: "Round 43 pilot ticket",
        kind: "support", priority: "normal", dealId: dealId,
        message: "Please confirm the pilot documents." }) });
    const ticketId = String((ticket.body && ticket.body.ticket &&
      ticket.body.ticket.id) || "");
    const ticketReply = await ask43("/api/tickets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "reply", id: ticketId,
        message: "The documents are in the Document Center." }) });
    const ticketClose = await ask43("/api/tickets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "close", id: ticketId,
        reason: "answered and closed" }) });
    const ticketList = await ask43("/api/tickets", { headers: { cookie: owner.cookie } });
    ok("the support ticket is opened, answered and closed, and the register reads it closed",
      ticket.status === 200 && ticketId.indexOf("TCK-") === 0 &&
      ticket.body.ticket.status === "open" &&
      ticketReply.status === 200 && ticketReply.body.ticket.status === "answered" &&
      ticketClose.status === 200 && ticketClose.body.ticket.status === "closed" &&
      ticketList.status === 200 && (ticketList.body.tickets || []).some(function (one) {
        return one.id === ticketId && one.status === "closed";
      }),
      JSON.stringify([ticket.status, ticketReply.status, ticketClose.status]).slice(0, 160));

    /* ---- 10. the audit trail and the pilot readiness reading ---- */
    const audit = await ask43("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const trail = (audit.body && audit.body.trail) || [];
    ok("the audit trail holds the pilot's own change and the owner reads it",
      audit.status === 200 && audit.body.ok === true &&
      trail.some(function (one) {
        return one.action === "deal.create" && one.recordId === dealId;
      }),
      JSON.stringify([audit.status, trail.length]).slice(0, 120));
    const readiness = await ask43("/api/pilot-readiness", { headers: { cookie: owner.cookie } });
    const checks = {};
    ((readiness.body && readiness.body.checks) || []).forEach(function (one) {
      checks[one.key] = one;
    });
    ok("the pilot readiness reading names the memory storage as failing, the sign-in gate as passed and the security keys as open",
      readiness.status === 200 && readiness.body.ready === false &&
      readiness.body.storage === "memory" &&
      checks.storage && checks.storage.ok === false &&
      checks.signIn && checks.signIn.ok === true &&
      checks.secondFactor && checks.secondFactor.ok === false &&
      checks.backupSigning && checks.backupSigning.ok === false &&
      checks.auditTrail && checks.auditTrail.ok === false &&
      readiness.body.counts.deals >= 1 &&
      readiness.text.indexOf("postgresql://") === -1,
      JSON.stringify([readiness.status, readiness.body && readiness.body.ready,
        checks.signIn, checks.storage]).slice(0, 200));
  } catch (err) {
    ok("the round 43 HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Round 46 — the product listings and My Lists over HTTP on a real server (no
   database, memory mode): a supplier account's listing with its trade path and
   its terms, the draft → published → archived flow, another account refused it,
   the public view with no account or contact detail, one view per customer per
   day, the inquiry, the search and the rank, and a customer's saved list that
   only its own account reads and changes. */
async function round46Test() {
  const port = 8150;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", DATABASE_URL: "",
    DATABASE_URL_DEV: "", BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });
  async function ask46(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = {};
    try { body = JSON.parse(text); } catch (err) { body = {}; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try { if ((await ask46("/api/health")).status === 200) { up = true; break; } } catch (err) {}
    await wait(250);
  }
  if (!up) {
    ok("the round 46 server starts", false, log);
    child.kill("SIGKILL");
    return;
  }
  try {
    const login = await ask46("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    async function account(name, email, role, extra) {
      const invited = await ask46("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify(Object.assign({ action: "invite", name: name, email: email,
          role: role }, extra || {})) });
      const accepted = await ask46("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: invited.body.token, password: "round46-pass-9" }) });
      const signed = await ask46("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: "round46-pass-9" }) });
      const cookie = String(signed.headers.get("set-cookie") || "").split(";")[0];
      return { invited: invited, accepted: accepted, signed: signed, cookie: cookie,
        headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie } };
    }
    const supplierA = await account("Round 46 Supplier A", "round46.supplier.a@example.com",
      "supplier", { supplierId: "SUP-000002" });
    const supplierB = await account("Round 46 Supplier B", "round46.supplier.b@example.com",
      "supplier", { supplierId: "SUP-000003" });
    const buyerA = await account("Round 46 Buyer A", "round46.buyer.a@example.com", "sales");
    const buyerB = await account("Round 46 Buyer B", "round46.buyer.b@example.com", "sales");
    ok("round 46: the two supplier accounts and the two customer accounts are invited and sign in",
      supplierA.signed.status === 200 && supplierB.signed.status === 200 &&
      buyerA.signed.status === 200 && buyerB.signed.status === 200 &&
      supplierA.signed.body.role === "supplier" && buyerA.signed.body.role === "sales",
      JSON.stringify([supplierA.signed.status, supplierB.signed.status,
        buyerA.signed.status, buyerB.signed.status]).slice(0, 160));

    /* ---- 1. a supplier registers its listing as a draft ---- */
    const badPath = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "create", product: "Round 46 pistachio kernels",
        country: "IR", path: "teleport" }) });
    const created = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "create", product: "Round 46 pistachio kernels",
        country: "IR", category: "Nuts", path: "export", moq: "20 t", unit: "t",
        description: "Packed in 25 kg bags. Contact seller46@example.com",
        conditions: "FOB Bandar Abbas",
        specs: [["Grade", "Akbari"], ["Packing", "25 kg bags"]],
        levels: ["CIF", "FOB"] }) });
    const lstId = String((created.body && created.body.listing &&
      created.body.listing.id) || "");
    const ownList = await ask46("/api/listings?mine=1",
      { headers: { cookie: supplierA.cookie } });
    ok("round 46: a supplier account registers its listing as a draft with its trade path and its terms",
      badPath.status === 400 && created.status === 200 && lstId.indexOf("LST-") === 0 &&
      created.body.listing.status === "draft" &&
      Boolean(created.body.listing.ownerId) &&
      created.body.listing.path === "export" && created.body.listing.moq === "20 t" &&
      created.body.listing.specs.length === 2 &&
      created.body.listing.levels.join(",") === "CIF,FOB" &&
      created.body.listing.flags.email === true &&
      ownList.status === 200 && ownList.body.listings.some(function (one) {
        return one.id === lstId && one.status === "draft";
      }),
      JSON.stringify([badPath.status, created.status, lstId]).slice(0, 160));

    /* ---- 2. another supplier is refused the draft and the publish ---- */
    const otherDraft = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: supplierB.cookie } });
    const ownerDraft = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: owner.cookie } });
    const otherPublish = await ask46("/api/listings", { method: "POST",
      headers: supplierB.headers, body: JSON.stringify({ action: "publish", id: lstId }) });
    ok("round 46: another supplier is refused the draft and the publish; the owner reads it whole",
      otherDraft.status === 403 && ownerDraft.status === 200 &&
      ownerDraft.body.listing.status === "draft" && otherPublish.status === 403 &&
      otherPublish.body.permission === "records:own",
      JSON.stringify([otherDraft.status, ownerDraft.status, otherPublish.status]).slice(0, 160));

    /* ---- 3. publish once; the public view; one view per customer per day ---- */
    const published = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "publish", id: lstId }) });
    const publishedTwice = await ask46("/api/listings", { method: "POST",
      headers: supplierA.headers, body: JSON.stringify({ action: "publish", id: lstId }) });
    const buyerRead = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: buyerA.cookie } });
    const buyerAgain = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: buyerA.cookie } });
    const buyerBRead = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: buyerB.cookie } });
    const ownRead = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: supplierA.cookie } });
    ok("round 46: publishing is once, two customers add two views once each, and the public view hides the account and the e-mail",
      published.status === 200 && published.body.listing.status === "published" &&
      published.body.listing.publishedAt > 0 &&
      publishedTwice.status === 409 &&
      buyerRead.status === 200 && buyerRead.body.listing.views === 1 &&
      buyerRead.body.listing.description.indexOf("seller46@example.com") === -1 &&
      buyerRead.body.listing.ownerId === undefined &&
      buyerAgain.body.listing.views === 1 &&
      buyerBRead.body.listing.views === 2 &&
      ownRead.body.listing.views === 2 && ownRead.body.listing.flags.email === true,
      JSON.stringify([published.status, publishedTwice.status,
        buyerRead.body && buyerRead.body.listing && buyerRead.body.listing.views,
        buyerBRead.body && buyerBRead.body.listing && buyerBRead.body.listing.views])
        .slice(0, 200));

    /* ---- 4. an inquiry is one per requestId and counted ---- */
    const inquiry = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "inquire", id: lstId,
        text: "Please quote 5 t CIF Hamburg", requestId: "round46-inq-1" }) });
    const inquiryTwice = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "inquire", id: lstId,
        text: "Please quote 5 t CIF Hamburg", requestId: "round46-inq-1" }) });
    const selfInquiry = await ask46("/api/listings", { method: "POST",
      headers: supplierA.headers,
      body: JSON.stringify({ action: "inquire", id: lstId, text: "My own listing" }) });
    const afterInquiry = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: supplierA.cookie } });
    ok("round 46: the customer's inquiry is counted once per requestId, and the listing's own account cannot inquire on it",
      inquiry.status === 200 && inquiry.body.ok === true && inquiry.body.repeated === false &&
      inquiryTwice.body.repeated === true && selfInquiry.status === 400 &&
      afterInquiry.body.listing.inquiries === 1 &&
      afterInquiry.body.listing.inquiriesLog.length === 1 &&
      afterInquiry.body.listing.inquiriesLog[0].text === "Please quote 5 t CIF Hamburg",
      JSON.stringify([inquiry.status, selfInquiry.status,
        afterInquiry.body && afterInquiry.body.listing &&
        afterInquiry.body.listing.inquiries]).slice(0, 200));

    /* ---- 5. the catalogue: search, path filter and the rank from real signals ---- */
    const bare = await ask46("/api/listings", { method: "POST", headers: supplierB.headers,
      body: JSON.stringify({ action: "create", product: "Round 46 bare walnuts",
        country: "IR", path: "export" }) });
    const bareId = String((bare.body && bare.body.listing && bare.body.listing.id) || "");
    await ask46("/api/listings", { method: "POST", headers: supplierB.headers,
      body: JSON.stringify({ action: "publish", id: bareId }) });
    const found = await ask46("/api/listings?q=pistachio&path=export",
      { headers: { cookie: buyerA.cookie } });
    const noDomestic = await ask46("/api/listings?path=domestic",
      { headers: { cookie: buyerA.cookie } });
    const catalogue = await ask46("/api/listings?path=export",
      { headers: { cookie: buyerA.cookie } });
    ok("round 46: the catalogue searches and filters by trade path, and ranks the complete listing above the bare one",
      bare.status === 200 && bareId.indexOf("LST-") === 0 &&
      found.status === 200 && found.body.count === 1 &&
      found.body.listings[0].id === lstId &&
      noDomestic.body.count === 0 &&
      catalogue.body.count === 2 && catalogue.body.listings[0].id === lstId &&
      catalogue.body.listings[0].rank > catalogue.body.listings[1].rank &&
      String(catalogue.body.rankNote).indexOf("no paid place") > 0,
      JSON.stringify([found.body && found.body.count, noDomestic.body && noDomestic.body.count,
        catalogue.body && catalogue.body.count]).slice(0, 200));

    /* ---- 6. archive: no edit until back in draft; out of the catalogue ---- */
    const archived = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "archive", id: lstId, reason: "season over" }) });
    const locked = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "update", id: lstId, moq: "10 t" }) });
    const backDraft = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "draft", id: lstId }) });
    const afterArchive = await ask46("/api/listings?q=pistachio",
      { headers: { cookie: buyerA.cookie } });
    ok("round 46: an archived listing takes no edit and leaves the catalogue until it is back in draft",
      archived.status === 200 && archived.body.listing.status === "archived" &&
      locked.status === 409 && backDraft.status === 200 &&
      backDraft.body.listing.status === "draft" && afterArchive.body.count === 0,
      JSON.stringify([archived.status, locked.status, backDraft.status,
        afterArchive.body && afterArchive.body.count]).slice(0, 180));
    await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "publish", id: lstId }) });

    /* ---- 7. another supplier's draft stays out; the owner reads it ---- */
    const draftB = await ask46("/api/listings", { method: "POST", headers: supplierB.headers,
      body: JSON.stringify({ action: "create", product: "Round 46 secret draft",
        country: "IR", path: "domestic" }) });
    const draftBId = String((draftB.body && draftB.body.listing &&
      draftB.body.listing.id) || "");
    const draftsA = await ask46("/api/listings?status=draft",
      { headers: { cookie: supplierA.cookie } });
    const draftsOwner = await ask46("/api/listings?status=draft",
      { headers: { cookie: owner.cookie } });
    ok("round 46: another supplier's draft stays out of the catalogue and the owner reads it",
      draftB.status === 200 && draftBId.indexOf("LST-") === 0 &&
      draftsA.status === 200 && draftsA.body.listings.every(function (one) {
        return one.id !== draftBId;
      }) &&
      draftsOwner.status === 200 && draftsOwner.body.listings.some(function (one) {
        return one.id === draftBId;
      }),
      JSON.stringify([draftB.status, draftsA.body && draftsA.body.count,
        draftsOwner.body && draftsOwner.body.count]).slice(0, 160));

    /* ---- 8. My Lists: only its own account reads and changes it ---- */
    const ml = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-create", name: "Round 46 Hamburg nuts" }) });
    const mlId = String((ml.body && ml.body.myList && ml.body.myList.id) || "");
    const mlTwin = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-create", name: "Round 46 Hamburg nuts" }) });
    const mlAdd = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-add", id: mlId, listingId: lstId }) });
    const mlAddTwice = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-add", id: mlId, listingId: lstId }) });
    const mlMissing = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-add", id: mlId, listingId: "LST-NOPE" }) });
    const mlList = await ask46("/api/listings?kind=mylists&id=" + encodeURIComponent(mlId),
      { headers: { cookie: buyerA.cookie } });
    ok("round 46: a saved list is created, the same listing twice is one item, and a missing listing is refused",
      ml.status === 200 && mlId.indexOf("MLST-") === 0 && mlTwin.status === 409 &&
      mlAdd.status === 200 && mlAdd.body.myList.items.length === 1 &&
      mlAddTwice.body.repeated === true && mlAddTwice.body.myList.items.length === 1 &&
      mlMissing.status === 404 &&
      mlList.status === 200 && mlList.body.myList.items.length === 1 &&
      mlList.body.myList.items[0].product === "Round 46 pistachio kernels" &&
      mlList.body.myList.items[0].available === true,
      JSON.stringify([ml.status, mlTwin.status, mlAdd.status, mlMissing.status])
        .slice(0, 200));
    const mlOtherAdd = await ask46("/api/listings", { method: "POST", headers: buyerB.headers,
      body: JSON.stringify({ action: "list-add", id: mlId, listingId: lstId }) });
    const mlOtherRead = await ask46("/api/listings?kind=mylists&id=" + encodeURIComponent(mlId),
      { headers: { cookie: buyerB.cookie } });
    const mlOtherList = await ask46("/api/listings?kind=mylists",
      { headers: { cookie: buyerB.cookie } });
    const mlOwnerList = await ask46("/api/listings?kind=mylists",
      { headers: { cookie: buyerA.cookie } });
    ok("round 46: another customer is refused the saved list and sees none of it; the owner reads its own list with its item",
      mlOtherAdd.status === 403 && mlOtherRead.status === 403 &&
      mlOtherList.status === 200 && mlOtherList.body.count === 0 &&
      mlOwnerList.status === 200 && mlOwnerList.body.count === 1 &&
      mlOwnerList.body.myLists[0].id === mlId &&
      mlOwnerList.body.myLists[0].items.length === 1,
      JSON.stringify([mlOtherAdd.status, mlOtherRead.status,
        mlOtherList.body && mlOtherList.body.count,
        mlOwnerList.body && mlOwnerList.body.count]).slice(0, 200));
    const mlRename = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-rename", id: mlId, name: "Round 46 list renamed" }) });
    const mlRemove = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-remove", id: mlId, listingId: lstId }) });
    const mlDelete = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-delete", id: mlId }) });
    const mlGone = await ask46("/api/listings?kind=mylists&id=" + encodeURIComponent(mlId),
      { headers: { cookie: buyerA.cookie } });
    ok("round 46: the saved list is renamed, its item removed and the list deleted, and a deleted list is not read",
      mlRename.status === 200 && mlRename.body.myList.name === "Round 46 list renamed" &&
      mlRemove.status === 200 && mlRemove.body.myList.items.length === 0 &&
      mlDelete.status === 200 && mlDelete.body.deleted === mlId && mlGone.status === 404,
      JSON.stringify([mlRename.status, mlRemove.status, mlDelete.status,
        mlGone.status]).slice(0, 160));

    /* ---- 8b. deleting and restoring: the listing leaves the catalogue and
       comes back in draft; the saved list is kept for the deleted reading ---- */
    const lstDeleted = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "delete", id: lstId, reason: "out of season" }) });
    const buyerDeleted = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: buyerA.cookie } });
    const ownDeleted = await ask46("/api/listings?id=" + encodeURIComponent(lstId),
      { headers: { cookie: supplierA.cookie } });
    const searchDeleted = await ask46("/api/listings?q=pistachio",
      { headers: { cookie: buyerA.cookie } });
    const editDeleted = await ask46("/api/listings", { method: "POST",
      headers: supplierA.headers,
      body: JSON.stringify({ action: "update", id: lstId, moq: "5 t" }) });
    const restoreOther = await ask46("/api/listings", { method: "POST", headers: supplierB.headers,
      body: JSON.stringify({ action: "restore", id: lstId }) });
    const restored = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "restore", id: lstId }) });
    const restoredAgain = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "restore", id: lstId }) });
    ok("round 46: deleting a listing hides it from the catalogue and other accounts; restoring puts it back in draft",
      lstDeleted.status === 200 && lstDeleted.body.listing.status === "deleted" &&
      lstDeleted.body.listing.deletedAt > 0 && buyerDeleted.status === 403 &&
      ownDeleted.status === 200 && ownDeleted.body.listing.status === "deleted" &&
      searchDeleted.body.count === 0 && editDeleted.status === 409 &&
      restoreOther.status === 403 && restored.status === 200 &&
      restored.body.listing.status === "draft" && restoredAgain.status === 409,
      JSON.stringify([lstDeleted.status, buyerDeleted.status,
        searchDeleted.body && searchDeleted.body.count, editDeleted.status,
        restored.status]).slice(0, 200));
    const republished = await ask46("/api/listings", { method: "POST", headers: supplierA.headers,
      body: JSON.stringify({ action: "publish", id: lstId }) });
    const mlDeletedList = await ask46("/api/listings?kind=mylists&deleted=1",
      { headers: { cookie: buyerA.cookie } });
    const mlActiveList = await ask46("/api/listings?kind=mylists",
      { headers: { cookie: buyerA.cookie } });
    const mlRestoreOther = await ask46("/api/listings", { method: "POST", headers: buyerB.headers,
      body: JSON.stringify({ action: "list-restore", id: mlId }) });
    const mlRestored = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-restore", id: mlId }) });
    const mlRestoredRead = await ask46("/api/listings?kind=mylists&id=" + encodeURIComponent(mlId),
      { headers: { cookie: buyerA.cookie } });
    const mlRestoredAgain = await ask46("/api/listings", { method: "POST", headers: buyerA.headers,
      body: JSON.stringify({ action: "list-restore", id: mlId }) });
    ok("round 46: a deleted saved list is kept for its deleted reading and restored; another customer cannot restore it",
      republished.status === 200 && mlDeletedList.status === 200 &&
      mlDeletedList.body.count === 1 && mlDeletedList.body.deleted === true &&
      mlDeletedList.body.myLists[0].id === mlId &&
      mlDeletedList.body.myLists[0].deleted === true &&
      mlActiveList.body.count === 0 && mlRestoreOther.status === 403 &&
      mlRestored.status === 200 && mlRestored.body.myList.deleted === false &&
      mlRestoredRead.status === 200 && mlRestoredRead.body.myList.id === mlId &&
      mlRestoredRead.body.myList.deleted === false &&
      mlRestoredAgain.status === 409,
      JSON.stringify([republished.status, mlDeletedList.body && mlDeletedList.body.count,
        mlActiveList.body && mlActiveList.body.count, mlRestoreOther.status,
        mlRestored.status]).slice(0, 200));

    /* ---- 8c. the public supplier intake carries a structured MOQ, and the
       approved card of the showcase shows it (no supplier in it) ---- */
    const moqFile = await ask46("/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Round 46 showcase saffron", country: "IR",
        category: "Saffron & spices", moq: "MOQ 2 kg",
        publicAlias: "Round 46 Saffron Alias",
        description: "Packed in tins with a lab report. Round 46 Showcase Co saffron, " +
          "write to round46.showcase@example.com",
        company: "Round 46 Showcase Co",
        contact: "Sara", email: "round46.showcase@example.com" }) });
    const moqQueue = await ask46("/api/intake", { headers: { cookie: owner.cookie } });
    const moqRow = ((moqQueue.body && moqQueue.body.items) || []).filter(function (one) {
      return one && one.code === moqFile.body.code;
    })[0] || {};
    const moqApproved = await ask46("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "intake-move", id: moqRow.id, status: "approved" }) });
    const moqShow = await ask46("/api/public/showcase");
    const moqCard = ((moqShow.body && moqShow.body.items) || []).filter(function (one) {
      return one && one.product === "Round 46 showcase saffron";
    })[0] || {};
    ok("round 46: the public supplier file keeps the MOQ it declared and the approved showcase card carries it",
      moqFile.status === 200 && Boolean(moqRow.id) && moqRow.moq === "MOQ 2 kg" &&
      moqApproved.status === 200 && moqShow.status === 200 &&
      moqCard.moq === "MOQ 2 kg" &&
      moqCard.publicAlias === "Round 46 Saffron Alias" &&
      moqShow.text.indexOf("round46.showcase@example.com") === -1 &&
      moqShow.text.indexOf("Round 46 Showcase Co") === -1,
      JSON.stringify([moqFile.status, moqRow && moqRow.moq, moqApproved.status,
        moqCard && moqCard.moq]).slice(0, 200));
    ok("round 74: the public card takes the brand name and the contact out of the description and shows the alias",
      moqCard.publicAlias === "Round 46 Saffron Alias" &&
      String(moqCard.description || "").indexOf("lab report") >= 0 &&
      String(moqCard.description || "").indexOf("Round 46 Showcase") === -1 &&
      String(moqCard.description || "").indexOf("Showcase Co") === -1 &&
      String(moqCard.description || "").indexOf("@") === -1 &&
      String(moqCard.description || "").indexOf("round46") === -1 &&
      moqShow.text.indexOf("Round 46 Showcase Co") === -1 &&
      moqShow.text.indexOf("round46.showcase@example.com") === -1 &&
      moqShow.text.indexOf("Sara") === -1 &&
      moqShow.text.indexOf('"private"') === -1,
      JSON.stringify([moqCard.publicAlias, moqCard.description]).slice(0, 200));
    /* round 73: the public showcase filters by the same taxonomy keys as the
       parties and the cases, and the alias is shown without the company. */
    const taxShowHit = await ask46("/api/public/showcase?country=ir&category=" +
      encodeURIComponent("Saffron & spices") + "&product=" +
      encodeURIComponent("Round 46 showcase saffron"));
    const taxShowMiss = await ask46("/api/public/showcase?product=" +
      encodeURIComponent("Round 73 no such product"));
    ok("round 73: the public showcase filters by country, category and product with the one taxonomy, and the alias stands without the company",
      taxShowHit.status === 200 && taxShowHit.body.count === 1 &&
      (taxShowHit.body.items || []).length === 1 &&
      taxShowHit.body.items[0].publicAlias === "Round 46 Saffron Alias" &&
      taxShowHit.body.filters.country === "IR" &&
      taxShowHit.body.filters.category === "saffron & spices" &&
      taxShowMiss.status === 200 && taxShowMiss.body.count === 0 &&
      taxShowMiss.body.items.length === 0 &&
      taxShowHit.text.indexOf("Round 46 Showcase Co") === -1,
      JSON.stringify([taxShowHit.status, taxShowHit.body && taxShowHit.body.count,
        taxShowMiss.body && taxShowMiss.body.count]).slice(0, 200));

    /* ---- 9. the audit trail holds the listing's and the list's own lines ---- */
    const audit = await ask46("/api/audit?limit=200", { headers: { cookie: owner.cookie } });
    const trail = (audit.body && audit.body.trail) || [];
    ok("round 46: the audit trail holds the listing's and the saved list's own lines",
      audit.status === 200 && trail.length > 0 &&
      trail.some(function (one) { return one.action === "listing.create" && one.recordId === lstId; }) &&
      trail.some(function (one) { return one.action === "listing.publish" && one.recordId === lstId; }) &&
      trail.some(function (one) { return one.action === "listing.delete" && one.recordId === lstId; }) &&
      trail.some(function (one) { return one.action === "listing.restore" && one.recordId === lstId; }) &&
      trail.some(function (one) { return one.action === "listing.inquire" && one.recordId === lstId; }) &&
      trail.some(function (one) { return one.action === "mylist.create" && one.recordId === mlId; }) &&
      trail.some(function (one) { return one.action === "mylist.add" && one.recordId === mlId; }) &&
      trail.some(function (one) { return one.action === "mylist.delete" && one.recordId === mlId; }) &&
      trail.some(function (one) { return one.action === "mylist.restore" && one.recordId === mlId; }),
      JSON.stringify([audit.status, trail.length]).slice(0, 120));
  } catch (err) {
    ok("the round 46 HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

async function main() {
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      /* This process is a preview with no database of its own: it keeps the
         sample records in memory and never reads the live one. Memory is written
         only in a non-production process, so this is the one mode the routes
         below are tested in; the live process is tested apart (see
         productionNoDbTest, productionOpenTest and productionCutTest). */
      IRX_ENV: "preview",
      OWNER_PASSWORD: PASSWORD,
      OWNER_PASSWORD_HASH: "",
      DATABASE_URL: "",
      DATABASE_URL_DEV: "",
      BACKUP_SIGNING_KEY: "",
      TELEGRAM_BOT_TOKEN: "",
      IRX_API_KEY: ""
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });

  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  let up = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await ask("/api/health");
      if (res.status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }

  if (!up) {
    console.error("[irx] http test could not start the server:\n" + log);
    child.kill("SIGKILL");
    process.exit(1);
  }

  try {
    /* ---- the public site keeps working ---- */
    const home = await ask("/");
    ok("the public catalogue answers", home.status === 200, "status " + home.status);
    ok("the public catalogue is the real page", home.text.indexOf("IRX") >= 0);

    /* ---- the owner's screens are refused without the session ---- */
    const command = await ask("/irx-command.html");
    ok("/irx-command.html is refused without a session", command.status === 401, "status " + command.status);
    ok("/irx-command.html shows a password field instead", command.text.indexOf('type="password"') >= 0);
    ok("/irx-command.html leaks no dashboard", command.text.indexOf("COMMAND CENTER") === -1);

    const board = await ask("/irx-board.html");
    ok("/irx-board.html is refused without a session", board.status === 401, "status " + board.status);

    /* ---- the records and the owner's routes are refused without the session ---- */
    const messages = await ask("/api/messages");
    ok("/api/messages is refused without a session", messages.status === 401, "status " + messages.status);
    ok("/api/messages returns no record", messages.text.indexOf("Nordhandel") === -1 && messages.text.indexOf('"messages"') === -1);

    const state = await ask("/api/state");
    ok("/api/state is refused without a session", state.status === 401, "status " + state.status);

    /* ---- the picture of the install is the owner's own, not a map for a
       visitor: which services are configured, which host a database sits on ---- */
    const system = await ask("/api/system");
    ok("/api/system is refused without a session", system.status === 401, "status " + system.status);
    ok("/api/system names no integration for a visitor",
      system.text.indexOf("integrations") === -1, system.text.slice(0, 80));

    const net = await ask("/api/net");
    ok("/api/net is refused without a session", net.status === 401, "status " + net.status);

    const publicStatus = await ask("/api/backup/status");
    ok("the public backup status carries no host or database",
      publicStatus.text.indexOf("neondb") === -1 && publicStatus.text.indexOf("ep-") === -1,
      publicStatus.text.slice(0, 120));
    ok("the public backup status says whether a restore could run",
      publicStatus.text.indexOf('"separate":') >= 0, publicStatus.text.slice(0, 120));
    /* A visitor's answer is configuration only: no live or dev objects, no ping, no
       DNS lookup, no counts. The owner's answer is the one that has them. */
    const publicBody = JSON.parse(publicStatus.text || "{}");
    ok("the public backup status is the limited answer",
      publicBody.limited === true && publicBody.live === undefined && publicBody.dev === undefined &&
      publicBody.mainCounts === undefined && publicBody.devCounts === undefined,
      publicStatus.text.slice(0, 160));

    const translate = await ask("/api/translate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ text: "سلام" })
    });
    ok("/api/translate is refused without a session", translate.status === 401, "status " + translate.status);

    const assistant = await ask("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ text: "hello" })
    });
    ok("/api/assistant is refused without a session", assistant.status === 401, "status " + assistant.status);

    const action = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] })
    });
    ok("/api/action is refused without a session", action.status === 401, "status " + action.status);

    /* The reports are the project's own documents, kept in docs/ and readable
       only by the owner: they name what is not done yet. */
    const plan = await ask("/api/plan");
    ok("the plan is refused without a session", plan.status === 401, "status " + plan.status);
    const migration = await ask("/api/migration");
    ok("the migration review is refused without a session", migration.status === 401,
      "status " + migration.status);
    const readiness = await ask("/api/readiness");
    ok("the readiness report is refused without a session", readiness.status === 401,
      "status " + readiness.status);
    const p1cReport = await ask("/api/p1c");
    ok("the guard report is refused without a session", p1cReport.status === 401,
      "status " + p1cReport.status);
    const p1FinalReport = await ask("/api/p1-final");
    ok("the P1 final report is refused without a session", p1FinalReport.status === 401,
      "status " + p1FinalReport.status);
    const incidentReport = await ask("/api/incident");
    ok("the incident report is refused without a session", incidentReport.status === 401,
      "status " + incidentReport.status);
    const surfacesReport = await ask("/api/surfaces");
    ok("the surfaces report is refused without a session", surfacesReport.status === 401,
      "status " + surfacesReport.status);
    const allowlistReport = await ask("/api/allowlist");
    ok("the allowlist report is refused without a session", allowlistReport.status === 401,
      "status " + allowlistReport.status);
    const twoRepoReport = await ask("/api/two-repo");
    ok("the two-repo design is refused without a session", twoRepoReport.status === 401,
      "status " + twoRepoReport.status);
    const validationReport = await ask("/api/validation");
    ok("the validation report is refused without a session", validationReport.status === 401,
      "status " + validationReport.status);
    const environmentReport = await ask("/api/environment");
    ok("the environment report is refused without a session", environmentReport.status === 401,
      "status " + environmentReport.status);
    const auditRunReport = await ask("/api/audit-run");
    ok("the run report is refused without a session", auditRunReport.status === 401,
      "status " + auditRunReport.status);
    const envReviewReport = await ask("/api/env-review");
    ok("the isolation review is refused without a session", envReviewReport.status === 401,
      "status " + envReviewReport.status);
    const networkReport = await ask("/api/network");
    ok("the representative network is refused without a session", networkReport.status === 401,
      "status " + networkReport.status);
    const serviceIntelReport = await ask("/api/service-intel");
    ok("the service intelligence report is refused without a session",
      serviceIntelReport.status === 401, "status " + serviceIntelReport.status);
    const trafficReport = await ask("/api/traffic");
    ok("the traffic report is refused without a session", trafficReport.status === 401,
      "status " + trafficReport.status);
    const statusAuditReport = await ask("/api/status-audit");
    ok("the project status report is refused without a session",
      statusAuditReport.status === 401, "status " + statusAuditReport.status);
    const recoveryReport = await ask("/api/recovery");
    ok("the recovery report is refused without a session", recoveryReport.status === 401,
      "status " + recoveryReport.status);
    const ownershipReport = await ask("/api/ownership");
    ok("the ownership report is refused without a session", ownershipReport.status === 401,
      "status " + ownershipReport.status);
    const runResultReport = await ask("/api/run-result");
    ok("the validation result is refused without a session", runResultReport.status === 401,
      "status " + runResultReport.status);
    const techStatusReport = await ask("/api/tech-status");
    ok("the technical status report is refused without a session",
      techStatusReport.status === 401, "status " + techStatusReport.status);

    /* ---- the private folders stay private ---- */
    /* ---- the private folders stay private, in every spelling ----
       A rule on a URL misses a capital letter, an encoded slash and a doubled
       slash, so the server is asked for all three, not only the plain path. */
    const privatePaths = ["/docs/BACKUP.md", "/docs/P1C-REPORT.md", "/docs/P1-FINAL-REPORT.md",
      "/docs/", "/docs",
      "/tools/pages.js", "/tools/", "/server/index.js", "/server/",
      "/.github/workflows/pages.yml", "/.github/", "/README.md", "/REPORT.md",
      "/CREDITS.md", "/netlify.toml", "/Dockerfile", "/package.json",
      "/Docs/BACKUP.md", "/docs%2FBACKUP.md", "//docs//BACKUP.md"];
    for (const path_ of privatePaths) {
      const res = await ask(path_);
      ok(path_ + " is not served", res.status !== 200, "status " + res.status);
      ok(path_ + " returns no document", res.text.indexOf("# IRX") === -1 &&
        res.text.indexOf("publish-site") === -1, res.text.slice(0, 40));
    }
    const serverFile = await ask("/server/index.js");
    ok("/server/ is not served", serverFile.status === 404, "status " + serverFile.status);

    /* ---- the security headers are on the answer ---- */
    ok("nosniff is sent", String(home.headers.get("x-content-type-options") || "") === "nosniff");
    ok("a referrer policy is sent", Boolean(home.headers.get("referrer-policy")));
    const csp = String(home.headers.get("content-security-policy-report-only") || "");
    ok("a report-only CSP is sent", csp.indexOf("default-src") >= 0);
    ok("the CSP names no outside host", csp.indexOf("http") === -1 || csp.indexOf("https:") >= 0, csp.slice(0, 60));
    ok("the CSP is enforced as well as reported",
      home.headers.get("content-security-policy") === csp &&
      csp.indexOf("frame-ancestors 'self'") >= 0, String(home.headers.get("content-security-policy")).slice(0, 80));
    ok("X-Frame-Options is SAMEORIGIN", String(home.headers.get("x-frame-options") || "") === "SAMEORIGIN");
    ok("HSTS is not sent over plain http", !home.headers.get("strict-transport-security"));
    const httpsHome = await ask("/", { headers: { "x-forwarded-proto": "https" } });
    ok("HSTS is sent on an https request",
      /^max-age=\d+/.test(String(httpsHome.headers.get("strict-transport-security") || "")),
      String(httpsHome.headers.get("strict-transport-security") || "none"));

    /* ---- the wrong password is refused, the right one works ---- */
    const wrong = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password" })
    });
    ok("a wrong password is refused", wrong.status === 401, "status " + wrong.status);

    const right = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    ok("the owner's password signs in", right.status === 200, "status " + right.status);
    const cookie = String(right.headers.get("set-cookie") || "").split(";")[0];
    ok("the sign-in sets a session cookie", cookie.indexOf("irx_session=") === 0);
    ok("the cookie is HttpOnly", String(right.headers.get("set-cookie") || "").indexOf("HttpOnly") >= 0);
    ok("the sign-in issues a session-bound CSRF token",
      Boolean(right.headers.get("set-cookie") || "") &&
      String(right.headers.get("set-cookie") || "").indexOf("irx_csrf=") >= 0 &&
      /"csrf":"[0-9a-f]{32}"/.test(right.text), right.text.slice(0, 120));
    const crossSiteWrite = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie,
        "sec-fetch-site": "cross-site", origin: "https://evil.example" },
      body: JSON.stringify({ type: "records", list: "contacts", requestId: "csrf-cross-1",
        rows: [{ id: "C-CSRF-CROSS", name: "Cross", title: "", channel: "" }] })
    });
    ok("a cross-site write with a session cookie is refused",
      crossSiteWrite.status === 401 || crossSiteWrite.status === 403,
      "status " + crossSiteWrite.status);

    /* ---- the seed reset is closed on the live process ----
       That rule is asserted by productionNoDbTest: on a live process no change is
       accepted at all, and the seed reset is refused with 403 and closed. */

    /* ---- a list written from a page that read an older version ----
       The page sends the version it read with its list. The first write is
       accepted and moves the version; the second, sent with the version the
       page still holds, is refused as a conflict instead of writing its list
       over the rows the first write made current. */
    const listState = await ask("/api/state", { headers: { cookie: cookie } });
    let listVersion = 0;
    let buyersNow = [];
    try {
      const parsed = JSON.parse(listState.text);
      listVersion = Number(parsed.version) || 0;
      buyersNow = (parsed.data && parsed.data.buyers) || [];
    } catch (err) {}
    const listWrite = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "buyers", rows: buyersNow, at: listVersion })
    });
    ok("a list written from the page it was read on is accepted", listWrite.status === 200,
      "status " + listWrite.status + ", body " + listWrite.text.slice(0, 100));

    const staleWrite = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "buyers", rows: buyersNow, at: listVersion })
    });
    let staleBody = {};
    try { staleBody = JSON.parse(staleWrite.text); } catch (err) {}
    ok("a list written from an older page is refused as a conflict", staleWrite.status === 409,
      "status " + staleWrite.status + ", body " + staleWrite.text.slice(0, 100));
    ok("the conflict names the data that changed", staleBody.conflict === true,
      staleWrite.text.slice(0, 100));

    /* ---- the owner still gets everything: the guard did not break the app ---- */
    const ownMessages = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("the owner reads the inbox", ownMessages.status === 200, "status " + ownMessages.status);

    const ownState = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the owner reads the records", ownState.status === 200, "status " + ownState.status);

    const ownSystem = await ask("/api/system", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner sees which services are configured", ownSystem.status === 200,
      "status " + ownSystem.status);
    ok("the owner's status names the integrations",
      ownSystem.text.indexOf('"integrations"') >= 0, ownSystem.text.slice(0, 80));

    const ownMigration = await ask("/api/migration",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the migration review", ownMigration.status === 200,
      "status " + ownMigration.status);

    const ownReadiness = await ask("/api/readiness",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the readiness report", ownReadiness.status === 200,
      "status " + ownReadiness.status);
    ok("the readiness report is the document itself",
      ownReadiness.text.indexOf("Final Readiness") >= 0, ownReadiness.text.slice(0, 80));
    ok("the migration review is the document itself",
      ownMigration.text.indexOf("بازبینی طرح مرحلهٔ ۳ و ۴") >= 0,
      ownMigration.text.slice(0, 80));

    /* The guard report is the file itself: its own sentence is what proves the
       route read docs/P1C-REPORT.md and not a second copy kept in the page. */
    const ownP1c = await ask("/api/p1c",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the guard report", ownP1c.status === 200,
      "status " + ownP1c.status);
    ok("the guard report is the document itself",
      ownP1c.text.indexOf("NOT VERIFIED") >= 0, ownP1c.text.slice(0, 80));

    /* The P1 final report is the file itself: the closed stage, the evidence and
       the defects found and fixed, read by the owner from its own route. */
    const ownP1Final = await ask("/api/p1-final",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the P1 final report", ownP1Final.status === 200,
      "status " + ownP1Final.status);
    ok("the P1 final report is the document itself",
      ownP1Final.text.indexOf("P1 FINAL REPORT") >= 0 &&
      ownP1Final.text.indexOf("Runtime + Database Verified") >= 0,
      ownP1Final.text.slice(0, 80));

    const ownIncident = await ask("/api/incident",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the incident report", ownIncident.status === 200,
      "status " + ownIncident.status);
    ok("the incident report is the document itself",
      ownIncident.text.indexOf("network connection was lost") >= 0,
      ownIncident.text.slice(0, 80));

    const ownSurfaces = await ask("/api/surfaces",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the surfaces report", ownSurfaces.status === 200,
      "status " + ownSurfaces.status);
    ok("the surfaces report is the document itself",
      ownSurfaces.text.indexOf("CDN") >= 0, ownSurfaces.text.slice(0, 80));

    const ownAllowlist = await ask("/api/allowlist",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the allowlist report", ownAllowlist.status === 200,
      "status " + ownAllowlist.status);
    ok("the allowlist report is the document itself",
      ownAllowlist.text.indexOf("NOT VERIFIED") >= 0, ownAllowlist.text.slice(0, 80));

    const ownTwoRepo = await ask("/api/two-repo",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the two-repo design", ownTwoRepo.status === 200,
      "status " + ownTwoRepo.status);
    ok("the two-repo design is the document itself",
      ownTwoRepo.text.indexOf("irx-site") >= 0, ownTwoRepo.text.slice(0, 80));

    const ownValidation = await ask("/api/validation",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the validation report", ownValidation.status === 200,
      "status " + ownValidation.status);
    ok("the validation report is the document itself",
      ownValidation.text.indexOf("bazaar-export-8a2u--preview") >= 0,
      ownValidation.text.slice(0, 80));

    /* ---- the owner's session without the page's own header: refused, and the
       reason names what is missing instead of asking him to sign in again ---- */
    const ownNoHeader = await ask("/api/p1c", { headers: { cookie: cookie } });
    ok("the owner without the change header is refused", ownNoHeader.status === 403,
      "status " + ownNoHeader.status);
    ok("the refusal names the missing header",
      ownNoHeader.text.indexOf("x-irx-csrf") >= 0, ownNoHeader.text.slice(0, 80));
    ok("a signed-in owner is not told to sign in again",
      ownNoHeader.text.indexOf("sign in as the owner first") === -1,
      ownNoHeader.text.slice(0, 80));

    const ownEnvironment = await ask("/api/environment",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the environment report", ownEnvironment.status === 200,
      "status " + ownEnvironment.status);
    ok("the environment report is the document itself",
      ownEnvironment.text.indexOf("IRX_ENV") >= 0, ownEnvironment.text.slice(0, 80));

    const ownAuditRun = await ask("/api/audit-run",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the run report", ownAuditRun.status === 200,
      "status " + ownAuditRun.status);
    ok("the run report is the document itself",
      ownAuditRun.text.indexOf("NOT VERIFIED") >= 0, ownAuditRun.text.slice(0, 80));

    const ownEnvReview = await ask("/api/env-review",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the isolation review", ownEnvReview.status === 200,
      "status " + ownEnvReview.status);
    ok("the isolation review is the document itself",
      ownEnvReview.text.indexOf("IRX_ENV") >= 0, ownEnvReview.text.slice(0, 80));

    const ownNetwork = await ask("/api/network",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the representative network", ownNetwork.status === 200,
      "status " + ownNetwork.status);
    ok("the representative network is the document itself",
      ownNetwork.text.indexOf("نمایندگان") >= 0, ownNetwork.text.slice(0, 80));

    const ownServiceIntel = await ask("/api/service-intel",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the service intelligence report", ownServiceIntel.status === 200,
      "status " + ownServiceIntel.status);
    ok("the service intelligence report is the document itself",
      ownServiceIntel.text.indexOf("ServiceRecommendation") >= 0,
      ownServiceIntel.text.slice(0, 80));

    const ownTraffic = await ask("/api/traffic",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the traffic report", ownTraffic.status === 200,
      "status " + ownTraffic.status);
    ok("the traffic report is the document itself",
      ownTraffic.text.indexOf("TrafficWindow") >= 0, ownTraffic.text.slice(0, 80));

    const ownStatusAudit = await ask("/api/status-audit",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the project status report", ownStatusAudit.status === 200,
      "status " + ownStatusAudit.status);
    ok("the project status report is the document itself",
      ownStatusAudit.text.indexOf("EXISTS & VERIFIED") >= 0,
      ownStatusAudit.text.slice(0, 80));

    const ownRecovery = await ask("/api/recovery",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the recovery report", ownRecovery.status === 200,
      "status " + ownRecovery.status);
    ok("the recovery report is the document itself",
      ownRecovery.text.indexOf("CONTROLLED-RECOVERY") >= 0 ||
      ownRecovery.text.indexOf("وضعیت واقعی Git") >= 0, ownRecovery.text.slice(0, 80));

    const ownOwnership = await ask("/api/ownership",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the ownership report", ownOwnership.status === 200,
      "status " + ownOwnership.status);
    ok("the ownership report is the document itself",
      ownOwnership.text.indexOf("NOT VERIFIED") >= 0, ownOwnership.text.slice(0, 80));

    const ownRunResult = await ask("/api/run-result",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the validation result", ownRunResult.status === 200,
      "status " + ownRunResult.status);
    ok("the validation result is the document itself",
      ownRunResult.text.indexOf("node tools/selftest.js") >= 0, ownRunResult.text.slice(0, 80));

    const ownTechStatus = await ask("/api/tech-status",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the technical status report", ownTechStatus.status === 200,
      "status " + ownTechStatus.status);
    ok("the technical status report is the document itself",
      ownTechStatus.text.indexOf("FINAL TECHNICAL STATUS") >= 0, ownTechStatus.text.slice(0, 80));

    /* ---- the owner's report: numbers counted from the records, read-only ---- */
    const beforeReport = await ask("/api/state", { headers: { cookie: cookie } });
    let beforeVersion = 0;
    let buyersInState = 0;
    let rfqsInState = 0;
    try {
      const doc = JSON.parse(beforeReport.text);
      beforeVersion = Number(doc.version) || 0;
      buyersInState = (doc.data.buyers || []).length;
      rfqsInState = (doc.data.rfqs || []).length;
    } catch (err) { beforeVersion = 0; }

    const reportAnon = await ask("/api/report");
    ok("the report is refused without a session", reportAnon.status === 401,
      "status " + reportAnon.status);

    const reportJSON = await ask("/api/report",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the report", reportJSON.status === 200, "status " + reportJSON.status);
    let counted = {};
    try { counted = JSON.parse(reportJSON.text); } catch (err) { counted = {}; }
    ok("the report counts the buyers it was given",
      Boolean(counted.buyers) && counted.buyers.total === buyersInState,
      (counted.buyers && counted.buyers.total) + " of " + buyersInState);
    ok("the report counts the RFQs it was given",
      Boolean(counted.rfqs) && counted.rfqs.total === rfqsInState,
      (counted.rfqs && counted.rfqs.total) + " of " + rfqsInState);
    ok("the report carries no email", reportJSON.text.indexOf("@") === -1,
      reportJSON.text.slice(0, 80));
    ok("the report carries no supplier name",
      reportJSON.text.indexOf("Nordlicht") === -1, reportJSON.text.slice(0, 80));

    const reportCSV = await ask("/api/report?format=csv",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the CSV report answers", reportCSV.status === 200, "status " + reportCSV.status);
    ok("the CSV report is sent as a CSV",
      String(reportCSV.headers.get("content-type") || "").indexOf("text/csv") >= 0,
      reportCSV.headers.get("content-type"));
    ok("the CSV report starts with its header",
      reportCSV.text.replace(/^\uFEFF/, "").split("\n")[0] === "section,key,value",
      reportCSV.text.slice(0, 40));
    ok("the CSV report carries no email", reportCSV.text.indexOf("@") === -1,
      reportCSV.text.slice(0, 80));

    const reportBad = await ask("/api/report?format=xml",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("an unknown report format is refused", reportBad.status === 400,
      "status " + reportBad.status);

    const afterReport = await ask("/api/state", { headers: { cookie: cookie } });
    let afterVersion = 0;
    try { afterVersion = Number(JSON.parse(afterReport.text).version) || 0; } catch (err) {}
    ok("the report writes nothing", afterVersion === beforeVersion,
      beforeVersion + " to " + afterVersion);

    /* ---- scenario F: a caller without the session cannot see a supplier's own
       file, and cannot reach any owner route that carries one ---- */
    const privateRoutes = ["/api/state", "/api/intake", "/api/report", "/api/messages",
      "/api/system", "/api/net"];
    let leakedRoutes = 0;
    for (const route of privateRoutes) {
      const answer = await ask(route);
      if (answer.status !== 401) leakedRoutes += 1;
      if (answer.text.indexOf("Nordlicht") >= 0 || answer.text.indexOf("@example.com") >= 0) {
        leakedRoutes += 1;
      }
    }
    ok("no owner route answers a caller without the session", leakedRoutes === 0,
      String(leakedRoutes));

    /* A wrong session is as good as none: a cookie signed with another key is
       refused by every one of those routes. */
    let forgedLeaks = 0;
    for (const route of privateRoutes) {
      const answer = await ask(route, { headers: { cookie: "irx_session=not.a-real-signature" } });
      if (answer.status !== 401) forgedLeaks += 1;
    }
    ok("a forged session opens no owner route", forgedLeaks === 0, String(forgedLeaks));

    const ownCommand = await ask("/irx-command.html", { headers: { cookie: cookie } });
    ok("the owner opens the dashboard", ownCommand.status === 200, "status " + ownCommand.status);
    /* The dashboard is one large document (about 200,000 characters); the
       sign-in card is about 1,500. Size alone tells them apart, and it does not
       depend on any word the dashboard also happens to contain. */
    ok("the owner gets the real dashboard, not the sign-in card",
      ownCommand.text.length > 20000, "length " + ownCommand.text.length);

    /* ---- nothing is sent without the owner, and nothing is sent by an AI ---- */
    const sendAnon = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ fa: "سلام", en: "Hello", buyer: "Test" })
    });
    ok("a message is refused without a session", sendAnon.status === 401,
      "status " + sendAnon.status);

    const sendNoHeader = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie },
      body: JSON.stringify({ fa: "سلام", en: "Hello", buyer: "Test" })
    });
    ok("a message is refused without the change header", sendNoHeader.status === 401,
      "status " + sendNoHeader.status);

    const sent = await ask("/api/message", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ fa: "سلام، نمونه", en: "Hello, a test", buyer: "Test" })
    });
    ok("the owner prepares a message", sent.status === 200, "status " + sent.status);
    ok("a prepared message is not sent while the channel is off",
      sent.text.indexOf('"sent":false') >= 0, sent.text.slice(0, 80));
    let messageId = "";
    try { messageId = String(JSON.parse(sent.text).id || ""); } catch (err) { messageId = ""; }
    ok("the prepared message has its number", Boolean(messageId), sent.text.slice(0, 80));

    /* ---- a message goes to the trash and comes back ---- */
    const inbox = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("the prepared message is in the inbox", inbox.text.indexOf(messageId) >= 0,
      inbox.text.slice(0, 80));

    const binned = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "message-delete", id: messageId })
    });
    ok("a message is moved to the trash", binned.status === 200, "status " + binned.status);

    const afterDelete = await ask("/api/state", { headers: { cookie: cookie } });
    let trashId = "";
    let stillThere = true;
    try {
      const data = JSON.parse(afterDelete.text).data;
      stillThere = (data.messages || []).some(function (item) { return item.id === messageId; });
      trashId = String(((data.trash || [])[0] || {}).id || "");
    } catch (err) { trashId = ""; }
    ok("the message is out of the inbox", stillThere === false, messageId);
    ok("the trash holds the message", Boolean(trashId));

    const putBack = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "message-back", id: trashId })
    });
    ok("the message is put back", putBack.status === 200, "status " + putBack.status);

    const afterRestore = await ask("/api/state", { headers: { cookie: cookie } });
    let backInInbox = false;
    try {
      const data = JSON.parse(afterRestore.text).data;
      backInInbox = (data.messages || []).some(function (item) { return item.id === messageId; });
    } catch (err) { backInInbox = false; }
    ok("the message is in the inbox again", backInInbox === true, messageId);

    /* ---- the supplier showcase: a file opens, nothing is published ---- */
    const emptyShowcase = await ask("/api/public/showcase");
    ok("the public showcase answers", emptyShowcase.status === 200, "status " + emptyShowcase.status);
    ok("nothing is published before approval", emptyShowcase.text.indexOf('"items":[]') >= 0,
      emptyShowcase.text.slice(0, 80));

    const registered = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", country: "Iran", category: "nuts",
        description: "Shelled pistachios, 500 kg a month. Telegram @nordlicht_nuts",
        company: "Nordlicht Handel GmbH",
        contact: "Frau Müller", email: "buyer@example.com", phone: "+49 40 1234567" })
    });
    ok("a supplier registers a product", registered.status === 200, "status " + registered.status);
    ok("the registration returns a file number", registered.text.indexOf('"code":"IRX-SUP-') >= 0,
      registered.text.slice(0, 80));
    ok("the registration returns no private data", registered.text.indexOf("Nordlicht") === -1 &&
      registered.text.indexOf("buyer@example.com") === -1, registered.text.slice(0, 80));

    const againSupplier = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", country: "Iran",
        email: "buyer@example.com", company: "Nordlicht Handel GmbH" })
    });
    ok("the same product from the same supplier is one file", againSupplier.status === 409,
      "status " + againSupplier.status);

    const weaponSupplier = await ask("/api/public/supplier", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "rifle", country: "Iran", company: "Test",
        email: "x@example.com" })
    });
    ok("a weapons product is refused", weaponSupplier.status === 422,
      "status " + weaponSupplier.status);

    const hidden = await ask("/api/public/showcase");
    ok("a file under review is not published", hidden.text.indexOf("pistachio") === -1,
      hidden.text.slice(0, 80));
    ok("the showcase carries no supplier", hidden.text.indexOf("Nordlicht") === -1 &&
      hidden.text.indexOf("buyer@example.com") === -1, hidden.text.slice(0, 80));

    const queue = await ask("/api/intake");
    ok("the supplier queue is refused without a session", queue.status === 401,
      "status " + queue.status);

    const ownQueue = await ask("/api/intake", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the supplier queue", ownQueue.status === 200, "status " + ownQueue.status);
    ok("the owner sees the private fields", ownQueue.text.indexOf("Nordlicht Handel GmbH") >= 0);
    ok("the owner sees the contact hidden in the public text",
      ownQueue.text.indexOf('"handle":true') >= 0 || ownQueue.text.indexOf('"email":true') >= 0,
      ownQueue.text.slice(0, 200));
    let fileId = "";
    try {
      fileId = String(JSON.parse(ownQueue.text).items[0].id || "");
    } catch (err) { fileId = ""; }
    ok("the queue names the file", Boolean(fileId), ownQueue.text.slice(0, 80));

    const approved = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "intake-move", id: fileId, status: "approved" })
    });
    ok("the owner approves the file", approved.status === 200, "status " + approved.status);

    const published = await ask("/api/public/showcase");
    ok("an approved product is published", published.text.indexOf("pistachio") >= 0,
      published.text.slice(0, 80));
    ok("the published card names no supplier", published.text.indexOf("Nordlicht") === -1 &&
      published.text.indexOf("buyer@example.com") === -1 &&
      published.text.indexOf("+49") === -1, published.text.slice(0, 120));
    ok("the published text carries no handle", published.text.indexOf("@nordlicht_nuts") === -1,
      published.text.slice(0, 160));

    const unknownFile = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "intake-move", id: "SUP-INT-none", status: "approved" })
    });
    ok("an unknown supplier file is refused", unknownFile.status === 400,
      "status " + unknownFile.status);

    /* ---- the activity log is written by the server, not by the page ---- */
    const forgeLog = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "log", rows: [] })
    });
    ok("a page cannot rewrite the activity log", forgeLog.status === 400,
      "status " + forgeLog.status);

    /* ---- the backup routes: nothing is written, and a restore that would reach
       the live database is refused before anything is read ---- */
    const backupFile = await ask("/api/backup");
    ok("the backup is refused without a session", backupFile.status === 401,
      "status " + backupFile.status);

    /* ---- a backup is only handed out to an active owner with MFA set up ----
       This server has no OWNER_MFA_SECRET, so the owner account has no second
       factor and the backup is refused for that reason before the signing key
       is even reached. The owner re-entry and signing-key refusals are checked
       in the security and identity tests below. */
    const ownBackup = await ask("/api/backup", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("a backup without owner MFA configured is refused", ownBackup.status === 403,
      "status " + ownBackup.status);
    ok("the refusal names the missing owner MFA setup",
      ownBackup.text.indexOf('"code":"backup_mfa_setup"') >= 0,
      ownBackup.text.slice(0, 140));

    const backupStatus = await ask("/api/backup/status",
      { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the status says whether a backup can be signed",
      backupStatus.text.indexOf('"signing":{"ok":false') >= 0,
      backupStatus.text.slice(0, 200));
    ok("the status never echoes the key",
      backupStatus.text.indexOf("build-check") === -1, backupStatus.text.slice(0, 200));
    const testRun = await ask("/api/backup/selftest", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" }, body: "{}" });
    ok("the restore test is refused without a session", testRun.status === 401,
      "status " + testRun.status);
    const unsafeRestore = await ask("/api/restore", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ backup: null }) });
    /* No development connection is set here, so the route answers 501 before it
       reads the file or asks who is calling: the live database is never the
       target of a restore. */
    ok("a restore without a separate environment is refused", unsafeRestore.status === 501,
      "status " + unsafeRestore.status);
    ok("the refusal names the missing setting",
      unsafeRestore.text.indexOf("DATABASE_URL_DEV") >= 0, unsafeRestore.text.slice(0, 100));

    /* ---- the same request twice is one change, not two ---- */
    const once = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", requestId: "build-idem-1",
        rows: [{ id: "C-IDEM-1", name: "One change", title: "test", channel: "test" }] }) };
    const firstWrite = await ask("/api/action", once);
    ok("the first request is applied", firstWrite.status === 200, "status " + firstWrite.status);
    let firstVersion = 0;
    try { firstVersion = Number(JSON.parse(firstWrite.text).version) || 0; } catch (err) {}
    const secondWrite = await ask("/api/action", once);
    ok("a repeated request is answered, not refused", secondWrite.status === 200,
      "status " + secondWrite.status);
    ok("a repeated request says it is a repeat",
      secondWrite.text.indexOf('"repeated":true') >= 0, secondWrite.text.slice(0, 120));
    let secondVersion = 0;
    try { secondVersion = Number(JSON.parse(secondWrite.text).version) || 0; } catch (err) {}
    ok("a repeated request writes nothing", secondVersion === firstVersion,
      firstVersion + " to " + secondVersion);
    /* Where the change really went: the build has no database, so the answer
       must say memory and never call a memory copy a database write. */
    ok("a change says where it was saved",
      firstWrite.text.indexOf('"storage":"memory"') >= 0, firstWrite.text.slice(0, 120));

    const oneMessage = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ fa: "یک پیام", en: "One message", buyer: "Test",
        requestId: "build-idem-2" }) };
    const sentOnce = await ask("/api/message", oneMessage);
    let sentId = "";
    try { sentId = String(JSON.parse(sentOnce.text).id || ""); } catch (err) {}
    const sentTwice = await ask("/api/message", oneMessage);
    let twiceId = "";
    try { twiceId = String(JSON.parse(sentTwice.text).id || ""); } catch (err) {}
    ok("a repeated send is the same message", Boolean(sentId) && sentId === twiceId,
      sentId + " then " + twiceId);
    const inboxAfter = await ask("/api/messages", { headers: { cookie: cookie } });
    ok("a repeated send leaves one message", (function () {
      try {
        const list = JSON.parse(inboxAfter.text).messages || [];
        return list.filter(function (item) { return item.id === sentId; }).length === 1;
      } catch (err) { return false; }
    })());

    /* ---- scenario C: a lost deal keeps its reason, its history, and settles
       the tasks that were tied to it ---- */
    const beforeDeals = await ask("/api/state", { headers: { cookie: cookie } });
    let dealId = "";
    let secondDeal = "";
    let taskId = "";
    let dealsInState = 0;
    try {
      const data = JSON.parse(beforeDeals.text).data;
      /* A completed deal is not marked lost afterwards, so the test picks the
         deals that are still running. */
      const running = (data.deals || []).filter(function (item) {
        return item.stage !== "closed" && item.stage !== "lost";
      });
      dealId = String((running[0] || {}).id || "");
      secondDeal = String((running[1] || (data.deals || [])[0] || {}).id || "");
      taskId = String(((data.tasks || [])[0] || {}).id || "");
      dealsInState = (data.deals || []).length;
    } catch (err) { dealId = ""; }
    ok("the records name a deal and a task", Boolean(dealId) && Boolean(secondDeal) &&
      Boolean(taskId), dealsInState);

    const lostNoReason = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, tasks: [taskId] })
    });
    ok("a lost deal without a reason is refused", lostNoReason.status === 400,
      "status " + lostNoReason.status);

    const lostUnknownTask = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: secondDeal, reason: "price",
        tasks: ["TASK-none"] })
    });
    ok("an unknown task refuses the whole change", lostUnknownTask.status === 400,
      "status " + lostUnknownTask.status);

    const lost = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, reason: "buyer chose another supplier",
        tasks: [taskId] })
    });
    ok("the owner marks a deal lost", lost.status === 200, "status " + lost.status);

    const afterLost = await ask("/api/state", { headers: { cookie: cookie } });
    let lostDeal = null;
    let lostTask = null;
    let otherDeal = null;
    try {
      const data = JSON.parse(afterLost.text).data;
      lostDeal = (data.deals || []).filter(function (item) { return item.id === dealId; })[0];
      otherDeal = (data.deals || []).filter(function (item) { return item.id === secondDeal; })[0];
      lostTask = (data.tasks || []).filter(function (item) { return item.id === taskId; })[0];
    } catch (err) { lostDeal = null; }
    ok("the deal is lost, and keeps the stage it was on", Boolean(lostDeal) &&
      lostDeal.status === "lost" && lostDeal.stage !== "lost",
      lostDeal && (String(lostDeal.status) + " / " + String(lostDeal.stage)));
    ok("the deal keeps its reason", Boolean(lostDeal) &&
      String(lostDeal.lostReason).indexOf("another supplier") >= 0,
      lostDeal && lostDeal.lostReason);
    ok("the deal keeps its history", Boolean(lostDeal) && Array.isArray(lostDeal.history) &&
      lostDeal.history.length > 0 && lostDeal.history[0].to === "lost",
      lostDeal && lostDeal.history && lostDeal.history.length);
    ok("the tied task is settled, not left open", Boolean(lostTask) &&
      lostTask.status === "cancelled", lostTask && lostTask.status);
    ok("the other deal is untouched", Boolean(otherDeal) && otherDeal.status !== "lost",
      otherDeal && otherDeal.status);
    ok("no deal is lost by counting", (function () {
      try {
        return JSON.parse(afterLost.text).data.deals.length === dealsInState;
      } catch (err) { return false; }
    })());

    const lostAgain = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "deal-lost", id: dealId, reason: "again", tasks: [] })
    });
    ok("a repeated lost request is refused", lostAgain.status === 400,
      "status " + lostAgain.status);

    const historyOnce = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the repeated request adds no second history line", (function () {
      try {
        const data = JSON.parse(historyOnce.text).data;
        const deal = data.deals.filter(function (item) { return item.id === dealId; })[0];
        return deal.history.filter(function (line) { return line.to === "lost"; }).length === 1;
      } catch (err) { return false; }
    })());

    /* ---- a contact goes to the trash and comes back ---- */
    const book = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "C-TRASH-1", name: "Trash Test", title: "buyer", channel: "test", at: 1 }] })
    });
    ok("a contact is written", book.status === 200, "status " + book.status);

    const contactGone = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-delete", id: "C-TRASH-1" })
    });
    ok("a contact is moved to the trash", contactGone.status === 200,
      "status " + contactGone.status);

    const bookAfter = await ask("/api/state", { headers: { cookie: cookie } });
    let inBook = true;
    let contactTrashId = "";
    try {
      const data = JSON.parse(bookAfter.text).data;
      inBook = (data.contacts || []).some(function (one) { return one.id === "C-TRASH-1"; });
      contactTrashId = String(((data.trash || []).filter(function (one) {
        return one.kind === "contact";
      })[0] || {}).id || "");
    } catch (err) { contactTrashId = ""; }
    ok("the contact is out of the book", inBook === false);
    ok("the trash holds the contact", Boolean(contactTrashId));

    const contactBack = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-back", id: contactTrashId })
    });
    ok("the contact is put back", contactBack.status === 200, "status " + contactBack.status);

    const bookAgain = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the contact is in the book again, with its id", (function () {
      try {
        const data = JSON.parse(bookAgain.text).data;
        return (data.contacts || []).filter(function (one) { return one.id === "C-TRASH-1"; })
          .length === 1;
      } catch (err) { return false; }
    })());

    const noContact = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-delete", id: "C-none" })
    });
    ok("an unknown contact is refused", noContact.status === 400, "status " + noContact.status);

    /* ---- the channel link is taken off the contact, not the contact ---- */
    await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "C-CHANNEL-1", name: "Channel Test", title: "buyer", channel: "telegram", at: 1 }] })
    });
    const channelOff = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-channel", id: "C-CHANNEL-1" })
    });
    ok("the channel is taken off the contact", channelOff.status === 200,
      "status " + channelOff.status);
    const afterChannel = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the contact stays, without its channel", (function () {
      try {
        const one = (JSON.parse(afterChannel.text).data.contacts || [])
          .filter(function (item) { return item.id === "C-CHANNEL-1"; })[0];
        return Boolean(one) && one.channel === "";
      } catch (err) { return false; }
    })());
    const channelAgain = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "contact-channel", id: "C-CHANNEL-1" })
    });
    ok("a contact with no channel is refused, not deleted", channelAgain.status === 400,
      "status " + channelAgain.status);

    /* ---- a contact carries its whole card: company, country, city, the way to
       reach it, role, language, tags, status and note; a second contact with the
       same e-mail or phone is a conflict, and an edit changes only what it names ---- */
    const cardAction = async function (body) {
      const out = await ask("/api/action", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
        body: JSON.stringify(body) });
      try { out.body = JSON.parse(out.text); } catch (err) { out.body = null; }
      return out;
    };
    const cardState = async function () {
      const out = await ask("/api/state", { headers: { cookie: cookie } });
      try { return JSON.parse(out.text).data.contacts || []; } catch (err) { return []; }
    };
    const cardMade = await cardAction({ type: "contact-create", name: "Card Contact",
      title: "Buyer", channel: "telegram", company: "Card Co", country: "Germany",
      city: "Hamburg", email: "  Card.Contact@Example.com ", phone: "+98 912 555 0101",
      role: "Purchasing manager", language: "en", tags: "vip, buyer", status: "active",
      note: "A full contact card" });
    const cardId = String((cardMade.body && cardMade.body.id) || "");
    const cardRow = (await cardState()).filter(function (one) {
      return one.id === cardId;
    })[0] || {};
    ok("a contact is created with its whole card and the e-mail is kept in its normal form",
      cardMade.status === 200 && Boolean(cardId) && cardRow.name === "Card Contact" &&
      cardRow.title === "Buyer" && cardRow.channel === "telegram" &&
      cardRow.company === "Card Co" && cardRow.country === "Germany" &&
      cardRow.city === "Hamburg" && cardRow.email === "card.contact@example.com" &&
      cardRow.phone === "+98 912 555 0101" && cardRow.role === "Purchasing manager" &&
      cardRow.language === "en" && cardRow.status === "active" &&
      Array.isArray(cardRow.tags) && cardRow.tags.join(",") === "vip,buyer" &&
      cardRow.note === "A full contact card", JSON.stringify(cardRow).slice(0, 200));
    const cardDupEmail = await cardAction({ type: "contact-create",
      name: "Card Duplicate Email", email: "CARD.CONTACT@EXAMPLE.COM" });
    const cardDupPhone = await cardAction({ type: "contact-create",
      name: "Card Duplicate Phone", phone: "+989125550101" });
    const cardBadMail = await cardAction({ type: "contact-create",
      name: "Card Bad Email", email: "not-an-email" });
    const cardBadPhone = await cardAction({ type: "contact-create",
      name: "Card Bad Phone", phone: "123" });
    ok("a second contact with the same e-mail or phone is a conflict, and a bad field is refused",
      cardDupEmail.status === 409 && cardDupPhone.status === 409 &&
      cardBadMail.status === 400 && cardBadPhone.status === 400,
      [cardDupEmail.status, cardDupPhone.status, cardBadMail.status,
        cardBadPhone.status].join(","));
    const cardSecond = await cardAction({ type: "contact-create", name: "Card Second",
      email: "card.second@example.com", phone: "+98 912 555 0102" });
    const cardSecondId = String((cardSecond.body && cardSecond.body.id) || "");
    const cardEditDup = await cardAction({ type: "contact-edit", id: cardSecondId,
      email: "CARD.CONTACT@example.com" });
    const cardEditDupPhone = await cardAction({ type: "contact-edit", id: cardSecondId,
      phone: "+989125550101", email: "" });
    ok("an edit to the same e-mail or phone as another contact is a conflict",
      cardEditDup.status === 409 && cardEditDupPhone.status === 409,
      [cardEditDup.status, cardEditDupPhone.status].join(","));
    const cardEdit = await cardAction({ type: "contact-edit", id: cardId,
      company: "Card Co Ltd", email: "card.edited@example.com", tags: "vip, priority",
      note: "Edited card note" });
    const cardUnknown = await cardAction({ type: "contact-edit", id: "C-NONE-CARD",
      note: "x" });
    const cardList = await cardState();
    const cardRowEdit = cardList.filter(function (one) { return one.id === cardId; })[0] || {};
    const cardRowSecond = cardList.filter(function (one) {
      return one.id === cardSecondId;
    })[0] || {};
    ok("an edit changes the fields it names and keeps the rest, and an unknown contact is refused",
      cardEdit.status === 200 && cardUnknown.status === 400 &&
      cardRowEdit.name === "Card Contact" && cardRowEdit.title === "Buyer" &&
      cardRowEdit.company === "Card Co Ltd" && cardRowEdit.email === "card.edited@example.com" &&
      cardRowEdit.phone === "+98 912 555 0101" &&
      cardRowEdit.tags.join(",") === "vip,priority" &&
      cardRowEdit.note === "Edited card note" &&
      cardRowSecond.email === "card.second@example.com",
      JSON.stringify([cardRowEdit, cardRowSecond]).slice(0, 200));

    /* ---- a change with the session but without the page's own header is refused ---- */
    const noHeader = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] })
    });
    ok("a change without the change header is refused", noHeader.status === 401, "status " + noHeader.status);

    /* ---- a session is not a licence to rewrite the records without end ----
       The ceiling is 120 changes per address per minute and the changes above
       count towards it, so the loop counts how many are accepted before the
       first refusal instead of assuming a number. */
    const change = { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts", rows: [] }) };
    let accepted = 0;
    let refused = 0;
    for (let i = 0; i < 200; i += 1) {
      const sent = await ask("/api/action", change);
      if (sent.status === 429) { refused = sent.status; break; }
      if (sent.status === 200) accepted += 1;
    }
    ok("changes are accepted up to a ceiling", accepted >= 85, "accepted " + accepted);
    ok("the ceiling is the one the server names", accepted <= 120, "accepted " + accepted);
    ok("a change past the ceiling is refused", refused === 429, "refused " + refused);

    /* ---- the database screen: a read is refused, a string is never echoed,
       and a refused string changes nothing. A marker stands in for a secret, so
       the test proves the answer carries it nowhere. ---- */
    const setupGet = await ask("/api/setup/database");
    ok("the database screen refuses a read", setupGet.status === 405, "status " + setupGet.status);

    const stateBeforeSetup = await ask("/api/state", { headers: { cookie: cookie } });
    const versionBeforeSetup = JSON.parse(stateBeforeSetup.text).version;

    const marker = "mark-" + Date.now();
    const setupLive = await ask("/api/setup/database", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ url: marker })
    });
    ok("a string that is not a connection string is refused", setupLive.status === 400,
      "status " + setupLive.status);
    ok("the live refusal does not echo the string", setupLive.text.indexOf(marker) === -1,
      setupLive.text.slice(0, 60));

    const setupDev = await ask("/api/setup/database", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ url: marker, dev: true })
    });
    ok("a dev string that is not a connection string is refused", setupDev.status === 400,
      "status " + setupDev.status);
    ok("the dev refusal does not echo the string", setupDev.text.indexOf(marker) === -1,
      setupDev.text.slice(0, 60));

    const afterSetup = await ask("/api/state", { headers: { cookie: cookie } });
    ok("a refused connection string changes nothing",
      afterSetup.status === 200 && JSON.parse(afterSetup.text).version === versionBeforeSetup,
      "status " + afterSetup.status);

    /* ---- the sign-in record belongs to the owner: the owner reads the last
       attempts, and each one says what happened ---- */
    const meOwner = await ask("/api/auth/me", { headers: { cookie: cookie } });
    let meOwnerData = {};
    try { meOwnerData = JSON.parse(meOwner.text); } catch (err) { meOwnerData = {}; }
    ok("the owner reads the sign-in record",
      meOwner.status === 200 && meOwnerData.signedIn === true, "status " + meOwner.status);
    ok("the owner sees the last attempts",
      Array.isArray(meOwnerData.recent) && meOwnerData.recent.length > 0 &&
      typeof (meOwnerData.recent[0] || {}).kind === "string");

    /* ---- signing out ends the session ---- */
    const out = await ask("/api/auth/logout", {
      method: "POST",
      headers: { "x-irx-csrf": "1", cookie: cookie }
    });
    ok("signing out is accepted", out.status === 200, "status " + out.status);

    /* ---- a path that climbs out of the folder reaches nothing private ----
       A dot segment is either normalized away by the URL parser or refused by
       the server, and in no case is the body a file of the project's own. */
    const climbs = ["/..%2fserver%2findex.js", "/..%2f..%2fpackage.json",
      "/%2e%2e/docs/BACKUP.md", "/..%5cserver%5cindex.js", "/../.git/config"];
    for (const climb of climbs) {
      const res = await ask(climb);
      ok(climb + " is not served", res.status !== 200, "status " + res.status);
      ok(climb + " returns no source", res.text.indexOf("createServer") === -1 &&
        res.text.indexOf("require(") === -1, res.text.slice(0, 60));
    }

    /* ---- no answer carries a secret: not a connection string, not a key ---- */
    const quiet = [["/api/health", await ask("/api/health")],
      ["/api/system", await ask("/api/system")],
      ["/api/backup/status", await ask("/api/backup/status")]];
    for (const [name, res] of quiet) {
      const body = res.text || "";
      const clean = body.indexOf("postgresql://") === -1 && body.indexOf("postgres://") === -1 &&
        body.indexOf("npg_") === -1 && body.indexOf(PASSWORD) === -1;
      ok(name + " carries no connection string and no key", clean, body.slice(0, 60));
    }

    /* The health counters are numbers a reader can check: what was kept, what
       reached the database, and whether a connection exists. No host, no string. */
    const counters = await ask("/api/health");
    ok("health counts what was kept and what was written",
      counters.text.indexOf('"saves":') >= 0 && counters.text.indexOf('"writes":') >= 0,
      counters.text.slice(0, 120));
    ok("health says whether a pool exists",
      counters.text.indexOf('"pool":') >= 0, counters.text.slice(0, 120));
    ok("this test's server has no database and writes nothing",
      counters.text.indexOf('"writes":0') >= 0 && counters.text.indexOf('"pool":false') >= 0,
      counters.text.slice(0, 120));

    /* ---- the last restore test, read by a visitor: it says whether a test ran,
       never a key, a connection string or a record ---- */
    const lastRun = await ask("/api/backup/selftest/last");
    ok("the last restore test is readable without a session", lastRun.status === 200,
      "status " + lastRun.status);
    ok("the last restore test holds no key and no string",
      lastRun.text.indexOf("postgresql://") === -1 &&
      lastRun.text.indexOf("BACKUP_SIGNING_KEY") === -1, lastRun.text.slice(0, 60));
    ok("the last restore test names its stage",
      lastRun.text.indexOf('"stage"') >= 0, lastRun.text.slice(0, 60));
    const lastPost = await ask("/api/backup/selftest/last", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    ok("the last restore test is not writable", lastPost.status === 405, "status " + lastPost.status);

    /* ---- the database screen and the sign-in record, as a visitor ---- */
    const anonMarker = "mark-anon-" + Date.now();
    const setupAnon = await ask("/api/setup/database", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: anonMarker })
    });
    ok("the database screen is refused without a session", setupAnon.status === 401,
      "status " + setupAnon.status);
    ok("the refusal echoes no part of the string",
      setupAnon.text.indexOf(anonMarker) === -1 && setupAnon.text.indexOf("-anon-") === -1,
      setupAnon.text.slice(0, 60));

    const meAnon = await ask("/api/auth/me");
    let meAnonData = {};
    try { meAnonData = JSON.parse(meAnon.text); } catch (err) { meAnonData = {}; }
    ok("a visitor is told it is not signed in",
      meAnon.status === 200 && meAnonData.signedIn === false, "status " + meAnon.status);
    ok("a visitor is told no name", !meAnonData.user, String(meAnonData.user || ""));
    ok("a visitor is not shown the sign-in record",
      Array.isArray(meAnonData.recent) && meAnonData.recent.length === 0,
      String(meAnonData.recent && meAnonData.recent.length));
    ok("a visitor is told how many attempts there were",
      Number(meAnonData.recentCount) > 0, String(meAnonData.recentCount));

    /* ---- the sign-in record is a read: another method is refused and the one
       that works is named, while a GET answers as it did ---- */
    const meGate = await ask("/api/auth/me", { headers: { Accept: "application/json" } });
    ok("the dashboard's own request reads the sign-in record", meGate.status === 200,
      "status " + meGate.status);
    const mePost = await ask("/api/auth/me", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}"
    });
    ok("the sign-in record is not writable", mePost.status === 405, "status " + mePost.status);
    ok("the refusal names the only method",
      String(mePost.headers.get("allow") || "") === "GET",
      String(mePost.headers.get("allow") || ""));
    const meDelete = await ask("/api/auth/me", { method: "DELETE" });
    ok("a delete of the sign-in record is refused", meDelete.status === 405,
      "status " + meDelete.status);

    /* ---- the hard rule: a weapons request is refused, a real one is taken ---- */
    const weapons = await ask("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "rifle", message: "500 rifles, delivered",
        company: "Test Buyer", email: "buyer@example.com", country: "Germany" })
    });
    ok("a weapons request is refused", weapons.status === 422, "status " + weapons.status);

    const normal = await ask("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "Please quote 500 kg.",
        company: "Test Buyer", email: "buyer@example.com", country: "Germany",
        quantity: "500 kg" })
    });
    ok("a normal request is accepted", normal.status === 200, "status " + normal.status);
    ok("the accepted request returns its number", normal.text.indexOf('"id":"RFQ-') >= 0,
      normal.text.slice(0, 80));

    /* ---- a wrong password cannot be retried without end ---- */
    let lastTry = 0;
    for (let i = 0; i < 5; i += 1) {
      const tryAgain = await ask("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ password: "not-the-password-" + i })
      });
      lastTry = tryAgain.status;
    }
    ok("each of five wrong passwords is refused", lastTry === 401, "status " + lastTry);

    const sixth = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password-again" })
    });
    ok("the sixth attempt is blocked", sixth.status === 429, "status " + sixth.status);
  } finally {
    child.kill("SIGKILL");
  }

  await blockedResetTest();
  await productionOpenTest();
  await productionCutTest();
  await productionNoDbTest();
  await traceableErrorTest();
  await collectionLedgerTest();
  await ownerListsTest();
  await tradeCoreTest();
  await requestIntakeTest();
  await stageAControlTest();
  await stageBTest();
  await securityTest();
  await identityTest();
  await mfaKeyFailureTest();
  await costTest();
  await scopeTest();
  await repsTest();
  await servicesTest();
  await round40Test();
  await round41Test();
  await round42Test();
  await round43Test();
  await round46Test();
  await leakTest();
  await riskFixTest();
  await costIdentityTest();

  if (failures.length) {
    console.error("[irx] http test FAILED: " + failures.join(" | "));
    process.exit(1);
  }

  console.log("[irx] http test: " + passed + " checks passed");
}

/* The trade core over HTTP, on a real server with no database (memory mode):
   the public request becomes a case, an offer is recorded once, the reverse
   auction runs its whole chain - invitation, acceptance, round, sealed bid,
   award - and the audit trail answers only the owner. It proves the routes and
   the rules join up. The tables are the migration's and a database is not
   opened here, so this is not a database test and is not claimed as one. */
async function tradeCoreTest() {
  const port = 8102;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    /* A preview with no database of its own keeps everything in this process
       and never reads the live one: that is the mode this test runs in. */
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askTrade(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askTrade("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the trade-core server starts in memory mode", false, log); return; }

    const health = await askTrade("/api/health");
    ok("a process with no database says so, and says the trade core is in memory",
      health.body && health.body.storage === "memory" && health.body.trade === false,
      health.text.slice(0, 120));

    const login = await askTrade("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    const write = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
    ok("the owner signs in for the trade chain", login.status === 200 &&
      cookie.indexOf("irx_session=") === 0, "status " + login.status);

    const rfq = await askTrade("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "500 kg to Hamburg",
        company: "Test Buyer", email: "buyer@example.com", country: "Germany",
        quantity: "500 kg", unit: "kg", incoterm: "CIF" })
    });
    ok("a public request is taken", rfq.status === 200 && rfq.body && rfq.body.ok === true,
      "status " + rfq.status);
    const rfqId = rfq.body && rfq.body.id;

    /* The trade chain needs one RFQ and its own case. Public repeat, quantity, race and
       rejection behavior is covered independently by requestIntakeTest(). */
    const state1 = await askTrade("/api/state", { headers: { cookie: cookie } });
    const supplied = (state1.body && state1.body.data && state1.body.data.suppliers) || [];
    ok("the case is opened with the request itself",
      ((state1.body && state1.body.data && state1.body.data.requests) || []).length === 1,
      String(((state1.body && state1.body.data && state1.body.data.requests) || []).length));
    ok("there are suppliers to answer", supplied.length >= 2, String(supplied.length));

    /* ---- round 51: the buyer of a reverse auction is the buyer of its own
       deal, read from the request and the case it opened, never the first
       buyer row of the book. These are the routes on a real server in memory
       mode; the database and restart proof is the PostgreSQL flow test. ---- */
    const tradeBuyers = (state1.body && state1.body.data && state1.body.data.buyers) || [];
    const tradeCases = (state1.body && state1.body.data && state1.body.data.requests) || [];
    const testBuyer = tradeBuyers.filter(function (row) {
      return row && row.company === "Test Buyer";
    })[0] || {};
    ok("the public request's case names the buyer made with it",
      Boolean(testBuyer.id) && tradeCases.length === 1 &&
      tradeCases[0].id === "REQ-" + rfqId && tradeCases[0].buyerId === testBuyer.id,
      JSON.stringify([testBuyer.id, tradeCases.length,
        tradeCases[0] && tradeCases[0].buyerId]).slice(0, 160));

    /* A second public request puts its own buyer in front of the book: the
       first request's buyer is no longer the first row, so a round that took
       the first buyer row would link the wrong company. */
    const rfqSecond = await askTrade("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "saffron", message: "a second request from another buyer",
        company: "Second Buyer", email: "second.buyer@example.com", country: "Netherlands",
        quantity: "12 kg", unit: "kg", incoterm: "CIF" })
    });
    const rfqSecondId = (rfqSecond.body && rfqSecond.body.id) || "";
    const stateTwo = await askTrade("/api/state", { headers: { cookie: cookie } });
    const buyersTwo = (stateTwo.body && stateTwo.body.data && stateTwo.body.data.buyers) || [];
    const secondBuyer = buyersTwo.filter(function (row) {
      return row && row.company === "Second Buyer";
    })[0] || {};
    ok("a second public request puts its own buyer row first in the book, not the first request's",
      rfqSecond.status === 200 && Boolean(rfqSecondId) &&
      Boolean(secondBuyer.id) && secondBuyer.id !== testBuyer.id &&
      buyersTwo[0] && buyersTwo[0].id === secondBuyer.id,
      JSON.stringify([rfqSecond.status, secondBuyer.id,
        buyersTwo[0] && buyersTwo[0].id]).slice(0, 160));

    const one = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "offer-create", rfqId: rfqId,
        supplierId: supplied[0].id, price: "1200", currency: "USD", unit: "kg",
        incoterm: "CIF", qty: "500",
        cost: { freight: 40, insurance: 10, packingCost: 5, handling: 5, documentsCost: 5 } }) });
    ok("an offer is recorded on the case", one.status === 200 && one.body && one.body.ok === true,
      "status " + one.status + " " + one.text.slice(0, 100));

    const twin = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "offer-create", rfqId: rfqId,
        supplierId: supplied[0].id, price: "1100", currency: "USD", unit: "kg",
        incoterm: "CIF", qty: "500" }) });
    ok("a second price from one supplier on one case is refused", twin.status === 400,
      "status " + twin.status + " " + twin.text.slice(0, 140));
    const second = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "offer-create", rfqId: rfqId,
        supplierId: supplied[1].id, price: "1180", currency: "USD", unit: "kg",
        incoterm: "CIF", qty: "500",
        cost: { freight: 40, insurance: 10, packingCost: 5, handling: 5, documentsCost: 5 } }) });
    ok("a second supplier joins the same case", second.status === 200, "status " + second.status);

    const made = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-create", rfqId: rfqId, currency: "USD",
        qty: "500", minutes: "60" }) });
    ok("the reverse auction is created on the request",
      made.status === 200 && made.body && made.body.answer &&
      made.body.answer.status === "draft",
      "status " + made.status + " " + made.text.slice(0, 120));
    const auctionId = made.body && made.body.id;
    const auctionState = await askTrade("/api/state", { headers: { cookie: cookie } });
    const auctionMadeRow = ((auctionState.body && auctionState.body.data &&
      auctionState.body.data.auctions) || []).filter(function (row) {
      return row && row.id === auctionId;
    })[0] || {};
    ok("the auction is linked to its own request's buyer, not the newer buyer row in front of the book",
      made.status === 200 && auctionMadeRow.buyerId === testBuyer.id &&
      auctionMadeRow.buyerId !== secondBuyer.id &&
      auctionMadeRow.buyerId !== "owner",
      JSON.stringify([made.status, auctionMadeRow.buyerId, testBuyer.id,
        secondBuyer.id]).slice(0, 200));

    /* A buyer named that is not the buyer of the request is refused with no
       case and no auction written; the request's own buyer is taken without a
       name, and a request with no buyer in its chain is refused as a
       validation error instead of being given someone else's buyer. */
    const rfqThird = await askTrade("/api/public/rfq", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "dates", message: "a third request from another buyer",
        company: "Third Buyer", email: "third.buyer@example.com", country: "Türkiye",
        quantity: "40 kg", unit: "kg", incoterm: "CIF" })
    });
    const rfqThirdId = (rfqThird.body && rfqThird.body.id) || "";
    const thirdState = await askTrade("/api/state", { headers: { cookie: cookie } });
    const thirdBuyer = ((thirdState.body && thirdState.body.data &&
      thirdState.body.data.buyers) || []).filter(function (row) {
      return row && row.company === "Third Buyer";
    })[0] || {};
    const wrongBuyer = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-create", rfqId: rfqThirdId,
        buyerId: testBuyer.id, currency: "USD", qty: "40", minutes: "60" }) });
    const afterWrong = await askTrade("/api/state", { headers: { cookie: cookie } });
    const wrongData = (afterWrong.body && afterWrong.body.data) || {};
    const wrongAuctions = (wrongData.auctions || []).filter(function (row) {
      return row && row.rfqId === rfqThirdId;
    });
    /* The case of the third request is the one the public request opened; the
       refused round adds no second case and leaves that case as it was. */
    const wrongCase = (wrongData.requests || []).filter(function (row) {
      return row && row.id === "REQ-" + rfqThirdId;
    });
    ok("an auction naming a buyer that is not the buyer of its request is refused and leaves the case and the book as they were",
      rfqThird.status === 200 && Boolean(rfqThirdId) && Boolean(thirdBuyer.id) &&
      thirdBuyer.id !== testBuyer.id &&
      wrongBuyer.status === 400 &&
      String((wrongBuyer.body && wrongBuyer.body.error) || "").indexOf("buyer of this request") >= 0 &&
      wrongAuctions.length === 0 && wrongCase.length === 1 &&
      wrongCase[0].buyerId === thirdBuyer.id && wrongCase[0].status === "received" &&
      (wrongData.requests || []).length ===
        ((thirdState.body && thirdState.body.data && thirdState.body.data.requests) || []).length,
      JSON.stringify([rfqThird.status, wrongBuyer.status,
        wrongBuyer.body && wrongBuyer.body.error, wrongAuctions.length,
        wrongCase.length, wrongCase[0] && wrongCase[0].buyerId]).slice(0, 240));

    const rightBuyer = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-create", rfqId: rfqThirdId, currency: "USD",
        qty: "40", minutes: "60" }) });
    const afterRight = await askTrade("/api/state", { headers: { cookie: cookie } });
    const rightRow = ((afterRight.body && afterRight.body.data &&
      afterRight.body.data.auctions) || []).filter(function (row) {
      return row && row.rfqId === rfqThirdId;
    })[0] || {};
    ok("the auction without a named buyer takes the buyer of its own request",
      rightBuyer.status === 200 && rightRow.buyerId === thirdBuyer.id &&
      rightRow.buyerId !== "owner",
      JSON.stringify([rightBuyer.status, rightRow.buyerId, thirdBuyer.id]).slice(0, 200));

    const seedAuction = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-create", rfqId: "RFQ-000001", currency: "USD",
        qty: "5", minutes: "60" }) });
    const afterSeed = await askTrade("/api/state", { headers: { cookie: cookie } });
    const seedAuctions = ((afterSeed.body && afterSeed.body.data &&
      afterSeed.body.data.auctions) || []).filter(function (row) {
      return row && row.rfqId === "RFQ-000001";
    });
    ok("a request with no buyer in its chain is refused as a validation error and writes no auction",
      seedAuction.status === 400 &&
      String((seedAuction.body && seedAuction.body.error) || "").indexOf("no buyer") >= 0 &&
      seedAuctions.length === 0,
      JSON.stringify([seedAuction.status, seedAuction.body && seedAuction.body.error,
        seedAuctions.length]).slice(0, 220));

    const early = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: supplied[0].id, price: "1150" }) });
    ok("no bid is taken before a supplier accepted the rules", early.status === 400,
      "status " + early.status);

    const invited = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-invite", auctionId: auctionId,
        supplierId: supplied[0].id }) });
    ok("the owner invites a supplier", invited.status === 200, "status " + invited.status);
    const accepted = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-accept", auctionId: auctionId,
        supplierId: supplied[0].id }) });
    ok("the supplier's acceptance is recorded", accepted.status === 200, "status " + accepted.status);
    const opened = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-open", auctionId: auctionId }) });
    ok("the owner opens the round", opened.status === 200 &&
      opened.body && opened.body.answer && opened.body.answer.status === "running",
      "status " + opened.status);

    const bid = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: supplied[0].id, price: "1150", currency: "USD", requestKey: "B-1" }) });
    ok("a sealed bid is taken", bid.status === 200 && bid.body && bid.body.answer &&
      bid.body.answer.version === 1,
      "status " + bid.status + " " + bid.text.slice(0, 120));
    const again = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: supplied[0].id, price: "1140", currency: "USD", requestKey: "B-1" }) });
    ok("the same bid twice is one bid", again.status === 200 &&
      again.body && again.body.answer && again.body.answer.repeated === true,
      "status " + again.status);
    const next = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-bid", auctionId: auctionId,
        supplierId: supplied[0].id, price: "1130", currency: "USD", requestKey: "B-2" }) });
    ok("a new price is a new version", next.status === 200 && next.body && next.body.answer &&
      next.body.answer.version === 2, "status " + next.status);

    const noReason = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-award", auctionId: auctionId,
        bidId: bid.body && bid.body.id }) });
    ok("an award without a reason is refused", noReason.status === 400, "status " + noReason.status);

    const awarded = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-award", auctionId: auctionId,
        bidId: bid.body && bid.body.id, reason: "best total cost and transit" }) });
    ok("the owner awards with a reason", awarded.status === 200, "status " + awarded.status);
    const twice = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "auction-award", auctionId: auctionId,
        bidId: next.body && next.body.id, reason: "a second choice" }) });
    ok("the chosen bid is never overwritten", twice.status === 400, "status " + twice.status);

    /* ---- the offers on the case compared, and the deal made from one ---- */
    const compareAnon = await askTrade("/api/quote-compare?request=REQ-" + rfqId);
    ok("the comparison is not readable without the session", compareAnon.status === 401,
      "status " + compareAnon.status);
    const comparedOffers = await askTrade("/api/quote-compare?request=REQ-" + rfqId,
      { headers: { cookie: cookie } });
    const comparison = (comparedOffers.body && comparedOffers.body) || {};
    ok("the offers are compared on the case's own basis",
      comparedOffers.status === 200 && comparison.compared === true &&
      comparison.basis && comparison.basis.unit === "kg" &&
      comparison.basis.incoterm === "CIF",
      "status " + comparedOffers.status + " " + comparedOffers.text.slice(0, 180));
    const firstRank = (comparison.offers || []).filter(function (row) {
      return row.rank === 1;
    })[0] || {};
    const dearer = (comparison.offers || []).filter(function (row) {
      return row.id === (one.body && one.body.id);
    })[0] || {};
    ok("the cheaper offer ranks first and the difference is named",
      comparison.cheapest === 1245 && firstRank.id === (second.body && second.body.id) &&
      dearer.overCheapest === 20,
      String(comparison.cheapest) + " / " + String(firstRank.id) + " / " +
        String(dearer.overCheapest));
    ok("the comparison chooses nobody", comparison.choice === null,
      String(comparison.choice));

    /* The deal is made on the offer the owner names, once per case, and it walks
       the twenty stages of shared/p1.js - not a second list in the page. */
    const dealNoOffer = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-create", caseId: "REQ-" + rfqId }) });
    ok("a deal is not made without the offer the owner chose", dealNoOffer.status === 400,
      "status " + dealNoOffer.status);
    const dealMade = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-create", caseId: "REQ-" + rfqId,
        offerId: one.body && one.body.id, requestId: "deal-made-1" }) });
    ok("a deal is made from the case on one offer",
      dealMade.status === 200 && dealMade.body && dealMade.body.answer &&
      dealMade.body.answer.stage === "offer_evaluation",
      "status " + dealMade.status + " " + dealMade.text.slice(0, 160));
    const dealId = dealMade.body && dealMade.body.id;
    const dealTwice = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-create", caseId: "REQ-" + rfqId,
        offerId: second.body && second.body.id, requestId: "deal-made-2" }) });
    ok("a case has one deal, not two", dealTwice.status === 400, "status " + dealTwice.status);
    const dealMoved = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-advance", id: dealId }) });
    ok("the deal moves one stage forward", dealMoved.status === 200 &&
      dealMoved.body && dealMoved.body.answer &&
      dealMoved.body.answer.stage === "offer_submitted",
      "status " + dealMoved.status + " " + dealMoved.text.slice(0, 160));
    const lostWithout = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-lost", id: dealId }) });
    ok("a lost deal without a reason is refused", lostWithout.status === 400,
      "status " + lostWithout.status);
    const dealLost = await askTrade("/api/action", { method: "POST", headers: write,
      body: JSON.stringify({ type: "deal-lost", id: dealId,
        reason: "the buyer went elsewhere" }) });
    ok("the deal is lost with its reason", dealLost.status === 200,
      "status " + dealLost.status + " " + dealLost.text.slice(0, 120));

    const audit = await askTrade("/api/audit", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    const trail = (audit.body && audit.body.trail) || [];
    ok("the audit trail records the whole chain", audit.status === 200 && trail.length >= 6 &&
      trail.some(function (row) { return row.action === "auction.award"; }),
      "status " + audit.status + ", " + trail.length + " rows, " + audit.text.slice(0, 140));
    ok("the deal's own moves are on the audit trail",
      ["deal.create", "deal.advance", "deal.lost"].every(function (name) {
        return trail.some(function (row) { return row.action === name; });
      }), trail.map(function (row) { return row.action; }).join(","));
    const anonymous = await askTrade("/api/audit");
    ok("the audit trail is not readable without the session", anonymous.status === 401,
      "status " + anonymous.status);

    const final = await askTrade("/api/state", { headers: { cookie: cookie } });
    const data = (final.body && final.body.data) || {};
    const row = (data.auctions || []).filter(function (one) {
      return one && one.id === auctionId;
    })[0] || {};
    ok("the awarded auction is kept with its bid and its reason",
      row.chosenBidId === (bid.body && bid.body.id) && row.status === "awarded" &&
      row.chosenReason === "best total cost and transit",
      String(row.status) + " " + String(row.chosenBidId));
    const thirdRow = (data.auctions || []).filter(function (one) {
      return one && one.rfqId === rfqThirdId;
    })[0] || {};
    ok("both auctions are kept with the buyer of their own request and no made-up id",
      (data.auctions || []).length === 2 &&
      row.buyerId === testBuyer.id && thirdRow.buyerId === thirdBuyer.id &&
      thirdRow.buyerId !== "owner",
      JSON.stringify([(data.auctions || []).length, row.buyerId, thirdRow.buyerId,
        testBuyer.id, thirdBuyer.id]).slice(0, 220));
    ok("the bid history keeps both versions",
      (data.bids || []).filter(function (one) { return one.supplierId === supplied[0].id; })
        .length === 2, String((data.bids || []).length));
    const lostRow = (data.deals || []).filter(function (one) { return one.id === dealId; })[0] || {};
    ok("the deal is kept with its case, its offer and its reason",
      lostRow.requestId === "REQ-" + rfqId && lostRow.offerId === (one.body && one.body.id) &&
      lostRow.status === "lost" && lostRow.stage === "offer_submitted",
      String(lostRow.status) + " / " + String(lostRow.stage) + " / " +
        String(lostRow.requestId));
  } catch (err) {
    ok("the trade-core HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Public RFQ intake runs on its own memory-only server so its records and request
   limiter cannot interfere with the trade-chain, security or identity scenarios. */
async function requestIntakeTest() {
  const port = 8109;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askRFQ(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  function stateData(response) {
    return response && response.body && response.body.data ? response.body.data : {};
  }

  function recordsFor(data, id, company) {
    return {
      rfqs: (data.rfqs || []).filter(function (row) { return row.id === id; }),
      cases: (data.requests || []).filter(function (row) { return row.id === "REQ-" + id; }),
      buyers: (data.buyers || []).filter(function (row) { return row.company === company; }),
      tasks: (data.tasks || []).filter(function (row) { return String(row.title || "").indexOf(id) >= 0; }),
      alerts: (data.alerts || []).filter(function (row) { return row.ref === id; })
    };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askRFQ("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the isolated RFQ server starts in memory mode", false, log); return; }

    const health = await askRFQ("/api/health");
    ok("the isolated RFQ server has no database", health.body && health.body.storage === "memory" &&
      health.body.pool === false, health.text.slice(0, 120));
    const login = await askRFQ("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the RFQ test owner signs in", login.status === 200 && cookie.indexOf("irx_session=") === 0,
      "status " + login.status);

    const initial = await askRFQ("/api/state", { headers: { cookie: cookie } });
    const initialData = stateData(initial);
    const rfqCount = (initialData.rfqs || []).length;
    const caseCount = (initialData.requests || []).length;
    const marker = "HTTP RFQ Buyer " + Date.now();
    const payload = { product: "pistachio", message: "500 kg to Hamburg",
      company: marker, email: "buyer@example.com", country: "Germany",
      quantity: "500 kg", unit: "kg", incoterm: "CIF", deliveryWindow: "June",
      readyDays: "12", transitDays: "8" };
    const first = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const rfqId = first.body && first.body.id;
    ok("a valid public request is accepted with a new id", first.status === 200 &&
      first.body && first.body.ok === true && Boolean(rfqId),
      "status " + first.status + " " + first.text.slice(0, 120));
    ok("a new intake returns its linked case id", first.body &&
      first.body.caseId === "REQ-" + rfqId,
      String(first.body && first.body.caseId));
    ok("a new intake keeps the existing response shape", first.body &&
      !Object.prototype.hasOwnProperty.call(first.body, "repeated"), first.text.slice(0, 100));

    const firstState = await askRFQ("/api/state", { headers: { cookie: cookie } });
    const firstData = stateData(firstState);
    const original = recordsFor(firstData, rfqId, marker);
    const originalCase = original.cases[0] || {};
    ok("one RFQ opens exactly its own case, buyer, task and alert",
      original.rfqs.length === 1 && original.cases.length === 1 &&
      original.buyers.length === 1 && original.tasks.length === 1 && original.alerts.length === 1,
      JSON.stringify({ rfq: original.rfqs.length, cases: original.cases.length,
        buyers: original.buyers.length, tasks: original.tasks.length, alerts: original.alerts.length }));
    ok("the case identity and opening history belong to this RFQ",
      originalCase.id === first.body.caseId && originalCase.history &&
      originalCase.history.length === 1 && originalCase.history[0].to === "received",
      String(originalCase.id) + " / " + String(originalCase.history && originalCase.history.length));
    ok("the case preserves the request's commercial basis, timing and buyer note",
      originalCase.destCountry === "Germany" && originalCase.unit === "kg" &&
      originalCase.incoterm === "CIF" && originalCase.buyerMessage === payload.message &&
      originalCase.deliveryWindow === "June" && originalCase.readyDays === "12" &&
      originalCase.transitDays === "8",
      JSON.stringify({ destination: originalCase.destCountry, unit: originalCase.unit,
        incoterm: originalCase.incoterm, deliveryWindow: originalCase.deliveryWindow,
        readyDays: originalCase.readyDays, transitDays: originalCase.transitDays,
        note: originalCase.buyerMessage }));
    const originalRecords = JSON.stringify(original);

    const repeat = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    ok("an exact repeat is identified and returns the existing RFQ and case",
      repeat.status === 200 && repeat.body && repeat.body.repeated === true &&
      repeat.body.id === rfqId && repeat.body.caseId === first.body.caseId &&
      repeat.body.duplicateReason === "normalized_same_buyer_and_request_terms_within_7_days",
      "status " + repeat.status + " " + repeat.text.slice(0, 160));
    const afterRepeat = await askRFQ("/api/state", { headers: { cookie: cookie } });
    ok("a repeat adds no RFQ, case, buyer, task, alert or case-history line",
      JSON.stringify(recordsFor(stateData(afterRepeat), rfqId, marker)) === originalRecords,
      "the related records changed after a repeat");
    const repeatAudit = await askRFQ("/api/audit", { headers: {
      cookie: cookie, "x-irx-csrf": "1"
    } });
    const duplicateEvent = (repeatAudit.body && repeatAudit.body.trail || []).filter(function (row) {
      return row.action === "rfq.duplicate" && row.recordId === rfqId;
    })[0];
    ok("the duplicate reason is retained in the audit trail",
      repeatAudit.status === 200 && Boolean(duplicateEvent) &&
      duplicateEvent.requestId === first.body.caseId &&
      String(duplicateEvent.note || "").indexOf(repeat.body.duplicateReason) >= 0,
      repeatAudit.text.slice(0, 180));

    const beforeInvalid = afterRepeat;
    const invalid = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, payload, { email: "not-an-email" })) });
    const afterInvalid = await askRFQ("/api/state", { headers: { cookie: cookie } });
    ok("invalid intake is refused", invalid.status === 400 && invalid.body && invalid.body.ok === false,
      "status " + invalid.status);
    ok("validation failure leaves all records and the version unchanged",
      JSON.stringify(stateData(beforeInvalid)) === JSON.stringify(stateData(afterInvalid)) &&
      beforeInvalid.body.version === afterInvalid.body.version,
      String(beforeInvalid.body && beforeInvalid.body.version) + " to " +
        String(afterInvalid.body && afterInvalid.body.version));

    const otherQty = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, payload, { quantity: "900 kg", message: "900 kg to Hamburg" })) });
    ok("the same buyer and product with a different quantity is a new RFQ and case",
      otherQty.status === 200 && otherQty.body && otherQty.body.ok === true &&
      !Object.prototype.hasOwnProperty.call(otherQty.body, "repeated") &&
      otherQty.body.id !== rfqId, "status " + otherQty.status + " " + otherQty.text.slice(0, 120));
    const afterOtherQty = await askRFQ("/api/state", { headers: { cookie: cookie } });
    const afterOtherData = stateData(afterOtherQty);
    ok("the distinct quantity adds one RFQ and one RFQ-bound case",
      (afterOtherData.rfqs || []).length === rfqCount + 2 &&
      (afterOtherData.requests || []).length === caseCount + 2 &&
      recordsFor(afterOtherData, otherQty.body && otherQty.body.id, marker).cases.length === 1,
      String((afterOtherData.rfqs || []).length) + " RFQs / " +
        String((afterOtherData.requests || []).length) + " cases");

    const otherDestination = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, payload, { country: "Netherlands" })) });
    ok("a changed destination stays a distinct RFQ and case",
      otherDestination.status === 200 && otherDestination.body &&
      otherDestination.body.id !== rfqId && otherDestination.body.caseId ===
        "REQ-" + otherDestination.body.id,
      "status " + otherDestination.status + " " + otherDestination.text.slice(0, 120));

    const otherPayment = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, payload, { paymentTerms: "LC at sight" })) });
    ok("changed payment terms stay a distinct RFQ and case",
      otherPayment.status === 200 && otherPayment.body && otherPayment.body.id !== rfqId &&
      otherPayment.body.caseId === "REQ-" + otherPayment.body.id,
      "status " + otherPayment.status + " " + otherPayment.text.slice(0, 120));

    const otherUnit = await askRFQ("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({}, payload, { unit: "MT" })) });
    ok("a changed unit stays a distinct RFQ and case",
      otherUnit.status === 200 && otherUnit.body && otherUnit.body.id !== rfqId &&
      otherUnit.body.caseId === "REQ-" + otherUnit.body.id,
      "status " + otherUnit.status + " " + otherUnit.text.slice(0, 120));
    const afterChangedTerms = await askRFQ("/api/state", { headers: { cookie: cookie } });
    const paymentRfq = (stateData(afterChangedTerms).rfqs || []).filter(function (row) {
      return row.id === otherPayment.body.id;
    })[0] || {};
    const paymentCase = recordsFor(stateData(afterChangedTerms), otherPayment.body.id, marker).cases[0] || {};
    ok("the RFQ and its case retain the changed payment terms and destination",
      paymentRfq.paymentTerms === "LC at sight" && paymentRfq.destCountry === "Germany" &&
      paymentCase.paymentTerms === "LC at sight" && paymentCase.destination === "Germany",
      JSON.stringify({ rfq: paymentRfq.paymentTerms, case: paymentCase.paymentTerms,
        destination: paymentCase.destination }));

    const concurrentCompany = "Concurrent RFQ Buyer " + Date.now();
    const concurrentPayload = { product: "saffron", message: "5 kg to Berlin",
      company: concurrentCompany, email: "race@example.com", country: "Germany",
      quantity: "5 kg", unit: "kg", incoterm: "CIF" };
    const concurrent = await Promise.all([0, 1, 2, 3].map(function () {
      return askRFQ("/api/public/rfq", { method: "POST",
        headers: { "content-type": "application/json" }, body: JSON.stringify(concurrentPayload) });
    }));
    const ids = concurrent.map(function (result) { return result.body && result.body.id; });
    const repeatCount = concurrent.filter(function (result) {
      return result.body && result.body.repeated === true;
    }).length;
    ok("concurrent identical submissions all resolve to one accepted RFQ",
      concurrent.every(function (result) { return result.status === 200 && result.body && result.body.ok; }) &&
      new Set(ids).size === 1 && repeatCount === 3,
      concurrent.map(function (result) { return result.status + ":" +
        (result.body && result.body.id) + ":" + Boolean(result.body && result.body.repeated); }).join(","));
    const afterConcurrent = await askRFQ("/api/state", { headers: { cookie: cookie } });
    const concurrentData = stateData(afterConcurrent);
    const concurrentRecords = recordsFor(concurrentData, ids[0], concurrentCompany);
    ok("the concurrent intake writes one RFQ-bound case and one set of related records",
      (concurrentData.rfqs || []).length === rfqCount + 6 &&
      (concurrentData.requests || []).length === caseCount + 6 &&
      concurrentRecords.rfqs.length === 1 && concurrentRecords.cases.length === 1 &&
      concurrentRecords.buyers.length === 1 && concurrentRecords.tasks.length === 1 &&
      concurrentRecords.alerts.length === 1 && concurrentRecords.cases[0].history.length === 1,
      JSON.stringify({ rfqs: concurrentRecords.rfqs.length, cases: concurrentRecords.cases.length,
        buyers: concurrentRecords.buyers.length, tasks: concurrentRecords.tasks.length,
        alerts: concurrentRecords.alerts.length }));
  } catch (err) {
    ok("the isolated RFQ HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Stage A over HTTP: the four actions of the command center and the row they
   own, on a real server with two accounts and the owner, in memory mode (no
   database is opened, so nothing here is a database test). The buyer a case
   names belongs to the account that names it; a trash item is restored only
   into the list it came from; an RFQ writes its buyer, case, task, alert and
   audit line together; and a message writes its outbox row and its audit line
   with it, never handed to a channel outside the company. A persistence
   failure on a database and a restart are not provable here and are not
   claimed. */
async function stageAControlTest() {
  const port = 8114;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "", DATABASE_URL: "", DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askStage(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }
  function stateOf(body) {
    return body && body.data ? body.data : {};
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try { if ((await askStage("/api/health")).status === 200) { up = true; break; } }
      catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the Stage A server starts in memory mode", false, log); return; }

    const login = await askStage("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    ok("the owner signs in for the Stage A test", login.status === 200 &&
      owner.cookie.indexOf("irx_session=") === 0, "status " + login.status);

    async function account(email, name) {
      const invited = await askStage("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: name, email: email, role: "sales" }) });
      await askStage("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: invited.body.token, password: "stage-a-pass-9" }) });
      const signin = await askStage("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: "stage-a-pass-9" }) });
      return { "content-type": "application/json", "x-irx-csrf": "1",
        cookie: String(signin.headers.get("set-cookie") || "").split(";")[0],
        id: String((signin.body && (signin.body.account || signin.body) || {}).id || "") };
    }
    const a = await account("stage.a@example.com", "Stage Account A");
    const b = await account("stage.b@example.com", "Stage Account B");
    ok("two independent accounts sign in for the Stage A test",
      Boolean(a.cookie) && Boolean(b.cookie) && a.cookie !== b.cookie && Boolean(a.id),
      a.id + " / " + b.id);

    /* ---- the buyer a case names belongs to the account that names it ---- */
    const aBuyer = await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "buyer-create", company: "A's buyer",
        country: "Germany", requestId: "stage-a-buyer-a" }) });
    const aBuyerId = String(aBuyer.body && aBuyer.body.id || "");
    ok("account A makes its own buyer",
      aBuyer.status === 200 && aBuyerId.indexOf("BUY-") === 0,
      "status " + aBuyer.status + " " + aBuyer.text.slice(0, 120));
    const all = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    const legacyBuyer = (stateOf(all.body).buyers || []).filter(function (one) {
      return one && !one.ownerId && one.id !== aBuyerId;
    })[0] || {};
    ok("the state names a sample buyer with no owner", Boolean(legacyBuyer.id),
      all.text.slice(0, 100));

    const ownCase = await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "request-create", id: "REQ-FORGED-1",
        buyerId: aBuyerId, product: "Pistachio kernels", qty: 500,
        requestId: "stage-a-case-a-1" }) });
    ok("account A opens a case on its own buyer, and the id it sent is ignored",
      ownCase.status === 200 && String(ownCase.body.id || "").indexOf("REQ-") === 0 &&
      ownCase.body.id !== "REQ-FORGED-1",
      "status " + ownCase.status + " " + ownCase.text.slice(0, 120));
    const secondCase = await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "request-create", id: "REQ-FORGED-2",
        buyerId: aBuyerId, product: "Saffron", qty: 20,
        requestId: "stage-a-case-a-2" }) });
    ok("two cases of one account take two numbers from the sequence",
      secondCase.status === 200 && secondCase.body.id !== ownCase.body.id &&
      String(secondCase.body.id).indexOf("REQ-FORGED") === -1,
      String(ownCase.body && ownCase.body.id) + " / " + String(secondCase.body && secondCase.body.id));
    ok("account B cannot open a case on account A's buyer",
      (await askStage("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "request-create", buyerId: aBuyerId,
          product: "Pistachio", qty: 1, requestId: "stage-a-case-b-1" }) })).status === 400);
    ok("a sample buyer with no owner is refused to a scoped account",
      (await askStage("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "request-create", buyerId: legacyBuyer.id,
          product: "Pistachio", qty: 1, requestId: "stage-a-case-a-legacy" }) })).status === 400 &&
      (await askStage("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "request-create", buyerId: legacyBuyer.id,
          product: "Pistachio", qty: 1, requestId: "stage-a-case-b-legacy" }) })).status === 400);
    ok("a buyer that names no buyer row is refused",
      (await askStage("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "request-create", buyerId: "BUY-NOT-THERE",
          product: "Pistachio", qty: 1, requestId: "stage-a-case-a-missing" }) })).status === 400);
    const ownerCase = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "request-create", buyerId: legacyBuyer.id,
        product: "Pistachio", qty: 12, requestId: "stage-a-case-owner-legacy" }) });
    ok("the owner opens a case on a sample buyer",
      ownerCase.status === 200 && String(ownerCase.body.id || "").indexOf("REQ-") === 0,
      "status " + ownerCase.status);

    /* ---- a trash item comes back only into the list it came from ---- */
    const aContact = await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "contact-create", name: "A's contact",
        title: "buyer", channel: "email", requestId: "stage-a-contact-1" }) });
    const aContactId = String(aContact.body && aContact.body.id || "");
    const aNote = await askStage("/api/message", { method: "POST", headers: a,
      body: JSON.stringify({ fa: "یادداشت", en: "a note", requestId: "stage-a-note-1" }) });
    const aNoteId = String(aNote.body && aNote.body.id || "");
    ok("account A makes a contact and a note",
      aContact.status === 200 && Boolean(aContactId) && aNote.status === 200 && Boolean(aNoteId),
      [aContact.status, aNote.status].join(","));
    await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "contact-delete", id: aContactId,
        requestId: "stage-a-contact-del" }) });
    await wait(10);
    await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "message-delete", id: aNoteId,
        requestId: "stage-a-note-del" }) });
    const aState = await askStage("/api/state", { headers: { cookie: a.cookie } });
    const trashA = stateOf(aState.body).trash || [];
    const contactTrash = trashA.filter(function (one) { return one.kind === "contact"; })[0] || {};
    const noteTrash = trashA.filter(function (one) { return one.kind === "message"; })[0] || {};
    ok("the trash of account A holds its own contact and its own note",
      Boolean(contactTrash.id) && Boolean(noteTrash.id), String(trashA.length));

    ok("account A cannot restore its note as a contact",
      (await askStage("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "contact-back", id: noteTrash.id,
          requestId: "stage-a-wrong-kind-1" }) })).status === 403);
    const afterWrong = await askStage("/api/state", { headers: { cookie: a.cookie } });
    ok("the refused restore leaves the note in the trash and no contact in the book",
      (stateOf(afterWrong.body).trash || []).some(function (one) { return one.id === noteTrash.id; }) &&
      !(stateOf(afterWrong.body).contacts || []).some(function (one) { return one.id === aNoteId; }),
      afterWrong.text.slice(0, 100));
    ok("account B cannot restore account A's contact",
      (await askStage("/api/action", { method: "POST", headers: b,
        body: JSON.stringify({ type: "contact-back", id: contactTrash.id,
          requestId: "stage-a-wrong-owner-1" }) })).status === 403);
    ok("account A restores its own contact, with its own id",
      (await askStage("/api/action", { method: "POST", headers: a,
        body: JSON.stringify({ type: "contact-back", id: contactTrash.id,
          requestId: "stage-a-right-back-1" }) })).status === 200);
    const afterRight = await askStage("/api/state", { headers: { cookie: a.cookie } });
    ok("the restored contact is back in the book and out of the trash",
      (stateOf(afterRight.body).contacts || []).some(function (one) { return one.id === aContactId; }) &&
      !(stateOf(afterRight.body).trash || []).some(function (one) { return one.id === contactTrash.id; }));
    ok("the owner also refuses to restore a note as a contact",
      (await askStage("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify({ type: "contact-back", id: noteTrash.id,
          requestId: "stage-a-wrong-kind-owner" }) })).status === 400);

    /* ---- rfq-create: the RFQ and every record it names, in one change ---- */
    const beforeRfq = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    const beforeRfqData = stateOf(beforeRfq.body);
    const counts = { rfqs: (beforeRfqData.rfqs || []).length,
      buyers: (beforeRfqData.buyers || []).length,
      requests: (beforeRfqData.requests || []).length,
      tasks: (beforeRfqData.tasks || []).length,
      alerts: (beforeRfqData.alerts || []).length,
      version: beforeRfq.body && beforeRfq.body.version };
    const rfqPayload = { product: "Walnuts", qty: 250, company: "Stage A Walnut Buyer",
      country: "Germany", path: "export" };
    const rfqNoEmail = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify(Object.assign({ type: "rfq-create",
        requestId: "stage-a-rfq-missing" }, rfqPayload)) });
    ok("rfq-create refuses an RFQ without its email",
      rfqNoEmail.status === 400, "status " + rfqNoEmail.status);
    const afterBadRfq = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    ok("the refused RFQ adds no RFQ, buyer, case, task or alert, and moves no version",
      (stateOf(afterBadRfq.body).rfqs || []).length === counts.rfqs &&
      (stateOf(afterBadRfq.body).buyers || []).length === counts.buyers &&
      (stateOf(afterBadRfq.body).requests || []).length === counts.requests &&
      (stateOf(afterBadRfq.body).tasks || []).length === counts.tasks &&
      (stateOf(afterBadRfq.body).alerts || []).length === counts.alerts &&
      afterBadRfq.body && afterBadRfq.body.version === counts.version,
      afterBadRfq.text.slice(0, 120));
    const rfqMade = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify(Object.assign({ type: "rfq-create", email: "walnut@example.com",
        requestId: "stage-a-rfq-1" }, rfqPayload)) });
    const rfqAnswer = rfqMade.body && rfqMade.body.answer || {};
    ok("rfq-create answers with its RFQ id and the case it opened",
      rfqMade.status === 200 && String(rfqAnswer.id || "").indexOf("RFQ-") === 0 &&
      rfqAnswer.caseId === "REQ-" + rfqAnswer.id,
      "status " + rfqMade.status + " " + rfqMade.text.slice(0, 160));
    const afterRfq = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    const afterRfqData = stateOf(afterRfq.body);
    const rfqCase = (afterRfqData.requests || []).filter(function (one) {
      return one.id === rfqAnswer.caseId;
    })[0] || {};
    ok("one RFQ, one buyer, one case, one task and one alert were added together",
      (afterRfqData.rfqs || []).length === counts.rfqs + 1 &&
      (afterRfqData.buyers || []).length === counts.buyers + 1 &&
      (afterRfqData.requests || []).length === counts.requests + 1 &&
      (afterRfqData.tasks || []).length === counts.tasks + 1 &&
      (afterRfqData.alerts || []).length === counts.alerts + 1,
      JSON.stringify({ rfqs: (afterRfqData.rfqs || []).length,
        buyers: (afterRfqData.buyers || []).length,
        requests: (afterRfqData.requests || []).length,
        tasks: (afterRfqData.tasks || []).length,
        alerts: (afterRfqData.alerts || []).length }));
    ok("the RFQ's case is the case it names, with its buyer and its first step",
      rfqCase.id === rfqAnswer.caseId &&
      String(rfqCase.buyerId || "").indexOf("BUY-") === 0 &&
      Array.isArray(rfqCase.history) && rfqCase.history.length === 1,
      JSON.stringify([rfqCase.id, rfqCase.buyerId,
        rfqCase.history && rfqCase.history.length]));
    const rfqAudit = await askStage("/api/audit", { headers: { cookie: owner.cookie } });
    ok("the RFQ's audit line is in the trail, naming who asked for it",
      rfqAudit.status === 200 && (rfqAudit.body.trail || []).some(function (one) {
        return one.action === "rfq.create" && one.recordId === rfqAnswer.id &&
          one.actor === "USR-OWNER" && one.role === "owner" && one.source === "action";
      }), rfqAudit.text.slice(0, 160));
    const rfqRepeat = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify(Object.assign({ type: "rfq-create", email: "walnut@example.com",
        requestId: "stage-a-rfq-2" }, rfqPayload)) });
    ok("the same RFQ again is a repeat and answers with the first RFQ",
      rfqRepeat.status === 200 && rfqRepeat.body && rfqRepeat.body.answer &&
      rfqRepeat.body.answer.repeated === true &&
      rfqRepeat.body.answer.id === rfqAnswer.id,
      "status " + rfqRepeat.status + " " + rfqRepeat.text.slice(0, 140));
    const afterRepeatRfq = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    ok("the repeated RFQ adds no RFQ, buyer, case, task or alert",
      (stateOf(afterRepeatRfq.body).rfqs || []).length === counts.rfqs + 1 &&
      (stateOf(afterRepeatRfq.body).buyers || []).length === counts.buyers + 1 &&
      (stateOf(afterRepeatRfq.body).requests || []).length === counts.requests + 1 &&
      (stateOf(afterRepeatRfq.body).tasks || []).length === counts.tasks + 1 &&
      (stateOf(afterRepeatRfq.body).alerts || []).length === counts.alerts + 1);

    /* ---- message-create: the message, its outbox row and its audit line ---- */
    const beforeMsg = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    const msgCounts = { messages: (stateOf(beforeMsg.body).messages || []).length,
      outbox: (stateOf(beforeMsg.body).outbox || []).length };
    const msgMade = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "message-create", fa: "سلام", en: "hello from the action",
        buyer: "Stage A", to: "12345", channel: "internal",
        requestId: "stage-a-message-1" }) });
    const msgAnswer = msgMade.body && msgMade.body.answer || {};
    ok("message-create answers with its message, its outbox row and its audit line",
      msgMade.status === 200 && String(msgAnswer.id || "").indexOf("MSG-") === 0 &&
      msgAnswer.queued === true && String(msgAnswer.outbox || "").indexOf("OUT-") === 0 &&
      Array.isArray(msgAnswer.audit) && msgAnswer.audit[0].action === "message.create",
      "status " + msgMade.status + " " + msgMade.text.slice(0, 160));
    const box = await askStage("/api/outbox", { headers: { cookie: owner.cookie } });
    const boxRow = (box.body && box.body.rows || []).filter(function (one) {
      return one.id === msgAnswer.outbox;
    })[0] || {};
    ok("the outbox row waits, queued, for a channel inside the company",
      boxRow.messageId === msgAnswer.id && boxRow.status === "queued" &&
      boxRow.channel === "internal" && boxRow.attempts === 0,
      "status " + box.status + " " + box.text.slice(0, 160));
    const msgAudit = await askStage("/api/audit", { headers: { cookie: owner.cookie } });
    ok("the message's audit line is in the trail",
      (msgAudit.body && msgAudit.body.trail || []).some(function (one) {
        return one.action === "message.create" && one.recordId === msgAnswer.id;
      }), msgAudit.text.slice(0, 140));
    const msgAgain = await askStage("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "message-create", fa: "سلام", en: "hello from the action",
        buyer: "Stage A", to: "12345", channel: "internal",
        requestId: "stage-a-message-1" }) });
    ok("the same message request again is a repeat and answers with the first message",
      msgAgain.status === 200 && msgAgain.body && msgAgain.body.repeated === true &&
      msgAgain.body.id === msgAnswer.id,
      "status " + msgAgain.status + " " + msgAgain.text.slice(0, 120));
    const afterMsg = await askStage("/api/state", { headers: { cookie: owner.cookie } });
    ok("the message and its outbox row are one each after the repeat",
      (stateOf(afterMsg.body).messages || []).length === msgCounts.messages + 1 &&
      (stateOf(afterMsg.body).outbox || []).length === msgCounts.outbox + 1,
      String((stateOf(afterMsg.body).messages || []).length) + " / " +
        String((stateOf(afterMsg.body).outbox || []).length));

    const aMessage = await askStage("/api/action", { method: "POST", headers: a,
      body: JSON.stringify({ type: "message-create", fa: "پیام الف", en: "A's message",
        to: "ops@example.com", channel: "internal",
        requestId: "stage-a-message-a" }) });
    ok("account A records a message of its own through the action",
      aMessage.status === 200 && Boolean(aMessage.body && aMessage.body.id),
      "status " + aMessage.status + " " + aMessage.text.slice(0, 140));
    const aStateAfter = await askStage("/api/state", { headers: { cookie: a.cookie } });
    const bStateAfter = await askStage("/api/state", { headers: { cookie: b.cookie } });
    ok("account A reads its message and account B reads none of it",
      (stateOf(aStateAfter.body).messages || []).some(function (one) {
        return one.id === aMessage.body.id;
      }) && !(stateOf(bStateAfter.body).messages || []).some(function (one) {
        return one.id === aMessage.body.id;
      }));
  } catch (err) {
    ok("the Stage A control HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Stage B over HTTP: the supplier's own file and its answer, the buyer's edit of
   its own case, the trade path, the delivery capability, the service-provider
   registry, the duplicate check across the entities and the company 360 view. A
   real server in memory mode with the owner and three accounts: no database is
   opened, so no persistence or restart is claimed here, and nothing is sent to
   a channel outside the server. */
async function stageBTest() {
  const port = 8115;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: "", OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "", DATABASE_URL: "", DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "", TELEGRAM_BOT_TOKEN: "", IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askB(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try { if ((await askB("/api/health")).status === 200) { up = true; break; } }
      catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the Stage B server starts in memory mode", false, log); return; }

    const login = await askB("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    ok("the owner signs in for the Stage B test", login.status === 200 &&
      owner.cookie.indexOf("irx_session=") === 0, "status " + login.status);

    async function account(email, name, role, intakeId) {
      const invited = await askB("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: name, email: email, role: role,
          intakeId: intakeId || "" }) });
      if (!invited.body || !invited.body.token) return { invited: invited };
      await askB("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: invited.body.token, password: "stage-b-pass-9" }) });
      const signin = await askB("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: "stage-b-pass-9" }) });
      return { invited: invited, signin: signin,
        headers: { "content-type": "application/json", "x-irx-csrf": "1",
          cookie: String(signin.headers.get("set-cookie") || "").split(";")[0] },
        cookie: String(signin.headers.get("set-cookie") || "").split(";")[0],
        id: String((signin.body && signin.body.account && signin.body.account.id) || "") };
    }

    /* ---- B2: a supplier account reads its own file and answers the request
       for information; another account's file and an unlinked account are
       refused with the named reason ---- */
    const fileA = await askB("/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Pistachio kernels", country: "IR",
        category: "Nuts", description: "Stage B supplier file", company: "Rafsanjan Stage B",
        contact: "Ali", email: "stageb.a.file@example.com", levels: ["CIF"],
        certificates: ["ISO 9001"] }) });
    const fileBCode = String((fileA.body && fileA.body.code) || "");
    ok("a supplier file is registered with its declared delivery level",
      fileA.status === 200 && fileBCode.indexOf("IRX-SUP-") === 0 &&
      fileA.text.indexOf("stageb.a.file@example.com") === -1, fileA.text.slice(0, 120));
    const queue = await askB("/api/intake", { headers: { cookie: owner.cookie } });
    const fileRow = ((queue.body && queue.body.items) || []).filter(function (one) {
      return one.code === fileBCode;
    })[0] || {};
    ok("the owner's queue names the file id and its level",
      Boolean(fileRow.id), queue.text.slice(0, 120));

    const a = await account("stageb.a@example.com", "Stage B Supplier", "supplier", fileRow.id);
    ok("a supplier account is invited for an existing supplier file and signs in",
      a.invited.status === 200 && a.signin.status === 200 &&
      a.signin.body.role === "supplier" &&
      a.signin.body.account && a.signin.body.account.intakeId === fileRow.id,
      a.invited.text.slice(0, 120) + " / " + String(a.signin.text || "").slice(0, 120));
    ok("an invitation naming an unknown supplier file is refused",
      (await askB("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: "Ghost", email: "ghost.b@example.com",
          role: "supplier", intakeId: "SUP-INT-NOT-THERE" }) })).status === 404);
    const meA = await askB("/api/auth/me", { headers: { cookie: a.cookie } });
    ok("/api/auth/me names the supplier file of the session",
      meA.status === 200 && meA.body.intakeId === fileRow.id && meA.body.role === "supplier");
    const readA = await askB("/api/supplier-file", { headers: { cookie: a.cookie } });
    ok("the supplier reads its own file and its status",
      readA.status === 200 && readA.body.file && readA.body.file.id === fileRow.id &&
      readA.body.file.status === "submitted" &&
      readA.body.file.levels.indexOf("CIF") >= 0, readA.text.slice(0, 140));
    ok("a file that is not needs_info takes no answer",
      (await askB("/api/supplier-file", { method: "POST", headers: a.headers,
        body: JSON.stringify({ answer: "too early" }) })).status === 400);
    const movedFile = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "intake-move", id: fileRow.id, status: "needs_info",
        requestId: "stage-b-intake-move" }) });
    ok("the owner asks for more information on the file", movedFile.status === 200,
      movedFile.text.slice(0, 120));
    const answeredFile = await askB("/api/supplier-file", { method: "POST", headers: a.headers,
      body: JSON.stringify({ answer: "The laboratory report is attached" }) });
    ok("the supplier answers the request for information and the file leaves needs_info",
      answeredFile.status === 200 && answeredFile.body.ok === true &&
      answeredFile.body.file.status === "under_review" &&
      answeredFile.body.file.answers.length === 1, answeredFile.text.slice(0, 160));
    ok("a file no longer waiting takes no second answer",
      (await askB("/api/supplier-file", { method: "POST", headers: a.headers,
        body: JSON.stringify({ answer: "again" }) })).status === 400);

    /* A second file is another account's: the first account sending its id is
       refused, and an account with no link reads none. */
    const fileOther = await askB("/api/public/supplier", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "Walnuts", country: "IR", category: "Nuts",
        description: "Stage B other file", company: "Rafsanjan Other",
        contact: "Reza", email: "stageb.other@example.com" }) });
    const queueTwo = await askB("/api/intake", { headers: { cookie: owner.cookie } });
    const otherRow = ((queueTwo.body && queueTwo.body.items) || []).filter(function (one) {
      return one.code === String((fileOther.body && fileOther.body.code) || "");
    })[0] || {};
    ok("another supplier file has its own id",
      fileOther.status === 200 && Boolean(otherRow.id) && otherRow.id !== fileRow.id);
    ok("a supplier account is refused another supplier's file by its id",
      (await askB("/api/supplier-file?id=" + encodeURIComponent(otherRow.id),
        { headers: { cookie: a.cookie } })).status === 403);

    /* ---- B10 and B4: a buyer's account opens its own case with a trade path,
       corrects a term before validated, and another account cannot ---- */
    const b = await account("stageb.b@example.com", "Stage B Buyer", "sales");
    const c = await account("stageb.c@example.com", "Stage B Buyer C", "sales");
    ok("the buyer accounts sign in for the Stage B test",
      Boolean(b.cookie) && Boolean(c.cookie) && b.cookie !== c.cookie &&
      Boolean(b.id) && Boolean(c.id));
    ok("an account with no supplier file link reads none",
      (await askB("/api/supplier-file", { headers: { cookie: b.cookie } })).status === 403);

    const bBuyer = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "buyer-create", company: "Stage B Buyer Co",
        country: "Germany", requestId: "stage-b-buyer-b" }) });
    const buyerId = String((bBuyer.body && bBuyer.body.id) || "");
    ok("account B makes its own buyer", bBuyer.status === 200 &&
      buyerId.indexOf("BUY-") === 0, bBuyer.text.slice(0, 120));
    const caseB = await askB("/api/requests", { method: "POST", headers: b.headers,
      body: JSON.stringify({ product: "Pistachio kernels", qty: "20 tons", unit: "t",
        path: "export", destCountry: "DE" }) });
    const caseBId = String((caseB.body && caseB.body.id) || "");
    ok("account B opens its own case with its trade path",
      caseB.status === 200 && caseBId.indexOf("REQ-ACCT-") === 0 &&
      caseB.text.indexOf('"path":"export"') >= 0 &&
      caseB.text.indexOf('"status":"received"') >= 0, caseB.text.slice(0, 160));
    const editedB = await askB("/api/requests", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "edit", id: caseBId, qty: "25 tons", incoterm: "CIF" }) });
    ok("the buyer corrects a quantity and the case history shows both values",
      editedB.status === 200 && editedB.body.ok === true &&
      editedB.body.changed.indexOf("qty") >= 0 &&
      editedB.body.history.note.indexOf("20 tons") >= 0 &&
      editedB.body.history.note.indexOf("25 tons") >= 0,
      editedB.text.slice(0, 220));
    const mineAfter = await askB("/api/requests", { headers: { cookie: b.cookie } });
    const mineRow = ((mineAfter.body && mineAfter.body.requests) || []).filter(function (one) {
      return one.id === caseBId;
    })[0] || {};
    ok("the edited case reads back with the new quantity and the history line",
      mineAfter.status === 200 && mineRow.qty === "25 tons" && mineRow.incoterm === "CIF" &&
      mineRow.path === "export" && mineRow.status === "received" &&
      Array.isArray(mineRow.history) && mineRow.history[0].changed &&
      mineRow.history[0].changed.qty.before === "20 tons" &&
      mineRow.history[0].changed.qty.after === "25 tons");
    ok("another account does not edit account B's case",
      (await askB("/api/requests", { method: "POST", headers: c.headers,
        body: JSON.stringify({ action: "edit", id: caseBId, qty: "99 tons" }) })).status === 403);
    ok("a supplier account does not edit a case",
      (await askB("/api/requests", { method: "POST", headers: a.headers,
        body: JSON.stringify({ action: "edit", id: caseBId, qty: "99 tons" }) })).status === 403);
    ok("a case edit with an unknown path, an empty product or no change is refused",
      (await askB("/api/requests", { method: "POST", headers: b.headers,
        body: JSON.stringify({ action: "edit", id: caseBId, path: "space" }) })).status === 400 &&
      (await askB("/api/requests", { method: "POST", headers: b.headers,
        body: JSON.stringify({ action: "edit", id: caseBId, product: "" }) })).status === 400 &&
      (await askB("/api/requests", { method: "POST", headers: b.headers,
        body: JSON.stringify({ action: "edit", id: caseBId }) })).status === 400 &&
      (await askB("/api/requests", { method: "POST", headers: b.headers,
        body: JSON.stringify({ action: "edit", id: "REQ-NOPE", qty: "1 ton" }) })).status === 404 &&
      (await askB("/api/requests", { method: "POST", headers: b.headers,
        body: JSON.stringify({ action: "steal", id: caseBId }) })).status === 400);
    const mineAgain = await askB("/api/requests", { headers: { cookie: b.cookie } });
    const mineSame = ((mineAgain.body && mineAgain.body.requests) || []).filter(function (one) {
      return one.id === caseBId;
    })[0] || {};
    ok("a refused edit leaves the case exactly as it was",
      mineSame.qty === "25 tons" && mineSame.path === "export" &&
      mineSame.history.length === mineRow.history.length);
    ok("a case edit needs a session",
      (await askB("/api/requests", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ action: "edit", id: caseBId, qty: "1 ton" }) })).status === 401);
    const ownerCases = await askB("/api/requests", { headers: { cookie: owner.cookie } });
    ok("the owner reads the case the account opened and edited",
      ownerCases.status === 200 && ownerCases.text.indexOf(caseBId) >= 0 &&
      ownerCases.text.indexOf("25 tons") >= 0);
    ok("the portal page is served with the trade path filter",
      (await askB("/irx-portal.html")).status === 200 &&
      (await askB("/irx-portal.html")).text.indexOf("pathPick") >= 0);

    /* ---- B4 and B7: a supplier and a party declare a trade path and delivery
       levels; a word outside either list is refused ---- */
    const supPath = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "supplier-create", name: "Stage B Supplier Co",
        country: "IR", path: "domestic", levels: ["CIF"], certificates: ["ISO 9001"],
        requestId: "stage-b-sup-path" }) });
    ok("a supplier declares its trade path and delivery levels",
      supPath.status === 200 && Boolean(supPath.body.id), supPath.text.slice(0, 120));
    ok("a supplier refuses a path outside the four and a level outside the Incoterms list",
      (await askB("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify({ type: "supplier-create", name: "Bad Supplier Path",
          country: "IR", path: "teleport", requestId: "stage-b-sup-badpath" }) })).status === 400 &&
      (await askB("/api/action", { method: "POST", headers: owner,
        body: JSON.stringify({ type: "supplier-create", name: "Bad Supplier Level",
          country: "IR", levels: ["TELEPORT"], requestId: "stage-b-sup-badlevel" }) })).status === 400);
    const ownerState = await askB("/api/state", { headers: { cookie: owner.cookie } });
    const supRow = ((ownerState.body && ownerState.body.data &&
      ownerState.body.data.suppliers) || []).filter(function (one) {
      return one.id === (supPath.body && supPath.body.id);
    })[0] || {};
    ok("the supplier row keeps the trade path, levels and certificates it declared",
      supRow.path === "domestic" && supRow.levels && supRow.levels.indexOf("CIF") >= 0 &&
      supRow.certificates && supRow.certificates.indexOf("ISO 9001") >= 0,
      JSON.stringify(supRow).slice(0, 160));

    const capParty = await askB("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Stage B Capability Party", country: "IR", levels: ["CIF"],
        path: "export", certificates: ["ISO 9001"] }) });
    const capId = String((capParty.body && capParty.body.party && capParty.body.party.id) || "");
    ok("a party declares its delivery capability and trade path over HTTP",
      capParty.status === 200 && capParty.body.party.levels.indexOf("CIF") >= 0 &&
      capParty.body.party.path === "export", capParty.text.slice(0, 140));
    ok("a party refuses a delivery level outside the Incoterms list over HTTP",
      (await askB("/api/parties", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "create", kind: "supplier",
          company: "Stage B Bad Capability", country: "IR", levels: ["TELEPORT"] }) })).status === 400);
    const capProduct = await askB("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "product", id: capId, product: "Pistachio kernels",
        status: "verified", levels: ["CIF"] }) });
    ok("the product of the party declares its own delivery level",
      capProduct.status === 200 && capProduct.body.party.products[0].levels.indexOf("CIF") >= 0,
      capProduct.text.slice(0, 140));
    const capBuyer = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "buyer-create", company: "Stage B Capability Buyer",
        country: "Germany", requestId: "stage-b-cap-buyer" }) });
    const capCase = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "request-create", buyerId: capBuyer.body.id,
        product: "Pistachio kernels", qty: 20, incoterm: "CIF", destCountry: "DE",
        path: "export", requestId: "stage-b-cap-case" }) });
    const capMatch = await askB("/api/matching?request=" + encodeURIComponent(capCase.body.id),
      { headers: { cookie: owner.cookie } });
    ok("the matching engine finds the party by the delivery capability it declared",
      capCase.status === 200 && capMatch.status === 200 &&
      capMatch.text.indexOf(capId) >= 0 &&
      capMatch.text.indexOf("the supplier offers the requested delivery term (CIF)") >= 0,
      capMatch.text.slice(0, 220));

    /* ---- B6: the service-provider registry, its licence expiry and its use on
       two service requests ---- */
    const prov = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Forwarder", country: "IR",
        kinds: ["freight_sea", "customs"],
        licence: { number: "LIC-HTTP-1", validUntil: "2027-01-01" },
        contact: { email: "stage.b.provider@example.com", phone: "+981234567890" },
        rating: 4 }) });
    const provId = String((prov.body && prov.body.provider && prov.body.provider.id) || "");
    ok("a service provider is registered over HTTP with its kinds and licence",
      prov.status === 200 && provId.indexOf("PRV-") === 0 &&
      prov.body.provider.licence.expired === false &&
      prov.body.provider.contact.email === "stage.b.provider@example.com",
      prov.text.slice(0, 160));
    ok("the same provider in the same country is a duplicate over HTTP",
      (await askB("/api/providers", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "create", name: "Stage B Forwarder", country: "IR",
          kinds: ["freight_sea"],
          licence: { number: "LIC-HTTP-2", validUntil: "2027-01-01" } }) })).status === 409);
    ok("a provider kind outside the service kinds is refused over HTTP",
      (await askB("/api/providers", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "create", name: "Stage B Bad Kind", country: "IR",
          kinds: ["teleport"], licence: { number: "LIC-HTTP-3", validUntil: "2027-01-01" } }) })).status === 400);
    const expiredProv = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Expired", country: "IR",
        kinds: ["customs"], licence: { number: "LIC-HTTP-4", validUntil: "2020-01-01" } }) });
    ok("a licence whose date has passed is shown expired over HTTP",
      expiredProv.status === 200 && expiredProv.body.provider.licence.expired === true);
    const ownerProviders = await askB("/api/providers", { headers: { cookie: owner.cookie } });
    const salesProviders = await askB("/api/providers", { headers: { cookie: b.cookie } });
    ok("the provider contact reaches the owner and is withheld from a sales account over HTTP",
      ownerProviders.status === 200 &&
      ownerProviders.text.indexOf("stage.b.provider@example.com") >= 0 &&
      salesProviders.status === 200 &&
      salesProviders.text.indexOf("stage.b.provider@example.com") === -1 &&
      (salesProviders.body.providers || []).every(function (one) { return one.contact === null; }));
    ok("a supplier account reads no provider registry over HTTP",
      (await askB("/api/providers", { headers: { cookie: a.cookie } })).status === 403);
    const svcOne = await askB("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Stage B sea freight one", requestId: caseBId, origin: "Bandar Abbas",
        destination: "Hamburg", quantity: "20", unit: "t", currency: "USD",
        providers: [provId] }) });
    const svcTwo = await askB("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Stage B sea freight two", requestId: caseBId, origin: "Bandar Abbas",
        destination: "Rotterdam", quantity: "20", unit: "t", currency: "USD",
        providers: [provId] }) });
    ok("the provider is named by its id on two service requests",
      svcOne.status === 200 && svcTwo.status === 200 &&
      svcOne.body.request.providers.indexOf(provId) >= 0 &&
      svcTwo.body.request.providers.indexOf(provId) >= 0 &&
      svcOne.body.request.providerIds.indexOf(provId) >= 0,
      svcOne.text.slice(0, 160) + " / " + svcTwo.text.slice(0, 100));
    ok("an unknown provider id is refused before a service request is made",
      (await askB("/api/services", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "create", kind: "freight_sea",
          title: "Stage B sea freight bad", requestId: caseBId,
          destination: "Hamburg", currency: "USD", providers: ["PRV-NOT-THERE"] }) })).status === 404);

    /* ---- round 75: the provider categories with their own fields, the
       category / country / mode filters, the public profile without a contact
       and the transport modes of a service request ---- */
    const catLine = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Gulf Lines", country: "IR",
        kinds: ["shipping_line"], licence: { number: "LIC-R75-1", validUntil: "2027-01-01" },
        details: { vessels: ["M/V Stage B 1"], routes: ["Bandar Abbas → Jebel Ali"],
          ports: ["IRBND", "AEJEA"] },
        contact: { email: "stageb.line@example.com", phone: "+981234567891" } }) });
    const catForwarder = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Air Forwarder", country: "IR",
        kinds: ["forwarder"], licence: { number: "LIC-R75-2", validUntil: "2027-01-01" },
        details: { modes: ["air", "road"], network: "Gulf and Europe" },
        contact: { email: "stageb.fwd@example.com", phone: "+981234567892" } }) });
    const catWarehouse = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Cold Store", country: "IR",
        kinds: ["warehouse"], licence: { number: "LIC-R75-3", validUntil: "2027-01-01" },
        details: { city: "Tehran", capacity: 5000, cold: true } }) });
    const catPort = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Port Terminal", country: "IR",
        kinds: ["port"], licence: { number: "LIC-R75-4", validUntil: "2027-01-01" },
        details: { portCode: "irbnd", berths: 4 } }) });
    const catLineId = String((catLine.body && catLine.body.provider && catLine.body.provider.id) || "");
    const catFwdId = String((catForwarder.body && catForwarder.body.provider &&
      catForwarder.body.provider.id) || "");
    const badField = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Wrong Field", country: "IR",
        kinds: ["warehouse"], licence: { number: "LIC-R75-5", validUntil: "2027-01-01" },
        details: { portCode: "IRBND" } }) });
    const badCode = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Bad Code", country: "IR",
        kinds: ["port"], licence: { number: "LIC-R75-6", validUntil: "2027-01-01" },
        details: { portCode: "TEH" } }) });
    const badModeDetail = await askB("/api/providers", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Bad Mode", country: "IR",
        kinds: ["forwarder"], licence: { number: "LIC-R75-7", validUntil: "2027-01-01" },
        details: { modes: ["hyperloop"] } }) });
    ok("round 75: the provider categories take their own fields, validate them and refuse a field or a value outside the category",
      catLine.status === 200 && catLine.body.provider.kinds.join(",") === "shipping_line" &&
      catLine.body.provider.details.vessels.join(",") === "M/V Stage B 1" &&
      catForwarder.status === 200 &&
      catForwarder.body.provider.details.modes.join(",") === "air,road" &&
      catWarehouse.status === 200 && catWarehouse.body.provider.details.capacity === 5000 &&
      catWarehouse.body.provider.details.cold === true &&
      catPort.status === 200 && catPort.body.provider.details.portCode === "IRBND" &&
      catPort.body.provider.details.berths === 4 &&
      badField.status === 400 && badCode.status === 400 && badModeDetail.status === 400,
      JSON.stringify([catLine.status, catPort.status, badField.status, badCode.status,
        badModeDetail.status]).slice(0, 200));
    const catList = await askB("/api/providers?kind=forwarder&country=ir&mode=air",
      { headers: { cookie: owner.cookie } });
    const catListMiss = await askB("/api/providers?mode=rail",
      { headers: { cookie: owner.cookie } });
    const catListBad = await askB("/api/providers?kind=teleport",
      { headers: { cookie: owner.cookie } });
    ok("round 75: the provider registry filters by category, country and transport mode and refuses another kind",
      catList.status === 200 && catList.body.providers.length === 1 &&
      catList.body.providers[0].id === catFwdId &&
      catList.body.filters.mode === "air" &&
      catListMiss.status === 200 && catListMiss.body.providers.length === 0 &&
      catListBad.status === 400,
      JSON.stringify([catList.status, (catList.body.providers || []).length,
        (catListMiss.body.providers || []).length, catListBad.status]).slice(0, 200));
    const pubOne = await askB("/api/public/provider?id=" + encodeURIComponent(catLineId));
    const pubList = await askB("/api/public/provider?kind=forwarder&mode=air");
    const pubMiss = await askB("/api/public/provider?id=PRV-NOPE");
    ok("round 75: the public provider profile is an allow-list with no contact, no e-mail and no phone",
      pubOne.status === 200 && pubOne.body.provider.id === catLineId &&
      pubOne.body.provider.name === "Stage B Gulf Lines" &&
      pubOne.body.provider.country === "IR" &&
      pubOne.body.provider.kinds.join(",") === "shipping_line" &&
      pubOne.body.provider.details.vessels.join(",") === "M/V Stage B 1" &&
      pubOne.text.indexOf("stageb.line@example.com") === -1 &&
      pubOne.text.indexOf("981234567891") === -1 &&
      pubOne.text.indexOf('"contact"') === -1 &&
      pubOne.text.indexOf('"history"') === -1 &&
      pubOne.text.indexOf("LIC-R75-1") === -1 &&
      pubList.status === 200 && pubList.body.count === 1 &&
      pubList.body.providers[0].id === catFwdId &&
      pubList.text.indexOf("stageb.fwd@example.com") === -1 &&
      pubMiss.status === 404,
      pubOne.text.slice(0, 220));
    const roadSvc = await askB("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "freight_road",
        title: "Round 75 road freight", requestId: caseBId, destination: "Tehran",
        currency: "USD" }) });
    const badModeSvc = await askB("/api/services", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "freight_sea", mode: "teleport",
        title: "Round 75 bad mode", requestId: caseBId, destination: "Hamburg",
        currency: "USD" }) });
    ok("round 75: a service request travels one of the four modes and another is refused",
      roadSvc.status === 200 && roadSvc.body.request.mode === "road" &&
      badModeSvc.status === 400,
      JSON.stringify([roadSvc.status, roadSvc.body && roadSvc.body.request &&
        roadSvc.body.request.mode, badModeSvc.status]).slice(0, 160));

    /* ---- round 77: the out-of-catalogue request linked to an opportunity or a
       party with its alert and audit line, and the service request referred from
       the deal ---- */
    const r77Party = await askB("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer",
        company: "Stage B Catalogue Co", country: "DE" }) });
    const r77PartyId = String((r77Party.body && r77Party.body.party &&
      r77Party.body.party.id) || "");
    const r77Lead = await askB("/api/acquisition", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "discover", kind: "buyer",
        company: "Stage B Lithium Buyer", country: "DE", product: "Lithium cells",
        source: "a public trade directory", evidence: "the directory page" }) });
    const r77LeadId = String((r77Lead.body && r77Lead.body.lead &&
      r77Lead.body.lead.id) || "");
    const r77Outside = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-create", product: "Lithium cells", qty: 500,
        company: "Stage B Lithium Buyer", country: "Germany",
        email: "stageb.lithium@example.com", path: "export",
        requestId: "stage-b-rfq-outside" }) });
    const r77OutsideId = String((r77Outside.body && r77Outside.body.answer &&
      r77Outside.body.answer.id) || "");
    const r77OutsideRow = ((r77Outside.body && r77Outside.body.data &&
      r77Outside.body.data.rfqs) || []).filter(function (one) {
        return one.id === r77OutsideId;
      })[0] || {};
    ok("round 77: a request for a product outside the catalogue is kept out-of-catalogue",
      r77Outside.status === 200 && r77OutsideId.indexOf("RFQ-") === 0 &&
      r77Outside.body.answer.caseId === "REQ-" + r77OutsideId &&
      r77Outside.body.answer.catalogStatus === "outside" &&
      r77OutsideRow.catalogStatus === "outside" && r77OutsideRow.catalogRef === "" &&
      r77OutsideRow.catalogType === "",
      r77Outside.text.slice(0, 200));
    const r77Listed = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-create", product: "Akbari pistachios, roasted",
        qty: 300, company: "Stage B Catalogue Co", country: "France",
        email: "stageb.listed@example.com", path: "export",
        requestId: "stage-b-rfq-listed" }) });
    const r77ListedId = String((r77Listed.body && r77Listed.body.answer &&
      r77Listed.body.answer.id) || "");
    const r77ListedRow = ((r77Listed.body && r77Listed.body.data &&
      r77Listed.body.data.rfqs) || []).filter(function (one) {
        return one.id === r77ListedId;
      })[0] || {};
    ok("round 77: a request for a product the catalogue publishes is listed",
      r77Listed.status === 200 && r77ListedId.indexOf("RFQ-") === 0 &&
      r77Listed.body.answer.catalogStatus === "listed" &&
      r77ListedRow.catalogStatus === "listed",
      r77Listed.text.slice(0, 160));
    const r77NoRef = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId }) });
    const r77UnknownParty = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: "BUY-NOT-THERE" }) });
    const r77UnknownLead = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: "LEAD-NOT-THERE", catalogType: "opportunity" }) });
    const r77BadType = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: r77PartyId, catalogType: "railway" }) });
    const r77ListedLink = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77ListedId,
        catalogRef: r77PartyId }) });
    ok("round 77: a link with no reference, an unknown party, an unknown opportunity, a wrong type or an in-catalogue request is refused",
      r77NoRef.status === 400 &&
      r77UnknownParty.status === 404 &&
      String(r77UnknownParty.body.error).indexOf("unknown party") === 0 &&
      r77UnknownLead.status === 404 &&
      String(r77UnknownLead.body.error).indexOf("unknown opportunity") === 0 &&
      r77BadType.status === 400 && r77ListedLink.status === 400 &&
      String(r77ListedLink.body.error).indexOf("in the catalogue") > 0,
      JSON.stringify([r77NoRef.status, r77UnknownParty.status, r77UnknownLead.status,
        r77BadType.status, r77ListedLink.status]).slice(0, 240));
    const r77Linked = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: r77PartyId }) });
    const r77LinkAnswer = (r77Linked.body && r77Linked.body.answer) || {};
    ok("round 77: the out-of-catalogue request is linked to its party with an alert and an audit line",
      r77Linked.status === 200 && r77LinkAnswer.ok === true &&
      r77LinkAnswer.catalogRef === r77PartyId &&
      r77LinkAnswer.catalogType === "party" &&
      r77LinkAnswer.status === "linked" &&
      r77LinkAnswer.alert && r77LinkAnswer.alert.ref === r77OutsideId &&
      Array.isArray(r77LinkAnswer.audit) &&
      r77LinkAnswer.audit[0].action === "rfq.catalogLink" &&
      r77LinkAnswer.audit[0].recordId === r77OutsideId &&
      r77LinkAnswer.audit[0].after.catalogRef === r77PartyId &&
      r77LinkAnswer.audit[0].after.catalogStatus === "linked",
      r77Linked.text.slice(0, 240));
    const r77State = await askB("/api/state", { headers: { cookie: owner.cookie } });
    const r77StateData = (r77State.body && r77State.body.data) || {};
    const r77Row = (r77StateData.rfqs || []).filter(function (one) {
      return one.id === r77OutsideId;
    })[0] || {};
    ok("round 77: the request keeps its link and the alert is in the list",
      r77State.status === 200 && r77Row.catalogRef === r77PartyId &&
      r77Row.catalogType === "party" && r77Row.catalogStatus === "linked" &&
      (r77StateData.alerts || []).some(function (one) {
        return one.id === r77LinkAnswer.alert.id && one.ref === r77OutsideId &&
          one.catalogRef === r77PartyId;
      }),
      JSON.stringify(r77Row).slice(0, 200));
    const r77Audit = await askB("/api/audit", { headers: { cookie: owner.cookie } });
    ok("round 77: the link is on the audit trail",
      r77Audit.status === 200 && (r77Audit.body.trail || []).some(function (one) {
        return one.action === "rfq.catalogLink" && one.recordId === r77OutsideId &&
          one.requestId === "REQ-" + r77OutsideId &&
          one.actor === "USR-OWNER" && one.role === "owner" &&
          one.source === "action" && one.table === "rfqs";
      }), r77Audit.text.slice(0, 160));
    const r77Again = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: r77PartyId }) });
    ok("round 77: the same link again is a duplicate",
      r77Again.status === 409 && r77Again.body && r77Again.body.duplicate === true,
      "status " + r77Again.status + " " + r77Again.text.slice(0, 140));
    const r77ToLead = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "rfq-catalog-link", id: r77OutsideId,
        catalogRef: r77LeadId, catalogType: "opportunity" }) });
    ok("round 77: the out-of-catalogue request is linked to the opportunity that was found",
      r77ToLead.status === 200 && r77LeadId.indexOf("LEAD-") === 0 &&
      r77ToLead.body.answer.catalogRef === r77LeadId &&
      r77ToLead.body.answer.catalogType === "opportunity" &&
      r77ToLead.body.answer.status === "linked",
      r77ToLead.text.slice(0, 200));

    const r77Offer = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "offer-create", caseId: caseBId, side: "buyer",
        price: "500", currency: "USD", incoterm: "CIF", readyDays: 3, transitDays: 10,
        requestId: "stage-b-r77-offer" }) });
    const r77OfferId = String((r77Offer.body && r77Offer.body.id) || "");
    const r77Deal = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "deal-create", caseId: caseBId, offerId: r77OfferId,
        requestId: "stage-b-r77-deal" }) });
    const r77DealId = String((r77Deal.body && r77Deal.body.id) || "");
    ok("round 77: the buyer account makes a buyer-side offer and the deal on its own case",
      r77Offer.status === 200 && r77OfferId.indexOf("OFF-") === 0 &&
      r77Deal.status === 200 && r77DealId.indexOf("DEAL-") === 0,
      JSON.stringify([r77Offer.status, r77OfferId, r77Deal.status,
        r77DealId]).slice(0, 200));
    const r77SvcDeal = await askB("/api/services", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Stage B sea freight from the deal", destination: "Hamburg",
        currency: "USD", dealId: r77DealId }) });
    ok("round 77: the service request is referred from the deal and keeps the deal and the case",
      r77SvcDeal.status === 200 &&
      r77SvcDeal.body.request.dealId === r77DealId &&
      r77SvcDeal.body.request.requestId === caseBId &&
      r77SvcDeal.body.request.status === "draft" &&
      r77SvcDeal.body.request.repId === "",
      r77SvcDeal.text.slice(0, 220));
    const r77SvcOther = await askB("/api/services", { method: "POST", headers: c.headers,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Another account's deal service", destination: "Hamburg",
        currency: "USD", dealId: r77DealId }) });
    const r77SvcUnknown = await askB("/api/services", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "A missing deal service", destination: "Hamburg",
        currency: "USD", dealId: "DEAL-NOPE" }) });
    const r77SvcMismatch = await askB("/api/services", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "The wrong case service", destination: "Hamburg",
        currency: "USD", dealId: r77DealId, requestId: "REQ-NOPE" }) });
    ok("round 77: another account's deal is refused, an unknown deal is not found and another case is refused",
      r77SvcOther.status === 403 && r77SvcOther.body.permission === "records:own" &&
      r77SvcUnknown.status === 404 &&
      String(r77SvcUnknown.body.error).indexOf("unknown deal") === 0 &&
      r77SvcMismatch.status === 400 &&
      String(r77SvcMismatch.body.error).indexOf("belongs to another case") > 0,
      JSON.stringify([r77SvcOther.status, r77SvcUnknown.status,
        r77SvcMismatch.status]).slice(0, 200));
    const r77SvcId = String((r77SvcDeal.body && r77SvcDeal.body.request &&
      r77SvcDeal.body.request.id) || "");
    const r77SvcListB = await askB("/api/services", { headers: { cookie: b.cookie } });
    const r77SvcListC = await askB("/api/services", { headers: { cookie: c.cookie } });
    ok("round 77: the case and deal owner reads its referred service request, and another account reads none of it",
      r77SvcListB.status === 200 && (r77SvcListB.body.requests || []).some(function (one) {
        return one.id === r77SvcId && one.dealId === r77DealId &&
          one.requestId === caseBId;
      }) &&
      r77SvcListC.status === 200 && r77SvcListC.body.requests.length === 0,
      JSON.stringify([r77SvcListB.status, r77SvcListC.status,
        (r77SvcListC.body.requests || []).length]).slice(0, 160));

    /* ---- round 78: the one inbox and the allowed channels ---- */
    const r78NoSession = await askB("/api/inbox");
    ok("round 78: the inbox needs a session", r78NoSession.status === 401,
      "status " + r78NoSession.status);
    const r78BadSend = await askB("/api/message", { method: "POST", headers: b.headers,
      body: JSON.stringify({ fa: "کانال نامعتبر", en: "bad channel", chat: "stage-b-78",
        channel: "fax", requestId: "stage-b-78-badmsg" }) });
    const r78BadActionMsg = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "message-create", fa: "کانال نامعتبر",
        en: "bad channel", to: "desk", channel: "fax",
        requestId: "stage-b-78-bad-action-msg" }) });
    const r78BadAlert = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "alert-create", fa: "کانال نامعتبر",
        en: "bad channel", channel: "pigeon", requestId: "stage-b-78-bad-alert" }) });
    ok("round 78: a message or a notification on a channel outside the allowed list is refused with 400",
      r78BadSend.status === 400 && r78BadActionMsg.status === 400 &&
      r78BadAlert.status === 400 &&
      String(r78BadSend.body.error).indexOf("email, telegram, instagram") > 0 &&
      String(r78BadActionMsg.body.error).indexOf("email, telegram, instagram") > 0 &&
      String(r78BadAlert.body.error).indexOf("email, telegram, instagram") > 0,
      JSON.stringify([r78BadSend.status, r78BadActionMsg.status,
        r78BadAlert.status]).slice(0, 200));
    const r78Msg = await askB("/api/message", { method: "POST", headers: b.headers,
      body: JSON.stringify({ fa: "پیام صندوق", en: "Inbox message on whatsapp",
        buyer: "Stage B", chat: "stage-b-inbox", channel: "whatsapp",
        requestId: "stage-b-78-msg" }) });
    const r78MsgId = String((r78Msg.body && r78Msg.body.id) || "");
    const r78Alert = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "alert-create", fa: "اعلان صندوق",
        en: "Inbox notification on instagram", channel: "instagram",
        requestId: "stage-b-78-alert" }) });
    const r78AlertId = String((r78Alert.body && r78Alert.body.id) || "");
    const r78Ticket = await askB("/api/tickets", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "create", subject: "Stage B inbox ticket",
        message: "The inbox should carry this ticket" }) });
    const r78TicketId = String((r78Ticket.body && r78Ticket.body.ticket &&
      r78Ticket.body.ticket.id) || "");
    const r78Sup = await askB("/api/requests", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "supplier-add", id: caseBId,
        supplierId: "SUP-000001" }) });
    const r78Neg = await askB("/api/negotiations", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "open", requestId: caseBId,
        supplierId: "SUP-000001" }) });
    const r78NegId = String((r78Neg.body && r78Neg.body.negotiation &&
      r78Neg.body.negotiation.id) || "");
    const r78NegPost = await askB("/api/negotiations", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "post", id: r78NegId, side: "buyer",
        account: "@stageb_b", channel: "email", text: "Inbox negotiation message",
        requestId: "stage-b-78-neg" }) });
    ok("round 78: a message, a notification, a ticket and a negotiation are made on the allowed channels",
      r78Msg.status === 200 && r78MsgId.indexOf("MSG-") === 0 &&
      r78Alert.status === 200 && r78AlertId.indexOf("AL-") === 0 &&
      r78Alert.body.answer && r78Alert.body.answer.channel === "instagram" &&
      r78Ticket.status === 200 && r78TicketId.indexOf("TCK-") === 0 &&
      r78Sup.status === 200 && r78Neg.status === 200 &&
      r78NegId.indexOf("NEG-") === 0 && r78NegPost.status === 200,
      JSON.stringify([r78Msg.status, r78Alert.status, r78Ticket.status,
        r78Sup.status, r78Neg.status, r78NegPost.status]).slice(0, 240));
    const r78OwnerState = await askB("/api/state", { headers: { cookie: owner.cookie } });
    const r78OwnerData = (r78OwnerState.body && r78OwnerState.body.data) || {};
    const r78MsgRow = (r78OwnerData.messages || []).filter(function (one) {
      return one.id === r78MsgId;
    })[0] || {};
    const r78AlertRow = (r78OwnerData.alerts || []).filter(function (one) {
      return one.id === r78AlertId;
    })[0] || {};
    const r78OutRow = (r78OwnerData.outbox || []).filter(function (one) {
      return one.messageId === r78MsgId;
    })[0] || {};
    ok("round 78: the message, its outbox row and the notification keep the allowed channel they were sent on",
      r78OwnerState.status === 200 && r78MsgRow.channel === "whatsapp" &&
      r78OutRow.channel === "whatsapp" && r78AlertRow.channel === "instagram",
      JSON.stringify([r78MsgRow.channel, r78OutRow.channel, r78AlertRow.channel]));
    const r78InboxB = await askB("/api/inbox", { headers: { cookie: b.cookie } });
    const r78InboxC = await askB("/api/inbox", { headers: { cookie: c.cookie } });
    const r78InboxOwner = await askB("/api/inbox", { headers: { cookie: owner.cookie } });
    const r78InboxItems = (r78InboxB.body && r78InboxB.body.items) || [];
    const r78Found = function (list, kind, id) {
      return list.filter(function (one) { return one.kind === kind && one.id === id; })[0] || {};
    };
    ok("round 78: the inbox joins the account's ticket, message and negotiation thread with their channel and status",
      r78InboxB.status === 200 && r78InboxB.body.ok === true &&
      r78InboxB.body.channels.join(",") === "email,telegram,instagram,whatsapp,internal" &&
      r78InboxB.body.statuses.join(",") === "open,answered,closed,unread,read,held" &&
      r78Found(r78InboxItems, "ticket", r78TicketId).channel === "internal" &&
      r78Found(r78InboxItems, "ticket", r78TicketId).status === "open" &&
      r78Found(r78InboxItems, "message", r78MsgId).channel === "whatsapp" &&
      r78Found(r78InboxItems, "message", r78MsgId).status === "read" &&
      r78Found(r78InboxItems, "negotiation", r78NegId).channel === "email" &&
      r78Found(r78InboxItems, "negotiation", r78NegId).status === "open" &&
      r78InboxB.body.counts.tickets >= 1 &&
      r78InboxB.body.counts.messages >= 1 &&
      r78InboxB.body.counts.negotiations >= 1,
      r78InboxB.text.slice(0, 240));
    ok("round 78: another account's inbox holds none of those rows, and the owner reads them by records:all",
      r78InboxC.status === 200 && r78InboxC.body.ok === true &&
      (r78InboxC.body.items || []).every(function (one) {
        return one.id !== r78TicketId && one.id !== r78MsgId && one.id !== r78NegId;
      }) &&
      r78InboxOwner.status === 200 &&
      r78Found(r78InboxOwner.body.items || [], "ticket", r78TicketId).id === r78TicketId &&
      r78Found(r78InboxOwner.body.items || [], "message", r78MsgId).id === r78MsgId &&
      r78Found(r78InboxOwner.body.items || [], "negotiation", r78NegId).id === r78NegId,
      r78InboxC.text.slice(0, 200));
    const r78InboxWhats = await askB("/api/inbox?channel=whatsapp", { headers: { cookie: b.cookie } });
    const r78InboxEmail = await askB("/api/inbox?channel=email", { headers: { cookie: b.cookie } });
    const r78InboxInternal = await askB("/api/inbox?channel=internal", { headers: { cookie: b.cookie } });
    const r78InboxOpen = await askB("/api/inbox?status=open", { headers: { cookie: b.cookie } });
    const r78InboxBad = await askB("/api/inbox?channel=fax", { headers: { cookie: b.cookie } });
    const r78InboxBadStatus = await askB("/api/inbox?status=sleeping", { headers: { cookie: b.cookie } });
    ok("round 78: the inbox filters by channel and status and refuses a channel or status outside the lists",
      r78InboxWhats.status === 200 && r78InboxWhats.body.ok === true &&
      r78InboxWhats.body.items.length >= 1 &&
      r78InboxWhats.body.items.every(function (one) { return one.channel === "whatsapp"; }) &&
      r78InboxWhats.body.filters.channel === "whatsapp" &&
      r78InboxWhats.body.items.some(function (one) { return one.id === r78MsgId; }) &&
      r78InboxEmail.status === 200 && r78InboxEmail.body.items.length >= 1 &&
      r78InboxEmail.body.items.every(function (one) { return one.channel === "email"; }) &&
      r78InboxEmail.body.items.some(function (one) { return one.id === r78NegId; }) &&
      r78InboxInternal.status === 200 &&
      r78InboxInternal.body.items.some(function (one) { return one.id === r78TicketId; }) &&
      r78InboxInternal.body.items.every(function (one) { return one.channel === "internal"; }) &&
      r78InboxOpen.status === 200 &&
      r78InboxOpen.body.items.every(function (one) { return one.status === "open"; }) &&
      r78InboxOpen.body.items.some(function (one) { return one.id === r78TicketId; }) &&
      r78InboxBad.status === 400 && r78InboxBadStatus.status === 400 &&
      String(r78InboxBad.body.error).indexOf("email, telegram, instagram") > 0 &&
      String(r78InboxBadStatus.body.error).indexOf("open, answered, closed") > 0,
      JSON.stringify([r78InboxWhats.status, r78InboxEmail.status,
        r78InboxInternal.status, r78InboxOpen.status, r78InboxBad.status,
        r78InboxBadStatus.status]).slice(0, 240));
    const r78Close = await askB("/api/tickets", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "close", id: r78TicketId,
        reason: "checked in the inbox" }) });
    const r78InboxClosed = await askB("/api/inbox?status=closed", { headers: { cookie: b.cookie } });
    ok("round 78: a closed ticket moves from the open filter to the closed one and keeps its channel",
      r78Close.status === 200 && r78InboxClosed.status === 200 &&
      r78InboxClosed.body.items.some(function (one) {
        return one.kind === "ticket" && one.id === r78TicketId &&
          one.status === "closed" && one.channel === "internal";
      }) &&
      r78InboxClosed.body.items.every(function (one) { return one.status === "closed"; }),
      r78InboxClosed.text.slice(0, 200));

    /* ---- round 79: the case tools (search, match, translate and contract on
       one caseId), the anonymous analytics and the status view of the
       representatives and the introductions ---- */
    const r79NoSession = await askB("/api/tools?case=" + encodeURIComponent(caseBId));
    const r79NoAna = await askB("/api/analytics");
    const r79NoRep = await askB("/api/rep-status");
    ok("round 79: the tools, the analytics and the rep status need a session",
      r79NoSession.status === 401 && r79NoAna.status === 401 && r79NoRep.status === 401,
      JSON.stringify([r79NoSession.status, r79NoAna.status, r79NoRep.status]));
    const r79OpenNoCase = await askB("/api/tools", { headers: { cookie: b.cookie } });
    const r79OpenUnknown = await askB("/api/tools?case=REQ-NOPE",
      { headers: { cookie: b.cookie } });
    const r79OpenOther = await askB("/api/tools?case=" + encodeURIComponent(caseBId),
      { headers: { cookie: c.cookie } });
    const r79Open = await askB("/api/tools?case=" + encodeURIComponent(caseBId),
      { headers: { cookie: b.cookie } });
    ok("round 79: the tools open on the account's own case and refuse a missing, unknown or another account's case",
      r79OpenNoCase.status === 400 && r79OpenUnknown.status === 404 &&
      r79OpenOther.status === 403 && r79Open.status === 200 &&
      r79Open.body.ok === true && r79Open.body.caseId === caseBId &&
      r79Open.body.tools.join(",") === "search,match,translate,contract" &&
      r79Open.body.scope === "own" && r79Open.body.may.contract === true &&
      r79Open.body.case.product === "Pistachio kernels",
      JSON.stringify([r79OpenNoCase.status, r79OpenUnknown.status,
        r79OpenOther.status, r79Open.status]).slice(0, 200));
    const r79BadTool = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "call",
        requestId: "stage-b-79-badtool" }) });
    const r79SearchOther = await askB("/api/tools", { method: "POST", headers: c.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "search",
        requestId: "stage-b-79-othersearch" }) });
    const r79Search = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "search", q: "Pistachio kernels",
        requestId: "stage-b-79-search" }) });
    const r79Match = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "match",
        requestId: "stage-b-79-match" }) });
    const r79BadLang = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "translate", text: "سلام",
        from: "de", requestId: "stage-b-79-badlang" }) });
    const r79Translate = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "translate",
        text: "سلام قرارداد", requestId: "stage-b-79-translate" }) });
    ok("round 79: the search, the match and the translation run on the case, with the written reasons and the glossary",
      r79BadTool.status === 400 && r79SearchOther.status === 403 &&
      r79Search.status === 200 && r79Search.body.ok === true &&
      r79Search.body.tool === "search" && r79Search.body.caseId === caseBId &&
      r79Search.body.hits.some(function (one) {
        return one.kind === "supplier" && one.supplierId === capId && one.score === 1;
      }) &&
      r79Search.body.hits.some(function (one) {
        return one.kind === "product" && one.score === 0.5;
      }) &&
      r79Match.status === 200 && r79Match.body.ok === true &&
      r79Match.body.tool === "match" &&
      r79Match.body.candidates.some(function (one) {
        return one.supplierId === capId && one.score >= 40 && one.reasons.length >= 1;
      }) &&
      r79BadLang.status === 400 &&
      r79Translate.status === 200 && r79Translate.body.ok === true &&
      r79Translate.body.translated === "hello contract" &&
      r79Translate.body.terms === 2 && r79Translate.body.method === "glossary",
      JSON.stringify([r79BadTool.status, r79SearchOther.status, r79Search.status,
        r79Search.body && (r79Search.body.hits || []).length, r79Match.status,
        r79Translate.status, r79Translate.body && r79Translate.body.translated]).slice(0, 240));
    const r79CaseNoSup = await askB("/api/requests", { method: "POST", headers: b.headers,
      body: JSON.stringify({ product: "Walnuts", qty: "3 tons", path: "export" }) });
    const r79CaseNoSupId = String((r79CaseNoSup.body && r79CaseNoSup.body.id) || "");
    const r79NoSup = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: r79CaseNoSupId, tool: "contract",
        requestId: "stage-b-79-nosup" }) });
    const r79WrongSup = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "contract",
        supplierId: "SUP-000009", requestId: "stage-b-79-wrongsup" }) });
    const r79Contract = await askB("/api/tools", { method: "POST", headers: b.headers,
      body: JSON.stringify({ caseId: caseBId, tool: "contract",
        supplierId: "SUP-000001", requestId: "stage-b-79-contract" }) });
    const r79ContractId = String((r79Contract.body && r79Contract.body.contract &&
      r79Contract.body.contract.id) || "");
    ok("round 79: the contract tool makes one draft on the case, and refuses a case without a supplier or a supplier not on it",
      r79CaseNoSup.status === 200 && Boolean(r79CaseNoSupId) &&
      r79NoSup.status === 400 && r79WrongSup.status === 404 &&
      r79Contract.status === 200 && r79Contract.body.ok === true &&
      r79Contract.body.tool === "contract" &&
      r79ContractId.indexOf("CTR-") === 0 &&
      r79Contract.body.contract.requestId === caseBId &&
      r79Contract.body.contract.supplierId === "SUP-000001" &&
      r79Contract.body.contract.status === "draft",
      JSON.stringify([r79NoSup.status, r79WrongSup.status, r79Contract.status,
        r79ContractId]).slice(0, 200));
    const r79Audit = await askB("/api/audit?limit=80",
      { headers: { cookie: owner.cookie } });
    const r79Trail = (r79Audit.body && r79Audit.body.trail) || [];
    const r79ToolLines = r79Trail.filter(function (one) {
      return one && one.action === "case.tool" && one.recordId === caseBId;
    });
    ok("round 79: every tool run on the case is in the audit trail, and another account's refused run wrote none",
      r79Audit.status === 200 && r79ToolLines.length >= 4 &&
      r79ToolLines.every(function (one) { return one.source === "tools"; }) &&
      r79ToolLines.some(function (one) {
        return one.note && one.note.indexOf("search") >= 0;
      }) &&
      r79ToolLines.some(function (one) {
        return one.note && one.note.indexOf("contract") >= 0;
      }) &&
      r79Trail.some(function (one) {
        return one && one.action === "contract.create" && one.recordId === r79ContractId;
      }) &&
      r79Trail.filter(function (one) {
        return one && one.action === "case.tool" && one.actor === c.id;
      }).length === 0,
      JSON.stringify([r79Audit.status, r79ToolLines.length, r79Trail.length]).slice(0, 160));

    const r79Listing = await askB("/api/listings", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "create", product: "Stage B analytics shells",
        country: "OM", category: "Nuts", path: "export", moq: "5 t", unit: "t",
        description: "Stage B analytics listing" }) });
    const r79ListingId = String((r79Listing.body && r79Listing.body.listing &&
      r79Listing.body.listing.id) || "");
    const r79Publish = await askB("/api/listings", { method: "POST", headers: b.headers,
      body: JSON.stringify({ action: "publish", id: r79ListingId }) });
    const r79View = await askB("/api/listings?id=" + encodeURIComponent(r79ListingId),
      { headers: { cookie: c.cookie } });
    const r79Inquire = await askB("/api/listings", { method: "POST", headers: c.headers,
      body: JSON.stringify({ action: "inquire", id: r79ListingId,
        text: "Stage B analytics inquiry", requestId: "stage-b-79-inquire" }) });
    const r79Market = await askB("/api/markets", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "add", country: "OM", path: "export",
        currency: "USD", name: "Oman export" }) });
    const r79AnaBad = await askB("/api/analytics?path=space",
      { headers: { cookie: b.cookie } });
    const r79Ana = await askB("/api/analytics?country=OM&product=" +
      encodeURIComponent("Stage B analytics shells") + "&path=export",
      { headers: { cookie: b.cookie } });
    ok("round 79: the analytics count the published listing's views and inquiries, the cases and the market with no identity",
      r79Listing.status === 200 && Boolean(r79ListingId) && r79Publish.status === 200 &&
      r79View.status === 200 && r79Inquire.status === 200 && r79Market.status === 200 &&
      r79AnaBad.status === 400 &&
      r79Ana.status === 200 && r79Ana.body.ok === true &&
      r79Ana.body.anonymous === true &&
      r79Ana.body.groupBy.join(",") === "country,product,path" &&
      r79Ana.body.total.listings === 1 && r79Ana.body.total.views === 1 &&
      r79Ana.body.total.inquiries === 1 && r79Ana.body.total.requests === 0 &&
      r79Ana.body.rows.length === 1 && r79Ana.body.rows[0].country === "OM" &&
      r79Ana.body.rows[0].product === "stage b analytics shells" &&
      r79Ana.body.rows[0].listings === 1 && r79Ana.body.rows[0].views === 1 &&
      r79Ana.body.rows[0].inquiries === 1 &&
      r79Ana.body.markets.length === 1 && r79Ana.body.markets[0].country === "OM" &&
      r79Ana.body.markets[0].path === "export" &&
      r79Ana.body.markets[0].active === true &&
      r79Ana.body.markets[0].listings === 1 && r79Ana.body.markets[0].views === 1 &&
      r79Ana.body.markets[0].inquiries === 1 &&
      r79Ana.text.indexOf(r79ListingId) === -1 &&
      r79Ana.text.indexOf("ownerId") === -1 && r79Ana.text.indexOf("supplierId") === -1 &&
      r79Ana.text.indexOf("buyerId") === -1 && r79Ana.text.indexOf("accountId") === -1,
      JSON.stringify([r79Listing.status, r79Publish.status, r79View.status,
        r79Inquire.status, r79Market.status, r79Ana.status,
        r79Ana.body && r79Ana.body.total]).slice(0, 260));

    const r79RepCreate = await askB("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Stage B Rep Seventy Nine",
        email: "stageb.rep79@example.com", country: "AE", region: "Gulf" }) });
    const r79RepId = String((r79RepCreate.body && r79RepCreate.body.representative &&
      r79RepCreate.body.representative.id) || "");
    for (const r79Step of ["under_review", "approved", "active"]) {
      await askB("/api/reps", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "status", id: r79RepId, status: r79Step }) });
    }
    const r79RepStatusOwner = await askB("/api/rep-status",
      { headers: { cookie: owner.cookie } });
    ok("round 79: the owner reads the network by status and the introductions through the status view",
      r79RepCreate.status === 200 && r79RepId.indexOf("REP-") === 0 &&
      r79RepStatusOwner.status === 200 && r79RepStatusOwner.body.ok === true &&
      r79RepStatusOwner.body.scope === "all" &&
      r79RepStatusOwner.body.network.total >= 1 &&
      r79RepStatusOwner.body.network.active >= 1 &&
      r79RepStatusOwner.body.representatives.some(function (one) {
        return one.id === r79RepId && one.status === "active" && one.active === true;
      }) &&
      Array.isArray(r79RepStatusOwner.body.introductions) &&
      r79RepStatusOwner.body.introductionsBy.total === 0,
      JSON.stringify([r79RepCreate.status, r79RepStatusOwner.status,
        r79RepStatusOwner.body && r79RepStatusOwner.body.network]).slice(0, 220));
    const r79RepInvite = await askB("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Stage B Rep Account",
        email: "stageb.rep79.acct@example.com", role: "sales", repId: r79RepId }) });
    const r79RepToken = String((r79RepInvite.body && r79RepInvite.body.token) || "");
    await askB("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: r79RepToken, password: "stage-b-pass-9" }) });
    const r79RepSign = await askB("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "stageb.rep79.acct@example.com",
        password: "stage-b-pass-9" }) });
    const r79RepCookie = String(r79RepSign.headers.get("set-cookie") || "").split(";")[0];
    const r79RepStatusOwn = await askB("/api/rep-status",
      { headers: { cookie: r79RepCookie } });
    const r79RepStatusC = await askB("/api/rep-status", { headers: { cookie: c.cookie } });
    const r79RepStatusA = await askB("/api/rep-status", { headers: { cookie: a.cookie } });
    ok("round 79: a representative reads its own record only and another account with no rep is refused",
      r79RepInvite.status === 200 && r79RepSign.status === 200 &&
      r79RepStatusOwn.status === 200 && r79RepStatusOwn.body.ok === true &&
      r79RepStatusOwn.body.scope === "own" &&
      r79RepStatusOwn.body.network.total === 1 &&
      r79RepStatusOwn.body.representatives.length === 1 &&
      r79RepStatusOwn.body.representatives[0].id === r79RepId &&
      r79RepStatusC.status === 403 && r79RepStatusA.status === 403,
      JSON.stringify([r79RepInvite.status, r79RepSign.status, r79RepStatusOwn.status,
        r79RepStatusOwn.body && r79RepStatusOwn.body.network,
        r79RepStatusC.status, r79RepStatusA.status]).slice(0, 240));
    const r79RepSuspend = await askB("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "status", id: r79RepId, status: "suspended",
        reason: "round 79 scope test" }) });
    const r79RepStatusSusp = await askB("/api/rep-status",
      { headers: { cookie: r79RepCookie } });
    ok("round 79: a suspended representative reads nothing of the network and its record is withheld",
      r79RepSuspend.status === 200 && r79RepStatusSusp.status === 200 &&
      r79RepStatusSusp.body.network.total === 0 &&
      r79RepStatusSusp.body.representatives.length === 0 &&
      Array.isArray(r79RepStatusSusp.body.withheld) &&
      r79RepStatusSusp.body.withheld.length >= 1,
      JSON.stringify([r79RepSuspend.status, r79RepStatusSusp.status,
        r79RepStatusSusp.body && r79RepStatusSusp.body.network,
        r79RepStatusSusp.body && r79RepStatusSusp.body.withheld]).slice(0, 240));

    /* ---- B8: the duplicate check across the entities ---- */
    const partyD = await askB("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Stage B Dedupe Co",
        country: "DE" }) });
    const dedupePartyId = String((partyD.body && partyD.body.party && partyD.body.party.id) || "");
    const buyerD = await askB("/api/action", { method: "POST", headers: owner,
      body: JSON.stringify({ type: "buyer-create", company: "Stage B Dedupe Co Ltd",
        country: "Germany", requestId: "stage-b-dedupe-buyer" }) });
    const dedupeOut = await askB("/api/dedupe", { headers: { cookie: owner.cookie } });
    ok("the duplicate check reports a company and its buyer row as one group with their ids",
      partyD.status === 200 && buyerD.status === 200 && dedupeOut.status === 200 &&
      (dedupeOut.body.groups || []).some(function (one) {
        return one.ids.indexOf(dedupePartyId) >= 0 &&
          one.ids.indexOf(String(buyerD.body.id || "")) >= 0;
      }), dedupeOut.text.slice(0, 200));
    ok("a supplier account reads no duplicate check over HTTP",
      (await askB("/api/dedupe", { headers: { cookie: a.cookie } })).status === 403);
    ok("the duplicate check needs a session", (await askB("/api/dedupe")).status === 401);

    /* ---- B9: the company 360 view, scoped to the caller ---- */
    const party360 = await askB("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "buyer", company: "Stage B 360 Co",
        country: "DE", contact: { name: "Stage B Contact", email: "stage.b.360@example.com" } }) });
    const party360Id = String((party360.body && party360.body.party &&
      party360.body.party.id) || "");
    const bBuyer360 = await askB("/api/action", { method: "POST", headers: b.headers,
      body: JSON.stringify({ type: "buyer-create", company: "Stage B 360 Co",
        country: "Germany", requestId: "stage-b-360-buyer-b" }) });
    const bCase360 = await askB("/api/requests", { method: "POST", headers: b.headers,
      body: JSON.stringify({ product: "Saffron", qty: 10, path: "domestic",
        buyerId: String((bBuyer360.body && bBuyer360.body.id) || ""),
        destCountry: "DE" }) });
    const cBuyer360 = await askB("/api/action", { method: "POST", headers: c.headers,
      body: JSON.stringify({ type: "buyer-create", company: "Stage B 360 Co",
        country: "Germany", requestId: "stage-b-360-buyer-c" }) });
    const cCase360 = await askB("/api/requests", { method: "POST", headers: c.headers,
      body: JSON.stringify({ product: "Dates", qty: 40, path: "import",
        buyerId: String((cBuyer360.body && cBuyer360.body.id) || ""),
        destCountry: "DE" }) });
    const ownerView = await askB("/api/company?id=" + encodeURIComponent(party360Id),
      { headers: { cookie: owner.cookie } });
    const ownerCaseIds = ((ownerView.body && ownerView.body.requests) || []).map(function (one) {
      return one.id;
    });
    ok("the owner's 360 view shows the company's whole relationship",
      party360.status === 200 && ownerView.status === 200 &&
      ownerCaseIds.indexOf(bCase360.body.id) >= 0 &&
      ownerCaseIds.indexOf(cCase360.body.id) >= 0 &&
      String(ownerView.text).indexOf("stage.b.360@example.com") >= 0,
      ownerView.text.slice(0, 220));
    const bView = await askB("/api/company?id=" + encodeURIComponent(party360Id),
      { headers: { cookie: b.cookie } });
    const bCaseIds = ((bView.body && bView.body.requests) || []).map(function (one) {
      return one.id;
    });
    ok("the scoped account reads only its own case in the 360 view",
      bView.status === 200 && bCaseIds.indexOf(bCase360.body.id) >= 0 &&
      bCaseIds.indexOf(cCase360.body.id) === -1 &&
      bView.body.company && bView.body.company.contact === null &&
      String(bView.text).indexOf("stage.b.360@example.com") === -1,
      bView.text.slice(0, 240));
    ok("a supplier account reads no company 360 view",
      (await askB("/api/company?id=" + encodeURIComponent(party360Id),
        { headers: { cookie: a.cookie } })).status === 403);
    ok("the 360 view names a missing or unknown company",
      (await askB("/api/company", { headers: { cookie: owner.cookie } })).status === 400 &&
      (await askB("/api/company?id=BUY-NOT-THERE",
        { headers: { cookie: owner.cookie } })).status === 404);
    ok("the 360 view needs a session", (await askB("/api/company?id=" +
      encodeURIComponent(party360Id))).status === 401);
    const companyPage = await askB("/irx-company.html");
    ok("the company page is served to a visitor and reads its route",
      companyPage.status === 200 && companyPage.text.indexOf("/api/company") >= 0 &&
      companyPage.text.indexOf("viewport") >= 0);
  } catch (err) {
    ok("the Stage B HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The second factor, the read-only role and the outbox, over HTTP: a preview with
   no database, so nothing here is a database test. A password alone is not a
   sign-in once OWNER_MFA_SECRET is set; the read key reads and cannot write; a
   message with a recipient becomes one outbox row, and the relay says it is waiting
   instead of claiming a delivery it did not make. */
async function securityTest() {
  const port = 8103;
  const base = "http://127.0.0.1:" + port;
  /* RFC 6238's own secret, so the code can be computed here as the app would. */
  const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const READ = "build-check-read-key-not-a-real-one";
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: SECRET,
    IRX_READ_KEY: READ,
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askS(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askS("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the security server starts", false, log); return; }

    const health = await askS("/api/health");
    ok("a process with no database says the outbox is not durable there",
      Boolean(health.body && health.body.outbox) && health.body.outbox.durable === false,
      health.text.slice(0, 160));

    /* ---- the password alone is not a sign-in ---- */
    const passwordOnly = await askS("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    ok("a password alone is refused once a second factor is set",
      passwordOnly.status === 401 && passwordOnly.body && passwordOnly.body.mfa === true,
      "status " + passwordOnly.status + " " + passwordOnly.text.slice(0, 120));

    const wrongCode = await askS("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD, code: "000000" })
    });
    ok("a wrong code is refused", wrongCode.status === 401,
      "status " + wrongCode.status + " " + wrongCode.text.slice(0, 120));

    const login = await askS("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD, code: mfa.code(SECRET, Date.now()) })
    });
    const cookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    ok("the password with the code signs the owner in",
      login.status === 200 && cookie.indexOf("irx_session=") === 0 &&
      login.body && login.body.role === "owner" && login.body.mfa === true,
      "status " + login.status + " " + login.text.slice(0, 140));

    const me = await askS("/api/auth/me", { headers: { cookie: cookie } });
    ok("the session says which role it carries and that a code was given",
      me.status === 200 && me.body && me.body.role === "owner" && me.body.mfa === true &&
      Array.isArray(me.body.rights) && me.body.rights.indexOf("records:write") >= 0,
      me.text.slice(0, 180));
    const meVisitor = await askS("/api/auth/me");
    ok("a visitor is told a second factor is set and is given no rights",
      meVisitor.status === 200 && meVisitor.body && meVisitor.body.mfa === true &&
      meVisitor.body.role === "" && meVisitor.body.rights.length === 0,
      meVisitor.text.slice(0, 160));

    const noSidCookie = require("../server/auth.js").cookieHeader({ headers: {} },
      { role: "owner", mfa: true, user: "owner" }).split(";")[0];
    const noSidState = await askS("/api/state", { headers: { cookie: noSidCookie } });
    ok("a signed legacy cookie without a session id is refused", noSidState.status === 401,
      "status " + noSidState.status);

    /* ---- the read key reads, and cannot write ---- */
    const readState = await askS("/api/state", { headers: { "x-irx-read-key": READ } });
    ok("the read key reads the document", readState.status === 200, "status " + readState.status);
    const readReport = await askS("/api/report", { headers: { "x-irx-read-key": READ } });
    ok("the read key reads the report", readReport.status === 200, "status " + readReport.status);
    const readAudit = await askS("/api/audit", { headers: { "x-irx-read-key": READ } });
    ok("the read key reads the audit trail", readAudit.status === 200, "status " + readAudit.status);
    const readWrite = await askS("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-read-key": READ, "x-irx-csrf": "1" },
      body: JSON.stringify({ type: "buyer-advance", id: "BUY-000001" })
    });
    ok("the read key cannot change a record", readWrite.status === 401,
      "status " + readWrite.status);
    const noKey = await askS("/api/state");
    ok("a caller with no session and no key is refused the document", noKey.status === 401,
      "status " + noKey.status);
    const wrongKey = await askS("/api/state", { headers: { "x-irx-read-key": "not-the-key" } });
    ok("a wrong read key is not a reader", wrongKey.status === 401, "status " + wrongKey.status);

    /* ---- decision 01: the full backup is the owner's alone and asks for a
       fresh password and 6-digit code on every download ---- */
    const backupAnon = await askS("/api/backup");
    ok("the backup without a session is 401 with its own code",
      backupAnon.status === 401 && backupAnon.body &&
      backupAnon.body.code === "backup_login_required",
      "status " + backupAnon.status + " " + backupAnon.text.slice(0, 120));
    const backupReadKey = await askS("/api/backup", { headers: { "x-irx-read-key": READ } });
    ok("the read key alone is not the owner for the backup",
      backupReadKey.status === 401 && backupReadKey.body &&
      backupReadKey.body.code === "backup_login_required",
      "status " + backupReadKey.status + " " + backupReadKey.text.slice(0, 120));
    const backupOldSession = await askS("/api/backup", { headers: { cookie: cookie } });
    ok("the signed-in session alone is refused until the password and code are entered",
      backupOldSession.status === 401 && backupOldSession.body &&
      backupOldSession.body.code === "backup_reauth_required",
      "status " + backupOldSession.status + " " + backupOldSession.text.slice(0, 140));
    const backupWrongPass = await askS("/api/backup", { headers: {
      cookie: cookie, "x-irx-reauth-password": "wrong-owner-password",
      "x-irx-reauth-code": mfa.code(SECRET, Date.now()) } });
    ok("a backup with a wrong owner password is refused",
      backupWrongPass.status === 401 && backupWrongPass.body &&
      backupWrongPass.body.code === "backup_reauth_failed",
      "status " + backupWrongPass.status + " " + backupWrongPass.text.slice(0, 120));
    const backupWrongCode = await askS("/api/backup", { headers: {
      cookie: cookie, "x-irx-reauth-password": PASSWORD,
      "x-irx-reauth-code": "000000" } });
    ok("a backup with a wrong code is refused",
      backupWrongCode.status === 401 && backupWrongCode.body &&
      backupWrongCode.body.code === "backup_reauth_failed",
      "status " + backupWrongCode.status + " " + backupWrongCode.text.slice(0, 120));
    const backupReauthed = await askS("/api/backup", { headers: {
      cookie: cookie, "x-irx-reauth-password": PASSWORD,
      "x-irx-reauth-code": mfa.code(SECRET, Date.now()) } });
    ok("the owner's fresh password and code pass and reach the signing-key refusal",
      backupReauthed.status === 409 && backupReauthed.body &&
      backupReauthed.body.code === "backup_signing_key" &&
      backupReauthed.text.indexOf("BACKUP_SIGNING_KEY") >= 0,
      "status " + backupReauthed.status + " " + backupReauthed.text.slice(0, 160));

    /* ---- the outbox: one message, one row, and no delivery claimed ---- */
    const before = await askS("/api/state", { headers: { cookie: cookie } });
    const messagesBefore = ((before.body.data || {}).messages || []).length;
    const write = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
    const sent = await askS("/api/message", {
      method: "POST", headers: write,
      body: JSON.stringify({ fa: "سلام", en: "hello from the build", chat: "12345",
        requestId: "build-send-1" })
    });
    ok("a message with a recipient is accepted and queued",
      sent.status === 200 && sent.body && sent.body.ok === true && sent.body.queued === true &&
      String(sent.body.outbox || "").indexOf("OUT-") === 0,
      "status " + sent.status + " " + sent.text.slice(0, 160));

    const again = await askS("/api/message", {
      method: "POST", headers: write,
      body: JSON.stringify({ fa: "سلام", en: "hello from the build", chat: "12345",
        requestId: "build-send-1" })
    });
    ok("the same request twice writes nothing and says so",
      again.status === 200 && again.body && again.body.repeated === true,
      "status " + again.status + " " + again.text.slice(0, 140));

    const box = await askS("/api/outbox", { headers: { cookie: cookie } });
    ok("the owner reads one waiting row",
      box.status === 200 && box.body && box.body.rows.length === 1 &&
      box.body.rows[0].status === "queued" && box.body.rows[0].channel === "telegram",
      "status " + box.status + " " + box.text.slice(0, 180));
    ok("the outbox says it is not durable without a database",
      box.body && box.body.durable === false && box.body.stats.queued === 1,
      box.text.slice(0, 160));

    const relay = await askS("/api/outbox/relay", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: "{}"
    });
    ok("the relay says it is waiting when no channel is set, and claims nothing",
      relay.status === 200 && relay.body && relay.body.sent === 0 &&
      relay.body.waiting === 1,
      "status " + relay.status + " " + relay.text.slice(0, 180));

    const after = await askS("/api/outbox", { headers: { cookie: cookie } });
    ok("the waiting message keeps its place and its count",
      after.body && after.body.rows[0].status === "queued" && after.body.rows[0].attempts === 0,
      after.text.slice(0, 180));
    const boxAnon = await askS("/api/outbox");
    ok("the outbox is not readable without a session", boxAnon.status === 401,
      "status " + boxAnon.status);
    const queueAnon = await askS("/api/outbox", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ action: "test" })
    });
    ok("a test row cannot be queued without a session", queueAnon.status === 401,
      "status " + queueAnon.status);
    const relayRead = await askS("/api/outbox/relay", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-read-key": READ, "x-irx-csrf": "1" },
      body: "{}"
    });
    ok("the read key cannot run the relay", relayRead.status === 401,
      "status " + relayRead.status);

    /* The restart proof needs the process start: a changed value says it was replaced. */
    const started = await askS("/api/health");
    ok("health names when this process started", started.body && typeof started.body.started === "string" &&
      started.body.started.length >= 20, started.text.slice(0, 120));

    const stillOne = await askS("/api/state", { headers: { cookie: cookie } });
    ok("the two sends left one new message and one outbox row in the document",
      ((stillOne.body.data.messages || []).length) === messagesBefore + 1 &&
      (stillOne.body.data.outbox || []).length === 1,
      "messages " + ((stillOne.body.data.messages || []).length) + " from " + messagesBefore +
        ", outbox " + ((stillOne.body.data.outbox || []).length));
  } catch (err) {
    ok("the security HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Accounts over HTTP, on a real server with no database: the owner invites a person,
   the person sets a password and proves an authenticator (the role needs one), the
   account signs in with its own password and its own code, its session carries its
   role, the permission table refuses it what its role may not do, and ending its
   sessions ends the access at once. No database is opened, so nothing here is a
   database test; that is said rather than claimed. */
async function identityTest() {
  const port = 8104;
  const base = "http://127.0.0.1:" + port;
  const OWNER_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: OWNER_SECRET,
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askI(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askI("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the identity server starts", false, log); return; }

    const health = await askI("/api/health");
    ok("a process with no database says the accounts are in it only",
      health.body && health.body.storage === "memory", health.text.slice(0, 120));

    /* ---- the owner signs in, and is an account like everybody else ---- */
    const owner = await askI("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD,
        code: mfa.code(OWNER_SECRET, Date.now()) })
    });
    const ownerCookie = String(owner.headers.get("set-cookie") || "").split(";")[0];
    ok("the owner signs in with a password and a code, and gets a session",
      owner.status === 200 && ownerCookie.indexOf("irx_session=") === 0 &&
      owner.body && owner.body.role === "owner" && String(owner.body.session || "").length > 8,
      "status " + owner.status + " " + owner.text.slice(0, 140));

    const list = await askI("/api/accounts", { headers: { cookie: ownerCookie } });
    ok("the owner reads the accounts, and the owner is one of them",
      list.status === 200 && list.body && list.body.accounts.length === 1 &&
      list.body.accounts[0].role === "owner" &&
      list.body.accounts[0].email === "owner@example.com",
      "status " + list.status + " " + list.text.slice(0, 200));
    ok("a visitor cannot read the accounts",
      (await askI("/api/accounts")).status === 401, "status 401 expected");

    /* ---- the owner invites a person whose role needs a second factor ---- */
    const ownerWrite = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerCookie };
    const invited = await askI("/api/accounts", { method: "POST", headers: ownerWrite,
      body: JSON.stringify({ action: "invite", name: "Sara Ahmadi",
        email: "sara@example.com", role: "manager" }) });
    const token = invited.body && invited.body.token;
    ok("the owner invites a manager, and gets one single-use invitation",
      invited.status === 200 && String(token).length >= 32 &&
      invited.body.account.pending === true,
      "status " + invited.status + " " + invited.text.slice(0, 140));

    const weak = await askI("/api/accounts/accept", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "short" }) });
    ok("the invited person's short password is refused", weak.status === 400,
      "status " + weak.status);

    const first = await askI("/api/accounts/accept", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "copper-kettle-9" }) });
    ok("a manager's invitation answers with an authenticator secret, not an account",
      first.status === 428 && first.body && first.body.step === "mfa" &&
      String(first.body.secret).length >= 10, "status " + first.status);
    const secret = first.body && first.body.secret;

    const wrongCode = await askI("/api/accounts/accept", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "copper-kettle-9",
        mfaSecret: secret, code: "000000" }) });
    ok("a wrong code does not activate the account", wrongCode.status === 401,
      "status " + wrongCode.status);

    const done = await askI("/api/accounts/accept", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token, password: "copper-kettle-9",
        mfaSecret: secret, code: mfa.code(secret, Date.now()) }) });
    ok("the account is active once its own authenticator is proved",
      done.status === 200 && done.body && done.body.account.active === true &&
      done.body.account.mfa === true, "status " + done.status + " " + done.text.slice(0, 140));
    ok("an invitation cannot be used twice",
      (await askI("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token, password: "copper-kettle-9" }) })).status === 404);

    /* ---- the person signs in with their own password and their own code ---- */
    const alone = await askI("/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "sara@example.com", password: "copper-kettle-9" }) });
    ok("a manager's password alone is not a sign-in",
      alone.status === 401 && alone.body && alone.body.mfa === true,
      "status " + alone.status + " " + alone.text.slice(0, 120));

    const mine = await askI("/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "sara@example.com", password: "copper-kettle-9",
        code: mfa.code(secret, Date.now()) }) });
    const saraCookie = String(mine.headers.get("set-cookie") || "").split(";")[0];
    ok("the account signs in with its own password and its own code, as a manager",
      mine.status === 200 && mine.body && mine.body.role === "manager" &&
      mine.body.mfa === true && saraCookie.indexOf("irx_session=") === 0,
      "status " + mine.status + " " + mine.text.slice(0, 160));

    const me = await askI("/api/auth/me", { headers: { cookie: saraCookie } });
    ok("the session says the manager's role and that a code was given",
      me.status === 200 && me.body && me.body.role === "manager" && me.body.mfa === true &&
      me.body.user === "Sara Ahmadi", me.text.slice(0, 200));
    const managerBackup = await askI("/api/backup", { headers: { cookie: saraCookie } });
    ok("a manager session is refused the owner-only backup",
      managerBackup.status === 403 && managerBackup.body &&
      managerBackup.body.code === "backup_owner_only",
      "status " + managerBackup.status + " " + managerBackup.text.slice(0, 120));
    const ownerBackupNoCode = await askI("/api/backup", { headers: { cookie: ownerCookie } });
    ok("the owner's old session alone does not download a backup",
      ownerBackupNoCode.status === 401 && ownerBackupNoCode.body &&
      ownerBackupNoCode.body.code === "backup_reauth_required",
      "status " + ownerBackupNoCode.status + " " + ownerBackupNoCode.text.slice(0, 120));
    const ownerBackup = await askI("/api/backup", { headers: {
      cookie: ownerCookie, "x-irx-reauth-password": PASSWORD,
      "x-irx-reauth-code": mfa.code(OWNER_SECRET, Date.now()) } });
    ok("the owner re-enters the password and code and then reaches the signing-key refusal",
      ownerBackup.status === 409 && ownerBackup.body &&
      ownerBackup.body.code === "backup_signing_key",
      "status " + ownerBackup.status + " " + ownerBackup.text.slice(0, 140));
    ok("the manager's role carries its rights, from the one table",
      me.body && me.body.rights.indexOf("records:write") >= 0 &&
      me.body.rights.indexOf("account:write") === -1,
      String(me.body && me.body.rights));

    /* ---- the permission table, on a real session of a real role ---- */
    const managerState = await askI("/api/state", { headers: { cookie: saraCookie } });
    ok("the manager reads the records it is responsible for", managerState.status === 200,
      "status " + managerState.status);
    const managerAccounts = await askI("/api/accounts", { headers: { cookie: saraCookie } });
    ok("the manager reads the account list but cannot change it",
      managerAccounts.status === 200 &&
      (await askI("/api/accounts", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: saraCookie },
        body: JSON.stringify({ action: "active", id: "USR-OWNER", active: false }) })).status === 403,
      "status " + managerAccounts.status);

    /* The other two roles that need a second factor: finance and compliance
       activate with their own authenticator and sign in with password and code. */
    for (const one of [
      { role: "finance", name: "Neda Finance", email: "neda@example.com",
        password: "cedar-ledger-9", right: "cost:verify", denied: "account:write" },
      { role: "compliance", name: "Kian Compliance", email: "kian@example.com",
        password: "amber-ledger-9", right: "doc:verify", denied: "records:write" }
    ]) {
      const inviteOne = await askI("/api/accounts", { method: "POST", headers: ownerWrite,
        body: JSON.stringify({ action: "invite", name: one.name, email: one.email,
          role: one.role }) });
      const tokenOne = inviteOne.body && inviteOne.body.token;
      const firstOne = await askI("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: tokenOne, password: one.password }) });
      const secretOne = firstOne.body && firstOne.body.secret;
      const doneOne = await askI("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: tokenOne, password: one.password,
          mfaSecret: secretOne, code: mfa.code(secretOne, Date.now()) }) });
      const aloneOne = await askI("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: one.email, password: one.password }) });
      const loginOne = await askI("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: one.email, password: one.password,
          code: mfa.code(secretOne, Date.now()) }) });
      const cookieOne = String(loginOne.headers.get("set-cookie") || "").split(";")[0];
      const meOne = await askI("/api/auth/me", { headers: { cookie: cookieOne } });
      ok("the " + one.role + " role needs its own authenticator to activate and sign in",
        inviteOne.status === 200 && firstOne.status === 428 &&
        firstOne.body && firstOne.body.step === "mfa" && String(secretOne).length >= 10 &&
        doneOne.status === 200 && doneOne.body && doneOne.body.account.active === true &&
        doneOne.body.account.mfa === true && doneOne.body.account.mfaRequired === true &&
        aloneOne.status === 401 && aloneOne.body && aloneOne.body.mfa === true &&
        loginOne.status === 200 && loginOne.body && loginOne.body.role === one.role &&
        loginOne.body.mfa === true,
        "done " + doneOne.status + " " + doneOne.text.slice(0, 80) +
        " | login " + loginOne.status + " " + loginOne.text.slice(0, 80));
      ok("the " + one.role + " role carries its rights and not the others",
        meOne.status === 200 && meOne.body && meOne.body.role === one.role &&
        meOne.body.rights.indexOf(one.right) >= 0 &&
        meOne.body.rights.indexOf(one.denied) === -1,
        String(meOne.body && meOne.body.rights).slice(0, 160));
    }

    /* A role that needs no second factor signs in with one, and is refused what it
       may not do — the table, not the page. */
    const salesInvite = await askI("/api/accounts", { method: "POST", headers: ownerWrite,
      body: JSON.stringify({ action: "invite", name: "Reza Karimi",
        email: "reza@example.com", role: "sales" }) });
    const salesAccept = await askI("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: salesInvite.body.token, password: "cotton-market-7" }) });
    ok("a sales role is active from its password alone, without a second factor",
      salesAccept.status === 200 && salesAccept.body.account.mfaRequired === false,
      "status " + salesAccept.status + " " + salesAccept.text.slice(0, 140));
    const rezaLogin = await askI("/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "reza@example.com", password: "cotton-market-7" }) });
    const rezaCookie = String(rezaLogin.headers.get("set-cookie") || "").split(";")[0];
    ok("the sales account signs in with one factor", rezaLogin.status === 200 &&
      rezaLogin.body.role === "sales", "status " + rezaLogin.status);
    const salesBackup = await askI("/api/backup", { headers: { cookie: rezaCookie } });
    ok("a sales session is refused the owner-only backup",
      salesBackup.status === 403 && salesBackup.body &&
      salesBackup.body.code === "backup_owner_only",
      "status " + salesBackup.status + " " + salesBackup.text.slice(0, 120));
    const rezaSystem = await askI("/api/system", { headers: { cookie: rezaCookie } });
    ok("the sales role is refused the services map its role does not have",
      rezaSystem.status === 403 && rezaSystem.body &&
      rezaSystem.body.permission === "system:read",
      "status " + rezaSystem.status + " " + rezaSystem.text.slice(0, 140));
    const rezaWrite = await askI("/api/action", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: rezaCookie },
      body: JSON.stringify({ type: "unit-toggle", id: "u01" }) });
    ok("a change to a record this account does not own is refused, by the one scope table",
      rezaWrite.status === 403 && rezaWrite.body &&
      rezaWrite.body.permission === "records:own",
      "status " + rezaWrite.status + " " + rezaWrite.text.slice(0, 140));

    /* The manager holds records:all as the owner does but is not the owner: a
       ticket another account opens is read, answered and closed by the manager,
       under the other account's own id and not USR-OWNER. */
    const managerWrite = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: saraCookie };
    const rezaTicket = await askI("/api/tickets", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: rezaCookie },
      body: JSON.stringify({ action: "create", subject: "Manager reads this ticket",
        message: "A manager reads every ticket by records:all." }) });
    const rezaTicketId = String((rezaTicket.body && rezaTicket.body.ticket &&
      rezaTicket.body.ticket.id) || "");
    const managerTickets = await askI("/api/tickets", { headers: { cookie: saraCookie } });
    const managerReply = await askI("/api/tickets", { method: "POST", headers: managerWrite,
      body: JSON.stringify({ action: "reply", id: rezaTicketId,
        message: "The manager answers." }) });
    const managerClose = await askI("/api/tickets", { method: "POST", headers: managerWrite,
      body: JSON.stringify({ action: "close", id: rezaTicketId,
        reason: "closed by the manager" }) });
    const rezaAfter = await askI("/api/tickets", { headers: { cookie: rezaCookie } });
    ok("a manager reads, answers and closes another account's ticket by records:all",
      rezaTicket.status === 200 && rezaTicketId.indexOf("TCK-") === 0 &&
      rezaTicket.text.indexOf('"byId":"USR-') >= 0 &&
      rezaTicket.text.indexOf('"byId":"USR-OWNER"') === -1 &&
      managerTickets.status === 200 && managerTickets.text.indexOf(rezaTicketId) >= 0 &&
      managerReply.status === 200 && managerReply.body &&
      managerReply.body.ticket.status === "answered" &&
      managerClose.status === 200 && managerClose.body &&
      managerClose.body.ticket.status === "closed" &&
      managerClose.body.ticket.closeReason === "closed by the manager" &&
      rezaAfter.status === 200 && rezaAfter.text.indexOf(rezaTicketId) >= 0 &&
      rezaAfter.text.indexOf('"status":"closed"') >= 0,
      JSON.stringify([rezaTicket.status, managerReply.status, managerClose.status])
        .slice(0, 200));

    /* ---- ending the sessions of one account ends its access at once ---- */
    const sessions = await askI("/api/accounts/sessions", { headers: { cookie: ownerCookie } });
    ok("the owner reads the sessions of the company",
      sessions.status === 200 && sessions.body.sessions.length >= 3,
      "status " + sessions.status + " " + sessions.text.slice(0, 140));
    const stillIn = await askI("/api/auth/me", { headers: { cookie: saraCookie } });
    ok("a session that was not ended still reads", stillIn.body && stillIn.body.signedIn === true,
      stillIn.text.slice(0, 140));
    const ended = await askI("/api/accounts/revoke", { method: "POST", headers: ownerWrite,
      body: JSON.stringify({ uid: salesAccept.body.account.id }) });
    ok("the owner ends every session of the sales account", ended.status === 200 &&
      ended.body.ok === true, "status " + ended.status);
    const after = await askI("/api/auth/me", { headers: { cookie: rezaCookie } });
    ok("the ended session is refused on its very next request",
      after.status === 200 && after.body && after.body.signedIn === false &&
      (await askI("/api/state", { headers: { cookie: rezaCookie } })).status === 401,
      "status " + after.status + " " + after.text.slice(0, 140));

    /* ---- ten wrong passwords lock one account, whatever address they use ---- */
    let locked = null;
    for (let i = 0; i < 10; i += 1) {
      locked = await askI("/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: "sara@example.com", password: "wrong-" + i }) });
    }
    ok("ten wrong passwords lock the account, not just the address",
      (await askI("/api/auth/login", {
        method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: "sara@example.com", password: "copper-kettle-9",
          code: mfa.code(secret, Date.now()) }) })).status === 429,
      "status " + locked.status);
  } catch (err) {
    ok("the identity HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The money of a deal over HTTP, on a real server with no database: the owner
   opens the cost file of a deal, a line is added and a second person verifies it
   against its document, the manager makes the final offer as a version, and the
   roles are refused what the one table does not give them — a seller reads no
   cost, a trade operator sees no margin and verifies nothing, and a rate is
   written by the owner only. Nothing is opened in a database, so this is not a
   database test. */
async function costTest() {
  const port = 8105;
  const base = "http://127.0.0.1:" + port;
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askC(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askC("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the cost server starts", false, log); return; }

    const login = await askC("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const ownerCookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    const ownerHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerCookie };
    ok("the owner signs in for the money", login.status === 200 &&
      ownerCookie.indexOf("irx_session=") === 0, "status " + login.status);

    /* A second identity for a role whose rights are different: an invite, a password
       of their own, and an authenticator where the role needs one. */
    async function signInAs(name, email, role, password) {
      const invited = await askC("/api/accounts", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "invite", name: name, email: email, role: role }) });
      const token = invited.body && invited.body.token;
      let first = await askC("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token, password: password }) });
      let secret = "";
      if (first.status === 428) {
        secret = first.body.secret;
        first = await askC("/api/accounts/accept", { method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token: token, password: password, mfaSecret: secret,
            code: mfa.code(secret, Date.now()) }) });
      }
      const signed = await askC("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ email: email, password: password,
          code: secret ? mfa.code(secret, Date.now()) : undefined }) });
      return { status: signed.status, cookie: String(signed.headers.get("set-cookie") || "").split(";")[0],
        body: signed.body, secret: secret, accepted: first.status };
    }

    const manager = await signInAs("Reza Ahmadi", "reza@example.com", "manager", "copper-kettle-9");
    ok("a manager account signs in with a password and a code", manager.status === 200 &&
      manager.body && manager.body.role === "manager", "status " + manager.status);
    const managerHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: manager.cookie };
    const trade = await signInAs("Sara Karimi", "sara@example.com", "trade", "cotton-market-7");
    /* The helper's `accepted` is the status of the last accept call, so the
       authenticator is what tells the roles apart here: a trade account got a
       secret and the sales account below got none. */
    ok("a trade account proves its authenticator and signs in with its password and its own code",
      trade.status === 200 && trade.body && trade.body.role === "trade" &&
      Boolean(trade.secret), "status " + trade.status);
    const tradeHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: trade.cookie };
    const sales = await signInAs("Nima Rad", "nima@example.com", "sales", "silver-lining-3");
    ok("a sales account still signs in with its password alone and gets no secret",
      sales.status === 200 && sales.body && sales.body.role === "sales" &&
      sales.secret === "", "status " + sales.status);
    const salesHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: sales.cookie };

    /* The deal the money belongs to: one of the seeded deals. */
    const state = await askC("/api/state", { headers: { cookie: ownerCookie } });
    const deals = (state.body && state.body.data && state.body.data.deals) || [];
    const deal = deals.filter(function (one) {
      return one.id === "DEAL-000005";
    })[0] || deals[0] || {};
    ok("the records name a deal to price", Boolean(deal.id), String(deal.id));

    /* ---- a seller reads no cost at all ---- */
    const refusedSales = await askC("/api/cost?deal=" + encodeURIComponent(deal.id),
      { headers: { cookie: sales.cookie } });
    ok("a seller is refused the cost of a deal, by the one table",
      refusedSales.status === 403 && refusedSales.body &&
      refusedSales.body.permission === "cost:read",
      "status " + refusedSales.status + " " + refusedSales.text.slice(0, 120));

    /* ---- the owner opens the file and adds a line ---- */
    const opened = await askC("/api/cost", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "open", dealId: deal.id, baseCurrency: "USD" }) });
    ok("the owner opens the cost file of a deal", opened.status === 200 &&
      opened.body && opened.body.file && opened.body.file.dealId === deal.id,
      "status " + opened.status + " " + opened.text.slice(0, 140));

    const added = await askC("/api/cost", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "line-add", dealId: deal.id,
        line: { category: "freight", description: "sea freight to Hamburg",
          provider: "A forwarder", country: "DE", basis: "fixed", amount: "1850",
          currency: "USD" } }) });
    ok("a trade account adds a cost line, kept as estimated",
      added.status === 200 && added.body && added.body.line &&
      added.body.line.status === "estimated",
      "status " + added.status + " " + added.text.slice(0, 160));
    const lineId = added.body && added.body.line && added.body.line.id;

    const twin = await askC("/api/cost", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "line-add", dealId: deal.id,
        line: { category: "freight", description: "sea freight to Hamburg",
          provider: "A forwarder", country: "DE", basis: "fixed", amount: "1850",
          currency: "USD" } }) });
    ok("the same cost written twice is refused", twin.status === 409,
      "status " + twin.status);

    /* ---- a trade operator sees no margin and verifies nothing ---- */
    const second = await askC("/api/cost", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "line-add", dealId: deal.id,
        line: { category: "customs", description: "clearing at Hamburg",
          provider: "A broker", country: "DE", basis: "fixed", amount: "300",
          currency: "USD" } }) });
    ok("a second cost line is added, on the same file", second.status === 200 &&
      second.body && second.body.line && second.body.line.id !== lineId,
      "status " + second.status + " " + second.text.slice(0, 140));
    const secondId = second.body && second.body.line && second.body.line.id;

    const tradeRead = await askC("/api/cost?deal=" + encodeURIComponent(deal.id),
      { headers: { cookie: trade.cookie } });
    ok("a trade account reads the cost but is given no margin",
      tradeRead.status === 200 && tradeRead.body && tradeRead.body.margin === null &&
      tradeRead.body.totals && tradeRead.body.totals.estimated.value === "98150.00",
      "status " + tradeRead.status + " " + (tradeRead.body &&
        tradeRead.body.totals && tradeRead.body.totals.estimated.value));
    const tradeVerify = await askC("/api/cost", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: deal.id, lineId: lineId,
        documentId: "DOC-1" }) });
    ok("a trade operator is refused the verification of its own line",
      tradeVerify.status === 403 && tradeVerify.body &&
      tradeVerify.body.permission === "cost:verify",
      "status " + tradeVerify.status + " " + tradeVerify.text.slice(0, 120));

    /* ---- another person verifies them against their documents, and a document
       id that is not a real document of this deal is refused ---- */
    const freightDoc = await askC("/api/documents", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Freight invoice", kind: "invoice",
        dealId: deal.id, fileName: "freight-invoice.pdf", mime: "application/pdf",
        data: Buffer.from("freight invoice").toString("base64") }) });
    const freightDocId = String((freightDoc.body && freightDoc.body.document &&
      freightDoc.body.document.id) || "");
    const clearingDoc = await askC("/api/documents", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Clearing invoice", kind: "invoice",
        dealId: deal.id, fileName: "clearing-invoice.pdf", mime: "application/pdf",
        data: Buffer.from("clearing invoice").toString("base64") }) });
    const clearingDocId = String((clearingDoc.body && clearingDoc.body.document &&
      clearingDoc.body.document.id) || "");
    ok("the invoices the costs are verified against are real documents of the deal",
      freightDoc.status === 200 && clearingDoc.status === 200 &&
      freightDocId.indexOf("DOC-") === 0 && clearingDocId.indexOf("DOC-") === 0,
      freightDoc.text.slice(0, 120));
    const fakeDoc = await askC("/api/cost", { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: deal.id, lineId: secondId,
        documentId: "DOC-NOT-REAL" }) });
    ok("a fabricated document id verifies no cost line", fakeDoc.status === 400 &&
      fakeDoc.text.indexOf("Document Center") >= 0, "status " + fakeDoc.status);
    const verified = await askC("/api/cost", { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: deal.id, lineId: lineId,
        documentId: freightDocId, source: "the forwarder's offer" }) });
    ok("a manager verifies the line against its document", verified.status === 200 &&
      verified.body && verified.body.line && verified.body.line.status === "verified",
      "status " + verified.status + " " + verified.text.slice(0, 160));
    const verifiedTwo = await askC("/api/cost", { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: deal.id, lineId: secondId,
        documentId: clearingDocId }) });
    ok("the second line is verified as well", verifiedTwo.status === 200,
      "status " + verifiedTwo.status + " " + verifiedTwo.text.slice(0, 140));

    /* ---- a rate, and who may write one ---- */
    const deniedRate = await askC("/api/rates", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "add", from: "EUR", to: "USD", rate: "1.08",
        kind: "market", source: "a bank", at: Date.now() }) });
    ok("a trade operator is refused a rate", deniedRate.status === 403 &&
      deniedRate.body && deniedRate.body.permission === "rate:write",
      "status " + deniedRate.status);
    const madeRate = await askC("/api/rates", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "add", from: "EUR", to: "USD", rate: "1.08",
        kind: "market", source: "a bank", at: Date.now() }) });
    ok("the owner records a rate with its source and its kind", madeRate.status === 200 &&
      madeRate.body && madeRate.body.rate && madeRate.body.rate.kind === "market",
      "status " + madeRate.status + " " + madeRate.text.slice(0, 140));
    const rateList = await askC("/api/rates", { headers: { cookie: manager.cookie } });
    ok("the rate is in the list a conversion reads",
      rateList.status === 200 && rateList.body && rateList.body.rates.length === 1,
      "status " + rateList.status);

    /* ---- the final offer: a version of its own, once ---- */
    const earlyFinal = await askC("/api/cost", { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ action: "final", dealId: deal.id, currency: "USD",
        incoterm: "CIF", validUntil: "2026-12-31", price: "100000" }) });
    ok("a final offer is made once every line is verified", earlyFinal.status === 200 &&
      earlyFinal.body && earlyFinal.body.offer && earlyFinal.body.offer.version === 1,
      "status " + earlyFinal.status + " " + earlyFinal.text.slice(0, 180));
    const tradeFinal = await askC("/api/cost", { method: "POST", headers: tradeHeaders,
      body: JSON.stringify({ action: "final", dealId: deal.id, currency: "USD",
        incoterm: "CIF", validUntil: "2027-01-31", price: "101000" }) });
    ok("a trade operator is refused the final offer", tradeFinal.status === 403 &&
      tradeFinal.body && tradeFinal.body.permission === "cost:final",
      "status " + tradeFinal.status);

    /* The margin is the manager's to see, and a CIF price does not carry the
       freight beside it a second time. */
    const managerRead = await askC("/api/cost?deal=" + encodeURIComponent(deal.id),
      { headers: { cookie: manager.cookie } });
    ok("the manager reads the margin of the price, and CIF is not the freight twice",
      managerRead.status === 200 && managerRead.body && managerRead.body.margin &&
      managerRead.body.margin.known === true &&
      managerRead.body.totals.verified.value === "96300.00" &&
      managerRead.body.margin.build.value === "96300.00" &&
      managerRead.body.margin.margin.value === "3700.00",
      managerRead.body && JSON.stringify(managerRead.body.margin).slice(0, 160) + " / " +
        (managerRead.body && managerRead.body.totals && managerRead.body.totals.verified.value));

    /* ---- a scenario changes no official number ---- */
    const scenario = await askC("/api/cost", { method: "POST", headers: managerHeaders,
      body: JSON.stringify({ action: "scenario", dealId: deal.id,
        changes: [{ lineId: secondId, patch: { amount: "400" } }] }) });
    ok("a scenario is computed beside the official total",
      scenario.status === 200 && scenario.body && scenario.body.ok === true &&
      scenario.body.official.verified.value === "96300.00" &&
      scenario.body.changed.verified.value === "96400.00" &&
      scenario.body.difference === "100.00",
      scenario.body && JSON.stringify(scenario.body).slice(0, 200));
    const afterScenario = await askC("/api/cost?deal=" + encodeURIComponent(deal.id),
      { headers: { cookie: manager.cookie } });
    ok("the official total and the version are the same after a scenario",
      afterScenario.body && afterScenario.body.totals.verified.value === "96300.00",
      afterScenario.body && afterScenario.body.totals.verified.value);

    /* The audit trail records the money, and it is the owner's to read. */
    const audit = await askC("/api/audit", { headers: { cookie: ownerCookie,
      "x-irx-csrf": "1" } });
    const trail = (audit.body && audit.body.trail) || [];
    ok("the cost acts are on the audit trail",
      ["cost.open", "cost.line", "cost.verify", "cost.final"].every(function (name) {
        return trail.some(function (row) { return row.action === name; });
      }), trail.map(function (row) { return row.action; }).join(",").slice(0, 200));
    ok("a seller is refused the audit trail as well",
      (await askC("/api/audit", { headers: { cookie: sales.cookie } })).status === 403);
    const afterDeny = await askC("/api/audit", { headers: { cookie: ownerCookie,
      "x-irx-csrf": "1" } });
    ok("the refusal is written into the audit trail",
      ((afterDeny.body && afterDeny.body.trail) || []).some(function (row) {
        return row.action === "access.denied" &&
          String(row.note || "").indexOf("audit:read") >= 0;
      }), ((afterDeny.body && afterDeny.body.trail) || []).slice(0, 12).map(function (row) {
        return row.action; }).join(",").slice(0, 160));
  } catch (err) {
    ok("the cost HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Record-level access over HTTP, on a real server with no database: two offers on
   one case belong to two suppliers, and the account invited for one supplier reads
   its own offer and never the other one. What it may not read is not in the answer
   at all, and what was withheld is named with its reason. A seller (a role with
   records:write but not records:all) is refused a change to a list whose rows do
   not carry their person yet. No database is opened, so this is not a database
   test. */
async function scopeTest() {
  const port = 8106;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askS(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askS("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the scope server starts", false, log); return; }

    const login = await askS("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const ownerHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };

    /* One public request (one case), and one offer from each of two suppliers. */
    const rfq = await askS("/api/public/rfq", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ product: "pistachio", message: "500 kg",
        company: "Scope Buyer", email: "scope@example.com", country: "Germany",
        quantity: "500 kg", unit: "kg", incoterm: "CIF" }) });
    const rfqId = rfq.body && rfq.body.id;
    const state = await askS("/api/state", { headers: { cookie: ownerHeaders.cookie } });
    const suppliers = ((state.body && state.body.data && state.body.data.suppliers) || [])
      .slice(0, 2);
    ok("two suppliers are there to be invited", suppliers.length === 2,
      String(suppliers.length));
    const offerA = await askS("/api/action", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ type: "offer-create", rfqId: rfqId,
        supplierId: suppliers[0].id, price: "1200", currency: "USD" }) });
    const offerB = await askS("/api/action", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ type: "offer-create", rfqId: rfqId,
        supplierId: suppliers[1].id, price: "1100", currency: "USD" }) });
    ok("the owner sees both offers", offerA.status === 200 && offerB.status === 200,
      offerA.status + "/" + offerB.status);

    /* An account for the first supplier, invited and activated with its own password. */
    const invited = await askS("/api/accounts", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", name: "Ali Rahimi",
        email: "ali@example.com", role: "supplier",
        supplierId: suppliers[0].id }) });
    ok("the account is invited for one supplier", invited.status === 200 &&
      invited.body && invited.body.account &&
      invited.body.account.supplierId === suppliers[0].id,
      "status " + invited.status + " " + invited.text.slice(0, 120));
    const accepted = await askS("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invited.body.token, password: "supplier-pass-9" }) });
    ok("the supplier's own account is active from its password",
      accepted.status === 200 && accepted.body.account.active === true,
      "status " + accepted.status + " " + accepted.text.slice(0, 120));
    const supplierLogin = await askS("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "ali@example.com", password: "supplier-pass-9" })
    });
    const supplierCookie = String(supplierLogin.headers.get("set-cookie") || "").split(";")[0];
    ok("the supplier signs in", supplierLogin.status === 200 &&
      supplierLogin.body.role === "supplier", "status " + supplierLogin.status);

    /* ---- the supplier reads its own offer, and never the other one ---- */
    const mine = await askS("/api/state", { headers: { cookie: supplierCookie } });
    const myOffers = (mine.body && mine.body.data && mine.body.data.offers) || [];
    ok("the supplier reads its own offer and only that one",
      mine.status === 200 && myOffers.length === 1 &&
      myOffers[0].supplierId === suppliers[0].id,
      "status " + mine.status + " " + String(myOffers.length));
    ok("the other supplier's offer is nowhere in the answer",
      offerB.body && offerB.body.id && mine.text.indexOf(offerB.body.id) === -1,
      mine.text.slice(0, 160));
    ok("the company's buyers, suppliers and requests are absent for the supplier account",
      mine.body && Array.isArray(mine.body.data.buyers) && mine.body.data.buyers.length === 0 &&
      Array.isArray(mine.body.data.suppliers) && mine.body.data.suppliers.length === 0 &&
      Array.isArray(mine.body.data.requests) && mine.body.data.requests.length === 0 &&
      Array.isArray(mine.body.data.rfqs) && mine.body.data.rfqs.length === 0 &&
      Array.isArray(mine.body.withheld),
      JSON.stringify((mine.body && mine.body.withheld) || []).slice(0, 200));
    const whole = await askS("/api/state", { headers: { cookie: ownerHeaders.cookie } });
    ok("the owner reads every offer and nothing is withheld",
      whole.body && whole.body.data.offers.length === 2 &&
      Array.isArray(whole.body.withheld) && whole.body.withheld.length === 0,
      String(whole.body && whole.body.data.offers.length));

    /* A seller may write a record but is given no row of the company: the change to
       a list without its person is refused, by the same one table. */
    const sellerInvite = await askS("/api/accounts", { method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", name: "Sina Seller",
        email: "sina@example.com", role: "sales" }) });
    const sellerId = sellerInvite.body && sellerInvite.body.account && sellerInvite.body.account.id;
    const seededContacts = await askS("/api/action", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ type: "records", list: "contacts", rows: [
        { id: "SCOPE-CONTACT-OWN", name: "Own record", email: "seller-private@example.test",
          ownerId: sellerId },
        { id: "SCOPE-CONTACT-OTHER", name: "Other record", email: "other-private@example.test",
          ownerId: "USR-OTHER" }
      ] }) });
    ok("the test owner creates isolated synthetic contact rows",
      seededContacts.status === 200 && Boolean(sellerId), "status " + seededContacts.status);
    await askS("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: sellerInvite.body.token, password: "seller-pass-9" }) });
    const seller = await askS("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "sina@example.com", password: "seller-pass-9" }) });
    const sellerHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(seller.headers.get("set-cookie") || "").split(";")[0] };
    const sellerState = await askS("/api/state", { headers: { cookie: sellerHeaders.cookie } });
    ok("a seller reads only the account-owned contact rows",
      sellerState.status === 200 && sellerState.body &&
      sellerState.body.data.contacts.length === 1 &&
      sellerState.body.data.contacts[0].id === "SCOPE-CONTACT-OWN" &&
      sellerState.text.indexOf("other-private@example.test") === -1 &&
      !("fixedCost" in sellerState.body.data) && !("regions" in sellerState.body.data),
      "status " + sellerState.status + " " + sellerState.text.slice(0, 180));
    const foreignDelete = await askS("/api/action", { method: "POST", headers: sellerHeaders,
      body: JSON.stringify({ type: "contact-delete", id: "SCOPE-CONTACT-OTHER" }) });
    ok("a seller cannot mutate another account's contact",
      foreignDelete.status === 403 && foreignDelete.body &&
      foreignDelete.body.permission === "records:own", "status " + foreignDelete.status);
    const ownDelete = await askS("/api/action", { method: "POST", headers: sellerHeaders,
      body: JSON.stringify({ type: "contact-delete", id: "SCOPE-CONTACT-OWN" }) });
    ok("a seller can mutate its own contact and the action response stays scoped",
      ownDelete.status === 200 && ownDelete.text.indexOf("other-private@example.test") === -1 &&
      ownDelete.text.indexOf("SCOPE-CONTACT-OTHER") === -1,
      "status " + ownDelete.status + " " + ownDelete.text.slice(0, 180));
    const sellerChange = await askS("/api/action", { method: "POST", headers: sellerHeaders,
      body: JSON.stringify({ type: "records", list: "buyers", rows: [] }) });
    ok("a scoped seller cannot replace a whole list",
      sellerChange.status === 403 && sellerChange.body &&
      sellerChange.body.permission === "records:own",
      "status " + sellerChange.status + " " + sellerChange.text.slice(0, 160));
    ok("an anonymous caller reads no rows at all",
      (await askS("/api/state")).status === 401);
  } catch (err) {
    ok("the scope HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The independent representatives over HTTP, on a real server with no database: the
   owner creates one, walks its status along the one road, gives it a customer, and an
   account invited for that representative reads its own record and never another's —
   the repId in a request body does not widen it. A manager reads the network and
   does not set the commission. Nothing is opened in a database, so this is not a
   database test. */
async function repsTest() {
  const port = 8107;
  const base = "http://127.0.0.1:" + port;
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askR(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askR("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the representative server starts", false, log); return; }

    const login = await askR("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const ownerHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };

    /* ---- the owner creates two representatives ---- */
    const first = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", name: "Karim Haddad",
        email: "karim@example.com", country: "AE", region: "Gulf",
        languages: ["ar", "en"] }) });
    ok("the owner creates a representative, registered", first.status === 200 &&
      first.body && first.body.representative &&
      first.body.representative.status === "registered",
      "status " + first.status + " " + first.text.slice(0, 140));
    const firstId = first.body && first.body.representative && first.body.representative.id;
    const second = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", name: "Laila Nasser",
        email: "laila@example.com", country: "TR", region: "Anatolia" }) });
    const secondId = second.body && second.body.representative && second.body.representative.id;
    ok("a second representative is created", second.status === 200 && Boolean(secondId),
      "status " + second.status);

    /* ---- the status walks the one road ---- */
    const straight = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "status", id: firstId, status: "active" }) });
    ok("a representative is not taken straight to active", straight.status === 400,
      "status " + straight.status);
    for (const status of ["under_review", "approved", "active"]) {
      const step = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "status", id: firstId, status: status }) });
      ok("the status walks to " + status, step.status === 200 && step.body &&
        step.body.representative && step.body.representative.status === status,
        "status " + step.status + " " + step.text.slice(0, 120));
    }
    const suspended = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "status", id: secondId, status: "suspended" }) });
    ok("a suspension without its reason is refused", suspended.status === 400,
      "status " + suspended.status);

    /* ---- a customer belongs to one representative ---- */
    const given = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "assign", id: firstId, kind: "customer",
        recordId: "BUY-000001", title: "Nordhandel" }) });
    ok("an active representative is given a customer", given.status === 200 &&
      given.body.representative.customers === 1,
      "status " + given.status + " " + given.text.slice(0, 140));
    const twice = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "assign", id: firstId, kind: "customer",
        recordId: "BUY-000001" }) });
    ok("the same customer twice is one assignment, refused", twice.status === 409,
      "status " + twice.status);
    const stolen = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "assign", id: secondId, kind: "customer",
        recordId: "BUY-000001" }) });
    ok("a customer of one representative is not given to another",
      stolen.status === 400 || stolen.status === 409, "status " + stolen.status);

    /* ---- an account invited for one representative reads its own record ---- */
    const invited = await askR("/api/accounts", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", name: "Karim Haddad",
        email: "karim.rep@example.com", role: "sales", repId: firstId }) });
    ok("the account is invited for one representative", invited.status === 200 &&
      invited.body.account.repId === firstId, "status " + invited.status);
    await askR("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invited.body.token, password: "rep-password-9" }) });
    const repLogin = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "karim.rep@example.com",
        password: "rep-password-9" }) });
    const repCookie = String(repLogin.headers.get("set-cookie") || "").split(";")[0];
    const repHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: repCookie };
    ok("the representative signs in", repLogin.status === 200 &&
      repLogin.body.role === "sales", "status " + repLogin.status);

    const mine = await askR("/api/reps", { headers: { cookie: repCookie } });
    ok("the representative reads its own record and only that one",
      mine.status === 200 && mine.body.representatives.length === 1 &&
      mine.body.representatives[0].id === firstId,
      "status " + mine.status + " " + mine.text.slice(0, 160));
    ok("another representative is nowhere in its answer",
      mine.text.indexOf(secondId) === -1, mine.text.slice(0, 160));
    const other = await askR("/api/reps?rep=" + encodeURIComponent(secondId),
      { headers: { cookie: repCookie } });
    ok("a repId in the request does not widen what it reads",
      other.status === 200 && other.body.representatives.length === 1 &&
      other.body.representatives[0].id === firstId);
    const itsChange = await askR("/api/reps", { method: "POST", headers: repHeaders,
      body: JSON.stringify({ action: "status", id: firstId, status: "suspended",
        reason: "the representative asked" }) });
    ok("a representative does not change the network",
      itsChange.status === 403 && itsChange.body.permission === "rep:write",
      "status " + itsChange.status);
    const itsCommission = await askR("/api/reps", { method: "POST", headers: repHeaders,
      body: JSON.stringify({ action: "commission", id: firstId, mode: "percent",
        value: "10", currency: "USD" }) });
    ok("a representative does not set its own commission",
      itsCommission.status === 403, "status " + itsCommission.status);
    const itsPerformance = await askR("/api/reps", { method: "POST", headers: repHeaders,
      body: JSON.stringify({ action: "performance", id: firstId }) });
    ok("it reads its own performance", itsPerformance.status === 200 &&
      itsPerformance.body.ok === true && itsPerformance.body.customers === 1,
      "status " + itsPerformance.status + " " + itsPerformance.text.slice(0, 140));

    /* ---- the owner's commission, and an ending that stops the access ---- */
    const paid = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "commission", id: firstId, mode: "percent",
        value: "5", currency: "USD" }) });
    ok("the owner sets the commission", paid.status === 200 &&
      paid.body.representative.commission.value === 5, "status " + paid.status);
    const ended = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "status", id: firstId, status: "inactive",
        reason: "the agreement ended" }) });
    ok("the owner ends the representative with its reason", ended.status === 200 &&
      ended.body.representative.status === "inactive", "status " + ended.status);
    const after = await askR("/api/reps", { headers: { cookie: repCookie } });
    ok("an account that is not linked to an active network reads nothing of it",
      after.status === 200 && after.body.representatives.length === 0,
      "status " + after.status + " " + after.text.slice(0, 140));
    ok("the owner reads the whole network",
      (await askR("/api/reps", { headers: { cookie: ownerHeaders.cookie } }))
        .body.representatives.length === 2);

    /* ---- the list by country, region and status, and its search ---- */
    const byCountry = await askR("/api/reps?country=TR",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the list narrows by the country of the representative",
      byCountry.status === 200 && byCountry.body.ok === true &&
      byCountry.body.representatives.length === 1 &&
      byCountry.body.representatives[0].id === secondId &&
      byCountry.body.total === 1 && byCountry.body.filters.country === "TR",
      JSON.stringify([byCountry.status, byCountry.body && byCountry.body.total]).slice(0, 120));
    const byRegion = await askR("/api/reps?region=Gulf",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the list narrows by the region of the representative",
      byRegion.status === 200 && byRegion.body.representatives.length === 1 &&
      byRegion.body.representatives[0].id === firstId &&
      byRegion.body.filters.region === "Gulf");
    const byStatus = await askR("/api/reps?status=inactive",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the list narrows by the status of the representative",
      byStatus.status === 200 && byStatus.body.representatives.length === 1 &&
      byStatus.body.representatives[0].id === firstId);
    const bySearch = await askR("/api/reps?q=laila",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the search finds the representative by the name and the email",
      bySearch.status === 200 && bySearch.body.representatives.length === 1 &&
      bySearch.body.representatives[0].id === secondId);
    const badCountry = await askR("/api/reps?country=UAE",
      { headers: { cookie: ownerHeaders.cookie } });
    const badStatus = await askR("/api/reps?status=sleeping",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("a country that is not two letters and a status outside the road are refused (400)",
      badCountry.status === 400 && badStatus.status === 400 &&
      badCountry.body.ok === false && badStatus.body.ok === false);

    /* ---- the dashboard of one representative: its own record, its customers,
       its missions, the cases of its own customers and the introductions
       approved for it; another repId is 403 ---- */
    const dashRep = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", name: "Dash Rep One",
        email: "dash.rep.one@example.com", country: "AE", region: "Gulf",
        products: "Pistachios" }) });
    const dashRepId = String((dashRep.body && dashRep.body.representative &&
      dashRep.body.representative.id) || "");
    const otherRep = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", name: "Dash Rep Two",
        email: "dash.rep.two@example.com", country: "TR", region: "Anatolia" }) });
    const otherRepId = String((otherRep.body && otherRep.body.representative &&
      otherRep.body.representative.id) || "");
    for (const step of ["under_review", "approved", "active"]) {
      await askR("/api/reps", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "status", id: dashRepId, status: step }) });
      await askR("/api/reps", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "status", id: otherRepId, status: step }) });
    }
    const dashAssigned = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "assign", id: dashRepId, kind: "customer",
        recordId: "BUY-000002", title: "Gulf Foods" }) });
    const dashMission = await askR("/api/reps", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "assign", id: dashRepId, kind: "mission",
        recordId: "MS-000001", title: "Visit Hamburg" }) });
    const dashCase = await askR("/api/action", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ type: "request-create", buyerId: "BUY-000002",
        product: "Pistachios", qty: 10, incoterm: "CIF", destCountry: "DE",
        path: "export", requestId: "rep-dash-case" }) });
    const dashCaseId = String((dashCase.body && dashCase.body.id) || "");
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "due", dealId: "DEAL-REP-DASH", currency: "USD",
        due: 2500 }) });
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-REP-DASH", id: "RD-1",
        amount: 2500, ref: "R-RD" }) });
    const dashApproval = await askR("/api/collections", { method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH",
        eventId: "RD-1", attributions: [{ repId: dashRepId, side: "buyer",
          approvedAt: Date.now() - 9000, evidenced: true }] }) });
    ok("a representative with exported reps is created active and its introduction is approved",
      dashRep.status === 200 && dashRepId.indexOf("REP-") === 0 &&
      otherRep.status === 200 && otherRepId.indexOf("REP-") === 0 &&
      dashAssigned.status === 200 && dashMission.status === 200 &&
      dashCase.status === 200 && dashCaseId.indexOf("REQ-") === 0 &&
      dashApproval.status === 200 && dashApproval.body.ok === true,
      JSON.stringify([dashRep.status, dashAssigned.status, dashCase.status,
        dashApproval.status, dashApproval.body && dashApproval.body.error]).slice(0, 200));
    const dashInvited = await askR("/api/accounts", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", name: "Dash Rep Account",
        email: "dash.rep.acct@example.com", role: "sales", repId: dashRepId }) });
    await askR("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: dashInvited.body.token, password: "dash-rep-pass-9" }) });
    const dashLogin = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "dash.rep.acct@example.com",
        password: "dash-rep-pass-9" }) });
    const dashCookie = String(dashLogin.headers.get("set-cookie") || "").split(";")[0];
    const dashHeaders = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: dashCookie };
    ok("the account of the representative signs in", dashLogin.status === 200 &&
      dashCookie.length > 0);
    const ownDash = await askR("/api/rep-dashboard", { headers: { cookie: dashCookie } });
    ok("the representative reads its own dashboard: its record, its customer, its mission, its customer's case and its introduction",
      ownDash.status === 200 && ownDash.body.ok === true &&
      ownDash.body.scope === "own" && ownDash.body.repId === dashRepId &&
      ownDash.body.record && ownDash.body.record.id === dashRepId &&
      ownDash.body.record.country === "AE" && ownDash.body.record.region === "Gulf" &&
      ownDash.body.customers.length === 1 && ownDash.body.customers[0].id === "BUY-000002" &&
      ownDash.body.customers[0].stage === "quoted" &&
      ownDash.body.customers[0].verified === true &&
      ownDash.body.missions.length === 1 && ownDash.body.missions[0].id === "MS-000001" &&
      ownDash.body.opportunities.some(function (one) { return one.id === dashCaseId; }) &&
      ownDash.body.introductions.length === 1 &&
      ownDash.body.introductions[0].dealId === "DEAL-REP-DASH" &&
      ownDash.body.introductions[0].side === "buyer" &&
      ownDash.body.introductions[0].minor === 375 &&
      ownDash.body.introductions[0].currency === "USD" &&
      ownDash.body.counts.customers === 1 && ownDash.body.counts.introductions === 1,
      JSON.stringify([ownDash.status, ownDash.body && ownDash.body.counts,
        ownDash.body && ownDash.body.error]).slice(0, 220));
    ok("another representative is nowhere in the dashboard of the caller",
      ownDash.text.indexOf(otherRepId) === -1 && ownDash.text.indexOf("Dash Rep Two") === -1);
    const dashOther = await askR("/api/rep-dashboard?repId=" + encodeURIComponent(otherRepId),
      { headers: { cookie: dashCookie } });
    ok("a representative asking for the dashboard of another repId is refused with 403",
      dashOther.status === 403 && dashOther.body.ok === false &&
      dashOther.body.permission === "records:own");
    const ownerDash = await askR("/api/rep-dashboard?repId=" + encodeURIComponent(dashRepId),
      { headers: { cookie: ownerHeaders.cookie } });
    const ownerNoRep = await askR("/api/rep-dashboard",
      { headers: { cookie: ownerHeaders.cookie } });
    const ownerUnknown = await askR("/api/rep-dashboard?repId=REP-NOPE",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the owner reads the dashboard it names, refuses an empty repId (400) and an unknown one (404)",
      ownerDash.status === 200 && ownerDash.body.ok === true &&
      ownerDash.body.scope === "all" && ownerDash.body.repId === dashRepId &&
      ownerDash.body.record.id === dashRepId &&
      ownerNoRep.status === 400 && ownerUnknown.status === 404);

    /* ---- a representative introduces and follows up: it changes no deal ---- */
    const repDealTry = await askR("/api/action", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ type: "deal-create", caseId: dashCaseId,
        requestId: "rep-dash-deal-try" }) });
    const repAdvanceTry = await askR("/api/action", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ type: "deal-advance", id: "DEAL-REP-DASH",
        stage: "negotiation", requestId: "rep-dash-advance-try" }) });
    ok("a representative does not change a deal: create and advance are refused with 403",
      repDealTry.status === 403 && repDealTry.body.ok === false &&
      repDealTry.body.permission === "records:own" &&
      String(repDealTry.body.error).indexOf("representative") >= 0 &&
      repAdvanceTry.status === 403 && repAdvanceTry.body.permission === "records:own",
      JSON.stringify([repDealTry.status, repAdvanceTry.status,
        repDealTry.body && repDealTry.body.error]).slice(0, 200));

    /* ---- one introduction is approved once, and belongs to one representative ---- */
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-REP-DASH", id: "RD-2",
        amount: 500, ref: "R-RD2" }) });
    const dashSameDeal = await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH",
        eventId: "RD-2", attributions: [{ repId: dashRepId, side: "buyer",
          approvedAt: Date.now() - 9000, evidenced: true }] }) });
    ok("the same representative's introduction on the same deal and side twice is a conflict (409)",
      dashSameDeal.status === 409 && dashSameDeal.body.ok === false &&
      dashSameDeal.body.duplicate === true &&
      String(dashSameDeal.body.error).indexOf("already approved") >= 0,
      dashSameDeal.text.slice(0, 160));
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "due", dealId: "DEAL-REP-DASH-2", currency: "USD",
        due: 1000 }) });
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-REP-DASH-2", id: "RD-3",
        amount: 1000, ref: "R-RD3" }) });
    const dashOtherDeal = await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-2",
        eventId: "RD-3", attributions: [{ repId: dashRepId, side: "buyer",
          approvedAt: Date.now() - 9000, evidenced: true }] }) });
    ok("the same representative on another deal is its own introduction",
      dashOtherDeal.status === 200 && dashOtherDeal.body.ok === true);
    const introParty = await askR("/api/parties", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Rep Intro Supply Co", country: "AE" }) });
    const introPartyId = String((introParty.body && introParty.body.party &&
      introParty.body.party.id) || "");
    for (const [dealName, eventName] of [["DEAL-REP-DASH-3", "RD-4"],
      ["DEAL-REP-DASH-4", "RD-5"], ["DEAL-REP-DASH-5", "RD-6"]]) {
      await askR("/api/collections", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "due", dealId: dealName, currency: "USD",
          due: 800 }) });
      await askR("/api/collections", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "collect", dealId: dealName, id: eventName,
          amount: 800, ref: "R-" + eventName }) });
    }
    const dashOwned = await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-3",
        eventId: "RD-4", attributions: [{ repId: dashRepId, side: "supplier",
          approvedAt: Date.now() - 9000, evidenced: true, partyId: introPartyId }] }) });
    const stolenIntro = await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-4",
        eventId: "RD-5", attributions: [{ repId: otherRepId, side: "supplier",
          approvedAt: Date.now() - 9000, evidenced: true, partyId: introPartyId }] }) });
    const ownedAgain = await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-5",
        eventId: "RD-6", attributions: [{ repId: dashRepId, side: "supplier",
          approvedAt: Date.now() - 9000, evidenced: true, partyId: introPartyId }] }) });
    ok("a company on one side belongs to one representative: another claiming it is a conflict (409)",
      introParty.status === 200 && introPartyId.indexOf("SUP-") === 0 &&
      dashOwned.status === 200 && dashOwned.body.ok === true &&
      stolenIntro.status === 409 && stolenIntro.body.duplicate === true &&
      stolenIntro.body.ownership === true &&
      String(stolenIntro.body.error).indexOf("another representative") >= 0 &&
      ownedAgain.status === 409 && ownedAgain.body.duplicate === true &&
      String(ownedAgain.body.error).indexOf("already introduced") >= 0,
      JSON.stringify([dashOwned.status, stolenIntro.status,
        stolenIntro.body && stolenIntro.body.error]).slice(0, 220));
    const conflictTrail = await askR("/api/audit?limit=120",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("a refused introduction is written in the Audit trail with its deal",
      conflictTrail.status === 200 &&
      ((conflictTrail.body && conflictTrail.body.trail) || []).some(function (one) {
        return one && one.action === "reward.conflict" &&
          one.recordId === "DEAL-REP-DASH-4" && one.source === "collection";
      }));

    /* ---- two approvals of one income at the same moment: one wins ---- */
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "due", dealId: "DEAL-REP-DASH-6", currency: "USD",
        due: 1200 }) });
    await askR("/api/collections", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-REP-DASH-6", id: "RD-7",
        amount: 1200, ref: "R-RD7" }) });
    const racing = await Promise.all([
      askR("/api/collections", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-6",
          eventId: "RD-7", attributions: [{ repId: otherRepId, side: "buyer",
            approvedAt: Date.now() - 9000, evidenced: true }] }) }),
      askR("/api/collections", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "reward-approve", dealId: "DEAL-REP-DASH-6",
          eventId: "RD-7", attributions: [{ repId: otherRepId, side: "buyer",
            approvedAt: Date.now() - 9000, evidenced: true }] }) })]);
    const raceStatuses = racing.map(function (one) { return one.status; }).sort();
    ok("two approvals of the same income at the same moment: one 200 and one 409",
      raceStatuses[0] === 200 && raceStatuses[1] === 409 &&
      racing.some(function (one) { return one.body && one.body.duplicate === true; }),
      JSON.stringify(raceStatuses));
    const raceLedger = await askR("/api/collections?deal=DEAL-REP-DASH-6",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("after the pair one approval of the income is kept",
      raceLedger.status === 200 && Array.isArray(raceLedger.body.approvals) &&
      raceLedger.body.approvals.length === 1);

    /* ---- many representatives: the pages, the ceiling and the search ---- */
    for (let i = 1; i <= 10; i += 1) {
      await askR("/api/reps", { method: "POST", headers: ownerHeaders,
        body: JSON.stringify({ action: "create", name: "HTTP Bulk " + i,
          email: "http.bulk." + i + "@example.com", country: "IN", region: "Punjab" }) });
    }
    const pageOne = await askR("/api/reps?limit=5&page=1",
      { headers: { cookie: ownerHeaders.cookie } });
    const pageTwo = await askR("/api/reps?limit=5&page=2",
      { headers: { cookie: ownerHeaders.cookie } });
    const pageThree = await askR("/api/reps?limit=5&page=3",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the network is read page by page: five rows a page, its total and its page count",
      pageOne.status === 200 && pageOne.body.representatives.length === 5 &&
      pageOne.body.total === 14 && pageOne.body.pages === 3 &&
      pageTwo.body.representatives.length === 5 && pageTwo.body.page === 2 &&
      pageThree.body.representatives.length === 4 && pageThree.body.page === 3,
      JSON.stringify([pageOne.status, pageOne.body && pageOne.body.total,
        pageOne.body && pageOne.body.pages, pageTwo.body && pageTwo.body.page,
        pageThree.body && pageThree.body.representatives &&
          pageThree.body.representatives.length]).slice(0, 200));
    const pageBulk = await askR("/api/reps?q=http%20bulk&page=1",
      { headers: { cookie: ownerHeaders.cookie } });
    const pageBulkTwo = await askR("/api/reps?q=http%20bulk&limit=5&page=2",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the search narrows the pages to the matching representatives",
      pageBulk.status === 200 && pageBulk.body.total === 10 &&
      pageBulk.body.representatives.length === 10 &&
      pageBulkTwo.status === 200 && pageBulkTwo.body.total === 10 &&
      pageBulkTwo.body.representatives.length === 5 &&
      pageBulkTwo.body.pages === 2);
    const pageCeiling = await askR("/api/reps?limit=1000",
      { headers: { cookie: ownerHeaders.cookie } });
    const pagePast = await askR("/api/reps?page=9&limit=5",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the page ceiling is held and a page past the end is empty with its total",
      pageCeiling.status === 200 && pageCeiling.body.limit === 100 &&
      pageCeiling.body.representatives.length === 14 &&
      pagePast.status === 200 && pagePast.body.representatives.length === 0 &&
      pagePast.body.total === 14);
    const filterBulk = await askR("/api/reps?country=in&region=punjab&status=registered",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("the country, the region and the status narrow together, with the country in upper case",
      filterBulk.status === 200 && filterBulk.body.total === 10 &&
      filterBulk.body.filters.country === "IN" &&
      filterBulk.body.representatives.every(function (one) {
        return one.country === "IN" && one.region === "Punjab" &&
          one.status === "registered";
      }));

    /* ---- the marketing of a representative: its campaign at its own cost,
       the local market invitation under an alias only, and the public list of
       the invitations with no direct contact (rows 144, 242 and 243) ---- */
    const dashAccountId = String((dashInvited.body && dashInvited.body.account &&
      dashInvited.body.account.id) || "");
    const mktPlainInvite = await askR("/api/accounts", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", name: "HTTP Plain Sales",
        email: "http.plain.sales@example.com", role: "sales" }) });
    await askR("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: mktPlainInvite.body.token, password: "plain-sales-pass-9" }) });
    const mktPlainLogin = await askR("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "http.plain.sales@example.com",
        password: "plain-sales-pass-9" }) });
    const mktPlainCookie = String(mktPlainLogin.headers.get("set-cookie") || "").split(";")[0];
    const mktPlain = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: mktPlainCookie };
    const mktNoRep = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Owner no rep", channel: "referral",
        country: "AE" }) });
    const mktUnknown = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Owner unknown", channel: "referral",
        country: "AE", repId: "REP-NOPE" }) });
    const mktNotActive = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Owner not active", channel: "referral",
        country: "TR", repId: secondId }) });
    const mktBadChannel = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Owner bad channel", channel: "teleport",
        country: "AE", repId: dashRepId }) });
    const mktBadCountry = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", title: "Owner bad country", channel: "referral",
        country: "UAE", repId: dashRepId }) });
    const mktOtherCampaign = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", repId: otherRepId, title: "HTTP other rep campaign",
        channel: "event", country: "TR", region: "Anatolia" }) });
    const mktOwnerCampaign = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "create", repId: dashRepId, title: "HTTP local campaign",
        channel: "referral", country: "AE", region: "Gulf", product: "Pistachios" }) });
    const mktCampaignId = String((mktOwnerCampaign.body && mktOwnerCampaign.body.campaign &&
      mktOwnerCampaign.body.campaign.id) || "");
    const mktOtherCampaignId = String((mktOtherCampaign.body && mktOtherCampaign.body.campaign &&
      mktOtherCampaign.body.campaign.id) || "");
    const mktForeign = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "create", title: "Rep names another", channel: "referral",
        country: "AE", repId: otherRepId }) });
    const mktOwnCampaign = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "create", title: "HTTP rep own campaign",
        channel: "social", country: "AE", region: "Gulf", product: "Pistachios" }) });
    const mktOwnCampaignId = String((mktOwnCampaign.body && mktOwnCampaign.body.campaign &&
      mktOwnCampaign.body.campaign.id) || "");
    ok("a campaign is recorded by the owner for a named active representative and by the representative for itself only",
      mktNoRep.status === 400 && mktUnknown.status === 404 && mktNotActive.status === 400 &&
      mktBadChannel.status === 400 && mktBadCountry.status === 400 &&
      mktOwnerCampaign.status === 200 && mktCampaignId.indexOf("CMP-") === 0 &&
      mktOwnerCampaign.body.campaign.repId === dashRepId &&
      mktOwnerCampaign.body.campaign.borneBy === "representative" &&
      mktOwnerCampaign.body.campaign.status === "active" &&
      mktOwnerCampaign.body.audit[0].action === "marketing.create" &&
      mktOtherCampaign.status === 200 && mktOtherCampaignId.indexOf("CMP-") === 0 &&
      mktForeign.status === 403 && mktForeign.body.permission === "records:own" &&
      mktOwnCampaign.status === 200 && mktOwnCampaignId.indexOf("CMP-") === 0 &&
      mktOwnCampaign.body.campaign.repId === dashRepId &&
      mktOwnCampaign.body.audit[0].actor === dashAccountId &&
      mktOwnCampaign.body.audit[0].role === "sales",
      JSON.stringify([mktNoRep.status, mktUnknown.status, mktNotActive.status,
        mktOwnerCampaign.status, mktForeign.status, mktOwnCampaign.status,
        mktOwnCampaign.body && mktOwnCampaign.body.error]).slice(0, 240));
    const mktPlainList = await askR("/api/rep-marketing", { headers: { cookie: mktPlainCookie } });
    const mktPlainCreate = await askR("/api/rep-marketing", { method: "POST", headers: mktPlain,
      body: JSON.stringify({ action: "create", title: "Plain sales campaign", channel: "referral",
        country: "AE", repId: dashRepId }) });
    ok("an account not linked to a representative has no marketing, even with a repId in the body",
      mktPlainList.status === 403 && mktPlainList.body.permission === "records:own" &&
      mktPlainCreate.status === 403 && mktPlainCreate.body.permission === "records:own" &&
      String(mktPlainCreate.body.error).indexOf("not linked") >= 0,
      JSON.stringify([mktPlainList.status, mktPlainCreate.status,
        mktPlainCreate.body && mktPlainCreate.body.error]).slice(0, 200));

    const mktBadAmount = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: "12.5",
        currency: "USD", day: "2026-12-23" }) });
    const mktBadMoney = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: 100,
        currency: "US", day: "2026-12-23" }) });
    const mktBadDay = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: 100,
        currency: "USD", day: "2026-02-30" }) });
    const mktForeignCost = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktOtherCampaignId, amount: 100,
        currency: "USD", day: "2026-12-23" }) });
    const mktUsdCost = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: 12500,
        currency: "USD", day: "2026-12-23", reference: "Local booth" }) });
    const mktTwinCost = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: 12500,
        currency: "USD", day: "2026-12-23", reference: "local booth" }) });
    const mktEurCost = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "cost", campaignId: mktCampaignId, amount: 3000,
        currency: "EUR", day: "2026-12-24", reference: "Print run" }) });
    const mktTotals = (mktEurCost.body && mktEurCost.body.campaign &&
      mktEurCost.body.campaign.totals) || [];
    ok("a marketing cost is whole minor units in its own currency and day, twice is one cost, and two currencies are never added together",
      mktBadAmount.status === 400 && mktBadMoney.status === 400 &&
      mktBadDay.status === 400 && mktForeignCost.status === 403 &&
      mktUsdCost.status === 200 && mktUsdCost.body.campaign.costCount === 1 &&
      mktTwinCost.status === 409 && mktTwinCost.body.duplicate === true &&
      mktEurCost.status === 200 && mktEurCost.body.campaign.costCount === 2 &&
      mktTotals.length === 2 && mktTotals[0].currency === "EUR" &&
      mktTotals[0].amount === 3000 && mktTotals[1].currency === "USD" &&
      mktTotals[1].amount === 12500 &&
      mktUsdCost.body.audit[0].action === "marketing.cost" &&
      mktUsdCost.body.audit[0].recordId === mktCampaignId &&
      mktUsdCost.body.audit[0].actor === dashAccountId,
      JSON.stringify([mktBadAmount.status, mktForeignCost.status, mktUsdCost.status,
        mktTwinCost.status, mktTotals]).slice(0, 240));

    const mktNoCompany = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "AE", email: "x@y.example" }) });
    const mktBadEmail = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "AE", company: "HTTP Local Co",
        email: "not-an-email" }) });
    const mktBadMarket = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "UAE", company: "HTTP Local Co" }) });
    const mktFarMarket = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "TR", company: "HTTP Local Co" }) });
    const mktOwnerFar = await askR("/api/rep-marketing", { method: "POST", headers: ownerHeaders,
      body: JSON.stringify({ action: "invite", repId: dashRepId, country: "TR",
        company: "HTTP Local Co" }) });
    const mktForeignCampaign = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "AE", company: "HTTP Local Co",
        campaignId: mktOtherCampaignId }) });
    const mktUnknownCampaign = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "AE", company: "HTTP Local Co",
        campaignId: "CMP-NOPE" }) });
    const mktInvite = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", campaignId: mktCampaignId, country: "AE",
        region: "Gulf", product: "Pistachios", company: "HTTP Local Co",
        contact: "HTTP Local Buyer", email: "http.local.buyer@example.com",
        phone: "+971 50 000 1234", alias: "HTTP Local Partner",
        note: "invited by the representative" }) });
    const mktInviteId = String((mktInvite.body && mktInvite.body.invitation &&
      mktInvite.body.invitation.id) || "");
    const mktPrivateText = JSON.stringify(mktInvite.body && mktInvite.body.invitation || {});
    const mktPublicText = JSON.stringify(mktInvite.body && mktInvite.body.public || {});
    const mktWords = String((mktInvite.body && mktInvite.body.text) || "");
    ok("a representative invites its own local market only, with the company private and the alias public",
      mktNoCompany.status === 400 && mktBadEmail.status === 400 &&
      mktBadMarket.status === 400 && mktFarMarket.status === 403 &&
      mktFarMarket.body.permission === "records:own" && mktOwnerFar.status === 400 &&
      mktForeignCampaign.status === 403 && mktUnknownCampaign.status === 404 &&
      mktInvite.status === 200 && mktInviteId.indexOf("RMI-") === 0 &&
      mktInvite.body.invitation.repId === dashRepId &&
      mktInvite.body.invitation.campaignId === mktCampaignId &&
      mktInvite.body.invitation.alias === "HTTP Local Partner" &&
      mktPrivateText.indexOf("HTTP Local Co") >= 0 &&
      mktPrivateText.indexOf("http.local.buyer@example.com") >= 0 &&
      mktPublicText.indexOf("HTTP Local Partner") >= 0 &&
      mktPublicText.indexOf("HTTP Local Co") === -1 &&
      mktPublicText.indexOf("HTTP Local Buyer") === -1 &&
      mktPublicText.indexOf("http.local.buyer@example.com") === -1 &&
      mktPublicText.indexOf("+971 50 000 1234") === -1 &&
      mktPublicText.indexOf(dashRepId) === -1 &&
      mktPublicText.indexOf("HTTP local campaign") === -1 &&
      mktWords.indexOf("HTTP Local Partner") >= 0 &&
      mktWords.indexOf("http.local.buyer@example.com") === -1 &&
      mktInvite.body.audit[0].action === "marketing.invite" &&
      mktInvite.body.audit[0].recordId === mktInviteId &&
      mktInvite.body.audit[0].actor === dashAccountId,
      JSON.stringify([mktNoCompany.status, mktFarMarket.status, mktOwnerFar.status,
        mktForeignCampaign.status, mktInvite.status, mktPublicText,
        mktInvite.body && mktInvite.body.error]).slice(0, 280));
    const mktNamedAlias = await askR("/api/rep-marketing", { method: "POST", headers: dashHeaders,
      body: JSON.stringify({ action: "invite", country: "AE", company: "HTTP Local Co",
        contact: "HTTP Local Buyer", email: "http.local.buyer@example.com",
        phone: "+971 50 000 1234",
        alias: "HTTP Local Co http.local.buyer@example.com +971 50 000 1234" }) });
    const mktNamedText = JSON.stringify((mktNamedAlias.body && mktNamedAlias.body.public) || {});
    ok("an alias that carries a way to reach the company or its own name becomes a neutral local word",
      mktNamedAlias.status === 200 &&
      mktNamedAlias.body.invitation.alias === "Local company (AE)" &&
      mktNamedText.indexOf("http.local.buyer@example.com") === -1 &&
      mktNamedText.indexOf("HTTP Local Co") === -1 &&
      mktNamedText.indexOf("+971 50 000 1234") === -1,
      JSON.stringify(mktNamedAlias.body && mktNamedAlias.body.invitation &&
        mktNamedAlias.body.invitation.alias));

    const mktOwnList = await askR("/api/rep-marketing", { headers: { cookie: dashCookie } });
    const mktOwnOther = await askR("/api/rep-marketing?repId=" + encodeURIComponent(otherRepId),
      { headers: { cookie: dashCookie } });
    const mktInactiveList = await askR("/api/rep-marketing", { headers: { cookie: repCookie } });
    const mktInactiveCreate = await askR("/api/rep-marketing", { method: "POST",
      headers: repHeaders,
      body: JSON.stringify({ action: "create", title: "Inactive rep campaign",
        channel: "referral", country: "AE" }) });
    const mktOwnerList = await askR("/api/rep-marketing", { headers: { cookie: ownerHeaders.cookie } });
    const mktOwnerOnly = await askR("/api/rep-marketing?repId=" + encodeURIComponent(dashRepId),
      { headers: { cookie: ownerHeaders.cookie } });
    const mktOwnerCountry = await askR("/api/rep-marketing?country=TR",
      { headers: { cookie: ownerHeaders.cookie } });
    const mktOwnerBadChannel = await askR("/api/rep-marketing?channel=teleport",
      { headers: { cookie: ownerHeaders.cookie } });
    const mktOwnerBadCountry = await askR("/api/rep-marketing?country=UAE",
      { headers: { cookie: ownerHeaders.cookie } });
    ok("a representative reads its own marketing only, the owner reads all with its filters, and an inactive representative reads nothing",
      mktOwnList.status === 200 && mktOwnList.body.ok === true &&
      mktOwnList.body.scope === "own" && mktOwnList.body.repId === dashRepId &&
      mktOwnList.body.campaigns.length === 2 &&
      mktOwnList.body.invites.length === 2 &&
      mktOwnList.text.indexOf("HTTP other rep campaign") === -1 &&
      mktOwnList.text.indexOf(otherRepId) === -1 &&
      mktOwnOther.status === 403 && mktOwnOther.body.permission === "records:own" &&
      mktInactiveList.status === 200 && mktInactiveList.body.ok === true &&
      mktInactiveList.body.campaigns.length === 0 &&
      mktInactiveList.body.invites.length === 0 &&
      (mktInactiveList.body.withheld || []).length === 1 &&
      String(mktInactiveList.body.withheld[0].why).indexOf("inactive") >= 0 &&
      mktInactiveCreate.status === 403 && mktInactiveCreate.body.permission === "records:own" &&
      mktOwnerList.status === 200 && mktOwnerList.body.scope === "all" &&
      mktOwnerList.body.campaigns.length === 3 &&
      mktOwnerOnly.status === 200 && mktOwnerOnly.body.campaigns.length === 2 &&
      mktOwnerOnly.body.campaigns.every(function (one) { return one.repId === dashRepId; }) &&
      mktOwnerCountry.status === 200 && mktOwnerCountry.body.campaigns.length === 1 &&
      mktOwnerCountry.body.campaigns[0].repId === otherRepId &&
      mktOwnerBadChannel.status === 400 && mktOwnerBadCountry.status === 400,
      JSON.stringify([mktOwnList.status, mktOwnList.body && mktOwnList.body.campaigns &&
        mktOwnList.body.campaigns.length, mktOwnOther.status, mktInactiveList.status,
        mktOwnerList.body && mktOwnerList.body.campaigns &&
        mktOwnerList.body.campaigns.length, mktOwnerOnly.status]).slice(0, 240));

    const mktPublic = await askR("/api/public/rep-invites");
    const mktPublicAE = await askR("/api/public/rep-invites?country=AE");
    const mktPublicTR = await askR("/api/public/rep-invites?country=TR");
    const mktPublicBad = await askR("/api/public/rep-invites?country=UAE");
    ok("the public list of the local market invitations shows the alias and the market only, with no direct contact",
      mktPublic.status === 200 && mktPublic.body.ok === true &&
      mktPublic.body.count >= 2 && mktPublic.body.items.length >= 2 &&
      mktPublic.text.indexOf("HTTP Local Partner") >= 0 &&
      mktPublic.text.indexOf("Local company (AE)") >= 0 &&
      mktPublic.text.indexOf("http.local.buyer@example.com") === -1 &&
      mktPublic.text.indexOf("+971 50 000 1234") === -1 &&
      mktPublic.text.indexOf("HTTP Local Co") === -1 &&
      mktPublic.text.indexOf("HTTP Local Buyer") === -1 &&
      mktPublic.text.indexOf(dashRepId) === -1 &&
      mktPublic.text.indexOf("Dash Rep Account") === -1 &&
      mktPublic.text.indexOf("HTTP local campaign") === -1 &&
      mktPublic.body.items.every(function (one) {
        return Object.keys(one).sort().join(",") === "alias,at,country,id,product,region,status";
      }) &&
      mktPublicAE.status === 200 && mktPublicAE.body.count === 2 &&
      mktPublicTR.status === 200 && mktPublicTR.body.count === 0 &&
      mktPublicBad.status === 400,
      JSON.stringify([mktPublic.status, mktPublic.body && mktPublic.body.count,
        mktPublicAE.body && mktPublicAE.body.count, mktPublicTR.body && mktPublicTR.body.count,
        mktPublicBad.status]).slice(0, 200));

    const mktAudit = await askR("/api/audit?limit=120",
      { headers: { cookie: ownerHeaders.cookie } });
    const mktTrail = (mktAudit.body && mktAudit.body.trail) || [];
    ok("every campaign, cost and invitation is written in the Audit trail with the account that recorded it",
      mktAudit.status === 200 &&
      mktTrail.some(function (one) {
        return one && one.action === "marketing.create" && one.recordId === mktOwnCampaignId &&
          one.table === "rep_campaigns" && one.source === "marketing" &&
          one.actor === dashAccountId && one.role === "sales";
      }) &&
      mktTrail.some(function (one) {
        return one && one.action === "marketing.cost" && one.recordId === mktCampaignId &&
          one.table === "rep_campaigns" && one.actor === dashAccountId;
      }) &&
      mktTrail.some(function (one) {
        return one && one.action === "marketing.invite" && one.recordId === mktInviteId &&
          one.table === "rep_invites" && one.source === "marketing" &&
          one.actor === dashAccountId && one.role === "sales";
      }),
      JSON.stringify(mktTrail.filter(function (one) {
        return one && String(one.action || "").indexOf("marketing.") === 0;
      }).slice(0, 4)).slice(0, 240));
  } catch (err) {
    ok("the representative HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The service request over HTTP, on a real server with no database: the request is
   opened, its message waits for an approval, the one who opened it does not approve
   it, the approval is a person's, the send is one outbox row and not a delivery,
   the outbox says it is waiting because no channel is configured, and the answers
   are recorded and compared. Nothing is opened in a database, so this is not a
   database test. */
async function servicesTest() {
  const port = 8108;
  const base = "http://127.0.0.1:" + port;
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askX(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askX("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the service server starts", false, log); return; }

    const login = await askX("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const write = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };

    /* A representative, active, with an account of its own: it opens the request,
       and the owner -- another person -- approves it. */
    const rep = await askX("/api/reps", { method: "POST", headers: write,
      body: JSON.stringify({ action: "create", name: "Karim Haddad",
        email: "karim@example.com", country: "AE", region: "Gulf" }) });
    const repId = rep.body.representative.id;
    for (const status of ["under_review", "approved", "active"]) {
      await askX("/api/reps", { method: "POST", headers: write,
        body: JSON.stringify({ action: "status", id: repId, status: status }) });
    }
    const invite = await askX("/api/accounts", { method: "POST", headers: write,
      body: JSON.stringify({ action: "invite", name: "Karim Haddad",
        email: "karim.rep@example.com", role: "sales", repId: repId }) });
    await askX("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: invite.body.token, password: "rep-password-9" }) });
    const repLogin = await askX("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "karim.rep@example.com", password: "rep-password-9" }) });
    const repCookie = String(repLogin.headers.get("set-cookie") || "").split(";")[0];
    const repWrite = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: repCookie };
    ok("the representative signs in", repLogin.status === 200 &&
      repLogin.body.role === "sales", "status " + repLogin.status);

    const made = await askX("/api/services", { method: "POST", headers: repWrite,
      body: JSON.stringify({ action: "create", kind: "freight_sea",
        title: "Sea freight to Hamburg", requestId: "REQ-RFQ-000001",
        origin: "Bandar Abbas", destination: "Hamburg", quantity: "20", unit: "t",
        incoterm: "CIF", deadline: "2026-03-01", currency: "USD", channel: "email",
        providers: ["A forwarder"] }) });
    ok("the representative opens a service request for its own case",
      made.status === 200 && made.body.request.status === "draft" &&
      made.body.request.repId === repId &&
      made.body.request.requestId === "REQ-RFQ-000001",
      "status " + made.status + " " + made.text.slice(0, 160));
    const id = made.body.request.id;

    const early = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "step", id: id, status: "approved" }) });
    ok("a request that did not ask for approval is not approved", early.status === 400,
      "status " + early.status);
    const pending = await askX("/api/services", { method: "POST", headers: repWrite,
      body: JSON.stringify({ action: "step", id: id, status: "pending_approval" }) });
    ok("the message is composed for the approval and waits",
      pending.status === 200 && String(pending.body.request.message).indexOf("Hamburg") >= 0,
      "status " + pending.status + " " + pending.text.slice(0, 140));
    const repApproves = await askX("/api/services", { method: "POST", headers: repWrite,
      body: JSON.stringify({ action: "approve", id: id, note: "the rep approves itself" }) });
    ok("a representative does not approve the request", repApproves.status === 403,
      "status " + repApproves.status);
    const approved = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "approve", id: id, note: "checked against the case" }) });
    ok("another person approves it, and the approval carries the name",
      approved.status === 200 && approved.body.request.status === "approved" &&
      Boolean(approved.body.request.approvedBy),
      "status " + approved.status + " " + approved.text.slice(0, 140));
    const queued = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "step", id: id, status: "queued" }) });
    ok("the approved request is queued as one message", queued.status === 200 &&
      queued.body.request.status === "queued" &&
      Boolean(queued.body.request.outboxId),
      "status " + queued.status + " " + queued.text.slice(0, 160));
    const outbox = await askX("/api/outbox", { headers: { cookie: write.cookie } });
    const rows = (outbox.body && outbox.body.rows) || [];
    ok("the message is one row in the outbox, and it is not claimed as sent",
      outbox.status === 200 && rows.length >= 1 &&
      rows.every(function (row) { return row.status !== "sent"; }),
      outbox.text.slice(0, 180));
    const sent = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "step", id: id, status: "sent" }) });
    ok("the request is sent only with the message the outbox holds",
      sent.status === 200 && sent.body.request.status === "sent",
      "status " + sent.status + " " + sent.text.slice(0, 140));
    const answered = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "step", id: id, status: "answered",
        provider: "A forwarder", price: "1850", currency: "USD", unit: "t",
        days: "24", validUntil: "2026-03-01" }) });
    ok("the provider's answer is recorded against the request",
      answered.status === 200 && answered.body.request.responses.length === 1,
      "status " + answered.status + " " + answered.text.slice(0, 140));
    await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "step", id: id, status: "answered",
        provider: "A second forwarder", price: "2100", currency: "USD", unit: "t",
        days: "18" }) });
    const compared = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "compare", id: id }) });
    ok("the answers are compared on the request's basis, and nobody is chosen",
      compared.status === 200 && compared.body.ok === true &&
      compared.body.offers.length === 2 && compared.body.choice === null,
      "status " + compared.status + " " + compared.text.slice(0, 160));
    const noReason = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "award", id: id,
        responseId: answered.body.request.responses[0].id }) });
    ok("an award without its reason is refused", noReason.status === 400,
      "status " + noReason.status);
    const awarded = await askX("/api/services", { method: "POST", headers: write,
      body: JSON.stringify({ action: "award", id: id,
        responseId: answered.body.request.responses[0].id,
        note: "the best transit and price" }) });
    ok("the owner awards with its reason", awarded.status === 200 &&
      awarded.body.request.status === "awarded",
      "status " + awarded.status + " " + awarded.text.slice(0, 200) + " / choose " +
        (answered.body && answered.body.request &&
          answered.body.request.responses.map(function (one) { return one.id; }).join(",")));

    /* The representative reads its own request, and never another's. */
    const mineList = await askX("/api/services", { headers: { cookie: repCookie } });
    ok("the representative reads its own service request and only that one",
      mineList.status === 200 && mineList.body.requests.length === 1 &&
      mineList.body.requests[0].repId === repId,
      "status " + mineList.status + " " + mineList.text.slice(0, 160));
    const summary = await askX("/api/reps-summary", { headers: { cookie: write.cookie } });
    ok("the management report is counted from the records",
      summary.status === 200 && summary.body.network.total === 1 &&
      summary.body.services.total === 1 &&
      summary.body.services.awarded === 1,
      "status " + summary.status + " " + summary.text.slice(0, 160));
    const repSummary = await askX("/api/reps-summary", { headers: { cookie: repCookie } });
    ok("the representative's own report holds its own record only",
      repSummary.status === 200 && repSummary.body.network.total === 1 &&
      repSummary.body.services.total === 1,
      "status " + repSummary.status + " " + repSummary.text.slice(0, 140));

    /* The award becomes one estimated line of the deal's cost, linked to the
       request; the deal's verified cost is not changed by it. */
    const costLine = await askX("/api/cost", { method: "POST", headers: write,
      body: JSON.stringify({ action: "service-line", dealId: "DEAL-000005",
        serviceId: id }) });
    ok("the award is one estimated line of the deal's cost, linked to the request",
      costLine.status === 200 && costLine.body.line.serviceId === id &&
      costLine.body.line.status === "estimated",
      "status " + costLine.status + " " + costLine.text.slice(0, 160));
    const dealCost = await askX("/api/cost?deal=DEAL-000005",
      { headers: { cookie: write.cookie } });
    ok("the deal's verified cost is not changed by an award",
      dealCost.status === 200 && dealCost.body.totals.verified.value === "96000.00" &&
      dealCost.body.totals.estimated.value === "97850.00",
      dealCost.body && dealCost.body.totals &&
        (dealCost.body.totals.verified.value + " / " +
          dealCost.body.totals.estimated.value));
  } catch (err) {
    ok("the service HTTP test completes", false, err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The leak test: one server, a company, a representative's invitation and a
   banner each carrying a private detail, and then every public answer and every
   scoped account's answer walked against the one disclosure ladder
   (server/reveal.js). Two questions are asked of each answer: does it carry a
   private word that was put into a record for this test, and does it carry a
   field the ladder does not release at its rung. The pages are not asked to
   decide anything here; the answers are. */
async function leakTest() {
  const port = 8151;
  const base = "http://127.0.0.1:" + port;
  const revealRules = require("../server/reveal.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askL(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  /* The private words written into a record and never allowed out: the company,
     the person, the e-mail, the phone, the note, the campaign and the account.
     Every answer of this test is searched for each of them. */
  const tokens = [
    "Leak Secret Company", "Leak Secret Person", "leak.secret@example.com",
    "+98 912 555 0017", "Leak campaign title", "Leak local company",
    "Leak local buyer", "leak.local@example.com", "+90 555 000 9017",
    "leak banner note"
  ];

  function leaks(text) {
    const found = tokens.filter(function (one) {
      return String(text || "").indexOf(one) !== -1;
    });
    return found;
  }

  function outsideKeys(items, kind) {
    const allowed = revealRules.fields(kind, "public");
    const outside = [];
    (Array.isArray(items) ? items : []).forEach(function (one) {
      Object.keys(one || {}).forEach(function (field) {
        if (allowed.indexOf(field) === -1 && outside.indexOf(field) === -1) outside.push(field);
      });
    });
    return outside;
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askL("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the leak test server starts", false, log); return; }

    const login = await askL("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: String(login.headers.get("set-cookie") || "").split(";")[0] };
    const today = new Date().toISOString().slice(0, 10);

    /* ---- a company with a private contact, an active representative with an
       invitation to its own market, and a banner with a note ---- */
    const leakParty = await askL("/api/parties", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", kind: "supplier",
        company: "Leak Secret Company",
        contact: { name: "Leak Secret Person", email: "leak.secret@example.com",
          phone: "+98 912 555 0017" },
        country: "TR", city: "Istanbul", sector: "food",
        publicAlias: "Leak Alias Only" }) });
    const leakRep = await askL("/api/reps", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", name: "Leak Rep", country: "TR",
        region: "Anatolia", email: "leak.rep@example.com" }) });
    const leakRepId = String((leakRep.body && leakRep.body.representative &&
      leakRep.body.representative.id) || "");
    for (const status of ["under_review", "approved", "active"]) {
      await askL("/api/reps", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "status", id: leakRepId, status: status }) });
    }
    const leakCampaign = await askL("/api/rep-marketing", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", repId: leakRepId, title: "Leak campaign title",
        channel: "referral", country: "TR", region: "Anatolia" }) });
    const leakCampaignId = String((leakCampaign.body && leakCampaign.body.campaign &&
      leakCampaign.body.campaign.id) || "");
    const leakInvite = await askL("/api/rep-marketing", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", repId: leakRepId, campaignId: leakCampaignId,
        country: "TR", region: "Anatolia", product: "Pistachios",
        company: "Leak local company", contact: "Leak local buyer",
        email: "leak.local@example.com", phone: "+90 555 000 9017",
        alias: "Leak Public Alias", note: "a private note of the invitation" }) });
    const leakBanner = await askL("/api/banners", { method: "POST", headers: owner,
      body: JSON.stringify({ title: "Leak banner title", placement: "home",
        starts: today, ends: today, note: "leak banner note" }) });
    const leakPlain = await askL("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "invite", name: "Leak Plain Sales",
        email: "leak.plain.sales@example.com", role: "sales" }) });
    await askL("/api/accounts/accept", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: leakPlain.body.token, password: "leak-plain-pass-9" }) });
    const leakPlainLogin = await askL("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ email: "leak.plain.sales@example.com",
        password: "leak-plain-pass-9" }) });
    const leakPlainCookie = String(leakPlainLogin.headers.get("set-cookie") || "").split(";")[0];
    const leakInviteText = String((leakInvite.body && leakInvite.body.text) || "");
    ok("the leak test seeds the company, the invitation and the banner it will look for",
      leakParty.status === 200 && leakInvite.status === 200 && leakBanner.status === 200 &&
      leakInviteText.indexOf("Leak Public Alias") >= 0 &&
      leakCampaignId.indexOf("CMP-") === 0 &&
      leakPlainCookie.indexOf("irx_session=") === 0,
      JSON.stringify([leakParty.status, leakInvite.status, leakBanner.status,
        leakPlainLogin.status]).slice(0, 200));

    /* ---- the public banner answer: the banner rung and none of the private
       words, nor the owner, the note or the state ---- */
    const leakBanners = await askL("/api/public/banners?placement=home&day=" +
      encodeURIComponent(today));
    const leakBannerItems = (leakBanners.body && leakBanners.body.items) || [];
    ok("the public banner answer carries no private word and only the banner rung",
      leakBanners.status === 200 && leakBanners.body && leakBanners.body.ok === true &&
      leakBannerItems.length >= 1 &&
      leakBannerItems.every(function (one) {
        return Object.keys(one).sort().join(",") === "ends,id,placement,starts,title";
      }) &&
      outsideKeys(leakBannerItems, "banner").length === 0 &&
      leaks(leakBanners.text).length === 0,
      JSON.stringify([leakBanners.status, leaks(leakBanners.text),
        outsideKeys(leakBannerItems, "banner")]).slice(0, 200));

    /* ---- the public invitation answer: the alias alone, the invitation rung
       and none of the company, the contact, the e-mail, the phone, the campaign
       or the representative ---- */
    const leakInvites = await askL("/api/public/rep-invites");
    const leakInviteItems = (leakInvites.body && leakInvites.body.items) || [];
    ok("the public invitation answer carries no private word and only the invitation rung",
      leakInvites.status === 200 && leakInvites.body && leakInvites.body.ok === true &&
      leakInviteItems.length >= 1 &&
      leakInvites.text.indexOf("Leak Public Alias") >= 0 &&
      leakInviteItems.every(function (one) {
        return Object.keys(one).sort().join(",") === "alias,at,country,id,product,region,status";
      }) &&
      outsideKeys(leakInviteItems, "invite").length === 0 &&
      leaks(leakInvites.text).length === 0,
      JSON.stringify([leakInvites.status, leaks(leakInvites.text),
        outsideKeys(leakInviteItems, "invite")]).slice(0, 200));

    /* ---- the public showcase: the listing rung, no company and no contact ---- */
    const leakShowcase = await askL("/api/public/showcase");
    const leakShowcaseItems = (leakShowcase.body && leakShowcase.body.items) || [];
    ok("the public showcase answer carries no private word and only the listing rung",
      leakShowcase.status === 200 && leakShowcase.body && leakShowcase.body.ok === true &&
      outsideKeys(leakShowcaseItems, "listing").length === 0 &&
      leaks(leakShowcase.text).length === 0,
      JSON.stringify([leakShowcase.status, leaks(leakShowcase.text),
        outsideKeys(leakShowcaseItems, "listing")]).slice(0, 200));

    /* ---- a scoped account reads no company of another, and no contact ---- */
    const leakPlainParties = await askL("/api/parties", { headers: { cookie: leakPlainCookie } });
    const leakOwnerParties = await askL("/api/parties", { headers: { cookie: owner.cookie } });
    const leakOwnerRow = ((leakOwnerParties.body && leakOwnerParties.body.parties) || [])
      .filter(function (one) { return one.company === "Leak Secret Company"; })[0] || {};
    ok("a company's contact reaches the role that may see it and no other answer",
      leakOwnerParties.status === 200 && leakOwnerRow.contact &&
      leakOwnerRow.contact.email === "leak.secret@example.com" &&
      leakPlainParties.status === 200 &&
      leaks(leakPlainParties.text).length === 0 &&
      leakPlainParties.text.indexOf("Leak Secret Company") === -1,
      JSON.stringify([leakPlainParties.status, leaks(leakPlainParties.text),
        leakOwnerRow.contact && leakOwnerRow.contact.email]).slice(0, 200));

    /* ---- the written policy is the one table these answers were read against:
       every public rung of it carries the fields the answers showed, and the
       ladder keeps a company's contact out of every rung ---- */
    const leakPolicy = await askL("/api/disclosure-policy", { headers: { cookie: owner.cookie } });
    const leakWritten = (leakPolicy.body && leakPolicy.body.ok === true) ? leakPolicy.body : {};
    const leakKinds = leakWritten.kinds || [];
    const ladderOf = function (kind) {
      const found = leakKinds.filter(function (one) { return one.kind === kind; })[0];
      return found && found.fields ? found.fields : {};
    };
    const bannerRung = ladderOf("banner").public || [];
    const inviteRung = ladderOf("invite").public || [];
    ok("the written policy is the one table the public answers were read against",
      leakPolicy.status === 200 && leakWritten.ok === true &&
      (leakWritten.levels || []).length === 4 &&
      (leakWritten.stages || []).length === 17 &&
      leakKinds.length === 6 &&
      bannerRung.indexOf("title") !== -1 && bannerRung.indexOf("owner") === -1 &&
      inviteRung.indexOf("alias") !== -1 && inviteRung.indexOf("company") === -1 &&
      ((leakWritten.bypass || {}).families || []).join(",") ===
        "messages,negotiations,contracts,documents,disclosures" &&
      revealRules.fields("party", "contact").indexOf("email") === -1 &&
      revealRules.fields("party", "contact").indexOf("phone") === -1,
      JSON.stringify([leakPolicy.status, leakKinds.map(function (one) {
        return one.kind;
      })]).slice(0, 200));
  } catch (err) {
    ok("the leak test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* The proven risk fixes over HTTP, on a real server with no database: the session
   list of an account (a scoped role reads only its own, by uid), the full backup
   status behind its right, the sessions that end with a password change, and the
   invoice register that refuses an unknown deal, an event not in the deal's ledger,
   the wrong currency, an amount the event does not cover and a payment id already
   used on another invoice. */
async function riskFixTest() {
  const port = 8160;
  const base = "http://127.0.0.1:" + port;
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    IRX_READ_KEY: "",
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: "",
    IRX_API_KEY: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askX(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askX("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the risk-fix server starts", false, log); return; }

    const login = await askX("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    const ownerCookie = String(login.headers.get("set-cookie") || "").split(";")[0];
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerCookie };

    async function account(name, email, role, password, address) {
      const head = { "content-type": "application/json", "x-forwarded-for": address };
      const invited = await askX("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: name, email: email, role: role }) });
      const token = String((invited.body && invited.body.token) || "");
      let first = await askX("/api/accounts/accept", { method: "POST", headers: head,
        body: JSON.stringify({ token: token, password: password }) });
      let secret = "";
      if (first.status === 428) {
        secret = String((first.body && first.body.secret) || "");
        first = await askX("/api/accounts/accept", { method: "POST", headers: head,
          body: JSON.stringify({ token: token, password: password, mfaSecret: secret,
            code: mfa.code(secret, Date.now()) }) });
      }
      const signed = await askX("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1",
          "x-forwarded-for": address },
        body: JSON.stringify({ email: email, password: password,
          code: secret ? mfa.code(secret, Date.now()) : "" }) });
      return { invited: invited, accepted: first, signed: signed,
        cookie: String(signed.headers.get("set-cookie") || "").split(";")[0],
        id: String((signed.body && signed.body.account && signed.body.account.id) || "") };
    }

    const comp = await account("Cora Compliance", "cora.riskfix@example.com", "compliance",
      "cora-passage-9", "203.0.113.91");
    const mgr = await account("Mina Manager", "mina.riskfix@example.com", "manager",
      "mina-passage-9", "203.0.113.92");
    const s1 = await account("Sam Sales", "sam.one.riskfix@example.com", "sales",
      "sam-one-passage-9", "203.0.113.93");
    const s2 = await account("Sam Sales", "sam.two.riskfix@example.com", "sales",
      "sam-two-passage-9", "203.0.113.94");
    ok("the four accounts of the risk-fix test sign in",
      comp.cookie.indexOf("irx_session=") === 0 && mgr.cookie.indexOf("irx_session=") === 0 &&
      s1.cookie.indexOf("irx_session=") === 0 && s2.cookie.indexOf("irx_session=") === 0 &&
      comp.id.indexOf("USR-") === 0 && mgr.id.indexOf("USR-") === 0 &&
      s1.id.indexOf("USR-") === 0 && s2.id !== s1.id,
      JSON.stringify([comp.signed.status, mgr.signed.status, s1.signed.status,
        s2.signed.status]).slice(0, 160));

    /* ---- the session list: a scoped role reads its own sessions only ---- */
    const compList = await askX("/api/accounts/sessions", { headers: { cookie: comp.cookie } });
    ok("a compliance account without a parameter reads only its own sessions",
      compList.status === 200 && compList.body && Array.isArray(compList.body.sessions) &&
      compList.body.sessions.length >= 1 &&
      compList.body.sessions.every(function (one) { return one.uid === comp.id; }),
      compList.text.slice(0, 200));
    const compOwn = await askX("/api/accounts/sessions?account=" + encodeURIComponent(comp.id),
      { headers: { cookie: comp.cookie } });
    ok("a compliance account reads its own sessions by its uid",
      compOwn.status === 200 && compOwn.body.sessions.length >= 1 &&
      compOwn.body.sessions.every(function (one) { return one.uid === comp.id; }),
      compOwn.text.slice(0, 160));
    const compOther = await askX("/api/accounts/sessions?account=" + encodeURIComponent(s1.id),
      { headers: { cookie: comp.cookie } });
    ok("another account's sessions are refused to a scoped role with its right named",
      compOther.status === 403 && compOther.body && compOther.body.permission === "account:read" &&
      compOther.text.indexOf(s1.id) === -1,
      compOther.text.slice(0, 160));
    const compByName = await askX("/api/accounts/sessions?account=" +
      encodeURIComponent("Cora Compliance"), { headers: { cookie: comp.cookie } });
    ok("a display name is not an account id: it is refused, never matched",
      compByName.status === 403, compByName.text.slice(0, 140));
    const mgrAll = await askX("/api/accounts/sessions", { headers: { cookie: mgr.cookie } });
    ok("a manager reads the sessions of the company",
      mgrAll.status === 200 && mgrAll.body.sessions.length >= 4 &&
      mgrAll.body.sessions.some(function (one) { return one.uid === comp.id; }) &&
      mgrAll.body.sessions.some(function (one) { return one.uid === mgr.id; }) &&
      mgrAll.body.sessions.some(function (one) { return one.uid === s1.id; }) &&
      mgrAll.body.sessions.some(function (one) { return one.uid === s2.id; }),
      mgrAll.text.slice(0, 200));
    const ownerAll = await askX("/api/accounts/sessions", { headers: { cookie: ownerCookie } });
    ok("the owner reads every session of the company",
      ownerAll.status === 200 && ownerAll.body.sessions.length >= 4 &&
      ownerAll.body.sessions.some(function (one) { return one.uid === comp.id; }),
      ownerAll.text.slice(0, 160));
    const mgrUnknown = await askX("/api/accounts/sessions?account=USR-NOPE",
      { headers: { cookie: mgr.cookie } });
    ok("an unknown account is an empty list for the manager",
      mgrUnknown.status === 200 && mgrUnknown.body.sessions.length === 0,
      mgrUnknown.text.slice(0, 140));
    const ownerLong = await askX("/api/accounts/sessions?account=" + "X".repeat(81),
      { headers: { cookie: ownerCookie } });
    ok("an account id longer than 80 characters is refused",
      ownerLong.status === 400, ownerLong.text.slice(0, 140));
    const salesList = await askX("/api/accounts/sessions", { headers: { cookie: s1.cookie } });
    ok("a role without account:read is refused the session list",
      salesList.status === 403 && salesList.body &&
      salesList.body.permission === "account:read",
      salesList.text.slice(0, 140));

    /* ---- the full backup status is behind backup:read ---- */
    const salesStatus = await askX("/api/backup/status", { headers: { cookie: s1.cookie } });
    ok("the full backup status is refused to a role without backup:read",
      salesStatus.status === 403 && salesStatus.body &&
      salesStatus.body.permission === "backup:read" &&
      salesStatus.text.indexOf('"live"') === -1 && salesStatus.text.indexOf('"dev"') === -1,
      salesStatus.text.slice(0, 180));
    const mgrStatus = await askX("/api/backup/status", { headers: { cookie: mgr.cookie } });
    ok("a role with backup:read still reads the full status",
      mgrStatus.status === 200 && mgrStatus.body && mgrStatus.body.ok === true &&
      typeof mgrStatus.body.signing === "object" && mgrStatus.body.signing !== null,
      mgrStatus.text.slice(0, 160));

    /* ---- a password change ends the account's sessions ---- */
    const beforeChange = await askX("/api/state", { headers: { cookie: s1.cookie } });
    const changed = await askX("/api/accounts", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "password", id: s1.id,
        current: "sam-one-passage-9", next: "sam-one-new-pass-9" }) });
    ok("the owner changes a password and the account's sessions end with it",
      changed.status === 200 && changed.body && changed.body.ok === true &&
      changed.body.sessionsEnded >= 1,
      changed.text.slice(0, 180));
    const oldSession = await askX("/api/state", { headers: { cookie: s1.cookie } });
    const oldMe = await askX("/api/auth/me", { headers: { cookie: s1.cookie } });
    ok("the old session of that account is refused on its next request",
      beforeChange.status === 200 && oldSession.status === 401 &&
      oldMe.body && oldMe.body.signedIn === false,
      JSON.stringify([beforeChange.status, oldSession.status,
        oldMe.body && oldMe.body.signedIn]));
    const oldPass = await askX("/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1",
        "x-forwarded-for": "203.0.113.93" },
      body: JSON.stringify({ email: "sam.one.riskfix@example.com", password: "sam-one-passage-9" }) });
    const newPass = await askX("/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json", "x-irx-csrf": "1",
        "x-forwarded-for": "203.0.113.93" },
      body: JSON.stringify({ email: "sam.one.riskfix@example.com",
        password: "sam-one-new-pass-9" }) });
    ok("only the new password signs in after the change",
      oldPass.status === 401 && newPass.status === 200,
      JSON.stringify([oldPass.status, newPass.status]));
    const otherStill = await askX("/api/state", { headers: { cookie: s2.cookie } });
    ok("another account's session is not ended by the change",
      otherStill.status === 200, "status " + otherStill.status);

    /* ---- the invoice register: a deal, an event and a payment id that hold ---- */
    const noDeal = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-NOPE", currency: "USD",
        amount: 1000, dueDate: "2027-01-10" }) });
    ok("an invoice for a deal that does not exist is refused",
      noDeal.status === 404 && noDeal.text.indexOf("unknown deal") >= 0,
      noDeal.text.slice(0, 160));
    const colMain = await askX("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000005", id: "RF-E1",
        currency: "USD", amount: 5000, ref: "RF-RCPT-1" }) });
    const colOther = await askX("/api/collections", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "collect", dealId: "DEAL-000006", id: "RF-E2",
        currency: "USD", amount: 5000, ref: "RF-RCPT-2" }) });
    ok("the two ledger events of the invoice check are recorded",
      colMain.status === 200 && colOther.status === 200,
      JSON.stringify([colMain.status, colOther.status]));

    const inv = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 2500, dueDate: "2027-01-10" }) });
    const invId = String((inv.body && inv.body.invoice && inv.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invId }) });
    const payNoEvent = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invId, paymentId: "RF-P1", amount: 500,
        ref: "RF-REF-1", eventId: "RF-NOPE" }) });
    ok("a payment naming an event not in the deal's ledger is refused",
      payNoEvent.status === 400 && payNoEvent.text.indexOf("ledger") >= 0,
      payNoEvent.text.slice(0, 160));
    const payOtherDeal = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invId, paymentId: "RF-P2", amount: 500,
        ref: "RF-REF-2", eventId: "RF-E2" }) });
    ok("a payment naming another deal's event is refused",
      payOtherDeal.status === 400 &&
      payOtherDeal.text.indexOf("not in the ledger of this deal") >= 0,
      payOtherDeal.text.slice(0, 160));

    const invEur = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000006", currency: "EUR",
        amount: 2000, dueDate: "2027-01-10" }) });
    const invEurId = String((invEur.body && invEur.body.invoice &&
      invEur.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invEurId }) });
    const payWrongCurrency = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invEurId, paymentId: "RF-P3", amount: 100,
        ref: "RF-REF-3", eventId: "RF-E2" }) });
    ok("a payment whose event keeps another currency is refused",
      payWrongCurrency.status === 400 &&
      payWrongCurrency.text.indexOf("EUR") >= 0 &&
      payWrongCurrency.text.indexOf("USD") >= 0,
      payWrongCurrency.text.slice(0, 180));

    const invBig = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 6000, dueDate: "2027-01-10" }) });
    const invBigId = String((invBig.body && invBig.body.invoice &&
      invBig.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invBigId }) });
    const payOverEvent = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invBigId, paymentId: "RF-P4", amount: 6000,
        ref: "RF-REF-4", eventId: "RF-E1" }) });
    ok("a payment above what its collection event holds is refused",
      payOverEvent.status === 400 && payOverEvent.text.indexOf("supports") >= 0,
      payOverEvent.text.slice(0, 180));

    const invA = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 1200, dueDate: "2027-01-10" }) });
    const invAId = String((invA.body && invA.body.invoice && invA.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invAId }) });
    const payOk = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invAId, paymentId: "RF-PAY-1",
        amount: 1000, ref: "RF-REF-5", eventId: "RF-E1" }) });
    ok("an invoice payment backed by its deal's own collection is recorded",
      payOk.status === 200 && payOk.body && payOk.body.ok === true &&
      payOk.body.invoice.paid === 1000 && payOk.body.invoice.status === "partially_paid",
      payOk.text.slice(0, 180));

    const invB = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 1000, dueDate: "2027-01-10" }) });
    const invBId = String((invB.body && invB.body.invoice && invB.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: invBId }) });
    const payTwin = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "pay", id: invBId, paymentId: "RF-PAY-1",
        amount: 500, ref: "RF-REF-6", eventId: "RF-E1" }) });
    ok("a payment id already used on another invoice is refused with 409",
      payTwin.status === 409 && payTwin.body && payTwin.body.duplicate === true,
      payTwin.text.slice(0, 160));

    const chqInv = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", dealId: "DEAL-000005", currency: "USD",
        amount: 800, dueDate: "2027-01-10" }) });
    const chqInvId = String((chqInv.body && chqInv.body.invoice &&
      chqInv.body.invoice.id) || "");
    await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "issue", id: chqInvId }) });
    const chq = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-add", id: chqInvId, chequeNo: "RF-CHQ-1",
        bank: "Bank Melli", dueDate: "2027-02-01", amount: 500 }) });
    const chqId = String((chq.body && chq.body.cheque && chq.body.cheque.id) || "");
    const chqNoEvent = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-clear", id: chqInvId, chequeId: chqId,
        eventId: "RF-NOPE" }) });
    const chqClear = await askX("/api/invoices", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "cheque-clear", id: chqInvId, chequeId: chqId,
        eventId: "RF-E1" }) });
    ok("a cleared cheque names its deal's event and is recorded once it holds",
      chq.status === 200 && chqId.indexOf("CHQ-") === 0 &&
      chqNoEvent.status === 400 &&
      chqClear.status === 200 && chqClear.body && chqClear.body.ok === true &&
      chqClear.body.invoice.paid === 500 &&
      chqClear.body.invoice.payments.some(function (one) {
        return one.method === "cheque" && one.eventId === "RF-E1";
      }),
      JSON.stringify([chq.status, chqNoEvent.status, chqClear.status]).slice(0, 180));

    /* ---- the commission truth says when the cost file could not be read ---- */
    const truth = await askX("/api/commission?deal=DEAL-000005",
      { headers: { cookie: ownerCookie } });
    ok("the commission truth names its source and whether it is degraded",
      truth.status === 200 && truth.body && truth.body.ok === true &&
      truth.body.dealId === "DEAL-000005" &&
      truth.body.degraded === false && truth.body.confidence === "fallback" &&
      truth.body.costReadError === "",
      truth.text.slice(0, 200));

    /* ---- the owner's own password sign-in is a session record like any other:
       it is listed, a password change of the owner account ends it, the owner is
       not locked out, and revoking the owner's sessions ends it at once ---- */
    const ownerFirstSession = String((login.body && login.body.session) || "");
    const ownerAgain = await askX("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const ownerSecondCookie = String(ownerAgain.headers.get("set-cookie") || "").split(";")[0];
    const ownerSecondSession = String((ownerAgain.body && ownerAgain.body.session) || "");
    const ownerSessions = await askX("/api/accounts/sessions",
      { headers: { cookie: ownerSecondCookie } });
    const ownerSessionRows = (ownerSessions.body && ownerSessions.body.sessions) || [];
    ok("the owner's password sign-in is a session record with the owner's id",
      ownerFirstSession.indexOf("SES-") === 0 && ownerSecondSession.indexOf("SES-") === 0 &&
      ownerSessions.status === 200 &&
      ownerSessionRows.some(function (one) {
        return one.uid === "USR-OWNER" && one.id === ownerFirstSession;
      }) &&
      ownerSessionRows.some(function (one) {
        return one.uid === "USR-OWNER" && one.id === ownerSecondSession;
      }),
      ownerSessions.text.slice(0, 220));
    const ownerChanged = await askX("/api/accounts", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1",
        cookie: ownerSecondCookie },
      body: JSON.stringify({ action: "password", id: "USR-OWNER",
        current: PASSWORD, next: "fresh-passage-98" }) });
    const ownerOldCookie = await askX("/api/state", { headers: { cookie: ownerCookie } });
    const ownerSecondEnded = await askX("/api/state", { headers: { cookie: ownerSecondCookie } });
    ok("changing the owner account's password ends every owner session",
      ownerChanged.status === 200 && ownerChanged.body && ownerChanged.body.ok === true &&
      ownerChanged.body.sessionsEnded >= 2 &&
      ownerOldCookie.status === 401 && ownerSecondEnded.status === 401,
      JSON.stringify([ownerChanged.status, ownerChanged.body &&
        ownerChanged.body.sessionsEnded, ownerOldCookie.status, ownerSecondEnded.status]));
    const ownerBack = await askX("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "fresh-passage-98" }) });
    const ownerBackCookie = String(ownerBack.headers.get("set-cookie") || "").split(";")[0];
    const ownerBackState = await askX("/api/state", { headers: { cookie: ownerBackCookie } });
    ok("the owner signs in again after the change and nothing is locked",
      ownerBack.status === 200 && ownerBackState.status === 200,
      JSON.stringify([ownerBack.status, ownerBackState.status]));
    const ownerRevoked = await askX("/api/accounts/revoke", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1",
        cookie: ownerBackCookie },
      body: JSON.stringify({ uid: "USR-OWNER" }) });
    const ownerAfterRevoke = await askX("/api/state", { headers: { cookie: ownerBackCookie } });
    const ownerFinalLogin = await askX("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "fresh-passage-98" }) });
    ok("revoking the owner's sessions ends them at once and the owner can sign in again",
      ownerRevoked.status === 200 && ownerRevoked.body && ownerRevoked.body.ok === true &&
      ownerAfterRevoke.status === 401 && ownerFinalLogin.status === 200,
      JSON.stringify([ownerRevoked.status, ownerAfterRevoke.status,
        ownerFinalLogin.status]).slice(0, 160));
  } catch (err) {
    ok("the risk-fix HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Separation of duties of a cost line and its document by the stable account id,
   over HTTP on a real server with no database: two accounts with the same display
   name are two people, and one account is the same person whichever way it signed
   in (its own session or the owner's write key). No database, no real document of
   value: a small synthetic PDF in memory. */
async function costIdentityTest() {
  const port = 8161;
  const base = "http://127.0.0.1:" + port;
  const writeKey = "cost-id-write-key-9";
  const mfa = require("../server/mfa.js");
  const env = Object.assign({}, process.env, {
    PORT: String(port),
    IRX_ENV: "preview",
    OWNER_PASSWORD: PASSWORD,
    OWNER_PASSWORD_HASH: "",
    OWNER_MFA_SECRET: "",
    OWNER_EMAIL: "owner@example.com",
    OWNER_NAME: "Owner Display",
    IRX_READ_KEY: "",
    IRX_API_KEY: writeKey,
    DATABASE_URL: "",
    DATABASE_URL_DEV: "",
    BACKUP_SIGNING_KEY: "",
    TELEGRAM_BOT_TOKEN: ""
  });
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", function (chunk) { log += String(chunk); });
  child.stderr.on("data", function (chunk) { log += String(chunk); });

  async function askX(path, options) {
    const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
    let text = "";
    try { text = await res.text(); } catch (err) { text = ""; }
    let body = null;
    try { body = JSON.parse(text); } catch (err) { body = null; }
    return { status: res.status, headers: res.headers, text: text, body: body };
  }

  try {
    let up = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        if ((await askX("/api/health")).status === 200) { up = true; break; }
      } catch (err) {}
      await wait(250);
    }
    if (!up) { ok("the cost-identity server starts", false, log); return; }

    const ownerLogin = await askX("/api/auth/login", { method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD }) });
    const ownerCookie = String(ownerLogin.headers.get("set-cookie") || "").split(";")[0];
    const owner = { "content-type": "application/json", "x-irx-csrf": "1",
      cookie: ownerCookie };
    const writeHeaders = { "content-type": "application/json", "x-irx-key": writeKey,
      "x-irx-csrf": "1" };

    async function manager(email, password, address) {
      const head = { "content-type": "application/json", "x-forwarded-for": address };
      const invited = await askX("/api/accounts", { method: "POST", headers: owner,
        body: JSON.stringify({ action: "invite", name: "Same Name Manager",
          email: email, role: "manager" }) });
      const token = String((invited.body && invited.body.token) || "");
      const first = await askX("/api/accounts/accept", { method: "POST", headers: head,
        body: JSON.stringify({ token: token, password: password }) });
      const secret = String((first.body && first.body.secret) || "");
      await askX("/api/accounts/accept", { method: "POST", headers: head,
        body: JSON.stringify({ token: token, password: password, mfaSecret: secret,
          code: mfa.code(secret, Date.now()) }) });
      const signed = await askX("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1",
          "x-forwarded-for": address },
        body: JSON.stringify({ email: email, password: password,
          code: mfa.code(secret, Date.now()) }) });
      return { status: signed.status, cookie: String(signed.headers.get("set-cookie") || "").split(";")[0],
        id: String((signed.body && signed.body.account && signed.body.account.id) || ""),
        headers: { "content-type": "application/json", "x-irx-csrf": "1",
          cookie: String(signed.headers.get("set-cookie") || "").split(";")[0] } };
    }

    const mgrA = await manager("costid.a@example.com", "manager-a-passage-9", "203.0.113.95");
    const mgrB = await manager("costid.b@example.com", "manager-b-passage-9", "203.0.113.96");
    ok("two accounts with the same display name and different ids sign in",
      mgrA.status === 200 && mgrB.status === 200 &&
      mgrA.id.indexOf("USR-") === 0 && mgrB.id.indexOf("USR-") === 0 &&
      mgrA.id !== mgrB.id,
      JSON.stringify([mgrA.status, mgrB.status, mgrA.id, mgrB.id]).slice(0, 200));

    const ownerDoc = await askX("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Owner freight invoice",
        kind: "invoice", dealId: "DEAL-000005", fileName: "owner-freight.pdf",
        mime: "application/pdf",
        data: Buffer.from("owner freight invoice").toString("base64") }) });
    const ownerDocId = String((ownerDoc.body && ownerDoc.body.document &&
      ownerDoc.body.document.id) || "");
    ok("the owner uploads the invoice for the cost lines", ownerDoc.status === 200 &&
      ownerDocId.indexOf("DOC-") === 0, ownerDoc.text.slice(0, 140));

    const lineA = await askX("/api/cost", { method: "POST", headers: mgrA.headers,
      body: JSON.stringify({ action: "line-add", dealId: "DEAL-000005",
        line: { category: "freight", description: "same-name sea freight",
          provider: "A forwarder", country: "DE", basis: "fixed", amount: "120",
          currency: "USD" } }) });
    const lineAId = String((lineA.body && lineA.body.line && lineA.body.line.id) || "");
    ok("the line keeps the writer's display name and stable account id",
      lineA.status === 200 && lineA.body && lineA.body.line &&
      lineA.body.line.by === "Same Name Manager" &&
      lineA.body.line.byId === mgrA.id,
      lineA.text.slice(0, 220));

    const selfVerify = await askX("/api/cost", { method: "POST", headers: mgrA.headers,
      body: JSON.stringify({ action: "line-verify", dealId: "DEAL-000005",
        lineId: lineAId, documentId: ownerDocId }) });
    ok("the manager cannot verify the line it wrote itself",
      selfVerify.status === 400 &&
      selfVerify.text.indexOf("verified by someone else") >= 0,
      selfVerify.text.slice(0, 180));

    const otherVerify = await askX("/api/cost", { method: "POST", headers: mgrB.headers,
      body: JSON.stringify({ action: "line-verify", dealId: "DEAL-000005",
        lineId: lineAId, documentId: ownerDocId, source: "another person, same name" }) });
    ok("another account with the same display name verifies the line by its id",
      otherVerify.status === 200 && otherVerify.body && otherVerify.body.ok === true &&
      otherVerify.body.line.byId === mgrA.id &&
      otherVerify.body.line.verifiedById === mgrB.id,
      otherVerify.text.slice(0, 200));

    const mgrADoc = await askX("/api/documents", { method: "POST", headers: mgrA.headers,
      body: JSON.stringify({ action: "create", title: "Manager A clearing invoice",
        kind: "invoice", dealId: "DEAL-000005", fileName: "manager-a-clearing.pdf",
        mime: "application/pdf",
        data: Buffer.from("manager a clearing invoice").toString("base64") }) });
    const mgrADocId = String((mgrADoc.body && mgrADoc.body.document &&
      mgrADoc.body.document.id) || "");
    const lineOwner = await askX("/api/cost", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "line-add", dealId: "DEAL-000005",
        line: { category: "customs", description: "owner clearing line",
          provider: "A broker", country: "DE", basis: "fixed", amount: "80",
          currency: "USD" } }) });
    const lineOwnerId = String((lineOwner.body && lineOwner.body.line &&
      lineOwner.body.line.id) || "");
    ok("the owner's session writes a line with the owner's fixed id",
      lineOwner.status === 200 && lineOwner.body && lineOwner.body.line &&
      lineOwner.body.line.byId === "USR-OWNER", lineOwner.text.slice(0, 200));

    const sameOwnerByKey = await askX("/api/cost", { method: "POST", headers: writeHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: "DEAL-000005",
        lineId: lineOwnerId, documentId: mgrADocId }) });
    ok("the write key is a service credential, not the owner, and is refused the cost route",
      sameOwnerByKey.status === 403 && sameOwnerByKey.body &&
      sameOwnerByKey.body.permission === "cost:write",
      sameOwnerByKey.text.slice(0, 200));

    const ownerUpload = await askX("/api/documents", { method: "POST", headers: owner,
      body: JSON.stringify({ action: "create", title: "Owner uploaded clearing invoice",
        kind: "invoice", dealId: "DEAL-000005", fileName: "owner-upload.pdf",
        mime: "application/pdf",
        data: Buffer.from("owner uploaded clearing").toString("base64") }) });
    const ownerUploadId = String((ownerUpload.body && ownerUpload.body.document &&
      ownerUpload.body.document.id) || "");
    const lineForDoc = await askX("/api/cost", { method: "POST", headers: mgrA.headers,
      body: JSON.stringify({ action: "line-add", dealId: "DEAL-000005",
        line: { category: "insurance", description: "owner-uploaded-document line",
          provider: "An insurer", country: "DE", basis: "fixed", amount: "60",
          currency: "USD" } }) });
    const lineForDocId = String((lineForDoc.body && lineForDoc.body.line &&
      lineForDoc.body.line.id) || "");
    const ownUploadByKey = await askX("/api/cost", { method: "POST", headers: writeHeaders,
      body: JSON.stringify({ action: "line-verify", dealId: "DEAL-000005",
        lineId: lineForDocId, documentId: ownerUploadId }) });
    ok("the write key cannot act as the owner on the cost route",
      ownerUpload.status === 200 && lineForDoc.status === 200 &&
      ownUploadByKey.status === 403 && ownUploadByKey.body &&
      ownUploadByKey.body.permission === "cost:write",
      ownUploadByKey.text.slice(0, 220));
    const writeProbe = await askX("/api/action", { method: "POST", headers: writeHeaders,
      body: JSON.stringify({ type: "write-key-probe", requestId: "write-key-probe-1" }) });
    ok("the write key keeps its explicit action route and is not refused as an owner-only caller",
      writeProbe.status !== 401 && writeProbe.status !== 403,
      writeProbe.text.slice(0, 180));
  } catch (err) {
    ok("the cost-identity HTTP test completes", false, err && err.message);
  } finally {
    child.kill("SIGKILL");
  }
}

/* Decision 01: with a missing or invalid MFA vault key no new secret is written
   in plaintext. The failure is a 503 naming the key, and the account stays
   unchanged rather than being saved with a plaintext secret. */
async function mfaKeyFailureTest() {
  const mfa = require("../server/mfa.js");
  const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const variants = [
    { name: "invalid", key: "not-a-valid-key", port: 8107 },
    { name: "missing", key: "", port: 8108 }
  ];
  for (const variant of variants) {
    const base = "http://127.0.0.1:" + variant.port;
    const env = Object.assign({}, process.env, {
      PORT: String(variant.port), IRX_ENV: "preview", OWNER_PASSWORD: PASSWORD,
      OWNER_PASSWORD_HASH: "", OWNER_MFA_SECRET: SECRET, OWNER_EMAIL: "owner@example.com",
      IRX_READ_KEY: "", IRX_API_KEY: "", DATABASE_URL: "", DATABASE_URL_DEV: "",
      BACKUP_SIGNING_KEY: "", IRX_MFA_KEY: variant.key
    });
    const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
      env: env, stdio: ["ignore", "pipe", "pipe"]
    });
    let log = "";
    child.stdout.on("data", function (chunk) { log += String(chunk); });
    child.stderr.on("data", function (chunk) { log += String(chunk); });
    async function askK(path, options) {
      const res = await fetch(base + path, Object.assign({ redirect: "manual" }, options || {}));
      let text = "";
      try { text = await res.text(); } catch (err) { text = ""; }
      let body = null;
      try { body = JSON.parse(text); } catch (err) { body = null; }
      return { status: res.status, headers: res.headers, text: text, body: body };
    }
    try {
      let up = false;
      for (let i = 0; i < 60; i += 1) {
        try {
          if ((await askK("/api/health")).status === 200) { up = true; break; }
        } catch (err) {}
        await wait(250);
      }
      if (!up) { ok("the MFA key-failure server (" + variant.name + ") starts", false, log); continue; }
      const owner = await askK("/api/auth/login", { method: "POST",
        headers: { "content-type": "application/json", "x-irx-csrf": "1" },
        body: JSON.stringify({ password: PASSWORD, code: mfa.code(SECRET, Date.now()) }) });
      const cookie = String(owner.headers.get("set-cookie") || "").split(";")[0];
      ok("with an " + variant.name + " MFA key the owner still signs in from the key card",
        owner.status === 200 && cookie.indexOf("irx_session=") === 0,
        "status " + owner.status + " " + owner.text.slice(0, 100));
      const write = { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie };
      const invited = await askK("/api/accounts", { method: "POST", headers: write,
        body: JSON.stringify({ action: "invite", name: "Key Check Manager",
          email: "key.manager@example.com", role: "manager" }) });
      const token = String((invited.body && invited.body.token) || "");
      const first = await askK("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token, password: "copper-kettle-9" }) });
      const secret = String((first.body && first.body.secret) || "");
      const second = await askK("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: token, password: "copper-kettle-9",
          mfaSecret: secret, code: mfa.code(secret, Date.now()) }) });
      ok("with an " + variant.name + " MFA key a new account secret is refused with 503 and no plaintext commit",
        invited.status === 200 && first.status === 428 && secret.length >= 10 &&
        second.status === 503 && second.body &&
        second.body.code === "mfa_key_unavailable",
        JSON.stringify([invited.status, first.status, second.status,
          second.body && second.body.code]).slice(0, 180));
      const list = await askK("/api/accounts", { headers: { cookie: cookie } });
      const pendingManager = ((list.body && list.body.accounts) || []).filter(function (one) {
        return one && one.email === "key.manager@example.com";
      })[0] || {};
      ok("with an " + variant.name + " MFA key the refused account stays inactive without a secret",
        list.status === 200 && pendingManager.active === false &&
        pendingManager.mfa === false,
        JSON.stringify(pendingManager).slice(0, 160));
      const salesInvite = await askK("/api/accounts", { method: "POST", headers: write,
        body: JSON.stringify({ action: "invite", name: "Key Check Sales",
          email: "key.sales@example.com", role: "sales" }) });
      const salesToken = String((salesInvite.body && salesInvite.body.token) || "");
      const salesAccept = await askK("/api/accounts/accept", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: salesToken, password: "cotton-market-7" }) });
      const salesId = String((salesAccept.body && salesAccept.body.account &&
        salesAccept.body.account.id) || "");
      const start = await askK("/api/accounts", { method: "POST", headers: write,
        body: JSON.stringify({ action: "mfa-start", id: salesId }) });
      const salesSecret = String((start.body && start.body.secret) || "");
      const confirm = await askK("/api/accounts", { method: "POST", headers: write,
        body: JSON.stringify({ action: "mfa-confirm", id: salesId, secret: salesSecret,
          code: mfa.code(salesSecret, Date.now()) }) });
      ok("with an " + variant.name + " MFA key confirming a second factor is refused with 503 and still mfa false",
        salesAccept.status === 200 && start.status === 200 && salesSecret.length >= 10 &&
        confirm.status === 503 && confirm.body && confirm.body.code === "mfa_key_unavailable",
        JSON.stringify([salesAccept.status, start.status, confirm.status,
          confirm.body && confirm.body.code]).slice(0, 180));
      const listAfter = await askK("/api/accounts", { headers: { cookie: cookie } });
      const salesAfter = ((listAfter.body && listAfter.body.accounts) || []).filter(function (one) {
        return one && one.id === salesId;
      })[0] || {};
      ok("with an " + variant.name + " MFA key the sales account stays without a stored secret",
        listAfter.status === 200 && salesAfter.mfa === false,
        JSON.stringify(salesAfter).slice(0, 160));
    } catch (err) {
      ok("the MFA key-failure HTTP test (" + variant.name + ") completes", false,
        (err && err.message) || err);
    } finally {
      child.kill("SIGKILL");
    }
  }
}

main().catch(function (err) {
  console.error("[irx] http test failed:", (err && err.message) || err);
  process.exit(1);
});
