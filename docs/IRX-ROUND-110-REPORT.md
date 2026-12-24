# IRX — گزارش دور ۱۱۰: برون‌بری CSV خلاصه‌های هفتگی دیده‌بان

این سند شاهد کار دور ۱۱۰ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

خلاصه‌های هفتگی صف‌شدهٔ دیده‌بان در پنل دیده‌بان صفحهٔ فرمان دیده می‌شدند، ولی راهی برای گرفتن همان ردیف‌ها به صورت فایل CSV نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-digest` با `format=csv` ردیف‌های صف‌شدهٔ `WATCHWEEK` را با سرستون `week,account,country,path,reasons,queuedAt` بدهد، بی‌تماس و بی‌شناسهٔ پرونده، و `format` ناشناخته ۴۰۰ بگیرد؛ در پنل دیده‌بان کنار فهرست خلاصه‌های هفتگی دکمهٔ دریافت CSV باشد که همان فایل را از سرور بگیرد؛ آزمون قواعد، HTTP و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchdigest.js` (۲۹۲ → ۳۵۲ سطر): `CSV_HEAD = ["week", "account", "country", "path", "reasons", "queuedAt"]`؛ `defuse` و `cell` برای امن‌کردن سلول‌های صفحه‌گسترده؛ `rows(report)` سرستون و یک ردیف برای هر بازار هر خلاصهٔ صف‌شده از `queuedDigests` می‌سازد (هفته، حساب، کشور، مسیر، دلیل‌ها پیوسته با `; ` و زمان صف‌شدن) و برای خلاصهٔ بی‌بازار یک ردیف با سلول‌های خالی بازار می‌گذارد؛ `csv(report)` خروجی را با BOM و سرستون و ردیف‌ها می‌دهد؛ صادرات `CSV_HEAD`، `rows` و `csv` و به‌روزرسانی بند سرصفحه.
- `server/index.js` (۵۵۹۱ → ۵۶۱۲ سطر): در مسیر `GET /api/watch-digest` مقدار `format` خوانده می‌شود (`json` یا `csv`، وگرنه ۴۰۰ `format must be json or csv`)؛ برای `csv` پس از `store.watchDigestRead` فایل با `content-type: text/csv; charset=utf-8`، `content-disposition: attachment; filename=irx-watch-digest.csv`، `x-irx-rows` برابر شمار ردیف‌ها و `content-length` فرستاده می‌شود؛ خطای روز همچنان JSON با وضعیت خودش است و POST بی‌تغییر؛ `server/store.js` و `server/rbac.js` بی‌تغییر.
- `irx-command.html` (۱۰۴۳۹ → ۱۰۴۶۰ سطر): واژهٔ دوزبانهٔ `wlDigestCsv` («Download the digest CSV» / «دریافت CSV خلاصه‌ها») در هر دو فرهنگ؛ دکمهٔ `data-wdcsv='1'` در سرصفحهٔ بخش خلاصه‌های هفتگی کنار دکمهٔ خواندن؛ `[data-wdcsv]` در `onClick` و شاخهٔ تازه که `fetch("/api/watch-digest?format=csv")` را می‌خواند، فایل `irx-watch-digest.csv` را با `download` و پیام `saved` می‌دهد و خطای سرور را با `IRX_ERROR.text` نشان می‌دهد. صفحهٔ تازه‌ای ساخته نشد.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۲ بررسی همگام تازه؛ چاپی **۱۱۹۰** (۱۱۸۸ + ۲)، شمارشی ۱۲۱۲):** `CSV_HEAD` و `rows`/`csv` روی سه خلاصهٔ نمونه (یکی با یک بازار، یکی با دو بازار و دلیل دارای ویرگول که گیومه می‌خورد، یکی بی‌بازار): سرستون، یک ردیف برای هر بازار، BOM، نقل‌قول و بی‌اثر‌سازی فرمول، بی `@`/`REQ-`/ایمیل/تلفن؛ و بررسی ایستای مسیر `wdFormat`، `wdRules.csv(listed)`، نام فایل `irx-watch-digest.csv`، `store.watchDigestRead(`، دکمهٔ `data-wdcsv='1'`، `fetch("/api/watch-digest?format=csv")`، `download("irx-watch-digest.csv")` و هر دو فرهنگ.
- **HTTP (`tools/http-test.js`، **۱۱۳۴** (۱۱۳۳ + ۱)):** `format=xml` ۴۰۰؛ `format=csv` فایل `text/csv` با `attachment` و `x-irx-rows` برابر شمار ردیف‌ها و سرستون `week,account,country,path,reasons,queuedAt`؛ ردیف‌های هر دو هفتهٔ صف‌شده برای حساب با `DE,import` و دلیل gap changed؛ بی `@`/`REQ-`/شناسهٔ پرونده؛ روز نامعتبر با `format=csv` ۴۰۰.
- **Browser (`tools/browser-test.js`، **۶۷۶** (۶۷۴ + ۱ بررسی تازه در هر اندازه: تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)):** دکمهٔ دریافت CSV پنل دیده‌بان زده می‌شود، نشانی `/api/watch-digest?format=csv` با وضعیت ۲۰۰ و دریافت `irx-watch-digest.csv` ثبت می‌شود؛ خواندن همان فایل از سرور `text/csv` و `attachment` و `x-irx-rows` دست‌کم ۱ و سرستون و هفته و حساب و کشور/import و دلیل `new case` و بی `@`/`REQ-`/شناسهٔ پرونده را نشان می‌دهد.
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`078e232` (job `159618589253`، run `51639556816`) success (3m 0s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` **۱۱۹۰** چاپی (۱۱۸۸ + ۲ بررسی همگام تازه — شمارشی ۱۲۱۲)، `http-test` **۱۱۳۴**، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` **۶۷۶** (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,502,268 بایت** (ID `17790361327`، SHA256 `bde6cd9945d8dd64b81be97f70f7ad2b1f6c4829a457620e14f580607b4c3122`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۵ از ۴۷** و دو بند باز مانده: خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی، و بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ هیچ‌کدام صفحهٔ تازه‌ای نمی‌خواهد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. CSV همان ۲۰۰ ردیف تازه‌ترین خلاصه‌های صف‌شده را یک ردیف برای هر بازار می‌دهد (دلیل‌ها با `; `)، خلاصهٔ بی‌بازار ردیفی با سلول‌های خالی بازار دارد و چیزی نمی‌نویسد یا نمی‌فرستد؛ دسترسی همچنان owner/records:all است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
