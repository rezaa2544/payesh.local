// Row 197 — Q13: F40 exam absence («غ» = غیبت غیرموجه = صفر، موجه = بی‌نمره) and the national
// exam (امتحان نهایی کشوری — manager only, «پایانی» only); F39 the Shahrivar retake (تجدیدی
// شهریور) and the guidance score (هدایت تحصیلی ۳۵/۳۰/۱۰/۱۰/۱۰/۵); F13 a port-0 LAN address.
// Server twins: server/grade-scheme.js, server/parent-msgs.js, server/config.js
// (tests/grades-scheme-197.js, tests/family-counsel-197.js, tests/discovery-163.js).
import 'dart:io';
import 'dart:math';

import 'package:payesh_data/payesh_data.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

final String repoRoot =
    Platform.environment['PAYESH_REPO_ROOT'] ??
    Directory('../../../..').absolute.path;

Future<(SqliteEngine, SqliteOutbox)> seeded() async {
  final e = SqliteEngine.inMemory();
  final ob = SqliteOutbox(e.database);
  Future<void> put(String c, int id, Map<String, Object?> d) =>
      e.put(c, id, {...d, 'id': id}, version: 1);
  await put('schools', 1, {
    'level': 'متوسطه دوم',
    'school_type': 'governmental',
  });
  await put('classes', 5, {'name': 'دوازدهم', 'grade': '12'});
  await put('subjects', 41, {'name': 'ریاضی'});
  await put('users', 21, {'name': 'بهار', 'role': 'student', 'class_id': 5});
  await put('users', 22, {'name': 'آرش', 'role': 'student', 'class_id': 5});
  await put('users', 23, {'name': 'نگار', 'role': 'student', 'class_id': 5});
  await put('users', 30, {'name': 'دبیر', 'role': 'teacher'});
  await put('users', 40, {'name': 'مشاور', 'role': 'counselor'});
  await put('schedule', 1, {
    'class_id': 5,
    'teacher_id': 30,
    'subject_id': 41,
    'weekday': 0,
  });
  return (e, ob);
}

GradeBook book(SqliteEngine e, SqliteOutbox ob, String role) => GradeBook(
  engine: e,
  outbox: ob,
  role: role,
  uid: role == 'manager' ? 1 : 30,
);

Matcher refusedAs(GradeError k) =>
    throwsA(isA<GradeFailure>().having((f) => f.kind, 'kind', k));

Map<String, Object?> numRow([Map<String, Object?> x = const {}]) => {
  'kind': 'midterm',
  'term': 'پایانی',
  'score': 15,
  ...x,
};

void main() {
  group('F40 grade rows', () {
    test('EX197-01 absent / exam rules = server gradeIssue', () {
      expect(
        gradeRowIssue(numRow({'absent': 'unexcused', 'score': 0})),
        isNull,
      );
      expect(
        gradeRowIssue(numRow({'absent': 'unexcused', 'score': 12})),
        'bad_absent',
      );
      expect(
        gradeRowIssue(numRow({'absent': 'unexcused', 'score': null})),
        'bad_absent',
      );
      expect(
        gradeRowIssue(numRow({'absent': 'excused', 'score': null})),
        isNull,
      );
      expect(
        gradeRowIssue(numRow({'absent': 'excused', 'score': 9})),
        'bad_absent',
      );
      expect(gradeRowIssue(numRow({'absent': 'sick'})), 'bad_absent');
      expect(
        gradeRowIssue({
          'kind': 'descriptive',
          'level': 'خوب',
          'absent': 'excused',
        }),
        'bad_absent',
      );
      expect(gradeRowIssue(numRow({'exam': 'national'})), isNull);
      expect(
        gradeRowIssue(numRow({'exam': 'national', 'term': 'نوبت اول'})),
        'bad_exam',
      );
      expect(gradeRowIssue(numRow({'exam': 'kanoon'})), 'bad_exam');
      expect(gradeRowIssue(numRow({'absent': '', 'exam': ''})), isNull);
      for (final c in ['bad_absent', 'bad_exam', 'national_readonly']) {
        expect(gradeIssueFa(c), isNot('نمرهٔ نامعتبر'), reason: c);
      }
      final js = File('$repoRoot/server/grade-scheme.js').readAsStringSync();
      expect(js, contains("RETAKE_TERM = '$retakeTerm'"));
      expect(js, contains("FINAL_TERM = '$finalTerm'"));
      expect(js, contains('PASS_MARK = $passMark;'));
    });

    test(
      'EX197-02 GradeBook: «غ» → 0 + unexcused, «م» → excused without a score',
      () async {
        final (e, ob) = await seeded();
        final b = book(e, ob, 'teacher');
        final r = await b.save(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.second,
          inputs: {21: 'غ', 22: 'م', 23: '۱۷'},
        );
        expect(r.written, 3);
        final s = {
          for (final x in await b.sheet(
            classId: 5,
            subjectId: 41,
            term: GradeTerm.second,
          ))
            x.studentId: x,
        };
        expect((s[21]!.absent, s[21]!.score), ('unexcused', 0));
        expect((s[22]!.absent, s[22]!.score), ('excused', null));
        expect((s[23]!.absent, s[23]!.score), ('', 17));
        for (final o in ob.list()) {
          expect(gradeRowIssue(o.payload!), isNull, reason: '${o.payload}');
        }
        // same text again: unchanged
        final again = await b.save(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.second,
          inputs: {21: 'غ', 22: 'موجه'},
        );
        expect((again.written, again.unchanged), (0, 2));
      },
    );

    test('EX197-03 national exam: manager marks «پایانی», a teacher cannot edit it', () async {
      final (e, ob) = await seeded();
      final m = book(e, ob, 'manager');
      await m.save(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.finalTerm,
        inputs: {21: '8', 22: '16'},
      );
      // the toggle alone re-saves the stored scores as national
      final r = await m.save(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.finalTerm,
        inputs: const {},
        national: true,
      );
      expect(r.written, 2);
      final sheet = await m.sheet(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.finalTerm,
      );
      expect(sheet.where((x) => x.national).length, 2);
      // the national flag is ignored for a teacher and on another term
      final t = book(e, ob, 'teacher');
      await expectLater(
        t.save(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.finalTerm,
          inputs: {21: '20'},
        ),
        refusedAs(GradeError.nationalReadonly),
      );
      final other = await m.save(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.first,
        inputs: {21: '12'},
        national: true,
      );
      expect(other.written, 1);
      final first = await m.sheet(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.first,
      );
      expect(first.any((x) => x.national), isFalse);
    });
  });

  group('F39 retake (شهریور)', () {
    test('EX197-04 courseOutcome / courseFinalOf = server', () {
      expect(courseOutcome(null, null).status, CourseStatus.pending);
      expect(courseOutcome(12, null).status, CourseStatus.pass);
      expect(courseOutcome(10, null).status, CourseStatus.pass);
      expect(courseOutcome(8, null).status, CourseStatus.retake);
      expect(courseOutcome(8, 11), (
        status: CourseStatus.passRetake,
        score: 11,
      ));
      expect(courseOutcome(8, 7), (status: CourseStatus.failed, score: 7));
      final c = courseFinalOf([
        {'term': 'پایانی', 'kind': 'midterm', 'score': 14},
        {'term': 'پایانی', 'kind': 'midterm', 'score': 9, 'exam': 'national'},
        {'term': 'شهریور', 'kind': 'midterm', 'score': 13},
      ]);
      expect(c.national, 9);
      expect(c.finalScore, 9);
      expect(c.status, CourseStatus.passRetake);
      expect(c.score, 13);
    });

    test(
      'EX197-05 «شهریور» sheet lists only the students below 10 at «پایانی»',
      () async {
        final (e, ob) = await seeded();
        final m = book(e, ob, 'manager');
        expect(GradeTerm.of(GradeScheme.numeric), contains(GradeTerm.retake));
        expect(
          GradeTerm.of(GradeScheme.modular),
          isNot(contains(GradeTerm.retake)),
        );
        await m.save(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.finalTerm,
          inputs: {21: '8', 22: '16', 23: 'غ'},
        );
        final s = await m.sheet(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.retake,
        );
        expect(s.map((x) => x.studentId), [21, 23]);
        await expectLater(
          m.save(
            classId: 5,
            subjectId: 41,
            term: GradeTerm.retake,
            inputs: {22: '12'},
          ),
          refusedAs(GradeError.notInClass),
        );
        final r = await m.save(
          classId: 5,
          subjectId: 41,
          term: GradeTerm.retake,
          inputs: {21: '12'},
        );
        expect(r.written, 1);
      },
    );

    test('EX197-06 report card: retake replaces the final; notes written beside it', () async {
      final (e, ob) = await seeded();
      final m = book(e, ob, 'manager');
      await m.save(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.finalTerm,
        inputs: {21: '8', 22: 'غ'},
        national: true,
      );
      await m.save(
        classId: 5,
        subjectId: 41,
        term: GradeTerm.retake,
        inputs: {21: '12'},
      );
      final db = SchoolRecords(
        engine: e,
        outbox: ob,
        role: 'manager',
        uid: 1,
        random: Random(7),
        now: () => DateTime.utc(2026, 11, 12, 9),
      );
      final a = await UserDirectory(db).recordOf(21);
      expect(a.reportCard.single.$2, '۱۲٫۰ · نهایی کشوری ۸٫۰ · قبول در شهریور');
      final b = await UserDirectory(db).recordOf(22);
      expect(b.reportCard.single.$2, '۰٫۰ · نهایی کشوری ۰٫۰ · تجدیدی · غ');
    });
  });

  group('F39 guidance score', () {
    test('EX197-07 weights / total / academic = server/parent-msgs.js', () {
      final js = File('$repoRoot/server/parent-msgs.js').readAsStringSync();
      for (final w in guidanceWeights.entries) {
        expect(js, contains('${w.key}: ${w.value}'), reason: w.key);
      }
      expect(guidanceWeights.values.fold<int>(0, (a, b) => a + b), 100);
      const full = {
        'academic': 80,
        'tests': 70,
        'counselor': 90,
        'student': 100,
        'teachers': 80,
        'parents': 60,
      };
      expect(guidanceTotal(full), 79);
      expect(guidanceTotal({...full, 'academic': '۸۰'}), 79);
      expect(guidanceTotal({'academic': 80}), isNull);
      expect(guidanceAcademic(16, 18, 17), 85);
      expect(guidanceAcademic(null, null, 20), 100);
      expect(guidanceAcademic(null, null, null), isNull);
      expect(guidanceIssue(null), '');
      expect(guidanceIssue({'iq': 1}), 'bad_guidance');
      expect(guidanceIssue({'tests': 101}), 'bad_guidance');
      expect(guidanceIssue({'tests': 'x'}), 'bad_guidance');
      expect(guidanceIssue([1]), 'bad_guidance');
      expect(
        noteIssue({
          'student_id': 21,
          'kind': 'session',
          'text': 'a',
          'scores': {'tests': 1},
        }),
        'bad_guidance',
      );
    });

    test('EX197-08 the counselor saves scores; NEG 120٪', () async {
      final (e, ob) = await seeded();
      final db = SchoolRecords(
        engine: e,
        outbox: ob,
        role: 'counselor',
        uid: 40,
        random: Random(7),
        now: () => DateTime.utc(2026, 11, 12, 9),
      );
      final d = CounselorDesk(db);
      try {
        await d.addNote(
          studentId: 21,
          kind: 'guidance',
          track: 'علوم تجربی',
          scores: {'academic': '120'},
        );
        fail('expected bad_guidance');
      } on RecordFailure catch (x) {
        expect(x.code, 'bad_guidance');
      }
      await d.addNote(
        studentId: 21,
        kind: 'guidance',
        track: 'علوم تجربی',
        scores: {
          'academic': '80',
          'tests': '70',
          'counselor': '90',
          'student': '100',
          'teachers': '80',
          'parents': '60',
          'blank': '',
        }..remove('blank'),
      );
      final n = (await d.notesOf(21)).single;
      expect(n.total, 79);
      expect(n.scores.length, 6);
    });
  });

  test('EX197-09 F13: a port-0 LAN address is never usable', () {
    expect(usableLanUrl('http://192.168.1.10:8080'), isTrue);
    expect(usableLanUrl('http://server.local'), isTrue);
    expect(usableLanUrl('http://192.168.56.1:0'), isFalse);
    expect(usableLanUrl('ftp://192.168.1.10:21'), isFalse);
    expect(usableLanUrl('nonsense'), isFalse);
    expect(
      NetworkState.fromJson({
        'lan_urls': ['http://192.168.56.1:0', 'http://10.0.0.5:8080'],
      }).lanUrls,
      ['http://10.0.0.5:8080'],
    );
  });
}
