# IRX — شبکهٔ جهانی نمایندگان: معماری، ممیزی و شکاف‌ها (Phase 0)

این سند **ممیزی و معماری** است، نه پیاده‌سازی. هیچ جدول، API، مهاجرت، تنظیم، انتشار، سرویس
خارجی یا ربات تلگرامی ساخته و فعال نشد. مبنا: `main` = `5ad591a`، `docs/MASTER-IMPLEMENTATION-MATRIX.md`
(۱۱۰ ردیف، شمارش تأییدشده: ۲۳ TESTED)، `docs/FINAL-REPORT.md`، `docs/READINESS-REPORT.md`،
`docs/STATUS.md`، `docs/AI-CORE-ARCHITECTURE.md` و کد امروز در `server/` و `irx-command.html`.

قاعده‌ای که در همهٔ جدول‌ها رعایت شد: هر قابلیت یکی از این پنج وضعیت را دارد، با شاهد و محل.
**هیچ «ساخته شد» بدون کد و آزمون نوشته نشد.**

---

## ۱. ممیزی سیستم موجود (Deliverable 1)

| قابلیت موجود | جای آن | چه کاری می‌کند | وضعیت |
|---|---|---|---|
| پروندهٔ خریدار (`IRX-REQ`) | `server/request.js` (۲۹۸) | ۱۷ گام، چند تأمین‌کننده، پیشنهاد نسخه‌دار، دید نقش‌محور، بستن با نتیجه | **EXISTING & VERIFIED** (قواعد، در `selftest`) |
| چرخهٔ معامله (۲۰ مرحله) | `shared/p1.js` (۴۵۵) | `advance`/`hold`/`lose`/`reopen`/`seal` + تاریخچهٔ مهرشده | **EXISTING & VERIFIED** |
| پیشنهاد و مقایسه | `server/quote.js` (۳۷۸) | آمادگی، ۱۲ بُعد مقایسه، هزینهٔ کامل، `choice:null` | **EXISTING & VERIFIED** |
| مزایدهٔ معکوس | `server/auction.js` (۵۶۹) | ۷ نوع، نسخهٔ پیشنهاد، محرمانگی، انتخاب انسانی | **EXISTING & VERIFIED** (قواعد) |
| هوش بازار | `server/market.js` (۳۹۱) | ۵ کلاس قیمت، منبع، کهنگی، تحلیل با ارجاع | **EXISTING & VERIFIED** (قواعد) |
| ثبت تأمین‌کننده و ویترین | `server/showcase.js` (۱۴۹) | ۶ وضعیت، allow-list عمومی، بدون هویت | **EXISTING & VERIFIED** |
| کمیسیون در معامله | `server/actions.js`، `deals.commission/fee`، `server/report.js` | جمع کمیسیون و کارمزد در گزارش | **EXISTING BUT PARTIAL** (فقط دو عدد در معامله) |
| صندوق پیام | `/api/messages`، `/api/message`، جدول `messages` | مشاهده و آماده‌سازی پیام؛ ارسال واقعی کانال نیست | **EXISTING BUT PARTIAL** |
| تلگرام | `server/telegram.js` (۵۸) | توکن را می‌خواند و ارسال را آماده می‌کند؛ وب‌هوک و ربات رسمی نیست | **BLOCKED BY DEPENDENCY** (`TELEGRAM_BOT_TOKEN`) |
| دستیار AI | `server/ai.js` (۳۲۹)، `assistant.js` (۸۳) | مسیر مستقل از provider، بدون دانش نسخه‌دار | **EXISTING BUT PARTIAL**؛ آزمون provider **BLOCKED** |
| دفترچهٔ مخاطبین | `server/actions.js`، `contacts` | افزودن/جست‌وجو/حذف نرم/برگشت | **EXISTING & VERIFIED** |
| هشدار، وظیفه، گزارش | `alerts`/`tasks`، `/api/report` | شمارش از رکوردها، CSV | **EXISTING & VERIFIED** |
| نشست مدیر و گارد API | `server/auth.js` (۲۲۰)، `server/index.js` | scrypt + کوکی امضاشده + CSRF + سقف | **EXISTING & VERIFIED** |
| پشتیبان امضاشده | `server/backup.js` (۶۴۹) | Fail-Closed، HMAC، بازیابی فقط Dev | **EXISTING & VERIFIED** (کد و آزمون)؛ بازیابی واقعی **BLOCKED** |
| داشبورد نه بخشی | `irx-command.html` (۴۳۶۰) | `NAV`/`VIEWS`/فرم‌ها/دستیار/کره | **EXISTING & VERIFIED** (ساخت) |
| گزارش‌های مالک‌محور | `DOCS` در `server/index.js` | ۱۶ مسیر گزارش با نشست و `no-store` | **EXISTING & VERIFIED** (ساخت) |
| RBAC و چند نقش | — | فقط یک نقش (مالک) | **BLOCKED BY DEPENDENCY** (Migration 001) |
| `audit_event` | — | طرح در `docs/migrations/001` | **BLOCKED BY DEPENDENCY** |
| چارچوب محیط‌ها | `server/store.js` | `IRX_ENV` و Fail-Closed | **EXISTING BUT PARTIAL** (فعال‌سازی BLOCKED) |

**آنچه در این زیرساخت وجود ندارد:** نماینده، نقش نماینده، فعال‌سازی کشور، قرارداد و پذیرش،
آموزش و گواهی، مأموریت و مدرک بازرسی، اختیار خریدار، بستهٔ خدمت و قیمت آن، تخصیص و تسویهٔ
نماینده، هویت ارتباطی، تیکت، ارجاع، تخصیص پشتیبانی، سند دانش، نسخهٔ سیاست، رویداد ممیزی.

---

## ۲. تطبیق با ماتریس ۱۱۰ موردی (Deliverable 2)

| ردیف ماتریس | وضعیت فعلی | ارتباط با این پروژه |
|---|---|---|
| M-29 (نقش‌ها) | NOT IMPLEMENTED | پیش‌نیاز همهٔ نقش‌های نمایندگی |
| M-26/M-27/M-28 (`audit_event`) | NOT IMPLEMENTED / PARTIAL | پیش‌نیاز سابقهٔ تفکیک‌ناپذیر نماینده |
| M-35/M-36 (فیلد کامل مخاطب، تکرار) | NOT IMPLEMENTED | پیش‌نیاز هویت نماینده |
| M-41…M-45 (کانال‌ها) | BLOCKED | پیش‌نیاز ربات و صندوق |
| M-46 (`outbox`) | PARTIAL | پیش‌نیاز تحویل و تیکت |
| M-50…M-53 (پرونده، معامله) | TESTED | پرونده و معامله‌ای که مأموریت به آن وصل می‌شود |
| M-66 (تحریم) | BLOCKED | پیش‌نیاز فعال‌سازی کشور |
| M-69 (متادیتا/سند) | NOT IMPLEMENTED | پیش‌نیاز مدرک بازرسی |
| M-72 (دستیار) | PARTIAL | پایهٔ AI Support |
| M-107 (برچسب نمونه) | PARTIAL | پیش‌نیاز نمایش دادهٔ نماینده در داشبورد |

هیچ ردیف تازه‌ای در ماتریس ۱۱۰ موردی اضافه نشد: این پروژه **جدول خودش** را لازم دارد و
شمارش ۱۱۰ و درصد ۲۰٫۹٪ تغییر نکرد.

---

## ۳. معماری نهایی (Deliverable 3) — نمای متنی

```
                      ┌──────────────────────────── Command Center (مالک) ───────────────────────────┐
  Telegram ──webhook──▶  Gateway  ─▶  Ticket/Escalation  ─▶  صفحه‌های نمایندگان (NAV تازه)        │
  (کانال، نه مرجع)          │                    │                                              │
                            ▼                    ▼                                              │
                       AI Support  ─────▶  Knowledge (PolicyVersion/DocumentID)                  │
                            │                                                                    │
  ┌───────────── Representative Governance ─────────────┐   ┌──── کار امروز (بازاستفاده) ────┐   │
  │ Representative · Role · CountryActivation           │   │ request.js (IRX-REQ)           │   │
  │ Verification · Agreement · Acceptance · Training    │◀─▶│ shared/p1.js (معامله ۲۰ گام)   │   │
  │ Mission · Stage · Evidence · BuyerMandate          │   │ quote.js · auction.js          │   │
  │ ServicePackage · ServiceQuote · Commission         │   │ market.js · showcase.js        │   │
  │ Settlement · CommunicationIdentity · Ticket         │   │ report.js · backup.js          │   │
  └────────────────────────────────────────────────────┘   └────────────────────────────────┘   │
                            │                                                                    │
                      Store (Postgres یا حافظه)  ·  auth/RBAC  ·  audit_event  ·  outbox        │
                      └────────────────────────────────────────────────────────────────────────────┘
```

**اصل:** هر چیز تازه یک **افزونه** روی هستهٔ موجود است: شناسه‌های مشترک (`request_id`، `deal_id`،
`supplier_id`، `representative_id`)، یک دروازهٔ ارتباطی، یک موتور تیکت، و یک جدول رویداد
تفکیک‌ناپذیر. هیچ موتور، جدول یا پنل دومی ساخته نمی‌شود.

---

## ۴. ماتریس نقش و مجوز (Deliverable 4)

| نقش | می‌بیند | می‌تواند | وابستگی |
|---|---|---|---|
| Super Admin / General Manager | همه | تأیید، تعلیق، تعیین اختیار | RBAC (BLOCKED) |
| Network Manager | همهٔ نمایندگان، بدون دادهٔ مالی حساس | مدیریت شبکه و کشورها | RBAC |
| Country Manager | کشور خودش | تأیید محلی، پیشنهاد فعال‌سازی | RBAC |
| Regional Manager | منطقهٔ خودش | تخصیص مأموریت | RBAC |
| Human Support Agent | تیکت‌های تخصیص‌یافته | پاسخ، ارجاع | RBAC + Ticket |
| Compliance Officer | KYC، تحریم، پرچم‌ها | بررسی و رد/تأیید انطباق | RBAC + M-66 |
| Finance Officer | کمیسیون، تسویه | تأیید پرداخت | RBAC + جدول کمیسیون |
| Inspector | مأموریت خودش | ثبت مدرک | RBAC + Mission |
| Representative | رکورد خودش | مأموریت، درخواست، کمیسیون خودش | Representative |
| Logistics Partner | مأموریت حمل | تحویل | RBAC |
| Read-only Auditor | همه، فقط خواندن | هیچ | RBAC |

**موانع واقعی:** RBAC وجود ندارد (`roles`/`users`/`sessions` فقط در Migration 001). امروز تنها
یک نقش آزمون‌شده است: مالک. پس **همهٔ آزمون‌های «هر نقش فقط خودش» BLOCKED** است. پنهان‌کردن
دکمه در رابط، کنترل دسترسی نیست و در این طرح هم استفاده نمی‌شود: هر مسیر تازه با `authorized`
و نقش سمت سرور گارد می‌شود.

---

## ۵. چرخهٔ عمر نماینده (Deliverable 5)

| وضعیت | شرط ورود | ثبت‌کننده | دلیل اجباری |
|---|---|---|---|
| APPLICATION | ثبت فرم | نماینده/سیستم | — |
| UNDER REVIEW | تخصیص به بررسی‌کننده | Network/Country Manager | — |
| IDENTITY VERIFIED | مدرک هویت تأییدشده | Compliance | شمارهٔ مدرک |
| CONDITIONAL APPROVAL | شرط‌های محدودکننده | General Manager | متن شرط |
| TRAINING REQUIRED | آموزش نگذرانده | سیستم | فهرست دوره |
| ACTIVE | آموزش + قرارداد + کشور مجاز | General Manager | — |
| RESTRICTED | پرچم انطباق/شکایت | Compliance/GM | دلیل |
| SUSPENDED | تخلف یا بررسی | GM | دلیل |
| TERMINATED | پایان همکاری | GM | دلیل |
| REJECTED | رد درخواست | GM/Compliance | دلیل |

قواعد: هر انتقال یک ردیف با عامل، زمان، وضعیت قبلی/بعدی و دلیل؛ بدون دلیل، انتقال رد می‌شود
(همان الگوی `shared/p1.js`). غیرفعال‌سازی جانشین حذف فیزیکی است؛ سابقه باقی می‌ماند.

**وضعیت:** MISSING — الگوی آزمون‌شده وجود دارد (`shared/p1.js`) و باید همان استفاده شود.

---

## ۶. ماتریس فعال‌سازی کشور (Deliverable 6)

| وضعیت کشور | شرط | فعالیت نماینده |
|---|---|---|
| APPLICATION OPEN | هیچ | فقط ثبت درخواست |
| REVIEW REQUIRED | یکی از ۹ بررسی ناتمام | هیچ فعالیت عملیاتی |
| CONDITIONALLY ACTIVE | بررسی‌ها با شرط | محدودهٔ شرط |
| ACTIVE | هر ۹ بررسی تأییدشده | کامل |
| RESTRICTED | محدودیت قانونی/تحریم | محدود |
| PROHIBITED | ممنوعیت قانونی | هیچ |

۹ بررسی الزامی: قواعد نمایندگی تجاری محلی؛ طبقه‌بندی استخدام/پیمانکار؛ تحریم و کنترل صادرات؛
محدودیت پرداخت؛ مالیات و کسر؛ حریم خصوصی؛ مجوز و بازرسی؛ بیمه و مسئولیت؛ قابلیت اجرای قرارداد.

**شاهد اینکه امروز هیچ کشوری فعال نیست:** هیچ جدول کشور، هیچ فهرست مجاز، و `M-66` (منبع رسمی
تحریم) BLOCKED است. **REQUIRES BUSINESS/LEGAL DECISION.**

---

## ۷. ساختار قرارداد و SOP (Deliverable 7)

| جزء | وضعیت | وابستگی |
|---|---|---|
| Code of Conduct & Operating Agreement (۱۶ موضوع) | MISSING | متن حقوقی شما |
| ضمیمهٔ کشوری و نقش‌محور | MISSING | تصمیم حقوقی هر کشور |
| پذیرش الکترونیکی نسخه‌دار | MISSING | `PolicyVersion` + `AgreementAcceptance` |
| نسخهٔ غیرقابل‌بازنویسی | MISSING (الگو: `shared/p1.js` مهر زنجیره) | — |
| پذیرش مجدد در تغییر مهم | MISSING | — |
| Telegram ≠ acceptance | قاعده، بدون کد | — |

اجزای پذیرش: `Representative ID`، `Document ID`، `Version`، `Language`، `Timestamp`،
`Session Evidence`، `Country Addendum`، `Status`. **هیچ‌کدام امروز وجود ندارد**؛ ساختنشان به
جدول و API تازه نیاز دارد (Migration و تأیید جداگانه).

---

## ۸. گردش‌کار نمایندگی خرید (Deliverable 8)

| بسته | اجزا | امروز |
|---|---|---|
| IRX REMOTE PROCUREMENT | کشف تأمین‌کننده، بررسی اولیه، هماهنگی RFQ، بازبینی مدارک | `showcase.js` + `request.js` **PARTIAL** (بدون بسته و قیمت) |
| IRX LOCAL BUYER REPRESENTATION | شناسایی، تأیید هویت فروشنده، وجود فیزیکی کالا، تأیید مدارک، مذاکرهٔ مجاز، گزارش به خریدار | MISSING (نیازمند مأموریت) |
| IRX FULL PROCUREMENT & DELIVERY SUPERVISION | بازرسی، نمونه‌برداری، بسته‌بندی، بارگیری، مدارک حمل، تحویل، بستهٔ مدرک نهایی | MISSING (نیازمند MissionStage + Evidence) |

**Authority Matrix (چهار سطح):** Introducer ← Trade Coordinator ← Authorized Negotiation Agent ←
Authorized Contract-Signing Agent. سطح چهارم فقط با مجوز کتبی خریدار، حدود مشخص، بررسی قوانین
کشور و تأیید نهایی. پیش‌فرض: **نماینده هیچ اختیار امضایی ندارد** (MISSING، قاعده در سند).
**REQUIRES BUSINESS/LEGAL DECISION** برای متن مجوز.

**قیمت‌گذاری:** Fixed، Percentage، Daily، Per Inspection، Milestone، Hybrid؛ جدا از کمیسیون
کارگزاری و بهای کالا؛ پیشنهاد به خریدار و ثبت پذیرش هزینه → MISSING؛ الگوی `quote.js`
(`totalCost`، `estimates`) قابل بازاستفاده.

---

## ۹. گردش‌کار مأموریت و بازرسی (Deliverable 9)

شناسه `IRX-MISSION-000001` با ۱۰ گام: Assignment → Supplier Verification → Physical Verification →
Product Inspection → Buyer Approval → Contract Authorization → Preparation/Packaging → Loading
Supervision → Logistics Handover → Final Evidence & Closure.

هر گام: نمایندهٔ مسئول، محدودهٔ مجاز، زمان شروع/پایان، مدرک الزامی، بازبین، وضعیت تأیید، دلیل
استثنا/رد، سابقه.

مدرک: عکس/ویدئوی اصلی، شناسهٔ محصول/بچ/لات، وزن و مقدار، بسته‌بندی، مهر، مدارک، گزارش بازرسی،
تأیید تحویل. مدرک نسخه‌دار با منشأ و تاریخ؛ دادهٔ مکانی فقط در محدودهٔ مأموریت و با مبنای قانونی؛
ردیابی دائمی و مخفی ممنوع.

قاعدهٔ سخت: **هیچ گامی با «Completed» بسته نمی‌شود**؛ بستن نیازمند مدرک است — همان الگوی
`request.js` (تحویل پیش از «completed») و `M-69` (پاک‌سازی متادیتا، NOT IMPLEMENTED).

**وضعیت کل:** MISSING؛ تنها الگوهای قابل استفاده: گام‌های `request.js`، مهر زنجیرهٔ `shared/p1.js`،
allow-list `showcase.js`.

---

## ۱۰. مدل کمیسیون و تسویه (Deliverable 10)

| جریان | مسیر | امروز |
|---|---|---|
| A — بهای کالا | خریدار → فروشنده (پیش‌فرض مستقیم) | رشتهٔ پرداخت وجود ندارد (خارج از این سیستم) |
| B — کارمزد IRX | خریدار → IRX | MISSING (کمیسیون فقط در دادهٔ معامله) |
| C — حق‌الزحمهٔ نماینده | IRX → نماینده | MISSING |

هر رکورد کمیسیون: `Deal/Mission ID`، `Representative ID`، `Fee Type`، `Calculation Basis`،
`Currency`، `Gross`، `Tax/Withholding`، `Deductions`، `Net`، `Eligibility`، `Approval`،
`Payment Status`، `Settlement Evidence`. **هیچ‌کدام وجود ندارد**؛ `commission_agreements`/
`commission_payments` فقط پیشنهاد در Migration 001 هستند (**BLOCKED**).

قواعد امروز: `report.js` جمع `deals.commission` و `fee` را می‌شمارد (PARTIAL). قاعدهٔ «نماینده
هیچ‌گاه وجه معامله نگیرد» و «لغو معامله حق‌الزحمهٔ خدمات انجام‌شده را از بین نبرد» در کد نیست
(MISSING؛ **REQUIRES BUSINESS/LEGAL DECISION** برای شرایط).

---

## ۱۱. تلگرام، AI و ارتباطات (Deliverable 11)

| جزء | امروز | وضعیت |
|---|---|---|
| ربات رسمی، اتصال امن، بایند شناسه | `server/telegram.js` فقط توکن را می‌خواند | **BLOCKED** (`TELEGRAM_BOT_TOKEN`) |
| منوی ۹ گزینه‌ای با کنترل نقش | — | MISSING (نیازمند RBAC) |
| AI Support با Document ID/Version | `ai.js` بدون دانش نسخه‌دار | **EXISTING BUT PARTIAL** |
| عدم پاسخ قطعی در نبود منبع | `assistant.js` از قواعد و مدل استفاده می‌کند؛ «ارجاع نده» پیاده نیست | MISSING |
| تماس با مدیر کل (Ticket ID → اعلان خصوصی) | — | MISSING |
| پشتیبانی انسانی، صف، SLA، ارجاع | — | MISSING |
| مسیر محرمانه (تقلب، رشوه…) | — | MISSING |
| Gateway واحد، وب‌هوک، Idempotency، Retry، DLQ، Rate limit | `/api/message` idempotency در همان پروسه؛ وب‌هوک ندارد | **PARTIAL** (الگوی تکرارپذیری موجود) |
| کانال‌های پنج‌گانه (HQ، NETWORK، ACADEMY، REGIONAL، SUPPORT) | — | MISSING؛ نیازمند تصمیم و توکن |

قواعد: تلگرام فقط کانال است؛ مرجع سند در Command Center؛ ربات باید Start و اتصال مدیریتی
مجاز شود؛ **هیچ Userbot، Token در کد یا اطلاعات حساس در اعلان**.

---

## ۱۲. مدل داده و نقشهٔ API (Deliverable 12)

| موجودیت | معادل امروز | حکم |
|---|---|---|
| Representative | `contacts` (فقط دفترچه) | **جدول تازه لازم** |
| RepresentativeRole | — | تازه |
| CountryActivation | — | تازه |
| VerificationRecord | — | تازه |
| RepresentativeAgreement / AgreementAcceptance | — | تازه (نسخه‌دار) |
| TrainingModule / TrainingCompletion / Certification | — | تازه |
| RepresentativeMission / MissionStage / InspectionEvidence | — | تازه (مدرک نسخه‌دار) |
| BuyerMandate | — | تازه |
| ServicePackage / ServiceQuote | `quote.js` (فقط پیشنهاد تأمین‌کننده) | تازه، با بازاستفاده از محاسبه |
| CommissionAllocation / RepresentativeSettlement | `deals.commission/fee` | تازه، با بازاستفاده از `report.js` |
| CommunicationIdentity / Ticket / TicketMessage / EscalationRecord / SupportAssignment | `messages` | تازه، با ارجاع به `messages` |
| KnowledgeDocument / PolicyVersion | `docs/*.md` + `DOCS` | تازه (نسخه و شناسه) |
| AuditEvent | — | تازه (append-only؛ در Migration 001) |

**نقشهٔ API پیشنهادی (بدون ساخت):** `/api/representative/*` (ثبت، تأیید، نقش، کشور، قرارداد،
آموزش)، `/api/mission/*` (تخصیص، گام، مدرک، بستن)، `/api/mandate/*`، `/api/service/*` (بسته،
قیمت، پذیرش)، `/api/commission/*` (تخصیص، تسویه)، `/api/ticket/*` (ایجاد، پیام، ارجاع، بستن)،
`/api/telegram/webhook`. همه با `authorized` + نقش سمت سرور؛ پاسخ‌ها `no-store`؛ نوشتن‌ها idempotent.

**همهٔ این‌ها BLOCKED** تا: تأیید Migration، RBAC، `audit_event` و `outbox`.

---

## ۱۳. امنیت و مدل تهدید (Deliverable 13)

| کنترل | امروز | لازم برای این شبکه |
|---|---|---|
| Least Privilege | یک نقش | RBAC هفت‌نقشی (BLOCKED) |
| Separation of Duties | — | تأیید مالی ≠ تأیید انطباق ≠ تعلیق |
| Session / CSRF | **موجود و آزمون‌شده** | همان، با نقش |
| Rate limit / سقف نوشتن | موجود | افزودن به مسیرهای تازه |
| اعتبارسنجی ورودی | موجود (`readBody` با سقف) | همان + اعتبارسنجی نقشهٔ هر موجودیت |
| آپلود فایل امن | **ندارد** | لازم برای مدرک بازرسی (نوع، اندازه، متادیتا) |
| رمزنگاری اطلاعات هویتی/مالی | **ندارد** | لازم (PART 2-A) |
| Secret Manager | کارت کلید اپ | همان، بدون Token در کد |
| Audit append-only | **ندارد** | `audit_event` (BLOCKED) |
| Backup / Recovery | **موجود** (Fail-Closed) | همان |
| Revocation | سقف کوکی/رمز | ابطال دسترسی فوری در RBAC |
| Retention | — | تصمیم شما |

**تهدیدهای اصلی:** جعل شناسهٔ تلگرام (Telegram ID هویت نیست)؛ نمایندهٔ رقیب که مأموریت دیگری را
می‌بیند؛ افشای هویت فروشنده به خریدار برخلاف قرارداد؛ کمیسیون پنهان؛ تعهد بدون اختیار؛ مدرک جعلی؛
نشت دادهٔ هویتی در چت/اعلان. هیچ‌کدام امروز کنترل فعال ندارد جز همان گاردهای عمومی.

---

## ۱۴. آزمون‌ها و شواهد (Deliverable 14)

۲۰ آزمون خواسته‌شده در PART 14 امروز **قابل اجرا نیستند**؛ دلیل هر گروه:

| آزمون | وضعیت | دلیل |
|---|---|---|
| ۱، ۲، ۳ (ثبت، فعال‌سازی، مجوز نقش) | NOT IMPLEMENTED | موجودیت و RBAC نیست |
| ۴ (پذیرش و نسخهٔ قرارداد) | NOT IMPLEMENTED | جدول پذیرش نیست |
| ۵ (کشور غیرفعال/ممنوع) | NOT IMPLEMENTED | جدول کشور نیست |
| ۶، ۷ (گام مأموریت، اختیار امضا) | NOT IMPLEMENTED | مأموریت و مجوز نیست |
| ۸، ۹، ۱۰ (کمیسیون، جریان پول، محرمانگی) | BLOCKED | جدول کمیسیون/تخصیص نیست؛ تصمیم حقوقی |
| ۱۱، ۱۲ (اتصال تلگرام، جعل) | BLOCKED | توکن و ربات نیست |
| ۱۳، ۱۴ (پاسخ AI با نسخه، نبود پاسخ قطعی) | NOT IMPLEMENTED | سند دانش نسخه‌دار نیست |
| ۱۵، ۱۶، ۱۷ (مدیر کل، پاسخ، جدایی تیکت) | NOT IMPLEMENTED | موتور تیکت نیست |
| ۱۸ (ثبت سابقه) | BLOCKED | `audit_event` نیست |
| ۱۹ (ابطال دسترسی) | BLOCKED | RBAC نیست |
| ۲۰ (خطا، تکرار، Retry) | PARTIAL | idempotency همان پروسه آزمون‌شده؛ DLQ نیست |

**هیچ PASSی برای این ۲۰ آزمون ثبت نشد.** شمارش ماتریس ۱۱۰ موردی و درصد ۲۰٫۹٪ تغییر نکرد.

---

## ۱۵. موانع باقی‌مانده (Deliverable 15)

| مانع | چه چیزی را می‌بندد |
|---|---|
| تأیید Migration 001/002/003 | جدول نماینده، نقش، مأموریت، مدرک، کمیسیون، پذیرش، `audit_event` |
| RBAC و هفت نقش | همهٔ آزمون‌های مجوز و جدایی وظایف |
| `audit_event` append-only | آزمون ۱۸ و سابقهٔ تفکیک‌ناپذیر |
| `outbox` | تحویل، Retry، DLQ، تیکت |
| منبع رسمی تحریم (M-66) | فعال‌سازی کشور و انطباق |
| `TELEGRAM_BOT_TOKEN` + Start مدیر | ربات، منو، اعلان خصوصی |
| کلید مدل و سقف هزینه | AI Support واقعی و آزمون provider |
| متن حقوقی قرارداد و مجوز امضا | پذیرش، اختیار سطح ۴ |
| جداسازی محیط‌ها با شاهد | هر آزمون تازه در محیط امن |

## ۱۶. هزینه و وابستگی بیرونی (Deliverable 16)

| مورد | هزینه | وضعیت |
|---|---|---|
| Postgres (Neon) | پلن رایگان موجود | فعال |
| تلگرام Bot API | رایگان | کلید لازم |
| AI provider | مصرفی، نیازمند سقف | BLOCKED (تصمیم) |
| محیط Dev (Neon branch) | رایگان | BLOCKED |
| سرویس بررسی تحریم | رایگان/پرداختی بسته به منبع | BLOCKED (تصمیم) |
| ابزار امضای دیجیتال قرارداد | تصمیم حقوقی | BLOCKED |

## ۱۷. پیش‌نیازهای انتشار (Deliverable 17)

1. تأیید Migration و اجرای آن روی Dev، با آزمون بازیابی.
2. RBAC با هفت نقش و آزمون ۴۰۳ برای هر نقش.
3. `audit_event` و `outbox`.
4. محیط Preview با `IRX_ENV=preview` و شاهد `sandboxed:true` (تا Preview به دیدهٔ زنده وصل نشود).
5. متن قرارداد و ضمائم کشوری.
6. یکی از کانال‌ها (تلگرام) با ربات رسمی و اتصال مدیریتی.
7. تصمیم دربارهٔ آپلود امن فایل و رمزنگاری اطلاعات هویتی.

## ۱۸. نقشهٔ راه (Deliverable 18)

| فاز | محتوا | پیش‌نیاز | وضعیت |
|---|---|---|---|
| Phase 0 — Audit & Architecture | همین سند، مدل داده، نقشهٔ API، ماتریس نقش | — | **انجام شد (این سند)** |
| Phase 1 — Governance Foundation | هویت نماینده، نقش، بررسی، قرارداد و پذیرش، کشور، آموزش | Migration + RBAC + تصمیم حقوقی | **BLOCKED** |
| Phase 2 — Missions & Buyer Representation | بستهٔ خدمت، اختیار خریدار، مأموریت، مدرک، دروازهٔ تأیید | Phase 1 + آپلود امن | **BLOCKED** |
| Phase 3 — Commission & Settlement | محاسبه، هزینه، تسویه، حسابرسی مالی | Phase 1 + جدول کمیسیون | **BLOCKED** |
| Phase 4 — Communication & Telegram | اتصال، AI Support، پشتیبانی، مدیر کل، تیکت، دانش | Phase 1 + توکن + `outbox` | **BLOCKED** |
| Phase 5 — Analytics & Advanced AI | عملکرد، ریسک، کیفیت AI، تحلیل شبکه | Phase 2/3 با داده | **BLOCKED** |

---

## جمع‌بندی: چه چیزی واقعاً هست و چه چیزی طراحی است

| دسته | موارد |
|---|---|
| **EXISTING & VERIFIED** | پروندهٔ `IRX-REQ`، معاملهٔ ۲۰ مرحله، پیشنهاد و مقایسه، مزایده، هوش بازار، ویترین، دفترچهٔ مخاطبین، گزارش/CSV، نشست و CSRF، سقف نوشتن، پشتیبان امضاشده، داشبورد، گزارش‌های مالک‌محور |
| **EXISTING BUT PARTIAL** | کمیسیون در معامله، صندوق پیام، تلگرام (آماده‌سازی)، دستیار AI، محیط‌ها، idempotency همان پروسه |
| **MISSING** | نماینده و نقش، کشور، قرارداد و پذیرش، آموزش، مأموریت و مدرک، اختیار خریدار، بسته و قیمت خدمت، تخصیص و تسویه، تیکت و ارجاع، دانش نسخه‌دار، `audit_event`، `outbox`، RBAC |
| **BLOCKED BY DEPENDENCY** | همهٔ موارد MISSING که به Migration یا RBAC یا کلید/توکن نیاز دارند |
| **REQUIRES BUSINESS/LEGAL DECISION** | متن قرارداد، مجوز امضا، شرایط کمیسیون، فعال‌سازی هر کشور، منبع تحریم، سیاست نگهداری داده |

**پیشنهاد من:** این پروژه با Phase 1 شروع شود **فقط پس از** تأیید Migration 001/002/003 و اجرای
آزمون بازیابی روی Dev؛ پیش از آن، هر کدی برای نمایندگان روی حافظه می‌ماند و آزمون‌پذیر نیست، و
ساختنش «نمایشی» می‌شود که خودِ دستور شما آن را ممنوع کرده است. آماده‌ام در گام بعد سندهای
تفصیلی Phase 1 (مدل داده دقیق، نقشهٔ API با شِمای درخواست/پاسخ، و ماتریس آزمون) را بنویسم —
بدون نوشتن کد و بدون اجرا. هیچ تأییدی برای Migration یا ساخت قابلیت خواسته نشده و انجام نمی‌شود
تا خودتان صریحاً اجازه بدهید.
