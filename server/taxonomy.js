/* IRX — one taxonomy for the whole trade: the same four keys — country,
   category, product and activity — in the parties, the cases, the listings and
   the offers.

   Where it lives: one function per key, in this file, and no other copy. A
   party, a case, a listing and an offer each derive the same four words the
   same way, whatever family they came from, so a filter `country=IR` finds all
   four, `product=pistachio kernels` finds all four and never one family only.

   What is enforced here, not in a page:
   - a key is written the same way on both sides of the comparison: country in
     upper case, category, product and activity in lower case, with the runs of
     white space collapsed — so "IR" and "ir", "Nuts" and "nuts", and a product
     written with a double space and one are the same key;
   - the filter names the keys, never a private field: a query with no key set
     leaves every row, and a word outside the four keys is ignored;
   - `of(record)` never changes the record it reads and never throws on a
     missing field; a record with no key for one word matches no filter on that
     word and matches every filter that does not name it. */

const KEYS = ["country", "category", "product", "activity"];

function flat(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\s+/g, " ").trim();
}

function country(value) {
  return flat(value).toUpperCase().slice(0, 60);
}

function word(value, max) {
  return flat(value).toLowerCase().slice(0, max || 80);
}

function product(value) {
  return word(value, 120);
}

function key(name, value) {
  if (name === "country") return country(value);
  if (name === "category") return word(value, 80);
  if (name === "product") return product(value);
  if (name === "activity") return word(value, 80);
  return "";
}

/* The products of a record: the list of its products (each one its name) and its
   one product field, written as the same key, the same word twice kept once. A
   party may declare many products; a case, a listing or an offer names one. */
function products(value) {
  const list = Array.isArray(value) ? value : (flat(value) ? [value] : []);
  const out = [];
  const seen = {};
  list.forEach(function (one) {
    const name = one && typeof one === "object" ? one.name : one;
    const k = product(name);
    if (!k || seen[k]) return;
    seen[k] = true;
    out.push(k);
  });
  return out.slice(0, 60);
}

/* The four keys of one record of any family: a party (`country`, `category`,
   `products`, `sector`/`activity`), a case (`destCountry`, `category`,
   `product`, `activity`), a listing (`country`, `category`, `product`) or an
   offer (the taxonomy its case gave it when it was made). */
function of(record) {
  const r = record && typeof record === "object" ? record : {};
  const given = r.taxonomy && typeof r.taxonomy === "object" ? r.taxonomy : {};
  const dest = r.destCountry !== undefined ? r.destCountry
    : (r.dest && typeof r.dest === "object" ? (r.dest.en || r.dest.fa) : r.destination);
  const list = products(r.products);
  const single = product(r.product);
  if (single && list.indexOf(single) === -1) list.unshift(single);
  const fromRecord = word(r.activity !== undefined && r.activity !== ""
    ? r.activity : (r.sector || r.area), 80);
  return {
    country: country(r.country !== undefined && r.country !== ""
      ? r.country : dest) || country(given.country),
    category: word(r.category, 80) || word(given.category, 80),
    product: single || list[0] || product(given.product),
    products: list.length ? list : products(given.products),
    activity: fromRecord || word(given.activity, 80)
  };
}

/* The filter a query names: the same four words in every list. `sector` reads
   as `activity`, as it did in the party registry. */
function filter(input) {
  const b = input && typeof input === "object" ? input : {};
  return {
    country: country(b.country),
    category: word(b.category, 80),
    product: product(b.product),
    activity: word(b.activity !== undefined && b.activity !== ""
      ? b.activity : b.sector, 80)
  };
}

function named(input) {
  const f = filter(input);
  return Boolean(f.country || f.category || f.product || f.activity);
}

/* May this record answer this filter? A filter that names nothing lets every
   record; a key named must match the same key of the record. */
function matches(record, input) {
  const f = filter(input);
  if (!f.country && !f.category && !f.product && !f.activity) return true;
  const k = of(record);
  if (f.country && k.country !== f.country) return false;
  if (f.category && k.category !== f.category) return false;
  if (f.activity && k.activity !== f.activity) return false;
  if (f.product && k.products.indexOf(f.product) === -1) return false;
  return true;
}

function pick(rows, input) {
  const f = filter(input);
  const list = Array.isArray(rows) ? rows : [];
  if (!f.country && !f.category && !f.product && !f.activity) return list.slice();
  return list.filter(function (one) {
    return matches(one, f);
  });
}

module.exports = { KEYS: KEYS, flat: flat, country: country, word: word,
  product: product, products: products, key: key, of: of, filter: filter,
  named: named, matches: matches, pick: pick };
