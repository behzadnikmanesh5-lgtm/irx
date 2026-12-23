/* IRX — the periodic discovery report: a reading of the internal discovery
   engine for a range of days — the needs, the candidates and the gaps of the
   range, counted by country, product and trade path, with no identity of any
   person in the answer, as the numbers and as a CSV file.

   Where the numbers come from: from the engine's own reading and from nothing
   else. A need is a case whose last date falls inside the range, read through
   `discovery.read` (server/discovery.js); the candidates of that need are the
   companies the same reading names; the gaps are the engine's `gapsOf` over
   the cases of the range. No figure is estimated, no row is written for a
   group the engine does not name, and the report writes nothing.

   What is enforced here, not in a page:
   - the range is two real calendar days written YYYY-MM-DD with the end not
     before the start: a range that is not is 400;
   - only a role that reads every row (`records:all`) reads the report — the
     same right the discovery engine asks;
   - the answer carries no buyer, no supplier, no company, no account, no case
     id and no listing id: each row is a group of (country, product, trade
     path) and three numbers;
   - the engine's gap names a country and a trade path and no product, so a
     gap is counted in its own row with an empty product;
   - the CSV is the same rows, a header and one line per group, defused so a
     spreadsheet reads it as numbers and words and never as a program. */

const discovery = require("./discovery.js");
const rbac = require("./rbac.js");

const REPORT = "discovery-period";
const GROUP = ["country", "product", "path"];
const KEEP = 200;
const DAY = 24 * 3600 * 1000;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock
   in every mode. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

/* The date a case is counted on: the last change of the case, or the day it
   was opened when it was never changed — the same order the records use. */
function whenOf(record) {
  const n = Number(record && (record.updatedAt || record.createdAt || record.at));
  return isFinite(n) && n > 0 ? n : 0;
}

/* The reading: the needs of the range (the cases whose last date falls inside
   it), the candidates the engine names for each of them and the engine's gaps
   over those cases — grouped by country, product and trade path. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the discovery report is the company's own reading of its records" };
  }
  const from = dayOf(body.from);
  const to = dayOf(body.to);
  if (!from || !to) {
    return { ok: false, status: 400,
      error: "the range names its two days: from and to, each a real date YYYY-MM-DD" };
  }
  if (to < from) {
    return { ok: false, status: 400, error: "the end of the range is not before its start" };
  }
  const startMs = Date.parse(from + "T00:00:00.000Z");
  const toMs = Date.parse(to + "T00:00:00.000Z") + DAY - 1;
  const days = Math.round((Date.parse(to + "T00:00:00.000Z") - startMs) / DAY) + 1;

  const rows = sources && typeof sources === "object" ? sources : {};
  const parties = Array.isArray(rows.parties) ? rows.parties : [];
  const requests = Array.isArray(rows.requests) ? rows.requests : [];
  const listings = Array.isArray(rows.listings) ? rows.listings : [];
  const markets = Array.isArray(rows.markets) ? rows.markets : [];

  /* The cases of the range: a case whose last date is inside it. */
  const inRange = requests.filter(function (one) {
    if (!one || typeof one !== "object") return false;
    const at = whenOf(one);
    return at >= startMs && at <= toMs;
  });

  const groups = new Map();
  const pick = function (country, product, way) {
    const id = [country, product, way].join("\u0001");
    let row = groups.get(id);
    if (!row) {
      row = { country: country, product: product, path: way,
        needs: 0, candidates: 0, gaps: 0 };
      groups.set(id, row);
    }
    return row;
  };
  const total = { needs: 0, candidates: 0, gaps: 0 };

  const sourcesForEngine = { parties: parties, requests: requests,
    listings: listings, markets: markets };
  inRange.forEach(function (one) {
    /* The need and its candidates are the engine's own reading of the case:
       nothing here scores a company or decides what a need is. */
    const reading = discovery.read({ caseId: text(one.id, 80), now: toMs },
      sourcesForEngine, actor);
    if (!reading || reading.ok !== true || !reading.need) return;
    const need = reading.need;
    const row = pick(text(need.country, 60), text(need.product, 120),
      text(need.path, 20));
    const found = Array.isArray(reading.candidates) ? reading.candidates.length : 0;
    row.needs += 1;
    row.candidates += found;
    total.needs += 1;
    total.candidates += found;
  });

  /* The gaps of the range: the engine's gaps over the cases of the range. */
  const gaps = discovery.gapsOf({ requests: inRange, markets: markets,
    parties: parties, listings: listings });
  gaps.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    const row = pick(text(one.country, 60), "", text(one.path, 20));
    row.gaps += 1;
    total.gaps += 1;
  });

  const out = Array.from(groups.values()).sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.product !== right.product) return left.product < right.product ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  }).slice(0, KEEP);

  return { ok: true, report: REPORT, anonymous: true, engine: "internal-rules",
    range: { from: from, to: to, days: days, fromMs: startMs, toMs: toMs },
    from: from, to: to, days: days, groupBy: GROUP.slice(),
    rows: out, totals: { needs: total.needs, candidates: total.candidates,
      gaps: total.gaps, rows: out.length },
    note: "a reading of the records already here by the internal discovery " +
      "engine and from nothing else: the needs are the cases whose last date " +
      "falls in the range, the candidates are the companies the engine names " +
      "for them and the gaps are the engine's gaps over those cases; each row " +
      "is a country, a product and a trade path and three numbers, and no " +
      "buyer, no company, no account and no case id is in this answer. The " +
      "engine's gap names a country and a trade path and no product." };
}

/* A spreadsheet runs a cell that starts with =, +, - or @ as a formula, and a
   cell that starts with a tab or a carriage return can hide one. Such a value
   is prefixed with a quote, so the file stays a list of numbers and words. */
function defuse(text) {
  const value = String(text === null || text === undefined ? "" : text);
  if (/^[=+\-@\t\r]/.test(value)) return "'" + value;
  return value;
}

/* A cell that holds a comma or a quote is quoted, so a spreadsheet reads one
   value per column and not two. */
function cell(value) {
  const text = defuse(value);
  if (/[",\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

/* The same rows as a CSV: a header and one line per group. The file starts
   with a byte-order mark so a spreadsheet reads its UTF-8 as UTF-8. */
function rows(report) {
  const out = [["country", "product", "path", "needs", "candidates", "gaps"]];
  (report && Array.isArray(report.rows) ? report.rows : []).forEach(function (one) {
    out.push([one.country || "", one.product || "", one.path || "",
      String(one.needs || 0), String(one.candidates || 0), String(one.gaps || 0)]);
  });
  return out;
}

function csv(report) {
  return "\uFEFF" + rows(report).map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

module.exports = { REPORT: REPORT, GROUP: GROUP, KEEP: KEEP, dayOf: dayOf,
  read: read, rows: rows, csv: csv };
