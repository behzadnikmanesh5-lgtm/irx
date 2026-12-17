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

/* The only percentage this project states: a row whose own test ran and passed.
   A green build is not that test, so a row stays IMPLEMENTED NOT TESTED until its
   assertion is named in the review. */
const percent = total ? Math.round((tested / total) * 1000) / 10 : 0;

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
