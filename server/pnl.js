/* IRX — the profit and loss statement of the company for one period, and the
   liabilities that stand beside it: one reading that joins the four registers IRX
   already keeps, and adds nothing of its own.

   The registers it reads, and nothing else:
   - the collection ledgers (server/collections.js): the money actually collected,
     the tax, the refunds, the chargebacks and what only passed through;
   - the commission invoices (server/invoices.js): what was invoiced, what each
     invoice still owes, and the cheques still pending on it;
   - the representative payments (server/payments.js): the shares the company
     really deposited, and the shares it still owes;
   - the owner's reward approvals (server/collections.js): the bonuses approved
     for a collected income;
   - the operating cost register (server/expenses.js): what running IRX costs.

   The arithmetic, in the currency's minor unit, and never across two currencies:
   net income = collected − tax − refunds − chargebacks − pass-through, the same
   figure the periodic summary reports; net profit = net income − the approved
   representative rewards of the period − the approved operating costs of the
   period; the owner's share is that remainder, and no percentage is applied to
   it. The 25 % / 30 % question of the reward cap is a cap on a representative's
   reward and is not a share of profit, so it is not read here and nothing is
   invented in its place.

   The period is two days and one year at most, exactly as the periodic summary
   reads it: this file takes the period the summary already validated rather than
   writing a second rule for it. Liabilities are never a figure of the period:
   they are what stands as a whole on the day the statement is read, and they are
   named so. */

const collections = require("./collections.js");
const invoices = require("./invoices.js");
const payments = require("./payments.js");
const expenses = require("./expenses.js");
const finance = require("./finance.js");
const rbac = require("./rbac.js");

const KEEP = 100;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function dayAt(ms) {
  const at = Number(ms);
  if (!isFinite(at) || at <= 0) return "";
  return new Date(at).toISOString().slice(0, 10);
}

function inside(day, from, to) {
  return Boolean(day) && day >= from && day <= to;
}

function money(map, currency) {
  const key = text(currency, 3).toUpperCase() || "???";
  if (!map[key]) {
    map[key] = { currency: key, collected: 0, tax: 0, refunds: 0, chargebacks: 0,
      passThrough: 0, deductions: 0, netIncome: 0, invoiced: 0, paidOut: 0,
      rewardsApproved: 0, rewardsPaid: 0, operating: 0, operatingPending: 0,
      operatingCount: 0, netProfit: 0, ownerShare: 0, byCategory: {} };
  }
  return map[key];
}

/* The liabilities of one currency, kept apart from the statement's own shape: a
   liability is never an income, and a page that read a zero here as a collected
   figure would be reading a number this file did not mean. */
function owed(map, currency) {
  const key = text(currency, 3).toUpperCase() || "???";
  if (!map[key]) {
    map[key] = { currency: key, cheques: 0, chequeCount: 0, payables: 0,
      payableCount: 0, receivables: 0, receivableCount: 0, incoming: 0,
      outgoing: 0, net: 0 };
  }
  return map[key];
}

/* The statement: the period's income, the period's costs and rewards, and the
   remainder that is the owner's, by currency. A role without `cost:read` reads
   none of it. */
async function statement(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "cost:read")) {
    return { ok: false, status: 403, permission: "cost:read",
      error: "this role may not read the profit and loss of the company" };
  }
  /* The period is the summary's own: it is validated once, in one place, and a
     day that is not a day is refused there with the reason. */
  const base = await finance.summary({ from: body.from, to: body.to }, actor);
  if (!base.ok) return base;
  const from = base.from;
  const to = base.to;

  const map = {};
  (base.currencies || []).forEach(function (one) {
    const row = money(map, one.currency);
    row.collected = Number(one.received) || 0;
    row.tax = Number(one.tax) || 0;
    row.refunds = Number(one.refunds) || 0;
    row.chargebacks = Number(one.chargebacks) || 0;
    row.passThrough = Number(one.passThrough) || 0;
    row.deductions = row.tax + row.refunds + row.chargebacks + row.passThrough;
    row.netIncome = Number(one.net) || 0;
    row.invoiced = Number(one.invoiced) || 0;
    row.paidOut = Number(one.paidOut) || 0;
  });

  /* The rewards the owner approved in the period: a bonus written in the period
     is a cost of the period, whether or not it is deposited yet. */
  let rewardCount = 0;
  const approvals = await collections.allApprovals();
  for (const approval of approvals) {
    if (!approval) continue;
    const day = dayAt(approval.approvedAt);
    if (!inside(day, from, to)) continue;
    const row = money(map, approval.currency);
    row.rewardsApproved += Number(approval.total) || 0;
    rewardCount += 1;
  }
  /* And what was really deposited in the period, which is the same figure the
     periodic summary calls paid out: the two are compared, never added. */
  const paidRows = await payments.every();
  for (const one of paidRows) {
    if (!one) continue;
    if (!inside(dayAt(Number(one.paidAt) || Number(one.at)), from, to)) continue;
    money(map, one.currency).rewardsPaid += Number(one.amount) || 0;
  }

  /* The operating costs of the period: an approved entry counts, a recorded one
     is waiting for its approval and is named apart, and a rejected one counts in
     nothing (server/expenses.js's own totals). */
  const costRows = await expenses.every();
  const inPeriod = costRows.filter(function (one) {
    return one && one.status !== "rejected" && inside(text(one.date, 10), from, to);
  });
  const summed = expenses.totals(inPeriod, { from: from, to: to });
  (summed.currencies || []).forEach(function (one) {
    const row = money(map, one.currency);
    row.operating += Number(one.approved) || 0;
    row.operatingPending += Number(one.pending) || 0;
    row.operatingCount += Number(one.approvedCount) || 0;
    Object.keys(one.byCategory || {}).forEach(function (category) {
      row.byCategory[category] = (row.byCategory[category] || 0) + Number(one.byCategory[category]);
    });
  });

  const currencies = Object.keys(map).sort().map(function (key) {
    const row = map[key];
    row.netProfit = row.netIncome - row.rewardsApproved - row.operating;
    row.ownerShare = row.netProfit;
    return row;
  });

  const bills = await invoices.every();

  return { ok: true, storage: base.storage, from: from, to: to, days: base.days,
    currencies: currencies,
    formula: "net profit = net income collected - the representative rewards approved " +
      "in the period - the approved operating costs of the period; the owner's share " +
      "is that remainder, and no percentage is applied to it",
    counts: { ledgers: base.counts.ledgers, events: base.counts.events,
      invoices: base.counts.invoices, payouts: base.counts.payouts,
      rewards: rewardCount, expenses: inPeriod.length },
    liabilities: liabilitiesOf(bills, approvals, paidRows),
    note: "a reading of the collection ledgers, the commission invoices, the " +
      "representative payments, the owner's reward approvals and the operating " +
      "costs for the period: nothing is paid and no record is changed, and two " +
      "currencies are never added together" };
}

/* What stands as a whole today, never a figure of the period:
   - a cheque still pending on an issued invoice holds the balance it will settle;
   - a reward the owner approved and the company has not deposited yet is owed;
   - the balance of an issued or a partly paid invoice is still to be collected.
   The three registers are handed in already read, so one statement reads each of
   them once. */
function liabilitiesOf(bills, approvals, paidRows) {
  const map = {};
  const cheques = [];
  const payables = [];
  for (const record of Array.isArray(bills) ? bills : []) {
    if (!record) continue;
    const one = invoices.view(record);
    if (!one) continue;
    const state = one.status;
    if (state === "issued" || state === "partially_paid") {
      const balance = Number(one.balance) || 0;
      if (balance > 0) {
        const row = owed(map, one.currency);
        row.receivables += balance;
        row.receivableCount += 1;
      }
    }
    (one.cheques || []).forEach(function (cheque) {
      if (!cheque || cheque.status !== "pending") return;
      const row = owed(map, one.currency);
      row.cheques += Number(cheque.amount) || 0;
      row.chequeCount += 1;
      if (cheques.length < KEEP) {
        cheques.push({ invoiceId: one.id, chequeId: cheque.id,
          chequeNo: cheque.chequeNo, bank: cheque.bank, dueDate: cheque.dueDate,
          amount: Number(cheque.amount) || 0, currency: one.currency });
      }
    });
  }
  for (const approval of Array.isArray(approvals) ? approvals : []) {
    if (!approval || !approval.dealId) continue;
    for (const share of approval.rewards || []) {
      if (!share || !share.repId || !(Number(share.minor) > 0)) continue;
      const paid = paidRows.filter(function (one) {
        return one && one.dealId === approval.dealId &&
          one.eventId === approval.eventId && one.repId === share.repId;
      })[0];
      if (paid) continue;
      const row = owed(map, approval.currency);
      row.payables += Number(share.minor);
      row.payableCount += 1;
      if (payables.length < KEEP) {
        payables.push({ repId: share.repId, dealId: approval.dealId,
          eventId: approval.eventId, amount: Number(share.minor) || 0,
          currency: approval.currency });
      }
    }
  }
  const currencies = Object.keys(map).sort().map(function (key) {
    const row = map[key];
    /* In is what is still to come in (a pending cheque and an unpaid balance),
       out is what IRX owes (an approved share not deposited yet). */
    row.incoming = row.cheques + row.receivables;
    row.outgoing = row.payables;
    row.net = row.incoming - row.outgoing;
    return row;
  });
  return { at: new Date().toISOString().slice(0, 10), currencies: currencies,
    cheques: cheques, payables: payables,
    note: "as a whole today, not a figure of the period: a pending cheque and an " +
      "unpaid balance are what is still to come in, and an approved reward the " +
      "company has not deposited yet is what IRX owes" };
}

/* The liabilities on their own, for a caller that wants them without a period:
   the same three registers, read once. */
async function liabilities() {
  const bills = await invoices.every();
  const approvals = await collections.allApprovals();
  const paidRows = await payments.every();
  return liabilitiesOf(bills, approvals, paidRows);
}

module.exports = { KEEP: KEEP, statement: statement, liabilities: liabilities };
