/* IRX — the brokerage boundary, as one rule set and one data contract.
   
   The owner's decision (OD-01) is the whole of this file: IRX introduces the two
   sides of a trade and brokers the deal between them. It is not a seller, it is
   not the owner of the goods, it never buys to resell them and it runs no
   warehouse and holds no inventory. Every other module keeps its own records; this
   file says what no record may become, and refuses it.

   What is declared here, so a page and a test read the same words:
   - `statement()`: the position in one line, and the three prohibitions with the
     rule each one carries;
   - `contract()`: the data contract of those fields — `goodsOwnership`,
     `inventory`, `warehouse` and `resale` are declared, with the value each one
     accepts (nothing, or the counterparty) and the value that is refused;
   - `check(payload)`: the one validation a write goes through. A record that
     names IRX the owner of the goods, carries an inventory or a warehouse, or
     asks for a resale is refused with the rule and the field, never quietly
     cleaned;
   - `view()`: the whole declaration for the API, so the boundary is readable
     without reading the code.

   Nothing here reads a database, calls a model or changes a record: it is the
   rule the routes ask before a write, and the contract they publish. */

const MODEL = {
  role: "introducer",
  fa: "معرف و واسطهٔ تجارت",
  ownsGoods: false,
  resellsGoods: false,
  holdsInventory: false,
  runsWarehouse: false
};

/* The three prohibitions, each with the field names that carry it and the words a
   refusal uses. A field named here is refused when it holds anything other than
   "nothing": a null, an empty string, false, or — for the ownership fields — the
   counterparty's side, because naming the supplier or the buyer the owner is the
   trade, and naming IRX is not. */
const RULES = [
  {
    rule: "no-goods-ownership",
    fields: ["goodsOwnership", "ownsGoods", "goodsOwner", "ownerOfGoods", "titleHolder"],
    error: "IRX owns no goods: a record may not name IRX the owner or the title holder " +
      "of the goods (rule no-goods-ownership); name the supplier or the buyer instead"
  },
  {
    rule: "no-inventory",
    fields: ["inventory", "inventoryQty", "stock", "stockQty", "onHand", "quantityOnHand",
      "warehouse", "warehouseId", "binLocation"],
    error: "IRX holds no inventory and runs no warehouse: a record may not carry an " +
      "inventory, a stock or a warehouse (rule no-inventory)"
  },
  {
    rule: "no-resale",
    fields: ["resale", "resells", "resalePrice", "buyForResale"],
    error: "IRX never buys to resell: a record may not ask for a resale or a resale price " +
      "(rule no-resale)"
  }
];

/* The values that say "nothing": the one acceptable content of a forbidden field. */
const EMPTY = [null, undefined, "", false, "none", "null", "no"];

/* The ownership fields also accept the counterparty: the supplier, the buyer, the
   provider — the side that really owns the goods. "seller" and "platform" are not
   on this list on purpose: a word that could name IRX does not pass for the
   counterparty. */
const OWNER_OK = ["counterparty", "supplier", "buyer", "provider", "third-party"];

const NESTED = ["goods", "data", "record"];

const FIELDS = [
  { name: "goodsOwnership", accepts: "nothing, or the counterparty's side",
    refused: "IRX, the platform, or a boolean true", rule: "no-goods-ownership" },
  { name: "ownsGoods", accepts: "false", refused: "true", rule: "no-goods-ownership" },
  { name: "inventory", accepts: "nothing", refused: "any number, list or object", rule: "no-inventory" },
  { name: "stock", accepts: "nothing", refused: "any number, list or object", rule: "no-inventory" },
  { name: "warehouse", accepts: "nothing", refused: "a warehouse or its id", rule: "no-inventory" },
  { name: "resale", accepts: "false", refused: "true", rule: "no-resale" },
  { name: "resalePrice", accepts: "nothing", refused: "a price", rule: "no-resale" }
];

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 200);
}

function statement() {
  return {
    role: MODEL.role,
    statement: "IRX introduces the buyer and the supplier of a trade and brokers the " +
      "deal between them: it is not a seller, owns no goods, never buys to resell " +
      "and runs no warehouse or inventory",
    prohibitions: RULES.map(function (one) {
      return { rule: one.rule, fields: one.fields.slice(), error: one.error };
    }),
    note: "the rule is kept in the server, not in a page: a write that carries one of " +
      "these fields is refused with its rule before the record is made"
  };
}

function contract() {
  return {
    version: 1,
    irx: Object.assign({}, MODEL),
    fields: FIELDS.map(function (one) { return Object.assign({}, one); }),
    nested: NESTED.slice(),
    note: "the data contract of the brokerage boundary: a goods-owning or " +
      "inventory-holding field is declared here and refused everywhere it is written"
  };
}

function view() {
  return { ok: true, model: Object.assign({}, MODEL), statement: statement(),
    contract: contract() };
}

/* One field, one answer: is this value allowed in this field? A field named by a
   rule is refused unless it says nothing — or, for the goods-ownership fields,
   unless it names the counterparty that really owns the goods. */
function holds(rule, value) {
  if (EMPTY.indexOf(value) !== -1) return false;
  if (typeof value === "string" && EMPTY.indexOf(value.trim().toLowerCase()) !== -1) return false;
  if (rule.rule === "no-goods-ownership" && typeof value === "string" &&
      OWNER_OK.indexOf(value.trim().toLowerCase()) !== -1) return false;
  return true;
}

/* Does this object, or the goods object inside it, carry a forbidden field? The
   walk is shallow and named on purpose: a deep walk would refuse an innocent key
   of a nested payload, and a rule that surprises its reader is a rule that gets
   weakened. `payload` is the body of a write, as the route parsed it. */
function check(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: true, allowed: true };
  }
  const places = [payload];
  NESTED.forEach(function (key) {
    const inner = payload[key];
    if (inner && typeof inner === "object" && !Array.isArray(inner)) places.push(inner);
  });
  for (const place of places) {
    for (const rule of RULES) {
      for (const field of rule.fields) {
        if (!Object.prototype.hasOwnProperty.call(place, field)) continue;
        if (!holds(rule, place[field])) continue;
        return { ok: false, allowed: false, status: 400, rule: rule.rule,
          field: field, error: rule.error };
      }
    }
  }
  return { ok: true, allowed: true, rule: "", field: "", error: "" };
}

/* The refusal a route sends, in the one shape the API uses. */
function refuse(payload) {
  const out = check(payload);
  return out.ok ? null : out;
}

module.exports = { MODEL: MODEL, RULES: RULES, FIELDS: FIELDS, NESTED: NESTED,
  statement: statement, contract: contract, view: view, check: check, refuse: refuse,
  text: text };
