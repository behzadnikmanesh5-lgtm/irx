/* IRX — the P1 rules, in one place: the fields every record carries, the
   duplicate check, and the score of a buyer. It runs in the browser (as
   `IRX_P1`) and in Node (for the self-test the build runs), so the same rule
   is tested once and used everywhere. No dependency, no cost. */
(function (root) {
  "use strict";

  /* The twenty stages a deal goes through, in the order it goes through them. */
  var STAGES = ["new_lead", "initial_contact", "initial_negotiation", "buyer_qualification",
    "rfq_confirmation", "supplier_sourcing", "supplier_quotation", "offer_evaluation",
    "offer_submitted", "final_negotiation", "terms_approved", "contract", "goods_preparation",
    "inspection", "logistics", "payment", "shipment", "delivery_confirmed", "commission",
    "completed"];

  /* A stage is named in both languages, so neither screen carries an English key. */
  var LABELS = {
    new_lead: ["New lead", "سرنخ جدید"], initial_contact: ["Initial contact", "تماس اولیه"],
    initial_negotiation: ["Initial negotiation", "مذاکره اولیه"],
    buyer_qualification: ["Buyer qualified", "احراز خریدار"],
    rfq_confirmation: ["RFQ confirmed", "تکمیل درخواست"],
    supplier_sourcing: ["Supplier sourcing", "جست‌وجوی تأمین‌کننده"],
    supplier_quotation: ["Supplier quotation", "پیشنهاد تأمین‌کننده"],
    offer_evaluation: ["Offers compared", "مقایسه پیشنهادها"],
    offer_submitted: ["Offer submitted", "ارائه پیشنهاد"],
    final_negotiation: ["Final negotiation", "مذاکره نهایی"],
    terms_approved: ["Terms approved", "تأیید شرایط"],
    contract: ["Contract & documents", "قرارداد و اسناد"],
    goods_preparation: ["Goods prepared", "آماده‌سازی کالا"],
    inspection: ["Inspected", "بازرسی"], logistics: ["Logistics arranged", "هماهنگی حمل"],
    payment: ["Paid & settled", "پرداخت و تسویه"], shipment: ["Shipped", "ارسال"],
    delivery_confirmed: ["Delivery confirmed", "تأیید تحویل"],
    commission: ["Commission received", "دریافت کمیسیون"],
    completed: ["Deal completed", "تکمیل معامله"]
  };

  /* The side states a deal can wait in; they are not steps of the road. */
  var STATUSES = ["waiting_for_response", "pending_approval", "follow_up_required",
    "on_hold", "issue_dispute", "cancelled", "lost", "completed"];

  /* A deal counts as qualified from the buyer's qualification on. */
  var CLOSE = STAGES.slice(3);

  /* Every record gets these once; an old backup that lacks them still loads. */
  function normalise(record, kind) {
    if (!record || typeof record !== "object") return record;
    if (!record.source) record.source = "sample";
    if (!record.sourceDate) record.sourceDate = "";
    if (typeof record.confidence !== "number") record.confidence = 0;
    if (record.confidence < 0) record.confidence = 0;
    if (record.confidence > 100) record.confidence = 100;
    if (!record.verifiedAt) record.verifiedAt = "";
    if (!record.type) record.type = "";
    if (!record.channel) record.channel = "";
    if (!record.lostReason) record.lostReason = "";
    if (!Array.isArray(record.history)) record.history = [];
    if (!Array.isArray(record.orders)) record.orders = [];
    if (kind === "buyer") {
      record.qualified = CLOSE.indexOf(record.stage) >= 0;
    }
    return record;
  }

  function all(list, kind) {
    (list || []).forEach(function (record) { normalise(record, kind); });
    return list || [];
  }

  /* "Nordhandel GmbH" and "Nordhandel" are the same company. */
  function key(value) {
    return String(value === null || value === undefined ? "" : value)
      .toLowerCase()
      .replace(/\b(ltd|limited|llc|gmbh|bv|sarl|sp|zoo|co|company|as|fze|inc)\b/g, " ")
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* The record that already exists, or null; an email matches at once, a name
     matches once the legal form is dropped. */
  function duplicate(list, values) {
    var company = key(values && (values.company || values.name));
    var email = String((values && values.email) || "").toLowerCase().trim();
    var list2 = list || [];
    for (var i = 0; i < list2.length; i += 1) {
      var record = list2[i] || {};
      if (email && String(record.email || "").toLowerCase().trim() === email) return record;
      if (company && key(record.company || record.name) === company) return record;
    }
    return null;
  }

  /* The score a buyer has, with the reasons it was given them: a verified
     record and a live negotiation count for more than a big stored value. */
  function score(record) {
    var points = 0;
    var why = [];
    if (record && record.verified) { points += 25; why.push("verified"); }
    var value = Number(record && record.value) || 0;
    if (value > 0) {
      points += Math.min(25, Math.round(value / 6000));
      why.push("value " + value);
    }
    var confidence = Number(record && record.confidence) || 0;
    if (confidence > 0) {
      points += Math.round(confidence * 0.2);
      why.push("confidence " + confidence);
    }
    var stage = record && record.stage;
    if (stage === "deal") { points += 25; why.push("deal"); }
    else if (stage === "negotiation") { points += 20; why.push("negotiation"); }
    else if (stage === "quoted") { points += 10; why.push("quoted"); }
    var days = Number(record && record.last);
    if (days >= 0 && days < 7 * 1440) { points += 5; why.push("recent contact"); }
    return { score: Math.max(0, Math.min(100, points)), why: why };
  }

  /* A stage change keeps its date and its reason. */
  function move(record, stage, note) {
    if (!record || record.stage === stage) return record;
    record.history = record.history || [];
    record.history.unshift({
      at: Date.now(), from: record.stage || "", to: stage, note: String(note || "")
    });
    record.stage = stage;
    record.qualified = CLOSE.indexOf(stage) >= 0;
    return record;
  }

  /* ---- the twenty stages of a deal, with a sealed history ----

     A deal moves forward one stage at a time; a side status is held apart from
     the stage; a lost deal keeps its reason; a terminal deal is not reopened
     without a reason; and every history entry is sealed with the one before it,
     so an edited history is found rather than trusted.

     The case (`IRX-REQ`, seventeen steps) is a different record: it is not a
     deal and these names are not its names. */

  /* Which stage comes after this one; empty at the end of the road. */
  function next(stage) {
    var at = STAGES.indexOf(stage);
    if (at < 0 || at === STAGES.length - 1) return "";
    return STAGES[at + 1];
  }

  /* The side states a deal can wait in, and the state that is closed. */
  var HELD = ["waiting_for_response", "pending_approval", "follow_up_required",
    "on_hold", "issue_dispute"];
  var CLOSED = ["lost", "cancelled", "completed"];

  /* The names a record was given before the road had its twenty stages: the five
     of the old flow, and the names of the buyer's own pipeline, with the stage
     each one stands on here. A record saved under one of them still opens on its
     step, so no record is stranded by the name it was written with. */
  var LEGACY = { lead: "new_lead", verified: "buyer_qualification",
    quoted: "offer_submitted", negotiation: "initial_negotiation",
    deal: "final_negotiation", matching: "supplier_sourcing", contract: "contract",
    inspection: "inspection", shipping: "shipment", closed: "completed" };

  /* The stage a record is on, on the road: its own name, or the road's name for
     an older one. A name that is neither stays unknown: an unknown stage is said
     to be unknown, never guessed and never rounded to the first step. */
  function onRoad(stage) {
    var name = String(stage === null || stage === undefined ? "" : stage);
    if (STAGES.indexOf(name) >= 0) return name;
    return LEGACY[name] || "";
  }

  function digest(text) {
    var hash = 5381;
    var value = String(text === null || text === undefined ? "" : text);
    for (var i = 0; i < value.length; i += 1) {
      hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
    }
    return (hash >>> 0).toString(16);
  }

  /* Every entry carries the seal of the one before it: a line added, removed or
     edited breaks the chain at its own entry, and `verify` says which one. */
  function seal(deal) {
    if (!deal) return deal;
    if (!Array.isArray(deal.history)) deal.history = [];
    var prev = "";
    for (var i = deal.history.length - 1; i >= 0; i -= 1) {
      var one = deal.history[i] || {};
      one.prev = prev;
      one.seal = digest([prev, one.at, one.from, one.to, one.note].join("|"));
      prev = one.seal;
    }
    deal.seal = prev;
    return deal;
  }

  function verify(deal) {
    if (!deal || !Array.isArray(deal.history)) return { ok: false, why: "no history" };
    var prev = "";
    for (var i = deal.history.length - 1; i >= 0; i -= 1) {
      var one = deal.history[i] || {};
      var want = digest([prev, one.at, one.from, one.to, one.note].join("|"));
      if (one.prev !== prev || one.seal !== want) {
        return { ok: false, at: i, why: "the history was changed at entry " + i };
      }
      prev = one.seal;
    }
    if (deal.seal !== prev) return { ok: false, why: "the history does not end where it was sealed" };
    return { ok: true, why: "" };
  }

  function note(deal, from, to, why) {
    deal.history = deal.history || [];
    deal.history.unshift({ at: Date.now(), from: from, to: to, note: String(why || "") });
  }

  /* One stage forward, and only one: on the last stage, or on a deal that is
     held or closed, the answer is a refusal with its reason. */
  function advance(deal, why) {
    if (!deal) return { ok: false, error: "no deal" };
    if (CLOSED.indexOf(deal.status) >= 0) {
      return { ok: false, error: "this deal is " + deal.status + " and does not move" };
    }
    if (deal.status && HELD.indexOf(deal.status) >= 0) {
      return { ok: false, error: "this deal waits in " + deal.status + "; resume it first" };
    }
    if (STAGES.indexOf(deal.stage) < 0) return { ok: false, error: "unknown stage" };
    var to = next(deal.stage);
    if (!to) return { ok: false, error: "the deal is on its last stage" };
    var from = deal.stage;
    deal.stage = to;
    deal.status = "";
    deal.qualified = CLOSE.indexOf(to) >= 0;
    note(deal, from, to, why);
    seal(deal);
    return { ok: true, stage: to, history: deal.history.length };
  }

  /* A side status needs its reason, and a deal already closed is not held. */
  function hold(deal, status, why) {
    if (!deal) return { ok: false, error: "no deal" };
    if (HELD.indexOf(status) < 0) return { ok: false, error: "unknown status" };
    if (CLOSED.indexOf(deal.status) >= 0) {
      return { ok: false, error: "this deal is " + deal.status };
    }
    if (!String(why || "").trim()) return { ok: false, error: "a status needs its reason" };
    var from = deal.status || deal.stage;
    deal.status = status;
    note(deal, from, status, why);
    seal(deal);
    return { ok: true, status: status };
  }

  /* Back to the road, with the reason it was held. */
  function resume(deal, why) {
    if (!deal) return { ok: false, error: "no deal" };
    if (!deal.status) return { ok: false, error: "the deal is already on its road" };
    if (CLOSED.indexOf(deal.status) >= 0) {
      return { ok: false, error: "a " + deal.status + " deal is reopened, not resumed" };
    }
    if (!String(why || "").trim()) return { ok: false, error: "a resume needs its reason" };
    var from = deal.status;
    deal.status = "";
    note(deal, from, deal.stage, why);
    seal(deal);
    return { ok: true, stage: deal.stage };
  }

  /* A lost deal keeps the reason it was lost for, and a deal is lost once. */
  function lose(deal, why) {
    if (!deal) return { ok: false, error: "no deal" };
    if (deal.status === "lost") return { ok: false, error: "this deal is already lost" };
    if (deal.status === "completed") return { ok: false, error: "a completed deal is not lost" };
    var reason = String(why || "").trim();
    if (!reason) return { ok: false, error: "a lost deal needs its reason" };
    var from = deal.status || deal.stage;
    deal.lostReason = reason;
    deal.status = "lost";
    note(deal, from, "lost", reason);
    seal(deal);
    return { ok: true, reason: reason };
  }

  /* A lost or cancelled deal is reopened with its reason; a completed deal is
     the end of the road and is not reopened here. */
  function reopen(deal, why) {
    if (!deal) return { ok: false, error: "no deal" };
    if (deal.status !== "lost" && deal.status !== "cancelled") {
      return { ok: false, error: "only a lost or cancelled deal is reopened" };
    }
    var reason = String(why || "").trim();
    if (!reason) return { ok: false, error: "a reopen needs its reason" };
    var from = deal.status;
    deal.status = "";
    deal.history = deal.history || [];
    note(deal, from, deal.stage, reason);
    seal(deal);
    return { ok: true, stage: deal.stage };
  }

  /* The English message for a buyer, in their own country and about the product
     they asked for, built from what the record already holds. */
  function message(record, product) {
    var where = record && record.country ? (record.country.en || record.country) : "";
    var name = (record && (record.contact || record.company)) || "Sir or Madam";
    var what = product || ((record && record.product) || "the goods");
    return "Dear " + name + ",\n\nThank you for your interest in " + what +
      " from Iran." + (where ? " We ship to " + where + " regularly." : "") +
      "\n\nCould you tell me the quantity and the destination you need? " +
      "I will then send a written offer with packing, lead time and terms." +
      "\n\nKind regards,\nIRX — International Trade";
  }

  /* Which supplier offer is the best, and why: not simply the cheapest. */
  function compare(quotes) {
    return (quotes || []).map(function (quote) {
      var score = 100;
      var why = [];
      var price = Number(quote.price) || 0;
      score -= Math.min(30, Math.round(price * 2));
      why.push("price " + price);
      var level = Number(quote.level) || 0;
      score += level * 6;
      why.push("level " + level);
      if (quote.verified) { score += 10; why.push("verified"); }
      var lead = Number(quote.leadDays) || 0;
      score -= Math.min(15, lead);
      why.push("lead " + lead + " d");
      if (quote.certified) { score += 8; why.push("certified"); }
      return { quote: quote, score: Math.max(0, Math.min(100, score)), why: why };
    }).sort(function (a, b) { return b.score - a.score; });
  }

  /* May this price be given without asking? A floor, and the hand's limit. */
  function within(floor, limit, offer) {
    var price = Number(offer) || 0;
    if (price >= Number(floor || 0)) return { ok: true, why: "above the floor" };
    if (price >= Number(limit || 0)) return { ok: false, approval: true, why: "below the floor; the owner decides" };
    return { ok: false, approval: true, why: "below the hand's limit" };
  }

  /* A purchase, kept with the buyer: what, how much and when. */
  function addOrder(record, order) {
    if (!record) return record;
    record.orders = record.orders || [];
    record.orders.unshift({
      at: Date.now(),
      product: String((order && order.product) || ""),
      qty: String((order && order.qty) || ""),
      value: Number((order && order.value) || 0)
    });
    return record;
  }

  /* What is really earned on a deal, after its costs. */
  function profit(deal) {
    var revenue = Number(deal && deal.value) || 0;
    var costs = ["cost", "freight", "fee"].reduce(function (sum, key) {
      return sum + (Number(deal && deal[key]) || 0);
    }, 0);
    return { revenue: revenue, costs: costs, profit: revenue - costs };
  }

  /* A deal that was lost keeps the reason it was lost for. */
  function lost(deal, reason) {
    if (!deal) return deal;
    var from = deal.stage;
    deal.lostReason = String(reason || "");
    deal.history = deal.history || [];
    deal.history.unshift({ at: Date.now(), from: from, to: "lost", note: deal.lostReason });
    deal.stage = "lost";
    return deal;
  }

  /* The name of a stage or a status, in the language on screen. */
  function label(key, fa) {
    var pair = LABELS[key];
    if (pair) return fa ? pair[1] : pair[0];
    var text = String(key || "").replace(/_/g, " ");
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* A word as search sees it: the Persian and Arabic letters that look alike
     become one, the diacritics and the zero-width joiner are dropped, so پسته
     and كشمش are found however they were typed. */
  function fold(text) {
    return String(text === null || text === undefined ? "" : text)
      .toLowerCase()
      .replace(/[\u064a\u0649\u06cc]/g, "\u06cc")
      .replace(/\u0643/g, "\u06a9")
      .replace(/[\u064b-\u065f\u0670\u200c\u200d\u200e\u200f]/g, "")
      .replace(/\u0629/g, "\u0647")
      .replace(/\s+/g, " ")
      .trim();
  }

  /* The records that hold every word of the query, in any of the fields given;
     a word that is one letter short still finds its record, for a typo. */
  function search(list, query, fields) {
    var all = fold(query);
    if (!all) return list || [];
    var words = all.split(" ").filter(function (word) { return word; });
    return (list || []).filter(function (record) {
      var text = fold((fields || []).map(function (field) {
        var value = record && record[field];
        if (value && typeof value === "object") return (value.fa || "") + " " + (value.en || "");
        return value || "";
      }).join(" "));
      return words.every(function (word) {
        return text.indexOf(word) >= 0 ||
          (word.length > 3 && text.indexOf(word.slice(0, -1)) >= 0);
      });
    });
  }

  /* The rows of a CSV text, with a comma inside a quoted field kept whole. */
  function rows(text) {
    var lines = String(text === null || text === undefined ? "" : text)
      .replace(/\r/g, "").split("\n")
      .filter(function (line) { return line.trim(); });
    return lines.map(function (line) {
      var cells = [];
      var cell = "";
      var quoted = false;
      for (var i = 0; i < line.length; i += 1) {
        var ch = line.charAt(i);
        if (quoted) {
          if (ch === '"' && line.charAt(i + 1) === '"') { cell += '"'; i += 1; }
          else if (ch === '"') quoted = false;
          else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") { cells.push(cell); cell = ""; }
        else cell += ch;
      }
      cells.push(cell);
      return cells.map(function (value) { return value.trim(); });
    });
  }

  /* What an import would write, reviewed before anything is: every field
     checked, a company already here shown by its line, never added twice. */
  function review(records, fields, list) {
    var good = [];
    var bad = [];
    (records || []).forEach(function (values, index) {
      var record = {};
      (fields || []).forEach(function (field, column) {
        record[field] = String(values && values[column] !== undefined ? values[column] : "").trim();
      });
      var missing = (fields || []).filter(function (field) { return !record[field]; });
      if (missing.length) {
        bad.push({ line: index + 1, why: "missing: " + missing.join(", ") });
        return;
      }
      var twin = duplicate(list, record);
      if (twin) {
        bad.push({ line: index + 1,
          why: "already in the records: " + (twin.company || twin.name || "") });
        return;
      }
      good.push(record);
    });
    return { good: good, bad: bad, lines: (records || []).length };
  }

  var api = { STAGES: STAGES, STATUSES: STATUSES, LABELS: LABELS, label: label,
    normalise: normalise, all: all, duplicate: duplicate, fold: fold, search: search,
    rows: rows, review: review,
    score: score, move: move, key: key, message: message, compare: compare,
    within: within, addOrder: addOrder, profit: profit, lost: lost,
    next: next, LEGACY: LEGACY, onRoad: onRoad,
    HELD: HELD, CLOSED: CLOSED, advance: advance, hold: hold,
    resume: resume, lose: lose, reopen: reopen, seal: seal, verify: verify };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.IRX_P1 = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
