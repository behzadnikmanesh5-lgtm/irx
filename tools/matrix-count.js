/* IRX — the count of the 110-row matrix.
   The matrix's own table is the record; docs/MATRIX-STATUS-REVIEW.md corrects
   the status of the rows the P0 review proved, and names the test that proved it.
   Counting from the two files, not from memory, is the whole point: a number in a
   report and the rows a reader sees cannot drift apart.

   A row read twice, a corrected id the table does not have, a status outside the
   list, or a correction with no evidence FAILS the build. Nothing is connected to
   and nothing is written here. */

const fs = require("fs");
const path = require("path");

const MATRIX = path.join(__dirname, "..", "docs", "MASTER-IMPLEMENTATION-MATRIX.md");
const REVIEW = path.join(__dirname, "..", "docs", "MATRIX-STATUS-REVIEW.md");
const WANTED = 110;

const STATUSES = ["IMPLEMENTED & TESTED", "IMPLEMENTED NOT TESTED", "PARTIAL",
  "NOT IMPLEMENTED", "NOT VERIFIED", "BLOCKED", "SUPERSEDED", "NOT APPLICABLE"];

const failures = [];

function cells(line) {
  const trimmed = line.trim();
  if (trimmed.indexOf("|") !== 0) return null;
  return trimmed.split("|").slice(1, -1).map(function (cell) { return cell.trim(); });
}

/* ---- the matrix's own table: from its first M-row to the next heading ---- */
const lines = fs.readFileSync(MATRIX, "utf8").split(/\r?\n/);
const starts = lines.findIndex(function (line) { return /^\|\s*M-\d+\s*\|/.test(line.trim()); });
if (starts === -1) {
  console.error("[irx] matrix count FAILED: no M-row was found");
  process.exit(1);
}
let stops = lines.length;
for (let at = starts; at < lines.length; at += 1) {
  if (/^##\s/.test(lines[at])) { stops = at; break; }
}

const table = [];
for (let at = starts; at < stops; at += 1) {
  const parts = cells(lines[at]);
  if (!parts || !/^M-\d+$/.test(parts[0] || "")) continue;
  table.push({ id: parts[0], status: parts[3] || "" });
}

const byId = {};
table.forEach(function (row) {
  if (byId[row.id]) failures.push(row.id + " is read twice in the table");
  if (STATUSES.indexOf(row.status) === -1) {
    failures.push(row.id + " has a status outside the list: " + (row.status || "empty"));
  }
  byId[row.id] = row.status;
});
if (table.length !== WANTED) {
  failures.push("the table has " + table.length + " rows, not " + WANTED);
}

/* ---- the P0 review: one correction per row, and each one names a test ----
   The review is written round after round, so a row may be corrected again
   later: the last correction is the one that counts, and a row that is not in
   the four-column form is another table, not a correction. */
const review = [];
fs.readFileSync(REVIEW, "utf8").split(/\r?\n/).forEach(function (line) {
  const parts = cells(line);
  if (!parts || !/^M-\d+$/.test(parts[0] || "")) return;
  if (parts.length !== 4) return;
  if (review.indexOf(parts[0]) === -1) review.push(parts[0]);
  if (!byId[parts[0]]) {
    failures.push(parts[0] + " is corrected but is not in the table");
    return;
  }
  if (STATUSES.indexOf(parts[1]) === -1) {
    failures.push(parts[0] + " is corrected to a status outside the list: " + (parts[1] || "empty"));
  }
  if (String(parts[2] || "").length < 10) {
    failures.push(parts[0] + " is corrected with no evidence");
  }
  byId[parts[0]] = parts[1];
});

/* ---- the totals the review states: compared here, so a report cannot drift ---- */
const expected = {};
fs.readFileSync(REVIEW, "utf8").split(/\r?\n/).forEach(function (line) {
  const parts = cells(line);
  if (!parts || parts.length !== 2) return;
  if (STATUSES.indexOf(parts[0]) === -1 || !/^\d+$/.test(parts[1] || "")) return;
  expected[parts[0]] = Number(parts[1]);
});

const counts = {};
STATUSES.forEach(function (status) { counts[status] = 0; });
const total = Object.keys(byId).length;
Object.keys(byId).forEach(function (id) { counts[byId[id]] += 1; });

if (Object.keys(expected).length !== STATUSES.length) {
  failures.push("the review states " + Object.keys(expected).length +
    " totals, not " + STATUSES.length);
}
STATUSES.forEach(function (status) {
  if (expected[status] === undefined) return;
  if (expected[status] !== counts[status]) {
    failures.push(status + ": the review says " + expected[status] +
      ", the rows say " + counts[status]);
  }
});

const tested = counts["IMPLEMENTED & TESTED"];
const percent = total ? Math.round((tested / total) * 1000) / 10 : 0;

/* ---- the 321-row reconciliation: its summary must be the count of its own
   rows. The previous header drifted from the rows (302/4/12/3 against
   303/9/6/3), so the build reads the rows and compares the four summary
   numbers with them. It also counts the rows whose evidence is documented
   only, so a document count is never printed as an execution proof. ---- */
const ROWS321 = path.join(__dirname, "..", "docs", "IRX-ROUND-43-RECONCILIATION-321.md");
const DOCUMENTED_ONLY_WANTED = 161;
const persianNumber = function (value) {
  const digits = "۰۱۲۳۴۵۶۷۸۹";
  const latin = String(value || "").replace(/[۰-۹]/g, function (one) { return String(digits.indexOf(one)); });
  return /^\d+$/.test(latin) ? Number(latin) : NaN;
};
const rows321 = { total: 0, "کامل": 0, "جزئی": 0, "نیست": 0, "مالک": 0, documented: 0 };
const summary321 = {};
fs.readFileSync(ROWS321, "utf8").split(/\r?\n/).forEach(function (line) {
  const parts = cells(line);
  if (!parts) return;
  if (/^\d+$/.test(parts[0] || "") && parts.length >= 4) {
    const status = String(parts[2] || "").trim();
    if (["کامل", "جزئی", "نیست", "مالک"].indexOf(status) === -1 &&
        !/^کامل/.test(status)) return;
    rows321.total += 1;
    if (/^کامل/.test(status)) rows321["کامل"] += 1;
    else rows321[status] += 1;
    if (String(parts[3] || "").indexOf("فاقد شاهد اجرایی نام‌برده") >= 0) rows321.documented += 1;
    return;
  }
  if (parts.length === 3 && rows321[parts[0]] !== undefined &&
      ["کامل", "جزئی", "نیست", "مالک"].indexOf(parts[0]) !== -1) {
    const n = persianNumber(parts[1]);
    if (isFinite(n)) summary321[parts[0]] = n;
  }
});
if (rows321.total !== 321) {
  failures.push("the 321 table has " + rows321.total + " rows, not 321");
}
["کامل", "جزئی", "نیست", "مالک"].forEach(function (status) {
  if (summary321[status] !== rows321[status]) {
    failures.push("321 summary " + status + " says " + summary321[status] +
      ", the rows say " + rows321[status]);
  }
});
if (rows321.documented !== DOCUMENTED_ONLY_WANTED) {
  failures.push("321 documented-only complete rows: expected " + DOCUMENTED_ONLY_WANTED +
    ", found " + rows321.documented);
}

if (failures.length) {
  console.error("[irx] matrix count FAILED: " + failures.join(" | "));
  process.exit(1);
}

console.log("[irx] matrix count: " + total + " rows, " + review.length +
  " corrected by the P0 review, " + (total - review.length) + " not reviewed yet");
STATUSES.forEach(function (status) {
  console.log("  " + status + ": " + counts[status]);
});
console.log("  rows with a named test: " + tested + "/" + total + " (" + percent + "%)");
console.log("  321 reconciliation: " + rows321.total + " rows (" +
  rows321["کامل"] + " complete, " + rows321["جزئی"] + " partial, " +
  rows321["نیست"] + " not done, " + rows321["مالک"] + " owner; " +
  rows321.documented + " complete rows documented only)");
