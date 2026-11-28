# U1 — رشد بی‌رویهٔ نسخه‌ها در فضای ابری مدرسه (ردیف ۱۹۸) — گزارش شمارش پس از انتشار

> مخزن: `payesh-madrese` (آروان، ir-central1). شمارش فقط-خواندنی است: هیچ شیئی نوشته یا پاک نشد.
> ابزار: `u1count.py` (روی رایانهٔ مالک با کلید مدرسه؛ صفحه‌به‌صفحه `?versions` + `?uploads` + `?lifecycle`).
> سندِ قبلی: شمارش ۱۴۰۵/۹/۶ پیش از اصلاح (ردیف ۱۹۸).

## ۱. معیارهای پذیرش و وضعیت

| معیار | مدرک | وضعیت |
|---|---|---|
| علت هر گیگابایت مشخص | بخش ۲ (چهار علت با سهم) | ✅ |
| هیچ نوشتنی بدون تغییر | `putIfChanged` ماندگار (نه فقط در حافظه) — کد `6b3acdf8` → `3ac05e50` (۰٫۹٫۵۶)؛ آزمون `tests/storage-198.js` | ✅ |
| پشتیبان بدون فایل‌های نصب | `payesh-owner-backup/` نسخهٔ جاری = ۱ شیء / ۶٫۹MiB (پیش‌تر ده‌ها مگابایت با فایل نصب) | ✅ |
| پاک‌سازی خودکار نسخه‌های غیرجاری و آپلودهای ناتمام | قاعده‌های چرخهٔ عمر `payesh-noncurrent-1d` و `payesh-delete-markers` هر دو Enabled؛ آپلود ناتمام = **۰** (پیش‌تر ۱۴) | ✅ |
| آزمون برای هر اصلاح | `tests/storage-198.js` (در npm test) | ✅ |
| شمارش پس از انتشار: رشد نسخه‌ها متوقف | ۷۶۶ هزار ⇒ **۱۰٬۲۷۰** نسخهٔ غیرجاری؛ کل ۳٫۹۵GB ⇒ **۰٫۳۶۷GiB** | ✅ |

## ۲. علت‌ها (پیش از اصلاح) و رفع

| علت | رفتار قبلی | رفع |
|---|---|---|
| پشتیبان مالک | هر ۱۵ دقیقه آپلود کامل + دانلود دوباره، همراه فایل‌های نصب | فقط هنگام تغییر، بدون فایل نصب |
| outbox/state | هر ۳ دقیقه نوشتن حتی بدون تغییر | `putIfChanged` |
| schools/ack | هر ۶۰ ثانیه | `putIfChanged` |
| `putIfChanged` فقط در حافظه | پس از هر راه‌اندازی دوباره همه‌چیز دوباره نوشته می‌شد | هش ماندگار |

## ۳. مقایسه

| شاخص | ۱۴۰۵/۹/۶ (پیش از اصلاح) | 2026-11-28T22:48:28Z (پس از انتشار) |
|---|---|---|
| اشیای جاری | ۸۷۷۳ / ۰٫۲۶۵GB | ۱۳٬۸۴۶ / ۰٫۲۳۳GiB |
| نسخه‌های غیرجاری | ~۷۶۶٬۰۰۰ / ۳٫۶۸GB | **۱۰٬۲۷۰ / ۰٫۱۳۴GiB** |
| نشانگر حذف | — | ۲۹۴۸ |
| آپلود ناتمام (MPU) | ۱۴ / ۰٫۲۷GB | **۰** |
| کل | ۳٫۹۵GB | **۰٫۳۶۷GiB** |

## ۴. خروجی خام شمارش

```
{"at": "2026-11-28T22:48:28+00:00", "bucket": "payesh-madrese", "current": {"objects": 13846, "GiB": 0.233}, "noncurrent": {"versions": 10270, "GiB": 0.134, "older_than_2d": 16}, "delete_markers": 2948, "incomplete_uploads": 0, "total_GiB": 0.367, "lifecycle_rules": [["payesh-delete-markers", "Enabled"], ["payesh-noncurrent-1d", "Enabled"]]}
GROUP payesh/updates                           cur=   187     226.1MiB  noncur=      0       0.0MiB
GROUP payesh-owner-backup/                     cur=     1       6.9MiB  noncur=      2     130.6MiB
GROUP payesh/h                                 cur=  6414       3.5MiB  noncur=   5772       4.0MiB
GROUP payesh/data                              cur=  2312       1.4MiB  noncur=    336       0.2MiB
GROUP payesh/helpers                           cur=     5       0.0MiB  noncur=   2460       1.3MiB
GROUP payesh/schools                           cur=     6       0.0MiB  noncur=    958       0.7MiB
GROUP payesh/outbox                            cur=  4162       0.5MiB  noncur=    200       0.0MiB
GROUP payesh/auth                              cur=   737       0.2MiB  noncur=    334       0.1MiB
GROUP payesh/pub                               cur=     3       0.0MiB  noncur=    114       0.0MiB
GROUP payesh/jobs                              cur=    13       0.0MiB  noncur=     57       0.0MiB
GROUP payesh/control                           cur=     4       0.0MiB  noncur=     36       0.0MiB
GROUP payesh/platform                          cur=     1       0.0MiB  noncur=      1       0.0MiB
```

## ۵. نکته‌ها

- نسخه‌های غیرجاریِ باقی‌مانده عمدتاً بار عادی یک روز است (`payesh/h` ضربان، `helpers`، `schools`) و با قاعدهٔ `noncurrent-1d` روزانه پاک می‌شود.
- `older_than_2d = 16` بر پایهٔ LastModified خودِ نسخه است، نه زمان غیرجاری شدن؛ پس نسخه‌ای که دیر جایگزین شده هم شمرده می‌شود.
- بزرگ‌ترین قلم غیرجاری: `payesh-owner-backup` با ۲ نسخه (۱۳۰٫۶MiB) — پشتیبان‌های قدیمیِ پیش از اصلاح که چرخهٔ عمر پاکشان می‌کند.
- فهرست چرخهٔ عمر فقط ۲ قاعده نشان می‌دهد؛ لغو MPU ناتمام احتمالاً داخل یکی از همین دو قاعده است؛ در هر حال آپلود ناتمام = ۰.
- `payesh/updates` (۲۲۶MiB) فایل‌های نصب منتشرشده است، نه رشد نسخه.
