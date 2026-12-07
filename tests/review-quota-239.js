'use strict';
/* ردیف ۲۳۹-الف: دوام «بررسی مدیر» و مکان‌نمای همگام‌سازی در برابر خطای
   حافظهٔ دستگاه (localStorage پر/محدود). الگوی استخراج: همان vm-slice
   بازتولید رسمی (repro-quota-before-fix.cjs) — ولی این آزمون رفتارِ
   «پس از رفع» را ثابت می‌کند، نه وجود اشکال. */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const appSrc = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
let passed = 0, failed = 0;
const A = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + ' — ' + (e && e.message)); }
};

function slice(fromMarker, toMarker) {
  const a = appSrc.indexOf(fromMarker);
  const b = appSrc.indexOf(toMarker, a);
  assert.ok(a > 0 && b > a, 'markers: ' + fromMarker.slice(0, 40));
  return appSrc.slice(a, b);
}

/* کانتکست مشابه بازتولید رسمی: S با صف حاوی یک ردیفِ رد‌شونده */
function makeCtx(opts) {
  const S = {
    queue: [{ uid: 'synthetic-rejection', type: 'put', collection: 'attendance', data: { status: 'present' } }],
    review: [], data: {}, syncing: false,
    reviewStorageError: false, queueSaving: false, queueStorageError: false,
  };
  const c = {
    S, _stateBlocked: false, PHONE_MODE: false, BUNDLED: false,
    outboxInstance: async () => null,
    api: async () => ({
      ok: true, applied: [],
      /* رد پویا: اولین opِ همین صف — هر flush همان اولین را رد می‌کند */
      rejected: opts && opts.noRejection ? [] : (S.queue.length ? [{ uid: S.queue[0].uid, error: 'role_denied' }] : []),
      conflicts: opts && opts.conflicts ? [{ uid: 'synthetic-rejection', conflict_id: 7, collection: 'attendance', id: 3, server_version: 2, server: { id: 3 } }] : [],
    }),
    saveQueue: async () => true,
    saveCache() {}, markInflight: async () => {}, ackMany: async () => {}, failMany: async () => {},
    remapLocal() {}, pushQueueToOutbox: async () => 0,
    toast() {}, fa: String,
    Map, Set, Error, Date, Number, String, Array, Object, Boolean, JSON, Promise,
  };
  /* کد واقعی تازه (saveReview/pushReview/flushQueue) تزریق می‌شود — نه سیم‌کشی آزمون */
  vm.createContext(c);
  vm.runInContext(slice('async function flushQueue()', 'async function pushQueueToOutbox()') +
    slice('function saveReview()', '/* F‑01: پاک‌سازی یک‌بارهٔ رمزهای خام'), c);
  c.__toasts = [];
  c.toast = (m) => c.__toasts.push(m);
  return c;
}

async function main() {
  console.log('REVIEW-QUOTA-239');
  await A('FA-01 حافظهٔ پر در saveReview: flush نمی‌شکند و ردشده در صف تسویه می‌شود', async () => {
    const c = makeCtx();
    const r = await c.flushQueue();
    assert.equal(c.S.queue.length, 0, 'ردشده از صف بیرون آمده');
    assert.equal(c.S.review.length, 1, 'دقیقاً یک ردیف بررسی');
    assert.equal(c.S.reviewStorageError, true, 'پرچم روشن');
    assert.ok(c.__toasts.length >= 1, 'کاربر خبردار شده');
    assert.equal(r.pushed, 0);
  });
  await A('FA-02 تلاش دوباره با همان uid: ردیف بررسی تکراری نمی‌سازد', async () => {
    const c = makeCtx();
    await c.flushQueue();
    c.S.queue.push({ uid: 'synthetic-rejection', type: 'put', collection: 'attendance', data: { status: 'absent' } });
    await c.flushQueue();
    assert.equal(c.S.review.length, 1, 'بدون ردیف تکراری');
  });
  await A('FA-03 حافظه سالم شد: پرچم خطا خاموش می‌شود', async () => {
    const c = makeCtx();
    await c.flushQueue();
    assert.equal(c.S.reviewStorageError, true);
    /* حافظه سالم می‌شود: شیم محلی localStorage روی همان کانتکست می‌نشیند */
    const mem = {};
    c.localStorage = { setItem: (k, v) => { mem[k] = v; }, getItem: (k) => (k in mem ? mem[k] : null), removeItem: (k) => { delete mem[k]; } };
    c.S.queue.push({ uid: 'synthetic-rejection-2', type: 'put', collection: 'attendance', data: {} });
    await c.flushQueue();
    assert.equal(c.S.reviewStorageError, false, 'پرچم با موفقیت reset شد');
    assert.equal(c.S.review.length, 2, 'ردیف دوم هم ثبت شد');
  });
  await A('FA-04 تعارض با حافظهٔ پر: یک ردیف، صف تسویه، سرور در کش', async () => {
    const c = makeCtx({ conflicts: true, noRejection: true });
    await c.flushQueue();
    assert.equal(c.S.queue.length, 0);
    assert.equal(c.S.review.length, 1);
    assert.equal(c.S.review[0].kind, 'conflict');
    assert.equal(c.S.review[0].conflict_id, 7);
    assert.ok(c.S.data.attendance && c.S.data.attendance.get(3), 'نسخهٔ سرور در کش نشسته');
  });
  await A('FA-05 safeStoredArray: JSON خراب/غیرآرایه ⇒ فهرست خالی، نه کرش', async () => {
    const src = slice('function safeStoredArray(', 'S.queue = safeStoredArray');
    const j = (arr) => JSON.stringify(arr);
    const c1 = { localStorage: { getItem: () => '{"corrupt"' }, Array, JSON, Error };
    vm.createContext(c1);
    vm.runInContext(src, c1);
    assert.equal(j(c1.safeStoredArray('payesh.review')), '[]');
    const c2 = { localStorage: { getItem: () => '"not array"' }, Array, JSON, Error };
    vm.createContext(c2);
    vm.runInContext(src, c2);
    assert.equal(j(c2.safeStoredArray('payesh.review')), '[]');
    const c3 = { localStorage: { getItem: () => '[{"uid":"u1"}]' }, Array, JSON, Error };
    vm.createContext(c3);
    vm.runInContext(src, c3);
    assert.equal(j(c3.safeStoredArray('payesh.review')), '[{"uid":"u1"}]');
  });
  await A('FA-06 boot: S.queue/S.review دیگر با JSON.parseِ محافظ‌نشده ساخته نمی‌شوند', async () => {
    assert.ok(!/queue: JSON\.parse\(localStorage/.test(appSrc), 'S.queue پرتاب‌پذیر نمانده');
    assert.ok(!/review: JSON\.parse\(localStorage/.test(appSrc), 'S.review پرتاب‌پذیر نمانده');
    assert.ok(/S\.queue = safeStoredArray\('payesh\.queue'\)/.test(appSrc));
    assert.ok(/S\.review = safeStoredArray\('payesh\.review'\)/.test(appSrc));
  });
  await A('FA-07 مکان‌نمای sync با حافظهٔ پر: نوشتن best-effort بدون پرتاب', async () => {
    const block = slice('if (serverTime && consumed) {', 'saveCache()');
    assert.ok(block.includes('try {'), 'نوشتن payesh.sync_at داخل محافظ است');
    assert.ok(block.includes('payesh.sync_at') && block.includes('payesh.sync_id'));
  });
  await A('FA-08 ردشده و اعمال‌شده در یک دسته: تسویهٔ هر دو از صندوقچه', async () => {
    /* صندوقچهٔ ساختگی: ackMany باید هم op اعمال‌شده و هم ردشده را بگیرد */
    const acked = [];
    const S = {
      queue: [
        { uid: 'op-ok', type: 'put', collection: 'attendance', data: {} },
        { uid: 'op-bad', type: 'put', collection: 'attendance', data: {} },
      ],
      review: [], data: {}, syncing: false, reviewStorageError: false,
    };
    const c = {
      S, _stateBlocked: false, PHONE_MODE: false, BUNDLED: false,
      outboxInstance: async () => ({ recover: async () => {}, markInflight: async () => {}, ackMany: async (u) => acked.push(...u), failMany: async () => {} }),
      api: async () => ({ ok: true, applied: [{ uid: 'op-ok', id: 11, version: 1 }], rejected: [{ uid: 'op-bad', error: 'role_denied' }], conflicts: [] }),
      saveQueue: async () => true, saveCache() {},
      remapLocal() {}, pushQueueToOutbox: async () => 0, toast() {}, fa: String,
      Map, Set, Error, Date, Number, String, Array, Object, Boolean, JSON, Promise,
    };
    vm.createContext(c);
    vm.runInContext(slice('async function flushQueue()', 'async function pushQueueToOutbox()') +
      slice('function saveReview()', '/* F‑01: پاک‌سازی یک‌بارهٔ رمزهای خام'), c);
    c.__toasts = []; c.toast = (m) => c.__toasts.push(m);
    await c.flushQueue();
    assert.equal(c.S.queue.length, 0, 'هر دو تسویه شدند');
    assert.deepEqual(acked.sort(), ['op-bad', 'op-ok'], 'هر دو uid از صندوقچه ACK شدند');
    assert.equal(c.S.review.length, 1);
  });
  console.log('REVIEW-QUOTA-239 passed=' + passed + ' failures=' + failed);
  process.exitCode = failed ? 1 : 0;
}

/* هم‌اجرا مستقل و هم require از tests/run.js (ردیف ۲۳۹-الف — بسته به باتری) */
if (require.main === module) main();
else module.exports = { main };
