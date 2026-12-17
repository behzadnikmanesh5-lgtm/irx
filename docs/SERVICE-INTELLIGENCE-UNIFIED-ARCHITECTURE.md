# IRX — هوش خدمات، نمایندگی خرید و یکپارچگی COMMAND CENTER: معماری و شکاف‌ها

این سند تنها **معماری، ممیزی شکاف، مدل داده و نقشهٔ راه** است. هیچ جدول، API، مهاجرت،
انتشار، اتصال، تنظیم، سرویس خارجی یا ربات ساخته و فعال نشد. مبنا: `7a57b82` (ممیزی ۱۱۰ موردی)،
`main` = `5ad591a`، `docs/FINAL-REPORT.md`، `docs/READINESS-REPORT.md`،
`docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` (بخش نمایندگان) و کد امروز.

**تصحیح مبنا، با شاهد:** `7a57b82` «Add master instruction compliance audit documents» است و
وجود دارد (`git show 7a57b82`). در آن نسخه، ماتریس **۳ TESTED** می‌گفت. از آن زمان، شواهد آزمون
build شمارش را به **۲۳ TESTED از ۱۱۰ (۲۰٫۹٪)** رساند (`tools/matrix-count.js`). این سند شمارش را
عوض نمی‌کند.

**نکتهٔ اجرایی:** این گفتگو shell/Node و مجوز انتشار ندارد؛ پس **هیچ آزمون تازه‌ای اجرا نشد** و همهٔ
موارد آزمونی این سند **NOT RUN / NOT VERIFIED** هستند. تنها شواهد، کد و آزمون‌های buildِ قبلی است.

---

## ۱. نقشهٔ معماری موجود (Deliverable 1)

| جزء | جای آن | چه کاری می‌کند | شاهد |
|---|---|---|---|
| هستهٔ رکورد | `server/store.js` (۴۰۶) | snapshot، act، send، intake، reset، محیط Fail-Closed | کد + `http-test` |
| نوشتن/خواندن Postgres | `server/db.js` (۴۷۶) | ۱۷ جدول، `write` ردیفی نیست (حذف+درج) | کد |
| پروندهٔ خریدار | `server/request.js` (۲۹۸) | `IRX-REQ`، ۱۷ گام، چند تأمین‌کننده، دید نقش | `selftest` (قواعد) |
| پیشنهاد و مقایسه | `server/quote.js` (۳۷۸) | آمادگی، ۱۲ بُعد مقایسه، هزینهٔ کامل، عملکرد | `selftest` |
| مزایدهٔ معکوس | `server/auction.js` (۵۶۹) | نسخهٔ پیشنهاد، محرمانگی، انتخاب انسانی | `selftest` |
| بازار | `server/market.js` (۳۹۱) | منبع، ۵ کلاس قیمت، کهنگی، تحلیل | `selftest` |
| ویترین تأمین‌کننده | `server/showcase.js` (۱۴۹) | ۶ وضعیت، allow-list عمومی | `selftest`، `http-test` |
| چرخهٔ معامله | `shared/p1.js` (۴۵۵) | ۲۰ مرحله، تاریخچه مهرشده، `lost` با دلیل | `selftest` |
| دستیار و AI | `server/ai.js` (۳۲۹)، `assistant.js` (۸۳)، `translate.js` (۹۱) | مسیر provider-مستقل، سقف هزینه | `selftest` |
| تلگرام | `server/telegram.js` (۵۸) | فقط آماده‌سازی/دریافت با توکن | کد؛ ارسال واقعی BLOCKED |
| پشتیبان | `server/backup.js` (۶۵۵) | Fail-Closed، HMAC، Restore فقط Dev | `http-test`، `selftest` |
| نشست و مجوز | `server/auth.js` (۲۲۰) | scrypt، کوکی، CSRF، سقف | `http-test` |
| داشبورد | `irx-command.html` (۴۳۶۳) | ۹ بخش، `VIEWS`، فرم‌ها، گزارش‌ها | `http-test`، `site-test` |
| سایت عمومی | `index.html`، `app.js`، `content.js`، `styles.css` | کاتالوگ، RFQ، ۱۱ محصول | `site-test` |

**چه چیزی وجود ندارد:** Service Catalog، Service Version، Country/Route Coverage، Capability Requirement،
Recommendation، ServiceRequest، ServiceQuotation، Acceptance، Assignment، Execution، Evidence، Completion،
BuyerServicePreference، ServiceAuditEvent، Representative و نقش‌های آن، Cargo Tracking، Contract
Intelligence. جزئیات نمایندگان در `docs/REPRESENTATIVE-NETWORK-ARCHITECTURE.md` است و این‌جا تکرار نمی‌شود.

## ۲. نگاشت قابلیت‌های موجود (Deliverable 2)

| قابلیت | وضعیت | شاهد |
|---|---|---|
| RFQ عمومی (فرم + سقف نرخ + رد کالای خطرناک) | **EXISTS & VERIFIED** | `http-test` ۷۶۷-۷۷۸، `/api/public/rfq` |
| پروندهٔ `IRX-REQ` (شماره، گام، چند تأمین‌کننده، دید نقش) | **EXISTS & VERIFIED** (قواعد) | `selftest`، `server/request.js` |
| پیشنهاد و مقایسه با هزینهٔ کامل | **EXISTS & VERIFIED** (قواعد) | `selftest`، `server/quote.js` |
| معاملهٔ ۲۰ مرحله با تاریخچه مهرشده | **EXISTS & VERIFIED** | `selftest` |
| مزایدهٔ معکوس و هوش بازار | **EXISTS & VERIFIED** (قواعد) | `selftest` |
| صندوق پیام و idempotency همان پروسه | **PARTIAL** | `http-test` ۵۰۲، ۵۱۹-۵۲۲ |
| داشبورد ۹ بخش و گزارش‌های مالک‌محور | **EXISTS & VERIFIED** (ساخت) | `http-test`، `site-test` |
| نشست، CSRF، سقف نوشتن، بی‌اسرار بودن پاسخ | **EXISTS & VERIFIED** | `http-test` |
| پشتیبان امضاشده و Restore | **EXISTS BUT UNVERIFIED** (Restore واقعی BLOCKED) | `http-test` ۴۵۹-۴۸۳ |
| RBAC چندنقشی | **MISSING** (فقط یک نقش) | `server/auth.js` |
| `audit_event` تفکیک‌ناپذیر | **MISSING** (طرح در Migration 001) | `docs/migrations/001` |
| Service Intelligence و Recommendation | **MISSING** | — |
| Contract Intelligence | **MISSING** | — |
| Cargo Tracking | **MISSING** | — |

## ۳. تحلیل شکاف با شناسه (Deliverable 3)

| شناسه | شکاف | وابستگی | ریسک | اولویت | محل |
|---|---|---|---|---|---|
| S-01 | کاتالوگ خدمت (تعریف، نسخه، وضعیت، دید عمومی) | Migration + RBAC | توصیهٔ نادرست | P1 | `server/` ماژول تازه، بدون موازی‌سازی |
| S-02 | پوشش کشور و مسیر برای هر خدمت | جدول + منبع مجاز | ادعای پوشش بی‌مدرک | P1 | همان |
| S-03 | صلاحیت نماینده برای هر خدمت | RBAC + Representative | واگذاری نادرست | P1 | `representative` (سند پیشین) |
| S-04 | موتور توصیهٔ زمینه‌ای | S-01…S-03 | توصیهٔ نامرتبط/تکراری | P1 | `server/` تازه، با `ai.ask` موجود |
| S-05 | درخواست خدمت، نقل‌قول، پذیرش، تخصیص، اجرا، مدرک، پایان | Migration | پرداخت/تعهد بی‌مجوز | P0 | جدول تازه، پس از تأیید |
| S-06 | تفکیک قیمت کالا از هزینهٔ خدمت | `quote.js` بازاستفاده | هزینهٔ بدون تأیید | P1 | همان |
| S-07 | قانون و صلاحیت امضا، نسخه‌دار | تصمیم حقوقی | سند بی‌اعتبار | P1 | `docs/` + جدول نسخه‌دار |
| S-08 | ردیابی محموله و دستگاه | سرویس خارجی + توکن | نمایش مختصات کهنه | P2 | کاتالوگ خدمت |
| S-09 | تیکت و پشتیبانی و ارجاع | `outbox` + RBAC | افشای تیکت دیگران | P1 | ماژول تازه |
| S-10 | وضعیت‌های خدمت با انتقال کنترل‌شده | S-01 | «آماده» نمایش‌دادن خدمت ناساخته | P1 | همان |
| S-11 | Feature flag و فعال‌سازی کشورمحور | S-02 + تصمیم | انتشار زودهنگام | P1 | همان |
| S-12 | Audit رویداد خدمت | `audit_event` (M-26) | سابقهٔ قابل ویرایش | P0 | Migration 001 |

## ۴. ماتریس وابستگی (Deliverable 4)

| قابلیت | Migration | RBAC | کلید/توکن | تصمیم حقوقی | محیط ایزوله |
|---|---|---|---|---|---|
| Service Catalog | لازم | لازم (ویرایش) | — | — | لازم |
| Country/Route Coverage | لازم | لازم | منبع تحریم | لازم | لازم |
| Representative Eligibility | لازم | لازم | — | لازم | لازم |
| Recommendation Engine | لازم (خواندن) | لازم | کلید مدل (اختیاری) | — | لازم |
| Service Request/Quotation | لازم | لازم | — | شرایط | لازم |
| Contract Intelligence | لازم | لازم | — | **لازم** | لازم |
| Cargo Tracking | لازم | لازم | توکن سرویس | حریم مکانی | لازم |
| Telegram/Ticket | لازم (`outbox`) | لازم | `TELEGRAM_BOT_TOKEN` | — | لازم |

**امروز هیچ‌کدام از این وابستگی‌ها برقرار نیست:** Migration اجرا نشده، RBAC نیست، محیط Preview
پیش‌فرض به دیتابیس زنده می‌رسد (باید `IRX_ENV=preview` تنظیم شود)، و توکن‌ها وارد نشده‌اند.

## ۵. معماری یکپارچه (Deliverable 5)

```
سایت عمومی ─┐
            ├─▶ API عمومی (فقط خواندن کاتالوگ و RFQ)
AI Assistant┘        │
                     ▼
        Service Intelligence (منبع یگانه: تعریف، وضعیت، پوشش، قیمت)
             │           │            │
             ▼           ▼            ▼
      Recommendation   RFQ/Deal    Command Center
        Engine         Workspace   (تأیید، تخصیص، اجرا، مدرک، حسابرسی)
             │           │            │
             └───────────┴───▶ Representative Network (اجرای محلی مجاز)
```

**قاعدهٔ یکپارچگی:** یک کاتالوگ، یک موتور توصیه، یک سیستم تیکت. سایت، AI، RFQ، Deal Workspace و
Command Center **هیچ نسخهٔ عملیاتی مستقل** نگه نمی‌دارند؛ همه از یک API نسخه‌دار می‌خوانند و
`/api/state` مرجع داشبورد می‌ماند.

## ۶. مدل دادهٔ خدمت (Deliverable 6)

۱۸ موجودیت مفهومی؛ **هیچ‌کدام امروز وجود ندارد** و Migration آن مجاز نیست:

`Service`، `ServiceVersion`، `ServiceCategory`، `ServiceCountryAvailability`،
`ServiceRouteAvailability`، `ServiceCapabilityRequirement`، `RepresentativeCapability`،
`ServiceEligibility`، `ServiceRecommendation`، `ServiceRequest`، `ServiceQuotation`،
`ServiceAcceptance`، `ServiceAssignment`، `ServiceExecution`، `ServiceEvidence`،
`ServiceCompletion`، `BuyerServicePreference`، `ServiceAuditEvent`.

**بازاستفاده، بدون تکرار موجودیت:** `ServiceRequest` به `requests` (پرونده) وصل می‌شود با
`request_id`؛ `ServiceQuotation` به `offers` وصل می‌شود؛ `ServiceAuditEvent` همان `audit_event`
است؛ `ServiceAssignment` به نماینده (سند پیشین) وصل می‌شود؛ پیام تیکت به `messages` وصل می‌شود.
**هیچ نسخهٔ دومی از Request/Deal/Supplier/Contract/Document/Message/Audit ساخته نمی‌شود.**

فیلدهای `Service` (طرح): `Service ID`، `Name`، `Category`، `Version`، `Public Description`،
`Internal Description`، `Buyer Benefits`، `Scope`، `Eligibility`، `Country Availability`، `Origin`،
`Destination`، `Route Restrictions`، `Required Capabilities`، `Required Certifications`،
`Required Permissions`، `Execution Workflow`، `Required Evidence`، `Pricing Model`، `Pricing Status`،
`Contract Requirements`، `Dependencies`، `Public Visibility`، `AI Recommendation Eligibility`،
`Responsible Manager`، `Last Updated`، `Approval Status`.

وضعیت‌ها: `AVAILABLE`، `AVAILABLE_ON_REQUEST`، `CONDITIONAL`، `LAUNCHING`،
`UNDER_DEVELOPMENT`، `TEMPORARILY_UNAVAILABLE`، `UNAVAILABLE`.
**قاعدهٔ نمایش:** `LAUNCHING`/`UNDER_DEVELOPMENT` هرگز «قابل اجرا» نمایش داده نمی‌شوند؛
«دید عمومی» و «آمادگی عملیاتی» دو فیلد جدا هستند.

## ۷. جریان تصمیم AI (Deliverable 7)

۱۴ گام: فهم درخواست → مبدأ/مقصد → محل واقعی کالا → نیاز عملیاتی → بازیابی خدمات مرتبط →
پوشش کشور → پوشش مسیر → صلاحیت نماینده → ظرفیت → محدودیت قانونی/فنی → تناسب تجاری →
رتبه‌بندی → ارائه با دلیل و محدودیت → ثبت.

رکورد توصیه باید داشته باشد: `Recommendation ID`، `Buyer ID`، `RFQ ID`، `Deal ID`، `Service ID`،
دلیل، نتیجهٔ صلاحیت، پوشش کشور، صلاحیت نماینده، آمادگی عملیاتی، وضعیت قیمت، شرط‌ها، محدودیت‌ها،
زمان، `Policy Version`، `Data Version`، پاسخ خریدار، نتیجهٔ نهایی.

**مهارهای کیفیت (طرح):** توصیهٔ تکراری/نامرتبط/متناقض/بر پایهٔ وضعیت کهنه/نمایندهٔ تعلیق‌شده/خدمت
ناموجود/درخواست تکراری/مغایر با شرط صریح خریدار مسدود شود؛ `Eligible & Verified`،
`Conditionally eligible`، `Requires human verification`، `Not eligible`، `Unavailable` جدا نمایش داده شوند؛
هر Override انسانی با دلیل و کاربر ثبت شود.

**AI امروز چه دارد:** `server/ai.js` (مسیر، کلید، سقف، `tried`)، `assistant.js` (پاسخ قاعده‌ای +
مدل)، `risk.js` (رد کالای خطرناک). **چه ندارد:** دانش نسخه‌دار، سند ارجاع، موتور توصیه. پاسخ‌های آزمون
مدل در پیش‌نمایش مدل ۵۰۲ دادند (**BLOCKED**).

## ۸. سفر خریدار (Deliverable 8)

| گام | امروز | شاهد |
|---|---|---|
| سایت → معرفی خدمات | کاتالوگ و RFQ موجود؛ بخش خدمات و وضعیت‌های خدمت نیست | `index.html`، `content.js` |
| RFQ با انتخاب خدمت اختیاری | RFQ موجود؛ انتخاب خدمت و «هیچ تعهد مالی خودکار» نیست | `http-test` ۷۶۷-۷۷۸ |
| توصیهٔ خدمت با دلیل | MISSING | — |
| پذیرش/رد خریدار | MISSING | — |
| Workspace خریدار | MISSING (فقط داشبورد عمومی) | — |
| نقل‌قول خدمت جدا از بهای کالا | `quote.js` (کالا/تأمین‌کننده) — بازاستفاده، بدون تفکیک خدمت | `selftest` |
| پرداخت/قرارداد/اجرا | `deals` و `request.js` (قواعد)؛ پرداخت واقعی MISSING | `selftest` |

## ۹. ماتریس صلاحیت نماینده (Deliverable 9)

| معیار | منبع امروز | وضعیت |
|---|---|---|
| کشور فروشنده و محل واقعی کالا | پروندهٔ RFQ (`server/index.js` intake، `content.js`) | **PARTIAL** (فیلد آزاد) |
| کشور و وضعیت فعال نماینده | — | **MISSING** |
| هویت تأییدشده و پذیرش قرارداد | — | **MISSING** |
| نقش اختصاصی خدمت و تخصص صنعت | — | **MISSING** |
| پوشش جغرافیایی و ظرفیت | — | **MISSING** |
| مجوز قانونی و گواهی | — | **MISSING** |
| سابقهٔ عملکرد و محدودیت/تعلیق | — | **MISSING** |

قاعده‌های سخت (طرح): ثبت‌نام، صلاحیت عملیاتی نمی‌سازد؛ Referral Partner بازرسی نمی‌کند؛
Trade Coordinator قرارداد امضا نمی‌کند؛ Inspector مذاکرهٔ تجاری نمی‌کند؛ نمایندهٔ غیرفعال/تعلیق‌شده
مأموریت تازه نمی‌گیرد. اگر نمایندهٔ واجد شرایط در کشور فروشنده نیست، AI **نباید** نمایندگی محلی وعده
بدهد. **همهٔ این‌ها BLOCKED تا RBAC و موجودیت نماینده.**

## ۱۰. ماتریس آمادگی خدمت (Deliverable 10)

| گام پذیرش | معیار | امروز |
|---|---|---|
| جریان عملیاتی موجود | `Execution Workflow` تعریف‌شده | MISSING |
| نیروی اجرا واجد شرایط | نمایندهٔ فعال با نقش | MISSING |
| مجوز معتبر | RBAC | MISSING |
| پوشش کشور تأییدشده | جدول پوشش | MISSING |
| فرآیند قیمت | `Pricing Model` تأییدشده | MISSING (طرح) |
| مدارک الزامی | فهرست مدرک هر خدمت | MISSING |
| شرایط خریدار تأییدشده | نسخهٔ عمومی تأییدشده | MISSING |
| پشتیبانی و ارجاع | تیکت + مسیر | MISSING |

**قاعده:** پیاده‌سازی فنی = آمادگی خدمت **نیست**؛ تا این هشت دروازه، وضعیت `AVAILABLE` داده نمی‌شود.

## ۱۱. قرارداد API (Deliverable 11)

| مسیر (طرح) | ورودی | خروجی | احراز | خطا | idempotency | audit |
|---|---|---|---|---|---|---|
| `GET /api/services` | — | کاتالوگ عمومی (بدون محرمانه) | عمومی | ۲۰۰/۴۰۴ | — | — |
| `GET /api/services/:id` | — | تعریف، وضعیت، پوشش عمومی | عمومی | ۴۰۴ | — | — |
| `POST /api/services/recommend` | متن RFQ + خریدار | توصیه با دلیل و محدودیت | نشست خریدار | ۴۰۱/۴۲۲/۵۰۳ | `requestId` | لازم |
| `POST /api/services/respond` | `accepted|rejected` + دلیل | رکورد پاسخ | نشست خریدار | ۴۰۱/۴۰۹ | `requestId` | لازم |
| `POST /api/services/request` | `serviceId` + پرونده | `ServiceRequest` | نشست | ۴۰۱/۴۰۹/۴۲۲ | کلید | لازم |
| `POST /api/services/quotation` | دامنه، قیمت، ارز، اعتبار | نقل‌قول | مدیر/مالی | ۴۰۳ | کلید | لازم |
| `POST /api/services/accept` | نقل‌قول + پذیرش | پذیرش | خریدار مجاز | ۴۰۹/۴۱۰ | کلید | لازم |
| `POST /api/services/assign` | نمایندهٔ واجد شرایط | تخصیص | مدیر | ۴۰۳/۴۲۲ | کلید | لازم |
| `POST /api/services/evidence` | مدرک نسخه‌دار | رکورد مدرک | نمایندهٔ مجاز | ۴۱۳/۴۲۲ | کلید | لازم |
| `POST /api/services/complete` | مدرک کامل | پایان | مدیر | ۴۰۹/۴۲۲ | کلید | لازم |
| `GET /api/services/status` | — | وضعیت یکپارچه | نشست مجاز | ۴۰۱ | — | — |

قواعد: پاسخ عمومی هرگز دادهٔ محرمانهٔ خریدار/تأمین‌کننده/نماینده را ندارد؛ `no-store`؛ نسخه‌بندی در
مسیر (`/api/v2/...`)؛ تغییر شکل پاسخ = نسخهٔ تازه؛ **همه PLANNED و BLOCKED** تا Migration و RBAC.

## ۱۲. ماتریس امنیت و مجوز (Deliverable 12)

| نقش | کاتالوگ | توصیه | درخواست خدمت | نقل‌قول | تخصیص | مدرک | تسویه |
|---|---|---|---|---|---|---|---|
| General Manager | کامل | بله | بله | تأیید | بله | بله | تأیید |
| Network/Country Manager | کامل | — | — | — | پیشنهاد | — | — |
| Representative | خدمات خودش | — | خدمات خودش | پیشنهاد | — | ثبت | مشاهدهٔ خودش |
| Inspector | خدمات بازرسی خودش | — | — | — | — | ثبت | — |
| Buyer | عمومی + مجاز | خواستن | بله | مشاهدهٔ خودش | — | مشاهدهٔ مجاز | مشاهدهٔ خودش |
| Finance | — | — | — | تأیید | — | — | بله |
| Auditor | کامل، فقط خواندن | — | — | — | — | — | — |

**امروز فقط یک نقش (مالک) وجود دارد و همهٔ ستون‌ها BLOCKED**؛ پنهان‌کردن دکمه در UI کنترل
دسترسی نیست و در این طرح هم استفاده نمی‌شود.

## ۱۳. همگام‌سازی و بازیابی از شکست (Deliverable 13)

| رویداد | رفتار لازم | امروز |
|---|---|---|
| خدمت ناموجود می‌شود | توصیهٔ تازه متوقف/بازمحاسبه؛ وضعیت `TEMPORARILY_UNAVAILABLE` | MISSING |
| نماینده تعلیق می‌شود | تخصیص تازه مسدود؛ مأموریت فعال بازبینی | BLOCKED (RBAC) |
| پوشش کشور از دست می‌رود | بازمحاسبهٔ صلاحیت | MISSING |
| نقل‌قول منقضی می‌شود | بدون تمدید قابل پذیرش نیست | MISSING |
| قرارداد تغییر می‌کند | تأیید مجدد خریدار | MISSING |
| درخواست تکراری | یک رکورد مالی/عملیاتی | PARTIAL (idempotency همان پروسه) |
| همگام‌سازی شکست می‌خورد | **هرگز موفق نمایش داده نشود**؛ وضعیت نامعلوم + بازیابی | MISSING |
| وضعیت cache کهنه | رد توصیه بر پایهٔ کهنه | MISSING |

**الگوی پیشنهادی:** Outbox/Inbox روی همان Postgres موجود (بدون میکروسرویس تازه): هر نوشتن =
یک ردیف `outbox` با `idempotency_key`، وضعیت `queued|sent|failed`، `attempts`، `last_error`؛ و
`audit_event` فقط‌افزودنی. هر دو **BLOCKED** تا Migration.

## ۱۴. گردش‌کار تجاری و قیمت (Deliverable 14)

| وضعیت | معنی | امروز |
|---|---|---|
| Estimated | برآورد AI با برچسب | `quote.js` `estimates` — PARTIAL |
| Quoted | نقل‌قول تأییدشده | MISSING |
| Negotiated | توافق‌شده | MISSING |
| Buyer Approved | پذیرش خریدار | MISSING |
| Contracted | ثابت‌شده در قرارداد | MISSING |
| Actual | هزینهٔ واقعی | MISSING |
| Settled | تسویه و شاهد | MISSING |

مدل‌ها: Fixed، Percentage، Per Inspection، Per Mission، Day Rate، Milestone، Hybrid. هر نقل‌قول:
ارز، اعتبار، دامنهٔ شامل/غیرشامل، مالیات، شرایط پرداخت، لغو، مسئول، سابقهٔ تأیید. **قیمت کالا از
هزینهٔ خدمت جدا** و **هیچ هزینه‌ای بدون تأیید خریدار** اضافه نمی‌شود؛ AI نقل‌قول نمی‌سازد و به قیمت
غیرتأییدشده تعهد نمی‌دهد. جلوگیری از هزینهٔ تکراری: کلید idempotency. **همه MISSING.**

## ۱۵. نقشهٔ وابستگی قراردادی و حقوقی (Deliverable 15)

| موضوع | نیاز | وضعیت |
|---|---|---|
| قانون حاکم | انتخاب صریح (نه فقط قانون فروشنده) | **REQUIRES LEGAL DECISION** |
| کشور خریدار/فروشنده/محل تحویل | بررسی هم‌زمان | همان |
| حل اختلاف | شرط داوری/دادگاه | همان |
| مقررات الزامی و کنوانسیون‌ها | فهرست و نسخه | همان |
| تحریم و محدودیت تجاری | منبع رسمی (M-66) | BLOCKED |
| مجوز امضا | سطح چهارم اختیار | BLOCKED |
| نوع توافق | Sales/Purchase، IRX Service، Representative Authorization، ضمیمهٔ خدمت | MISSING (متن) |

**AI وکیل، دادگاه، دفتر اسناد رسمی یا مرجع قانونی نیست؛** برای حوزهٔ پرخطر، بازبینی حقوقی واجد شرایط
لازم است. امضای نماینده فقط در اختیار معتبر.

## ۱۶. طرح آزمون پذیرش (Deliverable 16)

| # | سناریو | انتظار | معیار | وابستگی | وضعیت |
|---|---|---|---|---|---|
| A | نمایندهٔ فعال و واجد در کشور فروشنده | توصیهٔ نمایندگی محلی | رکورد توصیه با دلیل و صلاحیت | RBAC + S-01 | **NOT RUN** |
| B | نماینده ثبت‌نام‌شده ولی تأییدنشده | «فعال» نمایش داده نشود | توصیه صادر نشود | همان | NOT RUN |
| C | نماینده بدون قابلیت بازرسی | بازرسی تخصیص نیابد | خطای صلاحیت | همان | NOT RUN |
| D | هیچ نمایندهٔ واجد نیست | AI وعدهٔ نمایندگی ندهد | پاسخ «پوشش موجود نیست» | همان | NOT RUN |
| E | پوشش مسیر ردیابی نامعلوم | ردیابی «تأییدشده» وعده نشود | برچسب نامعلوم | S-08 | NOT RUN |
| F | خریدار ردیابی را رد می‌کند | RFQ عادی پیش برود | بدون خطا/بدون هزینه | — | NOT RUN |
| G | خریدار بازرسی می‌پذیرد | درخواست خدمت + نقل‌قول | رکورد و گردش‌کار | S-05 | NOT RUN |
| H | تغییر مهم در قرارداد | تأیید مجدد خریدار | نسخه + پذیرش تازه | S-07 | NOT RUN |
| I | خدمت ناموجود می‌شود | توصیه متوقف/بازمحاسبه | وضعیت تازه | S-10 | NOT RUN |
| J | چند خدمت هم‌زمان | هر یک وضعیت/قیمت/اجرای مستقل | جدایی رکوردها | S-05 | NOT RUN |
| K | شکست همگام‌سازی سایت/داشبورد | هیچ موفقیت دروغین | وضعیت نامعلوم + بازیابی | Outbox | NOT RUN |
| L | دسترسی غیرمجاز به API محرمانه | رد (۴۰۱/۴۰۳) | بدون افشا | RBAC | NOT RUN |
| M | توصیه/درخواست تکراری | یک رکورد مالی/عملیاتی | idempotency | Outbox | NOT RUN |
| N | تعلیق نماینده | تخصیص تازه مسدود؛ مأموریت بازبینی | وضعیت تعلیق | RBAC | NOT RUN |
| O | خدمت تازه در کاتالوگ | AI آن را از پیکربندی بشناسد | بدون بازنویسی موتور | S-01 | NOT RUN |
| P | انقضای نقل‌قول | بدون تمدید پذیرفته نشود | ۴۱۰ | S-05 | NOT RUN |
| Q | خریدار پذیرش را پس می‌گیرد | مسیر لغو درست | رکورد لغو | S-05 | NOT RUN |
| R | از دست رفتن پوشش کشور | بازمحاسبهٔ صلاحیت | رکورد تازه | S-02 | NOT RUN |
| S | رکورد cache کهنه | توصیهٔ نامعتبر رد شود | `Data Version` | S-12 | NOT RUN |
| T | تغییر ضمیمهٔ قرارداد | نسخه و تأیید | نسخهٔ تازه | S-07 | NOT RUN |
| U | خدمت فقط در یک کشور | سایت و AI ادعا را محدود کنند | پوشش کشور | S-02 | NOT RUN |
| V | مدرک حقوقی/عملیاتی ناکافی | ارجاع به انسان، بدون حدس | ارجاع ثبت‌شده | S-04 | NOT RUN |
| W | Override مدیر روی توصیه | دلیل و سابقهٔ تصمیم | رکورد Override | S-04 | NOT RUN |

**هیچ‌کدام اجرا نشد. Build سبز هم این‌ها را اثبات نمی‌کند.**

## ۱۷. نقشهٔ راه (Deliverable 17)

| فاز | محتوا | پیش‌نیاز | مستقل؟ |
|---|---|---|---|
| 0 | ممیزی وضعیت (همین سند) | — | **انجام شد** |
| 1 | کاتالوگ خدمت و پوشش کشور (S-01، S-02، S-10) | Migration + RBAC | BLOCKED |
| 2 | پایهٔ یکپارچگی: Outbox/Inbox، نسخه‌بندی API | Migration | BLOCKED |
| 3 | موتور توصیهٔ زمینه‌ای (S-04) | فاز ۱ و ۲ | BLOCKED |
| 4 | تجربهٔ خریدار: انتخاب خدمت، پذیرش، Workspace | فاز ۳ + سایت | BLOCKED |
| 5 | نقل‌قول، پذیرش، تخصیص، قرارداد، اجرا، مدرک | فاز ۱ و ۲ + تصمیم حقوقی | BLOCKED |
| 6 | ردیابی محموله (S-08) | فاز ۱ + توکن سرویس | BLOCKED |
| 7 | آزمون A تا W، امنیت، انتشار کنترل‌شده | همهٔ فازها + محیط ایزوله | BLOCKED |

کارهای مستقل از این فازها: **هیچ** — چون هر فاز به Migration یا RBAC یا تصمیم حقوقی وابسته است. تنها
کار مستقل باقی‌مانده، همین ممیزی و مدل داده است.

## ۱۸. برآورد تلاش و ریسک (Deliverable 18)

برآورد عددی (نفر-روز یا هزینه) **داده نمی‌شود**؛ چون معیار و سابقهٔ اندازه‌گیری وجود ندارد و حدس
مجاز نیست. برآورد کیفی:

| مؤلفه | حجم نسبی | ریسک اصلی |
|---|---|---|
| مدل داده و Migration (۱۸ موجودیت) | بزرگ | تغییر ساختار بدون آزمون بازیابی |
| RBAC یازده‌نقشی | بزرگ | کنترل دسترسی ناقص و افشا |
| موتور توصیه و دانش نسخه‌دار | بزرگ | توصیهٔ بی‌مدرک/تکراری |
| جریان نقل‌قول/پذیرش/تخصیص | متوسط | تعهد مالی بدون مجوز |
| ردیابی محموله | متوسط | نمایش مختصات کهنه |
| تیکت و تلگرام | متوسط | افشای اطلاعات و ارسال بدون مجوز |
| قرارداد و مسائل حقوقی | بزرگ | سند بی‌اعتبار |

## ۱۹. بازبینی تکرار و دامنه (Deliverable 19)

**بازاستفاده شود (نساخته نشود):** `/api/action` (موتور عمل موجود)، `/api/state` (منبع داشبورد)،
`server/request.js` (پرونده و گام‌ها)، `server/quote.js` (مقایسه و هزینهٔ کامل)، `shared/p1.js`
(چرخهٔ معامله و مهر زنجیره)، `server/showcase.js` (allow-list عمومی)، `server/report.js`
(گزارش و CSV)، `server/ai.js` (مسیر provider)، `server/risk.js` (رد کالای خطرناک)،
`server/auth.js` (نشست و CSRF)، `server/backup.js` (پشتیبان و بازیابی)، `DOCS` (گزارش‌های مالک‌محور)،
`VIEWS`/`NAV` در داشبورد، و idempotency همان پروسه.

**ساخته نشود:** کاتالوگ دوم، موتور توصیهٔ دوم، صندوق پیام دوم، سیستم تیکت دوم، نسخهٔ دومی از
Request/Deal/Supplier/Contract/Document/Message/Audit، میکروسرویس تازه، صف بیرونی، حساب AI دوم، و
سرویس پولی تازه.

## ۲۰. کارهای ممنوع و BLOCKED (Deliverable 20)

| کار | دلیل |
|---|---|
| Migration و تغییر schema | مجوز این مرحله نیست |
| نوشتن/Seed/Restore روی دیتابیس زنده | ممنوع |
| انتشار Preview/Production | ممنوع |
| تنظیم `IRX_ENV` یا هر تنظیم میزبان | مجوز جداگانه |
| فعال‌سازی تلگرام و ارسال واقعی | کلید و مجوز |
| فعال‌سازی provider و هزینه | مجوز و سقف |
| ساخت/تعلیق نماینده، امضا، پرداخت | تصویب انسانی و قوانین |
| تغییر دسترسی مخزن | ممنوع |
| هر آزمون A تا W | نیازمند فازهای ۱–۳ و محیط ایزوله |

**نتیجهٔ نهایی:** معماری موجود برای «شبکهٔ نمایندگی، مأموریت و کمیسیون» پایه دارد و برای «هوش خدمات»
فقط **الگو** دارد؛ نه موجودیت، نه API، نه آزمون. آمادگی برای پیاده‌سازی **وجود ندارد** تا Migration،
RBAC، `audit_event`، `outbox` و تصمیم‌های حقوقی فراهم شود. پیشنهاد: اجرای Phase 1 پس از تأیید صریح
Migration و RBAC، سپس Phase 2 و 3 با آزمون A تا W در محیط ایزوله.


## دسترسی به این دو سند از داشبورد

| سند | مسیر | دکمه |
|---|---|---|
| همین سند | `/api/service-intel` (`server/index.js`) | «معماری هوش خدمات» / «Service intelligence» |
| شبکهٔ نمایندگان | `/api/network` | «معماری شبکهٔ نمایندگان» / «Representative network» |

هر دو با گارد بقیهٔ گزارش‌ها خوانده می‌شوند: بدون نشست ۴۰۱، با نشست و بدون `x-irx-csrf` ۴۰۳،
با هر دو ۲۰۰ و متن خود سند؛ هیچ نسخهٔ دومی از متن در صفحه نیست و `no-store` روی پاسخ است.
آزمون‌ها در `tools/http-test.js` (دو assert برای هر مسیر). **وضعیت: NOT VERIFIED تا اجرا.**
