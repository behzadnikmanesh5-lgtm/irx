/* IRX — structured payment terms and a cheque, one rule for a case and an offer.
   A method is one of cash, cheque, letter of credit or instalment; a date is
   YYYY-MM-DD; a cheque names its number and its bank; a letter of credit names
   its bank; an instalment names the date of its first payment and how many
   there are. Nothing here moves money, clears a cheque or defines a law: it
   keeps the terms the two sides wrote, and the free text stays beside them. No
   dependency, no database, no clock. */

const METHODS = ["cash", "cheque", "lc", "instalment"];
const MAX_INSTALMENTS = 120;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function day(value) {
  const raw = text(value, 10);
  if (!raw) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const parsed = new Date(raw + "T00:00:00Z");
  if (isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10) === raw ? raw : "";
}

/* A payment described by a page or an action, or nothing at all: a case or an
   offer with a free text term and no structured one is unchanged. A method
   outside the list, a date that is not a day, or a cheque without its number
   or its bank is refused with the reason. */
function parse(input) {
  if (input === undefined || input === null || input === "") {
    return { ok: true, payment: null };
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "the payment terms are an object: method, dueDate, chequeNo, bank" };
  }
  const method = text(input.method, 20).toLowerCase();
  if (METHODS.indexOf(method) === -1) {
    return { ok: false, error: "the payment method is one of: " + METHODS.join(", ") };
  }
  const rawDate = text(input.dueDate, 40);
  const dueDate = day(rawDate);
  if (rawDate && !dueDate) {
    return { ok: false, error: "the payment due date is YYYY-MM-DD" };
  }
  const chequeNo = text(input.chequeNo, 40);
  const bank = text(input.bank, 120);
  if (method === "cheque") {
    if (!dueDate) return { ok: false, error: "a cheque names its due date" };
    if (!chequeNo) return { ok: false, error: "a cheque names its number" };
    if (!bank) return { ok: false, error: "a cheque names its bank" };
  }
  if (method === "lc" && !bank) {
    return { ok: false, error: "a letter of credit names its bank" };
  }
  if (method === "instalment" && !dueDate) {
    return { ok: false, error: "an instalment names the date of its first payment" };
  }
  const given = input.count === undefined || input.count === null || input.count === "";
  const count = given ? null : Number(input.count);
  if (!given && (!Number.isInteger(count) || count < 1 || count > MAX_INSTALMENTS)) {
    return { ok: false,
      error: "the instalments are a whole number from 1 to " + MAX_INSTALMENTS };
  }
  return { ok: true, payment: { method: method, dueDate: dueDate, chequeNo: chequeNo,
    bank: bank, count: count, note: text(input.note, 200) } };
}

function view(payment) {
  if (!payment || typeof payment !== "object") return null;
  if (METHODS.indexOf(text(payment.method, 20)) === -1) return null;
  return { method: text(payment.method, 20), dueDate: day(payment.dueDate),
    chequeNo: text(payment.chequeNo, 40), bank: text(payment.bank, 120),
    count: Number.isInteger(payment.count) ? payment.count : null,
    note: text(payment.note, 200) };
}

/* The one short line the free text term carries when the caller sent the
   structured terms alone: a page and an offer show the same words. */
function line(payment) {
  const one = view(payment);
  if (!one) return "";
  const parts = [one.method];
  if (one.dueDate) parts.push("due " + one.dueDate);
  if (one.chequeNo) parts.push("cheque " + one.chequeNo);
  if (one.bank) parts.push(one.bank);
  if (one.count) parts.push(one.count + " instalments");
  if (one.note) parts.push(one.note);
  return parts.join(", ").slice(0, 120);
}

module.exports = { METHODS: METHODS, MAX_INSTALMENTS: MAX_INSTALMENTS,
  day: day, parse: parse, view: view, line: line };
