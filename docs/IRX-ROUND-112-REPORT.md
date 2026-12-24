# IRX — گزارش دور ۱۱۲: بازگردانی بازار از بایگانی به فهرست دیده‌بان

این سند شاهد کار دور ۱۱۲ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

بایگانی بازارهای برداشته‌شده آماده بود، ولی بازار بایگانی‌شده راهی برای برگشتن به فهرست دیده‌بان نداشت. بند تازهٔ نقشهٔ کار: کنش `restore` در `POST /api/watch-archive` ردیفی از بایگانی را با زمان برداشتن و کشور و مسیرش برگرداند؛ اگر همان بازار روی فهرست نباشد و سقف حساب جا داشته باشد، بازار با یادداشت و حساب همان ردیف و خوانش پیشین تازه به فهرست برگردد و Audit `watch.restore` بنویسد؛ ردیف ناشناس ۴۰۴، بازار موجود ۴۰۹ و سقف پر ۴۰۹ با پیام نوشته؛ فقط مالک؛ در پنل بایگانی کنار هر ردیف دکمهٔ بازگردانی باشد؛ آزمون قواعد، HTTP و PG. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۱۴۸۰ → ۱۵۵۴ سطر): سرصفحهٔ بایگانی کنش `restore` را توضیح می‌دهد؛ `capError(how)` برای `restore` پیام «take one off to restore another» و برای `add` و `import` پیام‌های پیشین را می‌دهد؛ `async function restore(input, who, sources)` فقط با نقش owner و حق `state:read` (وگرنه ۴۰۳ با پیام «only the owner restores a market from the watch archive»)، نام‌گذاری ردیف با `removedAt` مثبت و کشور دو حرفی و یکی از چهار مسیر (وگرنه ۴۰۰)، یافتن ردیف بایگانی با هر سه مقدار (نبود ۴۰۴)، بررسی نبودن همان بازار روی فهرست (موجود ۴۰۹ با `duplicate: true` و `watch` همان بازار)، بررسی سقف حسابِ ردیف بایگانی (`countOf` روی `by` همان ردیف، پر بودن ۴۰۹ با `cap: true` و پیام نوشته)، ساخت رکورد تازه با شناسهٔ `WCH-…` و همان یادداشت و `by` و `status: "watching"` و خوانش پیشین تازه (`baseline` با منابع کنونی)، Audit `watch.restore` با `recordTable: "watches"` و `source: "watchlist"` و `actor` درخواست‌کننده و `after` شامل کشور و مسیر و زمان خوانش و شمار پرونده و مقدار و سمت شکاف و `fromRemovedAt` و `account` و یادداشت بازگردانی، ذخیره با `persist` و پاسخ شامل `watch` و `restored` و `storage` و `audit`؛ ردیف بایگانی به‌عنوان تاریخچهٔ برداشتن دست‌نخورده می‌ماند؛ صادرات `restore: restore`.
- `server/store.js` (۴۱۲۷ → ۴۱۴۱ سطر): `watchArchiveRestore(input)` با `who = body.who || body` در `serializeWrite` منابع `watchSources` را می‌خواند و `watchlist.restore(body, who, source)` را از `watchDone` می‌گذراند؛ صادرات `watchArchiveRestore: guarded(watchArchiveRestore)`.
- `server/index.js` (۵۶۷۵ → ۵۷۱۳ سطر): مسیر `/api/watch-archive` اکنون `GET` و `POST` را می‌پذیرد و متد دیگر ۴۰۵ می‌گیرد؛ `reads` ۴۰۱ و `refuses(req, res, "state:read")` ۴۰۳؛ شاخهٔ `POST` با `authorized` (۴۰۱ «sign in as the owner first»)، `auth.sameOrigin` (۴۰۳)، `tooManyRoomWrites` (۴۲۹)، JSON نامعتبر ۴۰۰، کنش باید `restore` باشد (وگرنه ۴۰۰ «action must be restore»)، `store.watchArchiveRestore` با `who: personOf(req)` و پاسخ با وضعیت خودش و خطای ۵۰۰؛ `GET` و CSV بایگانی بی‌تغییر.
- `irx-command.html` (۱۰۵۱۴ → ۱۰۵۴۳ سطر): واژهٔ دوزبانهٔ `wlArchiveRestore` («Restore» / «بازگردانی») و متن `wlArchiveHint` هر دو فرهنگ؛ `wlArchiveOut()` ستون هفتم دکمهٔ `data-room-act='wl-restore|<removedAt>|<country>|<path>'` را کنار هر ردیف می‌سازد و سرستون و `colspan` حالت خالی هفت‌ستونی شد؛ شاخهٔ `wl-restore` در `roomClick` با `fetch("/api/watch-archive", { method: "POST", ... })` و سرصفحهٔ CSRF کنش `restore` را می‌فرستد، خطا را در `ROOM.error.watchArchive` با `IRX_ERROR.text` می‌گذارد و در موفقیت هم فهرست دیده‌بان و هم بایگانی را دوباره می‌خواند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۳ بررسی ناهمگام تازه؛ چاپی ۱۱۹۸ بی‌تغییر، شمارشی ۱۲۲۳ (۱۱۹۸ + ۲۵)):** بررسی ایستای مسیر و store و صفحه و وجود `wlArchiveRestore` در هر دو فرهنگ؛ افزودن و یادداشت و برداشتن توسط حساب دیگر، ۴۰۳ مدیر و فروش و بی‌نشانی، ۴۰۴ ردیف ناشناس و کشور دیگر، ۴۰۰ زمان صفر، بازگردانی مالک با یادداشت و حساب ردیف و خوانش پیشین تازه و شناسهٔ تازه و Audit `watch.restore` و ماندن ردیف بایگانی و ۴۰۹ تکرار؛ سقف: ۵۰ بازار یک حساب، ۴۰۹ با پیام نوشته و بی‌افزایش، برداشتن یکی و بازگردانی موفق با `by` همان حساب و Audit با actor مالک و `after.account` حساب ردیف.
- **HTTP (`tools/http-test.js`، ۱۱۴۲ (۱۱۴۰ + ۲)):** ۴۰۱ بی‌نشانی، ۴۰۳ حساب scoped، ۴۰۰ کنش ناشناخته، ۴۰۴ ردیف ناشناس و ۴۰۰ نبود زمان در POST؛ بازگردانی موفق با یادداشت و حساب ردیف و `by` و خوانش پیشین تازه و Audit `watch.restore` با `recordTable` و شناسه و `source` و `role` و `after.fromRemovedAt`/`account` و ردیف در فهرست؛ ۴۰۹ تکرار با `duplicate: true` و پیام «already on the watch list»؛ ماندن ردیف بایگانی؛ برداشتن دوبارهٔ بازار بازگشته برای پاک‌کردن حال آزمون. آزمون متد دیگر از `POST` به `PUT` رفت تا ۴۰۵ همچنان سنجیده شود.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۶۲ (۱۶۱ + ۱)):** پس از Restart واقعی بازگردانی ردیف `YA/domestic` با یادداشت و حساب ردیف و خوانش پیشین تازه و شناسهٔ `WCH-…`؛ ردیف meta `irx:watch:<id>` با یادداشت در جدول meta و خط Audit `watch.restore` در `audit_event` با `record_table` و `source` و `role`؛ تکرار ۴۰۹ با `duplicate: true`، ردیف ناشناس ۴۰۴ و حضور بازار در GET فهرست؛ متد دیگر ۴۰۵ با `PUT`.
- **Browser (`tools/browser-test.js`، ۶۷۸ بی‌تغییر)**؛ `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`f23b077` (job `159659534860`، run `51651842263`) success (3m 24s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` ۱۱۹۸ چاپی (شمارشی ۱۲۲۳)، `http-test` ۱۱۴۲، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۶۲، `browser-test` ۶۷۸ (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,501,607 بایت** (ID `17795081974`، SHA256 `6dd5f5a412879ed34ddc620496a8e6e82a6381ad5529040bc70f49028a53a39d`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۷ از ۴۷ بسته شد** و چهار بند تازه برای ادامه افزوده شد (پیاده‌نشده): بازگردانی گروهی بازارهای بایگانی یک حساب، برون‌بری CSV خلاصهٔ روزانهٔ دیده‌بان، صافی کشور و مسیر روی بایگانی دیده‌بان، دکمهٔ دریافت CSV فهرست دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. بازگردانی فقط یک ردیف را برمی‌گرداند (بازگردانی گروهی در بند تازهٔ نقشهٔ کار است)، ردیف بایگانی را حذف نمی‌کند (عکس فوری برداشتن می‌ماند)، فقط مالک می‌تواند و سقف حسابِ ردیف بایگانی را می‌سنجد؛ دکمهٔ بازگردانی در پنل بایگانی با بررسی ایستای صفحه پوشیده شد و آزمون مرورگر تازه‌ای برای آن خواسته نشده بود؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
