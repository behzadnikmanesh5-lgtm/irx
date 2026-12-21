/* IRX — the brokerage boundary, as one rule set and one data contract.
   
   The owner's decision (OD-01) is the whole of this file: IRX introduces the two
   sides of a trade and brokers the deal between them. It is not a seller, it is
   not the owner of the goods, it never buys to resell them and it runs no
   warehouse and holds no inventory. Every other module keeps its own records; this
   file says what no record may become, and refuses it.

   What is declared here, so a page and a test read the same words:
   - `statement()`: the position in one line, and the three prohibitions with the
     rule each one carries;
   - `contract()`: the data contract of those fields — the value each one accepts
     (nothing, or the counterparty) and the value that is refused, the walk of
     the whole payload and its limits;
   - `check(payload)`: the one validation a write goes through. The whole payload
     is walked, every object and array at any depth, and every key is compared
     without case, spaces, `_`, `-` or `.`, so an alternate name cannot slip a
     field past the rule. A record that names IRX the owner of the goods, carries
     an inventory or a warehouse, or asks for a resale is refused with the rule,
     the field and its path, never quietly cleaned, and the payload is never
     changed by the check;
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

/* The three prohibitions, each with the field names that carry it and the words
   a refusal uses. A field named here is refused when it holds anything other than
   "nothing": a null, an empty string, false, or — for the ownership fields — the
   counterparty's side, because naming the supplier or the buyer the owner is the
   trade, and naming IRX is not. The names include the alternate spellings; `_`,
   `-`, dots and spaces are ignored when a key is compared. */
const RULES = [
  {
    rule: "no-goods-ownership",
    fields: ["goodsOwnership", "ownsGoods", "goodsOwner", "ownerOfGoods",
      "titleHolder", "titleOfGoods", "goodsTitle", "goodsTitleOwner",
      "holdsGoodsTitle", "ownsTheGoods",
      "مالکیت کالا", "مالک کالا", "صاحب کالا"],
    error: "IRX owns no goods: a record may not name IRX the owner or the title holder " +
      "of the goods (rule no-goods-ownership); name the supplier or the buyer instead"
  },
  {
    rule: "no-inventory",
    fields: ["inventory", "inventoryQty", "inventoryQuantity", "inventoryCount",
      "inventoryOnHand", "stock", "stockQty", "stockQuantity", "stockLevel",
      "stockCount", "stockOnHand", "inStock", "inStockQty", "qtyInStock",
      "quantityInStock", "onHand", "onHandQty", "quantityOnHand", "warehouse",
      "warehouseId", "warehouseCode", "warehouseName", "warehouseLocation",
      "warehouseStock", "warehouseQty", "binLocation", "storageLocation",
      "storageId", "storageStock",
      "موجودی", "مقدار موجودی", "تعداد موجودی", "انبار", "شناسه انبار",
      "محل انبار", "موجودی انبار"],
    error: "IRX holds no inventory and runs no warehouse: a record may not carry an " +
      "inventory, a stock or a warehouse (rule no-inventory)"
  },
  {
    rule: "no-resale",
    fields: ["resale", "resells", "resalePrice", "resaleValue", "resaleQty",
      "resaleQuantity", "resaleMargin", "forResale", "buyForResale",
      "resellPrice", "resellerPrice", "resaleAllowed",
      "فروش مجدد", "قیمت فروش مجدد", "خرید برای فروش مجدد", "فروش مجدد کالا"],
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
const OWNER_OK = ["counterparty", "supplier", "buyer", "provider", "third-party",
  "external", "طرف مقابل", "تأمین‌کننده", "تامین‌کننده", "خریدار", "ارائه‌دهنده"];

/* The limits of one check: a payload is walked to this depth and up to this many
   values. A route body is cut at 20 KB before it is parsed, so a real write is
   well inside both; a payload handed to the check directly cannot be a graph
   that runs without an end. */
const MAX_DEPTH = 8;
const MAX_NODES = 12000;
const LIMITS = { maxDepth: MAX_DEPTH, maxNodes: MAX_NODES };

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

/* A key is compared without case, spaces, `_`, `-` or `.`: goods_ownership,
   GoodsOwnership and goods-ownership are one name. Persian letters and digits are
   kept, so a Persian key name is compared the same way. */
function normalizeKey(value) {
  return String(value === null || value === undefined ? "" : value)
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

const RULE_OF = Object.create(null);
const BY_KEY = Object.create(null);
RULES.forEach(function (rule) {
  RULE_OF[rule.rule] = rule;
  rule.fields.forEach(function (field) {
    const key = normalizeKey(field);
    if (key) BY_KEY[key] = rule.rule;
  });
});

const EMPTY_WORDS = ["none", "null", "no"];
const OWNER_OK_KEYS = OWNER_OK.map(normalizeKey);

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
    walk: "the whole payload is walked: every object and array at any depth, and a key " +
      "is compared without case, spaces, '_', '-' or '.'",
    limits: Object.assign({}, LIMITS),
    note: "the rule is kept in the server, not in a page: a write that carries one of " +
      "these fields is refused with its rule before the record is made"
  };
}

function contract() {
  return {
    version: 2,
    irx: Object.assign({}, MODEL),
    fields: FIELDS.map(function (one) { return Object.assign({}, one); }),
    walk: "every object and array of the payload is walked at any depth; a key is " +
      "compared without case, spaces, '_', '-' or '.'",
    limits: Object.assign({}, LIMITS),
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
function holds(ruleName, value) {
  if (EMPTY.indexOf(value) !== -1) return false;
  if (typeof value === "string") {
    const plain = value.trim().toLowerCase();
    if (EMPTY_WORDS.indexOf(plain) !== -1) return false;
    if (ruleName === "no-goods-ownership" &&
        OWNER_OK_KEYS.indexOf(normalizeKey(value)) !== -1) return false;
  }
  return true;
}

function tooDeep(path) {
  return { ok: false, allowed: false, status: 400, rule: "payload-too-deep",
    field: "", path: path,
    error: "the payload is nested deeper than " + MAX_DEPTH +
      " levels (rule payload-too-deep)" };
}

function tooLarge(path) {
  return { ok: false, allowed: false, status: 413, rule: "payload-too-large",
    field: "", path: path,
    error: "the payload carries more than " + MAX_NODES +
      " values (rule payload-too-large)" };
}

/* One walk over the whole payload: objects and arrays, at any depth. The payload
   is only read; nothing is removed or changed. The first forbidden field is
   answered with its rule, its name in the payload and its path. */
function walk(value, path, depth, state) {
  state.nodes += 1;
  if (state.nodes > MAX_NODES) return tooLarge(path);
  if (!value || typeof value !== "object") return null;
  if (depth > MAX_DEPTH) return tooDeep(path);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const nested = walk(value[i], path + "[" + i + "]", depth + 1, state);
      if (nested) return nested;
    }
    return null;
  }
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const ruleName = BY_KEY[normalizeKey(key)];
    if (!ruleName) continue;
    const cell = value[key];
    if (!holds(ruleName, cell)) continue;
    const at = path ? path + "." + key : key;
    return { ok: false, allowed: false, status: 400, rule: ruleName, field: key,
      path: at, error: RULE_OF[ruleName].error + " (at " + at + ")" };
  }
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const nested = walk(value[key], path ? path + "." + key : key, depth + 1, state);
    if (nested) return nested;
  }
  return null;
}

/* Does this payload carry a forbidden field anywhere in it? `payload` is the
   body of a write, as the route parsed it, or the record inside it; an array is
   walked element by element like an object. */
function check(payload) {
  if (!payload || typeof payload !== "object") {
    return { ok: true, allowed: true, rule: "", field: "", path: "", error: "" };
  }
  const found = walk(payload, "", 1, { nodes: 0 });
  if (found) return found;
  return { ok: true, allowed: true, rule: "", field: "", path: "", error: "" };
}

/* The refusal a route sends, in the one shape the API uses. */
function refuse(payload) {
  const out = check(payload);
  return out.ok ? null : out;
}

module.exports = { MODEL: MODEL, RULES: RULES, FIELDS: FIELDS,
  MAX_DEPTH: MAX_DEPTH, MAX_NODES: MAX_NODES, LIMITS: LIMITS,
  normalizeKey: normalizeKey, statement: statement, contract: contract, view: view,
  check: check, refuse: refuse, text: text };
