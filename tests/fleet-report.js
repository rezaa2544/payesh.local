#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   آزمون گزارش‌دهندهٔ ناوگان (server/fleet-report.js)
   ───────────────────────────────────────────────────────────────────
   همه محلی و بدون شبکهٔ بیرونی: یک مانیتور دروغین روی 127.0.0.1 بالا
   می‌آید و payload ارسالی مدرسه را می‌سنجد. بدون وابستگی (npm install نه).

   FR-01  ضربان قلب معتبر ⇒ POST /ingest با هدر x-payesh-ingest و payload درست
   FR-02  رمز اشتباه ⇒ مانیتور ۴۰۱ می‌دهد و reportOnce شکست را نرم برمی‌گرداند
   FR-03  بدون PAYESH_MONITOR_SECRET ⇒ غیرفعال، هیچ درخواستی زده نمی‌شود
   FR-04  مانیتور خاموش/دسترس‌ناپذیر ⇒ fail-soft (خطا برمی‌گردد، throw نمی‌شود)
   FR-05  نگاشت dbStateOf: ready→synced، db=false→error، disk کم→pending
   FR-06  buildPayload فقط شمارش/وضعیت دارد (بدون راز) + فیلدهای extra
   FR-07  نشانی پیش‌فرض = دامنهٔ اختصاصی monitor.payeshschool.ir؛ PAYESH_MONITOR=0 خاموش می‌کند

   خروج: 0 موفق / 1 ناموفق
   ═══════════════════════════════════════════════════════════════════ */
'use strict';
const http = require('http');
const assert = require('assert');
const fleet = require('../server/fleet-report');

let pass = 0, fail = 0;
const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { pass++; results.push('  ✅ ' + name); },
    (e) => { fail++; results.push('  ❌ ' + name + ' — ' + (e && e.message || e)); }
  );
}

/* مانیتور دروغین: رمز را چک می‌کند و payload را نگه می‌دارد. */
function startMockMonitor(secret) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/ingest') {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const got = req.headers['x-payesh-ingest'] || '';
        if (got !== secret) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"ok":false,"error":"unauthorized"}'); }
        let parsed = null; try { parsed = JSON.parse(body); } catch (e) { /* */ }
        seen.push({ headers: req.headers, body: parsed });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true,"seen_at":' + Date.now() + '}');
      });
      return;
    }
    res.writeHead(404); res.end('{}');
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, seen, port: srv.address().port })));
}

const SNAP = {
  name: 'مدرسهٔ نمونه', version: '0.9.111', students: 375, teachers: 24,
  devices: 812, ready: true, checks: { db: true, data_writable: true, disk_free_pct: 42, backup_age_s: 900, mirror_age_s: 120 },
  uptime_s: 86400, relay_state: 'connected', latency_ms: 12, route_level: 0, records_total: 51000, queue_depth: 0, restart_pending: false,
};

(async () => {
  const SECRET = 'test-ingest-secret-0123456789';
  const mock = await startMockMonitor(SECRET);
  const base = 'http://127.0.0.1:' + mock.port;

  await check('FR-01 ضربان قلب معتبر به مانیتور می‌رسد', async () => {
    const fr = fleet.create({ monitorUrl: base, secret: SECRET, schoolId: 'school-01', getSnapshot: () => SNAP, log: () => {} });
    const r = await fr.reportOnce();
    assert.strictEqual(r.ok, true, 'reportOnce باید موفق باشد: ' + JSON.stringify(r));
    assert.strictEqual(mock.seen.length, 1, 'مانیتور باید یک درخواست ببیند');
    const p = mock.seen[0].body;
    assert.strictEqual(p.school_id, 'school-01');
    assert.strictEqual(p.students, 375);
    assert.strictEqual(p.users_active, 812, 'devices باید به users_active نگاشت شود');
    assert.strictEqual(p.db_state, 'synced', 'ready=true ⇒ synced');
    assert.strictEqual(p.version, '0.9.111');
    assert.strictEqual(mock.seen[0].headers['x-payesh-ingest'], SECRET, 'هدر رمز باید برود');
  });

  await check('FR-02 رمز اشتباه ⇒ ۴۰۱ و شکست نرم (بدون throw)', async () => {
    const fr = fleet.create({ monitorUrl: base, secret: 'wrong-secret-xxxxxxxxxxxx', schoolId: 'school-02', getSnapshot: () => SNAP, log: () => {} });
    const r = await fr.reportOnce();
    assert.strictEqual(r.ok, false, 'باید ناموفق باشد');
    assert.strictEqual(r.status, 401, 'مانیتور ۴۰۱ داد');
    assert.strictEqual(mock.seen.length, 1, 'درخواست با رمز اشتباه در seen ثبت نمی‌شود');
  });

  await check('FR-03 بدون رمز ⇒ غیرفعال، هیچ درخواستی نمی‌رود', async () => {
    const before = mock.seen.length;
    const fr = fleet.create({ monitorUrl: base, secret: '', schoolId: 'school-03', getSnapshot: () => SNAP, log: () => {} });
    assert.strictEqual(fr.enabled(), false, 'بدون secret باید غیرفعال باشد');
    const r = await fr.reportOnce();
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'disabled');
    assert.strictEqual(mock.seen.length, before, 'هیچ درخواست جدیدی نباید برود');
  });

  await check('FR-04 مانیتور خاموش ⇒ fail-soft', async () => {
    const dead = fleet.create({ monitorUrl: 'http://127.0.0.1:1', secret: SECRET, schoolId: 'school-04', getSnapshot: () => SNAP, log: () => {} });
    let threw = false, r;
    try { r = await dead.reportOnce(); } catch (e) { threw = true; }
    assert.strictEqual(threw, false, 'هرگز نباید throw کند');
    assert.strictEqual(r.ok, false, 'باید ناموفق باشد');
    assert.ok(r.error, 'خطا باید ثبت شود');
  });

  await check('FR-05 نگاشت dbStateOf', () => {
    assert.strictEqual(fleet.dbStateOf({ ready: true }), 'synced');
    assert.strictEqual(fleet.dbStateOf({ ready: false, checks: { db: false } }), 'error');
    assert.strictEqual(fleet.dbStateOf({ ready: false, checks: { db: true, data_writable: false } }), 'error');
    assert.strictEqual(fleet.dbStateOf({ ready: false, checks: { db: true, data_writable: true, disk_free_pct: 2 } }), 'pending');
    assert.strictEqual(fleet.dbStateOf(null), 'unknown');
  });

  await check('FR-06 buildPayload فقط شمارش دارد + extra', () => {
    const fr = fleet.create({ monitorUrl: base, secret: SECRET, schoolId: 'school-06', getSnapshot: () => SNAP, log: () => {} });
    const p = fr.buildPayload(SNAP);
    // فیلدهای هویتی/حساس نباید بروند
    for (const bad of ['password', 'secret', 'token', 'phone', 'hash']) {
      assert.ok(!(bad in p), 'فیلد حساس ' + bad + ' نباید در payload باشد');
    }
    assert.ok(p.extra && typeof p.extra.disk_free_pct === 'number', 'extra باید disk_free_pct داشته باشد');
    assert.strictEqual(p.extra.records_total, 51000);
    const json = JSON.stringify(p);
    assert.ok(json.length < 32 * 1024, 'payload باید کوچک بماند');
  });

  await check('FR-07 نشانی پیش‌فرض دامنهٔ اختصاصی است؛ PAYESH_MONITOR=0 خاموش می‌کند', () => {
    const fr = fleet.create({ secret: SECRET, schoolId: 'school-07', getSnapshot: () => SNAP, log: () => {} });
    assert.strictEqual(fr.status().url, 'https://monitor.payeshschool.ir', 'پیش‌فرض باید دامنهٔ اختصاصی باشد (workers.dev فیلتر است)');
    assert.strictEqual(fr.enabled(), true, 'با رمز و schoolId فعال است');
    const prev = process.env.PAYESH_MONITOR;
    try {
      process.env.PAYESH_MONITOR = '0';
      assert.strictEqual(fr.enabled(), false, 'کلید خاموش باید کار کند');
    } finally { if (prev === undefined) delete process.env.PAYESH_MONITOR; else process.env.PAYESH_MONITOR = prev; }
  });

  mock.srv.close();
  console.log(results.join('\n'));
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
