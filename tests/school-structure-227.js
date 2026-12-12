'use strict';
/* Row 227 — preschool level, shared vectors (docs/cloud/contracts/school-structure-227-vectors.json).
   The same vectors run in Dart (apps/payesh/packages/payesh_sync/test/structure_227_test.dart).
   This side exercises the web client's own import.js functions (impGradeLevel/impGradeCanon)
   exactly as the browser would: the function bodies are sliced into a vm sandbox.
   Run: node tests/school-structure-227.js */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const V = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'docs', 'cloud', 'contracts', 'school-structure-227-vectors.json'), 'utf8'),
);

/* slice impNorm + impGradeLevel + impGradeCanon out of client/import.js */
const imp = fs.readFileSync(path.join(ROOT, 'client', 'import.js'), 'utf8');
const slice = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `marker not found: ${from} … ${to}`);
  return src.slice(a, b);
};
const code = [
  slice(imp, 'function impNorm(', '\n}\n') + '\n}\n',
  slice(imp, 'function impGradeLevel(', '\n}\n') + '\n}\n',
  slice(imp, 'const IMP_GRADE_WORDS', 'const _impDiv'),
  slice(imp, 'function impGradeCanon(', '\n}\n') + '\n}\n',
  'module.exports = { impNorm, impGradeLevel, impGradeCanon };',
].join('\n');
const sandbox = { module: { exports: {} }, String, Number, Math, RegExp };
vm.runInNewContext(code, sandbox, { filename: 'web-import-227.js' });
const W = sandbox.module.exports;

/* the Dart-side vectors come from the same JSON — mirror-check the client functions here */
let failed = 0;
const t = (name, fn) => {
  try {
    fn();
    console.log('PASS', name);
  } catch (e) {
    failed++;
    console.log('FAIL', name, '→', e.message);
  }
};

t('بردارهای مشترک ۲۲۷: impGradeLevel — پیش‌دبستانی −۱/−۲، بدون برخورد با «اول»/«دوم»', () => {
  for (const [input, want] of V.gradeLevel) {
    assert.strictEqual(W.impGradeLevel(input), want, 'impGradeLevel(' + JSON.stringify(input) + ')');
  }
});

t('بردارهای مشترک ۲۲۷: impGradeCanon با فهرست پیش‌دبستانی', () => {
  assert.strictEqual(
    W.impGradeCanon('دانش‌آموز پیش‌دبستانی دوم شعبه ۲', ['پیش‌دبستانی اول', 'پیش‌دبستانی دوم']),
    'پیش‌دبستانی دوم',
  );
  assert.strictEqual(W.impGradeCanon('الکترونیک', ['پیش‌دبستانی اول', 'پیش‌دبستانی دوم']), '');
});

t('F227-NEG: «پیش‌دبستانی اول» هرگز ۱ نیست (برخورد با «اول» ممنوع)', () => {
  const g = W.impGradeLevel('پیش‌دبستانی اول');
  assert.notStrictEqual(g, 1);
  assert.notStrictEqual(g, 2);
});

t('F227-NEG: «پیش‌دانشگاهی» همچنان پایه نیست (کد ۰)', () => {
  assert.strictEqual(W.impGradeLevel('پیش‌دانشگاهی'), 0);
});

t('مقایسهٔ بردارها با Dart — فایل مشترک همان است (sanity: هر دو سمت یک فایل را می‌خوانند)', () => {
  assert.ok(Array.isArray(V.gradeLevel) && V.gradeLevel.length >= 10);
  assert.ok(V.gradeLevel.some((r) => r[1] === -1) && V.gradeLevel.some((r) => r[1] === -2));
});

console.log(`# passed=${failed === 0 ? 5 - 0 : 5 - failed} failed=${failed}`);
if (failed) process.exit(1);
console.log('SCHOOL-STRUCTURE-227-OK');
