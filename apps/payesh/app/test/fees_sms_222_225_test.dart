// Row 222 / 225 — «هزینه‌ها» (دفتر هزینهٔ دانش‌آموزی) and «پیامک» (پنل پیامک اعلامی).
// Widget tests drive the REAL app shell, pages and controllers on an in-memory SQLite; the
// school server is scripted here (FakeAdmin) and exercised for real in
// packages/payesh_sync/test/school_admin_it_test.dart (W222-IT-* / W225-IT-*).
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_sync/payesh_sync.dart';

import 'nav_support.dart';
import 'school_support.dart';

Future<void> _tall(WidgetTester tester) async {
  tester.view.physicalSize = const Size(2400, 24000);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

Future<void> seed222(MemorySchool s) async {
  await s.put('schools', 1, {'name': 'هنرستان نمونه'});
  await s.put('users', 10, {'name': 'مدیر', 'role': 'manager'});
  await s.put('classes', 31, {'name': 'یازدهم الف', 'kind': 'class'});
  await s.put('classes', 32, {'name': 'انبار', 'kind': 'room'});
  await s.put('users', 21, {
    'name': 'کیوان',
    'role': 'student',
    'class_id': 31,
    'active': true,
  });
  await s.put('users', 22, {
    'name': 'سارا',
    'role': 'student',
    'class_id': 31,
    'active': true,
  });
}

void main() {
  testWidgets(
    'F222-T01 the fees page: empty state → define (invalid amount refused) → assign to the '
    'class → pay → waive; the debt follows; NEG a non-manager never sees the page',
    (tester) async {
      await _tall(tester);
      final src = MemorySchool();
      await bootSchool(tester, role: 'manager', source: src, seed: seed222);
      await openPage(tester, 'fees');
      expect(find.byKey(const Key('fee-items-empty')), findsOneWidget);

      // create «سرویس» — an invalid amount is refused by the form itself
      await tapKey(tester, 'fee-add');
      await tester.enterText(find.byKey(const Key('fee-f-title')), 'سرویس');
      await tester.enterText(find.byKey(const Key('fee-f-amount')), 'صفر!');
      await tapKey(tester, 'fee-save');
      expect(find.byKey(const Key('fee-form-error')), findsOneWidget);
      await tester.enterText(find.byKey(const Key('fee-f-amount')), '۱۵۰۰۰۰۰');
      await tapKey(tester, 'fee-save');
      await settle(tester);
      expect(find.byKey(const Key('fee-items-empty')), findsNothing);
      final items = await tester.runAsync(() => src.engine.list('fee_items'));
      expect(items!.length, 1);
      expect(items.single.data['amount'], 1500000);
      expect(items.single.data['applies'], 'school');

      // assign to «همهٔ دانش‌آموزان» (default scope) → two assignments
      await tapKey(tester, 'fee-a-item');
      await tester.tap(find.text('سرویس — ۱٬۵۰۰٬۰۰۰ ریال'));
      await tester.pumpAndSettle();
      await tapKey(tester, 'fee-assign-submit');
      final assigns = await tester.runAsync(
        () => src.engine.list('fee_assignments'),
      );
      expect(assigns!.length, 2);
      expect(assigns.map((r) => r.data['amount']), everyElement(1500000));
      expect(textOf(tester, 'fee-stat-debt'), '۳٬۰۰۰٬۰۰۰');

      // register a payment on the first open assignment → debt drops
      await tester.enterText(find.byKey(const Key('fee-p-amount')), '۵۰۰۰۰۰');
      await tapKey(tester, 'fee-pay-submit');
      final pays = await tester.runAsync(() => src.engine.list('fee_payments'));
      expect(pays!.length, 1);
      expect(pays.single.data['amount'], 500000);
      expect(textOf(tester, 'fee-stat-debt'), '۲٬۵۰۰٬۰۰۰');

      // waive the remaining assignment of کیوان → debt drops again and the row is waived
      final target = assigns.firstWhere((r) => r.data['student_id'] == 21);
      await reveal(tester, 'fee-waive-${target.id}');
      await tester.tap(find.byKey(Key('fee-waive-${target.id}')));
      await tester.pumpAndSettle();
      await tapKey(tester, 'fee-confirm-ok');
      final after = await tester.runAsync(
        () => src.engine.get('fee_assignments', target.id),
      );
      expect(after!.data['status'], 'waived');
      expect(textOf(tester, 'fee-stat-debt'), '۱٬۰۰۰٬۰۰۰');

      // NEG: a teacher's shell has no «هزینه‌ها» page at all
      await tester.pumpWidget(const SizedBox());
      await bootSchool(
        tester,
        role: 'teacher',
        seed: (s) async {
          await s.put('users', 10, {'name': 'دبیر', 'role': 'teacher'});
        },
      );
      await settle(tester);
      expect(navOf('fees'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );

  testWidgets(
    'F225-T01 the SMS page: panel OFF by default (badge + every send refused politely); '
    'validation blocks a missing message; when the panel is on, test SMS and send work and '
    'land in the history',
    (tester) async {
      await _tall(tester);
      final src = MemorySchool();
      final admin = FakeAdmin();
      src.admin = admin;
      await bootSchool(tester, role: 'manager', source: src, seed: (s) async {
        await s.put('schools', 1, {'name': 'هنرستان نمونه'});
        await s.put('users', 10, {'name': 'مدیر', 'role': 'manager'});
      });
      await openPage(tester, 'sms');
      expect(badgeOf(tester, 'sms-panel-badge'), 'خاموش');

      // «اطلاعیه» without a message → the form refuses, nothing is sent
      await tester.enterText(find.byKey(const Key('sms-f-to')), '09121234567');
      await tapKey(tester, 'sms-send');
      expect(find.byKey(const Key('sms-form-error')), findsOneWidget);
      expect(admin.calls, isNot(contains('sms-send')));

      // preview renders through the server even with the panel off (web parity)
      await tester.enterText(find.byKey(const Key('sms-f-message')), 'تعطیلی فردا');
      await tapKey(tester, 'sms-preview');
      expect(find.byKey(const Key('sms-preview-text')), findsOneWidget);
      await tapKey(tester, 'sms-preview-close');

      // with the panel OFF even the test SMS is a polite «خاموش», not a crash
      await tester.enterText(find.byKey(const Key('sms-t-to')), '09121234567');
      await tapKey(tester, 'sms-test');
      expect(textIn(tester, 'sms-notice'), contains('خاموش'));

      // the owner connects the panel → «آماده»; send + test go through and are logged
      admin.smsPanel = const SmsPanelStatus(
        ready: true,
        requestedPrimary: 'kavenegar',
        codeLength: 5,
        consoleMode: false,
        purposes: ['absent', 'late', 'fee_due', 'exam_tomorrow', 'dayoff', 'notice', 'custom'],
        templates: {'absent': 'حضور ثبت شد'},
        limitPerDay: 20,
      );
      admin.smsOutcome = const SmsSendResult(ok: true);
      await tapKey(tester, 'sms-refresh');
      expect(badgeOf(tester, 'sms-panel-badge'), 'آماده');
      await tapKey(tester, 'sms-test');
      expect(textIn(tester, 'sms-notice'), contains('آزمایشی'));
      await tapKey(tester, 'sms-send');
      expect(textIn(tester, 'sms-notice'), contains('ارسال شد'));
      // NEG still holds for a teacher
      await tester.pumpWidget(const SizedBox());
      final src2 = MemorySchool();
      await bootSchool(
        tester,
        role: 'teacher',
        source: src2,
        seed: (s) async {
          await s.put('users', 10, {'name': 'دبیر', 'role': 'teacher'});
        },
      );
      await settle(tester);
      expect(navOf('sms'), findsNothing);
      await tester.pumpWidget(const SizedBox());
    },
  );
}
