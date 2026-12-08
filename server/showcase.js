/* IRX — the supplier intake and the public showcase, in one place: the six
   statuses a product moves through, the fields a supplier may register with, and
   the projection that turns a private supplier record into the few public words a
   visitor may see. The projection is an allow-list: only the fields named here
   ever reach a public response, so a new private field cannot leak by accident.
   No dependency, no cost. */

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
   of origin the supplier declared. */
const PUBLIC_FIELDS = ["code", "product", "country", "category", "description"];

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
  return {
    email: /[\w.+-]+@[\w-]+\.[\w.-]+/.test(value),
    phone: /(?:\+?\d[\d\s()\-]{6,}\d)/.test(value),
    link: /(https?:\/\/|www\.)\S+/i.test(value),
    handle: /(?:@|t\.me\/|wa\.me\/|instagram\.com\/)\S+/i.test(value),
    qr: /\bqr\b|کیو‌?آر|بارکد|barcode/i.test(value),
    price: /(?:€|\$|usd|eur|یورو|دلار)\s?\d|\d\s?(?:€|\$|usd|eur)/i.test(value)
  };
}

/* A registration is only its two required answers and the private way back to
   the supplier; a country and a product are enough to open a file. */
function registration(body) {
  const product = clean(body && body.product, 120);
  const country = clean(body && body.country, 80);
  const category = clean(body && body.category, 80);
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
  return {
    ok: true,
    record: {
      product: product,
      country: country,
      category: category,
      description: description,
      status: "submitted",
      flags: signs([description, category, product].join(" ")),
      private: { company: company, contact: contact, email: email, phone: phone }
    }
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
  move: move, label: label, clean: clean, signs: signs };
