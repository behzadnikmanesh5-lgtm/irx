# IRX — گزارش نهایی: معماری سفیدفهرستی انتشار، امنیت داشبورد و آمادگی تصمیم انتشار

این سند گزارش واحد و پایانی این مرحله است. **هیچ Commit، Push، تغییر دسترسی مخزن، انتقال
فایل، Migration، Restore، تغییر دیتابیس، Preview Deploy یا Production Deploy انجام نشد** —
همه ممنوع بودند.

**مرز اجرایی که باید پیش از هر چیز روشن باشد:** این گفتگو **هیچ shell و هیچ Node‌ای** در اختیار
من نمی‌گذارد. تنها محیط‌هایی که Node دارند، Build پیش‌نمایش و GitHub Actions هستند و هر دو نیازمند
انتشار یا Push‌اند که شما ممنوع کرده‌اید. پس هر آزمونی که در بندهای زیر «اجرا» خواسته شده،
**BLOCKED** است و نتیجه‌اش **NOT VERIFIED** می‌ماند؛ فرمان دقیقش آمده تا با یک انتشار کنترل‌شده
اجرا شود. هیچ PASSی بر پایهٔ خواندن متن اعلام نمی‌شود.

---

## ۱. شاخه، Commit مبنا و وضعیت Git

| چیز | مقدار |
|---|---|
| شاخه | `main` |
| HEAD | `5ad591a` — «Read the readiness report from the dashboard, beside the other reports» |
| هم‌ترازی | هم‌تراز با `origin/main` به‌اندازهٔ آخرین fetch |
| تغییرکرده | ۱۷ فایل |
| تازه | ۱۸ فایل |
| حذف‌شده | هیچ |
| Commit این مرحله | هیچ (ممنوع) |

## ۲. فهرست فایل‌ها

### تغییرکرده (۱۷)

`app.js`، `irx-app.js`، `irx-command.html`، `server/index.js`، `tools/http-test.js`،
`tools/pages.js`، `tools/selftest.js`، `netlify.toml`، `.github/workflows/pages.yml`،
`Dockerfile`، `.gitignore`، `README.md`، `docs/ENV-INVENTORY.md`،
`docs/MASTER-IMPLEMENTATION-MATRIX.md`، `docs/MASTER-REMAINING-WORK.md`،
`docs/MIGRATION-PACKAGE.md`، `docs/migrations/001-row-storage.sql`.

### تازه (۱۸)

`tools/site-files.js`، `tools/publish-site.js`، `tools/env-check.js`، `tools/matrix-count.js`،
`docs/ALLOWLIST-PUBLISHING.md`، `docs/DOCS-ACCESS-HARDENING.md`، `docs/MATRIX-STATUS-REVIEW.md`،
`docs/MIGRATION-001-002-003-REPORT.md`، `docs/NEXT-PHASE-PLAN.md`، `docs/P0-REPORT.md`،
`docs/P1-REPORT.md`، `docs/P1B-REPORT.md`، `docs/P1C-REPORT.md`،
`docs/PREVIEW-INCIDENT-REPORT.md`، `docs/PUBLISH-SURFACES-AND-REPO-PRIVACY.md`،
`docs/SECRETS-AND-RESTORE-TEST.md`، `docs/TWO-REPO-ARCHITECTURE.md`، همین گزارش.

## ۳. اصلاحات انجام‌شده در این مرحله

| # | کار | فایل |
|---|---|---|
| ۱ | **منبع واحد Allowlist** | `tools/site-files.js` (تازه): فایل‌ها، پوشه‌ها، خروجی‌های build، بخش‌های ممنوع، فایل‌های لازم، نام پوشهٔ خروجی و فرمان |
| ۲ | ساخت خروجی از همان منبع، از صفر، با اثبات و پاک‌سازی در `--check` | `tools/publish-site.js` |
| ۳ | هر دو میزبان از همان فرمان و همان پوشه | `netlify.toml` (`publish = "_site"`, `command = "node tools/publish-site.js"`)، `.github/workflows/pages.yml` |
| ۴ | آزمون برابری دو میزبان با منبع واحد (به‌جای فهرست مستقل) | `tools/selftest.js` |
| ۵ | `pages.js` با مسیر خروجی قابل تعیین (`IRX_OUT`) | `tools/pages.js` |
| ۶ | `_site/` در `.gitignore` | `.gitignore` |
| ۷ | مستندسازی دستورهای تازه در README | `README.md` |

## ۴. معماری نهایی Allowlist و هماهنگی دو میزبان

```
tools/site-files.js  ←  تنها منبع
   ├── tools/publish-site.js   (می‌سازد، می‌سنجد، پاک می‌کند)
   ├── netlify.toml            (publish / command — با همان نام‌ها)
   ├── .github/workflows/pages.yml (run / path — با همان نام‌ها)
   └── tools/selftest.js       (برابری هر دو با همان ماژول)
```

- خروجی هر بار **از صفر** ساخته می‌شود (`fs.rmSync(OUT, …)` پیش از ساخت)، پس فایل باقی‌ماندهٔ
  Build قبلی منتشر نمی‌شود.
- `--check` می‌سازد، اثبات می‌کند و **پاک می‌کند**؛ اثر جانبی دائمی ندارد.
- اثبات: هر مسیر `_site` بخش‌به‌بخش سنجیده می‌شود؛ سند، ابزار، سرور، `.github`، `.env`،
  `node_modules` یا هر فایل پنهان/`.md` = شکست.
- قواعد ۴۰۴ با `force = true` و پوشه‌های بدون اسلش، **لایهٔ دوم** هستند، نه اول.

## ۵. فهرست `_site` — انتظار در برابر مشاهده

**مشاهده‌نشده:** Build اجرا نشد، پس هیچ فهرستی از `_site` دیده نشد. آنچه می‌آید **محاسبه از
فهرست مجاز** است، نه نتیجهٔ اجرا.

| گروه | تعداد | نام‌ها |
|---|---|---|
| فایل‌های سایت | ۷ | `index.html`، `irx.html`، `irx-command.html`، `irx-data.js`، `app.js`، `content.js`، `styles.css` |
| تصویرها | ۲۰ | `barberry`، `ceramic`، `copper`، `dates`، `earth-globe`، `earth-map`، `handshake`، `hero-ship`، `kilim`، `pistachio-close`، `pistachio`، `refinery`، `robot`، `rosewater`، `rug`، `saffron-threads`، `saffron`، `ship-model`، `ship`، `world-night` (`.jpg`) |
| کتابخانهٔ سه‌بعدی | ۱ | `vendor/three.min.js` |
| قواعد مشترک | ۱ | `shared/p1.js` |
| صفحه‌های محصول | ۱۲ | `products/index.html` + ۱۱ صفحهٔ محصول (از `content.js`) |
| ساختهٔ سئو | ۲ | `sitemap.xml`، `robots.txt` |
| **جمع** | **۴۳** | |

## ۶. ممنوع‌ها و بررسی نبودشان

| ممنوع | در Allowlist | در سرور | در Netlify | بررسی‌شده؟ |
|---|---|---|---|---|
| `docs/` | نیست (`FORBIDDEN`) | ۴۰۴ (`HIDDEN` + نبود `.md`) | ۴۰۴ + `force` | متن بله، اجرا نه |
| `tools/` | نیست | ۴۰۴ | ۴۰۴ | متن بله، اجرا نه |
| `server/` | نیست | ۴۰۴ | ۴۰۴ | متن بله، اجرا نه |
| `.github/` | نیست | ۴۰۴ | ۴۰۴ | متن بله، اجرا نه |
| `Dockerfile`، `package.json` | نیستند | ۴۰۴ | ۴۰۴ | متن بله، اجرا نه |
| فایل پنهان / `.md` | گارد در build | ۴۰۴ | ۴۰۴ | متن بله، اجرا نه |

## ۷. فرمان‌ها، آزمون‌ها، Exit Code و شواهد

**هیچ‌کدام اجرا نشد. علت: بدون shell/Node در این گفتگو، و انتشار/ Push ممنوع.** فرمان‌هایی که
باید اجرا شوند و آنچه هر کدام باید بگوید:

| # | فرمان | انتظار | وضعیت |
|---|---|---|---|
| ۱ | `node tools/publish-site.js --check` | exit 0، خط «… publish site: ۴۳ files, no document, no tool and no server file (checked and removed)» | **BLOCKED** |
| ۲ | `node tools/publish-site.js` | exit 0، ساخت `_site` | **BLOCKED** |
| ۳ | `find _site -type f \| wc -l` | ۴۳ | **BLOCKED** |
| ۴ | `find _site -type f \| sort` | همان فهرست بند ۵ | **BLOCKED** |
| ۵ | `node tools/selftest.js` | exit 0، شامل ۱۰ assert تازهٔ Allowlist | **BLOCKED** |
| ۶ | `node tools/http-test.js` | exit 0، شامل ۱۹×۲ assert مسیر ممنوع | **BLOCKED** |
| ۷ | `node tools/site-test.js` | exit 0 | **BLOCKED** |
| ۸ | `node tools/migration-check.js` | exit 0 | **BLOCKED** |
| ۹ | `node tools/env-check.js` | exit 0 | **BLOCKED** |
| ۱۰ | `node tools/secret-scan.js` | exit 0 | **BLOCKED** |
| ۱۱ | آزمون واقعی Netlify: `curl -I https://<name>.netlify.app/docs/BACKUP.md` | ۴۰۴ | **BLOCKED** (no deploy) |
| ۱۲ | آزمون واقعی Pages: `curl -I https://<user>.github.io/irx/docs/BACKUP.md` | ۴۰۴ | **BLOCKED** |

Build موفق هم امنیت را اثبات نمی‌کند؛ فقط نشان می‌دهد شرط‌های نوشته‌شده برآورده شده‌اند.

## ۸. ممیزی امنیت داشبورد و APIها

### ۸٫۱ هیچ راز در فایل‌های عمومی

جست‌وجوی `sk-ant-`، `sk-` بلند، `npg_`، `postgres://`، `postgresql://`، `api_key=` و
`secret=` در همهٔ `html`/`js`/`css` → **هیچ تطابقی**. `content.js` هم هیچ کلیدی ندارد.

### ۸٫۲ کنترل سمت سرور برای هر مسیر داشبورد

| مسیر | مصرف‌کننده در داشبورد | کنترل سرور | شاهد |
|---|---|---|---|
| `/api/state` | `irx-command.html:1144` | نشست | `server/index.js:607-618` + assert ۹۴ |
| `/api/system` | `:1120`، `:2478` | `authorized` + CSRF | assert ۹۹، ۱۸۴ |
| `/api/action` | `:949`، `:978`، `:1078`، `:4173` | `authorized` + `sameOrigin` | `:926-932` + assert ۱۳۲ |
| `/api/messages` | `:2512` | نشست | `:736-741` + assert ۹۰ |
| `/api/message` | `:4064` | نشست + CSRF + قاعدهٔ کالای خطرناک | assert ۲۹۷، ۳۰۵ |
| `/api/translate` | `:4049` | نشست | `:696-706` + assert ۱۱۸ |
| `/api/assistant` | `:3587` | نشست | `:662` + assert ۱۲۵ |
| `/api/report` | `:3920` | `authorized` | `:798-804` + assert ۲۱۷ |
| `/api/backup` | `:3898` | نشست + کلید امضا (Fail-Closed) | assert ۴۵۴، ۴۵۹ |
| `/api/backup/selftest` | `:3870` | `authorized` | assert ۴۷۳ |
| `/api/backup/status` | `:3940` | عمومی، ولی بدون میزبان/رشته | assert ۱۰۷ |
| `/api/setup/database` | `:3806`، `:3962` | نشست | assert ۱۵۶ |
| `/api/restore` | `:3690` | `apart()` + نشست | assert ۴۸۱ |
| `/api/plan|audit|security|cyber|gap|migration|readiness|p1c|incident|surfaces` | کارت گزارش‌ها | نشست (`DOCS`) | `:1148-1156` + assertها |
| `/api/auth/me` | `:4242` | عمومیِ فقط‑خواندن؛ فهرست رویدادها فقط با نشست | `:511-528` + assertهای P1 |
| `/api/health` | `:1176`، `:3026`، `:3038` | عمومی (وضعیت) | — |
| `/api/public/*` | فرم عمومی | عمومی با سقف نرخ + رد کالای خطرناک | assert ۳۶۴، ۷۶۷ |

### ۸٫۳ پنهان‌کردن رابط، کنترل دسترسی نیست

- صفحه‌های مدیر سمت سرور بسته‌اند: `OWNER_PAGES` و ۴۰۱ (`:43`، assertهای ۸۱-۸۸، ۲۸۴-۲۸۸).
- هر دکمهٔ مدیریتی داشبورد به مسیرِ **گارددار** می‌زند (جدول ۸٫۲)؛ دکمه‌ای نیست که بدون گارد
  کار کند. تنها «پنهان‌کردن» در داشبورد، دیده‌شدن نشان‌ها و بخش‌هاست، نه مجوز.

### ۸٫۴ کش و خطا

`sendJSON` همیشه `cache-control: no-store` می‌گذارد (`server/index.js:151`)، پس پاسخ‌های حساس
کش نمی‌شوند. خطاها متن کوتاه و بدون راز برمی‌گردانند (`:403`، `:469`).

### ۸٫۵ یک نکتهٔ باقی‌مانده

داشبورد روی **میزبان ایستا** (`_site`) عمومی است، چون آن‌جا کد سرور وجود ندارد. داده‌اش امروز
فقط نمونهٔ `irx-data.js` است و هیچ کلیدی در آن نیست، پس افشای راز ندارد؛ ولی «عملیات مدیریتی
بدون مجوز» هم ممکن نیست، چون نوشتن فقط با API گارددار است و آن‌جا API نیست. تصمیم دربارهٔ
عمومی‌بودن خودِ صفحه (بند ۱۴) با شماست.

## ۹. فایل‌های بلااستفاده و `irx-board.html`

| فایل | مرجع فعال | حکم |
|---|---|---|
| `irx-board.html` | `/irx-board.html` در `OWNER_PAGES` (۴۰۱) و `vendor/three.min.js:589`؛ هیچ لینکی از صفحه‌های عمومی به آن نیست | **بیرون از `_site` درست است**؛ از مسیر سرور با نشست خوانده می‌شود. افزودنش به Allowlist ضرورت اثبات‌شده ندارد |
| `irx.js`، `irx.css`، `irx-app.js`، `irx-shell.js`، `irx-labels.js` | هیچ ارجاع HTML/CSS/JS/build؛ `docs/STATUS.md:82` آن‌ها را «خوابیده» می‌نامد | استفاده نمی‌شوند؛ **حذف نشدند** (حذف بدون تأیید ممنوع) |
| `irx-db.html` | `/irx-db.html` در `OWNER_PAGES` | صفحهٔ مدیر، فقط با نشست؛ بیرون از `_site` درست است |
| `test.html` | هیچ ارجاعی؛ صفحهٔ آزمایشی، عمومی از سرور | بی‌خطر است (هیچ راز و هیچ عملیاتی ندارد)؛ در `_site` نیست |

## ۱۰. طرح دو مخزن

کامل در `docs/TWO-REPO-ARCHITECTURE.md`: مرز «سایت + داشبورد» در `irx-site` و «سرور + اسناد +
ابزار» در `irx`؛ سه فایل مشترک (`content.js`، `irx-data.js`، `shared/p1.js`)؛ Build و انتشار هر
مخزن؛ Secretها فقط در کارت‌های کلید؛ مهار انتشار تصادفی؛ و برنامهٔ انتقال پنج‌گامی با Rollback.
هیچ مخزنی ساخته، هیچ فایلی منتقل و هیچ دسترسی‌ای تغییر نکرده است.

## ۱۱. تطبیق با ماتریس ۱۱۰ موردی

| ردیف | وضعیت پیشین | این مرحله | چرا |
|---|---|---|---|
| M-23، M-24 | TESTED | **TESTED (بدون تغییر)** | assertهای تازه دامنهٔ آزمون را گسترده‌تر می‌کنند، ولی اجرا نشده‌اند |
| M-101 | TESTED | بدون تغییر | Allowlist آزمون‌پذیر شد، ولی اجرا نشد |
| M-102 | BLOCKED | BLOCKED | انتشار واقعی انجام نشد |
| M-107 | PARTIAL | PARTIAL | نمایش نشان آزموده نشده |
| M-25 | PARTIAL | PARTIAL | اسکن لاگ همچنان نیست |

شمارش **بدون تغییر** و همان آخرین عدد تأییدشدهٔ ابزار: TESTED ۲۳ · IMPL NOT TESTED ۱۲ ·
PARTIAL ۲۴ · NOT IMPLEMENTED ۳۴ · NOT VERIFIED ۱ · BLOCKED ۱۲ · SUPERSEDED ۳ · N/A ۱ = ۱۱۰
(۲۰٫۹٪). این عدد در build بعدی با `tools/matrix-count.js` دوباره سنجیده می‌شود.

**شکاف تازه‌ای که این مرحله اثبات کرد (برای ثبت در ماتریس، بدون تغییر وضعیت):** تا پیش از این،
اسناد روی میزبان ایستا **عمومی** بودند؛ اکنون با Allowlist بسته شده‌اند، ولی تا اجرای یک انتشار
واقعی، این شکاف «اصلاح‌شده ولی آزمون‌نشده» است، نه TESTED.

## ۱۲. موارد BLOCKED و دلیل دقیق

| مورد | دلیل دقیق |
|---|---|
| اجرای `publish-site.js` و کل زنجیرهٔ build | این گفتگو shell/Node ندارد؛ Build پیش‌نمایش و Actions هر دو به انتشار/Push نیاز دارند (ممنوع) |
| آزمون واقعی Netlify و Pages | هیچ deployی انجام نشد |
| تست قاعده‌های `force` روی سرویس | همان |
| Dev، Restore، Migrations ۰۰۱–۰۰۳ | تأیید و تنظیمات شما |
| Providerها، منبع تحریم، CSP، تلگرام | تصمیم و کلید شما |
| خصوصی‌سازی مخزن و انتقال دو مخزن | تصمیم شما |

## ۱۳. ریسک‌های باقی‌مانده

| ریسک | مهار پیشنهادی |
|---|---|
| تا انتشار واقعی، درستی Allowlist و قاعده‌ها اثبات‌نشده است | یک انتشار کنترل‌شده و همان ۱۲ فرمان بند ۷ |
| مخزن عمومی است و اسناد روی GitHub و `raw.githack` خواندنی‌اند | طرح دو مخزن یا خصوصی‌سازی (بند ۱۴) |
| داشبورد روی میزبان ایستا عمومی است (فقط نمونه) | بیرون‌گذاشتنش از `_site` اگر پشت نشست باید بماند |
| `test.html` عمومی است | بی‌خطر؛ اگر لازم شد به `HIDDEN` افزوده شود |
| `.dockerignore` نیست | افزودنش، جدا از این مرحله |
| قاعده‌های ۴۰۴ لایهٔ دوم‌اند و پوشش کامل ندارند | Allowlist لایهٔ اول است؛ قاعده‌ها فقط تقویت |

## ۱۴. تصمیم‌هایی که فقط با تأیید شما ممکن است

1. **یک انتشار کنترل‌شده** (پس از `Run` دستی) برای اجرای ۱۲ فرمان بند ۷.
2. **داشبورد روی میزبان ایستا:** عمومی بماند یا از `_site` بیرون برود.
3. **فایل‌های خوابیده** (`irx.js`، `irx.css`، `irx-app.js`، `irx-shell.js`، `irx-labels.js`،
   `irx-board.html`): نگه‌داشتن یا حذف با تأیید.
4. **دو مخزن یا خصوصی‌سازی** (طرح آماده است؛ اجرا نه).
5. **`.dockerignore`** برای سبک‌ترشدن Build.

## ۱۵. پیشنهاد نهایی

معماری سفیدفهرستی از نظر **کد و پیکربندی** کامل و یکپارچه است و مرز آن روشن: تا انتشار واقعی،
هیچ ادعای امنیتی اثبات‌شده نیست. پیشنهاد من:

**آماده برای یک انتشار کنترل‌شده (Preview، نه Production)**، با این شرط‌ها: `Run` دستی از اپ،
یک انتشار، سپس اجرای ۱۲ فرمان و ثبت Exit Code و خروجی هر کدام. اگر آن انتشار هم مثل شش تلاش پیش
با «network connection was lost» شکست خورد، تنها کار درست گزارش همان اختلال و نگه‌داشتن همه‌چیز
NOT VERIFIED است — نه اعلام آمادگی. پس از سبزشدن، شاهد `_site` و آزمون مسیرها ثبت و وضعیت
`M-101`/`M-23`/`M-24` با شاهد تازه به‌روز می‌شود.


## ۱۶. دسترسی به این گزارش از داشبورد

| جزء | جای آن |
|---|---|
| مسیر خواندن | `server/index.js:1156` → `"/api/allowlist": "FINAL-ALLOWLIST-AUDIT.md"` |
| مسیر طرح دو مخزن | `server/index.js:1159` → `"/api/two-repo": "TWO-REPO-ARCHITECTURE.md"` |
| دکمه‌ها | `irx-command.html:2412` («گزارش نهایی Allowlist») و `:2414` («طرح دو مخزن») |
| رفتار دکمه | `irx-command.html:3853-3854` → همان دو مسیر را می‌خواند و متن را در `#planText` می‌گذارد |
| گارد | همان گارد بقیهٔ گزارش‌ها: بدون نشست ۴۰۱، با نشست مدیر ۲۰۰ |
| آزمون | `tools/http-test.js:153` و `:156` (بازدیدکننده ۴۰۱)، `:255` و `:262` (مدیر ۲۰۰ و متن خود سند) |

این دو سند در `_site` **نیستند** (فهرست مجاز آن‌ها را ندارد)، پس روی میزبان ایستا خوانده نمی‌شوند
و فقط از مسیر سرور با نشست مدیر در دسترس‌اند.

**وضعیت:** این اتصال هم تا یک انتشار موفق **NOT VERIFIED** است — همان علتی که در بند ۷ آمده.
