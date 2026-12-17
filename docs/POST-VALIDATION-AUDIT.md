# IRX — گزارش جامع پس از انتشار آزمایشی: محیط‌ها، M-107، CSRF و شکاف‌های باقی‌مانده

این گزارش یک سند واحد است. هیچ Commit، Push، Migration، Restore، Seed، تغییر Secret، تغییر
دسترسی مخزن، Production Deploy و **هیچ انتشار Preview تازه‌ای** انجام نشد. هیچ نوشتنی به دیتابیس
زنده فرستاده نشد.

**چرا این دور انتشار نکردم:** هر Build پیش‌نمایش یک سرور با همان `DATABASE_URL` بالا می‌آورد و
`init()` روی دیتابیس زنده `db.ensure()` را اجرا می‌کند. شما نوشتید «هیچ اتصال تازه‌ای به دیتابیس
Production برقرار نکن»؛ پس آزمون‌های این دور **NOT VERIFIED** می‌مانند تا گارد محیط فعال شود.

---

## ۱. Git و Commit مبنا

| چیز | مقدار |
|---|---|
| شاخه | `main` |
| HEAD | `5ad591a` |
| هم‌ترازی | هم‌تراز با `origin/main` |
| تغییرکرده | ۱۸ فایل |
| تازه | ۲۰ فایل |
| حذف‌شده | هیچ |
| Commit این دور | هیچ |

## ۲. فایل‌های تغییرکرده و تازه (این دور با علامت ★)

**تغییرکرده (۱۸):** `server/store.js` ★، `server/index.js` ★، `irx-command.html` ★،
`tools/selftest.js` ★، `tools/http-test.js` ★، `app.js`، `irx-app.js`، `tools/pages.js`،
`netlify.toml`، `.github/workflows/pages.yml`، `Dockerfile`، `.gitignore`، `README.md`،
`docs/ENV-INVENTORY.md`، `docs/MASTER-IMPLEMENTATION-MATRIX.md`،
`docs/MASTER-REMAINING-WORK.md`، `docs/MIGRATION-PACKAGE.md`،
`docs/migrations/001-row-storage.sql`.

**تازه (۲۰):** `docs/ENVIRONMENT-SEPARATION.md` ★، `docs/POST-VALIDATION-AUDIT.md` ★،
`docs/VALIDATION-RUN-REPORT.md`، `docs/FINAL-ALLOWLIST-AUDIT.md`،
`docs/ALLOWLIST-PUBLISHING.md`، `docs/DOCS-ACCESS-HARDENING.md`،
`docs/MATRIX-STATUS-REVIEW.md`، `docs/PUBLISH-SURFACES-AND-REPO-PRIVACY.md`،
`docs/TWO-REPO-ARCHITECTURE.md`، `docs/PREVIEW-INCIDENT-REPORT.md`، `docs/P1C-REPORT.md`،
`docs/P1B-REPORT.md`، `docs/P1-REPORT.md`، `docs/P0-REPORT.md`، `docs/NEXT-PHASE-PLAN.md`،
`docs/MIGRATION-001-002-003-REPORT.md`، `docs/SECRETS-AND-RESTORE-TEST.md`،
`tools/site-files.js`، `tools/publish-site.js`، `tools/env-check.js`، `tools/matrix-count.js`.

## ۳. بررسی Preview و دیتابیس زنده

| پرسش | پاسخ با شاهد |
|---|---|
| Preview از کدام تنظیم استفاده کرد؟ | `DATABASE_URL` کارت کلید، از راه `process.env.DATABASE_URL` |
| مسیر تزریق | کارت کلید → متغیر محیط پروسه → `store.databaseUrl()` → `new Pool({connectionString})` → `db.*` |
| همان دیتابیس Production؟ | **بله** — `/api/health` گفت `storage:"postgres"` و همان رشتهٔ زنده تنها رشتهٔ تنظیم‌شده بود |
| همان schema و pool؟ | همان schema (`db.ensure`)؛ pool جدا (max ۴) ولی همان دیتابیس |
| منابع مشترک | اتصال و داده؛ هیچ صف یا cache مشترک دیگری نیست |

جزئیات کامل: `docs/ENVIRONMENT-SEPARATION.md`.

## ۴. شواهد نوشتن یا نبود نوشتن

| درخواست در طول انتشار و آزمون | نوع | نوشتن؟ |
|---|---|---|
| Build: `pages`، `selftest`، `secret-scan`، `site-test`، `migration-check`، `matrix-count`، `env-check`، `publish-site --check` | فقط فایل | خیر |
| Build: `http-test`، `offline-test` | سرور **جدا** با `DATABASE_URL=""` (حافظه) | خیر (روی دیتابیس زنده) |
| `GET /`، `GET /styles.css`، `GET /app.js`، `GET /content.js`، `GET /images/…`، `GET /vendor/…`، `GET /products/index.html`، `GET /sitemap.xml`، `GET /robots.txt` | خواندن فایل | خیر |
| `GET /api/health` | خواندن وضعیت | خیر |
| `GET /api/state` (با نشست موجود) | خواندن | خیر |
| `GET /api/p1c`، `/api/allowlist`، `/api/two-repo` | رد شدن | خیر |
| `GET /docs/…`، `/tools/…`، `/README.md` و… | ۴۰۴ | خیر |
| **startup پیش‌نمایش** | `db.ensure()` (DDL تکرارپذیر) و `db.isEmpty()` | **مسیر نوشتن دارد**؛ `seed()` اجرا نشد چون خالی نبود |

**نتیجهٔ صریح: عدم تغییر دیتابیس زنده اثبات‌شدنی نیست.** شواهد من فقط «هیچ درخواست نوشتنِ رکورد
فرستاده نشد» است؛ به لاگ دیتابیس، `audit_event` یا تاریخچهٔ تراکنش Neon دسترسی ندارم. برای اثبات،
یک بازبینی تاریخچهٔ Neon یا `audit_event` لازم است که در اختیار شماست.

## ۵. معماری نهایی جداسازی محیط‌ها

| محیط | `IRX_ENV` | دیتابیس | رفتار بدون دیتابیس خودش |
|---|---|---|---|
| Production | `production` (پیش‌فرض) | `DATABASE_URL` | حافظه + دلیل |
| Dev | `dev` | `DATABASE_URL_DEV` | حافظه + Fail-Closed |
| Preview | `preview` | `DATABASE_URL_DEV` | **حافظه + Fail-Closed؛ هرگز Production** |

- `store.environment()` و `store.targetUrl()` در `server/store.js`.
- `/api/health` حالا `env` و `sandboxed` را برمی‌گرداند؛ بدون میزبان و بدون رشته.
- آزمون‌های بدون‌اتصال در `selftest` (۶ assert).
- **فعال‌سازی BLOCKED:** تنظیم `IRX_ENV` روی میزبان‌ها، تنظیم `DATABASE_URL_DEV`، ساخت شاخهٔ Dev.

## ۶. M-107 و سه حالت داده

| حالت | منبع تشخیص | رفتار برچسب |
|---|---|---|
| دادهٔ نمونه | `/api/health` → `storage:"memory"` | **نمایش** برچسب (سرصفحه + فوتر) |
| دادهٔ واقعی | `storage:"postgres"` | **پنهان** |
| نامشخص (خطا/بی‌پاسخ) | `catch` یا پاسخ بی‌`storage` | **پنهان** (به سمت امن) |

اصلاح‌ها: `irx-command.html` — `readSample()` سه‌حالتی شد و برچسب سرصفحه به `state.sample` بسته شد.
آزمون‌ها: «the badge is shown for the memory records only»، «an unknown answer is never labelled
sample»، «a stored record is not labelled sample». **وضعیت M-107: PARTIAL، بی‌تغییر** تا اجرا.
نقص واقعی که در این دور پیدا و اصلاح شد: برچسب صفحه بی‌شرط بود و با `storage:"postgres"` هم دیده
شد (شاهد: پیش‌نمایش).

## ۷. CSRF و پیام‌های خطا

| وضعیت | پاسخ | معنی |
|---|---|---|
| بدون نشست | `401` «sign in as the owner first» | ناشناس |
| نشست مدیر، بدون `x-irx-csrf` | **`403`** «x-irx-csrf is missing: read this report from the dashboard…» | درخواست از داشبورد نیامده |
| نشست + CSRF | `200` با متن سند | مجاز |
| کلید `IRX_API_KEY` | همان `authorized` (کلید + same-origin) | مجاز |

Fail-Closed حفظ شد: هر سه مسیر رد همچنان بسته است. آزمون تازه: «the owner without the change header
is refused»، «the refusal names the missing header»، «a signed-in owner is not told to sign in again».
**NOT VERIFIED** (اجرا نشده).

## ۸. آزمون بازدیدکننده و مدیر برای APIهای گزارش

| مسیر | بازدیدکننده | مدیر + CSRF | مدیر بدون CSRF | وضعیت |
|---|---|---|---|---|
| `/api/plan`…`/api/readiness` | ۴۰۱ (آزمون Build، دورپیش) | ۲۰۰ | ۴۰۳ (تازه) | بازدیدکننده PASS (دورپیش)؛ ۴۰۳ تازه NOT VERIFIED |
| `/api/p1c` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/incident` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/surfaces` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/allowlist` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/two-repo` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/validation` | ۴۰۱ | ۲۰۰ | ۴۰۳ | همان |
| `/api/auth/me` | ۲۰۰ بدون دادهٔ حساس | ۲۰۰ | — | PASS (دورپیش) |

## ۹. فهرست `_site` و تطبیق Allowlist

**شمارش با چشم: NOT VERIFIED** — Node و Build در این دور اجرا نشد (دلیل بند آغاز).
**انتظار: ۴۳ فایل** (۷ + ۲۰ + ۱ + ۱ + ۱۲ + ۲). تنها شاهد موجود، Exit ۰ فرمان
`node tools/publish-site.js --check` در Build دورپیش است؛ عدد چاپ‌شده دیده نشد.

## ۱۰. نتایج Build و آزمون‌ها

| آزمون | دورپیش (اجرا شد) | این دور |
|---|---|---|
| Build + `publish-site --check` | **PASS** (Exit ۰) | **NOT VERIFIED** (اجرا نشد) |
| `selftest` (+۶ assert محیط، +۳ assert نشان) | PASS | **NOT VERIFIED** |
| `http-test` (+۳ assert CSRF) | PASS | **NOT VERIFIED** |
| `site-test`، `migration-check`، `matrix-count`، `env-check`، `secret-scan`، `offline-test` | PASS | **NOT VERIFIED** |

## ۱۱. امنیت داشبورد و اطلاعات خصوصی

- هیچ کلید/رشتهٔ اتصال در فایل‌های عمومی: جست‌وجوی الگوها → هیچ؛ `secret-scan` در Build → Exit ۰.
- گارد سمت سرور روی هر مسیر داشبورد (جدول بند ۸ گزارش پیشین)؛ `no-store` روی همهٔ JSON.
- صفحه‌های مدیر (`/irx*.html`) فقط با نشست؛ اسناد فقط از مسیرهای `DOCS`.
- **نکتهٔ باز:** داشبورد روی میزبان ایستا عمومی است (فقط دادهٔ نمونه)؛ تصمیم شما.

## ۱۲. تغییرات ماتریس ۱۱۰ موردی

| مورد | تغییر |
|---|---|
| M-107 | **PARTIAL** (بدون تغییر) — نقص پیدا و اصلاح شد، آزمون اجرا نشد |
| M-07، M-11، M-12، M-14، M-15 | **BLOCKED** (بدون تغییر) — گارد محیط کد شد، فعال‌سازی نیازمند `IRX_ENV` |
| M-19، M-21 | **TESTED** (بدون تغییر) — پیام ۴۰۳ تازه، آزمونش اجرا نشد |
| M-23، M-24، M-101 | **TESTED** (شواهد دورپیش حفظ شد) |
| **یافتهٔ تازهٔ معماری** | «هر پروسه با `DATABASE_URL` به دیتابیس زنده وصل می‌شد» — ردیف تازه لازم دارد؛ در `MATRIX-STATUS-REVIEW.md` ثبت شد |

**درصد: ۲۰٫۹٪ (۲۳ از ۱۱۰) — بدون تغییر.** هیچ ردیفی با خواندن کد TESTED نشد.

## ۱۳. BLOCKED و NOT VERIFIED

| مورد | دلیل |
|---|---|
| اجرای Build، `publish-site`، `selftest`، `http-test` | هر Build پیش‌نمایش به دیتابیس زنده وصل می‌شود؛ شما اتصال تازه را ممنوع کردید |
| شمارش و فهرست واقعی `_site` | همان |
| آزمون ناشناس مسیرهای گزارش | نیازمند مرورگر بدون کوکی و یک سرور در حال اجرا |
| آزمون سه‌حالت M-107 روی دادهٔ واقعی | همان |
| فعال‌سازی گارد محیط | تنظیم `IRX_ENV` روی میزبان |
| شاخهٔ Dev و `DATABASE_URL_DEV` | ساخت دیتابیس و راز |
| Migration/Restore | تأیید شما |
| قاعده‌های Netlify و Pages | بدون deploy |

## ۱۴. ریسک‌های باقی‌مانده

| ریسک | مهار |
|---|---|
| **پیش‌نمایش تا فعال‌شدن `IRX_ENV` همچنان به دیتابیس زنده وصل می‌شود** | تنظیم `IRX_ENV=preview` روی میزبان پیش‌نمایش (تأیید لازم) |
| عدم اثبات نبود نوشتن | بازبینی تاریخچهٔ Neon یا `audit_event` از سوی شما |
| برچسب نمونهٔ اصلاح‌شده آزمون‌نشده | یک انتشار کنترل‌شده پس از فعال‌سازی گارد |
| داشبورد عمومی روی میزبان ایستا | تصمیم شما |
| `.dockerignore` نیست | افزودن (سرعت Build) |
| مخزن عمومی و اسناد خواندنی | طرح دو مخزن یا خصوصی‌سازی |

## ۱۵. پیشنهاد فنی نهایی

1. **پیش از هر انتشار دیگر:** `IRX_ENV=preview` روی میزبان پیش‌نمایش تنظیم شود تا گارد محیط
   فعال شود و پیش‌نمایش هرگز به دیتابیس زنده وصل نشود (بدون `DATABASE_URL_DEV` به حافظه می‌رود).
2. **سپس یک انتشار کنترل‌شدهٔ دوم** برای اجرای: ۶ assert محیط، ۳ assert نشان، ۳ assert CSRF،
   شمارش `_site` با `find _site -type f | wc -l`، و یک آزمون ناشناس مسیرهای گزارش (با پاک‌کردن کوکی).
3. **پس از آن:** شاخهٔ Dev و آزمون Restore، سپس تصمیم Production.

منتظر تأیید جداگانهٔ شما برای تنظیم `IRX_ENV` و شاخهٔ Dev می‌مانم؛ هیچ‌کدام را انجام ندادم.
