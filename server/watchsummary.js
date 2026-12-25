/* IRX — the periodic watch summary: a reading of every market on the local
   market watch list for a range of days — for each market the cases of the
   range that ask there, the quantity they ask for, the discovery engine's
   gap as it stands now and its written reasons — with totals, as numbers
   and as a CSV file.

   Where the numbers come from: the watch list (server/watchlist.js) is the
   one list of markets, the cases come from the document, and the gap is the
   discovery engine's own gap for that market (`watchlist.gapAt`). No figure
   is estimated, no row is written for a market that is not on the watch
   list, and the summary writes nothing.

   What is enforced here, not in a page:
   - the range is two real calendar days written YYYY-MM-DD with the end not
     before the start: a range that is not is 400;
   - only a role with `state:read` reads the summary — the same right the
     watch list asks — and no session reads nothing;
   - a new case of the range is a case whose opening date (createdAt, or its
     own at/updatedAt for a legacy record) falls inside the range and that asks
     in that country on that trade path — the same demand key of
     server/watchlist.js; editing an old case does not move it into a later range;
   - the answer carries no buyer, no company, no account and no case id:
     each row is a market of the watch list — a country and a trade path —
     with the new cases, the new quantity, the gap now and the written
     reasons;
   - the CSV is the same rows, the header `country,path,newCases,newQty,gap,
     missing` and one line per market, defused so a spreadsheet reads it as
     numbers and words and never as a program;
   - the reading takes optional filters of country (two Latin letters) and
     trade path (one of the four: domestic, export, import, service): only the
     rows of the markets of that country and path are returned, and the totals
     and the CSV keep the same filters; an invalid value is 400;
   - the reading takes an optional second range (compareFrom and compareTo,
     each a real day and the end not before the start, otherwise 400): the
     answer then carries a `compare` block with each market's two ranges, the
     difference of new cases and new quantity and gap, the totals of both
     ranges and the difference, and the markets that are new or reduced; the
     comparison CSV is that table with the header country,path,newCases,
     compareNewCases,caseDiff,newQty,compareNewQty,qtyDiff,gap,compareGap,
     gapChanged,isNew,isReduced. */

const watchlist = require("./watchlist.js");
const rbac = require("./rbac.js");
const taxonomy = require("./taxonomy.js");

const REPORT = "watch-period";
const GROUP = ["country", "path"];
const CSV_HEAD = ["country", "path", "newCases", "newQty", "gap", "missing"];
const CSV_COMPARE_HEAD = ["country", "path", "newCases", "compareNewCases",
  "caseDiff", "newQty", "compareNewQty", "qtyDiff", "gap", "compareGap",
  "gapChanged", "isNew", "isReduced"];
const KEEP = 200;
const DAY = 24 * 3600 * 1000;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function lower(value, max) {
  return text(value, max || 80).toLowerCase();
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock
   in every mode — the one rule of server/discoveryreport.js. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

/* The date a case is counted on: the day it was opened, not the day it was
   last edited. Editing an old case must not move it into a later range. A legacy
   record without createdAt falls back to its own at/updatedAt. */
function whenOf(record) {
  const n = Number(record && (record.createdAt || record.at || record.updatedAt));
  return isFinite(n) && n > 0 ? n : 0;
}

/* A gap value as a comparable object: side and missing sides, or null. */
function gapValue(gap) {
  if (!gap || typeof gap !== "object" || !text(gap.side, 20)) return null;
  return { side: text(gap.side, 20),
    missing: (Array.isArray(gap.missing) ? gap.missing : []).map(function (one) {
      return text(one, 40);
    }).filter(Boolean) };
}

/* The gap snapshots a watched market carries: its previous readings (when the
   row has a gap property — a legacy row without it is unknown) and its current
   reading. Nothing is estimated. */
function gapSnapshots(record) {
  const out = [];
  const history = record && Array.isArray(record.history) ? record.history : [];
  history.forEach(function (one) {
    if (!one || typeof one !== "object" || !Object.prototype.hasOwnProperty.call(one, "gap")) return;
    const at = Number(one.at) || 0;
    const day = one.day ? dayOf(one.day) : (at ? new Date(at).toISOString().slice(0, 10) : "");
    if (day) out.push({ at: at, day: day, gap: gapValue(one.gap) });
  });
  const reading = record && record.reading;
  if (reading && typeof reading === "object" &&
      Object.prototype.hasOwnProperty.call(reading, "gap")) {
    const at = Number(reading.at) || 0;
    const day = at ? new Date(at).toISOString().slice(0, 10) : "";
    if (day) out.push({ at: at, day: day, gap: gapValue(reading.gap) });
  }
  return out;
}

/* The latest recorded gap of a market inside one range, or unknown. A range
   with no reading cannot be given today's gap as its own. */
function rangeGap(record, from, to) {
  const found = gapSnapshots(record).filter(function (one) {
    return one.day >= from && one.day <= to;
  }).sort(function (left, right) { return left.at - right.at; });
  if (!found.length) return { known: false, gap: null, at: 0, day: "" };
  const last = found[found.length - 1];
  return { known: true, gap: last.gap, at: last.at, day: last.day };
}

/* The cases of the range that ask in one market: the same demand key of the
   watch list — the taxonomy country and the trade path — counted only when
   the case was opened inside the range (its opening date, not its last edit). */
function demandOf(requests, country, path, startMs, toMs) {
  const rows = Array.isArray(requests) ? requests : [];
  const cases = rows.filter(function (one) {
    if (!one) return false;
    if (lower(one.path, 20) !== path) return false;
    if (taxonomy.of(one).country !== country) return false;
    const at = whenOf(one);
    return at >= startMs && at <= toMs;
  });
  let qty = 0;
  cases.forEach(function (one) {
    const n = watchlist.quantity(one.qty);
    if (n !== null) qty += n;
  });
  return { cases: cases.length, qty: qty };
}

/* The gap of one market as a comparable word: its side and missing sides. */
function gapKeyOf(gap) {
  if (!gap) return "";
  const missing = Array.isArray(gap.missing) ? gap.missing.join(",") : "";
  return String(gap.side || "") + "|" + missing;
}

/* The summary: every market on the watch list, the cases of the range that
   ask there and their quantity, the engine's gap now with its written
   reasons, and the totals — and no identity of any buyer, company or case. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the watch summary" };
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
  const countryAsked = text(body.country, 60);
  const wantedCountry = countryAsked ? countryAsked.toUpperCase() : "";
  if (wantedCountry && !/^[A-Z]{2}$/.test(wantedCountry)) {
    return { ok: false, status: 400,
      error: "the country filter is two letters: IR, DE…" };
  }
  const pathAsked = text(body.path, 20);
  const wantedPath = pathAsked ? pathAsked.toLowerCase() : "";
  if (wantedPath && watchlist.PATHS.indexOf(wantedPath) === -1) {
    return { ok: false, status: 400,
      error: "the path filter is one of: " + watchlist.PATHS.join(", ") };
  }
  const cFromRaw = text(body.compareFrom, 10);
  const cToRaw = text(body.compareTo, 10);
  const wantsCompare = Boolean(cFromRaw || cToRaw);
  const compareFrom = wantsCompare ? dayOf(cFromRaw) : "";
  const compareTo = wantsCompare ? dayOf(cToRaw) : "";
  if (wantsCompare && (!compareFrom || !compareTo)) {
    return { ok: false, status: 400,
      error: "the comparison names its two days: compareFrom and compareTo, each a real date YYYY-MM-DD" };
  }
  if (wantsCompare && compareTo < compareFrom) {
    return { ok: false, status: 400,
      error: "the end of the comparison is not before its start" };
  }
  const compareStartMs = wantsCompare ? Date.parse(compareFrom + "T00:00:00.000Z") : 0;
  const compareToMs = wantsCompare
    ? Date.parse(compareTo + "T00:00:00.000Z") + DAY - 1 : 0;
  const compareDays = wantsCompare
    ? Math.round((Date.parse(compareTo + "T00:00:00.000Z") - compareStartMs) / DAY) + 1 : 0;
  const startMs = Date.parse(from + "T00:00:00.000Z");
  const toMs = Date.parse(to + "T00:00:00.000Z") + DAY - 1;
  const days = Math.round((Date.parse(to + "T00:00:00.000Z") - startMs) / DAY) + 1;

  const rows = sources && typeof sources === "object" ? sources : {};
  const requests = Array.isArray(rows.requests) ? rows.requests : [];
  const watched = Array.isArray(rows.watches) ? rows.watches : [];
  const total = { newCases: 0, newQty: 0, gaps: 0 };
  const cmpTotal = { newCases: 0, newQty: 0, gaps: 0 };
  const out = [];
  const cmpOut = [];
  watched.forEach(function (record) {
    if (!record || typeof record !== "object") return;
    const country = text(record.country, 60).toUpperCase();
    const path = text(record.path, 20).toLowerCase();
    if (!country || !path) return;
    if (wantedCountry && country !== wantedCountry) return;
    if (wantedPath && path !== wantedPath) return;
    const demand = demandOf(requests, country, path, startMs, toMs);
    const gap = watchlist.gapAt(rows, country, path);
    const reasons = [];
    if (demand.cases > 0) {
      reasons.push(demand.cases + " new case" + (demand.cases === 1 ? "" : "s") +
        " ask" + (demand.cases === 1 ? "s" : "") + " in this market in the range");
    }
    if (gap) {
      gap.reasons.forEach(function (one) { reasons.push(one); });
    } else {
      reasons.push("no gap is open in this market");
    }
    out.push({ country: country, path: path,
      newCases: demand.cases, newQty: demand.qty,
      gap: gap, reasons: reasons });
    total.newCases += demand.cases;
    total.newQty += demand.qty;
    if (wantsCompare) {
      const cmp = demandOf(requests, country, path, compareStartMs, compareToMs);
      const primaryRange = rangeGap(record, from, to);
      const compareRange = rangeGap(record, compareFrom, compareTo);
      const bothKnown = primaryRange.known && compareRange.known;
      const primaryHas = demand.cases > 0 || demand.qty > 0;
      const compareHas = cmp.cases > 0 || cmp.qty > 0;
      if (primaryRange.known && primaryRange.gap) total.gaps += 1;
      if (compareRange.known && compareRange.gap) cmpTotal.gaps += 1;
      cmpOut.push({ country: country, path: path,
        newCases: demand.cases, compareNewCases: cmp.cases,
        caseDiff: demand.cases - cmp.cases,
        newQty: demand.qty, compareNewQty: cmp.qty,
        qtyDiff: demand.qty - cmp.qty,
        gap: primaryRange.gap, compareGap: compareRange.gap,
        gapKnown: { primary: primaryRange.known, compare: compareRange.known },
        gapNow: gap,
        gapChanged: bothKnown ? gapKeyOf(primaryRange.gap) !== gapKeyOf(compareRange.gap) : null,
        isNew: primaryHas && !compareHas,
        isReduced: compareHas &&
          (cmp.cases > demand.cases || cmp.qty > demand.qty) });
      cmpTotal.newCases += cmp.cases;
      cmpTotal.newQty += cmp.qty;
    } else if (gap) {
      total.gaps += 1;
    }
  });
  const byMarket = function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
  };
  out.sort(byMarket);
  if (wantsCompare) cmpOut.sort(byMarket);
  const kept = out.slice(0, KEEP);
  const keptCompare = wantsCompare ? cmpOut.slice(0, KEEP) : [];
  const answer = { ok: true, report: REPORT, anonymous: true, engine: "internal-rules",
    range: { from: from, to: to, days: days, fromMs: startMs, toMs: toMs },
    from: from, to: to, days: days, country: wantedCountry, path: wantedPath,
    groupBy: GROUP.slice(),
    rows: kept, totals: { newCases: total.newCases, newQty: total.newQty,
      gaps: total.gaps, rows: kept.length },
    note: "a reading of the markets on the local market watch list for a range " +
      "of days: the cases opened in the range that ask in that country on that " +
      "trade path, the quantity they ask for, and the discovery engine's gap " +
      "for the market as it stands now with its written reasons. Each row is a " +
      "country and a trade path, and no buyer, no company, no account and no case id is in this answer." };
  if (wantsCompare) {
    answer.compare = { from: compareFrom, to: compareTo, days: compareDays,
      rows: keptCompare,
      totals: { newCases: cmpTotal.newCases, newQty: cmpTotal.newQty,
        gaps: cmpTotal.gaps, rows: keptCompare.length },
      delta: { newCases: total.newCases - cmpTotal.newCases,
        newQty: total.newQty - cmpTotal.newQty,
        gaps: total.gaps - cmpTotal.gaps,
        rows: kept.length - keptCompare.length },
      note: "each range's gap is the latest gap recorded by a reading of that " +
        "market inside the range; when a range has no recorded reading its gap " +
        "is unknown and gapChanged is null. The summary range may carry a gap " +
        "only from its own readings, never today's gap copied onto another range." };
  }
  return answer;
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

/* The same rows as a CSV: the header and one line per market, the gap as its
   side and the missing sides joined by a space. */
function rows(report) {
  const out = [CSV_HEAD.slice()];
  (report && Array.isArray(report.rows) ? report.rows : []).forEach(function (one) {
    const gap = one.gap;
    out.push([one.country || "", one.path || "",
      String(one.newCases || 0), String(one.newQty || 0),
      gap ? String(gap.side || "") : "",
      gap && Array.isArray(gap.missing) ? gap.missing.join(" ") : ""]);
  });
  return out;
}

function csv(report) {
  return "\uFEFF" + rows(report).map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

/* The comparison table as CSV: the same rows the answer's compare block
   carries — both ranges' cases and quantity, the differences, both gaps, the
   gap change and the new and reduced marks — with its own header. */
function compareRows(report) {
  const out = [CSV_COMPARE_HEAD.slice()];
  const compare = report && report.compare && typeof report.compare === "object"
    ? report.compare : null;
  const list = compare && Array.isArray(compare.rows) ? compare.rows : [];
  list.forEach(function (one) {
    const gap = one && one.gap;
    const cmpGap = one && one.compareGap;
    out.push([
      one && one.country || "", one && one.path || "",
      String(Number(one && one.newCases) || 0),
      String(Number(one && one.compareNewCases) || 0),
      String(Number(one && one.caseDiff) || 0),
      String(Number(one && one.newQty) || 0),
      String(Number(one && one.compareNewQty) || 0),
      String(Number(one && one.qtyDiff) || 0),
      gap ? String(gap.side || "") : "",
      cmpGap ? String(cmpGap.side || "") : "",
      one && one.gapChanged === true ? "yes"
        : (one && one.gapChanged === false ? "no" : ""),
      one && one.isNew === true ? "yes" : "no",
      one && one.isReduced === true ? "yes" : "no"
    ]);
  });
  return out;
}

function compareCsv(report) {
  return "\uFEFF" + compareRows(report).map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

module.exports = { REPORT: REPORT, GROUP: GROUP, CSV_HEAD: CSV_HEAD,
  CSV_COMPARE_HEAD: CSV_COMPARE_HEAD, KEEP: KEEP,
  dayOf: dayOf, whenOf: whenOf, demandOf: demandOf, gapSnapshots: gapSnapshots,
  rangeGap: rangeGap, read: read, rows: rows,
  csv: csv, compareRows: compareRows, compareCsv: compareCsv };
