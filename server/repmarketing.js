/* IRX — the marketing of a representative: its own campaigns at its own cost,
   the local market it introduces and invites, and the public words of that
   invitation under an alias only.

   Where it lives: one JSON record per campaign under `irx:repcampaign:<id>` and
   one per local market invitation under `irx:repinvite:<id>` in the `meta`
   table, each written whole with its audit line in one transaction.

   What is enforced here, not in a page:
   - a campaign and its costs belong to one representative and are recorded by
     that representative's own account; a role that reads every row names the
     representative it records for, and only an active representative is given
     marketing (a suspended or ended one reads nothing and records nothing);
   - a cost is the representative's own money: a whole number of minor units,
     its currency, a real calendar day and a reference; nothing here is IRX's
     expense, nothing is paid or transferred, and two currencies are never
     added together;
   - the local market invitation names the representative's own country (its
     local market), the private company and its contact (company, contact,
     email, phone), a product and an alias; a representative invites its own
     local market only, and the campaign it names stays its own;
   - the public view is an allow-list: the alias, the country, the region, the
     product, the status and the day — never the company, its contact, an
     e-mail or a phone, the representative behind it, or the campaign title;
   - the alias is the only name shown: a way to reach anybody inside it is
     taken out, the company's own name is stripped from it, and an alias that
     says nothing else becomes a neutral local word. */

const crypto = require("crypto");
const db = require("./db.js");
const rbac = require("./rbac.js");
const reps = require("./reps.js");
const showcase = require("./showcase.js");
const reveal = require("./reveal.js");

const PREFIX = "irx:repcampaign:";
const INVITE_PREFIX = "irx:repinvite:";
const COUNTRIES = /^[A-Z]{2}$/;
const CHANNELS = ["event", "referral", "print", "social", "other"];
const KEEP_COSTS = 100;
const KEEP = 200;

let pool = null;
const campaigns = new Map();
const invites = new Map();

function mode() {
  return pool ? "postgres" : "memory";
}

function nowMs() {
  return Date.now();
}

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function whole(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/* A day is a real calendar day written YYYY-MM-DD, compared on the UTC clock in
   every mode. */
function dayOf(value) {
  const day = text(value, 10);
  if (!day) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const made = new Date(day + "T00:00:00.000Z");
  if (isNaN(made.getTime()) || made.toISOString().slice(0, 10) !== day) return "";
  return day;
}

function idOf(prefix) {
  return prefix + "-" + nowMs().toString(36).toUpperCase() + "-" +
    crypto.randomBytes(2).toString("hex").toUpperCase();
}

async function attach(connection) {
  pool = connection || null;
  campaigns.clear();
  invites.clear();
}

/* With a database both registers are read on every call, not kept as the one
   copy in this process: a record written by a second instance, or before a
   restart, is read back the same way. */
async function readMap(prefix, map) {
  try {
    const rows = await db.readMeta(pool, prefix);
    const next = new Map();
    rows.forEach(function (row) {
      try {
        const record = JSON.parse(row.value);
        if (record && record.id) next.set(record.id, record);
      } catch (err) { /* a value this file did not write is left alone */ }
    });
    map.clear();
    next.forEach(function (record, id) { map.set(id, record); });
  } catch (err) {
    console.error("[irx] the representative marketing could not be read:", err.message);
  }
}

async function load() {
  if (!pool) return;
  await readMap(PREFIX, campaigns);
  await readMap(INVITE_PREFIX, invites);
}

async function saveCampaign(record, audit) {
  campaigns.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

async function saveInvite(record, audit) {
  invites.set(record.id, record);
  if (pool) await db.writeMetaAudited(pool, INVITE_PREFIX + record.id, JSON.stringify(record), audit);
  return audit;
}

function entry(action, record, extra) {
  return Object.assign({ action: action, recordTable: "rep_campaigns",
    recordId: record.id, source: "marketing" }, extra || {});
}

function findCampaign(id) {
  return campaigns.get(String(id || "")) || null;
}

function findInvite(id) {
  return invites.get(String(id || "")) || null;
}

/* The campaign as its own representative and the owner read it: the cost is the
   representative's own money and the totals add up each currency on its own,
   never two currencies together. */
function viewCampaign(record) {
  if (!record) return null;
  const costs = Array.isArray(record.costs) ? record.costs : [];
  const map = {};
  costs.forEach(function (one) {
    const key = text(one.currency, 3).toUpperCase() || "???";
    if (!map[key]) map[key] = { currency: key, amount: 0, count: 0 };
    map[key].amount += Number(one.amount) || 0;
    map[key].count += 1;
  });
  return {
    id: record.id,
    repId: record.repId,
    title: record.title,
    channel: record.channel,
    country: record.country,
    region: record.region || "",
    product: record.product || "",
    note: record.note || "",
    status: record.status,
    borneBy: "representative",
    costs: costs.slice(0, KEEP_COSTS).map(function (one) {
      return { id: one.id, amount: one.amount, currency: one.currency, day: one.day,
        reference: one.reference || "", note: one.note || "", at: one.at, by: one.by };
    }),
    totals: Object.keys(map).sort().map(function (key) { return map[key]; }),
    costCount: costs.length,
    created: record.created,
    updated: record.updated,
    createdBy: record.createdBy || "",
    history: (record.history || []).slice(0, 20)
  };
}

/* The invitation as its representative and the owner read it: the private
   company and its contact are here, and the public view below is the one a
   visitor may see. */
function viewInvite(record) {
  if (!record) return null;
  return {
    id: record.id,
    repId: record.repId,
    campaignId: record.campaignId || "",
    alias: record.alias,
    country: record.country,
    region: record.region || "",
    product: record.product || "",
    company: record.company,
    contact: record.contact || "",
    email: record.email || "",
    phone: record.phone || "",
    note: record.note || "",
    status: record.status,
    at: record.at
  };
}

/* The public words of one local market invitation: the public rung of the one
   disclosure ladder (server/reveal.js) — the alias, the country, the region, the
   product, the state and the day, and no other field, so the local company, its
   contact, an e-mail, a phone, the representative behind it and the campaign
   title can never reach a public answer. The alias is the only name shown, and
   the public words carry no way to reach anybody directly. */
function publicView(record) {
  if (!record) return null;
  const out = reveal.project("invite", "public", record);
  out.alias = showcase.redact(out.alias || "");
  out.region = showcase.redact(out.region || "");
  out.product = showcase.redact(out.product || "");
  return out;
}

/* The invitation the representative may send: the alias and the local market
   alone, never a private contact of the company or of the representative. */
function messageFor(record) {
  const where = record.country + (record.region ? " (" + record.region + ")" : "");
  const lines = [
    "IRX — invitation to a local market partner",
    "",
    "Market: " + where,
    "Partner: " + record.alias,
    record.product ? "Product: " + record.product : "",
    "",
    "This invitation is introduced through IRX, the independent trade network.",
    "It is shown publicly under the alias \"" + record.alias + "\" only, with no direct contact."
  ];
  return lines.filter(function (one) { return one !== ""; }).join("\n");
}

/* Who is recording this marketing, and for which representative:
   - a role without `rep:read` records no representative's marketing;
   - a representative's own account records its own only: another repId it
     names in the query or the body is refused with 403 records:own, and an
     account not linked to a representative has none;
   - a role that reads every row names the representative it records for, an
     unknown one is 404, and only an active representative is given marketing;
   - a suspended or ended representative's account records nothing: its access
     to the network is ended (403). */
async function repScope(who, body) {
  await reps.load();
  if (!rbac.allows(who.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not record a representative's marketing" };
  }
  const broad = rbac.allows(who.role, "records:all");
  const asked = text(body && body.repId, 80);
  if (!broad) {
    if (!who.repId) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this account is not linked to a representative, so it has no marketing" };
    }
    if (asked && asked !== String(who.repId)) {
      return { ok: false, status: 403, permission: "records:own",
        error: "another representative's marketing is not yours to record" };
    }
  } else if (!asked) {
    return { ok: false, status: 400, error: "the marketing names its representative: repId" };
  }
  const id = broad ? asked : String(who.repId);
  const record = reps.find(id);
  if (!record) {
    if (broad) return { ok: false, status: 404, error: "unknown representative: " + id };
    return { ok: false, status: 403, permission: "records:own",
      error: "this account is not linked to a representative in the network" };
  }
  if (broad && record.status !== "active") {
    return { ok: false, error: "a representative that is " + record.status +
      " is given no marketing until it is active" };
  }
  if (!broad && ["suspended", "inactive"].indexOf(record.status) !== -1) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this representative is " + record.status +
        ": its access to the network is ended" };
  }
  return { ok: true, broad: broad, repId: id, rep: record };
}

/* A campaign of one representative: its own title, channel, market and
   product. The cost is the representative's own money, and nothing here is
   IRX's expense. The record and its audit line are written together. */
async function create(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const scoped = await repScope(actor, body);
  if (!scoped.ok) return scoped;
  const title = text(body.title, 160);
  if (title.length < 3) return { ok: false, error: "a campaign needs its title" };
  const channel = text(body.channel, 20).toLowerCase();
  if (!channel) {
    return { ok: false, error: "a campaign names its channel: " + CHANNELS.join(", ") };
  }
  if (CHANNELS.indexOf(channel) === -1) {
    return { ok: false, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const country = text(body.country, 80).toUpperCase();
  if (!COUNTRIES.test(country)) {
    return { ok: false, error: "the market is a country of two letters: TR, AE…" };
  }
  const region = text(body.region, 80);
  const product = text(body.product, 120);
  const note = text(body.note, 400);
  const at = nowMs();
  const by = text(actor.id, 80) || text(body.by, 80) || "owner";
  const record = {
    id: idOf("CMP"),
    repId: scoped.repId,
    title: title,
    channel: channel,
    country: country,
    region: region,
    product: product,
    note: note,
    status: "active",
    costs: [],
    created: at,
    createdBy: by,
    updated: at,
    history: [{ at: at, by: by, what: "created", note: title }]
  };
  const audit = [entry("marketing.create", record, {
    actor: by, role: text(actor.role, 20),
    after: { repId: scoped.repId, title: title, channel: channel, country: country },
    note: title })];
  await saveCampaign(record, audit);
  return { ok: true, campaign: viewCampaign(record), storage: mode(), audit: audit };
}

function sameCost(one, row) {
  return Number(one.amount) === Number(row.amount) &&
    text(one.currency, 3).toUpperCase() === row.currency &&
    text(one.day, 10) === row.day &&
    text(one.reference, 120).toLowerCase() === row.reference.toLowerCase();
}

/* One marketing cost of the representative on its own campaign: a whole number
   of minor units, its currency, a real calendar day and a reference. Two equal
   costs on one campaign are one cost, never counted twice, and nothing is paid
   or transferred. */
async function cost(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const scoped = await repScope(actor, body);
  if (!scoped.ok) return scoped;
  const campaignId = text(body.campaignId || body.id, 80);
  if (!campaignId) {
    return { ok: false, error: "name the campaign the cost belongs to: campaignId" };
  }
  const record = findCampaign(campaignId);
  if (!record) return { ok: false, status: 404, error: "unknown campaign: " + campaignId };
  if (record.repId !== scoped.repId) {
    return { ok: false, status: 403, permission: "records:own",
      error: "the campaign belongs to another representative" };
  }
  const amount = whole(body.amount);
  if (amount === null) {
    return { ok: false,
      error: "the amount is a whole number above zero in the currency's minor unit" };
  }
  const currency = text(body.currency, 3).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: "the cost needs its currency: three letters" };
  }
  const day = dayOf(body.day !== undefined ? body.day : body.date);
  if (!day) return { ok: false, error: "the day is a real date, YYYY-MM-DD" };
  const reference = text(body.reference || body.ref, 120);
  const note = text(body.note, 300);
  const at = nowMs();
  const by = text(actor.id, 80) || text(body.by, 80) || "owner";
  const row = { id: idOf("MC"), amount: amount, currency: currency, day: day,
    reference: reference, note: note, at: at, by: by };
  const costs = Array.isArray(record.costs) ? record.costs : [];
  const twin = costs.filter(function (one) { return sameCost(one, row); })[0];
  if (twin) {
    return { ok: false, duplicate: true,
      error: "this cost is already recorded (" + twin.id + ")" };
  }
  costs.unshift(row);
  record.costs = costs.slice(0, KEEP_COSTS);
  record.updated = at;
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, by: by, what: "cost",
    note: amount + " " + currency + " · " + day + (reference ? " · " + reference : "") });
  record.history = record.history.slice(0, 50);
  const audit = [entry("marketing.cost", record, {
    actor: by, role: text(actor.role, 20),
    after: { repId: record.repId, costId: row.id, amount: amount,
      currency: currency, day: day },
    note: reference || note || ("cost of the campaign " + record.id) })];
  await saveCampaign(record, audit);
  return { ok: true, campaign: viewCampaign(record), cost: row,
    storage: mode(), audit: audit };
}

/* The local market introduction and invitation: the representative's own
   country, the private company and its contact, a product and the alias the
   public sees. The invitation and its audit line are written together, and the
   answer returns the private invitation, the public view and the invitation
   words the representative may send. */
async function invite(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  const scoped = await repScope(actor, body);
  if (!scoped.ok) return scoped;
  const country = text(body.country, 80).toUpperCase();
  if (!COUNTRIES.test(country)) {
    return { ok: false, error: "the local market is a country of two letters: TR, AE…" };
  }
  if (country !== scoped.rep.country) {
    if (scoped.broad) {
      return { ok: false, error: "the local market is the representative's own country (" +
        scoped.rep.country + ")" };
    }
    return { ok: false, status: 403, permission: "records:own",
      error: "a representative invites its own local market only (" + scoped.rep.country + ")" };
  }
  const campaignId = text(body.campaignId, 80);
  if (campaignId) {
    const campaign = findCampaign(campaignId);
    if (!campaign) return { ok: false, status: 404, error: "unknown campaign: " + campaignId };
    if (campaign.repId !== scoped.repId) {
      if (scoped.broad) {
        return { ok: false, error: "the campaign belongs to another representative" };
      }
      return { ok: false, status: 403, permission: "records:own",
        error: "the campaign belongs to another representative" };
    }
  }
  const company = text(body.company, 160);
  if (company.length < 2) {
    return { ok: false, error: "the local company is required: company" };
  }
  const contact = text(body.contact !== undefined ? body.contact : body.contactName, 120);
  const email = text(body.email, 160).toLowerCase();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "the email is not a valid address" };
  }
  const phone = text(body.phone, 40);
  const region = showcase.redact(text(body.region, 80));
  const product = showcase.redact(text(body.product, 120));
  const note = text(body.note, 300);
  /* The alias is the only name the public sees: a way to reach anybody inside
     it is taken out, and the company's own name is stripped from it. Only the
     whole name of the company is cut out — the same name without its legal
     tail is not cut from the middle of a longer alias ("HTTP Local Partner"
     is not the company "HTTP Local Co"). An alias that is empty, or was only
     the company's name, becomes a neutral local word, so the public view
     never says more than the representative chose. */
  let alias = text(body.alias, 80);
  if (company.length >= 3) {
    const escaped = company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    alias = alias.replace(new RegExp(escaped, "gi"), " ");
  }
  alias = showcase.redact(alias).replace(/\s{2,}/g, " ").trim();
  if (alias.replace(/[^A-Za-z0-9\u0600-\u06FF]/g, "").length < 2) {
    alias = "Local company (" + country + ")";
  }
  const at = nowMs();
  const by = text(actor.id, 80) || text(body.by, 80) || "owner";
  const record = {
    id: idOf("RMI"),
    repId: scoped.repId,
    campaignId: campaignId,
    alias: alias,
    country: country,
    region: region,
    product: product,
    company: company,
    contact: contact,
    email: email,
    phone: phone,
    note: note,
    status: "invited",
    at: at,
    createdBy: by
  };
  const audit = [entry("marketing.invite", record, {
    recordTable: "rep_invites",
    actor: by, role: text(actor.role, 20),
    after: { repId: scoped.repId, country: country, alias: alias,
      campaignId: campaignId, status: "invited" },
    note: alias })];
  await saveInvite(record, audit);
  return { ok: true, invitation: viewInvite(record), public: publicView(record),
    text: messageFor(record), storage: mode(), audit: audit };
}

/* The campaigns and the local market invitations this caller may read:
   - a representative reads its own only, and another repId it names is refused
     with 403 records:own; an account not linked to a representative has none;
   - a representative whose agreement is suspended or ended reads nothing of the
     network: its answer is withheld and both lists are empty;
   - a role that reads every row reads all, and may narrow by a named repId,
     a country or a channel; a filter never widens what a caller may read. */
async function list(input, who) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const actor = who || body.who || {};
  if (!rbac.allows(actor.role, "rep:read")) {
    return { ok: false, status: 403, permission: "rep:read",
      error: "this role may not read a representative's marketing" };
  }
  const broad = rbac.allows(actor.role, "records:all");
  const asked = text(body.repId, 80);
  if (!broad) {
    if (!actor.repId) {
      return { ok: false, status: 403, permission: "records:own",
        error: "this account is not linked to a representative, so it has no marketing" };
    }
    if (asked && asked !== String(actor.repId)) {
      return { ok: false, status: 403, permission: "records:own",
        error: "another representative's marketing is not yours to read" };
    }
  }
  const id = broad ? asked : String(actor.repId);
  const country = text(body.country, 80).toUpperCase();
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400, error: "the country is two letters: TR, AE…" };
  }
  const channel = text(body.channel, 20).toLowerCase();
  if (channel && CHANNELS.indexOf(channel) === -1) {
    return { ok: false, status: 400, error: "the channel is one of: " + CHANNELS.join(", ") };
  }
  const filters = { repId: id, country: country, channel: channel };
  const empty = {
    ok: true, storage: mode(), scope: broad ? "all" : "own", repId: id,
    campaigns: [], invites: [],
    counts: { campaigns: 0, invites: 0 }, filters: filters
  };
  let withheld = null;
  if (!broad) {
    await reps.load();
    const record = reps.find(id);
    if (!record) return empty;
    if (["suspended", "inactive"].indexOf(record.status) !== -1) {
      withheld = [{ why: "this representative is " + record.status +
        ": its access to the network is ended" }];
      return Object.assign({}, empty, { withheld: withheld });
    }
  }
  let campaignRows = Array.from(campaigns.values());
  let inviteRows = Array.from(invites.values());
  if (id) {
    campaignRows = campaignRows.filter(function (one) { return one.repId === id; });
    inviteRows = inviteRows.filter(function (one) { return one.repId === id; });
  }
  if (country) {
    campaignRows = campaignRows.filter(function (one) { return one.country === country; });
    inviteRows = inviteRows.filter(function (one) { return one.country === country; });
  }
  if (channel) {
    campaignRows = campaignRows.filter(function (one) { return one.channel === channel; });
  }
  const newest = function (left, right) {
    if (Number(right.created || right.at) !== Number(left.created || left.at)) {
      return Number(right.created || right.at) - Number(left.created || left.at);
    }
    return left.id < right.id ? 1 : (left.id > right.id ? -1 : 0);
  };
  campaignRows.sort(newest);
  inviteRows.sort(newest);
  const out = Object.assign({}, empty, {
    campaigns: campaignRows.slice(0, KEEP).map(viewCampaign),
    invites: inviteRows.slice(0, KEEP).map(viewInvite),
    counts: { campaigns: campaignRows.length, invites: inviteRows.length }
  });
  if (withheld) out.withheld = withheld;
  return out;
}

/* The public list of the local market invitations: the alias, the country, the
   region, the product, the status and the day of each, and nothing else. A
   visitor narrows by a country of two letters (anything else is 400) and a
   product word; nothing here needs a session, and no private field of the
   company or the representative is ever read into the answer. */
async function publicRead(input) {
  await load();
  const body = input && typeof input === "object" ? input : {};
  const country = text(body.country, 80).toUpperCase();
  if (country && !COUNTRIES.test(country)) {
    return { ok: false, status: 400, error: "the country is two letters: TR, AE…" };
  }
  const product = text(body.product, 120).toLowerCase();
  const rows = Array.from(invites.values()).filter(function (one) {
    if (!one || one.status !== "invited") return false;
    if (country && one.country !== country) return false;
    if (product && String(one.product || "").toLowerCase().indexOf(product) === -1) return false;
    return true;
  }).sort(function (left, right) { return Number(right.at) - Number(left.at); });
  return { ok: true, storage: mode(), count: rows.length,
    filters: { country: country, product: product },
    items: rows.slice(0, KEEP).map(publicView) };
}

function forget() {
  campaigns.clear();
  invites.clear();
}

module.exports = {
  CHANNELS: CHANNELS,
  PREFIX: PREFIX,
  INVITE_PREFIX: INVITE_PREFIX,
  KEEP: KEEP,
  mode: mode,
  attach: attach,
  load: load,
  create: create,
  cost: cost,
  invite: invite,
  list: list,
  publicRead: publicRead,
  viewCampaign: viewCampaign,
  viewInvite: viewInvite,
  publicView: publicView,
  messageFor: messageFor,
  findCampaign: findCampaign,
  findInvite: findInvite,
  forget: forget
};
