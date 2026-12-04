import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'nav_support.dart';
import 'school_support.dart';

/// Row 197 — «داشبورد کوییک» for the school leaders the page is meant for
/// (manager, معاون/`vice`, قائم‌مقام/`deputy`) and NOT for the rest.
Future<void> _seed(MemorySchool db) async {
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
}

void main() {
  testWidgets(
    'QLB-01 manager opens board and switches all 3 scenes with real data',
    (tester) async {
      tallView(tester);
      await bootSchool(tester, role: 'manager', seed: _seed);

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

  // QLB-02: the deputy principal (معاون) reaches the same board — the page is
  // listed for `vice` and the permission role is normalised to `manager`
  // (row 187), so the finance scene really reads the school data.
  testWidgets('QLB-02 «معاون» opens the same board', (tester) async {
    tallView(tester);
    await bootSchool(tester, role: 'vice', seed: _seed);
    await revealNav(tester, 'board');
    expect(navOf('board'), findsOneWidget);
    await openPage(tester, 'board');
    expect(find.byKey(const Key('qlb-wallet-total')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  // QLB-03 NEG: a teacher never sees the entry — the board carries the school's
  // money and administration, so it must stay out of the other roles' panel.
  testWidgets('QLB-03 NEG a teacher has no board entry', (tester) async {
    tallView(tester);
    await bootSchool(tester, role: 'teacher', seed: _seed);
    expect(navOf('board'), findsNothing);
    await revealNav(tester, 'more');
    expect(navOf('board'), findsNothing);
  });
}
