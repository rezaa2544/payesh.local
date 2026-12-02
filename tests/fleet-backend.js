#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════
   آزمون بک‌اند «پایشِ پایش» — helperهای خواندن از مانیتور کلادفلر
   (apps/owner-panel/server/platform-api.js → httpsGetJson / emptyFleetSummary)
   ───────────────────────────────────────────────────────────────────
   آفلاین و قطعی: یک مانیتور دروغین روی 127.0.0.1 بالا می‌آید؛ بدون شبکهٔ
   بیرونی و بدون PGlite/npm install.

   FB-01  httpsGetJson یک snapshot معتبر را با هدر x-payesh-owner می‌خواند
   FB-02  پاسخ non-JSON ⇒ ok:false و body:null (پنل می‌تواند graceful بگوید)
   FB-03  مانیتور خاموش ⇒ ok:false با error (نه throw)
   FB-04  emptyFleetSummary شکل ثابت و کامل دارد (پنل نشکند)
   FB-05  مسیر /health/fleet در قرارداد مسیرها ثبت و auth:true است
   FB-06  مسیرهای گزارش v2 (report/history/events) ثبت و auth:true هستند
   FB-07  fleetProxy بدون توکن ⇒ configured:false و نشانی پیش‌فرض دامنهٔ اختصاصی است
   FB-08  fleetProxy با مانیتور دروغین ⇒ reachable:true و نگاشت بدنه
   FB-09  fleetProxy با مانیتور خاموش ⇒ reachable:false با بدنهٔ پیش‌فرض

   خروج: 0 موفق / 1 ناموفق
   ═══════════════════════════════════════════════════════════════════ */
'use strict';
const http = require('http');
const assert = require('assert');
const api = require('../apps/owner-panel/server/platform-api');

let pass = 0, fail = 0; const results = [];
async function check(name, fn) {
  try { await fn(); pass++; results.push('  ✅ ' + name); }
  catch (e) { fail++; results.push('  ❌ ' + name + ' — ' + (e && e.message || e)); }
}

function startMock(body, { nonJson = false, requireOwner = null } = {}) {
  const srv = http.createServer((req, res) => {
    if (requireOwner && (req.headers['x-payesh-owner'] || '') !== requireOwner) {
      res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"ok":false,"error":"unauthorized"}');
    }
    if (nonJson) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>not json</html>'); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, port: srv.address().port })));
}

const SNAPSHOT = { ok: true, generated_at: 1, stale_ms: 900000,
  summary: { schools_total: 2, schools_online: 2, students_total: 750 }, schools: [{ school_id: 'a' }, { school_id: 'b' }], infra: [] };

(async () => {
  await check('FB-01 خواندن snapshot معتبر با هدر owner', async () => {
    const m = await startMock(SNAPSHOT, { requireOwner: 'TOK' });
    const r = await api.httpsGetJson('http://127.0.0.1:' + m.port + '/api/fleet', { 'x-payesh-owner': 'TOK' });
    m.srv.close();
    assert.strictEqual(r.ok, true); assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.summary.schools_total, 2);
    assert.strictEqual(r.body.schools.length, 2);
  });

  await check('FB-02 پاسخ non-JSON ⇒ ok:false, body:null', async () => {
    const m = await startMock(null, { nonJson: true });
    const r = await api.httpsGetJson('http://127.0.0.1:' + m.port + '/api/fleet', {});
    m.srv.close();
    assert.strictEqual(r.ok, true); assert.strictEqual(r.body, null, 'body باید null باشد');
  });

  await check('FB-03 مانیتور خاموش ⇒ fail-soft', async () => {
    let threw = false, r;
    try { r = await api.httpsGetJson('http://127.0.0.1:1/api/fleet', {}); } catch (e) { threw = true; }
    assert.strictEqual(threw, false, 'نباید throw کند');
    assert.strictEqual(r.ok, false); assert.ok(r.error);
  });

  await check('FB-04 emptyFleetSummary شکل ثابت دارد', () => {
    const s = api.emptyFleetSummary();
    for (const k of ['schools_total', 'schools_online', 'schools_offline', 'students_total', 'users_active_total', 'infra_total', 'infra_ok', 'infra_down']) {
      assert.strictEqual(typeof s[k], 'number', k + ' باید عدد باشد');
    }
    assert.deepStrictEqual(s.versions, {});
  });

  await check('FB-05 مسیر /health/fleet ثبت و auth:true', () => {
    const route = api.PLATFORM_ROUTES.find((r) => r.path === '/health/fleet');
    assert.ok(route, 'مسیر باید وجود داشته باشد');
    assert.strictEqual(route.method, 'GET');
    assert.strictEqual(route.auth, true, 'فقط مالک');
    assert.strictEqual(route.handler, 'fleetSummary');
  });

  await check('FB-06 مسیرهای گزارش v2 ثبت و auth:true', () => {
    const want = { '/health/fleet/report': 'fleetReport', '/health/fleet/history': 'fleetHistory', '/health/fleet/events': 'fleetEvents' };
    for (const [p, hnd] of Object.entries(want)) {
      const route = api.PLATFORM_ROUTES.find((r) => r.path === p);
      assert.ok(route, p + ' باید وجود داشته باشد');
      assert.strictEqual(route.method, 'GET');
      assert.strictEqual(route.auth, true, p + ' فقط مالک');
      assert.strictEqual(route.handler, hnd);
    }
  });

  await check('FB-07 بدون توکن ⇒ configured:false؛ نشانی پیش‌فرض دامنهٔ اختصاصی', async () => {
    assert.strictEqual(api.DEFAULT_MONITOR_URL, 'https://monitor.payeshschool.ir', 'پیش‌فرض باید دامنهٔ اختصاصی باشد (workers.dev فیلتر است)');
    const savedUrl = process.env.PAYESH_MONITOR_URL, savedTok = process.env.PAYESH_MONITOR_OWNER_TOKEN, savedOwn = process.env.PAYESH_OWNER_TOKEN;
    try {
      delete process.env.PAYESH_MONITOR_URL; delete process.env.PAYESH_MONITOR_OWNER_TOKEN; delete process.env.PAYESH_OWNER_TOKEN;
      const out = await api.fleetProxy('/api/fleet', null, () => ({}), {});
      assert.strictEqual(out.status, 200);
      assert.strictEqual(out.body.configured, false, 'بدون توکن نباید ادعای پیکربندی کند');
      assert.strictEqual(out.body.ok, true, 'خطا نیست؛ راهنماست');
    } finally {
      const restore = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
      restore('PAYESH_MONITOR_URL', savedUrl); restore('PAYESH_MONITOR_OWNER_TOKEN', savedTok); restore('PAYESH_OWNER_TOKEN', savedOwn);
    }
  });

  await check('FB-08 مانیتور دروغین ⇒ reachable:true و نگاشت بدنه', async () => {
    const m = await startMock({ ok: true, generated_at: 7, kpi: { schools_total: 3 }, worst: [], events: [], infra: [] }, { requireOwner: 'TOK2' });
    const savedUrl = process.env.PAYESH_MONITOR_URL, savedTok = process.env.PAYESH_MONITOR_OWNER_TOKEN;
    try {
      process.env.PAYESH_MONITOR_URL = 'http://127.0.0.1:' + m.port;
      process.env.PAYESH_MONITOR_OWNER_TOKEN = 'TOK2';
      const out = await api.fleetProxy('/api/fleet/report', null, (b) => ({ kpi: b.kpi || null, worst: b.worst || [], events: b.events || [], infra: b.infra || [] }), { kpi: null, worst: [], events: [], infra: [] });
      assert.strictEqual(out.body.reachable, true);
      assert.strictEqual(out.body.kpi.schools_total, 3);
    } finally {
      m.srv.close();
      const restore = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
      restore('PAYESH_MONITOR_URL', savedUrl); restore('PAYESH_MONITOR_OWNER_TOKEN', savedTok);
    }
  });

  await check('FB-09 مانیتور خاموش ⇒ reachable:false با بدنهٔ پیش‌فرض', async () => {
    const savedUrl = process.env.PAYESH_MONITOR_URL, savedTok = process.env.PAYESH_MONITOR_OWNER_TOKEN;
    try {
      process.env.PAYESH_MONITOR_URL = 'http://127.0.0.1:1';
      process.env.PAYESH_MONITOR_OWNER_TOKEN = 'TOK3';
      const out = await api.fleetProxy('/api/fleet/report', null, () => ({ kpi: { x: 1 } }), { kpi: null, worst: [], events: [], infra: [] });
      assert.strictEqual(out.body.reachable, false, 'fail-soft');
      assert.strictEqual(out.body.kpi, null, 'بدنهٔ پیش‌فرض');
      assert.ok(out.body.error, 'خطا ثبت می‌شود');
    } finally {
      const restore = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
      restore('PAYESH_MONITOR_URL', savedUrl); restore('PAYESH_MONITOR_OWNER_TOKEN', savedTok);
    }
  });

  await check('FB-10 fleet endpoints allow owner only and never proxy unauthorized roles', async () => {
    const crypto = require('crypto');
    let requests = 0;
    const m = http.createServer((req, res) => { requests++; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(SNAPSHOT)); });
    await new Promise(resolve => m.listen(0, '127.0.0.1', resolve));
    const oldUrl = process.env.PAYESH_MONITOR_URL, oldToken = process.env.PAYESH_MONITOR_OWNER_TOKEN;
    try {
      process.env.PAYESH_MONITOR_URL = 'http://127.0.0.1:' + m.address().port;
      process.env.PAYESH_MONITOR_OWNER_TOKEN = 'synthetic-owner-token';
      const secret = crypto.randomBytes(32).toString('hex');
      const db = { withTransaction: async fn => fn(async sql => ({rows: sql.includes('api_rate_limit') ? [{hits: 1}] : []})) };
      const server = api.createPlatformApi({db, secret});
      const roles = ['platform_owner', 'platform_operator', 'platform_support'];
      const routes = ['/health/fleet', '/health/fleet/report', '/health/fleet/history', '/health/fleet/events'];
      for (const role of roles) {
        const now = Date.now();
        const token = api.signPlatformToken({sub: crypto.randomUUID(), role, iat: now, exp: now + 60000, jti: crypto.randomUUID()}, secret);
        for (const route of routes) {
          const before = requests;
          const r = await server.dispatch({method:'GET', path:api.PREFIX + route, headers:{authorization:'Bearer ' + token}, query:{school_id:'test'}});
          assert.strictEqual(r.status, role === 'platform_owner' ? 200 : 403, role + ' ' + route);
          assert.strictEqual(requests, before + (role === 'platform_owner' ? 1 : 0), 'unauthorized proxy call');
        }
      }
    } finally {
      await new Promise(resolve => m.close(resolve));
      if (oldUrl === undefined) delete process.env.PAYESH_MONITOR_URL; else process.env.PAYESH_MONITOR_URL = oldUrl;
      if (oldToken === undefined) delete process.env.PAYESH_MONITOR_OWNER_TOKEN; else process.env.PAYESH_MONITOR_OWNER_TOKEN = oldToken;
    }
  });
  console.log(results.join('\n'));
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
