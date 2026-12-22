# IRX — گزارش دور ۷۶: حمل، دسته‌های ارائه‌دهنده و پروفایل عمومی (ردیف‌های ۵۳–۶۴، ۱۴۸ و ۱۵۰)

این سند شاهد کار دور ۷۶ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف‌های **۵۳–۵۶** (حمل جاده‌ای/دریایی/ریلی/هوایی): حالت حمل روی درخواست خدمت نبود و ثبت محموله‌ها صافی حالت نداشت.
- ردیف‌های **۵۷–۶۴** (خطوط، فورواردر، انبار، بندر، ترخیص، بازرسی، بیمه، خدمات تخصصی): رجیستری ارائه‌دهنده دسته‌های خطوط، فورواردر، انبار، بندر و خدمات تخصصی و فیلد اختصاصی هر دسته را نمی‌شناخت.
- ردیف **۱۴۸** (پروفایل عمومی شرکت‌های حمل/لجستیک): پروفایل عمومی allow-list و بی‌تماس وجود نداشت.
- ردیف **۱۵۰** (اطلاعات تخصصی هر دسته): فیلد دسته‌ای و اعتبارسنجی آن نبود.

## ۲. پیاده‌سازی (Code)

- `server/providers.js`: `MODES = ["road","sea","rail","air"]`؛ `CATEGORY_FIELDS` برای هشت دسته (`shipping_line` با `vessels`/`routes`/`ports`/`imo`؛ `forwarder` با `modes`/`routes`/`network`؛ `warehouse` با `city`/`capacity`/`palletCapacity`/`cold`/`hazmat`؛ `port` با `portCode`/`terminal`/`berths`/`storageArea`؛ `customs` با `offices`/`brokerageZones`؛ `inspection` با `standards`/`laboratories`/`scope`؛ `insurance` با `coverages`/`maxCover`/`currency`؛ `specialized` با `scope`/`equipment`) و `detailsOf` — فیلد هر دسته فقط از نوع‌های خود ارائه‌دهنده، مقدار زیر قاعده (حالت از چهار، کد UN/LOCODE، عدد مثبت، بولین، ارز سه‌حرفی، فهرست/متن)؛ فیلد یا مقدار نامعتبر ۴۰۰ پیش از ساخت رکورد؛ `view` با `details`؛ `publicView`/`publicRead` (allow-list: `id`, `name`, `country`, `kinds`, `rating`, `licence{validUntil,expired}`, `details`؛ بی `contact`، ایمیل، تلفن، شمارهٔ مجوز، `createdBy` و `history`)؛ `listProviders(who, input, allowed)` با صافی `kind`/`country`/`mode` (نوع یا حالت ناشناخته ۴۰۰).
- `server/services.js`: `MODES = providers.MODES`؛ نوع‌های `shipping_line`/`forwarder`/`warehouse`/`port`/`specialized` در `KINDS` (و نگاشت `CATEGORY` برای هزینهٔ تأییدشده)؛ `mode` روی درخواست خدمت — از نوع بار (`freight_sea` → `sea`) یا خواستهٔ صریح، نامعتبر ۴۰۰؛ `view` و متن پیام با `mode`.
- `server/logistics.js`: صافی `mode` در `list` (یکی از چهار، ناشناخته ۴۰۰) و پاسخ با `filters`.
- `server/store.js`: `providerList` با صافی و `services.KINDS`، و `providerPublic` (بی‌نشست).
- `server/index.js`: `GET /api/providers` با صافی `kind`/`country`/`mode`؛ `GET /api/public/provider` (فقط GET، بدون نشست، پاسخ ۴۰۰/۴۰۴ در جای خود).

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، شش بررسی تازه):** حالت‌های چهارگانهٔ درخواست خدمت و رد حالت نامعتبر، حالت‌های چهارگانهٔ محموله و صافی ثبت، پذیرش هشت دسته با فیلدهای خود، رد فیلد/مقدار بیرون قاعده بی‌ساخت رکورد، صافی رجیستری با kind/کشور/حالت و رد نامعتبر، پروفایل عمومی allow-list و صافی آن.
- **HTTP (`tools/http-test.js`، پنج بررسی تازه):** در Stage B — فیلدها و رد نامعتبر دسته‌ها، صافی رجیستری با kind/کشور/حالت، پروفایل عمومی بی‌تماس، حالت درخواست خدمت؛ در فهرست‌ها (`ownerListsTest`) — صافی `?mode=` در ثبت محموله‌ها و رد حالت نامعتبر.
- **PostgreSQL/Restart (`tools/stage-b-pg-flow-test.js`، دو بررسی تازه — ۱۰۵ بررسی):** ثبت دستهٔ `forwarder` با فیلدهایش در `meta` زیر `irx:provider:<id>` و صافی `kind`/`country`/`mode` پیش از Restart؛ بازخوانی دسته و پروفایل عمومی بی‌تماس پس از **Restart واقعی**.
- **Browser (`tools/browser-test.js`) ۴۳۵:** بی‌تغییر.

## ۴. CI

- **Run (Stage A):** `selftest`، `store-test`، `http-test` (با پنج بررسی تازه) و `stage-a-gap` ۱۵ سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۰۵** بررسی (دو بررسی تازه) سبز.
- **Browser:** `browser-test` **۴۳۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `157563038417` (run `51033429885`) روی `ac8ae69` **success** (1m 59s)؛ artifact `browser-shots` ۲۶ فایل، 3,457,858 بایت، ID `17536995473`، SHA256 `c4237c143fce5964162b997750d533c2df57d2989d388fdc5489ccc5e682440b`.
- **اجراهای سرخ و اصلاح:**
  - `d5601b5` (job `157558258249`) **failure**: متغیر محلی `mode` در `services.create` تابع `mode()` همان پرونده را سایه انداخته بود و هر ساخت درخواست خدمت «mode is not a function» می‌داد (`store-test`، `http-test`، `stage-b-pg`)؛ `ac8ae69` آن را `travel` نامید و CI سبز شد.

## ۵. جدول ۳۲۱

**۲۷۰ کامل (۸۴٫۱٪)، ۳۶ جزئی (۱۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی گردشده ۹۹٫۹). ردیف‌های تغییرکرده در این دور: **۵۳–۶۴، ۱۴۸ و ۱۵۰** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۴۸ ردیف** (۲۴ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ S3 دو ردیف (۶۷ و ۱۵۲) ماند. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست.
