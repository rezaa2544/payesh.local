// Row 225 — «پنل پیامک اعلامی» (مدیر).
//
// همتای بومیِ «پنل پیامک» در کلاینت وب (client/pages.js PAGES.sms): وضعیت پنل، قالب‌های
// پیش‌فرض، پیش‌نمایش، پیامک آزمایشی و ارسال دستی، تاریخچهٔ sms_log (فقط مدیر؛ سرور
// می‌نویسد) با سقف روزانه. پیش‌فرض خاموش است؛ وقتی پنل وصل نباشد هیچ پیامکی — حتی
// آزمایشی — ارسال نمی‌شود. ورود با کد پیامکی (OTP) همیشه همان مسیر خودش را دارد و از
// این صفحه مستقل است (دست‌نخورده). همهٔ دکمه‌ها برای هر مدیر یک‌سان کار می‌کنند.
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../family/family_controller.dart' show jalaliToIso;
import '../pulse/web.dart';
import '../school/school_source.dart';

const List<(String, String)> smsPurposes = [
  ('absent', 'غیبت دانش‌آموز'),
  ('late', 'تأخیر'),
  ('fee_due', 'سررسید هزینه'),
  ('exam_tomorrow', 'امتحان فردا'),
  ('dayoff', 'تعطیلی مدرسه'),
  ('notice', 'اطلاعیه'),
  ('custom', 'متن سفارشی'),
];

final Map<String, String> smsPurposeFa = {
  for (final (k, t) in smsPurposes) k: t,
};

/// همتای web `SMS_TEMPLATES` — وقتی سرور آماده باشد، قالب‌های خودِ سرور (sms/status) نشان
/// داده می‌شود؛ این‌ها فقط پیش‌فرضِ نمایشی‌اند.
const Map<String, String> smsTemplatesFa = {
  'absent': 'پایش — {student} امروز در {class} غایب ثبت شد. برای علت با مدرسه هماهنگ کنید.',
  'late': 'پایش — {student} امروز با تأخیر وارد {class} شد.',
  'fee_due': 'پایش — برای {student} هزینهٔ «{title}» به مبلغ {amount} ریال ثبت شده؛ سررسید: {date}.',
  'exam_tomorrow': 'پایش — {student} فردا ({date}) امتحان «{subject}» دارد.',
  'dayoff': 'پایش — فردا ({date}) مدرسه تعطیل است.',
};

/// همتای web `PayeshDisciplineRules.EXTERNAL_MESSAGE` (ردیف ۲۲۴ — «پیام به ولی»).
const String smsDisciplineExternalFa =
    'ولیِ محترم؛ با توجه به گزارش‌های این ماهِ فرزندتان، خواهشمند است برای هماهنگی با مدرسه تماس بگیرید.';

final RegExp _mobileRe = RegExp(r'^09\d{9}$');

/// خطای «نتیجهٔ ارسال» (پنل خاموش / سقف روزانه / …) — متنِ فارسیِ آماده از سرور می‌آید.
final class SmsSendFailure implements Exception {
  const SmsSendFailure(this.message);
  final String message;
}

String _todayJalali() => JalaliDate.fromDateTime(DateTime.now()).slash;

String _faDay(JalaliDate j) =>
    '${Web.fa(j.day)} ${j.monthName} ${Web.fa(j.year)}';

String _grp(int n) {
  final s = n.abs().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write(',');
    b.write(s[i]);
  }
  return b.toString();
}

String _maskPhone(String to) => to.length >= 7
    ? '${to.substring(0, 4)}***${to.substring(to.length - 3)}'
    : to;

class SmsController extends SchoolController {
  SmsController({
    required super.source,
    required super.role,
    required super.uid,
  });

  /// تاریخچهٔ ارسال از کپیِ همین دستگاه (sms_log — فقط مدیر، فقط سرور می‌نویسد).
  List<Map<String, Object?>> logs = const [];

  SmsPanelStatus? panel;
  String? panelNotice;
  bool panelBusy = false;
  String filter = '';

  ServerAdminApi? get admin => source.admin;

  List<Map<String, Object?>> get shown => filter.isEmpty
      ? logs
      : logs.where((r) => '${r['purpose']}' == filter).toList();

  Map<String, int> get counts {
    final out = <String, int>{};
    for (final r in logs) {
      final p = '${r['purpose']}';
      out[p] = (out[p] ?? 0) + 1;
    }
    return out;
  }

  int get limitPerDay => panel?.limitPerDay ?? 20;

  int get todayCount {
    final today = DateTime.now().toUtc().toIso8601String().substring(0, 10);
    return logs.where((r) => '${r['at']}'.startsWith(today)).length;
  }

  /// قالب‌های نمایشی: سرورِ وصل‌شده اول (همان چیزی که واقعاً پر می‌شود)، وگرنه پیش‌فرض.
  Map<String, String> get templates => (panel?.templates.isNotEmpty ?? false)
      ? panel!.templates
      : smsTemplatesFa;

  @override
  Future<void> read(SchoolRecords db) async {
    final out = <Map<String, Object?>>[];
    for (final r in await db.allOrEmpty('sms_log')) {
      if (r.data['deleted'] == true) continue;
      out.add({...r.data, 'id': r.id});
    }
    out.sort((a, b) => '${b['at']}'.compareTo('${a['at']}'));
    logs = out;
  }

  /// وضعیت پنل را از سرور می‌خواند (آنلاین؛ شکست یعنی «نمی‌دانیم / خاموش»، نه کرش).
  Future<void> loadStatus() async {
    final a = admin;
    if (a == null) {
      panel = null;
      panelNotice = null;
      emit();
      return;
    }
    if (panelBusy) return;
    panelBusy = true;
    emit();
    try {
      panel = await a.smsStatus();
      panelNotice = null;
    } on AdminFailure catch (e) {
      panel = null;
      panelNotice = e.messageFa;
    } on Object {
      panel = null;
      panelNotice = 'وضعیت پنل پیامک از سرور خوانده نشد';
    }
    panelBusy = false;
    emit();
  }

  /// همتای web `vars` (app.js handleSmsForm): جای‌نگهدارها از همان نام‌ها پر می‌شوند.
  Map<String, String> varsOf({
    required String student,
    required String className,
    required String dateJalali,
    required String title,
    required int amount,
    required String message,
  }) {
    final iso = dateJalali.trim().isEmpty ? null : jalaliToIso(dateJalali);
    final j = iso == null ? null : JalaliDate.fromIso(iso);
    return {
      'student': student.trim(),
      'class': className.trim(),
      'date': j == null ? '' : _faDay(j),
      'title': title.trim(),
      'subject': title.trim(),
      'amount': amount > 0 ? _grp(amount) : '',
      'message': message.trim(),
    };
  }

  /// null = معتبر؛ در غیر این صورت پیام خطا (و در فرم نشان داده می‌شود).
  String? validate({
    required String to,
    required String purpose,
    required String message,
    required String dateJalali,
  }) {
    if (!_mobileRe.hasMatch(SchoolRecords.digitsOnly(to))) {
      return 'شمارهٔ موبایل را درست بنویسید (۰۹… — ۱۱ رقم)';
    }
    if (dateJalali.trim().isNotEmpty && jalaliToIso(dateJalali) == null) {
      return 'تاریخ را مثل ۱۴۰۵/۰۹/۰۶ بنویسید';
    }
    if ((purpose == 'notice' || purpose == 'custom') &&
        message.trim().isEmpty) {
      return 'برای «اطلاعیه» و «متن سفارشی» متن خودتان را بنویسید';
    }
    return null;
  }

  Future<bool> online(Future<String?> Function(ServerAdminApi a) op) async {
    if (busy) return false;
    final a = admin;
    if (a == null) {
      error = const AdminFailure(AdminError.offline).messageFa;
      notice = null;
      emit();
      return false;
    }
    busy = true;
    error = null;
    notice = null;
    formError = null;
    emit();
    var ok = false;
    try {
      notice = await op(a);
      ok = true;
    } on SmsSendFailure catch (e) {
      error = e.message;
    } on AdminFailure catch (e) {
      error = e.messageFa;
    } on Object {
      error = 'انجام نشد — اتصال به سرور مدرسه را بررسی کنید';
    }
    busy = false;
    emit();
    return ok;
  }

  /// «پیش‌نمایش» — متنی که قرار است برود؛ هنوز ارسالی انجام نمی‌شود.
  Future<String?> previewText({
    required String purpose,
    required String student,
    required String className,
    required String dateJalali,
    required String title,
    required int amount,
    required String message,
  }) async {
    final issue = validate(
      to: '09000000000',
      purpose: purpose,
      message: message,
      dateJalali: dateJalali,
    );
    if (issue != null && issue.startsWith('تاریخ')) {
      formError = issue;
      emit();
      return null;
    }
    final vars = varsOf(
      student: student,
      className: className,
      dateJalali: dateJalali,
      title: title,
      amount: amount,
      message: message,
    );
    if (busy) return null;
    final a = admin;
    if (a == null) {
      error = const AdminFailure(AdminError.offline).messageFa;
      emit();
      return null;
    }
    busy = true;
    error = null;
    formError = null;
    emit();
    try {
      final text = await a.smsPreview(
        purpose: purpose,
        vars: vars,
        message: message.trim(),
      );
      busy = false;
      emit();
      return text;
    } on AdminFailure catch (e) {
      busy = false;
      error = e.messageFa;
      emit();
      return null;
    }
  }

  Future<bool> sendTest(String to) async {
    if (!_mobileRe.hasMatch(SchoolRecords.digitsOnly(to))) {
      formError = 'شمارهٔ موبایل را درست بنویسید (۰۹… — ۱۱ رقم)';
      emit();
      return false;
    }
    formError = null;
    return online((a) async {
      final r = await a.smsTest(to: SchoolRecords.digitsOnly(to));
      if (r.ok) return 'پیامک آزمایشی ارسال شد — صندوقچهٔ آن شماره را چک کنید';
      throw SmsSendFailure(r.messageFa);
    });
  }

  Future<bool> send({
    required String to,
    required String purpose,
    required String student,
    required String className,
    required String dateJalali,
    required String title,
    required int amount,
    required String message,
  }) async {
    final issue = validate(
      to: to,
      purpose: purpose,
      message: message,
      dateJalali: dateJalali,
    );
    if (issue != null) {
      formError = issue;
      emit();
      return false;
    }
    formError = null;
    final vars = varsOf(
      student: student,
      className: className,
      dateJalali: dateJalali,
      title: title,
      amount: amount,
      message: message,
    );
    final ok = await online((a) async {
      final r = await a.smsSend(
        to: SchoolRecords.digitsOnly(to),
        purpose: purpose,
        vars: vars,
        message: message.trim(),
      );
      if (r.ok) {
        await load();
        return 'پیامک ارسال شد';
      }
      throw SmsSendFailure(r.messageFa);
    });
    return ok;
  }

  void setFilter(String f) {
    filter = f;
    emit();
  }
}

/// «پنل پیامک» — web `PAGES.sms`.
class SmsScreen extends StatefulWidget {
  const SmsScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
    this.prefill,
  });

  final SmsController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  /// web `S.smsPrefill` — پیش‌پرِ فرم ارسال (ردیف ۲۲۴: «پیام به ولی» با تأیید مدیر):
  /// کلیدها `purpose` · `to` · `student` · `message`.
  final Map<String, String>? prefill;

  @override
  State<SmsScreen> createState() => _SmsScreenState();
}

class _SmsScreenState extends State<SmsScreen> {
  SmsController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
    c.loadStatus();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final panel = c.panel;
        final ready = panel?.ready == true;
        return SchoolPage(
          prefix: 'sms',
          title: 'پنل پیامک',
          controller: c,
          sync: widget.sync,
          onRetry: widget.onRetry,
          body: const SizedBox.shrink(),
          sub: 'اطلاعیه‌های موعدی و هشدارها — با همان پنل مالک',
          children: [
            // ── وضعیت پنل ──────────────────────────────────────────────
            WebCard(
              key: const Key('sms-status-card'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  WebCardHead(
                    title: 'پنل پیامک',
                    actions: [
                      WebBtn(
                        'بررسی دوباره',
                        key: const Key('sms-refresh'),
                        icon: 'cloud',
                        onPressed: c.panelBusy ? null : () => c.loadStatus(),
                      ),
                    ],
                  ),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      WebBadge(
                        ready ? 'آماده' : 'خاموش',
                        key: const Key('sms-panel-badge'),
                        tone: ready ? WebTone.green : WebTone.amber,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          ready
                              ? 'آمادهٔ ارسال است. با همان «پیوند پنل» مالک در «تنظیمات» کار می‌کند.'
                              : 'خاموش است (پیش‌فرض). پس از وصل شدن پنل («تنظیمات ← پنل پیامک» در پنل مالک) خودکار روشن می‌شود؛ تا آن زمان هیچ پیامکی — حتی آزمایشی — ارسال نمی‌شود.',
                          key: const Key('sms-panel-desc'),
                          style: Web.small,
                        ),
                      ),
                    ],
                  ),
                  if (c.panelNotice != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      c.panelNotice!,
                      key: const Key('sms-panel-notice'),
                      style: Web.small.copyWith(color: Web.red),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Text(
                    'ورود با کد پیامکی (OTP) همیشه همان مسیر خودش را دارد و از این صفحه مستقل است. '
                    'این صفحه برای «پیامک‌های اعلامی» است؛ سقف ${Web.fa(c.limitPerDay)} پیامک اعلامی در روز برای هر شماره.',
                    key: const Key('sms-status-note'),
                    style: Web.small.copyWith(color: Web.muted),
                  ),
                ],
              ),
            ),
            // ── قالب‌های پیش‌فرض ───────────────────────────────────────
            WebCard(
              key: const Key('sms-tpl-card'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const WebCardHead(title: 'قالب‌های پیش‌فرض'),
                  Text(
                    'جای‌نگهدارها پر می‌شوند: {student} نام دانش‌آموز · {class} کلاس · {date} تاریخ · {amount} مبلغ · {title} عنوان هزینه · {subject} درس · {message} متن خودتان.',
                    style: Web.small.copyWith(color: Web.muted),
                  ),
                  const SizedBox(height: 8),
                  for (final (k, t) in smsPurposes)
                    if (c.templates[k] case final tpl?) ...[
                      WebItem(
                        key: Key('sms-tpl-$k'),
                        title: t,
                        subWidget: Text(
                          tpl,
                          style: Web.small.copyWith(color: Web.muted),
                          textDirection: TextDirection.rtl,
                        ),
                      ),
                      const SizedBox(height: 4),
                    ],
                ],
              ),
            ),
            // ── ارسال دستی / آزمایشی ───────────────────────────────────
            _SendForm(controller: c, prefill: widget.prefill),
            // ── تاریخچهٔ ارسال ─────────────────────────────────────────
            _LogCard(controller: c),
          ],
        );
      },
    );
  }
}

/// فرم «ارسال دستی / آزمایشی» — web `form[data-form=sms-send]` + `sms-test`.
class _SendForm extends StatefulWidget {
  const _SendForm({required this.controller, this.prefill});
  final SmsController controller;
  final Map<String, String>? prefill;

  @override
  State<_SendForm> createState() => _SendFormState();
}

class _SendFormState extends State<_SendForm> {
  late String purpose;
  late final TextEditingController to;
  late final TextEditingController student;
  late final TextEditingController className;
  late final TextEditingController date;
  late final TextEditingController title;
  late final TextEditingController amount;
  late final TextEditingController message;
  final TextEditingController testTo = TextEditingController();

  @override
  void initState() {
    super.initState();
    final p = widget.prefill ?? const <String, String>{};
    purpose = smsPurposeFa.containsKey(p['purpose']) ? p['purpose']! : 'notice';
    to = TextEditingController(text: p['to'] ?? '');
    student = TextEditingController(text: p['student'] ?? '');
    className = TextEditingController();
    date = TextEditingController(text: _todayJalali());
    title = TextEditingController();
    amount = TextEditingController();
    message = TextEditingController(text: p['message'] ?? '');
  }

  @override
  void dispose() {
    for (final x in [
      to,
      student,
      className,
      date,
      title,
      amount,
      message,
      testTo,
    ]) {
      x.dispose();
    }
    super.dispose();
  }

  int get _amountValue =>
      int.tryParse(SchoolRecords.digitsOnly(amount.text)) ?? 0;

  Future<void> _preview() async {
    final ctrl = widget.controller;
    final text = await ctrl.previewText(
      purpose: purpose,
      student: student.text,
      className: className.text,
      dateJalali: date.text,
      title: title.text,
      amount: _amountValue,
      message: message.text,
    );
    if (text == null || !mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('پیش‌نمایش پیامک'),
        content: SelectableText(
          text,
          key: const Key('sms-preview-text'),
          style: const TextStyle(height: 1.9),
        ),
        actions: [
          TextButton(
            key: const Key('sms-preview-close'),
            onPressed: () => Navigator.pop(ctx),
            child: const Text('بستن'),
          ),
        ],
      ),
    );
  }

  Future<void> _send() async {
    await widget.controller.send(
      to: to.text,
      purpose: purpose,
      student: student.text,
      className: className.text,
      dateJalali: date.text,
      title: title.text,
      amount: _amountValue,
      message: message.text,
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) {
        final c = widget.controller;
        return WebCard(
          key: const Key('sms-send-card'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const WebCardHead(title: 'ارسال دستی / آزمایشی'),
              FieldBox(
                width: kFieldText,
                child: DropdownButtonFormField<String>(
                  key: const Key('sms-f-purpose'),
                  initialValue: purpose,
                  decoration: const InputDecoration(labelText: 'هدف *'),
                  items: [
                    for (final (k, t) in smsPurposes)
                      DropdownMenuItem(value: k, child: Text(t)),
                  ],
                  onChanged: (v) => setState(() => purpose = v ?? 'notice'),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 12,
                runSpacing: 0,
                crossAxisAlignment: WrapCrossAlignment.end,
                children: [
                  SchoolField(
                    'sms-f-to',
                    'شماره (۰۹…) *',
                    to,
                    numeric: true,
                    width: kFieldDigits,
                  ),
                  SchoolField('sms-f-student', 'دانش‌آموز', student),
                  SchoolField(
                    'sms-f-class',
                    'کلاس',
                    className,
                    width: kFieldFilter,
                  ),
                  SchoolField('sms-f-date', 'تاریخ', date, width: kFieldFilter),
                  SchoolField(
                    'sms-f-title',
                    'درس/عنوان',
                    title,
                    width: kFieldFilter,
                  ),
                  SchoolField(
                    'sms-f-amount',
                    'مبلغ (ریال)',
                    amount,
                    numeric: true,
                    width: kFieldDigits,
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SchoolField(
                'sms-f-message',
                'متن (فقط اطلاعیه/سفارشی)',
                message,
                lines: 2,
                width: kFieldWide,
              ),
              if (c.formError != null) ...[
                const SizedBox(height: 6),
                Text(
                  c.formError!,
                  key: const Key('sms-form-error'),
                  style: Web.small.copyWith(color: Web.red),
                ),
              ],
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  WebBtn(
                    'پیش‌نمایش',
                    key: const Key('sms-preview'),
                    onPressed: c.busy ? null : _preview,
                  ),
                  WebBtn(
                    'ارسال پیامک',
                    key: const Key('sms-send'),
                    kind: WebBtnKind.primary,
                    onPressed: c.busy ? null : _send,
                  ),
                ],
              ),
              const Divider(height: 26),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                crossAxisAlignment: WrapCrossAlignment.end,
                children: [
                  SchoolField(
                    'sms-t-to',
                    'پیامک آزمایشی به (۰۹…)',
                    testTo,
                    numeric: true,
                    width: kFieldDigits,
                  ),
                  WebBtn(
                    'ارسال آزمایشی',
                    key: const Key('sms-test'),
                    onPressed: c.busy ? null : () => c.sendTest(testTo.text),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    );
  }
}

/// «تاریخچهٔ ارسال» — web `histCard` (فیلتر + جدول؛ شماره‌ها ماسک‌شده).
class _LogCard extends StatelessWidget {
  const _LogCard({required this.controller});
  final SmsController controller;

  String _at(String at) {
    final dt = DateTime.tryParse(at);
    if (dt == null) return '—';
    final l = dt.toLocal();
    final j = JalaliDate.fromDateTime(l);
    final hm =
        '${l.hour.toString().padLeft(2, '0')}:${l.minute.toString().padLeft(2, '0')}';
    return '${_faDay(j)} · $hm';
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final c = controller;
        final logs = c.logs;
        final counts = c.counts;
        final shown = c.shown;
        return WebCard(
          key: const Key('sms-log-card'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              WebCardHead(
                title: 'تاریخچهٔ ارسال',
                actions: [
                  Text(
                    'امروز ${Web.fa(c.todayCount)} پیامک',
                    key: const Key('sms-today-count'),
                    style: Web.small.copyWith(color: Web.muted),
                  ),
                ],
              ),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  WebBtn(
                    'همه (${Web.fa(logs.length)})',
                    key: const Key('sms-filter-all'),
                    size: WebBtnSize.xs,
                    kind: c.filter.isEmpty
                        ? WebBtnKind.primary
                        : WebBtnKind.normal,
                    onPressed: () => c.setFilter(''),
                  ),
                  for (final (k, t) in smsPurposes)
                    if (counts[k] != null)
                      WebBtn(
                        '$t (${Web.fa(counts[k]!)})',
                        key: Key('sms-filter-$k'),
                        size: WebBtnSize.xs,
                        kind: c.filter == k
                            ? WebBtnKind.primary
                            : WebBtnKind.normal,
                        onPressed: () => c.setFilter(c.filter == k ? '' : k),
                      ),
                ],
              ),
              const SizedBox(height: 8),
              WebTable(
                head: const ['زمان', 'هدف', 'شماره', 'متن', 'وضعیت'],
                stretch: true,
                rows: [
                  for (final r in shown.take(100))
                    [
                      Text(_at('${r['at']}'), style: Web.small),
                      WebBadge(
                        smsPurposeFa['${r['purpose']}'] ?? '${r['purpose']}',
                        tone: r['ok'] == true ? WebTone.none : WebTone.amber,
                      ),
                      Text(
                        _maskPhone('${r['to']}'),
                        style: Web.small,
                        textDirection: TextDirection.ltr,
                      ),
                      Flexible(
                        child: Text(
                          '${r['message'] ?? ''}',
                          style: Web.small,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      r['ok'] == true
                          ? const WebBadge('رسید', tone: WebTone.green)
                          : const WebBadge('ناموفق', tone: WebTone.red),
                    ],
                ],
                empty: Text(
                  'هنوز پیامکی ثبت نشده است.',
                  key: const Key('sms-log-empty'),
                  style: TextStyle(color: Web.muted),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
