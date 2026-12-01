// Row 222 — «دفتر هزینهٔ دانش‌آموزی» (سرویس، اردو، لوازم، بیمه، تغذیه، لباس فرم، سایر).
//
// همتای بومیِ «صفحهٔ هزینه‌ها» در کلاینت وب (client/pages.js PAGES.fees) — همان کالکشن‌ها
// (fee_items · fee_assignments · fee_payments) با همان قاعده‌ها؛ بدهی = تخصیصِ غیرِبخشوده −
// پرداخت؛ «بخشوده» روی ردیف تخصیص است؛ ثبت پرداخت دستی است (بدون درگاه آنلاین).
// مدیر همه‌چیز را می‌بیند و ولی در «فرزندان» فقط هزینه‌ها/پرداخت‌های همان فرزند را می‌بیند.
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../family/family_controller.dart' show jalaliToIso;
import '../pulse/web.dart';
import '../school/school_source.dart';

String rialsFa(int v) => '${faNumber(v)} ریال';

String _isoDayFa(String iso) =>
    JalaliDate.fromIso(iso)?.formatShort() ?? Web.fa(iso);

String _todayJalali() => JalaliDate.fromDateTime(DateTime.now()).slash;

/// یک ردیف «تخصیص + پرداخت‌هایش» برای نمایش (نگاشت assignmentDebts روی ردیف‌های محلی).
final class FeeAssignmentView {
  const FeeAssignmentView({
    required this.id,
    required this.studentId,
    required this.title,
    required this.amount,
    required this.dueDate,
    required this.installments,
    required this.waived,
    required this.paid,
    required this.remaining,
    required this.settled,
  });

  factory FeeAssignmentView.fromMap(Map<String, Object?> m) =>
      FeeAssignmentView(
        id: SchoolRecords.asInt(m['id']) ?? 0,
        studentId: SchoolRecords.asInt(m['student_id']) ?? 0,
        title: SchoolRecords.str(m['title']),
        amount: SchoolRecords.asInt(m['amount']) ?? 0,
        dueDate: SchoolRecords.str(m['due_date']),
        installments: SchoolRecords.asInt(m['installments']) ?? 1,
        waived: SchoolRecords.str(m['status']) == 'waived',
        paid: SchoolRecords.asInt(m['paid']) ?? 0,
        remaining: SchoolRecords.asInt(m['remaining']) ?? 0,
        settled: m['settled'] == true,
      );

  final int id;
  final int studentId;
  final String title;
  final int amount;
  final String dueDate;
  final int installments;
  final bool waived;
  final int paid;
  final int remaining;
  final bool settled;
}

/// یک ردیف «ماندهٔ همهٔ تخصیص‌های یک دانش‌آموز» (جدول بدهکاران).
final class FeeStudentDebt {
  const FeeStudentDebt({
    required this.studentId,
    required this.name,
    required this.className,
    required this.assigned,
    required this.paid,
    required this.debt,
    required this.count,
  });

  final int studentId;
  final String name;
  final String className;
  final int assigned;
  final int paid;
  final int debt;
  final int count;
}

class FeesController extends SchoolController {
  FeesController({
    required super.source,
    required super.role,
    required super.uid,
  });

  List<FeeItemRow> items = const [];
  List<FeeAssignmentRow> assignments = const [];
  List<FeePaymentRow> payments = const [];
  Map<int, String> students = const {};
  Map<int, String> classes = const {};
  Map<int, Map<String, Object?>> _usersCache = const {};

  List<Map<String, Object?>> get _assignMaps => [
    for (final a in assignments) {...a.data, 'id': a.id},
  ];
  List<Map<String, Object?>> get _payMaps => [
    for (final p in payments) {...p.data, 'id': p.id},
  ];

  ({int assigned, int waived, int paid, int debt}) get totals =>
      debtOf(_assignMaps, _payMaps);

  /// تخصیص‌ها با مانده‌شان (حذف‌شده‌ها کنار گذاشته‌اند).
  List<FeeAssignmentView> get views => [
    for (final m in assignmentDebts(_assignMaps, _payMaps))
      FeeAssignmentView.fromMap(m),
  ];

  List<FeeAssignmentView> get openAssigns =>
      views.where((v) => !v.settled).toList();

  /// جدول بدهکاران: همهٔ دانش‌آموزانی که حداقل یک تخصیص دارند، بیشترین مانده اول.
  List<FeeStudentDebt> get perStudent {
    final byStudent = <int, List<Map<String, Object?>>>{};
    for (final a in _assignMaps) {
      byStudent
          .putIfAbsent(SchoolRecords.asInt(a['student_id']) ?? 0, () => [])
          .add(a);
    }
    final payByStudent = <int, List<Map<String, Object?>>>{};
    for (final p in _payMaps) {
      payByStudent
          .putIfAbsent(SchoolRecords.asInt(p['student_id']) ?? 0, () => [])
          .add(p);
    }
    final out = <FeeStudentDebt>[];
    for (final e in byStudent.entries) {
      if (e.key == 0) continue;
      final t = debtOf(e.value, payByStudent[e.key] ?? const []);
      out.add(
        FeeStudentDebt(
          studentId: e.key,
          name: students[e.key] ?? '—',
          className: _classOf(e.key),
          assigned: t.assigned,
          paid: t.paid,
          debt: t.debt,
          count: e.value.length,
        ),
      );
    }
    out.sort((a, b) => b.debt.compareTo(a.debt));
    return out;
  }

  int get debtorCount => perStudent.where((r) => r.debt > 0).length;

  String _classOf(int studentId) {
    final u = _usersCache[studentId];
    if (u == null) return '—';
    return classes[SchoolRecords.asInt(u['class_id']) ?? -1] ?? '—';
  }

  String itemTitle(int itemId, [String fallback = '']) {
    for (final i in items) {
      if (i.id == itemId) return i.title;
    }
    return fallback.isNotEmpty ? fallback : 'هزینه';
  }

  @override
  Future<void> read(SchoolRecords db) async {
    final b = FeesBook(db);
    items = await b.itemList();
    assignments = await b.assignmentList();
    payments = await b.paymentList();
    final users = await db.allOrEmpty('users');
    _usersCache = {for (final u in users) u.id: u.data};
    students = {
      for (final u in users)
        if (SchoolRecords.str(u.data['role']) == 'student' &&
            u.data['active'] != false)
          u.id: SchoolRecords.str(u.data['name']),
    };
    classes = {
      for (final cl in await db.allOrEmpty('classes'))
        if (SchoolRecords.str(cl.data['kind'] ?? 'class') != 'room')
          cl.id: SchoolRecords.str(cl.data['name']),
    };
  }

  Future<bool> addItem({
    required String kind,
    required String title,
    required String amount,
    String applies = 'school',
    int? classId,
    int? studentId,
    bool mandatory = true,
    String dueJalali = '',
    int installments = 1,
    String note = '',
  }) async {
    final iso = dueJalali.trim().isEmpty ? '' : jalaliToIso(dueJalali);
    if (dueJalali.trim().isNotEmpty && iso == null) {
      formError = 'تاریخ را مثل ۱۴۰۵/۰۹/۰۶ بنویسید';
      emit();
      return false;
    }
    final rials = int.tryParse(SchoolRecords.digitsOnly(amount));
    if (rials == null || rials <= 0) {
      formError = feesIssueFa['amount'];
      emit();
      return false;
    }
    final r = await run(
      (db) => FeesBook(db).addItem(
        kind: kind,
        title: title,
        amount: rials,
        applies: applies,
        classId: classId,
        studentId: studentId,
        mandatory: mandatory,
        dueDate: iso ?? '',
        installments: installments,
        note: note,
      ),
      form: true,
    );
    return r != null;
  }

  Future<bool> updateItem(
    FeeItemRow item, {
    required String kind,
    required String title,
    required String amount,
    String applies = 'school',
    int? classId,
    int? studentId,
    bool mandatory = true,
    String dueJalali = '',
    int installments = 1,
    String note = '',
    bool? active,
  }) async {
    final iso = dueJalali.trim().isEmpty ? '' : jalaliToIso(dueJalali);
    if (dueJalali.trim().isNotEmpty && iso == null) {
      formError = 'تاریخ را مثل ۱۴۰۵/۰۹/۰۶ بنویسید';
      emit();
      return false;
    }
    final rials = int.tryParse(SchoolRecords.digitsOnly(amount));
    if (rials == null || rials <= 0) {
      formError = feesIssueFa['amount'];
      emit();
      return false;
    }
    final r = await run(
      (db) => FeesBook(db).updateItem(
        item.id,
        kind: kind,
        title: title,
        amount: rials,
        applies: applies,
        classId: classId,
        studentId: studentId,
        mandatory: mandatory,
        dueDate: iso ?? '',
        installments: installments,
        note: note,
        active: active,
      ),
      form: true,
    );
    return r != null;
  }

  Future<void> toggleItem(FeeItemRow it) =>
      run((db) => FeesBook(db).updateItem(it.id, active: !it.active));

  Future<void> removeItem(FeeItemRow it) =>
      run((db) => FeesBook(db).removeItem(it.id));

  Future<int?> assign({
    required int itemId,
    required String scope,
    int? classId,
    int? studentId,
  }) async {
    final r = await run(
      (db) => FeesBook(db).assignScope(
        itemId: itemId,
        scope: scope,
        classId: classId,
        studentId: studentId,
      ),
    );
    if (r == null) return null;
    return assignments.length;
  }

  Future<bool> addPayment({
    required int assignmentId,
    required String amount,
    required String dateJalali,
    String receiptNo = '',
    String method = 'cash',
    String note = '',
  }) async {
    final iso = jalaliToIso(dateJalali);
    if (iso == null) {
      formError = 'تاریخ را مثل ۱۴۰۵/۰۹/۰۶ بنویسید';
      emit();
      return false;
    }
    final rials = int.tryParse(SchoolRecords.digitsOnly(amount));
    if (rials == null || rials <= 0) {
      formError = feesIssueFa['amount'];
      emit();
      return false;
    }
    final r = await run(
      (db) => FeesBook(db).addPayment(
        assignmentId: assignmentId,
        amount: rials,
        date: iso,
        receiptNo: receiptNo,
        method: method,
        note: note,
      ),
      form: true,
    );
    return r != null;
  }

  Future<void> waive(FeeAssignmentView v) =>
      run((db) => FeesBook(db).waiveAssignment(v.id));

  Future<void> removeAssignment(FeeAssignmentView v) =>
      run((db) => FeesBook(db).removeAssignment(v.id));

  Future<void> removePayment(FeePaymentRow p) =>
      run((db) => FeesBook(db).removePayment(p.id));
}

// ─── صفحه ────────────────────────────────────────────────────────────────

class FeesScreen extends StatefulWidget {
  const FeesScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });

  final FeesController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<FeesScreen> createState() => _FeesScreenState();
}

class _FeesScreenState extends State<FeesScreen> {
  FeesController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  Future<void> _add([FeeItemRow? edit]) async {
    c.clearForm();
    await openPanel<void>(
      context,
      (_) => _FeeItemForm(controller: c, item: edit),
    );
  }

  Future<void> _removeItem(FeeItemRow it) async {
    final ok = await confirmAction(
      context,
      prefix: 'fee',
      title: 'حذف هزینه',
      message: '«${it.title}» حذف شود؟ تخصیص‌های قبلی سر جایشان می‌مانند.',
    );
    if (ok) await c.removeItem(it);
  }

  Future<void> _waive(FeeAssignmentView v) async {
    final ok = await confirmAction(
      context,
      prefix: 'fee',
      title: 'بخشودگی',
      message:
          '«${v.title}» برای ${c.students[v.studentId] ?? '—'} بخشوده شود؟',
      confirm: 'بخشودگی',
    );
    if (ok) await c.waive(v);
  }

  Future<void> _removeAssignment(FeeAssignmentView v) async {
    final ok = await confirmAction(
      context,
      prefix: 'fee',
      title: 'حذف تخصیص',
      message: 'تخصیص «${v.title}» حذف شود؟ (پرداخت‌هایش جداگانه می‌مانند)',
    );
    if (ok) await c.removeAssignment(v);
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final totals = c.totals;
        final perStudent = c.perStudent;
        return SchoolPage(
          prefix: 'fee',
          title: 'دفتر هزینهٔ دانش‌آموزی',
          controller: c,
          sync: widget.sync,
          onRetry: widget.onRetry,
          body: const SizedBox.shrink(),
          sub:
              'تخصیص ${faNumber(totals.assigned)} − پرداخت ${faNumber(totals.paid)}'
              ' = ماندهٔ ${faNumber(totals.debt)} ریال',
          subKey: const Key('fee-total'),
          headActions: [
            WebBtn(
              '+ هزینهٔ جدید',
              key: const Key('fee-add'),
              kind: WebBtnKind.primary,
              onPressed: () => _add(),
            ),
          ],
          children: [
            WebGrid(
              children: [
                WebStat(
                  icon: 'pen',
                  num: Web.fa(c.items.length),
                  label: 'هزینهٔ تعریف‌شده',
                  numKey: const Key('fee-stat-items'),
                ),
                WebStat(
                  icon: 'users',
                  num: Web.fa(c.assignments.length),
                  label: 'تخصیص',
                  numKey: const Key('fee-stat-assigns'),
                ),
                WebStat(
                  icon: 'chart',
                  num: faNumber(totals.debt),
                  label: 'ماندهٔ کل (ریال)',
                  numKey: const Key('fee-stat-debt'),
                  numColor: totals.debt > 0 ? Web.amber : Web.green,
                ),
              ],
            ),
            _itemsCard(context),
            _AssignCard(controller: c),
            _PaymentCard(controller: c),
            _debtorsCard(perStudent, totals),
          ],
        );
      },
    );
  }

  Widget _itemsCard(BuildContext context) => WebCard(
    key: const Key('fee-items-card'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _cardHead(context, 'تعریف هزینه‌ها'),
        if (c.items.isEmpty)
          const WebEmpty(
            'هنوز هزینه‌ای تعریف نشده است — «+ هزینهٔ جدید» را بزنید (سرویس، اردو، لوازم، بیمه، تغذیه، لباس فرم یا سایر).',
            key: Key('fee-items-empty'),
          )
        else
          for (final it in c.items)
            WebItem(
              key: Key('fee-item-${it.id}'),
              title: it.title,
              titleTrailing: [
                WebBadge(it.kindFa, tone: WebTone.purple),
                if (it.mandatory)
                  const WebBadge('اجباری')
                else
                  const WebBadge('اختیاری', tone: WebTone.amber),
                WebBadge(
                  it.active ? 'فعال' : 'غیرفعال',
                  tone: it.active ? WebTone.green : WebTone.amber,
                ),
                if (it.queued) const WebBadge('در صف ارسال'),
              ],
              sub: [
                rialsFa(it.amount),
                feeAppliesFa[it.applies] ?? 'همه',
                if (it.applies == 'class')
                  'کلاس: ${c.classes[it.classId] ?? '—'}',
                if (it.applies == 'student')
                  'دانش‌آموز: ${c.students[it.studentId] ?? '—'}',
                if (it.dueDate.isNotEmpty) _isoDayFa(it.dueDate),
                if (it.installments > 1) '${Web.fa(it.installments)} قسط',
                if (it.note.isNotEmpty) it.note,
              ].join('\n'),
              actions: [
                WebBtn(
                  'ویرایش',
                  key: Key('fee-item-edit-${it.id}'),
                  kind: WebBtnKind.ghost,
                  size: WebBtnSize.sm,
                  onPressed: () => _add(it),
                ),
                WebBtn(
                  it.active ? 'غیرفعال' : 'فعال',
                  key: Key('fee-item-toggle-${it.id}'),
                  kind: WebBtnKind.ghost,
                  size: WebBtnSize.sm,
                  onPressed: () => c.toggleItem(it),
                ),
                WebBtn(
                  'حذف',
                  key: Key('fee-item-del-${it.id}'),
                  kind: WebBtnKind.ghost,
                  size: WebBtnSize.sm,
                  onPressed: () => _removeItem(it),
                ),
              ],
            ),
      ],
    ),
  );

  Widget _debtorsCard(
    List<FeeStudentDebt> perStudent,
    ({int assigned, int waived, int paid, int debt}) totals,
  ) => WebCard(
    key: const Key('fee-debtors-card'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _cardHead(
          context,
          'بدهکاران و تسویه‌ها',
          trailing: Text(
            'بخشوده ${faNumber(totals.waived)} ریال · ${Web.fa(c.debtorCount)} بدهکار',
            key: const Key('fee-debtors-summary'),
            style: Web.small.copyWith(color: Web.muted),
          ),
        ),
        if (perStudent.isEmpty)
          const WebEmpty(
            'هنوز تخصیصی ثبت نشده است.',
            key: Key('fee-debtors-empty'),
          )
        else
          WebTable(
            head: const [
              'دانش‌آموز',
              'کلاس',
              'تخصیص (ریال)',
              'پرداخت‌شده',
              'مانده',
            ],
            rows: [
              for (final r in perStudent)
                [
                  Text(r.name, key: Key('fee-row-${r.studentId}')),
                  Text(r.className, style: Web.small),
                  Text(faNumber(r.assigned)),
                  Text(faNumber(r.paid)),
                  Text(
                    faNumber(r.debt),
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                ],
            ],
          ),
        if (c.openAssigns.isNotEmpty) ...[
          const SizedBox(height: 10),
          Text('مانده‌های باز (${Web.fa(c.openAssigns.length)})', style: Web.b),
          for (final v in c.openAssigns.take(100))
            WebItem(
              key: Key('fee-open-${v.id}'),
              title: c.students[v.studentId] ?? '—',
              titleTrailing: [
                WebBadge(rialsFa(v.remaining), tone: WebTone.amber),
              ],
              sub: [
                v.title,
                if (v.dueDate.isNotEmpty) _isoDayFa(v.dueDate),
                if (v.installments > 1) '${Web.fa(v.installments)} قسط',
              ].join(' · '),
              actions: [
                WebBtn(
                  'بخشودگی',
                  key: Key('fee-waive-${v.id}'),
                  kind: WebBtnKind.ghost,
                  size: WebBtnSize.sm,
                  onPressed: () => _waive(v),
                ),
                WebBtn(
                  'حذف',
                  key: Key('fee-assign-del-${v.id}'),
                  kind: WebBtnKind.danger,
                  size: WebBtnSize.sm,
                  onPressed: () => _removeAssignment(v),
                ),
              ],
            ),
        ],
      ],
    ),
  );

  Widget _cardHead(BuildContext context, String text, {Widget? trailing}) =>
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(
          children: [
            Expanded(child: Text(text, style: Web.b)),
            ?trailing,
          ],
        ),
      );
}

Widget _drop<T>({
  required String keyName,
  required String label,
  required T? value,
  required List<(T, String)> items,
  required ValueChanged<T?> onChanged,
  bool allowNull = false,
}) => WebField(
  label: label,
  child: FieldBox(
    width: kFieldText,
    child: DropdownButtonFormField<T>(
      key: Key(keyName),
      initialValue: value,
      isExpanded: true,
      isDense: true,
      style: const TextStyle(fontSize: 15),
      decoration: webInput(),
      items: [
        for (final (v, l) in items)
          DropdownMenuItem<T>(value: v, child: Text(l)),
      ],
      onChanged: onChanged,
    ),
  ),
);

class _AssignCard extends StatefulWidget {
  const _AssignCard({required this.controller});
  final FeesController controller;

  @override
  State<_AssignCard> createState() => _AssignCardState();
}

class _AssignCardState extends State<_AssignCard> {
  int? itemId;
  String scope = 'school';
  int? classId;
  int? studentId;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.controller,
    builder: (context, _) {
      final c = widget.controller;
      final active = c.items.where((i) => i.active).toList();
      if (itemId != null && !active.any((i) => i.id == itemId)) {
        itemId = null;
      }
      return WebCard(
        key: const Key('fee-assign-card'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _cardHead(context, 'تخصیص هزینه'),
            Wrap(
              spacing: 12,
              runSpacing: 0,
              crossAxisAlignment: WrapCrossAlignment.end,
              children: [
                _drop<int>(
                  keyName: 'fee-a-item',
                  label: 'هزینه *',
                  value: itemId,
                  items: [
                    for (final i in active)
                      (i.id, '${i.title} — ${rialsFa(i.amount)}'),
                  ],
                  onChanged: (v) => setState(() => itemId = v),
                ),
                _drop<String>(
                  keyName: 'fee-a-scope',
                  label: 'مشمول *',
                  value: scope,
                  items: [
                    for (final e in feeAppliesFa.entries) (e.key, e.value),
                  ],
                  onChanged: (v) => setState(() => scope = v ?? 'school'),
                ),
                if (scope == 'class')
                  _drop<int>(
                    keyName: 'fee-a-class',
                    label: 'کلاس',
                    value: classId,
                    items: [
                      for (final e in c.classes.entries) (e.key, e.value),
                    ],
                    onChanged: (v) => setState(() => classId = v),
                  ),
                if (scope == 'student')
                  _drop<int>(
                    keyName: 'fee-a-student',
                    label: 'دانش‌آموز',
                    value: studentId,
                    items: [
                      for (final e in c.students.entries) (e.key, e.value),
                    ],
                    onChanged: (v) => setState(() => studentId = v),
                  ),
                WebBtn(
                  'تخصیص بزن',
                  key: const Key('fee-assign-submit'),
                  kind: WebBtnKind.primary,
                  onPressed: itemId == null || c.busy
                      ? null
                      : () async {
                          final r = await c.assign(
                            itemId: itemId!,
                            scope: scope,
                            classId: classId,
                            studentId: studentId,
                          );
                          if (r != null && mounted) {
                            setState(() {
                              classId = null;
                              studentId = null;
                            });
                          }
                        },
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'برای «همه» یا «کلاس» به ازای هر دانش‌آموز یک تخصیص با همان مبلغِ تعریف‌شده ساخته می‌شود (مبلغ در لحظهٔ تخصیص snapshot می‌شود).',
                style: Web.small.copyWith(color: Web.muted),
              ),
            ),
          ],
        ),
      );
    },
  );

  Widget _cardHead(BuildContext context, String text) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Text(text, style: Web.b),
  );
}

class _PaymentCard extends StatefulWidget {
  const _PaymentCard({required this.controller});
  final FeesController controller;

  @override
  State<_PaymentCard> createState() => _PaymentCardState();
}

class _PaymentCardState extends State<_PaymentCard> {
  final amount = TextEditingController();
  final date = TextEditingController(text: _todayJalali());
  final note = TextEditingController();
  int? assignmentId;
  String method = 'cash';
  String receipt = makeReceiptNo();

  @override
  void dispose() {
    for (final x in [amount, date, note]) {
      x.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final aid = assignmentId;
    if (aid == null) return;
    final ok = await widget.controller.addPayment(
      assignmentId: aid,
      amount: amount.text,
      dateJalali: date.text,
      receiptNo: receipt,
      method: method,
      note: note.text,
    );
    if (ok && mounted) {
      setState(() {
        amount.clear();
        note.clear();
        receipt = makeReceiptNo();
      });
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.controller,
    builder: (context, _) {
      final c = widget.controller;
      final open = c.openAssigns;
      if (assignmentId != null && !open.any((v) => v.id == assignmentId)) {
        assignmentId = open.isEmpty ? null : open.first.id;
      }
      assignmentId ??= open.isEmpty ? null : open.first.id;
      return WebCard(
        key: const Key('fee-pay-card'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('ثبت پرداخت (دستی)', style: Web.b),
            if (open.isEmpty)
              const WebEmpty(
                'تخصیصِ پرداخت‌نشده‌ای نیست.',
                key: Key('fee-pay-empty'),
              )
            else
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Wrap(
                  spacing: 12,
                  runSpacing: 0,
                  crossAxisAlignment: WrapCrossAlignment.end,
                  children: [
                    _drop<int>(
                      keyName: 'fee-p-assignment',
                      label: 'تخصیص باز *',
                      value: assignmentId,
                      items: [
                        for (final v in open.take(400))
                          (
                            v.id,
                            '${c.students[v.studentId] ?? '—'} — ${v.title} — ماندهٔ ${faNumber(v.remaining)}',
                          ),
                      ],
                      onChanged: (v) => setState(() => assignmentId = v),
                    ),
                    WebField(
                      label: 'مبلغ (ریال) *',
                      child: FieldBox(
                        width: kFieldDigits,
                        child: TextField(
                          key: const Key('fee-p-amount'),
                          controller: amount,
                          keyboardType: TextInputType.number,
                          textDirection: TextDirection.ltr,
                          decoration: webInput().copyWith(hintText: '0'),
                        ),
                      ),
                    ),
                    WebField(
                      label: 'تاریخ',
                      child: FieldBox(
                        width: kFieldDigits,
                        child: TextField(
                          key: const Key('fee-p-date'),
                          controller: date,
                          textDirection: TextDirection.ltr,
                          decoration: webInput(hint: '۱۴۰۵/۰۹/۰۶'),
                        ),
                      ),
                    ),
                    _drop<String>(
                      keyName: 'fee-p-method',
                      label: 'روش',
                      value: method,
                      items: [
                        for (final e in feePayMethodFa.entries)
                          (e.key, e.value),
                      ],
                      onChanged: (v) => setState(() => method = v ?? 'cash'),
                    ),
                    WebField(
                      label: 'شمارهٔ رسید',
                      child: FieldBox(
                        width: kFieldText,
                        child: Text(
                          receipt,
                          key: const Key('fee-p-receipt'),
                          style: const TextStyle(
                            fontFeatures: [FontFeature.tabularFigures()],
                            fontSize: 15,
                          ),
                        ),
                      ),
                    ),
                    WebField(
                      label: 'یادداشت',
                      child: FieldBox(
                        width: kFieldText,
                        child: TextField(
                          key: const Key('fee-p-note'),
                          controller: note,
                          decoration: webInput(),
                        ),
                      ),
                    ),
                    WebBtn(
                      'ثبت پرداخت',
                      key: const Key('fee-pay-submit'),
                      kind: WebBtnKind.primary,
                      onPressed: c.busy || assignmentId == null ? null : _save,
                    ),
                  ],
                ),
              ),
          ],
        ),
      );
    },
  );
}

class _FeeItemForm extends StatefulWidget {
  const _FeeItemForm({required this.controller, this.item});
  final FeesController controller;

  /// null = هزینهٔ جدید؛ غیرنال = ویرایش همان ردیف.
  final FeeItemRow? item;

  @override
  State<_FeeItemForm> createState() => _FeeItemFormState();
}

class _FeeItemFormState extends State<_FeeItemForm> {
  late final TextEditingController title;
  late final TextEditingController amount;
  late final TextEditingController due;
  late final TextEditingController installments;
  late final TextEditingController note;
  late String kind;
  late String applies;
  int? classId;
  int? studentId;
  late bool mandatory;
  late bool active;

  bool get editing => widget.item != null;

  @override
  void initState() {
    super.initState();
    final e = widget.item;
    title = TextEditingController(text: e?.title ?? '');
    amount = TextEditingController(text: e == null ? '' : '${e.amount}');
    due = TextEditingController(
      text: e == null || e.dueDate.isEmpty
          ? ''
          : (JalaliDate.fromIso(e.dueDate)?.slash ?? ''),
    );
    installments = TextEditingController(text: '${e?.installments ?? 1}');
    note = TextEditingController(text: e?.note ?? '');
    kind = e?.kind ?? 'service';
    applies = e?.applies ?? 'school';
    classId = e?.classId;
    studentId = e?.studentId;
    mandatory = e?.mandatory ?? true;
    active = e?.active ?? true;
  }

  @override
  void dispose() {
    for (final x in [title, amount, due, installments, note]) {
      x.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final n = int.tryParse(SchoolRecords.digitsOnly(installments.text)) ?? 1;
    final c = widget.controller;
    final ok = editing
        ? await c.updateItem(
            widget.item!,
            kind: kind,
            title: title.text,
            amount: amount.text,
            applies: applies,
            classId: classId,
            studentId: studentId,
            mandatory: mandatory,
            dueJalali: due.text,
            installments: n.clamp(1, maxFeeInstallments),
            note: note.text,
            active: active,
          )
        : await c.addItem(
            kind: kind,
            title: title.text,
            amount: amount.text,
            applies: applies,
            classId: classId,
            studentId: studentId,
            mandatory: mandatory,
            dueJalali: due.text,
            installments: n.clamp(1, maxFeeInstallments),
            note: note.text,
          );
    if (ok && mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.controller;
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) => SchoolForm(
        prefix: 'fee',
        title: editing ? 'ویرایش هزینه' : 'هزینهٔ جدید',
        controller: c,
        submitLabel: editing ? 'ذخیرهٔ تغییرات' : 'ثبت هزینه',
        onSubmit: _save,
        fields: [
          FieldBox(
            width: kFieldText,
            child: DropdownButtonFormField<String>(
              key: const Key('fee-f-kind'),
              initialValue: kind,
              decoration: const InputDecoration(labelText: 'نوع هزینه *'),
              items: [
                for (final k in feeKinds)
                  DropdownMenuItem(value: k, child: Text(feeKindFa[k] ?? k)),
              ],
              onChanged: (v) => setState(() => kind = v ?? 'other'),
            ),
          ),
          SchoolField('fee-f-title', 'عنوان *', title),
          SchoolField('fee-f-amount', 'مبلغ (ریال) *', amount, numeric: true),
          FieldBox(
            width: kFieldText,
            child: DropdownButtonFormField<String>(
              key: const Key('fee-f-applies'),
              initialValue: applies,
              decoration: const InputDecoration(labelText: 'مشمول *'),
              items: [
                for (final e in feeAppliesFa.entries)
                  DropdownMenuItem(value: e.key, child: Text(e.value)),
              ],
              onChanged: (v) => setState(() => applies = v ?? 'school'),
            ),
          ),
          if (applies == 'class')
            FieldBox(
              width: kFieldText,
              child: DropdownButtonFormField<int?>(
                key: const Key('fee-f-class'),
                initialValue: classId,
                decoration: const InputDecoration(labelText: 'کلاس'),
                items: [
                  const DropdownMenuItem(value: null, child: Text('—')),
                  for (final e in c.classes.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) => setState(() => classId = v),
              ),
            ),
          if (applies == 'student')
            FieldBox(
              width: kFieldText,
              child: DropdownButtonFormField<int?>(
                key: const Key('fee-f-student'),
                initialValue: studentId,
                decoration: const InputDecoration(labelText: 'دانش‌آموز'),
                items: [
                  const DropdownMenuItem(value: null, child: Text('—')),
                  for (final e in c.students.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) => setState(() => studentId = v),
              ),
            ),
          SchoolField('fee-f-due', 'سررسید', due),
          SchoolField('fee-f-inst', 'اقساط', installments, numeric: true),
          CheckboxListTile(
            key: const Key('fee-f-mandatory'),
            dense: true,
            contentPadding: EdgeInsets.zero,
            value: mandatory,
            title: const Text('هزینهٔ اجباری'),
            onChanged: (v) => setState(() => mandatory = v == true),
          ),
          CheckboxListTile(
            key: const Key('fee-f-active'),
            dense: true,
            contentPadding: EdgeInsets.zero,
            value: active,
            title: const Text('فعال'),
            onChanged: (v) => setState(() => active = v == true),
          ),
          SchoolField('fee-f-note', 'یادداشت', note, lines: 2),
        ],
      ),
    );
  }
}
