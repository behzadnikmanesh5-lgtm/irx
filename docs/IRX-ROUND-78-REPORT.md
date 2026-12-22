# IRX — گزارش دور ۷۸: صندوق ورودی واحد و کانال‌های مجاز (ردیف‌های ۱۶۸ و ۱۶۹)

این سند شاهد کار دور ۷۸ است. هر ادعا با برچسب **Code**، **Run**، **CI**، **Postgres**، **Restart** یا **Browser** همراه است.

## ۱. انتخاب و شکاف

- ردیف **۱۶۸** (مرکز ارتباطات و پاسخ‌گویی مرکزی): تیکت‌ها، پیام‌ها و مذاکره‌ها در سه صفحه جدا بودند و صندوق ورودی واحد حسابی نبود.
- ردیف **۱۶۹** (ارتباط در چارچوب کانال‌های مجاز): ارسال پیام و اعلان هر کانالی را می‌پذیرفت و فهرست کانال‌های مجاز را بررسی نمی‌کرد.

## ۲. پیاده‌سازی (Code)

- `server/inbox.js` (جدید، ۱۴۷ سطر): `CHANNELS = outbox.CHANNELS`؛ `STATUSES = ["open", "answered", "closed", "unread", "read", "held"]`؛ `read(input)` کانال و وضعیت را می‌سنجد (بیرون فهرست ۴۰۰ با نام فهرست‌ها)؛ ردیف تیکت (`kind: "ticket"`، کانال از رکورد و بی‌کانال `internal`، وضعیت `open/answered/closed`)، ردیف پیام (`kind: "message"`، کانال از پیام ← ردیف صندوق خروجی همان `messageId` ← `internal`، وضعیت `held` وقتی `held` است وگرنه `read`/`unread`)، ردیف مذاکره (`kind: "negotiation"`، کانال از آخرین رویداد و بی‌آن `internal`، وضعیت `open/closed`)؛ فیلتر کانال/وضعیت و هر دو با هم؛ مرتب‌سازی `at` نزولی؛ شمارش `{total, tickets, messages, negotiations}`؛ پاسخ `{ok:true, storage, channels, statuses, filters, counts, items}`.
- `server/outbox.js`: فهرست مجاز `CHANNELS = ["email", "telegram", "instagram", "whatsapp", "internal"]`؛ `server/negotiations.js` و `server/inbox.js` همان را از `outbox.CHANNELS` می‌خوانند.
- `server/store.js`: `inboxRead({who, channel, status})` — `tickets.list({who})`، `scope.visible(who, "messages", doc.messages)`، `negotiations.read({who})`، سپس `inbox.read` با `outbox`، فیلترها و `storage: mode`؛ صادر شد (`inboxRead`)؛ `incoming()` پیام تلگرام را با `channel:"telegram"` می‌سازد و `send` بی‌کانال همان `telegram` را نگه می‌دارد تا رفتار پیشین `outbox.queue` دست‌نخورده بماند.
- `server/actions.js`: `alert-create` کانال را پیش از نوشتن می‌سنجد (`fail("the channel is one of: ...")`)، روی رکورد می‌نویسد و `{ok:true, id, channel}` برمی‌گرداند؛ `message-create` همان سنجش را دارد، کانال را روی پیام می‌نویسد و `after.channel` را در Audit می‌آورد؛ اعلان‌های RFQ و پیوند کاتالوگ `channel:"internal"` گرفتند.
- `server/db.js`: `ALERT_META_PREFIX = "irx:alertmeta:"`؛ نوشتن `{channel}` هر اعلان زیر `irx:alertmeta:<id>` در همان تراکنش با پاک‌شدن کلید کهنه؛ `readAlertMeta` و بازخوانی کانال در `read`.
- `server/rbac.js`: `["GET", "/api/inbox", "message:read"]`.
- `server/index.js`: مسیر `GET /api/inbox` — ۴۰۵، ۴۰۱، `refuses(req, res, "message:read")`، `store.inboxRead({who: personOf(req), channel, status})`، پاسخ `listed.ok ? 200 : (listed.status || 400)`، ۵۰۰ «the inbox could not be read».
- `irx-command.html`: برچسب‌های `inbox`/`inboxLoad` و `ICON.inbox`؛ `VIEWS.inbox` (فرم صافی با `#inboxChannelIn`/`#inboxStatusIn`، دکمهٔ `data-room-act="inbox-load"`، شمارش، جدول، متن‌های خالی دوزبانه)؛ `#msgChannel` در فرم ارسال پیام و کانال در بدن درخواست (پیش‌فرض telegram)؛ ترتیب کانال‌های مذاکره؛ `wireRooms` نمای `inbox` و هندلر `inboxFilterForm`.

## ۳. آزمون‌ها

- **Run (`tools/selftest.js`، ده بررسی تازه):** یک‌سانی فهرست کانال‌ها در صندوق خروجی، مذاکره و صندوق ورودی؛ رد پیام با کانال «fax» بی‌نوشتن؛ پیام «Email» با کانال روی پیام و ردیف صندوق خروجی و Audit؛ پیام بی‌کانال `internal`؛ رد اعلان «pigeon»؛ اعلان «Instagram» با کانال؛ اعلان بی‌کانال `internal`؛ پیوستن ۷ ردیف با ترتیب تازه‌ترین‌اول و کانال/وضعیت درست؛ صافی‌ها (telegram ۲، email ۱، internal ۳، open `TCK-1,NEG-1`، closed `TCK-2,NEG-2`، held `MSG-3`، unread `MSG-1`، whatsapp+open `NEG-1`) و رد ۴۰۰ کانال/وضعیت بیرون فهرست.
- **HTTP (`tools/http-test.js`، هشت بررسی تازه در `stageBTest`):** نیاز به نشست (۴۰۱)؛ رد ۴۰۰ پیام/کنش/اعلان با کانال بیرون فهرست؛ ساخت پیام whatsapp، اعلان instagram، تیکت، درخواست تأمین‌کننده و مذاکره با پیام ایمیل؛ کانال در `/api/state` و ردیف صندوق خروجی؛ پیوستن تیکت/پیام/مذاکره در صندوق B با کانال و وضعیت؛ خالی‌بودن صندوق C و خواندن مالک؛ صافی‌ها و رد ۴۰۰؛ بسته‌شدن تیکت و رفتن آن از صافی open به closed با کانال `internal`.
- **PostgreSQL/Restart (`tools/stage-b-pg-flow-test.js`، چهار بررسی تازه — مجموع ۱۱۳):** رد ۴۰۰ کانال بیرون فهرست پیش از Restart؛ نوشتن تیکت، پیام ایمیل و اعلان اینستاگرام با `meta` (`irx:ticket:<id>`، `irx:alertmeta:<id>` شامل «instagram»، `irx:msgreview:<id>` شامل «email») و پیوستن صندوق پیش از Restart؛ و پس از **Restart واقعی** روی PostgreSQL: پیوستن همان تیکت/پیام/مذاکره با کانال/وضعیت، صافی email، رد ۴۰۰ `fax` و کانال اعلان `instagram` از `/api/state`.
- **Browser (`tools/browser-test.js`، ۴۴۵ — ده بررسی تازه در دو اندازه: ۲ ردیف نمای `inbox` + ۴ بررسی در هر اندازه):** ردیف `inbox` در فهرست نماها؛ مقدارهای `#inboxChannelIn` و `#inboxStatusIn`؛ خواندن صندوق از سرور با ردیف تیکت، بی‌خطا و بی‌سرریز؛ فیلتر telegram که پیام را نگه می‌دارد و email که می‌اندازد (متن «No line matches the filter.»/«هیچ ردیفی»)؛ برگشت صافی به خالی؛ برگشت به فارسی و دیده‌شدن «صندوق ورودی»؛ برگشت به انگلیسی.
- **Firefox:** ۹۲ بررسی سبز (بی‌تغییر).

## ۴. CI

- **Run (Stage A):** `selftest` (ده بررسی تازه)، `store-test`، `http-test` (هشت بررسی تازه) و `stage-a-gap` سبز (exit code ۰).
- **Postgres/Restart:** `stage-b-pg` **۱۷۲**، `backup-pg` **۱۵** و `stage-b-pg-flow` **۱۱۳** (چهار بررسی تازه) سبز.
- **Browser:** `browser-test` **۴۴۵** بررسی سبز در Chrome 159 (تلفن ۴۳۰×۹۳۲ و دسکتاپ 1280×800).
- **Firefox:** `firefox-test` **۹۲** بررسی سبز (Firefox 162 headless).
- **Outbox/Offline:** `outbox-test` ۱۵ و `offline-test` ۱۴ سبز.
- **CI کد:** job `157688678929` (run `51070242832`) روی `58538d1` **success** (1m 57s)؛ artifact `browser-shots` ۲۶ فایل، 3,460,014 بایت، ID `17551639679`، SHA256 `fd201d1cbfcaa55457212c616b0809ba6321e3ad30dd28c135d446a3c1b19db3`.
- **اجراهای سرخ و اصلاح:** اجرای مستندات `f36b877` (job `157697293359`، run `51072752049`) در گام «Stage B browser suite» سرخ شد: «Chrome did not open its debugging port … Failed to connect to the bus: Could not parse server address» — اشکال راه‌اندازی Chrome در محیط runner، نه ادعای آزمون‌ها؛ همهٔ گام‌های پیش از آن (از جمله pg-flow **۱۱۳**) و گام Firefox (**۹۲**) سبز بودند. اجرای بعدی روی `fcca8e6` (job `157699071944`، run `51073272718`) **success** (2m 04s): `stage-b-pg` ۱۷۲، `backup-pg` ۱۵، `stage-b-pg-flow` ۱۱۳، `browser-test` **۴۴۵**، `firefox-test` ۹۲، `outbox-test` ۱۵، `offline-test` ۱۴؛ artifact `browser-shots` ۲۶ فایل 3,460,667 بایت (ID `17552659108`، SHA256 `dcc6ae04b1730d816bea5abbee54203af7e654046719e4a6829a0ba309608a8c`).

## ۵. جدول ۳۲۱

**۲۷۴ کامل (۸۵٫۴٪)، ۳۲ جزئی (۱۰٫۰٪)، ۱۲ نیست (۳٫۷٪)، ۳ مالک (۰٫۹٪)** — جمع ۳۲۱، جمع دقیق ۱۰۰٫۰ و جمع یک‌رقمی گردشده ۱۰۰٫۰. ردیف‌های تغییرکرده در این دور: **۱۶۸ و ۱۶۹** (جزئی ← کامل). نقشهٔ باقی‌مانده‌ها **۴۴ ردیف** (۲۰ مستقل + ۹ وابسته + ۶ دسترسی/فنی + ۹ مالک‌وابسته)؛ S5 از ۱۱ ردیف به ۹ ردیف رسید (S1 تا S4 کامل). ردیف‌های ۸۰/۲۵۳/۲۵۴ فقط با `OWNER_MFA_SECRET`؛ هیچ بند بسته‌شده‌ای باز نشد.

## ۶. آنچه انجام نشد

Merge، Deploy، انتشار Preview، تغییر Secret، مهاجرت واقعی، پیام واقعی و پرداخت انجام نشد؛ Acquisition متوقف است؛ دو فایل untracked و مخزن `../irx` دست‌نخورده‌اند. Safari/WebKit و دستگاه واقعی در این محیط در دسترس نیست؛ Firefox سناریوی صندوق را اجرا نمی‌کند (۹۲ بررسی بی‌تغییر) و پوشش مرورگر صندوق در Chrome است.
