import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:payesh_core/io.dart' show Directory;
import 'package:payesh_owner_api/payesh_owner_api.dart';
import 'package:payesh_secure/payesh_secure.dart';
import 'package:payesh_ui/payesh_ui.dart';

import 'backup/backup_engine.dart';
import 'guard/guard_engine.dart';
import 'helper/helper_card.dart';
import 'helper/helper_service.dart';
import 'infra/arch_card.dart';
import 'infra/connect_modes_card.dart';
import 'infra/infra_card.dart';
import 'infra/server_panel.dart';
import 'local/acct_connect.dart';
import 'local/connect_bundle.dart';
import 'local/local_account.dart';
import 'local/local_platform.dart';
import 'local/local_screens.dart';
import 'local/s3_client.dart';
import 'local/settings_page.dart';
import 'monitor/live_monitor.dart';
import 'platform.dart';
import 'schools/login_methods_section.dart';
import 'schools/school_registry.dart';
import 'shell.dart';
import 'status/status_lights.dart';

import 'update/update_card.dart';
import 'update/update_service.dart';
import 'power/activity.dart';
import 'power/processing_card.dart';

/// Root of the native owner app: server origin → password + TOTP login → panel.
class OwnerApp extends StatefulWidget {
  const OwnerApp({
    super.key,
    required this.store,
    required this.httpFactory,
    this.now,
    this.secure,
    this.s3Factory,
    this.pbkdf2Iterations = defaultPbkdf2Iterations,
    this.platformS3Factory,
    this.endpointChecker,
    this.helper,
    this.updater,
    this.openUrl,
    this.whatsNew,
    this.dbAutoCheck = true,
    this.metricsFetcher,
    this.backupDir,
    this.connectBases,
    this.acctHasher,
  });

  /// ردیف ۱۷۰: پایه‌های «بستهٔ اتصال» (payeshschool.ir اول). با ورود مالک روی دستگاه تازه،
  /// دیتابیس از بستهٔ مهرشده با شناسه + رمز + کد خودکار تنظیم می‌شود و روی دستگاهِ وصل، بسته
  /// تازه نوشته می‌شود. null (آزمون‌ها) = خاموش.
  final List<String>? connectBases;

  /// ردیف ۱۹۸-U3: هش PBKDF2 بستهٔ حساب (آزمون‌ها سریع/هم‌زمان؛ پیش‌فرض Isolate).
  final AcctHasher? acctHasher;

  /// خواندن /metrics سرورها در پایش زنده (پیش‌فرض: درخواست واقعی).
  final MetricsFetcher? metricsFetcher;

  /// پوشهٔ پشتیبان دیتابیس روی دیسک همین سیستم (ردیف ۱۵۵)؛ null ⇒ فقط روی دیتابیس.
  final Future<Directory?> Function()? backupDir;

  /// سنجش خودکار دیتابیس (آغاز، دوره‌ای، پس از ذخیرهٔ تنظیمات) و پایش زندهٔ زیرساخت در
  /// داشبورد. false فقط در آزمون‌هایی که پاسخ‌های اسکریپتی دارند؛ لمس چراغ همیشه کار می‌کند.
  final bool dbAutoCheck;

  /// باز کردن نشانی بیرونی (اندروید: دانلود APK تازه). null ⇒ بی‌اثر.
  final Future<void> Function(Uri url)? openUrl;

  final SettingsStore store;
  final OwnerHttp Function() httpFactory;
  final DateTime Function()? now;

  /// انبار امن دستگاه. اگر داده شود (برنامهٔ نصب‌شده): ورود محلی بدون اینترنت ⇒ کل برنامه با
  /// صفحهٔ «تنظیمات» (دیتابیس + سرور پلتفرم). نشست تا «خروج» می‌ماند. بدون آن: فقط حالت سرور.
  final SecureStore? secure;

  /// ردیف ۱۷۹: نسخهٔ «دیده‌شده» برای پنجرهٔ «چه چیزهایی تازه است؟» (فقط برنامهٔ نصب‌شده).
  final WhatsNewStore? whatsNew;
  final S3Transport Function()? s3Factory;
  final int pbkdf2Iterations;

  /// اتصال «سرور مستقل» همین دستگاه به صندوقچه (پیش‌فرض: همان [s3Factory]).
  final S3Transport Function()? platformS3Factory;

  /// بررسی سلامت Endpointهای زیرساخت (پیش‌فرض: بررسی واقعی از همین دستگاه).
  final EndpointChecker? endpointChecker;

  /// سرور کمکیِ همین دستگاه (پیش‌فرض روشن؛ main.dart می‌سازد). null ⇒ بدون سرور کمکی.
  final OwnerHelperService? helper;

  /// به‌روزرسانی درجای برنامه (فقط تغییرات). null ⇒ بدون بخش به‌روزرسانی.
  final OwnerUpdater? updater;

  @override
  State<OwnerApp> createState() => _OwnerAppState();
}

class _OwnerAppState extends State<OwnerApp> {
  bool _loading = true;
  Uri? _origin;
  OwnerApi? _api;
  ThemeMode _theme = ThemeMode.system;
  String? _loginNotice;
  bool _changingServer = false;
  LocalAuth? _localAuth;
  LocalAccountRecord? _account;
  String? _localError;
  String? _localNotice;
  bool _localSignedIn = false;
  final _nav = GlobalKey<NavigatorState>();

  /// سرور مستقل همین دستگاه: بدون سرور پلتفرم، همهٔ بخش‌ها از این خوانده می‌شوند.
  LocalPlatform? _platform;
  OwnerApi? _localApi;

  /// چراغ دیتابیس: سنجش دوره‌ای + وصل شدن خودکار.
  DbMonitor? _dbMonitor;

  /// ردیف ۱۹۸-U3: بستهٔ حساب مالک (انتشار روی دستگاه دارای تنظیم، یافتن روی دستگاه تازه).
  AcctConnector? _acctConn;
  AcctConnector? get _acct {
    final secure = widget.secure;
    final bases = widget.connectBases;
    if (secure == null || bases == null || bases.isEmpty) return null;
    return _acctConn ??= AcctConnector(
      secure: secure,
      transport: widget.s3Factory ?? IoS3Transport.new,
      bases: bases,
      now: _now,
      hasher: widget.acctHasher,
    );
  }

  Timer? _acctTimer;
  bool _acctBusy = false;
  bool _acctAskedPassword = false;

  /// بی‌رمز و در پس‌زمینه: تنظیم هست ⇒ بسته را (فقط اگر نبود/فرق داشت) منتشر کن؛
  /// تنظیم نیست ⇒ از بسته بخوان. هر ۱۰ دقیقه و با هر باز شدن پنل.
  Future<void> _syncAcct() async {
    final acct = _acct;
    final rec = _account;
    final secure = widget.secure;
    if (acct == null || rec == null || secure == null || _acctBusy) return;
    if (!_localSignedIn) return;
    _acctBusy = true;
    try {
      final cur = await S3Settings.load(secure);
      if (cur != null && cur.bucket.isNotEmpty) {
        await acct.publishIfChanged(cur, rec);
        return;
      }
      final r = await acct.tryWithRecord(rec);
      if (!mounted) return;
      if (r == AcctOutcome.connected) {
        _afterAcctConnected();
      } else if (r == AcctOutcome.needsPassword && !_acctAskedPassword) {
        // تنظیم دیتابیس آماده است ولی این دستگاه حسابش را پیش از انتشار بسته ساخته:
        // یک بار ورود با رمز ⇒ اتصال خودکار و از آن پس بی‌رمز.
        _acctAskedPassword = true;
        setState(() {
          _localSignedIn = false;
          _localNotice = 'دیتابیس آمادهٔ اتصال خودکار است: یک بار با همان شناسه، رمز و کدِ پنل مالک رایانه وارد شوید تا بی‌هیچ تعریف سرور یا دیتابیسی وصل شود.';
        });
      }
    } on Object {
      // بی‌اینترنت: ۱۰ دقیقهٔ دیگر دوباره
    } finally {
      _acctBusy = false;
    }
  }

  void _afterAcctConnected() {
    unawaited(widget.helper?.reload());
    unawaited(_dbMonitor?.refresh());
    if (!mounted) return;
    setState(
      () => _localNotice =
          'دیتابیس خودکار وصل شد — نیازی به تعریف سرور یا وارد کردن کلید نبود.',
    );
  }

  /// مدارس، درخواست ثبت‌نام و اشتراک در صندوقچه (ردیف ۱۴۵).
  SchoolRegistry? _schoolsReg;
  SchoolRegistry? get _schools {
    final secure = widget.secure;
    if (secure == null) return null;
    return _schoolsReg ??= SchoolRegistry(
      secure: secure,
      s3Factory:
          widget.platformS3Factory ?? widget.s3Factory ?? IoS3Transport.new,
      now: _now,
    );
  }

  /// پشتیبان کامل و خودکار دیتابیس (ردیف ۱۵۵): هر ۱۵ دقیقه، افزایشی، دیسک + دیتابیس.
  OwnerBackupEngine? _backupEngine;
  OwnerBackupEngine? get _backup {
    final secure = widget.secure;
    if (secure == null) return null;
    var b = _backupEngine;
    if (b == null) {
      b = _backupEngine = OwnerBackupEngine(
        secure: secure,
        // بدون جعلی ⇒ انتقال بدنهٔ کامل خود موتور (نه IoS3Transport پیش‌فرض)
        s3Factory: widget.platformS3Factory ?? widget.s3Factory,
        localRoot: widget.backupDir,
        policy: widget.helper?.policy,
        now: _now,
      );
      if (widget.dbAutoCheck) b.start();
    }
    return b;
  }

  /// موتور هوشمند مالک (ردیف ۱۵۴): هر دقیقه بررسی، رفع خودکار، گزارش تراکنش مشکوک.
  GuardEngine? _guardEngine;
  GuardEngine? get _guard {
    final secure = widget.secure;
    if (secure == null) return null;
    var g = _guardEngine;
    if (g == null) {
      g = _guardEngine = GuardEngine(
        secure: secure,
        registry: _schools,
        helper: widget.helper,
        backup: _backup,
        onDbTrouble: () async => _dbMonitor?.refresh(),
        now: _now,
      );
      if (widget.dbAutoCheck) g.start();
    }
    return g;
  }

  /// پایش زندهٔ زیرساخت در داشبورد (فقط وقتی داشبورد باز است کار می‌کند).
  LiveMonitor? _live;
  LiveMonitor? get _liveMonitor {
    if (!widget.dbAutoCheck) return null;
    final secure = widget.secure;
    final helper = widget.helper;
    return _live ??= LiveMonitor(
      enabled: helper == null
          ? null
          : (id) => helper.policy.value.serviceOn(id),
      db: secure == null
          ? null
          : DbSource(
              settings: () async {
                try {
                  final s = await S3Settings.load(secure);
                  return s == null || s.bucket.isEmpty ? null : s;
                } on SecureStoreException {
                  return null;
                } on FormatException {
                  return null;
                }
              },
              transport: widget.s3Factory ?? IoS3Transport.new,
              store: secure,
            ),
      checker: widget.endpointChecker,
      fetcher: widget.metricsFetcher,
      now: widget.now,
      backgroundJob: helper?.runLocalJob,
    );
  }

  void _openLocalPlatform(String loginId) {
    final p = _platform ??= LocalPlatform(
      secure: widget.secure!,
      s3Factory:
          widget.platformS3Factory ?? widget.s3Factory ?? IoS3Transport.new,
      now: _now,
      checker: widget.endpointChecker,
    );
    final api = _localApi ??= OwnerApi(
      origin: Uri.parse('https://local.payesh.invalid'),
      http: p,
      now: _now,
    );
    api.onUnauthorized = () {
      if (!mounted || !_localSignedIn) return;
      setState(() => api.restoreSession(p.signIn(loginId)));
    };
    api.restoreSession(p.signIn(loginId));
    if (_dbMonitor == null) {
      final m = _dbMonitor = DbMonitor(probe: p.probe, updates: p.syncChanges);
      if (widget.dbAutoCheck) {
        p.backgroundProbe = true;
        m.start();
      }
    }
    if (widget.dbAutoCheck || widget.acctHasher != null) {
      _acctTimer ??= Timer.periodic(
        const Duration(minutes: 10),
        (_) => unawaited(_syncAcct()),
      );
      Future<void>.delayed(Duration.zero, _syncAcct);
    }
  }

  void _closeLocalPlatform() {
    _platform?.signOut();
    _localApi?.signOut();
    _dbMonitor?.dispose();
    _dbMonitor = null;
  }

  /// Session over: close every dialog / sheet above the home screen.
  void _closeRoutes() => _nav.currentState?.popUntil((r) => r.isFirst);

  DateTime _now() => (widget.now ?? DateTime.now)();

  Timer? _updateTimer;
  Timer? _applyRetry;
  PacedTimer? _updateEvery;
  AppLifecycleListener? _life;

  /// ردیف ۱۷۷: هر کلید = فعالیت مالک (آهنگ عادیِ تازه‌سازی‌ها برمی‌گردد).
  bool _onKey(KeyEvent e) {
    OwnerActivity.instance.markInteraction();
    return false;
  }

  @override
  void initState() {
    super.initState();
    // ردیف ۱۷۷: پنجرهٔ کوچک‌شده/پنهان ⇒ تازه‌سازی‌ها خاموش؛ برگشت ⇒ یک بار فوری
    _life = AppLifecycleListener(
      onHide: () => OwnerActivity.instance.setVisible(false),
      onShow: () => OwnerActivity.instance.setVisible(true),
    );
    HardwareKeyboard.instance.addHandler(_onKey);
    _load();
    final u = widget.updater;
    if (u != null) {
      u.readLastApply();
      // ردیف ۱۹۸-U2: به‌روزرسانی خودکار و پنهان — ۱۰ ثانیه پس از باز شدن و بعد هر ۱۰ دقیقه
      // بررسی ⇐ دریافت ⇐ نصب (اندروید بی‌صفحه؛ ویندوز فقط وقتی مالک ۹۰ ثانیه کاری نکرده).
      // پیش‌تر فقط «بررسی» بود و تا مالک «نصب» را لمس نمی‌کرد هیچ اتفاقی نمی‌افتاد.
      UserIdle.ensure();
      bool idle() => UserIdle.idleFor >= const Duration(seconds: 90);
      Future<void> run() async {
        await u.autoUpdate(idle: idle);
        _applyRetry?.cancel();
        if (u.phase == UpdatePhase.staged) {
          _applyRetry = Timer.periodic(const Duration(minutes: 1), (t) {
            if (u.phase != UpdatePhase.staged) {
              t.cancel();
            } else if (idle()) {
              unawaited(u.applyAndRestart());
            }
          });
        }
      }

      _updateTimer = Timer(const Duration(seconds: 10), () {
        u.readLastApply();
        unawaited(run());
        _updateEvery = PacedTimer.periodic(
          const Duration(minutes: 10),
          () => unawaited(run()),
          idleEvery: const Duration(minutes: 10),
          background: true,
          wakeRefresh: false,
        );
      });
    }
  }

  Future<void> _load() async {
    final o = normalizeOrigin(await widget.store.read('origin'));
    final t = await widget.store.read('theme');
    final secure = widget.secure;
    if (secure != null) {
      // سرور کمکی مستقل از ورود: تا برنامه باز است کار می‌کند
      unawaited(widget.helper?.init());
      final auth = LocalAuth(
        secure,
        now: _now,
        iterations: widget.pbkdf2Iterations,
      );
      _localAuth = auth;
      try {
        final rec = await auth.load();
        _account = rec;
        if (rec != null && await auth.hasSession(rec)) {
          _localSignedIn = true;
          _openLocalPlatform(rec.loginId);
          _savedServerToken = await secure.read(LocalAccountKeys.serverSession);
        }
      } on SecureStoreException {
        _localError = 'حساب محلی خوانده نشد (انبار امن سیستم پاسخ نداد). برنامه را دوباره باز کنید یا حساب را از نو تعریف کنید.';
      } on FormatException {
        _localError = 'اطلاعات حساب محلی خراب است. با «فراموشی رمز / تعریف دوباره» حساب را از نو بسازید.';
      }
    }
    if (!mounted) return;
    setState(() {
      _theme = PayeshThemeMode.parse(t);
      _loading = false;
      if (o != null) _connect(o);
      final tok = _savedServerToken;
      if (tok != null && _api != null) _api!.restoreSession(tok);
      _savedServerToken = null;
    });
  }

  String? _savedServerToken;

  bool get _localMode => widget.secure != null;

  void _connect(Uri origin) {
    _api?.close();
    _origin = origin;
    _api = OwnerApi(
      origin: origin,
      http: widget.httpFactory(),
      now: _now,
      onUnauthorized: () {
        if (!mounted) return;
        _closeRoutes();
        if (_localMode) {
          _forgetServerToken();
          setState(() {});
          return;
        }
        setState(() => _loginNotice = ownerErrors['unauthorized']);
      },
    );
  }

  void _forgetServerToken() {
    widget.secure?.delete(LocalAccountKeys.serverSession).ignore();
  }

  Future<void> _saveOrigin(Uri origin) async {
    await widget.store.write('origin', originText(origin));
    if (_localMode) _forgetServerToken();
    if (!mounted) return;
    setState(() {
      _connect(origin);
      _changingServer = false;
      _loginNotice = null;
    });
  }

  Future<void> _cycleTheme() async {
    final next = PayeshThemeMode.next(_theme);
    setState(() => _theme = next);
    await widget.store.write(
      'theme',
      next == ThemeMode.system ? null : next.name,
    );
  }

  void _signOut() {
    _closeRoutes();
    _api?.signOut();
    setState(() => _loginNotice = 'از پنل خارج شدید.');
  }

  /// ردیف ۱۷۰: اتصال خودکار دیتابیس پنل مالک (بهترین تلاش، در پس‌زمینه).
  Future<void> _autoConnect(String id, String pw, String code) async {
    final secure = widget.secure;
    final bases = widget.connectBases;
    if (secure == null || bases == null || bases.isEmpty) return;
    final t = (widget.s3Factory ?? IoS3Transport.new)();
    try {
      final cur = await S3Settings.load(secure);
      final acct = _acct;
      if ((cur == null || cur.bucket.isEmpty) && acct != null) {
        final rec = await acct.tryWithPassword(id, pw, code);
        if (rec != null) {
          _account = rec;
          _afterAcctConnected();
          return;
        }
      }
      if (cur != null && cur.bucket.isNotEmpty && acct != null) {
        final rec = _account;
        if (rec != null) await acct.publishIfChanged(cur, rec);
      }
      if (cur == null || cur.bucket.isEmpty) {
        final found = await discoverOwnerDatabase(
          t,
          login: id,
          password: pw,
          code: code,
          bases: bases,
        );
        if (found == null) return;
        await found.save(secure);
        unawaited(widget.helper?.reload());
        if (mounted) {
          setState(
            () => _localNotice =
                'دیتابیس خودکار وصل شد (${found.bucket}) — نیازی به وارد کردن کلید نبود.',
          );
        }
      } else {
        await publishConnectBundle(
          s: cur,
          t: t,
          kind: 'owner',
          login: id,
          password: pw,
          code: code,
          now: widget.now,
        );
      }
    } on Object {
      // بی‌اینترنت یا بی‌بسته: تنظیم دستی در «تنظیمات» هنوز هست
    } finally {
      t.close();
    }
  }

  Future<String?> _createLocal(String id, String pw, String code) async {
    final auth = _localAuth!;
    try {
      final rec = await auth.create(loginId: id, password: pw, code: code);
      await auth.saveSession(rec);
      unawaited(_autoConnect(id, pw, code));
      if (!mounted) return null;
      setState(() {
        _account = rec;
        _localError = null;
        _localSignedIn = true;
        _openLocalPlatform(rec.loginId);
      });
      return null;
    } on SecureStoreException {
      return 'ذخیرهٔ امن حساب روی این دستگاه ممکن نشد.';
    }
  }

  FutureOr<String?> _loginLocal(String id, String pw, String code) {
    final rec = _account;
    if (rec == null) return _localError;
    final auth = _localAuth!;
    final r = auth.login(rec, loginId: id, password: pw, code: code);
    if (r.ok) {
      auth.saveSession(rec).ignore();
      unawaited(_autoConnect(id, pw, code));
      setState(() {
        _localSignedIn = true;
        _localNotice = null;
        _openLocalPlatform(rec.loginId);
      });
      return null;
    }
    // ردیف ۱۹۸-U3: حساب این دستگاه پیش‌تر (با شناسه/رمز دیگری) ساخته شده؛ اگر همین
    // شناسه + رمز + کد، بستهٔ حساب پنل مالک رایانه را باز کند، همان حساب این دستگاه
    // می‌شود و دیتابیس بی‌هیچ تعریف سروری وصل است.
    final acct = _acct;
    if (acct == null || auth.locked || id.trim().isEmpty) return r.error;
    return _loginViaBundle(acct, auth, id, pw, code, r.error);
  }

  Future<String?> _loginViaBundle(
    AcctConnector acct,
    LocalAuth auth,
    String id,
    String pw,
    String code,
    String? fail,
  ) async {
    final LocalAccountRecord? fresh;
    try {
      fresh = await acct.tryWithPassword(id, pw, code);
    } on Object {
      return fail;
    }
    if (fresh == null || !mounted) return fail;
    auth.clearFailures();
    await auth.saveSession(fresh);
    if (!mounted) return null;
    _closeLocalPlatform();
    _platform = null;
    _localApi = null;
    setState(() {
      _account = fresh;
      _localSignedIn = true;
      _localError = null;
      _openLocalPlatform(fresh!.loginId);
    });
    _afterAcctConnected();
    return null;
  }

  Future<void> _resetLocal() async {
    try {
      await _localAuth!.reset();
      await S3Settings.clear(widget.secure!);
      unawaited(widget.helper?.reload());
      // بدون رمز نباید به داده‌های قبلی پنل رسید: نسخهٔ این دستگاه هم پاک می‌شود
      // (نسخهٔ آروان فقط با کلیدهای دیتابیس دوباره خوانده می‌شود)
      await widget.secure!.delete(platformStateKey);
      _closeLocalPlatform();
      _platform = null;
      _localApi = null;
    } on SecureStoreException {
      if (!mounted) return;
      setState(() => _localError = 'پاک کردن حساب محلی ممکن نشد.');
      return;
    }
    if (!mounted) return;
    setState(() {
      _account = null;
      _localError = null;
      _localSignedIn = false;
    });
  }

  /// «خروج»: نشست محلی و نشست سرور پاک می‌شوند؛ دفعهٔ بعد ورود لازم است.
  Future<void> _signOutLocal() async {
    _closeRoutes();
    _api?.signOut();
    _closeLocalPlatform();
    try {
      await _localAuth!.clearSession();
    } on SecureStoreException {
      // نشست در حافظه بسته شد؛ پاک نشدن فایل فقط یعنی دفعهٔ بعد باز می‌ماند
    }
    if (!mounted) return;
    setState(() {
      _localSignedIn = false;
      _localNotice = 'از پنل خارج شدید.';
    });
  }

  Future<String?> _serverLogin(String id, String pw, String totp) async {
    final api = _api;
    if (api == null) return 'اول نشانی سرور را ذخیره کنید.';
    final r = await api.login(loginId: id, password: pw, totp: totp);
    final tok = r.session?.token;
    if (tok != null) {
      try {
        await widget.secure!.write(LocalAccountKeys.serverSession, tok);
      } on SecureStoreException {
        // نشست سرور فقط تا بستن برنامه می‌ماند
      }
    }
    if (mounted) setState(() {});
    return r.ok ? null : r.error;
  }

  void _serverDisconnect() {
    _api?.signOut();
    _forgetServerToken();
    setState(() {});
  }

  Widget _localHome() {
    if (_account == null && _localError == null) {
      return LocalSetupScreen(
        onCreate: _createLocal,
        themeButton: _themeButton,
      );
    }
    if (!_localSignedIn) {
      return LocalLoginScreen(
        onLogin: _loginLocal,
        onReset: _resetLocal,
        themeButton: _themeButton,
        notice: _localError ?? _localNotice,
      );
    }
    final api = _api;
    // سرور پلتفرم فقط اگر واقعاً وارد آن شده باشید؛ وگرنه سرور مستقل همین دستگاه
    final onServer = api?.session != null;
    return OwnerShell(
      key: const Key('local-shell'),
      api: onServer ? api : _localApi,
      badge: onServer ? null : 'سرور مستقل',
      now: _now,
      themeButton: _themeButton,
      onSignOut: _signOutLocal,
      // ردیف ۱۷۲: «پردازش کمکی (همین سیستم)» در داشبورد هم، سمت چپ کنار «پایش زنده» دیتابیس
      dashSide: widget.helper == null
          ? null
          : HelperCard(
              key: const Key('dash-helper-card'),
              service: widget.helper!,
              now: widget.now,
              compact: true,
            ),
      // ردیف ۱۶۴: «زیرساخت» = راست: مدل پردازش (حالت معماری)؛ چپ: تعریف سرور، تعریف دیتابیس و
      // کلیدهای زیرساخت و سرور کمکی. فهرست ارائه‌دهنده‌ها/سرویس‌ها/Endpointها/عدد دستی حذف شد.
      // ردیف ۱۶۵: زیر مدل پردازش، «حالت اتصال» (راه رسیدن کاربران بیرون از مدرسه)
      infraTop: Column(
        key: const Key('infra-right'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.helper != null)
            ArchCard(
              policy: widget.helper!.policy,
              router: widget.helper!.router,
              margin: const EdgeInsets.fromLTRB(16, 16, 16, 0),
            ),
          // ردیف ۱۷۷: توقف پردازش / سقف درصد CPU برای همهٔ سیستم‌ها
          if (widget.helper != null)
            ProcessingCard(
              policy: widget.helper!.policy,
              margin: const EdgeInsets.fromLTRB(16, 16, 16, 0),
            ),
          ConnectModesCard(
            secure: widget.secure!,
            transportFactory: widget.s3Factory ?? IoS3Transport.new,
            now: widget.now,
            autoLoad: widget.dbAutoCheck,
            margin: const EdgeInsets.all(16),
          ),
        ],
      ),
      infraSide: Padding(
        key: const Key('infra-side'),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ServerDefinitionPanel(
              secure: widget.secure!,
              transportFactory: widget.s3Factory ?? IoS3Transport.new,
              policy: widget.helper?.policy,
              openUrl: widget.openUrl,
              now: widget.now,
              autoLoad: widget.dbAutoCheck,
            ),
            const SizedBox(height: 16),
            DatabaseSettingsPanel(
              secure: widget.secure!,
              transportFactory: widget.s3Factory ?? IoS3Transport.new,
              now: widget.now,
              platform: _platform,
              onChanged: () {
                unawaited(widget.helper?.reload());
                if (widget.dbAutoCheck) unawaited(_dbMonitor?.refresh());
              },
            ),
            const SizedBox(height: 16),
            // کلیدهای روشن/خاموش هر زیرساخت با چراغ وضعیت (ردیف ۱۳۱)؛ بدون فهرست سرویس‌های قدیمی
            InfraCard(
              key: const Key('infra-card-top'),
              helper: widget.helper,
              db: _dbMonitor,
              now: widget.now,
            ),
            if (widget.helper != null) ...[
              const SizedBox(height: 16),
              HelperCard(service: widget.helper!, now: widget.now),
            ],
          ],
        ),
      ),
      dbLight: _dbMonitor == null ? null : DbLight(monitor: _dbMonitor!),
      monitor: _liveMonitor,
      schools: _schools,
      router: widget.helper?.router,
      guard: _guard,
      backup: _backup,
      updateLight: widget.updater == null
          ? null
          : UpdateLight(
              updater: widget.updater!,
              openUrl: widget.openUrl,
              audience: NoteAudience.owner,
            ),
      settings: OwnerSettingsPage(
        extra: [
          if (widget.updater != null) UpdateCard(updater: widget.updater!),
          // ردیف ۱۶۰: روش ورود اول کاربران و پنل پیامکِ کل سامانه
          if (_schools != null) LoginMethodsSection(registry: _schools!),
          // «پایش ناوگان»: در حالت مستقل، نشانی سرویس پایش و توکن مالک (انبار امن).
          if (_localMode)
            MonitorSettingsPanel(
              secure: widget.secure!,
              onChanged: () => setState(() {}),
            ),
        ],
        server: ServerSettingsPanel(
          key: ValueKey('srv-${_origin ?? ''}'),
          origin: _origin,
          session: api?.session,
          onSaveOrigin: _saveOrigin,
          onLogin: _serverLogin,
          onDisconnect: _serverDisconnect,
        ),
      ),
    );
  }

  @override
  void dispose() {
    _updateTimer?.cancel();
    _applyRetry?.cancel();
    _updateEvery?.cancel();
    _life?.dispose();
    HardwareKeyboard.instance.removeHandler(_onKey);
    _acctTimer?.cancel();
    _dbMonitor?.dispose();
    _live?.dispose();
    _guardEngine?.dispose();
    _backupEngine?.dispose();
    _api?.close();
    super.dispose();
  }

  /// فقط آیکن (نام پوسته در راهنمای شناور).
  Widget get _themeButton => IconButton(
    key: const Key('theme'),
    tooltip: payeshThemeLabels[_theme],
    icon: Icon(payeshThemeIcons[_theme]),
    onPressed: _cycleTheme,
  );

  @override
  Widget build(BuildContext context) {
    final Widget home;
    final api = _api;
    if (_loading) {
      home = const Scaffold(body: Center(child: CircularProgressIndicator()));
    } else if (_localMode) {
      home = _localHome();
    } else if (api == null || _changingServer) {
      home = OriginScreen(
        initial: _origin == null ? '' : originText(_origin!),
        onSave: _saveOrigin,
        onCancel: api == null
            ? null
            : () => setState(() => _changingServer = false),
      );
    } else if (api.session == null) {
      home = LoginScreen(
        api: api,
        notice: _loginNotice,
        themeButton: _themeButton,
        onSignedIn: () => setState(() => _loginNotice = null),
        onChangeServer: () => setState(() => _changingServer = true),
      );
    } else {
      home = OwnerShell(
        api: api,
        now: _now,
        themeButton: _themeButton,
        onSignOut: _signOut,
        monitor: _liveMonitor,
        schools: _schools,
      );
    }
    // ردیف ۱۷۷: هر لمس/کلیک = فعالیت مالک (بدون گرفتن رویداد از ویجت‌ها)
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (_) => OwnerActivity.instance.markInteraction(),
      child: PayeshMaterialApp(
        navigatorKey: _nav,
        // ردیف ۱۷۹: طرح «مینیمال حرفه‌ای» (انتخاب مالک) با پوستهٔ روشن / تاریک / سیستم
        look: PayeshLook.quicklook,
        title: 'پنل مالک پایش',
        themeMode: _theme,
        // ردیف ۱۷۹: پس از هر به‌روزرسانی یک‌بار «چه چیزهایی تازه است؟»
        home: WhatsNewGate(
          store: widget.whatsNew,
          audience: NoteAudience.owner,
          appVersion: widget.updater?.channel.version,
          child: home,
        ),
      ),
    );
  }
}

/// First start (or «تغییر سرور»): the owner API origin, validated like the old shells.
class OriginScreen extends StatefulWidget {
  const OriginScreen({
    super.key,
    required this.initial,
    required this.onSave,
    this.onCancel,
  });
  final String initial;
  final Future<void> Function(Uri origin) onSave;
  final VoidCallback? onCancel;

  @override
  State<OriginScreen> createState() => _OriginScreenState();
}

class _OriginScreenState extends State<OriginScreen> {
  late final _c = TextEditingController(text: widget.initial);
  String? _error;

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _save() {
    final o = normalizeOrigin(_c.text);
    if (o == null) {
      setState(
        () => _error = 'نشانی معتبر نیست: فقط https://نام‌سرور[:درگاه] (یا http://127.0.0.1 برای آزمایش محلی)، بدون مسیر.',
      );
      return;
    }
    widget.onSave(o);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('نشانی سرور پنل مالک')),
    body: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 520),
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(PayeshTokens.space4),
          children: [
            const Text(
              'نشانی سرور API پلتفرم (Gateway یا سرور پنل مالک) را وارد کنید. این نشانی فقط روی همین دستگاه نگه داشته می‌شود؛ رمز و نشست هرگز ذخیره نمی‌شوند.',
            ),
            const SizedBox(height: PayeshTokens.space3),
            FieldBox(
              width: kFieldWide,
              child: TextField(
                key: const Key('origin'),
                controller: _c,
                textDirection: TextDirection.ltr,
                keyboardType: TextInputType.url,
                autocorrect: false,
                onChanged: (_) {
                  if (_error != null) setState(() => _error = null);
                },
                decoration: InputDecoration(
                  labelText: 'نشانی سرور',
                  hintText: 'https://owner.example.ir',
                  // row 166: the refused field is outlined red
                  errorText: _error == null ? null : 'نشانی را اصلاح کنید',
                ),
                onSubmitted: (_) => _save(),
              ),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  _error!,
                  key: const Key('origin-error'),
                  style: TextStyle(color: context.tokens.danger),
                ),
              ),
            const SizedBox(height: PayeshTokens.space3),
            Row(
              children: [
                FilledButton(
                  key: const Key('origin-save'),
                  onPressed: _save,
                  child: const Text('ذخیره و ادامه'),
                ),
                if (widget.onCancel != null) ...[
                  const SizedBox(width: 8),
                  TextButton(
                    onPressed: widget.onCancel,
                    child: const Text('انصراف'),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

/// Password + six-digit TOTP (mandatory two-factor, decision D-45). Fail closed.
class LoginScreen extends StatefulWidget {
  const LoginScreen({
    super.key,
    required this.api,
    required this.onSignedIn,
    required this.onChangeServer,
    required this.themeButton,
    this.notice,
  });
  final OwnerApi api;
  final VoidCallback onSignedIn;
  final VoidCallback onChangeServer;
  final Widget themeButton;
  final String? notice;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _id = TextEditingController();
  final _pw = TextEditingController();
  final _totp = TextEditingController();
  String? _error;
  bool _busy = false;

  /// Row 166: the fields a refused sign-in is about (empty ones and the ones it names).
  Map<String, String> _issues = const {};

  void _fix(String k) {
    if (_issues.containsKey(k)) {
      setState(() => _issues = {..._issues}..remove(k));
    }
  }

  @override
  void dispose() {
    _id.dispose();
    _pw.dispose();
    _totp.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final id = _id.text, pw = _pw.text, code = _totp.text;
    _pw.clear();
    _totp.clear();
    setState(() {
      _busy = true;
      _error = null;
    });
    final r = await widget.api.login(loginId: id, password: pw, totp: code);
    if (!mounted) return;
    setState(() => _busy = false);
    if (r.ok) {
      widget.onSignedIn();
    } else {
      setState(() {
        _error = r.error;
        _issues = FieldIssues.guess(r.error ?? '', {
          'login_id': (label: 'شناسه *', value: id),
          'password': (label: 'رمز *', value: pw),
          'totp': (label: 'کد دومرحله‌ای *', value: code),
        });
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final tk = context.tokens;
    final msg = _error ?? widget.notice;
    return Scaffold(
      appBar: AppBar(
        title: const Text('پنل مالک پلتفرم پایش'),
        actions: [widget.themeButton],
      ),
      body: PayeshBackdrop(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              margin: const EdgeInsets.all(PayeshTokens.space4),
              child: AutofillGroup(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.all(PayeshTokens.space4),
                  children: [
                    const Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: PayeshBrandMark(size: 44),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'ورود به پنل مالک',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'این برنامه از برنامهٔ مدرسه جداست. ورود دومرحله‌ای (TOTP) اجباری است.',
                      style: TextStyle(color: tk.muted),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'سرور: ${originText(widget.api.origin)}',
                      key: const Key('login-origin'),
                      textDirection: TextDirection.ltr,
                      style: TextStyle(color: tk.muted, fontSize: 12),
                    ),
                    if (msg != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          msg,
                          key: const Key('login-msg'),
                          style: TextStyle(
                            color:
                                _error != null ||
                                    msg == ownerErrors['unauthorized']
                                ? tk.danger
                                : tk.success,
                          ),
                        ),
                      ),
                    const SizedBox(height: 12),
                    FieldBox(
                      width: kFieldText,
                      child: TextField(
                        key: const Key('login_id'),
                        controller: _id,
                        textDirection: TextDirection.ltr,
                        autofillHints: const [AutofillHints.username],
                        onChanged: (_) => _fix('login_id'),
                        decoration: InputDecoration(
                          labelText: 'شناسهٔ ورود',
                          errorText: _issues['login_id'],
                          errorMaxLines: 2,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    FieldBox(
                      width: kFieldText,
                      child: TextField(
                        key: const Key('password'),
                        controller: _pw,
                        obscureText: true,
                        textDirection: TextDirection.ltr,
                        autofillHints: const [AutofillHints.password],
                        onChanged: (_) => _fix('password'),
                        decoration: InputDecoration(
                          labelText: 'رمز عبور',
                          errorText: _issues['password'],
                          errorMaxLines: 2,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                    FieldBox(
                      width: kFieldTiny,
                      child: TextField(
                        key: const Key('totp'),
                        controller: _totp,
                        textDirection: TextDirection.ltr,
                        keyboardType: TextInputType.number,
                        maxLength: 6,
                        autofillHints: const [AutofillHints.oneTimeCode],
                        onChanged: (_) => _fix('totp'),
                        decoration: InputDecoration(
                          labelText: 'کد دومرحله‌ای ۶ رقمی',
                          errorText: _issues['totp'],
                          errorMaxLines: 2,
                          counterText: '',
                        ),
                        onSubmitted: (_) => _submit(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        FilledButton(
                          key: const Key('login-submit'),
                          onPressed: _busy ? null : _submit,
                          child: _busy
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Text('ورود'),
                        ),
                        const Spacer(),
                        TextButton(
                          key: const Key('change-server'),
                          onPressed: widget.onChangeServer,
                          child: const Text('تغییر سرور'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
