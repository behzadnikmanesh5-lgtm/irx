/* IRX — everything on the public site that changes: contact details, the
   catalogue, the services, the trade paths and the countries the built pages
   are made from. Edit this file only; keep the quotes and the commas.

   An empty string means "not published yet": the link or the field is hidden,
   so nothing broken is shown to a customer. Fill it in when you have it.

   Every product, service, trade path and country has its English and its
   Persian (fa): the built pages are written in both languages, English left to
   right and Persian right to left. */

const SITE = {
  brand: "IRX",
  tagline: "Connecting Businesses. Facilitating Global Trade.",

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
    origin: "IR",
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
    fa: {
      name: "زعفران، نگین درجه یک",
      cat: "زعفران و ادویه",
      blurb: "رشته‌های سرخ تیره، چیده‌شده از نوک کلاله. بسته‌بندی در قوطی‌های ۱۰۰ گرمی و ۱ کیلوگرمی مواد غذایی، با برگه آزمایش برای هر محموله.",
      moq: "حداقل سفارش ۱ کیلوگرم",
      specs: [
        ["خاستگاه", "خراسان"],
        ["درجه", "نگین، تمام‌سرخ"],
        ["بسته‌بندی", "قوطی ۱۰۰ گرمی / ۱ کیلوگرمی"]
      ]
    },
    colors: ["#e0a233", "#a8531a"]
  },
  {
    name: "Saffron, Sargol grade",
    category: "saffron",
    origin: "IR",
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
    fa: {
      name: "زعفران، درجه سرگل",
      cat: "زعفران و ادویه",
      blurb: "رشته‌های تمام‌سرخ برای بسته‌بندی خرده‌فروشی و ترکیب ادویه. الک‌شده، فلزیابی‌شده و پر شده با نیتروژن.",
      moq: "حداقل سفارش ۲ کیلوگرم",
      specs: [
        ["خاستگاه", "خراسان"],
        ["درجه", "سرگل، رشته بریده"],
        ["بسته‌بندی", "قوطی ۵۰ گرمی / ۵۰۰ گرمی"]
      ]
    },
    colors: ["#d99a2b", "#8e4a16"]
  },
  {
    name: "Hand-knotted Tabriz rug",
    category: "rugs",
    origin: "IR",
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
    fa: {
      name: "فرش دستباف تبریز",
      cat: "فرش و گلیم",
      blurb: "پرز پشمی روی چله پنبه‌ای، ۲۵۰ × ۳۵۰ سانتی‌متر، حدود ۵۰۰٬۰۰۰ گره. عکس و اندازه‌های همان قطعه پیش از پرداخت.",
      moq: "حداقل سفارش ۱ قطعه",
      specs: [
        ["اندازه", "۲۵۰ × ۳۵۰ سانتی‌متر"],
        ["گره", "حدود ۵۰۰٬۰۰۰"],
        ["بافت", "دست‌باف، تبریز"]
      ]
    },
    colors: ["#9c3f2b", "#4a1f18"]
  },
  {
    name: "Kilim runner, flat weave",
    category: "rugs",
    origin: "IR",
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
    fa: {
      name: "گلیم راهرو، بافت تخت",
      cat: "فرش و گلیم",
      blurb: "گلیم پشمی دست‌باف، ۸۰ × ۳۰۰ سانتی‌متر، با رنگ‌های طبیعی. در کارتن ۱۲ کیلوگرمی پیچیده می‌شود؛ ده تخته در یک پالت جا می‌گیرد.",
      moq: "حداقل سفارش ۱۰ تخته",
      specs: [
        ["اندازه", "۸۰ × ۳۰۰ سانتی‌متر"],
        ["وزن", "حدود ۴ کیلوگرم"],
        ["بسته‌بندی", "کارتن ۱۲ کیلوگرمی"]
      ]
    },
    colors: ["#b5562f", "#6b2a1d"]
  },
  {
    name: "Hammered copper tray",
    category: "handicrafts",
    origin: "IR",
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
    fa: {
      name: "سینی مسی چکش‌خورده",
      cat: "صنایع دستی",
      blurb: "مس دست‌چکش‌خورده اصفهان، ۴۰ سانتی‌متر، با پوشش داخلی مجاز مواد غذایی. هر سینی کمی متفاوت است — عکس‌های همان سری پیش از ارسال.",
      moq: "حداقل سفارش ۲۰ عدد",
      specs: [
        ["قطر", "۴۰ سانتی‌متر"],
        ["پرداخت", "پوشش مجاز مواد غذایی"],
        ["خاستگاه", "اصفهان"]
      ]
    },
    colors: ["#c98a4b", "#7b4620"]
  },
  {
    name: "Nishapur turquoise bowl",
    category: "handicrafts",
    origin: "IR",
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
    fa: {
      name: "کاسه فیروزه‌ای نیشابور",
      cat: "صنایع دستی",
      blurb: "سرامیک لعاب‌دار فیروزه‌کوبی، ۲۲ سانتی‌متر. هر کاسه در جعبه فوم جداگانه؛ ۲۴ کاسه در کارتن.",
      moq: "حداقل سفارش ۲۴ عدد",
      specs: [
        ["قطر", "۲۲ سانتی‌متر"],
        ["بسته‌بندی", "۲۴ عدد در کارتن"],
        ["خاستگاه", "نیشابور"]
      ]
    },
    colors: ["#3d8a84", "#1c4644"]
  },
  {
    name: "Ghalamkar tablecloth",
    category: "textiles",
    origin: "IR",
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
    fa: {
      name: "رومیزی قلمکار",
      cat: "پارچه و نساجی",
      blurb: "پنبه چاپی قلمکار دستی، ۱۵۰ × ۲۲۰ سانتی‌متر، رنگ‌ثابت و قابل شست‌وشو با ماشین در ۳۰ درجه. شش طرح در محدوده کنونی.",
      moq: "حداقل سفارش ۳۰ عدد",
      specs: [
        ["اندازه", "۱۵۰ × ۲۲۰ سانتی‌متر"],
        ["نگهداری", "شست‌وشوی ماشینی ۳۰ درجه"],
        ["طرح‌ها", "۶ طرح در محدوده"]
      ]
    },
    colors: ["#3f5f8a", "#22334d"]
  },
  {
    name: "Double-distilled rosewater",
    category: "food",
    origin: "IR",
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
    fa: {
      name: "گلاب دوآتشه",
      cat: "مواد غذایی",
      blurb: "از گلستان‌های قمصر، دوآتشه، در بطری‌های شیشه‌ای ۱ لیتری با پلمب دست‌نخورده. ۱۲ بطری در کارتن.",
      moq: "حداقل سفارش ۶۰ بطری",
      specs: [
        ["حجم", "شیشه ۱ لیتری"],
        ["تقطیر", "دوآتشه"],
        ["بسته‌بندی", "۱۲ عدد در کارتن"]
      ]
    },
    colors: ["#c98ba4", "#7d4257"]
  },
  {
    name: "Akbari pistachios, roasted",
    category: "food",
    origin: "IR",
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
    fa: {
      name: "پسته اکبری، بوداده",
      cat: "مواد غذایی",
      blurb: "پسته‌های درشت اکبری، بوداده و کمی نمک‌زده، در کیسه‌های وکیوم ۵ کیلوگرمی. برگه آزمایش آفلاتوکسین با هر محموله.",
      moq: "حداقل سفارش ۵۰ کیلوگرم",
      specs: [
        ["درجه", "اکبری، درشت"],
        ["بسته‌بندی", "وکیوم ۵ کیلوگرمی"],
        ["آزمایش", "آفلاتوکسین برای هر محموله"]
      ]
    },
    colors: ["#8f9a4a", "#4b5324"]
  },
  {
    name: "Dried barberries (zereshk)",
    category: "food",
    origin: "IR",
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
    fa: {
      name: "زرشک خشک",
      cat: "مواد غذایی",
      blurb: "خشک‌شده در آفتاب، پاک‌شده و درجه‌بندی‌شده، در کیسه‌های ۱ کیلوگرمی. رایج در پلو و به‌عنوان طعم ترش برای ترکیب‌کنندگان ادویه.",
      moq: "حداقل سفارش ۲۵ کیلوگرم",
      specs: [
        ["بسته‌بندی", "کیسه ۱ کیلوگرمی"],
        ["رطوبت", "حدود ۱۲٪"],
        ["درجه‌بندی", "پاک‌شده، دست‌چین"]
      ]
    },
    colors: ["#b8323c", "#6d1620"]
  },
  {
    name: "Bitumen 60/70",
    category: "petro",
    origin: "IR",
    cat: "Oil & petrochemicals",
    blurb: "Penetration-grade bitumen in 180 kg drums or 1 MT jumbo bags, with the test certificate of each lot.",
    image: "images/refinery.jpg",
    moq: "MOQ 20 t",
    specs: [
      ["Grade", "60/70"],
      ["Packing", "180 kg drums"],
      ["Certificate", "Test report per lot"]
    ],
    fa: {
      name: "قیر ۶۰/۷۰",
      cat: "نفت و پتروشیمی",
      blurb: "قیر نفوذی در بشکه‌های ۱۸۰ کیلوگرمی یا کیسه‌های جامبو ۱ تنی، همراه گواهی آزمایش هر محموله.",
      moq: "حداقل سفارش ۲۰ تن",
      specs: [
        ["درجه", "۶۰/۷۰"],
        ["بسته‌بندی", "بشکه ۱۸۰ کیلوگرمی"],
        ["گواهی", "برگه آزمایش هر محموله"]
      ]
    },
    colors: ["#2a2f38", "#0d1014"]
  }
];

/* The services the site offers, the same six named on the home page. Every
   market and country page names them, an English page and a Persian one. */
const SERVICES = [
  { en: "Competitive Sourcing", fa: "تأمین رقابتی" },
  { en: "Quality Assurance", fa: "تضمین کیفیت" },
  { en: "Buying Representation", fa: "نمایندگی خرید" },
  { en: "Inspection & Verification", fa: "بازرسی و راستی‌آزمایی" },
  { en: "Logistics Coordination", fa: "هماهنگی لجستیک" },
  { en: "Trade Support & More", fa: "پشتیبانی تجاری و بیشتر" }
];

/* The four trade paths the platform serves, the same four the case engine
   takes (`domestic`, `export`, `import`, `service`). */
const TRADE_PATHS = [
  { key: "domestic", en: "Domestic", fa: "داخلی",
    note: { en: "Buying and delivery inside Iran, between an Iranian supplier and a buyer.",
      fa: "خرید و تحویل درون ایران، میان تأمین‌کننده ایرانی و خریدار." } },
  { key: "export", en: "Export", fa: "صادرات",
    note: { en: "From a supplier in Iran to a destination you name; a written offer with its delivery term.",
      fa: "از تأمین‌کننده در ایران به مقصدی که نام می‌برید؛ پیشنهاد کتبی همراه با شرط تحویل." } },
  { key: "import", en: "Import", fa: "واردات",
    note: { en: "Goods brought into Iran from a supplier you name or one we find.",
      fa: "کالایی که از تأمین‌کننده‌ای که نام می‌برید یا ما پیدا می‌کنیم به ایران وارد می‌شود." } },
  { key: "service", en: "Global service", fa: "خدمت جهانی",
    note: { en: "Sourcing, inspection or representation for a market outside Iran.",
      fa: "تأمین، بازرسی یا نمایندگی برای بازاری بیرون از ایران." } }
];

/* The countries the site speaks for. A country page shows the products whose
   `origin` is its code. Iran is the one market the house works from; every
   destination is quoted on request and no list of them is invented here. */
const COUNTRIES = [
  {
    code: "IR",
    name: { en: "Iran", fa: "ایران" },
    intro: {
      en: "IRX is an independent sourcing and trade representation house in Iran. The products on this site are sourced in Iran, inspected before packing and shipped with their documents to the destination you name.",
      fa: "IRX یک خانهٔ مستقل تأمین و نمایندگی تجاری در ایران است. محصولات این سایت از ایران تأمین می‌شوند، پیش از بسته‌بندی بازرسی می‌شوند و با مدارکشان به مقصدی که شما نام می‌برید ارسال می‌شوند."
    }
  }
];
