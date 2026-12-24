# IRX — گزارش دور ۱۱۶: دکمهٔ دریافت CSV فهرست دیده‌بان

این سند شاهد کار دور ۱۱۶ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

مسیر `GET /api/watchlist?format=csv` از پیش CSV ردیف‌های صافی‌شدهٔ فهرست دیده‌بان را با سرستون `country,path,note` و نام `irx-watch-list.csv` می‌داد، ولی در پنل دیده‌بان دکمه‌ای برای گرفتن همان فایل با صافی‌های کنونی فرم نبود. بند تازهٔ نقشهٔ کار: در بخش فهرست دیده‌بان پنل دیده‌بان دکمه‌ای باشد که `/api/watchlist?format=csv` را با همان صافی‌های کشور و جست‌وجو و حساب و ترتیب کنونی از سرور بخواند و فایل `irx-watch-list.csv` را دانلود کند و خطای سرور را با پیام نشان دهد؛ آزمون قواعد، HTTP و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `irx-command.html` (۱۰۶۰۵ → ۱۰۶۳۷ سطر): واژهٔ دوزبانهٔ `wlListCsv` («Download the watch list CSV» / «دریافت CSV فهرست دیده‌بان»)؛ `wlFilterUrl(format)` نشانی `/api/watchlist` را از مقدار تایپ‌شدهٔ `wlFilterCountryIn`، `wlSearchIn`، `wlAccountFilterIn` و `wlSortIn` با `country=` و `q=` و `account=` و `sort=` می‌سازد و برای `format === "csv"` مقدار `format=csv` را می‌افزاید؛ شنوندهٔ submit فرم `#wlFilterForm` هم از همان `wlFilterUrl("json")` استفاده می‌کند؛ در انتهای همان فرم کنار دکمهٔ نمایش دکمهٔ `data-wlcsv='1'` آمد و `[data-wlcsv]` به فهرست شنوندهٔ کلیک اضافه شد؛ شاخهٔ `data-wlcsv` در `onClick` نشانی `wlFilterUrl("csv")` را با سرصفحهٔ CSRF می‌خواند، فایل را با نام `irx-watch-list.csv` برابر `download` می‌دهد و پیام `saved` را نشان می‌دهد و خطای سرور را با `IRX_ERROR.text` در پیام خطا می‌گذارد.
- `server/index.js` و `server/watchlist.js` و `server/store.js` بی‌تغییر: مسیر `GET /api/watchlist` از پیش `format=json|csv` را می‌پذیرد، صافی‌های `gaps` و `country` و `q` و `account` و `sort` را در سرور اعمال می‌کند، فایل CSV را با سرستون `country,path,note` و `content-disposition: attachment; filename=irx-watch-list.csv` و `x-irx-rows` می‌دهد و خطای صافی بد را با وضعیت خودش برمی‌گرداند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۲ بررسی ناهمگام تازه؛ چاپی ۱۲۰۰ بی‌تغییر، شمارشی ۱۲۳۲ (۱۲۰۰ + ۳۲)):** بررسی ایستای `wlFilterUrl` و چهار صافی و `format=csv` و دکمه و شاخهٔ کلیک و `irx-watch-list.csv` و هر دو فرهنگ؛ افزودن سه بازار با یادداشت برای دو حساب، صافی هم‌زمان کشور و جست‌وجو و حساب و ترتیب با `wl.list`، و CSV همان صافی با سرستون و BOM و تنها ردیف همان بازار با یادداشت؛ صافی حساب دیگر با ترتیب `path` و پاسخ خالی/تک‌ردیفی.
- **HTTP (`tools/http-test.js`، ۱۱۴۷ (۱۱۴۶ + ۱)):** CSV با هر چهار صافی `country` و `q` و `account` و `sort` هم‌زمان: فایل با `text/csv` و `attachment` و نام `irx-watch-list.csv` و `x-irx-rows` برابر ۱ و سرستون `country,path,note` و فقط ردیف `FR,import,distributor in Paris` و بی‌ردیف‌های بیرون صافی؛ CSV با `sort=old` دو ردیف import با ترتیب قدیمی‌ترین‌اول و بی `@`/`REQ-`.
- **Browser (`tools/browser-test.js`، ۶۸۶ (۶۸۴ + ۱ بررسی تازه در هر اندازه)):** دو بازار با یادداشت برای هر اندازه؛ دکمهٔ `data-wlcsv` در فرم صافی با برچسب «Download the watch list CSV»؛ پر کردن کشور و جست‌وجو و حساب و ترتیب `path` و زدن دکمه: درخواست `format=csv` با هر چهار صافی و وضعیت ۲۰۰ و دانلود `irx-watch-list.csv`؛ خواندن همان فایل با سرستون و یک ردیف بازار واردشده با یادداشت و بی‌ردیف دیگر؛ کشور نامعتبر `ZZZ` پاسخ ۴۰۰ و پیام «two letters» در toast و بی‌دانلود؛ پاک‌کردن بازارها و ورودی‌ها.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۶۳ بی‌تغییر)**؛ `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`d5aaadd` (job `159714383741`، run `51668387888`) success (2m 47s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` ۱۲۰۰ چاپی (شمارشی ۱۲۳۲)، `http-test` ۱۱۴۷، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۶ (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,501,962 بایت** (ID `17802655180`، SHA256 `d22a7379ec9b2dac21764d8d46405d226a2d46d379e562be306f6270bb45571a`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۵۱ از ۵۱ بسته شد** و چهار بند تازه برای ادامه افزوده شد (پیاده‌نشده): صافی مسیر تجاری روی فهرست دیده‌بان، جست‌وجوی متن در بایگانی دیده‌بان، بازگردانی بایگانی با صافی‌های کنونی، صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. دکمه فقط فایل CSV همان صافی‌های فرم را با مسیر از پیش موجود می‌خواند و خودش صافی تازه‌ای به سرور اضافه نکرد؛ خطای سرور در toast با متن `IRX_ERROR.text` نشان داده می‌شود و چیزی نمی‌نویسد یا نمی‌فرستد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
