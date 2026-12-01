// Row 224 — discipline alert rules, the deterministic engine over the school's own data
// (registered تذکرهای kind=='negative' + غیبت status=='absent') inside a rolling window
// (default 30 days). Twin of client/discipline-rules.js; shared vectors:
// docs/cloud/contracts/discipline-vectors.json. The server stays the last word on writes;
// this is a pure reader used by the manager-only «نیازمند پیگیری» surface. No claim beyond
// the counts themselves; parent/student never see the internal alert text — only the fixed
// external preset message below, and only after the manager approves it in the SMS panel.
// Rules: ≥warnReminders تذکر → warn; ≥criticalReminders تذکر + ≥criticalAbsences غیبت → critical.
// A درسِ افت‌کرده (from row 223) registered in `insights` is shown alongside an alert, never
// as a standalone discipline claim.
import 'dart:convert';
import 'dart:io';

/// Defaults mirror client/discipline-rules.js DEFAULTS.
class DisciplineRules {
  final int windowDays;
  final int warnReminders;
  final int criticalReminders;
  final int criticalAbsences;
  final bool warnEnabled;
  final bool criticalEnabled;
  const DisciplineRules({
    this.windowDays = 30,
    this.warnReminders = 3,
    this.criticalReminders = 2,
    this.criticalAbsences = 2,
    this.warnEnabled = true,
    this.criticalEnabled = true,
  });

  /// Accepts the app_settings payload (or the vector `rules` object) with the same loose
  /// coercion as the JS `opts()` (bool/num/String) — values are clamped identically.
  factory DisciplineRules.fromJson(Object? json) {
    if (json is! Map) return const DisciplineRules();
    final m = json.cast<String, Object?>();
    int intOf(String k, int d) {
      final n = _num(m[k]);
      return n == null ? d : n.truncate();
    }

    bool boolOf(String k, bool d) {
      final v = m[k];
      if (v == null) return d;
      if (v is bool) return v;
      final s = '$v'.trim().toLowerCase();
      if (['false', '0', 'off', 'no'].contains(s)) return false;
      return true;
    }

    var wd = intOf('windowDays', 30);
    if (wd < 7) wd = 7;
    if (wd > 90) wd = 90;
    int atLeastOne(String k, int d) => intOf(k, d) < 1 ? 1 : intOf(k, d);
    return DisciplineRules(
      windowDays: wd,
      warnReminders: atLeastOne('warnReminders', 3),
      criticalReminders: atLeastOne('criticalReminders', 2),
      criticalAbsences: atLeastOne('criticalAbsences', 2),
      warnEnabled: boolOf('warnEnabled', true),
      criticalEnabled: boolOf('criticalEnabled', true),
    );
  }
}

/// The only message allowed outside the school — no counts, no subject names, no note text.
const String externalDisciplineMessage =
    'ولیِ محترم؛ با توجه به گزارش‌های این ماهِ فرزندتان، خواهشمند است برای هماهنگی با مدرسه تماس بگیرید.';

num? _num(Object? v) {
  if (v == null) return null;
  if (v is num) return v;
  final t = '$v'.trim();
  if (t.isEmpty) return null;
  return num.tryParse(t);
}

String _str(Object? v) => v == null ? '' : '$v';

DateTime? _parseDay(Object? v) {
  final t = _str(v);
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(t);
  if (m == null) return null;
  final d = DateTime.utc(int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
  return d;
}

DateTime _todayUtc() {
  final now = DateTime.now();
  return DateTime.utc(now.year, now.month, now.day);
}

String _isoOf(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

DateTime? _rowDay(Map<String, Object?> r) =>
    _parseDay(r['date'] ?? r['at'] ?? r['created_at']);

int _rank(String level) => level == 'critical'
    ? 0
    : level == 'warn'
    ? 1
    : 2;

/// An alert for one student. [level] is 'none' when the rules give nothing — such rows are
/// kept only by [analyzeAll]; the UI filters them out.
Map<String, Object?> analyzeDisciplineStudent(
  Map<String, Object?> input,
  Object studentId, [
  DisciplineRules rules = const DisciplineRules(),
]) {
  final sid = (_num(studentId) ?? 0).toInt();
  final now = _parseDay(input['now']) ?? _todayUtc();
  final start = now.subtract(Duration(days: rules.windowDays - 1));
  bool inWindow(Map<String, Object?> r) {
    final t = _rowDay(r);
    return t != null && !t.isBefore(start) && !t.isAfter(now);
  }

  final reminders = (input['discipline'] as List? ?? [])
      .cast<Map<dynamic, dynamic>>()
      .map((d) => d.cast<String, Object?>())
      .where(
        (d) =>
            d['deleted'] != true &&
            (_num(d['student_id']) ?? -1).toInt() == sid &&
            _str(d['kind']) == 'negative' &&
            inWindow(d),
      )
      .length;
  final absences = (input['attendance'] as List? ?? [])
      .cast<Map<dynamic, dynamic>>()
      .map((a) => a.cast<String, Object?>())
      .where(
        (a) =>
            a['deleted'] != true &&
            (_num(a['student_id']) ?? -1).toInt() == sid &&
            _str(a['status']) == 'absent' &&
            inWindow(a),
      )
      .length;

  /* پیوند با درسِ افت‌کرده (ردیف ۲۲۳): input['insights'] = { '<id>': ['ریاضی', ...] } */
  final declining = <String>[];
  final rawIns = input['insights'];
  final ins = rawIns is Map ? rawIns['$sid'] : null;
  if (ins is List) {
    for (final x in ins) {
      final n = _str(x).trim();
      if (n.isNotEmpty) declining.add(n);
    }
  }

  var level = 'none';
  if (rules.criticalEnabled &&
      reminders >= rules.criticalReminders &&
      absences >= rules.criticalAbsences) {
    level = 'critical';
  } else if (rules.warnEnabled && reminders >= rules.warnReminders) {
    level = 'warn';
  }

  final reasons = <String>[
    if (level == 'critical')
      '$reminders تذکر انضباطی و $absences غیبت در ${rules.windowDays} روز گذشته',
    if (level == 'warn')
      '$reminders تذکر انضباطی در ${rules.windowDays} روز گذشته',
    if (level != 'none')
      for (final n in declining) 'افت نمره در درس «$n» هم‌زمان ثبت شده',
  ];

  return {
    'student_id': sid,
    'level': level,
    'reminders': reminders,
    'absences': absences,
    'declining': level == 'none' ? <String>[] : declining,
    'needs_attention': level != 'none',
    'reasons': reasons,
    'external': level == 'none' ? '' : externalDisciplineMessage,
  };
}

Map<String, Object?> analyzeDisciplineAll(
  Map<String, Object?> input, [
  DisciplineRules rules = const DisciplineRules(),
]) {
  final ids = <int>{};
  void push(Object? v) {
    final n = _num(v);
    if (n == null) return;
    final d = n.toDouble();
    /* دقیقاً همان معنای JS: فقط عدد صحیح (Number.isInteger) — اعشاری‌ها نادیده گرفته می‌شوند */
    if (d.isFinite && d == d.truncateToDouble()) ids.add(d.toInt());
  }

  for (final d in (input['discipline'] as List? ?? [])) {
    push((d as Map)['student_id']);
  }
  for (final a in (input['attendance'] as List? ?? [])) {
    push((a as Map)['student_id']);
  }
  final ins = input['insights'];
  if (ins is Map) {
    for (final k in ins.keys) {
      push(k);
    }
  }

  final students = [
    for (final id in ids) analyzeDisciplineStudent(input, id, rules),
  ];
  students.sort((a, b) {
    final r = _rank(a['level'] as String) - _rank(b['level'] as String);
    if (r != 0) return r;
    final rd = (b['reminders'] as int) - (a['reminders'] as int);
    if (rd != 0) return rd;
    return (a['student_id'] as int) - (b['student_id'] as int);
  });

  final now = _parseDay(input['now']) ?? _todayUtc();
  return {
    'v': 1,
    'now': _isoOf(now),
    'window_days': rules.windowDays,
    'students': students,
  };
}

/// Loads the shared vector file (used by the twin test).
Map<String, Object?> loadDisciplineVectors(String path) =>
    jsonDecode(File(path).readAsStringSync()) as Map<String, Object?>;
