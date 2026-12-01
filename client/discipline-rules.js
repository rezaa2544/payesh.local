/* ═══════════════════════════════════════════════════════════════════
   ردیف ۲۲۴ — قواعد هشدار انضباطی خودکار (خواهر Dart: apps/payesh/packages/payesh_sync/lib/src/discipline_rules.dart)
   ───────────────────────────────────────────────────────────────────
   موتور خالص و قطعی روی دادهٔ خودِ مدرسه (تذکرهای ثبت‌شده و حضور/غیبت) در پنجرهٔ ۳۰ روزه:
     • ≥۳ تذکر در ۳۰ روز               → warn     (آستانه‌ها قابل خاموش/تغییر در تنظیمات)
     • ≥۲ تذکر + ≥۲ غیبت در ۳۰ روز     → critical (مقدم بر warn)
     • پیوند با درسِ افت‌کرده          — افت نمره‌ای که موتور ردیف ۲۲۳ یافته هم‌زمان دیده می‌شود
   هیچ ادعایی فراتر از همین شمارش‌ها نیست؛ متن داخلی فقط برای نقش‌های درونیِ مدرسه است
   و ولی/دانش‌آموز هرگز آن را نمی‌بینند (فقط «پیام هشدار بیرونی» — با تأیید مدیر از پنل پیامک).
   قرارداد مشترک JS/Dart: docs/cloud/contracts/discipline-vectors.json (آزمون parity).
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var DEFAULTS = {
    windowDays: 30,       /* پنجرهٔ زمانی به روز (۷ تا ۹۰) */
    warnReminders: 3,     /* ≥ این تعداد تذکر در پنجره → warn */
    criticalReminders: 2, /* همراه با غیبت کافی → critical */
    criticalAbsences: 2,  /* ≥ این تعداد غیبت در پنجره → critical (با تذکر کافی) */
    warnEnabled: true,
    criticalEnabled: true,
  };

  /* متنِ تنها پیامِ مجاز برای بیرون (ولی) — بدون شماره، نام درس یا متن تذکرهای داخلی */
  var EXTERNAL_MESSAGE = 'ولیِ محترم؛ با توجه به گزارش‌های این ماهِ فرزندتان، خواهشمند است برای هماهنگی با مدرسه تماس بگیرید.';

  function str(v) { return v == null ? '' : String(v); }
  function num(v) {
    if (v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function boolOf(v) {
    if (typeof v === 'boolean') return v;
    var s = str(v).trim().toLowerCase();
    return !(s === 'false' || s === '0' || s === 'off' || s === 'no');
  }
  function intOf(v, dflt) {
    var n = num(v);
    return n == null ? dflt : Math.trunc(n);
  }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  /* تنظیمات — ورودی می‌تواند رشته/عدد/بولین باشد (از app_settings می‌آید) */
  function opts(o) {
    o = o || {};
    return {
      windowDays: clamp(intOf(o.windowDays, DEFAULTS.windowDays), 7, 90),
      warnReminders: Math.max(1, intOf(o.warnReminders, DEFAULTS.warnReminders)),
      criticalReminders: Math.max(1, intOf(o.criticalReminders, DEFAULTS.criticalReminders)),
      criticalAbsences: Math.max(1, intOf(o.criticalAbsences, DEFAULTS.criticalAbsences)),
      warnEnabled: o.warnEnabled == null ? DEFAULTS.warnEnabled : boolOf(o.warnEnabled),
      criticalEnabled: o.criticalEnabled == null ? DEFAULTS.criticalEnabled : boolOf(o.criticalEnabled),
    };
  }

  function parseDay(s) {
    var t = str(s).slice(0, 10);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if (!m) return null;
    var d = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return isFinite(d) ? d : null;
  }
  function todayUTC() {
    var d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function isoOf(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function rowDay(r) { return parseDay(r && (r.date || r.at || r.created_at)); }

  function rank(level) { return level === 'critical' ? 0 : level === 'warn' ? 1 : 2; }

  /* گزارش یک دانش‌آموز — `now` از input.now (ISO) گرفته می‌شود تا آزمون برداری قطعی باشد */
  function analyzeStudent(input, studentId, o) {
    var O = opts(o);
    var sid = Number(studentId);
    var now = input && input.now ? parseDay(input.now) : null;
    if (now == null) now = todayUTC();
    var start = now - (O.windowDays - 1) * 86400000;
    var inWindow = function (r) { var t = rowDay(r); return t != null && t >= start && t <= now; };

    var reminders = (input.discipline || []).filter(function (d) {
      return d && !d.deleted && Number(d.student_id) === sid && str(d.kind) === 'negative' && inWindow(d);
    }).length;
    var absences = (input.attendance || []).filter(function (a) {
      return a && !a.deleted && Number(a.student_id) === sid && str(a.status) === 'absent' && inWindow(a);
    }).length;

    /* پیوند با درسِ افت‌کرده: ورودی.insights = { "<student_id>": ["ریاضی", ...] } */
    var declining = [];
    var ins = input.insights ? input.insights[String(sid)] : null;
    if (Array.isArray(ins)) {
      for (var i = 0; i < ins.length; i++) { var n = str(ins[i]).trim(); if (n) declining.push(n); }
    }

    var level = 'none';
    if (O.criticalEnabled && reminders >= O.criticalReminders && absences >= O.criticalAbsences) level = 'critical';
    else if (O.warnEnabled && reminders >= O.warnReminders) level = 'warn';

    var reasons = [];
    if (level === 'critical') reasons.push(reminders + ' تذکر انضباطی و ' + absences + ' غیبت در ' + O.windowDays + ' روز گذشته');
    else if (level === 'warn') reasons.push(reminders + ' تذکر انضباطی در ' + O.windowDays + ' روز گذشته');
    if (level !== 'none') {
      for (var j = 0; j < declining.length; j++) reasons.push('افت نمره در درس «' + declining[j] + '» هم‌زمان ثبت شده');
    }

    return {
      student_id: sid,
      level: level,
      reminders: reminders,
      absences: absences,
      declining: level === 'none' ? [] : declining,
      needs_attention: level !== 'none',
      reasons: reasons,
      external: level === 'none' ? '' : EXTERNAL_MESSAGE,
    };
  }

  /* همهٔ دانش‌آموزانی که در تذکر/حضور/بینش ردی دارند — بحرانی‌ها اول */
  function analyzeAll(input, o) {
    input = input || {};
    var ids = [];
    var seen = new Set();
    var push = function (id) {
      var n = Number(id);
      if (Number.isInteger(n) && !seen.has(n)) { seen.add(n); ids.push(n); }
    };
    (input.discipline || []).forEach(function (d) { push(d && d.student_id); });
    (input.attendance || []).forEach(function (a) { push(a && a.student_id); });
    if (input.insights) Object.keys(input.insights).forEach(push);

    var students = ids.map(function (id) { return analyzeStudent(input, id, o); });
    students.sort(function (a, b) {
      var r = rank(a.level) - rank(b.level);
      if (r !== 0) return r;
      if (b.reminders !== a.reminders) return b.reminders - a.reminders;
      return a.student_id - b.student_id;
    });
    var now = input.now ? parseDay(input.now) : todayUTC();
    return {
      v: 1,
      now: isoOf(now == null ? todayUTC() : now),
      window_days: opts(o).windowDays,
      students: students,
    };
  }

  var api = {
    DEFAULTS: DEFAULTS,
    EXTERNAL_MESSAGE: EXTERNAL_MESSAGE,
    opts: opts,
    analyzeStudent: analyzeStudent,
    analyzeAll: analyzeAll,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayeshDisciplineRules = api;
})();
