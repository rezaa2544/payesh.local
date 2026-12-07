// Row 74, wave 3 — native grade entry (teacher / manager). Same semantics as the web client's
// `PAGES.grades` + `actGradeSave` (client/pages.js), checked against the Gateway contract:
//   * the sheet is one (class, subject, term); roster = users with role `student` and the same
//     `class_id` (inactive students hidden);
//   * a score is 0..20 (Persian digits accepted); an empty field is skipped, an unchanged score
//     is skipped;
//   * a teacher's grade is `pending`, a manager's `approved` — approval belongs to the manager
//     (server/policy.js, and since this wave also the Gateway: `approval_denied`);
//   * a workshop subject stores `kind: practical` + `practical_score`, any other `midterm`;
//   * every write goes to the local database first and then to the durable outbox
//     (offline-first); the Gateway (`/api/gw/v1/push`) is the only cloud path (row 75 / D‑36).
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:payesh_core/payesh_core.dart';
import 'package:payesh_data/payesh_data.dart';

import 'attendance.dart';
import 'classes.dart' show classMember;
import 'grade_scheme.dart';
import 'outbox.dart';
import 'school_access.dart' show permRole;
import 'users.dart' show fullName;

/// The three terms of the web client's grade page (stored as the same Persian text in `term`).
enum GradeTerm {
  first('نوبت اول'),
  second('نوبت دوم'),
  finalTerm('پایانی'),
  // row 197 Q13 (F39): the retake session of a course below 10 at «پایانی» (تجدیدی)
  retake('شهریور'),
  // row 197 Q08: the five modules of a competency subject (ارزشیابی پودمانی)
  module1('پودمان ۱'),
  module2('پودمان ۲'),
  module3('پودمان ۳'),
  module4('پودمان ۴'),
  module5('پودمان ۵');

  const GradeTerm(this.wire);

  /// Value stored in the record (`term`) — also the label.
  final String wire;

  /// Module number 1..5, or null for a نوبت.
  int? get module => moduleOfTerm(wire);

  /// The terms of a scheme: five modules for a modular subject, the نوبت‌ها otherwise.
  static List<GradeTerm> of(GradeScheme scheme) => scheme == GradeScheme.modular
      ? const [module1, module2, module3, module4, module5]
      : const [first, second, finalTerm, retake];

  static GradeTerm? fromWire(Object? v) {
    for (final t in values) {
      if (t.wire == v) return t;
    }
    return null;
  }
}

/// Review state of a stored grade (web badge «تأییدشده / در انتظار / جدید»).
enum GradeState {
  fresh('جدید'),
  pending('در انتظار'),
  approved('تأییدشده');

  const GradeState(this.labelFa);
  final String labelFa;
}

/// Why a grade action was refused on the device (before anything is written).
enum GradeError {
  notAllowed,
  unknownClass,
  unknownSubject,
  notInClass,
  badScore,
  badLevel,
  badModule,
  nationalReadonly,
  wrongTerm;

  String get messageFa => switch (this) {
    GradeError.notAllowed => 'ثبت نمره فقط برای معلم و مدیر مجاز است',
    GradeError.unknownClass => 'این گروه در فهرست شما نیست',
    GradeError.unknownSubject => 'این درس در فهرست درس‌ها نیست',
    GradeError.notInClass => 'این دانش‌آموز در این فهرست نیست',
    GradeError.badScore => 'نمرهٔ نامعتبر برای یکی از دانش‌آموزان',
    GradeError.badLevel => gradeIssueFa('bad_level'),
    GradeError.badModule => gradeIssueFa('bad_module'),
    GradeError.nationalReadonly => gradeIssueFa('national_readonly'),
    GradeError.wrongTerm =>
      'درس پودمانی با «پودمان ۱ تا ۵» ارزشیابی می‌شود و درس دیگر با نوبت',
  };
}

final class GradeFailure implements Exception {
  const GradeFailure(this.kind, [this.detail]);
  final GradeError kind;

  /// For [GradeError.badScore]: the student id whose field is invalid.
  final Object? detail;
  String get messageFa => kind.messageFa;
  @override
  String toString() =>
      'GradeFailure(${kind.name}${detail == null ? '' : ': $detail'})';
}

final class GradeSubject {
  const GradeSubject({
    required this.id,
    required this.name,
    this.workshop = false,
    this.scheme = GradeScheme.numeric,
  });
  final int id;
  final String name;

  /// Workshop subject: the score is the practical score (web «درس کارگاهی — نمرهٔ عملی»).
  final bool workshop;

  /// Row 197 Q08/Q09: numeric, modular (هنرستان) or descriptive (ابتدایی).
  final GradeScheme scheme;
}

/// One student of the sheet with what is stored for (class, subject, term).
final class GradeEntry {
  const GradeEntry({
    required this.studentId,
    required this.name,
    this.score,
    this.recordId,
    this.version = 0,
    this.state = GradeState.fresh,
    this.competency,
    this.continuous,
    this.level,
    this.absent = '',
    this.exam = '',
  });
  final int studentId;

  /// Row 197 Q13 (F40): 'unexcused' («غ», score 0) / 'excused' (موجه, no score) / ''.
  final String absent;

  /// Row 197 Q13 (F40): 'national' (امتحان نهایی کشوری — manager only) / 'internal' / ''.
  final String exam;
  bool get national => exam == 'national';
  final String name;

  /// Modular grade: competency 1..3 and continuous 0..5 (score = competency × 5 + continuous).
  final int? competency;
  final num? continuous;

  /// Descriptive grade: one of [descriptiveLevels].
  final String? level;

  /// Stored score (`practical_score` when present, else `score`), or null.
  final num? score;
  final int? recordId;
  final int version;
  final GradeState state;
}

final class GradeSaveResult {
  const GradeSaveResult({
    required this.written,
    required this.unchanged,
    required this.keys,
  });

  /// Grades written locally and queued for the Gateway.
  final int written;

  /// Filled fields skipped because the stored score is the same.
  final int unchanged;

  /// Outbox idempotency keys of the queued ops (one per written grade).
  final List<String> keys;

  /// Same message as the web toast.
  String get messageFa =>
      written == 0 ? 'تغییری نبود' : '$written نمره ذخیره شد';
}

/// Grade entry on the device. Reads the pulled local copy (users, classes, schedule, subjects,
/// grades) and writes through [outbox]; nothing here talks to the network.
final class GradeBook {
  GradeBook({
    required this.engine,
    required this.outbox,
    required String role,
    required this.uid,
  }) : role = permRole(role);

  final DataEngine engine;
  final SqliteOutbox outbox;
  final String role;
  final int uid;

  static const String collection = 'grades';

  /// Roles that may write grades (server/policy.js `COLLECTIONS.grades.write`).
  static const Set<String> writers = {'manager', 'teacher'};

  bool get canWrite => writers.contains(role);

  /// Status a new or edited grade is written with: only a manager approves.
  String get writeStatus => role == 'manager' ? 'approved' : 'pending';

  static final RegExp _score = RegExp(r'^\d{1,3}(\.\d{1,3})?$');

  /// Web `norm()` + `Number()` for a score field: Persian/Arabic digits are accepted (and the
  /// Persian decimal separator «٫»); empty → null (skipped); anything else that is not a
  /// plain decimal in 0..20 is refused. Stricter than `Number()` on purpose (no `0x10`, `1e1`).
  static num? parseScore(String raw, {int studentId = 0}) {
    final s = raw
        .trim()
        .replaceAllMapped(
          RegExp('[۰-۹]'),
          (m) => '${m[0]!.codeUnitAt(0) - 0x06F0}',
        )
        .replaceAllMapped(
          RegExp('[٠-٩]'),
          (m) => '${m[0]!.codeUnitAt(0) - 0x0660}',
        )
        .replaceAll('٫', '.');
    if (s.isEmpty) return null;
    if (!_score.hasMatch(s)) {
      throw GradeFailure(GradeError.badScore, studentId);
    }
    final v = double.parse(s);
    if (v < 0 || v > 20) throw GradeFailure(GradeError.badScore, studentId);
    return v == v.truncateToDouble() ? v.toInt() : v;
  }

  static String _latinDigits(String raw) => raw
      .trim()
      .replaceAllMapped(
        RegExp('[۰-۹]'),
        (m) => '${m[0]!.codeUnitAt(0) - 0x06F0}',
      )
      .replaceAllMapped(
        RegExp('[٠-٩]'),
        (m) => '${m[0]!.codeUnitAt(0) - 0x0660}',
      )
      .replaceAll('٫', '.')
      .replaceAll('/', '.');

  /// Row 197 Q09: a descriptive level — its text, or 1..4 (1 = «خیلی خوب»).
  static String parseLevel(String raw, {int studentId = 0}) {
    final t = raw.trim().replaceAll(RegExp(r'\s+'), ' ').replaceAll('ي', 'ی');
    final i = int.tryParse(_latinDigits(t));
    if (i != null && i >= 1 && i <= descriptiveLevels.length) {
      return descriptiveLevels[i - 1];
    }
    if (descriptiveLevels.contains(t)) return t;
    throw GradeFailure(GradeError.badLevel, studentId);
  }

  /// Row 197 Q08: competency of a module, 1..3.
  static int parseCompetency(String raw, {int studentId = 0}) {
    final i = int.tryParse(_latinDigits(raw));
    if (i == null || i < 1 || i > 3) {
      throw GradeFailure(GradeError.badModule, studentId);
    }
    return i;
  }

  /// Row 197 Q08: continuous score of a module, 0..5 in steps of 0.5.
  static num parseContinuous(String raw, {int studentId = 0}) {
    final t = _latinDigits(raw);
    final v = RegExp(r'^\d(\.\d{1,2})?$').hasMatch(t) ? double.parse(t) : null;
    if (v == null || v < 0 || v > 5 || v * 2 != (v * 2).truncateToDouble()) {
      throw GradeFailure(GradeError.badModule, studentId);
    }
    return v == v.truncateToDouble() ? v.toInt() : v;
  }

  /// Row 197 Q08: the five module scores of every student of the sheet for one competency
  /// subject, with the course result («قبول — میانگین» / «ناتمام»).
  Future<Map<int, ModuleResult>> moduleResults({
    required int classId,
    required int subjectId,
  }) async {
    final out = <int, List<num?>>{};
    final ids = <int, List<int?>>{};
    for (final e in await sheet(
      classId: classId,
      subjectId: subjectId,
      term: GradeTerm.module1,
    )) {
      out[e.studentId] = List<num?>.filled(moduleCount, null);
      ids[e.studentId] = List<int?>.filled(moduleCount, null);
    }
    for (final g in await engine.byRef(collection, 'class_id', classId)) {
      if (_int(g.data['subject_id']) != subjectId) continue;
      final k = moduleOfTerm(g.data['term']);
      final sid = _int(g.data['student_id']);
      if (k == null || sid == null || !out.containsKey(sid)) continue;
      final prev = ids[sid]![k - 1];
      if (prev != null && prev < g.id) continue; // lowest id wins (as [sheet])
      ids[sid]![k - 1] = g.id;
      out[sid]![k - 1] = _num(g.data['score']);
    }
    return {for (final e in out.entries) e.key: ModuleResult(e.value)};
  }

  /// Reserved id range for grades created by the native client: the Gateway takes client-chosen
  /// positive ids (no temp-id remap), so the id is derived from (class, subject, term,
  /// student). Two devices entering the same grade write the SAME record: the second one meets
  /// a version conflict and goes to human review (D‑28) instead of creating a duplicate. A hash
  /// collision cannot overwrite silently either (base version 0 ≠ stored version ⇒ conflict).
  /// Range [idBase, idBase + idSpan) stays below 2^53 (safe for the JavaScript server).
  static const int idBase = 5000000000000000;
  static const int idSpan = 4000000000000000;

  static int recordId({
    required int classId,
    required int subjectId,
    required GradeTerm term,
    required int studentId,
  }) {
    final key = 'payesh-grade-v1|$classId|$subjectId|${term.wire}|$studentId';
    final h = sha256.convert(utf8.encode(key)).bytes;
    var v = 0;
    for (var i = 0; i < 7; i++) {
      v = (v << 8) | h[i]; // 56 bits: never negative in a 64-bit int
    }
    return idBase + v % idSpan;
  }

  static int? _int(Object? v) => switch (v) {
    final int i => i,
    final double d when d == d.truncateToDouble() => d.toInt(),
    final String s => int.tryParse(s.trim()),
    _ => null,
  };

  static num? _num(Object? v) => switch (v) {
    final num n => n,
    final String s => num.tryParse(s.trim()),
    _ => null,
  };

  /// Row 212: the same full name every other page prints ([fullName]).
  static String _name(Map<String, Object?> d, int id, String fallback) {
    final n = fullName(d);
    return n.isEmpty ? '$fallback $id' : n;
  }

  Future<List<EngineRow>> _all(String col) async {
    final out = <EngineRow>[];
    for (var off = 0; ; off += 500) {
      final page = await engine.list(col, limit: 500, offset: off);
      out.addAll(page);
      if (page.length < 500) return out;
    }
  }

  void _requireWriter() {
    if (!canWrite) throw GradeFailure(GradeError.notAllowed, role);
  }

  /// Same class rule as attendance (and as `server/scope.js`): a teacher's schedule classes
  /// plus their own class; a manager sees every class.
  Future<List<AttendanceClass>> classes() async {
    _requireWriter();
    return AttendanceBook(
      engine: engine,
      outbox: outbox,
      role: role,
      uid: uid,
    ).classes();
  }

  /// Every subject, sorted by name (the web page lists all subjects).
  Future<List<GradeSubject>> subjects() async {
    _requireWriter();
    final school = (await engine.get('schools', 1))?.data;
    final out =
        [
          for (final s in await _all('subjects'))
            if (s.data['deleted'] != true)
              GradeSubject(
                id: s.id,
                name: _name(s.data, s.id, 'درس'),
                workshop: s.data['workshop'] == true,
                scheme: gradeSchemeOf(school, s.data),
              ),
        ]..sort((a, b) {
          final c = a.name.compareTo(b.name);
          return c != 0 ? c : a.id.compareTo(b.id);
        });
    return out;
  }

  /// Web default: the subject of the class's first schedule row, else the first subject.
  Future<GradeSubject?> defaultSubject(int classId) async {
    final all = await subjects();
    if (all.isEmpty) return null;
    final rows = await engine.byRef('schedule', 'class_id', classId);
    for (final r in rows) {
      final sid = _int(r.data['subject_id']);
      for (final s in all) {
        if (s.id == sid) return s;
      }
    }
    return all.first;
  }

  Future<GradeSubject> _requireSubject(int subjectId) async {
    for (final s in await subjects()) {
      if (s.id == subjectId) return s;
    }
    throw GradeFailure(GradeError.unknownSubject, subjectId);
  }

  Future<void> _requireClass(int classId) async {
    if (!(await classes()).any((c) => c.id == classId)) {
      throw GradeFailure(GradeError.unknownClass, classId);
    }
  }

  /// Students of [classId] with what is stored for ([subjectId], [term]).
  Future<List<GradeEntry>> sheet({
    required int classId,
    required int subjectId,
    required GradeTerm term,
  }) async {
    _requireWriter();
    await _requireClass(classId);
    await _requireSubject(subjectId);
    // existing grades of the sheet; with duplicates the lowest id wins
    final existing = <int, EngineRow>{};
    for (final g in await engine.byRef(collection, 'class_id', classId)) {
      final sid = _int(g.data['student_id']);
      if (sid == null || _int(g.data['subject_id']) != subjectId) continue;
      if ('${g.data['term']}' != term.wire) continue;
      final prev = existing[sid];
      if (prev == null || g.id < prev.id) existing[sid] = g;
    }
    // Row 197 Q13 (F39): «شهریور» lists only the students below 10 at «پایانی» (تجدیدی)
    Set<int>? retakers;
    if (term == GradeTerm.retake) {
      final by = <int, List<Map<String, Object?>>>{};
      for (final g in await engine.byRef(collection, 'class_id', classId)) {
        final sid = _int(g.data['student_id']);
        if (sid == null || _int(g.data['subject_id']) != subjectId) continue;
        (by[sid] ??= []).add(g.data);
      }
      retakers = {
        for (final e in by.entries)
          if (const {
            CourseStatus.retake,
            CourseStatus.passRetake,
            CourseStatus.failed,
          }.contains(courseFinalOf(e.value).status))
            e.key,
      };
    }
    final out = <GradeEntry>[];
    // row 212: the same roster rule as attendance (`classMember`), so a student of a field
    // group without a «کلاس» is in the marks sheet of the group its attendance is taken for.
    final cls = (await engine.get('classes', classId))?.data ?? const {};
    for (final u in await _all('users')) {
      if (!classMember(cls, classId, u.data)) continue;
      if (retakers != null && !retakers.contains(u.id)) continue;
      final ex = existing[u.id];
      out.add(
        GradeEntry(
          studentId: u.id,
          name: _name(u.data, u.id, 'دانش‌آموز'),
          score: ex == null
              ? null
              : _num(ex.data['practical_score']) ?? _num(ex.data['score']),
          recordId: ex?.id,
          version: ex?.version ?? 0,
          competency: ex == null ? null : _int(ex.data['competency']),
          continuous: ex == null ? null : _num(ex.data['continuous']),
          level: ex == null || '${ex.data['level'] ?? ''}'.isEmpty
              ? null
              : '${ex.data['level']}',
          absent: ex == null ? '' : '${ex.data['absent'] ?? ''}',
          exam: ex == null ? '' : '${ex.data['exam'] ?? ''}',
          state: ex == null
              ? GradeState.fresh
              : ex.data['status'] == 'approved'
              ? GradeState.approved
              : GradeState.pending,
        ),
      );
    }
    out.sort((a, b) {
      final c = a.name.compareTo(b.name);
      return c != 0 ? c : a.studentId.compareTo(b.studentId);
    });
    return out;
  }

  int _queued(int id) => outbox
      .list()
      .where((o) => o.collection == collection && o.id == id)
      .length;

  /// Saves the filled fields of one sheet. [inputs] maps student id → raw field text. Every
  /// check (role, class, subject, student, every score, queue room) runs before the first
  /// write: one invalid field refuses the whole save and nothing is written. (The web client
  /// skips the invalid field with a toast and saves the rest; the device never half-saves.)
  Future<GradeSaveResult> save({
    required int classId,
    required int subjectId,
    required GradeTerm term,
    required Map<int, String> inputs,
    Map<int, String> continuous = const {},
    bool? national,
  }) async {
    final subject = await _requireSubject(subjectId);
    // Row 197 Q13 (F40): only the manager marks a «پایانی» sheet as the national exam
    final nat = role == 'manager' && term == GradeTerm.finalTerm
        ? national
        : null;
    if ((subject.scheme == GradeScheme.modular) != (term.module != null)) {
      throw GradeFailure(GradeError.wrongTerm, term.wire);
    }
    final list = await sheet(
      classId: classId,
      subjectId: subjectId,
      term: term,
    );
    final byStudent = {for (final e in list) e.studentId: e};
    for (final sid in {...inputs.keys, ...continuous.keys}) {
      if (!byStudent.containsKey(sid)) {
        throw GradeFailure(GradeError.notInClass, sid);
      }
    }
    final plan = <(GradeEntry, Map<String, Object?>, int)>[];
    var unchanged = 0;
    for (final e in list) {
      final raw = inputs[e.studentId];
      final Map<String, Object?> fields;
      switch (subject.scheme) {
        case GradeScheme.numeric:
          // a «نهایی کشوری» toggle alone re-saves the stored scores of the sheet
          final stored = e.absent == 'unexcused'
              ? 'غ'
              : e.absent == 'excused'
              ? 'م'
              : (e.score == null ? null : '${e.score}');
          final raw0 =
              raw ??
              (nat != null && e.exam != (nat ? 'national' : '')
                  ? stored
                  : null);
          if (raw0 == null) continue;
          // Row 197 Q13 (F40): «غ» = غیبت غیرموجه در امتحان (0), «م» / «موجه» = excused
          final t = raw0.trim();
          final absent = RegExp(r'^غ(یبت)?$').hasMatch(t)
              ? 'unexcused'
              : RegExp(r'^(م|موجه)$').hasMatch(t)
              ? 'excused'
              : '';
          final score = absent == 'unexcused'
              ? 0
              : absent == 'excused'
              ? null
              : parseScore(raw0, studentId: e.studentId);
          if (score == null && absent.isEmpty) continue;
          if (e.national && role != 'manager') {
            throw GradeFailure(GradeError.nationalReadonly, e.studentId);
          }
          final exam = nat == null ? e.exam : (nat ? 'national' : '');
          if (e.score == score && e.absent == absent && e.exam == exam) {
            unchanged++;
            continue;
          }
          fields = {
            'kind': subject.workshop ? 'practical' : 'midterm',
            'score': score,
            if (subject.workshop) 'practical_score': score,
            if (absent.isNotEmpty || e.absent.isNotEmpty) 'absent': absent,
            if (exam.isNotEmpty || e.exam.isNotEmpty) 'exam': exam,
          };
        case GradeScheme.descriptive:
          if (raw == null || raw.trim().isEmpty) continue;
          final level = parseLevel(raw, studentId: e.studentId);
          if (level == e.level) {
            unchanged++;
            continue;
          }
          fields = {'kind': 'descriptive', 'level': level, 'score': null};
        case GradeScheme.modular:
          final rc = raw?.trim() ?? '';
          final rm = continuous[e.studentId]?.trim() ?? '';
          if (rc.isEmpty && rm.isEmpty) continue;
          final c = rc.isEmpty
              ? e.competency
              : parseCompetency(rc, studentId: e.studentId);
          final m = rm.isEmpty
              ? e.continuous
              : parseContinuous(rm, studentId: e.studentId);
          if (c == null || m == null) {
            throw GradeFailure(GradeError.badModule, e.studentId);
          }
          if (c == e.competency && m == e.continuous) {
            unchanged++;
            continue;
          }
          fields = {
            'kind': 'module',
            'competency': c,
            'continuous': m,
            'score': moduleScore(c, m),
          };
      }
      plan.add((
        e,
        fields,
        e.recordId ??
            recordId(
              classId: classId,
              subjectId: subjectId,
              term: term,
              studentId: e.studentId,
            ),
      ));
    }
    final active = outbox
        .list()
        .where((o) => o.state != OpState.blocked)
        .length;
    if (active + plan.length > outbox.config.capacity) {
      // all-or-nothing: never queue half a sheet
      throw const SyncFailure('queue_full', code: PayeshErrorCode.queueFull);
    }
    final keys = <String>[];
    for (final (e, fields, id) in plan) {
      final data = <String, Object?>{
        'id': id,
        'student_id': e.studentId,
        'class_id': classId,
        'subject_id': subjectId,
        'term': term.wire,
        ...fields,
        'status': writeStatus,
      };
      final base = e.version + _queued(id);
      final q = outbox.enqueue({
        'collection': collection,
        'type': 'put',
        'id': id,
        'data': data,
        'base_version': base,
      });
      if (!q.ok) {
        throw SyncFailure(q.error?.wire ?? 'queue_full', code: q.error);
      }
      await engine.put(collection, id, data, version: e.version);
      keys.add(q.k!);
    }
    return GradeSaveResult(
      written: keys.length,
      unchanged: unchanged,
      keys: keys,
    );
  }
}
