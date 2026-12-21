# IRX — گزارش دور ۷۲: محدودیت کشورها (ردیف ۲۳۴)

این سند شاهد کار دور ۷۲ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۲۳۴** (رعایت محدودیت‌های کشورها) از S2: پیش از این دور هیچ جایگاه سروری برای کشورهای محدودشده نبود؛ پرونده، پیشنهاد یا شرکت یک کشور تحریمی را نمی‌شناخت و فهرست کشورهای مجاز/ممنوع با دلیل و مسیر تجاری نداشت.

## ۲. پیاده‌سازی (Code)

- `server/restrictions.js` (جدید): رکورد هر کشور در `meta` زیر `irx:restriction:RST-<CC>` — کشور (کد دو حرفی کامل)، دلیل الزامی، مسیرهای اختیاری از همان چهار مسیر تجاری (`domestic`/`export`/`import`/`service`).
  - افزودن/برداشتن فقط توسط مالک و با شناسهٔ پایدار حساب؛ کشور تکراری ۴۰۹؛ فهرست با صافی `country`/`path` برای هر حساب واردشده؛ خط‌های Audit `restriction.add`/`restriction.remove`.
  - `screen({country, path})`: رکورد بی‌مسیر همهٔ مسیرها را می‌بندد و رکورد با مسیر فقط همان مسیر را؛ پاسخ رد `{ok:false, blocked:true, status:403, rule:"country-restricted", country, path, restricted, error:"country <CC> is restricted: <reason> (rule country-restricted)"}`؛ نبودِ رکورد کشور را باز می‌گذارد.
- `server/store.js`: `restrictionList`/`restrictionAdd`/`restrictionRemove` (پشت `guarded`) و `restrictionScreen` که رد را در Audit با `restriction.block`، `source:"restriction"`، رکوردِ ردشده و یادداشت قاعده ثبت می‌کند و بی‌آنکه پرونده را بسازد برمی‌گردد؛ `restrictions.attach(pool)` در init و reset؛ `requestOpen`: پرونده برای کشور مقصد یا مبدأ محدودشده با ۴۰۳ رد می‌شود.
- `server/rbac.js`: دو مسیر `GET/POST /api/restrictions` با `state:read` (نوشتن در ماژول فقط برای مالک است).
- `server/index.js`: مسیر `/api/restrictions` (GET/POST، `sameOrigin`، سقف نوشتن)؛ در `/api/parties` ساخت شرکت با کشور محدود و در `/api/action` ساخت پرونده و پیشنهاد با کشور پرونده با ۴۰۳ و قاعده رد می‌شود.

## ۳. آزمون‌ها

- **HTTP (`tools/http-test.js`، سه بررسی تازه در `ownerListsTest`):** فهرست با حساب واردشده خوانده می‌شود، بی‌نشست ۴۰۱ و نوشتن فروش ۴۰۳؛ دلیل خالی/کشور `ZYA`/مسیر `space` ۴۰۰؛ افزودن `ZY` با مسیر `export` ۲۰۰ و شناسهٔ `RST-ZY` و خط Audit `restriction.add`؛ تکراری ۴۰۹؛ رد پرونده، شرکت و هر دو کنش `/api/action` با ۴۰۳ و قاعدهٔ `country-restricted`؛ ثبت چهار خط `restriction.block` در `/api/audit`؛ برداشتن، پذیرش دوباره و ۴۰۴ دوباره.
- **PostgreSQL/Restart (`tools/stage-b-pg-flow-test.js`، دو بررسی تازه — ۱۰۰ بررسی):** نوشتن کشور `ZY` با مسیر `export` در `meta` زیر `irx:restriction:RST-ZY`، رد پرونده با قاعدهٔ `country-restricted` و خط‌های `restriction.add` و `restriction.block` در `audit_event`؛ سپس **Restart واقعی**: بازخوانی رکورد مقید با دلیلش، ادامهٔ رد ۴۰۳، برداشتن و باز شدن پرونده و Audit `restriction.remove`.
- **Browser (`tools/browser-test.js`):** بی‌تغییر (۴۱۵) چون این ردیف پنل رابط ندارد.
- **Run (`tools/selftest.js`) ۱۰۱۸:** بی‌تغییر و سبز.

## ۴. CI

- **Run (Stage A):** `selftest` ۱۰۱۸، `store-test`، `http-test` (با سه بررسی تازه) و `stage-a-gap` ۱۵ سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۰۰** بررسی (دو بررسی تازه) سبز.
- **Browser:** `browser-test` **۴۱۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `156744357458` (run `50792023594`) روی `71c533d` **success** (2m 9s)؛ artifact `browser-shots` ۲۶ فایل، 3,457,322 بایت، ID `17433448060`، SHA256 `1f0e6972c956902b85cdb4724782f037b3dd9e02536081f96a7abc3e2ccfba10`.
- **اجراهای سرخ و اصلاح:**
  - `ae26bd4` (job `156739899871`) **failure** در Stage A و pg-flow — کشور محدود ۴۰۳ می‌داد ولی خط Audit `restriction.block` نوشته نمی‌شد: `restrictionScreen` در `server/store.js` تابع `cleanText` را صدا می‌زد که در آن پرونده تعریف نشده بود و `ReferenceError` را `catch` خالی می‌بلعید؛ `71c533d` بریدن متن را مستقیم در همان پرونده انجام داد؛ CI سبز شد.

## ۵. جدول ۳۲۱

**۲۴۴ کامل (۷۶٫۰٪)، ۶۲ جزئی (۱۹٫۳٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی ۹۹٫۹). ردیف‌های تغییرکرده در این دور: **۲۳۴** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۷۴ ردیف** (۵۰ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست.
