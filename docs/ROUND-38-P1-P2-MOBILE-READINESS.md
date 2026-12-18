# IRX — گزارش دور ۳۸: تثبیت Stage B، تطبیق P1→P2، داشبورد موبایل و آمادگی انتشار

این گزارش تنها گزارش پایانی این درخواست است. Stage B بازگشایی نشد و
اصلاح‌های تأییدشدهٔ آن حفظ شدند؛ هیچ Merge، Push به `main`، Deploy،
Preview publish، Secret change یا Migration روی دیتابیس واقعی انجام نشد.

## ۱. کارهای واقعاً انجام‌شده و Commitها

| Commit | کار |
|---|---|
| `9c1a585` | داشبورد تلفن به دو پنل (پنهان‌کردن نوار Pipeline، نقشه/دستیار، نمودارها و پل ارتباطات در ≤۷۶۰px)؛ `contact-channel` در `scope.CHANGES` (حساب محدود می‌تواند کانال مخاطب خودش را بردارد)؛ ۲۴ بررسی تازه در `tools/stage-b-pg-test.js` (آرشیو، حذف/بازیابی پرونده و مخاطب، تغییر وضعیت خریدار/وظیفه، ماتریس مجوزهای API، `/api/migration-status`، ماندگاری پس از Restart، سازگاری ردیف قدیمی)؛ `commandScenario` در `tools/browser-test.js` (ورود مالک از دروازهٔ سرور، اندازه‌گیری داشبورد و RTL در هر دو اندازه، اسکرین‌شات). |
| `a89f89b` | رفع ایرادهای واقعی که CI همان commit پیدا کرد: پنهان‌کردن نوار Pipeline برای رسیدن به دو پنل؛ `min-height:24px` روی سوییچ دستگاه (۲۳px بود)؛ favicon (`data:,`) در `irx-command.html` (خطای ۴۰۴ کنسول)؛ آزمون WebGL پیش از ساخت renderer (خطای کنسول در headless بدون WebGL)؛ اصلاح آزمون برای صفحهٔ ورودی RTL دروازه و پاسخ `answer` در `contact-channel`. |
| `9c35728` | رفع ایراد CSS: آکولاد `@media (max-width:760px)` جابه‌جا بود؛ با اصلاح آن سوییچ دستگاه و قاعدهٔ ریل/دکمهٔ منو در دسکتاپ هم اعمال شد (در iOS-WebKit دسکتاپ: دکمهٔ منو پنهان، سوییچ با استایل، ریل ۲۳۶px، سرریز صفر). |

Commit‌های مستندات این دور جداگانه ثبت شده‌اند. فایل‌های کد تغییریافته:
`irx-command.html`، `server/scope.js`، `tools/browser-test.js`،
`tools/stage-b-pg-test.js`.

## ۲. آزمون‌های اجراشده و نتایج واقعی

CI نهایی: commit `9c35728`، run `50204786930`، job `154834493687` —
**success** (1m5s)، Node `v22.24.0`.

| آزمون | نتیجهٔ واقعی |
|---|---|
| `selftest.js` | 903 بررسی، exit 0 |
| `store-test.js` | exit 0 (شامل خط KNOWN GAP) |
| `http-test.js` | 729 بررسی، exit 0 |
| `stage-a-gap-test.js` | 15 بررسی، exit 0 |
| `outbox-test.js` / `offline-test.js` | 15 / 13، exit 0 |
| `stage-b-pg-test.js` | **84 بررسی روی PostgreSQL واقعی** (پایگاه موقت `irx_test`، migrationهای 001–005 اعمال، ۴۶ جدول)، exit 0؛ log موتور PostgreSQL: `ERROR: stage b rollback test` و `ERROR: relation "audit_event" does not exist` (اثبات Rollback و مسیر جدول ناموجود) |
| `browser-test.js` | **121 بررسی** در Chrome `159.0.8154.58`، هر دو اندازه؛ خروجی log: تلفن `screens=1, height=932, panels=2, kpiCols=2`؛ فارسی تلفن `screens=1, panels=2`؛ دسکتاپ `screens=1.66, height=1331, panels=9, kpiCols=5`؛ فارسی دسکتاپ `screens=1.97, panels=9` |
| Artifact `browser-shots` | ۱۰ فایل، 1,479,045 بایت، ID `17185674624` |

آزمون‌های ICD جدید در `stage-b-pg-test.js` برای معیارهایی که ذکر کردید:

- **مالکیت و جداسازی**: هر حساب فقط ردیف‌های خودش را در `/api/state`،
  `/api/requests` و `/api/messages` می‌بیند؛ ۴۰۳ روی ردیف دیگری در ویرایش،
  آرشیو، حذف/بازیابی، پیشروی خریدار، پایان وظیفه و برداشتن کانال.
- **CRUD**: ساخت/خواندن/ویرایش پرونده (Stage B)، ساخت/خواندن/حذف/بازیابی
  مخاطب، ساخت/پیشروی خریدار، ساخت/پایان وظیفه.
- **تغییر وضعیت**: `buyer-advance` → `verified` و `task-done` → `done`.
- **آرشیو**: `request-archive`/`request-unarchive` با پرچم و زمان و بدون
  ردیف سطل آشغال.
- **حذف/بازیابی**: `request-delete`/`request-back` و
  `contact-delete`/`contact-back` با همان شناسه و پرچم‌ها.
- **ماندگاری پس از Restart**: همهٔ موارد بالا پس از توقف و بالا آمدن پروسهٔ
  دوم روی همان Postgres خوانده شدند.
- **سازگاری دادهٔ قدیمی**: ردیف `requests` با `note` سادهٔ بدون نشانگر و
  `owner_id NULL` پس از Restart برای مالک با همان متن خوانده شد، برای حساب
  محدود پنهان و غیرقابل تغییر بود، و پس از بازنویسی‌های بعدی متن یادداشت
  حفظ و `owner_id` همچنان `NULL` ماند.
- **مجوزهای API**: ماتریس ۱۵ مسیر برای بی‌نشست/فروش/تأمین‌کننده/مالک؛
  `/api/migration-status` برای مالک ۲۰۰ با پنج `applied@` و برای فروش ۴۰۳.

## ۳. بررسی محیط Preview (فقط خواندن؛ بدون publish)

`/api/health` روی `https://bazaar-export-8a2u--preview.freemilk.app` (واقعی):
`storage:"postgres"`، `version:31`، `env:"preview"`، `sandboxed:true`،
`blocked:false`، `dev:"8f145d2f58"`، `pool:true`، `trade/road/cost/owner:true`،
`ownerIndexes:{present:5,expected:5}`، `outbox.durable:true`، `writes:0`،
`saves:0`، `started:"2026-12-18T01:30:32.906Z"`.

- **اتصال به PostgreSQL**: برقرار است (storage=postgres، pool=true) و
  ستون‌ها/ایندکس‌های ۰۰۴/۰۰۵ در همان پایگاه دیده می‌شوند (owner=true،
  ownerIndexes 5/5، trade/road/cost=true).
- **وضعیت Migrationها**: `/api/migration-status` بدون نشست مالک ۴۰۱ داد؛
  رکورد پنج فایل بدون نشست خوانده نمی‌شود. شواهد health می‌گوید ۰۰۱–۰۰۵ در
  آن پایگاه اعمال شده‌اند.
- **ذخیره/بازیابی داده در Preview**: بدون نشست مالک، فقط خواندن‌های عمومی و
  `/api/state` (۴۰۱) آزموده شد؛ نوشتن/بازیابی روی Preview انجام نشد (اثر
  روی دادهٔ واقعی dev، بدون مجوز مالک).
- **صفحه‌های Stage B روی Preview**: build منتشرشده قدیمی است:
  `irx-portal.html` و `irx-supplier.html` بارگذاری شدند (نسخهٔ قدیمی)،
  `irx-company.html` پاسخ **Not found** داد → صفحه‌های Stage B روی Preview
  تا انتشار مجاز بعدی دیده نمی‌شوند.

## ۴. داشبورد موبایل و شواهد تصویری/واقعی رابط

اندازه‌گیری در **WebKit/Safari همین iPhone** (مرورگر برنامهٔ FreeMilk) روی
commit `9c35728` از مسیر `raw.githack.com` (حالت ایستا، بدون سرور):

| مورد | نتیجه |
|---|---|
| داشبورد تلفن ۴۳۰×۹۳۲ | `inner 430`، `scroll 932` (۱ صفحه)، `width 430`، `bodyW 430`، `kpiCols 2`، پنل‌ها: **۲** («منتظر اقدام شما»، «هستهٔ تجاری و شبکه»)، کنترل زیر ۲۴px: هیچ، سوییچ دستگاه ۲۴px |
| داشبورد فارسی RTL (تلفن) | `lang fa`، `dir rtl`، ۱ صفحه، ۲ پنل، بدون سرریز |
| داشبورد دسکتاپ ۱۲۸۰ | `inner 1280`، `scroll 1343` (۱٫۶۸ صفحه)، `width 1280`، `kpiCols 5`، پنل‌ها ۹، ریل ۲۳۶px، دکمهٔ منو `none`، سوییچ دستگاه با استایل |
| `irx-company.html` (۴۳۰، WebKit) | فرم ورود، `width 430`، favicon، پنل تودرتو ۰، کنترل‌ها ۲۸–۴۳px |
| `irx-portal.html` (۴۳۰، WebKit) | فرم ورود، سوئیچ فارسی `dir rtl` با `aria-pressed=true`، `width 430`، کنترل زیر ۲۴px: هیچ |
| `irx-supplier.html` (۴۳۰، WebKit) | فرم ورود، سوئیچ فارسی `dir rtl` با `aria-pressed=true`، `width 430`، کنترل زیر ۲۴px: هیچ |

تصاویر ذخیره‌شده در Artifactهای همین چت (مسیر `/scratchpad/screenshots/`):
`final-phone-dashboard-at-commit-9c35728-in-iphone-webkit-5-f.jpg` (تلفن،
انگلیسی)، `current-phone-dashboard-in-iphone-webkit-persian-rtl.jpg` (تلفن،
فارسی RTL)، `current-phone-dashboard-in-iphone-webkit-430x932-5-figures-t.jpg`
(تلفن، از commit والد)، `desktop-command-dashboard-in-ios-webkit-1280-the-wide-arrang.jpg`
(دسکتاپ، پیش از اصلاح آکولاد)،
`desktop-command-dashboard-current-commit-ios-webkit-1280-rai.jpg` (دسکتاپ
پس از اصلاح)، `irx-company-html-in-iphone-webkit-430-px-signed-out-sign-in-.jpg`،
`irx-portal-html-in-iphone-webkit-430-px-persian-rtl-sign-in.jpg` و
Artifact CI `browser-shots` (۱۰ فایل، شامل `command-phone.png`،
`command-desktop.png`، `command-fa-phone.png`، `company-*.png`،
`supplier-*.png`، `portal-*.png`).

## ۵. تفاوت ادعا، بررسی کد و تأیید اجرایی

- **تأیید اجرایی (CI، همین دور)**: مالکیت/جداسازی و مجوزهای API روی
  PostgreSQL واقعی؛ آرشیو، حذف/بازیابی، CRUD مخاطب/پرونده/خریدار/وظیفه،
  ماندگاری Restart، سازگاری ردیف قدیمی، Rollback، جدول‌های ناموجود،
  `/api/migration-status`؛ داشبورد تلفن/دسکتاپ و RTL در Chrome؛ سه صفحهٔ
  Stage B در Chrome.
- **تأیید WebKit (اجرا در مرورگر همین دستگاه، حالت ایستا)**: رندر، RTL،
  اندازه‌ها و سرریز داشبورد و سه صفحهٔ Stage B در WebKit/Safari موبایل و
  دسکتاپ؛ **بدون سرور** (ورود واقعی/ذخیره در WebKit آزموده نشد).
- **بررسی کد (بدون آزمون نام‌دار)**: فیلدهای کامل/ویرایش مخاطب، فیلتر
  پیام/EXIF، تحریم، اتاق مذاکره، چند حساب کانال، اتاق قرارداد، ورود CSV
  بازار، برچسب کامل نمونه، و قانون پیام اول.
- **تأیید شده فقط در حافظه (نه PostgreSQL فعلی)**: مالی/پرداخت/فاکتور،
  لجستیک، جلسه، تیکت، نشست‌ها، هم‌زمانی تعارض (در `http-test`/`store-test`).
- **تأیید قدیمی (history)**: نرخ‌های ارز و چند پروژهٔ قبلی روی دیتابیس dev
  در گزارش‌های پیشین؛ در این دور تکرار نشد.
- **تأیید کهنه/نیازمند انتشار**: صفحه‌های Stage B روی Preview منتشرشده.

## ۶. شکاف‌های باقی‌مانده و ریسک‌های واقعی

جزئیات کامل در `docs/P1-P2-ACCEPTANCE-VERIFICATION.md`. خلاصه:

- **P1**: فیلدهای کامل/ویرایش مخاطب (1.1)، یکتایی مخاطب در DB (1.2)،
  حذف تأمین‌کننده از پرونده در HTTP (1.3)، چند تأمین‌کننده در HTTP/UI (1.5)،
  فیلتر ضد دورزدن روی پیام/EXIF (1.12/1.13)، تحریم (1.14)، تعارض هم‌زمان
  روی PG (1.15)، آزمون پیام اول (1.19).
- **P2**: مسیر مدل (BLOCKED هزینه/کلید)، خلاصه/استخراج با مدل واقعی (2.2)،
  تاریخچه/یادداشت دانش (2.3)، کانال‌های واقعی (BLOCKED کلید)، آیکون تک‌مکالمه
  و چند حساب (2.5/2.6)، اتاق مذاکره (2.9)، اتاق قرارداد (2.12)، ورود CSV
  بازار (2.13)، برچسب کامل نمونه (2.14).
- **آزمون‌های PG فعلی** مالی/لجستیک/جلسه/تیکت/نشست را پوشش نمی‌دهند.
- **بدون lockfile** (`package.json` فقط `pg` قطعی).
- **CSP فقط گزارشی**؛ `X-Frame-Options` عمداً نیست؛ `OWNER_MFA_SECRET` تنظیم
  نشده.
- **Preview منتشرشده قدیمی است** (بدون `irx-company.html`).
- **مرورگرها**: Safari/iOS (WebKit در همین iPhone) و Chrome (CI) آزموده
  شدند؛ Firefox، Safari دسکتاپ و Android آزموده نشدند (در این محیط اجرا
  در دسترس نیستند).

## ۷. اقدامات نیازمند مجوز مالک (با دلیل و اثر)

| اقدام | دلیل | اثر اگر انجام نشود |
|---|---|---|
| `publish_preview` (Preview publish) | build فعلی Preview قدیمی است؛ صفحه‌های Stage B روی آن ۴۰۴ است | صفحه‌های Stage B و داشبورد جدید تا انتشار بعدی روی Preview دیده نمی‌شوند (CI و iOS روی commit شاهد دارند) |
| Merge شاخهٔ `stage-b/verify` به `main` و Deploy/Publish | `main` دست‌نخورده مانده؛ شاخه سبز است | کد تأییدشده به `main`/سرویس عمومی نمی‌رسد |
| اجرای migration 001–005 روی دیتابیس واقعی | در CI فقط روی پایگاه موقت اجرا شده؛ مالک اجرای live را منع کرده | ستون‌های `owner_id`/`road`/`cost` و جدول‌های trade در live نیستند؛ کد fail-closed با payload کار می‌کند |
| تصمیم `OWNER_MFA_SECRET` | احرازگر مدیر تنظیم نشده | ورود حساب مدیر با یک رمز روی نصب فعلی کار می‌کند؛ نقش‌های manager/finance/compliance بدون enrolment فعال نمی‌شوند |
| اعمال CSP و هدرهای سخت‌گیرتر | فعلاً گزارش‌گیری | frame-ancestors اجرا نمی‌شود |
| افزودن `package-lock.json` | بدون lockfile وابستگی‌های گذرا قطعی نیستند | ریسک کم در انتشار |
| منبع تحریم، کلیدهای کانال/مدل، متن حقوقی قرارداد | تصمیم‌های محصولی/هزینه‌ای | P1/P2 باقی‌مانده بسته نمی‌مانند |

## ۸. وضعیت آمادگی IRX برای مرحلهٔ بعد

- **آماده برای بازبینی مالک و انتشار کنترل‌شده**: شاخهٔ `stage-b/verify`،
  commit `9c35728`، CI سبز (PG 84 + مرورگر 121 + همهٔ مجموعه‌ها)، اسناد
  پذیرش P1/P2 و آمادگی انتشار نوشته شد.
- **آماده برای آزمون میدانی روی Preview**: پس از یک `publish_preview`
  مجاز، صفحه‌های Stage B و داشبورد جدید روی Preview قابل مشاهده و آزمون
  ورود/ذخیره‌اند؛ دادهٔ dev آن `8f145d2f58` است.
- **آماده برای Migration real**: پنج فایل افزودنی، آزموده روی Postgres
  16.16؛ برگشت هر فایل مستند است؛ منتظر مجوز مالک.
- **آماده برای مرحلهٔ بعد (P1/P2 باقی‌مانده)**: شکاف‌های feature-ای بالا
  با تصمیم مالک (کلید/هزینه/حقوقی) و کار مستقل بعدی (فیلدهای کامل مخاطب،
  اتاق مذاکره، اتاق قرارداد، آیکون/چند حساب کانال، CSV بازار، برچسب نمونه)
  مشخص‌اند؛ هیچ کدام در این دور بدون مجوز ساخته نشد.
