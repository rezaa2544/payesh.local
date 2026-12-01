'use strict';
/* ═══════════════════════════════════════════════════════════════════
   گزارش‌دهندهٔ ناوگان (Fleet heartbeat) — «پایشِ پایش»
   ───────────────────────────────────────────────────────────────────
   سرور هر مدرسه هر چند دقیقه یک بار یک «ضربان قلب» کوچک و بدون دادهٔ
   حساس به سرویس مانیتور کلادفلر (payesh-monitor) می‌فرستد تا پنل مالک
   وضعیت واقعی و زندهٔ کل ناوگان را نشان دهد.

   اصل‌های سخت:
     • خروجی و بدون نیاز به بازکردن پورت (CGNAT-friendly) — مثل رله.
     • fail-soft: اگر مانیتور در دسترس نبود یا خطا داد، هیچ‌وقت سرور مدرسه
       را مختل نمی‌کند؛ فقط یک تلاش ناموفق ثبت می‌شود و بعدی ادامه می‌یابد.
     • خاموش به‌پیش‌فرض: بدون PAYESH_MONITOR_SECRET هیچ کاری نمی‌کند ⇒ نصب
       موجود رفتارش عوض نمی‌شود (ارتقا، نه خراب‌کاری). نشانی پیش‌فرض، دامنهٔ
       اختصاصی مانیتور است (workers.dev در ایران فیلتر است — گزارش کلادفلر §۲).
     • بدون وابستگی خارجی: از ماژول https/http خودِ Node استفاده می‌کند، نه
       fetch جهانی (سازگاری با Node قدیمی ویندوز ۷).
     • هیچ رازی در payload نیست: فقط شمارش‌ها و وضعیت‌ها (مثل /metrics).

   PAYESH_MONITOR_URL      نشانی سرویس (پیش‌فرض https://monitor.payeshschool.ir)
   PAYESH_MONITOR_SECRET   همان INGEST_SECRET سمت Worker (هدر x-payesh-ingest)
   PAYESH_MONITOR_EVERY_MS فاصلهٔ ارسال (پیش‌فرض ۳۰۰۰۰۰ = ۵ دقیقه)
   PAYESH_MONITOR=0        خاموش کردن کامل
   ═══════════════════════════════════════════════════════════════════ */
const http = require('http');
const https = require('https');
const { URL } = require('url');

const DEFAULT_EVERY_MS = 5 * 60 * 1000;
/* دامنهٔ اختصاصی مانیتور (گزارش کلادفلر §۲) — workers.dev در ایران فیلتر است. */
const DEFAULT_URL = 'https://monitor.payeshschool.ir';
const TIMEOUT_MS = 15000;
const MAX_BYTES = 32 * 1024;

/* ارسال یک payload کوچک با ماژول http/https (بدون fetch جهانی). */
function postJson(target, headers, payload) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(target); } catch (e) { return resolve({ ok: false, error: 'bad_url' }); }
    const lib = u.protocol === 'http:' ? http : https;
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const req = lib.request({
      method: 'POST',
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: (u.pathname || '/') + (u.search || ''),
      headers: Object.assign({
        'content-type': 'application/json; charset=utf-8',
        'content-length': body.length,
      }, headers),
      timeout: TIMEOUT_MS,
    }, (res) => {
      let chunks = 0, buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { chunks += d.length; if (buf.length < 2048) buf += d; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: buf.slice(0, 512) }));
    });
    req.on('timeout', () => { try { req.destroy(new Error('timeout')); } catch (e) { /* noop */ } });
    req.on('error', (e) => resolve({ ok: false, error: String(e && e.message || e).slice(0, 120) }));
    try { req.write(body); req.end(); } catch (e) { resolve({ ok: false, error: 'write_failed' }); }
  });
}

/* نگاشت وضعیت پایگاه/آمادگی به یک برچسب خوانا برای پنل. */
function dbStateOf(snap) {
  if (!snap || typeof snap !== 'object') return 'unknown';
  const c = snap.checks || {};
  if (snap.ready === true) return 'synced';
  if (c.db === false) return 'error';
  if (c.data_writable === false) return 'error';
  if (typeof c.disk_free_pct === 'number' && c.disk_free_pct < 5) return 'pending';
  return 'pending';
}

function create(opts) {
  const o = opts || {};
  const log = o.log || (() => {});
  const getSnapshot = typeof o.getSnapshot === 'function' ? o.getSnapshot : () => ({});
  const monitorUrl = (o.monitorUrl || process.env.PAYESH_MONITOR_URL || DEFAULT_URL).replace(/\/+$/, '');
  const secret = o.secret || process.env.PAYESH_MONITOR_SECRET || '';
  const everyMs = Number(o.intervalMs || process.env.PAYESH_MONITOR_EVERY_MS || DEFAULT_EVERY_MS) || DEFAULT_EVERY_MS;
  const schoolId = () => String(o.schoolId || (typeof o.instanceId === 'function' ? o.instanceId() : '') || '');

  let timer = null, started = false, inflight = false;
  const last = { ok: null, status: 0, error: null, at: 0, attempts: 0 };

  const enabled = () => process.env.PAYESH_MONITOR !== '0'
    && !!monitorUrl && /^https?:\/\//i.test(monitorUrl) && !!secret && !!schoolId();

  /* ساخت payload از snapshot زندهٔ سرور (فقط شمارش/وضعیت، بدون دادهٔ هویتی). */
  function buildPayload(snap) {
    const s = snap || {};
    const out = {
      school_id: schoolId(),
      name: String(s.name || '').slice(0, 120),
      version: String(s.version || '').slice(0, 40),
      students: Number(s.students) || 0,
      teachers: Number(s.teachers) || 0,
      users_active: Number(s.users_active != null ? s.users_active : s.devices) || 0,
      db_state: dbStateOf(s),
      uptime_s: Number(s.uptime_s) || 0,
      relay_state: String(s.relay_state || 'unknown').slice(0, 20),
      latency_ms: Number(s.latency_ms) || 0,
      region: String(s.region || process.env.PAYESH_REGION || '').slice(0, 40),
    };
    const extra = {};
    const checks = (s.checks && typeof s.checks === 'object') ? s.checks : {};
    const pick = (k) => (s[k] !== undefined && s[k] !== null) ? s[k] : (checks[k] !== undefined && checks[k] !== null ? checks[k] : undefined);
    for (const k of ['disk_free_pct', 'backup_age_s', 'mirror_age_s']) {
      const v = pick(k); if (v !== undefined) extra[k] = v;
    }
    for (const k of ['queue_depth', 'route_level', 'records_total', 'restart_pending', 'central']) {
      if (s[k] !== undefined && s[k] !== null) extra[k] = s[k];
    }
    if (Object.keys(extra).length) out.extra = extra;
    return out;
  }

  async function reportOnce() {
    if (!enabled()) { last.error = 'disabled'; return { ok: false, error: 'disabled' }; }
    if (inflight) return { ok: false, error: 'inflight' };
    inflight = true;
    last.attempts++;
    try {
      let snap = {};
      try { snap = (await getSnapshot()) || {}; } catch (e) { snap = {}; }
      const payload = buildPayload(snap);
      const body = JSON.stringify(payload);
      if (body.length > MAX_BYTES) { last.ok = false; last.error = 'payload_too_large'; return { ok: false, error: 'payload_too_large' }; }
      const res = await postJson(monitorUrl + '/ingest', { 'x-payesh-ingest': secret }, payload);
      last.ok = !!res.ok; last.status = res.status || 0; last.error = res.error || (res.ok ? null : 'http_' + (res.status || 0)); last.at = Date.now();
      log(res.ok ? 'info' : 'warn', res.ok ? 'sent' : 'send_failed', { status: last.status, error: last.error });
      return { ok: !!res.ok, status: last.status, error: last.error };
    } catch (e) {
      last.ok = false; last.error = String(e && e.message || e).slice(0, 120); last.at = Date.now();
      return { ok: false, error: last.error };
    } finally { inflight = false; }
  }

  function start() {
    if (started) return { started: true, enabled: enabled() };
    started = true;
    if (!enabled()) { log('info', 'disabled', { reason: 'no PAYESH_MONITOR_SECRET or no school id' }); return { started: true, enabled: false }; }
    // تلاش زودهنگام، سپس زمان‌بندی; هیچ‌وقت همزمان اجرا نشود.
    setTimeout(() => { reportOnce().catch(() => {}); }, 3000);
    timer = setInterval(() => { reportOnce().catch(() => {}); }, Math.max(30000, everyMs));
    if (timer && timer.unref) timer.unref();
    log('info', 'started', { url: monitorUrl, every_ms: everyMs });
    return { started: true, enabled: true };
  }

  function stop() {
    started = false;
    if (timer) { clearInterval(timer); timer = null; }
  }

  function status() {
    return { enabled: enabled(), started, url: monitorUrl || null, every_ms: everyMs, last: Object.assign({}, last) };
  }

  return { start, stop, reportOnce, status, enabled, buildPayload, _postJson: postJson };
}

module.exports = { create, dbStateOf, postJson };
