/* IRX — the reward engine of the representative network, as rules and nothing
   else: no database, no clock (the time is passed in), no network, so every
   number can be computed again and checked.

   The owner's policy, unchanged, and the only rates in this file:
   - a buyer introduced by a representative: 15% of the IRX commission actually
     collected, net of what is not IRX's income;
   - a supplier introduced by a representative: 15% of the same net commission;
   - one representative who introduced both sides: the two together at most 25% —
     the same cap applies whether one representative introduced both or two
     introduced one side each, so the cap is on the total and not on a share;
   - a service provider introduced by a representative: 10 to 15% of the divisible
     net service income, at the rate IRX recorded for that provider;
   - a reward is payable only after the qualifying income is collected and the
     owner has approved it. Estimated, confirmed and payable are three states and
     never one;
   - attribution is protected for 180 days from the date IRX approved the
     introduction. Income collected after it earns no reward, and nothing is
     erased by it: the company, the product, the deal and its history stay;
   - the basis is never the whole invoice of a service and never the value of a
     deal: it is the net income IRX keeps;
   - no representative is paid by a buyer, a supplier or a service provider: this
     file computes what IRX pays, and there is no other path;
   - a record registered by AI or by the manager earns no representative
     commission, and one introduction is registered once and never twice.

   Integer arithmetic in the currency's minor unit, as in server/costing.js: a
   percentage is basis points (1500 = 15%), every division rounds down, and the
   remainder of a capped total is given out one minor unit at a time so the shares
   add up to the whole exactly. */

/* The ten thousand that a basis point is: 1500 of these is 15%. */
const WHOLE = 10000;
const DAY = 24 * 60 * 60 * 1000;

const POLICY = {
  buyerBp: 1500,
  supplierBp: 1500,
  combinedBp: 2500,
  serviceMinBp: 1000,
  serviceMaxBp: 1500,
  protectionDays: 180
};

const STATES = ["estimated", "confirmed", "payable"];

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 120);
}

function whole(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/* What IRX keeps of a collection: the commission actually collected, less the
   documented deductions — tax, refunds, chargebacks, amounts that only passed
   through to a third party, and anything else the owner names. A deduction that
   is more than what was collected is refused, never read as a negative reward. */
function net(income) {
  const body = income && typeof income === "object" ? income : {};
  const collected = whole(body.collected);
  if (collected === null) {
    return { ok: false, why: "the collected amount is an integer in the currency's minor unit" };
  }
  const parts = ["tax", "refunds", "chargebacks", "passThrough", "other"];
  let taken = 0;
  for (const key of parts) {
    const value = body[key] === undefined || body[key] === null ? 0 : whole(body[key]);
    if (value === null) return { ok: false, why: "the deduction " + key + " is an integer, 0 or more" };
    taken += value;
  }
  if (taken > collected) {
    return { ok: false, why: "the deductions are more than what was collected" };
  }
  return { ok: true, collected: collected, taken: taken, minor: collected - taken,
    currency: clean(body.currency, 3).toUpperCase() };
}

/* The date the protection of an introduction ends: 180 days after IRX approved
   it. The date is the one the owner approved, never the day the case was opened. */
function protectedUntil(approvedAt) {
  const at = Number(approvedAt) || 0;
  if (!at) return 0;
  return at + POLICY.protectionDays * DAY;
}

/* Is this income still attributable? An introduction approved by IRX protects the
   attribution for 180 days; income collected after that is not rewarded, and
   nothing of the company, the product, the deal or its history is erased. */
function attributable(approvedAt, at) {
  const from = Number(approvedAt) || 0;
  const when = Number(at) || 0;
  if (!from) return { ok: false, why: "the date IRX approved the introduction is needed" };
  if (!when) return { ok: false, why: "the date the income was collected is needed" };
  if (when < from) {
    return { ok: false, why: "the income was collected before the introduction was approved" };
  }
  const until = protectedUntil(from);
  if (when > until) {
    return { ok: false, expired: true, until: until,
      why: "the attribution is protected for 180 days from its approval; " +
        "the income was collected after it" };
  }
  return { ok: true, until: until };
}

/* A share of a total in basis points, rounded down once. */
function share(totalMinor, bp) {
  return Number((BigInt(totalMinor) * BigInt(bp)) / BigInt(WHOLE));
}

/* Split a total in proportion to rates, rounded down once per share, with the
   minor units left over given out one at a time so the parts add up to the whole
   exactly and nothing is invented or lost. */
function split(totalMinor, rates) {
  const wholeBp = rates.reduce(function (sum, one) { return sum + one; }, 0);
  if (!wholeBp) return rates.map(function () { return 0; });
  const parts = rates.map(function (bp) {
    return Number((BigInt(totalMinor) * BigInt(bp)) / BigInt(wholeBp));
  });
  let given = parts.reduce(function (sum, one) { return sum + one; }, 0);
  let left = totalMinor - given;
  for (let i = 0; left > 0 && i < parts.length; i += 1) {
    parts[i] += 1;
    left -= 1;
  }
  return parts;
}

/* The reward for one collected income, with its attribution and its state.

   `income.kind` is `commission` (what IRX keeps of a deal) or `service` (what
   IRX keeps of a service). `income.actual` is true only when the money really
   was received; `ownerApproved` is the owner's own approval of the payment.
   `seen` is the list of income ids already rewarded: the same income twice is
   the one reward, not two. */
function reward(input) {
  const body = input && typeof input === "object" ? input : {};
  const income = body.income && typeof body.income === "object" ? body.income : {};
  const id = clean(income.id, 80);
  if (!id) return { ok: false, why: "a reward needs the income's own id" };

  const seen = Array.isArray(body.seen) ? body.seen : [];
  if (seen.indexOf(id) !== -1) {
    return { ok: true, repeated: true, state: "already rewarded", rewards: [], total: 0,
      payable: false };
  }

  const base = net(income);
  if (!base.ok) return base;
  const kind = clean(income.kind, 20) || "commission";
  if (kind !== "commission" && kind !== "service") {
    return { ok: false, why: "the income is a commission or a service income" };
  }

  const attributions = Array.isArray(body.attributions) ? body.attributions : [];
  if (!attributions.length) return { ok: false, why: "a reward needs the introduction it is for" };
  const at = Number(income.at) || 0;

  const rewards = [];
  /* The introductions of one income: the owner's policy bars a commission for a
     record AI or the manager registered, and the same introduction twice is one
     registration, never two rewards. */
  const registered = {};
  for (const one of attributions) {
    const row = one && typeof one === "object" ? one : {};
    const repId = clean(row.repId, 80);
    const side = clean(row.side, 20);
    if (!repId) return { ok: false, why: "an introduction names the representative" };
    const registeredBy = clean(row.registeredBy || row.source || row.by, 40).toLowerCase();
    if (registeredBy === "ai" || registeredBy === "manager" || registeredBy === "manual") {
      return { ok: false, blocked: true,
        why: registeredBy === "manual"
          ? "a record entered by hand earns no representative commission: it is no AI discovery and no introduction"
          : "a record registered by " + registeredBy + " earns no representative commission" };
    }
    /* The company the introduction is for (OD-18): when the attribution names
       one, the central registry hands the company record, and a company AI or
       the manager registered earns no representative commission either. An
       attribution that names a company nobody checked is refused. */
    const partyId = clean(row.partyId, 80);
    if (partyId) {
      if (!Array.isArray(body.registry)) {
        return { ok: false, blocked: true,
          why: "the company of this attribution is not checked against the registry: " + partyId };
      }
      const company = body.registry.filter(function (one) {
        return one && clean(one.id, 80) === partyId;
      })[0];
      if (!company) {
        return { ok: false, blocked: true,
          why: "the attribution names a company not in the registry: " + partyId };
      }
      const first = clean(company.registeredBy, 40).toLowerCase();
      if (first === "ai" || first === "manager" || first === "manual") {
        return { ok: false, blocked: true,
          why: first === "manual"
            ? "the company " + partyId + " was entered by hand: a representative earns no introduction commission for it"
            : "the company " + partyId + " was registered by " + first +
              ": a representative earns no introduction commission for it" };
      }
    }
    const key = repId + "|" + side;
    if (registered[key]) {
      return { ok: false, duplicate: true,
        why: "this representative's " + side + " introduction is registered twice" };
    }
    registered[key] = true;
    if (row.evidenced !== true) {
      return { ok: false, why: "an introduction needs its evidence before a reward" };
    }
    const inside = attributable(row.approvedAt, at);
    if (!inside.ok) {
      return { ok: false, expired: Boolean(inside.expired), until: inside.until || 0,
        why: inside.why };
    }
    if (kind === "commission") {
      if (side !== "buyer" && side !== "supplier") {
        return { ok: false, why: "a commission reward is a buyer or a supplier introduction" };
      }
      rewards.push({ repId: repId, side: side, bp: POLICY[side + "Bp"],
        partyId: partyId });
    } else {
      if (side !== "service") {
        return { ok: false, why: "a service reward is a service-provider introduction" };
      }
      /* The 10 to 15 % are shown as a suggested rate and nothing more: the final
         amount and terms of each collaboration are agreed with the owner, and the
         agreed amount is recorded after the negotiation and the owner's approval.
         No share is computed here from a rate, and no second formula is made. */
      const suggestedBp = whole(body.serviceRateBp);
      if (suggestedBp !== null &&
          (suggestedBp < POLICY.serviceMinBp || suggestedBp > POLICY.serviceMaxBp)) {
        return { ok: false, why: "the suggested service rate is 10 to 15% of the divisible net income" };
      }
      if (base.minor === 0) return { ok: false, why: "there is no net income to divide" };
      const agreed = whole(row.agreedMinor !== undefined ? row.agreedMinor : body.agreedMinor);
      if (agreed === null || agreed <= 0) {
        return { ok: false, negotiable: true,
          why: "the amount of a service reward is agreed with the owner and recorded " +
            "after the negotiation" };
      }
      rewards.push({ repId: repId, side: side, bp: suggestedBp || 0, agreed: agreed,
        partyId: partyId });
    }
  }

  const wanted = rewards.reduce(function (sum, one) { return sum + one.bp; }, 0);
  let capped = false;
  if (kind === "commission" && wanted > POLICY.combinedBp) {
    /* The cap is on the total: 25% of the net income, divided between the
       rewards in the proportion of their own rates. */
    capped = true;
    const ceiling = share(base.minor, POLICY.combinedBp);
    const values = split(ceiling, rewards.map(function (one) { return one.bp; }));
    rewards.forEach(function (one, index) {
      one.minor = values[index];
      one.capped = true;
    });
  } else {
    rewards.forEach(function (one) {
      one.minor = one.agreed !== undefined ? one.agreed : share(base.minor, one.bp);
    });
  }
  const total = rewards.reduce(function (sum, one) { return sum + one.minor; }, 0);

  /* The three states: an estimate until the money is collected, a confirmed
     reward until the owner approves it, and a payable one only when both. */
  const actual = income.actual === true;
  const approved = body.ownerApproved === true;
  const state = !actual ? "estimated" : (approved ? "payable" : "confirmed");

  return {
    ok: true,
    id: id,
    kind: kind,
    state: state,
    payable: state === "payable",
    currency: base.currency,
    net: base.minor,
    capped: capped,
    capBp: POLICY.combinedBp,
    /* A service collaboration's 10 to 15 % is a suggested rate only; the final
       amount and terms are agreed with the owner for each collaboration. */
    suggested: kind === "service"
      ? { minBp: POLICY.serviceMinBp, maxBp: POLICY.serviceMaxBp,
        note: "a suggested rate; the final amount is agreed with the owner" }
      : null,
    rewards: rewards.map(function (one) {
      return { repId: one.repId, side: one.side, bp: one.bp, minor: one.minor,
        capped: Boolean(one.capped), agreed: one.agreed !== undefined,
        partyId: one.partyId || "" };
    }),
    total: total,
    protectionDays: POLICY.protectionDays
  };
}

module.exports = {
  POLICY: POLICY,
  STATES: STATES,
  net: net,
  attributable: attributable,
  protectedUntil: protectedUntil,
  share: share,
  split: split,
  reward: reward
};
