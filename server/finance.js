/* IRX — the periodic finance summary: a reading of the money records for one
   period, from one day to another, and nothing else. It is never a payment,
   never a statement and never a change: the ledgers (server/collections.js),
   the invoice register (server/invoices.js) and the commission payments
   (server/payments.js) are read as they are, and the totals are added here in
   one place, by currency, so two currencies are never added together.

   What is enforced here, not in a page:
   - a period is two days, YYYY-MM-DD, the first not after the last and one
     year at most; a day that is not a day is refused;
   - the summary is read by a role that may read the money (`cost:read`); no
     other role reaches it;
   - `received`, `refunds`, `chargebacks`, `tax` and `passThrough` are the
     collection events dated inside the period, exactly as the ledger counts
     them; `net` is what IRX kept from those events;
   - `outstanding` is what the ledgers with an event in the period still owe
     as a whole, and it is named so: it is not a figure of the period;
   - `invoiced` is the non-void commission invoices whose issue (or, when not
     issued, their draft) falls in the period; `paidOut` is the commission
     payments whose deposit date falls in the period. */

const collections = require("./collections.js");
const invoices = require("./invoices.js");
const payments = require("./payments.js");
const rbac = require("./rbac.js");

const DAY_MS = 24 * 3600 * 1000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function dayOf(value) {
  const raw = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const parsed = new Date(raw + "T00:00:00Z");
  if (isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10) === raw ? raw : "";
}

/* The day of a moment, in UTC, so a period and an event are compared on the
   same clock in every mode. */
function dayAt(ms) {
  const at = Number(ms);
  if (!isFinite(at) || at <= 0) return "";
  return new Date(at).toISOString().slice(0, 10);
}

function blank(currency) {
  return { currency: currency, received: 0, refunds: 0, chargebacks: 0, tax: 0,
    passThrough: 0, net: 0, outstanding: 0, invoiced: 0, paidOut: 0,
    events: 0, ledgers: 0, invoices: 0, payouts: 0 };
}

function bucket(map, currency) {
  const key = text(currency, 3).toUpperCase() || "???";
  if (!map[key]) map[key] = blank(key);
  return map[key];
}

async function summary(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the money of the period" };
  }
  const toRaw = body.to === undefined || body.to === null || body.to === "" ? "" : body.to;
  let to = toRaw ? dayOf(toRaw) : new Date().toISOString().slice(0, 10);
  if (!to) return { ok: false, status: 400, error: "the period ends on a day: to (YYYY-MM-DD)" };
  let from = "";
  if (body.from === undefined || body.from === null || body.from === "") {
    from = new Date(new Date(to + "T00:00:00Z").getTime() - DEFAULT_DAYS * DAY_MS)
      .toISOString().slice(0, 10);
  } else {
    from = dayOf(body.from);
    if (!from) return { ok: false, status: 400, error: "the period starts on a day: from (YYYY-MM-DD)" };
  }
  const span = Math.round((new Date(to + "T00:00:00Z").getTime() -
    new Date(from + "T00:00:00Z").getTime()) / DAY_MS);
  if (span < 0) {
    return { ok: false, status: 400, error: "the period starts after it ends: from is after to" };
  }
  if (span > MAX_DAYS) {
    return { ok: false, status: 400,
      error: "the period is at most " + MAX_DAYS + " days: name a shorter one" };
  }

  const inside = function (ms) {
    const day = dayAt(ms);
    return Boolean(day) && day >= from && day <= to;
  };
  const map = {};
  const ledgers = await collections.every();
  let eventCount = 0;
  let ledgerCount = 0;
  for (const record of ledgers) {
    const events = Array.isArray(record && record.events) ? record.events : [];
    let active = false;
    for (const one of events) {
      if (!inside(one && one.at)) continue;
      const row = bucket(map, record.currency);
      active = true;
      eventCount += 1;
      row.events += 1;
      if (one.kind === "collection") {
        row.received += Number(one.amount) || 0;
        row.tax += Number(one.tax) || 0;
        row.passThrough += Number(one.passThrough) || 0;
      } else if (one.kind === "refund") {
        row.refunds += Number(one.amount) || 0;
      } else if (one.kind === "chargeback") {
        row.chargebacks += Number(one.amount) || 0;
      }
    }
    if (!active) continue;
    /* The outstanding is what the ledger still owes as a whole today: it is
       named so, and it is not a figure of the period. */
    const row = bucket(map, record.currency);
    const sum = collections.totals(record);
    row.ledgers += 1;
    row.outstanding += Number(sum.outstanding) || 0;
    ledgerCount += 1;
  }

  const bills = await invoices.every();
  let billCount = 0;
  for (const bill of bills) {
    if (!bill || bill.status === "void") continue;
    const at = Number(bill.issuedAt) || Number(bill.created) || 0;
    if (!inside(at)) continue;
    const row = bucket(map, bill.currency);
    billCount += 1;
    row.invoices += 1;
    row.invoiced += Number(bill.amount) || 0;
  }

  const paid = await payments.every();
  let payoutCount = 0;
  for (const one of paid) {
    if (!one) continue;
    const at = Number(one.paidAt) || Number(one.at) || 0;
    if (!inside(at)) continue;
    const row = bucket(map, one.currency);
    payoutCount += 1;
    row.payouts += 1;
    row.paidOut += Number(one.amount) || 0;
  }

  const rows = Object.keys(map).sort().map(function (currency) {
    const row = map[currency];
    row.net = row.received - row.tax - row.refunds - row.chargebacks - row.passThrough;
    return row;
  });

  return { ok: true, storage: collections.mode() === "postgres" ? "postgres" : "memory",
    from: from, to: to, days: span + 1,
    currencies: rows,
    counts: { ledgers: ledgerCount, events: eventCount, invoices: billCount,
      payouts: payoutCount },
    note: "a reading of the ledgers, the invoices and the commission payments for " +
      "the period: nothing is paid and no record is changed; outstanding is what the " +
      "ledgers active in the period still owe as a whole today" };
}

module.exports = { DAY_MS: DAY_MS, DEFAULT_DAYS: DEFAULT_DAYS, MAX_DAYS: MAX_DAYS,
  dayOf: dayOf, dayAt: dayAt, summary: summary };
