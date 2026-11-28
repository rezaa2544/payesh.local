# پایلوت agent-harness + agent-teams روی payesh.local — گزارش (وضعیت: ناتمام، In Progress)

> مرجع وظیفه: Notion «agent-harness» (خط A). این ستاپ فقط ابزار گردش کار است: **نه شاهد است و نه معیار پذیرش**؛
> شاهد همچنان تست‌ها و `EVIDENCE-OK` مخزن است (اساس‌نامه و بخش ۴ وظیفه). هیچ کد محصولی در این کار تغییر نکرد.

## ۱. نسخه و نصب (فقط دو بسته، project-scope)

- مخزن بسته‌ها: `phuryn/product-engineering` @ `fc9b20033489afcd8205c7b8f91779161a270e0c` (MIT).
- Claude Code 2.1.332 — project scope، **autoUpdate روشن** (`.claude/settings.json` → `extraKnownMarketplaces.product-engineering.autoUpdate = true`):

```
claude plugin marketplace add phuryn/product-engineering --scope project
claude plugin install agent-harness@product-engineering --scope project
claude plugin install agent-teams@product-engineering --scope project
claude plugin list
  ❯ agent-harness@product-engineering  Version: fc9b20033489  Scope: project  Status: ✔ enabled
  ❯ agent-teams@product-engineering    Version: fc9b20033489  Scope: project  Status: ✔ enabled
```

- Codex CLI 0.172.0 (لاگ 2026-11-28T22:29:36Z):

```
codex plugin marketplace add phuryn/product-engineering
codex plugin add agent-harness@product-engineering
codex plugin add agent-teams@product-engineering
codex plugin list
agent-teams@product-engineering     installed, enabled
agent-harness@product-engineering   installed, enabled
product / ai-shipping / app-stack / work-humanizer   not installed
```

- هیچ بستهٔ دیگری فعال نیست (`ai-shipping`، `product`، `app-stack`، `work-humanizer` نصب‌نشده).

## ۲. agent-instructions (یک بار)

- `AGENTS.md`: یک جدول مسیریاب ۸ ردیفی («وقتی… · قاعده‌ای که آسان از دست می‌رود · باز کن») اضافه شد؛ ردیف‌های برگشت‌ناپذیر (push انتشاری، اعلام «انجام شد») پررنگ‌اند.
- اساس‌نامه بازنویسی نشد و هیچ قاعده‌ای حذف یا ضعیف نشد. `CLAUDE.md` وجود ندارد (طبق مهارت مجاز است).
- `check_reachable`: ۴/۴ پیوند در دسترس.
- کامیت: `da39958a` (docs/agents) در نسخهٔ ۰٫۹٫۸۸.

## ۳. آزمون مهارت‌ها روی کار واقعی

| آزمون | کار واقعی | نتیجه |
|---|---|---|
| (a) handover | پایان نشست ردیف ۲۱۱/۰٫۹٫۸۸ → `docs/cloud/reports/HANDOVER.md` (هدف، الان کجاست، شاهد، باقی‌مانده، تصمیم‌های باز، چیزها کجا، اقدام بعدی) پس از تطبیق با `git status`، پردازه‌ها و Notion؛ نشست بعدی (همین گزارش) از روی آن ادامه داد | ✅ انجام شد |
| (b) independent-review با مدل دوم | brief آماده: `brief-review-b.md` + `r211-review.diff` (diff رفع پارسر `s3list` در worker) | ⛔ **مسدود** — مدل دوم در دسترس نیست |
| (c) delegation با brief کامل | brief آماده: `brief-delegate-c.md` (شمارندهٔ «pending» در `/api/status`؛ هدف و چرایی، قیدها، تله‌ها، روش اثبات) | ⛔ **مسدود** — همان علت |

علت مسدود بودن (b) و (c) — همه تلاش شد و خام ثبت است:
- Codex رایانهٔ مالک → `api.atria-asi.ai/v1/models` ⇒ **503 Server Unavailable** (۵ بار، آخرین 2026-11-28 ~23:20Z).
- Claude Code رایانهٔ مالک (2.1.240) ⇒ وارد حساب نشده.
- GitHub Models ⇒ پاسخ ساختگی «OK» (قابل اعتماد نیست؛ رد شد).
- در محیط آرنا هیچ کلید مدلی نیست.

برای تمام کردن: یکی از این دو کافی است — (۱) سرویس atria برگردد، یا (۲) Claude Code روی رایانهٔ مالک یک بار وارد حساب شود. بعد: brief (b) را به بازبین فقط‌خواندنی بده، نتیجه را ثبت کن؛ brief (c) را بسپار و diff برگشتی را خودت با `tests/helper-dp-211.js` اجرا کن.

## ۴. تعارض‌ها و انحراف‌ها (گزارش‌شده، نه پنهان)

1. **independent-review** در بستهٔ `ai-shipping` است؛ وظیفه می‌گوید «هیچ بستهٔ دیگری فعال نشود» و «ai-shipping شروع نشود» ⇒ نصب نشد. ردیف مسیریاب به‌جای آن «بازبینی مستقل با brief کامل delegation» را الزام می‌کند. (یک بار کپی مهارت آزمایش و برگردانده شد.)
2. **Codex فقط user-scope** است و به‌روزرسانی خودکار ندارد ⇒ شرط «project-scope + auto-update» در Codex برآورده‌شدنی نیست.
3. **خط قرمز بخش ۴**: برای خواندن README و مهارت‌ها کل مخزن product-engineering در `/work/tmp/pe` (موقت، بیرون از مخزن) clone شد؛ روی محصول اجرا نشد و Deep Eye دست نخورد. به‌عنوان انحراف ثبت می‌شود.
4. اساس‌نامه §۳ قاعدهٔ ۱۳ («بدون Cloudflare») با اجراکنندهٔ Cloudflare ردیف ۲۱۱ تعارض دارد — برای تصمیم مالک (ربطی به این ستاپ ندارد ولی در همین نشست دیده شد).

## ۵. وضعیت

**In Progress** — (a) انجام شد؛ (b) و (c) تا در دسترس شدن مدل دوم مسدود. طبق وظیفه، کار نیمه‌تمام Done نمی‌شود.
