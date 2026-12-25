/* IRX — the local market watch list: a country and a trade path the owner puts
   on the watch list, and, for each market on it, the reading of the internal
   discovery engine — the gap the engine finds there, and the demand that is new
   since the previous reading, with counts and written reasons and no identity.

   Where one lives: one JSON record per market under `irx:watch:<id>` in the
   `meta` table, written whole with its audit line in one transaction. A record
   is `{ id, country, path, by, created, updated, status, reading }`, where
   `reading` is the previous reading taken when the market was put on the list
   and replaced by `reading` (a new reading taken now).

   What is enforced here, not in a page:
   - a market is one country of two letters and one trade path of the four
     (`server/request.js`, PATHS); any other country or path is refused with
     400, never stored;
   - a market is on the list once: the same country and the same trade path
     put on twice is one row, and the second add is a 409 naming the row it
     already is;
   - only the owner puts a market on the list, takes one off or takes a new
     reading; any signed-in account reads the list, and no session reads
     nothing;
   - every row reads the discovery engine (`discovery.gapsOf`, in
     server/discovery.js) and the cases of the document — no gap is computed
     here, and the demand is the cases that ask in that country on that path;
   - what is new is counted against the previous reading and never below
     zero: new cases and new quantity since the previous reading, and a gap
     that is new or whose missing side changed — each with its written reason;
   - the answer carries no identity: no buyer, no company, no case id and no
     contact — only the country, the path, the counts and the reasons;
   - taking a market off needs its reason (two letters at least), and the
     reason is written in the audit line with the removal;
   - a new reading that finds new demand or a new gap in a watched market
     queues one internal alert and one outbox row on the allowed internal
     channel for the owner's account, once for each market on each day — the
     idempotency key is the day and the market — with no email, no phone and
     no link in the words, and nothing is sent: the row waits in the outbox
     for the relay;
   - every new reading is kept in the market's own history: the previous
     reading it replaces is put in `history` (newest first, at most ten with
     the day, the cases and the quantity of each, and no identity), so the
     list row beside its previous reading shows the demand trend; the history
     lives in the same record, so it is read back after a restart, and taking
     the market off takes its history with it;
   - the owner writes one short note on a watched market (at most three
     hundred characters, with no email and no case id in it) and the note is
     kept in the same record, so it is read back after a restart and comes
     beside the market in the list row and the CSV; no name, email or case
     id is added to the answer, and taking the market off takes its note with
     it;
   - the CSV of the list is the header `country,path,note` and one line for
     each market; an import reads one market a line, `country,path` or
     `country,path,note` (quoted where the note holds a comma, a quote or a
     newline), skips the header `country,path` or `country,path,note`, checks
     every line before writing anything, saves a new market with its note and
     its previous reading, leaves an existing market's note as it is and
     counts it in `existing`, and refuses a bad line or a note over three
     hundred characters or with an email (@) or a case id (REQ-…) in it with
     400 naming its line;
   - an account keeps at most fifty watched markets: adding one more is 409
     with a written error, an import that would go over the cap imports
     nothing, and taking a market off frees a place; the list answer gives
     each signed-in account its own cap — the limit, the count it holds and
     the places left (never below zero) — counted by the same rule as the 409;
   - when an add, an import or a replacement brings an account's watched
     markets to forty or more (eighty percent of the cap of fifty), one
     internal alert and one outbox row on the internal channel are queued for
     that account with the count used and the places left — once for each
     account on each day, with the key `WATCHCAP:<day>:<account>`, and a
     second change on the same day finds the key in the outbox and queues no
     new row; below forty nothing is queued, and nothing is sent: the row
     waits in the outbox for the relay;
   - the owner takes every market one account put on the list off at once
     (`clear` with the account id and a reason of two letters at least):
     only the markets whose `by` is that account are taken off, each with
     its own `watch.remove` audit line carrying the same reason, the places
     of its cap are freed, and an account with no market on the list is 404;
   - the owner replaces one market with a fresh one in a single action
     (`replace` with the market's id, the fresh country and path and the
     reason of the removal): the fresh market keeps every rule of the add
     first (two letters, one of the four paths, not on the list — 409 naming
     the row it is), and if a rule fails nothing changes; the current market
     is then taken off with its `watch.remove` audit and reason and the
     fresh one takes its place with its previous reading and a `watch.add`
     audit, in one chain: the place of the cap is freed by the removal, so
     at the cap the replacement fits, and both answer one ok;
   - every market taken off — by `remove`, `clear` or `replace` — is kept as
     a snapshot in the archive: its country, path, note, by, the time of the
     removal and the reason; the newest two hundred snapshots are kept under
     `irx:watcharchive` in the `meta` table and read back after a restart;
     only the owner reads the archive, with filters by account, country, trade
     path, text search and a range of days, as rows or as a CSV with the header
     `country,path,note,removedAt,reason,account`, an invalid range, country,
     path or search is 400, and a scoped account is 403;
   - the owner brings one archived market back with the `restore` action:
     the row is named by its removal time, country and path; a row that is
     not in the archive is 404, a market already on the list is 409 and an
     account whose list is full is 409 with its written message; the restored
     market keeps the note and the account of the archive row and takes a
     fresh previous reading now, and the restore is written as `watch.restore`
     in the audit; only the owner restores it;
   - the owner brings every archived market of one account back with the
     `restore-account` action: the rows of that account are taken newest
     first while the market is not on the list and the account has room under
     its cap of fifty; a market already on the list is skipped as `existing`
     and the rows after the cap is full as `cap`, and every restored market
     is saved like one `restore` with the note and account of its row, a
     fresh previous reading and its `watch.restore` audit;
   - the owner brings every archived market that matches the filters of the
     archive back with the `restore-filter` action: the matching rows —
     account, country of two letters, trade path and a range of real
     removal days (an invalid country, path or range is 400) — are taken
     newest first while the market is not on the list and the account of the
     row has room under its cap of fifty; a market already on the list is
     skipped as `existing` and the rows after the cap is full as `cap`, and
     every restored market is saved like one `restore` with the note and
     account of its row, a fresh previous reading and its `watch.restore`
     audit, while the archive snapshots stay;
   - the list takes its order from the server: `sort=country` (the default,
     the country and then the trade path), `sort=path` (the trade path and
     then the country), `sort=new` (newest first) or `sort=old` (oldest
     first); any other value is 400 naming the four, the order is applied
     after the gaps and country filters on the rows they return, and the
     answer still carries no identity;
   - the list takes a search from the server too: `q` is the trimmed text of
     at most sixty characters (a longer one is 400) matched without case in
     the note of a market and in its country and trade path; it works with
     the gaps, country and sort parameters and the CSV of the view is built
     from the same filtered rows, with no identity in the answer;
   - the list takes an account filter too: `account` is the account id
     trimmed to at most eighty characters and keeps only the markets whose
     `by` is that account (the same rule as the cap); it works with the gaps,
     country, search and sort parameters, an account with no market is an
     empty list and never 400, and the CSV of the view is built from the same
     filtered rows;
   - the list takes a trade path filter too: `path` is one of the four paths
     (domestic, export, import, service), any other value is 400 naming the
     four, it keeps only the markets of that path and works with the gaps,
     country, search, account and sort parameters and the CSV of the view;
   - nothing here calls a model, a network or a paid service, and nothing is
     sent. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const taxonomy = require("./taxonomy.js");
const requestRules = require("./request.js");
const discovery = require("./discovery.js");
const outbox = require("./outbox.js");

const PREFIX = "irx:watch:";
const PATHS = requestRules.PATHS;
const COUNTRIES = /^[A-Z]{2}$/;
const SORTS = ["country", "path", "new", "old"];
const KEEP = 200;
const ACCOUNT_CAP = 50;
const CAP_NEAR = 40;
const CAP_KEY_PREFIX = "WATCHCAP:";
const ARCHIVE_KEY = "irx:watcharchive";
const ARCHIVE_KEEP = 200;
const ARCHIVE_CSV_HEAD = ["country", "path", "note", "removedAt", "reason", "account"];
const ARCHIVE_NOTE = "the archive of removed watched markets: each market taken off " +
  "the watch list — by remove, clear or replace — is kept as a snapshot with its " +
  "country, path, note, account, the time of the removal and the reason; the " +
  "newest two hundred snapshots are kept and read back from meta after a restart, " +
  "and only the owner reads the archive";
const REASON_MIN = 2;
const HISTORY = 10;
const NOTE_MAX = 300;
const CHANNEL = "internal";
const LEVEL = "info";
const KEY_PREFIX = "WATCH:";
const PATH_FA = { domestic: "داخلی", export: "صادرات", import: "واردات", service: "خدمات" };
const NOTE = "the local market watch list: a country and a trade path on the " +
  "watch list, and, for each market, the discovery engine's gap and the demand " +
  "that is new since the previous reading — with counts and written reasons and " +
  "no buyer, no company and no case id in the answer; each market is on the " +
  "list once, and taking one off records its reason";

let pool = null;
const watches = new Map();
const claims = new Set();
let archiveCache = [];

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function upper(value, max) {
  return text(value, max || 60).toUpperCase();
}

function lower(value, max) {
  return text(value, max || 80).toLowerCase();
}

function idOf(prefix) {
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

/* The number a quantity begins with: "20 tons" is 20, "to be confirmed" is
   null — the one reading of server/discovery.js. */
function quantity(value) {
  if (typeof value === "number" && isFinite(value)) return value;
  const found = String(value === null || value === undefined ? "" : value)
    .replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!found) return null;
  const n = Number(found[0]);
  return isFinite(n) ? n : null;
}

async function attach(connection) {
  pool = connection || null;
  watches.clear();
  claims.clear();
  archiveCache = [];
}

/* With a database every read and every write goes to `meta`, not to the one
   copy kept in this process: a market put on the list by another instance, or
   before a restart, is read back the same way. */
async function every() {
  if (!pool) return Array.from(watches.values());
  try {
    const rows = await db.readMeta(pool, PREFIX);
    const out = [];
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) { watches.set(record.id, record); out.push(record); }
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    return out;
  } catch (err) {
    console.error("[irx] the market watch list could not be read:", err.message);
    return Array.from(watches.values());
  }
}

async function load(id) {
  const key = text(id, 120);
  if (!key) return null;
  if (!pool) return watches.has(key) ? (watches.get(key) || null) : null;
  try {
    const rows = await db.readMeta(pool, PREFIX + key);
    const found = rows.filter(function (row) { return row.key === PREFIX + key; })[0];
    if (!found) return null;
    const record = JSON.parse(found.value);
    if (record && record.id) watches.set(key, record);
    return record;
  } catch (err) {
    console.error("[irx] the watched market could not be read:", err.message);
    return null;
  }
}

async function persist(record, audit) {
  watches.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, actor, extra) {
  return Object.assign({ action: action, recordTable: "watches",
    recordId: record.id, source: "watchlist", actor: text(actor && actor.id, 80) || "owner",
    role: text(actor && actor.role, 40) || "owner" }, extra || {});
}

/* The demand of one market: the cases that ask in that country on that trade
   path, the number of them and the quantity they ask for. */
function demandOf(requests, country, path) {
  const rows = Array.isArray(requests) ? requests : [];
  const cases = rows.filter(function (one) {
    if (!one) return false;
    if (lower(one.path, 20) !== path) return false;
    return taxonomy.of(one).country === country;
  });
  let qty = 0;
  cases.forEach(function (one) {
    const n = quantity(one.qty);
    if (n !== null) qty += n;
  });
  return { cases: cases.length, qty: qty };
}

/* The gap the discovery engine reads in one market, and nothing else: the
   engine's own gap row for that country and that trade path (its side, what it
   finds missing, its score and its reasons), or null. */
function gapAt(sources, country, path) {
  const rows = sources && typeof sources === "object" ? sources : {};
  const gaps = discovery.gapsOf({
    requests: Array.isArray(rows.requests) ? rows.requests : [],
    markets: Array.isArray(rows.markets) ? rows.markets : [],
    parties: Array.isArray(rows.parties) ? rows.parties : [],
    listings: Array.isArray(rows.listings) ? rows.listings : []
  }, { country: country, path: path });
  const found = gaps.filter(function (one) {
    return one && upper(one.country, 60) === country && lower(one.path, 20) === path;
  })[0] || null;
  if (!found) return null;
  return { side: text(found.side, 20),
    missing: (Array.isArray(found.missing) ? found.missing : []).map(function (one) {
      return text(one, 40);
    }).filter(Boolean),
    score: Number(found.score) || 0,
    reasons: (Array.isArray(found.reasons) ? found.reasons : []).map(function (one) {
      return text(one, 200);
    }).filter(Boolean),
    known: found.known === true, open: true };
}

/* The reading of one market now: the demand of the cases of the document and
   the engine's gap, with the time it was taken. No identity is written. */
function baseline(sources, country, path, at) {
  const rows = sources && typeof sources === "object" ? sources : {};
  const demand = demandOf(rows.requests, country, path);
  const gap = gapAt(rows, country, path);
  return { at: Number(at) || nowMs(), cases: demand.cases, qty: demand.qty,
    gap: gap ? { side: gap.side, missing: gap.missing } : null };
}

/* The market as the answer reads it when it is put on the list: the country,
   the path, the person who put it on, and the reading taken as its previous
   reading (the baseline the next reading is counted against). */
function view(record) {
  if (!record) return null;
  const reading = record.reading || {};
  return { id: record.id, country: record.country, path: record.path,
    note: text(record.note, NOTE_MAX),
    by: record.by || "", created: record.created || 0, updated: record.updated || 0,
    previous: { at: reading.at || 0, cases: reading.cases || 0, qty: reading.qty || 0,
      gap: reading.gap ? { side: reading.gap.side || "",
        missing: (reading.gap.missing || []).slice() } : null } };
}

/* The gap of a reading as it is kept in the history: a side and its missing
   sides, or null. A history row written before this rule has no gap property,
   so it is read as unknown rather than as "no gap". */
function historyGap(value) {
  if (!value || typeof value !== "object" || !text(value.side, 20)) return null;
  return { side: text(value.side, 20),
    missing: (Array.isArray(value.missing) ? value.missing : []).map(function (one) {
      return text(one, 40);
    }).filter(Boolean) };
}

/* The history of one market: the previous readings that a newer reading
   replaced, newest first and at most ten — the day, the cases, the quantity and
   the gap of each, and no identity of any buyer or company. A legacy row
   without a gap keeps no gap property, which callers read as unknown. */
function historyOf(record) {
  const rows = record && Array.isArray(record.history) ? record.history : [];
  return rows.filter(function (one) {
    return one && typeof one === "object";
  }).map(function (one) {
    const at = Number(one.at) || 0;
    const kept = { at: at, day: at ? dayOf(at) : text(one.day, 10),
      cases: Number(one.cases) || 0, qty: Number(one.qty) || 0 };
    if (Object.prototype.hasOwnProperty.call(one, "gap")) {
      kept.gap = historyGap(one.gap);
    }
    return kept;
  }).slice(0, HISTORY);
}

/* A new reading replaces the previous one: the previous reading is put in
   front of the history (at most ten are kept), and the newest reading takes
   its place as the previous reading. The gap of the previous reading travels
   with it, so a later report can compare two ranges instead of copying today's
   gap onto both. */
function pushHistory(record, reading) {
  const at = Number(reading && reading.at) || 0;
  const list = historyOf(record);
  if (!at) return list;
  list.unshift({ at: at, day: dayOf(at), cases: Number(reading.cases) || 0,
    qty: Number(reading.qty) || 0, gap: historyGap(reading && reading.gap) });
  return list.slice(0, HISTORY);
}

/* One row of the list: the demand of the market now, what is new since the
   previous reading, the engine's gap now and whether it is new, the written
   reasons and, beside the previous reading, its history — and no identity
   of any buyer, company or case. */
function rowOf(record, sources) {
  const prev = record.reading || { at: 0, cases: 0, qty: 0, gap: null };
  const now = demandOf(sources && sources.requests, record.country, record.path);
  const gapNow = gapAt(sources, record.country, record.path);
  const wasCases = Number(prev.cases) || 0;
  const wasQty = Number(prev.qty) || 0;
  const newCases = Math.max(0, now.cases - wasCases);
  const newQty = Math.max(0, now.qty - wasQty);
  const wasGap = Boolean(prev.gap && prev.gap.side);
  const beforeMissing = wasGap && Array.isArray(prev.gap.missing)
    ? prev.gap.missing.join(",") : "";
  const afterMissing = gapNow ? gapNow.missing.join(",") : "";
  const gapNew = Boolean(gapNow) && (!wasGap || afterMissing !== beforeMissing);
  const reasons = [];
  if (newCases > 0) {
    reasons.push(newCases + " new case" + (newCases === 1 ? "" : "s") +
      " ask" + (newCases === 1 ? "s" : "") +
      " in this market since the previous reading");
  }
  if (newQty > 0) {
    reasons.push(newQty + " more quantity is asked in this market since the previous reading");
  }
  if (gapNew) {
    reasons.push(wasGap
      ? "the missing side of the gap changed since the previous reading (" +
        afterMissing.split(",").join(", ") + ")"
      : "a gap is open in this market and none was open at the previous reading");
  }
  if (gapNow) {
    gapNow.reasons.forEach(function (one) { reasons.push(one); });
  }
  if (!reasons.length) {
    reasons.push("no new case and no gap change since the previous reading");
  }
  return { id: record.id, country: record.country, path: record.path,
    note: text(record.note, NOTE_MAX),
    by: record.by || "", created: record.created || 0, updated: record.updated || 0,
    at: prev.at || 0,
    demand: { cases: now.cases, qty: now.qty },
    new: { cases: newCases, qty: newQty },
    gap: gapNow,
    gapNew: gapNew,
    reasons: reasons,
    previous: { at: prev.at || 0, cases: wasCases, qty: wasQty,
      gap: prev.gap ? { side: prev.gap.side || "",
        missing: (prev.gap.missing || []).slice() } : null },
    history: historyOf(record) };
}

/* The day of a reading on the UTC clock, written YYYY-MM-DD. */
function dayOf(at) {
  return new Date(Number(at) || nowMs()).toISOString().slice(0, 10);
}

/* One event, one key: the day and the market. A second reading of the same
   market on the same day finds the same key, and the next day or another
   market is another. */
function keyOf(day, country, path) {
  return (KEY_PREFIX + text(day, 10) + ":" + text(country, 60).toUpperCase() + ":" +
    text(path, 20).toLowerCase()).slice(0, 64);
}

function refOf(row) {
  return "watch:" + text(row && row.country, 60).toUpperCase() + ":" +
    text(row && row.path, 20).toLowerCase() + ":" + text(row && row.day, 10);
}

/* The words of the alert: the country and the trade path of the market, and
   nothing that reaches a person — no email, no phone, no link and no handle. */
function wordsFor(row) {
  const country = text(row && row.country, 60).toUpperCase() || "—";
  const path = text(row && row.path, 20).toLowerCase();
  const faPath = PATH_FA[path] || path;
  const en = "A market on your watch list has something new: " + country + " / " + path +
    ". New demand or a new gap was read there since the previous reading. " +
    "The watch list is read on the command page.";
  const fa = "بازاری در فهرست دیده‌بان شما تازه‌ای دارد: " + country + " / " + faPath +
    ". تقاضای تازه یا شکاف تازه‌ای از زمان خوانش پیشین در آن خوانده شد. " +
    "فهرست دیده‌بان در صفحهٔ فرمان خوانده می‌شود.";
  return { fa: fa, en: en };
}

/* The notification of one market for the owner's account: internal, on the
   account itself (`ownerId`), tied to its market and its day, and never a
   contact in its words. */
function alertOf(row) {
  const words = wordsFor(row);
  return { level: LEVEL, fa: words.fa, en: words.en, ref: refOf(row),
    channel: CHANNEL, age: 0, done: false, ownerId: text(row && row.accountId, 80) };
}

/* The outbox row of one market: on the internal channel, to the owner's
   account id — never an address — with the day's key and the alert's own words. */
function outboxOf(row, at) {
  const words = wordsFor(row);
  return { channel: CHANNEL, to: text(row && row.accountId, 80), body: words.en,
    key: text(row && row.key, 64), at: Number(at) || nowMs() };
}

/* One account, one day: the key of the near-cap alert. The outbox keeps a key
   of at most sixty-four characters, so the key is cut to that. */
function capKeyOf(day, accountId) {
  return (CAP_KEY_PREFIX + text(day, 10) + ":" +
    (text(accountId, 80) || "owner")).slice(0, 64);
}

function capRefOf(row) {
  return ("watchcap:" + text(row && row.day, 10) + ":" +
    (text(row && row.accountId, 80) || "owner")).slice(0, 80);
}

/* The words of the near-cap alert: the count of markets used and the places
   left, and nothing that reaches a person — no email, no phone, no link, no
   handle and no case id. */
function capWordsFor(row) {
  const used = Number(row && row.used) || 0;
  const left = Number(row && row.left) || 0;
  const en = "The watch list of this account is near its cap: " + used +
    " of " + ACCOUNT_CAP + " markets are used and " + left +
    " places are left. The watch list is read on the command page.";
  const fa = "فهرست دیده‌بان این حساب به سقف نزدیک است: " + used +
    " بازار از " + ACCOUNT_CAP + " بازار استفاده شده و " + left +
    " جای خالی مانده است. فهرست دیده‌بان در صفحهٔ فرمان خوانده می‌شود.";
  return { fa: fa.slice(0, 200), en: en.slice(0, 200) };
}

/* The notification of the near-cap mark for the account: internal, on the
   account itself (`ownerId`), tied to the day and the account, and never a
   contact in its words. */
function capAlertOf(row) {
  const words = capWordsFor(row);
  return { level: LEVEL, fa: words.fa, en: words.en, ref: capRefOf(row),
    channel: CHANNEL, age: 0, done: false,
    ownerId: text(row && row.accountId, 80) || "owner" };
}

/* The outbox row of the near-cap mark: on the internal channel, to the
   account id — never an address — with the day's key and the alert's words. */
function capOutboxOf(row, at) {
  const words = capWordsFor(row);
  return { channel: CHANNEL, to: text(row && row.accountId, 80) || "owner",
    body: words.en, key: text(row && row.key, 64), at: Number(at) || nowMs() };
}

/* The near-cap plan of one account after a change: when the account holds
   forty watched markets or more (eighty percent of the cap of fifty) and the
   day's key is not already queued in the outbox, one alert and one outbox row
   are planned; below forty, or when the day's key is already queued (a row
   that failed or died does not hold it), there is no plan. */
function capPlanFor(all, accountId, at, queuedRows) {
  const who = text(accountId, 80) || "owner";
  const cap = capOf(all, who);
  if (cap.used < CAP_NEAR) return null;
  const stamp = Number(at) || nowMs();
  const day = dayOf(stamp);
  const key = capKeyOf(day, who);
  const rows = Array.isArray(queuedRows) ? queuedRows : [];
  const twin = rows.filter(function (one) {
    return one && one.idempotencyKey === key &&
      one.status !== "failed" && one.status !== "dead";
  })[0] || null;
  if (twin) return null;
  const piece = { key: key, day: day, accountId: who,
    used: cap.used, left: cap.left };
  return { key: key, day: day, accountId: who, used: cap.used, left: cap.left,
    alert: capAlertOf(piece), outbox: capOutboxOf(piece, stamp) };
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock
   in every mode. */
function realDay(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

/* One snapshot of a removed market: its country, path, note, the account that
   put it on the list (by), the time of the removal and its reason. */
function archiveSnap(record, reason, at) {
  return { country: upper(record && record.country, 60),
    path: lower(record && record.path, 20),
    note: text(record && record.note, NOTE_MAX),
    by: text(record && record.by, 80) || "owner",
    removedAt: Number(at) || nowMs(), reason: text(reason, 300) };
}

/* One row of the archive as it is kept in meta, read back after a restart:
   a value this file did not write, or one with no market or time, is left
   alone. */
function archiveRowOf(one) {
  if (!one || typeof one !== "object") return null;
  const country = upper(one.country, 60);
  const path = lower(one.path, 20);
  const removedAt = Number(one.removedAt) || 0;
  if (!country || !path || !removedAt) return null;
  return { country: country, path: path, note: text(one.note, NOTE_MAX),
    by: text(one.by !== undefined ? one.by : one.account, 80) || "owner",
    removedAt: removedAt, reason: text(one.reason, 300) };
}

/* One row of the archive as the owner reads it: the country, the path, the
   note, the time of the removal, the reason and the account. */
function archiveView(one) {
  return { country: one.country, path: one.path, note: one.note,
    removedAt: one.removedAt, reason: one.reason, account: one.by || "owner" };
}

/* The archive is one JSON list under `irx:watcharchive` in the meta table, so
   it is read back from the same place after a restart. In memory mode the
   list is kept in this process, and forget() clears it. */
async function archiveLoad() {
  if (!pool) return archiveCache.slice();
  try {
    const rows = await db.readMeta(pool, ARCHIVE_KEY);
    const found = rows.filter(function (row) { return row.key === ARCHIVE_KEY; })[0];
    if (!found) { archiveCache = []; return []; }
    let parsed = null;
    try { parsed = JSON.parse(String(found.value || "")); } catch (err) { parsed = null; }
    const list = (Array.isArray(parsed) ? parsed : []).map(archiveRowOf)
      .filter(Boolean).slice(0, ARCHIVE_KEEP);
    archiveCache = list;
    return list.slice();
  } catch (err) {
    console.error("[irx] the watch archive could not be read:", err.message);
    return archiveCache.slice();
  }
}

/* Adds snapshots in front of the archive (newest first) and keeps the newest
   two hundred; on PostgreSQL the whole list is written to meta. */
async function archivePush(snapshots) {
  const fresh = (Array.isArray(snapshots) ? snapshots : []).map(archiveRowOf)
    .filter(Boolean);
  if (!fresh.length) return [];
  const current = await archiveLoad();
  const next = fresh.concat(current).slice(0, ARCHIVE_KEEP);
  if (pool) await db.writeMeta(pool, ARCHIVE_KEY, JSON.stringify(next));
  archiveCache = next.slice();
  return next;
}

/* The archive as the owner reads it: only the owner, optionally narrowed to
   one account, one country of two letters, one trade path, a search text of
   at most sixty characters matched without case in the note, country and path,
   and a span of removal days (each a real day, YYYY-MM-DD, and the end not
   before the start; any invalid value is 400), newest first and with no
   contact in the rows. */
async function archiveRead(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the watch archive" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner reads the watch archive" };
  }
  const account = text(body.account, 80);
  const country = upper(body.country, 60);
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400,
      error: "the country filter is two letters: IR, DE…" };
  }
  const path = lower(body.path, 20);
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the path filter is one of: " + PATHS.join(", ") };
  }
  const q = lower(body.q, 61);
  if (q.length > 60) {
    return { ok: false, status: 400,
      error: "the search of the watch archive is at most 60 characters" };
  }
  const fromRaw = text(body.from, 10);
  const from = fromRaw ? realDay(fromRaw) : "";
  if (fromRaw && !from) {
    return { ok: false, status: 400, error: "from is a real day, YYYY-MM-DD" };
  }
  const toRaw = text(body.to, 10);
  const to = toRaw ? realDay(toRaw) : "";
  if (toRaw && !to) {
    return { ok: false, status: 400, error: "to is a real day, YYYY-MM-DD" };
  }
  if (from && to && from > to) {
    return { ok: false, status: 400,
      error: "the period starts before it ends: from is after to" };
  }
  const all = await archiveLoad();
  const kept = [];
  all.forEach(function (one) {
    if (account && one.by !== account) return;
    if (country && one.country !== country) return;
    if (path && one.path !== path) return;
    const day = dayOf(one.removedAt);
    if (from && day < from) return;
    if (to && day > to) return;
    if (q && (text(one.note, NOTE_MAX) + " " + one.country + " " + one.path)
      .toLowerCase().indexOf(q) === -1) return;
    kept.push(archiveView(one));
  });
  return { ok: true, storage: mode(), account: account, country: country,
    path: path, q: q, from: from, to: to, count: kept.length, rows: kept,
    note: ARCHIVE_NOTE };
}

/* The archive as a CSV: the header `country,path,note,removedAt,reason,account`
   and one line per snapshot, defused so a spreadsheet reads it as words and
   numbers and never as a program. */
function archiveCsv(report) {
  const out = [ARCHIVE_CSV_HEAD.slice()];
  (report && Array.isArray(report.rows) ? report.rows : []).forEach(function (one) {
    out.push([one.country || "", one.path || "", one.note || "",
      String(Number(one.removedAt) || 0), one.reason || "", one.account || ""]);
  });
  return "\uFEFF" + out.map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

/* One archived market brought back as a fresh watched market: a new id,
   the note and account of the archive row, a fresh previous reading now and
   its `watch.restore` audit line. Both the single restore and the restore of
   one account write it the same way. */
function restoredOf(row, account, sources, actor) {
  const at = nowMs();
  const reading = baseline(sources, row.country, row.path, at);
  const note = text(row.note, NOTE_MAX);
  const record = { id: idOf("WCH"), country: row.country, path: row.path,
    note: note, by: account, created: at, updated: at,
    status: "watching", reading: reading };
  const audit = entry("watch.restore", record, actor, {
    after: { country: row.country, path: row.path, at: reading.at,
      cases: reading.cases, qty: reading.qty,
      gap: reading.gap ? reading.gap.side : "",
      fromRemovedAt: row.removedAt, account: account },
    note: "watch " + record.id + " restored: " + row.country + "/" +
      row.path + " from archive " + row.removedAt });
  return { record: record, audit: audit };
}

/* The owner brings one archived market back to the watch list: the row is
   named by the time it was removed, its country and its path; a row that is
   not in the archive is 404, a market already on the list is 409, and an
   account whose list is full is 409 with its written error. The returned
   market keeps the note and the account of that archive row and takes a
   fresh previous reading now; the archive snapshot stays as the history of
   the removal and the restore is written as `watch.restore` in the audit. */
async function restore(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner restores a market from the watch archive" };
  }
  const removedAt = Number(body.removedAt) || 0;
  const country = upper(body.country, 60);
  const path = lower(body.path, 20);
  if (!removedAt || !COUNTRIES.test(country) || PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "a restore names the archived row by removedAt, country and path" };
  }
  const archive = await archiveLoad();
  const row = archive.filter(function (one) {
    return one && one.removedAt === removedAt && one.country === country &&
      one.path === path;
  })[0] || null;
  if (!row) {
    return { ok: false, status: 404,
      error: "no archived market with that removal time, country and path" };
  }
  const all = await every();
  const twin = all.filter(function (one) {
    return one && one.country === country && one.path === path;
  })[0] || null;
  if (twin) {
    return { ok: false, duplicate: true, status: 409,
      error: "this market is already on the watch list (" + twin.id + ")",
      watch: view(twin) };
  }
  const account = text(row.by, 80) || "owner";
  if (countOf(all, account) >= ACCOUNT_CAP) return capError("restore");
  const made = restoredOf(row, account, sources, actor);
  await persist(made.record, [made.audit]);
  return { ok: true, watch: view(made.record), restored: {
    country: row.country, path: row.path, removedAt: row.removedAt,
    reason: row.reason, account: account, note: text(row.note, NOTE_MAX) },
    storage: mode(), audit: [made.audit] };
}

/* The owner brings every archived market of one account back, newest first:
   a market already on the list is skipped with the reason `existing` and the
   rows left after the account's cap of fifty is full are skipped with `cap`;
   every restored market is saved like one restore with the note and account
   of its row, a fresh previous reading and its `watch.restore` audit, and
   the archive snapshots stay. Only the owner restores them. */
async function restoreAccount(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner restores a market from the watch archive" };
  }
  const account = text(body.account, 80);
  if (!account) {
    return { ok: false, status: 400,
      error: "a restore-account names the account to restore" };
  }
  const archive = await archiveLoad();
  const rows = archive.filter(function (one) {
    return one && (text(one.by, 80) || "owner") === account;
  }).sort(function (left, right) {
    return right.removedAt - left.removedAt;
  });
  const all = await every();
  const list = all.slice();
  const ids = [];
  const skipped = [];
  const audit = [];
  for (const row of rows) {
    const twin = list.filter(function (one) {
      return one && one.country === row.country && one.path === row.path;
    })[0] || null;
    if (twin) {
      skipped.push({ country: row.country, path: row.path,
        removedAt: row.removedAt, reason: "existing" });
      continue;
    }
    if (countOf(list, account) >= ACCOUNT_CAP) {
      skipped.push({ country: row.country, path: row.path,
        removedAt: row.removedAt, reason: "cap" });
      continue;
    }
    const made = restoredOf(row, account, sources, actor);
    await persist(made.record, [made.audit]);
    list.push(made.record);
    ids.push(made.record.id);
    audit.push(made.audit);
  }
  return { ok: true, account: account, restored: ids.length, skipped: skipped,
    ids: ids, storage: mode(), audit: audit };
}

/* The owner brings every archived market that matches the archive filters
   back, newest first: only the rows of the named account (when one is named),
   the country of two letters, the trade path and the range of real removal
   days match, and an invalid country, path or range is 400. A market already
   on the list is skipped with the reason `existing` and the rows left after
   the account of the row has filled its cap of fifty are skipped with `cap`;
   every restored market is saved like one restore with the note and account
   of its row, a fresh previous reading and its `watch.restore` audit, and the
   archive snapshots stay. Only the owner restores them. */
async function restoreFilter(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner restores a market from the watch archive" };
  }
  const account = text(body.account, 80);
  const country = upper(body.country, 60);
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400,
      error: "the country filter is two letters: IR, DE…" };
  }
  const path = lower(body.path, 20);
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the path filter is one of: " + PATHS.join(", ") };
  }
  const fromRaw = text(body.from, 10);
  const from = fromRaw ? realDay(fromRaw) : "";
  if (fromRaw && !from) {
    return { ok: false, status: 400, error: "from is a real day, YYYY-MM-DD" };
  }
  const toRaw = text(body.to, 10);
  const to = toRaw ? realDay(toRaw) : "";
  if (toRaw && !to) {
    return { ok: false, status: 400, error: "to is a real day, YYYY-MM-DD" };
  }
  if (from && to && from > to) {
    return { ok: false, status: 400,
      error: "the period starts before it ends: from is after to" };
  }
  const archive = await archiveLoad();
  const rows = archive.filter(function (one) {
    if (!one) return false;
    if (account && (text(one.by, 80) || "owner") !== account) return false;
    if (country && one.country !== country) return false;
    if (path && one.path !== path) return false;
    const day = dayOf(one.removedAt);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  }).sort(function (left, right) {
    return right.removedAt - left.removedAt;
  });
  const all = await every();
  const list = all.slice();
  const ids = [];
  const skipped = [];
  const audit = [];
  for (const row of rows) {
    const rowAccount = text(row.by, 80) || "owner";
    const twin = list.filter(function (one) {
      return one && one.country === row.country && one.path === row.path;
    })[0] || null;
    if (twin) {
      skipped.push({ country: row.country, path: row.path,
        removedAt: row.removedAt, reason: "existing" });
      continue;
    }
    if (countOf(list, rowAccount) >= ACCOUNT_CAP) {
      skipped.push({ country: row.country, path: row.path,
        removedAt: row.removedAt, reason: "cap" });
      continue;
    }
    const made = restoredOf(row, rowAccount, sources, actor);
    await persist(made.record, [made.audit]);
    list.push(made.record);
    ids.push(made.record.id);
    audit.push(made.audit);
  }
  return { ok: true, account: account, country: country, path: path,
    from: from, to: to, restored: ids.length, skipped: skipped, ids: ids,
    storage: mode(), audit: audit };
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

/* The CSV of the watch list: the header `country,path,note` and one line for
   each market on the list, sorted by the country and the trade path — the
   owner's note beside its market, and the same markets the import reads back
   as `country,path` or `country,path,note`. */
function csv(watches) {
  const rows = (Array.isArray(watches) ? watches : []).filter(function (one) {
    return one && one.country && one.path;
  }).map(function (one) {
    return { country: upper(one.country, 60), path: lower(one.path, 20),
      note: text(one.note, NOTE_MAX), id: text(one.id, 120) };
  }).sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.path !== right.path) return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
    return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
  });
  const out = [["country", "path", "note"]];
  rows.forEach(function (one) { out.push([one.country, one.path, one.note]); });
  return "\uFEFF" + out.map(function (row) {
    return row.map(cell).join(",");
  }).join("\n") + "\n";
}

/* The note of a market follows one rule, both when the owner writes it and
   when an import brings it: trimmed, at most three hundred characters, no
   email address (no @) and no case id (no REQ-…). The answer is the written
   error, or empty when the note is allowed. */
function noteProblem(value) {
  const raw = String(value === null || value === undefined ? "" : value).trim();
  if (raw.length > NOTE_MAX) {
    return "a note is at most " + NOTE_MAX + " characters";
  }
  if (raw.indexOf("@") !== -1) {
    return "a note carries no email address: no @";
  }
  if (/(^|[^A-Za-z0-9])REQ-[A-Za-z0-9]/i.test(raw)) {
    return "a note carries no case id: no REQ-…";
  }
  return "";
}

/* The records of a CSV-like text: fields are separated by commas, a quoted
   field holds a comma, a doubled quote ("" -> ") and a newline, and every
   record remembers the physical line it begins on. */
function recordsOf(raw) {
  const out = [];
  let fields = [];
  let field = "";
  let quoted = false;
  let fieldQuoted = false;
  let started = false;
  let line = 1;
  let recordLine = 1;
  let at = 0;
  while (at < raw.length) {
    const ch = raw[at];
    if (quoted) {
      if (ch === '"') {
        if (raw[at + 1] === '"') { field += '"'; at += 2; continue; }
        quoted = false;
        at += 1;
        continue;
      }
      if (ch === "\n") line += 1;
      field += ch;
      at += 1;
      continue;
    }
    if (ch === '"' && field === "" && !fieldQuoted) {
      quoted = true;
      fieldQuoted = true;
      started = true;
      at += 1;
      continue;
    }
    if (ch === ",") {
      fields.push(field);
      field = "";
      fieldQuoted = false;
      started = true;
      at += 1;
      continue;
    }
    if (ch === "\n") {
      if (started || fields.length || field.length) {
        fields.push(field);
        out.push({ fields: fields, line: recordLine });
      }
      fields = [];
      field = "";
      fieldQuoted = false;
      started = false;
      line += 1;
      recordLine = line;
      at += 1;
      continue;
    }
    field += ch;
    started = true;
    at += 1;
  }
  if (quoted) {
    return { ok: false, status: 400, line: recordLine,
      error: "line " + recordLine + " has an unclosed quote" };
  }
  if (started || fields.length || field.length) {
    fields.push(field);
    out.push({ fields: fields, line: recordLine });
  }
  return { ok: true, records: out };
}

/* The lines of an import text: one market a line, `country,path` or
   `country,path,note`, with the header `country,path` or `country,path,note`
   skipped when it opens the file; a blank line is skipped. A quoted field
   holds a comma, a doubled quote or a newline, so the CSV of the list reads
   back the same way. A line that is not a two-letter country and one of the
   four trade paths, or a note outside the owner's note rule, is a 400 that
   names the line it is on. Every line is checked before anything is written,
   so a bad line imports nothing. */
function linesOf(value) {
  const raw = String(value === null || value === undefined ? "" : value)
    .replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const parsed = recordsOf(raw);
  if (!parsed.ok) return parsed;
  const out = [];
  for (const record of parsed.records) {
    const fields = record.fields;
    const number = record.line;
    if (fields.length === 1 && fields[0].trim() === "") continue;
    const headKey = fields.map(function (one) {
      return one.replace(/\s+/g, "").toLowerCase();
    }).join(",");
    if (!out.length && (headKey === "country,path" || headKey === "country,path,note")) {
      continue;
    }
    if (fields.length < 2 || fields.length > 3) {
      return { ok: false, status: 400, line: number,
        error: "line " + number + " is not a market: a line is country,path or country,path,note" };
    }
    const country = upper(fields[0], 60);
    const path = lower(fields[1], 20);
    if (!COUNTRIES.test(country)) {
      return { ok: false, status: 400, line: number,
        error: "line " + number + " is not a market: the country is two letters: IR, DE…" };
    }
    if (PATHS.indexOf(path) === -1) {
      return { ok: false, status: 400, line: number,
        error: "line " + number + " is not a market: the trade path is one of: " +
          PATHS.join(", ") };
    }
    const note = String(fields.length === 3 ? fields[2] : "").trim();
    const problem = noteProblem(note);
    if (problem) {
      return { ok: false, status: 400, line: number,
        error: "line " + number + ": " + problem };
    }
    out.push({ country: country, path: path, note: note, line: number });
  }
  return { ok: true, lines: out };
}

/* The owner imports a text of markets, one a line: every line follows the
   rules of a market — two letters and one of the four trade paths — a bad
   line is 400 naming its line and imports nothing, a market already on the
   list is not put on again and is counted in `existing` (its note is left as
   it is), and a new market is saved with its optional note and its previous
   reading like any other add. */
async function importText(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner imports the watch list" };
  }
  const raw = String(body.text === null || body.text === undefined ? "" : body.text).trim();
  if (!raw) {
    return { ok: false, status: 400,
      error: "an import carries its lines of markets: text" };
  }
  const parsed = linesOf(raw);
  if (!parsed.ok) return parsed;
  if (!parsed.lines.length) {
    return { ok: false, status: 400, error: "the import carries no market" };
  }
  const all = await every();
  const known = {};
  all.forEach(function (one) {
    if (one && one.country && one.path) known[one.country + "\u0001" + one.path] = one;
  });
  const pending = {};
  parsed.lines.forEach(function (line) {
    const key = line.country + "\u0001" + line.path;
    if (!known[key]) pending[key] = true;
  });
  if (countOf(all, actor.id) + Object.keys(pending).length > ACCOUNT_CAP) {
    return capError("import");
  }
  let added = 0;
  let existing = 0;
  const ids = [];
  const markets = [];
  const audit = [];
  const fresh = [];
  for (const line of parsed.lines) {
    const key = line.country + "\u0001" + line.path;
    if (known[key]) {
      existing += 1;
      markets.push({ country: line.country, path: line.path, status: "existing" });
      continue;
    }
    const at = nowMs();
    const reading = baseline(sources, line.country, line.path, at);
    const record = { id: idOf("WCH"), country: line.country, path: line.path,
      by: text(actor.id, 80) || "owner", created: at, updated: at,
      status: "watching", reading: reading };
    if (line.note) record.note = line.note;
    const lineAudit = entry("watch.import", record, actor, {
      after: { country: record.country, path: record.path, at: reading.at,
        cases: reading.cases, qty: reading.qty,
        gap: reading.gap ? reading.gap.side : "" },
      note: "watch " + record.id + " imported: " + record.country + "/" +
        record.path + " (line " + line.line + ")" });
    await persist(record, [lineAudit]);
    known[key] = record;
    fresh.push(record);
    added += 1;
    ids.push(record.id);
    markets.push({ country: line.country, path: line.path, status: "added",
      id: record.id });
    audit.push(lineAudit);
  }
  const out = { ok: true, added: added, existing: existing, ids: ids,
    markets: markets, storage: mode(), audit: audit };
  if (added > 0) {
    const capPlan = capPlanFor(all.concat(fresh), actor.id, nowMs(),
      sources && sources.outbox);
    if (capPlan) out.capPlan = capPlan;
  }
  return out;
}

/* The list every signed-in account reads: each market on the watch list with
   the engine's gap now, the demand that is new since the previous reading,
   the written reasons and the previous reading — by the country and the
   trade path by default, and no identity in the answer.

   The gaps filter: `gaps=new` keeps only the markets whose gap is new or
   whose missing side changed since the previous reading (the rows `rowOf`
   marks `gapNew`), with their written reasons, the new demand and the
   missing side now; a market with no new gap is not in this view, and a
   filter value other than `new` is 400. The country filter: `country=DE`
   keeps only the markets of that two-letter country, a country that is not
   two letters is 400, and the two filters work together — both run here,
   in the server, and not in a page, and the answer carries no identity.

   The order is the server's too: `sort=country` (the default) is the country
   and then the trade path, `sort=path` is the trade path and then the
   country, `sort=new` is newest first and `sort=old` oldest first; any
   other value is 400 naming the four. The order is applied after the gaps
   and country filters on the rows they return.

   The search `q` keeps only the markets whose note, country or trade path
   contains the trimmed text, without case: at most sixty characters, and a
   longer text is 400; it works together with the gaps, country and sort
   parameters, and the answer carries no identity.

   The account filter: `account` is the account id trimmed to at most eighty
   characters and keeps only the markets whose `by` is that account — the
   same rule as the cap; it works with the gaps, country, search and sort
   parameters, an account with no market is an empty list and never 400, and
   the answer carries the account it filtered by.

   The trade path filter: `path` is one of the four trade paths and keeps
   only the markets of that path, any other value is 400 naming the four, it
   works with the gaps, country, search, account and sort parameters, and the
   CSV of the view is built from the same filtered rows.

   The answer also carries the signed-in account's own cap (`cap`): the
   limit of fifty, how many markets of that account (`by`) are on the list
   and how many places are left, never below zero — counted by the same
   rule and the same constant as the 409 of an add over the cap. */
function orderOf(sort) {
  if (sort === "new") {
    return function (left, right) {
      if (Number(left.created) !== Number(right.created)) {
        return Number(right.created) - Number(left.created);
      }
      return left.id < right.id ? 1 : (left.id > right.id ? -1 : 0);
    };
  }
  if (sort === "old") {
    return function (left, right) {
      if (Number(left.created) !== Number(right.created)) {
        return Number(left.created) - Number(right.created);
      }
      return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
    };
  }
  if (sort === "path") {
    return function (left, right) {
      if (left.path !== right.path) return left.path < right.path ? -1 : 1;
      if (left.country !== right.country) return left.country < right.country ? -1 : 1;
      return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
    };
  }
  return function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.path !== right.path) return left.path < right.path ? -1 : (left.path > right.path ? 1 : 0);
    return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
  };
}

async function list(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  const gaps = lower(body.gaps, 20);
  if (gaps && gaps !== "new") {
    return { ok: false, status: 400, error: "the gaps filter is gaps=new" };
  }
  const country = upper(body.country, 60);
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400,
      error: "the country filter is two letters: IR, DE…" };
  }
  const path = lower(body.path, 20);
  if (path && PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the path filter is one of: " + PATHS.join(", ") };
  }
  const sort = lower(body.sort, 20);
  if (sort && SORTS.indexOf(sort) === -1) {
    return { ok: false, status: 400,
      error: "the sort of the watch list is one of: " + SORTS.join(", ") };
  }
  const q = lower(body.q, 61);
  if (q.length > 60) {
    return { ok: false, status: 400,
      error: "the search of the watch list is at most 60 characters" };
  }
  const account = text(body.account, 80);
  const all = await every();
  const selected = selectRows(all, { gaps: gaps, country: country, path: path,
    q: q, account: account, sort: sort }, sources);
  return { ok: true, storage: mode(), count: selected.count, gaps: gaps, country: country,
    path: path, account: account, q: q, sort: sort, cap: capOf(all, actor.id),
    watches: selected.watches, note: NOTE };
}

/* The filtered, ordered and bounded rows of the watch list: the filters run
   over the whole list before the bounded response is cut, so a matching market
   beyond the first KEEP rows is still found and the count is the count of the
   filtered list. The final order is applied after filtering. */
function selectRows(all, filters, sources) {
  const f = filters && typeof filters === "object" ? filters : {};
  const order = orderOf(f.sort);
  const rows = (Array.isArray(all) ? all.slice() : []).sort(order);
  let kept = rows.map(function (one) { return rowOf(one, sources); });
  if (f.gaps === "new") {
    kept = kept.filter(function (one) { return one.gapNew === true; });
  }
  if (f.country) {
    kept = kept.filter(function (one) { return one.country === f.country; });
  }
  if (f.q) {
    kept = kept.filter(function (one) {
      return one && (text(one.note, NOTE_MAX) + " " + one.country + " " + one.path)
        .toLowerCase().indexOf(f.q) >= 0;
    });
  }
  if (f.account) {
    kept = kept.filter(function (one) {
      return one && (text(one.by, 80) || "owner") === f.account;
    });
  }
  if (f.path) {
    kept = kept.filter(function (one) { return one && one.path === f.path; });
  }
  kept.sort(order);
  return { count: kept.length, watches: kept.slice(0, KEEP) };
}

/* The watched markets one account holds: the markets that account put on the
   list (`by`), counted for the cap of fifty. */
function countOf(all, accountId) {
  const who = text(accountId, 80) || "owner";
  return (Array.isArray(all) ? all : []).filter(function (one) {
    return one && (text(one.by, 80) || "owner") === who;
  }).length;
}

/* The cap of one account as the list answer gives it: the limit of fifty,
   the markets that account holds on the list and the places left, never
   below zero — the same count and constant the 409 of an add obeys. */
function capOf(all, accountId) {
  const used = countOf(all, accountId);
  return { limit: ACCOUNT_CAP, used: used,
    left: Math.max(0, ACCOUNT_CAP - used) };
}

/* The refusal of the cap: an account keeps at most fifty watched markets on
   the list, and the answer says so and that taking one off frees a place. */
function capError(how) {
  return { ok: false, cap: true, status: 409,
    error: "this account keeps at most " + ACCOUNT_CAP + " watched markets: " +
      (how === "import" ? "take one off or import fewer"
        : (how === "restore" ? "take one off to restore another"
          : "take one off to add another")) };
}

/* The owner puts one country and one trade path on the watch list: the market
   is on the list once (a second add is a 409 naming the row it already is),
   the reading of the day it is put on is its previous reading, and an
   account keeps at most fifty markets on the list. */
async function add(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner puts a market on the watch list" };
  }
  const country = upper(body.country, 60);
  if (!COUNTRIES.test(country)) {
    return { ok: false, status: 400, error: "the country is two letters: IR, DE…" };
  }
  const path = lower(body.path, 20);
  if (PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: " + PATHS.join(", ") };
  }
  const key = country + "\u0001" + path;
  if (claims.has(key)) {
    return { ok: false, duplicate: true, status: 409,
      error: "this market is already being put on the watch list" };
  }
  claims.add(key);
  try {
    const all = await every();
    const twin = all.filter(function (one) {
      return one && one.country === country && one.path === path;
    })[0] || null;
    if (twin) {
      return { ok: false, duplicate: true, status: 409,
        error: "this market is already on the watch list (" + twin.id + ")",
        watch: view(twin) };
    }
    if (countOf(all, actor.id) >= ACCOUNT_CAP) return capError("add");
    const at = nowMs();
    const reading = baseline(sources, country, path, at);
    const record = { id: idOf("WCH"), country: country, path: path,
      by: text(actor.id, 80) || "owner", created: at, updated: at,
      status: "watching", reading: reading };
    const audit = [entry("watch.add", record, actor, {
      after: { country: country, path: path, at: reading.at, cases: reading.cases,
        qty: reading.qty, gap: reading.gap ? reading.gap.side : "" },
      note: "watch " + record.id + " added: " + country + "/" + path })];
    await persist(record, audit);
    const capPlan = capPlanFor(all.concat([record]), record.by, at,
      sources && sources.outbox);
    const out = { ok: true, watch: view(record), storage: mode(), audit: audit };
    if (capPlan) out.capPlan = capPlan;
    return out;
  } finally {
    claims.delete(key);
  }
}

/* The owner takes a market off the watch list, and the reason is required:
   the removal and its reason go into the audit line of the store, and a
   market that is not on the list is 404 (a second removal is 404 too). */
async function remove(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner takes a market off the watch list" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < REASON_MIN) {
    return { ok: false, status: 400,
      error: "taking a market off the watch list needs its reason" };
  }
  const id = text(body.id, 120);
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown watch: " + id };
  const at = nowMs();
  const snapshot = archiveSnap(current, reason, at);
  watches.delete(current.id);
  const audit = [entry("watch.remove", current, actor, {
    before: { country: current.country, path: current.path, by: current.by || "",
      created: current.created || 0 },
    reason: reason,
    note: "watch " + current.id + " removed: " + reason })];
  if (pool) {
    await db.deleteMeta(pool, PREFIX + current.id);
    await db.appendAudit(pool, audit);
  }
  await archivePush([snapshot]);
  return { ok: true, id: current.id, reason: reason, storage: mode(), audit: audit };
}

/* The owner replaces one watched market with a fresh one in a single action:
   the fresh market is checked by every rule of the add first — a country of
   two letters, one of the four paths, and not already on the list (a 409
   naming the row it already is) — and if a rule fails nothing changes; the
   current market is then taken off with the removal's reason and its
   `watch.remove` audit, and the fresh market takes its place with its
   previous reading and a `watch.add` audit in the same chain. The removal
   frees the place of the cap, so at the cap the replacement fits, and both
   changes answer one ok; only the owner does it, an unknown market is 404 and
   a short reason or no market id is 400. */
async function replace(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner replaces a market on the watch list" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < REASON_MIN) {
    return { ok: false, status: 400,
      error: "replacing a market needs the reason of its removal" };
  }
  const id = text(body.id, 120);
  if (!id) {
    return { ok: false, status: 400,
      error: "a replacement names the market on the watch list: id" };
  }
  const country = upper(body.country, 60);
  if (!COUNTRIES.test(country)) {
    return { ok: false, status: 400, error: "the country is two letters: IR, DE…" };
  }
  const path = lower(body.path, 20);
  if (PATHS.indexOf(path) === -1) {
    return { ok: false, status: 400,
      error: "the trade path is one of: " + PATHS.join(", ") };
  }
  const all = await every();
  const current = all.filter(function (one) {
    return one && one.id === id;
  })[0] || null;
  if (!current) return { ok: false, status: 404, error: "unknown watch: " + id };
  const twin = all.filter(function (one) {
    return one && one.country === country && one.path === path;
  })[0] || null;
  if (twin) {
    return { ok: false, duplicate: true, status: 409,
      error: "this market is already on the watch list (" + twin.id + ")",
      watch: view(twin) };
  }
  const remaining = all.filter(function (one) {
    return one && one.id !== current.id;
  });
  if (countOf(remaining, actor.id) >= ACCOUNT_CAP) return capError("add");
  const at = nowMs();
  const snapshot = archiveSnap(current, reason, at);
  const reading = baseline(sources, country, path, at);
  const record = { id: idOf("WCH"), country: country, path: path,
    by: text(actor.id, 80) || "owner", created: at, updated: at,
    status: "watching", reading: reading };
  const audit = [
    entry("watch.remove", current, actor, {
      before: { country: current.country, path: current.path, by: current.by || "",
        created: current.created || 0 },
      reason: reason,
      note: "watch " + current.id + " removed: " + reason }),
    entry("watch.add", record, actor, {
      after: { country: country, path: path, at: reading.at, cases: reading.cases,
        qty: reading.qty, gap: reading.gap ? reading.gap.side : "" },
      note: "watch " + record.id + " added: " + country + "/" + path })
  ];
  watches.delete(current.id);
  watches.set(record.id, record);
  if (pool) {
    await db.swapMetaAudited(pool, PREFIX + current.id, PREFIX + record.id,
      JSON.stringify(record), audit);
  }
  await archivePush([snapshot]);
  const capPlan = capPlanFor(remaining.concat([record]), record.by, at,
    sources && sources.outbox);
  const out = { ok: true, removed: view(current), watch: view(record),
    reason: reason, storage: mode(), audit: audit };
  if (capPlan) out.capPlan = capPlan;
  return out;
}

/* The owner takes every market one account put on the watch list off at
   once, and the reason is required: only the markets whose `by` is that
   account are taken off, each with its own `watch.remove` audit line
   carrying the same reason, and the places of its cap are freed; an account
   with no market on the list is 404 (so a second clear is 404 too), a short
   reason or no account id is 400, and only the owner does it. */
async function clear(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner takes markets off the watch list" };
  }
  const reason = text(body.reason, 300);
  if (reason.length < REASON_MIN) {
    return { ok: false, status: 400,
      error: "taking markets off the watch list needs a reason" };
  }
  const accountId = text(body.accountId, 80);
  if (!accountId) {
    return { ok: false, status: 400,
      error: "a clear names the account: accountId" };
  }
  const all = await every();
  const targets = all.filter(function (one) {
    return one && (text(one.by, 80) || "owner") === accountId;
  });
  if (!targets.length) {
    return { ok: false, status: 404,
      error: "no watched market of this account: " + accountId };
  }
  const ids = [];
  const audit = [];
  const at = nowMs();
  const snapshots = [];
  for (const current of targets) {
    watches.delete(current.id);
    ids.push(current.id);
    snapshots.push(archiveSnap(current, reason, at));
    audit.push(entry("watch.remove", current, actor, {
      before: { country: current.country, path: current.path, by: current.by || "",
        created: current.created || 0 },
      reason: reason,
      note: "watch " + current.id + " removed: " + reason }));
  }
  if (pool) {
    for (const one of targets) {
      await db.deleteMeta(pool, PREFIX + one.id);
    }
    await db.appendAudit(pool, audit);
  }
  await archivePush(snapshots);
  return { ok: true, accountId: accountId, removed: ids.length, ids: ids,
    reason: reason, storage: mode(), audit: audit };
}

/* The owner writes a short note on one watched market: at most three hundred
   characters, kept in the same record — so it is read back from the database
   after a restart and comes beside the market in the list row and the CSV —
   with no email (no @) and no case id (no REQ-…) in it, since the answer
   carries no identity; an empty note clears it, an unknown market is 404, a
   missing id is 400 and only the owner writes it. */
async function note(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner writes a note on a watched market" };
  }
  const id = text(body.id, 120);
  if (!id) return { ok: false, status: 400, error: "a note names the watched market: id" };
  const raw = String(body.note === null || body.note === undefined ? "" : body.note).trim();
  const problem = noteProblem(raw);
  if (problem) return { ok: false, status: 400, error: problem };
  const current = await load(id);
  if (!current) return { ok: false, status: 404, error: "unknown watch: " + id };
  const before = text(current.note, NOTE_MAX);
  current.note = raw;
  current.updated = nowMs();
  const audit = [entry("watch.note", current, actor, {
    before: { note: before }, after: { note: raw },
    note: "watch " + current.id + " note saved: " + current.country + "/" + current.path })];
  await persist(current, audit);
  return { ok: true, id: current.id, note: raw, watch: view(current),
    storage: mode(), audit: audit };
}

/* A new reading of the watch list, or of one market when an id is named: the
   reading of each market now is stored as its previous reading, and the audit
   line says whether the demand and the gap had changed since the one before.
   A market whose reading finds new demand or a new gap is put in the plan of
   the alerts — one per market on the day, unless the day's key is already in
   the outbox — and the store queues each one as an internal alert and an
   outbox row for the owner's account. An id that is not on the list is 404. */
async function reading(input, who, sources) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "state:read")) {
    return { ok: false, status: 403, permission: "state:read",
      error: "this role may not read the local market watch list" };
  }
  if (lower(actor.role, 20) !== "owner") {
    return { ok: false, status: 403, permission: "state:read",
      error: "only the owner reads the watch list again" };
  }
  const id = text(body.id, 120);
  const all = await every();
  let targets = all;
  if (id) {
    targets = all.filter(function (one) { return one && one.id === id; });
    if (!targets.length) return { ok: false, status: 404, error: "unknown watch: " + id };
  }
  const at = nowMs();
  const day = dayOf(at);
  const queuedRows = Array.isArray(sources && sources.outbox) ? sources.outbox : [];
  const ids = [];
  const audit = [];
  const alerts = [];
  for (const record of targets) {
    const plan = rowOf(record, sources);
    const fresh = plan.new.cases > 0 || plan.new.qty > 0 || plan.gapNew === true;
    if (fresh) {
      const key = keyOf(day, record.country, record.path);
      const twin = queuedRows.filter(function (one) {
        return one && one.idempotencyKey === key &&
          one.status !== "failed" && one.status !== "dead";
      })[0] || null;
      if (!twin) {
        const piece = { key: key, day: day, country: record.country,
          path: record.path, watchId: record.id,
          accountId: text(actor.id, 80) || text(record.by, 80) || "owner" };
        alerts.push(Object.assign({}, piece, {
          alert: alertOf(piece), outbox: outboxOf(piece, at) }));
      }
    }
    const before = record.reading || { at: 0, cases: 0, qty: 0, gap: null };
    const next = baseline(sources, record.country, record.path, at);
    record.history = pushHistory(record, before);
    record.reading = next;
    record.updated = at;
    ids.push(record.id);
    audit.push(entry("watch.reading", record, actor, {
      before: { at: before.at || 0, cases: before.cases || 0, qty: before.qty || 0 },
      after: { cases: next.cases, qty: next.qty,
        gap: next.gap ? next.gap.side : "" },
      note: "watch " + record.id + " read again: " + record.country + "/" + record.path }));
    await persist(record, audit[audit.length - 1]);
  }
  return { ok: true, updated: ids.length, at: at, ids: ids, alerts: alerts,
    storage: mode(), audit: audit };
}

function forget() {
  watches.clear();
  claims.clear();
  archiveCache = [];
}

module.exports = {
  PREFIX: PREFIX,
  PATHS: PATHS,
  COUNTRIES: COUNTRIES,
  SORTS: SORTS,
  KEEP: KEEP,
  ACCOUNT_CAP: ACCOUNT_CAP,
  CAP_NEAR: CAP_NEAR,
  CAP_KEY_PREFIX: CAP_KEY_PREFIX,
  ARCHIVE_KEY: ARCHIVE_KEY,
  ARCHIVE_KEEP: ARCHIVE_KEEP,
  ARCHIVE_CSV_HEAD: ARCHIVE_CSV_HEAD,
  capOf: capOf,
  capKeyOf: capKeyOf,
  capRefOf: capRefOf,
  capWordsFor: capWordsFor,
  capAlertOf: capAlertOf,
  capOutboxOf: capOutboxOf,
  capPlanFor: capPlanFor,
  REASON_MIN: REASON_MIN,
  HISTORY: HISTORY,
  NOTE_MAX: NOTE_MAX,
  CHANNEL: CHANNEL,
  LEVEL: LEVEL,
  KEY_PREFIX: KEY_PREFIX,
  PATH_FA: PATH_FA,
  NOTE: NOTE,
  mode: mode,
  attach: attach,
  every: every,
  load: load,
  view: view,
  quantity: quantity,
  demandOf: demandOf,
  gapAt: gapAt,
  baseline: baseline,
  rowOf: rowOf,
  historyOf: historyOf,
  pushHistory: pushHistory,
  dayOf: dayOf,
  realDay: realDay,
  archiveSnap: archiveSnap,
  archiveRowOf: archiveRowOf,
  archiveView: archiveView,
  archiveLoad: archiveLoad,
  archivePush: archivePush,
  archiveRead: archiveRead,
  archiveCsv: archiveCsv,
  restore: restore,
  restoreAccount: restoreAccount,
  restoreFilter: restoreFilter,
  keyOf: keyOf,
  refOf: refOf,
  wordsFor: wordsFor,
  alertOf: alertOf,
  outboxOf: outboxOf,
  csv: csv,
  recordsOf: recordsOf,
  noteProblem: noteProblem,
  linesOf: linesOf,
  importText: importText,
  list: list,
  selectRows: selectRows,
  add: add,
  remove: remove,
  clear: clear,
  replace: replace,
  note: note,
  reading: reading,
  forget: forget
};
