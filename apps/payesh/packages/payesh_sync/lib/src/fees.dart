// ردیف ۲۲۲ — دفتر هزینهٔ دانش‌آموزی (سرویس، اردو، لوازم‌التحریر، بیمه، تغذیه، …).
//
// همتای server/school-fees.js و «صفحهٔ هزینه‌ها» در کلاینت وب (client/pages.js) است؛
// همان سه کالکشن سینک می‌شوند و همان قاعده‌ها برقرار است:
//   fee_items        تعریف هزینه (مدیر؛ ولی می‌خواند)
//   fee_assignments  تخصیص هزینه به دانش‌آموز (مدیر می‌نویسد؛ ولی ردیف فرزندش را می‌خواند)
//   fee_payments     پرداخت ثبت‌شدهٔ دستی (بدون درگاه؛ مدیر می‌نویسد؛ ولی ردیف فرزندش را می‌خواند)
//
// بدهی = تخصیصِ غیرِبخشوده − پرداخت، هرگز منفی نمایش داده نمی‌شود. «بخشوده» یک وضعیت
// روی تخصیص است (status='waived')، نه حذفِ ردیف. ثبت پرداخت همیشه دستی و شمرهٔ رسید
// با خود کلاینت ساخته می‌شود (آفلاین هم کار می‌کند)؛ سرور فقط شکل را می‌سنجد.
import 'dart:math';

import 'package:payesh_data/payesh_data.dart' show EngineRow;

import 'records.dart';

const List<String> feeKinds = [
  'service',
  'camp',
  'supplies',
  'insurance',
  'meal',
  'uniform',
  'other',
];

const Map<String, String> feeKindFa = {
  'service': 'سرویس',
  'camp': 'اردو',
  'supplies': 'لوازم‌التحریر',
  'insurance': 'بیمه',
  'meal': 'تغذیه',
  'uniform': 'لباس فرم',
  'other': 'سایر',
};

const List<String> feeApplies = ['school', 'class', 'student'];

const Map<String, String> feeAppliesFa = {
  'school': 'همهٔ دانش‌آموزان',
  'class': 'یک کلاس',
  'student': 'یک دانش‌آموز',
};

const List<String> feePayMethods = ['cash', 'card', 'transfer', 'other'];

const Map<String, String> feePayMethodFa = {
  'cash': 'نقدی',
  'card': 'کارت',
  'transfer': 'واریز',
  'other': 'سایر',
};

/// سقف یک ردیف (ریال) — همان server `MAX_AMOUNT`.
const int maxFeeAmount = 10000000000000;

/// حداکثر قسط — همان server `MAX_INSTALLMENTS`.
const int maxFeeInstallments = 36;

final RegExp _isoDay = RegExp(r'^\d{4}-\d{2}-\d{2}$');
final RegExp _receiptRe = RegExp(r'^[0-9A-Za-z-]{4,40}$');

String _str(Object? v) => v == null ? '' : '$v'.trim();

bool _isDate(Object? v) {
  final s = _str(v);
  if (!_isoDay.hasMatch(s)) return false;
  final d = DateTime.tryParse('${s}T00:00:00Z');
  return d != null;
}

int? _intOrNull(Object? v) {
  if (v is int) return v;
  final n = num.tryParse(_str(v));
  if (n == null || n != n.truncateToDouble()) return null;
  return n.toInt();
}

/// شکل ردیف «تعریف هزینه» ⇒ کد خطا (همان server `feeItemIssue`) یا null.
String? feeItemIssue(Map<String, Object?> row) {
  if (row.isEmpty) return 'bad_row';
  final kind = _str(row['kind']).isEmpty ? 'other' : _str(row['kind']);
  if (!feeKinds.contains(kind)) return 'bad_kind';
  final title = _str(row['title']);
  if (title.length < 2 || title.length > 120) return 'title';
  final amount = _intOrNull(row['amount']);
  if (amount == null || amount <= 0 || amount > maxFeeAmount) return 'amount';
  final applies = _str(row['applies']).isEmpty
      ? 'school'
      : _str(row['applies']);
  if (!feeApplies.contains(applies)) return 'applies';
  if (applies == 'class' && _intOrNull(row['class_id']) == null) {
    return 'class_id';
  }
  if (applies == 'student' && _intOrNull(row['student_id']) == null) {
    return 'student_id';
  }
  if (_str(row['due_date']).isNotEmpty && !_isDate(row['due_date'])) {
    return 'bad_date';
  }
  final inst = _intOrNull(row['installments']) ?? 1;
  if (inst < 1 || inst > maxFeeInstallments) return 'installments';
  if (_str(row['note']).length > 500) return 'too_long';
  return null;
}

/// شکل ردیف «تخصیص» ⇒ کد خطا (همان server `feeAssignmentIssue`) یا null.
String? feeAssignmentIssue(Map<String, Object?> row) {
  if (row.isEmpty) return 'bad_row';
  if (_intOrNull(row['item_id']) == null) return 'item_id';
  if (_intOrNull(row['student_id']) == null) return 'student_id';
  final amount = _intOrNull(row['amount']);
  if (amount == null || amount <= 0 || amount > maxFeeAmount) return 'amount';
  if (_str(row['due_date']).isNotEmpty && !_isDate(row['due_date'])) {
    return 'bad_date';
  }
  final status = _str(row['status']);
  if (status.isNotEmpty && !['open', 'paid', 'waived'].contains(status)) {
    return 'bad_status';
  }
  final inst = _intOrNull(row['installments']) ?? 1;
  if (inst < 1 || inst > maxFeeInstallments) return 'installments';
  if (_str(row['note']).length > 500) return 'too_long';
  return null;
}

/// شکل ردیف «پرداخت» ⇒ کد خطا (همان server `feePaymentIssue`) یا null.
String? feePaymentIssue(Map<String, Object?> row) {
  if (row.isEmpty) return 'bad_row';
  if (_intOrNull(row['assignment_id']) == null) return 'assignment_id';
  if (_intOrNull(row['student_id']) == null) return 'student_id';
  final amount = _intOrNull(row['amount']);
  if (amount == null || amount <= 0 || amount > maxFeeAmount) return 'amount';
  if (!_isDate(row['date'])) return 'bad_date';
  final receipt = _str(row['receipt_no']);
  if (receipt.isEmpty || receipt.length > 40) return 'receipt_no';
  final method = _str(row['method']);
  if (method.isNotEmpty && !feePayMethods.contains(method)) return 'bad_method';
  if (_str(row['note']).length > 500) return 'too_long';
  return null;
}

/// شمارهٔ رسید: همان قاعدهٔ server (فقط شکل سنجیده می‌شود).
String? receiptNoIssue(Object? v) {
  final s = _str(v);
  if (s.isEmpty || !_receiptRe.hasMatch(s)) return 'receipt_no';
  return null;
}

/// شمارهٔ رسید تازه (کلاینت آفلاین هم می‌سازد؛ تصادف برای یکتایی کافی است).
String makeReceiptNo({DateTime? now, Random? random}) {
  final d = now ?? DateTime.now();
  final pad = (int n) => '$n'.padLeft(2, '0');
  final ymd = '${d.year % 100}${pad(d.month)}${pad(d.day)}';
  final r = random ?? Random();
  final rnd = r.nextInt(0xffff).toRadixString(16).toUpperCase().padLeft(4, '0');
  return 'R$ymd-$rnd';
}

/// پیام خطای کدام کدنامه (برای نمایش).
const Map<String, String> feesIssueFa = {
  'bad_row': 'ردیف نامعتبر است',
  'bad_kind': 'نوع هزینه نامعتبر است',
  'title': 'عنوان باید بین ۲ تا ۱۲۰ نویسه باشد',
  'amount': 'مبلغ باید عدد صحیح و بزرگ‌تر از صفر (تا سقف ۱e13 ریال) باشد',
  'applies': 'مشمول باید از «همه / یک کلاس / یک دانش‌آموز» باشد',
  'class_id': 'برای مشمول «یک کلاس»، کلاس را انتخاب کنید',
  'student_id': 'برای مشمول «یک دانش‌آموز»، دانش‌آموز را انتخاب کنید',
  'bad_date': 'تاریخ باید مثل ۲۰۲۶-۱۲-۲۰ باشد',
  'installments': 'اقساط باید بین ۱ تا ۳۶ باشد',
  'too_long': 'توضیح بیش از حد طولانی است',
  'item_id': 'هزینهٔ تخصیص مشخص نشده',
  'assignment_id': 'تخصیصِ پرداخت مشخص نشده',
  'bad_status': 'وضعیت تخصیص نامعتبر است',
  'receipt_no': 'شمارهٔ رسید نامعتبر است',
  'bad_method': 'روش پرداخت نامعتبر است',
};

/// بدهی یک دانش‌آموز از روی ردیف‌های داده (همان server `debtOf`):
/// تخصیصِ غیرِبخشوده − پرداخت؛ رکورد حذف‌شده شمرده نمی‌شود؛ بدهی هرگز منفی نیست.
({int assigned, int waived, int paid, int debt}) debtOf(
  Iterable<Map<String, Object?>> assignments,
  Iterable<Map<String, Object?>> payments,
) {
  var assigned = 0, waived = 0, paid = 0;
  for (final a in assignments) {
    if (a['deleted'] == true) continue;
    final amt = _intOrNull(a['amount']) ?? 0;
    if (_str(a['status']) == 'waived') {
      waived += amt;
    } else {
      assigned += amt;
    }
  }
  for (final p in payments) {
    if (p['deleted'] == true) continue;
    paid += _intOrNull(p['amount']) ?? 0;
  }
  final debt = assigned - paid;
  return (
    assigned: assigned,
    waived: waived,
    paid: paid,
    debt: debt < 0 ? 0 : debt,
  );
}

/// بدهی به‌تفکیک تخصیص (همان server `assignmentDebts`): روی هر ردیف
/// `paid`/`remaining`/`settled` می‌گذارد و حذف‌شده‌ها را کنار می‌گذارد.
List<Map<String, Object?>> assignmentDebts(
  Iterable<Map<String, Object?>> assignments,
  Iterable<Map<String, Object?>> payments,
) {
  final paidBy = <int, int>{};
  for (final p in payments) {
    if (p['deleted'] == true) continue;
    final k = _intOrNull(p['assignment_id']);
    if (k == null) continue;
    paidBy[k] = (paidBy[k] ?? 0) + (_intOrNull(p['amount']) ?? 0);
  }
  final out = <Map<String, Object?>>[];
  for (final a in assignments) {
    if (a['deleted'] == true) continue;
    final paid = paidBy[_intOrNull(a['id']) ?? -1] ?? 0;
    final waived = _str(a['status']) == 'waived';
    final gross = _intOrNull(a['amount']) ?? 0;
    final remaining = waived ? 0 : max(0, gross - paid);
    out.add({
      ...a,
      'paid': paid,
      'remaining': remaining,
      'settled': waived || remaining == 0,
    });
  }
  return out;
}

/// یک ردیف «تعریف هزینه».
final class FeeItemRow {
  const FeeItemRow({required this.row, required this.queued});
  final EngineRow row;
  final bool queued;

  int get id => row.id;
  Map<String, Object?> get data => row.data;
  String get kind => SchoolRecords.str(data['kind']).isEmpty
      ? 'other'
      : SchoolRecords.str(data['kind']);
  String get kindFa => feeKindFa[kind] ?? 'سایر';
  String get title => SchoolRecords.str(data['title']);
  int get amount => SchoolRecords.asInt(data['amount']) ?? 0;
  String get applies => SchoolRecords.str(data['applies']).isEmpty
      ? 'school'
      : SchoolRecords.str(data['applies']);
  int? get classId => SchoolRecords.asInt(data['class_id']);
  int? get studentId => SchoolRecords.asInt(data['student_id']);
  String get dueDate => SchoolRecords.str(data['due_date']);
  int get installments => SchoolRecords.asInt(data['installments']) ?? 1;
  bool get mandatory => data['mandatory'] != false;
  bool get active => data['active'] != false;
  String get note => SchoolRecords.str(data['note']);
}

/// یک ردیف «تخصیص».
final class FeeAssignmentRow {
  const FeeAssignmentRow({required this.row, required this.queued});
  final EngineRow row;
  final bool queued;

  int get id => row.id;
  Map<String, Object?> get data => row.data;
  int get itemId => SchoolRecords.asInt(data['item_id']) ?? 0;
  int get studentId => SchoolRecords.asInt(data['student_id']) ?? 0;
  String get title => SchoolRecords.str(data['title']);
  int get amount => SchoolRecords.asInt(data['amount']) ?? 0;
  String get dueDate => SchoolRecords.str(data['due_date']);
  int get installments => SchoolRecords.asInt(data['installments']) ?? 1;
  String get status => SchoolRecords.str(data['status']).isEmpty
      ? 'open'
      : SchoolRecords.str(data['status']);
  bool get waived => status == 'waived';
  String get note => SchoolRecords.str(data['note']);
}

/// یک ردیف «پرداخت».
final class FeePaymentRow {
  const FeePaymentRow({required this.row, required this.queued});
  final EngineRow row;
  final bool queued;

  int get id => row.id;
  Map<String, Object?> get data => row.data;
  int get assignmentId => SchoolRecords.asInt(data['assignment_id']) ?? 0;
  int get studentId => SchoolRecords.asInt(data['student_id']) ?? 0;
  int get amount => SchoolRecords.asInt(data['amount']) ?? 0;
  String get date => SchoolRecords.str(data['date']);
  String get receiptNo => SchoolRecords.str(data['receipt_no']);
  String get method => SchoolRecords.str(data['method']);
  String get note => SchoolRecords.str(data['note']);
}

/// دفتر هزینه: خواندن/نوشتن سه کالکشن (همه‌چیز روی کپیِ همین دستگاه تعریف می‌شود
/// و با سینک به سرور مدرسه می‌رود؛ سرور هم شکل ردیف را مستقل می‌سنجد).
final class FeesBook {
  FeesBook(this.db);
  final SchoolRecords db;

  static const String feeItems = 'fee_items';
  static const String feeAssignments = 'fee_assignments';
  static const String feePayments = 'fee_payments';

  Future<List<FeeItemRow>> itemList() async {
    final q = db.queuedIds(feeItems);
    final out = [
      for (final r in await db.allOrEmpty(feeItems))
        FeeItemRow(row: r, queued: q.contains(r.id)),
    ]..sort((a, b) => b.dueDate.compareTo(a.dueDate));
    return out;
  }

  Future<List<FeeAssignmentRow>> assignmentList({int? studentId}) async {
    final q = db.queuedIds(feeAssignments);
    final out =
        [
          for (final r in await db.allOrEmpty(feeAssignments))
            if (studentId == null ||
                SchoolRecords.asInt(r.data['student_id']) == studentId)
              FeeAssignmentRow(row: r, queued: q.contains(r.id)),
        ]..sort((a, b) {
          final d = b.dueDate.compareTo(a.dueDate);
          return d != 0 ? d : b.row.id.compareTo(a.row.id);
        });
    return out;
  }

  Future<List<FeePaymentRow>> paymentList({int? studentId}) async {
    final q = db.queuedIds(feePayments);
    final out = [
      for (final r in await db.allOrEmpty(feePayments))
        if (studentId == null ||
            SchoolRecords.asInt(r.data['student_id']) == studentId)
          FeePaymentRow(row: r, queued: q.contains(r.id)),
    ]..sort((a, b) => b.date.compareTo(a.date));
    return out;
  }

  Future<FeeItemRow?> item(int id) async {
    final r = await db.get(feeItems, id);
    return r == null ? null : FeeItemRow(row: r, queued: false);
  }

  Future<FeeAssignmentRow?> assignment(int id) async {
    final r = await db.get(feeAssignments, id);
    return r == null ? null : FeeAssignmentRow(row: r, queued: false);
  }

  Future<RecordWrite> addItem({
    required String kind,
    required String title,
    required int amount,
    String applies = 'school',
    int? classId,
    int? studentId,
    bool mandatory = true,
    String dueDate = '',
    int installments = 1,
    String note = '',
    bool active = true,
  }) async {
    final data = <String, Object?>{
      'kind': kind,
      'title': title.trim(),
      'amount': amount,
      'applies': applies,
      'class_id': ?classId,
      'student_id': ?studentId,
      'mandatory': mandatory,
      'installments': installments,
      'active': active,
      if (dueDate.isNotEmpty) 'due_date': dueDate,
      if (note.trim().isNotEmpty) 'note': note.trim(),
      'by_id': db.uid,
    };
    final issue = feeItemIssue(data);
    if (issue != null) {
      throw RecordFailure(issue, feesIssueFa[issue] ?? issue, feeItems);
    }
    final id = await db.newId(feeItems);
    final k = await db.put(feeItems, id, data);
    return RecordWrite('هزینهٔ «${data['title']}» ثبت شد', id: id, keys: [k]);
  }

  /// ویرایش یک تعریف (برای فعال/غیرفعال هم استفاده می‌شود).
  Future<RecordWrite> updateItem(
    int id, {
    String? kind,
    String? title,
    int? amount,
    String? applies,
    int? classId,
    int? studentId,
    bool? mandatory,
    String? dueDate,
    int? installments,
    String? note,
    bool? active,
  }) async {
    final prev = await db.existing(feeItems, id, 'هزینه');
    final data = <String, Object?>{
      ...prev.data,
      'kind': ?kind,
      'title': ?title,
      'amount': ?amount,
      'applies': ?applies,
      'class_id': ?classId,
      'student_id': ?studentId,
      'mandatory': ?mandatory,
      'installments': ?installments,
      'active': ?active,
      'due_date': ?dueDate,
      'note': ?note,
      'by_id': prev.data['by_id'] ?? db.uid,
    };
    final issue = feeItemIssue(data);
    if (issue != null) {
      throw RecordFailure(issue, feesIssueFa[issue] ?? issue, feeItems);
    }
    final k = await db.put(feeItems, id, data, prev: prev);
    return RecordWrite(
      'تغییرات «${_str(data['title'])}» ذخیره شد',
      id: id,
      keys: [k],
    );
  }

  Future<RecordWrite> removeItem(int id) async {
    final prev = await db.existing(feeItems, id, 'هزینه');
    final k = await db.del(feeItems, prev);
    return RecordWrite('حذف شد', id: id, keys: [k]);
  }

  /// تخصیص یک هزینه به یک دانش‌آموز (مبلغ همان لحظه snapshot می‌شود).
  Future<RecordWrite> addAssignment({
    required int itemId,
    required int studentId,
    String? title,
    int? amount,
    String? dueDate,
    int? installments,
    String note = '',
  }) async {
    final it = await db.existing(feeItems, itemId, 'هزینه');
    final data = <String, Object?>{
      'item_id': itemId,
      'student_id': studentId,
      'title': (title ?? SchoolRecords.str(it.data['title'])).trim(),
      'amount': amount ?? (SchoolRecords.asInt(it.data['amount']) ?? 0),
      if ((dueDate ?? SchoolRecords.str(it.data['due_date'])).isNotEmpty)
        'due_date': dueDate ?? SchoolRecords.str(it.data['due_date']),
      'installments':
          installments ?? (SchoolRecords.asInt(it.data['installments']) ?? 1),
      'status': 'open',
      if (note.trim().isNotEmpty) 'note': note.trim(),
      'by_id': db.uid,
    };
    final issue = feeAssignmentIssue(data);
    if (issue != null) {
      throw RecordFailure(issue, feesIssueFa[issue] ?? issue, feeAssignments);
    }
    final id = await db.newId(feeAssignments);
    final k = await db.put(feeAssignments, id, data);
    return RecordWrite('به این دانش‌آموز تخصیص داده شد', id: id, keys: [k]);
  }

  /// تخصیص گروهی طبقِ مشمولِ انتخابیِ فرم (همه / یک کلاس / یک دانش‌آموز) — همان «تخصیص بزن»
  /// در وب؛ مبلغ همان لحظه snapshot می‌شود.
  Future<RecordWrite> assignScope({
    required int itemId,
    required String scope,
    int? classId,
    int? studentId,
  }) async {
    if (!feeApplies.contains(scope)) {
      throw const RecordFailure(
        'applies',
        'مشمول باید از «همه / یک کلاس / یک دانش‌آموز» باشد',
      );
    }
    if (scope == 'class' && classId == null) {
      throw const RecordFailure(
        'class_id',
        'برای «یک کلاس»، کلاس را انتخاب کنید',
      );
    }
    if (scope == 'student' && studentId == null) {
      throw const RecordFailure(
        'student_id',
        'برای «یک دانش‌آموز»، دانش‌آموز را انتخاب کنید',
      );
    }
    final users = await db.allOrEmpty('users');
    final target = <int>{
      for (final u in users)
        if (SchoolRecords.str(u.data['role']) == 'student' &&
            u.data['active'] != false &&
            (scope == 'school' ||
                (scope == 'class' &&
                    SchoolRecords.asInt(u.data['class_id']) == classId) ||
                (scope == 'student' && u.id == studentId)))
          u.id,
    };
    if (target.isEmpty) {
      throw const RecordFailure(
        'scope_empty',
        'هیچ دانش‌آموزی مشمول این تخصیص نیست',
      );
    }
    db.requireRoom(target.length);
    var made = 0;
    for (final sid in target) {
      await addAssignment(itemId: itemId, studentId: sid);
      made++;
    }
    return RecordWrite('تخصیص برای $made دانش‌آموز ثبت شد', keys: const []);
  }

  Future<RecordWrite> waiveAssignment(int id) async {
    final prev = await db.existing(feeAssignments, id, 'تخصیص');
    final data = {...prev.data, 'status': 'waived', 'by_id': db.uid};
    final k = await db.put(feeAssignments, id, data, prev: prev);
    return RecordWrite('بخشوده شد', id: id, keys: [k]);
  }

  Future<RecordWrite> removeAssignment(int id) async {
    final prev = await db.existing(feeAssignments, id, 'تخصیص');
    final k = await db.del(feeAssignments, prev);
    return RecordWrite('حذف شد', id: id, keys: [k]);
  }

  /// ثبت پرداخت دستی روی یک تخصیص (student_id از خود تخصیص گرفته می‌شود).
  Future<RecordWrite> addPayment({
    required int assignmentId,
    required int amount,
    required String date,
    String receiptNo = '',
    String method = 'cash',
    String note = '',
  }) async {
    final asg = await db.existing(feeAssignments, assignmentId, 'تخصیص');
    final data = <String, Object?>{
      'assignment_id': assignmentId,
      'student_id': SchoolRecords.asInt(asg.data['student_id']),
      'amount': amount,
      'date': date,
      'receipt_no': receiptNo.isEmpty ? makeReceiptNo() : receiptNo.trim(),
      'method': method,
      if (note.trim().isNotEmpty) 'note': note.trim(),
      'by_id': db.uid,
    };
    final issue = feePaymentIssue(data);
    if (issue != null) {
      throw RecordFailure(issue, feesIssueFa[issue] ?? issue, feePayments);
    }
    final ri = receiptNoIssue(data['receipt_no']);
    if (ri != null) {
      throw RecordFailure(ri, feesIssueFa['receipt_no']!, feePayments);
    }
    final id = await db.newId(feePayments);
    final k = await db.put(feePayments, id, data);
    return RecordWrite('پرداخت ثبت شد', id: id, keys: [k]);
  }

  Future<RecordWrite> removePayment(int id) async {
    final prev = await db.existing(feePayments, id, 'پرداخت');
    final k = await db.del(feePayments, prev);
    return RecordWrite('حذف شد', id: id, keys: [k]);
  }
}
