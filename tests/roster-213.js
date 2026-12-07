#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۱۳ — «دانش‌آموز/کاربر» یک هویت در همهٔ امکانات: کلاس و «پایه + رشته»

   شکایت واقعی: در مدرسهٔ رشته‌محور (هنرستان) دانش‌آموز می‌تواند پایه و
   رشته داشته باشد و به کلاس وصل نباشد. صفحهٔ حضور و غیاب اپ بومی این را
   از قبل می‌فهمید (`fieldGroupMember`)، ولی نمره/گزارش‌ها فقط `class_id`
   را می‌دیدند؛ اسکوپ ابری (Gateway) هم فقط کلاس‌های `class_id` را می‌شناخت.
   نتیجه: یک دانش‌آموز در یک امکان عضو بود و در امکان دیگر نه — و با تغییر
   عضویت، نسخهٔ محلی دستگاه نه عضو تازه را می‌گرفت نه عضو رفته را می‌گذاشت.

   این آزمون (بدون آزمون نفوذ؛ همه رفتارهای مجاز/عادی):
     A. سرور محلی (store واقعی + policy + sync.pull/push):
        RI-01 یک قاعدهٔ عضویت: پایه/رشته با یکسان‌سازی (نیم‌فاصله، «۱۰»/«دهم»)
        RI-02 اسکوپ دبیرِ گروه: دانش‌آموزِ بی‌کلاسِ همان گروه را می‌بیند، گروه دیگر را نه
        RI-03 نمره و حضور: عضو همان گروه پذیرفته؛ دانش‌آموز گروه دیگر رد
        RI-04 `class_id` مقدم است؛ غیرفعال و «نیازمند پیگیری» عضو گروه نیستند
        RI-05 pull: بلوک scope + فرستادن دوبارهٔ فهرست وقتی مکان‌نما گذشته است
        RI-06 pull: خروج از اسکوپ ⇒ «deleted» همان دستگاه و حذف از scope
        RI-07 فهرست تازه هم allowlist کاربران را رعایت می‌کند (کد ملی/تلفن نشت نمی‌کند)
        RI-08 مدیر: scope.all و بدون ردیف اضافه
        RI-14 ولی: پیوند فرزند، دیدن دادهٔ او، و برداشتن پیوند ⇒ حذف از نسخهٔ محلی
        RI-15 حذف دانش‌آموز: tombstone به دبیر می‌رسد و از نسخهٔ محلی برداشته می‌شود
     B. HTTP واقعی (سرور بالا می‌آید):
        RI-09 setup/ورود/فهرست دبیر، نوشتن نمرهٔ گروه خود، رد نمره/حضور گروه دیگر
        RI-10 جابه‌جایی دبیر (کلاس تازه) فهرست تازه را در pull بعدی می‌آورد
     C. Gateway/PostgreSQL (PGlite + RLS واقعی):
        RI-11 scope.build برای گروه «پایه + رشته» و sqlPredicate
        RI-12 هویت ردیف در نوشتن (rosterVerdict) و رد ردیف دانش‌آموزِ کلاس دیگر
        RI-13 listFeed: بلوک scope + roster، پرش با scope_version، جداسازی مستأجر

   اجرا: node --experimental-sqlite --disable-warning=ExperimentalWarning tests/roster-213.js
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const policy = require(path.join(ROOT, 'server', 'policy.js'));
const roster = require(path.join(ROOT, 'server', 'roster.js'));
const sync = require(path.join(ROOT, 'server', 'sync.js'));
const tenancy = require(path.join(ROOT, 'server', 'tenancy.js'));
const scopeMod = require(path.join(ROOT, 'server', 'scope.js'));
const { openStore } = require(path.join(ROOT, 'server', 'db.js'));

let passed = 0;
let failed = 0;
const failures = [];
async function check(id, desc, fn) {
  try {
    const out = await fn();
    passed++;
    console.log(`PASS  ${id}  ${desc}  → ${out === undefined ? 'ok' : out}`);
  } catch (e) {
    failed++;
    failures.push(id);
    console.log(`FAIL  ${id}  ${desc}  → ${String((e && e.message) || e).slice(0, 400)}`);
  }
}
const eq = (a, b, msg) => assert.deepStrictEqual(a, b, msg);
const ok = (c, msg) => assert.ok(c, msg);

/* ── A. سرور محلی ─────────────────────────────────────────────────── */
function localSchool() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roster213-'));
  const store = openStore(path.join(dir, 'db.sqlite'));
  store.insert('schools', { name: 'هنرستان آزمون', level: 'متوسطه دوم', school_type: 'vocational' }, { id: 1 });
  store.insert('lookups', { kind: 'grade', name: 'دهم', order: 1 });
  store.insert('lookups', { kind: 'branch', name: 'نقشه کشی', order: 1 });
  store.insert('lookups', { kind: 'branch', name: 'گرافیک', order: 2 });
  /* کلاس‌های گروه (همان چیزی که مدیر یا ترمیم ساختار می‌سازد) */
  const clsA = store.insert('classes', { name: 'دهم نقشه کشی', grade: 'دهم', branch: 'نقشه کشی', mode: 'field', kind: 'class', capacity: 30 }, { id: 10 }).id;
  const clsB = store.insert('classes', { name: 'دهم گرافیک', grade: 'دهم', branch: 'گرافیک', mode: 'field', kind: 'class', capacity: 30 }, { id: 11 }).id;
  const room = store.insert('classes', { name: 'کارگاه', kind: 'room' }, { id: 12 }).id;
  const add = (id, data) => store.insert('users', Object.assign({ name: 'u' + id, role: 'student', active: true, school_id: 1 }, data), { id }).id;
  const s1 = add(101, { grade: 'دهم', field: 'نقشه‌کشی', class_id: null, national_id: '1000000101', phone: '09120000101' }); /* املای دیگر */
  const s2 = add(102, { grade: '۱۰', field: 'نقشه کشی', class_id: null, national_id: '1000000102' });                    /* رقم فارسی */
  const s3 = add(103, { grade: 'دهم', field: 'گرافیک', class_id: null, national_id: '1000000103' });                    /* گروه دیگر */
  const s4 = add(104, { grade: 'دهم', field: 'نقشه کشی', class_id: clsB, national_id: '1000000104' });                 /* کلاس دیگر */
  const s5 = add(105, { grade: 'دهم', field: 'نقشه کشی', class_id: null, active: false });                             /* غیرفعال */
  const s6 = add(106, { grade: 'دهم', field: 'نقشه کشی', class_id: null, followup_reason: 'کلاس حذف شد' });             /* پیگیری */
  const s7 = add(107, { grade: 'دهم', field: 'نقشه کشی', class_id: clsA, national_id: '1000000107' });                 /* عضو کلاس */
  const teacher = store.insert('users', { name: 'دبیر نقشه کشی', role: 'teacher', active: true, school_id: 1 }, { id: 100 }).id;
  /* ردیف ۲۱۳: دبیر با «پایه + رشته» به گروه منصوب شده، نه با class_id */
  store.insert('schedule', { class_id: null, teacher_id: teacher, grade: 'دهم', branch: 'نقشه‌کشی', day: 0, period: 1, subject_id: 1 }, { id: 300 });
  const manager = store.insert('users', { name: 'مدیر', role: 'manager', active: true, school_id: 1 }, { id: 1 }).id;
  return { store, clsA, clsB, room, s1, s2, s3, s4, s5, s6, s7, teacher, manager };
}

(async () => {
  if (!process.env.PAYESH_FIELD_KEYS) process.env.PAYESH_FIELD_KEYS = 'roster213:' + require('node:crypto').randomBytes(32).toString('base64');

  const L = localSchool();
  const { store } = L;
  const teacherUser = store.get('users', L.teacher);
  const managerUser = store.get('users', L.manager);
  const actorT = { user: teacherUser, role: 'teacher', device: { id: 'dev-213' } };
  const actorM = { user: managerUser, role: 'manager', device: { id: 'dev-mgr' } };

  await check('RI-01', 'یک قاعدهٔ عضویت: پایه/رشته با یکسان‌سازی، کلاس مقدم، غیرفعال/پیگیری بیرون', () => {
    const a = store.get('classes', L.clsA);
    const b = store.get('classes', L.clsB);
    ok(roster.memberOfClass(a, store.get('users', L.s1)), 'املای «نقشه‌کشی» عضو گروه است');
    ok(roster.memberOfClass(a, store.get('users', L.s2)), 'پایهٔ «۱۰» = «دهم»');
    ok(!roster.memberOfClass(a, store.get('users', L.s3)), 'گروه دیگر عضو نیست');
    ok(!roster.memberOfClass(a, store.get('users', L.s4)), 'class_id مقدم است (دانش‌آموز کلاس دیگر)');
    ok(!roster.memberOfClass(b, store.get('users', L.s4)) === false, 'دانش‌آموز کلاس B عضو B است');
    ok(!roster.memberOfClass(a, store.get('users', L.s5)), 'غیرفعال عضو گروه نیست');
    ok(!roster.memberOfClass(a, store.get('users', L.s6)), '«نیازمند پیگیری» عضو گروه نیست');
    ok(roster.memberOfClass(a, store.get('users', L.s7)), 'عضو کلاس A است');
    ok(!roster.memberOfClass(store.get('classes', L.room), store.get('users', L.s1)), 'اتاق هرگز گروه نیست');
    return 'keys=' + roster.key('نقشه‌کشی') + ' level=' + roster.gradeLevel('یازدهم');
  });

  await check('RI-02', 'اسکوپ دبیرِ «پایه + رشته»: گروه خودش (کلاس + بی‌کلاس‌ها) و نه گروه دیگر', () => {
    const scope = policy.buildScope(store, teacherUser);
    eq([...scope.classIds].sort(), [L.clsA], 'کلاس گروه خودش');
    eq([...scope.studentIds].sort(), [L.s1, L.s2, L.s7], 'اعضای گروه؛ نه کلاس دیگر/غیرفعال/پیگیری');
    ok(!scope.studentIds.has(L.s3), 'گروه دیگر در اسکوپ دبیر نیست');
    ok(scope.cohorts.has(roster.cohortKey('دهم', 'نقشه کشی')), 'گروه در cohorts است');
    const mgr = policy.buildScope(store, managerUser);
    ok(mgr.all, 'مدیر همه‌چیز');
    return 'classes=' + [...scope.classIds] + ' students=' + [...scope.studentIds].sort();
  });

  await check('RI-03', 'نمره و حضور: عضو همان گروه پذیرفته، دانش‌آموز گروه دیگر رد (student_not_in_class)', () => {
    const gradeOk = policy.canWriteRow(store, teacherUser, 'teacher', 'grades', { class_id: L.clsA, student_id: L.s1, score: 18, kind: 'monthly' }, null);
    eq(gradeOk, { ok: true }, 'نمرهٔ عضو بی‌کلاس گروه');
    const gradeBad = policy.canWriteRow(store, teacherUser, 'teacher', 'grades', { class_id: L.clsA, student_id: L.s3, score: 18, kind: 'monthly' }, null);
    eq(gradeBad, { ok: false, error: 'student_not_in_class' }, 'نمرهٔ گروه دیگر');
    const attOk = policy.canWriteRow(store, teacherUser, 'teacher', 'attendance', { class_id: L.clsA, student_id: L.s2, date: '2026-11-01', status: 'present' }, null);
    eq(attOk, { ok: true }, 'حضور عضو بی‌کلاس گروه');
    const attBad = policy.canWriteRow(store, teacherUser, 'teacher', 'attendance', { class_id: L.clsA, student_id: L.s3, date: '2026-11-01', status: 'present' }, null);
    eq(attBad, { ok: false, error: 'student_not_in_class' }, 'حضور گروه دیگر');
    const otherClass = policy.canWriteRow(store, teacherUser, 'teacher', 'grades', { class_id: L.clsB, student_id: L.s4, score: 18 }, null);
    eq(otherClass, { ok: false, error: 'out_of_scope' }, 'کلاس دیگر در برنامهٔ دبیر نیست');
    const mgr = policy.canWriteRow(store, managerUser, 'manager', 'grades', { class_id: L.clsA, student_id: L.s3, score: 18 }, null);
    eq(mgr, { ok: true }, 'مدیر');
    return 'own ok · other group student_not_in_class · other class out_of_scope';
  });

  await check('RI-04', 'کلاس مقدم است: دانش‌آموزِ کلاس B با همان پایه/رشته در فهرست A نیست', () => {
    const row = { class_id: L.clsA, student_id: L.s4, date: '2026-11-01', status: 'present' };
    eq(policy.canWriteRow(store, teacherUser, 'teacher', 'attendance', row, null), { ok: false, error: 'student_not_in_class' });
    /* و برعکس: دبیر B (با کلاس B در برنامه) او را می‌بیند */
    store.insert('schedule', { class_id: L.clsB, teacher_id: 200, day: 0, period: 1 }, { id: 301 });
    store.insert('users', { name: 'دبیر گرافیک', role: 'teacher', active: true }, { id: 200 });
    const t2 = store.get('users', 200);
    eq(policy.canWriteRow(store, t2, 'teacher', 'attendance', { class_id: L.clsB, student_id: L.s4, date: '2026-11-01', status: 'present' }, null), { ok: true });
    const bScope = policy.buildScope(store, t2);
    ok(bScope.studentIds.has(L.s4), 'عضو کلاس B');
    ok(bScope.studentIds.has(L.s3), 'دانش‌آموزِ بی‌کلاسِ گروه کلاس B هم عضو است (قاعدهٔ _isMember)');
    ok(!bScope.studentIds.has(L.s1), 'دبیر B دانش‌آموز A را نمی‌بیند');
    /* همین قاعده در ردهٔ دبیری که فقط با grade/branch منصوب شده بود (دبیر A) */
    ok(policy.buildScope(store, teacherUser).studentIds.has(L.s2), 'دبیر A عضو بی‌کلاس گروه خودش را دارد');
    return 'class_id wins · owned class cohort expanded';
  });

  await check('RI-05', 'pull: بلوک scope و فهرست تازه وقتی مکان‌نمای دستگاه از ردیف‌ها گذشته است', () => {
    /* یک نمرهٔ موجود برای عضو گروه، تا اسکوپ خواندن هم سنجیده شود */
    store.insert('grades', { student_id: L.s1, class_id: L.clsA, score: 16, kind: 'monthly', status: 'approved' }, { id: 500 });
    store.insert('grades', { student_id: L.s3, class_id: L.clsB, score: 15, kind: 'monthly', status: 'approved' }, { id: 501 });
    const p1 = sync.pull(store, actorT, { since: '1970-01-01T00:00:00.000Z' });
    ok(p1.scope && typeof p1.scope.version === 'string' && p1.scope.version.length === 16, 'scope.version');
    eq(p1.scope.student_ids, [L.s1, L.s2, L.s7], 'scope.student_ids');
    eq(p1.scope.class_ids, [L.clsA], 'scope.class_ids');
    const ids = (p, c) => (p.collections[c] || []).map(r => r.id).sort((a, b) => a - b);
    ok(ids(p1, 'grades').includes(500) && !ids(p1, 'grades').includes(501), 'نمرهٔ گروه خودش فقط');
    ok(!ids(p1, 'users').includes(L.s3), 'دانش‌آموز گروه دیگر نمی‌آید');
    /* مکان‌نما جلو می‌رود؛ سپس دبیر به گروه دوم هم منصوب می‌شود (ردیف دانش‌آموزان تغییر نمی‌کند) */
    const cursor = p1.server_time;
    store.insert('schedule', { class_id: L.clsB, teacher_id: L.teacher, day: 1, period: 2 }, { id: 302 });
    const p2 = sync.pull(store, actorT, { since: cursor, scope_version: p1.scope.version });
    ok(ids(p2, 'users').includes(L.s4), 'عضو تازهٔ فهرست (کلاس B) با pull تازه آمد');
    ok(ids(p2, 'classes').includes(L.clsB), 'کلاس تازه آمد');
    ok(p2.scope.version !== p1.scope.version, 'نسخهٔ اسکوپ عوض شد');
    return 'roster redelivery after cursor · users=' + ids(p2, 'users');
  });

  await check('RI-06', 'pull: خروج از گروه ⇒ همان دستگاه «deleted» می‌گیرد و scope کوچک می‌شود', () => {
    const before = sync.pull(store, actorT, { since: '1970-01-01T00:00:00.000Z' });
    /* دانش‌آموز از گروه «نقشه کشی» به رشتهٔ سومی می‌رود که دبیر هیچ گروهی از آن ندارد */
    store.update('users', L.s1, { field: 'الکترونیک', grade: 'دهم' });
    const after = sync.pull(store, actorT, { since: before.server_time, scope_version: before.scope.version });
    ok(!after.scope.student_ids.includes(L.s1), 'از scope بیرون رفت');
    const dels = after.deleted.map(d => d.collection + '/' + d.id);
    ok(dels.includes('users/' + L.s1), 'ردیف کاربر برای دستگاه deleted شد: ' + JSON.stringify(dels));
    ok(!dels.includes('grades/500'), 'نمرهٔ همان کلاس (کلاس همچنان در اسکوپ) پاک نمی‌شود');
    const again = sync.pull(store, actorT, { since: after.server_time });
    ok(again.deleted.length === 0, 'حذف عضویتی تکرار نمی‌شود');
    return 'deleted=' + JSON.stringify(dels);
  });

  await check('RI-07', 'فهرست تازه هم allowlist کاربران را رعایت می‌کند (کد ملی/تلفن دانش‌آموز نمی‌آید)', () => {
    const p = sync.pull(store, actorT, { since: '1970-01-01T00:00:00.000Z' });
    const rows = p.collections.users || [];
    const s2 = rows.find(u => Number(u.id) === L.s2);
    ok(s2, 'ردیف دانش‌آموز در فهرست هست');
    ok(s2.national_id === undefined, 'کد ملی دانش‌آموز حذف شد');
    ok(s2.phone === undefined, 'تلفن دانش‌آموز حذف شد');
    const self = rows.find(u => Number(u.id) === L.teacher);
    ok(self, 'ردیف خود دبیر هست');
    return 'allowlist ok';
  });

  await check('RI-08', 'مدیر: scope.all و بدون ردیف اضافهٔ عضویتی', () => {
    const p1 = sync.pull(store, actorM, { since: '1970-01-01T00:00:00.000Z' });
    ok(p1.scope.all === true, 'scope.all');
    eq(p1.scope.student_ids, [], 'مدیر فهرست عضویتی ندارد');
    const p2 = sync.pull(store, actorM, { since: p1.server_time });
    ok(!p2.collections.users, 'پاسخ بدون تغییر برای مدیر هیچ ردیف users ندارد');
    return 'manager all · no injected rows';
  });

  await check('RI-14', 'ولی: پیوند فرزند دسترسی همان فرزند را می‌دهد و برداشتن پیوند داده‌های او را از دستگاه می‌برد', () => {
    const pid = 300;
    store.insert('users', { name: 'ولی آزمون', role: 'parent', active: true }, { id: pid });
    store.insert('parent_links', { parent_id: pid, student_id: L.s2, relation: 'father' }, { id: 700 });
    store.insert('grades', { student_id: L.s2, class_id: L.clsA, score: 19, kind: 'monthly', status: 'approved' }, { id: 502 });
    const actorP = { user: store.get('users', pid), role: 'parent', device: { id: 'dev-parent-213' } };
    const scope = policy.buildScope(store, store.get('users', pid));
    eq([...scope.studentIds], [L.s2], 'فقط فرزند پیوندشده');
    const p1 = sync.pull(store, actorP, { since: '1970-01-01T00:00:00.000Z' });
    const ids = (p, c) => (p.collections[c] || []).map(r => Number(r.id));
    ok(ids(p1, 'users').includes(L.s2), 'فرزند در فهرست ولی هست');
    ok(ids(p1, 'grades').includes(502), 'نمرهٔ فرزند');
    ok(!ids(p1, 'users').includes(L.s3), 'فرزند دیگری نیست');
    store.remove('parent_links', 700);
    const p2 = sync.pull(store, actorP, { since: p1.server_time, scope_version: p1.scope.version });
    eq(p2.scope.student_ids, [], 'پیوند برداشته شد');
    const dels = p2.deleted.map(d => d.collection + '/' + d.id);
    ok(dels.includes('users/' + L.s2) && dels.includes('grades/502'), 'فرزند و داده‌هایش از نسخهٔ محلی برداشته شد: ' + JSON.stringify(dels));
    return 'parent link → scope → removal';
  });

  await check('RI-15', 'حذف دانش‌آموز: tombstone او به دبیر می‌رسد و از نسخهٔ محلی برداشته می‌شود', () => {
    const before = sync.pull(store, actorT, { since: '1970-01-01T00:00:00.000Z' });
    store.remove('users', L.s7);
    const after = sync.pull(store, actorT, { since: before.server_time, scope_version: before.scope.version });
    ok(!after.scope.student_ids.includes(L.s7), 'از scope بیرون رفت');
    const dels = after.deleted.map(d => d.collection + '/' + d.id);
    ok(dels.includes('users/' + L.s7), 'ردیف حذف‌شده به دستگاه دبیر رسید: ' + JSON.stringify(dels));
    const mgr = sync.pull(store, actorM, { since: '1970-01-01T00:00:00.000Z' });
    ok(mgr.deleted.some(d => d.collection === 'users' && Number(d.id) === L.s7), 'مدیر tombstone را می‌بیند');
    return 'deleted user propagated';
  });

  /* ── B. HTTP واقعی ────────────────────────────────────────────────── */
  const http = await startServer();
  const req = http.req;
  let mgrToken = null;
  let teacherToken = null;
  const pushOps = async (token, ops) => req('/api/sync', { method: 'POST', token, body: { ops } });

  await check('RI-09', 'HTTP: راه‌اندازی، فهرست دبیرِ گروه، نوشتن نمرهٔ گروه خود و رد گروه دیگر', async () => {
    const setup = await req('/api/setup', { method: 'POST', body: {
      school_name: 'هنرستان آزمون', manager_name: 'مدیر آزمون', password: 'Manager-99', phone: '09120000001',
      school_type: 'هنرستان', level: 'متوسطه دوم',
    } });
    eq(setup.status, 200, 'setup ' + JSON.stringify(setup.data));
    ok(setup.data.session && setup.data.session.token, 'توکن مدیر');
    mgrToken = setup.data.session.token;
    const seed = await pushOps(mgrToken, [
      { uid: 'c-200', collection: 'classes', id: 200, data: { name: 'دهم نقشه کشی', grade: 'دهم', branch: 'نقشه کشی', mode: 'field', kind: 'class' } },
      { uid: 'c-201', collection: 'classes', id: 201, data: { name: 'دهم گرافیک', grade: 'دهم', branch: 'گرافیک', mode: 'field', kind: 'class' } },
      { uid: 'u-100', collection: 'users', id: 100, data: { name: 'دبیر نقشه کشی', role: 'teacher', phone: '09120000002', national_id: '1000000002' } },
      { uid: 'u-101', collection: 'users', id: 101, data: { name: 'دانش‌آموز الف', role: 'student', grade: 'دهم', field: 'نقشه کشی', class_id: 200, phone: '09120000011', national_id: '1000000101' } },
      { uid: 'u-102', collection: 'users', id: 102, data: { name: 'دانش‌آموز ب', role: 'student', grade: 'دهم', field: 'نقشه کشی', class_id: 200, phone: '09120000012', national_id: '1000000102' } },
      { uid: 'u-103', collection: 'users', id: 103, data: { name: 'دانش‌آموز ج', role: 'student', grade: 'دهم', field: 'گرافیک', class_id: 201, phone: '09120000013', national_id: '1000000103' } },
      { uid: 's-300', collection: 'schedule', id: 300, data: { class_id: 200, teacher_id: 100, day: 0, period: 1 } },
      { uid: 'g-500', collection: 'grades', id: 500, data: { student_id: 101, class_id: 200, score: 16, kind: 'monthly', status: 'approved' } },
      { uid: 'g-501', collection: 'grades', id: 501, data: { student_id: 103, class_id: 201, score: 15, kind: 'monthly', status: 'approved' } },
    ]);
    eq(seed.status, 200, 'seed ' + JSON.stringify(seed.data));
    eq(seed.data.applied.length, 9, 'همهٔ ردیف‌های پایه نوشته شد');
    const login = await req('/api/auth/login', { method: 'POST', body: { phone: '09120000002', password: '1000000002' } });
    eq(login.status, 200, 'ورود دبیر ' + JSON.stringify(login.data));
    teacherToken = login.data.session.token;
    const pull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: teacherToken });
    eq(pull.status, 200, 'pull');
    ok(pull.data.scope && pull.data.scope.version, 'HTTP pull بلوک scope دارد');
    eq(pull.data.scope.class_ids, [200], 'کلاس گروه');
    eq(pull.data.scope.student_ids, [101, 102], 'دانش‌آموزان گروه');
    const users = (pull.data.collections.users || []).map(u => Number(u.id));
    ok(users.includes(101) && users.includes(102) && !users.includes(103), 'فهرست کاربران اسکوپ‌دار');
    const grades = (pull.data.collections.grades || []).map(g => Number(g.id));
    ok(grades.includes(500) && !grades.includes(501), 'نمرهٔ گروه خودش');
    const gOk = await pushOps(teacherToken, [{ uid: 't-g-1', collection: 'grades', id: 401, data: { student_id: 101, class_id: 200, score: 17, kind: 'monthly' } }]);
    eq(gOk.status, 200, 'push نمره');
    eq((gOk.data.applied || []).length, 1, 'نمرهٔ عضو گروه نوشته شد ' + JSON.stringify(gOk.data));
    const gBad = await pushOps(teacherToken, [{ uid: 't-g-2', collection: 'grades', id: 402, data: { student_id: 103, class_id: 200, score: 17, kind: 'monthly' } }]);
    eq(gBad.status, 200, 'push');
    eq((gBad.data.rejected || []).map(r => r.error), ['student_not_in_class'], 'نمرهٔ دانش‌آموز کلاس دیگر رد شد');
    const aBad = await pushOps(teacherToken, [{ uid: 't-a-2', collection: 'attendance', id: 402, data: { student_id: 103, class_id: 200, date: '2026-11-01', status: 'present' } }]);
    eq((aBad.data.rejected || []).map(r => r.error), ['student_not_in_class'], 'حضور دانش‌آموز کلاس دیگر رد شد');
    const aOk = await pushOps(teacherToken, [{ uid: 't-a-1', collection: 'attendance', id: 401, data: { student_id: 102, class_id: 200, date: '2026-11-01', status: 'late' } }]);
    eq((aOk.data.applied || []).length, 1, 'حضور عضو گروه نوشته شد');
    const after = await req('/api/v1/pull?collections=grades,attendance&since=1970-01-01T00:00:00.000Z', { token: teacherToken });
    const gIds = (after.data.collections.grades || []).map(g => Number(g.id));
    const aIds = (after.data.collections.attendance || []).map(a => Number(a.id));
    ok(gIds.includes(401) && !gIds.includes(402), 'نمرهٔ نوشته‌شده هست و ردشده نیست');
    ok(aIds.includes(401) && !aIds.includes(402), 'حضور نوشته‌شده هست و ردشده نیست');
    return 'scope HTTP ok · grade+attendance identity enforced';
  });

  await check('RI-10', 'HTTP: جابه‌جایی دبیر فهرست تازه را در pull بعدی می‌آورد و نمرهٔ گروه تازه مجاز است', async () => {
    const first = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: teacherToken });
    const cursor = first.data.server_time;
    const oldVersion = first.data.scope.version;
    const assign = await pushOps(mgrToken, [{ uid: 's-301', collection: 'schedule', id: 301, data: { class_id: 201, teacher_id: 100, day: 1, period: 2 } }]);
    eq((assign.data.applied || []).length, 1, 'برنامهٔ تازه');
    const next = await req('/api/v1/pull?since=' + encodeURIComponent(cursor) + '&scope_version=' + oldVersion, { token: teacherToken });
    const users = (next.data.collections.users || []).map(u => Number(u.id));
    ok(users.includes(103), 'دانش‌آموز کلاس تازه بدون تغییر ردیف آمد: ' + JSON.stringify(users));
    const classes = (next.data.collections.classes || []).map(c => Number(c.id));
    ok(classes.includes(201), 'کلاس تازه آمد');
    ok(next.data.scope.version !== oldVersion, 'نسخهٔ عضویت عوض شد');
    const gNew = await pushOps(teacherToken, [{ uid: 't-g-3', collection: 'grades', id: 403, data: { student_id: 103, class_id: 201, score: 19, kind: 'monthly' } }]);
    eq((gNew.data.applied || []).length, 1, 'نمرهٔ گروه تازه مجاز شد ' + JSON.stringify(gNew.data));
    const mgrPull = await req('/api/v1/pull?since=1970-01-01T00:00:00.000Z', { token: mgrToken });
    eq(mgrPull.data.scope.all, true, 'مدیر scope.all');
    return 'assignment propagates roster · version ' + oldVersion + ' → ' + next.data.scope.version;
  });

  await http.stop();

  /* ── C. Gateway/PostgreSQL ────────────────────────────────────────── */
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const { PGlite } = require(path.join(ROOT, 'node_modules', '@electric-sql', 'pglite'));
  const db = new PGlite();
  for (const sql of tenancy.SCHEMA_SQL) await db.query(sql);
  const pool = {
    async connect() { return { query: (s, p) => db.query(s, p), release() { /* single connection */ } }; },
    async query(s, p) { return db.query(s, p); },
    async end() { await db.query('RESET ROLE'); await db.close(); },
  };
  const op = (uid, collection, id, data, type = 'put') => ({ uid, collection, id, type, data });
  const claimsT = { tid: A, role: 'teacher', uid: 10 };
  const claimsM = { tid: A, role: 'manager', uid: 1 };
  const keys = (rows) => rows.map(r => r.collection + '/' + r.id).sort();

  await check('RI-11', 'Gateway: scope گروه «پایه + رشته» و sqlPredicate — بدون ردیف گروه دیگر/مستأجر دیگر', async () => {
    const seedA = [
      op('a-c1', 'classes', 1, { name: 'دهم نقشه کشی', grade: 'دهم', branch: 'نقشه کشی', mode: 'field', kind: 'class' }),
      op('a-c2', 'classes', 2, { name: 'دهم گرافیک', grade: 'دهم', branch: 'گرافیک', mode: 'field', kind: 'class' }),
      op('a-u10', 'users', 10, { name: 'دبیر', role: 'teacher' }),
      op('a-u11', 'users', 11, { name: 'الف', role: 'student', grade: 'دهم', field: 'نقشه‌کشی' }),
      op('a-u12', 'users', 12, { name: 'ب', role: 'student', grade: 'دهم', field: 'گرافیک' }),
      op('a-u13', 'users', 13, { name: 'ج', role: 'student', grade: '۱۰', field: 'نقشه کشی', class_id: 1 }),
      op('a-sch', 'schedule', 100, { teacher_id: 10, grade: 'دهم', branch: 'نقشه کشی', day: 0 }),
      op('a-g300', 'grades', 300, { student_id: 11, class_id: 1, score: 18, kind: 'monthly' }),
      op('a-g301', 'grades', 301, { student_id: 12, class_id: 2, score: 12, kind: 'monthly' }),
    ];
    const seedB = [
      op('b-c1', 'classes', 1, { name: 'دهم نقشه کشی', grade: 'دهم', branch: 'نقشه کشی', mode: 'field', kind: 'class' }),
      op('b-u10', 'users', 10, { name: 'دبیر ب', role: 'teacher' }),
      op('b-u911', 'users', 911, { name: 'دانش‌آموز ب', role: 'student', grade: 'دهم', field: 'نقشه کشی' }),
      op('b-g9300', 'grades', 9300, { student_id: 911, class_id: 1, score: 20, kind: 'monthly' }),
    ];
    eq((await tenancy.applyOps(pool, A, { ops: seedA, claims: claimsM })).counts.applied, seedA.length, 'seed A');
    eq((await tenancy.applyOps(pool, B, { ops: seedB, claims: { tid: B, role: 'manager', uid: 1 } })).counts.applied, seedB.length, 'seed B');
    await db.query(`SET ROLE ${tenancy.RUNTIME_ROLE}`);
    try {
      await db.query('BEGIN');
      await db.query("select set_config('app.tenant_id', $1, true)", [A]);
      const c = { query: (s, p) => db.query(s, p) };
      const sc = await scopeMod.build(c, { role: 'teacher', uid: 10 });
      eq(sc.classIds, [1], 'کلاس گروه (class_id از برنامه یا گروه)');
      eq(sc.studentIds.sort((a, b) => a - b), [11, 13], 'عضو بی‌کلاس + عضو کلاس، نه گروه دیگر');
      ok(sc.cohorts.some(x => roster.cohortKey(x.grade, x.branch) === roster.cohortKey('دهم', 'نقشه کشی')), 'cohorts');
      const sp = scopeMod.sqlPredicate(sc, 1);
      const q = await db.query(`select r.collection, r.record_id from product_records r where ${sp.sql} order by r.record_id`, sp.params);
      const k = q.rows.map(r => r.collection + '/' + r.record_id);
      ok(k.includes('grades/300') && !k.includes('grades/301'), 'نمرهٔ گروه خودش');
      ok(k.includes('users/11') && !k.includes('users/12') && !k.includes('users/911'), 'کاربران اسکوپ؛ مستأجر B دیده نمی‌شود');
      ok(!k.some(x => x.includes('9300')), 'ردیف مستأجر دیگر در SQL نیست');
      await db.query('COMMIT');
    } finally { await db.query('RESET ROLE'); }
    return 'scope classes=' + JSON.stringify([1]) + ' students=[11,13]';
  });

  await check('RI-12', 'Gateway: هویت ردیف در نوشتن — نمره/حضور گروه خودش پذیرفته، کلاس دیگر/گروه دیگر رد', async () => {
    await db.query(`SET ROLE ${tenancy.RUNTIME_ROLE}`);
    try {
      await db.query('BEGIN');
      await db.query("select set_config('app.tenant_id', $1, true)", [A]);
      const c = { query: (s, p) => db.query(s, p) };
      const sc = await scopeMod.build(c, { role: 'teacher', uid: 10 });
      eq(await scopeMod.rosterVerdict(c, sc, 'grades', { student_id: 11, class_id: 1 }), { ok: true }, 'عضو گروه');
      eq(await scopeMod.rosterVerdict(c, sc, 'grades', { student_id: 12, class_id: 1 }), { ok: false, error: 'student_not_in_class' }, 'دانش‌آموز گروه دیگر با class_id جعلی');
      eq(await scopeMod.rosterVerdict(c, sc, 'grades', { student_id: 11, class_id: 2 }), { ok: false, error: 'out_of_scope' }, 'کلاس دیگر');
      eq(await scopeMod.rosterVerdict(c, sc, 'attendance', { student_id: 12, class_id: 1 }), { ok: false, error: 'student_not_in_class' }, 'حضور دانش‌آموز دیگر');
      eq(await scopeMod.rosterVerdict(c, sc, 'grades', { student_id: 911, class_id: 1 }), { ok: false, error: 'student_not_in_class' }, 'دانش‌آموز مستأجر دیگر');
      eq(await scopeMod.rosterVerdict(c, sc, 'users', { id: 11 }), null, 'کاربر: این لایه دخالت نمی‌کند');
      await db.query('COMMIT');
    } finally { await db.query('RESET ROLE'); }
    /* مسیر واقعی push: کل دسته با یک ردیف ناهم‌هویت رد می‌شود و هیچ ردیفی نوشته نمی‌شود */
    let err = null;
    try {
      await tenancy.applyOps(pool, A, { claims: claimsT, ops: [
        op('x-1', 'grades', 310, { student_id: 11, class_id: 1, score: 19, kind: 'monthly' }),
        op('x-2', 'grades', 311, { student_id: 12, class_id: 1, score: 19, kind: 'monthly' }),
      ] });
    } catch (e) { err = e.code || String(e.message); }
    eq(err, 'student_not_in_class', 'دستهٔ دارای ردیف ناهم‌هویت رد شد');
    const chk = await db.query(`select count(*)::int as n from product_records where collection = 'grades' and record_id in (310, 311)`);
    eq(chk.rows[0].n, 0, 'هیچ ردیفی از دسته نوشته نشد (اتمی)');
    return 'row identity enforced atomically';
  });

  await check('RI-13', 'Gateway pull: scope + roster، پرش با scope_version، جداسازی دو مستأجر', async () => {
    await db.query(`SET ROLE ${tenancy.RUNTIME_ROLE}`);
    try {
      const feed = await tenancy.listFeed(pool, A, { limit: 200, claims: claimsT });
      const k = keys(feed.rows);
      ok(k.includes('grades/300') && !k.includes('grades/301'), 'ردیف‌های feed در اسکوپ');
      ok(!k.some(x => x.includes('9300') || x.includes('911')), 'هیچ ردیفی از مستأجر B');
      ok(feed.scope && feed.scope.role === 'teacher' && feed.scope.version, 'بلوک scope');
      eq(feed.scope.class_ids, [1], 'scope.class_ids');
      eq(feed.scope.student_ids, [11, 13], 'scope.student_ids');
      ok(feed.roster && feed.roster.users.map(u => u.id).sort((a, b) => a - b).join(',') === '10,11,13', 'roster.users در اسکوپ: ' + JSON.stringify((feed.roster.users || []).map(u => u.id)));
      eq(feed.roster.classes.map(c => c.id), [1], 'roster.classes');
      ok(feed.roster.users.every(u => u.data.national_id === undefined), 'roster هم allowlist است');
      const skip = await tenancy.listFeed(pool, A, { limit: 200, claims: claimsT, scopeVersion: feed.scope.version });
      eq(skip.roster, null, 'با همان نسخه، فهرست دوباره فرستاده نمی‌شود');
      const other = await tenancy.listFeed(pool, B, { limit: 200, claims: { tid: B, role: 'teacher', uid: 10 } });
      const kb = keys(other.rows);
      ok(!kb.some(x => x.endsWith('/300') || x.endsWith('/11') || x.endsWith('/13')), 'مستأجر B ردیف A را نمی‌بیند: ' + JSON.stringify(kb));
      ok((other.roster.users || []).every(u => u.id === 10), 'roster مستأجر B فقط خودش');
      return 'feed rows=' + k.length + ' · roster users=' + feed.roster.users.length;
    } finally { await db.query('RESET ROLE'); }
  });

  await pool.end();

  console.log('');
  console.log(`ROSTER-213 checks=${passed + failed} pass=${passed} fail=${failed}`);
  if (!failed) console.log('ROSTER-213-OK');
  else { console.log('failed: ' + failures.join(',')); console.log('ROSTER-213-FAIL'); }
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.log('ROSTER-213 harness error: ' + ((e && e.stack) || e));
  process.exit(2);
});

/* ── سرور HTTP واقعی با پوشهٔ دادهٔ موقت ─────────────────────────────── */
async function startServer() {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'roster213-http-'));
  const port = await new Promise((resolve, reject) => {
    const s = require('node:net').createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
  const BASE = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js'], {
    cwd: ROOT, env: Object.assign({}, process.env, {
      PORT: String(port), HOST: '127.0.0.1', PAYESH_DATA: TMP, PAYESH_LOG: '0',
      PAYESH_AUTO_BACKUP: '0', PAYESH_UPDATE_AUTO: '0', PAYESH_LIVE_MS: '0',
      PAYESH_OUTBOX_AUTO: '0', PAYESH_CLOUD_AUTO: '0', PAYESH_DEVICE_CAP: '1000',
      PAYESH_FIELD_KEYS: process.env.PAYESH_FIELD_KEYS,
    }), stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', d => { if (process.env.VERBOSE) console.error(String(d)); });
  const req = async (pathname, opts = {}) => {
    const headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
    if (opts.token) headers.authorization = 'Bearer ' + opts.token;
    const res = await fetch(BASE + pathname, {
      method: opts.method || 'GET', headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  };
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) {
    try { if ((await req('/api/health')).data && (await req('/api/health')).data.ok) break; } catch (e) { /* retry */ }
    await new Promise(r => setTimeout(r, 150));
  }
  return {
    req,
    async stop() {
      child.kill('SIGTERM');
      await new Promise(r => setTimeout(r, 300));
      try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* noop */ }
    },
  };
}
