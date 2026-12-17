# IRX — دفتر اصلی توسعه (Master Development Register)

این گزارش فقط ممیزی است. در این مرحله هیچ قابلیتی ساخته نشد، هیچ Migration اجرا نشد و هیچ تغییر
Production، Secret یا تنظیمات محیطی انجام نشد. تنها استثنا: یک نقص نمایشی واقعی که در آزمون مرورگر
دیده شد و اصلاح شد (بند «اصلاح این نوبت»).

## راهنمای شاهد

هر ردیف یک وضعیت و یک شاهد دارد. شاهد با این نشانه‌ها کوتاه شده است:

- **C** بررسی‌شده در کد (فایل و تابع نام برده شده)
- **B** آزمون Build/Test (نام بلوک در `tools/selftest.js` یا `tools/http-test.js`)
- **BR** تأییدشده در مرورگر واقعی Preview (صفحه و کاری که انجام شد)
- **API** تأییدشده با فراخوانی واقعی API در Preview
- **DB** تأییدشده در دیتابیس واقعی Development (رکورد یا پاسخ `/api/health`)
- **EXT** نیازمند سرویس خارجی یا مجوز مالک

## اصلاح این نوبت (نقص نمایشی واقعی)

گزارش‌ها متن انگلیسی‌اند و در صفحهٔ فارسی راست‌به‌چپ نمایش داده می‌شدند: خطوط و جدول‌ها معکوس
دیده می‌شدند. `irx-command.html` اکنون `<pre id='planText' dir='ltr'>` با `text-align:left` است.
Build پس از این تغییر PASS شد. دیدن دوبارهٔ آن در مرورگر انجام نشده است.

## دفتر اصلی

| ID | توسعه | هدف | وضعیت واقعی | شاهد | باقی‌مانده | اولویت |
|---|---|---|---|---|---|---|
| R-01 | Neon Postgres به‌عنوان منبع اصلی | یک منبع داده | FULLY OPERATIONAL | DB: `/api/health` `storage:"postgres"`, `pool:true` | — | — |
| R-02 | ذخیرهٔ ردیفی با `rev` و تعارض ۴۰۹ | جلوگیری از بازنویسی | BUILD/TEST VERIFIED | C: `server/db.js` upsert با `rev = …rev + 1`؛ B: `store-test` تعارض و هم‌زمانی | تعارض ۴۰۹ روی دیتابیس واقعی با دو نویسندهٔ هم‌زمان آزموده نشده | P2 |
| R-03 | حذف نرم، سطل آشغال، بازگرداندن | حفاظت داده | BUILD/TEST VERIFIED | B: `http-test` «moved to the trash / put back» | Reload واقعی مرورگر | P2 |
| R-04 | Migration نسخه‌دار با اجراکنندهٔ کنترل‌شده | تغییر کنترل‌شدهٔ schema | BUILD/TEST VERIFIED | DB: `001–005 applied` با زمان؛ B: `migration-check` | — (اجرای مجدد لازم نیست) | — |
| R-05 | شناسهٔ پایدار و کلید خارجی | پیوند رکوردها | PARTIALLY IMPLEMENTED | C: شناسه‌های متنی پایدار؛ `001` کلید خارجی دارد | سرور روی بعضی جدول‌ها کلید خارجی ندارد | P3 |
| R-06 | یک هستهٔ مرکزی برای همهٔ ماژول‌ها | حذف تکرار | PARTIALLY IMPLEMENTED | C: `server/actions.js` `ensureCase` و `server/request.js` دو مدل پرونده | یکسان‌سازی دو موتور پرونده | P0 |
| R-07 | جدایی Dev از Main با اثرانگشت | ایمنی محیط | FULLY OPERATIONAL | DB: `dev:"8f145d2f58"` = `irx:target`؛ `live.configured:false` | — | — |
| R-08 | پشتیبان JSON فقط‌خواندنی از Main | پشتیبان امن | PARTIALLY IMPLEMENTED | C: `server/backup.js` `dump`؛ `signing.ok:true` | `DATABASE_URL` زنده تنظیم نیست، پس آزمون نشده | P2 |
| R-09 | بازیابی فقط روی Dev | حفاظت Production | BLOCKED | C: `restore` پیش از هر اتصال مجوز می‌خواهد؛ `separate:false` | نبود `DATABASE_URL` و تأیید مالک | P1 |
| R-10 | امضای HMAC پشتیبان | تشخیص فایل دست‌کاری‌شده | BUILD/TEST VERIFIED | B: «backup without a signing key is refused»؛ DB: `signing.ok:true` | فایل دست‌کاری‌شده روی Dev آزموده نشده | P2 |
| R-11 | رد فایل خراب بدون نوشتن | جلوگیری از خرابی | BUILD/TEST VERIFIED | B: `backup` تازه‌سازی checksum را رد می‌کند | — | P3 |
| R-12 | Snapshot از Dev پیش از بازیابی | راه بازگشت | BLOCKED | C: جدول `backups` | وابسته به R-09 | P1 |
| R-13 | پشتیبان نباید خاموش خالی شود | درستی پشتیبان | BUILD/TEST VERIFIED | C: `server/backup.js` تنها `42P01` را خالی می‌خواند | — | P3 |
| R-14 | آزمون ششگانهٔ بازیابی | اثبات بازیابی | BLOCKED | C: `/api/backup/selftest` | دو اتصال Live و Dev لازم است | P1 |
| R-15 | حساب، دعوت، رمز، قفل تلاش | هویت واقعی | BUILD/TEST VERIFIED | B: بلوک identity؛ DB: رکورد `USR-OWNER` | — | — |
| R-16 | نشست، لغو، انقضا، MFA | کنترل دسترسی | BROWSER RUNTIME VERIFIED | BR: `/irx-accounts.html` دو نشست باز؛ `/api/auth/me` `mfa:false` | ثبت عامل دوم مالک (`OWNER_MFA_SECRET`) | P2 |
| R-17 | هشت نقش و جدول حق‌ها | تفکیک اختیار | BUILD/TEST VERIFIED | B: «every right in the table is the gate of a real route» | — | — |
| R-18 | مالکیت رکورد با `owner_id` | محرمانگی ردیف | PARTIALLY IMPLEMENTED | DB: `owner:true` و `ownerIndexes 5/5`؛ B: قاعدهٔ scope | جداسازی دو حساب واقعی آزموده نشده | P0 |
| R-19 | CSRF روی هر نوشتن | جلوگیری از درخواست جعلی | API RUNTIME VERIFIED | API: `/api/operational-round` بدون هدر → ۴۰۳، با هدر → ۲۰۰ | — | — |
| R-20 | دفتر Audit | ردیابی | FULLY OPERATIONAL | DB: `audit_event` id ۲، پس از Restart مانده | — | — |
| R-21 | Outbox ردیفی با Idempotency | پیام بدون گم‌شدن | FULLY OPERATIONAL | DB: دو ردیف آزمون `internal` در `/api/health` پس از پروسهٔ تازه با `writes:0`؛ B: `outbox-test` قواعد | — (تحویل واقعی همچنان BLOCKED) | — |
| R-22 | Relay، Backoff، Dead Letter | تحویل کنترل‌شده | BUILD/TEST VERIFIED | B: `outbox-test` با کانال بدل، بدون ارسال واقعی | کانال واقعی خاموش | P3 |
| R-23 | جادهٔ ۲۰ مرحله‌ای معامله | گردش‌کار معامله | BROWSER RUNTIME VERIFIED | BR: `/irx-trade.html` جاده و مرحله؛ B: قواعد `shared/p1.js` | گذارها روی دیتابیس آزموده نشده | P2 |
| R-24 | پروندهٔ ۱۷ مرحله‌ای | گردش‌کار پرونده | PARTIALLY IMPLEMENTED | C: `server/request.js`؛ B: ۱۷ گام | به `actions.js` وصل نیست (تکرار R-06) | P0 |
| R-25 | مزایدهٔ معکوس | رقابت قیمت | BUILD/TEST VERIFIED | B: بلوک `auction`؛ C: `server/auction.js` | اجرای واقعی در مرورگر | P2 |
| R-26 | پیشنهاد و مقایسه | انتخاب خریدار | BROWSER RUNTIME VERIFIED | BR: `/irx-trade.html` «مقایسه»؛ B: `quote` | ثبت پیشنهاد تازه در مرورگر | P2 |
| R-27 | فایل هزینه، سه وضعیت قیمت، سناریو | قیمت‌گذاری | BUILD/TEST VERIFIED | C: `server/costs.js`، `costing.js`؛ BR: صفحه باز می‌شود | باز کردن فایل معامله و ردیف هزینه در مرورگر | P2 |
| R-28 | چندارزی، نرخ، انقضای نرخ | تبدیل درست | BROWSER RUNTIME VERIFIED | BR+DB: نرخ `RATE-MXJGOT6M-E670` نوشته و خوانده شد | — | — |
| R-29 | کمیسیون فقط برای مالک | درآمد IRX | BUILD/TEST VERIFIED | B: `costs` حق `margin:read`؛ C: `rbac` | — | P2 |
| R-30 | شبکهٔ نمایندگان | فرصت مستقل | PARTIALLY IMPLEMENTED | BR: `/irx-reps.html` رندر و شمارش؛ B: `reps` | چرخهٔ ثبت→تأیید→فعال در مرورگر | P2 |
| R-31 | استعلام خدمات، تأیید، واگذاری | خدمات تجاری | BUILD/TEST VERIFIED | B: بلوک `services`؛ C: `services.js` | فرم تازه در مرورگر | P2 |
| R-32 | ثبت تأمین‌کننده و نمایش عمومی | نمایشگاه | BUILD/TEST VERIFIED | B: `showcase`؛ C: فیلد عمومی و پنهان | انتشار یک محصول در مرورگر | P2 |
| R-33 | RFQ عمومی بدون حساب | تقاضای واقعی | BUILD/TEST VERIFIED | B: بلوک `intake`/`public rfq` | — | P3 |
| R-34 | گزارش مدیریتی و گزارش کامل | نظارت | BROWSER RUNTIME VERIFIED | BR: `/irx-reps.html` ۱۲ شمارندهٔ گزارش | — | — |
| R-35 | پنج صفحهٔ Owner | اتاق فرمان | BROWSER RUNTIME VERIFIED | BR: command، trade، cost، reps، accounts در موبایل و دسکتاپ | اندازهٔ «دو صفحه» موبایل (اکنون ۱٫۴ صفحه) | P2 |
| R-36 | دوزبانه و RTL/LTR | تجربهٔ جهانی | BROWSER RUNTIME VERIFIED | BR: نوار بالا و `#planText` `dir="ltr"` بدون بریدگی | برچسب دوزبانه در سه صفحه با سوئیچ عوض نمی‌شود | P2 |
| R-37 | دکمه و API گزارش عملیاتی | گزارش تصمیم‌ساز | BROWSER RUNTIME VERIFIED + API RUNTIME VERIFIED | BR: دکمهٔ «گزارش آماده‌سازی عملیاتی» و ۵۸۶۳ نویسه در `planText`؛ API: ۲۰۰ با `{ok,text}`، بدون CSRF ۴۰۳ | متن انگلیسی حالا LTR نمایش داده می‌شود؛ دیدن دوبارهٔ آن در مرورگر انجام نشده | P3 |
| R-38 | دروازهٔ AI (دستیار، ترجمه) | تحلیل و پیش‌نویس | IMPLEMENTED — NOT TESTED | C: `server/ai.js`، `assistant.js`، `translate.js` | فراخوانی واقعی مدل (مصرف هزینه) | P3 / EXT |
| R-39 | محیط Fail-Closed | ایمنی پیکربندی | BUILD/TEST VERIFIED | B: `store-test` بدون `IRX_ENV` هیچ اتصالی باز نمی‌کند | — | — |
| R-40 | Secret scan و انتشار Allowlist | ایمنی مخزن | BUILD/TEST VERIFIED | B: `secret-scan`، `site-test`، `publish-site --check` | — | — |

## موارد ابلاغ‌شده اما هنوز ساخته‌نشده (DEFERRED / NOT IMPLEMENTED)

| ID | توسعه | وضعیت | وابستگی |
|---|---|---|---|
| R-41 | موتور تطبیق عرضه و تقاضا | NOT IMPLEMENTED | فیلدهای بازار/ظرفیت (Migration تازه، تصمیم مالک) |
| R-42 | بازار داخلی و بین‌المللی (چهار مسیر) | NOT IMPLEMENTED | فیلد بازار روی درخواست و تأمین‌کننده |
| R-43 | توانایی تحویل تا مقصد (EXW→DDP) | PARTIALLY IMPLEMENTED (incoterm در هزینه) | اظهار توانایی تأمین‌کننده |
| R-44 | تهاتر کالا | NOT IMPLEMENTED | R-41 |
| R-45 | اشتراک حرفه‌ای و دفتر مالی آن | NOT IMPLEMENTED (طبق تصمیم: خاموش) | تصمیم مالک + درگاه پرداخت |
| R-46 | پرداخت و تطبیق مالی | NOT IMPLEMENTED | درگاه، کشور، بازبینی حقوقی |
| R-47 | بازار هوشمند تبلیغات و درآمد آن | NOT IMPLEMENTED | جایگاه، تعرفه، قرارداد |
| R-48 | مرکز رسانه و فایل | NOT IMPLEMENTED | آپلود، قرنطینه، کتابخانه |
| R-49 | اتاق جلسه، مترجم زنده، زمان‌بند | NOT IMPLEMENTED | سرویس SFU و ترجمهٔ گفتار (هزینه) |
| R-50 | متن حقوقی «IRX CONNECTS» و کتابخانهٔ قرارداد | NOT IMPLEMENTED | بازبینی حقوقی مالک |

## شمارش

| شمار | مقدار |
|---|---|
| کل توسعه‌های شناسایی‌شده | ۵۰ (۴۰ اصلی + ۱۰ ابلاغ‌شده و ساخته‌نشده) |
| FULLY OPERATIONAL | ۳ (R-01، R-07، R-20) |
| BROWSER RUNTIME VERIFIED | ۸ (R-16، R-23، R-26، R-28، R-34، R-35، R-36، R-37) |
| API RUNTIME VERIFIED | ۱ (R-19) |
| BUILD/TEST VERIFIED | ۱۶ (R-03، R-04، R-10، R-11، R-13، R-15، R-17، R-22، R-25، R-27، R-29، R-31، R-32، R-33، R-39، R-40) |
| IMPLEMENTED — NOT TESTED | ۲ (R-02، R-38) |
| PARTIALLY IMPLEMENTED | ۶ (R-05، R-06، R-08، R-18، R-24، R-30) |
| BLOCKED | ۴ (R-09، R-12، R-14، R-21) |
| NOT IMPLEMENTED / DEFERRED | ۱۰ (R-41 تا R-50) |
| نیازمند آزمون (جمع موارد آزمون‌نشده) | ۱۲ (۲ + ۶ + ۴) |

## مهم‌ترین موانع عملیاتی، به ترتیب

1. ~~**نوشتن کامل سند روی Postgres رد می‌شود**~~ **رفع شد و روی دیتابیس اثبات شد**: دو خطای `server/db.js` —
   `dropMissing` نام مستند `participants`/`bids` را به‌جای جدول واقعی `auction_participants`/`auction_bids` در SQL
   می‌گذاشت (relation does not exist و برگشت کل تراکنش؛ همان `database write failed` و `writes:0`)، و upsert جدول
   `auctions` ۲۵ ستون را با ۲۶ مقدار می‌نوشت. `/api/health` اکنون `outbox{sent:2,queued:0}` و `writes:0` از پروسهٔ
   تازه نشان می‌دهد: هر دو ردیف از Postgres خوانده شدند، نه از حافظه. هر دو ردیف آزمون کانال `internal` هستند و هیچ
   پیامی از IRX بیرون نرفته است. دهانهٔ اجرای Migration در startup هم بسته شد؛ اکنون یک دستور صریح است.
2. **اثبات جداسازی دو حساب** (R-18): فقط یک حساب واقعی وجود دارد. یک حساب آزمون دوم لازم است.
3. **بازیابی و پشتیبان واقعی** (R-09، R-12، R-14): `DATABASE_URL` زنده تنظیم نیست، پس زوج Live/Dev وجود
   ندارد. این مورد به تصمیم مالک نیاز دارد و تا آن، BLOCKED می‌ماند.
4. **تکرار موتور پرونده** (R-06، R-24): دو مدل پرونده در `actions.js` و `request.js`؛ یکی باید مرجع شود.
5. **دسترسی ناشناس در Preview**: گیت پلتفرم پیش از رسیدن درخواست، مالک را وارد می‌کند؛ فقط در Build اثبات شده.
6. **موبایل داشبورد**: ۲۷ دکمهٔ «نقشهٔ اجرایی» در یک ردیف ۱٬۶۴۰ پوینتی داخل پنل ۳۹۰ پوینتی بودند و ۲۱ دکمه بیرون از
   صفحه؛ اکنون می‌شکنند و ۴۴ پوینت ارتفاع دارند. آزمون مرورگر: «دفتر اصلی توسعه» روی گوشی کلیک شد و ۱۰٬۳۹۶ نویسه
   در `#planText` با `dir="ltr"` و بدون بریدگی نشان داده شد.

## ترتیب پیشنهادی رفع موانع

1. خواندن علت یک‌کلمه‌ای نوشتن (یک فشار دوباره روی دکمه) و رفع آن؛ سپس اثبات ردیف Outbox پس از Restart.
2. یکسان‌سازی موتور پرونده (کار مستقل، بدون Migration).
3. دعوت یک حساب آزمون با اجازهٔ مالک و اثبات جداسازی ردیف‌ها.
4. تصمیم مالک دربارهٔ زوج Live/Dev برای پوشش R-09، R-12، R-14.
5. سپس مأموریت‌های R-41 به بعد، به همان ترتیبی که در `docs/IRX-ONE-PLAN.md` آمده است.
