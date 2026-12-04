/* IRX — the P1 rules, in one place: the fields every record carries, the
   duplicate check, and the score of a buyer. It runs in the browser (as
   `IRX_P1`) and in Node (for the self-test the build runs), so the same rule
   is tested once and used everywhere. No dependency, no cost. */
(function (root) {
  "use strict";

  var STAGES = ["lead", "verified", "quoted", "negotiation", "deal"];
  var CLOSE = ["negotiation", "deal", "quoted"];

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

  var api = { STAGES: STAGES, normalise: normalise, all: all, duplicate: duplicate,
    score: score, move: move, key: key };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.IRX_P1 = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
