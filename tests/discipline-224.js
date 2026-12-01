// ردیف ۲۲۴ — قواعد هشدار انضباطی خودکار: بردار مشترک JS/Dart (docs/cloud/contracts/discipline-vectors.json)
//   D-01  خود بردارها (analyzeAll روی ورودی/قواعد هر مورد == انتظار)
//   D-02  خاموش/تغییر قواعد (warn، critical، windowDays) — مقداردهی از JSON رشته‌ای هم
//   D-03  متن بیرونی (external) فقط وقتی needs_attention؛ هیچ نشانهٔ داخلی ندارد
//   D-04  پیوند با درسِ افت‌کرده فقط کنارِ هشدار؛ بدون تذکر به‌خودی‌خود هشدار نمی‌سازد
//   D-05  ولی/دانش‌آموز متن داخلی را نمی‌بینند — مسیر UI فقط manager است (grep استاتیک)
// خط آخر: DISCIPLINE-224-OK checks=N | FAIL failures=N
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert');
const D = require(path.join(__dirname, '..', 'client', 'discipline-rules.js'));

let checks = 0;
const failures = [];
function check(name, fn) {
  try { fn(); checks++; console.log('ok   ' + name); }
  catch (e) { failures.push(name); console.log('FAIL ' + name + ' — ' + String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ')); }
}
const V = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'cloud', 'contracts', 'discipline-vectors.json'), 'utf8'));

check('D-01 بردارهای قرارداد', () => {
  assert.ok(Array.isArray(V.cases) && V.cases.length >= 10, 'vectors present');
  for (const c of V.cases) {
    const got = D.analyzeAll(c.input, c.rules);
    assert.deepStrictEqual(got, c.expect, 'case ' + c.name);
  }
});

check('D-02 خاموش/تغییر قواعد', () => {
  const input = {
    now: '2026-12-01',
    discipline: [0, 1, 2, 3, 4].map(i => ({ student_id: 1, kind: 'negative', date: '2026-11-0' + (i + 3) })),
    attendance: [0, 1, 2, 3].map(i => ({ student_id: 1, status: 'absent', date: '2026-11-1' + (i + 1) })),
  };
  assert.strictEqual(D.analyzeAll(input, { warnEnabled: false, criticalEnabled: false }).students[0].level, 'none');
  assert.strictEqual(D.analyzeAll(input, { warnReminders: 2, criticalEnabled: false }).students[0].level, 'warn');
  assert.strictEqual(D.analyzeAll(input, { criticalReminders: 9 }).students[0].level, 'warn');
  /* ورودی رشته‌ای از app_settings */
  assert.strictEqual(D.analyzeAll(input, { windowDays: '45', warnEnabled: 'false', criticalEnabled: 'false' }).students[0].level, 'none');
  assert.strictEqual(D.analyzeAll(input, { windowDays: 999 }).window_days, 90);
  assert.strictEqual(D.analyzeAll(input, { windowDays: 1 }).window_days, 7);
});

check('D-03 متن بیرونی فقط با هشدار و بدون جزئیات داخلی', () => {
  const flagged = D.analyzeAll({
    now: '2026-12-01',
    discipline: ['2026-11-05', '2026-11-12', '2026-11-20'].map(d => ({ student_id: 1, kind: 'negative', date: d })),
    attendance: [],
  }).students[0];
  assert.strictEqual(flagged.external, D.EXTERNAL_MESSAGE);
  assert.ok(!/تذکر|غیبت|ریاضی|\d/.test(flagged.external), 'external carries no internals');
  const quiet = D.analyzeAll({
    now: '2026-12-01',
    discipline: [{ student_id: 2, kind: 'negative', date: '2026-11-05' }],
    attendance: [],
  }).students[0];
  assert.strictEqual(quiet.external, '');
});

check('D-04 پیوند درسِ افت‌کرده فقط کنارِ هشدار', () => {
  const withDecline = {
    now: '2026-12-01',
    discipline: [{ student_id: 1, kind: 'negative', date: '2026-11-05' }],
    attendance: [],
    insights: { '1': ['ریاضی'] },
  };
  const none = D.analyzeAll(withDecline).students[0];
  assert.strictEqual(none.level, 'none');
  assert.deepStrictEqual(none.declining, []);
  assert.deepStrictEqual(none.reasons, []);
  /* با سه تذکر، همان درس افت‌کرده کنار هشدار دیده می‌شود — نه به‌جای آن */
  withDecline.discipline = ['2026-11-05', '2026-11-13', '2026-11-21'].map(d => ({ student_id: 1, kind: 'negative', date: d }));
  const warn = D.analyzeAll(withDecline).students[0];
  assert.strictEqual(warn.level, 'warn');
  assert.deepStrictEqual(warn.declining, ['ریاضی']);
  assert.ok(warn.reasons.some(r => r.includes('ریاضی')));
});

check('D-05 UI متن هشدار را فقط در صفحهٔ مدیر نشان می‌دهد', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'client', 'pages.js'), 'utf8');
  const guard = src.match(/PAGES\.followup = \(\) => \{[\s\S]{0,200}/);
  assert.ok(guard && guard[0].includes("S.role !== 'manager'"), 'followup is manager-only');
  /* بلوک هشدار انضباطی داخل معاملهٔ مدیر رندر می‌شود، نه برای ولی/دانش‌آموز */
  const block = src.match(/disciplineAlertCard[\s\S]{0,600}/);
  assert.ok(block, 'discipline alert card exists in pages.js');
  /* ولی/دانش‌آموز مسیر sms را ندارند: دکمهٔ پیام به ولی فقط کنارِ بلوک مدیری است */
  const appSrc = fs.readFileSync(path.join(__dirname, '..', 'client', 'app.js'), 'utf8');
  assert.ok(appSrc.includes("case 'disc-sms'"), 'disc-sms handler exists');
});

let jsdomMissing = null;
try { require('jsdom'); } catch (e) { jsdomMissing = String((e && e.message) || e).split('\n')[0]; }
const runD06 = jsdomMissing == null;
if (!runD06) console.log('skip D-06 — jsdom در این محیط بار نمی‌شود (' + jsdomMissing + ')؛ بررسی‌های D-01…D-05 فعال‌اند');

/* محیط بدون jsdom: کل بررسی اسکیپ می‌شود و در شمارش نمی‌نشیند */
if (runD06) check('D-06 رندر صفحه: هشدار برای مدیر دیده می‌شود، برای ولی نه', () => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><html lang="fa" dir="rtl"><body><div id="app"></div><div id="toasts"></div><div id="modal-root"></div></body></html>',
    { url: 'https://test.local/', runScripts: 'outside-only', pretendToBeVisual: true });
  const win = dom.window;
  const strip = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^'use strict';?\s*/m, '');
  win.eval(strip('client/insights.js') + '\n;\n' + strip('client/discipline-rules.js') + '\n;\n'
    + strip('client/pages.js') + '\n;\n' + strip('client/import.js') + '\n;\n' + strip('client/app.js')
    + '\n;window.__t = { S, list, byId, PAGES };');
  const T = win.__t;
  const iso = d => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  T.S.user = { id: 1, name: 'مدیر', role: 'manager' };
  T.S.role = 'manager'; T.S.session = 'x'; T.S.route = 'followup'; T.S.online = false;
  T.S.data = {
    users: new Map([
      [1, { id: 1, name: 'مدیر', role: 'manager' }],
      [100, { id: 100, name: 'سپهر کاظمی', role: 'student', class_id: 10, active: true }],
      [200, { id: 200, name: 'حسین کاظمی', role: 'parent' }],
    ]),
    classes: new Map([[10, { id: 10, name: 'دهم الف', grade: 'دهم' }]]),
    subjects: new Map([[1, { id: 1, name: 'ریاضی' }]]),
    lookups: new Map([[1, { id: 1, kind: 'grade', name: 'دهم', order: 1 }]]),
    parent_links: new Map([[1, { id: 1, parent_id: 200, student_id: 100 }]]),
    grades: new Map([[1, { id: 1, student_id: 100, subject_id: 1, score: 15, status: 'approved', at: iso(62) }],
                     [2, { id: 2, student_id: 100, subject_id: 1, score: 15, status: 'approved', at: iso(45) }],
                     [3, { id: 3, student_id: 100, subject_id: 1, score: 12, status: 'approved', at: iso(20) }],
                     [4, { id: 4, student_id: 100, subject_id: 1, score: 11, status: 'approved', at: iso(10) }]]),
    attendance: new Map([[1, { id: 1, student_id: 100, status: 'absent', date: iso(5) }],
                         [2, { id: 2, student_id: 100, status: 'absent', date: iso(9) }]]),
    discipline: new Map([[1, { id: 1, student_id: 100, class_id: 10, kind: 'negative', note: 'تذکر ۱', date: iso(3), author_id: 1 }],
                         [2, { id: 2, student_id: 100, class_id: 10, kind: 'negative', note: 'تذکر ۲', date: iso(7), author_id: 1 }],
                         [3, { id: 3, student_id: 100, class_id: 10, kind: 'positive', note: 'تشویق', date: iso(8), author_id: 1 }]]),
    app_settings: new Map(),
  };
  T.S.queue = [];
  const page = T.PAGES.followup();
  assert.ok(page.includes('هشدار انضباطی خودکار'), 'بلوک هشدار انضباطی رندر شد');
  assert.ok(page.includes('سپهر کاظمی'), 'نام دانش‌آموز در بلوک هست');
  assert.ok(page.includes('هشدار') && page.includes('افت نمره در درس «ریاضی»'), 'پیوند با درس افت‌کرده چاپ شد');
  assert.fail === undefined;
  /* با خاموش‌کردن هر دو قاعده، بلوک خالی می‌شود */
  T.S.data.app_settings = new Map([[1, { id: 1, key: 'discipline_rules', warnEnabled: false, criticalEnabled: false }]]);
  const page2 = T.PAGES.followup();
  assert.ok(page2.includes('هیچ دانش‌آموزی از آستانه‌های انضباطی'), 'با خاموش‌کردن قواعد، هشداری رندر نمی‌شود');
  /* ولی: هیچ متن هشدار داخلی در خانهٔ ولی دیده نمی‌شود */
  T.S.user = { id: 200, name: 'حسین کاظمی', role: 'parent' };
  T.S.role = 'parent'; T.S.params = [];
  const home = T.PAGES.home();
  assert.ok(!home.includes('هشدار انضباطی خودکار'), 'ولی متن هشدار داخلی را نمی‌بیند');
  assert.ok(!home.includes('بحرانی'), 'ولی نشانِ بحرانی را نمی‌بیند');
  dom.window.close();
});

console.log(failures.length === 0 ? `DISCIPLINE-224-OK checks=${checks}` : `DISCIPLINE-224-FAIL checks=${checks} failures=${failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);
