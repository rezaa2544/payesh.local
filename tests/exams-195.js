#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   Row 195 — wave 3 (p2 21, 26, 63): exams as a real school holds them — نوبت اول/دوم/شهریور,
   internal or national (نهایی کشوری: grades 9, 11, 12 only), makeup (جبرانی) for the listed
   absentees, start time and length, venue, proctor (مراقب).

     X01  server/exam-rules.js = docs/cloud/contracts/exam-rules-vectors.json (every shape
          code, grade numbers)
     X02  local server: the manager's full exam is stored; every malformed vector is refused
          with its code; a teacher is refused (…_denied)
     X03  rules that read the school: a student/parent/inactive proctor → proctor_role; a
          national exam for a grade-10 class → national_grade; the same proctor or venue in
          an overlapping slot → proctor_busy / venue_busy; NEG: back-to-back, another day,
          another venue are accepted
     X04  cloud scope mirrors the shape checks (same codes)
     X05  Dart twin + web: same codes, shared vectors, a makeup only for its students, the
          web form refuses a national exam for a grade outside 9/11/12
   ═══════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let passed = 0, failed = 0;
const pending = [];
function check(id, desc, fn) {
  pending.push(async () => {
    try { const d = await fn(); passed++; console.log(`PASS  ${id}  ${desc}  → ${d === undefined ? 'ok' : d}`); }
    catch (e) { failed++; console.log(`FAIL  ${id}  ${desc}  → ${String((e && e.stack) || e)}`); }
  });
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const J = (x) => JSON.stringify(x);

const ex = require(path.join(ROOT, 'server/exam-rules'));
const policy = require(path.join(ROOT, 'server/policy'));
const scope = require(path.join(ROOT, 'server/scope'));
const sync = require(path.join(ROOT, 'server/sync'));
const { openStore } = require(path.join(ROOT, 'server/db'));
const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/cloud/contracts/exam-rules-vectors.json'), 'utf8'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'exams195-'));
const st = openStore(path.join(TMP, 'a.sqlite'));
st.insert('schools', { name: 'مدرسه', level: 'متوسطه دوم' }, { id: 1 });
const mgr = st.insert('users', { name: 'مدیر', role: 'manager', active: true });
const t1 = st.insert('users', { name: 'دبیر یک', role: 'teacher', active: true });
const t2 = st.insert('users', { name: 'دبیر دو', role: 'teacher', active: true });
const gone = st.insert('users', { name: 'دبیر رفته', role: 'teacher', active: false });
const kid = st.insert('users', { name: 'دانش‌آموز', role: 'student', active: true, class_id: 10 });
const par = st.insert('users', { name: 'ولی', role: 'parent', active: true });
st.insert('classes', { name: 'دهم ریاضی', grade: 'دهم' }, { id: 10 });
st.insert('classes', { name: 'یازدهم ریاضی', grade: 'یازدهم' }, { id: 11 });
let seq = 0;
const op = (collection, data, extra) => Object.assign({ uid: `x195-${++seq}`, collection, type: 'put', data }, extra || {});
const actor = (id) => { const u = st.get('users', id); return { user: u, role: policy.permRole(u.role), device: null }; };
const push = (id, ops) => sync.push(st, actor(id), { ops });
const D = '2026-12-20';
const exam = (x) => Object.assign({ date: D, kind: 'internal', title: 'ریاضی', school_id: 1 }, x || {});
const refused = (r, code) => r.rejected.length === 1 && r.rejected[0].error === code && !r.applied.length;

check('X01', 'shared vectors: every shape code + grade numbers', () => {
  for (const v of V.exam) assert(ex.examIssue(v.row) === v.issue, `${v.note}: want ${v.issue} got ${ex.examIssue(v.row)}`);
  for (const g of V.grade_no) assert(ex.gradeNo(g.in) === g.out, `gradeNo ${g.in} → ${ex.gradeNo(g.in)}`);
  const codes = new Set(V.exam.map(v => v.issue).filter(Boolean));
  return `${V.exam.length} rows (${codes.size} codes), ${V.grade_no.length} grades`;
});

check('X02', 'local server: full exam stored; malformed refused by code; teacher denied', () => {
  const full = exam({ term: 'first', start: '08:00', minutes: 90, venue: 'سالن اجتماعات', proctor_ids: [t1.id, t2.id], class_id: 11, kind: 'national' });
  const ok = push(mgr.id, [op('exams', full)]);
  assert(ok.applied.length === 1 && !ok.rejected.length, 'manager ' + J(ok));
  const row = st.get('exams', ok.applied[0].id);
  assert(row.term === 'first' && row.start === '08:00' && J(row.proctor_ids) === J([t1.id, t2.id]), J(row));
  const codes = [];
  for (const v of V.exam) {
    if (!v.issue) continue;
    const r = push(mgr.id, [op('exams', Object.assign({ school_id: 1 }, v.row))]);
    assert(refused(r, v.issue), `${v.note}: ${J(r)}`);
    codes.push(v.issue);
  }
  const t = push(t1.id, [op('exams', exam({ date: '2026-12-21' }))]);
  assert(t.rejected.length === 1 && /denied/.test(t.rejected[0].error) && !t.applied.length, 'teacher ' + J(t));
  return `stored national/11 with 2 proctors; refused ${codes.length}: ${[...new Set(codes)].join(',')}; teacher ${t.rejected[0].error}`;
});

check('X03', 'school data: proctor role, national class grade, proctor/venue clash; NEG controls accepted', () => {
  const out = [];
  for (const [who, id] of [['student', kid.id], ['parent', par.id], ['inactive', gone.id], ['unknown', 99999]]) {
    const r = push(mgr.id, [op('exams', exam({ date: '2026-12-22', proctor_ids: [id] }))]);
    assert(refused(r, 'proctor_role'), who + ' ' + J(r));
    out.push(who);
  }
  const n10 = push(mgr.id, [op('exams', exam({ date: '2026-12-22', kind: 'national', class_id: 10 }))]);
  assert(refused(n10, 'national_grade'), 'national grade 10 class ' + J(n10));
  // existing: 2026-12-20 08:00–09:30, proctors t1+t2, venue «سالن اجتماعات»
  const pb = push(mgr.id, [op('exams', exam({ start: '09:00', minutes: 60, proctor_ids: [t1.id] }))]);
  assert(refused(pb, 'proctor_busy'), 'proctor clash ' + J(pb));
  const vb = push(mgr.id, [op('exams', exam({ start: '08:30', venue: 'سالن اجتماعات' }))]);
  assert(refused(vb, 'venue_busy'), 'venue clash ' + J(vb));
  const noLen = push(mgr.id, [op('exams', exam({ start: '07:00', proctor_ids: [t2.id] }))]);
  assert(refused(noLen, 'proctor_busy'), 'default 90 minutes overlaps 08:00 ' + J(noLen));
  // NEG controls
  const back = push(mgr.id, [op('exams', exam({ start: '09:30', minutes: 60, proctor_ids: [t1.id], venue: 'سالن اجتماعات' }))]);
  assert(back.applied.length === 1, 'back-to-back accepted ' + J(back));
  const other = push(mgr.id, [op('exams', exam({ date: '2026-12-23', start: '08:00', proctor_ids: [t1.id], venue: 'سالن اجتماعات' }))]);
  assert(other.applied.length === 1, 'another day accepted ' + J(other));
  const room = push(mgr.id, [op('exams', exam({ start: '08:00', venue: 'کلاس ۱۲' }))]);
  assert(room.applied.length === 1, 'another venue accepted ' + J(room));
  const n11 = push(mgr.id, [op('exams', exam({ date: '2026-12-24', kind: 'national', class_id: 11 }))]);
  assert(n11.applied.length === 1, 'national for grade 11 accepted ' + J(n11));
  const mk = push(mgr.id, [op('exams', exam({ date: '2026-12-24', makeup: true, student_ids: [kid.id], term: 'first' }))]);
  assert(mk.applied.length === 1, 'makeup accepted ' + J(mk));
  return `proctor_role ×${out.length} (${out.join('/')}), national_grade, proctor_busy ×2, venue_busy; 5 NEG controls stored`;
});

check('X04', 'cloud scope mirrors the shape checks', () => {
  const sc = { role: 'manager' };
  const codes = [];
  for (const v of V.exam) {
    const r = scope.canWriteRow(sc, 'exams', v.row, null);
    if (v.issue) { assert(r && r.ok === false && r.error === v.issue, `${v.note}: ${J(r)}`); codes.push(v.issue); }
    else assert(!r || r.ok !== false || !/^(bad_|national_|makeup_|title_|venue_)/.test(String(r.error)), 'valid row refused ' + J(r));
  }
  return codes.length + ' codes';
});

check('X05', 'Dart twin + web: same codes, shared vectors, makeup audience, web national grade', () => {
  const d = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/lib/src/school_exams.dart'), 'utf8');
  const codes = new Set(V.exam.map(v => v.issue).filter(Boolean).concat(['proctor_role', 'proctor_busy', 'venue_busy']));
  for (const c of codes) assert(d.includes(`'${c}'`), 'dart code ' + c);
  assert(/if \(makeup\) return studentId != null && studentIds\.contains\(studentId\);/.test(d), 'makeup only for its students');
  const t = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/test/exams_195_test.dart'), 'utf8');
  assert(t.includes('exam-rules-vectors.json'), 'dart test reads the shared vectors');
  const u = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/lib/src/users.dart'), 'utf8');
  assert(/upcomingFor\([\s\S]{0,200}studentId: sid,/.test(u), 'student record passes the student id');
  const w = fs.readFileSync(path.join(ROOT, 'client/app.js'), 'utf8');
  assert(w.includes("امتحان نهایی کشوری فقط برای پایه‌های نهم، یازدهم و دوازدهم است"), 'web national grade check');
  return `${codes.size} codes in Dart, vectors shared, makeup audience, web check`;
});

(async () => {
  for (const p of pending) await p();
  try { st.db.close(); fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* noop */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (!failed) console.log('EXAMS-195-OK');
  process.exit(failed ? 1 : 0);
})();
