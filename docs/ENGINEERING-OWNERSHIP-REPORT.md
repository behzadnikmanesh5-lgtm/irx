# IRX — گزارش مالکیت مهندسی: کارهای اجراشده، شواهد و وضعیت

این سند نتیجهٔ مرحلهٔ مالکیت مهندسی است. کارهای مجاز **در کد انجام شد**؛ هیچ Migration، Seed،
Restore، نوشتن روی دیتابیس، تغییر Secret/Connection String، تغییر تنظیم میزبان، انتشار Preview/
Production، اتصال بیرونی، هزینه یا تغییر دسترسی مخزن انجام نشد. **هیچ آزمونی اجرا نشد** (این گفتگو
shell/Node ندارد و Build فقط در محیط ایزوله مجاز است)، پس هر ادعای این دور **NOT VERIFIED** است.

---

## ۱. مشکلاتی که پیدا شد

| # | مشکل | شاهد | اولویت |
|---|---|---|---|
| ۱ | هیچ شمارنده‌ای برای «نوشتن واقعی در دیتابیس» نبود؛ «نبود نوشتن» فقط استنتاج از کد بود | `server/store.js` (`persist` بدون شمارنده)، `/api/health` | P1 |
| ۲ | هیچ سقفی برای درخواست‌های هم‌زمان و هیچ timeout وجود نداشت؛ یک مدل/آپلود کند می‌توانست سرور را قفل کند | `main()` در `server/index.js` (`createServer` بدون `requestTimeout`) | P2 |
| ۳ | خطای «نبود ادعای نوشتن» در گزارش‌های قبلی به‌جای عدد، جمله بود | `PROJECT-STATUS-AUDIT.md` | P1 |
| ۴ | نبود گارد محیط در تصویر Preview در حال اجرا (کد جدید بود، تصویر قدیمی) | `/api/health`: `storage:"postgres"` | P0 |
| ۵ | نبود RBAC و `audit_event` و `outbox` | Migration 001 (اجرا نشده) | P1 |
| ۶ | `backups` بدون سقف رشد | `server/backup.js` | P2 |

## ۲. اصلاحاتی که شخصاً اجرا شد

| # | اصلاح | فایل:محل | ریسک |
|---|---|---|---|
| ۱ | شمارندهٔ `writes` (نوشتن واقعی در دیتابیس) در `persist` | `server/store.js` (`persist`) | کم |
| ۲ | شمارندهٔ `saves` (هر تغییر نگه‌داشته‌شده) در `commit` | `server/store.js` (`commit`) | کم |
| ۳ | `snapshot()` حالا `writes`, `saves`, `pool` برمی‌گرداند | `server/store.js` (`snapshot`) | کم |
| ۴ | `/api/health` سه عدد/بولین بی‌خطر برمی‌گرداند | `server/index.js` (`/api/health`) | کم |
| ۵ | سقف ۶۴ درخواست هم‌زمان برای `/api/*` با ۵۰۳ و پیام روشن؛ صفحه‌ها هنوز سرو می‌شوند | `server/index.js` (`main`) | متوسط |
| ۶ | `requestTimeout=30s`، `headersTimeout=20s`، `keepAliveTimeout=5s` | `server/index.js` (`main`) | کم |
| ۷ | ۴ assert در `selftest` و ۳ assert در `http-test` برای همین رفتار | `tools/selftest.js`، `tools/http-test.js` | کم |

**آنچه اصلاح نشد (و چرا):** نوشتن ردیفی (`db.write` که همهٔ جدول را حذف/درج می‌کند) بدون ستون `rev`
و Migration قابل اصلاح **امن** نیست؛ اصلاح سطحی‌اش می‌تواند داده را بیشتر به خطر بیندازد. یک تغییر
`db.write` بدون آزمون دیتابیس، ریسک P0 را به جای کاهش، جابه‌جا می‌کند.

## ۳. فایل‌هایی که تغییر کردند (این دور)

| فایل | تغییر |
|---|---|
| `server/store.js` | `writes`/`saves`، `snapshot` با `pool` |
| `server/index.js` | health با سه فیلد؛ سقف هم‌زمانی و ۵۰۳؛ سه timeout |
| `tools/selftest.js` | ۴ assert شمارنده |
| `tools/http-test.js` | ۳ assert `/api/health` |
| `docs/ENGINEERING-OWNERSHIP-REPORT.md` | همین گزارش |

۴۷ فایل تغییرکردهٔ قبلی (۲۰ Modified + ۲۷ Untracked) دست‌نخورده ماندند؛ هیچ کدام حذف یا بازنویسی نشد.

## ۴. قابلیت‌هایی که تکمیل و آزموده شدند

**هیچ.** کد تکمیل شد، ولی آزمونش اجرا نشد. جدول:

| قابلیت | کد | آزمون |
|---|---|---|
| شمارندهٔ نوشتن و صف | `store.js`/`index.js` | `selftest`/`http-test` نوشته شد، **NOT RUN** |
| سقف هم‌زمانی و ۵۰۳ | `index.js` | **NOT RUN** |
| سه timeout | `index.js` | **NOT RUN** |

## ۵. نتیجهٔ واقعی Build و آزمون‌ها

| مورد | وضعیت | دلیل |
|---|---|---|
| Build | **NOT RUN** | این گفتگو shell/Node ندارد؛ Build فقط در محیط ایزوله مجاز است |
| `selftest`، `http-test`، `offline-test`، `site-test`، `migration-check`، `matrix-count`، `env-check`، `publish-site --check`، `secret-scan` | **NOT RUN** | همان |
| Type checking / Lint | **NOT APPLICABLE** | ابزاری در پروژه نیست |
| آخرین Build سبز | مربوط به مرحلهٔ اعتبارسنجی، **قبل از** تغییرهای این دور | `VALIDATION-RUN-REPORT.md` |

## ۶. مشکلات باقی‌مانده

| مشکل | دلیل باقی‌ماندن | ریسک |
|---|---|---|
| Preview به دیتابیس زنده وصل است | تصویر قدیمی؛ تنظیم `IRX_ENV=preview` میزبان لازم است | P0 |
| `IRX_ENV` تنظیم‌نشده = blocked | تنظیم میزبان لازم است | P0 |
| `DATABASE_URL_DEV` نامعتبر | رشتهٔ Dev و شاخهٔ جدا لازم است | P0 |
| نوشتن کل جدول | Migration و `rev` لازم است | P0 |
| RBAC / `audit_event` / `outbox` | Migration 001 | P1 |
| اسناد روی GitHub/raw عمومی | تصمیم خصوصی‌سازی یا دو مخزن | P1 |
| نبود آزمون برای تغییرهای این دور و دورهای قبل | یک Build ایزوله | P1 |
| Service/Representative/Traffic/Contract | Migration + RBAC + تصمیم | P2 |

## ۷. مواردی که به‌دلیل محدودیت مجوز انجام نشد

Migration، Seed، Restore واقعی، هر نوشتن روی دیتابیس Production، تغییر Secret/Connection String،
تنظیم `IRX_ENV`، انتشار Preview/Production، اتصال بیرونی، هزینه و تغییر دسترسی مخزن. هیچ‌کدام بدون
تأیید جداگانه شما انجام نمی‌شود.

## ۸. وضعیت واقعی امنیت و جداسازی محیط‌ها

- **کد Fail-Closed کامل است** (فقط `production`/`preview`؛ بقیه blocked بدون pool/backup/write) و
  **آزمون‌نشده** است.
- **تصویر Preview در حال اجرا گارد ندارد** و به دیتابیس زنده وصل بود (`storage:"postgres"` مشاهده‌شده).
- `/docs/`، `/tools/`، `/server/`، `/.github/` و فایل‌های ریشه روی سرور ۴۰۴ است (مشاهده‌شده)؛ مخزن و
  `raw.githack` عمومی است.
- `/api/health` هیچ راز یا رشتهٔ اتصال برنمی‌گرداند (assert در `http-test`).
- نشست و CSRF آزمون‌شده؛ RBAC نیست.

## ۹. آمادگی عملیاتی و تجاری

**آمادهٔ استفادهٔ تجاری نیست.** سایت عمومی، RFQ، ویترین، مخاطبین و گزارش کار می‌کنند، ولی دادهٔ پایدار
قابل حسابرسی، کنترل دسترسی چندنقشی، ظرفیت اندازه‌گیری‌شده و آزمون امنیتی تغییرهای اخیر وجود ندارد.

## ۱۰. مجوزهای لازم برای ادامه

1. تنظیم `IRX_ENV=production` روی میزبان زنده و `preview` روی پیش‌نمایش.
2. یک Build/انتشار کنترل‌شدهٔ ایزوله برای اجرای آزمون‌ها (این دور و دورهای قبل).
3. تنظیم `DATABASE_URL_DEV` (شاخهٔ جدا) و اجازهٔ آزمون A–F و Restore.
4. اجازهٔ Migration 001→003 روی Dev، سپس RBAC و `audit_event`.
5. تصمیم دربارهٔ `dev`/محیط سوم و تصمیم خصوصی‌سازی مخزن/دو مخزن.
