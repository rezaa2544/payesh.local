// «حالت معماری» در «زیرساخت» و «بار لحظه‌ای» در داشبورد (ردیف ۱۵۳).
//
//   • سه حالت قابل تعویض: فقط دیتابیس · دیتابیس + سیستم‌های پنل مالک (کمکی) · سرور بیرونی.
//     تغییر در سیاست زیرساخت دیتابیس ثبت می‌شود و همهٔ پنل‌ها و سرورهای مدرسه حداکثر ۶۰ ثانیه
//     بعد پیروی می‌کنند. بدون اینترنت روی همین دستگاه می‌ماند و با وصل شدن ثبت می‌شود.
//   • زنجیرهٔ زندهٔ مسیر بار: کدام زیرساخت اصلی است و کدام‌ها الان به کمک آمده‌اند و چرا.
//   • بار لحظه‌ای واقعی همین دستگاه: درخواست در دقیقه، p95 و میانگین زمان پاسخ، نرخ خطا.

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../net/direct_route.dart';
import 'infra_policy.dart';
import 'load_route.dart';

String _ms(int v) => '${faNumber(v)} میلی‌ثانیه';
String _pct(double v) => '${faNumber((v * 100).round())}٪';

/// زنجیرهٔ مسیر بار: اصلی ← کمکی‌ها؛ فعال‌ها رنگی.
class RouteChainView extends StatelessWidget {
  const RouteChainView({super.key, required this.state});
  final RouteState state;

  @override
  Widget build(BuildContext context) {
    final tk = context.tokens;
    final active = state.active;
    final children = <Widget>[];
    for (var i = 0; i < state.chain.length; i++) {
      final tier = state.chain[i];
      if (i > 0) {
        children.add(Icon(Icons.chevron_left, size: 18, color: tk.muted));
      }
      final on = active.contains(tier);
      children.add(
        StatusBadge(
          '${routeTierTitles[tier] ?? tier}${i == 0 ? ' (اصلی)' : ''}'
          '${on ? '' : ' · آماده'}',
          key: Key('route-tier-$tier'),
          tone: !on
              ? PayeshTone.neutral
              : i == 0
              ? PayeshTone.success
              : PayeshTone.warning,
          icon: on ? Icons.bolt : Icons.pause_circle_outline,
        ),
      );
    }
    return Wrap(
      key: const Key('route-chain'),
      spacing: 6,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: children,
    );
  }
}

/// کارت «مسیر دیتابیس» (کنار «بار لحظه‌ای»): هر سه مسیر ممکن، وضعیت هرکدام و
/// علت قطع/کنار بودن هر مسیر — نه فقط زنجیرهٔ فعلی.
class RouteStatusCard extends StatelessWidget {
  const RouteStatusCard({super.key, required this.router});
  final LoadRouter router;

  ({String label, PayeshTone tone, String why}) _status(String tier) {
    final st = router.state;
    final inChain = st.chain.contains(tier);
    final idx = st.chain.indexOf(tier);
    final isActive = inChain && idx <= st.level;
    final stats = switch (tier) {
      RouteTiers.db => router.db,
      RouteTiers.external => router.external,
      _ => null,
    };
    if (tier == RouteTiers.external && router.external == null) {
      return (
        label: 'تنظیم نشده',
        tone: PayeshTone.neutral,
        why: router.policy().mode == ArchModes.external
            ? 'حالت معماری روی «سرور مرکزی» است ولی نشانی سرور مرکزی ثبت نشده یا پاسخش هنوز نرسیده؛ مسیر از دیتابیس می‌رود.'
            : 'در حالت معماری فعلی سرور مرکزی در زنجیره نیست؛ فقط وقتی حالت روی «سرور مرکزی» باشد وارد مسیر می‌شود.',
      );
    }
    if (tier == RouteTiers.external && router.external?.ok == false) {
      return (
        label: 'قطع',
        tone: PayeshTone.danger,
        why:
            'سرور مرکزی در آخرین بررسی پاسخ نداد؛ مسیر به پلهٔ بعد (دیتابیس) رفته است. ${routeReasonFa(st.reason)}',
      );
    }
    if (!inChain) {
      return (
        label: 'خارج از زنجیره',
        tone: PayeshTone.neutral,
        why: tier == RouteTiers.helpers
            ? 'حالت معماری روی «فقط دیتابیس» است؛ سیستم‌های کمکی در این حالت هیچ پردازشی نمی‌گیرند.'
            : 'در حالت معماری فعلی این مسیر در زنجیره نیست.',
      );
    }
    if (tier == RouteTiers.helpers && (router.helpers ?? 1) == 0 && !isActive) {
      return (
        label: 'کمکی روشن نیست',
        tone: PayeshTone.warning,
        why: 'الان هیچ سیستم کمکی روشنی نیست؛ اگر دیتابیس زیر بار برود کمکی برای آمدن ندارد. از کارت «پردازش کمکی» همین سیستم را روشن کنید یا سیستم کمکی دیگری را باز کنید.',
      );
    }
    if (stats != null && tierStressed(stats, router.thresholds)) {
      return (
        label: 'زیر بار',
        tone: PayeshTone.warning,
        why:
            'زمان پاسخ یا نرخ خطای این مسیر از حد گذشته است. ${routeReasonFa(st.reason)}',
      );
    }
    if (isActive && idx == 0) {
      return (
        label: 'مسیر اصلی',
        tone: PayeshTone.success,
        why: tier == RouteTiers.helpers
            ? 'الان مسیر اصلی است و پردازش‌ها روی سیستم‌های کمکی می‌رود.'
            : 'الان همهٔ پردازش‌ها از این مسیر می‌رود و مشکلی دیده نمی‌شود.',
      );
    }
    if (isActive) {
      return (
        label: 'در حال کمک',
        tone: PayeshTone.warning,
        why:
            'مسیر اصلی زیر بار رفت و این مسیر به کمک آمده است. ${routeReasonFa(st.reason)}',
      );
    }
    return (
      label: 'آماده',
      tone: PayeshTone.neutral,
      why: 'در زنجیره هست ولی فعلاً لازم نشده؛ اگر مسیر اصلی زیر بار برود خودکار به کمک می‌آید.',
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: router,
    builder: (context, _) {
      final tk = context.tokens;
      final t = Theme.of(context).textTheme;
      final st = router.state;
      // اول مسیرهای زنجیرهٔ فعلی به همان ترتیب، بعد بقیهٔ مسیرها.
      final tiers = [
        ...st.chain,
        for (final tier in const [
          RouteTiers.external,
          RouteTiers.db,
          RouteTiers.helpers,
        ])
          if (!st.chain.contains(tier)) tier,
      ];
      return Card(
        key: const Key('route-status-card'),
        child: Padding(
          padding: const EdgeInsets.all(PayeshTokens.space4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Icon(Icons.route_outlined, color: tk.primary),
                  const SizedBox(width: 6),
                  Expanded(child: Text('مسیر دیتابیس', style: t.titleMedium)),
                  StatusBadge(
                    archModeTitles[router.policy().mode] ?? '',
                    key: const Key('route-status-mode'),
                    tone: PayeshTone.info,
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                routeReasonFa(st.reason),
                key: const Key('route-status-reason'),
                style: t.bodySmall?.copyWith(color: tk.muted),
              ),
              for (final tier in tiers) ...[
                const SizedBox(height: 10),
                Builder(
                  builder: (context) {
                    final s = _status(tier);
                    final stats = switch (tier) {
                      RouteTiers.db => router.db,
                      RouteTiers.external => router.external,
                      _ => null,
                    };
                    return Container(
                      key: Key('route-status-$tier'),
                      padding: const EdgeInsets.all(PayeshTokens.space3),
                      decoration: BoxDecoration(
                        border: Border.all(color: tk.line),
                        borderRadius: BorderRadius.circular(
                          PayeshTokens.radiusSmall,
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  routeTierTitles[tier] ?? tier,
                                  style: t.bodyMedium?.copyWith(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              StatusBadge(s.label, tone: s.tone),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            s.why,
                            style: t.bodySmall?.copyWith(color: tk.muted),
                          ),
                          if (stats != null && stats.n > 0)
                            Text(
                              'p95: ${_ms(stats.p95)} · میانگین: ${_ms(stats.avg)} · خطا: ${_pct(stats.err)}',
                              style: t.bodySmall?.copyWith(color: tk.muted),
                            ),
                          if (tier == RouteTiers.helpers &&
                              router.helpers != null)
                            Text(
                              '${faNumber(router.helpers!)} سیستم کمکی روشن',
                              style: t.bodySmall?.copyWith(color: tk.muted),
                            ),
                        ],
                      ),
                    );
                  },
                ),
              ],
            ],
          ),
        ),
      );
    },
  );
}

/// کارت «حالت معماری» بالای صفحهٔ «زیرساخت».
class ArchCard extends StatefulWidget {
  const ArchCard({
    super.key,
    required this.policy,
    required this.router,
    this.margin = EdgeInsets.zero,
  });

  final InfraPolicyStore policy;
  final LoadRouter router;
  final EdgeInsetsGeometry margin;

  @override
  State<ArchCard> createState() => _ArchCardState();
}

class _ArchCardState extends State<ArchCard> {
  @override
  void initState() {
    super.initState();
    widget.policy.addListener(_redraw);
    widget.router.addListener(_redraw);
  }

  @override
  void dispose() {
    widget.policy.removeListener(_redraw);
    widget.router.removeListener(_redraw);
    super.dispose();
  }

  void _redraw() {
    if (mounted) setState(() {});
  }

  Future<void> _setMode(String m) async {
    await widget.policy.setMode(m);
    unawaited(widget.router.tick());
  }

  Widget _modeTile(String m, String detail, IconData icon) {
    final tk = context.tokens;
    final sel = widget.policy.value.mode == m;
    final can = widget.policy.configured;
    return ListTile(
      key: Key('arch-mode-$m'),
      contentPadding: EdgeInsets.zero,
      selected: sel,
      enabled: can,
      leading: Icon(
        sel ? Icons.radio_button_checked : Icons.radio_button_unchecked,
        color: sel ? tk.primary : tk.muted,
      ),
      title: Row(
        children: [
          Icon(icon, size: 18, color: sel ? tk.primary : tk.muted),
          const SizedBox(width: 6),
          Flexible(child: Text(archModeTitles[m]!)),
        ],
      ),
      subtitle: Text(detail),
      onTap: can && !sel ? () => unawaited(_setMode(m)) : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    final tk = context.tokens;
    final p = widget.policy;
    final r = widget.router;
    final st = r.state;
    final db = r.db;
    final ext = r.external;
    final note = p.pending
        ? 'تغییر روی همین دستگاه ذخیره شد؛ با وصل شدن دیتابیس برای همه ثبت می‌شود.'
        : !p.configured
        ? 'برای تغییر حالت، اول دیتابیس را در «تعریف دیتابیس» (ستون چپ) وصل کنید.'
        : null;
    return Card(
      key: const Key('arch-card'),
      margin: widget.margin,
      child: Padding(
        padding: const EdgeInsets.all(PayeshTokens.space4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'مدل پردازش (حالت معماری)',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 4),
            Text(
              'برای کل پروژه (پنل مالک، سرورهای مدرسه و برنامه‌های کاربران). '
              'جابه‌جایی بین پله‌ها خودکار و بر اساس زمان پاسخ و نرخ خطاست.',
              style: TextStyle(color: tk.muted),
            ),
            _modeTile(
              ArchModes.db,
              'همه‌چیز مستقیم با دیتابیس؛ سیستم‌های پنل مالک هیچ پردازشی نمی‌گیرند.',
              Icons.storage_outlined,
            ),
            _modeTile(
              ArchModes.helpers,
              'دیتابیس اصلی است. سیستم‌های پنل مالک (هر کدام با کلید خودش در «زیرساخت‌ها») '
              'فقط وقتی دیتابیس کند شود یا خطا بدهد به کمک می‌آیند.',
              Icons.hub_outlined,
            ),
            _modeTile(
              ArchModes.external,
              'سرور مرکزی اصلی است ← زیر بار: دیتابیس هم ← باز زیر بار: سیستم‌های کمکی. '
              'وقتی بار عادی شد به سرور مرکزی برمی‌گردد. بدون سرور مرکزیِ در دسترس، همان حالت دوم.',
              Icons.cloud_outlined,
            ),
            // ردیف ۱۶۴: نشانی سرور بیرونی/مرکزی فقط در «تعریف سرور» (ستون چپ همین صفحه)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                p.value.external.isEmpty
                    ? 'سرور مرکزی هنوز تعریف نشده (ستون چپ: «تعریف سرور»).'
                    : 'سرور مرکزی: ${p.value.external}',
                key: const Key('arch-external-line'),
                textDirection: TextDirection.rtl,
                style: TextStyle(color: tk.muted),
              ),
            ),
            const Divider(height: 24),
            Text('مسیر فعلی', style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 6),
            RouteChainView(state: st),
            const SizedBox(height: 6),
            Text(
              routeReasonFa(st.reason),
              key: const Key('arch-route-reason'),
              style: TextStyle(color: tk.muted),
            ),
            const SizedBox(height: 6),
            Text(
              'دیتابیس: p95 ${_ms(db.p95)} · میانگین ${_ms(db.avg)} · '
              '${faNumber(db.perMin)} درخواست در دقیقه · خطا ${_pct(db.err)}',
              key: const Key('arch-db-stats'),
            ),
            if (ext != null)
              Text(
                'سرور مرکزی: ${ext.ok ? 'در دسترس' : 'در دسترس نیست'} · '
                'p95 ${_ms(ext.p95)}',
                key: const Key('arch-ext-stats'),
                style: TextStyle(color: ext.ok ? null : tk.danger),
              ),
            const SizedBox(height: 6),
            Text(
              'بالا رفتن پله (پیش از زرد شدن عددها): p95 بیش از '
              '${_ms(ownerRouteThresholds.hiMs)} یا خطای بیش از '
              '${_pct(ownerRouteThresholds.errHi)} (فوری). برگشت: یک دقیقه پیوسته زیر '
              '${_ms(ownerRouteThresholds.loMs)} و خطای کمتر از '
              '${_pct(ownerRouteThresholds.errLo)} (بدون نوسان). رنگ عددها: سبز تا '
              '${_ms(routeThresholds.loMs)}، زرد تا ${_ms(routeThresholds.hiMs)}.',
              key: const Key('arch-thresholds'),
              style: Theme.of(context).textTheme.bodySmall
                  ?.copyWith(color: tk.muted),
            ),
            if (note != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  note,
                  key: const Key('arch-note'),
                  style: TextStyle(color: tk.warning),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// کارت «بار لحظه‌ای» داشبورد. [embedded] ⇒ بدون کارت جدا، برای نشستن داخل کادر
/// «نبض پلتفرم» (ردیف ۱۵۶).
class LoadCard extends StatelessWidget {
  const LoadCard({super.key, required this.router, this.embedded = false});
  final LoadRouter router;
  final bool embedded;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: router,
    builder: (context, _) {
      final tk = context.tokens;
      final db = router.db;
      final st = router.state;
      final t = Theme.of(context).textTheme;
      Widget metric(String key, String label, String value, PayeshTone tone) {
        final (fg, bg) = tk.tone(tone);
        return Container(
          key: Key('load-$key'),
          width: 150,
          padding: const EdgeInsets.all(PayeshTokens.space3),
          decoration: BoxDecoration(
            color: embedded
                ? Color.alphaBlend(bg.withValues(alpha: 0.7), tk.card)
                : bg,
            borderRadius: BorderRadius.circular(PayeshTokens.radiusSmall),
            border: embedded ? Border.all(color: tk.line) : null,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: t.bodySmall?.copyWith(color: tk.muted)),
              Text(
                value,
                style: t.titleMedium?.copyWith(
                  color: fg,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        );
      }

      PayeshTone msTone(int v) => v > routeThresholds.hiMs
          ? PayeshTone.danger
          : v > routeThresholds.loMs
          ? PayeshTone.warning
          : PayeshTone.success;
      final body = Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.speed, color: tk.primary),
              const SizedBox(width: 6),
              Expanded(child: Text('بار لحظه‌ای', style: t.titleMedium)),
              StatusBadge(
                archModeTitles[router.policy().mode] ?? '',
                key: const Key('load-mode'),
                tone: PayeshTone.info,
              ),
            ],
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              metric(
                'rpm',
                'درخواست در دقیقه',
                faNumber(db.perMin),
                PayeshTone.info,
              ),
              metric('p95', 'زمان پاسخ p95', _ms(db.p95), msTone(db.p95)),
              metric('avg', 'میانگین پاسخ', _ms(db.avg), msTone(db.avg)),
              metric(
                'err',
                'نرخ خطا',
                _pct(db.err),
                db.err > routeThresholds.errHi
                    ? PayeshTone.danger
                    : db.err > 0
                    ? PayeshTone.warning
                    : PayeshTone.success,
              ),
            ],
          ),
          const SizedBox(height: 10),
          RouteChainView(state: st),
          const SizedBox(height: 4),
          Text(
            routeReasonFa(st.reason),
            key: const Key('load-reason'),
            style: t.bodySmall?.copyWith(color: tk.muted),
          ),
          // ردیف ۱۹۱: دیتابیس داخلی با VPN روشن مستقیم از کارت شبکه می‌رود (یا نه)
          if (DirectRoute.instance.mode != DirectMode.normal)
            Text(
              DirectRoute.instance.statusFa,
              key: const Key('load-direct'),
              style: t.bodySmall?.copyWith(
                color: DirectRoute.instance.mode == DirectMode.direct
                    ? tk.success
                    : tk.warning,
              ),
            ),
        ],
      );
      if (embedded) {
        return KeyedSubtree(key: const Key('load-card'), child: body);
      }
      return Card(
        key: const Key('load-card'),
        child: Padding(
          padding: const EdgeInsets.all(PayeshTokens.space4),
          child: body,
        ),
      );
    },
  );
}
