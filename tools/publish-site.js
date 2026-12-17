/* IRX — the site's publish output, built from the one allowlist.
   A rule on a URL only hides a name; the file under it is still published, so a
   second spelling of that name can reach it. This builds the output from a list
   instead: a file that is not named in tools/site-files.js is not copied at all,
   so no URL — no capital letter, no encoding, no doubled slash — can find it.

   It writes `_site/` and nothing else. `--check` builds it, proves it, and
   removes it again, so the build can prove the allowlist without keeping a
   second copy of the site in the image.

   The list, the output folder and the command are read from one module, so the
   two hosts' own configuration and this build cannot drift apart. */

const fs = require("fs");
const path = require("path");
const site = require("./site-files.js");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, site.SITE_DIR);
const CHECK = process.argv.indexOf("--check") !== -1;

const failures = [];

function missing(relative) {
  return !fs.existsSync(path.join(ROOT, relative));
}

function walk(directory, list) {
  fs.readdirSync(directory, { withFileTypes: true }).forEach(function (entry) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) { walk(full, list); return; }
    list.push(path.relative(OUT, full).split(path.sep).join("/"));
  });
  return list;
}

/* A fresh folder, so a file left by an earlier build cannot be published. */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

/* The pages built from content.js go straight into the output, at the paths the
   site already links to, so nothing has to be copied afterwards. */
process.env.IRX_OUT = site.SITE_DIR;
require("./pages.js");

/* The files the site itself is made of, copied as they are. */
site.FILES.forEach(function (file) {
  if (missing(file)) {
    failures.push(file + " is in the allowlist and is not in the project");
    return;
  }
  fs.copyFileSync(path.join(ROOT, file), path.join(OUT, file));
});

site.FOLDERS.forEach(function (folder) {
  if (missing(folder)) {
    failures.push(folder + "/ is in the allowlist and is not in the project");
    return;
  }
  fs.cpSync(path.join(ROOT, folder), path.join(OUT, folder), { recursive: true });
});

/* The proof: every file in the output, read as a path, must pass. */
const published = walk(OUT, []);
published.forEach(function (file) {
  const segments = file.toLowerCase().split("/");
  const forbidden = segments.filter(function (segment) {
    return site.FORBIDDEN.indexOf(segment) !== -1;
  });
  if (forbidden.length) failures.push(file + " is in the output");
});

site.NEEDED.forEach(function (file) {
  if (!fs.existsSync(path.join(OUT, file))) failures.push(file + " is missing from the output");
});

/* A document is a file the site does not need: no .md and no dot-file is
   published, whatever a later change adds to the repository. */
published.forEach(function (file) {
  const name = file.split("/").pop();
  if (/\.md$/i.test(name)) failures.push(file + " is a document in the output");
  if (/^\./.test(name)) failures.push(file + " is a hidden file in the output");
});

if (CHECK) fs.rmSync(OUT, { recursive: true, force: true });

if (failures.length) {
  console.error("[irx] publish site FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] publish site: " + published.length + " files, " +
  "no document, no tool and no server file" + (CHECK ? " (checked and removed)" : " in " + site.SITE_DIR + "/"));
