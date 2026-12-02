import 'dart:async';

import 'package:flutter/material.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_ui/payesh_ui.dart';

/// گزارش ناوگان مستقل از وضعیت خلاصهٔ داشبورد است؛ دادهٔ مانده، سالم نیست.
class FleetDashboardCard extends StatefulWidget {
  const FleetDashboardCard({
    super.key,
    required this.api,
    this.openHealth,
    this.now,
    this.interval = const Duration(seconds: 30),
    this.timeout = const Duration(seconds: 10),
  });

  final OwnerApi api;
  final VoidCallback? openHealth;
  final DateTime Function()? now;
  final Duration interval;
  final Duration timeout;

  @override
  State<FleetDashboardCard> createState() => _FleetDashboardCardState();
}

class _FleetDashboardCardState extends State<FleetDashboardCard> {
  Timer? _timer;
  Timer? _expiryTimer;
  bool _busy = false;
  ApiResult? _report;

  @override
  void initState() {
    super.initState();
    unawaited(_refresh());
    _timer = Timer.periodic(widget.interval, (_) => unawaited(_refresh()));
  }

  @override
  void didUpdateWidget(FleetDashboardCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.interval != widget.interval) {
      _timer?.cancel();
      _timer = Timer.periodic(widget.interval, (_) => unawaited(_refresh()));
    }
    if (oldWidget.api != widget.api) {
      _expiryTimer?.cancel();
      _report = null;
      unawaited(_refresh());
    } else if (oldWidget.now != widget.now) {
      _scheduleExpiry();
    }
  }

  Future<void> _refresh() async {
    if (_busy || !mounted) return;
    _busy = true;
    final api = widget.api;
    ApiResult result;
    try {
      result = await api.fleetReport().timeout(
        widget.timeout,
        onTimeout: () => const ApiResult(ok: false, status: 0, kind: 'network'),
      );
    } catch (_) {
      result = const ApiResult(ok: false, status: 0, kind: 'network');
    } finally {
      _busy = false;
    }
    if (!mounted) return;
    if (api != widget.api) {
      unawaited(_refresh());
      return;
    }
    setState(() => _report = result);
    _scheduleExpiry();
  }

  void _scheduleExpiry() {
    _expiryTimer?.cancel();
    final body = _report?.body;
    final timestamp = body?['generated_at'];
    final staleMs = body?['stale_ms'];
    if (timestamp is! num || !timestamp.isFinite) return;
    final maxAge = staleMs is num && staleMs.isFinite && staleMs > 0
        ? staleMs
        : 900000;
    final now = (widget.now?.call() ?? DateTime.now()).millisecondsSinceEpoch;
    final age = now - timestamp;
    if (age < -60000 || age > maxAge) return;
    final delay = (maxAge - age).ceil().clamp(0, 2147483646) + 1;
    _expiryTimer = Timer(Duration(milliseconds: delay), () {
      if (!mounted) return;
      setState(() {});
      _scheduleExpiry();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _expiryTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final r = _report;
    final body = r?.body;
    final kpi = body?['kpi'];
    final k = kpi is Map<String, Object?> ? kpi : null;
    final timestamp = body?['generated_at'];
    final staleMs = body?['stale_ms'];
    final now = (widget.now?.call() ?? DateTime.now()).millisecondsSinceEpoch;
    final staleAfter = staleMs is num && staleMs.isFinite && staleMs > 0
        ? staleMs
        : 900000;
    final age = timestamp is num ? now - timestamp : double.infinity;
    const required = [
      'schools_total',
      'schools_online',
      'infra_total',
      'infra_ok',
      'alerts_open',
      'fleet_uptime_pct_24h',
      'students_total',
      'users_active_total',
    ];
    final complete =
        k != null &&
        required.every((name) {
          final v = k[name];
          return v is num && v.isFinite && v >= 0;
        });
    num numeric(String name) {
      final value = k?[name];
      return value is num && value.isFinite ? value : 0;
    }

    final total = numeric('schools_total');
    final online = numeric('schools_online');
    final infraTotal = numeric('infra_total');
    final infraOk = numeric('infra_ok');
    final alerts = numeric('alerts_open');
    final uptime = numeric('fleet_uptime_pct_24h');
    final inconsistent =
        online > total ||
        infraOk > infraTotal ||
        uptime > 100 ||
        (alerts == 0 && (online < total || infraOk < infraTotal));
    final status = r == null
        ? 'loading'
        : !r.ok || body == null
        ? 'unavailable'
        : body['configured'] == false
        ? 'unconfigured'
        : body['configured'] != true || body['reachable'] != true || k == null
        ? 'unavailable'
        : !age.isFinite || age < -60000 || age > staleAfter
        ? 'stale'
        : !complete || inconsistent || total == 0 || infraTotal == 0
        ? 'incomplete'
        : alerts > 0
        ? 'alerts'
        : 'ok';
    final message = switch (status) {
      'loading' => 'در حال دریافت گزارش پایش…',
      'unavailable' => 'دریافت گزارش پایش ناموفق بود',
      'unconfigured' => 'مانیتور پیکربندی نشده است',
      'stale' => 'زمان گزارش نامعتبر یا قدیمی است',
      'incomplete' => 'دادهٔ پایش کامل نیست',
      'alerts' => '${faNumber(alerts.toInt())} هشدار باز',
      _ => 'بدون هشدار',
    };
    final showValues =
        status == 'ok' ||
        status == 'alerts' ||
        status == 'stale' ||
        status == 'incomplete';
    String number(Object? value) => value is num && value.isFinite
        ? value is int
              ? faNumber(value)
              : faDigits(value)
        : '—';
    final simulation = k?['labeled_simulation_count'];
    return Card(
      key: const Key('fleet-dashboard'),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'پایش ناوگان',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                ),
                if (widget.openHealth != null)
                  TextButton(
                    key: const Key('fleet-dashboard-open'),
                    onPressed: widget.openHealth,
                    child: const Text('گزارش کامل'),
                  ),
              ],
            ),
            Semantics(
              liveRegion: true,
              child: Text(message, key: Key('fleet-dashboard-$status')),
            ),
            if (showValues && timestamp is num && timestamp.isFinite)
              Text(
                'آخرین گزارش: ${faNumber((age < 0 ? 0 : age ~/ 60000))} دقیقه پیش',
                key: const Key('fleet-dashboard-age'),
              ),
            if (showValues &&
                simulation is num &&
                simulation.isFinite &&
                simulation > 0)
              Text(
                '${faNumber(simulation.toInt())} مدرسه برچسب شبیه‌سازی دارند؛ این داده‌ها نشانهٔ اتصال مدارس واقعی نیستند و در شمارش زیر آمده‌اند.',
                key: const Key('fleet-dashboard-simulation'),
              ),
            if (showValues && k != null)
              Wrap(
                spacing: 20,
                runSpacing: 8,
                children: [
                  Text(
                    'مدارس آنلاین: ${number(k['schools_online'])} / ${number(k['schools_total'])}',
                    key: const Key('fleet-dashboard-online'),
                  ),
                  Text('پوشش ۲۴ ساعت: ${number(k['fleet_uptime_pct_24h'])}٪'),
                  Text('دانش‌آموزان: ${number(k['students_total'])}'),
                  Text('کاربران فعال: ${number(k['users_active_total'])}'),
                  Text(
                    'سلامت زیرساخت: ${number(k['infra_ok'])} / ${number(k['infra_total'])}',
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
