/* IRX — international member and company profiles: the fields every country
   needs, the validators for them, and the management directory over the existing
   accounts, parties and conversation records.

   This is not a second registry. An individual profile is the existing account
   record (`server/accounts.js`), a company profile is the existing party record
   (`server/parties.js`), and the directory only reads them through their own
   rules. Private contact details follow the same rule as the company registry:
   only the owner, the manager and compliance see them; every other role is told
   what is withheld. */

const rbac = require("./rbac.js");

const LANGUAGES = ["fa", "en", "ar", "zh", "ru"];
const LANGUAGE_NAMES = { fa: "Persian", en: "English", ar: "Arabic", zh: "Chinese", ru: "Russian" };
/* The five names above are the initial common presets, not a whitelist: an
   interface or correspondence language is any BCP 47-like tag (en, fa, pt-BR,
   zh-Hant, az-Latn) and activation is managed in phases. */
const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const PRIVATE_ROLES = ["owner", "manager", "compliance"];
const PLACEHOLDER_FIELDS = ["name", "company", "product", "reference", "case", "date", "sender", "language"];

function text(value, max) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, max || 200);
}

function has(value, key) {
  return Boolean(value && Object.prototype.hasOwnProperty.call(value, key));
}

function cleanCountry(value) {
  const raw = text(value, 10).toUpperCase();
  if (!raw) return { ok: true, value: "" };
  if (!/^[A-Z]{2}$/.test(raw)) return { ok: false, error: "a country is a two-letter code (IR, DE, CN…)" };
  return { ok: true, value: raw };
}

function cleanLanguage(value) {
  const code = text(value, 20).toLowerCase();
  if (!code) return { ok: true, value: "" };
  if (!LANGUAGE_TAG.test(code)) {
    return { ok: false, error: "language must be a language tag such as en, fa or pt-BR" };
  }
  return { ok: true, value: code };
}

function cleanPhone(value) {
  const phone = text(value, 40);
  if (!phone) return { ok: true, value: "" };
  if (!/^[0-9+()\-.\s]{5,40}$/.test(phone)) {
    return { ok: false, error: "a phone number may contain digits, +, spaces and punctuation only" };
  }
  return { ok: true, value: phone };
}

function cleanEmail(value) {
  const email = text(value, 160).toLowerCase();
  if (!email) return { ok: true, value: "" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "a valid email address is required" };
  return { ok: true, value: email };
}

function list(value, max, limit) {
  const raw = Array.isArray(value) ? value : (value === undefined || value === null ? [] : String(value).split(/[\n,;]+/));
  const out = [];
  raw.forEach(function (one) {
    const item = text(one, max || 120);
    if (item && out.indexOf(item) === -1) out.push(item);
  });
  return out.slice(0, limit || 40);
}

function sourceOf(input) {
  const body = input && typeof input === "object" ? input : {};
  const nested = body.profile && typeof body.profile === "object" ? body.profile : null;
  return nested ? { body: body, src: nested } : { body: body, src: body };
}

function pick(src, body, key, max) {
  if (has(src, key)) return text(src[key], max);
  if (has(body, key)) return text(body[key], max);
  return undefined;
}

/* The individual member profile. It is stored on the account record itself. */
function cleanIndividualProfile(input, base) {
  const from = sourceOf(input);
  const src = from.src;
  const body = from.body;
  const old = base && typeof base === "object" ? base : {};
  const out = Object.assign({}, old);
  const keys = ["fullName", "country", "city", "address", "postalCode", "phone",
    "language", "businessActivity", "businessRole"];
  const caps = { fullName: 80, country: 10, city: 80, address: 200, postalCode: 20,
    phone: 40, language: 20, businessActivity: 160, businessRole: 120 };
  for (const key of keys) {
    const value = pick(src, body, key, caps[key]);
    if (value !== undefined) out[key] = value;
  }
  if (out.fullName !== undefined && out.fullName && out.fullName.length < 2) {
    return { ok: false, error: "a full name needs at least two characters" };
  }
  const country = cleanCountry(out.country);
  if (!country.ok) return country;
  out.country = country.value;
  const language = cleanLanguage(out.language);
  if (!language.ok) return language;
  out.language = language.value || "en";
  const phone = cleanPhone(out.phone);
  if (!phone.ok) return phone;
  out.phone = phone.value;
  out.fullName = text(out.fullName, 80);
  out.city = text(out.city, 80);
  out.address = text(out.address, 200);
  out.postalCode = text(out.postalCode, 20);
  out.businessActivity = text(out.businessActivity, 160);
  out.businessRole = text(out.businessRole, 120);
  return { ok: true, profile: out };
}

/* The company profile. It is stored on the existing party record as `profile`;
   the company's own name, country and contact stay in their existing fields. */
function cleanCompanyProfile(input, base, fallback) {
  const from = sourceOf(input);
  const src = from.src;
  const body = from.body;
  const old = base && typeof base === "object" ? base : {};
  const fallbackObj = fallback && typeof fallback === "object" ? fallback : {};
  const out = Object.assign({}, old);
  const strings = ["tradingName", "registrationNumber", "address", "city", "region",
    "postalCode", "website", "representativeName", "representativePosition",
    "businessEmail", "businessPhone", "preferredLanguage"];
  const caps = { tradingName: 160, registrationNumber: 80, address: 200, city: 80,
    region: 80, postalCode: 20, website: 300, representativeName: 120,
    representativePosition: 120, businessEmail: 160, businessPhone: 40, preferredLanguage: 20 };
  for (const key of strings) {
    const value = pick(src, body, key, caps[key]);
    if (value !== undefined) out[key] = value;
  }
  if (pick(src, body, "language", 20) !== undefined) out.preferredLanguage = pick(src, body, "language", 20);
  if (pick(src, body, "address", 200) === undefined &&
      pick(src, body, "headquartersAddress", 200) !== undefined) {
    out.address = pick(src, body, "headquartersAddress", 200);
  }
  if (pick(src, body, "businessActivities", 120) !== undefined) {
    out.businessActivities = list(src.businessActivities !== undefined ? src.businessActivities : body.businessActivities, 120, 20);
  }
  if (pick(src, body, "productsServices", 120) !== undefined) {
    out.productsServices = list(src.productsServices !== undefined ? src.productsServices : body.productsServices, 120, 40);
  }
  if (pick(src, body, "productsOrServices", 120) !== undefined) {
    out.productsServices = list(src.productsOrServices !== undefined ? src.productsOrServices : body.productsOrServices, 120, 40);
  }
  if (pick(src, body, "country", 10) !== undefined || pick(src, body, "registrationCountry", 10) !== undefined) {
    const reg = cleanCountry(pick(src, body, "registrationCountry", 10) || pick(src, body, "country", 10));
    if (!reg.ok) return reg;
    out.registrationCountry = reg.value || out.registrationCountry || "";
  }
  if (!out.registrationCountry) out.registrationCountry = fallbackObj.country || "";
  if (!out.city) out.city = fallbackObj.city || "";
  if (!out.website) out.website = fallbackObj.website || "";
  if (!out.businessEmail) out.businessEmail = (fallbackObj.contact && fallbackObj.contact.email) || "";
  if (!out.businessPhone) out.businessPhone = (fallbackObj.contact && fallbackObj.contact.phone) || "";
  const reg = cleanCountry(out.registrationCountry);
  if (!reg.ok) return reg;
  out.registrationCountry = reg.value;
  const lang = cleanLanguage(out.preferredLanguage);
  if (!lang.ok) return lang;
  out.preferredLanguage = lang.value;
  const email = cleanEmail(out.businessEmail);
  if (!email.ok) return email;
  out.businessEmail = email.value;
  const phone = cleanPhone(out.businessPhone);
  if (!phone.ok) return phone;
  out.businessPhone = phone.value;
  out.businessActivities = list(out.businessActivities, 120, 20);
  out.productsServices = list(out.productsServices, 120, 40);
  for (const key of ["tradingName", "registrationNumber", "address", "city", "region",
    "postalCode", "website", "representativeName", "representativePosition"]) {
    out[key] = text(out[key], caps[key]);
  }
  return { ok: true, profile: out };
}

function privateRole(who) {
  return PRIVATE_ROLES.indexOf(text(who && who.role, 20)) !== -1;
}

function countStats(rows, key, value) {
  const stats = { total: 0, open: 0, pending: 0, replied: 0, closed: 0,
    unanswered: 0, pendingFollowUps: 0, overdueFollowUps: 0, lastAt: 0 };
  const today = new Date().toISOString().slice(0, 10);
  rows.forEach(function (one) {
    if (!one) return;
    const keyValue = key === "member" ? one.memberId : one.partyId;
    if (keyValue !== value) return;
    stats.total += 1;
    if (one.status === "open") stats.open += 1;
    if (one.status === "pending") stats.pending += 1;
    if (one.status === "replied") stats.replied += 1;
    if (one.status === "closed") stats.closed += 1;
    if (one.status !== "closed" && (one.status === "open" || one.unanswered === true)) stats.unanswered += 1;
    if (one.followUp && !one.followUp.done) {
      stats.pendingFollowUps += 1;
      if (one.followUp.due && one.followUp.due < today) stats.overdueFollowUps += 1;
    }
    const at = Number(one.updated || one.created || 0);
    if (at > stats.lastAt) stats.lastAt = at;
  });
  return stats;
}

/* The management directory: search members and companies across countries, and
   filter by city, role, language and registration status. It reads only the
   views its caller's own modules already scoped. */
function directory(input) {
  const body = input && typeof input === "object" ? input : {};
  const who = body.who || {};
  const filters = body.filters && typeof body.filters === "object" ? body.filters : {};
  const q = text(filters.q, 120).toLowerCase();
  const country = text(filters.country, 2).toUpperCase();
  const city = text(filters.city, 80).toLowerCase();
  const role = text(filters.role, 20).toLowerCase();
  const language = text(filters.language, 20).toLowerCase();
  const status = text(filters.status, 20).toLowerCase();
  const kind = text(filters.kind, 20).toLowerCase();
  const priv = privateRole(who);
  const accounts = Array.isArray(body.accounts) ? body.accounts : [];
  const companies = Array.isArray(body.companies) ? body.companies : [];
  const conversations = Array.isArray(body.conversations) ? body.conversations : [];
  const companyById = {};
  companies.forEach(function (one) { if (one && one.id) companyById[String(one.id)] = one; });

  function memberStatus(account) {
    if (!account) return "";
    if (account.pending) return "pending";
    if (account.active === false) return "suspended";
    return "active";
  }

  function matchText(fields, needle) {
    if (!needle) return true;
    return fields.some(function (one) {
      return String(one || "").toLowerCase().indexOf(needle) !== -1;
    });
  }

  const memberRows = accounts.map(function (acc) {
    const profile = acc && acc.profile && typeof acc.profile === "object" ? acc.profile : {};
    const company = companyById[String((acc && acc.partyId) || "")] || null;
    const summary = countStats(conversations, "member", String((acc && acc.id) || ""));
    const row = {
      id: acc.id, name: acc.name, role: acc.role, registrationStatus: memberStatus(acc),
      active: Boolean(acc.active), pending: Boolean(acc.pending),
      mfa: Boolean(acc.mfa), created: Number(acc.created || 0),
      partyId: (acc && acc.partyId) || "",
      company: company ? { id: company.id, company: company.company,
        officialName: company.officialName, kind: company.kind,
        country: company.country, city: company.city, status: company.status } : null,
      language: profile.language || "",
      country: profile.country || "",
      city: profile.city || "",
      conversations: summary,
      contactWithheld: !priv
    };
    if (priv) {
      row.email = acc.email || "";
      row.profile = Object.assign({}, profile);
    } else {
      row.profile = {
        fullName: profile.fullName || acc.name || "",
        country: profile.country || "", city: profile.city || "",
        language: profile.language || "",
        businessActivity: profile.businessActivity || "",
        businessRole: profile.businessRole || ""
      };
    }
    return row;
  }).filter(function (row) {
    if (country && String(row.country || "").toUpperCase() !== country) return false;
    if (city && String(row.city || "").toLowerCase().indexOf(city) === -1) return false;
    if (role && String(row.role || "").toLowerCase() !== role) return false;
    if (language && String(row.language || "").toLowerCase() !== language) return false;
    if (status && String(row.registrationStatus || "").toLowerCase() !== status) return false;
    if (!matchText([row.name, row.email, row.country, row.city, row.partyId,
      row.company && row.company.company,
      row.profile && row.profile.businessActivity,
      row.profile && row.profile.businessRole], q)) return false;
    return true;
  });

  const companyRows = companies.map(function (c) {
    const profile = c && c.profile && typeof c.profile === "object" ? c.profile : {};
    const summary = countStats(conversations, "company", String((c && c.id) || ""));
    const row = Object.assign({}, c, {
      registrationStatus: c.status || "",
      language: profile.preferredLanguage || "",
      conversations: summary,
      contactWithheld: !priv
    });
    if (!priv) {
      row.profile = {
        tradingName: profile.tradingName || "",
        registrationCountry: profile.registrationCountry || c.country || "",
        businessActivities: Array.isArray(profile.businessActivities) ? profile.businessActivities.slice() : [],
        productsServices: Array.isArray(profile.productsServices) ? profile.productsServices.slice() : [],
        preferredLanguage: profile.preferredLanguage || ""
      };
      delete row.contact;
      delete row.accounts;
      delete row.history;
    }
    return row;
  }).filter(function (row) {
    if (kind && String(row.kind || "").toLowerCase() !== kind) return false;
    if (country && String(row.country || "").toUpperCase() !== country) return false;
    if (city && String(row.city || "").toLowerCase().indexOf(city) === -1) return false;
    if (language && String(row.language || "").toLowerCase() !== language) return false;
    if (status && String(row.registrationStatus || "").toLowerCase() !== status) return false;
    if (!matchText([row.company, row.officialName, row.id, row.country, row.city,
      row.website, row.profile && row.profile.tradingName,
      row.profile && row.profile.registrationNumber,
      row.profile && row.profile.businessActivities && row.profile.businessActivities.join(" "),
      row.profile && row.profile.productsServices && row.profile.productsServices.join(" ")], q)) return false;
    return true;
  });

  return { ok: true, storage: text(body.storage, 20), filters: {
      q: q, country: country, city: city, role: role, language: language,
      status: status, kind: kind },
    privateFields: priv,
    counts: {
      members: memberRows.length,
      companies: companyRows.length,
      openConversations: conversations.filter(function (one) { return one && one.status !== "closed"; }).length,
      pendingFollowUps: conversations.filter(function (one) { return one && one.followUp && !one.followUp.done; }).length
    },
    members: memberRows.slice(0, 500),
    companies: companyRows.slice(0, 500) };
}

module.exports = {
  LANGUAGES: LANGUAGES, LANGUAGE_NAMES: LANGUAGE_NAMES, LANGUAGE_TAG: LANGUAGE_TAG,
  PRIVATE_ROLES: PRIVATE_ROLES,
  PLACEHOLDER_FIELDS: PLACEHOLDER_FIELDS,
  cleanIndividualProfile: cleanIndividualProfile,
  cleanCompanyProfile: cleanCompanyProfile,
  directory: directory,
  cleanCountry: cleanCountry,
  cleanLanguage: cleanLanguage,
  cleanPhone: cleanPhone,
  cleanEmail: cleanEmail,
  list: list,
  text: text
};
