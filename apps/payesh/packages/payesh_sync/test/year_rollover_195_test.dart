// Row 195, wave 2 — the school year: promotion, graduation, closing the year, pre-registration.
// Server twin: server/year-rollover.js (tests/year-rollover-195.js); shared vectors:
// docs/cloud/contracts/year-rollover-vectors.json.
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:payesh_data/payesh_data.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

const vectors = '../../../../docs/cloud/contracts/year-rollover-vectors.json';

Future<(SqliteEngine, SqliteOutbox, SchoolRecords)> seeded({
  String level = 'متوسطه اول',
  String role = 'manager',
}) async {
  final e = SqliteEngine.inMemory();
  final ob = SqliteOutbox(e.database);
  Future<void> put(String c, int id, Map<String, Object?> d) =>
      e.put(c, id, {...d, 'id': id}, version: 1);
  await put('schools', 1, {'name': 'مدرسه', 'level': level});
  await put('school_years', 1, {
    'title': '۱۴۰۵–۱۴۰۶',
    'active': true,
    'school_id': 1,
  });
  await put('classes', 10, {'name': 'هفتم ۱', 'grade': 'هفتم'});
  await put('classes', 11, {'name': 'هفتم ۲', 'grade': 'هفتم'});
  await put('classes', 20, {'name': 'هشتم ۱', 'grade': 'هشتم'});
  await put('classes', 21, {'name': 'هشتم ۲', 'grade': 'هشتم'});
  await put('classes', 30, {'name': 'نهم ۱', 'grade': 'نهم'});
  await put('users', 1, {'name': 'مدیر', 'role': 'manager'});
  await put('users', 101, {
    'name': 'سارا',
    'role': 'student',
    'class_id': 10,
    'active': true,
  });
  await put('users', 102, {
    'name': 'مینا',
    'role': 'student',
    'class_id': 11,
    'active': true,
  });
  await put('users', 103, {
    'name': 'نرگس',
    'role': 'student',
    'class_id': 30,
    'active': true,
  });
  await put('users', 104, {
    'name': 'لیلا',
    'role': 'student',
    'class_id': 20,
    'active': true,
  });
  await put('users', 105, {'name': 'بی‌پایه', 'role': 'student'});
  await put('users', 106, {
    'name': 'قدیمی',
    'role': 'student',
    'class_id': 10,
    'active': false,
  });
  final db = SchoolRecords(
    engine: e,
    outbox: ob,
    role: role,
    uid: 1,
    random: Random(7),
  );
  return (e, ob, db);
}

void main() {
  test('Y195-01 shared vectors = server/year-rollover.js', () {
    final v =
        jsonDecode(File(vectors).readAsStringSync()) as Map<String, Object?>;
    for (final x in (v['next_grade'] as List).cast<Map<String, Object?>>()) {
      expect(
        nextGradeStep(x['grade'], level: '${x['level']}').toJson(),
        x['want'],
        reason: '$x',
      );
    }
    for (final x in (v['next_year'] as List).cast<List<Object?>>()) {
      expect(nextYearTitle(x[0]), x[1], reason: '$x');
    }
    for (final x in (v['prereg'] as List).cast<Map<String, Object?>>()) {
      expect(
        preregIssue((x['row'] as Map).cast<String, Object?>()),
        x['issue'],
        reason: '$x',
      );
    }
  });

  test('Y195-02 plan: defaults by grade, class mapping by section', () async {
    final (_, _, db) = await seeded();
    final p = await YearRollover(db).plan();
    expect(p.title, '۱۴۰۵–۱۴۰۶');
    expect(p.nextTitle, '۱۴۰۶–۱۴۰۷');
    // the inactive student is not in the plan
    expect(
      p.students.map((s) => s.id),
      unorderedEquals([101, 102, 103, 104, 105]),
    );
    final by = {for (final s in p.students) s.id: s};
    expect(by[101]!.defaultOutcome, YearOutcome.promote);
    expect(by[101]!.step.next, 'هشتم');
    expect(by[103]!.defaultOutcome, YearOutcome.graduate);
    expect(by[103]!.choices, isNot(contains(YearOutcome.promote)));
    expect(by[105]!.step.isUnknown, isTrue);
    expect(by[105]!.defaultOutcome, YearOutcome.repeat);
    expect(p.unknownGrades, 1);
    final cls = {for (final c in p.classes) c.id: c};
    expect(cls[10]!.target, 20, reason: 'هفتم ۱ ⇒ هشتم ۱');
    expect(cls[11]!.target, 21, reason: 'هفتم ۲ ⇒ هشتم ۲');
    expect(cls[20]!.target, 30, reason: 'the only ninth class');
    expect(cls.containsKey(30), isFalse, reason: 'ninth graduates');
    expect(p.count(YearOutcome.promote), 3);
    expect(p.count(YearOutcome.graduate), 1);
  });

  test('Y195-03 close: new title + history, promote with class, repeat, graduate, leave', () async {
    final (e, ob, db) = await seeded();
    final yr = YearRollover(db);
    final p = await yr.plan();
    final r = await yr.close(
      p,
      outcomes: {102: YearOutcome.repeat, 104: YearOutcome.leave},
      classTargets: {10: null},
      at: DateTime.utc(2027, 9, 23),
    );
    expect(r.promoted, 1);
    expect(r.repeated, 2, reason: 'مینا + the student without a grade');
    expect(r.graduated, 1);
    expect(r.left, 1);
    expect(r.needClass, 1, reason: 'class 10 mapped to none');
    final y = (await e.get('school_years', 1))!.data;
    expect(y['title'], '۱۴۰۶–۱۴۰۷');
    expect(y['active'], isTrue);
    final h = (y['history'] as List).single as Map;
    expect(h['title'], '۱۴۰۵–۱۴۰۶');
    expect(h['promoted'], 1);
    expect(h['graduated'], 1);
    final sara = (await e.get('users', 101))!.data;
    expect(sara['grade'], 'هشتم');
    expect(sara['class_id'], isNull);
    expect('${sara['followup_reason']}', contains('کلاس پایهٔ هشتم'));
    final mina = (await e.get('users', 102))!.data;
    expect(mina['class_id'], 11);
    expect(mina.containsKey('grade'), isFalse, reason: 'repeat untouched');
    final narges = (await e.get('users', 103))!.data;
    expect(narges['active'], isFalse);
    expect(narges['graduated'], '۱۴۰۵–۱۴۰۶');
    expect(narges['class_id'], isNull);
    expect(narges['grade'], 'نهم');
    final leila = (await e.get('users', 104))!.data;
    expect(leila['active'], isFalse);
    expect(leila['left_year'], '۱۴۰۵–۱۴۰۶');
    // one queued op per changed row + the year row, all for the server to check
    final ops = ob.list();
    expect(ops.where((o) => o.collection == 'school_years'), hasLength(1));
    expect(ops.where((o) => o.collection == 'users'), hasLength(3));
    // the plan is stale now: closing it again is refused
    await expectLater(
      yr.close(p),
      throwsA(isA<RecordFailure>().having((f) => f.code, 'code', 'stale')),
    );
    final p2 = await yr.plan();
    expect(p2.title, '۱۴۰۶–۱۴۰۷');
    expect(p2.history.single['title'], '۱۴۰۵–۱۴۰۶');
  });

  test(
    'Y195-04 promoted student with the default mapping keeps a class',
    () async {
      final (e, _, db) = await seeded();
      final yr = YearRollover(db);
      await yr.close(await yr.plan(), at: DateTime.utc(2027, 9, 23));
      expect((await e.get('users', 101))!.data['class_id'], 20);
      expect((await e.get('users', 102))!.data['class_id'], 21);
      expect((await e.get('users', 104))!.data['class_id'], 30);
      expect((await e.get('users', 101))!.data['followup_reason'], isNull);
    },
  );

  test(
    'Y195-05 pre-registration: add, validate, list, accept, enroll on close',
    () async {
      final (e, _, db) = await seeded();
      final yr = YearRollover(db);
      final w = await yr.savePrereg(
        year: '۱۴۰۶–۱۴۰۷',
        name: 'آوا کریمی',
        grade: 'هفتم',
        nationalId: '۰۰۱۲۳۴۵۶۷۸',
        parentName: 'علی',
        parentPhone: '09121234567',
      );
      final row = (await e.get('users', w.id!))!.data;
      expect(row['active'], isFalse);
      expect(row['prereg'], '۱۴۰۶–۱۴۰۷');
      expect(row['prereg_status'], 'pending');
      expect(row['national_id'], '0012345678');
      expect(preregIssue(row), isNull);
      // never a user on the users page, never in a class
      final dir = UserDirectory(db);
      expect((await dir.list()).map((u) => u.id), isNot(contains(w.id)));
      await expectLater(
        yr.savePrereg(
          year: '۱۴۰۶–۱۴۰۷',
          name: 'تکراری',
          grade: 'هفتم',
          nationalId: '0012345678',
        ),
        throwsA(
          isA<RecordFailure>().having((f) => f.code, 'code', 'duplicate'),
        ),
      );
      await expectLater(
        yr.savePrereg(year: '۱۴۰۶–۱۴۰۷', name: 'بی‌پایه', grade: ''),
        throwsA(isA<RecordFailure>()),
      );
      await expectLater(
        yr.savePrereg(
          year: '۱۴۰۶–۱۴۰۷',
          name: 'x',
          grade: 'هفتم',
          parentPhone: '0912',
        ),
        throwsA(isA<RecordFailure>()),
      );
      final rej = await yr.savePrereg(
        year: '۱۴۰۶–۱۴۰۷',
        name: 'رد',
        grade: 'هشتم',
      );
      final pen = await yr.savePrereg(
        year: '۱۴۰۶–۱۴۰۷',
        name: 'منتظر',
        grade: 'هشتم',
      );
      await yr.setPreregStatus(w.id!, PreregStatus.accepted);
      await yr.setPreregStatus(rej.id!, PreregStatus.rejected);
      final p = await yr.plan();
      expect(p.preregs, hasLength(3));
      expect(p.preregsOf(PreregStatus.accepted), 1);
      expect(p.students.map((s) => s.id), isNot(contains(w.id)));
      final r = await yr.close(p, at: DateTime.utc(2027, 9, 23));
      expect(r.enrolled, 1);
      final ava = (await e.get('users', w.id!))!.data;
      expect(ava['active'], isTrue);
      expect(ava['prereg'], isNull);
      expect(ava['enrolled_year'], '۱۴۰۶–۱۴۰۷');
      expect('${ava['followup_reason']}', contains('کلاس پایهٔ هفتم'));
      expect(await e.get('users', rej.id!), isNull, reason: 'rejected removed');
      expect(isPrereg((await e.get('users', pen.id!))!.data), isTrue);
      // a pending one accepted after the close is enrolled right away
      final m = await yr.setPreregStatus(pen.id!, PreregStatus.accepted);
      expect(m.messageFa, contains('ثبت‌نام شد'));
      expect((await e.get('users', pen.id!))!.data['active'], isTrue);
    },
  );

  test('Y195-06 field school: the field is kept, a group of the same branch is the target', () async {
    final e = SqliteEngine.inMemory();
    final ob = SqliteOutbox(e.database);
    Future<void> put(String c, int id, Map<String, Object?> d) =>
        e.put(c, id, {...d, 'id': id}, version: 1);
    await put('schools', 1, {'level': 'متوسطه دوم'});
    await put('school_years', 1, {'title': '۱۴۰۵–۱۴۰۶', 'active': true});
    await put('classes', 1, {
      'name': 'دهم ریاضی',
      'grade': 'دهم',
      'branch': 'ریاضی فیزیک',
    });
    await put('classes', 2, {
      'name': 'یازدهم ریاضی',
      'grade': 'یازدهم',
      'branch': 'ریاضی فیزیک',
    });
    await put('classes', 3, {
      'name': 'یازدهم تجربی',
      'grade': 'یازدهم',
      'branch': 'علوم تجربی',
    });
    await put('users', 7, {'name': 'رضا', 'role': 'student', 'class_id': 1});
    await put('users', 8, {
      'name': 'امید',
      'role': 'student',
      'grade': 'دوازدهم',
      'field': 'علوم تجربی',
    });
    final db = SchoolRecords(
      engine: e,
      outbox: ob,
      role: 'manager',
      uid: 1,
      random: Random(1),
    );
    final yr = YearRollover(db);
    final p = await yr.plan();
    expect(p.fieldBased, isTrue);
    final cls = {for (final c in p.classes) c.id: c};
    expect(cls[1]!.target, 2, reason: 'same branch, not یازدهم تجربی');
    expect(cls[1]!.choices.map((c) => c.$1), [2]);
    expect(cls[2]!.target, isNull, reason: 'no twelfth group yet');
    final r = await yr.close(p, at: DateTime.utc(2027, 9, 23));
    expect(r.needClass, 0);
    final reza = (await e.get('users', 7))!.data;
    expect(reza['grade'], 'یازدهم');
    expect(reza['class_id'], 2);
    expect(reza['field'], 'ریاضی فیزیک');
    expect((await e.get('users', 8))!.data['graduated'], '۱۴۰۵–۱۴۰۶');
  });

  test('Y195-07 manager only; a bad new title is refused', () async {
    final (_, _, t) = await seeded(role: 'teacher');
    await expectLater(YearRollover(t).plan(), throwsA(isA<RecordFailure>()));
    final (_, _, db) = await seeded();
    final yr = YearRollover(db);
    final p = await yr.plan();
    await expectLater(
      yr.close(p, nextTitle: 'سال تازه'),
      throwsA(isA<RecordFailure>().having((f) => f.code, 'code', 'bad_year')),
    );
    await expectLater(
      yr.close(p, nextTitle: '۱۴۰۴–۱۴۰۵'),
      throwsA(isA<RecordFailure>().having((f) => f.code, 'code', 'bad_year')),
    );
  });
}
