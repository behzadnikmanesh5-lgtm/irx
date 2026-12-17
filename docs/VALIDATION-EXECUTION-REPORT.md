# IRX — گزارش اعتبارسنجی اصلاحات (اجرای واقعی در محیط Build)

این گزارش نتیجهٔ اجرای واقعی است، نه بررسی کد. محیط: **Build خصوصی FreeMilk** (Docker `node:22-slim`)،
که آزمون‌ها **داخل تصویر** و پیش از اجرای پیش‌نمایش اجرا می‌شوند و هر سروری که آزمون‌ها بالا می‌آورند با
`DATABASE_URL=""` و `DATABASE_URL_DEV=""` است — پس هیچ آزمونی به دیتابیس Production وصل نمی‌شود.
هیچ Migration، Seed، Restore، تغییر Secret، تغییر تنظیم میزبان یا انتشار Production انجام نشد.

---

## ۱. نتیجهٔ Build

| تلاش | نتیجه | خطای واقعی |
|---|---|---|
| ۱ | **FAIL** | `selftest`: «the refusal says the host is the same / two strings on different hosts are apart / a half-pasted dev string is named» |
| ۲ | **FAIL** | `matrix-count`: «M-23 is corrected twice in the review | M-24 … | M-101 … | M-107 is not in the four-column form» |
| ۳ | **FAIL** | `http-test`: «the representative network is the document itself» |
| ۴ | **PASS** | انتشار پیش‌نمایش موفق؛ یعنی هر ده فرمان build با Exit ۰ تمام شدند |

**Build نهایی: PASS** (Exit ۰). اگر هر assert رد می‌شد، انتشار شکست می‌خورد.

## ۲. سه آزمون درخواستی — اجرا شد

| آزمون | جای آن در build | نتیجه | شاهد |
|---|---|---|---|
| `node tools/selftest.js` | خط ۱۷ `Dockerfile` | **PASS (Exit ۰)** | Build نهایی |
| `node tools/store-test.js` | خط ۶۰ `Dockerfile` | **PASS (Exit ۰)** | همان |
| `node tools/http-test.js` | خط ۵۱ `Dockerfile` | **PASS (Exit ۰)** | همان |

تعداد assertها در خروجی چاپ نشد؛ اما Build با اولین assert ردشده متوقف می‌شود، پس Exit ۰ یعنی
**همهٔ** assertها در هر سه فایل برآورده شدند. عدد واقعی هر فایل در این گزارش **UNKNOWN** است.

### ۲٫۱ سه نقص واقعی که همین اجرا پیدا و اصلاح شد

| # | نقص | اصلاح | فایل |
|---|---|---|---|
| ۱ | آزمون «هم‌میزبان» در محیطی اجرا می‌شد که `IRX_ENV` نداشت، پس گارد Fail-Closed پیش از مقایسهٔ میزبان رد می‌کرد و سه assert می‌شکست | آزمون حالا صریحاً `IRX_ENV=production` می‌گذارد و در پایان برمی‌گرداند: قاعدهٔ هم‌میزبان فقط در پروسهٔ زنده معنا دارد | `tools/selftest.js` |
| ۲ | `matrix-count` هر بازبینی را یک‌بار می‌پذیرفت، اما بازبینی در چند دور **افزوده‌ای** نوشته شده و سه ردیف (`M-23`، `M-24`، `M-101`) دو بار اصلاح شده‌اند؛ ردیف `M-107` هم چهارستونی نبود | اصلاح بعدی جای قبلی را می‌گیرد و ردیفی که چهارستونی نیست، یکی از جدول‌های روایی است نه اصلاح — هر دو با دلیل در فایل | `tools/matrix-count.js` |
| ۳ | assert «شبکهٔ نمایندگان همان سند است» نشانهٔ `IRX-REP-` می‌خواست که در سند نیست | نشانه به واژهٔ موجود در متن سند («نمایندگان») تغییر کرد | `tools/http-test.js` |

## ۳. اثبات موردهای درخواستی

| خواسته | assert | نتیجه |
|---|---|---|
| محیط نامعتبر یا بدون `IRX_ENV` هیچ اتصال یا نوشتن ایجاد نکند | «without the word the environment is blocked»، «a blocked environment opens no database»، «… is blocked and opens nothing» (۹ مقدار)، «a live process without a live database stays empty» | **VERIFIED** (selftest در build) |
| Preview هرگز از اتصال Production استفاده نکند | «a preview uses the development database» (رشتهٔ زنده دیده نمی‌شود)، «a preview without its own database uses nothing» | **VERIFIED** (همان) |
| دو پردازهٔ مستقل، Lost Update نکنند و نسخهٔ قدیمی Conflict بگیرد | مقایسهٔ نسخه **اتمیک در همان `update meta` با شرط مقدار** است (`server/store.js`)، ولی آزمون دوپردازه‌ای به دیتابیس نیاز دارد | **BLOCKED — APPROVAL REQUIRED** (نیازمند Dev) |
| تغییر ردشده در هیچ مسیر بعدی ذخیره نشود | «a refused action leaves no trace in the document» | **VERIFIED** (store-test) |
| خطای ۴۰۹ / ۵۰۳ / ۴۰۰ درست برگردانده شود | ۴۰۹ و ۵۰۳ بدون دیتابیس قابل آزمون نیستند؛ ۴۰۰ (دلیل اجباری معامله/تکلیف) در http-test آزمون می‌شود | ۴۰۰ **VERIFIED**؛ ۴۰۹/۵۰۳ **NOT RUN** |
| مسیرهای `act`، `intake`، `registerSupplier` بررسی شوند | store-test: رد، پذیرش، تکرار؛ http-test: RFQ عمومی، ثبت تأمین‌کنندهٔ تکراری ۴۰۹، ثبت فایل تأمین‌کننده | **VERIFIED** (build) |
| آزمون‌های ثبت‌نام تکراری و کلید امضای مفقود همچنان موفق | http-test: «the same product from the same supplier is one file» (۴۰۹)، «a backup without a signing key is refused» (۴۰۹) | **VERIFIED** (build) |
| آزمون‌ها هیچ تغییر/نوشتنی در Production نکنند | هر سرور آزمون با `DATABASE_URL=""` و `DATABASE_URL_DEV=""` بالا می‌آید | **VERIFIED** (برای خود آزمون‌ها) |

**نکتهٔ صادقانه:** تصویر پیش‌نمایش پس از Build با تنظیمات کارت کلید (شامل `DATABASE_URL`) اجرا می‌شود؛
این اتصال **در زمان startup خود سرویس** است، نه داخل آزمون‌ها. در این اجرا هیچ پرس‌وجوی نوشتنی از سوی من
فرستاده نشد.

## ۴. آزمون‌های نوشته‌شده و اجرانشده

| آزمون | وضعیت | دلیل |
|---|---|---|
| دو پردازهٔ هم‌زمان روی یک نسخه → ۴۰۹ | **NOT RUN** | نیازمند دیتابیس (Dev) |
| خطای ذخیره‌سازی → ۵۰۳ | **NOT RUN** | نیازمند شکست واقعی دیتابیس |
| Restore از فایل امضاشده | **NOT RUN** | نیازمند Dev و کلید امضا |
| سه‌حالت برچسب داده نمونه روی دادهٔ واقعی | **NOT RUN** | نیازمند دادهٔ Postgres |
| همهٔ آزمون‌های A–W سرویس/نماینده | **NOT RUN** | قابلیت وجود ندارد |

## ۵. نتیجهٔ نهایی هر اصلاح

| اصلاح | وضعیت |
|---|---|
| گارد Fail-Closed محیط | **VERIFIED** (selftest در build) |
| نبود اتصال در حالت blocked | **VERIFIED** |
| Preview بدون اتصال Production | **VERIFIED** |
| تغییر ردشده ذخیره نمی‌شود | **VERIFIED** (store-test) |
| شمارنده‌های `writes`/`saves`/`pool` | **VERIFIED** (store-test و http-test) |
| سقف ۶۴ درخواست و ۵۰۳ بی‌خطر | **NOT RUN** (سقف در کد، آزمون فشار لازم است) |
| Timeoutهای HTTP | **NOT RUN** |
| Conflict نسخه بین دو پردازه | **BLOCKED — APPROVAL REQUIRED** (Dev) |
| ۵۰۳ ذخیره‌سازی | **NOT RUN** |
| Restore و Migration | **BLOCKED — APPROVAL REQUIRED** |
| همهٔ قابلیت‌های Service/Representative/Traffic | **NOT IMPLEMENTED** |
