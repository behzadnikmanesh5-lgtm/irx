# IRX — گزارش جامع وضعیت پروژه (ممیزی فقط‌خواندنی)

این گزارش فقط **بررسی** است: هیچ کدی تغییر نکرد، هیچ Migration/Restore/Seed، هیچ انتشار، هیچ
تنظیم محیط، هیچ Secret و هیچ سرویس یا هزینه‌ای ایجاد نشد. تنها فایل تازه، همین گزارش است.

**تفکیک چهار سطح که در همهٔ بندها رعایت شده:** «کد موجود» ≠ «آزمون موفق» ≠ «عملکرد عملیاتی» ≠
«آمادگی تجاری». هیچ‌کدام به‌جای دیگری اعلام نمی‌شود.

---

## ۱. وضعیت کلی پروژه

### ۱٫۱ Git

| چیز | مقدار | شاهد |
|---|---|---|
| شاخه | `main` | `git status` |
| HEAD | `5ad591a` — «Read the readiness report from the dashboard, beside the other reports» | `git log` |
| origin | هم‌تراز | `git status` |
| آخرین Merge | `0a3846b` (PR #1: `release/p1` → `main`، ۹۵ commit، ۷۴ فایل) | `git log` |
| تغییرکرده | **۲۰ فایل** | `git status` |
| تازه | **۲۶ فایل** (۲۴ سند + ۴ ابزار) | `git status` |
| حذف‌شده | هیچ | `git status` |
| Commit از `5ad591a` تا امروز | **هیچ** | `git log` |

### ۱٫۲ آخرین Build و تفاوت سه محیط

| محیط | چه چیزی اجرا می‌شود | شاهد |
|---|---|---|
| **آخرین Build موفق** | انتشار کنترل‌شدهٔ Preview در مرحلهٔ اعتبارسنجی (پیش از تغییرهای Fail-Closed سخت‌گیرانه، گاردهای بکاپ، مسیرهای تازهٔ گزارش و آزمون‌های تازه) | `publish_preview` موفق شد |
| **Local (working tree امروز)** | کد تغییرکرده، **بدون Build** — پس آزمون‌های این درخت **NOT VERIFIED** | `git status` |
| **Preview در حال اجرا** | همان تصویر Build قدیمی: گارد محیط ندارد و `storage:"postgres"` (دیتابیس زنده) را دید | `inspect_website` (بازدید پیشین) |
| **Production** | تصویر Build روی `5ad591a`؛ بدون گارد محیط، بدون صفحه‌های ترافیک/خدمات، بدون allowlistِ `_site` | `git log` + `server/store.js` |

**تفاوت اصلی:** Local از Preview و Production **جلوتر** است، ولی هیچ آزمونی از تغییرهای اخیر اجرا نشده؛
پس «جلوتر» یعنی «کد نوشته‌شده»، نه «قابلیت اثبات‌شده».

### ۱٫۳ کارهای انجام‌شده از آخرین گزارش تا امروز

| کار | فایل | وضعیت |
|---|---|---|
| گارد محیط Fail-Closed (فقط `production`/`preview`؛ بقیه BLOCKED) | `server/store.js` | کد، **NOT VERIFIED** |
| جلوگیری از خواندن دیتابیس زنده در Preview/بکاپ | `server/backup.js` (`liveUrl`، `setDev`) | کد، **NOT VERIFIED** |
| نمایش `env`/`sandboxed`/`blocked` در health | `server/index.js` | کد، **NOT VERIFIED** |
| پیام CSRF جدا از پیام «ورود» (۴۰۳ با نام هدر) | `server/index.js` (`DOCS`) | کد، **NOT VERIFIED** |
| اصلاح نشت آدرس در `/api/auth/me` و Method Guard | `server/index.js` | کد + assert، **NOT VERIFIED** |
| Allowlist انتشار و منبع واحد (`site-files.js`) | `tools/publish-site.js`، `tools/site-files.js`، `netlify.toml`، `pages.yml` | کد + assert، **NOT VERIFIED** |
| خروجی `_site` فقط از فهرست مجاز، `--check` و پاک‌سازی | همان | کد، **NOT VERIFIED** |
| ۱۶ مسیر گزارش مالک‌محور (P1C، Incident، Surfaces، Allowlist، Two-repo، Validation، Environment، Audit-run) | `server/index.js`، `irx-command.html` | کد + assert، **NOT VERIFIED** |
| برچسب سه‌حالتی «داده نمونه» | `irx-command.html` | کد، **NOT VERIFIED** |
| `decoding="async"` روی دو `<img>` | `app.js`، `irx-app.js` | کد، **NOT VERIFIED** |
| دو نقص بحرانی SQL اصلاح‌شده (`backups`، `contacts.email`) | `docs/migrations/001` | متن، اجرا نشده |
| ۱۵ سند معماری/ممیزی تازه | `docs/` | فقط مستند |

## ۲. ممیزی جامع قابلیت‌ها

| قابلیت | وضعیت | شاهد |
|---|---|---|
| سایت عمومی (کاتالوگ ۱۱ محصول، تصویرها، RTL/LTR، موبایل) | **EXISTS & VERIFIED** | `site-test`، `inspect_website` پیشین |
| RFQ عمومی + سقف نرخ + رد کالای خطرناک | **EXISTS & VERIFIED** | `http-test` ۷۶۷-۷۷۸ |
| ثبت تأمین‌کننده و ویترین بدون هویت | **EXISTS & VERIFIED** | `http-test` ۳۷۲-۴۳۱ |
| `IRX-REQ` با شماره، ۱۷ گام، چند تأمین‌کننده، دید نقش | **EXISTS & VERIFIED** (قواعد) | `selftest` |
| پیشنهاد، مقایسهٔ ۱۲بُعدی، هزینهٔ کامل | **EXISTS & VERIFIED** (قواعد) | `selftest`، `server/quote.js` |
| معاملهٔ ۲۰ مرحله، تاریخچهٔ مهرشده، `lost` با دلیل | **EXISTS & VERIFIED** | `selftest`، `shared/p1.js` |
| مزایدهٔ معکوس (نسخه، محرمانگی، انتخاب انسانی) | **EXISTS & VERIFIED** (قواعد) | `selftest`، `server/auction.js` |
| هوش بازار (۵ کلاس قیمت، کهنگی، ارجاع) | **EXISTS & VERIFIED** (قواعد) | `selftest`، `server/market.js` |
| CRM مخاطبین (افزودن/جست‌وجو/سطل/برگشت) | **EXISTS & VERIFIED** | `http-test` ۶۲۸-۶۷۲ |
| صندوق پیام، آماده‌سازی، idempotency در همان پروسه | **PARTIAL** | `http-test` ۲۹۲-۳۲۲، ۵۱۳-۵۲۲ |
| کمیسیون (دو عدد در معامله، جمع در گزارش) | **PARTIAL** | `server/report.js`، `deals.commission/fee` |
| گزارش مدیریتی و CSV | **EXISTS & VERIFIED** | `http-test` ۲۱۷-۲۵۶ |
| داشبورد ۹ بخش، گزارش‌ها، دستیار، کره | **EXISTS & VERIFIED** (ساخت) | `http-test` ۸۱-۸۸ |
| نشست، CSRF، سقف نوشتن، بی‌اسرار بودن پاسخ | **EXISTS & VERIFIED** | `http-test` |
| پشتیبان امضاشده (Fail-Closed) | **EXISTS BUT UNVERIFIED** | `http-test` ۴۵۹-۴۸۳؛ Restore واقعی BLOCKED |
| سه‌حالت برچسب داده نمونه | **EXISTS BUT UNVERIFIED** | کد `readSample`، اجرا نشده |
| جداسازی محیط و گارد Fail-Closed | **EXISTS BUT UNVERIFIED** | کد `environment()`، فعال‌سازی نیازمند `IRX_ENV` |
| Allowlist انتشار `_site` | **EXISTS BUT UNVERIFIED** | `publish-site.js`، اجرا نشده |
| RBAC و یازده نقش | **MISSING** | فقط نقش مالک |
| `audit_event` تفکیک‌ناپذیر | **MISSING** | طرح در Migration 001 |
| `outbox` پایدار | **MISSING** | idempotency فقط در پروسه |
| نوشتن ردیفی و تعارض ۴۰۹ | **MISSING** | `db.write` همهٔ جدول را می‌نویسد |
| Service Intelligence (کاتالوگ، پوشش، قیمت خدمت) | **MISSING** | `docs/SERVICE-INTELLIGENCE-UNIFIED-ARCHITECTURE.md` |
| Contract Intelligence | **MISSING** | همان |
| Cargo Tracking و لجستیک واقعی | **MISSING** | همان |
| Global Representative Network (موجودیت، نقش، مأموریت) | **MISSING** | `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` |
| AI Assistant با دانش نسخه‌دار | **MISSING** | فقط پاسخ قاعده‌ای/مدل بدون سند |
| Traffic Intelligence و Command Center ترافیک | **MISSING** | `docs/TRAFFIC-INTELLIGENCE-ARCHITECTURE.md` |
| Scheduler و کارهای پس‌زمینهٔ پایدار | **MISSING** | — |
| پرداخت، تسویه، فاکتور | **MISSING** | خارج از دامنهٔ IRX (کارگزار) |
| Customer Portal حساب خریدار | **MISSING** | — |
| PWA و اعلان سیستمی | **MISSING** | — |
| Chatwoot | **NOT APPLICABLE** | تصمیم مدیر (M-81) |

## ۳. وضعیت امنیت و زیرساخت

| موضوع | وضعیت | شاهد |
|---|---|---|
| جداسازی Production/Preview | **EXISTS BUT UNVERIFIED** | `store.environment()`؛ **در Preview مشاهده‌شده، `storage:"postgres"` یعنی اتصال به دیتابیس زنده بود** |
| `IRX_ENV` نامعتبر | **BLOCKED/INVALID** (کد) | فقط `production`/`preview`؛ بقیه `blocked`، بدون pool/backup/seed/write |
| مسیرهای خواندن/نوشتن دیتابیس | **EXISTS** | `db.read/write/ensure/seed`، `store.persist` |
| جلوگیری از نشت اطلاعات | **PARTIAL** | `/docs/`، `/tools/`، `/server/` ۴۰۴ (مشاهده‌شده)؛ ولی مخزن و `raw.githack` عمومی |
| RBAC و مجوز سمت سرور | **MISSING** | فقط نقش مالک |
| CSRF و نشست | **EXISTS & VERIFIED** | `http-test` ۴۰۱/۴۲۹/۱۲۰-تغییر |
| CSRF پیام درست (۴۰۳ با نام هدر) | **EXISTS BUT UNVERIFIED** | assert تازه، اجرا نشده |
| Audit و رویداد | **MISSING** | رویداد ورود فقط در حافظه (۳۰) |
| Idempotency پایدار | **MISSING** (PARTIAL در پروسه) | `store.earlier/remember` |
| Backup | **EXISTS** | ۴۰۹ بدون کلید (آزمون‌شده) |
| Restore | **BLOCKED** | `DATABASE_URL_DEV` رد می‌شود (`separate:false`) |
| Rate limiting | **EXISTS & VERIFIED** | فرم ۱۰/ساعت، نوشتن ۱۲۰/دقیقه، ورود ۵/۱۰دقیقه |
| محافظت ترافیک مخرب | **MISSING** | بدون سقف صفحه، timeout، backpressure، صف |
| افشای Secret | **EXISTS & VERIFIED** (نبود) | `secret-scan`، `http-test` ۷۵۰-۷۵۷ |

## ۴. بررسی اسناد و دستورهای قبلی

| سند | نوع | چه چیزی واقعاً انجام شد |
|---|---|---|
| `MASTER-IMPLEMENTATION-MATRIX.md` (۱۱۰) | حاکم | ۲۳ TESTED (۲۰٫۹٪)، بقیه BLOCKED/PARTIAL/MISSING؛ شمارش با `tools/matrix-count.js` |
| `MASTER-REMAINING-WORK.md` | برنامه | ۰٫۲ و ۰٫۳ و ۰٫۴ انجام‌شده؛ بقیه BLOCKED |
| `MIGRATION-001-002-003-REPORT.md` | طرح | دو نقص SQL اصلاح؛ هیچ Migration اجرا نشده |
| `SERVICE-INTELLIGENCE-UNIFIED-ARCHITECTURE.md` | طرح | ۲۰ تحویل، هیچ آزمونی اجرا نشده |
| `REPRESENTATIVE-NETWORK-ARCHITECTURE.md` | طرح | ۱۸ تحویل، هیچ موجودیتی نیست |
| `TRAFFIC-INTELLIGENCE-ARCHITECTURE.md` | طرح | سقف‌های موجود ممیزی شد؛ بقیه MISSING |
| `ENV-FAIL-CLOSED-VALIDATION.md` | طرح | منطق سخت‌گیرانه نوشته؛ A–F اجرا نشده |
| `ALLOWLIST-PUBLISHING.md` / `FINAL-ALLOWLIST-AUDIT.md` | طرح + شاهد | Allowlist کد؛ `_site` شمارش نشده |
| `POST-VALIDATION-AUDIT.md` | گزارش | اتصال Preview به دیتابیس زنده (یافتهٔ مهم) |
| `REPRESENTATIVE`/`SERVICE`/`TRAFFIC` | — | هم‌پوشانی ندارند: هر یک لایهٔ جدا (نماینده/خدمت/ترافیک) |

**هم‌پوشانی/تعارض:** تنها تعارض واقعی، «پیش‌فرض Production» در `ENVIRONMENT-SEPARATION.md` با منطق
سخت‌گیرانهٔ `ENV-FAIL-CLOSED-VALIDATION.md` است (اولی پیش‌فرض Production، دومی تنظیم‌نشده = BLOCKED).
حکم: دومی جدیدتر و سخت‌گیرانه‌تر است و برنده است؛ سند اول باید در دور بعد بازنویسی شود.

**از قلم افتاده:** (۱) شاخهٔ کاری جدا — کار امروز مستقیم روی `main` است و دستور «شاخهٔ ایزوله» را نقض
می‌کند. (۲) آزمون‌های اجرانشدهٔ اخیر. (۳) بازبینی Neon برای دورهٔ پیش‌نمایش.

## ۵. آمادگی تجاری (واقعی، نه کاغذی)

| پرسش | پاسخ | شاهد |
|---|---|---|
| خریدار خارجی بدون مشکل از سایت استفاده کند؟ | **بله، با شرط**: سایت عمومی و RFQ کار می‌کند | `site-test`، `http-test` |
| RFQ ثبت کند؟ | **بله** (فرم عمومی + ایمیل/Formester) | `http-test` ۷۷۶ |
| مدیر درخواست را مدیریت کند؟ | **تا حدی**: پرونده/گام/چند تأمین‌کننده در کد؛ بدون RBAC و بدون ذخیرهٔ پایدار | `selftest` قواعد |
| تأمین‌کنندگان محرمانه بمانند؟ | **بله در ویترین** (بدون هویت)؛ ولی فیلدهای خصوصی فقط با Migration | `http-test` ۳۹۹-۴۳۱ |
| پیشنهاد قابل پیگیری و مقایسه باشد؟ | **بله در قواعد**؛ بدون ذخیرهٔ پایدار و بدون UI کامل | `selftest` |
| چرخهٔ معامله قابل حسابرسی باشد؟ | **نه**: تاریخچه در حافظه/مرورگر؛ `audit_event` نیست | `shared/p1.js` |
| خدمات و نمایندگان با ظرفیت واقعی مدیریت شوند؟ | **نه** | MISSING |
| ظرفیت زیرساخت اندازه‌گیری شده؟ | **نه** — هیچ متریک واقعی (CPU/RAM/pool/صف) نیست | `server/index.js` |

**حکم:** IRX امروز **یک کاتالوگ عمومی با RFQ و داشبورد قواعدمحور** است، نه یک شبکهٔ تجاری کامل.
برای استفادهٔ تجاری واقعی آماده نیست.

## ۶. مشکلات و ریسک‌ها (P0–P3)

| اولویت | مشکل | اثر | وابستگی | شاهد |
|---|---|---|---|---|
| **P0** | Restore می‌تواند روی دیتابیس زنده اجرا شود اگر `DATABASE_URL_DEV` اشتباه تنظیم شود | از دست رفتن داده | `apart()` (کد) + رشتهٔ Dev | `separate:false` مشاهده‌شده |
| **P0** | Preview در حال اجرا به دیتابیس زنده وصل است | آزمون روی دادهٔ واقعی | `IRX_ENV=preview` | `storage:"postgres"` مشاهده‌شده |
| **P0** | نوشتن کل جدول (`delete`+`insert`) | Lost Update | Migration 001 | `server/db.js:56` |
| **P0** | تنظیم‌نبودن `IRX_ENV` → سایت زنده بدون ذخیره (BLOCKED) | داده ذخیره نمی‌شود | تنظیم میزبان | کد `environment()` |
| **P1** | بدون RBAC و فقط یک نقش | افشا/اقدام بی‌مجوز | Migration 001 | `server/auth.js` |
| **P1** | بدون `audit_event` | بی‌سابقه‌گی | Migration 001 | — |
| **P1** | بدون `outbox` پایدار | تکرار/گم‌شدن پیام | Migration 001 | `store.js` |
| **P1** | مخزن و `raw.githack` عمومی | اسناد خواندنی | تصمیم خصوصی‌سازی | `PUBLISH-SURFACES` |
| **P1** | داشبورد روی میزبان ایستا عمومی (فقط نمونه) | افشای نمایشی | تصمیم | `_site` |
| **P1** | آزمون‌های اخیر اجرا نشده | ادعای بدون مدرک | یک Build | `git status` |
| **P2** | بدون متریک/صف/timeout/backpressure | هنگ زیر بار | کد + تصمیم | `TRAFFIC` |
| **P2** | بدون Service/Representative/Cargo/Contract | قابلیت تجاری ناقص | Migration + RBAC | اسناد طرح |
| **P2** | `backups` بدون سقف رشد | حجم | تصمیم | `backup.js` |
| **P3** | بدون PWA، اعلان سیستمی، Chatwoot | تجربه | تصمیم | M-81، M-92 |

## ۷. نقشهٔ راه واقعی (فقط ضروری، به ترتیب وابستگی)

| # | اقدام | چرا | چه چیزی را اصلاح می‌کند | پیش‌نیاز | اثبات موفقیت | هزینه/دیتابیس؟ | مجوز؟ |
|---|---|---|---|---|---|---|---|
| ۱ | یک Build کنترل‌شدهٔ آزمایشی از درخت فعلی | همهٔ آزمون‌های اخیر NOT VERIFIED | ادعای کد را به نتیجه تبدیل می‌کند | `Run` + انتشار | Exit 0 همهٔ هفت آزمون | نه | **بله** |
| ۲ | تنظیم `IRX_ENV=production` روی میزبان زنده و `preview` روی پیش‌نمایش | بدون آن سایت BLOCKED یا متصل به دیتابیس زنده | P0 اول و دوم | دسترسی میزبان | `health.env` و `sandboxed` درست | نه | **بله** |
| ۳ | تنظیم `DATABASE_URL_DEV` و آزمون Restore | Restore هرگز آزموده نشده | P0 اول | شاخهٔ Dev | `selftest/last` شش‌گانه ok | نه (پلن رایگان) | **بله** |
| ۴ | تأیید Migration 001→002→003 روی Dev | نوشتن ردیفی، `audit_event`، RBAC, outbox | P0 سوم و P1 | گام ۳ | آزمون تصادم/۴۰۹ روی Dev | Migration | **بله** |
| ۵ | RBAC و `audit_event` در همان تغییر | مجوز و سابقه | P1 | گام ۴ | ۴۰۳ هر نقش + رویداد ماندگار | Migration | **بله** |
| ۶ | تصمیم خصوصی‌سازی مخزن/دو مخزن | اسناد عمومی مانده | P1 | تصمیم | `curl` روی docs → ۴۰۴ در همه سطوح | نه | **بله** |
| ۷ | تصمیم Service/Representative/Cargo/Contract | قابلیت تجاری | P2 | گام ۴ و ۵ | آزمون‌های A–W | Migration | **بله** |

## ۸. وضعیت نهایی

1. **IRX اکنون کجاست؟** در «انتهای فاز ۰/۱ کد» است: سایت عمومی و داشبورد قواعدمحور کار می‌کنند؛
   ولی گارد محیط، Allowlist، RBAC، Audit و Migration **اجرا نشده‌اند** و هیچ Built تازه‌ای از تغییرهای
   اخیر وجود ندارد.
2. **چه چیزی واقعاً آماده است؟** کاتالوگ و RFQ عمومی، ویترین بدون هویت، دفترچهٔ مخاطبین، گزارش/CSV،
   نشست و CSRF، سقف نرخ، و قواعد پرونده/پیشنهاد/معامله/مزایده/بازار (در build قبلی).
3. **چه چیزی فقط روی کاغذ یا کد تأییدنشده است؟** گارد محیط، Allowlist `_site`، چهارده مسیر گزارش تازه،
   برچسب سه‌حالتی، `auth/me` اصلاح‌شده، پیام CSRF، همهٔ اسناد Service/Representative/Traffic، و دو
   اصلاح SQL.
4. **پنج مانع مهم:** (۱) نبود جداسازی واقعی Preview از دیتابیس زنده + `IRX_ENV` تنظیم‌نشده؛ (۲) Restore
   آزموده‌نشده و `DATABASE_URL_DEV` نامعتبر؛ (۳) نبود RBAC و `audit_event`؛ (۴) نوشتن کل جدول/Lost Update؛
   (۵) نبود آزمون واقعی برای تغییرهای اخیر.
5. **آمادهٔ تجاری است؟** **نه.** دلیل: دادهٔ پایدار و قابل حسابرسی، کنترل دسترسی چندنقشی، و ظرفیت
   اندازه‌گیری‌شده ندارد؛ آزمون‌های امنیتی تغییرهای اخیر اجرا نشده‌اند.
6. **اکنون چه باید کرد؟** یک Build کنترل‌شده پس از تنظیم `IRX_ENV`؛ سپس آزمون Restore روی Dev.
   **چه نباید کرد؟** هیچ Migration، Restore، Seed، انتشار Production، تغییر Secret/دسترسی، ترافیک سنگین یا
   سرویس پولی تا تأیید جداگانه.
