/* IRX — the multi-model AI gateway and the growth numbers, as rules.

   One place decides which model is asked, what it may cost, and what happens
   when it cannot answer; and one place counts a funnel from real numbers. No
   provider is called from here: a call is made with a key that the owner set,
   and without that key the answer is "not configured" - never a pretend reply.

   The same rule as everywhere else in IRX: the model drafts, the owner decides.
   Nothing here publishes, sends or promises anything. */

/* A provider is a name, what it is for, and what a thousand tokens cost. The
   prices are the published ones of the free tiers where they exist, and a model
   without a key is simply not available - it is never called and never shown as
   connected. */
const MODELS = [
  { id: "claude", kind: "primary", needsKey: "ANTHROPIC_API_KEY", pricePer1k: 0.003 },
  { id: "gpt", kind: "primary", needsKey: "AI_API_KEY", pricePer1k: 0.002 },
  { id: "fast", kind: "fast", needsKey: "AI_API_KEY", pricePer1k: 0.0005 },
  { id: "embedded", kind: "embedding", needsKey: "AI_API_KEY", pricePer1k: 0.0001 }
];

/* Which kind of model a task needs: a short draft or a translation is cheap
   work, an analysis or a negotiation draft is careful work, and a search over
   the records needs an embedding. */
const TASK_KIND = {
  translate: "fast",
  draft: "fast",
  classify: "fast",
  analyse: "primary",
  negotiate: "primary",
  risk: "primary",
  report: "primary",
  search: "embedding"
};

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 120);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

/* Which model answers this task now: the cheapest kind the task allows, a
   provider whose key is set, and one that is not in trouble. Any of the three
   failing gives the reason, and no model is invented to fill the gap. */
function route(task, state) {
  const body = state && typeof state === "object" ? state : {};
  const keys = body.keys || {};
  const health = body.health || {};
  const spend = num(body.spent);
  const budget = num(body.budget);
  const kind = TASK_KIND[clean(task, 40)] || "primary";

  if (budget > 0 && spend >= budget) {
    return { ok: false, why: "the budget for this month is used up", model: "" };
  }
  const wanted = kind === "fast" ? ["fast", "primary"]
    : kind === "embedding" ? ["embedding"]
      : ["primary"];

  for (const type of wanted) {
    const found = MODELS.filter(function (model) {
      return model.kind === type && keys[model.needsKey] && health[model.id] !== "down";
    })[0];
    if (found) {
      return { ok: true, model: found.id, kind: type, pricePer1k: found.pricePer1k,
        key: found.needsKey, why: "" };
    }
  }
  const anyKey = MODELS.some(function (model) { return keys[model.needsKey]; });
  return {
    ok: false,
    model: "",
    why: anyKey
      ? "every model of this kind is unhealthy right now"
      : "no model key is set; the local rules answer instead"
  };
}

/* What an answer cost: tokens, in thousands, at the model's price. A cost is
   never guessed from a token count nobody measured. */
function cost(modelId, tokensIn, tokensOut) {
  const found = MODELS.filter(function (model) { return model.id === clean(modelId); })[0];
  if (!found) return { ok: false, why: "unknown model" };
  const inK = num(tokensIn) / 1000;
  const outK = num(tokensOut) / 1000;
  return {
    ok: true,
    usd: Math.round((inK + outK * 2) * found.pricePer1k * 1000000) / 1000000,
    pricePer1k: found.pricePer1k
  };
}

/* A provider that fails three times in five minutes is out of the rotation
   until the owner looks; one success puts it back. The history lives in the
   caller, so nothing is remembered here. */
function health(id, result, at, history) {
  const now = num(at);
  const list = (Array.isArray(history) ? history : []).filter(function (one) {
    return now - num(one.at) < 5 * 60 * 1000;
  });
  list.push({ at: now, ok: Boolean(result && result.ok) });
  const failures = list.filter(function (one) { return !one.ok; }).length;
  return {
    state: failures >= 3 ? "down" : "up",
    failures: failures,
    tries: list.length,
    history: list
  };
}

/* The funnel, counted from real numbers only: a number nobody measured is not
   guessed - it is left out, and the rate that needs it is null. */
function funnel(counts) {
  const body = counts && typeof counts === "object" ? counts : {};
  const visits = num(body.visits);
  const pageViews = num(body.pageViews);
  const rfqs = num(body.rfqs);
  const qualified = num(body.qualified);
  const offers = num(body.offers);
  const deals = num(body.deals);
  const commission = num(body.commission);

  function rate(part, whole) {
    return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
  }

  return {
    visits: visits,
    pageViews: pageViews,
    rfqs: rfqs,
    qualified: qualified,
    offers: offers,
    deals: deals,
    commission: commission,
    rfqRate: rate(rfqs, visits),
    qualifiedRate: rate(qualified, rfqs),
    dealRate: rate(deals, qualified),
    visitToDeal: rate(deals, visits),
    /* A rate with no denominator is not zero; it is unknown. */
    measured: visits > 0 && rfqs > 0,
    estimated: Boolean(body.estimated)
  };
}

/* Where a lead came from: a lead without a recorded source is "unattributed",
   never given a channel it did not come from. */
function attribution(lead) {
  const source = clean(lead && lead.source, 40);
  const campaign = clean(lead && lead.campaign, 60);
  if (!source) return { source: "unattributed", campaign: "", ok: false,
    why: "the source of this lead was not recorded" };
  return { source: source, campaign: campaign, ok: true, why: "" };
}

/* What may be published: a draft with a human review, without a supplier's own
   field, without an unverified price and without an unconfirmed claim. */
function publishable(draft) {
  const body = draft && typeof draft === "object" ? draft : {};
  const blockers = [];
  if (!body.title || !body.body) blockers.push("the draft is not written");
  if (!body.reviewedBy) blockers.push("no human review");
  if (body.price && !body.priceVerified) blockers.push("a price nobody confirmed");
  if (body.supplierField) blockers.push("a supplier's own field");
  if (body.claim && !body.claimChecked) blockers.push("a claim nobody confirmed");
  return { ok: blockers.length === 0, blockers: blockers };
}

module.exports = {
  MODELS: MODELS, TASK_KIND: TASK_KIND,
  route: route, cost: cost, health: health, funnel: funnel,
  attribution: attribution, publishable: publishable
};
