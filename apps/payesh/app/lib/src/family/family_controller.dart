import 'package:flutter/foundation.dart';
import 'package:payesh_data/payesh_data.dart' show EngineRow;
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

/// Where the parents pages of the signed-in user come from (row 74, wave 5). The production
/// source is the same encrypted local database + outbox + Gateway as attendance, grades and
/// notices (attendance_wiring.dart); tests pass an in-memory one.
abstract interface class FamilySource {
  /// The parents book for this user, or null when the device has no local database yet.
  Future<FamilyBook?> familyBookFor({required String role, required int uid});

  /// New ops were queued: send them soon (AutoSync.notifyEnqueued).
  void queued();

  /// Fires after local data changed (e.g. a pull finished); the open page re-reads.
  Listenable get changed;
}

/// Parses the Jalali day typed in the leave form (`۱۴۰۵/۰۸/۲۱`, `1405-8-21`, …) to ISO; null
/// when it is not a real day (e.g. ۱۴۰۵/۰۷/۳۱ — the seventh month has 30 days).
String? jalaliToIso(String text) {
  final j = JalaliDate.parse(text);
  if (j == null) return null;
  final iso = j.toIso();
  final back = JalaliDate.fromIso(iso);
  if (back == null ||
      back.year != j.year ||
      back.month != j.month ||
      back.day != j.day) {
    return null;
  }
  return iso;
}

/// State of the parents pages: the children (home), one child page, and the leave requests
/// with the request form. Same flow as the web client's `#/home` (parent), `#/child/<id>` and
/// `#/leaves`; sending a request never needs the network.
class FamilyController extends ChangeNotifier {
  FamilyController({
    required this.source,
    required this.role,
    required this.uid,
  }) {
    source.changed.addListener(_reload);
  }

  final FamilySource source;
  final String role;
  final int uid;

  FamilyBook? _book;
  bool _disposed = false;

  bool loading = true;
  bool busy = false;
  String? error;
  String? notice;
  List<ChildSummary> children = const [];
  List<LeaveRequest> leaves = const [];

  /// Row 180 (design 2 home): the chosen child chip, its day and the newest notice.
  int? kid;
  TodayView? kidToday;
  Notice? latestNotice;

  /// Row 197 Q10: today's / tomorrow's announced day off (banner on the parent's home).
  DayOff? todayOff;
  DayOff? tomorrowOff;

  /// The open child page (null when none is open or it could not be read).
  ChildRecord? child;

  /// Row 197 (Q12 / F27): what the child page adds — report card, discipline, homework and
  /// exams ([childRecord]), today's absence, contributions (read only) and the threads with
  /// the school / a teacher / the counselor.
  StudentRecord? childRecord;
  String childToday = '';
  List<EngineRow> childContrib = const [];

  /// Row 222 (parent): the child's assignments with paid/remaining/settled and the total debt
  /// (read only — like the web «هزینه‌ها و اقساط» card on the child page).
  List<Map<String, Object?>> childFees = const [];
  int childFeeDebt = 0;
  List<ParentMsg> childMsgs = const [];
  List<ChildTeacher> childTeachers = const [];
  int? _childId;
  String? childError;

  /// Error of the last request attempt (shown inside the form, which stays open).
  String? formError;

  /// Today's (UTC) ISO day (open homework of the child page).
  String get todayIso => _book?.today() ?? '';

  /// Today's (UTC) day in Jalali digits — the default of the request form (web: `todayISO()`).
  String get todayJalali =>
      JalaliDate.fromIso(_book?.today())?.formatShort() ?? '';

  void _emit() {
    if (!_disposed) notifyListeners();
  }

  Future<FamilyBook?> _ready() async =>
      _book ??= await source.familyBookFor(role: role, uid: uid);

  Future<void> load() async {
    loading = true;
    error = null;
    _emit();
    try {
      final b = await _ready();
      if (b == null) {
        error = 'پایگاه محلی هنوز آماده نیست';
      } else {
        children = await b.children();
        leaves = await b.leaveRequests();
        await _homeExtras(b);
        if (_childId != null) {
          child = await b.child(_childId!);
          await _childExtras(b, _childId!);
        }
      }
    } on FamilyFailure catch (e) {
      error = e.messageFa;
    } on Object {
      error = 'خواندن دادهٔ محلی ناموفق بود';
    }
    loading = false;
    _emit();
  }

  Future<void> _homeExtras(FamilyBook b) async {
    if (children.isEmpty) {
      kid = null;
      kidToday = null;
    } else {
      if (!children.any((k) => k.id == kid)) kid = children.first.id;
      try {
        kidToday = await b.todayOf(kid!);
      } on Object {
        kidToday = null;
      }
    }
    try {
      latestNotice = await b.latestNotice();
    } on Object {
      latestNotice = null;
    }
    try {
      final db = SchoolRecords(
        engine: b.engine,
        outbox: b.outbox,
        role: b.role,
        uid: b.uid,
      );
      final day = b.today();
      todayOff = await dayOffOn(db, day);
      tomorrowOff = await dayOffOn(
        db,
        DateTime.parse(day)
            .add(const Duration(days: 1))
            .toIso8601String()
            .substring(0, 10),
      );
    } on Object {
      todayOff = tomorrowOff = null;
    }
  }

  /// Row 180: the kid chips of the home choose whose day is shown.
  Future<void> pickKid(int id) async {
    if (kid == id) return;
    kid = id;
    kidToday = null;
    _emit();
    final b = _book;
    if (b == null) return;
    try {
      kidToday = await b.todayOf(id);
    } on Object {
      kidToday = null;
    }
    _emit();
  }

  void _reload() {
    if (!busy && !_disposed) load();
  }

  /// Opens the page of a linked child; any other id is refused (no fallback child).
  Future<void> openChild(int id) async {
    _childId = id;
    child = null;
    childError = null;
    _emit();
    try {
      final b = await _ready();
      if (b == null) {
        childError = 'پایگاه محلی هنوز آماده نیست';
      } else {
        child = await b.child(id);
        await _childExtras(b, id);
      }
    } on FamilyFailure catch (e) {
      childError = e.messageFa;
    } on Object {
      childError = 'خواندن دادهٔ محلی ناموفق بود';
    }
    _emit();
  }

  void closeChild() {
    _childId = null;
    child = null;
    childError = null;
    childRecord = null;
    childFees = const [];
    childFeeDebt = 0;
    childMsgs = const [];
  }

  SchoolRecords _db(FamilyBook b) => SchoolRecords(
    engine: b.engine,
    outbox: b.outbox,
    role: b.role,
    uid: b.uid,
    now: b.clock,
  );

  Future<void> _childExtras(FamilyBook b, int id) async {
    final db = _db(b);
    try {
      childRecord = await UserDirectory(db).recordOf(id);
    } on Object {
      childRecord = null;
    }
    try {
      final x = ChildExtras(db);
      childToday = await x.todayStatus(id);
      childContrib = await x.contributions(id);
      try {
        final assigns = <Map<String, Object?>>[];
        for (final r in await db.allOrEmpty('fee_assignments')) {
          if (SchoolRecords.asInt(r.data['student_id']) == id) {
            assigns.add({...r.data, 'id': r.id});
          }
        }
        final pays = <Map<String, Object?>>[];
        for (final r in await db.allOrEmpty('fee_payments')) {
          if (SchoolRecords.asInt(r.data['student_id']) == id) {
            pays.add({...r.data, 'id': r.id});
          }
        }
        childFees = assignmentDebts(assigns, pays);
        childFees.sort((a, b) {
          final by = '${a['due_date'] ?? ''}'.compareTo(
            '${b['due_date'] ?? ''}',
          );
          return by != 0 ? by : (a['id'] as int).compareTo(b['id'] as int);
        });
        childFeeDebt = debtOf(childFees, pays).debt;
      } on Object {
        childFees = const [];
        childFeeDebt = 0;
      }
      final pm = ParentMessages(db);
      childMsgs = await pm.list(studentId: id);
      childTeachers = await pm.teachersOf(id);
    } on Object {
      childToday = '';
      childContrib = const [];
      childMsgs = const [];
      childTeachers = const [];
    }
  }

  /// Row 197 (F27): a message / an appointment request about the open child. Returns false
  /// when refused (message in [formError]); the form stays open.
  Future<bool> sendMsg({
    required int studentId,
    required String to,
    int? teacherId,
    required String kind,
    required String text,
    String wantDate = '',
  }) async {
    final b = _book;
    if (b == null || busy) return false;
    formError = null;
    notice = null;
    busy = true;
    _emit();
    var ok = false;
    try {
      final w = await ParentMessages(_db(b)).send(
        studentId: studentId,
        to: to,
        teacherId: teacherId,
        kind: kind,
        text: text,
        wantDate: wantDate,
      );
      notice = w.messageFa;
      source.queued();
      childMsgs = await ParentMessages(_db(b)).list(studentId: studentId);
      ok = true;
    } on RecordFailure catch (e) {
      formError = e.messageFa;
    } on SyncFailure catch (e) {
      formError = e.code?.wire == 'queue_full'
          ? 'صف ارسال پر است — پیش از ثبت تازه، اتصال را برقرار کنید'
          : 'ذخیره ناموفق بود';
    }
    busy = false;
    _emit();
    return ok;
  }

  /// Sends a leave request. Returns null when refused (message in [formError]); the form
  /// stays open with what the user typed.
  Future<LeaveWriteResult?> requestLeave({
    required int? studentId,
    required String jalaliDay,
    required String reason,
    String dateToJalali = '',
    String kind = 'day',
    String? timeFrom,
    String? timeTo,
    String? type,
    String? attachment,
  }) async {
    final b = _book;
    if (b == null || busy) return null;
    formError = null;
    notice = null;
    if (studentId == null) {
      formError = 'دانش‌آموز را انتخاب کنید';
      _emit();
      return null;
    }
    final iso = jalaliToIso(jalaliDay);
    final toIso = dateToJalali.trim().isEmpty ? '' : jalaliToIso(dateToJalali);
    if (iso == null || (kind == 'day' && toIso == null)) {
      formError = FamilyError.badDate.messageFa;
      _emit();
      return null;
    }
    busy = true;
    _emit();
    LeaveWriteResult? res;
    try {
      res = await b.requestLeave(
        studentId: studentId,
        date: iso,
        reason: reason,
        dateTo: toIso,
        kind: kind,
        timeFrom: timeFrom,
        timeTo: timeTo,
        type: type,
        attachment: attachment,
      );
      notice = res.messageFa;
      source.queued();
      leaves = await b.leaveRequests();
    } on FamilyFailure catch (e) {
      formError = e.messageFa;
    } on SyncFailure catch (e) {
      formError = e.code?.wire == 'queue_full'
          ? 'صف ارسال پر است — پیش از ثبت تازه، اتصال را برقرار کنید'
          : 'ذخیره ناموفق بود';
    }
    busy = false;
    _emit();
    return res;
  }

  /// The form was closed without sending: forget its error.
  void clearForm() {
    formError = null;
    _emit();
  }

  @override
  void dispose() {
    _disposed = true;
    source.changed.removeListener(_reload);
    super.dispose();
  }
}
