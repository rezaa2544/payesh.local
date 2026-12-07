// Shared harness of the row-128 widget tests (waves W6..W12): a signed-in session without any
// network, the REAL app shell, the REAL pages/controllers and the REAL SchoolRecords books on
// an in-memory SQLite + durable outbox.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_app/src/app.dart';
import 'package:payesh_app/src/flags.dart';
import 'package:payesh_app/src/login/session_controller.dart';
import 'package:payesh_app/src/school/school_source.dart';
import 'package:payesh_data/payesh_data.dart';
import 'package:payesh_secure/payesh_secure.dart';
import 'package:payesh_sync/payesh_sync.dart';

const secret32 = 'QRSTUVWXYZ234567ABCDEFGHIJKLMNOP';
final today = DateTime.utc(2026, 11, 12, 8);

final class FakeAccess implements SchoolAccessApi {
  FakeAccess(this.refreshes);
  final List<Object> refreshes;

  static SchoolSession session(String role, {int uid = 10}) => SchoolSession(
    school: 'alborz-12',
    tenantId: 't-1',
    token: 'tok-$uid',
    expiresAt: DateTime.utc(2030),
    role: role,
    uid: uid,
  );

  @override
  Future<SchoolRoute> resolve(String schoolCode) =>
      Future.error(StateError('unexpected resolve'));

  @override
  Future<Activation> activate({
    required Uri cell,
    required String school,
    required String code,
    required String deviceId,
  }) => Future.error(StateError('unexpected activate'));

  @override
  Future<SchoolSession> refresh({
    required Uri cell,
    required String school,
    required String deviceId,
    required String deviceSecret,
  }) {
    if (refreshes.isEmpty) {
      return Future.error(const SchoolAccessFailure(SchoolAccessError.offline));
    }
    final v = refreshes.removeAt(0);
    return v is SchoolSession ? Future.value(v) : Future.error(v);
  }
}

/// In-memory school database with the real books.
final class MemorySchool implements SchoolSource {
  MemorySchool({OutboxConfig config = const OutboxConfig()})
    : engine = SqliteEngine.inMemory() {
    outbox = SqliteOutbox(engine.database, config: config);
  }
  final SqliteEngine engine;
  late final SqliteOutbox outbox;
  final ValueNotifier<int> bump = ValueNotifier(0);
  int nudges = 0;

  @override
  Future<SchoolRecords?> recordsFor({
    required String role,
    required int uid,
  }) async => SchoolRecords(
    engine: engine,
    outbox: outbox,
    role: role,
    uid: uid,
    now: () => today,
  );

  @override
  void queued() {
    nudges++;
    // row 212: a queued local write is a local change — open pages re-read (Gateway source
    // behaves the same).
    bump.value++;
  }

  @override
  Listenable get changed => bump;

  /// W7: the school server's credential endpoints (null = not on a school server).
  @override
  AccountsApi? accounts;

  /// W12: the school server's management endpoints (null = not on a school server).
  @override
  ServerAdminApi? admin;

  Future<void> put(String c, int id, Map<String, Object?> d, [int v = 1]) =>
      engine.put(c, id, {...d, 'id': id}, version: v);
}

Future<FakeSecureStore> savedSchool({
  required String role,
  int uid = 10,
}) async {
  final store = FakeSecureStore();
  await SchoolAccountStore(store).save(
    SavedSchool(
      school: 'alborz-12',
      cellUrl: Uri.parse('https://cell-1.example.ir'),
      deviceSecret: secret32,
      role: role,
      uid: uid,
    ),
  );
  return store;
}

/// Signs in as [role] (uid 10), seeds the database and shows the signed-in home.
Future<(SessionController, MemorySchool)> bootSchool(
  WidgetTester tester, {
  required String role,
  required Future<void> Function(MemorySchool s) seed,
  String school = 'users,accounts,classes,schedule,followup,reports,server',
  MemorySchool? source,
  bool wire = true,
}) async {
  final src = source ?? MemorySchool();
  await tester.runAsync(() => seed(src));
  final c = SessionController(
    api: FakeAccess([FakeAccess.session(role)]),
    accounts: SchoolAccountStore(await savedSchool(role: role)),
    flags: ClientFlags.parse(school: school),
    now: () => today,
  );
  addTearDown(c.dispose);
  await tester.pumpWidget(
    PayeshApp(session: c, school: wire ? src : null, today: () => today),
  );
  await c.start();
  await tester.pumpAndSettle();
  return (c, src);
}

Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.runAsync(
      () => Future<void>.delayed(const Duration(milliseconds: 20)),
    );
    await tester.pumpAndSettle();
  }
}

/// Brings [key] into view, scrolling the page's list when the item is not built yet (lazy lists).
Future<void> reveal(WidgetTester tester, String key) async {
  final f = find.byKey(Key(key));
  if (f.evaluate().isEmpty) {
    // the page's own list (text fields have Scrollables of their own)
    final list = find
        .descendant(
          of: find.byType(ListView).last,
          matching: find.byType(Scrollable),
        )
        .first;
    await tester.scrollUntilVisible(f, 200, scrollable: list);
  }
  await tester.ensureVisible(f);
  // ensureVisible only jumps the scroll position, and a text field that was just typed into
  // may still be animating its own reveal (pointers are ignored meanwhile): settle first
  await tester.pumpAndSettle();
}

Future<void> tapKey(WidgetTester tester, String key) async {
  await reveal(tester, key);
  await tester.tap(find.byKey(Key(key)));
  await settle(tester);
}

Future<void> typeKey(WidgetTester tester, String key, String text) async {
  await reveal(tester, key);
  await tester.enterText(find.byKey(Key(key)), text);
  await tester.pump();
}

Future<void> submitKey(WidgetTester tester, String key, String text) async {
  await typeKey(tester, key, text);
  await tester.testTextInput.receiveAction(TextInputAction.done);
  await settle(tester);
}

String textOf(WidgetTester tester, String key) =>
    tester.widget<Text>(find.byKey(Key(key))).data!;

String badgeOf(WidgetTester tester, String key) => tester
    .widget<Text>(
      find.descendant(of: find.byKey(Key(key)), matching: find.byType(Text)),
    )
    .data!;

/// W7: the school server's credential endpoints, scripted. [online] false = unreachable.
final class FakeAccounts implements AccountsApi {
  FakeAccounts(this.creds);
  final Map<int, AccountCredential> creds;
  bool online = true;
  String ownPassword = 'old-pass';
  final calls = <String>[];

  void _up() {
    if (!online) throw const AccountFailure(AccountError.offline);
  }

  @override
  Future<List<AccountCredential>> credentials() async {
    calls.add('creds');
    _up();
    return creds.values.toList();
  }

  @override
  Future<String?> setCredentials(
    int id, {
    String? phone,
    String? password,
    String? username,
  }) async {
    calls.add(
      'set:$id:${phone ?? '-'}:${password ?? '-'}'
      '${username == null ? '' : ':u=$username'}',
    );
    _up();
    if (password != null) AccountRules.checkPassword(password);
    if (username != null && AccountRules.usernameProblem(username) != null) {
      throw const AccountFailure(AccountError.badUsername);
    }
    final c = creds[id];
    if (c == null) throw const AccountFailure(AccountError.notFound);
    final custom = username == null
        ? c.custom
        : AccountRules.normUsername(username);
    // the mobile part: what the server stores as phone (old fixtures: username = mobile)
    final mobile =
        phone ??
        (c.phone.isNotEmpty ? c.phone : (c.custom.isEmpty ? c.username : ''));
    creds[id] = AccountCredential(
      id: id,
      name: c.name,
      role: c.role,
      username: custom.isNotEmpty ? custom : mobile,
      custom: custom,
      phone: mobile,
      password: password ?? c.password,
    );
    return password;
  }

  @override
  Future<PairCard> pairCode(int id, {bool refresh = false}) async {
    calls.add('pair:$id${refresh ? ':refresh' : ''}');
    _up();
    final c = creds[id];
    final code = refresh ? 'NEWC0DE9' : 'AB12CD34';
    return PairCard(
      code: code,
      display: '${code.substring(0, 4)}-${code.substring(4)}',
      name: c?.name ?? '',
      role: c?.role ?? '',
      refreshed: refresh,
    );
  }

  @override
  Uri? qrImage(String text, {int scale = 6}) => null;

  @override
  String pairLink(String code) => 'http://school.test/#/pair=$code';

  @override
  Future<String> autoPassword(int id) async {
    calls.add('auto:$id');
    _up();
    final c = creds[id];
    if (c == null) throw const AccountFailure(AccountError.notFound);
    if (c.username.isEmpty) throw const AccountFailure(AccountError.noLogin);
    const nid = '0012345678';
    creds[id] = AccountCredential(
      id: id,
      name: c.name,
      role: c.role,
      username: c.username,
      password: nid,
    );
    return nid;
  }

  @override
  Future<void> changeOwnPassword({
    required String current,
    required String next,
  }) async {
    calls.add('own:$current:$next');
    _up();
    AccountRules.checkPassword(next);
    if (current != ownPassword) {
      throw const AccountFailure(AccountError.wrongCurrent);
    }
    ownPassword = next;
  }
}

/// The school server's management endpoints, scripted. [online] false = unreachable.
final class FakeAdmin implements ServerAdminApi {
  bool online = true;
  bool forbidden = false;
  final calls = <String>[];
  String school = 'هنرستان نمونه';
  CloudConfig cloudCfg = CloudConfig.fromJson(const {
    'config': {
      'endpoint': 'https://s3.us-east-005.backblazeb2.com',
      'bucket': 'payesh-1',
      'has_access_key': true,
      'has_secret': true,
      'configured': true,
      'built_in': true,
    },
  });
  final devs = <DeviceInfo>[
    const DeviceInfo(
      id: 'abc1',
      userName: '—',
      userId: 10,
      role: 'manager',
      name: 'لپ‌تاپ دفتر',
      platform: 'windows',
      revoked: false,
    ),
    const DeviceInfo(
      id: 'abc2',
      userName: 'دبیر',
      role: 'teacher',
      name: 'گوشی',
      platform: 'android',
      revoked: true,
    ),
  ];
  Map<String, Object?>? restored;
  CloudForm? saved;

  Future<void> _gate(String name) async {
    calls.add(name);
    if (!online) throw const AdminFailure(AdminError.offline);
    if (forbidden) throw const AdminFailure(AdminError.notManager);
  }

  SmsPanelStatus smsPanel = const SmsPanelStatus(
    ready: false,
    requestedPrimary: '',
    codeLength: 5,
    consoleMode: true,
    purposes: [
      'absent',
      'late',
      'fee_due',
      'exam_tomorrow',
      'dayoff',
      'notice',
      'custom',
    ],
    templates: {'absent': 'پایش — {student} امروز در {class} غایب ثبت شد.'},
    limitPerDay: 20,
  );
  SmsSendResult smsOutcome = const SmsSendResult(
    ok: false,
    error: 'sms_disabled',
  );

  @override
  Uri get server => Uri.parse('http://192.168.1.5:8080');

  @override
  Future<SmsPanelStatus> smsStatus() async {
    await _gate('sms-status');
    return smsPanel;
  }

  @override
  Future<String> smsPreview({
    required String purpose,
    Map<String, String> vars = const {},
    String? message,
  }) async {
    await _gate('sms-preview');
    if (purpose != 'notice' && purpose != 'custom' && purpose.isEmpty) {
      throw const AdminFailure(AdminError.unknown, 'هدف یا متن معتبر نیست');
    }
    return smsPanel.templates[purpose] ?? (message ?? '');
  }

  @override
  Future<SmsSendResult> smsTest({required String to}) async {
    await _gate('sms-test');
    return smsOutcome;
  }

  @override
  Future<SmsSendResult> smsSend({
    required String to,
    required String purpose,
    Map<String, String> vars = const {},
    String? message,
  }) async {
    await _gate('sms-send');
    return smsOutcome;
  }

  @override
  Future<ServerHealth> health() async {
    await _gate('health');
    return ServerHealth(
      version: '0.9.2',
      school: school,
      uptimeSeconds: 60,
      cloudReady: true,
    );
  }

  @override
  Future<String> backupNow() async {
    await _gate('backup');
    return 'payesh-2026-11-12-0800.sqlite';
  }

  @override
  Future<List<String>> backups() async {
    await _gate('backups');
    return ['payesh-2026-11-12-0800.sqlite', 'payesh-2026-11-12-0700.sqlite'];
  }

  MirrorState _mirror(bool ok) => MirrorState.fromJson({
    'mirror': {
      'ok': ok,
      'at': '2026-11-12T08:00:00Z',
      'total': 120,
      'diffs': ok
          ? const <Map<String, Object?>>[]
          : <Map<String, Object?>>[
              {'collection': 'users', 'db': 10, 'mirror': 9},
            ],
    },
    'daily': [
      {'file': 'payesh-2026-11-12.json', 'total': 120, 'size': 4096},
    ],
  });

  @override
  Future<MirrorState> mirror() async {
    await _gate('mirror');
    return _mirror(false);
  }

  @override
  Future<MirrorState> mirrorRefresh() async {
    await _gate('mirror-refresh');
    return _mirror(true);
  }

  @override
  Future<RestoreReport> restore(Map<String, Object?> data) async {
    await _gate('restore');
    restored = data;
    return const RestoreReport(7, 'safety-1.sqlite');
  }

  @override
  Future<List<DeviceInfo>> devices() async {
    await _gate('devices');
    return List.of(devs);
  }

  @override
  Future<void> revokeDevice(String id) async {
    await _gate('revoke $id');
    final i = devs.indexWhere((d) => d.id == id);
    final d = devs[i];
    devs[i] = DeviceInfo(
      id: d.id,
      userName: d.userName,
      userId: d.userId,
      role: d.role,
      name: d.name,
      platform: d.platform,
      revoked: true,
    );
  }

  @override
  Future<List<AuditEntry>> audit({int limit = 60}) async {
    await _gate('audit');
    return const [
      AuditEntry('2026-11-12T07:00:00Z', '10', 'device_revoke', 'devices'),
    ];
  }

  @override
  Future<void> saveSettings({required String name}) async {
    await _gate('settings');
    school = name;
  }

  /// Row 150: «مشخصات مدرسه» on the school server.
  Map<String, Object?> profile = {
    'name': 'هنرستان نمونه',
    'code': '1234',
    'province': 'خراسان رضوی',
    'county': 'نیشابور',
    'district': '',
    'level': '',
    'gender': '',
    'school_type': 'governmental',
    'capacity': 300,
    'work_days': [0, 1, 2, 3, 4],
    'excuse_window_minutes': 15,
    'complete': false,
  };
  Map<String, Object?>? savedProfile;

  @override
  Future<Map<String, Object?>> schoolProfile() async {
    await _gate('profile');
    return profile;
  }

  @override
  Future<Map<String, Object?>> saveSchoolProfile(Map<String, Object?> p) async {
    await _gate('profile-save');
    savedProfile = p;
    return profile = {...profile, ...p, 'complete': true};
  }

  @override
  Future<CloudConfig> cloud() async {
    await _gate('cloud');
    return cloudCfg;
  }

  @override
  Future<bool> cloudSave(CloudForm form) async {
    await _gate('cloud-save');
    saved = form;
    cloudCfg = CloudConfig.fromJson({
      'config': {
        'endpoint': form.endpoint,
        'bucket': form.bucket,
        'accessKey': '${form.accessKey.substring(0, 4)}…',
        'has_access_key': true,
        'has_secret': true,
        'configured': true,
        'built_in': false,
      },
    });
    return true;
  }

  @override
  Future<CloudOutcome> cloudTest() async {
    await _gate('cloud-test');
    return CloudOutcome.test(const {
      'ok': true,
      'ms': 40,
      'steps': [
        {'name': 'دیدن صندوقچه', 'ok': true, 'note': 'خالی'},
        {'name': 'نوشتن', 'ok': true, 'ms': 12},
      ],
    });
  }

  @override
  Future<CloudOutcome> cloudCors() async {
    await _gate('cloud-cors');
    return CloudOutcome.cors(const {
      'ok': true,
      'origins': ['*'],
    });
  }

  @override
  Future<String> cloudReset() async {
    await _gate('cloud-reset');
    cloudCfg = CloudConfig.fromJson(const {
      'config': {
        'endpoint': 'https://s3.us-east-005.backblazeb2.com',
        'bucket': 'payesh-1',
        'configured': true,
        'has_access_key': true,
        'built_in': true,
      },
    });
    return 'payesh-1';
  }

  @override
  Future<CloudOutcome> phoneCheck() async {
    await _gate('phone-check');
    return CloudOutcome.phone(const {
      'ok': false,
      'steps': [
        {'step': 'bucket', 'ok': true},
        {'step': 'set_cors', 'ok': false, 'status': 403, 'error': 'denied'},
      ],
    });
  }

  // Row 172: web `PAGES.network` (the «شبکه» page).
  String publicUrl = '';
  bool reachable = false;
  bool tsInstalled = true;
  bool tsLoggedIn = true;
  int pending = 0;
  TunnelOutcome enableResult = const TunnelOutcome(
    ok: true,
    url: 'https://payesh.school.ts.net',
  );

  PublicAccess get _public => PublicAccess(
    publicUrl: publicUrl,
    installed: tsInstalled,
    loggedIn: tsLoggedIn,
  );

  @override
  Future<NetworkState> network({bool force = false}) async {
    await _gate(force ? 'network-force' : 'network');
    return NetworkState(
      publicUrl: publicUrl,
      lanUrls: const ['http://192.168.1.5:8080'],
      probe: TunnelProbe(
        configured: publicUrl.isNotEmpty,
        reachable: publicUrl.isNotEmpty && reachable,
        latencyMs: reachable ? 120 : null,
        sameServer: reachable ? true : null,
        error: reachable ? '' : 'timeout',
      ),
      public: _public,
    );
  }

  @override
  Future<void> saveNetwork(String url) async {
    await _gate('network-save');
    if (url.isNotEmpty && !url.startsWith('https://')) {
      throw const AdminFailure(
        AdminError.unknown,
        'آدرس باید با https:// شروع شود',
      );
    }
    publicUrl = url;
  }

  @override
  Future<PublicAccess> tunnel() async {
    await _gate('tunnel');
    return _public;
  }

  @override
  Future<TunnelOutcome> tunnelAction(String action) async {
    await _gate('tunnel-$action');
    if (action == 'enable' && enableResult.ok) {
      publicUrl = enableResult.url;
      reachable = true;
    }
    if (action == 'off') {
      publicUrl = '';
      reachable = false;
    }
    return action == 'enable' ? enableResult : const TunnelOutcome(ok: true);
  }

  @override
  Future<int> outboxCheck({bool drain = false}) async {
    await _gate(drain ? 'outbox-drain' : 'outbox');
    if (drain) pending = 0;
    return pending;
  }
}
