// Row 128, wave W11 — the read-only views the web built from its full copy of the school data,
// computed on the device from the local copy instead: `PAGES.reports` (weekly attendance per
// class + the class report card + `print`), `PAGES['attendance-report']` (one day, every class),
// `PAGES.home` for the manager / teacher / student (`managerHome`, `teacherHome`,
// `studentHomeCard`) and the manager's leave decisions (`leave-set`, `leave-delete`).
// Nothing here talks to a server: reads come from the synced copy, the two leave writes go
// through the durable outbox first (local-first, like every other row-128 write).
import 'dart:math';

import 'package:payesh_data/payesh_data.dart';

import 'classes.dart'
    show
        classRoster,
        gradeKey,
        groupKey,
        rosterStudent,
        sameGrade,
        studentBranchOf,
        studentGradeOf;
import 'school_structure.dart' show SchoolStructure;
import 'family.dart' show FamilyBook;
import 'grade_scheme.dart';
import 'leave_spec.dart';
import 'records.dart';
import 'timetable.dart';
import 'users.dart' show fullName;

/// Web `ATT_LABEL`.
const Map<String, String> attLabelFa = {
  'present': 'حاضر',
  'absent': 'غایب',
  'late': 'تأخیر',
  'early_exit': 'خروج',
  'excused': 'موجه',
};

/// Web leave badge labels.
const Map<String, String> leaveStatusFa = {
  'approved': 'تأییدشده',
  'rejected': 'رد شده',
  'pending': 'در انتظار',
};

String _fa(Object n) => '$n'.replaceAllMapped(
  RegExp('[0-9]'),
  (m) => '۰۱۲۳۴۵۶۷۸۹'[int.parse(m[0]!)],
);

int _pct(int part, int all) => all == 0 ? 0 : (part * 100 / all).round();

/// One class row of «حضور هفتگی به تفکیک کلاس».
final class ClassWeek {
  const ClassWeek({
    required this.classId,
    required this.name,
    required this.records,
    required this.present,
    required this.absent,
    required this.late,
  });
  final int classId;
  final String name;
  final int records;
  final int present;
  final int absent;
  final int late;
  int get pct => _pct(present, records);
}

/// One student row of the class report card.
final class ReportRow {
  const ReportRow({
    required this.studentId,
    required this.name,
    required this.scores,
    required this.average,
    required this.attendancePct,
    this.values = const {},
  });
  final int studentId;
  final String name;
  final Map<int, num> scores;

  /// Row 197 Q09: what each subject shows — the score, or the descriptive level.
  final Map<int, String> values;

  /// Row 197 F24: mean of the numeric grades; null (shown «—») when there is none.
  final double? average;

  /// Row 197 F20: null (shown «—») when no attendance was taken.
  final int? attendancePct;

  /// Cell text of [subjectId]: the level / score, «—» when nothing is given.
  String valueOf(int subjectId) =>
      values[subjectId] ??
      (scores[subjectId] == null ? '—' : '${scores[subjectId]}');
}

/// «کارنامهٔ کلاسی» (web `classReportTable`).
final class ReportCard {
  const ReportCard({
    required this.classId,
    required this.className,
    required this.subjects,
    required this.rows,
  });
  final int classId;
  final String className;
  final List<(int, String)> subjects;
  final List<ReportRow> rows;
}

/// One class of the day attendance view.
final class DayClass {
  const DayClass({
    required this.classId,
    required this.name,
    required this.records,
    required this.present,
    required this.notPresent,
  });
  final int classId;
  final String name;
  final int records;
  final int present;

  /// (student name, status label) of everyone not present.
  final List<(String, String)> notPresent;
}

/// A cohort (grade + branch) of «پوشش حضور امروز».
final class Coverage {
  const Coverage({
    required this.grade,
    required this.branch,
    required this.name,
    required this.roster,
    required this.checked,
    required this.present,
    required this.absent,
    required this.late,
  });
  final String grade;
  final String branch;
  final String name;
  final int roster;
  final int checked;
  final int present;
  final int absent;
  final int late;
  int get ratio => roster == 0 ? 0 : _pct(checked, roster).clamp(0, 100);
}

/// A room of «پوشش کلاس‌ها» in the current bell.
final class RoomNow {
  const RoomNow({
    required this.id,
    required this.name,
    this.cohort = '',
    this.subject = '',
    this.teacher = '',
    this.classId,
  });
  final int id;
  final String name;
  final String cohort;
  final String subject;
  final String teacher;

  /// ردیف ۲۳۶: the class in session in this room right now (null when خالی است) —
  /// tapping the room opens its roster («پوشش محل‌های برگزاری»).
  final int? classId;
  bool get busy => subject.isNotEmpty;
}

/// The manager's home (web `managerHome`).
final class Dashboard {
  const Dashboard({
    required this.today,
    required this.weekday,
    required this.students,
    required this.teachers,
    required this.classes,
    required this.recordsToday,
    required this.presentToday,
    required this.absentToday,
    required this.lateToday,
    required this.pendingGrades,
    required this.coverage,
    required this.rooms,
    required this.bell,
    required this.recent,
    this.week = const [],
    this.away = const [],
    this.me = '',
    this.pendingLeaves = 0,
    this.fieldBased = false,
    this.cohorts = 0,
  });

  /// Row 204: a field school (رشته‌محور) names no «کلاس» but its venues; its home shows the
  /// پایه × رشته groups ([cohorts]) instead of a class count.
  final bool fieldBased;
  final int cohorts;
  final String today;
  final int weekday;
  final int students;
  final int teachers;
  final int classes;
  final int recordsToday;
  final int presentToday;
  final int absentToday;
  final int lateToday;
  final int pendingGrades;
  final List<Coverage> coverage;
  final List<RoomNow> rooms;
  final Bell? bell;

  /// The three latest notices: (title, iso date).
  final List<(String, String)> recent;

  /// Row 180 «هفتهٔ جاری»: the last six days with records up to today, oldest first —
  /// (iso date, present+late %), the same as the web `#dash-week`.
  final List<(String, int)> week;

  /// Row 180 «غایبان و تأخیرها»: today's absent / late students (name, class, status), ≤ 5.
  final List<(String, String, String)> away;

  /// The signed-in manager's name (the greeting).
  final String me;

  /// ردیف ۱۹۷ (F28): درخواست‌های مرخصی «در انتظار» — کارت هشدار داشبورد.
  final int pendingLeaves;
  int get covered => coverage.where((c) => c.checked > 0).length;
}

/// One lesson of «برنامهٔ امروز».
final class TodaySlot {
  const TodaySlot({
    required this.period,
    required this.start,
    required this.end,
    required this.classId,
    required this.className,
    required this.subject,
    required this.teacher,
    required this.done,
    required this.current,
  });
  final int period;
  final String start;
  final String end;
  final int? classId;
  final String className;
  final String subject;
  final String teacher;

  /// Attendance of the class is recorded for today.
  final bool done;
  final bool current;
}

/// The teacher's or student's home (web `teacherHome` / `studentHomeCard`).
final class TodayView {
  const TodayView({
    required this.today,
    required this.weekday,
    required this.bell,
    required this.next,
    required this.slots,
  });
  final String today;
  final int weekday;
  final Bell? bell;
  final Bell? next;
  final List<TodaySlot> slots;
}

/// One leave request in the manager's list.
final class LeaveRow {
  const LeaveRow({
    required this.id,
    required this.studentId,
    required this.student,
    required this.date,
    required this.reason,
    required this.status,
    required this.queued,
    this.data = const {},
    this.className = '',
  });
  final int id;
  final int? studentId;
  final String student;
  final String date;
  final String reason;
  final String status;
  final bool queued;

  /// ردیف ۱۹۷: کل ردیف (بازه، ساعت، نوع، پیوست).
  final Map<String, Object?> data;

  /// کلاس دانش‌آموز (برای مدیر).
  final String className;
  String get statusFa => leaveStatusFa[status] ?? leaveStatusFa['pending']!;
  bool get pending => status == 'pending';
  String whenFa(String Function(String iso) jdate) =>
      leaveWhenFa(data.isEmpty ? {'date': date} : data, jdate);
  String get typeFa => leaveTypesFa['${data['type'] ?? ''}'] ?? '';
  bool get hasAttachment => '${data['attachment'] ?? ''}'.isNotEmpty;
  List<int>? get attachment => leaveAttachmentBytes(data);
}

/// ردیف ۱۹۷: دانش‌آموزی که مدیر برایش مرخصی ثبت می‌کند (نام — کلاس).
final class LeavePick {
  const LeavePick(this.id, this.name, this.className);
  final int id;
  final String name;
  final String className;
  String get label => className.isEmpty ? name : '$name — $className';
}

final class SchoolReports {
  SchoolReports(this.db);
  final SchoolRecords db;

  static int? _int(Object? v) => SchoolRecords.asInt(v);
  static String _s(Object? v) => SchoolRecords.str(v);

  bool get isManager => db.role == 'manager';

  void _requireManager() {
    if (!isManager) {
      throw const RecordFailure('not_allowed', 'دسترسی ندارید.');
    }
  }

  Future<List<EngineRow>> _classes() async =>
      (await db.allOrEmpty('classes'))
        ..sort((a, b) => _s(a.data['name']).compareTo(_s(b.data['name'])));

  /// Web `dashboardIsRoom`.
  static bool isRoom(Map<String, Object?> c) =>
      _s(c['kind']) == 'room' ||
      (_s(c['kind']).isEmpty &&
          _s(c['grade']).isEmpty &&
          _s(c['branch']).isEmpty);

  /// The seven days ending today (web `reports` `week`).
  List<String> week() {
    final t = db.now();
    return [
      for (var i = 0; i < 7; i++)
        t
            .subtract(Duration(days: i))
            .toUtc()
            .toIso8601String()
            .substring(0, 10),
    ];
  }

  /// «حضور هفتگی به تفکیک کلاس».
  Future<List<ClassWeek>> weekly() async {
    _requireManager();
    final days = week().toSet();
    final att = await db.allOrEmpty('attendance');
    return [
      for (final c in await _classes())
        () {
          final rows = [
            for (final a in att)
              if (_int(a.data['class_id']) == c.id &&
                  days.contains(
                    _s(a.data['date']).padRight(10).substring(0, 10),
                  ))
                a,
          ];
          int count(String st) =>
              rows.where((a) => a.data['status'] == st).length;
          return ClassWeek(
            classId: c.id,
            name: _s(c.data['name']),
            records: rows.length,
            present: count('present'),
            absent: count('absent'),
            late: count('late'),
          );
        }(),
    ];
  }

  /// «کارنامهٔ کلاسی» of [classId] (web `classReportTable`): every subject that has a mark in
  /// the class, each student's mark per subject, the average of all of the student's marks and
  /// the share of present records.
  Future<ReportCard> card(int classId) async {
    _requireManager();
    final cls = await db.get('classes', classId);
    final users = await db.allOrEmpty('users');
    // row 212: the class roster is the one rule of [classMember] — the report card of a field
    // group listed nobody because those students have no `class_id` while their attendance and
    // marks are recorded under the group.
    final roster = classRoster(users, cls?.data ?? const {}, classId)
      ..sort((a, b) => fullName(a.data).compareTo(fullName(b.data)));
    final grades = await db.allOrEmpty('grades');
    final subjectNames = {
      for (final s in await db.allOrEmpty('subjects')) s.id: _s(s.data['name']),
    };
    final subjectIds =
        {
          for (final g in grades)
            if (_int(g.data['class_id']) == classId &&
                _int(g.data['subject_id']) != null)
              _int(g.data['subject_id'])!,
        }.toList()..sort(
          (a, b) => (subjectNames[a] ?? '').compareTo(subjectNames[b] ?? ''),
        );
    final att = [
      for (final a in await db.allOrEmpty('attendance'))
        if (_int(a.data['class_id']) == classId) a,
    ];
    final rows = <ReportRow>[];
    for (final s in roster) {
      final mine = [
        for (final g in grades)
          if (_int(g.data['student_id']) == s.id) g,
      ];
      final scores = <int, num>{};
      final values = <int, String>{};
      for (final id in subjectIds) {
        for (final g in mine) {
          if (_int(g.data['subject_id']) != id) continue;
          if (g.data['kind'] == 'descriptive') {
            values[id] = gradeValueText(g.data);
            break;
          }
          if (g.data['score'] is num) {
            scores[id] = g.data['score']! as num;
            break;
          }
        }
      }
      final a = [
        for (final x in att)
          if (_int(x.data['student_id']) == s.id) x,
      ];
      rows.add(
        ReportRow(
          studentId: s.id,
          name: fullName(s.data),
          scores: scores,
          values: values,
          average: averageOf([for (final g in mine) averageScore(g.data)]),
          attendancePct: a.isEmpty
              ? null
              : _pct(
                  a.where((x) => x.data['status'] == 'present').length,
                  a.length,
                ),
        ),
      );
    }
    return ReportCard(
      classId: classId,
      className: _s(cls?.data['name']),
      subjects: [for (final id in subjectIds) (id, subjectNames[id] ?? '')],
      rows: rows,
    );
  }

  /// `PAGES['attendance-report']`: one day ([iso] `yyyy-mm-dd`), every class.
  Future<List<DayClass>> day(String iso) async {
    _requireManager();
    final names = {
      for (final u in await db.allOrEmpty('users')) u.id: fullName(u.data),
    };
    final att = [
      for (final a in await db.allOrEmpty('attendance'))
        if (_s(a.data['date']).startsWith(iso)) a,
    ];
    return [
      for (final c in await _classes())
        () {
          final rows = [
            for (final a in att)
              if (_int(a.data['class_id']) == c.id) a,
          ];
          return DayClass(
            classId: c.id,
            name: _s(c.data['name']),
            records: rows.length,
            present: rows.where((a) => a.data['status'] == 'present').length,
            notPresent: [
              for (final a in rows)
                if (a.data['status'] != 'present')
                  (
                    names[_int(a.data['student_id'])] ?? '',
                    attLabelFa[_s(a.data['status'])] ?? _s(a.data['status']),
                  ),
            ],
          );
        }(),
    ];
  }

  static int _min(String hhmm) {
    final t = schedTime(hhmm);
    if (t.isEmpty) return -1;
    return int.parse(t.substring(0, 2)) * 60 + int.parse(t.substring(3));
  }

  int get _nowMin {
    final n = db.now();
    return n.hour * 60 + n.minute;
  }

  /// Web `currentBell` / `nextBell` (lesson bells only).
  Future<(Bell?, Bell?)> bells() async {
    final lessons = [
      for (final b in await Timetable(db).bells())
        if (!b.isBreak) b,
    ];
    final m = _nowMin;
    Bell? cur, next;
    for (final b in lessons) {
      final s = _min(b.start), e = _min(b.end);
      if (s < 0 || e < 0) continue;
      if (cur == null && m >= s && m <= e) cur = b;
      if (next == null && s > m) next = b;
    }
    return (cur, next);
  }

  /// The manager's home (web `managerHome`).
  Future<Dashboard> dashboard() async {
    _requireManager();
    final today = db.today();
    final weekday = schoolWeekday(today);
    final users = await db.allOrEmpty('users');
    // row 204: the same roster as the classes page and attendance
    final students = [
      for (final u in users)
        if (rosterStudent(u.data)) u,
    ];
    final classes = await _classes();
    final byId = {for (final c in classes) c.id: c};
    final att = [
      for (final a in await db.allOrEmpty('attendance'))
        if (_s(a.data['date']).startsWith(today)) a,
    ];
    int count(Iterable<EngineRow> rows, String st) =>
        rows.where((a) => a.data['status'] == st).length;

    // coverage by cohort (grade + branch), not by the room the lesson is held in
    final groups = <String, _Group>{};
    _Group group(String g, String b, int? classId, String name) {
      // row 204: «پایه دهم» and «دهم» are one cohort
      final key = g.isNotEmpty || b.isNotEmpty
          ? 'cohort|${gradeKey(g)}\u001f${groupKey(b)}'
          : 'class|${classId ?? 'unknown'}';
      final x = groups.putIfAbsent(key, () => _Group(g, b, name));
      if (classId != null) x.classIds.add(classId);
      return x;
    }

    for (final c in classes) {
      if (isRoom(c.data)) continue;
      final g = _s(c.data['grade']), b = _s(c.data['branch']);
      if (g.isNotEmpty || b.isNotEmpty) group(g, b, c.id, _s(c.data['name']));
    }
    for (final s in students) {
      final cid = _int(s.data['class_id']);
      final cls = byId[cid]?.data ?? const {};
      // row 204: the grade/branch every page shows (the import writes the branch as `field`,
      // which this read missed — those students fell into a cohort of no branch)
      final g = studentGradeOf(s.data, cls);
      final b = studentBranchOf(s.data, cls);
      group(
        g,
        b,
        cid,
        _s(cls['name']).isNotEmpty ? _s(cls['name']) : fullName(s.data),
      ).students.add(s.id);
    }
    final coverage =
        [
          for (final x in groups.values)
            () {
              final rows = [
                for (final a in att)
                  if (x.classIds.contains(_int(a.data['class_id'])) ||
                      x.students.contains(_int(a.data['student_id'])))
                    a,
              ];
              final ids = {
                for (final a in rows)
                  if (_int(a.data['student_id']) case final int id) id,
              };
              return Coverage(
                grade: x.grade,
                branch: x.branch,
                name: x.name,
                roster: x.students.length,
                checked: ids.isNotEmpty ? ids.length : rows.length,
                present: count(rows, 'present'),
                absent: count(rows, 'absent'),
                late: count(rows, 'late'),
              );
            }(),
        ]..sort((a, b) {
          final g = a.grade.compareTo(b.grade);
          if (g != 0) return g;
          final br = a.branch.compareTo(b.branch);
          return br != 0 ? br : a.name.compareTo(b.name);
        });

    // rooms in use in the current bell
    final (bell, _) = await bells();
    final names = {for (final u in users) u.id: fullName(u.data)};
    final subjects = {
      for (final s in await db.allOrEmpty('subjects')) s.id: _s(s.data['name']),
    };
    final slots = bell == null
        ? const <EngineRow>[]
        : [
            for (final s in await db.allOrEmpty('schedule'))
              if (_int(s.data['weekday']) == weekday &&
                  _int(s.data['bell_order']) == bell.order.toInt())
                s,
          ];
    final rooms = <RoomNow>[];
    for (final r in classes) {
      if (!isRoom(r.data)) continue;
      EngineRow? slot;
      for (final s in slots) {
        final sc = byId[_int(s.data['class_id'])]?.data;
        final rid =
            _int(s.data['room_id']) ??
            (sc != null && _s(sc['kind']) == 'room'
                ? _int(s.data['class_id'])
                : null);
        if (rid == r.id) {
          slot = s;
          break;
        }
      }
      if (slot == null) {
        rooms.add(RoomNow(id: r.id, name: _s(r.data['name'])));
        continue;
      }
      final cohort = byId[_int(slot.data['class_id'])]?.data ?? const {};
      final g = _s(slot.data['grade']).isNotEmpty
          ? _s(slot.data['grade'])
          : _s(cohort['grade']);
      final b = _s(slot.data['branch']).isNotEmpty
          ? _s(slot.data['branch'])
          : _s(cohort['branch']);
      rooms.add(
        RoomNow(
          id: r.id,
          name: _s(r.data['name']),
          cohort: g.isEmpty ? '—' : (b.isEmpty ? g : '$g · $b'),
          subject: subjects[_int(slot.data['subject_id'])] ?? '—',
          teacher: names[_int(slot.data['teacher_id'])] ?? '—',
          classId: _int(slot.data['class_id']),
        ),
      );
    }
    final notices = (await db.allOrEmpty('announcements'))
      ..sort((a, b) => _s(b.data['date']).compareTo(_s(a.data['date'])));
    // «هفتهٔ جاری»: present + late share per recorded day (web managerHome `perDay`)
    final perDay = <String, (int, int)>{};
    for (final a in await db.allOrEmpty('attendance')) {
      final d = _s(a.data['date']);
      if (d.length < 10 || d.substring(0, 10).compareTo(today) > 0) continue;
      final k = d.substring(0, 10);
      final st = a.data['status'];
      final (n, ok) = perDay[k] ?? (0, 0);
      perDay[k] = (n + 1, ok + (st == 'present' || st == 'late' ? 1 : 0));
    }
    final days = perDay.keys.toList()..sort();
    final week = [
      for (final d in days.skip(days.length > 6 ? days.length - 6 : 0))
        (d, (perDay[d]!.$2 * 100 / perDay[d]!.$1).round()),
    ];
    final away = <(String, String, String)>[];
    for (final a in att) {
      final st = _s(a.data['status']);
      if (st != 'absent' && st != 'late') continue;
      final sid = _int(a.data['student_id']);
      final name = names[sid];
      if (name == null) continue;
      final stu = users.where((u) => u.id == sid).firstOrNull;
      final cid = _int(a.data['class_id']) ?? _int(stu?.data['class_id']);
      away.add((name, _s(byId[cid]?.data['name']), st));
      if (away.length == 5) break;
    }
    return Dashboard(
      pendingLeaves: await pendingLeaves(),
      week: week,
      away: away,
      me: names[db.uid] ?? '',
      today: today,
      weekday: weekday,
      students: students.length,
      fieldBased: (await SchoolStructure.read(db)).fieldBased,
      cohorts: coverage.where((c) => c.grade.isNotEmpty).length,
      teachers: users.where((u) => u.data['role'] == 'teacher').length,
      classes: classes.length,
      recordsToday: att.length,
      presentToday: count(att, 'present'),
      absentToday: count(att, 'absent'),
      lateToday: count(att, 'late'),
      pendingGrades: (await db.allOrEmpty('grades'))
          .where((g) => g.data['status'] == 'pending')
          .length,
      coverage: coverage,
      rooms: rooms,
      bell: bell,
      recent: [
        for (final n in notices.take(3))
          (_s(n.data['title']), _s(n.data['date'])),
      ],
    );
  }

  /// «امروز من» (teacher: own lessons) / «امروز» (student: own class or cohort).
  Future<TodayView> today() async {
    final today = db.today();
    final weekday = schoolWeekday(today);
    final tt = Timetable(db);
    final work = (await tt.workDays()).contains(weekday);
    final me = await db.get('users', db.uid);
    final classes = {
      for (final c in await db.allOrEmpty('classes')) c.id: c.data,
    };
    final myClass = _int(me?.data['class_id']);
    // row 204: the same grade/branch every page shows (its class first, then its own; the
    // import writes the branch as `field`, which this read missed)
    final g = me == null ? '' : studentGradeOf(me.data, classes[myClass]);
    final b = me == null ? '' : studentBranchOf(me.data, classes[myClass]);
    bool mine(EngineRow s) => switch (db.role) {
      'teacher' => _int(s.data['teacher_id']) == db.uid,
      'student' =>
        (myClass != null && _int(s.data['class_id']) == myClass) ||
            (g.isNotEmpty &&
                sameGrade(s.data['grade'], g) &&
                groupKey(s.data['branch']) == groupKey(b)),
      _ => false,
    };
    final (cur, next) = await bells();
    final bellOf = {
      for (final x in await tt.bells())
        if (!x.isBreak) x.order.toInt(): x,
    };
    final names = {
      for (final u in await db.allOrEmpty('users')) u.id: fullName(u.data),
    };
    final subjects = {
      for (final s in await db.allOrEmpty('subjects')) s.id: _s(s.data['name']),
    };
    final doneClasses = {
      for (final a in await db.allOrEmpty('attendance'))
        if (_s(a.data['date']).startsWith(today)) _int(a.data['class_id']),
    };
    final slots = [
      if (work)
        for (final s in await db.allOrEmpty('schedule'))
          if (_int(s.data['weekday']) == weekday && mine(s))
            () {
              final p = _int(s.data['bell_order']) ?? 0;
              final cid = _int(s.data['class_id']);
              return TodaySlot(
                period: p,
                start: schedTime(bellOf[p]?.start),
                end: schedTime(bellOf[p]?.end),
                classId: cid,
                className: _s(classes[cid]?['name']).isNotEmpty
                    ? _s(classes[cid]?['name'])
                    : [
                        _s(s.data['grade']),
                        _s(s.data['branch']),
                      ].where((x) => x.isNotEmpty).join(' '),
                subject: subjects[_int(s.data['subject_id'])] ?? '—',
                teacher: names[_int(s.data['teacher_id'])] ?? '',
                done: doneClasses.contains(cid),
                current: cur != null && cur.order.toInt() == p,
              );
            }(),
    ]..sort((a, b) => a.period.compareTo(b.period));
    return TodayView(
      today: today,
      weekday: weekday,
      bell: cur,
      next: next,
      slots: slots,
    );
  }

  // ─────────────────────────────── leaves (manager) ───────────────────────────────

  /// Web `PAGES.leaves` for the manager: every request — ردیف ۱۹۷: «در انتظار» بالا، بعد
  /// تازه‌ترین روز (و تازه‌ترین ثبت).
  Future<List<LeaveRow>> leaves() async {
    _requireManager();
    final users = await db.allOrEmpty('users');
    final names = {for (final u in users) u.id: fullName(u.data)};
    final classOf = {for (final u in users) u.id: _int(u.data['class_id'])};
    final classNames = {
      for (final c in await db.allOrEmpty('classes')) c.id: _s(c.data['name']),
    };
    final q = db.queuedIds('leaves');
    int pend(EngineRow l) {
      final st = _s(l.data['status']);
      return st.isEmpty || st == 'pending' ? 0 : 1;
    }

    final rows = (await db.allOrEmpty('leaves'))
      ..sort((a, b) {
        final p = pend(a).compareTo(pend(b));
        if (p != 0) return p;
        final d = _s(b.data['date']).compareTo(_s(a.data['date']));
        if (d != 0) return d;
        return _s(b.data['created_at']).compareTo(_s(a.data['created_at']));
      });
    return [
      for (final l in rows)
        LeaveRow(
          id: l.id,
          studentId: _int(l.data['student_id']),
          student: names[_int(l.data['student_id'])] ?? '',
          date: _s(l.data['date']),
          reason: _s(l.data['reason']),
          status: _s(l.data['status']).isEmpty
              ? 'pending'
              : _s(l.data['status']),
          queued: q.contains(l.id),
          data: l.data,
          className: classNames[classOf[_int(l.data['student_id'])]] ?? '',
        ),
    ];
  }

  /// ردیف ۱۹۷: تعداد درخواست‌های «در انتظار» (کارت داشبورد مدیر).
  Future<int> pendingLeaves() async =>
      (await db.allOrEmpty('leaves')).where((l) {
        final st = _s(l.data['status']);
        return st.isEmpty || st == 'pending';
      }).length;

  /// ردیف ۱۹۷: دانش‌آموزان فعال برای «ثبت مرخصی» مدیر، به ترتیب نام.
  Future<List<LeavePick>> leaveStudents() async {
    _requireManager();
    final classNames = {
      for (final c in await db.allOrEmpty('classes')) c.id: _s(c.data['name']),
    };
    final out = [
      for (final u in await db.allOrEmpty('users'))
        if (u.data['role'] == 'student' && u.data['active'] != false)
          LeavePick(
            u.id,
            fullName(u.data),
            classNames[_int(u.data['class_id'])] ?? '',
          ),
    ]..sort((a, b) => a.name.compareTo(b.name));
    return out;
  }

  /// ردیف ۱۹۷: مدیر/معاون مرخصی را خودش ثبت می‌کند (مثلاً تماس تلفنی ولی) — همان شکل
  /// درخواست ولی؛ با [approve] همزمان تأیید می‌شود.
  Future<RecordWrite> addLeave({
    required int studentId,
    required String date,
    String? dateTo,
    String kind = 'day',
    String? timeFrom,
    String? timeTo,
    String? type,
    String reason = '',
    String? attachment,
    bool approve = true,
  }) async {
    _requireManager();
    final st = await db.engine.get('users', studentId);
    // دانش‌آموز غیرفعال (انتقالی/ترک تحصیل) مرخصی تازه نمی‌گیرد
    if (st == null ||
        st.data['role'] != 'student' ||
        st.data['active'] == false) {
      throw const RecordFailure('not_found', 'دانش‌آموز را انتخاب کنید');
    }
    final to = (dateTo ?? '').trim();
    final now = db.now().toUtc().toIso8601String();
    final data = <String, Object?>{
      'student_id': studentId,
      'date': date.trim(),
      if (kind == 'hours') 'kind': 'hours',
      if (kind != 'hours' && to.isNotEmpty && to != date.trim()) 'date_to': to,
      if (kind == 'hours') 'time_from': (timeFrom ?? '').trim(),
      if (kind == 'hours') 'time_to': (timeTo ?? '').trim(),
      if ((type ?? '').trim().isNotEmpty) 'type': type!.trim(),
      'reason': reason.trim(),
      if ((attachment ?? '').isNotEmpty) 'attachment': attachment,
      'status': approve ? 'approved' : 'pending',
      'by_id': db.uid,
      'created_at': now,
      if (approve) 'decided_by': db.uid,
      if (approve) 'decided_at': now,
    };
    final issue = leaveIssue(data);
    if (issue != null) throw RecordFailure(issue, leaveIssueFa(issue));
    // ردیف ۱۹۷: همان بازهٔ تصادفی شناسهٔ مرخصی ولی (FamilyBook.idBase) — مرخصی برش id ندارد
    var id = _leaveId();
    for (var i = 0; i < 8 && await db.engine.get('leaves', id) != null; i++) {
      id = _leaveId();
    }
    final k = await db.put('leaves', id, data);
    return RecordWrite(
      approve ? 'مرخصی ثبت و تأیید شد' : 'مرخصی ثبت شد',
      id: id,
      keys: [k],
    );
  }

  static final Random _rnd = Random.secure();
  static int _leaveId() {
    final hi = _rnd.nextInt(1 << 32);
    final lo = _rnd.nextInt(1 << 32);
    return FamilyBook.idBase + ((hi << 32) | lo) % FamilyBook.idSpan;
  }

  /// `leave-set` (approved / rejected), with who decided and when.
  Future<RecordWrite> decide(int id, String status) async {
    _requireManager();
    final st = status == 'rejected' ? 'rejected' : 'approved';
    final l = await db.existing('leaves', id, 'این درخواست');
    final k = await db.put('leaves', id, {
      ...l.data,
      'status': st,
      'decided_by': db.uid,
      'decided_at': db.now().toUtc().toIso8601String(),
    }, prev: l);
    return RecordWrite(
      st == 'approved' ? 'درخواست تأیید شد' : 'درخواست رد شد',
      id: id,
      keys: [k],
    );
  }

  /// `leave-delete`.
  Future<RecordWrite> deleteLeave(int id) async {
    _requireManager();
    final l = await db.existing('leaves', id, 'این درخواست');
    final k = await db.del('leaves', l);
    return RecordWrite('درخواست حذف شد', id: id, keys: [k]);
  }

  // ─────────────────────────────── print ───────────────────────────────

  static String _esc(String s) => s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;');

  /// `print`: the report page as one self-contained, right-to-left HTML document (no external
  /// file, script or font) that any browser or word processor on the device prints.
  static String printable({
    required String school,
    required String dateFa,
    required List<ClassWeek> week,
    ReportCard? card,
    bool fieldBased = false,
  }) {
    // row 204: a field school (رشته‌محور) reports by پایه و رشته — no «کلاس»
    final unit = fieldBased ? 'پایه و رشته' : 'کلاس';
    final b = StringBuffer()
      ..write(
        '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">',
      )
      ..write('<title>گزارش‌ها — ${_esc(school)}</title><style>')
      ..write(
        'body{font-family:Tahoma,sans-serif;margin:24px}table{border-collapse:collapse;',
      )
      ..write(
        'width:100%;margin:8px 0 20px}th,td{border:1px solid #999;padding:4px 8px;',
      )
      ..write('text-align:center}h1{font-size:18px}h2{font-size:15px}')
      ..write('</style></head><body>')
      ..write(
        '<h1>${_esc(school)} — گزارش‌ها</h1><p>هفتهٔ منتهی به ${_esc(dateFa)}</p>',
      )
      ..write(
        '<h2>حضور هفتگی به تفکیک $unit</h2><table><thead><tr><th>$unit</th><th>ثبت</th>',
      )
      ..write(
        '<th>حاضر</th><th>غایب</th><th>تأخیر</th><th>درصد</th></tr></thead><tbody>',
      );
    for (final r in week) {
      b.write(
        '<tr><td>${_esc(r.name)}</td><td>${_fa(r.records)}</td><td>${_fa(r.present)}</td>'
        '<td>${_fa(r.absent)}</td><td>${_fa(r.late)}</td><td>${_fa(r.pct)}٪</td></tr>',
      );
    }
    b.write('</tbody></table>');
    if (card != null) {
      b.write(
        '<h2>${fieldBased ? 'کارنامهٔ پایه و رشته' : 'کارنامهٔ کلاسی'} — ${_esc(card.className)}</h2><table><thead><tr><th>دانش‌آموز</th>',
      );
      for (final (_, n) in card.subjects) {
        b.write('<th>${_esc(n)}</th>');
      }
      b.write('<th>معدل</th><th>حضور</th></tr></thead><tbody>');
      for (final r in card.rows) {
        b.write('<tr><td>${_esc(r.name)}</td>');
        for (final (id, _) in card.subjects) {
          b.write('<td>${_esc(_fa(r.valueOf(id)))}</td>');
        }
        b.write(
          '<td><b>${r.average == null ? '—' : _fa(r.average!.toStringAsFixed(2))}</b></td>'
          '<td>${r.attendancePct == null ? '—' : '${_fa(r.attendancePct!)}٪'}</td></tr>',
        );
      }
      b.write('</tbody></table>');
    }
    b.write('</body></html>');
    return b.toString();
  }
}

final class _Group {
  _Group(this.grade, this.branch, this.name);
  final String grade;
  final String branch;
  final String name;
  final Set<int> classIds = {};
  final Set<int> students = {};
}
