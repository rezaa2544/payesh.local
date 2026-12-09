# HANDOVER — نقطهٔ شروع نشست بعدی

> این فایل **در جای خود بازنویسی می‌شود** و فقط «آنچه الان درست است» را می‌گوید؛ تاریخچهٔ انتشارها پایین، با برچسبِ «تاریخچه»، جدا از وضعیت تأییدشدهٔ امروز نگه داشته شده است.
> زمان نگارش: ۲۰۲۶-۱۲-۰۹ (نشست «رفع نواقص و تکمیل بازبینی PR #250») · وضعیتِ زیر با شاهدِ همان روز است.

## الان کجاست (وضعیت تأییدشده)
- **دستور «رفع نواقص PR #250» اجرا شد؛ CI روی HEAD نهایی کامل سبز است — merge/انتشار فقط با تصمیم صریح مالک.** شاخهٔ `fix/harness-final-p0ae` (پایه = main `1a0cb719`)، HEAD = `d600eb38` — **PR #250** (OPEN، merge‌نشده): https://github.com/rezaa2544/payesh.local/pull/250 — همهٔ ۲۳ چک CI سبز/پرش (DevOps/node و Flutter ردیف ۶۹ که قرمز بودند سبز شدند؛ منتشرکننده‌ها SKIPPED = درست).
- **دو شکست قطعی CI رفع شد:** (۱) `DevOps/node` — قرارداد گیت P7_repo_map: خط نخست شاهدِ `owner-panel-final-directive.txt` حالا `base_sha=d750190e…` است (کامیتِ وضعیتِ توصیف‌شده) + پیوند در `docs/REPOSITORY_MAP.md` ⇒ packaging.test.js سبز (rules=9 mutations=39)؛ (۲) `Flutter/row-69` — `dart format` سه فایل را اصلاح کرد (فرمت‌خروجی 0 changed، exit=0)؛ تحلیل دقیق CI (app/owner/packages/tool با --fatal-infos) همه «No issues found!»؛ owner با پوشش +401 ~3 سبز.
- **بازبینی مستقل واقعی (مدل دوم، فقط‌خواندنی) این بار انجام شد** — روی diff هسته (leader/outbox/s3mini/collector بین base و HEAD): **هیچ یافتهٔ P0**؛ ۳ یافتهٔ P1 + ۵ P2 + ۶ نوت. رفع ریشه‌ای با بازتولید آزمونی:
  - P1-1 شکستِ آشتیِ تغییر رمز که بی‌سروصدا بلعیده و پاکت آزاد می‌شد ⇒ اکنون reconcile_failed + ok:false + حفظ پاکت (IND-5: دور بعد با تراکنش سالم اعمال می‌شود).
  - P1-2 حلقهٔ آشتیِ همیشه‌ناموفق که هر دور ردیف تعارض تازه می‌ساخت و صف را قحطی می‌کرد ⇒ سقف تلاش ۳ دور با شمارندهٔ پایدار؛ پس از آن reconcile_exhausted + ok:false بدون push جدید (IND-6: ۵ دور ⇒ دقیقاً ۳ ردیف، نه بی‌کران). سعی اول با dedupe در sync.js بود که اوراکل fuzz-83 را قرمز کرد — **sync.js به وضعیت HEAD بازگشت** و فاز با بازگشت هم قرمز بود ⇒ شکست fuzz پیش‌موجودِ محیطی است (روی base هم همان ۳ شکست: FZ-01/03/08 — شاهد `fuzz83-prefailure.txt`)؛ قرارداد اوراکل دست‌نخورده ماند.
  - P1-3 پوشش کلکتور: win32-continuous حالا SHA256SUMS + هر چهار باینری (۲ setup.exe + ۲ zip) را ممیزی می‌کند؛ کانال school-server-continuous اضافه شد (NEG-20). **یافتهٔ صادقانهٔ زنده:** sums فعلی win32-continuous سطر `win32-status.json` را ندارد ⇒ اجرای زندهٔ بعدیِ کلکتور روی همین نقطه FAIL می‌دهد تا مالک بازنشر کند (FAIL درست است، نه نقص ابزار).
  - P2: ورودی هم‌نام تکراری zip = FAIL (NEG-21) · برابری بایت دو دانلود همان asset = بستن TOCTOU (NEG-22) · مقایسهٔ hash/اندازهٔ files[] مانیفست با بایت واقعی zip (NEG-23) · نوشتن اجاره همیشه با شرط در دسترس (بستن پنجرهٔ دو-رهبر در خطای گذرای پروب) · کلید کش توانایی با prefix · نسل پروب.
- **پروب مستقل نو** (`tests/independent-p0-audit.cjs`، ۶ بررسی) — بیرون از آزمون‌های خود PR، با صندوقچهٔ HTTP واقعی (نه s3mem جعلی): IND-1 رقابت دو پردازهٔ واقعی (دقیقاً یک برندهٔ fenced) · IND-2 آشتی سرتاسری · IND-3 قرنطینهٔ بیت‌به‌بیت از HTTP واقعی · IND-4 hash خودکامهٔ APKهای زنده (MATCH هر دو) · IND-5/6 بازتولید و اثباتِ رفع دو P1. شاهد سه اجرا: `independent-p0-audit.txt`.
- **رگرسیون Node روی HEAD نهایی:** run.js = ۲۰۸/۷ (همان ۷ محیطی) + پریب ۴۶/۴۶ + منفیِ کلکتور ۲۳/۲۳ + مستقل ۶/۶ + pilot ۱۶/۱۶ + 212 ۶/۶ + 198 ۵/۵ + 177 ۱۹/۱۹ + outbox-40 + 41 + PA230 ۳۴/۳۴ + PT227 ۲۹/۲۹ + packaging ۹/۳۹/۱۵. **suite اپ:** ۸ شکست (۶ گلدن + F184-01/03) با اجرای روی درخت base اثبات شد که پیش‌موجودِ محیطی‌اند (app/packages در PR دست‌نخورده — شاهد `app-suite-env-failures.txt`).
- **بازسازی release (با دلیل فنی):** بار اول (۱.۳.۱۲ با محتوای رفع‌شدهٔ PR) و بار دوم پس از اصلاحات بازبینی — `build-release.mjs FORCE=1` ⇒ manifest/history = HEAD (۱۲۳ فایل) + دو آرشیو بازساخت (zip با tar — zip CLI نبود؛ inspectZip = ok، ۱۶۶۷ ورودی). آزمون «هش مانیفست = منبع» در run.js سبز شد.
- **NOT RUN / BLOCKED (این نشست):** merge/انتشار/تگ (تصمیم مالک) · نصب واقعی دستگاه · CAS واقعی B2 (کلید اپ نیست) · بازنشر win32 sums (منتشرکردن ممنوع — اقدام مالک). شبکهٔ این ماشین دو خطای گذرا داد (قطع دانلود DLL و یک fetch گیت‌هاب) که با retry حل شد — در شواهد ثبت است.
- **نوشن:** ردیف هارنس پس از پایان این نشست با واقعیت نهایی + لینک شواهد به‌روز شد (گزارش نهایی = پیام گزارش).

## شاهد (اجراشده و دیده‌شده — این نشست)
| فرمان | نتیجه |
|---|---|
| `node --experimental-sqlite tests/harness-p0-probe.cjs` | P0PROBE-OK total=46 fail=0 (exit 0) |
| `node tests/release-collector-negative.cjs` | COLLECTOR-NEG-OK total=23 fail=0 |
| `node tests/independent-p0-audit.cjs` | INDP0-AUDIT total=6 fail=0 (سه اجرا) |
| `node tests/run.js` | ۲۰۸ موفق · ۷ ناموفق (۷ = محیط‌وابستهٔ شناخته‌شده) |
| `node apps/owner-panel/tests/packaging.test.js` | OWNER-PACKAGING rules=9 mutations_caught=39 failures=0 |
| `dart format --output=none --set-exit-if-changed …` (apps/payesh) | exit=0 — 0 changed |
| `flutter analyze --fatal-infos --fatal-warnings` (app/owner/packages/tool) | همه exit=0 — No issues found! |
| `flutter test --coverage` (owner / app) | owner: exit=0 +401 ~3 — app: exit=1 فقط ۸ شکست محیطیِ اثبات‌شدهٔ پیش‌موجود |
| `node tools/devops/collect-release-evidence.cjs --version 1.3.12 --sha 1a0cb719… --out …` | RELEASE-EVIDENCE-OK (exit 0) |
| CI گیت‌هاب روی `d600eb38` | همهٔ چک‌ها SUCCESS/SKIPPED |

## کارهای باقی‌مانده (به ترتیب)
1. **تصمیم مالک دربارهٔ PR #250:** merge (⇒ بازنشر پیوستهٔ ۱.۳.۱۲ با محتوای رفع‌شده + ربات بازسازی مانیفست) یا درخواست تغییر.
2. **بازنشر sums کانال win32-continuous** (سطر win32-status.json غایب است — تا آن موقع، کلکتور این کانال را FAIL صادقانه گزارش می‌کند).
3. کوت B2 + پروب CAS روی صندوقچهٔ واقعی (کلید اپلیکیشن لازم است).
4. نصب/ارتقا/rollback واقعی روی دستگاه (همیشه NOT RUN تا مجوز).

## چیزها کجا هستند
- مخزن: `main` = `1a0cb719` (+ شاخهٔ کاری `fix/harness-final-p0ae` @ `d600eb38` — merge‌نشده). شواهد: `docs/cloud/reports/evidence/` (`owner-panel-final-directive.txt`، `independent-p0-audit.txt`، `app-suite-env-failures.txt`، `fuzz83-prefailure.txt`، `release-1312-continuous-live.txt`).
- رازها: فقط نام محل — GitHub Secrets و فایل‌های محلی مالک. هیچ مقداری در این فایل نیست.
- stash `row227-wip` و دو worktree دیگر (`payesh-baseline`، `payesh-lab/wt-clean`) مال کارهای دیگران — دست نخورده. دو worktree موقتِ مقایسهٔ base در همین نشست ساخته و بلافاصله حذف شدند.

## تاریخچهٔ انتشارها (بدون بازنویسی؛ فقط مرجع)
- **۱.۳.۱۲ (۲۰۲۶-۱۲-۰۹، در PR #250 منتظر مالک):** شاخهٔ `fix/harness-final-p0ae` @ `d600eb38` — جزئیات در «الان کجاست» همین فایل.
- **۱.۳.۱۲ (۲۰۲۶-۱۲-۰۸، زنده):** main = `ea3e10c4` (merge PR 248 از `fix/p0-pilot-five`؛ رفع پنج P0 نخست) + PR 249 (مستندات؛ main به `1a0cb719`). پریب ۳۱/۳۱؛ تگ آرشیو ساخته نشد. شاهد کامل در نسخهٔ پیشین همین فایل (گیت 129ae0f7/8782b10a).
- **۱.۳.۱۱ (۲۰۲۶-۱۲-۰۸ ۱۵:۳۰Z):** PR 246 از `release/1.3.11` با --admin پس از سبزی ۲۶/۲۶؛ main = `228c0a7b`؛ PR 247 (مستندات) → `673bd5e1`. درس: `at` مُهر ناپایدار؛ FieldBox گارد ۱۸۴؛ dart format گارد ۶۹.
- **۱.۳.۱۰ (۲۰۲۶-۱۲-۰۸ صبح):** main = `ca9907b0`؛ PRهای ۲۳۴/۲۴۳/۲۴۴ با --admin؛ مهاجرت آروان→بک‌بلیز؛ صداقت `_UnreadableRemote` (۲۲/۲۲).
- **سه شاخهٔ قدیمی پوش‌شده و merge‌نشده:** `feat/free-infra-actions-render`، `feat/payesh-status-worker`، `feat/helper-dp-205-211` — ادغام مستقیم نسخه‌ها را واژگون می‌کند؛ پورت جداگانه لازم است.
