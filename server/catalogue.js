/* IRX — the published catalogue of the site, as the server reads it.

   The catalogue is the list of products the public pages show, and it lives in
   content.js at the root and nowhere else. A question of whether a product is
   in the catalogue is answered from the page's own list, never from a second
   copy here, so the site and the records cannot disagree. A request whose
   product is not in the catalogue is an out-of-catalogue request: it is linked
   to an opportunity or a party, not to a catalogue row. */

const fs = require("fs");
const path = require("path");

let names = null;

function normal(value) {
  let text = String(value === null || value === undefined ? "" : value);
  if (typeof text.normalize === "function") text = text.normalize("NFKC");
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/* Read once, from the one file the site is built from. A file that cannot be
   read leaves the catalogue empty: no product is claimed in-catalogue when the
   list it would be compared with cannot be read. */
function load() {
  if (names) return names;
  const out = [];
  try {
    const file = path.join(__dirname, "..", "content.js");
    const source = fs.readFileSync(file, "utf8");
    const evaluate = new Function(source +
      "\nreturn { PRODUCTS: typeof PRODUCTS === \"undefined\" ? [] : PRODUCTS };");
    const bag = evaluate();
    const rows = Array.isArray(bag && bag.PRODUCTS) ? bag.PRODUCTS : [];
    rows.forEach(function (one) {
      const en = normal(one && one.name);
      const fa = normal(one && one.fa && one.fa.name);
      if (en.length >= 3 && out.indexOf(en) === -1) out.push(en);
      if (fa.length >= 3 && fa !== en && out.indexOf(fa) === -1) out.push(fa);
    });
  } catch (err) {
    console.error("[irx] the catalogue could not be read:", err.message);
    names = [];
    return names;
  }
  names = out;
  return names;
}

/* Whether the product is one the catalogue publishes: the words the request
   wrote are compared with the names in either language, and a name that
   contains the other (at least three letters) is the same product written
   longer or shorter. */
function has(product) {
  const key = normal(product);
  if (key.length < 3) return false;
  return load().some(function (name) {
    return name === key || name.indexOf(key) !== -1 || key.indexOf(name) !== -1;
  });
}

function list() {
  return load().slice();
}

function forget() {
  names = null;
}

module.exports = { has: has, list: list, forget: forget, normal: normal };
