/* IRX — how a page shows an error the server answered: its one plain line of
   words, and the request id the server put on it (`requestId`, `RQ-…`) as a
   short reference the owner can quote. The reference is shown only for an
   error: a successful answer is left as the page drew it, and nothing is added
   to it. When the answer carries no id, the message is shown alone and no
   second error is made. Nothing else is shown: no stack, no SQL, no connection
   string and no record of the server.

   Copy: the reference is a small button (`data-irxref`) that copies the id
   alone to the clipboard — `navigator.clipboard.writeText` where it is there
   and a hidden textarea with the browser's own copy command where it is not —
   and turns into "copied" beside it for a moment. No record ever reaches the
   clipboard, only the id. The id is escaped as text in the button's attribute
   and body, and the message is set as a text node, never as markup. */
(function () {
  "use strict";
  var REF = /^RQ-[A-Z0-9-]{4,40}$/;

  function refOf(body) {
    var id = String((body && typeof body === "object" && body.requestId) || "").trim();
    return REF.test(id) ? id : "";
  }

  function messageOf(body, fallback) {
    var one = body && typeof body === "object" ? body : {};
    return String(one.error || one.permission || fallback || "").trim().slice(0, 240);
  }

  /* The plain line a page shows where it has only text: the message, and the
     reference beside it when there is one. */
  function text(body, fallback) {
    var id = refOf(body);
    var line = messageOf(body, fallback);
    return id ? line + " (ref " + id + ")" : line;
  }

  /* Show an error in an element: the message as text, and beside it the
     reference button that copies the id. Returns the button, or null when the
     answer carried no id. */
  function show(el, body, fallback) {
    if (!el) return null;
    el.textContent = "";
    el.appendChild(document.createTextNode(messageOf(body, fallback)));
    var id = refOf(body);
    if (!id) return null;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "irxref";
    button.setAttribute("data-irxref", id);
    button.title = "Copy the reference";
    button.textContent = id;
    el.appendChild(document.createTextNode(" — ref "));
    el.appendChild(button);
    return button;
  }

  function legacy(value) {
    try {
      var area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      var done = document.execCommand("copy");
      document.body.removeChild(area);
      return Boolean(done);
    } catch (err) { return false; }
  }

  function copy(id) {
    var value = String(id || "").trim();
    if (!REF.test(value)) return Promise.resolve(false);
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).then(function () { return true; },
        function () { return legacy(value); });
    }
    return Promise.resolve(legacy(value));
  }

  if (typeof document !== "undefined") {
    document.addEventListener("click", function (event) {
      var target = event.target && event.target.closest
        ? event.target.closest("[data-irxref]") : null;
      if (!target) return;
      var id = String(target.getAttribute("data-irxref") || "");
      copy(id).then(function (done) {
        target.setAttribute("data-copied", done ? "1" : "0");
        target.textContent = done ? "copied" : id;
        setTimeout(function () {
          target.removeAttribute("data-copied");
          target.textContent = id;
        }, 1500);
      });
    });
  }

  if (typeof window !== "undefined") {
    window.IRX_ERROR = { ref: refOf, message: messageOf, text: text, show: show, copy: copy };
  }
})();
