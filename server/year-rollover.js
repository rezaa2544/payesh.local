'use strict';
/* ═══════════════════════════════════════════════════════════════════
   ردیف ۱۹۵ — موج ۲ (p2 مادهٔ ۳۱، ۳۹، ۶۱): سال تحصیلی — ارتقای پایه، فارغ‌التحصیلی،
   بستن سال، پیش‌ثبت‌نام سال بعد هم‌زمان با سال جاری.
   همتای Dart: apps/payesh/packages/payesh_sync/lib/src/year_rollover.dart
   بردار مشترک Node ⇄ Dart: docs/cloud/contracts/year-rollover-vectors.json

   • پایهٔ بعد: ۱..۱۱ ⇒ +۱؛ آخرین پایهٔ مقطع مدرسه (ششم ابتدایی، نهم متوسطه اول، دوازدهم
     متوسطه دوم) ⇒ فارغ‌التحصیل؛ پایهٔ ناشناخته ⇒ unknown (تغییری نمی‌کند، مدیر درست می‌کند).
   • عنوان سال بعد: «۱۴۰۵–۱۴۰۶» ⇒ «۱۴۰۶–۱۴۰۷».
   • پیش‌ثبت‌نام = ردیف users با role=student، active=false و prereg=<عنوان سال بعد>،
     prereg_status ∈ pending|accepted|rejected. تا سال بسته نشده هرگز فعال نیست (نه وارد
     می‌شود، نه در فهرست‌ها شمرده می‌شود)؛ با بستن سال، «پذیرفته‌شده»ها دانش‌آموز سال تازه می‌شوند.
     سرور شکل ردیف را برای همهٔ نقش‌ها بررسی می‌کند (policy.canWriteRow ← preregIssue).
   ═══════════════════════════════════════════════════════════════════ */

const { gradeLevel } = require('./structure-repair');
const { validNationalId } = require('./util');

const GRADE_NAMES = Object.freeze(['اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم',
  'هفتم', 'هشتم', 'نهم', 'دهم', 'یازدهم', 'دوازدهم']);
const LEVEL_LAST = Object.freeze({ 'ابتدایی': 6, 'متوسطه اول': 9, 'متوسطه دوم': 12 });
const PREREG_STATUSES = Object.freeze(['pending', 'accepted', 'rejected']);
const FA = '۰۱۲۳۴۵۶۷۸۹';

function ascii(v) {
  return String(v == null ? '' : v).replace(/[۰-۹]/g, d => String(FA.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}
const toFa = s => String(s).replace(/\d/g, d => FA[+d]);

function levelOfGrade(n) {
  return n <= 0 ? '' : n <= 6 ? 'ابتدایی' : n <= 9 ? 'متوسطه اول' : 'متوسطه دوم';
}

/* پایهٔ بعد: { next: 'هشتم' } | { graduate: true } | { unknown: true } */
function nextGrade(grade, level) {
  const n = gradeLevel(grade);
  if (!n) return { unknown: true };
  const last = LEVEL_LAST[String(level || '').trim()] || LEVEL_LAST[levelOfGrade(n)];
  if (n >= last) return { graduate: true };
  return { next: GRADE_NAMES[n] };
}

/* «۱۴۰۵–۱۴۰۶» ⇒ «۱۴۰۶–۱۴۰۷»؛ نامعتبر ⇒ '' */
function nextYearTitle(title) {
  const m = /^\s*(\d{4})\s*[-–—/]\s*(\d{4})\s*$/.exec(ascii(title));
  if (!m || +m[2] !== +m[1] + 1) return '';
  return toFa(`${+m[1] + 1}–${+m[2] + 1}`);
}

/* عنوان سال معتبر؟ (۴ رقم – ۴ رقم پیاپی) */
function yearTitleOk(title) {
  const m = /^\s*(\d{4})\s*[-–—/]\s*(\d{4})\s*$/.exec(ascii(title));
  return !!m && +m[2] === +m[1] + 1;
}

const isPrereg = row => !!row && row.prereg != null && String(row.prereg).trim() !== '';

/* شکل ردیف پیش‌ثبت‌نام (users با prereg)؛ null = درست یا ردیف پیش‌ثبت‌نام نیست */
function preregIssue(row) {
  if (!isPrereg(row)) return null;
  if (!yearTitleOk(row.prereg)) return 'bad_year';
  if (String(row.role || '') !== 'student') return 'prereg_role';
  if (row.active !== false && row.active !== 0) return 'prereg_active';
  const name = String(row.name == null ? '' : row.name).trim();
  if (!name) return 'name_required';
  if (name.length > 100) return 'name_too_long';
  if (!gradeLevel(row.grade)) return 'bad_grade';
  if (!PREREG_STATUSES.includes(String(row.prereg_status || ''))) return 'bad_status';
  const nid = ascii(row.national_id).replace(/\D/g, '');
  if (nid && !validNationalId(nid)) return 'bad_national_id';
  const ph = ascii(row.parent_phone).replace(/\D/g, '');
  if (ph && !/^09\d{9}$/.test(ph)) return 'bad_phone';
  return null;
}

/* شکل ردیف school_years: عنوان معتبر */
function yearIssue(row) {
  if (!row || row.title === undefined) return null;
  return yearTitleOk(row.title) ? null : 'bad_year';
}

module.exports = { GRADE_NAMES, LEVEL_LAST, PREREG_STATUSES, nextGrade, nextYearTitle, yearTitleOk, isPrereg, preregIssue, yearIssue };
