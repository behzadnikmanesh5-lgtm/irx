# IRX — گزارش دور ۱۱۸: جست‌وجوی متن در بایگانی دیده‌بان

این سند شاهد کار دور ۱۱۸ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

بایگانی بازارهای برداشته‌شده صافی‌های حساب و کشور و مسیر و بازهٔ روزها و CSV داشت، ولی راهی برای جست‌وجوی متن در یادداشت و کشور و مسیر ردیف‌های بایگانی نداشت. بند تازهٔ نقشهٔ کار: `GET /api/watch-archive` صافی `?q=` را بپذیرد: متن trim‌شده تا شصت نویسه (بلندتر ۴۰۰) که در یادداشت، کشور و مسیر ردیف‌های بایگانی بی‌توجه به بزرگی و کوچکی حروف جست‌وجو کند و با `account` و `country` و `path` و `from`/`to` و CSV بایگانی با هم کار کند؛ در فرم بایگانی پنل دیده‌بان یک ورودی جست‌وجو کنار بقیهٔ ورودی‌ها باشد و نشانی خواندن و CSV را با `q` بسازد؛ آزمون قواعد، HTTP و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۱۶۶۰ → ۱۶۷۰ سطر): سرصفحهٔ فهرست و توضیح `archiveRead` جست‌وجوی متن را توضیح می‌دهند؛ `archiveRead` پس از صافی مسیر، `q = lower(body.q, 61)` را می‌خواند و متن بلندتر از ۶۰ نویسه را با ۴۰۰ و پیام «the search of the watch archive is at most 60 characters» رد می‌کند؛ در `all.forEach` پس از بررسی روز، ردیفی را که در `(text(one.note, NOTE_MAX) + " " + one.country + " " + one.path).toLowerCase()` شامل `q` نیست می‌اندازد؛ پاسخ میدان `q` را کنار `account` و `country` و `path` و `from` و `to` دارد و چون `archiveCsv` از همان `report.rows` ساخته می‌شود CSV همان صافی را دارد؛ `q` خالی یعنی بی‌صافی.
- `server/index.js` (۵۷۴۴ → ۵۷۴۸ سطر): در `GET /api/watch-archive` پارامتر `q` (trim‌شده) به `store.watchArchiveRead` داده می‌شود و توضیح سرصفحه صافی تازه را نام می‌برد.
- `irx-command.html` (۱۰۶۵۳ → ۱۰۶۵۹ سطر): دو واژهٔ دوزبانهٔ `wlArchiveSearch` («Search note, country or path» / «جست‌وجوی در یادداشت، کشور یا مسیر») و به‌روزرسانی `wlArchiveHint` در هر دو فرهنگ؛ در فرم `#wlArchiveForm` ورودی `wlArchiveSearchIn` با جای‌نگهدار `note, DE, import` پس از کشور و پیش از روزها؛ `wlArchiveUrl(format)` مقدار آن را با `q=` پس از `path=` و پیش از `from=` به نشانی خواندن و CSV اضافه می‌کند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۲ بررسی ناهمگام تازه؛ چاپی ۱۲۰۰ بی‌تغییر، شمارشی ۱۲۳۶ (۱۲۰۰ + ۳۶)):** بررسی ایستای ماژول و مسیر و ورودی `wlArchiveSearchIn` و `q=` و هر دو فرهنگ؛ سه ردیف بایگانی (`DE/import` با یادداشت «Searchable Note One» از حساب مالک، `FR/export` با «another record» از حساب مالک، `AE/service` با «searchable note two» از حساب دیگر): جست‌وجوی `searchable note` دو ردیف، `IMPORT` یک ردیف `DE/import`، ` AE ` با `q` برابر `ae` یک ردیف `AE`، `  NOTE  ` با `q` برابر `note` دو ردیف؛ ترکیب `searchable` با حساب دوم و کشور `AE` و مسیر `service` و امروز یک ردیف با یادداشت «searchable note two» و CSV همان ترکیب با BOM و سرستون و یک سطر `AE,service,searchable note two,` و بی‌ردیف‌های دیگر؛ متن ۶۱ نویسه‌ای ۴۰۰ با پیام دارای «60» و متن ۶۰ نویسه‌ای ۲۰۰ با `q` به طول ۶۰ و شمار صفر.
- **HTTP (`tools/http-test.js`، ۱۱۴۹ (۱۱۴۸ + ۱)):** `GET /api/watch-archive?q=%20NOTE%20&from=waToday&to=waToday` پاسخ ۲۰۰ با `q` برابر `note` و شمار برابر محاسبهٔ همان لحظه از ردیف‌های امروز که در یادداشت یا کشور یا مسیرشان (کوچک‌شده) `note` هست، و همهٔ ردیف‌ها با همان قاعده جورند؛ ترکیب `q=archive&account=…&country=DE&path=import&from=…&to=…` شمار برابر محاسبه و همهٔ ردیف‌ها `DE/import` و جور؛ CSV همان ترکیب با `format=csv` فایل `text/csv`، `x-irx-rows` برابر شمار، سرستون `country,path,note,removedAt,reason,account` و همهٔ سطرها با `DE,import,` و دارای یادداشت؛ `q` با ۶۱ ایکس ۴۰۰ با پیام دارای «60».
- **Browser (`tools/browser-test.js`، ۶۹۰ (۶۸۸ + ۱ بررسی تازه در هر اندازه)):** ورودی `wlArchiveSearchIn` در `#wlArchiveForm` پس از ورودی حساب با برچسب «Search note, country or path»، بی‌خطا و بی‌سرریز؛ خواندن با حساب و کشور و مسیر `service` و جست‌وجوی `archive panel` ردیف‌ها را با کشور و یادداشت و دلیل نشان می‌دهد و نشانی گرفته‌شده `/api/watch-archive?` با `account=` و `country=` و `path=service` و `q=archive%20panel` است؛ جست‌وجوی `zzz-no-match` حالت خالی و بی‌خطا می‌دهد؛ دکمهٔ CSV با همان کشور و مسیر و جست‌وجو درخواستی با `format=csv` و `q=archive%20panel` و `country=` و `path=service` می‌فرستد و فایل `irx-watch-archive.csv` را می‌دهد؛ خواندن همان نشانی از سرور ۲۰۰ و `text/csv` با سرستون و `x-irx-rows` دست‌کم ۱ و ردیفی دارای `<country>,service,` و یادداشت و دلیل برمی‌گرداند؛ سپس ورودی‌های کشور و مسیر و جست‌وجو پاک می‌شوند.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۶۳ بی‌تغییر)**؛ `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`ecb4c9d` (job `159734454218`، run `51674425542`) success (2m 30s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` ۱۲۰۰ چاپی (شمارشی ۱۲۳۶)، `http-test` ۱۱۴۹، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۹۰ (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,503,687 بایت** (ID `17803453294`، SHA256 `4c70e29a0ace290bc4429eebed9c7d7b80871478be4c1fd046b71ff1c696eea8`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۵۳ از ۵۵** و دو بند تازهٔ پیاده‌نشده باز مانده: بازگردانی بایگانی با صافی‌های کنونی، صافی حساب روی خلاصه‌های روزانهٔ دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. جست‌وجو فقط روی خواندن بایگانی و CSV آن اعمال می‌شود و کنش‌های بازگردانی و برداشتن و افزودن بی‌تغییرند؛ `q` خالی یعنی بی‌صافی؛ پاسخ همچنان بی‌تماس و بی‌شناسه است؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
