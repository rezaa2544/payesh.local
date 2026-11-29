// Row 195, wave 3 — the exam form as a real school uses it: term, start + length, venue,
// proctor and a makeup (جبرانی) for chosen absentees; the proctor's «مراقبت‌های امتحان من».
// The REAL app shell and notices page on an in-memory SQLite + durable outbox.
// Logic: packages/payesh_sync/test/exams_195_test.dart; server: tests/exams-195.js.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_data/payesh_data.dart';

import 'nav_support.dart';
import 'notices_wave4_test.dart' as w4;

Future<void> seedSchool(SqliteEngine e) async {
  Future<void> put(String c, int id, Map<String, Object?> d) =>
      e.put(c, id, {...d, 'id': id}, version: 1);
  await put('classes', 5, {'name': 'یازدهم الف', 'grade': 'یازدهم'});
  await put('classes', 6, {'name': 'دهم الف', 'grade': 'دهم'});
  await put('subjects', 41, {'name': 'ریاضی'});
  await put('users', 10, {'name': 'مدیر', 'role': 'manager'});
  await put('users', 11, {'name': 'دبیر احمدی', 'role': 'teacher'});
  await put('users', 21, {'name': 'بهار', 'role': 'student', 'class_id': 5});
  await put('users', 22, {'name': 'نگار', 'role': 'student', 'class_id': 5});
  await put('users', 23, {'name': 'سینا', 'role': 'student', 'class_id': 6});
}

Future<void> pick(WidgetTester tester, String key, String item) async {
  await w4.tapKey(tester, key);
  await tester.tap(find.text(item).last);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'X195-W01 manager: term, time, venue, proctor, makeup for one absentee → one exams row; '
    'NEG a national exam for grade 10 and a makeup without students are refused in the form',
    (tester) async {
      final src = w4.MemorySource();
      await tester.runAsync(() => seedSchool(src.engine));
      await w4.boot(tester, source: src);
      await openPage(tester, 'announcements');
      await w4.tapKey(tester, 'ntc-exam-add');

      // NEG 1: national for a grade-10 class
      await pick(tester, 'exm-subject', 'ریاضی');
      await pick(tester, 'exm-class', 'دهم الف');
      await pick(tester, 'exm-kind', 'نهایی (کشوری)');
      await w4.tapKey(tester, 'exm-submit');
      expect(w4.textOf(tester, 'exm-error'), contains('نهم، یازدهم و دوازدهم'));
      // NEG 2: makeup without students
      await pick(tester, 'exm-kind', 'داخلی (مدرسه)');
      await pick(tester, 'exm-class', 'یازدهم الف');
      await w4.tapKey(tester, 'exm-makeup');
      expect(
        find.byKey(const Key('exm-student-23')),
        findsNothing,
        reason: 'only the class',
      );
      await w4.tapKey(tester, 'exm-submit');
      expect(w4.textOf(tester, 'exm-error'), contains('غایب'));
      expect(src.outbox.list().where((o) => o.collection == 'exams'), isEmpty);

      await pick(tester, 'exm-term', 'نوبت اول');
      await tester.enterText(find.byKey(const Key('exm-start')), '۰۸:۳۰');
      await tester.enterText(find.byKey(const Key('exm-minutes')), '۷۵');
      await tester.enterText(find.byKey(const Key('exm-venue')), 'سالن');
      await w4.tapKey(tester, 'exm-proctor-11');
      await w4.tapKey(tester, 'exm-student-21');
      await w4.tapKey(tester, 'exm-submit');
      expect(find.byKey(const Key('exm-submit')), findsNothing); // form closed
      final ops = src.outbox
          .list()
          .where((o) => o.collection == 'exams')
          .toList();
      expect(ops, hasLength(1));
      final row = ops.single.payload!;
      expect(row['term'], 'first');
      expect(row['start'], '08:30');
      expect(row['minutes'], 75);
      expect(row['venue'], 'سالن');
      expect(row['proctor_ids'], [11]);
      expect(row['makeup'], true);
      expect(row['student_ids'], [21]);
      expect(row['class_id'], 5);
      final id = ops.single.id!;
      expect(w4.textOf(tester, 'ntc-exam-when-$id'), contains('نوبت اول'));
      expect(w4.textOf(tester, 'ntc-exam-when-$id'), contains('۰۸:۳۰'));
      expect(
        w4.textOf(tester, 'ntc-exam-proctors-$id'),
        contains('دبیر احمدی'),
      );
    },
  );

  testWidgets(
    'X195-W02 the proctor sees «مراقبت‌های امتحان من»; NEG another teacher does not',
    (tester) async {
      final src = w4.MemorySource();
      await tester.runAsync(() async {
        await seedSchool(src.engine);
        await src.engine.put('exams', 80, {
          'id': 80,
          'date': '2026-11-14',
          'kind': 'internal',
          'subject_id': 41,
          'class_id': 5,
          'title': '',
          'term': 'first',
          'start': '08:00',
          'minutes': 90,
          'proctor_ids': [10],
        }, version: 1);
      });
      await w4.boot(tester, role: 'teacher', source: src);
      await openPage(tester, 'announcements');
      expect(find.byKey(const Key('ntc-duties')), findsOneWidget);
      expect(find.byKey(const Key('ntc-duty-80')), findsOneWidget);
      expect(find.textContaining('یازدهم الف'), findsWidgets);
      await tester.runAsync(
        () => src.engine.put('exams', 80, {
          'id': 80,
          'date': '2026-11-14',
          'kind': 'internal',
          'title': 'ریاضی',
          'proctor_ids': [11],
        }, version: 2),
      );
      src.bump.value++;
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ntc-duties')), findsNothing);
    },
  );
}
