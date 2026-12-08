# IRX — مزایده معکوس خرید (Reverse Buying Auction)

وضعیت: **قواعد و موتور آماده و آزمون‌شده؛ اتصال به دیتابیس و رابط BLOCKED.**
هیچ Migration، Backfill یا Restore اجرا نشد و هیچ مزایده‌ای برای تأمین‌کننده واقعی آغاز نشد.

## ۱. کدام بخش از قبل بود و کدام تازه است

| موجود بود | تازه |
|---|---|
| RFQ عمومی (`/api/public/rfq`) | موتور مزایده (`server/auction.js`) |
| تأمین‌کننده و ثبت از سایت | سه مدل: مهروموم، چندمرحله‌ای، زنده |
| `shared/p1.js` (`compare`, `within`) | مقایسهٔ هزینهٔ کل + وزن‌دهی + رتبه با دلیل |
| معامله، سابقه، سطل آشغال | درخواست مزایده توسط خریدار + امکان‌سنجی + پیشنهاد اختیاری |
| پیام با تأیید مدیر | محرمانگی پیشنهاد و رقیب (پروجکشن `view`) |
| گزارش و CSV | آزمون‌های قواعد (۳۰ + ۲۰) در build |

## ۲. جریان کامل

```
RFQ (خریدار) → درخواست مزایده (اختیاری) → امکان‌سنجی → تأیید مدیر
  → دعوت تأمین‌کنندگان → پیشنهاد محرمانه (نسخه‌دار) → مقایسهٔ هزینهٔ کل
  → پیشنهاد گزینه‌ها به مدیر (نه انتخاب خودکار) → تصمیم مدیر با دلیل
  → Negotiation → Deal → Documents → Logistics → Commission
```

## ۳. ERD (پیشنهادی، در `docs/migrations/002-auction.sql`)

```mermaid
erDiagram
  RFQS ||--o{ AUCTIONS : "competes"
  REQUESTS ||--o{ AUCTIONS : "case"
  BUYERS ||--o{ AUCTIONS : "asks"
  AUCTIONS ||--o{ AUCTION_PARTICIPANTS : "invites"
  SUPPLIERS ||--o{ AUCTION_PARTICIPANTS : "joins"
  AUCTIONS ||--o{ AUCTION_ROUNDS : "rounds"
  AUCTIONS ||--o{ AUCTION_BIDS : "receives"
  SUPPLIERS ||--o{ AUCTION_BIDS : "bids"
  AUCTION_BIDS ||--o{ AUCTION_BID_VERSIONS : "versions"
  AUCTIONS ||--o{ AUCTION_EVENTS : "history"
  AUCTIONS ||--o{ AUCTION_EVALUATIONS : "compared"
  AUCTIONS }o--|| NEGOTIATIONS : "hands to"
  AUCTIONS }o--|| DEALS : "becomes"
```

`auction_bids` قیمت فعلی هر تأمین‌کننده است و `auction_bid_versions` هر قیمتی که
داده. `unique (auction_id, supplier_id, version)` و
`unique index (auction_id, request_key)` از پیشنهاد تکراری و نسخهٔ تکراری جلوگیری می‌کند.

## ۴. وضعیت‌ها

| موجودیت | وضعیت‌ها |
|---|---|
| مزایده | `draft`، `scheduled`، `running`، `closed`، `cancelled`، `awarded`، `failed` |
| شرکت‌کننده | `invited`، `accepted`، `declined`، `withdrawn`، `removed` |
| پیشنهاد | `received`، `evaluated`، `disqualified`، `withdrawn`، `chosen` |
| درخواست خریدار | `requested`، `checking`، `not_feasible`، `awaiting_approval`، `approved`، `running`، `awaiting_choice`، `suggested`، `declined`، `cancelled` |

## ۵. قواعد اجراشده (کد و آزمون در build)

| قاعده | شاهد آزمون |
|---|---|
| مهروموم (Sealed) مدل پیش‌فرض | `create` بدون نوع → `sealed` |
| مزایده بدون RFQ ساخته نمی‌شود | `400` |
| پایان پیش از شروع پذیرفته نمی‌شود | `400` |
| دعوت قبل از شروع؛ بعد از شروع دعوت بسته | `invite` بعد از `open` → رد |
| بدون پذیرش قواعد، پیشنهاد ثبت نمی‌شود | `canBid` → رد |
| پیشنهاد پس از مهلت رد می‌شود | `closesAt + 1` → رد |
| فیلد اجباری ناقص رد می‌شود | `mandatory` → رد |
| قیمت جدید = نسخهٔ جدید، نسخهٔ قبل می‌ماند | `version 2`، `bids.length 2` |
| درخواست تکراری = یک پیشنهاد | `repeated` و `bids.length 1` |
| تأمین‌کننده رقیب را نمی‌بیند | `view` بدون قیمت/نام رقیب، فقط تعداد رقبا |
| هزینهٔ ناشناخته صفر شمرده نمی‌شود | `totalCost.complete false`، `unknown` |
| ارز/واحد/اینکوترم متفاوت مقایسه نمی‌شود | `out: true` با دلیل |
| وزن‌دهی و رتبه با دلیل | `rank` و `why` برای هر پیشنهاد |
| سیستم فقط پیشنهاد می‌دهد، انتخاب نمی‌کند | `suggestion` و بدون `chosen` |
| انتخاب بدون دلیل رد می‌شود | `award` بدون `reason` → رد |
| انتخاب دوباره رد می‌شود | `award` دوم → رد |
| رد همه و باطل‌کردن با دلیل | `empty` بدون دلیل → رد |
| درخواست خریدار: قالب و بعد از پیشنهاد اول | `entry` |
| سه تأمین‌کنندهٔ واجد کمتر = «ارزش ندارد» با دلیل | `feasible` → `fewer than three` |
| مزایدهٔ بی‌ارزش پیشنهاد نمی‌شود | `offer` → رد |
| «نه» خریدار ثبت می‌شود و تکرار نمی‌شود | `declinedAt` و `offer` بعدی → رد |
| آغاز مزایده فقط با تأیید مدیر | `approve` بدون نام → رد؛ با نام → `approved` |
| لغو درخواست با دلیل | `cancelled` |

## ۶. API (طرح؛ اتصال BLOCKED تا Migration)

| مسیر | دسترسی | کار |
|---|---|---|
| `GET /api/auction?rfq=` | مدیر | فهرست مزایده‌های یک پرونده |
| `POST /api/auction` | مدیر | ساخت مزایده از RFQ (`create`) |
| `POST /api/auction/request` | خریدار/مدیر | درخواست مزایده توسط خریدار (`request`) |
| `POST /api/auction/check` | مدیر | امکان‌سنجی (`check`) |
| `POST /api/auction/offer` | مدیر | پیشنهاد اختیاری به خریدار (`offer`) |
| `POST /api/auction/answer` | خریدار | پاسخ «بله/نه» با دلیل (`answer`) |
| `POST /api/auction/approve` | مدیر | تأیید و آغاز (`approve`) |
| `GET /api/auction/bid` | تأمین‌کننده | فقط پیشنهاد خودش (`view`) |
| `POST /api/auction/bid` | تأمین‌کننده | ثبت نسخهٔ تازه (`place`) |
| `GET /api/auction/evaluate` | مدیر | مقایسه و رتبه با دلیل (`evaluate`) |
| `POST /api/auction/award` | مدیر | انتخاب با دلیل (`award`) |

**محرمانگی در طراحی API:** پاسخ تأمین‌کننده هیچ `participantId`، هیچ قیمت رقیب و
هیچ نامی ندارد؛ پاسخ مدیر کامل است. این تفکیک سمت سرور است، نه در صفحه.

## ۷. سناریوهای آزمون

| # | سناریو | وضعیت |
|---|---|---|
| 1 | ایجاد مزایده از RFQ | PASS (قاعده) |
| 2 | دعوت چند تأمین‌کننده | PASS (قاعده) |
| 3 | رد دسترسی تأمین‌کننده به پیشنهاد رقیب | PASS (پروجکشن) |
| 4 | ثبت پیشنهاد محرمانه | PASS (قاعده) |
| 5 | نسخهٔ جدید پیشنهاد | PASS |
| 6 | جلوگیری از پیشنهاد پس از مهلت | PASS |
| 7 | دو پیشنهاد هم‌زمان | BLOCKED (نیازمند دیتابیس؛ قاعدهٔ نسخه آماده) |
| 8 | جلوگیری از ثبت تکراری | PASS (همان پروسه)؛ پایدار BLOCKED |
| 9 | مزایده زنده و کنترل پایان | NOT IMPLEMENTED (زمان‌بند سرور) |
| 10 | مزایده چندمرحله‌ای | PARTIAL (فیلد `rounds`؛ گردش دورها BLOCKED) |
| 11 | مقایسه با ارز/شرایط متفاوت | PASS (رد با دلیل) |
| 12 | مشخصات ناقص | PASS (`mandatory`) |
| 13 | ارزیابی و دلیل | PASS |
| 14 | انتخاب گزینهٔ غیرارزان‌تر با دلیل | PASS (قاعدهٔ دلیل اجباری) |
| 15 | رد همه و تجدید | PASS (`empty`) |
| 16 | انتقال به Negotiation و Deal | BLOCKED (جدول‌ها) |
| 17 | حفظ تاریخچه و Audit | PARTIAL (`events` در حافظه؛ `audit_event` BLOCKED) |
| 18 | جلوگیری از نشت اطلاعات در API | PASS (پروجکشن)؛ API واقعی BLOCKED |
| 19 | هم‌زمانی و کنترل نسخه | BLOCKED |
| 20 | بازیابی اطلاعات مزایده از بکاپ | BLOCKED (جدول‌ها در Migration) |

## ۸. وابستگی‌ها و تصمیم‌ها

1. **تأیید Migration 001 + 002** — بدون جدول‌ها، مزایده در حافظه می‌ماند و API واقعی ندارد.
2. **رشتهٔ Dev** — برای آزمون هم‌زمانی و End-to-End.
3. **`BACKUP_SIGNING_KEY`** — برای آزمون بازیابی (سناریو ۲۰).
4. تصمیم: آغاز مزایده برای تأمین‌کنندگان واقعی، فقط با مجوز صریح مدیر.

## ۹. ریسک‌های باقی‌مانده

- بدون دیتابیس، نسخه‌ها و رویدادها فقط در حافظه‌اند.
- زمان‌بند مزایدهٔ زنده (تمدید خودکار، پایان) پیاده نشده.
- ارزیابی هوشمند فقط قاعده است؛ مدل بیرونی در دسترس نیست (۵۰۲ از پیش‌نمایش).
- رابط کاربری مزایده در داشبورد ساخته نشده (نیازمند Migration برای داده).
