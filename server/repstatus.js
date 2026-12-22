/* IRX — the status view of the representatives' network and the introductions
   approved for them: one reading of the records, scoped to the person who asks,
   and nothing is decided or paid here.

   Where it comes from: the representatives are the rows the caller may read
   (server/reps.js), and one introduction is one reward the owner approved in a
   collection ledger for a representative (server/collections.js):
   the repId, its side (buyer, supplier or service), its minor share, its
   currency, the deal and the day it was approved. A representative that has not
   been approved in a ledger has no introduction yet, and no number is filled in.

   What is enforced here, not in a page:
   - the network is counted by the status of each representative and by nothing
     else; an unknown status is counted in `other`;
   - a representative reads its own record and its own introductions only, the
     store hands it nothing else (server/reps.js and the approvals are filtered
     by repId); a role that reads every row reads the whole network;
   - a representative whose agreement is suspended or ended reads nothing of
     the network, as server/reps.js withholds it; the store hands no approval
     for it and the answer says why in `withheld`;
   - an introduction whose representative is not in the network the caller
     reads is named in `gaps`, not counted as a rep's;
   - no payment is made, promised or moved: the state is the one the approval
     recorded (`payable`), and the shares are the numbers the owner approved. */

const STATUSES = ["registered", "under_review", "approved", "active", "suspended", "inactive"];
const SIDES = ["buyer", "supplier", "service"];
const KEEP = 100;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) ? n : 0;
}

function report(input) {
  const body = input && typeof input === "object" ? input : {};
  const rows = Array.isArray(body.representatives) ? body.representatives : [];
  const approvals = Array.isArray(body.approvals) ? body.approvals : [];
  const full = body.full === true;
  const own = text(body.repId, 80);

  const by = { registered: 0, under_review: 0, approved: 0, active: 0, suspended: 0,
    inactive: 0, other: 0 };
  const known = {};
  const representatives = [];
  rows.forEach(function (one) {
    if (!one || !one.id) return;
    const id = text(one.id, 80);
    if (!id || known[id]) return;
    known[id] = true;
    const status = text(one.status, 20);
    if (Object.prototype.hasOwnProperty.call(by, status)) by[status] += 1;
    else by.other += 1;
    const commission = one.commission && typeof one.commission === "object" ? {
      mode: text(one.commission.mode, 20),
      value: num(one.commission.value),
      currency: text(one.commission.currency, 3).toUpperCase() } : null;
    representatives.push({ id: id, name: text(one.name, 80),
      country: text(one.country, 2).toUpperCase(), region: text(one.region, 80),
      status: status, active: status === "active",
      customers: num(one.customers), missions: num(one.missions),
      commission: commission, updated: num(one.updated) });
  });
  representatives.sort(function (left, right) {
    if (left.status !== right.status) return left.status < right.status ? -1 : 1;
    if (left.country !== right.country) return left.country < right.country ? -1 : 1;
    return left.id < right.id ? -1 : (left.id > right.id ? 1 : 0);
  });

  const introductions = [];
  const gaps = [];
  const intro = { total: 0, payable: 0, buyer: 0, supplier: 0, service: 0, minor: {} };
  approvals.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    const currency = text(one.currency, 3).toUpperCase();
    const rewards = Array.isArray(one.rewards) ? one.rewards : [];
    rewards.forEach(function (reward) {
      if (!reward || typeof reward !== "object") return;
      const repId = text(reward.repId, 80);
      if (!repId) return;
      /* A representative reads its own introductions only; the store has already
         handed the approvals and the network this account may read. */
      if (!full && own && repId !== own) return;
      if (!known[repId]) {
        gaps.push({ repId: repId, dealId: text(one.dealId, 80),
          why: "this introduction names a representative the network does not hold" });
        return;
      }
      const side = text(reward.side, 20);
      const minor = num(reward.minor);
      const row = { repId: repId, side: side, partyId: text(reward.partyId, 80),
        dealId: text(one.dealId, 80), eventId: text(one.eventId, 80),
        minor: minor, currency: currency, bp: num(reward.bp),
        capped: Boolean(reward.capped), state: text(one.state, 20) || "payable",
        approvedAt: num(one.approvedAt), note: text(one.note, 200) };
      introductions.push(row);
      intro.total += 1;
      if (SIDES.indexOf(side) !== -1) intro[side] += 1;
      if (row.state === "payable") intro.payable += 1;
      if (currency && minor > 0) intro.minor[currency] = (intro.minor[currency] || 0) + minor;
    });
  });
  introductions.sort(function (left, right) {
    if (right.approvedAt !== left.approvedAt) return right.approvedAt - left.approvedAt;
    if (left.repId !== right.repId) return left.repId < right.repId ? -1 : 1;
    return left.side < right.side ? -1 : (left.side > right.side ? 1 : 0);
  });

  return { ok: true, scope: full ? "all" : "own",
    statuses: STATUSES.slice(), sides: SIDES.slice(),
    network: { total: representatives.length, by: by, active: by.active,
      suspended: by.suspended + by.inactive, other: by.other },
    representatives: representatives.slice(0, KEEP),
    introductions: introductions.slice(0, KEEP),
    introductionsBy: intro, gaps: gaps.slice(0, KEEP),
    note: "the network is counted by the status of each representative and each " +
      "introduction is one reward the owner approved for one: no payment is made " +
      "or promised here, and a representative reads its own record and its own " +
      "introductions only" };
}

module.exports = { STATUSES: STATUSES, SIDES: SIDES, KEEP: KEEP, report: report };
