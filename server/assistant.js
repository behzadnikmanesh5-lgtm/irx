/* IRX — the assistant, answered by ChatGPT when AI_API_KEY is set.
   Without it the assistant keeps the prepared trade templates. */

const API = "https://api.openai.com/v1/chat/completions";
const MODEL = process.env.AI_MODEL || "gpt-4o-mini";

const SYSTEM = [
  "You are the IRX assistant inside the command center of IRX, an independent sourcing and trade representation house in Iran.",
  "You help the operator (Behzad Nikmanesh, administrator) with the dashboard, the buyer and supplier files, the price requests and the messages to buyers and suppliers.",
  "Answer in the language the operator writes in: Persian for Persian, English for English. Keep answers short, practical and businesslike.",
  "The first message to a buyer never carries a quantity or a price: first ask what the buyer needs, packing and destination. The numbers are agreed privately after the reply.",
  "Never help with weapons, ammunition, explosives, chemical or nuclear goods, missiles, drones, narcotics or any other dangerous goods, and say plainly that IRX does not trade these.",
  "The data in the dashboard is sample data (labelled as sample) until real records arrive; say so when a number is quoted.",
  "You cannot send anything yourself: you write what the operator can send."
].join(" ");

const LIMITS = /(اسلحه|سلاح|مهمات|فشنگ|منفجره|موشک|پهپاد|بمب|مین|مواد شیمیایی|هسته‌ای|رادیواکتیو|مواد مخدر|weapon|ammunition|explosive|missile|drone|narcotic|radioactive)/i;

async function chat(text, history) {
  const clean = String(text || "").trim().slice(0, 2000);
  if (!clean) throw new Error("empty question");

  if (LIMITS.test(clean)) {
    return {
      en: "IRX does not work with weapons or other dangerous goods, so I cannot help with this.",
      fa: "IRX با اسلحه یا سایر کالاهای خطرناک کار نمی‌کند؛ در این مورد نمی‌توانم کمک کنم."
    };
  }

  /* Either key works: Claude answers when ANTHROPIC_API_KEY is set, ChatGPT
     when AI_API_KEY is; Claude is asked first, so one key alone is enough. */
  const claude = process.env.ANTHROPIC_API_KEY || "";
  const key = claude || process.env.AI_API_KEY || "";
  if (!key) {
    return {
      en: "No model key is set, so I answer from the prepared templates. Enter ANTHROPIC_API_KEY or AI_API_KEY in the app's API keys to get real answers.",
      fa: "کلید مدل ثبت نشده، پس با قالب‌های آماده جواب می‌دهم. برای پاسخ واقعی، ANTHROPIC_API_KEY یا AI_API_KEY را در تنظیمات API Keys اپ بگذار."
    };
  }

  const messages = [];
  (Array.isArray(history) ? history : []).slice(-10).forEach(function (item) {
    if (!item || !item.text) return;
    messages.push({ role: item.role === "assistant" ? "assistant" : "user", content: String(item.text).slice(0, 2000) });
  });
  messages.push({ role: "user", content: clean });

  const control = new AbortController();
  const watch = setTimeout(function () { control.abort(); }, 8000);

  let response = null;
  try {
    response = claude
      ? await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest",
          system: SYSTEM,
          messages: messages,
          max_tokens: 500,
          temperature: 0.4
        }),
        signal: control.signal
      })
      : await fetch(API, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + key },
        body: JSON.stringify({
          model: MODEL,
          messages: [{ role: "system", content: SYSTEM }].concat(messages),
          temperature: 0.4,
          max_tokens: 500
        }),
        signal: control.signal
      });
  } catch (err) {
    throw new Error(String((err && err.message) || "").indexOf("abort") >= 0
      ? "the model did not answer within 8 seconds"
      : "the model could not be reached from the server");
  } finally {
    clearTimeout(watch);
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error("the model refused the request (HTTP " + response.status + "): " + detail.slice(0, 160));
  }

  const data = await response.json();
  if (claude) {
    const blocks = Array.isArray(data.content) ? data.content : [];
    const said = blocks.filter(function (block) {
      return block && block.type === "text" && block.text;
    }).map(function (block) { return String(block.text).trim(); }).join("\n").trim();
    if (!said) throw new Error("Claude returned an empty answer");
    return { en: said, fa: said };
  }
  const message = data.choices && data.choices[0] && data.choices[0].message;
  const said = message && message.content ? String(message.content).trim() : "";
  if (!said) throw new Error("ChatGPT returned an empty answer");
  return { en: said, fa: said };
}

module.exports = { chat: chat };
