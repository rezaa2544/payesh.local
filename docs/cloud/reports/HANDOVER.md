# HANDOVER — نقطهٔ شروع نشست بعدی

> این فایل **در جای خود بازنویسی می‌شود** و فقط «آنچه الان درست است» را می‌گوید؛ تاریخچهٔ انتشارها پایین، با برچسبِ «تاریخچه»، جدا از وضعیت تأییدشدهٔ امروز نگه داشته شده است.
> زمان نگارش: ۲۰۲۶-۱۲-۰۹ (نشست «انتشار ۱.۳.۱۳ برای همهٔ پلتفرم‌ها») · وضعیتِ زیر با شاهدِ همان روز است.

## الان کجاست (وضعیت تأییدشده)
- **۱.۳.۱۳ روی همهٔ پلتفرم‌ها منتشر و زنده راستی‌آزمایی شد — قانون انتشار برقرار است.** main = `040aa993` (ادغام PR #251 از `release/1.3.13`؛ خودِ مالک PR #250 را مرج کرده بود = `a4cc4d09`). زنجیرهٔ انتشار خودکار CI همه سبز: data-service-publish · native-client → school-native-publish · owner-native-publish · win32-edition → win32-publish · web-app-publish · downloads-page (آخرین اجرای هر کدام success؛ یک downloads-page تکراری با concurrency کنسل شد — طبیعی).
- **وارسی زندهٔ مستقل (کلکتور P0، exit=0):** پنج کانال OK — native-continuous (app-update.json build=10473 + APK hash MATCH + school-native-status) · owner-continuous (build=10473 + APK hash MATCH + owner-native-status) · win32-continuous (**هر ۷ فایل hash MATCH با sums — پوشش win32-status.json اکنون برقرار = بستن زندهٔ P1-3**) · school-server-continuous (data-service + sums) · continuous (manifest ۱۲۳ فایله + cloud.zip + sums). شاهد: `release-1313-live.txt`.
- **وب (Pages):** `version.json` = 1.3.13 با commit کامل `040aa993…` + `web-app-status.json` run=291 — همان نسخه و همان کامیت با بقیهٔ بسترها (بکرنگی ✓).
- **نصب واقعی روی دستگاه مالک انجام شد** (اولین بار پس از ماه‌ها NOT RUN — با دستور صریح مالک): پشتیبان کامل ۴ پوشه با وارسی شمارش (مسیر برگشت: `.install-backup-1313` در Documents\deepseek) → ارتقای درجا بی‌صدای سه نصب‌کننده (exit=0 هر سه): اپ مدرسه 0.2.374→1.3.13 · پنل مالک 1.1.196→1.3.13 · سرویس داده 1.3.0→1.3.13 → هر دو اپ با پنجرهٔ واقعی اجرا و تمیز بسته شدند. شاهد: `install-1313-real.txt`.
- **پروب CAS روی صندوقچهٔ واقعی B2 = BLOCKED (صادقانه):** کلیدهای محلی (`.payesh-arvan\keys.env`) پس از مهاجرت به B2 کهنه‌اند (Access Denied)؛ کلید اپلیکیشن فقط سمت سرور/پنل زنده است. ابزار آماده: `tests/real-cas-probe.cjs` (چرخهٔ ۶ گامی خودپاک‌ساز؛ با کلید واقعی بلافاصله اجرا می‌شود).
- **رفع ریشه‌ای در خط‌لولهٔ انتشار (بازبینی مستقل مدل دوم: بدون P0/P1):** هر سه workflow انتشار (win32/school/owner) حالا SHA256SUMS را **پس از** نوشتن فایل status بازتولید می‌کنند ⇒ sums هر کانال همهٔ دارایی‌هایش را می‌پوشاند و بازخوانیِ `sha256sum -c` کامل است. سه P2 بهداشت ابزار هم بسته شد: پیش‌فرض کهنهٔ SHA/نسخهٔ کلکتور حذف (SHA صریح الزامی، exit 2؛ نسخه از package.json) · windows.json با مسیر tar هم نوشته می‌شود · no-op sync-version حذف شد.
- **شواهد این نشست:** `release-1313-live.txt` · `install-1313-real.txt` · (نشست پیش: `independent-p0-audit.txt`، `app-suite-env-failures.txt`، `fuzz83-prefailure.txt`، `owner-panel-final-directive.txt`).
- **نوشن:** ردیف هارنس پس از این انتشار با شواهد به‌روز شد و به **Done** رفت (برای نخستین بار با پوشش همهٔ کانال‌ها + نصب واقعی).

## شاهد (اجراشده و دیده‌شده — این نشست)
| فرمان | نتیجه |
|---|---|
| `node tools/devops/collect-release-evidence.cjs --sha 040aa993…` | RELEASE-EVIDENCE-OK (exit 0) — ۵ کانال، همهٔ hashها MATCH |
| `Invoke-RestMethod …/version.json` (Pages) | version=1.3.13 · commit=040aa993… |
| `Start-Process payesh-native-setup.exe /VERYSILENT -Wait` | exit=0 → رجیستری 1.3.13 |
| `Start-Process payesh-owner-setup.exe /VERYSILENT -Wait` | exit=0 → رجیستری 1.3.13 |
| `Start-Process payesh-data-service-setup.exe /VERYSILENT -Wait` | exit=0 → رجیستری 1.3.13 |
| اجرای کوتاه payesh_app / payesh_owner | هر دو پنجرهٔ واقعی زنده → بستن تمیز |
| `node tests/real-cas-probe.cjs` | CAS-PROBE-FAILED — Access Denied (کلید محلی کهنه = BLOCKED صادقانه) |
| `node tests/run.js` (درخت ۱.۳.۱۳) | ۲۰۸ موفق · ۷ ناموفق (۷ = محیطی شناخته‌شده) |

## کارهای باقی‌مانده
1. **کلید اپلیکیشن B2** در `.payesh-arvan\keys.env` بچرخد (کلیدهای فعلی = آروانِ بازنشسته) — آن‌وقت `node tests/real-cas-probe.cjs` باید CAS-PROBE-OK بدهد (P0-A روی سرویس واقعی هم اثبات می‌شود).
2. نصب واقعی اندروید/ارتقای درجا روی گوشی (کلید APK در CI امضا و منتشر می‌کند؛ نصب سمت گوشی نیازمند دستگاه = مالک).
3. اجرای زمان‌بندی‌شدهٔ قدیمی (devops-operations/schedule) همچنان غیرفعال بماند (دستور مالک).

## چیزها کجا هستند
- مخزن: `main` = `040aa993` (۱.۳.۱۳ منتشر). کانال‌ها: native-continuous · owner-continuous · win32-continuous · school-server-continuous · continuous · Pages (`payesh-app`).
- پشتیبان ارتقا: `C:\Users\R.M\Documents\deepseek\.install-backup-1313\` (۴ پوشه، شمارش‌وارسی‌شده) — پس از تأیید مالک قابل حذف.
- رازها: فقط نام محل. هیچ مقداری در این فایل نیست.
- stash `row227-wip` و دو worktree دیگر (`payesh-baseline`، `payesh-lab/wt-clean`) مال کارهای دیگران — دست نخورده.

## تاریخچهٔ انتشارها (بدون بازنویسی؛ فقط مرجع)
- **۱.۳.۱۳ (۲۰۲۶-۱۲-۰۹، زنده روی همهٔ بسترها):** main = `040aa993` (PR #251). محتوا = رفع سه P1 + سه سخت‌سازی P2 بازبینی مستقل + پوشش کامل sums خط‌لوله + بهداشت ابزار. اولین نصب/ارتقای واقعی روی دستگاه مالک.
- **۱.۳.۱۲ (۲۰۲۶-۱۲-۰۸، زنده):** main = `ea3e10c4` (merge PR 248) + PR 249 (مستندات → `1a0cb719`)؛ سپس PR #250 (رفع دو شکست CI + سه P1 + پروب مستقل، مرجِ مالک = `a4cc4d09`). پریب ۴۶/۴۶ + مستقل ۶/۶.
- **۱.۳.۱۱ (۲۰۲۶-۱۲-۰۸ ۱۵:۳۰Z):** PR 246 از `release/1.3.11` با --admin پس از سبزی ۲۶/۲۶؛ main = `228c0a7b`؛ PR 247 (مستندات) → `673bd5e1`. درس: `at` مُهر ناپایدار؛ FieldBox گارد ۱۸۴؛ dart format گارد ۶۹.
- **۱.۳.۱۰ (۲۰۲۶-۱۲-۰۸ صبح):** main = `ca9907b0`؛ مهاجرت آروان→بک‌بلیز؛ صداقت `_UnreadableRemote` (۲۲/۲۲).
- **سه شاخهٔ قدیمی پوش‌شده و merge‌نشده:** `feat/free-infra-actions-render`، `feat/payesh-status-worker`، `feat/helper-dp-205-211` — ادغام مستقیم نسخه‌ها را واژگون می‌کند؛ پورت جداگانه لازم است.
