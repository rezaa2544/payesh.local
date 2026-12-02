// Row 128, wave W11 — the home dashboards (web `PAGES.home`: managerHome / teacherHome /
// studentHomeCard), `PAGES.reports` (weekly attendance per class, class report card, `print`),
// `PAGES['attendance-report']` (one day, every class) and the manager's leave list
// (`leave-set` / `leave-delete`). Reads come from the local copy (SchoolReports); the two leave
// writes go through the outbox first. `print` writes one self-contained HTML file on the device
// (there is no browser window to print from any more).
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_core/io.dart' show Directory, File, Platform;
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../notices/notices_screen.dart' show dayOffBanner;
import '../classes/class_details.dart' show showRosterDialog;
import '../school/school_source.dart';
import '../pulse/pulse.dart';
import '../pulse/d2.dart';
import '../pulse/web.dart';
import '../users/users_screen.dart' show studentHomeBlocks;
import '../family/leave_fields.dart';

String _jd(String iso) => faDigits(JalaliDate.fromIso(iso)?.slash ?? '—');

// ─────────────────────────────── home ───────────────────────────────

class HomeController extends SchoolController {
  HomeController({
    required super.source,
    required super.role,
    required super.uid,
  });

  Dashboard? dashboard;
  TodayView? today;

  /// Row 197 F21: the student's record — its homework / upcoming exams / latest discipline
  /// show on the home under «امروز» (the record itself is the «پرونده» tab).
  StudentRecord? record;

  /// The day [read] treated as today (ISO).
  String todayIso = '';

  /// Row 197 Q10: today's / tomorrow's announced day off (banner on top of the home).
  DayOff? todayOff;
  DayOff? tomorrowOff;

  @override
  Future<void> read(SchoolRecords db) async {
    final r = SchoolReports(db);
    final day = db.today();
    todayIso = day;
    todayOff = await dayOffOn(db, day);
    tomorrowOff = await dayOffOn(
      db,
      DateTime.parse(day)
          .add(const Duration(days: 1))
          .toIso8601String()
          .substring(0, 10),
    );
    if (role == 'manager') {
      dashboard = await r.dashboard();
    } else {
      today = await r.today();
      if (role == 'student') {
        try {
          record = await UserDirectory(db).myRecord();
        } on RecordFailure {
          // the today card stays; the record part needs this student's own row
          record = null;
        }
      }
    }
  }
}

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final HomeController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  HomeController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  void _go(String route) => PulseInline.go(context, route);

  String _bellLabel(Bell? b) => b == null
      ? 'بین زنگ‌های درسی'
      : (b.label.isNotEmpty ? b.label : 'زنگ ${faDigits(b.order)}');

  /// `.dashboard-card-title` + small muted line, the badge on the left (margin-bottom 10).
  Widget _covHead(String title, String sub, Widget badge) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                title,
                style: TextStyle(
                  color: Web.primary,
                  fontSize: 15,
                  fontWeight: FontWeight.w900,
                ),
              ),
              Text(sub, style: Web.small),
            ],
          ),
        ),
        const SizedBox(width: 9.6),
        badge,
      ],
    ),
  );

  /// `.dashboard-empty`.
  Widget _dashEmpty(String t) => Container(
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      border: Border.all(color: Web.line),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Text(
      t,
      textAlign: TextAlign.center,
      style: TextStyle(color: Web.muted, fontWeight: FontWeight.w600),
    ),
  );

  /// ردیف ۲۳۶: tapping a row of «پوشش حضور» opens the live roster of that cohort —
  /// the same list the «پایه و رشته» page shows ([LookupStudents]).
  Future<void> _openCohort(BuildContext context, Coverage g) async {
    final db = await c.source.recordsFor(role: c.role, uid: c.uid);
    if (db == null || !context.mounted) return;
    final detail = await ClassBook(db).cohortDetail(g.grade, g.branch);
    if (!context.mounted) return;
    await showRosterDialog(
      context,
      title: [
        'دانش‌آموزان',
        if (g.grade.isNotEmpty) g.grade,
        if (g.branch.isNotEmpty) g.branch,
      ].join(' '),
      detail: detail,
      field: g.branch.isNotEmpty,
    );
  }

  /// ردیف ۲۳۶: tapping a row of «پوشش محل‌های برگزاری» opens the roster of the class in
  /// session there — the same list «پوشش حضور» shows ([LookupStudents]).
  Future<void> _openRoom(BuildContext context, RoomNow r) async {
    final classId = r.classId;
    if (classId == null) return;
    final db = await c.source.recordsFor(role: c.role, uid: c.uid);
    if (db == null || !context.mounted) return;
    final detail = await ClassBook(db).classDetail(classId);
    if (!context.mounted) return;
    final where = [
      r.cohort.isEmpty || r.cohort == '—' ? '' : r.cohort,
      r.name,
    ].where((e) => e.isNotEmpty).join(' · ');
    await showRosterDialog(
      context,
      title: 'دانش‌آموزان $where',
      detail: LookupDetail(students: detail.members, classes: const []),
      field: false,
    );
  }

  Widget _coverageCard(Dashboard d, bool twoCol) {
    WebTone tone(Coverage g) => g.roster == 0
        ? (g.checked > 0 ? WebTone.amber : WebTone.none)
        : g.checked >= g.roster
        ? WebTone.green
        : g.checked > 0
        ? WebTone.amber
        : WebTone.red;
    final bs = twoCol ? 8.6 : null;
    const strong = TextStyle(fontWeight: FontWeight.w800);
    return WebCard(
      key: const Key('dash-coverage'),
      padding: const EdgeInsets.all(12),
      margin: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _covHead(
            'پوشش حضور امروز · پایه و رشته',
            'تعداد دانش‌آموزانی که حضورشان برای امروز ثبت شده است.',
            WebBadge(
              '${Web.fa(d.covered)} از ${Web.fa(d.coverage.length)} گروه دارای ثبت',
              key: const Key('dash-covered'),
              tone: d.covered > 0 ? WebTone.green : WebTone.amber,
            ),
          ),
          if (d.coverage.isEmpty)
            _dashEmpty('هنوز پایه یا رشته‌ای برای پوشش حضور تعریف نشده است.')
          else
            WebTable(
              key: const Key('dash-coverage-table'),
              stretch: true,
              bordered: true,
              fontSize: twoCol ? 12 : 13.5,
              minWidth: twoCol ? null : 680,
              fixed: twoCol ? const [.14, .21, .15, .35, .15] : null,
              cellPadding: twoCol
                  ? const EdgeInsets.symmetric(horizontal: 4.8, vertical: 6.4)
                  : const EdgeInsets.symmetric(horizontal: 7.2, vertical: 8),
              head: const [
                'پایه',
                'رشته',
                'تعداد',
                'حاضر / غایب / تأخیر',
                'پوشش',
              ],
              rows: [
                for (final (i, g) in d.coverage.indexed)
                  [
                    MouseRegion(
                      cursor: SystemMouseCursors.click,
                      child: GestureDetector(
                        key: Key('dash-cov-open-$i'),
                        behavior: HitTestBehavior.opaque,
                        onTap: () => _openCohort(context, g),
                        child: Text(
                          g.grade.isEmpty ? '—' : g.grade,
                          style: strong.copyWith(
                            color: Web.primary,
                            decoration: TextDecoration.underline,
                            decorationThickness: 1.2,
                          ),
                        ),
                      ),
                    ),
                    Text(
                      g.branch.isNotEmpty
                          ? g.branch
                          : (g.grade.isNotEmpty
                                ? '—'
                                : (g.name.isEmpty ? '—' : g.name)),
                      style: strong,
                    ),
                    Text(
                      '${Web.fa(g.present)} / ${Web.fa(g.roster)}',
                      key: Key('dash-cov-$i-n'),
                      style: strong,
                    ),
                    /* ردیف ۲۳۶: سه نشان در یک ردیف، کنار هم — در ستون باریک کوچک می‌شوند */
                    twoCol
                        ? FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: AlignmentDirectional.centerStart,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              spacing: 2,
                              children: [
                                WebBadge(
                                  '${Web.fa(g.present)} حاضر',
                                  tone: WebTone.green,
                                  size: bs,
                                ),
                                WebBadge(
                                  '${Web.fa(g.absent)} غایب',
                                  tone: WebTone.red,
                                  size: bs,
                                ),
                                WebBadge(
                                  '${Web.fa(g.late)} تأخیر',
                                  tone: WebTone.amber,
                                  size: bs,
                                ),
                              ],
                            ),
                          )
                        : WebWrap(
                            spacing: 4,
                            runSpacing: 4,
                            children: [
                              WebBadge(
                                '${Web.fa(g.present)} حاضر',
                                tone: WebTone.green,
                                size: bs,
                              ),
                              WebBadge(
                                '${Web.fa(g.absent)} غایب',
                                tone: WebTone.red,
                                size: bs,
                              ),
                              WebBadge(
                                '${Web.fa(g.late)} تأخیر',
                                tone: WebTone.amber,
                                size: bs,
                              ),
                            ],
                          ),
                    Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: WebBadge(
                        g.roster > 0
                            ? '${Web.fa(g.ratio)}٪'
                            : (g.checked > 0 ? 'ثبت دارد' : 'بدون دانش‌آموز'),
                        key: Key('dash-cov-$i'),
                        tone: tone(g),
                        size: bs,
                      ),
                    ),
                  ],
              ],
            ),
        ],
      ),
    );
  }

  Widget _roomsCard(Dashboard d, bool twoCol) {
    final bell = d.bell;
    return WebCard(
      key: const Key('dash-rooms'),
      padding: const EdgeInsets.all(12),
      margin: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _covHead(
            d.fieldBased ? 'پوشش محل‌های برگزاری' : 'پوشش کلاس‌ها',
            bell != null
                ? 'وضعیت محل‌ها در زنگ ${bell.label.isNotEmpty ? bell.label : Web.fa(bell.order)} · ${Web.clock24(bell.start)}'
                : 'در حال حاضر زنگ درسی فعالی نیست.',
            WebBadge(
              d.fieldBased
                  ? '${Web.fa(d.rooms.length)} محل برگزاری'
                  : '${Web.fa(d.rooms.length)} کلاس / محل',
              tone: d.rooms.any((r) => r.busy) ? WebTone.green : WebTone.none,
            ),
          ),
          if (d.rooms.isEmpty)
            _dashEmpty(
              d.fieldBased
                  ? 'هنوز محل برگزاری تعریف نشده است.'
                  : 'هنوز کلاس یا محل برگزاری تعریف نشده است.',
            )
          else
            WebTable(
              key: const Key('dash-rooms-table'),
              stretch: true,
              bordered: true,
              fontSize: twoCol ? 12 : 13.5,
              minWidth: twoCol ? null : 600,
              fixed: twoCol ? const [.18, .20, .26, .18, .18] : null,
              cellPadding: twoCol
                  ? const EdgeInsets.symmetric(horizontal: 4.8, vertical: 6.4)
                  : const EdgeInsets.symmetric(horizontal: 7.2, vertical: 8),
              rowColor: (i) => d.rooms[i].busy
                  ? Color.lerp(Web.card, Web.greenBg, 0.55)
                  : null,
              head: [
                d.fieldBased ? 'محل برگزاری' : 'کلاس / محل',
                'وضعیت',
                'پایه و رشته',
                'درس',
                'دبیر',
              ],
              rows: [
                for (final r in d.rooms)
                  [
                    r.classId == null
                        ? Text(
                            r.name.isEmpty ? '—' : r.name,
                            key: Key('dash-room-${r.id}'),
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: r.busy ? Web.green : null,
                            ),
                          )
                        : MouseRegion(
                            cursor: SystemMouseCursors.click,
                            child: GestureDetector(
                              key: Key('dash-room-${r.id}'),
                              behavior: HitTestBehavior.opaque,
                              onTap: () => _openRoom(context, r),
                              child: Text(
                                r.name.isEmpty ? '—' : r.name,
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: Web.green,
                                  decoration: TextDecoration.underline,
                                  decorationThickness: 1.2,
                                ),
                              ),
                            ),
                          ),
                    Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: WebBadge(
                        r.busy
                            ? 'در حال برگزاری'
                            : (bell != null ? 'خالی در این زنگ' : 'خالی اکنون'),
                        tone: r.busy ? WebTone.green : WebTone.none,
                      ),
                    ),
                    r.busy
                        ? Text(
                            r.cohort.isEmpty ? '—' : r.cohort,
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: Web.green,
                            ),
                          )
                        : Text('—', style: TextStyle(color: Web.muted)),
                    Text(r.busy ? r.subject : '—'),
                    Text(r.busy && r.teacher.isNotEmpty ? r.teacher : '—'),
                  ],
              ],
            ),
        ],
      ),
    );
  }

  /// web `managerHome()` — row 180: design 2 «مینیمال حرفه‌ای» as drawn: the greeting row
  /// (`.top`: h1 + muted date · bell, «＋ اطلاعیهٔ جدید», bell, avatar), then `.mgrid`:
  /// «حضور امروز» (ring) beside «هفتهٔ جاری», «غایبان و تأخیرها» beside «اطلاعیه‌ها»; the
  /// coverage tables follow.
  List<Widget> _manager(Dashboard d) {
    final wide = MediaQuery.sizeOf(context).width > 1200;
    final phone = MediaQuery.sizeOf(context).width < 600;
    final hour = WebClock.of(context).hour;
    final greet = hour < 12
        ? 'صبح بخیر'
        : hour < 17
        ? 'ظهر بخیر'
        : hour < 20
        ? 'عصر بخیر'
        : 'شب بخیر';
    final hello = d.me.trim().isEmpty ? greet : '$greet، ${d.me.trim()}';
    final pct = d.students > 0
        ? (d.presentToday * 100 / d.students).round().clamp(0, 100)
        : 0;
    String letter(String iso) {
      final t = DateTime.tryParse(iso);
      return t == null ? ' ' : Web.jDays[(t.weekday + 1) % 7].characters.first;
    }

    final hero = D2Card(
      key: const Key('pulse-hero'),
      child: Row(
        children: [
          D2Ring(percent: pct, size: phone ? 96 : 112),
          SizedBox(width: phone ? 16 : 22),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'حضور امروز',
                  key: const Key('pulse-title'),
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                    color: Web.ink,
                  ),
                ),
                Text(
                  '${Web.fa(d.presentToday)} نفر از ${Web.fa(d.students)} دانش‌آموز',
                  key: const Key('pulse-of'),
                  style: TextStyle(fontSize: 13, color: Web.muted),
                ),
                const SizedBox(height: 12),
                WebWrap(
                  key: const Key('pulse-a'),
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    D2Chip('حاضر ${Web.fa(d.presentToday)}', color: Web.green),
                    D2Chip('غایب ${Web.fa(d.absentToday)}', color: Web.red),
                    D2Chip('تأخیر ${Web.fa(d.lateToday)}', color: Web.amber),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
    final week = D2Card(
      key: const Key('dash-week'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const D2CardHead(title: 'هفتهٔ جاری', sub: 'درصد حضور'),
          if (d.week.isEmpty)
            SizedBox(
              height: 120,
              child: Center(
                child: Text(
                  'هنوز حضوری ثبت نشده است.',
                  style: TextStyle(fontSize: 12.5, color: Web.muted),
                ),
              ),
            )
          else
            D2Bars(
              days: [
                for (final (iso, v) in d.week) (letter(iso), v, iso == d.today),
              ],
            ),
        ],
      ),
    );
    Widget empty(String t) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 18),
      child: Text(
        t,
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 12.5, color: Web.muted),
      ),
    );
    final away = D2Card(
      key: const Key('dash-away'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          D2CardHead(
            title: 'غایبان و تأخیرها',
            link: 'همه',
            linkKey: const Key('dash-away-all'),
            onLink: () => _go('attendance-report'),
          ),
          if (d.away.isEmpty)
            empty('امروز غایب یا تأخیری ثبت نشده است.')
          else
            D2List(
              rows: [
                for (final (i, (name, cls, st)) in d.away.indexed)
                  D2Row(
                    key: Key('dash-away-$i'),
                    leading: D2Avatar(name, size: 34),
                    title: name,
                    sub: cls,
                    trailing: WebBadge(
                      st == 'late' ? 'تأخیر' : 'غایب',
                      tone: st == 'late' ? WebTone.amber : WebTone.red,
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
    final notes = D2Card(
      key: const Key('dash-recent'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          D2CardHead(
            title: 'اطلاعیه‌ها',
            link: 'همه',
            linkKey: const Key('dash-recent-all'),
            onLink: () => _go('announcements'),
          ),
          if (d.recent.isEmpty)
            empty('اطلاعیه‌ای منتشر نشده است.')
          else
            D2List(
              rows: [
                for (final (t, date) in d.recent)
                  D2Row(
                    leading: const D2IconBox(Icons.chat_bubble_outline_rounded),
                    title: t,
                    sub: Web.fa(Web.jdate(date)),
                    trailing: Icon(
                      Icons.chevron_left_rounded,
                      size: 16,
                      color: Web.muted,
                    ),
                    onTap: () => _go('announcements'),
                  ),
              ],
            ),
        ],
      ),
    );
    return [
      // `.top`: the greeting and the date line, the actions at the far end
      Padding(
        key: const Key('dash-topbar'),
        padding: const EdgeInsets.only(bottom: 16),
        child: WebWrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 12,
          runSpacing: 10,
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  hello,
                  key: const Key('web-title'),
                  style: TextStyle(
                    fontSize: 19,
                    fontWeight: FontWeight.w700,
                    height: 1.4,
                    letterSpacing: -0.2,
                    color: Web.ink,
                  ),
                ),
                Text(
                  '${Web.jDays[d.weekday]}، ${Web.fa(Web.jdate(d.today))} · ${d.bell == null ? 'بین زنگ‌های درسی' : '${_bellLabel(d.bell)} در حال برگزاری'}',
                  key: const Key('dash-now'),
                  style: TextStyle(fontSize: 13, color: Web.muted),
                ),
              ],
            ),
            // row 197 F2 (phone): a Wrap — on a 360 px phone the four actions overflowed
            Wrap(
              spacing: 10,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                WebBtn(
                  '+  اطلاعیهٔ جدید',
                  key: const Key('dash-new-notice'),
                  kind: WebBtnKind.primary,
                  onPressed: () => _go('announcements'),
                ),
                D2IconButton(
                  key: const Key('dash-sync'),
                  icon: Icons.sync_rounded,
                  tooltip: 'همگام‌سازی',
                  onPressed: widget.onRetry,
                ),
                D2IconButton(
                  key: const Key('dash-bell'),
                  icon: Icons.notifications_none_rounded,
                  tooltip: 'اطلاعیه‌ها',
                  dot: d.recent.isNotEmpty,
                  onPressed: () => _go('announcements'),
                ),
                D2Avatar(d.me.isEmpty ? 'م' : d.me, size: 38, me: true),
              ],
            ),
          ],
        ),
      ),
      // ردیف ۱۹۷ (F28): درخواست مرخصی «در انتظار» به چشم مدیر/معاون برسد
      if (d.pendingLeaves > 0)
        Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: Semantics(
            button: true,
            label: '${Web.fa(d.pendingLeaves)} درخواست مرخصی در انتظار تأیید',
            excludeSemantics: true,
            child: D2Card(
              key: const Key('dash-leaves'),
              child: InkWell(
                onTap: () => _go('leaves'),
                child: Row(
                  children: [
                    Icon(Icons.mark_email_unread_outlined, color: Web.amber),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        '${Web.fa(d.pendingLeaves)} درخواست مرخصی در انتظار تأیید',
                        key: const Key('dash-leaves-text'),
                        style: TextStyle(
                          fontWeight: FontWeight.w800,
                          color: Web.ink,
                        ),
                      ),
                    ),
                    Text(
                      'بررسی',
                      style: TextStyle(fontSize: 12.5, color: Web.muted),
                    ),
                    Icon(
                      Icons.chevron_left_rounded,
                      size: 18,
                      color: Web.muted,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      D2Grid(rows: [(hero, week), (away, notes)]),
      const SizedBox(height: 16),
      // .dashboard-coverage-grid (two columns above 1200px, one below)
      Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: wide
            ? WebEqualRow(
                gap: 16,
                children: [_coverageCard(d, true), _roomsCard(d, true)],
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _coverageCard(d, false),
                  const SizedBox(height: 16),
                  _roomsCard(d, false),
                ],
              ),
      ),
    ];
  }

  /// web `teacherHome()` / `studentHomeCard()`.
  List<Widget> _today(TodayView t) {
    final teacher = c.role == 'teacher';
    final bell = t.bell;
    return [
      if (teacher)
        WebCard(
          key: const Key('dash-bell'),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('زنگ جاری', style: Web.small),
                    Text(
                      bell != null
                          ? '${Web.clock24(bell.start)} – ${Web.clock24(bell.end)}'
                          : t.next != null
                          ? 'زنگ بعدی: ${Web.clock24(t.next!.start)}'
                          : 'زنگ درسی در جریان نیست',
                      key: const Key('dash-bell-text'),
                      style: Web.b.copyWith(fontSize: bell != null ? 17 : null),
                    ),
                  ],
                ),
              ),
              if (bell != null) WebBadge(bell.label, tone: WebTone.purple),
            ],
          ),
        )
      else if (bell != null)
        WebCard(
          key: const Key('dash-bell'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('زنگ جاری', style: Web.small),
              Text(
                '${bell.start} – ${bell.end}',
                key: const Key('dash-bell-text'),
                style: Web.b,
              ),
            ],
          ),
        ),
      WebCard(
        key: const Key('dash-today'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (teacher)
              WebCardHead(
                title: 'برنامهٔ امروز',
                actions: [
                  Text('${Web.fa(t.slots.length)} زنگ', style: Web.small),
                ],
              )
            else
              Padding(
                padding: EdgeInsets.only(bottom: 8),
                child: Text('برنامهٔ امروز', style: Web.b),
              ),
            if (t.slots.isEmpty)
              Text(
                teacher
                    ? 'امروز زنگ درسی در برنامه ندارید.'
                    : 'برنامه‌ای نیست.',
                key: const Key('dash-today-none'),
                style: Web.small,
              ),
            WebList(
              children: [
                for (final s in t.slots)
                  teacher
                      ? Container(
                          key: Key('dash-slot-${s.period}'),
                          decoration: s.current
                              ? BoxDecoration(
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: Web.primary),
                                  color: Web.soft,
                                )
                              : null,
                          child: WebItem(
                            leading: SizedBox(
                              width: 64,
                              child: Column(
                                children: [
                                  Text(
                                    Web.clock24(s.start),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  Text(Web.clock24(s.end), style: Web.small),
                                ],
                              ),
                            ),
                            title: s.className.isEmpty ? '—' : s.className,
                            sub:
                                '${s.subject.isEmpty ? '—' : s.subject} ${s.current ? '· زنگ جاری' : ''}',
                            actions: [
                              WebBadge(
                                s.done ? 'ثبت شده' : 'ثبت نشده',
                                key: Key('dash-done-${s.period}'),
                                tone: s.done ? WebTone.green : WebTone.red,
                              ),
                              WebBtn(
                                'ثبت',
                                kind: WebBtnKind.primary,
                                onPressed: () => _go('attendance'),
                              ),
                            ],
                          ),
                        )
                      : WebItem(
                          key: Key('dash-slot-${s.period}'),
                          leading: SizedBox(
                            width: 56,
                            child: Text(
                              s.start,
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          title: s.subject,
                          sub: s.teacher,
                        ),
              ],
            ),
          ],
        ),
      ),
      if (teacher)
        WebCard(
          child: Row(
            children: [
              Expanded(
                child: WebBtn(
                  '📝 ثبت نمره',
                  size: WebBtnSize.normal,
                  block: true,
                  onPressed: () => _go('grades'),
                ),
              ),
              const SizedBox(width: 9.6),
              Expanded(
                child: WebBtn(
                  '👥 دانش‌آموزان',
                  size: WebBtnSize.normal,
                  block: true,
                  onPressed: () => _go('students'),
                ),
              ),
            ],
          ),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) {
      final d = c.dashboard;
      final t = c.today;
      final manager = c.role == 'manager';
      return SchoolPage(
        prefix: 'dash',
        title: manager
            ? 'داشبورد مدرسه'
            : c.role == 'teacher'
            ? 'امروز من'
            : 'امروز',
        controller: c,
        sync: widget.sync,
        onRetry: widget.onRetry,
        body: const SizedBox.shrink(),
        // the manager's title row is the `.dashboard-topbar` card itself
        bare: manager,
        sub: t == null
            ? null
            : '${Web.jDays[t.weekday]}، ${Web.jdate(t.today)}',
        headActions: [
          if (!manager)
            WebBtn(
              '🔄',
              key: const Key('dash-sync'),
              onPressed: widget.onRetry,
            ),
        ],
        children: [
          // row 197 Q10: «امروز/فردا تعطیل یا غیرحضوری است»
          if (c.todayOff case final o?) dayOffBanner(o, 'dash-dayoff-today'),
          if (c.tomorrowOff case final o?)
            dayOffBanner(o, 'dash-dayoff-tomorrow'),
          if (d != null) ..._manager(d),
          if (t != null) ..._today(t),
          // row 197 F21: the student's home is «امروز» + what is due/coming — the full record
          // lives on its own tab («پروندهٔ من»), no longer repeated here
          if (c.record case final r?)
            ...studentHomeBlocks(r, t?.today ?? c.todayIso),
        ],
      );
    },
  );
}

// ─────────────────────────────── reports ───────────────────────────────

class ReportsController extends SchoolController {
  ReportsController({
    required super.source,
    required super.role,
    required super.uid,
  });

  /// Writes the printable file and returns where it is (tests replace it).
  static Future<String> Function(String fileName, String html) save = _saveFile;

  static Future<String> _saveFile(String fileName, String html) async {
    final home =
        Platform.environment['USERPROFILE'] ?? Platform.environment['HOME'];
    var dir = home == null
        ? null
        : Directory('$home${Platform.pathSeparator}Documents');
    if (dir == null || !dir.existsSync()) dir = Directory.systemTemp;
    final f = File('${dir.path}${Platform.pathSeparator}$fileName');
    await f.writeAsString(html, flush: true);
    return f.path;
  }

  List<ClassWeek> week = const [];
  ReportCard? card;
  int? classId;
  String school = '';

  /// Row 204: a field school (رشته‌محور) — the page says «پایه و رشته», never «کلاس».
  bool field = false;

  @override
  Future<void> read(SchoolRecords db) async {
    final r = SchoolReports(db);
    field = (await SchoolStructure.read(db)).fieldBased;
    week = await r.weekly();
    school = SchoolRecords.str((await db.get('schools', 1))?.data['name']);
    final classes = week.map((w) => w.classId).toList();
    if (classId == null || !classes.contains(classId)) {
      classId = classes.firstOrNull;
    }
    card = classId == null ? null : await r.card(classId!);
  }

  Future<void> pick(int id) async {
    classId = id;
    await load();
  }

  /// `print`.
  Future<void> print() async {
    final d = db;
    if (d == null) return;
    busy = true;
    error = null;
    emit();
    try {
      final html = SchoolReports.printable(
        school: school.isEmpty ? 'پایش' : school,
        dateFa: _jd(d.today()),
        week: week,
        card: card,
        fieldBased: field,
      );
      final path = await save('payesh-report-${d.today()}.html', html);
      notice = 'نسخهٔ چاپی ذخیره شد: $path — آن را باز کنید و چاپ بگیرید';
    } on Exception catch (e) {
      error = 'فایل چاپی ذخیره نشد: $e';
    }
    busy = false;
    emit();
  }
}

class ReportsScreen extends StatefulWidget {
  const ReportsScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final ReportsController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  ReportsController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  static WebTone _tone(int pct) => pct >= 90
      ? WebTone.green
      : pct >= 75
      ? WebTone.amber
      : WebTone.red;

  /// Row 172: web `PAGES.reports` exactly — pageHead «گزارش‌ها» + «هفتهٔ اخیر» with «🖨️ چاپ»;
  /// the weekly table card; «کارنامهٔ کلاسی» with the class select (max 240) on the left.
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) {
      final card = c.card;
      return SchoolPage(
        prefix: 'rep',
        title: 'گزارش‌ها',
        controller: c,
        sync: widget.sync,
        onRetry: widget.onRetry,
        body: const SizedBox.shrink(),
        sub: 'هفتهٔ اخیر',
        headActions: [
          WebBtn(
            '🖨️ چاپ',
            key: const Key('rep-print'),
            onPressed: c.busy ? null : c.print,
          ),
        ],
        children: [
          WebCard(
            key: const Key('rep-week'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  c.field
                      ? 'حضور هفتگی به تفکیک پایه و رشته'
                      : 'حضور هفتگی به تفکیک کلاس',
                  style: Web.b,
                ),
                WebTable(
                  key: const Key('rep-week-table'),
                  head: [
                    c.field ? 'پایه و رشته' : 'کلاس',
                    'ثبت',
                    'حاضر',
                    'غایب',
                    'تأخیر',
                    'درصد',
                  ],
                  rows: [
                    for (final r in c.week)
                      [
                        Text(r.name),
                        Text(Web.fa(r.records)),
                        Text(Web.fa(r.present)),
                        Text(Web.fa(r.absent)),
                        Text(Web.fa(r.late)),
                        Align(
                          alignment: AlignmentDirectional.centerStart,
                          child: WebBadge(
                            '${Web.fa(r.pct)}٪',
                            key: Key('rep-pct-${r.classId}'),
                            tone: _tone(r.pct),
                          ),
                        ),
                      ],
                  ],
                ),
              ],
            ),
          ),
          WebCard(
            key: const Key('rep-card'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        c.field ? 'کارنامهٔ پایه و رشته' : 'کارنامهٔ کلاسی',
                        style: Web.b,
                      ),
                    ),
                    if (c.week.isNotEmpty)
                      SizedBox(
                        width: 240,
                        child: FieldBox(
                          width: kFieldText,
                          label: c.field ? 'پایه / رشته' : 'کلاس',
                          child: DropdownButtonFormField<int>(
                            key: const Key('rep-class'),
                            initialValue: c.classId,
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
                              for (final w in c.week)
                                DropdownMenuItem(
                                  value: w.classId,
                                  child: Text(w.name),
                                ),
                            ],
                            onChanged: (v) {
                              if (v != null) c.pick(v);
                            },
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                if (card == null || card.rows.isEmpty)
                  Text(
                    'دانش‌آموزی نیست.',
                    key: Key('rep-card-none'),
                    style: Web.small,
                  )
                else
                  WebTable(
                    key: const Key('rep-card-table'),
                    head: [
                      'دانش‌آموز',
                      for (final (_, n) in card.subjects) n,
                      'معدل',
                      'حضور',
                    ],
                    rows: [
                      for (final r in card.rows)
                        [
                          Text(
                            r.name,
                            style: Web.small.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          for (final (id, _) in card.subjects)
                            Text(faDigits(r.valueOf(id))),
                          Text(
                            r.average == null
                                ? '—'
                                : faDigits(r.average!.toStringAsFixed(2)),
                            key: Key('rep-avg-${r.studentId}'),
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            r.attendancePct == null
                                ? '—'
                                : '${Web.fa(r.attendancePct!)}٪',
                            key: Key('rep-att-${r.studentId}'),
                          ),
                        ],
                    ],
                  ),
                const SizedBox(height: 8),
                Text(
                  'میانگین‌ها از نمرات ثبت‌شده محاسبه می‌شوند؛ برای چاپ، دکمهٔ «چاپ» بالا.',
                  style: Web.small,
                ),
              ],
            ),
          ),
        ],
      );
    },
  );
}

// ─────────────────────────────── attendance report ───────────────────────────────

class DayReportController extends SchoolController {
  DayReportController({
    required super.source,
    required super.role,
    required super.uid,
  });

  String? date;
  List<DayClass> classes = const [];

  @override
  Future<void> read(SchoolRecords db) async {
    date ??= db.today();
    classes = await SchoolReports(db).day(date!);
  }

  Future<void> setDate(String iso) async {
    date = iso;
    await load();
  }

  Future<void> shift(int days) async {
    final d = DateTime.parse('${date ?? db?.today()}T12:00:00Z')
        .add(Duration(days: days));
    date = d.toIso8601String().substring(0, 10);
    await load();
  }
}

class DayReportScreen extends StatefulWidget {
  const DayReportScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final DayReportController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<DayReportScreen> createState() => _DayReportScreenState();
}

class _DayReportScreenState extends State<DayReportScreen> {
  DayReportController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  /// Row 172: web `PAGES['attendance-report']` exactly — pageHead «حضور و غیاب» + jdate with
  /// the Jalali date input; one card per class: name, «N حاضر از M» / «ثبت نشده», the red
  /// badges of the absent/late (or «همه حاضر»).
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) => SchoolPage(
      prefix: 'atr',
      title: 'حضور و غیاب',
      controller: c,
      sync: widget.sync,
      onRetry: widget.onRetry,
      body: const SizedBox.shrink(),
      sub: c.date == null ? null : Web.jdate(c.date),
      headActions: [
        if (c.date != null)
          SizedBox(
            width: 180,
            child: WebJalaliField(
              key: const Key('atr-date'),
              iso: c.date,
              onChanged: c.setDate,
            ),
          ),
      ],
      children: [
        for (final d in c.classes)
          WebCard(
            key: Key('atr-class-${d.classId}'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(d.name, style: Web.b)),
                    Text(
                      d.records > 0
                          ? '${Web.fa(d.present)} حاضر از ${Web.fa(d.records)}'
                          : 'ثبت نشده',
                      key: Key('atr-count-${d.classId}'),
                      style: Web.small,
                    ),
                  ],
                ),
                if (d.records > 0)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: d.notPresent.isEmpty
                        ? Text('همه حاضر', style: Web.small)
                        : WebWrap(
                            spacing: 4,
                            runSpacing: 4,
                            children: [
                              for (final (i, (n, l)) in d.notPresent.indexed)
                                WebBadge(
                                  '$n · $l',
                                  key: Key('atr-miss-${d.classId}-$i'),
                                  tone: WebTone.red,
                                ),
                            ],
                          ),
                  ),
              ],
            ),
          ),
      ],
    ),
  );
}

// ─────────────────────────────── leaves (manager) ───────────────────────────────

class LeaveDeskController extends SchoolController {
  LeaveDeskController({
    required super.source,
    required super.role,
    required super.uid,
  });

  List<LeaveRow> rows = const [];

  /// ردیف ۱۹۷: دانش‌آموزان فعال برای «ثبت مرخصی».
  List<LeavePick> students = const [];

  int get pending => rows.where((r) => r.pending).length;

  String get todayJalali =>
      JalaliDate.fromIso(
        (db?.now() ?? DateTime.now()).toUtc().toIso8601String().substring(
          0,
          10,
        ),
      )?.formatShort() ??
      '';

  @override
  Future<void> read(SchoolRecords db) async {
    final r = SchoolReports(db);
    rows = await r.leaves();
    students = await r.leaveStudents();
  }

  /// ردیف ۱۹۷: مدیر/معاون مرخصی را خودش ثبت می‌کند (تماس تلفنی ولی).
  Future<RecordWrite?> add(
    int? studentId,
    LeaveDraft d, {
    bool approve = true,
  }) {
    if (studentId == null) {
      formError = 'دانش‌آموز را انتخاب کنید';
      emit();
      return Future.value();
    }
    final issue = d.issue();
    if (issue != null) {
      formError = leaveIssueFa(issue);
      emit();
      return Future.value();
    }
    return run(
      (db) => SchoolReports(db).addLeave(
        studentId: studentId,
        date: d.fromIso!,
        dateTo: d.kind == 'day' ? d.toIso : null,
        kind: d.kind,
        timeFrom: LeaveDraft.hhmm(d.timeFrom.text),
        timeTo: LeaveDraft.hhmm(d.timeTo.text),
        type: d.type,
        reason: d.reason.text,
        attachment: d.attachment,
        approve: approve,
      ),
      form: true,
    );
  }

  Future<RecordWrite?> decide(int id, String status) =>
      run((db) => SchoolReports(db).decide(id, status));

  Future<RecordWrite?> delete(int id) =>
      run((db) => SchoolReports(db).deleteLeave(id));
}

class LeaveDeskScreen extends StatefulWidget {
  const LeaveDeskScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final LeaveDeskController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<LeaveDeskScreen> createState() => _LeaveDeskScreenState();
}

class _LeaveDeskScreenState extends State<LeaveDeskScreen> {
  LeaveDeskController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  Future<void> _delete(LeaveRow l) async {
    final ok = await confirmAction(
      context,
      prefix: 'lvd',
      title: 'حذف درخواست',
      message: 'این درخواست مرخصی حذف شود؟',
    );
    if (ok) await c.delete(l.id);
  }

  Future<void> _add() async {
    await openSchoolForm<void>(context, LeaveDeskForm(controller: c));
    c.clearForm();
  }

  /// Row 172: web `PAGES.leaves` (manager view) — pageHead «مرخصی و غیبت موجه» + «N درخواست»;
  /// per request: bold name, state badge, «date · reason», «تأیید» / «رد» / «حذف».
  /// ردیف ۱۹۷: «در انتظار» بالا، بازه/ساعت، نوع، کلاس، گواهی پیوست و «+ ثبت مرخصی».
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) => SchoolPage(
      prefix: 'lvd',
      title: 'مرخصی و غیبت موجه',
      controller: c,
      sync: widget.sync,
      onRetry: widget.onRetry,
      body: const SizedBox.shrink(),
      sub:
          '${faNumber(c.rows.length)} درخواست${c.pending > 0 ? ' · ${faNumber(c.pending)} در انتظار' : ''}',
      subKey: const Key('lvd-count'),
      headActions: [
        WebBtn(
          '+ ثبت مرخصی',
          key: const Key('lvd-add'),
          kind: WebBtnKind.primary,
          onPressed: c.busy || c.db == null ? null : _add,
        ),
      ],
      children: [
        if (c.rows.isEmpty)
          const WebEmpty('درخواستی ثبت نشده.', key: Key('lvd-none')),
        for (final l in c.rows)
          WebCard(
            key: Key('lvd-row-${l.id}'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        l.student.isEmpty ? '—' : l.student,
                        style: Web.b,
                      ),
                    ),
                    if (l.queued) ...[
                      const WebBadge('در صف ارسال', tone: WebTone.amber),
                      const SizedBox(width: 6),
                    ],
                    WebBadge(
                      l.statusFa,
                      key: Key('lvd-status-${l.id}'),
                      tone: l.status == 'approved'
                          ? WebTone.green
                          : l.status == 'rejected'
                          ? WebTone.red
                          : WebTone.amber,
                    ),
                  ],
                ),
                Text(
                  [
                    if (l.className.isNotEmpty) l.className,
                    l.whenFa(Web.jdate),
                    if (l.typeFa.isNotEmpty) l.typeFa,
                    if (l.reason.isNotEmpty) l.reason,
                  ].join(' · '),
                  key: Key('lvd-when-${l.id}'),
                  style: TextStyle(
                    fontSize: 12.5,
                    color: Web.muted,
                    height: 1.6,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: WebWrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (l.hasAttachment)
                        WebBtn(
                          '📎 گواهی',
                          key: Key('lvd-att-${l.id}'),
                          kind: WebBtnKind.ghost,
                          onPressed: () => showLeaveAttachment(
                            context,
                            'گواهی پیوست — ${l.student}',
                            l.attachment,
                          ),
                        ),
                      WebBtn(
                        'تأیید',
                        key: Key('lvd-approve-${l.id}'),
                        onPressed: c.busy
                            ? null
                            : () => c.decide(l.id, 'approved'),
                      ),
                      WebBtn(
                        'رد',
                        key: Key('lvd-reject-${l.id}'),
                        kind: WebBtnKind.ghost,
                        onPressed: c.busy
                            ? null
                            : () => c.decide(l.id, 'rejected'),
                      ),
                      WebBtn.delete(
                        'حذف',
                        key: Key('lvd-delete-${l.id}'),
                        onPressed: c.busy ? null : () => _delete(l),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
      ],
    ),
  );
}

/// ردیف ۱۹۷: «ثبت مرخصی» مدیر/معاون — دانش‌آموز، همان فیلدهای فرم ولی، و «همین حالا تأیید شود».
class LeaveDeskForm extends StatefulWidget {
  const LeaveDeskForm({super.key, required this.controller});
  final LeaveDeskController controller;

  /// انتخاب عکس گواهی — آزمون‌ها جایگزین می‌کنند.
  static Future<String?> Function()? pick;

  @override
  State<LeaveDeskForm> createState() => _LeaveDeskFormState();
}

class _LeaveDeskFormState extends State<LeaveDeskForm> {
  LeaveDeskController get c => widget.controller;
  int? _student;
  bool _approve = true;
  late final LeaveDraft _d = LeaveDraft(todayJalali: c.todayJalali);

  @override
  void dispose() {
    _d.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final res = await c.add(_student, _d, approve: _approve);
    if (res != null && mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) => SchoolForm(
      prefix: 'lvm',
      title: 'ثبت مرخصی دانش‌آموز',
      controller: c,
      submitLabel: 'ثبت مرخصی',
      onSubmit: c.busy ? () {} : _submit,
      fields: [
        SchoolFormFull(
          child: FieldBox(
            width: kFieldText,
            child: DropdownButtonFormField<int>(
              key: const Key('lvm-student'),
              isExpanded: true,
              initialValue: _student,
              decoration: InputDecoration(
                labelText: 'دانش‌آموز',
                errorText:
                    _student == null &&
                        c.formError == 'دانش‌آموز را انتخاب کنید'
                    ? checkFieldFa
                    : null,
              ),
              items: [
                for (final k in c.students)
                  DropdownMenuItem(value: k.id, child: Text(k.label)),
              ],
              onChanged: (v) => setState(() => _student = v),
            ),
          ),
        ),
        SchoolFormFull(
          child: LeaveFields(
            draft: _d,
            prefix: 'lvm',
            error: c.formError,
            pick: LeaveDeskForm.pick,
          ),
        ),
        SchoolFormFull(
          child: CheckboxListTile(
            key: const Key('lvm-approve'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _approve,
            title: const Text('همین حالا تأیید شود'),
            onChanged: (v) => setState(() => _approve = v ?? true),
          ),
        ),
      ],
    ),
  );
}
