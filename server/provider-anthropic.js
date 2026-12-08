/* IRX — the Anthropic adapter. One provider, one key, one shape.

   The key is read from the environment at call time, never from a request and
   never from a file; the adapter never logs it and never puts it in a body. A
   refusal becomes a typed error, so the gateway can decide whether to try the
   next model. No Anthropic key ever reaches another provider: the key is named
   here and only here. */

const provider = require("./provider.js");

const ID = "anthropic";
const KEY = "ANTHROPIC_API_KEY";
const URL = "https://api.anthropic.com/v1/messages";
const VERSION = "2023-06-01";
const MODEL = "claude-3-5-haiku-latest";

function key() {
  return String(process.env[KEY] || "").trim();
}

function configured() {
  return key().length > 0;
}

function model() {
  return String(process.env.ANTHROPIC_MODEL || MODEL).trim();
}

async function chat(request) {
  const body = request && typeof request === "object" ? request : {};
  const secret = key();
  if (!secret) throw provider.fail("no-key", "ANTHROPIC_API_KEY is not set");

  const answer = await provider.postJSON(
    URL,
    {
      "content-type": "application/json",
      "x-api-key": secret,
      "anthropic-version": VERSION
    },
    {
      model: model(),
      system: String(body.system || "").slice(0, 8000),
      messages: (Array.isArray(body.messages) ? body.messages : []).slice(-20),
      max_tokens: Number(body.maxTokens) > 0 ? Math.min(Number(body.maxTokens), 2000) : 600,
      temperature: typeof body.temperature === "number" ? body.temperature : 0.4
    },
    body.timeoutMs
  );

  const blocks = Array.isArray(answer && answer.content) ? answer.content : [];
  const text = blocks.filter(function (block) {
    return block && block.type === "text" && block.text;
  }).map(function (block) { return String(block.text).trim(); }).join("\n").trim();
  if (!text) throw provider.fail("empty", "Anthropic returned an empty answer");

  const usage = (answer && answer.usage) || {};
  return {
    text: text,
    tokensIn: Number(usage.input_tokens) || 0,
    tokensOut: Number(usage.output_tokens) || 0,
    model: String((answer && answer.model) || model())
  };
}

module.exports = { ID: ID, KEY: KEY, configured: configured, model: model, chat: chat };
