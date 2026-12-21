# IRX — گزارش دور ۷۳: رجیستری یکپارچهٔ طرفین و تاکسونومی (ردیف‌های ۲۱، ۲۲، ۲۷، ۲۸، ۳۲ و ۴۹)

این سند شاهد کار دور ۷۳ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف‌های **۲۱** (دسته‌بندی تأمین‌کنندگان بر کشور)، **۲۲** (تفکیک تأمین‌کننده بر فعالیت و محصول)، **۲۷** (ساختار یکپارچهٔ کشور/محصول/شخص/فعالیت)، **۲۸** (تفکیک تأمین‌کننده/خریدار/ارائه‌دهنده)، **۳۲** (نام تجاری/مستعار در نمایش عمومی) و **۴۹** (نه فقط خریدار/تولیدکننده): رجیستری طرف فقط `buyer`/`supplier` داشت و ارائه‌دهنده/فورواردر نوع جدا و بی‌ارتباط با آن بود؛ کشور، دسته، محصول و فعالیت در هر خانواده (طرفین، درخواست‌ها، فهرست‌ها، پیشنهادها) با نوشتار و نام دیگری سنجیده می‌شد و صافی کشور/فعالیت/محصول در فهرست‌ها نبود؛ نام مستعار عمومی (`publicAlias`) هم در طرف و ویترین نبود.

## ۲. پیاده‌سازی (Code)

- `server/taxonomy.js` (جدید): چهار کلید `KEYS = ["country","category","product","activity"]`؛ `country` (بزرگ، ۶۰)، `word` (کوچک با فاصله‌های جمع‌شده)، `product` (۱۲۰)، `key(name, value)`؛ `products(list)` (نام محصول‌ها/شیءها، بی‌تکرار، ۶۰)؛ `of(record)` که چهار کلید هر خانواده را از فیلدهای خودش (یا `taxonomy` ذخیره‌شدهٔ پیشنهاد) می‌سازد؛ `filter(input)` (با `sector` به‌جای `activity`)؛ `named`/`matches`/`pick`. هیچ رکوردی را عوض نمی‌کند و روی فیلد غایب نمی‌شکند.
- `server/parties.js`: `KINDS = ["buyer","supplier","provider","forwarder"]` و `KIND_PREFIX` (`BUY`/`SUP`/`PRV`/`FWD`)؛ خطای نوع: «a party is a buyer, a supplier, a provider or a forwarder»؛ `publicAlias` و `activity` در ساخت و رکورد؛ `view` با `publicAlias`، `activity` و `taxonomy`؛ `list(who, doc, filters)` با صافی `kind` (نوع ناشناخته ۴۰۰) و چهار کلید پس از Scope (`sees`/`everything` دست‌نخورده) و پاسخ با `kinds` و `filters`.
- `server/request.js`: `category` و `activity` در ساخت و `EDITABLE`؛ پرونده در `taxonomy.of` هر چهار کلید را دارد.
- `server/listings.js`: `publicAlias` در `normalise`/`publicView`/`adminView`؛ `taxonomy` در `publicView`؛ صافی فهرست با `taxonomy.filter`/`matches` (جای مقایسهٔ خام کشور/دسته) و پاسخ با `filters`.
- `server/actions.js`: پیشنهاد در ساخت `taxonomy: taxonomy.of(پرونده)` را با خود دارد؛ `request-create` هم `category`/`activity` را می‌پذیرد.
- `server/showcase.js`: `publicAlias` در `PUBLIC_FIELDS`، `registration` و `viewFile` — کارت عمومی نام مستعار را نشان می‌دهد و نام شرکت/تماس/ایمیل همچنان بیرون است.
- `server/store.js`: `partyList` صافی‌ها را به `parties.list` می‌دهد؛ `requestOpen` `category`/`activity` را به موتور پرونده می‌رساند.
- `server/index.js`: `/api/parties` GET با `kind`/`country`/`category`/`product`/`activity` و پاسخ ۴۰۰ نوع نامعتبر؛ `/api/requests` GET با همان چهار کلید روی ردیف‌های `scope.visible` و افزودن `taxonomy` و `count`/`filters`؛ `/api/listings` GET با `product`/`activity`؛ `/api/public/showcase` با `country`/`category`/`product`/`activity` و پاسخ `count`/`filters`/`items`.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`) ۱۰۲۶ (هشت بررسی تازه):** یک نوشتار چهار کلید، چهار کلید در طرف/پرونده/فهرست/پیشنهاد، صافی و بی‌تغییر ماندن رکورد، رجیستری با چهار نوع و `publicAlias` و نوع نامعتبر، صافی طرف پس از Scope (حساب فروش پیش از پیوند هیچ و پس از پیوند فقط شرکت خودش، `contact: null`)، `category`/`activity` پرونده، `publicAlias` و `taxonomy` فهرست و صافی آن، چهار کلید پیشنهاد از پرونده‌اش.
- **HTTP (`tools/http-test.js`، شش بررسی تازه):** در `ownerListsTest` — ثبت خریدار/ارائه‌دهنده/فورواردر با شناسهٔ `BUY`/`PRV`/`FWD` و `publicAlias` و نوع نامعتبر ۴۰۰؛ صافی `/api/parties` با kind/کشور/محصول/فعالیت و Scope حساب فروش؛ پرونده با `category`/`activity` و صافی `/api/requests`؛ فهرست با `publicAlias` و `taxonomy` و صافی `/api/listings`؛ پیشنهاد با چهار کلید پرونده در `/api/state`؛ و در `round46Test` — صافی ویترین عمومی با کشور/دسته/محصول و نمایش `publicAlias` بی‌نام شرکت.
- **PostgreSQL/Restart (`tools/stage-b-pg-flow-test.js`، دو بررسی تازه — ۱۰۲ بررسی):** ثبت ارائه‌دهنده در `meta` زیر `irx:party:<id>` با `publicAlias` و صافی طرف و فهرست پیش از Restart؛ بازخوانی همان ردیف، نام مستعار و کلیدها و صافی‌ها پس از **Restart واقعی**.
- **Browser (`tools/browser-test.js`) ۴۱۵:** بی‌تغییر (این ردیف پنل رابط تازه ندارد).

## ۴. CI

- **Run (Stage A):** `selftest` ۱۰۲۶، `store-test`، `http-test` (با شش بررسی تازه) و `stage-a-gap` ۱۵ سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۰۲** بررسی (دو بررسی تازه) سبز.
- **Browser:** `browser-test` **۴۱۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI نهایی:** job `156766488952` (run `50798551953`) روی `f843639` **success** (1m 58s)؛ artifact `browser-shots` ۲۶ فایل، 3,457,800 بایت، ID `17436077799`، SHA256 `ed9ec5a5bbe4753e0307ed954f32c2f6465e9f8a353824cd2116f58a072d95f6`.
- **اجراهای سرخ و اصلاح:** این دور در اجرای نخست سبز شد (‏`f843639`، job `156766488952`).

## ۵. جدول ۳۲۱

**۲۵۰ کامل (۷۷٫۹٪)، ۵۶ جزئی (۱۷٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱ و جمع دقیق ۱۰۰٫۰ (جمع یک‌رقمی گردشده ۹۹٫۹). ردیف‌های تغییرکرده در این دور: **۲۱، ۲۲، ۲۷، ۲۸، ۳۲ و ۴۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۶۸ ردیف** (۴۴ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست.
