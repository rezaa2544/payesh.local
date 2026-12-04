// Row 128, wave W9 — the weekly schedule (web client/schedule.js `schedPage`, forms `slot`,
// `bells`, `workdays`, `sched-teacher`, `sched-room`, actions sched-* / slot-del / sub-* / bell-* /
// schedgen-* / workdays-edit). Same semantics as the web client:
//   * ردیف ۱۹۵ (p2 `15-schedule.js`): در مدرسهٔ «کلاس‌محور» (ابتدایی / متوسطه اول) برنامه برای هر
//     کلاسِ ثابت جدا چیده می‌شود (کلید = class_id؛ «هفتم الف» و «هفتم ب» دو برنامهٔ جدا دارند)؛
//   * در مدرسهٔ «رشته‌محور» (متوسطه دوم) the manager plans per grade + branch («پایه و رشته»);
//     the cohort's class row is created on the first saved slot (web `schedGroupFor(…, true)`) and
//     the room (کلاس/کارگاه) of every bell is chosen in the slot form — required once rooms exist;
//   * a slot needs a subject and an active school day; the cohort, the teacher (school-wide) and
//     the room must be free at that day + bell — a clash is refused, never stored;
//   * existing clashes (imported/merged data) are listed with up to three free slots to move to;
//   * a substitution (دبیر جایگزین) is for one date that must fall on the slot's weekday, by
//     another teacher who is free at that bell;
//   * bells: rows of start/end (HH:MM, increasing, no overlap) typed lesson or break; lessons are
//     numbered 1..n, breaks get n + k/(k+1); rows removed in the form are deleted;
//   * work days live on schools/1 `workdays` (0 = Saturday … 5 = Thursday);
//   * the generator is the web p2 algorithm (demands by weekly_hours, specialist teachers, least
//     loaded first, one-day spread, displacement); applying only fills empty cells.
// Every write is queue-first through SchoolRecords; multi-row writes reserve queue room first.
// The server re-checks the role (server/policy.js: schedule/bell_schedules/substitutions/schools
// are written by the manager only).
import 'package:payesh_data/payesh_data.dart';

import 'classes.dart' show gradeLevel, normName, sameGrade, sameBranch;
import 'records.dart';
import 'school_structure.dart';
import 'users.dart' show fullName;

const List<String> schedDayFa = [
  'شنبه',
  'یک‌شنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنج‌شنبه',
];

String _faDigits(Object n) => '$n'.replaceAllMapped(
  RegExp('[0-9]'),
  (m) => '۰۱۲۳۴۵۶۷۸۹'[int.parse(m[0]!)],
);

/// Web `schedTime`: «۷:۴۵» / "7:45" → "07:45"; anything else → ''.
String schedTime(Object? v) {
  final s = SchoolRecords.str(
    v,
  ).replaceAllMapped(RegExp('[۰-۹٠-٩]'), (m) => SchoolRecords.digitsOnly(m[0]));
  final m = RegExp(r'^(\d{1,2}):(\d{2})$').firstMatch(s.replaceAll(' ', ''));
  if (m == null) return '';
  final h = int.parse(m[1]!), min = int.parse(m[2]!);
  if (h > 23 || min > 59) return '';
  return '${'$h'.padLeft(2, '0')}:${'$min'.padLeft(2, '0')}';
}

/// Saturday = 0 … Friday = 6 for an ISO date (web `(getDay() + 1) % 7`).
int schoolWeekday(String iso) {
  final d = DateTime.parse('${iso.substring(0, 10)}T12:00:00');
  return (d.weekday % 7 + 1) % 7;
}

/// زوج/فرد بودنِ هفته — لنگر ثابت: شنبهٔ ۱۹۷۰-۰۱-۰۳ میلادی (شنبه بود).
/// چرخش «هفته در میان» (چرخش هفته‌ای) با همین تقویم می‌چرخد تا همهٔ دستگاه‌ها
/// و همهٔ تاریخ‌ها یک جواب بدهند.
int weekParityOf(DateTime d) {
  final anchor = DateTime.utc(1970, 1, 3);
  final day = DateTime.utc(d.year, d.month, d.day);
  final w = day.difference(anchor).inDays ~/ 7;
  return ((w % 2) + 2) % 2;
}

/// «اتم زمان» هر ردیف در روز و زنگ خودش — ۴ اتم:
/// 0 = (هفتهٔ زوج، نیمهٔ اول) · 1 = (هفتهٔ زوج، نیمهٔ دوم)
/// 2 = (هفتهٔ فرد، نیمهٔ اول) · 3 = (هفتهٔ فرد، نیمهٔ دوم)
/// ردیف بدون `part` (قدیمی) = تمام زنگ در هر دو هفته (هر ۴ اتم).
/// `h1`/`h2` = نیمهٔ خودش در هر دو هفته. `w0`/`w1` = تمام زنگِ هفتهٔ خودش.
/// `idle` = هیچ (جا می‌گیرد ولی نه درس می‌خواهد نه دبیر).
Set<int> slotAtoms(String part) {
  switch (part) {
    case 'h1':
      return const {0, 2};
    case 'h2':
      return const {1, 3};
    case 'w0':
      return const {0, 1};
    case 'w1':
      return const {2, 3};
    case 'idle':
      return const {};
    default:
      return const {0, 1, 2, 3};
  }
}

Set<int> _rowAtoms(Object? part) => slotAtoms('${part ?? ''}'.trim());

bool _atomsClash(Set<int> a, Set<int> b) => a.intersection(b).isNotEmpty;

final class Bell {
  const Bell({
    required this.id,
    required this.order,
    required this.start,
    required this.end,
    required this.type,
    required this.label,
  });
  final int id;
  final num order;
  final String start;
  final String end;
  final String type;
  final String label;
  bool get isBreak => type == 'break';
}

/// Row 166 — شیفت چرخشی: کل مدرسه یک هفته صبح و هفتهٔ بعد بعدازظهر. مدیر زنگ‌های صبح و
/// بعدازظهر را جدا ثبت می‌کند (`bell_schedules.shift`) و شیفت هفتهٔ اول را انتخاب می‌کند
/// (`schools/1.rotation = {first, start}`)؛ هفته از شنبه شروع می‌شود و هر هفته خودکار جابه‌جا
/// می‌شود: هفته‌های زوجِ پس از [start] همان [first]، هفته‌های فرد شیفت دیگر.
const String rotatingShiftFa = 'چرخشی';
const String shiftMorningFa = 'صبح';
const String shiftAfternoonFa = 'بعدازظهر';
const List<String> rotationShiftsFa = [shiftMorningFa, shiftAfternoonFa];

final class Rotation {
  const Rotation({required this.first, required this.start});

  /// شیفت هفتهٔ اول (صبح / بعدازظهر).
  final String first;

  /// شنبهٔ هفتهٔ اول (yyyy-MM-dd).
  final String start;

  /// شنبهٔ هفتهٔ [d] (تاریخ تقویمی، بدون ساعت).
  static DateTime saturdayOf(DateTime d) {
    final day = DateTime.utc(d.year, d.month, d.day);
    return day.subtract(Duration(days: (day.weekday + 1) % 7));
  }

  static String iso(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  static String other(String shift) =>
      shift == shiftAfternoonFa ? shiftMorningFa : shiftAfternoonFa;

  /// شمارهٔ هفتهٔ [d] از هفتهٔ اول (۰ = هفتهٔ اول؛ پیش از آن منفی).
  int weekIndex(DateTime d) {
    final s = DateTime.tryParse(start);
    final a = saturdayOf(s ?? d);
    return saturdayOf(d).difference(a).inDays ~/ 7;
  }

  /// شیفت هفته‌ای که [d] در آن است.
  String shiftOn(DateTime d) => weekIndex(d) % 2 == 0 ? first : other(first);

  Map<String, Object?> toJson() => {'first': first, 'start': start};
}

/// One row of the bells form (`bells`): id 0 = new.
final class BellDraft {
  const BellDraft({
    this.id = 0,
    this.start = '',
    this.end = '',
    this.type = 'lesson',
  });
  final int id;
  final String start;
  final String end;
  final String type;
}

final class Slot {
  const Slot({
    required this.id,
    required this.classId,
    required this.grade,
    required this.branch,
    required this.day,
    required this.period,
    required this.subjectId,
    required this.subject,
    required this.teacherId,
    required this.teacher,
    required this.roomId,
    required this.room,
    required this.queued,
    this.part = '',
    this.subToday,
    this.className = '',
  });
  final int id;
  final int? classId;

  /// فرمتِ خانه: '' = زنگ کامل؛ h1/h2 = تک‌زنگ (نیمهٔ اول/دوم)؛ w0/w1 = چرخش
  /// هفته‌ای (هفتهٔ زوج/فرد)؛ idle = بیکار (بدون درس).
  /// قرارداد هم‌ترازی با نسخهٔ وب (client/schedule.js): ستون part در کالکشن
  /// schedule؛ تداخل ساعت با «اتم‌های ۰..۳» (زوج/فرد × نیمهٔ ۱/۲) سنجیده می‌شود
  /// (slotAtoms) — ردیف‌های هم‌خانه تداخل نیستند؛ بیکار هیچ اتمی ندارد.
  final String part;

  /// ردیف ۱۹۵: نام کلاسِ زنگ (در کلاس‌محور «سوم الف» به‌جای پایهٔ مشترک «سوم»).
  final String className;
  final String grade;
  final String branch;
  final int day;
  final int period;
  final int? subjectId;
  final String subject;
  final int? teacherId;
  final String teacher;
  final int? roomId;
  final String room;
  final bool queued;

  /// The substitute teacher of today, if any.
  final String? subToday;
  String get cohort =>
      grade.isEmpty ? '' : '$grade${branch.isEmpty ? '' : ' $branch'}';

  /// نام گروهِ زنگ برای نمایش: در کلاس‌محور نام کلاس، در رشته‌محور «پایه رشته».
  String get group => branch.isEmpty && className.isNotEmpty
      ? className
      : (cohort.isNotEmpty ? cohort : className);
}

final class Sub {
  const Sub({
    required this.id,
    required this.slotId,
    required this.date,
    required this.teacherId,
    required this.teacher,
    required this.slotLabel,
  });
  final int id;
  final int slotId;
  final String date;
  final int teacherId;
  final String teacher;
  final String slotLabel;
}

/// A clash already in the data (web `schedConflicts`).
final class Clash {
  const Clash({
    required this.kind,
    required this.who,
    required this.day,
    required this.period,
    required this.rows,
  });

  /// 'class' | 'teacher'.
  final String kind;
  final String who;
  final int day;
  final int period;
  final List<Slot> rows;
}

final class TeacherOption {
  const TeacherOption(this.id, this.name, this.busy);
  final int id;
  final String name;
  final bool busy;
}

final class TimetableView {
  const TimetableView({
    required this.title,
    required this.days,
    required this.periods,
    required this.slots,
    required this.clashes,
    required this.subs,
    required this.canEdit,
    this.grades = const [],
    this.branches = const [],
    this.grade = '',
    this.branch = '',
    this.cohortClassId,
    this.classBased = false,
    this.classOptions = const [],
    this.classId,
    this.homeRoom = '',
    this.homeroom = '',
    this.homeClasses = const [],
    this.children = const [],
    this.sub = '',
    this.weekParity = 0,
  });

  /// The web pageHead sub line: «پایه · رشته» of the shown cohort/class, or «همهٔ برنامه‌های
  /// شما» for a teacher's own timetable.
  final String sub;
  final String title;

  /// The grid shows [slots] the way it always has, plus [weekParity]:
  /// زوج/فرد بودنِ همین هفته (برای «چرخش هفته‌ای»). فرمتِ هر خانه از روی
  /// `part` ردیف‌های همان خانه مشتق می‌شود ([cellFormat]).
  final List<int> days;
  final List<Bell> periods;
  final List<Slot> slots;

  /// زوج/فرد بودنِ هفته‌ای که [db.now] در آن است (۰ = زوج).
  final int weekParity;
  final List<Clash> clashes;
  final List<Sub> subs;
  final bool canEdit;
  final List<String> grades;
  final List<String> branches;
  final String grade;
  final String branch;
  final int? cohortClassId;

  /// ردیف ۱۹۵: مدرسهٔ کلاس‌محور — مدیر کلاسِ ثابت را انتخاب می‌کند ([classOptions]، [classId]).
  final bool classBased;
  final List<(int, String)> classOptions;
  final int? classId;

  /// اتاق ثابت و دبیر پایهٔ کلاسِ نمایش‌داده (کلاس‌محور).
  final String homeRoom;
  final String homeroom;

  /// Teacher: classes where they are the home-room teacher («سرپرستی»).
  final List<(int, String)> homeClasses;

  /// Parent: own children (web `sched-class` picker).
  final List<(int, String)> children;

  Slot? at(int day, int period) => current(day, period);

  /// ردیف‌هایی که در این خانه هستند (همهٔ فرمت‌ها).
  List<Slot> cellRows(int day, int period) => [
    for (final s in slots)
      if (s.day == day && s.period == period) s,
  ];

  /// فرمتِ خانه (پیش‌فرض «full»): از روی ردیف‌های خانه مشتق می‌شود.
  String cellFormat(int day, int period) {
    final rows = cellRows(day, period);
    if (rows.any((s) => s.part == 'idle')) return 'idle';
    if (rows.any((s) => s.part == 'h1' || s.part == 'h2')) return 'split';
    if (rows.any((s) => s.part == 'w0' || s.part == 'w1')) return 'rotation';
    return 'full';
  }

  /// ردیفی که همین هفته در خانه دیده می‌شود:
  /// «چرخش هفته‌ای» فقط ردیفِ هم‌پاریتهٔ همین هفته؛ بقیه همان ردیف کامل/نیمه‌ها.
  Slot? current(int day, int period) {
    final rows = cellRows(day, period).where((s) => s.part != 'idle');
    final want = weekParity == 0 ? 'w0' : 'w1';
    final rot = rows.where((s) => s.part == 'w0' || s.part == 'w1');
    if (rot.isNotEmpty) {
      for (final s in rot) {
        if (s.part == want) return s;
      }
      // ردیفِ هم‌پاریته نیست (مثلاً ویوی دبیر با ردیف‌های خودش فیلتر شده) ⇒
      // این هفته چیزی نیست؛ هفتهٔ دیگر همان ردیف موجود است
      return null;
    }
    for (final s in rows) {
      if (s.part != 'h1' && s.part != 'h2') return s;
    }
    return rows.isEmpty ? null : rows.first;
  }

  /// ردیفِ چرخشیِ هفتهٔ دیگر (برای بجِ «هفتهٔ بعد»)؛ در خانه‌های دیگر null.
  Slot? otherWeek(int day, int period) {
    final want = weekParity == 0 ? 'w1' : 'w0';
    for (final s in cellRows(day, period)) {
      if (s.part == want) return s;
    }
    return null;
  }
}

/// بلوک یک نیمهٔ زنگ / یک هفتهٔ چرخشی (یا خودِ زنگ کامل).
final class CellBlock {
  const CellBlock({
    this.subjectId,
    this.teacherId,
    this.roomId,
    this.legacyRoom = '',
  });
  final int? subjectId;
  final int? teacherId;
  final int? roomId;
  final String legacyRoom;
}

/// فرمی که «فرمت این خانه» را می‌سازد: full (زنگ کامل)، split (تک‌زنگ)،
/// rotation (چرخش هفته‌ای) یا idle (بیکار).
final class CellDraft {
  const CellDraft({
    required this.grade,
    this.branch = '',
    this.classId,
    required this.day,
    required this.period,
    this.format = 'full',
    this.full = const CellBlock(),
    this.h1 = const CellBlock(),
    this.h2 = const CellBlock(),
    this.w0 = const CellBlock(),
    this.w1 = const CellBlock(),
    this.editingId,
    this.prevDay,
    this.prevPeriod,
  });
  final String grade;
  final String branch;
  final int? classId;
  final int day;
  final int period;

  /// ردیفی که مدیر دارد ویرایشش می‌کند (حالت «زنگ کامل») — برای حفظ [id]
  /// و جابه‌جای‌های متصل به آن حتی وقتی روز/زنگ عوض می‌شود.
  final int? editingId;

  /// خانه‌ای که ویرایش با آن باز شد (اگر با «روز/زنگ» فرم عوض شود).
  final int? prevDay;
  final int? prevPeriod;

  /// 'full' | 'split' | 'rotation' | 'idle'
  final String format;
  final CellBlock full;
  final CellBlock h1;
  final CellBlock h2;
  final CellBlock w0;
  final CellBlock w1;
}

/// What the slot form sends (`slot`).
final class SlotDraft {
  const SlotDraft({
    this.id,
    required this.grade,
    this.branch = '',
    this.classId,
    required this.day,
    required this.period,
    this.subjectId,
    this.teacherId,
    this.roomId,
    this.legacyRoom = '',
    this.prevDay,
    this.prevPeriod,
  });
  final int? id;
  final String grade;
  final String branch;
  final int? classId;
  final int day;
  final int period;
  final int? subjectId;
  final int? teacherId;
  final int? roomId;
  final String legacyRoom;

  /// خانه‌ای که ویرایش با آن باز شد (برای جابه‌جایی روز/زنگ با حفظ [id] و جابه‌جای‌ها).
  final int? prevDay;
  final int? prevPeriod;
}

final class GenPlacement {
  GenPlacement(
    this.classId,
    this.subjectId,
    this.teacherId,
    this.day,
    this.period,
  );
  final int classId;
  final int subjectId;
  final int? teacherId;
  int day;
  int period;
}

final class GenUnplaced {
  const GenUnplaced(this.classId, this.subjectId, this.teacherId, this.reason);
  final int classId;
  final int subjectId;
  final int? teacherId;
  final String reason;
}

final class GenResult {
  const GenResult(
    this.placements,
    this.unplaced,
    this.demands,
    this.noSpecialist,
  );
  final List<GenPlacement> placements;
  final List<GenUnplaced> unplaced;
  final int demands;
  final int noSpecialist;
}

final class Timetable {
  Timetable(this.db);
  final SchoolRecords db;

  bool get canManage => db.role == 'manager';

  static int? _int(Object? v) => SchoolRecords.asInt(v);
  static String _s(Object? v) => SchoolRecords.str(v);

  void _requireManager() {
    if (!canManage) {
      throw const RecordFailure(
        'not_allowed',
        'برنامهٔ هفتگی را فقط مدیر تغییر می‌دهد',
      );
    }
  }

  // ─────────────────────────────── reading ───────────────────────────────

  Future<List<int>> workDays() async {
    final s = await db.get('schools', 1);
    final raw = s?.data['workdays'];
    final list = raw is List ? raw : const [0, 1, 2, 3, 4, 5];
    final out = {
      for (final d in list)
        if (_int(d) case final int n when n >= 0 && n < schedDayFa.length) n,
    }.toList()..sort();
    return out;
  }

  /// Row 166: the school's shift is «چرخشی».
  Future<bool> rotating() async =>
      _s((await db.get('schools', 1))?.data['shift']) == rotatingShiftFa;

  /// Row 166: the rotation the manager set (default: this week = morning).
  Future<Rotation> rotation() async {
    final r = (await db.get('schools', 1))?.data['rotation'];
    final m = r is Map ? r : const <String, Object?>{};
    final first = rotationShiftsFa.contains(m['first'])
        ? '${m['first']}'
        : shiftMorningFa;
    final start = DateTime.tryParse(_s(m['start'])) != null
        ? _s(m['start'])
        : Rotation.iso(Rotation.saturdayOf(db.now()));
    return Rotation(first: first, start: start);
  }

  /// Row 166: this week's shift of a rotating school (صبح / بعدازظهر), or null.
  Future<String?> weekShift([DateTime? day]) async {
    if (!await rotating()) return null;
    return (await rotation()).shiftOn(day ?? db.now());
  }

  Bell _bell(EngineRow b) => Bell(
    id: b.id,
    order: num.tryParse('${b.data['order'] ?? 0}') ?? 0,
    start: _s(b.data['start']),
    end: _s(b.data['end']),
    type: _s(b.data['type']).isEmpty ? 'lesson' : _s(b.data['type']),
    label: _s(b.data['label']),
  );

  /// All bell rows (lessons and breaks) in order. Row 166: a rotating school uses the bells of
  /// [shift] (default: this week's shift); a shift without its own bells yet falls back to the
  /// untagged bells. A school that does not rotate uses the untagged bells.
  Future<List<Bell>> bells({String? shift}) async {
    final rows = await db.allOrEmpty('bell_schedules');
    final want = shift ?? await weekShift();
    String tag(EngineRow b) => _s(b.data['shift']);
    var pick = [
      for (final b in rows)
        if (tag(b) == (want ?? '')) b,
    ];
    if (pick.isEmpty) {
      // rotating shift not set up yet ⇒ the old (untagged) bells; not rotating any more ⇒ the
      // morning bells until the manager saves the bells again
      pick = [
        for (final b in rows)
          if (tag(b) == (want == null ? shiftMorningFa : '')) b,
      ];
    }
    return [for (final b in pick) _bell(b)]
      ..sort((a, b) => a.order.compareTo(b.order));
  }

  /// Lesson bells (web `schedLessons`): one per order; four defaults when none is defined.
  Future<List<Bell>> lessons() async {
    final seen = <num>{};
    final out = [
      for (final b in await bells())
        if (!b.isBreak && seen.add(b.order)) b,
    ];
    if (out.isNotEmpty) return out;
    return [
      for (final n in [1, 2, 3, 4])
        Bell(
          id: 0,
          order: n,
          start: '',
          end: '',
          type: 'lesson',
          label: 'زنگ ${_faDigits(n)} (درس)',
        ),
    ];
  }

  Future<Map<int, String>> _names(String collection) async => {
    for (final r in await db.allOrEmpty(collection))
      r.id: _s(r.data['name'] ?? r.data['full_name']),
  };

  Future<List<Slot>> _slots() async {
    final rows = await db.allOrEmpty('schedule');
    final subjects = await _names('subjects');
    final users = await _names('users');
    final classes = await _names('classes');
    final q = db.queuedIds('schedule');
    final today = db.today();
    final subsToday = <int, int>{};
    for (final x in await db.allOrEmpty('substitutions')) {
      final sid = _int(x.data['schedule_id']);
      if (sid != null && _s(x.data['date']).startsWith(today)) {
        subsToday[sid] = _int(x.data['sub_teacher_id']) ?? 0;
      }
    }
    return [
      for (final r in rows)
        Slot(
          id: r.id,
          classId: _int(r.data['class_id']),
          grade: _s(r.data['grade']),
          branch: _s(r.data['branch']),
          day: _int(r.data['weekday']) ?? 0,
          period: _int(r.data['bell_order']) ?? 0,
          subjectId: _int(r.data['subject_id']),
          subject: subjects[_int(r.data['subject_id'])] ?? '—',
          teacherId: _int(r.data['teacher_id']),
          teacher: users[_int(r.data['teacher_id'])] ?? 'بدون دبیر',
          roomId: _int(r.data['room_id']),
          room: _s(r.data['room']).isNotEmpty
              ? _s(r.data['room'])
              : (classes[_int(r.data['room_id'])] ?? ''),
          queued: q.contains(r.id),
          part: _s(r.data['part']),
          className: classes[_int(r.data['class_id'])] ?? '',
          subToday: subsToday.containsKey(r.id)
              ? (users[subsToday[r.id]] ?? 'بدون دبیر')
              : null,
        ),
    ]..sort((a, b) => a.id.compareTo(b.id));
  }

  /// Web `schedConflicts`: overlapping atoms at one day + bell for the same teacher
  /// or the same cohort. ردیف‌های «چرخش هفته‌ای» فقط در هفتهٔ خودشان و ردیف‌های
  /// «تک‌زنگ» فقط در نیمهٔ خودشان با بقیه تداخل دارند.
  Future<List<Clash>> clashes([List<Slot>? given]) async {
    final rows = given ?? await _slots();
    final classes = await _names('classes');
    final out = <Clash>[];
    List<Slot> clashing(Iterable<Slot> group) {
      final list = group.toList();
      final hit = <int>{};
      for (var i = 0; i < list.length; i++) {
        final ai = slotAtoms(list[i].part);
        if (ai.isEmpty) continue;
        for (var j = i + 1; j < list.length; j++) {
          if (_atomsClash(ai, slotAtoms(list[j].part))) {
            hit.add(list[i].id);
            hit.add(list[j].id);
          }
        }
      }
      return [
        for (final s in list)
          if (hit.contains(s.id)) s,
      ];
    }

    final byTeacher = <String, List<Slot>>{};
    final byCohort = <String, List<Slot>>{};
    for (final r in rows) {
      if (r.teacherId != null) {
        (byTeacher['${r.teacherId}|${r.day}|${r.period}'] ??= []).add(r);
      }
      final cohort = r.classId != null
          ? 'c${r.classId}'
          : 'g${r.grade.trim()}|b${r.branch.trim()}';
      if (cohort != 'c|b') {
        (byCohort['$cohort|${r.day}|${r.period}'] ??= []).add(r);
      }
    }
    for (final e in byTeacher.entries) {
      final hit = clashing(e.value);
      if (hit.length > 1) {
        out.add(
          Clash(
            kind: 'teacher',
            who: hit.first.teacher,
            day: hit.first.day,
            period: hit.first.period,
            rows: hit,
          ),
        );
      }
    }
    for (final e in byCohort.entries) {
      final hit = clashing(e.value);
      if (hit.length > 1) {
        out.add(
          Clash(
            kind: 'class',
            who: classes[hit.first.classId] ?? hit.first.cohort,
            day: hit.first.day,
            period: hit.first.period,
            rows: hit,
          ),
        );
      }
    }
    out.sort(
      (a, b) => a.day != b.day
          ? a.day - b.day
          : a.period != b.period
          ? a.period - b.period
          : (a.kind == b.kind ? 0 : (a.kind == 'class' ? -1 : 1)),
    );
    return out;
  }

  Future<String> _subLabel(EngineRow? slot) async {
    if (slot == null) return '';
    final subjects = await _names('subjects');
    return '${schedDayFa[(_int(slot.data['weekday']) ?? 0).clamp(0, 5)]} زنگ ${_faDigits(_int(slot.data['bell_order']) ?? 0)}، ${subjects[_int(slot.data['subject_id'])] ?? '—'}';
  }

  /// The page (`page:schedule`) for the signed-in role.
  ///  * manager: the cohort [grade] + [branch] (defaults: first grade, first branch of it);
  ///  * teacher: own teaching, or the home class [homeClass] («سرپرستی»);
  ///  * student: own class/cohort; parent: the child [child] (default: first child).
  Future<TimetableView> view({
    String? grade,
    String? branch,
    int? classId,
    int? homeClass,
    int? child,
  }) async {
    db.requireRead('schedule');
    final role = db.role;
    final structure = await SchoolStructure.read(db);
    final parityNow = weekParityOf(db.now());
    final all = await _slots();
    final days = await workDays();
    final shown = days.isEmpty ? const [0, 1, 2, 3, 4, 5] : days;
    final periods = await lessons();
    final classes = await db.allOrEmpty('classes');
    final groups = [
      for (final c in classes)
        if (c.data['kind'] != 'room') c,
    ]..sort((a, b) => _s(a.data['name']).compareTo(_s(b.data['name'])));
    final subRows = await db.allOrEmpty('substitutions');
    final users = await _names('users');
    Future<List<Sub>> subsOf(List<Slot> rows) async {
      final ids = {for (final r in rows) r.id};
      final out = <Sub>[];
      for (final x in subRows) {
        final sid = _int(x.data['schedule_id']);
        if (sid == null || !ids.contains(sid)) continue;
        out.add(
          Sub(
            id: x.id,
            slotId: sid,
            date: _s(x.data['date']),
            teacherId: _int(x.data['sub_teacher_id']) ?? 0,
            teacher: users[_int(x.data['sub_teacher_id'])] ?? 'بدون دبیر',
            slotLabel: await _subLabel(await db.get('schedule', sid)),
          ),
        );
      }
      out.sort((a, b) => a.date.compareTo(b.date));
      return out;
    }

    bool sameCohort(Slot s, String g, String b) =>
        s.grade.trim() == g.trim() && s.branch.trim() == b.trim();

    if (role == 'manager' && structure.classBased) {
      // p2 viewSchedule: انتخابگر کلاس؛ برنامهٔ همان کلاس (class_id)
      final options = [
        for (final c in groups)
          if (_s(c.data['mode']) != 'field') (c.id, _s(c.data['name'])),
      ];
      final pick = options.any((o) => o.$1 == classId)
          ? classId
          : (options.isEmpty ? null : options.first.$1);
      final cls = pick == null ? null : await db.get('classes', pick);
      final rows = [
        for (final s in all)
          if (pick != null && s.classId == pick) s,
      ];
      return TimetableView(
        title: 'برنامهٔ هفتگی',
        days: shown,
        periods: periods,
        slots: rows,
        clashes: await clashes(all),
        subs: pick == null ? const [] : await subsOf(rows),
        canEdit: pick != null,
        weekParity: parityNow,
        grade: _s(cls?.data['grade']),
        cohortClassId: pick,
        classBased: true,
        classOptions: options,
        classId: pick,
        homeRoom: _s(cls?.data['room']),
        homeroom: users[_int(cls?.data['teacher_id'])] ?? '',
        sub: [
          _s(cls?.data['name']),
          if (_s(cls?.data['grade']).isNotEmpty)
            'پایهٔ ${_s(cls?.data['grade'])}',
        ].where((x) => x.isNotEmpty).join(' · '),
      );
    }
    if (role == 'manager') {
      final lookups = await db.allOrEmpty('lookups');
      List<String> namesOf(String kind, String field) {
        final set = <String>{
          for (final l in lookups)
            if (l.data['kind'] == kind) _s(l.data['name']),
          for (final c in groups) _s(c.data[field]),
        }..remove('');
        return set.toList()..sort();
      }

      final grades = namesOf('grade', 'grade');
      final g = grade ?? (grades.isEmpty ? '' : grades.first);
      final matching = groups
          .where((c) => sameGrade(c.data['grade'], g))
          .toList();
      final branches = <String>{
        for (final c in matching) _s(c.data['branch']),
        ...namesOf('branch', 'branch'),
      }..remove('');
      final b =
          branch ?? (matching.isEmpty ? '' : _s(matching.first.data['branch']));
      final group = _groupOf(classes, g, b);
      final rows = [
        for (final s in all)
          if (sameCohort(s, g, b) ||
              (s.grade.isEmpty && group != null && s.classId == group.id))
            s,
      ];
      return TimetableView(
        title: 'برنامهٔ هفتگی',
        days: shown,
        periods: periods,
        slots: rows,
        clashes: await clashes(all),
        subs: g.isEmpty ? const [] : await subsOf(rows),
        canEdit: g.isNotEmpty,
        weekParity: parityNow,
        grades: grades,
        branches: branches.toList()..sort(),
        grade: g,
        branch: b,
        cohortClassId: group?.id,
        sub: [g, b].where((x) => x.isNotEmpty).join(' · '),
      );
    }
    if (role == 'teacher') {
      final home = [
        for (final c in groups)
          if (_int(c.data['teacher_id']) == db.uid) (c.id, _s(c.data['name'])),
      ];
      final inHome = homeClass != null && home.any((h) => h.$1 == homeClass);
      final rows = [
        for (final s in all)
          if (inHome ? s.classId == homeClass : s.teacherId == db.uid) s,
      ];
      final mine = (await clashes(all))
          .where((c) => c.kind == 'teacher' && c.rows.first.teacherId == db.uid)
          .toList();
      return TimetableView(
        title: inHome
            ? 'برنامهٔ کلاسی ${home.firstWhere((h) => h.$1 == homeClass).$2}'
            : 'برنامهٔ هفتگی تدریس من',
        days: shown,
        periods: periods,
        slots: rows,
        clashes: mine,
        subs: const [],
        canEdit: false,
        weekParity: parityNow,
        homeClasses: home,
        sub: inHome ? await _cohortLine(homeClass) : 'همهٔ برنامه‌های شما',
      );
    }
    // student / parent / other staff: read-only view of one class
    var children = <(int, String)>[];
    int? ownClass;
    String g = '', b = '';
    Future<void> cohortOf(EngineRow? u) async {
      if (u == null) return;
      ownClass = _int(u.data['class_id']);
      final cls = ownClass == null ? null : await db.get('classes', ownClass!);
      g = _s(u.data['grade']).isNotEmpty
          ? _s(u.data['grade'])
          : _s(cls?.data['grade']);
      b = _s(u.data['branch']).isNotEmpty
          ? _s(u.data['branch'])
          : _s(cls?.data['branch']);
    }

    if (role == 'student') {
      await cohortOf(await db.get('users', db.uid));
    } else if (role == 'parent') {
      final links = await db.allOrEmpty('parent_links');
      for (final l in links) {
        if (_int(l.data['parent_id']) != db.uid) continue;
        final k = await db.get('users', _int(l.data['student_id']) ?? -1);
        if (k != null) children.add((k.id, _s(k.data['name'])));
      }
      children = children.toList()..sort((a, b) => a.$1.compareTo(b.$1));
      final pick = children.any((c) => c.$1 == child)
          ? child
          : (children.isEmpty ? null : children.first.$1);
      if (pick != null) await cohortOf(await db.get('users', pick));
    } else {
      ownClass = groups.isEmpty ? null : groups.first.id;
    }
    final rows = [
      for (final s in all)
        if ((ownClass != null && s.classId == ownClass) ||
            (structure.fieldBased && g.isNotEmpty && sameCohort(s, g, b)))
          s,
    ];
    return TimetableView(
      title: 'برنامهٔ هفتگی',
      days: shown,
      periods: periods,
      slots: rows,
      clashes: const [],
      subs: const [],
      canEdit: false,
      weekParity: parityNow,
      children: children,
      sub: await _cohortLine(ownClass),
    );
  }

  Future<String> _cohortLine(int? classId) async {
    final c = classId == null ? null : await db.get('classes', classId);
    if (c == null) return '';
    return [
      _s(c.data['grade']),
      _s(c.data['branch']),
    ].where((x) => x.isNotEmpty).join(' · ');
  }

  static EngineRow? _groupOf(List<EngineRow> classes, String g, String b) {
    if (g.trim().isEmpty) return null;
    for (final c in classes) {
      if (c.data['kind'] != 'room' &&
          sameGrade(c.data['grade'], g) &&
          (b.trim().isEmpty
              ? _s(c.data['branch']).isEmpty
              : sameBranch(c.data['branch'], b))) {
        return c;
      }
    }
    return null;
  }

  /// Teachers of the slot form, marked busy at [day] + [period] (web 🟢/🔴).
  /// [atoms] limits busy to the given time atoms (تک‌زنگ: هر نیمه جدا); [exceptIds]
  /// ردیف‌های «خودِ همین خانه» را نادیده می‌گیرد (ویرایش، نه تداخل با خود).
  /// بدون [atoms] رفتار قدیمی: هر ردیفی در آن زنگ = مشغول.
  Future<List<TeacherOption>> teachers({
    int? day,
    int? period,
    int? exceptSlot,
    Set<int>? atoms,
    Set<int>? exceptIds,
  }) async {
    final rows = await db.allOrEmpty('schedule');
    final skip = <int>{?exceptSlot, ...?exceptIds};
    final out = [
      for (final u in await db.allOrEmpty('users'))
        if (u.data['role'] == 'teacher' && u.data['active'] != false)
          TeacherOption(
            u.id,
            fullName(u.data),
            day != null &&
                period != null &&
                _busyAtoms(
                  rows,
                  'teacher_id',
                  u.id,
                  day,
                  period,
                  atoms ?? const {0, 1, 2, 3},
                  skip,
                ),
          ),
    ]..sort((a, b) => a.name.compareTo(b.name));
    return out;
  }

  Future<List<(int, String)>> subjects() async => [
    for (final s in await db.allOrEmpty('subjects')) (s.id, _s(s.data['name'])),
  ]..sort((a, b) => a.$2.compareTo(b.$2));

  /// Rooms (web `schedRooms`): kind room, or legacy rows without grade/branch.
  Future<List<(int, String)>> rooms() async => [
    for (final c in await db.allOrEmpty('classes'))
      if (c.data['kind'] == 'room' ||
          (c.data['kind'] == null &&
              _s(c.data['grade']).isEmpty &&
              _s(c.data['branch']).isEmpty))
        (c.id, _s(c.data['name'])),
  ]..sort((a, b) => a.$2.compareTo(b.$2));

  /// ردیف‌های اشغال‌شدهٔ [field]=[value] در آن روز و زنگ که با [atoms] هم‌پوشانی دارند.
  static bool _busyAtoms(
    List<EngineRow> rows,
    String field,
    int value,
    int day,
    int period,
    Set<int> atoms,
    Set<int> exceptIds,
  ) => rows.any(
    (x) =>
        _int(x.data[field]) == value &&
        _int(x.data['weekday']) == day &&
        _int(x.data['bell_order']) == period &&
        !exceptIds.contains(x.id) &&
        atoms.intersection(_rowAtoms(x.data['part'])).isNotEmpty,
  );

  // ─────────────────────────────── writing ───────────────────────────────

  /// فرمت‌های خانه (روز × زنگ) برای «زنگ کامل» / «تک‌زنگ» / «چرخش هفته‌ای» / «بیکار».
  /// کلید = ردیفِ خودِ خانه (روز+زنگ+گروه). ردیف‌ها جای خود را عوض می‌کنند، نه اینکه
  /// ردیف تازه به ردیف پرشده اضافه شود: فرمِ خانه همیشه «همین خانه» را می‌سازد.
  Future<RecordWrite> saveCell(CellDraft d) async {
    _requireManager();
    const formats = {'full', 'split', 'rotation', 'idle'};
    if (!formats.contains(d.format)) {
      throw const RecordFailure('invalid', 'فرمت زنگ نامعتبر است');
    }
    final structure = await SchoolStructure.read(db);
    final classBased = structure.classBased;
    final grade = d.grade.trim(), branch = d.branch.trim();
    if (!classBased && grade.isEmpty) {
      throw const RecordFailure('invalid', 'پایه را انتخاب کنید');
    }
    if (!(await workDays()).contains(d.day)) {
      throw const RecordFailure('invalid', 'این روز در روزهای فعال مدرسه نیست');
    }
    final roomsConfigured = (await rooms()).isNotEmpty;
    final blocks = <String, CellBlock>{
      if (d.format == 'full') '': d.full,
      if (d.format == 'split') ...{'h1': d.h1, 'h2': d.h2},
      if (d.format == 'rotation') ...{'w0': d.w0, 'w1': d.w1},
      if (d.format == 'idle') 'idle': const CellBlock(),
    };
    if (d.format != 'idle') {
      for (final e in blocks.entries) {
        if (e.value.subjectId == null) {
          final msg = switch (e.key) {
            'h1' => 'درسِ نیمهٔ اول را انتخاب کنید',
            'h2' => 'درسِ نیمهٔ دوم را انتخاب کنید',
            'w0' => 'درسِ هفتهٔ زوج را انتخاب کنید',
            'w1' => 'درسِ هفتهٔ فرد را انتخاب کنید',
            _ => 'درس را انتخاب کنید',
          };
          throw RecordFailure('invalid', msg);
        }
      }
    }
    final rows = await db.allOrEmpty('schedule');
    final classes = await db.all('classes');
    EngineRow? classRow;
    var classId = d.classId;
    if (classBased) {
      final cls = classId == null ? null : await db.get('classes', classId);
      if (cls == null || cls.data['kind'] == 'room') {
        throw const RecordFailure('invalid', 'کلاس را انتخاب کنید');
      }
      classRow = cls;
      classId = cls.id;
    } else {
      final group = _groupOf(classes, grade, branch);
      classId = group?.id ?? d.classId;
      classRow =
          group ??
          (classId == null
              ? null
              : classes.where((c) => c.id == classId).firstOrNull);
    }
    // ردیف‌های یک خانه (همین گروه در روز و زنگِ داده‌شده)
    bool inCellAt(EngineRow x, int day, int period) {
      if (_int(x.data['weekday']) != day ||
          _int(x.data['bell_order']) != period) {
        return false;
      }
      if (classBased) {
        return classId != null && _int(x.data['class_id']) == classId;
      }
      return (sameGrade(x.data['grade'], grade) &&
              (branch.isEmpty
                  ? _s(x.data['branch']).isEmpty
                  : sameBranch(x.data['branch'], branch))) ||
          (_s(x.data['grade']).isEmpty &&
              classId != null &&
              _int(x.data['class_id']) == classId);
    }

    bool inCell(EngineRow x) => inCellAt(x, d.day, d.period);

    final mine = rows.where(inCell).toList();
    // ذخیرهٔ تازه (editingId ندارد) روی خانهٔ اشغال‌شده ⇒ تداخل است (قرارداد saveSlot قدیمی)
    if (d.editingId == null && mine.isNotEmpty) {
      final who = classRow != null
          ? _s(classRow.data['name'])
          : (branch.isEmpty ? grade : '$grade $branch');
      throw RecordFailure('duplicate', '«$who» در این ساعت برنامهٔ دیگری دارد');
    }
    final moved =
        d.prevDay != null &&
            d.prevPeriod != null &&
            (d.prevDay != d.day || d.prevPeriod != d.period)
        ? rows.where((x) => inCellAt(x, d.prevDay!, d.prevPeriod!)).toList()
        : const <EngineRow>[];
    // ردیف‌های «این خانه + خانهٔ قبلیِ در حال ویرایش»
    final byId = <int, EngineRow>{};
    for (final x in mine) {
      byId[x.id] = x;
    }
    for (final x in moved) {
      byId[x.id] = x;
    }
    final cellRows = byId.values.toList();
    final keepParts = blocks.keys.toSet();
    // هر بلوک، ردیف هم‌جز خودش را از خانهٔ فعلی یا خانهٔ قبلی برمی‌دارد
    final chosen = <String, EngineRow>{}; // part -> prev row
    for (final part in keepParts) {
      final inCurrent = mine
          .where((x) => _s(x.data['part']).trim() == part)
          .firstOrNull;
      if (inCurrent != null) {
        chosen[part] = inCurrent;
        continue;
      }
      final inPrev = moved
          .where((x) => _s(x.data['part']).trim() == part)
          .firstOrNull;
      if (inPrev != null) {
        chosen[part] = inPrev;
        continue;
      }
      if (part == '' && d.editingId != null) {
        final r = rows.where((x) => x.id == d.editingId).firstOrNull;
        if (r != null) chosen[part] = r;
      }
    }
    final chosenIds = {for (final x in chosen.values) x.id};
    final obsolete = <EngineRow>[
      for (final x in cellRows)
        if (!keepParts.contains(_s(x.data['part']).trim()) ||
            !chosenIds.contains(x.id))
          x,
    ];
    if (d.editingId != null &&
        !chosenIds.contains(d.editingId) &&
        !cellRows.any((x) => x.id == d.editingId)) {
      for (final x in rows) {
        if (x.id == d.editingId &&
            !keepParts.contains(_s(x.data['part']).trim())) {
          obsolete.add(x);
        }
      }
    }
    final exceptIds = <int>{for (final x in cellRows) x.id, ?d.editingId};
    // تداخل ساعت — هر بلوک با اتم‌های خودش؛ ردیف‌های همین خانه خودشان تداخل نیستند
    for (final e in blocks.entries) {
      if (d.format == 'idle') break;
      final atoms = slotAtoms(e.key);
      final b = e.value;
      if (b.teacherId != null &&
          _busyAtoms(
            rows,
            'teacher_id',
            b.teacherId!,
            d.day,
            d.period,
            atoms,
            exceptIds,
          )) {
        throw RecordFailure(
          'duplicate',
          'تداخل ساعت: این دبیر ${schedDayFa[d.day]} زنگ ${_faDigits(d.period)} برنامهٔ دیگری دارد',
        );
      }
      if (b.roomId != null &&
          _busyAtoms(
            rows,
            'room_id',
            b.roomId!,
            d.day,
            d.period,
            atoms,
            exceptIds,
          )) {
        throw const RecordFailure(
          'duplicate',
          'این محل در آن روز و زنگ رزرو شده است',
        );
      }
    }
    // ردیف ۱۹۵: در مدرسهٔ رشته‌محور (متوسطه دوم) محلِ هر زنگِ **تازه** اجباری است.
    // زنگ‌های قدیمیِ بی‌محل همچنان ویرایش می‌شوند (مثل قبل).
    if (!classBased &&
        structure.level == 'متوسطه دوم' &&
        gradeLevel(grade) >= 10 &&
        roomsConfigured) {
      for (final e in blocks.entries) {
        if (e.key == 'idle') continue;
        if (chosen.containsKey(e.key)) continue;
        if (e.value.roomId == null && e.value.legacyRoom.trim().isEmpty) {
          throw const RecordFailure(
            'invalid',
            'محل برگزاری (کلاس/کارگاه) را انتخاب کنید — در مدرسهٔ رشته‌محور، محلِ هر زنگ را مدیر در برنامهٔ هفتگی تعیین می‌کند',
          );
        }
      }
    }
    /* هزینهٔ صف: ردیف‌های جابه‌جا/حذف‌شده + جابه‌جای‌های وابسته + upsert بلوک‌ها + ساخت کلاسِ گروه در صورت نیاز */
    final cohortName = '$grade${branch.isEmpty ? '' : ' $branch'}';
    final needsGroupClass =
        !classBased &&
        _groupOf(classes, grade, branch) == null &&
        classId == null &&
        !classes.any(
          (c) =>
              c.data['kind'] != 'room' &&
              normName(c.data['name']) == normName(cohortName),
        );
    db.requireRoom(
      blocks.length + obsolete.length * 2 + (needsGroupClass ? 1 : 0),
    );
    final keys = <String>[];
    if (!classBased && _groupOf(classes, grade, branch) == null) {
      // web schedGroupFor(grade, branch, true): the cohort's class row
      final name = '$grade${branch.isEmpty ? '' : ' $branch'}';
      final byName = classes.where(
        (c) =>
            c.data['kind'] != 'room' &&
            normName(c.data['name']) == normName(name),
      );
      if (byName.isNotEmpty) {
        classId = byName.first.id;
      } else if (classId == null) {
        final cid = await db.newId('classes');
        keys.add(
          await db.put('classes', cid, {
            'name': name,
            'grade': grade,
            'branch': branch,
            'mode': branch.isEmpty ? 'class' : 'field',
            'grade_level': gradeLevel(grade),
            'kind': 'class',
            'capacity': 30,
          }),
        );
        classId = cid;
      }
    }
    // ردیف‌های بی‌استفاده (و جابه‌جای‌های وابسته) پاک می‌شوند
    for (final x in obsolete) {
      final subs = (await db.allOrEmpty('substitutions'))
          .where((s) => _int(s.data['schedule_id']) == x.id)
          .toList();
      for (final s in subs) {
        keys.add(await db.del('substitutions', s));
      }
      keys.add(await db.del('schedule', x));
    }
    // upsert هر بلوک — ردیف هم‌جز (همان part) با همان id به‌روز می‌شود تا
    // جابه‌جای‌های متصل به آن حفظ شوند
    int? firstId;
    for (final e in blocks.entries) {
      final part = e.key;
      final b = e.value;
      final prev = chosen[part];
      final roomName = b.roomId == null
          ? b.legacyRoom.trim()
          : _s((await db.get('classes', b.roomId!))?.data['name']);
      final classRoom = _s(classRow?.data['room']);
      final roomFinal = classBased
          ? (b.roomId == null && b.legacyRoom.trim().isEmpty
                ? classRoom
                : roomName)
          : roomName;
      final id = prev?.id ?? await db.newId('schedule');
      keys.add(
        await db.put('schedule', id, {
          ...?prev?.data,
          'class_id': classId,
          'grade': classBased ? _s(classRow?.data['grade']) : grade,
          'branch': classBased ? '' : branch,
          if (d.format == 'idle') ...{
            'subject_id': null,
            'teacher_id': null,
            'room_id': null,
            'room': '',
          } else ...{
            'subject_id': b.subjectId,
            'teacher_id': b.teacherId,
            'room_id': b.roomId,
            'room': roomFinal,
          },
          'weekday': d.day,
          'bell_order': d.period,
          if (part.isNotEmpty) 'part': part,
          if (part.isEmpty && prev?.data['part'] != null) 'part': null,
        }, prev: prev),
      );
      firstId ??= id;
    }
    return RecordWrite('برنامه ذخیره شد', id: firstId, keys: keys);
  }

  /// `slot` از پیشِ خودِ فرم قدیمی — معادل «زنگ کامل» در [saveCell].
  Future<RecordWrite> saveSlot(SlotDraft d) => saveCell(
    CellDraft(
      grade: d.grade,
      branch: d.branch,
      classId: d.classId,
      day: d.day,
      period: d.period,
      editingId: d.id,
      prevDay: d.prevDay,
      prevPeriod: d.prevPeriod,
      format: 'full',
      full: CellBlock(
        subjectId: d.subjectId,
        teacherId: d.teacherId,
        roomId: d.roomId,
        legacyRoom: d.legacyRoom,
      ),
    ),
  );

  /// حذفِ کل خانه (همهٔ فرمت‌ها) و جابه‌جای‌های وابسته.
  Future<RecordWrite> deleteCell(Iterable<int> ids) async {
    _requireManager();
    final all = await db.allOrEmpty('schedule');
    final keys = <String>[];
    var n = 0;
    for (final id in ids) {
      final r = all.where((x) => x.id == id).firstOrNull;
      if (r == null) continue;
      final subs = (await db.allOrEmpty('substitutions'))
          .where((x) => _int(x.data['schedule_id']) == id)
          .toList();
      for (final x in subs) {
        keys.add(await db.del('substitutions', x));
      }
      keys.add(await db.del('schedule', r));
      n++;
    }
    return RecordWrite(n == 0 ? 'این خانه خالی بود' : 'زنگ حذف شد', keys: keys);
  }

  /// `slot-del`: the slot and its substitutions.
  Future<RecordWrite> deleteSlot(int id) async {
    _requireManager();
    final r = await db.existing('schedule', id, 'این زنگ');
    final subs = (await db.allOrEmpty('substitutions'))
        .where((x) => _int(x.data['schedule_id']) == id)
        .toList();
    db.requireRoom(subs.length + 1);
    final keys = <String>[
      for (final x in subs) await db.del('substitutions', x),
    ];
    keys.add(await db.del('schedule', r));
    return RecordWrite('زنگ حذف شد', id: id, keys: keys);
  }

  /// `sched-conf-sug`: up to three free (day, bell) for the slot (cohort and teacher free).
  Future<List<(int, int)>> suggest(int id) async {
    final row = await db.get('schedule', id);
    if (row == null) return const [];
    final atoms = _rowAtoms(row.data['part']);
    final rows = await db.allOrEmpty('schedule');
    final days = await workDays();
    final periods = [for (final b in await lessons()) b.order.toInt()];
    final out = <(int, int)>[];
    final cls = _int(row.data['class_id']);
    final t = _int(row.data['teacher_id']);
    for (final d in days.isEmpty ? const [0, 1, 2, 3, 4, 5] : days) {
      for (final p in periods) {
        if (out.length >= 3) return out;
        if (_int(row.data['weekday']) == d &&
            _int(row.data['bell_order']) == p) {
          continue;
        }
        if (cls != null &&
            _busyAtoms(rows, 'class_id', cls, d, p, atoms, {id})) {
          continue;
        }
        if (t != null && _busyAtoms(rows, 'teacher_id', t, d, p, atoms, {id})) {
          continue;
        }
        out.add((d, p));
      }
    }
    return out;
  }

  /// `sched-conf-move`.
  Future<RecordWrite> move(int id, int day, int period) async {
    _requireManager();
    final r = await db.existing('schedule', id, 'این زنگ');
    final atoms = _rowAtoms(r.data['part']);
    if (!(await workDays()).contains(day)) {
      throw const RecordFailure(
        'invalid',
        'روز انتخاب‌شده در روزهای فعال مدرسه نیست',
      );
    }
    final rows = await db.allOrEmpty('schedule');
    final cls = _int(r.data['class_id']);
    if (cls != null &&
        _busyAtoms(rows, 'class_id', cls, day, period, atoms, {id})) {
      throw const RecordFailure(
        'duplicate',
        'این گروه در آن روز و زنگ برنامهٔ دیگری دارد',
      );
    }
    final t = _int(r.data['teacher_id']);
    if (t != null &&
        _busyAtoms(rows, 'teacher_id', t, day, period, atoms, {id})) {
      throw const RecordFailure('duplicate', 'این دبیر در آن ساعت مشغول است');
    }
    final k = await db.put('schedule', id, {
      ...r.data,
      'weekday': day,
      'bell_order': period,
    }, prev: r);
    return RecordWrite(
      'زنگ جابه‌جا شد: ${schedDayFa[day]} زنگ ${_faDigits(period)}',
      id: id,
      keys: [k],
    );
  }

  /// `sub-save`: substitute teacher for one date of the slot.
  Future<RecordWrite> saveSub(
    int slotId,
    String dateIso,
    int? teacherId,
  ) async {
    _requireManager();
    final slot = await db.get('schedule', slotId);
    if (slot == null) {
      throw const RecordFailure('unknown', 'اول زنگ را ذخیره کنید');
    }
    if (!RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(dateIso)) {
      throw const RecordFailure('invalid', 'تاریخ شمسی معتبر را وارد کنید');
    }
    if (teacherId == null) {
      throw const RecordFailure('invalid', 'دبیر جایگزین را انتخاب کنید');
    }
    if (teacherId == _int(slot.data['teacher_id'])) {
      throw const RecordFailure(
        'invalid',
        'دبیر جایگزین نمی‌تواند همان دبیرِ این زنگ باشد',
      );
    }
    final wd = _int(slot.data['weekday']) ?? 0;
    if (schoolWeekday(dateIso) != wd) {
      throw RecordFailure('invalid', 'تاریخ باید روز «${schedDayFa[wd]}» باشد');
    }
    final rows = await db.allOrEmpty('schedule');
    final atoms = _rowAtoms(slot.data['part']);
    if (_busyAtoms(
      rows,
      'teacher_id',
      teacherId,
      wd,
      _int(slot.data['bell_order']) ?? 0,
      atoms.isEmpty ? const {0, 1, 2, 3} : atoms,
      {slotId},
    )) {
      throw const RecordFailure(
        'duplicate',
        'این دبیر در آن ساعت زنگ دیگری دارد',
      );
    }
    final ex = (await db.allOrEmpty('substitutions'))
        .where((x) => _int(x.data['schedule_id']) == slotId)
        .firstOrNull;
    final id = ex?.id ?? await db.newId('substitutions');
    final k = await db.put('substitutions', id, {
      ...?ex?.data,
      'schedule_id': slotId,
      'class_id': _int(slot.data['class_id']),
      'sub_teacher_id': teacherId,
      'date': dateIso,
    }, prev: ex);
    return RecordWrite('جابه‌جای ثبت شد', id: id, keys: [k]);
  }

  /// `sub-del`: every substitution of the slot.
  Future<RecordWrite> deleteSubsOf(int slotId) async {
    _requireManager();
    final subs = (await db.allOrEmpty('substitutions'))
        .where((x) => _int(x.data['schedule_id']) == slotId)
        .toList();
    db.requireRoom(subs.length);
    final keys = [for (final x in subs) await db.del('substitutions', x)];
    return RecordWrite('جابه‌جای حذف شد', id: slotId, keys: keys);
  }

  /// `sub-del-route`: one substitution from the list under the grid.
  Future<RecordWrite> deleteSub(int id) async {
    _requireManager();
    final r = await db.existing('substitutions', id, 'این جابه‌جای');
    return RecordWrite(
      'جابه‌جای حذف شد',
      id: id,
      keys: [await db.del('substitutions', r)],
    );
  }

  /// Form `workdays`.
  Future<RecordWrite> saveWorkdays(Iterable<int> days) async {
    _requireManager();
    final list = {
      for (final d in days)
        if (d >= 0 && d < schedDayFa.length) d,
    }.toList()..sort();
    if (list.isEmpty) {
      throw const RecordFailure('invalid', 'دست‌کم یک روز فعال انتخاب کنید');
    }
    final prev = await db.get('schools', 1);
    final k = await db.put('schools', 1, {
      ...?prev?.data,
      'workdays': list,
    }, prev: prev);
    return RecordWrite('روزهای فعال مدرسه ذخیره شد', id: 1, keys: [k]);
  }

  /// Row 166: bells of a rotating school — the morning and afternoon sets (each checked first,
  /// nothing written when one is wrong) and the first week's shift. The week starts on Saturday;
  /// [start] defaults to this week.
  Future<RecordWrite> saveRotatingBells({
    required List<BellDraft> morning,
    required List<BellDraft> afternoon,
    required String first,
    String? start,
  }) async {
    _requireManager();
    if (!rotationShiftsFa.contains(first)) {
      throw const RecordFailure('invalid', 'شیفت هفتهٔ اول را انتخاب کنید');
    }
    checkBells(morning, label: 'زنگ‌های صبح');
    checkBells(afternoon, label: 'زنگ‌های بعدازظهر');
    final a = await saveBells(morning, shift: shiftMorningFa);
    final b = await saveBells(afternoon, shift: shiftAfternoonFa);
    final day = DateTime.tryParse(start ?? '') ?? db.now();
    final prev = await db.get('schools', 1);
    final k = await db.put('schools', 1, {
      ...?prev?.data,
      'rotation': Rotation(
        first: first,
        start: Rotation.iso(Rotation.saturdayOf(day)),
      ).toJson(),
    }, prev: prev);
    return RecordWrite(
      'زنگ‌های صبح و بعدازظهر و شیفت هفتهٔ اول ذخیره شد',
      keys: [...a.keys, ...b.keys, k],
    );
  }

  /// The draft the bells form opens with (web `schedBellModal`).
  /// Row 166: [shift] = the morning / afternoon bells of a rotating school. Bells that are
  /// shown only as a fallback (untagged) come as new rows (id 0), so saving one shift never
  /// takes rows away from the other.
  Future<List<BellDraft>> bellDraft({String? shift}) async {
    final b = await bells(shift: shift);
    if (b.isNotEmpty) {
      final rows = await db.allOrEmpty('bell_schedules');
      final own = {
        for (final r in rows)
          if (_s(r.data['shift']) == (shift ?? '')) r.id,
      };
      return [
        for (final x in b)
          BellDraft(
            id: own.contains(x.id) ? x.id : 0,
            start: x.start,
            end: x.end,
            type: x.type,
          ),
      ];
    }
    return const [
      BellDraft(),
      BellDraft(type: 'break'),
      BellDraft(),
      BellDraft(type: 'break'),
      BellDraft(),
      BellDraft(type: 'break'),
      BellDraft(),
    ];
  }

  static String _ordinal(int n) {
    const o = [
      'اول',
      'دوم',
      'سوم',
      'چهارم',
      'پنجم',
      'ششم',
      'هفتم',
      'هشتم',
      'نهم',
      'دهم',
    ];
    return n >= 1 && n <= o.length ? o[n - 1] : _faDigits(n);
  }

  /// Same rules as [saveBells]; [label] names the shift in the message (row 166).
  void checkBells(List<BellDraft> rows, {String label = ''}) {
    final pre = label.isEmpty ? '' : '$label: ';
    if (rows.isEmpty) {
      throw RecordFailure('invalid', '$preدست‌کم یک زنگ تعریف کنید');
    }
    int mins(String t) =>
        int.parse(t.substring(0, 2)) * 60 + int.parse(t.substring(3));
    var prevEnd = -1;
    for (var i = 0; i < rows.length; i++) {
      final s = schedTime(rows[i].start), e = schedTime(rows[i].end);
      if (s.isEmpty || e.isEmpty) {
        throw RecordFailure(
          'invalid',
          '$preزمان شروع و پایان ردیف ${_faDigits(i + 1)} را وارد کنید',
        );
      }
      if (mins(s) >= mins(e)) {
        throw RecordFailure(
          'invalid',
          '$preپایان هر زنگ باید بعد از شروع آن باشد',
        );
      }
      if (mins(s) < prevEnd) {
        throw RecordFailure(
          'invalid',
          '$preساعت ردیف‌ها باید به‌ترتیب باشند و با هم هم‌پوشانی نداشته باشند',
        );
      }
      prevEnd = mins(e);
    }
    if (rows.every((r) => r.type == 'break')) {
      throw RecordFailure('invalid', '$preدست‌کم یک زنگ درسی لازم است');
    }
  }

  /// Form `bells` (bell-edit / bell-add / bell-del happen in the draft list). Row 166: [shift] =
  /// the morning / afternoon bells of a rotating school (only that shift's rows are replaced);
  /// null = the one set of bells of a school that does not rotate (every row is replaced).
  Future<RecordWrite> saveBells(List<BellDraft> rows, {String? shift}) async {
    _requireManager();
    checkBells(rows);
    final all = await db.allOrEmpty('bell_schedules');
    String tag(EngineRow b) => _s(b.data['shift']);
    final otherTagged =
        shift != null && all.any((b) => tag(b) == Rotation.other(shift));
    // a shift replaces only its own rows; the untagged (pre-rotation) rows go once both
    // shifts have their own bells
    final existing = shift == null
        ? all
        : [
            for (final b in all)
              if (tag(b) == shift || (tag(b).isEmpty && otherTagged)) b,
          ];
    final keep = {
      for (final r in rows)
        if (r.id != 0) r.id,
    };
    final drop = existing.where((b) => !keep.contains(b.id)).toList();
    db.requireRoom(rows.length + drop.length);
    var lesson = 0, brk = 0;
    final keys = <String>[];
    for (final r in rows) {
      final isBreak = r.type == 'break';
      if (isBreak) {
        brk++;
      } else {
        lesson++;
        brk = 0;
      }
      final prev = r.id == 0
          ? null
          : existing.where((b) => b.id == r.id).firstOrNull;
      final id = prev?.id ?? await db.newId('bell_schedules');
      keys.add(
        await db.put('bell_schedules', id, {
          ...?prev?.data,
          'shift': shift ?? '',
          'order': isBreak ? lesson + brk / (brk + 1) : lesson,
          'start': schedTime(r.start),
          'end': schedTime(r.end),
          'type': isBreak ? 'break' : 'lesson',
          'label': isBreak
              ? 'تفریح ${_ordinal(brk)}'
              : 'زنگ ${_faDigits(lesson)} (درس)',
        }, prev: prev),
      );
    }
    for (final b in drop) {
      keys.add(await db.del('bell_schedules', b));
    }
    return RecordWrite('زنگ‌ها ذخیره شد', keys: keys);
  }

  /// Form `sched-teacher`: a teacher account by name only (completed later under users).
  Future<RecordWrite> addTeacher(String name) async {
    _requireManager();
    final n = name.trim();
    if (n.isEmpty) {
      throw const RecordFailure('invalid', 'نام دبیر را وارد کنید');
    }
    final id = await db.newId('users');
    final k = await db.put('users', id, {
      'name': n,
      'role': 'teacher',
      'active': true,
      'profile_incomplete': true,
    });
    return RecordWrite(
      'دبیر با نقش دبیر ساخته شد؛ اطلاعات تکمیلی را در بخش کاربران وارد کنید',
      id: id,
      keys: [k],
    );
  }

  // ─────────────────────────────── generator ───────────────────────────────

  /// `schedgen-open`: the web p2 generator over this school's data (preview only).
  Future<GenResult> generate() async {
    _requireManager();
    final classes = await db.allOrEmpty('classes');
    // ردیف ۱۹۵: کلاس‌محور = هر کلاسِ ثابت برنامهٔ خودش (کلید = شناسهٔ کلاس)؛
    // رشته‌محور = هر «پایه × رشته» یک برنامه
    final byClass = (await SchoolStructure.read(db)).classBased;
    final cohorts = <String, (int, String, String)>{};
    for (final c in classes) {
      if (c.data['kind'] == 'room' || _s(c.data['grade']).isEmpty) continue;
      cohorts.putIfAbsent(
        byClass ? '#${c.id}' : '${_s(c.data['grade'])}|${_s(c.data['branch'])}',
        () => (c.id, _s(c.data['grade']), _s(c.data['branch'])),
      );
    }
    int cohortId(String g, String b, int? fallback) => byClass
        ? (fallback ?? 0)
        : cohorts['${g.trim()}|${b.trim()}']?.$1 ?? fallback ?? 0;
    final subjects = await db.allOrEmpty('subjects');
    final teachers = [
      for (final u in await db.allOrEmpty('users'))
        if (u.data['role'] == 'teacher' && u.data['active'] != false)
          (
            u.id,
            subjects
                .where((s) => _s(s.data['name']) == _s(u.data['subject']))
                .firstOrNull
                ?.id,
          ),
    ];
    final existing = [
      for (final r in await db.allOrEmpty('schedule'))
        (
          cls: cohortId(
            _s(r.data['grade']),
            _s(r.data['branch']),
            _int(r.data['class_id']),
          ),
          teacher: _int(r.data['teacher_id']),
          subject: _int(r.data['subject_id']),
          day: _int(r.data['weekday']) ?? 0,
          period: _int(r.data['bell_order']) ?? 0,
        ),
    ];
    final wd = await workDays();
    final days = wd.isEmpty ? const [0, 1, 2, 3, 4, 5] : wd;
    final ppd = (await lessons()).length;

    bool subjMatch(EngineRow s, (int, String, String) c) {
      final sg = _s(s.data['grade']), sb = _s(s.data['branch']);
      if (sg.isNotEmpty && c.$2.isNotEmpty && sg != c.$2) return false;
      if (sb.isNotEmpty && c.$3.isNotEmpty && sb != c.$3) return false;
      return true;
    }

    int hoursOf(EngineRow s) =>
        (_int(s.data['weekly_hours']) ?? 0).clamp(0, 99);
    final specOf = <int, List<int>>{
      for (final s in subjects)
        s.id: [
          for (final t in teachers)
            if (t.$2 == s.id) t.$1,
        ]..sort(),
    };
    final load = <int, int>{for (final t in teachers) t.$1: 0};
    final classBusy = <String>{}, teacherBusy = <String>{};
    final covered = <String, int>{};
    final classSubjDays = <String, Set<int>>{};
    for (final r in existing) {
      if (r.teacher != null) load[r.teacher!] = (load[r.teacher!] ?? 0) + 1;
      classBusy.add('${r.cls}|${r.day}|${r.period}');
      if (r.teacher != null) {
        teacherBusy.add('${r.teacher}|${r.day}|${r.period}');
      }
      if (r.subject != null) {
        final k = '${r.cls}|${r.subject}';
        covered[k] = (covered[k] ?? 0) + 1;
        (classSubjDays[k] ??= {}).add(r.day);
      }
    }
    final hours = {for (final s in subjects) s.id: hoursOf(s)};
    final demands = <(int, int)>[];
    for (final c in cohorts.values) {
      for (final s in subjects) {
        if (!subjMatch(s, c)) continue;
        final h = (hoursOf(s) - (covered['${c.$1}|${s.id}'] ?? 0)).clamp(0, 99);
        for (var i = 0; i < h; i++) {
          demands.add((c.$1, s.id));
        }
      }
    }
    demands.sort((a, b) {
      final sa = (specOf[a.$2] ?? const []).isEmpty ? 1 : 0;
      final sb = (specOf[b.$2] ?? const []).isEmpty ? 1 : 0;
      if (sa != sb) return sa - sb;
      final ha = hours[a.$2] ?? 0, hb = hours[b.$2] ?? 0;
      if (ha != hb) return hb - ha;
      if (a.$1 != b.$1) return a.$1.compareTo(b.$1);
      return a.$2.compareTo(b.$2);
    });
    int? pickTeacher(int subId) {
      final c = [...?specOf[subId]]
        ..sort((a, b) {
          final d = (load[a] ?? 0) - (load[b] ?? 0);
          return d != 0 ? d : a.compareTo(b);
        });
      return c.isEmpty ? null : c.first;
    }

    bool free(int cls, int? t, int d, int p) =>
        !classBusy.contains('$cls|$d|$p') &&
        (t == null || !teacherBusy.contains('$t|$d|$p'));
    (int, int)? findSlot(int cls, int? t, int subId) {
      final used = classSubjDays['$cls|$subId'] ?? const <int>{};
      for (var pass = 0; pass < 2; pass++) {
        for (final d in days) {
          if (pass == 0 && used.contains(d)) continue;
          for (var p = 1; p <= ppd; p++) {
            if (free(cls, t, d, p)) return (d, p);
          }
        }
      }
      return null;
    }

    final placements = <GenPlacement>[];
    final unplaced = <GenUnplaced>[];
    var noSpecialist = 0;
    void commit(GenPlacement pl) {
      placements.add(pl);
      classBusy.add('${pl.classId}|${pl.day}|${pl.period}');
      if (pl.teacherId != null) {
        teacherBusy.add('${pl.teacherId}|${pl.day}|${pl.period}');
        load[pl.teacherId!] = (load[pl.teacherId!] ?? 0) + 1;
      }
      (classSubjDays['${pl.classId}|${pl.subjectId}'] ??= {}).add(pl.day);
    }

    void uncommit(GenPlacement pl) {
      placements.remove(pl);
      classBusy.remove('${pl.classId}|${pl.day}|${pl.period}');
      if (pl.teacherId != null) {
        teacherBusy.remove('${pl.teacherId}|${pl.day}|${pl.period}');
        load[pl.teacherId!] = ((load[pl.teacherId!] ?? 1) - 1).clamp(
          0,
          1 << 30,
        );
      }
    }

    (int, int)? displace(int cls, int? t, int subId) {
      for (final v in [...placements]) {
        if (v.classId != cls) continue;
        uncommit(v);
        final alt = findSlot(v.classId, v.teacherId, v.subjectId);
        if (alt != null && (alt.$1 != v.day || alt.$2 != v.period)) {
          final mine = findSlot(cls, t, subId);
          if (mine != null) {
            v.day = alt.$1;
            v.period = alt.$2;
            commit(v);
            return mine;
          }
        }
        commit(v);
      }
      return null;
    }

    for (final (cls, subId) in demands) {
      final t = pickTeacher(subId);
      if (t == null) noSpecialist++;
      final slot = findSlot(cls, t, subId) ?? displace(cls, t, subId);
      if (slot != null) {
        commit(GenPlacement(cls, subId, t, slot.$1, slot.$2));
      } else {
        unplaced.add(
          GenUnplaced(
            cls,
            subId,
            t,
            t == null
                ? 'جایِ خالی در برنامه نیست'
                : 'جایِ خالیِ مشترک با برنامهٔ دبیر نیست',
          ),
        );
      }
    }
    return GenResult(placements, unplaced, demands.length, noSpecialist);
  }

  /// `schedgen-apply`: only empty cells are filled; the current plan is untouched.
  Future<RecordWrite> applyGenerated(GenResult g) async {
    _requireManager();
    final rows = await db.allOrEmpty('schedule');
    final add = <GenPlacement>[];
    var skip = 0;
    final taken = <String>{
      for (final r in rows)
        '${_int(r.data['class_id'])}|${_int(r.data['weekday'])}|${_int(r.data['bell_order'])}',
    };
    final tTaken = <String>{
      for (final r in rows)
        if (_int(r.data['teacher_id']) != null)
          '${_int(r.data['teacher_id'])}|${_int(r.data['weekday'])}|${_int(r.data['bell_order'])}',
    };
    for (final p in g.placements) {
      if (taken.contains('${p.classId}|${p.day}|${p.period}') ||
          (p.teacherId != null &&
              tTaken.contains('${p.teacherId}|${p.day}|${p.period}'))) {
        skip++;
        continue;
      }
      taken.add('${p.classId}|${p.day}|${p.period}');
      if (p.teacherId != null) {
        tTaken.add('${p.teacherId}|${p.day}|${p.period}');
      }
      add.add(p);
    }
    db.requireRoom(add.length);
    final keys = <String>[];
    for (final p in add) {
      final c = await db.get('classes', p.classId);
      keys.add(
        await db.put('schedule', await db.newId('schedule'), {
          'class_id': p.classId,
          'grade': _s(c?.data['grade']),
          'branch': _s(c?.data['branch']),
          'subject_id': p.subjectId,
          'teacher_id': p.teacherId,
          'room_id': null,
          'room': '',
          'weekday': p.day,
          'bell_order': p.period,
        }),
      );
    }
    return RecordWrite(
      '${_faDigits(add.length)} زنگ ثبت شد'
      '${skip > 0 ? ' (${_faDigits(skip)} خانه پرشده بود و رد شد)' : ''}'
      '${g.unplaced.isNotEmpty ? '؛ ${_faDigits(g.unplaced.length)} زنگ تعیین‌نشده ماند' : ''}',
      keys: keys,
    );
  }
}
