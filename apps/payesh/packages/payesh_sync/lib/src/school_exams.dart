// Row 197 (Q12 / F21) — the school's exam calendar; row 195 wave 3 (p2 21, 26, 63) — the
// exam as a real school holds it.
//
//   exams { date: YYYY-MM-DD, kind: internal | national, term?: first | second | retake,
//           start?: HH:MM, minutes?: 15..300, venue?, proctor_ids?: [userId…],
//           makeup?: true, student_ids?: [userId…] (a makeup's absentees only),
//           subject_id?, class_id?, grade?, branch?, title, moved_from? }
//
// * Only the manager adds or removes an exam (server/policy.js `exams: write manager`).
// * Everyone reads them (read 'all'); a student sees the exams of their own class, of their
//   cohort (پایه × رشته) and the school-wide ones (no class and no grade) — on their home
//   («امتحان‌های پیش رو») and in «پروندهٔ من». A makeup (جبرانی) is only for the students
//   it lists.
// * A national (نهایی) exam is the education office's: only grades 9, 11 and 12 sit one
//   (`national_grade`), the school never holds its makeup (`national_makeup`), and a sudden
//   day off never moves it (school_calendar.dart).
// * The proctor (مراقب) is a staff member — never a student or a parent (`proctor_role`);
//   one proctor and one venue never take two overlapping exams on a day (`proctor_busy`,
//   `venue_busy`). A proctor sees their duties (`duties`).
//
// Server twin: server/exam-rules.js; shared vectors: docs/cloud/contracts/exam-rules-vectors.json.
import 'package:payesh_data/payesh_data.dart' show EngineRow;

import 'records.dart';

enum ExamKind {
  internal('داخلی'),
  national('نهایی');

  const ExamKind(this.labelFa);
  final String labelFa;

  static ExamKind of(Object? v) => v == 'national' ? national : internal;
}

/// Row 195 wave 3: which session the exam belongs to (stored as the name in `term`).
enum ExamTerm {
  first('نوبت اول'),
  second('نوبت دوم'),
  retake('شهریور (تجدیدی)');

  const ExamTerm(this.labelFa);
  final String labelFa;

  /// null = no session recorded (rows before wave 3) or an unknown value.
  static ExamTerm? of(Object? v) {
    for (final t in values) {
      if (t.name == v) return t;
    }
    return null;
  }
}

final class ExamLimits {
  static const int title = 200;
  static const int venue = 60;
  static const int proctors = 10;
  static const int students = 200;
  static const int minMinutes = 15;
  static const int maxMinutes = 300;
  static const int defaultMinutes = 90;

  /// The grades that sit a national (نهایی کشوری) exam.
  static const Set<int> nationalGrades = {9, 11, 12};
}

const _ordinal = <String, int>{
  'اول': 1,
  'دوم': 2,
  'سوم': 3,
  'چهارم': 4,
  'پنجم': 5,
  'ششم': 6,
  'هفتم': 7,
  'هشتم': 8,
  'نهم': 9,
  'دهم': 10,
  'یازدهم': 11,
  'دوازدهم': 12,
};

/// The grade number of «۱۱» / «11» / «یازدهم» / «پایهٔ یازدهم»; null = unknown.
int? examGradeNo(Object? v) {
  var s = SchoolRecords.str(v).trim();
  final b = StringBuffer();
  for (final r in s.runes) {
    if (r >= 0x06F0 && r <= 0x06F9) {
      b.writeCharCode(0x30 + r - 0x06F0);
    } else if (r >= 0x0660 && r <= 0x0669) {
      b.writeCharCode(0x30 + r - 0x0660);
    } else {
      b.writeCharCode(r);
    }
  }
  s = b.toString().replaceFirst(RegExp(r'^پایه(ٔ|ی)?\s*'), '').trim();
  if (RegExp(r'^\d{1,2}$').hasMatch(s)) return int.parse(s);
  return _ordinal[s];
}

bool _nationalOk(Object? grade) {
  final n = examGradeNo(grade);
  return n == null || ExamLimits.nationalGrades.contains(n);
}

/// Minutes since midnight of `HH:MM`; null = not a time.
int? examMinutesOf(Object? hhmm) {
  final m = RegExp(r'^([01]\d|2[0-3]):([0-5]\d)$')
      .firstMatch(SchoolRecords.str(hhmm).trim());
  return m == null ? null : int.parse(m[1]!) * 60 + int.parse(m[2]!);
}

List<int>? _idList(Object? v, int max) {
  if (v is! List || v.length > max) return null;
  final out = <int>[];
  for (final x in v) {
    final n = x is int ? x : (x is String ? int.tryParse(x) : null);
    if (n == null || n <= 0 || out.contains(n)) return null;
    out.add(n);
  }
  return out;
}

/// The shape of an `exams` row — the same codes as server/exam-rules.js `examIssue`;
/// null = valid.
String? examIssue(Map<String, Object?> row) {
  final date = SchoolRecords.str(row['date']).trim();
  if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(date) || !_realDay(date)) {
    return 'bad_date';
  }
  final kind = row['kind'] == null || row['kind'] == ''
      ? 'internal'
      : '${row['kind']}';
  if (kind != 'internal' && kind != 'national') return 'bad_kind';
  final term = row['term'];
  if (term != null && term != '' && ExamTerm.of(term) == null) {
    return 'bad_term';
  }
  final start = row['start'];
  if (start != null && start != '' && examMinutesOf(start) == null) {
    return 'bad_time';
  }
  final minutes = row['minutes'];
  if (minutes != null && minutes != '') {
    final n = minutes is int ? minutes : null;
    if (n == null || n < ExamLimits.minMinutes || n > ExamLimits.maxMinutes) {
      return 'bad_minutes';
    }
  }
  if (SchoolRecords.str(row['title']).trim().length > ExamLimits.title) {
    return 'title_too_long';
  }
  if (SchoolRecords.str(row['venue']).trim().length > ExamLimits.venue) {
    return 'venue_too_long';
  }
  if (row['proctor_ids'] != null &&
      _idList(row['proctor_ids'], ExamLimits.proctors) == null) {
    return 'bad_proctors';
  }
  final m = row['makeup'];
  if (m != null && m is! bool && m != 0 && m != 1) return 'bad_makeup';
  final makeup = m == true || m == 1;
  final students = row['student_ids'];
  if (makeup) {
    final s = _idList(students, ExamLimits.students);
    if (s == null || s.isEmpty) return 'makeup_students';
  } else if (students != null && !(students is List && students.isEmpty)) {
    return 'bad_students';
  }
  if (kind == 'national') {
    if (makeup) return 'national_makeup';
    if (!_nationalOk(row['grade'])) return 'national_grade';
  }
  return null;
}

bool _realDay(String ymd) {
  final d = DateTime.tryParse('${ymd}T00:00:00Z');
  if (d == null) return false;
  final p = ymd.split('-').map(int.parse).toList();
  return d.year == p[0] && d.month == p[1] && d.day == p[2];
}

/// [start, end) in minutes of an exam row with a start time; null = no time.
(int, int)? examSpanOf(Map<String, Object?> row) {
  final s = examMinutesOf(row['start']);
  if (s == null) return null;
  final n = row['minutes'];
  return (s, s + (n is int && n > 0 ? n : ExamLimits.defaultMinutes));
}

const _issueFa = <String, String>{
  'bad_date': 'تاریخ امتحان درست نیست',
  'bad_kind': 'نوع امتحان درست نیست',
  'bad_term': 'نوبت امتحان درست نیست',
  'bad_time': 'ساعت شروع را به شکل ۰۸:۰۰ بنویسید',
  'bad_minutes':
      'مدت امتحان باید بین ${ExamLimits.minMinutes} و ${ExamLimits.maxMinutes} دقیقه باشد',
  'title_too_long': 'عنوان امتحان بیش از حد بلند است',
  'venue_too_long': 'نام محل برگزاری بیش از حد بلند است',
  'bad_proctors': 'حداکثر ${ExamLimits.proctors} مراقب، هر کدام یک بار',
  'bad_makeup': 'امتحان جبرانی درست مشخص نشده است',
  'makeup_students': 'برای امتحان جبرانی دانش‌آموزان غایب را انتخاب کنید',
  'bad_students': 'فهرست دانش‌آموز فقط برای امتحان جبرانی است',
  'national_makeup': 'امتحان جبرانیِ نهایی را اداره برگزار می‌کند، نه مدرسه',
  'national_grade':
      'امتحان نهایی کشوری فقط برای پایه‌های نهم، یازدهم و دوازدهم است',
  'proctor_role': 'مراقب باید از کارکنان فعال مدرسه باشد',
  'proctor_busy': 'این مراقب در همین ساعت امتحان دیگری را مراقبت می‌کند',
  'venue_busy': 'این محل در همین ساعت امتحان دیگری دارد',
};

/// The Persian sentence of an exam rule code (server rejections too).
String examIssueFa(String code) => _issueFa[code] ?? 'امتحان پذیرفته نشد';

final class Exam {
  const Exam(
    this.row, {
    this.subjectName = '',
    this.className = '',
    this.proctorNames = const [],
  });
  final EngineRow row;
  final String subjectName;
  final String className;
  final List<String> proctorNames;

  int get id => row.id;
  String get date => SchoolRecords.str(row.data['date']);
  ExamKind get kind => ExamKind.of(row.data['kind']);
  String get title => SchoolRecords.str(row.data['title']);
  int? get classId => SchoolRecords.asInt(row.data['class_id']);
  String get grade => SchoolRecords.str(row.data['grade']).trim();
  String get branch => SchoolRecords.str(row.data['branch']).trim();
  String get movedFrom => SchoolRecords.str(row.data['moved_from']);
  ExamTerm? get term => ExamTerm.of(row.data['term']);
  String get start => SchoolRecords.str(row.data['start']).trim();
  int? get minutes => SchoolRecords.asInt(row.data['minutes']);
  String get venue => SchoolRecords.str(row.data['venue']).trim();
  List<int> get proctorIds =>
      _idList(row.data['proctor_ids'], 1000) ?? const <int>[];
  bool get makeup => row.data['makeup'] == true || row.data['makeup'] == 1;
  List<int> get studentIds =>
      _idList(row.data['student_ids'], 1000) ?? const <int>[];

  /// What the list shows as the exam's name: «ریاضی — میان‌نوبت» / «ریاضی» / the title.
  String get label {
    final s = subjectName.trim(), t = title.trim();
    if (s.isEmpty) return t.isEmpty ? 'امتحان' : t;
    return t.isEmpty || t == s ? s : '$s — $t';
  }

  /// Who sits it: the class, the cohort, or «همهٔ مدرسه» (a makeup: «جبرانی · n نفر»).
  String get audience {
    final base = className.isNotEmpty
        ? className
        : grade.isNotEmpty
        ? (branch.isEmpty ? grade : '$grade · $branch')
        : 'همهٔ مدرسه';
    return makeup ? '$base · جبرانی (${studentIds.length} نفر)' : base;
  }

  /// «نوبت اول · ساعت 08:00 · ۹۰ دقیقه · سالن» — empty parts left out (digits as stored;
  /// the page renders them in Persian).
  String get when => [
    ?term?.labelFa,
    if (start.isNotEmpty) 'ساعت $start',
    if (minutes != null) '$minutes دقیقه',
    if (venue.isNotEmpty) venue,
  ].join(' · ');

  /// Is this exam for a student of [classId] / [grade] × [branch]? A makeup is only for
  /// the students it lists ([studentId]).
  bool isFor({
    int? classId,
    String grade = '',
    String branch = '',
    int? studentId,
  }) {
    if (makeup) return studentId != null && studentIds.contains(studentId);
    final c = this.classId;
    if (c != null) return classId != null && c == classId;
    if (this.grade.isEmpty) return true; // school-wide
    if (this.grade != grade.trim()) return false;
    return this.branch.isEmpty || this.branch == branch.trim();
  }
}

final class SchoolExams {
  SchoolExams(this.db);
  final SchoolRecords db;

  bool get canWrite => db.role == 'manager';

  static const _notProctor = {'student', 'parent'};

  /// Staff who can proctor: active, not a student or a parent; by name.
  Future<List<EngineRow>> proctors() async {
    final out = [
      for (final u in await db.allOrEmpty('users'))
        if (!_notProctor.contains(u.data['role']) &&
            u.data['active'] != false &&
            u.data['active'] != 0 &&
            SchoolRecords.str(u.data['role']).isNotEmpty)
          u,
    ];
    out.sort(
      (a, b) =>
          SchoolRecords.str(a.data['name'])
              .compareTo(SchoolRecords.str(b.data['name'])),
    );
    return out;
  }

  /// Adds an exam (manager only). Either [subjectId] or [title] names it; [classId] or
  /// [grade] (+ optional [branch]) narrows who sits it, neither = the whole school. Row 195
  /// wave 3: [term], [start] + [minutes], [venue], [proctorIds], and a [makeup] for the
  /// listed [studentIds].
  Future<RecordWrite> add({
    required String date,
    ExamKind kind = ExamKind.internal,
    int? subjectId,
    int? classId,
    String grade = '',
    String branch = '',
    String title = '',
    ExamTerm? term,
    String start = '',
    int? minutes,
    String venue = '',
    List<int> proctorIds = const [],
    bool makeup = false,
    List<int> studentIds = const [],
    required String today,
  }) async {
    if (!canWrite) {
      throw const RecordFailure('not_allowed', 'افزودن امتحان فقط با مدیر است');
    }
    final d = date.trim();
    final t = title.trim();
    final row = <String, Object?>{
      'date': d,
      'kind': kind.name,
      'subject_id': ?subjectId,
      'class_id': ?classId,
      if (classId == null && grade.trim().isNotEmpty) 'grade': grade.trim(),
      if (classId == null &&
          grade.trim().isNotEmpty &&
          branch.trim().isNotEmpty)
        'branch': branch.trim(),
      'title': t,
      'term': ?term?.name,
      if (start.trim().isNotEmpty) 'start': start.trim(),
      'minutes': ?minutes,
      if (venue.trim().isNotEmpty) 'venue': venue.trim(),
      if (proctorIds.isNotEmpty) 'proctor_ids': proctorIds,
      if (makeup) 'makeup': true,
      if (makeup) 'student_ids': studentIds,
      'created_by': db.uid,
      'school_id': 1,
    };
    final shape = examIssue(row);
    if (shape == 'bad_date') {
      throw RecordFailure('bad_date', examIssueFa(shape!), date);
    }
    if (d.compareTo(today) < 0) {
      throw const RecordFailure('bad_date', 'تاریخ امتحان گذشته است');
    }
    if (subjectId == null && t.isEmpty) {
      throw const RecordFailure(
        'text_required',
        'درس یا عنوان امتحان را بنویسید',
      );
    }
    if (shape == 'title_too_long') {
      throw RecordFailure('text_too_long', examIssueFa(shape!));
    }
    if (shape != null) throw RecordFailure(shape, examIssueFa(shape));
    final store = await _storeIssue(row);
    if (store != null) throw RecordFailure(store, examIssueFa(store));
    final id = await db.newId('exams');
    final k = await db.put('exams', id, row);
    return RecordWrite('امتحان ثبت شد', id: id, keys: [k]);
  }

  /// The rules that read the school's data (server/exam-rules.js `examStoreIssue`).
  Future<String?> _storeIssue(Map<String, Object?> row) async {
    final users = {for (final u in await db.allOrEmpty('users')) u.id: u};
    final proctors = _idList(row['proctor_ids'] ?? const [], 1000) ?? const [];
    for (final p in proctors) {
      final u = users[p];
      if (u == null ||
          _notProctor.contains(u.data['role']) ||
          u.data['active'] == false ||
          u.data['active'] == 0) {
        return 'proctor_role';
      }
    }
    final cid = SchoolRecords.asInt(row['class_id']);
    if (row['kind'] == 'national' && cid != null) {
      final c = await db.get('classes', cid);
      if (c != null && !_nationalOk(c.data['grade'])) return 'national_grade';
    }
    final span = examSpanOf(row);
    if (span == null) return null;
    final venue = SchoolRecords.str(row['venue']).trim();
    for (final e in await db.allOrEmpty('exams')) {
      if (SchoolRecords.str(e.data['date']) != row['date']) continue;
      final other = examSpanOf(e.data);
      if (other == null || !(span.$1 < other.$2 && other.$1 < span.$2)) {
        continue;
      }
      final theirs = _idList(e.data['proctor_ids'] ?? const [], 1000) ?? [];
      if (proctors.any(theirs.contains)) return 'proctor_busy';
      if (venue.isNotEmpty &&
          SchoolRecords.str(e.data['venue']).trim() == venue) {
        return 'venue_busy';
      }
    }
    return null;
  }

  Future<RecordWrite> delete(Exam e) async {
    if (!canWrite) {
      throw const RecordFailure('not_allowed', 'حذف امتحان فقط با مدیر است');
    }
    final k = await db.del('exams', e.row);
    return RecordWrite('امتحان حذف شد', id: e.id, keys: [k]);
  }

  /// Exams from [from] on (every one when null), soonest first (then by start time).
  Future<List<Exam>> list({String? from}) async {
    final classes = {for (final c in await db.allOrEmpty('classes')) c.id: c};
    final subjects = {for (final s in await db.allOrEmpty('subjects')) s.id: s};
    final users = {for (final u in await db.allOrEmpty('users')) u.id: u};
    final out = <Exam>[
      for (final r in await db.allOrEmpty('exams'))
        if (from == null ||
            SchoolRecords.str(r.data['date']).compareTo(from) >= 0)
          Exam(
            r,
            subjectName: SchoolRecords.str(
              subjects[SchoolRecords.asInt(r.data['subject_id'])]?.data['name'],
            ),
            className: SchoolRecords.str(
              classes[SchoolRecords.asInt(r.data['class_id'])]?.data['name'],
            ),
            proctorNames: [
              for (final p in _idList(r.data['proctor_ids'], 1000) ?? const [])
                if (users[p] != null) SchoolRecords.str(users[p]!.data['name']),
            ],
          ),
    ];
    out.sort((a, b) {
      final c = a.date.compareTo(b.date);
      if (c != 0) return c;
      final s = a.start.compareTo(b.start);
      return s != 0 ? s : a.id.compareTo(b.id);
    });
    return out;
  }

  /// The upcoming exams one student sits.
  Future<List<Exam>> upcomingFor({
    required String from,
    int? classId,
    String grade = '',
    String branch = '',
    int? studentId,
  }) async => [
    for (final e in await list(from: from))
      if (e.isFor(
        classId: classId,
        grade: grade,
        branch: branch,
        studentId: studentId,
      ))
        e,
  ];

  /// Row 195 wave 3: the exams [uid] proctors, from [from] on.
  Future<List<Exam>> duties(int uid, {required String from}) async => [
    for (final e in await list(from: from))
      if (e.proctorIds.contains(uid)) e,
  ];
}
