# IRX — MASTER COMPLETION BASELINE & RECONCILED BLOCKER REGISTER

> **دامنه این سند:** فاز ۰ (Reconciliation) از دستور «تکمیل جامع، رفع همه موانع و آمادگی تجاری». این سند تنها مرجع جاریِ Baseline و فهرست تطبیق‌شده موانع است تا زمانی که فازهای بعدی آن را به‌روز کنند. گزارش‌های قدیمی‌تر که با این HEAD تطبیق ندارند، تاریخچه‌اند و نباید بدون بررسی به‌عنوان وضعیت جاری نقل شوند.
>
> **مبنا:** `.` روی شاخه `stage-b/verify` در HEAD `edffc95`؛ کامیت‌های Decision 02: `23f0b19` و `edffc95`؛ CI سبز job `161392042405` (تأییدشده روی همین HEAD). هیچ تست یا کد جدیدی در این فاز اجرا/تغییر داده نشد؛ فقط خواندن کد، Git، PDF سند مادر و گزارش‌ها.

---

## A. وضعیت واقعی پروژه

| مورد | وضعیت واقعی (شاهد) |
|---|---|
| مخزن اصلی `.` | شاخه `stage-b/verify`؛ HEAD `edffc95`؛ هم‌سطح `origin/stage-b/verify` (git_status) |
| مخزن `../irx` | شاخه `main`؛ HEAD `e57fe8a`؛ clean و دست‌نخورده (git_status) |
| فایل‌های Untracked | `IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` (سند مادر، محافظت‌شده)؛ `stage-a-package/` (محافظت‌شده)؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` (گزارش تحویل قبلی، هنوز uncommitted) |
| تغییرات این فاز | فقط دو سند: این Baseline و ثبت OD-22 در دفتر تصمیم‌های مالک؛ هیچ فایل کد، تست، Migration، Secret یا تنظیمات تغییر نکرد |
| آخرین CI تأییدشده | job `161392042405` روی `edffc95` — موفق (تمام مراحل CI از جمله Stage A، PostgreSQL، Backup/Restore، MFA Vault، PG Flow، Browser Chrome و Firefox). این CI روی دیتابیس disposable اجرا شد، نه Production |
| Decision 02 | **پذیرش مشروط فنی**؛ چهار مانع فنی گزارش‌شده در `23f0b19`/`edffc95` بسته شد؛ Preflight عملیاتی واقعی اجرا نشده؛ Production Verified نیست |
| جدول ۳۲۱ سند مادر | طبق `docs/IRX-ROUND-126-REPORT.md`: **۳۰۳ کامل، ۹ جزئی، ۶ نیست، ۳ مالک** (جمع ۳۲۱). از ۳۰۳ کامل، ۱۶۱ ردیف فقط شاهد مستند/سندی دارند و شاهد اجرایی نام‌برده ندارند |
| نقشهٔ کار / Roadmap | **۶۱ از ۶۳** بند تکمیل شده؛ دو بند تازهٔ پیاده‌نشده: «صفحهٔ تازهٔ روند دیده‌بان» و «ذخیرهٔ عکس فوری خلاصهٔ دوره‌ای» — این دو ردیفی از جدول ۳۲۱ نیستند |
| موانع باقی‌ماندهٔ جدول ۳۲۱ | **۱۵ ردیف** در نقشهٔ باقی‌مانده‌ها (۰ مستقل + ۰ وابسته + ۶ دسترسی/فنی + ۹ مالک) + **۳ ردیف مالک** خارج از دامنه (۱، ۹، ۱۰۸) = **۱۸ ردیف غیرکامل** (۳۰۳ + ۱۵ + ۳ = ۳۲۱) |
| عملیات واقعی | هیچ Merge به `main`، Deploy، انتشار Preview، Migration واقعی، تغییر Secret، MFA واقعی، Recovery/Cutover واقعی، پرداخت، اشتراک، پیام واقعی یا سرویس پولی انجام نشده است |
| سیاست‌های فعال | Acquisition و پرداخت/اشتراک تا تصمیم مالک خاموش؛ هزینهٔ صفر؛ محافظت از `../irx`، PDF و `stage-a-package/` حفظ شده است |

**جمع‌بندی وضعیت:** کد و تست‌های شاخه `stage-b/verify` برای بخش وسیعی از قابلیت‌های تجاری، مالی، اسناد، نمایندگان، چهار مسیر تجاری و امنیت، با CI خودکار پوشش داده شده‌اند. با این حال، **IRX هنوز برای تجارت واقعی «Production Verified» نیست** و چند مانع عملیاتی/حقوقی/زیرساختی نیازمند تصمیم و اقدام مالک باقی است.

---

## B. مراجع معتبر و آخرین نسخهٔ آن‌ها

| مرجع | نسخه/وضعیت | اعتبار برای این Baseline |
|---|---|---|
| `IRX_Master_Policy_Product_Architecture_Blueprint_FA.pdf` | ۱۸ صفحه، سند مادر مصوب (در این فاز خوانده شد) | مرجع بالادستی سیاست‌ها و ۳۲۱ الزام؛ تصمیم‌های مالک بر آن حاکم‌اند |
| `docs/IRX-OWNER-DECISIONS.md` | OD-01 تا OD-21 ثبت‌شده؛ OD-22 (این دستور) در همین فاز افزوده شد | مرجع دائمی تصمیم‌های مالک؛ هر تعارض با سند مادر در بخش F گزارش شده است |
| `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` | نوشته‌شده پس از `edffc95`؛ هنوز uncommitted | وضعیت جاری Decision 02 و طرح اقدام عملیاتی کنترل‌شده |
| `docs/IRX-ROUND-126-REPORT.md` | آخرین گزارش دور ۱۲۶ (مقایسهٔ بازه‌های خلاصهٔ دوره‌ای) | آخرین گزارش قابلیت/تست؛ شاهد شمارش ۳۰۳/۹/۶/۳ و نقشهٔ کار ۶۱/۶۳ |
| `docs/IRX-REMAINING-CLOSURE-MAP.md` | به‌روز شده تا دور ۱۲۶ | نقشهٔ ۱۵ ردیف باقی‌ماندهٔ جدول ۳۲۱ + ۳ ردیف مالک + شواهد بسته‌شدن دورهای ۶۳ تا ۱۲۶ |
| `.github/workflows/ci.yml` | CI فعلی روی push به شاخه‌های مجاز | شاهد اجرای خودکار همهٔ سوئیت‌ها؛ job `161392042405` روی `edffc95` سبز |
| `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` | پایه: `main` / `5ad591a`، working tree dirty؛ ممیزی قدیمی پیش از این شاخه | **تاریخی/قدیمی**، نه وضعیت HEAD فعلی؛ فقط برای شناسایی موانع قدیمی و تطبیق استفاده شد (بخش E/F) |
| `docs/IRX-FINAL-DELIVERY-ACCEPTANCE-REPORT.md` | پایه `main` / `5ad591a`؛ حکم آن زمان NOT ACCEPTED چون تستی اجرا نشده بود | تاریخی؛ با CI سبز فعلی و کد جلوتر جایگزین شده است |
| `docs/IRX-OPERATIONAL-READINESS-REPORT.md` | پایه `main` / `5ad591a`؛ حکم NOT READY و ۰ گردش کار operational | تاریخی؛ بسیاری از شکاف‌های آن (حساب خریدار/تأمین‌کننده، اسناد، قرارداد، وصول، پاداش، درگاه‌ها و...) بعداً پیاده شده‌اند |
| `docs/GO-LIVE-READINESS.md` | گزارش قدیمی‌تر | تاریخی؛ ادعاهای «NOT IMPLEMENTED» آن برای وضعیت فعلی معتبر نیستند |
| `docs/IRX-MASTER-DEVELOPMENT-REGISTER.md` | گزارش قدیمی پیش از دورهای ۶۰+ | تاریخی؛ شمارش‌های FULLY OPERATIONAL آن قدیمی است |
| `docs/IRX-HANDOVER.md` | وضعیت قدیمی `main` / `5ad591a` با working tree dirty | تاریخی؛ نه وضعیت HEAD فعلی |
| `docs/IRX-OWNER-ACTION-REGISTER.md` | ثبت قدیمی OA-1 تا OA-14 | تاریخی؛ OA-1 (commit) و موارد متعدد بعدی انجام شده‌اند؛ OA-2، OA-3، OA-6، OA-7، OA-8، OA-9، OA-10، OA-11، OA-12 و بخشی از OA-13/14 همچنان باز/نیازمند تصمیم‌اند |

---

## C. موانع قطعی حل‌نشده (CONFIRMED OPEN BLOCKERS)

> قالب هر مورد: ID، عنوان، دامنه، شرح، شاهد/محل، commit، علت ریشه‌ای، اثر واقعی، شدت/اولویت، وضعیت، راه‌حل/اقدام، مسئول، نیاز به تصمیم مالک، تست/معیار پذیرش، شواهد نهایی رفع.
> **هیچ موردی در این فاز رفع نشده است**؛ ستون «شواهد نهایی رفع» عمداً خالی/در انتظار است.

### MCB-01 — تأیید نشدن محیط و دیتابیس هدف عملیاتی و اجرا نشدن Preflight واقعی

- **دامنه:** عملیات/استقرار/امنیت
- **شرح:** Decision 02 از نظر فنی مشروط پذیرفته است، اما هویت محیط عملیاتی (`IRX_ENV` دقیق)، دیتابیس هدف و Fingerprint آن توسط مالک/اپراتور تأیید نشده و `node tools/owner-recover.js preflight` روی محیط واقعی اجرا نشده است. هیچ Production Verified برای این HEAD وجود ندارد.
- **شواهد و محل:** `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` §§1،4،5؛ `tools/owner-recover.js`؛ CI فقط روی disposable PostgreSQL اجرا شده؛ در این چت Shell/دسترسی Environment واقعی وجود ندارد.
- **commit/نسخه:** HEAD `edffc95`؛ کامیت‌های تصمیم `23f0b19` و `edffc95`.
- **علت ریشه‌ای:** نبود دسترسی عملیاتی و تأیید صریح مالک برای محیط/دیتابیس هدف؛ Preflight عمداً تا تأیید هدف اجرا نشده است.
- **اثر واقعی:** نمی‌توان Production Ready اعلام کرد و هیچ Recovery/عملیات واقعی نباید بدون هدف تأییدشده اجرا شود.
- **شدت/اولویت:** P1
- **وضعیت:** `CONFIRMED BLOCKER` + `OWNER REQUIRED`
- **سطح شاهد:** Code Inspected + CI/Test Verified (تست‌های غیرعملیاتی) + Owner Required
- **راه‌حل/اقدام:** تأیید `IRX_ENV` و دیتابیس هدف، سپس اجرای فقط‌خواندنی Preflight و ثبت خروجی بدون Secret؛ هیچ Mutation تا مجوز جداگانه.
- **مسئول:** مالک/اپراتور (تأیید)؛ برنامه‌نویس (آماده‌سازی/تفسیر خروجی پس از دسترسی).
- **نیاز به تصمیم مالک:** بله — تأیید محیط و دیتابیس هدف + مجوز اجرای Preflight (OWN-01).
- **تست/معیار پذیرش:** Preflight روی هدف تأییدشده با `blockers: []` و Fingerprint ثبت‌شده؛ `POST /api/...` یا نوشتنی انجام نشود.
- **شواهد نهایی رفع:** در انتظار تصمیم مالک و اجرای Preflight.

### MCB-02 — تنظیم/تأیید نشدن `SESSION_SECRET` واقعی

- **دامنه:** امنیت/نشست/عملیات
- **شرح:** `SESSION_SECRET` واقعی ساخته یا در Key Card تنظیم نشده است. طبق کد فعلی، در Production نبود/نامعتبر بودن آن Readiness و Preflight را با `session_secret_missing`/`session_secret_invalid` مسدود می‌کند و ورود مالک را با `503 session_secret_unavailable` می‌بندد. مقدار باید مستقل، پایدار، حداقل ۳۲ کاراکتر و متفاوت از `IRX_MFA_KEY`/رمز مالک باشد.
- **شواهد و محل:** `server/auth.js` (`sessionSecretStatus`، `signingReady`، `login`)؛ `server/readiness.js` (`sessionSecret`)؛ `tools/owner-recover.js`؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md`.
- **commit/نسخه:** `23f0b19` / `edffc95`.
- **علت ریشه‌ای:** Secret عملیاتی در Key Card محیط هدف قرار نگرفته و Preflight واقعی اجرا نشده است.
- **اثر واقعی:** تا تنظیم آن، ورود Production بسته و Readiness/Preflight مسدود است.
- **شدت/اولویت:** P1
- **وضعیت:** `CONFIRMED BLOCKER` + `OWNER REQUIRED`
- **سطح شاهد:** Code Inspected + Test Verified (سناریوهای unit/CI) + Owner Required
- **راه‌حل/اقدام:** مالک یک مقدار تصادفی مستقل در Key Card وارد کند (در چت/فایل نوشته نشود) و پس از Run/Deploy تأییدشده، Preflight اجرا شود.
- **مسئول:** مالک (مقدار/تنظیم)؛ برنامه‌نویس (آماده‌سازی فنی، پس از مجوز).
- **نیاز به تصمیم مالک:** بله — تولید/تنظیم Secret و Run بعدی (OWN-02).
- **تست/معیار پذیرش:** `sessionSecret.ok === true` در Readiness/Preflight؛ ورود Production با `SESSION_SECRET` معتبر موفق؛ نبود Fallback در Production.
- **شواهد نهایی رفع:** در انتظار تنظیم Key Card و Preflight.

### MCB-03 — تنظیم/تأیید نشدن `OWNER_MFA_SECRET` و کلید Vault واقعی

- **دامنه:** امنیت/هویت/بازیابی
- **شرح:** Bootstrap/Recovery در Production دیگر بدون MFA معتبر و Vault Key سالم حساب نمی‌سازد/بازیابی نمی‌کند، اما MFA واقعی مالک و کلید Vault واقعی (`IRX_MFA_KEY`) هنوز تنظیم و تأیید نشده‌اند. اگر رکورد موجود `USR-OWNER` در Production فاقد MFA باشد، Bootstrap مسیر «رکورد موجود» آن را تغییر نمی‌دهد و Preflight `owner_mfa_missing` را گزارش می‌کند. هیچ MFA واقعی منتقل/بازنشانی نشده است.
- **شواهد و محل:** `server/accounts.js` (`ownerMfaPolicy`، `seedOwner`، `recoverOwner`، `ownerAudit`)؛ `tools/owner-recover.js` (`preflight`، `--expect-fingerprint`، `--reset-mfa`، `transfer-mfa`)؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` §4؛ ردیف‌های ۸۰/۲۵۳/۲۵۴ در `docs/IRX-REMAINING-CLOSURE-MAP.md`.
- **commit/نسخه:** `23f0b19` / `edffc95`.
- **علت ریشه‌ای:** مقادیر Key Card واقعی تنظیم/تأیید نشده‌اند؛ Preflight واقعی اجرا نشده است.
- **اثر واقعی:** ورود مالک با دومرحله‌ای/بازیابی امن در Production قابل اتکا نیست؛ در صورت نیاز به Recovery، پیش‌نیازها تأیید نشده‌اند.
- **شدت/اولویت:** P1
- **وضعیت:** `CONFIRMED BLOCKER` + `OWNER REQUIRED`
- **سطح شاهد:** Code Inspected + Test Verified (unit/PG disposable) + Owner Required
- **راه‌حل/اقدام:** مالک `OWNER_MFA_SECRET` و `IRX_MFA_KEY` معتبر را در Key Card محیط هدف قرار دهد؛ سپس Preflight خواندنی اجرا و وضعیت `owner_mfa_missing`/`vault` گزارش شود. انتقال یا Recovery واقعی فقط با مجوز جداگانه.
- **مسئول:** مالک (Key Card/تصمیم)؛ برنامه‌نویس (اجرای کنترل‌شده پس از مجوز).
- **نیاز به تصمیم مالک:** بله — تنظیم Key Card و در صورت لزوم مجوز جداگانه برای Recovery/Transfer (OWN-03).
- **تست/معیار پذیرش:** Preflight با `owner.hasMfa: true`، `mfaReadable: true`، `vault.keyValid: true` و `blockers: []`؛ عدم تغییر رکورد بدون مجوز.
- **شواهد نهایی رفع:** در انتظار Key Card/Preflight/تصمیم.

### MCB-04 — اثبات نشدن Backup/Restore واقعی و نبود مسیر بازیابی عملیاتی تأییدشده

- **دامنه:** عملیات/بازیابی/تداوم
- **شرح:** کد Backup/Restore و تست‌های PG روی دیتابیس disposable در CI سبز است، اما برای دادهٔ واقعی: `BACKUP_SIGNING_KEY` واقعی تنظیم/تأیید نشده، دیتابیس Dev جداگانهٔ تأییدشده برای Restore مشخص نیست، Backup امضاشدهٔ واقعی تهیه نشده و آزمون شش‌گانهٔ Restore/بازگردانی روی دادهٔ واقعی یا کپی تأییدشده اجرا نشده است. PITR/کپی خارج از میزبان/Backup زمان‌بندی‌شده نیز وجود ندارد.
- **شواهد و محل:** `server/backup.js` و `docs/BACKUP-ARCHITECTURE.md`/`docs/DISASTER-RECOVERY-RUNBOOK.md`؛ `tools/backup-pg-test.js` (CI disposable)؛ موانع قدیمی D3-08/D3-15/D3-16، OA-2/OA-3؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` §5.
- **commit/نسخه:** HEAD `edffc95`؛ شواهد Backup در CI جاری.
- **علت ریشه‌ای:** کلید امضا و دیتابیس Dev/مجوز عملیاتی از سوی مالک تأمین/تأیید نشده‌اند.
- **اثر واقعی:** در صورت خرابی داده یا خطای عملیاتی، بازیابی Production به‌صورت اثبات‌شده در دسترس نیست.
- **شدت/اولویت:** P1
- **وضعیت:** `CONFIRMED BLOCKER` + `OWNER REQUIRED` + `OPERATIONAL GAP`
- **سطح شاهد:** Code Inspected + Test Verified روی disposable + Owner Required
- **راه‌حل/اقدام:** تأیید `BACKUP_SIGNING_KEY` و یک دیتابیس Dev جداگانه (بدون هزینه/با تأیید سیاست صفر هزینه)؛ گرفتن Backup امضاشده و اجرای Restore/آزمون شش‌گانه روی Dev؛ ثبت گزارش بدون Secret. هیچ Restore روی Production واقعی بدون مجوز.
- **مسئول:** مالک/اپراتور (کلید و دیتابیس)؛ برنامه‌نویس (آزمون و گزارش پس از مجوز).
- **نیاز به تصمیم مالک:** بله — تأمین/تأیید Key Card و DB جداگانه و مجوز آزمون بازیابی (OWN-04).
- **تست/معیار پذیرش:** Backup امضاشده معتبر و Restore موفق روی دیتابیس جداگانهٔ تأییدشده با شاهد ثبت‌شده؛ Production دست‌نخورده.
- **شواهد نهایی رفع:** در انتظار مجوز/کلید/دیتابیس.

### MCB-05 — Production بدون `DATABASE_URL` هنوز با دادهٔ نمونه در حافظه پاسخ می‌دهد

- **دامنه:** عملیات/یکپارچگی داده/اعتماد
- **شرح:** مسیر «دیتابیس غیرقابل‌دسترس در Production» Fail-Closed شده و پروسه متوقف می‌شود؛ اما اگر `IRX_ENV=production` باشد و `DATABASE_URL` اصلاً تنظیم نشده باشد، `store.init()` فقط هشدار می‌دهد و سند نمونه را در memory نگه می‌دارد؛ `/api/health` با 503 و dependency database پاسخ می‌دهد و نوشتن‌ها 503 می‌شوند، ولی خواندن‌های مالک/عمومی می‌توانند دادهٔ نمونه (seed) را به‌جای دادهٔ واقعی ببینند (`productionNoDbTest` این رفتار را تأیید می‌کند).
- **شواهد و محل:** `server/store.js` حدود `if (!url && env.production)` (هشدار و ادامه)؛ `tools/http-test.js` تابع `productionNoDbTest` (CI سبز)؛ در `IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` ردیف D3-17 فقط مسیر «unreachable» بسته شده و این شاخه باقی است.
- **commit/نسخه:** HEAD `edffc95`؛ رفتار در CI جاری تست می‌شود.
- **علت ریشه‌ای:** شاخهٔ `!url && env.production` در `server/store.js` به‌جای Fail-Closed، حالت memory با سند seed را مجاز می‌داند.
- **اثر واقعی:** روی میزبان Production با پیکربندی ناقص، دادهٔ نمونه می‌تواند به‌اشتباه دیده شود؛ ریسک اعتماد و تصمیم تجاری، هرچند نوشتن ممنوع و Health 503 است.
- **شدت/اولویت:** P1 (یا P2 بسته به تصمیم مالک؛ در این Baseline P1 برای جلوگیری از اعتماد به دادهٔ نمونه)
- **وضعیت:** `CONFIRMED OPERATIONAL GAP` — قابل رفع فنی، بدون نیاز به تصمیم تجاری
- **سطح شاهد:** Code Inspected + Test Verified (CI)
- **راه‌حل پیشنهادی:** در Production نبود `DATABASE_URL` را نیز Fail-Closed کنید (مثلاً `store.init()` خطا بدهد/پروسه بالا نیاید، یا مسیر خواندن عمومی/مالک فقط با برچسب صریح نمونه و بدون ادعای دادهٔ واقعی باشد)؛ تست `productionNoDbTest` و مستندات مطابق تصمیم به‌روزرسانی شود. **در فاز ۰ اجرا نشد؛ فقط ثبت شد.**
- **مسئول:** برنامه‌نویس (فنی)؛ تصمیم مالک فقط اگر بخواهد حالت read-only نمونه در Production را حفظ کند.
- **نیاز به تصمیم مالک:** نه برای رفع فنی Fail-Closed (تصمیم پیش‌فرض: توقف/خطای Production بدون DB)؛ اگر مالک رفتار دیگری بخواهد، تصمیم لازم است.
- **تست/معیار پذیرش:** با `IRX_ENV=production` و `DATABASE_URL=""` پروسه یا خطای روشن Fail-Closed بدهد و هیچ دادهٔ نمونه‌ای به‌عنوان دادهٔ واقعی سرو نشود؛ تست Regression اضافه شود.
- **شواهد نهایی رفع:** در انتظار فاز ۳.

> **وضعیت در مجوز محدود فنی (MCB-05 اول):** کد Fail-Closed در `server/store.js` (production بدون `DATABASE_URL`، با مقدار نامعتبر، یا همراه `DATABASE_URL_DEV` در start-up خطا می‌دهد و سرو نمی‌کند) و تست‌ها در `tools/http-test.js` (`productionNoDbTest`، `productionInvalidUrlTest`، `productionCutTest`) و `tools/store-test.js` نوشته شد. بررسی دو محدودیت: تناقض `production + DATABASE_URL_DEV` اکنون Fail-Closed است؛ Seed دیتابیس خالی و قابل‌دسترس در Production بدون تغییر ماند (Seed اولیهٔ عمدی در DB واقعی، نه Fallback حافظه؛ تصمیم مالک). اجرای واقعی تست‌ها/CI در این چت ممکن نشد (بدون Shell و بدون مجوز commit/push)؛ تا اجرای CI «Test/CI Verified» اعلام نمی‌شود.

### MCB-06 — آمادگی حقوقی و انطباق: شرایط/حریم خصوصی، تحریم، کنترل صادرات، KYC/AML و تسویهٔ برون‌مرزی

- **دامنه:** حقوقی/انطباق/تجاری
- **شرح:** برنامه‌نویس نمی‌تواند تصمیم حقوقی بگیرد. در کد فعلی: سند Things/شرایط استفاده و Privacy/DPA و سابقهٔ پذیرش وجود ندارد (فقط جملهٔ محدود در صفحهٔ اصلی دربارهٔ «What we do not promise» دیده شد)؛ غربالگری تحریم‌ها یک رجیستری دستی از منبع نام‌برده توسط مالک است و خود کد تصریح می‌کند `not a legal clearance`؛ منبع رسمی/به‌روزرسانی تحریم‌ها متصل نیست؛ کنترل صادرات/dual-use، KYC/AML و بازبینی حقوقی پرداخت/تسویهٔ برون‌مرزی (از جمله ایران/ارز/طرف‌های مجاز) وجود ندارد.
- **شواهد و محل:** `server/sanctions.js` (`not a legal clearance`، ثبت دستی)؛ `index.html` خط ۳۰۲ (سلب مسئولیت محدود)؛ `server/index.js` (جست‌وجوی terms/privacy فقط در وضعیت سرویس‌ها/لینک اسناد، نه پیاده‌سازی حقوقی)؛ PDF سند مادر بخش‌های ۱۷/۱۸/۱۹/۲۳ (الزامات ۱۲، ۱۳، ۱۲۷، ۱۸۶، ۱۸۷، ۲۲۷ تا ۲۳۶)؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` ردیف‌های ۴۶، ۲۳۵؛ `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` D12-01..D12-07 (قدیمی اما همچنان نیازمند تأیید).
- **commit/نسخه:** HEAD `edffc95`؛ `server/sanctions.js` و صفحهٔ اصلی در همین شاخه بررسی شد.
- **علت ریشه‌ای:** تصمیم/متن حقوقی، منبع رسمی تحریم و بازبینی حقوقی برون‌مرزی نیازمند مالک/وکیل است؛ نبود آن‌ها را کد نمی‌تواند جبران کند.
- **اثر واقعی:** شروع تجارت واقعی/معرفی طرف خارجی بدون این‌ها ریسک حقوقی و انطباقی دارد؛ کد فعلی صرفاً ابزار ثبت و کنترل داخلی است.
- **شدت/اولویت:** P1
- **وضعیت:** `OWNER REQUIRED` + `CONFIRMED BLOCKER`
- **سطح شاهد:** Code Inspected + Owner Required
- **راه‌حل/اقدام:** تعیین تکلیف شش موضوع حقوقی (شرایط استفاده/حریم خصوصی/DPA، منبع رسمی تحریم، کنترل صادرات، KYC، تسویهٔ ارزی/برون‌مرزی، مسئولیت واسطه) و ثبت متن/منبع/مسئول؛ سپس پیاده‌سازی فنی متن مصوب و فیلدهای شاهد/پذیرش (در فازهای بعدی و فقط پس از تصمیم).
- **مسئول:** مالک/وکیل (تصمیم و متن)؛ برنامه‌نویس (پیاده‌سازی ساختار داده/رکورد پذیرش پس از تأیید).
- **نیاز به تصمیم مالک:** بله — مشاورهٔ حقوقی و انتخاب منبع تحریم/سیاست تسویه (OWN-05/OWN-06).
- **تست/معیار پذیرش:** وجود متن مصوب و نسخه/سابقهٔ پذیرش؛ اتصال/روش ثبت‌شدهٔ غربالگری رسمی یا دستی با مسئول و تاریخ؛ ثبت نتیجه در سابقه؛ تأیید حقوقی مکتوب برای پرداخت/کشورها.
- **شواهد نهایی رفع:** در انتظار تصمیم/متن حقوقی و منبع رسمی.

### MCB-07 — نبود کانال ارتباطی واقعی (ایمیل/SMTP و توکن کانال) و ارسال‌نشدن هیچ پیام واقعی

- **دامنه:** ارتباطات/عملیات/تجربه مشتری
- **شرح:** ماژول ارسال واقعی ایمیل وجود ندارد؛ `SMTP_URL` فقط در فهرست وضعیت به‌عنوان Email (SMTP) دیده می‌شود و هیچ کد SMTP/نادمیلر در `server/` یافت نشد. Telegram ماژول دارد اما توکن تنظیم نشده؛ Outbox روی کانال internal ردیف می‌سازد و پیام واقعی ارسال نشده است. دعوت‌نامه‌ها/اطلاعیه‌ها عملاً دستی منتقل می‌شوند. PDF ارسال ایمیل در ثبت‌نام را الزامی می‌داند.
- **شواهد و محل:** جست‌وجوی `server/` برای `smtp|SMTP|sendMail|mailer` فقط `server/index.js` (وضعیت سرویس) را داد؛ `server/telegram.js` و `server/index.js` relay فقط `telegram.configured()`؛ `tools/stage-b-pg-test.js`/`outbox-test` فقط internal/stand-in؛ PDF بند ۷۵ (ایمیل در ثبت‌نام اجباری) و بندهای ۱۶۸–۱۷۱؛ OA-8؛ D10-01 قدیمی.
- **commit/نسخه:** HEAD `edffc95`.
- **علت ریشه‌ای:** ماژول ارسال ایمیل پیاده نشده و تصمیم مالک دربارهٔ سرویس/کانال و توکن/هزینه گرفته نشده است.
- **اثر واقعی:** IRX نمی‌تواند در فاصلهٔ زمانی دعوت/اطلاعیه/پیام واقعی بفرستد؛ تجربهٔ مشتری و راه‌اندازی عملیاتی محدود به هماهنگی دستی است.
- **شدت/اولویت:** P1/P2 (برای pilot کنترل‌شده قابل مدیریت با internal، برای تجارت واقعی مانع جدی)
- **وضعیت:** `OWNER REQUIRED` + `CONFIRMED FUNCTIONAL/OPERATIONAL GAP`
- **سطح شاهد:** Code Inspected + Owner Required
- **راه‌حل/اقدام:** تصمیم مالک دربارهٔ کانال اول (ایمیل یا Telegram) و سرویس/هزینه؛ سپس پیاده‌سازی Sender/اتصال Outbox و تست بدون ارسال واقعی تا مجوز. برای شروع بدون هزینه: تصمیم دربارهٔ SMTP/سرویس رایگان یا توکن Telegram موجود.
- **مسئول:** مالک (کانال/سرویس/توکن)؛ برنامه‌نویس (پیاده‌سازی و تست پس از تصمیم).
- **نیاز به تصمیم مالک:** بله — OA-8 / OWN-07.
- **تست/معیار پذیرش:** حداقل یک کانال واقعی با ارسال آزمایشی کنترل‌شده و ثبت وضعیت در Outbox؛ ایمیل/کانال در ثبت‌نام/دعوت قابل استفاده.
- **شواهد نهایی رفع:** در انتظار تصمیم و پیاده‌سازی.

### MCB-08 — اجرای Migration واقعی روی دیتابیس هدف و اتکای `owner_id` به ۰۰۵

- **دامنه:** پایگاه داده/عملیات
- **شرح:** Migrationهای ۰۰۱ تا ۰۰۵ در CI disposable اجرا و آزموده شده‌اند، اما اجرای واقعی روی دیتابیس هدف نیازمند مجوز صریح مالک است و وضعیت schema دیتابیس هدف برای این HEAD تأیید نشده است. در کد فعلی `writeOwner` فقط با ستون `owner_id` می‌نویسد؛ اگر ۰۰۵ روی دیتابیس هدف اجرا نشده باشد، نوشتن owner در جدول‌ها انجام نمی‌شود و هرچند مسیرهایی مانند offer از payload پشتیبانی دارند، ریسک از دست رفتن مالکیت در Restart/Scope برای دیگر جدول‌ها باقی است. ردیف ۲۶۱ نقشهٔ بسته‌شدن و D2-05 قدیمی به این وابستگی اشاره دارند.
- **شواهد و محل:** `docs/migrations/001..005`؛ `server/db.js` `writeOwner`/`ownerReady` (`if (!ownerReady || ... ) return`)؛ `server/store.js` snapshot `owner`/`ownerIndexes`؛ `tools/stage-b-pg-test.js` اجرای ۰۰۱–۰۰۵ روی DB تست؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` ردیف ۲۶۱؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` (هیچ Migration واقعی اجرا نشده).
- **commit/نسخه:** HEAD `edffc95`.
- **علت ریشه‌ای:** Migration یک اقدام عملیاتی با مجوز مالک است و دیتابیس هدف هنوز تأیید/بازبینی نشده است.
- **اثر واقعی:** اگر Production روی schema قدیمی بالا بیاید، مالکیت ردیف‌ها و جداسازی حساب‌ها و برخی Readinessها ناقص/False می‌شوند؛ Risk جدی برای حساب‌های scoped.
- **شدت/اولویت:** P1/P2 (وابسته به وضعیت واقعی DB)
- **وضعیت:** `OWNER REQUIRED` + `OPERATIONAL DEPENDENCY` (نه یک نقص کد لزوماً؛ نیازمند تأیید/اجرای Migration با مجوز)
- **سطح شاهد:** Code Inspected + Test Verified روی disposable + Owner Required
- **راه‌حل/اقدام:** پس از تأیید محیط/دیتابیس هدف و Backup، وضعیت schema با گزارش خواندنی (`/api/migration-status` یا Preflight) بررسی و در صورت نیاز ۰۰۱–۰۰۵ با `tools/migrate.js` طبق رویهٔ مالک اجرا شود؛ هیچ Migration واقعی در این فاز اجرا نشد.
- **مسئول:** مالک (مجوز)؛ اپراتور/برنامه‌نویس (اجرای کنترل‌شده پس از تأیید).
- **نیاز به تصمیم مالک:** بله — مجوز و زمان اجرای Migration واقعی (OWN-13).
- **تست/معیار پذیرش:** گزارش Migration روی DB هدف: هر پنج فایل `applied@fingerprint`؛ `owner:true` و `ownerIndexes:5/5` در Health/Readiness؛ Backup قبل از تغییر.
- **شواهد نهایی رفع:** در انتظار مجوز/دیتابیس هدف.

### MCB-09 — نبود `package-lock.json` و نصب بازتولیدناپذیر وابستگی‌ها

- **دامنه:** زنجیرهٔ تأمین/تکرارپذیری/CI
- **شرح:** فایل `package-lock.json` در ریشه وجود ندارد؛ `package.json` فقط `pg` را با نسخهٔ `8.11.3` پین کرده و CI با `npm install --omit=dev` نصب می‌کند نه `npm ci`. بنابراین درخت وابستگی‌های انتقالی بین اجراها/ماشین‌ها قطعی و قفل‌شده نیست. این ردیف ۲۶۳ نقشهٔ بسته‌شدن است.
- **شواهد و محل:** نبود `package-lock.json` (list_files)؛ `package.json`؛ `.github/workflows/ci.yml` خط `npm install --omit=dev --no-audit --no-fund`؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` ردیف ۲۶۳.
- **commit/نسخه:** HEAD `edffc95`.
- **علت ریشه‌ای:** Lockfile ساخته/کامیت نشده و CI از `npm install` استفاده می‌کند.
- **اثر واقعی:** ریسک تغییر ناخواستهٔ نسخه‌های انتقالی و عدم تکرارپذیری Build/امنیت زنجیرهٔ تأمین؛ مانع P2 (نه مسدودکنندهٔ فوری تراکنش).
- **شدت/اولویت:** P2
- **وضعیت:** `CONFIRMED OPERATIONAL GAP` (`FUNCTIONAL GAP`) — قابل رفع فنی
- **سطح شاهد:** Code Inspected (file inventory + CI config)
- **راه‌حل/اقدام:** ساخت `package-lock.json` با Node/npm معتبر و تغییر CI به `npm ci` (یا `npm install --package-lock-only` سپس commit)؛ تست نصب تمیز در CI. در فاز ۳ قابل انجام است؛ در فاز ۰ اجرا نشد.
- **مسئول:** برنامه‌نویس.
- **نیاز به تصمیم مالک:** نه (فنی، بدون هزینه/Secret) مگر سیاست commit/push جداگانه‌ای مقرر شود.
- **تست/معیار پذیرش:** وجود lockfile معتبر؛ CI با `npm ci` سبز؛ نسخه‌های نصب‌شده در Build یکسان.
- **شواهد نهایی رفع:** در انتظار فاز ۳.

> **وضعیت در مجوز محدود فنی (MCB-09 دوم):** MCB-09 شروع نشد و طبق دستور متوقف شد: در این چت Shell/npm وجود ندارد تا `package-lock.json` واقعی ساخته و با `npm ci` اعتبارسنجی شود؛ افزودن دستی lockfile «تولید با ابزار npm» نیست. `ci.yml`، `Dockerfile` و `package.json` دست‌نخورده ماندند تا CI بدون lockfile نشکند. اجرای CI نیز نیازمند commit/push است که در این مجوز داده نشده بود.

### MCB-10 — دو مخزن واگرا (`../irx`) و چند سطح انتشار / تصمیم مالک

- **دامنه:** حاکمیت مخزن/انتشار/پایداری
- **شرح:** `../irx` روی `main` نسخهٔ قدیمی‌تر و کوچک‌تری از پروژه (`server/index.js` کوتاه‌تر، بدون ابزارهای تست) است و `.` روی `stage-b/verify` جلوتر است؛ هر دو به‌عنوان منبع/سطح انتشار بالقوه باقی‌اند (OA-10/D11-07/D11-08). این مورد محافظت‌شده است و بدون مجوز مالک نباید تغییر کند.
- **شواهد و محل:** `git_status` (دو repo)، `git_log`، `docs/IRX-OWNER-ACTION-REGISTER.md` OA-10، `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` D11-07/D11-08، `docs/IRX-HANDOVER.md` (historical).
- **commit/نسخه:** `.` `edffc95`؛ `../irx` `e57fe8a`.
- **علت ریشه‌ای:** دو مخزن به‌صورت موازی نگه داشته شده‌اند و تصمیم archive/تعیین منبع واحد گرفته نشده است.
- **اثر واقعی:** ریسک سردرگمی، انتشار نسخهٔ قدیمی/ضعیف‌تر و چند سطح حفاظت متفاوت؛ مانع P2 برای عملیات/انتشار.
- **شدت/اولویت:** P2
- **وضعیت:** `OWNER REQUIRED` + `RISK`
- **سطح شاهد:** Git/Code Inspected + Owner Required
- **راه‌حل/اقدام:** تصمیم مالک: آرشیو/کنارگذاشتن `../irx` یا تولید آن از مخزن اصلی؛ تعیین یک سطح انتشار مرجع؛ بدون دست‌زدن به `../irx` تا مجوز.
- **مسئول:** مالک (تصمیم)؛ برنامه‌نویس (اجرای همگام‌سازی/آرشیو پس از مجوز).
- **نیاز به تصمیم مالک:** بله — OA-10 / OWN-09.
- **تست/معیار پذیرش:** یک منبع/سطح انتشار واحد مستند و همگام؛ یا آرشیو رسمی `../irx` بدون تغییر ناخواسته.
- **شواهد نهایی رفع:** در انتظار تصمیم مالک.

### MCB-11 — تعارض سیاست پاداش: سقف ترکیبی ۲۵٪ در OD-02/کد در برابر ۳۰٪ در PDF §23

- **دامنه:** مالی/سیاست تجاری/نمایندگان
- **شرح:** سند مادر (صفحهٔ ۱۶، بخش ۲۳ و بند ۱۰۸) سیاست ثبت‌شدهٔ نهایی را «۱۵٪ خریدار + ۱۵٪ تأمین‌کننده = مجموعاً ۳۰٪» می‌داند و سقف ۲۵٪ را «پیشنهاد قبلی/مبنای نهایی نیست» می‌گوید. در مقابل، دفتر تصمیم‌های مالک `OD-02` سقف ترکیبی را **۲۵٪** ثبت کرده و `server/rewards.js` (`combinedBp: 2500`) همان ۲۵٪ را پیاده کرده و تست‌ها/CI بر همان اساس سبزند. این یک تعارض سیاستی حل‌نشده است و برنامه‌نویس نباید خودسرانه تغییر دهد.
- **شواهد و محل:** PDF سند مادر صفحهٔ ۶ (بند ۱۰۸: «مجموع پاداش مصوب ۳۰٪») و صفحهٔ ۱۶ (بخش ۲۳)؛ `docs/IRX-OWNER-DECISIONS.md` OD-02؛ `server/rewards.js` خطوط ۵–۱۲ و `POLICY.combinedBp = 2500`؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` ردیف ۱۰۸.
- **commit/نسخه:** HEAD `edffc95`.
- **علت ریشه‌ای:** تصمیم ثبت‌شده `OD-02` با متن سند مادر/بخش تعیین‌تکلیف مغایر است و مالک بین ۲۵٪ و ۳۰٪ تصمیم نهایی را نگرفته است.
- **اثر واقعی:** پیش از پرداخت واقعی پاداش، مبنای محاسبه می‌تواند با سیاست مورد انتظار مالک متفاوت باشد؛ ریسک مالی/اعتماد نمایندگان.
- **شدت/اولویت:** P2 (و قبل از اولین پرداخت P1)
- **وضعیت:** `OWNER REQUIRED` + `CONFIRMED POLICY CONFLICT`
- **سطح شاهد:** Code Inspected + Document Reviewed + Owner Required
- **راه‌حل/اقدام:** تصمیم صریح مالک: حفظ ۲۵٪ (OD-02 فعلی؛ پیشنهاد فنی تا تصمیم جدید) یا تغییر به ۳۰٪ با به‌روزرسانی OD، کد، تست‌ها و محاسبات؛ تا تصمیم، کد دست‌نخورده بماند.
- **مسئول:** مالک (سیاست)؛ برنامه‌نویس (اجرای تغییر پس از تصمیم).
- **نیاز به تصمیم مالک:** بله — OWN-08.
- **تست/معیار پذیرش:** یک عدد مصوب در OD و PDF/الحاقیه و کد/تست هم‌خوان؛ عدم ابهام در پرداخت واقعی.
- **شواهد نهایی رفع:** در انتظار تصمیم مالک.

### MCB-12 — سیاست/متن حقوقی محرمانگی و شرایط استفاده و پذیرش کاربران (زیرمجموعهٔ MCB-06؛ به‌صورت تصمیم جداگانه ثبت شد)

- **یادداشت:** برای جلوگیری از تکرار، جزئیات در MCB-06 و OWN-05 آمده است؛ ردیف ۴۶ نقشه و D12-01/D1-06 قدیمی همچنان باز است. این مورد تا زمان دریافت متن رسمی مالک/وکیل نباید توسط برنامه‌نویس به‌عنوان سیاست نهایی نوشته شود.

---

## D. ریسک‌های واقعی باقی‌مانده (RISKS / IMPROVEMENTS / NOT CONFIRMED BLOCKER)

| ID | عنوان | دامنه | مشکل/ریسک | شاهد/مرجع | شدت | وضعیت | اقدام پیشنهادی/مالک |
|---|---|---|---|---|---|---|---|
| RISK-01 | بازنویسی پنجرهٔ سند و تعارض نسخهٔ واحد | داده/عملکرد | هر تغییر سند کل پنجرهٔ خوانده‌شده را در یک تراکنش می‌نویسد؛ قفل نسخهٔ واحد است و دو نویسندهٔ هم‌زمان به ۴۰۹/بازخوانی می‌رسند (D3-09). ردیف‌های خارج از پنجره اکنون حفظ می‌شوند (D3-02 رفع شده)، اما بار/تعارض در مقیاس بزرگ تست نشده است. | `server/store.js`/`server/db.js` (`persist`، `dropMissing` با window)؛ `stage-b-pg-test.js` cap fixture؛ D3-09/D11-05 قدیمی | P2 | RISK / KL | بارسنجی روی کپی و تصمیم در صورت نیاز؛ برای pilot فعلی مانع قطعی نیست |
| RISK-02 | خط کمیسیون توسط همان ثبت‌کننده verified می‌شود | کنترل داخلی/درآمد | در `costs.commission` خط کمیسیون با `status:"verified"` و `verifiedBy` همان actor ساخته می‌شود؛ برخلاف سایر خطوط که تأییدکننده باید متفاوت باشد (D8-04 قدیمی). | `server/costs.js` (`commission` حدود ۵۴۶–۵۹۵)؛ D8-04 | P2 | PARTIAL / RISK | تصمیم مالک/کنترل: افزودن تأیید جداگانه یا مستندسازی استثنا؛ فعلاً در کد تغییر نکرده |
| RISK-03 | نبود پایش/هشدار مرکزی و PITR/Backup زمان‌بندی‌شده | عملیات/تداوم | `/api/health` و request-id/خطاهای ساختاریافته وجود دارد (D11-06 بسته)، اما هشدار مرکزی، متریک و Backup زمان‌بندی‌شده/PITR بیرون از CI/کد تعریف نشده است. | `server/index.js` health/request id؛ `docs/GO-LIVE-READINESS.md` (تاریخی)؛ D11-02/D3-16 | P2 | RISK / OPERATIONAL GAP | پس از انتخاب میزبان/دیتابیس واقعی، پایش ساده و Backup زمان‌بندی‌شده تعیین شود؛ هزینه باید با OD-03 هم‌خوان باشد |
| RISK-04 | پوشش مرورگر/دستگاه واقعی محدود است | کیفیت/تجربه | Chrome و Firefox در CI با تلفن/دسکتاپ تست می‌شوند؛ Safari/WebKit و Android واقعی در CI نیستند (۲۲۴/۲۷۹)؛ Firefox فقط ۹۲ بررسی پایه/چیدمان را اجرا می‌کند نه همهٔ سناریوهای Chrome. | `.github/workflows/ci.yml`؛ `tools/browser-test.js`/`firefox-test.js`؛ `docs/IRX-ROUND-126-REPORT.md` §6؛ ردیف‌های ۲۲۴/۲۷۹ | P2/P3 | KNOWN TEST LIMITATION | تست واقعی Safari/Android در دسترس مالک/CI آینده؛ ادعای پوشش کامل ندهیم |
| RISK-05 | ۱۶۱ ردیف از ۳۰۳ «کامل» جدول ۳۲۱ فقط شاهد مستند/سندی دارند | شواهد/پذیرش | طبق گزارش دور ۱۲۶، ۱۶۱ ردیف کامل فقط شاهد مستند/سندی «ر۴۰ §۷» دارند و شاهد اجرایی نام‌برده ندارند؛ نمی‌توان همه را Runtime/Production Verified خواند. | `docs/IRX-ROUND-126-REPORT.md` §5؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` | P2 | PARTIAL EVIDENCE | در فاز ۴/۵ برای مسیرهای اصلی تجاری شاهد اجرایی/آزمون واقعی تکمیل شود؛ موارد پوشش‌داده‌نشده به‌عنوان blocker جدید بدون تست گزارش نشود |
| RISK-06 | `owner_id` و وضعیت schema هدف | داده/Scope | در نبود ستون‌های ۰۰۵ روی دیتابیس هدف، بخشی از مالکیت ردیف‌ها به‌درستی نوشته/بازیابی نمی‌شود (جزئیات MCB-08). تا اجرای Migration تأییدشده، ریسک جداسازی حساب‌ها در محیط هدف باقی است. | `server/db.js` `writeOwner`/`ownerReady`؛ `server/store.js` snapshot؛ D2-05؛ ردیف ۲۶۱ | P1/P2 | RISK (وابسته به MCB-08) | تأیید schema پیش از pilot؛ Migration با مجوز |
| RISK-07 | خطای Audit در Recovery پس از تغییر رکورد، Rollback کامل نیست | عملیات/Decision 02 | اگر ثبت Audit ناموفق باشد، رکورد مالک/Sessionها قبلاً تغییر کرده و خروجی `ok:false / audit_not_recorded` است؛ این در گزارش Decision 02 مستند و تست شده است. | `server/accounts.js` `ownerAudit`/`recoverOwner`؛ `tools/stage-b-pg-test.js` تست Audit failure؛ `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` §4 | P2 | KNOWN LIMIT | اپراتور در صورت استفاده باید وضعیت را بررسی و تصمیم به اجرای مجدد با همان Fingerprint بگیرد؛ تغییر کد در محدوده فعلی ممنوع/لازم نیست |
| RISK-08 | دو بند تازهٔ Roadmap هنوز پیاده نشده‌اند | محصول/UX | صفحهٔ تازهٔ روند دیده‌بان و ذخیرهٔ عکس فوری خلاصهٔ دوره‌ای دو بند pending نقشهٔ کار هستند (۶۱ از ۶۳). این‌ها قابلیت‌های جدید و خارج از ۳۲۱ هستند، نه مانع اصلی تجارت. | Roadmap جاری؛ `docs/IRX-ROUND-126-REPORT.md` §5 | P2/P3 | FUNCTIONAL GAP (deferred) | پس از رفع موانع اصلی و با مجوز توسعهٔ تازه؛ در این مأموریت فعلاً توسعهٔ جدید شروع نشود |
| RISK-09 | نبود ابزار Retention/Erasure و سیاست حذف داده | حقوقی/عملیاتی | امکان حذف/برون‌بری دادهٔ یک شخص یا سیاست نگه‌داری/پاک‌سازی تعریف نشده است (D3-13/D12-05 قدیمی). | جست‌وجوی کد/گزارش قدیمی؛ `docs/IRX-MASTER-BUSINESS-TECHNICAL-GAP-REGISTER.md` D3-13/D12-05 | P2 | RISK / OWNER POLICY | در کنار مشاورهٔ حقوقی (MCB-06) سیاست Retention/Erasure تصویب و سپس پیاده شود |
| RISK-10 | Commission/پرداخت واقعی و اشتراک‌ها خاموش‌اند | مالی/تجاری | بر اساس OD-01/OD-03 پرداخت/اشتراک/سرویس پولی خاموش است؛ کد دفتر وصول/پاداش/فاکتور وجود دارد اما هیچ پول واقعی جابه‌جا نشده و درگاه پرداخت فعال نیست. | `docs/IRX-OWNER-DECISIONS.md` OD-01/OD-02/OD-03/OD-14؛ `server/payments.js`/`collections.js`؛ `docs/IRX-ROUND-126-REPORT.md` §6 | P2 | DEFERRED BY OWNER POLICY | برای pilot می‌توان وصول را دستی ثبت کرد؛ فعال‌سازی درگاه/اشتراک نیازمند تصمیم جداگانه و بودجه/حقوقی (OWN-11/OWN-14) |

---

## E. موارد قبلاً رفع‌شده و نباید بدون شاهد جدید باز شوند

### E.1 Decision 02 — بسته‌شده در `23f0b19` و `edffc95` (پذیرش مشروط فنی)

| مورد | وضعیت فعلی | شاهد | سطح شاهد |
|---|---|---|---|
| Bootstrap/Recovery مالک بدون MFA معتبر در Production | بسته | `server/accounts.js` + تست‌های `selftest`/`stage-b-pg`؛ CI `161392042405` | Code Inspected + Test Verified |
| `SESSION_SECRET` پایدار/مستقل و گیت Production | بسته | `server/auth.js`، `server/readiness.js`، تست‌های `selftest`/`store-test`/`stage-b-pg` | Code Inspected + Test Verified |
| انتخاب دیتابیس و کنترل `owner-recover` | بسته | `tools/owner-recover.js`، تست‌های PG، Preflight فقط‌خواندنی | Code Inspected + Test Verified |
| Audit مستقیم `owner.recover` و شکست Audit | بسته | `server/db.js` `writeAudit`، `server/accounts.js`، تست SELECT مستقیم و Rename جدول در `stage-b-pg` | Test Verified (PG disposable) |
| Preflight بدون Secret | بسته (آماده اجرای عملیاتی) | `tools/owner-recover.js`؛ تست‌های PG | Code Inspected + Test Verified؛ Runtime/Production Verified نیست |

### E.2 بسته‌شدن یافته‌های قدیمی مهم (تطبیق با کد HEAD فعلی)

| مورد قدیمی | وضعیت تطبیق‌شده | شاهد در HEAD فعلی | سطح شاهد |
|---|---|---|---|
| D13-01: فقط در working tree | بسته در شاخه `stage-b/verify` (commit/push) | Git log/status؛ CI روی `edffc95` | Code/CI Verified |
| D3-17: سقوط کامل به memory در Production | مسیر «DB غیرقابل‌دسترس» بسته؛ شاخهٔ «DATABASE_URL غایب/نامعتبر» اکنون در MCB-05 در کد Fail-Closed شده (در انتظار اجرای CI) | `server/store.js` throw در production؛ `productionCutTest`؛ `productionNoDbTest`؛ `productionInvalidUrlTest` | Code Inspected + Test نوشته‌شده (اجرا در انتظار CI) |
| D3-02: حذف ردیف‌های خارج از پنجره خواندن | بسته برای persistence | `server/db.js` `dropMissing` با window-only prune؛ `stage-b-pg-test.js` fixture ۵۱۰ ردیف/۹ جدول با Restart | Code Inspected + Persistence/Test Verified |
| D3-03: کش‌های process-local بدون invalidation | بسته | `server/costs.js`، `server/reps.js`، `server/services.js` هر بار از DB می‌خوانند | Code Inspected |
| D2-01/D2-02: خواندن باز در blocked/live | بسته/بازبینی‌شده در کد فعلی | `server/index.js` `reads`/`roleOf`؛ `http-test` blocked/production/open | Code Inspected + CI Test |
| D7-01/D7-02/D7-03: نبود Document Center/رسیدگی به سند جعلی | بسته | `server/documents.js`، `server/contracts.js`؛ `costs.verifyLine` سند واقعی همین Deal و آپلودکنندهٔ دیگر را می‌سنجد؛ تست‌های PG/HTTP | Code Inspected + Test/CI |
| D1-02/D4-01..D4-12: خریدار/تأمین‌کننده/مسیر/تطبیق/360 | عمدتاً بسته/پیاده‌شده | `server/parties.js`، `provider`ها، `request.js`، `actions.js`، `matching.js`، `showcase.js`؛ تست‌های HTTP/PG/Browser | Code Inspected + Test/CI |
| D6/D8: وصول، کمیسیون، پاداش، تأیید مالک، فاکتور/چک | پیاده‌شده برای گردش‌های کد/تست؛ پول واقعی جابه‌جا نشده | `server/collections.js`، `rewards.js`، `payments.js`، `invoices.js`، `pnl.js`؛ CI | Code Inspected + Test/CI؛ Real Money NOT RUN |
| D10: صندوق ورودی/تیکت/جلسه ده‌نفره/کانال‌های مجاز | بسته در کد/تست؛ ارسال واقعی کانال باز است (MCB-07) | `server/inbox.js`، `tickets.js`، `meetings.js`، `outbox.js`؛ CI | Code Inspected + Test/CI |
| D9: داشبوردها/موبایل/دوزبانه | بسته در Chrome/Firefox CI؛ Safari/Android باز (RISK-04) | `irx-command.html`؛ `browser-test.js`/`firefox-test.js`؛ `IRX-ROUND-126-REPORT.md` | Browser Verified (Chrome/Firefox) + Test |
| D11-01/D11-06: نبود CI و health dependency | بسته | `.github/workflows/ci.yml`؛ `/api/health` dependency؛ CI سبز | Code/CI Verified |
| D8-02/D13-05: شکاف‌های تست کمیسیون/quote/margin | رفع‌شده در دورهای بعدی/CI سبز؛ بدون شاهد تناقض جدید | `tools/selftest.js`/`http-test.js`؛ CI `161392042405` | Test Verified (بدون بازآزمایی جداگانه در فاز ۰) |
| ۳۲۱ ردیف | ۳۰۳ کامل (۱۶۱ سندمحور)، ۱۵ باقی‌ماندهٔ نقشه + ۳ مالک = ۱۸ غیرکامل | `docs/IRX-ROUND-126-REPORT.md`؛ `docs/IRX-REMAINING-CLOSURE-MAP.md` | Code/Test/Document Reviewed |

> موارد بسته‌شده در این جدول نباید به‌عنوان «کشف جدید» گزارش شوند؛ فقط با شاهد تناقض جدید در HEAD می‌توان آن‌ها را باز کرد.

---

## F. موارد تکراری، گزارش‌های متناقض و تطبیق آن‌ها

| موضوع | گزارش/سند قدیمی | وضعیت/راه‌حل تطبیق | تصمیم این Baseline |
|---|---|---|---|
| وضعیت کلی تحویل | `IRX-FINAL-DELIVERY-ACCEPTANCE-REPORT.md`: **NOT ACCEPTED** (main `5ad591a`، تست اجرا نشده) | با CI سبز فعلی روی `edffc95` تاریخاً منقضی است؛ اما «تست CI ≠ Production Verified» | تاریخی؛ Production Verified نیست |
| آمادگی عملیاتی | `IRX-OPERATIONAL-READINESS-REPORT.md`: **NOT READY**، ۰ operational، نبود خریدار/تأمین‌کننده/سند/وصول/پاداش | بخش زیادی از آن در دورهای ۶۳–۱۲۶ پیاده و تست شد؛ نمی‌توان همان شکاف‌ها را جدید اعلام کرد | تاریخی؛ فقط شکاف‌های باقی‌ماندهٔ MCB/RISK معتبرند |
| Master Gap Register | ۱۲۲ یافته، ۲ P0، مبنای `main`/`5ad591a` dirty | سند تاریخی ممیزی قدیمی؛ P0ها (D13-01 و بخشی از D3-17) رفع شده‌اند؛ برخی ردیف‌ها مثل D3-02/D3-03/D7-03 با کد فعلی بسته‌اند | مرجع تاریخی؛ این Baseline مرجع جاری فاز ۰ است |
| شمارش ۳۲۱ و Roadmap | گزارش‌های قدیمی ۲۲۴/۸۳/۱۲/۳ یا ۳۰۲/۴/۱۲/۳ | دور ۱۲۶ آن را به **۳۰۳/۹/۶/۳** اصلاح کرد؛ Roadmap جداست و **۶۱/۶۳** است | هر دو معتبرند ولی حوزه‌های متفاوت‌اند؛ با هم اشتباه نشوند |
| دو مخزن `./` و `../irx` | `IRX-HANDOVER.md` و D11-07/OA-10 | همچنان واگرا؛ `../irx` محافظت‌شده و تصمیم‌نشده | MCB-10 / OWN-09 |
| `OD-16` «Discovery not started» | دفتر تصمیم ۲۰۲۶-۱۲-۱۶ | بعداً `server/discovery.js` و موتور جست‌وجوی داخلی/کشف پیاده و تست شد (دور ۸۵+)، اما منابع بیرونی طبق دستور Acquisition خاموش‌اند | متن OD-16 تاریخی است؛ پیاده‌سازی جدید ناقض آن نیست، فعال‌سازی بیرونی همچنان تصمیم مالک/خاموش |
| ردیف ۱۰۸ / PDF §23 در برابر OD-02 | PDF: مجموع ۳۰٪ نهایی؛ OD-02/کد: سقف ۲۵٪ | تعارض واقعی حل‌نشده؛ کد `rewards.js` ۲۵٪ را اجرا می‌کند | MCB-11 / OWN-08؛ برنامه‌نویس تغییر نمی‌دهد |
| ردیف‌های ۸۰/۲۵۳/۲۵۴ و OA-6 | «نیازمند `OWNER_MFA_SECRET`» در گزارش‌های قدیمی | Decision 02 امنیت Bootstrap/Recovery را سخت‌تر کرد، اما MFA واقعی/Key Card هنوز تنظیم نشده | MCB-03 / OWN-03؛ نه تکرار کشف جدید، بلکه همان نیاز باقی‌مانده |
| OA-1/OA-4/OA-5 و... | Owner Action Register قدیمی | OA-1 (commit) و برخی گیت‌ها بعداً انجام شده‌اند؛ نباید دوباره پرسیده شوند | فقط تصمیم‌های باز در بخش G |
| `IRX-MASTER-DEVELOPMENT-REGISTER.md` و `GO-LIVE-READINESS.md` | وضعیت R-xx/GO-LIVE قدیمی | پیش از ده‌ها دور بعدی؛ شامل «NOT IMPLEMENTED»های منقضی | تاریخی؛ نقل مستقیم نکنید |
| Decision 02 docs | `docs/IRX-DECISION-02-ACCEPTANCE-HANDOVER.md` uncommitted و قدیمی‌تر از این Baseline نیست | همان تحویل قبلی است؛ در این Baseline با MCB-01..04 تکمیل شد | مرجع عملیاتی Decision 02؛ این Baseline مرجع کل پروژه است |

---

## G. تصمیم‌های لازم مالک (OWNER DECISION REGISTER — تجمیع‌شده)

> تصمیم‌های قبلاً ثبت‌شده (OD-01 تا OD-22) دوباره پرسیده نمی‌شوند؛ فقط تصمیم‌های باز/جدید اینجا تجمیع شده‌اند.

| ID | تصمیم دقیق مورد نیاز | چرا لازم است / مانع | گزینه‌ها و مزایا/ریسک | پیشنهاد فنی/اجرایی | آخرین زمان لازم |
|---|---|---|---|---|---|
| OWN-01 | تأیید `IRX_ENV` و دیتابیس هدف (نام/میزبان/Fingerprint) و مجوز اجرای Preflight فقط‌خواندنی | MCB-01؛ بدون آن هیچ تأیید عملیاتی/Preflight واقعی ممکن نیست | (الف) ابتدا Preview تأییدشده و سپس Production؛ (ب) مستقیماً Production تأییدشده. ریسک: انتخاب اشتباه هدف؛ Fingerprint در Preflight خنثی‌کنندهٔ تغییر ناخواسته است | ابتدا Preview یا محیطی که مالک مطمئن است؛ تأیید کتبی هدف، سپس Preflight خواندنی بدون هیچ Mutation | قبل از هر اقدام عملیاتی |
| OWN-02 | تولید/تنظیم `SESSION_SECRET` واقعی (≥۳۲ کاراکتر، مستقل) در Key Card | MCB-02؛ Readiness/Preflight/ورود Production را مسدود می‌کند | (الف) مقدار تصادفی جدید از دستگاه مالک؛ (ب) مقدار موجود اگر مستقل/بلند باشد. ریسک: نوشتن در چت/فایل یا یکسان با `IRX_MFA_KEY`/رمز | مقدار تصادفی ۳۲+ کاراکتری فقط در Key Card؛ پس از Run/Deploy تأییدشده Preflight | قبل از ورود Production / قبل از Preflight نهایی |
| OWN-03 | تنظیم `OWNER_MFA_SECRET` و `IRX_MFA_KEY` معتبر + تصمیم دربارهٔ نیاز به Recovery/Transfer واقعی | MCB-03؛ MFA/Vault واقعی تأیید نشده؛ رکورد موجود بدون MFA توسط Preflight بلاکر است | (الف) Key Card را تنظیم و Preflight کنید؛ (ب) اگر رکورد موجود MFA ندارد، مجوز جداگانه برای `recover`/`transfer-mfa`. ریسک: انتقال/بازنشانی اشتباه Sessionها/رکورد | ابتدا Key Card و Preflight؛ Transfer/Recovery فقط با مجوز جداگانه و Fingerprint | قبل از ورود ایمن Production / قبل از هر Recovery |
| OWN-04 | تأمین/تأیید `BACKUP_SIGNING_KEY` و دیتابیس Dev جداگانه و مجوز Backup/Restore آزمایشی | MCB-04؛ بازیابی Production اثبات‌شده نیست | (الف) یک دیتابیس رایگان جداگانه (سازگار با OD-03)؛ (ب) دیتابیس موجود اگر جدا بودنش اثبات شود. ریسک: هزینه/داده اشتباه | دیتابیس رایگان جدا + کلید امضا در Key Card؛ Backup امضاشده و Restore/آزمون شش‌گانه روی Dev، بدون دست‌زدن به Production | قبل از pilot تجاری واقعی |
| OWN-05 | مشاورهٔ حقوقی/متن شرایط استفاده، حریم خصوصی/DPA، مسئولیت واسطه و سابقهٔ پذیرش | MCB-06/MCB-12؛ بدون آن ورود واقعی مشتری ریسک حقوقی دارد | (الف) استخدام وکیل/مشاور قبل از pilot؛ (ب) تعویق و عدم انجام تراکنش واقعی. ریسک: مسئولیت شخصی/انطباق | تعیین تکلیف شش سؤال حقوقی (شرایط، حریم خصوصی/DPA، سلب مسئولیت، KYC، کنترل صادرات، تسویهٔ ارزی/ایران) | قبل از اولین تراکنش واقعی |
| OWN-06 | انتخاب/تأیید منبع رسمی تحریم‌ها و روش به‌روزرسانی/غربالگری | MCB-06؛ رجیستری فعلی دستی و «not a legal clearance» است | (الف) منبع رسمی رایگان + غربال دستی مستند؛ (ب) API/سرویس مجاز (هزینه نیازمند تأیید)؛ (ج) فعلاً فقط کنترل دستی با مسئول نام‌برده | گزینهٔ رایگان/رسمی یا روش دستی مستند تا تصمیم بعدی؛ هیچ سرویس پولی بدون مجوز | قبل از اولین معرفی واقعی |
| OWN-07 | انتخاب کانال ارتباطی اول و تأمین سرویس/توکن (ایمیل یا Telegram) | MCB-07؛ ارسال واقعی وجود ندارد؛ ایمیل در PDF اجباری ثبت‌نام است | (الف) ایمیل/SMTP (نیاز به ماژول و سرویس/دامنه)؛ (ب) Telegram (ماژول موجود، فقط Token)؛ (ج) WhatsApp/Instagram (نیاز به توسعه/دسترسی). ریسک هزینه/دسترسی/محدودیت تحریم | انتخاب یک کانال کم‌هزینه/رایگان با تأیید مالک؛ پیاده‌سازی Sender و تست کنترل‌شده بدون ارسال انبوه | قبل از راه‌اندازی pilot واقعی |
| OWN-08 | حل تعارض سقف پاداش: ۲۵٪ (OD-02/کد) یا ۳۰٪ (PDF §23/ردیف ۱۰۸) | MCB-11؛ هر محاسبه/پرداخت واقعی پاداش به این عدد وابسته است | (الف) حفظ ۲۵٪ فعلی (کد/تست بدون تغییر، OD-02 حاکم)؛ (ب) تغییر به ۳۰٪ (به‌روزرسانی OD/کد/تست/متن سند). ریسک: تغییر تعهد مالی/اعتماد نماینده | پیشنهاد فنی: حفظ ۲۵٪ تا تصمیم صریح بعدی چون OD-02 و کد/CI فعلی بر آن‌اند؛ هر تغییر با OD جدید و تست | قبل از اولین پرداخت واقعی/پرداخت پاداش |
| OWN-09 | تعیین تکلیف دو مخزن/سطح انتشار (آرشیو `../irx` یا یک منبع واحد) | MCB-10؛ ریسک انتشار نسخه قدیمی/تکرار حقیقت | (الف) آرشیو `../irx` و منبع واحد `.`؛ (ب) تولید `../irx` از `.`؛ (ج) نگه‌داری هر دو با مستندسازی. ریسک: از دست دادن نسخه قدیمی/ابهام | منبع واحد `stage-b/verify`/`. ` و آرشیو `../irx` بعد از تأیید؛ فعلاً دست‌نخورده | بعد از تأیید pilot/قبل از انتشار عمومی |
| OWN-10 | تأیید هویت بصری/انتخاب کشور/ظاهر کشورها (ردیف‌های ۳۰/۲۱۴/۲۱۵) | P3 UX؛ برای تجارت مسدودکننده نیست | (الف) طرح/تم فعلی؛ (ب) تأیید طرح‌های خاص کشور؛ (ج) تعویق | تعویق تا پس از رفع موانع تجاری؛ ساختار داده/API آماده است | P3 — بعد از blockers اصلی |
| OWN-11 | فعال‌سازی پرداخت/اشتراک/درگاه یا سرویس‌های پولی و خدمات آینده (تهاتر ۱۴۵، مترجم زنده ۱۷۷) | OD-01/03/10؛ فعلاً خاموش؛ هزینه/سرویس جدید نیازمند مجوز است | (الف) خاموش ماندن در pilot و ثبت دستی وصول؛ (ب) فعال‌سازی با تصمیم هزینه/حقوقی. ریسک: هزینه/انطباق | خاموش ماندن در pilot؛ ثبت وصول/پاداش در دفتر؛ فعال‌سازی درگاه/اشتراک پس از تصمیم جداگانه | بعد از pilot/قبل از مقیاس تجاری |
| OWN-12 | تعیین حداقل حاشیهٔ IRX (OA-7) یا «فعلاً بدون حداقل» | P2 سیاست تجاری؛ هر قیمت بالای بهای تمام‌شده فعلاً پذیرفته می‌شود | (الف) عدد درصدی/مبلغ؛ (ب) فعلاً بدون حداقل. ریسک: معاملهٔ کم‌سود | فعلاً بدون حداقل تا تصمیم؛ در صورت تعیین، به تنظیمات/قواعد اضافه شود | P2 قبل از معاملات واقعی عمده |
| OWN-13 | مجوز اجرای Migration واقعی ۰۰۱–۰۰۵ روی دیتابیس هدف | MCB-08؛ Schema/مالکیت ردیف‌ها به آن وابسته است | (الف) بررسی گزارش Migration و اجرای ۰۰۱–۰۰۵ طبق رویه؛ (ب) نگه‌داشتن schema فعلی اگر کامل است. ریسک: DDL روی DB اشتباه | پس از تأیید هدف و Backup: ابتدا گزارش خواندنی، سپس اجرای مجاز با Fingerprint و ثبت شاهد | قبل از شروع دادهٔ واقعی |
| OWN-14 | تأیید نهایی سیاست‌های قبلی مرتبط (OD-02/OD-13/OD-14/OD-15/OD-16/OD-17/OD-18–21) | تطبیق با PDF §23 و گزارش‌ها؛ جلوگیری از بازپرسیدن موارد بسته | بدون تصمیم جدید: ODهای معتبر حفظ می‌شوند؛ فقط تعارض ۲۵/۳۰ و آیتم‌های باز بالا نیاز به پاسخ دارند | فقط OWN-01..13 را پاسخ دهید؛ موارد بسته‌شده دوباره پرسیده نشوند | تدریجی مطابق اولویت |

---

## H. اولویت رفع موانع

| اولویت | موارد | توضیح |
|---|---|---|
| **P0** | هیچ P0 جدیدی در HEAD فعلی تأیید نشد | P0های قدیمی (D13-01 و مسیر DB غیرقابل‌دسترس D3-17) بسته/تجزیه شده‌اند؛ MCB-05 ریسک اعتماد P1 است نه از دست رفتن فوری داده |
| **P1** | MCB-01، MCB-02، MCB-03، MCB-04، MCB-05، MCB-06، MCB-07، MCB-08، MCB-11 | پیش از هر گسترش فعالیت تجاری باید تعیین تکلیف شوند: تأیید هدف/Preflight، Secret/MFA، Backup/Restore، Fail-Closed نبود DB، حقوقی/تحریم، کانال ارتباطی، Migration/Schema، تعارض ۲۵/۳۰ |
| **P2** | MCB-09، MCB-10، RISK-01..RISK-10 | مهم اما مسدودکنندهٔ فوری نیستند؛ بر اساس وابستگی و پس از P1ها انجام شوند |
| **P3** | OWN-10، OWN-11، برخی بهبودها | نباید جای مانع اصلی را بگیرند؛ در این دستور توسعهٔ جدید شروع نشود |

---

## I. برنامه اجرایی واحد مراحل بعد

### گام ۰ — همین فاز (تکمیل‌شده)
- تطبیق سند مادر ۳۲۱ الزام/۲۳ بخش با گزارش‌ها، کد، Git و CI.
- ثبت این Baseline و Register واحد؛ افزودن OD-22 به دفتر تصمیم‌ها.
- هیچ کد/تست/Secret/DB تغییر نکرد.

### گام ۱ — تصمیم‌های مالک (توقف لازم برای بخش عملیاتی)
- ارسال/دریافت پاسخ به OWN-01 تا OWN-08 (حداقل: تأیید محیط/دیتابیس هدف، `SESSION_SECRET`، MFA/Vault، Backup/Dev DB، حقوقی/تحریم، کانال، سقف ۲۵/۳۰).
- تا دریافت مجوز، هیچ عملیات واقعی (Preflight/Backup/Migration/Recovery/MFA/Deploy/Merge/Secret) اجرا نشود.

### گام ۲ — فاز ۲/۳ (موانع فنی مجاز و بدون تصمیم مالک، پس از تأیید همین Baseline)
> **به‌روزرسانی مجوز محدود فنی:** MCB-05 در کد/تست پیاده شد و اجرای CI آن در انتظار commit/push (دادن مجوز نشده) است؛ MCB-09 به‌دلیل نبود npm/Shell برای ساخت lockfile واقعی و نبود مجوز commit/push متوقف شد. جزئیات در بخش‌های MCB-05 و MCB-09.
1. **MCB-05**: Fail-Closed کردن Production بدون `DATABASE_URL` و افزودن/به‌روزرسانی تست regression (`productionNoDbTest`) و مستندات.
2. **MCB-09**: ساخت `package-lock.json` و تغییر CI به `npm ci` در یک تغییر کوچک قابل بازگشت، سپس CI سبز.
3. **MCB-11** فقط پس از تصمیم مالک اجرا شود (تغییر کد/تست متوقف است تا OWN-08).
4. هیچ قابلیت جدید، ماژول تازه، صفحهٔ روند/عکس فوری یا توسعهٔ Decision 02 بدون مجوز انجام نشود.

### گام ۳ — فاز ۴: اعتبارسنجی گردش‌های تجاری چهارگانه
- با دادهٔ آزمایشی/دیتابیس disposable (نه داده یا مشتری واقعی): Domestic، Export، Import/Sourcing و Global Services از ثبت درخواست/پرونده → تأمین/تأمین‌کننده و تطبیق → مذاکره/افشای مرحله‌ای → معامله/قرارداد/سند/حمل → وصول/کمیسیون/پاداش/گزارش؛ جمع‌آوری شاهد اجرایی برای ردیف‌های ۳۲۱ که فقط سندمحورند و رفع شکاف‌های واقعی فنی با معیار پذیرش.
- هیچ تماس واقعی/پرداخت/پیام واقعی بدون مجوز؛ Acquisition و پرداخت/اشتراک طبق دستور خاموش.

### گام ۴ — فاز ۵/۶: عملیات و ارزیابی نهایی
- پس از تصمیم‌ها: اجرای Preflight خواندنی با هدف تأییدشده، ثبت نتیجه؛ در صورت مجوز جداگانه: Backup/Restore روی Dev، Migration مجاز، Recovery/Transfer با Fingerprint.
- تهیهٔ ارزیابی نهایی با سطوح شاهد: Code/Test/CI/Runtime/Persistence/Browser/Owner؛ اعلام یکی از سطوح `NOT READY | ENGINEERING READY | CONTROLLED PILOT READY | COMMERCIAL OPERATION READY` فقط با شواهد کافی.
- **در حال حاضر (پایان فاز ۰) هیچ سطح آمادگی تجاری اعلام نمی‌شود؛ وضعیت «Engineering/Verification در جریان + منتظر تصمیم‌های مالک» است.**

---

## ضمیمه — فهرست سریع ۱۸ ردیف غیرکامل جدول ۳۲۱ (مرجع نقشهٔ دور ۱۲۶)

| ردیف | دسته | خلاصه | تصمیم/مرجع |
|---|---|---|---|
| ۲۲۴، ۲۷۹ | دسترسی/فنی | آزمون واقعی Safari/WebKit و Android | RISK-04 |
| ۲۶۴ | دسترسی/فنی | گواهی/TLS/سرآیندهای استقرار واقعی | MCB-01/MCB-06 |
| ۲۳۵ | دسترسی/فنی/حقوقی | منبع رسمی تحریم‌ها و به‌روزرسانی | MCB-06 / OWN-06 |
| ۲۶۱ | دسترسی/فنی | اجرای Migration واقعی ۰۰۱–۰۰۵ | MCB-08 / OWN-13 |
| ۲۶۳ | دسترسی/فنی | قفل نسخه‌ها (`package-lock`) | MCB-09 |
| ۳۰، ۲۱۴، ۲۱۵ | مالک | هویت بصری/کشور/ظاهر کشورها | OWN-10 |
| ۴۶ | مالک/حقوقی | متن محرمانگی/قراردادی و مصوبه | MCB-06 / OWN-05 |
| ۱۴۵ | مالک/تجاری | تهاتر/تهاتر چندطرفه آینده | OWN-11 |
| ۱۷۷ | مالک/سرویس | مترجم زنده در جلسات | OWN-11 |
| ۸۰، ۲۵۳، ۲۵۴ | مالک/امنیت | MFA/کنترل نشست با Secret واقعی مالک | MCB-03 / OWN-03 |
| ۱، ۹، ۱۰۸ (خارج از ۱۰۱) | مالک | نام/جایگاه تجاری؛ نیاز به ثبت شرکت جدید؛ تعارض سقف ۳۰٪ در برابر ۲۵٪ | OWN-14 / OWN-08 |

*این ضمیمه بخشی از یک Master Baseline واحد است؛ گزارش‌های دورهای قبلی فقط شاهد تاریخ‌اند و برای وضعیت جاری به این سند و شواهد اشاره‌شده در آن مراجعه شود.*
