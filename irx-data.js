/* IRX — seed data. Everything here is loaded once, then the live state
   in localStorage is what the dashboard works on. */

const UNIT_SEED = [
  { fa: "مدیریت مرکزی و برنامه‌ریزی", en: "Central command & planning", status: "active", taskFa: "تقسیم ۱۲ وظیفه جدید بین واحدها", taskEn: "Routing 12 new tasks across units", outputs: 38, rate: 97, monthCost: 145, last: 12 },
  { fa: "هوش تجاری و تحقیقات بازار", en: "Business intelligence & market research", status: "active", taskFa: "به‌روزرسانی گزارش تقاضای پسته در اروپا", taskEn: "Updating the EU pistachio demand report", outputs: 26, rate: 92, monthCost: 90, last: 34 },
  { fa: "شناسایی خریداران خارجی", en: "Foreign buyer discovery", status: "active", taskFa: "بررسی ۳۴ شرکت واردکننده در هلند", taskEn: "Screening 34 importers in the Netherlands", outputs: 61, rate: 88, monthCost: 85, last: 8 },
  { fa: "شناسایی تولیدکنندگان ایرانی", en: "Iranian supplier discovery", status: "active", taskFa: "جست‌وجوی کارخانه‌های جدید در شهرک صنعتی", taskEn: "Searching new factories in industrial estates", outputs: 54, rate: 90, monthCost: 80, last: 18 },
  { fa: "ارزیابی خریداران", en: "Buyer verification", status: "active", taskFa: "اعتبارسنجی سه خریدار ترکی", taskEn: "Verifying three Turkish buyers", outputs: 19, rate: 81, monthCost: 55, last: 52 },
  { fa: "ارزیابی تأمین‌کنندگان", en: "Supplier verification", status: "active", taskFa: "بررسی مدارک دو تأمین‌کننده قیر", taskEn: "Checking documents for two bitumen suppliers", outputs: 23, rate: 84, monthCost: 60, last: 41 },
  { fa: "هوش محصولات و صنایع", en: "Product & industry intelligence", status: "active", taskFa: "به‌روزرسانی ۱۵ گروه محصول", taskEn: "Refreshing the 15 product groups", outputs: 31, rate: 94, monthCost: 70, last: 26 },
  { fa: "شناسایی درخواست خرید و مناقصه", en: "RFQ & tender discovery", status: "active", taskFa: "پایش بازارگاه‌های B2B و مناقصات", taskEn: "Monitoring B2B marketplaces and tenders", outputs: 44, rate: 86, monthCost: 95, last: 6 },
  { fa: "تحلیل بازارهای صادراتی", en: "Export market analysis", status: "active", taskFa: "مقایسه مقاصد صادراتی زعفران", taskEn: "Comparing saffron export destinations", outputs: 12, rate: 89, monthCost: 65, last: 95 },
  { fa: "تطبیق خریدار و تأمین‌کننده", en: "Buyer–supplier matching", status: "active", taskFa: "تطبیق هفت درخواست خرید باز", taskEn: "Matching seven open RFQs", outputs: 47, rate: 93, monthCost: 110, last: 4 },
  { fa: "دریافت و مقایسه پیشنهاد قیمت", en: "Quote collection & comparison", status: "active", taskFa: "مقایسه پنج پیشنهاد برای پسته اکبری", taskEn: "Comparing five quotes for Akbari pistachio", outputs: 28, rate: 90, monthCost: 75, last: 22 },
  { fa: "ارتباطات و مکاتبات تجاری", en: "Trade communication", status: "active", taskFa: "تنظیم پاسخ برای خریدار آلمانی", taskEn: "Drafting a reply for the German buyer", outputs: 36, rate: 95, monthCost: 68, last: 9 },
  { fa: "ترجمه و تنظیم مکاتبات", en: "Translation & drafting", status: "active", taskFa: "ترجمه مشخصات فنی به انگلیسی", taskEn: "Translating technical specs to English", outputs: 58, rate: 96, monthCost: 45, last: 15 },
  { fa: "مدیریت تلگرام", en: "Telegram management", status: "active", taskFa: "بررسی پیام‌های کانال عمومی", taskEn: "Reviewing public channel messages", outputs: 22, rate: 79, monthCost: 40, last: 33 },
  { fa: "مدیریت واتساپ", en: "WhatsApp management", status: "waiting", taskFa: "در انتظار تأیید حساب WhatsApp Business", taskEn: "Waiting for WhatsApp Business approval", outputs: 8, rate: 64, monthCost: 35, last: 210 },
  { fa: "مدیریت اینستاگرام", en: "Instagram management", status: "active", taskFa: "آماده‌سازی محتوای معرفی محصول", taskEn: "Preparing product intro content", outputs: 14, rate: 72, monthCost: 50, last: 66 },
  { fa: "مدیریت وب‌سایت", en: "Website management", status: "active", taskFa: "بهینه‌سازی صفحات محصول برای جست‌وجو", taskEn: "Optimising product pages for search", outputs: 17, rate: 87, monthCost: 55, last: 120 },
  { fa: "بازاریابی و تبلیغات", en: "Marketing & advertising", status: "active", taskFa: "آزمون پیام ایمیلی برای واردکنندگان", taskEn: "Testing an email message for importers", outputs: 20, rate: 75, monthCost: 85, last: 48 },
  { fa: "مدیریت ایمیل", en: "Email management", status: "active", taskFa: "ارسال ۲۴ ایمیل شخصی‌سازی‌شده", taskEn: "Sending 24 personalised emails", outputs: 33, rate: 83, monthCost: 30, last: 27 },
  { fa: "پایش بازارگاه‌های بین‌المللی", en: "Marketplace monitoring", status: "active", taskFa: "پایش درخواست‌های جدید در سه بازارگاه", taskEn: "Monitoring new RFQs on three marketplaces", outputs: 41, rate: 85, monthCost: 60, last: 19 },
  { fa: "مدیریت مذاکرات و معاملات", en: "Negotiation & deal management", status: "active", taskFa: "پیگیری سه مذاکره در جریان", taskEn: "Following three live negotiations", outputs: 16, rate: 88, monthCost: 70, last: 30 },
  { fa: "هماهنگی بازرسی و نمونه‌برداری", en: "Inspection & sampling", status: "waiting", taskFa: "در انتظار نمونه پسته از رفسنجان", taskEn: "Waiting for pistachio samples from Rafsanjan", outputs: 9, rate: 70, monthCost: 45, last: 330 },
  { fa: "لجستیک و حمل‌ونقل", en: "Logistics & shipping", status: "active", taskFa: "دریافت نرخ حمل دریایی به هامبورگ", taskEn: "Getting a sea rate to Hamburg", outputs: 11, rate: 82, monthCost: 65, last: 74 },
  { fa: "امور اسناد و مدارک", en: "Documents & compliance files", status: "active", taskFa: "آماده‌سازی گواهی مبدأ برای محموله", taskEn: "Preparing a certificate of origin", outputs: 13, rate: 91, monthCost: 40, last: 140 },
  { fa: "کنترل مالی و کمیسیون", en: "Finance & commission control", status: "active", taskFa: "محاسبه کمیسیون معاملات تکمیل‌شده", taskEn: "Reconciling commission on closed deals", outputs: 18, rate: 94, monthCost: 55, last: 58 },
  { fa: "امنیت و حفاظت اطلاعات", en: "Security & data protection", status: "active", taskFa: "بازبینی سطح دسترسی کاربران", taskEn: "Reviewing user access levels", outputs: 7, rate: 98, monthCost: 50, last: 300 },
  { fa: "کنترل حقوقی و انطباق تجاری", en: "Legal & trade compliance", status: "active", taskFa: "بررسی محدودیت مقصد برای یک محموله", taskEn: "Checking destination restrictions for a shipment", outputs: 10, rate: 86, monthCost: 60, last: 185 },
  { fa: "نظارت مستقل و حسابرسی", en: "Independent audit", status: "active", taskFa: "بررسی خروجی واحد تطبیق", taskEn: "Auditing matching unit output", outputs: 6, rate: 96, monthCost: 45, last: 240 },
  { fa: "کنترل کیفیت و ارزیابی عملکرد", en: "Quality control & performance", status: "paused", taskFa: "متوقف تا پایان بازبینی شاخص‌ها", taskEn: "Paused until the metrics review ends", outputs: 4, rate: 75, monthCost: 35, last: 620 },
  { fa: "مدیریت خطا، بازیابی و تداوم", en: "Error handling & continuity", status: "error", taskFa: "خطای اتصال سرویس تلگرام — تلاش مجدد", taskEn: "Telegram service connection error — retrying", outputs: 3, rate: 61, monthCost: 40, last: 7 }
];

const BUYER_SEED = [
  { id: "BUY-000001", company: "Nordhandel GmbH", country: { fa: "آلمان", en: "Germany" }, city: "Hamburg", industry: { fa: "واردات مواد غذایی", en: "Food import" }, product: "Pistachios, saffron", stage: "negotiation", value: 148000, score: 84, verified: true, last: 120, email: "procurement@nordhandel.example" },
  { id: "BUY-000002", company: "Gulf Foods Trading LLC", country: { fa: "امارات", en: "UAE" }, city: "Dubai", industry: { fa: "توزیع عمده", en: "Wholesale distribution" }, product: "Saffron, dates", stage: "quoted", value: 56000, score: 78, verified: true, last: 300, email: "buy@gulffoods.example" },
  { id: "BUY-000003", company: "Anatolia Gıda A.Ş.", country: { fa: "ترکیه", en: "Türkiye" }, city: "Istanbul", industry: { fa: "صنایع غذایی", en: "Food manufacturing" }, product: "Dates, raisins", stage: "verified", value: 42000, score: 71, verified: true, last: 1440, email: "satinalma@anatoliagida.example" },
  { id: "BUY-000004", company: "Saffron House BV", country: { fa: "هلند", en: "Netherlands" }, city: "Rotterdam", industry: { fa: "خرده‌فروشی ادویه", en: "Spice retail" }, product: "Saffron 2 kg", stage: "deal", value: 21000, score: 88, verified: true, last: 60, email: "inkoop@saffronhouse.example" },
  { id: "BUY-000005", company: "Warsaw Nuts Sp. z o.o.", country: { fa: "لهستان", en: "Poland" }, city: "Warsaw", industry: { fa: "فرآوری مغزها", en: "Nut processing" }, product: "Pistachio kernels", stage: "lead", value: 96000, score: 63, verified: false, last: 2880, email: "office@warsawnuts.example" },
  { id: "BUY-000006", company: "Maison Persane SARL", country: { fa: "فرانسه", en: "France" }, city: "Paris", industry: { fa: "خرده‌فروشی صنایع‌دستی", en: "Handicraft retail" }, product: "Copper, ceramics", stage: "quoted", value: 18000, score: 74, verified: true, last: 700, email: "contact@maisonpersane.example" },
  { id: "BUY-000007", company: "Almaty Road Builders", country: { fa: "قزاقستان", en: "Kazakhstan" }, city: "Almaty", industry: { fa: "راه‌سازی", en: "Construction" }, product: "Bitumen 60/70", stage: "negotiation", value: 132000, score: 69, verified: true, last: 240, email: "supply@almatyroad.example" },
  { id: "BUY-000008", company: "Bharat Agro Imports", country: { fa: "هند", en: "India" }, city: "Mumbai", industry: { fa: "واردات کشاورزی", en: "Agro importer" }, product: "Pistachios, saffron", stage: "lead", value: 64000, score: 55, verified: false, last: 4320, email: "imports@bharatagro.example" },
  { id: "BUY-000009", company: "Gulf Petrochem FZE", country: { fa: "امارات", en: "UAE" }, city: "Sharjah", industry: { fa: "مواد شیمیایی", en: "Chemicals" }, product: "Methanol, polymers", stage: "verified", value: 220000, score: 66, verified: true, last: 900, email: "purchase@gulfpetrochem.example" }
];

const SUPPLIER_SEED = [
  { id: "SUP-000001", name: "Khorasan Saffron Co.", city: { fa: "مشهد", en: "Mashhad" }, product: "Saffron", level: 3, capacity: "1.2 t / year", moq: "1 kg", score: 92 },
  { id: "SUP-000002", name: "Rafsanjan Pistachio Union", city: { fa: "رفسنجان", en: "Rafsanjan" }, product: "Pistachio", level: 3, capacity: "400 t / year", moq: "5 t", score: 89 },
  { id: "SUP-000003", name: "Bam Date Packing", city: { fa: "بم", en: "Bam" }, product: "Dates", level: 2, capacity: "900 t / year", moq: "10 t", score: 81 },
  { id: "SUP-000004", name: "Isfahan Copper Workshop", city: { fa: "اصفهان", en: "Isfahan" }, product: "Copperware", level: 2, capacity: "600 pcs / month", moq: "20 pcs", score: 76 },
  { id: "SUP-000005", name: "Nishapur Ceramics Studio", city: { fa: "نیشابور", en: "Nishapur" }, product: "Ceramics", level: 1, capacity: "4,000 pcs / month", moq: "24 pcs", score: 68 },
  { id: "SUP-000006", name: "Pasargad Bitumen Co.", city: { fa: "تهران", en: "Tehran" }, product: "Bitumen", level: 3, capacity: "12,000 t / year", moq: "20 t", score: 84 },
  { id: "SUP-000007", name: "Qamsar Rose Distillery", city: { fa: "قمصر", en: "Qamsar" }, product: "Rosewater", level: 2, capacity: "60,000 L / year", moq: "60 L", score: 79 },
  { id: "SUP-000008", name: "Kaveh Polymer Trading", city: { fa: "تهران", en: "Tehran" }, product: "Polymers", level: 1, capacity: "3,000 t / year", moq: "5 t", score: 62 },
  { id: "SUP-000009", name: "Zarrin Methanol Co.", city: { fa: "عسلویه", en: "Assaluyeh" }, product: "Methanol", level: 2, capacity: "5,000 t / month", moq: "100 t", score: 73 },
  { id: "SUP-000010", name: "Tabriz Rug Weavers Guild", city: { fa: "تبریز", en: "Tabriz" }, product: "Rugs", level: 3, capacity: "120 rugs / year", moq: "1 pc", score: 87 },
  { id: "SUP-000011", name: "Gachsaran Mineral Exports", city: { fa: "گچساران", en: "Gachsaran" }, product: "Limestone", level: 0, capacity: "8,000 t / month", moq: "25 t", score: 51 },
  { id: "SUP-000012", name: "Varamin Agro Farms", city: { fa: "ورامین", en: "Varamin" }, product: "Fresh produce", level: 1, capacity: "300 t / season", moq: "5 t", score: 58 }
];

const RFQ_SEED = [
  { id: "RFQ-000001", product: "Pistachio Akbari", qty: "20 t", dest: { fa: "آلمان", en: "Germany" }, buyer: "Nordhandel GmbH", dueInDays: 6, matched: 4, quotes: 2, stage: "quoted" },
  { id: "RFQ-000002", product: "Saffron Negin", qty: "12 kg", dest: { fa: "هلند", en: "Netherlands" }, buyer: "Saffron House BV", dueInDays: 2, matched: 3, quotes: 3, stage: "negotiation" },
  { id: "RFQ-000003", product: "Mazafati dates", qty: "40 t", dest: { fa: "ترکیه", en: "Türkiye" }, buyer: "Anatolia Gıda A.Ş.", dueInDays: 11, matched: 2, quotes: 0, stage: "matching" },
  { id: "RFQ-000004", product: "Bitumen 60/70", qty: "500 t", dest: { fa: "قزاقستان", en: "Kazakhstan" }, buyer: "Almaty Road Builders", dueInDays: 4, matched: 3, quotes: 2, stage: "matching" },
  { id: "RFQ-000005", product: "Methanol", qty: "1,000 t", dest: { fa: "امارات", en: "UAE" }, buyer: "Gulf Petrochem FZE", dueInDays: 15, matched: 1, quotes: 0, stage: "new" },
  { id: "RFQ-000006", product: "Copper trays", qty: "600 pcs", dest: { fa: "فرانسه", en: "France" }, buyer: "Maison Persane SARL", dueInDays: 8, matched: 2, quotes: 1, stage: "matching" },
  { id: "RFQ-000007", product: "Pistachio kernels", qty: "25 t", dest: { fa: "لهستان", en: "Poland" }, buyer: "Warsaw Nuts Sp. z o.o.", dueInDays: 13, matched: 0, quotes: 0, stage: "new" }
];

const DEAL_SEED = [
  { id: "DEAL-000001", product: "Saffron Negin", buyerCompany: "Nordhandel GmbH", supplierName: "Khorasan Saffron Co.", value: 56000, commission: 1680, fee: 650, stage: "closed" },
  { id: "DEAL-000002", product: "Pistachio Akbari", buyerCompany: "Gulf Foods Trading LLC", supplierName: "Rafsanjan Pistachio Union", value: 148000, commission: 4440, fee: 900, stage: "shipping" },
  { id: "DEAL-000003", product: "Mazafati dates", buyerCompany: "Anatolia Gıda A.Ş.", supplierName: "Bam Date Packing", value: 42000, commission: 1260, fee: 500, stage: "inspection" },
  { id: "DEAL-000004", product: "Saffron Negin", buyerCompany: "Saffron House BV", supplierName: "Khorasan Saffron Co.", value: 21000, commission: 630, fee: 300, stage: "contract" },
  { id: "DEAL-000005", product: "Pistachio kernels", buyerCompany: "Warsaw Nuts Sp. z o.o.", supplierName: "Rafsanjan Pistachio Union", value: 96000, commission: 2880, fee: 700, stage: "negotiation" },
  { id: "DEAL-000006", product: "Copper trays", buyerCompany: "Maison Persane SARL", supplierName: "Isfahan Copper Workshop", value: 18000, commission: 900, fee: 400, stage: "closed" },
  { id: "DEAL-000007", product: "Bitumen 60/70", buyerCompany: "Almaty Road Builders", supplierName: "Pasargad Bitumen Co.", value: 132000, commission: 2640, fee: 1200, stage: "closed" }
];

const ALERT_SEED = [
  { id: "AL-000001", level: "critical", fa: "درخواست قیمت فوری برای پسته ۲۰ تن", en: "Urgent RFQ for 20 t of pistachio", ref: "RFQ-000001", age: 12 },
  { id: "AL-000002", level: "critical", fa: "احتمال ریسک: تأمین‌کننده بدون مدارک هویتی", en: "Risk flag: supplier with no identity documents", ref: "SUP-000011", age: 46 },
  { id: "AL-000003", level: "warning", fa: "پیگیری عقب‌افتاده با خریدار ترکی", en: "Overdue follow-up with the Turkish buyer", ref: "BUY-000003", age: 190 },
  { id: "AL-000004", level: "warning", fa: "قیمت پیشنهادی بالاتر از میانگین بازار", en: "Quoted price above the market average", ref: "RFQ-000002", age: 75 },
  { id: "AL-000005", level: "info", fa: "خریدار معتبر جدید ثبت شد", en: "New verified buyer added", ref: "BUY-000004", age: 320 },
  { id: "AL-000006", level: "warning", fa: "نقص مدرک حمل برای محموله هلند", en: "Missing shipping document for the Netherlands lot", ref: "DEAL-000004", age: 140 },
  { id: "AL-000007", level: "info", fa: "تأمین‌کننده جدید مرتبط با گروه پسته", en: "New supplier linked to the pistachio group", ref: "SUP-000012", age: 400 },
  { id: "AL-000008", level: "critical", fa: "خطای اتصال سرویس تلگرام", en: "Telegram service connection error", ref: "U30", age: 7 },
  { id: "AL-000009", level: "warning", fa: "مصرف بودجه بالاتر از سقف ماه", en: "Budget spend above the monthly cap", ref: "FIN", age: 220 }
];

const TASK_SEED = [
  { id: "TASK-000001", title: "پیگیری پاسخ خریدار آلمانی", owner: "u03", dueInDays: -2, status: "open" },
  { id: "TASK-000002", title: "دریافت نمونه پسته از رفسنجان", owner: "u22", dueInDays: 0, status: "open" },
  { id: "TASK-000003", title: "آماده‌سازی پیش‌فاکتور زعفران برای هلند", owner: "u11", dueInDays: 1, status: "open" },
  { id: "TASK-000004", title: "بررسی محدودیت صادرات قیر به قزاقستان", owner: "u27", dueInDays: 0, status: "open" },
  { id: "TASK-000005", title: "تأیید مدارک تأمین‌کننده پلیمر", owner: "u06", dueInDays: 3, status: "done" }
];

const CHANNEL_SEED = [
  { fa: "تلگرام", en: "Telegram", spend: 120, leads: 46, deals: 2 },
  { fa: "لینکدین", en: "LinkedIn", spend: 180, leads: 38, deals: 3 },
  { fa: "ایمیل", en: "Email", spend: 60, leads: 24, deals: 2 },
  { fa: "اینستاگرام", en: "Instagram", spend: 90, leads: 31, deals: 1 },
  { fa: "دیوار", en: "Divar", spend: 0, leads: 57, deals: 4 },
  { fa: "بازارگاه‌های B2B", en: "B2B marketplaces", spend: 210, leads: 63, deals: 3 }
];

const LOG_SEED = [
  { fa: "واحد تطبیق سه تأمین‌کننده جدید برای RFQ-000007 پیشنهاد داد", en: "Matching unit proposed three new suppliers for RFQ-000007", minutes: 14 },
  { fa: "واحد ترجمه مشخصات فنی قیر را به انگلیسی برگرداند", en: "Translation unit converted the bitumen spec sheet to English", minutes: 48 },
  { fa: "واحد ارزیابی مدارک تأمین‌کننده SUP-000008 را ناقص اعلام کرد", en: "Verification unit flagged SUP-000008 documents as incomplete", minutes: 96 },
  { fa: "خریدار معتبر جدید BUY-000009 به بانک اطلاعاتی اضافه شد", en: "New verified buyer BUY-000009 added to the database", minutes: 180 },
  { fa: "پیشنهاد قیمت پسته برای خریدار آلمانی ارسال شد", en: "Pistachio quote sent to the German buyer", minutes: 260 },
  { fa: "واحد لجستیک نرخ حمل دریایی به هامبورگ را ثبت کرد", en: "Logistics unit logged a sea freight rate to Hamburg", minutes: 340 },
  { fa: "حسابرسی مستقل دو رکورد مشکوک را برای بررسی علامت زد", en: "Independent audit flagged two records for review", minutes: 420 }
];

const REGION_SEED = [
  { fa: "اتحادیه اروپا", en: "European Union", buyers: 18, rfqs: 6 },
  { fa: "خلیج فارس", en: "Persian Gulf", buyers: 11, rfqs: 5 },
  { fa: "ترکیه و قفقاز", en: "Türkiye & Caucasus", buyers: 7, rfqs: 3 },
  { fa: "آسیای مرکزی", en: "Central Asia", buyers: 5, rfqs: 2 },
  { fa: "آسیای جنوبی", en: "South Asia", buyers: 4, rfqs: 2 }
];

const PRODUCT_SEED = [
  { fa: "پسته ایرانی", en: "Iranian pistachios", group: "خشکبار" },
  { fa: "خرما", en: "Dates", group: "خشکبار" },
  { fa: "زعفران", en: "Saffron", group: "خشکبار" },
  { fa: "خشکبار و مغزها", en: "Nuts & dried fruit", group: "خشکبار" },
  { fa: "قیر", en: "Bitumen", group: "فرآورده‌های نفتی" },
  { fa: "پلیمر و پلاستیک", en: "Polymers & plastics", group: "پتروشیمی" },
  { fa: "متانول و مواد شیمیایی", en: "Methanol & industrial chemicals", group: "پتروشیمی" },
  { fa: "کود", en: "Fertiliser", group: "شیمیایی" },
  { fa: "سنگ‌آهن و مواد معدنی", en: "Iron ore & minerals", group: "معدنی" },
  { fa: "فلزات غیرآهنی", en: "Non-ferrous metals", group: "فلزات" },
  { fa: "محصولات فولادی", en: "Steel products", group: "فلزات" },
  { fa: "سنگ طبیعی", en: "Natural stone", group: "معدنی" },
  { fa: "مواد غذایی فرآوری‌شده", en: "Processed food", group: "غذایی" },
  { fa: "محصولات کشاورزی تازه", en: "Fresh produce", group: "کشاورزی" },
  { fa: "صنایع‌دستی ایرانی", en: "Iranian handicrafts", group: "صنایع‌دستی" }
];

function irxSeedState() {
  const clone = function (value) {
    return JSON.parse(JSON.stringify(value));
  };
  /* Every row of the seed is sample data and says so: the command page labels
     each of them "Sample / نمونه", and a record added later carries no such
     mark. Nothing is left as a sample figure without its label. */
  const marked = function (list) {
    return clone(list).map(function (one) {
      if (one && typeof one === "object") one.sample = true;
      return one;
    });
  };

  return {
    version: 2,
    seq: { buy: BUYER_SEED.length + 1, sup: SUPPLIER_SEED.length + 1, rfq: RFQ_SEED.length + 1, deal: DEAL_SEED.length + 1, task: TASK_SEED.length + 1, alert: ALERT_SEED.length + 1 },
    fixedCost: 790,
    units: UNIT_SEED.map(function (unit, index) {
      const n = index + 1;
      return {
        id: "u" + (n < 10 ? "0" + n : n),
        name: { fa: unit.fa, en: unit.en },
        status: unit.status,
        task: { fa: unit.taskFa, en: unit.taskEn },
        outputs: unit.outputs,
        rate: unit.rate,
        monthCost: unit.monthCost,
        last: unit.last,
        sample: true
      };
    }),
    buyers: marked(BUYER_SEED),
    suppliers: marked(SUPPLIER_SEED),
    carriers: marked(CARRIER_SEED),
    rfqs: marked(RFQ_SEED),
    deals: marked(DEAL_SEED),
    alerts: marked(ALERT_SEED).map(function (alert) {
      alert.done = false;
      return alert;
    }),
    tasks: marked(TASK_SEED),
    /* Every channel and product carries an id of its own, the same `c01`… and
       `p01`… the tables already hold, so one removed from the middle of the
       list takes its own id with it instead of handing it to the next record. */
    channels: marked(CHANNEL_SEED).map(function (channel, at) {
      channel.id = channel.id || "c" + (at + 1 < 10 ? "0" + (at + 1) : String(at + 1));
      return channel;
    }),
    regions: marked(REGION_SEED),
    products: marked(PRODUCT_SEED).map(function (product, at) {
      product.id = product.id || "p" + (at + 1 < 10 ? "0" + (at + 1) : String(at + 1));
      return product;
    }),
    log: marked(LOG_SEED).map(function (item) {
      return { at: Date.now() - item.minutes * 60000, fa: item.fa, en: item.en,
        sample: true };
    })
  };
}


/* The same seed feeds the API in server/, so it is the only copy in the project. */
if (typeof module !== "undefined" && module.exports) {
  module.exports = { irxSeedState: irxSeedState };
}


/* Logistics, insurance and customs houses, kept beside the suppliers so a
   customer's request goes to the right office at once. */
const CARRIER_SEED = [
  { id: "LOG-000001", name: "Persia Line Shipping", city: { fa: "تهران", en: "Tehran" }, service: "Sea freight, FCL / LCL", level: 3, capacity: "Hamburg, Jebel Ali, Bandar Abbas", moq: "20 ft / 40 ft", score: 86 },
  { id: "LOG-000002", name: "Alborz Cargo", city: { fa: "تهران", en: "Tehran" }, service: "Air freight, DHL agent", level: 3, capacity: "Next day to Europe", moq: "1 carton", score: 82 },
  { id: "LOG-000003", name: "Caspian Insurance Brokers", city: { fa: "تهران", en: "Tehran" }, service: "Cargo insurance, all-risk", level: 2, capacity: "0.3 % of CIF value", moq: "1 shipment", score: 78 },
  { id: "LOG-000004", name: "Kaveh Customs Clearance", city: { fa: "بندرعباس", en: "Bandar Abbas" }, service: "Customs clearance, documents", level: 2, capacity: "3 days per shipment", score: 74 },
  { id: "LOG-000005", name: "Zagros Freight Forwarding", city: { fa: "تبریز", en: "Tabriz" }, service: "Road freight to Türkiye and Iraq", level: 1, capacity: "22 t per truck", moq: "1 truck", score: 68 }
];
