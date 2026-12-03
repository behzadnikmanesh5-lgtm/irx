/* IRX — everything on the public site that changes: contact details and the
   catalogue. Edit this file only; keep the quotes and the commas.

   An empty string means "not published yet": the link or the field is hidden,
   so nothing broken is shown to a customer. Fill it in when you have it. */

const SITE = {
  brand: "IRX",
  tagline: "Your Trade Partner in Iran",

  /* No prices are shown on the site: every product is quoted on request.
     Keep your own numbers here if you want them near the product; nothing of
     this is published. */

  /* Contact: fill any of these and it appears on the site at once. */
  email: "behzadnikmanesh5@gmail.com",
  gmail: "",
  telegram: "",         // e.g. "https://t.me/irx_export"  (channel or account)
  whatsapp: "",         // e.g. "https://wa.me/98912xxxxxxx"
  phone: "",            // e.g. "+98 21 0000 0000"

  /* Order form. Paste Formester's embed link and the site shows that form
     instead of its own: Formester → your form → Share/Publish → Embed → copy
     the iframe src. Leave both empty to use the IRX request desk. */
  form: {
    embed: "",          // e.g. "https://formester.com/f/your-form"
    endpoint: ""        // optional: Formester's own POST endpoint, if you have one
  }
};

const PRODUCTS = [
  {
    name: "Saffron, Negin grade 1",
    category: "saffron",
    cat: "Saffron & spices",
    blurb: "Deep red threads, cut at the top of the stigma. Packed in 100 g and 1 kg food-grade tins with a lab report on every lot.",
    price: "USD 1,050 / kg",
    moq: "MOQ 1 kg",
    image: "",
    specs: [
      ["Origin", "Khorasan"],
      ["Grade", "Negin, all-red"],
      ["Packing", "100 g / 1 kg tins"]
    ],
    colors: ["#e0a233", "#a8531a"]
  },
  {
    name: "Saffron, Sargol grade",
    category: "saffron",
    cat: "Saffron & spices",
    blurb: "All-red threads for retail packing and spice blending. Sieved, metal-detected and filled under nitrogen.",
    price: "USD 890 / kg",
    moq: "MOQ 2 kg",
    image: "",
    specs: [
      ["Origin", "Khorasan"],
      ["Grade", "Sargol, cut filament"],
      ["Packing", "50 g / 500 g tins"]
    ],
    colors: ["#d99a2b", "#8e4a16"]
  },
  {
    name: "Hand-knotted Tabriz rug",
    category: "rugs",
    cat: "Rugs & kilims",
    blurb: "Wool pile on a cotton warp, 250 × 350 cm, around 500,000 knots. Photos and measurements of the exact piece before you pay.",
    price: "from USD 1,900 / piece",
    moq: "MOQ 1 piece",
    image: "",
    specs: [
      ["Size", "250 × 350 cm"],
      ["Knots", "≈ 500,000"],
      ["Weave", "Hand-knotted, Tabriz"]
    ],
    colors: ["#9c3f2b", "#4a1f18"]
  },
  {
    name: "Kilim runner, flat weave",
    category: "rugs",
    cat: "Rugs & kilims",
    blurb: "Handwoven wool runner, 80 × 300 cm, natural dyes. Rolls into a 12 kg carton; ten runners fit one pallet.",
    price: "USD 145 / piece",
    moq: "MOQ 10 pieces",
    image: "",
    specs: [
      ["Size", "80 × 300 cm"],
      ["Weight", "≈ 4 kg"],
      ["Packing", "12 kg carton"]
    ],
    colors: ["#b5562f", "#6b2a1d"]
  },
  {
    name: "Hammered copper tray",
    category: "handicrafts",
    cat: "Handicrafts",
    blurb: "Hand-beaten copper from Isfahan, 40 cm, sealed food-safe inside. Each tray is slightly different — photos of the batch before shipping.",
    price: "USD 38 / piece",
    moq: "MOQ 20 pieces",
    image: "",
    specs: [
      ["Diameter", "40 cm"],
      ["Finish", "Food-safe seal"],
      ["Origin", "Isfahan"]
    ],
    colors: ["#c98a4b", "#7b4620"]
  },
  {
    name: "Nishapur turquoise bowl",
    category: "handicrafts",
    cat: "Handicrafts",
    blurb: "Glazed ceramic with turquoise inlay, 22 cm. Packed in individual foam boxes; 24 bowls per carton.",
    price: "USD 26 / piece",
    moq: "MOQ 24 pieces",
    image: "",
    specs: [
      ["Diameter", "22 cm"],
      ["Packing", "24 per carton"],
      ["Origin", "Nishapur"]
    ],
    colors: ["#3d8a84", "#1c4644"]
  },
  {
    name: "Ghalamkar tablecloth",
    category: "textiles",
    cat: "Textiles",
    blurb: "Hand block-printed cotton, 150 × 220 cm, colourfast and machine washable at 30 °C. Six patterns in the current range.",
    price: "USD 21 / piece",
    moq: "MOQ 30 pieces",
    image: "",
    specs: [
      ["Size", "150 × 220 cm"],
      ["Care", "Machine wash 30 °C"],
      ["Patterns", "6 in range"]
    ],
    colors: ["#3f5f8a", "#22334d"]
  },
  {
    name: "Double-distilled rosewater",
    category: "food",
    cat: "Food",
    blurb: "From Qamsar rose fields, double distilled, in 1 L glass bottles with tamper seals. 12 bottles per carton.",
    price: "USD 7.50 / bottle",
    moq: "MOQ 60 bottles",
    image: "",
    specs: [
      ["Volume", "1 L glass"],
      ["Distillation", "Double"],
      ["Packing", "12 per carton"]
    ],
    colors: ["#c98ba4", "#7d4257"]
  },
  {
    name: "Akbari pistachios, roasted",
    category: "food",
    cat: "Food",
    blurb: "Long Akbari nuts, roasted and lightly salted, 5 kg vacuum bags. Lab report for aflatoxin with every lot.",
    price: "USD 14 / kg",
    moq: "MOQ 50 kg",
    image: "",
    specs: [
      ["Grade", "Akbari, long"],
      ["Packing", "5 kg vacuum"],
      ["Tests", "Aflatoxin per lot"]
    ],
    colors: ["#8f9a4a", "#4b5324"]
  },
  {
    name: "Dried barberries (zereshk)",
    category: "food",
    cat: "Food",
    blurb: "Sun-dried, cleaned and sorted, 1 kg bags. Common in rice dishes and as a sour note for spice blenders.",
    price: "USD 6.80 / kg",
    moq: "MOQ 25 kg",
    image: "",
    specs: [
      ["Packing", "1 kg bags"],
      ["Moisture", "≈ 12 %"],
      ["Sorting", "Cleaned, hand-picked"]
    ],
    colors: ["#b8323c", "#6d1620"]
  },
  {
    name: "Bitumen 60/70",
    category: "petro",
    cat: "Oil & petrochemicals",
    blurb: "Penetration-grade bitumen in 180 kg drums or 1 MT jumbo bags, with the test certificate of each lot.",
    image: "images/refinery.jpg",
    moq: "MOQ 20 t",
    specs: [
      ["Grade", "60/70"],
      ["Packing", "180 kg drums"],
      ["Certificate", "Test report per lot"]
    ],
    colors: ["#2a2f38", "#0d1014"]
  }
];
