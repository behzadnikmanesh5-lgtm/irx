# IRX — گزارش دور ۹۵: صافی کشور روی فهرست دیده‌بان

این سند شاهد کار دور ۹۵ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

فهرست دیده‌بان (دور ۸۹) با صافی شکاف‌های تازه (دور ۹۴) فقط بازارهای دارای شکاف تازه را نشان می‌داد، ولی راهی نبود که مالک بازارهای یک کشور مشخص را از فهرست ببیند. بند نقشهٔ کار: صافی کشور در سرور روی فهرست دیده‌بان (`?country=DE` کنار `?gaps=new`) — فقط بازارهای همان کشور دو حرفی برمی‌گردند، کشور بد ۴۰۰ می‌گیرد، هر دو صافی با هم کار می‌کنند، پاسخ بی‌هویت می‌ماند و صفحه همان پاسخ سرور را با متن خالی خودش نشان می‌دهد. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۷۳۸ → ۷۴۹ سطر):
  - `list(input, who, sources)`: `country = upper(body.country, 60)`؛ اگر کشور داده شود و دو حرفی نباشد (`COUNTRIES.test(country)`) پاسخ ۴۰۰ «the country filter is two letters: IR, DE…»؛ پس از صافی `gaps`، اگر `country` باشد فقط ردیف‌هایی می‌مانند که `one.country === country` و `count = kept.length`؛ پاسخ `{ ok: true, storage: mode(), count, gaps, country, watches: kept, note: NOTE }` — میدان تازهٔ `country` (`""` یا دو حرف بزرگ).
  - دو صافی با هم روی همان ردیف‌ها اجرا می‌شوند (اول `gaps=new`، سپس `country`)؛ صافی در سرور است نه در صفحه و پاسخ هیچ هویتی ندارد.
- `server/index.js` (۵۴۴۱ → ۵۴۴۴ سطر): مسیر `GET /api/watchlist` صافی `String(url.searchParams.get("country") || "").trim()` را کنار `gaps` به `store.watchList` می‌دهد؛ مسیر CSV هم از همان `listed.watches` فیلترشده سطر می‌سازد؛ شرح مسیر گسترش یافت.
- `server/store.js` و `server/rbac.js` تغییری نخواستند: `store.watchList` بدنه را از پیش به `watchlist.list` می‌داد و حق `state:read` روی مسیر بود.
- `irx-command.html` (۱۰۲۰۳ → ۱۰۲۱۹ سطر):
  - فرم صافی کشور در پنل دیده‌بان: `<form id='wlFilterForm'>` با `#wlFilterCountryIn` و دکمهٔ «نمایش این کشور»؛ در `wireRooms` شنوندهٔ submit: با کد کشور `roomLoad("watchlist", "/api/watchlist?country=" + encodeURIComponent(wlFilterCountry))` و با ورودی خالی `roomLoad("watchlist", "/api/watchlist")` (بازگشت به فهرست کامل).
  - دو واژهٔ دوزبانه در هر دو فرهنگ `MORE.en` و `MORE.fa`: `wlCountryShow` («Show this country» / «نمایش این کشور») و `wlCountryNone` («No market of this country is on the watch list.» / «هیچ بازاری از این کشور در فهرست دیده‌بان نیست.»).
  - `wlOut()` متن خالی را از پاسخ سرور می‌خواند: اگر `d.country` باشد `t("wlCountryNone")`، وگرنه اگر `d.gaps === "new"` باشد `t("wlGapsNone")`، وگرنه `t("wlNone")`.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۵ بررسی تازه در بلوک دور ۹۵؛ چاپی بی‌تغییر ۱۱۶۷ زیرا همهٔ بررسی‌ها پس از نخستین `await` هستند):** کشور «Germany» و «D» ۴۰۰ و بررسی ایستای قاعده در ماژول؛ فهرست سه بازار (DE/export، DE/import، FR/import) → `country: "de"` تنها دو بازار DE با `country: "DE"` و بی‌شکاف و بی‌هویت، و `country: "OM"` خالی (شمار ۰، `country: "OM"`)؛ هر دو صافی با هم: `gaps=new` هر دو بازار DE/export و FR/import را می‌دهد (شمار ۲)، `gaps=new&country=FR` تنها FR/import با سمت `supplier`، `gaps=new&country=DE` تنها DE/export با سمت `buyer`، `gaps=new&country=OM` خالی، `country=DE` تنها دو بازار DE با `gapNew` درست و بی `REQ-C1`/`REQ-C2` و بی‌هویت؛ رد شدن هم‌زمان `{gaps:"old", country:"DE"}` و `{gaps:"new", country:"Germany"}` با ۴۰۰؛ و بررسی ایستای مسیر و صفحه (`url.searchParams.get("country")`، `id='wlFilterForm'`، `wlFilterCountryIn`، `?country=` و `wlCountryNone`).
- **HTTP (`tools/http-test.js`، ۱۰۸۰ → **۱۰۸۵** (۵ بررسی تازه در `collectionLedgerTest`)):** `?country=Germany` و `?country=D` ۴۰۰؛ افزودن دیده‌بان FR/import و پروندهٔ FR/import با مقدار ۱ → `?country=de` شمار ۱ (فقط DE/import با `country: "DE"`)، `?country=FR` شمار ۱ (FR/import با `gapNew: true`، سمت `supplier`، `missing` شامل `supplier` و دلیل «a gap is open in this market and none was open at the previous reading»)، `?country=OM` شمار ۰، بی `partyId`/`caseId`/`company` و بی‌شناسهٔ پرونده؛ `?gaps=new` شمار ۲؛ `?gaps=new&country=DE` شمار ۱ (DE/import با `gapNew: true`، سمت `supplier`، `missing` شامل `listing` و دلیل «missing side of the gap changed»)، `?gaps=new&country=FR` شمار ۱ (فقط FR)، `?gaps=new&country=OM` شمار ۰ با `gaps: "new"` و `country: "OM"`، `?gaps=old&country=DE` ۴۰۰، بی `caseId`/`company`/شناسهٔ پرونده؛ CSV `?format=csv&country=FR` فایل `text/csv` با `x-irx-rows: 1`، سرستون `country,path` و تنها سطر `FR,import`؛ برداشتن بازار FR با دلیل → فهرست کامل شمار ۱ و تنها DE/import.
- **Browser (`tools/browser-test.js`، ۶۳۶ → **۶۴۰** (۲ بررسی تازه در هر اندازه در `roomsScenario`)):** هر اندازهٔ صفحه کشورهای خودش را دارد (تلفن: DE/import و TR/export، کشور بی‌بازار OM؛ دسکتاپ: AE/import و OM/export، کشور بی‌بازار TR): با فرم صافی، نمای کشور انتخاب‌شده تنها همان یک ردیف را با همان کشور در نخستین خانه نشان می‌دهد، پاسخ سرور `?country=` هم‌خوان است (شمار ۱، `country` همان کد، بی‌هویت) و صافی ترکیبی `?gaps=new&country=` هر دو را اعمال می‌کند (شمار ۰ با `gaps: "new"` و همان `country`)؛ کشور بی‌بازار متن خالی خود صفحه «No market of this country is on the watch list.» را نشان می‌دهد (پاسخ سرور شمار ۰)؛ پاک‌کردن صافی هر دو بازار را برمی‌گرداند (شمار ۲)؛ سپس مالک هر دو را با دلیل برمی‌دارد و بارگذاری دوباره صفحه فهرست خالی را نشان می‌دهد (شمار ۰) — همه بی‌خطا و بی‌سرریز افقی.
- `tools/stage-b-pg-flow-test.js` ۱۴۵ (بی‌تغییر؛ آزمون PG تازه‌ای برای این صافی افزوده نشد)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`c2c4479` (job `158869458623`، run `51415234052`) success (2m 28s) در اجرای نخست:**
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۵، `browser-test` **۶۴۰** (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - Stage A: `http-test` **۱۰۸۵** (مشتق: ۱۰۸۰ + ۵)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` **۱۱۶۷** (چاپی بی‌تغییر؛ ۵ بررسی تازه پس از نخستین `await`).
  - artifact `browser-shots` **۳۶ فایل، 8,500,240 بایت** (ID `17698545229`، SHA256 `0d20d6ea06718bf771c5ffba89f827e47f14815f8398daf79994fe8486cf9115`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار: **۳۰ از ۳۳ انجام‌شده**؛ سه بند بعدی باز است: یادداشت مالک بر هر بازار زیر نظر، خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و سقف بازارهای زیر نظر برای هر حساب.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صفحه صافی کشور و صافی شکاف‌های تازه را در یک درخواست ترکیب نمی‌کند (هر کدام جدا از پاسخ سرور؛ ترکیب در HTTP و قواعد آزموده شده)؛ آزمون PG تازه‌ای افزوده نشد (۱۴۵ بی‌تغییر)؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
