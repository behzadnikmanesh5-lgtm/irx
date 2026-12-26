/* IRX — the async gate of the self-test: a failing async check must end the run
   non-zero. This runs the real tools/selftest.js with one async failure forced
   (IRX_SELFTEST_FORCE_ASYNC_FAIL=1) and requires both a non-zero exit code and the
   forced check named in the failure report. A passing run is the CI step itself.
   No database, no network, no key card; nothing is written. */
const { spawnSync } = require("child_process");
const nodePath = require("path");

const out = spawnSync(process.execPath, [nodePath.join(__dirname, "selftest.js")], {
  env: Object.assign({}, process.env, { IRX_SELFTEST_FORCE_ASYNC_FAIL: "1" }),
  encoding: "utf8", timeout: 120000
});
const text = String(out.stderr || "") + "\n" + String(out.stdout || "");
const named = text.indexOf("forced async failure for the gate check") >= 0;
if (out.status === 0 || !named) {
  console.error("[irx] selftest gate FAILED: status " + out.status +
    " named=" + named + " :: " + text.slice(-400));
  process.exit(1);
}
console.log("[irx] selftest gate: a failing async check ends the self-test non-zero");
