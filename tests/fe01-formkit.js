// ردیف/FE-01 — ابزارهای فرم‌کیت سمت کلاینت (client/formkit.js)
//
//   FK-01  debounce: پس از «سکوت» یک‌بار صدا می‌زند با آخرین آرگومان‌ها؛ pending حین انتظار؛ cancel()
//   FK-02  debounce: فراخوانی‌های پشت‌سرهم تنها یک اجرا می‌سازند (۱۱ ورودی پیاپی ⇒ ۱ اجرا)
//   FK-03  stableCache: ساخت بدون scope ⇒ خطا (دامنه اجباری است)
//   FK-04  stableCache: roundtrip set/get و به‌کارگیری دامنهٔ استاندارد
//   FK-05  stableCache: جداسازی مدرسه — دامنهٔ مدرسهٔ ۱ نمی‌تواند دادهٔ مدرسهٔ ۲ را بخواند
//   FK-06  stableCache: جداسازی کاربر — همان مدرسه، دو کاربر؛ دادهٔ هم دیده نمی‌شود
//   FK-07  stableCache: TTL — Entry منقضی برگردانده نمی‌شود و حذف می‌شود؛ allowStale ⇒ stale:true
//   FK-08  stableCache: نسخهٔ ناسازگار ⇒ miss؛ invalidate(key) و invalidateAll() صریح‌اند
//   FK-09  stableCache: Entry خراب (JSON نامعتبر) ⇒ حذف و miss، نه خطا
//   FK-10  stableCache: invalidateAll فقط «همین دامنه» را پاک می‌کند
//   FK-11  runSubmit: قفل/باز شدن موفق؛ فراخوانی دوم هم‌زمان نادیده گرفته می‌شود
//   FK-12  runSubmit: خطا در fn ⇒ باز شدن تضمینی در finally (دکمه برای همیشه قفل نمی‌ماند)
//   FK-13  lockSubmit: disabled و aria-busy و کلاس is-busy روی عنصر؛ unlock بازمی‌گرداند
//   FK-14  typed: تمایز missing / null_not_allowed / wrong_type (نمونهٔ age و bio از ویدیو)
//   FK-15  typed: integer غیرصحیح، enum، فرمت‌ها (phone_ir/iso_date/username)، کلید ناشناخته
//
// خط آخر: FE01-FORMKIT-OK checks=N | FE01-FORMKIT-FAIL failures=N
'use strict';
const assert = require('node:assert');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const fk = require('../client/formkit.js');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.message) || e).slice(0, 300)); }
}

/* localStorage مصنوعی: Map با همان امضا (getItem/setItem/removeItem/length/key) */
function fakeStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(k); },
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    _map: m,
  };
}

(async () => {
  await check('FK-01 debounce: بعد از سکوت با آخرین آرگومان‌ها یک‌بار اجرا می‌شود', async () => {
    const calls = [];
    const d = fk.debounce((v) => calls.push(v), 40);
    assert.strictEqual(d.pending(), false);
    d('a'); d('b'); d('c');
    assert.strictEqual(d.pending(), true);
    assert.deepStrictEqual(calls, []);
    await sleep(80);
    assert.deepStrictEqual(calls, ['c']);
    assert.strictEqual(d.pending(), false);
  });

  await check('FK-02 debounce: ۱۱ ورودی پیاپی ⇒ دقیقاً ۱ اجرا', async () => {
    let n = 0;
    const d = fk.debounce(() => { n += 1; }, 30);
    for (let i = 0; i < 11; i++) d('x' + i);
    await sleep(70);
    assert.strictEqual(n, 1);
    d.cancel();
    assert.strictEqual(d.pending(), false);
  });

  await check('FK-03 stableCache بدون scope ⇒ خطا', () => {
    assert.throws(() => fk.createStableCache(), /scope/);
    assert.throws(() => fk.createStableCache({ scope: '   ' }), /scope/);
  });

  await check('FK-04 stableCache: roundtrip و دامنهٔ استاندارد', () => {
    const storage = fakeStorage();
    let now = 1_000_000;
    const c = fk.createStableCache({ scope: 'school:1|user:42', storage, now: () => now, ttlMs: 1000 });
    assert.strictEqual(c.get('provinces'), null);
    assert.strictEqual(c.set('provinces', { items: ['تهران'] }), true);
    const hit = c.get('provinces');
    assert.deepStrictEqual(hit.value, { items: ['تهران'] });
    assert.strictEqual(hit.stale, false);
    assert.strictEqual(typeof hit.updatedAt, 'number');
    const scope = c.scopeOf(1, 42, 'manager');
    assert.strictEqual(scope, 'school:1|user:42|role:manager');
  });

  await check('FK-05 stableCache: جداسازی مدرسه', () => {
    const storage = fakeStorage();
    const a = fk.createStableCache({ scope: 'school:1|user:7', storage, now: () => 5000 });
    const b = fk.createStableCache({ scope: 'school:2|user:7', storage, now: () => 5000 });
    a.set('terms', ['نوبت اول']);
    assert.deepStrictEqual(b.get('terms'), null, 'school 2 نباید دادهٔ school 1 را ببیند');
    assert.deepStrictEqual(a.get('terms').value, ['نوبت اول']);
    /* هیچ کلید فیزیکی مشترکی هم نیست */
    const keys = [...storage._map.keys()];
    assert.ok(keys.every(k => k.startsWith(a.prefix) || k.startsWith(b.prefix)));
    assert.notStrictEqual(a.prefix, b.prefix);
  });

  await check('FK-06 stableCache: جداسازی کاربر (همان مدرسه)', () => {
    const storage = fakeStorage();
    const u1 = fk.createStableCache({ scope: 'school:1|user:1', storage, now: () => 1 });
    const u2 = fk.createStableCache({ scope: 'school:1|user:2', storage, now: () => 1 });
    u1.set('profile', { name: 'مدیر' });
    assert.strictEqual(u2.get('profile'), null);
  });

  await check('FK-07 stableCache: TTL و allowStale', () => {
    const storage = fakeStorage();
    let now = 1000;
    const c = fk.createStableCache({ scope: 'school:1', storage, now: () => now, ttlMs: 500 });
    c.set('x', 'v');
    now += 499;
    assert.strictEqual(c.get('x').value, 'v');
    now += 2;                                     /* از TTL گذشت */
    assert.strictEqual(c.get('x'), null, 'Entry منقضی نباید برگردانده شود');
    c.set('y', 'v2');
    now += 1000;
    const stale = c.get('y', { allowStale: true });
    assert.strictEqual(stale.stale, true);
    assert.strictEqual(stale.value, 'v2');
  });

  await check('FK-08 stableCache: نسخه‌بندی و ابطال صریح', () => {
    const storage = fakeStorage();
    const v1 = fk.createStableCache({ scope: 's', storage, version: 1, now: () => 1 });
    v1.set('k', 'old');
    const v2 = fk.createStableCache({ scope: 's', storage, version: 2, now: () => 1 });
    assert.strictEqual(v2.get('k'), null, 'نسخهٔ ناسازگار ⇒ miss');
    v1.invalidate('k');
    assert.strictEqual(v1.get('k'), null, 'invalidate صریح');
    v2.set('k', 'new');
    v2.invalidateAll();
    assert.strictEqual(v2.get('k'), null, 'invalidateAll صریح');
  });

  await check('FK-09 stableCache: Entry خراب ⇒ حذف و miss', () => {
    const storage = fakeStorage();
    const c = fk.createStableCache({ scope: 'school:9', storage, now: () => 1 });
    storage._map.set(c.prefix + 'broken', '{not json!!');
    assert.strictEqual(c.get('broken'), null);
    assert.strictEqual(storage._map.has(c.prefix + 'broken'), false, 'Entry خراب باید حذف شود');
  });

  await check('FK-10 stableCache: invalidateAll فقط همین دامنه', () => {
    const storage = fakeStorage();
    const a = fk.createStableCache({ scope: 'a-scope', storage, now: () => 1 });
    const b = fk.createStableCache({ scope: 'b-scope', storage, now: () => 1 });
    a.set('k', 'A'); b.set('k', 'B');
    a.invalidateAll();
    assert.strictEqual(a.get('k'), null);
    assert.deepStrictEqual(b.get('k').value, 'B');
  });

  await check('FK-11 runSubmit: قفل هم‌زمان؛ دوم نادیده گرفته می‌شود', async () => {
    let started = 0, release;
    const gate = new Promise(r => { release = r; });
    const btn = { disabled: false, classList: { add() {}, remove() {} }, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, __fkLocked: false };
    const p1 = fk.runSubmit(btn, async () => { started += 1; await gate; return 'done'; });
    const p2 = fk.runSubmit(btn, async () => { started += 1; return 'second'; });
    await sleep(10);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.strictEqual(started, 1);
    assert.strictEqual(r1.ok, true); assert.strictEqual(r1.result, 'done');
    assert.strictEqual(r2.skipped, true);
    assert.strictEqual(btn.__fkLocked, false, 'قفل باید باز شود');
  });

  await check('FK-12 runSubmit: خطا ⇒ باز شدن تضمینی در finally', async () => {
    const btn = { disabled: false, classList: { add() {}, remove() {} }, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, __fkLocked: false };
    await assert.rejects(fk.runSubmit(btn, async () => { throw new Error('network_down'); }));
    assert.strictEqual(btn.__fkLocked, false);
    assert.strictEqual(btn.disabled, false);
    /* و دوباره قابل‌استفاده است */
    const r = await fk.runSubmit(btn, async () => 'recovered');
    assert.strictEqual(r.result, 'recovered');
  });

  await check('FK-13 lockSubmit: disabled/aria-busy/is-busy و بازگشت دقیق', () => {
    const classes = new Set();
    const btn = {
      disabled: false,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
      setAttribute(n, v) { this['attr_' + n] = v; }, removeAttribute(n) { delete this['attr_' + n]; },
      getAttribute(n) { return this['attr_' + n] ?? null; },
    };
    const unlock = fk.lockSubmit(btn);
    assert.ok(unlock, 'قفل گرفته می‌شود');
    assert.strictEqual(btn.disabled, true);
    assert.strictEqual(classes.has('is-busy'), true);
    assert.strictEqual(btn.getAttribute('aria-busy'), 'true');
    unlock();
    assert.strictEqual(btn.disabled, false);
    assert.strictEqual(classes.has('is-busy'), false);
    assert.strictEqual(btn.getAttribute('aria-busy'), null);
    /* unlock دوباره بی‌خطر است */
    unlock();
    assert.strictEqual(btn.disabled, false);
  });

  await check('FK-14 typed: missing / null_not_allowed / wrong_type (age و bio ویدیو)', () => {
    const schema = { age: fk.typed.integer({ min: 0, max: 150 }), bio: fk.typed.string({ max: 500, nullable: true }) };
    const ok = fk.validateBody(schema, { age: 18, bio: null });
    assert.strictEqual(ok.ok, true);
    assert.strictEqual(ok.value.age, 18);
    assert.strictEqual(ok.value.bio, null);
    const missing = fk.validateBody(schema, { bio: 'x' });
    assert.strictEqual(missing.ok, false);
    assert.deepStrictEqual(missing.errors, [{ path: 'age', code: 'missing' }]);
    const nil = fk.validateBody(schema, { age: null });
    assert.strictEqual(nil.errors[0].code, 'null_not_allowed');
    const strAge = fk.validateBody(schema, { age: '18' });
    assert.strictEqual(strAge.errors[0].code, 'wrong_type', 'رشتهٔ «۱۸» برای age نوع نادرست است');
    const wrongBio = fk.validateBody(schema, { age: 18, bio: 42 });
    assert.strictEqual(wrongBio.errors[0].code, 'wrong_type');
  });

  await check('FK-15 typed: integer غیرصحیح، enum، فرمت‌ها، کلید ناشناخته', () => {
    const schema = {
      level: fk.typed.string({ enum: ['ابتدایی', 'متوسطه دوم'] }),
      count: fk.typed.integer({ min: 1, max: 100 }),
      phone: fk.typed.string({ format: 'phone_ir' }),
      day: fk.typed.string({ format: 'iso_date' }),
    };
    assert.strictEqual(fk.validateBody(schema, { level: 'ابتدایی', count: 3, phone: '09121234567', day: '2026-12-02' }).ok, true);
    assert.strictEqual(fk.validateBody(schema, { level: 'مهدکودک', count: 3, phone: '09121234567', day: '2026-12-02' }).errors[0].code, 'bad_enum');
    assert.strictEqual(fk.validateBody(schema, { level: 'ابتدایی', count: 3.5, phone: '09121234567', day: '2026-12-02' }).errors[0].code, 'wrong_type');
    assert.strictEqual(fk.validateBody(schema, { level: 'ابتدایی', count: 3, phone: '+989121234567', day: '2026-12-02' }).errors[0].code, 'bad_format');
    assert.strictEqual(fk.validateBody(schema, { level: 'ابتدایی', count: 3, phone: '09121234567', day: '2026-02-30' }).errors[0].code, 'bad_format');
    const unk = fk.validateBody(schema, { level: 'ابتدایی', count: 3, phone: '09121234567', day: '2026-12-02', hack: true });
    assert.strictEqual(unk.ok, false);
    assert.ok(unk.errors.some(e => e.code === 'unknown_field'));
  });

  console.log(failures.length ? `FE01-FORMKIT-FAIL failures=${failures.length}` : `FE01-FORMKIT-OK checks=${checks}`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error('FE01-FORMKIT-FAIL fatal — ' + String((e && e.stack) || e).slice(0, 500)); process.exit(1); });
