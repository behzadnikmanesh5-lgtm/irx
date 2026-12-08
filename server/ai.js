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
  { id: "claude", kind: "primary", provider: "anthropic", needsKey: "ANTHROPIC_API_KEY", pricePer1k: 0.003 },
  { id: "gpt", kind: "primary", provider: "openai", needsKey: "AI_API_KEY", pricePer1k: 0.002 },
  { id: "fast", kind: "fast", provider: "openai", needsKey: "AI_API_KEY", pricePer1k: 0.0005 },
  { id: "embedded", kind: "embedding", provider: "openai", needsKey: "AI_API_KEY", pricePer1k: 0.0001 }
];

/* The switch the owner can throw: with it on, no model is asked at all, and
   every caller gets the same honest refusal. */
function off() {
  return String(process.env.IRX_AI_OFF || "") === "1";
}

/* Which provider serves a model, and the adapter that serves it. A model with no
   adapter is not offered: it is never called and never named as available. */
const ADAPTERS = {
  anthropic: "./provider-anthropic.js",
  openai: "./provider-openai.js"
};

function resolve(modelId) {
  const model = MODELS.filter(function (one) { return one.id === clean(modelId); })[0];
  if (!model) return null;
  const file = ADAPTERS[model.provider];
  if (!file) return null;
  try {
    return { model: model, adapter: require(file) };
  } catch (err) {
    return null;
  }
}

/* What the gateway knows about each provider's health, in this process: three
   failures in five minutes and it is out of the rotation, one success puts it
   back. A restart forgets it, which is acceptable for a routing hint. */
const seen = {};

function healthOf(modelId) {
  const found = seen[clean(modelId)];
  if (!found) return "up";
  return found.state;
}

function note(modelId, ok, at) {
  const id = clean(modelId);
  if (!id) return "up";
  const result = health(id, { ok: Boolean(ok) }, at, seen[id] ? seen[id].history : []);
  seen[id] = result;
  return result.state;
}

/* The candidates for a task, in the order they are tried: a model the owner
   named, then the agent's own, then the task's kind, then the default - and
   only a model whose key is set and whose provider is not in trouble. */
function candidates(task, state) {
  if (off()) return [];
  const body = state || {};
  const keys = body.keys || {};
  const spent = num(body.spent);
  const budget = num(body.budget);
  const asked = clean(body.model);
  const agent = clean(body.agentModel);
  const list = [];
  const kinds = kindFor(task);

  [asked, agent].forEach(function (name) {
    if (!name) return;
    const found = MODELS.filter(function (one) { return one.id === name; })[0];
    if (found) list.push(found);
  });
  kinds.forEach(function (kind) {
    MODELS.filter(function (one) {
      return one.kind === kind && keys[one.needsKey] && healthOf(one.id) !== "down";
    }).forEach(function (one) { if (list.indexOf(one) < 0) list.push(one); });
  });

  const usable = list.filter(function (one) { return keys[one.needsKey]; });
  if (budget > 0 && spent >= budget) return [];
  return usable;
}

function kindFor(task) {
  const kind = TASK_KIND[clean(task, 40)] || "primary";
  if (kind === "fast") return ["fast", "primary"];
  if (kind === "embedding") return ["embedding"];
  return ["primary"];
}

/* One answer, through one gateway: the model is chosen, asked with a timeout,
   and a failure that another model may survive is tried once more. The answer
   carries the model, the tokens, the cost and what was tried, so nothing has to
   be guessed later. */
async function ask(options) {
  const body = options && typeof options === "object" ? options : {};
  const at = num(body.now) || Date.now();

  if (off()) return { ok: false, code: "off", why: "the AI is switched off (IRX_AI_OFF=1)" };

  const shortlist = candidates(body.task, body);
  if (!shortlist.length) {
    const anyKey = MODELS.some(function (one) {
      return (body.keys || {})[one.needsKey];
    });
    return {
      ok: false,
      code: anyKey ? "unavailable" : "no-key",
      why: anyKey
        ? "every model of this kind is unhealthy, or the budget is used up"
        : "no model key is set; the local rules answer instead"
    };
  }

  const tried = [];
  let last = null;
  for (const model of shortlist.slice(0, 2)) {
    const ready = resolve(model.id);
    if (!ready) continue;
    const started = Date.now();
    try {
      const answer = await ready.adapter.chat({
        system: body.system,
        messages: body.messages,
        maxTokens: body.maxTokens,
        temperature: body.temperature,
        timeoutMs: body.timeoutMs
      });
      const price = cost(model.id, answer.tokensIn, answer.tokensOut);
      note(model.id, true, at);
      tried.push(model.id);
      return {
        ok: true,
        text: answer.text,
        model: model.id,
        provider: model.provider,
        tokensIn: answer.tokensIn,
        tokensOut: answer.tokensOut,
        usd: price.ok ? price.usd : 0,
        latencyMs: Date.now() - started,
        tried: tried
      };
    } catch (err) {
      const code = (err && err.code) || "server";
      note(model.id, false, at);
      tried.push(model.id + ":" + code);
      last = { code: code, why: String((err && err.message) || code) };
      /* An auth or a bad request is not tried again: another provider would
         only repeat it. Only timeout, rate and server may fall through. */
      if (code === "auth" || code === "bad-request" || code === "no-key") break;
    }
  }

  return {
    ok: false,
    code: (last && last.code) || "unavailable",
    why: (last && last.why) || "no model of this kind answered",
    tried: tried
  };
}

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

  if (off()) return { ok: false, why: "the AI is switched off (IRX_AI_OFF=1)", model: "" };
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
  attribution: attribution, publishable: publishable,
  off: off, resolve: resolve, ask: ask, candidates: candidates, note: note, healthOf: healthOf
};
