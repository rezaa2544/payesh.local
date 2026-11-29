// Row 195 — wave 3 (p2 21, 26, 63): exams as a real school holds them — term, national for
// grades 9/11/12 only, makeup for the listed absentees, time + length, venue, proctor.
// Server twin: server/exam-rules.js (tests/exams-195.js); shared vectors:
// docs/cloud/contracts/exam-rules-vectors.json.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:payesh_data/payesh_data.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

const vectors = '../../../../docs/cloud/contracts/exam-rules-vectors.json';
const today = '2026-12-01';
const day = '2026-12-20';

Future<(SqliteEngine, SqliteOutbox)> seeded() async {
  final e = SqliteEngine.inMemory();
  final ob = SqliteOutbox(e.database);
  Future<void> put(String c, int id, Map<String, Object?> d) =>
      e.put(c, id, {...d, 'id': id}, version: 1);
  await put('classes', 10, {'name': 'دهم ریاضی', 'grade': 'دهم'});
  await put('classes', 11, {'name': 'یازدهم ریاضی', 'grade': 'یازدهم'});
  await put('subjects', 1, {'name': 'ریاضی'});
  await put('users', 1, {'name': 'مدیر', 'role': 'manager'});
  await put('users', 3, {'name': 'دبیر یک', 'role': 'teacher'});
  await put('users', 4, {'name': 'دبیر دو', 'role': 'teacher'});
  await put('users', 5, {
    'name': 'دبیر رفته',
    'role': 'teacher',
    'active': false,
  });
  await put('users', 21, {'name': 'بهار', 'role': 'student', 'class_id': 11});
  await put('users', 22, {'name': 'نگار', 'role': 'student', 'class_id': 11});
  await put('users', 30, {'name': 'ولی', 'role': 'parent'});
  return (e, ob);
}

SchoolRecords as(SqliteEngine e, SqliteOutbox ob, String role, int uid) =>
    SchoolRecords(
      engine: e,
      outbox: ob,
      role: role,
      uid: uid,
      random: Random(7),
      now: () => DateTime.utc(2026, 12, 1, 9),
    );

void main() {
  test(
    'X195-01 shared vectors = server/exam-rules.js (every code, grade numbers)',
    () {
      final v =
          jsonDecode(File(vectors).readAsStringSync()) as Map<String, Object?>;
      for (final x in (v['exam']! as List).cast<Map<String, Object?>>()) {
        final row = (x['row']! as Map).cast<String, Object?>();
        expect(examIssue(row), x['issue'], reason: '${x['note']}');
      }
      for (final g in (v['grade_no']! as List).cast<Map<String, Object?>>()) {
        expect(examGradeNo(g['in']), g['out'], reason: '${g['in']}');
      }
      expect(ExamTerm.values.map((t) => t.labelFa), [
        'نوبت اول',
        'نوبت دوم',
        'شهریور (تجدیدی)',
      ]);
    },
  );

  test(
    'X195-02 full exam: term, time, venue, proctors stored; duties and labels',
    () async {
      final (e, ob) = await seeded();
      final m = SchoolExams(as(e, ob, 'manager', 1));
      expect((await m.proctors()).map((u) => u.id), [
        4,
        3,
        1,
      ], reason: 'staff only, by name: no student, parent or inactive teacher');
      final w = await m.add(
        date: day,
        kind: ExamKind.national,
        subjectId: 1,
        classId: 11,
        term: ExamTerm.second,
        start: '08:00',
        minutes: 90,
        venue: 'سالن',
        proctorIds: [3, 4],
        today: today,
      );
      final row = (await e.get('exams', w.id!))!.data;
      expect(row['term'], 'second');
      expect(row['start'], '08:00');
      expect(row['minutes'], 90);
      expect(row['proctor_ids'], [3, 4]);
      expect(ob.list().single.collection, 'exams');
      final listed = (await m.list(from: today)).single;
      expect(listed.when, 'نوبت دوم · ساعت 08:00 · 90 دقیقه · سالن');
      expect(listed.proctorNames, ['دبیر یک', 'دبیر دو']);
      final duties = await SchoolExams(as(e, ob, 'teacher', 3))
          .duties(3, from: today);
      expect(duties.single.id, w.id);
      expect(
        await SchoolExams(as(e, ob, 'teacher', 5)).duties(5, from: today),
        isEmpty,
      );
    },
  );

  test('X195-03 NEG: national grade, proctor role, clashes, makeup rules; teacher refused', () async {
    final (e, ob) = await seeded();
    final m = SchoolExams(as(e, ob, 'manager', 1));
    Future<String> code(Future<Object?> f) async {
      try {
        await f;
        return 'ok';
      } on RecordFailure catch (x) {
        return x.code;
      }
    }

    expect(
      await code(
        m.add(
          date: day,
          kind: ExamKind.national,
          subjectId: 1,
          classId: 10,
          today: today,
        ),
      ),
      'national_grade',
    );
    expect(
      await code(
        m.add(
          date: day,
          kind: ExamKind.national,
          subjectId: 1,
          grade: '۱۰',
          today: today,
        ),
      ),
      'national_grade',
    );
    for (final p in [21, 30, 5, 999]) {
      expect(
        await code(
          m.add(date: day, subjectId: 1, proctorIds: [p], today: today),
        ),
        'proctor_role',
        reason: 'proctor $p',
      );
    }
    expect(
      await code(m.add(date: day, subjectId: 1, makeup: true, today: today)),
      'makeup_students',
    );
    expect(
      await code(
        m.add(
          date: day,
          kind: ExamKind.national,
          subjectId: 1,
          classId: 11,
          makeup: true,
          studentIds: [21],
          today: today,
        ),
      ),
      'national_makeup',
    );
    expect(
      await code(m.add(date: day, subjectId: 1, start: '8', today: today)),
      'bad_time',
    );
    expect(
      await code(m.add(date: day, subjectId: 1, minutes: 5, today: today)),
      'bad_minutes',
    );
    expect(ob.list(), isEmpty, reason: 'nothing refused reaches the queue');
    await m.add(
      date: day,
      subjectId: 1,
      start: '08:00',
      minutes: 90,
      venue: 'سالن',
      proctorIds: [3],
      today: today,
    );
    expect(
      await code(
        m.add(
          date: day,
          subjectId: 1,
          start: '09:00',
          proctorIds: [3],
          today: today,
        ),
      ),
      'proctor_busy',
    );
    expect(
      await code(
        m.add(
          date: day,
          subjectId: 1,
          start: '09:15',
          venue: 'سالن',
          today: today,
        ),
      ),
      'venue_busy',
    );
    // NEG controls: back-to-back, another venue, another day
    expect(
      await code(
        m.add(
          date: day,
          subjectId: 1,
          start: '09:30',
          proctorIds: [3],
          venue: 'سالن',
          today: today,
        ),
      ),
      'ok',
    );
    expect(
      await code(
        m.add(
          date: day,
          subjectId: 1,
          start: '08:00',
          venue: 'کلاس ۲',
          proctorIds: [4],
          today: today,
        ),
      ),
      'ok',
    );
    expect(
      await code(
        m.add(
          date: '2026-12-21',
          subjectId: 1,
          start: '08:00',
          venue: 'سالن',
          proctorIds: [3],
          today: today,
        ),
      ),
      'ok',
    );
    expect(
      await code(
        SchoolExams(as(e, ob, 'teacher', 3))
            .add(date: day, subjectId: 1, today: today),
      ),
      'not_allowed',
    );
  });

  test('X195-04 makeup: only the listed absentees see it; the rest of the class does not', () async {
    final (e, ob) = await seeded();
    final m = SchoolExams(as(e, ob, 'manager', 1));
    await m.add(
      date: day,
      subjectId: 1,
      classId: 11,
      term: ExamTerm.first,
      today: today,
    );
    await m.add(
      date: '2026-12-22',
      subjectId: 1,
      classId: 11,
      term: ExamTerm.first,
      makeup: true,
      studentIds: [21],
      today: today,
    );
    final bahar = await SchoolExams(as(e, ob, 'student', 21))
        .upcomingFor(from: today, classId: 11, grade: 'یازدهم', studentId: 21);
    final negar = await SchoolExams(as(e, ob, 'student', 22))
        .upcomingFor(from: today, classId: 11, grade: 'یازدهم', studentId: 22);
    expect(bahar.map((x) => x.date), [day, '2026-12-22']);
    expect(bahar.last.makeup, isTrue);
    expect(bahar.last.audience, contains('جبرانی (1 نفر)'));
    expect(negar.map((x) => x.date), [
      day,
    ], reason: 'NEG: not in the makeup list');
    // the student's «پروندهٔ من» passes their id
    final rec = await UserDirectory(as(e, ob, 'student', 21)).myRecord();
    expect(rec.exams.map((x) => x.date), contains('2026-12-22'));
  });
}
