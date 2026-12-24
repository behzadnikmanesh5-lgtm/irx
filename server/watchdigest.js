/* IRX — the weekly watch digest: for each account that has watched markets
   with something new this week — a new gap or new demand since the previous
   reading — one outbox row is queued on the allowed internal channel, with
   the list of that week's markets and the reason of each, and nothing else.

   What is enforced here, not in a page:
   - the markets and their reasons are the watch list's own reading
     (`watchlist.rowOf`, in server/watchlist.js), taken against the previous
     reading of each market: a market with no new case, no new quantity and
     no new gap is not in the digest, and a market of another account never
     is;
   - the week is the ISO week of the day asked for, on the UTC clock: one key
     for the account in the week — WATCHWEEK:<YYYY-Www>:<account> — so a
     second run in the same week is the same row and the next week is a new
     one;
   - the row is on the internal channel of the one allowed list
     (`outbox.CHANNELS`, in server/outbox.js) and its recipient is the account
     id — never an address;
   - the words list each market of that week with its written reason and
     carry no way to reach anyone: no email, no phone, no link and no handle
     — the scan of server/bypass.js finds no sign in them — and no case id;
   - nothing here sends anything: the row waits in the outbox for the relay,
     and a reading writes nothing. */

const watchlist = require("./watchlist.js");
const rbac = require("./rbac.js");

const CHANNEL = "internal";
const KEY_PREFIX = "WATCHWEEK:";
const KEEP = 200;
const PATH_FA = { domestic: "داخلی", export: "صادرات", import: "واردات", service: "خدمات" };
const NOTE = "the weekly digest of the local market watch list: for each account with " +
  "a watched market that has a new gap or new demand since its previous reading, one " +
  "outbox row on the allowed internal channel for that account, once for each account " +
  "in each ISO week, with the list of that week's markets and the reason of each and " +
  "no email, phone, link, handle or case id in the words; nothing is sent: the row " +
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

/* The ISO 8601 week of a real day: the Monday-to-Sunday week whose Thursday
   the day shares, written YYYY-Www. A day that is no date has no week. */
function weekOf(value) {
  const day = dayOf(value);
  if (!day) return "";
  const made = new Date(day + "T00:00:00.000Z");
  const date = new Date(Date.UTC(made.getUTCFullYear(), made.getUTCMonth(), made.getUTCDate()));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return date.getUTCFullYear() + "-W" + String(week).padStart(2, "0");
}

/* One event, one key: the week and the account. A second run of the same week
   finds the same key, and the next week or another account is another. */
function keyOf(week, accountId) {
  return (KEY_PREFIX + text(week, 10) + ":" + text(accountId, 80)).slice(0, 64);
}

/* Why one market is in the week's digest: the new demand and the new or
   changed gap of its row, with the watch list's own wording. A market with no
   new case, no new quantity and no new gap has no reason and is left out. */
function reasonOf(plan) {
  const reasons = [];
  const newCases = Number(plan && plan.new && plan.new.cases) || 0;
  const newQty = Number(plan && plan.new && plan.new.qty) || 0;
  if (newCases > 0) {
    reasons.push(newCases + " new case" + (newCases === 1 ? "" : "s") +
      " ask" + (newCases === 1 ? "" : "s") + " in this market since the previous reading");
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

/* The words of one account's weekly digest: the week, the list of its
   markets of that week with the reason of each, and nothing that reaches a
   person — no email, no phone, no link and no handle — and no case id. */
function wordsFor(row) {
  const week = text(row && row.week, 10);
  const markets = Array.isArray(row && row.markets) ? row.markets : [];
  const enLines = markets.map(function (one) { return lineOf(one, false); });
  const faLines = markets.map(function (one) { return lineOf(one, true); });
  const en = "Your watch list for the week " + week + ": " +
    (enLines.length ? enLines.join(" | ") + ". " : "") +
    "These watched markets have a new gap or new demand since the previous reading. " +
    "The watch list is read on the command page.";
  const fa = "فهرست دیده‌بان شما برای هفتهٔ " + week + ": " +
    (faLines.length ? faLines.join(" | ") + ". " : "") +
    "این بازارهای زیر نظر از زمان خوانش پیشین شکاف تازه یا تقاضای تازه دارند. " +
    "فهرست دیده‌بان در صفحهٔ فرمان خوانده می‌شود.";
  return { fa: fa, en: en };
}

/* The outbox row of one account's week: on the internal channel, to the
   account id — never an address — with the week's key and the digest's own
   words. */
function outboxOf(row, at) {
  const words = wordsFor(row);
  return { channel: CHANNEL, to: text(row && row.accountId, 80), body: words.en,
    key: text(row && row.key, 64), at: Number(at) || Date.now() };
}

/* The reading: the watched markets whose row has something new since its
   previous reading, grouped by the account that put them on the list, and
   whether the account's week is already queued in the outbox. Nothing is
   written. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the weekly watch digest is the company's own reading of its records" };
  }
  const asked = text(body.day, 10);
  const day = asked ? dayOf(asked) : today();
  if (!day) {
    return { ok: false, status: 400, error: "the day is a real date, YYYY-MM-DD" };
  }
  const week = weekOf(day);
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
    const key = keyOf(week, accountId);
    const twin = queuedRows.filter(function (row) {
      return row && row.idempotencyKey === key &&
        row.status !== "failed" && row.status !== "dead";
    })[0] || null;
    out.push({ key: key, week: week, day: day, accountId: accountId,
      count: list.length, markets: list,
      queued: Boolean(twin), outboxId: twin ? text(twin.id, 80) : "" });
  });
  const kept = out.slice(0, KEEP);
  let markets = 0;
  kept.forEach(function (one) { markets += one.count; });
  const already = kept.filter(function (one) { return one.queued; }).length;
  return { ok: true, engine: "internal-rules", channel: CHANNEL, day: day, week: week,
    accounts: kept.length, markets: markets, rows: kept,
    counts: { accounts: kept.length, markets: markets, queued: already,
      fresh: kept.length - already }, note: NOTE };
}

module.exports = { CHANNEL: CHANNEL, KEY_PREFIX: KEY_PREFIX, KEEP: KEEP,
  PATH_FA: PATH_FA, NOTE: NOTE, dayOf: dayOf, today: today, weekOf: weekOf,
  keyOf: keyOf, reasonOf: reasonOf, wordsFor: wordsFor, outboxOf: outboxOf,
  read: read };
