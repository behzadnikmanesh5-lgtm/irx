// Bazaar Export — catalogue rendering, filtering and inquiry emails.

const CONTACT_EMAIL = "export@bazaarexport.example";

const PRODUCTS = [
  {
    name: "Saffron, Negin grade 1",
    category: "saffron",
    cat: "Saffron & spices",
    blurb: "Deep red threads, cut at the top of the stigma. Packed in 100 g and 1 kg food-grade tins with a lab report on every lot.",
    price: "USD 1,050 / kg",
    moq: "MOQ 1 kg",
    colors: ["#e0a233", "#a8531a"]
  },
  {
    name: "Saffron, Sargol grade",
    category: "saffron",
    cat: "Saffron & spices",
    blurb: "All-red threads for retail packing and spice blending. Sieved, metal-detected and filled under nitrogen.",
    price: "USD 890 / kg",
    moq: "MOQ 2 kg",
    colors: ["#d99a2b", "#8e4a16"]
  },
  {
    name: "Hand-knotted Tabriz rug",
    category: "rugs",
    cat: "Rugs & kilims",
    blurb: "Wool pile on a cotton warp, 250 × 350 cm, around 500,000 knots. Photos and measurements of the exact piece before you pay.",
    price: "from USD 1,900 / piece",
    moq: "MOQ 1 piece",
    colors: ["#9c3f2b", "#4a1f18"]
  },
  {
    name: "Kilim runner, flat weave",
    category: "rugs",
    cat: "Rugs & kilims",
    blurb: "Handwoven wool runner, 80 × 300 cm, natural dyes. Rolls into a 12 kg carton; ten runners fit one pallet.",
    price: "USD 145 / piece",
    moq: "MOQ 10 pieces",
    colors: ["#b5562f", "#6b2a1d"]
  },
  {
    name: "Hammered copper tray",
    category: "handicrafts",
    cat: "Handicrafts",
    blurb: "Hand-beaten copper from Isfahan, 40 cm, sealed food-safe inside. Each tray is slightly different — photos of the batch before shipping.",
    price: "USD 38 / piece",
    moq: "MOQ 20 pieces",
    colors: ["#c98a4b", "#7b4620"]
  },
  {
    name: "Nishapur turquoise bowl",
    category: "handicrafts",
    cat: "Handicrafts",
    blurb: "Glazed ceramic with turquoise inlay, 22 cm. Packed in individual foam boxes; 24 bowls per carton.",
    price: "USD 26 / piece",
    moq: "MOQ 24 pieces",
    colors: ["#3d8a84", "#1c4644"]
  },
  {
    name: "Ghalamkar tablecloth",
    category: "textiles",
    cat: "Textiles",
    blurb: "Hand block-printed cotton, 150 × 220 cm, colourfast and machine washable at 30 °C. Six patterns in the current range.",
    price: "USD 21 / piece",
    moq: "MOQ 30 pieces",
    colors: ["#3f5f8a", "#22334d"]
  },
  {
    name: "Double-distilled rosewater",
    category: "food",
    cat: "Food",
    blurb: "From Qamsar rose fields, double distilled, in 1 L glass bottles with tamper seals. 12 bottles per carton.",
    price: "USD 7.50 / bottle",
    moq: "MOQ 60 bottles",
    colors: ["#c98ba4", "#7d4257"]
  },
  {
    name: "Akbari pistachios, roasted",
    category: "food",
    cat: "Food",
    blurb: "Long Akbari nuts, roasted and lightly salted, 5 kg vacuum bags. Lab report for aflatoxin with every lot.",
    price: "USD 14 / kg",
    moq: "MOQ 50 kg",
    colors: ["#8f9a4a", "#4b5324"]
  },
  {
    name: "Dried barberries (zereshk)",
    category: "food",
    cat: "Food",
    blurb: "Sun-dried, cleaned and sorted, 1 kg bags. Common in rice dishes and as a sour note for spice blenders.",
    price: "USD 6.80 / kg",
    moq: "MOQ 25 kg",
    colors: ["#b8323c", "#6d1620"]
  }
];

function inquiryLink(productName) {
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
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function renderProducts(filter) {
  const grid = document.getElementById("product-grid");
  if (!grid) return;

  const list = filter === "all"
    ? PRODUCTS
    : PRODUCTS.filter((p) => p.category === filter);

  grid.innerHTML = list.map((p) => `
    <article class="card">
      <div class="card-img" style="--c1:${p.colors[0]};--c2:${p.colors[1]}" role="img" aria-label="${p.name}"></div>
      <div class="card-body">
        <p class="card-cat">${p.cat}</p>
        <h3>${p.name}</h3>
        <p>${p.blurb}</p>
        <div class="card-meta">
          <span class="card-price">${p.price}</span>
          <span class="card-moq">${p.moq}</span>
        </div>
        <a class="card-ask" href="${inquiryLink(p.name)}">Ask for a quote →</a>
      </div>
    </article>
  `).join("");
}

function setupFilters() {
  const chips = Array.from(document.querySelectorAll(".chip"));
  chips.forEach((chip) => {
    chip.addEventListener("click", () => {
      chips.forEach((c) => c.classList.toggle("is-active", c === chip));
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

async function sendInquiry(payload) {
  const response = await fetch("/api/public/rfq", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok || !data || !data.ok) {
    throw new Error((data && data.error) || "the request desk is not reachable");
  }
  return data;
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

    try {
      const data = await sendInquiry(payload);
      form.reset();
      if (status) {
        status.hidden = false;
        status.textContent = `Saved as ${data.id}. We answer within two working days.`;
      }
    } catch (err) {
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
        `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
      if (status) {
        status.hidden = false;
        status.textContent = "The request desk did not answer, so your email app has the same request ready to send.";
      }
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Send request";
      }
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  renderProducts("all");
  setupFilters();
  setupNav();
  setupForm();
});
