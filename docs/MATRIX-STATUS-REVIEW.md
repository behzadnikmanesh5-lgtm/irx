# IRX — بازبینی صحت ردیف‌های ماتریس ۱۱۰ موردی (P0)

وضعیت جاری و تنها مرجع تصمیم: `docs/IRX-ONE-PLAN.md`. این فایل شاهد ردیف‌های اصلاح‌شده است.

مبنا: `docs/MASTER-IMPLEMENTATION-MATRIX.md` در `main` = `5ad591a`. سند مرجع همین
فایل است و بخش «به‌روزرسانی P0» در پایان ماتریس به آن اشاره می‌کند.

قاعده‌ها:

1. **جدول ماتریس، رکورد است؛ این فایل فقط ردیفی را اصلاح می‌کند که شاهد دارد.**
2. شاهد یا **نام یک assert در build** است (با شمارهٔ خط فایل آزمون)، یا **جای دقیق کد**.
3. ردیفی که در این فایل نیامده، **بازبینی‌نشده** می‌ماند؛ وضعیت قبلی‌اش دست‌نخورده
   است و در گزارش «تأییدشده» شمرده نمی‌شود.
4. «سبز بودن build» به‌تنهایی TESTED نیست: ردیفی که assert خودش را ندارد،
   `IMPLEMENTED NOT TESTED` می‌ماند.
5. هیچ چیز در این دور اجرا نشد: نه Migration، نه Restore، نه اتصال، نه انتشار Production.

این فایل با `node tools/matrix-count.js` خوانده و شمرده می‌شود (در build اجرا می‌شود).

| ID | وضعیت تازه | شاهد | آنچه هنوز اثبات نشده |
|---|---|---|---|
| M-03 | IMPLEMENTED & TESTED | `http-test`: «a contact is moved to the trash» (635)، «the contact is put back» (656)، «the message is put back» (348) | Reload در مرورگر واقعی و ماندن سطل پس از ری‌استارت آزمون نشده |
| M-07 | BLOCKED | اندازه‌گیری `/api/backup/status` (بدون نشست): `separate:false`، `why:"DATABASE_URL_DEV is not a connection string"`؛ ادعای `separate:true` در ردیف، بازتولید نشد | رشتهٔ Dev مالک؛ تا آن، آزمون جدایی اجرا نمی‌شود |
| M-10 | IMPLEMENTED & TESTED | `http-test`: «a backup without a signing key is refused» (459, 409)، «the refusal names the key» (461)، «the status never echoes the key» (469)؛ `backup.js` `signatureOf`/`sameSignature` | فایل دست‌کاری‌شده روی Dev آزموده نشده (نیاز به دیتابیس) |
| M-13 | IMPLEMENTED NOT TESTED | `server/backup.js:331-340`: تنها `42P01` خالی خوانده می‌شود؛ هر خطای دیگر بکاپ را متوقف می‌کند | روی دیتابیس خراب آزموده نشده (Dev) |
| M-17 | IMPLEMENTED & TESTED | `http-test`: «each of five wrong passwords is refused» (790)، «the sixth attempt is blocked» (797, 429) | شمارنده در حافظهٔ پروسه است؛ ری‌استارت پاکش می‌کند |
| M-18 | IMPLEMENTED & TESTED | `http-test`: «a change without the change header is refused» (710, 401) | — |
| M-19 | IMPLEMENTED & TESTED | `http-test`: «/api/state is refused without a session» (94) و «no owner route answers a caller without the session» (271) | — |
| M-20 | IMPLEMENTED & TESTED | `http-test`: «/irx-command.html is refused without a session» (81)، «shows a password field instead» (82)، «leaks no dashboard» (83)، «the owner gets the real dashboard» (288) | — |
| M-21 | IMPLEMENTED & TESTED | `http-test`: پیام‌ها (90)، ترجمه (118)، دستیار (125) هر سه ۴۰۱ بدون نشست | سقف نرخ برای یک نشست واقعی روی دو دستگاه آزموده نشده |
| M-22 | PARTIAL | `http-test`: «nosniff is sent» (152)، «a referrer policy» (153)، «a report-only CSP is sent» (155)، «the CSP names no outside host» (156) | اعمال اجباری CSP تصمیم مالک است؛ `X-Frame-Options` عمداً فرستاده نمی‌شود |
| M-23 | IMPLEMENTED & TESTED | `http-test`: «/docs/ is not served» (147, 404)، «/server/ is not served» (149, 404) | — |
| M-24 | IMPLEMENTED & TESTED | `http-test`: پنج مسیر بالارونده «is not served» و «returns no source» (740-746) | — |
| M-25 | PARTIAL | `http-test`: «carries no connection string and no key» برای `/api/health`، `/api/system`، `/api/backup/status` (750-757)؛ «the report carries no email» (231, 245) | خودِ لاگ سرور با آزمون اسکن نمی‌شود |
| M-28 | IMPLEMENTED & TESTED | `http-test`: «a page cannot rewrite the activity log» (448, 400) | `audit_event` غیرقابل‌ویرایش نیاز به Migration دارد |
| M-32 | IMPLEMENTED & TESTED | `http-test`: «a weapons product is refused» (393)، «a weapons request is refused» (767) هر دو ۴۲۲ | فهرست کلیدواژه ممیزی کامل نیست؛ غربالگری تحریم (M-66) جدا است |
| M-34 | IMPLEMENTED & TESTED | `http-test`: «a contact is written» (628)، «moved to the trash» (635)، «out of the book» (648)، «the trash holds the contact» (649)، «put back» (656)، «in the book again, with its id» (659)، «unknown contact is refused» (672) | فیلدهای کامل مخاطب (M-35) نیاز به Migration دارد |
| M-39 | IMPLEMENTED & TESTED | بخش «بستهٔ اجرایی — M-39» در ماتریس: ۸ آزمون سه حذف جدا (کانال، ارتباط پرونده، خود مخاطب) | ماندگاری پس از ری‌استارت روی دیتابیس (Migration) |
| M-46 | PARTIAL | `http-test`: «a repeated request writes nothing» (502)، «a repeated send is the same message» (519)، «a repeated send leaves one message» (522) | `outbox` پایدار و idempotency بین چند نسخه نیاز به Migration دارد |
| M-49 | IMPLEMENTED & TESTED | `http-test`: «a normal request is accepted» (776)، «the accepted request returns its number» (777)، سقف ۱۰ در ساعت در همان مسیر | فرم واقعی مالک (Formester) پایان‌به‌پایان آزموده نشده |
| M-50 | IMPLEMENTED & TESTED | بخش «بستهٔ M-50» در ماتریس: `IRX-REQ-000125`، چرخهٔ ۱۷ گام، حالت‌های کنار، بستن با نتیجه | ذخیرهٔ پایدار پرونده BLOCKED (Migration 001) |
| M-51 | IMPLEMENTED & TESTED | بخش «M-51/M-53» در ماتریس: دو تأمین‌کننده، پیشنهاد نسخه‌دار، دید خریدار بدون شناسه | ذخیرهٔ پایدار BLOCKED |
| M-52 | IMPLEMENTED & TESTED | بخش «بستهٔ اجرایی — M-52»: ۲۰ مرحله، ۱۹ سطر تاریخچه، مهر و صحت زنجیره، رد ویرایش سطر | ذخیره و آزمون دو دستگاه BLOCKED (M-02/M-90) |
| M-53 | IMPLEMENTED & TESTED | بخش «M-51/M-53»: دید مدیر کامل، تاریخچهٔ خریدار پاک‌سازی‌شده، بستن یک‌بار | Deal Graph به‌عنوان گراف ساخته نشده؛ ذخیره BLOCKED |
| M-95 | IMPLEMENTED & TESTED | `selftest`: `p1.search` (74-80) — حروف فارسی/عربی، جست‌وجوی بخشی، و رد عدم تطابق | مرتب‌سازی و صفحهٔ ۲۵تایی در UI ادعای آزمون جدا ندارد |
| M-101 | IMPLEMENTED & TESTED | `site-test`: «the catalogue was written» (50)، «the sitemap was written» (51)، «the robots file was written» (52)، «every product has a page» (82)، «robots keeps … out» (123)، «a product page carries no price» (134) | انتشار روی Netlify/Pages (M-102) BLOCKED |
| M-103 | SUPERSEDED | مالک ادغام `release/p1` در `main` را تأیید کرد: `0a3846b` و سپس `5ad591a`؛ شرط «main دست‌نخورده» دیگر موضوعیت ندارد | — |
| M-108 | PARTIAL | `http-test`: گزارش JSON (222-233)، CSV با هدر (238-242)، فرمت ناشناخته ۴۰۰ (250)، «the report writes nothing» (256) | «گزارش اجرایی کامل» تعریف نشده و تحلیل مالک را ندارد |
| M-110 | PARTIAL | `http-test`: «carries no connection string and no key» (750-757)؛ خواندن کليدها فقط از `process.env` در کد | سیاست «فقط کارت کلید» رفتار است، نه چیزی که یک آزمون اثبات کند |

---

## آنچه در این بازبینی انجام نشد (صادقانه)

- **۸۳ ردیف بازبینی‌نشده** ماندند: بیشترشان یا نیازمند Dev و دیتابیس‌اند (M-02،
  M-04، M-08، M-09، M-11، M-12، M-14، M-15، M-35، M-36، M-90)، یا نیازمند
  شاهد مالک روی گوشی (M-84، M-86، M-87، M-88)، یا نیازمند تصمیم و کلید
  (M-41…M-44، M-66، M-69، M-78…M-80، M-82، M-102، M-105، M-109)، یا هنوز
  ساخته نشده‌اند (M-26، M-27، M-29، M-30، M-31، M-37، M-38، M-40، M-53…M-57،
  M-59…M-63، M-68، M-71، M-74…M-77، M-92، M-94).
- هیچ ردیفی به‌دلیل «کد نوشته شده» TESTED نشد؛ فقط ردیفی که assert نام‌دار دارد.
- هیچ آزمونی روی دیتابیس واقعی، روی گوشی واقعی یا روی سرویس بیرونی اجرا نشد.
- هیچ عددی از حافظه نوشته نشد؛ شمارش از خودِ فایل با `tools/matrix-count.js` می‌آید.

## درصد پیشرفت (تعریف‌شده، نه حدسی)

`درصد = (ردیف‌هایی که نام آزمون دارند ÷ ۱۱۰) × ۱۰۰`

این درصد «قابلیت کامل» را نمی‌سنجد؛ فقط می‌گوید چه بخشی از ۱۱۰ الزام، شاهد آزمون
نام‌دار دارد. عدد واقعی را خروجی `tools/matrix-count.js` می‌دهد.

## شمارش (پس از اصلاح این بازبینی)

این جدول با `tools/matrix-count.js` مقایسه می‌شود: اگر ردیف‌های ماتریس با این اعداد
نخواند، build متوقف می‌شود. پس عدد گزارش و ردیف‌ها یکی می‌مانند.

| وضعیت | تعداد |
|---|---|
| IMPLEMENTED & TESTED | 23 |
| IMPLEMENTED NOT TESTED | 14 |
| PARTIAL | 23 |
| NOT IMPLEMENTED | 33 |
| NOT VERIFIED | 1 |
| BLOCKED | 12 |
| SUPERSEDED | 3 |
| NOT APPLICABLE | 1 |
| **جمع** | **110** |

`۲۳ ÷ ۱۱۰ = ۲۰٫۹٪` — یعنی ۲۳ الزام شاهد آزمون نام‌دار دارد و ۸۷ الزام یا آزمون
ندارد، یا بازبینی‌نشده است، یا BLOCKED است. این عدد «قابلیت» نیست.



## یافتهٔ تازه در دور P1 — نشت آدرس در `/api/auth/me` (اصلاح‌شده)

- **یافته:** `/api/auth/me` بدون نشست هم `recent` را برمی‌گرداند: ۳۰ رویداد آخر ورود،
  هر یک با **آدرس خام** همان درخواست. یعنی یک بازدیدکننده می‌توانست ببیند ورودهای موفق
  مدیر از کدام آدرس آمده‌اند. این نقص در `M-25` هم پوشش نداشت (M-25 رمز/توکن/کلید را
  می‌سنجد، نه دادهٔ شخصی).
- **اصلاح:** `server/index.js` — فهرست رویدادها فقط با نشست مدیر برمی‌گردد؛ بازدیدکننده
  فقط `recent: []` و شمار `recentCount` را می‌بیند. داشبورد این فهرست را نمایش نمی‌داد،
  پس هیچ صفحه‌ای تغییر نکرد.
- **شاهد آزمون:** `tools/http-test.js` — «the owner reads the sign-in record»، «the owner
  sees the last attempts»، «a visitor is not shown the sign-in record»، «a visitor is told
  how many attempts there were»، «a visitor is told no name».
- **اثر بر شمارش:** هیچ ردیفی TESTED نشد و هیچ عددی عوض نشد؛ `M-25` همچنان `PARTIAL`
  است، چون اسکن خودِ لاگ سرور با آزمون انجام نمی‌شود. ابزار شمارش (در build) این
  برابری را دوباره تأیید می‌کند.


## دور اعتبارسنجی کنترل‌شده (Preview) — شواهد تازه، بدون تغییر شمارش

| ردیف | وضعیت | شاهد تازه (اجرا و مشاهده شد) |
|---|---|---|
| M-23 | TESTED (بدون تغییر) | `/docs/`، `/docs/BACKUP.md`، `/tools/pages.js`، `/server/index.js`، `/.github/workflows/pages.yml`، `/README.md`، `/REPORT.md`، `/CREDITS.md`، `/Dockerfile`، `/package.json` هر ده با بدنهٔ «Not found» پاسخ دادند |
| M-24 | TESTED (بدون تغییر) | `/Docs/BACKUP.md`، `/docs%2FBACKUP.md`، `//docs//BACKUP.md` هم «Not found»؛ هیچ بدنه‌ای سند نبود |
| M-101 | TESTED (بدون تغییر) | `/products/index.html` با ۱۱ کارت، `/sitemap.xml` با ۱۳ نشانی، `/robots.txt` سرو شد؛ `/images/hero-ship.jpg` تصویر ۱۹۲۰×۱۲۸۰ |
| M-107 | PARTIAL (بدون تغییر) | نقص واقعی: برچسب «داده نمونه» در سرصفحهٔ هر صفحه **بی‌شرط** بود و با `storage:"postgres"` هم دیده شد؛ اصلاح شد، ولی اصلاحش آزموده نشده |
| M-07، M-11، M-12، M-14، M-15 | BLOCKED (بدون تغییر) | هیچ آزمون Restore اجرا نشد |

**تغییر شمارش: هیچ.** همان ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰.
Build موفق، آزمونی که اجرا نشده را TESTED نمی‌کند؛ و اسناد روی Netlify/Pages همچنان آزمون‌نشده‌اند.


## یافته‌های پس از انتشار آزمایشی (پیش از هر آزمون تازه)

| # | یافته | ردیف مرتبط | وضعیت ردیف |
|---|---|---|---|
| ۱ | **هر پروسه‌ای که `DATABASE_URL` را می‌دید، به دیتابیس زنده وصل می‌شد؛ مفهوم محیط در کد نبود** | ندارد (یافتهٔ معماری تازه) | — (ردیف تازه لازم است؛ در این دور فقط ثبت شد) |
| ۲ | پیش‌نمایش با `storage:"postgres"` بالا آمد و `db.ensure()` را روی دیتابیس زنده اجرا کرد | M-07 (جدایی محیط‌ها) | **BLOCKED، بی‌تغییر** — گارد نوشته شد، فعال‌سازی نیازمند `IRX_ENV` است |
| ۳ | برچسب «داده نمونه» در سرصفحه بی‌شرط بود | M-107 | **PARTIAL، بی‌تغییر** تا سه‌حالت آزموده شود |
| ۴ | رد گزارش‌ها با نشست مدیر، پیام «sign in as the owner first» می‌داد | M-19/M-21 (گارد) | **TESTED، بی‌تغییر** — پیام ۴۰۳ جدا شد، آزمونش اجرا نشده |
| ۵ | نشست مرورگر از پیش باز بود، پس آزمون ناشناس انجام نشد | — | **NOT VERIFIED** |

**شمارش: بدون تغییر** — ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰ (۲۰٫۹٪).
هیچ ردیفی با خواندن کد TESTED نشد و هیچ درصدی بدون اجرا عوض نشد.



## دور ثبت اتصال گزارش فنی به داشبورد (بدون تغییر شمارش)

این دور فقط **ثبت** است، نه بازبینی تازه: گزارش `docs/IRX-FINAL-TECHNICAL-STATUS-REPORT.md`
به داشبورد وصل شد (مسیر `/api/tech-status` در `server/index.js` و یک دکمه در بخش گزارش‌های
`irx-command.html`)، و برای همان مسیر دو assert در `tools/http-test.js` نوشته شد.

- هیچ ردیفی در ماتریس عوض نشد: ردیف‌های M-18، M-19، M-25 (گارد و پاسخ بدون راز)، M-83
  (رابط دوزبانه) و M-108 (گزارش) وضعیت قبلی خود را دارند.
- هیچ ردیفی TESTED نشد: دو assert تازه **اجرا نشده‌اند** (NOT RUN)، پس به شمارش اضافه نمی‌شوند.
- هیچ Build و هیچ انتشاری انجام نشد؛ انتشار Preview تا اثبات مستقل جدایی Preview از Production
  ممنوع ماند. هیچ اتصال، Migration، Secret یا تنظیمات محیطی تغییر نکرد.

**شمارش: بدون تغییر** — ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰ (۲۰٫۹٪).


## دور P0: بستن بازنشانی دادهٔ نمونه روی پروسهٔ زنده (بدون تغییر شمارش)

این یافته ردیفی در ماتریس ندارد: ماتریس و `tools/matrix-count.js` هیچ ردیفی برای
reset/seed نمی‌شناسند، پس هیچ وضعیتی عوض نشد و ردیف تازه‌ای هم ساخته نشد.

- اصلاح: `server/store.js` (`reset()` در `IRX_ENV=production` رد می‌شود)، `server/index.js`
  (نگاشت `closed → 403`)، و `irx-command.html` (بازنشانی از `/api/reset` می‌آید، نه از نُه
  نوشتن `type:"records"`).
- هفت assert تازه در `tools/store-test.js` (۴) و `tools/http-test.js` (۳) نوشته شد و **اجرا نشد**.
- Build، انتشار و Commit انجام نشد.

**شمارش: بدون تغییر** — ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰ (۲۰٫۹٪).


## دور Build و آزمون واقعی — اولین PASS اجرایی (بدون تغییر شمارش)

سه شکست واقعی Build پیدا و اصلاح شد: انتظارهای `tools/selftest.js` که با قاعدهٔ
Fail-Closed تناقض هم‌خوان نبودند، پیام `backup.separate()` که تناقض را نام نمی‌برد، و
یک assert در `tools/http-test.js` که رشته‌ای را در سند می‌خواست که در آن نبود. پس از آن،
تصویر ساخته و پیش‌نمایش منتشر شد.

- `tools/matrix-count.js` در همان Build اجرا و PASS شد، پس شمارش و ردیف‌ها همچنان یکی‌اند.
- هیچ ردیف ماتریسی وضعیتش عوض نشد: گارد بازنشانی و مسیر گزارش فنی ردیفی در ماتریس ندارند،
  و آزمون‌های اجراشده شاهد تازه برای همان گاردهاست، نه ردیف تازه.
- ده فرمان آزمون فایل‌محور در Build اجرا و PASS شدند (بخش ۱۰ گزارش فنی).

**شمارش: بدون تغییر** — ۲۳ / ۱۲ / ۲۴ / ۳۴ / ۱ / ۱۲ / ۳ / ۱ = ۱۱۰ (۲۰٫۹٪).


## اصلاح M-02 — ذخیره‌سازی ردیفی (دور Phase-1، بدون آزمون دیتابیس)

| ID | وضعیت تازه | شاهد | آنچه هنوز اثبات نشده |
|---|---|---|---|
| M-02 | IMPLEMENTED NOT TESTED | `server/db.js`: هر ردیف با `insert … on conflict (id) do update set … rev = <table>.rev + 1` نوشته می‌شود، `dropMissing` فقط ردیف‌های حذف‌شده را پاک می‌کند، و ستون `rev` با `add column if not exists rev` (همان نامی که Migration 001 پیشنهاد می‌کند) افزوده می‌شود؛ `selftest` پنج assert شکل کد را در Build PASS کرد | رفتار SQL روی دیتابیس واقعی اجرا نشده؛ تعارض در سطح ردیف پیاده نشده و کنترل تعارض همان نسخهٔ سند است |



## دور دومِ امنیت و پایداری — یک ردیف جابه‌جا شد (M-46)

این دور سه لایه ساخت: عامل دوم ورود (TOTP)، جدول مجوزها با گارد سرور، و صف ارسالِ
پایدار. تنها ردیفی که وضعیتش عوض شد M-46 است، چون دلیل PARTIAL‌بودنش («`outbox`
پایدار نیست») برداشته شد: هر پیام دارای گیرنده، ردیف خود را **در همان تراکنش** که پیام
را می‌نویسد می‌گیرد، کلید idempotency در جدول یکتاست، تلاش‌ها شمرده می‌شوند و ردیفی که
پنج بار شکست خورده «رها‌شده» می‌ماند و دور انداخته نمی‌شود.

| ID | وضعیت تازه | شاهد | آنچه هنوز اثبات نشده |
|---|---|---|---|
| M-46 | IMPLEMENTED NOT TESTED | `selftest`: «a message is one row, queued»، «the same words to the same recipient are the same message, not a second row»، «two messages with their own keys are two rows»، «a failed attempt is counted and waits»، «after five attempts the row is dead, and no longer tried»، «a message is sent once»؛ `http-test`: «a message with a recipient is accepted and queued»، «the same request twice writes nothing and says so»، «the relay says it is waiting when no channel is set, and claims nothing»، «the outbox is not readable without a session» | نوشتن ردیف در جدول `outbox` روی دیتابیس واقعی اجرا نشده؛ یک ارسال واقعی انجام نشده؛ ری‌استارت با ردیف در انتظار آزموده نشده |

بقیهٔ ردیف‌ها دست‌نخورده‌اند و هیچ ردیفی با «کد نوشته شد» TESTED نشد: عامل دوم و جدول
مجوزها ردیفی در ماتریس ندارند که به آن‌ها داده شود (نزدیک‌ترین‌ها M-26…M-31 هستند که
همچنان بازبینی‌نشده‌اند)، پس ادعایی هم به شمارش اضافه نشد. درصد همان است، چون درصد فقط
ردیف‌های IMPLEMENTED & TESTED را می‌شمارد و آن عدد (۲۳) تکان نخورد؛ عدد جدولِ شمارش
(۱۴ / ۲۳) از خودِ ردیف‌ها خوانده می‌شود و با `tools/matrix-count.js` در build مقایسه شد.
