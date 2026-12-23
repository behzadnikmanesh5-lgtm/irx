# IRX — گزارش دور ۸۳: بنر صفحهٔ اصلی و دسته‌های خدمات حمل و هوا (ردیف‌های ۱۴۱، ۱۴۲ و ۲۴۰)

این سند شاهد کار دور ۸۳ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۱۴۱** (تبلیغات و بنر صفحهٔ اصلی): رکورد بنر با جایگاه، روز شروع، روز پایان و مالک وجود نداشت.
- ردیف **۱۴۲** (تبلیغات خدمات حمل‌ونقل، هوایی و خدمات مرتبط): جایگاه‌های خدماتی و نمایش بنر در دسته‌های حمل و هوا وجود نداشت.
- ردیف **۲۴۰** (تبلیغات صفحهٔ اصلی برای کالاها و خدمات): نمایش عمومی بنر در صفحهٔ اصلی با افشای محدود (بی‌مالک، بی‌یادداشت و بی‌رکورد بیرون روزهای خود) و آزمون افشا وجود نداشت.

## ۲. پیاده‌سازی (Code)

- `server/banners.js` (جدید، ۳۰۸ سطر):
  - `PREFIX = "irx:banner:"`، `KEEP = 200`، `PLACEMENTS = home, freight, air`.
  - رکورد بنر: `id` (`BNR-`)، `title`، `placement`، `starts`، `ends`، `owner` (حساب مالک ثبت‌کننده)، `ownerRole`، `status` و `note` (خصوصی).
  - `create`: فقط با مالک (نقش `owner`، وگرنه ۴۰۳ `state:read`)، عنوان ≥۳ حرف، جایگاه از سه، روز شروع و پایان واقعی `YYYY-MM-DD`، پایان نه پیش از شروع؛ Audit `banner.create` با `recordTable:"banners"`، `source:"banner"`، `actor` و `role` حساب؛ رکورد و خط Audit در یک تراکنش (`db.writeMetaAudited`).
  - `remove`: فقط با مالک؛ ناشناس ۴۰۴ و بار دوم ۴۰۴؛ حذف رکورد و خط Audit در یک تراکنش؛ Audit `banner.remove`.
  - `list`: هر حساب واردشده با `state:read`؛ صافی جایگاه (بیرون سه ۴۰۰)؛ پاسخ با `placements` و `count` و رکوردهای کامل.
  - `publicRead`: بی‌نشست؛ جایگاه الزامی و روز صریح یا امروز (UTC)؛ فقط بنرهای `active` همان جایگاه که `starts ≤ day ≤ ends`؛ پاسخ `{ok, storage, count, filters:{placement, day}, items}`.
  - `publicView`: allow-list دقیقاً `{id, title, placement, starts, ends}` — بی `owner`، `status`، `note` یا هر فیلد دیگری.
- `server/store.js`: `banners.attach(pool)` در `init` و `attach(null)` در حالت بی‌پایگاه داده؛ `bannerList`، `bannerCreate`/`bannerRemove` (با `guarded`)، `bannerPublicRead`؛ `bannerDone` خط Audit را در حالت حافظه در صف Audit همین فرایند می‌نویسد (روی PostgreSQL در همان تراکنش `meta`).
- `server/index.js`: مسیر `GET/POST /api/banners` (GET با `reads` و `state:read`؛ POST با `authorized`/`sameOrigin`/سقف نوشتن و کنش‌های `create`/`remove`، کنش دیگر ۴۰۰، حذف بی‌`id` ۴۰۰)؛ مسیر عمومی `GET /api/public/banners` بی‌نشست.
- `server/rbac.js`: `["GET", "/api/banners", "state:read"]` و `["POST", "/api/banners", "state:read"]` (هیچ حق تازه‌ای به جدول نیامد).
- `irx-command.html`: گروه تازهٔ `gMarketing` در `NAV` با نمای `banners`؛ `ICON.banners`؛ واژه‌های دوزبانه در هر دو فرهنگ؛ `VIEWS.banners` (جدول بنرها با جایگاه/روزها/وضعیت/مالک و دکمهٔ `bn-remove|`، فرم `#bannerForm` با `#bnTitle`/`#bnPlacement`/`#bnStarts`/`#bnEnds`/`#bnNote`)؛ `bn-load` و `bn-remove|` در `roomClick`؛ wire فرم در `wireRooms` برای نمای `banners`.
- `index.html` و `app.js` و `styles.css`: بخش «Advertisements» در صفحهٔ اصلی (`#adverts` با `data-banner-placement="home"`) و دو دستهٔ خدماتی `data-banner-cat="freight"`/`"air"` در نوار خدمات با جایگاه هر کدام؛ `loadBanners()` هر جایگاه را از `/api/public/banners?placement=…` می‌خواند و فقط واژه‌های عمومی را با برچسب «Advertisement» نشان می‌دهد؛ دسته یا بخشی که بنری ندارد پنهان می‌ماند؛ خطای شبکه صفحه را نمی‌شکند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`):** بلوک همگام تازه (سه بررسی: جایگاه‌ها؛ allow-list `publicView`؛ مسیرها با حق `state:read` و مسیر عمومی بی‌حق و رشته‌های ایستای `index.js`/`store.js`/`irx-command.html`/`index.html`/`app.js`) و بلوک ناهمگام قواعد (ثبت فقط با مالک؛ ۴۰۰ جایگاه/عنوان/روز/ترتیب؛ نمایش عمومی با پنجرهٔ روز و جایگاه؛ افشا و allow-list؛ فهرست؛ برداشتن و ۴۰۴). خروجی چاپ‌شده ۱۱۰۴ و کد ۰.
- **HTTP (`tools/http-test.js`، ۱۰۲۵ → ۱۰۲۹؛ ۴ بررسی تازه):** GET بی‌نشست ۴۰۱ و GET حساب ۲۰۰؛ POST حساب فروش ۴۰۳ `state:read` «owner»؛ جایگاه/عنوان/روز/ترتیب بد و کنش بد و حذف بی‌`id` ۴۰۰؛ ثبت مالک ۲۰۰ با `BNR-`، `owner:"USR-OWNER"`، `status:"active"` و Audit `banner.create` (`table banners`، `source banner`)؛ نمایش عمومی فقط در جایگاه خود و روزهای خود (روز پیش از شروع ۰، روز شروع ۱، روز پایان ۱، روز پس ۰)، allow-list دقیقاً `ends,id,placement,starts,title` و بی‌یادداشت/بی‌مالک؛ جایگاه/روز بد و جایگاه خالی ۴۰۰؛ فهرست ۳ و Audit `banner.create`؛ برداشتن با ۴۰۳/۴۰۴، خروج از فهرست عمومی و Audit `banner.remove`.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۲۷ → ۱۳۰؛ ۳ بررسی تازه):** ثبت بنر صفحهٔ اصلی و هوایی پیش از Restart با مالک `USR-OWNER`؛ پس از Restart: فهرست ۲ بنر از `meta`، نمایش عمومی فقط در جایگاه و روزهای خود با allow-list و بی‌یادداشت/بی‌مالک، ردیف‌های `irx:banner:%` در `meta`؛ برداشتن و ردیف‌های `banner.create`/`banner.remove` در `audit_event`.
- **Browser (`tools/browser-test.js`، ۵۹۶ → ۶۱۶؛ ۱۰ بررسی تازه در هر اندازه — `bannersScenario` تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800):** ورود مالک، باز شدن نمای «بنرها» با فرم، ساخت بنر صفحهٔ اصلی و بنرهای حمل و هوا و بنر تاریخ‌گذشته و بنر آینده از فرم صفحه؛ صفحهٔ اصلی: بخش «Advertisements» فقط بنر صفحهٔ اصلی را نشان می‌دهد (نه بنرهای حمل/هوا/گذشته)، دستهٔ حمل و دستهٔ هوا هر کدام فقط بنر خودشان را (نه بنر صفحهٔ اصلی و نه بنر آینده)، بنر تاریخ‌گذشته و بنر آینده و یادداشت خصوصی جایی در صفحه نیستند، بی‌سرریز در هر دو اندازه و بی‌خطای کنسول.

## ۴. CI

- **اجرای سرخ پیش از سبز:**
  - `0ccab4e` (job `158172647901`، run `51209600871`) **failure** (4m 56s): فرم بنر در نمای فرمان سیم‌کشی نشده بود (`wireRooms` نمای `banners` را صدا نمی‌زد) و مرورگر ۲۰ بررسی بنر را نیاورد؛ Stage A، PostgreSQL و pg-flow سبز بودند.
- **`426ea4a` (job `158183611359`، run `51212866332`) success (2m 26s):**
  - Stage A: `selftest` **۱۱۰۴**، `store-test` سبز، `http-test` **۱۰۲۹**، `stage-a-gap` ۱۵.
  - `outbox-test` ۱۵، `offline-test` ۱۴.
  - `stage-b-pg` **۱۷۲**، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۳۰**.
  - `browser-test` **۶۱۶** (Chrome 159، تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)، `firefox-test` ۹۲.
  - artifact `browser-shots` **۳۶ فایل، 8,499,051 بایت** (ID `17611579035`، SHA256 `bb5ad7de614f63b2a5938f2bb638412ac3f8a32380acd57aa1b60812a7b9baa1`).

## ۵. جدول ۳۲۱

**۲۹۵ کامل (۹۱٫۹٪)، ۱۱ جزئی (۳٫۴٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. ردیف‌های تغییرکرده در این دور: **۱۴۱، ۱۴۲ و ۲۴۰** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۲۲ ردیف** (۵ مستقل + ۲ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ دستهٔ ۲ از ۵ به ۲ ردیف رسید. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر). بلوک ناهمگام `selftest` پس از خط چاپ شمارش اجرا می‌شود؛ همان قواعد در HTTP، PostgreSQL-Restart و مرورگر آزموده شدند. هیچ جایگاه پرداخت‌شده یا تعرفه‌ای در این دور ساخته نشد (ردیف ۱۳۹/۱۴۰ از پیش کامل بودند) و هیچ ردیف دیگری از نقشه باز یا بسته نشد.
