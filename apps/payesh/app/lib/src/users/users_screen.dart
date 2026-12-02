import 'dart:async' show Timer;
import 'dart:convert' show HtmlEscape, HtmlEscapeMode;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../accounts/accounts_screen.dart';
import '../followup/followup_screen.dart';
import '../pulse/pulse.dart';
import '../pulse/web.dart';
import '../reports/reports_screen.dart' show ReportsController;
import '../school/school_source.dart';
import 'class_notes_screen.dart';
import 'user_form.dart';
import 'users_controller.dart';

export 'user_form.dart';

/// Native `#/users` (row 128, W6): the manager's user list — search (name, mobile, national
/// id), role filter, multi-select with bulk delete, and per user: full profile, edit, delete.
/// Works offline; queued rows carry «در صف ارسال».
class UsersScreen extends StatefulWidget {
  const UsersScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
    this.accounts = false,
  });

  final UsersController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  /// W7 ships: each row offers «نام کاربری و رمز».
  final bool accounts;

  @override
  State<UsersScreen> createState() => _UsersScreenState();
}

class _UsersScreenState extends State<UsersScreen> {
  UsersController get c => widget.controller;
  final search = TextEditingController();

  /// Row 200: a new page starts at the top of the table, not under its last row.
  final _tableTop = GlobalKey();
  void _goPage(int p) {
    c.goPage(p);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ctx = _tableTop.currentContext;
      if (ctx != null && ctx.mounted) {
        Scrollable.ensureVisible(
          ctx,
          alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtStart,
        );
      }
    });
  }

  /// Row 200: the list is filtered after a short pause, not on every letter; row 201: the
  /// filter is in memory now (no database read), so the pause is short.
  Timer? _typing;
  void _searchLater(String v) {
    _typing?.cancel();
    _typing = Timer(
      const Duration(milliseconds: 150),
      () => c.filter(search: v),
    );
  }

  void _searchNow(String v) {
    _typing?.cancel();
    c.filter(search: v);
  }

  @override
  void initState() {
    super.initState();
    c.load();
  }

  @override
  void dispose() {
    _typing?.cancel();
    search.dispose();
    super.dispose();
  }

  Future<void> _open(Widget page) async {
    // Row 177: the user forms are a half-width dialog on wide windows; row 182: every other
    // user page (نام کاربری و رمز، کارت پیوند) opens as a small panel too.
    if (page is UserProfilePage ||
        page is UserFormPage ||
        page is UserEditPage) {
      await openSchoolForm<void>(context, page);
    } else {
      await openPanel<void>(context, (_) => page);
    }
    c.clearForm();
    // a sub-page with its own controller (credentials) may have changed the list
    if (mounted) await c.load();
  }

  Future<void> _delete(SchoolUser u) async {
    final parents = u.role == 'student'
        ? await c.orphanParents(u.id)
        : const <String>[];
    if (!mounted) return;
    final ok = await confirmAction(
      context,
      prefix: 'usr',
      title: 'حذف کاربر',
      message: u.role == 'student'
          ? 'دانش‌آموز «${u.name}» حذف شود؟'
                '${parents.isEmpty ? '' : '\nولیِ او هم (${parents.join('، ')}) حذف می‌شود.'}'
                '\nاین کار قابل بازگشت نیست.'
          : 'کاربر «${u.name}» حذف شود؟ این کار قابل بازگشت نیست.',
    );
    if (ok) await c.delete(u.id);
  }

  Future<void> _bulkDelete() async {
    final ok = await confirmAction(
      context,
      prefix: 'usr',
      title: 'حذف گروهی',
      message:
          '${faDigits(c.picked.length)} کاربر حذف شوند؟ این کار قابل بازگشت نیست.',
    );
    if (ok) await c.deletePicked();
  }

  Future<void> _creds(SchoolUser u) => _open(
    SchoolOwned(
      create: () => CredsController(
        source: c.source,
        role: c.role,
        uid: c.uid,
        userId: u.id,
      ),
      page: (cc) => CredsPage(
        controller: cc as CredsController,
        sync: widget.sync,
        onRetry: widget.onRetry,
      ),
    ),
  );

  Future<void> _import() async {
    await openPanel<void>(
      context,
      (_) => SchoolOwned(
        create: () =>
            ImportController(source: c.source, role: c.role, uid: c.uid),
        page: (ic) => ImportScreen(
          controller: ic as ImportController,
          sync: widget.sync,
          onRetry: widget.onRetry,
        ),
      ),
      width: kPanelWideWidth,
    );
    if (mounted) await c.load();
  }

  /// Row 172: web `PAGES.users` exactly — pageHead «کاربران» + «N کاربر» with «📥 ورود دسته‌ای
  /// (اکسل/CSV)» and «+ کاربر جدید»; the amber follow-up card; search + role pills; the red
  /// «N کاربر انتخاب شده» bar; the table (☐ · نام · نقش · پایه · رشته · عملیات).
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) => SchoolPage(
      prefix: 'usr',
      title: 'کاربران',
      controller: c,
      sync: widget.sync,
      onRetry: widget.onRetry,
      body: const SizedBox.shrink(),
      sub: c.canManage ? '${Web.fa(c.total)} کاربر' : null,
      subKey: const Key('usr-count'),
      headActions: [
        if (c.canManage) ...[
          WebBtn(
            // row 185: one line on a phone
            MediaQuery.sizeOf(context).width < 600
                ? '📥 ورود دسته‌ای'
                : '📥 ورود دسته‌ای (اکسل/CSV)',
            key: const Key('usr-import'),
            onPressed: _import,
          ),
          WebBtn(
            '+ کاربر جدید',
            key: const Key('usr-add'),
            kind: WebBtnKind.primary,
            onPressed: () => _open(UserFormPage(controller: c)),
          ),
        ],
      ],
      children: c.canManage
          ? _body(context)
          : const [WebEmpty('دسترسی ندارید.')],
    ),
  );

  List<Widget> _body(BuildContext context) {
    final parentCol = c.roleFilter == 'parent';
    final shown = c.shown;
    final phone = MediaQuery.sizeOf(context).width < 600;
    return [
      if (c.followups > 0) _followupCard(context),
      // row 185: one compact bar — the search (240), the role pills and, for «دانش‌آموز», the
      // پایه / رشته filters that split the students
      FlowWide(
        child: WebCard.tight(
          key: const Key('usr-filters'),
          child: WebWrap(
            spacing: 10,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              FieldBox(
                width: kFieldSearch,
                child: TextField(
                  key: const Key('usr-search'),
                  controller: search,
                  style: TextStyle(fontSize: 15, color: Web.ink),
                  decoration: webInput(hint: 'جستجوی نام، شماره یا کد ملی…'),
                  onChanged: _searchLater,
                  onSubmitted: _searchNow,
                ),
              ),
              WebPills(
                keyPrefix: 'usr-role',
                bottom: 0,
                tabs: [
                  for (final (v, label) in roleFilters)
                    (v.isEmpty ? 'all' : v, label),
                ],
                selected: c.roleFilter.isEmpty ? 'all' : c.roleFilter,
                onSelected: (v) => c.filter(role: v == 'all' ? '' : v),
              ),
              if (c.roleFilter == 'student') ...[
                _studentFilter(
                  const Key('usr-grade-filter'),
                  'همهٔ پایه‌ها',
                  'بدون پایه',
                  c.gradeOptions,
                  c.gradeFilter,
                  (v) => c.filter(grade: v),
                ),
                _studentFilter(
                  const Key('usr-branch-filter'),
                  'همهٔ رشته‌ها',
                  'بدون رشته',
                  c.branchOptions,
                  c.branchFilter,
                  (v) => c.filter(branch: v),
                ),
              ],
            ],
          ),
        ),
      ),
      if (c.picked.isNotEmpty)
        _tinted(
          key: const Key('usr-picked-bar'),
          border: Web.deleteInk,
          child: Row(
            children: [
              Expanded(
                child: Text(
                  '${Web.fa(c.picked.length)} کاربر انتخاب شده',
                  style: Web.b,
                ),
              ),
              WebBtn(
                'لغو انتخاب',
                key: const Key('usr-pick-clear'),
                kind: WebBtnKind.ghost,
                onPressed: c.clearPicks,
              ),
              const SizedBox(width: 8),
              WebBtn(
                'حذف انتخاب‌شده‌ها',
                key: const Key('usr-bulk-delete'),
                color: Colors.white,
                background: Web.deleteInk,
                onPressed: c.busy ? null : _bulkDelete,
              ),
            ],
          ),
        ),
      FlowWide(
        child: WebCard(
          key: const Key('usr-table'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                key: _tableTop,
                padding: EdgeInsets.only(bottom: 6),
                child: Text.rich(
                  TextSpan(
                    style: Web.small,
                    children: [
                      TextSpan(text: 'کاربری و رمز هر نفر داخل دکمهٔ '),
                      TextSpan(text: '«کاربری»', style: Web.b),
                      TextSpan(
                        text:
                            ' است — همان‌جا می‌بینید، عوض می‌کنید یا حساب را حذف می‌کنید. '
                            'نام کاربری همان ',
                      ),
                      TextSpan(text: 'شمارهٔ همراه', style: Web.b),
                      TextSpan(text: ' است (اگر شماره نبود، '),
                      TextSpan(text: 'کد ملی', style: Web.b),
                      TextSpan(text: ') و رمز اولیه '),
                      TextSpan(text: 'کد ملی', style: Web.b),
                      TextSpan(text: '. این جدول را فقط مدیر می‌بیند.'),
                    ],
                  ),
                ),
              ),
              WebTable(
                minWidth: phone ? null : 760,
                head: [
                  '',
                  'نام و نام خانوادگی',
                  if (!phone) ...[
                    'نقش',
                    'پایه',
                    'رشته',
                    if (parentCol) 'ولیِ چه دانش‌آموزی',
                  ],
                  // ردیف ۱۹۷ (F46): روی گوشی دکمه‌ها زیر نام‌اند، نه در ستونی باریک
                  if (!phone) 'عملیات',
                ],
                widths: const {0: 34},
                headCells: {
                  0: _check(
                    const Key('usr-pick-all'),
                    c.users.isNotEmpty && c.picked.length == c.users.length,
                    (v) => c.pickAll(v),
                  ),
                },
                rowColor: (i) =>
                    c.picked.contains(shown[i].id) ? Web.redBg : null,
                rows: [for (final u in shown) _row(u, parentCol, phone: phone)],
              ),
              if (c.pages > 1) _pager(),
              if (c.users.isEmpty && c.error == null)
                const Padding(
                  padding: EdgeInsets.only(top: 12),
                  child: WebEmpty(
                    'کاربری با این مشخصات پیدا نشد.',
                    key: Key('usr-empty'),
                  ),
                ),
            ],
          ),
        ),
      ),
    ];
  }

  /// Row 200: «قبلی · ۱ تا ۵۰ از ۱۱۷۷ · بعدی» under the table of a big school.
  Widget _pager() {
    final from = c.page * UsersController.pageSize;
    final to = from + c.shown.length;
    return Padding(
      key: const Key('usr-pager'),
      padding: const EdgeInsets.only(top: 10),
      child: WebWrap(
        alignment: WrapAlignment.center,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 10,
        runSpacing: 6,
        children: [
          WebBtn(
            'قبلی',
            key: const Key('usr-page-prev'),
            kind: WebBtnKind.ghost,
            onPressed: c.page > 0 ? () => _goPage(c.page - 1) : null,
          ),
          Text(
            '${Web.fa(from + 1)} تا ${Web.fa(to)} از ${Web.fa(c.users.length)}',
            key: const Key('usr-page-info'),
            style: Web.small,
          ),
          WebBtn(
            'بعدی',
            key: const Key('usr-page-next'),
            kind: WebBtnKind.ghost,
            onPressed: c.page < c.pages - 1 ? () => _goPage(c.page + 1) : null,
          ),
        ],
      ),
    );
  }

  /// Row 185: a پایه / رشته filter of the student list (all · each value · none set).
  Widget _studentFilter(
    Key key,
    String all,
    String none,
    List<String> options,
    String value,
    ValueChanged<String> onChanged,
  ) => FieldBox(
    width: kFieldFilter,
    child: DropdownButtonFormField<String>(
      key: key,
      isExpanded: true,
      initialValue: value == UsersController.noValue || options.contains(value)
          ? value
          : '',
      decoration: webInput(hint: all),
      items: [
        DropdownMenuItem(value: '', child: Text(all)),
        for (final o in options) DropdownMenuItem(value: o, child: Text(o)),
        DropdownMenuItem(value: UsersController.noValue, child: Text(none)),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    ),
  );

  Widget _check(Key key, bool value, ValueChanged<bool> onChanged) => SizedBox(
    width: 20,
    height: 20,
    child: Checkbox(
      key: key,
      value: value,
      visualDensity: VisualDensity.compact,
      materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
      side: BorderSide(color: Web.muted),
      activeColor: Web.primary,
      checkColor: Web.onPrimary,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(2.5)),
      onChanged: (v) => onChanged(v ?? false),
    ),
  );

  static Widget get _muted => Text('—', style: TextStyle(color: Web.muted));

  List<Widget> _row(SchoolUser u, bool parentCol, {bool phone = false}) {
    final small = Web.small.copyWith(color: Web.ink);
    final nameRow = Row(
      key: Key('usr-row-${u.id}'),
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: Text(
            u.name,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        ),
        if (u.queued) ...[
          const SizedBox(width: 6),
          const WebBadge('در صف ارسال', tone: WebTone.amber),
        ],
        if (!u.active) ...[
          const SizedBox(width: 6),
          WebBadge('غیرفعال', tone: WebTone.red),
        ],
      ],
    );
    // row 185: on a phone نقش · پایه · رشته (· فرزند) sit in one muted line under the name, so
    // the table is three columns (☐ · نام · عملیات) and fits the screen without sideways scroll
    final facts = [
      if (u.role != 'student') u.roleLabel,
      if (u.grade.isNotEmpty) u.grade,
      if (u.branch.isNotEmpty) u.branch,
      if (parentCol && u.kids.isNotEmpty) u.kids.join('، '),
    ];
    // ردیف ۱۹۷ (F46): روی گوشی ستون «عملیات» فقط ~۱۲۰ نقطه پهنا داشت — پنج دکمه زیر هم،
    // «مشخصات کامل» دو خطی و ردیف ۲۴۵ نقطه بلند؛ لمس‌ها به دکمهٔ کناری می‌خورد. حالا دکمه‌ها
    // در تمام پهنای ردیف زیر نام می‌آیند (دو ردیف کوتاه، بی‌شکستن متن).
    final actions = WebWrap(
      spacing: 4,
      runSpacing: 4,
      children: [
        WebBtn(
          'مشخصات کامل',
          key: Key('usr-full-${u.id}'),
          kind: WebBtnKind.primary,
          onPressed: () => _open(UserProfilePage(controller: c, user: u)),
        ),
        if (widget.accounts)
          WebBtn(
            'کاربری',
            key: Key('usr-creds-${u.id}'),
            onPressed: () => _creds(u),
          ),
        if (c.source.accounts != null)
          WebBtn(
            'کارت پیوند',
            key: Key('usr-pair-${u.id}'),
            onPressed: () =>
                _open(PairCardPage(accounts: c.source.accounts!, user: u)),
          ),
        WebBtn(
          'ویرایش',
          key: Key('usr-edit-${u.id}'),
          kind: WebBtnKind.ghost,
          onPressed: () => _open(UserEditPage(controller: c, user: u)),
        ),
        WebBtn.delete(
          'حذف',
          key: Key('usr-delete-${u.id}'),
          onPressed: c.busy ? null : () => _delete(u),
        ),
      ],
    );
    return [
      _check(
        Key('usr-pick-${u.id}'),
        c.picked.contains(u.id),
        (_) => c.togglePick(u.id),
      ),
      if (phone)
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            nameRow,
            if (facts.isNotEmpty)
              Text(
                facts.join(' · '),
                key: Key('usr-facts-${u.id}'),
                style: Web.small,
              ),
            const SizedBox(height: 6),
            actions,
          ],
        )
      else
        nameRow,
      if (!phone) ...[
        if (u.role == 'student')
          _muted
        else
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: WebBadge(
              u.roleLabel,
              tone: u.role == 'manager' ? WebTone.purple : WebTone.none,
            ),
          ),
        if (u.grade.isEmpty) _muted else Text(u.grade, style: small),
        if (u.branch.isEmpty) _muted else Text(u.branch, style: small),
        if (parentCol)
          if (u.kids.isEmpty) _muted else Text(u.kids.join('، '), style: small),
      ],
      if (!phone) actions,
    ];
  }

  Widget _tinted({
    Key? key,
    required Color border,
    Color? background,
    required Widget child,
  }) => Padding(
    key: key,
    padding: const EdgeInsets.only(bottom: 12),
    child: Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: background ?? Web.card,
        border: Border.all(color: border),
        borderRadius: BorderRadius.circular(Web.radius),
        boxShadow: Web.shadow,
      ),
      child: child,
    ),
  );

  Widget _followupCard(BuildContext context) => _tinted(
    key: const Key('usr-followup'),
    border: Web.amber.withValues(alpha: 0.45),
    background: Web.amberBg,
    child: WebWrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 8,
      runSpacing: 8,
      children: [
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '🕒 ${Web.fa(c.followups)} مورد نیاز به پیگیری دارد',
              style: Web.b,
            ),
            const SizedBox(height: 4),
            Text(
              '${Web.fa(c.followupIssues)} ردیف از ورود دسته‌ای + '
              '${Web.fa(c.followups - c.followupIssues)} دانش‌آموز که '
              '${c.fieldSchool ? 'پایه یا رشته‌اش' : 'کلاسش'} درست نیست '
              '(رشته یا پایه‌اش حذف شده یا پایه نداشت).',
              style: Web.small,
            ),
          ],
        ),
        WebWrap(
          spacing: 8,
          children: [
            WebBtn(
              'صفحهٔ پیگیری',
              key: const Key('usr-followup-go'),
              kind: WebBtnKind.ghost,
              onPressed: () => PulseInline.go(context, 'followup'),
            ),
            WebBtn(
              'مشاهده و اصلاح',
              key: const Key('usr-followup-open'),
              onPressed: () => PulseInline.go(context, 'followup'),
            ),
          ],
        ),
      ],
    ),
  );
}

/// Web «کارت پیوند» (`pairCardHtml`): name, role, the code, the QR that signs the phone in
/// (or installs the app first), «🔄 کد تازه». The code comes from the school server.
class PairCardPage extends StatefulWidget {
  const PairCardPage({super.key, required this.accounts, required this.user});
  final AccountsApi accounts;
  final SchoolUser user;

  @override
  State<PairCardPage> createState() => _PairCardPageState();
}

class _PairCardPageState extends State<PairCardPage> {
  PairCard? card;
  String? error;
  bool busy = false;

  static const _apk =
      'https://github.com/rezaa2544/payesh.local/releases/download/native-continuous/payesh-native.apk';

  @override
  void initState() {
    super.initState();
    _load(false);
  }

  Future<void> _load(bool refresh) async {
    setState(() => busy = true);
    try {
      final r = await widget.accounts.pairCode(
        widget.user.id,
        refresh: refresh,
      );
      if (!mounted) return;
      setState(() {
        card = r;
        error = null;
      });
      if (refresh) {
        ScaffoldMessenger.maybeOf(context)?.showSnackBar(
          const SnackBar(content: Text('کد تازه ساخته شد — کد قبلی باطل شد')),
        );
      }
    } on Object catch (e) {
      if (mounted) {
        setState(
          () => error =
              'ساخت کد ناموفق: ${e is AccountFailure ? e.messageFa : e}',
        );
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Widget _qr(String text, double size, double pad, double radius, int scale) {
    final url = widget.accounts.qrImage(text, scale: scale);
    return Container(
      width: size,
      height: size,
      padding: EdgeInsets.all(pad),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(radius),
      ),
      child: url == null
          ? const SizedBox.shrink()
          : Image.network(
              url.toString(),
              errorBuilder: (_, _, _) => const SizedBox.shrink(),
            ),
    );
  }

  /// Web `print` (`window.print()` on the card): the native app writes the same card as one
  /// printable HTML file (like «چاپ» on «گزارش‌ها») and says where it is.
  Future<void> _print(PairCard r, String link) async {
    const esc = HtmlEscape(HtmlEscapeMode.attribute);
    String qr(String text, int scale) =>
        esc.convert('${widget.accounts.qrImage(text, scale: scale) ?? ''}');
    final name = esc.convert(r.name.isEmpty ? widget.user.name : r.name);
    final role = esc.convert(roleFa[r.role] ?? widget.user.roleLabel);
    final html =
        '''<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<title>کارت پیوند — $name</title>
<style>body{font-family:Vazirmatn,Tahoma,sans-serif;color:#0f2b27;margin:24px}
.paircard{max-width:360px;margin:auto;border:2px solid #d7ebe6;border-radius:18px;padding:18px;text-align:center}
.who{font-weight:700;font-size:18px}.small{font-size:12.5px;line-height:1.9}.muted{color:#5d7d76}
.code{font-size:30px;font-weight:900;letter-spacing:3px;direction:ltr;color:#0f766e}
.ltr{direction:ltr}</style></head><body onload="window.print()">
<div class="paircard">
<div class="who">$name</div><div class="small muted">$role</div>
<div class="code">${esc.convert(r.display)}</div>
<div class="small muted">این کد تا وقتی خودتان «کد تازه» نسازید کار می‌کند.</div>
<div style="margin-top:12px"><img alt="QR" src="${qr(link, 6)}" style="width:210px;height:210px">
<div class="small" style="margin-top:6px">📷 <b>با دوربین گوشی اسکن کنید</b><br>برنامه نصب است؟ بی‌درنگ وارد حساب خودتان می‌شوید.<br>نصب نیست؟ همین اسکن، برنامه را نصب می‌کند و بعد از نصب هم خودکار وارد می‌شوید.</div></div>
<div class="small muted ltr" style="margin-top:8px;font-size:10px;word-break:break-all">${esc.convert(link)}</div>
<div style="margin-top:10px"><img alt="QR" src="${qr(_apk, 4)}" style="width:84px;height:84px">
<div class="small muted">نصب برنامهٔ بومی<br><span class="ltr">native-continuous</span></div></div>
</div></body></html>''';
    final messenger = ScaffoldMessenger.maybeOf(context);
    try {
      final id = widget.user.id;
      final path = await ReportsController.save(
        'payesh-pair-card-$id.html',
        html,
      );
      messenger?.showSnackBar(
        SnackBar(
          content: Text(
            'نسخهٔ چاپی کارت ذخیره شد: $path — آن را باز کنید و چاپ بگیرید',
          ),
        ),
      );
    } on Exception catch (e) {
      messenger?.showSnackBar(
        SnackBar(content: Text('فایل چاپی ذخیره نشد: $e')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = card;
    final link = r == null ? '' : widget.accounts.pairLink(r.code);
    return Scaffold(
      backgroundColor: Web.bg,
      appBar: AppBar(title: const Text('کارت پیوند')),
      body: WebText(
        // row 183: not a lazy ListView — in the panel the lower rows must stay built
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (error != null)
                WebBanner(
                  key: const Key('pair-error'),
                  kind: WebBannerKind.err,
                  text: error!,
                ),
              if (r == null && error == null)
                const Center(child: CircularProgressIndicator()),
              if (r != null) ...[
                Container(
                  key: const Key('pair-card'),
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: Web.card,
                    border: Border.all(color: Web.line, width: 2),
                    borderRadius: BorderRadius.circular(Web.radius),
                  ),
                  child: Column(
                    children: [
                      Text(
                        r.name.isEmpty ? widget.user.name : r.name,
                        style: Web.b.copyWith(fontSize: 18),
                      ),
                      Text(
                        roleFa[r.role] ?? widget.user.roleLabel,
                        style: Web.small,
                      ),
                      const SizedBox(height: 8),
                      Directionality(
                        textDirection: TextDirection.ltr,
                        child: Text(
                          r.display,
                          key: const Key('pair-code'),
                          style: TextStyle(
                            fontSize: 30,
                            fontWeight: FontWeight.w900,
                            letterSpacing: 3,
                            color: Web.primary2,
                          ),
                        ),
                      ),
                      Text(
                        'این کد تا وقتی خودتان «کد تازه» نسازید کار می‌کند.',
                        style: Web.small,
                      ),
                      const SizedBox(height: 12),
                      _qr(link, 210, 8, 14, 6),
                      const SizedBox(height: 6),
                      Text.rich(
                        TextSpan(
                          style: TextStyle(fontSize: 13, height: 1.9),
                          children: [
                            TextSpan(text: '📷 '),
                            TextSpan(
                              text: 'با دوربین گوشی اسکن کنید',
                              style: Web.b,
                            ),
                            TextSpan(
                              text:
                                  '\nبرنامه نصب است؟ بی‌درنگ وارد حساب خودتان می‌شوید.'
                                  '\nنصب نیست؟ همین اسکن، برنامه را نصب می‌کند و بعد از نصب هم خودکار وارد می‌شوید.',
                            ),
                          ],
                        ),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      Directionality(
                        textDirection: TextDirection.ltr,
                        child: Text(
                          link,
                          style: Web.small.copyWith(fontSize: 10),
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 10),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          _qr(_apk, 84, 4, 10, 4),
                          const SizedBox(width: 10),
                          Text(
                            'نصب برنامهٔ بومی\nnative-continuous',
                            style: Web.small,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'کاربر یا کد را در صفحهٔ ورود می‌زند، یا QR را اسکن می‌کند. این کد چندبار و برای چند دستگاه کار می‌کند — تا وقتی خودتان کد تازه نسازید.',
                  key: Key('pair-how'),
                  style: Web.small,
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: WebBtn(
                        '🖨️ چاپ کارت',
                        key: const Key('pair-print'),
                        size: WebBtnSize.normal,
                        block: true,
                        onPressed: busy ? null : () => _print(r, link),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: WebBtn(
                        '🔄 کد تازه',
                        key: const Key('pair-refresh'),
                        size: WebBtnSize.normal,
                        block: true,
                        onPressed: busy ? null : () => _load(true),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  '«کد تازه» همین کارت را باطل می‌کند و کد تازه می‌سازد — بعد از آن، کد و QR قبلی دیگر کار نمی‌کنند.',
                  style: Web.small,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// `user-edit` (web «ویرایش کاربر»). ردیف ۱۹۷ (F45/F47): همان فرم کامل «کاربر جدید» برای
/// نقش خود کاربر — پیش از این، فرم ویرایش برای همه یکسان بود (فیلدهای خانوادهٔ دانش‌آموز) و
/// تیک‌های دسترسی کارکنان، درس‌های دبیر، پایه/کلاس دانش‌آموز و نسبت ولی پس از ساخت عوض نمی‌شد.
class UserEditPage extends StatelessWidget {
  const UserEditPage({
    super.key,
    required this.controller,
    required this.user,
    this.onSaved,
    this.issues = const {},
    this.notes = const [],
    this.initial = const {},
    this.draft = const {},
    this.onDraft,
  });
  final UsersController controller;
  final SchoolUser user;

  /// Row 203: the follow-up row's saved changes, and where new ones go.
  final Map<String, String> draft;
  final Future<void> Function(Map<String, String> changed)? onDraft;

  /// Runs after a successful save, before the form closes (W10 `issue-fix`).
  final Future<void> Function(RecordWrite w)? onSaved;

  /// Row 202: the wrong fields of a follow-up row (red), its reasons and the file's values.
  final Map<String, String> issues;
  final List<String> notes;
  final Map<String, String> initial;

  @override
  Widget build(BuildContext context) => UserFormPage(
    controller: controller,
    editing: user,
    onSaved: onSaved,
    issues: issues,
    notes: notes,
    initial: initial,
    draft: draft,
    onDraft: onDraft,
  );
}

/// `user-full` (web «مشخصات کامل»).
///
/// Row 203 (owner: «نام را نوشتی آرتین رحمانی و فامیلی را رحمانی» — «مشخصات پروفایل کامل
/// نیست؛ اطلاعات دانش‌آموز مثل رشته و پایه نیست»): «نام» and «نام خانوادگی» apart
/// ([splitName]), every field of the role in sections ([profileSections]) — پایه / رشته /
/// کلاس picked from lists — and whatever else the row holds (an import column no form names)
/// under «سایر اطلاعات», so nothing the school file gave is hidden.
class UserProfilePage extends StatefulWidget {
  const UserProfilePage({
    super.key,
    required this.controller,
    required this.user,
  });
  final UsersController controller;
  final SchoolUser user;

  /// Row 203: the box key of a profile field (`first_name` keeps the old `usr-p-name`).
  static String boxKey(String k) =>
      k == 'first_name' ? 'usr-p-name' : 'usr-p-$k';

  /// Row 203: keys of «مشخصات کامل» picked from a list.
  static const Set<String> picked = {
    'gender',
    'grade',
    'field',
    'class_id',
    'employment',
  };

  @override
  State<UserProfilePage> createState() => _UserProfilePageState();
}

class _UserProfilePageState extends State<UserProfilePage> {
  late final SchoolUser u = widget.user;
  late final sections = profileSections(
    u.role,
    fieldBased: schoolFieldBased.value == true,
  );
  late final Map<String, String> start = _start();
  late final Map<String, String> pick = {
    for (final k in UserProfilePage.picked)
      if (start.containsKey(k)) k: start[k]!,
  };
  late final Map<String, TextEditingController> f = {
    for (final e in start.entries)
      if (!UserProfilePage.picked.contains(e.key))
        e.key: TextEditingController(text: e.value),
  };

  /// Keys of the row no section names (an import column, an old field) — shown too.
  late final List<String> others = [
    for (final e in u.data.entries)
      if (!_named.contains(e.key) &&
          !profileHidden(e.key) &&
          e.value is! Map &&
          e.value is! List &&
          SchoolRecords.str(e.value).isNotEmpty)
        e.key,
  ]..sort();

  late final Set<String> _named = {
    for (final (_, list) in sections)
      for (final (k, _, _) in list) k,
  };

  Map<String, String> _start() {
    final n = splitName(u.data);
    final out = <String, String>{};
    for (final (_, list) in sections) {
      for (final (k, _, _) in list) {
        out[k] = switch (k) {
          'first_name' => n.first,
          'last_name' => n.last,
          'class_id' => '${SchoolRecords.asInt(u.data['class_id']) ?? ''}',
          _ => u.field(k),
        };
      }
    }
    for (final e in u.data.entries) {
      if (out.containsKey(e.key) || profileHidden(e.key)) continue;
      if (e.value is Map || e.value is List) continue;
      final v = SchoolRecords.str(e.value);
      if (v.isNotEmpty) out[e.key] = v;
    }
    return out;
  }

  @override
  void dispose() {
    for (final c in f.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final now = {
      for (final e in f.entries) e.key: e.value.text.trim(),
      ...pick,
    };
    final r = await widget.controller.saveFull(u.id, {
      for (final e in now.entries)
        if (e.value != (start[e.key] ?? '')) e.key: e.value,
    });
    if (r != null && mounted) Navigator.pop(context);
  }

  /// The choices of a picked field; the value the row has stays one of them.
  List<(String, String)> _choices(String k) {
    final c = widget.controller;
    final have = pick[k] ?? '';
    List<(String, String)> plain(Iterable<String> xs) => [
      const ('', '—'),
      for (final x in {...xs, if (have.isNotEmpty) have}) (x, x),
    ];
    switch (k) {
      case 'gender':
        return plain(
          u.role == 'student' ? const ['پسر', 'دختر'] : const ['مرد', 'زن'],
        );
      case 'grade':
        return plain(c.definedGrades);
      case 'field':
        return plain(c.definedBranches);
      case 'employment':
        return plain(employmentKinds);
      default: // class_id
        final g = pick['grade'] ?? '', b = pick['field'] ?? '';
        final rows = [
          for (final x in c.classRows)
            if ((g.isEmpty || x.$3.isEmpty || x.$3 == g) &&
                (b.isEmpty || x.$4.isEmpty || x.$4 == b))
              x,
        ];
        final list = rows.isEmpty ? c.classRows : rows;
        return [
          const ('', '—'),
          for (final x in list) ('${x.$1}', x.$2),
          if (have.isNotEmpty && !list.any((x) => '${x.$1}' == have))
            for (final x in c.classRows)
              if ('${x.$1}' == have) ('${x.$1}', x.$2),
        ];
    }
  }

  Widget _drop(String k, String label) {
    final items = _choices(k);
    final v = pick[k] ?? '';
    return FieldBox(
      width: kFieldText,
      child: DropdownButtonFormField<String>(
        key: Key(UserProfilePage.boxKey(k)),
        isExpanded: true,
        initialValue: items.any((x) => x.$1 == v) ? v : '',
        decoration: InputDecoration(
          labelText: label,
          border: const OutlineInputBorder(),
        ),
        items: [
          for (final (x, t) in items)
            DropdownMenuItem<String>(value: x, child: Text(t)),
        ],
        onChanged: (x) => setState(() {
          pick[k] = x ?? '';
          if (k == 'grade' || k == 'field') {
            final cls = pick['class_id'] ?? '';
            if (cls.isNotEmpty &&
                !_choices('class_id').any((c) => c.$1 == cls)) {
              pick['class_id'] = '';
            }
          }
        }),
      ),
    );
  }

  Widget _box(String k, String label, bool numeric) =>
      UserProfilePage.picked.contains(k) && pick.containsKey(k)
      ? _drop(k, label)
      : SchoolField(
          UserProfilePage.boxKey(k),
          label,
          f[k]!,
          numeric: numeric,
          lines: k == 'address' ? 2 : 1,
        );

  @override
  Widget build(BuildContext context) => SchoolForm(
    prefix: 'usr',
    title: 'مشخصات کامل — ${u.name}',
    controller: widget.controller,
    submitLabel: 'ذخیرهٔ مشخصات',
    onSubmit: _save,
    fields: [
      for (final (title, list) in sections) ...[
        SchoolFormSection(title),
        for (final (k, label, numeric) in list)
          // a school with no رشته shows the box only when the row has one
          if ((k != 'field' ||
                  widget.controller.showBranch ||
                  (pick['field'] ?? '').isNotEmpty) &&
              // row 204: a field school has no «کلاس» — پایه + رشته place the student
              (k != 'class_id' || !widget.controller.fieldSchool))
            _box(k, label, numeric),
      ],
      if (others.isNotEmpty) ...[
        const SchoolFormSection('سایر اطلاعات'),
        for (final k in others) SchoolField('usr-p-$k', profileLabel(k), f[k]!),
      ],
    ],
  );
}

/// Native `#/students` (W6).
class StudentsScreen extends StatefulWidget {
  const StudentsScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final StudentsController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<StudentsScreen> createState() => _StudentsScreenState();
}

class _StudentsScreenState extends State<StudentsScreen> {
  StudentsController get c => widget.controller;

  Future<void> _open(Widget form) async {
    c.clearForm();
    await Navigator.push<void>(
      context,
      MaterialPageRoute<void>(builder: (_) => form),
    );
  }

  @override
  void initState() {
    super.initState();
    c.load();
  }

  /// Row 172: web `PAGES.students` exactly — pageHead «دانش‌آموزان من» (or «… مدرسه») with
  /// «N نفر»; a tight card holding the search box; a card with a `.list` of `.item`s: name,
  /// class, and the plain badge «معدل X» (or `empty('دانش‌آموزی یافت نشد.')`).
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) => SchoolPage(
      prefix: 'std',
      title: UserDirectory.wholeSchool.contains(c.role)
          ? 'دانش‌آموزان مدرسه'
          : 'دانش‌آموزان من',
      controller: c,
      sync: widget.sync,
      onRetry: widget.onRetry,
      body: const SizedBox.shrink(),
      sub: '${Web.fa(c.total)} نفر',
      subKey: const Key('std-count'),
      children: [
        WebCard.tight(
          child: FieldBox(
            width: kFieldSearch,
            child: TextField(
              key: const Key('std-search'),
              style: TextStyle(fontSize: 15, color: Web.ink),
              decoration: webInput(hint: 'جستجو…'),
              onChanged: c.search,
              onSubmitted: c.search,
            ),
          ),
        ),
        // row 197 F19: the teacher's homework and, with no timetable yet, why the list is empty
        if (c.teacher) HomeworkCard(controller: c),
        if (c.students.isEmpty)
          WebEmpty(
            c.teacher && c.total == 0
                ? 'هنوز کلاسی در برنامهٔ هفتگی شما ثبت نشده است؛ دانش‌آموزان کلاس‌هایتان '
                      'پس از ثبت برنامه توسط مدیر اینجا می‌آیند.'
                : 'دانش‌آموزی یافت نشد.',
            key: const Key('std-empty'),
          )
        else
          WebCard(
            child: WebList(
              children: [
                for (final s in c.students)
                  WebItem(
                    key: Key('std-row-${s.user.id}'),
                    title: s.user.name,
                    sub: s.className,
                    actions: [
                      WebBadge(
                        // row 197 F24: no grade yet ⇒ «—», not «معدل ۰٫۰»
                        s.average == null
                            ? 'معدل —'
                            : 'معدل ${faDigits(s.average!.toStringAsFixed(1))}',
                        key: Key('std-avg-${s.user.id}'),
                      ),
                      // row 223: تحلیل خودکار — نشانِ «نیازمند رسیدگی»
                      if (s.insights?['needs_attention'] == true)
                        WebBadge(
                          '⚠️ نیازمند رسیدگی',
                          key: Key('std-ins-${s.user.id}'),
                          tone: WebTone.red,
                        ),
                      if (c.teacher) ...[
                        WebBtn(
                          'انضباط',
                          key: Key('std-disc-${s.user.id}'),
                          kind: WebBtnKind.ghost,
                          onPressed: c.busy
                              ? null
                              : () => _open(
                                  DisciplineForm(controller: c, student: s),
                                ),
                        ),
                        WebBtn(
                          'ارجاع به مشاور',
                          key: Key('std-cref-${s.user.id}'),
                          kind: WebBtnKind.ghost,
                          onPressed: c.busy
                              ? null
                              : () =>
                                    _open(ReferForm(controller: c, student: s)),
                        ),
                      ],
                    ],
                  ),
              ],
            ),
          ),
      ],
    ),
  );
}

/// Native `#/record` (W6): the student's own record.
class RecordScreen extends StatefulWidget {
  const RecordScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });
  final RecordController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<RecordScreen> createState() => _RecordScreenState();
}

class _RecordScreenState extends State<RecordScreen> {
  RecordController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  /// Row 172: web `PAGES.record` exactly (see [recordBlocks]).
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: c,
    builder: (context, _) {
      final r = c.record;
      final blocks = r == null ? const <Widget>[] : recordBlocks(r);
      return SchoolPage(
        prefix: 'rec',
        title: 'پروندهٔ من',
        controller: c,
        sync: widget.sync,
        onRetry: widget.onRetry,
        body: const SizedBox.shrink(),
        // the blocks carry their own pageHead (web `studentHome` appends the same page)
        bare: r != null,
        children: blocks,
      );
    },
  );
}

/// Web `PAGES.record`: pageHead «پروندهٔ من» / class; the stat cards حضور (green from 90٪,
/// else amber) and نمره; «مشخصات» (the `userDetailRows` table, when there is any); the grades
/// table درس / نمره / وضعیت («—» when none).
///
/// [first]: this is the page's first title row — pulse.js puts the date chip on the first
/// `.topbar` only (on the student home the record follows the «امروز» row: no chip).
List<Widget> recordBlocks(StudentRecord r, {bool first = true}) => [
  WebPageHead(
    title: 'پروندهٔ من',
    sub: r.className,
    subKey: const Key('rec-class'),
    chip: first,
  ),
  WebGrid(
    children: [
      WebStat(
        icon: 'check',
        // row 197 F20: no attendance taken yet ⇒ «—», not «۰٪»
        num: r.hasAttendance ? '${Web.fa(r.presentPercent)}٪' : '—',
        label: 'حضور',
        numKey: const Key('rec-present'),
        numColor: !r.hasAttendance
            ? null
            : r.presentPercent >= 90
            ? Web.green
            : Web.amber,
      ),
      // row 197 F21: the average («—» when there is no numeric grade)
      WebStat(
        icon: 'chart',
        num: r.average == null
            ? '—'
            : Web.fa(r.average!.toStringAsFixed(1).replaceAll('.', '٫')),
        label: 'معدل',
        numKey: const Key('rec-average'),
      ),
      WebStat(
        icon: 'pen',
        num: Web.fa(r.grades.length),
        label: 'نمره',
        numKey: const Key('rec-grade-count'),
      ),
    ],
  ),
  insightsCard(r, keyPrefix: 'rec'),
  if (r.details.isNotEmpty)
    WebCard(
      key: const Key('rec-details'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text('مشخصات', style: Web.b),
          ),
          WebTable(
            head: const ['', ''],
            headless: true,
            fixed: const [0.4, 0.6],
            rows: [
              for (final (label, value) in r.details)
                [
                  Text(
                    label,
                    style: TextStyle(fontSize: 12.5, color: Web.muted),
                  ),
                  Text(Web.fa(value), style: const TextStyle(fontSize: 12.5)),
                ],
            ],
          ),
        ],
      ),
    ),
  WebCard(
    key: const Key('rec-grades'),
    child: WebTable(
      head: const ['درس', 'نمره', 'وضعیت'],
      empty: r.grades.isEmpty
          ? Text('—', style: TextStyle(color: Web.muted))
          : null,
      rows: [
        for (final (i, (subject, score, approved)) in r.grades.indexed)
          [
            Text(subject, key: Key('rec-grade-$i')),
            Text(
              i < r.gradeValues.length
                  ? r.gradeValues[i]
                  : score == null
                  ? '—'
                  : Web.fa(score),
              key: Key('rec-score-$i'),
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: WebBadge(
                approved ? 'تأییدشده' : 'در انتظار',
                key: Key('rec-state-$i'),
                tone: approved ? WebTone.green : WebTone.amber,
              ),
            ),
          ],
      ],
    ),
  ),
  // row 197 F21: «کارنامه» — one line per subject
  WebCard(
    key: const Key('rec-report-card'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text('کارنامه', style: Web.b),
        ),
        WebTable(
          head: const ['عنوان درس', 'میانگین / ارزشیابی'],
          empty: r.reportCard.isEmpty
              ? Text(
                  'هنوز نمره‌ای ثبت نشده.',
                  key: const Key('rec-report-empty'),
                  style: TextStyle(color: Web.muted),
                )
              : null,
          rows: [
            for (final (i, (subject, value)) in r.reportCard.indexed)
              [
                Text(subject, key: Key('rec-rc-subject-$i')),
                Text(
                  value,
                  key: Key('rec-rc-value-$i'),
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ],
          ],
        ),
      ],
    ),
  ),
  // row 197 F21: the student's own discipline notes
  disciplineCard(
    r.discipline,
    key: const Key('rec-discipline'),
    keyPrefix: 'rec-disc',
  ),
];

/// Row 197 F21: «انضباط» — the student's own notes, newest first ([limit] = the home's
/// «آخرین یادداشت‌ها»).
Widget disciplineCard(
  List<DisciplineNote> notes, {
  required Key key,
  required String keyPrefix,
  int? limit,
}) {
  final shown = limit == null ? notes : notes.take(limit).toList();
  return WebCard(
    key: key,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text(
            limit == null ? 'انضباط' : 'آخرین یادداشت‌های انضباطی',
            style: Web.b,
          ),
        ),
        if (shown.isEmpty)
          Text(
            'یادداشتی ثبت نشده.',
            key: Key('$keyPrefix-none'),
            style: Web.small.copyWith(color: Web.muted),
          ),
        for (final (i, n) in shown.indexed)
          Padding(
            key: Key('$keyPrefix-$i'),
            padding: const EdgeInsets.only(top: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                WebBadge(
                  n.kind.labelFa,
                  tone: n.kind == DisciplineKind.positive
                      ? WebTone.green
                      : n.kind == DisciplineKind.negative
                      ? WebTone.red
                      : WebTone.amber,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(n.note, style: Web.small.copyWith(color: Web.ink)),
                      Text(
                        Web.fa(Web.jdate(n.date)),
                        style: Web.small.copyWith(color: Web.muted),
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

/// Row 197 F21: the student's home under «امروز» — what is due and what is coming, not a copy
/// of «پروندهٔ من»: open homework, the upcoming exams and the latest discipline notes.
List<Widget> studentHomeBlocks(StudentRecord r, String today) {
  final hw = r.openHomework(today);
  return [
    WebCard(
      key: const Key('home-homework'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('تکلیف‌ها', style: Web.b),
          ),
          if (hw.isEmpty)
            Text(
              'تکلیف بازی نداری.',
              key: const Key('home-homework-none'),
              style: Web.small.copyWith(color: Web.muted),
            ),
          for (final (i, h) in hw.take(6).indexed)
            Padding(
              key: Key('home-hw-$i'),
              padding: const EdgeInsets.only(top: 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    h.subjectName.isEmpty
                        ? h.title
                        : '${h.subjectName} — ${h.title}',
                    style: Web.b,
                  ),
                  if (h.body.isNotEmpty)
                    Text(h.body, style: Web.small.copyWith(color: Web.ink)),
                  Text(
                    h.due.isEmpty
                        ? 'داده‌شده ${Web.fa(Web.jdate(h.date))}'
                        : 'مهلت: ${Web.fa(Web.jdate(h.due))}',
                    style: Web.small.copyWith(
                      color: h.due == today ? Web.amber : Web.muted,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    ),
    WebCard(
      key: const Key('home-exams'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text('امتحان‌های پیش رو', style: Web.b),
          ),
          if (r.exams.isEmpty)
            Text(
              'امتحانی اعلام نشده.',
              key: const Key('home-exams-none'),
              style: Web.small.copyWith(color: Web.muted),
            ),
          for (final (i, e) in r.exams.take(6).indexed)
            Padding(
              key: Key('home-exam-$i'),
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                children: [
                  SizedBox(
                    width: 84,
                    child: Text(Web.fa(Web.jdate(e.date)), style: Web.b),
                  ),
                  Expanded(
                    child: Text(
                      e.label,
                      style: Web.small.copyWith(color: Web.ink),
                    ),
                  ),
                  if (e.kind == ExamKind.national)
                    WebBadge(e.kind.labelFa, tone: WebTone.red),
                ],
              ),
            ),
        ],
      ),
    ),
    disciplineCard(
      r.discipline,
      key: const Key('home-discipline'),
      keyPrefix: 'home-disc',
      limit: 3,
    ),
  ];
}

/// Row 223 — کارت «تحلیل خودکار تحصیلی»: ضعف درسی موضوعی، روند نزولی، غیبت بالا؛
/// موتور خالص (payesh_sync `analyzeStudent`) روی دادهٔ همین دستگاه — آفلاین کامل؛
/// هیچ توصیه‌ای فراتر از داده نمایش داده نمی‌شود.
Widget insightsCard(
  StudentRecord r, {
  String keyPrefix = 'ins',
  VoidCallback? onMsg,
}) {
  final ins = r.insights;
  final reasons = (ins?['reasons'] as List?)?.cast<Object?>() ?? const [];
  final gradeCount = (ins?['grade_count'] as num?) ?? 0;
  final sessions = (((ins?['attendance'] as Map?)?['sessions']) as num?) ?? 0;
  final noData = ins == null || (gradeCount == 0 && sessions == 0);
  final attention = ins != null && ins['needs_attention'] == true;
  return WebCard(
    key: Key('$keyPrefix-insights'),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text('📈 تحلیل خودکار تحصیلی', style: Web.b),
        ),
        if (noData)
          Text(
            'هنوز نمره یا حضوری ثبت نشده تا تحلیلی انجام شود.',
            key: Key('$keyPrefix-ins-nodata'),
            style: TextStyle(color: Web.muted),
          )
        else if (!attention)
          Text(
            '✓ سیگنالی از ضعف درسی، روند نزولی یا غیبت بالا دیده نمی‌شود.',
            key: Key('$keyPrefix-ins-ok'),
            style: TextStyle(color: Web.green),
          )
        else ...[
          for (var i = 0; i < reasons.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                '• ${reasons[i]}',
                key: Key('$keyPrefix-ins-reason-$i'),
                style: Web.small,
              ),
            ),
          if (onMsg != null) ...[
            const SizedBox(height: 4),
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: WebBtn(
                '💬 هماهنگی با مدرسه',
                key: Key('$keyPrefix-ins-msg'),
                onPressed: onMsg,
              ),
            ),
          ],
        ],
        const SizedBox(height: 6),
        Text(
          'بر پایهٔ نمره‌های تأییدشده و حضورِ ثبت‌شدهٔ همین مدرسه است — هیچ توصیهٔ فراتر از این داده‌ها نیست.',
          style: TextStyle(fontSize: 12, color: Web.muted),
        ),
      ],
    ),
  );
}
