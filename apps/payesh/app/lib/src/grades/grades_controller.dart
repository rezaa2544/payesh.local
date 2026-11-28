import 'package:flutter/foundation.dart';
import 'package:payesh_sync/payesh_sync.dart';

/// Where the grade data of the signed-in user comes from (row 74, wave 3). The production
/// source is the same encrypted local database + outbox + Gateway as attendance
/// (attendance_wiring.dart); tests pass an in-memory one.
abstract interface class GradeSource {
  /// The grade book for this user, or null when the device has no local database yet.
  Future<GradeBook?> gradeBookFor({required String role, required int uid});

  /// New ops were queued: send them soon (AutoSync.notifyEnqueued).
  void queued();

  /// Fires after local data changed (e.g. a pull finished); the open page re-reads.
  Listenable get changed;
}

/// State of the grade page: class list → (subject, term) sheet → save. Same flow as the web
/// client's `#/grades` page; saving never needs the network.
class GradesController extends ChangeNotifier {
  GradesController({
    required this.source,
    required this.role,
    required this.uid,
  }) {
    source.changed.addListener(_reload);
  }

  final GradeSource source;
  final String role;
  final int uid;

  GradeBook? _book;
  bool _disposed = false;

  bool loading = true;
  bool busy = false;
  String? error;
  String? notice;
  List<AttendanceClass> classes = const [];

  /// Row 204: a field school (رشته‌محور) — «پایه / رشته», never «کلاس».
  bool field = true;
  List<GradeSubject> subjects = const [];
  AttendanceClass? open;
  GradeSubject? subject;
  GradeTerm term = GradeTerm.first;
  List<GradeEntry> sheet = const [];

  /// Field text per student as typed (only fields the user touched). For a modular subject
  /// this is the competency (1..3), for a descriptive one the level text.
  final Map<int, String> draft = {};

  /// Row 197 Q08: the continuous score (0..5) per student as typed, modular subjects only.
  final Map<int, String> draftCont = {};

  /// Row 197 Q08: the five modules + course result per student (modular subject only).
  Map<int, ModuleResult> modules = const {};

  GradeScheme get scheme => subject?.scheme ?? GradeScheme.numeric;

  /// Row 197 Q13 (F40): the manager's «امتحان نهایی کشوری» mark of a «پایانی» sheet (null =
  /// untouched — what is stored stays).
  bool? national;

  /// The «نهایی کشوری» box is offered: manager, numeric subject, «پایانی».
  bool get canMarkNational =>
      (_book?.role ?? role) == 'manager' &&
      scheme == GradeScheme.numeric &&
      term == GradeTerm.finalTerm;

  /// A national score can be edited (manager only).
  bool get canEditNational => (_book?.role ?? role) == 'manager';

  /// The box as shown: the toggle, else whether the sheet already holds national scores.
  bool get nationalShown => national ?? sheet.any((e) => e.national);

  void setNational(bool v) {
    national = v;
    notice = null;
    _emit();
  }

  /// Student whose field was refused by the last save (highlighted on the sheet).
  int? invalid;

  /// Text shown in a student's field: the draft, else the stored score.
  String valueOf(GradeEntry e) => draft[e.studentId] ?? storedOf(e);

  /// What is stored for the main field of [e] in the current scheme.
  String storedOf(GradeEntry e) => switch (scheme) {
    GradeScheme.numeric =>
      e.absent == 'unexcused'
          ? 'غ'
          : e.absent == 'excused'
          ? 'م'
          : (e.score == null ? '' : '${e.score}'),
    GradeScheme.descriptive => e.level ?? '',
    GradeScheme.modular => e.competency == null ? '' : '${e.competency}',
  };

  /// Row 197 Q08: the continuous field of [e] (draft, else stored).
  String contOf(GradeEntry e) =>
      draftCont[e.studentId] ?? (e.continuous == null ? '' : '${e.continuous}');

  /// Fields whose text differs from what is stored (not yet validated).
  int get changes => sheet.where((e) {
    final d = draft[e.studentId];
    final m = draftCont[e.studentId];
    final main = d != null && d.trim().isNotEmpty && d.trim() != storedOf(e);
    final cont =
        m != null &&
        m.trim().isNotEmpty &&
        m.trim() != (e.continuous == null ? '' : '${e.continuous}');
    return main || cont;
  }).length;

  /// A modular subject is graded per module, any other per نوبت.
  void _fitTerm() {
    final terms = GradeTerm.of(scheme);
    if (!terms.contains(term)) term = terms.first;
  }

  void _emit() {
    if (!_disposed) notifyListeners();
  }

  Future<void> load() async {
    loading = true;
    error = null;
    _emit();
    try {
      final b = _book ??= await source.gradeBookFor(role: role, uid: uid);
      if (b == null) {
        error = 'پایگاه محلی هنوز آماده نیست';
      } else {
        classes = await b.classes();
        field = await engineFieldBased(b.engine);
        subjects = await b.subjects();
        // web `S.gradeSel`: the first class is selected from the start (no class list)
        if (open != null && !classes.any((k) => k.id == open!.id)) open = null;
        if (open == null && classes.isNotEmpty) {
          open = classes.first;
          subject = await b.defaultSubject(open!.id);
        }
        if (open != null) await _loadSheet();
      }
    } on GradeFailure catch (e) {
      error = e.messageFa;
    } on Object {
      error = 'خواندن دادهٔ محلی ناموفق بود';
    }
    loading = false;
    _emit();
  }

  void _reload() {
    if (!busy && !_disposed) load();
  }

  Future<void> _loadSheet() async {
    final s = subject;
    final c = open;
    if (s == null || c == null) {
      sheet = const [];
      return;
    }
    _fitTerm();
    sheet = await _book!.sheet(classId: c.id, subjectId: s.id, term: term);
    draft.removeWhere((sid, _) => !sheet.any((e) => e.studentId == sid));
    draftCont.removeWhere((sid, _) => !sheet.any((e) => e.studentId == sid));
    modules = s.scheme == GradeScheme.modular
        ? await _book!.moduleResults(classId: c.id, subjectId: s.id)
        : const {};
  }

  Future<void> _select(Future<void> Function() change) async {
    if (_book == null) return;
    notice = null;
    error = null;
    invalid = null;
    busy = true;
    _emit();
    try {
      await change();
      await _loadSheet();
    } on GradeFailure catch (e) {
      error = e.messageFa;
    }
    busy = false;
    _emit();
  }

  Future<void> openClass(AttendanceClass c) => _select(() async {
    open = c;
    draft.clear();
    national = null;
    draftCont.clear();
    subject = await _book!.defaultSubject(c.id);
  });

  /// Web «نمایش» (`grade-reload`): class, subject and term at once; the draft is dropped.
  Future<void> show(AttendanceClass c, GradeSubject? s, GradeTerm t) =>
      _select(() async {
        open = c;
        subject = s ?? await _book!.defaultSubject(c.id);
        term = t;
        draft.clear();
        national = null;
        draftCont.clear();
      });

  Future<void> chooseSubject(GradeSubject s) => _select(() async {
    subject = s;
    draft.clear();
    national = null;
    draftCont.clear();
  });

  Future<void> chooseTerm(GradeTerm t) => _select(() async {
    term = t;
    draft.clear();
    national = null;
    draftCont.clear();
  });

  void closeClass() {
    open = null;
    sheet = const [];
    draft.clear();
    national = null;
    draftCont.clear();
    error = null;
    invalid = null;
    _emit();
  }

  void edit(int studentId, String text) {
    draft[studentId] = text;
    notice = null;
    if (invalid == studentId) invalid = null;
    _emit();
  }

  /// Row 197 Q08: the continuous score of a module.
  void editCont(int studentId, String text) {
    draftCont[studentId] = text;
    notice = null;
    if (invalid == studentId) invalid = null;
    _emit();
  }

  /// Writes the changed grades locally and queues them; the badge shows them until the Gateway
  /// confirms. Returns null when refused (the message is in [error]).
  Future<GradeSaveResult?> save() async {
    final b = _book;
    final c = open;
    final s = subject;
    if (b == null || c == null || s == null || busy) return null;
    busy = true;
    error = null;
    invalid = null;
    _emit();
    GradeSaveResult? res;
    try {
      res = await b.save(
        classId: c.id,
        subjectId: s.id,
        term: term,
        inputs: Map.of(draft),
        continuous: Map.of(draftCont),
        national: canMarkNational ? national : null,
      );
      draft.clear();
      draftCont.clear();
      national = null;
      notice = res.messageFa;
      if (res.written > 0) source.queued();
      await _loadSheet();
    } on GradeFailure catch (e) {
      error = e.messageFa;
      if (const {
            GradeError.badScore,
            GradeError.badLevel,
            GradeError.badModule,
            GradeError.nationalReadonly,
          }.contains(e.kind) &&
          e.detail is int) {
        invalid = e.detail! as int;
        final who = sheet.where((x) => x.studentId == invalid);
        if (who.isNotEmpty) error = '${e.messageFa}: ${who.first.name}';
      }
    } on SyncFailure catch (e) {
      error = e.code?.wire == 'queue_full'
          ? 'صف ارسال پر است — پیش از ثبت تازه، اتصال را برقرار کنید'
          : 'ذخیره ناموفق بود';
    }
    busy = false;
    _emit();
    return res;
  }

  @override
  void dispose() {
    _disposed = true;
    source.changed.removeListener(_reload);
    super.dispose();
  }
}
