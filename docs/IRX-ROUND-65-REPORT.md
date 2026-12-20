# IRX — گزارش دور ۶۵: کنترل دسترسی نقش و مرحله (ردیف ۱۸۳)

این سند شاهد کار دور ۶۵ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۱۸۳** (کنترل دسترسی بر اساس نقش و مرحله، شکاف: «نقش‌محور هست؛ مرحله‌محور نیست») نخستین ردیف S1 در نقشهٔ باقی‌مانده‌ها پس از دور ۶۴ است. `server/rbac.js` نیمهٔ اول (نقش ← مسیر) را داشت؛ نیمهٔ دوم (مرحلهٔ رکورد ← کنش ← نقش) در هیچ فایلی نبود: پرداخت فاکتور پیش‌نویس، ابطال فاکتور توسط غیرمالک، پذیرش قرارداد پیش‌نویس، بایگانی قرارداد ناتوافق، پاسخ تیکت بسته و تأیید سند توسط نقش بدون `doc:verify` همه به ماژول می‌رسیدند و رد آن‌ها در Audit نام مرحله و منبع را نداشت.

## ۲. پیاده‌سازی (Code)

- `server/stage.js` (جدید): یک جدول از پنج خانواده و کنش‌ها به مرحله‌ها و نقش‌های مجاز.
  - `invoice`: `issue` فقط `draft` با `cost:write`؛ `pay` و `cheque-add` فقط `issued`/`partially_paid` با `cost:write`؛ `cheque-clear`/`cheque-bounce` فقط `issued`/`partially_paid` با `cost:verify`؛ `void` فقط `draft`/`issued`/`partially_paid` و فقط نقش `owner` (`permission: "cost:final"`)؛ مرحلهٔ `void` به ماژول واگذار می‌شود (۴۰۹).
  - `contract`: `edit`/`finalize` فقط `draft` با نویسنده؛ `accept` فقط `final` با طرف همان پرونده (`buyerOrSupplierSide`) یا نقش دارای `records:all`؛ `obligation` فقط `agreed`؛ `archive` فقط `agreed` با `owner`/`manager`/`records:all` (`contract:archive`)؛ `review` فقط `held` با `owner`/`manager`/`compliance` (`doc:verify`)؛ مراحل `agreed`/`archived`/`unheld`/`superseded` برای تداخل به ماژول واگذار می‌شود.
  - `document`: `verify` فقط `pending`/`verified`/`rejected` با `doc:verify`.
  - `ticket`: `reply` فقط `open`/`answered` با تیکت‌بازکننده؛ `close` فقط `open`/`answered` با تیکت‌بستنده؛ `closed` به ماژول واگذار می‌شود (۴۰۹).
  - `shipment`: `event` فقط `booked`/`in_transit`/`customs`/`delayed` با نویسندهٔ شرکت یا حساب تأمین‌کنندهٔ همان معامله؛ `delivered`/`cancelled` ۴۰۰ با نام مرحله‌های مجاز.
- `stage.check(family, action, input)`: رکورد ناموجود → رها به ماژول (۴۰۴)؛ مرحلهٔ نامناسب → **۴۰۰** با `stage`، `stageRefused:true` و پیام «the … is …: action is taken in …»؛ نقش بی‌مجوز در آن مرحله → **۴۰۳** با `permission`، `stage`، `stageRefused:true`؛ تداخل ماژول → رها به ماژول (۴۰۹).
- `server/store.js`: `const stage = require("./stage.js")`؛ `stageGate(family, action, fn)` پس از `stage.check` رد را در Audit با `access.denied`، `role`، `source: "stage"`، `recordTable`، `recordId` و یادداشت `کنش خانواده در مرحلهٔ …: خطا` می‌نویسد و پاسخ رد را همان‌گونه که هست برمی‌گرداند. پوشش‌ها: `contractEdit/Finalize/Revise/Accept/Obligation/Archive/Review`، `documentVerify`، `logisticEvent`، `ticketReply/ticketClose`، `invoiceIssue/invoicePay/invoiceChequeAdd/invoiceChequeClear/invoiceChequeBounce/invoiceVoid` همگی با `guarded(stageGate(...))`.

## ۳. آزمون‌ها

- **Store (`tools/store-test.js`، بلوک دور ۶۵):** `stageFinance` (نقش `finance`) و `stageComp` (نقش `compliance`)؛ پرداخت فاکتور پیش‌نویس → ۴۰۰ با `stage: "draft"` و `stageRefused: true`؛ صدور ۲۰۰؛ ابطال توسط `finance` → ۴۰۳ با `permission: "cost:final"`؛ پرداخت ۲۰۰؛ سابقهٔ Audit با `action: "access.denied"`، `source: "stage"`، جدول `invoice`، `recordId` و یادداشت `pay invoice in stage draft`؛ پذیرش قرارداد پیش‌نویس ۴۰۰ با `stage: "draft"`؛ ویرایش `compliance` ۴۰۳ با `doc:write`؛ تیکت: پاسخ پس از بستن ۴۰۰ با `stage: "closed"`؛ بستن دوباره تداخل خود ماژول (۴۰۹، `duplicate: true`).
- **HTTP (`tools/http-test.js`):** حساب `trade` (نقش `trade` با عامل دوم)؛ ورود از نشانی `203.0.113.61` تا سهمیهٔ ۱۰تایی مشترک `/api/accounts/accept` و `/api/assistant` نشانی پیشین دست‌نخورده بماند؛ پرداخت فاکتور پیش‌نویس ۴۰۰ با `stage: "draft"` و `stageRefused: true`؛ ابطال توسط `trade` ۴۰۳ با `permission: "cost:final"`؛ خواندن Audit با `source: "stage"` و `pay invoice in stage draft`.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`):** ویرایش قرارداد بایگانی‌شده (`ctrStageRefused`) ۴۰۰ با `stage: "archived"` پیش از Restart؛ خط Audit `revise contract in stage archived` با `source: "stage"` پس از Restart واقعی روی PostgreSQL؛ **۷۵** بررسی (از ۷۳).

## ۴. CI

- **Run (Stage A، بدون پایگاه داده، Node 22):** `selftest` ۹۸۹، `store-test` (با بلوک تازه) و `http-test` (با بلوک تازه) و `stage-a-gap` ۱۵ سبز.
- **Postgres/Restart:** `stage-b-pg` **۱۷۲** بررسی، `backup-pg` **۱۵** و `stage-b-pg-flow` **۷۵** بررسی (دو بررسی تازه) روی PostgreSQL 16 disposable.
- **Browser:** `browser-test` **۳۸۷** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `156432298987` (run `50695526504`) روی `27f4248` **success** (1m 51s)؛ artifact `browser-shots` ۲۶ فایل، 3,453,799 بایت، ID `17394685160`، SHA256 `4383228455e26eb9dc28914934c43519a8e6e1d847a42bb906ec1f0054b259cc`.
- **اجراهای سرخ و اصلاح:**
  - `35d5d85` (job `156429130110`) **failure** در Stage A: `store-test` — صورتحساب مرحله‌ای ۹۰۰ دلاری همان روز در خلاصهٔ USD شمرده می‌شد (`۷۹۰۰ !== ۷۰۰۰`)؛ `http-test` — حساب `trade` دو فراخوانی پذیرش به سهمیهٔ ۱۰تایی مشترک افزود و پذیرش پنجم ۴۲۹ شد، حساب فعال نشد و ورود ۴۰۳ و ابطال ۴۰۱ گرفت. `selftest` ۹۸۹، `stage-a-gap` ۱۵ و `outbox-test` ۱۵ در همان اجرا گذشتند؛ تنها گام Stage A شکست‌خورده اعلام شد (شمارش `stage-b-pg`/`stage-b-pg-flow` در برش لاگ دیده نشد).
  - `27f4248` — `store-test`: صورتحساب مرحله‌ای به یورو رفت تا خلاصهٔ USD همان ۷۰۰۰ بماند؛ `http-test`: ورود حساب `trade` از نشانی `203.0.113.61` انجام شد. job `156432298987` سبز شد.

## ۵. جدول ۳۲۱

**۲۲۲ کامل (۶۹٫۲٪)، ۸۴ جزئی (۲۶٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی ۱۰۰٫۰. ردیف تغییرکرده در این دور: **۱۸۳** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۹۶ ردیف** (۶۵ مستقل + ۱۶ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET` باز می‌شوند؛ ۱۶۶/۲۴۸ جزئی ماندند؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست. ردیف‌های ۸۰/۲۵۳/۲۵۴ همچنان منتظر `OWNER_MFA_SECRET`اند و ردیف‌های دستهٔ ۳ و ۴ در نقشه منتظر دسترسی یا تصمیم مالک‌اند. S1 شش ردیف باقی‌مانده دارد: ۱۶۶، ۲۴۸، ۴۰، ۴۱، ۴۴، ۴۵ برای دورهای بعد.
