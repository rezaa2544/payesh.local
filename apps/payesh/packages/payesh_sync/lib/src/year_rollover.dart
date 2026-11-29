// Row 195, wave 2 (p2 items 31, 39, 61) — the school year: promotion to the next grade,
// graduation, closing the year, and pre-registration for next year while this year runs.
// Server twin: server/year-rollover.js (shape of a pre-registration / year title, checked for
// every role). Shared vectors: docs/cloud/contracts/year-rollover-vectors.json.
//
//   * next grade: 1..11 ⇒ +1; the last grade of the school's level (ششم ابتدایی، نهم متوسطه اول،
//     دوازدهم متوسطه دوم) ⇒ graduates; an unknown grade ⇒ left as is (the manager fixes it).
//   * closing the year (manager only, one confirmed action):
//       - the active `school_years` row gets the next title and keeps the closed year in
//         `history` (title, closed_at and the counts) — one row, the active year is always it;
//       - promoted: grade + 1 and the class of the next grade the manager mapped (default: the
//         class of the next grade with the same section, e.g. «هفتم ۱» ⇒ «هشتم ۱»); no class ⇒
//         «نیازمند پیگیری» (class-based school) so nobody is silently lost;
//       - repeat (مردود): same grade, same class; graduate / leave: inactive (never deleted —
//         their record and grades stay), `graduated` / `left_year` = the closed year;
//       - pre-registrations «پذیرفته» for the new year become active students; «رد شده» are
//         removed; «در انتظار» stay pre-registrations of the (now current) year.
//   * a pre-registration is a `users` row (role student, active false, `prereg` = the year it is
//     for, `prereg_status` pending | accepted | rejected) — it cannot sign in and no list counts
//     it until it is enrolled.
import 'package:payesh_data/payesh_data.dart' show EngineRow;

import 'classes.dart'
    show gradeLevel, normName, studentGradeOf, studentBranchOf;
import 'records.dart';
import 'school_structure.dart';
import 'users.dart' show nidRestoreZeros, fullName;

const List<String> gradeNamesFa = [
  'اول',
  'دوم',
  'سوم',
  'چهارم',
  'پنجم',
  'ششم',
  'هفتم',
  'هشتم',
  'نهم',
  'دهم',
  'یازدهم',
  'دوازدهم',
];

const Map<String, int> levelLastGrade = {
  'ابتدایی': 6,
  'متوسطه اول': 9,
  'متوسطه دوم': 12,
};

/// The step of one grade at the end of the year (server `nextGrade`).
final class GradeStep {
  const GradeStep._(this.next, this.graduate);
  static const GradeStep unknown = GradeStep._('', false);
  static const GradeStep graduates = GradeStep._('', true);

  /// The next grade name ('' when [graduate] or unknown).
  final String next;
  final bool graduate;
  bool get isUnknown => next.isEmpty && !graduate;

  /// Wire form of the shared vectors: `{next}` | `{graduate: true}` | `{unknown: true}`.
  Map<String, Object> toJson() => graduate
      ? {'graduate': true}
      : next.isEmpty
      ? {'unknown': true}
      : {'next': next};
}

GradeStep nextGradeStep(Object? grade, {String level = ''}) {
  final n = gradeLevel(grade);
  if (n == 0) return GradeStep.unknown;
  final last =
      levelLastGrade[level.trim()] ?? levelLastGrade[levelOfGrade(grade)] ?? 12;
  if (n >= last) return GradeStep.graduates;
  return GradeStep._(gradeNamesFa[n], false);
}

const String _fa = '۰۱۲۳۴۵۶۷۸۹';
String _faDigits(String s) =>
    s.replaceAllMapped(RegExp(r'\d'), (m) => _fa[int.parse(m[0]!)]);

(int, int)? _yearPair(Object? title) {
  final t = SchoolRecords.str(
    title,
  ).replaceAllMapped(RegExp('[۰-۹٠-٩]'), (m) => SchoolRecords.digitsOnly(m[0]));
  final m = RegExp(r'^(\d{4})\s*[-–—/]\s*(\d{4})$').firstMatch(t);
  if (m == null) return null;
  final a = int.parse(m[1]!), b = int.parse(m[2]!);
  return b == a + 1 ? (a, b) : null;
}

/// «۱۴۰۵–۱۴۰۶» ⇒ «۱۴۰۶–۱۴۰۷»; '' when [title] is not a year.
String nextYearTitle(Object? title) {
  final p = _yearPair(title);
  return p == null ? '' : _faDigits('${p.$1 + 1}–${p.$2 + 1}');
}

bool yearTitleOk(Object? title) => _yearPair(title) != null;

/// A pre-registration row (server `isPrereg`).
bool isPrereg(Map<String, Object?> u) =>
    SchoolRecords.str(u['prereg']).isNotEmpty;

enum PreregStatus {
  pending('در انتظار بررسی'),
  accepted('پذیرفته'),
  rejected('رد شده');

  const PreregStatus(this.labelFa);
  final String labelFa;

  static PreregStatus? fromWire(Object? v) {
    for (final s in values) {
      if (s.name == v) return s;
    }
    return null;
  }
}

/// server/year-rollover.js `preregIssue` (null = valid or not a pre-registration).
String? preregIssue(Map<String, Object?> u) {
  if (!isPrereg(u)) return null;
  if (!yearTitleOk(u['prereg'])) return 'bad_year';
  if (u['role'] != 'student') return 'prereg_role';
  if (u['active'] != false && u['active'] != 0) return 'prereg_active';
  final name = SchoolRecords.str(u['name']);
  if (name.isEmpty) return 'name_required';
  if (name.length > 100) return 'name_too_long';
  if (gradeLevel(u['grade']) == 0) return 'bad_grade';
  if (PreregStatus.fromWire(u['prereg_status']) == null) return 'bad_status';
  final nid = SchoolRecords.digitsOnly(u['national_id']);
  if (nid.isNotEmpty && nid.length != 10) return 'bad_national_id';
  final ph = SchoolRecords.digitsOnly(u['parent_phone']);
  if (ph.isNotEmpty && !RegExp(r'^09\d{9}$').hasMatch(ph)) return 'bad_phone';
  return null;
}

enum YearOutcome {
  promote('ارتقا به پایهٔ بعد'),
  repeat('مردود — تکرار همین پایه'),
  graduate('فارغ‌التحصیل'),
  leave('ترک تحصیل / انتقال');

  const YearOutcome(this.labelFa);
  final String labelFa;
}

/// One active student in the year-end plan.
final class RolloverRow {
  const RolloverRow({
    required this.id,
    required this.name,
    required this.grade,
    required this.branch,
    required this.classId,
    required this.className,
    required this.step,
  });
  final int id;
  final String name;
  final String grade;
  final String branch;
  final int? classId;
  final String className;
  final GradeStep step;

  /// promote (graduate for the last grade); an unknown grade is repeated (left as is).
  YearOutcome get defaultOutcome => step.graduate
      ? YearOutcome.graduate
      : step.isUnknown
      ? YearOutcome.repeat
      : YearOutcome.promote;

  /// The outcomes the manager may pick for this student.
  List<YearOutcome> get choices => [
    if (!step.graduate && !step.isUnknown) YearOutcome.promote,
    YearOutcome.repeat,
    if (step.graduate) YearOutcome.graduate,
    YearOutcome.leave,
  ];
}

/// A class / group of this year and the class its promoted students go to.
final class RolloverClass {
  const RolloverClass({
    required this.id,
    required this.name,
    required this.grade,
    required this.target,
    required this.choices,
  });
  final int id;
  final String name;
  final String grade;

  /// Default target class (null = none: the students need a class next year).
  final int? target;

  /// Classes of the next grade (id, name) — the manager may pick another.
  final List<(int, String)> choices;
}

/// A pre-registration for the next year.
final class Prereg {
  const Prereg({required this.id, required this.data});
  final int id;
  final Map<String, Object?> data;
  String get name => fullName(data);
  String get grade => SchoolRecords.str(data['grade']);
  String get field => SchoolRecords.str(data['field']);
  String get year => SchoolRecords.str(data['prereg']);
  String get nationalId => SchoolRecords.str(data['national_id']);
  String get parentName => SchoolRecords.str(data['father_name']);
  String get parentPhone => SchoolRecords.str(data['parent_phone']);
  String get note => SchoolRecords.str(data['prereg_note']);
  PreregStatus get status =>
      PreregStatus.fromWire(data['prereg_status']) ?? PreregStatus.pending;
}

final class YearPlan {
  const YearPlan({
    required this.yearId,
    required this.title,
    required this.nextTitle,
    required this.level,
    required this.fieldBased,
    required this.students,
    required this.classes,
    required this.preregs,
    required this.history,
  });

  /// The active `school_years` row (null = none yet: closing creates row 1).
  final int? yearId;
  final String title;
  final String nextTitle;
  final String level;
  final bool fieldBased;
  final List<RolloverRow> students;
  final List<RolloverClass> classes;

  /// Pre-registrations for [nextTitle] (or still pending for [title]).
  final List<Prereg> preregs;

  /// Closed years, newest first (title, closed_at, counts).
  final List<Map<String, Object?>> history;

  int count(YearOutcome o, [Map<int, YearOutcome> outcomes = const {}]) =>
      students.where((s) => (outcomes[s.id] ?? s.defaultOutcome) == o).length;
  int get unknownGrades => students.where((s) => s.step.isUnknown).length;
  int preregsOf(PreregStatus s) =>
      preregs.where((p) => p.status == s && p.year == nextTitle).length;
}

/// Summary of a closed year.
final class YearCloseResult {
  const YearCloseResult({
    required this.write,
    required this.promoted,
    required this.repeated,
    required this.graduated,
    required this.left,
    required this.enrolled,
    required this.needClass,
  });
  final RecordWrite write;
  final int promoted, repeated, graduated, left, enrolled, needClass;
}

String _section(String className, Object? grade) {
  var t = normName(className);
  final g = gradeLevel(grade);
  if (g > 0) t = t.replaceAll(normName(gradeNamesFa[g - 1]), '');
  return t
      .replaceAll(RegExp(r'[\s\-–_/]+'), '')
      .replaceAllMapped(
        RegExp('[۰-۹٠-٩]'),
        (m) => SchoolRecords.digitsOnly(m[0]),
      );
}

final class YearRollover {
  YearRollover(this.db);
  final SchoolRecords db;

  void _requireManager() {
    if (db.role != 'manager') {
      throw const RecordFailure(
        'not_allowed',
        'بستن سال و پیش‌ثبت‌نام فقط برای مدیر است',
      );
    }
  }

  Future<EngineRow?> _activeYear() async {
    final ys = await db.allOrEmpty('school_years');
    return ys.where((y) => y.data['active'] == true).firstOrNull ??
        ys.firstOrNull;
  }

  /// The year-end plan: every active student with the default outcome, the class mapping and
  /// the pre-registrations.
  Future<YearPlan> plan() async {
    _requireManager();
    final y = await _activeYear();
    final title = SchoolRecords.str(y?.data['title']);
    final st = await SchoolStructure.read(db);
    final classRows = await db.allOrEmpty('classes');
    final groups = {for (final c in classRows) c.id: c.data};
    final users = await db.all('users');
    final students = <RolloverRow>[];
    final preregs = <Prereg>[];
    for (final u in users) {
      if (u.data['role'] != 'student') continue;
      if (isPrereg(u.data)) {
        preregs.add(Prereg(id: u.id, data: u.data));
        continue;
      }
      if (u.data['active'] == false || u.data['active'] == 0) continue;
      final cid = SchoolRecords.asInt(u.data['class_id']);
      final cls = groups[cid];
      final grade = studentGradeOf(u.data, cls);
      students.add(
        RolloverRow(
          id: u.id,
          name: fullName(u.data),
          grade: grade,
          branch: studentBranchOf(u.data, cls),
          classId: cls == null ? null : cid,
          className: SchoolRecords.str(cls?['name']),
          step: nextGradeStep(grade, level: st.level),
        ),
      );
    }
    students.sort((a, b) {
      final g = gradeLevel(a.grade).compareTo(gradeLevel(b.grade));
      return g != 0 ? g : a.name.compareTo(b.name);
    });
    final classes = <RolloverClass>[];
    for (final c in classRows) {
      if (c.data['kind'] == 'room') continue;
      final g = SchoolRecords.str(c.data['grade']);
      final step = nextGradeStep(g, level: st.level);
      if (step.next.isEmpty) continue;
      final n = gradeLevel(step.next);
      final branch = normName(c.data['branch']);
      final next = [
        for (final o in classRows)
          if (o.data['kind'] != 'room' &&
              gradeLevel(o.data['grade']) == n &&
              (!st.fieldBased || normName(o.data['branch']) == branch))
            o,
      ];
      final name = SchoolRecords.str(c.data['name']);
      final sec = _section(name, g);
      final same = next
          .where((o) => _section(SchoolRecords.str(o.data['name']), n) == sec)
          .toList();
      final target = same.length == 1
          ? same.first.id
          : next.length == 1
          ? next.first.id
          : null;
      classes.add(
        RolloverClass(
          id: c.id,
          name: name,
          grade: g,
          target: target,
          choices: [
            for (final o in next) (o.id, SchoolRecords.str(o.data['name'])),
          ],
        ),
      );
    }
    classes.sort((a, b) => a.name.compareTo(b.name));
    preregs.sort((a, b) => a.name.compareTo(b.name));
    final hist = y?.data['history'];
    return YearPlan(
      yearId: y?.id,
      title: title,
      nextTitle: nextYearTitle(title),
      level: st.level,
      fieldBased: st.fieldBased,
      students: students,
      classes: classes,
      preregs: preregs,
      history: [
        if (hist is List)
          for (final h in hist.reversed)
            if (h is Map) {for (final e in h.entries) '${e.key}': e.value},
      ],
    );
  }

  /// Closes the year of [plan]: one confirmed action (see the file head). [outcomes] overrides
  /// the default outcome per student, [classTargets] the target class per class (null = none).
  Future<YearCloseResult> close(
    YearPlan plan, {
    String? nextTitle,
    Map<int, YearOutcome> outcomes = const {},
    Map<int, int?> classTargets = const {},
    DateTime? at,
    void Function(int done, int total)? onProgress,
  }) async {
    _requireManager();
    final to = SchoolRecords.str(nextTitle ?? plan.nextTitle);
    if (!yearTitleOk(to)) {
      throw const RecordFailure(
        'bad_year',
        'عنوان سال تحصیلی تازه درست نیست — مثل «۱۴۰۶–۱۴۰۷»',
      );
    }
    if (plan.title.isNotEmpty && nextYearTitle(plan.title) != _faDigits(to)) {
      final p = _yearPair(plan.title), q = _yearPair(to);
      if (p != null && q != null && q.$1 <= p.$1) {
        throw RecordFailure(
          'bad_year',
          'سال تازه باید بعد از «${plan.title}» باشد',
        );
      }
    }
    final y = await _activeYear();
    if (SchoolRecords.str(y?.data['title']) != plan.title) {
      throw const RecordFailure(
        'stale',
        'سال تحصیلی در این فاصله عوض شده — صفحه را دوباره باز کنید',
      );
    }
    final now = (at ?? db.now()).toUtc().toIso8601String();
    final toTitle = _faDigits(to.replaceAll(RegExp(r'\s*[-–—/]\s*'), '–'));
    final byId = {for (final u in await db.all('users')) u.id: u};
    final classRows = {
      for (final c in await db.allOrEmpty('classes')) c.id: c.data,
    };
    final targets = {
      for (final c in plan.classes) c.id: c.target,
      ...classTargets,
    };
    final rows = <(String, int, Map<String, Object?>, EngineRow?)>[];
    final deletes = <EngineRow>[];
    var promoted = 0, repeated = 0, graduated = 0, left = 0, enrolled = 0;
    var needClass = 0;
    for (final s in plan.students) {
      final u = byId[s.id];
      if (u == null || u.data['active'] == false) continue;
      final o = outcomes[s.id] ?? s.defaultOutcome;
      if (!s.choices.contains(o)) {
        throw RecordFailure(
          'invalid',
          '«${s.name}»: «${o.labelFa}» برای پایهٔ «${s.grade}» ممکن نیست',
        );
      }
      switch (o) {
        case YearOutcome.repeat:
          repeated++;
        case YearOutcome.promote:
          promoted++;
          final t = s.classId == null ? null : targets[s.classId];
          final tc = t == null ? null : classRows[t];
          final needs = tc == null && !plan.fieldBased;
          if (needs) needClass++;
          rows.add((
            'users',
            u.id,
            {
              ...u.data,
              'grade': s.step.next,
              'class_id': tc == null ? null : t,
              if (plan.fieldBased && s.branch.isNotEmpty) 'field': s.branch,
              if (needs) ...{
                'followup_reason':
                    'سال تحصیلی $toTitle — کلاس پایهٔ ${s.step.next} را انتخاب کنید',
                'followup_ack': false,
              },
            },
            u,
          ));
        case YearOutcome.graduate:
        case YearOutcome.leave:
          o == YearOutcome.graduate ? graduated++ : left++;
          rows.add((
            'users',
            u.id,
            {
              ...u.data,
              'active': false,
              'grade': s.grade,
              // Out of every class roster (report card, delete count) next year; the
              // class they finished in stays on the row for the record.
              'class_id': null,
              if (s.classId != null) 'last_class_id': s.classId,
              if (o == YearOutcome.graduate) 'graduated': plan.title,
              if (o == YearOutcome.leave) 'left_year': plan.title,
            },
            u,
          ));
      }
    }
    for (final p in plan.preregs) {
      final u = byId[p.id];
      if (u == null || !isPrereg(u.data)) continue;
      if (p.year != toTitle && p.year != plan.title) continue;
      switch (p.status) {
        case PreregStatus.accepted:
          enrolled++;
          rows.add(('users', u.id, _enrolled(u.data, toTitle, plan), u));
          if (!plan.fieldBased) needClass++;
        case PreregStatus.rejected:
          deletes.add(u);
        case PreregStatus.pending:
          break;
      }
    }
    final closed = <String, Object?>{
      'title': plan.title,
      'closed_at': now,
      'promoted': promoted,
      'repeated': repeated,
      'graduated': graduated,
      'left': left,
      'enrolled': enrolled,
    };
    final yid = y?.id ?? 1;
    final prevHist = y?.data['history'];
    rows.insert(0, (
      'school_years',
      yid,
      {
        ...?y?.data,
        'title': toTitle,
        'active': true,
        'school_id': y?.data['school_id'] ?? 1,
        'started_at': now,
        'history': [
          if (prevHist is List) ...prevHist,
          if (plan.title.isNotEmpty) closed,
        ],
      },
      y,
    ));
    db.requireRoom(rows.length + deletes.length);
    final keys = await db.putAll(rows, onProgress: onProgress);
    for (final d in deletes) {
      keys.add(await db.del('users', d));
    }
    return YearCloseResult(
      write: RecordWrite(
        'سال تحصیلی ${plan.title.isEmpty ? '' : '«${plan.title}» بسته شد و '}«$toTitle» آغاز شد — '
        '$promoted ارتقا، $repeated تکرار پایه، $graduated فارغ‌التحصیل'
        '${left == 0 ? '' : '، $left ترک تحصیل'}'
        '${enrolled == 0 ? '' : '، $enrolled ثبت‌نام تازه'}'
        '${needClass == 0 ? '' : ' · $needClass دانش‌آموز کلاس سال تازه می‌خواهد («پیگیری»)'}',
        id: yid,
        keys: keys,
      ),
      promoted: promoted,
      repeated: repeated,
      graduated: graduated,
      left: left,
      enrolled: enrolled,
      needClass: needClass,
    );
  }

  Map<String, Object?> _enrolled(
    Map<String, Object?> d,
    String year,
    YearPlan plan,
  ) => {
    ...d,
    'active': true,
    'prereg': null,
    'prereg_status': null,
    'enrolled_year': year,
    'class_id': null,
    if (!plan.fieldBased) ...{
      'followup_reason':
          'دانش‌آموز تازهٔ سال $year — کلاس پایهٔ ${SchoolRecords.str(d['grade'])} را انتخاب کنید',
      'followup_ack': false,
    },
  };

  // ── pre-registration ──

  /// Adds or edits a pre-registration for the next year (`prereg` = [year]).
  Future<RecordWrite> savePrereg({
    int? id,
    required String year,
    required String name,
    required String grade,
    String field = '',
    String nationalId = '',
    String parentName = '',
    String parentPhone = '',
    String note = '',
  }) async {
    _requireManager();
    final n = name.trim();
    if (n.isEmpty) throw const RecordFailure('invalid', 'نام را بنویسید');
    if (!yearTitleOk(year)) {
      throw const RecordFailure('bad_year', 'سال پیش‌ثبت‌نام درست نیست');
    }
    if (gradeLevel(grade) == 0) {
      throw const RecordFailure('invalid', 'پایهٔ سال بعد را انتخاب کنید');
    }
    var nid = SchoolRecords.digitsOnly(nationalId);
    if (nid.isNotEmpty && nid.length != 10) {
      final z = nidRestoreZeros(nid);
      if (z.isEmpty) {
        throw const RecordFailure('invalid', 'کد ملی باید دقیقاً ۱۰ رقم باشد');
      }
      nid = z;
    }
    final ph = SchoolRecords.digitsOnly(parentPhone);
    if (ph.isNotEmpty && !RegExp(r'^09\d{9}$').hasMatch(ph)) {
      throw const RecordFailure(
        'invalid',
        'همراه ولی باید ۱۱ رقم و با ۰۹ شروع شود',
      );
    }
    final all = await db.all('users');
    if (nid.isNotEmpty) {
      for (final u in all) {
        if (u.id != id &&
            SchoolRecords.digitsOnly(u.data['national_id']) == nid) {
          throw RecordFailure(
            'duplicate',
            isPrereg(u.data)
                ? 'این کد ملی قبلاً پیش‌ثبت‌نام شده: «${fullName(u.data)}»'
                : 'این کد ملی برای «${fullName(u.data)}» ثبت شده — دانش‌آموز همین مدرسه است',
          );
        }
      }
    }
    final prev = id == null
        ? null
        : await db.existing('users', id, 'این پیش‌ثبت‌نام');
    if (prev != null && !isPrereg(prev.data)) {
      throw const RecordFailure('invalid', 'این ردیف پیش‌ثبت‌نام نیست');
    }
    final rid = id ?? await db.newId('users');
    final row = <String, Object?>{
      ...?prev?.data,
      'name': n,
      'role': 'student',
      'active': false,
      'prereg': _faDigits(year.trim()),
      'prereg_status': prev?.data['prereg_status'] ?? PreregStatus.pending.name,
      'grade': grade.trim(),
      'field': field.trim(),
      'national_id': nid,
      'father_name': parentName.trim(),
      'parent_phone': ph,
      'prereg_note': note.trim(),
      if (prev == null) 'prereg_at': db.now().toUtc().toIso8601String(),
    };
    final issue = preregIssue(row);
    if (issue != null) {
      throw RecordFailure(issue, 'پیش‌ثبت‌نام نادرست ($issue)');
    }
    final k = await db.put('users', rid, row, prev: prev);
    return RecordWrite(
      id == null
          ? 'پیش‌ثبت‌نام «$n» برای سال $year ثبت شد'
          : 'پیش‌ثبت‌نام ذخیره شد',
      id: rid,
      keys: [k],
    );
  }

  /// Accept / reject / back to pending. A pre-registration accepted for the year that is
  /// already running (the year was closed while it waited) is enrolled right away.
  Future<RecordWrite> setPreregStatus(int id, PreregStatus s) async {
    _requireManager();
    final u = await db.existing('users', id, 'این پیش‌ثبت‌نام');
    if (!isPrereg(u.data)) {
      throw const RecordFailure('invalid', 'این ردیف پیش‌ثبت‌نام نیست');
    }
    final y = await _activeYear();
    final current = SchoolRecords.str(y?.data['title']);
    final name = fullName(u.data);
    if (s == PreregStatus.accepted &&
        current.isNotEmpty &&
        SchoolRecords.str(u.data['prereg']) == current) {
      final st = await SchoolStructure.read(db);
      final plan = YearPlan(
        yearId: y?.id,
        title: current,
        nextTitle: nextYearTitle(current),
        level: st.level,
        fieldBased: st.fieldBased,
        students: const [],
        classes: const [],
        preregs: const [],
        history: const [],
      );
      final k = await db.put(
        'users',
        id,
        _enrolled(u.data, current, plan),
        prev: u,
      );
      return RecordWrite(
        '«$name» ثبت‌نام شد (سال $current)',
        id: id,
        keys: [k],
      );
    }
    final k = await db.put('users', id, {
      ...u.data,
      'prereg_status': s.name,
    }, prev: u);
    return RecordWrite('«$name»: ${s.labelFa}', id: id, keys: [k]);
  }

  Future<RecordWrite> deletePrereg(int id) async {
    _requireManager();
    final u = await db.existing('users', id, 'این پیش‌ثبت‌نام');
    if (!isPrereg(u.data)) {
      throw const RecordFailure('invalid', 'این ردیف پیش‌ثبت‌نام نیست');
    }
    final k = await db.del('users', u);
    return RecordWrite('پیش‌ثبت‌نام حذف شد', id: id, keys: [k]);
  }
}
