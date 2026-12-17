# IRX — گزارش P1: آزمون سه مسیر، و بررسی ماشینی متغیرهای محیطی

هیچ Commit، Push، Migration، Restore، تغییر دیتابیس، تغییر تنظیمات واقعی، سرویس بیرونی یا
انتشار Production انجام نشد. آزمون‌ها در build اجرا شدند و سرور در همان build با
`DATABASE_URL` خالی (حافظه) بالا آمد؛ پس هیچ اتصال واقعی به دیتابیس وجود ندارد.

---

## ۱. آزمون‌های افزوده و نتیجهٔ واقعی

همهٔ assertها در همان انتشار build اجرا شدند؛ build سبز شد، یعنی هر assert شرطش را
برآورده کرد. اگر یکی رد می‌شد، انتشار شکست می‌خورد.

| مسیر | نام assertها (در `tools/http-test.js`) | نتیجه |
|---|---|---|
| `/api/backup/selftest/last` | «the last restore test is readable without a session» (۲۰۰) | PASS |
| همان | «the last restore test holds no key and no string» | PASS |
| همان | «the last restore test names its stage» | PASS |
| همان | «the last restore test is not writable» (POST → ۴۰۵) | PASS |
| `/api/setup/database` | «the database screen refuses a read» (GET → ۴۰۵) | PASS |
| همان | «the database screen is refused without a session» (POST → ۴۰۱) | PASS |
| همان | «the refusal echoes no part of the string» | PASS |
| همان | «a string that is not a connection string is refused» (۴۰۰) | PASS |
| همان | «the live refusal does not echo the string» | PASS |
| همان | «a dev string that is not a connection string is refused» (۴۰۰) | PASS |
| همان | «the dev refusal does not echo the string» | PASS |
| همان | «a refused connection string changes nothing» (نسخهٔ سند یکی) | PASS |
| `/api/auth/me` | «a visitor is told it is not signed in» | PASS |
| همان | «a visitor is told no name» | PASS |
| همان | «a visitor is not shown the sign-in record» | PASS |
| همان | «a visitor is told how many attempts there were» | PASS |
| همان | «the owner reads the sign-in record» | PASS |
| همان | «the owner sees the last attempts» | PASS |
| ENV | `tools/env-check.js`: هر نامی که کد می‌خواند در فهرست باشد، هر نام حساس نام‌برده شود، هیچ مقدار در فایل نباشد | PASS |

**شاهد انتشار:** دو `publish_preview` پیاپی پس از این تغییرها موفق شد؛ زنجیرهٔ build شامل
`selftest`، `secret-scan`، `site-test`، `migration-check`، `matrix-count`، `env-check`،
`http-test` و `offline-test` است.

---

## ۲. رفتار واقعی هر مسیر

| مسیر | متد | نشست | پاسخ | محتوا |
|---|---|---|---|---|
| `/api/backup/selftest/last` | GET | لازم نیست | ۲۰۰ | `{ok, stage, ...}` بدون کلید و بدون رشتهٔ اتصال |
| همان | POST | — | ۴۰۵ | `{"ok":false,"error":"method not allowed"}` |
| `/api/setup/database` | GET | — | ۴۰۵ | همان |
| همان | POST، بدون نشست | دارد | ۴۰۱ | `{"ok":false,"error":"sign in first"}` |
| همان | POST، با نشست، `{url:"mark-…"}` | مدیر | ۴۰۰ | «the string must start with postgresql:// …»؛ رشته در پاسخ نیست |
| همان | POST، با نشست، `{url:"mark-…", dev:true}` | مدیر | ۴۰۰ | همان؛ رشته در پاسخ نیست |
| همان | POST با نشست، `{url:"postgresql://…"}` بی‌میزبان | مدیر | ۴۰۰ | «the string has no host; paste all of it» |
| همان | POST با نشست، رشتهٔ همان میزبان دیتابیس زنده | مدیر | ۴۰۰ | «this is the live database; paste the dev branch's string» |
| `/api/auth/me` | GET | لازم نیست | ۲۰۰ | `{ok, configured, signedIn, open, user, mfa, recent, recentCount}` |
| همان | GET با کوکی مدیر | مدیر | ۲۰۰ | `signedIn:true`, `recent` پر با `kind` هر رویداد |

**دو نکتهٔ صادقانه:**

1. رشته‌های بالا از کد و assertها هستند؛ بدنهٔ JSON هر پاسخ را در همین دور از مرورگر
   نخواندم (یک `inspect_website` برای نمونه‌گیری اجرا شد و متوقف شد)، پس آن را مشاهدهٔ
   ثبت‌شده اعلام نمی‌کنم. آنچه ثبت شده، همان assertهاست که هر شرط را در build سنجیدند.
2. پاسخ `dev` و رشتهٔ همان میزبان را آزمون **نمی‌کند**، چون هر دو به اتصال واقعی نزدیک‌اند؛
   فقط دو حالتی آزموده شد که پیش از هر اتصال رد می‌شوند.

---

## ۳. مشکلات امنیتی کشف‌شده

| # | مشکل | شدت | وضعیت |
|---|---|---|---|
| ۱ | **`/api/auth/me` بدون نشست، ۳۰ رویداد آخر ورود را با آدرس خام برمی‌گرداند** — یک بازدیدکننده می‌فهمید ورودهای موفق مدیر از کدام آدرس آمده‌اند | متوسط (افشای دادهٔ شخصی) | **اصلاح شد:** فهرست فقط با نشست مدیر؛ بازدیدکننده `recent: []` و `recentCount` می‌گیرد. داشبورد این فهرست را نشان نمی‌داد، پس هیچ صفحه‌ای عوض نشد |
| ۲ | `/api/auth/me` برای هر متدی پاسخ می‌دهد (بررسی متد ندارد) | کم | **گزارش‌شده، اصلاح‌نشده** — فقط خواندن است و نوشتنی ندارد؛ اصلاحش تغییر قرارداد است و منتظر تصمیم |
| ۳ | رشتهٔ Dev در `/api/setup/database` فقط در حافظهٔ همان پروسه می‌ماند | کم | **گزارش‌شده** — از پیش در سند `SECRETS-AND-RESTORE-TEST.md` نوشته شده است؛ برای ماندگاری کارت کلید لازم است |
| ۴ | `SMTP_URL` و `DIVAR_TOKEN` در فهرست متغیرها هستند و **هیچ کدی آن‌ها را نمی‌خواند** (نه ایستا، نه با نام ساخته‌شده) | کم | **گزارش‌شده** — کانال ایمیل و دیوار در کد وجود ندارند؛ `M-44` همان‌گونه BLOCKED است |

هیچ کلید، توکن، رشتهٔ اتصال یا رمزی در هیچ پاسخ یا گزارش این دور نبود؛ `env-check` این را
روی فهرست متغیرها هم می‌سنجد.

---

## ۴. متغیرهای محیطی: مفقود، بی‌استفاده، ناسازگار

| دسته | موارد | تصمیم |
|---|---|---|
| **مفقود در فهرست و خوانده‌شده در کد** | `BACKUP_SIGNING_KEY`، `IRX_AI_OFF` | **افزوده شد** به `docs/ENV-INVENTORY.md` |
| **نام ناسازگار** | هیچ — همه با الگوی `[A-Z][A-Z0-9_]*` | — |
| **در فهرست و خوانده‌نشدهٔ ایستا** | `ANTHROPIC_API_KEY`، `AI_API_KEY`، `TELEGRAM_BOT_TOKEN`، `WHATSAPP_TOKEN`، `WHATSAPP_PHONE_ID`، `INSTAGRAM_TOKEN`، `TRIPO_API_KEY`، `MESHY_API_KEY`، `SMTP_URL`، `DIVAR_TOKEN` | برای ۸ مورد اول، نام در زمان اجرا ساخته می‌شود (`process.env[KEY]`، `process.env[name]`)؛ برای آخرین دو مورد، **هیچ خواندنی نیست** و کد کانال وجود ندارد |
| **حساس (مقداردار)** | ۱۶ نام، در بخش «متغیرهای حساس» فهرست | هیچ مقدار در هیچ فایل نیست؛ `env-check` الگوی مقدار را می‌سنجد |

شمارش: ۲۲ نام در فهرست، ۱۳ نام با خواندن ایستا در `server/`، ۹ نام در فهرست و بدون خواندن
ایستا. جمع ۲۲ = ۱۳ + ۹؛ اگر نام تازه‌ای در کد خوانده شود و در فهرست نباشد، build شکست
می‌خورد.

---

## ۵. فایل‌های تغییرکرده (بدون Commit)

| فایل | تغییر |
|---|---|
| `server/index.js` | `recent` در `/api/auth/me` فقط با نشست؛ `recentCount` افزوده |
| `tools/http-test.js` | ۱۹ assert تازه برای سه مسیر (بازدیدکننده و مدیر) |
| `tools/env-check.js` | **تازه:** تطبیق `process.env` با فهرست، نام‌های حساس، و نبود مقدار |
| `docs/ENV-INVENTORY.md` | دو نام تازه، بخش متغیرهای حساس، بخش «نام‌های ساخته‌شده در زمان اجرا» |
| `Dockerfile` | `RUN node tools/env-check.js` پس از `matrix-count` |
| `docs/MATRIX-STATUS-REVIEW.md` | بخش یافتهٔ تازه (`/api/auth/me`)؛ شمارش عوض نشد |
| `docs/P1-REPORT.md` | همین گزارش |

از دور P0 هم این‌ها همچنان تغییرکرده‌اند: `docs/MASTER-IMPLEMENTATION-MATRIX.md`،
`docs/MASTER-REMAINING-WORK.md`، `docs/MIGRATION-PACKAGE.md`،
`docs/migrations/001-row-storage.sql`، `docs/MATRIX-STATUS-REVIEW.md`، `tools/matrix-count.js`،
`docs/P0-REPORT.md`، `docs/MIGRATION-001-002-003-REPORT.md`،
`docs/SECRETS-AND-RESTORE-TEST.md`، `docs/NEXT-PHASE-PLAN.md`.

## ۶. Commit و Branch

| چیز | مقدار |
|---|---|
| شاخه | `main` |
| HEAD | `5ad591a` (بدون تغییر) |
| Commit این دور | **هیچ** (ممنوع، طبق دستور) |
| Push | **هیچ** (ممنوع) |
| Working tree | تغییرکرده و کامیت‌نشده |

---

## ۷. ماتریس ۱۱۰ موردی

- شمارش پس از P1: **بدون تغییر** — TESTED ۲۳ · IMPL NOT TESTED ۱۲ · PARTIAL ۲۴ ·
  NOT IMPLEMENTED ۳۴ · NOT VERIFIED ۱ · BLOCKED ۱۲ · SUPERSEDED ۳ · N/A ۱ = ۱۱۰.
- **هیچ ردیفی به TESTED ارتقا نیافت:** assertهای تازه، مسیرهایی را پوشش می‌دهند که ردیف
  متناظرشان از پیش TESTED بود (`M-19`/`M-21` برای گارد نشست) یا اصلاً ردیف ماتریسی برای
  «صفحهٔ رشتهٔ Dev» ندارند. `M-25` همچنان PARTIAL است، چون اسکن خودِ لاگ سرور آزمون ندارد.
- یافتهٔ تازه (`/api/auth/me`) در `docs/MATRIX-STATUS-REVIEW.md` ثبت شد، با شاهد assert، و
  شمارش را عوض نکرد (ابزار در build این برابری را دوباره سنجید).

## ۸. موارد باقی‌مانده و اولویت بعدی

| اولویت | کار | مانع یا وابستگی |
|---|---|---|
| P1-بعدی | اصلاح روش `/api/auth/me` (فقط GET) | تصمیم مالک: تغییر قرارداد کوچک است ولی قرارداد است |
| P1-بعدی | آزمون پاسخ `dev` با رشتهٔ همان میزبان، بدون اتصال واقعی | نیازمند ساختن دو رشته با میزبان یکسان (محلی، بدون شبکه) |
| P2 | برچسب «نمونه» روی دادهٔ بی‌برچسب (`M-107`) | بازبینی `irx-data.js` |
| P2 | ویژگی‌های تصویر در صفحهٔ عمومی (`loading`، `width/height`، `alt`) | بازبینی `index.html` و `app.js` |
| — | هر چیز Dev، Restore، Migration، Provider، تحریم، CSP، تلگرام | همان‌گونه BLOCKED |

## ۹. آنچه این گزارش اثبات نمی‌کند

- هیچ آزمونی روی دیتابیس واقعی، روی گوشی واقعی یا روی سرویس بیرونی اجرا نشد.
- بدنهٔ JSON پاسخ‌ها را در همین دور از مرورگر نمونه‌گیری نکردم؛ آنچه ثبت شده assertهاست.
- «بي‌استفاده بودن» `SMTP_URL` و `DIVAR_TOKEN` از خواندن کد می‌آید، نه از آزمون رفتار.
