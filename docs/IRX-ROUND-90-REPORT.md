# IRX — گزارش دور ۹۰: اعلان دیده‌بان در صندوق خروجی

این سند شاهد کار دور ۹۰ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- فهرست دیده‌بان بازار محلی (دور ۸۹) شکاف موتور و تقاضای تازه را در خوانش نشان می‌دهد، ولی خوانش تازه چیزی را به مالک خبر نمی‌کرد: اگر تقاضای تازه‌ای یا شکاف تازه‌ای در بازار زیر نظر پیدا می‌شد، نه اعلانی در حساب مالک می‌نشست و نه ردیفی در صندوق خروجی. این ویژگی تازه **نقشهٔ کار** است (نه ردیفی از ۳۲۱) و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۴۴۶ → ۵۳۹ سطر) — قواعد اعلان دیده‌بان:
  - `CHANNEL = "internal"` (از همان فهرست مجاز `outbox.CHANNELS`)، `LEVEL = "info"`، `KEY_PREFIX = "WATCH:"`، `PATH_FA` برای نام فارسی مسیرها.
  - `dayOf(at)` روز UTC خوانش (`YYYY-MM-DD`) و `keyOf(day, country, path)` کلید یکتاسازی = روز + کشور + مسیر (`WATCH:<day>:<CC>:<path>`، حداکثر ۶۴ حرف).
  - `refOf(row)` ارجاع اعلان (`watch:<CC>:<path>:<day>`)؛ `wordsFor(row)` متن دوزبانه با کشور و مسیر و **بی‌ایمیل، بی‌تلفن، بی‌پیوند و بی‌هندل** (اسکن `server/bypass.js` هیچ نشانی در آن‌ها پیدا نمی‌کند)؛ `alertOf(row)` اعلان داخلی `{level, fa, en, ref, channel, age: 0, done: false, ownerId}`؛ `outboxOf(row, at)` ردیف صندوق خروجی `{channel: "internal", to: accountId, body: en, key, at}` — گیرنده شناسهٔ حساب مالک است، نه نشانی.
  - `reading(input, who, sources)`: برای هر بازار زیر نظر، پیش از جای‌گزینی خوانش، ردیف `rowOf` خوانده می‌شود؛ اگر `new.cases > 0` یا `new.qty > 0` یا `gapNew` باشد و کلید همان روز در صندوق خروجی (ردیف‌های `failed`/`dead` کنار گذاشته) نباشد، یک «طرح اعلان» با `{key, day, country, path, watchId, accountId, alert, outbox}` در پاسخ `alerts` برمی‌گردد. `accountId` شناسهٔ حساب خوانندهٔ مالک است (یا حساب ثبت‌کنندهٔ دیده‌بان) و در صورت نبود آن `"owner"`.
  - خوانش همچنان خوانش پیشین را جایگزین می‌کند و خط Audit `watch.reading` را می‌نویسد؛ هیچ چیزی از این ماژول ارسال نمی‌شود.
- `server/store.js`: `watchReading` در `serializeWrite` — `source.outbox = outboxRows()` (کلیدهای روز برای یکتایی)، خوانش ماژول؛ و اگر طرح اعلانی بود، در یک `changeWith` برای هر طرح: `applyAction(draft, { type: "alert-create", ...plan.alert })`، نشاندن `ownerId = plan.accountId` روی اعلان، `outbox.queue(draft, plan.outbox)` با کلید روز، و خط Audit `watch.alert` با `recordTable: "alerts"`، `source: "watchlist"` و `after: {country, path, day, key, accountId}`. پاسخ `read` شامل `alerts` ساخته‌شده (`{key, day, country, path, accountId, watchId, alertId, outboxId}`) و `audit` خوانش و اعلان است. هیچ چیزی ارسال نمی‌شود: ردیف در صندوق خروجی برای Relay می‌ماند.
- مسیر `/api/watchlist` (کنش `read`)، `server/rbac.js` و صفحهٔ فرمان تغییری نخواستند: اعلان در فهرست اعلان‌های حساب و ردیف در صندوق خروجی همان نماهای موجود دیده می‌شوند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۹ بررسی تازه در بلوک دور ۹۰؛ شمارش از ۱۱۶۵ + ۹ = **۱۱۷۴** مشتق):** کانال داخلی در فهرست مجاز، `LEVEL`/`KEY_PREFIX`/`dayOf`/`keyOf` (روز و مسیر دیگر = کلید دیگر)؛ متن‌های دوزبانه با کشور و مسیر و اسکن `bypass` بی‌نشان (هفت نشان)؛ اعلان داخلی روی حساب مالک با `ref: watch:<CC>:<path>:<day>`؛ ردیف صندوق خروجی روی کانال داخلی به حساب مالک با کلید روز؛ خوانش با تقاضای تازه → یک طرح اعلان (کلید، روز، حساب `USR-OWNER`، `watchId`، اعلان و ردیف) بی‌`@`؛ همان کلیدِ در صف → اعلان دوم نمی‌نشیند و ردیف `failed` مانع نیست؛ خوانش بی‌تازگی → هیچ اعلانی؛ شکاف تازه با برداشتن فهرست منتشرشده → اعلان با کلید `WATCH:<day>:FR:import`؛ بررسی‌های ایستای استور (`plan.alert`، `plan.outbox`، `outbox.queue(draft,`، `alert-create`، `watch.alert`، `source: "watchlist"`، `source.outbox = outboxRows()`، `changeWith(`) و مسیر (`store.watchReading(wlShared)`).
- **HTTP (`tools/http-test.js`، ۱۰۵۵ → **۱۰۶۶** (۸ + ۳ بررسی تازه در `collectionLedgerTest`)):** خوانشِ پس از پروندهٔ تازهٔ DE/export اعلان داخلی برای حساب مالک می‌سازد (`AL-…`، `ownerId` همان حساب، `ref: watch:DE:export:<day>`، بی‌`@`)؛ ردیف `/api/outbox` روی کانال داخلی به همان حساب با متن «DE / export» و بی‌تماس؛ پروندهٔ تازهٔ دوم در همان روز → خوانش `updated 1` و `alerts: []` و تنها یک ردیف صندوق خروجی برای کلید روز؛ خوانش با هیچ تازگی → `alerts: []`.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۴۰ → **۱۴۲**؛ ۲ بررسی تازه در ۱۲k2):** خوانش پس از Restart در DE/export اعلان `AL-…` و ردیف `OUT-…` می‌سازد؛ ردیف‌های `alerts` (`level: "info"`، `ref: watch:DE:export:<day>`، `done: false`)، `outbox` (`channel: "internal"`، `to_ref: "USR-OWNER"`، `idempotency_key: WATCH:<day>:DE:export`، متن بی‌`@`) و `meta` مالکیت (`irx:own:alerts:<id>` با `USR-OWNER`) در پایگاه داده هستند و `/api/state` مالک اعلان را با `channel: "internal"` و `ownerId: "USR-OWNER"` می‌خواند؛ پروندهٔ تازهٔ دوم در همان روز → `alerts: []` و شمار اعلان و ردیف همان کلید ۱ می‌ماند.
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۳۲ (بی‌تغییر)، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`ec6db93` (job `158675525186`، run `51359440243`) سرخ — فقط `selftest` با خطای نگارشی:** `Identifier 'wlRead' has already been declared` (نام تکراری در بلوک تازهٔ دور ۹۰)؛ باقی گام‌ها سبز بودند (از جمله `http-test` **۱۰۶۶**، `store-test`، `stage-a-gap` ۱۵، `outbox-test` ۱۵، `offline-test` ۱۴، `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۲، `browser-test` ۶۳۲، `firefox-test` ۹۲).
- **`558ff76` (job `158679953833`، run `51360712677`) success (2m 38s):** نام تکراری اصلاح شد (`wlReadOut`).
- **`8b1270f` (job `158682560877`، run `51361463226`) success (2m 22s) در اجرای نخست:**
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۴۲** (از ۱۴۰ + ۲ بررسی تازه پس از Restart واقعی)، `browser-test` ۶۳۲، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴.
  - Stage A: `http-test` **۱۰۶۶** (چاپی)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` (شمارش چاپی در برش لاگ نیامد؛ از شمارش پیشین + بررسی‌های تازه، همان روش دوره‌های پیش) ۱۱۶۵ + ۹ = **۱۱۷۴**.
  - artifact `browser-shots` **۳۶ فایل، 8,504,913 بایت** (ID `17673733698`، SHA256 `678b8b712601427f84e5ed0ac95475efebfa24d996eb8cd95277fd4382864d82`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰ مستقل + ۰ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته) بی‌تغییر. نقشهٔ کار: **۲۵ از ۲۹ انجام‌شده**؛ چهار بند بعدی باز است. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. اعلان و ردیف صندوق خروجی هیچ چیزی ارسال نمی‌کنند و ردیف برای Relay می‌ماند؛ صفحهٔ فرمان تغییری نخواست؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
