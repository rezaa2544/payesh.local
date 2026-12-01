/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۲۳ — بینش‌های تحصیلی (خواهر Dart: apps/payesh/packages/payesh_sync/lib/src/insights.dart)
   ───────────────────────────────────────────────────────────────────
   موتور خالص و قطعی روی دادهٔ خودِ مدرسه (نمره‌های تأییدشده و حضور):
     • ضعف درسی موضوعی   — میانگین یک درس زیر «آستانه» با دست‌کم N نمره
     • روند نزولی        — نیمهٔ دومِ نمره‌های یک درس از نیمهٔ اول به‌اندازهٔ «افت» کمتر
     • غیبت بالا         — درصد غیبت از آستانه (با دست‌کم N جلسه ثبتی)
     • نیاز آموزشی متنی  — پیشنهاد کوتاه بر پایهٔ همین سه سیگنال (هیچ ادعای فراتر از داده)
   هیچ توصیهٔ فراتر از داده تولید نمی‌شود (نه تشخیص، نه استناد به منابع بیرونی).
   خروجی برای نقش‌های دانش‌آموز/ولی/دبیر/مدیر یکسان است؛ نمایش نقش‌محور با لایهٔ رابط است.
   قرارداد مشترک: docs/cloud/contracts/insights-vectors.json (بردار مشترک JS/Dart).
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var EXCLUDED_KINDS = { descriptive: true, module: true };
  var DEFAULTS = {
    minGrades: 2,          /* دست‌کم نمره برای «ضعیف» */
    minTrendGrades: 4,     /* دست‌کم نمره برای سنجش روند (نیمه‌ها ۲+۲) */
    weakBelow: 12,         /* میانگین زیر این = ضعف */
    trendDrop: 1.5,        /* افت نیمهٔ دوم از نیمهٔ اول (نمره از ۲۰) */
    absenceHighPct: 0.25,  /* غیبت ≥ ۲۵٪ از جلسه‌ها */
    absenceMinSessions: 8, /* دست‌کم جلسه برای سنجش غیبت */
  };

  function num(v) {
    if (v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
  function str(v) { return v == null ? '' : String(v); }
  function scoreOf(g) {
    if (!g || EXCLUDED_KINDS[str(g.kind)]) return null;
    var n = num(g.score);
    return n;
  }
  function approvedGrades(grades) {
    return (grades || []).filter(function (g) {
      return g && !g.deleted && str(g.status || 'approved') === 'approved' && scoreOf(g) != null;
    });
  }
  function atOf(g) {
    var t = str(g.at || g.created_at || g.date || '');
    var id = num(g.id);
    return { t: t, id: id == null ? 0 : id };
  }
  function byChronological(a, b) {
    var A = atOf(a), B = atOf(b);
    if (A.t && B.t && A.t !== B.t) return A.t < B.t ? -1 : 1;
    if (A.t !== B.t) return A.t ? -1 : 1;
    return A.id - B.id;
  }
  function avg(rows) {
    if (!rows.length) return null;
    var s = 0;
    for (var i = 0; i < rows.length; i++) s += scoreOf(rows[i]);
    return s / rows.length;
  }
  function subjectName(subjects, id) {
    for (var i = 0; i < (subjects || []).length; i++) {
      if (Number(subjects[i].id) === Number(id)) return str(subjects[i].name || '') || ('درس ' + id);
    }
    return 'درس ' + id;
  }
  function opts(o) {
    o = o || {};
    var out = {};
    for (var k in DEFAULTS) {
      var v = num(o[k]);
      out[k] = v == null ? DEFAULTS[k] : v;
    }
    return out;
  }

  /* گزارش یک دانش‌آموز */
  function analyzeStudent(input, studentId, o) {
    var O = opts(o);
    var sid = Number(studentId);
    var g = approvedGrades(input.grades).filter(function (x) { return Number(x.student_id) === sid; });
    var subjects = input.subjects || [];

    var bySubject = new Map();
    for (var i = 0; i < g.length; i++) {
      var k = Number(g[i].subject_id);
      if (!bySubject.has(k)) bySubject.set(k, []);
      bySubject.get(k).push(g[i]);
    }

    var weak = [], declining = [];
    bySubject.forEach(function (rows, subjId) {
      rows.sort(byChronological);
      var mean = avg(rows);
      if (mean != null && rows.length >= O.minGrades && mean < O.weakBelow) {
        weak.push({ subject_id: subjId, name: subjectName(subjects, subjId), avg: round2(mean), count: rows.length });
      }
      var n = rows.length;
      if (n >= O.minTrendGrades) {
        var half = Math.floor(n / 2);
        var first = avg(rows.slice(0, half));
        var second = avg(rows.slice(n - half));
        if (first != null && second != null && first - second >= O.trendDrop) {
          declining.push({ subject_id: subjId, name: subjectName(subjects, subjId), first_avg: round2(first), last_avg: round2(second), drop: round2(first - second) });
        }
      }
    });
    /* ترتیب پایدار برای خروجی (آزمون‌های برداری حساس‌اند) */
    weak.sort(function (a, b) { return a.avg - b.avg || a.subject_id - b.subject_id; });
    declining.sort(function (a, b) { return b.drop - a.drop || a.subject_id - b.subject_id; });

    var sessions = (input.attendance || []).filter(function (a) { return a && !a.deleted && Number(a.student_id) === sid; });
    var absent = sessions.filter(function (a) { return str(a.status) === 'absent'; }).length;
    var pct = sessions.length ? absent / sessions.length : 0;
    var highAbsence = sessions.length >= O.absenceMinSessions && pct >= O.absenceHighPct;

    var overall = avg(g);
    var reasons = [];
    for (var w = 0; w < weak.length; w++) reasons.push('نیاز آموزشی بیشتر در درس «' + weak[w].name + '» (میانگین ' + round2(weak[w].avg) + ')');
    for (var d = 0; d < declining.length; d++) reasons.push('روند نمره‌ها در درس «' + declining[d].name + '» رو به کاهش است (از ' + declining[d].first_avg + ' به ' + declining[d].last_avg + ')');
    if (highAbsence) reasons.push('غیبت بالا: ' + Math.round(pct * 100) + '٪ از ' + sessions.length + ' جلسه');

    return {
      student_id: sid,
      avg: overall == null ? null : round2(overall),
      grade_count: g.length,
      weak: weak,
      declining: declining,
      attendance: { sessions: sessions.length, absent: absent, pct: round2(pct) },
      high_absence: !!highAbsence,
      needs_attention: weak.length > 0 || declining.length > 0 || highAbsence,
      reasons: reasons,
    };
  }

  /* همهٔ دانش‌آموزانی که در نمره یا حضورشان داده هست */
  function analyzeAll(input, o) {
    input = input || {};
    var ids = [];
    var seen = new Set();
    var push = function (id) { var n = Number(id); if (Number.isInteger(n) && !seen.has(n)) { seen.add(n); ids.push(n); } };
    (input.grades || []).forEach(function (g) { push(g && g.student_id); });
    (input.attendance || []).forEach(function (a) { push(a && a.student_id); });
    ids.sort(function (a, b) { return a - b; });
    return {
      v: 1,
      students: ids.map(function (id) { return analyzeStudent(input, id, o); }),
    };
  }

  var api = { DEFAULTS: DEFAULTS, analyzeStudent: analyzeStudent, analyzeAll: analyzeAll };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayeshInsights = api;
})();
