# ردیف ۲۲۱ — رلهٔ پایدار Cloudflare بدون وابستگی (رفع «Cannot find module 'ws'»)

**تاریخ:** ۲۰۲۶-۱۱-۳۰ (09:15 UTC) · **شاخه:** `main` · **مدرسهٔ شاهد:** instance `dd9286ad1f5d3ccb` («کاردانش آینده سازان»، میزبان هر دو مدرسهٔ تعریف‌شده)

## خواستهٔ مالک
هر مدرسهٔ تعریف‌شده، با نصب اپ، از **همهٔ مسیرهای اتصال** بدون مشکل کار کند — چه سیستم مدرسه روشن باشد چه خاموش.

## مشکل پیدا شده
1. روی سیستم مدرسهٔ زنده، `[relay] start_failed Cannot find module 'ws'` در `C:\ProgramData\Payesh\data\server.log` ثبت می‌شد.
2. علت قطعی: `server/cf-relay.js` در سطح ماژول `require('ws')` می‌کرد، ولی نسخهٔ نصب‌شدهٔ ویندوز عمداً **هیچ** `node_modules` ای ندارد (`scripts/stage-windows.mjs` آن‌ها را حذف می‌کند)؛ `ws` در `package-lock.json` فقط وابستگی **توسعه** بود.
3. نتیجهٔ زنده: `https://payesh-relay.0skttfw1vayxk0lghrl.workers.dev/s/dd9286ad1f5d3ccb/api/health` ⇒ **HTTP 503** `{"ok":false,"error":"school_offline"}` — یعنی مسیر رله (تنها مسیر پایدار پشت CGNAT و وقتی نشانی تونل عوض می‌شود) اصلاً وصل نمی‌شد. فهرست `pub/school-servers.json` و آینهٔ گیت‌هاب فیلد `relay:null` داشتند.

## رفع
- `server/relay-ws-mini.js`: کلاینت WebSocket داخلی RFC 6455، بدون هیچ وابستگی؛ پشتیبانی از `wss://` (TLS با ALPN `http/1.1`)، handshake با راستی‌آزمایی `Sec-WebSocket-Accept`، فریم‌های متن/باینری، تجمیع فریم‌های قطعه‌قطعه، `close` با کد دقیق، `ping`/`pong`، سقف پیام (`maxPayload`)، `bufferedAmount` تقریبی و ماسک‌گذاری فریم‌های ارسالی (اجباری RFC 6455).
- `server/cf-relay.js`: `require('ws')` با `require('./relay-ws-mini')` جایگزین شد؛ بقیهٔ منطق بدون تغییر.
- `tests/relay-ws-mini.js`: ۱۳ بررسی روی یک رلهٔ دروغین محلی (بدون شبکه): handshake، پیام کامل، قطعه‌قطعه، پینگ/پانگ، close هر دو طرف، سقف پیام ⇒ 1009، پاسخ غیر 101 ⇒ error + 1006، و جریان کامل `challenge ⇒ امضای ed25519 ⇒ ready ⇒ req ⇒ head(200) + chunk + end` روی بالادستی واقعی و راستی‌آزمایی هدر `x-forwarded-proto: https`.
- `tests/run.js` و `package.json` (`check`): آزمون جدید wired شد.

## سنجیده شده
- `node --check server/relay-ws-mini.js` و `node --check server/cf-relay.js` : سبز.
- `node --experimental-sqlite` (Node 22): `discovery-163` ۹/۹، `rendezvous-171` ۷/۷، `hosted-167` ۶/۶ محلی سبز.
- `tests/relay-ws-mini.js` : **۱۳/۱۳ سبز**.
- رگرسیون استاتیکِ run.js («هیچ اثری از Cloudflare…») تغییری نکرده است.

## آنچه با این رفع «خودکار» درست می‌شود (بعد از انتشار)
- رله با هر بار بالا آمدن سرور مدرسه وصل می‌شود؛ `tunnel.js` آن را در «رژیم حالت اتصال» روشن نگه می‌دارد؛ فیلد `relay` در فهرست `school-servers.json` و آینه پر می‌شود؛ نشانی ثابت `payesh-relay…/s/<instance>` دوباره زنده می‌شود.
- هنگام تغییر نشانی quick tunnel (با هر ری‌استارت)، اپ‌ها با آخرین مولّد هماهنگ می‌مانند (tunnel → relay → آینه → دامنه).

## آنچه این رفع **حل نمی‌کند** (صادقانه)
- اگر خود سیستم مدرسه خاموش باشد، همهٔ مسیرها از همان سرور می‌گذرند؛ «کار کردن هنگام خاموشی سیستم» به میزبانی همیشه‌روشن (serv00) وابسته است که **هنوز نصب نشده** و گام‌های آدمی دارد (secretهای `SERV00_*`). این جزو خط Z/تصمیم مالک بود و دست نزده باقی ماند.
- دامنهٔ `payeshschool.ir` هنوز رکورد DNS ندارد؛ آینهٔ گیت‌هاب و رونوشت فهرست، جبران موقت است.
- آدرس quick tunnel با هر ری‌استارت عوض می‌شود (خصوصیت Cloudflare) — پنهان نیست، اما اتصال کاربران پارسای خودگردان از تغییر URL فقط وقتی بی‌اثر است که رله روشن باشد یا اپ تازه فهرست را بخواند (همان‌طور که پیاده شده).

## گیت/انتشار
- نسخه `0.9.107 → 0.9.108`، مانیفست توسط `scripts/build-release.mjs` بازساخته شد.
- انتشار روی همهٔ پلتفرم‌ها طبق قانون انتشار (`docs/release/RELEASE-LAW-ALL-PLATFORMS.md`) با کمک CI روی main؛ تأیید نهایی با **پاسخ زندهٔ سرویس مدرسه** انجام می‌شود (به `/api/health` و `/s/dd9286ad1f5d3ccb/api/health` نگاه کنید).
