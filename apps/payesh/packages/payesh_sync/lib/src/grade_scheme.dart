// Row 197 Q08/Q09 (F34, F35) — the three ways a grade is given in Iranian schools, the same
// rules as server/grade-scheme.js (web twin in client/pages.js `gradeSchemeOf`):
//   * numeric — 0..20, نوبت اول / نوبت دوم / پایانی (متوسطه اول و دوم، دروس عمومی هنرستان);
//   * modular (ارزشیابی پودمانی) — دروس شایستگی هنرستان فنی‌وحرفه‌ای و کاردانش: ۵ پودمان مستقل؛
//     نمرهٔ هر پودمان = شایستگی (۱ عدم احراز، ۲ احراز، ۳ بالاتر از حد انتظار) × ۵ + مستمر (۰ تا ۵،
//     گام ۰٫۵). قبولی هر پودمان ۱۲؛ درس وقتی قبول است که هر ۵ پودمان ≥ ۱۲ باشد و نمرهٔ درس میانگین
//     پودمان‌هاست؛ وگرنه «ناتمام» و فقط پودمان‌های ناتمام دوباره ارزشیابی می‌شوند (تک‌ماده ندارد);
//   * descriptive (ارزشیابی کیفی‌ـ‌توصیفی) — دورهٔ ابتدایی: خیلی خوب / خوب / قابل قبول / نیاز به
//     تلاش بیشتر، بی‌نمرهٔ عددی.
import 'records.dart';
import 'school_structure.dart' show levelOf;

enum GradeScheme {
  numeric('نمرهٔ ۰ تا ۲۰'),
  modular('ارزشیابی پودمانی'),
  descriptive('ارزشیابی کیفی‌ـ‌توصیفی');

  const GradeScheme(this.labelFa);
  final String labelFa;
}

/// The four levels of descriptive assessment, best first (stored as this text in `level`).
const List<String> descriptiveLevels = [
  'خیلی خوب',
  'خوب',
  'قابل قبول',
  'نیاز به تلاش بیشتر',
];

/// Competency levels of a module (stored as 1/2/3 in `competency`).
const Map<int, String> competencyLevels = {
  1: 'عدم احراز شایستگی',
  2: 'احراز شایستگی',
  3: 'بالاتر از حد انتظار',
};

const int moduleCount = 5;
const num modulePass = 12;

/// School types whose competency (workshop) subjects are assessed by modules.
const Set<String> modularSchoolTypes = {'vocational', 'kardanesh'};

/// Which scheme a subject of this school is graded with. [school] is `schools/1`, [subject]
/// the subject row. An explicit `modular: true/false` on the subject wins; otherwise a
/// workshop subject of a هنرستان (فنی‌وحرفه‌ای / کاردانش) is modular. Every subject of an
/// ابتدایی school is descriptive.
GradeScheme gradeSchemeOf(
  Map<String, Object?>? school,
  Map<String, Object?>? subject,
) {
  if (levelOf(school?['level']) == 'ابتدایی') return GradeScheme.descriptive;
  final m = subject?['modular'];
  if (m == true) return GradeScheme.modular;
  if (m == false) return GradeScheme.numeric;
  final t = SchoolRecords.str(school?['school_type']);
  if (modularSchoolTypes.contains(t) && subject?['workshop'] == true) {
    return GradeScheme.modular;
  }
  return GradeScheme.numeric;
}

const String _fa = '۰۱۲۳۴۵۶۷۸۹';
String _faNum(Object n) =>
    '$n'.replaceAllMapped(RegExp('[0-9]'), (m) => _fa[int.parse(m[0]!)]);

/// The `term` text of module [k] (1..5): «پودمان ۱».
String moduleTerm(int k) => 'پودمان ${_faNum(k)}';

/// Module number of a `term` text, or null.
int? moduleOfTerm(Object? term) {
  final t = SchoolRecords.str(
    term,
  ).replaceAllMapped(RegExp('[۰-۹]'), (m) => '${m[0]!.codeUnitAt(0) - 0x06F0}');
  final m = RegExp(r'^پودمان\s*([1-5])$').firstMatch(t);
  return m == null ? null : int.parse(m[1]!);
}

/// Score of a module: competency × 5 + continuous.
num moduleScore(int competency, num continuous) {
  final v = competency * 5 + continuous;
  return v == v.truncateToDouble() ? v.toInt() : v;
}

// Row 197 Q13 (F40, F39) — the same as server/grade-scheme.js:
//   * `absent`: 'unexcused' («غ», غیبت غیرموجه در امتحان — مادهٔ ۷۳ آیین‌نامهٔ متوسطه) ⇒ score 0;
//     'excused' (غیبت موجه) ⇒ no score until the make-up exam; numeric rows only.
//   * `exam`: 'internal' | 'national' (امتحان نهایی کشوری) — national only on «پایانی», numeric
//     rows only, and written by the manager alone (server: national_readonly).
//   * «شهریور»: the retake session of a course whose «پایانی» is below 10 ([courseOutcome]).

/// `absent` values of a grade row.
const List<String> examAbsentKinds = ['unexcused', 'excused'];

/// `exam` values of a grade row.
const List<String> examKinds = ['internal', 'national'];

const String finalTerm = 'پایانی';
const String retakeTerm = 'شهریور';
const num passMark = 10;

/// The result of a numeric course from its «پایانی» and «شهریور» scores (null = none yet).
enum CourseStatus {
  pending(''),
  pass('قبول'),
  retake('تجدیدی'),
  passRetake('قبول در شهریور'),
  failed('مردود');

  const CourseStatus(this.labelFa);
  final String labelFa;
}

/// Same as server `courseOutcome`: below 10 at «پایانی» ⇒ retake (تجدیدی); a «شهریور» score
/// replaces the final one.
({CourseStatus status, num? score}) courseOutcome(
  num? finalScore,
  num? retake,
) {
  if (finalScore == null) return (status: CourseStatus.pending, score: null);
  if (finalScore >= passMark) {
    return (status: CourseStatus.pass, score: finalScore);
  }
  if (retake == null) return (status: CourseStatus.retake, score: finalScore);
  return retake >= passMark
      ? (status: CourseStatus.passRetake, score: retake)
      : (status: CourseStatus.failed, score: retake);
}

String _latinTerm(Object? t) => SchoolRecords.str(t).trim().replaceAllMapped(
  RegExp('[۰-۹]'),
  (m) => '${m[0]!.codeUnitAt(0) - 0x06F0}',
);

String? _absentIssue(Map<String, Object?> row, String kind, bool empty) {
  final a = SchoolRecords.str(row['absent']).trim();
  if (a.isEmpty) return null;
  if (!examAbsentKinds.contains(a)) return 'bad_absent';
  if (kind == 'descriptive' || kind == 'module') return 'bad_absent';
  if (a == 'unexcused') {
    final s = row['score'];
    final v = s is num ? s : num.tryParse('${s ?? ''}'.trim());
    return v == 0 ? null : 'bad_absent';
  }
  return empty ? null : 'bad_absent';
}

String? _examIssue(Map<String, Object?> row, String kind) {
  final e = SchoolRecords.str(row['exam']).trim();
  if (e.isEmpty) return null;
  if (!examKinds.contains(e)) return 'bad_exam';
  if (e == 'national' && _latinTerm(row['term']) != finalTerm) {
    return 'bad_exam';
  }
  if (e == 'national' && (kind == 'descriptive' || kind == 'module')) {
    return 'bad_exam';
  }
  return null;
}

/// Same rules as server `gradeIssue` (null = fine): a modular grade row has `competency` 1..3,
/// `continuous` 0..5 in steps of 0.5 and `score` = competency × 5 + continuous; a descriptive
/// row has one of [descriptiveLevels] and no score; a numeric score is 0..20.
String? gradeRowIssue(Map<String, Object?> row) {
  final kind = SchoolRecords.str(row['kind']);
  final score = row['score'];
  num? n(Object? v) => v is num ? v : num.tryParse('${v ?? ''}'.trim());
  final empty = score == null || '$score'.trim().isEmpty;
  final ai = _absentIssue(row, kind, empty);
  if (ai != null) return ai;
  final ei = _examIssue(row, kind);
  if (ei != null) return ei;
  if (kind == 'descriptive') {
    if (!descriptiveLevels.contains(SchoolRecords.str(row['level']))) {
      return 'bad_level';
    }
    if (score != null && '$score'.trim().isNotEmpty) return 'bad_level';
    return null;
  }
  if (kind == 'module') {
    if (moduleOfTerm(row['term']) == null) return 'bad_module';
    final c = n(row['competency']);
    final m = n(row['continuous']);
    if (c == null || ![1, 2, 3].contains(c)) return 'bad_module';
    if (m == null || m < 0 || m > 5 || (m * 2) != (m * 2).truncateToDouble()) {
      return 'bad_module';
    }
    final s = n(score);
    if (s == null || s != c * 5 + m) return 'bad_module';
    return null;
  }
  if (score != null && '$score'.trim().isNotEmpty) {
    final s = n(score);
    if (s == null || s < 0 || s > 20) return 'bad_score';
  }
  return null;
}

/// Persian text of a grade refusal.
String gradeIssueFa(String code) => switch (code) {
  'bad_level' => 'ارزشیابی توصیفی فقط یکی از «خیلی خوب، خوب، قابل قبول، نیاز به تلاش بیشتر» است',
  'bad_module' => 'نمرهٔ پودمان: شایستگی ۱ تا ۳ و مستمر ۰ تا ۵ (گام ۰٫۵) — نمره = شایستگی × ۵ + مستمر',
  'bad_score' => 'نمره باید بین ۰ تا ۲۰ باشد',
  'bad_absent' => 'غیبت در امتحان: «غ» (غیرموجه) یعنی نمرهٔ صفر و «موجه» بی‌نمره است — فقط در نمرهٔ عددی',
  'bad_exam' => 'امتحان نهایی کشوری فقط برای نوبت «پایانی» و نمرهٔ عددی است',
  'national_readonly' =>
    'نمرهٔ امتحان نهایی کشوری را فقط مدیر ثبت یا ویرایش می‌کند',
  _ => 'نمرهٔ نامعتبر',
};

/// The result of one competency subject from its five module scores (null = not assessed yet).
final class ModuleResult {
  const ModuleResult(this.scores);

  /// Score of module 1..5 (index 0..4), null when not given yet.
  final List<num?> scores;

  /// Modules (1-based) given and below the pass mark — they are re-assessed.
  List<int> get failed => [
    for (var i = 0; i < scores.length; i++)
      if (scores[i] != null && scores[i]! < modulePass) i + 1,
  ];

  /// Modules (1-based) not assessed yet.
  List<int> get missing => [
    for (var i = 0; i < scores.length; i++)
      if (scores[i] == null) i + 1,
  ];

  /// Every module given and ≥ 12.
  bool get passed => missing.isEmpty && failed.isEmpty;

  /// Course grade: the average of the five modules, only when passed (never a fake 0).
  num? get average {
    if (!passed) return null;
    final sum = scores.fold<num>(0, (a, b) => a + b!);
    final v = (sum / scores.length * 100).round() / 100;
    return v == v.truncateToDouble() ? v.toInt() : v;
  }

  /// «قبول — ۱۵٫۴» / «ناتمام (پودمان ۲، ۴)» / «در حال ارزشیابی (۳ از ۵ پودمان)».
  String get labelFa {
    if (passed) return 'قبول — ${_faNum(average!).replaceAll('.', '٫')}';
    if (failed.isNotEmpty) {
      return 'ناتمام (${failed.map((k) => 'پودمان ${_faNum(k)}').join('، ')})';
    }
    return 'در حال ارزشیابی (${_faNum(scores.length - missing.length)} از ${_faNum(scores.length)} پودمان)';
  }
}

/// A grade row's score that counts in an average: numeric grades only — a descriptive level
/// has no number and a module counts through its course result ([ModuleResult]).
num? averageScore(Map<String, Object?> row) {
  final k = SchoolRecords.str(row['kind']);
  if (k == 'descriptive' || k == 'module') return null;
  final s = row['score'];
  if (s is num) return s;
  return num.tryParse('${s ?? ''}'.trim());
}

/// Row 197 F20/F24: the mean of the given scores, or null when there is none — a student
/// with no grade has «—», never «معدل ۰٫۰».
double? averageOf(Iterable<num?> scores) {
  final v = scores.whereType<num>().toList();
  if (v.isEmpty) return null;
  return v.fold<num>(0, (a, b) => a + b) / v.length;
}

/// What a grade row shows: the level of a descriptive grade, else its score («—» if none).
String gradeValueText(Map<String, Object?> row) {
  if (SchoolRecords.str(row['kind']) == 'descriptive') {
    final l = SchoolRecords.str(row['level']);
    return l.isEmpty ? '—' : l;
  }
  final a = SchoolRecords.str(row['absent']);
  if (a == 'unexcused') return 'غ (۰)';
  if (a == 'excused') return 'موجه';
  final s = row['score'];
  if (s == null || '$s'.trim().isEmpty) return '—';
  return _faNum('$s').replaceAll('.', '٫');
}

/// Row 197 Q13 (F39/F40): the «پایانی» and «شهریور» picture of one numeric course from its
/// grade rows — a national (کشوری) final wins over the school one; an excused absence is no
/// score.
({num? finalScore, num? national, num? retake, CourseStatus status, num? score})
courseFinalOf(Iterable<Map<String, Object?>> rows) {
  num? n(Map<String, Object?>? g) {
    final s = g?['score'];
    if (s == null || '$s'.trim().isEmpty) return null;
    return s is num ? s : num.tryParse('$s'.trim());
  }

  final finals = [
    for (final g in rows)
      if (_latinTerm(g['term']) == finalTerm &&
          SchoolRecords.str(g['kind']) != 'descriptive' &&
          SchoolRecords.str(g['kind']) != 'module')
        g,
  ];
  final nat = finals.where((g) => g['exam'] == 'national').firstOrNull;
  final fin = nat ?? finals.where((g) => g['absent'] != 'excused').firstOrNull;
  final ret = rows
      .where((g) => _latinTerm(g['term']) == retakeTerm && n(g) != null)
      .firstOrNull;
  final o = courseOutcome(n(fin), n(ret));
  return (
    finalScore: n(fin),
    national: n(nat),
    retake: n(ret),
    status: o.status,
    score: o.score,
  );
}
