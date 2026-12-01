// Row 128, wave W9 — the weekly schedule. Widget tests drive the REAL app shell, page,
// controller and Timetable on an in-memory SQLite + durable outbox; the real server path is
// packages/payesh_sync/test/school_admin_it_test.dart W9-IT-*.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import 'nav_support.dart';
import 'school_support.dart';

// harness "today" is Thursday 2026-11-12; the slot 900 is on Saturday (0).
final satJ = JalaliDate.fromIso('2026-11-14')!.slash;
final monJ = JalaliDate.fromIso('2026-11-16')!.slash;

Future<void> seed(MemorySchool s) async {
  await s.put('schools', 1, {
    'name': 'هنرستان',
    'workdays': [0, 1, 2, 3, 4],
  });
  await s.put('lookups', 1, {'kind': 'grade', 'name': 'دهم'});
  await s.put('lookups', 2, {'kind': 'branch', 'name': 'الکترونیک'});
  await s.put('lookups', 3, {'kind': 'grade', 'name': 'هفتم'});
  await s.put('classes', 5, {
    'name': 'دهم الکترونیک',
    'grade': 'دهم',
    'branch': 'الکترونیک',
    'kind': 'class',
    'teacher_id': 10,
  });
  await s.put('classes', 6, {'name': 'کارگاه ۱', 'kind': 'room'});
  await s.put('subjects', 41, {'name': 'ریاضی', 'weekly_hours': 2});
  await s.put('subjects', 42, {'name': 'فیزیک', 'weekly_hours': 1});
  await s.put('users', 10, {
    'name': 'دبیر ریاضی',
    'role': 'teacher',
    'subject': 'ریاضی',
  });
  await s.put('users', 11, {
    'name': 'دبیر فیزیک',
    'role': 'teacher',
    'subject': 'فیزیک',
  });
  await s.put('users', 21, {'name': 'بهار', 'role': 'student', 'class_id': 5});
  await s.put('schedule', 900, {
    'class_id': 5,
    'grade': 'دهم',
    'branch': 'الکترونیک',
    'subject_id': 41,
    'teacher_id': 10,
    'weekday': 0,
    'bell_order': 1,
  });
}

Future<MemorySchool> openSchedule(
  WidgetTester tester, {
  String role = 'manager',
  MemorySchool? source,
  Future<void> Function(MemorySchool s)? extra,
}) async {
  tallView(tester);
  final (_, s) = await bootSchool(
    tester,
    role: role,
    seed: (s) async {
      await seed(s);
      if (extra != null) await extra(s);
    },
    source: source,
  );
  await openPage(tester, 'schedule');
  return s;
}

Future<void> choose(WidgetTester tester, String dropdown, String text) async {
  await tapKey(tester, dropdown);
  await tester.tap(find.text(text).last);
  await settle(tester);
}

void main() {
  testWidgets('W9-W01 manager grid: cohort, cell with subject + teacher, only work days, no clash; '
      'NEG a student sees the same week read-only', (tester) async {
    await openSchedule(tester);
    expect(find.byKey(const Key('sch-grade')), findsOneWidget);
    expect(find.byKey(const Key('sch-noclash')), findsOneWidget);
    expect(find.text('ریاضی'), findsOneWidget);
    // the grid cell (row 180: the sidebar foot also shows the signed-in name)
    expect(
      find.descendant(
        of: find.byKey(const Key('pulse-page-schedule')),
        matching: find.text('دبیر ریاضی'),
      ),
      findsOneWidget,
    );
    expect(find.text('پنج‌شنبه'), findsNothing, reason: 'not a work day');
    expect(find.byKey(const Key('sch-cell-4-4')), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await bootSchool(
      tester,
      role: 'student',
      seed: (s) async {
        await seed(s);
        await s.put('users', 10, {
          'name': 'بهار',
          'role': 'student',
          'class_id': 5,
        });
      },
    );
    await openPage(tester, 'schedule');
    expect(find.text('ریاضی'), findsOneWidget);
    expect(find.byKey(const Key('sch-workdays')), findsNothing);
    await tapKey(tester, 'sch-cell-1-1');
    expect(
      find.byKey(const Key('slot-save')),
      findsNothing,
      reason: 'read-only',
    );
  });

  testWidgets('W9-W02 teacher: own teaching, home-class view; no edit tools', (
    tester,
  ) async {
    await openSchedule(tester, role: 'teacher');
    expect(find.text('برنامهٔ هفتگی تدریس من'), findsOneWidget);
    expect(find.text('ریاضی'), findsOneWidget);
    expect(find.byKey(const Key('sch-gen')), findsNothing);
    await choose(tester, 'sch-home', 'سرپرستی: دهم الکترونیک');
    expect(find.textContaining('برنامهٔ کلاسی دهم الکترونیک'), findsOneWidget);
  });

  testWidgets(
    'W9-W03 add a slot: NEG no subject refused (form stays); teacher marked free/busy; saved offline',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-cell-1-2');
      expect(find.text('پایه و رشته: دهم · الکترونیک'), findsOneWidget);
      await tapKey(tester, 'slot-save');
      expect(textOf(tester, 'slot-form-error'), 'درس را انتخاب کنید');
      expect(s.outbox.list(), isEmpty);
      await choose(tester, 'slot-f-subject', 'فیزیک');
      await choose(tester, 'slot-f-teacher', '🟢 دبیر فیزیک');
      await choose(tester, 'slot-f-room', 'کارگاه ۱');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      expect(textOf(tester, 'sch-notice'), 'برنامه ذخیره شد');
      final op = s.outbox.list().single;
      expect(op.collection, 'schedule');
      expect(op.payload!['class_id'], 5);
      expect(op.payload!['room'], 'کارگاه ۱');
      expect(find.text('فیزیک'), findsOneWidget);
    },
  );

  testWidgets(
    'W9-W04 NEG teacher clash: another cohort at the same bell → busy mark + refused, nothing queued',
    (tester) async {
      final s = await openSchedule(tester);
      await choose(tester, 'sch-grade', 'هفتم');
      await tapKey(tester, 'sch-cell-0-1');
      await choose(tester, 'slot-f-subject', 'ریاضی');
      await choose(
        tester,
        'slot-f-teacher',
        '🔴 دبیر ریاضی — در این ساعت مشغول',
      );
      await tapKey(tester, 'slot-save');
      expect(textOf(tester, 'slot-form-error'), contains('تداخل ساعت'));
      expect(s.outbox.list(), isEmpty);
      // moving the form to a free bell clears the busy mark
      await choose(tester, 'slot-f-period', 'زنگ ۲ (درس)');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      final op = s.outbox.list().last;
      expect(op.payload!['bell_order'], 2);
      expect(s.outbox.list().map((o) => o.collection), [
        'classes',
        'schedule',
      ], reason: 'the هفتم cohort class is created');
    },
  );

  testWidgets('W9-W05 edit and delete a slot (NEG cancel keeps it)', (
    tester,
  ) async {
    final s = await openSchedule(tester);
    await tapKey(tester, 'sch-cell-0-1');
    await choose(tester, 'slot-f-subject', 'فیزیک');
    await tapKey(tester, 'slot-save');
    expect(find.text('فیزیک'), findsOneWidget);
    await tapKey(tester, 'sch-cell-0-1');
    await tapKey(tester, 'slot-delete');
    await tapKey(tester, 'slot-confirm-cancel');
    expect(s.outbox.list(), hasLength(1));
    await tapKey(tester, 'slot-delete');
    await tapKey(tester, 'slot-confirm-ok');
    expect(find.byKey(const Key('slot-save')), findsNothing);
    expect(await tester.runAsync(() => s.engine.get('schedule', 900)), isNull);
  });

  testWidgets(
    'W9-W06 substitution: NEG wrong weekday / same teacher; saved; listed; deleted from the list',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-cell-0-1');
      await typeKey(tester, 'slot-sub-date', monJ);
      await choose(tester, 'slot-sub-teacher', 'دبیر فیزیک');
      await tapKey(tester, 'slot-sub-save');
      expect(textOf(tester, 'slot-form-error'), 'تاریخ باید روز «شنبه» باشد');
      await typeKey(tester, 'slot-sub-date', 'نامعتبر');
      await tapKey(tester, 'slot-sub-save');
      expect(
        textOf(tester, 'slot-form-error'),
        'تاریخ شمسی معتبر را وارد کنید',
      );
      await typeKey(tester, 'slot-sub-date', satJ);
      await choose(tester, 'slot-sub-teacher', 'دبیر ریاضی');
      await tapKey(tester, 'slot-sub-save');
      expect(textOf(tester, 'slot-form-error'), contains('همان دبیر'));
      expect(s.outbox.list(), isEmpty);
      await choose(tester, 'slot-sub-teacher', 'دبیر فیزیک');
      await tapKey(tester, 'slot-sub-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      final op = s.outbox.list().single;
      expect(op.collection, 'substitutions');
      expect(op.payload!['date'], '2026-11-14');
      final id = op.id;
      await reveal(tester, 'sch-sub-$id');
      expect(find.textContaining('دبیر فیزیک'), findsWidgets);
      await tapKey(tester, 'sch-sub-del-$id');
      await tapKey(tester, 'sch-confirm-ok');
      expect(find.byKey(Key('sch-sub-$id')), findsNothing);
      // sub-del from the slot form removes the slot's substitution too
      await tapKey(tester, 'sch-cell-0-1');
      await typeKey(tester, 'slot-sub-date', satJ);
      await choose(tester, 'slot-sub-teacher', 'دبیر فیزیک');
      await tapKey(tester, 'slot-sub-save');
      await tapKey(tester, 'sch-cell-0-1');
      await reveal(tester, 'slot-sub-current');
      expect(textOf(tester, 'slot-sub-current'), contains('دبیر فیزیک'));
      await tapKey(tester, 'slot-sub-del');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      final subs = await tester.runAsync(() => s.engine.list('substitutions'));
      expect(subs, isEmpty);
    },
  );

  testWidgets(
    'W9-W07 clashes in the data: listed, suggestion → move; the clash is gone',
    (tester) async {
      final s = await openSchedule(
        tester,
        extra: (s) => s.put('schedule', 904, {
          'class_id': 5,
          'grade': 'دهم',
          'branch': 'الکترونیک',
          'subject_id': 42,
          'teacher_id': 10,
          'weekday': 0,
          'bell_order': 1,
        }),
      );
      expect(find.byKey(const Key('sch-clashes')), findsOneWidget);
      expect(find.textContaining('۲ تداخل'), findsOneWidget);
      await tapKey(tester, 'sch-sug-class-904');
      await tapKey(tester, 'sch-move-class-904-0-2');
      expect(textOf(tester, 'sch-notice'), 'زنگ جابه‌جا شد: شنبه زنگ ۲');
      expect(find.byKey(const Key('sch-noclash')), findsOneWidget);
      expect(s.outbox.list().single.payload!['bell_order'], 2);
    },
  );

  testWidgets(
    'W9-W08 bells: NEG empty row refused; rows removed/added; the grid shows the new bells',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-bells');
      await reveal(tester, 'bell-row-6');
      expect(find.byKey(const Key('bell-row-6')), findsOneWidget);
      await tapKey(tester, 'bell-save');
      expect(
        textOf(tester, 'bell-form-error'),
        'زمان شروع و پایان ردیف ۱ را وارد کنید',
      );
      await tester.drag(find.byType(ListView).last, const Offset(0, 3000));
      await settle(tester);
      for (var i = 0; i < 6; i++) {
        await tapKey(tester, 'bell-del-1');
      }
      await tapKey(tester, 'bell-del-0');
      expect(textOf(tester, 'bell-form-error'), 'دست‌کم یک زنگ لازم است');
      await typeKey(tester, 'bell-s-0', '۷:۳۰');
      await typeKey(tester, 'bell-e-0', '08:15');
      await tapKey(tester, 'bell-add');
      await typeKey(tester, 'bell-e-1', '09:00');
      await tapKey(tester, 'bell-save');
      expect(find.byKey(const Key('bell-save')), findsNothing);
      expect(s.outbox.list().map((o) => o.collection), [
        'bell_schedules',
        'bell_schedules',
      ]);
      expect(find.text('07:30 – 08:15'), findsOneWidget);
      expect(
        find.byKey(const Key('sch-cell-0-3')),
        findsNothing,
        reason: 'two lessons now',
      );
    },
  );

  testWidgets(
    'R166-W01 rotating shift: morning + afternoon bells, first week, this week shown above the grid',
    (tester) async {
      final s = await openSchedule(
        tester,
        extra: (s) async {
          await s.put('schools', 1, {
            'name': 'هنرستان',
            'workdays': [0, 1, 2, 3, 4],
            'shift': 'چرخشی',
          });
        },
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('sch-week-shift')),
          matching: find.text('شیفت چرخشی — این هفته: صبح'),
        ),
        findsOneWidget,
      );
      await tapKey(tester, 'sch-bells');
      expect(find.byKey(const Key('bell-rotation-help')), findsOneWidget);
      expect(find.byKey(const Key('bell-first')), findsOneWidget);
      // morning set: one lesson
      await tester.drag(find.byType(ListView).last, const Offset(0, -400));
      await settle(tester);
      for (var i = 0; i < 6; i++) {
        await tapKey(tester, 'bell-del-1');
      }
      await typeKey(tester, 'bell-s-0', '07:30');
      await typeKey(tester, 'bell-e-0', '08:15');
      // afternoon set left empty ⇒ refused, the message names the shift
      await tester.drag(find.byType(ListView).last, const Offset(0, 3000));
      await settle(tester);
      await tapKey(tester, 'bell-save');
      expect(
        textOf(tester, 'bell-form-error'),
        startsWith('زنگ‌های بعدازظهر: '),
      );
      await tester.drag(find.byType(ListView).last, const Offset(0, 3000));
      await settle(tester);
      await tester.tap(find.byKey(const Key('bell-shift-بعدازظهر')));
      await settle(tester);
      for (var i = 0; i < 6; i++) {
        await tapKey(tester, 'bell-del-1');
      }
      await typeKey(tester, 'bell-s-0', '13:30');
      await typeKey(tester, 'bell-e-0', '14:15');
      // first week = afternoon ⇒ this week is the afternoon
      await tester.drag(find.byType(ListView).last, const Offset(0, 3000));
      await settle(tester);
      await choose(tester, 'bell-first', 'بعدازظهر');
      expect(textOf(tester, 'bell-week'), contains('این هفته: بعدازظهر'));
      await tapKey(tester, 'bell-save');
      expect(find.byKey(const Key('bell-save')), findsNothing);
      final ops = s.outbox.list();
      expect(
        ops
            .where((o) => o.collection == 'bell_schedules')
            .map((o) => o.payload!['shift']),
        containsAll(['صبح', 'بعدازظهر']),
      );
      expect(ops.last.collection, 'schools');
      expect((ops.last.payload!['rotation'] as Map)['first'], 'بعدازظهر');
      expect(
        find.descendant(
          of: find.byKey(const Key('sch-week-shift')),
          matching: find.text('شیفت چرخشی — این هفته: بعدازظهر'),
        ),
        findsOneWidget,
      );
      expect(find.text('13:30 – 14:15'), findsOneWidget);
      expect(find.text('07:30 – 08:15'), findsNothing);
    },
  );

  testWidgets(
    'W9-W09 work days: NEG none refused; Thursday added → its column appears',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-workdays');
      for (var i = 0; i < 5; i++) {
        await tapKey(tester, 'wd-day-$i');
      }
      await tapKey(tester, 'wd-save');
      expect(textOf(tester, 'wd-form-error'), 'دست‌کم یک روز فعال انتخاب کنید');
      expect(s.outbox.list(), isEmpty);
      await tapKey(tester, 'wd-day-0');
      await tapKey(tester, 'wd-day-5');
      await tapKey(tester, 'wd-save');
      expect(find.text('پنج‌شنبه'), findsOneWidget);
      expect(find.text('یک‌شنبه'), findsNothing);
      expect(s.outbox.list().single.payload!['workdays'], [0, 5]);
    },
  );

  testWidgets(
    'W9-W10 generator preview → apply fills empty cells; inline teacher/room/subject '
    'from the slot form; NEG full queue refuses a multi-row delete',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-gen');
      expect(
        textOf(tester, 'gen-stats'),
        startsWith('تقاضا: ۲ زنگ · قابلِ ثبت: ۲'),
      );
      await tapKey(tester, 'gen-save');
      expect(textOf(tester, 'sch-notice'), '۲ زنگ ثبت شد');
      expect(s.outbox.list(), hasLength(2));
      // the grid's own horizontal scroll does not bring a low cell up: scroll the page
      await tester.drag(find.byType(ListView).first, const Offset(0, -300));
      await settle(tester);
      await tapKey(tester, 'sch-cell-3-4');
      await choose(tester, 'slot-f-teacher', '＋ ثبت دبیر تازه…');
      await typeKey(tester, 'slot-add-teacher-name', 'دبیر تازه');
      await tapKey(tester, 'slot-add-teacher-ok');
      await choose(tester, 'slot-f-room', '＋ افزودن محل تازه…');
      await typeKey(tester, 'slot-add-room-name', 'کارگاه برق');
      await tapKey(tester, 'slot-add-room-ok');
      await choose(tester, 'slot-f-subject', '＋ تعریف درس تازه…');
      await typeKey(tester, 'slot-add-subject-name', 'نقشه‌کشی');
      await tapKey(tester, 'slot-add-subject-ok');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      final ops = s.outbox.list().skip(2).map((o) => o.collection).toList();
      expect(ops, ['users', 'classes', 'subjects', 'schedule']);
      expect(find.text('نقشه‌کشی'), findsOneWidget);
      expect(find.text('دبیر تازه'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      final full = MemorySchool(config: const OutboxConfig(capacity: 1));
      await openSchedule(
        tester,
        source: full,
        extra: (s) => s.put('substitutions', 950, {
          'schedule_id': 900,
          'sub_teacher_id': 11,
          'date': '2026-11-14',
        }),
      );
      await tapKey(tester, 'sch-cell-0-1');
      await choose(tester, 'slot-f-subject', 'فیزیک');
      await tapKey(tester, 'slot-save'); // fills the queue (capacity 1)
      await tapKey(tester, 'sch-cell-0-1');
      await tapKey(tester, 'slot-delete');
      await tapKey(tester, 'slot-confirm-ok');
      expect(textOf(tester, 'slot-form-error'), contains('صف ارسال پر است'));
      expect(
        await tester.runAsync(() => full.engine.get('schedule', 900)),
        isNotNull,
      );
      expect(
        await tester.runAsync(() => full.engine.get('substitutions', 950)),
        isNotNull,
      );
    },
  );

  testWidgets('W9-W11 parent: one tab per child (web sched-class), each child\'s class week; '
      'NEG no edit tools', (tester) async {
    tallView(tester);
    await bootSchool(
      tester,
      role: 'parent',
      seed: (s) async {
        await seed(s);
        await s.put('classes', 7, {
          'name': 'هفتم الف',
          'grade': 'هفتم',
          'kind': 'class',
        });
        await s.put('users', 22, {
          'name': 'نیما',
          'role': 'student',
          'class_id': 7,
        });
        await s.put('schedule', 910, {
          'class_id': 7,
          'grade': 'هفتم',
          'subject_id': 42,
          'teacher_id': 11,
          'weekday': 2,
          'bell_order': 3,
        });
        await s.put('parent_links', 700, {'parent_id': 10, 'student_id': 21});
        await s.put('parent_links', 701, {'parent_id': 10, 'student_id': 22});
      },
    );
    await openPage(tester, 'schedule');
    expect(find.text('ریاضی'), findsOneWidget);
    expect(find.text('فیزیک'), findsNothing);
    await tapKey(tester, 'sch-child-22');
    expect(find.text('فیزیک'), findsOneWidget);
    expect(find.text('ریاضی'), findsNothing);
    expect(find.byKey(const Key('sch-bells')), findsNothing);
    expect(find.byKey(const Key('sch-gen')), findsNothing);
  });

  // Row 197 (Q13 / F9, F18): on a phone the bell column stays put while only the day columns
  // scroll, and arrows + the visible day range say that more days exist.
  testWidgets(
    'W9-W12 phone grid (F9/F18): fixed bell column, day arrows + range; '
    'NEG first day: no «روز قبل»; back at the start the Saturday cell is tappable',
    (tester) async {
      tester.view.physicalSize = const Size(390, 2600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await bootSchool(tester, role: 'manager', seed: seed);
      await openPage(tester, 'schedule');
      final prev = find.byKey(const Key('sch-day-prev'));
      final next = find.byKey(const Key('sch-day-next'));
      expect(prev, findsOneWidget);
      expect(next, findsOneWidget);
      expect(find.byKey(const Key('sch-bell-col')), findsOneWidget);
      expect(
        tester.widget<IconButton>(prev).onPressed,
        isNull,
        reason: 'at the first day',
      );
      expect(tester.widget<IconButton>(next).onPressed, isNotNull);
      String range() =>
          tester.widget<Text>(find.byKey(const Key('sch-day-range'))).data!;
      expect(range(), startsWith('شنبه تا '));
      expect(range(), contains('۵ روز'));
      final bell = find.descendant(
        of: find.byKey(const Key('sch-bell-col')),
        matching: find.text('زنگ ۱'),
      );
      final bellAt = tester.getTopLeft(bell);
      final sat = find.descendant(
        of: find.byKey(const Key('sch-day-scroll')),
        matching: find.text('شنبه'),
      );
      final satAt = tester.getTopLeft(sat);
      await tester.ensureVisible(next);
      await tester.tap(next);
      await tester.pumpAndSettle();
      expect(
        tester.getTopLeft(bell),
        bellAt,
        reason: 'F18: the bell column does not move',
      );
      expect(tester.getTopLeft(sat), isNot(satAt), reason: 'days scrolled');
      expect(range(), startsWith('یک‌شنبه تا '));
      expect(tester.widget<IconButton>(prev).onPressed, isNotNull);
      // drag the days back: still the same fixed bell column
      await tester.drag(
        find.byKey(const Key('sch-day-scroll')),
        const Offset(-600, 0),
      );
      await tester.pumpAndSettle();
      await tester.drag(
        find.byKey(const Key('sch-day-scroll')),
        const Offset(600, 0),
      );
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(bell), bellAt);
      // back to the first day with the arrow: the Saturday cell is tappable again
      for (
        var i = 0;
        i < 6 && tester.widget<IconButton>(prev).onPressed != null;
        i++
      ) {
        await tester.tap(prev);
        await tester.pumpAndSettle();
      }
      expect(range(), startsWith('شنبه تا '));
      expect(tester.widget<IconButton>(next).onPressed, isNotNull);
      expect(
        find.byKey(const Key('sch-cell-0-1')).hitTestable(),
        findsOneWidget,
      );
    },
  );

  // فرمت زنگ خانه: «زنگ کامل» / «تک‌زنگ» / «چرخش هفته‌ای» / «بیکار» — انتخاب در فرمِ
  // همان خانه (کنار روز/زنگ) و نمایش فرمت داخل خود جدول (همهٔ نقش‌ها).
  testWidgets(
    'W9-W14 تک‌زنگ: دو درس در یک زنگ (هر نیمه درس/دبیر/محل خودش)؛ خانه هر دو نیمه را نشان می‌دهد',
    (tester) async {
      final s = await openSchedule(tester);
      await tapKey(tester, 'sch-cell-1-1'); // یک‌شنبه زنگ ۱ (خالی)
      await choose(
        tester,
        'slot-f-format',
        'تک‌زنگ (زنگ نصف می‌شود و دو درس در آن است)',
      );
      expect(find.byKey(const Key('slot-f-split-hint')), findsOneWidget);
      expect(find.byKey(const Key('slot-f-subject')), findsNothing);
      await choose(tester, 'slot-f-h1-subject', 'فیزیک');
      await choose(tester, 'slot-f-h1-teacher', '🟢 دبیر فیزیک');
      await tapKey(tester, 'slot-save'); // NEG: نیمهٔ دوم خالی
      expect(textOf(tester, 'slot-form-error'), 'درسِ نیمهٔ دوم را انتخاب کنید');
      await choose(tester, 'slot-f-h2-subject', 'ریاضی');
      await choose(tester, 'slot-f-h2-teacher', '🟢 دبیر ریاضی');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      expect(find.text('تک‌زنگ'), findsOneWidget);
      expect(find.textContaining('نیمهٔ ۱: فیزیک'), findsOneWidget);
      expect(find.textContaining('نیمهٔ ۲: ریاضی'), findsOneWidget);
      // دو ردیف در آن خانه
      final rows = await tester.runAsync(
        () => s.engine.list('schedule', limit: 100),
      );
      final inCell = [
        for (final r in rows!)
          if (r.data['weekday'] == 1 && r.data['bell_order'] == 1) r,
      ];
      expect(
        [for (final r in inCell) r.data['part']],
        containsAll(['h1', 'h2']),
      );
    },
  );

  testWidgets(
    'W9-W15 چرخش هفته‌ای: امروز (۱۲ نوامبر ۲۰۲۶) هفتهٔ زوج ⇒ درس «هفتهٔ زوج» دیده می‌شود و هفتهٔ بعد دیگری؛ دو درس به‌تناوب ذخیره می‌شوند',
    (tester) async {
      await openSchedule(tester);
      await tapKey(tester, 'sch-cell-2-1'); // دوشنبه زنگ ۱
      await choose(
        tester,
        'slot-f-format',
        'چرخش هفته‌ای (هفته در میان بین دو درس)',
      );
      expect(find.byKey(const Key('slot-f-rotation-hint')), findsOneWidget);
      await choose(tester, 'slot-f-w0-subject', 'فیزیک');
      await choose(tester, 'slot-f-w0-teacher', '🟢 دبیر فیزیک');
      await choose(tester, 'slot-f-w1-subject', 'ریاضی');
      await choose(tester, 'slot-f-w1-teacher', '🟢 دبیر ریاضی');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      expect(find.text('🔁 چرخش هفته‌ای'), findsOneWidget);
      expect(find.textContaining('هفتهٔ بعد: ریاضی'), findsOneWidget);
      // داخل خانهٔ بازشده دوباره: فرمت و هر دو درس همان‌جا هستند
      await tapKey(tester, 'sch-cell-2-1');
      expect(find.byKey(const Key('slot-f-rotation-hint')), findsOneWidget);
      expect(
        tester
            .widget<DropdownButtonFormField<int?>>(
              find.byKey(const Key('slot-f-w1-subject')),
            )
            .initialValue,
        41,
      );
      expect(
        tester
            .widget<DropdownButtonFormField<int?>>(
              find.byKey(const Key('slot-f-w0-subject')),
            )
            .initialValue,
        42,
      );
    },
  );

  testWidgets(
    'W9-W16 بیکار: خانه «بیکار» می‌شود، درسی ثبت نمی‌شود و همهٔ نقش‌ها همان را می‌بینند',
    (tester) async {
      await openSchedule(tester);
      await tapKey(tester, 'sch-cell-4-1'); // چهارشنبه زنگ ۱
      await choose(
        tester,
        'slot-f-format',
        'بیکار (هیچ درسی در این زنگ نیست)',
      );
      expect(find.byKey(const Key('slot-f-idle-hint')), findsOneWidget);
      expect(find.byKey(const Key('slot-f-subject')), findsNothing);
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      expect(find.text('بیکار'), findsOneWidget);
    },
  );

  testWidgets(
    'W9-W17 تک‌زنگ بین‌کلاسی: دبیر در همان نیمهٔ زنگ در کلاس دیگر مشغول ⇒ رد؛ در نیمهٔ دیگر آزاد ⇒ قبول',
    (tester) async {
      final s = await openSchedule(tester);
      // دهم الکترونیک: سه‌شنبه زنگ ۱ — نیمهٔ ۱ فیزیک/دبیر فیزیک، نیمهٔ ۲ ریاضی/دبیر ریاضی
      await tapKey(tester, 'sch-cell-3-1');
      await choose(
        tester,
        'slot-f-format',
        'تک‌زنگ (زنگ نصف می‌شود و دو درس در آن است)',
      );
      await choose(tester, 'slot-f-h1-subject', 'فیزیک');
      await choose(tester, 'slot-f-h1-teacher', '🟢 دبیر فیزیک');
      await choose(tester, 'slot-f-h2-subject', 'ریاضی');
      await choose(tester, 'slot-f-h2-teacher', '🟢 دبیر ریاضی');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      // حالا پایهٔ هفتم — همان زنگ: نیمهٔ ۱ با همان دبیر ⇒ باید مشغول (🔴) شمرده شود و رد شود
      await choose(tester, 'sch-grade', 'هفتم');
      await tapKey(tester, 'sch-cell-3-1');
      await choose(
        tester,
        'slot-f-format',
        'تک‌زنگ (زنگ نصف می‌شود و دو درس در آن است)',
      );
      await tapKey(tester, 'slot-f-h1-teacher');
      expect(
        find.text('🔴 دبیر فیزیک — در این ساعت مشغول'),
        findsOneWidget,
      );
      await tester.tap(find.text('🔴 دبیر فیزیک — در این ساعت مشغول').last);
      await settle(tester);
      await choose(tester, 'slot-f-h1-subject', 'ریاضی');
      await choose(tester, 'slot-f-h2-subject', 'فیزیک');
      await choose(tester, 'slot-f-h2-teacher', '🟢 دبیر ریاضی');
      await tapKey(tester, 'slot-save');
      expect(textOf(tester, 'slot-form-error'), contains('تداخل ساعت'));
      // همان خانه، همین دبیر اما نیمهٔ دوم (اتم‌های متفاوت) ⇒ تداخل نیست
      await choose(tester, 'slot-f-h1-teacher', '🟢 دبیر ریاضی');
      await choose(tester, 'slot-f-h2-teacher', '🟢 دبیر فیزیک');
      await tapKey(tester, 'slot-save');
      expect(find.byKey(const Key('slot-save')), findsNothing);
      final rows = await tester.runAsync(() => s.engine.list('schedule', limit: 100));
      expect(
        [
          for (final r in rows!)
            if (r.data['weekday'] == 3 && r.data['bell_order'] == 1)
              '${r.data['grade']}|${r.data['part']}|${r.data['teacher_id']}',
        ],
        containsAll(['هفتم|h1|10', 'هفتم|h2|11']),
      );
    },
  );

  // Row 197 (Q13 / F10): the add-slot title follows the chosen day and bell.
  testWidgets(
    'W9-W13 add-slot title (F10) follows «روز» and «زنگ»; NEG editing keeps «ویرایش زنگ»',
    (tester) async {
      await openSchedule(tester);
      // the grid card is FlowWide now: on desktop the whole week renders stretched — no bell
      // column, no horizontal scroll, every day cell in its own column
      expect(find.byKey(const Key('sch-bell-col')), findsNothing);
      expect(find.byKey(const Key('sch-day-scroll')), findsNothing);
      for (final d in [0, 1, 2, 3, 4]) {
        expect(
          find.byKey(Key('sch-cell-$d-1')),
          findsOneWidget,
          reason: 'day $d of the week is visible without scrolling',
        );
      }
      await tapKey(tester, 'sch-cell-1-2');
      expect(find.text('افزودن درس — یک‌شنبه زنگ ۲'), findsOneWidget);
      await choose(tester, 'slot-f-day', 'سه‌شنبه');
      expect(find.text('افزودن درس — سه‌شنبه زنگ ۲'), findsOneWidget);
      expect(find.text('افزودن درس — یک‌شنبه زنگ ۲'), findsNothing);
      await choose(tester, 'slot-f-period', 'زنگ ۳ (درس)');
      expect(find.text('افزودن درس — سه‌شنبه زنگ ۳'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await openSchedule(tester);
      await tapKey(tester, 'sch-cell-0-1');
      expect(find.text('ویرایش زنگ'), findsWidgets);
      await choose(tester, 'slot-f-day', 'دوشنبه');
      expect(find.textContaining('افزودن درس'), findsNothing);
    },
  );
}
