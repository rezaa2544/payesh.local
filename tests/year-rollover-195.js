#!/usr/bin/env node
'use strict';
/* ═══════════════════════════════════════════════════════════════════
   Row 195 — wave 2 (p2 31, 39, 61): the school year — promotion, graduation, closing the year,
   pre-registration for next year while this year runs.

     Y01  server/year-rollover.js = docs/cloud/contracts/year-rollover-vectors.json (next grade
          by the school's level, next year title, pre-registration shape)
     Y02  local server: a pre-registration (users row, active=false, prereg=<next year>) is
          accepted from the manager and refused when malformed (every code), from a teacher it is
          refused (…_denied); the school_years title must be a real year
     Y03  a pre-registered student cannot sign in (inactive) until enrolled; the enrolled row
          (prereg cleared, active) is an ordinary student
     Y04  the year close as the device sends it (one batch): school_years row 1 = new title +
          history, promoted grade/class, graduate inactive with `graduated`, repeat untouched
     Y05  cloud scope mirrors the shape checks (same codes)
     Y06  Dart twin exists with the same codes and the shared vectors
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

const yr = require(path.join(ROOT, 'server/year-rollover'));
const policy = require(path.join(ROOT, 'server/policy'));
const scope = require(path.join(ROOT, 'server/scope'));
const sync = require(path.join(ROOT, 'server/sync'));
const auth = require(path.join(ROOT, 'server/auth'));
const util = require(path.join(ROOT, 'server/util'));
const { openStore } = require(path.join(ROOT, 'server/db'));
const V = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/cloud/contracts/year-rollover-vectors.json'), 'utf8'));

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'year195-'));
const st = openStore(path.join(TMP, 'a.sqlite'));
st.insert('schools', { name: 'مدرسه', level: 'متوسطه اول' }, { id: 1 });
st.insert('school_years', { title: '۱۴۰۵–۱۴۰۶', active: true, school_id: 1 }, { id: 1 });
const mgr = st.insert('users', { name: 'مدیر', role: 'manager', active: true });
const teacher = st.insert('users', { name: 'دبیر', role: 'teacher', active: true });
st.insert('classes', { name: 'هفتم ۱', grade: 'هفتم' }, { id: 10 });
st.insert('classes', { name: 'هشتم ۱', grade: 'هشتم' }, { id: 11 });
st.insert('classes', { name: 'نهم ۱', grade: 'نهم' }, { id: 12 });
const s7 = st.insert('users', { name: 'سارا', role: 'student', class_id: 10, grade: 'هفتم', active: true });
const s7b = st.insert('users', { name: 'مینا', role: 'student', class_id: 10, grade: 'هفتم', active: true });
const s9 = st.insert('users', { name: 'نرگس', role: 'student', class_id: 12, grade: 'نهم', active: true });
let seq = 0;
const op = (collection, data, extra) => Object.assign({ uid: `y195-${++seq}`, collection, type: 'put', data }, extra || {});
const actor = (id) => { const u = st.get('users', id); return { user: u, role: policy.permRole(u.role), device: null }; };
const push = (id, ops) => sync.push(st, actor(id), { ops });
const prereg = (x) => Object.assign({ name: 'آوا کریمی', role: 'student', active: false, prereg: '۱۴۰۶–۱۴۰۷', prereg_status: 'pending', grade: 'هفتم', national_id: '0012345678', parent_phone: '09121234567' }, x || {});
let preId = 0;

check('Y01', 'shared vectors: next grade / next year / pre-registration shape', () => {
  for (const v of V.next_grade) assert(J(yr.nextGrade(v.grade, v.level)) === J(v.want), 'next ' + J(v) + ' got ' + J(yr.nextGrade(v.grade, v.level)));
  for (const [a, b] of V.next_year) assert(yr.nextYearTitle(a) === b, 'year ' + a + ' got ' + yr.nextYearTitle(a));
  for (const v of V.prereg) assert(yr.preregIssue(v.row) === v.issue, 'prereg ' + J(v) + ' got ' + yr.preregIssue(v.row));
  return `${V.next_grade.length} grades, ${V.next_year.length} titles, ${V.prereg.length} rows`;
});

check('Y02', 'pre-registration: manager ok, malformed refused (every code), teacher role_denied, school_years title', () => {
  const ok = push(mgr.id, [op('users', prereg())]);
  assert(ok.applied.length === 1, 'manager ' + J(ok));
  preId = ok.applied[0].id;
  const stored = st.get('users', preId);
  assert(stored && stored.active === false && stored.prereg === '۱۴۰۶–۱۴۰۷', J(stored));
  const codes = [];
  for (const v of V.prereg) {
    if (!v.issue) continue;
    const r = push(mgr.id, [op('users', v.row)]);
    assert(r.rejected[0] && r.rejected[0].error === v.issue, v.issue + ' ' + J(r));
    codes.push(v.issue);
  }
  const t = push(teacher.id, [op('users', prereg({ name: 'دیگر', national_id: '' }))]);
  assert(t.rejected[0] && /denied/.test(t.rejected[0].error) && !t.applied.length, 'teacher ' + J(t));
  const y0 = st.get('school_years', 1);
  const bad = push(mgr.id, [op('school_years', Object.assign({}, y0, { title: 'سال تازه' }), { id: 1, base_version: y0._version })]);
  assert(bad.rejected[0] && bad.rejected[0].error === 'bad_year', 'year ' + J(bad));
  return 'refused: ' + codes.join(',') + ' · teacher ' + t.rejected[0].error + ' · bad_year';
});

check('Y03', 'a pre-registered student cannot sign in (inactive) — refused by auth.login', () => {
  const u = st.get('users', preId);
  assert(u.active === false, 'inactive');
  st.update('users', preId, { password_hash: util.pbkdf2Hash('pass-1234') });
  const r = auth.login(st, { phone: '0012345678', password: 'pass-1234' });
  assert(r && r.ok === false && r.error === 'bad_credentials', 'prereg login ' + J(r));
  return 'login by national id → ' + r.error;
});

check('Y04', 'year close batch: school_years history, promote with class, graduate, repeat, enroll', () => {
  const y0 = st.get('school_years', 1);
  const now = new Date().toISOString();
  const u7 = st.get('users', s7.id), u9 = st.get('users', s9.id), pre = st.get('users', preId);
  pre.prereg_status = 'accepted';
  const ops = [
    op('school_years', Object.assign({}, y0, { title: '۱۴۰۶–۱۴۰۷', active: true, started_at: now, history: [{ title: '۱۴۰۵–۱۴۰۶', closed_at: now, promoted: 1, repeated: 1, graduated: 1, left: 0, enrolled: 1 }] }), { id: 1, base_version: y0._version }),
    op('users', Object.assign({}, u7, { grade: 'هشتم', class_id: 11 }), { id: s7.id, base_version: u7._version }),
    op('users', Object.assign({}, u9, { active: false, graduated: '۱۴۰۵–۱۴۰۶' }), { id: s9.id, base_version: u9._version }),
    op('users', Object.assign({}, pre, { active: true, prereg: null, prereg_status: null, enrolled_year: '۱۴۰۶–۱۴۰۷', class_id: null, followup_reason: 'دانش‌آموز تازه', followup_ack: false }), { id: preId, base_version: pre._version }),
  ];
  const r = push(mgr.id, ops);
  assert(r.applied.length === 4 && !r.rejected.length, J(r));
  const y = st.get('school_years', 1);
  assert(y.title === '۱۴۰۶–۱۴۰۷' && y.active === true && y.history.length === 1 && y.history[0].title === '۱۴۰۵–۱۴۰۶', J(y));
  assert(st.get('users', s7.id).grade === 'هشتم' && st.get('users', s7.id).class_id === 11, 'promoted');
  assert(st.get('users', s9.id).active === false && st.get('users', s9.id).graduated === '۱۴۰۵–۱۴۰۶', 'graduated');
  assert(st.get('users', s7b.id).grade === 'هفتم' && st.get('users', s7b.id).class_id === 10, 'repeat untouched');
  const e = st.get('users', preId);
  assert(e.active === true && !e.prereg && e.enrolled_year === '۱۴۰۶–۱۴۰۷', 'enrolled ' + J(e));
  const li = auth.login(st, { phone: '0012345678', password: 'pass-1234' });
  assert(li && li.error !== 'bad_credentials', 'enrolled student signs in ' + J(li).slice(0, 200));
  return 'year ۱۴۰۶–۱۴۰۷, 1 promoted (هفتم ۱ ⇒ هشتم ۱), 1 graduated, 1 repeat, 1 enrolled';
});

check('Y05', 'cloud scope mirrors the shape checks', () => {
  const sc = { role: 'manager' };
  const codes = [];
  for (const v of V.prereg) {
    const r = scope.canWriteRow(sc, 'users', v.row, null);
    if (v.issue) { assert(r && r.ok === false && r.error === v.issue, v.issue + ' ' + J(r)); codes.push(v.issue); }
    else assert(!r || r.ok !== false || !/prereg|bad_|name_/.test(String(r.error)), 'valid row refused ' + J(r));
  }
  const y = scope.canWriteRow(sc, 'school_years', { title: 'x' }, null);
  assert(y && y.error === 'bad_year', J(y));
  return codes.length + ' codes + bad_year';
});

check('Y06', 'Dart twin: same codes, shared vectors, users list skips pre-registrations', () => {
  const d = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/lib/src/year_rollover.dart'), 'utf8');
  for (const c of ['bad_year', 'prereg_role', 'prereg_active', 'name_required', 'name_too_long', 'bad_grade', 'bad_status', 'bad_national_id', 'bad_phone']) assert(d.includes(`'${c}'`), 'dart code ' + c);
  const t = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/test/year_rollover_195_test.dart'), 'utf8');
  assert(t.includes('year-rollover-vectors.json'), 'dart test reads the shared vectors');
  const u = fs.readFileSync(path.join(ROOT, 'apps/payesh/packages/payesh_sync/lib/src/users.dart'), 'utf8');
  assert(/r\.data\['prereg'\]\)\.isNotEmpty\) continue;/.test(u), 'users list skips prereg');
  return 'codes + vectors + users filter';
});

(async () => {
  for (const p of pending) await p();
  try { st.db.close(); fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* noop */ }
  console.log(`\n${passed} passed, ${failed} failed`);
  if (!failed) console.log('YEAR-ROLLOVER-195-OK');
  process.exit(failed ? 1 : 0);
})();
