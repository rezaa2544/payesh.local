// ردیف/FE-01 — برابری معنایی اعتبارسنج تایپ‌شدهٔ کلاینت و سرور
//   client/formkit.js (FormKit.validateBody)  ≡  server/validate.js (validateBody)
//
// هر دو پیاده‌سازی باید روی همان ماتریسِ بدنه‌ها دقیقاً یک جواب بدهند
// (همان کدهای خطا به همان ترتیب). تغییر یک‌طرفه ⇒ قرمز شدن این آزمون.
// خط آخر: FE01-TYPED-PARITY-OK cases=N | FE01-TYPED-PARITY-FAIL failures=N
'use strict';
const assert = require('node:assert');
const clientFk = require('../client/formkit.js');
const serverV = require('../server/validate.js');

/* هر دو طرف همان schema را می‌سازند (یک‌بار با typed کلاینت، یک‌بار با typed سرور) —
   عمداً با دو کارخانه ساخته می‌شوند تا اختلافِ سازندگان هم دیده شود. */
const S = {
  shape: {
    name: clientFk.typed.string({ min: 2, max: 120 }),
    level: clientFk.typed.string({ enum: ['ابتدایی', 'متوسطه دوم'] }),
    staff_count: clientFk.typed.integer({ min: 1, max: 10000 }),
    student_count: clientFk.typed.number({ min: 0 }),
    manager_name: clientFk.typed.string({ min: 3, max: 80 }),
    phone: clientFk.typed.string({ format: 'phone_ir' }),
    founded: clientFk.typed.string({ format: 'iso_date', optional: true }),
    description: clientFk.typed.string({ max: 500, nullable: true, optional: true }),
    is_public: clientFk.typed.boolean({ optional: true }),
    branches: clientFk.typed.array({ items: clientFk.typed.string({ max: 60 }), maxLength: 20, optional: true }),
    address: clientFk.typed.object({
      shape: {
        city: clientFk.typed.string({ min: 2, max: 60 }),
        plaque: clientFk.typed.integer({ min: 0, optional: true }),
      },
      optional: true,
    }),
  },
};
const SS = {
  shape: {
    name: serverV.typed.string({ min: 2, max: 120 }),
    level: serverV.typed.string({ enum: ['ابتدایی', 'متوسطه دوم'] }),
    staff_count: serverV.typed.integer({ min: 1, max: 10000 }),
    student_count: serverV.typed.number({ min: 0 }),
    manager_name: serverV.typed.string({ min: 3, max: 80 }),
    phone: serverV.typed.string({ format: 'phone_ir' }),
    founded: serverV.typed.string({ format: 'iso_date', optional: true }),
    description: serverV.typed.string({ max: 500, nullable: true, optional: true }),
    is_public: serverV.typed.boolean({ optional: true }),
    branches: serverV.typed.array({ items: serverV.typed.string({ max: 60 }), maxLength: 20, optional: true }),
    address: serverV.typed.object({
      shape: {
        city: serverV.typed.string({ min: 2, max: 60 }),
        plaque: serverV.typed.integer({ min: 0, optional: true }),
      },
      optional: true,
    }),
  },
};

const good = { name: 'مدرسهٔ نمونهٔ دولتی', level: 'ابتدایی', staff_count: 40, student_count: 450, manager_name: 'علی احمدی', phone: '09121234567' };

const cases = [
  ['canonical ok', good, true],
  ['ok with optional set', Object.assign({ founded: '2026-09-23', description: null, is_public: false, branches: ['ونک'], address: { city: 'تهران', plaque: 12 } }, good), true],
  ['missing name', Object.assign({}, good, { name: undefined }), false],
  ['age as string ("40")', Object.assign({}, good, { staff_count: '40' }), false],
  ['float for integer', Object.assign({}, good, { staff_count: 40.5 }), false],
  ['null for non-nullable integer', Object.assign({}, good, { staff_count: null }), false],
  ['null for nullable string', Object.assign({}, good, { description: null }), true],
  ['wrong type for nullable string', Object.assign({}, good, { description: 0 }), false],
  ['bad enum', Object.assign({}, good, { level: 'مهدکودک' }), false],
  ['string too short', Object.assign({}, good, { name: 'م' }), false],
  ['string too long', Object.assign({}, good, { name: 'x'.repeat(121) }), false],
  ['below min', Object.assign({}, good, { staff_count: 0 }), false],
  ['above max', Object.assign({}, good, { staff_count: 10001 }), false],
  ['bad phone', Object.assign({}, good, { phone: '+989121234567' }), false],
  ['bad phone chars', Object.assign({}, good, { phone: '۰۹۱۲۱۲۳۴۵۶۷' }), false],
  ['bad iso_date shape', Object.assign({}, good, { founded: '02/03/2026' }), false],
  ['impossible iso_date', Object.assign({}, good, { founded: '2026-02-30' }), false],
  ['bad phone too short', Object.assign({}, good, { phone: '0912' }), false],
  ['unknown field', Object.assign({}, good, { credit_card: '4111' }), false],
  ['boolean as 1', Object.assign({}, good, { is_public: 1 }), false],
  ['array ok', Object.assign({}, good, { branches: ['a', 'b'] }), true],
  ['array wrong type', Object.assign({}, good, { branches: 'ونک' }), false],
  ['array item wrong type', Object.assign({}, good, { branches: [1] }), false],
  ['array too long', Object.assign({}, good, { branches: Array(21).fill('x') }), false],
  ['nested object ok', Object.assign({}, good, { address: { city: 'تهران' } }), true],
  ['nested missing city', Object.assign({}, good, { address: {} }), false],
  ['nested wrong type plaque', Object.assign({}, good, { address: { city: 'تهران', plaque: '۱۲' } }), false],
  ['plain string body', 'nope', false],
  ['null body', null, false],
  ['array body', [1, 2], false],
];
/* «undefined» را مثل نبودِ کلید می‌سازیم (delete) */
for (const [, body] of cases) {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  }
}

let casesRun = 0;
const failures = [];
for (const [name, body, expectOk] of cases) {
  const rc = clientFk.validateBody(S, body);
  const rs = serverV.validateBody(SS, body);
  const eC = JSON.stringify(rc.errors || []);
  const eS = JSON.stringify(rs.errors || []);
  const ok = rc.ok === rs.ok && eC === eS && rc.ok === expectOk;
  casesRun++;
  if (ok) console.log('ok   ' + name);
  else {
    failures.push(name);
    console.log('FAIL ' + name);
    console.log('     client: ok=' + rc.ok + ' errors=' + eC);
    console.log('     server: ok=' + rs.ok + ' errors=' + eS);
  }
}
assert.ok(casesRun >= 25, 'ماتریس کافی نیست');
console.log(failures.length ? `FE01-TYPED-PARITY-FAIL failures=${failures.length}` : `FE01-TYPED-PARITY-OK cases=${casesRun}`);
process.exit(failures.length ? 1 : 0);
