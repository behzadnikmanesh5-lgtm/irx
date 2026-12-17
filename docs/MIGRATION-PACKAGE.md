# IRX — بستهٔ Migration و اصلاح معماری داده (طرح، اجرا نشده)

وضعیت: **آماده‌سازی و بررسی. هیچ Migration، Backfill، Restore، حذف یا تغییر Main اجرا نشد.**
فایل پیشنهادی `docs/migrations/001-row-storage.sql` نوشته شده ولی **اجرا نمی‌شود** و
Dockerfile آن را نمی‌شناسد. هر تغییری فقط پس از تأیید صریح مدیر.

گزارش تازه‌تر و کامل‌ترِ سه فایل (`001`، `002`، `003`) با ترتیب، وابستگی، اثر بر
داده، Rollback و شواهد سازگاری با `main`: `docs/MIGRATION-001-002-003-REPORT.md`.
دو نقص کشف‌شده در همان فایل‌ها (`alter table backups` و ستون `contacts.email`) در آن
گزارش، بند ۵، آمده و در فایل‌های SQL اصلاح شده‌اند. روش امن تنظیم دو مقدار و آزمون
Restore روی Dev: `docs/SECRETS-AND-RESTORE-TEST.md`.

فایل چهارم (`docs/migrations/004-deal-road.sql`) **پیشنهاد** است و در فهرست اجرای
`tools/migrate.js` نیست: دو ستون `deals.road` و `offers.cost` را اضافه می‌کند (وضعیت
کنارِ جادهٔ معامله، و هزینه‌های کنار قیمت پیشنهاد). تا تأیید و افزودن آن به همان فهرست،
هیچ اجرایی آن را اعمال نمی‌کند و `/api/health` با `"road":false` و `"cost":false`
همین را می‌گوید.

مبنا: `docs/MASTER-IMPLEMENTATION-MATRIX.md`، `docs/MASTER-DIRECTIVES-REPORT.md`،
`docs/MIGRATION-REVIEW.md`، `docs/DESIGN-ROW-STORAGE-AND-AUDIT.md`، کد امروز
`server/db.js`، `server/store.js`، `server/actions.js`، `server/backup.js`.

---

## ۱. وضعیت امروز و شکافی که این بسته می‌بندد

| امروز | اثر |
|---|---|
| `server/db.js` → `write()`: `delete from` هر جدول + درج کامل سند | Lost Update: دستگاه دوم، تغییر اول را می‌بلعد |
| یک `version` برای کل سند | تعارض در سطح سند، نه رکورد |
| `activity` فقط‌افزودنی | سابقهٔ امنیتی پایدار نیست (`audit_event` ندارد) |
| هیچ جدول پرونده/پیشنهاد/سند/کمیسیون | هستهٔ کارگزاری وجود ندارد |
| idempotency فقط در حافظهٔ پروسه | با ری‌استارت و بین چند نسخه از بین می‌رود |

---

## ۲. حل Lost Update (ردیفی)

### طرح
1. هر ردیف ستون `rev integer not null default 1` و `updated_ms bigint` می‌گیرد.
2. نوشتن، فقط همان ردیف را لمس می‌کند:

```sql
insert into buyers (id, company, ..., rev, updated_ms)
values ($1, $2, ..., 1, $now)
on conflict (id) do update set
  company = excluded.company, ...,
  rev = buyers.rev + 1,
  updated_ms = $now
where buyers.rev = $expected_rev
returning rev;
```

3. صفر ردیف برگشتی = تعارض: پاسخ `409` با `{ current: row }` تا صفحه نسخهٔ تازه را
   بگیرد و به کاربر بگوید؛ **هیچ نوشتنی رخ نداده**.
4. حذف نرم: `update ... set deleted_at = now(), rev = rev + 1 where id = $1 and rev = $2`.
   خواندن معمولی: `where deleted_at is null`.
5. کل تغییر در یک تراکنش، همراه با یک ردیف `audit_event`؛ یا هر دو یا هیچ‌کدام.
6. پرچم بازگشت `IRX_DB_WRITE=full` تا یک نسخه: کد قدیمی با ستون‌های تازه کار می‌کند
   (چون همه `default` دارند).

### اثر بر APIها و دادهٔ فعلی
| بخش | اثر |
|---|---|
| `GET /api/state` | شکل پاسخ عوض نمی‌شود؛ هر رکورد یک فیلد افزودنی `rev` می‌گیرد |
| `POST /api/action` (`records`) | مسیر فعلی برای سازگاری می‌ماند، ولی به نوشتن ردیفی نقشه می‌شود؛ پاسخ می‌تواند `409` بدهد |
| داشبورد | باید `409` را نشان دهد و نسخهٔ تازه را بگیرد (کار بعد از Migration) |
| بکاپ `dump`/`restore` | `select *` ستون‌های تازه را می‌آورد؛ `restore` باید `rev`/`updated_ms`/`deleted_at` را برگرداند، وگرنه شمارهٔ ویرایش صفر می‌شود |
| بکاپ نسخهٔ ۱ | پس از Migration `schemaVersion = 2`؛ فایل نسخهٔ ۱ فقط‌خواندنی (سیاست فعلی) |

### آزمون‌های هم‌زمانی (طرح، اجرا فقط روی Dev)
| آزمون | معیار |
|---|---|
| ویرایش یک رکورد | فقط همان ردیف عوض شود؛ شمارش بقیه یکی |
| دو رکورد، دو دستگاه | هر دو تغییر بمانند |
| یک رکورد، دو دستگاه | دومی `409` و **هیچ نوشتنی** |
| نوشتن با `rev` قدیمی | `409`؛ نسخهٔ سرور دست‌نخورده |
| ۱۰۰ نوشتن هم‌زمان روی یک رکورد | دقیقاً یکی موفق، ۹۹ تعارض، صفر نوشتن جزئی |
| حذف و بازیابی | `deleted_at` پر و خالی شود؛ ردیف در سطل بماند |

---

## ۳. ERD — روابط هستهٔ تجاری

```mermaid
erDiagram
  BUYERS ||--o{ REQUESTS : "has"
  REQUESTS ||--o{ REQUEST_SUPPLIERS : "invites"
  SUPPLIERS ||--o{ REQUEST_SUPPLIERS : "is on"
  REQUESTS ||--o{ OFFERS : "receives"
  SUPPLIERS ||--o{ OFFERS : "quotes"
  REQUESTS ||--o{ NEGOTIATIONS : "threads"
  NEGOTIATIONS ||--o{ NEGOTIATION_EVENTS : "records"
  OFFERS ||--o{ NEGOTIATION_EVENTS : "refers"
  REQUESTS ||--o{ DOCUMENTS : "holds"
  DOCUMENTS ||--o{ DOCUMENT_VERSIONS : "versions"
  REQUESTS ||--o{ DEALS : "becomes"
  DEALS ||--o{ INSPECTIONS : "checked by"
  DEALS ||--o{ SHIPMENTS : "moves by"
  DEALS ||--o{ COMMISSION_AGREEMENTS : "pays"
  COMMISSION_AGREEMENTS ||--o{ COMMISSION_PAYMENTS : "collected in"
  REQUESTS ||--o{ TASKS : "opens"
  DEALS ||--o{ TASKS : "opens"
  REQUESTS ||--o{ MESSAGES : "carries"
  NEGOTIATIONS ||--o{ MESSAGES : "spoken in"
  CONTRACTS }o--|| DOCUMENTS : "signed as"
```

جدول جداول (۲۳ جدول فعلی → ۳۴):
`requests`, `request_suppliers`, `offers`, `negotiations`, `negotiation_events`,
`documents`, `document_versions`, `contracts`, `inspections`, `shipments`,
`commission_agreements`, `commission_payments`, `audit_event`, `outbox`, `roles`,
`users`, `sessions` تازه‌اند؛ و `rev`/`updated_ms`/`deleted_at` به ۱۴ جدول فعلی و
`request_id`/`deal_id` به `tasks`، `messages` و `deals` افزوده می‌شود.

## ۴. هستهٔ تجاری — تصمیم‌های طراحی

| جزء | طرح | نکته |
|---|---|---|
| پروندهٔ درخواست | `requests.code` یکتا به شکل `IRX-REQ-000125`؛ `id` داخلی جدا | شمارهٔ نمایشی یکتاست، نه `id` |
| چند تأمین‌کننده | `request_suppliers` (پرونده ↔ تأمین‌کننده) با وضعیت جدا | مذاکره و پیشنهاد هر تأمین‌کننده جدا |
| پیشنهاد | `offers` با `side` (`supplier`/`buyer`)، نسخه، اعتبار و شرایط | قیمت تأییدنشده «قطعی» نمایش داده نمی‌شود |
| مذاکره | `negotiations` (یک رشته برای هر طرف) + `negotiation_events` | پیام‌ها به رشته وصل می‌شوند |
| سند و قرارداد | `documents` + `document_versions` (بدون بازنویسی نسخه) + `contracts` | نسخهٔ قبلی هرگز پاک نمی‌شود |
| بازرسی/حمل/تحویل | `inspections`, `shipments` با مدرک سند | بدون مدرک، «انجام‌شده» اعلام نمی‌شود |
| کمیسیون | `commission_agreements` (درصد/مبلغ/توافقی) + `commission_payments` | انتظاری از وصول‌شده جدا |
| وظیفه ↔ پرونده/معامله | ستون `request_id`/`deal_id` روی `tasks` | پایان حدس از عنوان وظیفه |
| محرمانگی تأمین‌کننده | هیچ ستون خصوصی در پاسخ عمومی؛ allow-list در `server/showcase.js` | آزمون نشت در build هست |

**مرز مدل کسب‌وکار:** IRX کارگزار است؛ هیچ ستونی برای «مالکیت کالا» یا «نگهداری وجوه»
طراحی نشده، و `commission_*` فقط حق‌الوکاله را ثبت می‌کند.

---

## ۵. زیرساخت مشترک

### `audit_event`
- فقط درج و خواندن؛ **هیچ مسیر `update`/`delete`** در API (آزمون: `405/404`).
- ستون‌ها: عامل، نقش، عملیات، منبع، جدول/شناسهٔ رکورد، پرونده، نتیجه، `before`/`after`
  از allow-list، `ip_hash` (نه آدرس خام)، زمان.
- هر تراکنش تغییر، رویدادش را در همان تراکنش می‌نویسد.

### `outbox`
- هر پیام یک ردیف با `idempotency_key unique`؛ ارسال مجدد همان کلید، ردیف دوم نمی‌سازد.
- وضعیت `queued|sent|failed`، `attempts`، `last_error`، `next_try_ms`.
- `POST /api/message` پس از Migration پیام را در `outbox` می‌نویسد و ارسال با کارگر.

### Idempotency
- امروز: در حافظهٔ پروسه (`requestId`، ۱۰ دقیقه) — آزمون‌شده در build.
- پس از Migration: `outbox.idempotency_key` و ستون `request_key` روی `audit_event`؛
  مقاوم در چند نسخه و بعد از ری‌استارت.

### RBAC
- `roles` (هشت نقش از دستور)، `users`، `sessions`.
- نشست فعلی (کوکی امضا‌شده) می‌ماند؛ `users`/`sessions` برای چند کاربر و ابطال.
- **کوچک‌ترین مجوز:** هر نقش فقط رکوردهای خودش؛ آزمون `403` برای هر نقش.

---

## ۶. بستهٔ Migration — ترتیب اجرا (هر گام، دروازهٔ خودش)

| گام | کار | پیش‌نیاز | بازگشت |
|---|---|---|---|
| 0 | بکاپ امضاشده از دیتابیس اصلی و **بازخوانی** آن | `BACKUP_SIGNING_KEY` | — |
| 1 | اجرای `001-row-storage.sql` روی **Dev** | رشتهٔ Dev | ستون‌ها بی‌اثر؛ بدون drop |
| 2 | آزمون‌های هم‌زمانی و یکپارچگی روی Dev | گام ۱ | بازیابی Dev از بکاپ |
| 3 | تغییر `server/db.js` به نوشتن ردیفی + `SCHEMA_VERSION = 2` | گام ۲ | پرچم `IRX_DB_READONLY=1` (خواندن سالم، نوشتن ۵۰۳)؛ بازگشت داده از بکاپ Dev |
| 4 | همان Migration روی دیتابیس اصلی، با بکاپ گام ۰ در دست | تأیید صریح مدیر | بدون drop؛ داده دست‌نخورده |
| 5 | `audit_event` در مسیر تغییرات + `outbox` در ارسال | گام ۴ | پرچم خاموش |
| 6 | هستهٔ تجاری: `requests`/`offers`/`documents`/`commission` در API | گام ۵ | جدول‌ها بی‌استفاده می‌مانند |
| 7 | RBAC و `sessions` | گام ۵ | نقش `owner` تنها |

**Backfill:** لازم نیست. هر ستون تازه `default` دارد (`rev=1`، `updated_ms=0`،
`deleted_at=null`)، و شمارهٔ پرونده‌ها از `seq` ساخته می‌شود. تنها backfill اختیاری:
`tasks.request_id` از متن آزاد — انجام نمی‌شود، چون حدس است.

---

## ۷. سازگاری و ریسک

| ریسک | مهار |
|---|---|
| کد قدیمی با ستون‌های تازه | همه `default` دارند؛ `insert` قدیمی کار می‌کند |
| کد جدید با دادهٔ قدیمی | خواندن با `coalesce(rev,1)` |
| بکاپ نسخهٔ ۱ | فقط‌خواندنی؛ بازیابی نیازمند بکاپ نسخهٔ ۲ |
| بازیابی و شمارهٔ ویرایش | `restore` باید `rev`/`updated_ms`/`deleted_at` را برگرداند (کار گام ۳) |
| اجرای دوبارهٔ Migration | همهٔ دستورها `if not exists` |
| شکست وسط اجرا | کل فایل در یک تراکنش (`begin/commit`) |
| جدول تازه در بکاپ | `TABLES` در `server/backup.js` باید همان روز به‌روزرسانی شود |

**Rollback:** ستون‌های تازه بی‌اثر می‌مانند؛ جدول‌های تازه بی‌استفاده می‌مانند، و
**`drop` بخشی از روش بازگشت نیست.**

**تصحیح مهم — پرچم `IRX_DB_WRITE=full` بازگشت ناامن است و حذف شد:**
اگر کد به نوشتن کامل برگردد، Lost Update برمی‌گردد و تغییر هم‌زمان از بین می‌رود؛ یعنی
«بازگشت» خودش یک نقص بحرانی است. روش بازگشت بی‌ازدست‌رفت‌داده به‌جای آن:

1. **توقف نوشتن، نه بازنویسی:** پرچم `IRX_DB_READONLY=1` مسیرهای نوشتن را با `503`
   رد می‌کند و خواندن و صفحه‌ها سالم می‌مانند؛ ستون‌های تازه بی‌اثرند.
2. **بازگشت از بکاپ:** برای برگشت کد به نسخهٔ قبل، ابتدا بکاپ امضاشدهٔ پیش از
   Migration روی **Dev** بازیابی و آزمون می‌شود، بعد کد برمی‌گردد.
3. **بدون ری‌استارت کور:** هر چرخش، یک رویداد در `audit_event` ثبت می‌کند (پس از گام ۵).
4. **هیچ بازنویسی کل جدول‌ها:** کد قدیمی هرگز به‌عنوان «راه بازگشت» به کار نمی‌رود.

پس نوشتن کامل (`delete`+`insert` همهٔ جدول‌ها) فقط رفتار **امروزِ پیش از Migration**
است؛ پس از گام ۳ در کد حذف می‌شود و برنمی‌گردد.

---

## ۸. آزمون‌ها و معیار پذیرش (پس از تأیید، ابتدا روی Dev)

| آزمون | معیار |
|---|---|
| ویرایش یک خریدار | فقط همان ردیف؛ شمارش بقیه یکی |
| دو دستگاه، دو رکورد | هر دو بمانند |
| دو دستگاه، یک رکورد | `409` و هیچ نوشتنی |
| نوشتن با `rev` قدیمی | `409` |
| ۱۰۰ نوشتن هم‌زمان | یکی موفق، بقیه `409` |
| حذف نرم و بازیابی | `deleted_at` و بازگشت به فهرست |
| `audit_event` | یک رویداد برای هر تغییر، بدون رمز، بدون مسیر ویرایش |
| `outbox` | همان `idempotency_key` یک ردیف |
| RBAC | هر نقش `403` بیرون از محدودهٔ خود |
| بازیابی | فایل دست‌کاری‌شده رد؛ شمارش و روابط پس از بازیابی درست |
| ۱۰٬۰۰۰ رکورد | نوشتن یک رکورد، مستقل از حجم |

---

## ۹. پیش‌نیازهای آزمون واقعی Restore (اجرا نمی‌شود)

1. رشتهٔ اتصال شاخهٔ Dev (فقط مدیر) — امروز `separate:false` و `dev.ping:false`.
2. `BACKUP_SIGNING_KEY` معتبر — بدون آن بکاپ ساخته نمی‌شود.
3. یک بکاپ تازه و امضاشده از دیتابیس اصلی، بازخوانی و checksum آن تأیید.
4. اجازهٔ صریح مدیر برای اجرای شش آزمون روی Dev.

---

## ۱۰. تصمیم‌های موردنیاز مدیر

| # | تصمیم | چرا | ریسک انجام‌ندادن |
|---|---|---|---|
| 1 | رشتهٔ Dev | چهار بند P0 و هر آزمون بازیابی | بازیابی هرگز اثبات نمی‌شود |
| 2 | `BACKUP_SIGNING_KEY` | بدون آن نه بکاپ نه بازیابی | هیچ نسخهٔ قابل‌بازیابی وجود ندارد |
| 3 | تأیید این Migration (گام‌های 1–7) | هستهٔ تجاری، ممیزی، RBAC، Lost Update | IRX داشبورد می‌ماند، نه کارگزاری |
| 4 | به‌روزرسانی `TABLES` در `server/backup.js` همراه Migration | جدول‌های تازه باید در بکاپ بیایند | بکاپ ناقص و «کامل‌نما» |
| 5 | CSP به‌جای Report-Only | XSS | سطح حمله باز می‌ماند |
| 6 | منبع رسمی تحریم | انطباق تجاری | ریسک حقوقی |

**روش بازگشت هر تصمیم در جدول گام‌ها آمده است.**

---

## ۱۱. ارتباط با ماتریس ۱۱۰ موردی

| بند | چیزی که این بسته می‌بندد |
|---|---|
| M-02، M-90 | نوشتن ردیفی و تعارض `409` |
| M-03 | حذف نرم با `deleted_at` (کنار سطل فعلی) |
| M-04 | Migration نسخه‌دار (`schema_version = 2`) و برگشت‌پذیر |
| M-26، M-27، M-28 | `audit_event` |
| M-29، M-30 | `roles`، `users`، `sessions` |
| M-35، M-36 | ستون‌های کامل مخاطب و ایندکس یکتا |
| M-39 | سه حذف جدا با کلید خارجی |
| M-46 | `outbox` و idempotency پایدار |
| M-50، M-51، M-53 | `requests`، `request_suppliers`، `negotiation_events` |
| M-58، M-61، M-62 | وضعیت هر محصول در پروندهٔ تأمین‌کننده |
| M-68، M-69 | `documents`، `document_versions`، `contracts` |
| M-05 | کلید خارجی میان جدول‌ها (به‌جای نام) |
| M-65، M-67 | `shipments` و `commission_*` |

---

## ۱۲. آنچه **اجرا نشده** (صادقانه)

- هیچ دستوری از `001-row-storage.sql` اجرا نشد.
- هیچ Backfill، Restore، حذف یا تغییر Main انجام نشد.
- کد `server/db.js`، `server/store.js`، `server/actions.js` و `server/backup.js` تغییر
  نکردند؛ این بسته فقط طرح است.
- آزمون‌های هم‌زمانی و ۱۰٬۰۰۰ رکورد **نوشته نشده‌اند**، چون بدون دیتابیس معنا ندارند؛
  طرح و معیار پذیرش‌شان در بخش ۸ و ۲ آمده است.
