# IRX — گزارش دور ۱۰۹: نمایش بایگانی بازارهای برداشته‌شده در پنل

این سند شاهد کار دور ۱۰۹ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

بایگانی بازارهای برداشته‌شده در دور ۱۰۶ روی `server/watchlist.js` و مسیر `GET /api/watch-archive` ساخته شد، ولی پنل دیده‌بان صفحهٔ فرمان نمایشی برای آن نداشت. بند تازهٔ نقشهٔ کار: در پنل دیده‌بان صفحهٔ فرمان بخش بایگانی اضافه شود: دکمهٔ خواندن، `GET /api/watch-archive` را با صافی‌های `account` و `from` و `to` از سرور می‌خواند و ردیف‌های کشور، مسیر، یادداشت، زمان برداشتن، دلیل و حساب را نشان می‌دهد؛ دکمهٔ دریافت CSV همان صافی‌ها را با `format=csv` می‌خواند؛ خطای سرور و حالت خالی و بی‌سرریزی در تلفن و دسکتاپ؛ آزمون قواعد، HTTP و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `irx-command.html` (۱۰۳۴۵ → ۱۰۴۳۹ سطر): واژه‌های دوزبانهٔ `wlArchiveTitle`، `wlArchiveHint`، `wlArchiveAccount`، `wlArchiveFrom`، `wlArchiveTo`، `wlArchiveLoad`، `wlArchiveCsv`، `wlArchiveCountry`، `wlArchivePath`، `wlArchiveNote`، `wlArchiveRemoved`، `wlArchiveReason`، `wlArchiveAccountCol` و `wlArchiveNone` در هر دو فرهنگ؛ `wlArchiveUrl(format)` نشانی `/api/watch-archive` را از مقدار تایپ‌شدهٔ `wlArchiveAccountIn` و `wlArchiveFromIn` و `wlArchiveToIn` با `account` و `from` و `to` و (برای CSV) `format=csv` می‌سازد؛ `wlArchiveOut()` جدول کشور، مسیر، یادداشت، زمان برداشتن (`wlQueuedAt`) و دلیل و حساب را از `ROOM.data.watchArchive.rows` می‌سازد و حالت خالی `wlArchiveNone` دارد؛ در پنل دیده‌بان کنار `#wlDigestOut` بخش بایگانی با `roomNote("watchArchive")` و فرم `#wlArchiveForm` (سه ورودی `roomField` و دکمهٔ خواندن و دکمهٔ `data-wacsv='1'`) و `div#wlArchiveOut` آمد؛ شنوندهٔ submit فرم `roomLoad("watchArchive", wlArchiveUrl("json"))` را می‌خواند؛ `[data-wacsv]` در `onClick` دکمهٔ CSV همان صافی را با `format=csv` می‌خواند و فایل `irx-watch-archive.csv` را با `download` و پیام `saved` می‌دهد و خطای سرور را با `IRX_ERROR.text` نشان می‌دهد. صفحهٔ تازه‌ای ساخته نشد.
- `server/index.js`، `server/watchlist.js`، `server/store.js` و `server/rbac.js` تغییری نخواستند: مسیر `GET /api/watch-archive` با صافی‌های `account` و `from` و `to` و پاسخ JSON و CSV و سرستون `country,path,note,removedAt,reason,account` و ۴۰۱/۴۰۳/۴۰۴/۴۰۵/۴۰۰ از دور ۱۰۶ آماده است.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۱ بررسی همگام تازه؛ چاپی **۱۱۸۸** (۱۱۸۷ + ۱)، شمارشی ۱۲۱۰):** بررسی ایستای وجود مسیر `pathname === "/api/watch-archive"` و `store.watchArchiveRead(` و `archiveRead`/`archiveCsv` و فرم `#wlArchiveForm` و سه ورودی از راه `roomField` و `div#wlArchiveOut` و دکمهٔ `data-wacsv='1'` و خواندن JSON با `roomLoad("watchArchive", wlArchiveUrl("json"))` و خواندن CSV با `fetch(wlArchiveUrl("csv")` و نام فایل `irx-watch-archive.csv` و `ROOM.data.watchArchive` و هر ۱۴ واژهٔ تازه در هر دو فرهنگ.
- **HTTP (`tools/http-test.js`، **۱۱۳۳** در CI این دور؛ ۱ بررسی تازه):** صافی هم‌زمان `account` و بازهٔ امروز `from`/`to` همان شمار و همان ردیف‌های حساب را با `ok: true` می‌دهد و CSV با همان صافی‌ها و `format=csv` سرستون `country,path,note,removedAt,reason,account` و `x-irx-rows` برابر و فقط ردیف‌های همان حساب را دارد.
- **Browser (`tools/browser-test.js`، **۶۷۴** (۶۷۲ + ۱ بررسی تازه در هر اندازه: تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)):** هر اندازه کشور خود (PL در تلفن، AT در دسکتاپ) را می‌گیرد؛ افزودن بازار با مسیر service و یادداشت و برداشتن با دلیل، سپس پاسخ `GET /api/watch-archive` با `account` و `from` و `to` و CSV همان صافی؛ فرم بایگانی پنل با سه ورودی و دکمهٔ خواندن و دکمهٔ دریافت CSV؛ جدول با کشور و مسیر Service و یادداشت و زمان برداشتن و دلیل و حساب و بی‌خطا و بی‌سرریز نشان داده می‌شود؛ حساب `USR-NOBODY` حالت خالی «No removed market is in the archive for this filter.» را نشان می‌دهد؛ زدن دکمهٔ CSV نشانی `/api/watch-archive` با `account` و `from` و `to` و `format=csv` و دریافت `irx-watch-archive.csv` را می‌دهد؛ روز نامعتبر `2026-02-30` خطای سرور «from is a real day» را بی‌سرریز نشان می‌دهد، خطای مرورگرِ همان درخواست تا پیش از بررسی سیاست پاک می‌شود و سپس با یک خواندن معتبر خطای پنل پاک می‌شود.
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/stage-b-pg-flow-test.js` ۱۶۰ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

## ۴. CI

- اجرای نخست `a0181c6` (job `159604723298`، run `51635402217`) **failed** (2m 45s): `http-test` **۱۱۳۳** سبز، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `firefox-test` ۹۲ و بقیهٔ گام‌ها سبز؛ دو شکست آزمونی: در `selftest` بررسی تازه سه شناسهٔ ورودی را با `id='…'` می‌جست در حالی که `roomField` آن‌ها را می‌سازد، و در `browser-test` خطای بایگانی در `ROOM.error` می‌ماند و بررسی بعدی «the opportunities page reads the matching ranking from the server with no error» در هر دو اندازه آن را می‌دید. هر دو در `3b7880f` رفع شد: `selftest` وجود `roomField("wlArchive…In"` را می‌سنجد و `browser-test` پس از بررسی خطا با یک خواندن معتبر (حساب `USR-NOBODY`) خطای پنل را پاک می‌کند.
- **`3b7880f` (job `159607207475`، run `51636145569`) success (2m 56s) در اجرای نخست پس از رفع:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` **۱۱۸۸** چاپی (۱۱۸۷ + ۱ بررسی همگام تازه — شمارشی ۱۲۱۰)، `http-test` **۱۱۳۳**، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۰، `browser-test` **۶۷۴** (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,496,295 بایت** (ID `17789230843`، SHA256 `f0e9816c5f924ae7a94664d4bad71b37b663ca9f555541c489ab90c6be5aabcf`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۴ از ۴۷** (یک بند تازه این دور انجام شد) و سه بند باز مانده: برون‌بری CSV خلاصه‌های هفتگی دیده‌بان، خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی، و بازگردانی بازار از بایگانی به فهرست دیده‌بان؛ هیچ‌کدام صفحهٔ تازه‌ای نمی‌خواهد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. پنل بایگانی فقط‌خواندنی است و همان ۲۰۰ ردیف تازه‌ترین بایگانی را با صافی‌های حساب و روزهای واقعی نشان می‌دهد؛ حذف ردیف بایگانی و بازگردانی بازار بندهای بعدی نقشهٔ کارند؛ CSV همان صافی فرم را می‌خواند و چیزی را تغییر نمی‌دهد؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
