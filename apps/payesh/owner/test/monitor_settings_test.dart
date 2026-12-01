// «پایش ناوگان» در حالت مستقل: مالک یک بار نشانی سرویس پایش (Worker کلادفلر روی
// دامنهٔ اختصاصی) و توکن مالک را وارد می‌کند؛ فقط در انبار امن دستگاه ذخیره می‌شود
// و هرگز در بسته پخته نیست (D‑23). این تست خودِ UI را ثابت می‌کند: اعتبارسنجی،
// «آزمایش اتصال»، «ذخیرهٔ امن»، بارگذاری مجدد و «پاک کردن».
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_owner/src/local/local_platform.dart';
import 'package:payesh_owner/src/local/settings_page.dart';
import 'package:payesh_secure/payesh_secure.dart';

Widget _wrap(Widget child) => MaterialApp(
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  testWidgets('prefills default URL, empty token, no clear button yet', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(MonitorSettingsPanel(secure: FakeSecureStore())),
    );
    await tester.pumpAndSettle();
    final urlField = tester.widget<TextField>(
      find.byKey(const Key('monitor-url')),
    );
    expect(urlField.controller?.text, MonitorSettings.defaultUrl);
    expect(find.byKey(const Key('monitor-token')), findsOneWidget);
    expect(find.byKey(const Key('monitor-clear')), findsNothing);
  });

  testWidgets('non-https URL is rejected with guidance (no fetch, no save)', (
    tester,
  ) async {
    final secure = FakeSecureStore();
    var fetched = 0;
    await tester.pumpWidget(
      _wrap(
        MonitorSettingsPanel(
          secure: secure,
          fetch: (u, h) async {
            fetched++;
            return const FleetHttp(status: 200, body: {'ok': true});
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const Key('monitor-url')),
      'http://insecure.test',
    );
    await tester.enterText(find.byKey(const Key('monitor-token')), 'tok');
    await tester.tap(find.byKey(const Key('monitor-test')));
    await tester.pumpAndSettle();
    expect(fetched, 0, reason: 'URL نامعتبر نباید درخواست بزند');
    expect(find.textContaining('نشانی باید'), findsOneWidget);
    expect(secure.values.containsKey(monitorSettingsKey), isFalse);
  });

  testWidgets('empty token is rejected', (tester) async {
    await tester.pumpWidget(
      _wrap(MonitorSettingsPanel(secure: FakeSecureStore())),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('monitor-token')), '');
    await tester.tap(find.byKey(const Key('monitor-save')));
    await tester.pumpAndSettle();
    expect(find.textContaining('توکن مالک'), findsWidgets);
  });

  testWidgets('test connection succeeds against fake monitor', (tester) async {
    Uri? seenUrl;
    String? seenToken;
    await tester.pumpWidget(
      _wrap(
        MonitorSettingsPanel(
          secure: FakeSecureStore(),
          fetch: (u, h) async {
            seenUrl = u;
            seenToken = h['x-payesh-owner'];
            return const FleetHttp(
              status: 200,
              body: {
                'ok': true,
                'kpi': {'schools_total': 30},
              },
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('monitor-token')), 'tok-owner');
    await tester.tap(find.byKey(const Key('monitor-test')));
    await tester.pumpAndSettle();
    expect(seenUrl?.path, '/api/fleet/report');
    expect(seenToken, 'tok-owner');
    expect(find.textContaining('اتصال برقرار است'), findsOneWidget);
  });

  testWidgets('bad token shows a clear, non-crashing message', (tester) async {
    await tester.pumpWidget(
      _wrap(
        MonitorSettingsPanel(
          secure: FakeSecureStore(),
          fetch: (u, h) async => const FleetHttp(status: 401),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('monitor-token')), 'wrong');
    await tester.tap(find.byKey(const Key('monitor-test')));
    await tester.pumpAndSettle();
    expect(find.textContaining('401'), findsOneWidget);
  });

  testWidgets('save persists to secure store, reloads, and clear removes it', (
    tester,
  ) async {
    final secure = FakeSecureStore();
    var changed = 0;
    Future<void> pumpPanel() async {
      await tester.pumpWidget(
        _wrap(
          MonitorSettingsPanel(
            key: ValueKey('p-$changed'),
            secure: secure,
            fetch: (u, h) async =>
                const FleetHttp(status: 200, body: {'ok': true}),
            onChanged: () => changed++,
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    await pumpPanel();
    await tester.enterText(find.byKey(const Key('monitor-token')), 'tok-save');
    await tester.tap(find.byKey(const Key('monitor-save')));
    await tester.pumpAndSettle();
    expect(secure.values.containsKey(monitorSettingsKey), isTrue);
    expect(changed, 1);
    // توکن رمز‌شده در انبار امن است، نه به‌صورت متن ساده در کلیدهای دیگر
    final saved = MonitorSettings.decode(secure.values[monitorSettingsKey]);
    expect(saved?.token, 'tok-save');
    expect(saved?.url.host, 'monitor.payeshschool.ir');

    // بارگذاری مجدد: مقدار ذخیره‌شده برگشته و دکمهٔ «پاک کردن» پیداست
    // (حضور clear فقط وقتی _saved=true است، یعنی load موفق بوده)
    await pumpPanel();
    expect(find.byKey(const Key('monitor-clear')), findsOneWidget);

    await tester.tap(find.byKey(const Key('monitor-clear')));
    await tester.pumpAndSettle();
    expect(secure.values.containsKey(monitorSettingsKey), isFalse);
    expect(changed, 2);
  });
}
