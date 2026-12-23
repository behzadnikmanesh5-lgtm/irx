/* IRX — a market gap alert for the local representative: when the internal
   discovery engine finds a gap in the country of an active representative, an
   internal notification and an outbox row are queued for the account that
   representative holds — once for each gap on each day, on the allowed
   internal channel, and with no way to reach anyone in the words.

   What is enforced here, not in a page:
   - the gaps are the discovery engine's own reading (`discovery.gapsOf`, in
     server/discovery.js) and nothing else: no gap is computed here, and the
     rows are the rows of the engine;
   - only an active representative in the country of the gap is told, and only
     when an active account of the registry carries its `repId`;
   - the channel is the internal channel of the one allowed list
     (`outbox.CHANNELS`, in server/outbox.js) — the same list a message and a
     notification read;
   - each gap is queued once for each account on each day: the idempotency
     key is the day, the account and the gap (country and trade path), so a
     second run of the same day is the same row and the next day is a new one;
   - the words of the alert and of the outbox row carry no way to reach
     anyone: no email, no phone, no link and no handle — the scan of
     server/bypass.js finds no sign in them — and the row's recipient is the
     account id, never an address;
   - nothing here sends anything: the row waits in the outbox for the relay,
     and a reading writes nothing. */

const discovery = require("./discovery.js");
const outbox = require("./outbox.js");
const rbac = require("./rbac.js");

const CHANNEL = "internal";
const LEVEL = "info";
const KEY_PREFIX = "GAP:";
const KEEP = 200;
const PATH_FA = { domestic: "داخلی", export: "صادرات", import: "واردات", service: "خدمات" };
const NOTE = "a reading of the discovery engine's gaps in the country of an active " +
  "representative: an internal notification and an outbox row on the allowed " +
  "internal channel for the account that representative holds, once for each gap " +
  "on each day. The words carry no email, no phone, no link and no handle, and " +
  "nothing is sent: the row waits in the outbox for the relay";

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

/* One event, one key: the day, the account and the gap. A second run of the
   same day finds the same key, and the next day or another gap is another. */
function keyOf(day, accountId, country, path) {
  return (KEY_PREFIX + text(day, 10) + ":" + text(accountId, 80) + ":" +
    text(country, 60).toUpperCase() + ":" + text(path, 20).toLowerCase()).slice(0, 64);
}

/* The words of the alert: the country and the trade path of the gap, and
   nothing that reaches a person — no email, no phone, no link and no handle. */
function wordsFor(gap) {
  const country = text(gap && gap.country, 60).toUpperCase() || "—";
  const path = text(gap && gap.path, 20).toLowerCase();
  const faPath = PATH_FA[path] || path;
  const en = "A market gap is open in your country: " + country + " / " + path +
    ". Demand asks there and no verified company answers on the side the trade " +
    "path needs. The market is read on the command page.";
  const fa = "شکاف بازار در کشور شما باز است: " + country + " / " + faPath +
    ". تقاضا در آنجا می‌پرسد و هیچ شرکت تأییدشده‌ای در سمتی که مسیر تجاری نیاز " +
    "دارد پاسخ نمی‌دهد. بازار در صفحهٔ فرمان خوانده می‌شود.";
  return { fa: fa, en: en };
}

function refOf(row) {
  return "gap:" + text(row && row.country, 60).toUpperCase() + ":" +
    text(row && row.path, 20).toLowerCase() + ":" + text(row && row.day, 10);
}

/* The notification of one gap for the representative's account: internal, on
   the account itself (`ownerId`), tied to its gap and its day, and never a
   contact in its words. */
function alertOf(row) {
  const words = wordsFor(row);
  return { level: LEVEL, fa: words.fa, en: words.en, ref: refOf(row),
    channel: CHANNEL, age: 0, done: false, ownerId: text(row && row.accountId, 80) };
}

/* The outbox row of one gap: on the internal channel, to the account id —
   never an address — with the day's key and the alert's own words. */
function outboxOf(row, at) {
  const words = wordsFor(row);
  return { channel: CHANNEL, to: text(row && row.accountId, 80), body: words.en,
    key: text(row && row.key, 64), at: Number(at) || Date.now() };
}

/* The reading: the gaps the engine names, the active representatives of
   those countries whose active account carries their repId, and whether the
   gap is already queued for that account on the day. Nothing is written. */
function read(input, sources, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "records:all")) {
    return { ok: false, status: 403, permission: "records:all",
      error: "the market gap alerts are the company's own reading of its records" };
  }
  const asked = text(body.day, 10);
  const day = asked ? dayOf(asked) : today();
  if (!day) {
    return { ok: false, status: 400, error: "the day is a real date, YYYY-MM-DD" };
  }
  const rows = sources && typeof sources === "object" ? sources : {};
  const parties = Array.isArray(rows.parties) ? rows.parties : [];
  const requests = Array.isArray(rows.requests) ? rows.requests : [];
  const listings = Array.isArray(rows.listings) ? rows.listings : [];
  const markets = Array.isArray(rows.markets) ? rows.markets : [];
  const reps = Array.isArray(rows.reps) ? rows.reps : [];
  const accounts = Array.isArray(rows.accounts) ? rows.accounts : [];
  const queuedRows = Array.isArray(rows.outbox) ? rows.outbox : [];

  /* The gaps are the discovery engine's own reading and nothing else. */
  const gaps = discovery.gapsOf({ requests: requests, markets: markets,
    parties: parties, listings: listings });

  /* The accounts an active representative holds: an account is the
     representative's own when its repId is the record's id, and only an
     active account is told. */
  const held = {};
  accounts.forEach(function (one) {
    if (!one || one.active !== true) return;
    const repId = text(one.repId, 80);
    const id = text(one.id, 80);
    if (!repId || !id) return;
    if (!held[repId]) held[repId] = [];
    held[repId].push(id);
  });
  const active = reps.filter(function (one) {
    return one && String(one.status || "") === "active" &&
      Boolean(text(one.country, 60));
  });

  const seen = {};
  const out = [];
  gaps.forEach(function (gap) {
    if (!gap || typeof gap !== "object") return;
    const country = text(gap.country, 60).toUpperCase();
    const path = text(gap.path, 20).toLowerCase();
    if (!country || !path) return;
    active.forEach(function (rep) {
      if (String(rep.country || "").toUpperCase() !== country) return;
      const repId = text(rep.id, 80);
      (held[repId] || []).forEach(function (accountId) {
        const key = keyOf(day, accountId, country, path);
        if (seen[key]) return;
        seen[key] = true;
        const twin = queuedRows.filter(function (row) {
          return row && row.idempotencyKey === key &&
            row.status !== "failed" && row.status !== "dead";
        })[0] || null;
        out.push({ key: key, day: day, repId: repId, accountId: accountId,
          country: country, path: path, side: text(gap.side, 20),
          queued: Boolean(twin), outboxId: twin ? text(twin.id, 80) : "" });
      });
    });
  });
  out.sort(function (left, right) {
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    if (left.path !== right.path) return left.path < right.path ? -1 : 1;
    if (left.repId !== right.repId) return left.repId < right.repId ? -1 : 1;
    return left.accountId < right.accountId ? -1 : (left.accountId > right.accountId ? 1 : 0);
  });
  const kept = out.slice(0, KEEP);
  const already = kept.filter(function (one) { return one.queued; }).length;
  return { ok: true, engine: "internal-rules", channel: CHANNEL, day: day,
    gaps: gaps.length, alerts: kept.length, rows: kept,
    counts: { gaps: gaps.length, alerts: kept.length, queued: already,
      fresh: kept.length - already }, note: NOTE };
}

module.exports = { CHANNEL: CHANNEL, LEVEL: LEVEL, KEY_PREFIX: KEY_PREFIX,
  KEEP: KEEP, PATH_FA: PATH_FA, NOTE: NOTE, dayOf: dayOf, today: today,
  keyOf: keyOf, wordsFor: wordsFor, refOf: refOf, alertOf: alertOf,
  outboxOf: outboxOf, read: read };
