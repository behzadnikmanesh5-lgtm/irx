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

module.exports = { chat: chat, SYSTEM: SYSTEM };
