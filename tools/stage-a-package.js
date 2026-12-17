/* IRX — the Stage A hand-over package: a complete copy of this working tree,
   every file as it stands, with a manifest of its own, so the Stage A suites
   can be run on another machine with Node 22 and nothing from this chat.

   Why it copies the tree and not a diff: the working tree carries files that
   are not in git yet — tools/store-test.js, server/scope.js, tools/outbox-test.js,
   server/parties.js, .github/workflows/ci.yml and others. A diff of the tracked
   files leaves them out, and the suites would fail on the machine that ran it.

   What it leaves out: .git, node_modules, _site, .cache and the package folder
   itself — none of them is source; node_modules is rebuilt by `npm install`
   where a package is really needed (the gap test needs none: it hands its own
   stand-in in place of `pg`).

   Usage:
     node tools/stage-a-package.js [--out <folder>] [--force]
     node tools/stage-a-package.js --check <folder>

   The default folder is a sibling of this repository (`../irx-stage-a-package`),
   outside it, so the package is never picked up by git or by the publish
   allowlist. `--check` compares every file of a package with its manifest
   (size and sha256) and names any file missing, changed or added. */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SKIP = [".git", "node_modules", "_site", ".cache", "stage-a-package"];
const MANIFEST = "PACKAGE-MANIFEST.json";
const RUNSHEET = "RUN-STAGE-A.md";

function sha256(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function walk(directory, base, out) {
  fs.readdirSync(directory, { withFileTypes: true }).forEach(function (entry) {
    if (SKIP.indexOf(entry.name) !== -1) return;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) { walk(full, base, out); return; }
    out.push(path.relative(base, full).split(path.sep).join("/"));
  });
  return out;
}

/* The commit this working tree sits on, read from .git when it is there: the
   manifest says what the package was copied from, and the changes on top of it
   are the files the manifest lists. */
function head() {
  try {
    const git = path.join(ROOT, ".git");
    const pointer = fs.readFileSync(path.join(git, "HEAD"), "utf8").trim();
    if (pointer.indexOf("ref:") !== 0) return pointer.slice(0, 40);
    const ref = pointer.slice(4).trim();
    const loose = path.join(git, ref);
    if (fs.existsSync(loose)) return fs.readFileSync(loose, "utf8").trim().slice(0, 40);
    const packed = path.join(git, "packed-refs");
    if (fs.existsSync(packed)) {
      const line = fs.readFileSync(packed, "utf8").split(/\r?\n/)
        .filter(function (one) { return one.indexOf(" " + ref) > 0; })[0];
      if (line) return line.split(" ")[0];
    }
  } catch (err) { return ""; }
  return "";
}

function runsheet(headText, count) {
  return [
    "# IRX — Stage A: independent verification package",
    "",
    "What this folder is: a complete copy of the working tree as it stood when",
    "this package was made (" + count + " source files, HEAD " +
      (headText || "unknown") + " plus the changes on top of it). Every file is",
    "here, tracked or not and modified or not — a file that is not in git (such",
    "as tools/store-test.js, tools/outbox-test.js, tools/stage-a-gap-test.js,",
    "tools/standin-pg.js, tools/stage-a-child.js, tools/stage-a-package.js,",
    "server/scope.js, server/parties.js and .github/workflows/ci.yml) is in it",
    "too, so a diff alone would have been incomplete.",
    "",
    "Manifest and checksums (writes PACKAGE-MANIFEST.json with each file's size",
    "and SHA-256 from the folder, and verifies it):",
    "",
    "```",
    "node tools/stage-a-package.js --manifest .",
    "node tools/stage-a-package.js --check .",
    "```",
    "",
    "## Required",
    "",
    "- Node.js 22 (the version the Dockerfile and `.github/workflows/ci.yml`",
    "  use). Check it with `node --version` (expect `v22.x.y`).",
    "- Install the one dependency the suites need, inside this folder:",
    "",
    "```",
    "npm install --omit=dev --no-audit --no-fund",
    "```",
    "",
    "  Why: `tools/selftest.js` loads `server/backup.js`, and `server/backup.js`",
    "  requires `pg` at its top level (`tools/migration-check.js` does the same);",
    "  without it `selftest.js` stops at `require(\"pg\")`. `tools/store-test.js`,",
    "  `tools/outbox-test.js`, `tools/http-test.js` and",
    "  `tools/stage-a-gap-test.js` need no package, no database, no network and",
    "  no key card: `http-test.js` starts the server on 127.0.0.1 with no",
    "  database URL, so the server never loads `pg`, and the gap test hands its",
    "  own stand-in in place of `pg`.",
    "",
    "## The four commands, in this order",
    "",
    "```",
    "node tools/selftest.js",
    "node tools/store-test.js",
    "node tools/http-test.js",
    "node tools/stage-a-gap-test.js",
    "```",
    "",
    "For each one record: the exact command, `node --version`, the exit code",
    "(0 = passed) and the last line of output (`[irx] …` or `FAILED`). A suite",
    "that has not run is NOT RUN, never PASS.",
    "",
    "## The four different things — not equivalent",
    "",
    "| # | What | What it runs | What it proves | What it is NOT |",
    "|---|------|--------------|----------------|----------------|",
    "| 1 | Process restart with a JSON-file stand-in | `stage-a-gap-test.js` → `stage-a-child.js` + `standin-pg.js` | the store's repeat detection from the Outbox row after a new process (empty memory) reads the rows from the JSON file | not PostgreSQL: no SQL engine, no constraints, no real transaction, no second writer |",
    "| 2 | Real PostgreSQL persistence | a real database with migrations 001–003 (004/005 if approved) applied | that rows really survive a restart in PostgreSQL | NOT RUN — needs a real database; no test for it is in this package |",
    "| 3 | Simulated \"no trade tables\" test | `stage-a-gap-test.js` step `refuse-trade` (`trade:false` in the stand-in) | `store.changeWith` / `store.send` refuse before a single statement is written; document, version and rows unchanged; a non-trade change (a buyer) still works | not PostgreSQL: it proves the store's own guard, not a server's \"relation does not exist\" error |",
    "| 4 | Direct test on real PostgreSQL | a real database without the trade tables | that PostgreSQL itself aborts the transaction and leaves nothing | NOT RUN and not prepared here: needs owner authorisation and a real database |",
    "",
    "These four are not interchangeable: a pass in 1 or 3 is not a pass in 2 or 4.",
    "",
    "## Stage state",
    "",
    "Stage A is open; Stage B stays closed until the real results of the four",
    "commands above are received and reviewed.",
    ""
  ].join("\n");
}

function build(outFolder, force) {
  const target = path.resolve(outFolder);
  if (fs.existsSync(target)) {
    if (!force) {
      console.error("[irx] stage-a-package: " + target +
        " already exists; pass --force to replace it or --out to choose another folder");
      process.exit(1);
    }
    fs.rmSync(target, { recursive: true, force: true });
  }
  const files = walk(ROOT, ROOT, []).filter(function (one) {
    return one !== MANIFEST && one !== RUNSHEET;
  }).sort();
  const manifest = { createdAt: new Date().toISOString(), node: process.version,
    head: head(), source: ROOT, files: [] };
  files.forEach(function (one) {
    const from = path.join(ROOT, one);
    const to = path.join(target, one);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    const body = fs.readFileSync(from);
    manifest.files.push({ path: one, size: body.length, sha256: sha256(body) });
  });
  fs.writeFileSync(path.join(target, MANIFEST), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(target, RUNSHEET), runsheet(manifest.head, files.length));
  const bytes = manifest.files.reduce(function (sum, one) { return sum + one.size; }, 0);
  console.log("[irx] stage-a-package: " + files.length + " files, " + bytes +
    " bytes, copied to " + target);
  console.log("[irx] stage-a-package: manifest " + MANIFEST + ", instructions " + RUNSHEET);
  console.log("[irx] stage-a-package: nothing was deleted and nothing in the repository changed");
}

function check(folder) {
  const target = path.resolve(folder);
  const manifestFile = path.join(target, MANIFEST);
  if (!fs.existsSync(manifestFile)) {
    console.error("[irx] stage-a-package --check: " + MANIFEST + " is not in " + target);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const seen = {};
  const failures = [];
  (manifest.files || []).forEach(function (one) {
    seen[one.path] = true;
    const file = path.join(target, one.path);
    if (!fs.existsSync(file)) { failures.push("missing: " + one.path); return; }
    const body = fs.readFileSync(file);
    if (body.length !== one.size || sha256(body) !== one.sha256) {
      failures.push("changed: " + one.path);
    }
  });
  walk(target, target, []).forEach(function (one) {
    if (one === MANIFEST || one === RUNSHEET) return;
    if (!seen[one]) failures.push("added: " + one);
  });
  if (failures.length) {
    console.error("[irx] stage-a-package --check FAILED: " + failures.join(" | "));
    process.exit(1);
  }
  console.log("[irx] stage-a-package --check: " + (manifest.files || []).length +
    " files match the manifest");
}

/* Record the manifest of a package that was copied by hand (not by build), so
   the same `--check` can prove it after a transfer: each source file's size
   and SHA-256, read from the folder itself. The manifest is not a proof that
   the files are right — it only fixes them, so a changed or lost file is named
   after the copy travels. */
function manifest(folder) {
  const target = path.resolve(folder);
  if (!fs.existsSync(target)) {
    console.error("[irx] stage-a-package --manifest: the folder does not exist: " + target);
    process.exit(1);
  }
  const files = walk(target, target, []).filter(function (one) {
    return one !== MANIFEST && one !== RUNSHEET;
  }).sort();
  const out = { createdAt: new Date().toISOString(), node: process.version,
    head: head(), source: target, files: [] };
  files.forEach(function (one) {
    const body = fs.readFileSync(path.join(target, one));
    out.files.push({ path: one, size: body.length, sha256: sha256(body) });
  });
  fs.writeFileSync(path.join(target, MANIFEST), JSON.stringify(out, null, 2));
  const bytes = out.files.reduce(function (sum, one) { return sum + one.size; }, 0);
  console.log("[irx] stage-a-package --manifest: " + files.length + " files, " +
    bytes + " bytes, recorded in " + path.join(target, MANIFEST));
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf("--check") !== -1) {
    const folder = argv[argv.indexOf("--check") + 1];
    if (!folder) {
      console.error("[irx] stage-a-package --check needs the package folder");
      process.exit(1);
    }
    check(folder);
    return;
  }
  if (argv.indexOf("--manifest") !== -1) {
    const folder = argv[argv.indexOf("--manifest") + 1];
    if (!folder) {
      console.error("[irx] stage-a-package --manifest needs the package folder");
      process.exit(1);
    }
    manifest(folder);
    return;
  }
  const at = argv.indexOf("--out");
  const chosen = at !== -1 ? String(argv[at + 1] || "") : "";
  if (at !== -1 && !chosen) {
    console.error("[irx] stage-a-package --out needs a folder");
    process.exit(1);
  }
  build(chosen || path.resolve(ROOT, "..", "irx-stage-a-package"),
    argv.indexOf("--force") !== -1);
}

main();
