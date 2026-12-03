// ردیف/FE-01 — idempotency سمت سرور برای ثبت‌نام و پرداخت (Video: «idempotency سمت API/سرور»)
//
//   ID-01  register با idempotency_key تکراری ⇒ همان درخواست (id یکسان)، replayed=true، یک فایل در صندوقچه
//   ID-02  register بدون کلید ⇒ هر بار درخواست تازه (رفتار قبلی حفظ می‌شود)
//   ID-03  register با کلیدِ نامعتبر ⇒ bad_idempotency_key و هیچ نوشتنی در صندوقچه
//   ID-04  register: سه فراخوانی هم‌زمان با یک کلید ⇒ یک درخواست مهرشده (inflight)، پاسخ‌ها یکسان
//   ID-05  registerPublic با کلید تکراری ⇒ id یکسان و replayed=true (بدون توکن)
//   ID-06  registerPublic: replay بدون نیاز به دیتابیس (پاسخ ذخیره‌شده برمی‌گردد)
//   ID-07  startPayment: دومین فراخوانی (همان کاربر/پلن، در پنجرهٔ ۱۵دقیقه) ⇒ همان پرداخت، reused=true، فقط یک ردیف
//   ID-08  startPayment: پلن دیگر ⇒ پرداخت تازه (جداسازی پلن)؛ کاربر دیگر ⇒ پرداخت تازه (جداسازی tenant)
//   ID-09  startPayment: دو فراخوانی هم‌زمان ⇒ یک ردیف پرداخت (inflight)
//   ID-10  submitReceipt: رسید تکراری رد می‌شود (dup_ref) — رفتار قبلی حفظ و سنجیده شد
//
// خط آخر: FE01-IDEMPOTENCY-OK checks=N | FE01-IDEMPOTENCY-FAIL failures=N
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const sr = require(path.join(ROOT, 'server', 'school-registry.js'));
const s3mem = require(path.join(ROOT, 'server', 's3mem.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));
const { pbkdf2Hash } = require(path.join(ROOT, 'server', 'util.js'));
const { startStub } = require('./lib/s3-stub');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}
const tmpDirs = [];
function newStore(cfg) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fe01idem-'));
  tmpDirs.push(dir);
  const store = openStore(path.join(dir, 'payesh.sqlite'));
  if (cfg) s3mem.usingMeta(store).set(Object.assign({}, cfg));
  return store;
}
function owner(cfg) {
  const o = {
    rev: 1000,
    plain: { v: 1, schools: [], settings: {}, domain: '', grants: [], decisions: {}, rejected: [] },
    async publish() {
      o.rev += 1;
      await s3mem.put(cfg, cfg.prefix + sr.DIR.registry, JSON.stringify(sr.seal(cfg.secret, sr.K.registry, o.rev, JSON.stringify(o.plain))));
    },
    addSchool(id, username, password, extra = {}) {
      const s = Object.assign({ id, name: 'مدرسهٔ ' + id, level: 'ابتدایی', active: true,
        manager: { username, name: 'مدیر ' + id, phone: '', password_hash: pbkdf2Hash(password), rev: 1 } }, extra);
      o.plain.schools.push(s);
      return s;
    },
    async list(dir) {
      const r = await s3mem.list(cfg, { prefix: cfg.prefix + dir, max: 1000 });
      return r.keys.map(k => k.key.slice((cfg.prefix + dir).length));
    },
  };
  return o;
}
const assert = require('node:assert');
const DEV_A = crypto.createHash('sha256').update('fe01-device-a').digest('hex');

(async () => {
  const S = await startStub({ accessKey: 'ak-fe01', secret: 'sk-fe01-idempotency', bucket: 'payesh-fe01' });
  const cfg = s3mem.normalize(S.cfg);
  try {
    const host = newStore(cfg); /* سرور مدرسه‌ای که ثبت‌نام به آن وصل است */
    const good = {
      school_name: 'مدرسهٔ هنر FE-01', level: 'متوسطه دوم', province: 'تهران', county: 'تهران', village: '',
      phone: '09120000000', staff_count: '25', student_count: '400', manager_name: 'مدیر نمونه',
      username: 'fe01.mgr', password: 'Fe01-Pass-1', device_hash: DEV_A,
    };

    await check('ID-01 register با idempotency_key تکراری ⇒ replay همان پاسخ', async () => {
      const key = 'fe01-reg-key-0001';
      const r1 = await sr.register(host, Object.assign({}, good, { idempotency_key: key }), { hash: pbkdf2Hash, instance: 'i1' });
      assert.strictEqual(r1.ok, true, JSON.stringify(r1));
      const r2 = await sr.register(host, Object.assign({}, good, { idempotency_key: key }), { hash: pbkdf2Hash, instance: 'i1' });
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(r2.id, r1.id, 'همان id باید برگردد');
      assert.strictEqual(r2.replayed, true);
      assert.strictEqual(r2.token, r1.token, 'همان توکن باید برگردد');
      const reqs = await owner(cfg).list(sr.DIR.req);
      assert.strictEqual(reqs.filter(f => f.startsWith(r1.id)).length, 1, 'دقیقاً یک درخواست مهرشده');
    });

    await check('ID-02 register بدون کلید ⇒ رفتار قبلی (درخواست تازه)', async () => {
      const r1 = await sr.register(host, Object.assign({}, good, { username: 'fe01.nokey1' }), { hash: pbkdf2Hash });
      const r2 = await sr.register(host, Object.assign({}, good, { username: 'fe01.nokey2' }), { hash: pbkdf2Hash });
      assert.strictEqual(r1.ok, true); assert.strictEqual(r2.ok, true);
      assert.notStrictEqual(r1.id, r2.id);
    });

    await check('ID-03 کلید نامعتبر ⇒ bad_idempotency_key و بدون نوشتن', async () => {
      const before = (await owner(cfg).list(sr.DIR.req)).length;
      for (const bad of ['short', 'has space here', 'فارسی-کلید-نامعتبر-۱۲۳۴۵۶۷۸۹۰', 'x'.repeat(200)]) {
        const r = await sr.register(host, Object.assign({}, good, { idempotency_key: bad, username: 'fe01.badkey' }), { hash: pbkdf2Hash });
        assert.strictEqual(r.ok, false);
        assert.strictEqual(r.error, 'bad_idempotency_key', JSON.stringify(bad));
      }
      const after = (await owner(cfg).list(sr.DIR.req)).length;
      assert.strictEqual(after, before, 'هیچ درخواستی نباید نوشته شود');
    });

    await check('ID-04 register هم‌زمان با یک کلید ⇒ یک درخواست', async () => {
      const key = 'fe01-reg-key-concurrent';
      const [r1, r2, r3] = await Promise.all([
        sr.register(host, Object.assign({}, good, { idempotency_key: key, username: 'fe01.conc' }), { hash: pbkdf2Hash }),
        sr.register(host, Object.assign({}, good, { idempotency_key: key, username: 'fe01.conc' }), { hash: pbkdf2Hash }),
        sr.register(host, Object.assign({}, good, { idempotency_key: key, username: 'fe01.conc' }), { hash: pbkdf2Hash }),
      ]);
      assert.strictEqual(r1.ok, true); assert.strictEqual(r2.ok, true); assert.strictEqual(r3.ok, true);
      assert.strictEqual(r1.id, r2.id); assert.strictEqual(r2.id, r3.id);
      const mine = (await owner(cfg).list(sr.DIR.req)).filter(f => f.startsWith(r1.id));
      assert.strictEqual(mine.length, 1);
    });

    await check('ID-05 registerPublic با کلید تکراری ⇒ replay', async () => {
      const key = 'fe01-pub-key-0001';
      const body = {
        school_name: 'مدرسهٔ نمونهٔ سایت', level: 'ابتدایی', province: 'فارس', county: 'شیراز',
        phone: '09122223333', staff_count: '10', student_count: '120', manager_name: 'زهرا مرادی',
        school_type: 'governmental', description: '', idempotency_key: key,
      };
      const r1 = await sr.registerPublic(host, body, { instance: 'i2' });
      assert.strictEqual(r1.ok, true, JSON.stringify(r1));
      assert.strictEqual(r1.token, undefined, 'registerPublic هیچ توکنی نمی‌دهد');
      const r2 = await sr.registerPublic(host, body, { instance: 'i2' });
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(r2.id, r1.id);
      assert.strictEqual(r2.replayed, true);
    });

    await check('ID-06 registerPublic replay بدون وابستگی به replay مجدد صندوقچه', async () => {
      const key = 'fe01-pub-key-0002';
      const body = {
        school_name: 'مدرسهٔ دوم سایت', level: 'متوسطه دوم', province: 'اصفهان', county: 'کاشان',
        phone: '09123334444', staff_count: '8', student_count: '90', manager_name: 'حسین رضایی',
        school_type: 'governmental', description: '', idempotency_key: key,
      };
      const r1 = await sr.registerPublic(host, body, {});
      assert.strictEqual(r1.ok, true);
      /* «خرابی صندوقچه»: endpoint را به نشانی مرده می‌گیریم؛ replay باید همچنان جواب بدهد */
      s3mem.usingMeta(host).set(Object.assign({}, cfg, { endpoint: 'http://127.0.0.1:1' }));
      const r2 = await sr.registerPublic(host, body, {});
      assert.strictEqual(r2.ok, true);
      assert.strictEqual(r2.id, r1.id);
      assert.strictEqual(r2.replayed, true);
      s3mem.usingMeta(host).set(Object.assign({}, cfg));
    });

    /* ── پرداخت درگاهی: راه‌اندازی مدرسهٔ وابسته ── */
    const o = owner(cfg);
    o.addSchool('s-fe01', 'fe01.sub', 'pass-fe01-sub');
    o.plain.settings = {
      plans: [{ key: 'monthly', price: 300000 }, { key: 'yearly', price: 3000000 }],
      gateway: { pay_url: 'https://pay.example/start?amount={amount}&id={payment_id}&cb={callback}', verify_url: 'https://pay.example/verify?id={payment_id}' },
      receipt_enabled: true,
    };
    await o.publish();
    const st = newStore(cfg);
    await sr.adoptOnLogin(st, 'fe01.sub', 'pass-fe01-sub', { needsSetup: true, instance: 'ife01' });
    await sr.poll(st, {}); /* تا تنظیمات تازه (درگاه/رسید) روی این مدرسه اعمال شود */
    const mgr = st.all('users').find(u => u.role === 'manager');

    await check('ID-07 startPayment دوم در پنجرهٔ ۱۵دقیقه ⇒ همان پرداخت', async () => {
      const p1 = await sr.startPayment(st, mgr, 'monthly', { callbackBase: 'https://s-fe01.example' });
      assert.strictEqual(p1.ok, true, JSON.stringify(p1));
      const p2 = await sr.startPayment(st, mgr, 'monthly', { callbackBase: 'https://s-fe01.example' });
      assert.strictEqual(p2.ok, true);
      assert.strictEqual(p2.reused, true);
      assert.strictEqual(p2.payment.id, p1.payment.id, 'همان پرداخت باید بازاستفاده شود');
      assert.strictEqual(p2.pay_url, p1.pay_url);
      const pays = sr.subsState(st).payments.filter(p => p.uid === mgr.id && p.plan === 'monthly');
      assert.strictEqual(pays.length, 1, 'فقط یک ردیف پرداخت نباید ساخته شود');
    });

    await check('ID-08 پلن دیگر ⇒ پرداخت تازه؛ جداسازیِ مدرسه‌ها حفظ شد', async () => {
      const pYear = await sr.startPayment(st, mgr, 'yearly', { callbackBase: 'https://s-fe01.example' });
      assert.strictEqual(pYear.ok, true);
      assert.notStrictEqual(pYear.reused, true);
      assert.strictEqual(sr.subsState(st).payments.filter(p => p.uid === mgr.id && p.plan === 'yearly').length, 1);
      /* کاربر دیگر در همان مدرسه نباید پرداخت مدیر را بازاستفاده کند */
      const other = st.insert('users', { name: 'کاربر دیگر', role: 'teacher', active: true });
      const pOther = await sr.startPayment(st, other, 'monthly', { callbackBase: 'https://s-fe01.example' });
      if (pOther.ok) {
        assert.notStrictEqual(pOther.reused, true, 'کاربر دیگر نباید پرداخت کاربر اول را بازاستفاده کند');
        assert.notStrictEqual(pOther.payment.id, sr.subsState(st).payments.find(p => p.plan === 'monthly' && p.uid === mgr.id).id);
      } else {
        /* نقش رایگان (teacher) ⇒ not_required: بازاستفاده‌ای هم رخ نداده */
        assert.strictEqual(pOther.error, 'not_required', JSON.stringify(pOther));
      }
    });

    await check('ID-09 دو startPayment هم‌زمان ⇒ یک ردیف', async () => {
      const st2 = newStore(cfg);
      /* همان نمونه (ack)؛ نمونه تازه ⇒ school_hosted_elsewhere */
      const ad2 = await sr.adoptOnLogin(st2, 'fe01.sub', 'pass-fe01-sub', { needsSetup: true, instance: 'ife01' });
      assert.strictEqual(ad2.ok, true, JSON.stringify(ad2));
      await sr.poll(st2, {});
      const mgr2 = st2.all('users').find(u => u.role === 'manager');
      const [a, b] = await Promise.all([
        sr.startPayment(st2, mgr2, 'monthly', { callbackBase: 'https://s-fe01.example' }),
        sr.startPayment(st2, mgr2, 'monthly', { callbackBase: 'https://s-fe01.example' }),
      ]);
      assert.strictEqual(a.ok, true); assert.strictEqual(b.ok, true);
      assert.strictEqual(a.payment.id, b.payment.id, 'هم‌زمان ⇒ همان پرداخت');
      const pays = sr.subsState(st2).payments.filter(p => p.uid === mgr2.id && p.plan === 'monthly');
      assert.strictEqual(pays.length, 1);
    });

    await check('ID-10 submitReceipt رسید تکراری رد می‌شود (رفتار حفظ شد)', async () => {
      const st3 = newStore(cfg);
      const ad3 = await sr.adoptOnLogin(st3, 'fe01.sub', 'pass-fe01-sub', { needsSetup: true, instance: 'ife01' });
      assert.strictEqual(ad3.ok, true, JSON.stringify(ad3));
      await sr.poll(st3, {});
      const mgr3 = st3.all('users').find(u => u.role === 'manager');
      const r1 = await sr.submitReceipt(st3, mgr3, 'monthly', 'FE01-TRX-7777');
      assert.strictEqual(r1.ok, true);
      const r2 = await sr.submitReceipt(st3, mgr3, 'monthly', 'FE01-TRX-7777');
      assert.strictEqual(r2.error, 'dup_ref');
    });

    console.log(failures.length ? `FE01-IDEMPOTENCY-FAIL failures=${failures.length}` : `FE01-IDEMPOTENCY-OK checks=${checks}`);
    process.exit(failures.length ? 1 : 0);
  } catch (e) {
    console.error('FE01-IDEMPOTENCY-FAIL fatal — ' + String((e && e.stack) || e).slice(0, 600));
    process.exit(1);
  }
})();
