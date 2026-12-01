// ردیف ۲۲۸ — ثبت‌نام آنلاین مدرسه از سایت: اعتبارسنجی درخواست عمومی و رفتار دیتابیس‌وصل‌نشده
//   PR-01  validPublicRequest: شکل درست، پیش‌دبستانی پذیرفته می‌شود؛ خطای کلیدها
//   PR-02  registerPublic بدون cloud cfg ⇒ not_connected (fail-soft؛ هیچ چیزی نمی‌نویسد)
//   PR-03  تلهٔ ربات: website پر ⇒ ok بدون نوشتن و بدون خطا
//   PR-04  validRequest قدیمی: هنوز username/password لازم دارد (رفتار ۲۲۸ به آن دست نمی‌زند)
//   PR-05  policy/exports: LEVELS چهار مقطعی است (هماهنگ با ردیف ۲۲۷)
// خط آخر: REGISTER-228-OK checks=N | FAIL failures=N
'use strict';
const assert = require('node:assert');
const sr = require('../server/school-registry.js');
const schoolProfile = require('../server/school-profile.js');

let checks = 0;
const failures = [];
async function check(name, fn) {
  try { await fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}

(async () => {
await check('PR-01 validPublicRequest', () => {
  const good = {
    school_name: 'مدرسهٔ شهید رجایی', level: 'پیش‌دبستانی', province: 'تهران', county: 'منطقهٔ ۴',
    village: '', phone: '09121234567', staff_count: '12', student_count: '180',
    manager_name: 'مریم احمدی', school_type: 'governmental', description: '',
  };
  const r = sr.validPublicRequest(good);
  assert.ok(r.value, 'request rejected: ' + JSON.stringify(r));
  assert.strictEqual(r.value.level, 'پیش‌دبستانی');
  assert.strictEqual(r.value.phone, '09121234567');
  assert.strictEqual(r.value.username, null);
  assert.strictEqual(sr.validPublicRequest({ ...good, level: 'مهدکودک' }).error, 'bad_level');
  assert.strictEqual(sr.validPublicRequest({ ...good, phone: '21234567' }).error, 'bad_phone');
  assert.strictEqual(sr.validPublicRequest({ ...good, school_name: 'x' }).error, 'bad_school_name');
  assert.strictEqual(sr.validPublicRequest({ ...good, manager_name: 'مر' }).error, 'bad_manager_name');
  /* نوع ناشناخته ⇒ governmental (نه خطا)؛ شماره با ارقام فارسی پذیرفته می‌شود */
  assert.strictEqual(sr.validPublicRequest({ ...good, school_type: 'academy' }).value.school_type, 'governmental');
  assert.strictEqual(sr.validPublicRequest({ ...good, phone: '۰۹۱۲۱۲۳۴۵۶۷' }).value.phone, '09121234567');
});

await check('PR-02 registerPublic بدون دیتابیس ⇒ not_connected', async () => {
  const fakeStore = { getMeta() { return null; }, setMeta() {}, audit() {}, get() { return null; }, all() { return []; } };
  const r = await sr.registerPublic(fakeStore, {
    school_name: 'مدرسهٔ نمونه', level: 'ابتدایی', province: 'فارس', county: 'شیراز', phone: '09121234567',
    staff_count: '5', student_count: '50', manager_name: 'علی رضایی',
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'not_connected');
});

await check('PR-03 تلهٔ ربات', async () => {
  let audited = 0;
  const fakeStore = { getMeta() { return null; }, setMeta() {}, audit() { audited++; }, get() { return null; }, all() { return []; } };
  const r = await sr.registerPublic(fakeStore, { website: 'http://spam.example', school_name: 'x' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.ignored, true);
  assert.strictEqual(audited, 0);
});

await check('PR-04 validRequest قدیمی بی‌تغییر', () => {
  const base = {
    school_name: 'مدرسهٔ نمونه', level: 'ابتدایی', province: 'فارس', county: 'شیراز', phone: '09121234567',
    staff_count: '5', student_count: '50', manager_name: 'علی رضایی', username: 'web.mgr', password: 'secret1',
  };
  assert.ok(sr.validRequest(base).value, 'request with credentials rejected');
  assert.strictEqual(sr.validRequest({ ...base, username: '' }).error, 'bad_username');
  assert.strictEqual(sr.validRequest({ ...base, password: '123' }).error, 'bad_password');
});

await check('PR-05 LEVELS چهار مقطعی (سرور و پروفایل)', () => {
  assert.deepStrictEqual(sr.LEVELS, ['پیش‌دبستانی', 'ابتدایی', 'متوسطه اول', 'متوسطه دوم']);
  assert.deepStrictEqual(schoolProfile.LEVELS, ['پیش‌دبستانی', 'ابتدایی', 'متوسطه اول', 'متوسطه دوم']);
});

console.log(failures.length === 0 ? `REGISTER-228-OK checks=${checks}` : `REGISTER-228-FAIL checks=${checks} failures=${failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);
})();
