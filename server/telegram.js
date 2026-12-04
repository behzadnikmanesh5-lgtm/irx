/* IRX — the Telegram side of the desk. With TELEGRAM_BOT_TOKEN the server
   reads the messages people send to the bot and sends the answers, so the
   dashboard's inbox is a real conversation and not a copy of one. */

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const API = "https://api.telegram.org/bot";

let offset = 0;

function configured() {
  return Boolean(TOKEN);
}

async function call(method, body) {
  const response = await fetch(API + TOKEN + "/" + method, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {})
  });
  const data = await response.json();
  if (!data || !data.ok) {
    throw new Error((data && data.description) || "Telegram refused the call");
  }
  return data.result;
}

async function send(chatId, text) {
  return call("sendMessage", {
    chat_id: chatId,
    text: text,
    disable_web_page_preview: false
  });
}

async function poll(onMessage) {
  if (!configured()) return 0;
  const updates = await call("getUpdates", { offset: offset, timeout: 0, limit: 20 });
  updates.forEach(function (update) {
    offset = update.update_id + 1;
    const message = update.message;
    if (!message || !message.text) return;
    onMessage({
      chat: message.chat && message.chat.id,
      name: [message.from && message.from.first_name, message.from && message.from.last_name]
        .filter(Boolean)
        .join(" "),
      at: (message.date || Date.now() / 1000) * 1000,
      text: message.text
    });
  });
  return updates.length;
}

module.exports = {
  configured: configured,
  send: send,
  poll: poll
};
