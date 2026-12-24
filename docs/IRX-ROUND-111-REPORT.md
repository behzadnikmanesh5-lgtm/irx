# IRX — گزارش دور ۱۱۱: خلاصهٔ روزانهٔ دیده‌بان در صندوق خروجی

این سند شاهد کار دور ۱۱۱ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و پنل دیده‌بان آماده بود، ولی خلاصهٔ روزانهٔ همان بازارها ساخته نمی‌شد. بند تازهٔ نقشهٔ کار: برای هر حساب دارای بازار زیر نظر که در یک روز شکاف تازه یا تقاضای تازه دارد، یک ردیف صندوق خروجی روی کانال internal با کلید `WATCHDAY:<day>:<account>` و فهرست بازارهای همان روز با دلیل هر کدام ساخته شود؛ `POST /api/watch-daily` صف کند و `GET` آن ردیف‌ها و برنامهٔ روز را فقط با حق `records:all` و بی‌تماس و بی‌شناسهٔ پرونده برگرداند؛ هر حساب در هر روز یک‌بار و اجرای دوم چیزی نمی‌افزاید و چیزی ارسال نمی‌شود؛ در پنل دیده‌بان دکمه‌های خواندن و صف‌کردن خلاصهٔ روزانه باشد؛ آزمون قواعد، HTTP/PG و مرورگر. این ویژگی تازهٔ نقشهٔ کار است و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchdaily.js` (جدید، ۲۷۶ سطر): `CHANNEL = "internal"`، `KEY_PREFIX = "WATCHDAY:"`، `KEEP = 200` و `NOTE`؛ `dayOf`/`today` روز واقعی UTC؛ `keyOf(day, accountId)` کلید `WATCHDAY:<day>:<account>`؛ `reasonOf` و `lineOf`؛ `wordsFor` واژه‌های انگلیسی و فارسی روز با بازارها و دلیل‌ها و بی‌تماس/بی‌شناسه؛ `outboxOf` ردیف صندوق خروجی internal به حساب با کلید روز؛ `dayOfKey` روز معتبر کلید را می‌خواند؛ `marketsFromBody` بازارها را از واژه‌ها برمی‌گرداند؛ `queuedDigestOf`/`queuedDigestsOf` فقط ردیف‌های `WATCHDAY:` را تازه‌ترین‌اول و حداکثر ۲۰۰ می‌دهند؛ `read(input, sources, who)` با `records:all` (وگرنه ۴۰۳)، روز نامعتبر ۴۰۰، گروه‌بندی بازارهای دارای شکاف تازه/تقاضای تازه (`watchlist.rowOf`) بر حساب (`by` یا owner)، مرتب‌سازی کشور و مسیر، کلید روز، `queued`/`outboxId` از ردیف هم‌کلید outbox، و پاسخ `{ok, engine, channel, day, accounts, markets, rows, queuedDigests, counts, note}`؛ صادرات تازه.
- `server/store.js` (۴۰۳۸ → ۴۱۲۷ سطر): `const watchdaily = require("./watchdaily.js")`؛ `watchDailyRead` با همان منابع `watchDigestSources` و `outboxRows()` و `storage`؛ `watchDailyRun` در `serializeWrite` با `preview` و اگر ردیف تازه‌ای نباشد `queued: 0` و `repeated`، و در `changeWith` هر ردیف تازه را با `outbox.queue(draft, watchdaily.outboxOf(row, at))` صف می‌کند و خط Audit `watch.daily` با `recordTable: "outbox"` و `source: "watchlist"` و `after` روز/حساب/شمار بازارها/کلید و یادداشت روز می‌نویسد؛ صادرات `watchDailyRead` و `watchDailyRun: guarded(watchDailyRun)`.
- `server/index.js` (۵۶۱۲ → ۵۶۷۵ سطر): مسیر `/api/watch-daily` با ۴۰۵ متد دیگر، ۴۰۱ بی‌نشانی، ۴۰۳ با `refuses(req, res, "records:all")`؛ `GET` با `store.watchDailyRead` و روز از query؛ `POST` با `authorized` و `sameOrigin` و سقف نوشتن و JSON معتبر و `store.watchDailyRun`؛ خطای ۵۰۰ با پیام روزانه؛ چیزی ارسال نمی‌شود.
- `server/rbac.js` (۳۶۹ → ۳۷۵ سطر): `GET /api/watch-daily` و `POST /api/watch-daily` با حق `records:all`.
- `irx-command.html` (۱۰۴۶۰ → ۱۰۵۱۴ سطر): ۹ واژهٔ دوزبانهٔ `wlDailyTitle`/`Hint`/`Load`/`Queue`/`Day`/`Account`/`Markets`/`Queued`/`None`؛ `wlDailyOut()` جدول روز، حساب، بازارها و دلیل هر کدام و زمان صف‌شدن را از `ROOM.data.watchDaily.queuedDigests` می‌سازد و حالت خالی دارد؛ در پنل دیده‌بان کنار خلاصه‌های هفتگی بخش خلاصهٔ روزانه با `roomLoadButton("wn-load", "wlDailyLoad")` و دکمهٔ `data-room-act='wn-queue'` و `roomNote("watchDaily")` و `div#wlDailyOut` آمد؛ شاخهٔ `wn-load` در `roomClick` مسیر `/api/watch-daily` را می‌خواند و `wn-queue` با `roomSend("watchDaily", "/api/watch-daily", {}, "/api/watch-daily")` صف می‌کند و سپس روز را می‌خواند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۸ بررسی همگام تازه؛ چاپی **۱۱۹۸** (۱۱۹۰ + ۸)، شمارشی ۱۲۲۰):** روز واقعی و کلید `WATCHDAY:<day>:<account>` و `dayOfKey` و رد `WATCHWEEK`؛ ۴۰۳ حساب scoped و ۴۰۰ روز نامعتبر؛ ردیف‌های برنامه برای دو حساب با بازارهای همان روز و دلیل‌ها و بی‌تماس/بی‌شناسه؛ دلیل تغییر سمت شکاف و بیرون‌ماندن بازار بی‌تازه؛ واژه‌های انگلیسی و فارسی و اسکن bypass؛ ردیف outbox با کانال internal و کلید روز و یک‌ردیفی اجرای دوم و خوانش بازارها از واژه‌ها؛ خوانش دوباره با `queued` و `queuedDigests` (فقط `WATCHDAY:`) و ردیف حساب دیگر و روز بعد؛ بررسی ایستای مسیر و store و rbac و دکمه‌های `wn-load`/`wn-queue` و `#wlDailyOut` و هر ۹ واژه در هر دو فرهنگ.
- **HTTP (`tools/http-test.js`، **۱۱۴۰** (۱۱۳۴ + ۶)):** ۴۰۱ بی‌نشانی و ۴۰۳ حساب scoped و ۴۰۰ روز نامعتبر در GET و POST؛ برنامهٔ روز با بازار DE/import و دلیل gap changed و بی `@`/`REQ-`/شناسهٔ پرونده و `queued: false`؛ `POST` یک ردیف outbox با کانال internal و `to` حساب و کلید `WATCHDAY:<day>:<account>` و متن بی‌تماس/بی‌شناسه؛ اجرای دوم همان روز `queued: 0` و `repeated >= 1`؛ روز بعد کلید و ردیف تازه؛ GET ردیف‌های صف‌شدهٔ هر دو روز با روز/حساب/بازارها/دلیل‌ها/زمان صف‌شدن و `queued: true` در برنامه.
- **Browser (`tools/browser-test.js`، **۶۷۸** (۶۷۶ + ۱ بررسی تازه در هر اندازه: تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800)):** هر دو اندازه با یک روز و یک حساب؛ افزودن بازار PT/import و پروندهٔ تازه؛ دکمهٔ خواندن `wn-load` جدول را از سرور می‌آورد؛ دکمهٔ صف‌کردن `wn-queue` POST می‌کند و جدول روز، حساب، بازار PT/import، دلیل `new case` و زمان صف‌شدن را بی‌خطا و بی‌سرریز نشان می‌دهد؛ GET برنامه و یک ردیف `WATCHDAY:<day>:<account>` را با `queued: true` و بی `@`/`REQ-`/شناسهٔ پرونده می‌دهد و فقط یک ردیف برای همان حساب در روز هست؛ اجرای دوم همان روز `queued: 0` و `repeated >= 1`؛ سپس بازار برداشته می‌شود.
- **Postgres/Restart (`tools/stage-b-pg-flow-test.js`، **۱۶۱** (۱۶۰ + ۱)):** پس از Restart واقعی و با پروندهٔ تازه در بازار زیر نظر، GET برنامهٔ روز و POST یک ردیف `WATCHDAY:` در جدول outbox با `to_ref` حساب و متن بی‌تماس/بی‌شناسه می‌سازد، خط Audit `watch.daily` در `audit_event` ثبت می‌شود، اجرای دوم همان روز چیزی نمی‌افزاید و GET ردیف صف‌شده و برنامهٔ `queued: true` را برمی‌گرداند.
- `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`cc8a21f` (job `159635205900`، run `51644561504`) success (2m 51s) در اجرای نخست:**
  - Stage A هر چهار سوئیت با کد خروج ۰: `selftest` **۱۱۹۸** چاپی (۱۱۹۰ + ۸ بررسی همگام تازه — شمارشی ۱۲۲۰)، `http-test` **۱۱۴۰**، `stage-a-gap` ۱۵، `store-test` سبز.
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` **۱۶۱**، `browser-test` **۶۷۸** (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - artifact `browser-shots` **8,505,418 بایت** (ID `17792202894`، SHA256 `40b643a41a417a77c93059bd47f89cca790f21ac8b1f9591819c97a953dd2c91`).

## ۵. جدول ۳۲۱ و نقشهٔ کار

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. **نقشهٔ کار ۴۶ از ۴۷** و یک بند باز مانده: بازگردانی بازار از بایگانی به فهرست دیده‌بان.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف و پرداخت/اشتراک خاموش است و MFA/محرمانگی/عملیات حساس دست‌نخورده‌اند؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. خلاصهٔ روزانه فقط یک ردیف برای هر حساب در هر روز UTC می‌سازد و همان ۲۰۰ ردیف تازه‌ترین `WATCHDAY:` را برمی‌گرداند؛ خروجی CSV روزانه در این بند نخواسته شده و ساخته نشد؛ چیزی ارسال نمی‌شود و ردیف برای رله در صندوق خروجی می‌ماند؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
