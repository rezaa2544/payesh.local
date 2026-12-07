// Row 212 — a write on one page is visible on every other page at once.
//
// The native pages all read the same encrypted local database, but only a finished sync pull
// told them so: editing a student in «کاربران» left «حضور و غیاب» (and the class page, the
// marks sheet, the reports) showing the old name/class/roster until the next pull — the owner's
// report «هیچ‌کدام از دیتاها با هم هماهنگ نیستند». `SchoolSource.queued()` (a local write just
// happened) now also fires `changed`, so every open page re-reads.
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_app/src/attendance/attendance_controller.dart';
import 'package:payesh_app/src/school/school_source.dart';
import 'package:payesh_app/src/users/users_controller.dart';
import 'package:payesh_sync/payesh_sync.dart';

import 'school_support.dart';

/// The production wiring in one object: `GatewayAttendanceSource` implements [SchoolSource] and
/// [AttendanceSource] over the same local database, so this harness does the same.
final class Wiring implements SchoolSource, AttendanceSource {
  Wiring(this.school);
  final MemorySchool school;

  @override
  Future<SchoolRecords?> recordsFor({required String role, required int uid}) =>
      school.recordsFor(role: role, uid: uid);

  @override
  Future<AttendanceBook?> bookFor({
    required String role,
    required int uid,
  }) async => AttendanceBook(
    engine: school.engine,
    outbox: school.outbox,
    role: role,
    uid: uid,
  );

  @override
  void queued() => school.queued();

  @override
  Listenable get changed => school.changed;

  @override
  AccountsApi? get accounts => school.accounts;

  @override
  ServerAdminApi? get admin => school.admin;
}

/// Lets the reload started by the notification finish (it is asynchronous by design).
Future<void> settleControllers() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
}

void main() {
  test('C212-06 editing a user in «کاربران» updates the open attendance roster without a sync', () async {
    final src = Wiring(MemorySchool());
    final school = src.school;
    await school.put('classes', 5, {'name': 'دهم الف', 'grade': 'دهم'});
    await school.put('users', 21, {
      'name': 'آرتین',
      'role': 'student',
      'class_id': 5,
      'grade': 'دهم',
    });

    final users = UsersController(source: src, role: 'manager', uid: 1);
    final attendance = AttendanceController(
      source: src,
      role: 'manager',
      uid: 1,
      now: () => today,
    );
    addTearDown(users.dispose);
    addTearDown(attendance.dispose);

    await users.load();
    await attendance.load();
    await attendance.openClass(attendance.classes.single);
    expect(attendance.roster.single.name, 'آرتین');

    await users.update(
      users.users.single.id,
      const UserDraft(name: 'آرتین رحمانی', role: 'student', classId: 5),
    );
    expect(school.nudges, greaterThan(0), reason: 'the write was queued');
    await settleControllers();

    expect(
      attendance.roster.single.name,
      'آرتین رحمانی',
      reason: 'the attendance sheet reads the same row again — no sync needed',
    );
    expect(attendance.roster.single.studentId, users.users.single.id);
  });

  test(
    'C212-07 moving a student to another class shows up in both sheets',
    () async {
      final src = Wiring(MemorySchool());
      final school = src.school;
      await school.put('classes', 5, {'name': 'دهم الف', 'grade': 'دهم'});
      await school.put('classes', 6, {'name': 'دهم ب', 'grade': 'دهم'});
      await school.put('users', 21, {
        'name': 'آرتین',
        'role': 'student',
        'class_id': 5,
        'grade': 'دهم',
      });

      final users = UsersController(source: src, role: 'manager', uid: 1);
      final attendance = AttendanceController(
        source: src,
        role: 'manager',
        uid: 1,
        now: () => today,
      );
      addTearDown(users.dispose);
      addTearDown(attendance.dispose);

      await users.load();
      await attendance.load();
      final first = attendance.classes.firstWhere((c) => c.id == 5);
      await attendance.openClass(first);
      expect(attendance.roster.map((r) => r.studentId), [21]);

      await users.update(
        users.users.single.id,
        const UserDraft(name: 'آرتین', role: 'student', classId: 6),
      );
      await settleControllers();

      expect(
        attendance.classes.firstWhere((c) => c.id == 5).students,
        0,
        reason: 'the class list counts the same roster as the sheet',
      );
      expect(
        attendance.classes.firstWhere((c) => c.id == 6).students,
        1,
        reason: 'the new class counts the student at once',
      );
    },
  );
}
