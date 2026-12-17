# IRX — گزارش میانی: حفاظت از اسناد داخلی (`docs/`)

هیچ Commit، Push، Migration، Restore، انتشار Production و هیچ انتشار Previewی در این دور انجام
نشد. تغییرها فقط پیکربندی انتشار و دو آزمون است.

---

## ۱. بررسی همهٔ سطوحی که یک سند می‌تواند از آن خوانده شود

پیش از اصلاح، هر سند از چند راه خوانده می‌شد؛ اصلاح فقط راه‌هایی را می‌بندد که در کنترل ماست.

| سطح | `docs/*.md` پیش از اصلاح | پس از اصلاح | شاهد |
|---|---|---|---|
| سرور اپ (Docker، `Run`) | ۴۰۴ | ۴۰۴ | `HIDDEN` شامل `/docs/`؛ `TYPES` هیچ `.md` ندارد |
| Netlify (آدرس دامنه) | **عمومی سرو می‌شد** | **۴۰۴** | قاعدهٔ تازه در `netlify.toml` |
| GitHub Pages (`pages.yml`) | منتشر نمی‌شد | منتشر نمی‌شود | فایل‌ها یکی‌یکی کپی می‌شوند؛ `docs/` در آن فهرست نیست |
| مخزن GitHub | عمومی و خواندنی | عمومی و خواندنی | **در کنترل پیکربندی انتشار نیست** |
| proxy سوم‌شخص (`raw.githack` در README) | خواندنی از روی مخزن | خواندنی | همان وضعیت مخزن |

**نکتهٔ صادقانه:** مخزن `behzadnikmanesh5-lgtm/irx` عمومی است. پس متن اسناد **هم‌اکنون** روی
github.com خواندنی است، مستقل از هر تنظیمی که من تغییر می‌دهم. کاری که این اصلاح می‌کند، بستن
مسیر اسناد روی **آدرس سایت** است (همان آدرسی که به دامنه وصل می‌شود و به مخاطب داده می‌شود)؛
پنهان‌کردن یک مخزن عمومی با پیکربندی انتشار ممکن نیست. اگر هدف، محرمانه‌شدن متن است، تصمیم
مالک است: مخزن خصوصی شود، یا اسناد به مخزن خصوصی جدا منتقل شوند. بدون تأیید شما هیچ‌کدام را
انجام ندادم.

### فهرست مسیرهای مستندات که بررسی شد

`docs/` (۵۷ فایل)، `docs/migrations/`، `tools/` (۹ فایل)، `.github/workflows/pages.yml`،
`REPORT.md`، `README.md`، `CREDITS.md`، `.gitignore`، `Dockerfile`، `package.json`، `server/`،
`netlify.toml`، `test.html`.

---

## ۲. اصلاح حداقلی و قطعی

### `netlify.toml` — هفت قاعدهٔ ۴۰۴

| قاعده | چه چیزی را می‌بندد |
|---|---|
| `/docs` | خود پوشه |
| `/docs/*` | همهٔ اسناد، از جمله `P1C-REPORT.md` و `PREVIEW-INCIDENT-REPORT.md` |
| `/tools/*` | آزمون‌ها و اسکریپت‌ها |
| `/.github/*` | workflow انتشار |
| `/REPORT.md`، `/README.md`، `/CREDITS.md` | یادداشت‌های ریشه |

پاسخ هر هفت مسیر روی سایت `404` است، پس هیچ نسخه‌ای در CDN کش نمی‌شود؛ و سایت خودش
(`/`، صفحه‌های محصول، `app.js`، `content.js`، `styles.css`، `images/`) دست‌نخورده می‌ماند.

### `server/index.js` — یک ورودی به `HIDDEN`

`"/.github/"` افزوده شد. پیش‌تر فقط به این دلیل سرو نمی‌شد که `TYPES` نوع `.yml` ندارد؛ حالا
دلیل دومی هم هست و به نوع فایل وابسته نیست.

### آنچه **دست نخورد**

`docs/` جابه‌جا نشد، هیچ سندی حذف یا بازنویسی نشد، و متن هیچ سندی در یک فایل عمومی کپی نشد.
گزارش‌های P1C و Incident همان‌جا هستند و از همان دو مسیر مالک‌محور خوانده می‌شوند:
`/api/p1c` و `/api/incident` (هر دو در `DOCS`، هر دو با `authorized`).

---

## ۳. آزمون‌ها (افزوده یا تکمیل‌شده)

| خواسته | assert | جای آن |
|---|---|---|
| بازدیدکننده به API گزارش‌ها دسترسی ندارد | «the guard report is refused without a session»، «the incident report is refused without a session»، «the readiness report is refused without a session»، «the migration review is refused without a session»، «the plan is refused without a session»، «the audit…» | `tools/http-test.js:144` به بعد |
| مدیر گزارش صحیح را می‌گیرد | «the owner reads the guard report» + متن سند؛ «the owner reads the incident report» + «network connection was lost»؛ «the readiness report is the document itself»؛ «the migration review is the document itself» | `tools/http-test.js:209` به بعد |
| دسترسی مستقیم عمومی ۴۰۴ | «/docs/ is not served»، «a report file is not served from its own path» (`/docs/P1C-REPORT.md`)، «the credits file is not served»، «the workflow is not served» (`/.github/workflows/pages.yml`) | `tools/http-test.js:146-153` |
| سایت عمومی بی‌اختلال | «the public catalogue answers»، «the public catalogue is the real page»، «a normal request is accepted» | `tools/http-test.js:76-77`, `:769` |
| قاعدهٔ انتشار از دست نرود | هفت assert روی `netlify.toml` («the public site refuses …») و سه assert روی `pages.yml` | `tools/selftest.js`، پس از آزمون نشان نمونه |

**وضعیت:** همهٔ این assertها **NOT VERIFIED** هستند، چون انتشار اجرا نشد (دستور: انتشار مجدد
نداشته باشم). بررسی متن نشان می‌دهد قاعده‌ها و assertها در جای خود هستند.

---

## ۴. آنچه در Cache و مسیرهای جایگزین بررسی شد

| مورد | یافته |
|---|---|
| پاسخ API گزارش‌ها | `sendJSON` همیشه `cache-control: no-store` می‌گذارد (`server/index.js:151`) |
| آدرس جایگزین برای همان متن | `/api/p1c` و `/api/incident` تنها مسیرها هستند؛ `/api/` ناشناس → ۴۰۴ |
| مسیر فایل روی سرور | `/docs/…` با `HIDDEN` و نبود `.md` در `TYPES` بسته است |
| مسیر فایل روی Netlify | با هفت قاعدهٔ تازه بسته شد؛ پیش از این باز بود |
| مسیر فایل روی Pages | فایل‌ها یکی‌یکی کپی می‌شوند و `docs/` در فهرست نیست؛ assert تازه این را نگه می‌دارد |
| مخزن و proxy | باز و عمومی؛ بیرون از کنترل این پیکربندی (بند ۱) |

---

## ۵. دو یافتهٔ جانبی (گزارش، بدون تغییر)

1. **Pages فایل‌های عمومی سایت را کامل کپی نمی‌کند:** `pages.yml` تنها ۹ فایل را برمی‌دارد
   (`index.html`، `irx.html`، `app.js`، `content.js`، `irx-*.js`، `*.css`) و `images/` و
   `vendor/` را نه. یعنی سایت روی Pages بدون تصویرها و بدون نقشهٔ سه‌بعدی بالا می‌آید. این
   نقص **پیش از این دور** هم بود؛ اصلاحش تغییر پیکربندی انتشار است و بدون تأیید شما انجام نشد.
2. **`.dockerignore` وجود ندارد:** هر build کل مخزن (~۷ مگابایت، بیشترش تصویرها) را به‌عنوان
   context می‌فرستد. این می‌تواند یکی از علت‌های سنگین‌شدن انتشار باشد (بند علت‌های اختلال در
   `PREVIEW-INCIDENT-REPORT.md`)؛ افزودنش تغییر زیرساخت انتشار است و انجام نشد.

---

## ۶. فایل‌های تغییرکرده (بدون Commit)

| فایل | تغییر |
|---|---|
| `netlify.toml` | هفت قاعدهٔ ۴۰۴ برای اسناد، ابزارها، workflow و یادداشت‌های ریشه |
| `server/index.js` | `"/.github/"` در `HIDDEN` (به‌علاوهٔ نگاشت `/api/incident` از دور قبل) |
| `tools/http-test.js` | ۲ assert تازه (`/CREDITS.md`، `/.github/workflows/pages.yml`) |
| `tools/selftest.js` | ۱۰ assert روی `netlify.toml` و `pages.yml` |
| `docs/DOCS-ACCESS-HARDENING.md` | همین گزارش |

P0، P1 و P1C دست‌نخورده‌اند. **Branch:** `main` روی `5ad591a`. Commit و Push: هیچ.

## ۷. گام بعدی

1. یک `Run` دستی از اپ (پیش‌زمینه) و سپس **یک** انتشار کنترل‌شده، تا این ۱۴ assert از
   NOT VERIFIED بیرون بیایند و قاعده‌های Netlify هم در همان انتشار بررسی شوند.
2. تصمیم شما دربارهٔ دو مورد: محرمانه‌کردن متن اسناد (مخزن خصوصی یا انتقال `docs/`) و افزودن
   `images/` و `vendor/` به فهرست Pages.
