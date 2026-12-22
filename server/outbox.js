/* IRX — the outbox: every message the server means to deliver is written down
   before anyone tries to deliver it, and the record of what happened travels with
   it. The rules live here and nowhere else; server/store.js keeps the rows in the
   same transaction as the change that made them, and server/db.js writes them into
   the `outbox` table the proposed migration 001 already defines.

   Why a row and not a list in the process: a delivery that is only in memory is
   lost by the restart that follows a crash — precisely when a message matters. A
   row is made in the same transaction as the message it carries, so a message
   without a row and a row without a message are both impossible.

   What is claimed, and what is not:
   - one event is one row: the same channel, recipient and words are the same
     message, so a retried send is never a second message (idempotency key);
   - a failed attempt is counted, waits longer each time, and stops being retried
     after MAX_TRIES — it is then kept as `dead` for the owner to read, not dropped;
   - delivery itself is at-least-once against the channel and exactly-once in this
     table: a crash between "the channel accepted it" and "the row says sent" makes
     the next run try again, and the channel's own idempotency is what stops the
     duplicate. A channel that has no such key (a plain email) can therefore repeat
     one message after that crash; this file does not pretend otherwise. */

const crypto = require("crypto");

const MAX_TRIES = 5;
/* Ten seconds, then two minutes, ten, an hour, six: a channel that is down is not
   hammered, and the last wait is the last attempt. */
const BACKOFF = [10 * 1000, 2 * 60 * 1000, 10 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000];
/* The one allowed list of channels: a message and a notification name one of
   these five, and any other channel is refused with 400. Server/negotiations
   and the inbox read the same list, so no two places can disagree. */
const CHANNELS = ["email", "telegram", "instagram", "whatsapp", "internal"];
/* The document carries the newest of the queue; the table keeps what it wrote.
   A row older than this was delivered or is dead, and the owner's page shows the
   newest, so nothing is dropped that could still be sent. */
const KEEP = 500;
const PENDING = ["queued", "retrying"];

/* One event, one key: the channel, the recipient and the words are the event. A
   changed word is a different message and gets its own row. */
function keyOf(channel, to, body) {
  return crypto.createHash("sha256")
    .update(String(channel || "") + "\u0000" + String(to || "") + "\u0000" + String(body || ""))
    .digest("hex").slice(0, 32);
}

function list(doc) {
  if (!Array.isArray(doc.outbox)) doc.outbox = [];
  return doc.outbox;
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).slice(0, max);
}

/* A row is added to the document, never to a second list: the commit that carries
   the message carries its row. The same event twice is one row, and the answer says
   which it was, so a page can show "already queued" instead of a second message. */
function queue(doc, input) {
  const entry = input && typeof input === "object" ? input : {};
  const rows = list(doc);
  const body = text(entry.body, 4000);
  /* A message of spaces is not a message, and a row for it would be one the owner
     reads as a failure with nothing in it. */
  if (!body.trim()) return { ok: false, error: "an empty message is not queued" };
  const channel = CHANNELS.indexOf(String(entry.channel || "")) === -1
    ? "internal" : String(entry.channel);
  const to = text(entry.to, 120);
  /* The key is the event. Words that arrive from a caller who names their own key —
     a message the owner really means to send twice — are keyed by that, and the
     content key is only the default the caller did not give. */
  const key = String(entry.key || keyOf(channel, to, body)).slice(0, 64);
  const twin = rows.filter(function (row) {
    return row.idempotencyKey === key && row.status !== "failed" && row.status !== "dead";
  })[0];
  if (twin) return { ok: true, repeated: true, entry: twin };

  const at = Number(entry.at) || Date.now();
  /* The case a message is about is a key into `requests`, so it is kept only when
     that case is really in the document: a row that names a case that is not there
     would be refused by the database, and the message would be lost with it. */
  const wanted = text(entry.requestId, 120);
  const known = wanted && (doc.requests || []).some(function (row) { return row.id === wanted; });
  const row = {
    id: "OUT-" + at.toString(36) + "-" + crypto.randomBytes(3).toString("hex"),
    at: at,
    channel: channel,
    to: to,
    body: body,
    idempotencyKey: key,
    requestId: known ? wanted : "",
    messageId: text(entry.messageId, 120),
    status: "queued",
    attempts: 0,
    lastError: "",
    nextTryAt: 0,
    sentAt: 0
  };
  rows.unshift(row);
  doc.outbox = rows.slice(0, KEEP);
  return { ok: true, entry: row };
}

/* What may be tried now: a row that is waiting its turn, has attempts left, and
   whose wait has passed. A dead row is never due again. */
function due(rows, now, limit) {
  const at = Number(now) || Date.now();
  const most = Math.max(1, Math.min(Number(limit) || 20, 100));
  return (Array.isArray(rows) ? rows : []).filter(function (row) {
    if (PENDING.indexOf(row.status) === -1) return false;
    if (Number(row.attempts) >= MAX_TRIES) return false;
    return Number(row.nextTryAt || 0) <= at;
  }).slice(0, most);
}

function find(rows, id) {
  return (Array.isArray(rows) ? rows : []).filter(function (row) { return row.id === id; })[0] || null;
}

/* A delivery the channel accepted. The moment is kept, and the row says sent even
   when the channel gave no reference: the reference is a convenience, not a proof. */
function sent(row, at, reference) {
  if (!row) return { ok: false, error: "unknown outbox row" };
  if (row.status === "sent") return { ok: true, repeated: true, entry: row };
  row.status = "sent";
  row.sentAt = Number(at) || Date.now();
  row.attempts = Number(row.attempts || 0) + 1;
  row.lastError = "";
  row.nextTryAt = 0;
  row.reference = text(reference, 160);
  return { ok: true, entry: row };
}

/* An attempt that failed. The wait grows, the count moves, and the last reason is
   kept word for word so the owner reads why instead of "failed". After MAX_TRIES
   the row is `dead`: kept, counted, and no longer tried. */
function failed(row, at, reason) {
  if (!row) return { ok: false, error: "unknown outbox row" };
  if (row.status === "sent") return { ok: false, error: "a sent message is not failed" };
  const when = Number(at) || Date.now();
  row.attempts = Number(row.attempts || 0) + 1;
  row.lastError = text(reason || "the channel refused it", 300);
  if (row.attempts >= MAX_TRIES) {
    row.status = "dead";
    row.nextTryAt = 0;
  } else {
    row.status = "retrying";
    row.nextTryAt = when + BACKOFF[Math.min(row.attempts - 1, BACKOFF.length - 1)];
  }
  return { ok: true, entry: row };
}

function stats(rows, now) {
  const at = Number(now) || Date.now();
  const all = Array.isArray(rows) ? rows : [];
  const count = { queued: 0, retrying: 0, sent: 0, dead: 0, failed: 0 };
  all.forEach(function (row) {
    if (count[row.status] === undefined) count.queued += 1;
    else count[row.status] += 1;
  });
  return {
    rows: all.length,
    queued: count.queued + count.retrying,
    sent: count.sent,
    dead: count.dead + count.failed,
    due: due(all, at, all.length || 1).length,
    oldest: all.length ? Number(all[all.length - 1].at || 0) : 0
  };
}

/* One pass over the due rows. `accepts(row)` says whether a channel can take the row
   now; `deliver(row)` is the channel, a promise that resolves to its reference or
   rejects. A row whose channel is not accepted is left exactly as it is: no attempt,
   no count, no status change. A row already sent is never handed over again. The
   channel is handed in, so the rules are the same for the real one and a stand-in. */
async function relay(rows, accepts, deliver, now, limit) {
  const at = Number(now) || Date.now();
  const out = { due: 0, sent: 0, failed: 0, waiting: 0, handed: [] };
  const batch = due(rows, at, limit);
  out.due = batch.length;
  for (const row of batch) {
    if (row.status === "sent") continue;
    if (!accepts(row)) {
      out.waiting += 1;
      continue;
    }
    out.handed.push(row.id);
    try {
      const reference = await deliver(row);
      sent(row, at, reference);
      out.sent += 1;
    } catch (err) {
      failed(row, at, String((err && err.message) || "the channel refused it"));
      out.failed += 1;
    }
  }
  return out;
}

module.exports = {
  queue: queue,
  due: due,
  find: find,
  sent: sent,
  failed: failed,
  stats: stats,
  relay: relay,
  keyOf: keyOf,
  list: list,
  CHANNELS: CHANNELS,
  MAX_TRIES: MAX_TRIES,
  BACKOFF: BACKOFF,
  KEEP: KEEP
};

