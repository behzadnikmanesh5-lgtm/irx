# IRX — گزارش Stage B (فاز B: گردش‌کارهای هستهٔ تجارت)

دامنه و معیارهای پذیرش از `docs/IRX-FINAL-IMPLEMENTATION-ROADMAP.md` — بخش
**Phase B — Core trade workflows** (B1 تا B10) بازیابی شد؛ مستند دیگر در مخزن
دامنهٔ جداگانه‌ای با نام Stage B تعریف نمی‌کند. هیچ قابلیت تازه‌ای بیرون از این
فهرست و هیچ تغییر تصمیم محصولی (OD-01 تا OD-21) اضافه نشد. کارهای مستقل به ترتیب
وابستگی و بدون انتظار برای مالک پیش رفت؛ Stage A بازگشایی نشد.

## ۱. وضعیت شاخه و شواهد اجرا

| مورد | مقدار |
|---|---|
| شاخه | `stage-b/verify` (از `stage-a/verify`) |
| Commit شاهد | `c6ef69e` (`c6ef69e1b5a9de9dba543fb407e01f842823ba16`) |
| CI | run 50190220397، job 154785340856 — **success** (20s) |
| Node در اجرا | `v22.23.5` |
| حالت | preview، حافظه، بدون دیتابیس، بدون کلید، بدون شبکه |
| Merge/Push به `main` | انجام نشد |
| Deploy / Preview publish | انجام نشد |
| Migration / DDL / دیتابیس واقعی | انجام نشد |
| Secret / پرداخت / پیام خارجی | انجام نشد |

### خروجی واقعی گام‌های CI (job 154785340856)

| دستور | خروجی واقعی | Exit code |
|---|---|---|
| `node tools/pages.js` | `11 products, 6 markets, 1 countries, two languages: 42 pages, the sitemap (43 urls) and robots` | 0 |
| `node tools/secret-scan.js` | `247 files, no key in any of them` | 0 |
| `node tools/site-test.js` | `69 checks passed, 11 product pages, 6 market pages, 1 country pages, two languages, 43 urls in the sitemap` | 0 |
| `node tools/publish-site.js --check` | `75 files, no document, no tool and no server file (checked and removed)` | 0 |
| `node tools/migration-check.js` | `20 checks passed, 16 tables today, 30 created, 16 altered` | 0 |
| `node tools/matrix-count.js` | `110 rows, 29 corrected by the P0 review, 81 not reviewed yet` | 0 |
| `node tools/env-check.js` | `30 names in the inventory, 21 read by the code` | 0 |
| `node tools/selftest.js` | `[irx] self-test: 903 checks passed` | 0 |
| `node tools/store-test.js` | `refusal, acceptance, repeat, counters and isolation checked` + `KNOWN GAP asserted` | 0 |
| `node tools/http-test.js` | `[irx] http test: 729 checks passed` | 0 |
| `node tools/stage-a-gap-test.js` | `[irx] stage-a-gap: 15 checks passed` | 0 |
| `node tools/outbox-test.js` | `[irx] outbox test: 15 checks passed (mock channel, no network, no database)` | 0 |
| `node tools/offline-test.js` | `[irx] offline test: 13 checks passed, the server lived through a cut database` | 0 |

اجرای اول روی `7c058bf` در `http-test` چهار بررسی Stage B شکست خورد و در
`c6ef69e` اصلاح شد: وضعیت ۴۰۴ برای فایل ناشناس در دعوت، نام `incoterm` در
`request-create`، و `buyerId` در دو بررسی ۳۶۰. اجرای دوم سبز شد.

## ۲. معیار پذیرش بازیابی‌شده و نتیجهٔ هر مورد

| کار | معیار پذیرش (رواد‌مپ) | وضعیت | شاهد واقعی |
|---|---|---|---|
| B1 | خریدار وارد شود و فقط پرونده‌های خودش را ببیند؛ خریدار دوم با دلیل رد شود | برآورده (از قبل در درخت + حفظ شواهد) | `BUY-01`، `scope.buyerLink`، `irx-portal.html`؛ HTTP: باز کردن درخواست با حساب، خواندن فقط ردیف خود، ۴۰۳ برای حساب دیگر در ویرایش |
| B2 | حساب به یک intake id پیوند شود؛ تأمین‌کننده پرونده و وضعیتش را بخواند؛ `needs_info` پاسخ‌پذیر شود | **پیاده‌سازی و آزمون‌شده در این مرحله** | `intakeId` در حساب/نشست؛ `GET/POST /api/supplier-file`؛ `showcase.answer`؛ `irx-supplier.html`؛ HTTP: دعوت با فایل ناشناس ۴۰۴، خواندن پرونده ۲۰۰، پاسخ ۲۰۰، پاسخ دوم ۴۰۰، فایل حساب دیگر ۴۰۳ |
| B3 | شرکت تأییدشده و محصول تأییدشده جدا باشند؛ هر دو خوانده شوند | برآورده (از قبل) | `parties.move` / `parties.product` و تست‌های `PRT-01`؛ در این مرحله سطح‌های تحویل محصول هم اضافه شد |
| B4 | `path` روی درخواست و تأمین‌کننده اعتبارسنجی شود، روی پرونده بماند و در هر صفحهٔ پرونده دیده و صافی شود | **پیاده‌سازی و آزمون‌شده** | `request.PATHS` در `request.js`/`actions.js`/`parties.js`/`request.edit`؛ ستون و صافی مسیر در `irx-portal.html`؛ HTTP: مسیر نامعتبر ۴۰۰، مسیر معتبر ۲۰۰ |
| B5 | فقط یک تابع پرونده بسازد؛ `ensureCase` به موتور `request.js` بسپارد | برآورده (از قبل) | `ensureCase` در `actions.js` فقط `requestEngine.open` را صدا می‌زند؛ assert ساختاری در selftest |
| B6 | ثبت‌کنندهٔ ارائه‌دهنده یک بار ساخته شود، در دو درخواست استفاده شود و انقضای مجوز دیده شود | **پیاده‌سازی و آزمون‌شده** | `server/providers.js`، `/api/providers`، پذیرش شناسهٔ `PRV-` در `services.create`؛ HTTP: تکراری ۴۰۹، نوع نامعتبر ۴۰۰، منقضی true، دو درخواست با همان شناسه، ناشناس ۴۰۴، تماس خصوصی از sales پنهان |
| B7 | تأمین‌کننده `CIF` را اعلام کند و موتور تطبیق با آن قابلیت پیدایش کند | **پیاده‌سازی و آزمون‌شده** | `costing.deliveryLevels`، `showcase.delivery`، `matching.score` (سطح شرکت و محصول)، `supplier-create`/`parties.create`/`parties.product`؛ HTTP: یافتن طرف با دلیل «the supplier offers the requested delivery term (CIF)» |
| B8 | سه رکورد یک شرکت به‌صورت یک گروه با شناسه‌ها گزارش شود | **پیاده‌سازی و آزمون‌شده** | `server/dedupe.js`، `GET /api/dedupe`؛ HTTP: گروه شامل شناسهٔ طرف و ردیف خریدار؛ ۴۰۱ بدون نشست، ۴۰۳ برای supplier |
| B9 | یک صفحه کل رابطهٔ یک شرکت را نشان دهد، محدود به فراخوان | **پیاده‌سازی و آزمون‌شده** | `store.companyView`، `GET /api/company`، `irx-company.html`؛ HTTP: مالک هر دو پرونده را می‌بیند، حساب محدود فقط پروندهٔ خودش و تماس خصوصی پنهان، supplier ۴۰۳، ناشناس ۴۰۴ |
| B10 | خریدار تا پیش از `validated` مشخصات را اصلاح کند و تاریخچه هر دو مقدار را نشان دهد | **پیاده‌سازی و آزمون‌شده** | `request.edit`، `store.requestEdit`، `POST /api/requests {action:"edit"}`؛ HTTP: اصلاح ۲۰ به ۲۵ تن، `history.changed.qty` و `note` هر دو مقدار، ۴۰۳ حساب دیگر، ۴۰۰ مسیر/محصول نامعتبر، ۴۰۴ ناشناس، ۴۰۱ بدون نشست؛ selftest: رد پس از `validated` |

## ۳. فایل‌های تغییرکرده در این مرحله

- سرور: `server/providers.js` (جدید)، `server/dedupe.js` (جدید)،
  `server/store.js`، `server/index.js`، `server/request.js`، `server/actions.js`،
  `server/showcase.js`، `server/costing.js`، `server/parties.js`،
  `server/matching.js`، `server/services.js`، `server/accounts.js`،
  `server/auth.js`، `server/scope.js`، `server/rbac.js`.
- صفحه‌ها: `irx-company.html` (جدید)، `irx-portal.html`، `irx-supplier.html`.
- آزمون‌ها: `tools/selftest.js`، `tools/store-test.js`، `tools/http-test.js`.
- CI: `.github/workflows/ci.yml` (افزودن شاخهٔ `stage-b/verify` به trigger).
- مستندات: همین فایل و `docs/IRX-AUTONOMOUS-WORK-LOG.md` (بخش ۲۹).

## ۴. آنچه اثبات نشده و ریسک باقی‌مانده

- **PostgreSQL واقعی:** هیچ دیتابیسی در CI باز نشد؛ ماندگاری و تراکنش واقعی
  `providers` (در `meta`)، `supplierFileAnswer` (در `suppliers_intake` + `audit_event`)،
  `requestEdit`، `dedupe` و `companyView` اثبات نشده است. روی دیتابیس بدون جدول‌های
  تجاری، `supplierFileAnswer` و `requestEdit` مثل سایر تغییرهای دارای audit خط
  fail-closed رد می‌شوند.
- **مرورگر/گوشی:** `irx-company.html` و صفحه‌های تغییریافتهٔ portal و supplier
  در مرورگر واقعی اندازه‌گیری یا باز نشدند (فقط پاسخ ۲۰۰ و تجزیهٔ اسکریپت در build).
- **صفحه‌های جدید در allowlist سایت نیستند:** مثل `irx-portal.html` و
  `irx-supplier.html` از سرور سرو می‌شوند و در `tools/site-files.js` نیستند؛ در
  robots هم Disallow نشده‌اند (فقط Gate ورود دارند).
- **selftest:** خروجی CI `903 checks passed` و exit 0 است؛ بخش async این فایل در
  شمارش نهایی selftest نمی‌آید، اما همان قواعد در `store-test` (await‌شده، exit 0)
  و `http-test` (await‌شده، 729 بررسی، exit 0) پوشش داده شده‌اند.
- **میراث:** B1، B3 و B5 فقط با شواهد موجود تأیید شدند و کد آن‌ها بازنویسی نشد.
