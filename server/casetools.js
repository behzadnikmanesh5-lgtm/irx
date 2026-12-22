/* IRX — the tools of one case, in one place: search, match, translate and
   contract, all bound to the same caseId and to nothing else.

   Where it lives: one function per tool in this file over the records the store
   hands it (the cases of the document, the company registry, the published
   catalogue and the contract room); nothing is invented and no tool chooses a
   supplier, a price or a party.

   What is enforced here, not in a page:
   - every call names its case: a missing caseId is refused with 400 and a case
     that is not in the records with 404;
   - the Scope is the case's own: a role that reads every row may open the tools
     on any case, any other account only on a case its own account owns
     (server/scope.js `mine`), and another account's case is refused with 403;
   - search reads the words in the company registry and the published catalogue
     and names each hit with its score - it searches, never chooses;
   - match is the one matching engine (server/matching.js): the ranked
     candidates with their written reasons, never a choice;
   - translate is the free phrase glossary of server/meetings.js (fa and en) and
     never claims a full automatic translation or a paid service;
   - contract prepares one draft contract on the case for the supplier named by
     the caller, or the one supplier the case holds (never a choice between
     several), with the latest offer of that supplier on the case as the default
     amount and currency; the contract room itself checks and writes it;
   - every run leaves its line in the Audit trail with the tool, the case and
     the account that ran it (action `case.tool`, source `tools`). */

const rbac = require("./rbac.js");
const scope = require("./scope.js");
const matching = require("./matching.js");
const meetings = require("./meetings.js");

const TOOLS = ["search", "match", "translate", "contract"];
const LANG = ["fa", "en"];
const KEEP = 20;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function round2(value) {
  const n = Number(value);
  return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/* Who may make a draft contract: the same rule as the contract room's writer
   (server/contracts.js): a role that writes a document, or a seller that opened
   a case of its own. */
function writer(who) {
  const role = who && who.role;
  if (rbac.allows(role, "doc:write")) return true;
  return rbac.allows(role, "records:write") && rbac.allows(role, "records:own");
}

/* The case the tools open on: it is named by its caseId, it is in the records,
   and the caller may read it - the account that owns it or a role that reads
   every row (the one rule of server/scope.js). */
function caseOf(body, who) {
  const caseId = text(body && body.caseId, 80);
  if (!caseId) return { ok: false, status: 400, error: "the tools open on a case: caseId" };
  const rows = Array.isArray(body && body.requests) ? body.requests : [];
  const record = rows.filter(function (one) { return one && one.id === caseId; })[0] || null;
  if (!record) return { ok: false, status: 404, error: "unknown case: " + caseId };
  if (!scope.mine(who, "requests", record)) {
    return { ok: false, status: 403, permission: "records:own",
      error: "this case belongs to another account" };
  }
  return { ok: true, caseId: caseId, record: record };
}

function summary(record) {
  if (!record) return null;
  return { id: record.id, code: record.code || "", product: record.product || "",
    qty: record.qty === undefined ? "" : record.qty, unit: record.unit || "",
    currency: record.currency || "", path: record.path || "",
    status: record.status || "", createdAt: Number(record.createdAt) || 0 };
}

function entry(tool, record, who, after, note) {
  return { action: "case.tool", recordTable: "requests", recordId: record.id,
    requestId: record.id, source: "tools",
    actor: text(who && who.id, 80) || "owner",
    role: text(who && who.role, 40) || "owner",
    after: Object.assign({ tool: tool, caseId: record.id }, after || {}),
    note: text(note, 300) };
}

/* The one environment: the case it opens on, the four tools it holds and what
   this account may do with them. Opening reads and writes nothing. */
function open(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const found = caseOf(body, who);
  if (!found.ok) return found;
  const full = rbac.allows(who && who.role, "records:all");
  return { ok: true, caseId: found.caseId, case: summary(found.record),
    tools: TOOLS.slice(), scope: full ? "all" : "own",
    may: { search: true, match: true, translate: true, contract: writer(who) },
    note: "the tools of one case in one place: search, match, translate and contract; " +
      "every call names its caseId and is written in the Audit trail" };
}

/* One run names its tool; a word outside the four is refused, never guessed. */
function run(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const tool = text(body.tool || body.action, 20).toLowerCase();
  if (TOOLS.indexOf(tool) === -1) {
    return { ok: false, status: 400, error: "the tool is one of: " + TOOLS.join(", ") };
  }
  if (tool === "search") return search(body, who);
  if (tool === "match") return match(body, who);
  if (tool === "translate") return translate(body, who);
  return contract(body, who);
}

/* How much a name answers the words searched: the whole name when one contains
   the other, else the share of the searched words found in it. A word four
   letters or longer matches a word that begins with it, so "pistachio" finds
   "pistachios" as well; a shorter word is compared as it is. */
function overlap(query, name) {
  const wanted = matching.words(query);
  const offered = matching.words(name);
  if (!wanted.length || !offered.length) return 0;
  const one = wanted.join(" ");
  const two = offered.join(" ");
  if (one.indexOf(two) !== -1 || two.indexOf(one) !== -1) return 1;
  let shared = 0;
  wanted.forEach(function (word) {
    const hit = offered.some(function (other) {
      if (word === other) return true;
      const short = word.length < other.length ? word : other;
      return short.length >= 4 && (word.indexOf(other) === 0 || other.indexOf(word) === 0);
    });
    if (hit) shared += 1;
  });
  return shared / wanted.length;
}

/* Search: the words are read in the company registry (the suppliers' products
   and names) and in the published catalogue, and each hit carries its score.
   It searches and never chooses, and it reads no private contact. */
function search(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const found = caseOf(body, who);
  if (!found.ok) return found;
  const record = found.record;
  const query = text(body.q || body.query || record.product, 120);
  if (!matching.words(query).length) {
    return { ok: false, status: 400, error: "a search needs its words" };
  }
  const scoreOf = function (name) { return round2(overlap(query, name)); };
  const hits = [];
  const companies = Array.isArray(body.parties) ? body.parties : [];
  companies.forEach(function (one) {
    if (!one || typeof one !== "object") return;
    if (one.kind && one.kind !== "supplier") return;
    const company = text(one.company || one.name, 160);
    if (!company) return;
    let best = scoreOf(company);
    const products = Array.isArray(one.products) ? one.products : [];
    products.forEach(function (product) {
      const name = text(product && product.name, 160);
      if (!name) return;
      const score = scoreOf(name);
      if (score > best) best = score;
    });
    if (best < 0.5) return;
    hits.push({ kind: "supplier", supplierId: text(one.id, 80), company: company,
      country: text(one.country, 2).toUpperCase(), status: text(one.status, 20),
      score: best });
  });
  const catalogue = Array.isArray(body.catalogue) ? body.catalogue : [];
  catalogue.forEach(function (one) {
    const name = text(one, 120);
    if (!name) return;
    const score = scoreOf(name);
    if (score < 0.5) return;
    hits.push({ kind: "product", name: name, score: score });
  });
  hits.sort(function (left, right) {
    if (right.score !== left.score) return right.score - left.score;
    const one = String(left.company || left.name || "");
    const two = String(right.company || right.name || "");
    return one < two ? -1 : (one > two ? 1 : 0);
  });
  const kept = hits.slice(0, KEEP);
  const audit = [entry("search", record, who, { query: query, hits: kept.length },
    "search on the case " + found.caseId + ": " + kept.length + " hit(s)")];
  return { ok: true, tool: "search", caseId: found.caseId, query: query,
    hits: kept, note: "a search of the company registry and the published catalogue, " +
      "never a choice", audit: audit };
}

/* Match: the one matching engine (server/matching.js) read for this case: the
   ranked candidates with their written reasons, never a choice. */
function match(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const found = caseOf(body, who);
  if (!found.ok) return found;
  const record = found.record;
  const candidates = matching.rank(record, Array.isArray(body.parties) ? body.parties : []);
  const audit = [entry("match", record, who, { candidates: candidates.length },
    "match on the case " + found.caseId + ": " + candidates.length + " candidate(s)")];
  return { ok: true, tool: "match", caseId: found.caseId,
    request: { id: record.id, product: record.product || "",
      qty: record.qty === undefined ? "" : record.qty,
      destCountry: record.destCountry || record.destination || "" },
    candidates: candidates, note: "a reading of the records, never a choice",
    audit: audit };
}

/* Translate: the free phrase glossary of server/meetings.js (fa and en). The
   text is the caller's, or the case's message, or its product when the case
   names no message. The limits of the glossary are said in its own note. */
function translate(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const found = caseOf(body, who);
  if (!found.ok) return found;
  const record = found.record;
  const source = text(body.text || record.buyerMessage || record.product, 2000);
  if (!source) {
    return { ok: false, status: 400, error: "a translation needs its text" };
  }
  const from = text(body.from, 5).toLowerCase() || "fa";
  const to = text(body.to, 5).toLowerCase() || "en";
  if (LANG.indexOf(from) === -1 || LANG.indexOf(to) === -1) {
    return { ok: false, status: 400, error: "the languages are fa and en" };
  }
  const said = meetings.translate({ from: from, to: to, text: source });
  if (!said || said.ok !== true) {
    return { ok: false, status: 400,
      error: (said && said.error) || "the text was not translated" };
  }
  const audit = [entry("translate", record, who, { from: from, to: to,
    terms: said.terms, method: said.method },
    "translate on the case " + found.caseId + ": " + from + " to " + to +
      " (" + said.terms + " term(s))")];
  return { ok: true, tool: "translate", caseId: found.caseId, from: from, to: to,
    input: source, translated: said.text, method: said.method, terms: said.terms,
    note: said.note, audit: audit };
}

/* Contract: one draft is prepared for this case and its supplier. The supplier
   is the one the caller names, or the one supplier the case holds; a case with
   none is refused, and a case with several names them rather than choosing. The
   default amount and currency are the latest offer of that supplier on the
   case: a number the records hold, never an invented one. */
function contract(input, who) {
  const body = input && typeof input === "object" ? input : {};
  const found = caseOf(body, who);
  if (!found.ok) return found;
  const record = found.record;
  if (!writer(who)) {
    return { ok: false, status: 403, permission: "doc:write",
      error: "a contract is written by a role that may write a document" };
  }
  const active = (Array.isArray(record.suppliers) ? record.suppliers : [])
    .filter(function (one) { return one && one.id && one.status !== "removed"; });
  let supplierId = text(body.supplierId, 80);
  if (!supplierId) {
    if (active.length === 1) supplierId = text(active[0].id, 80);
    else if (!active.length) {
      return { ok: false, status: 400, error: "a contract names the supplier on its case" };
    } else {
      return { ok: false, status: 400, error: "this case names " + active.length +
        " suppliers: name the supplierId of the contract" };
    }
  }
  /* The offers of this supplier on this case: the document's own offers list
     (one row per offer, each naming its case), or the offers an older record
     carries beside it; the latest by its day gives the default amount. */
  const listed = Array.isArray(body.offers) ? body.offers
    : (Array.isArray(record.offers) ? record.offers : []);
  const offers = listed.filter(function (one) {
    if (!one || one.supplierId !== supplierId) return false;
    return one.requestId === undefined ||
      String(one.requestId || "") === String(record.id);
  }).sort(function (left, right) {
    return (Number(right.at || right.updatedAt) || 0) -
      (Number(left.at || left.updatedAt) || 0);
  });
  const latest = body.amount === undefined && offers.length ? offers[0] : null;
  const amount = body.amount !== undefined ? body.amount : (latest ? latest.price : undefined);
  const currency = text(body.currency, 8).toUpperCase() ||
    (latest ? text(latest.currency, 8).toUpperCase() : "");
  const code = text(record.code, 40) || text(record.id, 80);
  const title = text(body.title, 160) ||
    ("Contract — " + code + " " + text(record.product, 120)).trim();
  if (title.length < 2) {
    return { ok: false, status: 400, error: "a contract needs its title" };
  }
  const prepared = { requestId: found.caseId, supplierId: supplierId, title: title,
    amount: amount, currency: currency, dealId: text(body.dealId, 80),
    kind: text(body.kind, 20) || "contract" };
  const audit = [entry("contract", record, who, { supplierId: supplierId,
    title: title, amount: amount === undefined ? null : amount, currency: currency },
    "contract on the case " + found.caseId + " for the supplier " + supplierId)];
  return { ok: true, tool: "contract", caseId: found.caseId, contract: prepared,
    note: "a draft contract is made on the case; the supplier is the one named " +
      "(or the one the case holds), and the default amount is that supplier's " +
      "latest offer on the case", audit: audit };
}

module.exports = {
  TOOLS: TOOLS,
  LANG: LANG,
  KEEP: KEEP,
  overlap: overlap,
  writer: writer,
  summary: summary,
  open: open,
  run: run,
  search: search,
  match: match,
  translate: translate,
  contract: contract
};
