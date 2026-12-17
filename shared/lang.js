/* IRX — the language and direction switch for the owner's inner pages.
   The dashboard keeps the choice in `irx.lang`; these pages read the same value
   and write it back, so the choice follows the owner from one page to the next.
   Every label on these pages is written in both languages, so this switch sets the
   document's language and direction and the page mirrors; it hides no word. */
(function () {
  var KEY = "irx.lang";
  var page = document.documentElement.lang === "fa" ? "fa" : "en";
  var saved = page;
  try {
    var stored = localStorage.getItem(KEY);
    if (stored === "fa" || stored === "en") saved = stored;
  } catch (err) {
    /* the page works without storage, it only forgets the choice */
  }

  function apply(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
    var buttons = document.querySelectorAll("[data-irx-lang]");
    Array.prototype.forEach.call(buttons, function (button) {
      var on = button.getAttribute("data-irx-lang") === lang;
      button.style.background = on ? "rgba(240,207,133,.9)" : "transparent";
      button.style.color = on ? "#142038" : "#8497ae";
    });
  }

  function switchTo(lang) {
    saved = lang === "fa" ? "fa" : "en";
    try { localStorage.setItem(KEY, saved); } catch (err) { /* no storage */ }
    apply(saved);
  }

  function build() {
    var header = document.querySelector("header");
    var host = header || document.querySelector("main") || document.body;
    if (!host) return;
    var box = document.createElement("div");
    box.setAttribute("role", "group");
    box.style.cssText = "display:inline-flex;border:1px solid rgba(255,255,255,.16);" +
      "border-radius:999px;overflow:hidden;margin-inline-start:8px";
    [["en", "English"], ["fa", "فارسی"]].forEach(function (pair) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = pair[1];
      button.setAttribute("data-irx-lang", pair[0]);
      button.style.cssText = "font:inherit;font-size:.72rem;padding:5px 10px;border:0;" +
        "cursor:pointer;background:transparent;color:#8497ae";
      button.addEventListener("click", function () { switchTo(pair[0]); });
      box.appendChild(button);
    });
    host.appendChild(box);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { build(); apply(saved); });
  } else {
    build();
    apply(saved);
  }
})();
