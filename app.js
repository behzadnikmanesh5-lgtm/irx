// Site behaviour. Everything you would change — contact details, products,
// photos, specs — lives in content.js.

const CONTACT = typeof SITE !== "undefined" ? SITE : {};

function has(value) {
  return typeof value === "string" && value.trim() !== "";
}

function escapeHTML(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => {
    if (ch === "&") return "&amp;";
    if (ch === "<") return "&lt;";
    if (ch === ">") return "&gt;";
    if (ch === '"') return "&quot;";
    return "&#39;";
  });
}

function contactLinks() {
  const links = [];
  if (has(CONTACT.email)) links.push({ label: CONTACT.email, href: `mailto:${CONTACT.email}` });
  if (has(CONTACT.gmail)) links.push({ label: CONTACT.gmail, href: `mailto:${CONTACT.gmail}` });
  if (has(CONTACT.telegram)) links.push({ label: "Telegram", href: CONTACT.telegram });
  if (has(CONTACT.whatsapp)) links.push({ label: "WhatsApp", href: CONTACT.whatsapp });
  if (has(CONTACT.phone)) links.push({ label: CONTACT.phone, href: `tel:${CONTACT.phone.replace(/[^\d+]/g, "")}` });
  return links;
}

function renderContact() {
  const links = contactLinks();

  document.querySelectorAll("[data-contact]").forEach((node) => {
    if (!links.length) {
      node.innerHTML = '<p class="contact-empty">Contact details are being set up. Send your request with the form and we will answer.</p>';
      return;
    }
    node.innerHTML = links.map((link) => {
      const external = link.href.startsWith("http") ? ' target="_blank" rel="noreferrer"' : "";
      return `<a class="contact-link" href="${escapeHTML(link.href)}"${external}>${escapeHTML(link.label)}</a>`;
    }).join("");
  });

  document.querySelectorAll("[data-contact-hint]").forEach((node) => {
    const mail = links.find((link) => link.href.startsWith("mailto:"));
    if (!mail) {
      node.hidden = true;
      node.innerHTML = "";
      return;
    }
    node.hidden = false;
    node.innerHTML = `Or write directly: <a href="${escapeHTML(mail.href)}">${escapeHTML(mail.label)}</a>`;
  });
}

function inquiryLink(productName) {
  if (!has(CONTACT.email)) return "#contact";
  const subject = productName
    ? `Inquiry: ${productName}`
    : "Inquiry from the Bazaar Export catalogue";
  const body = [
    "Hello,",
    "",
    productName
      ? `I would like a quote for: ${productName}.`
      : "I would like a quote for the following:",
    "",
    "Product / quantity:",
    "Delivery city and country:",
    "Packaging or labelling needs:",
    "",
    "Thank you."
  ].join("\n");
  return `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/* A photograph per product: the one in content.js if it has one, otherwise the
   picture that matches its name, otherwise the first of its group. */
const CATEGORY_PHOTO = {
  saffron: "images/saffron.jpg",
  rugs: "images/rug.jpg",
  handicrafts: "images/ceramic.jpg",
  food: "images/pistachio.jpg",
  textiles: "images/kilim.jpg",
  petro: "images/refinery.jpg"
};

const NAME_PHOTO = [
  [/copper/i, "images/copper.jpg"],
  [/ceramic|bowl/i, "images/ceramic.jpg"],
  [/kilim|tablecloth/i, "images/kilim.jpg"],
  [/rug|carpet|tabriz/i, "images/rug.jpg"],
  [/kernel/i, "images/pistachio-close.jpg"],
  [/pistach/i, "images/pistachio.jpg"],
  [/date/i, "images/dates.jpg"],
  [/rose/i, "images/rosewater.jpg"],
  [/barberr|zereshk/i, "images/barberry.jpg"],
  [/bitumen|petro/i, "images/refinery.jpg"],
  [/saffron|sargol|negin/i, "images/saffron.jpg"]
];

function photoFor(product) {
  if (has(product.image)) return product.image;
  const name = String(product.name || "");
  for (let i = 0; i < NAME_PHOTO.length; i += 1) {
    if (NAME_PHOTO[i][0].test(name)) return NAME_PHOTO[i][1];
  }
  return CATEGORY_PHOTO[product.category] || "";
}

function productVisual(product) {
  const photo = photoFor(product);
  if (photo) {
    return `<div class="card-img"><img src="${escapeHTML(photo)}" alt="${escapeHTML(product.name)}" loading="lazy" decoding="async" /></div>`;
  }
  const colors = Array.isArray(product.colors) && product.colors.length >= 2 ? product.colors : ["#c8b8a0", "#8a7458"];
  const art = has(product.category) ? ` art-${escapeHTML(product.category)}` : "";
  return `<div class="card-img${art}" style="--c1:${escapeHTML(colors[0])};--c2:${escapeHTML(colors[1])}" role="img" aria-label="${escapeHTML(product.name)}"></div>`;
}

function specsHTML(product) {
  if (!Array.isArray(product.specs) || !product.specs.length) return "";
  return '<dl class="specs">' + product.specs.map((row) => {
    const label = Array.isArray(row) ? row[0] : "";
    const value = Array.isArray(row) ? row[1] : "";
    return `<div><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`;
  }).join("") + "</dl>";
}

function renderProducts(filter) {
  const grid = document.getElementById("product-grid");
  if (!grid) return;

  const all = typeof PRODUCTS !== "undefined" ? PRODUCTS : [];
  const list = filter === "all" ? all : all.filter((product) => product.category === filter);

  grid.innerHTML = list.map((product) => `
    <article class="card">
      ${productVisual(product)}
      <div class="card-body">
        <p class="card-cat">${escapeHTML(product.cat || "")}</p>
        <h3>${escapeHTML(product.name)}</h3>
        ${specsHTML(product)}
        <p class="card-blurb">${escapeHTML(product.blurb || "")}</p>
        <div class="card-meta">
          <span class="card-moq">${escapeHTML(product.moq || "")}</span>
          <span class="card-quote">Price on request</span>
        </div>
        <a class="card-ask" href="${escapeHTML(inquiryLink(product.name))}">Ask for a quote →</a>
      </div>
    </article>
  `).join("");
}

function setupFilters() {
  const chips = Array.from(document.querySelectorAll(".chip"));
  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      chips.forEach((other) => other.classList.toggle("is-active", other === chip));
      renderProducts(chip.dataset.filter || "all");
    });
  });
}

function setupNav() {
  const toggle = document.querySelector(".nav-toggle");
  const nav = document.getElementById("site-nav");
  if (!toggle || !nav) return;

  toggle.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", String(open));
  });

  nav.addEventListener("click", (event) => {
    if (event.target.tagName === "A") {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
}

/* The hard rule on the public site too: weapons and other dangerous or
   suspicious goods are never sent, in wartime or any other time. */
const RISK = /(weapon|ammunition|explosive|missile|drone|rocket|rifle|pistol|tnt|rdx|cbrn|radioactive|uranium|plutonium|nerve agent|chemical weapon|narcotic|opium|heroin|methamphetamine|trafficking|gun)/i;

async function sendInquiry(payload) {
  const form = CONTACT.form || {};
  const endpoint = has(form.endpoint) ? form.endpoint : "/api/public/rfq";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    let data = null;
    try {
      data = await response.json();
    } catch (err) {
      data = null;
    }
    const failure = new Error((data && data.error) || "the request desk is not reachable");
    /* The answer the server wrote stays beside the error, so the page can show
       its request id as the reference the owner quotes; nothing else of it. */
    failure.answer = data;
    throw failure;
  }
  try {
    return await response.json();
  } catch (err) {
    return { ok: true, id: "" };
  }
}

function mountEmbeddedForm() {
  const form = document.getElementById("inquiry");
  const embed = CONTACT.form && CONTACT.form.embed;
  if (!form || !has(embed)) return false;

  const frame = document.createElement("iframe");
  frame.src = embed;
  frame.title = "Request a quote";
  frame.loading = "lazy";
  frame.className = "embed-frame";

  const wrap = document.createElement("div");
  wrap.className = "embed";
  wrap.appendChild(frame);
  form.replaceWith(wrap);
  return true;
}

function setupForm() {
  const form = document.getElementById("inquiry");
  if (!form) return;

  const error = document.getElementById("form-error");
  const status = document.getElementById("form-status");
  const button = form.querySelector('button[type="submit"]');

  const value = (id) => {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const fields = ["name", "email", "country", "product"];
    let valid = true;

    fields.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const empty = el.value.trim() === "";
      const badEmail = id === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(el.value.trim());
      const invalid = empty || badEmail;
      el.classList.toggle("is-invalid", invalid);
      if (invalid) valid = false;
    });

    if (!valid) {
      if (error) error.hidden = false;
      return;
    }

    if (error) error.hidden = true;
    if (status) {
      status.hidden = true;
      status.textContent = "";
    }
    if (button) {
      button.disabled = true;
      button.textContent = "Sending…";
    }

    const payload = {
      name: value("name"),
      company: value("company"),
      email: value("email"),
      country: value("country"),
      product: value("product"),
      quantity: value("quantity"),
      message: value("message")
    };

    if (RISK.test([payload.product, payload.message, payload.company].join(" "))) {
      if (status) {
        status.hidden = false;
        status.textContent = "This request is not sent: weapons and other dangerous goods are never accepted.";
      }
      if (button) {
        button.disabled = false;
        button.textContent = "Send request";
      }
      return;
    }

    try {
      const data = await sendInquiry(payload);
      form.reset();
      if (status) {
        status.hidden = false;
        status.textContent = data && data.id
          ? `Saved as ${data.id}. We answer within two working days.`
          : "Thank you — your request is with us. We answer within two working days.";
      }
    } catch (err) {
      const answer = err && err.answer;
      const mail = contactLinks().find((link) => link.href.startsWith("mailto:"));
      const say = (line) => {
        if (!status) return;
        status.hidden = false;
        /* The reference is shown only beside an error the server answered with
           an id, and the plain line is used when there is none or the helper
           is not loaded; the message never becomes markup. */
        if (typeof IRX_ERROR !== "undefined" && IRX_ERROR.show) {
          IRX_ERROR.show(status, answer, line);
        } else {
          status.textContent = line;
        }
      };
      if (mail) {
        const lines = [
          `Name: ${payload.name}`,
          `Company: ${payload.company || "—"}`,
          `Email: ${payload.email}`,
          `Country / city: ${payload.country}`,
          `Product: ${payload.product}`,
          `Quantity: ${payload.quantity || "—"}`,
          "",
          "Notes:",
          payload.message || "—"
        ];
        const subject = `Quote request — ${payload.name}${payload.company ? ", " + payload.company : ""}`;
        window.location.href =
          `${mail.href}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
        say("The request desk did not answer, so the same request is ready in your email app.");
      } else {
        say("The request could not be sent just now. Please try again in a moment.");
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Send request";
      }
    }
  });
}

/* The banners the owner recorded for a placement of this page: the home page
   or one of the two service categories — the freight transport services and
   the air services. The public route answers only the banners whose own days
   include today, and only their public words. A banner never blocks the page:
   a banner that cannot be read leaves its place empty. */
function bannerElement(item) {
  const node = document.createElement("p");
  node.className = "advert";
  const label = document.createElement("span");
  label.className = "advert-label";
  label.textContent = "Advertisement";
  const words = document.createElement("strong");
  words.textContent = item.title;
  node.append(label, words);
  return node;
}

async function loadBanners() {
  const slots = Array.from(document.querySelectorAll("[data-banner-placement]"));
  for (const slot of slots) {
    const placement = slot.getAttribute("data-banner-placement") || "";
    if (!placement) continue;
    try {
      const response = await fetch(
        `/api/public/banners?placement=${encodeURIComponent(placement)}`);
      if (!response.ok) continue;
      const data = await response.json();
      const items = data && data.ok && Array.isArray(data.items) ? data.items : [];
      slot.innerHTML = "";
      items.forEach((item) => {
        if (!item || !has(item.title)) return;
        slot.appendChild(bannerElement(item));
      });
      slot.hidden = items.length === 0;
    } catch (err) {
      /* A banner never blocks the page. */
    }
  }
  document.querySelectorAll("[data-banner-cat]").forEach((category) => {
    const slot = category.querySelector("[data-banner-placement]");
    category.hidden = !slot || slot.hidden;
  });
  document.querySelectorAll("[data-banner-band]").forEach((band) => {
    const bandSlots = Array.from(band.querySelectorAll("[data-banner-placement]"));
    band.hidden = bandSlots.every((slot) => slot.hidden);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  renderContact();
  renderProducts("all");
  setupFilters();
  setupNav();
  loadBanners();
  if (!mountEmbeddedForm()) {
    setupForm();
  }
});
