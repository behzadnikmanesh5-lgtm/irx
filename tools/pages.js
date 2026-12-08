/* IRX — the pages built from `content.js`: one page for every product, the
   catalogue, the sitemap and the robots file. It runs at build time
   (`RUN node tools/pages.js` in the Dockerfile), so editing a product in
   `content.js` and pushing is enough: every page and the sitemap follow.

   The site's address is one place: SITE_URL (a plain variable, not a secret).
   Without it the app's own address is used. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const BASE = String(process.env.SITE_URL || "https://bazaar-export-8a2u.freemilk.app")
  .replace(/\/+$/, "");

function content() {
  const text = fs.readFileSync(path.join(ROOT, "content.js"), "utf8");
  const load = new Function(text + "\nreturn { SITE: SITE, PRODUCTS: PRODUCTS };\n");
  return load();
}

function slug(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 64);
}

function esc(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function write(file, text) {
  const target = path.join(ROOT, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

const CSS = `
  :root { --navy:#0a1526; --navy-2:#0e1a2c; --gold:#d8b055; --gold-2:#f0cf85;
    --text:#e9eff8; --muted:#8497ae; --line:rgba(255,255,255,.08);
    --serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;
    --font:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--navy); color:var(--text);
    font-family:var(--font); line-height:1.6; }
  a { color:var(--gold-2); text-decoration:none; }
  header, main, footer { max-width:980px; margin:0 auto; padding:0 20px; }
  header { display:flex; align-items:center; justify-content:space-between; gap:16px;
    padding-top:22px; padding-bottom:18px; border-bottom:1px solid var(--line); }
  .brand { font:600 1.1rem var(--serif); letter-spacing:.24em; }
  .brand small { display:block; font:400 .56rem var(--font); letter-spacing:.16em;
    text-transform:uppercase; color:var(--muted); }
  nav a { margin-inline-start:18px; font-size:.82rem; color:var(--muted); }
  h1 { font:600 2rem var(--serif); margin:34px 0 6px; }
  .cat { color:var(--gold); font-size:.72rem; letter-spacing:.18em;
    text-transform:uppercase; }
  p.blurb { font-size:1.02rem; color:#c9d6e6; max-width:62ch; }
  table { border-collapse:collapse; margin:22px 0; width:100%; max-width:620px; }
  th, td { text-align:start; padding:10px 12px; border-bottom:1px solid var(--line);
    font-size:.9rem; }
  th { width:38%; color:var(--muted); font-weight:400; font-size:.74rem;
    letter-spacing:.08em; text-transform:uppercase; }
  .terms { display:flex; gap:10px; flex-wrap:wrap; margin:18px 0 6px; }
  .terms span { padding:8px 12px; border:1px solid var(--line); border-radius:9px;
    font-size:.82rem; }
  .cta { display:inline-block; margin:18px 0 34px; padding:12px 20px;
    border-radius:10px; background:linear-gradient(180deg,var(--gold-2),var(--gold));
    color:#142038; font-weight:700; font-size:.9rem; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr));
    gap:14px; margin:26px 0; }
  .card { display:block; padding:18px; border:1px solid var(--line); border-radius:14px;
    background:var(--navy-2); color:var(--text); }
  .card b { display:block; font:600 1.05rem var(--serif); margin-bottom:6px; }
  .card small { color:var(--muted); font-size:.78rem; }
  footer { margin-top:40px; padding:22px 20px 40px; border-top:1px solid var(--line);
    color:var(--muted); font-size:.8rem; }
  @media (max-width:640px){ h1 { font-size:1.5rem; } }
`;

function shell(title, description, canonical, body, jsonld) {
  return "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\" />\n" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n" +
    "<title>" + esc(title) + "</title>\n" +
    "<meta name=\"description\" content=\"" + esc(description) + "\" />\n" +
    "<link rel=\"canonical\" href=\"" + esc(canonical) + "\" />\n" +
    "<meta property=\"og:type\" content=\"website\" />\n" +
    "<meta property=\"og:site_name\" content=\"IRX\" />\n" +
    "<meta property=\"og:title\" content=\"" + esc(title) + "\" />\n" +
    "<meta property=\"og:description\" content=\"" + esc(description) + "\" />\n" +
    "<meta property=\"og:url\" content=\"" + esc(canonical) + "\" />\n" +
    "<meta property=\"og:image\" content=\"" + BASE + "/images/hero-ship.jpg\" />\n" +
    "<meta name=\"twitter:card\" content=\"summary_large_image\" />\n" +
    (jsonld ? "<script type=\"application/ld+json\">" + JSON.stringify(jsonld) + "</script>\n" : "") +
    "<style>" + CSS + "</style>\n</head>\n<body>\n" + body + "\n</body>\n</html>\n";
}

function head(site) {
  return "<header><a class=\"brand\" href=\"/\"><span class=\"brand-emblem\">IRX</span>" +
    "<small>International Trade</small></a><nav>" +
    "<a href=\"/\">Home</a><a href=\"/products/\">Catalogue</a>" +
    "<a href=\"/#contact\">Contact</a></nav></header>";
}

function foot(site) {
  return "<footer>IRX — International Trade · <a href=\"mailto:" + esc(site.email) + "\">" +
    esc(site.email) + "</a> · <a href=\"/products/\">All products</a></footer>";
}

function productPage(product, site) {
  const url = BASE + "/products/" + slug(product.name) + ".html";
  const specs = (product.specs || []).map(function (row) {
    return "<tr><th>" + esc(row[0]) + "</th><td>" + esc(row[1]) + "</td></tr>";
  }).join("");
  /* The site says every product is quoted on request, so a page shows the MOQ
     and never a price; a written offer carries the price. */
  const terms = [product.moq].filter(Boolean).map(function (value) {
    return "<span>" + esc(value) + "</span>";
  }).join("");
  const body = head(site) + "<main><p class=\"cat\">" + esc(product.cat) + "</p>" +
    "<h1>" + esc(product.name) + "</h1><p class=\"blurb\">" + esc(product.blurb) + "</p>" +
    (terms ? "<div class=\"terms\">" + terms + "</div>" : "") +
    "<table><tbody>" + specs + "</tbody></table>" +
    "<a class=\"cta\" href=\"/#contact\">Request a quotation</a></main>" + foot(site);
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.blurb,
    category: product.cat,
    url: url,
    brand: { "@type": "Brand", name: "IRX" },
    additionalProperty: (product.specs || []).map(function (row) {
      return { "@type": "PropertyValue", name: row[0], value: row[1] };
    })
  };
  return shell(product.name + " — IRX", product.blurb, url, body, jsonld);
}

function cataloguePage(site, products) {
  const cards = products.map(function (product) {
    return "<a class=\"card\" href=\"/products/" + slug(product.name) + ".html\">" +
      "<b>" + esc(product.name) + "</b><small>" + esc(product.cat) + " · " +
      esc(product.moq || "") + "</small></a>";
  }).join("");
  const body = head(site) + "<main><h1>The catalogue</h1>" +
    "<p class=\"blurb\">Every product is quoted on request: send the grade, quantity " +
    "and destination, and a written offer follows with packing, lead time and terms.</p>" +
    "<div class=\"grid\">" + cards + "</div></main>" + foot(site);
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: products.map(function (product, index) {
      return { "@type": "ListItem", position: index + 1, name: product.name,
        url: BASE + "/products/" + slug(product.name) + ".html" };
    })
  };
  return shell("Catalogue — IRX", "Iranian saffron, rugs, handicrafts, food and " +
    "bitumen, quoted on request by IRX.", BASE + "/products/", body, jsonld);
}

function sitemap(urls) {
  const rows = urls.map(function (url) {
    return "  <url><loc>" + esc(url) + "</loc></url>";
  }).join("\n");
  return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n" + rows + "\n</urlset>\n";
}

/* The owner's own screens, the API and the private folders are kept out of a
   search index: a password page in a search result is noise at best, and a plan
   or a tool in a search result is worse. */
function robots() {
  return "User-agent: *\nAllow: /\n" +
    "Disallow: /api/\nDisallow: /server/\nDisallow: /docs/\nDisallow: /tools/\n" +
    "Disallow: /irx.html\nDisallow: /irx-board.html\nDisallow: /irx-command.html\n" +
    "Disallow: /irx-db.html\n" +
    "Disallow: /Dockerfile\nDisallow: /package.json\n\n" +
    "Sitemap: " + BASE + "/sitemap.xml\n";
}

function main() {
  const data = content();
  const products = data.PRODUCTS || [];
  const site = data.SITE || {};
  const urls = [BASE + "/", BASE + "/products/"];

  products.forEach(function (product) {
    write("products/" + slug(product.name) + ".html", productPage(product, site));
    urls.push(BASE + "/products/" + slug(product.name) + ".html");
  });

  write("products/index.html", cataloguePage(site, products));
  write("sitemap.xml", sitemap(urls));
  write("robots.txt", robots());
  console.log("[irx] " + products.length + " product pages, the catalogue, the sitemap and robots");
}

main();
