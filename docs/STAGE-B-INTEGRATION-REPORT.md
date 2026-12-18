# IRX — گزارش آزمون یکپارچگی Stage B: PostgreSQL واقعی و مرورگر واقعی

این گزارش دو شکاف باقی‌ماندهٔ پذیرش Stage B را می‌بندد: (۱) آزمون
یکپارچگی روی **PostgreSQL واقعی و یک‌بارمصرف** برای قابلیت‌های Stage B
(پایداری پس از Restart، تراکنش و Rollback، مالکیت و جداسازی حساب‌ها،
مجوزها، مسیرهای خطا)، و (۲) آزمون در **مرورگر واقعی** در دو اندازهٔ دسکتاپ
و موبایل برای صفحه‌ها و گردش‌کارهای Stage B. هر دو آزمون در CI اجرا
می‌شوند و تکرارپذیر و قابل‌مشاهده‌اند.

## ۱. شاخه، Commit و نتیجهٔ واقعی CI

| مورد | مقدار |
|---|---|
| شاخه | `stage-b/verify` |
| Commit تأییدشده (کد) | `c9da5e1` |
| Commit‌های پیشین این دور | `268d982` (هر دو مجموعه آزمون و رفع ایرادهای صفحه‌ها)، `7b065ff` (ورود حساب مدیر با یک رمز وقتی احرازگر تنظیم نشده) |
| CI | run `50199435122`، job `154816737304` — **success** (55s) |
| Node | `v22.24.0` |
| PostgreSQL | `postgres:16-alpine` (سرویس موقت همان job؛ `16.16`)، پایگاه `irx_test` |
| مرورگر | `Chrome/159.0.8154.58` (روی runner، headless، از طریق DevTools Protocol) |
| Merge / Push به `main` | انجام نشد |
| Deploy / Preview publish | انجام نشد |
| Migration / DDL روی دیتابیس واقعی | انجام نشد |
| Secret / پرداخت / پیام خارجی | انجام نشد |

## ۲. آنچه آزمون PostgreSQL واقعاً اجرا کرد (job 154816737304)

اتصال فقط با `IRX_PG_TEST_URL` انجام شد؛ آزمون هیچ‌گاه `DATABASE_URL` را
باز نمی‌کند و اگر پایگاه محلی یا نام آن `test` نداشته باشد پیش از هر کاری
رد می‌شود. پیش از اجرا `drop schema public cascade; create schema public`
روی همان پایگاه موقت اجرا شد. خروجی واقعی CI:

- `001 applied`، `002 applied`، `003 applied`، `004 applied`، `005 applied`
- `migrations done on 9ea00275ab47: 30 tables from 001 to 003, the columns of 004 and 005, 46 tables in the schema`
- `stage-b-pg: 60 checks passed on PostgreSQL (restart, rollback, ownership, permissions, error paths)`

قالب‌بندی و پیکربندی که آزمون بررسی کرد: پنج فایل migration با اجرای واقعی
`tools/migrate.js` اعمال شدند، پنج جدول trade و `audit_event` و `outbox`
ساخته شدند، پنج ستون `owner_id` و پنج ایندکس ۰۰۵ در `pg_indexes` شمرده
شدند، و خط سلامت `storage: postgres`، `pool: true`، `trade: true`،
`owner: true` و `ownerIndexes.present: 5` را برگرداند.

| بخش | آنچه واقعاً روی PostgreSQL آزموده شد | نتیجه |
|---|---|---|
| B2 — پروندهٔ تأمین‌کننده | ثبت عمومی پرونده، خواندن صف مالک، اتصال حساب به پرونده، خواندن پرونده توسط صاحبش، رد پاسخ وقتی وضعیت `needs_info` نیست، پاسخ تأمین‌کننده، بررسی ردیف `suppliers_intake` و JSON آن، ۴۰۳ برای پروندهٔ دیگر | پوشش داده شد |
| مالکیت و ویرایش B10 | ساخت خریدار و پرونده با حساب B، ویرایش تعداد و `incoterm`، ماندن هر دو مقدار در `history`، ستون‌های `owner_id`، `incoterm`، `status` و payload در ردیف `requests`، ۴۰۳ برای حساب C و حساب تأمین‌کننده، ۴۰۰ برای ویرایش نامعتبر و بی‌تغییر ماندن ردیف | پوشش داده شد |
| جداسازی `/api/state` | هر حساب فقط ردیف‌های خودش را می‌خواند و مالک هر دو را | پوشش داده شد |
| B6 — دفتر ارائه‌دهندگان | نوشتن در `meta`، `409` برای تکراری، `400` برای نوع ناشناخته، `expired: true` برای مجوز گذشته، دیده‌شدن راه تماس برای مالک و پنهان‌بودن آن برای فروش، `403` برای حساب تأمین‌کننده، دو درخواست خدمت با `providerIds`، `404` برای شناسهٔ ناشناخته | پوشش داده شد |
| B9 و B8 | نمای ۳۶۰ شرکت برای مالک (هر دو پرونده و راه تماس)، نمای محدود حساب B (فقط پروندهٔ خودش، بدون راه تماس)، `403` برای تأمین‌کننده، گروه تکراری شرکت و ردیف خریدار آن در `/api/dedupe` | پوشش داده شد |
| Audit | ردیف‌های `audit_event` برای `supplierFile.answer`، `request.edit`، `provider.create` و `request.open` با بازیگر و نقش درست | پوشش داده شد |
| Restart واقعی | توقف پروسهٔ سرور و بالا آمدن پروسهٔ دوم روی همان PostgreSQL: همان version، همان کوکی‌ها و نشست‌ها، پرونده و پاسخ، پروندهٔ ویرایش‌شده با هر دو مقدار history، دفتر ارائه‌دهندگان، دو درخواست خدمت، نمای ۳۶۰ و dedupe | پوشش داده شد |
| Rollback واقعی | trigger روی `audit_event` که خطا می‌دهد: پاسخ به‌عنوان خطای ذخیره‌سازی (نه ذخیره‌شده) برمی‌گردد، پرونده `needs_info` بدون پاسخ می‌ماند، تعداد audit و version تغییر نمی‌کند، خواندن پس از rollback همان وضعیت را می‌بیند، و پس از حذف trigger همان پاسخ با ردیف audit ذخیره می‌شود | پوشش داده شد |
| خطای جدول‌های ناموجود | سرور روی پایگاهی بدون جدول‌های trade بالا می‌آید (`trade: false`)؛ ثبت پرونده و `intake-move` کار می‌کند؛ پاسخ پرونده پیش از نوشتن با `why: "a missing table"` رد می‌شود؛ ردیف `needs_info` و بی‌پاسخ می‌ماند؛ ساخت ارائه‌دهنده ۵۰۰ می‌شود و ردیف `meta` آن rollback می‌شود | پوشش داده شد |

شاهد واقعی از log خود سرویس PostgreSQL در همان job (نه ادعای آزمون):

```
ERROR:  stage b rollback test
CONTEXT:  PL/pgSQL function irx_test_rollback() line 1 at RAISE
STATEMENT:  insert into audit_event (actor, role, action, ...) values (...)
ERROR:  relation "audit_event" does not exist at character 13
```

یعنی مسیر Rollback و مسیر جدول‌های ناموجود واقعاً روی موتور PostgreSQL اجرا
شدند، نه فقط در حافظه.

## ۳. آنچه آزمون مرورگر واقعاً اجرا کرد (job 154816737304)

خروجی واقعی: `browser test: Chrome/159.0.8154.58 at 8120 (memory server)` و
`browser test: 101 checks passed, phone 430x932 and desktop 1280x800,
screenshots in browser-shots/`. شش تصویر در Artifact با نام `browser-shots`
بارگذاری شد (۶۷۳٬۴۸۴ بایت، Artifact ID `17183274683`).

هر سه صفحه در یک context تازهٔ مرورگر و در هر دو اندازه آزموده شدند:

| صفحه / گردش‌کار | آنچه واقعاً سنجیده شد | نتیجه |
|---|---|---|
| `irx-company.html` (B9) | بارگذاری برای مهمان، فرم ورود، ورود مالک، دیدن نام شرکت و شمارهٔ پرونده و راه تماس روی یک صفحه، جدول پرونده‌ها در پوشش اسکرول افقی، نبود پنل تودرتو، سوئیچ فارسی/RTL و بازگشت به انگلیسی، خروج، نبود خطای کنسول، نبود سرریز افقی، نام و اندازهٔ حداقل ۲۴px برای هر کنترل، زمان بار زیر ۸ ثانیه | در هر دو اندازه سبز |
| `irx-supplier.html` (B2) | ورود حساب تأمین‌کننده، دیدن پروندهٔ خودش در `needs_info`، نوشتن پاسخ در فرم صفحه و رفتن به `under_review` با نمایش متن پاسخ، حذف فرم پس از پاسخ، سوئیچ زبان، نبود درخواست ۴۰۳/۴۰۱ در کنسول، خروج | در هر دو اندازه سبز |
| `irx-portal.html` (B1/B4) | ورود خریدار، دیدن دو پرونده با برچسب مسیر تجارت (`Export`/`Domestic`) نه کلید خام، صافی مسیر برای export و domestic و بازگشت به همه، ثبت درخواست تازه از خود فرم صفحه و دیدن آن با برچسب `Import`، نمایش گزینه‌های مسیر به فارسی، سوئیچ RTL/LTR، خروج | در هر دو اندازه سبز |

اندازه‌گیری‌ها: سرریز افقی (`scrollWidth ≤ innerWidth + 1`)، نام هر کنترل
و اندازهٔ هدف ≥ ۲۴px، خطای کنسول/exception/Log error = صفر، و زمان بار
اندازه‌گیری‌شده < ۸۰۰۰ms در هر سه صفحه و هر دو اندازه.

## ۴. نقص‌های واقعی که این آزمون‌ها پیدا کردند و رفع شدند

| # | نقص | یافته از | رفع |
|---|---|---|---|
| 1 | `providers` هرگز در `store.init` به pool وصل نمی‌شد؛ روی PostgreSQL پس از Restart دفتر ارائه‌دهندگان خالی می‌شد | بازبینی هنگام نوشتن آزمون، سپس بررسی Restart در همان آزمون | `await providers.attach(pool)` و `providers.attach(null)` در `server/store.js` |
| 2 | حساب مدیر (seed از key cards) وقتی `OWNER_MFA_SECRET` تنظیم نیست با یک رمز وارد نمی‌شد (۴۰۳ «این نقش احرازگر می‌خواهد و حساب ندارد»)، در حالی که ورود مدیر با رمز تنها کار می‌کرد؛ صفحه‌های Stage B پیام «Wrong address or password» نشان می‌دادند | اجرای واقعی آزمون PostgreSQL و مرورگر (اولین اجرای CI) | در `server/accounts.js` شرط سخت‌گیرانه فقط وقتی اعمال می‌شود که احرازگر روی نصب تنظیم شده باشد (`mfa.configured()`) |
| 3 | ستون `suppliers_intake.body` از نوع `jsonb` است و `db.read` آن را با `JSON.parse` می‌خواند؛ پس از Restart پروندهٔ تأمین‌کننده سطوح تحویل، پاسخ‌ها و history خود را از دست می‌داد | بررسی Restart روی PostgreSQL | `server/db.js`: خواندن body هم به‌صورت شیء (آنچه driver می‌دهد) و هم متن |
| 4 | شناسهٔ پاسخ درخواست خدمت فقط از میلی‌ثانیه ساخته می‌شد (`ANS-…`)؛ دو پاسخ در یک میلی‌ثانیه هم‌شناسه می‌شدند و انتخاب پاسخ اول می‌توانست پاسخ دوم را پیدا کند | اجرای واقعی `http-test` در CI (پس از رفع مورد ۲) | `server/services.js`: شناسه با بخش تصادفی |
| 5 | صفحهٔ شرکت پنل تودرتو داشت، هر سه صفحه favicon نداشتند (خطای کنسول ۴۰۴)، دکمه‌های زبان `aria-pressed` نداشتند، سرستون‌ها `scope` نداشتند، خطاها `role=alert` نداشتند، و صفحهٔ تأمین‌کننده برای حساب بدون `supplierId` دو مسیر ۴۰۳ را صدا می‌زد | آزمون مرورگر و بازبینی صفحه‌ها | اصلاح در `irx-company.html`، `irx-supplier.html`، `irx-portal.html` |

## ۵. تکرارپذیری

مرحله‌های CI در `.github/workflows/ci.yml` در همان job `test` پس از
مجموعه‌های Stage A اجرا می‌شوند:

- `Stage B PostgreSQL suite (disposable test database)` با
  `IRX_PG_TEST_URL=postgresql://postgres:postgres@127.0.0.1:5432/irx_test`
  و سرویس `postgres:16-alpine` با health check.
- `Stage B browser suite (real Chrome, phone and desktop)` — مرورگر از
  `CHROME_BIN` یا مسیرهای شناخته‌شدهٔ Chrome روی runner.
- `Browser screenshots` — بارگذاری `browser-shots` به‌عنوان Artifact.

اجرای محلی: `IRX_PG_TEST_URL=… node tools/stage-b-pg-test.js` (فقط پایگاه
محلی یا نام‌دار `test`؛ هرگز `DATABASE_URL`) و `node tools/browser-test.js`
(بدون Chrome پیام skip و خروج ۰).

## ۶. آنچه واقعاً تأیید نشد (ادعا نمی‌شود)

- آزمون PostgreSQL فقط روی container همان job و پایگاه موقت `irx_test`
  اجرا شد؛ روی دیتابیس واقعی (live) هیچ migration یا DDL اجرا نشد و
  Migration روی live هنوز تصمیم مالک است.
- آزمون مرورگر فقط روی headless Chrome همان runner (Linux) اجرا شد؛ Safari
  / iOS / Firefox آزموده نشد. تصاویر Artifact برای بازبینی مالک بارگذاری
  شدند و ادعای بازبینی چشمی آن‌ها نمی‌شود؛ ادعای اندازه‌گیری‌شده همان
  بررسی‌های عددی layout و accessibility است.
- بار همزمان و کارایی روی PostgreSQL واقعی، و تراکنش‌های چندنویسنده،
  آزموده نشد.
- Merge به `main`، Deploy یا Publish انجام نشد؛ پرداخت واقعی و پیام خارجی
  واقعی آزموده نشد.

## ۷. مانع واقعی برای تصمیم مالک

هیچ مانع فنی برای خود این آزمون‌ها نماند. دو کار همچنان تصمیم مالک است:
اجرای مجاز migration 001–005 روی دیتابیس واقعی (که در Stage A/B عمداً به
اجازهٔ مالک واگذار شد)، و Merge شاخهٔ `stage-b/verify` به `main` / Deploy
/ Publish.
