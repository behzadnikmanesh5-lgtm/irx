# IRX — گزارش دور ۸۸: اعلان شکاف بازار برای نمایندهٔ محلی

این سند شاهد کار دور ۸۸ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- رجیستری نمایندگان (دور ۸۱) کشور و حساب هر نماینده را می‌شناسد و موتور کشف داخلی (دور ۸۵) شکاف‌های بازار را می‌خواند، ولی این دو به هم وصل نبودند: شکافی که در کشور یک نمایندهٔ فعال پیدا می‌شد به خود او خبر داده نمی‌شد. این ویژگی تازه **فرارودی جدول ۳۲۱** است (یکی از ۲۴ بند نقشهٔ کار، نه یکی از ۳۲۱ ردیف).

## ۲. پیاده‌سازی (Code)

- `server/repgapalerts.js` (جدید، ۱۹۰ سطر) — قواعد اعلان شکاف بازار برای نمایندهٔ محلی:
  - `CHANNEL = "internal"` (از همان فهرست مجاز `outbox.CHANNELS`)، `LEVEL = "info"`، `KEY_PREFIX = "GAP:"`، `KEEP = 200`، `PATH_FA` برای نام فارسی مسیرها.
  - `dayOf` روز واقعی `YYYY-MM-DD` روی ساعت UTC و `today`؛ `keyOf(day, accountId, country, path)` کلید یکتاسازی = روز + حساب + شکاف (کشور و مسیر).
  - `read(input, sources, who)`: فقط نقش با `records:all` (دیگر ۴۰۳)؛ روز نامعتبر ۴۰۰؛ **شکاف‌ها تنها از `discovery.gapsOf` موتور کشف** و هیچ شکافی این‌جا محاسبه نمی‌شود.
  - فقط نمایندهٔ **فعال** (`status: "active"`) که کشورش کشور همان شکاف است و فقط وقتی **حساب فعال** رجیستری `repId` او را دارد؛ برای هر حساب یک ردیف `{key, day, repId, accountId, country, path, side, queued, outboxId}`.
  - `queued` از ردیف‌های صندوق خروجی با همان `idempotencyKey` (نه `failed`/`dead`) خوانده می‌شود — **هر شکاف برای هر حساب در هر روز یک‌بار**؛ روز بعد کلید تازه است.
  - `counts: {gaps, alerts, queued, fresh}`؛ بدون تماس: در پاسخ نه ایمیل، نه تلفن، نه `@` و نه شناسهٔ شخص.
  - `wordsFor`: متن دوزبانه با کشور و مسیر شکاف — بی‌ایمیل، بی‌تلفن، بی‌پیوند و بی‌هندل (اسکن `server/bypass.js` هیچ نشانی در آن‌ها پیدا نمی‌کند).
  - `alertOf(row)`: `{level, fa, en, ref: "gap:<country>:<path>:<day>", channel: "internal", age: 0, done: false, ownerId: accountId}` — اعلان داخلی روی همان حساب نماینده.
  - `outboxOf(row, at)`: `{channel: "internal", to: accountId, body: en, key, at}` — گیرنده شناسهٔ حساب است، نه نشانی.
- `server/store.js`: `repGapSources()` — رجیستری با `parties.list({ role: "system" })` (خوانندهٔ داخلی بی‌تماس)، پرونده‌ها از سند، `listings.everyListing()`، `markets.every()`، `reps.all({ role: "owner" })` و `accounts.list()`؛ `repGapAlertsRead`؛ `repGapAlertsRun` (با `serializeWrite`؛ پیش‌خوانش — اگر ردیف تازه‌ای نبود هیچ نوشتنی نمی‌شود؛ وگرنه در یک `changeWith`: برای هر ردیف تازه `applyAction` با `alert-create` و نشان‌کردن `ownerId` روی حساب، `outbox.queue` با کلید روز، و خط Audit `gap.alert` با `recordTable: "alerts"` و `source: "discovery"`؛ صادرات `repGapAlertsRead` و `repGapAlertsRun: guarded(...)`).
- `server/index.js`: مسیر `GET/POST /api/rep-gap-alerts` پیش از `/api/matching` — ۴۰۵، ۴۰۱، `refuses(req, res, "records:all")`؛ GET خوانش روز (پارامتر `day` اختیاری)؛ POST با `authorized`/`sameOrigin`/سقف نوشتن/JSON و `day` در بدنه؛ پاسخ ۲۰۰/۴۰۰/۴۰۳/۴۰۱/۵۰۰. چیزی ارسال نمی‌شود: ردیف در صندوق خروجی برای Relay می‌ماند.
- `server/rbac.js`: `["GET", "/api/rep-gap-alerts", "records:all"]` و `["POST", "/api/rep-gap-alerts", "records:all"]` (هیچ حق تازه‌ای نیامد).
- صفحهٔ فرمان تغییر نکرد: اعلان در فهرست اعلان‌های همان حساب و ردیف در صف صندوق خروجی دیده می‌شود (همان نماهای موجود).

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۱۰ بررسی تازه در بلوک دور ۸۸):** کانال داخلی در فهرست مجاز `outbox.CHANNELS` و کلید/سطح/مرز و فقط `discovery.gapsOf`؛ روز نامعتبر ۴۰۰ و نقش بی‌`records:all` ۴۰۳؛ فقط نمایندهٔ فعال کشور شکاف با حساب فعال (نمایندهٔ تأییدشده، معلق، بی‌حساب و کشور دیگر نه؛ حساب معلق نه)؛ خوانش بی‌تماس و بی‌ایمیل؛ متن‌های دوزبانه با کشور و مسیر و اسکن ضد دورزدن بی‌نشان؛ اعلان داخلی روی حساب (`ownerId`) با `ref` شکاف و روز؛ ردیف صندوق خروجی روی کانال داخلی به شناسهٔ حساب با کلید `GAP:<day>:<account>:<country>:<path>`؛ یک‌بار در روز (همان روز `queued`، روز بعد ردیف تازه، مسیر دیگر کلید دیگر)؛ ثبات با شکاف نداشتن؛ بررسی‌های ایستای مسیر/استور/ربک.
- **HTTP (`tools/http-test.js`، ۸ بررسی تازه در `collectionLedgerTest`):** نمایندهٔ DE ساخته و فعال می‌شود و حسابش با `repId` دعوت و وارد می‌شود؛ خوانش GET شکاف DE/export موتور را با حساب همان نماینده (هنوز `queued:false`) و بی‌تماس نشان می‌دهد؛ POST یک اعلان (`AL-…`) و یک ردیف صندوق خروجی (`OUT-…`) روی کانال داخلی در صف می‌گذارد؛ حساب نماینده اعلان خودش را در `/api/state` می‌خواند (کانال داخلی، `ownerId` حساب، بی‌تماس)؛ ردیف `/api/outbox` روی کانال داخلی به شناسهٔ حساب با متن بی‌تماس؛ اجرای دوم همان روز چیزی در صف نمی‌گذارد (`queued:0`, `repeated≥۱`)؛ روز بعد ردیف تازه با شناسه‌های تازه؛ روز نامعتبر/فراخوان بی‌نشست/حساب scoped ۴۰۰/۴۰۱/۴۰۳.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، ۱۳۵ → **۱۳۶**؛ ۱ بررسی تازه):** پس از Restart واقعی، سه پرونده در OM باز می‌شود (شکاف OM/export از خوانش موتور)، نمایندهٔ فعال OM و حسابش ساخته می‌شود؛ اجرای Pass اعلان داخلی و یک ردیف صندوق خروجی را در صف می‌گذارد؛ ردیف `outbox` در پایگاه داده (`channel:"internal"`, `to_ref` حساب، `idempotency_key` همان کلید، متن بی‌تماس) و ردیف `alerts` (`level:"info"`, `ref:"gap:OM:export:<day>"`, `done:false`) خوانده می‌شوند؛ حساب نماینده اعلان خودش را از `/api/state` پس از Restart می‌خواند؛ اجرای دوم همان روز `queued:0` و `repeated≥۱`.
- `tools/store-test.js` سبز (بی‌تغییر)، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/browser-test.js` ۶۲۸ (بی‌تغییر؛ صفحه تغییر نکرد)، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`2221a52` (job `158597640854`، run `51336794582`) success (2m 23s) در اجرای نخست:**
  - `stage-b-pg` **۱۷۲**، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۳۶** (از ۱۳۵ + یک بررسی تازه)، `browser-test` **۶۲۸**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴.
  - Stage A (شمارش چاپی در برش لاگ نیامد؛ از اجرای سبز پیشین + بررسی‌های تازه): `selftest` ۱۱۴۱ + ۱۰ = **۱۱۵۱**، `http-test` ۱۰۴۷ + ۸ = **۱۰۵۵**، `stage-a-gap` ۱۵، `store-test` سبز.
  - artifact `browser-shots` **۳۶ فایل، 8,499,075 بایت** (ID `17665000482`، SHA256 `a02c2a486590942f0c426c75a10d5ed390b60810ef04b00463ca30fc6b3fba3e`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای فرارودی جدول ۳۲۱ بست (یکی از ۲۴ بند نقشهٔ کار) و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰ مستقل + ۰ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته) بی‌تغییر. ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. اعلان هیچ تماسی ندارد و ردیف در صندوق خروجی برای Relay می‌ماند؛ هیچ چیزی از این ماژول ارسال نمی‌شود. Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
