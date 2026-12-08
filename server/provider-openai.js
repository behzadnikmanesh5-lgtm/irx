/* IRX — the OpenAI adapter: the chat-completions shape, and the same typed
   errors as the Anthropic one. The key is read from the environment at call
   time and travels only in an Authorization header; an OpenAI key is never sent
   to another provider, and a chat-completions endpoint is not assumed to be
   anything else (DeepSeek and other compatible providers use the same shape
   through their own adapter file, not through this one). */

const provider = require("./provider.js");

const ID = "openai";
const KEY = "AI_API_KEY";
const URL = "https://api.openai.com/v1/chat/completions";
const MODEL = "gpt-4o-mini";

function key() {
  return String(process.env[KEY] || "").trim();
}

function configured() {
  return key().length > 0;
}

function model() {
  return String(process.env.AI_MODEL || MODEL).trim();
}

async function chat(request) {
  const body = request && typeof request === "object" ? request : {};
  const secret = key();
  if (!secret) throw provider.fail("no-key", "AI_API_KEY is not set");

  const messages = [];
  if (body.system) messages.push({ role: "system", content: String(body.system).slice(0, 8000) });
  (Array.isArray(body.messages) ? body.messages : []).slice(-20).forEach(function (one) {
    messages.push({ role: one.role === "assistant" ? "assistant" : "user",
      content: String(one.content || "").slice(0, 8000) });
  });

  const answer = await provider.postJSON(
    URL,
    { "content-type": "application/json", authorization: "Bearer " + secret },
    {
      model: model(),
      messages: messages,
      max_tokens: Number(body.maxTokens) > 0 ? Math.min(Number(body.maxTokens), 2000) : 600,
      temperature: typeof body.temperature === "number" ? body.temperature : 0.4
    },
    body.timeoutMs
  );

  const choice = answer && answer.choices && answer.choices[0];
  const text = choice && choice.message && choice.message.content
    ? String(choice.message.content).trim() : "";
  if (!text) throw provider.fail("empty", "the provider returned an empty answer");

  const usage = (answer && answer.usage) || {};
  return {
    text: text,
    tokensIn: Number(usage.prompt_tokens) || 0,
    tokensOut: Number(usage.completion_tokens) || 0,
    model: String((answer && answer.model) || model())
  };
}

module.exports = { ID: ID, KEY: KEY, configured: configured, model: model, chat: chat };
