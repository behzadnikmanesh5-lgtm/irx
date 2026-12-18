/* IRX — the matching engine: which verified suppliers could serve one buyer
   request, with the reasons written down. Rules only: no database, no clock (the
   time is passed in), no model, so every ranking can be computed again.

   What it never does: choose a supplier, promise a price or call a company
   verified. A supplier is a candidate because its product matches the request and
   because the record says so; the ranking is a reading of the records, and the
   decision stays with a person (first in the quote comparison, then the offer).

   The score is out of 100:
   - the product matching the request: 40 (a candidate whose products do not match
     the request is not a candidate at all);
   - the matching product verified: 10;
   - the company itself verified: 10;
   - the company in the destination country of the request: 10;
   - a capacity that covers the requested quantity: 10 (a capacity recorded without
     a number that covers it: 5);
   - an incoterm the request asks for and the supplier offers: 5;
   - a payment term the request asks for and the supplier accepts: 5;
   - every document the request names, held by the supplier: 5;
   - an offered price within the target the request states: 5.

   Every point carries its own written reason, so a reader can see why one company
   stands above another without asking the engine anything. */

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

/* The number a quantity or a capacity begins with: "20 tons" is 20, "500" is 500,
   "to be confirmed" is null. */
function quantity(value) {
  if (typeof value === "number" && isFinite(value)) return value;
  const found = String(value === null || value === undefined ? "" : value)
    .replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  if (!found) return null;
  const n = Number(found[0]);
  return isFinite(n) ? n : null;
}

function list(value) {
  if (Array.isArray(value)) return value.map(function (one) { return clean(one, 80).toLowerCase(); })
    .filter(Boolean);
  if (!value) return [];
  return String(value).split(/[,;|]/).map(function (one) {
    return clean(one, 80).toLowerCase();
  }).filter(Boolean);
}

function contains(haystack, needle) {
  const wanted = clean(needle, 80).toLowerCase();
  if (!wanted) return false;
  return list(haystack).some(function (one) {
    return one === wanted || one.indexOf(wanted) !== -1 || wanted.indexOf(one) !== -1;
  });
}

/* The words of a product name, in lower case: "Pistachio kernels (20 tons)" is
   [pistachio, kernels, tons]. A token shorter than two characters is not a word. */
function words(value) {
  return clean(value, 160).toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").split(" ")
    .filter(function (one) { return one.length >= 2; });
}

/* How much two product names are the same: 1 when one contains the other, else
   the share of the smaller set of words found in the other. 0 when nothing is
   shared. */
function productMatch(wanted, offered) {
  const a = words(wanted);
  const b = words(offered);
  if (!a.length || !b.length) return 0;
  const one = a.join(" ");
  const two = b.join(" ");
  if (one.indexOf(two) !== -1 || two.indexOf(one) !== -1) return 1;
  const small = a.length <= b.length ? a : b;
  const large = a.length <= b.length ? b : a;
  let shared = 0;
  small.forEach(function (word) {
    if (large.indexOf(word) !== -1) shared += 1;
  });
  return shared / small.length;
}

function candidateValid(candidate) {
  if (!candidate || typeof candidate !== "object") return false;
  if (candidate.kind && candidate.kind !== "supplier") return false;
  if (["rejected", "suspended"].indexOf(clean(candidate.status, 20)) !== -1) return false;
  return Boolean(clean(candidate.company || candidate.name, 160));
}

/* Score one supplier against one request, with the reasons. A company whose
   products do not match the request is not returned (null), and a company that
   is rejected or suspended is not returned whatever it sells. */
function score(request, candidate) {
  if (!request || typeof request !== "object") return null;
  if (!candidateValid(candidate)) return null;
  const wanted = clean(request.product, 160);
  if (!wanted) return null;
  const products = Array.isArray(candidate.products) ? candidate.products : [];
  const matched = [];
  products.forEach(function (one) {
    const name = clean(one && one.name, 160);
    if (!name) return;
    const similarity = productMatch(wanted, name);
    if (similarity >= 0.5) matched.push({ name: name, status: clean(one.status, 20),
      levels: list(one.levels), similarity: similarity });
  });
  if (!matched.length) return null;

  let scoreValue = 40;
  const reasons = ["the product matches the request"];
  const best = matched.slice().sort(function (left, right) {
    if (left.similarity !== right.similarity) return right.similarity - left.similarity;
    return left.status === "verified" ? -1 : 1;
  })[0];
  if (best.status === "verified") {
    scoreValue += 10;
    reasons.push("the matching product is verified");
  }
  const company = clean(candidate.status, 20);
  if (company === "verified") {
    scoreValue += 10;
    reasons.push("the company is verified");
  }
  const dest = clean(request.destCountry, 2).toUpperCase();
  const where = clean(candidate.country, 2).toUpperCase();
  if (dest && where && dest === where) {
    scoreValue += 10;
    reasons.push("the supplier is in the destination country");
  }

  /* Capacity against the quantity the request asks for: the number decides, and a
     capacity that is only words is recorded and nothing more. */
  const asked = quantity(request.qty);
  const holds = quantity(candidate.capacity !== undefined ? candidate.capacity
    : candidate.capacityQty);
  if (asked !== null && holds !== null && holds >= asked) {
    scoreValue += 10;
    reasons.push("the capacity covers the requested quantity");
  } else if (clean(candidate.capacity !== undefined ? candidate.capacity
    : candidate.capacityQty, 40)) {
    scoreValue += 5;
    reasons.push("a capacity is recorded");
  }

  /* The supplier's declared delivery capability is its own list of levels (or the
     older `incoterms`), and a product may declare its own levels apart from the
     company: the requested term is found by either, and the reason is written. */
  const wantedIncoterm = clean(request.incoterm, 20).toUpperCase();
  const supplierTerms = candidate.incoterms !== undefined ? candidate.incoterms : candidate.levels;
  const productTerms = matched.some(function (one) { return contains(one.levels, wantedIncoterm); });
  if (wantedIncoterm && (contains(supplierTerms, wantedIncoterm) || productTerms)) {
    scoreValue += 5;
    reasons.push("the supplier offers the requested delivery term (" + wantedIncoterm + ")");
  }
  const wantedPayment = clean(request.paymentTerms, 120);
  if (wantedPayment && contains(candidate.paymentTerms, wantedPayment)) {
    scoreValue += 5;
    reasons.push("the supplier accepts the requested payment term");
  }
  const wantedDocs = list(request.documents);
  const heldDocs = list(candidate.documents);
  if (wantedDocs.length && wantedDocs.every(function (one) {
    return heldDocs.some(function (two) {
      return two === one || two.indexOf(one) !== -1 || one.indexOf(two) !== -1;
    });
  })) {
    scoreValue += 5;
    reasons.push("every document the request names is held");
  }
  const target = quantity(request.targetPrice);
  const offered = quantity(candidate.price);
  const offeredCurrency = clean(candidate.currency, 3).toUpperCase();
  const wantedCurrency = clean(request.currency, 3).toUpperCase();
  if (target !== null && offered !== null && (!wantedCurrency || !offeredCurrency ||
      wantedCurrency === offeredCurrency) && offered <= target) {
    scoreValue += 5;
    reasons.push("the offered price is within the target");
  }

  if (matched.length > 1) {
    scoreValue += 5;
    reasons.push("more than one product matches");
  }
  return { score: Math.min(scoreValue, 100), reasons: reasons, matched: matched,
    verifiedProduct: best.status === "verified", verifiedCompany: company === "verified" };
}

/* The ranked candidates of one request. Every candidate carries its own score and
   reasons; nothing is chosen. Ties are broken by the verified company, then by
   the record's name, so the same records give the same order. */
function rank(request, candidates) {
  const rows = [];
  (Array.isArray(candidates) ? candidates : []).forEach(function (candidate) {
    const scored = score(request, candidate);
    if (!scored) return;
    rows.push({ supplierId: clean(candidate.id || candidate.supplierId, 80),
      company: clean(candidate.company || candidate.name, 160),
      country: clean(candidate.country, 2).toUpperCase(),
      status: clean(candidate.status, 20), score: scored.score,
      verifiedCompany: scored.verifiedCompany, verifiedProduct: scored.verifiedProduct,
      reasons: scored.reasons,
      products: scored.matched.map(function (one) {
        return { name: one.name, status: one.status };
      }) });
  });
  rows.sort(function (left, right) {
    if (left.score !== right.score) return right.score - left.score;
    if (left.verifiedCompany !== right.verifiedCompany) return left.verifiedCompany ? -1 : 1;
    return left.company.localeCompare(right.company);
  });
  return rows;
}

module.exports = { words: words, productMatch: productMatch, score: score, rank: rank };
