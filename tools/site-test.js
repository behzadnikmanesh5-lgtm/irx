/* IRX — the pages the build writes from `content.js` are checked here, before
   they are published: one page for every product, one for every market and one
   for every country, each in English (left to right) and in Persian (right to
   left), the catalogue and the two indexes, a sitemap that lists every page
   once with its other language beside it, and a robots file that keeps the
   owner's own screens and the private folders out of a search index.

   It only reads what the build wrote; it never rewrites a page, so the site the
   owner approved stays as it is. A failure fails the publish instead of reaching
   a customer as a page that does not exist, a page in one language only, a
   shared title or a sitemap that points at nothing. */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const BASE = "https://bazaar-export-8a2u.freemilk.app";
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

function esc(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function between(page, open, close) {
  const at = page.indexOf(open);
  if (at === -1) return "";
  const start = at + open.length;
  const end = page.indexOf(close, start);
  return end === -1 ? "" : page.slice(start, end);
}

function titleOf(page) {
  return between(page, "<title>", "</title>");
}

function metaOf(page, name) {
  return between(page, "<meta name=\"" + name + "\" content=\"", "\"");
}

function ogOf(page, property) {
  return between(page, "<meta property=\"" + property + "\" content=\"", "\"");
}

function canonicalOf(page) {
  return between(page, "<link rel=\"canonical\" href=\"", "\"");
}

function alternatesOf(page) {
  const out = [];
  const pattern = /<link rel="alternate" hreflang="([a-z-]+)" href="([^"]+)" \/>/g;
  let match;
  while ((match = pattern.exec(page))) {
    out.push({ hreflang: match[1], href: match[2] });
  }
  return out;
}

function linksOf(page) {
  const out = [];
  const pattern = /href="(\/[^"]*)"/g;
  let match;
  while ((match = pattern.exec(page))) out.push(match[1]);
  return out;
}

/* The address a file is served at, and the file an address names. `/products/`
   is `products/index.html`, as the server serves it. */
function relOf(file) {
  return "/" + file.replace(/index\.html$/, "");
}

function urlOf(file) {
  return BASE + relOf(file);
}

function fileOf(href) {
  let pathname = String(href || "");
  if (pathname.indexOf(BASE) === 0) pathname = pathname.slice(BASE.length);
  pathname = pathname.split("#")[0].split("?")[0];
  if (pathname === "" || pathname === "/") return "index.html";
  if (pathname.charAt(0) === "/") pathname = pathname.slice(1);
  if (pathname.slice(-1) === "/") pathname += "index.html";
  return pathname;
}

const source = read("content.js");
const load = new Function(source + "\nreturn { PRODUCTS: PRODUCTS, SITE: SITE," +
  " SERVICES: typeof SERVICES === \"undefined\" ? [] : SERVICES," +
  " TRADE_PATHS: typeof TRADE_PATHS === \"undefined\" ? [] : TRADE_PATHS," +
  " COUNTRIES: typeof COUNTRIES === \"undefined\" ? [] : COUNTRIES };\n");
const data = load();
const products = data.PRODUCTS || [];
const site = data.SITE || {};
const services = data.SERVICES || [];
const tradePaths = data.TRADE_PATHS || [];
const countries = data.COUNTRIES || [];

function marketKey(product) {
  return slug(product.category || product.cat || "");
}

function countrySlug(country) {
  return slug(country.name && country.name.en);
}

/* The markets are the categories of the catalogue, in its own order. */
const markets = [];
products.forEach(function (product) {
  const key = marketKey(product);
  let market = markets.filter(function (one) { return one.key === key; })[0];
  if (!market) {
    market = { key: key, products: [] };
    markets.push(market);
  }
  market.products.push(product);
});

/* The pages the build just wrote. */
const catalogue = read("products/index.html");
const catalogueFa = read("fa/products/index.html");
const marketsIndex = read("markets/index.html");
const marketsIndexFa = read("fa/markets/index.html");
const countriesIndex = read("countries/index.html");
const countriesIndexFa = read("fa/countries/index.html");
const sitemap = read("sitemap.xml");
const robots = read("robots.txt");
const home = read("index.html");

ok("the catalogue was written", catalogue.length > 2000, catalogue.length);
ok("the Persian catalogue was written", catalogueFa.length > 2000, catalogueFa.length);
ok("the markets index was written in both languages",
  marketsIndex.length > 2000 && marketsIndexFa.length > 2000);
ok("the countries index was written in both languages",
  countriesIndex.length > 2000 && countriesIndexFa.length > 2000);
ok("the sitemap was written", sitemap.length > 200, sitemap.length);
ok("the robots file was written", robots.length > 40, robots.length);
ok("the site's own home page was not rewritten by the generator", home.length > 2000, home.length);

/* The home page is one of the site's pages too: it declares its language and
   direction, links visibly into the Persian pages, and promises no indicative
   price — every product is quoted on request. */
ok("the home page declares its language and direction",
  home.indexOf("<html lang=\"en\" dir=\"ltr\">") >= 0);
ok("the home page links to the Persian catalogue, visibly and correctly",
  home.indexOf("href=\"/fa/products/\"") >= 0 &&
  home.indexOf("lang=\"fa\" hreflang=\"fa\"") >= 0);
ok("the home page says price on request and no indicative price",
  /price on request/i.test(home) &&
  !/prices? indicative|indicative (wholesale )?prices?/i.test(home));
const homePriced = products.filter(function (product) {
  return product.price && home.indexOf(product.price) >= 0;
});
ok("the home page carries no product price", homePriced.length === 0,
  homePriced.map(function (product) { return slug(product.name); }).join(", "));

/* The home page explains the model and its limits of responsibility in plain
   words: what IRX is and is not, who is responsible, that it does not guarantee
   the performance of a third party, and that the written offer and the contract
   carry the terms. It is linked from the page itself. The words are read with
   their spacing made one, so a line break in the page is not a different
   sentence. */
const homeText = home.replace(/\s+/g, " ");
ok("the home page explains the model and what IRX is not",
  home.indexOf("id=\"model\"") >= 0 &&
  homeText.indexOf("IRX is not the owner or the seller of the goods") >= 0 &&
  homeText.indexOf("Who is responsible") >= 0 &&
  homeText.indexOf("The rules of a case") >= 0);
ok("the home page says IRX does not guarantee a third party and names where the terms are",
  homeText.indexOf("IRX does not guarantee the performance of a third party") >= 0 &&
  homeText.indexOf("the contract its parties sign") >= 0 &&
  homeText.indexOf("Every case runs on one of the four trade paths") >= 0 &&
  home.indexOf("href=\"#model\"") >= 0);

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

/* The catalogue's own filter: a search box, a market select and an origin
   select, each card carrying the words and the two keys the filter matches, and
   the script that applies them inside the page (no request, no other host). Both
   languages carry it and every product is on the page from the first load. */
const cataloguePages = [["en", catalogue, "/products/"], ["fa", catalogueFa, "/fa/products/"]];
ok("the catalogue has a search box, a market filter and an origin filter in both languages",
  cataloguePages.every(function (pair) {
    const page = pair[1];
    return page.indexOf("data-cat-filters") >= 0 && page.indexOf("data-cat-search") >= 0 &&
      page.indexOf("data-cat-market") >= 0 && page.indexOf("data-cat-country") >= 0 &&
      page.indexOf("data-cat-count") >= 0 && page.indexOf("data-cat-empty") >= 0 &&
      page.indexOf("function apply()") >= 0;
  }));
ok("every catalogue card carries its market, its origin and its searchable words in both languages",
  cataloguePages.every(function (pair) {
    const page = pair[1];
    const dir = pair[0];
    return products.every(function (product) {
      const name = slug(product.name);
      const shownName = dir === "fa"
        ? ((product.fa && product.fa.name) || product.name)
        : product.name;
      return page.indexOf("href=\"" + pair[2] + name + ".html\"") >= 0 &&
        page.indexOf("data-cat=\"" + esc(marketKey(product)) + "\"") >= 0 &&
        page.indexOf("data-origin=\"" +
          esc(String(product.origin || "").toUpperCase()) + "\"") >= 0 &&
        page.indexOf("data-words=\"") >= 0 &&
        page.indexOf(esc(String(shownName).toLowerCase())) >= 0;
    });
  }));
ok("the catalogue's filters list every market and origin and its own no-match text",
  cataloguePages.every(function (pair) {
    const page = pair[1];
    const dir = pair[0];
    const marketsListed = markets.every(function (market) {
      const first = market.products[0];
      const name = dir === "fa" ? ((first.fa && first.fa.cat) || first.cat) : first.cat;
      return page.indexOf("<option value=\"" + esc(market.key) + "\">" +
        esc(name) + "</option>") >= 0;
    });
    const originsListed = countries.every(function (country) {
      const code = String(country.code || "").toUpperCase();
      if (!products.some(function (product) {
        return String(product.origin || "").toUpperCase() === code;
      })) return true;
      return page.indexOf("<option value=\"" + esc(code) + "\">" +
        esc(dir === "fa" ? country.name.fa : country.name.en) + "</option>") >= 0;
    });
    const noMatch = page.indexOf(dir === "fa"
      ? "هیچ محصولی با این جست‌وجو پیدا نشد." : "No product matches the search.") >= 0;
    return marketsListed && originsListed && noMatch;
  }));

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
  "/irx-db.html", "/irx-board.html", "/irx-trade.html", "/irx-accounts.html",
  "/irx-invite.html", "/irx-cost.html", "/irx-reps.html", "/irx-portal.html",
  "/irx-meetings.html", "/irx-supplier.html"].forEach(function (path_) {
  ok("robots keeps " + path_ + " out", robots.indexOf("Disallow: " + path_) >= 0);
});
ok("robots points at the sitemap", robots.indexOf("Sitemap:") >= 0);
ok("robots lets the site itself be read", robots.indexOf("Allow: /") >= 0);
ok("robots leaves the public pages and both languages open",
  ["/products", "/markets", "/countries", "/fa/"].every(function (path_) {
    return robots.indexOf("Disallow: " + path_) === -1;
  }));

/* Nothing on the site promises a price on a product page: every page is quoted
   on request, and a price written into a page would be a price nobody agreed. */
const priced = products.filter(function (product) {
  const page = read("products/" + slug(product.name) + ".html");
  return product.price && page.indexOf(product.price) >= 0;
}).map(function (product) { return slug(product.name); });
ok("a product page carries no price", priced.length === 0, priced.join(", "));

/* ---- P5: the markets, the countries and both languages ---- */

/* Every market has one name in both languages, and every product of a market
   carries that name: one market is one page, not two. */
ok("every product names its market", products.every(function (product) {
  return Boolean(product.category) && /^[a-z0-9-]+$/.test(marketKey(product));
}), products.filter(function (product) { return !product.category; }).length);
ok("every product carries its Persian words", products.every(function (product) {
  return Boolean(product.fa && product.fa.name && product.fa.cat && product.fa.blurb &&
    product.fa.moq && Array.isArray(product.fa.specs) &&
    product.fa.specs.length === (product.specs || []).length);
}), products.filter(function (product) {
  return !(product.fa && product.fa.name && product.fa.cat && product.fa.blurb &&
    product.fa.moq);
}).map(function (product) { return slug(product.name); }).join(", "));
ok("every market has its own name in both languages", markets.every(function (market) {
  const enName = market.products[0].cat;
  const faName = market.products[0].fa && market.products[0].fa.cat;
  return Boolean(enName) && Boolean(faName) && /[\u0600-\u06FF]/.test(faName) &&
    market.products.every(function (product) {
      return product.cat === enName && product.fa && product.fa.cat === faName;
    });
}));
ok("the services and the four trade paths are listed in both languages",
  services.length >= 6 && tradePaths.length === 4 &&
  ["domestic", "export", "import", "service"].every(function (key) {
    return tradePaths.some(function (one) {
      return one.key === key && one.en && one.fa && one.note && one.note.en && one.note.fa;
    });
  }) && services.every(function (one) { return one.en && one.fa; }));
ok("every product names a country the site speaks for", countries.length > 0 &&
  products.every(function (product) {
    return countries.some(function (country) {
      return String(country.code || "").toUpperCase() === String(product.origin || "").toUpperCase();
    });
  }));

/* Every page the build wrote, with its language and its kind. */
const written = [];
function writtenPage(file, lang, kind) {
  written.push({ file: file, lang: lang, kind: kind, page: read(file) });
}
writtenPage("products/index.html", "en", "catalogue");
writtenPage("fa/products/index.html", "fa", "catalogue");
writtenPage("markets/index.html", "en", "markets");
writtenPage("fa/markets/index.html", "fa", "markets");
writtenPage("countries/index.html", "en", "countries");
writtenPage("fa/countries/index.html", "fa", "countries");
markets.forEach(function (market) {
  writtenPage("markets/" + market.key + ".html", "en", "market");
  writtenPage("fa/markets/" + market.key + ".html", "fa", "market");
});
countries.forEach(function (country) {
  const name = countrySlug(country);
  writtenPage("countries/" + name + ".html", "en", "country");
  writtenPage("fa/countries/" + name + ".html", "fa", "country");
});
products.forEach(function (product) {
  const name = slug(product.name);
  writtenPage("products/" + name + ".html", "en", "product");
  writtenPage("fa/products/" + name + ".html", "fa", "product");
});

const missingWritten = written.filter(function (one) {
  return !one.page || one.page.length < 500;
}).map(function (one) { return one.file; });
ok("every product, market and country page is written in both languages",
  missingWritten.length === 0, missingWritten.join(", "));

const notPersianTitle = written.filter(function (one) {
  return one.lang === "fa" && !/[\u0600-\u06FF]/.test(titleOf(one.page));
}).map(function (one) { return one.file; });
ok("every Persian page carries a Persian title and description",
  notPersianTitle.length === 0 && written.every(function (one) {
    return one.lang !== "fa" || /[\u0600-\u06FF]/.test(metaOf(one.page, "description"));
  }), notPersianTitle.join(", "));

/* The language, the direction, the locale, the canonical, the Open Graph tags,
   one h1 and the JSON-LD: every page has all of them, or none is published. */
const badHead = [];
written.forEach(function (one) {
  const page = one.page;
  const lang = one.lang === "fa" ? "fa" : "en";
  const dir = lang === "fa" ? "rtl" : "ltr";
  const locale = lang === "fa" ? "fa_IR" : "en_US";
  const otherLocale = lang === "fa" ? "en_US" : "fa_IR";
  const url = canonicalOf(page);
  const good = page.indexOf("<html lang=\"" + lang + "\" dir=\"" + dir + "\">") >= 0 &&
    ogOf(page, "og:locale") === locale &&
    ogOf(page, "og:locale:alternate") === otherLocale &&
    url === urlOf(one.file) &&
    ogOf(page, "og:title") === titleOf(page) &&
    ogOf(page, "og:description") === metaOf(page, "description") &&
    ogOf(page, "og:url") === url &&
    ogOf(page, "og:site_name") === "IRX" &&
    ogOf(page, "og:image") === BASE + "/images/hero-ship.jpg" &&
    metaOf(page, "twitter:card") === "summary_large_image" &&
    page.indexOf("application/ld+json") >= 0 &&
    (page.match(/<h1>/g) || []).length === 1;
  if (!good) badHead.push(one.file);
});
ok("every page has its language, direction, canonical, Open Graph tags, one h1 and JSON-LD",
  badHead.length === 0, badHead.join(", "));

const titles = written.map(function (one) { return titleOf(one.page); });
const descriptions = written.map(function (one) { return metaOf(one.page, "description"); });
ok("every page has a title and a description of its own",
  titles.every(function (title) { return title.length > 3; }) &&
  descriptions.every(function (text) { return text.length > 20; }));
ok("no two pages share one title", new Set(titles).size === titles.length, titles.length);
ok("no two pages share one description",
  new Set(descriptions).size === descriptions.length, descriptions.length);

/* Every English page and its Persian page: two addresses, one pair, three
   hreflang links on both and a switch link from each to the other. */
const pairs = [];
function addPair(enFile, faFile) {
  pairs.push({ en: enFile, fa: faFile });
}
addPair("products/index.html", "fa/products/index.html");
addPair("markets/index.html", "fa/markets/index.html");
addPair("countries/index.html", "fa/countries/index.html");
markets.forEach(function (market) {
  addPair("markets/" + market.key + ".html", "fa/markets/" + market.key + ".html");
});
countries.forEach(function (country) {
  const name = countrySlug(country);
  addPair("countries/" + name + ".html", "fa/countries/" + name + ".html");
});
products.forEach(function (product) {
  const name = slug(product.name);
  addPair("products/" + name + ".html", "fa/products/" + name + ".html");
});

const badPair = [];
const samePage = [];
pairs.forEach(function (pair) {
  const en = read(pair.en);
  const fa = read(pair.fa);
  const enUrl = urlOf(pair.en);
  const faUrl = urlOf(pair.fa);
  const want = [
    { hreflang: "en", href: enUrl },
    { hreflang: "fa", href: faUrl },
    { hreflang: "x-default", href: enUrl }
  ];
  const goodAlts = function (page) {
    const alts = alternatesOf(page);
    if (alts.length !== 3) return false;
    return want.every(function (one) {
      return alts.some(function (alt) {
        return alt.hreflang === one.hreflang && alt.href === one.href;
      });
    });
  };
  if (!goodAlts(en) || en.indexOf("class=\"langs\" href=\"" + relOf(pair.fa) + "\"") === -1) {
    badPair.push(pair.en);
  }
  if (!goodAlts(fa) || fa.indexOf("class=\"langs\" href=\"" + relOf(pair.en) + "\"") === -1) {
    badPair.push(pair.fa);
  }
  if (en === fa || titleOf(en) === titleOf(fa) || metaOf(en, "description") === metaOf(fa, "description")) {
    samePage.push(pair.en);
  }
});
ok("every page has its hreflang pair and its link to the other language",
  badPair.length === 0, badPair.join(", "));
ok("the English page and the Persian page are not the same page",
  samePage.length === 0, samePage.join(", "));

const badAltTarget = [];
pairs.forEach(function (pair) {
  [pair.en, pair.fa].forEach(function (file) {
    const page = read(file);
    alternatesOf(page).forEach(function (alt) {
      if (alt.hreflang === "x-default") return;
      const target = read(fileOf(alt.href));
      const back = target.indexOf("hreflang=\"en\" href=\"" + urlOf(pair.en) + "\"") >= 0 &&
        target.indexOf("hreflang=\"fa\" href=\"" + urlOf(pair.fa) + "\"") >= 0;
      if (!target || !back) badAltTarget.push(file + " → " + alt.href);
    });
  });
});
ok("every hreflang link points to the page it names, which links back",
  badAltTarget.length === 0, badAltTarget.slice(0, 3).join(", "));

/* A market page lists the products of that market and of no other market. */
const badMarketLinks = [];
markets.forEach(function (market) {
  const own = market.products.map(function (product) { return slug(product.name); });
  const found = function (file, start) {
    return linksOf(read(file)).filter(function (href) {
      return href.indexOf(start) === 0 && /^[a-z0-9-]+\.html$/.test(href.slice(start.length));
    }).map(function (href) { return href.slice(start.length).replace(/\.html$/, ""); });
  };
  const same = function (list) {
    return own.every(function (name) { return list.indexOf(name) >= 0; }) &&
      list.every(function (name) { return own.indexOf(name) >= 0; });
  };
  const en = found("markets/" + market.key + ".html", "/products/");
  const fa = found("fa/markets/" + market.key + ".html", "/fa/products/");
  if (!same(en) || !same(fa)) badMarketLinks.push(market.key);
});
ok("every market page links to the products of that market and to no other",
  badMarketLinks.length === 0, badMarketLinks.join(", "));

const badSections = written.filter(function (one) {
  if (one.kind !== "market" && one.kind !== "country") return false;
  const page = one.page;
  return tradePaths.concat(services).some(function (item) {
    return page.indexOf(esc(item[one.lang])) === -1;
  });
}).map(function (one) { return one.file; });
ok("every market and country page names the four trade paths and the six services",
  badSections.length === 0, badSections.join(", "));

/* A country page lists the products sourced in that country, and the origins
   its product pages name — never a region nothing on the site says. */
const badCountry = [];
countries.forEach(function (country) {
  const name = countrySlug(country);
  const mine = products.filter(function (product) {
    return String(product.origin || "").toUpperCase() === String(country.code || "").toUpperCase();
  });
  const own = mine.map(function (product) { return slug(product.name); });
  const found = function (file, start) {
    return linksOf(read(file)).filter(function (href) {
      return href.indexOf(start) === 0 && /^[a-z0-9-]+\.html$/.test(href.slice(start.length));
    }).map(function (href) { return href.slice(start.length).replace(/\.html$/, ""); });
  };
  const en = read("countries/" + name + ".html");
  const fa = read("fa/countries/" + name + ".html");
  const enList = found("countries/" + name + ".html", "/products/");
  const faList = found("fa/countries/" + name + ".html", "/fa/products/");
  const covers = function (list) {
    return own.length > 0 && own.every(function (one) { return list.indexOf(one) >= 0; });
  };
  const origins = function (lang) {
    const out = [];
    const label = lang === "fa" ? "خاستگاه" : "origin";
    mine.forEach(function (product) {
      const specs = (lang === "fa" && product.fa && product.fa.specs) || product.specs || [];
      specs.forEach(function (row) {
        if (String(row[0]).trim().toLowerCase() === label && row[1]) out.push(row[1]);
      });
    });
    return out;
  };
  const good = covers(enList) && covers(faList) &&
    origins("en").every(function (origin) { return en.indexOf(esc(origin)) >= 0; }) &&
    origins("fa").every(function (origin) { return fa.indexOf(esc(origin)) >= 0; }) &&
    en.indexOf("application/ld+json") >= 0 && fa.indexOf("application/ld+json") >= 0;
  if (!good) badCountry.push(name);
});
ok("every country page lists the products of that origin and its regions",
  badCountry.length === 0, badCountry.join(", "));

ok("the catalogue links to the markets and the countries in both languages",
  catalogue.indexOf("href=\"/markets/\"") >= 0 &&
  catalogue.indexOf("href=\"/countries/\"") >= 0 &&
  catalogueFa.indexOf("href=\"/fa/markets/\"") >= 0 &&
  catalogueFa.indexOf("href=\"/fa/countries/\"") >= 0);
ok("the markets index lists every market in both languages",
  markets.every(function (market) {
    return marketsIndex.indexOf("href=\"/markets/" + market.key + ".html\"") >= 0 &&
      marketsIndexFa.indexOf("href=\"/fa/markets/" + market.key + ".html\"") >= 0;
  }));
ok("the countries index lists every country in both languages",
  countries.every(function (country) {
    const name = countrySlug(country);
    return countriesIndex.indexOf("href=\"/countries/" + name + ".html\"") >= 0 &&
      countriesIndexFa.indexOf("href=\"/fa/countries/" + name + ".html\"") >= 0;
  }));

/* Every link on a written page names a file the build wrote or a page the site
   already has, and every page carries no price and no private record. */
const dead = [];
written.forEach(function (one) {
  linksOf(one.page).forEach(function (href) {
    const target = fileOf(href);
    if (!target || !fs.existsSync(path.join(ROOT, target))) {
      dead.push(one.file + " → " + href);
    }
  });
});
ok("every link on a written page is a file that exists", dead.length === 0,
  dead.slice(0, 3).join(", "));

const pricedAll = [];
written.forEach(function (one) {
  products.forEach(function (product) {
    if (product.price && one.page.indexOf(product.price) >= 0) pricedAll.push(one.file);
  });
});
ok("no written page carries a price", pricedAll.length === 0, pricedAll.slice(0, 3).join(", "));

const privateWords = /\b(REQ|SUP|BUY|DEAL|OFF|USR|REP)-[0-9A-Z]/;
const leaked = written.filter(function (one) {
  return privateWords.test(one.page) || /\bowner\b/i.test(one.page);
}).map(function (one) { return one.file; });
ok("no written page carries a private record or the owner's own words",
  leaked.length === 0, leaked.join(", "));

/* The sitemap lists every page the build wrote, in both languages, each once,
   with the hreflang links of its pair beside it; and every url exists. */
const sitemapWanted = written.map(function (one) { return urlOf(one.file); });
const missingInSitemap = sitemapWanted.filter(function (url) {
  return listed.indexOf(url) === -1;
});
ok("the sitemap lists every page the build wrote, in both languages",
  missingInSitemap.length === 0, missingInSitemap.slice(0, 3).join(", "));
const sitemapKnown = sitemapWanted.concat([BASE + "/"]);
const extraInSitemap = listed.filter(function (url) {
  return sitemapKnown.indexOf(url) === -1;
});
ok("the sitemap lists no page that was not written",
  extraInSitemap.length === 0, extraInSitemap.slice(0, 3).join(", "));
ok("the sitemap names both languages of every page",
  sitemap.indexOf("xmlns:xhtml") >= 0 &&
  pairs.every(function (pair) {
    const enUrl = urlOf(pair.en);
    const faUrl = urlOf(pair.fa);
    return sitemap.indexOf("hreflang=\"en\" href=\"" + enUrl + "\"") >= 0 &&
      sitemap.indexOf("hreflang=\"fa\" href=\"" + faUrl + "\"") >= 0 &&
      sitemap.indexOf("hreflang=\"x-default\" href=\"" + enUrl + "\"") >= 0;
  }));
const sitemapMissing = listed.map(fileOf).filter(function (file) {
  return !fs.existsSync(path.join(ROOT, file));
});
ok("every url in the sitemap is a file that exists",
  sitemapMissing.length === 0, sitemapMissing.slice(0, 3).join(", "));

if (failures.length) {
  console.error("[irx] site test FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] site test: " + passed + " checks passed, " + products.length +
  " product pages, " + markets.length + " market pages, " + countries.length +
  " country pages, two languages, " + listed.length + " urls in the sitemap");
