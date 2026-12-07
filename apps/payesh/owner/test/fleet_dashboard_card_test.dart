import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_owner/src/monitor/fleet_dashboard_card.dart';
import 'package:payesh_owner_api/payesh_owner_api.dart';

final class _FakeHttp implements OwnerHttp {
  Map<String, Object?> body = {};
  bool hang = false;
  int calls = 0;
  @override
  Future<OwnerHttpResponse> send(
    String method,
    Uri url,
    Map<String, String> headers,
    String? data,
  ) {
    expect(url.path, endsWith('/health/fleet/report'));
    calls++;
    if (hang) return Completer<OwnerHttpResponse>().future;
    return Future.value(
      OwnerHttpResponse(200, 'application/json', jsonEncode(body)),
    );
  }

  @override
  void close() {}
}

Map<String, Object?> _report(
  DateTime now, {
  int total = 2,
  int online = 1,
  int infra = 1,
  int infraOk = 1,
  int alerts = 1,
  int simulated = 0,
}) => {
  'ok': true,
  'configured': true,
  'reachable': true,
  'generated_at': now.millisecondsSinceEpoch,
  'stale_ms': 900000,
  'kpi': <String, Object?>{
    'schools_total': total,
    'schools_online': online,
    'infra_total': infra,
    'infra_ok': infraOk,
    'alerts_open': alerts,
    'fleet_uptime_pct_24h': 45.5,
    'students_total': 100,
    'users_active_total': 3,
    'labeled_simulation_count': simulated,
  },
};

Future<void> _pump(WidgetTester tester, _FakeHttp http, DateTime now) async {
  final api = OwnerApi(
    origin: Uri.parse('https://example.invalid'),
    http: http,
  );
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: FleetDashboardCard(api: api, now: () => now),
      ),
    ),
  );
  await tester.pump();
}

void main() {
  final now = DateTime.utc(2026, 12, 2, 3);
  testWidgets('reachable report and simulation label show true counts', (
    tester,
  ) async {
    final http = _FakeHttp()..body = _report(now, simulated: 2);
    await _pump(tester, http, now);
    expect(find.byKey(const Key('fleet-dashboard-alerts')), findsOneWidget);
    expect(find.byKey(const Key('fleet-dashboard-online')), findsOneWidget);
    expect(find.byKey(const Key('fleet-dashboard-simulation')), findsOneWidget);
    expect(
      find.textContaining('نشانهٔ اتصال مدارس واقعی نیستند'),
      findsOneWidget,
    );
    expect(http.calls, 1);
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('unconfigured and unreachable never display old data', (
    tester,
  ) async {
    final http = _FakeHttp()..body = {'ok': true, 'configured': false};
    await _pump(tester, http, now);
    expect(
      find.byKey(const Key('fleet-dashboard-unconfigured')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('fleet-dashboard-online')), findsNothing);
    http.body = {'ok': true, 'configured': true, 'reachable': false};
    await tester.pump(const Duration(seconds: 30));
    await tester.pump();
    expect(
      find.byKey(const Key('fleet-dashboard-unavailable')),
      findsOneWidget,
    );
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('missing and contradictory data cannot produce healthy badge', (
    tester,
  ) async {
    final http = _FakeHttp()..body = _report(now, alerts: 0);
    await _pump(tester, http, now);
    expect(find.byKey(const Key('fleet-dashboard-incomplete')), findsOneWidget);
    expect(find.text('بدون هشدار'), findsNothing);
    final k = http.body['kpi']! as Map<String, Object?>;
    k['schools_online'] = 'invalid';
    await tester.pump(const Duration(seconds: 30));
    await tester.pump();
    expect(find.byKey(const Key('fleet-dashboard-incomplete')), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('fresh report expires without waiting for refresh', (
    tester,
  ) async {
    var clock = now;
    final http = _FakeHttp()..body = _report(now, online: 2, alerts: 0);
    http.body['generated_at'] = now.millisecondsSinceEpoch - 899500;
    final api = OwnerApi(
      origin: Uri.parse('https://example.invalid'),
      http: http,
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: FleetDashboardCard(api: api, now: () => clock),
        ),
      ),
    );
    await tester.pump();
    expect(find.byKey(const Key('fleet-dashboard-ok')), findsOneWidget);
    clock = clock.add(const Duration(milliseconds: 600));
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump();
    expect(find.byKey(const Key('fleet-dashboard-stale')), findsOneWidget);
    expect(find.text('بدون هشدار'), findsNothing);
    expect(http.calls, 1);
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets('old timestamp is stale and not green', (tester) async {
    final http = _FakeHttp()
      ..body = _report(
        now.subtract(const Duration(hours: 1)),
        online: 2,
        alerts: 0,
      );
    await _pump(tester, http, now);
    expect(find.byKey(const Key('fleet-dashboard-stale')), findsOneWidget);
    expect(find.text('بدون هشدار'), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });
  testWidgets(
    'timeout hides last data, later retry recovers, dispose clears timer',
    (tester) async {
      final http = _FakeHttp()..body = _report(now);
      await _pump(tester, http, now);
      expect(find.byKey(const Key('fleet-dashboard-online')), findsOneWidget);
      http.hang = true;
      await tester.pump(const Duration(seconds: 30));
      await tester.pump(const Duration(seconds: 10));
      await tester.pump();
      expect(
        find.byKey(const Key('fleet-dashboard-unavailable')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('fleet-dashboard-online')), findsNothing);
      http.hang = false;
      await tester.pump(const Duration(seconds: 20));
      await tester.pump();
      expect(find.byKey(const Key('fleet-dashboard-online')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      final calls = http.calls;
      await tester.pump(const Duration(seconds: 60));
      expect(http.calls, calls);
    },
  );
}
