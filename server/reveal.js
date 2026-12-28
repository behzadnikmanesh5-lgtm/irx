/* IRX — the one staged-disclosure rule: how much of a record may be released,
   to whom, and at which point of the deal. One ladder, read by every module and
   by every page, so no two places can disagree about what may leave.

   The ladder (from the least to the most a record shows):
   - `public` — the trade facts of a record, as a visitor reads them: the
     product, the quantity, the path, the delivery terms. Never a company, never
     a registry fact, never a way to reach anybody;
   - `alias` — the alias a company chose and its own market (country, region,
     category), and the description of the goods a matched account reads;
   - `identity` — the legal name, the registry facts, the documents and the
     payment record of a case, once there is an exchange to speak of;
   - `contact` — the contact details, and the buyer's own target price and
     budget, once the deal is made.

   What is enforced here, not in a page:
   - one table of levels and one table of fields per kind of subject: a field is
     released only at the level the table gives it, and a module may narrow its
     own list but never widen this one;
   - the level of a case is the higher of the step it reached (server/request.js
     is the one list of steps) and the facts its own record proves: a supplier on
     the case is the alias rung, an offer on it the identity rung, a chosen offer
     the contact rung. A record whose step is unknown is read at the public rung;
   - the contact details of a company are not a field of the ladder at any
     level: no disclosure releases them;
   - `check` refuses a field of a later level with the level it waits for, so the
     one message a caller reads is the same whatever the module;
   - `project` is the allow-list a public answer is built from, so a field added
     to a record cannot leak by carrying a new name.

   The written policy also states the anti-circumvention side of the same rule
   (server/bypass.js and the one queue of server/evidence.js): the parts of each
   family that are scanned, the signs that hold a record, and the one limit that
   is real — a picture's pixels are not decoded. Nothing here stores anything and
   nothing calls a model. */

const request = require("./request.js");
const bypass = require("./bypass.js");
const evidence = require("./evidence.js");

const VERSION = 1;

/* The four levels, in one order. A field of a level is carried by every level
   above it, so a ladder is read from the left. */
const LEVELS = ["public", "alias", "identity", "contact"];

const LEVEL_TEXT = {
  public: {
    fa: "عمومی",
    en: "public",
    allowsFa: "همان چیزی که یک بازدیدکننده می‌بیند: کالا، مقدار، مسیر و شرط‌های تحویل؛ هرگز نام شرکت، واقعیت رجیستری یا راه تماس.",
    allowsEn: "What a visitor reads: the goods, the quantity, the path and the delivery terms; never a company, a registry fact or a way to reach anybody."
  },
  alias: {
    fa: "نام مستعار",
    en: "alias",
    allowsFa: "نام مستعارِ انتخابی یک شرکت و بازار خودش (کشور، حوزه، دسته)، و شرح کالایی که یک حساب تطبیق‌شده می‌خواند؛ نام حقوقی و تماس نه.",
    allowsEn: "The alias a company chose and its own market (country, region, category), and the description of the goods a matched account reads; never the legal name or a contact."
  },
  identity: {
    fa: "هویت",
    en: "identity",
    allowsFa: "نام حقوقی، واقعیت‌های رجیستری، سندها و سابقهٔ پرداخت یک پرونده، وقتی میان دو طرف تبادلی هست؛ تماس هنوز نه.",
    allowsEn: "The legal name, the registry facts, the documents and the payment record of a case, once there is an exchange; still no contact."
  },
  contact: {
    fa: "تماس",
    en: "contact",
    allowsFa: "اطلاعات تماس، و هدف قیمت و بودجهٔ خود خریدار، وقتی معامله ساخته شده است؛ و تماس هم فقط با یک رکورد افشای نام‌برده.",
    allowsEn: "The contact details, and the buyer's own target price and budget, once the deal is made; and the contact only through a named disclosure record."
  }
};

/* The step of a case and the level it proves. The steps are the seventeen of
   server/request.js; a step that is not in the list is read at the public rung.
   The ladder is monotone along the road: it never goes back as the case moves. */
const STAGE_LEVEL = {
  received: "public",
  buyer_check: "public",
  validated: "public",
  sourcing: "alias",
  supplier_check: "alias",
  quotes: "alias",
  offer_prepared: "alias",
  negotiating: "identity",
  agreed: "identity",
  risk_documents: "identity",
  contract: "contact",
  inspection: "contact",
  logistics: "contact",
  delivery: "contact",
  result: "contact",
  commission: "contact",
  closed: "contact"
};

/* The fields each kind of subject adds at each level. The ladder of a subject is
   read from the left: `public` carries its own fields, `alias` those and the ones
   it adds, and so on. The top of a disclosure's ladder is exactly the allow-list
   the disclosure module already had, so this table narrows that list and never
   widens it. */
const LADDERS = {
  /* A case: the goods and the delivery terms go out first, the description of
     the goods to a matched account, the payment record and the documents once
     there is an offer, and the buyer's own target price and budget last. */
  request: {
    public: ["code", "product", "qty", "unit", "currency", "path", "originCountry",
      "destCountry", "port", "incoterm", "deliveryPlace", "deliveryWindow", "dueDate",
      "status"],
    alias: ["quality", "packing"],
    identity: ["paymentTerms", "payment", "documents"],
    contact: ["targetPrice", "budget"],
    noteEn: "a case adds the description of its goods at the alias rung, its payment record and documents at the identity rung, and the buyer's own target price and budget at the contact rung",
    noteFa: "پرونده در مرحلهٔ نام مستعار شرح کالا، در مرحلهٔ هویت سابقهٔ پرداخت و سندها، و در مرحلهٔ تماس هدف قیمت و بودجهٔ خریدار را می‌افزاید"
  },
  /* A company: its market first, its legal identity next — and never a contact,
     which is not a field of this ladder at any level. */
  party: {
    public: [],
    alias: ["country", "city", "sector", "category", "subcategory", "group", "path",
      "levels", "status"],
    identity: ["company", "officialName", "aliases", "website", "certificates", "products"],
    contact: [],
    noteEn: "a company's contact details are not a field of this ladder at any rung: they are released by the contact record and by no disclosure",
    noteFa: "اطلاعات تماس یک شرکت در هیچ مرحله‌ای از این نردبان نیست: آن را رکورد تماس آزاد می‌کند و هیچ افشایی"
  },
  /* The three public faces of the site: a product listing, a local market
     invitation and a banner. Each has one rung and no other. */
  listing: {
    public: ["id", "code", "product", "country", "category", "publicAlias", "taxonomy",
      "path", "description", "moq", "unit", "specs", "levels", "status", "publishedAt",
      "views", "inquiries", "rank", "suppliers", "supplierCountBasis"],
    alias: [],
    identity: [],
    contact: [],
    noteEn: "a published listing has one face and no other: the same words reach every visitor, and the count of suppliers behind it is a number, never a name",
    noteFa: "فهرست منتشرشده یک چهره دارد و نه بیشتر: همان واژه‌ها به هر بازدیدکننده می‌رسد، و شمار تأمین‌کنندگان پشت آن یک عدد است، هرگز یک نام"
  },
  invite: {
    public: ["id", "alias", "country", "region", "product", "status", "at"],
    alias: [],
    identity: [],
    contact: [],
    noteEn: "a local market invitation is shown under its alias only, with no company, contact or campaign",
    noteFa: "دعوت بازار محلی فقط با نام مستعارش نشان داده می‌شود، بی شرکت، تماس یا کمپین"
  },
  banner: {
    public: ["id", "title", "placement", "starts", "ends"],
    alias: [],
    identity: [],
    contact: [],
    noteEn: "a banner carries its words and its own days, never the owner who recorded it or its note",
    noteFa: "بنر واژه‌ها و روزهای خودش را دارد، هرگز مالک ثبت‌کننده یا یادداشتش را"
  },
  /* A service provider's public profile (server/providers.js). */
  provider: {
    public: ["id", "name", "country", "kinds", "rating", "licence", "details"],
    alias: [],
    identity: [],
    contact: [],
    noteEn: "a provider's public profile names no contact, no e-mail and no phone",
    noteFa: "پروفایل عمومی ارائه‌دهنده هیچ تماس، ایمیل یا تلفنی ندارد"
  }
};

const KINDS = Object.keys(LADDERS);

/* The families the bypass scan covers and the parts of each that it reads. The
   list of families is the one the held evidence queue holds (server/evidence.js),
   so the written policy and the queue cannot disagree. */
const SCANNED_PARTS = {
  messages: ["text"],
  negotiations: ["text"],
  contracts: ["title", "terms", "text", "obligations"],
  documents: ["text", "fileName", "metadata", "body"],
  disclosures: ["text"]
};

const LIMITS = [
  "a picture's pixels are not decoded: a QR code or a logo drawn inside an image is held only when its file name, its text metadata or the words of its body carry the sign"
];

const RULES = [
  "one ladder for every module: a field is released only at the level this table gives it, and a module narrows its own list rather than widening this one",
  "a case carries no step it has not reached: its level is the higher of its step and the facts its own record proves — a supplier on it is the alias rung, an offer on it the identity rung, a chosen offer the contact rung",
  "a record whose step is unknown is read at the public rung, not at the widest one",
  "the contact details of a company are not a field of this ladder at any rung: no disclosure releases them",
  "every public answer is the public rung of its kind, so a private field cannot leak by carrying a new name",
  "the words of a released field are read by the one bypass scan before anything leaves, and a sign holds the release of a record until the owner, the manager or compliance decides it",
  "the same scan covers a message, a negotiation message, a contract version, a document (and the words of its image) and a disclosure, and one queue holds what it held",
  "a held record is released or rejected once, with its reason when rejected, and the decision is written in the Audit trail"
];

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 160);
}

function levelIndex(level) {
  return LEVELS.indexOf(text(level, 20).toLowerCase());
}

/* The higher of two levels: a case that gained a supplier cannot lose the alias
   rung by being read again. */
function higher(left, right) {
  return levelIndex(left) >= levelIndex(right) ? left : right;
}

function adds(kind, level) {
  const ladder = LADDERS[text(kind, 20).toLowerCase()];
  if (!ladder || levelIndex(level) === -1) return [];
  return (ladder[text(level, 20).toLowerCase()] || []).slice();
}

/* Every field a level carries: its own and those of the levels below it. */
function fields(kind, level) {
  const ladder = LADDERS[text(kind, 20).toLowerCase()];
  const at = levelIndex(level);
  if (!ladder || at === -1) return [];
  const out = [];
  LEVELS.slice(0, at + 1).forEach(function (name) {
    (ladder[name] || []).forEach(function (field) {
      if (out.indexOf(field) === -1) out.push(field);
    });
  });
  return out;
}

/* The first level at which a field is released, or "" when the ladder of that
   kind never carries it. */
function needed(kind, field) {
  const name = text(field, 40);
  const found = LEVELS.filter(function (level) { return adds(kind, level).indexOf(name) !== -1; })[0];
  return found || "";
}

/* The step a case reached, from the one list of steps. A record whose status is
   a side state (on hold, cancelled, lost, disputed) is read by its step number. */
function stepOf(record) {
  const row = record && typeof record === "object" ? record : {};
  const status = text(row.status, 40);
  if (request.STEPS.indexOf(status) !== -1) return status;
  const saved = Number(row.step);
  if (Number.isSafeInteger(saved) && saved >= 0 && saved < request.STEPS.length) {
    return request.STEPS[saved];
  }
  return "";
}

/* The level a case carries, from its step and from the facts on it. */
function caseLevel(record) {
  const row = record && typeof record === "object" ? record : {};
  const step = stepOf(row);
  let level = STAGE_LEVEL[step] || "public";
  const offers = Array.isArray(row.offers) ? row.offers : [];
  const suppliers = Array.isArray(row.suppliers) ? row.suppliers : [];
  const chosen = offers.filter(function (one) {
    return one && text(one.status, 20).toLowerCase() === "chosen";
  }).length > 0;
  if (chosen) return higher(level, "contact");
  if (offers.length) return higher(level, "identity");
  if (suppliers.length) return higher(level, "alias");
  return level;
}

/* The level of one subject. A case is read by its own road; a company's file is
   released at the identity rung (its contact is never a field); the public faces
   of the site are always the public rung. */
function levelOf(kind, record) {
  const name = text(kind, 20).toLowerCase();
  if (name === "request") return caseLevel(record);
  if (name === "party") return "identity";
  if (LADDERS[name]) return "public";
  return "";
}

/* Is every one of these fields released at this level? A field of a later level
   is refused with the level it waits for, in the one message every module
   answers with. */
function check(kind, level, list) {
  const name = text(kind, 20).toLowerCase();
  if (!LADDERS[name]) {
    return { ok: false, status: 400, level: "", outside: [],
      error: "the subject kind is one of: " + KINDS.join(", ") };
  }
  const at = text(level, 20).toLowerCase();
  if (levelIndex(at) === -1) {
    return { ok: false, status: 400, level: "", outside: [],
      error: "the level is one of: " + LEVELS.join(", ") };
  }
  const wanted = (Array.isArray(list) ? list : []).map(function (one) {
    return text(one, 40);
  }).filter(Boolean);
  const carried = fields(name, at);
  const outside = wanted.filter(function (field) { return carried.indexOf(field) === -1; });
  if (!outside.length) return { ok: true, level: at, fields: carried };
  const waiting = outside.map(function (field) {
    const later = needed(name, field);
    return later
      ? field + " is released only at the " + later + " level"
      : field + " is not a field of a " + name + " at any level";
  });
  return { ok: false, status: 400, level: at, outside: outside,
    error: "at the " + at + " level a " + name + " releases: " + carried.join(", ") +
      "; " + waiting.join(", ") };
}

/* The allow-list projection: only the fields this level carries, and nothing of
   a field the record does not have. */
function project(kind, level, record) {
  const row = record && typeof record === "object" ? record : {};
  const out = {};
  fields(kind, level).forEach(function (field) {
    if (row[field] !== undefined) out[field] = row[field];
  });
  return out;
}

/* The stages of a case with the rung each proves, in the order of the road. */
function stages() {
  return request.STEPS.map(function (step, index) {
    return { step: step, index: index, level: STAGE_LEVEL[step] || "public" };
  });
}

/* What the bypass scan covers, read from the one table of signs and the one list
   of families the held queue holds. */
function coverage() {
  const parts = {};
  evidence.KINDS.forEach(function (kind) {
    parts[kind] = (SCANNED_PARTS[kind] || []).slice();
  });
  return { families: evidence.KINDS.slice(), parts: parts,
    signs: bypass.SIGNS.slice(), hold: bypass.HOLD.slice(), sources: bypass.SOURCES.slice(),
    limits: LIMITS.slice() };
}

/* The written policy: the levels with what each allows, the steps of a case with
   their rung, every kind with the fields it adds at each rung, the rules in one
   list, and the coverage of the bypass scan. */
function policy() {
  return {
    ok: true,
    version: VERSION,
    levels: LEVELS.map(function (key) {
      return { key: key, fa: LEVEL_TEXT[key].fa, en: LEVEL_TEXT[key].en,
        allowsFa: LEVEL_TEXT[key].allowsFa, allowsEn: LEVEL_TEXT[key].allowsEn,
        carries: fields("request", key).length + fields("party", key).length };
    }),
    stages: stages(),
    kinds: KINDS.map(function (kind) {
      const ladder = LADDERS[kind];
      return { kind: kind,
        adds: LEVELS.reduce(function (out, level) {
          out[level] = (ladder[level] || []).slice();
          return out;
        }, {}),
        fields: LEVELS.reduce(function (out, level) {
          out[level] = fields(kind, level);
          return out;
        }, {}),
        noteFa: ladder.noteFa || "", noteEn: ladder.noteEn || "" };
    }),
    rules: RULES.slice(),
    bypass: coverage()
  };
}

/* The one sentence a refusal carries, with the step the record stands on when
   the caller knows it. */
function refused(kind, level, stage, checked) {
  const where = stage
    ? "at step " + stage + " (the " + level + " level)"
    : "at the " + level + " level";
  const later = (checked && checked.outside ? checked.outside : []).map(function (field) {
    const wait = needed(kind, field);
    return wait
      ? field + " is released only at the " + wait + " level"
      : field + " is not a field of a " + kind + " at any level";
  });
  return where + " a " + kind + " releases: " + fields(kind, level).join(", ") + "; " +
    later.join(", ");
}

function forget() {
  /* Nothing is kept here: the rule is read, never stored. */
}

module.exports = {
  VERSION: VERSION, LEVELS: LEVELS, STAGE_LEVEL: STAGE_LEVEL, LADDERS: LADDERS,
  KINDS: KINDS, RULES: RULES, LIMITS: LIMITS,
  adds: adds, fields: fields, needed: needed, stepOf: stepOf, caseLevel: caseLevel,
  levelOf: levelOf, check: check, project: project, refused: refused,
  stages: stages, coverage: coverage, policy: policy, higher: higher,
  levelIndex: levelIndex, forget: forget
};
