# IRX — اعتبارسنجی Fail-Closed محیط و آزمون‌های A تا F

هیچ تنظیم روی میزبان، هیچ انتشار، هیچ اتصال تازه، هیچ Migration/Restore/Seed و هیچ تغییر Secret
یا دسترسی مخزن انجام نشد. آزمون‌ها **اجرا نشدند** (این گفتگو shell/Node ندارد و انتشار ممنوع است)، پس
همه **NOT VERIFIED** هستند. آنچه در دست است، کد و متن است.

---

## ۱. Diff منطق Fail-Closed

### `server/store.js`

```diff
+const ENVIRONMENTS = ["production", "preview"];
+
 function environment() {
-  const mode = String(process.env.IRX_ENV || "production").trim().toLowerCase();
-  return { mode: mode,
-    sandboxed: mode === "preview" || mode === "dev" || mode === "development" };
+  const raw = process.env.IRX_ENV;
+  const exact = typeof raw === "string" && ENVIRONMENTS.indexOf(raw) !== -1;
+  return {
+    mode: exact ? raw : "invalid",
+    valid: exact,
+    production: exact && raw === "production",
+    sandboxed: exact && raw === "preview",
+    blocked: !exact
+  };
 }
 
 function databaseUrl() {
-  const live = normalise(override || process.env.DATABASE_URL || "");
-  if (environment().sandboxed) return normalise(process.env.DATABASE_URL_DEV || "");
-  return live;
+  const env = environment();
+  if (env.blocked) return "";
+  if (env.sandboxed) return normalise(process.env.DATABASE_URL_DEV || "");
+  return normalise(override || process.env.DATABASE_URL || "");
 }
 
 async function init() {
-  if (environment().sandboxed && !url) { mode = "memory"; reason = … }
+  if (env.blocked) { mode = "blocked"; reason = "IRX_ENV is … : only production
+    and preview are accepted, so nothing is opened"; }
+  else if (env.sandboxed && !databaseUrl()) { mode = "memory"; reason = … }
```

```diff
 async function connectWith(raw) {
-  if (environment().sandboxed) { … }
+  const env = environment();
+  if (env.sandboxed || env.blocked) {
+    return { ok: false, error: "IRX_ENV is " + env.mode +
+      ": the database is set for this environment, not typed here" };
+  }
```

### `server/backup.js`

```diff
 function liveUrl() {
+  const env = store.environment();
+  if (env.sandboxed || env.blocked) return "";
   return clean(process.env.DATABASE_URL || "");
 }
 
 async function setDev(raw) {
+  if (store.environment().blocked) {
+    return { ok: false, error: "IRX_ENV is " + store.environment().mode + ": nothing is opened" };
+  }
```

### `server/index.js`

```diff
       env: env.mode,
       sandboxed: env.sandboxed,
+      blocked: env.blocked
```

### `tools/http-test.js` و `tools/offline-test.js`

```diff
-      DATABASE_URL: "",
+      IRX_ENV: "production",      // پروسهٔ زنده، بدون دیتابیس: حافظه
+      DATABASE_URL: "",
 …
-      DATABASE_URL: CUT,
-      DATABASE_URL_DEV: "",
+      IRX_ENV: "preview",         // سناریو E: پیش‌نمایش با دیتابیس قطع
+      DATABASE_URL: "",
+      DATABASE_URL_DEV: CUT,
```

## ۲. مسیرهای اتصال و نوشتن

| مسیر | جای کد | Production | Preview + Dev | Preview − Dev | Invalid |
|---|---|---|---|---|---|
| ساخت pool | `store.init()` | `DATABASE_URL` | `DATABASE_URL_DEV` | **هیچ** | **هیچ** |
| `db.ensure()` | `store.init()` | اجرا | روی Dev | نه | نه |
| `db.seed()` | `store.init()` (اگر خالی) | نوشتن | روی Dev | نه | نه |
| `db.read()` | `store.reload()` | خواندن | از Dev | حافظه | نه |
| `persist()` | هر نوشتن | نوشتن | روی Dev | `if (!pool) return` | **`mode:"blocked"`، بدون pool** |
| `connectWith()` | `/api/setup/database` | رشتهٔ تایپ‌شده | **رد** | **رد** | **رد** |
| `backup.dump(live())` | `/api/backup` | خواندن | **`liveUrl()===""`** | همان | همان |
| `backup.setDev()` | همان مسیر | مجاز | مجاز | مجاز | **رد** |
| `backup.restore(dev())` | `/api/restore` | رد | فقط Dev + `apart()` | رد | رد |

**اثبات نبود fallback در INVALID:** `environment().blocked` در `databaseUrl()` پیش از هر چیز
`""` برمی‌گرداند؛ `init()` هیچ pool نمی‌سازد و `mode` را `"blocked"` می‌گذارد؛ `persist()` پیش از
نوشتن برمی‌گردد؛ `liveUrl()` تهی است، پس نه بکاپ و نه Restore؛ `connectWith`/`setDev` رد می‌شوند.

## ۳. آزمون‌های A تا F

| سناریو | ورودی‌ها | انتظار | وضعیت |
|---|---|---|---|
| A — Production | `IRX_ENV=production`, `DATABASE_URL` | `production:true`، `targetUrl` = زنده، `blocked:false` | **NOT VERIFIED** |
| B — Preview با Dev | `preview`, `DATABASE_URL`, `DATABASE_URL_DEV` | `targetUrl` = Dev؛ رشتهٔ زنده هرگز دیده نشود | **NOT VERIFIED** |
| C — Preview بدون Dev | `preview`, `DATABASE_URL` بدون Dev | `targetUrl === ""`، `mode:"memory"` | **NOT VERIFIED** |
| D — مقادیر نامعتبر | `Preview`، ` preview`، `preview `، `PRODUCTION`، `Production`، `dev`، `development`، `productio`، `""`، تنظیم‌نشده | `blocked:true`، `targetUrl === ""` | **NOT VERIFIED** |
| E — رشتهٔ نامعتبر Dev | `preview` + `DATABASE_URL_DEV=hello` | اتصال شکست → حافظه + دلیل؛ بدون Fallback | **NOT VERIFIED** |
| F — شکست اتصال Dev | `preview` + Dev خاموش (پورت بسته، `offline-test`) | حافظه + دلیل؛ بدون Fallback | **NOT VERIFIED** |

آزمون‌ها: `tools/selftest.js` — «without the word…»، «a blocked environment opens no database»،
«production is accepted…»، «a preview uses the development database»، «a preview without its own
database uses nothing»، «… is blocked and opens nothing» (۹ مقدار)، «a live process without a live
database stays empty». همه **بدون هیچ اتصال** (فقط کلمه و مقصد خوانده می‌شود).

**تغییر رفتاری مهم:** پیش‌فرض دیگر Production نیست؛ **تنظیم‌نشده = INVALID/BLOCKED**. پس روی میزبان
زنده باید صریحاً `IRX_ENV=production` تنظیم شود، وگرنه سایت با دادهٔ نمونه در حافظه بالا می‌آید و هیچ
نوشتنی ندارد. این تنظیم انجام نشد (بدون تأیید شما).

## ۴. Observability

**پیشنهاد `database.writes`:** یک شمارنده به‌تنهایی کافی نیست، چون نوشتن می‌تواند از مسیرهای مختلف
بیاید. جدول مسیرهای نوشتن و مهارشان:

| مسیر نوشتن | مهار در حالت sandbox/blocked | نتیجه |
|---|---|---|
| `persist()` (هر `act`/`reset`/`send`) | `if (!pool) return` | پیش از نوشتن برمی‌گردد |
| `db.seed()` | فقط در `init` با pool | در sandbox/blocked هیچ pool |
| `db.ensure()` (DDL) | فقط با pool | همان |
| `restore()` | `apart()` + Dev | در sandbox فقط Dev، در blocked رد |
| `setDev`/`connectWith` | گارد محیط | رد |
| `dump()` | `liveUrl()===""` | خواندن ممنوع می‌شود (Fail-Closed) |

**پیشنهاد برای دور بعد (پیاده نشد):** در `store.snapshot()` یک فیلد `writes` (شمارندهٔ `persist`) و
در `/api/health` یک بولین `pool: Boolean(pool)`؛ این دو، «نبود نوشتن» را از استنتاج به مشاهده تبدیل می‌کند.
اطلاعات تشخیصی فقط با نشست مدیر (همان گارد گزارش‌ها) و بدون هیچ رشته یا Secret.

## ۵. بررسی دیتابیس Production

**روش فقط‌خواندنی:** Neon console → پروژه → **Operations** (تاریخچهٔ شاخه: `create table`،
`insert`، `update`، `delete` در بازهٔ زمانی)، و **Logs** (پرس‌وجوهای اخیر و زمان). فیلتر زمانی روی
دقیقهٔ انتشار و بازدید.

**چه چیزی قابل اثبات نیست:** به این دو منبع دسترسی ندارم؛ `audit_event` در دیتابیس زنده وجود ندارد
(فقط پیشنهاد Migration 001)؛ و بدون لاگ، «هیچ نوشتنی رخ نداد» اثبات‌شدنی نیست. تنها شاهد ممکن از
سوی شما: بازبینی Operations در همان بازه.

**شاهد غیرمستقیم که در دست است:** `seed()` نسخهٔ ۱ می‌نویسد و `/api/state` نسخهٔ ۲ برگرداند → `seed`
اجرا نشد؛ `ensure()` روی جدول‌های موجود با `if not exists` کاری نمی‌کند (استنتاج از SQL، نه مشاهده).

## ۶. وضعیت Backup پس از تغییر

| چیز | وضعیت |
|---|---|
| `/api/backup` در Production | بدون تغییر (کلید امضا لازم، Fail-Closed) |
| `/api/backup` در Preview | **حالا رد می‌شود** (`liveUrl()` تهی) — پیش‌تر دیتابیس زنده را می‌خواند |
| `/api/backup/status` در Preview | `liveConfigured:false` — بی‌خطر و بدون رشته |
| `setDev` در حالت blocked | رد |
| Restore | بدون تغییر: فقط Dev و با `apart()` |

## ۷. ریسک‌های باقی‌مانده

| ریسک | مهار لازم |
|---|---|
| تنظیم‌نبودن `IRX_ENV` روی میزبان زنده → سایت با حافظه و بدون ذخیره | تنظیم `IRX_ENV=production` (تأیید شما) |
| تنظیم‌نبودن `IRX_ENV=preview` روی پیش‌نمایش → blocked (سایت بالا می‌آید ولی بی‌دادهٔ ذخیره‌شده) | تنظیم `IRX_ENV=preview` (تأیید شما) |
| آزمون‌های A تا F اجرا نشده | یک انتشار/اجرای Node بعد از تنظیم |
| اثبات نبود نوشتن روی دیتابیس زنده | بازبینی Neon Operations از سوی شما |
| `database.writes` (پیشنهاد) | پیاده‌سازی در دور بعد |

**نتیجه:** منطق Fail-Closed کامل شد و هیچ مقداری به Production fallback نمی‌کند؛ اما آزمونش اجرا نشد،
پس **NOT VERIFIED** است و **آمادهٔ تصمیم** برای تنظیم `IRX_ENV` و یک اجرای کنترل‌شده.
