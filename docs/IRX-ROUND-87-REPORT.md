# IRX — گزارش دور ۸۷: گزارش دوره‌ای کشف و شکاف بازار

این سند شاهد کار دور ۸۷ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- موتور کشف داخلی (دور ۸۵) و فهرست ذخیرهٔ آن (دور ۸۶) هر دو یک خوانش لحظه‌ای می‌دهند: برای یک بازهٔ روز هیچ گزارشی نبود که شمار نیازها، کاندیداها و شکاف‌ها را به تفکیک کشور، کالا و مسیر تجاری بدهد و با یک فایل CSV همراه باشد. این ویژگی تازه **فرارودی جدول ۳۲۱** است (یکی از ۲۴ بند نقشهٔ کار، نه یکی از ۳۲۱ ردیف).

## ۲. پیاده‌سازی (Code)

- `server/discoveryreport.js` (جدید، ۱۸۸ سطر) — گزارش دوره‌ای، قواعد فقط و تنها از خوانش موتور:
  - `REPORT = "discovery-period"`، `GROUP = country, product, path`، `KEEP = 200`، `DAY = 24*3600*1000`.
  - `dayOf` روز واقعی `YYYY-MM-DD` روی ساعت UTC؛ `whenOf` تاریخ یک پرونده = `updatedAt || createdAt || at`.
  - `read(input, sources, who)`: فقط نقش با `records:all` (دیگر ۴۰۳)؛ بازه دو روز واقعی با پایان نه پیش از آغاز (وگرنه ۴۰۰)؛ بازهٔ شامل هر دو روز (`fromMs` .. `toMs`، `days`).
    - **نیازها**: پرونده‌هایی که آخرین تاریخشان در بازه است؛ برای هر پرونده خود موتور خوانده می‌شود: `discovery.read({ caseId, now: toMs }, sources, who)` — نیاز از `needOf` موتور و کاندیداها از `candidates` موتور؛ شمار نیازها و کاندیداها در گروه (کشور، کالا، مسیر) افزوده می‌شود.
    - **شکاف‌ها**: `discovery.gapsOf` موتور با همان پرونده‌های بازه — هر شکاف در گروه خودش با کالای خالی (شکاف موتور کشور و مسیر دارد، نه کالا).
    - ردیف‌ها فقط `{country, product, path, needs, candidates, gaps}` — بی خریدار، بی شرکت، بی حساب، بی شناسهٔ پرونده یا فهرست؛ `totals{needs, candidates, gaps, rows}`؛ ردیف‌ها با کشور، کالا و مسیر مرتب و تا ۲۰۰؛ `anonymous: true`، `engine: "internal-rules"`، `range{from, to, days, fromMs, toMs}` و `note`. هیچ نوشتنی و هیچ تماسی نیست.
  - `rows(report)` و `csv(report)`: سرستون `country,product,path,needs,candidates,gaps` و یک خط برای هر گروه؛ فایل با BOM و خط پایانی؛ هر سلول با قاعدهٔ `defuse`/`cell` (فرمول `=`/`+`/`-`/`@` با نقل و کاما/گیومه با دو گیومه) — همان قاعدهٔ `server/report.js`.
- `server/store.js`: `discoveryReportRead` — رجیستری با `parties.list({ role: "system" })` (خوانندهٔ داخلی بی‌تماس)، پرونده‌ها از `snapshot().data.requests`، `listings.everyListing()` و `markets.every()` را به ماژول می‌دهد؛ `storage` را هم برمی‌گرداند؛ فقط با `records:all`.
- `server/index.js`: مسیر `GET /api/discovery-report` پیش از `/api/matching` — ۴۰۵، ۴۰۱، `refuses(req, res, "records:all")`؛ `format=json` (پیش‌فرض) یا `csv` (دیگر ۴۰۰)؛ در CSV: `text/csv; charset=utf-8`، `cache-control: no-store`، `content-disposition: attachment; filename=irx-discovery-report-<from>-<to>.csv`، `x-irx-rows` و `content-length`؛ بازهٔ نامعتبر ۴۰۰ و بی‌نشست ۴۰۱.
- `server/rbac.js`: `["GET", "/api/discovery-report", "records:all"]` (هیچ حق تازه‌ای نیامد).
- `irx-command.html`: در نمای `opportunities` پنل چهارم «گزارش دوره‌ای کشف و شکاف بازار» — `#drForm` با `#drFromIn`/`#drToIn` و دکمهٔ خواندن، دکمهٔ `data-drcsv` برای دریافت CSV (از بازهٔ فرم یا بازهٔ آخرین خوانش)، `#drOut` جدول (کشور، کالا، مسیر تجاری، نیازها، کاندیداها، شکاف‌ها) با بازه/روزها و جمع و یادداشت؛ `drOut()`، دکمهٔ `dr-load`؛ `dr-load` در `roomClick`؛ wire فرم در `wireRooms`؛ `[data-drcsv]` در `onClick`؛ واژه‌های دوزبانه در هر دو فرهنگ (`drTitle` … `drNone`).

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۱۱۳۲ → **۱۱۴۱** سبز؛ ۸ بررسی تازه در بلوک دور ۸۷):** نام گزارش/کلیدها/مرز و ماژول فقط روی `discovery.read` و `discovery.gapsOf`؛ بازهٔ ناقص/روز نامعتبر/پایان پیش از آغاز/شکل نادرست ۴۰۰ و نقش بی‌`records:all` ۴۰۳؛ خوانش بازه با پروندهٔ درون و بیرون بازه — نیاز ۱ و کاندیدای ≥۱ برای (DE، pistachio kernels، export) و پروندهٔ بیرون بازه شمرده نشده؛ شکاف‌های موتور روی پرونده‌های بازه با کالای خالی و جمعِ برابر با ردیف‌ها؛ نبود خریدار/شرکت/حساب/شناسهٔ پرونده و فهرست؛ بازهٔ بی‌پرونده (همه صفر)؛ CSV با سرستون، یک خط برای هر گروه، دفاع فرمول و کاما و خط پایانی؛ بررسی‌های ایستای مسیر/استور/صفحه.
- **HTTP (`tools/http-test.js`، ۱۰۴۴ → **۱۰۴۷**؛ ۳ بررسی تازه در `collectionLedgerTest`):** گزارش بازهٔ دو روزه با مالک: پروندهٔ همان تست (DE، pistachio kernels، export) با نیاز ≥۱ و کاندیدای ≥۱ و بی‌هویت (`partyId`/`caseId`/`company`/`contact`/`email` نیامده و شناسه‌های پرونده و شرکت در پاسخ نیست)؛ بازهٔ ناقص/برگشتی/روز نامعتبر/فرمت ناشناس ۴۰۰، بی‌نشست ۴۰۱ و حساب فروش ۴۰۳؛ CSV با `text/csv`، `attachment`، `x-irx-rows` ≥۱، سرستون در آغاز و خط (DE، pistachio kernels، export) و بی‌هویت.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۳۴ → **۱۳۵**؛ ۱ بررسی تازه):** پس از Restart واقعی، گزارش بازهٔ دو روزه از پایگاه داده خوانده می‌شود: ردیف پروندهٔ پیش از Restart (DE، pistachio kernels، export) با نیاز ≥۱ و کاندیدای ≥۱، بی‌هویت و بی‌شناسهٔ پرونده؛ CSV با سرستون و همان خط؛ بازهٔ برگشتی ۴۰۰ و بی‌نشست ۴۰۱.
- **Browser (`tools/browser-test.js`، ۶۲۴ → **۶۲۸**؛ ۲ بررسی تازه در هر اندازه — تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800):** فرم بازه در نمای «فرصت‌ها» پر و فرستاده می‌شود و جدول گزارش ردیف DE و کالای pistachio kernels را با بی‌خطا و بی‌سرریز نشان می‌دهد؛ CSV از سرور فایل `text/csv` با سرستون است و بازهٔ نامعتبر ۴۰۰ گرفته می‌شود و تنها بار خطای همان درخواست در کنسول است.
- `tools/store-test.js` سبز (بی‌تغییر)، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **اجرای سرخ پیش از سبز:**
  - `16b3c7b` (job `158560187208`، run `51325788326`) **failure** (2m 37s) فقط در `Stage A suites`: `http-test` — «CSV» بررسی BOM می‌خواست، ولی `fetch().text()` نشانهٔ BOM را در خواندن UTF-8 برمی‌دارد و متن از سرستون آغاز می‌شود. بقیهٔ گام‌ها (از جمله `stage-b-pg-flow` و هر دو مرورگر) سبز بودند. با سنجیدن سرستون در آغاز متن رفع شد.
- **`4b5ad6c` (job `158563599745`، run `51326781880`) success (2m 46s):**
  - Stage A: `selftest` **۱۱۴۱**، `store-test` سبز، `http-test` **۱۰۴۷** (از ۱۰۴۴ + ۳ بررسی تازه)، `stage-a-gap` ۱۵.
  - `outbox-test` ۱۵، `offline-test` ۱۴.
  - `stage-b-pg` **۱۷۲**، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۳۵**.
  - `browser-test` **۶۲۸** (Chrome 159، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲.
  - artifact `browser-shots` **۳۶ فایل، 8,500,257 بایت** (ID `17658359389`، SHA256 `1a3a41371e6935a63991b30d02f353e3cdcf446806e143a0b4fff7e6fe698658`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست (یکی از ۲۴ بند نقشهٔ کار) و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰ مستقل + ۰ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته) بی‌تغییر. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. گزارش هیچ چیزی نمی‌نویسد و هیچ تماسی ندارد؛ همهٔ شمارها از خوانش موتور کشف می‌آید و ردیفی جز گروهی که موتور نام می‌برد نوشته نمی‌شود. Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
