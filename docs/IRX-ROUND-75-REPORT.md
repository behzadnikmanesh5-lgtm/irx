# IRX — گزارش دور ۷۵: بخش‌های مستقل مسیرهای تجاری (ردیف‌های ۱۶، ۱۷، ۱۸ و ۱۹)

این سند شاهد کار دور ۷۵ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف‌های **۱۶** (بخش تجارت داخلی مستقل)، **۱۷** (بخش صادرات مستقل)، **۱۸** (بخش واردات/تأمین مستقل) و **۱۹** (بخش خدمات جهانی کنار کالا): پرتال و صفحهٔ فرمان یک جدول درخواست با صافی مسیر داشتند، ولی هر مسیر تجاری بخش و نمای مستقل با صافی و برچسب دوزبانه نداشت و صافی مسیر در سرور روی `/api/requests` نبود.

## ۲. پیاده‌سازی (Code)

- `server/index.js`: `GET /api/requests` صافی `path` گرفت — یکی از چهار مسیر `server/request.js` (`domestic`/`export`/`import`/`service`)؛ مسیر نامعتبر ۴۰۰ با نام چهار مسیر؛ صافی پس از Scope اعمال می‌شود و پاسخ `paths` و `filters.path` را هم دارد.
- `irx-portal.html`: `S.pathKeys`/`S.pathRows`/`S.pathQ`؛ `loadAll` برای هر مسیر `/api/requests?path=<key>` را می‌خواند؛ `pathSectionsBlock` چهار بخش مستقل `domestic`/`export`/`import`/`service` می‌سازد — هر کدام با عنوان دوزبانه (`pathSecTitle` + `pathLabel`)، شمار `data-path-count`، فرم صافی خودش (`#pathForm-<key>`/`#pathQ-<key>`) و جدول خودش (`data-path-table`)؛ صافی واژه‌ای فقط ردیف‌های همان بخش را می‌بُرد و پیام بی‌نتیجهٔ خودش را دارد (`pathSecEmpty`/`pathSecNoMatch`)؛ برچسب‌های تازه در هر دو زبان.
- `irx-command.html`: نمای `paths` در ناوبری (`gProduct`) و `#/paths`؛ `PATHS`/`PATHQ`/`PATH_KEYS` و `loadPaths` (چهار خواندن `/api/requests?path=<key>`)؛ `VIEWS.paths` چهار بخش مستقل با `data-path-sec`، عنوان دوزبانه (`pathSecOf` + `lstPathName`)، شمار `data-path-count`، فرم و ورودی صافی (`#pathForm-<key>`/`#pathQ-<key>` با `data-path-q`) و جدول هر بخش؛ `wirePaths` فرم‌ها، دکمهٔ خواندن دوباره و خواندن نخست؛ برچسب‌های تازه در هر دو زبان.

## ۳. آزمون‌ها

- **HTTP (`tools/http-test.js`، دو بررسی تازه):** ساخت پروندهٔ `import` و `service` با حساب فروش؛ `GET /api/requests?path=domestic` یک ردیف (Dates) و `filters.path`؛ `path=export` ردیف‌های export تنها و پروندهٔ export در آن؛ `path=import` و `path=service` هر کدام همان یک پرونده؛ `paths` چهار مسیر؛ مسیر نامعتبر `space` ۴۰۰؛ بی‌نشست ۴۰۱؛ مالک با `path=service` همان پرونده را می‌بیند.
- **Browser (`tools/browser-test.js`، ده بررسی تازه در هر اندازه — ۴۳۵ بررسی):** در `portalScenario` — چهار بخش مستقل با عنوان، صافی، شمار و جدول؛ بخش export فقط پروندهٔ Saffron و بخش domestic فقط Dates؛ صافی یک بخش فقط همان بخش را می‌بُرد و پیام بی‌نتیجه را نشان می‌دهد؛ صافی با واژه پرونده را برمی‌گرداند؛ پروندهٔ تازهٔ import فقط در بخش import با شمار خودش دیده می‌شود؛ صفحهٔ فارسی عنوان بخش و صافی را فارسی نشان می‌دهد. در `roomsScenario` (صفحهٔ فرمان) — نمای `paths` با چهار بخش، عنوان، صافی و پیوند ناوبری بدون سرریز؛ بخش export فقط ردیف‌های export را از صافی سرور می‌خواند؛ صافی بی‌نتیجه و صافی Saffron؛ پاک‌کردن صافی ردیف‌ها را برمی‌گرداند.
- **Run (`tools/selftest.js`) ۱۰۳۰:** بی‌تغییر (تحلیل هر دو صفحه همچنان سبز).

## ۴. CI

- **Run (Stage A):** `selftest` ۱۰۳۰، `store-test`، `http-test` (با دو بررسی تازه) و `stage-a-gap` ۱۵ سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۰۳** بررسی سبز.
- **Browser:** `browser-test` **۴۳۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `157211871981` (run `50927697208`) روی `8e3d6e6` **success** (1m 50s)؛ artifact `browser-shots` ۲۶ فایل، 3,458,628 بایت، ID `17493115422`، SHA256 `52efc92509c3b92589102ba5662b8da36cca12e76e7194e7adbc0a39f8bfabc1`.
- **اجراهای سرخ و اصلاح:**
  - `8624f95` (job `157204136693`) **failure** در مرورگر: ورودی صافی نمای مسیرها در صفحهٔ فرمان صفت `data-path-q` نداشت، پس شمارش چهار صافی در بررسی سه شد؛ `8e3d6e6` صفت را افزود و CI سبز شد.

## ۵. جدول ۳۲۱

**۲۵۶ کامل (۷۹٫۸٪)، ۵۰ جزئی (۱۵٫۶٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰. ردیف‌های تغییرکرده در این دور: **۱۶، ۱۷، ۱۸ و ۱۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۶۲ ردیف** (۳۸ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ S2 کامل شد و S3 بسته شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست.
