# IRX — گزارش دور ۷۷: درخواست خارج کاتالوگ و ارجاع خدمت از معامله/پرونده (ردیف‌های ۶۷ و ۱۵۲)

این سند شاهد کار دور ۷۷ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۶۷** (درخواست خارج کاتالوگ → فرصت/طرفین): درخواست خارج از کاتالوگ به فرصت یا طرف وصل نمی‌شد و اعلان، سابقه و خط Audit نداشت.
- ردیف **۱۵۲** (دسترسی طرفین به خدمات مکمل از طریق IRX): درخواست خدمت از پرونده یا معامله ارجاع داده نمی‌شد، مالک پرونده/معامله آن را در Scope نمی‌خواند و خط Audit نام پرونده/معامله را نداشت.

## ۲. پیاده‌سازی (Code)

- `server/catalogue.js` (جدید): فهرست محصولات کاتالوگ عمومی از `content.js` (انگلیسی و فارسی) یک‌بار خوانده می‌شود؛ `normal` (NFKC، حروف کوچک، فاصله‌های جمع‌شده)، `has(product)` (نام کوتاه‌تر از سه حرف بیرون، نام برابر یا دربرگیرنده در هر دو زبان)، `list` و `forget`.
- `server/actions.js`: `rfq-create` روی درخواست `catalogRef`/`catalogType` خالی و `catalogStatus` (`listed` در کاتالوگ، `outside` بیرون) می‌گذارد و در Audit `rfq.create` می‌آورد؛ `linkRfqCatalog` (صادرشده): پیوند به فرصت/طرف روی خود درخواست (`catalogRef`، `catalogType`، `catalogStatus: "linked"`، `catalogLinkedAt`، `catalogLinkedBy`)، تاریخ `history`، اعلان `normal` با `catalogRef`، `logBoth` و Audit `rfq.catalogLink` با `before`/`after`؛ درون‌کاتالوگ ۴۰۰، تکراری ۴۰۹، نوع بیرون `opportunity`/`party` ۴۰۰، پیوند تازه جای پیوند پیشین را می‌گیرد.
- `server/store.js`: `act` برای `rfq-catalog-link` مرجع را پیش از تغییر بررسی می‌کند — `catalogRef` خالی یا نوع نامعتبر ۴۰۰، فرصت با `acquisition.load` (نبود ۴۰۴)، طرف با `parties.find` (نبود ۴۰۴) — و نوع/مرجع حل‌شده را به نسخهٔ همگام کنش می‌دهد؛ `serviceCreate` بافت `{requests, deals}` را به `services.create` می‌رساند، `serviceList` سند را به `services.list`، `costFromService` سند را به `services.mine`.
- `server/db.js`: پیوند کاتالوگ هر RFQ در `meta` زیر `irx:rfqcatalog:<id>` در همان تراکنش ردیف نوشته می‌شود (شامل `catalogRef`/`catalogType`/`catalogStatus`/`catalogLinkedAt`/`catalogLinkedBy`/`history`)، با پاک‌شدن کلید کهنه و بازخوانی در `read`.
- `server/scope.js`: `rfq-catalog-link` برای حساب بدون `records:all` مجاز است اگر درخواست `ownerId` نداشته باشد (فرم عمومی) وگرنه فقط مالک همان ردیف.
- `server/services.js`: `dealId` روی درخواست (۴۰۴ ناموجود، ۴۰۳ معاملهٔ حساب دیگر، ۴۰۰ پروندهٔ دیگر)، پر شدن `requestId` از `deal.requestId`، `view.dealId`، Audit با `dealId`/`requestId` و یادداشت `history`؛ `mine(who, record, doc)` خواندن مالک پرونده/معامله را از روی `ownerId` دو فهرست می‌دهد و `list(who, doc)` آن را به کار می‌برد؛ حساب بدون نماینده می‌تواند از پرونده یا معاملهٔ خودش ارجاع دهد.
- `server/index.js`: پاسخ `/api/action` کد وضعیت `result.status` را نگه می‌دارد (۴۰۴ برای مرجع ناموجود، در کنار ۴۰۳/۴۰۹/۵۰۳/۴۰۰).

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، شانزده بررسی تازه):** کاتالوگ و نرمال‌سازی؛ `listed`/`outside`؛ رد پیوند درون‌کاتالوگ، مرجع خالی، درخواست ناشناس و نوع نادرست؛ پیوند به طرف با اعلان/تاریخ/Audit؛ تکراری ۴۰۹؛ پیوند به فرصت و جانشینی؛ ارجاع خدمت از معامله (۴۰۴/۴۰۳/۴۰۰، پر شدن `requestId`، Audit) و از پرونده؛ حساب بدون نماینده؛ خواندن مالک پرونده/معامله و رد حساب دیگر.
- **HTTP (`tools/http-test.js`، دوازده بررسی تازه در `stageBTest`):** درخواست خارج کاتالوگ و درون‌کاتالوگ، رد پیوندها (۴۰۰/۴۰۴/۴۰۹)، پیوند به طرف با اعلان و Audit، بازخوانی در `/api/state` و `/api/audit`، پیوند به فرصت؛ ارجاع خدمت از معامله با ۴۰۴/۴۰۳/۴۰۰ و خواندن مالک/رد حساب دیگر.
- **PostgreSQL/Restart (`tools/stage-b-pg-flow-test.js`، چهار بررسی تازه — مجموع ۱۰۹):** پیوند RFQ در `meta` زیر `irx:rfqcatalog:<id>` و خط Audit `rfq.catalogLink` پیش از Restart؛ ارجاع خدمت از معامله با `irx:svc:<id>` و Audit `service.create`؛ بازخوانی پیوند/اعلان و ارجاع خدمت پس از **Restart واقعی** و خواندن حساب مالک معامله.
- **Browser (`tools/browser-test.js`) ۴۳۵:** بی‌تغییر؛ **Firefox** ۹۲: بی‌تغییر.

## ۴. CI

- **Run (Stage A):** `selftest`، `store-test`، `http-test` (با دوازده بررسی تازه) و `stage-a-gap` سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۰۹** بررسی (چهار بررسی تازه) سبز.
- **Browser:** `browser-test` **۴۳۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `157602984097` (run `51045167081`) روی `fc6fd68` **success** (1m 48s)؛ artifact `browser-shots` ۲۶ فایل، 3,458,610 بایت، ID `17540962093`، SHA256 `3295d462e30da84286160d2d3d5a0d89cac139158eba37c894e4491f5a2ec79a`.
- **اجراهای سرخ و اصلاح:**
  - `dfc77ae` (job `157593905409`) **failure** فقط در pg-flow: بررسی پیوند `catalogStatus` را از پاسخ می‌خواند و پاسخ `status: "linked"` دارد؛ و پذیرش دعوت حساب معامله از نشانی‌ای که سهمیهٔ ۱۰تایی فرم عمومی/دستیار را پر کرده بود ۴۲۹ گرفت؛ `fc6fd68` هر دو را اصلاح کرد و CI سبز شد.

## ۵. جدول ۳۲۱

**۲۷۲ کامل (۸۴٫۷٪)، ۳۴ جزئی (۱۰٫۶٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده در این دور: **۶۷ و ۱۵۲** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۴۶ ردیف** (۲۲ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ S3 کامل شد. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست.
