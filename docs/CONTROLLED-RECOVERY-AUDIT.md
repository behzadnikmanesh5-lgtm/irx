# IRX — گزارش تثبیت، ممیزی کد و جداسازی محیط‌ها (مرحلهٔ کنترل ریسک)

این سند **فقط ممیزی و اعتبارسنجی** است. در این مرحله هیچ Migration، Seed، Restore، نوشتن روی
دیتابیس، تغییر Secret/Connection String، تغییر تنظیم میزبان یا محیط، انتشار Preview/Production،
اپلای خارجی یا هزینه‌ای، تغییر دسترسی مخزن، Commit، Push یا Merge انجام نشد. تنها تغییرها،
افزودن همین سند و اتصال گزارش‌های تازه به داشبورد (مسیر و دکمه، بدون قابلیت تجاری تازه) است.

**تفکیک چهار سطح در همهٔ بندها:** «کد موجود» ≠ «آزمون موفق» ≠ «عملکرد عملیاتی» ≠ «آمادگی تجاری».

---

## ۱. وضعیت واقعی Git و فایل‌های تغییرکرده

### ۱٫۱ Git

| چیز | مقدار | شاهد |
|---|---|---|
| شاخه | `main` | `git status` |
| HEAD | `5ad591a` | `git log` |
| origin | هم‌تراز (به‌اندازهٔ آخرین fetch) | `git status` |
| Modified | **۲۰ فایل** | `git status` |
| Untracked | **۲۷ فایل** | `git status` |
| جمع | **۴۷ فایل** | **اصلاح گزارش: عدد ۴۶ نبود؛ ۲۰ + ۲۷ = ۴۷** |
| حذف‌شده | هیچ | `git status` |
| Commit/Push | هیچ | — |

علت اختلاف ۴۶ با ۴۷: سند `docs/PROJECT-STATUS-AUDIT.md` **در همین دور** ساخته شد؛ پیش از آن
۲۶ فایل تازه بود. هیچ فایلی حذف نشده است.

### ۱٫۲ فایل‌های Modified (۲۰)

| # | فایل | نوع | هدف | دستور/گزارش مرتبط | وابستگی | ریسک | کامل؟ |
|---|---|---|---|---|---|---|---|
| ۱ | `server/store.js` | کد | `environment()` سخت‌گیرانه، `targetUrl`، Fail-Closed در `init`/`connectWith` | ENV-FAIL-CLOSED | `backup.js` که `store` را لازم دارد | **بالا**: تنظیم‌نشده = blocked | کد کامل، **NOT VERIFIED** |
| ۲ | `server/backup.js` | کد | `liveUrl`/`setDev` در sandbox/blocked؛ `trust` | ENV-FAIL-CLOSED | `store.js` | بالا (بکاپ در Preview) | کد کامل، **NOT VERIFIED** |
| ۳ | `server/index.js` | کد | health (`env`/`sandboxed`/`blocked`)، پیام ۴۰۳ CSRF، گارد متد `auth/me`، `recent` فقط مدیر، `HIDDEN`، ۱۶ مسیر گزارش | P1، P1C، DOCS-ACCESS، ALLOWLIST | `store.environment` | متوسط | کد کامل، **NOT VERIFIED** |
| ۴ | `irx-command.html` | UI | ۱۴ دکمهٔ گزارش تازه، برچسب سه‌حالتی نمونه، `paintSample`/`readSample`، شرط برچسب صفحه | P1C، ALLOWLIST، SURFACES | مسیرهای `DOCS` | متوسط | کد، **NOT VERIFIED** |
| ۵ | `tools/selftest.js` | آزمون | +assertهای Allowlist، محیط A–F، CSRF، برچسب، هم‌میزبان | همان | — | متوسط (assert اشتباه = build شکست) | **NOT RUN** |
| ۶ | `tools/http-test.js` | آزمون | +۴۰۱/۴۰۳/۲۰۰ برای گزارش‌ها، مسیرهای ممنوع، `auth/me`، `IRX_ENV: production` | همان | — | متوسط | **NOT RUN** |
| ۷ | `tools/offline-test.js` | آزمون | سناریو E با `IRX_ENV=preview` و `DATABASE_URL_DEV=CUT` | ENV-FAIL-CLOSED | — | کم | **NOT RUN** |
| ۸ | `tools/pages.js` | کد | `IRX_OUT` برای مسیر خروجی | ALLOWLIST | `publish-site.js` | کم | کد، **NOT VERIFIED** |
| ۹ | `tools/publish-site.js` | ابزار | Allowlist، `_site` از صفر، `--check` | ALLOWLIST | `site-files.js`، `pages.js` | متوسط | کد، **NOT VERIFIED** |
| ۱۰ | `netlify.toml` | پیکربندی | `publish = "_site"`، `command`، ۱۳ قاعدهٔ ۴۰۴ با `force`، پوشه‌های بدون اسلش | ALLOWLIST، DOCS-ACCESS | — | متوسط (اگر اشتباه، سایت عمومی ناقص) | **NOT VERIFIED** |
| ۱۱ | `.github/workflows/pages.yml` | پیکربندی | ساخت با Allowlist و آپلود `_site` | ALLOWLIST | `publish-site.js` | متوسط | **NOT VERIFIED** |
| ۱۲ | `Dockerfile` | پیکربندی | `RUN publish-site.js --check` در build | ALLOWLIST | — | کم | **NOT VERIFIED** |
| ۱۳ | `.gitignore` | پیکربندی | `_site/` | ALLOWLIST | — | کم | کامل |
| ۱۴ | `app.js` | UI | `decoding="async"` در کارت محصول | P1C (تصویر) | — | کم | کد، **NOT VERIFIED** |
| ۱۵ | `irx-app.js` | UI | `decoding="async"` (فایل خوابیده) | P1C | — | کم | کد، فایل بلااستفاده |
| ۱۶ | `README.md` | مستند | دستور انتشار `_site` و Allowlist | ALLOWLIST | — | کم | کامل |
| ۱۷ | `docs/ENV-INVENTORY.md` | مستند | افزودن `BACKUP_SIGNING_KEY`، `IRX_AI_OFF`، `IRX_ENV`، بخش حساس | P1، ENV | `tools/env-check.js` | کم | کامل |
| ۱۸ | `docs/MASTER-IMPLEMENTATION-MATRIX.md` | مستند | سه ادعای کهنهٔ `main` + بخش «به‌روزرسانی P0» | P0 | `tools/matrix-count.js` | کم | کامل |
| ۱۹ | `docs/MASTER-REMAINING-WORK.md` | مستند | «وضعیت امروز گام‌ها» | P0 | — | کم | کامل |
| ۲۰ | `docs/MIGRATION-PACKAGE.md` | مستند | اشاره به گزارش سه فایل | MIGRATION-REPORT | — | کم | کامل |
| ۲۱ | `docs/migrations/001-row-storage.sql` | SQL (اجرا نشده) | حذف `backups` از حلقه، افزودن `contacts.email` | MIGRATION-REPORT | Migration | متوسط | **اجرا نشده** |

**تغییر تکراری/متناقض/خارج از محدوده:** تنها تعارض واقعی، تناقض `ENVIRONMENT-SEPARATION.md`
(پیش‌فرض `production`) با `ENV-FAIL-CLOSED-VALIDATION.md` (تنظیم‌نشده = blocked) است. حکم: دومی
جدیدتر است و برنده؛ سند اول باید در دور بعد بازنویسی شود (بدون حذف). `irx-app.js` و `app.js` هر دو
`decoding` دارند که تکراری نیست (دو کارت جدا) ولی `irx-app.js` خوابیده است.

### ۱٫۳ فایل‌های Untracked (۲۷)

| # | فایل | نوع | هدف | دستور/گزارش مرتبط | ریسک |
|---|---|---|---|---|---|
| ۱ | `tools/env-check.js` | ابزار | تطبیق `process.env` با فهرست | P1 | کم |
| ۲ | `tools/matrix-count.js` | ابزار | شمارش ۱۱۰ ردیف + برابری عددها | P0 | کم |
| ۳ | `tools/site-files.js` | ابزار | منبع واحد Allowlist | ALLOWLIST | کم |
| ۴ | `tools/publish-site.js` | ابزار | ساخت و اثبات `_site` | ALLOWLIST | متوسط |
| ۵ | `docs/ALLOWLIST-PUBLISHING.md` | مستند | معماری Allowlist | ALLOWLIST | کم |
| ۶ | `docs/DOCS-ACCESS-HARDENING.md` | مستند | ۴۰۴ اسناد و بررسی سطوح | DOCS-ACCESS | کم |
| ۷ | `docs/ENVIRONMENT-SEPARATION.md` | مستند | جداسازی محیط‌ها (نسخهٔ اول؛ نیازمند بازنویسی) | ENV | کم |
| ۸ | `docs/ENV-ISOLATION-REVIEW.md` | مستند | Diff و A–F و مسیرهای نوشتن | ENV | کم |
| ۹ | `docs/ENV-FAIL-CLOSED-VALIDATION.md` | مستند | منطق سخت‌گیرانه + A–F | ENV | کم |
| ۱۰ | `docs/FINAL-ALLOWLIST-AUDIT.md` | مستند | گزارش نهایی Allowlist | ALLOWLIST | کم |
| ۱۱ | `docs/MATRIX-STATUS-REVIEW.md` | مستند | ۲۷ ردیف اصلاح‌شده با شاهد + شمارش | P0 | کم |
| ۱۲ | `docs/MIGRATION-001-002-003-REPORT.md` | مستند | سه فایل Migration، ترتیب، بازگشت | MIGRATION | کم |
| ۱۳ | `docs/NEXT-PHASE-PLAN.md` | مستند | برنامهٔ P0/P1 | P1 | کم |
| ۱۴ | `docs/P0-REPORT.md` | مستند | گزارش P0 | P0 | کم |
| ۱۵ | `docs/P1-REPORT.md` | مستند | گزارش P1 | P1 | کم |
| ۱۶ | `docs/P1B-REPORT.md` | مستند | هم‌میزبان، `auth/me`، M-107 | P1 | کم |
| ۱۷ | `docs/P1C-REPORT.md` | مستند | گارد متد، نشان نمونه، تصویر | P1C | کم |
| ۱۸ | `docs/POST-VALIDATION-AUDIT.md` | مستند | یافتهٔ اتصال Preview به دیتابیس زنده | AUDIT | کم |
| ۱۹ | `docs/PREVIEW-INCIDENT-REPORT.md` | مستند | اختلال انتشار و سه احتمال | INCIDENT | کم |
| ۲۰ | `docs/PROJECT-STATUS-AUDIT.md` | مستند | گزارش جامع وضعیت | این مرحله | کم |
| ۲۱ | `docs/PUBLISH-SURFACES-AND-REPO-PRIVACY.md` | مستند | هفت سطح و طرح دو مخزن | SURFACES | کم |
| ۲۲ | `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` | مستند | ۱۸ تحویل نمایندگان | REPRESENTATIVE | کم |
| ۲۳ | `docs/SECRETS-AND-RESTORE-TEST.md` | مستند | روش امن دو مقدار و آزمون Restore | SECRETS | کم |
| ۲۴ | `docs/SERVICE-INTELLIGENCE-UNIFIED-ARCHITECTURE.md` | مستند | ۲۰ تحویل هوش خدمات | SERVICE | کم |
| ۲۵ | `docs/TRAFFIC-INTELLIGENCE-ARCHITECTURE.md` | مستند | ۱۶ تحویل ترافیک | TRAFFIC | کم |
| ۲۶ | `docs/TWO-REPO-ARCHITECTURE.md` | مستند | طرح دو مخزن | REPO | کم |
| ۲۷ | `docs/VALIDATION-RUN-REPORT.md` | مستند | گزارش انتشار کنترل‌شده | VALIDATION | کم |

**چهار ابزار تازه هیچ فایل تولیدی یا وابستهٔ تازه‌ای نساختند؛** هیچ‌کدام شبکه یا دیتابیس لازم ندارند
جز `publish-site.js` که ورودی‌اش فایل‌های مخزن است.

## ۲. بررسی محیط‌ها و دیتابیس

### ۲٫۱ مسیرهای ایجاد اتصال

| مسیر | فایل:خط | چه زمانی |
|---|---|---|
| `store.databaseUrl()` → `new Pool` | `server/store.js` (`init`) | آغاز سرور |
| `backup.live()`/`dev()` → `new Pool` | `server/backup.js` (`make`) | بکاپ/بازیابی/آزمون |
| `backup.setDev` → `make` | `server/backup.js` | رشتهٔ تایپ‌شده (فقط production) |
| `pg` خارج از این دو | هیچ | — |

### ۲٫۲ مسیرهای نوشتن

| مسیر نوشتن | فعل | محافظ |
|---|---|---|
| `store.persist` (هر `act`/`reset`/`send`/`intake`) | `delete`/`insert` همهٔ جدول | `if (!pool) return` |
| `db.ensure` | ۱۷ `create table if not exists` | فقط با pool |
| `db.seed` | `write(full)` + `writeVersion(1)` | فقط `init` و اگر خالی |
| `backup.restore` | `delete`/`insert` روی Dev | `apart()` + نشست |
| `backup.setDev` | اتصال آزمایشی | `blocked` رد |
| `ai` | هیچ نوشتن دیتابیس | — |
| `telegram` | هیچ نوشتن (فقط خواندن/آماده‌سازی) | — |

### ۲٫۳ تنظیمات هر محیط

| محیط | `IRX_ENV` | رشتهٔ اتصال | در نبود رشته |
|---|---|---|---|
| Production | `production` (صریح) | `DATABASE_URL` | حافظه + دلیل |
| Dev | `dev` (\*) | `DATABASE_URL_DEV` | — |
| Preview | `preview` | `DATABASE_URL_DEV` | حافظه + دلیل (Fail-Closed) |
| نامعتبر/خالی | هر چیز دیگر | **هیچ** | `mode:"blocked"` |

(\*) **تناقض مستند:** `ENV-FAIL-CLOSED-VALIDATION.md` فقط `production`/`preview` را می‌پذیرد و
`dev` را blocked می‌کند؛ ولی `ENVIRONMENT-SEPARATION.md` `dev` را محیط جدا می‌داند. حکم: سخت‌گیرانه‌تر
(دومی) برنده است و سند اول باید بازنویسی شود. **در کد امروز `dev` = blocked.** این تصمیم شما را لازم
دارد: یا `dev` پذیرفته شود یا شاخهٔ Dev با `preview` کار کند.

### ۲٫۴ آیا Preview می‌تواند به Production برسد؟

| حالت | پاسخ | شاهد |
|---|---|---|
| پیش از گارد (تصویر Preview در حال اجرا) | **بله** — `storage:"postgres"` مشاهده شد | `inspect_website` |
| با `IRX_ENV=preview` | **نه** — فقط `DATABASE_URL_DEV` | کد `databaseUrl()` |
| با `IRX_ENV` تنظیم‌نشده | **نه** — `blocked`، بدون pool | کد `init()` |
| با `IRX_ENV` نامعتبر | **نه** — `blocked` | همان |
| با `DATABASE_URL_DEV` نامعتبر | **نه** — اتصال شکست می‌خورد، حافظه | کد `init()` |
| Foolproof در زمان اجرا | **NOT VERIFIED** — هیچ Build با گارد اجرا نشده | — |

### ۲٫۵ Fail-Closed در زمان اجرا？

**در کد: بله** (`store.environment().blocked` → `databaseUrl()===""` → بدون pool؛ `persist()` برمی‌گردد؛
`backup.liveUrl()` تهی؛ `setDev`/`connectWith` رد).
**در زمان اجرا: NOT VERIFIED** — تصویر Preview در حال اجرا پیش از این گارد ساخته شده و مطابق مشاهده به
دیتابیس زنده وصل بوده است. تنها اثبات ممکن، یک Build تازه و اجرای سناریوهای A–F است.

### ۲٫۶ Allowlist `_site`

| چیز | وضعیت |
|---|---|
| منبع واحد (`tools/site-files.js`) | کد کامل |
| ساخت از صفر و `--check` | کد کامل، **NOT RUN** |
| اثبات نبود سند در خروجی | در `publish-site.js` (گارد `.md` و بخش ممنوع) |
| شمارش واقعی ۴۳ فایل | **NOT VERIFIED** (اجرا نشده) |
| قاعده‌های ۴۰۴ Netlify و `pages.yml` | تنظیم‌شده، **NOT VERIFIED** |

### ۲٫۷ مسیرهای دورزدن گارد محیط

| مسیر | وضعیت |
|---|---|
| `server/index.js` `/api/setup/database` (رشتهٔ تایپ‌شده) | در sandbox/blocked رد |
| فیلد «رشتهٔ Dev» در داشبورد | همان مسیر؛ در sandbox رد |
| `backup.setDev` | در blocked رد |
| مسیر فیزیکی اسناد روی GitHub/raw | **باز** (خارج از کنترل پیکربندی) |
| تصویر Preview قدیمی | **باز** — تا Build تازه، گارد ندارد |
| `DATABASE_URL` در Production | مجاز (طبق طراحی) — تنها راه نوشتن زنده |

## ۳. نتیجهٔ Build و آزمون‌ها

**هیچ Build و هیچ آزمونی در این مرحله اجرا نشد.** دلیل: این گفتگو shell/Node ندارد و انتشار ممنوع است.

| مورد | فرمان | وضعیت |
|---|---|---|
| Build | `Run` (Dockerfile) | **NOT RUN** |
| Type checking | ندارد | **NOT APPLICABLE** |
| Lint | ندارد | **NOT APPLICABLE** |
| `selftest` | `node tools/selftest.js` | **NOT RUN** |
| `http-test` | `node tools/http-test.js` | **NOT RUN** |
| `offline-test` | `node tools/offline-test.js` | **NOT RUN** |
| `site-test` | `node tools/site-test.js` | **NOT RUN** |
| `migration-check` | `node tools/migration-check.js` | **NOT RUN** |
| `matrix-count` | `node tools/matrix-count.js` | **NOT RUN** |
| `env-check` | `node tools/env-check.js` | **NOT RUN** |
| `publish-site --check` | `node tools/publish-site.js --check` | **NOT RUN** |
| `secret-scan` | `node tools/secret-scan.js` | **NOT RUN** |

آخرین Build سبز، مربوط به مرحلهٔ اعتبارسنجی بود؛ سبز بودن آن هم امنیت، صحت دیتابیس یا آمادگی
تجاری را اثبات نمی‌کند.

## ۴. شواهد جداسازی Preview و Production

| شاهد | نتیجه | منبع |
|---|---|---|
| `/api/health` → `{"storage":"postgres","version":2,"auth":true}` | Preview به دیتابیس زنده وصل بود | `inspect_website` (مرحلهٔ اعتبارسنجی) |
| `/docs/`، `/docs/BACKUP.md`، `/tools/pages.js`، `/server/index.js`، `/.github/workflows/pages.yml`، `/README.md`، `/REPORT.md`، `/CREDITS.md`، `/Dockerfile`، `/package.json` → «Not found» | مخفی‌سازی سرور کار می‌کند | همان |
| `/Docs/`، `/docs%2F`، `//docs//` → «Not found» | شکل‌های دور زدن هم بسته | همان |
| `/api/p1c`، `/api/allowlist`، `/api/two-repo` → «sign in as the owner first» | گارد سرور کار می‌کند (نشست بدون CSRF) | همان |
| `/api/state` با نشست موجود داده داد | نشست در مرورگر حاضر بود؛ **آزمون ناشناس انجام نشد** | همان |
| سندها روی `raw.githack` و GitHub | **باز** | `PUBLISH-SURFACES` |

## ۵. وضعیت Backup و Restore

### ۵٫۱ علت رد `DATABASE_URL_DEV` (از کد و پاسخ اندازه‌گیری‌شده)

| احتمال | پاسخ | شاهد |
|---|---|---|
| اعتبارسنجی محیط | مقدار `IRX_ENV` با گارد سخت‌گیرانه | کد `environment()` |
| نام‌گذاری متغیر | درست است (`DATABASE_URL_DEV`) | `ENV-INVENTORY` |
| گارد امنیتی | `apart()` درست کار می‌کند | کد |
| نبود اتصال Dev | **بله** | `/api/backup/status`: `separate:false`، `why:"DATABASE_URL_DEV is not a connection string"` |
| مشکل دیگر | مقدار واردشده شکل رشتهٔ اتصال ندارد (`looks:"not-a-string"`) | همان پاسخ |

**نتیجه:** رشتهٔ Dev یا خالی/نامعتبر است یا با دکمهٔ Copy گرفته نشده. هیچ مقداری در این گزارش نیست.

### ۵٫۲ برنامهٔ آزمون Restore (اجرا نشده، نیازمند تأیید)

| گام | کار | معیار موفقیت |
|---|---|---|
| ۰ | تنظیم `IRX_ENV=preview` و `DATABASE_URL_DEV` (معتبر، شاخهٔ جدا) | `health`: `sandboxed:true`، `env:"preview"` |
| ۱ | بکاپ امضاشده از دیتابیس زنده (فقط خواندن) | checksum و امضا |
| ۲ | `/api/backup/selftest` | شش آزمون true، شمارش زنده یکی |
| ۳ | بازگشت: `Restore` از بکاپ Dev | شماره‌ها و روابط درست |
| ۴ | بازگشت نهایی | `IRX_ENV` برداشتن یا `production` |

**هیچ Restore واقعی انجام نشد؛ اجرا منوط به تأیید جداگانه است.**

## ۶. RBAC، Audit، Outbox و یکپارچگی داده

| مورد | وضعیت | شاهد |
|---|---|---|
| RBAC یازده‌نقشی | **MISSING** | فقط مالک در `server/auth.js` |
| مجوز سمت سرور برای نقش‌ها | **BLOCKED** | نیازمند Migration 001 |
| `audit_event` | **MISSING** | طرح در `docs/migrations/001` |
| Outbox پایدار | **MISSING** | idempotency فقط در پروسه |
| Idempotency همان پروسه | **PARTIAL** | `http-test` ۵۰۲، ۵۱۹-۵۲۲ |
| نوشتن ردیفی (row-level) | **MISSING** | `db.write` همهٔ جدول را حذف/درج می‌کند |
| Optimistic Concurrency (`rev`) | **MISSING** | ستون `rev` فقط در Migration |
| تراکنش‌ها | **EXISTS** | `begin`/`commit` در `db.write`/`persist` |
| بازیابی از خطا | **PARTIAL** | حافظه + دلیل در `offline-test` |
| تاریخچهٔ معاملات | **PARTIAL** | `shared/p1.js` مهر زنجیره در حافظه |

## ۷. وضعیت قابلیت‌های تجاری

| قابلیت | وضعیت | شاهد |
|---|---|---|
| کاتالوگ، RFQ، ویترین | **EXISTS & VERIFIED** | `site-test`، `http-test` |
| پرونده، پیشنهاد، معامله، مزایده، بازار | **EXISTS & VERIFIED** (قواعد) | `selftest` |
| مخاطبین، گزارش، CSV، نشست، CSRF، سقف | **EXISTS & VERIFIED** | `http-test` |
| صندوق پیام، کمیسیون، تلگرام | **PARTIAL** | همان |
| Service Intelligence، Representative Network | **MISSING** | اسناد طرح |
| Contract Intelligence، Cargo Tracking | **MISSING** | همان |
| Traffic Intelligence و ظرفیت | **MISSING** | همان |
| گزارش‌های تازه (`/api/p1c`…`/api/status-audit`) | **EXISTS BUT UNVERIFIED** | کد + assert، اجرا نشده |

## ۸. تطبیق با ممیزی ۱۱۰ موردی

| وضعیت | تعداد | درصد |
|---|---|---|
| IMPLEMENTED & TESTED | ۲۳ | ۲۰٫۹٪ |
| IMPLEMENTED NOT TESTED | ۱۲ | — |
| PARTIAL | ۲۴ | — |
| NOT IMPLEMENTED | ۳۴ | — |
| NOT VERIFIED | ۱ | — |
| BLOCKED | ۱۲ | — |
| SUPERSEDED | ۳ | — |
| NOT APPLICABLE | ۱ | — |
| **جمع** | **۱۱۰** | |

شمارش از `tools/matrix-count.js` (آخرین اجرای موفق build) و بازبینی `docs/MATRIX-STATUS-REVIEW.md`.
در این مرحله **هیچ ردیفی TESTED نشد و درصد عوض نشد**. سه اختلاف واقعی که ثبت شد: گارد محیط
(`M-07`)، پیام CSRF (`M-19`/`M-21`) و برچسب نمونه (`M-107`) — هر سه **بدون ارتقا** تا اجرا.

## ۹. موانع P0 تا P3

| اولویت | مانع | اثر | وابستگی |
|---|---|---|---|
| P0 | تنظیم‌نبودن `IRX_ENV` روی میزبان‌ها | سایت زنده بدون ذخیره یا Preview روی دادهٔ زنده | مجوز تنظیم میزبان |
| P0 | `DATABASE_URL_DEV` نامعتبر | Restore هرگز آزموده نمی‌شود | رشتهٔ Dev و شاخهٔ جدا |
| P0 | نوشتن کل جدول | Lost Update | Migration 001 |
| P1 | RBAC و `audit_event` | دسترسی و سابقه | Migration 001 |
| P1 | `outbox` پایدار | تکرار/گم‌شدن پیام | Migration 001 |
| P1 | اسناد در مخزن/raw.githack عمومی | افشا | تصمیم خصوصی‌سازی |
| P1 | نبود Build تازه برای تغییرها | ادعای بدون مدرک | یک Build |
| P2 | بدون متریک/صف/timeout | هنگ زیر بار | کد + تصمیم |
| P2 | Service/Representative/Cargo/Contract | قابلیت تجاری ناقص | Migration + RBAC |
| P3 | PWA، اعلان، Chatwoot | تجربه | تصمیم |

## ۱۰. نقشهٔ راه و وابستگی‌ها

| # | اقدام | چرا لازم است | پیش‌نیاز | اثبات موفقیت | Migration/هزینه؟ | مجوز؟ |
|---|---|---|---|---|---|---|
| ۱ | تنظیم `IRX_ENV=production` روی زنده و `preview` روی پیش‌نمایش | P0 اول | دسترسی میزبان | `health.env`/`sandboxed` درست | نه | **بله** |
| ۲ | یک Build کنترل‌شده | همهٔ آزمون‌های اخیر NOT RUN | گام ۱ | Exit 0 هفت آزمون | نه | **بله** |
| ۳ | تنظیم `DATABASE_URL_DEV` و آزمون A–F و Restore | Restore هرگز آزموده نشده | شاخهٔ Dev | `selftest/last` شش‌گانه | نه | **بله** |
| ۴ | تأیید و اجرای Migration 001→003 روی Dev | نوشتن ردیفی، `audit_event`، RBAC، outbox | گام ۳ | آزمون تصادم/۴۰۳/رویداد | Migration | **بله** |
| ۵ | RBAC و Audit در همان تغییر | مجوز و سابقه | گام ۴ | هر نقش ۴۰۳ + رویداد ماندگار | Migration | **بله** |
| ۶ | تصمیم خصوصی‌سازی و دو مخزن | اسناد عمومی | تصمیم | `curl` همه سطوح ۴۰۴ | نه | **بله** |
| ۷ | Service/Representative/Traffic/Contract | قابلیت تجاری | گام ۴ و ۵ | آزمون‌های A–W | Migration | **بله** |

## ۱۱. اقدامات انجام‌شده در این مرحله

| کار | شاهد |
|---|---|
| ممیزی وضعیت Git و ۴۷ فایل | `git status`، همین سند |
| ممیزی کد محیط و مسیرهای نوشتن | `server/store.js`، `server/backup.js`، همین سند |
| ثبت علت رد `DATABASE_URL_DEV` با پاسخ اندازه‌گیری‌شده | `/api/backup/status` |
| برنامهٔ آزمون Restore (اجرا نشده) | بند ۵٫۲ |
| اتصال گزارش‌های تازه به داشبورد (مسیر/دکمه/آزمون) | `server/index.js` (`DOCS`)، `irx-command.html` |
| هیچ قابلیت تجاری تازه | — |

## ۱۲. اقدامات انجام‌نشده و دلیل

| کار | دلیل |
|---|---|
| Build و همهٔ آزمون‌ها | shell/Node در این گفتگو نیست؛ انتشار ممنوع |
| Migration/Seed/Restore واقعی | مجوز جداگانه |
| تنظیم `IRX_ENV`/`DATABASE_URL_DEV` | تنظیم میزبان و Secret |
| خصوصی‌سازی مخزن و انتقال فایل | تغییر دسترسی |
| Commit/Push | ممنوع |

## ۱۳. مجوزهای موردنیاز برای مرحله بعد

1. تنظیم `IRX_ENV=production` روی میزبان زنده و `IRX_ENV=preview` روی پیش‌نمایش.
2. یک Build/انتشار کنترل‌شدهٔ آزمایشی برای اجرای هفت آزمون.
3. تنظیم `DATABASE_URL_DEV` (شاخهٔ جدا) و اجازهٔ آزمون A–F و Restore.
4. اجازهٔ اجرای Migration 001→003 روی Dev و سپس RBAC/`audit_event`.
5. تصمیم دربارهٔ `dev` بودن یا نبودن محیط سوم و بازنویسی `ENVIRONMENT-SEPARATION.md`.
6. تصمیم دربارهٔ خصوصی‌سازی مخزن/دو مخزن.


## ۱۴. دسترسی به این گزارش از داشبورد

| جزء | جای آن |
|---|---|
| مسیر خواندن | `server/index.js` → `"/api/recovery": "CONTROLLED-RECOVERY-AUDIT.md"` |
| دکمه | `irx-command.html` → «گزارش تثبیت و بازیابی» / «Recovery audit» |
| گارد | بدون نشست ۴۰۱؛ با نشست و بدون `x-irx-csrf` ۴۰۳؛ با هر دو ۲۰۰ |
| آزمون | `tools/http-test.js` — «the recovery report is refused without a session» و «the owner reads the recovery report» |

این سند در `_site` نیست و فقط از مسیر سرور با نشست مدیر خوانده می‌شود. **وضعیت: NOT VERIFIED تا اجرا.**
