'use strict';
/* ═══════════════════════════════════════════════════════════
   ردیف ۱۹۸-F49 — ورود روی سرور اصلیِ دارای مدرسه‌های میزبانی‌شده نباید منتظر صندوقچهٔ کند بماند
     LL-01  صندوقچهٔ کند (۲۰ ثانیه): prepareLogin برای شمارهٔ غیرمدیر حداکثر ~loginPullMs طول می‌کشد.
     LL-02  دریافت در پس‌زمینه ادامه می‌یابد (نسخهٔ محلی تازه می‌شود، ورود بعدی بی‌انتظار).
     LL-03  صندوقچهٔ قطع (ECONNRESET): ورودهای پیاپی (حتی پس از ۱۰ ثانیه) دوباره صندوقچه را نمی‌کوبند (۶۰ ثانیه).
     LL-04  صندوقچهٔ سالم و سریع: مدیر مدرسهٔ تازه همچنان پیدا می‌شود (ردیف ۱۷۳ نمی‌شکند).
   ═══════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const ROOT = path.join(__dirname, '..');
const hosting = require(path.join(ROOT, 'server', 'hosting.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));

let checks = 0; const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'll198-'));

function fakeSchools({ pull }) {
  let reg = { rev: 1, plain: { schools: [] } };
  const s = {
    pulls: 0,
    registry: () => reg,
    boundOf: () => ({ school_id: 's-adefbf8ae8ff' }),
    findManager: (plain, phone) => (plain.schools || []).find(x => x.manager && x.manager.phone === phone) || null,
    cloud: () => ({ prefix: 'p/', secret: 'x' }),
    pullRegistry: async () => { s.pulls++; const r = await pull(); if (r) reg = r; return reg; },
  };
  return s;
}
function host(schools, extra = {}) {
  const store = openStore(path.join(fs.mkdtempSync(path.join(dir, 's-')), 'payesh.sqlite'));
  return hosting.createHost(Object.assign({ store, dataDir: dir, entry: 'x.js', schools, s3mem: {}, auth: {}, instanceId: () => 'i', log: () => {}, env: {}, loginPullMs: 300 }, extra));
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
/* هیچ «خروج بی‌صدا» پذیرفته نیست: کد قدیمی منتظر صندوقچه می‌ماند ⇒ مهلت سخت ۱۰ ثانیه = شکست */
let finished = false;
const deadline = setTimeout(() => { console.log('FAIL deadline — prepareLogin still waiting on the cloud after 10s'); process.exit(1); }, 10_000);
process.on('exit', (c) => { if (!finished && c === 0) { console.log('FAIL exited before all checks finished'); process.exitCode = 1; } });

(async () => {
  await check('LL-01/02 slow cloud: login waits ≤ loginPullMs, pull finishes in background', async () => {
    let release; const later = new Promise(r => { release = r; });
    const sch = fakeSchools({ pull: () => later });
    const h = host(sch);
    const t0 = Date.now();
    const r = await h.prepareLogin({ phone: '09121970001', password: 'x' });
    const dt = Date.now() - t0;
    assert.strictEqual(r, null);
    assert.ok(dt < 1500, 'waited ' + dt + 'ms');
    release({ rev: 2, plain: { schools: [{ id: 's-177dd0b62048', manager: { phone: '09120000000' } }] } });
    await sleep(20);
    assert.strictEqual(sch.registry().rev, 2, 'background pull updated the local registry');
    h.stop();
  });
  await check('LL-03 failing cloud: back off 60s instead of every 10s', async () => {
    const sch = fakeSchools({ pull: async () => { await sleep(50); throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); } });
    const h = host(sch);
    await h.prepareLogin({ phone: '09121970002' }, { now: Date.now() });
    await sleep(80);
    assert.strictEqual(sch.pulls, 1);
    const t0 = Date.now();
    await h.prepareLogin({ phone: '09121970003' }, { now: Date.now() + 15_000 });
    await h.prepareLogin({ phone: '09121970004' }, { now: Date.now() + 45_000 });
    assert.strictEqual(sch.pulls, 1, 'no new pull inside the back-off window');
    assert.ok(Date.now() - t0 < 200);
    await h.prepareLogin({ phone: '09121970005' }, { now: Date.now() + 75_000 });
    assert.strictEqual(sch.pulls, 2, 'retried after the window');
    h.stop();
  });
  await check('LL-04 healthy cloud: new school manager is still found (row 173)', async () => {
    const sch = fakeSchools({ pull: async () => ({ rev: 3, plain: { schools: [{ id: 's-0b1c2d3e4f5a', active: true, manager: { phone: '09142869505', password_hash: 'h' } }] } }) });
    let synced = 0;
    const h = host(sch, { spawn: () => { synced++; return null; } });
    await h.prepareLogin({ phone: '09142869505' });
    assert.strictEqual(sch.pulls, 1);
    assert.ok(sch.registry().plain.schools.length === 1);
    h.stop();
  });
  finished = true; clearTimeout(deadline);
  console.log(`\n${checks} passed, ${failures.length} failed`);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* noop */ }
  process.exit(failures.length ? 1 : 0);
})();
