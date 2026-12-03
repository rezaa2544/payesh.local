# ممیزی ردیف FE-01 — «مهندسی فرانت‌اند» (بخش سوم ویرایش مأموریت)

- تاریخ: ۲۰۲۶-۱۱-۱۰ (آسیا/تهران) · پایه: `git HEAD = 5f8321c7` + تغییرات همین دور + نسخهٔ cut به **۰٫۹٫۱۲۰**
- روش: جدول زیر از روی کد **واقعی** (`client/app.js`, `client/pages.js`, `client/styles.css`, `client/sw.js`, `client/formkit.js`, `client/index.html`, `server/school-registry.js`, `server/validate.js`) و آزمون‌های **اجراشدهٔ همین دور** نوشته شده است؛ ربطی به حافظهٔ قبلی محیط توسعه ندارد.
- کلاس‌ها: `EXISTS & VERIFIED` = کد + آزمون اجراشدهٔ سبز · `PARTIAL` = پیادهٔ ناقص یا بدون آزمون کافی · `MISSING` = نیست · `NOT VERIFIED` = نمی‌توان صادقانه تأیید کرد.
- **صادقانه:** این ممیزی «۱۰۰٪ خواسته‌شده» را اثبات نمی‌کند؛ بندهای ناتمام با صراحت در «بدهی و اقدامات باقی‌مانده» آمده‌اند.

## جدول ممیزی

| # | بند (بخش) | محل فعلی (کد) | نقص قبلی | تغییر انجام‌شده | ریسک باقی‌مانده | تست (نتیجهٔ واقعی) | کلاس |
|---|---|---|---|---|---|---|---|
| ۱ | قفل دکمه پس از اولین کلیک (بخش ۱) | `client/formkit.js` `lockSubmit/runSubmit` + فراخوانی‌های ثبت/پرداخت | هر کلیک جدا اجرا می‌شد (۵ کلیک ⇒ ۵ سفارش) | قفل روی خودِ دکمه + `aria-busy` + `.is-busy`؛ آزادسازی حتماً در `finally` | دکمه‌های غیرفرمی با handler دستی خارج از FormKit ممکن است قفل نشوند | `fe01-frontend` F1 (۵ کلیک ⇒ ۱ اجرا)، F3 ( disabled/aria-busy )، `fe01-offline` O6 (شکست ⇒ آزادسازی + خطا به فراخوان) **همه سبز** | EXISTS & VERIFIED |
| ۲ | debounce جستجو (بخش ۱) | `client/app.js` — `formDebounce` ≈۲۵۰ms (جستجوی فهرست + جستجوی سایدبار) | هر کاراکتر ⇒ رندر/پرس‌وجو | debounce مشترک FormKit (`FormKit.debounce`) با فالبک درون‌خطی | debounce روی ۲۵۰ms توافقی است؛ هیچ عددی از spec الزام نمی‌شد | `fe01-frontend` F4 (۱۰ رویداد `input` ⇒ دقیقاً ۱ رندر) **سبز** | EXISTS & VERIFIED |
| ۳ | کش پایدار نسخه‌دار — دامنهٔ مدرسه (بخش ۱–۲) | `client/app.js` `cacheRead/cacheWrite` (`payesh.cache.*`, `payesh.cache.school`) | کش بدون دامنه خوانده می‌شد (نشت بین مدارس) | `schoolScope()` + `wipeLocalCache()`؛ ناسازگاری مدرسه ⇒ پاک‌سازی + `null` (هرگز دادهٔ مدرسهٔ دیگر) | جداسازی **کاربر-به-کاربر** در یک مدرسهٔ یکسان اعمال نشده (دو نقش، کش مشترک) | `fe01-offline` O2-الف..ه (A→B نشت ندارد؛ پاک روی دیسک؛ بازگشت به A) **سبز** | PARTIAL (دامنهٔ مدرسه ✓؛ per-user ✗) |
| ۳.۱ | `FormKit.createStableCache` (کش پنجره/صفحه) | `client/formkit.js` `createStableCache` (scope، TTL، tag) | — | پیاده + آزمون واحد کامل | **هیچ جای کد محصول از آن استفاده نمی‌کند** (فقط export + تست) — بدهی فنی | `fe01-formkit` FK (۷ مورد روی آن) **سبز** | PARTIAL / NOT VERIFIED در محصول |
| ۴ | اعتبارسنج تایپ‌شده هم‌معنا کلاینت/سرور + Contract Test (بخش ۱) | سرور `server/validate.js`، کلاینت `client/formkit.js` `typed/validateBody` | دو قانون موازی، واگرایی بی‌صدا | یک معناشناسی مشترک (required/type/integer/enum/format/کلید ناشناخته) + آزمون برابری | همهٔ ورودی‌های محصول از این برابری عبور نمی‌کنند (فقط مسیرهای مهاجرت‌کرده) | `fe01-typed-parity` ۳۰/۳۰، `fe01-formkit` FK-14/15 **سبز** | EXISTS & VERIFIED (برای مسیرهای مهاجرت‌کرده) |
| ۴.۱ | idempotency سمت سرور ثبت‌نام + پرداخت (بخش ۱) | `server/school-registry.js` (`idemKeyOf`, نگه‌داری پاسخ موفق ۲۴h) | double-submit ⇒ دو ردیف/دو پرداخت | replay پاسخ موفق با کلید؛ کلید بد ⇒ رد صریح | خطاهای اعتبارسنجی کش نمی‌شوند (عمدی)؛ پس از ۲۴h کلید منقضی | `fe01-idempotency` ID-01..10 (هم‌زمان ⇒ یک ردیف) **سبز** | EXISTS & VERIFIED |
| ۵ | دامنهٔ کاربر/مدرسه روی صف و کش (بخش ۲) | `client/app.js` QUEUE_CAP=۵۰۰۰ (IndexedDB `outbox`) | صفِ نامحدود | سقف صریح؛ پر شدن ⇒ عملیات تازه `false` بدون حذف قبلی | سقف ثابت ۵۰۰۰ (از spec عدد خاصی الزام نشد) | `fe01-offline` O3-الف/ب **سبز** | EXISTS & VERIFIED (سقف) / PARTIAL (user-scope) |
| ۶ | بازیابی از ۴۰۱ بدون تکرار نوشتن غیرایدپوتنت (بخش ۲) | `client/app.js` — `safeRefire` در `api()`: باز-شلیک فقط GET/HEAD/OPTIONS یا POST دارای `idempotency_key`/هدر معادل | نوشتن غیرایدپوتنت پس از تازه‌سازی نشست دوباره شلیک می‌شد | گاردر + تکرارِ فقط-امن؛ خطای ۴۰۱ به فراخوانده می‌رسد (بلعیده نمی‌شود) | نوشتهٔ کاملاً بدون کلید idempotency پس از ۴۰۱ می‌سوزد (آگاهانه؛ تکرارش خطر تکراری شدن دارد) | `fe01-offline` O1-الف..د **سبز** | EXISTS & VERIFIED |
| ۷ | نشانگر «ذخیره‌شده / در انتظار / همگام‌شده» (بخش ۲) | `client/pages.js` `syncStatePillHtml()` + `.d2-syncpill` در `styles.css` (+تم تیره) | نشانگر نبود | سه حالت با `role="status"` و `data-sync-state`، همیشه در پایین سایدبار (وقتی کاربر وارد است) | وضعیت از `S.online/S.offline/S.queue` خوانده می‌شود؛ **منبع حقیقت اتصال/صف است، نه پرس‌وجوی سرور** | `fe01-offline` O5-الف/ب/پ (سه حالت قابل تشخیص) **سبز** | EXISTS & VERIFIED (نمایش؛ آزمون رفتاری کاربر ندارد) |
| ۸ | پیام‌های خطای فارسی قابل‌فهم (بخش ۲) | `client/app.js` `friendlyError` + فالبک فارسی این دور | کد انگلیسی خام به کاربر می‌رسید (`totally_unknown_code_xyz`) | هر کد ناشناختهٔ شکل‌کد ⇒ «خطای نامشخص — لطفاً دوباره تلاش کنید»؛ هیچ مسیر O4 کد انگلیسی نشان نمی‌دهد | فهرست کدهای فارسی پوششِ همهٔ کدهای سرور را ندارد (فالبک همه را می‌پوشاند) | `fe01-offline` O4 ×6 + فیکس `friendlyError` **سبز** | EXISTS & VERIFIED |
| ۹ | کارایی خام (boot/health/رندر) (بخش ۲) | آزمون `tests/fe01-metrics.js` (سرور واقعی + seed تازه) | مقدارها اندازه‌گیری نشده بودند | boot=۱۵ درخواست؛ ۱۰ ورودی جستجو ⇒ **۰** درخواست غیرزنده (کانال زندهٔ ۱s مستثنا)؛ health avg **۲٫۲ms** (min ۱٫۵ / max ۴٫۰)؛ ۵ رندر پیاپی **۸۸٫۴ms** | این سطوح روی همین ماشین اندازه‌گیری شده‌اند؛ روی سخت‌افزار ضعیف مدرسه متفاوت است | اجرا شد، لاگ خام: `FE01-METRICS requests_boot=15 requests_search10=0 search_nonlive=0 health_avg_ms=2.2 render5_ms=88.4` + `FE01-METRICS-OK` | EXISTS & VERIFIED (محلی؛ CI NO ) |
| ۱۰ | RTL و زبان فارسی (بخش ۲) | `client/index.html` (`lang="fa" dir="rtl"`) | — | تأیید شد | ترجمهٔ کامل همهٔ رشته‌ها بررسی نشد | `fe01-offline` O7 **سبز** | EXISTS & VERIFIED (شاکله) |
| ۱۱ | بند دقیق بخش دوم، مورد ۱۱ | — | — | متن دقیق بند ۱۱ از Notion بازخوانی نشد؛ **هیچ ادعایی دربارهٔ آن ثبت نمی‌شود** | — | — | NOT VERIFIED |
| ۱۲ | پاک‌سازی کش هنگام «قفل دستگاه»/خروج (بخش ۲) | `lockApp` کش را پاک نمی‌کند؛ `wipeLocalCache` فقط روی تغییر دامنه مدرسه | کش مدرسهٔ قبلی روی دستگاهی که کاربر عوض می‌شود می‌ماند | — | نشت بالقوه بین کاربران یک دستگاه | — | MISSING |
| ۱۳ | Contract Test رسمی به‌عنوان گیت CI | `tests/fe01-typed-parity.js` + ثبت در `tests/run.js` (ردیف FE-01) | — | `run.js` حالا fe01-offline و fe01-metrics را هم spawn می‌کند | `npm test` کامل محلی قابل اجرا نبود (RAM≈۱٫۹GB)؛ دروازهٔ کامل روی CI | `run.js -- node --check tests/run.js` ✓؛ خودِ `npm test` اجرا نشد | PARTIAL (ثبت شد؛ اجرا CI) |

## نتیجهٔ آزمون‌های محلی (اجراشده، ۲۰۲۶-۱۱-۱۰)

| آزمون | نتیجه |
|---|---|
| `node tests/fe01-formkit.js` | ✅ FE01-FORMKIT-OK · checks=15 |
| `node tests/fe01-typed-parity.js` | ✅ FE01-TYPED-PARITY-OK · cases=30 |
| `node --experimental-sqlite tests/fe01-idempotency.js` | ✅ FE01-IDEMPOTENCY-OK · checks=10 |
| `node --experimental-sqlite tests/fe01-frontend.js` | ✅ FE01-FRONTEND-OK · checks=6 |
| `node tests/fe01-offline.js` | ✅ FE01-OFFLINE-OK · checks=24 |
| `node --experimental-sqlite tests/fe01-metrics.js` | ✅ FE01-METRICS-OK (boot=15، search10=0، health avg=2.2ms، render5=88.4ms) |
| `node tests/web-client-scripts-170.js` | ✅ WEB-CLIENT-SCRIPTS-OK · 21 |
| `node --experimental-sqlite tests/school-register-228.js` | ✅ REGISTER-228-OK · checks=5 |
| `node tests/schools-145.js` | ✅ SCHOOLS-145-OK · checks=13 |
| `npm run test:ui` | ✅ همهٔ ۲۴ مسیر × نقش‌ها رندر شدند |
| `npm test` کامل | ❌ محلی اجرا نشد (OOM/RAM)؛ ردیف FE-01 در `tests/run.js` ثبت شد تا CI اجرا کند |

## NOT VERIFIED (صداقت)
- تحلیل/بیلد Flutter (`payesh_ui`, `payesh_app`, `payesh_owner`) — فلاتر در این محیط در دسترس نیست؛ فقط در CI.
- `npm test` کامل روی این ماشین (SIGKILL/OOM).
- بند ۱۱ بخش دوم spec (بازخوانی نشد).
- عملکرد بسته‌های انتشاری (zip/tar.gz) روی ویندوز/اندروید واقعی — فقط ساخته شدند.
- CI برای این SHA تا لحظهٔ نوشتن این سند — پس از push بررسی و جداگانه گزارش می‌شود.

## بدهی و اقدامات باقی‌مانده (به‌ترتیب)
1. جداسازی per-user کش در یک مدرسه (scope = school|user) — کوچک، فوری.
2. `lockApp`/خروج ⇒ `wipeLocalCache()` — یک خط، اما نیازمند تأیید مالک (پاک‌سازی دادهٔ آفلاین).
3. استفادهٔ واقعی از `createStableCache` در مسیر کش (یا حذف آن).
4. تأیید CI سبز برای این SHA + ثبت شاهد در Notion (نیازمند دروازهٔ شواهد CI).
5. بازخوانی بندهای امن بخش دوم spec و تطبیق دقیق با جدول.

## نسخه/مانیفست (cut این دور)
`package.json`=۰٫۹٫۱۲۰ · `client/app.js` `CLIENT_VERSION=0.9.120` · `client/sw.js` `payesh-app-v15` · `releases/manifest.json`+`releases/history/0.9.120.json` بازساخت (build-release.mjs) · `RELEASE_NOTES.json` + WHATS_NEW/OWNER_WHATS_NEW/`whats_new_data.dart` هم‌تراز (gen-whats-new-179.mjs).
