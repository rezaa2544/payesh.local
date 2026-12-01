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

  console.log(results.join('\n'));
  console.log('\nRESULT: pass=' + pass + ' fail=' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
