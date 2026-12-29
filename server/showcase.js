/* IRX — the supplier intake and the public showcase, in one place: the six
   statuses a product moves through, the fields a supplier may register with, and
   the projection that turns a private supplier record into the few public words a
   visitor may see. The projection is an allow-list: only the fields named here
   ever reach a public response, so a new private field cannot leak by accident.
   No dependency, no cost. */

const costing = require("./costing.js");
const bypass = require("./bypass.js");

const STATUSES = ["submitted", "under_review", "needs_info", "evaluating", "approved", "rejected"];

const STATUS_LABEL = {
  submitted: ["ثبت اولیه", "Submitted"],
  under_review: ["در انتظار بررسی IRX", "Under review"],
  needs_info: ["نیازمند اطلاعات تکمیلی", "Needs more information"],
  evaluating: ["در حال ارزیابی", "Being evaluated"],
  approved: ["تأییدشده", "Approved"],
  rejected: ["ردشده یا غیرفعال", "Rejected or inactive"]
};

/* What a visitor may see. Nothing about the supplier is in this list, on
   purpose: no company, no contact, no file name, no location beyond the country
   of origin the supplier declared. The MOQ is the supplier's own figure, shown
   so a buyer can judge the lot without asking; it is not a price. */
const PUBLIC_FIELDS = ["code", "product", "country", "category", "moq", "description",
  "publicAlias"];

/* The private fields the owner fills in later, in the supplier's own file. */
const PRIVATE_FIELDS = ["company", "contact", "phone", "email", "city", "capacity",
  "moq", "packing", "standards", "documents", "notes"];

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

/* An email, a phone number, a link, a handle or a messenger id inside a text is
   taken out before the text can be shown: the supplier's own words must not
   carry the way to reach them. */
function redact(text) {
  return String(text === null || text === undefined ? "" : text)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, " ")
    .replace(/(https?:\/\/|www\.)\S+/gi, " ")
    .replace(/(?:\+?\d[\d\s()\-]{6,}\d)/g, " ")
    .replace(/(?:@|t\.me\/|wa\.me\/|instagram\.com\/)\S+/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/* A public text is checked for the ways to reach the supplier behind IRX's back:
   an email, a phone number, a link, a messenger handle or a QR code. Nothing is
   refused for it - the text is redacted before it is shown - but the owner sees
   it in the queue, because a supplier who tries to go round IRX is a fact about
   the file, not a typo. The signs are the one table of server/bypass.js. */
function signs(text) {
  return bypass.signs(text);
}

/* The brand of the supplier is not shown in the public words: the company name
   the file carries (and the same name without its legal-form tail, "Co",
   "Ltd", "GmbH"…) is taken out of a public text before it is shown. The
   company is never a field of the public card; this cleans the words a
   supplier wrote in the description. Nothing is refused for it. */
const LEGAL_TAIL = /\b(co|company|corp|corporation|inc|ltd|limited|llc|llp|gmbh|plc|srl|sas|bv|nv|ag|kg|og)\b\.?$/i;

function brandOf(record) {
  if (!record || typeof record !== "object") return "";
  const own = record.company || (record.private && record.private.company) || "";
  return clean(own, 160);
}

function stripBrand(text, company) {
  let out = String(text === null || text === undefined ? "" : text);
  const names = [];
  const full = clean(company, 160);
  if (full.length >= 3) names.push(full);
  let core = full;
  for (let i = 0; i < 3; i += 1) {
    const cut = core.replace(LEGAL_TAIL, "").trim();
    if (cut === core) break;
    core = cut;
    if (core.length >= 3) names.push(core);
  }
  names.sort(function (left, right) { return right.length - left.length; });
  names.forEach(function (name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), " ");
  });
  return out.replace(/\s{2,}/g, " ").trim();
}

/* A delivery-capability declaration: the levels a supplier or a product can
   deliver (EXW…DDP, the one Incoterms list in server/costing.js) and the
   certificates it names. A level outside that list is refused. The list never
   claims a capability the supplier did not write. */
function delivery(input) {
  const body = input && typeof input === "object" ? input : {};
  const found = costing.deliveryLevels(body.levels !== undefined ? body.levels : body.incoterms);
  if (!found.ok) return found;
  const rows = Array.isArray(body.certificates) ? body.certificates
    : (body.certificates ? String(body.certificates).split(/[,;]/) : []);
  const certificates = rows.map(function (one) { return clean(one, 80); })
    .filter(function (one) { return one.length >= 2; })
    .filter(function (one, index, all) { return all.indexOf(one) === index; })
    .slice(0, 20);
  return { ok: true, levels: found.levels, certificates: certificates };
}

/* A registration is only its two required answers and the private way back to
   the supplier; a country and a product are enough to open a file. */
function registration(body) {
  const product = clean(body && body.product, 120);
  const country = clean(body && body.country, 80);
  const category = clean(body && body.category, 80);
  const moq = clean(body && body.moq, 80);
  /* The name the public sees instead of the company's own name: an alias the
     supplier chose, never its identity. */
  const publicAlias = clean(body && body.publicAlias, 80);
  const description = clean(body && body.description, 600);
  const company = clean(body && body.company, 160);
  const contact = clean(body && (body.contact || body.name), 120);
  const email = clean(body && body.email, 160);
  const phone = clean(body && body.phone, 40);

  if (!product) return { ok: false, error: "the product is required" };
  if (!country) return { ok: false, error: "the country of origin is required" };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { ok: false, error: "the email is not a valid address" };
  }
  const deliver = delivery(body);
  if (!deliver.ok) return { ok: false, error: deliver.error };
  return {
    ok: true,
    record: {
      product: product,
      country: country,
      category: category,
      moq: moq,
      publicAlias: publicAlias,
      description: description,
      status: "submitted",
      flags: signs([description, category, product].join(" ")),
      levels: deliver.levels,
      certificates: deliver.certificates,
      answers: [],
      ownerId: "",
      private: { company: company, contact: contact, email: email, phone: phone }
    }
  };
}

/* The supplier answers the owner's request for information: only a file waiting
   in `needs_info` takes an answer, and the answer leaves the file
   `under_review` with the answer kept in its own history. Nothing is published
   by this act. */
function answer(record, input, who, now) {
  if (!record) return { ok: false, error: "no supplier file" };
  if (record.status !== "needs_info") {
    return { ok: false, error: "this file is not waiting for an answer: it is " + clean(record.status, 20) };
  }
  const body = input && typeof input === "object" ? input : {};
  const text = clean(body.answer !== undefined ? body.answer : body.message, 2000);
  if (text.length < 2) return { ok: false, error: "write the answer to the request for information" };
  const at = Number(now) || Date.now();
  record.answers = Array.isArray(record.answers) ? record.answers : [];
  record.answers.unshift({ at: at,
    by: clean(who && (who.id || who.name), 80) || "supplier", text: text });
  record.answers = record.answers.slice(0, 50);
  record.status = "under_review";
  record.history = Array.isArray(record.history) ? record.history : [];
  record.history.unshift({ at: at, to: "under_review",
    note: "the supplier answered the request for information" });
  record.history = record.history.slice(0, 50);
  return { ok: true, record: record, at: at };
}

/* The supplier's own view of its file: its public words, its status in both
   languages, the delivery levels and certificates it declared, the answers it
   sent and its history. Read only by the account the file is linked to. */
function viewFile(record) {
  if (!record) return null;
  return {
    id: record.id,
    code: record.code || "",
    product: record.product,
    country: record.country,
    category: record.category || "",
    moq: record.moq || "",
    publicAlias: record.publicAlias || "",
    description: record.description || "",
    status: record.status,
    statusFa: label(record.status, true),
    statusEn: label(record.status, false),
    at: record.at || 0,
    levels: (record.levels || []).slice(),
    certificates: (record.certificates || []).slice(),
    answers: (record.answers || []).map(function (one) { return Object.assign({}, one); }),
    history: (record.history || []).slice(0, 30),
    private: Object.assign({}, record.private || {})
  };
}

/* The same product from the same supplier, or the same email for the same
   product, is not a second file: it is the one already here. */
function duplicate(list, record) {
  const product = clean(record && record.product).toLowerCase();
  const country = clean(record && record.country).toLowerCase();
  const email = clean(record && record.private && record.private.email).toLowerCase();
  return (list || []).filter(function (item) {
    if (clean(item.product).toLowerCase() !== product) return false;
    if (clean(item.country).toLowerCase() !== country) return false;
    if (!email) return false;
    return clean(item.private && item.private.email).toLowerCase() === email;
  })[0] || null;
}

/* One product may come from several suppliers; the visitor sees one card for it,
   with no supplier in it, and the owner keeps every file apart. */
function project(records) {
  const out = [];
  (records || []).forEach(function (item) {
    if (!item || item.status !== "approved") return;
    const card = {};
    PUBLIC_FIELDS.forEach(function (field) {
      /* The public words carry no brand and no way to reach the supplier: the
         company name and the e-mail/phone/link are taken out of the text. */
      const brand = brandOf(item);
      let value = field === "description" || field === "publicAlias"
        ? stripBrand(item[field], brand) : clean(item[field], 200);
      value = redact(value);
      if (value) card[field] = value;
    });
    card.suppliers = 1;
    card.supplierCountBasis = "approved supplier files in the IRX showcase intake; one approved file is one supplier";
    const twin = out.filter(function (card2) {
      return card2.code === card.code ||
        (card2.product.toLowerCase() === card.product.toLowerCase() &&
          card2.country.toLowerCase() === card.country.toLowerCase());
    })[0];
    if (twin) { twin.suppliers += 1; return; }
    out.push(card);
  });
  return out;
}

/* May this status change happen? A product only reaches the showcase through
   "approved", and only the owner sets it. */
function move(record, status) {
  if (!record) return { ok: false, error: "no record" };
  if (STATUSES.indexOf(status) < 0) return { ok: false, error: "unknown status" };
  record.status = status;
  record.history = record.history || [];
  record.history.unshift({ at: Date.now(), to: status });
  return { ok: true, record: record };
}

function label(status, fa) {
  const pair = STATUS_LABEL[status];
  if (!pair) return String(status || "");
  return fa ? pair[0] : pair[1];
}

module.exports = { STATUSES: STATUSES, PUBLIC_FIELDS: PUBLIC_FIELDS, PRIVATE_FIELDS: PRIVATE_FIELDS,
  registration: registration, duplicate: duplicate, project: project, redact: redact,
  brandOf: brandOf, stripBrand: stripBrand,
  delivery: delivery, answer: answer, viewFile: viewFile,
  move: move, label: label, clean: clean, signs: signs };
