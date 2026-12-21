/* IRX — the aggregate demand: how many cases ask for what, by country,
   product and trade path, with no identity in the answer.

   Where it lives: one function, in this file, over the cases of the document
   (server/request.js): nothing is written and nothing is invented.

   What is enforced here, not in a page:
   - each row is one group of (country, product, path) with the number of cases
     in it; the answer carries no buyer, no buyer id, no owner id, no case id and
     no case code, so a copy of it names no person and no company;
   - the keys are the same four of server/taxonomy.js the parties and the
     listings read: country in upper case, product in lower case, so "ir" and
     "IR" are one country and "Pistachio Kernels" and "pistachio kernels" one
     product;
   - the filter names a country, a product or one of the four trade paths and
     narrows the rows; a word outside the four paths is refused, never ignored;
   - a quantity is added only when it is a number: a case whose quantity is
     words ("to be confirmed") is counted in `text`, never added as a zero. */

const taxonomy = require("./taxonomy.js");
const requestRules = require("./request.js");

const GROUP = ["country", "product", "path"];
const KEEP = 200;

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function number(value) {
  const n = Number(value);
  return isFinite(n) ? n : null;
}

function report(doc, input) {
  const body = input && typeof input === "object" ? input : {};
  const asked = taxonomy.filter(body);
  const path = clean(body.path, 20).toLowerCase();
  if (path && requestRules.PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: " + requestRules.PATHS.join(", ") };
  }
  const rows = Array.isArray(doc && doc.requests) ? doc.requests : [];
  const groups = new Map();
  const total = { requests: 0, qty: 0, numeric: 0, text: 0 };
  rows.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    const keys = taxonomy.of(one);
    const country = keys.country;
    const product = keys.product || "";
    const way = clean(one.path, 20).toLowerCase();
    if (asked.country && country !== asked.country) return;
    if (asked.product && keys.products.indexOf(asked.product) === -1) return;
    if (path && way !== path) return;
    const id = [country, product, way].join("\u0001");
    let row = groups.get(id);
    if (!row) {
      row = { country: country, product: product, path: way,
        requests: 0, qty: 0, numeric: 0, text: 0, units: [] };
      groups.set(id, row);
    }
    row.requests += 1;
    total.requests += 1;
    const qty = number(one.qty);
    if (qty !== null) {
      row.qty += qty;
      row.numeric += 1;
      total.qty += qty;
      total.numeric += 1;
    } else {
      row.text += 1;
      total.text += 1;
    }
    const unit = clean(one.unit, 20);
    if (unit && row.units.indexOf(unit) === -1 && row.units.length < 10) row.units.push(unit);
  });
  const list = Array.from(groups.values()).sort(function (left, right) {
    if (right.requests !== left.requests) return right.requests - left.requests;
    if (right.qty !== left.qty) return right.qty - left.qty;
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.product !== right.product) return left.product < right.product ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  }).slice(0, KEEP);
  return { ok: true, anonymous: true, groupBy: GROUP.slice(), rows: list,
    total: total, filters: { country: asked.country, product: asked.product, path: path },
    note: "each row counts cases by country, product and trade path; no buyer, no owner " +
      "and no case id is in this answer, and qty adds only the numeric quantities " +
      "(a case whose qty is words is counted in text)" };
}

module.exports = { GROUP: GROUP, KEEP: KEEP, report: report };
