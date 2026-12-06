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

  const key = process.env.AI_API_KEY;
  if (!key) {
    return {
      en: "No ChatGPT key is set, so I answer from the prepared templates. Enter AI_API_KEY in the app's API keys to get real answers.",
      fa: "کلید ChatGPT ثبت نشده، پس با قالب‌های آماده جواب می‌دهم. برای پاسخ واقعی، AI_API_KEY را در تنظیمات API Keys اپ بگذار."
    };
  }

  const messages = [{ role: "system", content: SYSTEM }];
  (Array.isArray(history) ? history : []).slice(-10).forEach(function (item) {
    if (!item || !item.text) return;
    messages.push({ role: item.role === "assistant" ? "assistant" : "user", content: String(item.text).slice(0, 2000) });
  });
  messages.push({ role: "user", content: clean });

  /* A model that does not answer is left after twelve seconds, rather than
     holding the request open until the page's own proxy gives up with a 502. */
  const control = new AbortController();
  const watch = setTimeout(function () { control.abort(); }, 12000);

  let response = null;
  try {
    response = await fetch(API, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({ model: MODEL, messages: messages, temperature: 0.4, max_tokens: 500 }),
      signal: control.signal
    });
  } catch (err) {
    throw new Error(String((err && err.message) || "").indexOf("abort") >= 0
      ? "the model did not answer within 12 seconds"
      : "the model could not be reached from the server");
  } finally {
    clearTimeout(watch);
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error("ChatGPT refused the request (HTTP " + response.status + "): " + detail.slice(0, 160));
  }

  const data = await response.json();
  const message = data.choices && data.choices[0] && data.choices[0].message;
  const answer = message && message.content ? String(message.content).trim() : "";
  if (!answer) throw new Error("ChatGPT returned an empty answer");
  return { en: answer, fa: answer };
}

module.exports = { chat: chat };
