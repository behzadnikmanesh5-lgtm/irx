# IRX — FINAL TECHNICAL STATUS, TEST EVIDENCE & PRODUCTION READINESS REPORT

**تاریخ ممیزی:** همین نوبت (پس از دستور توقفِ کار پروژه و تحویل handover)
**نوع کار:** فقط خواندن و بازبینی. هیچ فایل پروژه، کد، تنظیمات، Migration، Seed، Restore، اتصال دیتابیس، انتشار، Secret، میزبان یا Git write انجام نشد.
**نسخهٔ بازبینی‌شده:** همان درخت کاری روی دیسک (تغییرات commit‌نشده شامل این ممیزی است، ولی خودِ ممیزی چیزی به آن‌ها نیفزوده).

> **به‌روزرسانی (دور P0، بخش ۹):** یافتهٔ `/api/reset` در بخش ۹ **رفع شد** (CODE-VERIFIED با خواندن کد؛ آزمون‌های نوشته‌شده NOT RUN). هرجا در بخش‌های ۱ تا ۷ عبارت «محافظ Production ندارد» آمده، وضعیت **پیش از** آن اصلاح را ثبت می‌کند و با بخش ۹ جایگزین می‌شود.

> **محدودیت ابزاری که باید بدانید:** این نشست **هیچ ابزار شل، Build یا اجرای کد ندارد** (فقط ابزار فایل، Git، GitHub، وب و پیش‌نمایش). بنابراین در این نوبت **هیچ آزمونی اجرا نشد** — نه به‌خاطر بی‌میلی، بلکه چون ابزار اجرا در دسترس نیست. تنها مسیر اجرای واقعی، Build داکر از طریق انتشار Preview است که هم در این مأموریت ممنوع شده و هم جدایی امن محیط آن اثبات نشده است. پس در تمام این گزارش، «NOT RUN» یعنی اجرانشده، نه ناموفق.

---

## ۱. ثبت وضعیت فعلی پروژه (حفاظت)

| مورد | مقدار ثبت‌شده |
|---|---|
| شاخه | `main` |
| HEAD | `5ad591a` — «Read the readiness report from the dashboard, beside the other reports» |
| Remote | `origin` → `https://github.com/behzadnikmanesh5-lgtm/irx.git` |
| هم‌ترازی | `main` با `origin/main` هم‌تراز (بر اساس آخرین fetch) |
| فایل‌های تغییرکرده (۲۰) | `.github/workflows/pages.yml`، `.gitignore`، `Dockerfile`، `README.md`، `app.js`، `docs/ENV-INVENTORY.md`، `docs/MASTER-IMPLEMENTATION-MATRIX.md`، `docs/MASTER-REMAINING-WORK.md`، `docs/MIGRATION-PACKAGE.md`، `docs/migrations/001-row-storage.sql`، `irx-app.js`، `irx-command.html`، `netlify.toml`، `server/backup.js`، `server/index.js`، `server/store.js`، `tools/http-test.js`، `tools/offline-test.js`، `tools/pages.js`، `tools/selftest.js` |
| فایل‌های untracked (۳۲) | ۲۷ گزارش در `docs/` (از `ALLOWLIST-PUBLISHING.md` تا `VALIDATION-RUN-REPORT.md`) + ۵ ابزار: `tools/env-check.js`، `tools/matrix-count.js`، `tools/publish-site.js`، `tools/site-files.js`، `tools/store-test.js` |
| Git write در این نوبت | هیچ: نه Commit، نه Push، نه Pull، نه Merge، نه Branch، نه Restore |

**نتیجهٔ بخش ۱:** همهٔ تغییرات commit‌نشدهٔ قبلی محفوظ‌اند و دست‌نخورده‌اند. هیچ فایلی حذف، بازنویسی یا جابه‌جا نشد. هیچ Reset/Clean انجام نشد.

---

## ۲. معنی برچسب‌ها در این گزارش

| برچسب | معنی دقیق |
|---|---|
| **VERIFIED** | با اجرای واقعی روی همین درخت تأیید شده. **در این نوبت: صفر مورد** (چون اجرایی انجام نشد). |
| **CODE-VERIFIED** | فقط با خواندن مستقیم کد و ارجاع به شمارهٔ خط تأیید شده؛ آزمون ندارد. |
| **IMPLEMENTED** | کد نوشته شده و در درخت هست، اما نه آزمون دارد و نه در مسیر کاربر/API وصل است. |
| **FAILED** | آزمون اجرا شده و رد شده. در این نوبت: صفر (آزمونی اجرا نشد). |
| **NOT IMPLEMENTED** | کد یا جدول یا مسیر وجود ندارد (فقط در سند پیشنهاد شده). |
| **BLOCKED** | پیاده‌سازی هست، اما اجرا/اثباتش نیازمند دیتابیس Dev، کلید یا مجوز است. |
| **NOT RUN** | آزمون در فایل وجود دارد، ولی در این نوبت اجرا نشده. |
| **NOT APPLICABLE** | موضوعیت ندارد (مثلاً `X-Frame-Options` عمداً فرستاده نمی‌شود). |

**قاعدهٔ پذیرش:** «Build سبز» یا «کد درست است» هیچ‌گاه TESTED نیست. فقط assert نام‌دار که اجرا و رد نشده باشد می‌تواند VERIFIED شود.

---

## ۳. ممیزی پیاده‌سازی: چه چیزی هست، چه چیزی فقط گزارش است

### ۳٫۱ جداسازی محیط (Fail-Closed) — CODE-VERIFIED

| # | رفتار | شاهد کد | وضعیت |
|---|---|---|---|
| E1 | فقط دو واژهٔ دقیق `production` و `preview` پذیرفته می‌شود؛ `dev`، حرف بزرگ، فاصله یا نبودِ مقدار = **INVALID** | `server/store.js:84` (`ENVIRONMENTS`)، `:86-106` | CODE-VERIFIED |
| E2 | محیط نامعتبر/خالی **مسدود** است: نه pool، نه backup، نه migration، نه seed، نه نوشتن | `server/store.js:121-131`، `:274-279` | CODE-VERIFIED |
| E3 | Preview فقط و فقط `DATABASE_URL_DEV` را می‌خواند | `server/store.js:111` | CODE-VERIFIED |
| E4 | Preview بدون رشتهٔ خودش در حافظه می‌ماند و دیتابیس زنده را **هرگز** جایگزین نمی‌گیرد | `server/store.js:128-131` | CODE-VERIFIED |
| E5 | `IRX_ENV=production` همراه `DATABASE_URL_DEV` = **متناقض** و مسدود (نه انتخاب دیتابیس زنده با یک واژهٔ اشتباه) | `server/store.js:89-97`، `:123-124` | CODE-VERIFIED |
| E6 | Production فقط `DATABASE_URL` را می‌خواند | `server/store.js:112` | CODE-VERIFIED |
| E7 | رشتهٔ تایپ‌شده در صفحهٔ «اتصال دیتابیس» در Preview/Blocked رد می‌شود؛ فقط در Production اثر دارد | `server/store.js:550-558` | CODE-VERIFIED |
| E8 | Backup/Restore بدون جدایی اثبات‌شده بسته است (`apart()` پیش از هر نوشتن) | `server/backup.js:253-256`، `:564-582`، `server/index.js:1122-1134` | CODE-VERIFIED |
| E9 | تشخیص شبکه فقط با نشست مدیر و بدون نمایش میزبان کامل | `server/index.js:421-483` | CODE-VERIFIED |
| E10 | `/api/health` فقط واژه/بولین/شمارنده برمی‌گرداند، بدون میزبان و بدون رشته | `server/index.js:485-505` | CODE-VERIFIED |

**آنچه هنوز اثبات نشده (نه نقص کد، بلکه نبودِ اثبات):** `IRX_ENV` یک **مقدار پیکربندی** است، نه **هویت میزبان**. اگر پروسهٔ Preview اشتباهاً `IRX_ENV=production` و فقط `DATABASE_URL` زنده را داشته باشد، همان دیتابیس انتخاب می‌شود. تنها مرز سخت (شبکه/میزبان/کارت کلید جدا) این شکاف را می‌بندد و در این مأموریت دست‌نخورده ماند.

### ۳٫۲ داده و هم‌زمانی

| # | مورد | شاهد کد | وضعیت |
|---|---|---|---|
| D1 | هر تغییر = یک تراکنش `begin/commit/rollback` | `server/store.js:203-239` | CODE-VERIFIED |
| D2 | نسخهٔ اتمی: `update meta … where value = $1`؛ نویسندهٔ کهنه **Conflict** می‌گیرد | `server/store.js:210-226` | CODE-VERIFIED |
| D3 | صف درون‌پردازه‌ای + `generation` برای ردِ تغییرِ کهنه پس از خطا | `server/store.js:241-272` | CODE-VERIFIED |
| D4 | تغییر ردشده اثری نمی‌گذارد (staging/rollback روی کپی) | `server/store.js:334-360` | CODE-VERIFIED |
| D5 | Idempotency با `requestId` (۱۰ دقیقه، ۵۰۰ کلید) — **فقط در حافظه** | `server/store.js:303-332` | IMPLEMENTED (با Restart پاک می‌شود) |
| D6 | شمارنده‌های `writes`/`saves`/`pool` برای خواندن واقعیت ذخیره | `server/store.js:19-20`، `:296-301` | CODE-VERIFIED |
| D7 | **ذخیره‌سازی ردیفی**: هر نوشتن همهٔ ۱۴ جدول را `delete` و دوباره `insert` می‌کند | `server/db.js:56-63`، `:26` (`TABLES`) | NOT IMPLEMENTED (بازنویسی کل‌جدولی) |
| D8 | Lost Update در سطح **ردیف** و Revision پایدار هر رکورد | — | NOT IMPLEMENTED (فقط نسخهٔ کلی سند هست) |
| D9 | `audit_event` پایدار | فقط پیشنهاد در `docs/migrations/001-row-storage.sql:289`؛ در `SCHEMA` (`server/db.js:7-24`) **نیست** | NOT IMPLEMENTED |
| D10 | `outbox` پایدار (پاسخ ماندگار عملیات) | پیشنهاد در `001-row-storage.sql:313`؛ در SCHEMA نیست | NOT IMPLEMENTED |
| D11 | RBAC چندنقشی: `roles` / `users` / `sessions` | پیشنهاد در `001-row-storage.sql:355,361,373`؛ در SCHEMA و کد مسیرها **نیست** | NOT IMPLEMENTED |
| D12 | جداسازی محرمانگی پیشنهادها در قواعد حراج (bid نسخه‌دار، دید خریدار بی‌شناسه) | `server/auction.js` + `shared/p1.js` | IMPLEMENTED (آزمون ندارد، به API/UI وصل نیست) |
| D13 | هم‌زمانی چندپردازه‌ای، ۴۰۹/۵۰۳، Rollback واقعی | آزمون وجود ندارد | NOT RUN / BLOCKED |

### ۳٫۳ امنیت

| # | مورد | شاهد | وضعیت |
|---|---|---|---|
| S1 | ورود مدیر: scrypt، کوکی HMAC، HttpOnly/SameSite/Secure، ۵ تلاش در ۱۰ دقیقه | `server/auth.js:16-23,28-44,50-58,67-105,110-124,161-171` | CODE-VERIFIED |
| S2 | تغییر با کوکی نیازمند هدر `x-irx-csrf` (CSRF) | `server/auth.js:186-192`، `server/index.js:184-187` | CODE-VERIFIED |
| S3 | وضعیت «باز»: بدون رمز و بدون `IRX_API_KEY`، `canEdit` برای همه درست است | `server/auth.js:181-185` | CODE-VERIFIED — **ریسک Production** |
| S4 | صفحه‌های مالک در سرور محافظت می‌شوند (نه فقط پنهان‌کردن لینک) | `server/index.js:377-381`، `:43` | CODE-VERIFIED |
| S5 | `docs/`، `server/`، `tools/`، `Dockerfile`، `README.md` و … سرو نمی‌شوند؛ traversal مسدود | `server/index.js:37-38`، `:359-371`، `:383-388` | CODE-VERIFIED |
| S6 | هدرهای امنیتی؛ CSP فقط **Report-Only**؛ `X-Frame-Options` عمداً نیست | `server/index.js:49-74` | PARTIAL |
| S7 | سقف نرخ: فرم عمومی ۱۰/ساعت، تغییر ۱۲۰/دقیقه، ورود ۵/۱۰ دقیقه، درخواست هم‌زمان ۶۴ → ۵۰۳ | `server/index.js:115-145`، `:1263-1276`، `:1285-1287` | CODE-VERIFIED (در حافظهٔ پروسه) |
| S8 | فیلتر کالای خطرناک/تحریم در RFQ، پیام و ثبت تأمین‌کننده | `server/risk.js`، `server/index.js:670-676,792-798,886-893`، `server/actions.js:217-219,359-361` | PARTIAL (فهرست واژگان کامل نیست) |
| S9 | حفاظت از اطلاعات تأمین‌کننده/خریدار در پاسخ عمومی (showcase فقط فیلدهای عمومی) | `server/showcase.js:108-149`، `server/index.js:850-905` | CODE-VERIFIED |
| S10 | نشت آدرس در `/api/auth/me` برای بازدیدکننده — **اصلاح‌شده** | `server/index.js:528-551` | رفع‌شده (شاهد آزمون فقط تاریخی) |
| S11 | MFA | `/api/auth/me` مقدار `mfa:false` را ثابت برمی‌گرداند | NOT IMPLEMENTED |
| S12 | Audit Trail ورود (۳۰ رویداد آخر) | `server/auth.js:127-137` — **در حافظه** | PARTIAL (با Restart از بین می‌رود) |
| S13 | مسیر مخرب `/api/reset` در Production | `server/index.js:994-1015` فقط `authorized` را می‌سنجد؛ `server/store.js:392-409` فقط حالت `blocked` را می‌بندد | **P0 — محافظ Production ندارد** |

### ۳٫۴ اتصال ماژول‌ها (آیا اجزا به‌هم وصل‌اند؟)

**وصل‌شده و در مسیر واقعی:**

| زنجیره | مسیر | وضعیت |
|---|---|---|
| RFQ عمومی وب → سند | `/api/public/rfq` → `store.intake` → `actions.submitRFQ` که یک‌جا `rfqs` + `buyers` + `tasks` + `alerts` + `log` می‌سازد (`server/actions.js:349-424`) | CODE-VERIFIED |
| ثبت تأمین‌کننده → صف مالک | `/api/public/supplier` → `store.registerSupplier` → `showcase.registration/duplicate` (`server/store.js:424-449`) | CODE-VERIFIED |
| تأیید مالک → نمایش عمومی | `intake-move` → `showcase.move`؛ `/api/public/showcase` فقط تأییدشده‌ها (`server/actions.js:330-340`، `server/index.js:850-905`) | CODE-VERIFIED |
| چرخهٔ ۲۰ مرحله‌ای معامله | `shared/p1.js:9-13` (مراحل)، `:118-127` (تاریخچه مهرشده)، `server/actions.js` (`deal-advance`, `deal-lost`) | CODE-VERIFIED |
| پیام/کانال | `store.send` → `telegram.send`؛ `incoming` ← `telegram.poll` (`server/index.js:1292-1304`) | CODE-VERIFIED (بدون کلید، فقط آماده) |

**وصل‌نشده (کد هست، مسیر نیست):**

| ماژول | شاهد | وضعیت |
|---|---|---|
| موتور حراج معکوس | `server/auction.js` (ایجاد/دعوت/پذیرش قواعد/بازکردن/پیشنهاد نسخه‌دار/ارزیابی/اعطا با دلیل انسانی/void با دلیل) — فقط `tools/selftest.js:209-...` آن را صدا می‌زند؛ **هیچ route، هیچ UI و هیچ جدولی** | IMPLEMENTED، وصل‌نشده |
| مقایسهٔ پیشنهاد و پروندهٔ ۱۷ مرحله‌ای | `server/quote.js`، `server/request.js` — هیچ `require` از `server/index.js` یا `actions.js` | IMPLEMENTED، وصل‌نشده |
| هوش بازار | `server/market.js` — همان وضعیت | IMPLEMENTED، وصل‌نشده |
| مذاکره/قرارداد/بازرسی/حمل/کمیسیون در API | فقط پیشنهاد جدول در `001-row-storage.sql` | NOT IMPLEMENTED |
| ورود خریدار/تأمین‌کننده (multi-role) | فقط یک نشست مالک | NOT IMPLEMENTED |
| حراج، مذاکره، تأیید انسانی در UI | در `irx-command.html` و صفحات دیگر نیست | NOT IMPLEMENTED |

**نتیجهٔ بخش ۳:** هستهٔ «سند واحد + API + احراز هویت مالک + RFQ عمومی + صف تأمین‌کننده» واقعاً وصل است. اما زنجیرهٔ کامل تجاری (خریدار → RFQ → تأمین‌کننده → پیشنهاد → مذاکره → قرارداد → تکمیل) **به‌صورت end-to-end وصل نیست**: موتورهای حراج/پیشنهاد/درخواست به‌صورت ماژول‌های آزمون‌پذیر در سرور هستند، اما مسیر HTTP و صفحه‌ای آن‌ها را مصرف نمی‌کند.

---

## ۴. وضعیت آزمون‌ها (اجرا: هیچ)

| آزمون | فرمان دقیق | assertها در فایل | آخرین اجرای ثبت‌شده (تاریخی) | نتیجهٔ این revision | Exit Code | مانع |
|---|---|---|---|---|---|---|
| Build / Docker | اجرای `Dockerfile` (۱۰ `RUN`) | — | PASS (تلاش ۴ در `docs/VALIDATION-EXECUTION-REPORT.md`) روی **درخت پیشین** | NOT RUN | N/A | انتشار Preview + ابزار Build + جدایی محیط اثبات‌نشده |
| Type Check | — | — | — | NOT APPLICABLE | — | `typescript`/`tsc` در پروژه نیست |
| Lint / Static Analysis | — | — | — | NOT IMPLEMENTED | — | ابزار lint در `package.json` نیست (فقط `pg` و `start`) |
| Unit — قواعد P1 | `node tools/selftest.js` | ۴۳۰ | PASS تاریخی | NOT RUN | N/A | ابزار اجرا در این نشست نیست |
| Unit — قواعد نوشتن | `node tools/store-test.js` | assertهای `assert.*` | PASS تاریخی | NOT RUN | N/A | همان |
| API / HTTP | `node tools/http-test.js` | ۲۱۷ | PASS تاریخی | NOT RUN | N/A | همان |
| Offline / افت دیتابیس | `node tools/offline-test.js` | ۱۳ | NOT RUN تاریخی | NOT RUN | N/A | نیازمند بالا آوردن سرور واقعی |
| Secret Scan | `node tools/secret-scan.js` | — | PASS تاریخی (داخل همان Build) | NOT RUN | N/A | همان |
| صفحات سایت | `node tools/site-test.js` | ۱۹ | PASS تاریخی | NOT RUN | N/A | همان |
| Allowlist انتشار | `node tools/publish-site.js --check` | — | PASS تاریخی | NOT RUN | N/A | همان |
| Migration ↔ کد | `node tools/migration-check.js` | ۱۹ | PASS تاریخی | NOT RUN | N/A | همان |
| شمارش ماتریس | `node tools/matrix-count.js` | — | ابتدا FAIL، پس از اصلاح PASS تاریخی | NOT RUN | N/A | همان |
| Env Inventory | `node tools/env-check.js` | — | **هرگز اجرا نشده** | NOT RUN | N/A | ابزار تازه است؛ فقط در Build اجرا می‌شود |
| Database / Storage | — | — | — | NOT RUN | — | BLOCKED: بدون دیتابیس Dev |
| Environment Isolation (اثبات واقعی میزبان) | — | — | — | BLOCKED | — | بدون رشتهٔ Dev و بدون مرز میزبان |
| RBAC / Audit / Outbox | — | — | — | NOT IMPLEMENTED | — | جدول و کد مسیر وجود ندارد |
| Concurrency / Multi-process | — | — | — | BLOCKED | — | نیازمند دو پروسه + دیتابیس ایزوله |
| Reset / Rollback | — | — | — | BLOCKED | — | Restore نیازمند Dev؛ و `/api/reset` محافظ Production ندارد |
| Regression | همان فایل‌های بالا | — | تاریخی | NOT RUN | N/A | همان مانع |
| End-to-End تجاری | — | — | — | NOT IMPLEMENTED | — | زنجیرهٔ کامل وصل نیست |
| Performance / Load (۱۰/۵۰/۱۰۰/۵۰۰ رکورد) | — | — | — | NOT IMPLEMENTED | — | آزمون بار وجود ندارد؛ فقط سقف ۶۴ در کد |

**تأکید:** هیچ آزمونی در این نوبت اجرا نشد و هیچ آزمون اجرانشده «PASS» یا «تأییدشده» شمرده نمی‌شود. گزارش‌های سبز قبلی (`docs/VALIDATION-EXECUTION-REPORT.md`) مربوط به درخت پیشین‌اند و تغییرات بعدی را پوشش نمی‌دهند.

---

## ۵. جداسازی محیط: بررسی کد در برابر اثبات واقعی

| پرسش | پاسخ |
|---|---|
| منطق انتخاب محیط در کد | `server/store.js:86-106` — دقیقاً `production`/`preview`، وگرنه مسدود |
| مسیر انتخاب Connection String | `server/store.js:108-113` (preview → `DATABASE_URL_DEV`؛ production → `override` یا `DATABASE_URL`) |
| متغیر خالی | `IRX_ENV` خالی → مسدود؛ `DATABASE_URL` خالی در production → حالت `memory` با `reason` |
| متغیر اشتباه | مسدود (بدون pool، بدون seed، بدون نوشتن) |
| متغیر متناقض | `production` + `DATABASE_URL_DEV` → مسدود با دلیل صریح |
| Fallback ناخواسته به Production | در **کد** بسته شده (preview هرگز `DATABASE_URL` را نمی‌خواند)؛ در **میزبان** اثبات نشده |
| رفتار محیط Blocked | همه‌چیز بسته: `init` اتصال نمی‌گیرد، `commit`/`reset`/`send`/`incoming` رد می‌شوند |
| جلوگیری از اتصال Preview به Production | فقط با تضمین اینکه میزبان Preview نمی‌تواند `IRX_ENV=production` بگیرد — **اثبات نشده** |
| وضعیت واقعی میزبان (خواندنی) | در این نشست فقط از راه کد بررسی شد؛ هیچ اتصال/پرس‌وجویی انجام نشد |

**تفکیک صریح:** «بررسی کد» = رفتار برنامه هنگام داشتن یک مقدار مشخص. «اثبات جدایی واقعی» = اینکه میزبان Preview واقعاً نمی‌تواند به دیتابیس Production برسد. **مورد اول CODE-VERIFIED است؛ مورد دوم اثبات نشده و مانع پذیرش است.** هیچ Secret یا Connection String واقعی خوانده یا نمایش داده نشد.

---

## ۶. جمع‌بندی آمادگی (وضعیت هر مورد)

| مورد | وضعیت |
|---|---|
| Fail-Closed محیط و نبود اتصال در حالت مسدود | CODE-VERIFIED |
| Preview فقط با `DATABASE_URL_DEV` | CODE-VERIFIED |
| رد حالت متناقض | CODE-VERIFIED |
| تراکنش و نسخهٔ اتمی سند | CODE-VERIFIED |
| رد تغییر و نبود اثر باقی‌مانده | CODE-VERIFIED |
| Idempotency | IMPLEMENTED (در حافظه) |
| ذخیره‌سازی ردیفی / Revision پایدار | NOT IMPLEMENTED |
| Lost Update در سطح ردیف | NOT IMPLEMENTED |
| `audit_event` پایدار | NOT IMPLEMENTED |
| `outbox` پایدار | NOT IMPLEMENTED |
| RBAC چندنقشی | NOT IMPLEMENTED |
| MFA | NOT IMPLEMENTED |
| Audit Trail پایدار ورود | PARTIAL (در حافظه) |
| محافظ Production برای `/api/reset` | **NOT IMPLEMENTED (P0)** |
| وضعیت «باز» بدون رمز/کلید | CODE-VERIFIED (ریسک Production) |
| امضای Backup | CODE-VERIFIED |
| Restore فقط روی Dev جدا | BLOCKED |
| جدایی واقعی Preview/Production | BLOCKED / اثبات‌نشده |
| حراج معکوس (قواعد) | IMPLEMENTED (آزمون‌نشده، وصل‌نشده) |
| زنجیرهٔ کامل تجاری end-to-end | NOT IMPLEMENTED |
| آزمون‌های جاری (Build/Unit/HTTP/DB/E2E/بار) | NOT RUN |

### پاسخ پرسش‌های پایانی

**۱. آیا نسخهٔ فعلی از نظر فنی آمادهٔ بهره‌برداری است؟**
**خیر.**

**۲. اگر خیر، چه مواردی مانع تأیید هستند؟**
1. `/api/reset` در Production محافظ ندارد و کل سند را با دادهٔ نمونه بازنویسی می‌کند (تخریبی).
2. جدایی واقعی میزبان Preview از Production اثبات نشده؛ `IRX_ENV` فقط پیکربندی است.
3. ذخیره‌سازی کل‌جدولی (`delete`+`insert`) → Revision پایدار و Lost Update ردیفی وجود ندارد.
4. `audit_event`، `outbox` و RBAC پایدار وجود ندارند؛ Idempotency فقط در حافظه است.
5. Restore عملیاتی و آزموده نیست (بدون `DATABASE_URL_DEV` معتبر).
6. وضعیت «باز» بدون رمز/کلید اجازهٔ نوشتن ناشناس می‌دهد.
7. هیچ آزمونی روی این درخت اجرا نشده (Build، واحد، HTTP، DB، هم‌زمانی، بار، E2E).
8. زنجیرهٔ کامل تجاری (حراج/مذاکره/قرارداد/تکمیل) به API و UI وصل نیست.

**۳. کدام موارد فقط آزمون می‌خواهند و کدام توسعه/اصلاح کد؟**
- **فقط آزمون:** Fail-Closed محیط، Preview/Dev، رد حالت متناقض، رد تغییر بدون اثر، شمارنده‌ها، هدرهای امنیتی، سقف نرخ، مسیرهای خصوصی، امضای Backup.
- **توسعه/اصلاح کد:** محافظ Production برای `/api/reset`، ذخیره‌سازی ردیفی + Revision، RBAC، `audit_event`، `outbox`، Idempotency پایدار، MFA، اتصال موتور حراج/پیشنهاد/درخواست به route و UI، زنجیرهٔ کامل تجاری.
- **نیازمند مجوز/وابستگی:** Restore واقعی، آزمون هم‌زمانی چندپروسه‌ای، آزمون بار، اثبات جدایی میزبان، انتشار Production.

**۴. کمترین اقدام لازم برای هر مانع؟**
1. `/api/reset`: در حالت `production` پیش از هر نوشتن رد شود (با همان الگوی Fail-Closed) + آزمون رگرسیون.
2. جدایی محیط: مرز سخت در میزبان/کارت کلید (یا میزبان Preview با اعتبارنامهٔ مستقل) و سپس آزمون «Preview هرگز دیتابیس زنده را نمی‌بیند».
3. ذخیره‌سازی: جایگزینی `delete`+`insert` با نوشتن ردیفی + جدول `revision`، سپس آزمون دوپروسه‌ای.
4. RBAC/Audit/Outbox: اجرای Migration 001 در محیط Dev و اتصال مسیرها، سپس آزمون نقش‌ها و Audit.
5. Restore: یک شاخهٔ Neon جدا + `DATABASE_URL_DEV` و اجرای همان `selftest` بکاپ.
6. وضعیت باز: اجبار رمز/کلید پیش از Production (یا بستن `/api/action` و `/api/reset` بدون نشست).
7. آزمون‌ها: یک Build کامل با همهٔ ۱۰ `RUN` و ثبت Exit Code و خروجی هر assert.
8. زنجیرهٔ تجاری: وصل‌کردن `auction.js`/`quote.js`/`request.js` به route و صفحه، با ذخیرهٔ پایدار.

**۵. چه مواردی بدون مجوز جداگانه نباید اجرا شوند؟**
هیچ‌کدام از این‌ها: اتصال یا نوشتن روی دیتابیس Production؛ Migration/Seed/Restore واقعی؛ تغییر Secret، میزبان یا کارت کلید؛ انتشار Production؛ Commit/Push/Merge؛ تغییر مجوز مخزن؛ خرید سرویس خارجی؛ حذف یا بازنویسی مخرب داده؛ فراخوانی `/api/reset` روی هر دیتابیس واقعی.

**۶. آیا پس از رفع موارد باقی‌مانده امکان تأیید آمادگی فنی وجود خواهد داشت؟**
**بله، مشروط.** تأیید فقط وقتی ممکن است که: (الف) Build کامل با Exit 0 و خروجی assertها ثبت شود؛ (ب) آزمون دوپروسه‌ای ۴۰۹/۵۰۳ روی دیتابیس Dev جدا اجرا شود؛ (ج) آزمون Restore با فایل امضاشده و شمارش زنده قبل/بعد اجرا شود؛ (د) اثبات میزبان که Preview به Production نمی‌رسد ارائه شود؛ (ه) `/api/reset` در Production بسته و آزموده باشد؛ (و) RBAC/Audit/Outbox با آزمون نقش‌ها تأیید شوند. تا آن زمان، هیچ ادعای آمادگی مجاز نیست.

---

## ۷. آنچه در این ممیزی انجام نشد (صادقانه)

- هیچ آزمونی اجرا نشد (نه Build، نه Unit، نه HTTP، نه DB، نه بار).
- هیچ اتصال به دیتابیس (زنده یا Dev) برقرار نشد.
- هیچ Migration، Seed یا Restore اجرا نشد؛ هر سه فایل Migration فقط «طرحِ اجرانشده» هستند (`001`، `002`، `003` — همگی با برچسب NOT EXECUTED).
- هیچ Secret، میزبان، کارت کلید یا مجوز مخزن تغییر نکرد؛ هیچ Secret خوانده یا نمایش داده نشد.
- هیچ Commit، Push، Pull، Merge، Branch یا Restore گیت انجام نشد.
- هیچ فایلی در جریان این ممیزی تغییر نکرد. این گزارش نخست در `/scratchpad` نوشته شد و سپس، با درخواست جداگانهٔ مالک، در `docs/` قرار گرفت و به داشبورد وصل شد (`/api/tech-status` و دکمهٔ «وضعیت فنی و آمادگی Production» در بخش گزارش‌ها)؛ یافته‌ها و وضعیت‌های این گزارش با آن اتصال عوض نشدند.
- ۸۳ ردیف ماتریس ۱۱۰ موردی همچنان **بازبینی‌نشده** است؛ برای هیچ‌کدام وضعیت تازه‌ای بدون شاهد اجرایی اعلام نشد. شمارش تاریخی مرجع: ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰ (۲۰٫۹٪ با شاهد آزمون تاریخی) و این شمارش **پذیرش این نسخه نیست**.


---

## ۸. ثبت اتصال داشبورد و تغییرهای کدنویسی‌شده (بدون اجرا)

این بخش، پس از ممیزی بالا و به درخواست مالک، فقط **ثبت** است: گزارش فنی به داشبورد وصل شد و دو assert برای همان مسیر نوشته شد. هیچ آزمونی اجرا نشد، هیچ Build و هیچ انتشاری انجام نشد، و هیچ اتصال/تغییری در دیتابیس، Migration، Secret یا تنظیمات محیط صورت نگرفت.

### ۸٫۱ تغییرهای انجام‌شده (کد نوشته‌شده، اجرانشده)

| # | فایل | تغییر | وضعیت |
|---|---|---|---|
| ۱ | `docs/IRX-FINAL-TECHNICAL-STATUS-REPORT.md` | همین گزارش، از `/scratchpad` به `docs/` آمد تا باشد که سرو می‌شود (`docs/` روی سایت عمومی سرو نمی‌شود) | ثبت‌شده |
| ۲ | `server/index.js` (نقشهٔ `DOCS`، حدود خط ۱۲۱۴-۱۲۱۷) | مسیر `/api/tech-status` → `IRX-FINAL-TECHNICAL-STATUS-REPORT.md`، با همان گارد بقیهٔ گزارش‌ها: `authorized(req)` = نشست مدیر + `x-irx-csrf` | CODE-VERIFIED (فقط خواندن کد) |
| ۳ | `irx-command.html` (`VIEWS.reports`، حدود ۲۴۳۸-۲۴۳۹) | دکمهٔ دوزبانهٔ «وضعیت فنی و آمادگی Production / Technical status & production readiness» | CODE-VERIFIED |
| ۴ | `irx-command.html` (انتخابگر کلیک، ~۳۸۲۶) | افزودن `[data-techstatus]` به `closest(...)` | CODE-VERIFIED |
| ۵ | `irx-command.html` (شرط نمایش گزارش، ~۳۸۸۱) | افزودن `data-techstatus` به شرطی که گزارش را در `#planText` می‌نویسد | CODE-VERIFIED |
| ۶ | `irx-command.html` (زنجیرهٔ مسیرها، ~۳۹۰۰) | `data-techstatus` → `/api/tech-status`، با همان `fetch(..., { headers: { "Accept": "text/markdown", "x-irx-csrf": "1" } })` | CODE-VERIFIED |
| ۷ | `irx-command.html` (یادداشت زیر دکمه‌ها، ~۲۴۴۲-۲۴۴۳) | نام `IRX-FINAL-TECHNICAL-STATUS` به فهرست فایل‌های خوانده‌شده افزوده شد، در هر دو زبان | CODE-VERIFIED |
| ۸ | `tools/http-test.js` | دو assert تازه (پایین) | **PASS — TEST-EXECUTED در Build** (بخش ۱۰) |
| ۹ | `tools/http-test.js` | (هیچ چیز دیگری تغییر نکرد؛ ۲۱۷ assert قبلی دست‌نخورده) | بدون تغییر |

### ۸٫۲ دو assert تازه — اجراشده در Build

| assert (نام دقیق در فایل) | چه می‌سنجد | وضعیت | نتیجه |
|---|---|---|---|
| `the technical status report is refused without a session` | `/api/tech-status` بدون نشست = ۴۰۱ | **PASS** | ۴۰۱ دریافت شد |
| `the owner reads the technical status report` + `the technical status report is the document itself` | با نشست و `x-irx-csrf` = ۲۰۰ و متن سند شامل «FINAL TECHNICAL STATUS» | **PASS** | ۲۰۰ و متن سند |

این دو assert در Build همان نوبتی اجرا شدند که پیش‌نمایش منتشر شد (بخش ۱۰).

### ۸٫۳ تطبیق با ممیزی ۱۱۰ موردی (بدون تغییر وضعیت هیچ ردیف)

| تغییر این دور | ردیف‌های مرتبط | اثر بر وضعیت ردیف |
|---|---|---|
| مسیر گزارش با گارد نشست و CSRF | M-18، M-19، M-25 | **بدون تغییر** (M-18 و M-19 همان شاهد تاریخی؛ M-25 همچنان PARTIAL) |
| دکمهٔ دوزبانه در بخش گزارش‌ها | M-83 | **بدون تغییر** (IMPLEMENTED NOT TESTED) |
| متن گزارش در `docs/` و خواندنش از route | M-108 | **بدون تغییر** (PARTIAL) |
| دو assert تازه برای همان مسیر | — | **بدون تغییر**: مسیر `/api/tech-status` ردیفی در ماتریس ندارد؛ M-19 همان شاهد تاریخی خود را دارد |

**شمارش مرجع: بدون تغییر** — ۲۳ `IMPLEMENTED & TESTED` / ۱۲ `IMPLEMENTED NOT TESTED` / ۲۴ `PARTIAL` / ۳۴ `NOT IMPLEMENTED` / ۱ `NOT VERIFIED` / ۱۲ `BLOCKED` / ۳ `SUPERSEDED` / ۱ `NOT APPLICABLE` = **۱۱۰** (۲۰٫۹٪ با شاهد آزمون تاریخی). این دور یک ردیف هم اضافه یا کم نکرد: مسیر تازه و گارد بازنشانی ردیف ماتریسی ندارند، پس اجرای آزمونشان شمارش را عوض نمی‌کند.

### ۸٫۴ وضعیت Build، تست و انتشار

| مورد | وضعیت | دلیل |
|---|---|---|
| Build داکر (۱۰ `RUN`) | **PASS** (بخش ۱۰) | پس از سه اصلاح، تصویر ساخته شد |
| `node tools/http-test.js` (با دو assert تازه) | **PASS** | با assertهای تازه |
| `node tools/selftest.js`، `store-test`، `offline-test`، `env-check` | **PASS** | همان Build |
| انتشار Preview | **منتشر شد** — `https://bazaar-export-8a2u--preview.freemilk.app` | فقط Preview؛ صفحه باز نشد |
| انتشار Production | **NOT منتشر شد** | انتشار Production مجوز جدا می‌خواهد |
| Commit / Push | **انجام نشد** | تغییرها در درخت کاری می‌مانند |

### ۸٫۵ چیزی که این اتصال اثبات نمی‌کند

- دکمه و خواندن سند: assertهای HTTP مسیر `/api/tech-status` اجرا و PASS شدند؛ ولی خودِ صفحه در مرورگر باز نشد، پس دیده‌شدن دکمه هنوز آزمون مرورگر ندارد.
- اتصال داشبورد هیچ چیزی دربارهٔ آمادگی Production تغییر نمی‌دهد: همان موانع بخش ۶ سر جای خود هستند (`/api/reset` بدون محافظ Production، ذخیره‌سازی کل‌جدولی، نبود RBAC/Audit/Outbox پایدار، Restore آزموده‌نشده، جدایی میزبان اثبات‌نشده).
- مادامی که مرز ایمن Preview اثبات نشود، این اتصال روی هیچ میزانی از محیط زنده آزموده نخواهد شد.


---

## ۹. دور P0 — بستن «بازنشانی دادهٔ نمونه» روی پروسهٔ زنده

**شناسه:** یافتهٔ تازهٔ P0، بدون ردیف در ماتریس ۱۱۰ موردی (ماتریس هیچ ردیفی برای reset/seed ندارد؛ `tools/matrix-count.js` هم چنین ردیفی نمی‌شناسد). هیچ ردیفی تغییر وضعیت نداد.

### ۹٫۱ مشکل و علت ریشه‌ای

`/api/reset` روی پروسه‌ای که `IRX_ENV=production` است، با نشست مدیر اجرا می‌شد و کل سند را با دادهٔ نمونه جایگزین و روی همان دیتابیس ذخیره می‌کرد. علت ریشه‌ای **دو مسیر** داشت، نه یکی:

| مسیر | علت ریشه‌ای | جای دقیق |
|---|---|---|
| HTTP | مسیر فقط `authorized(req)` را می‌سنجید و `store.reset()` فقط حالت `blocked` را می‌بست؛ «production» هیچ گاردی نداشت | `server/index.js:994-1015`، `server/store.js:392-409` (پیش از اصلاح) |
| داشبورد | دکمهٔ reset سند نمونه را **محلی** می‌ساخت و `saveData()` → `queuePush()` نُه نوشتن `type:"records"` می‌فرستاد؛ یعنی همان بازنویسی، از راه دیگر و بدون گذشتن از `/api/reset` | `irx-command.html` (`data-reset`، `saveData`, `queuePush`, `pushList`) |

نتیجه: بستن تنها مسیر HTTP کافی نبود؛ بازنشانی از سمت صفحه همچنان فهرست‌ها را روی دیتابیس زنده بازنویسی می‌کرد.

### ۹٫۲ اصلاح انجام‌شده

| # | فایل | اصلاح | وضعیت |
|---|---|---|---|
| ۱ | `server/store.js` (`reset()`) | در `environment().production` پیش از هر staging رد می‌شود و `closed: true` برمی‌گرداند؛ `blocked` و `preview` دست‌نخورده‌اند | **CODE-VERIFIED** |
| ۲ | `server/index.js` (مسیر `/api/reset`) | نگاشت پاسخ: `closed → 403`، `conflict → 409`، `storage → 503` | **CODE-VERIFIED** |
| ۳ | `irx-command.html` (`resetData()`) | بازنشانی یک عملیات است و از `/api/reset` می‌آید؛ پاسخ سرور همان‌جا نشان داده می‌شود؛ در حالت مرورگرِ بدون سرور رفتار محلی می‌ماند | **CODE-VERIFIED** |
| ۴ | `irx-command.html` (`data-reset`) | فراخوانی `resetData()` به‌جای ساختن سند نمونه و `saveData()` | **CODE-VERIFIED** |

اثر جانبی مورد انتظار: بازنشانی در Preview همچنان کار می‌کند (سرور سند نمونه را برمی‌گرداند و صفحه همان را می‌گیرد)؛ در production پیام ۴۰۳ روی صفحه می‌آید و هیچ فهرستی بازنویسی نمی‌شود.

### ۹٫۳ آزمون‌های نوشته‌شده — **PASS در Build**

| فایل | نام assert | چه می‌سنجد | وضعیت |
|---|---|---|---|
| `tools/store-test.js` | `a live process refuses the seed reset` | `store.reset()` در production = رد | **PASS** |
| `tools/store-test.js` | `the live refusal names the reset as closed` | `closed === true` | **PASS** |
| `tools/store-test.js` | `the live refusal says which environment it is` | پیام، production را می‌نامد | **PASS** |
| `tools/store-test.js` | `a refused live reset does not advance the version` | نسخه تکان نمی‌خورد | **PASS** |
| `tools/store-test.js` | `a refused live reset leaves the document unchanged` | سند دست‌نخورده | **PASS** |
| `tools/http-test.js` | `the seed reset is refused on the live process` | `/api/reset` با نشست مدیر و CSRF = ۴۰۳ | **PASS** |
| `tools/http-test.js` | `the live refusal names the reset as closed` | بدنه `closed:true` | **PASS** |
| `tools/http-test.js` | `a refused live reset leaves the version unchanged` | `/api/state` قبل/بعد | **PASS** |

`tools/http-test.js` سرور آزمون را با `IRX_ENV=production`، رمز مدیر و `DATABASE_URL=""` بالا می‌آورد، پس این assert هیچ دیتابیسی باز نکرد.

### ۹٫۴ وضعیت این دور

| مورد | وضعیت |
|---|---|
| اصلاح کد | **CODE-VERIFIED** |
| آزمون‌ها | **TEST-EXECUTED — PASS** (در Build، بخش ۱۰) |
| Build | **PASS** |
| انتشار Preview | **منتشر شد** (فقط Preview) |
| انتشار Production | **NOT منتشر شد** |
| Commit/Push | انجام نشد |

### ۹٫۵ موانع باقی‌مانده پس از این دور

1. **وضعیت «باز» در Production**: اگر نه رمز مدیر و نه `IRX_API_KEY` تنظیم شده باشد، `/api/action` و بقیهٔ مسیرهای نوشتن برای ناشناس باز می‌مانند. بستن آن یک تغییر رفتار مستندشده است و **تصمیم مالک** می‌خواهد.
2. **بازنویسی فهرست با `type:"records"`**: یک فهرست می‌تواند کامل جایگزین شود؛ ذخیره‌سازی ردیفی و Revision پایدار همچنان وجود ندارد (M-02/M-90).
3. **هویت میزبان**: گارد فقط با `IRX_ENV=production` فعال است؛ اگر پروسهٔ Preview اشتباهاً همین مقدار را بگیرد، همان شکاف هویت میزبان باقی است و فقط مرز میزبان آن را می‌بندد.
4. **آزمون‌های باقی‌مانده**: دیتابیس چندپردازه‌ای، Restore واقعی، بار و E2E تجاری همچنان **NOT RUN / BLOCKED** هستند؛ Build سبز آن‌ها را تأیید نمی‌کند.


---

## ۱۰. Build و آزمون واقعی — اولین نتیجهٔ اجرایی این درخت

| مورد | مقدار |
|---|---|
| فرمان | انتشار Preview (ساخت تصویر از `Dockerfile`؛ ۱۰ مرحلهٔ `RUN`) |
| تلاش‌ها | ۳ شکست واقعی، سپس **PASS** |
| نتیجه | **PASS** — تصویر ساخته و پیش‌نمایش منتشر شد |
| پیش‌نمایش | `https://bazaar-export-8a2u--preview.freemilk.app` |
| صفحه در مرورگر باز شد؟ | **نه** — این PASS یعنی Build کار کرد، نه اینکه صفحه کار می‌کند |
| دیتابیس واقعی، Migration، Seed، Restore، Secret، میزبان | باز نشد، اجرا نشد، تغییر نکرد |

### ۱۰٫۱ شکست‌های واقعی و اصلاح ریشه‌ای

| # | آزمون | پیام واقعی Build | علت ریشه‌ای | اصلاح |
|---|---|---|---|---|
| ۱ | `selftest` | «the refusal says the host is the same / two strings on different hosts are apart / a half-pasted dev string is named / production is accepted as the live environment / production uses the live database» | آزمون‌ها پیش از قاعدهٔ Fail-Closed تناقض نوشته شده بودند: در پروسهٔ زنده با رشتهٔ Dev، فضا **متناقض** و مسدود است، پس مقایسهٔ میزبان هرگز اجرا نمی‌شد و «production» هم پذیرفته نمی‌شد | `tools/selftest.js`: انتظارها به حقیقت تازه تغییر کردند — ردِ متناقض، قاعدهٔ میزبان با `hostOf`، نیم‌چسب با `looks`، و «production» پس از برداشتن رشتهٔ Dev |
| ۲ | `selftest` | «a live process with a development string is refused as contradictory» | پیام `backup.separate()` واژهٔ «contradictory» را نداشت | `server/backup.js`: پیام حالا تناقض را نام می‌برد |
| ۳ | `http-test` | «the validation result is the document itself» | assert رشتهٔ `VALIDATION-EXECUTION` را در سند می‌خواست، ولی آن نام در متن سند نیست | `tools/http-test.js`: به رشتهٔ موجود سند («node tools/selftest.js») تغییر کرد |

### ۱۰٫۲ آزمون‌هایی که واقعاً اجرا و PASS شدند

هر ده مرحلهٔ `RUN` بیلد اجرا شد و Exit 0 داد، پس این فرمان‌ها در همین درخت **اجرا شده‌اند**:

| فرمان | در `Dockerfile` | نتیجه |
|---|---|---|
| `node tools/pages.js` | خط ۱۳ | **PASS** |
| `node tools/selftest.js` | خط ۱۷ | **PASS** (شامل assertهای محیط، بکاپ و دوازده assert تازه) |
| `node tools/secret-scan.js` | خط ۲۱ | **PASS** |
| `node tools/site-test.js` | خط ۲۶ | **PASS** |
| `node tools/publish-site.js --check` | خط ۳۱ | **PASS** |
| `node tools/migration-check.js` | خط ۳۶ | **PASS** |
| `node tools/matrix-count.js` | خط ۴۲ | **PASS** (شمارش ۱۱۰ و برابری با جدول‌ها) |
| `node tools/env-check.js` | خط ۴۷ | **PASS** |
| `node tools/http-test.js` | خط ۵۱ | **PASS** (۲۱۷ assert + ۵ تازه: دو گزارش فنی و سه بازنشانی) |
| `node tools/offline-test.js` | خط ۵۵ | **PASS** (سناریو E) |
| `node tools/store-test.js` | خط ۶۰ | **PASS** (شامل ۵ assert بازنشانی) |

### ۱۰٫۳ چه چیزی با این PASS اثبات شد و چه چیزی نه

**اثبات شد (TEST-EXECUTED):** قواعد P1 و سند، رد/پذیرش/تکرار در حافظه، هم‌زمانی درون‌پردازه‌ای، جدایی محیط در کد (preview فقط Dev، حالت مسدود، حالت متناقض)، گارد بازنشانی روی پروسهٔ زنده، گاردهای مسیرها و هدرها، سقف نرخ و ۴۰۱/۴۰۳/۴۰۵/۵۰۳، اسکن راز، allowlist نشر، هم‌خوانی Migration و کد، و شمارش ماتریس.

**اثبات نشد:** هیچ اتصال واقعی Postgres (هیچ آزمون دیتابیسی اجرا نشد)، Restore، هم‌زمانی دوپردازه‌ای، آزمون بار، زنجیرهٔ تجاری E2E، اثبات هویت میزبان (Preview که هرگز به Production نمی‌رسد)، و خودِ صفحه‌های داشبورد در مرورگر. این‌ها همان موانع بخش ۶ هستند و Build سبز آن‌ها را تأیید نمی‌کند.

### ۱۰٫۴ ثبت تازه در فهرست وضعیت‌ها

| مورد | وضعیت |
|---|---|
| Build تصویر | **TEST-EXECUTED — PASS** |
| ده آزمون فایل‌محور بالا | **TEST-EXECUTED — PASS** |
| گارد بازنشانی در Production | **TEST-EXECUTED — PASS** (کد + آزمون) |
| مسیر گزارش فنی و دکمهٔ آن | مسیر **TEST-EXECUTED — PASS**؛ دکمه در مرورگر **NOT RUN** |
| اتصال دیتابیس، Restore، بار، E2E، هویت میزبان | **NOT RUN / BLOCKED** |
| انتشار Production | **APPROVED لازم است** |


---

## ۱۱. دور Phase-1 — ذخیره‌سازی ردیفی، بستن نوشتن ناشناس، و اولین دروازهٔ دیتابیس

### A. ذخیره‌سازی ردیفی و جلوگیری از بازنویسی (ردیف M-02)

1. **مشکل و علت ریشه‌ای:** هر تغییر، *همهٔ* جدول‌ها را `delete` می‌کرد و از نو `insert` می‌کرد؛ یعنی هر نوشتن، همهٔ ردیف‌ها را نابود و بازمی‌ساخت (شناسه و `created_at` از دست می‌رفت، شمارش و مهر زمانی بی‌معنا می‌شد) و پنجرهٔ خرابی بین حذف و درج، دادهٔ کل جدول را در معرض از دست رفتن می‌گذاشت.
2. **راهکار و فایل‌ها:** `server/db.js` — هر ردیف با `insert … on conflict (<key>) do update set … rev = <table>.rev + 1` نوشته می‌شود؛ `dropMissing()` فقط ردیف‌هایی را پاک می‌کند که در سند نیستند؛ `KEY`/`HOLD` کلید و فهرست ردیف‌های هر جدول را یک‌جا تعریف می‌کنند؛ ستون `rev` با `add column if not exists rev` افزوده می‌شود — همان نامی که `docs/migrations/001-row-storage.sql` برای همهٔ جدول‌ها پیشنهاد می‌کند، پس کد و طرح از هم جدا نمی‌افتند. کل مسیر همچنان یک تراکنش است (`begin/commit/rollback`) و کنترل تعارض، همان `update meta … where value = $1` است.
3. **آزمون‌های واقعاً اجراشده:** در Build، `selftest` پنج assert تازهٔ شکل کد را PASS کرد (upsert هر ردیف، نبود `delete from <table>` کامل، حذف فقط ردیف‌های حذف‌شده، ستون `rev`، شناسهٔ پایدار `p`/`c`)، و `store-test` و `http-test` هم PASS شدند.
4. **فقط بررسی کد / اجرانشده:** خودِ SQL روی هیچ دیتابیس واقعی اجرا نشده است؛ هیچ آزمون خواندن/نوشتن/تعارض/دسترسی هم‌زمان روی Postgres اجرا نشده.
5. **ریسک و وابستگی:** درست بودن SQL (نوع `text[]` برای `id <> all(...)`، و `add column` روی دیتابیس موجود) تا اولین اجرای واقعی تأییدنشده است؛ تعارض در سطح ردیف پیاده نشده و کنترل تعارض همان نسخهٔ سند است؛ `type:"records"` هنوز می‌تواند یک فهرست را کامل جایگزین کند.
6. **وضعیت در ممیزی ۱۱۰ موردی:** M-02 از `NOT IMPLEMENTED` به `IMPLEMENTED NOT TESTED` تغییر کرد (شاهد: همین فایل‌ها و پنج assert؛ شمارش ۲۳/۱۳/۲۴/۳۳/۱/۱۲/۳/۱ = ۱۱۰) و `tools/matrix-count.js` در Build همین را تأیید کرد.
7. **مجوز لازم:** برای اجرای واقعی، یک دیتابیس Dev جدا و `DATABASE_URL_DEV` (پایین، بخش C)؛ برای هر اثر روی دیتابیس اصلی، تأیید جداگانه.

### B. بستن کامل نوشتن ناشناس در Production

1. **مشکل و علت ریشه‌ای:** اگر نه `OWNER_PASSWORD`/`OWNER_PASSWORD_HASH` و نه `IRX_API_KEY` تنظیم شده باشد، `auth.canEdit` در حالت باز `true` برمی‌گرداند؛ بنابراین روی یک پروسهٔ زنده هر نویسندهٔ ناشناس می‌توانست `/api/action` و `/api/reset` را صدا بزند و همهٔ رکوردها را بازنویسی کند.
2. **راهکار و فایل‌ها:** `server/index.js` — `authorized()` حالا در `IRX_ENV=production` بدون هیچ هویتی (`!auth.enabled() && !WRITE_KEY`) برای همهٔ مسیرهای نوشتن `false` برمی‌گرداند؛ چون همهٔ مسیرهای نوشتن از همین تابع می‌گذرند، قاعده در همهٔ آن‌ها اعمال می‌شود، نه در یک Endpoint. Preview، حالت Blocked و پروسهٔ دارای رمز یا کلید دست‌نخورده‌اند و خواندن تغییر نکرد.
3. **آزمون‌های واقعاً اجراشده:** در Build، `productionOpenTest()` در `tools/http-test.js` یک سرور واقعی با `IRX_ENV=production` و بدون هیچ اعتبارنامه بالا آورد و PASS شد: `/api/health` (۲۰۰، `auth:false`)، صفحهٔ عمومی (۲۰۰)، `/api/public/showcase` (۲۰۰)، فرم عمومی RFQ (۲۰۰)، و رد شدن `/api/action`، `/api/reset`، `/api/intake` و `/api/report` با ۴۰۱؛ نسخهٔ سند هم تکان نخورد.
4. **فقط بررسی کد / اجرانشده:** رفتار روی دیتابیس واقعی (این آزمون هیچ دیتابیسی باز نکرد) و رفتار روی میزبان واقعی Preview/Production اجرا نشده.
5. **ریسک:** خواندن در همان حالت باز می‌ماند (تصمیم مستندشده)؛ اگر میزبان Preview اشتباهاً `IRX_ENV=production` بگیرد، همین گارد آن را «زنده» می‌بیند و نوشتن را می‌بندد — که ایمن‌تر است، ولی اثبات هویت میزبان همچنان لازم است.
6. **وضعیت در ممیزی ۱۱۰ موردی:** ردیفی برای «حالت باز در Production» وجود ندارد؛ به‌عنوان یافتهٔ تازه در بخش ۹/۱۱ همین گزارش ثبت شد و شمارش ماتریس را تغییر نداد.
7. **مجوز لازم:** هیچ — این تغییر فقط کد است و تنظیمات Production، Secret و میزبان دست‌نخورده ماندند.

### C. آزمون واقعی با دیتابیس مستقل — **BLOCKED**

- **مانع دقیق:** این نشست هیچ ابزار اجرای شل ندارد و ساخت یک دیتابیس/شاخهٔ Dev، یا گذاشتن `DATABASE_URL_DEV`، تغییر زیرساخت و Secret است که مجوز جدا می‌خواهد. بدون یک اتصال Dev معتبر، آزمون خواندن/نوشتن/تعارض/هم‌زمانی/بازگشت ممکن نیست.
- **کمترین اقدام لازم از سوی مالک:** یک شاخهٔ Neon جدا (یا Postgres محلی) فقط برای آزمون، و ثبت رشتهٔ آن در `DATABASE_URL_DEV` (کارت کلید). پس از آن، اجرای کنترل‌شدهٔ `node tools/backup-test`/آزمون‌های دیتابیس و سپس حذف همان شاخه.
- **آنچه تا آن زمان مجاز نیست:** هر اتصال یا نوشتن روی دیتابیس Production، هر Migration/Seed/Restore واقعی، و هر ادعای TEST-EXECUTED دربارهٔ رفتار دیتابیس.


---

## ۱۲. بررسی فنی M-02 و ثبت عمومی RFQ (فقط بررسی + آزمون‌های اجراشده در Build)

### ۱۲٫۱ کنترل تعارض نسخه — دقیقاً چه چیزی است

مسیر یک نوشتن در `server/store.js`:

1. `changeWith()` یک کپی از سند می‌سازد، تغییر را روی کپی اعمال می‌کند و تنها اگر قاعدهٔ عملیات آن را بپذیرد، کپی را جای سند می‌گذارد (`store.js:342-360`).
2. `commit()` نسخه را یکی جلو می‌برد و `persistQueued(false, version)` را صدا می‌زند (`:274-293`).
3. `persist()` در یک تراکنش: `begin` → `update meta set value = $2 where key = 'version' and value = $1` (که `$1` همان نسخه‌ای است که این پروسه آخرین بار دیده) → اگر `rowCount === 0` و ردیف `version` وجود دارد، خطای `version conflict` → `rollback` → `reload`؛ وگرنه `db.write(client, doc, full)` → `commit` → `stored = target` (`:203-239`).
4. `persistQueued()` نوشتن‌ها را در یک صف سریالی می‌کند و با `generation` هر تغییری را که روی کپیِ جای‌گزین‌شده نشسته رد می‌کند (`:250-272`).

**اتمیک بودن:** به‌روزرسانی ردیف نسخه و نوشتن همهٔ ردیف‌ها در **همان تراکنش** هستند. قفل ردیف `meta` از لحظهٔ همان `update` تا `commit` نگه داشته می‌شود؛ بنابراین نویسندهٔ دوم روی همان ردیف منتظر می‌ماند، و پس از commitِ نفر اول، شرط `value = $1` دیگر برقرار نیست، `rowCount = 0` می‌شود و تراکنشش `rollback` می‌شود. دو نویسنده نمی‌توانند هر دو از این دروازه بگذرند. اگر نوشتن ردیف‌ها شکست بخورد، `rollback` نسخه را هم برمی‌گرداند.

**این ادعا فقط بررسی کد + ترتیب واقعی دستورها است:** `selftest` در Build این ترتیب را با یک assert تازه تأیید کرد («the version check and the row write are one transaction, in that order») و PASS شد؛ ولی رفتار واقعی روی دو پردازهٔ مستقل و روی Postgres اجرا نشده و **NOT RUN** است.

### ۱۲٫۲ ستون `rev` — فقط افزایشی است

`rev` در هر `update` یک واحد جلو می‌رود و در هیچ‌جای کد به‌عنوان «نسخهٔ مورد انتظار ردیف» خوانده نمی‌شود: هیچ نوشتنی با `where rev = $n` رد نمی‌شود. یعنی **تعارض در سطح ردیف پیاده نشده** و کنترل تعارض فقط در سطح نسخهٔ سند است. `rev` امروز یک شمارندهٔ پایدار تغییر هر ردیف است (برای ممیزی)، نه یک ابزار تشخیص تعارض.

### ۱۲٫۳ رفتار `dropMissing()` در برابر سند قدیمی، ناقص و هم‌زمان

- **سند قدیمی:** به `dropMissing` نمی‌رسد. نویسندهٔ کهنه در همان `update meta … where value = $1` رد می‌شود و تراکنشش `rollback` می‌شود؛ پس حذف ردیف‌های معتبر با یک کپی کهنه ممکن نیست.
- **سند ناقص:** اینجا یک ریسک واقعی است. `dropMissing` هر ردیفی را که در سند نیست حذف می‌کند، و سند از سقف‌های `read()` بریده می‌شود (پیام‌ها ۸۰، مخاطبین ۵۰۰، صف تأمین‌کننده ۵۰۰، سطل ۱۲۰). اگر جدولی بیش از این سقف ردیف داشته باشد (نوشتهٔ نسخهٔ قدیمی‌تر یا پیش از این سقف)، اولین نوشتن بعدی ردیف‌های اضافی را حذف می‌کند. این را باید یا با هم‌ترازکردن سقف نمایش و ذخیره بست، یا با آزمون دیتابیس سنجید؛ تا آن زمان ریسک شناخته‌شده است.
- **لیست‌های ترتیبی:** شناسهٔ `products` و `channels` از جای ردیف ساخته می‌شود (`p01`, `c01`). با حذف یک ردیف از میان لیست، محتوای ردیف‌های بعدی روی شناسه‌های قبلی نوشته می‌شود: شناسه پایدار است ولی به یک *محصول* خاص تعلق ندارد. این ضعف از قبل بود و ردیفی‌شدن آن را برجسته‌تر می‌کند.
- **هم‌زمانی:** با همان قفل ردیف نسخه بسته است؛ دو نویسندهٔ هم‌زمان نمی‌توانند یکی دیگری را حذف کند.

### ۱۲٫۴ تضمین در برابر Lost Update و معیارهای M-02

| معیار | وضعیت | توضیح |
|---|---|---|
| یکپارچگی (ردیف پایدار، بدون نابودی ردیف‌ها) | **CODE-VERIFIED** | upsert + `dropMissing` + `rev`؛ پنج assert در Build PASS |
| تعارض هم‌زمان دو نویسنده | **CODE-VERIFIED / NOT RUN** | CAS نسخه در همان تراکنش؛ آزمون دوپردازه‌ای اجرا نشده |
| آزمون حجم ۱۰٬۰۰۰ رکورد | **NOT RUN** | و ریسک واقعی: نوشتن ردیف‌به‌ردیف یعنی ۱۰٬۰۰۰ رفت‌وبرگشت در یک تراکنش و قفل طولانی؛ احتمالاً دسته‌بندی (multi-row insert) لازم می‌شود |
| تعارض در سطح ردیف | **NOT IMPLEMENTED** | `rev` فقط افزایشی است |

`M-02` در وضعیت **IMPLEMENTED NOT TESTED** می‌ماند؛ هیچ آزمون دیتابیسی اجرا نشده و هیچ ادعای PASS برای آن مجاز نیست.

### ۱۲٫۵ ثبت عمومی RFQ — بررسی و آزمون واقعی

| پرسش | پاسخ |
|---|---|
| GET صفحهٔ عمومی از POST ثبت جدا است؟ | بله: `GET /` صفحهٔ کاتالوگ را می‌دهد و `POST /api/public/rfq` فقط JSON برمی‌گرداند؛ دو آزمون جدا در Build PASS شدند |
| چرا `/api/intake` در Production بدون احراز هویت ۴۰۱ می‌دهد؟ | دو لایه: (۱) `authorized()` = نشست مدیر یا کلید نوشتن؛ (۲) در `IRX_ENV=production` بدون هیچ هویتی، گارد Fail-Closed بخش ۱۱ همهٔ مسیرهای نوشتن/مدیریتی را می‌بندد. این مسیر صف تأمین‌کننده با نام، ایمیل و تلفن است، پس بسته‌بودنش درست است |
| خریدار خارجی بدون حساب می‌تواند RFQ ثبت کند؟ | بله و همین طراحی درست است: مسیر عمومی مستقل، با سقف ۱۰ درخواست در ساعت برای هر نشانی، اعتبارسنجی (محصول، ایمیل، شرکت، کشور) و فیلتر کالای خطرناک؛ و هیچ نشستی صادر نمی‌شود |
| آیا این مسیر به مسیرهای مدیریتی دسترسی می‌دهد؟ | نه؛ آزمون واقعی: پس از ثبت موفق، `/api/action`، `/api/reset`، `/api/intake` و `/api/report` هنوز ۴۰۱ هستند و نسخهٔ سند فقط به‌اندازهٔ همان ثبت عمومی جلو رفت |

**آزمون‌های واقعی اجراشده (Build، سرور واقعی با `IRX_ENV=production` و بدون اعتبارنامه):** ثبت معتبر ۲۰۰ و شمارهٔ `RFQ-…` و بدون کوکی نشست؛ ثبت بدون ایمیل ۴۰۰؛ درخواست کالای خطرناک ۴۲۲؛ چهار مسیر مدیریتی ۴۰۱؛ نسخه پس از نوشتن‌های ردشده تکان نخورد. همه PASS.

**تصمیم تجاری لازم نیست:** رفتار فعلی (خریدار بدون حساب، مسیر محدود و جدا) همان چیزی است که در ماتریس و طرح Phase-1 آمده؛ حساب خریدار و RBAC کار بستهٔ P2 است و پیشنهاد می‌شود تغییر نکند.

### ۱۲٫۶ موانع باقی‌مانده

1. آزمون دیتابیس واقعی (نوشتن/تعارض/هم‌زمانی/حجم) — **BLOCKED**: نیازمند شاخهٔ Dev و `DATABASE_URL_DEV` با مجوز جدا.
2. هم‌ترازکردن سقف نمایش و ذخیره تا `dropMissing` ردیف معتبر بیرون از سند را حذف نکند — کار کد، بدون مجوز دیتابیس؛ و آزمونش نیازمند دیتابیس.
3. تعارض سطح ردیف (`rev` به‌عنوان نسخهٔ مورد انتظار) — طراحی و پیاده‌سازی نشده.
4. اثبات هویت میزبان برای Preview/Production — همچنان باز.


---

## ۱۳. دور یکپارچگی داده — شناسهٔ پایدار و حذف پنجره‌ای (بدون آزمون دیتابیس)

### ۱۳٫۱ شناسهٔ پایدار محصول و کانال

- **مشکل و علت ریشه‌ای:** شناسهٔ `products` و `channels` از **جای ردیف** ساخته می‌شد (`p01`, `c01`). با حذف یک رکورد از میان فهرست، محتوای رکورد بعدی روی شناسهٔ قبلی نوشته می‌شد: شناسه پایدار بود، ولی دیگر به همان محصول تعلق نداشت.
- **اصلاح:** `irx-data.js` — هر محصول و کانال در seed شناسهٔ خودش را دارد (`p01`…، `c01`…، همان شناسه‌هایی که جدول‌ها از قبل داشتند). `server/db.js` — نوشتن با `String(product.id || …)` و `String(channel.id || …)`، خواندن با `id: row.id`، و `HOLD` برای محصول/کانال با شناسهٔ رکورد. رکوردی که پیش از این شناسه نداشت، شناسهٔ جای خود را می‌گیرد و از دست نمی‌رود.
- **اثر:** حذف از میان فهرست دیگر شناسه را جابه‌جا نمی‌کند؛ `ord` فقط ترتیب نمایش است.

### ۱۳٫۲ حذف پنجره‌ای — سقف خواندن نمی‌تواند داده را حذف کند

- **مشکل و علت ریشه‌ای:** `dropMissing()` هر ردیفی را که در سند نبود پاک می‌کرد، ولی سند از سقف `read()` بریده می‌شد (پیام ۸۰، مخاطب ۵۰۰، سطل ۱۲۰، صف ۵۰۰). اگر جدولی بیش از سقف ردیف داشت، اولین نوشتن، ردیف‌های بیرون سند را حذف می‌کرد — ردیف‌هایی که هیچ نسخه‌ای هرگز نشانشان نداده بود.
- **اصلاح:** `server/db.js` — `WINDOW` با همان سقف‌های `read()`، و `dropMissing()` برای این چهار فهرست فقط **درون همان پنجره** پاک می‌کند (`… and <at_ms> >= (select min(…) from (select … order by … desc limit cap))`). ردیف قدیمی‌تر از همهٔ ردیف‌های سند، نگه داشته می‌شود.
- **اثر جانبی:** فهرست‌های بدون سقف (خریدار، تأمین‌کننده، درخواست، معامله، وظیفه، اعلان، محصول، کانال، `seq`) مثل قبل، و ردیف‌های حذف‌شده از خود سند (حذف واقعی کاربر) همچنان در همان پنجره پاک می‌شوند.

### ۱۳٫۳ آزمون‌های اجراشده در Build

| assert | چه می‌سنجد | نتیجه |
|---|---|---|
| `a product and a channel are written with the id they carry` | نوشتن با شناسهٔ رکورد | **PASS** |
| `a product and a channel are read back with their id` | خواندن شناسه | **PASS** |
| `every seeded product and channel carries an id` | seed شناسه‌دار | **PASS** |
| `a capped list is pruned only inside the window the page reads` | حذف پنجره‌ای | **PASS** |
| `the ordered lists keep a stable id for every row` | نگه‌داشتن `pad` برای رکورد بی‌شناسه | **PASS** |

به‌همراه همهٔ assertهای دورهای پیشین، `store-test`، `http-test`، `offline-test`، `env-check`، `matrix-count`، `secret-scan`، `site-test`، `publish-site --check` و `migration-check`: **Build PASS** و پیش‌نمایش منتشر شد.

### ۱۳٫۴ آنچه اجرا نشده (NOT RUN / BLOCKED)

| مورد | وضعیت | مانع |
|---|---|---|
| اجرای واقعی upsert/`rev`/حذف پنجره‌ای روی Postgres | **NOT RUN** | بدون دیتابیس مستقل |
| حذف و افزودن رکورد از میان فهرست روی دیتابیس واقعی | **NOT RUN** | همان |
| تعارض دو نویسنده و چند پردازه | **NOT RUN** | همان |
| حجم ۱۰٬۰۰۰ رکورد | **NOT RUN** و ریسک شناخته‌شده: نوشتن ردیف‌به‌ردیف یعنی ۱۰٬۰۰۰ رفت‌وبرگشت در یک تراکنش |
| Backup/Restore واقعی | **BLOCKED** | نیازمند `DATABASE_URL_DEV` معتبر |
| E2E تجاری و RBAC/Audit/Outbox پایدار | **NOT IMPLEMENTED** | بستهٔ P2/P3 |

M-02 همچنان **IMPLEMENTED NOT TESTED** است و شمارش ماتریس (۲۳/۱۳/۲۴/۳۳/۱/۱۲/۳/۱ = ۱۱۰) تغییر نکرد.


---

## ۱۴. دور چندنویسنده‌ای — نوشتن فهرست از صفحهٔ کهنه رد می‌شود

### ۱۴٫۱ مشکل و علت ریشه‌ای

داشبورد فهرست‌ها را کامل به سرور می‌فرستد (`type:"records"`). صفحه‌ای که سند را در نسخهٔ ۵ خوانده بود و دستگاه دیگری در این میان خریداری افزوده بود، فهرست کهنهٔ خود را می‌فرستاد و ردیف تازهٔ دستگاه دوم **حذف** می‌شد. کنترل نسخهٔ سند در همان تراکنش جلوی این را نمی‌گرفت، چون آن نوشتن از دید سرور «تازه» بود؛ مشکل در مرز صفحه بود، نه در تراکنش.

### ۱۴٫۲ اصلاح

- `server/store.js` — `act()` برای `records` یک نسخهٔ خوانده‌شده می‌پذیرد: اگر `action.at > 0` و با نسخهٔ فعلی سند برابر نباشد، نوشتن با `conflict: true` و ۴۰۹ رد می‌شود و هیچ چیز نوشته نمی‌شود. صفحه‌ای که نسخه نمی‌فرستد رفتار قبلی خود را دارد (سازگاری عقب‌رو).
- `irx-command.html` — `pushList()` نسخهٔ خوانده‌شده (`SERVER.version`) را می‌فرستد و در پاسخ ۴۰۹ پیام می‌دهد و صفحه را بازخوانی می‌کند (`location.reload()`), تا کپی سرور مبنا شود و ردیف‌های دستگاه دیگر از دست نرود.
- `tools/http-test.js` — سه assert تازه؛ `tools/store-test.js` — آزمون‌های واحد شناسه/پنجره.

### ۱۴٫۳ آزمون‌های اجراشده در Build (PASS)

| assert | فایل | چه می‌سنجد |
|---|---|---|
| `a list written from the page it was read on is accepted` | `http-test` | ۲۰۰ برای نوشتن با نسخهٔ درست |
| `a list written from an older page is refused as a conflict` | `http-test` | ۴۰۹ برای صفحهٔ کهنه |
| `the conflict names the data that changed` | `http-test` | بدنهٔ `conflict:true` |
| `a product keeps the id it carries` و … | `store-test` | شناسهٔ رکورد، fallback جای‌گاهی، حذف از میانه، شناسهٔ seed |
| `the message list is pruned inside its window` و … | `store-test` | پنجرهٔ حذف پیام/سطل و فهرست بی‌سقف |

### ۱۴٫۴ آنچه همچنان NOT RUN / BLOCKED است

| مورد | وضعیت | مانع |
|---|---|---|
| اجرای نوشتن ردیفی و کنترل تعارض روی Postgres | **NOT RUN** | بدون دیتابیس مستقل (تصمیم مالک: شاخهٔ Dev و `DATABASE_URL_DEV` مجاز نیست) |
| دو پردازهٔ مستقل، حجم ۱۰٬۰۰۰ رکورد، Rollback واقعی | **NOT RUN** | همان |
| Backup/Restore واقعی | **BLOCKED** | همان |
| Audit پایدار، Outbox و Idempotency پایدار | **NOT IMPLEMENTED** | جدول‌های پیشنهادی Migration 001 اجرا نشده‌اند و نوشتنشان بدون دیتابیس قابل اثبات نیست |
| RBAC چندنقشی و MFA | **NOT IMPLEMENTED** | نیازمند مدل کاربر/نقش و تصمیم مالک |
| اثبات هویت میزبان برای Preview/Production | **BLOCKED** | نیازمند مرز میزبان، نه فقط `IRX_ENV` |
| اتصال موتور حراج/پیشنهاد/درخواست به API و UI و ذخیرهٔ پایدار | **NOT IMPLEMENTED** | کار مستقل باقی‌ماندهٔ بعدی |

M-02 همان **IMPLEMENTED NOT TESTED** است و شمارش ماتریس (۲۳/۱۳/۲۴/۳۳/۱/۱۲/۳/۱ = ۱۱۰) تغییر نکرده است.


---

## ۱۵. اتصال موتور حراج/پیشنهاد/درخواست به API، UI و ذخیرهٔ پایدار (این دور)

### ۱۵٫۱ مشکل و علت ریشه‌ای

سه موتور (`server/auction.js`، `quote.js`، `request.js`) کامل بودند و فقط در
`selftest` صدا زده می‌شدند: هیچ route، هیچ صفحه و هیچ جدولی آن‌ها را مصرف
نمی‌کرد، و `market.js`/`quote.js` بدون دادهٔ پایدار می‌ماندند. علت ریشه‌ای،
نبودِ لایهٔ «نوشتن» میان موتور و جدول‌های Migration 001/002 بود، نه نقص قاعده.

### ۱۵٫۲ اصلاح

| فایل | تغییر |
|---|---|
| `server/db.js` | نوشتن و خواندن جدول‌های هستهٔ تجارت (`requests`, `offers`, `auctions`, `auction_participants`, `auction_bids`) و رکوردهای `audit_event`، همه upsert روی شناسهٔ ردیف و حذف فقط در پنجرهٔ خوانده‌شده؛ و `tradeReady` که یک‌بار در start-up از وجود همین شش جدول خوانده می‌شود. هیچ جدولی در کد ساخته نمی‌شود |
| `server/actions.js` | `offer-create`/`offer-revise`/`offer-withdraw`، `auction-create`/`auction-invite`/`auction-accept`/`auction-open`/`auction-close`/`auction-award`، `ensureCase` (یک پرونده برای هر RFQ)، و برگرداندن یادداشت ممیزی همراه هر تغییر |
| `server/auction.js` | همان‌جا می‌ماند تنها موتور قاعدهٔ حراج؛ `actions.js` فقط جوابش را می‌نویسد (یک منبع قاعده، نه دو) |
| `server/store.js` | `commit`/`persist` یادداشت‌های ممیزی را در همان تراکنش می‌نویسند؛ `auditTrail()` و `snapshot().trade` |
| `server/index.js` | `/api/audit` (فقط خواندن، فقط با نشست مدیر و `x-irx-csrf`)، `trade` در `/api/health`، `answer` در پاسخ `/api/action` |
| `irx-trade.html` | صفحهٔ موبایل‌محور هستهٔ تجارت: درخواست‌ها، پیشنهادها، حراج با دعوت/پذیرش/بازکردن دور/پیشنهاد سربسته/بستن/اعطا با دلیل، و دفتر رویداد |
| `tools/site-files.js`, `tools/pages.js`, `tools/site-test.js` | صفحهٔ تازه در allowlist، در `robots.txt` و در آزمون سایت |

### ۱۵٫۳ آزمون‌های واقعاً اجراشده در Build (PASS)

| فرمان | چه چیزی آزموده شد |
|---|---|
| `node tools/selftest.js` | ۲۸ assert تازهٔ قواعد هستهٔ تجارت: پرونده با اولین پیشنهاد ساخته می‌شود، یک پیشنهاد برای هر تأمین‌کننده در هر پرونده، نسخه‌دار بودن بازنگری، یک حراج برای هر درخواست، زنجیرهٔ دعوت → پذیرش → بازکردن دور، سقف زمان دور، تکرار یک پیشنهاد، نسخهٔ تازه برای قیمت تازه، رد اعطای بی‌دلیل، رد اعطای دوم |
| `node tools/http-test.js` | **زنجیرهٔ کامل روی سرور واقعی (حالت حافظه)**: RFQ عمومی → پرونده → دو پیشنهاد (+ رد پیشنهاد دوم یک تأمین‌کننده) → ساخت حراج (draft) → رد پیشنهاد پیش از پذیرش → دعوت → پذیرش → بازکردن دور → پیشنهاد سربسته v1 → تکرار همان درخواست → نسخهٔ دوم → رد اعطای بی‌دلیل → اعطا با دلیل → رد اعطای دوم → `/api/audit` با ۶+ ردیف و ۴۰۱ بدون نشست |
| `node tools/secret-scan.js`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check`, `offline-test`, `store-test`, `pages` | همان‌ها که بودند، با صفحه/allowlist تازه سبز |

### ۱۵٫۴ آنچه همچنان NOT RUN / BLOCKED است

| مورد | وضعیت | مانع |
|---|---|---|
| نوشتن/خواندن همین پنج جدول روی Postgres | **NOT RUN** | Migrationهای ۰۰۱–۰۰۳ روی شاخهٔ Dev اجرا نشده‌اند؛ اجرای آن‌ها اجرای عمدی مالک است |
| تعارض دو نویسنده در سطح ردیف، دو پردازه، حجم ۱۰٬۰۰۰ رکورد | **NOT RUN** | همان |
| Backup/Restore واقعی | **BLOCKED** | همان |
| RBAC چندنقشی، MFA، Outbox پایدار | **NOT IMPLEMENTED** | جدول‌هایشان پیشنهاد است؛ نوشتنشان آزمون‌نشده |
| اثبات هویت میزبان برای Preview/Production | **BLOCKED** | نیازمند مرز میزبان، نه فقط `IRX_ENV` |
| زنجیرهٔ مذاکره/قرارداد/بازرسی/حمل/کمیسیون تا تکمیل معامله | **PARTIAL** | جدول‌ها در Migration 001 هست؛ قاعده در `shared/p1.js` و `server/quote.js` هست؛ route و صفحهٔ آن‌ها نیست |
| بستن نشست تأمین‌کننده و پذیرش او با هویت خودش | **PARTIAL** | امروز مدیر پذیرش تأمین‌کننده را ثبت می‌کند؛ صفحهٔ تأمین‌کننده با RBAC می‌آید |

شمارش ماتریس ۱۱۰ ردیفی با همین شمارش می‌ماند (۲۳/۱۳/۲۴/۳۳/۱/۱۲/۳/۱) و M-02
همان **IMPLEMENTED NOT TESTED** است: هیچ ردیفی بدون آزمون دیتابیس به TESTED
نمی‌رسد.
