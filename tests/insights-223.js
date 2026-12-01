// ردیف ۲۲۳ — بینش‌های تحصیلی: بردار مشترک JS/Dart (docs/cloud/contracts/insights-vectors.json)
//   IN-01  خود بردارها (analyzeAll روی ورودی هر مورد == انتظار)
//   IN-02  آستانه‌ها: weakBelow، trendDrop، minGrades، absenceHighPct، absenceMinSessions
//   IN-03  نمره‌های غیروقن/ماژول/وصفی نادیده گرفته می‌شوند؛ pending هم
// خط آخر: INSIGHTS-223-OK checks=N | FAIL failures=N
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert');
const I = require(path.join(__dirname, '..', 'client', 'insights.js'));

let checks = 0;
const failures = [];
function check(name, fn) {
  try { fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}
const V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'cloud', 'contracts', 'insights-vectors.json'), 'utf8'));

check('IN-01 بردارهای قرارداد', () => {
  for (const c of V.cases) {
    const got = I.analyzeAll(c.input);
    assert.deepStrictEqual(got, c.expect, 'case ' + c.name);
  }
});

check('IN-02 آستانه‌ها', () => {
  const g = (id, score, at) => ({ id, student_id: 1, subject_id: 1, score, status: 'approved', at });
  /* فقط یک نمره و زیر آستانه ⇒ «ضعیف» نیست (minGrades=2) */
  assert.strictEqual(I.analyzeAll({ grades: [g(1, 5, '2026-01-01')], subjects: [], attendance: [] }).students[0].weak.length, 0);
  /* دو نمره ۱۱ ⇒ ضعیف؛ با آستانهٔ weakBelow=10 دیگر ضعیف نیست */
  const two = [g(1, 11, '2026-01-01'), g(2, 11, '2026-02-01')];
  assert.strictEqual(I.analyzeAll({ grades: two, subjects: [], attendance: [] }).students[0].weak.length, 1);
  assert.strictEqual(I.analyzeAll({ grades: two, subjects: [], attendance: [] }, { weakBelow: 10 }).students[0].weak.length, 0);
  /* روند: افت ۱ نمره (کمتر از trendDrop پیش‌فرض ۱٫۵) ⇒ نزولی نیست */
  const flat = [g(1, 15, '2026-01-01'), g(2, 15, '2026-02-01'), g(3, 14, '2026-03-01'), g(4, 14, '2026-04-01')];
  assert.strictEqual(I.analyzeAll({ grades: flat, subjects: [], attendance: [] }).students[0].declining.length, 0);
  /* غیبت ۳ از ۱۰ (۳۰٪) ولی absenceMinSessions=12 ⇒ هنوز «غیبت بالا» نیست */
  const att = Array.from({ length: 10 }, (_, i) => ({ student_id: 1, status: i < 3 ? 'absent' : 'present', date: '2026-11-' + String(i + 1).padStart(2, '0') }));
  assert.strictEqual(I.analyzeAll({ grades: [], subjects: [], attendance: att }).students[0].high_absence, true);
  assert.strictEqual(I.analyzeAll({ grades: [], subjects: [], attendance: att }, { absenceMinSessions: 12 }).students[0].high_absence, false);
});

check('IN-03 انواع نمرهٔ غیروقن', () => {
  const rows = [
    { id: 1, student_id: 1, subject_id: 1, score: 5, status: 'approved', kind: 'module', at: '2026-01-01' },
    { id: 2, student_id: 1, subject_id: 1, score: 5, status: 'approved', kind: 'descriptive', at: '2026-02-01' },
    { id: 3, student_id: 1, subject_id: 1, status: 'approved', absent: 'unexcused', at: '2026-03-01' },
    { id: 4, student_id: 1, subject_id: 1, score: 18, status: 'approved', at: '2026-04-01' },
  ];
  const r = I.analyzeAll({ grades: rows, subjects: [], attendance: [] }).students[0];
  assert.strictEqual(r.grade_count, 1);
  assert.strictEqual(r.avg, 18);
  assert.strictEqual(r.weak.length, 0);
});

console.log(failures.length === 0 ? `INSIGHTS-223-OK checks=${checks}` : `INSIGHTS-223-FAIL checks=${checks} failures=${failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);
