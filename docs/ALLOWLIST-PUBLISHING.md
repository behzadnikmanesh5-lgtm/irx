# IRX — انتشار سفیدفهرستی: خروجی فقط از `_site`، و فهرست کامل فایل‌های عمومی

هیچ Commit، Push، Migration، Restore، انتشار Preview یا Production و هیچ تغییر دسترسی مخزن
انجام نشد. تغییرها فقط در پیکربندی انتشار و ابزار ساخت است و در همین محیط نوشته شده‌اند.

**قاعدهٔ اصلی:** حفاظت با «فهرست مجاز» است، نه با قاعدهٔ URL. فایلی که در `_site` نیست، با هیچ
مسیری خوانده نمی‌شود؛ فایلی که در `_site` هست، با قاعده پنهان می‌شود — و قاعده لایهٔ دوم است.

---

## ۱. فهرست کامل فایل‌های عمومی (استخراج‌شده از خود صفحه‌ها)

| فایل | چرا عمومی است | از کجا خوانده می‌شود |
|---|---|---|
| `index.html` | صفحهٔ اصلی کاتالوگ | ورودی سایت |
| `styles.css` | رنگ و چیدمان سایت؛ سربرگ از `url(images/hero-ship.jpg)` | `index.html:21` |
| `content.js` | متن، محصول‌ها و راه‌های تماس | `index.html:22`، `irx-command.html:447` |
| `app.js` | ساخت کارت محصول و `img` | `index.html:23` |
| `irx.html` | تغییرمسیر به داشبورد | مستند در README |
| `irx-command.html` | مرکز فرمان؛ فقط داده نمونه در مرورگر | لینک «Command centre» در `index.html:46` |
| `irx-data.js` | دادهٔ نمونه که همان صفحه می‌خواند | `irx-command.html:446` |
| `shared/p1.js` | قواعد بیست مرحله که همان صفحه می‌خواند | `irx-command.html:449` |
| `images/` (۲۰ تصویر، ~۵٫۵ مگابایت) | تصویر محصول‌ها، سربرگ و کره | `app.js:88-100`، `styles.css:1060` |
| `vendor/three.min.js` | نقشهٔ سه‌بعدی | `irx-command.html:448`، `irx-board.html:589` |
| `products/` (ساختهٔ build) | یک صفحه برای هر محصول | `tools/pages.js:189` |
| `sitemap.xml`، `robots.txt` (ساختهٔ build) | ایندکس و قاعدهٔ خزنده | `tools/pages.js:194-195` |

### چه چیزی **وارد** `_site` نمی‌شود (و چرا)

| مسیر | چرا بیرون است |
|---|---|
| `docs/` (۵۷ فایل) | اسناد داخلی: گزارش‌ها، طرح‌های Migration، معماری |
| `tools/` (۱۰ فایل) | آزمون‌ها و اسکریپت ساخت |
| `server/` (۱۹ فایل) | API و منطق سرور |
| `.github/` | workflow انتشار |
| `Dockerfile`، `package.json`، `netlify.toml` | پیکربندی ساخت و سرور |
| `README.md`، `REPORT.md`، `CREDITS.md`، `.gitignore` | یادداشت‌های ریشه |
| `test.html`، `irx-db.html`، `irx-board.html`، `irx.css`، `irx.js`، `irx-app.js`، `irx-shell.js`، `irx-labels.js` | صفحه/فایل‌هایی که سایت امروز به آن‌ها لینک نمی‌دهد |
| `node_modules/`، `_site/`، `backups/`، `.env*` | نصب‌شدنی، خروجی، بکاپ، راز |

یادداشت: `irx-board.html` (صفحهٔ کره) و فایل‌های قدیمی `irx.js`/`irx.css` امروز از هیچ صفحه‌ای
لینک نمی‌شوند، پس بیرون ماندند؛ اگر بخواهید، افزودنشان یک خط در فهرست است.

---

## ۲. وابستگی‌های ساخت

| گام | ورودی | خروجی | اثر |
|---|---|---|---|
| `node tools/pages.js` | `content.js` (`SITE`، `PRODUCTS`)، `process.env.SITE_URL` | `products/*.html`، `products/index.html`، `sitemap.xml`، `robots.txt` | یازده صفحه، نقشهٔ سایت و robots؛ فقط می‌نویسد، چیزی نمی‌خواند جز `content.js` |
| `node tools/publish-site.js` | همان بالا + `index.html`، `app.js`، `styles.css`، `images/`، `vendor/`، `shared/` | `_site/` | ۴۳ فایل عمومی (۷ فایل + ۲۰ تصویر + `vendor` + `shared` + ۱۲ صفحهٔ محصول + `sitemap.xml` + `robots.txt`)؛ سپس همهٔ مسیرهای `_site` سنجیده می‌شوند |
| `node tools/site-test.js` | فایل‌های ریشه که `pages.js` نوشته | هیچ | صفحه‌های عمومی را می‌خواند |

`tools/pages.js` اکنون `IRX_OUT` را می‌خواند: با آن، خروجی به `_site` می‌رود و مخزن دست‌نخورده
می‌ماند. بدون آن، همان رفتار پیشین (نوشتن در ریشه) است، پس Dockerfile و `site-test` عوض نشدند.

---

## ۳. پیاده‌سازی

| فایل | تغییر |
|---|---|
| `tools/publish-site.js` (تازه) | فهرست مجاز، ساخت `_site` از صفر، اجرای `pages.js` با `IRX_OUT=_site`، و **اثبات**: هر مسیر `_site` و هر `.md`/فایل پنهان بررسی می‌شود؛ تخلف = شکست build. حالت `--check` می‌سازد، اثبات می‌کند و پاک می‌کند |
| `netlify.toml` | `publish = "_site"`، `command = "node tools/publish-site.js"`، `force = true` روی همهٔ قاعده‌های ۴۰۴، و قاعده‌های پوشه‌های بدون اسلش (`/server`، `/tools`، `/.github`) |
| `.github/workflows/pages.yml` | گام ساخت: `node tools/publish-site.js`؛ آپلود از `_site` — **تصویرها، `vendor/`، صفحه‌های محصول، sitemap و robots هم منتشر می‌شوند** |
| `Dockerfile` | `RUN node tools/publish-site.js --check` پس از `site-test`؛ اگر سندی وارد `_site` شود، build شکست می‌خورد |
| `.gitignore` | `_site/` (خروجی ساخت) |
| `tools/pages.js` | `IRX_OUT` برای مسیر خروجی |

---

## ۴. آزمون‌های تازه (نام‌ها)

| آزمون | جای آن | چه چیزی را می‌سنجد |
|---|---|---|
| «… is not served» × ۱۹ مسیر | `http-test.js` | `/docs/`، `/docs/P1C-REPORT.md`، `/docs`، `/tools/`، `/tools/pages.js`، `/server/`، `/server/index.js`، `/.github/`، `/.github/workflows/pages.yml`، `/README.md`، `/REPORT.md`، `/CREDITS.md`، `/netlify.toml`، `/Dockerfile`، `/package.json`، `/Docs/BACKUP.md`، `/docs%2FBACKUP.md`، `//docs//BACKUP.md` |
| «… returns no document» × همان ۱۹ | همان | بدنه هیچ‌کدام `# IRX` یا نام `publish-site` ندارد |
| «the static host publishes only the allowlist» | `selftest.js` | `publish = "_site"` |
| «the static host builds with the allowlist» | همان | `command = "node tools/publish-site.js"` |
| «every rule also holds over a file the host happens to have» | همان | ۱۳ `force = true` |
| «the bare folder names are refused as well» | همان | `/server`، `/tools`، `/.github` |
| «the Pages job builds/uploads the allowlist» | همان | `node tools/publish-site.js` و `path: _site` |
| «the allowlist names the private folders» | همان | `FORBIDDEN = ["docs", "tools", "server", ".github"…]` |
| «the allowlist needs the pictures, the 3D library and the built pages» | همان | `images/hero-ship.jpg`، `vendor/three.min.js`، `products/index.html` |
| «a document in the output fails the build» | همان | گارد `.md` در `publish-site.js` |
| اثبات `_site` | `publish-site.js --check` در build | هیچ سند/ابزار/سرور در خروجی نیست |

---

## ۵. وضعیت راستی‌آزمایی (صادقانه)

| چیز | وضعیت |
|---|---|
| اجرای `publish-site.js` | **NOT VERIFIED** — Node در این چت اجرا نمی‌شود |
| آزمون‌های `http-test` و `selftest` | **NOT VERIFIED** — انتشار Preview انجام نشد (دستور شما) |
| قاعده‌های Netlify روی سرویس واقعی | **NOT VERIFIED** — هیچ deployی انجام نشد |
| انتشار Pages | **NOT VERIFIED** — workflow اجرا نشد |

آنچه **بررسی متن** تأیید می‌کند: فهرست مجاز کامل است، فایل‌های نام‌برده‌شده وجود دارند،
`pages.js` با `IRX_OUT` می‌نویسد، و هر سه لایه (فهرست، قاعده، آزمون) در جای خود هستند.

## ۶. تصمیم‌های لازم

1. تأیید انتشار بعدی (پس از `Run` دستی) تا این آزمون‌ها از NOT VERIFIED بیرون بیایند.
2. تصمیم دربارهٔ `irx-board.html` و فایل‌های قدیمی: افزودن به فهرست یا ماندن بیرون.
3. تصمیم دربارهٔ داشبورد روی میزبان ایستا: امروز عمومی است (فقط دادهٔ نمونه)؛ اگر باید پشت
   نشست بماند، از فهرست `_site` بیرون برود و فقط از آدرس سرور خوانده شود.
