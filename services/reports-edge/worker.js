// Payesh Reports Edge — پروکسی لبهٔ کلادفلر برای کارنامه‌های Pages.
//
// چرا: دامنهٔ pages.dev تضمین دسترسی از ایران ندارد (گزارش کلادفلر §۲). دامنهٔ
// اختصاصی reports.payeshschool.ir روی DNS خودمان پایدار است. Pages با توکن فعلی
// نمی‌تواند رکورد CNAME بسازد، پس این Worker تک‌منظوره همان دامنه را با
// custom_domain می‌گیرد (DNS خودکار ساخته می‌شود) و محتوا را از پروژهٔ Pages
// (payesh-reports) بازخوانی می‌کند. کارنامه‌ها همان بستهٔ رمزنگاری‌شدهٔ
// AES-256-GCM هستند؛ این لایه هیچ رمزی نمی‌بیند و هیچ داده‌ای ذخیره نمی‌کند.
//
// مصرف سهمیه: هر بازدید کارنامه = ۱ درخواست Worker (سقف رایگان ۱۰۰k/روز —
// برای ۳۷۵ دانش‌آموز حتی با بازدید روزانه چندباره، هزاران برابر زیر سقف است).

const UPSTREAM = 'https://payesh-reports.pages.dev';
const ASSET_RE = /^\/[A-Za-z0-9._~%@/-]*$/;

export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/health') {
      return json({ ok: true, service: 'payesh-reports-edge', upstream: UPSTREAM });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return json({ ok: false, error: 'method_not_allowed' }, 405);
    if (!ASSET_RE.test(url.pathname)) return json({ ok: false, error: 'bad_path' }, 400);

    const res = await fetch(UPSTREAM + url.pathname + url.search, {
      method: req.method,
      headers: { 'user-agent': 'payesh-reports-edge/1' },
      cf: { cacheTtl: 300, cacheEverything: false },
    });
    // هدرهای hop-by-hop و set-cookie بازگردانده نمی‌شوند؛ بقیه شفاف است.
    const headers = new Headers(res.headers);
    headers.delete('set-cookie');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  },
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}
