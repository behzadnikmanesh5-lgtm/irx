# IRX — گزارش دور ۸۶: ذخیرهٔ پیشنهاد کشف برای پیگیری

این سند شاهد کار دور ۸۶ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- موتور کشف داخلی (دور ۸۵) پیشنهاد شرکت و رکورد باز را در همان لحظه نشان می‌داد، ولی هیچ‌جا نمی‌ماند: مالک با بستن صفحه پیشنهاد را از دست می‌داد و راهی نبود که یک شرکت یا یک پروندهٔ باز را با یادداشت و روزِ پیگیری در صفحهٔ فرمان نگه دارد. این ویژگی تازه **فرارودی جدول ۳۲۱** است (یکی از ۲۴ بند نقشهٔ کار، نه یکی از ۳۲۱ ردیف).

## ۲. پیاده‌سازی (Code)

- `server/discoverysaves.js` (جدید، ۳۲۷ سطر) — فهرست ذخیرهٔ پیشنهادهای کشف، قواعد و ماندگاری در یک جا:
  - `PREFIX = "irx:dsv:"`، `KINDS = party, case, listing`، `KEEPERS = owner, manager`، `KEEP = 200`، `NOTE_MAX = 300`.
  - `every()`/`load()`/`persist()` روی `meta` با `db.readMeta`/`db.writeMetaAudited`، تا رکورد پس از Restart از پایگاه داده خوانده شود؛ در حالت حافظه یک نسخه در همان پروسه.
  - `suggestion(kind, refId, sources)`: پیشنهادی که موتور کشف نشان می‌دهد — شرکت رجیستری که ردشده یا معلق نباشد (رجیستری با خوانندهٔ داخلی، بی تماس)، پروندهٔ باز (نه بسته/لغوشده)، فهرست منتشرشده (نه پیش‌نویس)؛ کالا و کشور از `server/taxonomy.js`.
  - `view()` — allow-list دقیق ۱۳ کلید `{id, kind, refId, title, country, product, note, day, status, owner, ownerRole, created, updated}`؛ هیچ تماس، ایمیل یا تلفنی در رکورد و پاسخ نیست.
  - `create`: فقط `owner` یا `manager` (نقش دیگر ۴۰۳ `records:all`)؛ نوع بیرون سه ۴۰۰؛ `refId` نبود ۴۰۰؛ یادداشت کوتاه‌تر از ۲ حرف ۴۰۰؛ روز واقعی `YYYY-MM-DD` (وگرنه ۴۰۰)؛ پیشنهاد ناموجود ۴۰۴؛ **یکتایی**: همان نوع و همان رکورد بار دوم ۴۰۹ `duplicate` با `saved` ردیف موجود، و `claims` هم‌زمانی برای دو ذخیرهٔ هم‌زمان؛ Audit `discovery.save` با `recordTable:"discovery_saves"` و `source:"discovery"`.
  - `remove`: فقط `owner` یا `manager`؛ ناشناس/بار دوم ۴۰۴؛ حذف رکورد (`db.deleteMeta`) و خط Audit (`discovery.unsave`، `db.appendAudit`) در یک تراکنش.
  - `list`: هر نقشی که همهٔ ردیف‌ها را می‌خواند (`records:all`) — تازه‌ترین نخست، `count` و تا ۲۰۰ ردیف؛ بی‌نشست ۴۰۳ در ماژول (۴۰۱ در مسیر).
  - `forget()` برای آزمون‌ها.
- `server/store.js`: `discoverysaves.attach(pool)`/`attach(null)`؛ `discoverySaveList`، `discoverySaveCreate` (با `guarded`؛ `parties.list({ role: "system" })`، `snapshot().data.requests` و `listings.everyListing()` را به ماژول می‌دهد) و `discoverySaveRemove` (با `guarded`)؛ `discoverySaveDone` برای صف Audit در حالت حافظه؛ صادرات `discoverySaveList`/`discoverySaveCreate`/`discoverySaveRemove`.
- `server/index.js`: مسیر `GET/POST /api/discovery-saves` پیش از `/api/matching` — ۴۰۵، ۴۰۱، `refuses(req, res, "records:all")`؛ GET فهرست؛ POST با `authorized`/`sameOrigin`/سقف نوشتن/JSON؛ کنش `save` یا `remove` (دیگر ۴۰۰)، حذف باید `id` نام ببرد (۴۰۰)؛ پاسخ ۲۰۰/۴۰۰/۴۰۴/۴۰۹/۵۰۰.
- `server/rbac.js`: `["GET", "/api/discovery-saves", "records:all"]` و `["POST", "/api/discovery-saves", "records:all"]` (هیچ حق تازه‌ای نیامد؛ فقط مالک یا مدیر در خود ماژول ذخیره و برمی‌دارد).
- `irx-command.html`: در نمای `opportunities` پنل سوم «پیگیری‌های ذخیره‌شدهٔ کشف» — `#dsvForm` با `#dsvKindIn` (party/case/listing)، `#dsvRefIn`، `#dsvNoteIn`، `#dsvDayIn` و دکمهٔ ذخیره؛ `#dsvOut` جدول ذخیره‌ها (نوع، شناسهٔ رکورد، پیشنهاد، کشور، کالا، یادداشت، روز، ذخیره‌کننده و نقش، دکمهٔ `data-room-act='dsv-remove|<id>'`)، دکمهٔ `dsv-load`؛ `dsvKindName`، `dsvOut`؛ `dsv-load` و `dsv-remove|` در `roomClick`؛ wire فرم در `wireRooms`؛ واژه‌های دوزبانه در هر دو فرهنگ (`dsvTitle` … `dsvNone`).
  - اصلاح کوچک صفحه: `gate()` پس از پاسخ `/api/auth/me` صفحه را دوباره می‌کشد (`render()`)، تا نمایی که فرمِ نقش را از `state.server` می‌خواند (بنرها، بازار، سیاست) پس از ورود بی‌فرم نماند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، **۱۱۳۲** بررسی سبز؛ ۸ بررسی تازه در بلوک دور ۸۶):** سه نوع و دو نقش و پیشوند؛ رد نوع/نبود شناسه/پیشنهاد ناشناس/شرکت معلق/پروندهٔ بسته/فهرست پیش‌نویس/یادداشت خالی/روز نامعتبر؛ فقط مالک یا مدیر (فروش و ناشناس 403؛ نقش `trade` که `records:all` دارد فهرست را می‌خواند ولی ذخیره‌اش 403)؛ ذخیرهٔ شرکت با یادداشت و روز، allow-list دقیق ۱۳ کلید و بی‌تماس/ایمیل/تلفن، Audit `discovery.save`؛ یکتایی (۴۰۹ با شناسهٔ ردیف موجود، شمارش ۳)؛ پرونده و فهرست با کالا و کشور؛ خواندن فهرست با نقش `trade`، برداشتن با مدیر، بار دوم ۴۰۴، ناشناس ۴۰۴، شمارش ۲؛ بررسی‌های ایستای مسیر/استور/صفحه (`/api/discovery-saves`، `dsvForm`، `dsvOut()`، `dsv-load`، `dsv-remove|`، `dsvNoteIn`، `dsvDayIn`).
- **HTTP (`tools/http-test.js`، **۱۰۴۴**؛ ۶ بررسی تازه در `collectionLedgerTest`):** حساب فروش ۴۰۳ (ذخیره و فهرست)، ناشناس ۴۰۱؛ نوع/روز/یادداشت/کنش بد ۴۰۰، پیشنهاد ناشناس ۴۰۴؛ دعوت یک مدیر با احرازگر خودش از نشانی جدا (`x-forwarded-for: 203.0.113.62` تا سهمیهٔ ده‌تایی مسیر پذیرش برای حساب‌های پیشین دست‌نخورده بماند) و ورودش؛ مدیر پروندهٔ باز را با یادداشت و روز ذخیره می‌کند (`ownerRole:"manager"`، بی‌تماس)؛ مالک شرکت را ذخیره می‌کند (`Rafsanjan Union`)؛ ذخیرهٔ دوم ۴۰۹ با همان شناسه؛ فهرست ۲ ردیف و بی‌تماس؛ مدیر پرونده را برمی‌دارد ۲۰۰، بار دوم ۴۰۴، مالک شرکت را برمی‌دارد ۲۰۰، فهرست خالی (۰).
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، **۱۳۴**؛ ۳ بررسی تازه):** ذخیرهٔ پیشنهاد شرکت پیش از Restart واقعی؛ پس از Restart خواندن از `meta` (`irx:dsv:<id>`) و فهرست با `count:1` و همان یادداشت/روز/`USR-OWNER` و بی‌تماس؛ ذخیرهٔ دوم ۴۰۹، حساب نماینده (نقش فروش) ۴۰۳؛ برداشتن ۲۰۰، ردیف از `meta` و فهرست می‌رود، و هر دو خط Audit (`discovery.save` و `discovery.unsave` با `record_table:"discovery_saves"`, `source:"discovery"`, `actor:"USR-OWNER"`) در `audit_event` هست.
- **Browser (`tools/browser-test.js`، **۶۲۴**؛ ۲ بررسی تازه در هر اندازه — تلفن ۴۳۰×۹۳۲ و دسکتاپ ۱۲۸۰×۸۰۰):** در نمای «فرصت‌ها» پیشنهاد شرکتِ ساخته‌شده با `#dsvForm` و یادداشت و روز ذخیره می‌شود، ردیف با یادداشت و روز دیده می‌شود، پاسخ `/api/discovery-saves` یک ردیف و بی‌کلید تماس/ایمیل/تلفن است، بی‌خطا و بی‌سرریز؛ سپس دکمهٔ برداشتن همان ردیف از صفحه زده می‌شود و فهرست خالی می‌شود، بی‌خطا و بی‌سرریز.
- `tools/store-test.js` سبز (بی‌تغییر)، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **اجرای سرخ پیش از سبز:**
  - `b4ba023` (job `158508642647`، run `51310654254`) **failure** (3m 3s):
    - `http-test`: مسیر `/api/accounts/accept` سهمیهٔ ده‌تایی در ساعت را با `/api/assistant` شریک است؛ دو پذیرش تازهٔ مدیر از 127.0.0.1 سهمیه را پر کرد و پذیرش مالک دوم ۴۲۹ شد و بررسی‌های پس از آن ۴۰۱/۴۰۳. با `x-forwarded-for: 203.0.113.62` برای پذیرش و ورود مدیر رفع شد.
    - `browser-test`: «بنرها/تلفن» فرم `#bannerForm` را نداشت، چون `state.server` از `/api/auth/me` پس از کشیدن نمای هش می‌رسید و صفحه دوباره کشیده نمی‌شد. با `render()` در `gate()` پس از پاسخ سرور رفع شد.
- **`b7382e7` (job `158532360435`، run `51317613905`) success (2m 44s):**
  - Stage A: `selftest` **۱۱۳۲**، `store-test` سبز، `http-test` **۱۰۴۴** (از ۱۰۳۸ + ۶ بررسی تازه)، `stage-a-gap` ۱۵.
  - `outbox-test` ۱۵، `offline-test` ۱۴.
  - `stage-b-pg` **۱۷۲**، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۳۴**.
  - `browser-test` **۶۲۴** (Chrome 159، تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)، `firefox-test` ۹۲.
  - artifact `browser-shots` **۳۶ فایل، 8,501,782 بایت** (ID `17655987493`، SHA256 `ec4272bd002833f427d72c330b80b6ea653feeebcd6bbac4bd9d48ebfdbb08d9`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست (یکی از ۲۴ بند نقشهٔ کار) و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰ مستقل + ۰ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته) بی‌تغییر. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. فهرست ذخیره‌ها هیچ تماسی از شرکت‌ها نگه نمی‌دارد و رجیستری با خوانندهٔ داخلی خوانده می‌شود؛ موتور کشف وزن یادگرفته‌شده یا تماس بیرونی ندارد. Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
