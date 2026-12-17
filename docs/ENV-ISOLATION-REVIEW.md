# IRX — بررسی جداسازی محیط‌ها پیش از دروازهٔ انتشار

این سند فقط **بررسی** است: هیچ Build پیش‌نمایش، انتشار، اتصال تازهٔ دیتابیس، Migration، Restore،
Seed، تغییر Secret، تغییر دسترسی مخزن یا Production Deploy انجام نشد. هیچ ادعای «دیتابیس تغییر نکرد»
بدون شاهد مطرح نمی‌شود.

---

## ۱. Diff جداسازی محیط‌ها

### `server/store.js` (+۲۸ سطر، −۱)

```diff
+function environment() {
+  const mode = String(process.env.IRX_ENV || "production").trim().toLowerCase();
+  return { mode: mode,
+    sandboxed: mode === "preview" || mode === "dev" || mode === "development" };
+}
+
 function databaseUrl() {
-  return normalise(override || process.env.DATABASE_URL || "");
+  const live = normalise(override || process.env.DATABASE_URL || "");
+  if (environment().sandboxed) return normalise(process.env.DATABASE_URL_DEV || "");
+  return live;
 }
 
 async function init() {
   const url = databaseUrl();
+  /* A preview without its own database says so and stays in memory: the live
+     database is not a fallback for a test. */
+  if (environment().sandboxed && !url) {
+    mode = "memory";
+    reason = "IRX_ENV is " + environment().mode +
+      " and DATABASE_URL_DEV is not set: the live database is never used here";
+  }
 …
 module.exports = {
   init: init,
+  environment: environment,
+  targetUrl: databaseUrl,
```

```diff
 async function connectWith(raw) {
+  if (environment().sandboxed) {
+    return { ok: false, error: "IRX_ENV is " + environment().mode +
+      ": the database is set for this environment, not typed here" };
+  }
   const cleaned = normalise(raw);
```

### `server/backup.js` (+۶)

```diff
 const db = require("./db.js");
+const store = require("./store.js");
 …
 function liveUrl() {
+  if (store.environment().sandboxed) return "";
   return clean(process.env.DATABASE_URL || "");
 }
```

### `server/index.js` (بخش‌های مرتبط)

```diff
-  "/docs/", "/tools/", "/REPORT.md", ...
+  "/.github/", "/docs/", "/tools/", "/REPORT.md", ...

   if (pathname === "/api/health") {
+    const env = store.environment();
     sendJSON(res, 200, { ok: true, storage: snap.storage, version: snap.version,
-      auth: auth.enabled() });
+      auth: auth.enabled(), env: env.mode, sandboxed: env.sandboxed });

   if (pathname === "/api/auth/me") {
+    if (req.method !== "GET") { res.setHeader("allow", "GET");
+      sendJSON(res, 405, { ok: false, error: "method not allowed" }); return; }
     const who = auth.session(req);
-      recent: auth.audit()
+      recent: who ? auth.audit() : [],
+      recentCount: auth.audit().length

   const DOCS = { …, "/api/p1c": …, "/api/incident": …, "/api/surfaces": …,
     "/api/allowlist": …, "/api/two-repo": …, "/api/validation": …,
     "/api/environment": …, "/api/audit-run": … };
     if (!authorized(req)) {
-      sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
-      return;
+      if (!auth.session(req)) {
+        sendJSON(res, 401, { ok: false, error: "sign in as the owner first" });
+        return;
+      }
+      sendJSON(res, 403, { ok: false,
+        error: "x-irx-csrf is missing: read this report from the dashboard, not from the address bar" });
+      return;
     }
```

## ۲. همهٔ مسیرهای اتصال و نوشتن

| مسیر | جای کد | در Production | در sandbox با `DATABASE_URL_DEV` | در sandbox بدون آن |
|---|---|---|---|---|
| ساخت pool | `store.init()` | `DATABASE_URL` | `DATABASE_URL_DEV` | **هیچ pool** |
| `db.ensure()` (۱۶ × `create table if not exists`) | `store.init()` | اجرا | اجرا (روی Dev) | اجرا نمی‌شود |
| `db.isEmpty()` (فقط `count`) | `store.init()` | خواندن | خواندن | اجرا نمی‌شود |
| `db.seed()` (‏`begin`، `write(full)`، `writeVersion(1)`) | `store.init()` اگر خالی باشد | مسیر نوشتن | مسیر نوشتن روی Dev | اجرا نمی‌شود |
| `db.read()`/`readVersion()` | `store.reload()` | خواندن | خواندن | از حافظه |
| `persist()` (‏`begin`، `write`، `writeVersion`، `commit`) | هر عمل نوشتن | نوشتن | نوشتن روی Dev | **`if (!pool) return;` → هیچ نوشتن** |
| `connectWith(raw)` | `/api/setup/database` | رشتهٔ تایپ‌شده | **رد می‌شود** (sandbox) | رد می‌شود |
| `backup.dump(live())` | `/api/backup` | خواندن | **`liveUrl()` = ""** → بدون اتصال | همان |
| `backup.restore(dev())` | `/api/restore` | رد (بدون Dev) | فقط روی Dev، با `apart()` | رد (بدون Dev) |

**اثبات نبود Fallback:** در `databaseUrl()` شاخهٔ sandbox **تنها** `DATABASE_URL_DEV` را برمی‌گرداند و
`DATABASE_URL` را نمی‌خواند. بدون آن، `url === ""` و `init()` هیچ pool نمی‌سازد؛ `persist()` پیش از
هر نوشتن برمی‌گردد. `connectWith` هم در sandbox رشتهٔ تایپ‌شده را نمی‌پذیرد، پس راه دومی برای رسیدن
به دیتابیس زنده از داخل برنامهٔ در حال اجرا وجود ندارد.

**Fail-Closed برای خواندن و نوشتن، نه فقط اتصال:** خواندن از حافظه؛ نوشتن بی‌pool؛ بکاپ بی‌میزبان؛
وصلهٔ دستی رد. تنها استثنای باقی‌مانده: `db.ensure()` روی **Dev** (نه Production) در sandbox، که
مسیر نوشتن DDL دارد و تا وقتی `DATABASE_URL_DEV` تنظیم نشود اجرا نمی‌شود.

## ۳. خطای پیکربندی و پیش‌فرض `production`

| پرسش | پاسخ |
|---|---|
| `IRX_ENV` کجا خوانده می‌شود؟ | `store.environment()`، هر بار در زمان فراخوانی (نه یک‌بار در load) |
| پیش‌فرض چه زمانی اعمال می‌شود؟ | وقتی متغیر تنظیم نشده یا تهی است |
| مقدارهای پذیرفته‌شده | `preview`، `dev`، `development` (sandbox)؛ هر چیز دیگر = production |
| خطای تایپی مثل `Prevview` | **production خوانده می‌شود** — به سمت «محدود نبودن»، نه «اجازهٔ نوشتن»؛ نتیجه: پیش‌نمایش به دیتابیس زنده وصل می‌شود |
| مقدار بزرگ/کوچک (`PREVIEW`) | به lowercase تبدیل می‌شود؛ `PREVIEW` هم sandbox است |
| فاصلهٔ اضافه | `.trim()` گرفته می‌شود |
| آیا خطای پیکربندی می‌تواند محیط اشتباه بسازد؟ | **بله** — متغیر نبود یا غلط = production. این ریسک واقعی است و تنها راه بستنش، تنظیم صریح `IRX_ENV=preview` و یک آزمون راه‌اندازی است که `sandboxed:true` را از `/api/health` بخواهد |

## ۴. احتمال تغییر دیتابیس Production

| چیز | مقدار |
|---|---|
| Build پیش‌نمایش که اکنون اجرا می‌شود | **پیش از تغییر `store.js`** ساخته شد؛ پس تصویر در حال اجرا **گارد محیط را ندارد** |
| تغییر `store.js` | بعد از آن انتشار نوشته شد؛ هیچ Build تازه‌ای انجام نشد |
| نتیجه | همان پیش‌نمایش تا انتشار بعدی، با هر ری‌استارت، دوباره به `DATABASE_URL` وصل می‌شود |
| `ensure()` | ۱۶ `create table if not exists` (بررسی `server/db.js:8-23`، `:33-37`) — DDL تکرارپذیر، بدون حذف |
| `seed()` | `begin` + `write(full)` + `writeVersion(1)` (`server/db.js:272-286`) — نوشتن کامل |
| آیا `seed()` اجرا شد؟ | **نه، با شاهد:** `seed()` نسخه را **۱** می‌نویسد و `/api/state` نسخهٔ **۲** برگرداند؛ یعنی `isEmpty` نادرست بود و `seed` اجرا نشد |
| آیا `ensure()` تغییر داد؟ | روی دیتابیسی که همهٔ جدول‌ها را دارد، `if not exists` هیچ کاری نمی‌کند؛ این هم **استنتاج از SQL** است، نه مشاهدهٔ لاگ |
| نوشتن رکورد | هیچ درخواست `action`/`reset`/`restore`/`message` از من نرفت؛ اثبات مشاهده‌ای ممکن نبود |

### روش بررسی Neon و `audit_event`

1. **Neon console:** پروژه → **Operations** (تاریخچهٔ عملیات شاخه) و **Logs** (پرس‌وجوهای اخیر)؛
   فیلتر زمانی روی دقیقهٔ انتشار و بازدید.
2. **`pg_stat_statements`** اگر فعال باشد: جست‌وجوی `insert`/`update`/`delete` در بازهٔ زمانی.
3. **`audit_event`:** این جدول **در دیتابیس زنده وجود ندارد** (فقط در پیشنهاد `docs/migrations/001`،
   اجرا نشده)؛ پس امروز هیچ سابقهٔ ممیزی در دیتابیس نیست و این منبع **در دسترس نیست**.
4. **`meta.version`** می‌تواند شاهد باشد: اگر بعد از بازدید تغییر کرده باشد، نوشتن رخ داده؛ مقدار
   مشاهده‌شده `2` بود و همین حالا هم `2` است (اگر هنوز `2` باشد، نوشتن نسخه رخ نداده).

**درصد اطمینان دربارهٔ «هیچ تغییری نکرد»:** `seed()` نه (شاهد نسخه)؛ `ensure()` استنتاج قوی؛
نوشتن رکورد «از طرف من» با شاهد درخواست‌ها؛ **نوشتن از طرف کاربران دیگر یا dashboard بازدیدکننده
قابل رد نیست**. حکم: **تغییر داده اثبات‌شدنی نیست، ولی هیچ نوشتنی از این آزمون دیده نشد.**

## ۵. سناریوهای آزمون جداسازی (بدون اتصال، بدون انتشار)

| سناریو | `IRX_ENV` | `DATABASE_URL` | `DATABASE_URL_DEV` | انتظار |
|---|---|---|---|---|
| A — Production | تنظیم‌نشده یا `production` | رشتهٔ زنده | — | `sandboxed:false`، `targetUrl` = زنده، `/api/health` → `env:"production"` |
| B — Preview با دیتابیس خودش | `preview` | رشتهٔ زنده | رشتهٔ Dev | `sandboxed:true`، `targetUrl` = Dev؛ `databaseUrl` **هرگز** زنده را برنمی‌گرداند |
| C — Preview بدون دیتابیس خودش | `preview` | رشتهٔ زنده | تنظیم‌نشده | `targetUrl === ""`، `init()` → `mode:"memory"` با `reason`، `persist()` بدون نوشتن |
| D — Preview با مقدار غلط | `Prevview` | رشتهٔ زنده | — | production خوانده می‌شود → **ریسک مستند** (بند ۳) |
| E — رشتهٔ نامعتبر | `preview` | — | `hello` | `targetUrl` = `hello` → `init()` شکست اتصال → حافظه + دلیل |
| F — شکست اتصال Dev | `preview` | — | رشتهٔ درست ولی خاموش | حافظه + دلیل؛ هیچ Fallback به زنده |

**معیار اثبات:** برای هر سناریو، `store.targetUrl()` و `store.environment()` **بدون هیچ اتصال**
خوانده می‌شوند (۶ assert در `selftest`). معیار قبولی: در B، C، E، F هیچ‌گاه رشتهٔ زنده در
`targetUrl` دیده نشود و در C، `targetUrl` تهی باشد.

**اثبات نبود نوشتن در sandbox:** (۱) `persist()` با `if (!pool) return;` — خواندن کد؛ (۲) آزمون
یکنواخت: `pool` در sandbox بدون Dev ساخته نمی‌شود، پس `act`/`reset`/`send` بی‌اثرند؛ (۳) در سطح
میزبان، شاهد `storage:"memory"` و `database.writes:false` که **هنوز ساخته نشده** (پیشنهاد).

## ۶. امنیت: CSRF و مجوزها

| چیز | وضعیت |
|---|---|
| Fail-Closed گزارش‌ها | حفظ شد: بدون نشست ۴۰۱، با نشست و بدون `x-irx-csrf` **۴۰۳** با نام هدر |
| پیام گمراه‌کننده | اصلاح شد؛ مدیر دیگر «دوباره وارد شو» نمی‌شنود |
| `no-store` | روی همهٔ JSON (`sendJSON`) |
| آزمون‌ها | ۳ assert تازه (۴۰۳، نام هدر، نبود پیام ورود) + ۴ assert برای مسیرهای گزارش تازه؛ **اجرا نشده** |
| آزمون نقش و مجوز | **BLOCKED** — RBAC وجود ندارد (`roles`/`users` فقط در Migration 001)؛ تنها نقش موجود «مدیر» است، پس آزمون ۴۰۳ برای نقش‌های خریدار/تأمین‌کننده/بازرس ممکن نیست |
| آزمون مالکیت رکورد | BLOCKED — بدون RBAC، «هر نقش فقط رکورد خودش» قابل ساخت و آزمون نیست |
| M-107 | **PARTIAL** تا اجرای سه‌حالت روی دادهٔ واقعی؛ در این دور هیچ آزمونی اجرا نشد |

## ۷. محدودیت‌ها و موانع واقعی

| مانع | دلیل |
|---|---|
| انتشار دوم | مجوز صادر نشد؛ و هر Build پیش‌نمایش با تصویر قدیمی به دیتابیس زنده وصل می‌شود |
| اثبات عدم تغییر دیتابیس | به لاگ Neon/`audit_event` دسترسی ندارم؛ `audit_event` وجود ندارد |
| آزمون B تا F به‌صورت واقعی | نیازمند اجرای `selftest` در یک محیط Node؛ در این چت shell نیست |
| شاهد `database.writes:false` | ساخته نشده؛ پیشنهاد برای دور بعد |
| آزمون RBAC | بدون `roles`/`users` ممکن نیست |

## ۸. پیشنهاد گام بعد

1. تنظیم `IRX_ENV=preview` روی میزبان پیش‌نمایش (تأیید شما) — تا تصویر بعدی حتی بدون Dev به
   دیتابیس زنده وصل نشود.
2. افزودن `database.writes` به `/api/health` (بولین: آیا این پروسه pool دارد) تا نبود نوشتن
   **مشاهده‌پذیر** شود، نه استنتاجی.
3. یک انتشار کنترل‌شدهٔ دوم با همان تنظیم، برای اجرای ۶ assert محیط، ۳ assert CSRF و شمارش `_site`.
4. بازبینی تاریخچهٔ Neon از سوی شما برای دورهٔ پیش‌نمایش قبلی.


## ۹. دسترسی به این بررسی از داشبورد

| جزء | جای آن |
|---|---|
| مسیر خواندن | `server/index.js` → `"/api/env-review": "ENV-ISOLATION-REVIEW.md"` |
| دکمه | `irx-command.html` → «بررسی جداسازی محیط‌ها» / «Isolation review» |
| گارد | بدون نشست ۴۰۱؛ با نشست و بدون `x-irx-csrf` ۴۰۳؛ با هر دو ۲۰۰ |
| آزمون | `tools/http-test.js` — «the isolation review is refused without a session» و «the owner reads the isolation review» |

این سند در `_site` نیست، پس روی میزبان ایستا خوانده نمی‌شود. **وضعیت: NOT VERIFIED** تا اجرا.
