# IRX — گزارش دور ۱۱۴: برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان

این سند شاهد کار دور ۱۱۴ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

خلاصه‌های روزانهٔ دیده‌بان در صندوق خروجی و نمایششان در پنل آماده بود، ولی راهی برای گرفتن آن‌ها به صورت یک فایل CSV نبود. بند تازهٔ نقشهٔ کار: `GET /api/watch-daily` با `format=csv` ردیف‌های صف‌شدهٔ `WATCHDAY` را با سرستون `day,account,country,path,reasons,queuedAt` و یک ردیف برای هر بازار هر خلاصه بدهد، بی‌تماس و بی‌شناسهٔ پرونده، و `format` ناشناخته ۴۰۰ بگیرد؛ در بخش خلاصهٔ روزانهٔ پنل دیده‌بان دکمهٔ دریافت CSV باشد که همان فایل را با نام `irx-watch-daily.csv` از سرور بگیرد و خطا را نشان دهد؛ آزمون قواعد، HTTP و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchdaily.js` (۲۷۶ → ۳۳۶ سطر): سرصفحهٔ ماژول CSV را توضیح می‌دهد؛ `CSV_HEAD = ["day", "account", "country", "path", "reasons", "queuedAt"]`؛ `defuse` و `cell` مانند دیگر CSVها؛ `rows(report)` سرستون و برای هر ردیف `queuedDigests` (که همان ردیف‌های `WATCHDAY:` صندوق خروجی است) یک خط برای هر بازار با روز، حساب، کشور، مسیر، دلیل‌ها پیوسته با `; ` و زمان صف‌شدن می‌سازد و خلاصهٔ بی‌بازار را با سلول‌های خالی بازار نگه می‌دارد؛ `csv(report)` با BOM، سرستون و ردیف‌ها؛ صادرات `CSV_HEAD`/`rows`/`csv`.
- `server/index.js` (۵۷۱۸ → ۵۷۳۸ سطر): در `GET /api/watch-daily` مقدار `format` (`json` یا `csv`، وگرنه ۴۰۰ «format must be json or csv»)؛ برای CSV فایل با `content-type: text/csv; charset=utf-8`، `cache-control: no-store`، `content-disposition: attachment; filename=irx-watch-daily.csv`، `x-irx-rows` و `content-length`؛ خطای روز JSON با وضعیت خودش؛ `POST` و دسترسی `records:all` بی‌تغییر؛ توضیح سرصفحه به CSV اشاره دارد.
- `irx-command.html` (۱۰۵۷۲ → ۱۰۵۹۴ سطر): واژهٔ دوزبانهٔ `wlDailyCsv` («Download the daily CSV» / «دریافت CSV روزانه»)؛ در بخش خلاصه‌های روزانه کنار دکمه‌های خواندن و صف‌کردن دکمهٔ `data-wndcsv='1'` آمد و `[data-wndcsv]` به فهرست شنوندهٔ کلیک اضافه شد؛ شاخهٔ `data-wndcsv` در `onClick` نشانی `/api/watch-daily?format=csv` را با سرصفحهٔ CSRF می‌خواند، فایل را با نام `irx-watch-daily.csv` برابر `download` می‌دهد و پیام `saved` را نشان می‌دهد و خطای سرور را با `IRX_ERROR.text` در پیام خطا می‌گذارد.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۲ بررسی همگام تازه؛ چاپی ۱۲۰۰ (۱۱۹۸ + ۲)، شمارشی ۱۲۲۸ (۱۲۲۶ + ۲)):** `rows`/`csv` روی سه ردیف نمونه با نقل‌قول ویرگول و ردیف بی‌بازار، بررسی سرستون و BOM و نقل‌قول و نبود `@`/`REQ-`/ایمیل/تلفن و وجود `function csv(`؛ بررسی ایستای مسیر برای `wnFormat` و `wnRules.csv(listed)` و `filename=irx-watch-daily.csv` و دکمه و `fetch("/api/watch-daily?format=csv"` و `irx-watch-daily.csv` و هر دو فرهنگ `wlDailyCsv`.
- **HTTP (`tools/http-test.js`، ۱۱۴۵ (۱۱۴۴ + ۱)):** `format=xml` ۴۰۰ و روز نامعتبر با CSV ۴۰۰؛ فایل CSV با `text/csv` و `attachment` و نام `irx-watch-daily.csv` و `x-irx-rows` برابر شمار خطوط؛ سرستون `day,account,country,path,reasons,queuedAt`؛ ردیف‌های روز و روز بعد با حساب و `DE,import` و دلیل `missing side of the gap changed` و بی `@`/`REQ-`/شناسهٔ پرونده.
- **Browser (`tools/browser-test.js`، ۶۸۲ (۶۸۰ + ۱ بررسی تازه در هر اندازه)):** دکمهٔ `data-wndcsv` در بخش خلاصهٔ روزانه با برچسب «Download the daily CSV»؛ زدن دکمه نشانی `/api/watch-daily?format=csv` را با ۲۰۰ می‌خواند و دانلود `irx-watch-daily.csv` را می‌دهد؛ خواندن همان فایل از سرور با سرستون و ردیف‌های `WATCHDAY` روز و حساب و کشور و دلیل `new case` و بی `@`/`REQ-`/شناسهٔ پرونده؛ بی‌خطا و بی‌سرریز.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۶۳ بی‌تغییر)**؛ `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`f945493` (job `159693606896`، run `51662106459`) success (2m 28s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` ۱۲۰۰ چاپی (شمارشی ۱۲۲۸)، `http-test` ۱۱۴۵، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۲ (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,502,751 بایت** (ID `17798728174`، SHA256 `d15ee751dcc9453687d8d4e415f1b1fb2337271695835f267d110a7f54ed48c0`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۹ از ۵۱** و دو بند باز مانده: صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. CSV همان ۲۰۰ ردیف تازه‌ترین خلاصه‌های روزانهٔ صف‌شده را یک ردیف برای هر بازار می‌دهد و چیزی نمی‌نویسد یا نمی‌فرستد؛ صافی روز روی CSV جداگانه خواسته نشده بود و فایل همهٔ ردیف‌های `WATCHDAY` صف‌شده را می‌دهد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
