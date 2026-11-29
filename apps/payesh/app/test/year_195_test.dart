// Row 195, wave 2 — «سال تحصیلی و پیش‌ثبت‌نام» on the classes page: the REAL app shell, page,
// controller and payesh_sync YearRollover on an in-memory SQLite + durable outbox. Logic tests:
// packages/payesh_sync/test/year_rollover_195_test.dart; server: tests/year-rollover-195.js.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'nav_support.dart';
import 'school_support.dart';

Future<void> seed(MemorySchool s) async {
  await s.put('schools', 1, {'name': 'مدرسه', 'level': 'متوسطه اول'});
  await s.put('school_years', 1, {
    'title': '۱۴۰۵–۱۴۰۶',
    'active': true,
    'school_id': 1,
  });
  await s.put('users', 10, {'name': 'مدیر', 'role': 'manager'});
  await s.put('classes', 7, {
    'name': 'هفتم ۱',
    'grade': 'هفتم',
    'kind': 'class',
  });
  await s.put('classes', 8, {
    'name': 'هشتم ۱',
    'grade': 'هشتم',
    'kind': 'class',
  });
  await s.put('classes', 9, {'name': 'نهم ۱', 'grade': 'نهم', 'kind': 'class'});
  await s.put('users', 21, {'name': 'بهار', 'role': 'student', 'class_id': 7});
  await s.put('users', 22, {'name': 'آرش', 'role': 'student', 'class_id': 7});
  await s.put('users', 23, {'name': 'نیما', 'role': 'student', 'class_id': 9});
}

void main() {
  testWidgets(
    'Y195-W01 year card, pre-registration form, accept, close the year (one repeat), '
    'graduation and enrollment land in the local copy and the outbox',
    (tester) async {
      tallView(tester);
      final (_, s) = await bootSchool(tester, role: 'manager', seed: seed);
      await openPage(tester, 'classes');
      await reveal(tester, 'cls-year');
      expect(find.textContaining('سال تحصیلی ۱۴۰۵–۱۴۰۶'), findsOneWidget);
      expect(textOf(tester, 'cls-year-summary'), contains('۲ ارتقا'));
      expect(textOf(tester, 'cls-year-summary'), contains('۱ فارغ‌التحصیل'));
      expect(find.byKey(const Key('cls-prereg-none')), findsOneWidget);

      // pre-registration for next year
      await tapKey(tester, 'cls-prereg-add');
      expect(find.text('پیش‌ثبت‌نام سال ۱۴۰۶–۱۴۰۷'), findsWidgets);
      await typeKey(tester, 'pr-f-name', 'سارا نوری');
      await tapKey(tester, 'pr-f-grade');
      await tester.tap(find.text('هفتم').last);
      await settle(tester);
      await typeKey(tester, 'pr-f-phone', '0912');
      await tapKey(tester, 'pr-save');
      expect(find.byKey(const Key('pr-form-error')), findsOneWidget);
      await typeKey(tester, 'pr-f-phone', '09121112233');
      await tapKey(tester, 'pr-save');
      final preId = s.outbox
          .list()
          .where((o) => o.collection == 'users')
          .map((o) => o.id!)
          .single;
      final pre = (await tester.runAsync(() => s.engine.get('users', preId)))!;
      expect(pre.data['name'], 'سارا نوری');
      expect(pre.data['active'], isFalse);
      expect(pre.data['prereg'], '۱۴۰۶–۱۴۰۷');
      await reveal(tester, 'cls-prereg-${pre.id}');
      expect(badgeOf(tester, 'cls-prereg-status-${pre.id}'), 'در انتظار بررسی');
      await tapKey(tester, 'cls-prereg-accept-${pre.id}');
      expect(badgeOf(tester, 'cls-prereg-status-${pre.id}'), 'پذیرفته');

      // close the year: آرش repeats
      await tapKey(tester, 'cls-year-close');
      expect(find.byKey(const Key('yc-summary')), findsOneWidget);
      expect(
        (tester.widget<DropdownButton<int?>>(
          find.byKey(const Key('yc-class-7')),
        )).value,
        8,
      );
      await tapKey(tester, 'yc-grade-هفتم');
      await tapKey(tester, 'yc-out-22');
      await tester.tap(find.text('مردود — تکرار همین پایه').last);
      await settle(tester);
      expect(
        textOf(tester, 'yc-summary'),
        contains('۱ ارتقا، ۱ تکرار پایه، ۱ فارغ‌التحصیل'),
      );
      await tapKey(tester, 'yc-save');
      expect(find.byKey(const Key('yc-confirm-ok')), findsOneWidget);
      await tapKey(tester, 'yc-confirm-ok');

      Future<Map<String, Object?>> row(String c, int id) async =>
          (await tester.runAsync(() => s.engine.get(c, id)))!.data;
      final y = await row('school_years', 1);
      expect(y['title'], '۱۴۰۶–۱۴۰۷');
      expect((y['history'] as List).single, containsPair('title', '۱۴۰۵–۱۴۰۶'));
      expect((await row('users', 21))['grade'], 'هشتم');
      expect((await row('users', 21))['class_id'], 8);
      expect((await row('users', 22))['class_id'], 7);
      expect((await row('users', 22)).containsKey('grade'), isFalse);
      expect((await row('users', 23))['active'], isFalse);
      expect((await row('users', 23))['graduated'], '۱۴۰۵–۱۴۰۶');
      final sara = await row('users', pre.id);
      expect(sara['active'], isTrue);
      expect(sara['prereg'], isNull);
      final ops = s.outbox.list().map((o) => '${o.collection}/${o.id}').toSet();
      expect(
        ops,
        containsAll([
          'school_years/1',
          'users/21',
          'users/23',
          'users/${pre.id}',
        ]),
      );
      // the page reads the new year
      await reveal(tester, 'cls-year');
      expect(find.textContaining('سال تحصیلی ۱۴۰۶–۱۴۰۷'), findsOneWidget);
      expect(textOf(tester, 'cls-year-history'), contains('۱۴۰۵–۱۴۰۶'));
    },
  );

  testWidgets(
    'Y195-W02 NEG the card is the manager\'s only (a teacher has no classes page card)',
    (tester) async {
      tallView(tester);
      await bootSchool(tester, role: 'teacher', seed: seed);
      expect(find.byKey(const Key('cls-year')), findsNothing);
      expect(find.byKey(const Key('cls-year-close')), findsNothing);
    },
  );
}
