// ردیف ۲۱۶ — هماهنگی و سرعتِ حضور مدرسه در همهٔ پنل‌های مالک:
//   PR-01  ثابت‌های زمان‌بندی سرور مدرسه: نظرسنجی ۳۰ ثانیه و تازه‌سازی رسید حداکثر هر ۲ دقیقه؛
//          هر دو با هم باید زیر پنجرهٔ حضور ۵ دقیقه‌ای پنل جا شوند.
//   PR-02  رفتار واقعی writeAck روی صندوقچهٔ محلی: رسید بی‌تغییر در پنجره نوشته نمی‌شود،
//          پس از ACK_REFRESH_MS دوباره نوشته می‌شود (زنده‌بودن)، و تغییر محتوا فوری می‌رود.
//   PR-03  پنل مالک فقط یک تعریف از پنجرهٔ حضور دارد (schoolPresenceWindow) و داشبورد و
//          صفحهٔ مدارس هر دو از همان استفاده می‌کنند؛ هیچ «۲۵ دقیقه»ای نمانده باشد و
//          صفحه‌های رجیستری تازه‌سازی خودکار ۲۰ ثانیه‌ای داشته باشند.
// خط آخر: PRESENCE-216-OK checks=N | PRESENCE-216-FAIL failures=N
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.join(__dirname, '..');
const sr = require(path.join(ROOT, 'server', 'school-registry.js'));
const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const { startStub } = require('./lib/s3-stub');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 4).join(' | ')); }
}

const WINDOW_MS = 5 * 60_000; // schoolPresenceWindow در پنل مالک

(async () => {
  await check('PR-01 ثابت‌های زمان‌بندی زیر پنجرهٔ حضورند', async () => {
    assert.strictEqual(sr.INTERVAL_MS, 30_000);
    assert.strictEqual(sr.ACK_REFRESH_MS, 2 * 60_000);
    assert.ok(sr.ACK_REFRESH_MS < WINDOW_MS, 'تازه‌سازی رسید باید زودتر از بسته‌شدن پنجرهٔ حضور باشد');
    assert.ok(sr.INTERVAL_MS + sr.ACK_REFRESH_MS < WINDOW_MS, 'بدترین تأخیر زنده‌بودن باید زیر پنجره باشد');
  });

  await check('PR-02 writeAck: حذف تکراری، تازه‌سازی دوره‌ای، تغییر فوری', async () => {
    const S = await startStub({ accessKey: 'ak-p', secret: 'sk-presence-216', bucket: 'payesh-presence' });
    try {
      const cfg = s3mem.normalize(S.cfg);
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr216-'));
      const store = openStore(path.join(dir, 'payesh.sqlite'));
      s3mem.usingMeta(store).set(Object.assign({}, cfg));
      store.setMeta('schools:bound', { school_id: 's-216', instance: 'i-216' });
      const t0 = 1_800_000_000_000;
      assert.strictEqual(await sr.writeAck(store, { instance: 'i-216', version: '1', now: t0, force: true }), true);
      assert.strictEqual(await sr.writeAck(store, { instance: 'i-216', version: '1', now: t0 + 60_000 }), false, 'بی‌تغییر در پنجره نباید بنویسد');
      assert.strictEqual(await sr.writeAck(store, { instance: 'i-216', version: '2', now: t0 + 61_000 }), true, 'تغییر محتوا فوری نوشته می‌شود');
      assert.strictEqual(await sr.writeAck(store, { instance: 'i-216', version: '2', now: t0 + 61_000 + sr.ACK_REFRESH_MS - 1 }), false);
      assert.strictEqual(await sr.writeAck(store, { instance: 'i-216', version: '2', now: t0 + 61_000 + sr.ACK_REFRESH_MS }), true, 'پس از ACK_REFRESH_MS زنده‌بودن تازه می‌شود');
      const ack = sr.open(cfg.secret, sr.K.ack, JSON.parse(await s3mem.get(cfg, cfg.prefix + sr.DIR.ack + 's-216.json'))).plain;
      assert.strictEqual(ack.school_id, 's-216');
      assert.strictEqual(Date.parse(ack.at), t0 + 61_000 + sr.ACK_REFRESH_MS);
      try { store.close(); } catch (e) { /* noop */ }
      fs.rmSync(dir, { recursive: true, force: true });
    } finally { try { await S.close(); } catch (e) { /* noop */ } }
  });

  await check('PR-03 پنل مالک: یک پنجرهٔ حضور برای همهٔ نماها + تازه‌سازی خودکار', async () => {
    const reg = fs.readFileSync(path.join(ROOT, 'apps/payesh/owner/lib/src/schools/school_registry.dart'), 'utf8');
    const dash = fs.readFileSync(path.join(ROOT, 'apps/payesh/owner/lib/src/pages/dashboard_d2.dart'), 'utf8');
    const schools = fs.readFileSync(path.join(ROOT, 'apps/payesh/owner/lib/src/schools/schools_section.dart'), 'utf8');
    assert.ok(reg.includes('const Duration schoolPresenceWindow = Duration(minutes: 5);'));
    assert.strictEqual((reg.match(/schoolPresenceWindow = Duration/g) || []).length, 1, 'فقط یک تعریف');
    assert.ok(dash.includes('static const Duration fresh = schoolPresenceWindow;'));
    assert.ok(schools.includes('DateTime.now().difference(at) < schoolPresenceWindow'));
    assert.ok(!schools.includes('minutes: 25'), 'پنجرهٔ ۲۵ دقیقه‌ای دروغین نباید بماند');
    assert.ok(schools.includes('Timer.periodic(const Duration(seconds: 20)'), 'تازه‌سازی خودکار صفحه‌های رجیستری');
    assert.ok(schools.includes('_autoRefresh?.cancel()'));
  });

  console.log(failures.length ? `PRESENCE-216-FAIL failures=${failures.length}` : `PRESENCE-216-OK checks=${checks}`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); console.log('PRESENCE-216-FAIL failures=1'); process.exit(1); });
