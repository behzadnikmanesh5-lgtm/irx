/* IRX — the one allowlist of the site.
   Both hosts publish the same thing, so the list lives here once: `_site` is
   built from these names only, and the tests read the same names, so what is
   allowed, what is built and what is asked for cannot drift apart.

   The output folder and the command are here too, because the two hosts' own
   configuration files name them, and a name typed twice is a name that can differ
   once. */

const SITE_DIR = "_site";
const COMMAND = "node tools/publish-site.js";

/* The site's own files, named one by one. */
const FILES = ["index.html", "irx.html", "irx-command.html", "irx-trade.html", "irx-data.js",
  "irx-error.js", "app.js", "content.js", "styles.css"];

/* The folders that hold what those files load. */
const FOLDERS = ["images", "vendor", "shared"];

/* Written from content.js at build time, into the output directly: the
   products in both languages, the markets, the countries and the `fa/` folder
   of the Persian pages. */
const BUILT = ["products", "markets", "countries", "fa", "sitemap.xml", "robots.txt"];

/* A first segment that must never be in the output, whatever its case. */
const FORBIDDEN = ["docs", "tools", "server", ".github", ".git", "node_modules",
  "backups", ".env"];

/* What must be there when the build is done, or the site is broken. */
const NEEDED = ["index.html", "styles.css", "app.js", "content.js",
  "irx-command.html", "irx-trade.html", "irx-data.js", "vendor/three.min.js", "shared/p1.js",
  "images/hero-ship.jpg", "products/index.html", "fa/products/index.html",
  "markets/index.html", "fa/markets/index.html", "countries/index.html",
  "fa/countries/index.html", "sitemap.xml", "robots.txt"];

module.exports = { SITE_DIR: SITE_DIR, COMMAND: COMMAND, FILES: FILES,
  FOLDERS: FOLDERS, BUILT: BUILT, FORBIDDEN: FORBIDDEN, NEEDED: NEEDED };
