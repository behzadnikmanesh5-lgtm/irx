/* IRX — the held evidence of the bypass scan: one queue over every record a
   scan held for review — a message, a negotiation message, a contract version,
   a document (and its image), a disclosure — with its signs and the parts that
   carried them.

   What it gives: the list and the filter for the report and the command page,
   and one shape for every family, so a reviewer reads the same fields whatever
   the record is. Nothing here changes a record: the release or the rejection
   is made by the module that owns it (server/actions.js, server/negotiations.js,
   server/contracts.js, server/documents.js, server/disclosure.js) through the
   store, which writes the Audit line with the decision. Only the owner, the
   manager and compliance hold this evidence (`held:read`). */

const bypass = require("./bypass.js");

const KINDS = ["messages", "negotiations", "contracts", "documents", "disclosures"];
const FLAGS = bypass.SIGNS;
const KEEP = 200;

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function num(value) {
  const n = Number(value);
  return isFinite(n) && n > 0 ? n : 0;
}

/* A held text is shown only as much as a reviewer needs to judge the sign: a
   few hundred characters and never the whole record. */
function preview(value, max) {
  return text(value, max || 300);
}

function flagsOf(source) {
  const out = {};
  const given = source && typeof source === "object" ? source : {};
  FLAGS.forEach(function (key) { out[key] = given[key] === true; });
  return out;
}

function sourcesOf(source) {
  const out = {};
  const given = source && typeof source === "object" ? source : {};
  bypass.SOURCES.forEach(function (part) {
    const list = Array.isArray(given[part]) ? given[part] : [];
    const hits = list.filter(function (one) { return FLAGS.indexOf(one) !== -1; });
    if (hits.length) out[part] = hits.slice();
  });
  return out;
}

function item(kind, fields) {
  const body = fields || {};
  const id = text(body.id, 80);
  return { kind: kind, id: id, recordId: text(body.recordId || body.id, 80),
    title: preview(body.title, 160), text: preview(body.text, 300),
    flags: flagsOf(body.flags), sources: sourcesOf(body.sources),
    at: num(body.at), by: text(body.by, 80), status: text(body.status, 40) };
}

/* Every record the scan held, from the five families the store hands in. Only
   a record whose `held` is true is listed: a released or rejected one is no
   longer evidence waiting for a decision. */
function collect(parts) {
  const input = parts && typeof parts === "object" ? parts : {};
  const out = [];
  (Array.isArray(input.messages) ? input.messages : []).forEach(function (one) {
    if (!one || one.held !== true) return;
    out.push(item("messages", { id: one.id, recordId: one.id,
      title: one.en || one.fa || "",
      text: [one.fa, one.en].filter(Boolean).join(" · "),
      flags: one.flags, sources: one.sources, at: one.at,
      by: one.ownerId || "", status: one.channel || "internal" }));
  });
  (Array.isArray(input.negotiations) ? input.negotiations : []).forEach(function (record) {
    if (!record) return;
    (Array.isArray(record.events) ? record.events : []).forEach(function (event) {
      if (!event || event.held !== true) return;
      out.push(item("negotiations", { id: event.id, recordId: record.id,
        title: event.text || "", text: event.text || "",
        flags: event.flags, sources: event.sources, at: event.at,
        by: event.by || "", status: event.side || "" }));
    });
  });
  (Array.isArray(input.contracts) ? input.contracts : []).forEach(function (record) {
    if (!record || record.held !== true) return;
    out.push(item("contracts", { id: record.id, recordId: record.id,
      title: record.title || "", text: record.text || "",
      flags: record.flags, sources: record.sources,
      at: record.updated || record.created, by: record.createdBy || "",
      status: record.status || "" }));
  });
  (Array.isArray(input.documents) ? input.documents : []).forEach(function (record) {
    if (!record || record.held !== true) return;
    const file = record.file && typeof record.file === "object" ? record.file : {};
    out.push(item("documents", { id: record.id, recordId: record.id,
      title: record.title || "",
      text: [file.name, file.mime].filter(Boolean).join(" · "),
      flags: record.flags, sources: record.sources, at: record.at,
      by: record.by || "", status: record.status || "" }));
  });
  (Array.isArray(input.disclosures) ? input.disclosures : []).forEach(function (record) {
    if (!record || record.held !== true) return;
    out.push(item("disclosures", { id: record.id, recordId: record.id,
      title: [record.subjectKind, record.subjectId].filter(Boolean).join(" "),
      text: [record.recipient, record.purpose].filter(Boolean).join(" · "),
      flags: record.flags, sources: record.sources, at: record.at,
      by: record.by || "", status: "held" }));
  });
  out.sort(function (left, right) {
    return Number(right.at || 0) - Number(left.at || 0);
  });
  return out.slice(0, KEEP);
}

function listOf(value) {
  if (value === null || value === undefined || value === "") return [];
  const raw = Array.isArray(value) ? value : String(value).split(/[,;\s]+/);
  return raw.map(function (one) { return text(one, 40).toLowerCase(); })
    .filter(function (one) { return one !== ""; });
}

/* The list narrowed by the kind of record and by the sign that held it: a
   kind that is not one of the five is ignored rather than silencing the
   queue, and a sign that is not one of the signs is dropped the same way. */
function filter(items, options) {
  const rows = Array.isArray(items) ? items : [];
  const body = options && typeof options === "object" ? options : {};
  const kinds = listOf(body.kind).filter(function (one) { return KINDS.indexOf(one) !== -1; });
  const flags = listOf(body.flag).filter(function (one) { return FLAGS.indexOf(one) !== -1; });
  return rows.filter(function (one) {
    if (!one) return false;
    if (kinds.length && kinds.indexOf(one.kind) === -1) return false;
    if (flags.length && !flags.some(function (flag) {
      return one.flags && one.flags[flag] === true;
    })) return false;
    return true;
  });
}

/* The counts for the report: the held records by kind and by the sign that
   held them, and nothing about who or where they came from. */
function summary(items) {
  const rows = Array.isArray(items) ? items : [];
  const byKind = {};
  KINDS.forEach(function (kind) { byKind[kind] = 0; });
  const byFlag = {};
  FLAGS.forEach(function (flag) { byFlag[flag] = 0; });
  rows.forEach(function (one) {
    if (!one) return;
    if (byKind[one.kind] === undefined) byKind[one.kind] = 0;
    byKind[one.kind] += 1;
    FLAGS.forEach(function (flag) {
      if (one.flags && one.flags[flag] === true) byFlag[flag] += 1;
    });
  });
  return { total: rows.length, byKind: byKind, byFlag: byFlag };
}

module.exports = { KINDS: KINDS, FLAGS: FLAGS, KEEP: KEEP,
  item: item, collect: collect, filter: filter, summary: summary };
