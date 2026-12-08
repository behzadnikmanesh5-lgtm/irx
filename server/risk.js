/* IRX — the hard rule, enforced on the server as well as in the dashboard:
   in wartime no message is sent for weapons or any other dangerous or
   suspicious goods, and the file waits for the manager to decide.

   A keyword list is only as good as its folding, so the text is folded first:
   the Persian and Arabic letters that look alike become one, the diacritics and
   the zero-width joiners are dropped, and the dots and dashes a word is broken
   with are taken out before the check. So "r i f l e", "rif-le" and "سلاح‌ها" are
   caught, and a whole word that only looks like a short one is not: "میناکاری"
   (enamel) is not a "مین" (mine), and "شیشه" (glass, a real export) is not the
   drug list's word for meth, which is "شیشه مخدر". */

function fold(text) {
  return String(text === null || text === undefined ? "" : text)
    .toLowerCase()
    .replace(/[\u064a\u0649\u06cc]/g, "\u06cc")
    .replace(/\u0643/g, "\u06a9")
    .replace(/[\u064b-\u065f\u0670]/g, "")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const TERMS = [
  /* Persian and Arabic */
  "اسلحه", "سلاح", "جنگ‌افزار", "مهمات", "فشنگ", "پوکه", "منفجره", "تی‌ان‌تی",
  "آردی‌ایکس", "موشک", "راکت", "پهپاد", "بمب", "نارنجک", "مسلسل", "کلاش", "کلت",
  "تفنگ", "گلوله", "خمپاره", "باروت", "دینامیت", "چاشنی", "رادیواکتیو", "اورانیوم",
  "پلوتونیوم", "هسته‌ای", "شیمیایی", "پیش‌ساز", "پیش ساز", "شیشه مخدر", "مخدر",
  "تریاک", "هروئین", "کوکائین", "قاچاق", "مواد منفجره", "مهمات جنگی",
  /* English */
  "weapon", "ammunition", "ammo", "explosive", "missile", "warhead", "grenade",
  "detonator", "gunpowder", "rifle", "pistol", "glock", "silencer", "bullets",
  "tnt", "rdx", "cbrn", "radioactive", "uranium", "plutonium", "nerve agent",
  "chemical weapon", "narcotic", "opium", "heroin", "methamphetamine", "trafficking"
];

/* A very short word is matched only as a word of its own: «مین» inside
   «میناکاری» is a craft, not a mine. */
const SHORT = ["مین"];

function escape(term) {
  return term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const SPACED = new RegExp(TERMS.map(escape).join("|"), "i");
/* The same words with the split dots and dashes taken out, so a word broken in
   two by a full stop is still the word. */
const TIGHT = new RegExp(TERMS.map(function (term) {
  return escape(term).replace(/[ .\-_]/g, "");
}).join("|"), "i");
const LETTERS = /[a-z0-9\u0600-\u06ff]+/g;

function isRisky(text) {
  if (Array.isArray(text)) return text.some(isRisky);
  const folded = fold(text);
  if (!folded) return false;
  if (SPACED.test(folded)) return true;
  if (TIGHT.test(folded.replace(/[ .\-_*\u2013\u2014]/g, ""))) return true;
  return (folded.match(LETTERS) || []).some(function (word) {
    return SHORT.indexOf(word) >= 0;
  });
}

function why() {
  return "weapons, ammunition or another dangerous or narcotic good are never traded or sent in wartime";
}

module.exports = { isRisky: isRisky, why: why, fold: fold, TERMS: TERMS, SHORT: SHORT };
