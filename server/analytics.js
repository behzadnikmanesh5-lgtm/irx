/* IRX — the catalogue's analytics: views, inquiries, requests and the markets
   they fall in, counted in groups of country, product and trade path and with
   no identity in the answer.

   Every number is added from the records handed to `report`: no estimate, no
   figure filled in, and no row for a group the records do not name. Only a
   published listing is in the catalogue, and its own `views` and `inquiries`
   counters are what is added; a draft, archived or deleted listing is not
   counted. A case counts by its path, its product and its destination country
   (the same keys of server/taxonomy.js every list reads).

   What is enforced here, not in a page:
   - the answer carries no buyer, no supplier, no owner, no account and no
     listing id: each row is a group of (country, product, path) and numbers;
   - a filter narrows the rows by country, product or path, and a path outside
     the four trade paths is refused with 400, never ignored;
   - a market is one line of the owner's registry (its country and trade path)
     with the four counts that fall in it and whether it is open: a market with
     no record in the answer is an honest zero, and the registry's state is read,
     never guessed. */

const taxonomy = require("./taxonomy.js");
const requestRules = require("./request.js");

const GROUP = ["country", "product", "path"];
const KEEP = 200;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function count(value) {
  const n = Number(value);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function report(input) {
  const body = input && typeof input === "object" ? input : {};
  const asked = taxonomy.filter(body);
  const path = text(body.path, 20).toLowerCase();
  if (path && requestRules.PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: " + requestRules.PATHS.join(", ") };
  }
  const listingRows = Array.isArray(body.listings) ? body.listings : [];
  const requestRows = Array.isArray(body.requests) ? body.requests : [];
  const marketRows = Array.isArray(body.markets) ? body.markets : [];

  const groups = new Map();
  const pick = function (country, product, way) {
    const id = [country, product, way].join("\u0001");
    let row = groups.get(id);
    if (!row) {
      row = { country: country, product: product, path: way,
        listings: 0, views: 0, inquiries: 0, requests: 0 };
      groups.set(id, row);
    }
    return row;
  };
  const total = { listings: 0, views: 0, inquiries: 0, requests: 0 };

  listingRows.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    if (one.status !== "published") return;
    if (!taxonomy.matches(one, asked)) return;
    const way = text(one.path, 20).toLowerCase();
    if (path && way !== path) return;
    const keys = taxonomy.of(one);
    const row = pick(keys.country, keys.product, way);
    const views = count(one.views);
    const inquiries = count(one.inquiries);
    row.listings += 1;
    row.views += views;
    row.inquiries += inquiries;
    total.listings += 1;
    total.views += views;
    total.inquiries += inquiries;
  });

  requestRows.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    if (!taxonomy.matches(one, asked)) return;
    const way = text(one.path, 20).toLowerCase();
    if (path && way !== path) return;
    const keys = taxonomy.of(one);
    const row = pick(keys.country, keys.product, way);
    row.requests += 1;
    total.requests += 1;
  });

  /* Market performance: one line per market of the registry with the counts
     that fall in it. The filter narrows the registry by country and path; a
     market carries no product, so a product filter only narrows the counts. */
  const markets = marketRows.filter(function (one) {
    if (!one || typeof one !== "object") return false;
    const country = taxonomy.country(one.country);
    const way = text(one.path, 20).toLowerCase();
    if (asked.country && country !== asked.country) return false;
    if (path && way !== path) return false;
    return Boolean(country && way);
  }).map(function (one) {
    const country = taxonomy.country(one.country);
    const way = text(one.path, 20).toLowerCase();
    const sum = { listings: 0, views: 0, inquiries: 0, requests: 0 };
    groups.forEach(function (row) {
      if (row.country !== country || row.path !== way) return;
      sum.listings += row.listings;
      sum.views += row.views;
      sum.inquiries += row.inquiries;
      sum.requests += row.requests;
    });
    return { country: country, path: way, name: text(one.name, 120),
      active: one.active !== false, currency: text(one.currency, 3).toUpperCase(),
      listings: sum.listings, views: sum.views, inquiries: sum.inquiries,
      requests: sum.requests };
  }).sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  });

  const rows = Array.from(groups.values()).sort(function (left, right) {
    const leftAll = left.views + left.inquiries + left.requests;
    const rightAll = right.views + right.inquiries + right.requests;
    if (rightAll !== leftAll) return rightAll - leftAll;
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.product !== right.product) return left.product < right.product ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  }).slice(0, KEEP);

  return { ok: true, anonymous: true, groupBy: GROUP.slice(), rows: rows,
    total: total, markets: markets,
    filters: { country: asked.country, product: asked.product, path: path },
    note: "each row counts published listings and cases by country, product and " +
      "trade path; no buyer, no supplier, no owner, no account and no listing id " +
      "is in this answer, and views and inquiries are the published listings' own " +
      "counters" };
}

module.exports = { GROUP: GROUP, KEEP: KEEP, report: report };
