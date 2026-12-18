# IRX — بررسی آمادگی انتشار Stage B (بدون Merge/Deploy/Publish)

دامنه: شاخهٔ `stage-b/verify` در commit `9c35728` (و commit‌های همان دور)؛
هیچ Merge، Push به `main`، Deploy، Preview publish، Secret change یا
Migration روی دیتابیس واقعی انجام نشد.

## ۱. commit و CI

| مورد | مقدار |
|---|---|
| شاخه | `stage-b/verify`، همگام با `origin/stage-b/verify` |
| commit کد تأییدشده | `9c35728` |
| commit‌های این دور | `9c1a585`، `a89f89b`، `9c35728` |
| CI | run `50204786930`، job `154834493687` — **success** (1m5s) |
| Node | `v22.24.0` |
| PostgreSQL آزمون | `postgres:16-alpine` (16.16)، پایگاه موقت `irx_test` |
| مرورگر آزمون | `Chrome/159.0.8154.58` (headless، DevTools Protocol) |

خروجی واقعی job: `pages.js` 42 صفحه/43 نشانی؛ `secret-scan` 247 فایل بدون
کلید؛ `site-test` 69؛ `publish-site --check` 75 فایل؛ `migration-check` 20؛
`matrix-count` 110 ردیف؛ `env-check` 30 نام؛ `selftest` 903؛ `store-test`
exit 0؛ `http-test` 729؛ `stage-a-gap-test` 15؛ `outbox-test` 15؛
`offline-test` 13؛ `stage-b-pg-test` **84** روی PostgreSQL واقعی (exit 0)؛
`browser-test` **121** (exit 0)؛ Artifact `browser-shots` با ۱۰ فایل
(1,479,045 بایت، ID `17185674624`).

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
  مالک) در CI-PG؛ `contact-channel` به `scope.CHANGES` اضافه شد.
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

1. **Preview publish**: build منتشرشدهٔ فعلی Preview قدیمی است
   (`irx-company.html` روی آن ۴۰۴ است)؛ صفحه‌های Stage B و داشبورد فعلی
   روی Preview تا `publish_preview` مجاز بعدی دیده نمی‌شوند.
2. **Merge به `main`** و **Deploy/Publish** (شاخهٔ `stage-b/verify`
   آماده و سبز است؛ `main` دست‌نخورده).
3. **اجرای migration 001–005 روی دیتابیس واقعی** (فعلاً فقط روی پایگاه
   موقت آزمون اجرا شده).
4. تصمیم‌های بازِ محصولی: `OWNER_MFA_SECRET`، اعمال CSP، lockfile، منبع
   تحریم، کلیدهای کانال/مدل، اتاق قرارداد و متن حقوقی.
