// داشبورد کوییک (سه صحنه: مالی، برنامهٔ هفتگی/ورزشی، مدیریت) با داده‌های واقعی سامانه.
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../pulse/d2.dart';
import '../pulse/pulse.dart';
import '../pulse/web.dart';
import '../school/school_source.dart';

enum BoardMode { finance, fitness, admin }

final class BoardSnapshot {
  const BoardSnapshot({
    required this.todayIso,
    required this.me,
    required this.roleFa,
    required this.students,
    required this.presentToday,
    required this.absentToday,
    required this.lateToday,
    required this.totalBells,
    required this.weekCounts,
    required this.curBell,
    required this.nextBell,
    required this.walletTotal,
    required this.monthTotals,
    required this.recentContributions,
    required this.urgentFees,
    required this.appointments,
    required this.tuitionSchool,
  });

  final String todayIso;
  final String me;
  final String roleFa;
  final int students;
  final int presentToday;
  final int absentToday;
  final int lateToday;
  final int totalBells;
  final List<int> weekCounts; // 7 entries: 0=شنبه .. 6=جمعه
  final Bell? curBell;
  final Bell? nextBell;
  final int walletTotal;
  final List<({int year, int month, String label, int total})> monthTotals;
  final List<ContributionRow> recentContributions;
  final List<FeeItemRow> urgentFees;
  final List<ParentMsg> appointments;
  final bool tuitionSchool;
}

final class BoardController extends SchoolController {
  BoardController({
    required super.source,
    required super.role,
    required super.uid,
  });

  BoardSnapshot? data;
  BoardMode mode = BoardMode.finance;
  int monthOffset = 0; // ±24
  String filter = '';

  void setMode(BoardMode m) {
    if (mode == m) return;
    mode = m;
    notifyListeners();
  }

  void nextMode() {
    const all = BoardMode.values;
    setMode(all[(mode.index + 1) % all.length]);
  }

  void shiftMonth(int delta) {
    final next = (monthOffset + delta).clamp(-24, 24);
    if (next == monthOffset) return;
    monthOffset = next;
    notifyListeners();
  }

  void resetMonth() {
    if (monthOffset == 0) return;
    monthOffset = 0;
    notifyListeners();
  }

  void setFilter(String v) {
    filter = v.trim();
    notifyListeners();
  }

  @override
  Future<void> read(SchoolRecords db) async {
    final dash = await SchoolReports(db).dashboard();
    final (curBell, nextBell) = await SchoolReports(db).bells();
    final tt = await Timetable(db).view();

    final weekCounts = List<int>.filled(7, 0);
    var totalBells = 0;
    for (final s in tt.slots) {
      if (s.day >= 0 && s.day < 7) {
        weekCounts[s.day]++;
        totalBells++;
      }
    }

    final fin = FinanceBook(db);
    final contribs = await fin.contributionList();
    final tuition = contribs.any((c) => c.row.data['kind'] == 'tuition');
    var wallet = 0;
    for (final c in contribs) {
      wallet += c.amount.round();
    }

    final todayJalali =
        JalaliDate.fromIso(dash.today) ?? JalaliDate.fromDateTime(db.now());
    final monthTotals = <({int year, int month, String label, int total})>[];
    for (var i = 5; i >= 0; i--) {
      var m = todayJalali.month - i;
      var y = todayJalali.year;
      while (m <= 0) {
        m += 12;
        y -= 1;
      }
      var sum = 0;
      for (final c in contribs) {
        final jd = JalaliDate.fromIso(c.date);
        if (jd != null && jd.year == y && jd.month == m) {
          sum += c.amount.round();
        }
      }
      monthTotals.add((
        year: y,
        month: m,
        label: jalaliMonths[m - 1],
        total: sum,
      ));
    }

    final recent = contribs.take(6).toList();

    final fees = await FeesBook(db).itemList();
    final urgent = [
      for (final f in fees)
        if (f.active && (f.mandatory || f.dueDate.isNotEmpty)) f,
    ]..sort((a, b) => a.dueDate.compareTo(b.dueDate));

    final msgs = await ParentMessages(db).list();
    final appts = [
      for (final m in msgs)
        if (m.isAppointment && m.booked) m,
    ];

    data = BoardSnapshot(
      todayIso: dash.today,
      me: dash.me,
      roleFa: roleNameFa(db.role),
      students: dash.students,
      presentToday: dash.presentToday,
      absentToday: dash.absentToday,
      lateToday: dash.lateToday,
      totalBells: totalBells,
      weekCounts: weekCounts,
      curBell: curBell,
      nextBell: nextBell,
      walletTotal: wallet,
      monthTotals: monthTotals,
      recentContributions: recent,
      urgentFees: urgent.take(5).toList(),
      appointments: appts.take(5).toList(),
      tuitionSchool: tuition,
    );
  }
}

class BoardScreen extends StatefulWidget {
  const BoardScreen({
    super.key,
    required this.source,
    required this.role,
    required this.uid,
    required this.sync,
    this.onRetry,
  });

  final SchoolSource source;
  final String role;
  final int uid;
  final ValueNotifier<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<BoardScreen> createState() => _BoardScreenState();
}

class _BoardScreenState extends State<BoardScreen> {
  late final BoardController c = BoardController(
    source: widget.source,
    role: widget.role,
    uid: widget.uid,
  );

  @override
  void initState() {
    super.initState();
    c.load();
  }

  @override
  void dispose() {
    c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final d = c.data;
        return SchoolPage(
          prefix: 'qlb',
          title: 'داشبورد کوییک',
          controller: c,
          sync: widget.sync,
          onRetry: widget.onRetry,
          body: const SizedBox.shrink(),
          sub: d == null ? null : _greeting(context, d),
          headActions: [
            WebBtn(
              'تغییر حالت',
              key: const Key('qlb-switch-mode'),
              kind: WebBtnKind.primary,
              onPressed: c.nextMode,
            ),
          ],
          children: [
            if (d != null) ...[
              _ModeBar(mode: c.mode, onSelect: c.setMode),
              const SizedBox(height: 12),
              switch (c.mode) {
                BoardMode.finance => _FinanceScene(d: d),
                BoardMode.fitness => _FitnessScene(d: d, controller: c),
                BoardMode.admin => _AdminScene(d: d, controller: c),
              },
            ],
          ],
        );
      },
    );
  }

  String _greeting(BuildContext context, BoardSnapshot d) {
    final hour = WebClock.of(context).hour;
    final greet = hour < 12
        ? 'صبح بخیر'
        : hour < 17
        ? 'ظهر بخیر'
        : hour < 20
        ? 'عصر بخیر'
        : 'شب بخیر';
    final name = d.me.trim().isEmpty ? d.roleFa : d.me.trim();
    return '$greet، $name';
  }
}

class _ModeBar extends StatelessWidget {
  const _ModeBar({required this.mode, required this.onSelect});

  final BoardMode mode;
  final ValueChanged<BoardMode> onSelect;

  @override
  Widget build(BuildContext context) {
    return WebWrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        _chip(BoardMode.finance, 'مالی', 'qlb-mode-finance'),
        _chip(BoardMode.fitness, 'برنامه و تقویم', 'qlb-mode-fitness'),
        _chip(BoardMode.admin, 'مدیریت', 'qlb-mode-admin'),
      ],
    );
  }

  Widget _chip(BoardMode m, String label, String key) {
    final active = mode == m;
    return WebBtn(
      label,
      key: Key(key),
      kind: active ? WebBtnKind.primary : WebBtnKind.normal,
      onPressed: () => onSelect(m),
    );
  }
}

class _FinanceScene extends StatelessWidget {
  const _FinanceScene({required this.d});

  final BoardSnapshot d;

  @override
  Widget build(BuildContext context) {
    final maxMonth = d.monthTotals.fold<int>(
      1,
      (prev, e) => prev > e.total ? prev : e.total,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        D2Card(
          key: const Key('qlb-wallet-card'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              D2CardHead(
                title: d.tuitionSchool
                    ? 'کیف پول مدرسه (شهریه و کمک)'
                    : 'کیف پول مدرسه',
                link: 'ثبت و جزئیات',
                onLink: () => PulseInline.go(context, 'contributions'),
              ),
              Text(
                '${faNumber(d.walletTotal)} ریال',
                key: const Key('qlb-wallet-total'),
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: Web.ink,
                ),
              ),
              const SizedBox(height: 14),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  for (final m in d.monthTotals)
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              height:
                                  64 * (m.total / maxMonth).clamp(0.06, 1.0),
                              decoration: BoxDecoration(
                                color: m.total > 0 ? Web.primary : Web.line,
                                borderRadius: BorderRadius.circular(6),
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              m.label,
                              style: TextStyle(fontSize: 11, color: Web.muted),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        D2Card(
          key: const Key('qlb-urgent-fees'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              D2CardHead(
                title: 'پرداخت‌های ضروری',
                link: 'همهٔ هزینه‌ها',
                onLink: () => PulseInline.go(context, 'fees'),
              ),
              if (d.urgentFees.isEmpty)
                Text(
                  'مورد فوری ثبت نشده است.',
                  style: TextStyle(color: Web.muted),
                )
              else
                for (final f in d.urgentFees)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: WebItem(
                      title: f.title,
                      titleTrailing: [
                        if (f.dueDate.isNotEmpty)
                          WebBadge(
                            JalaliDate.fromIso(f.dueDate)?.formatShort() ??
                                f.dueDate,
                          ),
                      ],
                      sub: '${faNumber(f.amount)} ریال',
                    ),
                  ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        D2Card(
          key: const Key('qlb-recent-contribs'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const D2CardHead(title: 'تراکنش‌های اخیر'),
              if (d.recentContributions.isEmpty)
                Text(
                  'هنوز تراکنشی ثبت نشده است.',
                  style: TextStyle(color: Web.muted),
                )
              else
                for (final c in d.recentContributions)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: WebItem(
                      title: c.note.isEmpty ? 'کمک داوطلبانه' : c.note,
                      titleTrailing: [
                        WebBadge(
                          JalaliDate.fromIso(c.date)?.formatShort() ?? c.date,
                        ),
                      ],
                      sub: '${faNumber(c.amount)} ریال',
                    ),
                  ),
            ],
          ),
        ),
      ],
    );
  }
}

class _FitnessScene extends StatelessWidget {
  const _FitnessScene({required this.d, required this.controller});

  final BoardSnapshot d;
  final BoardController controller;

  @override
  Widget build(BuildContext context) {
    final todayJ = JalaliDate.fromIso(d.todayIso) ?? JalaliDate(1405, 8, 21);
    final viewMonth = _addMonths(todayJ, controller.monthOffset);
    final firstOfMonth = JalaliDate(viewMonth.year, viewMonth.month, 1);
    final daysInMonth = JalaliDate.monthLength(viewMonth.year, viewMonth.month);
    final startPad = firstOfMonth.weekday; // 0 = شنبه

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        D2Card(
          key: const Key('qlb-week-card'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              D2CardHead(
                title: 'برنامهٔ هفتگی',
                sub: '${Web.fa(d.totalBells)} زنگ چیده‌شده',
                link: 'ویرایش برنامه',
                onLink: () => PulseInline.go(context, 'schedule'),
              ),
              for (var i = 0; i < 7; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 76,
                        child: Text(
                          jalaliWeekdays[i],
                          style: TextStyle(
                            fontWeight: todayJ.weekday == i
                                ? FontWeight.w800
                                : FontWeight.w500,
                            color: Web.ink,
                          ),
                        ),
                      ),
                      Expanded(
                        child: Text(
                          d.weekCounts[i] > 0
                              ? '${Web.fa(d.weekCounts[i])} زنگ'
                              : 'بدون برنامه',
                          style: TextStyle(
                            color: d.weekCounts[i] > 0 ? Web.ink : Web.muted,
                          ),
                        ),
                      ),
                      if (todayJ.weekday == i)
                        const WebBadge('امروز', tone: WebTone.green),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        D2Card(
          key: const Key('qlb-calendar-card'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      '${viewMonth.monthName} ${Web.fa(viewMonth.year)}',
                      key: const Key('qlb-cal-title'),
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: Web.ink,
                      ),
                    ),
                  ),
                  WebBtn(
                    'ماه قبل',
                    key: const Key('qlb-cal-prev'),
                    onPressed: () => controller.shiftMonth(-1),
                  ),
                  const SizedBox(width: 6),
                  if (controller.monthOffset != 0) ...[
                    WebBtn(
                      'امروز',
                      key: const Key('qlb-cal-today'),
                      onPressed: controller.resetMonth,
                    ),
                    const SizedBox(width: 6),
                  ],
                  WebBtn(
                    'ماه بعد',
                    key: const Key('qlb-cal-next'),
                    onPressed: () => controller.shiftMonth(1),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              GridView.count(
                crossAxisCount: 7,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 4,
                crossAxisSpacing: 4,
                children: [
                  for (final w in Web.jDays)
                    Center(
                      child: Text(
                        w.characters.first,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Web.muted,
                        ),
                      ),
                    ),
                  for (var p = 0; p < startPad; p++) const SizedBox.shrink(),
                  for (var day = 1; day <= daysInMonth; day++)
                    _CalDay(
                      day: day,
                      isToday:
                          viewMonth.year == todayJ.year &&
                          viewMonth.month == todayJ.month &&
                          day == todayJ.day,
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  JalaliDate _addMonths(JalaliDate base, int delta) {
    var m = base.month + delta;
    var y = base.year;
    while (m > 12) {
      m -= 12;
      y += 1;
    }
    while (m <= 0) {
      m += 12;
      y -= 1;
    }
    return JalaliDate(y, m, 1);
  }
}

class _CalDay extends StatelessWidget {
  const _CalDay({required this.day, required this.isToday});

  final int day;
  final bool isToday;

  @override
  Widget build(BuildContext context) {
    return Container(
      key: isToday ? const Key('qlb-cal-today-cell') : null,
      decoration: BoxDecoration(
        color: isToday ? Web.primary : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        border: isToday ? null : Border.all(color: Web.line),
      ),
      alignment: Alignment.center,
      child: Text(
        Web.fa(day),
        style: TextStyle(
          fontSize: 12,
          fontWeight: isToday ? FontWeight.w800 : FontWeight.w500,
          color: isToday ? Colors.white : Web.ink,
        ),
      ),
    );
  }
}

class _AdminScene extends StatelessWidget {
  const _AdminScene({required this.d, required this.controller});

  final BoardSnapshot d;
  final BoardController controller;

  @override
  Widget build(BuildContext context) {
    final pct = d.students > 0
        ? (d.presentToday * 100 / d.students).round().clamp(0, 100)
        : 0;
    final q = controller.filter;
    final appts = q.isEmpty
        ? d.appointments
        : [
            for (final a in d.appointments)
              if (a.studentName.contains(q) || a.toLabel.contains(q)) a,
          ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        PulseStatGrid(
          children: [
            PulseStat(
              id: 'qlb-students',
              icon: Icons.groups_outlined,
              label: 'دانش‌آموزان',
              value: Web.fa(d.students),
            ),
            PulseStat(
              id: 'qlb-present',
              icon: Icons.check_circle_outline,
              label: 'حاضر امروز',
              value: '${Web.fa(d.presentToday)} (${Web.fa(pct)}٪)',
            ),
            PulseStat(
              id: 'qlb-absent',
              icon: Icons.event_busy_outlined,
              label: 'غایب / تأخیر',
              value: '${Web.fa(d.absentToday)} / ${Web.fa(d.lateToday)}',
            ),
            PulseStat(
              id: 'qlb-bells',
              icon: Icons.schedule_outlined,
              label: 'زنگ چیده‌شده',
              value: Web.fa(d.totalBells),
            ),
          ],
        ),
        const SizedBox(height: 12),
        D2Card(
          key: const Key('qlb-admin-appts'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              D2CardHead(
                title: 'ملاقات‌های اولیا',
                link: 'پیام اولیا',
                onLink: () => PulseInline.go(context, 'pmsgs'),
              ),
              FieldBox(
                width: kFieldSearch,
                child: TextField(
                  key: const Key('qlb-admin-filter'),
                  decoration: webInput(hint: 'جست‌وجو در ملاقات‌ها…'),
                  onChanged: controller.setFilter,
                ),
              ),
              const SizedBox(height: 10),
              if (appts.isEmpty)
                Text(
                  'ملاقاتی ثبت نشده است.',
                  style: TextStyle(color: Web.muted),
                )
              else
                for (final a in appts)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: WebItem(
                      title: a.studentName.isEmpty ? a.toLabel : a.studentName,
                      titleTrailing: [
                        if (a.apptDate.isNotEmpty)
                          WebBadge(
                            JalaliDate.fromIso(a.apptDate)?.formatShort() ??
                                a.apptDate,
                          ),
                      ],
                      sub: a.apptTime.isEmpty
                          ? a.toLabel
                          : '${a.toLabel} · ${Web.fa(a.apptTime)}',
                    ),
                  ),
            ],
          ),
        ),
      ],
    );
  }
}
