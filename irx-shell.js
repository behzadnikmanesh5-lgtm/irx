/* IRX — command center behaviour. The layout is fixed exactly as the design;
   this only switches sections, keeps the settings, and puts the Telegram
   channel link where the dashboard can reach it. */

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
