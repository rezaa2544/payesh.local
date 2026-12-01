// Row 223 — academic insights, the deterministic engine over the school's own data (approved
// grades + attendance). Twin of client/insights.js; shared vectors:
// docs/cloud/contracts/insights-vectors.json. The server stays the last word on writes; this is
// a pure reader used by the parent/teacher/counselor/manager surfaces. No claim beyond the data:
// no diagnosis, no external sources — only: weak subject, declining trend, high absence, and a
// short "needs more teaching support" note.
import 'dart:convert';
import 'dart:io';

/// Defaults mirror client/insights.js DEFAULTS.
class InsightRules {
  final int minGrades;
  final int minTrendGrades;
  final double weakBelow;
  final double trendDrop;
  final double absenceHighPct;
  final int absenceMinSessions;
  const InsightRules({
    this.minGrades = 2,
    this.minTrendGrades = 4,
    this.weakBelow = 12,
    this.trendDrop = 1.5,
    this.absenceHighPct = 0.25,
    this.absenceMinSessions = 8,
  });
}

const excludedGradeKinds = ['descriptive', 'module'];

num? _num(Object? v) {
  if (v == null) return null;
  if (v is num) return v;
  final t = '$v'.trim();
  if (t.isEmpty) return null;
  return num.tryParse(t);
}

num _round2(num x) {
  final r = (x * 100).roundToDouble() / 100;
  if (r == r.truncateToDouble()) return r.truncate();
  return r;
}

String _str(Object? v) => v == null ? '' : '$v';

num? scoreOf(Map<String, Object?>? g) {
  if (g == null) return null;
  if (g['deleted'] == true) return null;
  final status = _str(g['status']);
  if (status.isNotEmpty && status != 'approved') return null;
  if (excludedGradeKinds.contains(_str(g['kind']))) return null;
  return _num(g['score']);
}

double? _avgNums(List<num> xs) =>
    xs.isEmpty ? null : xs.reduce((a, b) => a + b) / xs.length;

List<Map<String, Object?>> approvedGrades(List<Map<String, Object?>> rows) =>
    rows.where((g) => scoreOf(g) != null).toList(growable: false);

String _atOf(Map<String, Object?> g) =>
    _str(g['at'] ?? g['created_at'] ?? g['date'] ?? '');

double? _idOf(Map<String, Object?> g) => _num(g['id'])?.toDouble();

int _byChronological(Map<String, Object?> a, Map<String, Object?> b) {
  final at = _atOf(a), bt = _atOf(b);
  if (at.isNotEmpty && bt.isNotEmpty && at != bt) return at.compareTo(bt);
  if (at != bt) return at.isNotEmpty ? -1 : 1;
  return ((_idOf(a) ?? 0) - (_idOf(b) ?? 0)).sign.toInt();
}

String subjectName(List<Map<String, Object?>> subjects, Object? id) {
  for (final s in subjects) {
    if (_num(s['id']) == _num(id)) {
      final n = _str(s['name']).trim();
      return n.isEmpty ? 'درس $id' : n;
    }
  }
  return 'درس $id';
}

Map<String, Object?> analyzeStudent(
  Map<String, Object?> input,
  Object studentId, [
  InsightRules rules = const InsightRules(),
]) {
  final sid = (_num(studentId) ?? 0).toInt();
  final grades = approvedGrades(
    (input['grades'] as List? ?? [])
        .cast<Map<dynamic, dynamic>>()
        .map((g) => g.cast<String, Object?>())
        .toList(),
  );
  final subjects = (input['subjects'] as List? ?? [])
      .cast<Map<dynamic, dynamic>>()
      .map((s) => s.cast<String, Object?>())
      .toList();
  final mine = grades
      .where((g) => (_num(g['student_id']) ?? -1).toInt() == sid)
      .toList();

  final bySubject = <int, List<Map<String, Object?>>>{};
  for (final g in mine) {
    final k = (_num(g['subject_id']) ?? 0).toInt();
    (bySubject[k] ??= []).add(g);
  }

  final weak = <Map<String, Object?>>[];
  final declining = <Map<String, Object?>>[];
  bySubject.forEach((subjId, rows) {
    rows.sort(_byChronological);
    final scores = rows.map((r) => scoreOf(r)!).toList();
    final mean = _avgNums(scores);
    if (mean != null &&
        scores.length >= rules.minGrades &&
        mean < rules.weakBelow) {
      weak.add({
        'subject_id': subjId,
        'name': subjectName(subjects, subjId),
        'avg': _round2(mean),
        'count': scores.length,
      });
    }
    final n = scores.length;
    if (n >= rules.minTrendGrades) {
      final half = n ~/ 2;
      final first = _avgNums(scores.sublist(0, half))!;
      final second = _avgNums(scores.sublist(n - half))!;
      if (first - second >= rules.trendDrop) {
        declining.add({
          'subject_id': subjId,
          'name': subjectName(subjects, subjId),
          'first_avg': _round2(first),
          'last_avg': _round2(second),
          'drop': _round2(first - second),
        });
      }
    }
  });
  weak.sort((a, b) {
    final c = (a['avg'] as num).compareTo(b['avg'] as num);
    return c != 0
        ? c
        : (a['subject_id'] as int).compareTo(b['subject_id'] as int);
  });
  declining.sort((a, b) {
    final c = (b['drop'] as num).compareTo(a['drop'] as num);
    return c != 0
        ? c
        : (a['subject_id'] as int).compareTo(b['subject_id'] as int);
  });

  final sessions = (input['attendance'] as List? ?? [])
      .cast<Map<dynamic, dynamic>>()
      .map((a) => a.cast<String, Object?>())
      .where(
        (a) =>
            (_num(a['student_id']) ?? -1).toInt() == sid &&
            a['deleted'] != true,
      )
      .toList();
  final absent = sessions.where((a) => _str(a['status']) == 'absent').length;
  final pct = sessions.isEmpty ? 0.0 : absent / sessions.length;
  final highAbsence =
      sessions.length >= rules.absenceMinSessions &&
      pct >= rules.absenceHighPct;

  final overall = _avgNums(mine.map((g) => scoreOf(g)!).toList());
  final reasons = <String>[
    for (final w in weak)
      'نیاز آموزشی بیشتر در درس «${w['name']}» (میانگین ${w['avg']})',
    for (final d in declining)
      'روند نمره‌ها در درس «${d['name']}» رو به کاهش است (از ${d['first_avg']} به ${d['last_avg']})',
    if (highAbsence)
      'غیبت بالا: ${(pct * 100).round()}٪ از ${sessions.length} جلسه',
  ];

  return {
    'student_id': sid,
    'avg': overall == null ? null : _round2(overall),
    'grade_count': mine.length,
    'weak': weak,
    'declining': declining,
    'attendance': {
      'sessions': sessions.length,
      'absent': absent,
      'pct': _round2(pct),
    },
    'high_absence': highAbsence,
    'needs_attention': weak.isNotEmpty || declining.isNotEmpty || highAbsence,
    'reasons': reasons,
  };
}

Map<String, Object?> analyzeAll(
  Map<String, Object?> input, [
  InsightRules rules = const InsightRules(),
]) {
  final ids = <int>{};
  for (final g in (input['grades'] as List? ?? [])) {
    final n = _num((g as Map)['student_id']);
    if (n != null) ids.add(n.toInt());
  }
  for (final a in (input['attendance'] as List? ?? [])) {
    final n = _num((a as Map)['student_id']);
    if (n != null) ids.add(n.toInt());
  }
  final sorted = ids.toList()..sort();
  return {
    'v': 1,
    'students': [for (final id in sorted) analyzeStudent(input, id, rules)],
  };
}

/// Loads the shared vector file (used by the twin test).
Map<String, Object?> loadInsightVectors(String path) =>
    jsonDecode(File(path).readAsStringSync()) as Map<String, Object?>;
