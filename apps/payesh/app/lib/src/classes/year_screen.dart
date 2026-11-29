// Row 195, wave 2 — «سال تحصیلی و پیش‌ثبت‌نام» on the classes page (manager): the running year,
// the pre-registrations for next year (added while this year runs) and «بستن سال و ارتقا»: one
// confirmed action that promotes every student (or keeps / graduates / removes them), maps each
// class to its next-grade class, enrolls the accepted pre-registrations and starts the new year.
// Logic: payesh_sync YearRollover (year_rollover.dart); the server checks every row it sends.
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../pulse/web.dart';
import '../school/school_source.dart';
import 'classes_screen.dart';

/// The card at the end of the classes page.
class YearCard extends StatelessWidget {
  const YearCard({super.key, required this.controller, required this.open});
  final ClassesController controller;
  final Future<void> Function(Widget page) open;

  @override
  Widget build(BuildContext context) {
    final c = controller;
    final p = c.year!;
    final next = p.nextTitle;
    final mine = [
      for (final r in p.preregs)
        if (r.year == next || r.year == p.title) r,
    ];
    return WebCard(
      key: const Key('cls-year'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          WebCardHead(
            title: p.title.isEmpty
                ? 'سال تحصیلی'
                : 'سال تحصیلی ${Web.fa(p.title)}',
            icon: '📅',
            actions: [
              if (next.isNotEmpty)
                WebBtn(
                  '+ پیش‌ثبت‌نام ${Web.fa(next)}',
                  key: const Key('cls-prereg-add'),
                  onPressed: c.busy
                      ? null
                      : () => open(PreregFormPage(controller: c, year: next)),
                ),
              WebBtn(
                'بستن سال و ارتقا',
                key: const Key('cls-year-close'),
                kind: WebBtnKind.primary,
                onPressed: c.busy
                    ? null
                    : () => open(YearClosePage(controller: c)),
              ),
            ],
          ),
          Text(
            '${Web.fa(p.students.length)} دانش‌آموز فعال · پایان سال: '
            '${Web.fa(p.count(YearOutcome.promote))} ارتقا، '
            '${Web.fa(p.count(YearOutcome.graduate))} فارغ‌التحصیل'
            '${p.unknownGrades == 0 ? '' : '، ${Web.fa(p.unknownGrades)} بدون پایه (همان‌جا می‌مانند)'}'
            '${next.isEmpty ? '' : ' · پیش‌ثبت‌نام ${Web.fa(next)}: ${Web.fa(p.preregsOf(PreregStatus.accepted))} پذیرفته، ${Web.fa(p.preregsOf(PreregStatus.pending))} در انتظار'}',
            key: const Key('cls-year-summary'),
            style: Web.small,
          ),
          if (p.history.isNotEmpty)
            Text(
              'سال‌های بسته‌شده: ${[for (final h in p.history.take(3)) Web.fa(h['title'])].join('، ')}',
              key: const Key('cls-year-history'),
              style: Web.small,
            ),
          if (mine.isNotEmpty)
            WebList(
              children: [
                for (final r in mine)
                  WebItem(
                    key: Key('cls-prereg-${r.id}'),
                    title: r.name,
                    onTap: c.busy
                        ? null
                        : () => open(
                            PreregFormPage(controller: c, year: r.year, row: r),
                          ),
                    titleTrailing: [
                      WebBadge(
                        r.status.labelFa,
                        key: Key('cls-prereg-status-${r.id}'),
                        tone: switch (r.status) {
                          PreregStatus.accepted => WebTone.green,
                          PreregStatus.rejected => WebTone.red,
                          PreregStatus.pending => WebTone.amber,
                        },
                      ),
                    ],
                    sub: [
                      'پایهٔ ${r.grade}${r.field.isEmpty ? '' : ' · ${r.field}'}',
                      'سال ${Web.fa(r.year)}',
                      if (r.parentPhone.isNotEmpty)
                        'همراه ولی ${Web.fa(r.parentPhone)}',
                    ].join(' · '),
                    actions: [
                      if (r.status != PreregStatus.accepted)
                        WebBtn(
                          'پذیرش',
                          key: Key('cls-prereg-accept-${r.id}'),
                          kind: WebBtnKind.ghost,
                          onPressed: c.busy
                              ? null
                              : () => c.setPrereg(r.id, PreregStatus.accepted),
                        ),
                      if (r.status != PreregStatus.rejected)
                        WebBtn(
                          'رد',
                          key: Key('cls-prereg-reject-${r.id}'),
                          kind: WebBtnKind.ghost,
                          onPressed: c.busy
                              ? null
                              : () => c.setPrereg(r.id, PreregStatus.rejected),
                        ),
                      WebBtn.delete(
                        'حذف',
                        key: Key('cls-prereg-delete-${r.id}'),
                        onPressed: c.busy
                            ? null
                            : () async {
                                final ok = await confirmAction(
                                  context,
                                  prefix: 'prereg',
                                  title: 'حذف پیش‌ثبت‌نام',
                                  message: 'پیش‌ثبت‌نام «${r.name}» حذف شود؟',
                                );
                                if (ok) await c.deletePrereg(r.id);
                              },
                      ),
                    ],
                  ),
              ],
            )
          else
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                'هنوز پیش‌ثبت‌نامی برای سال بعد نیست. «پذیرفته»ها با بستن سال دانش‌آموز سال تازه می‌شوند.',
                key: const Key('cls-prereg-none'),
                style: Web.small,
              ),
            ),
        ],
      ),
    );
  }
}

/// Form «پیش‌ثبت‌نام سال بعد».
class PreregFormPage extends StatefulWidget {
  const PreregFormPage({
    super.key,
    required this.controller,
    required this.year,
    this.row,
  });
  final ClassesController controller;
  final String year;
  final Prereg? row;

  @override
  State<PreregFormPage> createState() => _PreregFormPageState();
}

class _PreregFormPageState extends State<PreregFormPage> {
  late final name = TextEditingController(text: widget.row?.name ?? '');
  late final nid = TextEditingController(text: widget.row?.nationalId ?? '');
  late final parent = TextEditingController(text: widget.row?.parentName ?? '');
  late final phone = TextEditingController(text: widget.row?.parentPhone ?? '');
  late final note = TextEditingController(text: widget.row?.note ?? '');
  late String? grade = widget.row?.grade;
  late String field = widget.row?.field ?? '';

  @override
  void dispose() {
    for (final t in [name, nid, parent, phone, note]) {
      t.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final p = c.year;
    final level = p?.level ?? '';
    final grades = levelGrades[level] ?? gradeNamesFa;
    final st = c.view?.structure;
    final fields = st?.allowedFields ?? const <String>[];
    return SchoolForm(
      prefix: 'pr',
      title: widget.row == null
          ? 'پیش‌ثبت‌نام سال ${Web.fa(widget.year)}'
          : 'پیش‌ثبت‌نام — ${widget.row!.name}',
      controller: c,
      submitLabel: widget.row == null ? 'ثبت پیش‌ثبت‌نام' : 'ذخیرهٔ تغییرات',
      onSubmit: () async {
        final r = await c.savePrereg(
          id: widget.row?.id,
          year: widget.year,
          name: name.text,
          grade: grade ?? '',
          field: field,
          nationalId: nid.text,
          parentName: parent.text,
          parentPhone: phone.text,
          note: note.text,
        );
        if (r != null && context.mounted) Navigator.pop(context);
      },
      fields: [
        SchoolField('pr-f-name', 'نام و نام خانوادگی', name),
        FieldBox(
          width: kFieldText,
          child: DropdownButtonFormField<String>(
            key: const Key('pr-f-grade'),
            isExpanded: true,
            initialValue: grades.contains(grade) ? grade : null,
            decoration: const InputDecoration(labelText: 'پایه در سال بعد'),
            items: [
              for (final g in grades)
                DropdownMenuItem(value: g, child: Text(g)),
            ],
            onChanged: (v) => setState(() => grade = v),
          ),
        ),
        if (st?.fieldBased ?? false)
          FieldBox(
            width: kFieldText,
            child: DropdownButtonFormField<String>(
              key: const Key('pr-f-field'),
              isExpanded: true,
              initialValue: fields.contains(field) ? field : null,
              decoration: const InputDecoration(labelText: 'رشته'),
              items: [
                for (final f in fields)
                  DropdownMenuItem(value: f, child: Text(f)),
              ],
              onChanged: (v) => setState(() => field = v ?? ''),
            ),
          ),
        SchoolField('pr-f-nid', 'کد ملی', nid, numeric: true),
        SchoolField('pr-f-parent', 'نام ولی', parent),
        SchoolField('pr-f-phone', 'همراه ولی', phone, numeric: true),
        SchoolField(
          'pr-f-note',
          'یادداشت (مدرسهٔ قبلی، معدل، …)',
          note,
          lines: 2,
        ),
        const Text(
          'پیش‌ثبت‌نام تا بستن سال جاری کاربر نیست: وارد برنامه نمی‌شود و در فهرست‌ها شمرده نمی‌شود. '
          'با «پذیرش» و بستن سال، دانش‌آموز سال تازه می‌شود.',
          key: Key('pr-hint'),
        ),
      ],
    );
  }
}

/// «بستن سال و ارتقا».
class YearClosePage extends StatefulWidget {
  const YearClosePage({super.key, required this.controller});
  final ClassesController controller;

  @override
  State<YearClosePage> createState() => _YearClosePageState();
}

class _YearClosePageState extends State<YearClosePage> {
  late final YearPlan plan = widget.controller.year!;
  late final title = TextEditingController(text: plan.nextTitle);
  final outcomes = <int, YearOutcome>{};
  late final targets = <int, int?>{
    for (final c in plan.classes) c.id: c.target,
  };

  @override
  void dispose() {
    title.dispose();
    super.dispose();
  }

  String _line() {
    String n(YearOutcome o) => Web.fa(plan.count(o, outcomes));
    final enroll = plan.preregs
        .where((p) => p.status == PreregStatus.accepted)
        .length;
    return '${n(YearOutcome.promote)} ارتقا، ${n(YearOutcome.repeat)} تکرار پایه، '
        '${n(YearOutcome.graduate)} فارغ‌التحصیل، ${n(YearOutcome.leave)} ترک تحصیل/انتقال'
        '${enroll == 0 ? '' : ' · ${Web.fa(enroll)} پیش‌ثبت‌نام پذیرفته ثبت‌نام می‌شود'}';
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    final byGrade = <String, List<RolloverRow>>{};
    for (final s in plan.students) {
      (byGrade[s.grade.isEmpty ? 'بدون پایه' : s.grade] ??= []).add(s);
    }
    return SchoolForm(
      prefix: 'yc',
      title: 'بستن سال ${Web.fa(plan.title)} و ارتقا',
      controller: c,
      submitLabel: 'بستن سال و آغاز سال تازه',
      onSubmit: () async {
        final ok = await confirmAction(
          context,
          prefix: 'yc',
          title: 'بستن سال تحصیلی',
          message:
              'سال «${Web.fa(plan.title)}» بسته و «${Web.fa(title.text)}» آغاز شود؟\n${_line()}\n'
              'فارغ‌التحصیل‌ها و ترک‌تحصیلی‌ها غیرفعال می‌شوند (پرونده و نمره‌هایشان می‌ماند).',
          confirm: 'بستن سال',
        );
        if (!ok) return;
        final r = await c.closeYear(
          plan,
          title: title.text,
          outcomes: outcomes,
          targets: targets,
        );
        if (r != null && context.mounted) Navigator.pop(context);
      },
      fields: [
        SchoolFormFull(
          child: Text(
            _line(),
            key: const Key('yc-summary'),
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
        SchoolField('yc-f-title', 'عنوان سال تحصیلی تازه', title),
        if (plan.classes.isNotEmpty)
          SchoolFormFull(
            child: Column(
              key: const Key('yc-classes'),
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'کلاس سال بعدِ ارتقایافته‌ها',
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
                for (final k in plan.classes)
                  Row(
                    children: [
                      Expanded(child: Text('${k.name} ←')),
                      Expanded(
                        child: DropdownButton<int?>(
                          key: Key('yc-class-${k.id}'),
                          isExpanded: true,
                          value: targets[k.id],
                          items: [
                            const DropdownMenuItem<int?>(
                              value: null,
                              child: Text('بدون کلاس (به «پیگیری»)'),
                            ),
                            for (final (id, n) in k.choices)
                              DropdownMenuItem<int?>(value: id, child: Text(n)),
                          ],
                          onChanged: (v) => setState(() => targets[k.id] = v),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        SchoolFormFull(
          child: Column(
            key: const Key('yc-students'),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'نتیجهٔ هر دانش‌آموز (پیش‌فرض: ارتقا؛ آخرین پایهٔ مقطع: فارغ‌التحصیل) — مردودها را «تکرار پایه» کنید',
                style: TextStyle(fontWeight: FontWeight.w600),
              ),
              for (final e in byGrade.entries)
                ExpansionTile(
                  key: Key('yc-grade-${e.key}'),
                  title: Text('${e.key} — ${Web.fa(e.value.length)} دانش‌آموز'),
                  children: [
                    for (final s in e.value)
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${s.name}${s.className.isEmpty ? '' : ' · ${s.className}'}',
                            ),
                          ),
                          Expanded(
                            child: DropdownButton<YearOutcome>(
                              key: Key('yc-out-${s.id}'),
                              isExpanded: true,
                              value: outcomes[s.id] ?? s.defaultOutcome,
                              items: [
                                for (final o in s.choices)
                                  DropdownMenuItem(
                                    value: o,
                                    child: Text(
                                      o == YearOutcome.promote
                                          ? 'ارتقا به ${s.step.next}'
                                          : o.labelFa,
                                    ),
                                  ),
                              ],
                              onChanged: (v) => setState(() {
                                if (v != null) outcomes[s.id] = v;
                              }),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
            ],
          ),
        ),
      ],
    );
  }
}
