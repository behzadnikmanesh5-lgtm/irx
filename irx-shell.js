/* IRX — command center behaviour. The layout is fixed exactly as the design;
   this only switches sections, keeps the settings, and puts the Telegram
   channel link where the dashboard can reach it. */

const DESIGN_WIDTH = 1400;

function fitBoard() {
  const shell = document.querySelector(".shell");
  if (!shell) return;
  const room = window.innerWidth;
  const scale = Math.min(1, room / DESIGN_WIDTH);
  shell.style.transformOrigin = "top left";
  shell.style.transform = "scale(" + scale + ")";
  shell.style.marginBottom = "-" + Math.round((1 - scale) * shell.offsetHeight) + "px";
}

let boardZoom = false;

function toggleZoom() {
  const shell = document.querySelector(".shell");
  if (!shell) return;
  boardZoom = !boardZoom;
  if (boardZoom) {
    shell.style.transform = "none";
    shell.style.marginBottom = "0";
    document.documentElement.style.overflowX = "auto";
  } else {
    document.documentElement.style.overflowX = "hidden";
    fitBoard();
  }
  const button = document.getElementById("zoomBtn");
  if (button) button.textContent = boardZoom ? "Fit" : "100%";
}

const SETTINGS_KEY = "irx.settings.v1";

function settings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
  } catch (err) {
    return {};
  }
}

function saveSettings(next) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch (err) {
    /* the dashboard keeps working without storage */
  }
}

function toast(message) {
  const node = document.getElementById("toast");
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () {
    node.hidden = true;
  }, 2600);
}

let current = settings();

/* ---- sections ---- */

function setSection(view) {
  document.querySelectorAll(".nav-item").forEach(function (item) {
    item.classList.toggle("is-active", item.getAttribute("data-view") === view);
  });
  saveSettings(Object.assign({}, current, { view: view }));
  current.view = view;
}

function openSettings() {
  const sheet = document.getElementById("settingsSheet");
  const channel = document.getElementById("tgChannel");
  const email = document.getElementById("senderEmail");
  if (channel) channel.value = current.telegram || "";
  if (email) email.value = current.email || "behzadnikmanesh5@gmail.com";
  if (sheet) sheet.hidden = false;
}

function closeSettings() {
  const sheet = document.getElementById("settingsSheet");
  if (sheet) sheet.hidden = true;
}

function telegramLogin(link) {
  let login = document.getElementById("tgLogin");
  if (!sessionStorage.getItem("irx.login.hidden")) {
    const actions = document.querySelector(".top-actions");
    if (!login && actions) {
      login = document.createElement("a");
      login.id = "tgLogin";
      login.className = "icon-btn";
      login.target = "_blank";
      login.rel = "noreferrer";
      login.title = "ورود با تلگرام / Sign in with Telegram";
      login.textContent = "TL";
      actions.insertBefore(login, actions.querySelector(".bell"));
    }
  }
  if (login) {
    login.href = link || "https://t.me/";
    login.hidden = !link;
    login.style.display = link ? "flex" : "none";
  }
}

function saveFormSettings() {
  const channel = document.getElementById("tgChannel");
  const email = document.getElementById("senderEmail");
  current = Object.assign({}, current, {
    telegram: channel ? channel.value.trim() : current.telegram || "",
    email: email ? email.value.trim() : current.email || ""
  });
  saveSettings(current);
  telegramLogin(current.telegram);
  closeSettings();
  toast(current.telegram ? "لینک کانال ذخیره شد؛ از TL بالای صفحه وارد شو." : "تنظیمات ذخیره شد.");
}

document.addEventListener("click", function (event) {
  const nav = event.target.closest(".nav-item");
  if (nav) {
    const view = nav.getAttribute("data-view");
    if (view === "settings") {
      openSettings();
      return;
    }
    setSection(view);
    toast(view === "dashboard" ? "داشبورد / Dashboard" : "بخش در حال آماده‌سازی است → " + view);
    return;
  }

  const action = event.target.closest("[data-action]");
  if (action) {
    const name = action.getAttribute("data-action");
    if (name === "settings-save") saveFormSettings();
    if (name === "sheet-close") closeSettings();
    return;
  }

  const backdrop = event.target.closest(".sheet");
  if (backdrop && event.target === backdrop) closeSettings();
});

document.addEventListener("DOMContentLoaded", function () {
  telegramLogin(current.telegram || "");
  if (current.view) setSection(current.view);
});


/* ---------------- the AI assistant ----------------
   The first message to a buyer carries no quantity and no price: the desk asks
   what the buyer needs, and the numbers are agreed privately after the reply. */

const ASSISTANT_MESSAGES = {
  buyer: {
    fa: "با سلام و احترام،\n\nما IRX هستیم، نماینده تأمین و تجارت بین‌الملل در ایران. با شبکه‌ای از تولیدکنندگان و تأمین‌کنندگان ایرانی در ارتباط هستیم و می‌توانیم کالای مورد نیاز شما را با کیفیت بررسی‌شده و اسناد کامل تأمین کنیم.\n\nلطفاً بفرمایید دقیقاً چه کالایی لازم دارید، بسته‌بندی و مقصدتان کجاست تا پیشنهاد همکاری و شرایط را برایتان آماده کنیم. نمونه و عکس هم در صورت تمایل می‌فرستیم.\n\nبا احترام\nIRX — Your Trade Partner in Iran",
    en: "Dear Sir or Madam,\n\nWe are IRX, an independent sourcing and trade representation house in Iran. We work with a network of Iranian producers and suppliers, and we can source what you need with checked quality and complete documents.\n\nPlease tell us which goods you are looking for, your packing and your destination, and we will prepare our cooperation and terms. Photographs and samples on request.\n\nKind regards,\nIRX — Your Trade Partner in Iran"
  },
  supplier: {
    fa: "با سلام و احترام،\n\nما IRX هستیم، نماینده تأمین و تجارت بین‌الملل در ایران و با خریداران خارجی کار می‌کنیم. می‌خواهیم با شما به‌عنوان تأمین‌کننده همکاری کنیم.\n\nلطفاً فهرست محصولات، ظرفیت تولید، بسته‌بندی و شرایط تحویل را برایمان بفرستید تا درخواست‌های خریداران را به شما وصل کنیم.\n\nبا احترام\nIRX — Your Trade Partner in Iran",
    en: "Dear Sir or Madam,\n\nWe are IRX, an independent sourcing and trade representation house in Iran, working with international buyers. We would like to work with you as our supplier.\n\nPlease send your product list, production capacity, packing and delivery terms, and we will bring the buyers' requests to you.\n\nKind regards,\nIRX — Your Trade Partner in Iran"
  },
  market: {
    fa: "با سلام،\n\nما IRX هستیم و برای بازار ایران به‌روزرسانی تقاضا، قیمت‌های مرجع و فرصت‌های تجاری تهیه می‌کنیم.\n\nاگر مایل به همکاری اطلاعاتی هستید، بفرمایید تا جزئیات را برایتان بفرستیم.\n\nبا احترام\nIRX — Your Trade Partner in Iran",
    en: "Hello,\n\nWe are IRX. We prepare demand updates, reference prices and trade opportunities for the Iranian market.\n\nIf you would like to work with us on this, tell us and we will send the details.\n\nKind regards,\nIRX — Your Trade Partner in Iran"
  }
};

const NUMBERS = /(قیمت|تعداد|نرخ|دلار|یورو|\$|\d{2,}|price|quantity|amount|USD|EUR)/i;

function assistantIntent(text) {
  const value = String(text || "").toLowerCase();
  if (/تأمین|تامین|supplier|factory|کارخانه|تولید/.test(value)) return "supplier";
  if (/بازار|market|تحلیل|فرصت/.test(value)) return "market";
  return "buyer";
}

function assistantAnswer(text) {
  const intent = assistantIntent(text);
  const language = /فارسی|fa|persian/.test(String(text || "").toLowerCase()) ? "fa" : "en";
  const message = ASSISTANT_MESSAGES[intent][language];

  if (NUMBERS.test(String(text || ""))) {
    return "قیمت و تعداد در پیام اول فرستاده نمی‌شود؛ اول نیاز خریدار را می‌پرسیم و بعد در گفت‌وگوی خصوصی توافق می‌کنیم.\n\n" + message;
  }

  return message;
}

function pushAssistant(question, answer) {
  const panel = document.querySelector(".ai-panel");
  if (!panel) return;

  const wrap = document.createElement("div");
  wrap.className = "ai-thread";

  const mine = document.createElement("div");
  mine.className = "ai-bubble ai-me";
  mine.textContent = question;

  const reply = document.createElement("div");
  reply.className = "ai-bubble ai-reply";
  reply.textContent = answer;

  wrap.appendChild(mine);
  wrap.appendChild(reply);
  panel.insertBefore(wrap, panel.querySelector(".ai-input"));
  wrap.scrollIntoView({ block: "nearest" });
}

function setupAssistant() {
  const panel = document.querySelector(".ai-panel");
  if (!panel) return;

  const field = panel.querySelector(".ai-input input");
  const send = panel.querySelector(".ai-input button");
  if (!field || !send) return;

  const submit = function () {
    const text = field.value.trim();
    if (!text) return;
    field.value = "";
    pushAssistant(text, assistantAnswer(text));
  };

  send.addEventListener("click", submit);
  field.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  });

  panel.querySelectorAll(".ai-tile, .quick").forEach(function (button) {
    button.addEventListener("click", function () {
      const label = button.querySelector("strong");
      const text = label ? label.textContent : "";
      field.value = text;
      submit();
    });
  });
}

document.addEventListener("DOMContentLoaded", setupAssistant);


/* The board is drawn at its design width; on a phone it is scaled to fit, and
   the button in the bar switches between the whole board and 100 % with a pan. */
function setupZoom() {
  const actions = document.querySelector(".top-actions");
  if (actions && !document.getElementById("zoomBtn")) {
    const button = document.createElement("button");
    button.id = "zoomBtn";
    button.className = "icon-btn";
    button.textContent = "100%";
    button.title = "نمای کامل / Fit to screen";
    button.addEventListener("click", toggleZoom);
    actions.insertBefore(button, actions.querySelector(".bell"));
  }

  document.documentElement.style.overflowX = "hidden";
  fitBoard();
  window.addEventListener("resize", function () {
    if (!boardZoom) fitBoard();
  });
}

document.addEventListener("DOMContentLoaded", setupZoom);
