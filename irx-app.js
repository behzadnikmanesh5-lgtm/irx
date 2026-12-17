/* IRX COMMAND CENTER — the design only. Sample data, clearly labelled, and
   nothing else: no database, no agents, no channel connections. Every heading
   is bilingual, and the board turns for RTL and LTR. */

const SAMPLE = {
  buyers: [
    { id: "BUY-000001", name: { fa: "نورد‌هندل", en: "Nordhandel GmbH" }, country: { fa: "آلمان", en: "Germany" }, city: "Hamburg", industry: { fa: "واردات مواد غذایی", en: "Food import" }, wants: { fa: "پسته، زعفران", en: "Pistachios, saffron" }, stage: "negotiation", score: 84, value: 148000, email: "buyer@nordhandel.example" },
    { id: "BUY-000002", name: { fa: "گلف فودز", en: "Gulf Foods Trading" }, country: { fa: "امارات", en: "UAE" }, city: "Dubai", industry: { fa: "توزیع عمده", en: "Wholesale" }, wants: { fa: "زعفران، خرما", en: "Saffron, dates" }, stage: "quoted", score: 78, value: 56000, email: "buyer@gulffoods.example" },
    { id: "BUY-000003", name: { fa: "آناتولیا", en: "Anatolia Gıda" }, country: { fa: "ترکیه", en: "Türkiye" }, city: "Istanbul", industry: { fa: "صنایع غذایی", en: "Food industry" }, wants: { fa: "خرما، کشمش", en: "Dates, raisins" }, stage: "verified", score: 71, value: 42000, email: "buyer@anatolia.example" },
    { id: "BUY-000004", name: { fa: "خانه زعفران", en: "Saffron House" }, country: { fa: "هلند", en: "Netherlands" }, city: "Rotterdam", industry: { fa: "خرده‌فروشی ادویه", en: "Spice retail" }, wants: { fa: "زعفران", en: "Saffron" }, stage: "deal", score: 88, value: 21000, email: "buyer@saffronhouse.example" },
    { id: "BUY-000005", name: { fa: "ووچ نوتس", en: "Warsaw Nuts" }, country: { fa: "لهستان", en: "Poland" }, city: "Warsaw", industry: { fa: "فرآوری مغزها", en: "Nut processing" }, wants: { fa: "مغز پسته", en: "Pistachio kernels" }, stage: "lead", score: 63, value: 96000, email: "buyer@warsawnuts.example" },
    { id: "BUY-000006", name: { fa: "خانه پرشین", en: "Maison Persane" }, country: { fa: "فرانسه", en: "France" }, city: "Paris", industry: { fa: "خرده‌فروشی صنایع‌دستی", en: "Handicraft retail" }, wants: { fa: "مس، سفال", en: "Copper, ceramics" }, stage: "quoted", score: 74, value: 18000, email: "buyer@maisonpersane.example" }
  ],
  suppliers: [
    { id: "SUP-000001", name: { fa: "زعفران خراسان", en: "Khorasan Saffron" }, city: { fa: "مشهد", en: "Mashhad" }, product: { fa: "زعفران", en: "Saffron" }, capacity: { fa: "۱٫۲ تن در سال", en: "1.2 t / year" }, level: 3, phone: "+98 51 0000 0001" },
    { id: "SUP-000002", name: { fa: "اتحادیه پسته رفسنجان", en: "Rafsanjan Pistachio" }, city: { fa: "رفسنجان", en: "Rafsanjan" }, product: { fa: "پسته", en: "Pistachio" }, capacity: { fa: "۴۰۰ تن در سال", en: "400 t / year" }, level: 3, phone: "+98 34 0000 0002" },
    { id: "SUP-000003", name: { fa: "بسته‌بندی خرمای بم", en: "Bam Date Packing" }, city: { fa: "بم", en: "Bam" }, product: { fa: "خرما", en: "Dates" }, capacity: { fa: "۹۰۰ تن در سال", en: "900 t / year" }, level: 2, phone: "+98 34 0000 0003" },
    { id: "SUP-000004", name: { fa: "کارگاه مس اصفهان", en: "Isfahan Copper" }, city: { fa: "اصفهان", en: "Isfahan" }, product: { fa: "مس", en: "Copperware" }, capacity: { fa: "۶۰۰ عدد در ماه", en: "600 pcs / month" }, level: 2, phone: "+98 31 0000 0004" },
    { id: "SUP-000005", name: { fa: "سفال نیشابور", en: "Nishapur Ceramics" }, city: { fa: "نیشابور", en: "Nishapur" }, product: { fa: "سفال", en: "Ceramics" }, capacity: { fa: "۴٬۰۰۰ عدد در ماه", en: "4,000 pcs / month" }, level: 1, phone: "+98 51 0000 0005" },
    { id: "SUP-000006", name: { fa: "قیر پاسارگاد", en: "Pasargad Bitumen" }, city: { fa: "تهران", en: "Tehran" }, product: { fa: "قیر", en: "Bitumen" }, capacity: { fa: "۱۲٬۰۰۰ تن در سال", en: "12,000 t / year" }, level: 3, phone: "+98 21 0000 0006" }
  ],
  logistics: [
    { id: "LOG-000001", name: { fa: "پرشیا لاین", en: "Persia Line" }, city: { fa: "تهران", en: "Tehran" }, service: { fa: "حمل دریایی", en: "Sea freight" }, capacity: { fa: "هامبورگ، جبل‌علی", en: "Hamburg, Jebel Ali" }, level: 3, phone: "+98 21 0000 0101" },
    { id: "LOG-000002", name: { fa: "البرز کارگو", en: "Alborz Cargo" }, city: { fa: "تهران", en: "Tehran" }, service: { fa: "حمل هوایی", en: "Air freight" }, capacity: { fa: "اروپا، ۲۴ ساعت", en: "Europe, 24 h" }, level: 3, phone: "+98 21 0000 0102" },
    { id: "LOG-000003", name: { fa: "بیمه خزر", en: "Caspian Insurance" }, city: { fa: "تهران", en: "Tehran" }, service: { fa: "بیمه محموله", en: "Cargo insurance" }, capacity: { fa: "۰٫۳٪ ارزش CIF", en: "0.3 % of CIF" }, level: 2, phone: "+98 21 0000 0103" },
    { id: "LOG-000004", name: { fa: "ترخیص کاوه", en: "Kaveh Customs" }, city: { fa: "بندرعباس", en: "Bandar Abbas" }, service: { fa: "ترخیص و اسناد", en: "Customs & documents" }, capacity: { fa: "۳ روز برای هر محموله", en: "3 days / shipment" }, level: 2, phone: "+98 76 0000 0104" }
  ],
  products: [
    { id: "PRD-000001", name: { fa: "پسته اکبری", en: "Pistachio Akbari" }, cat: { fa: "خشکبار", en: "Dried fruit" }, image: "images/pistachio.jpg", moq: { fa: "۵۰ کیلو", en: "50 kg" }, suppliers: 3 },
    { id: "PRD-000002", name: { fa: "زعفران نگین", en: "Saffron Negin" }, cat: { fa: "ادویه", en: "Spices" }, image: "images/saffron.jpg", moq: { fa: "۱ کیلو", en: "1 kg" }, suppliers: 2 },
    { id: "PRD-000003", name: { fa: "خرمای مضافتی", en: "Mazafati Dates" }, cat: { fa: "مواد غذایی", en: "Food" }, image: "images/dates.jpg", moq: { fa: "۱۰۰ کیلو", en: "100 kg" }, suppliers: 2 },
    { id: "PRD-000004", name: { fa: "قیر ۶۰/۷۰", en: "Bitumen 60/70" }, cat: { fa: "پتروشیمی", en: "Petrochemicals" }, image: "images/refinery.jpg", moq: { fa: "۲۰ تن", en: "20 t" }, suppliers: 1 },
    { id: "PRD-000005", name: { fa: "سینی مس", en: "Copper Tray" }, cat: { fa: "صنایع‌دستی", en: "Handicrafts" }, image: "images/copper.jpg", moq: { fa: "۲۰ عدد", en: "20 pcs" }, suppliers: 1 },
    { id: "PRD-000006", name: { fa: "کاسه سفالی", en: "Ceramic Bowl" }, cat: { fa: "صنایع‌دستی", en: "Handicrafts" }, image: "images/ceramic.jpg", moq: { fa: "۲۴ عدد", en: "24 pcs" }, suppliers: 1 }
  ],
  rfqs: [
    { id: "RFQ-000001", product: { fa: "پسته اکبری", en: "Pistachio Akbari" }, qty: "20 t", dest: { fa: "آلمان", en: "Germany" }, due: { fa: "۶ روز", en: "6 days" }, stage: "quoted", buyer: { fa: "نورد‌هندل", en: "Nordhandel" } },
    { id: "RFQ-000002", product: { fa: "زعفران نگین", en: "Saffron Negin" }, qty: "12 kg", dest: { fa: "هلند", en: "Netherlands" }, due: { fa: "۲ روز", en: "2 days" }, stage: "negotiation", buyer: { fa: "خانه زعفران", en: "Saffron House" } },
    { id: "RFQ-000003", product: { fa: "خرمای مضافتی", en: "Mazafati Dates" }, qty: "40 t", dest: { fa: "ترکیه", en: "Türkiye" }, due: { fa: "۱۱ روز", en: "11 days" }, stage: "matching", buyer: { fa: "آناتولیا", en: "Anatolia" } },
    { id: "RFQ-000004", product: { fa: "قیر ۶۰/۷۰", en: "Bitumen 60/70" }, qty: "500 t", dest: { fa: "قزاقستان", en: "Kazakhstan" }, due: { fa: "۴ روز", en: "4 days" }, stage: "matching", buyer: { fa: "جاده آلماتی", en: "Almaty Road" } }
  ],
  deals: [
    { id: "DEAL-000001", product: { fa: "زعفران نگین", en: "Saffron Negin" }, buyer: { fa: "نورد‌هندل", en: "Nordhandel" }, value: 56000, commission: 1680, stage: "closed" },
    { id: "DEAL-000002", product: { fa: "پسته اکبری", en: "Pistachio Akbari" }, buyer: { fa: "گلف فودز", en: "Gulf Foods" }, value: 148000, commission: 4440, stage: "shipping" },
    { id: "DEAL-000003", product: { fa: "خرمای مضافتی", en: "Mazafati Dates" }, buyer: { fa: "آناتولیا", en: "Anatolia" }, value: 42000, commission: 1260, stage: "inspection" },
    { id: "DEAL-000004", product: { fa: "قیر ۶۰/۷۰", en: "Bitumen 60/70" }, buyer: { fa: "جاده آلماتی", en: "Almaty Road" }, value: 132000, commission: 2640, stage: "contract" }
  ]
};

const WORD = {
  fa: { sample: "داده‌ی نمونه", all: "همه", search: "جست‌وجو در خریداران، تأمین‌کنندگان و محصولات...", open: "پرونده", back: "بازگشت", detail: "جزئیات", wants: "می‌خواهد", stage: "مرحله", score: "امتیاز", value: "ارزش", email: "ایمیل", city: "شهر", country: "کشور", industry: "زمینه", capacity: "ظرفیت", product: "محصول", suppliers: "تأمین‌کننده", moq: "حداقل سفارش", qty: "مقدار", dest: "مقصد", due: "مهلت", buyer: "خریدار", commission: "کمیسیون", service: "خدمت", level: "سطح", status: "وضعیت", whatsapp: "پیام در تلگرام", price: "استعلام قیمت", empty: "موردی نیست.", page: "صفحه" },
  en: { sample: "sample data", all: "All", search: "Search buyers, suppliers and products...", open: "Open the file", back: "Back", detail: "Details", wants: "Wants", stage: "Stage", score: "Score", value: "Value", email: "Email", city: "City", country: "Country", industry: "Industry", capacity: "Capacity", product: "Product", suppliers: "suppliers", moq: "MOQ", qty: "Quantity", dest: "Destination", due: "Due", buyer: "Buyer", commission: "Commission", service: "Service", level: "Level", status: "Status", whatsapp: "Message on Telegram", price: "Ask a price", empty: "Nothing here.", page: "page" }
};

const STAGE_LABEL = {
  lead: { fa: "سرنخ", en: "Lead" }, verified: { fa: "اعتبارسنجی", en: "Verified" },
  quoted: { fa: "پیشنهاد ارسال‌شده", en: "Quoted" }, negotiation: { fa: "در مذاکره", en: "Negotiation" },
  deal: { fa: "معامله", en: "Deal" }, matching: { fa: "در تطبیق", en: "Matching" },
  contract: { fa: "قرارداد", en: "Contract" }, inspection: { fa: "بازرسی", en: "Inspection" },
  shipping: { fa: "حمل", en: "Shipping" }, closed: { fa: "تکمیل‌شده", en: "Closed" }
};

let lang = "fa";

function t(key) {
  return (WORD[lang] || WORD.en)[key] || key;
}

function L(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  return value[lang] || value.en || "";
}

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
  });
}

function tag(stage) {
  return '<span class="tag tag-' + (stage === "closed" || stage === "deal" || stage === "contract" ? "ok" : stage === "negotiation" || stage === "inspection" ? "gold" : stage === "quoted" || stage === "shipping" ? "info" : "mute") + '">' + esc(L(STAGE_LABEL[stage])) + "</span>";
}

function pageHead(title, sub, sample) {
  return '<div class="page-title">' +
    '<div><h1>' + esc(title) + "</h1>" + (sub ? '<p>' + esc(sub) + "</p>" : "") + "</div>" +
    (sample ? '<span class="sample-tag">' + t("sample") + "</span>" : "") +
    "</div>";
}

function empty() {
  return '<p class="empty">' + t("empty") + "</p>";
}

/* ---------------- pages ---------------- */

function buyersPage() {
  const rows = SAMPLE.buyers.map(function (buyer) {
    return '<button class="row-card" data-open="buyer" data-id="' + buyer.id + '">' +
      '<div class="row-main"><strong>' + esc(L(buyer.name)) + "</strong>" +
      '<span class="row-sub">' + esc(L(buyer.country)) + " · " + esc(buyer.city) + " · " + esc(L(buyer.industry)) + "</span></div>" +
      '<div class="row-want"><small>' + t("wants") + "</small>" + esc(L(buyer.wants)) + "</div>" +
      '<div class="row-meta">' + tag(buyer.stage) + '<span class="score">' + t("score") + " " + buyer.score + "</span></div>" +
      "</button>";
  }).join("");

  return pageHead(L({ fa: "خریداران خارجی", en: "Foreign buyers" }), L({ fa: "فهرست نمونه‌ی خریداران شناسایی‌شده.", en: "A sample list of the buyers we found." }), true) +
    '<div class="panel"><div class="rows">' + (rows || empty()) + "</div></div>";
}

function buyerPage(id) {
  const buyer = SAMPLE.buyers.find(function (item) { return item.id === id; }) || SAMPLE.buyers[0];
  const rows = [
    [t("country"), L(buyer.country) + " · " + buyer.city],
    [t("industry"), L(buyer.industry)],
    [t("wants"), L(buyer.wants)],
    [t("stage"), L(STAGE_LABEL[buyer.stage])],
    [t("score"), buyer.score + "/100"],
    [t("value"), "$" + buyer.value.toLocaleString("en-US")],
    [t("email"), buyer.email]
  ].map(function (row) {
    return "<div><dt>" + esc(row[0]) + "</dt><dd>" + esc(row[1]) + "</dd></div>";
  }).join("");

  return '<button class="back" data-view="buyers">← ' + t("back") + "</button>" +
    pageHead(L(buyer.name), buyer.id, true) +
    '<div class="panel"><dl class="detail">' + rows + "</dl>" +
    '<div class="actions">' +
    '<button class="btn-ghost" data-fake="message">' + t("whatsapp") + "</button>" +
    '<button class="btn-gold" data-fake="price">' + t("price") + "</button>" +
    "</div></div>";
}

function suppliersPage() {
  return directoryPage({
    fa: "عمده‌فروشان ایران", en: "Wholesalers in Iran"
  }, SAMPLE.suppliers, "suppliers", function (row) {
    return '<div class="row-want"><small>' + t("product") + "</small>" + esc(L(row.product)) + "</div>" +
      '<div class="row-meta"><span class="tag tag-' + (row.level >= 3 ? "ok" : row.level >= 2 ? "gold" : "info") + '">' + t("level") + " " + row.level + "</span><span class=\"phone\">" + esc(row.phone) + "</span></div>";
  });
}

function logisticsPage() {
  return directoryPage({
    fa: "حمل، بیمه و ترخیص", en: "Freight, insurance & customs"
  }, SAMPLE.logistics, "logistics", function (row) {
    return '<div class="row-want"><small>' + t("service") + "</small>" + esc(L(row.service)) + "</div>" +
      '<div class="row-meta"><span class="tag tag-info">' + esc(L(row.capacity)) + '</span><span class="phone">' + esc(row.phone) + "</span></div>";
  });
}

function directoryPage(title, list, view, extra) {
  const rows = list.map(function (row) {
    return '<button class="row-card" data-open="' + view + '" data-id="' + row.id + '">' +
      '<div class="row-main"><strong>' + esc(L(row.name)) + "</strong>" +
      '<span class="row-sub">' + esc(L(row.city)) + " · " + esc(row.capacity ? L(row.capacity) : "") + "</span></div>" +
      extra(row) +
      "</button>";
  }).join("");

  return pageHead(L(title), L({ fa: "فهرست نمونه، برای نمایش طراحی.", en: "Sample list, for the design." }), true) +
    '<div class="panel"><div class="rows">' + rows + "</div></div>";
}

function directoryDetail(view, id) {
  const list = view === "logistics" ? SAMPLE.logistics : SAMPLE.suppliers;
  const row = list.find(function (item) { return item.id === id; }) || list[0];
  const title = view === "logistics" ? L({ fa: "حمل و بیمه", en: "Freight & insurance" }) : L({ fa: "تأمین‌کننده", en: "Supplier" });
  const rows = [
    [t("city"), L(row.city)],
    [t("product"), L(row.product || row.service)],
    [t("capacity"), L(row.capacity)],
    [t("level"), String(row.level)],
    ["Telegram", "—"],
    ["Phone", row.phone]
  ].map(function (item) {
    return "<div><dt>" + esc(item[0]) + "</dt><dd>" + esc(item[1]) + "</dd></div>";
  }).join("");

  return '<button class="back" data-view="' + view + '">← ' + t("back") + "</button>" +
    pageHead(L(row.name), title, true) +
    '<div class="panel"><dl class="detail">' + rows + "</dl>" +
    '<div class="actions">' +
    '<button class="btn-ghost" data-fake="message">' + t("whatsapp") + "</button>" +
    '<button class="btn-gold" data-fake="price">' + t("price") + "</button>" +
    "</div></div>";
}

function productsPage() {
  const cards = SAMPLE.products.map(function (product) {
    return '<article class="prod-card">' +
      '<div class="prod-img"><img src="' + product.image + '" alt="' + esc(L(product.name)) + '" loading="lazy" decoding="async" /></div>' +
      '<div class="prod-body"><small>' + esc(L(product.cat)) + "</small>" +
      "<strong>" + esc(L(product.name)) + "</strong>" +
      '<p>' + t("moq") + " " + esc(L(product.moq)) + " · " + product.suppliers + " " + t("suppliers") + "</p>" +
      "</div></article>";
  }).join("");

  return pageHead(L({ fa: "محصولات", en: "Products" }), L({ fa: "شش گروه نمونه با عکس واقعی.", en: "Six sample groups with real photographs." }), true) +
    '<div class="prod-grid">' + cards + "</div>";
}

function rfqsPage() {
  const rows = SAMPLE.rfqs.map(function (rfq) {
    return '<div class="row-card">' +
      '<div class="row-main"><strong>' + esc(L(rfq.product)) + "</strong>" +
      '<span class="row-sub">' + esc(rfq.qty) + " → " + esc(L(rfq.dest)) + "</span></div>" +
      '<div class="row-want"><small>' + t("due") + "</small>" + esc(L(rfq.due)) + "</div>" +
      '<div class="row-meta">' + tag(rfq.stage) + '<span class="row-sub">' + esc(L(rfq.buyer)) + "</span></div>" +
      "</div>";
  }).join("");

  return pageHead(L({ fa: "RFQ و استعلام قیمت", en: "RFQ & quotations" }), L({ fa: "چهار درخواست نمونه با مرحله و مهلت.", en: "Four sample requests with stage and due date." }), true) +
    '<div class="panel"><div class="rows">' + rows + "</div></div>";
}

function dealsPage() {
  const rows = SAMPLE.deals.map(function (deal) {
    return '<div class="row-card">' +
      '<div class="row-main"><strong>' + esc(L(deal.product)) + "</strong>" +
      '<span class="row-sub">' + esc(L(deal.buyer)) + "</span></div>" +
      '<div class="row-want"><small>' + t("value") + "</small>$" + deal.value.toLocaleString("en-US") + "</div>" +
      '<div class="row-meta">' + tag(deal.stage) + '<span class="row-sub">' + t("commission") + " $" + deal.commission.toLocaleString("en-US") + "</span></div>" +
      "</div>";
  }).join("");

  return pageHead(L({ fa: "معاملات", en: "Deals" }), L({ fa: "چهار پرونده‌ی نمونه در مرحله‌های مختلف.", en: "Four sample files at different stages." }), true) +
    '<div class="panel"><div class="rows">' + rows + "</div></div>";
}

function reportsPage() {
  const items = [
    [L({ fa: "خریداران شناسایی‌شده", en: "Buyers found" }), "2,580", "+12%"],
    [L({ fa: "تأمین‌کنندگان ارزیابی‌شده", en: "Suppliers verified" }), "1,820", "+8%"],
    [L({ fa: "درخواست‌های جدید", en: "New requests" }), "156", "+20%"],
    [L({ fa: "معاملات فعال", en: "Active deals" }), "98", "+18%"]
  ].map(function (item) {
    return '<div class="report-card"><small>' + esc(item[0]) + '</small><strong>' + item[1] + '</strong><span>' + item[2] + "</span></div>";
  }).join("");

  return pageHead(L({ fa: "گزارش‌ها", en: "Reports" }), L({ fa: "اعداد نمونه‌ی داشبورد.", en: "The dashboard's sample numbers." }), true) +
    '<div class="report-grid">' + items + "</div>";
}

function documentsPage() {
  const list = [
    { fa: "گواهی مبدأ", en: "Certificate of origin" },
    { fa: "گزارش آزمایشگاه", en: "Laboratory report" },
    { fa: "لیست بسته‌بندی", en: "Packing list" },
    { fa: "پیش‌فاکتور", en: "Proforma invoice" }
  ].map(function (doc) {
    return '<div class="row-card"><div class="row-main"><strong>' + esc(L(doc)) + '</strong><span class="row-sub">' + L({ fa: "نمونه", en: "sample" }) + '</span></div></div>';
  }).join("");

  return pageHead(L({ fa: "اسناد", en: "Documents" }), L({ fa: "فهرست نمونه‌ی اسناد تجاری.", en: "A sample list of trade documents." }), true) +
    '<div class="panel"><div class="rows">' + list + "</div></div>";
}

function assistantPage() {
  return pageHead(L({ fa: "دستیار هوش مصنوعی", en: "AI assistant" }), L({ fa: "در نسخه‌ی نمایش، پیام آماده را نشان می‌دهد؛ ارسالی ندارد.", en: "In this design it writes the ready message; it sends nothing." }), true) +
    '<div class="panel chat-panel">' +
    '<div class="chat-line ai"><span class="ai-mini"></span><div class="bubble">' + L({ fa: "سلام. من دستیار IRX هستم؛ بگویید به خریدار چه بنویسم، پیام انگلیسی را آماده می‌کنم.", en: "Hello. I am the IRX assistant; tell me what to write to a buyer and I write the English." }) + "</div></div>" +
    '<div class="chat-input"><input id="aiText" type="text" placeholder="' + esc(L({ fa: "از من بپرس...", en: "Ask me anything..." })) + '" /><button id="aiSend" aria-label="send">↑</button></div>' +
    "</div>";
}

function settingsPage() {
  return pageHead(L({ fa: "تنظیمات", en: "Settings" }), L({ fa: "در نسخه‌ی نمایش، زبان و جهت صفحه.", en: "In this design: the language and the direction." }), true) +
    '<div class="panel"><div class="rows">' +
    '<div class="row-card"><div class="row-main"><strong>' + L({ fa: "زبان", en: "Language" }) + '</strong><span class="row-sub">فارسی / English</span></div>' +
    '<button class="btn-gold" data-lang-toggle>' + (lang === "fa" ? "English" : "فارسی") + "</button></div>" +
    '<div class="row-card"><div class="row-main"><strong>' + L({ fa: "جهت", en: "Direction" }) + '</strong><span class="row-sub">RTL / LTR</span></div>' +
    '<button class="btn-ghost" data-dir-toggle>' + (document.documentElement.dir === "rtl" ? "LTR" : "RTL") + "</button></div>" +
    "</div></div>";
}

/* ---------------- the board ---------------- */

const BOARD = document.getElementById("view");
const DASHBOARD = BOARD ? BOARD.innerHTML : "";

function route() {
  const hash = location.hash.replace(/^#\/?/, "");
  const parts = hash.split("/");
  const view = parts[0] || "dashboard";
  const id = parts[1] || "";

  const map = {
    dashboard: function () { return DASHBOARD; },
    buyers: function () { return id ? buyerPage(id) : buyersPage(); },
    suppliers: function () { return id ? directoryDetail("suppliers", id) : suppliersPage(); },
    logistics: function () { return id ? directoryDetail("logistics", id) : logisticsPage(); },
    products: productsPage,
    rfqs: rfqsPage,
    deals: dealsPage,
    reports: reportsPage,
    documents: documentsPage,
    assistant: assistantPage,
    settings: settingsPage
  };

  const content = document.getElementById("view");
  if (content) content.innerHTML = (map[view] || map.dashboard)();

  document.querySelectorAll(".nav-item").forEach(function (item) {
    item.classList.toggle("is-active", item.getAttribute("data-view") === view);
  });

  window.scrollTo(0, 0);
}

function applyDirection() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
}

document.addEventListener("click", function (event) {
  const nav = event.target.closest(".nav-item");
  if (nav) {
    location.hash = "#" + nav.getAttribute("data-view");
    return;
  }

  const open = event.target.closest("[data-open]");
  if (open) {
    location.hash = "#" + open.getAttribute("data-open") + "/" + open.getAttribute("data-id");
    return;
  }

  const back = event.target.closest("[data-view]");
  if (back) {
    location.hash = "#" + back.getAttribute("data-view");
    return;
  }

  const fake = event.target.closest("[data-fake]");
  if (fake) {
    comment = fake.getAttribute("data-fake") === "price"
      ? L({ fa: "استعلام قیمت در نسخه‌ی نمایش ارسال نمی‌شود.", en: "In this design the price request is not sent." })
      : L({ fa: "پیام تلگرام در نسخه‌ی نمایش ارسال نمی‌شود.", en: "In this design the Telegram message is not sent." });
    window.toast(comment);
    return;
  }

  const langToggle = event.target.closest("[data-lang-toggle]");
  if (langToggle) {
    lang = lang === "fa" ? "en" : "fa";
    applyDirection();
    route();
    return;
  }

  const dirToggle = event.target.closest("[data-dir-toggle]");
  if (dirToggle) {
    const dir = document.documentElement.dir === "rtl" ? "ltr" : "rtl";
    document.documentElement.dir = dir;
    lang = dir === "rtl" ? "fa" : "en";
    document.documentElement.lang = lang;
    route();
  }
});

window.addEventListener("hashchange", route);

window.toast = function (message) {
  const node = document.getElementById("toast");
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  clearTimeout(window.toast.timer);
  window.toast.timer = setTimeout(function () {
    node.hidden = true;
  }, 2600);
};

document.addEventListener("DOMContentLoaded", function () {
  applyDirection();
  route();
});

var comment = "";


/* The board is drawn at the design's 1400 px and scaled to the phone's width,
   from its top-left corner, so every block sits exactly where the design puts
   it. */
const DESIGN_WIDTH = 1400;

function fitBoard() {
  const shell = document.querySelector(".shell");
  if (!shell) return;

  const width = window.innerWidth || document.documentElement.clientWidth || DESIGN_WIDTH;
  const room = Math.max(width, 320);
  const scale = Math.max(0.34, Math.min(1, room / DESIGN_WIDTH));

  shell.style.transformOrigin = "top left";
  shell.style.transform = "scale(" + scale + ")";
  shell.style.marginBottom = "-" + Math.round((1 - scale) * shell.offsetHeight) + "px";
}

window.addEventListener("resize", fitBoard);
window.addEventListener("orientationchange", function () {
  setTimeout(fitBoard, 120);
});

document.addEventListener("DOMContentLoaded", function () {
  fitBoard();
  setTimeout(fitBoard, 80);
  setTimeout(fitBoard, 400);
});


/* The assistant writes the first message in the design: cooperation, and it
   asks what the buyer needs. No quantity and no price go with it. */
const READY = {
  fa: "با سلام و احترام،\n\nما IRX هستیم، نماینده تأمین و تجارت بین‌الملل در ایران. با شبکه‌ای از تولیدکنندگان و تأمین‌کنندگان ایرانی در ارتباط هستیم و می‌توانیم کالای مورد نیاز شما را با کیفیت بررسی‌شده و اسناد کامل تأمین کنیم.\n\nلطفاً بفرمایید دقیقاً چه کالایی لازم دارید، بسته‌بندی و مقصدتان کجاست تا پیشنهاد همکاری و شرایط را برایتان آماده کنیم.\n\nبا احترام\nIRX — Your Trade Partner in Iran",
  en: "Dear Sir or Madam,\n\nWe are IRX, an independent sourcing and trade representation house in Iran. We work with a network of Iranian producers and suppliers, and we can source what you need with checked quality and complete documents.\n\nPlease tell us which goods you are looking for, your packing and your destination, and we will prepare our cooperation and terms.\n\nKind regards,\nIRX — Your Trade Partner in Iran"
};

async function postAction(pathname, body) {
  const res = await fetch(pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {})
  });
  const payload = await res.json();
  if (!res.ok || !payload || payload.ok === false) {
    throw new Error((payload && payload.error) || "HTTP " + res.status);
  }
  return payload;
}

async function assistantReply() {
  const panel = document.querySelector(".chat-panel");
  const field = document.getElementById("aiText");
  if (!panel || !field) return;

  const question = field.value.trim();
  if (!question) return;
  field.value = "";

  const mine = document.createElement("div");
  mine.className = "chat-line me";
  mine.innerHTML = '<div class="bubble me">' + esc(question) + "</div>";

  const reply = document.createElement("div");
  reply.className = "chat-line ai";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = "…";
  reply.innerHTML = '<span class="ai-mini"></span>';
  reply.appendChild(bubble);

  panel.insertBefore(mine, panel.querySelector(".chat-input"));
  panel.insertBefore(reply, panel.querySelector(".chat-input"));
  reply.scrollIntoView({ block: "nearest" });

  let answer = "";
  let note = "";

  if (serverMode) {
    try {
      const response = await postAction("/api/assistant", { text: question, history: chat.slice(-8) });
      answer = lang === "fa" ? response.fa || response.en : response.en || response.fa;
    } catch (err) {
      note = lang === "fa"
        ? "\n\n( بدون اتصال به ChatGPT جواب قالب آماده است: " + err.message + " )"
        : "\n\n(The ChatGPT answer is unavailable; this is the prepared template: " + err.message + " )";
    }
  }

  if (!answer) {
    answer = /(قیمت|تعداد|price|quantity|\d{2,})/i.test(question)
      ? L({ fa: "قیمت و تعداد در پیام اول نمی‌آید؛ اول نیاز خریدار را می‌پرسیم.\n\n", en: "A quantity and a price do not go in the first message; first we ask what the buyer needs.\n\n" }) + READY[lang]
      : READY[lang];
  }

  bubble.textContent = answer + note;
  reply.scrollIntoView({ block: "nearest" });
}

document.addEventListener("click", function (event) {
  if (event.target.closest("#aiSend")) assistantReply();
});

document.addEventListener("keydown", function (event) {
  if (event.target && event.target.id === "aiText" && event.key === "Enter") {
    event.preventDefault();
    assistantReply();
  }
});
