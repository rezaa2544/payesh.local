// ردیف ۲۲۵ — پنل پیامک: قالب‌ها، پیش‌نمایش، سقف روزانه و (بدون HTTP واقعی) ارسال اعلامی
//   SN-01  preview: قالب هر هدف پر می‌شود؛ notice/custom همان متن را می‌دهند
//   SN-02  sendNotification بدون پنل (خاموش) ⇒ sms_disabled؛ هیچ چیزی نوشته نمی‌شود
//   SN-03  با PAYESH_SMS_CONSOLE=1: ارسال انجام می‌شود، consoleLog پر می‌شود، sms_log نوشته می‌شود
//   SN-04  سقف روزانهٔ ۲۰ پیامک اعلامی برای هر شماره (نه برای OTP)
//   SN-05  OTP دست‌نخوردنی: PURPOSES شامل login/reset؛ sendNotification به login اجازه نمی‌دهد
// خط آخر: SMS-225-OK checks=N | FAIL failures=N
'use strict';
const assert = require('node:assert');

let checks = 0;
const failures = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(() => { checks++; console.log('ok   ' + name); })
    .catch(e => { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); });
}

function fakeStore() {
  const meta = new Map();
  const rows = [];
  return {
    getMeta: (k, d) => (meta.has(k) ? meta.get(k) : d),
    setMeta: (k, v) => meta.set(k, v),
    all: (c) => (c === 'sms_log' ? rows.slice() : []),
    insert: (c, row) => { if (c === 'sms_log') rows.push(Object.assign({ id: rows.length + 1 }, row)); return rows[rows.length - 1]; },
    get: () => null,
    _rows: rows,
  };
}

(async () => {
  process.env.PAYESH_SMS_CONSOLE = '1';
  const sms = require('../server/sms.js');

  await check('SN-01 preview', () => {
    assert.strictEqual(
      sms.preview('fee_due', { student: 'علی', title: 'سرویس', amount: '۱٬۵۰۰٬۰۰۰', date: '۱۴۰۵/۰۹/۲۰' }),
      'پایش — برای علی هزینهٔ «سرویس» به مبلغ ۱٬۵۰۰٬۰۰۰ ریال ثبت شده؛ سررسید: ۱۴۰۵/۰۹/۲۰.');
    assert.strictEqual(sms.preview('absent', { student: 'زهرا', class: 'دوم ب' }),
      'پایش — زهرا امروز در دوم ب غایب ثبت شد. برای علت با مدرسه هماهنگ کنید.');
    assert.strictEqual(sms.preview('notice', {}, 'متن دلخواه'), 'متن دلخواه');
    assert.strictEqual(sms.preview('custom', { message: 'سلام' }), 'سلام');
    assert.strictEqual(sms.preview('login', {}), null);
  });

  await check('SN-02 پیش‌فرض خاموش', async () => {
    const store = fakeStore(); /* بدون registry ⇒ sms_ready نیست (consoleMode شاملش می‌شود پس خاموش نمی‌ماند) */
    delete process.env.PAYESH_SMS_CONSOLE;
    const smsOff = require('../server/sms.js'); /* همان ماژول؛ current() consoleMode را می‌خواند */
    const r = await smsOff.sendNotification(store, { to: '09121234567', purpose: 'notice', message: 'تست' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'sms_disabled');
    assert.strictEqual(store._rows.length, 0);
    process.env.PAYESH_SMS_CONSOLE = '1';
  });

  await check('SN-03 console mode ارسال + sms_log', async () => {
    const store = fakeStore();
    sms.consoleLog.length = 0;
    const before = sms.consoleLog.length;
    const r = await sms.sendNotification(store, { to: '09121234567', purpose: 'dayoff', vars: { date: '۱۴۰۵/۰۹/۱۹' } }, { by: 'test' });
    assert.strictEqual(r.ok, true);
    assert.ok(sms.consoleLog.length > before, 'consoleLog empty');
    assert.strictEqual(store._rows.length, 1);
    assert.strictEqual(store._rows[0].purpose, 'dayoff');
    assert.strictEqual(store._rows[0].ok, true);
  });

  await check('SN-04 سقف روزانهٔ اعلامی', async () => {
    const store = fakeStore();
    for (let i = 0; i < 20; i++) {
      const r = await sms.sendNotification(store, { to: '09125550000', purpose: 'notice', message: 'پیاپی ' + i });
      assert.strictEqual(r.ok, true, 'send ' + i + ' failed');
    }
    const r21 = await sms.sendNotification(store, { to: '09125550000', purpose: 'notice', message: 'بیست‌ویکم' });
    assert.strictEqual(r21.ok, false);
    assert.strictEqual(r21.error, 'notify_limit');
    /* OTP سقفش جداست: request() نباید به نوتیفیکیشن‌ها کاری داشته باشد (شمارش جدا در sms.js) */
    assert.strictEqual(store._rows.length, 20);
  });

  await check('SN-05 OTP دست‌نخوردنی + هدف نامعتبر', async () => {
    assert.ok(sms.PURPOSES.includes('login') && sms.PURPOSES.includes('reset'));
    assert.ok(!sms.NOTIFY_PURPOSES.includes('login'));
    const store = fakeStore();
    const r = await sms.sendNotification(store, { to: '09121234567', purpose: 'login', message: 'x' });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'bad_purpose');
    const r2 = await sms.sendNotification(store, { to: '1234', purpose: 'notice', message: 'x' });
    assert.strictEqual(r2.error, 'bad_phone');
  });

  console.log(failures.length === 0 ? `SMS-225-OK checks=${checks}` : `SMS-225-FAIL checks=${checks} failures=${failures.length}`);
  process.exit(failures.length === 0 ? 0 : 1);
})();
