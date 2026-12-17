/* IRX — the AI usage ledger, as rules: one row per model call with its cost in
   micro-USD (an integer, one millionth of a dollar), and the ceiling that refuses
   the next call once the period is spent. Pure: no database, no network, the time
   is passed in, so every number can be computed again and checked.

   The ceiling fails closed: with no budget set, a call is refused rather than
   allowed to spend without limit. The owner sets the budget; a caller never
   raises it. Nothing here calls a model — server/ai.js does, and this file is the
   record it is meant to write into. */

const MICROS = 1000000;
const DAY = 24 * 60 * 60 * 1000;

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 120);
}

function whole(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/* What a call cost: tokens times the price of a thousand tokens, in micro-USD.
   A thousand tokens at $0.003 is 3000 micros ($0.003). */
function costMicros(tokens, pricePer1k) {
  const t = whole(tokens);
  const price = Number(pricePer1k);
  if (t === null || !isFinite(price) || price < 0) return null;
  return Math.round(t * price * 1000);
}

/* One row of the ledger: the model, the task, who asked, the tokens and the cost.
   A row without its model or without a cost is refused, never stored as zero. */
function row(input, at) {
  const body = input && typeof input === "object" ? input : {};
  const model = clean(body.model, 40);
  if (!model) return { ok: false, why: "a usage row names its model" };
  const tokens = whole(body.tokens);
  if (tokens === null) return { ok: false, why: "the tokens are an integer, 0 or more" };
  const micros = body.usdMicros !== undefined && body.usdMicros !== null
    ? whole(body.usdMicros) : costMicros(tokens, body.pricePer1k);
  if (micros === null) {
    return { ok: false, why: "the cost is micro-USD, or tokens with a price per thousand" };
  }
  const when = Number(at) || Date.now();
  return { ok: true, row: {
    id: clean(body.id, 80) || "AIU-" + when.toString(36).toUpperCase(),
    at: when,
    model: model,
    task: clean(body.task, 40) || "assistant",
    actor: clean(body.actor, 80) || "owner",
    tokens: tokens,
    usdMicros: micros,
    note: clean(body.note, 160)
  } };
}

/* The rows of one period, newest first, and their total. */
function since(entries, at, periodMs) {
  const when = Number(at) || Date.now();
  const span = Number(periodMs) > 0 ? Number(periodMs) : DAY;
  return (Array.isArray(entries) ? entries : []).filter(function (one) {
    return one && Number(one.at || 0) >= when - span && Number(one.at || 0) <= when;
  });
}

function totals(entries) {
  let calls = 0;
  let tokens = 0;
  let usdMicros = 0;
  (Array.isArray(entries) ? entries : []).forEach(function (one) {
    if (!one) return;
    calls += 1;
    tokens += Number(one.tokens) || 0;
    usdMicros += Number(one.usdMicros) || 0;
  });
  return { calls: calls, tokens: tokens, usdMicros: usdMicros };
}

/* May one more call be made? The ceiling is on the period (a day unless another
   span is given). No budget means no call; a call that would pass the ceiling is
   refused with what has been spent and what is left. */
function allowed(entries, options) {
  const body = options && typeof options === "object" ? options : {};
  const budget = whole(body.budgetMicros);
  if (budget === null || budget <= 0) {
    return { ok: false, budget: 0, spent: 0,
      why: "no ceiling is set: the AI spends nothing until the owner sets one" };
  }
  const at = Number(body.at) || Date.now();
  const periodMs = Number(body.periodMs) > 0 ? Number(body.periodMs) : DAY;
  const sum = totals(since(entries, at, periodMs));
  const estimate = whole(body.estimateMicros) || 0;
  if (sum.usdMicros >= budget) {
    return { ok: false, spent: sum.usdMicros, budget: budget, left: 0,
      why: "the ceiling of the period is reached" };
  }
  if (sum.usdMicros + estimate > budget) {
    return { ok: false, spent: sum.usdMicros, budget: budget, left: budget - sum.usdMicros,
      why: "this call would pass the ceiling of the period" };
  }
  return { ok: true, spent: sum.usdMicros, budget: budget,
    left: budget - sum.usdMicros - estimate };
}

module.exports = { MICROS: MICROS, DAY: DAY, costMicros: costMicros, row: row,
  since: since, totals: totals, allowed: allowed };
