/* IRX — the assistant, answered through the one gateway.

   Every model request goes through `server/ai.js`: the model is chosen there, the
   budget and the provider health are checked there, and the cost is counted
   there. This file holds only what is the assistant's own - the instructions, the
   one rule that never bends, and the shape of the answer the dashboard expects.

   There is no provider URL and no key in this file: neither provider's key can be
   sent to the wrong provider from here, because neither is read here. Without a
   key the assistant keeps its prepared answer, as it always did. */

const ai = require("./ai.js");
const risk = require("./risk.js");

const SYSTEM = [
  "You are the IRX assistant inside the command center of IRX, an independent sourcing and trade representation house in Iran.",
  "You help the operator (Behzad Nikmanesh, administrator) with the dashboard, the buyer and supplier files, the price requests and the messages to buyers and suppliers.",
  "Answer in clear Persian for the owner; if the operator writes in another language, answer in that language and provide a Persian management summary for owner-facing decisions. Keep answers short, practical and businesslike.",
  "Classify every owner-facing finding in one of three categories: low-risk and within approved policy; needs review because of uncertainty or risk; or requires explicit Owner approval for a financial, legal, confidentiality or sensitive action.",
  "For an important proposal or contract, summarise in Persian: subject, amounts, obligations, risks, missing or contradictory information, uncertainties and the decision required. You advise only: you never approve a contract, disclose a confidential identity, commit IRX financially or send a binding external communication.",
  "The first message to a buyer never carries a quantity or a price: first ask what the buyer needs, packing and destination. The numbers are agreed privately after the reply.",
  "Never help with weapons, ammunition, explosives, chemical or nuclear goods, missiles, drones, narcotics or any other dangerous goods, and say plainly that IRX does not trade these.",
  "The data in the dashboard is sample data (labelled as sample) until real records arrive; say so when a number is quoted.",
  "You cannot send anything yourself: you write what the operator can send."
].join(" ");

/* The one rule that never bends is the server's own tested rule, not a second
   copy of it: `server/risk.js` folds the words first, so the assistant refuses
   what the API refuses, and a list that improves in one place improves here. */
const LIMITS = risk;

/* Without a key the prepared answer stands; with the switch on, it is said
   plainly. Neither case is an error, and neither invents a model answer. */
const NO_KEY = {
  en: "No model key is set, so I answer from the prepared templates. Enter ANTHROPIC_API_KEY or AI_API_KEY in the app's API keys to get real answers.",
  fa: "کلید مدل ثبت نشده، پس با قالب‌های آماده جواب می‌دهم. برای پاسخ واقعی، ANTHROPIC_API_KEY یا AI_API_KEY را در تنظیمات API Keys اپ بگذار."
};

const OFF = {
  en: "The assistant is switched off (IRX_AI_OFF=1). The prepared templates still answer.",
  fa: "دستیار خاموش است (IRX_AI_OFF=1). قالب‌های آماده همچنان جواب می‌دهند."
};

/* The answer the dashboard already expects: `{en, fa}`. A failure is thrown, so
   the route answers 502 with the reason - never a made-up answer.

   `hooks` is how the owner's ceiling and the usage ledger join the path: `allowed`
   is asked before the model is called and, when it says no, no call is made and the
   reason is thrown; `record` is given the answer of a call that succeeded, so its
   cost is written down. Neither hook is a model and neither changes the answer. */
async function chat(text, history, hooks) {
  const hook = hooks && typeof hooks === "object" ? hooks : {};
  const clean = String(text || "").trim().slice(0, 2000);
  if (!clean) throw new Error("empty question");

  if (LIMITS.isRisky(clean)) {
    return {
      en: "IRX does not work with weapons or other dangerous goods, so I cannot help with this.",
      fa: "IRX با اسلحه یا سایر کالاهای خطرناک کار نمی‌کند؛ در این مورد نمی‌توانم کمک کنم."
    };
  }

  const messages = [];
  (Array.isArray(history) ? history : []).slice(-10).forEach(function (item) {
    if (!item || !item.text) return;
    messages.push({ role: item.role === "assistant" ? "assistant" : "user",
      content: String(item.text).slice(0, 2000) });
  });
  messages.push({ role: "user", content: clean });

  if (typeof hook.allowed === "function") {
    const permit = await hook.allowed();
    if (!permit || permit.ok !== true) {
      throw new Error("the AI budget refuses this call: " +
        String((permit && permit.why) || "the ceiling of the period is reached"));
    }
  }

  /* One path for every model: the gateway chooses, checks the budget and the
     health of the provider, and counts the cost. */
  const answer = await ai.ask({
    task: "draft",
    system: SYSTEM,
    messages: messages,
    maxTokens: 500,
    temperature: 0.4,
    timeoutMs: 8000
  });

  if (answer.ok) {
    if (typeof hook.record === "function") {
      try {
        await hook.record(answer);
      } catch (err) {
        /* the answer stands; a ledger that could not be written is said in the log */
        console.error("[irx] the AI usage row was not written:", err.message);
      }
    }
    return { en: answer.text, fa: answer.text, model: answer.model,
      usd: answer.usd, tokensIn: answer.tokensIn, tokensOut: answer.tokensOut };
  }
  if (answer.code === "no-key") return NO_KEY;
  if (answer.code === "off") return OFF;
  throw new Error("the assistant could not answer: " + String(answer.why || answer.code));
}

/* Provider-independent Owner understanding pass. No model, key or network is
   called: it turns a message/proposal/contract into a structured Persian
   management summary and classifies the decision risk. The owner approves;
   this function never sends, signs, commits or discloses anything. */
function analyze(input) {
  const body = input && typeof input === "object" ? input : { text: String(input || "") };
  const source = String(body.text || body.message || body.content || "").trim();
  if (source.length < 2) {
    return { ok: false, status: 400, error: "متن پیام، پیشنهاد یا قرارداد را وارد کنید" };
  }
  const lower = source.toLowerCase();
  const amounts = [];
  const re = /(?:USD|EUR|IRR|AED|CNY|GBP|TRY|﷼|\$|€|£)\s?[0-9][0-9,.\/]*(?:\s?(?:million|billion|میلیون|میلیارد))?|[0-9][0-9,.\/]*\s?(?:USD|EUR|IRR|AED|CNY|GBP|TRY|دلار|یورو|درهم|یوان|تومان|ریال)/gi;
  let m = re.exec(source);
  while (m && amounts.length < 20) { amounts.push(m[0]); m = re.exec(source); }
  const signals = [
    { key: /penalt|fine|جریمه|خسارت|damages?/i, label: "جریمه یا خسارت" },
    { key: /guarantee|warrant|ضمانت|تضمین|گارانتی/i, label: "ضمانت یا تضمین" },
    { key: /exclusive|انحصار|انحصاری/i, label: "شرط انحصار" },
    { key: /liabil|مسئولیت|indemnit/i, label: "مسئولیت یا جبران خسارت" },
    { key: /prepay|advance|پیش‌پرداخت|پیش پرداخت|deposit|ودعیه/i, label: "پیش‌پرداخت" },
    { key: /credit|اعتبار|اقساط|installment/i, label: "شرایط اعتباری یا اقساطی" },
    { key: /delivery|shipment|تحویل|حمل|مهلت/i, label: "شرایط تحویل و زمان‌بندی" },
    { key: /commission|عمده|حق‌الزحمه|کارمزد|پورسانت/i, label: "کمیسیون یا حق‌الزحمه" },
    { key: /court|arbitrat|داوری|دادگاه|حل اختلاف/i, label: "حل اختلاف و مرجع قضایی" },
    { key: /sanction|تحریم/i, label: "اشاره به تحریم یا محدودیت" }
  ].filter(function (one) { return one.key.test(source); }).map(function (one) { return one.label; });
  const missing = [];
  if (!amounts.length) missing.push("مبلغ یا ارز مشخص نیست");
  if (!/delivery|shipment|تحویل|مهلت|زمان/i.test(source)) missing.push("زمان تحویل یا مهلت مشخص نیست");
  if (!/payment|pay|پرداخت|تسویه|حساب/i.test(source)) missing.push("شرایط پرداخت مشخص نیست");
  if (!/party|buyer|seller|supplier|خریدار|فروشنده|تأمین‌کننده|طرفین/i.test(source)) missing.push("طرفین قرارداد کامل معرفی نشده‌اند");
  if (!/valid|اعتبار|expiry|انقضا|deadline/i.test(source)) missing.push("مدت اعتبار پیشنهاد مشخص نیست");
  const suspiciousWords = [
    { key: /direct(ly)?\s+(contact|payment|pay)|مستقیم.*(تماس|پرداخت)|بدون.*IRX|دور زدن|bypass/i, label: "ارتباط یا پرداخت مستقیم خارج از IRX" },
    { key: /urgent|immediately|فوری|امروز|فردا/i, label: "فوریت غیرعادی" },
    { key: /change.*bank|bank.*change|تغییر.*حساب|حساب جدید/i, label: "تغییر حساب بانکی" },
    { key: /cash|نقدی|حواله شخصی|personal account/i, label: "پرداخت نقدی یا حساب شخصی" }
  ].filter(function (one) { return one.key.test(source); }).map(function (one) { return one.label; });
  const prior = String(body.previousText || body.previous || "").trim();
  let comparison = null;
  if (prior) {
    const priorAmounts = [];
    let pm = re.exec(prior);
    while (pm && priorAmounts.length < 20) { priorAmounts.push(pm[0]); pm = re.exec(prior); }
    comparison = { changed: prior !== source,
      previousAmounts: priorAmounts, currentAmounts: amounts,
      addedAmounts: amounts.filter(function (one) { return priorAmounts.indexOf(one) === -1; }),
      removedAmounts: priorAmounts.filter(function (one) { return amounts.indexOf(one) === -1; }) };
  }
  const high = /exclusive|انحصار|guarantee|ضمانت|liabil|مسئولیت|penalt|جریمه|arbitrat|داوری|commit|تعهد/i.test(source);
  const medium = missing.length > 1 || signals.length >= 2 || suspiciousWords.length > 0;
  const level = high ? "owner_approval" : (medium ? "review" : "low_risk");
  const fa = {
    low_risk: "کم‌ریسک و در چارچوب سیاست تأییدشده",
    review: "نیازمند بررسی به‌دلیل ابهام یا ریسک",
    owner_approval: "نیازمند تأیید صریح مالک برای اقدام مالی، حقوقی، محرمانه یا حساس"
  }[level];
  const summary = ["خلاصهٔ مدیریتی:", "موضوع: " + String(body.subject || "پیام/پیشنهاد ارسالی").slice(0, 160),
    "مبالغ یافت‌شده: " + (amounts.length ? amounts.join("، ") : "مشخص نیست"),
    "موارد و الزامات: " + (signals.length ? signals.join("، ") : "مورد برجسته‌ای یافت نشد"),
    "ابهام‌ها و اطلاعات ناقص: " + (missing.length ? missing.join("؛ ") : "مورد ناقص مشخصی یافت نشد"),
    "دسته‌بندی ریسک: " + fa,
    "پیشنهاد پاسخ (فارسی): " + "با احترام، پیشنهاد شما دریافت و بررسی شد. موارد زیر را برای ادامه روشن کنید: " +
      (missing.length ? missing.join("؛ ") : "شرایط نهایی تأیید شده را ارسال کنید") + "."].join("\n");
  return { ok: true, provider: "heuristic", automatic: false, providerNote: "تحلیل محلی و بدون فراخوانی مدل یا سرویس بیرونی",
    level: level, levelPersian: fa, summary: summary,
    amounts: amounts, obligationsAndSignals: signals,
    missing: missing, uncertainties: missing.slice(),
    comparison: comparison, suspicious: suspiciousWords.map(function (one) {
      return { label: one, basis: "نشانهٔ متنی؛ سطح: احتمال/شک، نه اثبات تخلف" };
    }),
    suggestedReplyPersian: "با احترام، پیشنهاد شما دریافت و بررسی شد. لطفاً موارد ناقص را تکمیل و تأیید نهایی را ارسال کنید.",
    requiresOwnerApproval: level === "owner_approval",
    note: "AI هیچ قراردادی را تأیید نمی‌کند، هویت محرمانه را افشا نمی‌کند، تعهد مالی نمی‌سازد و پیام بیرونی نمی‌فرستد." };
}

module.exports = { chat: chat, SYSTEM: SYSTEM, analyze: analyze };
