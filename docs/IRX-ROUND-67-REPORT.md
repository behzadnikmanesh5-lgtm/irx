# IRX — گزارش دور ۶۷: اسکن واحد دورزدن و صف شواهد نگه‌داشته (ردیف‌های ۴۰، ۴۱، ۴۴ و ۴۵)

این سند شاهد کار دور ۶۷ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف‌های **۴۰** (شناسایی تلاش دورزدن در معماری امنیت)، **۴۱** (شواهد دورزدن ثبت و قابل بررسی)، **۴۴** (فیلترها در پیام‌ها و فایل‌ها) و **۴۵** (بررسی اطلاعات پنهان تصویر/فراداده) چهار ردیف پایانی S1 پس از دور ۶۶ هستند. بازبینی این اسکن‌ها این شکاف‌های واقعی را یافت:
  - نشان‌ها جداگانه و بی‌یک جدول بودند: `showcase.signs` در `actions.js`، `negotiations.js`، `contracts.js` و `disclosure.js`؛ سند (`documents.js`) هیچ اسکنی نداشت.
  - فهرست شواهد نگه‌داشته، صافی نوع/نشان، گزارش آن و دسترسی مخصوص آن (owner/manager/compliance) نبود؛ `message-review` با `records:all` کار می‌کرد و رد دلیل نمی‌خواست.
  - نوع‌های تصویر پذیرفته‌شده در API اعلام نمی‌شد و TIFF/HEIC/HEIF در متن‌ها مبهم بود؛ نام فایل و بدنهٔ فایل/تصویر اسکن نمی‌شدند و بخش‌های فرادادهٔ برداشته‌شده از تصویر بررسی نمی‌شدند.
  - نشان `logo` در جدول نشان‌ها نبود.

## ۲. پیاده‌سازی (Code)

- `server/bypass.js` (جدید): یک اسکن — `SIGNS` (`email`، `phone`، `link`، `handle`، `qr`، `logo`، `price`)، `HOLD` (شش نشان اول؛ `price` فقط ثبت می‌شود)، `SOURCES` (`text`، `fileName`، `metadata`، `body`)، `signs`، `strings` (رشته‌های قابل‌چاپ چهار حرفی یا بیشتر) و `scan(parts)` با پاسخ `{held, flags, sources}`.
- `server/showcase.js`: `signs(text)` همان `bypass.signs`.
- `server/evidence.js` (جدید): `KINDS` پنج خانواده (`messages`، `negotiations`، `contracts`، `documents`، `disclosures`)، `FLAGS`، `item`، `collect` (فقط `held:true`)، `filter(items, {kind, flag})` و `summary`.
- `server/actions.js`: `message-create` با اسکن واحد و `sources`؛ `message-review` با `held:read`، رد نیازمند دلیل، `reviewReason` و خط Audit `message.release`/`message.reject`.
- `server/negotiations.js`: `post` با اسکن واحد و `sources`؛ `review` با `held:read` و Audit `negotiation.*`.
- `server/contracts.js`: `scanOf` با اسکن واحد؛ `create`/`edit`/`revise` با `sources`؛ `review` با `held:read`.
- `server/documents.js`: `IMAGES` و `NOT_ACCEPTED` (`image/tiff`، `image/heic`، `image/heif`)؛ `types()` در `documents.list` زیر `supported`؛ `stripMetadata(buffer, mime, sink)` (بخش‌های برداشته‌شده فقط اسکن می‌شوند و ذخیره نمی‌شوند)؛ `create` با اسکن عنوان، نام فایل، فراداده و بدنه (کلمات بدنه پس از حذف کلمات فراداده) و ثبت `held`/`flags`/`sources`؛ `review` با `held:read` و Audit `document.release`/`document.reject`؛ `every` صادر شد.
- `server/disclosure.js`: `scanOf` با اسکن واحد و `sources`.
- `server/rbac.js`: حق `held:read` فقط برای مالک، مدیر و انطباق و مسیرهای `GET`/`POST /api/held`.
- `server/store.js`: `heldList` و `heldReview` (از ماژول صاحب رکورد؛ پیام از `message-review`).
- `server/index.js`: مسیر `/api/held` و بلوک `held` در `/api/report` (با صافی `kind`/`flag` و `withheld` برای دیگر نقش‌ها)؛ بازشدن صفحهٔ فرمان برای انطباق.
- `server/report.js`: `heldBlock` (بی‌متن نگه‌داشته) و ردیف‌های `.count` آرایه‌ها در CSV.
- `irx-command.html`: پنل «شواهد نگه‌داشته» در اتاق امنیت (بارگذاری، صافی `heldKind`/`heldFlag`، `heldReason`، دکمه‌های آزاد/رد)؛ نوار نوع‌های پذیرفته‌شده و `accept` فرم سند؛ نشان نگه‌داشته در ردیف سند.

## ۳. آزمون‌ها

- **Store (`tools/store-test.js`، بلوک دور ۶۷):** ۴۰۳ فروش/بازرگانی و ۲۰۰ مالک/مدیر/انطباق در `heldList`؛ `documentList.supported` و رد `image/tiff`؛ اسکن بدنه (تلفن)، نام فایل (ایمیل) و فرادادهٔ PNG (ایمیل) با `sources`؛ صافی نوع/نشان؛ رد بی‌دلیل ۴۰۰، ۴۰۳ فروش، خط Audit `document.reject`/`document.release`، بازبینی دوم؛ مذاکره، قرارداد و پیام از همان صف؛ `message.reject` در Audit.
- **HTTP (`tools/http-test.js`، بلوک دور ۶۷ در `round40Test`، ۲۰ بررسی تازه):** `/api/held` ۴۰۱/۴۰۳/۲۰۰؛ صافی `kind`/`flag`؛ ۴۰۳ فروش؛ ۴۰۰ رد بی‌دلیل، نوع و کنش ناشناخته؛ ۴۰۹ بازبینی دوم؛ پیام/مذاکره/قرارداد/سند از صف؛ `supported` و ۴۰۰ فایل ناشناخته؛ اسکن نام فایل/فراداده/بدنه؛ گزارش JSON و CSV با بلوک `held`، `withheld` فروش و صافی گزارش.
- **Browser (`tools/browser-test.js`) ۳۹۵ بررسی (۸ بررسی تازه در دو اندازه):** پیام دارای لوگو و تلفن نگه داشته می‌شود؛ صف از دکمهٔ `held-load` خوانده می‌شود؛ صافی نوع/نشان روی سرور؛ آزادسازی از دکمه با دلیل؛ خروج از صف و یک ردیف صندوق خروجی؛ بی‌خطای کنسول.
- **Run (`tools/selftest.js`):** بلوک همگام دور ۶۷ (اسکن، بخش‌ها، `strings`، صف/صافی/شمارش، `types()`، `held:read`، بلوک گزارش/CSV و متن صفحه) و بررسی رد پیام با دلیل.

## ۴. CI

- **Run (Stage A، بدون پایگاه داده، Node 22):** `selftest`، `store-test`، `http-test` (با بلوک دور ۶۷) و `stage-a-gap` ۱۵ سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲** بررسی، `backup-pg` **۱۵** و `stage-b-pg-flow` **۸۸** بررسی روی PostgreSQL 16 disposable.
- **Browser:** `browser-test` **۳۹۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `156483849543` (run `50711834620`) روی `c537939` **success** (1m 50s)؛ artifact `browser-shots` ۲۶ فایل، 3,461,401 بایت، ID `17400208813`، SHA256 `1497027e98139ec2ccb287e8bbd71ea7751694abaedb0e8996f2005ae156f2d9`.
- **اجراهای سرخ و اصلاح:**
  - `9a0b1d5` (job `156479107357`) **failure**: `selftest` (بررسی رد پیام دو حالت ناسازگار را هم‌زمان می‌سنجید)؛ `store-test` (نام تکراری `heldCase`/`msgRow`)؛ `http-test` و `browser-test` (`documents.every` صادر نشده بود و `/api/held` ۵۰۰ می‌داد).
  - `c537939`: `every` در `server/documents.js` صادر شد؛ نام‌های آزمون یکتا شد؛ بررسی رد پیام با snapshot پیش از رد اصلاح شد؛ job `156483849543` سبز شد.

## ۵. جدول ۳۲۱

**۲۲۸ کامل (۷۱٫۰٪)، ۷۸ جزئی (۲۴٫۳٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی ۹۹٫۹). ردیف‌های تغییرکرده در این دور: **۴۰، ۴۱، ۴۴ و ۴۵** (جزئی ← کامل). شمارش «جزئی» دور ۶۶ یک ردیف بیش‌آمده بود (۲۲۴+۸۳+۱۲+۳=۳۲۲؛ درست ۸۲ بود) و اصلاح شد. نقشهٔ باقی‌مانده‌ها **۹۰ ردیف** (۵۹ مستقل + ۱۶ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته) و **S1 کامل شد**. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET` باز می‌شوند؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست. ردیف‌های ۸۰/۲۵۳/۲۵۴ همچنان منتظر `OWNER_MFA_SECRET`اند و ردیف‌های دستهٔ ۳ و ۴ در نقشه منتظر دسترسی یا تصمیم مالک‌اند. پس از S1، اجرای بعدی از S4 (دفتر هزینه و اتصال قرارداد/حسابداری) آغاز می‌شود.
