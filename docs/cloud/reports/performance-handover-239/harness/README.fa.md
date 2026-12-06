# راهنمای هارنس آزمایشگاهی بار

این فایل‌ها هارنس مصنوعی هستند، محصول نیستند و نباید در production یا با پایگاه واقعی اجرا شوند. `seed.cjs` حساب و token مصنوعی می‌سازد، `target.cjs` کنترلر، پراکسی TLS و فرایندهای مدرسه را اجرا می‌کند و `highconc.cjs` فازهای ۴ و ۸ مدرسه را می‌راند. `load.cjs` و اسکریپت‌های دیگر سنجه‌های مکمل‌اند. `volume-audit-230.cjs` فقط شمارش پس از آزمون و `quick_check` را ثبت می‌کند؛ تطبیق مجموعهٔ دقیق UIDهای عملیات، ACK و پایگاه هنوز باید اضافه شود. UID و دادهٔ تولیدشده در هر اجرای مکمل باید تازه باشد؛ چند workload با namespace مشترک را روی پایگاه تمرین‌شده اجرا نکن.

**محدودیت بازتولید:** این کپی از هارنس عمومی آزمایشگاه است، نه تضمین نسخهٔ بایت‌به‌بایت harness دارای trace که اجرای تاریخی را روی پل ویندوز انجام داد. `target.cjs` این کپی الزاماً instrumentation و همان فیلدهای آن اجرای trace را ندارد. نتیجهٔ تاریخی در `../evidence/` است؛ هویت فایل‌ها، نسخهٔ runtime و شرایط اجرای جدید را ثبت کن و نتیجه را اجرای جدید بنام. اسکریپت بستهٔ حاضر از زیرساخت خصوصی یا پل قبلی استفاده نمی‌کند. بعضی پروفایل‌های مکمل به setup و تحلیل جدا نیاز دارند؛ قبل از هر اجرا کد آن را بخوان. کد خروج صفر راننده به‌تنهایی موفقیت آزمون نیست؛ `success` و همهٔ معیارها، عدم قطع SSE و UIDها باید مستقل بررسی شوند.

## نمونهٔ شروع آزمایش مستقل با Docker در Linux

این فرمان‌ها راهنما هستند و در محیط تحویل **اجرا نشده‌اند**؛ پس از بازبینی و تطبیق با میزبان، روی میزبان آزمایشی معتبر اجرا کن. هیچ volume یا کانتینر موجود را پاک نمی‌کنند و به پوشهٔ دادهٔ واقعی متصل نمی‌شوند. مکان ایزوله، منابع سیستم، وابستگی‌های موجود در سورس و هویت image را پیش از اجرا بررسی کن. image آزمایش تاریخی شناسهٔ محلی `sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e` با Node 22.23.5 و SQLite 3.54.1 داشت؛ این شناسه الزاماً در registry در دسترس نیست. اگر متفاوت است علت و هش/نسخهٔ جدید را ثبت کن، ادعای اجرای byte-identical نکن. گواهی ساخته‌شده صرفاً خودامضای آزمایش است و رانندهٔ مصنوعی آن را بدون تأیید اعتماد می‌پذیرد؛ این الگو برای شبکهٔ واقعی ممنوع است.

```sh
# از ریشهٔ checkout با SHA دقیق، در shell دارای Docker و OpenSSL:
ROOT="$(pwd -P)"
LAB="$(mktemp -d)"
HARNESS="$LAB/harness"
RESULTS="$LAB/results"
mkdir -p "$HARNESS" "$RESULTS"
cp docs/cloud/reports/performance-handover-239/harness/*.cjs "$HARNESS/"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -keyout "$HARNESS/key.pem" -out "$HARNESS/cert.pem" \
  -subj '/CN=localhost' >/dev/null 2>&1
chmod 600 "$HARNESS/key.pem"
IMAGE='sha256:7c400d78797d8cbe3f6bb21d2227b86af4cd24b0014cc9f62ff989cc16de988e'
docker image inspect "$IMAGE" >/dev/null || { echo 'image تاریخی موجود نیست؛ نسخهٔ قابل اعتماد و هویت آن را تعیین کن' >&2; exit 1; }
RUN="payesh-lab-$(date +%s)-$$"
VOLUME="${RUN}-data"
docker volume create "$VOLUME"
git rev-parse HEAD > "$RESULTS/source-sha.txt"
sha256sum "$HARNESS"/*.cjs > "$RESULTS/harness-sha256.txt"
docker run -d --name "$RUN" --cpus=2 --memory=3g --memory-swap=3g \
  --network=none --mount "type=bind,src=$ROOT,dst=/app,readonly" \
  --mount "type=bind,src=$HARNESS,dst=/harness,readonly" \
  --mount "type=volume,src=$VOLUME,dst=/labdata" \
  "$IMAGE" node /harness/target.cjs
# ابتدا docker logs "$RUN" را بخوان و تا CAPACITY_TARGET_READY و ساخته‌شدن fixture صبر کن.
# اگر seed یا startup شکست خورد ادامه نده. /fixture حاوی token مصنوعی است: منتشرش نکن.
docker logs "$RUN"
# فقط پس از دیدن CAPACITY_TARGET_READY:
docker run --name "${RUN}-driver" --cpus=1.5 --memory=768m --memory-swap=768m \
  --network="container:$RUN" --mount "type=bind,src=$HARNESS,dst=/harness,readonly" \
  --mount "type=bind,src=$RESULTS,dst=/results" \
  "$IMAGE" node /harness/highconc.cjs 2>&1 | tee "$RESULTS/driver.log"
# خروج کد docker را جداگانه با pipefail ثبت کن؛ تا خاتمهٔ driver صبر کن.
docker exec "$RUN" node /harness/volume-audit-230.cjs > "$RESULTS/durable-audit.json"
docker exec "$RUN" cat /labdata/source.json > "$RESULTS/source.json"
docker logs "$RUN" > "$RESULTS/target.log" 2>&1
docker stop -t 10 "$RUN"
printf 'results=%s\nsynthetic volume=%s\n' "$RESULTS" "$VOLUME"
```

برای ثبت درست خروج در bash قبل از pipeline گزینهٔ `set -o pipefail` را فعال کن و `${PIPESTATUS[0]}` را بلافاصله پس از آن ثبت کن. از وضعیت واقعی کانتینر راننده هم با `docker inspect` شاهد بگیر. لازم است پیش و پس از هر فاز شاهد limits و بدون swap، مقدار fixture و خالی‌بودن `sync_log` در template، خروجی source، نرخ خطا و هر دو p95 ثبت شود. فایل `results.json` و وضعیت فرآیند و audit را مرور کن؛ عبارت `HIGHCONC_DONE` یا `success` بدون بررسی جداگانهٔ همهٔ شروط، شاهد کامل نیست. volume و گواهی آزمایشی را فقط پس از ثبت/پشتیبان‌گیری شواهد و اطمینان از هویت همان منابع موقت، به‌صورت هدفمند پاک کن. هرگز با نام یا الگوی کلی volumeهای دیگر را حذف نکن.

برای بازتولید quota از ریشهٔ مخزن `node docs/cloud/reports/performance-handover-239/harness/repro-quota-before-fix.cjs` را اجرا کن. assertionهای آن وجود اشکال را توصیف می‌کنند، نه معیار عبور پس از رفع.
