// Row 224 — «پیام به ولی» from the automatic discipline alert: the manager taps the button and
// the «پیامک» panel opens pre-filled with the outside-school preset message (no counts, no
// internals) and the mobile of the student's first parent. Nothing is sent by the tap itself.
// Widget test drives the REAL app shell, the follow-up page, the alert engine and the SMS panel
// on in-memory SQLite; display-name anchor W224-T01.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_sync/payesh_sync.dart' show externalDisciplineMessage;

import 'nav_support.dart';
import 'school_support.dart';

void main() {
  testWidgets(
    'W224-T01 «پیام به ولی» — از هشدار انضباطی پنل پیامک با متنِ بیرونیِ بی‌جزئیات باز می‌شود',
    (tester) async {
      tallView(tester);
      final now = DateTime.now();
      String iso(int daysAgo) {
        final d = DateTime(now.year, now.month, now.day - daysAgo);
        final m = d.month.toString().padLeft(2, '0');
        final day = d.day.toString().padLeft(2, '0');
        return '${d.year}-$m-$day';
      }

      final (_, s) = await bootSchool(
        tester,
        role: 'manager',
        seed: (s) async {
          await s.put('schools', 1, {'name': 'هنرستان'});
          await s.put('lookups', 1, {'kind': 'grade', 'name': 'دهم'});
          await s.put('users', 10, {'name': 'مدیر', 'role': 'manager'});
          await s.put('users', 21, {
            'name': 'هشداردار',
            'role': 'student',
            'phone': '09120000021',
          });
          await s.put('users', 31, {
            'name': 'پدر هشداردار',
            'role': 'parent',
            'phone': '09121234567',
          });
          await s.put('parent_links', 41, {
            'parent_id': 31,
            'student_id': 21,
          });
          for (var i = 0; i < 3; i++) {
            await s.put('discipline', 51 + i, {
              'student_id': 21,
              'kind': 'negative',
              'date': iso(2 + 3 * i),
            });
          }
        },
      );
      await openPage(tester, 'followup');

      // the discipline card shows «پیام به ولی» for the alerted student
      await reveal(tester, 'fu-alert-sms-21');
      expect(find.byKey(const Key('fu-alert-sms-21')), findsOneWidget);

      // tapping it only OPENS the SMS panel — nothing is queued, nothing is sent
      await tester.tap(find.byKey(const Key('fu-alert-sms-21')));
      await settle(tester);
      expect(s.outbox.list(), isEmpty);

      expect(find.byKey(const Key('sms-send')), findsOneWidget);
      final message =
          tester.widget<TextField>(find.byKey(const Key('sms-f-message')));
      expect(message.controller!.text, externalDisciplineMessage);
      final to = tester.widget<TextField>(find.byKey(const Key('sms-f-to')));
      expect(to.controller!.text, '09121234567');
      final student =
          tester.widget<TextField>(find.byKey(const Key('sms-f-student')));
      expect(student.controller!.text, 'هشداردار');
      // NEG: the internal alert text (counts/reminder notes) must not leak into the
      // outbound message — the external preset carries no details
      expect(message.controller!.text, isNot(contains('تذکر')));
      expect(message.controller!.text, isNot(contains('غیبت')));
    },
  );
}
