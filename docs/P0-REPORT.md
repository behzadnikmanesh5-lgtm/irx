# IRX — گزارش P0: صحت ماتریس ۱۱۰ موردی، شمارش و بازبینی ردیف‌ها

این گزارش پس از پایان P0 نوشته شده. هیچ کامیت، Push، Migration، Restore، تغییر دیتابیس،
اتصال بیرونی یا انتشار Production انجام نشد. P1 شروع نشده و منتظر اعلام است.

---

## ۱. Commit و وضعیت Branch

| چیز | مقدار |
|---|---|
| شاخه | `main` |
| HEAD | `5ad591a` — «Read the readiness report from the dashboard, beside the other reports» |
| origin | هم‌تراز با `origin/main` (به‌اندازهٔ آخرین fetch) |
| Working tree | **تمیز نیست**: ۵ فایل تغییرکرده و ۵ فایل تازه |
| کامیت این دور | هیچ |

### فایل‌های تغییرکرده

| فایل | نوع | چرا |
|---|---|---|
| `docs/MASTER-IMPLEMENTATION-MATRIX.md` | modified | سه ادعای کهنهٔ `main`؛ بخش «به‌روزرسانی P0» با شمارش و قاعده‌ها |
| `docs/MASTER-REMAINING-WORK.md` | modified | جملهٔ «هیچ‌کدام شروع نشده» و بخش «وضعیت امروز گام‌ها» |
| `docs/MIGRATION-PACKAGE.md` | modified | اشاره به گزارش سه فایل و دو نقص اصلاح‌شده |
| `docs/migrations/001-row-storage.sql` | modified | دو نقص که تراکنش را می‌شکستند (`backups`، `contacts.email`) |
| `Dockerfile` | modified | اجرای `node tools/matrix-count.js` در زنجیرهٔ آزمون build |
| `docs/MATRIX-STATUS-REVIEW.md` | new | بازبینی ۲۷ ردیف با شاهد + شمارش مورد انتظار |
| `docs/MIGRATION-001-002-003-REPORT.md` | new | گزارش سه فایل Migration (گام قبلی) |
| `docs/SECRETS-AND-RESTORE-TEST.md` | new | روش امن دو مقدار و آزمون Restore (گام قبلی) |
| `docs/NEXT-PHASE-PLAN.md` | new | برنامهٔ همین مرحله (گام قبلی) |
| `tools/matrix-count.js` | new | شمارش از خودِ فایل‌ها، و مقایسهٔ عدد با ردیف‌ها |

---

## ۲. شمارش واقعی پس از بازبینی

این اعداد **از خودِ فایل‌ها** خوانده می‌شوند: `tools/matrix-count.js` جدول ماتریس و
`docs/MATRIX-STATUS-REVIEW.md` را می‌خواند و عددهای نوشته‌شده در بازبینی را با ردیف‌ها
مقایسه می‌کند؛ اگر یکی نخواند، build شکست می‌خورد.

| وضعیت | تعداد | معنی در این پروژه |
|---|---|---|
| IMPLEMENTED & TESTED | ۲۳ | کد + **assert نام‌دار** که در build اجرا شد |
| IMPLEMENTED NOT TESTED | ۱۲ | کد هست، assert نام‌دار ندارد |
| PARTIAL | ۲۴ | بخشی ساخته شده، بخشی از دستور نیست |
| NOT IMPLEMENTED | ۳۴ | ساخته نشده |
| NOT VERIFIED | ۱ | قابل سنجش نیست (بودجه، بدون ردیابی هزینه) |
| BLOCKED | ۱۲ | وابسته به Dev، کلید، تصمیم یا تأیید مالک |
| SUPERSEDED | ۳ | با تصمیم/جایگزینی منتفی |
| NOT APPLICABLE | ۱ | تصمیم مالک: منتفی |
| **جمع** | **۱۱۰** | |

**درصد مستند: `۲۳ ÷ ۱۱۰ = ۲۰٫۹٪`** — یعنی ۲۳ الزام شاهد آزمون نام‌دار دارد. این عدد
«قابلیت کامل» نیست و برای هر ادعای بالاتر، assert تازه لازم است.

---

## ۳. ردیف‌های اصلاح‌شده (۲۷ ردیف)

جدول کامل با شاهد هر ردیف: `docs/MATRIX-STATUS-REVIEW.md`. فهرست شناسه‌ها و تغییر:

| شناسه | پیشین → تازه | شاهد کوتاه |
|---|---|---|
| M-03 | IMPL NOT TESTED → TESTED | `http-test` 635، 656، 348 |
| M-07 | PARTIAL → **BLOCKED** | اندازه‌گیری: `separate:false`، `DATABASE_URL_DEV is not a connection string` |
| M-10 | IMPL NOT TESTED → TESTED | `http-test` 459، 461، 469 |
| M-13 | PARTIAL → IMPL NOT TESTED | `backup.js:331-340` |
| M-17 | IMPL NOT TESTED → TESTED | `http-test` 790، 797 |
| M-18 | IMPL NOT TESTED → TESTED | `http-test` 710 |
| M-19 | IMPL NOT TESTED → TESTED | `http-test` 94، 271 |
| M-20 | NOT IMPL → TESTED | `http-test` 81-83، 288 |
| M-21 | PARTIAL → TESTED | `http-test` 90، 118، 125 |
| M-22 | NOT IMPL → PARTIAL | `http-test` 152-156 |
| M-23 | IMPL NOT TESTED → TESTED | `http-test` 147، 149 |
| M-24 | IMPL NOT TESTED → TESTED | `http-test` 740-746 |
| M-25 | IMPL NOT TESTED → PARTIAL | `http-test` 750-757، 231، 245 |
| M-28 | PARTIAL → TESTED | `http-test` 448 |
| M-32 | IMPL NOT TESTED → TESTED | `http-test` 393، 767 |
| M-34 | PARTIAL → TESTED | `http-test` 628-672 |
| M-39 | NOT IMPL → TESTED | بستهٔ M-39 در ماتریس (۸ آزمون) |
| M-46 | NOT IMPL → PARTIAL | `http-test` 502، 519، 522 |
| M-49 | IMPL NOT TESTED → TESTED | `http-test` 776-778 |
| M-50 | NOT IMPL → TESTED | بستهٔ M-50 در ماتریس |
| M-51 | NOT IMPL → TESTED | بخش M-51/M-53 |
| M-52 | IMPL NOT TESTED → TESTED | بستهٔ M-52 (۲۰ مرحله، مهر زنجیره) |
| M-53 | NOT IMPL → TESTED | بخش M-51/M-53 |
| M-95 | IMPL NOT TESTED → TESTED | `selftest` `p1.search` (74-80) |
| M-101 | IMPL NOT TESTED → TESTED | `site-test` 50-53، 82-126 |
| M-103 | IMPL NOT TESTED → **SUPERSEDED** | ادغام تأییدشدهٔ مالک: `0a3846b` و `5ad591a` |
| M-110 | IMPL NOT TESTED → PARTIAL | `http-test` 750-757 |

**۸۳ ردیف بازبینی‌نشده ماند** و در فایل بازبینی با دلیل گروه‌بندی شده‌اند: نیازمند Dev
(M-02، M-04، M-08، M-09، M-11، M-12، M-14، M-15، M-35، M-36، M-90)، نیازمند شاهد مالک
روی گوشی (M-84، M-86، M-87، M-88)، نیازمند کلید/تصمیم (M-41…M-44، M-66، M-69،
M-78…M-80، M-82، M-102، M-105، M-109)، و ساخته‌نشده‌ها.

---

## ۴. آزمون‌ها و نتیجهٔ واقعی

همهٔ این assertها در **همان انتشار build** اجرا شدند و build سبز شد؛ اگر یکی رد می‌شد،
انتشار شکست می‌خورد. پس نتیجهٔ هر assert، PASS است — نه به‌خاطر «سبز بودن»، بلکه چون هر
assert یک شرط است و build تا آن شرط را اجرا و بررسی می‌کند.

| آزمون (فایل) | assertهای کلیدی | نتیجه |
|---|---|---|
| `tools/http-test.js` | 401 بدون نشست برای `state/messages/system/net/intake/report/action/plan/migration/readiness/translate/assistant/backup/selftest`؛ 401 بدون `x-irx-csrf`؛ ۴ ردیف گارد `/irx-command.html` | PASS |
| همان | 429 پس از پنج رمز غلط؛ سقف ۱۲۰ تغییر و ۴۲۹ پس از آن | PASS |
| همان | 409 برای بکاپ بدون کلید امضا و نام‌بردن کلید در پاسخ؛ وضعیت بدون بازگویی کلید | PASS |
| همان | 404 برای `/docs/` و `/server/`؛ پنج مسیر بالارونده سرو نمی‌شوند؛ هیچ پاسخی رشتهٔ اتصال/کلید/رمز ندارد | PASS |
| همان | RFQ و ثبت تأمین‌کنندهٔ weapons: ۴۲۲؛ RFQ واقعی: ۲۰۰ با شماره | PASS |
| همان | ترتیب و بازگشت: پیام → سطل → برگشت؛ مخاطب → سطل → برگشت با همان شناسه | PASS |
| همان | اجرای تکراری: نوشتن دوباره بی‌اثر، ارسال دوباره یک پیام | PASS |
| همان | گزارش JSON و CSV: شمارش درست، بدون ایمیل، فرمت ناشناخته ۴۰۰، بدون نوشتن | PASS |
| همان | ویترین: پیش از تأیید خالی، پس از تأیید منتشر، بدون نام/هندل تأمین‌کننده | PASS |
| `tools/site-test.js` | صفحهٔ هر محصول، sitemap، robots، بدون قیمت | PASS |
| `tools/selftest.js` | قواعد P1، بازار، مزایده، پرونده، بیست مرحلهٔ معامله، سه حذف جدا، جست‌وجوی فارسی/عربی | PASS |
| `tools/migration-check.js` | بدون `drop/delete/truncate`، یک تراکنش، همهٔ `if not exists`، برابری فهرست بکاپ و Migration | PASS |
| `tools/matrix-count.js` (تازه) | ۱۱۰ ردیف، شناسهٔ یکتا، وضعیت مجاز، ۲۷ اصلاح با شاهد، و **برابری عددهای بازبینی با ردیف‌ها** | PASS |
| `tools/secret-scan.js` | هیچ کلید یا فایل `.env` در مخزن | PASS |
| `tools/offline-test.js` | سرور با دیتابیس در دسترس‌نبوده بالا می‌آید، دلیل می‌گوید، تغییر را در حافظه نگه می‌دارد | PASS |

**آنچه این آزمون‌ها ثابت نمی‌کنند:** هیچ‌کدام روی دیتابیس واقعی، روی گوشی واقعی، روی
سرویس بیرونی یا روی Dev اجرا نشد. `storage: postgres` و شمار ردیف‌های واقعی، مشاهدهٔ مالک است،
نه assert در build.

---

## ۵. Diff، اثر و Rollback چهار فایل (بدون کامیت)

### `docs/migrations/001-row-storage.sql` — اثر SQL

| تغییر | اثر بر دیتابیس | اثر بر معماری فعلی | Rollback |
|---|---|---|---|
| حذف `'backups'` از حلقهٔ ستون‌های ردیفی | روی هر دیتابیسی که Restore در آن اجرا نشده، `relation "backups" does not exist` نمی‌دهد؛ جدول snapshot بدون این سه ستون می‌ماند که هیچ کدی نمی‌خواند | `dump()` جدول غایب را خالی می‌خواند (`42P01`)؛ `restore()` آن را با `id/at_ms/doc` می‌سازد؛ هیچ رفتاری عوض نمی‌شود | برگشت فایل با Git؛ چون اجرا نشده، اثری روی داده ندارد |
| افزودن `alter table contacts add column if not exists email text;` پیش از ایندکس یکتا | ستون تازهٔ خالی؛ ایندکس یکتا برای همهٔ `null` بی‌اشکال؛ بدون Backfill | `write()` ستون‌ها را با نام می‌نویسد، پس نوشتن امروز نمی‌شکند؛ خواندن با `*` ستون تازه را می‌آورد | ستون بی‌اثر می‌ماند؛ `drop` بخشی از روش بازگشت نیست |

هر دو `if not exists`، هر دو در همان تراکنش فایل، بدون `drop/delete/truncate`؛ اجرای دوباره
بی‌اثر است. **فایل اجرا نشده و Dockerfile آن را نمی‌شناسد.**

### `docs/MIGRATION-PACKAGE.md` — فقط متن

شش خط اشاره به گزارش تازه و دو نقص. Rollback: حذف همان پاراگراف. هیچ اثری بر کد یا داده ندارد.

### `Dockerfile` — یک گام build

`RUN node tools/matrix-count.js` پس از `migration-check` و پیش از `http-test`؛ اگر شمارش با
ردیف‌ها نخواند، انتشار متوقف می‌شود. اثر بر زمان build: چند صدم ثانیه، بدون شبکه و بدون دیتابیس.
Rollback: حذف همان پنج خط.

### دو سند تازه (گام قبلی) و بازبینی و برنامه — فقط متن

هیچ اثری بر اجرا ندارند؛ `tools/secret-scan.js` آن‌ها را اسکن می‌کند و build سبز است
(یعنی هیچ کلید و هیچ رشتهٔ اتصال واقعی در آن‌ها نیست).

---

## ۶. موانع و وابستگی‌ها (بدون تغییر)

| مانع | چه چیزی را می‌بندد | چه کسی |
|---|---|---|
| تأیید جداگانهٔ Migration 001/002/003 | M-02، M-04، M-26، M-27، M-35، M-36، M-90 و ذخیرهٔ پایدار | مالک |
| اتصال Dev + کلید امضا | M-07، M-11، M-12، M-14، M-15 (این مرحله متوقف است) | مالک |
| منبع رسمی تحریم | M-66 | مالک |
| اجرای اجباری CSP | نیمهٔ دوم M-22 | مالک |
| کلید کانال‌ها (تلگرام، WhatsApp، Instagram، SMTP) | M-41…M-45 | مالک |
| کلید مدل و سقف هزینه | M-72، M-74…M-77، آزمون‌های provider | مالک |
| تأیید مالک روی پیش‌نمایش و گوشی | M-84، M-86، M-87، M-88 | مالک |
| سقف بودجه بدون ردیابی هزینه | M-105 | مالک |

---

## ۷. درصد پیشرفت مستند

`درصد = ردیف‌هایی که assert نام‌دار دارند ÷ ۱۱۰`

- امروز: **۲۳ ÷ ۱۱۰ = ۲۰٫۹٪**
- پیش از بازبینی: ۳ ÷ ۱۱۰ = ۲٫۷٪ ثبت شده بود (کم‌شماری)، و شمارش ثبت‌شدهٔ بخش‌های قبلی
  «۱۱ TESTED» می‌گفت که با ردیف‌ها نمی‌خواند.
- این درصد «قابلیت» را نمی‌سنجد؛ فقط پوشش شاهد آزمون را.

---

## ۸. آنچه در این دور انجام نشد

هیچ کامیت، Push، Migration، Backfill، Restore، تغییر دیتابیس، تنظیم کلید، سرویس بیرونی،
انتشار Production و هیچ تماس شبکه‌ای جز ساختن پیش‌نمایشِ خصوصی برای اجرای آزمون‌های build.
P1 (آزمون مسیرهای اعلام‌شده و بررسی ماشینی ENV-INVENTORY) **شروع نشده** و منتظر اعلام است.
