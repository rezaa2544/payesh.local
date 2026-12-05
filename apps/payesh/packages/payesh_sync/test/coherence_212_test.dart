// Row 212 — one truth for one person/one group across every page.
//
// The school app reads the same local database from every section, but three things used to
// disagree when the manager edited a student, a parent or a field group:
//   * a field school places a student by پایه + رشته (no «کلاس»): attendance listed it,
//     the marks sheet, the class report card and the teacher's «دانش‌آموزان» did not;
//   * a parent's name/mobile are also stored in the child's `father_*` / `mother_*` boxes:
//     editing the parent account left the child page showing the old name until someone
//     re-saved the student;
//   * every page printed `name` while the users table printed [fullName] (name + last name).
// Reported by the owner as «هیچ‌کدام از دیتاها با هم هماهنگ نیستند».
import 'dart:math';

import 'package:payesh_data/payesh_data.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

final now = DateTime.utc(2026, 11, 12, 9);
const day = '2026-11-12';

Future<(SqliteEngine, SqliteOutbox)> seeded() async {
  final e = SqliteEngine.inMemory();
  final ob = SqliteOutbox(e.database);
  Future<void> put(String c, int id, Map<String, Object?> d) =>
      e.put(c, id, {...d, 'id': id}, version: 1);
  await put('schools', 1, {'name': 'هنرستان', 'level': 'متوسطه دوم'});
  await put('subjects', 41, {'name': 'ریاضی'});
  await put('users', 1, {'name': 'مدیر', 'role': 'manager'});
  // دهم نقشه‌کشی — a field group: its students are named by پایه + رشته, not by a «کلاس».
  await put('classes', 70, {
    'name': 'دهم نقشه‌کشی',
    'grade': 'دهم',
    'branch': 'نقشه‌کشی',
    'mode': 'field',
  });
  await put('users', 10, {'name': 'دبیر', 'role': 'teacher'});
  await put('schedule', 900, {
    'teacher_id': 10,
    'class_id': 70,
    'subject_id': 41,
    'bell': 1,
  });
  await put('users', 50, {
    'name': 'آرتین',
    'last_name': 'رحمانی',
    'role': 'student',
    'grade': 'دهم',
    'field': 'نقشه‌کشی',
    'father_name': 'رضا رحمانی',
    'father_phone': '09120000040',
  });
  await put('users', 51, {
    'name': 'سارا',
    'role': 'student',
    'grade': 'دهم',
    'field': 'نقشه‌کشی',
  });
  await put('users', 40, {
    'name': 'رضا رحمانی',
    'role': 'parent',
    'phone': '09120000040',
    'relation': 'پدر',
  });
  await put('parent_links', 700, {
    'parent_id': 40,
    'student_id': 50,
    'relation': 'پدر',
  });
  await put('grades', 5, {
    'class_id': 70,
    'student_id': 50,
    'subject_id': 41,
    'score': 17,
    'status': 'approved',
    'term': 'نوبت اول',
  });
  await put('attendance', 6, {
    'class_id': 70,
    'student_id': 51,
    'date': day,
    'status': 'present',
  });
  return (e, ob);
}

SchoolRecords db(SqliteEngine e, SqliteOutbox ob, {String role = 'manager'}) =>
    SchoolRecords(
      engine: e,
      outbox: ob,
      role: role,
      uid: role == 'teacher' ? 10 : 1,
      now: () => now,
      random: Random(3),
    );

void main() {
  test(
    'C212-01 the marks sheet and the report card list the field group its attendance '
    'records — same students, before and after a class-less school',
    () async {
      final (e, ob) = await seeded();
      final records = db(e, ob);

      final attendance = await AttendanceBook(
        engine: e,
        outbox: ob,
        role: 'manager',
        uid: 1,
      ).roster(70, day);
      expect(attendance.map((r) => r.studentId), [50, 51]);

      final sheet = await GradeBook(
        engine: e,
        outbox: ob,
        role: 'manager',
        uid: 1,
      ).sheet(classId: 70, subjectId: 41, term: GradeTerm.first);
      expect(
        sheet.map((r) => r.studentId),
        [50, 51],
        reason: 'the field group students take marks in the group they attend',
      );
      expect(sheet.firstWhere((r) => r.studentId == 50).score, 17);

      final card = await SchoolReports(records).card(70);
      expect(card.rows.map((r) => r.studentId), [50, 51]);
      expect(card.rows.first.name, 'آرتین رحمانی');
    },
  );

  test('C212-02 the teacher sees the field group in «دانش‌آموزان» too (it was in the '
      'attendance sheet only)', () async {
    final (e, ob) = await seeded();
    final dir = UserDirectory(db(e, ob, role: 'teacher'));
    final rows = await dir.students();
    expect(rows.map((r) => r.user.id), [50, 51]);
    expect(rows.map((r) => r.user.name), ['آرتین رحمانی', 'سارا']);
  });

  test('C212-03 editing the parent account updates the child\'s father name/mobile at once '
      '(user-edit and the full profile)', () async {
    final (e, ob) = await seeded();
    final dir = UserDirectory(db(e, ob));
    await dir.edit(40, name: 'رضا محمدی', phone: '09120000099', active: true);
    var kid = (await e.get('users', 50))!.data;
    expect(kid['father_name'], 'رضا محمدی');
    expect(kid['father_phone'], '09120000099');

    await dir.saveFull(40, {'name': 'رضا کریمی', 'phone': '09120000077'});
    kid = (await e.get('users', 50))!.data;
    expect(kid['father_name'], 'رضا کریمی');
    expect(kid['father_phone'], '09120000077');
  });

  test('C212-04 editing the student\'s parent fields still updates the parent account '
      '(the other direction keeps working)', () async {
    final (e, ob) = await seeded();
    final dir = UserDirectory(db(e, ob));
    await dir.saveFull(50, {
      'father_name': 'حسن رحمانی',
      'father_phone': '09120000123',
    });
    final parent = (await e.get('users', 40))!.data;
    expect(parent['name'], 'حسن رحمانی');
    expect(parent['phone'], '09120000123');
  });

  test('C212-05 one full name everywhere: the roster, the marks sheet and the family card '
      'print name + last name like the users table', () async {
    final (e, ob) = await seeded();
    final records = db(e, ob);
    final names = {
      (await AttendanceBook(
        engine: e,
        outbox: ob,
        role: 'manager',
        uid: 1,
      ).roster(70, day)).firstWhere((r) => r.studentId == 50).name,
      (await GradeBook(engine: e, outbox: ob, role: 'manager', uid: 1).sheet(
        classId: 70,
        subjectId: 41,
        term: GradeTerm.first,
      )).firstWhere((r) => r.studentId == 50).name,
      (await SchoolReports(records).card(70)).rows
          .firstWhere((r) => r.studentId == 50)
          .name,
      (await UserDirectory(records).list(query: 'آرتین')).single.name,
    };
    expect(names, {'آرتین رحمانی'});
  });
}
