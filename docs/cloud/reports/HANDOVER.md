# HANDOVER — نقطهٔ شروع نشست بعدی

> این فایل **در جای خود بازنویسی می‌شود** و فقط «آنچه الان درست است» را می‌گوید، نه تاریخچه را.
> زمان نگارش: 2026-12-08T07:20Z · پایه: `ca9907b02cea635737b0326777b144b39783e3eb` (= origin/main).
>
> **به‌روزرسانی ۲۰۲۶-۱۲-۰۸ (نشست پایلوت):** شاخهٔ محلی `pilot/hardening` (سرِ `b43425f5`، ۷ کامیت روی مبنا `2b6931f7`) — دستور جامع پایلوت اجرا شد: پنل مالک (صداقت SecretBoxAuthenticationError + بازیابی با کلید پیشین)، قرارداد صف/رسید صندوقچه + قرارداد UID (`uid_payload_mismatch`)، قفل اجاره‌ای نویسندهٔ یکتا با اقتصاد ردیف ۱۹۸، اصلاح SHA256SUMS کانال continuous با آزمون ایستا و ۵ جهش. مجموعه کامل: ۲۰۸/۷ (= پایه؛ صفر رگرسیون). هفت شکست محلی ریشه‌یابی شد — همه وابسته به محیط ویندوز؛ CI لینوکس همان SHA سبز. کوت B2 = BLOCKED (کلید مالک لازم). **هیچ‌چیز منتشر نشد؛ merge/push = تصمیم مالک.** گزارش کامل: `docs/cloud/reports/PILOT-READINESS-REPORT.fa.md` + شواهد خام در `docs/cloud/reports/evidence/pilot-outbox-lease-evidence.txt`.

## الان کجاست
- **انتشار ۱.۳.۱۱ روی همهٔ پلتفرم‌ها کامل و راستی‌آزمایی‌شده است (۲۰۲۶-۱۲-۰۸ ۱۵:۳۰Z).** main = `228c0a7b` (merge PR 246 از `release/1.3.11` با --admin پس از سبزی ۲۶/۲۶ چک). هر کانال زنده همان SHA را نشان می‌دهد: `native-continuous` (بیلد ۱۰۴۵۶)، `owner-continuous` (۱۰۴۵۶)، `win32-continuous` (۱۰۲۷۴)، وب `app.payeshschool.ir/version.json` (۱۰۲۷۴)، آرشیو تغییرناپذیر `v1.3.11` (source.json.sha = همین HEAD). **SHA256SUMS کانال continuous حالا با فایل‌های واقعی می‌خواند** (بازخوانی زنده: MATCH) — نقص گزارش بازبینی مستقل بسته شد. شواهد زنده: `docs/cloud/reports/evidence/release-1.3.11-live.txt` (SHA256 `055acea1…`).
- **محتوای ۱.۳.۱۱ = پایلوت سخت‌سازی:** صداقت پنل مالک روی چرخش Secret + دکمهٔ «بازیابی با کلید پیشین»؛ قرارداد صف/رسید صندوقچه (نام یکتا، قرنطینه، fail-closed) + قرارداد UID (`uid_payload_mismatch` — فقط محتوای دامنه، بدون فرادادهٔ ناپایدار at/id)؛ قفل اجاره‌ای نویسندهٔ یکتا (`server/leader.js`، اقتصاد ردیف ۱۹۸)؛ اصلاح SHA256SUMS با آزمون ایستا و ۵ جهش. گزارش: `PILOT-READINESS-REPORT.fa.md`.
- **نکتهٔ قرارداد UID (درس انتشار):** اثرانگشت فقط محتوای دامنه است؛ `at` مُهر ساخت کلاینت است و ارسال دوبارهٔ صف آفلاین باید duplicate بگیرد (آزمون Dart ردیف ۷۱ + آزمون S7). دو گیت انتشار هم رفع شد: `FieldBox` برای فیلد دیالوگ (گارد ۱۸۴) و dart format دو فایل پایلوت (گارد ۶۹).
- **سه شاخهٔ قدیمی پوش شد ولی merge نشدند:** `feat/free-infra-actions-render` (انشعاب ۱۱-۱۲)، `feat/payesh-status-worker` (۱۱-۲۷)، `feat/helper-dp-205-211` (۱۱-۲۸) — همه از دورهٔ ۰٫۹٫۷۴/۷۵ قبل از خط ۱٫x؛ ادغامشان نسخه‌ها را واژگون می‌کند و ریسک رگرسیون دارد؛ به‌عنوان آرشیو روی remote ماندند. اگر قابلیت‌هایشان (ردیف‌های ۲۰۴-۲۱۱) هنوز لازم است، پورت جداگانه لازم است.
- **باز:** کوت B2 هنوز BLOCKED (کلید پیوست‌شدهٔ مالک = کلید بازیابی بود، نه B2)؛ توکن GitHub که در گفت‌وگو لو رفت باید باطل شود؛ Notion این نشست به‌روز نشد (در دسترس نبود) — وضعیت زندهٔ کانال‌ها در همین فایل است.
- **انتشار ۱.۳.۱۰ (تاریخچهٔ بلافاصل):** main = `ca9907b0`؛ PRهای ۲۳۴/۲۴۳/۲۴۴ با `--admin` پس از سبزی کامل CI.
- **رفع‌های ریشه‌ای نشست ۱.۳.۱۰:** lint در `s3_client.dart`؛ نقض D-36 در `system_screen.dart`؛ صداقت پنل مالک `_UnreadableRemote`؛ ۲۲/۲۲ آزمون local_platform.
- **گشودن گیت‌های انتشار:** مانیفست v1.3.9 تغییرناپذیر بود ⇒ نسخه چرخید به ۱.۳.۱۰ (`package.json`، دو pubspec، `appVersionBase`/`ownerVersionBase`، `RELEASE_NOTES.json` + بازتولید whats-new در Dart/وب، مانیفست/تاربال/zip/widows.json). شکست گذرای web-app-publish (بازخوانی فوری پیش از توزیع CDN) با rerun سبز شد؛ شکست گذرای Gradle (۴۲۹ Maven) با rerun سبز شد.

## شاهد (اجراشده و دیده‌شده)
| فرمان | نتیجه |
|---|---|
| `Invoke-RestMethod https://app.payeshschool.ir/version.json` | `{version:1.3.10, build:10267, commit:ca9907b0…}` |
| `gh release download {native,owner,win32}-continuous -p *-status.json` | هر سه: `version=1.3.10 commit=ca9907b0…` (ران ۴۴۹/۴۴۹/۲۶۷) |
| ردّ قابلیت (بند ۶ قانون انتشار) | رشته‌های خطای تازهٔ دادهٔ خراب در `libapp.so` هر ۳ ABI اندروید و در `data/app.so` بستهٔ ویندوزی ران ۴۴۹ یافت شد (UTF-16LE) |
| `gh release view v1.3.10` | بایگانی با ۶ asset، source.json.sha = HEAD |
| Actions main | native-client، win32-edition، devops-assurance، data-service-publish، web-app-publish، win32-publish، school/owner-native-publish، downloads-page — همه success |
| `dart analyze` (owner) | No issues found |
| `dart test test/local_platform_test.dart` (owner) | ۲۲/۲۲ |
| `node tools/devops/test-cloud-package.mjs` محلی | CLOUD-PACKAGE-ACCEPTANCE-OK |
| `tests/installables-125.js` · `whats-new-179.js` · `release-build-stability.cjs` | OK · ۸/۸ · checks=5 |

نامطمئن/اجرانشده: به‌روزرسانی Notion (دسترسی در این نشست نبود)؛ ۴ شکست محلیِ محیط‌وابستهٔ owner (backup zip-restore، DevFileSecureStore، owner_update فرایند، resilience TLS واقعی) — پیش از تغییرات هم بودند و با stash راستی‌آزمایی شد.

## کارهای باقی‌مانده (به ترتیب)
1. Notion: ردیف‌های مرتبط با مهاجرت صندوقچه و صداقت پنل مالک → Review/دستهٔ تمام با همین شاهدها.
2. تصمیم مالک: نهایی‌کردن ارائه‌دهندهٔ صندوقچه (بک‌بلیز B2 آماده است؛ هیچ پرداختی نشده، کلیدها فقط سمت سرور، کشف همچنان از payeshschool.ir).
3. اگر مالک خواست: بازبینی ۴ شکست محیط‌وابستهٔ محلی owner (نیازمند محیط واقعی ویندوز/TLS).

## چیزها کجا هستند
- مخزن: `main` فقط. گزارش‌های این نشست: `docs/cloud/reports/evidence/` (آرشیو) و گزارش‌های قبلی دست‌نخورده.
- شاخه‌های ادغام‌شده: `agent/monitor-native-candidate`، `ops/arvan-discovery-cleanup`، `release/1.3.10` — همه در remote.
- رازها: فقط نام محل — GitHub Secrets و فایل‌های محلی مالک. هیچ مقداری در این فایل نیست.
- پردازهٔ در حال اجرا: هیچ.

## اقدام بعدی
`git fetch && git log -1 origin/main` و بررسیActions همان SHA؛ سپس صف Notion.
