/* IRX — Persian to English for trade messages. With AI_API_KEY the text goes to
   a language model; without it a trade template writes the letter, so nothing is
   sent before you have seen the English. */

const ai = require("./ai.js");

const WORDS = {
  "سلام": "hello", "قیمت": "price", "استعلام": "price request", "پسته": "pistachios",
  "زعفران": "saffron", "خرما": "dates", "فرش": "rugs", "گلیم": "kilim",
  "پلیمر": "polymers", "قیر": "bitumen", "متانول": "methanol", "کود": "fertiliser",
  "مس": "copper", "سفال": "ceramics", "نمونه": "sample", "عکس": "photograph",
  "کاتالوگ": "catalogue", "همکاری": "cooperation", "محموله": "shipment",
  "کیفیت": "quality", "تن": "ton", "کیلو": "kg", "مذاکره": "negotiation",
  "تلگرام": "Telegram", "ارسال": "delivery", "پیش‌فاکتور": "proforma invoice",
  "بسته‌بندی": "packing", "بندر": "port", "تأمین": "supply", "کارخانه": "factory",
  "پیشنهاد": "offer", "قیمت تمام‌شده": "landed price", "حمل": "freight",
  "بیمه": "insurance", "تیل": "for", "شما": "you", "ما": "we"
};

const PRODUCTS = [
  ["پسته", "pistachios"], ["زعفران", "saffron"], ["خرما", "dates"],
  ["فرش", "rugs"], ["گلیم", "kilim"], ["قیر", "bitumen"],
  ["پلیمر", "polymers"], ["متانول", "methanol"], ["کود", "fertiliser"],
  ["مس", "copper"], ["سفال", "ceramics"], ["سنگ آهن", "iron ore"]
];

const SITE = "https://raw.githack.com/behzadnikmanesh5-lgtm/irx/main/index.html";

function words(fa) {
  return String(fa || "").split(/\s+/).map(function (word) {
    const clean = word.replace(/[.,!?؛،«»"]/g, "");
    let out = WORDS[clean];
    if (!out) {
      PRODUCTS.forEach(function (pair) {
        if (clean === pair[0]) out = pair[1];
      });
    }
    return out ? word.replace(clean, out) : clean;
  }).join(" ");
}

function template(text) {
  let product = "";
  PRODUCTS.forEach(function (pair) {
    if (String(text).indexOf(pair[0]) !== -1) product = pair[1];
  });

  const head = "Dear Sir or Madam,\n\n";
  const sign = "\n\nKind regards,\nBehzad Nikmanesh — IRX\nYour Trade Partner in Iran\n" + SITE;

  if (/قیمت|استعلام|نرخ|پیشنهاد/.test(text)) {
    return head + "We are IRX, an independent sourcing and trade house in Iran. Please send us your best price and terms for " +
      (product || "the goods you sell") + ", with the quantity, packing and the destination port. " +
      "We reply with a proforma within two working days." + sign;
  }

  if (/همکاری|نمایندگی|تأمین/.test(text)) {
    return head + "We are IRX, an independent sourcing and trade representation house in Iran, working with producers and suppliers across the country. " +
      "We would like to work with you as our supplier for " + (product || "the goods you make") +
      ". Could you send your product list, capacity, packing and the FOB price?" + sign;
  }

  if (/نمونه|عکس|کاتالوگ/.test(text)) {
    return head + "Could you send a sample, photographs and the specification sheet for " + (product || "the goods") +
      ", with the minimum order and the lead time?" + sign;
  }

  return head + words(text) + sign;
}

async function toEnglish(text) {
  const clean = String(text || "").trim();
  if (!clean) return "";

  /* Through the one gateway, like the assistant: the model, its budget and its
     health are decided in one place, and the cost of a translation is counted
     there too. A failure falls back to the trade template, as it always did. */
  const answer = await ai.ask({
    task: "translate",
    system: "You write the English of a Persian trade message for an Iranian sourcing company, IRX. Keep it short, polite and businesslike, ready to send to a supplier or a buyer. No commentary, only the English message.",
    messages: [{ role: "user", content: clean.slice(0, 4000) }],
    maxTokens: 600,
    temperature: 0.3,
    timeoutMs: 8000
  });
  if (answer.ok) return answer.text;

  return template(clean);
}

module.exports = { toEnglish: toEnglish, template: template, words: words };
