// Row 128, wave W9 — `#/schedule` (web client/schedule.js `schedPage`): the weekly grid per
// grade + branch for the manager (slot form, clashes + suggested moves, substitutions, bells,
// work days, generator), the teacher's own teaching / home class, and the read-only view of a
// student or a parent's child. Every write is local-first through Timetable (queue first).
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../pulse/pulse.dart';
import '../pulse/web.dart';
import '../school/school_source.dart';

String _fa(Object n) => '$n'.replaceAllMapped(
  RegExp('[0-9]'),
  (m) => '۰۱۲۳۴۵۶۷۸۹'[int.parse(m[0]!)],
);

class ScheduleController extends SchoolController {
  ScheduleController({
    required super.source,
    required super.role,
    required super.uid,
  });

  TimetableView? view;

  /// Row 166: this week's shift of a rotating school (shown above the grid), or null.
  String? weekShiftFa;
  String? grade;
  String? branch;

  /// ردیف ۱۹۵: کلاسِ انتخاب‌شده در مدرسهٔ کلاس‌محور.
  int? classId;
  int? homeClass;
  int? child;

  /// Clash rows whose suggestions are open (web `sched-conf-sug` toggles a box).
  final Set<int> openSuggestions = {};
  final Map<int, List<(int, int)>> suggestions = {};

  Timetable get _t => Timetable(db!);

  @override
  Future<void> read(SchoolRecords db) async {
    view = await Timetable(db).view(
      grade: grade,
      branch: branch,
      classId: classId,
      homeClass: homeClass,
      child: child,
    );
    weekShiftFa = await Timetable(db).weekShift();
    for (final id in openSuggestions) {
      suggestions[id] = await Timetable(db).suggest(id);
    }
  }

  void pickCohort({String? grade, String? branch}) {
    if (grade != null && grade != this.grade) {
      this.grade = grade;
      this.branch = null; // web: a new grade starts at its first branch
    }
    if (branch != null) this.branch = branch;
    load();
  }

  void pickClass(int? id) {
    classId = id;
    load();
  }

  void pickHome(int? id) {
    homeClass = id;
    load();
  }

  /// `sched-class` (web): the parent's child whose class is shown.
  void pickChild(int id) {
    child = id;
    load();
  }

  Future<void> toggleSuggestions(int id) async {
    if (!openSuggestions.remove(id)) {
      openSuggestions.add(id);
      if (db != null) suggestions[id] = await _t.suggest(id);
    }
    emit();
  }

  Future<RecordWrite?> move(int id, int day, int period) =>
      run((db) => Timetable(db).move(id, day, period));

  Future<List<TeacherOption>> teachers(
    int day,
    int period,
    int? except, {
    Set<int>? atoms,
    Set<int>? exceptIds,
  }) => _t.teachers(
    day: day,
    period: period,
    exceptSlot: except,
    atoms: atoms,
    exceptIds: exceptIds,
  );
  Future<List<(int, String)>> subjects() => _t.subjects();
  Future<List<(int, String)>> rooms() => _t.rooms();
  Future<List<int>> workDays() => _t.workDays();
  Future<List<Bell>> lessons() => _t.lessons();
  Future<List<BellDraft>> bellDraft({String? shift}) =>
      _t.bellDraft(shift: shift);

  /// Row 166: rotating shift (the whole school: a morning week, then an afternoon week).
  Future<bool> rotating() => _t.rotating();
  Future<Rotation> rotation() => _t.rotation();
  Future<String?> weekShift() => _t.weekShift();
  Future<RecordWrite?> saveRotatingBells({
    required List<BellDraft> morning,
    required List<BellDraft> afternoon,
    required String first,
    String? start,
  }) => run(
    (db) => Timetable(db).saveRotatingBells(
      morning: morning,
      afternoon: afternoon,
      first: first,
      start: start,
    ),
    form: true,
  );
  Future<GenResult?> generate() async {
    try {
      return await _t.generate();
    } on RecordFailure catch (e) {
      error = e.messageFa;
      emit();
      return null;
    }
  }

  Future<RecordWrite?> saveSlot(SlotDraft d) =>
      run((db) => Timetable(db).saveSlot(d), form: true);
  Future<RecordWrite?> saveCell(CellDraft d) =>
      run((db) => Timetable(db).saveCell(d), form: true);
  Future<RecordWrite?> deleteCell(Iterable<int> ids) =>
      run((db) => Timetable(db).deleteCell(ids), form: true);
  Future<RecordWrite?> deleteSlot(int id) =>
      run((db) => Timetable(db).deleteSlot(id), form: true);
  Future<RecordWrite?> saveSub(int slot, String iso, int? teacher) =>
      run((db) => Timetable(db).saveSub(slot, iso, teacher), form: true);
  Future<RecordWrite?> deleteSubsOf(int slot) =>
      run((db) => Timetable(db).deleteSubsOf(slot), form: true);
  Future<RecordWrite?> deleteSub(int id) =>
      run((db) => Timetable(db).deleteSub(id));
  Future<RecordWrite?> saveWorkdays(Iterable<int> days) =>
      run((db) => Timetable(db).saveWorkdays(days), form: true);
  Future<RecordWrite?> saveBells(List<BellDraft> rows) =>
      run((db) => Timetable(db).saveBells(rows), form: true);
  Future<RecordWrite?> applyGenerated(GenResult g) =>
      run((db) => Timetable(db).applyGenerated(g), form: true);

  /// `sched-teacher-add` → form `sched-teacher`.
  Future<RecordWrite?> addTeacher(String name) =>
      run((db) => Timetable(db).addTeacher(name), form: true);

  /// `sched-room-add` → form `sched-room` (also listed under classes/rooms).
  Future<RecordWrite?> addRoom(String name) =>
      run((db) => ClassBook(db).saveRoom(name: name), form: true);

  /// `sched-subject-add` → form `subject`.
  Future<RecordWrite?> addSubject(String name) => run(
    (db) => ClassBook(db).saveSubject(name: name, workshop: false),
    form: true,
  );
}

class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final ScheduleController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  ScheduleController get c => widget.controller;
  final _dayScroll = ScrollController();
  final _dayTick = ValueNotifier<int>(0);

  @override
  void initState() {
    super.initState();
    c.load();
  }

  @override
  void dispose() {
    _dayScroll.dispose();
    _dayTick.dispose();
    super.dispose();
  }

  Future<void> _open(Widget page) async {
    await openPanel<void>(context, (_) => page);
    c.clearForm();
    await c.load();
  }

  Future<void> _openSlot(TimetableView v, int day, int period) async {
    final cell = v.cellRows(day, period);
    final s = v.current(day, period);
    await _open(
      SlotFormPage(
        controller: c,
        grade: v.grade,
        branch: v.branch,
        classId: s?.classId ?? cell.firstOrNull?.classId ?? v.cohortClassId,
        classBased: v.classBased,
        className: v.classBased
            ? [
                    for (final o in v.classOptions)
                      if (o.$1 == v.classId) o.$2,
                  ].firstOrNull ??
                  ''
            : '',
        cell: cell,
        day: day,
        period: period,
        subs: [
          for (final x in v.subs)
            if (cell.any((r) => r.id == x.slotId)) x,
        ],
      ),
    );
  }

  Future<void> _deleteSub(Sub x) async {
    final ok = await confirmAction(
      context,
      prefix: 'sch',
      title: 'حذف جابه‌جای',
      message:
          'جابه‌جای ${x.slotLabel} (تاریخ ${JalaliDate.fromIso(x.date)?.jdate ?? x.date}) حذف شود؟',
    );
    if (ok) await c.deleteSub(x.id);
  }

  /// `<label class="field grow"><span>…</span><select class="input">`.
  Widget _dropdown<T>(
    String key,
    String label,
    T value,
    List<(T, String)> items,
    ValueChanged<T?> onChanged,
  ) => WebField(
    label: label,
    child: FieldBox(
      width: kFieldText,
      child: DropdownButtonFormField<T>(
        key: Key(key),
        initialValue: items.any((i) => i.$1 == value) ? value : null,
        isExpanded: true,
        isDense: true,
        style: TextStyle(
          fontSize: 15,
          color: Web.ink,
          fontFamily: PayeshTokens.fontFamily,
          package: PayeshTokens.fontPackage,
        ),
        decoration: webInput(),
        items: [
          for (final (v, l) in items)
            DropdownMenuItem<T>(value: v, child: Text(l)),
        ],
        onChanged: onChanged,
      ),
    ),
  );

  Widget? _clashes(TimetableView v) {
    if (c.role != 'manager') {
      if (v.clashes.isEmpty) return null;
      return WebCard(
        key: const Key('sch-my-clashes'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '⚠️ ${_fa(v.clashes.length)} تداخل ساعتی شما در برنامه',
              style: Web.b.copyWith(color: Web.amber),
            ),
            const SizedBox(height: 4),
            Text(
              v.clashes
                  .map((x) => '${schedDayFa[x.day]} زنگ ${_fa(x.period)}')
                  .join(' · '),
              style: Web.small,
            ),
            const SizedBox(height: 4),
            Text('جابه‌جایی را مدیر انجام می‌دهد.', style: Web.small),
          ],
        ),
      );
    }
    if (v.clashes.isEmpty) {
      return const WebCard(
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: WebBadge(
            '✅ بدون تداخل — همهٔ زنگ‌ها آزاد است',
            key: Key('sch-noclash'),
            tone: WebTone.green,
          ),
        ),
      );
    }
    return WebCard(
      key: const Key('sch-clashes'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '⚠️ ${_fa(v.clashes.length)} تداخل در برنامهٔ هفتگی',
            style: Web.b.copyWith(color: Web.red),
          ),
          const SizedBox(height: 6),
          for (final x in v.clashes)
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: Web.card,
                border: Border.all(color: Web.line),
                borderRadius: BorderRadius.circular(8),
              ),
              child: DefaultTextStyle.merge(
                style: const TextStyle(fontSize: 13),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text:
                                '${x.kind == 'teacher' ? 'دبیر' : 'پایه و رشته'}: ${x.who}',
                            style: Web.b,
                          ),
                          TextSpan(
                            text:
                                ' — ${schedDayFa[x.day]} زنگ ${_fa(x.period)}: '
                                '${x.rows.map((r) => x.kind == 'teacher' ? r.group : r.subject).join(' و ')}',
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 6),
                    WebWrap(
                      spacing: 8,
                      runSpacing: 6,
                      children: [
                        for (final r in x.rows)
                          WebWrap(
                            spacing: 6,
                            runSpacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                '${x.kind == 'teacher' ? 'زنگ «${r.group.isEmpty ? '—' : r.group}»' : 'درس «${r.subject}»'}:',
                                style: TextStyle(color: Web.muted),
                              ),
                              WebBtn(
                                '🔎 پیشنهاد جایِ آزاد',
                                key: Key('sch-sug-${x.kind}-${r.id}'),
                                kind: WebBtnKind.ghost,
                                onPressed: () => c.toggleSuggestions(r.id),
                              ),
                              if (c.openSuggestions.contains(r.id))
                                if ((c.suggestions[r.id] ?? const []).isEmpty)
                                  Text(
                                    'جایِ آزاد پیدا نشد — یک زنگ را دستی خالی کنید.',
                                    style: TextStyle(color: Web.red),
                                  )
                                else
                                  for (final (d, p) in c.suggestions[r.id]!)
                                    WebBtn(
                                      'جابه‌جایی به ${schedDayFa[d]} زنگ ${_fa(p)}',
                                      key: Key(
                                        'sch-move-${x.kind}-${r.id}-$d-$p',
                                      ),
                                      onPressed: c.busy
                                          ? null
                                          : () => c.move(r.id, d, p),
                                    ),
                            ],
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  /// web `.timetable`: `grid-template-columns:74px repeat(N,minmax(112px,1fr))`, gap 6,
  /// min-width 640; `.tt-head` muted 12.5px; `.tt-cell` 1px line, radius 10, min-height 52,
  /// dashed + transparent when empty.
  Widget _grid(TimetableView v) {
    final showTeacher = c.role != 'teacher' || c.homeClass != null;
    Widget head(Widget child) => Padding(
      padding: const EdgeInsets.all(4.8),
      child: DefaultTextStyle.merge(
        style: TextStyle(fontSize: 12.5, color: Web.muted),
        textAlign: TextAlign.center,
        child: Center(child: child),
      ),
    );
    Widget slotLine(String label, Slot? x) => x == null
        ? Text('$label: —', style: Web.small.copyWith(color: Web.muted))
        : Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '$label: ${x.subject}',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  fontSize: 12,
                ),
              ),
              Text(
                showTeacher ? x.teacher : x.group,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Web.small,
              ),
              if (x.room.isNotEmpty)
                Text(
                  '🏫 ${x.room}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11.5, color: Web.muted),
                ),
            ],
          );
    Widget cell(int d, Bell b, {bool fit = false}) {
      final p = b.order.toInt();
      final tap = v.canEdit && !c.busy ? () => _openSlot(v, d, p) : null;
      final format = v.cellFormat(d, p);
      Widget body;
      var empty = false;
      if (format == 'idle') {
        empty = true;
        body = Container(
          key: const Key('sch-idle'),
          decoration: BoxDecoration(
            color: Web.soft,
            borderRadius: BorderRadius.circular(8),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 5),
          child: Text(
            'بیکار',
            style: Web.small.copyWith(
              color: Web.muted,
              fontWeight: FontWeight.w700,
            ),
          ),
        );
      } else if (format == 'split') {
        final rows = v.cellRows(d, p);
        Slot? half(String part) =>
            rows.where((s) => s.part == part).firstOrNull;
        body = Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'تک‌زنگ',
              style: TextStyle(
                fontSize: 10.5,
                color: Web.muted,
                fontWeight: FontWeight.w700,
              ),
            ),
            slotLine('نیمهٔ ۱', half('h1')),
            const SizedBox(height: 2),
            const Divider(height: 1, thickness: 0.7),
            const SizedBox(height: 2),
            slotLine('نیمهٔ ۲', half('h2')),
          ],
        );
      } else if (format == 'rotation') {
        final s = v.current(d, p);
        final other = v.otherWeek(d, p);
        empty = s == null;
        body = s == null
            ? Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '🔁 چرخش هفته‌ای',
                    style: TextStyle(
                      fontSize: 10.5,
                      color: Web.muted,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    'هفتهٔ جاری: —',
                    style: Web.small.copyWith(color: Web.muted),
                  ),
                  if (other != null)
                    Text(
                      'هفتهٔ بعد: ${other.subject}',
                      style: Web.small.copyWith(color: Web.muted),
                    ),
                ],
              )
            : Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '🔁 چرخش هفته‌ای',
                    style: TextStyle(
                      fontSize: 10.5,
                      color: Web.muted,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    s.subject,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                  Text(showTeacher ? s.teacher : s.group, style: Web.small),
                  if (s.room.isNotEmpty)
                    Text(
                      '🏫 ${s.room}',
                      style: TextStyle(fontSize: 12.5, color: Web.muted),
                    ),
                  if (other != null)
                    Text(
                      'هفتهٔ بعد: ${other.subject}',
                      style: Web.small.copyWith(color: Web.muted),
                    ),
                  if (s.subToday != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: WebBadge('🔁 ${s.subToday}', tone: WebTone.amber),
                    ),
                ],
              );
      } else {
        final s = v.at(d, p);
        empty = s == null;
        body = s == null
            ? Text(v.canEdit ? '+ افزودن' : '—', style: Web.small)
            : Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    s.subject,
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                  Text(showTeacher ? s.teacher : s.group, style: Web.small),
                  if (s.room.isNotEmpty)
                    Text(
                      '🏫 ${s.room}',
                      style: TextStyle(fontSize: 12.5, color: Web.muted),
                    ),
                  if (s.subToday != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: WebBadge('🔁 ${s.subToday}', tone: WebTone.amber),
                    ),
                  if (s.queued)
                    Icon(
                      Icons.schedule,
                      size: 14,
                      color: Web.muted,
                      semanticLabel: 'در صف ارسال',
                    ),
                ],
              );
      }
      final content = fit || format != 'full'
          ? FittedBox(fit: BoxFit.scaleDown, child: body)
          : body;
      return _TtCell(
        key: Key('sch-cell-$d-$p'),
        empty: empty,
        onTap: tap,
        /* گوشی (F18): ردیف‌ها هم‌قدند؛ محتوای بلندتر کوچک می‌شود، بیرون نمی‌زند */
        child: content,
      );
    }

    Widget bellHead(Bell b) => head(
      Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          WebBadge('زنگ ${_fa(b.order.toInt())}', tone: WebTone.purple),
          if (b.start.isNotEmpty) ...[
            const SizedBox(height: 2),
            Directionality(
              textDirection: TextDirection.ltr,
              child: Text(
                '${b.start}${b.end.isEmpty ? '' : ' – ${b.end}'}',
                style: Web.small,
                textAlign: TextAlign.center,
              ),
            ),
          ],
        ],
      ),
    );

    final rows = <Widget>[
      WebEqualRow(
        gap: 6,
        firstWidth: 74,
        children: [
          head(const SizedBox.shrink()),
          for (final d in v.days)
            head(Text(schedDayFa[d], style: Web.b.copyWith(fontSize: 12.5))),
        ],
      ),
      for (final b in v.periods)
        WebEqualRow(
          gap: 6,
          firstWidth: 74,
          children: [bellHead(b), for (final d in v.days) cell(d, b)],
        ),
    ];
    final grid = Column(
      key: const Key('sch-grid'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (i, r) in rows.indexed) ...[
          if (i > 0) const SizedBox(height: 6),
          r,
        ],
      ],
    );
    final minW = math.max(640.0, 74 + v.days.length * (112 + 6.0));
    return LayoutBuilder(
      builder: (context, box) => box.maxWidth >= minW
          ? grid
          : _narrowGrid(v, head, bellHead, (d, b) => cell(d, b, fit: true)),
    );
  }

  /// ردیف ۱۹۷ (Q13 / F9، F18): روی گوشی جدول جا نمی‌شود — ستون «زنگ» ثابت می‌ماند و فقط
  /// ستون‌های روز افقی می‌روند (پیش‌تر ستون زنگ هم با کشیدن می‌رفت)، و بالای جدول فلش
  /// «روز قبل / روز بعد» با نام روزهای دیده‌شده هست (پیش‌تر هیچ نشانه‌ای از روزهای دیگر نبود).
  static const double _ttCol = 112, _ttGap = 6, _ttBell = 74;
  static const double _ttHead = 34, _ttRow = 100;

  Widget _narrowGrid(
    TimetableView v,
    Widget Function(Widget) head,
    Widget Function(Bell) bellHead,
    Widget Function(int, Bell) cell,
  ) {
    const step = _ttCol + _ttGap;
    Widget fixedRow(Widget child) => SizedBox(height: _ttRow, child: child);
    final bells = Column(
      key: const Key('sch-bell-col'),
      children: [
        const SizedBox(height: _ttHead),
        for (final b in v.periods) ...[
          const SizedBox(height: _ttGap),
          fixedRow(FittedBox(fit: BoxFit.scaleDown, child: bellHead(b))),
        ],
      ],
    );
    Widget dayRow(double height, Widget Function(int d) of) => SizedBox(
      height: height,
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final d in v.days)
            Padding(
              padding: const EdgeInsetsDirectional.only(start: _ttGap),
              child: SizedBox(width: _ttCol, child: of(d)),
            ),
        ],
      ),
    );
    final days = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        dayRow(
          _ttHead,
          (d) =>
              head(Text(schedDayFa[d], style: Web.b.copyWith(fontSize: 12.5))),
        ),
        for (final b in v.periods) ...[
          const SizedBox(height: _ttGap),
          dayRow(_ttRow, (d) => cell(d, b)),
        ],
      ],
    );
    final total = v.days.length;
    return Column(
      key: const Key('sch-grid'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ListenableBuilder(
          listenable: Listenable.merge([_dayScroll, _dayTick]),
          builder: (context, _) {
            final pos = _dayScroll.hasClients ? _dayScroll.position : null;
            if (pos == null || !pos.hasContentDimensions) {
              /* first frame: the scroller is not attached yet — rebuild once it is */
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted) _dayTick.value++;
              });
            }
            final ok = pos != null && pos.hasContentDimensions;
            final off = ok ? pos.pixels : 0.0;
            final max = ok ? pos.maxScrollExtent : 0.0;
            final view = ok ? pos.viewportDimension : step * 2;
            final first = (off / step).round().clamp(0, total - 1);
            final shown = math.max(1, (view / step).floor());
            final last = math.min(total - 1, first + shown - 1);
            void go(int dir) {
              if (!_dayScroll.hasClients) return;
              final p = _dayScroll.position;
              _dayScroll.animateTo(
                (p.pixels + dir * step).clamp(0.0, p.maxScrollExtent),
                duration: const Duration(milliseconds: 220),
                curve: Curves.easeOut,
              );
            }

            return Row(
              children: [
                IconButton(
                  key: const Key('sch-day-prev'),
                  tooltip: 'روز قبل',
                  icon: const Icon(Icons.arrow_back),
                  onPressed: ok && off > 0.5 ? () => go(-1) : null,
                ),
                Expanded(
                  child: Text(
                    first == last
                        ? schedDayFa[v.days[first]]
                        : '${schedDayFa[v.days[first]]} تا ${schedDayFa[v.days[last]]}'
                              ' — ${_fa(total)} روز؛ برای روزهای دیگر بکشید یا فلش بزنید',
                    key: const Key('sch-day-range'),
                    style: Web.small,
                    textAlign: TextAlign.center,
                  ),
                ),
                IconButton(
                  key: const Key('sch-day-next'),
                  tooltip: 'روز بعد',
                  icon: const Icon(Icons.arrow_forward),
                  onPressed: ok && off < max - 0.5 ? () => go(1) : null,
                ),
              ],
            );
          },
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: _ttBell, child: bells),
            Expanded(
              child: SingleChildScrollView(
                key: const Key('sch-day-scroll'),
                controller: _dayScroll,
                scrollDirection: Axis.horizontal,
                child: days,
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _subsList(TimetableView v) => Container(
    margin: const EdgeInsets.only(top: 10),
    padding: const EdgeInsets.only(top: 8),
    decoration: BoxDecoration(
      border: Border(top: BorderSide(color: Web.line)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          v.classBased
              ? '🔁 جابه‌جای‌های موقت این کلاس'
              : '🔁 جابه‌جای‌های موقت این پایه و رشته',
          style: Web.b.copyWith(fontSize: 12.5),
        ),
        const SizedBox(height: 4),
        for (final x in v.subs)
          Padding(
            key: Key('sch-sub-${x.id}'),
            padding: const EdgeInsets.only(bottom: 4),
            child: WebWrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text.rich(
                  TextSpan(
                    style: const TextStyle(fontSize: 12.5, height: 2.3),
                    children: [
                      TextSpan(
                        text: '${Web.jdate(x.date)} — ${x.slotLabel} — ',
                      ),
                      TextSpan(text: x.teacher, style: Web.b),
                      const TextSpan(text: ' '),
                    ],
                  ),
                ),
                InkWell(
                  key: Key('sch-sub-del-${x.id}'),
                  onTap: c.busy ? null : () => _deleteSub(x),
                  child: Text(
                    'حذف',
                    style: TextStyle(
                      color: Web.red,
                      fontWeight: FontWeight.w600,
                      fontSize: 12.5,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    ),
  );

  /// Row 172: web `schedPage()` exactly — pageHead (title, «پایه · رشته», «📅 روزهای فعال»
  /// «⏱️ تنظیم زنگ‌ها» «⚙️ تولید خودکار»), the cohort picker card, «نمای من», the clash card,
  /// the timetable card (with the 💡 line and the temporary-swap list).
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) {
      final v = c.view;
      final mgr = c.role == 'manager';
      final clashes = v == null ? null : _clashes(v);
      return SchoolPage(
        prefix: 'sch',
        title: v?.title ?? 'برنامهٔ هفتگی',
        controller: c,
        sync: widget.sync,
        onRetry: widget.onRetry,
        body: const SizedBox.shrink(),
        sub: v?.sub,
        headActions: [
          if (mgr) ...[
            WebBtn(
              '📅 روزهای فعال',
              key: const Key('sch-workdays'),
              kind: WebBtnKind.primary,
              onPressed: () => _open(WorkdaysPage(controller: c)),
            ),
            WebBtn(
              '⏱️ تنظیم زنگ‌ها',
              key: const Key('sch-bells'),
              kind: WebBtnKind.primary,
              onPressed: () => _open(BellsPage(controller: c)),
            ),
          ],
          if (v != null && v.canEdit)
            WebBtn(
              '⚙️ تولید خودکار',
              key: const Key('sch-gen'),
              onPressed: () => _open(GeneratorPage(controller: c)),
            ),
        ],
        children: v == null
            ? const []
            : [
                // row 166: rotating shift — this week's bells (flips every Saturday)
                if (c.weekShiftFa case final w?)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: WebBadge(
                        'شیفت چرخشی — این هفته: $w',
                        key: const Key('sch-week-shift'),
                        tone: WebTone.purple,
                      ),
                    ),
                  ),
                if (mgr && v.classBased)
                  WebCard.tight(
                    key: const Key('sch-class-pick'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _dropdown<int>('sch-class', 'کلاس', v.classId ?? 0, [
                          for (final o in v.classOptions) o,
                          if (v.classOptions.isEmpty) (0, 'کلاسی تعریف نشده'),
                        ], (id) => c.pickClass(id == 0 ? null : id)),
                        const SizedBox(height: 7),
                        Text(
                          'مدرسهٔ کلاس‌محور: برنامه برای هر کلاسِ ثابت جدا چیده می‌شود'
                          '${v.homeRoom.isEmpty ? '' : ' · اتاق: ${v.homeRoom}'}'
                          '${v.homeroom.isEmpty ? '' : ' · دبیر پایه: ${v.homeroom}'}',
                          key: const Key('sch-class-hint'),
                          style: Web.small,
                        ),
                      ],
                    ),
                  ),
                if (mgr && !v.classBased)
                  WebCard.tight(
                    key: const Key('sch-cohort'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Expanded(
                              child: _dropdown<String>(
                                'sch-grade',
                                'پایه',
                                v.grade,
                                [
                                  for (final g in v.grades) (g, g),
                                  if (v.grades.isEmpty) ('', 'پایه تعریف نشده'),
                                ],
                                (g) => c.pickCohort(grade: g),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _dropdown<String>(
                                'sch-branch',
                                'رشته',
                                v.branch,
                                [
                                  ('', '— بدون رشته —'),
                                  for (final b in v.branches) (b, b),
                                ],
                                (b) => c.pickCohort(branch: b ?? ''),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 7),
                        Text(
                          'مدرسهٔ رشته‌محور: برنامه برای این پایه و رشته چیده می‌شود؛ کلاس/کارگاهِ هر زنگ را شما در همین برنامه تعیین می‌کنید.',
                          style: Web.small,
                        ),
                      ],
                    ),
                  ),
                if (c.role == 'teacher' && v.homeClasses.isNotEmpty)
                  WebCard.tight(
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            'نمای من',
                            style: Web.b.copyWith(fontSize: 12.5),
                          ),
                        ),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 260),
                          child: FieldBox(
                            width: kFieldText,
                            label: 'نمای من',
                            child: DropdownButtonFormField<int>(
                              key: const Key('sch-home'),
                              initialValue: c.homeClass ?? 0,
                              isExpanded: true,
                              isDense: true,
                              decoration: webInput(),
                              items: [
                                const DropdownMenuItem(
                                  value: 0,
                                  child: Text('تدریس من'),
                                ),
                                for (final (id, n) in v.homeClasses)
                                  DropdownMenuItem(
                                    value: id,
                                    child: Text('سرپرستی: $n'),
                                  ),
                              ],
                              onChanged: (id) =>
                                  c.pickHome(id == null || id == 0 ? null : id),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (c.role == 'parent' && v.children.length > 1)
                  WebPills(
                    keyPrefix: 'sch-child',
                    tabs: [for (final (id, n) in v.children) ('$id', n)],
                    selected: '${c.child ?? v.children.first.$1}',
                    onSelected: (id) => c.pickChild(int.parse(id)),
                  ),
                if (mgr && v.classBased && v.classOptions.isEmpty)
                  WebCard(
                    key: const Key('sch-no-class'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'برای چیدن برنامه، ابتدا کلاس‌های ثابت (مثل «سوم الف») را در بخش «کلاس‌ها» تعریف کنید.',
                          style: Web.small,
                        ),
                        const SizedBox(height: 8),
                        WebBtn(
                          'تعریف کلاس',
                          key: const Key('sch-go-classes-c'),
                          kind: WebBtnKind.primary,
                          size: WebBtnSize.normal,
                          onPressed: () => PulseInline.go(context, 'classes'),
                        ),
                      ],
                    ),
                  ),
                if (mgr && !v.classBased && v.grades.isEmpty)
                  WebCard(
                    key: const Key('sch-no-grade'),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'برای چیدن برنامه، ابتدا پایه و رشته را در بخش «پایه و رشته» تعریف کنید.',
                          style: Web.small,
                        ),
                        const SizedBox(height: 8),
                        WebBtn(
                          'تعریف پایه و رشته',
                          key: const Key('sch-go-classes'),
                          kind: WebBtnKind.primary,
                          size: WebBtnSize.normal,
                          onPressed: () => PulseInline.go(context, 'classes'),
                        ),
                      ],
                    ),
                  )
                else ...[
                  ?clashes,
                  /* جدول برنامه «کارت کشیده» است نه کارت میسونری — تمام عرض صفحه را می‌گیرد تا همهٔ روزها در صفحه دیده شوند */
                  FlowWide(
                    child: WebCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          _grid(v),
                          if (v.canEdit)
                            Padding(
                              padding: EdgeInsets.only(top: 10),
                              child: Text(
                                '💡 روی خانه بزنید تا درس، دبیر و محل برگزاری را مشخص کنید. روزهای غیرفعال از جدول حذف شده‌اند.',
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: Web.muted,
                                  height: 2,
                                ),
                              ),
                            ),
                          if (v.canEdit && v.subs.isNotEmpty) _subsList(v),
                        ],
                      ),
                    ),
                  ),
                  if (v.slots.isEmpty && !v.canEdit)
                    WebCard(
                      child: Text(
                        'برنامهٔ هفتگی برای این پایه یا کاربر هنوز ثبت نشده است.',
                        style: Web.small,
                      ),
                    ),
                ],
              ],
      );
    },
  );
}

/// One `.tt-cell` (hover: soft background + primary border).
class _TtCell extends StatefulWidget {
  const _TtCell({
    super.key,
    required this.empty,
    required this.onTap,
    required this.child,
  });
  final bool empty;
  final VoidCallback? onTap;
  final Widget child;

  @override
  State<_TtCell> createState() => _TtCellState();
}

class _TtCellState extends State<_TtCell> {
  bool hover = false;

  @override
  Widget build(BuildContext context) {
    final on = hover && widget.onTap != null;
    final box = CustomPaint(
      foregroundPainter: widget.empty && !on ? _DashedBox(Web.line, 10) : null,
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7.2),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: on ? Web.soft : (widget.empty ? null : Web.card),
          border: widget.empty && !on
              ? null
              : Border.all(color: on ? Web.primary : Web.line),
          borderRadius: BorderRadius.circular(10),
        ),
        child: DefaultTextStyle.merge(
          style: const TextStyle(fontSize: 13),
          textAlign: TextAlign.center,
          child: widget.child,
        ),
      ),
    );
    if (widget.onTap == null) return box;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => hover = true),
      onExit: (_) => setState(() => hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: box,
      ),
    );
  }
}

/// CSS `border:1px dashed` around a rounded box.
class _DashedBox extends CustomPainter {
  const _DashedBox(this.color, this.radius);
  final Color color;
  final double radius;

  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(0.5),
          Radius.circular(radius),
        ),
      );
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    for (final m in path.computeMetrics()) {
      var d = 0.0;
      while (d < m.length) {
        canvas.drawPath(m.extractPath(d, math.min(d + 3, m.length)), paint);
        d += 6;
      }
    }
  }

  @override
  bool shouldRepaint(_DashedBox old) => old.color != color;
}

/// Asks for one name (forms `sched-teacher`, `sched-room`, and the short `subject` form).
Future<String?> _askName(
  BuildContext context, {
  required String key,
  required String title,
  required String label,
  required String hint,
}) => showDialog<String>(
  context: context,
  builder: (_) => _NameDialog(k: key, title: title, label: label, hint: hint),
);

class _NameDialog extends StatefulWidget {
  const _NameDialog({
    required this.k,
    required this.title,
    required this.label,
    required this.hint,
  });
  final String k;
  final String title;
  final String label;
  final String hint;

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  // owned by the dialog: it outlives the pop until the exit animation ends
  final t = TextEditingController();

  @override
  void dispose() {
    t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(widget.hint),
        const SizedBox(height: PayeshTokens.space2),
        FieldBox(
          child: TextField(
            key: Key('${widget.k}-name'),
            controller: t,
            autofocus: true,
            decoration: InputDecoration(
              labelText: widget.label,
              border: const OutlineInputBorder(),
            ),
          ),
        ),
      ],
    ),
    actions: [
      TextButton(
        key: Key('${widget.k}-cancel'),
        onPressed: () => Navigator.pop(context),
        child: const Text('انصراف'),
      ),
      FilledButton(
        key: Key('${widget.k}-ok'),
        onPressed: () => Navigator.pop(context, t.text),
        child: const Text('ثبت'),
      ),
    ],
  );
}

/// Form `slot` (`sched-slot`): day, bell, subject, teacher (busy marked), room; delete; and the
/// substitution block of an existing slot (`sub-save` / `sub-del`).
class SlotFormPage extends StatefulWidget {
  const SlotFormPage({
    super.key,
    required this.controller,
    required this.grade,
    required this.branch,
    required this.day,
    required this.period,
    this.classId,
    this.classBased = false,
    this.className = '',
    this.cell = const [],
    this.subs = const [],
  });
  final ScheduleController controller;

  /// ردیف ۱۹۵: زنگِ کلاسِ ثابت (کلاس‌محور) — محل اختیاری است (پیش‌فرض اتاق خود کلاس).
  final bool classBased;
  final String className;
  final String grade;
  final String branch;
  final int? classId;

  /// ردیف‌های همین خانه (روز × زنگ × همین گروه) — همهٔ فرمت‌ها.
  final List<Slot> cell;
  final int day;
  final int period;
  final List<Sub> subs;

  @override
  State<SlotFormPage> createState() => _SlotFormPageState();
}

/// وضعیت یک بلوک (زنگ کامل / نیمهٔ تک‌زنگ / هفتهٔ چرخشی).
class _Block {
  _Block({this.subject, this.teacher, this.room});
  int? subject;
  int? teacher;
  int? room;
}

class _SlotFormPageState extends State<SlotFormPage> {
  static const int addNew = -1;
  ScheduleController get c => widget.controller;
  late final int _originDay = widget.day;
  late final int _originPeriod = widget.period;
  late int day = widget.day;
  late int period = widget.period;

  Slot? _row(String part) =>
      widget.cell.where((s) => s.part == part).firstOrNull;

  late String format = widget.cell.any((s) => s.part == 'idle')
      ? 'idle'
      : widget.cell.any((s) => s.part == 'h1' || s.part == 'h2')
      ? 'split'
      : widget.cell.any((s) => s.part == 'w0' || s.part == 'w1')
      ? 'rotation'
      : 'full';

  late final blocks = <String, _Block>{
    'full': _Block(
      subject: _row('')?.subjectId,
      teacher: _row('')?.teacherId,
      room: _row('')?.roomId,
    ),
    'h1': _Block(
      subject: _row('h1')?.subjectId,
      teacher: _row('h1')?.teacherId,
      room: _row('h1')?.roomId,
    ),
    'h2': _Block(
      subject: _row('h2')?.subjectId,
      teacher: _row('h2')?.teacherId,
      room: _row('h2')?.roomId,
    ),
    'w0': _Block(
      subject: _row('w0')?.subjectId,
      teacher: _row('w0')?.teacherId,
      room: _row('w0')?.roomId,
    ),
    'w1': _Block(
      subject: _row('w1')?.subjectId,
      teacher: _row('w1')?.teacherId,
      room: _row('w1')?.roomId,
    ),
  };

  late final subDate = TextEditingController(
    text: widget.subs.isEmpty
        ? ''
        : (JalaliDate.fromIso(widget.subs.first.date)?.slash ?? ''),
  );
  late int? subTeacher = widget.subs.isEmpty
      ? null
      : widget.subs.first.teacherId;
  List<int> days = const [];
  List<Bell> bells = const [];
  List<(int, String)> subjects = const [];
  List<(int, String)> rooms = const [];
  final Map<String, List<TeacherOption>> teacherLists = {};
  int _gen = 0;

  Set<int> get _cellIds => {for (final r in widget.cell) r.id};

  Set<int> _atomsFor(String part) => switch (part) {
    'h1' => const {0, 2},
    'h2' => const {1, 3},
    'w0' => const {0, 1},
    'w1' => const {2, 3},
    _ => const {0, 1, 2, 3},
  };

  Iterable<String> get _visibleBlocks => switch (format) {
    'split' => const ['h1', 'h2'],
    'rotation' => const ['w0', 'w1'],
    'idle' => const [],
    _ => const ['full'],
  };

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    subDate.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    final g = ++_gen;
    final d = await c.workDays();
    final b = await c.lessons();
    final s = await c.subjects();
    final r = await c.rooms();
    final lists = <String, List<TeacherOption>>{};
    for (final part in _visibleBlocks) {
      lists[part] = await c.teachers(
        day,
        period,
        null,
        atoms: _atomsFor(part),
        exceptIds: _cellIds,
      );
    }
    if (!mounted || g != _gen) return;
    setState(() {
      days = d.isEmpty ? const [0, 1, 2, 3, 4, 5] : d;
      bells = b;
      subjects = s;
      rooms = r;
      teacherLists
        ..clear()
        ..addAll(lists);
    });
  }

  Future<void> _addSubject() async {
    final n = await _askName(
      context,
      key: 'slot-add-subject',
      title: 'درس جدید',
      label: 'نام درس',
      hint: 'درس به فهرست دروس هم اضافه می‌شود.',
    );
    if (n == null) return;
    final w = await c.addSubject(n);
    if (w != null) setState(() => _targetBlock().subject = w.id);
    await _refresh();
  }

  Future<void> _addTeacher() async {
    final n = await _askName(
      context,
      key: 'slot-add-teacher',
      title: 'دبیر جدید',
      label: 'نام و نام خانوادگی',
      hint: 'حساب دبیر با نقش «دبیر» ساخته می‌شود؛ شمارهٔ همراه، کد ملی و اطلاعات دیگر را بعداً در بخش کاربران تکمیل کنید.',
    );
    if (n == null) return;
    final w = await c.addTeacher(n);
    if (w != null) setState(() => _targetBlock().teacher = w.id);
    await _refresh();
  }

  Future<void> _addRoom() async {
    final n = await _askName(
      context,
      key: 'slot-add-room',
      title: 'محل برگزاری جدید',
      label: 'نام محل',
      hint: widget.classBased
          ? 'این محل در فهرست کلاس‌ها/محل‌ها نیز ذخیره می‌شود.'
          : 'این محل در فهرست محل‌های برگزاری نیز ذخیره می‌شود.',
    );
    if (n == null) return;
    final w = await c.addRoom(n);
    if (w != null) setState(() => _targetBlock().room = w.id);
    await _refresh();
  }

  /// بلوکی که دکمهٔ «＋ تازه» روی آن اثر می‌گذارد: تنها بلوکِ دیده‌شده، یا «full».
  /// برای فرمت‌های چندبلوکه، آخرین بلوکی که فوکوس داشته ثبت می‌شود (به‌سادگی full).
  String _targetKey = 'full';
  _Block _targetBlock() => blocks[_targetKey]!;

  Future<void> _delete() async {
    final ok = await confirmAction(
      context,
      prefix: 'slot',
      title: 'حذف زنگ',
      message:
          'همهٔ ردیف‌های این خانه در ${schedDayFa[day]} زنگ ${_fa(period)} (و جابه‌جای‌هایشان) حذف شوند؟',
    );
    if (!ok) return;
    final w = await c.deleteCell(widget.cell.map((s) => s.id));
    if (w != null && mounted) Navigator.pop(context);
  }

  Future<void> _saveSub() async {
    final j = JalaliDate.parse(subDate.text);
    if (j == null) {
      c.formError = 'تاریخ شمسی معتبر را وارد کنید';
      c.emit();
      return;
    }
    final full = _row('');
    if (full == null) return;
    final w = await c.saveSub(full.id, j.toIso(), subTeacher);
    if (w != null && mounted) Navigator.pop(context);
  }

  Future<void> _deleteSubs() async {
    final full = _row('');
    if (full == null) return;
    final w = await c.deleteSubsOf(full.id);
    if (w != null && mounted) Navigator.pop(context);
  }

  Widget _pick(
    String key,
    String label,
    int? value,
    List<(int?, String)> items,
    ValueChanged<int?> onChanged,
  ) => FieldBox(
    width: kFieldText,
    child: DropdownButtonFormField<int?>(
      key: Key(key),
      initialValue: items.any((i) => i.$1 == value) ? value : null,
      isExpanded: true,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
      items: [
        for (final (v, l) in items)
          DropdownMenuItem<int?>(
            value: v,
            child: Text(l, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: onChanged,
    ),
  );

  Widget _pickStr(
    String key,
    String label,
    String value,
    List<(String, String)> items,
    ValueChanged<String?> onChanged,
  ) => FieldBox(
    width: kFieldText,
    child: DropdownButtonFormField<String>(
      key: Key(key),
      initialValue: items.any((i) => i.$1 == value) ? value : null,
      isExpanded: true,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
      items: [
        for (final (v, l) in items)
          DropdownMenuItem<String>(value: v, child: Text(l)),
      ],
      onChanged: onChanged,
    ),
  );

  /// کلید پیک‌ها: بلوکِ «زنگ کامل» همان کلیدهای قدیمی وب/قدیمی‌تر را می‌گیرد
  /// (slot-f-subject …) تا تست‌ها و کاربران با الگوی قبلی بمانند؛ بلوک‌های
  /// تک‌زنگ/چرخشی پسوند خودشان را دارند.
  List<Widget> _blockPicks(String part, String label) {
    final pre = part == 'full' ? '' : '$part-';
    final b = blocks[part]!;
    final tList = teacherLists[part] ?? const <TeacherOption>[];
    return [
      _pick(
        'slot-f-${pre}subject',
        '$label — درس',
        b.subject,
        [(null, '— انتخاب درس —'), ...subjects, (addNew, '＋ تعریف درس تازه…')],
        (v) {
          if (v == addNew) {
            _targetKey = part;
            _addSubject();
          } else {
            setState(() => blocks[part]!.subject = v);
          }
        },
      ),
      _pick(
        'slot-f-${pre}teacher',
        '$label — دبیر',
        b.teacher,
        [
          (null, '— بدون دبیر —'),
          for (final t in tList)
            (
              t.id,
              '${t.busy ? '🔴' : '🟢'} ${t.name}${t.busy ? ' — در این ساعت مشغول' : ''}',
            ),
          (addNew, '＋ ثبت دبیر تازه…'),
        ],
        (v) {
          if (v == addNew) {
            _targetKey = part;
            _addTeacher();
          } else {
            setState(() => blocks[part]!.teacher = v);
          }
        },
      ),
      _pick(
        'slot-f-${pre}room',
        widget.classBased
            ? '$label — محل (اختیاری؛ پیش‌فرض اتاق خود کلاس)'
            : '$label — محل برگزاری (کلاس/کارگاه) *',
        b.room,
        [
          (
            null,
            _row(part) != null &&
                    _row(part)!.roomId == null &&
                    _row(part)!.room.isNotEmpty
                ? 'مکان قبلی: ${_row(part)!.room}'
                : (widget.classBased ? '— اتاق خود کلاس —' : '— انتخاب محل —'),
          ),
          ...rooms,
          (addNew, '＋ افزودن محل تازه…'),
        ],
        (v) {
          if (v == addNew) {
            _targetKey = part;
            _addRoom();
          } else {
            setState(() => blocks[part]!.room = v);
          }
        },
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final editing = widget.cell.isNotEmpty;
    final cohort = widget.classBased
        ? widget.className
        : '${widget.grade}${widget.branch.isEmpty ? '' : ' · ${widget.branch}'}';
    String blockLabel(String part) => switch (part) {
      'h1' => 'نیمهٔ ۱ زنگ',
      'h2' => 'نیمهٔ ۲ زنگ',
      'w0' => 'هفتهٔ زوج',
      'w1' => 'هفتهٔ فرد',
      _ => 'زنگ',
    };

    CellBlock cellBlock(String part) {
      final b = blocks[part]!;
      final row = _row(part);
      return CellBlock(
        subjectId: b.subject,
        teacherId: b.teacher,
        roomId: b.room,
        legacyRoom: row?.roomId == null ? (row?.room ?? '') : '',
      );
    }

    return SchoolForm(
      prefix: 'slot',
      title: editing
          ? 'ویرایش زنگ'
          /* ردیف ۱۹۷ (Q13 / F10): عنوان همراهِ «روز» و «زنگِ» انتخاب‌شده عوض می‌شود (مثل وب) */
          : 'افزودن درس — ${schedDayFa[day]} زنگ ${_fa(period)}',
      controller: c,
      submitLabel: 'ذخیرهٔ زنگ',
      onSubmit: () async {
        final full = _row('');
        final w = await c.saveCell(
          CellDraft(
            grade: widget.grade,
            branch: widget.branch,
            classId: widget.classId,
            day: day,
            period: period,
            format: format,
            full: cellBlock('full'),
            h1: cellBlock('h1'),
            h2: cellBlock('h2'),
            w0: cellBlock('w0'),
            w1: cellBlock('w1'),
            editingId:
                full?.id ??
                (widget.cell.isNotEmpty ? widget.cell.first.id : null),
            prevDay: _originDay,
            prevPeriod: _originPeriod,
          ),
        );
        if (w != null && context.mounted) Navigator.pop(context);
      },
      fields: [
        Text(
          widget.classBased ? 'کلاس: $cohort' : 'پایه و رشته: $cohort',
          key: const Key('slot-cohort'),
        ),
        _pick(
          'slot-f-day',
          'روز فعال مدرسه',
          day,
          [for (final d in days) (d, schedDayFa[d])],
          (v) {
            day = v ?? day;
            _refresh();
          },
        ),
        _pick(
          'slot-f-period',
          'زنگ',
          period,
          [
            for (final b in bells)
              (
                b.order.toInt(),
                b.label.isEmpty ? 'زنگ ${_fa(b.order.toInt())}' : b.label,
              ),
          ],
          (v) {
            period = v ?? period;
            _refresh();
          },
        ),
        _pickStr(
          'slot-f-format',
          'فرمت این زنگ',
          format,
          const [
            ('full', 'زنگ کامل'),
            ('split', 'تک‌زنگ (زنگ نصف می‌شود و دو درس در آن است)'),
            ('rotation', 'چرخش هفته‌ای (هفته در میان بین دو درس)'),
            ('idle', 'بیکار (هیچ درسی در این زنگ نیست)'),
          ],
          (v) {
            setState(() => format = v ?? format);
            _refresh();
          },
        ),
        if (format == 'full') ...[
          ..._blockPicks('full', 'زنگ'),
          const Text(
            '🟢 دبیر آزاد · 🔴 دبیر مشغول در همان ساعت — ثبت زنگِ دارای تداخل ممکن نیست.',
          ),
        ] else if (format == 'split') ...[
          const Text(
            'هر نیمه نیمی از زنگ است؛ هر نیمه درس و دبیرِ خودش را دارد و تداخل هر نیمه جدا چک می‌شود (مثلاً دو دبیر می‌توانند دو نیمهٔ یک زنگ را هم‌زمان بردارند).',
            key: Key('slot-f-split-hint'),
          ),
          ..._blockPicks('h1', blockLabel('h1')),
          const Divider(),
          ..._blockPicks('h2', blockLabel('h2')),
        ] else if (format == 'rotation') ...[
          const Text(
            'هفتهٔ زوج یکی از درس‌ها و هفتهٔ فرد درسِ دیگر را می‌بینید؛ برنامهٔ همهٔ دستگاه‌ها هر شنبهٔ تقویمی خودکار عوض می‌شود.',
            key: Key('slot-f-rotation-hint'),
          ),
          ..._blockPicks('w0', blockLabel('w0')),
          const Divider(),
          ..._blockPicks('w1', blockLabel('w1')),
        ] else ...[
          const Text(
            'این خانه «بیکار» علامت می‌خورد؛ در آن درسی ثبت نمی‌شود و همهٔ نقش‌ها آن را «بیکار» می‌بینند (تا فرمت دوباره عوض شود).',
            key: Key('slot-f-idle-hint'),
          ),
        ],
        if (editing) ...[
          OutlinedButton.icon(
            key: const Key('slot-delete'),
            style: OutlinedButton.styleFrom(
              foregroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: c.busy ? null : _delete,
            icon: const Icon(Icons.delete_outline),
            label: const Text('حذف این زنگ'),
          ),
          if (format == 'full' && _row('') != null) ...[
            const Divider(),
            Text(
              '🔁 جابه‌جای موقت',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const Text(
              'اگر دبیر در روز خاصی غایب است، برای همان تاریخ دبیر جایگزین تعیین کنید.',
            ),
            if (widget.subs.isNotEmpty)
              Text(
                'جابه‌جای فعلی: ${widget.subs.first.teacher} در ${JalaliDate.fromIso(widget.subs.first.date)?.jdate ?? widget.subs.first.date}',
                key: const Key('slot-sub-current'),
              ),
            SchoolField(
              'slot-sub-date',
              'تاریخ شمسی (مثلاً ۱۴۰۵/۰۸/۲۵)',
              subDate,
              numeric: true,
            ),
            _pick('slot-sub-teacher', 'دبیر جایگزین', subTeacher, [
              (null, '— انتخاب دبیر —'),
              for (final t in teacherLists['full'] ?? const <TeacherOption>[])
                (t.id, t.name),
            ], (v) => setState(() => subTeacher = v)),
            WebWrap(
              spacing: PayeshTokens.space2,
              children: [
                FilledButton.tonal(
                  key: const Key('slot-sub-save'),
                  onPressed: c.busy ? null : _saveSub,
                  child: const Text('ثبت جابه‌جای'),
                ),
                if (widget.subs.isNotEmpty)
                  TextButton(
                    key: const Key('slot-sub-del'),
                    onPressed: c.busy ? null : _deleteSubs,
                    child: const Text('حذف جابه‌جای'),
                  ),
              ],
            ),
          ] else if (widget.subs.isNotEmpty)
            const Text(
              'جابه‌جای موقت فقط برای «زنگ کامل» قابل ثبت است؛ اول فرمت را به زنگ کامل برگردانید.',
              key: Key('slot-sub-na'),
            ),
        ],
      ],
    );
  }
}

/// Form `workdays` (`workdays-edit`).
class WorkdaysPage extends StatefulWidget {
  const WorkdaysPage({super.key, required this.controller});
  final ScheduleController controller;

  @override
  State<WorkdaysPage> createState() => _WorkdaysPageState();
}

class _WorkdaysPageState extends State<WorkdaysPage> {
  Set<int>? on;

  @override
  void initState() {
    super.initState();
    widget.controller.workDays().then((d) {
      if (mounted) setState(() => on = d.toSet());
    });
  }

  @override
  Widget build(BuildContext context) => SchoolForm(
    prefix: 'wd',
    title: 'روزهای فعال مدرسه',
    controller: widget.controller,
    submitLabel: 'ذخیرهٔ روزهای فعال',
    onSubmit: () async {
      final w = await widget.controller.saveWorkdays(on ?? const {});
      if (w != null && context.mounted) Navigator.pop(context);
    },
    fields: [
      const Text(
        'روزهایی را که مدرسه در آن‌ها برنامه دارد علامت بزنید. فقط همین روزها در جدول و پیشنهادهای چیدمان نمایش داده می‌شوند.',
      ),
      if (on != null)
        for (var i = 0; i < schedDayFa.length; i++)
          CheckboxListTile(
            key: Key('wd-day-$i'),
            title: Text(schedDayFa[i]),
            value: on!.contains(i),
            onChanged: (v) => setState(() {
              if (v ?? false) {
                on!.add(i);
              } else {
                on!.remove(i);
              }
            }),
          ),
    ],
  );
}

/// Form `bells` (`bell-edit`, rows added with `bell-add`, removed with `bell-del`).
class BellsPage extends StatefulWidget {
  const BellsPage({super.key, required this.controller});
  final ScheduleController controller;

  @override
  State<BellsPage> createState() => _BellsPageState();
}

class _BellRow {
  _BellRow(BellDraft b)
    : id = b.id,
      start = TextEditingController(text: b.start),
      end = TextEditingController(text: b.end),
      type = b.type;
  final int id;
  final TextEditingController start;
  final TextEditingController end;
  String type;
  BellDraft get draft =>
      BellDraft(id: id, start: start.text, end: end.text, type: type);
  void dispose() {
    start.dispose();
    end.dispose();
  }
}

class _BellsPageState extends State<BellsPage> {
  /// The rows on screen: the one set, or the morning / afternoon set of a rotating school.
  List<_BellRow>? rows;

  /// Row 166: rotating school ⇒ both sets kept while switching between them.
  bool rotating = false;
  String shown = shiftMorningFa;
  final Map<String, List<_BellRow>> sets = {};
  String first = shiftMorningFa;
  String? start;
  String? thisWeek;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final c = widget.controller;
    final rot = await c.rotating();
    if (!rot) {
      final d = await c.bellDraft();
      if (mounted) setState(() => rows = [for (final b in d) _BellRow(b)]);
      return;
    }
    final r = await c.rotation();
    final m = await c.bellDraft(shift: shiftMorningFa);
    final a = await c.bellDraft(shift: shiftAfternoonFa);
    final w = await c.weekShift();
    if (!mounted) return;
    setState(() {
      rotating = true;
      first = r.first;
      start = r.start;
      thisWeek = w;
      sets[shiftMorningFa] = [for (final b in m) _BellRow(b)];
      sets[shiftAfternoonFa] = [for (final b in a) _BellRow(b)];
      shown = w ?? shiftMorningFa;
      rows = sets[shown];
    });
  }

  @override
  void dispose() {
    final all = rotating
        ? [for (final l in sets.values) ...l]
        : (rows ?? const <_BellRow>[]);
    for (final r in all) {
      r.dispose();
    }
    super.dispose();
  }

  void _add() => setState(() {
    final last = rows!.isEmpty ? null : rows!.last;
    rows!.add(_BellRow(BellDraft(start: last?.end.text ?? '')));
  });

  void _del(int i) {
    if (rows!.length <= 1) {
      widget.controller.formError = 'دست‌کم یک زنگ لازم است';
      widget.controller.emit();
      return;
    }
    setState(() => rows!.removeAt(i).dispose());
  }

  void _show(String shift) => setState(() {
    shown = shift;
    rows = sets[shift];
  });

  DateTime _now() => widget.controller.db?.now() ?? DateTime.now();

  String _flip(String s) =>
      s == shiftMorningFa ? shiftAfternoonFa : shiftMorningFa;

  List<Widget> _rotationHeader() => [
    Text(
      'شیفت مدرسه «چرخشی» است: کل مدرسه یک هفته صبح و هفتهٔ بعد بعدازظهر. زنگ‌های صبح و بعدازظهر را جدا وارد کنید و شیفت هفتهٔ اول را انتخاب کنید؛ از آن به بعد هر هفته (از شنبه) خودکار جابه‌جا می‌شود.',
      key: const Key('bell-rotation-help'),
    ),
    const SizedBox(height: PayeshTokens.space3),
    FieldBox(
      width: kFieldText,
      child: DropdownButtonFormField<String>(
        isExpanded: true,
        key: const Key('bell-first'),
        initialValue: first,
        decoration: const InputDecoration(
          labelText: 'شیفت هفتهٔ اول',
          border: OutlineInputBorder(),
        ),
        items: [
          for (final s in rotationShiftsFa)
            DropdownMenuItem(value: s, child: Text(s)),
        ],
        onChanged: (v) => setState(() => first = v ?? shiftMorningFa),
      ),
    ),
    const SizedBox(height: PayeshTokens.space2),
    Text(() {
      final st = start == null ? null : DateTime.tryParse(start!);
      final from = st == null ? '' : 'هفتهٔ اول از شنبه ${jalaliText(start)}؛ ';
      final cur = st == null
          ? first
          : Rotation(first: first, start: start!).shiftOn(_now());
      return '$fromاین هفته: $cur · هفتهٔ بعد: ${_flip(cur)}';
    }(), key: const Key('bell-week')),
    Align(
      alignment: AlignmentDirectional.centerStart,
      child: TextButton(
        key: const Key('bell-start-now'),
        onPressed: () =>
            setState(() => start = Rotation.iso(Rotation.saturdayOf(_now()))),
        child: const Text('هفتهٔ اول = همین هفته'),
      ),
    ),
    const SizedBox(height: PayeshTokens.space2),
    SegmentedButton<String>(
      key: const Key('bell-shift'),
      segments: [
        for (final s in rotationShiftsFa)
          ButtonSegment(
            value: s,
            label: Text('زنگ‌های $s', key: Key('bell-shift-$s')),
          ),
      ],
      selected: {shown},
      onSelectionChanged: (v) => _show(v.first),
    ),
    const SizedBox(height: PayeshTokens.space2),
  ];

  @override
  Widget build(BuildContext context) {
    var lesson = 0, brk = 0;
    return SchoolForm(
      prefix: 'bell',
      title: rotating ? 'تنظیم زنگ‌ها (شیفت چرخشی)' : 'تنظیم زنگ‌ها',
      controller: widget.controller,
      submitLabel: 'ذخیرهٔ ساعت‌ها',
      onSubmit: () async {
        final c = widget.controller;
        final w = rotating
            ? await c.saveRotatingBells(
                morning: [for (final r in sets[shiftMorningFa]!) r.draft],
                afternoon: [for (final r in sets[shiftAfternoonFa]!) r.draft],
                first: first,
                start: start,
              )
            : await c.saveBells([
                for (final r in rows ?? const <_BellRow>[]) r.draft,
              ]);
        if (w != null && context.mounted) Navigator.pop(context);
      },
      fields: [
        if (rotating) ..._rotationHeader(),
        const Text(
          'برای هر ردیف زمان شروع و پایان را وارد کنید. «درس» به‌صورت زنگ در جدول می‌آید؛ «تفریح» فاصلهٔ بین زنگ‌هاست.',
        ),
        if (rows != null)
          for (var i = 0; i < rows!.length; i++)
            Card(
              key: Key('bell-row-$i'),
              child: Padding(
                padding: const EdgeInsets.all(PayeshTokens.space2),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            rows![i].type == 'break'
                                ? 'تفریح ${_fa(++brk)}'
                                : 'زنگ ${_fa(++lesson)} (درس)',
                          ),
                        ),
                        TextButton(
                          key: Key('bell-del-$i'),
                          onPressed: () => _del(i),
                          child: const Text('حذف'),
                        ),
                      ],
                    ),
                    Row(
                      children: [
                        Expanded(
                          child: SchoolField(
                            'bell-s-$i',
                            'شروع',
                            rows![i].start,
                            numeric: true,
                          ),
                        ),
                        const SizedBox(width: PayeshTokens.space2),
                        Expanded(
                          child: SchoolField(
                            'bell-e-$i',
                            'پایان',
                            rows![i].end,
                            numeric: true,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: PayeshTokens.space2),
                    FieldBox(
                      width: kFieldText,
                      child: DropdownButtonFormField<String>(
                        isExpanded: true,
                        key: rotating
                            ? Key('bell-t-$shown-$i')
                            : Key('bell-t-$i'),
                        initialValue: rows![i].type,
                        decoration: const InputDecoration(
                          labelText: 'این ردیف',
                          border: OutlineInputBorder(),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'lesson',
                            child: Text('زنگ درس'),
                          ),
                          DropdownMenuItem(
                            value: 'break',
                            child: Text('زنگ تفریح'),
                          ),
                        ],
                        onChanged: (v) =>
                            setState(() => rows![i].type = v ?? 'lesson'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        OutlinedButton.icon(
          key: const Key('bell-add'),
          onPressed: rows == null ? null : _add,
          icon: const Icon(Icons.add),
          label: const Text('افزودن زنگ'),
        ),
      ],
    );
  }
}

/// `schedgen-open` → preview; `schedgen-apply` fills only empty cells.
class GeneratorPage extends StatefulWidget {
  const GeneratorPage({super.key, required this.controller});
  final ScheduleController controller;

  @override
  State<GeneratorPage> createState() => _GeneratorPageState();
}

class _GeneratorPageState extends State<GeneratorPage> {
  GenResult? res;
  Map<int, String> classNames = const {};
  Map<int, String> subjectNames = const {};

  @override
  void initState() {
    super.initState();
    _run();
  }

  Future<void> _run() async {
    final c = widget.controller;
    final r = await c.generate();
    final db = c.db;
    if (db == null) return;
    final cn = {
      for (final x in await db.allOrEmpty('classes'))
        x.id: SchoolRecords.str(x.data['name']),
    };
    final sn = {for (final (id, n) in await c.subjects()) id: n};
    if (mounted) {
      setState(() {
        res = r;
        classNames = cn;
        subjectNames = sn;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = res;
    final byClass = <int, (int, List<GenUnplaced>)>{};
    for (final p in r?.placements ?? const <GenPlacement>[]) {
      final e = byClass[p.classId] ?? (0, <GenUnplaced>[]);
      byClass[p.classId] = (e.$1 + 1, e.$2);
    }
    for (final u in r?.unplaced ?? const <GenUnplaced>[]) {
      final e = byClass[u.classId] ?? (0, <GenUnplaced>[]);
      byClass[u.classId] = (e.$1, [...e.$2, u]);
    }
    final ids = byClass.keys.toList()..sort();
    return SchoolForm(
      prefix: 'gen',
      title: 'پیش‌نمایش تولید خودکار',
      controller: widget.controller,
      submitLabel: 'همین برنامه ثبت شود',
      onSubmit: () async {
        if (r == null) return;
        final w = await widget.controller.applyGenerated(r);
        if (w != null && context.mounted) Navigator.pop(context);
      },
      fields: [
        if (r == null)
          const Center(child: CircularProgressIndicator())
        else ...[
          Text(
            'تقاضا: ${_fa(r.demands)} زنگ · قابلِ ثبت: ${_fa(r.placements.length)} · تعیین‌نشده: ${_fa(r.unplaced.length)}'
            '${r.noSpecialist > 0 ? ' · بدونِ دبیرِ متخصص: ${_fa(r.noSpecialist)} (با «بدون دبیر» ثبت می‌شود)' : ''}'
            '\nثبت فقط در خانه‌های خالی انجام می‌شود؛ برنامهٔ فعلی دست‌نخورده می‌ماند.',
            key: const Key('gen-stats'),
          ),
          if (ids.isEmpty)
            Text(
              widget.controller.view?.classBased ?? true
                  ? 'تقاضایی نیست (درسِ هم‌خوان با کلاس‌ها پیدا نشد — برای هر درس «ساعت در هفته» را تعیین کنید).'
                  : 'تقاضایی نیست (درسِ هم‌خوان با پایه و رشته‌ها پیدا نشد — برای هر درس «ساعت در هفته» را تعیین کنید).',
            ),
          for (final id in ids)
            Card(
              key: Key('gen-class-$id'),
              child: ListTile(
                title: Text(
                  classNames[id] ??
                      '${widget.controller.view?.classBased ?? true ? 'کلاس' : 'پایه و رشته'} $id',
                ),
                subtitle: Text(
                  [
                    '${_fa(byClass[id]!.$1)} زنگ',
                    for (final u in byClass[id]!.$2)
                      '⚠️ ${subjectNames[u.subjectId] ?? '—'} — ${u.reason}',
                  ].join('\n'),
                ),
              ),
            ),
        ],
      ],
    );
  }
}
