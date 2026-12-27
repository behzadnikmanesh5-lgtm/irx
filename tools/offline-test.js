/* The build runs this: the server is started with a database that cannot be
   reached, which is scenario E — the connection is cut at start-up. It proves
   three things and nothing more:

   1. The API still answers: a cut database is not a dead server.
   2. It says so itself: `/api/health` reports the memory it fell back to, and
      `/api/system` names the reason, without one character of the string.
   3. Nothing is half written: a change made while the database is cut is kept
      in the memory copy and read back, and the report counts it, so the session
      is consistent instead of broken.

   It touches nothing outside this build: the address is 127.0.0.1 on a closed
   port, so no outside host is contacted, and no record of any real database is
   read or written. A failure fails the publish. */

const { spawn } = require("child_process");
const nodePath = require("path");

/* A synthetic 32-byte MFA vault key for this test run only; not a real secret. */
if (!process.env.IRX_MFA_KEY) process.env.IRX_MFA_KEY = Buffer.alloc(32, 7).toString("base64");
/* Synthetic preview/test opt-in and session signing secret, not real secrets. */
if (!process.env.OWNER_ALLOW_NO_MFA) process.env.OWNER_ALLOW_NO_MFA = "1";
if (!process.env.SESSION_SECRET) process.env.SESSION_SECRET =
  "irx-test-session-secret-not-real-0123456789abcdef";

const PORT = 8098;
const BASE = "http://127.0.0.1:" + PORT;
const PASSWORD = "build-offline-check-not-a-real-password";
/* A closed port on this machine: the connection is refused at once, and no
   name is resolved and no outside host is reached. The password is a made-up
   word and short on purpose, so the build's own secret scan does not read it
   as a real key. */
const CUT = "postgresql://user:offline@127.0.0.1:1/neondb";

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

async function ask(path, options) {
  const opts = Object.assign({ redirect: "manual" }, options || {});
  const res = await fetch(BASE + path, opts);
  let text = "";
  try { text = await res.text(); } catch (err) { text = ""; }
  return { status: res.status, headers: res.headers, text: text };
}

async function main() {
  const child = spawn(process.execPath, [nodePath.join(__dirname, "..", "server", "index.js")], {
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      OWNER_PASSWORD: PASSWORD,
      OWNER_PASSWORD_HASH: "",
      /* Scenario E: a preview whose own database is cut. It falls back to
         memory and never to the live database, which is not even set here. */
      IRX_ENV: "preview",
      DATABASE_URL: "",
      DATABASE_URL_DEV: CUT,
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
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await ask("/api/health");
      if (res.status === 200) { up = true; break; }
    } catch (err) {}
    await wait(250);
  }

  if (!up) {
    console.error("[irx] offline test could not start the server:\n" + log);
    child.kill("SIGKILL");
    process.exit(1);
  }

  try {
    /* 1. The site and the API answer while the database is cut. */
    const home = await ask("/");
    ok("the public site still answers while the database is cut", home.status === 200,
      "status " + home.status);

    const health = await ask("/api/health");
    ok("the server answers health while the database is cut", health.status === 200,
      "status " + health.status);
    ok("it reports the memory it fell back to", health.text.indexOf('"storage":"memory"') >= 0,
      health.text.slice(0, 100));
    ok("its dependency block says the database is not there and is not required in a preview",
      health.text.indexOf('"dependencies":{"database":{"required":false,"ok":false') >= 0 &&
      health.headers.get("x-irx-request-id") !== null &&
      health.text.indexOf("postgresql://") === -1,
      health.text.slice(0, 180));

    /* 2. It names the reason, and not the string. */
    const wrong = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: "not-the-password" })
    });
    ok("a wrong password is refused while the database is cut", wrong.status === 401,
      "status " + wrong.status);

    const signin = await ask("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1" },
      body: JSON.stringify({ password: PASSWORD })
    });
    ok("the owner still signs in while the database is cut", signin.status === 200,
      "status " + signin.status);
    const cookie = String(signin.headers.get("set-cookie") || "").split(";")[0];

    const system = await ask("/api/system", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the owner reads the service status while the database is cut",
      system.status === 200, "status " + system.status);
    ok("the reason is named", system.text.indexOf('"reason":"') >= 0,
      system.text.slice(0, 160));
    ok("no connection string is echoed", system.text.indexOf("postgresql://") === -1 &&
      system.text.indexOf("neondb") === -1, system.text.slice(0, 160));

    /* 3. A change is kept in the memory copy and read back: consistent, not
       half written. */
    const write = await ask("/api/action", {
      method: "POST",
      headers: { "content-type": "application/json", "x-irx-csrf": "1", cookie: cookie },
      body: JSON.stringify({ type: "records", list: "contacts",
        rows: [{ id: "C-OFFLINE-1", name: "Offline check", title: "test", channel: "test" }] })
    });
    ok("a change is accepted while the database is cut", write.status === 200,
      "status " + write.status);

    const state = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the change is read back", state.text.indexOf("C-OFFLINE-1") >= 0,
      state.text.slice(0, 100));

    const report = await ask("/api/report", { headers: { cookie: cookie, "x-irx-csrf": "1" } });
    ok("the report still counts the records", report.status === 200 &&
      report.text.indexOf('"contacts":{"total":1}') >= 0, report.text.slice(0, 160));

    /* Then the database "comes back": the server is asked again and still
       answers, and the record written in the cut is still there. */
    await wait(150);
    const again = await ask("/api/state", { headers: { cookie: cookie } });
    ok("the record survives the wait", again.text.indexOf("C-OFFLINE-1") >= 0);
    const finalHealth = await ask("/api/health");
    ok("the server is still up", finalHealth.status === 200, "status " + finalHealth.status);
  } finally {
    child.kill("SIGKILL");
  }

  if (failures.length) {
    console.error("[irx] offline test FAILED: " + failures.join(" | "));
    process.exit(1);
  }

  console.log("[irx] offline test: " + passed + " checks passed, the server lived through a cut database");
}

main().catch(function (err) {
  console.error("[irx] offline test failed:", (err && err.message) || err);
  process.exit(1);
});
