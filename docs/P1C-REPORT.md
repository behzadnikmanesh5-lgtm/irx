# IRX — گزارش میانی: گارد `auth/me`، نشان «SAMPLE DATA» و `decoding="async"`

هیچ Commit، Push، Migration، Restore، تغییر دیتابیس، تغییر تنظیمات یا انتشار Production انجام
نشد.

**وضعیت راستی‌آزمایی:** یک تلاش کنترل‌شدهٔ انتشار در همین دور مجاز بود و **شکست خورد**
(«The network connection was lost»)؛ با تلاش‌های دور پیش، پنج شکست پیاپی. پس طبق دستور
متوقف شدم و همهٔ آزمون‌های این دور **NOT VERIFIED** ثبت می‌شوند. هیچ PASSی اعلام نمی‌شود.

آنچه **واقعاً** بررسی شد، فقط محتوای فایل‌هاست (جست‌وجوی متن)، نه اجرای آن‌ها.

---

## ۱. آزمون هم‌میزبان — NOT VERIFIED

- **کجا:** `tools/selftest.js:1187` و پس از آن (۷ assert).
- **چه می‌سنجد:** دو رشتهٔ متفاوت روی یک میزبان رد؛ دلیل «same host»؛ دو میزبان متفاوت جدا؛
  دیتابیس دوم روی همان سرور رد؛ رشتهٔ نیمه‌چسبیده با نام `postgresql://` رد؛ بازگردانی
  متغیرهای پروسه.
- **بی‌خطر است:** همهٔ رشته‌ها ساختگی، هیچ اتصال، هیچ کلید واقعی، تنظیمات دست‌نخورده.
- **نتیجه:** **NOT VERIFIED** — build اجرا نشد.

## ۲. گارد متد `/api/auth/me` — پیاده شد، NOT VERIFIED

| کار | جای کد | بررسی متن |
|---|---|---|
| فقط GET؛ بقیه ۴۰۵ | `server/index.js:511-520` | `if (req.method !== "GET")` و `sendJSON(res, 405…)` |
| هدر `Allow: GET` | `server/index.js:515` | `res.setHeader("allow", "GET")` |
| بدنهٔ GET بدون تغییر | همان تابع | فقط سه خط بررسی متد پیش از `auth.session` اضافه شده؛ شیء پاسخ دست‌نخورده |

**assertهای تازه** در `tools/http-test.js`:

| نام assert | چه می‌سنجد |
|---|---|
| «the dashboard's own request reads the sign-in record» | GET با `Accept: application/json` → ۲۰۰ |
| «the sign-in record is not writable» | POST → ۴۰۵ |
| «the refusal names the only method» | هدر `allow` دقیقاً `GET` |
| «a delete of the sign-in record is refused» | DELETE → ۴۰۵ |
| (پیش‌تر) «a visitor is told it is not signed in»، «the owner reads the sign-in record» | GET بازدیدکننده و مدیر → ۲۰۰، بدون تغییر |

**نتیجه:** کد در جای خود است؛ رفتار **NOT VERIFIED**.

## ۳. `M-107` — نشان «SAMPLE DATA / داده نمونه» در سطح صفحه

| کار | جای کد | بررسی متن |
|---|---|---|
| نشان در سربرگ | `irx-command.html:419` | `<b class="tag" id="sampleBadge" hidden></b>` |
| متن انگلیسی | `irx-command.html:477` | `sampleBadge: "SAMPLE DATA"` |
| متن فارسی | `irx-command.html:534` | `sampleBadge: "داده نمونه"` |
| رنگ و پنهان‌شدن | `irx-command.html:3011` | `badge.hidden = !state.sample;` |
| منبع تصمیم | `irx-command.html:3023` | `state.sample = !data || data.storage !== "postgres";` |
| خواندن هنگام بالا آمدن | `irx-command.html:4268` | `readSample();` در `boot()` |

**قاعده‌ای که پیاده شد:** نشان تنها وقتی دیده می‌شود که داده، دادهٔ نمونه است. پاسخ از گزارش
سلامت خود سرور می‌آید (`/api/hidden` نه — `/api/health`)، نه از حدس صفحه: دیتابیس
`postgres` = رکورد واقعی → نشان **پنهان**؛ حافظهٔ سرور یا نسخهٔ محلی = دادهٔ نمونه → نشان
**دیده می‌شود**. متن کنار فوتر هم همان شرط را دارد (پیش از این همیشه «دادهٔ نمونه» می‌گفت،
حتی وقتی رکورد واقعی بود).

**assertهای تازه (متن‌خوان) در `tools/selftest.js`:** «the sample badge is on the page»،
«…written in English»، «…written in Persian»، «the badge follows the server's storage answer»،
«a stored record is not labelled sample»، «the badge is read at start-up».

**محدودیت صادقانه:** این assertها وجود و شرط را از **متن فایل** می‌خوانند؛ نمایش واقعی نشان
در مرورگر آزموده نشده. برای همین `M-107` همچنان `PARTIAL` می‌ماند.

**فیلد داده، Migration یا تغییر دیتابیس:** انجام نشد (ممنوع بود). پس برچسب، سطح صفحه است، نه
ویژگی رکورد.

## ۴. تصاویر — `decoding="async"`، بدون حدس ابعاد

| فایل | تغییر | `alt` | `loading` |
|---|---|---|---|
| `app.js:114` | `decoding="async"` افزوده شد | همان `product.name` (معنادار) | `lazy` (بی‌تغییر) |
| `irx-app.js:193` | `decoding="async"` افزوده شد | همان نام محصول (معنادار) | `lazy` (بی‌تغییر) |

- `width`/`height` **افزوده نشد**: اندازهٔ واقعی پیکسل تصاویر در این محیط خوانده نمی‌شود و
  حدس زدنش ممنوع بود.
- `alt=""` برای تصویر تزئینی **افزوده نشد**: در این دو محل، تصویر، تصویر همان محصول است و
  `alt` آن معنادار است؛ تصویر تزئینی جداگانه‌ای در صفحهٔ عمومی پیدا نشد (سربرگ، پس‌زمینهٔ CSS
  است، نه `<img>`).

---

## ۵. حفظ تغییرات قبلی (P0 و P1)

بررسی متن پیش از این تغییرها انجام شد و همه سر جای خود هستند: `'meta','activity'` در
`docs/migrations/001-row-storage.sql:36`، `contacts add column if not exists email` در خط ۶۲،
بخش «به‌روزرسانی P0» در `docs/MASTER-IMPLEMENTATION-MATRIX.md:1311`، «وضعیت امروز گام‌ها» در
`docs/MASTER-REMAINING-WORK.md:121`، یافتهٔ `auth/me` در `docs/MATRIX-STATUS-REVIEW.md:92`.
هیچ فایلی حذف یا بازنویسی نشد؛ هر تغییر، جای مشخص خود را دارد.

## ۶. فایل‌های تغییرکرده (بدون Commit)

| فایل | این دور |
|---|---|
| `server/index.js` | گارد متد `auth/me` + هدر `allow` |
| `tools/http-test.js` | ۴ assert تازه برای گارد |
| `irx-command.html` | نشان `SAMPLE DATA` / «داده نمونه»، شرط دیتابیس، `readSample()`، فوتر شرطی |
| `tools/selftest.js` | ۷ assert هم‌میزبان + ۶ assert متن‌خوان نشان |
| `app.js` | `decoding="async"` |
| `irx-app.js` | `decoding="async"` |
| `docs/P1C-REPORT.md` | همین گزارش |

از دورهای P0 و P1 همچنان تغییرکرده‌اند: `Dockerfile`، `docs/ENV-INVENTORY.md`،
`docs/MASTER-IMPLEMENTATION-MATRIX.md`، `docs/MASTER-REMAINING-WORK.md`،
`docs/MIGRATION-PACKAGE.md`، `docs/migrations/001-row-storage.sql`، `docs/MATRIX-STATUS-REVIEW.md`،
`docs/MIGRATION-001-002-003-REPORT.md`، `docs/NEXT-PHASE-PLAN.md`، `docs/P0-REPORT.md`،
`docs/P1-REPORT.md`، `docs/P1B-REPORT.md`، `docs/SECRETS-AND-RESTORE-TEST.md`،
`tools/env-check.js`، `tools/matrix-count.js`.

**Branch:** `main` روی `5ad591a`؛ Commit و Push: هیچ.

## ۷. ماتریس ۱۱۰ موردی

- آخرین شمارش **تأییدشده با ابزار** (پیش از این دور، در build سبز): TESTED ۲۳ · IMPL NOT
  TESTED ۱۲ · PARTIAL ۲۴ · NOT IMPLEMENTED ۳۴ · NOT VERIFIED ۱ · BLOCKED ۱۲ · SUPERSEDED ۳ ·
  N/A ۱ = ۱۱۰.
- این دور: **هیچ ردیفی ارتقا نیافت.** `M-107` همچنان `PARTIAL` است، چون نمایش واقعی نشان
  آزموده نشده؛ `M-25` همچنان `PARTIAL` است و گارد متد به آن ردیف مربوط نیست.
- `tools/matrix-count.js` این برابری را در build می‌سنجد؛ چون build اجرا نشد، شمارش این دور
  **NOT VERIFIED** است.

## ۸. موارد NOT VERIFIED این دور (همه با یک علت)

| مورد | علت |
|---|---|
| ۷ assert هم‌میزبان | انتشار شکست خورد |
| ۴ assert گارد `auth/me` | همان |
| ۶ assert متن‌خوان نشان `M-107` | همان |
| `decoding="async"` روی دو `<img>` | همان |
| شمارش ماتریس پس از تغییرها | همان |

## ۹. اولویت بعدی

1. **یک انتشار موفق** — تنها راه تبدیل پنج مورد بالا از NOT VERIFIED به نتیجهٔ واقعی.
2. اگر انتشار سبز شد: ثبت شاهد `M-107` در `docs/MATRIX-STATUS-REVIEW.md` و بررسی اینکه
   نشان در حالت حافظه دیده می‌شود و در حالت `postgres` پنهان.
3. پس از آن: نشان کنار هر فهرست (اگر بخواهید)، `width`/`height` با اندازهٔ واقعی تصاویر از
   شما، و هر چیز Dev/Restore/Migration همچنان BLOCKED.


## ۱۰. دسترسی به همین گزارش از داشبورد

این سند به داشبورد وصل شد، تا در «Files» تنها نمانَد:

| جزء | جای آن |
|---|---|
| مسیر خواندن | `server/index.js:1146` → `"/api/p1c": "P1C-REPORT.md"` در نگاشت `DOCS` |
| دکمه | `irx-command.html:2406` → «گزارش گارد و نشان نمونه» / «Guard & sample report» |
| رفتار دکمه | `irx-command.html:3840` → همین مسیر را می‌خواند و متن را در `#planText` می‌گذارد |
| گارد | همان گارد بقیهٔ گزارش‌ها: بدون نشست ۴۰۱، با نشست مدیر ۲۰۰ |
| آزمون | `tools/http-test.js:144` (بازدیدکننده ۴۰۱) و `:209` (مدیر ۲۰۰ و متن خود سند) |

`docs/` در سایت عمومی بسته می‌ماند (`HIDDEN` و `robots`)، پس این گزارش فقط با نشست مدیر
خوانده می‌شود و نسخهٔ دومی از متن داخل صفحه نیست.

**نتیجهٔ اجرا:** انتشار برای تأیید همین اتصال هم شکست خورد
(«The network connection was lost»)، پس نمایش گزارش از داشبورد **NOT VERIFIED** است؛
بررسی متن نشان می‌دهد مسیر، دکمه و نگاشت در جای خود هستند.
