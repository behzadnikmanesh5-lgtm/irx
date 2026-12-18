# IRX — بررسی آمادگی انتشار Stage B (بدون Merge/Deploy/Publish)

دامنه: شاخهٔ `stage-b/verify` در commit کد `cbd7007` (و commit سند پس از آن)؛
هیچ Merge، Push به `main`، Deploy، Preview publish، Secret change یا
Migration روی دیتابیس واقعی انجام نشد.

## ۱. commit و CI

| مورد | مقدار |
|---|---|
| شاخه | `stage-b/verify`، همگام با `origin/stage-b/verify` |
| commit کد تأییدشده | `cbd7007` |
| commit‌های این دور | `35d7e3e`، `755da23`، `101ec54`، `8dce534`، `1419125`، `5b8d9e1`، `8ebd469`، `e6d58f7`، `f479a8e`، `cbd7007` (و commit سند پس از آن) |
| CI | run `50352841752`، job `155334350287` — **success** (57s) |
| CI پیش از افزودن بررسی‌های مرورگر | `f479a8e` — run `50352055311`، job `155331617470` — **success** (58s) |
| Node | `v22.24.0` |
| PostgreSQL آزمون | `postgres:16-alpine` (16.16)، پایگاه موقت `irx_test` |
| مرورگر آزمون | `Chrome/159.0.8154.58` (headless، DevTools Protocol) |

خروجی واقعی job: `migration-check` 20؛ `matrix-count` 110 ردیف؛ `env-check`
30 نام؛ `selftest` **941**؛ `store-test` exit 0 (خط KNOWN GAP)؛ `http-test`
**757**؛ `stage-a-gap-test` 15؛ `outbox-test` 15؛ `offline-test` 13؛
`stage-b-pg-test` **136** روی PostgreSQL واقعی (exit 0؛ migrationهای ۰۰۱ تا
۰۰۵ اعمال‌شده، ۴۶ جدول)؛ `browser-test` **137** (exit 0)؛ Artifact
`browser-shots` ۱۲ فایل (1,799,624 بایت، ID `17249899935`، SHA256
`de5e46ff2a08cb038881aeb68efaae48c856413cf58e89dc85efad27b0e51859`).

## ۲. وابستگی‌ها

- `package.json`: تنها وابستگی `pg` با نسخهٔ دقیق `8.11.3`؛ `engines`:
  `node >= 20`. CI روی Node 22 اجرا می‌شود.
- هیچ بستهٔ npm تازه در این دور اضافه نشد؛ `tools/browser-test.js` با
  `fetch` و `WebSocket` داخلی Node 22 و Chrome نصب‌شده روی runner کار
  می‌کند و `tools/stage-b-pg-test.js` از همان `pg` استفاده می‌کند.
- `package-lock.json` در مخزن نیست؛ نسخهٔ `pg` قطعی (pinned) است و CI با
  `npm install --omit=dev --no-audit --no-fund` همان نسخه را نصب می‌کند.
  ریسک: بدون lockfile، وابستگی‌های گذرای `pg` با هر انتشار می‌توانند
  تغییر کنند — ریسک کم، تصمیم مالک برای افزودن lockfile.

## ۳. تنظیمات محیطی

- `tools/env-check.js` (CI): ۳۰ نام در فهرست، ۲۱ نام خوانده‌شده، هر نامی که
  کد می‌خواند در فهرست هست و هیچ مقدار secret نوشته نشده.
- نام‌های خوانده‌نشدهٔ ایستا (بررسی دستی): `DIVAR_TOKEN`،
  `INSTAGRAM_TOKEN`، `IRX_MIGRATE`، `IRX_MIGRATE_COLUMNS`،
  `MESHY_API_KEY`، `SMTP_URL`، `TRIPO_API_KEY`، `WHATSAPP_PHONE_ID`،
  `WHATSAPP_TOKEN`.
- متغیرهای اجرای این دور فقط برای آزمون بودند (`IRX_PG_TEST_URL` در CI،
  `CHROME_BIN` اختیاری) و در کد برنامه خوانده نمی‌شوند.
- `IRX_ENV`: فقط `preview` و `production` دقیق؛ مقدار دیگر fail-closed است
  (`store-test`). `DATABASE_URL_DEV` فقط در preview خوانده می‌شود؛
  `DATABASE_URL` در production.
- هیچ Secret، کلید یا مقدار واقعی تغییر نکرد.

## ۴. امنیت

- `secret-scan` (CI): ۲۴۷ فایل، هیچ کلید یا env file در مخزن.
- احراز هویت: scrypt، کوکی HttpOnly/SameSite/Secure روی https، نشست
  قابل لغو، قفل بعد از ۱۰ رمز نادرست، MFA برای نقش‌های manager/finance/
  compliance و مدیر (با `OWNER_MFA_SECRET` تنظیم‌شده)؛ در این دور اصلاح شد
  که حساب مدیر روی نصبی که احرازگر تنظیم نشده با یک رمز وارد شود.
- CSRF: هدر `x-irx-csrf: 1` روی هر نوشتن + بررسی همان‌مبدأ؛ CI-HTTP.
- RBAC و scope: ماتریس واقعی نقش‌ها روی PostgreSQL (بی‌نشست/فروش/تأمین‌کننده/
  مالک) در CI-PG؛ `contact-channel` و `contact-edit` در `scope.CHANGES`؛
  ویرایش حساب C روی مخاطب B ۴۰۳ در CI-PG.
- یکتایی مخاطب: ایندکس `contacts_email_once` (migration 001) اکنون با نوشتن
  `email` نرمال در ستون `contacts.email` واقعاً اعمال می‌شود؛ نقض یکتایی از
  Postgres (`23505`) در `store.commit` به ۴۰۹ ترجمه می‌شود؛ کارت کامل مخاطب
  در `meta` با کلید `irx:contactcard:<id>` و در همان تراکنش ردیف است؛
  جداسازی حساب‌ها (تلفن در هر دفترچه، ایمیل یکتا در پایگاه) در CI-PG و
  CI-HTTP آزموده شد.
- تحریم (`server/sanctions.js`): دفتر خودِ مالک، هیچ فهرست زنده‌ای fetch
  نمی‌شود؛ فقط مالک می‌افزاید/برمی‌دارد و فقط مالک/مدیر/compliance غربال
  می‌کند؛ هر غربالگری با `listSize` و یادداشت «not a legal clearance» یک بار
  ثبت می‌شود؛ منبع رسمی و تأیید حقوقی تصمیم مالک است — ثبت نرم‌افزاری جای آن
  نیست.
- قرارداد (`server/contracts.js`): پیش‌نویس فقط با `doc:write` یا حساب فروش
  صاحب پرونده؛ نسخهٔ نهایی با `sha256` قفل می‌شود؛ پذیرش دو طرف و بایگانی
  فقط نقش‌های مجاز؛ متن حقوقی نوشته نمی‌شود (تصمیم مالک).
- بازار (`server/marketstore.js`): ورود CSV فقط با مالک/مدیر/trade، تأیید و رد
  فقط مالک؛ هیچ قیمتی پیش از تأیید ثبت نمی‌شود؛ نمای عمومی از
  `market.publicView` است و نام تأمین‌کننده را ندارد.
- کانال‌های مخاطب: حساب‌ها در کارت `irx:contactcard:<id>` (نه ستون تازه)،
  تکرار ۴۰۹، و صفحه فقط برای حساب‌های همان مخاطب دکمهٔ گفتگو می‌سازد.
- هدرهای امنیتی و CSP فقط‌گزارشی‌اند (`server/index.js`)؛ اعمال CSP تصمیم
  مالک است (ریسک: frame-ancestors اجرا نمی‌شود).
- `OWNER_MFA_SECRET` هنوز تنظیم نشده (تصمیم مالک).

## ۵. Migration و امکان بازگشت

- پنج فایل `docs/migrations/001` تا `005`، همه افزودنی (create table/index
  if not exists، add column if not exists، بدون drop/truncate/delete).
- CI روی پایگاه موقت `irx_test`: هر پنج فایل با `tools/migrate.js` اعمال
  شد (`applied@...`)، ۴۶ جدول در schema، و مسیر `/api/migration-status`
  برای مالک همین پنج وضعیت را برگرداند (CI-PG).
- سرور در startup هیچ migration اجرا نمی‌کند (`store-test` این را تضمین
  می‌کند)؛ اجرای migration یک دستور صریح است.
- ستون `email` جدول `contacts` از 001 فقط جایی نوشته می‌شود که ستون وجود
  داشته باشد (`contactEmailReady` یک بار در start-up خوانده می‌شود)؛ بدون آن
  ایمیل در کارت `meta` می‌ماند و هیچ ستون ناموجودی نوشته نمی‌شود. کارت‌ها و
  یکتایی اپلیکیشن به هیچ ستون تازه‌ای وابسته نیستند.
- روی دیتابیس واقعی (live) هیچ migration اجرا نشد؛ اجرای مجاز آن تصمیم مالک
  است.
- بازگشت:
  - بازگشت schema: هر فایل در سرصفحهٔ خود دستور بازگشت را نوشته (`alter
    table ... drop column if exists owner_id` برای ۰۰۵، `drop column road`/
    `cost` برای ۰۰۴، drop جدول‌های ساخته‌شده برای ۰۰۱–۰۰۳)؛ جدول‌ها و
    ستون‌ها فقط با تصمیم جداگانه حذف می‌شوند.
  - بازگشت کد: revert commit‌های همین دور/Stage B؛ هیچ قابلیت Stage A/B
    به migration اجباری وابسته نیست (کد در نبود جدول‌ها/ستون‌ها fail-closed
    یا با payload ادامه می‌دهد؛ CI-PG «جدول‌های ناموجود» را آزمود).
  - بازگشت داده: `restore` فقط روی دیتابیس Dev با کلید امضا اجرا می‌شود؛
    به `DATABASE_URL` زنده و تأیید مالک وابسته است (R-09/R-14 هنوز باز).

## ۶. آمادگی برای انتشار (اقدام‌های نیازمند مجوز مالک)

1. **Preview publish**: لینک Preview قدیمی `bazaar-export-8a2u--preview.freemilk.app`
   در بررسی فقط‌خواندنی این دور برای `/api/health` و `/api/migration-status`
   **۴۰۴** داد («There's no site here» — چیزی روی آن منتشر نیست)؛ صفحه‌های
   Stage B و داشبورد فعلی تا `publish_preview` مجاز بعدی روی Preview دیده
   نمی‌شوند. هیچ انتشار/تغییر Secret در این دور انجام نشد.
2. **Merge به `main`** و **Deploy/Publish** (شاخهٔ `stage-b/verify`
   آماده و سبز است؛ `main` دست‌نخورده).
3. **اجرای migration 001–005 روی دیتابیس واقعی** (فعلاً فقط روی پایگاه
   موقت آزمون اجرا شده).
4. تصمیم‌های بازِ محصولی: `OWNER_MFA_SECRET`، اعمال CSP، lockfile، انتخاب منبع
   رسمی تحریم و تأیید حقوقی، متن حقوقی قرارداد، منبع زندهٔ دادهٔ بازار (ورود
   CSV کار می‌کند)، کلیدهای کانال/مدل، و آزمون Safari دسکتاپ/Firefox/Android.
