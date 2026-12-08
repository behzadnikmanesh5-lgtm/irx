/* IRX — the pages the build writes from `content.js` are checked here, before
   they are published: one page for every product, a catalogue that links to all
   of them, a sitemap that lists each of them once, and a robots file that keeps
   the owner's own screens and the private folders out of a search index.

   It only reads what the build wrote; it never rewrites a page, so the site the
   owner approved stays as it is. A failure fails the publish instead of reaching
   a customer as a page that does not exist or a sitemap that points at nothing. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const failures = [];
let passed = 0;

function ok(name, condition, detail) {
  if (condition) {
    passed += 1;
    return;
  }
  failures.push(name + (detail ? " (" + String(detail).slice(0, 120) + ")" : ""));
}

function read(file) {
  try {
    return fs.readFileSync(path.join(ROOT, file), "utf8");
  } catch (err) {
    return "";
  }
}

function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 64);
}

const source = read("content.js");
const load = new Function(source + "\nreturn { PRODUCTS: PRODUCTS, SITE: SITE };\n");
const data = load();
const products = data.PRODUCTS || [];
const site = data.SITE || {};

/* The pages the build just wrote. */
const catalogue = read("products/index.html");
const sitemap = read("sitemap.xml");
const robots = read("robots.txt");
const home = read("index.html");

ok("the catalogue was written", catalogue.length > 2000, catalogue.length);
ok("the sitemap was written", sitemap.length > 200, sitemap.length);
ok("the robots file was written", robots.length > 40, robots.length);
ok("the site's own home page was not rewritten by the generator", home.length > 2000, home.length);

/* One page for every product, and no two products sharing a page. */
const slugs = products.map(function (product) { return slug(product.name); });
ok("two products do not share one page", new Set(slugs).size === slugs.length);
ok("there is a product to check", products.length > 0, products.length);

const missingPages = [];
const thinPages = [];
products.forEach(function (product) {
  const name = slug(product.name);
  const page = read("products/" + name + ".html");
  if (page.length < 500) {
    missingPages.push(name);
    return;
  }
  const good = page.indexOf("<title>" + product.name.replace(/&/g, "&amp;")) >= 0 &&
    page.indexOf('rel="canonical"') >= 0 &&
    page.indexOf("application/ld+json") >= 0 &&
    page.indexOf('lang="en"') >= 0 &&
    page.indexOf('name="description"') >= 0;
  /* A page without its specs is a page a buyer cannot judge a lot by. */
  const specs = (product.specs || []).filter(function (row) {
    return page.indexOf(String(row[0])) >= 0;
  }).length;
  if (!good || specs < (product.specs || []).length) thinPages.push(name);
  if (!page) missingPages.push(name);
});

ok("every product has a page", missingPages.length === 0, missingPages.join(", "));
ok("every page has its title, description, canonical and specs",
  thinPages.length === 0, thinPages.join(", "));

/* The catalogue links to every page, and to nothing that was not written. */
const unlinked = products.filter(function (product) {
  return catalogue.indexOf("/products/" + slug(product.name) + ".html") === -1;
}).map(function (product) { return slug(product.name); });
ok("the catalogue links to every product", unlinked.length === 0, unlinked.join(", "));

const deadLinks = [];
catalogue.replace(/href="\/products\/([a-z0-9-]+)\.html"/g, function (all, name) {
  if (!fs.existsSync(path.join(ROOT, "products", name + ".html"))) deadLinks.push(name);
  return all;
});
ok("the catalogue links to no page that is missing", deadLinks.length === 0, deadLinks.join(", "));

/* The sitemap lists the home page, the catalogue and every product, once each. */
const listed = [];
sitemap.replace(/<loc>([^<]+)<\/loc>/g, function (all, url) {
  listed.push(url);
  return all;
});
ok("the sitemap lists the home page", listed.some(function (url) {
  return /\/$/.test(url);
}));
ok("the sitemap lists the catalogue", listed.some(function (url) {
  return /\/products\/$/.test(url);
}));
const notListed = slugs.filter(function (name) {
  return !listed.some(function (url) { return url.indexOf("/products/" + name + ".html") >= 0; });
});
ok("the sitemap lists every product", notListed.length === 0, notListed.join(", "));
ok("the sitemap lists no page twice", new Set(listed).size === listed.length);
ok("the sitemap is well formed", sitemap.indexOf("<urlset") >= 0 &&
  sitemap.trim().slice(-9) === "</urlset>");

/* The robots file keeps the API, the private folders and the owner's own screens
   out of a search index: a password page in a search result is noise at best. */
["/api/", "/server/", "/docs/", "/tools/", "/irx-command.html", "/irx.html",
  "/irx-db.html", "/irx-board.html"].forEach(function (path_) {
  ok("robots keeps " + path_ + " out", robots.indexOf("Disallow: " + path_) >= 0);
});
ok("robots points at the sitemap", robots.indexOf("Sitemap:") >= 0);
ok("robots lets the site itself be read", robots.indexOf("Allow: /") >= 0);

/* Nothing on the site promises a price on a product page: every page is quoted
   on request, and a price written into a page would be a price nobody agreed. */
const priced = products.filter(function (product) {
  const page = read("products/" + slug(product.name) + ".html");
  return product.price && page.indexOf(product.price) >= 0;
}).map(function (product) { return slug(product.name); });
ok("a product page carries no price", priced.length === 0, priced.join(", "));

if (failures.length) {
  console.error("[irx] site test FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] site test: " + passed + " checks passed, " + products.length +
  " product pages, " + listed.length + " urls in the sitemap");
