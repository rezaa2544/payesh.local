import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:payesh_sync/payesh_sync.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../pulse/pulse.dart';
import '../pulse/web.dart';
import '../sync_badge.dart';
import 'grades_controller.dart';

/// Tone per review state — the label text is always shown (colour is never the only signal).
PayeshTone gradeTone(GradeState s) => switch (s) {
  GradeState.approved => PayeshTone.success,
  GradeState.pending => PayeshTone.warning,
  GradeState.fresh => PayeshTone.neutral,
};

/// Native grade page (row 74, wave 3): the user's classes, then one sheet per (subject, term)
/// with a score field and the review state («تأییدشده / در انتظار / جدید») per student and a
/// single save. Works offline: saving writes to the device; the badge shows what is queued.
class GradesScreen extends StatefulWidget {
  const GradesScreen({
    super.key,
    required this.controller,
    required this.sync,
    this.onRetry,
  });

  final GradesController controller;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<GradesScreen> createState() => _GradesScreenState();
}

class _GradesScreenState extends State<GradesScreen> {
  GradesController get c => widget.controller;

  @override
  void initState() {
    super.initState();
    c.load();
  }

  Future<bool> _confirmDiscard() async {
    if (c.changes == 0) return true;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('نمره‌های ذخیره نشده'),
        content: const Text(
          'نمره‌های این برگه هنوز ذخیره نشده است. بدون ذخیره ادامه می‌دهید؟',
        ),
        actions: [
          TextButton(
            key: const Key('grd-discard-cancel'),
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('ماندن'),
          ),
          FilledButton(
            key: const Key('grd-discard-confirm'),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('ادامه بدون ذخیره'),
          ),
        ],
      ),
    );
    return ok == true;
  }

  // the three selects of the web card; applied by «نمایش» (web `grade-reload`)
  int? _selClass;
  int? _selSubject;
  GradeTerm? _selTerm;

  Future<void> _show() async {
    final k = c.classes.where((x) => x.id == (_selClass ?? c.open?.id));
    if (k.isEmpty) return;
    final sid = _selSubject ?? c.subject?.id;
    final sub = c.subjects.where((x) => x.id == sid);
    if (!await _confirmDiscard()) return;
    await c.show(k.first, sub.isEmpty ? null : sub.first, _selTerm ?? c.term);
    if (mounted) {
      setState(() {
        _selClass = null;
        _selSubject = null;
        _selTerm = null;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: c,
      builder: (context, _) {
        final inline = PulseInline.of(context);
        final content = WebPageBody(children: _page());
        return Scaffold(
          backgroundColor: inline ? Colors.transparent : Web.bg,
          appBar: inline
              ? null
              : AppBar(
                  leading: IconButton(
                    key: const Key('grd-back'),
                    tooltip: 'بازگشت',
                    icon: backOrCloseIcon(context),
                    onPressed: () async {
                      if (await _confirmDiscard() && context.mounted) {
                        Navigator.maybePop(context);
                      }
                    },
                  ),
                  title: const Text('ثبت نمره'),
                  actions: [
                    Padding(
                      padding: const EdgeInsetsDirectional.only(
                        end: PayeshTokens.space2,
                      ),
                      child: Center(
                        child: SyncBadge(
                          status: widget.sync,
                          onRetry: widget.onRetry,
                        ),
                      ),
                    ),
                  ],
                ),
          body: inline ? content : WebBackdrop(child: content),
        );
      },
    );
  }

  List<Widget> _messages() => [
    if (c.error != null)
      WebBanner(
        kind: WebBannerKind.err,
        text: c.error!,
        textKey: const Key('grd-error'),
      )
    else if (c.notice != null)
      Semantics(
        liveRegion: true,
        child: WebBanner(
          kind: WebBannerKind.ok,
          text: faDigits(c.notice!),
          textKey: const Key('grd-notice'),
        ),
      ),
  ];

  /// Row 172: web `PAGES.grades` (teacher / manager) exactly — no class list: pageHead
  /// «ثبت نمره» / the subject; a tight card with the selects «پایه / رشته», «درس», «نوبت» and
  /// «نمایش»; a card with the bold subject + «نمره از ۲۰» (or «درس کارگاهی — نمرهٔ عملی»),
  /// the table دانش‌آموز / نمره / وضعیت and the block «ثبت نمرات».
  List<Widget> _page() {
    if (c.loading && c.classes.isEmpty) {
      return [
        const WebPageHead(title: 'ثبت نمره'),
        const Center(
          child: Padding(
            padding: EdgeInsets.all(26),
            child: CircularProgressIndicator(key: Key('grd-loading')),
          ),
        ),
      ];
    }
    if (c.classes.isEmpty) {
      return [
        const WebPageHead(title: 'ثبت نمره'),
        ..._messages(),
        if (c.error == null)
          WebEmpty(
            c.field
                ? 'پایه و رشته‌ای به شما تخصیص نیافته است.'
                : 'کلاسی به شما تخصیص نیافته است.',
            key: const Key('grd-no-classes'),
          ),
      ];
    }
    final s = c.subject;
    final open = c.open;
    return [
      WebPageHead(
        title: 'ثبت نمره',
        sub: s?.name ?? 'یک درس را انتخاب کنید',
        subKey: const Key('grd-subject-name'),
      ),
      ..._messages(),
      WebCard.tight(child: _selects()),
      if (open != null)
        WebCard(
          key: const Key('grd-sheet'),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    Expanded(child: Text(s?.name ?? '', style: Web.b)),
                    Flexible(
                      child: Text(
                        switch (c.scheme) {
                          GradeScheme.modular => 'ارزشیابی پودمانی — شایستگی (۱ تا ۳) × ۵ + مستمر (۰ تا ۵)، قبولی هر پودمان ۱۲',
                          GradeScheme.descriptive =>
                            'ارزشیابی کیفی‌ـ‌توصیفی (ابتدایی)',
                          GradeScheme.numeric =>
                            s?.workshop ?? false
                                ? 'درس کارگاهی — نمرهٔ عملی'
                                : 'نمره از ۲۰',
                        },
                        key: const Key('grd-scale'),
                        style: Web.small,
                        textAlign: TextAlign.end,
                      ),
                    ),
                  ],
                ),
              ),
              // Row 197 Q13 (F40/F39): national exam (manager) and the retake roster
              if (c.scheme == GradeScheme.numeric)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    'غیبت غیرموجه در امتحان: «غ» (نمرهٔ صفر) · غیبت موجه: «م»',
                    key: const Key('grd-absent-hint'),
                    style: Web.small.copyWith(color: Web.muted),
                  ),
                ),
              if (c.canMarkNational)
                CheckboxListTile(
                  key: const Key('grd-national'),
                  value: c.nationalShown,
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  onChanged: c.busy ? null : (v) => c.setNational(v ?? false),
                  title: Text(
                    'نمرهٔ امتحان نهایی کشوری است (از کارنامهٔ رسمی؛ فقط مدیر)',
                    style: Web.small,
                  ),
                ),
              if (c.term == GradeTerm.retake && c.scheme == GradeScheme.numeric)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    'فقط دانش‌آموزانی که نمرهٔ پایانی این درس را زیر ۱۰ گرفته‌اند (تجدیدی) — نمرهٔ شهریور جای پایانی را می‌گیرد.',
                    key: const Key('grd-retake-hint'),
                    style: Web.small,
                  ),
                ),
              if (s == null)
                Text(
                  'درسی تعریف نشده است',
                  key: Key('grd-no-subjects'),
                  style: Web.small,
                )
              else if (c.sheet.isEmpty)
                Text(
                  c.term == GradeTerm.retake
                      ? 'در این درس دانش‌آموز تجدیدی نیست.'
                      : c.field
                      ? 'دانش‌آموزی در این پایه و رشته نیست.'
                      : 'دانش‌آموزی در این کلاس نیست.',
                  key: const Key('grd-empty'),
                  style: Web.small,
                )
              else ...[
                if (c.scheme == GradeScheme.modular)
                  _modularTable()
                else
                  WebTable(
                    head: [
                      'دانش‌آموز',
                      c.scheme == GradeScheme.descriptive ? 'ارزشیابی' : 'نمره',
                      'وضعیت',
                    ],
                    widths: {
                      1: c.scheme == GradeScheme.descriptive ? 190 : 110,
                      2: 90,
                    },
                    rows: [
                      for (final e in c.sheet)
                        [
                          Text(
                            e.name,
                            key: Key('grd-row-${e.studentId}'),
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          if (c.scheme == GradeScheme.descriptive)
                            _levelField(e)
                          else
                            _GradeField(
                              key: ValueKey('grd-field-${e.studentId}'),
                              c: c,
                              e: e,
                            ),
                          Align(
                            alignment: AlignmentDirectional.centerStart,
                            child: WebBadge(
                              e.national ? 'نهایی کشوری' : e.state.labelFa,
                              key: Key('grd-state-${e.studentId}'),
                              tone: e.national
                                  ? WebTone.purple
                                  : switch (e.state) {
                                      GradeState.approved => WebTone.green,
                                      GradeState.pending => WebTone.amber,
                                      GradeState.fresh => WebTone.none,
                                    },
                            ),
                          ),
                        ],
                    ],
                  ),
                const SizedBox(height: 12),
                WebBtn(
                  c.scheme == GradeScheme.descriptive
                      ? 'ثبت ارزشیابی'
                      : 'ثبت نمرات',
                  key: const Key('grd-save'),
                  kind: WebBtnKind.primary,
                  size: WebBtnSize.normal,
                  block: true,
                  onPressed: c.busy ? null : c.save,
                ),
              ],
            ],
          ),
        ),
    ];
  }

  Widget _stateBadge(GradeEntry e) => Align(
    alignment: AlignmentDirectional.centerStart,
    child: WebBadge(
      e.state.labelFa,
      key: Key('grd-state-${e.studentId}'),
      tone: switch (e.state) {
        GradeState.approved => WebTone.green,
        GradeState.pending => WebTone.amber,
        GradeState.fresh => WebTone.none,
      },
    ),
  );

  /// A small dropdown of the sheet (competency / level); the stored value re-keys it so a
  /// save or a pull shows the new value.
  Widget _pick(
    Key key,
    String stored,
    String value,
    List<(String, String)> items,
    String label,
    ValueChanged<String> onChanged,
    double width,
  ) => KeyedSubtree(
    key: ValueKey('$key|$stored'),
    child: Semantics(
      label: label,
      child: FieldBox(
        width: width,
        child: DropdownButtonFormField<String>(
          key: key,
          initialValue: items.any((i) => i.$1 == value) ? value : null,
          isExpanded: true,
          isDense: true,
          hint: const Text('—'),
          decoration: webInput(),
          items: [
            for (final (v, l) in items)
              DropdownMenuItem(value: v, child: Text(l)),
          ],
          onChanged: c.busy ? null : (v) => onChanged(v ?? ''),
        ),
      ),
    ),
  );

  /// Row 197 Q09: «خیلی خوب / خوب / قابل قبول / نیاز به تلاش بیشتر».
  Widget _levelField(GradeEntry e) => _pick(
    Key('grd-l-${e.studentId}'),
    e.level ?? '',
    c.valueOf(e),
    [for (final l in descriptiveLevels) (l, l)],
    'ارزشیابی توصیفی',
    (v) => c.edit(e.studentId, v),
    180,
  );

  /// Row 197 Q08: one module of a competency subject — شایستگی, مستمر, the module score and
  /// the course result over the five modules.
  Widget _modularTable() => WebTable(
    key: const Key('grd-modular'),
    minWidth: 640,
    head: const [
      'دانش‌آموز',
      'شایستگی',
      'مستمر (۰–۵)',
      'نمرهٔ پودمان',
      'نتیجهٔ درس',
      'وضعیت',
    ],
    widths: const {1: 170, 2: 90, 3: 80, 5: 90},
    rows: [
      for (final e in c.sheet)
        [
          Text(
            e.name,
            key: Key('grd-row-${e.studentId}'),
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
          _pick(
            Key('grd-c-${e.studentId}'),
            e.competency == null ? '' : '${e.competency}',
            c.valueOf(e),
            [
              for (final MapEntry(:key, :value) in competencyLevels.entries)
                ('$key', '${faDigits('$key')} — $value'),
            ],
            'شایستگی',
            (v) => c.edit(e.studentId, v),
            160,
          ),
          _GradeField(
            key: ValueKey('grd-m-field-${e.studentId}'),
            c: c,
            e: e,
            continuous: true,
          ),
          Text(
            _moduleScore(e),
            key: Key('grd-ms-${e.studentId}'),
            style: Web.small,
          ),
          Builder(
            builder: (_) {
              final r = c.modules[e.studentId];
              return Text(
                r?.labelFa ?? '—',
                key: Key('grd-result-${e.studentId}'),
                style: Web.small.copyWith(
                  color: r == null
                      ? Web.muted
                      : r.passed
                      ? Colors.green.shade800
                      : r.failed.isNotEmpty
                      ? Colors.red.shade800
                      : Web.muted,
                  fontWeight: FontWeight.w600,
                ),
              );
            },
          ),
          _stateBadge(e),
        ],
    ],
  );

  /// The module score from the fields as typed (live), «—» while incomplete.
  String _moduleScore(GradeEntry e) {
    try {
      final cs = c.valueOf(e).trim();
      final ms = c.contOf(e).trim();
      if (cs.isEmpty || ms.isEmpty) return '—';
      final v = moduleScore(
        GradeBook.parseCompetency(cs),
        GradeBook.parseContinuous(ms),
      );
      return '${faDigits('$v').replaceAll('.', '٫')}${v < modulePass ? ' (زیر ۱۲)' : ''}';
    } on GradeFailure {
      return '—';
    }
  }

  /// `<div class="row">` of three `label.field.grow` selects + «نمایش» at the bottom.
  Widget _selects() {
    Widget select<T>(
      String key,
      String label,
      T? value,
      List<(T, String)> items,
      ValueChanged<T?> onChanged,
    ) => _SelSlot(
      child: WebField(
        label: label,
        bottom: 0,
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
            onChanged: c.busy ? null : onChanged,
          ),
        ),
      ),
    );
    // Row 197 (Q13 / F17): on a phone the three selects + «نمایش» shared one row (~80px each)
    // and cut «ریاضی» to «ریا», «نوبت اول» to «نو» — below 560px they stack, full width.
    return LayoutBuilder(
      builder: (context, box) {
        final narrow = box.maxWidth < 560;
        final kids = _selectKids(select);
        if (!narrow) {
          return Row(
            key: const Key('grd-selects'),
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (final (i, k) in kids.indexed) ...[
                if (i > 0) const SizedBox(width: 9.6),
                k is _SelSlot ? Expanded(child: k.child) : k,
              ],
            ],
          );
        }
        return Column(
          key: const Key('grd-selects-narrow'),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (i, k) in kids.indexed) ...[
              if (i > 0) const SizedBox(height: 8),
              k is _SelSlot ? k.child : k,
            ],
          ],
        );
      },
    );
  }

  List<Widget> _selectKids(
    Widget Function<T>(
      String key,
      String label,
      T? value,
      List<(T, String)> items,
      ValueChanged<T?> onChanged,
    )
    select,
  ) {
    return [
      select<int>(
        'grd-class',
        c.field ? 'پایه / رشته' : 'کلاس',
        _selClass ?? c.open?.id,
        [for (final k in c.classes) (k.id, k.name)],
        (v) => setState(() => _selClass = v),
      ),
      select<int>('grd-subject', 'درس', _selSubject ?? c.subject?.id, [
        for (final x in c.subjects) (x.id, x.name),
      ], (v) => setState(() => _selSubject = v)),
      _SelSlot(
        child: Builder(
          builder: (_) {
            // row 197 Q08: a competency subject is assessed per «پودمان ۱ تا ۵»
            final sid = _selSubject ?? c.subject?.id;
            final sub = c.subjects.where((x) => x.id == sid);
            final scheme = sub.isEmpty ? GradeScheme.numeric : sub.first.scheme;
            final terms = GradeTerm.of(scheme);
            final pick = _selTerm ?? c.term;
            return (select<GradeTerm>(
              'grd-term',
              scheme == GradeScheme.modular ? 'پودمان' : 'نوبت',
              terms.contains(pick) ? pick : terms.first,
              [for (final t in terms) (t, t.wire)],
              (v) => setState(() => _selTerm = v),
            ) as _SelSlot).child;
          },
        ),
      ),
      WebBtn(
        'نمایش',
        key: const Key('grd-show'),
        onPressed: c.busy ? null : _show,
      ),
    ];
  }
}

/// Row 197 F17: a select that is `Expanded` in the wide row and full width when stacked.
class _SelSlot extends StatelessWidget {
  const _SelSlot({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => child;
}

/// `<input class="input ltr" style="padding:.3rem" inputmode="decimal" placeholder="—">`.
class _GradeField extends StatefulWidget {
  const _GradeField({
    super.key,
    required this.c,
    required this.e,
    this.continuous = false,
  });

  final GradesController c;
  final GradeEntry e;

  /// Row 197 Q08: the «مستمر» field of a module instead of the score.
  final bool continuous;

  String get value => continuous ? c.contOf(e) : c.valueOf(e);
  bool get drafted =>
      (continuous ? c.draftCont : c.draft).containsKey(e.studentId);

  @override
  State<_GradeField> createState() => _GradeFieldState();
}

class _GradeFieldState extends State<_GradeField> {
  late final TextEditingController text = TextEditingController(
    text: widget.value,
  );

  @override
  void didUpdateWidget(_GradeField old) {
    super.didUpdateWidget(old);
    final v = widget.value;
    // after a save / pull / sheet change the stored value replaces the field text
    if (!widget.drafted && text.text != v) {
      text.text = v;
    }
  }

  @override
  void dispose() {
    text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final e = widget.e;
    final bad = widget.c.invalid == e.studentId;
    final d = webInput(error: bad ? '' : null);
    // the web input has no visible label; screen readers hear «نمره» (+ «نامعتبر»)
    final name = widget.continuous ? 'نمرهٔ مستمر' : 'نمره';
    return Semantics(
      label: bad ? '$name، نامعتبر' : name,
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: FieldBox(
          width: kFieldTiny,
          child: TextField(
            key: Key(
              widget.continuous ? 'grd-m-${e.studentId}' : 'grd-${e.studentId}',
            ),
            controller: text,
            // Row 197 Q13 (F40): a national score is the manager's alone
            enabled:
                !widget.c.busy && !(e.national && !widget.c.canEditNational),
            keyboardType: TextInputType.text,
            style: TextStyle(fontSize: 15, color: Web.ink),
            decoration: d.copyWith(
              hintText: '—',
              errorText: null,
              // padding .3rem inside the 44px `.input` min-height
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 4.8,
                vertical: 11.5,
              ),
            ),
            onChanged: (v) => widget.continuous
                ? widget.c.editCont(e.studentId, v)
                : widget.c.edit(e.studentId, v),
          ),
        ),
      ),
    );
  }
}

/// Entry on the signed-in home: shown only when the build ships the grades wave, the user may
/// enter grades and the device knows who the user is. Otherwise a short line says where grades
/// live (the old web client) — never a dead button.
class GradesEntry extends StatelessWidget {
  const GradesEntry({
    super.key,
    required this.enabled,
    required this.role,
    required this.uid,
    required this.open,
  });

  final bool enabled;
  final String? role;
  final int? uid;
  final VoidCallback open;

  @override
  Widget build(BuildContext context) {
    if (role == null || !GradeBook.writers.contains(role)) {
      return const SizedBox.shrink(key: Key('grd-entry-none'));
    }
    if (!enabled) {
      return const Text(
        'ثبت نمره فعلاً در نسخهٔ وب انجام می‌شود.',
        key: Key('grd-entry-legacy'),
      );
    }
    if (uid == null) {
      return const Text(
        'برای ثبت نمره یک بار به اینترنت وصل شوید.',
        key: Key('grd-entry-wait'),
      );
    }
    return PayeshTile(
      key: const Key('grd-entry'),
      onTap: open,
      icon: Icons.edit_note,
      label: 'ثبت نمره',
      tone: PayeshTone.success,
    );
  }

  /// Row 165: true when this entry is a home tile (else a short note or nothing).
  bool get isTile =>
      role != null &&
      GradeBook.writers.contains(role) &&
      enabled &&
      uid != null;
}

/// Route that owns the page controller for one visit.
class GradesRoute extends StatefulWidget {
  const GradesRoute({
    super.key,
    required this.source,
    required this.role,
    required this.uid,
    required this.sync,
    this.onRetry,
  });

  final GradeSource source;
  final String role;
  final int uid;
  final ValueListenable<SyncStatus> sync;
  final VoidCallback? onRetry;

  @override
  State<GradesRoute> createState() => _GradesRouteState();
}

class _GradesRouteState extends State<GradesRoute> {
  late final GradesController controller = GradesController(
    source: widget.source,
    role: widget.role,
    uid: widget.uid,
  );

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => GradesScreen(
    controller: controller,
    sync: widget.sync,
    onRetry: widget.onRetry,
  );
}
