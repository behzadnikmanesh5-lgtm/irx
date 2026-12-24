# IRX — گزارش دور ۱۱۳: بازگردانی گروهی بازارهای بایگانی یک حساب

این سند شاهد کار دور ۱۱۳ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

بازگردانی تک‌ردیفی از بایگانی آماده بود، ولی برگرداندن همهٔ بازارهای یک حساب یکی‌یکی بود. بند تازهٔ نقشهٔ کار: در `POST /api/watch-archive` کنش `restore-account` با شناسهٔ حساب (`account`) اضافه شود؛ ردیف‌های بایگانی همان حساب از تازه‌ترین به قدیم‌ترین برگردانده شوند تا وقتی که بازار روی فهرست نیست و سقف آن حساب جا دارد؛ بازار موجود با دلیل `existing` و بازارهای پس از پر شدن سقف با دلیل `cap` در `skipped` بیایند؛ هر بازار برگشته مثل `restore` تک بازار با یادداشت و حساب همان ردیف، خوانش پیشین تازه و Audit `watch.restore` بنشیند؛ پاسخ `restored` و `skipped` و `ids` و `audit` را بدهد؛ فقط مالک؛ در پنل بایگانی کنار صافی حساب دکمهٔ «بازگردانی همهٔ همین حساب» باشد؛ آزمون قواعد، HTTP/PG و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۱۵۵۴ → ۱۶۲۹ سطر): سرصفحهٔ بایگانی کنش `restore-account` را توضیح می‌دهد؛ `restoredOf(row, account, sources, actor)` ساخت یک بازار برگشته را یک‌جا می‌کند (شناسهٔ تازهٔ `WCH-…`، یادداشت و حساب همان ردیف، خوانش پیشین تازه با `baseline`، Audit `watch.restore` با `recordTable: "watches"` و `source: "watchlist"` و `after` شامل کشور و مسیر و زمان خوانش و شمار پرونده و مقدار و سمت شکاف و `fromRemovedAt` و `account`) و هم `restore` تک‌ردیفی و هم `restoreAccount` از آن استفاده می‌کنند؛ `restoreAccount(input, who, sources)` فقط با نقش owner و حق `state:read` (وگرنه ۴۰۳)، حساب trim‌شده تا ۸۰ نویسه (نبودنش ۴۰۰ «a restore-account names the account to restore»)، خواندن بایگانی و صافی ردیف‌های همان حساب و مرتب‌سازی نزولی با `removedAt`، سپس برای هر ردیف از تازه‌ترین به قدیم‌ترین: اگر همان کشور و مسیر روی فهرست باشد (شامل بازارهایی که در همین کنش برگشته‌اند) در `skipped` با دلیل `existing`، و اگر سقف حساب (`countOf` روی همان حساب) پر باشد با دلیل `cap`؛ در غیر این صورت بازار با `restoredOf` ساخته و با `persist` ذخیره می‌شود و شناسه و Audit در `ids` و `audit` می‌آید؛ ردیف‌های بایگانی دست‌نخورده می‌مانند؛ پاسخ `{ ok, account, restored: ids.length, skipped, ids, storage, audit }`؛ صادرات `restoreAccount: restoreAccount`.
- `server/store.js` (۴۱۴۱ → ۴۱۵۵ سطر): `watchArchiveRestoreAccount(input)` با `who = body.who || body` در `serializeWrite` منابع `watchSources` را می‌خواند و `watchlist.restoreAccount(body, who, source)` را از `watchDone` می‌گذراند؛ صادرات `watchArchiveRestoreAccount: guarded(watchArchiveRestoreAccount)`؛ توضیح سرصفحهٔ بایگانی به هر دو کنش اشاره دارد.
- `server/index.js` (۵۷۱۳ → ۵۷۱۸ سطر): در شاخهٔ `POST /api/watch-archive` کنش‌های `restore` و `restore-account` پذیرفته می‌شوند و کنش دیگر ۴۰۰ «action must be restore or restore-account» می‌گیرد؛ برای `restore-account` تابع `store.watchArchiveRestoreAccount` با `action` و `who: personOf(req)` صدا زده می‌شود و پاسخ/خطای ۵۰۰ مانند پیش است؛ `GET` و CSV بی‌تغییر.
- `irx-command.html` (۱۰۵۴۳ → ۱۰۵۷۲ سطر): واژهٔ دوزبانهٔ `wlArchiveRestoreAccount` («Restore all for this account» / «بازگردانی همهٔ همین حساب») در هر دو فرهنگ؛ در فرم `#wlArchiveForm` بلافاصله پس از ورودی صافی حساب دکمهٔ `data-room-act='wl-restore-account'` آمد؛ شاخهٔ `wl-restore-account` در `roomClick` مقدار حساب را از `wlArchiveAccountIn` می‌خواند و با `fetch("/api/watch-archive", { method: "POST", ... })` و سرصفحهٔ CSRF کنش `restore-account` را می‌فرستد، خطا را در `ROOM.error.watchArchive` با `IRX_ERROR.text` می‌گذارد و در موفقیت فهرست دیده‌بان و بایگانی را دوباره می‌خواند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۳ بررسی ناهمگام تازه؛ چاپی ۱۱۹۸ بی‌تغییر، شمارشی ۱۲۲۶ (۱۱۹۸ + ۲۸)):** بررسی ایستای ماژول و store و مسیر و دکمه و هر دو فرهنگ؛ ۴۰۳ مدیر و فروش و بی‌نشانی و ۴۰۰ نبود حساب؛ مرتب‌سازی تازه‌ترین‌اول، برگشت دو بازار از پنج ردیف همان حساب با یادداشت و حساب هر ردیف و خوانش پیشین تازه، `skipped` با دلیل `existing` برای بازار موجود و ردیف تکراری، حذف‌نشدن ردیف بایگانی، Audit `watch.restore` با actor مالک و `after.account` حساب ردیف، اجرای دوم با `restored: 0` و همهٔ ردیف‌ها `existing` و حساب بی‌ردیف با پاسخ خالی؛ سقف: ۴۹ بازار یک حساب و سه ردیف بایگانی، برگشت فقط تازه‌ترین و `skipped` دو ردیف با دلیل `cap` و سقف ۵۰ و Audit.
- **HTTP (`tools/http-test.js`، ۱۱۴۴ (۱۱۴۲ + ۲)):** ۴۰۱ بی‌نشانی، ۴۰۳ حساب scoped و ۴۰۰ نبود حساب؛ بازگردانی گروهی روی حساب waAccount با محاسبهٔ همان الگو از ردیف‌های بایگانی پیش از کنش: ترتیب تازه‌ترین‌اول، `restored` و `ids` و `audit` به تعداد برگشته‌ها، Audit `watch.restore` با `recordId` و `after.account` و `after.fromRemovedAt`، `skipped` با دلیل‌های `existing` یا `cap` و ترتیب درست، حضور همهٔ بازارهای برگشته در فهرست با یادداشت و حساب ردیف و خوانش پیشین تازه، ماندن شمار ردیف‌های بایگانی، اجرای دوم با `restored: 0` و `ids`/`audit` خالی و همهٔ ردیف‌ها در `skipped`، و پاک‌کردن حساب.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۶۳ (۱۶۲ + ۱)):** پس از Restart واقعی سه ردیف بایگانی آزمایشی برای حساب `USR-PGBULK` در meta `irx:watcharchive` (یکی برای بازار موجود `YA/domestic` و دو تازه)؛ بازگردانی گروهی `USR-PGBULK` با دو `ids` و دو Audit و یک `skipped` با دلیل `existing`؛ ردیف‌های meta `irx:watch:<id>` برای هر دو بازار با یادداشت و `by: USR-PGBULK` و خوانش تازه در جدول meta، دو خط Audit `watch.restore` با `actor: USR-OWNER` و `record_table`/`source`/`role` در `audit_event`، ماندن ردیف‌های بایگانی، اجرای دوم با `restored: 0` و سه `existing`، ۴۰۰ نبود حساب، حضور هر دو در GET فهرست و پاک‌کردن حساب.
- **Browser (`tools/browser-test.js`، ۶۸۰ (۶۷۸ + ۱ بررسی تازه در هر اندازه)):** دکمهٔ `wl-restore-account` در فرم بایگانی و پس از ورودی حساب؛ افزودن و یادداشت و برداشتن بازار هر اندازه (`IS/service` و `NO/domestic`)؛ پر کردن حساب و روزها و زدن دکمه؛ برگشتن بازار با یادداشت و حساب در GET فهرست و ردیف آن در جدول پنل، ماندن ردیف در بایگانی و خواندن دوبارهٔ پنل بی‌خطا و بی‌سرریز؛ پاک‌کردن حساب.
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`0559988` (job `159686520080`، run `51659969710`) success (2m 55s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` ۱۱۹۸ چاپی (شمارشی ۱۲۲۶)، `http-test` ۱۱۴۴، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۳، `browser-test` ۶۸۰ (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,499,570 بایت** (ID `17798097289`، SHA256 `a6f66829849affaf6c2e68fb3f448c8bd25a284616b27494d11457c8f483aeb2`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۸ از ۵۱** و سه بند باز مانده: برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان، صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بازگردانی گروهی فقط ردیف‌های یک حساب را در همان درخواست برمی‌گرداند، ردیف‌های بایگانی را حذف نمی‌کند، بازار موجود را پیش از سقف با دلیل `existing` می‌گذارد و فقط مالک می‌تواند؛ چیزی ارسال نمی‌شود؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
