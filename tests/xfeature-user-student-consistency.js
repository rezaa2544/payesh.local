'use strict';
/* ═══════════════════════════════════════════════════════════════════════════
   سازگاری «کاربر ↔ دانش‌آموز» بین قابلیت‌ها — کلاینت قدیمی مرورگر و مسیر ابری

   سه ناسازگاری که در مرورگر قدیمی (client/) پیدا و همین‌جا اصلاح شد:

   ۱) فهرست/شمارش دانش‌آموزان کلاس
      یک قانون واحد لازم است: `rosterStudent` (role=student و active نه false و نه 0).
      صفحهٔ «حضور و غیاب» شمار کلاس را با همهٔ کاربران می‌نوشت ولی فهرست همان
      کلاس غیرفعال‌ها را کنار می‌گذاشت؛ کارنامهٔ کلاس اصلاً فیلتر نداشت؛ ذخیرهٔ
      حضور برای دانش‌آموزِ غیرفعال هم ردیف می‌ساخت. در ردیفِ ذخیره‌شده با
      `active: 0` هم `active !== false` جلوی حذف را نمی‌گرفت.

   ۲) ادغام دو حسابِ تکراری (client/diag.js)
      انتقالِ ردیف‌های وابسته، فهرستِ دستی داشت و «کارآموزی» و «ارجاع مشاور» را
      جا می‌گذاشت؛ بعد از ادغام آن ردیف‌ها روی حسابِ پاک‌شده می‌ماندند. حالا یک
      فهرستِ واحد (DIAG_STUDENT_COLLECTIONS) هم انتقال می‌دهد و هم ردیف‌های
      یتیمِ جا‌مانده را در «سلامت داده» نشان می‌دهد.

   ۳) «فرزندان من» در مسیر ابری/گوشی (client/app.js → applyChildren)
      فهرست فرزندان فقط «افزودنی» بود: با لغو پیوند ولی یا حذف حساب دانش‌آموز،
      پیوند ساختگی همان فرزند روی دستگاه ولی می‌ماند و صفحه‌های خانه/مرخصی/
      پرونده او را هنوز نشان می‌دادند. حالا فهرستِ برگشتی از صندوقچه مرجع است و
      فقط پیوندهای ساختگیِ همین دستگاه (`_local`) پاک می‌شوند. مسیر
      همگام‌سازیِ دستی گوشی هم به همان applyPulled رسید تا این به‌روزرسانی جا نیفتد.

   اجرا: node tests/xfeature-user-student-consistency.js
   ═══════════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
let checks = 0;
function ok(cond, msg) { checks += 1; assert.ok(cond, msg); }
function eq(a, b, msg) { checks += 1; assert.strictEqual(a, b, msg); }

/* ── همان ترتیب و همان realm مرورگر: pages.js → diag.js → app.js ──────────── */
const html = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
const dom = new JSDOM(html, {
  url: 'http://payesh.test/', runScripts: 'outside-only', pretendToBeVisual: true,
  beforeParse(win) {
    win.indexedDB = undefined;                       /* محیط بدون IndexedDB = مسیر localStorage */
    win.fetch = () => Promise.reject(new Error('offline'));
    win.scrollTo = () => {};                         /* jsdom ندارد؛ app.js در render صدا می‌زند */
  },
});
const win = dom.window;
const strip = f => fs.readFileSync(path.join(ROOT, 'client', f), 'utf8').replace(/^'use strict';?\s*/m, '');
/* 'use strict' برداشته می‌شود تا هر سه اسکریپت یک حوزهٔ واژگانی مشترک بسازند
   (همان کاری که tests/ui.js می‌کند)؛ قلاب آزمون هم در همان eval ساخته می‌شود. */
win.eval(strip('pages.js') + '\n;\n' + strip('diag.js') + '\n;\n' + strip('app.js') + '\n;\n'
  + 'window.__X = { S, list, byId, todayISO, classRoster, classRosterCount, classReportTable,'
  + ' actAttendanceSave, applyChildren, PAGES, diagMergeUsers: window.PayeshDiag.mergeUsers,'
  + ' diagChecks: window.PayeshDiag.checks };');
const X = win.__X;
ok(!!X && !!X.S && !!X.PAGES, 'قلاب آزمون ساخته شد');

const mapOf = rows => new Map(rows.map(r => [Number(r.id), r]));

const TODAY = X.todayISO();

function seedSchool() {
  X.S.data = {
    users: mapOf([
      { id: 1, name: 'مدیر', role: 'manager', active: 1 },
      { id: 10, name: 'دانش‌آموز الف', role: 'student', class_id: 20, active: 1 },
      { id: 11, name: 'دانش‌آموز غیرفعال', role: 'student', class_id: 20, active: false },
      { id: 12, name: 'دانش‌آموز صفر', role: 'student', class_id: 20, active: 0 },
      { id: 14, name: 'دانش‌آموز رشته‌ای', role: 'student', class_id: 20, active: 'false' },
      { id: 15, name: 'دانش‌آموز حذف‌شده', role: 'student', class_id: 20, active: 1, deleted: true },
      { id: 13, name: 'دانش‌آموز ب', role: 'student', class_id: 20, active: 1 },
    ]),
    classes: mapOf([{ id: 20, name: 'کلاس دوم', grade: 'دوم', mode: 'class', kind: 'class' }]),
    lookups: mapOf([{ id: 1, kind: 'grade', name: 'دوم' }]),
    subjects: mapOf([{ id: 1, name: 'ریاضی' }]),
    grades: mapOf([]),
    attendance: mapOf([{ id: 1, student_id: 10, class_id: 20, date: TODAY, status: 'present' }]),
    parent_links: mapOf([]),
    discipline: mapOf([]),
    leaves: mapOf([]),
    internships: mapOf([]),
    counselor_refs: mapOf([]),
    schedule: mapOf([]),
    bell_schedules: mapOf([]),
    schools: mapOf([{ id: 1, name: 'مدرسهٔ آزمون' }]),
    announcements: mapOf([]),
  };
  X.S.server = Object.assign({}, X.S.server, { school: { id: 1, name: 'مدرسهٔ آزمون', level: 'ابتدایی' }, ok: true, setupDone: true });
  X.S.session = 'test-session';
  X.S.user = { id: 1, name: 'مدیر', role: 'manager' };
  X.S.role = 'manager';
  X.S.route = 'home';
  X.S.queue = [];
  X.S.attDraft = null;
  X.S.gradeSel = null;
  X.S.gradeDraft = null;
  X.S.repClass = 20;
}

/* ═══ ۱) یک قاعدهٔ واحد برای فهرست/شمارش دانش‌آموزان کلاس ═════════════════ */
seedSchool();

eq(X.classRosterCount(20), 2, 'شمار دانش‌آموزان کلاس: غیرفعال (false و 0) شمرده نمی‌شود');
eq(X.classRoster(20).map(u => Number(u.id)).join(','), '10,13', 'فهرست کلاس فقط دانش‌آموزان فعال را دارد');
ok(!X.classRoster(20).some(u => [11, 12, 14, 15].includes(Number(u.id))),
  "غیرفعال با false / 0 / 'false' و ردیفِ deleted:true در فهرست کلاس نیستند");

const attIndex = X.PAGES.attendance([]);
ok(/۲ دانش‌آموز/.test(attIndex), 'صفحهٔ انتخاب کلاس برای حضور، شمار درست (۲) را نشان می‌دهد');
ok(!/۴ دانش‌آموز/.test(attIndex), 'صفحهٔ انتخاب کلاس، دانش‌آموز غیرفعال را نمی‌شمارد');

const attCls = X.PAGES.attendance(['20', '']);
ok(/۲ نفر/.test(attCls), 'دکمهٔ ثبت حضور همان شمارِ فهرست را می‌نویسد');
ok(!/۴ نفر/.test(attCls), 'دکمهٔ ثبت حضور دانش‌آموز غیرفعال را نمی‌شمارد');

const report = X.classReportTable(20);
eq((report.match(/<tr>/g) || []).length, 3, 'کارنامهٔ کلاس: یک سرستون + دو دانش‌آموز فعال');
ok(!/دانش‌آموز غیرفعال/.test(report) && !/دانش‌آموز صفر/.test(report), 'کارنامهٔ کلاس دانش‌آموز غیرفعال را چاپ نمی‌کند');

const studentsPage = X.PAGES.students();
ok(/۲ نفر/.test(studentsPage), 'صفحهٔ «دانش‌آموزان» هم همان شمارِ فعال را نشان می‌دهد');

/* ذخیرهٔ حضور نباید برای دانش‌آموز غیرفعال ردیف بسازد */
X.S.attDraft = { key: '20:' + TODAY, map: new Map([[11, 'absent'], [12, 'absent']]) };
X.S.route = 'attendance';
Promise.resolve(X.actAttendanceSave(20, '')).then(() => {
  const rows = X.list('attendance');
  eq(rows.length, 2, 'ذخیرهٔ حضور فقط برای دانش‌آموزان فعال ردیف نوشت (یکی موجود + یکی تازه)');
  ok(!rows.some(r => Number(r.student_id) === 11), 'برای دانش‌آموز غیرفعال (active:false) ردیف حضور نوشته نشد');
  ok(!rows.some(r => Number(r.student_id) === 12), 'برای دانش‌آموز غیرفعال (active:0) ردیف حضور نوشته نشد');
  ok(rows.some(r => Number(r.student_id) === 13), 'برای دانش‌آموز فعالِ تازه ردیف حضور نوشته شد');

  /* ═══ ۲) ادغام دو حسابِ تکراری: هیچ ردیفی روی حسابِ حذف‌شده جا نمی‌ماند ═══ */
  seedSchool();
  X.S.data.users.set(30, { id: 30, name: 'علی رضایی', role: 'student', class_id: 20, active: 1, national_id: '1234567890' });
  X.S.data.users.set(31, { id: 31, name: 'علی رضایی', role: 'student', class_id: 20, active: 1, national_id: '1234567890' });
  X.S.data.grades = mapOf([{ id: 101, student_id: 31, class_id: 20, subject_id: 1, term: 'نوبت اول', score: 18 }]);
  X.S.data.attendance = mapOf([{ id: 102, student_id: 31, class_id: 20, date: TODAY, status: 'absent' }]);
  X.S.data.discipline = mapOf([{ id: 103, student_id: 31, note: 'تأخیر' }]);
  X.S.data.leaves = mapOf([{ id: 104, student_id: 31, date: TODAY, status: 'approved' }]);
  X.S.data.internships = mapOf([{ id: 105, student_id: 31, hours: 8, location: 'کارگاه' }]);
  X.S.data.counselor_refs = mapOf([{ id: 106, student_id: 31, status: 'open', reason: 'مشاوره' }]);
  X.S.data.parent_links = mapOf([{ id: 107, parent_id: 40, student_id: 31 }]);
  X.S.data.users.set(40, { id: 40, name: 'پدر', role: 'parent', active: 1 });

  const merged = X.diagMergeUsers(30, [31]);
  ok(merged && merged.ok, 'ادغام انجام شد');
  for (const [col, ids] of [
    ['grades', '101'], ['attendance', '102'], ['discipline', '103'], ['leaves', '104'],
    ['internships', '105'], ['counselor_refs', '106'],
  ]) {
    const row = X.byId(col, ids);
    ok(row, 'ردیف ' + col + ' پس از ادغام مانده است (پاک نشده)');
    eq(Number(row.student_id), 30, 'ردیف ' + col + ' به حسابِ نگه‌داشته‌شده منتقل شد');
  }
  eq(Number(X.byId('parent_links', 107).student_id), 30, 'پیوند ولی هم به حسابِ نگه‌داشته‌شده منتقل شد');
  eq(X.byId('users', 31), null, 'حساب تکراری پاک شد');

  const orphanCheckDef = X.diagChecks.find(c => c.id === 'orphan-student-row');
  ok(orphanCheckDef, 'آزمون «ردیف وابسته به دانش‌آموزِ پاک‌شده» در سلامت داده هست');
  ok(orphanCheckDef.check().ok, 'پس از ادغامِ درست، هیچ ردیف یتیمی نمی‌ماند');
  X.S.data.grades.set(900, { id: 900, student_id: 999, class_id: 20, subject_id: 1, score: 12 });
  const orphanRes = orphanCheckDef.check();
  ok(!orphanRes.ok, 'ردیف یتیم (نمرهٔ دانش‌آموزِ ناموجود) دیده می‌شود');
  eq(orphanRes.count, 1, 'شمار ردیف‌های یتیم درست است');
  eq(orphanCheckDef.safe, false, 'پاک‌کردن ردیف‌های یتیم خودکار نیست (نابودی داده)');
  const healthHtml = X.PAGES.health();
  ok(healthHtml.includes('ردیفِ وابسته به دانش‌آموزِ پاک‌شده'), 'صفحهٔ «سلامت داده» این آزمون را نشان می‌دهد');
  X.S.data.grades.delete(900);

  /* ═══ ۳) «فرزندان من» در مسیر ابری: پیوند لغوشده می‌رود ═══════════════════ */
  seedSchool();
  X.S.user = { id: 50, name: 'ولی', role: 'parent' };
  X.S.data.parent_links = mapOf([{ id: 5, parent_id: 50, student_id: 60 }]);  /* پیوند واقعیِ سرور */

  eq(X.applyChildren([{ id: 70 }, { id: 71 }]), true, 'پیوند فرزندان تازه ساخته شد');
  eq(X.classRosterCount(20), 2, 'ساخت پیوند فرزند، کلاس‌ها را دست نمی‌زند');
  ok(X.S.data.parent_links.has(-70) && X.S.data.parent_links.has(-71), 'پیوند ساختگی هر دو فرزند هست');
  eq(X.applyChildren([{ id: 70 }, { id: 71 }]), false, 'pull تکراری تغییری نمی‌دهد (بی‌دلیل render نمی‌شود)');

  eq(X.applyChildren([{ id: 70 }]), true, 'کوتاه‌شدن فهرست فرزندان تشخیص داده شد');
  ok(X.S.data.parent_links.has(-70), 'فرزندِ باقی‌مانده پیوندش می‌ماند');
  ok(!X.S.data.parent_links.has(-71), 'پیوند فرزندِ لغوشده (student 71) پاک شد');
  ok(!X.S.data.parent_links.has(-71) && X.S.data.parent_links.has(5), 'پیوند واقعیِ سرور دست‌نخورده ماند');

  eq(X.applyChildren([]), true, 'فهرست خالیِ فرزندان هم پردازش می‌شود (پیش‌تر هیچ کاری نمی‌کرد)');
  ok(!X.S.data.parent_links.has(-70), 'با فهرست خالی، همهٔ پیوندهای ساختگیِ فرزندان رفتند');
  ok(X.S.data.parent_links.has(5), 'پیوند واقعیِ سرور با فهرست خالی هم می‌ماند');
  eq(X.applyChildren(undefined), false, 'نبودِ فیلد children هیچ داوری‌ای نمی‌کند (فرض «بی‌فرزند» غلط است)');
  ok(X.S.data.parent_links.has(5), 'با نبودِ فیلد، پیوندها دست‌نخورده می‌مانند');

  /* شمارش نهایی: هر دانش‌آموز فقط یک بار در فهرستِ کلاسش */
  seedSchool();
  const ids = X.classRoster(20).map(u => Number(u.id));
  eq(new Set(ids).size, ids.length, 'فهرست کلاس تکراری ندارد');

  console.log('XFEATURE-USER-STUDENT-OK checks=' + checks);
  try { win.close(); } catch (e) { /* noop */ }
  process.exit(0);          /* app.js زمان‌سنج/شنوندهٔ زنده دارد؛ آزمون نباید معلق بماند */
}).catch(e => {
  console.error('XFEATURE-USER-STUDENT-FAIL', e && (e.stack || e.message));
  process.exit(1);
});
