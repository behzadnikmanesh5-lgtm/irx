# IRX — جداسازی محیط‌ها: Production، Dev و Preview (کد، آزمون، مستندات)

وضعیت: **کد و آزمون نوشته شد؛ فعال‌سازی نیازمند تنظیم `IRX_ENV` روی میزبان پیش‌نمایش است و
انجام نشد.** هیچ دیتابیس Dev ساخته نشد، هیچ Secret و هیچ تنظیمی تغییر نکرد، و هیچ اتصال تازه‌ای
از طرف من برقرار نشد جز همان GETهایی که برای بازدید پیش‌نمایش لازم بود.

---

## ۱. ردیابی `DATABASE_URL` از میزبان تا کد

| گام | جای آن | چه چیزی هست |
|---|---|---|
| ۱ | کارت کلید اپ (تنظیم میزبان) | `DATABASE_URL` = رشتهٔ دیتابیس زنده |
| ۲ | `server/store.js` → `databaseUrl()` | `normalise(override \|\| process.env.DATABASE_URL \|\| "")` |
| ۳ | `store.init()` | `new Pool({ connectionString: url })` سپس `db.ensure(pool)`، و `db.seed(pool)` اگر خالی باشد |
| ۴ | `server/db.js` | `read`/`write`/`ensure`/`seed` روی همان pool |
| ۵ | `server/backup.js` | `liveUrl()` همان `DATABASE_URL` را می‌خواند (فقط خواندن برای بکاپ) |

**یافتهٔ اصلی:** در کد **هیچ مفهومی از محیط** نبود. هر پروسه‌ای — Production، Dev یا Preview —
که `DATABASE_URL` را می‌دید، به همان دیتابیس زنده وصل می‌شد. پس اتصال پیش‌نمایش به دیتابیس زنده
**یک نقص معماری بود، نه یک تنظیم اشتباه**.

## ۲. کاری که پیش‌نمایش در عمل کرد

| چیز | شاهد | نتیجه |
|---|---|---|
| اتصال | `/api/health` → `{"ok":true,"storage":"postgres","version":2,"auth":true}` | به دیتابیس زنده وصل شد |
| DDL | `store.init()` → `db.ensure(pool)` | `create table if not exists` (تکرارپذیر، بدون تغییر ساختار) |
| Seed | `db.isEmpty(pool)` | دیتابیس خالی نبود؛ `seed()` چیزی ننوشت |
| خواندن | `/api/state` (GET، با نشست) | فقط خواندن |
| نوشتن رکورد | هیچ درخواست `action`، `reset`، `restore`، `message` فرستاده نشد | هیچ INSERT/UPDATE/DELETE از این آزمون **ثبت نشد** |
| Session | ورود انجام نشد؛ نشست از پیش در مرورگر بود | کوکی تازه ساخته نشد |

### آیا «عدم تغییر» قابل اثبات است؟

**نه، با شواهد در دسترس من قابل اثبات نیست.** دلیل:

- به لاگ دیتابیس، `audit_event` یا تاریخچهٔ تراکنش‌های Neon دسترسی ندارم.
- کدی که در startup اجرا شد (`ensure`، و `seed` در صورت خالی‌بودن) **مسیر نوشتن دارد**، حتی اگر
  تکرارپذیر باشد.
- تنها چیزی که می‌توانم بگویم: **از این آزمون درخواست نوشتنِ رکورد فرستاده نشد** و پاسخ‌های
  مشاهده‌شده همه خواندنی بودند. این «عدم ارسال نوشتن توسط من» است، نه «اثبات نبود نوشتن».

## ۳. اصلاح کد: محیط و مقصد اتصال

| کار | جای کد | رفتار |
|---|---|---|
| `environment()` | `server/store.js` | `IRX_ENV` را می‌خواند؛ **فقط** `production` یا `preview` پذیرفته می‌شود. هر مقدار دیگر (`dev`، `development`، حروف بزرگ، فاصله، خالی، یا تنظیم‌نشده) **blocked** است و هیچ اتصالی باز نمی‌کند |
| `databaseUrl()` | همان | در sandbox **فقط** `DATABASE_URL_DEV`؛ در production، `DATABASE_URL`؛ در blocked هیچ |
| Fail-Closed | `store.init()` | sandbox بدون `DATABASE_URL_DEV` → `mode:"memory"` و `reason` که می‌گوید دیتابیس زنده هرگز استفاده نمی‌شود |
| نمایش بی‌خطر | `/api/health` | `env` (یک کلمه) و `sandboxed` (بولین)؛ بدون میزبان، بدون دیتابیس، بدون رشته |
| صادرات برای آزمون | `server/store.js` | `environment`، `targetUrl` تا آزمون **بدون اتصال** سنجیده شود |
| تشخیص شبکه | `/api/net` | همان مقصدی را می‌خواند که store می‌خواند؛ در preview میزبان زنده نشان داده نمی‌شود |
| اتصال توسعه | `server/backup.js` `devUrl()` | در blocked رشتهٔ توسعه هم تهی است |


**معنی دقیق Fail-Closed:** اگر روی میزبان پیش‌نمایش `IRX_ENV=preview` گذاشته شود و `DATABASE_URL_DEV`
نباشد، پیش‌نمایش با حافظه بالا می‌آید (دادهٔ نمونه) و **هرگز** به دیتابیس زنده وصل نمی‌شود؛ حتی اگر
`DATABASE_URL` تنظیم باشد. این همان چیزی است که «Fallback نکن» می‌خواست.

**چرا پیش‌فرض ندارد؟** در نسخهٔ قبلی پیش‌فرض `production` بود. این پیش‌فرض یک خطای تنظیم را
به اتصال زنده تبدیل می‌کرد؛ پس حالا `IRX_ENV` تنظیم‌نشده **blocked** است و هیچ دیتابیسی باز نمی‌شود.
روی میزبان زنده باید صریحاً `IRX_ENV=production` باشد.

## ۴. آنچه برای فعال‌سازی لازم است (BLOCKED، نیازمند تأیید شما)

| گام | چرا BLOCKED |
|---|---|
| تنظیم `IRX_ENV=preview` روی میزبان پیش‌نمایش | تغییر تنظیم محیط میزبان است |
| تنظیم `IRX_ENV=production` روی میزبان اصلی | همان (پیش‌فرض همین است، ولی صریح‌شدنش بهتر است) |
| ساخت شاخهٔ Dev و `DATABASE_URL_DEV` | ایجاد دیتابیس و راز — ممنوع تا تأیید شما |
| آزمون واقعی Fail-Closed روی پیش‌نمایش | نیازمند انتشار و تنظیم بالا |

## ۵. آزمون‌های تازه (کد، اجرا نشده)

| آزمون (در `tools/selftest.js`) | چه چیزی را می‌سنجد |
|---|---|
| «without the word the process is the live one» | پیش‌فرض `production` و `sandboxed:false` |
| «the live process uses the live database» | `targetUrl()` = `DATABASE_URL` |
| «a preview is a sandbox» | `IRX_ENV=preview` → `sandboxed:true` |
| «a preview uses the development database» | `targetUrl()` = `DATABASE_URL_DEV` |
| «a preview without its own database uses nothing» | `targetUrl() === ""` — بدون Fallback |
| «a development process is a sandbox too» | `IRX_ENV=dev` → `sandboxed:true` |

همه **بدون هیچ اتصال** اجرا می‌شوند؛ فقط کلمه‌ها و مقصد خوانده می‌شود.
**وضعیت: NOT VERIFIED** (اجرا نشده‌اند).
