# IRX — گزارش دور ۹۴: نمای شکاف‌های تازهٔ دیده‌بان

این سند شاهد کار دور ۹۴ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres** یا **Restart** همراه است.

## ۱. انتخاب و شکاف

فهرست دیده‌بان (دور ۸۹) برای هر بازار `gapNew`، سمت کمبود کنونی، تقاضای تازه، خوانش پیشین و تاریخچهٔ خوانش‌ها (دور ۹۳) را می‌گفت، ولی مالک نمی‌توانست فقط بازارهایی را ببیند که شکاف تازه دارند یا سمت کمبودشان عوض شده؛ باید همهٔ ردیف‌ها را می‌خواند و خودش جدا می‌کرد. این دور صافی `?gaps=new` را در سرور روی فهرست (و CSV آن) می‌گذارد و دکمهٔ «فقط شکاف‌های تازه» را در پنل صفحهٔ فرمان می‌آورد. این آخرین بند باز نقشهٔ کار بود؛ **نقشهٔ کار را کامل کرد** و جدول ۳۲۱ را تغییر نمی‌دهد.

## ۲. پیاده‌سازی (Code)

- `server/watchlist.js` (۷۲۲ → ۷۳۸ سطر):
  - `list(input, who, sources)`: `gaps = lower(body.gaps, 20)`؛ هر مقدار جز `new` (و خالی) ۴۰۰ «the gaps filter is gaps=new»؛ پس از `rows.slice(0, KEEP).map(rowOf)` اگر `gaps === "new"` فقط ردیف‌هایی می‌مانند که `gapNew === true` و `count = kept.length`؛ پاسخ `{ ok: true, storage: mode(), count, gaps, watches: kept, note: NOTE }` — میدان تازهٔ `gaps` (`""` یا `"new"`).
  - `gapNew` از پیش در `rowOf` ساخته می‌شد: شکاف کنونی هست و یا خوانش پیشین شکافی نداشت یا `missing` عوض شده؛ صافی همین پرچم را می‌خواند و **در سرور** اجرا می‌شود، نه در صفحه.
  - ردیف همان کلیدهای `gapNew`، `gap.side`، `gap.missing`، `new.{cases,qty}`، `reasons`، `previous` و `history` را دارد؛ هیچ هویتی (خریدار، شرکت، شناسهٔ پرونده) در پاسخ نیست.
- `server/index.js` (۵۴۴۱ سطر): مسیر `GET /api/watchlist` صافی را از نشانی می‌خواند و به `store.watchList({ who: wlWho, gaps: String(url.searchParams.get("gaps") || "").trim() })` می‌دهد؛ مسیر CSV هم از همان `listed.watches` فیلترشده سطر می‌سازد (`x-irx-rows` همان شمار فیلترشده). شرح مسیر گسترش یافت.
- `server/store.js` و `server/rbac.js` تغییری نخواستند: `store.watchList` بدنه را از پیش به `watchlist.list` می‌داد و حق `state:read` روی مسیر بود.
- `irx-command.html` (۱۰۲۰۳ سطر):
  - در پنل دیده‌بان، کنار دکمهٔ افزودن، دکمهٔ `<button class='btn' type='button' data-room-act='wl-gaps'>`؛ در `roomClick`: `if (act === "wl-gaps") { roomLoad("watchlist", "/api/watchlist?gaps=new"); return; }`.
  - دو واژهٔ دوزبانه در هر دو فرهنگ `MORE.en` و `MORE.fa`: `wlGaps` («New gaps only» / «فقط شکاف‌های تازه») و `wlGapsNone` («No market has a new gap or a changed missing side right now.» / «هیچ بازاری اکنون شکاف تازه یا سمت کمبودِ عوض‌شده ندارد.»).
  - `wlOut()` متن خالی را از پاسخ سرور می‌خواند: `d.gaps === "new" ? t("wlGapsNone") : t("wlNone")`. صفحه هیچ قاعده‌ای تصمیم نمی‌گیرد و همان پاسخ سرور را چاپ می‌کند.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ۶ بررسی تازه در بلوک دور ۹۴؛ چاپی بی‌تغییر ۱۱۶۷ زیرا همهٔ بررسی‌ها پس از نخستین `await` هستند):** `list({gaps:"old"})` ۴۰۰ و `list({gaps:"new"})` روی بازار بی‌شکاف تازه خالی (شمار ۰، `gaps: "new"`)؛ تقاضای تازهٔ تنها بدون شکاف تازه یا تغییر سمت، بازار را بیرون نگه می‌دارد؛ افزودن یک فهرست منتشرشدهٔ DE/export → تنها همان بازار با `gapNew: true`، `gap.side: "buyer"`، `missing: ["buyer"]` (بی `listing`)، `new.cases: 1`، `new.qty: 5` و دلیل «missing side of the gap changed» و بی‌هویت و بی `REQ-G1`؛ بازار FR/import با فهرست منتشرشده → شکاف با سمت `supplier`، `missing: ["supplier"]` (بی `listing`)، `new.cases: 0` و همان دلیل و شمار ۲ با DE/export؛ و بررسی ایستا: مسیر `url.searchParams.get("gaps")` و `gaps: String(url.searchParams.get("gaps") || "").trim()` را دارد و صفحه `data-room-act='wl-gaps'`، `/api/watchlist?gaps=new`، `wlGapsNone` و `wlGaps:` را.
- **HTTP (`tools/http-test.js`، ۱۰۷۶ → **۱۰۸۰** (۴ بررسی تازه در `collectionLedgerTest`)):** `?gaps=old` ۴۰۰؛ `?gaps=new` پیش از تقاضا → شمار ۰؛ ساختن پروندهٔ DE/import با مقدار ۲ → شمار ۱، ردیف DE/import با `gapNew: true`، `gap.side: "supplier"`، `missing` شامل `supplier`، `new.cases: 1`، `new.qty: 2` و دلیل «a gap is open in this market and none was open at the previous reading»، بی `partyId`/`caseId`/`company` و بی‌شناسهٔ پرونده؛ خوانش دیده‌بان و ساختن و تأیید تأمین‌کنندهٔ DE → همان بازار در نما با `gap.side: "supplier"`، `missing` شامل `listing` و بی `supplier`، دلیل «missing side of the gap changed» و بی `caseId`؛ افزودن دیده‌بان DE/export → نما شمار ۱ (DE/export بیرون) و فهرست کامل شمار ۲ با `gapNew: false` برای DE/export؛ سپس بازار DE/export برداشته می‌شود.
- **Browser (`tools/browser-test.js`، ۶۳۲ → **۶۳۶** (۲ بررسی تازه در هر اندازه در `roomsScenario`)):** هر اندازهٔ صفحه کشور خودش را زیر نظر می‌گیرد (تلفن FR، دسکتاپ IT): افزودن بازار بی‌شکاف از فرم و کلیک «فقط شکاف‌های تازه» → نمای خالی با متن خالی خودش و بی‌خطا و بی‌سرریز؛ ساختن پرونده در همان بازار و کلیک دوباره → تنها ردیف همان بازار با سمت کمبود `supplier`، تقاضای تازهٔ «1 · 1»، دلیل نوشته و بی‌خطا، و پاسخ سرور `?gaps=new` هم‌خوان است (`gaps: "new"`، شمار ۱، `gapNew: true`، `side: "supplier"`، `newCases: 1`، `newQty: 1`، بی‌هویت)؛ سپس مالک بازار را با دلیل برمی‌دارد و فهرست دوباره خالی است (شمار ۰).
- `tools/stage-b-pg-flow-test.js` ۱۴۵ (بی‌تغییر؛ آزمون PG تازه‌ای برای این صافی افزوده نشد)، `tools/store-test.js` سبز، `tools/stage-a-gap-test.js` ۱۵، `tools/outbox-test.js` ۱۵، `tools/offline-test.js` ۱۴، `tools/stage-b-pg-test.js` ۱۷۲، `tools/backup-pg-test.js` ۱۵، `tools/firefox-test.js` ۹۲.

## ۴. CI

- **`140b061` (job `158822125791`، run `51401611301`) success (2m 49s) در اجرای نخست:**
  - `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۴۵، `browser-test` **۶۳۶** (Chrome/159.0.8154.58 در سرور حافظه، تلفن 430×932 و دسکتاپ 1280×800)، `firefox-test` ۹۲ (Firefox 162.0)، `outbox-test` ۱۵، `offline-test` ۱۴.
  - Stage A: `http-test` **۱۰۸۰** (مشتق: ۱۰۷۶ + ۴)، `stage-a-gap` ۱۵، `store-test` سبز؛ `selftest` **۱۱۶۷** (چاپی بی‌تغییر؛ ۶ بررسی تازه پس از نخستین `await`).
  - artifact `browser-shots` **۳۶ فایل، 8,501,788 بایت** (ID `17691274995`، SHA256 `0cfb829339e1ed751b6abafdec2b06970e38f41ab655468f2360c800a51bb1dd`).

## ۵. جدول ۳۲۱

**۳۰۲ کامل (۹۴٫۱٪)، ۴ جزئی (۱٫۲٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱؛ جمع دقیق درصدها ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۹۹٫۹. این دور ویژگی تازه‌ای از نقشهٔ کار بست و **هیچ ردیفی از ۳۲۱ تغییر وضعیت نداد**؛ نقشهٔ باقی‌مانده‌ها **۱۵ ردیف** (۰+۰+۶+۹) بی‌تغییر. نقشهٔ کار: **۲۹ از ۲۹ بند پیشین انجام شد** (این دور آخرین بند باز را بست) و چهار بند تازهٔ بعدی افزوده شد: صافی کشور روی فهرست دیده‌بان، یادداشت مالک بر هر بازار زیر نظر، خلاصهٔ هفتگی دیده‌بان در صندوق خروجی و سقف بازارهای زیر نظر برای هر حساب.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked (`IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` و `stage-a-package/`) و مخزن `../irx` دست‌نخورده‌اند. صافی شکاف‌های تازه تنها روی فهرست (JSON و CSV) است و خلاصهٔ دوره‌ای و درون‌بری از آن پیروی نمی‌کنند؛ آزمون PG تازه‌ای افزوده نشد (۱۴۵ بی‌تغییر)؛ Safari/WebKit و Android در این محیط در دسترس نیست؛ Firefox سناریوی چیدمان را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر).

## ۷. کارهای مالک (کمینه)

- `OWNER_MFA_SECRET` برای ردیف‌های ۸۰، ۲۵۳ و ۲۵۴.
- تصمیم‌های مالک: ۳۰/۲۱۴/۲۱۵ (هویت بصری کشور)، ۴۶ (متن حقوقی محرمانگی)، ۱۴۵ (تسویه)، ۱۷۷ (مترجم زنده).
- دسترسی/فنی: ۲۲۴/۲۷۹ (Safari/Android واقعی)، ۲۳۵ (منبع رسمی تحریم‌ها)، ۲۶۱ (اجرای مهاجرت واقعی)، ۲۶۳ (قفل نسخه)، ۲۶۴ (گواهی TLS/استقرار).
