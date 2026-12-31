/* IRX — the pages built from `content.js`: one page for every product, one for
   every market (a category of the catalogue), one for every country the site
   speaks for, the catalogue, the markets and countries indexes, the sitemap and
   the robots file. Every page is written in English (left to right) and in
   Persian (right to left, under `fa/`): each has its own address, its own
   canonical, the hreflang links to its other language, Open Graph tags and its
   JSON-LD, and the pages link to each other. No page carries a price, a
   supplier or a buyer: every product is quoted on request.

   It runs at build time (`RUN node tools/pages.js` in the Dockerfile), so
   editing a product in `content.js` and pushing is enough: every page, both
   languages and the sitemap follow.

   The site's address is one place: SITE_URL (a plain variable, not a secret).
   Without it the app's own address is used. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
/* Where the pages are written: the project itself, or the publish folder when
   `IRX_OUT` names one. The output is the only thing that changes. */
const OUT = path.resolve(ROOT, process.env.IRX_OUT || ".");
const BASE = String(process.env.SITE_URL || "https://bazaar-export-8a2u.freemilk.app")
  .replace(/\/+$/, "");

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/* The frame of the built pages, in both languages: the menu, the headings and
   the button. The content of each page — a product, a service, a trade path, a
   country — is in `content.js`, and this file only reads it. */
const T = {
  en: {
    home: "Home", catalogue: "Catalogue", markets: "Markets", countries: "Countries",
    contact: "Contact", brandSub: "GLOBAL B2B TRADE NETWORK", otherLanguage: "فارسی",
    quote: "Request a quotation", footTrade: "International Trade & Business Facilitation",
    allProducts: "All products", allMarkets: "All markets", allCountries: "All countries",
    catalogueTitle: "Catalogue — IRX", catalogueH1: "The catalogue",
    catalogueBlurb: "Every product is quoted on request: send the grade, quantity " +
      "and destination, and a written offer follows with packing, lead time and terms.",
    catalogueMeta: "Iranian saffron, rugs, handicrafts, food and bitumen, quoted on " +
      "request by IRX.",
    marketsTitle: "Markets — IRX", marketsH1: "Markets",
    marketsBlurb: "Each market is one group of the catalogue: its products, the four " +
      "trade paths and the services IRX offers. Every product is quoted on request — " +
      "send the grade, quantity and destination.",
    marketsMeta: "The markets of IRX: ",
    countriesTitle: "Countries — IRX", countriesH1: "Countries",
    countriesBlurb: "IRX is an international B2B trade facilitation network; products " +
      "in this catalogue are sourced in Iran. A destination is quoted on request: tell " +
      "us the country and city of delivery with your enquiry.",
    countriesMeta: "Countries and destinations: IRX facilitates international B2B trade " +
      "and quotes every destination on request.",
    country: "Country", originMarket: "Origin market",
    marketProducts: "Products in this market",
    countryProducts: "Products sourced in Iran",
    paths: "Trade paths",
    pathsBlurb: "Every case opens on one of the four paths IRX serves.",
    services: "Our services",
    regions: "Sourcing regions",
    regionsBlurb: "The origins named on our product pages.",
    productOne: "product", productMany: "products",
    catalogueSearch: "Search", catalogueSearchPlace: "Product, grade or packing",
    catalogueMarket: "Market", catalogueAllMarkets: "All markets",
    catalogueCountry: "Origin", catalogueAllCountries: "All countries",
    catalogueNoMatch: "No product matches the search."
  },
  fa: {
    home: "خانه", catalogue: "کاتالوگ", markets: "بازارها", countries: "کشورها",
    contact: "تماس", brandSub: "شبکهٔ جهانی تجارت B2B", otherLanguage: "English",
    quote: "درخواست استعلام قیمت", footTrade: "تسهیل تجارت و کسب‌وکار بین‌الملل",
    allProducts: "همه محصولات", allMarkets: "همه بازارها", allCountries: "همه کشورها",
    catalogueTitle: "کاتالوگ — IRX", catalogueH1: "کاتالوگ",
    catalogueBlurb: "هر محصول با استعلام قیمت ارائه می‌شود: درجه، مقدار و مقصد را " +
      "بفرستید تا پیشنهاد کتبی همراه با بسته‌بندی، زمان تحویل و شرایط ارسال شود.",
    catalogueMeta: "کاتالوگ IRX: زعفران، فرش، صنایع دستی، مواد غذایی و قیر ایران، با استعلام قیمت.",
    marketsTitle: "بازارها — IRX", marketsH1: "بازارها",
    marketsBlurb: "هر بازار یکی از گروه‌های کاتالوگ است: محصولات آن، چهار مسیر تجاری " +
      "و خدمات IRX. قیمت هر محصول با استعلام اعلام می‌شود — درجه، مقدار و مقصد را بفرستید.",
    marketsMeta: "بازارهای IRX: ",
    countriesTitle: "کشورها — IRX", countriesH1: "کشورها",
    countriesBlurb: "IRX یک شبکهٔ بین‌المللی تسهیل تجارت B2B است و محصولات این کاتالوگ از ایران " +
      "تأمین می‌شوند. قیمت هر مقصد با استعلام اعلام می‌شود: کشور و شهر تحویل را همراه درخواست بفرستید.",
    countriesMeta: "کشورها و مقصدها: IRX تجارت بین‌المللی B2B را تسهیل می‌کند و قیمت هر مقصد را با استعلام اعلام می‌کند.",
    country: "کشور", originMarket: "بازار خاستگاه",
    marketProducts: "محصولات این بازار",
    countryProducts: "محصولات تأمین‌شده از ایران",
    paths: "مسیرهای تجاری",
    pathsBlurb: "هر پرونده روی یکی از چهار مسیری که IRX ارائه می‌دهد باز می‌شود.",
    services: "خدمات ما",
    regions: "خاستگاه‌های تأمین",
    regionsBlurb: "خاستگاه‌هایی که در صفحه‌های محصولات آمده است.",
    productOne: "محصول", productMany: "محصول",
    catalogueSearch: "جست‌وجو", catalogueSearchPlace: "محصول، درجه یا بسته‌بندی",
    catalogueMarket: "بازار", catalogueAllMarkets: "همه بازارها",
    catalogueCountry: "خاستگاه", catalogueAllCountries: "همه کشورها",
    catalogueNoMatch: "هیچ محصولی با این جست‌وجو پیدا نشد."
  }
};

function content() {
  const text = fs.readFileSync(path.join(ROOT, "content.js"), "utf8");
  const load = new Function(text +
    "\nreturn { SITE: SITE, PRODUCTS: PRODUCTS," +
    " SERVICES: typeof SERVICES === \"undefined\" ? [] : SERVICES," +
    " TRADE_PATHS: typeof TRADE_PATHS === \"undefined\" ? [] : TRADE_PATHS," +
    " COUNTRIES: typeof COUNTRIES === \"undefined\" ? [] : COUNTRIES };\n");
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
  const target = path.join(OUT, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

function prefix(lang) {
  return lang === "fa" ? "/fa" : "";
}

/* The digits of a Persian page are Persian: the number the same, the shape one
   a reader of that page reads. */
function digits(value, lang) {
  const text = String(value);
  if (lang !== "fa") return text;
  return text.replace(/[0-9]/g, function (one) { return FA_DIGITS.charAt(Number(one)); });
}

function countOf(count, lang) {
  if (lang === "fa") return digits(count, lang) + " " + T.fa.productOne;
  return count + " " + (count === 1 ? T.en.productOne : T.en.productMany);
}

function joinNames(names, lang) {
  const list = (names || []).filter(function (one) { return Boolean(one); });
  if (!list.length) return "";
  if (list.length === 1) return list[0];
  const sep = lang === "fa" ? "، " : ", ";
  const last = lang === "fa" ? " و " : " and ";
  return list.slice(0, -1).join(sep) + last + list[list.length - 1];
}

/* What one product says in one language. The Persian is its own `fa` block; the
   English is the product itself. A field the Persian has not filled yet falls
   back to the English, and the build's test names the product whose Persian is
   missing, so a half-translated page is never published as a Persian one. */
function show(product, lang) {
  if (lang !== "fa") return product;
  const fa = (product && product.fa) || {};
  return {
    name: fa.name || product.name,
    cat: fa.cat || product.cat,
    blurb: fa.blurb || product.blurb,
    moq: fa.moq || product.moq,
    specs: Array.isArray(fa.specs) ? fa.specs : (product.specs || [])
  };
}

function productPath(product, lang) {
  return prefix(lang) + "/products/" + slug(product.name) + ".html";
}

function marketKey(product) {
  return slug(product.category || product.cat || "");
}

function marketPath(market, lang) {
  return prefix(lang) + "/markets/" + market.key + ".html";
}

function countryPath(country, lang) {
  return prefix(lang) + "/countries/" + slug(country.name.en) + ".html";
}

/* One market per category of the catalogue, in the order the catalogue lists
   them: a market with no product is not a page. */
function marketsOf(products) {
  const order = [];
  const byKey = {};
  products.forEach(function (product) {
    const key = marketKey(product);
    if (!byKey[key]) {
      byKey[key] = { key: key, name: { en: "", fa: "" }, products: [] };
      order.push(byKey[key]);
    }
    const market = byKey[key];
    market.products.push(product);
    if (!market.name.en) market.name.en = product.cat || "";
    if (!market.name.fa && product.fa && product.fa.cat) market.name.fa = product.fa.cat;
  });
  return order;
}

function productsOf(country, products) {
  const code = String(country.code || "").toUpperCase();
  return products.filter(function (product) {
    return String(product.origin || "").toUpperCase() === code;
  });
}

/* The hreflang links of one page: its English page, its Persian page and the
   English one as the default. Both languages carry the same three, so a search
   engine reads the pair whichever page it opens. */
function alternates(paths) {
  const out = [];
  if (paths.en) out.push({ hreflang: "en", href: BASE + paths.en });
  if (paths.fa) out.push({ hreflang: "fa", href: BASE + paths.fa });
  if (paths.en) out.push({ hreflang: "x-default", href: BASE + paths.en });
  return out;
}

function jsonldScript(value) {
  return value
    ? "<script type=\"application/ld+json\">" +
      JSON.stringify(value).replace(/</g, "\\u003c") + "</script>\n"
    : "";
}

const CSS = `
  :root { --navy:#0a1526; --navy-2:#0e1a2c; --gold:#d8b055; --gold-2:#f0cf85;
    --text:#e9eff8; --muted:#8497ae; --line:rgba(255,255,255,.08);
    --serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;
    --font:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--navy); color:var(--text);
    font-family: var(--font); line-height:1.6; }
  a { color:var(--gold-2); text-decoration:none; }
  header, main, footer { max-width:980px; margin:0 auto; padding:0 20px; }
  header { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between;
    gap:10px 16px; padding-top:22px; padding-bottom:18px; border-bottom:1px solid var(--line); }
  .brand { font:600 1.1rem var(--serif); letter-spacing:.24em; }
  .brand small { display:block; font:400 .56rem var(--font); letter-spacing:.16em;
    text-transform:uppercase; color:var(--muted); }
  /* The menu is a flex row that wraps: six inline links with no space between
     them cannot break, so on a phone the last two ran off the screen. */
  nav { display:flex; flex-wrap:wrap; align-items:center; gap:6px 16px; min-width:0; }
  nav a { font-size:.82rem; color:var(--muted); }
  nav a.langs { color:var(--gold-2); }
  h1 { font:600 2rem var(--serif); margin:34px 0 6px; overflow-wrap:anywhere; }
  h2 { font:600 1.25rem var(--serif); margin:28px 0 8px; }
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
  .panel { margin:22px 0; padding:18px; border:1px solid var(--line);
    border-radius:14px; background:var(--navy-2); }
  .panel h2 { margin:0 0 8px; font-size:1.05rem; }
  .panel p { margin:0 0 10px; color:var(--muted); font-size:.86rem; }
  ul.paths { list-style:none; margin:0; padding:0; display:grid; gap:9px; }
  ul.paths li { font-size:.88rem; color:#c9d6e6; }
  ul.paths b { color:var(--text); }
  .navline { margin:20px 0 0; font-size:.84rem; }
  html[dir="rtl"] .brand small, html[dir="rtl"] .cat, html[dir="rtl"] th {
    letter-spacing:0; }
  html[dir="rtl"] .brand { letter-spacing:.06em; }
  footer { margin-top:40px; padding:22px 20px 40px; border-top:1px solid var(--line);
    color:var(--muted); font-size:.8rem; }
  .filters { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr));
    gap:10px; align-items:end; margin:18px 0 8px; }
  .filters label { display:grid; gap:4px; font-size:.7rem; letter-spacing:.08em;
    text-transform:uppercase; color:var(--muted); }
  .filters input, .filters select { width:100%; padding:10px 11px; border:1px solid var(--line);
    border-radius:9px; background:var(--navy-2); color:var(--text); font:inherit;
    font-size:.86rem; }
  .filters-count { color:var(--muted); font-size:.78rem; margin:0 0 12px; }
  .card[hidden] { display:none; }
  @media (max-width:640px){ h1 { font-size:1.5rem; } }
`;

/* One page, read in one language: its title, description, canonical, the
   hreflang links of its pair, Open Graph tags and its JSON-LD. */
function shell(page) {
  const lang = page.lang === "fa" ? "fa" : "en";
  const dir = lang === "fa" ? "rtl" : "ltr";
  const locale = lang === "fa" ? "fa_IR" : "en_US";
  const otherLocale = lang === "fa" ? "en_US" : "fa_IR";
  const alts = page.alternates || [];
  const hasOther = alts.some(function (alt) {
    return alt.hreflang !== lang && alt.hreflang !== "x-default";
  });
  const links = alts.map(function (alt) {
    return "<link rel=\"alternate\" hreflang=\"" + alt.hreflang + "\" href=\"" +
      esc(alt.href) + "\" />\n";
  }).join("");
  return "<!DOCTYPE html>\n<html lang=\"" + lang + "\" dir=\"" + dir + "\">\n<head>\n" +
    "<meta charset=\"utf-8\" />\n" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />\n" +
    "<title>" + esc(page.title) + "</title>\n" +
    "<meta name=\"description\" content=\"" + esc(page.description) + "\" />\n" +
    "<link rel=\"canonical\" href=\"" + esc(page.canonical) + "\" />\n" +
    links +
    "<meta property=\"og:type\" content=\"website\" />\n" +
    "<meta property=\"og:site_name\" content=\"IRX\" />\n" +
    "<meta property=\"og:locale\" content=\"" + locale + "\" />\n" +
    (hasOther ? "<meta property=\"og:locale:alternate\" content=\"" + otherLocale + "\" />\n" : "") +
    "<meta property=\"og:title\" content=\"" + esc(page.title) + "\" />\n" +
    "<meta property=\"og:description\" content=\"" + esc(page.description) + "\" />\n" +
    "<meta property=\"og:url\" content=\"" + esc(page.canonical) + "\" />\n" +
    "<meta property=\"og:image\" content=\"" + BASE + "/images/hero-ship.jpg\" />\n" +
    "<meta name=\"twitter:card\" content=\"summary_large_image\" />\n" +
    jsonldScript(page.jsonld) +
    "<style>" + CSS + "</style>\n</head>\n<body>\n" + page.body + "\n</body>\n</html>\n";
}

function head(site, lang, paths) {
  const t = T[lang];
  const pre = prefix(lang);
  const nav = [
    ["/", t.home],
    [pre + "/products/", t.catalogue],
    [pre + "/markets/", t.markets],
    [pre + "/countries/", t.countries],
    ["/#contact", t.contact]
  ].map(function (row) {
    return "<a href=\"" + row[0] + "\">" + row[1] + "</a>";
  }).join("");
  const other = lang === "fa" ? "en" : "fa";
  const otherPath = paths ? (lang === "fa" ? paths.en : paths.fa) : "";
  const switchLink = otherPath
    ? "<a class=\"langs\" href=\"" + esc(otherPath) + "\" lang=\"" + other +
      "\" hreflang=\"" + other + "\">" + t.otherLanguage + "</a>"
    : "";
  return "<header><a class=\"brand\" href=\"/\"><span class=\"brand-emblem\">IRX</span>" +
    "<small>" + t.brandSub + "</small></a><nav>" + nav + switchLink + "</nav></header>";
}

function foot(site, lang) {
  const t = T[lang];
  const pre = prefix(lang);
  return "<footer>IRX — " + t.footTrade + " · <a href=\"mailto:" + esc(site.email) + "\">" +
    esc(site.email) + "</a> · <a href=\"" + pre + "/products/\">" + t.allProducts +
    "</a> · <a href=\"" + pre + "/markets/\">" + t.allMarkets + "</a> · <a href=\"" +
    pre + "/countries/\">" + t.allCountries + "</a></footer>";
}

function productCards(list, lang, withBlurb) {
  return list.map(function (product) {
    const shown = show(product, lang);
    return "<a class=\"card\" href=\"" + productPath(product, lang) + "\">" +
      "<b>" + esc(shown.name) + "</b><small>" +
      esc(withBlurb ? shown.blurb : (shown.cat + " · " + shown.moq)) + "</small></a>";
  }).join("");
}

function pathsSection(shared, lang) {
  const t = T[lang];
  const rows = (shared.paths || []).map(function (one) {
    const note = one.note && one.note[lang] ? one.note[lang] : "";
    return "<li><b>" + esc(lang === "fa" ? one.fa : one.en) + "</b> — " +
      esc(note) + "</li>";
  }).join("");
  return "<section class=\"panel\"><h2>" + t.paths + "</h2><p>" + t.pathsBlurb + "</p>" +
    "<ul class=\"paths\">" + rows + "</ul></section>";
}

function servicesSection(shared, lang) {
  const t = T[lang];
  const items = (shared.services || []).map(function (one) {
    return "<span>" + esc(lang === "fa" ? one.fa : one.en) + "</span>";
  }).join("");
  return "<section class=\"panel\"><h2>" + t.services + "</h2>" +
    "<div class=\"terms\">" + items + "</div></section>";
}

/* The origins a product page names: its `Origin` row in the language of the
   page. Nothing is invented here; a product with no origin row adds none. */
function originRows(list, lang) {
  const rows = [];
  const wanted = lang === "fa" ? "خاستگاه" : "origin";
  list.forEach(function (product) {
    const shown = show(product, lang);
    (shown.specs || []).forEach(function (row) {
      const label = String(row[0] || "").trim().toLowerCase();
      if (label === wanted && row[1]) {
        rows.push({ origin: row[1], product: shown.name });
      }
    });
  });
  return rows;
}

function productPage(product, shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const shown = show(product, lang);
  const paths = { en: productPath(product, "en"), fa: productPath(product, "fa") };
  const url = BASE + paths[lang];
  const marketHref = prefix(lang) + "/markets/" + marketKey(product) + ".html";
  const marketName = lang === "fa"
    ? ((product.fa && product.fa.cat) || product.cat || "")
    : (product.cat || "");
  const specs = (shown.specs || []).map(function (row) {
    return "<tr><th>" + esc(row[0]) + "</th><td>" + esc(row[1]) + "</td></tr>";
  }).join("");
  /* The site says every product is quoted on request, so a page shows the MOQ
     and never a price; a written offer carries the price. */
  const terms = [shown.moq].filter(Boolean).map(function (value) {
    return "<span>" + esc(value) + "</span>";
  }).join("");
  const body = head(site, lang, paths) +
    "<main><p class=\"cat\"><a href=\"" + marketHref + "\">" + esc(marketName) +
    "</a></p><h1>" + esc(shown.name) + "</h1><p class=\"blurb\">" + esc(shown.blurb) +
    "</p>" + (terms ? "<div class=\"terms\">" + terms + "</div>" : "") +
    "<table><tbody>" + specs + "</tbody></table>" +
    "<p class=\"navline\"><a href=\"" + prefix(lang) + "/products/\">" + t.allProducts +
    "</a> · <a href=\"" + marketHref + "\">" + t.markets + ": " + esc(marketName) +
    "</a></p><a class=\"cta\" href=\"/#contact\">" + t.quote + "</a></main>" +
    foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: shown.name,
    description: shown.blurb,
    category: shown.cat,
    url: url,
    inLanguage: lang,
    brand: { "@type": "Brand", name: "IRX" },
    additionalProperty: (shown.specs || []).map(function (row) {
      return { "@type": "PropertyValue", name: row[0], value: row[1] };
    })
  };
  return shell({ lang: lang, title: shown.name + " — IRX", description: shown.blurb,
    canonical: url, alternates: alternates(paths), body: body, jsonld: jsonld });
}

/* One catalogue card carries the words a visitor may search it by and the two
   keys its filters match — the market (its category) and the country of origin.
   Nothing private is in the attribute: the name, the market, the MOQ and the
   specifications already shown on the page. */
function catalogueCards(list, lang) {
  return list.map(function (product) {
    const shown = show(product, lang);
    const words = [shown.name, shown.cat, shown.moq,
      (shown.specs || []).map(function (row) { return row[0] + " " + row[1]; }).join(" ")]
      .join(" ").toLowerCase();
    const origin = String(product.origin || "").toUpperCase();
    return "<a class=\"card\" href=\"" + productPath(product, lang) +
      "\" data-words=\"" + esc(words) + "\" data-cat=\"" + esc(marketKey(product)) +
      "\" data-origin=\"" + esc(origin) + "\"><b>" + esc(shown.name) + "</b><small>" +
      esc(shown.cat + " · " + shown.moq) + "</small></a>";
  }).join("");
}

/* The catalogue's own filter: it hides a card the market or the origin or the
   words do not match, and says how many are shown. It runs in the page, makes
   no request and loads nothing from another host; every card is on the page from
   the first load, so a visitor without scripts still reads the whole catalogue. */
const CATALOGUE_FILTER = "(function(){" +
  "var f=document.querySelector('[data-cat-filters]');if(!f)return;" +
  "var q=f.querySelector('[data-cat-search]'),m=f.querySelector('[data-cat-market]')," +
  "c=f.querySelector('[data-cat-country]');" +
  "var cards=Array.prototype.slice.call(document.querySelectorAll('.grid .card[data-words]'));" +
  "var count=document.querySelector('[data-cat-count]')," +
  "empty=document.querySelector('[data-cat-empty]');" +
  "var one=f.getAttribute('data-one')||'',many=f.getAttribute('data-many')||'';" +
  "function apply(){var text=String(q&&q.value||'').trim().toLowerCase()," +
  "market=String(m&&m.value||''),origin=String(c&&c.value||''),shown=0;" +
  "cards.forEach(function(card){var ok=(!market||card.getAttribute('data-cat')===market)&&" +
  "(!origin||card.getAttribute('data-origin')===origin)&&" +
  "(!text||String(card.getAttribute('data-words')||'').indexOf(text)>=0);" +
  "card.hidden=!ok;if(ok)shown+=1;});" +
  "if(count)count.textContent=shown+' '+(shown===1?one:many);" +
  "if(empty)empty.hidden=shown>0;}" +
  "[q,m,c].forEach(function(el){if(!el)return;" +
  "el.addEventListener('input',apply);el.addEventListener('change',apply);});" +
  "f.addEventListener('submit',function(e){e.preventDefault();apply();});" +
  "apply();})();";

function cataloguePage(shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const paths = { en: "/products/", fa: "/fa/products/" };
  const url = BASE + paths[lang];
  const pre = prefix(lang);
  /* The filter's own choices: every market of the catalogue and the origins
     the products really come from; nothing is listed that has no product. */
  const marketOptions = (shared.markets || []).map(function (market) {
    return "<option value=\"" + esc(market.key) + "\">" +
      esc(market.name[lang] || market.name.en) + "</option>";
  }).join("");
  const countryOptions = (shared.countries || []).map(function (country) {
    return "<option value=\"" + esc(String(country.code || "").toUpperCase()) + "\">" +
      esc(country.name[lang] || country.name.en) + "</option>";
  }).join("");
  const filters = "<form class=\"filters\" data-cat-filters role=\"search\" data-one=\"" +
    esc(t.productOne) + "\" data-many=\"" + esc(t.productMany) + "\">" +
    "<label>" + t.catalogueSearch + " <input type=\"search\" data-cat-search placeholder=\"" +
    esc(t.catalogueSearchPlace) + "\" /></label>" +
    "<label>" + t.catalogueMarket + " <select data-cat-market><option value=\"\">" +
    t.catalogueAllMarkets + "</option>" + marketOptions + "</select></label>" +
    "<label>" + t.catalogueCountry + " <select data-cat-country><option value=\"\">" +
    t.catalogueAllCountries + "</option>" + countryOptions + "</select></label></form>" +
    "<p class=\"filters-count\" data-cat-count aria-live=\"polite\"></p>" +
    "<p class=\"filters-count\" data-cat-empty hidden>" + esc(t.catalogueNoMatch) + "</p>";
  const body = head(site, lang, paths) +
    "<main><h1>" + t.catalogueH1 + "</h1><p class=\"blurb\">" + t.catalogueBlurb +
    "</p>" + filters + "<div class=\"grid\">" + catalogueCards(shared.products, lang) +
    "</div><script>" + CATALOGUE_FILTER + "</script>" +
    "<p class=\"navline\"><a href=\"" + pre + "/markets/\">" + t.markets + "</a> · " +
    "<a href=\"" + pre + "/countries/\">" + t.countries + "</a></p></main>" +
    foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: t.catalogueH1,
    inLanguage: lang,
    itemListElement: shared.products.map(function (product, index) {
      return { "@type": "ListItem", position: index + 1, name: show(product, lang).name,
        url: BASE + productPath(product, lang) };
    })
  };
  return shell({ lang: lang, title: t.catalogueTitle, description: t.catalogueMeta,
    canonical: url, alternates: alternates(paths), body: body, jsonld: jsonld });
}

function marketsIndexPage(shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const paths = { en: "/markets/", fa: "/fa/markets/" };
  const url = BASE + paths[lang];
  const names = shared.markets.map(function (market) {
    return market.name[lang] || market.name.en;
  });
  const description = t.marketsMeta + joinNames(names, lang) + ".";
  const cards = shared.markets.map(function (market) {
    return "<a class=\"card\" href=\"" + marketPath(market, lang) + "\"><b>" +
      esc(market.name[lang] || market.name.en) + "</b><small>" +
      countOf(market.products.length, lang) + "</small></a>";
  }).join("");
  const body = head(site, lang, paths) +
    "<main><h1>" + t.marketsH1 + "</h1><p class=\"blurb\">" + t.marketsBlurb +
    "</p><div class=\"grid\">" + cards + "</div>" +
    "<p class=\"navline\"><a href=\"" + prefix(lang) + "/products/\">" + t.allProducts +
    "</a> · <a href=\"" + prefix(lang) + "/countries/\">" + t.allCountries +
    "</a></p><a class=\"cta\" href=\"/#contact\">" + t.quote + "</a></main>" +
    foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: t.marketsH1, description: description, url: url, inLanguage: lang,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: shared.markets.map(function (market, index) {
        return { "@type": "ListItem", position: index + 1,
          name: market.name[lang] || market.name.en,
          url: BASE + marketPath(market, lang) };
      })
    }
  };
  return shell({ lang: lang, title: t.marketsTitle, description: description,
    canonical: url, alternates: alternates(paths), body: body, jsonld: jsonld });
}

function marketPage(market, shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const paths = { en: marketPath(market, "en"), fa: marketPath(market, "fa") };
  const url = BASE + paths[lang];
  const name = market.name[lang] || market.name.en;
  const names = market.products.map(function (product) { return show(product, lang).name; });
  /* The description names the products of this market, so no two markets share
     one description and a buyer reads what the page is about before opening it. */
  const description = lang === "fa"
    ? name + " از IRX: " + joinNames(names, "fa") +
      ". با استعلام قیمت — تأمین از ایران، بازرسی و ارسال با مدارک."
    : name + " from IRX: " + joinNames(names, "en") +
      ". Quoted on request — sourced in Iran, inspected and shipped with documents.";
  const intro = lang === "fa"
    ? "در IRX بازار " + name + " شامل " + joinNames(names, "fa") +
      " است. قیمت هر محصول این بازار با استعلام اعلام می‌شود: درجه، مقدار و مقصد را " +
      "بفرستید تا پیشنهاد کتبی همراه با بسته‌بندی، زمان تحویل و شرایط ارسال شود."
    : "On IRX the " + name + " market is " + joinNames(names, "en") +
      ". Every product here is quoted on request: send the grade, quantity and " +
      "destination, and a written offer follows with packing, lead time and terms.";
  const body = head(site, lang, paths) +
    "<main><p class=\"cat\">" + t.markets + "</p><h1>" + esc(name) +
    "</h1><p class=\"blurb\">" + esc(intro) + "</p>" +
    "<h2>" + t.marketProducts + "</h2><div class=\"grid\">" +
    productCards(market.products, lang, true) + "</div>" +
    pathsSection(shared, lang) + servicesSection(shared, lang) +
    "<p class=\"navline\"><a href=\"" + prefix(lang) + "/markets/\">" + t.allMarkets +
    "</a> · <a href=\"" + prefix(lang) + "/countries/\">" + t.allCountries +
    "</a></p><a class=\"cta\" href=\"/#contact\">" + t.quote + "</a></main>" +
    foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: name, description: description, url: url, inLanguage: lang,
    isPartOf: { "@type": "WebSite", name: "IRX", url: BASE + "/" },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: market.products.map(function (product, index) {
        return { "@type": "ListItem", position: index + 1,
          name: show(product, lang).name, url: BASE + productPath(product, lang) };
      })
    }
  };
  return shell({
    lang: lang,
    title: lang === "fa" ? name + " — بازار IRX" : name + " market — IRX",
    description: description, canonical: url, alternates: alternates(paths),
    body: body, jsonld: jsonld
  });
}

function countriesIndexPage(shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const paths = { en: "/countries/", fa: "/fa/countries/" };
  const url = BASE + paths[lang];
  const cards = shared.countries.map(function (country) {
    const name = country.name[lang] || country.name.en;
    const count = shared.products.filter(function (product) {
      return String(product.origin || "").toUpperCase() === String(country.code || "").toUpperCase();
    }).length;
    return "<a class=\"card\" href=\"" + countryPath(country, lang) + "\"><b>" +
      esc(name) + "</b><small>" + t.originMarket + " · " + countOf(count, lang) +
      "</small></a>";
  }).join("");
  const body = head(site, lang, paths) +
    "<main><h1>" + t.countriesH1 + "</h1><p class=\"blurb\">" + t.countriesBlurb +
    "</p><div class=\"grid\">" + cards + "</div>" +
    "<p class=\"navline\"><a href=\"" + prefix(lang) + "/markets/\">" + t.allMarkets +
    "</a> · <a href=\"" + prefix(lang) + "/products/\">" + t.allProducts +
    "</a></p><a class=\"cta\" href=\"/#contact\">" + t.quote + "</a></main>" +
    foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org", "@type": "CollectionPage",
    name: t.countriesH1, description: t.countriesMeta, url: url, inLanguage: lang,
    mainEntity: {
      "@type": "ItemList",
      itemListElement: shared.countries.map(function (country, index) {
        return { "@type": "ListItem", position: index + 1,
          name: country.name[lang] || country.name.en,
          url: BASE + countryPath(country, lang) };
      })
    }
  };
  return shell({ lang: lang, title: t.countriesTitle, description: t.countriesMeta,
    canonical: url, alternates: alternates(paths), body: body, jsonld: jsonld });
}

function countryPage(country, shared, lang) {
  const t = T[lang];
  const site = shared.site;
  const paths = { en: countryPath(country, "en"), fa: countryPath(country, "fa") };
  const url = BASE + paths[lang];
  const name = country.name[lang] || country.name.en;
  const list = productsOf(country, shared.products);
  const intro = (country.intro && (country.intro[lang] || country.intro.en)) || "";
  const description = lang === "fa"
    ? name + "، بازار خاستگاه IRX: " + countOf(list.length, "fa") + " با تأمین از " +
      name + "، استعلام قیمت، بازرسی پیش از بسته‌بندی و ارسال با مدارک."
    : name + ", the origin market of IRX: " + countOf(list.length, "en") +
      " sourced in " + name + ", quoted on request, inspected before packing and " +
      "shipped with documents.";
  const regions = originRows(list, lang).map(function (row) {
    return "<li><b>" + esc(row.origin) + "</b> — " + esc(row.product) + "</li>";
  }).join("");
  const body = head(site, lang, paths) +
    "<main><p class=\"cat\">" + t.country + "</p><h1>" + esc(name) +
    "</h1><p class=\"blurb\">" + esc(intro) + "</p>" +
    (regions ? "<section class=\"panel\"><h2>" + t.regions + "</h2><p>" +
      t.regionsBlurb + "</p><ul class=\"paths\">" + regions + "</ul></section>" : "") +
    "<h2>" + t.countryProducts + "</h2><div class=\"grid\">" +
    productCards(list, lang, true) + "</div>" +
    pathsSection(shared, lang) + servicesSection(shared, lang) +
    "<p class=\"navline\"><a href=\"" + prefix(lang) + "/countries/\">" +
    t.allCountries + "</a> · <a href=\"" + prefix(lang) + "/markets/\">" +
    t.allMarkets + "</a></p><a class=\"cta\" href=\"/#contact\">" + t.quote +
    "</a></main>" + foot(site, lang);
  const jsonld = {
    "@context": "https://schema.org", "@type": "WebPage",
    name: lang === "fa" ? name + " — بازار خاستگاه IRX" : name + " — origin market of IRX",
    description: description, url: url, inLanguage: lang,
    about: { "@type": "Country", name: name },
    mainEntity: {
      "@type": "ItemList",
      itemListElement: list.map(function (product, index) {
        return { "@type": "ListItem", position: index + 1,
          name: show(product, lang).name, url: BASE + productPath(product, lang) };
      })
    }
  };
  return shell({
    lang: lang,
    title: lang === "fa" ? name + " — بازار خاستگاه — IRX" : name + " — origin market — IRX",
    description: description, canonical: url, alternates: alternates(paths),
    body: body, jsonld: jsonld
  });
}

/* The sitemap: every page the build wrote, in both languages, each where it
   belongs and never twice, with the hreflang links of its pair beside it. */
function sitemap(entries) {
  const rows = entries.map(function (entry) {
    let row = "  <url>\n    <loc>" + esc(entry.loc) + "</loc>\n";
    (entry.alternates || []).forEach(function (alt) {
      row += "    <xhtml:link rel=\"alternate\" hreflang=\"" + alt.hreflang +
        "\" href=\"" + esc(alt.href) + "\" />\n";
    });
    return row + "  </url>";
  }).join("\n");
  return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\" " +
    "xmlns:xhtml=\"http://www.w3.org/1999/xhtml\">\n" + rows + "\n</urlset>\n";
}

/* The owner's own screens, the portal, the meeting room, the supplier page, the
   API and the private folders are kept out of a search index: a password page
   in a search result is noise at best, and a plan or a tool in a search result
   is worse. */
function robots() {
  return "User-agent: *\nAllow: /\n" +
    "Disallow: /api/\nDisallow: /server/\nDisallow: /docs/\nDisallow: /tools/\n" +
    "Disallow: /irx.html\nDisallow: /irx-board.html\nDisallow: /irx-command.html\n" +
    "Disallow: /irx-db.html\nDisallow: /irx-trade.html\n" +
    /* The accounts page reads who may sign in, and the invitation page carries a
       single-use token: neither belongs in a search index. */
    "Disallow: /irx-accounts.html\nDisallow: /irx-invite.html\n" +
    /* The cost file of a deal, the rates, and the representatives' network: the
       owner's money and the owner's people. */
    "Disallow: /irx-cost.html\nDisallow: /irx-reps.html\n" +
    /* The buyer/supplier portal, the meeting room and the supplier page are
       behind a sign-in: none of them belongs in a search index. */
    "Disallow: /irx-portal.html\nDisallow: /irx-meetings.html\n" +
    "Disallow: /irx-supplier.html\nDisallow: /irx-members.html\nDisallow: /irx-profile.html\n" +
    "Disallow: /Dockerfile\nDisallow: /package.json\n\n" +
    "Sitemap: " + BASE + "/sitemap.xml\n";
}

function main() {
  const data = content();
  const products = data.PRODUCTS || [];
  const site = data.SITE || {};
  const services = data.SERVICES || [];
  const paths = data.TRADE_PATHS || [];
  const declared = data.COUNTRIES || [];
  const markets = marketsOf(products);
  /* A country with no product of that origin is not a page: nothing of it is
     written and the index does not name it. */
  const countries = declared.filter(function (country) {
    return productsOf(country, products).length > 0;
  });
  const shared = { site: site, products: products, services: services,
    paths: paths, countries: countries, markets: markets };

  const entries = [{ loc: BASE + "/", alternates: [] }];
  let written = 0;

  function addPair(enPath, faPath) {
    const alts = alternates({ en: enPath, fa: faPath });
    entries.push({ loc: BASE + enPath, alternates: alts });
    entries.push({ loc: BASE + faPath, alternates: alts });
  }

  write("products/index.html", cataloguePage(shared, "en"));
  write("fa/products/index.html", cataloguePage(shared, "fa"));
  addPair("/products/", "/fa/products/");
  written += 2;

  markets.forEach(function (market) {
    write("markets/" + market.key + ".html", marketPage(market, shared, "en"));
    write("fa/markets/" + market.key + ".html", marketPage(market, shared, "fa"));
    addPair("/markets/" + market.key + ".html", "/fa/markets/" + market.key + ".html");
    written += 2;
  });
  write("markets/index.html", marketsIndexPage(shared, "en"));
  write("fa/markets/index.html", marketsIndexPage(shared, "fa"));
  addPair("/markets/", "/fa/markets/");
  written += 2;

  countries.forEach(function (country) {
    const file = slug(country.name.en) + ".html";
    write("countries/" + file, countryPage(country, shared, "en"));
    write("fa/countries/" + file, countryPage(country, shared, "fa"));
    addPair("/countries/" + file, "/fa/countries/" + file);
    written += 2;
  });
  write("countries/index.html", countriesIndexPage(shared, "en"));
  write("fa/countries/index.html", countriesIndexPage(shared, "fa"));
  addPair("/countries/", "/fa/countries/");
  written += 2;

  products.forEach(function (product) {
    const file = slug(product.name) + ".html";
    write("products/" + file, productPage(product, shared, "en"));
    write("fa/products/" + file, productPage(product, shared, "fa"));
    addPair("/products/" + file, "/fa/products/" + file);
    written += 2;
  });

  write("sitemap.xml", sitemap(entries));
  write("robots.txt", robots());
  console.log("[irx] " + products.length + " products, " + markets.length + " markets, " +
    countries.length + " countries, two languages: " + written + " pages, the sitemap (" +
    entries.length + " urls) and robots");
}

main();
