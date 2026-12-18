/* IRX — the duplicate check across the entities: one company can exist as a
   party in the central registry, as a buyer row, as a supplier row and as a
   contact, with three or four identities. This is the one check over them: the
   normalised name (the legal form out, the letters unified), the website
   domain, the e-mail, the phone and the registry or tax id. It reports the
   records that say the same company, with their ids and the reasons, and it
   merges nothing and changes nothing.

   Rules only: no database, no clock, no model. The records arrive from
   server/store.js (the registry and the three lists), and a page never decides
   for itself which two records are one company. */

const registry = require("./registry.js");

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

/* A tax or national id: letters upper case, no space and no dash; a value
   shorter than four characters is not an id. */
function taxOf(record) {
  const body = record && typeof record === "object" ? record : {};
  const out = [];
  ["taxId", "taxNumber", "taxNo", "vat", "vatNumber", "nationalId"].forEach(function (key) {
    const value = text(body[key], 60).toUpperCase().replace(/[\s\-:]+/g, "");
    if (value.length >= 4 && out.indexOf(value) === -1) out.push(value);
  });
  return out;
}

function kindOf(record) {
  const body = record && typeof record === "object" ? record : {};
  return text(body.entity, 20).toLowerCase() || text(body.kind, 20).toLowerCase();
}

function idOf(record) {
  return text(record && record.id, 80);
}

function labelOf(record) {
  const body = record && typeof record === "object" ? record : {};
  return text(body.company || body.officialName || body.name, 160);
}

/* The keys one record carries: each says what makes two records the same
   company, and the type is written beside the value so a name never collides
   with an e-mail. */
function keysOf(record) {
  if (!record || typeof record !== "object") return [];
  const shape = registry.shapeOf(record);
  const keys = [];
  shape.names.forEach(function (one) { keys.push("name:" + one); });
  shape.domains.forEach(function (one) { keys.push("domain:" + one); });
  shape.emails.forEach(function (one) { keys.push("email:" + one); });
  shape.phones.forEach(function (one) { keys.push("phone:" + one); });
  shape.ids.forEach(function (one) { keys.push("id:" + one); });
  taxOf(record).forEach(function (one) { keys.push("tax:" + one); });
  return keys.filter(function (one, index) { return keys.indexOf(one) === index; });
}

const REASON = {
  name: "the same normalised name",
  domain: "the same website domain",
  email: "the same e-mail",
  phone: "the same phone",
  id: "the same registry or trade id",
  tax: "the same tax id"
};

/* The groups of records that say one company. Only a group of two or more
   records is reported, each with its member ids and the kinds of match that
   joined them. A record without an id is not reported. */
function find(records) {
  const rows = (Array.isArray(records) ? records : []).filter(function (one) {
    return one && typeof one === "object" && Boolean(idOf(one));
  });
  const parent = rows.map(function (_, index) { return index; });
  function root(index) {
    let at = index;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  }
  function join(left, right) {
    const one = root(left);
    const two = root(right);
    if (one !== two) parent[two] = one;
  }
  const keys = rows.map(keysOf);
  const seen = {};
  keys.forEach(function (list, index) {
    list.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(seen, key)) join(seen[key], index);
      else seen[key] = index;
    });
  });
  const groups = {};
  rows.forEach(function (_, index) {
    const key = root(index);
    if (!groups[key]) groups[key] = [];
    groups[key].push(index);
  });
  const out = [];
  Object.keys(groups).forEach(function (key) {
    const members = groups[key];
    if (members.length < 2) return;
    const counts = {};
    members.forEach(function (index) {
      keys[index].forEach(function (one) {
        const type = one.slice(0, one.indexOf(":"));
        const value = one.slice(one.indexOf(":") + 1);
        if (!counts[type]) counts[type] = {};
        counts[type][value] = (counts[type][value] || 0) + 1;
      });
    });
    const reasons = [];
    Object.keys(REASON).forEach(function (type) {
      if (!counts[type]) return;
      const shared = Object.keys(counts[type]).some(function (value) {
        return counts[type][value] >= 2;
      });
      if (shared) reasons.push(REASON[type]);
    });
    if (!reasons.length) return;
    const listed = members.map(function (index) {
      return { kind: kindOf(rows[index]) || "record", id: idOf(rows[index]),
        label: labelOf(rows[index]) };
    });
    out.push({
      ids: listed.map(function (one) { return one.id; }),
      members: listed,
      reasons: reasons
    });
  });
  out.sort(function (left, right) {
    return left.ids[0].localeCompare(right.ids[0]);
  });
  return out;
}

module.exports = { keysOf: keysOf, taxOf: taxOf, find: find };
