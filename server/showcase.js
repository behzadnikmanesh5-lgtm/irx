/* IRX — the supplier intake and the public showcase, in one place: the six
   statuses a product moves through, the fields a supplier may register with, and
   the projection that turns a private supplier record into the few public words a
   visitor may see. The projection is an allow-list: only the fields named here
   ever reach a public response, so a new private field cannot leak by accident.
   No dependency, no cost. */

const costing = require("./costing.js");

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
const PUBLIC_FIELDS = ["code", "product", "country", "category", "moq", "description"];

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
   the file, not a typo. */
function signs(text) {
  const value = String(text === null || text === undefined ? "" : text);
  /* A date is not a phone number: the ISO dates are taken out before the phone
     is looked for, and a phone has at least seven digits (with spaces, dashes or
     brackets between them). */
  const plain = value.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
  return {
    email: /[\w.+-]+@[\w-]+\.[\w.-]+/.test(value),
    phone: /\d(?:[\s()\-]*\d){6,}/.test(plain),
    link: /(https?:\/\/|www\.)\S+/i.test(value),
    handle: /(?:@|t\.me\/|wa\.me\/|instagram\.com\/)\S+/i.test(value),
    qr: /\bqr\b|کیو‌?آر|بارکد|barcode/i.test(value),
    price: /(?:€|\$|usd|eur|یورو|دلار)\s?\d|\d\s?(?:€|\$|usd|eur)/i.test(value)
  };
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
      const value = field === "description" ? redact(item[field]) : clean(item[field], 200);
      if (value) card[field] = value;
    });
    card.suppliers = 1;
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
  delivery: delivery, answer: answer, viewFile: viewFile,
  move: move, label: label, clean: clean, signs: signs };
