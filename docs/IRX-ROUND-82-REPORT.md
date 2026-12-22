# IRX — گزارش دور ۸۲: کمپین و هزینهٔ بازاریابی نماینده، دعوت بازار محلی و نمایش عمومی فقط با نام مستعار (ردیف‌های ۱۴۴، ۲۴۲ و ۲۴۳)

این سند شاهد کار دور ۸۲ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۱۴۴** (بازاریابی نماینده با هزینهٔ خود): کمپین بازاریابی نماینده برای هر نماینده، هزینهٔ آن به‌عنوان هزینهٔ خود نماینده (نه هزینهٔ IRX؛ چیزی پرداخت یا منتقل نمی‌شود) و جمع هر ارز به‌تنهایی وجود نداشت.
- ردیف **۲۴۲** (کمپین بازاریابی نماینده با نام مستعار): معرفی و دعوت بازار محلی که نماینده فقط برای کشور خود می‌فرستد، با نام شرکت خصوصی و نام مستعار عمومی، وجود نداشت.
- ردیف **۲۴۳** (بازاریابی نماینده با حفظ هویت): نمایش عمومی دعوت باید فقط نام مستعار، کشور، حوزه، کالا، وضعیت و روز را نشان دهد و هرگز نام شرکت، تماس، ایمیل، تلفن، نمایندهٔ پشت آن یا عنوان کمپین را افشا نکند؛ این حفاظت وجود نداشت.

## ۲. پیاده‌سازی (Code)

- `server/repmarketing.js` (جدید، ۶۲۳ سطر):
  - `PREFIX = "irx:repcampaign:"`، `INVITE_PREFIX = "irx:repinvite:"`، `KEEP_COSTS = 100`، `KEEP = 200`، `CHANNELS = event, referral, print, social, other`.
  - `create`: عنوان ≥۳ حرف، کانال از پنج، کشور دو حرفی (پیش از بریدن)، `repId` از Scope؛ `status:"active"`، `borneBy:"representative"`، `costs:[]`؛ Audit `marketing.create` (`recordTable:"rep_campaigns"`، `source:"marketing"`، `actor` و `role` حساب)؛ رکورد و خط Audit در یک تراکنش (`db.writeMetaAudited`)؛ پاسخ با `storage` و `audit`.
  - `cost`: مبلغ صحیح مثبت در کمینهٔ یکا، ارز سه حرفی، روز واقعی `YYYY-MM-DD`، مرجع و یادداشت؛ کمپین باید موجود (۴۰۴) و در Scope باشد (کمپین نمایندهٔ دیگر ۴۰۳ `records:own`)؛ هزینهٔ تکراری (مبلغ+ارز+روز+مرجع بی‌توجه به بزرگی/کوچکی) ۴۰۹ با `duplicate:true`؛ `totals` هر ارز را جدا جمع می‌زند و دو ارز هرگز جمع نمی‌شوند؛ Audit `marketing.cost`.
  - `invite`: کشور بازار باید کشور خود نماینده باشد (نماینده فقط بازار محلی خودش را دعوت می‌کند؛ بازاری دیگر ۴۰۳ `records:own`، مالک ۴۰۰)؛ کمپین اختیاری باید موجود (۴۰۴) و از همان نماینده باشد (۴۰۳/۴۰۰)؛ نام شرکت الزامی (≥۲)؛ ایمیل معتبر اختیاری؛ `alias` فقط نام عمومی است: فقط نام کامل شرکت از آن برداشته می‌شود (نام بی‌پسوند حقوقی از میان نام بلندتر بریده نمی‌شود)، ایمیل/تلفن/لینک/هندل با `showcase.redact` پاک می‌شود و اگر چیزی نماند نام خنثی «Local company (<CC>)» می‌نشیند؛ `status:"invited"`؛ Audit `marketing.invite` با `recordTable:"rep_invites"` و `source:"marketing"`؛ پاسخ با دعوت خصوصی، نمای عمومی و متن دعوت.
  - `publicView`: allow-list دقیقاً `{id, alias, country, region, product, status, at}` (نام مستعار/حوزه/کالا دوباره پاک‌سازی می‌شوند) — بی company، contact، email، phone، repId، عنوان کمپین یا یادداشت.
  - `messageFor`: متن دعوت با نام مستعار، کشور/حوزه و کالا، بی‌هیچ تماس مستقیم.
  - `publicRead`: بی‌نشست؛ صافی کشور (دو حرفی وگرنه ۴۰۰) و کالا؛ فقط وضعیت `invited`؛ تازه‌ترین اول؛ پاسخ `{ok, storage, count, filters, items}`.
  - `list`: Scope از `repScope` — نقش باید `rep:read` داشته باشد؛ حساب نماینده فقط خودش (`repId` دیگری ۴۰۳ `records:own`، بی‌`repId` ۴۰۳)؛ نقش `records:all` باید `repId` بنامد (۴۰۰) و ناشناس ۴۰۴؛ نمایندهٔ تعلیق/پایان `withheld` و فهرست خالی؛ صافی کشور/کانال پس از Scope؛ پاسخ با شمارش‌ها و فهرست‌ها.
  - `load()` در هر فراخوانی هر دو پیشوند را از `meta` می‌خواند (بدون حافظهٔ چسبیده به فرایند)؛ `attach(pool)`/`forget()`.
- `server/index.js`: مسیر تازهٔ `GET/POST /api/rep-marketing` — GET با `reads` و `rep:read`، POST با `records:write` برای هر سه کنش `create`/`cost`/`invite` (کنش بیرون سه ۴۰۰، تکراری ۴۰۹، خطای ۵۰۰)؛ مسیر عمومی تازهٔ `GET /api/public/rep-invites` بی‌نشست (۴۰۵/۴۰۰/۵۰۰).
- `server/rbac.js`: `["GET", "/api/rep-marketing", "rep:read"]` و `["POST", "/api/rep-marketing", "records:write"]` (هیچ حق تازه‌ای به جدول نیامد).
- `server/store.js`: `repmarketing.attach(pool)` در `init` و `attach(null)` در حالت بی‌پایگاه داده؛ `repMarketingList`، `repMarketingCreate`/`Cost`/`Invite` (با `guarded`) و `repMarketingPublic`؛ `marketingDone` خط Audit را در حالت حافظه در صف Audit همین فرایند می‌نویسد (روی PostgreSQL در همان تراکنش `meta` نوشته می‌شود).
- `irx-reps.html`: بخش «بازاریابی نماینده» (`#marketingBox`، `#myMarketing`) با سه فرم کمپین/هزینه/دعوت (`#createCampaign`، `#addCost`، `#createInvite` و میدان‌های آن‌ها، `#mkRepId` برای مالک)؛ `renderMarketing()` — کمپین‌ها با هزینه‌ها، جمع هر ارز و «paid by the representative»، دعوت‌ها با نام مستعار/شرکت/تماس/کمپین و پیوند فهرست عمومی `/api/public/rep-invites`، حالت‌های خالی و withheld و خطا؛ `load()` فهرست بازاریابی را فقط برای حساب دارای `repId` یا `records:all` می‌خواند؛ `renderDash` کشور دعوت را از کشور نماینده پیش‌پر می‌کند؛ برچسب‌ها دوزبانه.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`):** چهار بررسی همگام (فهرست کانال‌ها؛ allow-list `publicView` و نبود company/contact/email/phone/repId/campaign/note؛ متن `messageFor`؛ مسیرها با حق `rep:read`/`records:write`، مسیر عمومی بی‌حق، و رشته‌های ایستای `index.js`/`store.js`/`irx-reps.html`) و بلوک ناهمگام قواعد (کمپین فقط برای نمایندهٔ فعال و با حق، Scope `repScope`، هزینهٔ صحیح/ارز/روز/تکراری و جمع اُرزها، دعوت بازار محلی خود و نام مستعار، فهرست خود/دیگر/تعلیق، فهرست عمومی و صافی‌ها). خروجی CI ۱۱۰۱ بررسی چاپ‌شده و کد ۰.
- **HTTP (`tools/http-test.js`، ۱۰۱۷ → ۱۰۲۵؛ ۸ بررسی تازه):** کمپین مالک برای نمایندهٔ فعال و نماینده برای خود ۲۰۰، بی‌نماینده ۴۰۰، ناشناس ۴۰۴، ثبت‌نشده ۴۰۰، کانال/کشور بد ۴۰۰، نماینده نام‌بردن دیگری ۴۰۳ `records:own`؛ حساب بی‌پیوند (فروع `sales` بی‌`repId`) ۴۰۳ `records:own` با «not linked»؛ هزینه‌ها — اعشار `12.5`، ارز `US`، روز `2026-02-30` ۴۰۰، ارز خارجی ۴۰۳، ۱۲۵۰۰ دلار ۲۰۰ و `costCount 1`، تکرار ۴۰۹ `duplicate`، ۳۰۰۰ یورو ۲۰۰ و جمع‌های EUR ۳۰۰۰ و USD ۱۲۵۰۰ جدا؛ دعوت‌ها — بی‌شرکت ۴۰۰، ایمیل بد ۴۰۰، کشور `UAE` ۴۰۰، کشور دیگر نماینده ۴۰۳، مالک با کشور دیگر ۴۰۰، کمپین نمایندهٔ دیگر ۴۰۳، کمپین ناشناس ۴۰۴، دعوت معتبر ۲۰۰ با نام مستعار «HTTP Local Partner» و نمای عمومی بی‌شرکت/تماس/ایمیل/تلفن؛ نام مستعار «HTTP Local Co http.local.buyer@example.com +971 50 000 1234» → «Local company (AE)»؛ فهرست نماینده (۲ کمپین، ۲ دعوت، دیگری نیست)، `repId` دیگری ۴۰۳، فهرست نمایندهٔ غیرفعال (inactive) خالی با `withheld`، فهرست مالک ۳ کمپین با صافی‌های کشور/کانال و ۴۰۰؛ فهرست عمومی بی‌نشست (همه ۲، `AE` ۲، `TR` ۰، `UAE` ۴۰۰، allow-list دقیق)؛ Audit `marketing.create`/`marketing.cost`/`marketing.invite` با `recordId`/`source`/`actor`/`role`.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۲۳ → 127؛ ۴ بررسی تازه):** پیش از Restart (بلوک پایان ۱۲e): کمپین نمایندهٔ `AE`/`Gulf`، هزینهٔ ۲۵۰۰ دلار و دعوت «PG Local Partner» با شرکت خصوصی و نام مستعار عمومی؛ پس از Restart (بلوک ۱۲f): خواندن همان کمپین/هزینه/دعوت از `meta`، کمپین و هزینهٔ ۱۲۰۰ یورو و دعوت «PG Gulf Local Partner» برای نمایندهٔ TR (با نام‌بردن `repId` از سوی مالک)، Scope هر کدام (`own` برای نماینده و ۴۰۳ برای دیگری، `all` برای مالک با `repId`)، فهرست عمومی هر دو کشور فقط با نام مستعار و allow-list، ردیف‌های `irx:repcampaign:%`/`irx:repinvite:%` در `meta` و ردیف‌های `marketing.create`/`marketing.cost`/`marketing.invite` در `audit_event`.
- **Browser (`tools/browser-test.js`، ۵۸۴ → ۵۹۶؛ ۶ بررسی تازه در هر اندازه — تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800):** بخش بازاریابی باز با «no campaign yet»؛ ساخت کمپین از فرم صفحه؛ ثبت هزینه و نمایش «12500 USD» و مرجع؛ ثبت دعوت و نمایش نام مستعار و شرکت در صفحه؛ فهرست عمومی `?country=<CC>` فقط نام مستعار و بی‌شرکت/ایمیل/تلفن/repId/عنوان؛ `GET /api/rep-marketing?repId=<دیگری>` ۴۰۳ `records:own`؛ بی‌خطایی کنسول جز ۴۰۰ و ۴۰۳ عمدی.

## ۴. CI

- **اجراهای سرخ پیش از سبز:**
  - `bbcd321` (job `158096785593`، run `51187222340`) **failure** (2m 38s): `http-test` — نام مستعار «HTTP Local Partner» با برداشتن نام بی‌پسوند شرکت («HTTP Local») به «Partner» کوتاه می‌شد و «PG Local Partner»/«PG Gulf Local Partner» نیز؛ `stage-b-pg-flow` سه بررسی همان کوتاه‌شدن نام مستعار؛ `browser-test` سبز (نام مستعار «Browser Local Partner phone» با شرکت «Browser Local Company phone» کوتاه نمی‌شد).
  - `26f7813` (job `158100725927`، run `51188367978`) **failure** (2m 28s): نام مستعار فقط با نام کامل شرکت بریده می‌شود و `http-test` و مرورگر سبز شدند؛ `stage-b-pg-flow` یک بررسی: هزینهٔ ۱۲۰۰ یورویی مالک روی کمپین نماینده بی‌نام‌بردن `repId` ۴۰۰ گرفت و جمع یورو خالی ماند.
  - `83b2f06` (job `158104831321`، run `51189564395`) **success** (2m 31s):
    - Stage A: `selftest` **۱۱۰۱**، `store-test` سبز، `http-test` **۱۰۲۵**، `stage-a-gap` ۱۵.
    - `outbox-test` ۱۵، `offline-test` ۱۴.
    - `stage-b-pg` **۱۷۲**، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۲۷**.
    - `browser-test` **۵۹۶** (Chrome 159، تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)، `firefox-test` ۹۲.
    - artifact `browser-shots` **۳۴ فایل، 5,435,698 بایت** (ID `17603272424`، SHA256 `50d58f9e1821d09f8be9f877a982f844eb719eae02e772edb4c3a2c8e670633e`).

## ۵. جدول ۳۲۱

**۲۹۲ کامل (۹۱٫۰٪)، ۱۴ جزئی (۴٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۱۰۰٫۰. ردیف‌های تغییرکرده در این دور: **۱۴۴، ۲۴۲ و ۲۴۳** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۲۵ ردیف** (۵ مستقل + ۵ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ دستهٔ ۲ از ۸ به ۵ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی، پرداخت و انتقال پول انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر). بلوک ناهمگام `selftest` پس از خط چاپ شمارش اجرا می‌شود؛ همان قواعد در HTTP، PostgreSQL-Restart و مرورگر آزموده شدند.
