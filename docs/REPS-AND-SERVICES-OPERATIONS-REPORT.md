# IRX — گزارش نهایی مدیریتی: شبکهٔ نمایندگان، Service RFQ و گزارش عملیات

## الف) وضعیت اولیه و نواقص کشف‌شده

| نقص پیش از این دوره | اثر | جای رفع |
|---|---|---|
| لیست‌های بدون فیلد مالک (`requests`, `deals`, `tasks`, `messages`, `contacts`) | نقش محدود همه را می‌دید یا هیچ | `server/scope.js`: `ownerId` + مهر خودکار |
| مهر مالکیت فقط در حافظه | پس از Restart از بین می‌رفت | `server/db.js`: `writeOwner` (فقط اگر ستون 005 باشد) |
| شبکهٔ نمایندگان وجود نداشت | نماینده و مأموریت قابل مدیریت نبود | `server/reps.js` |
| Service RFQ وجود نداشت | درخواست خدمت، تأیید مدیر، ارسال و پاسخ نبود | `server/services.js` |
| گزارش مدیریتی از رکوردهای واقعی وجود نداشت | هر گزارش دستی/تخمینی بود | `server/opsreport.js` |
| ارسال از Outbox | کد بود، اثبات Restart نبود | BLOCKED |
| Migration 004/005 | اجرانشده | نیازمند تأیید مالک |

## ب) اقدامات انجام‌شده (این دوره و دوره‌های پیشین مرتبط)

- `server/scope.js`: یک جدول «هر فهرست با چه فیلدی به یک شخص تعلق دارد»، `visible`/`document`/`checkChange`/`stamp`/`stampChange`.
- `server/db.js`: `writeOwner` + `readMeta`/`writeMeta`/`writeMetaAudited`/`appendAudit`.
- `server/reps.js`: نمایندهٔ مستقل، مسیر وضعیت، تخصیص مشتری/مأموریت، کمیسیون owner-only، رکورد در `meta` + audit.
- `server/services.js`: Service RFQ کامل (draft → pending_approval → approved → queued → sent → answered → compared → awarded) با تأیید شخص دیگر، صف از Outbox، پاسخ و مقایسه (`quote.js`) و انتخاب با دلیل.
- `server/opsreport.js`: گزارش مدیریتی از رکوردها (فعال/غیرفعال، در انتظار تأیید، در انتظار پاسخ، دیرکرد، جای‌نگرفته‌ها).
- مسیرها: `GET/POST /api/reps`, `GET/POST /api/services`, `GET /api/reps-summary`, `GET /api/reps-report` (گزارش متنی).
- پنل: `irx-reps.html` — مدیریت مرکزی و نماینده در یک صفحه، گزارش عددی و متن گزارش، دوزبانه و RTL.
  **پیوند به هزینه**: `irx-cost.html` حالا بخش «از استعلام خدمت» دارد (شناسهٔ `SRV-…` →
  `POST /api/cost` `service-line`) و `serviceId` هر ردیف را در جدول نشان می‌دهد؛ `irx-db.html` هم به
  پنل نمایندگان لینک دارد.
- آزمون‌ها: `selftest` (نمایندگان، Service RFQ، گزارش)، `http-test` (`repsTest`, `servicesTest`)؛ به‌علاوه ممیزی قبلی (هویت، مجوز، هزینه، معامله).

## ج) نتایج آزمون‌ها — تفکیک دقیق (اجرا شد)

| آزمون | نتیجه |
|---|---|
| Build کامل (Dockerfile: `pages`, `selftest`, `secret-scan`, `site-test`, `publish-site --check`, `migration-check`, `matrix-count`, `env-check`, `http-test`, `offline-test`, `store-test`) | **PASS** |
| `selftest` — نمایندگان، Service RFQ، گزارش مدیریتی، و همهٔ دوره‌های پیشین | **PASS** |
| `http-test` — `repsTest`, `servicesTest`, `scopeTest`, `identityTest`, `costTest` | **PASS** |
| آزمون دیتابیس، Restart، دوباره‌نویس، Restore | **NOT RUN — BLOCKED** (دیتابیس در Build نیست) |
| آزمون کانال واقعی ارسال | **NOT RUN** (هیچ کانال تنظیم نیست) |

دو نقص واقعی که همین آزمون‌ها گرفتند و اصلاح شد: (۱) پاسخ دوم ارائه‌دهنده از وضعیت `answered`
رد می‌شد (قاعدهٔ مسیر اصلاح شد)، (۲) انتخاب ارائه‌دهنده از `answered` مجاز نبود.

## ح) انتشار — علت خطای ۴۰۳

- خطای `HTTP 403` در **مرحلهٔ آپلود** بود، **نه در Build**: پیام ابزار («A file could not be uploaded»)
  با پیام Build («The image build failed at RUN node…») تفاوت دارد. با تلاش دوباره رفع شد و
  پیش‌نمایش از همین درخت منتشر شد — پس خطای کد نبود، و از سهمیه/نشست سرویس انتشار بود.
- درس: هر بار که آپلود 403 می‌دهد، تفکیک «Build» از «انتشار» و تلاش دوباره، پیش از هر تغییر کد.

## د) امنیت

- **احراز هویت**: رمز scrypt + salt جدا، دعوت یک‌بارمصرف، قفل ۱۰ تلاش، MFA برای نقش‌های حساس.
- **مجوزها**: یک جدول، یک گارد per route؛ `records:all`/`records:own` سطح ردیف.
- **مالکیت رکورد**: `supplierId`/`ownerId`/`repId`؛ هر خواندن از `scope`؛ تغییر با `checkChange`؛ IDOR با تغییر شناسه بی‌اثر (آزمون `?rep=` و `scopeTest`).
- **نشست**: رکورد نشست و `auth.session` آن را می‌خواند؛ پایان نشست فوراً اثر می‌کند.
- **CSRF**: `x-irx-csrf` در همهٔ POSTهای پنل‌ها؛ `authorized` sameOrigin.
- **نشت در گزارش/خروجی**: گزارش از همان رکوردهای مجاز ساخته می‌شود؛ margin فقط با `margin:read`؛ cost/کمیسیون برای نقش محدود غایب.
- **ممیزی**: `audit_event` + خط audit همان تراکنش برای هر تغییر.

## هـ) دیتابیس و Migration

- 001–003: اجراشده روی `dev` (پیش‌تر، با مجوز شما).
- 004 (`deals.road`, `offers.cost`): **اجرانشده، در صف نیست**.
- 005 (`owner_id` روی ۵ جدول + ایندکس): **پیشنهاد، اجرانشده، در صف نیست**.
- کد هیچ ستونی نمی‌سازد؛ در نبود ستون، fail-closed است و `/api/health` `road/cost/owner:false` می‌گوید.
- دوام واقعی و بازیابی پس از Restart: **BLOCKED** تا اجرای مجاز شما.

## و) پیام‌رسانی

- Service RFQ فقط با تأیید مدیر صف می‌شود؛ ردیف Outbox در همان تراکنش پیام نوشته می‌شود.
- بدون کانال، رله می‌گوید «waiting» و پیام «sent» اعلام نمی‌شود (آزمون `servicesTest` روی همان رکورد).
- ارسال خارجی واقعی: **انجام نشد** (هیچ کانال تنظیم نیست) و بدون مجوز شما انجام نمی‌شود.
- اثبات Restart/دوباره‌نویس: **BLOCKED**.

## ز) یکپارچگی با هستهٔ تجاری

- Service RFQ با `requestId` (`REQ-…`) به پرونده وصل است؛ `RFQ-…` رد می‌شود.
- نماینده در `meta` رکورد دارد و مشتری/مأموریت به `repId`؛ سند تجاری تکراری ساخته نشد.
- **انتخاب ارائه‌دهنده یک ردیف هزینهٔ معامله می‌شود**: `POST /api/cost` با `action:"service-line"`
  (`/api/cost` → `store.costFromService` → `services.costLine` → `costs.addLine`). ردیف
  **estimated** است، `serviceId` را با خود دارد و دسته‌اش از نوع خدمت می‌آید (حمل→freight،
  ترخیص→customs، بیمه→insurance …). هزینهٔ **verified** تغییر نمی‌کند و همان انتخاب دوباره یک
  ردیف است (رد می‌شود). آزمون: `selftest` (قاعده + جمع‌ها) و `http-test` (`servicesTest`).
- حلقهٔ باقی‌مانده: `serviceRequests` ردیف سند نیست؛ اتصال آن به `request_suppliers`/`missions` و
  به معامله، پروژهٔ بعدی است.

## ح) انتشار — علت خطای ۴۰۳

- خطای `HTTP 403` در **مرحلهٔ آپلود** بود، **نه در Build**: پیام ابزار («A file could not be uploaded»)
  با پیام Build («The image build failed at RUN node…») تفاوت دارد. با تلاش دوباره رفع شد و
  پیش‌نمایش از همین درخت منتشر شد (`bazaar-export-8a2u--preview.freemilk.app`) — پس خطای کد نبود،
  و از سهمیه/نشست سرویس انتشار بود.
- درس: هر بار که آپلود 403 می‌دهد، تفکیک «Build» از «انتشار» و تلاش دوباره، پیش از هر تغییر کد.

## ط) باقی‌مانده‌ها و ریسک‌ها

1. دوام دیتابیس (004/005) — BLOCKED.
2. Outbox پس از Restart — BLOCKED.
3. کانال واقعی ارسال — تنظیم‌نشده (پیام در صف می‌ماند و «waiting» گزارش می‌شود).
4. فهرست‌های بدون مالک (`rfqs`, `buyers`, `suppliers`, `units`, …) — عمداً fail-closed.
5. Service RFQ به ردیف سند و به معامله/لجستیک وصل نیست (فقط `requestId`).
6. گزارش مدیریتی از رکوردهای مجاز همان حساب ساخته می‌شود؛ گزارش «کل شرکت» برای مدیر با `records:all` است.

## ی) آمادگی بهره‌برداری

**در سطح کد و قواعد: آماده و آزمون‌شده** (Build و HTTP PASS، با سناریوهای منفی).
**در سطح عملیات واقعی: آماده نیست** — دوام دیتابیس (004/005 اجرانشده)، اثبات Restart، و کانال
واقعی ارسال باقی است. تا آن سه، هیچ ادعای بهره‌برداری نمی‌کنم.

