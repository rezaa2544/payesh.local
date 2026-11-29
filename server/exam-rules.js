'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۱۹۵ موج ۳ (p2 21، 26، 63) — امتحانات واقعی مدرسه: نوبت اول/دوم/شهریور، داخلی یا
   نهایی کشوری، امتحان جبرانی برای غایبان، ساعت و مدت، محل برگزاری و مراقب.
   همتای Dart: apps/payesh/packages/payesh_sync/lib/src/school_exams.dart
   (بردارهای مشترک: docs/cloud/contracts/exam-rules-vectors.json).

     exams { date, kind: internal | national, term?: first | second | retake,
             start?: HH:MM, minutes?: 15..300, venue?, proctor_ids?: [userId…],
             makeup?: true, student_ids?: [userId…] (فقط جبرانی), subject_id?, class_id?,
             grade?, branch?, title, moved_from? }

   قاعده‌ها:
     • امتحان نهایی کشوری فقط برای پایه‌های نهم، یازدهم و دوازدهم است (national_grade)؛
       جبرانیِ نهایی دست مدرسه نیست (national_makeup).
     • جبرانی (makeup) باید فهرست دانش‌آموزان غایب را داشته باشد (makeup_students)؛
       بدون جبرانی، فهرست دانش‌آموز معنا ندارد (bad_students).
     • مراقب از کارکنان مدرسه است، نه دانش‌آموز/ولی (proctor_role)؛ یک مراقب و یک محل در
       یک روز دو امتحانِ هم‌پوشان نمی‌گیرند (proctor_busy / venue_busy).
   ═══════════════════════════════════════════════════════════════════ */

const { isoDay } = require('./school-calendar');

const KINDS = Object.freeze(['internal', 'national']);
const TERMS = Object.freeze(['first', 'second', 'retake']);
const TERM_FA = Object.freeze({ first: 'نوبت اول', second: 'نوبت دوم', retake: 'شهریور (تجدیدی)' });
const NATIONAL_GRADES = Object.freeze([9, 11, 12]);
const ORDINAL = Object.freeze({ اول: 1, دوم: 2, سوم: 3, چهارم: 4, پنجم: 5, ششم: 6, هفتم: 7, هشتم: 8, نهم: 9, دهم: 10, یازدهم: 11, دوازدهم: 12 });
const NOT_PROCTOR = new Set(['student', 'parent']);
const LIMITS = Object.freeze({ title: 200, venue: 60, proctors: 10, students: 200, minMinutes: 15, maxMinutes: 300 });
const DEFAULT_MINUTES = 90;

const str = (v) => String(v == null ? '' : v).trim();

/* شمارهٔ پایه از «۱۱» / «11» / «یازدهم» / «پایهٔ یازدهم»؛ ناشناخته = null */
function gradeNo(v) {
  const s = str(v).replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/^پایه(ٔ|ی)?\s*/, '').trim();
  if (/^\d{1,2}$/.test(s)) return Number(s);
  return Object.prototype.hasOwnProperty.call(ORDINAL, s) ? ORDINAL[s] : null;
}
const nationalOk = (g) => { const n = gradeNo(g); return n == null || NATIONAL_GRADES.includes(n); };
const posInt = (v) => Number.isInteger(v) && v > 0;

function idList(v, max) {
  if (!Array.isArray(v) || v.length > max) return null;
  const out = [];
  for (const x of v) {
    const n = typeof x === 'string' && /^\d+$/.test(x) ? Number(x) : x;
    if (!posInt(n) || out.includes(n)) return null;
    out.push(n);
  }
  return out;
}

function minutesOf(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(str(hhmm));
  return m ? (+m[1]) * 60 + (+m[2]) : null;
}

/* شکل ردیف exams؛ null = درست */
function examIssue(row) {
  if (!row) return null;
  if (!isoDay(row.date)) return 'bad_date';
  const kind = row.kind == null || row.kind === '' ? 'internal' : String(row.kind);
  if (!KINDS.includes(kind)) return 'bad_kind';
  if (row.term != null && row.term !== '' && !TERMS.includes(String(row.term))) return 'bad_term';
  if (row.start != null && row.start !== '' && minutesOf(row.start) == null) return 'bad_time';
  if (row.minutes != null && row.minutes !== '') {
    const n = Number(row.minutes);
    if (!Number.isInteger(n) || n < LIMITS.minMinutes || n > LIMITS.maxMinutes) return 'bad_minutes';
  }
  if (str(row.title).length > LIMITS.title) return 'title_too_long';
  if (str(row.venue).length > LIMITS.venue) return 'venue_too_long';
  if (row.proctor_ids != null && idList(row.proctor_ids, LIMITS.proctors) == null) return 'bad_proctors';
  const makeup = row.makeup === true || row.makeup === 1;
  if (row.makeup != null && typeof row.makeup !== 'boolean' && row.makeup !== 0 && row.makeup !== 1) return 'bad_makeup';
  if (makeup) {
    const s = idList(row.student_ids, LIMITS.students);
    if (!s || s.length === 0) return 'makeup_students';
  } else if (row.student_ids != null && !(Array.isArray(row.student_ids) && row.student_ids.length === 0)) {
    return 'bad_students';
  }
  if (kind === 'national') {
    if (makeup) return 'national_makeup';
    if (!nationalOk(row.grade)) return 'national_grade';
  }
  return null;
}

/* [شروع، پایان) به دقیقه؛ بی‌ساعت = null (هم‌پوشانی سنجیده نمی‌شود) */
function spanOf(row) {
  const s = minutesOf(row && row.start);
  if (s == null) return null;
  const n = Number(row.minutes);
  return [s, s + (Number.isInteger(n) && n > 0 ? n : DEFAULT_MINUTES)];
}

const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];

/* قاعده‌های وابسته به دادهٔ مدرسه: نقش مراقب، پایهٔ کلاسِ امتحان نهایی، تداخل مراقب/محل */
function examStoreIssue(store, row, id) {
  if (!row || !store || typeof store.all !== 'function') return null;
  const users = new Map(store.all('users').map(u => [Number(u.id), u]));
  const proctors = idList(row.proctor_ids || [], LIMITS.proctors) || [];
  for (const p of proctors) {
    const u = users.get(p);
    if (!u || NOT_PROCTOR.has(String(u.role)) || u.active === false || u.active === 0) return 'proctor_role';
  }
  if (String(row.kind) === 'national' && row.class_id != null && row.class_id !== '') {
    const c = store.all('classes').find(k => Number(k.id) === Number(row.class_id));
    if (c && !nationalOk(c.grade)) return 'national_grade';
  }
  const span = spanOf(row);
  if (!span) return null;
  const venue = str(row.venue);
  for (const e of store.all('exams')) {
    if (id != null && Number(e.id) === Number(id)) continue;
    if (String(e.date) !== String(row.date)) continue;
    const other = spanOf(e);
    if (!other || !overlaps(span, other)) continue;
    const theirs = idList(e.proctor_ids || [], 1000) || [];
    if (proctors.some(p => theirs.includes(p))) return 'proctor_busy';
    if (venue && str(e.venue) === venue) return 'venue_busy';
  }
  return null;
}

module.exports = {
  KINDS, TERMS, TERM_FA, NATIONAL_GRADES, LIMITS, DEFAULT_MINUTES,
  examIssue, examStoreIssue, minutesOf, spanOf, gradeNo, nationalOk,
};
