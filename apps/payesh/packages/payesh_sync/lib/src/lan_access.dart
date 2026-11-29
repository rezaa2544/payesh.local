import 'dart:async';
import 'dart:convert';

import 'package:payesh_core/io.dart';

import 'package:payesh_core/payesh_core.dart';
import 'package:payesh_secure/payesh_secure.dart' show SecureStore;

import 'le_trust.dart';
import 'server_admin.dart' show usableLanUrl;
import 'school_access.dart' show SchoolSession, toPersianDigits;

import 'package:payesh_core/net.dart';

/// Row 127 — the school's OWN server on the local network (no cloud Gateway).
///
/// The native app talks to the existing school server (`server/index.js`, usually the
/// headless data service of the school Windows installer) with that server's own login:
/// phone (or national id) + password → `POST /api/auth/login`; the device token it returns
/// is the long-lived credential (kept in the platform secure store) and is rotated by
/// `POST /api/auth/refresh`. Data then flows over the unchanged Sync v1 API
/// (`GET /api/v1/pull`, `POST /api/sync`) through the same durable outbox as the Gateway path.
///
/// Plain `http` is accepted ONLY for addresses that are on the local network (private IPv4
/// ranges, loopback, link-local, IPv6 ULA/link-local, `localhost`, `*.local` and single-label
/// host names). A public address is refused before anything is sent — unless it is `https`
/// (row 163: the school server's own public address, e.g. its Tailscale Funnel name, found in the
/// address-only list of the owner's database; TLS-verified, never plain http).
abstract final class LanServerRules {
  /// Default port of the school server (`PORT` in server/index.js and the installers).
  static const int defaultPort = 8080;

  /// Normalises what the user typed (`192.168.1.10`, `192.168.1.10:8080`,
  /// `http://server.local:8080/`, Persian digits) into a base URI, or null when it is not a
  /// usable local-network address.
  static Uri? parse(String typed) {
    var t = _latinDigits(typed).trim();
    if (t.isEmpty || t.contains(RegExp(r'\s'))) return null;
    if (!t.contains('://')) t = 'http://$t';
    final Uri u;
    try {
      u = Uri.parse(t);
    } on FormatException {
      return null;
    }
    if (u.scheme != 'http' && u.scheme != 'https') return null;
    if (u.userInfo.isNotEmpty || u.host.isEmpty) return null;
    if (u.hasQuery || u.hasFragment) return null;
    if (u.path.isNotEmpty && u.path != '/') return null;
    final port = u.hasPort ? u.port : (u.scheme == 'http' ? defaultPort : 443);
    if (port < 1 || port > 65535) return null;
    final out = Uri(scheme: u.scheme, host: u.host.toLowerCase(), port: port);
    return allowed(out) ? out : null;
  }

  /// True for a base URI the LAN client may talk to (see the class comment).
  static bool allowed(Uri u) {
    if (u.scheme != 'http' && u.scheme != 'https') return false;
    if (!u.hasAuthority || u.host.isEmpty || u.userInfo.isNotEmpty) {
      return false;
    }
    return u.scheme == 'https' || isLocalHost(u.host);
  }

  /// Host on the local network (never a public internet address).
  static bool isLocalHost(String rawHost) {
    final host = rawHost.toLowerCase();
    if (host == 'localhost' || host.endsWith('.local')) return true;
    final ip = InternetAddress.tryParse(host);
    if (ip == null) {
      // A single-label name (e.g. `school-server`) only resolves inside the LAN.
      return RegExp(r'^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$').hasMatch(host);
    }
    final b = ip.rawAddress;
    if (ip.type == InternetAddressType.IPv4) {
      return b[0] == 10 ||
          b[0] == 127 ||
          (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
          (b[0] == 192 && b[1] == 168) ||
          (b[0] == 169 && b[1] == 254);
    }
    if (ip.isLoopback) return true;
    return (b[0] & 0xfe) == 0xfc || // fc00::/7 unique local
        (b[0] == 0xfe && (b[1] & 0xc0) == 0x80); // fe80::/10 link-local
  }

  /// The server runs on this very computer (`localhost`, 127/8, ::1).
  static bool isLoopbackHost(String rawHost) {
    final h = rawHost.toLowerCase();
    if (h == 'localhost') return true;
    final ip = InternetAddress.tryParse(h);
    return ip != null && ip.isLoopback;
  }

  /// Stable school code of a LAN server for the device-owner claim and the saved account
  /// (`lan-` + the server's instance id, else its host), matching `SchoolAccessRules.school`.
  static String schoolCode(Uri server, String? instance) {
    final src = (instance != null && instance.trim().isNotEmpty)
        ? instance
        : '${server.host}-${server.port}';
    var c = src.toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), '-');
    c = c.replaceAll(RegExp('^-+|-+\$'), '');
    if (c.isEmpty) c = 'server';
    final code = 'lan-$c';
    return code.length > 40
        ? code.substring(0, 40).replaceAll(RegExp(r'-+$'), '')
        : code;
  }

  static String _latinDigits(String s) {
    const fa = '۰۱۲۳۴۵۶۷۸۹';
    const ar = '٠١٢٣٤٥٦٧٨٩';
    final b = StringBuffer();
    for (final r in s.runes) {
      final ch = String.fromCharCode(r);
      final i = fa.indexOf(ch);
      final j = ar.indexOf(ch);
      b.write(i >= 0 ? '$i' : (j >= 0 ? '$j' : ch));
    }
    return b.toString();
  }

  /// Phone / national id as the server normalises it (digits only, Persian digits allowed).
  /// Row 145: a Latin user name (the manager of a school the owner created, or of an approved
  /// registration request) is kept as a lower-case user name, as `server/auth.js` does.
  static String normalizeLogin(String typed) {
    final t = _latinDigits(typed).trim();
    if (RegExp('[A-Za-z]').hasMatch(t)) return t.toLowerCase();
    return t.replaceAll(RegExp('[^0-9]'), '');
  }

  /// User name of a school manager (server/auth.js `USERNAME_RE`). Row 166: the owner's rule
  /// "lower-case Latin, starts with a letter" is gone — any 3–32 of a-z 0-9 . _ - @, digits only
  /// too (the default user name is the manager's mobile, e.g. 09142869505).
  static final RegExp usernameRe = RegExp(r'^[a-z0-9._@-]{3,32}$');

  /// Web `digitsOnly` (client/app.js): Persian / Arabic digits → Latin; everything that is not
  /// a digit (spaces, dashes, letters) is dropped. Used by the setup and claim forms, which only
  /// take a mobile number.
  static String digitsOnly(String typed) =>
      _latinDigits(typed).replaceAll(RegExp('[^0-9]'), '');

  /// Web `doSetup` / `doClaim`: the manager's mobile is exactly 11 digits.
  static const String mobileRuleFa = 'شمارهٔ همراه باید ۱۱ رقم باشد';

  /// Web `doLogin`: digits are a numeric user name (row 166: 3–32 digits, e.g. the mobile), a
  /// mobile (11) or a national id (10); the server tries them in that order.
  static const String loginDigitsRuleFa =
      'نام کاربری، شمارهٔ همراه یا کد ملی را درست بنویسید (دست‌کم ۳ رقم)';

  /// Numeric user name (server/auth.js `USERCODE_RE`, row 166: 3–32 digits).
  static final RegExp userCodeRe = RegExp(r'^\d{3,32}$');

  /// Row 160: mobile number of the SMS login — 11 digits starting with 09 (Persian digits ok).
  static String? mobileProblem(String typed) {
    final d = digitsOnly(typed);
    if (d.isEmpty) return 'شمارهٔ همراه را بنویسید';
    return RegExp(r'^09\d{9}$').hasMatch(d)
        ? null
        : 'شمارهٔ همراه باید ۱۱ رقم و با ۰۹ باشد';
  }

  /// Row 166 user name rule, said the way the owner's school form says it.
  static const String usernameRuleFa =
      'نام کاربری ۳ تا ۳۲ نویسه از حرف انگلیسی، رقم و . _ - @ است (فقط رقم هم درست است)';

  /// Persian letters in the login field: the keyboard is on Persian while typing a user name.
  static const String latinUsernameFa =
      'نام کاربری را با حروف انگلیسی بنویسید (صفحه‌کلید را انگلیسی کنید)';

  /// Why the typed login cannot be sent, or null when it can (web `doLogin` + row 145):
  /// a Latin user name must match [usernameRe]; otherwise only digits count and they must be a
  /// mobile (11) or a national id (10). Nothing is sent while this is not null.
  static String? loginProblem(String typed) {
    final t = _latinDigits(typed).trim();
    if (t.isEmpty) return 'شمارهٔ همراه، کد ملی یا نام کاربری را بنویسید';
    if (RegExp('[A-Za-z]').hasMatch(t)) {
      return usernameRe.hasMatch(t.toLowerCase()) ? null : usernameRuleFa;
    }
    if (RegExp('[\u0600-\u06FF]').hasMatch(t)) return latinUsernameFa;
    final d = digitsOnly(t);
    return userCodeRe.hasMatch(d) ? null : loginDigitsRuleFa;
  }

  /// Something the server can look up: a mobile (11) / national id (10) or a user name.
  static bool validLogin(String typed) => loginProblem(typed) == null;
}

/// Why a LAN step failed. Each kind has exactly one Persian message.
enum LanAccessError {
  /// What was typed is not a local-network address (or not an address at all).
  badAddress,

  /// The address answered, but it is not a Payesh school server.
  notSchoolServer,

  /// No answer at that address (server off, wrong address, other network).
  unreachable,

  /// Wrong phone/password (401 `bad_credentials`) or an inactive account.
  badCredentials,

  /// The account has no password yet — the manager sets one.
  noPassword,

  /// Too many devices for this user (409 `device_limit`).
  deviceLimit,

  /// 429 — wait.
  rateLimited,

  /// The device credential was revoked by the manager, expired or reused — sign in again.
  deviceRevoked,

  /// First setup is still open on this server.
  needsSetup,

  /// First setup is only possible on the server computer itself (headless data service).
  setupLocalOnly,

  /// The server was already set up (someone else finished the setup first).
  alreadySetup,

  /// 426 / api_version_unsupported.
  upgradeRequired,

  /// Row 145 — the owner deactivated this school (p2: deactivation blocks login).
  schoolInactive,

  /// Row 145 — the owner removed this school from the list.
  schoolRemoved,

  /// Row 145 — another server already hosts this school (the owner's list says so).
  hostedElsewhere,

  /// Row 145 — the role needs a subscription and has none (402 `subscription_required`).
  subscriptionRequired,

  /// Row 160 — no SMS panel is linked yet (503 `sms_disabled`).
  smsDisabled,

  /// Row 160 — the SMS code is wrong (or was already used).
  otpInvalid,

  /// Row 160 — the SMS code expired (120 s) or was locked after 5 wrong tries.
  otpExpired,

  /// Row 160 — the SMS panel did not accept the message (502 `sms_send_failed`).
  smsFailed,

  /// Anything else.
  unknown;

  String messageFa([Duration? retryAfter]) => switch (this) {
    badAddress => 'نشانی سرور مدرسه درست نیست — نشانی شبکهٔ محلی مثل ۱۹۲.۱۶۸.۱.۱۰:۸۰۸۰ را بنویسید (نشانی اینترنتی پذیرفته نمی‌شود)',
    notSchoolServer =>
      'در این نشانی سرور پایش پیدا نشد — نشانی را از مدیر مدرسه بپرسید',
    unreachable => 'سرور مدرسه پاسخ نداد — روشن بودن رایانهٔ سرور و اتصال به همان شبکه را بررسی کنید',
    badCredentials => 'نام کاربری یا رمز عبور درست نیست',
    noPassword =>
      'برای این حساب هنوز رمز تعیین نشده — از مدیر مدرسه بخواهید رمز بسازد',
    deviceLimit => 'تعداد دستگاه‌های این حساب به سقف رسیده — مدیر باید یک دستگاه قدیمی را حذف کند',
    rateLimited =>
      'تلاش‌ها زیاد بود — ${_seconds(retryAfter)} ثانیهٔ دیگر دوباره امتحان کنید',
    deviceRevoked => 'دسترسی این دستگاه به سرور مدرسه دیگر معتبر نیست — دوباره با شماره و رمز وارد شوید',
    needsSetup => 'این سرور هنوز راه‌اندازی نشده — راه‌اندازی اولیه را روی خود رایانهٔ سرور انجام دهید',
    setupLocalOnly =>
      'راه‌اندازی اولیه فقط روی خود رایانهٔ سرور مدرسه ممکن است',
    alreadySetup =>
      'این سرور قبلاً راه‌اندازی شده است — با شماره و رمز مدیر وارد شوید',
    upgradeRequired => 'این نسخهٔ برنامه با سرور مدرسه سازگار نیست — برنامه یا سرور را به‌روز کنید',
    schoolInactive =>
      'این مدرسه غیرفعال شده است — با پشتیبانی پایش تماس بگیرید',
    schoolRemoved => 'این مدرسه در فهرست مدارس پایش نیست',
    // row 171: the app looks for that server by itself; this shows only when it found none
    hostedElsewhere => 'این مدرسه روی سرور دیگری است و آن سرور الان در دسترس نیست — اینترنت را بررسی و دوباره امتحان کنید',
    subscriptionRequired => 'برای استفاده از امکانات، اشتراک لازم است',
    smsDisabled =>
      'ورود با پیامک هنوز فعال نشده — فعلاً با نام کاربری و رمز عبور وارد شوید',
    otpInvalid => 'کد پیامکی درست نیست',
    otpExpired => 'کد پیامکی دیگر معتبر نیست — کد تازه بگیرید',
    smsFailed => 'پیامک فرستاده نشد — کمی بعد دوباره امتحان کنید',
    unknown => 'خطای غیرمنتظره — دوباره امتحان کنید',
  };

  static String _seconds(Duration? d) {
    final s = d == null ? 60 : (d.inMilliseconds / 1000).ceil().clamp(1, 3600);
    return toPersianDigits('$s');
  }
}

final class LanAccessFailure implements Exception {
  const LanAccessFailure(
    this.kind, {
    this.wire,
    this.status,
    this.retryAfter,
    this.instance,
    this.urls = const [],
  });
  final LanAccessError kind;
  final String? wire;
  final int? status;
  final Duration? retryAfter;

  /// Row 171 — `school_hosted_elsewhere`: the server that hosts the school (its `instance`, the
  /// same id the address-only list uses) and the addresses this server knows for it. The app goes
  /// there by itself — nothing is typed.
  final String? instance;
  final List<Uri> urls;

  String get messageFa => kind.messageFa(retryAfter);

  @override
  String toString() =>
      'LanAccessFailure(${kind.name} status=$status wire=$wire)';
}

/// What `/api/health` says about a school server.
final class LanServerInfo {
  const LanServerInfo({
    required this.server,
    required this.setupDone,
    required this.headless,
    this.schoolName,
    this.instance,
    this.version,
    this.lanUrls = const [],
    this.loginPrimary = 'password',
    this.smsReady = false,
    this.otpLength = 6,
  });
  final Uri server;
  final bool setupDone;
  final bool headless;

  /// Row 160/162 — which login the first screen shows: exactly the owner's choice in the owner
  /// panel (`requested_primary`), `password` | `mobile`. While no SMS panel is linked the
  /// mobile form says «به‌زودی» and the username/password link sits right under it.
  final String loginPrimary;

  /// Row 160 — an SMS panel is linked: the mobile + SMS code login and the SMS password reset work.
  final bool smsReady;

  /// Row 160 — digits of the SMS code (4–8).
  final int otpLength;
  bool get mobileFirst => loginPrimary == 'mobile';

  /// Addresses of this server for the other devices of the school (`/api/network`), e.g.
  /// `http://192.168.1.10:8080` — shown to the manager who set the server up on its own computer.
  final List<String> lanUrls;
  final String? schoolName;
  final String? instance;
  final String? version;

  String get schoolCode => LanServerRules.schoolCode(server, instance);
}

/// A signed-in LAN session: a short-lived access token (memory only) plus the device token
/// (long-lived, rotated on every refresh — the caller MUST persist [deviceToken] each time).
final class LanSession {
  const LanSession({
    required this.token,
    required this.expiresAt,
    required this.deviceToken,
    required this.uid,
    required this.role,
    this.deviceId,
    this.name,
    this.mustChange = false,
  });
  final String token;
  final DateTime expiresAt;

  /// Row 197 (Q12 / F16): still the first password (the national id) — the app asks for a new
  /// one before any page (server/auth.js `must_change`).
  final bool mustChange;
  final String deviceToken;
  final String? deviceId;
  final int uid;
  final String role;
  final String? name;

  /// The same shape the rest of the app uses for a Gateway session.
  SchoolSession toSchoolSession(String school) => SchoolSession(
    school: school,
    tenantId: 'lan',
    token: token,
    expiresAt: expiresAt,
    role: role,
    uid: uid,
  );

  static LanSession fromJson(
    Map<String, Object?> j, {
    String? keepDeviceToken,
  }) {
    final s = j['session'];
    final u = j['user'];
    final dt = j['device_token'] ?? keepDeviceToken;
    if (s is! Map || u is! Map || dt is! String || dt.isEmpty) {
      throw const LanAccessFailure(LanAccessError.unknown, wire: 'bad_body');
    }
    final token = s['token'];
    final exp = DateTime.tryParse('${s['expires_at']}');
    final uid = u['id'];
    final role = u['role'];
    if (token is! String ||
        token.isEmpty ||
        exp == null ||
        uid is! num ||
        role is! String) {
      throw const LanAccessFailure(LanAccessError.unknown, wire: 'bad_body');
    }
    return LanSession(
      token: token,
      expiresAt: exp.toUtc(),
      deviceToken: dt,
      deviceId: j['device_id'] as String?,
      uid: uid.toInt(),
      role: role,
      name: u['name'] as String?,
      mustChange: j['must_change'] == true,
    );
  }
}

/// Row 160 — answer of `/api/auth/otp/request`: the code was sent (an unknown number gets the same
/// answer, so nobody can probe which numbers are registered).
final class OtpTicket {
  const OtpTicket({
    this.ttl = const Duration(seconds: 120),
    this.resend = const Duration(seconds: 60),
    this.length = 6,
  });
  final Duration ttl;
  final Duration resend;
  final int length;

  static OtpTicket fromJson(Map<String, Object?> j) {
    int n(Object? v, int d) => v is num && v > 0 ? v.toInt() : d;
    return OtpTicket(
      ttl: Duration(seconds: n(j['ttl_s'], 120)),
      resend: Duration(seconds: n(j['resend_s'], 60)),
      length: n(j['code_length'], 6).clamp(4, 8),
    );
  }
}

/// The LAN login calls. [LanAccessClient] is the real one; tests use fakes.
/// School types of the web first-setup form (client/pages.js `renderSetup`), in its order.
const List<String> setupSchoolTypes = [
  'کاردانش',
  'فنی و حرفه‌ای',
  'متوسطه دوم',
  'متوسطه اول',
  'ابتدایی',
];

/// Default school year of the web first-setup form.
const String setupDefaultYear = '۱۴۰۵–۱۴۰۶';

abstract interface class LanAccessApi {
  Future<LanServerInfo> probe(Uri server);

  Future<LanSession> login({
    required Uri server,
    required String phone,
    required String password,
    required String deviceName,
  });

  /// First setup of a fresh server (school + manager); signs the manager in.
  Future<LanSession> setup({
    required Uri server,
    required String schoolName,
    required String managerName,
    required String phone,
    required String password,
    String schoolType = 'کاردانش',
    String schoolYear = '',
  });

  Future<LanSession> refresh({
    required Uri server,
    required String deviceToken,
  });

  Future<void> logout({required Uri server, required String token});

  /// Row 128 / W7 — "lock": opens a new access session for THIS device with the user's password
  /// (`/api/auth/unlock`); the device token is not rotated and stays saved.
  Future<LanSession> unlock({
    required Uri server,
    required String deviceToken,
    required String password,
  });

  /// Row 128 / W7 — manager rescue on the server computer itself (`/api/auth/claim`, loopback
  /// only on the server): sets the manager's phone + password and signs this device in.
  Future<LanSession> claim({
    required Uri server,
    required String phone,
    required String password,
  });

  /// Row 160 — sends a one-time SMS code to [phone] (`purpose`: `login` | `reset`).
  Future<OtpTicket> requestOtp({
    required Uri server,
    required String phone,
    String purpose = 'login',
  });

  /// Row 160 — the SMS code signs this device in; `purpose: reset` also sets [newPassword].
  Future<LanSession> verifyOtp({
    required Uri server,
    required String phone,
    required String code,
    required String deviceName,
    String purpose = 'login',
    String? newPassword,
  });
}

/// `dart:io` implementation (no WebView, no browser stack).
final class LanAccessClient implements LanAccessApi {
  LanAccessClient({
    this.clientVersion = 'payesh-native/0.1.0',
    this.platform = 'native',
    HttpClient? client,
    this.timeout = const Duration(seconds: 15),
    this.refreshRetryDelays = const [
      Duration(seconds: 1),
      Duration(seconds: 4),
    ],
    this.loginRetryDelay = const Duration(seconds: 2),
    String Function()? requestId,
  }) : _client = client ?? trustedHttpClient(),
       _requestId = requestId ?? newIdempotencyKey;

  /// Row 197-Q05 (F43): wait before the one automatic sign-in retry (null ⇒ no retry).
  final Duration? loginRetryDelay;

  final String clientVersion;

  /// `platform` the server records for the device (`android`, `windows`, …).
  final String platform;
  final Duration timeout;

  /// The server rotates the device token on every refresh and accepts the previous token for
  /// 30 s (`PAYESH_REFRESH_GRACE_SEC`) — a reply lost on the way back is retried inside that
  /// window instead of later (a late reuse would revoke the device).
  final List<Duration> refreshRetryDelays;
  final HttpClient _client;
  final String Function() _requestId;

  @override
  Future<LanServerInfo> probe(Uri server) async {
    if (!LanServerRules.allowed(server)) {
      throw const LanAccessFailure(LanAccessError.badAddress);
    }
    final j = await _send('GET', resolvePath(server, '/api/health'), null);
    final login = j['login'] is Map
        ? (j['login']! as Map).cast<String, Object?>()
        : const <String, Object?>{};
    if (j['name'] != 'payesh-local' || j['ok'] != true) {
      throw const LanAccessFailure(LanAccessError.notSchoolServer);
    }
    var urls = const <String>[];
    try {
      final n = await _send('GET', resolvePath(server, '/api/network'), null);
      final l = n['lan_urls'];
      if (l is List) {
        urls = [
          for (final u in l)
            if (u is String &&
                usableLanUrl(u) &&
                LanServerRules.parse(u) != null)
              u,
        ];
      }
    } on LanAccessFailure {
      // optional: older servers / no network info
    }
    return LanServerInfo(
      lanUrls: urls,
      server: server,
      setupDone: j['setup_done'] == true,
      headless: j['headless'] == true,
      schoolName: j['school'] as String?,
      instance: j['instance'] as String?,
      version: j['version'] as String?,
      // row 162: the owner's choice as set (older servers only send `primary`)
      loginPrimary: (login['requested_primary'] ?? login['primary']) == 'mobile'
          ? 'mobile'
          : 'password',
      smsReady: login['sms'] == true,
      otpLength: login['code_length'] is num
          ? (login['code_length']! as num).toInt().clamp(4, 8)
          : 6,
    );
  }

  @override
  Future<LanSession> login({
    required Uri server,
    required String phone,
    required String password,
    required String deviceName,
  }) async {
    Future<Map<String, Object?>> once() =>
        _send('POST', resolvePath(server, '/api/auth/login'), {
          'phone': LanServerRules.normalizeLogin(phone),
          'password': password,
          'name': deviceName,
          'platform': platform,
        }, unauthorized: LanAccessError.badCredentials);
    Map<String, Object?> j;
    try {
      j = await once();
    } on LanAccessFailure catch (e) {
      // Row 197-Q05 (F43): on mobile data the first sign-in often failed («سرور مدرسه پاسخ نداد»)
      // and the second one worked. A failure BEFORE any answer (connect/DNS/TLS — not a timeout,
      // so no session can have been made) is tried once more by itself.
      if (e.kind != LanAccessError.unreachable ||
          e.wire == 'timeout' ||
          loginRetryDelay == null) {
        rethrow;
      }
      await Future<void>.delayed(loginRetryDelay!);
      j = await once();
    }
    return LanSession.fromJson(j);
  }

  @override
  Future<LanSession> setup({
    required Uri server,
    required String schoolName,
    required String managerName,
    required String phone,
    required String password,
    String schoolType = 'کاردانش',
    String schoolYear = '',
  }) async {
    final j = await _send('POST', resolvePath(server, '/api/setup'), {
      'school_name': schoolName,
      'manager_name': managerName,
      'phone': LanServerRules.digitsOnly(phone),
      'password': password,
      'school_type': schoolType,
      if (schoolYear.trim().isNotEmpty) 'school_year': schoolYear.trim(),
    });
    return LanSession.fromJson(j);
  }

  @override
  Future<LanSession> refresh({
    required Uri server,
    required String deviceToken,
  }) async {
    var attempt = 0;
    for (;;) {
      try {
        final j = await _send(
          'POST',
          resolvePath(server, '/api/auth/refresh'),
          {'device_token': deviceToken},
          unauthorized: LanAccessError.deviceRevoked,
        );
        return LanSession.fromJson(j, keepDeviceToken: deviceToken);
      } on LanAccessFailure catch (e) {
        if (e.kind != LanAccessError.unreachable ||
            attempt >= refreshRetryDelays.length) {
          rethrow;
        }
        await Future<void>.delayed(refreshRetryDelays[attempt++]);
      }
    }
  }

  @override
  Future<void> logout({required Uri server, required String token}) async {
    try {
      await _send(
        'POST',
        resolvePath(server, '/api/auth/logout'),
        const {},
        token: token,
      );
    } on LanAccessFailure {
      // best effort: the device token is forgotten locally either way
    }
  }

  @override
  Future<LanSession> unlock({
    required Uri server,
    required String deviceToken,
    required String password,
  }) async {
    final j = await _send('POST', resolvePath(server, '/api/auth/unlock'), {
      'device_token': deviceToken,
      'password': password,
    }, unauthorized: LanAccessError.badCredentials);
    return LanSession.fromJson(j, keepDeviceToken: deviceToken);
  }

  @override
  Future<LanSession> claim({
    required Uri server,
    required String phone,
    required String password,
  }) async {
    if (!LanServerRules.isLoopbackHost(server.host)) {
      // the server refuses anything but its own computer; do not even send the password
      throw const LanAccessFailure(
        LanAccessError.setupLocalOnly,
        wire: 'local_only',
      );
    }
    final j = await _send('POST', resolvePath(server, '/api/auth/claim'), {
      'phone': LanServerRules.digitsOnly(phone),
      'password': password,
    });
    if (j['need_login'] == true) {
      return login(
        server: server,
        phone: phone,
        password: password,
        deviceName: 'رایانهٔ مدرسه',
      );
    }
    return LanSession.fromJson(j);
  }

  @override
  Future<OtpTicket> requestOtp({
    required Uri server,
    required String phone,
    String purpose = 'login',
  }) async {
    final j = await _send(
      'POST',
      resolvePath(server, '/api/auth/otp/request'),
      {
        'phone': LanServerRules.digitsOnly(phone),
        'purpose': purpose == 'reset' ? 'reset' : 'login',
      },
    );
    return OtpTicket.fromJson(j);
  }

  @override
  Future<LanSession> verifyOtp({
    required Uri server,
    required String phone,
    required String code,
    required String deviceName,
    String purpose = 'login',
    String? newPassword,
  }) async {
    final j = await _send('POST', resolvePath(server, '/api/auth/otp/verify'), {
      'phone': LanServerRules.digitsOnly(phone),
      'code': LanServerRules.digitsOnly(code),
      'purpose': purpose == 'reset' ? 'reset' : 'login',
      'password': ?newPassword,
      'name': deviceName,
      'platform': platform,
    }, unauthorized: LanAccessError.otpInvalid);
    return LanSession.fromJson(j);
  }

  /// One JSON request to the school server with this client's headers (row 128: the admin
  /// endpoints of [LanAccounts] use the same path, timeouts and error mapping).
  Future<Map<String, Object?>> request(
    String method,
    Uri uri,
    Object? body, {
    String? token,
  }) => _send(method, uri, body, token: token);

  Future<Map<String, Object?>> _send(
    String method,
    Uri uri,
    Object? body, {
    String? token,
    LanAccessError unauthorized = LanAccessError.unknown,
  }) async {
    if (!LanServerRules.allowed(uri)) {
      throw const LanAccessFailure(LanAccessError.badAddress);
    }
    late HttpClientResponse res;
    late String text;
    try {
      final req = await _client.openUrl(method, uri).timeout(timeout);
      req.followRedirects = false;
      req.headers
        ..set(PayeshApi.versionHeader, clientVersion)
        ..set(PayeshApi.requestIdHeader, _requestId())
        ..set(HttpHeaders.acceptHeader, 'application/json');
      if (token != null) {
        req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      }
      if (body != null) {
        final bytes = utf8.encode(jsonEncode(body));
        req.headers.contentType = ContentType.json;
        req.contentLength = bytes.length;
        req.add(bytes);
      }
      res = await req.close().timeout(timeout);
      text = await utf8.decodeStream(res).timeout(timeout);
    } on TimeoutException {
      throw const LanAccessFailure(LanAccessError.unreachable, wire: 'timeout');
    } on SocketException {
      throw const LanAccessFailure(LanAccessError.unreachable);
    } on HttpException {
      throw const LanAccessFailure(LanAccessError.unreachable);
    } on HandshakeException {
      throw const LanAccessFailure(LanAccessError.unreachable, wire: 'tls');
    }
    Map<String, Object?> j = const {};
    try {
      final d = jsonDecode(text);
      if (d is Map) j = d.cast<String, Object?>();
    } on FormatException {
      if (res.statusCode < 300) {
        throw const LanAccessFailure(
          LanAccessError.notSchoolServer,
          wire: 'not_json',
        );
      }
    }
    final st = res.statusCode;
    if (st >= 200 && st < 300) return j;
    throw mapLanError(
      st,
      j,
      res.headers.value('retry-after'),
      unauthorized: unauthorized,
    );
  }

  void close() => _client.close(force: true);
}

/// HTTP error of the school server → [LanAccessFailure] (exported for tests).
LanAccessFailure mapLanError(
  int status,
  Map<String, Object?> body,
  String? retryAfter, {
  LanAccessError unauthorized = LanAccessError.unknown,
}) {
  final wire = body['error'] is String ? body['error']! as String : null;
  var ra = int.tryParse(retryAfter ?? '');
  if (ra == null && wire == 'locked') {
    // `/api/auth/unlock` after 8 wrong passwords: locked until `until` (10 minutes)
    final until = DateTime.tryParse('${body['until']}');
    if (until != null) {
      ra = until.difference(DateTime.now()).inSeconds.clamp(1, 3600);
    }
  }
  final kind = switch ((status, wire)) {
    (
      _,
      'device_revoked' || 'device_expired' || 'bad_device' || 'user_inactive',
    ) =>
      LanAccessError.deviceRevoked,
    (_, 'no_password') => LanAccessError.noPassword,
    (_, 'bad_credentials' || 'bad_phone' || 'bad_password') =>
      LanAccessError.badCredentials,
    (_, 'device_limit') => LanAccessError.deviceLimit,
    (_, 'setup_local_only' || 'local_only') => LanAccessError.setupLocalOnly,
    (_, 'locked') => LanAccessError.rateLimited,
    (_, 'already_setup') => LanAccessError.alreadySetup,
    (_, 'api_version_unsupported') => LanAccessError.upgradeRequired,
    (_, 'school_inactive') => LanAccessError.schoolInactive,
    (_, 'school_removed') => LanAccessError.schoolRemoved,
    (_, 'school_hosted_elsewhere') => LanAccessError.hostedElsewhere,
    (_, 'subscription_required') ||
    (402, _) => LanAccessError.subscriptionRequired,
    (_, 'registry_unreachable') => LanAccessError.unreachable,
    (_, 'sms_disabled') => LanAccessError.smsDisabled,
    (_, 'sms_send_failed') => LanAccessError.smsFailed,
    (_, 'otp_invalid') => LanAccessError.otpInvalid,
    (_, 'otp_expired' || 'otp_locked') => LanAccessError.otpExpired,
    (_, 'otp_cooldown' || 'otp_limit') => LanAccessError.rateLimited,
    (426, _) => LanAccessError.upgradeRequired,
    (429, _) => LanAccessError.rateLimited,
    (401, _) => unauthorized,
    (final int s, _) when s >= 500 => LanAccessError.unreachable,
    _ => LanAccessError.unknown,
  };
  final inst = body['instance'];
  return LanAccessFailure(
    kind,
    wire: wire,
    status: status,
    retryAfter: ra == null ? null : Duration(seconds: ra),
    instance: inst is String && inst.isNotEmpty ? inst : null,
    urls: [
      for (final u in (body['urls'] is List ? body['urls']! as List : const []))
        if (u is String) ?LanServerRules.parse(u),
    ],
  );
}

/// Secure-store keys of the LAN account (separate from the Gateway account in [SchoolKeys]).
abstract final class LanKeys {
  static const String server = 'lan.server_url';
  static const String school = 'lan.school';
  static const String schoolName = 'lan.school_name';
  static const String deviceToken = 'lan.device_token';
  static const String role = 'lan.role';
  static const String uid = 'lan.uid';

  /// Row 128 / W7: the user locked the app on this device (kept across restarts).
  static const String locked = 'lan.locked';

  /// Row 162: the last school server this device reached and its login order — kept across
  /// sign-out (NOT in [all]) so the next start opens straight on that server's login form.
  static const String lastServer = 'lan.last_server';
  static const String lastPrimary = 'lan.last_primary';

  /// Row 171: the server this device last signed in on — also kept across sign-out.
  static const String homeServer = 'lan.home_server';

  static const List<String> all = [
    server,
    school,
    schoolName,
    deviceToken,
    role,
    uid,
    locked,
  ];
}

/// The saved LAN account of this device.
final class SavedLan {
  const SavedLan({
    required this.server,
    required this.school,
    required this.deviceToken,
    this.schoolName,
    this.role,
    this.uid,
  });
  final Uri server;
  final String school;
  final String deviceToken;
  final String? schoolName;
  final String? role;
  final int? uid;

  SavedLan withToken(String token, {String? role, int? uid}) => SavedLan(
    server: server,
    school: school,
    deviceToken: token,
    schoolName: schoolName,
    role: role ?? this.role,
    uid: uid ?? this.uid,
  );
}

/// Reads/writes [SavedLan] in the platform secure store. A saved entry whose address is not a
/// local-network address (see [LanServerRules]) is ignored, never used.
final class LanAccountStore {
  const LanAccountStore(this.store);
  final SecureStore store;

  Future<SavedLan?> load() async {
    final u = await store.read(LanKeys.server);
    final s = await store.read(LanKeys.school);
    final t = await store.read(LanKeys.deviceToken);
    if (u == null || s == null || t == null || t.isEmpty) return null;
    final server = Uri.tryParse(u);
    if (server == null || !LanServerRules.allowed(server)) return null;
    if (!RegExp(r'^lan-[a-z0-9][a-z0-9-]{0,35}$').hasMatch(s)) return null;
    return SavedLan(
      server: server,
      school: s,
      deviceToken: t,
      schoolName: await store.read(LanKeys.schoolName),
      role: await store.read(LanKeys.role),
      uid: int.tryParse(await store.read(LanKeys.uid) ?? ''),
    );
  }

  /// Writes the account. The rotated device token is written FIRST: if the app dies right
  /// after a refresh, the newest token is what the next start uses.
  Future<void> save(SavedLan a) async {
    await store.write(LanKeys.deviceToken, a.deviceToken);
    await store.write(LanKeys.server, a.server.toString());
    await store.write(LanKeys.school, a.school);
    final n = a.schoolName;
    if (n != null) await store.write(LanKeys.schoolName, n);
    final r = a.role;
    if (r != null) await store.write(LanKeys.role, r);
    final id = a.uid;
    if (id != null && id > 0) await store.write(LanKeys.uid, '$id');
  }

  Future<bool> isLocked() async => await store.read(LanKeys.locked) == '1';

  Future<void> setLocked(bool locked) async {
    if (locked) {
      await store.write(LanKeys.locked, '1');
    } else {
      await store.delete(LanKeys.locked);
    }
  }

  Future<void> clear() async {
    for (final k in LanKeys.all) {
      await store.delete(k);
    }
  }

  /// Row 162 — the last school server that answered (survives sign-out).
  Future<Uri?> lastServer() async {
    final u = Uri.tryParse(await store.read(LanKeys.lastServer) ?? '');
    return u == null || !LanServerRules.allowed(u) ? null : u;
  }

  /// Row 162 — the owner's login order last seen on that server (`password` | `mobile`).
  Future<String> lastPrimary() async =>
      await store.read(LanKeys.lastPrimary) == 'mobile' ? 'mobile' : 'password';

  Future<void> remember(LanServerInfo info) async {
    await store.write(LanKeys.lastServer, info.server.toString());
    await store.write(LanKeys.lastPrimary, info.loginPrimary);
  }

  /// Row 171 — the server this device last signed in on (survives sign-out). A wrong password
  /// THERE is a wrong password; anywhere else the app may try the user's other school servers.
  Future<Uri?> homeServer() async {
    final u = Uri.tryParse(await store.read(LanKeys.homeServer) ?? '');
    return u == null || !LanServerRules.allowed(u) ? null : u;
  }

  Future<void> setHome(Uri server) =>
      store.write(LanKeys.homeServer, server.toString());
}
