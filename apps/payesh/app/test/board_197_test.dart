import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'nav_support.dart';
import 'school_support.dart';

void main() {
  testWidgets(
    'QLB-01 manager opens board and switches all 3 scenes with real data',
    (tester) async {
      tallView(tester);
      await bootSchool(
        tester,
        role: 'manager',
        seed: (db) async {
          await db.put('contributions', 1, {
            'amount': 2500000,
            'kind': 'voluntary',
            'date': '2026-11-12',
            'note': 'کمک به آزمایشگاه',
          });
          await db.put('schedule', 1, {
            'class_id': 1,
            'weekday': 0,
            'bell': 1,
            'subject': 'ریاضی',
          });
        },
      );

      await revealNav(tester, 'board');
      await openPage(tester, 'board');

      // صحنهٔ مالی
      expect(find.byKey(const Key('qlb-wallet-total')), findsOneWidget);

      // تغییر حالت → برنامه و تقویم
      await tester.tap(find.byKey(const Key('qlb-switch-mode')));
      await settle(tester);
      expect(find.byKey(const Key('qlb-week-card')), findsOneWidget);
      expect(find.byKey(const Key('qlb-cal-today-cell')), findsOneWidget);

      final beforeTitle =
          (tester.widget(find.byKey(const Key('qlb-cal-title'))) as Text).data;
      await tester.tap(find.byKey(const Key('qlb-cal-next')));
      await settle(tester);
      final afterTitle =
          (tester.widget(find.byKey(const Key('qlb-cal-title'))) as Text).data;
      expect(afterTitle, isNot(equals(beforeTitle)));

      // تغییر حالت → مدیریت
      await tester.tap(find.byKey(const Key('qlb-switch-mode')));
      await settle(tester);
      expect(find.byKey(const Key('qlb-admin-appts')), findsOneWidget);
      expect(find.byKey(const Key('qlb-admin-filter')), findsOneWidget);
    },
  );
}
