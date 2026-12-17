/* IRX — the central registry check: one company is one record.

   Every entry point of the registry (acquisition.discover, parties.create,
   rewards.reward) asks this one file the same question, so the API, the manager
   panel and the tests cannot come to different answers: is this company already
   in the central registry?

   The answer is one of the three states of the owner's directive (OD-18):
   - `definite`: the same company is already registered — the registration and
     any attribution to a representative are refused;
   - `probable`: it may be the same company — it goes to the manager's review,
     and no attribution and no commission is made until the manager decides;
   - `new`: nothing in the registry matches — it may be registered and its
     attribution reviewed.

   The criteria are the owner's: the official name and the aliases, the website
   domain, the registry or trade ids, the public contact (email, phone), the
   country and the area, the products and the services, and a known
   relationship between companies. A small change of name, a translated name (in
   the alias list), a registration from another country or another contact
   channel does not hide a duplicate.

   The open list of categories is data: the built-ins below and the categories
   the manager adds (kept in `meta` by server/acquisition.js), so a new valid
   category is added without a redesign.

   Pure rules: no database, no clock, no network. The caller hands the registry
   and takes the answer. */

/* The three groups of the discovery scope (OD-18): trade actors, transport and
   logistics, specialised trade services. */
const GROUPS = [
  { key: "trade", en: "Trade actors", fa: "فعالان تجارت" },
  { key: "transport", en: "Transport and logistics", fa: "حمل‌ونقل و لجستیک" },
  { key: "service", en: "Specialised trade services", fa: "خدمات تخصصی تجارت" }
];

/* The built-in categories. The list is not closed: the manager adds a category
   through `acquisition.category` (stored in `meta`), and the merged list is
   what a record names. */
const CATEGORIES = [
  { key: "buyer", group: "trade", en: "Wholesale buyer, importer or distributor",
    fa: "خریدار عمده، واردکننده یا توزیع‌کننده" },
  { key: "manufacturer", group: "trade", en: "Manufacturer, factory or industry",
    fa: "تولیدکننده، کارخانه یا صنعت" },
  { key: "supplier", group: "trade", en: "Supplier or exporter",
    fa: "تأمین‌کننده یا صادرکننده" },
  { key: "trader", group: "trade", en: "Wholesaler, trading company or merchant",
    fa: "عمده‌فروش، شرکت بازرگانی یا تاجر" },
  { key: "raw_material", group: "trade", en: "Raw materials, industrial and agricultural products",
    fa: "مواد اولیه و محصولات صنعتی و کشاورزی" },
  { key: "road_transport", group: "transport", en: "Road transport",
    fa: "حمل‌ونقل زمینی" },
  { key: "sea_transport", group: "transport", en: "Sea transport",
    fa: "حمل‌ونقل دریایی" },
  { key: "rail_transport", group: "transport", en: "Rail transport",
    fa: "حمل‌ونقل ریلی" },
  { key: "air_transport", group: "transport", en: "Air transport",
    fa: "حمل‌ونقل هوایی" },
  { key: "shipping_line", group: "transport", en: "Shipping line",
    fa: "خط کشتیرانی" },
  { key: "airline", group: "transport", en: "Airline", fa: "شرکت هواپیمایی" },
  { key: "freight_company", group: "transport", en: "Freight or cargo company",
    fa: "شرکت باربری یا کارگو" },
  { key: "forwarder", group: "transport", en: "Forwarder, carrier or transport operator",
    fa: "فورواردر، کریر یا اپراتور حمل" },
  { key: "container", group: "transport", en: "Container, bulk, reefer or special cargo",
    fa: "حمل کانتینری، فله، یخچالی یا محموله‌های خاص" },
  { key: "multimodal", group: "transport", en: "Multimodal transport and transit services",
    fa: "حمل چندوجهی و خدمات ترانزیت" },
  { key: "warehousing", group: "transport", en: "Warehousing and distribution centre",
    fa: "انبارداری و مرکز توزیع" },
  { key: "port_terminal", group: "transport", en: "Port, terminal or logistics centre",
    fa: "بندر، پایانه یا مرکز لجستیکی" },
  { key: "handling", group: "transport", en: "Loading, unloading and cargo handling",
    fa: "خدمات بارگیری، تخلیه و جابه‌جایی کالا" },
  { key: "customs_broker", group: "service", en: "Customs broker or clearance agent",
    fa: "ترخیص‌کار یا کارگزار گمرکی" },
  { key: "inspection", group: "service", en: "Inspection and quality control company",
    fa: "شرکت بازرسی و کنترل کیفیت" },
  { key: "lab_certification", group: "service", en: "Laboratory and certification services",
    fa: "آزمایشگاه و خدمات صدور گواهی" },
  { key: "insurance", group: "service", en: "Cargo and trade insurance",
    fa: "بیمهٔ باربری و تجاری" },
  { key: "packaging", group: "service", en: "Export packaging and preparation",
    fa: "بسته‌بندی و آماده‌سازی صادراتی" },
  { key: "trade_documents", group: "service", en: "Trade documents and paperwork services",
    fa: "خدمات اسناد و مدارک تجاری" },
  { key: "legal", group: "service", en: "Legal and contract services",
    fa: "خدمات حقوقی و قراردادی" },
  { key: "trade_finance", group: "service", en: "Financial and trade payment services",
    fa: "خدمات مالی و پرداخت تجاری" },
  { key: "credit", group: "service", en: "Trade finance and credit services",
    fa: "تأمین مالی و خدمات اعتباری" },
  { key: "regulatory_advisor", group: "service",
    en: "Regulations, standards and international trade advisor",
    fa: "مشاور مقررات، استاندارد و تجارت بین‌الملل" },
  { key: "other", group: "service", en: "Other supply-chain and transaction services",
    fa: "سایر خدمات زنجیرهٔ تأمین و اجرای معاملات" }
];

/* The proposed sources of the discovery engine (OD-19): free, public sources
   only, grouped by activity and, where one is limited to one country, by its
   country. `access` says what the source asks for:
   - `free_open`: open data or an open API, no key and no account;
   - `free_key`: free, but a key or an account of the owner's is needed;
   - `terms_review`: public pages whose terms restrict automated collection;
   - `paid`: no free API; a paid API or a licence would be needed.
   Every source except `free_open` needs the owner's approval of the source
   itself (`needsOwnerApproval` with its `why`); and no collection at all —
   free or not — runs without the owner's go-ahead (status `proposed`). The
   list is data: the manager adds a source with `acquisition.source` and the
   owner approves it with `acquisition.sourceApprove`. */
const SOURCES = [
  { id: "gleif", name: "GLEIF LEI records", domain: "gleif.org",
    countries: ["*"], groups: ["trade"], access: "free_open",
    license: "GLEIF open data (CC0)", why: "", note: "legal entities with an LEI" },
  { id: "wikidata", name: "Wikidata", domain: "wikidata.org",
    countries: ["*"], groups: ["trade", "transport", "service"], access: "free_open",
    license: "CC0", why: "", note: "organisations and companies (SPARQL)" },
  { id: "overpass", name: "OpenStreetMap Overpass API", domain: "overpass-api.de",
    countries: ["*"], groups: ["transport"], access: "free_open", license: "ODbL",
    why: "", note: "shops, offices and logistics POIs (fair use)" },
  /* The free alternative for Overpass (round 33): the same OpenStreetMap
     places through the Nominatim search when the main Overpass instance is at
     capacity. No key and no cost; its usage policy asks for one request per
     second at most and no bulk — this register's minimum interval and the
     day's ceiling hold it to that. */
  { id: "nominatim", name: "OpenStreetMap Nominatim", domain: "nominatim.openstreetmap.org",
    countries: ["*"], groups: ["trade", "transport", "service"], access: "free_open",
    license: "ODbL", why: "",
    note: "OSM place and office search; an alternative when Overpass is at capacity (one request per second, no bulk)" },
  { id: "comtrade", name: "UN Comtrade", domain: "comtrade.un.org",
    countries: ["*"], groups: ["trade"], access: "free_key",
    license: "UN Comtrade terms", why: "a free subscription key and the owner's account",
    note: "trade statistics" },
  { id: "companies_house", name: "UK Companies House", domain: "company-information.service.gov.uk",
    countries: ["GB"], groups: ["trade"], access: "free_key",
    license: "Open Government Licence", why: "a free API key and the owner's account",
    note: "the company register of the United Kingdom" },
  { id: "trade_gov", name: "International Trade Administration", domain: "trade.gov",
    countries: ["US"], groups: ["trade"], access: "terms_review", license: "",
    why: "the site's terms and robots must be read; the owner approves the source",
    note: "the United States trade portal" },
  { id: "gov_uk", name: "GOV.UK (trade and investment)", domain: "gov.uk",
    countries: ["GB"], groups: ["trade"], access: "terms_review", license: "",
    why: "the site's terms and robots must be read; the owner approves the source",
    note: "the United Kingdom government portal" },
  { id: "tcs_canada", name: "Trade Commissioner Service (Canada)",
    domain: "tradecommissioner.gc.ca", countries: ["CA"], groups: ["trade"],
    access: "terms_review", license: "",
    why: "the site's terms and robots must be read; the owner approves the source",
    note: "the Canadian trade service" },
  { id: "europages", name: "Europages", domain: "europages.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "kompass", name: "Kompass", domain: "kompass.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "thomasnet", name: "Thomasnet", domain: "thomasnet.com",
    countries: ["US", "CA"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "alibaba", name: "Alibaba", domain: "alibaba.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "made_in_china", name: "Made-in-China.com", domain: "made-in-china.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "indiamart", name: "IndiaMART", domain: "indiamart.com",
    countries: ["IN"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "tradeindia", name: "TradeIndia", domain: "tradeindia.com",
    countries: ["IN"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "ec21", name: "EC21", domain: "ec21.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "globalsources", name: "Global Sources", domain: "globalsources.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "go4worldbusiness", name: "Go4WorldBusiness", domain: "go4worldbusiness.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "exportersindia", name: "ExportersIndia", domain: "exportersindia.com",
    countries: ["IN"], groups: ["trade"], access: "terms_review", license: "",
    why: "the service's terms restrict automated collection; the owner decides the source" },
  { id: "maersk", name: "Maersk", domain: "maersk.com",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "public schedules; the terms restrict automated collection; the owner decides the source" },
  { id: "msc", name: "MSC", domain: "msc.com",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "public schedules; the terms restrict automated collection; the owner decides the source" },
  { id: "cma_cgm", name: "CMA CGM", domain: "cma-cgm.com",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "public schedules; the terms restrict automated collection; the owner decides the source" },
  { id: "hapag_lloyd", name: "Hapag-Lloyd", domain: "hapag-lloyd.com",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "public schedules; the terms restrict automated collection; the owner decides the source" },
  { id: "evergreen", name: "Evergreen Line", domain: "evergreen-line.com",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "public schedules; the terms restrict automated collection; the owner decides the source" },
  { id: "iata", name: "IATA (airlines and cargo)", domain: "iata.org",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "the association's public pages; the terms and the owner's approval are needed" },
  { id: "fiata", name: "FIATA (forwarders)", domain: "fiata.org",
    countries: ["*"], groups: ["transport"], access: "terms_review", license: "",
    why: "the association's public pages; the terms and the owner's approval are needed" },
  { id: "opensanctions", name: "OpenSanctions", domain: "opensanctions.org",
    countries: ["*"], groups: ["trade"], access: "terms_review",
    license: "CC BY-NC (non-commercial)",
    why: "the open data is non-commercial and an API key is needed; the owner decides" },
  { id: "google", name: "Google Search", domain: "google.com",
    countries: ["*"], groups: ["trade", "transport", "service"], access: "paid", license: "",
    why: "no free API; automated collection is against the terms; a paid API is not bought without the owner" },
  { id: "bing", name: "Bing Search", domain: "bing.com",
    countries: ["*"], groups: ["trade", "transport", "service"], access: "paid", license: "",
    why: "no free API; automated collection is against the terms; a paid API is not bought without the owner" },
  { id: "linkedin", name: "LinkedIn", domain: "linkedin.com",
    countries: ["*"], groups: ["trade"], access: "terms_review", license: "",
    why: "the terms forbid automated collection; the owner decides the source" }
];
const ACCESS = ["free_open", "free_key", "terms_review", "paid"];
const SOURCE_STATUSES = ["proposed", "approved", "rejected", "paused"];

const STATES = ["definite", "probable", "new"];
/* A record's own validation, never a party's verification: `confirmed` means
   the source and the evidence were checked, `flagged` that the record is
   incomplete, old or conflicting. */
const VALIDATION = ["unverified", "confirmed", "flagged", "suspected_duplicate", "rejected"];
const REGISTERED_BY = ["ai", "manager", "representative", "owner", "trade", "manual", "unknown"];
/* The origin of a discovered record (OD-19, round 32): a `source` record
   comes from a registered source the owner approved, with its page and its
   evidence; a `manual` record is entered by hand with its origin, its
   evidence and the person who entered it, and is no automatic discovery. */
const ORIGINS = ["source", "manual"];

/* Words that say what a company is, not which one: the legal form and the words
   of a company name that every company writes. They go out of the key, so "X
   GmbH" and "X LLC" are one name; the words "trading" and "بازرگانی" stay in,
   because they can name two different companies. */
const LEGAL_FORMS = ["gmbh", "llc", "ltd", "limited", "co", "company", "inc", "corp",
  "corporation", "plc", "sarl", "sas", "sa", "ag", "bv", "nv", "kg", "ohg", "gbr",
  "llp", "lp", "pte", "pty", "srl", "spa", "ab", "as", "oy", "aps", "kft", "zoo",
  "شرکت", "سهامی", "خاص", "عام", "محدود", "مسئولیت", "با", "گروه", "هلدینگ"];

function clean(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 200);
}

/* Letters typed as Arabic and as Persian are one letter, so «شركت» and «شرکت»
   are one name and two names cannot hide behind a keyboard. */
function unify(value) {
  return String(value)
    .replace(/[\u064A\u0649\u06CC]/g, "ی")
    .replace(/[\u0643]/g, "ک")
    .replace(/[\u0629]/g, "ه")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "ا")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[\u200C\u200D\u200E\u200F\uFEFF]/g, " ");
}

function asList(value) {
  if (Array.isArray(value)) {
    return value.map(function (one) { return clean(one, 200); }).filter(Boolean);
  }
  const one = clean(value, 400);
  return one ? [one] : [];
}

/* The key of a company name: lower case, the legal form out, punctuation and
   the double space out, a space on each side. Empty when nothing is left; a
   field that is not there is no name, never the word "undefined". */
function normalName(value) {
  if (value === null || value === undefined) return "";
  const words = unify(value).toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/)
    .filter(function (word) { return Boolean(word) && LEGAL_FORMS.indexOf(word) === -1; });
  return words.join(" ").slice(0, 160);
}

/* The one-word tokens of a name, for a probable match: "Gulf Foods" and "Foods
   Gulf" carry the same words, and so does a name with a small change of word
   order. A single one-word name is not compared this way: it is the name key. */
function tokensOf(value) {
  const key = normalName(value);
  if (!key) return [];
  const words = key.split(" ");
  return words.length >= 2 ? words.slice().sort() : [];
}

function domainOf(value) {
  let text = clean(value, 300).toLowerCase();
  if (!text) return "";
  if (text.indexOf("@") !== -1 && text.indexOf("://") === -1) text = text.split("@")[1] || "";
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  text = text.split("/")[0].split("?")[0].split("#")[0];
  text = text.replace(/:\d+$/, "").replace(/\.+$/, "").replace(/^www\./, "");
  if (text.indexOf(".") === -1 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text)) return "";
  return text.slice(0, 120);
}

function emailOf(value) {
  const text = clean(value, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) return "";
  return text;
}

function phoneOf(value) {
  const digits = clean(value, 40).replace(/[^0-9]/g, "");
  return digits.length >= 7 ? digits : "";
}

/* The registry or trade ids of a record: one list, upper case, no space. */
function idsOf(record) {
  const body = record && typeof record === "object" ? record : {};
  const out = [];
  ["registryIds", "tradeIds", "registrationIds", "registryId", "tradeId",
    "registrationId"].forEach(function (key) {
    asList(body[key]).forEach(function (one) {
      const id = one.toUpperCase().replace(/[\s-]+/g, "");
      if (id.length >= 3 && out.indexOf(id) === -1) out.push(id);
    });
  });
  return out;
}

function countryOf(value) {
  const text = clean(value, 2).toUpperCase();
  return /^[A-Z]{2}$/.test(text) ? text : "";
}

/* What one record says about its company, in the shape the comparison reads. */
function shapeOf(record) {
  const body = record && typeof record === "object" ? record : {};
  const names = [];
  [body.company, body.officialName, body.name].concat(asList(body.aliases)).forEach(function (one) {
    const key = normalName(one);
    if (key && names.indexOf(key) === -1) names.push(key);
  });
  const contact = body.contact && typeof body.contact === "object" ? body.contact
    : (body.contactPublic && typeof body.contactPublic === "object" ? body.contactPublic : {});
  const emails = [];
  [body.email, body.contactEmail, contact.email].concat(asList(body.publicEmail))
    .forEach(function (one) {
      const key = emailOf(one);
      if (key && emails.indexOf(key) === -1) emails.push(key);
    });
  const phones = [];
  [body.phone, body.contactPhone, contact.phone].concat(asList(body.publicPhone))
    .forEach(function (one) {
      const key = phoneOf(one);
      if (key && phones.indexOf(key) === -1) phones.push(key);
    });
  const domains = [];
  [body.website, body.domain, body.site].concat(asList(body.domains)).forEach(function (one) {
    const key = domainOf(one);
    if (key && domains.indexOf(key) === -1) domains.push(key);
  });
  const items = function (keys) {
    const out = [];
    keys.forEach(function (key) {
      asList(body[key]).forEach(function (one) {
        const item = normalName(one);
        if (item && out.indexOf(item) === -1) out.push(item);
      });
    });
    return out;
  };
  return {
    id: clean(body.id, 80),
    kind: clean(body.kind, 20).toLowerCase(),
    names: names,
    tokens: names.reduce(function (all, one) {
      tokensOf(one).forEach(function (token) { if (all.indexOf(token) === -1) all.push(token); });
      return all;
    }, []),
    domains: domains,
    emails: emails,
    phones: phones,
    ids: idsOf(body),
    country: countryOf(body.country),
    city: normalName(body.city || ""),
    area: normalName(body.sector || body.area || body.category || ""),
    category: clean(body.category, 60).toLowerCase(),
    products: items(["products", "product", "services", "service"]),
    related: body.relatedTo ? asList(body.relatedTo).map(function (one) {
      return { key: normalName(one), id: clean(one, 80).toUpperCase() };
    }) : []
  };
}

function shared(left, right) {
  return left.filter(function (one) { return right.indexOf(one) !== -1; });
}

function sameTokens(left, right) {
  if (!left.tokens.length || left.tokens.length !== right.tokens.length) return false;
  return left.tokens.every(function (one) { return right.tokens.indexOf(one) !== -1; });
}

/* The comparison of one candidate with one record of the registry: what is the
   same and how strong it is. A reason of `definite` refuses the registration;
   a reason of `probable` sends it to the manager. */
function compare(candidate, record) {
  const a = shapeOf(candidate);
  const b = shapeOf(record);
  const definite = [];
  const probable = [];
  const domains = shared(a.domains, b.domains);
  if (domains.length) definite.push("the same website domain (" + domains[0] + ")");
  const ids = shared(a.ids, b.ids);
  if (ids.length) definite.push("the same registry or trade id (" + ids[0] + ")");
  const emails = shared(a.emails, b.emails);
  if (emails.length) definite.push("the same public email (" + emails[0] + ")");
  const phones = shared(a.phones, b.phones);
  if (phones.length) definite.push("the same public phone (" + phones[0] + ")");
  const names = shared(a.names, b.names);
  const sameCountry = Boolean(a.country) && a.country === b.country;
  if (names.length) {
    if (sameCountry) {
      definite.push("the same name in " + a.country + " (" + names[0] + ")");
    } else {
      probable.push("the same name registered from another country (" + names[0] +
        (a.country || b.country ? ", " + (a.country || b.country) : "") + ")");
    }
  }
  if (!names.length && sameTokens(a, b)) {
    probable.push("the same name words in another order (" + a.tokens.join(" ") + ")");
  }
  const products = shared(a.products, b.products);
  if (products.length && sameCountry) {
    probable.push("the same products or services in " + a.country + " (" + products[0] + ")");
  }
  if (sameCountry && a.area && a.area === b.area) {
    probable.push("the same country and activity area (" + a.area + ")");
  }
  /* A known relationship: the candidate names a company already registered, by
     its id or by its name, or a registered company names the candidate. */
  const knownTo = function (list, other) {
    return list.some(function (one) {
      return Boolean(one) && ((other.id && one.id === clean(other.id, 80).toUpperCase()) ||
        (one.key && other.names.indexOf(one.key) !== -1));
    });
  };
  if (a.related.length && knownTo(a.related, b)) {
    probable.push("a known relationship to " + (b.id || (b.names[0] || "")));
  }
  if (b.related.length && knownTo(b.related, a)) {
    probable.push("a known relationship from " + (b.id || (b.names[0] || "")));
  }
  return { definite: definite, probable: probable };
}

/* One candidate against the whole central registry: the parties and the
   discovered leads together. An approved review (`approved` = the id of the
   company a manager allowed after the review) skips the check, because the
   manager has decided. */
function classify(candidate, registry) {
  const list = registry && typeof registry === "object" ? registry : {};
  const records = [];
  ["parties", "leads"].forEach(function (key) {
    (Array.isArray(list[key]) ? list[key] : []).forEach(function (one) {
      if (one && typeof one === "object") {
        records.push({ kind: key === "parties" ? "party" : "lead", record: one });
      }
    });
  });
  const own = clean(candidate && candidate.id, 80);
  const matched = [];
  const allDefinite = [];
  const allProbable = [];
  records.forEach(function (one) {
    if (own && one.record.id === own) return;
    const found = compare(candidate, one.record);
    if (!found.definite.length && !found.probable.length) return;
    found.definite.forEach(function (reason) {
      if (allDefinite.indexOf(reason) === -1) allDefinite.push(reason);
    });
    found.probable.forEach(function (reason) {
      if (allProbable.indexOf(reason) === -1) allProbable.push(reason);
    });
    matched.push({ kind: one.kind, id: clean(one.record.id, 80),
      company: clean(one.record.company, 160), definite: found.definite,
      probable: found.probable,
      registeredBy: clean(one.record.registeredBy, 40).toLowerCase() });
  });
  const state = allDefinite.length ? "definite"
    : (allProbable.length ? "probable" : "new");
  return {
    ok: true,
    state: state,
    reasons: state === "definite" ? allDefinite
      : (state === "probable" ? allProbable : []),
    definite: allDefinite,
    probable: state === "definite" ? [] : allProbable,
    matched: matched
  };
}

/* The owner's policy (OD-17, OD-18, OD-19): a company that AI or the manager
   registered earns no representative's introduction commission; a company
   entered by hand (a manual record, no approved source) is no AI discovery
   and no introduction either; a representative may add information or an
   opportunity about it as a new activity, and that alone is no attribution. */
function mayAttribute(record) {
  const body = record && typeof record === "object" ? record : {};
  const by = clean(body.registeredBy || body.discoveredBy, 40).toLowerCase();
  if (by === "ai" || by === "manager") {
    return { ok: false, blocked: true,
      why: "this company was registered by " + by +
        ": a representative earns no introduction commission for it" };
  }
  if (by === "manual") {
    return { ok: false, blocked: true,
      why: "this company was entered by hand: it is no AI discovery and a representative earns no introduction commission for it" };
  }
  return { ok: true, blocked: false, why: "" };
}

/* The id a claim of one company carries: the name key and the country. It is
   hashed so the key of `meta` does not carry a name. Empty when there is no
   name to claim. */
function claimOf(candidate) {
  const shape = shapeOf(candidate);
  const name = shape.names[0] || (shape.domains[0] ? "domain:" + shape.domains[0] : "");
  if (!name) return "";
  const parts = [name, shape.country || (shape.domains[0] ? "domain:" + shape.domains[0] : "")];
  return require("crypto").createHash("sha256").update(parts.join("|")).digest("hex")
    .slice(0, 24);
}

module.exports = {
  GROUPS: GROUPS,
  CATEGORIES: CATEGORIES,
  SOURCES: SOURCES,
  ACCESS: ACCESS,
  SOURCE_STATUSES: SOURCE_STATUSES,
  STATES: STATES,
  VALIDATION: VALIDATION,
  REGISTERED_BY: REGISTERED_BY,
  ORIGINS: ORIGINS,
  normalName: normalName,
  tokensOf: tokensOf,
  domainOf: domainOf,
  emailOf: emailOf,
  phoneOf: phoneOf,
  idsOf: idsOf,
  countryOf: countryOf,
  shapeOf: shapeOf,
  compare: compare,
  classify: classify,
  mayAttribute: mayAttribute,
  claimOf: claimOf
};
