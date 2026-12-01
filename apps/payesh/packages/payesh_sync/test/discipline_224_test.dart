// Row 224 — discipline alert rules: the shared vectors (docs/cloud/contracts/discipline-vectors.json)
// must produce the exact same report in Dart as in client/discipline-rules.js (tests/discipline-224.js).
import 'dart:convert';
import 'dart:io';

import 'package:payesh_sync/payesh_sync.dart';
import 'package:test/test.dart';

const vectors = '../../../../docs/cloud/contracts/discipline-vectors.json';

Map<String, Object?> caseInput(Map<String, Object?> x) =>
    (x['input']! as Map<dynamic, dynamic>).cast<String, Object?>();

DisciplineRules caseRules(Map<String, Object?> x) =>
    DisciplineRules.fromJson(x['rules']);

void main() {
  test('D224-01 shared vectors = client/discipline-rules.js', () {
    final v =
        jsonDecode(File(vectors).readAsStringSync()) as Map<String, Object?>;
    for (final x in (v['cases']! as List).cast<Map<dynamic, dynamic>>()) {
      final c = x.cast<String, Object?>();
      final got = analyzeDisciplineAll(caseInput(c), caseRules(c));
      expect(got, c['expect'], reason: '${c['name']}');
    }
  });

  test(
    'D224-02 rule toggles: warn and critical can be switched off separately',
    () {
      final input = <String, Object?>{
        'now': '2026-12-01',
        'discipline': [
          for (var i = 0; i < 5; i++)
            {'student_id': 1, 'kind': 'negative', 'date': '2026-11-0${i + 3}'},
        ],
        'attendance': [
          for (var i = 0; i < 4; i++)
            {'student_id': 1, 'status': 'absent', 'date': '2026-11-1${i + 1}'},
        ],
      };
      final allOff = analyzeDisciplineAll(
        input,
        const DisciplineRules(warnEnabled: false, criticalEnabled: false),
      );
      expect(
        ((allOff['students'] as List).first as Map<String, Object?>)['level'],
        'none',
      );
      final noCritical = analyzeDisciplineAll(
        input,
        const DisciplineRules(warnReminders: 2, criticalEnabled: false),
      );
      expect(
        ((noCritical['students'] as List).first
            as Map<String, Object?>)['level'],
        'warn',
      );
    },
  );

  test('D224-03 external message is present only when flagged and carries no internals', () {
    final flagged = analyzeDisciplineAll({
      'now': '2026-12-01',
      'discipline': [
        {'student_id': 1, 'kind': 'negative', 'date': '2026-11-05'},
        {'student_id': 1, 'kind': 'negative', 'date': '2026-11-12'},
        {'student_id': 1, 'kind': 'negative', 'date': '2026-11-20'},
      ],
      'attendance': [],
    });
    final ext =
        ((flagged['students'] as List).first
                as Map<String, Object?>)['external']
            as String;
    expect(ext, externalDisciplineMessage);
    expect(ext.contains('تذکر'), isFalse);
    expect(ext.contains('غیبت'), isFalse);
    final quiet = analyzeDisciplineAll({
      'now': '2026-12-01',
      'discipline': [
        {'student_id': 2, 'kind': 'negative', 'date': '2026-11-05'},
      ],
      'attendance': [],
    });
    expect(
      ((quiet['students'] as List).first as Map<String, Object?>)['external'],
      '',
    );
  });

  test(
    'D224-04 declining subject (row 223) appears only alongside an alert',
    () {
      final report = analyzeDisciplineAll({
        'now': '2026-12-01',
        'discipline': [
          {'student_id': 1, 'kind': 'negative', 'date': '2026-11-05'},
        ],
        'attendance': [],
        'insights': {
          '1': ['ریاضی'],
        },
      });
      final s = (report['students'] as List).first as Map<String, Object?>;
      expect(s['level'], 'none');
      expect(s['declining'], isEmpty);
      expect(s['reasons'], isEmpty);
    },
  );
}
