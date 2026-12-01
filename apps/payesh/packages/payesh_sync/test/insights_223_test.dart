// Row 223 — academic insights: the shared vectors (docs/cloud/contracts/insights-vectors.json)
// must produce the exact same report in Dart as in client/insights.js (tests/insights-223.js).
import 'dart:convert';
import 'dart:io';

import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

const vectors = '../../../../docs/cloud/contracts/insights-vectors.json';

Map<String, Object?> caseInput(Map<String, Object?> x) =>
    (x['input']! as Map<dynamic, dynamic>).cast<String, Object?>();

void main() {
  test('I223-01 shared vectors = client/insights.js', () {
    final v =
        jsonDecode(File(vectors).readAsStringSync()) as Map<String, Object?>;
    for (final x in (v['cases']! as List).cast<Map<dynamic, dynamic>>()) {
      final c = x.cast<String, Object?>();
      final got = analyzeAll(caseInput(c));
      expect(got, c['expect'], reason: '${c['name']}');
    }
  });

  test(
    'I223-02 thresholds: minGrades, weakBelow, trendDrop, absenceMinSessions',
    () {
      List<Map<String, Object?>> g(double a, double b, {int subject = 1}) => [
        {
          'id': 1,
          'student_id': 1,
          'subject_id': subject,
          'score': a,
          'status': 'approved',
          'at': '2026-01-01',
        },
        {
          'id': 2,
          'student_id': 1,
          'subject_id': subject,
          'score': b,
          'status': 'approved',
          'at': '2026-02-01',
        },
      ];
      /* one grade only ⇒ not weak yet (minGrades=2) */
      final oneGrade = g(5, 5).sublist(0, 1);
      final one = analyzeAll({
        'grades': oneGrade,
        'subjects': [],
        'attendance': [],
      });
      expect(
        ((one['students'] as List).first as Map<String, Object?>)['weak'],
        isEmpty,
      );
      /* two 11s ⇒ weak; weakBelow=10 ⇒ not weak */
      final two = analyzeAll({
        'grades': g(11, 11),
        'subjects': [],
        'attendance': [],
      });
      expect(
        ((two['students'] as List).first as Map<String, Object?>)['weak'],
        hasLength(1),
      );
      final relaxed = analyzeAll({
        'grades': g(11, 11),
        'subjects': [],
        'attendance': [],
      }, const InsightRules(weakBelow: 10));
      expect(
        ((relaxed['students'] as List).first as Map<String, Object?>)['weak'],
        isEmpty,
      );
      /* only 10 sessions and 30% absence ⇒ high absence */
      final att = [
        for (var i = 0; i < 10; i++)
          {
            'student_id': 1,
            'status': i < 3 ? 'absent' : 'present',
            'date': '2026-11-${(i + 1).toString().padLeft(2, '0')}',
          },
      ];
      final high = analyzeAll({
        'grades': [],
        'subjects': [],
        'attendance': att,
      });
      expect(
        ((high['students'] as List).first
            as Map<String, Object?>)['high_absence'],
        isTrue,
      );
      final strict = analyzeAll({
        'grades': [],
        'subjects': [],
        'attendance': att,
      }, const InsightRules(absenceMinSessions: 12));
      expect(
        ((strict['students'] as List).first
            as Map<String, Object?>)['high_absence'],
        isFalse,
      );
    },
  );

  test('I223-03 non-qualifying grade kinds are ignored', () {
    final rows = [
      {
        'id': 1,
        'student_id': 1,
        'subject_id': 1,
        'score': 5,
        'status': 'approved',
        'kind': 'module',
        'at': '2026-01-01',
      },
      {
        'id': 2,
        'student_id': 1,
        'subject_id': 1,
        'score': 5,
        'status': 'approved',
        'kind': 'descriptive',
        'at': '2026-02-01',
      },
      {
        'id': 3,
        'student_id': 1,
        'subject_id': 1,
        'status': 'approved',
        'absent': 'unexcused',
        'at': '2026-03-01',
      },
      {
        'id': 4,
        'student_id': 1,
        'subject_id': 1,
        'score': 18,
        'status': 'approved',
        'at': '2026-04-01',
      },
    ];
    final r = analyzeAll({'grades': rows, 'subjects': [], 'attendance': []});
    final s = (r['students'] as List).first as Map<String, Object?>;
    expect(s['grade_count'], 1);
    expect(s['avg'], 18);
    expect(s['weak'], isEmpty);
  });
}
