# HANDOVER — نقطهٔ شروع نشست بعدی

> ساخته‌شده با مهارت `handover` (بستهٔ agent-harness)، پس از تطبیق با دیسک. این فایل **در جای خود بازنویسی می‌شود** و فقط «آنچه الان درست است» را می‌گوید، نه تاریخچه را.
> زمان نگارش: 2026-11-28T22:45Z · پایه پیش از این کامیت: `2e4cea997c201b8efd44ebf5ab9f298e5ef36514` (= origin/main پس از `git fetch`).

## هدف
اجرای پشت‌سرهم همهٔ وظیفه‌های باز Notion با مجری «A — آرنا (وب/مخزن)» تا پاس شدن، و یک گزارش جمع‌بندی فارسی در پایان (دستور مالک). خط Z (دستیار) دست‌نخورده.

## الان کجاست
- **ردیف ۲۱۱ DP-6:** کد (رفع `s3list` در `services/status-service/worker.js`، dp-2) + آزمون (`tests/helper-dp-211.js`، ۱۱ بررسی) + گزارش ([`DP-E2E-REPORT.md`](DP-E2E-REPORT.md)، خروجی خام [`r211-e2e/`](r211-e2e/)) در نسخهٔ **0.9.88** کامیت می‌شوند. Worker اصلاح‌شده از 2026-11-28T22:19:59Z روی Cloudflare مستقر است. وضعیت Notion پس از انتشار: **Review** (طبق صفحهٔ ردیف).
- **ستاپ agent-harness (P2):** دو بسته `agent-harness` و `agent-teams` در Claude Code با اسکوپ پروژه نصب شده‌اند ([`.claude/settings.json`](../../../.claude/settings.json)، `autoUpdate: true`) و در Codex (اسکوپ کاربر، بدون به‌روزرسانی خودکار — `codex plugin marketplace upgrade product-engineering` دستی). مسیریاب در [`AGENTS.md`](../../../AGENTS.md) اضافه شد. آزمون (a) همین فایل است؛ آزمون‌های (b) بازبینی مستقل و (c) واگذاری **اجرا نشده‌اند**: تنها مدل دوم در دسترس (Codex روی رایانهٔ ویندوز با سرویس‌دهندهٔ Atria) پاسخ `503 Service Unavailable` می‌دهد و Claude Code روی آن رایانه وارد حساب نیست.

## شاهد (اجراشده و دیده‌شده)
| فرمان | نتیجه |
|---|---|
| `npm test` | `183 موفق · 0 ناموفق`، rc=0 |
| ci-node (۴۵ آزمون Node که CI مستقیم اجرا می‌کند) | ۴۵/۴۵ rc=0 |
| `node tests/helper-jobs-130.js` · `helper-idle-213.js` · `helper-dp-211.js` | `checks=12` · `checks=11` · `checks=11` |
| `flutter test test/helper_v2_test.dart` (owner) | ۷/۷، rc=0 |
| Actions run `46195768115` | claimed 2, done 2, skipped 1 |
| e2e Cloudflare پس از استقرار | هر دو کار `by=cf00000000000001`، poll دوم `claimed:0` |
| `check_reachable.py . --entry AGENTS.md --scope docs/release` | ۴/۴ در دسترس |

نامطمئن/اجرانشده: CI و انتشار 0.9.88 در لحظهٔ نگارش هنوز اجرا نشده‌اند.

## کارهای باقی‌مانده (به ترتیب)
1. CI و انتشار 0.9.88 را تا سبز شدن دنبال کن (قانون انتشار: ۴ انتشار، مانیفست زنده = HEAD، کاوش کلید بسته‌ها)؛ Notion ردیف ۲۱۱ → Review + Evidence + توضیح.
2. agent-harness: وقتی Atria برگشت (یا Claude Code روی رایانه وارد شد)، brief‌های آماده را اجرا کن: `C:\Users\R.M\tmp\harness\brief-review-b.md` (+ `r211-review.diff`) و `brief-delegate-c.md`؛ خروجی خام را ثبت و خودت راستی‌آزمایی کن.
3. سپس صف A: U1 (بازشماری)، Q14، U2/U3/Q05/Q15، Q16، چترهای ۱۹۵/۱۹۷؛ ۱۷۱ Blocked و ai-shipping در Backlog می‌مانند.

## تصمیم‌های باز
- **independent-review در بستهٔ ai-shipping است** ولی صفحهٔ وظیفه فقط دو بسته را مجاز می‌داند و آزمون (b) را می‌خواهد. گزینه‌ها: (۱) بازبینی از راه brief مهارت `delegation` (کاری که مسیریاب الان می‌گوید)؛ (۲) نصب ai-shipping. توصیه: (۱) تا تصمیم مالک. تصمیم با مالک.
- قانون اساسی بند ۱۳ («بدون Cloudflare») در برابر executor ابری روی Workers (ردیف ۲۰۶). تصمیم با مالک.

## چیزها کجا هستند
- مخزن: `main` فقط. گزارش ۲۱۱: `docs/cloud/reports/DP-E2E-REPORT.md`.
- اسکریپت‌های e2e ردیف ۲۱۱ بیرون از مخزن (روی رایانهٔ ویندوز `C:\Users\R.M\tmp\r211\`)؛ پس از گزارش پاک می‌شوند.
- رازها: فقط نام محل — GitHub Secrets (`PAYESH_HELPER_S3_*`)، bindingهای Worker در Cloudflare، و فایل‌های کلید محلی مالک روی رایانهٔ ویندوز. هیچ مقداری در این فایل نیست.
- پردازهٔ در حال اجرا: هیچ.

## اقدام بعدی
`git fetch && git log -1 origin/main` و سپس وضعیت اجرای CI همان SHA را بخوان.
