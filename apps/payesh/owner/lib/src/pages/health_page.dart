import 'dart:async';

import 'package:flutter/material.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_ui/payesh_ui.dart';

import '../format.dart';
import '../widgets.dart';
import 'base.dart';

/// صفحهٔ سلامت — «پایشِ پایش».
///
/// دو بخش دارد:
///   ۱) وضعیت زندهٔ ناوگان: snapshot واقعی همهٔ مدارس (نسخه، دانش‌آموز، کاربر
///      فعال، وضعیت پایگاه و رله، آنلاین/آفلاین) + سلامت زیرساخت کلادفلر، که از
///      سرویس مانیتور (Worker + Durable Object) می‌آید و بک‌اند مالک آن را می‌خواند.
///   ۲) سلامت API پلتفرم (فقط فراداده) — همان بخش پیشین.
class HealthPage extends StatefulWidget {
  const HealthPage({super.key});
  @override
  State<HealthPage> createState() => _HealthPageState();
}

class _HealthPageState extends OwnerPageState<HealthPage> {
  ApiResult? _platform;
  ApiResult? _fleet;
  Timer? _expiryTimer;

  @override
  Future<void> load() async {
    final owner = api.session?.claims.role == OwnerRole.owner;
    final rs = await Future.wait([
      api.healthSummary(),
      if (owner) api.fleetSummary(),
    ]);
    _platform = rs[0];
    _fleet = owner ? rs[1] : null;
    if (mounted) _scheduleExpiry();
  }

  void _scheduleExpiry() {
    _expiryTimer?.cancel();
    final body = _fleet?.body;
    if (body == null) return;
    final staleMs = body['stale_ms'];
    final maxAge = staleMs is num && staleMs.isFinite && staleMs > 0
        ? staleMs
        : 900000;
    final now = scope.now().millisecondsSinceEpoch;
    num? next;
    void consider(Object? value) {
      if (value is! num || !value.isFinite) return;
      final age = now - value;
      if (age < -60000 || age > maxAge) return;
      final remaining = maxAge - age;
      if (next == null || remaining < next!) next = remaining;
    }

    consider(body['generated_at']);
    for (final row in _fleet!.list('schools')) {
      if (row['online'] == true) consider(row['seen_at']);
    }
    for (final row in _fleet!.list('infra')) {
      if (row['fresh'] == true) consider(row['checked_at']);
    }
    if (next == null) return;
    // Keep one timer, at the earliest expiry, and then schedule the next one.
    final delay = next!.ceil().clamp(0, 2147483646) + 1;
    _expiryTimer = Timer(Duration(milliseconds: delay), () {
      if (!mounted) return;
      setState(() {});
      _scheduleExpiry();
    });
  }

  @override
  void dispose() {
    _expiryTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return PageList(
      onRefresh: reload,
      children: [
        if (api.session?.claims.role == OwnerRole.owner)
          PayeshSection(title: 'وضعیت زندهٔ ناوگان', child: _fleetSection()),
        PayeshSection(
          title: 'سلامت API پلتفرم (فقط فراداده)',
          child: _platformSection(),
        ),
      ],
    );
  }

  /* ── بخش ۱: ناوگان زنده ─────────────────────────────────────────── */
  Widget _fleetSection() {
    final r = _fleet;
    if (loading || r == null) {
      return const StateBox.loading('در حال خواندن وضعیت ناوگان…');
    }
    if (!r.ok) return StateBox.error(r.message);
    final x = r.body!;
    if (x['configured'] != true) {
      final detail = '${x['detail'] ?? ''}';
      return Notice(
        detail.isNotEmpty
            ? detail
            : 'سرویس پایش ناوگان (کلادفلر) پیکربندی نشده است. در «تنظیمات ← پایش ناوگان» '
                  'نشانی سرویس و توکن مالک را وارد کنید تا وضعیت زندهٔ همهٔ مدارس اینجا '
                  'نشان داده شود.',
      );
    }
    final reachable = x['reachable'] == true;
    final summary =
        (x['summary'] as Map?)?.cast<String, Object?>() ??
        const <String, Object?>{};
    final schools = r.list('schools');
    final infra = r.list('infra');
    final generated = x['generated_at'];
    final staleMs = x['stale_ms'];
    final now = scope.now().millisecondsSinceEpoch;
    final age = generated is num && generated.isFinite
        ? now - generated
        : double.infinity;
    final maxAge = staleMs is num && staleMs.isFinite && staleMs > 0
        ? staleMs
        : 900000;
    final fresh = reachable && age.isFinite && age >= -60000 && age <= maxAge;
    bool checkedFresh(Object? value) {
      if (value is! num || !value.isFinite) return false;
      final elapsed = now - value;
      return elapsed >= -60000 && elapsed <= maxAge;
    }

    final labeled = schools.where((school) {
      final name = school['name'];
      return name is String && RegExp(r'شبیه[‌ ]?سازی').hasMatch(name);
    }).length;

    final children = <Widget>[
      if (reachable && !fresh)
        const Notice(
          'زمان گزارش نامعتبر یا قدیمی است؛ وضعیت‌های زیر زنده نیستند.',
          key: Key('fleet-health-stale'),
        ),
      if (labeled > 0)
        Notice(
          '${faNumber(labeled)} مدرسه برچسب شبیه‌سازی دارند؛ این داده‌ها اثبات اتصال مدارس واقعی نیستند و در شمارش آمده‌اند.',
          key: const Key('fleet-health-simulation'),
        ),
      if (!reachable)
        const Notice(
          'سرویس مانیتور کلادفلر در دسترس نیست؛ دادهٔ زیر ممکن است کهنه یا خالی باشد.',
        ),
      OwnerTable(
        key: const Key('fleet-summary'),
        columns: const ['شاخص', 'مقدار'],
        rows: [
          [
            'مدارس در زمان گزارش',
            '${faNumber(_int(summary['schools_online']))} آنلاین از ${faNumber(_int(summary['schools_total']))}',
          ],
          ['دانش‌آموزان', faNumber(_int(summary['students_total']))],
          ['کاربران فعال', faNumber(_int(summary['users_active_total']))],
          [
            'زیرساخت',
            '${faNumber(_int(summary['infra_ok']))} سالم از ${faNumber(_int(summary['infra_total']))}',
          ],
          ['آخرین به‌روزرسانی', _at(x['generated_at'])],
        ],
      ),
    ];

    if (schools.isNotEmpty) {
      children.add(const SizedBox(height: 12));
      children.add(
        OwnerTable(
          key: const Key('fleet-schools'),
          columns: const [
            'مدرسه',
            'نسخه',
            'دانش‌آموز',
            'کاربر',
            'رله',
            'پایگاه',
            'وضعیت',
          ],
          rows: [
            for (final s in schools)
              [
                '${s['name'] ?? '—'}',
                Code('${s['version'] ?? '—'}'),
                faNumber(_int(s['students'])),
                faNumber(_int(s['users_active'])),
                Pill(
                  '${s['relay_state'] ?? '—'}',
                  tone: fresh && checkedFresh(s['seen_at'])
                      ? _relayTone('${s['relay_state']}')
                      : PayeshTone.warning,
                ),
                Pill(
                  _dbLabel('${s['db_state']}'),
                  tone: fresh && checkedFresh(s['seen_at'])
                      ? _dbTone('${s['db_state']}')
                      : PayeshTone.warning,
                ),
                !fresh || (s['online'] == true && !checkedFresh(s['seen_at']))
                    ? const Pill('نامعلوم', tone: PayeshTone.warning)
                    : s['online'] == true
                    ? const Pill('آنلاین', tone: PayeshTone.success)
                    : Pill(
                        'آفلاین · ${_ago(_int(s['stale_ms']))}',
                        tone: PayeshTone.danger,
                      ),
              ],
          ],
        ),
      );
    } else {
      children.add(
        const Notice(
          'هنوز هیچ مدرسه‌ای ضربان قلب نفرستاده است. وقتی سرور مدارس با '
          'PAYESH_MONITOR_URL و PAYESH_MONITOR_SECRET بالا بیاید، این جدول پر می‌شود.',
        ),
      );
    }

    if (infra.isNotEmpty) {
      children.add(const SizedBox(height: 12));
      children.add(
        OwnerTable(
          key: const Key('fleet-infra'),
          columns: const ['سرویس', 'وضعیت', 'کد', 'تأخیر', 'آخرین بررسی'],
          rows: [
            for (final it in infra)
              [
                '${it['name'] ?? '—'}',
                !fresh || it['fresh'] != true || !checkedFresh(it['checked_at'])
                    ? const Pill('نامعلوم', tone: PayeshTone.warning)
                    : it['ok'] == true
                    ? const Pill('سالم', tone: PayeshTone.success)
                    : const Pill('قطع', tone: PayeshTone.danger),
                faNumber(_int(it['status'])),
                '${faNumber(_int(it['ms']))} ms',
                _at(it['checked_at']),
              ],
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }

  /* ── بخش ۲: سلامت API پلتفرم (همان بخش پیشین) ───────────────────── */
  Widget _platformSection() {
    final r = _platform;
    if (loading || r == null) {
      return const StateBox.loading('در حال بررسی سلامت…');
    }
    if (!r.ok) return StateBox.error(r.message);
    final x = r.body!;
    final configured = x['configured'] == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        OwnerTable(
          columns: const ['شاخص', 'مقدار'],
          rows: [
            [
              'پیکربندی',
              Pill(
                configured ? 'پیکربندی‌شده' : 'پیکربندی‌نشده',
                key: const Key('health-configured'),
                tone: configured ? PayeshTone.success : PayeshTone.danger,
              ),
            ],
            [
              'نمونهٔ سرور',
              x['mode'] == 'local'
                  ? const Pill(
                      'سرور مستقل',
                      key: Key('health-local'),
                      tone: PayeshTone.success,
                    )
                  : Code('${x['instance'] ?? '—'}'),
            ],
            [
              'پیش‌فرض محتوا',
              Pill(
                x['content_default'] == 'deny'
                    ? 'رد (Default Deny)'
                    : '${x['content_default']}',
                tone: PayeshTone.success,
              ),
            ],
            [
              'وضعیت امنیت',
              Pill(
                '${x['security'] ?? 'UNKNOWN'}',
                key: const Key('health-security'),
                tone: PayeshTone.warning,
              ),
            ],
          ],
        ),
        if (x['database'] is Map) ..._databaseRows(x),
      ],
    );
  }
}

const _dbState = {
  'synced': ('همگام با دیتابیس', PayeshTone.success),
  'error': ('خطا در اتصال به دیتابیس', PayeshTone.danger),
  'pending': ('در انتظار همگام‌سازی', PayeshTone.warning),
  'not_configured': ('دیتابیس تعریف نشده', PayeshTone.warning),
};

/// سرور مستقل: وضعیت نگه‌داری داده‌های پنل در دیتابیس (صندوقچهٔ آروان).
List<Widget> _databaseRows(Map<String, Object?> x) {
  final d = (x['database']! as Map).cast<String, Object?>();
  final st = _dbState['${d['state']}'] ?? ('${d['state']}', PayeshTone.warning);
  final servers = x['school_servers'];
  return [
    const SizedBox(height: 12),
    OwnerTable(
      key: const Key('health-db'),
      columns: const ['دیتابیس پنل', 'مقدار'],
      rows: [
        [
          'وضعیت',
          Pill(st.$1, key: Key('health-db-${d['state']}'), tone: st.$2),
        ],
        ['صندوقچه', Code('${d['bucket'] ?? '—'}')],
        ['آخرین همگام‌سازی', faDate(d['last_sync_at'])],
        if (d['error'] is String) ['خطا', '${d['error']}'],
        [
          'سرورهای مدرسهٔ پیرو',
          servers is num ? faNumber(servers.toInt()) : '—',
        ],
      ],
    ),
    Notice(
      d['state'] == 'not_configured'
          ? 'داده‌های پنل روی همین دستگاه نگه داشته می‌شوند. برای نگه‌داری در آروان و دیدن همین داده‌ها روی دستگاه دیگر، دیتابیس را در «تنظیمات» وصل کنید.'
          : 'همهٔ بخش‌ها روی همین دستگاه کار می‌کنند و هر تغییر به‌صورت رمزشده در همین صندوقچه هم ذخیره می‌شود.',
    ),
  ];
}

/* ── helperهای نمایشی (همه با رقم فارسی) ─────────────────────────────── */
int _int(Object? v) => v is num ? v.toInt() : (int.tryParse('$v') ?? 0);

PayeshTone _dbTone(String s) => switch (s) {
  'synced' => PayeshTone.success,
  'pending' => PayeshTone.warning,
  'error' => PayeshTone.danger,
  _ => PayeshTone.neutral,
};

String _dbLabel(String s) => switch (s) {
  'synced' => 'همگام',
  'pending' => 'در انتظار',
  'error' => 'خطا',
  'not_configured' => 'تعریف‌نشده',
  _ => 'نامشخص',
};

PayeshTone _relayTone(String s) => switch (s) {
  'connected' => PayeshTone.success,
  'connecting' => PayeshTone.warning,
  'off' || 'disabled' => PayeshTone.neutral,
  _ => PayeshTone.warning,
};

/// epoch-ms → «تاریخ شمسی، ساعت …» (بدون مقدار ⇒ «—»).
String _at(Object? epochMs) {
  final ms = _int(epochMs);
  if (ms <= 0) return '—';
  return faDate(DateTime.fromMillisecondsSinceEpoch(ms).toIso8601String());
}

/// مدت نسبی بر حسب میلی‌ثانیه (برای «آفلاین از کی»).
String _ago(int ms) {
  if (ms <= 0) return '—';
  final min = ms ~/ 60000;
  if (min < 1) return 'همین حالا';
  if (min < 60) return '${faNumber(min)} دقیقه';
  final h = min ~/ 60;
  if (h < 24) return '${faNumber(h)} ساعت';
  return '${faNumber(h ~/ 24)} روز';
}
