// Row 227 — preschool level: the shared vectors (docs/cloud/contracts/school-structure-227-vectors.json)
// run against BOTH sides: this Dart test and tests/school-structure-227.js (Node).
// The preschool is class-based and always descriptive — no numeric grade, no exam, no exam schedule.
// Convention of this package: `package:test`, not flutter_test.
import 'dart:convert';
import 'dart:io';

import 'package:payesh_sync/src/classes.dart';
import 'package:payesh_sync/src/school_import.dart';
import 'package:payesh_sync/src/school_structure.dart';
import 'package:test/test.dart';

const vectors =
    '../../../../docs/cloud/contracts/school-structure-227-vectors.json';

void main() {
  final v =
      jsonDecode(File(vectors).readAsStringSync()) as Map<String, dynamic>;

  test('بردارهای مشترک ۲۲۷: gradeLevel — پیش‌دبستانی −۱/−۲، بدون برخورد با «اول»/«دوم»', () {
    for (final row in (v['gradeLevel'] as List).cast<List<dynamic>>()) {
      final got = gradeLevel(row[0] as String);
      expect(got, row[1] as int, reason: 'gradeLevel(${row[0]})');
    }
  });

  test('بردارهای مشترک ۲۲۷: levelOf — نگاشت نگارش‌های متنوع پیش‌دبستانی', () {
    for (final row in (v['levelOf'] as List).cast<List<dynamic>>()) {
      final got = levelOf(row[0] as String);
      expect(got, row[1] as String, reason: 'levelOf(${row[0]})');
    }
  });

  test('بردارهای مشترک ۲۲۷: levelOfGrade', () {
    for (final row in (v['levelOfGrade'] as List).cast<List<dynamic>>()) {
      final got = levelOfGrade(row[0] as String);
      expect(got, row[1] as String, reason: 'levelOfGrade(${row[0]})');
    }
  });

  test('بردارهای مشترک ۲۲۷: اعتبار پایه در واردسازی — پیش‌دبستانی پذیرفته، رشته رد می‌شود', () {
    for (final row in (v['importAcceptsGrade'] as List).cast<List<dynamic>>()) {
      final got = isKnownGradeLevel(gradeLevel(row[0] as String));
      expect(got, row[1] as bool, reason: 'isKnownGradeLevel(${row[0]})');
    }
  });

  test('F227-NEG: «پیش‌دبستانی اول» هرگز ۱ نیست و در mode/gradeFits کلاس‌محور می‌ماند', () {
    // بدون گارد پیش‌دبستانی، «اول» داخل نامش می‌گیرد و gradeLevel=1 می‌شد؛
    // همین آزمون با حذف گارد باید قرمز شود (کنترل منفی با جهش کد).
    expect(gradeLevel('پیش‌دبستانی اول'), isNot(1));
    expect(gradeLevel('پیش‌دبستانی اول'), isNot(2));
    const s = SchoolStructure(level: 'پیش‌دبستانی', fieldBased: false);
    expect(s.fieldBased, false, reason: 'پیش‌دبستانی همیشه کلاس‌محور است');
    expect(s.modeFa, 'کلاس‌محور');
    expect(s.grades, ['پیش‌دبستانی اول', 'پیش‌دبستانی دوم']);
    expect(s.gradeFits('پیش‌دبستانی دوم'), true);
    expect(s.gradeFits('دهم'), false);
  });

  test('F227-NEG واردسازی: importGradeCanon با فهرست پیش‌دبستانی، پایه را می‌شناسد', () {
    final canon = importGradeCanon(
      'دانش‌آموز پیش‌دبستانی دوم شعبه ۲',
      ['پیش‌دبستانی اول', 'پیش‌دبستانی دوم'],
    );
    expect(canon, 'پیش‌دبستانی دوم');
  });
}
