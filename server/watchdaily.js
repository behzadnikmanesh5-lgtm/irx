/* IRX — the daily watch digest: for each account that has watched markets
   with something new on the day — a new gap or new demand since the previous
   reading — one outbox row is queued on the allowed internal channel, with
   the list of that day's markets and the reason of each, and nothing else.

   What is enforced here, not in a page:
   - the markets and their reasons are the watch list's own reading
     (`watchlist.rowOf`, in server/watchlist.js), taken against the previous
     reading of each market: a market with no new case, no new quantity and
     no new gap is not in the digest, and a market of another account never
     is;
   - the day is the real UTC day asked for (or today): one key for the account
     in the day — WATCHDAY:<YYYY-MM-DD>:<account> — so a second run in the
     same day is the same row and the next day is a new one;
   - the row is on the internal channel of the one allowed list
     (`outbox.CHANNELS`, in server/outbox.js) and its recipient is the account
     id — never an address;
   - the words list each market of that day with its written reason and
     carry no way to reach anyone: no email, no phone, no link and no handle
     — the scan of server/bypass.js finds no sign in them — and no case id;
   - nothing here sends anything: the row waits in the outbox for the relay,
     and a reading writes nothing. A reading also returns the digest rows
     already queued in the outbox with the `WATCHDAY:` key — the day, the
     account, that day's markets with the reason of each and the time it was
     queued, with no contact and no case id. The CSV is the same queued rows,
     one line per market, with the header day,account,country,path,reasons,
     queuedAt, defused so a spreadsheet reads words and numbers and never a
     program.
   - the reading takes an optional `account` filter (the account id trimmed to
     at most eighty characters): only that account's plan rows and queued
     digest rows are returned, in the reading and in the CSV alike; an
     account with no row answers an empty 200, and the answer still carries no
     contact and no case id;
   - the reading takes an optional range of days for the queued digests —
     `from` and `to`, each a real day YYYY-MM-DD and the end not before the
     start (any invalid value or range is 400): only the queued digests whose
     day falls inside that range are returned, in the reading and in the CSV
     alike, together with the account filter and the plan day;
   - the pass that queues the rows takes the same optional `account` filter
     (trimmed to at most eighty characters): only that account's digest row is
     queued, and the answer's accounts, markets and notifications are that
     account's own; an account with no row of the day queues nothing and
     answers 200 with zero, the day's key and the watch.daily audit line stay
     as they are, and the answer still carries no contact and no case id. */

const watchlist = require("./watchlist.js");
const rbac = require("./rbac.js");

const CHANNEL = "internal";
const KEY_PREFIX = "WATCHDAY:";
const KEEP = 200;
const CSV_HEAD = ["day", "account", "country", "path", "reasons", "queuedAt"];
const BODY_HEAD = "Your watch list for the day ";
const BODY_TAIL = ". These watched markets have a new gap or new demand since the " +
  "previous reading. The watch list is read on the command page.";
const PATH_FA = { domestic: "داخلی", export: "صادرات", import: "واردات", service: "خدمات" };
const NOTE = "the daily digest of the local market watch list: for each account with " +
  "a watched market that has a new gap or new demand since its previous reading, one " +
  "outbox row on the allowed internal channel for that account, once for each account " +
  "in each day, with the list of that day's markets and the reason of each and no " +
  "email, phone, link, handle or case id in the words; nothing is sent: the row " +
  "waits in the outbox for the relay";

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

function today() {
  return new Date().toISOString().slice(0, 10);
}

/* One event, one key: the day and the account. A second run of the same day
   finds the same key, and the next day or another account is another. */
function keyOf(day, accountId) {
  return (KEY_PREFIX + text(day, 10) + ":" + text(accountId, 80)).slice(0, 64);
}

/* Why one market is in the day's digest: the new demand and the new or
   changed gap of its row, with the watch list's own wording. A market with no
   new case, no new quantity and no new gap has no reason and is left out. */
function reasonOf(plan) {
  const reasons = [];
  const newCases = Number(plan && plan.new && plan.new.cases) || 0;
  const newQty = Number(plan && plan.new && plan.new.qty) || 0;
  if (newCases > 0) {
    reasons.push(newCases + " new case" + (newCases === 1 ? "" : "s") +
      " ask" + (newCases === 1 ? "s" : "") + " in this market since the previous reading");
  }
  if (newQty > 0) {
    reasons.push(newQty + " more quantity is asked in this market since the previous reading");
  }
  if (plan && plan.gapNew === true) {
    const before = plan.previous && plan.previous.gap;
    const wasGap = Boolean(before && before.side);
    if (wasGap) {
      const missing = plan.gap && Array.isArray(plan.gap.missing) ? plan.gap.missing : [];
      reasons.push("the missing side of the gap changed since the previous reading (" +
        missing.join(", ") + ")");
    } else {
      reasons.push("a gap is open in this market and none was open at the previous reading");
    }
  }
  return reasons;
}

function lineOf(one, fa) {
  const country = text(one && one.country, 60).toUpperCase() || "—";
  const path = text(one && one.path, 20).toLowerCase();
  const name = fa ? (PATH_FA[path] || path) : path;
  const why = (Array.isArray(one && one.reasons) ? one.reasons : []).join("; ");
  return country + " / " + name + " — " + why;
}

/* The words of one account's daily digest: the day, the list of its markets
   of that day with the reason of each, and nothing that reaches a person — no
   email, no phone, no link and no handle — and no case id. */
function wordsFor(row) {
  const day = text(row && row.day, 10);
  const markets = Array.isArray(row && row.markets) ? row.markets : [];
  const enLines = markets.map(function (one) { return lineOf(one, false); });
  const faLines = markets.map(function (one) { return lineOf(one, true); });
  const en = "Your watch list for the day " + day + ": " +
    (enLines.length ? enLines.join(" | ") + ". " : "") +
    "These watched markets have a new gap or new demand since the previous reading. " +
    "The watch list is read on the command page.";
  const fa = "فهرست دیده‌بان شما برای روز " + day + ": " +
    (faLines.length ? faLines.join(" | ") + ". " : "") +
    "این بازارهای زیر نظر از زمان خوانش پیشین شکاف تازه یا تقاضای تازه دارند. " +
    "فهرست دیده‌بان در صفحهٔ فرمان خوانده می‌شود.";
  return { fa: fa, en: en };
}

/* The outbox row of one account's day: on the internal channel, to the
   account id — never an address — with the day's key and the digest's own
   words. */
function outboxOf(row, at) {
  const words = wordsFor(row);
  return { channel: CHANNEL, to: text(row && row.accountId, 80), body: words.en,
    key: text(row && row.key, 64), at: Number(at) || Date.now() };
}

/* The day of one digest key: WATCHDAY:<YYYY-MM-DD>:<account>. A key with
   another prefix, or a day that is no real day, has none. */
function dayOfKey(key) {
  const raw = text(key, 64);
  if (raw.indexOf(KEY_PREFIX) !== 0) return "";
  const rest = raw.slice(KEY_PREFIX.length);
  const end = rest.indexOf(":");
  const day = end >= 0 ? rest.slice(0, end) : rest;
  return dayOf(day);
}

/* The markets of one digest row as its words carry them: each line is
   `country / path — reason; reason`, lines separated by ` | `. The words are
   this module's own (wordsFor), so the reading gives the same day, each
   market and its reasons without writing anything new. */
function marketsFromBody(body) {
  const raw = String(body === null || body === undefined ? "" : body);
  if (raw.indexOf(BODY_HEAD) !== 0) return [];
  const rest = raw.slice(BODY_HEAD.length);
  const colon = rest.indexOf(": ");
  if (colon < 0) return [];
  let listText = rest.slice(colon + 2);
  const tailAt = listText.indexOf(BODY_TAIL);
  if (tailAt >= 0) listText = listText.slice(0, tailAt);
  const out = [];
  listText.split(" | ").forEach(function (piece) {
    const line = piece.trim();
    if (!line) return;
    const dashAt = line.indexOf(" — ");
    if (dashAt < 0) return;
    const left = line.slice(0, dashAt);
    const why = line.slice(dashAt + 3);
    const slashAt = left.indexOf(" / ");
    if (slashAt < 0) return;
    const country = text(left.slice(0, slashAt), 60).toUpperCase();
    const path = text(left.slice(slashAt + 3), 20).toLowerCase();
    if (!country || !path) return;
    const reasons = why.split("; ").map(function (one) {
      return text(one, 300);
    }).filter(Boolean);
    out.push({ country: country, path: path, reasons: reasons });
  });
  return out;
}

/* One digest row already in the outbox, read for the owner: its day, its
   account, the markets of that day with the reason of each and the time it
   was queued, with no contact and no case id. A row not keyed WATCHDAY: is
   not a daily digest row. */
function queuedDigestOf(row) {
  if (!row || typeof row !== "object") return null;
  const key = text(row.idempotencyKey, 64);
  if (key.indexOf(KEY_PREFIX) !== 0) return null;
  const day = dayOfKey(key);
  if (!day) return null;
  const after = key.slice(KEY_PREFIX.length + day.length + 1);
  const accountId = text(row.to, 80) || text(after, 80) || "owner";
  const markets = marketsFromBody(row.body);
  const queuedAt = Number(row.at) || 0;
  return { key: key, day: day, accountId: accountId,
    count: markets.length, markets: markets,
    queuedAt: queuedAt, at: queuedAt };
}

/* The digest rows already queued in the outbox, newest first and at most
   KEEP, with the day, the account, the markets of that day with their reasons
   and the time queued; when an account is named, only that account's rows;
   when a range of days is named, only the rows whose day is inside it. */
function queuedDigestsOf(outboxRows, account, from, to) {
  const wanted = text(account, 80);
  const since = dayOf(from);
  const until = dayOf(to);
  return (Array.isArray(outboxRows) ? outboxRows : []).map(queuedDigestOf)
    .filter(function (one) {
      if (!one) return false;
      if (wanted && one.accountId !== wanted) return false;
      if (since && one.day < since) return false;
      if (until && one.day > until) return false;
      return true;
    }).sort(function (left, right) {
      return Number(right.queuedAt) - Number(left.queuedAt);
    }).slice(0, KEEP);
}

/* The reading: the watched markets whose row has something new since its
   previous reading, grouped by the account that put them on the list, and
   whether the account's day is already queued in the outbox. Nothing is
   written. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the daily watch digest is the company's own reading of its records" };
  }
  const asked = text(body.day, 10);
  const day = asked ? dayOf(asked) : today();
  if (!day) {
    return { ok: false, status: 400, error: "the day is a real date, YYYY-MM-DD" };
  }
  const account = text(body.account, 80);
  const fromRaw = text(body.from, 10);
  const from = fromRaw ? dayOf(fromRaw) : "";
  if (fromRaw && !from) {
    return { ok: false, status: 400, error: "from is a real day, YYYY-MM-DD" };
  }
  const toRaw = text(body.to, 10);
  const to = toRaw ? dayOf(toRaw) : "";
  if (toRaw && !to) {
    return { ok: false, status: 400, error: "to is a real day, YYYY-MM-DD" };
  }
  if (from && to && from > to) {
    return { ok: false, status: 400,
      error: "the period starts before it ends: from is after to" };
  }
  const rows = sources && typeof sources === "object" ? sources : {};
  const watches = Array.isArray(rows.watches) ? rows.watches : [];
  const queuedRows = Array.isArray(rows.outbox) ? rows.outbox : [];
  const groups = {};
  const order = [];
  watches.forEach(function (record) {
    if (!record || typeof record !== "object") return;
    const country = text(record.country, 60).toUpperCase();
    const path = text(record.path, 20).toLowerCase();
    if (!country || !path) return;
    const plan = watchlist.rowOf(record, rows);
    const hasNew = plan.new.cases > 0 || plan.new.qty > 0 || plan.gapNew === true;
    if (!hasNew) return;
    const reasons = reasonOf(plan);
    if (!reasons.length) return;
    const accountId = text(record.by, 80) || "owner";
    if (!groups[accountId]) { groups[accountId] = []; order.push(accountId); }
    groups[accountId].push({ country: country, path: path,
      newCases: plan.new.cases, newQty: plan.new.qty,
      gapNew: plan.gapNew === true, reasons: reasons });
  });
  order.sort();
  const out = [];
  order.forEach(function (accountId) {
    const list = groups[accountId].slice().sort(function (left, right) {
      if (left.country !== right.country) return left.country < right.country ? -1 : 1;
      return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
    });
    const key = keyOf(day, accountId);
    const twin = queuedRows.filter(function (row) {
      return row && row.idempotencyKey === key &&
        row.status !== "failed" && row.status !== "dead";
    })[0] || null;
    out.push({ key: key, day: day, accountId: accountId,
      count: list.length, markets: list,
      queued: Boolean(twin), outboxId: twin ? text(twin.id, 80) : "" });
  });
  const matched = account ? out.filter(function (one) {
    return one.accountId === account;
  }) : out;
  const kept = matched.slice(0, KEEP);
  let markets = 0;
  kept.forEach(function (one) { markets += one.count; });
  const already = kept.filter(function (one) { return one.queued; }).length;
  return { ok: true, engine: "internal-rules", channel: CHANNEL, day: day,
    account: account, from: from, to: to, accounts: kept.length,
    markets: markets, rows: kept,
    queuedDigests: queuedDigestsOf(queuedRows, account, from, to),
    counts: { accounts: kept.length, markets: markets, queued: already,
      fresh: kept.length - already }, note: NOTE };
}

/* A spreadsheet runs a cell that starts with =, +, - or @ as a formula, and a
   cell that starts with a tab or a carriage return can hide one. Such a value
   is prefixed with a quote, so the file stays a list of words. */
function defuse(value) {
  const out = String(value === null || value === undefined ? "" : value);
  if (/^[=+\-@\t\r]/.test(out)) return "'" + out;
  return out;
}

/* A cell that holds a comma or a quote is quoted, so a spreadsheet reads one
   value per column and not two. */
function cell(value) {
  const out = defuse(value);
  if (/[",\n]/.test(out)) return '"' + out.replace(/"/g, '""') + '"';
  return out;
}

/* The queued WATCHDAY rows as CSV rows: the header and one line for each
   market of each queued digest — the day, the account, the country, the trade
   path, the reasons joined by a semicolon and the time queued. A queued digest
   with no readable market keeps its day and account with empty market cells. */
function rows(report) {
  const out = [CSV_HEAD.slice()];
  const queued = report && Array.isArray(report.queuedDigests)
    ? report.queuedDigests : [];
  queued.forEach(function (one) {
    const day = text(one && one.day, 10);
    const account = text(one && (one.accountId || one.account), 80);
    const queuedAt = String(Number(one && one.queuedAt !== undefined
      ? one.queuedAt : one && one.at) || 0);
    const markets = Array.isArray(one && one.markets) ? one.markets : [];
    if (!markets.length) {
      out.push([day, account, "", "", "", queuedAt]);
      return;
    }
    markets.forEach(function (market) {
      const country = text(market && market.country, 60).toUpperCase();
      const path = text(market && market.path, 20).toLowerCase();
      const reasons = (Array.isArray(market && market.reasons)
        ? market.reasons : []).map(function (why) {
        return text(why, 300);
      }).filter(Boolean).join("; ");
      out.push([day, account, country, path, reasons, queuedAt]);
    });
  });
  return out;
}

/* The queued daily digests as a CSV file: a byte-order mark, the header and
   the rows, with cells defused and quoted. */
function csv(report) {
  return "\uFEFF" + rows(report).map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

module.exports = { CHANNEL: CHANNEL, KEY_PREFIX: KEY_PREFIX, KEEP: KEEP,
  CSV_HEAD: CSV_HEAD, PATH_FA: PATH_FA, NOTE: NOTE, dayOf: dayOf,
  today: today, keyOf: keyOf, reasonOf: reasonOf, wordsFor: wordsFor,
  outboxOf: outboxOf, dayOfKey: dayOfKey, marketsFromBody: marketsFromBody,
  queuedDigestOf: queuedDigestOf, queuedDigestsOf: queuedDigestsOf,
  rows: rows, csv: csv, read: read };
