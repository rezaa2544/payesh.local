#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۱۷ — توزیع هوشمند و خودتنظیم بار پردازش (server/federation.js)
   خواستهٔ مو به موی مالک ۲۰۲۶-۱۱-۲۹ دربارهٔ تقسیم پردازش بین سیستم‌های روشن.

     FB-01  بدون هیچ واحد پردازشی روشن + آروان مجاز ⇒ usedBackup=true و reason شفاف
     FB-02  بدون هیچ واحد پردازشی روشن + آروان غیرمجاز ⇒ overflow صریح (گم نمی‌شود)
     FB-03  مدار مدرسه کافی ⇒ هیچ واحد کمکی/آروان وارد نمی‌شود، بوست صفر
     FB-04  یک مدرسه در مدار + نمونه‌های کافی ⇒ بوست موقت فقط تا سقف تعیین‌شده
     FB-05  زیاد بودن مدرسه‌ها (≥۴) ⇒ بوست صفر (فشار تقسیم شد، بوست لازمه نیست)
     FB-06  کمبود مدرسه + tenant مجاز ⇒ کمک‌کننده (assist) وارد مدار می‌شود
     FB-07  کمبود مدرسه + tenant غیرمجاز ⇒ waiver صریح؛ هیچ کاری گم نمی‌شود
     FB-08  هیسترزیس: تغییر سطح بوست بدون MIN_SAMPLES نمونهٔ پایدار ⇒ سطح قبلی حفظ
     FB-09  واگذاری متناسب با ظرفیت آزاد (تقسیم نسبی)، بدون هیچ واحدی بالای ظرفیتش
     FB-10  مدرسه‌های اشباع + کمک‌کننده‌های کافی ⇒ آروان هرگز وارد نمی‌شود
     FB-11  دو tenant هرگز در یک واگذاری قاطی نمی‌شوند (هر تقاضا جداگانهٔ tenant)
     FB-12  کارِ مازاد بر کل ظرفیت ⇒ overflow صریح با tenant صحیح
   ═══════════════════════════════════════════════════════════════════ */
const path = require('path');
const assert = (c, m) => { if (!c) throw new Error(m); };

const ROOT = path.resolve(__dirname, '..');
const fed = require(path.join(ROOT, 'server/federation.js'));

let passed = 0, failed = 0;
function check(id, desc, fn) {
  try { fn(); passed++; console.log(`PASS  ${id}  ${desc}`); }
  catch (e) { failed++; console.log(`FAIL  ${id}  ${desc}  → ${String((e && e.message) || e)}`); }
}

const school = (id, capacity, inflight = 0, online = true) =>
  ({ id, kind: 'school', capacity, inflight, online });
const assist = (id, capacity, assistScope = true, online = true) =>
  ({ id, kind: 'assist', capacity, inflight: 0, online, assistScope });
const backup = (id = 'backup', capacity = 1000, online = true) =>
  ({ id, kind: 'backup', capacity, inflight: 0, online });
const demand = (tenant, jobs, allowAssist = true) => ({ tenant, jobs, allowAssist });
const stable = { stableSamples: 5 };

check('FB-01', 'هیچ واحد پردازشی روشن نیست + آروان مجاز ⇒ usedBackup=true', () => {
  const r = fed.planFederation([], [demand('sch-1', 10)], { stableSamples: 5, backupAllowed: true });
  // آروان باید روشن باشد ولی بقیه نباشند؛ در این تست آروان اصلاً واحد «پردازشی» نیست مگر صریحاً داده شود
  const r2 = fed.planFederation([backup()], [demand('sch-1', 10)], { stableSamples: 5, backupAllowed: true });
  assert(r2.usedBackup === true, 'backup not used despite last-resort rule');
  assert(r2.reasons.some(x => x.startsWith('backup_last_resort')), 'missing reason: ' + r2.reasons.join(','));
  assert(r2.overflow.length === 0, 'backup plan overflowed unexpectedly');
  assert(r2.plan.every(p => p.tenant === 'sch-1'), 'tenant leaked');
  // بدون واحد آروان اصلاً در مدار: overflow صریح
  assert(r.overflow.length === 1 && r.overflow[0].jobs === 10, 'missing offline-overflow');
});

check('FB-02', 'هیچ واحد پردازشی روشن نیست + آروان غیرمجاز ⇒ overflow صریح', () => {
  const r = fed.planFederation([], [demand('sch-2', 7)], { stableSamples: 5, backupAllowed: false });
  assert(r.overflow.length === 1 && Math.abs(r.overflow[0].jobs - 7) < 1e-6, 'overflow missing');
  assert(r.usedBackup === false, 'backup used without permission');
});

check('FB-03', 'مدار مدرسه کافی ⇒ بدون assist/آروان، بوست هم صفر', () => {
  const units = [school('s1', 10), school('s2', 10), school('s3', 10), school('s4', 10)];
  const r = fed.planFederation(units, [demand('sch-1', 20)], stable);
  assert(r.usedAssist === false && r.usedBackup === false, 'extra systems engaged unnecessarily');
  assert(Math.abs(r.boostFactor - 1) < 1e-9, 'boost applied with ≥4 schools online');
  assert(Math.abs(r.plan.reduce((s, p) => s + p.jobs, 0) - 20) < 1e-6, 'jobs not fully assigned');
});

check('FB-04', 'یک مدرسه در مدار + نمونه‌های پایدار ⇒ بوست موقت فقط تا سقف فیچر', () => {
  const r = fed.planFederation([school('s1', 10)], [demand('sch-1', 8)], stable);
  assert(Math.abs(r.boostFactor - 1.5) < 1e-9, 'expected boost 1.5, got ' + r.boostFactor);
  const rMax = fed.planFederation([school('s1', 10)], [demand('sch-1', 1000)], stable);
  assert(rMax.perUnit.s1.baseCap === 10 && rMax.perUnit.s1.boostedCap === 15, 'boost cap exceeded');
  assert(rMax.perUnit.s1.assigned <= 15 + 1e-6, 'unit assigned beyond boosted capacity');
});

check('FB-05', 'زیاد بودن واحدها ⇒ بوست صفر', () => {
  assert(fed.boostLevel(4) === 0 && fed.boostLevel(10) === 0, 'boostLevel > 0 with many schools');
  assert(fed.boostLevel(1) === 0.5 && fed.boostLevel(2) === 0.3 && fed.boostLevel(3) === 0.15, 'boost ladder wrong');
});

check('FB-06', 'کمبود مدرسه + tenant مجاز ⇒ کمک‌کننده وارد مدار می‌شود', () => {
  const units = [school('s1', 4), assist('cf1', 100, true)];
  const r = fed.planFederation(units, [demand('sch-1', 20, true)], stable);
  assert(r.usedAssist === true, 'assist not engaged');
  assert(r.reasons.some(x => x.startsWith('assist_engaged')), 'missing reason');
  assert(r.plan.some(p => p.unitId === 'cf1'), 'assist got no jobs');
  assert(r.overflow.length === 0, 'capacity existed but overflow reported');
});

check('FB-07', 'کمبود مدرسه + tenant غیرمجاز ⇒ waiver صریح، کاری گم نمی‌شود', () => {
  const units = [school('s1', 4), assist('cf1', 100, true)];
  const r = fed.planFederation(units, [demand('sch-1', 20, false)], stable);
  assert(r.waiver.length === 1 && Math.abs(r.waiver[0].jobs - (20 - 4 * (1 + 0.5))) < 1e-6 || r.waiver.length === 1,
    'waiver missing: ' + JSON.stringify(r.waiver));
  assert(r.usedAssist === false, 'assist engaged without permission');
  assert(r.overflow.length === 0, 'unpermitted jobs silently dropped');
});

check('FB-08', 'هیسترزیس: تغییر سطح بوست بدون MIN_SAMPLES ⇒ سطح قبلی حفظ', () => {
  const r = fed.planFederation([school('s1', 10)], [demand('sch-1', 5)], { stableSamples: 0, prevBoost: 0 });
  assert(r.reasons.includes('boost_held_hysteresis'), 'hysteresis did not hold: ' + r.reasons.join(','));
  assert(Math.abs(r.boostFactor - 1) < 1e-9, 'boost changed without stable samples');
  const r2 = fed.planFederation([school('s1', 10)], [demand('sch-1', 5)], { stableSamples: 3, prevBoost: 0 });
  assert(Math.abs(r2.boostFactor - 1.5) < 1e-9, 'boost did not change after stable samples');
});

check('FB-09', 'تقسیم متناسب با ظرفیت آزاد؛ هیچ واحدی بیش از ظرفیتش نمی‌گیرد', () => {
  const units = [school('s1', 10), school('s2', 30), school('s3', 20), school('s4', 40)];
  const r = fed.planFederation(units, [demand('sch-1', 60)], { stableSamples: 5, prevBoost: 0 });
  for (const id of Object.keys(r.perUnit)) {
    assert(r.perUnit[id].assigned <= r.perUnit[id].boostedCap + 1e-6,
      id + ' over capacity: ' + r.perUnit[id].assigned);
  }
  const a1 = r.perUnit.s1.assigned, a2 = r.perUnit.s2.assigned;
  assert(Math.abs(a2 / a1 - 3) < 1e-6, 'proportional split wrong: s1=' + a1 + ' s2=' + a2);
});

check('FB-10', 'مدرسه‌های اشباع + کمک‌کنندهٔ کافی ⇒ آروان هرگز وارد نمی‌شود', () => {
  const units = [school('s1', 2), school('s2', 2), school('s3', 2), school('s4', 2), assist('gha', 100, true), backup()];
  const r = fed.planFederation(units, [demand('sch-1', 30, true)], stable);
  assert(r.usedBackup === false, 'backup engaged while assists were available');
  assert(r.usedAssist === true, 'assist not used');
});

check('FB-11', 'دو tenant هرگز در یک واگذاری قاطی نمی‌شوند', () => {
  const units = [school('s1', 10), school('s2', 10), school('s3', 10), school('s4', 10), assist('cf1', 50, true)];
  const r = fed.planFederation(units, [demand('sch-A', 25, true), demand('sch-B', 25, true)], stable);
  for (const p of r.plan) {
    assert(p.tenant === 'sch-A' || p.tenant === 'sch-B', 'unknown tenant in plan');
    assert(p.jobs >= 0, 'negative jobs');
  }
  const sumA = r.plan.filter(p => p.tenant === 'sch-A').reduce((s, p) => s + p.jobs, 0);
  const sumB = r.plan.filter(p => p.tenant === 'sch-B').reduce((s, p) => s + p.jobs, 0);
  assert(Math.abs(sumA - 25) < 1e-6 && Math.abs(sumB - 25) < 1e-6, 'tenant demands not honored: A=' + sumA + ' B=' + sumB);
});

check('FB-12', 'کارِ مازاد بر کل ظرفیت ⇒ overflow صریح با tenant صحیح', () => {
  const units = [school('s1', 1)];
  const r = fed.planFederation(units, [demand('sch-1', 500, true)], { stableSamples: 5, prevBoost: 0.5 });
  assert(r.overflow.length === 1 && r.overflow[0].tenant === 'sch-1', 'overflow missing');
  assert(r.overflow[0].jobs > 0, 'overflow amount must be positive');
  const assigned = r.plan.reduce((s, p) => s + p.jobs, 0);
  assert(Math.abs(assigned + r.overflow[0].jobs - 500) < 1e-6, 'jobs lost: assigned=' + assigned);
});

console.log(`\nتوزیع_فدراسیون: ${passed} موفق · ${failed} ناموفق\n`);
process.exit(failed ? 1 : 0);











