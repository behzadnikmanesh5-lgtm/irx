# IRX — گزارش تطبیق، برنامهٔ فازها و وضعیت اجرایی

این سند پاسخ مستقیم دستور اجرایی جامع است: ابتدا تطبیق با وضعیت واقعی پروژه و برنامهٔ
فازها (A–G)، سپس توسعهٔ انجام‌شده در محدودهٔ مجاز و در پایان وضعیت ۱۲ مورد درخواستی.

## ۱. تطبیق با وضعیت موجود (پیش از هر تغییر)

| قابلیت | وضعیت پیش از این دور | مأخذ |
|---|---|---|
| حساب‌های واقعی، دعوت یک‌بارمصرف، رمز، MFA، نشست قابل لغو | Implemented & Tested | `docs/IDENTITY-AND-ACCESS-REPORT.md` |
| RBAC در سرور (۸ نقش، یک جدول) | Implemented & Tested | `server/rbac.js` |
| دسترسی سطح رکورد (`records:all` / `records:own`, `ownerId`, `supplierId`) | Implemented & Tested (در حافظه؛ دوام **BLOCKED**) | `docs/RECORD-ACCESS-REPORT.md` |
| معاملهٔ ۲۰ مرحله‌ای + مقایسهٔ پیشنهادها + `/api/quote-compare` | Implemented & Tested | `docs/DEAL-CHAIN-REPORT.md` |
| موتور پول، سه وضعیت قیمت، پروندهٔ هزینه، نرخ ارز | Implemented & Tested (دوام **BLOCKED**) | `docs/COST-AND-PRICING-REPORT.md` |
| صف ارسال (Outbox) | Implemented، دوام پس از Restart **BLOCKED** | `docs/SECURITY-AND-DELIVERY-REPORT.md` |
| **شبکهٔ نمایندگان مستقل** | **Not Implemented → این دور: Implemented & Tested (در حافظه)** | `server/reps.js` |
| **Service RFQ** | **Not Implemented** | — |
| Migration 005 (`owner_id`) | Proposed، اجرانشده، در صف نیست | `docs/migrations/005-row-owner.sql` |

## ۲. معماری شبکهٔ نمایندگان (این دور)

```
IRX_Central (owner / manager)
  ├── /api/reps  (rep:write، عامل دوم برای تغییر، CSRF)
  │     ├── create  → status: registered
  │     ├── status  → registered → under_review → approved → active
  │     │              active → suspended / inactive   (با دلیل)
  │     ├── assign  → customer | mission  (فقط نمایندهٔ active)
  │     ├── unassign→ با دلیل، سابقه حفظ می‌شود
  │     └── commission → فقط owner (percent | fixed + ارز)
  └── /api/reps  (GET، rep:read)
        ├── owner / manager (records:all) → همهٔ شبکه
        └── sales + repId → فقط رکورد خودش
              suspended / inactive → هیچ رکوردی (دسترسی فوراً محدود)

Storage: meta → irx:rep:<repId>  (یک رکورد کامل + خط audit، یک تراکنش)
Account: accounts.create({ role: "sales", repId }) → نشست repId را حمل می‌کند
```

## ۳. فایل‌ها و بخش‌های تغییریافته

- `server/reps.js` (جدید): وضعیت‌ها و مسیر مجاز، ایجاد، تغییر وضعیت، تخصیص/لغو تخصیص،
  کمیسیون، عملکرد، خواندن رکورد خود و رد رکورد نمایندهٔ دیگر.
- `server/scope.js`: `person()` حالا `repId` را هم دارد (همان یک نقطهٔ هویت).
- `server/accounts.js` + `server/auth.js` + `server/store.js`: حساب `repId` دارد، نشست آن را
  از رکورد می‌خواند (نه از کوکی) و `personOf` آن را به همهٔ گاردها می‌دهد.
- `server/rbac.js`: حق‌های `rep:read` / `rep:write`، نقش‌ها (owner/managers همه، sales فقط
  رکورد خود) و مسیرهای `GET/POST /api/reps`.
- `server/index.js`: مسیر `/api/reps` با مجوز، CSRF، عامل دوم برای تغییر، و یک گارد برای هر عمل.
- `tools/selftest.js`: قواعد شبکهٔ نمایندگان (۲۷ بررسی).
- `tools/http-test.js`: `repsTest` روی سرور واقعی (۱۸ بررسی).
- مستندات: همین سند + ردیف‌های README.

## ۴. آزمون‌های اجراشده و نتیجه

`selftest` (PASS): ایجاد نماینده با وضعیت registered و کشور دوحرفی؛ یک نماینده برای هر
آدرس؛ مسیر مستقیم به active رد؛ registered → under_review → approved → active؛ تعلیق بدون
دلیل رد؛ وضعیت ناشناخته رد؛ تخصیص مشتری به نمایندهٔ active؛ تخصیص دوباره رد؛ مشتری یک
نماینده به دیگری داده نمی‌شود؛ ثبت غیر مشتری/مأموریت رد؛ نمایندهٔ registered چیزی نمی‌گیرد؛
لغو تخصیص بدون دلیل رد و با دلیل در سابقه؛ کمیسیون فقط مدیر ارشد؛ خواندن رکورد خود فقط؛
رکورد نمایندهٔ دیگر در پاسخ نیست؛ مالک همه؛ تأمین‌کننده هیچ.

`http-test` (PASS): مالک دو نماینده می‌سازد؛ مسیر وضعیت تا active؛ تعلیق بدون دلیل ۴۰۰؛
تخصیص مشتری و رد تخصیص دوباره (۴۰۹)؛ حساب با `repId` دعوت و وارد می‌شود؛ `/api/reps`
فقط رکورد خودش را می‌دهد و شناسهٔ نمایندهٔ دیگر هیچ‌جا نیست؛ `?rep=` دامنه را باز نمی‌کند؛
تغییر شبکه و کمیسیون از نماینده `403 rep:write`؛ عملکرد خودش خوانده می‌شود؛ کمیسیون مالک؛
پایان همکاری و سپس **هیچ رکوردی** برای آن حساب؛ مالک همچنان همهٔ شبکه را می‌خواند.

ساخت کامل (Docker: `pages`, `selftest`, `secret-scan`, `site-test`, `publish-site --check`,
`migration-check`, `matrix-count`, `env-check`, `http-test`, `offline-test`, `store-test`) PASS و
پیش‌نمایش از همین درخت منتشر شد.

## ۵. آزمون‌هایی که فقط کدنویسی شده‌اند

- نوشتن/خواندن `repId` در `accounts`/`sessions` روی دیتابیس (ستون ندارد؛ تنها `meta` دوام دارد).
- دوام رکورد نماینده روی دیتابیس: `irx:rep:*` در `meta` نوشته می‌شود، اما هیچ آزمونی دیتابیس باز نکرد.

## ۶. موارد BLOCKED (وابسته به دیتابیس واقعی)

- دوام نمایندگان، نشست‌ها، حساب‌ها پس از Restart روی دیتابیس (Build دیتابیس ندارد).
- دوام `owner_id` (Migration 005) و `deals.road` / `offers.cost` (004).
- آزمون دوباره‌نویس، ۱۰ ۰۰۰ ردیف، Rollback و Restore.
- **Outbox پس از Restart** — تا اجرای مجاز Migration و آزمون واقعی، اثبات نشده.

## ۷. Migration 005 و مالکیت واقعی رکوردها

- 005 (`owner_id` روی `messages`, `contacts`, `tasks`, `requests`, `deals`) **پیشنهاد** است،
  **اجرا نشده** و در فهرست `tools/migrate.js` نیست؛ `migration-check` فقط آن را می‌خواند.
- `server/db.js` ستون را فقط جایی که هست می‌نویسد و یک‌بار می‌خواند؛ `/api/health` تا آن‌وقت
  `"owner":false` می‌گوید.
- رکوردهای قدیمی بدون `ownerId` **به‌طور خودکار به هیچ نماینده‌ای تخصیص داده نمی‌شوند**:
  سیاست تعیین مالک، تصمیم مستقل مدیر است و Fallback یا جست‌وجوی عمومی وجود ندارد.

## ۸. Service RFQ (Phase C/D) — وضعیت

Not Implemented. زیرساخت لازم اکنون آماده است: `requests` (پرونده)، `quote.js` (مقایسه)،
`costs.js` (هزینه)، `outbox.js` (ارسال)، `reps.js` (نمایندهٔ مجاز). گام بعدی (بدون اجرای خودسرانه):
یک list در سند برای `serviceRequests` با `requestId` (اتصال به پروندهٔ خرید) و `repId`، چرخهٔ
Draft → Pending Approval → Approved → Queued → Sent → Answered → Compared، و تأیید مدیر پیش از صف.

## ۹. اتصال به معاملات و لجستیک

موجود: `REQ-<rfqId>` (پرونده)، `deals.requestId`، `offers.requestId`، `costs` (پروندهٔ هزینه با
`dealId`). Service RFQ هنوز به این زنجیره وصل نشده است؛ شناسهٔ تازه ساخته نشد.

## ۱۰. ریسک‌ها و وابستگی‌های باقی‌مانده

1. دوام روی دیتابیس اثبات‌نشده → پس از Restart، دسترسی نماینده و مالکیت رکورد از بین می‌رود
   (fail-closed است، اما قابلیت تجاری نیست).
2. Outbox پس از Restart اثبات نشده → ارسال تکراری/گم‌شده ممکن است.
3. فهرست‌های `rfqs`, `buyers`, `suppliers`, `units` … فیلد شخص ندارند → برای نقش محدود رد
   می‌شوند (عمدی)؛ تا Migration مالکیت، نماینده آن‌ها را نمی‌بیند.
4. Service RFQ و ارسال واقعی به کانال بیرونی وجود ندارد؛ هیچ ارسال خودکار ادعا نمی‌شود.

## ۱۱. برنامهٔ فازها (A–G) و وضعیت همین لحظه

| فاز | کار | وضعیت |
|---|---|---|
| A | تطبیق، ممیزی و طراحی وابستگی‌ها | انجام شد (همین سند) |
| B | شبکهٔ نمایندگان + محدودیت دسترسی | **انجام و آزمون‌شده (در حافظه)** |
| C | چرخهٔ Service RFQ + تأیید مدیر | شروع نشده |
| D | اتصال Service RFQ به پرونده/معامله/لجستیک | شروع نشده |
| E | شکاف‌های Outbox/Audit/دوام | BLOCKED روی دیتابیس واقعی |
| F | رابط کاربری و آزمون‌های امنیتی | پنل‌ها ساخته نشده؛ آزمون‌های امنیتی B انجام شد |
| G | بازبینی موتور قیمت و لجستیک | موتور قیمت کامل و آزمون‌شده؛ استعلام خدماتی بخشی از C است |

## ۱۲. پیشنهاد دقیق مرحلهٔ بعد (بدون اجرا)

1. **پنل مرکزی نمایندگان** (`irx-reps.html`) و **پنل نماینده** (همان صفحه، فقط رکورد خود) — روز بعد،
   بدون Migration.
2. **Service RFQ (فاز C)**: یک list در سند، چرخهٔ وضعیت، تأیید مدیر، و ارسال فقط از Outbox با
   کانال واقعی؛ هر ارسال در Audit.
3. **اثبات دیتابیس (فاز E)** فقط با مجوز صریح شما: اجرای 004 و 005 روی شاخهٔ dev، سپس آزمون
   Restart، دوباره‌نویس و کنترل دسترسی پس از Restart.

## محدودهٔ مجوز

در این دور: فقط توسعهٔ کد، مستندسازی و آزمون‌های مجاز. هیچ Migration اجرا نشد، هیچ Commit/Push،
هیچ Production، هیچ Restore و هیچ تغییر دیتابیس واقعی انجام نشد.
